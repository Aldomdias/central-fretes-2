@echo off
rem Guarda a senha do SAP criptografada pelo Windows (so este usuario, neste PC, consegue abrir).
rem Rode de novo sempre que trocar a senha do SAP (ou depois de copiar a pasta para outro PC).
cd /d "%~dp0"
if not exist estado mkdir estado
powershell -NoProfile -Command "$p = Read-Host 'Senha do SAP (nao aparece na tela)' -AsSecureString; $p | ConvertFrom-SecureString | Set-Content -LiteralPath 'estado\senha-sap.dat'"
if errorlevel 1 (
  echo Nao foi possivel guardar a senha.
  pause
  exit /b 1
)
if exist estado\login-bloqueado.txt del estado\login-bloqueado.txt
echo.
echo Senha guardada. O robo volta a tentar o login na proxima rodada.
pause
