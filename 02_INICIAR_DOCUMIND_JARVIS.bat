@echo off
chcp 65001 >nul
title DocuMind + JARVIS - 02 Iniciar
cd /d "%~dp0"
echo ============================================================
echo  02 INICIAR - Backend, frontend y agente local (loopback)
echo ============================================================
powershell.exe -NoProfile -NoLogo -File "%~dp0scripts\documind_servicios.ps1" -Accion Iniciar
set "RESULT=%ERRORLEVEL%"
if "%RESULT%" neq "0" (echo [ERROR] No se pudieron iniciar todos los servicios.)
echo.
pause
exit /b %RESULT%
