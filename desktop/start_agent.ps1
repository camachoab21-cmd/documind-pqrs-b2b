$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$python = Join-Path $here '.venv\Scripts\python.exe'

if (-not (Test-Path $python)) {
  Write-Host 'Creando entorno aislado del agente local...' -ForegroundColor Cyan
  python -m venv (Join-Path $here '.venv')
}

& $python -c 'import cv2, pywinauto' 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Instalando dependencias del agente local...' -ForegroundColor Cyan
  & $python -m pip install --disable-pip-version-check -r (Join-Path $here 'requirements.txt')
}

if (-not $env:JARVIS_ALLOWED_DIRS) {
  $default = Join-Path $env:USERPROFILE 'Documents'
  Write-Host "Directorio permitido por defecto: $default" -ForegroundColor DarkGray
  Write-Host 'Puedes definir JARVIS_ALLOWED_DIRS con rutas separadas por ;' -ForegroundColor DarkGray
}

Write-Host 'Iniciando JARVIS Desktop Agent en 127.0.0.1:8765...' -ForegroundColor Green
& $python (Join-Path $here 'jarvis_desktop.py')
