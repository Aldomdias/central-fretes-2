' Robo de partidas SAP: roda a FBL1N numa variante, troca as datas e exporta a planilha.
' Chamado pelo robo-partidas.mjs (nao precisa rodar a mao):
'   cscript //nologo sap-fbl1n.vbs <variante> <modo ABERTO|COMP|TODAS> <data_de dd.mm.aaaa> <data_ate dd.mm.aaaa> <arquivo.xlsx>
' Login (so se o SAP estiver fechado/deslogado): variaveis de ambiente SAP_CONEXAO, SAP_MANDANTE, SAP_USUARIO,
' SAP_IDIOMA, SAP_SENHA e SAP_LOGON_EXE (passadas pelo robo; a senha vem do arquivo criptografado, nunca daqui).
'
' Codigos de saida: 0 ok | 2 login falhou (o robo para e nao tenta de novo) | 3 tela/campo diferente do esperado
'                   4 nenhuma partida no periodo | 5 SAP nao abriu | 6 exportacao nao gerou o arquivo
Option Explicit

Dim args, variante, modo, dataDe, dataAte, arquivo
Set args = WScript.Arguments
If args.Count < 5 Then Sair 3, "uso: sap-fbl1n.vbs <variante> <modo> <de> <ate> <arquivo>"
variante = args(0) : modo = UCase(args(1)) : dataDe = args(2) : dataAte = args(3) : arquivo = args(4)

Dim sh, fso
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

Dim application, connection, session, sessaoCriada, comoConectou, abriuLogon
abriuLogon = "nao"
sessaoCriada = False
comoConectou = ""
ConectarSap
If Not connection Is Nothing Then FaxinaJanelas

' ---------------------------------------------------------------- ZMMCTE_PED_LOG (fila de chaves)
' Modo REPROCESSAR: <variante> = arquivo .txt com uma chave por linha; <de>/<ate> = periodo do log.
If modo = "REPROCESSAR" Then ReprocessarChaves variante, dataDe, dataAte

' ---------------------------------------------------------------- FBL1N
On Error Resume Next
session.findById("wnd[0]").maximize
session.findById("wnd[0]/tbar[0]/okcd").text = "/nFBL1N"
session.findById("wnd[0]").sendVKey 0
Esperar
' Obter variante (Shift+F5)
session.findById("wnd[0]").sendVKey 17
Esperar
session.findById("wnd[1]/usr/txtV-LOW").text = variante
session.findById("wnd[1]/tbar[0]/btn[8]").press
Esperar
If Err.Number <> 0 Then Fechar 3, "nao consegui carregar a variante " & variante & ": " & Err.Description
Err.Clear

' Datas do periodo (os campos padrao da FBL1N)
Select Case modo
  Case "ABERTO"
    PreencherCampo "wnd[0]/usr/ctxtPA_STIDA", dataAte
  Case "COMP"
    PreencherCampo "wnd[0]/usr/ctxtSO_AUGDT-LOW", dataDe
    PreencherCampo "wnd[0]/usr/ctxtSO_AUGDT-HIGH", dataAte
  Case "TODAS"
    PreencherCampo "wnd[0]/usr/ctxtSO_BUDAT-LOW", dataDe
    PreencherCampo "wnd[0]/usr/ctxtSO_BUDAT-HIGH", dataAte
  Case Else
    Fechar 3, "modo desconhecido: " & modo
End Select

' Executar (F8)
session.findById("wnd[0]").sendVKey 8
Esperar
Dim barra
barra = TextoBarra()
If InStr(1, barra, "Nenhuma partida", vbTextCompare) > 0 Or InStr(1, barra, "No items", vbTextCompare) > 0 Then
  Fechar 4, barra
End If

