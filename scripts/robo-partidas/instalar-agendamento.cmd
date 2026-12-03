@echo off
rem Cria (ou recria) a tarefa no Agendador do Windows: roda o robo a cada N minutos (padrao 10).
rem Uso: instalar-agendamento.cmd        (10 min)
rem      instalar-agendamento.cmd 5      (5 min)
rem O horario e os dias em que ele trabalha ficam no config.json ("janela").
cd /d "%~dp0"
set MIN=%1
if "%MIN%"=="" set MIN=10
schtasks /Create /F /TN "Central Fretes - Robo Partidas SAP" /SC MINUTE /MO %MIN% /RL LIMITED /IT /TR "wscript.exe \"%~dp0rodar-oculto.vbs\""
echo.
echo Tarefa criada: a cada %MIN% minutos, so com o usuario logado no Windows (o SAP GUI precisa da tela).
echo Para parar: remover-agendamento.cmd
pause
