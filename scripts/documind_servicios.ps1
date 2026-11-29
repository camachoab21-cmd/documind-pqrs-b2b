<#
.SYNOPSIS
  Operaciones seguras y reproducibles para DocuMind & PQRS + JARVIS.

.DESCRIPTION
  Los procesos se inician con rutas absolutas y se registran en un archivo de
  estado. Solo se detienen procesos cuyo PID, ruta y línea de comandos fueron
  registrados por este script. Nunca se detienen procesos de otros proyectos,
  no se eliminan bases de datos ni volúmenes y no se sobrescribe .env.

  Uso desde los .bat numerados o directamente:
    powershell -NoProfile -File scripts\documind_servicios.ps1 -Accion Diagnosticar
#>
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Instalar', 'Iniciar', 'Probar', 'Diagnosticar', 'Detener', 'Actualizar')]
    [string]$Accion
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$stateDir = Join-Path $env:TEMP 'documind-jarvis'
$logDir = Join-Path $stateDir 'logs'
$pidsFile = Join-Path $stateDir 'pids.json'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null

function Paso([string]$texto) { Write-Host "[*] $texto" -ForegroundColor Cyan }
function Ok([string]$texto) { Write-Host "[OK] $texto" -ForegroundColor Green }
function Aviso([string]$texto) { Write-Host "[AVISO] $texto" -ForegroundColor Yellow }
function Fallo([string]$texto) { Write-Host "[ERROR] $texto" -ForegroundColor Red }

# Windows PowerShell 5.1 convierte la salida estándar de error de procesos
# nativos en excepciones cuando ErrorActionPreference=Stop. Se neutraliza solo
# durante la llamada y se comprueba LASTEXITCODE explícitamente.
function EjecutarExterno([string]$ejecutable, [string[]]$argumentos) {
    $anterior = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $ejecutable @argumentos 2>&1 | ForEach-Object { Write-Host $_ }
        return [int]$LASTEXITCODE
    }
    finally { $ErrorActionPreference = $anterior }
}

function TieneComando([string]$nombre) {
    return [bool](Get-Command $nombre -ErrorAction SilentlyContinue)
}

function VersionDe([string]$nombre) {
    try { return (& $nombre --version 2>&1 | Select-Object -First 1) } catch { return 'no disponible' }
}

function Escuchando([int]$puerto) {
    return [bool](Get-NetTCPConnection -LocalPort $puerto -State Listen -ErrorAction SilentlyContinue)
}

function DueñoDelPuerto([int]$puerto) {
    $con = Get-NetTCPConnection -LocalPort $puerto -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $con) { return $null }
    return Get-CimInstance Win32_Process -Filter "ProcessId=$($con.OwningProcess)" -ErrorAction SilentlyContinue
}

function RegistrarSiFalta([string]$nombre, $proc, [string]$comando) {
    if (-not $proc) { return }
    # Get-CimInstance expone ProcessId; Start-Process -PassThru expone Id.
    $pidProceso = if ($proc.PSObject.Properties.Name -contains 'ProcessId' -and $proc.ProcessId) { $proc.ProcessId } else { $proc.Id }
    if (-not $pidProceso -or @($pidProceso).Count -ne 1) { return }
    $registros = @(LeerPids)
    if ($registros | Where-Object { $_.Pid -eq $pidProceso }) { return }
    $registros += [pscustomobject]@{
        Nombre     = $nombre
        Pid        = $pidProceso
        Comando    = $comando
        Registrado = (Get-Date).ToUniversalTime().ToString('o')
        Raiz       = $root
    }
    GuardarPids $registros
}

function Saludable([string]$url) {
    try {
        $resp = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 4 -ErrorAction Stop
        return [int]$resp.StatusCode -lt 500
    } catch { return $false }
}

