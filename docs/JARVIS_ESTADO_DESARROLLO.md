# Estado de desarrollo: DocuMind + JARVIS

Auditoría inicial: 2026-11-28, base `6d415d92a408e944cc75bfb0521e5fca3af2ed26`.
Última actualización: 2026-11-29, rama `codex/documind-jarvis`, base documentada `f877db1`.

## 1. Estado actual

JARVIS quedó implementado e integrado en el monolito modular Express/React. La plataforma es funcional y demostrable en el entorno local aislado. No se ha desplegado en producción ni se ha sincronizado con GitHub. Tras la recuperación de 2026-11-29 permanecen en escucha backend `5000`, frontend `5173`, agente `8765`, Ollama `11434` y PostgreSQL `55432`; los PID concretos se consultan con `04_DIAGNOSTICO.bat`. La instancia `5432` no fue modificada. El ciclo `Detener` → `Iniciar` se ejecutó y verificó por puertos: todos los servicios propios se detuvieron sin huérfanos (incluido el hijo que escucha en `8765`) y volvieron a levantarse con health OK. Los perfiles de navegador temporales se eliminan en `finally`; solo se conservan las capturas de evidencia documentadas en `%TEMP%\opencode\jarvis-ui`. No se cerraron ChatGPT, OpenCode, Brave/ATENA, el teclado en pantalla ni documentos personales.

| Componente | Estado | Evidencia |
|---|---|---|
| Gateway `/api/jarvis/*` | Implementado | JWT, RBAC, rate limits, validación estricta, 18 herramientas expuestas. |
| Núcleo y orquestador | Implementado | Enrutamiento determinista, clasificación opcional validada, confirmaciones de un solo uso, cancelación, parada de emergencia, auditoría y plazos configurables. |
| Catálogo y capacidades | Implementado | `capabilities.js` y `router.js`; 9 apps posibles, 7 instaladas en el equipo de pruebas; abrir Cámara no activa el sensor; una foto única requiere confirmación de un solo uso e indicador visible. |
| Memoria PostgreSQL | Implementada | `jarvis_001.sql` + `ensureSchema()` idempotente; preferencias, turnos, auditoría y rutinas persistidas e integradas. |
| Proveedores | Implementados y verificados | Ollama local con `qwen3:4b` y Gemini nube con `gemini-3.1-flash-lite` (clave local, consentimiento explícito). No hay IA simulada. |
| Browser Use | Implementado | Edge aislado con `puppeteer-core`; título real de `example.com`, SSRF bloqueado. |
| Agente Windows | Implementado | Loopback, token, Host/Origin, allowlists, UI Automation, archivos seguros y limpieza verificada de recursos propios; 36/36 comprobaciones reales. |
| Interfaz `/jarvis` | Implementada | Ruta lazy, HUD animado, telemetría, línea de tiempo, chat, herramientas, confirmaciones, temas y voz configurable; 51/51 comprobaciones reales. |
| Automatizaciones | Implementadas | Rutinas persistidas y ejecución manual verificada; scheduler por intervalos con `America/Bogota`, opcional. |
| Scripts `01`–`06` | Implementados y recuperados | Delegación en `documind_servicios.ps1`: detección por puerto sin duplicados, arranque de Ollama, salud HTTP y registro plano de PID propios; `Diagnosticar` verifica los 4 servicios. |

## 2. Resultados de verificación

