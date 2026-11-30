@echo off
rem Abre o painel dos robos da Central de Fretes no navegador. Deixe esta janela aberta enquanto usa.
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
%NODE% painel.mjs
pause