function LeerPids() {
    if (-not (Test-Path $pidsFile)) { return @() }
    try {
        $datos = Get-Content $pidsFile -Raw | ConvertFrom-Json
        $planos = @()
        foreach ($item in @($datos)) {
            if (-not $item) { continue }
            $nombres = @($item.PSObject.Properties.Name)
            # Compatibilidad con registros antiguos escritos como {value, Count}.
            if ($nombres -contains 'value' -and $nombres -contains 'Count') {
                foreach ($hijo in @($item.value)) { if ($hijo) { $planos += $hijo } }
            } else {
                $planos += $item
            }
        }
        return $planos
    } catch { return @() }
}

function GuardarPids($lista) {
    # -InputObject evita que el pipeline descomponga el array y produzca
    # estructuras anidadas (value/Count) que rompen Detener y Diagnosticar.
    # La comprobación por propiedades evita la enumeración de miembros de un
    # array anidado, que haría pasar objetos sin Pid propio como si fueran válidos.
    $limpia = @($lista | Where-Object {
        $_ -and (@($_.Pid).Count -eq 1) -and ($_.Pid -is [int] -or $_.Pid -is [long] -or $_.Pid -is [uint32] -or $_.Pid -is [uint64]) -and $_.PSObject.Properties.Name -contains 'Nombre'
    })
    ConvertTo-Json -InputObject $limpia -Depth 4 | Set-Content $pidsFile -Encoding UTF8
}

function IniciarTrazado([string]$nombre, [string]$ejecutable, [string[]]$argumentos, [string]$directorio, [int[]]$puertos) {
    # Si el puerto ya responde, no se duplica la instancia: se registra el PID
    # real siempre que pertenezca a este proyecto, para poder detenerlo después.
    $activosPrevios = @($puertos | Where-Object { Escuchando $_ })
    if ($activosPrevios.Count -eq $puertos.Count) {
        $dueno = DueñoDelPuerto $puertos[0]
        if ($dueno -and ($dueno.CommandLine -like "*$root*" -or $dueno.CommandLine -like "*$ejecutable*")) {
            RegistrarSiFalta $nombre $dueno "$ejecutable $($argumentos -join ' ')"
            $padre = Get-CimInstance Win32_Process -Filter "ProcessId=$($dueno.ParentProcessId)" -ErrorAction SilentlyContinue
            if ($padre -and @($padre).Count -eq 1 -and $padre.CommandLine -like "*$ejecutable*" -and $padre.CommandLine -like "*$root*") {
                RegistrarSiFalta "$nombre-padre" $padre "$ejecutable $($argumentos -join ' ')"
            }
            Ok "$nombre ya está en marcha (PID $($dueno.ProcessId)); puertos $($puertos -join ', ') activos."
        } else {
            Ok "$nombre ya responde en los puertos $($puertos -join ', ') (proceso no registrado; no se detiene)."
        }
        return
    }
    $registros = @(LeerPids)
    $previos = @($registros | Where-Object { $_.Nombre -eq $nombre })
    foreach ($previo in $previos) {
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($previo.Pid)" -ErrorAction SilentlyContinue
        if ($proc -and $proc.CommandLine -like "*$root*" -and @($puertos | Where-Object { Escuchando $_ }).Count -gt 0) {
            Ok "$nombre ya está en marcha (PID $($previo.Pid))."
            return
        }
    }
    $stdout = Join-Path $logDir "$nombre.out.log"
    $stderr = Join-Path $logDir "$nombre.err.log"
    $proc = Start-Process -FilePath $ejecutable -ArgumentList $argumentos -WorkingDirectory $directorio `
        -PassThru -WindowStyle Minimized -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    $registros += [pscustomobject]@{
        Nombre     = $nombre
        Pid        = $proc.Id
        Comando    = "$ejecutable $($argumentos -join ' ')"
        Registrado = (Get-Date).ToUniversalTime().ToString('o')
        Raiz       = $root
    }
    GuardarPids $registros
    $espera = 0
    while ($espera -lt 40 -and ($puertos | Where-Object { -not (Escuchando $_) }).Count -gt 0) {
        Start-Sleep -Seconds 1
        $espera++
    }
    $activos = @($puertos | Where-Object { Escuchando $_ })
    if ($activos.Count -eq $puertos.Count) {
        Ok "$nombre iniciado (PID $($proc.Id)); puertos $($puertos -join ', ') activos."
    } else {
        Aviso "$nombre iniciado (PID $($proc.Id)), pero no todos sus puertos responden. Revise $stderr"
    }
}

function DetenerHijosPropios([int]$pidPadre) {
    # El agente Windows lanza un hijo que es quien escucha en 8765. Solo se
    # detienen hijos verificados como propios; nunca procesos ajenos.
    $hijos = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$pidPadre" -ErrorAction SilentlyContinue)
    foreach ($hijo in $hijos) {
        $propio = $hijo.CommandLine -like "*$root*" -or $hijo.CommandLine -like '*jarvis_desktop.py*' `
            -or $hijo.CommandLine -like '*ollama.exe*'
        if (-not $propio) { continue }
        DetenerHijosPropios ([int]$hijo.ProcessId)
        try { Stop-Process -Id $hijo.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
    }
}

