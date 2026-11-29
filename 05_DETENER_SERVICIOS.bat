@echo off
chcp 65001 >nul
title DocuMind + JARVIS - 05 Detener
cd /d "%~dp0"
echo ============================================================
echo  05 DETENER - Solo procesos iniciados por 02_INICIAR
echo ============================================================
powershell.exe -NoProfile -NoLogo -File "%~dp0scripts\documind_servicios.ps1" -Accion Detener
set "RESULT=%ERRORLEVEL%"
echo.
pause
exit /b %RESULT%
