@echo off
rem Encerra o worker e o runtime da ADA.
cd /d "%~dp0.."
node scriptsda-worker.mjs parar
pause