- **Aislado:** 9 suites / 157 pruebas Jest del backend con `JWT_SECRET` común y PostgreSQL aislado (`--runInBand --silent`).
- **Integración real:** 64/64 comprobaciones contra backend, PostgreSQL aislado, Ollama y agente local.
- **Agente local:** 36/36 comprobaciones reales de CPU/RAM/disco/batería, archivos, 9 apps en catálogo / 7 instaladas, cámara, Calculadora y Bloc de notas, UI Automation (45 controles y escritura verificada) y cierre A41 por HWND + PID + ruta + FILETIME.
- **Selección por lenguaje natural:** «Abre la cámara» abre la app sin activar el sensor; «toma una foto» elige `camera.capture` y exige confirmación; grabar, capturar pantalla y transmitir se rechazan; la instrucción ambigua sobre recursos del servidor elige telemetría actual; capacidades se describen sin inferencia.
- **Interfaz real:** 51/51 comprobaciones en 3 temas × 3 resoluciones y un recorrido E2E con lenguaje natural, confirmaciones, cámara, botones, parada de emergencia y navegación; sin errores de consola y 0 px de desbordamiento. Páginas, contextos y navegador se cierran en `finally` con timeout y fallback de kill.
- **Compilación:** `npm run build` correcto (1844 módulos, `Jarvis` CSS 7,56 kB / JS 61,93 kB, `index` CSS 77,20 kB / JS 646,67 kB); único aviso de chunk principal mayor a 500 kB.
- **URL local verificada:** `http://127.0.0.1:5173/jarvis` (backend `5000`, agente `8765`, PostgreSQL aislado `55432`, Ollama `11434`).
- **Recuperación real (2026-11-29):** `backend\.env` local (gitignored) con `JWT_SECRET` aleatorio y BD aislada `:55432`. Las cinco credenciales rápidas del login se sincronizaron solo en esa BD mediante hashes bcrypt y se entregan por entorno/canal privado; **sus valores no se versionan**. `frontend\verificar_cinco_roles.mjs`: 24/24 en Edge real, comprobando roles por `/api/auth/me`, aterrizaje por rol, acceso a JARVIS y rechazo de `/dashboard` para no administradores. Sin secretos en el repositorio.
- **Vinculación segura del agente Windows:** 18/18 comprobaciones con JWT y token de dispositivo reales (`backend/scripts/verificar_agente_link.mjs`): emparejamiento de un solo uso, HMAC del token, entrega única de comandos, lista cerrada de herramientas, revocación inmediata y auditoría. El canal es saliente HTTPS; el puerto local `8765` no se expone.
- **Revisión visual multimodal:** 10 capturas propias analizadas por Gemini `gemini-3.1-flash-lite` (82–88 puntos) con correcciones aplicadas y reanalizadas; detalle en `docs/JARVIS_ANALISIS_CAPTURAS.md`.
- **Inferencia real desde JARVIS:** `/api/jarvis/run` devolvió `provider=ollama`, `model=qwen3:4b`, 17,5 s; la sesión de prueba se limpió por `/api/jarvis/session/cleanup`.

La matriz completa A01–A43 y la distinción entre pruebas aisladas, integraciones reales y pendientes están en [`JARVIS_PRUEBAS.md`](JARVIS_PRUEBAS.md).

## 3. Correcciones relevantes durante la recuperación

- RAG IDOR en `chat.controller.js`: validación de propiedad del hilo antes de consultar el modelo.
- Autenticación fail-closed: eliminadas contraseña alternativa y acceso de demostración ante fallo de base de datos.
- `db.query()` no añade `RETURNING id` cuando el INSERT ya declara su propio `RETURNING`; `savePreferences` usa `RETURNING user_id`.
- Cancelación y parada de emergencia ampliadas a herramientas directas y a la clasificación del modelo (`classificationRuns`), con errores 499/423 auditados.
- UWP/ApplicationFrameHost y COM STA corregidos en el agente; la presencia de paquetes se detecta por registro de Windows y el Bloc de notas usa `System32/notepad.exe` para UI Automation confiable.
- Enrutamiento determinista con sinónimos en español y `capabilities.describe` para responder qué puede hacer JARVIS sin inferir límites.
- Diferenciación explícita entre abrir la aplicación Cámara y activar el sensor o capturar/transmitir contenido; las peticiones sensibles se rechazan con una respuesta verificable.
- Inferencia local con `think:false` y salida JSON de un campo `answer`: evita exponer razonamiento interno y reduce latencia. El mensaje de indisponibilidad se excluye del historial enviado al modelo; el descubrimiento de Ollama se cachea 15 s y el clasificador tiene plazo propio.
- Errores `JarvisError` conservan su código cuando falla un plan de un solo paso, en lugar de enmascararse como 502.
- Prueba visual ampliada con un recorrido E2E real desde el navegador y corregida para inyectar sesión y tema antes de que React monte.
- Scripts heredados sin ruta personal de Docker ni cierre indiscriminado de procesos Node.
- CORS: lista cerrada de orígenes locales (`localhost`/`127.0.0.1` en `:5173`/`:3000`) con ampliación explícita por `CORS_ORIGINS`; corregía el bloqueo real `No 'Access-Control-Allow-Origin' header` al llamar `/api/repositories` desde `127.0.0.1:5173`.
- Redirección por rol: `App.jsx` ya no fuerza `/pqrs` al autenticar; respeta `ADMIN → /dashboard`, `SUPERVISOR/AGENTE → /pqrs` y `LEGAL/FINANCIERO/RECLUTADOR → /ingesta`.
- Registro de PID: `LeerPids()` aplana registros antiguos anidados y `GuardarPids()` valida tipos numéricos propios, de modo que `Diagnosticar` y `Detener` ven backend, frontend, agente y Ollama. `RegistrarSiFalta()` acepta `ProcessId` (CIM) e `Id` (Start-Process) y `Detener` cierra recursivamente solo los hijos propios del agente, sin afectar al shell de OpenCode ni a PostgreSQL.

