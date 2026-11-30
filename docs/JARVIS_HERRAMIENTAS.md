# JARVIS — Catálogo de herramientas y contratos

Este catálogo describe las 18 herramientas realmente registradas en `backend/jarvis/tools.js`. El modelo no puede inventar herramientas ni ejecutar código: solo propone un `id` y argumentos que se validan en el servidor antes de cualquier efecto.

## 1. Registro y riesgo

| ID | Nombre | Riesgo | Confirmación | Entrada | Fuente / efecto |
|---|---|---|---|---|---|
| `pqrs.list` | Consultar PQRS y SLA | `read` | No | `text` | PostgreSQL, filtrado por usuario/departamento. |
| `docs.search` | Buscar documentos | `read` | No | `text` | Repositorios documentales autorizados; devuelve citas. |
| `web.search` | Buscar en Internet | `external` | **Sí** | `text` | Catálogo público de Datos Abiertos de Colombia. |
| `navigate` | Abrir módulo | `ui` | No | `path` | Solo rutas internas permitidas (`/vision`, `/radicar`, `/dashboard`, `/pqrs`, `/ingesta`, `/chat`, `/jarvis`). La UI navega automáticamente cuando aparece esta acción en la respuesta. |
| `capabilities.describe` | Describir capacidades reales | `read` | No | `text` | Explica herramientas, apps y límites desde el catálogo del servidor, sin invocar al modelo. |
| `chat` | Conversar | `read` | No | `text` | Ollama local o Gemini con consentimiento explícito; sin proveedor, mensaje honesto. |
| `desktop.system.status` | Estado del computador | `read` | No | — | CPU, RAM, disco y batería del agente local. |
| `desktop.app.open` | Abrir aplicación autorizada | `action` | No | `app` | Lista cerrada de aplicaciones del agente local. No activa sensores ni captura contenido. |
| `camera.capture` | Capturar una foto con la cámara local | `sensitive` | **Sí** | — | Una sola imagen con el primer índice disponible; sesión `jt_…`, autorización HMAC de un solo uso (90 s), indicador «JARVIS: CÁMARA EN USO» con botón Detener y JPEG solo en `%TEMP%\documind-jarvis\camera`. Sin video, audio ni transmisión. |
| `desktop.app.focus` | Enfocar aplicación | `action` | No | `app` | Ventana verificada previamente. |
| `desktop.app.close` | Cerrar aplicación | `action` | **Sí** | `app` | Solo Calculadora; no cierra documentos. |
| `desktop.files.search` | Buscar archivos locales | `read` | No | `query`, `directory?` | Solo directorios permitidos. |
| `desktop.files.read` | Leer archivo local | `read` | No | `path` | Solo archivos de texto dentro del directorio permitido. |
| `desktop.files.create` | Crear archivo local | `write` | **Sí** | `path`, `content` | Crea `.txt`/`.md` nuevos; nunca sobrescribe. |
| `desktop.ui.inspect` | Inspeccionar interfaz | `read` | No | `app` | UI Automation de aplicaciones autorizadas. |
| `desktop.ui.invoke` | Accionar control | `action` | **Sí** | `app`, `control` | Control semántico identificado por nombre. |
| `desktop.ui.set_text` | Escribir texto verificado | `write` | **Sí** | `app`, `text` | Campo editable del Bloc de notas; verifica el contenido tras escribir. |
| `browser.open` | Navegar en navegador | `external` | **Sí** | `url` | Edge aislado con `puppeteer-core`; devuelve título, URL final y texto visible. |

El modo `assistant` solo permite herramientas de riesgo `read` o `ui`. El modo `supervised` (predeterminado) permite las acciones autorizadas y exige confirmación en las marcadas.

### Catálogo de aplicaciones de escritorio

`backend/jarvis/capabilities.js` es la fuente de verdad del servidor; el agente Windows aplica además su propia lista cerrada. Hay 9 claves posibles: cámara, calculadora, Bloc de notas, Explorador de archivos, Microsoft Edge, Google Chrome, Mozilla Firefox, Visual Studio Code y Configuración de Windows. En el equipo de pruebas estaban instaladas 7 (cámara, calculadora, Bloc de notas, explorador, Edge, VS Code y Configuración).

- `JARVIS_DESKTOP_APPS` restringe el catálogo a una lista separada por comas.
- `JARVIS_APP_OVERRIDES` permite al operador añadir ejecutables propios con `clave=ruta`, validados por el agente dentro de ubicaciones permitidas.
- Cámara: «Abre la cámara» **solo abre la aplicación** y no activa el sensor. «Toma una foto» usa `camera.capture` con sesión etiquetada, confirmación de un solo uso, autorización HMAC de 90 s, indicador visible con botón Detener y un único JPEG en `%TEMP%\documind-jarvis\camera`. Grabar video/audio, capturar pantalla, escuchar el micrófono y transmitir se responden con `capabilities.describe` y un rechazo explícito.
- El Bloc de notas se abre mediante `System32/notepad.exe` para exponer una ventana Win32 observable por UI Automation. La presencia de apps UWP se detecta en el registro de Windows, sin leer la carpeta `WindowsApps` (ACL restringida).

