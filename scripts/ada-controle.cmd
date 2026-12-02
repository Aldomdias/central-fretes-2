@echo off
rem Janela que mostra se a ADA esta ligada, com botoes Ligar e Desligar.
cd /d "%~dp0.."
start "" powershell -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0ada-controle.ps1"