' Exportar: mesmo caminho da gravacao (Shift+F4 -> salvar arquivo)
' A planilha da rodada anterior pode ter ficado aberta no Excel (o SAP abre depois de exportar): fecha so ela.
FecharPlanilhaNoExcel arquivo, 0
If fso.FileExists(arquivo) Then fso.DeleteFile arquivo, True
' Ainda preso (Excel que nao deu para fechar): exporta com outro nome em vez de parar a rodada
' Usa o nome RESERVA fixo (todas_2.xlsx): o "Memorizar minha decisao" do SAP vale por nome de arquivo,
' entao um nome novo a cada vez faria o SAP perguntar em toda rodada.
If fso.FileExists(arquivo) Then
  Dim reserva
  reserva = fso.BuildPath(fso.GetParentFolderName(arquivo), fso.GetBaseName(arquivo) & "_2.xlsx")
  FecharPlanilhaNoExcel reserva, 0
  If fso.FileExists(reserva) Then fso.DeleteFile reserva, True
  If fso.FileExists(reserva) Then Fechar 6, "as duas planilhas da exportacao estao presas no Excel (" & fso.GetFileName(arquivo) & " e " & fso.GetFileName(reserva) & "); feche o Excel"
  arquivo = reserva
End If
Err.Clear
session.findById("wnd[0]").sendVKey 16
Esperar
session.findById("wnd[1]/tbar[0]/btn[20]").press
Esperar
' DY_PATH = pasta, DY_FILENAME = nome do arquivo (caminho inteiro no DY_PATH faz o SAP criar uma PASTA com esse nome)
Err.Clear
session.findById("wnd[1]/usr/ctxtDY_PATH").text = fso.GetParentFolderName(arquivo)
If Err.Number <> 0 Then Fechar 3, "janela de exportacao diferente do esperado (campo DY_PATH): " & Err.Description
session.findById("wnd[1]/usr/ctxtDY_FILENAME").text = fso.GetFileName(arquivo)
If Err.Number <> 0 Then Fechar 3, "janela de exportacao sem o campo do nome do arquivo (DY_FILENAME): " & Err.Description
session.findById("wnd[1]/tbar[0]/btn[0]").press
Esperar
' Arquivo ja existente (nao deveria: foi apagado antes) -> "Substituir"
If ExisteJanela("wnd[1]") Then session.findById("wnd[1]/tbar[0]/btn[11]").press
Err.Clear

Dim espera
espera = 0
Do While Not fso.FileExists(arquivo) And espera < 120
  WScript.Sleep 1000
  espera = espera + 1
Loop
If Not fso.FileExists(arquivo) Then Fechar 6, "o SAP nao gerou o arquivo " & arquivo
' Se o SAP abriu a planilha no Excel, fecha (sem salvar: e so a exportacao). Espera ate 15 s ela aparecer.
FecharPlanilhaNoExcel arquivo, 15
WScript.StdOut.WriteLine "ARQUIVO " & arquivo

Fechar 0, "ok (" & comoConectou & ")"

' ================================================================ rotinas
Sub ConectarSap()
  Dim sapGui, i, c
  On Error Resume Next
  Set sapGui = GetObject("SAPGUI")
  If Err.Number <> 0 Or Not IsObject(sapGui) Then
    Err.Clear
    abriuLogon = "sim"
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
    Set c = application.Children(CInt(i))
    usuario = ""
    transacao = ""
    For j = 0 To c.Children.Count - 1
      Err.Clear
      Set s = c.Children(CInt(j))
      If Err.Number <> 0 Then transacao = transacao & "(erro janela " & j & ": " & Err.Description & ") "
      Err.Clear
      If s.Info.User <> "" Then usuario = s.Info.User
      transacao = transacao & s.Info.Transaction & " "
      If Err.Number <> 0 Then transacao = transacao & "(erro info: " & Err.Description & ") "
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
      Set s = connection.Children(CInt(i))
      transacao = UCase(s.Info.Transaction)
      If Not s.Busy And s.Info.User <> "" And (transacao = "SESSION_MANAGER" Or transacao = "S000" Or transacao = "SMEN") Then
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
        Set session = connection.Children(CInt(connection.Children.Count - 1))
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

  ' Ninguem logado: faz o login
  Fazerlogin
End Sub

