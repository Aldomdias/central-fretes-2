# Janela de controle da ADA: mostra se esta ligada e tem botoes Ligar e Desligar. Abrir por scripts/ada-controle.cmd
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$raiz = Split-Path $PSScriptRoot -Parent
$dir = if ($env:ADA_DIR) { $env:ADA_DIR } else { Join-Path $env:LOCALAPPDATA 'amd-ada' }

$j = New-Object Windows.Forms.Form
$j.Text = 'ADA - Assistente Digital AMD'
$j.ClientSize = New-Object Drawing.Size(380, 235)
$j.FormBorderStyle = 'FixedSingle'; $j.MaximizeBox = $false; $j.StartPosition = 'CenterScreen'
$j.Font = New-Object Drawing.Font('Segoe UI', 10); $j.BackColor = 'White'
function Novo($tipo, $x, $y, $w, $h, $texto) {
  $c = New-Object "Windows.Forms.$tipo"; $c.SetBounds($x, $y, $w, $h); $c.Text = $texto; $j.Controls.Add($c); $c
}
$luz = Novo 'Label' 18 12 46 46 ([string][char]0x25CF); $luz.Font = New-Object Drawing.Font('Segoe UI', 28); $luz.ForeColor = 'Gray'
$titulo = Novo 'Label' 68 20 300 32 'Verificando...'; $titulo.Font = New-Object Drawing.Font('Segoe UI', 14, [Drawing.FontStyle]::Bold)
$detalhe = Novo 'Label' 22 66 345 66 ''
$ultima = Novo 'Label' 22 134 345 40 ''; $ultima.ForeColor = 'DimGray'
$ligar = Novo 'Button' 22 184 160 36 'Ligar'
$desligar = Novo 'Button' 198 184 160 36 'Desligar'
$script:acao = $null; $script:consulta = $null; $script:pausa = 0; $script:saida = $null

function Iniciar-Node($argumento) {
  $script:saida = [IO.Path]::GetTempFileName()
  Start-Process node -ArgumentList "scripts/ada-worker.mjs $argumento" -WorkingDirectory $raiz -WindowStyle Hidden -PassThru -RedirectStandardOutput $script:saida -RedirectStandardError "$($script:saida).erro"
}
function Ler-Saida { $t = ''; foreach ($a in $script:saida, "$($script:saida).erro") { $t += [IO.File]::ReadAllText($a, [Text.Encoding]::UTF8); Remove-Item $a -ErrorAction SilentlyContinue }; $t.Trim() }
function Mostrar($t) {
  $rt = $t -match 'runtime: no ar'; $wk = $t -match 'worker: rodando'
  if ($rt -and $wk) { $titulo.Text = 'ADA ligada'; $luz.ForeColor = 'ForestGreen' }
  elseif ($rt -or $wk) { $titulo.Text = 'ADA incompleta'; $luz.ForeColor = 'DarkOrange' }
  else { $titulo.Text = 'ADA desligada'; $luz.ForeColor = 'Firebrick' }
  $livre = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB
  $detalhe.Text = "Modelo de IA: $(if ($rt) { 'no ar' } else { 'parado' })`nAtendimento da fila: $(if ($wk) { 'rodando' } else { 'parado' })`nMem$([char]0xF3)ria livre no computador: $($livre.ToString('0.0')) GB"
  $log = Join-Path $dir 'worker.log'
  $linha = if (Test-Path $log) { Get-Content $log -Encoding UTF8 -Tail 30 | Where-Object { $_ -match '#\d+' } | Select-Object -Last 1 }
  $ultima.Text = ''
  if ($linha -match '^(\S+)\s+(#.*)$') { $fala = $Matches[2]; $ultima.Text = "$(([datetime]$Matches[1]).ToLocalTime().ToString('dd/MM HH:mm'))  $fala" }
  $ligar.Enabled = -not ($rt -and $wk); $desligar.Enabled = $rt -or $wk
}
function Agir($argumento, $texto) {
  if ($script:consulta) { try { $script:consulta.WaitForExit(8000) | Out-Null } catch {}; $script:consulta = $null }
  $ligar.Enabled = $false; $desligar.Enabled = $false; $titulo.Text = $texto; $luz.ForeColor = 'DarkOrange'
  $script:acao = Iniciar-Node $argumento
}
$ligar.Add_Click({ Agir 'iniciar' 'Ligando...' })
$desligar.Add_Click({ Agir 'parar' 'Desligando...' })
$relogio = New-Object Windows.Forms.Timer; $relogio.Interval = 500
$relogio.Add_Tick({
  if ($script:acao) {
    if (-not $script:acao.HasExited) { return }
    $t = Ler-Saida; $script:acao = $null; $script:pausa = 0
    if ($t -match 'Erro:') { [Windows.Forms.MessageBox]::Show($t, 'ADA') | Out-Null }
  }
  if ($script:consulta) {
    if ($script:consulta.HasExited) { Mostrar (Ler-Saida); $script:consulta = $null; $script:pausa = 20 }
    return
  }
  if ($script:pausa-- -le 0) { $script:consulta = Iniciar-Node 'status' }
})
$relogio.Start()
if ($args -contains '-Testar') { $fim = New-Object Windows.Forms.Timer; $fim.Interval = 6000; $fim.Add_Tick({ [Console]::WriteLine("$($titulo.Text) | $($detalhe.Text) | $($ultima.Text)"); $j.Close() }); $fim.Start() }
[Windows.Forms.Application]::Run($j)
