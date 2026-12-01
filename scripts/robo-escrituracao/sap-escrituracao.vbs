' Robo de escrituracao (ZMMCTE_PED_LOG): parte do SAP. Chamado pelo robo-escrituracao.mjs (nao precisa rodar a mao).
'   cscript //nologo sap-escrituracao.vbs EXPORTAR    <ini> <fim> <pasta> <nome>             exporta o relatorio de erros
'   cscript //nologo sap-escrituracao.vbs SITUACAO    <ini> <fim> <chaves.txt> <pasta> <nome> consulta o log so das chaves
'   cscript //nologo sap-escrituracao.vbs REPROCESSAR <ini> <fim> <chaves.txt> <lote>         reprocessa em lotes
' Datas no formato do SAP (dd.mm.aaaa). <fim> = "-" significa SEM data final (opcao "a partir de").
' Login (so se o SAP estiver fechado/deslogado): variaveis SAP_CONEXAO, SAP_MANDANTE, SAP_USUARIO, SAP_IDIOMA,
' SAP_SENHA e SAP_LOGON_EXE (passadas pelo robo; a senha vem do arquivo criptografado).
'
' Codigos de saida: 0 ok | 2 login falhou (o robo para e nao tenta de novo) | 3 tela/campo diferente do esperado
'                   4 nenhum registro no periodo/chaves | 5 SAP nao abriu | 6 exportacao nao gerou o arquivo
Option Explicit

Const GRADE = "wnd[0]/usr/cntlGRID1/shellcont/shell/shellcont[1]/shell"
Const OPCOES = "wnd[1]/usr/cntlOPTION_CONTAINER/shellcont/shell"
Const EXPORT = "wnd[1]/usr/ssubSUB_CONFIGURATION:SAPLSALV_GUI_CUL_EXPORT_AS:0512"

Dim args, modo
Set args = WScript.Arguments
If args.Count < 1 Then Sair 3, "uso: sap-escrituracao.vbs <EXPORTAR|SITUACAO|REPROCESSAR> ..."
modo = UCase(args(0))

Dim sh, fso
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

Dim application, connection, session, sessaoCriada, comoConectou
sessaoCriada = False
comoConectou = ""
If modo = "ENCERRAR" Then Encerrar
ConectarSap
' Guarda a janela usada: as proximas etapas (e rodadas) usam ESTA, sem procurar de novo nem logar.
If Env("SAP_SESSAO_ARQ") <> "" Then
  If sessaoCriada Then
    GravarSessao "C|" & session.Id
  Else
    GravarSessao "U|" & session.Id
  End If
End If

Select Case modo
  Case "EXPORTAR"
    If args.Count < 5 Then Fechar 3, "EXPORTAR precisa de: ini fim pasta nome"
    ExportarRelatorio args(1), args(2), args(3), args(4)
  Case "SITUACAO"
    If args.Count < 6 Then Fechar 3, "SITUACAO precisa de: ini fim chaves.txt pasta nome"
    ConsultarSituacao args(1), args(2), args(3), args(4), args(5)
  Case "REPROCESSAR"
    If args.Count < 5 Then Fechar 3, "REPROCESSAR precisa de: ini fim chaves.txt lote"
    ReprocessarLotes args(1), args(2), args(3), CLng(args(4))
  Case Else
    Fechar 3, "modo desconhecido: " & modo
End Select
Fechar 0, "ok (" & comoConectou & ")"

' ================================================================ ZMMCTE_PED_LOG
Sub AbrirTransacao()
  On Error Resume Next
  session.findById("wnd[0]").maximize
  session.findById("wnd[0]/tbar[0]/okcd").text = "/NZMMCTE_PED_LOG"
  session.findById("wnd[0]").sendVKey 0
  Esperar
  If Err.Number <> 0 Then Fechar 3, "nao abriu a ZMMCTE_PED_LOG: " & Err.Description
  Err.Clear
End Sub

' Periodo da tela de selecao. Sem data final o SAP le a inicial como "igual a": escolhe a opcao "a partir de".
Sub InformarPeriodo(ini, fim)
  On Error Resume Next
  Err.Clear
  ' ini = "-": busca so pela chave, sem filtro de data (Data Criacao Log vazia)
  If ini = "-" Then
    session.findById("wnd[0]/usr/ctxtS_DATA-LOW").text = ""
    session.findById("wnd[0]/usr/ctxtS_DATA-HIGH").text = ""
    Err.Clear
    Exit Sub
  End If
  session.findById("wnd[0]/usr/ctxtS_DATA-LOW").text = ini
  If fim <> "-" And fim <> "" Then
    session.findById("wnd[0]/usr/ctxtS_DATA-HIGH").text = fim
  Else
    session.findById("wnd[0]/usr/ctxtS_DATA-HIGH").text = ""
    session.findById("wnd[0]/usr/ctxtS_DATA-HIGH").setFocus
    session.findById("wnd[0]").sendVKey 2
    Esperar
    session.findById(OPCOES).currentCellRow = 1
    session.findById(OPCOES).selectedRows = "1"
    session.findById(OPCOES).doubleClickCurrentCell
    Esperar
  End If
  If Err.Number <> 0 Then Fechar 3, "tela de selecao da ZMMCTE_PED_LOG diferente do esperado (periodo): " & Err.Description
  Err.Clear
