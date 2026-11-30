<#
.SYNOPSIS
  Configura GEMINI_API_KEY localmente sin mostrarla ni versionarla.

.DESCRIPTION
  Pide la clave con entrada oculta, la escribe en backend\.env (gitignored),
  conserva el resto de variables y no imprime ni registra el valor.
  Uso:
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configurar_gemini.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configurar_gemini.ps1 -Verificar
#>
param([switch]$Verificar, [switch]$DesdeEntorno)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$envFile = Join-Path $root 'backend\.env'

if (-not (Test-Path $envFile)) {
    $secret = [BitConverter]::ToString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).Replace('-', '').ToLowerInvariant()
    @(
        'PORT=5000',
        'NODE_ENV=development',
        'DB_HOST=127.0.0.1',
        'DB_PORT=55432',
        'DB_USER=pqrs_user',
        'DB_PASSWORD=pqrs_password',
        'DB_NAME=pqrs_db',
        "JWT_SECRET=$secret",
        'GEMINI_API_KEY=',
        'OPENROUTER_API_KEY=',
        'PINECONE_API_KEY=',
        'OLLAMA_HOST=http://127.0.0.1:11434',
        'OLLAMA_MODEL=qwen3:4b',
        'TRUST_PROXY=false',
        ''
    ) | Set-Content -Path $envFile -Encoding UTF8
}

if ($DesdeEntorno) {
    $plana = $env:GEMINI_API_KEY_LOCAL
    if (-not $plana) { Write-Host '[ERROR] GEMINI_API_KEY_LOCAL no está definida en el entorno.' -ForegroundColor Red; exit 1 }
} else {
    $segura = Read-Host -AsSecureString 'Pega la API Key de Gemini (no se mostrará)'
    if (-not $segura -or $segura.Length -eq 0) { Write-Host '[ERROR] No se introdujo ninguna clave.' -ForegroundColor Red; exit 1 }
    $plana = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura))
}
if ([string]::IsNullOrWhiteSpace($plana)) { Write-Host '[ERROR] Clave vacía.' -ForegroundColor Red; exit 1 }

$lineas = @(Get-Content $envFile)
$encontrada = $false
$nuevas = @()
foreach ($linea in $lineas) {
    if ($linea -match '^\s*GEMINI_API_KEY\s*=') {
        $nuevas += "GEMINI_API_KEY=$plana"
        $encontrada = $true
    } else {
        $nuevas += $linea
    }
}
if (-not $encontrada) { $nuevas += "GEMINI_API_KEY=$plana" }
$plana = $null
Set-Content -Path $envFile -Value $nuevas -Encoding UTF8

try {
    $usuario = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    & icacls $envFile /inheritance:r /grant:r "${usuario}:(F)" 2>$null | Out-Null
} catch { }

Write-Host '[OK] GEMINI_API_KEY configurada localmente en backend\.env (valor no mostrado).' -ForegroundColor Green
Write-Host '[*] Reinicie el backend para que la clave tenga efecto: 05_DETENER_SERVICIOS.bat y 02_INICIAR_DOCUMIND_JARVIS.bat' -ForegroundColor Cyan

if ($Verificar) {
    try {
        $estado = Invoke-RestMethod -Uri 'http://127.0.0.1:5000/api/jarvis/status' -TimeoutSec 8
        Write-Host ('[*] Estado JARVIS: ' + ($estado | ConvertTo-Json -Depth 3 -Compress)) -ForegroundColor Cyan
    } catch {
        Write-Host '[AVISO] No se pudo consultar /api/jarvis/status; reinicie el backend y vuelva a intentarlo.' -ForegroundColor Yellow
    }
}
