# JARVIS — Catálogo de herramientas y contratos

Este catálogo describe las 16 herramientas realmente registradas en `backend/jarvis/tools.js`. El modelo no puede inventar herramientas ni ejecutar código: solo propone un `id` y argumentos que se validan en el servidor.

## 1. Registro y riesgo

| ID | Nombre | Riesgo | Confirmación | Entrada | Fuente / efecto |
|---|---|---|---|---|---|
| `pqrs.list` | Consultar PQRS y SLA | `read` | No | `text` | PostgreSQL, filtrado por usuario/departamento. |
| `docs.search` | Buscar documentos | `read` | No | `text` | Repositorios documentales autorizados; devuelve citas. |
| `web.search` | Buscar en Internet | `external` | **Sí** | `text` | Catálogo público de Datos Abiertos de Colombia. |
| `navigate` | Abrir módulo | `ui` | No | `path` | Solo rutas internas permitidas (`/vision`, `/radicar`, `/dashboard`, `/pqrs`, `/ingesta`, `/chat`, `/jarvis`). |
| `chat` | Conversar | `read` | No | `text` | Ollama local o Gemini con consentimiento explícito; sin proveedor, mensaje honesto. |
| `desktop.system.status` | Estado del computador | `read` | No | — | CPU, RAM, disco y batería del agente local. |
| `desktop.app.open` | Abrir aplicación autorizada | `action` | No | `app` | Lista cerrada de aplicaciones del agente local. |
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

## 2. Contrato de ejecución

- Plan acotado: máximo 8 pasos, construido de forma determinista a partir del texto del usuario.
- Respuesta de `/api/jarvis/run`: `status`, `runId`, `turnId`, `answer`, `sources`, `actions`, `steps`, `provider`, `model`, `mode`, `startedAt`, `finishedAt`, `durationMs`.
- Herramienta directa: `POST /api/jarvis/tool/:tool` con `{ args, confirmationId? }`.
- Acción sensible: respuesta `202` con `confirmation: { id, tool, summary, expiresAt }`. La aprobación se consume una sola vez, expira en 5 minutos y exige el mismo usuario, herramienta y argumentos (hash SHA-256).
- Cancelación: `POST /api/jarvis/cancel`. Parada de emergencia: `POST /api/jarvis/stop` y `POST /api/jarvis/resume`. Ambas abortan ejecuciones en curso y herramientas directas, y registran auditoría.
- Plazos: cada herramienta tiene `timeoutMs`; el plazo total de una ejecución es `JARVIS_MAX_RUN_MS` (predeterminado 180.000 ms, rango 15.000–300.000 ms). Al agotarse se devuelve `504` y se registra como fallo, nunca como respuesta válida.

## 3. Proveedores de inferencia

| Proveedor | Estado verificado |
|---|---|
| `ollama` | Real. Modelo detectado `qwen3:4b` en `127.0.0.1:11434`. Se solicita JSON con un campo `answer` y razonamiento desactivado (`think:false`) para no exponer la cadena interna. `JARVIS_OLLAMA_MAX_TOKENS` (64–1024, predeterminado 400) y `JARVIS_OLLAMA_TIMEOUT_MS` (15.000–300.000, predeterminado 170.000) son configurables. |
| `gemini` | Código existente reutilizado. Sin `GEMINI_API_KEY` no hay inferencia real; requiere `cloudConsent=true`. No se simula respuesta. |
| `local` | No es un modelo: es un mensaje honesto de indisponibilidad con herramientas deterministas disponibles. |

## 4. Estado de verificación funcional

- Consulta PQRS real autorizada: verificada en entorno aislado; sin casos coincidentes para el usuario de prueba.
- Búsqueda documental con cita real: verificada (`guia_diagnostico_soporte_502_infraestructura.md`).
- Herramientas del agente local: 27/27 comprobaciones reales, incluidas CPU/RAM/disco/batería, lectura/escritura de archivos permitidos, traversal rechazado, Calculator y Bloc de notas con UI Automation.
- Browser Use: `browser.open https://example.com` devolvió el título real `Example Domain`; URLs internas y loopback bloqueadas.
- Web search: consulta real a Datos Abiertos de Colombia con fuente y URL verificables.
- Inferencia Ollama local: consulta corta con razonamiento desactivado respondió en 22 s (`Hola, ¿en qué puedo ayudarte?`) y vía HTTP en 26 s.
- Confirmaciones, cancelación, parada de emergencia, rutinas, historial, preferencias y auditoría: verificados contra PostgreSQL real en la integración 52/52.

La evidencia detallada y la distinción entre pruebas aisladas e integraciones reales están en [`JARVIS_PRUEBAS.md`](JARVIS_PRUEBAS.md).
