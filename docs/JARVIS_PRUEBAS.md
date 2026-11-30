# JARVIS — Pruebas, evidencia y matriz de requisitos

Fecha de la última ejecución: 2026-11-29. Rama: `codex/documind-jarvis`. Base documentada: `f877db1`; revisiones de limpieza `ff720b5`, `44946e4` y posteriores sobre esa rama, incluidas la vinculación segura del agente Windows (`18/18`), el análisis visual con Gemini (`10/10`) y la guía de despliegue.

## 1. Tipos de evidencia

| Tipo | Definición | Resultado |
|---|---|---|
| **Aislada** | Jest con PostgreSQL deliberadamente inaccesible (`DB_PORT=1`) y sin claves de Gemini/Pinecone. Ejecutada con `--runInBand --silent`; en paralelo, `documind.test.js` comparte `uploads` y falla de forma transitoria. No certifica integración con servicios reales. | 9 suites / 155 pruebas superadas. |
| **Suite completa con DB aislada** | Las mismas 9 suites con `JWT_SECRET` común para todas las pruebas y PostgreSQL aislado en `127.0.0.1:55432`. | 9 suites / 157 pruebas superadas. |
| **Integración real verificada** | Backend Express aislado en `127.0.0.1:5002` + PostgreSQL en `127.0.0.1:55432`, JWT real, agente nuevo en `127.0.0.1:8766`, Ollama en `127.0.0.1:11434`. Los servicios preexistentes (`5000`, `8765`, `5173`, `5432`) no se detuvieron. | 64/64 comprobaciones de `verificar_integracion_jarvis.mjs`; 36/36 de `verificar_agente_local.mjs`; 18/18 de `verificar_agente_link.mjs` con JWT y token de dispositivo reales. |
| **Interfaz real** | Edge con perfil temporal explícito; la API se redirige al backend aislado interceptando XHR (axios) y `fetch`, y se inyecta la etiqueta de sesión antes de montar React. 3 temas × 3 resoluciones más un recorrido E2E de lenguaje natural, confirmaciones, cámara, botones, parada de emergencia y navegación. | 51/51 comprobaciones; capturas finales en `%TEMP%\opencode\jarvis-ui-rediseno`. |
| **Análisis visual multimodal** | Las 10 capturas finales se enviaron una a una a Gemini `gemini-3.1-flash-lite` con `backend/scripts/analizar_capturas_jarvis.mjs`; la clave se leyó de `backend/.env` y nunca se imprimió. Solo se enviaron capturas propias con datos ficticios; un 503 transitorio se repitió con `SOLO_IMAGEN`. | 10/10 analizadas; puntajes 82–88; conclusiones y correcciones en `docs/JARVIS_ANALISIS_CAPTURAS.md`. Resultados crudos y PNG fuera del repositorio. |
| **Limpieza de recursos (A41)** | Cada script usa una etiqueta `jt_[0-9a-f]{8,32}`. El agente registra PID, HWND, FILETIME de creación, perfiles y archivos; cierra y libera solo recursos verificados como propios. El cierre se ejecuta en `finally` y ante errores, cancelaciones o señales; hay respaldo por TTL. | 0 ventanas vivas, 0 procesos huérfanos, 0 perfiles y 0 archivos temporales tras las verificaciones; inventario posterior sin CalculatorApp, Notepad ni WindowsCamera. |
| **Selección de herramientas por HTTP** | `/api/jarvis/run` con JWT real: saludos, capacidades, apertura de cámara, captura con confirmación, rechazo de grabación, estado del sistema, PQRS, documentos, búsqueda pública e instrucción ambigua. | 18 herramientas expuestas; «Abre la cámara» abre la app sin activar el sensor; «toma una foto» exige confirmación de un solo uso; grabar y transmitir se rechazan. |
| **Recuperación de servicios y login real** | `02_INICIAR_DOCUMIND_JARVIS.bat` contra servicios parcialmente caídos; API y formulario reales en Edge headless con perfil temporal. CORS con lista cerrada y redirección por rol corregidas. | `Diagnosticar` ve los PID propios; `verificar_recuperacion_ui.mjs` 5/5; `verificar_cinco_roles.mjs` 24/24 con los cinco roles del selector rápido; `/api/health` y proxy `:5173/api/health` responden. |
| **Compilación** | `npm run build` en `frontend`, ejecutado de nuevo tras el rediseño, el agente vinculado y las correcciones visuales de Gemini. | 1844 módulos; `Jarvis` CSS 7,56 kB / JS 61,93 kB; `index` CSS 77,20 kB / JS 646,67 kB. Solo advertencia de chunk >500 kB. |
| **No ejecutado / pendiente** | Requiere intervención puntual o servicios no disponibles en este entorno. | Micrófono físico/voz interactiva del usuario; Docker daemon; PostgreSQL productivo; merge y despliegue sin autorizar. Gemini nube ya quedó verificado con clave local. |