function DetenerTrazados() {
    $registros = @(LeerPids)
    if ($registros.Count -eq 0) { Aviso 'No hay procesos registrados por estos scripts.'; return }
    $resto = @()
    foreach ($item in $registros) {
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($item.Pid)" -ErrorAction SilentlyContinue
        if (-not $proc) { continue }
        $mismoProyecto = $proc.CommandLine -like "*$root*" -or $item.Comando -like "*$root*"
        $mismoComando = $item.Comando -and $proc.CommandLine -like "*$($item.Nombre)*"
        $esOllama = $item.Nombre -eq 'ollama' -and $proc.CommandLine -like '*ollama.exe*'
        if (-not ($mismoProyecto -or $esOllama)) {
            Aviso "PID $($item.Pid) ya no pertenece a este proyecto; no se detiene."
            $resto += $item
            continue
        }
        try {
            DetenerHijosPropios ([int]$item.Pid)
            Stop-Process -Id $item.Pid -Force -ErrorAction Stop
            Ok "$($item.Nombre) detenido (PID $($item.Pid))."
        } catch {
            Aviso "No se pudo detener $($item.Nombre) (PID $($item.Pid)): $($_.Exception.Message)"
            $resto += $item
        }
    }
    GuardarPids $resto
}

function Instalar() {
    Paso 'Comprobando dependencias antes de instalar nada...'
    foreach ($nombre in @('node', 'npm', 'python', 'git')) {
        if (TieneComando $nombre) { Ok "${nombre}: $(VersionDe $nombre)" } else { Fallo "$nombre no está en PATH"; throw "Falta $nombre" }
    }
    if (-not (Test-Path (Join-Path $root 'backend\package.json'))) { throw 'No se encontró backend/package.json.' }
    if (-not (Test-Path (Join-Path $root 'frontend\package.json'))) { throw 'No se encontró frontend/package.json.' }
    foreach ($modulo in @('backend', 'frontend')) {
        if (Test-Path (Join-Path $root "$modulo\node_modules")) {
            Ok "$modulo/node_modules ya existe; no se reinstala."
        } else {
            Paso "Instalando dependencias de $modulo..."
            Push-Location (Join-Path $root $modulo)
            try { $codigo = EjecutarExterno 'npm' @('ci', '--no-audit', '--no-fund') } finally { Pop-Location }
            if ($codigo -ne 0) { throw "npm ci falló en $modulo" }
        }
    }
    $venvPython = Join-Path $root 'desktop\.venv\Scripts\python.exe'
    if (Test-Path $venvPython) {
        Ok 'Entorno virtual del agente local ya existe.'
    } elseif (TieneComando 'python') {
        Paso 'Creando entorno virtual del agente local...'
        $codigo = EjecutarExterno 'python' @('-m', 'venv', (Join-Path $root 'desktop\.venv'))
        if ($codigo -ne 0) { throw 'No se pudo crear el entorno virtual del agente local.' }
        $codigo = EjecutarExterno $venvPython @('-m', 'pip', 'install', '--disable-pip-version-check', '-r', (Join-Path $root 'desktop\requirements.txt'))
        if ($codigo -ne 0) { throw 'No se pudieron instalar las dependencias del agente local.' }
    }
    $backendEnv = Join-Path $root 'backend\.env'
    if (Test-Path $backendEnv) { Ok 'backend/.env existe; no se modifica.' }
    else { Aviso 'Copie backend/.env.example a backend/.env y configure credenciales reales antes de iniciar.' }
    Ok 'Instalación completada sin eliminar datos ni sobrescribir configuraciones.'
}