## 2. Contrato de ejecución

- La instrucción se interpreta primero con `routeInstruction()` (`backend/jarvis/router.js`), que reconoce intenciones y sinónimos sin convertir el texto en comandos. Solo una instrucción conversacional ambigua pide una segunda opinión al modelo mediante `classifyTool()`; la propuesta se filtra con `validateModelSteps()` contra el registro, las apps permitidas, los parámetros y las rutas internas.
- Plan acotado: máximo 8 pasos (4 como máximo si lo propone el modelo).
- Respuesta de `/api/jarvis/run`: `status`, `runId`, `turnId`, `answer`, `sources`, `actions`, `steps`, `provider`, `model`, `mode`, `startedAt`, `finishedAt`, `durationMs`.
- Herramienta directa: `POST /api/jarvis/tool/:tool` con `{ args, confirmationId? }`.
- Acción sensible: respuesta `202` con `confirmation: { id, tool, summary, expiresAt }`. La aprobación se consume una sola vez, expira en 5 minutos y exige el mismo usuario, herramienta y argumentos (hash SHA-256).
- Cancelación: `POST /api/jarvis/cancel`. Parada de emergencia: `POST /api/jarvis/stop` y `POST /api/jarvis/resume`. Ambas abortan ejecuciones en curso, herramientas directas y la clasificación del modelo (`classificationRuns`), con errores 499/423 y auditoría.
- Plazos: cada herramienta tiene `timeoutMs`; el plazo total de una ejecución es `JARVIS_MAX_RUN_MS` (predeterminado 180.000 ms, rango 15.000–300.000 ms). Al agotarse se devuelve `504` y se registra como fallo, nunca como respuesta válida.

## 3. Proveedores de inferencia

| Proveedor | Estado verificado |
|---|---|
| `ollama` | Real. Modelo detectado `qwen3:4b` en `127.0.0.1:11434`. Se solicita JSON con un campo `answer` y razonamiento desactivado (`think:false`) para no exponer la cadena interna. `JARVIS_OLLAMA_MAX_TOKENS` (64–1024, predeterminado 400) y `JARVIS_OLLAMA_TIMEOUT_MS` (15.000–300.000, predeterminado 170.000). El descubrimiento se cachea 15 s para evitar sondeos repetidos. |
| `gemini` | Real y verificado. Clave local introducida con `scripts\configurar_gemini.ps1` (nunca impresa ni versionada); modelo `gemini-3.1-flash-lite`; requiere `cloudConsent=true`. No se simula respuesta. |
| `local` | No es un modelo: es un mensaje honesto de indisponibilidad con herramientas deterministas disponibles. |

El clasificador opcional es independiente de la conversación: usa `JARVIS_ROUTER_TIMEOUT_MS` (1.500–30.000 ms, predeterminado 8.000), `JARVIS_MODEL_ROUTER` (`0`/`false`/`no` para desactivarlo) y el mismo modelo Ollama local. No se ejecuta para saludos, capacidades, cámara, grabación, telemetría ni consultas con correspondencia determinista alta.

## 4. Estado de verificación funcional

- Consulta PQRS real autorizada: verificada en entorno aislado; sin casos coincidentes para el usuario de prueba.
- Búsqueda documental con cita real: verificada (`guia_diagnostico_soporte_502_infraestructura.md`).
- Herramientas del agente local: 27/27 comprobaciones reales, incluidas CPU/RAM/disco/batería, lectura/escritura de archivos permitidos, traversal rechazado, 9 apps en catálogo / 7 instaladas, cámara, Calculadora y Bloc de notas con UI Automation (45 controles y `ui.set_text` verificado).
- Browser Use: `browser.open https://example.com` devolvió el título real `Example Domain`; URLs internas y loopback bloqueadas.
- Web search: consulta real a Datos Abiertos de Colombia con fuente y URL verificables.
- Inferencia Ollama local: consulta corta con razonamiento desactivado respondió en 22 s (`Hola, ¿en qué puedo ayudarte?`) y vía HTTP en 26 s.
- Lenguaje natural: "Abre la cámara" selecciona `desktop.app.open` sin activar el sensor; "toma una foto con la cámara" selecciona `camera.capture` y exige confirmación; "graba con la cámara" y "captura la pantalla" seleccionan `capabilities.describe` con rechazo explícito; "¿cómo van los recursos del servidor ahora mismo?" selecciona `desktop.system.status` sin repetir telemetría histórica.
- Confirmaciones, cancelación, parada de emergencia, rutinas, historial, preferencias y auditoría: verificados contra PostgreSQL real en la integración 56/56.
- Interfaz: 51/51 comprobaciones reales en Edge (3 temas × 3 resoluciones y recorrido E2E desde lenguaje natural, confirmaciones y cámara).

La evidencia detallada y la distinción entre pruebas aisladas e integraciones reales están en [`JARVIS_PRUEBAS.md`](JARVIS_PRUEBAS.md).
