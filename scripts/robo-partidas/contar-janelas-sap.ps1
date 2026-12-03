# Conta as janelas de sessao do SAP GUI abertas na tela (classe SAP_FRONTEND_SESSION) e mostra os titulos.
# Usado pelo robo antes de logar: se ha janela do SAP na tela e o robo nao enxerga a conexao, ele nao loga de novo.
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class JanelasSapRobo {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder s, int n);
}
"@
$script:n = 0
$script:titulos = @()
$cb = [JanelasSapRobo+EnumWindowsProc]{
  param($h, $l)
  $c = New-Object System.Text.StringBuilder 256
  [void][JanelasSapRobo]::GetClassName($h, $c, 256)
  if ($c.ToString() -eq 'SAP_FRONTEND_SESSION' -and [JanelasSapRobo]::IsWindowVisible($h)) {
    $t = New-Object System.Text.StringBuilder 256
    [void][JanelasSapRobo]::GetWindowText($h, $t, 256)
    $script:n++
    $script:titulos += $t.ToString()
  }
  return $true
}
[void][JanelasSapRobo]::EnumWindows($cb, [IntPtr]::Zero)
Write-Output ("{0}|{1}" -f $script:n, ($script:titulos -join '; '))