function IniciarOllama() {
    if (Escuchando 11434) {
        $dueno = DueñoDelPuerto 11434
        if ($dueno -and $dueno.Name -like 'ollama*') {
            RegistrarSiFalta 'ollama' $dueno 'ollama serve'
            Ok "Ollama ya responde en 11434 (PID $($dueno.ProcessId))."
        } else {
            Ok 'Ollama ya responde en 11434 (proceso no identificado; no se detiene).'
        }
        return
    }
    $ollama = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
    if (-not (Test-Path $ollama)) {
        Aviso 'Ollama no está instalado; JARVIS funcionará sin inferencia local.'
        return
    }
    $env:OLLAMA_HOST = '127.0.0.1:11434'
    Paso 'Iniciando Ollama local (modelo existente, sin descargas)...'
    $proc = Start-Process -FilePath $ollama -ArgumentList @('serve') -WindowStyle Minimized `
        -RedirectStandardOutput (Join-Path $logDir 'ollama.out.log') `
        -RedirectStandardError (Join-Path $logDir 'ollama.err.log') -PassThru
    RegistrarSiFalta 'ollama' $proc "$ollama serve"
    $espera = 0
    while ($espera -lt 30 -and -not (Escuchando 11434)) { Start-Sleep -Seconds 1; $espera++ }
    if (Escuchando 11434) { Ok "Ollama iniciado (PID $($proc.Id)) en 127.0.0.1:11434." }
    else { Aviso "Ollama no abrió el puerto 11434. Revise $(Join-Path $logDir 'ollama.err.log')" }
}

function Iniciar() {
    Paso 'Verificando prerrequisitos...'
    if (-not (Test-Path (Join-Path $root 'backend\node_modules'))) { throw 'Falta backend/node_modules; ejecute 01_INSTALAR.bat' }
    if (-not (Test-Path (Join-Path $root 'frontend\node_modules'))) { throw 'Falta frontend/node_modules; ejecute 01_INSTALAR.bat' }
    if (-not (Test-Path (Join-Path $root 'backend\.env'))) { Aviso 'backend/.env no existe: el backend puede rechazar el arranque por JWT_SECRET.' }

    $dbPort = 5432
    $envFile = Join-Path $root 'backend\.env'
    if (Test-Path $envFile) {
        $match = Select-String -Path $envFile -Pattern '^DB_PORT\s*=\s*(\d+)' | Select-Object -First 1
        if ($match) { $dbPort = [int]$match.Matches[0].Groups[1].Value }
    }
    if (Escuchando $dbPort) { Ok "PostgreSQL/DB responde en puerto $dbPort." }
    else { Aviso "Ningún servicio escucha en el puerto de DB $dbPort. Inicie PostgreSQL autorizado antes de continuar." }

    IniciarOllama

    $nodeExe = (Get-Command node).Source
    $vite = Join-Path $root 'frontend\node_modules\vite\bin\vite.js'
    if (-not (Test-Path $vite)) { throw 'No se encontró el binario local de Vite; ejecute 01_INSTALAR.bat' }
    IniciarTrazado 'backend' $nodeExe @((Join-Path $root 'backend\server.js')) (Join-Path $root 'backend') @(5000)
    IniciarTrazado 'frontend' $nodeExe @($vite, '--host', '127.0.0.1', '--port', '5173') (Join-Path $root 'frontend') @(5173)

    $venvPython = Join-Path $root 'desktop\.venv\Scripts\python.exe'
    if (Test-Path $venvPython) {
        IniciarTrazado 'agente-local' $venvPython @((Join-Path $root 'desktop\jarvis_desktop.py')) (Join-Path $root 'desktop') @(8765)
    } else {
        Aviso 'Agente local no instalado: las herramientas de Windows no estarán disponibles.'
    }

    Paso 'Comprobando salud HTTP de los servicios...'
    $fallosSalud = @()
    if (Saludable 'http://127.0.0.1:5000/api/health') { Ok 'Backend: /api/health responde.' }
    else { Fallo 'Backend: /api/health no responde; revise el log backend.err.log'; $fallosSalud += 'backend' }
    if (Saludable 'http://127.0.0.1:5173/jarvis') { Ok 'Frontend: /jarvis responde.' }
    else { Fallo 'Frontend: /jarvis no responde; revise el log frontend.err.log'; $fallosSalud += 'frontend' }
    if (Saludable 'http://127.0.0.1:8765/health') { Ok 'Agente local: /health responde.' }
    else { Aviso 'Agente local: /health no responde sin token (puede ser respuesta 401 esperada).' }
    if ($fallosSalud.Count -gt 0) { throw "No responden: $($fallosSalud -join ', '). Revise los logs en $logDir" }

    Ok 'URL de la aplicación: http://127.0.0.1:5173/jarvis'
    Ok 'Backend: http://127.0.0.1:5000/api/health'
    Ok 'Para detener solo estos procesos: 05_DETENER_SERVICIOS.bat'
}

