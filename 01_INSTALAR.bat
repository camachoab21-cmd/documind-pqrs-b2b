@echo off
chcp 65001 >nul
title DocuMind + JARVIS - 01 Instalar
cd /d "%~dp0"
echo ============================================================
echo  01 INSTALAR - Prepara dependencias sin borrar datos ni .env
echo ============================================================
powershell.exe -NoProfile -NoLogo -File "%~dp0scripts\documind_servicios.ps1" -Accion Instalar
set "RESULT=%ERRORLEVEL%"
if "%RESULT%" neq "0" (echo [ERROR] Instalacion incompleta. Revise el mensaje anterior.)
echo.
pause
exit /b %RESULT%
