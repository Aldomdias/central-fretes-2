@echo off
rem Roda o robo uma vez. Sem argumento = automatico (o Agendador usa este).
rem Exemplos: rodar.cmd todas   /   rodar.cmd aberto --simular   /   rodar.cmd arquivo C:\pasta\export.xlsx
cd /d "%~dp0"
set NODE=node
where node >nul 2>nul || set NODE="C:\Program Files\nodejs\node.exe"
if not "%NODE%"=="node" if not exist "C:\Program Files\nodejs\node.exe" (
  echo Node.js nao encontrado. Instale a versao LTS em https://nodejs.org e abra um Prompt de Comando NOVO.
  exit /b 1
)
%NODE% robo-partidas.mjs %*