End Sub

' Caixas de status da ZMMCTE_PED_LOG. SAP_STATUS (config.json "status"):
'   todos (padrao) = todas marcadas   nenhum = todas desmarcadas   planilha = como a planilha da equipe: so "Erro" desmarcado (P_ERRO), P_TODE marcado, o resto como o SAP abre
' Na primeira vez imprime no log o estado de cada caixa (STATUS ...), para conferir.
Dim statusImpresso
Sub AjustarStatus()
  Dim usr, i, c, modoSt, txt, ids, nIds, nIds2, alvo, variante
  On Error Resume Next
  modoSt = LCase(Env("SAP_STATUS"))
  If modoSt = "" Then modoSt = "todos"
  ' Variante do SAP (config.json "variante"): carrega a variante salva pelo usuario na ZMMCTE_PED_LOG (Shift+F5),
  ' com os flags do jeito que ele quer, e NAO mexe nas caixas. Data e chaves sao preenchidas depois.
  variante = Env("SAP_VARIANTE")
  If variante <> "" Then
    Err.Clear
    session.findById("wnd[0]").sendVKey 17
    Esperar
    session.findById("wnd[1]/usr/txtV-LOW").text = variante
    session.findById("wnd[1]/usr/txtENAME-LOW").text = ""
    Err.Clear
    session.findById("wnd[1]/tbar[0]/btn[8]").press
    Esperar
    If Err.Number <> 0 Or ExisteJanela("wnd[1]") Then
      If ExisteJanela("wnd[1]") Then session.findById("wnd[1]").close
      Fechar 3, "nao consegui carregar a variante '" & variante & "' na ZMMCTE_PED_LOG (" & TextoBarra() & "). Confira o nome no config.json"
    End If
    ' a variante pode trazer data: limpa (busca so pela chave)
    session.findById("wnd[0]/usr/ctxtS_DATA-LOW").text = ""
    session.findById("wnd[0]/usr/ctxtS_DATA-HIGH").text = ""
    Err.Clear
    modoSt = "variante " & variante
  End If
  ' 1) anota o nome de cada caixa ANTES de mexer: ao mudar uma caixa o SAP redesenha a tela e a lista antiga
  '    deixa de valer (por isso so a primeira mudava e o resto falhava)
  ' procura em TODA a tela, inclusive dentro dos quadros/subtelas (as caixas de status ficam no quadro "Opcoes de STATUS")
  Set usr = session.findById("wnd[0]/usr")
  listaCaixas = ""
  ColetarCaixas usr, 0
  nIds = 0
  If listaCaixas <> "" Then
    ids = Split(Mid(listaCaixas, 2), "|")
    nIds = UBound(ids) + 1
  End If
  If nIds = 0 Then
    ids = Split("wnd[0]/usr/chkP_ERRO|wnd[0]/usr/chkP_TODE", "|")
    nIds = 2
  End If
  Err.Clear
  ' 2) muda uma por uma, buscando a caixa de novo e esperando o SAP a cada mudanca (sem variante)
  If variante <> "" Then nIds2 = 0 Else nIds2 = nIds
  For i = 0 To nIds2 - 1
    alvo = (modoSt = "todos")
    If modoSt = "planilha" Then alvo = (Right(ids(i), 9) = "chkP_TODE")
    Err.Clear
    Set c = session.findById(ids(i))
    If Err.Number = 0 Then
      If c.Selected <> alvo Then
        c.Selected = alvo
        Esperar
      End If
    End If
  Next
  Err.Clear
  If Not statusImpresso Then
    statusImpresso = True
    txt = ""
    For i = 0 To nIds - 1
      Err.Clear
      Set c = session.findById(ids(i))
      If Err.Number = 0 Then txt = txt & Mid(ids(i), InStrRev(ids(i), "/") + 1) & "=" & IIfTxt(c.Selected, "marcado", "desmarcado") & "; "
    Next
    WScript.StdOut.WriteLine "STATUS (" & modoSt & "): " & nIds & " caixa(s): " & txt
  End If
  Err.Clear
End Sub

' Junta em listaCaixas ("|caminho1|caminho2...") o caminho de todas as caixas de marcar, descendo nos quadros e subtelas.
Dim listaCaixas
Sub ColetarCaixas(obj, nivel)
  Dim i, c, idRel, temFilhos
  On Error Resume Next
  If nivel > 6 Then Exit Sub
  For i = 0 To obj.Children.Count - 1
    Err.Clear
    Set c = obj.Children(i)
    If Err.Number = 0 Then
      If c.Type = "GuiCheckBox" Then
        idRel = c.Id
        If InStr(idRel, "wnd[") > 0 Then idRel = Mid(idRel, InStr(idRel, "wnd["))
        listaCaixas = listaCaixas & "|" & idRel
      Else
        temFilhos = False
        Err.Clear
        temFilhos = c.ContainerType
        If Err.Number = 0 And temFilhos Then ColetarCaixas c, nivel + 1
      End If
    End If
  Next
  Err.Clear
