# Instalador del agente local de JARVIS para Windows.
# Descargado desde la aplicación autenticada; no contiene secretos.
# Uso típico:
#   .\install-jarvis-agent.ps1 -Token "<token-entregado-al-vincular>"
#   .\install-jarvis-agent.ps1 -Update
param(
  [string]$Token = '',
  [string]$ApiBase = '__API_BASE__',
  [string]$RepoRaw = 'https://raw.githubusercontent.com/camachoab21-cmd/documind-pqrs-b2b/codex/documind-jarvis/desktop',
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'DocumindJarvis'),
  [string]$FrontendUrl = '',
  [switch]$Update,
  [switch]$InstallTask
)

$ErrorActionPreference = 'Stop'
$archivos = @(
  'jarvis_desktop.py', 'jarvis_widget.py', 'camera_tools.py',
  'windows_tools.py', 'safe_files.py', 'requirements.txt'
)

if ($ApiBase -like '*__API_BASE__*' -or [string]::IsNullOrWhiteSpace($ApiBase)) {
  throw 'Descarga el instalador desde la página de JARVIS de tu cuenta; así se configura la API pública.'
}
if (-not ($ApiBase -match '^https://')) {
  throw 'La API debe usar HTTPS en el entorno publicado.'
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Write-Host 'Descargando componentes del agente...' -ForegroundColor Cyan
foreach ($nombre in $archivos) {
  $destino = Join-Path $InstallDir $nombre
  $url = "$RepoRaw/$nombre"
  try {
    Invoke-WebRequest -Uri $url -OutFile $destino -UseBasicParsing -TimeoutSec 60
  } catch {
    throw "No se pudo descargar $url. Comprueba la rama publicada y tu conexión."
  }
}

$configPath = Join-Path $InstallDir 'config.json'
$config = $null
if (Test-Path $configPath) {
  try { $config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json } catch { $config = $null }
}

if (-not $Update) {
  if ([string]::IsNullOrWhiteSpace($Token)) { $Token = $env:JARVIS_AGENT_TOKEN }
  if ([string]::IsNullOrWhiteSpace($Token) -and $config -and $config.token) { $Token = $config.token }
  if ([string]::IsNullOrWhiteSpace($Token)) {
    $seguro = Read-Host 'Pega el token de dispositivo (oculto)' -AsSecureString
    $Ptr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
    try { $Token = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($Ptr) } finally {
      [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Ptr)
    }
  }
  if ($Token.Length -lt 24) { throw 'El token de dispositivo no es válido.' }
} else {
  if (-not $config -or -not $config.token) { throw 'No hay una vinculación previa. Instala primero el agente.' }
  $Token = $config.token
}

if ([string]::IsNullOrWhiteSpace($FrontendUrl)) {
  $FrontendUrl = $ApiBase -replace '/api/?$', ''
}

$config = @{
  apiBase     = $ApiBase
  frontendUrl = $FrontendUrl
  token       = $Token
  installedAt = (Get-Date).ToUniversalTime().ToString('o')
}
$config | ConvertTo-Json -Compress | Set-Content -LiteralPath $configPath -Encoding UTF8
try {
  $cuenta = "$env:USERDOMAIN\$env:USERNAME"
  icacls $configPath /inheritance:r /grant "${cuenta}:F" | Out-Null
} catch {
  Write-Warning 'No se pudo restringir la ACL del archivo de configuración.'
}

$pythonExe = (Get-Command python -ErrorAction Stop).Source
$venvPython = Join-Path $InstallDir '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPython)) {
  Write-Host 'Creando entorno virtual aislado...' -ForegroundColor Cyan
  & $pythonExe -m venv (Join-Path $InstallDir '.venv')
}
& $venvPython -m pip install --disable-pip-version-check --upgrade pip | Out-Null
& $venvPython -m pip install --disable-pip-version-check -r (Join-Path $InstallDir 'requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron instalar las dependencias del agente.' }

$runner = Join-Path $InstallDir 'run_agent.ps1'
@'
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfg = Get-Content -LiteralPath (Join-Path $dir 'config.json') -Raw | ConvertFrom-Json
$env:JARVIS_CLOUD_URL = $cfg.apiBase
$env:JARVIS_AGENT_TOKEN = $cfg.token
$pythonw = Join-Path $dir '.venv\Scripts\pythonw.exe'
if (-not (Test-Path $pythonw)) { $pythonw = Join-Path $dir '.venv\Scripts\python.exe' }
Start-Process -FilePath $pythonw -ArgumentList @((Join-Path $dir 'jarvis_desktop.py')) -WorkingDirectory $dir -WindowStyle Hidden
Start-Process -FilePath $pythonw -ArgumentList @((Join-Path $dir 'jarvis_widget.py')) -WorkingDirectory $dir -WindowStyle Hidden
'@ | Set-Content -LiteralPath $runner -Encoding UTF8

$sc = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\JARVIS Desktop.lnk'))
$sc.TargetPath = 'powershell.exe'
$sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$runner`""
$sc.Description = 'JARVIS Desktop Agent y widget flotante'
$sc.Save()

if ($InstallTask) {
  $taskName = 'DocumindJarvisAgent'
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$runner`""
  $trigger = New-ScheduledTaskTrigger -AtLogOn
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Description 'Agente local de JARVIS vinculado a DocuMind' | Out-Null
}

Write-Host 'Agente instalado. Se inició el acceso directo "JARVIS Desktop".' -ForegroundColor Green
Write-Host 'Para actualizar: ejecuta este instalador con -Update. Para revocar: usa la interfaz web antes de desinstalar.' -ForegroundColor DarkGray
