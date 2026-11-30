# JARVIS Desktop Agent

Agente local de Windows con privilegios mínimos. Escucha **solo** en `127.0.0.1:8765`, exige el token `X-Jarvis-Token` y valida `Host` y `Origin`.

## Inicio

```powershell
cd desktop
.\start_agent.ps1
```

El script crea `desktop/.venv`, instala `pywinauto` y `opencv-python` y arranca el agente. En el primer arranque genera `desktop/.agent_token`; el backend lo lee automáticamente. No publiques ese archivo ni lo incluyas en un ZIP.

## Directorios permitidos

Por defecto: `%USERPROFILE%\Documents` y `%USERPROFILE%\Desktop`. Para cambiarlos:

```powershell
$env:JARVIS_ALLOWED_DIRS = "C:\DocumentosAutorizados;D:\Informes"
.\start_agent.ps1
```

Las rutas se validan contra enlaces simbólicos, junctions y escapes del directorio. No se permite acceso global al disco.

## Herramientas

- `system.status`: CPU, RAM, disco, batería y GPU activa.
- `app.list`, `app.open`, `app.focus`, `app.close`: solo Calculadora, Bloc de notas, Explorador, VS Code y Edge. El cierre solo aplica a Calculadora.
- `files.search`, `files.read`, `files.create`: dentro de los directorios permitidos; creación sin sobrescritura.
- `ui.inspect`, `ui.invoke`, `ui.set_text`: UI Automation semántica. `ui.set_text` solo escribe en Bloc de notas y verifica el contenido.
- `camera.capture`: una sola foto, solo con sesión `jt_...` y autorización de un solo uso del gateway. Muestra el indicador «JARVIS: CÁMARA EN USO» con botón Detener y guarda un JPEG nuevo en `%TEMP%\documind-jarvis\camera`. No graba video/audio ni transmite. Sin cámara real u OpenCV, devuelve error.

## Prueba manual

```powershell
$token = Get-Content .\.agent_token
Invoke-RestMethod -Method Get -Uri http://127.0.0.1:8765/health -Headers @{ 'X-Jarvis-Token' = $token }
```

El agente no se inicia automáticamente con Windows y no requiere administrador para sus operaciones ordinarias.