> No se han usado simulaciones de IA ni resultados falsos. El proveedor `local` es un mensaje explícito de indisponibilidad, no una respuesta generada. Las capturas se comprobaron mediante el estado real del DOM y de Puppeteer **y** fueron revisadas píxel a píxel por Gemini `gemini-3.1-flash-lite` (10/10, ver `docs/JARVIS_ANALISIS_CAPTURAS.md`). Eso no sustituye una prueba de usabilidad con personas: la revisión es automatizada y las imágenes de referencia de terceros no se versionaron ni se usaron como capturas.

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
set JWT_SECRET=<secreto-local-de-desarrollo>
set DB_HOST=127.0.0.1
set DB_PORT=55432
set DB_USER=pqrs_user
set DB_PASSWORD=<credencial-de-la-base-aislada>
set DB_NAME=pqrs_db
set BASE_URL=http://127.0.0.1:5002
cd backend
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --silent
node scripts/verificar_integracion_jarvis.mjs
node scripts/verificar_agente_local.mjs
node scripts/verificar_agente_link.mjs
cd ..\frontend
set EDGE_PATH=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe
set FRONTEND_URL=http://localhost:5173
set BACKEND_URL=http://127.0.0.1:5002
node probar_jarvis_visual.mjs
cd ..\backend
set SCREENSHOT_DIR=%TEMP%\opencode\jarvis-ui-rediseno
node scripts/analizar_capturas_jarvis.mjs
```

`verificar_agente_link.mjs` necesita el backend aislado en `:5002` y lee `DB_*` y
`JWT_SECRET` de `backend/.env`: crea un código y un dispositivo temporales,
encola una orden, comprueba revocación y auditoría, y revoca el dispositivo al
terminar. No imprime tokens. La prueba visual admite `JARVIS_TEST_TOKEN` y
`JARVIS_TEST_USER` como alternativa a `JARVIS_TEST_PASSWORD` cuando se usa un
JWT efímero firmado con el secreto local; el flujo con contraseña sigue igual.
El script de análisis visual admite `SOLO_IMAGEN` y `SALIDA_ANALISIS` para
reintentar una sola captura tras un 503 del proveedor.

Recuperación y login real contra los servicios ya levantados (sin credenciales en el repositorio):

```bat
set JARVIS_DEMO_EMAIL=admin@documind.com
set JARVIS_DEMO_PASSWORD=<credencial-demo-de-la-BD-aislada>
node frontend\verificar_recuperacion_ui.mjs

set JARVIS_DEMO_USERS_JSON=<JSON-con-los-cinco-usuarios>
node frontend\verificar_cinco_roles.mjs
```

El perfil temporal `jarvis-recuperacion-*` y `jarvis-roles-*` se elimina en `finally`. `backend\.env` con la BD aislada en `:55432` y `JWT_SECRET` aleatorio es local y está gitignored; no se publica.

Para la verificación se iniciaron instancias paralelas propias: backend en `5002` con `JARVIS_DESKTOP_URL=http://127.0.0.1:8766` y agente en `8766` con el intérprete `desktop/.venv` (que contiene `pywinauto`). Ambas se detuvieron al terminar; los servicios preexistentes quedaron intactos. Las credenciales de prueba se cambiaron solo en PostgreSQL aislado y no se versionaron.

Las comprobaciones de lenguaje natural se repitieron con un script temporal no versionado contra `/api/jarvis/run` y un JWT real; no forman parte de la suite reproducible del repositorio. La verificación final de inferencia real devolvió `provider=ollama`, `model=qwen3:4b` en ~17,5 s y limpió la sesión `jt_` posteriormente.