Sub Fazerlogin()
  Dim senha, i
  ' Trava: o robo ja fez login ha pouco e mesmo assim nao enxerga o SAP aberto (contexto diferente do Windows):
  ' logar de novo so abriria mais janelas. Para e avisa.
  ' Trava: ha janela do SAP na tela mas o robo nao enxerga a conexao -> logar so abriria mais janelas.
  ' Sem janela do SAP na tela, pode logar. Se nao der para contar as janelas, vale a trava de 1 hora.
  Dim telas
  telas = JanelasSapNaTela()
  If telas = "" Then
    If Env("SAP_PODE_LOGAR") = "0" Then Sair 3, "nao enxerga o SAP aberto e ja fez login ha menos de 1 hora; nao vai logar de novo (" & Diagnostico() & "; " & comoConectou & ")"
  ElseIf CLng(Split(telas, "|")(0)) > 0 Then
    Sair 3, "ha " & Split(telas, "|")(0) & " janela(s) do SAP na tela que o robo nao consegue usar (" & Split(telas, "|")(1) & "); nao vai logar de novo. " & Diagnostico()
  End If
  senha = Env("SAP_SENHA")
  If senha = "" Then Sair 2, "SAP deslogado e sem senha guardada (rode guardar-senha-sap.cmd)"
  On Error Resume Next
  Err.Clear
  Set connection = application.OpenConnection(Env("SAP_CONEXAO"), True)
  If Err.Number <> 0 Then Sair 5, "nao abriu a conexao '" & Env("SAP_CONEXAO") & "': " & Err.Description
  Set session = connection.Children(0)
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
  If naTelaLogin Or session.Info.User = "" Then
    Dim msg
    msg = TextoBarra()
    On Error Resume Next
    connection.CloseConnection
    Sair 2, "login recusado: " & msg
  End If
  comoConectou = comoConectou & "fez o login; " & Diagnostico()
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

