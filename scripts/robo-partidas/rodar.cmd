@echo off
rem Roda o robo uma vez. Sem argumento = automatico (o Agendador usa este).
rem Exemplos: rodar.cmd todas   /   rodar.cmd aberto --simular   /   rodar.cmd arquivo C:\pasta\export.xlsx
rem Node: usa o portatil da pasta (node\node.exe, sem instalar); senao o instalado no Windows.
cd /d "%~dp0"
set NODE=
if exist "%~dp0node\node.exe" set NODE="%~dp0node\node.exe"
if not defined NODE where node >nul 2>nul && set NODE=node
if not defined NODE if exist "C:\Program Files\nodejs\node.exe" set NODE="C:\Program Files\nodejs\node.exe"
if not defined NODE (
  echo Node.js nao encontrado: coloque o node.exe em %~dp0node\ ou instale a versao LTS de https://nodejs.org
  exit /b 1
)
%NODE% robo-partidas.mjs %*
