@echo off
rem Roda o robo de Correcao de saldo. Antes: na Central, Correcao de saldo > "Baixar dados para o Excel (.xlsx)".
rem Exemplos: rodar.cmd   /   rodar.cmd --simular   /   rodar.cmd C:\pasta\dados-correcao-saldo.xlsx
rem Node: usa o portatil (node\node.exe nesta pasta ou em ..\node\node.exe, sem instalar); senao o instalado no Windows.
cd /d "%~dp0"
set NODE=
if exist "%~dp0node\node.exe" set NODE="%~dp0node\node.exe"
if not defined NODE if exist "%~dp0..\node\node.exe" set NODE="%~dp0..\node\node.exe"
if not defined NODE where node >nul 2>nul && set NODE=node
if not defined NODE if exist "C:\Program Files\nodejs\node.exe" set NODE="C:\Program Files\nodejs\node.exe"
if not defined NODE (
  echo Node.js nao encontrado: coloque o node.exe em %~dp0..\node\ ou instale a versao LTS de https://nodejs.org
  pause
  exit /b 1
)
%NODE% robo-saldo.mjs %*
echo.
if not defined ROBO_PAINEL pause