' Reprocessa na ZMMCTE_PED_LOG so as chaves do arquivo (mesmos passos do robo de Escrituracao).
' Sai com 0 (reprocessou), 4 (nenhuma das chaves esta no log ainda) ou 3 (tela diferente do esperado).
Sub ReprocessarChaves(arqChaves, de, ate)
  Const GRADE_LOG = "wnd[0]/usr/cntlGRID1/shellcont/shell/shellcont[1]/shell"
  Dim passo, msgFim
  On Error Resume Next
  If Not fso.FileExists(arqChaves) Then Fechar 3, "arquivo de chaves nao encontrado: " & arqChaves
  ' Chaves na area de transferencia (o SAP cola com "Carregar da area de transferencia")
  sh.Run "cmd /c clip < """ & arqChaves & """", 0, True
  Err.Clear
  passo = "abrir a ZMMCTE_PED_LOG"
  session.findById("wnd[0]").maximize
  session.findById("wnd[0]/tbar[0]/okcd").text = "/NZMMCTE_PED_LOG"
  session.findById("wnd[0]").sendVKey 0
  Esperar
  passo = "periodo"
  session.findById("wnd[0]/usr/ctxtS_DATA-LOW").text = de
  session.findById("wnd[0]/usr/ctxtS_DATA-HIGH").text = ate
  passo = "colar as chaves"
  session.findById("wnd[0]/usr/btn%_S_CHAVE_%_APP_%-VALU_PUSH").press
  Esperar
  session.findById("wnd[1]/tbar[0]/btn[16]").press
  session.findById("wnd[1]/tbar[0]/btn[24]").press
  session.findById("wnd[1]/tbar[0]/btn[8]").press
  Esperar
  passo = "executar"
  session.findById("wnd[0]/usr/chkP_ERRO").Selected = False
  session.findById("wnd[0]/usr/chkP_TODE").Selected = True
  If Err.Number <> 0 Then Fechar 3, "ZMMCTE_PED_LOG diferente do esperado (" & passo & "): " & Err.Description
  session.findById("wnd[0]/tbar[1]/btn[8]").press
  Esperar
  ' Sem grade = nenhuma das chaves chegou no log ainda (XML ainda nao processado pela Verum/SAP)
  Err.Clear
  session.findById(GRADE_LOG).setCurrentCell -1, ""
  If Err.Number <> 0 Then Fechar 4, "nenhuma das chaves esta no log da ZMMCTE_PED_LOG ainda (" & TextoBarra() & ")"
  passo = "reprocessar"
  session.findById(GRADE_LOG).SelectAll
  session.findById("wnd[0]/tbar[1]/btn[13]").press
  Esperar
  If Err.Number <> 0 Then Fechar 3, "falhou ao reprocessar: " & Err.Description
  ' Mensagem de confirmacao, se aparecer
  If ExisteJanela("wnd[1]") Then session.findById("wnd[1]").sendVKey 0 : Esperar
  msgFim = TextoBarra()
  session.findById("wnd[0]/tbar[0]/btn[3]").press
  Esperar
  If msgFim <> "" Then msgFim = " (" & msgFim & ")"
  Fechar 0, "reprocessado" & msgFim & " - " & comoConectou
End Sub

' Faxina: fecha janelas do SAP paradas na tela inicial (Easy Access) que estao sobrando, mantendo so a que o robo
' usa. Janela em outra transacao (alguem trabalhando) nunca e tocada. Conexao extra em que TODAS as janelas estao
' paradas na tela inicial tambem e fechada (era um login a mais). Nada em andamento e perdido.
Function NaTelaInicial(s)
  Dim tr
  On Error Resume Next
  tr = UCase(s.Info.Transaction)
  NaTelaInicial = (Not s.Busy) And (tr = "SESSION_MANAGER" Or tr = "S000" Or tr = "SMEN")
  Err.Clear
End Function

Sub FaxinaJanelas()
  Dim i, j, c, s, todasParadas, fechadas
  On Error Resume Next
  fechadas = 0
  ' conexoes extras inteiras paradas na tela inicial
  For i = application.Children.Count - 1 To 0 Step -1
    Set c = application.Children(CInt(i))
    If c.Id <> connection.Id Then
      If c.Children.Count > 0 Then
        todasParadas = True
        For j = 0 To c.Children.Count - 1
          If Not NaTelaInicial(c.Children(CInt(j))) Then todasParadas = False
        Next
        If todasParadas And InStr(1, c.Description, Env("SAP_CONEXAO"), vbTextCompare) > 0 Then
          fechadas = fechadas + c.Children.Count
          c.CloseConnection
          WScript.Sleep 1000
        End If
      End If
    End If
  Next
  ' janelas a mais na conexao do robo
  For j = connection.Children.Count - 1 To 0 Step -1
    Set s = connection.Children(CInt(j))
    If s.Id <> session.Id Then
      If NaTelaInicial(s) Then
        s.findById("wnd[0]/tbar[0]/okcd").text = "/i"
        s.findById("wnd[0]").sendVKey 0
        fechadas = fechadas + 1
        WScript.Sleep 500
      End If
    End If
  Next
  If fechadas > 0 Then comoConectou = comoConectou & " (faxina: " & fechadas & " janela(s) parada(s) fechada(s))"
  Err.Clear
End Sub

' Janelas do SAP abertas na tela (contar-janelas-sap.ps1): "N|titulos", ou "" se nao deu para contar.
Function JanelasSapNaTela()
  Dim ex, saida
  On Error Resume Next
  JanelasSapNaTela = ""
  Set ex = sh.Exec("powershell -NoProfile -ExecutionPolicy Bypass -File """ & fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "contar-janelas-sap.ps1") & """")
  If Err.Number <> 0 Then Err.Clear : Exit Function
  saida = Trim(ex.StdOut.ReadAll())
  If InStr(saida, "|") > 0 And IsNumeric(Split(saida, "|")(0)) Then JanelasSapNaTela = saida
  Err.Clear
End Function

' Para o log: quantas conexoes o robo enxerga e se ele mesmo teve de abrir o SAP Logon.
Function Diagnostico()
  On Error Resume Next
  Dim n
  n = -1
  n = application.Children.Count
  Diagnostico = "conexoes visiveis ao robo: " & n & "; SAP Logon aberto pelo robo: " & abriuLogon
  Err.Clear
End Function

Sub PreencherCampo(id, valor)
  On Error Resume Next
  Err.Clear
  session.findById(id).text = valor
  If Err.Number <> 0 Then Fechar 3, "campo " & id & " nao encontrado na FBL1N: " & Err.Description
End Sub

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
  If sessaoCriada Then
    session.findById("wnd[0]/tbar[0]/okcd").text = "/i"
    session.findById("wnd[0]").sendVKey 0
  Else
    session.findById("wnd[0]/tbar[0]/okcd").text = "/n"
    session.findById("wnd[0]").sendVKey 0
  End If
  Sair codigo, mensagem
End Sub

Sub Sair(codigo, mensagem)
  WScript.StdOut.WriteLine "RESULTADO " & codigo & " " & mensagem
  WScript.Quit codigo
End Sub
