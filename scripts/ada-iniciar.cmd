@echo off
rem Sobe o runtime local (127.0.0.1) e o worker da ADA. Guia: docsda.md
cd /d "%~dp0.."
node scriptsda-worker.mjs iniciar
pause
