# JARVIS — Pruebas, evidencia y matriz de requisitos

Fecha de la última ejecución: 2026-11-29. Rama: `codex/documind-jarvis`. Base anterior: `94b97a8`.

## 1. Tipos de evidencia

| Tipo | Definición | Resultado |
|---|---|---|
| **Aislada** | Jest con PostgreSQL deliberadamente inaccesible (`DB_PORT=1`) y sin claves de Gemini/Pinecone. No certifica integración con servicios reales. | 9 suites / 153 pruebas superadas. |
| **Integración real verificada** | Backend Express + PostgreSQL aislado en `127.0.0.1:55432`, JWT real, agente local en `127.0.0.1:8765`, Ollama en `127.0.0.1:11434` y Edge mediante `puppeteer-core`. | 56/56 comprobaciones de `verificar_integracion_jarvis.mjs`; 27/27 de `verificar_agente_local.mjs`. |
| **Interfaz real** | Navegador Edge, 3 temas × 3 resoluciones, sesión real inyectada antes de montar React. | 36/36 comprobaciones; capturas en `%TEMP%\opencode\jarvis-ui`. |
| **Compilación** | `npm run build` en `frontend`. | 1839 módulos; `Jarvis` ≈44 kB; `index` 640,40 kB; CSS 72,26 kB. Solo advertencia de chunk >500 kB. |
| **No ejecutado / pendiente** | Requiere credenciales o consentimiento que no están disponibles. | Gemini nube sin `GEMINI_API_KEY`; micrófono/voz interactiva; Docker daemon; PostgreSQL productivo. |

> No se han usado simulaciones de IA ni resultados falsos. El proveedor `local` es un mensaje explícito de indisponibilidad, no una respuesta generada.

## 2. Comandos reproducibles

```bat
03_EJECUTAR_PRUEBAS.bat
```

Ejecuta Jest y la compilación. Para incluir integración real con servicios activos:

```bat
set JARVIS_INTEGRACION=1
03_EJECUTAR_PRUEBAS.bat
```

Verificación manual equivalente (la contraseña de prueba se pasa por entorno y no se versiona):

```bat
set JARVIS_TEST_PASSWORD=<contraseña-del-usuario-aislado>
set BASE_URL=http://127.0.0.1:5000
cd backend
node scripts/verificar_integracion_jarvis.mjs
node scripts/verificar_agente_local.mjs
cd ..\frontend
set EDGE_PATH=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe
node probar_jarvis_visual.mjs
```

## 3. Matriz de requisitos A01–A40