function Probar() {
    Paso 'Ejecutando suite unitaria y de seguridad del backend (base aislada inaccesible)...'
    $env:JWT_SECRET = 'test-secret'
    $env:NODE_ENV = 'test'
    $env:DB_HOST = '127.0.0.1'
    $env:DB_PORT = '1'
    $env:GEMINI_API_KEY = ''
    $env:PINECONE_API_KEY = ''
    Push-Location (Join-Path $root 'backend')
    try { $codigo = EjecutarExterno 'node' @('--experimental-vm-modules', 'node_modules/jest/bin/jest.js', '--testEnvironment', 'node', '--forceExit') } finally { Pop-Location }
    if ($codigo -ne 0) { throw 'La suite del backend falló.' }
    Ok 'Suite del backend superada.'

    if (-not (Test-Path (Join-Path $root 'frontend\node_modules'))) { throw 'Falta frontend/node_modules; ejecute 01_INSTALAR.bat' }
    Paso 'Compilando frontend para producción...'
    Push-Location (Join-Path $root 'frontend')
    try { $codigo = EjecutarExterno 'npm' @('run', 'build') } finally { Pop-Location }
    if ($codigo -ne 0) { throw 'La compilación del frontend falló.' }
    Ok 'Compilación del frontend superada.'

    if ($env:JARVIS_INTEGRACION -eq '1') {
        Paso 'Ejecutando verificaciones de integración real (requiere backend y PostgreSQL configurados)...'
        Push-Location (Join-Path $root 'backend')
        try {
            $codigo = EjecutarExterno 'node' @('scripts/verificar_integracion_jarvis.mjs')
            if ($codigo -ne 0) { throw 'La integración JARVIS falló.' }
            $codigo = EjecutarExterno 'node' @('scripts/verificar_agente_local.mjs')
            if ($codigo -ne 0) { throw 'La verificación del agente local falló.' }
        } finally { Pop-Location }
    } else {
        Aviso 'Pruebas de integración real omitidas. Defina JARVIS_INTEGRACION=1 con backend, PostgreSQL y agente activos para ejecutarlas.'
    }
}

