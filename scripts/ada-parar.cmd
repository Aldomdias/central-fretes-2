@echo off
rem Encerra o worker e o runtime da ADA.
cd /d "%~dp0.."
node scripts/ada-worker.mjs parar
pause
