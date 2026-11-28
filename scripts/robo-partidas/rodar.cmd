@echo off
rem Roda o robo uma vez. Sem argumento = automatico (o Agendador usa este).
rem Exemplos: rodar.cmd todas   /   rodar.cmd aberto --simular   /   rodar.cmd arquivo C:\pasta\export.xlsx
cd /d "%~dp0"
node robo-partidas.mjs %*
