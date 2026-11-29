@echo off
chcp 65001 >nul
title DocuMind + JARVIS - 04 Diagnostico
cd /d "%~dp0"
echo ============================================================
echo  04 DIAGNOSTICO - Entorno, puertos, configuracion y Git
echo ============================================================
powershell.exe -NoProfile -NoLogo -File "%~dp0scripts\documind_servicios.ps1" -Accion Diagnosticar
set "RESULT=%ERRORLEVEL%"
echo.
pause
exit /b %RESULT%
