# JARVIS AI — Arquitectura e integración en DocuMind & PQRS B2B

Estado: implementación integrada en la rama `codex/documind-jarvis`. Este documento describe código existente, no un diseño aspiracional.

## 1. Objetivo y Decisiones

JARVIS es un asistente de operaciones dentro del monolito modular Express/React de DocuMind. No se incorporaron microservicios innecesarios: el núcleo, el gateway, la memoria, las automatizaciones y los conectores son módulos del mismo backend. El agente de Windows es el único proceso auxiliar y escucha exclusivamente en `127.0.0.1`.

Decisiones arquitectónicas relevantes:

1. **Política en código, no en prompts.** Permisos, riesgo y confirmación se definen en `TOOL_REGISTRY` (`backend/jarvis/tools.js`) y se validan en el servidor.
2. **Enrutamiento determinista primero.** `backend/jarvis/router.js` traduce lenguaje natural a intenciones y pasos registrados. El modelo solo interviene como segunda opinión en instrucciones conversacionales ambiguas, y su propuesta se filtra con `validateModelSteps()` antes de ejecutarse. No se ejecuta código generado por el modelo.
3. **Catálogo de capacidades como fuente de verdad.** `backend/jarvis/capabilities.js` define aplicaciones, aliases, parámetros y límites. `capabilities.describe` responde preguntas sobre lo que JARVIS puede hacer sin inferencia, evitando afirmaciones inventadas.
4. **Proveedor intercambiable.** Gemini existente y Ollama local opcional. Sin clave o modelo local disponible, JARVIS informa el estado real y mantiene herramientas deterministas; no simula IA.
5. **Persistencia PostgreSQL.** Esquema `database/migrations/jarvis_001.sql` más `ensureSchema()` idempotente en el arranque.
6. **Agente local con privilegios mínimos.** Lista cerrada de aplicaciones, directorios permitidos, token de vinculación y validación de `Host`/`Origin`.
7. **Navegación pública y acceso local separados.** SSRF protege el conector público; el agente local y Ollama son conectores específicos con destinos fijos en loopback.
8. **Dispositivos sensibles no equiparados a apps.** Abrir Cámara de Windows es una acción de aplicación permitida; activar el sensor, capturar, grabar, escuchar micrófono o transmitir son operaciones no implementadas y se rechazan explícitamente.

## 2. Componentes

| Componente | Archivos | Responsabilidad |
|---|---|---|
| Gateway HTTP | `backend/routes/jarvis.routes.js`, `backend/jarvis/controller.js` | Auth JWT, RBAC derivado de sesión, rate limiting, validación estricta de argumentos, manejo de errores. |
| Núcleo/orquestador | `backend/jarvis/orchestrator.js` | Ejecución con `runId`, plazos, cancelación (incluida la clasificación), parada de emergencia, confirmaciones de un solo uso y auditoría. |
| Política | `backend/jarvis/policy.js` | Errores tipados, normalización de texto, roles operativos, comprobaciones de autorización. |
| Registro de herramientas | `backend/jarvis/tools.js` | 18 herramientas con esquema de entrada, riesgo, tiempo límite y confirmación; consultas PQRS y documentales con filtros de usuario/departamento; captura de cámara con autorización de un solo uso. |
| Enrutador y capacidades | `backend/jarvis/router.js`, `backend/jarvis/capabilities.js` | Clasificación determinista de intenciones, detección de peticiones sensibles, catálogo de apps y validación de planes propuestos por el modelo. |
| Proveedores | `backend/jarvis/models.js` | Gemini existente (con consentimiento explícito para nube) y Ollama local descubierto vía `/api/tags` y `/api/show`. Instrucciones de no confiar en datos externos, esquema JSON `answer`, `think:false`, caché breve de detección y clasificador opcional con plazo propio. |
| Web y Browser | `backend/jarvis/web.js`, `backend/jarvis/browser.js` | Búsqueda en fuente pública autorizada, extracción de texto, navegación con Edge aislado mediante `puppeteer-core`, perfil temporal y protección SSRF. |
| Agente local | `backend/jarvis/desktop.js`, `desktop/jarvis_desktop.py`, `desktop/windows_tools.py`, `desktop/safe_files.py` | Comunicación loopback autenticada; estado real del equipo, 9 apps en catálogo, detección UWP por registro de Windows, directorios permitidos y UI Automation. |
| Memoria | `backend/jarvis/store.js` | Preferencias, turnos, eventos de auditoría y estado de salud de PostgreSQL. |
| Automatizaciones | `backend/jarvis/routines.js` | Rutinas PQRS persistentes, ejecución manual y programación opcional con `America/Bogota`. |
| Interfaz | `frontend/src/pages/Jarvis.jsx`, `frontend/src/components/JarvisHud.jsx`, `frontend/src/styles/jarvis-hud.css`, `frontend/src/services/jarvis.js`, `frontend/src/components/useJarvisVoice.js` | Chat, HUD animado con núcleo y ondas de voz, telemetría real, línea de tiempo de operaciones, confirmaciones, navegación automática, estados, temas y voz configurable. Ruta lazy `/jarvis`. |

## 3. Flujo de una solicitud

