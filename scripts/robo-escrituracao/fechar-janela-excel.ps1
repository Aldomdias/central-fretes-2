# Fecha SO as janelas do Excel cujo titulo tem o nome do arquivo (ex.: "todas.xlsx - Excel" ou
# "todas.xlsx  -  Modo de Exibicao Protegida - Excel"). Equivale a clicar no X daquela janela:
# as outras planilhas abertas nao sao tocadas. Funciona com a tela bloqueada (manda a mensagem, sem clicar).
param([Parameter(Mandatory = $true)][string]$Nome)
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class JanelasRobo {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr w, IntPtr l);
}
"@
$alvo = $Nome.ToLower()
$base = [IO.Path]::GetFileNameWithoutExtension($Nome).ToLower()
$fechadas = 0
$cb = [JanelasRobo+EnumWindowsProc]{
  param($h, $l)
  $t = New-Object System.Text.StringBuilder 512
  $c = New-Object System.Text.StringBuilder 256
  [void][JanelasRobo]::GetWindowText($h, $t, 512)
  [void][JanelasRobo]::GetClassName($h, $c, 256)
  # XLMAIN = janela do Excel; o titulo comeca pelo nome do arquivo
  $titulo = $t.ToString().ToLower()
  # com ou sem a extensao no titulo ("todas.xlsx - Excel" / "todas - Excel")
  if ($c.ToString() -eq 'XLMAIN' -and ($titulo.StartsWith($alvo) -or $titulo.StartsWith($base + ' '))) {
    [void][JanelasRobo]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)  # WM_CLOSE
    $script:fechadas++
  }
  return $true
}
[void][JanelasRobo]::EnumWindows($cb, [IntPtr]::Zero)
Write-Output $fechadas