## 4. Pendiente y limitaciones reales

- Gemini nube quedó configurado con clave local (script `configurar_gemini.ps1`, valor nunca impreso ni versionado) y se verificó inferencia real con `cloudConsent: true`; la respuesta se identifica como `provider=gemini`, `model=gemini-3.1-flash-lite`. Ollama sigue disponible como proveedor local sin costo.
- Voz y micrófono requieren prueba interactiva con Web Speech API; dependen del navegador.
- Abrir la app Cámara no activa el sensor. Tomar una foto única sí está implementado y verificado con cámara real, confirmación de un solo uso e indicador visible. Grabar pantalla o video, escuchar el micrófono y transmitir imágenes siguen sin estar autorizados.
- `docs/referencias-jarvis/` permanece sin seguimiento Git: se usó para derivar la paleta del HUD, pero sus imágenes no se publican.
- Docker daemon y credenciales de PostgreSQL productivo no estuvieron disponibles; no se aplicaron migraciones a producción.
- No se realizaron auditoría externa de penetración, compras, despliegue ni merge. El push de `codex/documind-jarvis` fue autorizado y ejecutado; la rama quedó publicada sin `main`.
- Ollama en CPU puede dejar una generación atascada si el cliente aborta; se reinició el servicio local con autorización y quedó documentado.

## 5. Historial de la auditoría inicial (2026-11-28)

- La copia original estaba en `fix/estabilizacion-final-documind` sin cambios Git registrados ni archivos no ignorados sin seguimiento. Los archivos ignorados no fueron inventariados ni modificados.
- Los cinco commits más recientes consultados de ambos repositorios coincidían; la rama listada en GitHub para ambos era `main`. No se realizó sincronización ni escritura en GitHub.
- Antes de la corrección, 137 pruebas del backend pasaban sin PostgreSQL ni claves externas, incluidas expectativas de autenticación inseguras.
- Se reprodujeron dos vías de autenticación indebida: contraseña alternativa distinta al hash y acceso de demostración ante fallo de base de datos. La rama de desarrollo las elimina y conserva bcrypt.
- Después de la corrección inicial, 140 pruebas pasaban con PostgreSQL inaccesible; ese resultado no certificaba servicios reales, interfaz ni despliegue.

## 6. Reproducción de pruebas aisladas en Windows

En `backend`, instalar dependencias desde `package-lock.json` con `npm ci --ignore-scripts`. En una consola `cmd`, definir `JWT_SECRET`, `NODE_ENV=test`, `DB_HOST=127.0.0.1`, `DB_PORT=1` y dejar vacías las claves externas. Ejecutar `npm test -- --runInBand --silent`. Esta configuración no prueba una conexión real a PostgreSQL; las pruebas crean y limpian archivos en `uploads` del checkout, por lo que deben ejecutarse en una copia aislada sin datos del usuario.
