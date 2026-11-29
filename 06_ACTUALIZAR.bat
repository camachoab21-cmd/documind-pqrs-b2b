@echo off
chcp 65001 >nul
title DocuMind + JARVIS - 06 Actualizar
cd /d "%~dp0"
echo ============================================================
echo  06 ACTUALIZAR - Consulta remotos; no fusiona ni hace push
echo ============================================================
powershell.exe -NoProfile -NoLogo -File "%~dp0scripts\documind_servicios.ps1" -Accion Actualizar
set "RESULT=%ERRORLEVEL%"
echo.
pause
exit /b %RESULT%