End Sub

Function IIfTxt(cond, a, b)
  If cond Then
    IIfTxt = a
  Else
    IIfTxt = b
  End If
End Function

' Marca "todos os registros" (Erro desligado), como a planilha antiga.
Sub MarcarOpcoes()
  On Error Resume Next
  Err.Clear
  session.findById("wnd[0]/usr/chkP_ERRO").Selected = False
  session.findById("wnd[0]/usr/chkP_TODE").Selected = True
  If Err.Number <> 0 Then Fechar 3, "caixas Erro/Todos nao encontradas na ZMMCTE_PED_LOG: " & Err.Description
  Err.Clear
End Sub

' Cola as chaves (uma por linha, no arquivo) na selecao multipla do campo Chave.
Sub ColarChaves(arqChaves)
  On Error Resume Next
  Err.Clear
  sh.Run "cmd /c clip < """ & arqChaves & """", 0, True
  session.findById("wnd[0]/usr/btn%_S_CHAVE_%_APP_%-VALU_PUSH").press
  Esperar
  session.findById("wnd[1]/tbar[0]/btn[16]").press
  session.findById("wnd[1]/tbar[0]/btn[24]").press
  session.findById("wnd[1]/tbar[0]/btn[8]").press
  Esperar
  If Err.Number <> 0 Then Fechar 3, "falhou ao colar as chaves na selecao multipla: " & Err.Description
  Err.Clear
End Sub

' A grade do relatorio existe? (sem registros o SAP fica na tela de selecao com uma mensagem)
Function TemGrade()
  On Error Resume Next
  Dim g
  Err.Clear
  Set g = session.findById(GRADE)
  TemGrade = (Err.Number = 0)
  Err.Clear
End Function

' Exporta a grade (planilha) para pasta\nome e fecha a planilha que o SAP abrir no Excel. Apaga antes o que sobrou.
Sub ExportarGrade(pasta, nome)
  Dim f, t, caminho
  On Error Resume Next
  If Not fso.FolderExists(pasta) Then CriarPasta pasta
  For Each f In fso.GetFolder(pasta).Files
    If LCase(Left(f.Name, Len(nome))) = LCase(nome) Then
      FecharPlanilhaNoExcel f.Path, 0
      fso.DeleteFile f.Path, True
    End If
  Next
  Err.Clear
  session.findById("wnd[0]/tbar[1]/btn[43]").press
  Esperar
  session.findById(EXPORT & "/txtGS_EXPORT-FILE_NAME").text = nome
  session.findById(EXPORT & "/cmbGS_EXPORT-FORMAT").setFocus
  session.findById("wnd[1]/tbar[0]/btn[20]").press
  Esperar
  session.findById("wnd[1]/usr/ctxtDY_PATH").text = pasta
  session.findById("wnd[1]/usr/ctxtDY_PATH").setFocus
  session.findById("wnd[1]/tbar[0]/btn[0]").press
  Esperar
  If Err.Number <> 0 Then Fechar 3, "janela de exportacao da grade diferente do esperado: " & Err.Description
  Err.Clear
  ' arquivo ja existente (nao deveria) -> "Substituir"
  If ExisteJanela("wnd[1]") Then session.findById("wnd[1]/tbar[0]/btn[11]").press
  Err.Clear
  caminho = ""
  For t = 1 To 120
    For Each f In fso.GetFolder(pasta).Files
      If LCase(Left(f.Name, Len(nome))) = LCase(nome) Then caminho = f.Path
    Next
    If caminho <> "" Then Exit For
    WScript.Sleep 1000
  Next
  If caminho = "" Then Fechar 6, "o SAP nao gravou o arquivo " & nome & " em " & pasta
  WScript.Sleep 3000
  ' o SAP abre a planilha no Excel depois de exportar: fecha so ela (espera ate 15 s ela aparecer)
  FecharPlanilhaNoExcel caminho, 15
  WScript.StdOut.WriteLine "ARQUIVO " & caminho
End Sub

Sub CriarPasta(pasta)
  Dim partes, acum, i
  On Error Resume Next
  partes = Split(pasta, "\")
  acum = partes(0)
  For i = 1 To UBound(partes)
    acum = acum & "\" & partes(i)
    If Not fso.FolderExists(acum) Then fso.CreateFolder acum
  Next
  Err.Clear
End Sub

' Equivale ao botao "1. Executar" da planilha antiga: periodo, todos os registros e exportacao.
Sub ExportarRelatorio(ini, fim, pasta, nome)
  AbrirTransacao
  InformarPeriodo ini, fim
  MarcarOpcoes
  On Error Resume Next
  session.findById("wnd[0]/tbar[1]/btn[8]").press
  Esperar
  Err.Clear
  If Not TemGrade() Then Fechar 4, "o relatorio nao trouxe registros no periodo (" & TextoBarra() & ")"
  ExportarGrade pasta, nome
End Sub

' Consulta o log (todas as situacoes) so das chaves do arquivo e exporta.
Sub ConsultarSituacao(ini, fim, arqChaves, pasta, nome)
  If Not fso.FileExists(arqChaves) Then Fechar 3, "arquivo de chaves nao encontrado: " & arqChaves
  AbrirTransacao
  InformarPeriodo ini, fim
  AjustarStatus
  ColarChaves arqChaves
  On Error Resume Next
  session.findById("wnd[0]/tbar[1]/btn[8]").press
  Esperar
  Err.Clear
  If Not TemGrade() Then Fechar 4, "nenhuma das chaves esta no log (" & TextoBarra() & ")"
  ExportarGrade pasta, nome
End Sub

' Equivale a macro "Reprocessar": cola cada lote de chaves, executa e reprocessa tudo o que apareceu na grade.
' Saidas por lote (uma linha cada):  LOTE i/n OK (k chaves) | LOTE i/n SEMGRADE <barra> | LOTE i/n MEMORIA ... | LOTE i/n FALHOU (passo): erro
Dim grpPasso, grpBarra

' Processa UM grupo de chaves (arquivo com uma por linha): transacao do zero, flags, cola, executa, seleciona tudo, reprocessa.
' Devolve "OK", "SEMGRADE", "MEMORIA" ou "FALHOU".
Function ProcessarGrupo(arq, ini, fim)
  ProcessarGrupo = "FALHOU"
  grpBarra = ""
  grpPasso = "abrir a transacao"
  AbrirTransacao
  InformarPeriodo ini, fim
  AjustarStatus
  On Error Resume Next
  Err.Clear
  grpPasso = "colar o lote"
  sh.Run "cmd /c clip < """ & arq & """", 0, True
  session.findById("wnd[0]/usr/btn%_S_CHAVE_%_APP_%-VALU_PUSH").press
  Esperar
  session.findById("wnd[1]/tbar[0]/btn[16]").press
  session.findById("wnd[1]/tbar[0]/btn[24]").press
  session.findById("wnd[1]/tbar[0]/btn[8]").press
  Esperar
  grpPasso = "executar"
  session.findById("wnd[0]/tbar[1]/btn[8]").press
  Esperar
  If Err.Number <> 0 Then grpBarra = Err.Description : Err.Clear : Exit Function
  If Not TemGrade() Then
    grpBarra = TextoBarra()
    ' "Memoria escassa. Encerrar a transacao antes de pausa": o SAP nao processou nada, nao e "sem registros"
    If InStr(1, grpBarra, "mem", vbTextCompare) > 0 Then
      ProcessarGrupo = "MEMORIA"
      If ExisteJanela("wnd[1]") Then session.findById("wnd[1]").close
      Err.Clear
    Else
      ProcessarGrupo = "SEMGRADE"
    End If
    Exit Function
  End If
  grpPasso = "reprocessar"
  session.findById(GRADE).setCurrentCell -1, ""
  session.findById(GRADE).SelectAll
  session.findById("wnd[0]/tbar[1]/btn[13]").press
  Esperar
  ' mensagem de confirmacao, se aparecer
  If ExisteJanela("wnd[1]") Then session.findById("wnd[1]").sendVKey 0 : Esperar
  grpBarra = TextoBarra()
  If Err.Number <> 0 Then grpBarra = Err.Description : Err.Clear : Exit Function
  If InStr(1, grpBarra, "mem", vbTextCompare) > 0 Then ProcessarGrupo = "MEMORIA" : Exit Function
  ProcessarGrupo = "OK"
End Function

' Libera a memoria da sessao: sai da transacao (/n) e espera um pouco.
Sub LiberarMemoria()
  On Error Resume Next
  If ExisteJanela("wnd[1]") Then session.findById("wnd[1]").close
  session.findById("wnd[0]/tbar[0]/okcd").text = "/n"
  session.findById("wnd[0]").sendVKey 0
  Esperar
  WScript.Sleep 5000
  Err.Clear
End Sub

Sub GravarGrupo(arq, linhas, de, ate)
  Dim h, i
  Set h = fso.CreateTextFile(arq, True)
  For i = de To ate
    h.WriteLine linhas(i)
  Next
  h.Close
End Sub

Sub ReprocessarLotes(ini, fim, arqChaves, tamLote)
  Dim ts, linhas(), n, k, ini2, fim2, nLotes, lote, tmp, ok, falhas, semGrade, semMem, st, sub0, sub1, stSub, okSub, rotulo
  If Not fso.FileExists(arqChaves) Then Fechar 3, "arquivo de chaves nao encontrado: " & arqChaves
  If tamLote < 1 Then tamLote = 30
  n = 0
  ReDim linhas(0)
  Set ts = fso.OpenTextFile(arqChaves, 1)
  Do While Not ts.AtEndOfStream
    k = Trim(ts.ReadLine)
    If k <> "" Then
      ReDim Preserve linhas(n)
      linhas(n) = k
      n = n + 1
    End If
  Loop
  ts.Close
  If n = 0 Then Fechar 4, "arquivo de chaves vazio"
  nLotes = Int((n - 1) / tamLote) + 1
  tmp = fso.BuildPath(fso.GetParentFolderName(arqChaves), "lote-atual.txt")
  ok = 0
  falhas = 0
  semGrade = 0
  semMem = 0
  For lote = 0 To nLotes - 1
    ini2 = lote * tamLote
    fim2 = ini2 + tamLote - 1
    If fim2 > n - 1 Then fim2 = n - 1
    rotulo = "LOTE " & (lote + 1) & "/" & nLotes
    GravarGrupo tmp, linhas, ini2, fim2
    st = ProcessarGrupo(tmp, ini, fim)
    If st = "MEMORIA" Then
      ' sem memoria no SAP: libera a sessao e refaz o MESMO lote de 10 em 10
      WScript.StdOut.WriteLine rotulo & " memoria escassa no SAP (" & grpBarra & "): refazendo de 10 em 10"
      LiberarMemoria
      okSub = 0
      For sub0 = ini2 To fim2 Step 10
        sub1 = sub0 + 9
        If sub1 > fim2 Then sub1 = fim2
        GravarGrupo tmp, linhas, sub0, sub1
        stSub = ProcessarGrupo(tmp, ini, fim)
        If stSub = "MEMORIA" Then
          LiberarMemoria
          stSub = ProcessarGrupo(tmp, ini, fim)
        End If
        If stSub = "OK" Then okSub = okSub + 1
        WScript.StdOut.WriteLine rotulo & " parte " & (sub0 - ini2 + 1) & "-" & (sub1 - ini2 + 1) & ": " & stSub & IIfTxt(stSub = "OK", "", " " & grpBarra)
      Next
      If okSub > 0 Then
        ok = ok + 1
      Else
        semMem = semMem + 1
      End If
    ElseIf st = "OK" Then
      ok = ok + 1
      WScript.StdOut.WriteLine rotulo & " OK (" & (fim2 - ini2 + 1) & " chaves)"
    ElseIf st = "SEMGRADE" Then
      semGrade = semGrade + 1
      WScript.StdOut.WriteLine rotulo & " SEMGRADE " & grpBarra & " (o SAP nao achou nenhuma dessas chaves)"
    Else
      falhas = falhas + 1
      WScript.StdOut.WriteLine rotulo & " FALHOU (" & grpPasso & "): " & grpBarra
    End If
  Next
  On Error Resume Next
  fso.DeleteFile tmp, True
  Err.Clear
  If ok = 0 And falhas > 0 And semGrade = 0 Then Fechar 3, "todos os " & nLotes & " lote(s) falharam"
  If ok = 0 And semGrade > 0 And falhas = 0 And semMem = 0 Then Fechar 4, "nenhum lote achou registros no SAP (" & semGrade & " lote(s) sem registros)"
  Fechar 0, ok & " lote(s) reprocessado(s), " & semGrade & " sem registros, " & semMem & " sem memoria, " & falhas & " com falha - " & comoConectou
End Sub

' ================================================================ rotinas
Sub ConectarSap()
  Dim sapGui, i, c
  On Error Resume Next
  Set sapGui = GetObject("SAPGUI")
  If Err.Number <> 0 Or Not IsObject(sapGui) Then
    Err.Clear
    If sh.ExpandEnvironmentStrings("%SAP_LOGON_EXE%") <> "%SAP_LOGON_EXE%" And sh.ExpandEnvironmentStrings("%SAP_LOGON_EXE%") <> "" Then
      sh.Run """" & sh.ExpandEnvironmentStrings("%SAP_LOGON_EXE%") & """", 1, False
    Else
      sh.Run "saplogon.exe", 1, False
    End If
    For i = 1 To 60
      WScript.Sleep 1000
      Err.Clear
      Set sapGui = GetObject("SAPGUI")
      If Err.Number = 0 And IsObject(sapGui) Then Exit For
    Next
    If Err.Number <> 0 Or Not IsObject(sapGui) Then Sair 5, "SAP Logon nao abriu (scripting habilitado?)"
  End If
  Err.Clear
  Set application = sapGui.GetScriptingEngine
  If Err.Number <> 0 Then Sair 5, "SAP GUI Scripting desabilitado"

  ' Janela usada na etapa anterior (arquivo SAP_SESSAO_ARQ): usa a MESMA, sem procurar outra e sem logar.
  '   C|id = janela que o robo abriu so para ele   U|id = janela ja existente (do usuario ou do login do robo)
  Dim arqSes, linhaSes, tipoSes, idSes, s0, trS0
  arqSes = Env("SAP_SESSAO_ARQ")
  If arqSes <> "" And fso.FileExists(arqSes) Then
    linhaSes = Trim(fso.OpenTextFile(arqSes, 1).ReadAll())
    tipoSes = Left(linhaSes, 1)
    idSes = Mid(linhaSes, 3)
    If Mid(linhaSes, 2, 1) <> "|" Then tipoSes = "C" : idSes = linhaSes
    Err.Clear
    Set s0 = Nothing
    Set s0 = application.FindById(idSes)
    If Err.Number = 0 And IsObject(s0) Then
      If SessaoLogada(s0) Then
        trS0 = UCase(s0.Info.Transaction)
        Err.Clear
        ' janela do usuario so e usada se estiver parada na tela inicial (ele pode ter voltado a usar)
        If tipoSes = "C" Or trS0 = "SESSION_MANAGER" Or trS0 = "S000" Or trS0 = "SMEN" Then
          Set session = s0
          Set connection = s0.Parent
          sessaoCriada = (tipoSes = "C")
          comoConectou = "mesma janela do SAP da etapa anterior (" & idSes & "), sem login"
          Exit Sub
        End If
      End If
    End If
    Err.Clear
  End If

  ' Conexao ja logada NESTE PC: usa uma janela parada na tela inicial; so abre janela nova se todas estiverem em uso.
  ' Escolha da conexao: a do config ("conexao"); senao uma com "PRD" no nome; senao a unica logada.
  Dim conexao, vistas, s, transacao, j, logadas, porNome, porPrd, unica, usuario
  conexao = Env("SAP_CONEXAO")
  vistas = ""
  logadas = 0
  Set connection = Nothing
  Set porNome = Nothing
  Set porPrd = Nothing
  Set unica = Nothing
  For i = 0 To application.Children.Count - 1
    Set c = application.Children(i)
    usuario = ""
    transacao = ""
    For j = 0 To c.Children.Count - 1
      If SessaoLogada(c.Children(j)) Then
        If usuario = "" Then usuario = c.Children(j).Info.User
        If usuario = "" Then usuario = "(logado)"
        Err.Clear
      End If
      transacao = transacao & c.Children(j).Info.Transaction & " "
      Err.Clear
    Next
    vistas = vistas & "[" & c.Description & ": " & c.Children.Count & " janela(s), usuario " & usuario & ", " & Trim(transacao) & "] "
    If usuario <> "" Then
      logadas = logadas + 1
      Set unica = c
      If conexao <> "" And InStr(1, c.Description, conexao, vbTextCompare) > 0 And porNome Is Nothing Then Set porNome = c
      If InStr(1, c.Description, "PRD", vbTextCompare) > 0 And porPrd Is Nothing Then Set porPrd = c
    End If
  Next
  If Not porNome Is Nothing Then
    Set connection = porNome
  ElseIf Not porPrd Is Nothing Then
    Set connection = porPrd
  ElseIf logadas = 1 Then
    Set connection = unica
  End If

  If Not connection Is Nothing Then
    ' 1) janela parada na tela inicial (SAP Easy Access) -> reaproveita, sem abrir nem fechar nada
    For i = connection.Children.Count - 1 To 0 Step -1
      Set s = connection.Children(i)
      For j = 1 To 25
        If Not s.Busy Then Exit For
        WScript.Sleep 200
      Next
      transacao = UCase(s.Info.Transaction)
      If Not s.Busy And SessaoLogada(s) And (transacao = "SESSION_MANAGER" Or transacao = "S000" Or transacao = "SMEN") Then
        Set session = s
        comoConectou = "janela do SAP ja aberta reaproveitada; " & vistas
        Exit Sub
      End If
    Next
    ' 2) todas em uso (alguem trabalhando): abre uma janela so para o robo e fecha no fim
    Dim antes
    antes = connection.Children.Count
    If antes < 6 Then
      connection.Children(0).CreateSession
      For i = 1 To 30
        WScript.Sleep 500
        If connection.Children.Count > antes Then Exit For
      Next
      If connection.Children.Count > antes Then
        Set session = connection.Children(connection.Children.Count - 1)
        sessaoCriada = True
        comoConectou = "janelas abertas em uso; abriu uma janela so para o robo (fechada no fim); " & vistas
        Exit Sub
      End If
    End If
    Sair 3, "SAP logado, mas todas as janelas estao em uso e nao da para abrir outra (limite de 6): " & vistas
  End If

  ' Tem SAP logado neste PC mas nao deu para escolher qual: NAO loga de novo (cada login abre mais janelas)
  If logadas > 0 Then Sair 3, "ha " & logadas & " conexao(oes) logada(s) e nenhuma com o nome do config.json ('" & conexao & "'): " & vistas
  If vistas <> "" Then comoConectou = "conexoes abertas sem login: " & vistas & "-> "

  ' Ninguem logado. Se sobrou uma conexao parada na TELA DE LOGIN (de uma tentativa anterior), usa ela em vez de abrir outra.
  For i = 0 To application.Children.Count - 1
    Set c = application.Children(i)
    If c.Children.Count > 0 Then
      Err.Clear
      Set s = c.Children(0)
      s.findById "wnd[0]/usr/pwdRSYST-BCODE"
      If Err.Number = 0 Then
        Set connection = c
        Set session = s
        comoConectou = comoConectou & "usou a conexao que estava na tela de login; "
        Exit For
      End If
      Err.Clear
    End If
  Next
  Fazerlogin
End Sub

Sub Fazerlogin()
  Dim senha, i
  senha = Env("SAP_SENHA")
  If senha = "" Then Sair 2, "SAP deslogado e sem senha guardada (rode guardar-senha-sap.cmd)"
  On Error Resume Next
  Err.Clear
  If connection Is Nothing Then
    Set connection = application.OpenConnection(Env("SAP_CONEXAO"), True)
    If Err.Number <> 0 Then Sair 5, "nao abriu a conexao '" & Env("SAP_CONEXAO") & "': " & Err.Description
    Set session = connection.Children(0)
  End If
  If Env("SAP_MANDANTE") <> "" Then session.findById("wnd[0]/usr/txtRSYST-MANDT").text = Env("SAP_MANDANTE")
  session.findById("wnd[0]/usr/txtRSYST-BNAME").text = Env("SAP_USUARIO")
  session.findById("wnd[0]/usr/pwdRSYST-BCODE").text = senha
  If Env("SAP_IDIOMA") <> "" Then session.findById("wnd[0]/usr/txtRSYST-LANGU").text = Env("SAP_IDIOMA")
  If Err.Number <> 0 Then Sair 3, "tela de login diferente do esperado: " & Err.Description
  session.findById("wnd[0]").sendVKey 0
  Esperar
  ' "Usuario ja conectado": continuar sem encerrar as outras sessoes
  Err.Clear
  If ExisteJanela("wnd[1]") Then
    session.findById("wnd[1]/usr/radMULTI_LOGON_OPT2").select
    Err.Clear
    session.findById("wnd[1]/tbar[0]/btn[0]").press
    Esperar
  End If
  ' Ainda na tela de login (ou senha expirada pedindo troca) = falhou
  Err.Clear
  Dim naTelaLogin
  naTelaLogin = False
  session.findById "wnd[0]/usr/pwdRSYST-BCODE"
  If Err.Number = 0 Then naTelaLogin = True
  Err.Clear
  session.findById "wnd[1]/usr/pwdRSYST-NCODE"
  If Err.Number = 0 Then naTelaLogin = True
  Err.Clear
  If naTelaLogin Then
    Dim msg
    msg = TextoBarra()
    On Error Resume Next
    connection.CloseConnection
    Sair 2, "login recusado: " & msg
  End If
  comoConectou = comoConectou & "fez o login"
  ' Outras janelas informativas apos o login (ex.: mensagem do sistema): fecha com Enter
  For i = 1 To 3
    If ExisteJanela("wnd[1]") Then session.findById("wnd[1]").sendVKey 0 : Esperar
  Next
End Sub

' Fecha no Excel SO a planilha deste caminho, em qualquer Excel que esteja com ela aberta (as outras planilhas
' ficam como estao). Se aquele Excel ficar sem nenhuma planilha, fecha o Excel tambem.
' segundos > 0: espera ate esse tempo o SAP abrir a planilha (depois de exportar) para entao fechar.
Sub FecharPlanilhaNoExcel(caminho, segundos)
  Dim wb, app, t
  On Error Resume Next
  For t = 0 To segundos
    If ArquivoPreso(caminho) Then
      Err.Clear
      ' GetObject pelo caminho acha a pasta de trabalho no Excel que a abriu (inclusive outro Excel)
      Set wb = GetObject(caminho)
      If Err.Number = 0 And IsObject(wb) Then
        Set app = wb.Application
        wb.Close False
        If app.Workbooks.Count = 0 Then app.Quit
      End If
      Err.Clear
      WScript.Sleep 1500
      ' Ainda preso (Modo de Exibicao Protegida ou Excel que a automacao nao enxerga): fecha a janela pelo titulo
      If ArquivoPreso(caminho) Then
        sh.Run "powershell -NoProfile -ExecutionPolicy Bypass -File """ & fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "fechar-janela-excel.ps1") & """ -Nome """ & fso.GetFileName(caminho) & """", 0, True
        WScript.Sleep 2000
      End If
      Exit For
    End If
    If segundos > 0 Then WScript.Sleep 1000
  Next
  Err.Clear
End Sub

' True se o arquivo existe e esta aberto por outro programa (nao da para abrir para escrita).
Function ArquivoPreso(caminho)
  Dim f
  ArquivoPreso = False
  If Not fso.FileExists(caminho) Then Exit Function
  On Error Resume Next
  Err.Clear
  Set f = fso.OpenTextFile(caminho, 8, False)
  If Err.Number <> 0 Then
    ArquivoPreso = True
  Else
    f.Close
  End If
  Err.Clear
End Function

Function Dois(n)
  Dois = Right("0" & n, 2)
End Function


Function ExisteJanela(id)
  On Error Resume Next
  Dim w
  Err.Clear
  Set w = session.findById(id)
  ExisteJanela = (Err.Number = 0)
  Err.Clear
End Function

Function TextoBarra()
  On Error Resume Next
  TextoBarra = session.findById("wnd[0]/sbar").Text
  Err.Clear
End Function

Sub Esperar()
  On Error Resume Next
  Dim i
  For i = 1 To 600
    If Not session.Busy Then Exit For
    WScript.Sleep 200
  Next
  Err.Clear
End Sub

Function Env(nome)
  Dim v
  v = sh.ExpandEnvironmentStrings("%" & nome & "%")
  If v = "%" & nome & "%" Then v = ""
  Env = v
End Function

' Fecha a janela que o robo abriu (/i = so esta sessao) ou volta a sessao para a tela inicial.
Sub Fechar(codigo, mensagem)
  On Error Resume Next
  Dim j
  For j = 1 To 3
    If ExisteJanela("wnd[1]") Then session.findById("wnd[1]").close
  Next
  If sessaoCriada And Env("SAP_MANTER") = "1" Then
    ' ainda ha etapas nesta rodada: volta a janela do robo para a tela inicial e deixa aberta
    session.findById("wnd[0]/tbar[0]/okcd").text = "/n"
    session.findById("wnd[0]").sendVKey 0
    Esperar
  ElseIf sessaoCriada Then
    session.findById("wnd[0]/tbar[0]/okcd").text = "/i"
    session.findById("wnd[0]").sendVKey 0
    If Env("SAP_SESSAO_ARQ") <> "" Then
      If fso.FileExists(Env("SAP_SESSAO_ARQ")) Then fso.DeleteFile Env("SAP_SESSAO_ARQ"), True
    End If
  Else
    session.findById("wnd[0]/tbar[0]/okcd").text = "/n"
    session.findById("wnd[0]").sendVKey 0
    Esperar
  End If
  Sair codigo, mensagem
End Sub

Sub Sair(codigo, mensagem)
  WScript.StdOut.WriteLine "RESULTADO " & codigo & " " & mensagem
  WScript.Quit codigo
End Sub

' Guarda o ID da janela que o robo abriu, para as proximas etapas da rodada reaproveitarem.
Sub GravarSessao(id)
  Dim f
  On Error Resume Next
  Set f = fso.CreateTextFile(Env("SAP_SESSAO_ARQ"), True)
  f.Write id
  f.Close
  Err.Clear
End Sub

' Ultima etapa da rodada: fecha a janela que o robo abriu (se abriu) e apaga o registro. Nao conecta nem loga.
Sub Encerrar()
  Dim sapGui, app, linhaSes, idSes, s0, arq
  On Error Resume Next
  arq = Env("SAP_SESSAO_ARQ")
  If arq = "" Or Not fso.FileExists(arq) Then Sair 0, "nada a encerrar"
  linhaSes = Trim(fso.OpenTextFile(arq, 1).ReadAll())
  ' janela que ja existia (do usuario ou do login do robo): fica aberta e fica registrada para a proxima rodada
  If Left(linhaSes, 2) = "U|" Then Sair 0, "janela do SAP mantida (nao foi aberta pelo robo)"
  idSes = linhaSes
  If Mid(linhaSes, 2, 1) = "|" Then idSes = Mid(linhaSes, 3)
  Set sapGui = GetObject("SAPGUI")
  If Err.Number = 0 Then
    Set app = sapGui.GetScriptingEngine
    Set s0 = app.FindById(idSes)
    If Err.Number = 0 And IsObject(s0) Then
      s0.findById("wnd[0]/tbar[0]/okcd").text = "/i"
      s0.findById("wnd[0]").sendVKey 0
    End If
  End If
  Err.Clear
  fso.DeleteFile arq, True
  Sair 0, "janela do robo encerrada"
End Sub

' Sessao logada = existe e NAO esta na tela de login (espera ate 10 s se estiver ocupada).
Function SessaoLogada(s)
  Dim k, idTeste
  On Error Resume Next
  SessaoLogada = False
  For k = 1 To 50
    If Not s.Busy Then Exit For
    WScript.Sleep 200
  Next
  Err.Clear
  idTeste = s.Id
  If Err.Number <> 0 Then Err.Clear : Exit Function
  s.findById "wnd[0]/usr/pwdRSYST-BCODE"
  If Err.Number = 0 Then Exit Function
  Err.Clear
  SessaoLogada = True
End Function
