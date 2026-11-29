@echo off
title DocuMind + PQRS - Detener Servicios
color 0E

echo ========================================================
echo   DETENIENDO SERVICIOS DE DOCUMIND + PQRS UNIFICADO
echo ========================================================
echo.

:: 1. Detener procesos de Node.js del backend y frontend
echo [1/2] Deteniendo unicamente procesos registrados por 02_INICIAR_DOCUMIND_JARVIS.bat...
powershell.exe -NoProfile -NoLogo -File "%~dp0scripts\documind_servicios.ps1" -Accion Detener

:: 2. Detener contenedores Docker
echo [2/2] Deteniendo contenedores Docker de la Actividad...
cd /d "%~dp0"
docker compose down >nul 2>&1

echo.
echo ========================================================
echo [OK] Todos los servicios detenidos exitosamente.
echo Memoria RAM liberada. Tus datos en PostgreSQL estan seguros.
echo ========================================================
echo.
pause