| ID | Requisito | Evidencia | Estado |
|---|---|---|---|
| A01 | Backend y esquema JARVIS disponibles | Integración real: `/api/health` 200, `/api/jarvis/status` con `database.available=true` | PASS |
| A02 | Autenticación real y fallo cerrado | Integración real: login incorrecto 401, login correcto 200; suite aislada de `auth_boundary` | PASS |
| A03 | Identidad desde JWT | Integración real: `/api/auth/me` coincide con el usuario del login | PASS |
| A04 | Aislamiento RAG entre hilos | Suite aislada `jarvis.test.js` y corrección en `chat.controller.js` (400/403/404 previos al modelo) | PASS aislado |
| A05 | Proveedores de inferencia reales o ausencia honesta | Integración real: Ollama `qwen3:4b` detectado y consulta respondida; Gemini exige consentimiento y sin clave responde 503 sin inventar | PASS |
| A06 | Consulta corta con razonamiento desactivado | Ollama `think:false` + salida JSON; 22 s, respuesta `Hola, ¿en qué puedo ayudarte?` | PASS real |
| A07 | Sin exponer cadena de razonamiento | `sanitizeHistory` + esquema `answer`; respuesta persistida verificada sin razonamiento | PASS real |
| A08 | Instrucciones contra prompt injection en datos | Código en `models.js` y documentación de superficie no confiable | PASS aislado |
| A09 | Sin comandos arbitrarios del modelo | Registro cerrado de 16 herramientas; validación de esquemas en controlador | PASS aislado |
| A10 | Navegación pública con protección SSRF | `browser.open` a `example.com` real; `127.0.0.1:5001` y `127.0.0.1` bloqueados | PASS real |
| A11 | Aplicaciones Windows permitidas | Agente: Calculator y Bloc de notas abiertos y verificados por PID/UIA | PASS real (27/27) |
| A12 | Estado real del computador | Agente: CPU, RAM, disco y batería devueltos y comprobados | PASS real |
| A13 | Búsqueda y lectura de archivos autorizados | Agente: archivo creado, buscado y leído con contenido exacto | PASS real |
| A14 | Archivos: sin sobrescritura ni traversal | Agente: ruta fuera del directorio permitido rechazada; `new_file` no sobrescribe | PASS real |
| A15 | UI Automation verificable | Agente: controles inspeccionados y `ui.set_text` verificado | PASS real |
| A16 | Agente loopback y token | Health sin token 401, con token 200; validación de Host/Origin | PASS real |
| A17 | Búsqueda web real con fuente | `web.search` a Datos Abiertos de Colombia devolvió título y URL reales | PASS real |
| A18 | RAG con citas y permisos | Integración: `docs.search` devolvió `guia_diagnostico_soporte_502_infraestructura.md` | PASS real |
| A19 | Memoria conversacional persistida | Integración: turnos recuperados desde PostgreSQL | PASS real |
| A20 | Consulta PQRS por departamento | Integración: `pqrs.list` completada sin casos fuera del ámbito | PASS real |
| A21 | Consulta PQRS autorizada | Igual que A20 | PASS real |
| A22 | Cancelación de tareas | Código y suites aisladas; cancelación de herramientas directas | PASS aislado |
| A23 | Parada de emergencia | Integración real: `stop` activa, `/run` devuelve 423, `resume` restablece | PASS real |
| A24 | Preferencias e historial persistentes | Integración real: `supervised auto` guardado y recuperado; `turnId` > 0 | PASS real |
| A25 | Historial persistido | Integración real: `/api/jarvis/history` con turnos | PASS real |
| A26 | Rutinas y programación | Integración real: crear, listar, ejecutar manualmente, historial y borrar | PASS real |
| A27 | Confirmaciones de un solo uso | Integración real: 202, confirmación inválida 409 | PASS real |
| A28 | Cancelación y parada sobre herramientas directas | Código en `orchestrator.js` con `directRuns`; suite aislada | PASS aislado |
| A29 | Parada de emergencia con persistencia | Igual que A23 | PASS real |
| A30 | Estado del agente veraz | Integración real: `desktop.available=true` y herramienta local ejecutada; si no hay agente, se informa 503 | PASS real |
| A31 | Proveedores sin disco duro falso | Integración real: `ollama.available=true`, `gemini.configured=false` según entorno | PASS real |
| A32 | Plan con pasos verificables | Integración real: `/run` devolvió pasos con estado y duración | PASS real |
| A33 | Interfaz con estados y voces | Revisión de UI real: 27 botones y estados visibles en 9 escenarios | PASS real |
| A34 | Temas y diseño responsivo | Edge: 3 temas × 3 resoluciones, 0 px de desbordamiento, sin errores de consola | PASS real 36/36 |
| A35 | Voz y micrófono | Web Speech API implementada; requiere prueba interactiva con micrófono | PENDIENTE entorno |
| A36 | Sin secretos versionados | Revisión de `.gitignore`, diagnóstico sin valores, suite `secrets.test.js` | PASS aislado |
| A37 | Auditoría persistida | Integración real: `/api/jarvis/audit` con eventos | PASS real |
| A38 | Rechazo de traversal y rutas peligrosas | Agente y servidor: rutas fuera de allowlist rechazadas | PASS real |
| A39 | Scripts seguros de operación | `04_DIAGNOSTICO` y `03_EJECUTAR_PRUEBAS` ejecutados; PID registrados, sin cierre de procesos ajenos | PASS real |
| A40 | Registro completo de herramientas | Integración real: 16 herramientas expuestas por `/api/jarvis/tools` | PASS real |

## 4. Limitaciones verificadas

- Sin `GEMINI_API_KEY` no se ha ejecutado inferencia Gemini real. Se comprobó que la ausencia se informa con 503 y consentimiento previo; no se simula respuesta.
- La voz depende de Web Speech API y permiso de micrófono; no se certificó en navegadores distintos de Edge.
- Docker daemon no estuvo disponible; la base de pruebas fue PostgreSQL aislado local, no un contenedor ni producción.
- Ollama funciona en CPU sin GPU; una generación abortada por el cliente puede quedar atascada en el servidor y requirió reinicio local autorizado. Queda documentado como limitación operativa.
- No se hicieron pruebas de penetración externas; los resultados son verificaciones internas reproducibles.
