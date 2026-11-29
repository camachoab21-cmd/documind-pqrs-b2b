@echo off
chcp 65001 >nul
title DocuMind + JARVIS - 03 Pruebas
cd /d "%~dp0"
echo ============================================================
echo  03 PRUEBAS - Suite backend y compilacion del frontend
echo  Opcional: JARVIS_INTEGRACION=1 ejecuta pruebas reales de BD
echo ============================================================
powershell.exe -NoProfile -NoLogo -File "%~dp0scripts\documind_servicios.ps1" -Accion Probar
set "RESULT=%ERRORLEVEL%"
if "%RESULT%" neq "0" (echo [ERROR] Las pruebas detectaron fallos.)
echo.
pause
exit /b %RESULT%