`LeerPids()` y `GuardarPids()` corrigen el registro anidado `{value, Count}` que impedía a `Diagnosticar`/`Detener` ver backend, frontend y Ollama. El archivo regenerado en `%TEMP%\documind-jarvis\pids.json` contiene entradas planas (backend, frontend, ollama y agente-local; además el proceso padre del agente cuando se detecta). Se verificó el ciclo completo: `Detener` liberó `5000`, `5173`, `8765` y `11434` sin huérfanos ni afectar a PostgreSQL, y `Iniciar` los devolvió con health OK.

## 3. Matriz de requisitos A01–A40

| ID | Requisito | Evidencia | Estado |
|---|---|---|---|
| A01 | Backend y esquema JARVIS disponibles | Integración real: `/api/health` 200, `/api/jarvis/status` con `database.available=true` | PASS |
| A02 | Autenticación real y fallo cerrado | Integración real: login incorrecto 401, login correcto 200; suite aislada de `auth_boundary` | PASS |
| A03 | Identidad desde JWT | Integración real: `/api/auth/me` coincide con el usuario del login | PASS |
| A04 | Aislamiento RAG entre hilos | Suite aislada `jarvis.test.js` y corrección en `chat.controller.js` (400/403/404 previos al modelo) | PASS aislado |
| A05 | Proveedores de inferencia reales o ausencia honesta | Integración real: Ollama `qwen3:4b` y Gemini `gemini-3.1-flash-lite` respondieron preguntas reales; Gemini exige consentimiento y sin clave responde 503 sin inventar | PASS real |
| A06 | Consulta corta con razonamiento desactivado | Ollama `think:false` + salida JSON; 22 s, respuesta `Hola, ¿en qué puedo ayudarte?` | PASS real |
| A07 | Sin exponer cadena de razonamiento | `sanitizeHistory` + esquema `answer`; respuesta persistida verificada sin razonamiento | PASS real |
| A08 | Instrucciones contra prompt injection en datos | Código en `models.js` y documentación de superficie no confiable | PASS aislado |
| A09 | Sin comandos arbitrarios del modelo | Registro cerrado de 18 herramientas, enrutador determinista, `validateModelSteps()` y validación de esquemas en el controlador | PASS aislado/real |
| A10 | Navegación pública con protección SSRF | `browser.open` a `example.com` real; `127.0.0.1:5001` y `127.0.0.1` bloqueados | PASS real |
| A11 | Aplicaciones Windows permitidas | Catálogo de 9 apps / 7 instaladas; cámara, Calculadora y Bloc de notas abiertos y verificados por PID/UIA (36/36) y por UI (E2E) | PASS real |
| A12 | Estado real del computador | Agente: CPU, RAM, disco y batería devueltos y comprobados; también desde un botón de la UI | PASS real |
| A13 | Búsqueda y lectura de archivos autorizados | Agente: archivo creado, buscado y leído con contenido exacto | PASS real |
| A14 | Archivos: sin sobrescritura ni traversal | Agente: ruta fuera del directorio permitido rechazada; `new_file` no sobrescribe | PASS real |
| A15 | UI Automation verificable | Agente: 44–45 controles inspeccionados y `ui.set_text` verificado | PASS real |
| A16 | Agente loopback y token | Health sin token 401, con token 200; validación de Host/Origin | PASS real |
| A17 | Búsqueda web real con fuente | `web.search` a Datos Abiertos de Colombia devolvió título y URL reales | PASS real |
| A18 | RAG con citas y permisos | Integración: `docs.search` devolvió `guia_diagnostico_soporte_502_infraestructura.md` | PASS real |
| A19 | Memoria conversacional persistida | Integración: turnos recuperados desde PostgreSQL | PASS real |
| A20 | Consulta PQRS por departamento | Integración: `pqrs.list` completada sin casos fuera del ámbito | PASS real |
| A21 | Consulta PQRS autorizada | Igual que A20 | PASS real |
| A22 | Cancelación de tareas | Suite aislada y cancelación HTTP; incluye la clasificación del modelo (`classificationRuns`) con 499 | PASS aislado/real |
| A23 | Parada de emergencia | Integración real: `stop` activa, `/run` devuelve 423, `resume` restablece; comprobado también desde la UI | PASS real |
| A24 | Preferencias e historial persistentes | Integración real: `supervised auto` guardado y recuperado; `turnId` > 0 | PASS real |
| A25 | Historial persistido | Integración real: `/api/jarvis/history` con turnos | PASS real |
| A26 | Rutinas y programación | Integración real: crear, listar, ejecutar manualmente, historial y borrar | PASS real |
| A27 | Confirmaciones de un solo uso | Integración real: 202, confirmación inválida 409; en UI, aprobación y rechazo sin ejecución no autorizada | PASS real |
| A28 | Cancelación y parada sobre herramientas directas | `orchestrator.js` con `directRuns` y `classificationRuns`; errores 499/423 auditados | PASS real |
| A29 | Parada de emergencia con persistencia | Igual que A23 | PASS real |
| A30 | Estado del agente veraz | Integración real: `desktop.available=true` y herramienta local ejecutada; si no hay agente, se informa 503 | PASS real |
| A31 | Proveedores sin disco duro falso | Integración real: `ollama.available=true` con `qwen3:4b` y `gemini.configured=true`; ambos respondieron inferencia real sin simulación | PASS real |
| A32 | Plan con pasos verificables | Integración real y UI: `/run` devolvió pasos con estado, duración y línea de tiempo | PASS real |
| A33 | Interfaz con estados y voces | UI real: HUD animado, telemetría, línea de tiempo, 35 botones y estados visibles | PASS real |
| A34 | Temas y diseño responsivo | Edge: 3 temas × 3 resoluciones, 0 px de desbordamiento y sin errores de consola, más recorrido E2E | PASS real 51/51 |
| A35 | Voz y micrófono | Edge real: reconocimiento y síntesis disponibles, 3 voces `es-ES` locales, controles «Dictar» y «Palabra JARVIS» habilitados, `speak()` inicia síntesis real. Falta solo el micrófono físico del usuario | PASS parcial (5/5 sin micrófono físico) |
| A36 | Sin secretos versionados | Revisión de `.gitignore`, diagnóstico sin valores, suite `secrets.test.js` | PASS aislado |
| A37 | Auditoría persistida | Integración real: `/api/jarvis/audit` con eventos | PASS real |
| A38 | Rechazo de traversal y rutas peligrosas | Agente y servidor: rutas fuera de allowlist rechazadas | PASS real |
| A39 | Scripts seguros de operación | `04_DIAGNOSTICO` y `03_EJECUTAR_PRUEBAS` ejecutados; PID registrados, sin cierre de procesos ajenos | PASS real |
| A40 | Registro completo de herramientas | Integración real: 18 herramientas expuestas por `/api/jarvis/tools`, incluidas `capabilities.describe` y `camera.capture` | PASS real |
| A11 | Cámara autorizada | Integración real: «Abre la cámara» solo abre la app; «toma una foto» exige confirmación; rechazar no activa el sensor; captura real 1920×1080 con indicador cerrado y confirmación no reutilizable | PASS real 7/7 |
| A41 | Limpieza de recursos de prueba | Etiqueta `jt_` validada en gateway y agente; rechazo de etiqueta inválida y de `session` dentro de `args`; reutilización de ventana de la misma sesión; cierre con handle + PID + ruta + FILETIME; limpieza en `finally`, ante errores y por TTL. `session.cleanup` no aparece en `/health` ni en el manifiesto del modelo. | PASS real 0 huérfanos |
| A42 | Vinculación segura del agente Windows por usuario | JWT real y token de dispositivo real: código de 8 caracteres, expiración de 10 minutos y un solo uso (409 al reutilizar), token de 32 bytes mostrado una vez y guardado solo como HMAC, cola saliente con entrega única, lista cerrada de herramientas (rechazo de `ui.set_text` con 400), resultado auditado, revocación inmediata (401 posterior) e instalador con URL pública incrustada | PASS real 18/18 (aislado, no despliegue público) |
| A43 | Revisión visual multimodal del rediseño | 10 capturas propias con datos ficticios analizadas por Gemini `gemini-3.1-flash-lite`; 82–88 puntos; se corrigieron la barra engañosa en reposo («En espera» sin porcentaje), el CPU truncado y la separación de la parada de emergencia; el reanálisis ya no reporta los dos primeros hallazgos | PASS 10/10 (revisión automatizada, no usuarios reales) |

