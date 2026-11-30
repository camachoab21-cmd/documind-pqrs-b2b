# Desinstalación reversible del agente local de JARVIS.
# No elimina documentos ni datos de DocuMind; solo los archivos instalados.
param([string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'DocumindJarvis'))

$ErrorActionPreference = 'Stop'
Unregister-ScheduledTask -TaskName 'DocumindJarvisAgent' -Confirm:$false -ErrorAction SilentlyContinue
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\JARVIS Desktop.lnk'
Remove-Item -LiteralPath $shortcut -Force -ErrorAction SilentlyContinue

Get-CimInstance Win32_Process -Filter "Name LIKE '%python%'" | Where-Object {
  $_.CommandLine -and $_.CommandLine -like "*$InstallDir*jarvis_*.py*"
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

if (Test-Path -LiteralPath $InstallDir) {
  Remove-Item -LiteralPath $InstallDir -Recurse -Force
  Write-Host 'Agente local desinstalado.' -ForegroundColor Green
} else {
  Write-Host 'No había una instalación local del agente.' -ForegroundColor DarkGray
}
Write-Host 'Recuerda revocar el dispositivo en JARVIS > Mi PC antes de desinstalar.' -ForegroundColor Yellow
