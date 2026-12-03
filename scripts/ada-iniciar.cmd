@echo off
rem Sobe o runtime local (127.0.0.1) e o worker da ADA. Guia: docs/ada.md
cd /d "%~dp0.."
node scripts/ada-worker.mjs iniciar
pause
