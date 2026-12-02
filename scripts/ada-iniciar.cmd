@echo off
rem Sobe o runtime local (127.0.0.1) e o worker da ADA. Guia: docsada.md
cd /d "%~dp0.."
node scriptsada-worker.mjs iniciar
pause