function Diagnosticar() {
    Paso 'Entorno'
    Ok "Sistema: $([System.Environment]::OSVersion.VersionString)"
    Ok "Directorio del proyecto: $root"
    foreach ($nombre in @('node', 'npm', 'python', 'git', 'docker', 'psql')) {
        if (TieneComando $nombre) { Ok "${nombre}: $(VersionDe $nombre)" } else { Aviso "${nombre}: no disponible en PATH" }
    }
    Paso 'Configuración (solo presencia; no se muestran valores)'
    foreach ($archivo in @('backend\.env', 'backend\.env.example', 'desktop\.agent_token', 'desktop\.venv\Scripts\python.exe')) {
        if (Test-Path (Join-Path $root $archivo)) { Ok "Existe $archivo" } else { Aviso "No existe $archivo" }
    }
    foreach ($nombre in @('JWT_SECRET', 'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_NAME', 'GEMINI_API_KEY', 'PINECONE_API_KEY', 'JARVIS_DESKTOP_TOKEN')) {
        if ([System.Environment]::GetEnvironmentVariable($nombre)) { Ok "$nombre definido en el entorno del proceso" } else { Aviso "$nombre no definido en el entorno del proceso" }
    }
    Paso 'Puertos'
    foreach ($puerto in @(5000, 5173, 5432, 55432, 5678, 8765, 11434)) {
        if (Escuchando $puerto) { Ok "Puerto ${puerto}: activo" } else { Aviso "Puerto ${puerto}: sin servicio" }
    }
    if (TieneComando 'docker') {
        cmd.exe /c "docker info >nul 2>&1"
        if ($LASTEXITCODE -eq 0) { Ok 'Docker Engine: activo' } else { Aviso 'Docker Engine: no disponible (los scripts no lo inician automáticamente)' }
    }
    Paso 'Procesos registrados por estos scripts'
    $registros = @(LeerPids)
    if ($registros.Count -eq 0) { Aviso 'Ninguno.' }
    foreach ($item in $registros) {
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($item.Pid)" -ErrorAction SilentlyContinue
        if ($proc) { Ok "$($item.Nombre): PID $($item.Pid), línea de comandos verificable" }
        else { Aviso "$($item.Nombre): PID $($item.Pid) ya no existe" }
    }
    Paso 'Repositorio'
    Push-Location $root
    try {
        Ok "Rama: $(git branch --show-current)"
        $cambios = @(git status --porcelain)
        Aviso "Archivos con cambios: $($cambios.Count)"
    } finally { Pop-Location }
    Ok 'Diagnóstico finalizado.'
}

function Actualizar() {
    Paso 'Revisando estado local antes de consultar el remoto...'
    Push-Location $root
    try {
        $cambios = @(git status --porcelain)
        if ($cambios.Count -gt 0) {
            Aviso "Hay $($cambios.Count) archivos con cambios; no se consulta el remoto para evitar sobrescribir trabajo local."
            Aviso 'Confirme o guarde sus cambios y vuelva a ejecutar este script.'
            return
        }
        Paso 'Consultando referencias remotas (operación de solo lectura)...'
        $codigo = EjecutarExterno 'git' @('fetch')
        if ($codigo -ne 0) { throw 'No se pudieron consultar los remotos; compruebe red y permisos.' }
        Ok 'Referencias remotas actualizadas. No se ha fusionado ni modificado la rama.'
        $rama = git branch --show-current
        $adelante = @(git log --oneline "$rama..@{u}" 2>$null)
        if ($adelante.Count -gt 0) { Aviso 'Hay commits remotos pendientes de revisar:'; $adelante | ForEach-Object { Write-Host "  $_" } }
        else { Ok 'No hay cambios remotos pendientes para la rama actual.' }
        Aviso 'Este script no fusiona, no hace push y no ejecuta reset.'
    } finally { Pop-Location }
}

switch ($Accion) {
    'Instalar' { Instalar }
    'Iniciar' { Iniciar }
    'Probar' { Probar }
    'Diagnosticar' { Diagnosticar }
    'Detener' { DetenerTrazados }
    'Actualizar' { Actualizar }
}