Nota de verificación final: Alt+Tab en Windows 11 muestra cada pestaña de Chromium como una entrada independiente, por lo que una inspección solo con `EnumWindows` puede dar falsos negativos. El inventario final incluyó `Desktop(backend='uia')` y `TabItem` de todos los navegadores; las pestañas `DocuMind Enterprise — Plataforma RAG, PQRS & Agentes IA` alojadas en la ventana de ChatGPT se cerraron individualmente, sin cerrar ChatGPT ni sus otras pestañas. Quedan 0 pestañas DocuMind, 0 ventanas de navegador de prueba y 0 procesos `msedge`/`chrome`/`chromium`.

## 4. Limitaciones verificadas

- Gemini real verificado: con clave introducida localmente mediante `scripts\configurar_gemini.ps1` (entrada oculta o `-DesdeEntorno` con `GEMINI_API_KEY_LOCAL`), sin imprimirla ni versionarla, y backend reiniciado, `/api/jarvis/status` informa `gemini.configured=true` y una consulta con `provider=gemini` y `cloudConsent: true` devolvió `provider=gemini`, `model=gemini-3.1-flash-lite` con texto real. Sin consentimiento, el backend exige confirmación; no se simula respuesta.
- La voz usa Web Speech API: en Edge real se verificaron reconocimiento, síntesis, voces `es-ES` locales, controles y `speak()`. La dictación efectiva depende del micrófono físico y su permiso; no se certificó en navegadores distintos de Edge.
- `frontend\verificar_rutinas.mjs` verifica 8/8 el ciclo multi-paso real: crear, rechazo sin confirmar (409), ejecutar con `confirmed: true`, historial, rechazo de borrado sin confirmar, borrado y limpieza; exige `JARVIS_DEMO_PASSWORD` por entorno.
- Abrir la Cámara de Windows no activa el sensor. Tomar una foto única sí está implementado y verificado con cámara real, confirmación de un solo uso e indicador visible; grabar pantalla o video, escuchar el micrófono y transmitir imágenes siguen sin estar autorizados y se responden con rechazo explícito. Las imágenes de prueba se eliminan para no conservar fotos del entorno del usuario.
- La paleta del HUD se derivó por análisis programático de `docs/referencias-jarvis/`; esa carpeta permanece sin seguimiento Git y sus imágenes no se publican en el repositorio. Las 13 referencias y las 10 capturas del rediseño se analizaron con Gemini y se conservaron como texto en `docs/JARVIS_ANALISIS_VISUAL.md` y `docs/JARVIS_ANALISIS_CAPTURAS.md`.
- Docker daemon no estuvo disponible; la base de pruebas fue PostgreSQL aislado local, no un contenedor ni producción. `docker-compose.prod.example.yml` y `render.yaml` son plantillas revisadas, no despliegues ejecutados.
- El despliegue público y el merge a `main` no están verificados: no hay acceso autorizado y `gh` no está autenticado. El PR quedó preparado en `docs/JARVIS_PR.md`; la guía `docs/GUIA_DESPLIEGUE_PRODUCCION.md` distingue explícitamente lo probado en local de lo pendiente.
- Jest en paralelo hace que `documind.test.js` y otras suites compartan `uploads`; la evidencia válida corresponde a `--runInBand --silent`. Las pruebas que usan JWT necesitan un `JWT_SECRET` común y las pruebas de automatización necesitan la DB aislada; sin esas variables aparecen 401/400 no relacionados con JARVIS.
- El respaldo de limpieza por TTL (`JARVIS_SESSION_TTL_SECONDS`) está implementado en el agente, pero no se cronometró con un TTL reducido. La evidencia ejecutada cubre limpieza explícita, limpieza al finalizar una ejecución etiquetada y limpieza ante un error de herramienta.
- La prueba visual intercepta XHR y `fetch` únicamente dentro del navegador de prueba para redirigir la API y añadir la etiqueta; no modifica el código de la interfaz ni los servicios existentes.
- Ollama funciona en CPU sin GPU; una generación abortada por el cliente puede quedar atascada en el servidor y requirió reinicio local autorizado. Queda documentado como limitación operativa.
- No se hicieron pruebas de penetración externas; los resultados son verificaciones internas reproducibles.