```
Usuario (React /jarvis, JWT)
        |
        v
Gateway Express  --- verifica token, rol, cuerpo y límite de frecuencia
        |
        v
Orquestador      --- runId, modo, emergencia, concurrencia
        |
        +--> Enrutador determinista --- intención + pasos registrados
        |       `-- ambigüedad conversacional -> clasificador Ollama opcional
        |                                      -> validateModelSteps()
        |
        +--> herramientas registradas (PQRS, documentos, web, navegador, desktop)
        |       |-- validan argumentos y permisos en servidor
        |       |-- acciones sensibles: 202 + confirmationId -> consumo único
        |       `-- resultado estructurado o error estructurado
        |
        +--> proveedor de inferencia (Ollama local / Gemini con consentimiento)
        |
        v
Auditoría + PostgreSQL (turnos, preferencias, eventos)
        |
        v
Respuesta con estado, pasos, fuentes, acciones y proveedor real utilizado
```

Contrato de respuesta de `/api/jarvis/run`: `status`, `runId`, `turnId`, `answer`, `sources`, `actions`, `steps`, `provider`, `model`, `mode`, `startedAt`, `finishedAt`, `durationMs`. Los pasos incluyen `id`, `name`, `status`, `durationMs`, `summary`, `sources` y `data` cuando aplica. El campo `actions` permite a la interfaz navegar a una ruta interna autorizada tras la respuesta.

Contrato de herramienta directa `POST /api/jarvis/tool/:tool`: cuerpo `{ args, confirmationId? }`. Una acción sensible responde `202` con `confirmation` (`id`, `tool`, `summary`, `expiresAt`); la aprobación se consume una sola vez y exige el mismo usuario, herramienta y argumentos.

## 4. Modelo de datos JARVIS

| Tabla | Contenido |
|---|---|
| `jarvis_preferences` | Preferencias por `user_id` (modo, proveedor, voz, idioma, activación). |
| `jarvis_turns` | Historial de conversación por usuario con `run_id`, prompt, respuesta y pasos. |
| `jarvis_audit` | Eventos por usuario, herramienta, estado, duración y resultado resumido. |
| `jarvis_routines` | Rutinas con frecuencia en minutos, estado, próxima ejecución y último resultado. |
| `jarvis_routine_runs` | Historial de ejecuciones de rutinas. |

La migración es idempotente y no destructiva. `ensureSchema()` se ejecuta en cada arranque del servidor y conserva datos existentes.

## 5. Autonomía y estados

- **Asistente:** conversación, análisis, consultas autorizadas y propuestas; sin modificaciones.
- **Supervisado (predeterminado):** ejecuta herramientas permitidas y pide confirmación para acciones sensibles.
- **Automatización autorizada:** rutinas previamente creadas y activadas por el usuario, con frecuencia y permisos vigentes.

Estados visibles en la interfaz: disponible, escuchando, procesando, planificando, ejecutando, esperando autorización, respondiendo, completado, cancelado, error y desconectado. El HUD muestra el progreso real de los pasos y la telemetría devuelta por el agente local. La paleta (fondo `#050914`, azul/cian `#023e5c`/`#2167e4`, violeta `#5c219b`) se obtuvo por análisis programático de las referencias visuales; los archivos de terceros no se versionan ni publican.

## 6. Arranque y pruebas

Scripts Windows numerados: `01_INSTALAR.bat`, `02_INICIAR_DOCUMIND_JARVIS.bat`, `03_EJECUTAR_PRUEBAS.bat`, `04_DIAGNOSTICO.bat`, `05_DETENER_SERVICIOS.bat`, `06_ACTUALIZAR.bat`. La lógica compartida está en `scripts/documind_servicios.ps1`; registra PID verificables y solo detiene procesos iniciados por el propio script.

Verificación detallada: [`JARVIS_PRUEBAS.md`](JARVIS_PRUEBAS.md), [`JARVIS_HERRAMIENTAS.md`](JARVIS_HERRAMIENTAS.md), [`JARVIS_SEGURIDAD.md`](JARVIS_SEGURIDAD.md) y [`JARVIS_ESTADO_DESARROLLO.md`](JARVIS_ESTADO_DESARROLLO.md).

## 7. Limitaciones reales

- Si falta la clave local no hay inferencia Gemini; en este entorno quedó configurada y verificada con `gemini-3.1-flash-lite`. Sin modelo Ollama local no hay conversación generativa local. El proveedor `local` es un mensaje honesto de indisponibilidad, no un modelo.
- Abrir la app Cámara no activa el sensor; sí está implementada una foto única con `camera.capture`, confirmación de un solo uso, indicador visible y autorización HMAC de 90 s. Grabar video/audio, capturar pantalla, escuchar micrófono y transmitir siguen sin estar autorizados.
- Los modelos locales disponibles pueden ser lentos en CPU; el tiempo máximo de una ejecución está acotado y una tarea que lo excede se cancela y se registra como error 504.
- La voz usa Web Speech API del navegador: reconocimiento, síntesis, voces `es-ES` y `autoSpeak` están verificados en Edge; la dictación efectiva requiere el micrófono físico y su permiso, y no se ha certificado en todos los navegadores.
- El agente local solo existe en Windows; en otros sistemas JARVIS muestra el estado desconectado y conserva las funciones de backend.
- Browser Use usa un perfil aislado y no reutiliza sesiones personales; no elude CAPTCHA ni autenticación.
- El enrutamiento es determinista y acotado; el clasificador opcional solo reordena herramientas registradas. No es un agente autónomo de propósito general ni interpreta cualquier instrucción como una secuencia libre de herramientas.
