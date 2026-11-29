# Estado de desarrollo: DocuMind + JARVIS

Auditoría inicial: 2026-11-28, base `6d415d92a408e944cc75bfb0521e5fca3af2ed26`.
Última actualización: 2026-11-29, rama `codex/documind-jarvis`, base documentada `f877db1`.

## 1. Estado actual

JARVIS quedó implementado e integrado en el monolito modular Express/React. La plataforma es funcional y demostrable en el entorno local aislado. No se ha desplegado en producción ni se ha sincronizado con GitHub. El entorno de pruebas quedó cerrado: 0 ventanas de navegador de prueba, 0 perfiles `jarvis-*`, 0 archivos temporales, y únicamente los servicios necesarios en escucha (backend `5000` y agente `8765`). Las ventanas abiertas manualmente (ChatGPT, ATENA/Brave, terminal) no se cerraron.

| Componente | Estado | Evidencia |
|---|---|---|
| Gateway `/api/jarvis/*` | Implementado | JWT, RBAC, rate limits, validación estricta, 17 herramientas expuestas. |
| Núcleo y orquestador | Implementado | Enrutamiento determinista, clasificación opcional validada, confirmaciones de un solo uso, cancelación, parada de emergencia, auditoría y plazos configurables. |
| Catálogo y capacidades | Implementado | `capabilities.js` y `router.js`; 9 apps posibles, 7 instaladas en el equipo de pruebas; cámara solo abre app, sin sensor/captura/transmisión. |
| Memoria PostgreSQL | Implementada | `jarvis_001.sql` + `ensureSchema()` idempotente; preferencias, turnos, auditoría y rutinas persistidas e integradas. |
| Proveedores | Implementados | Ollama local verificado con `qwen3:4b`; Gemini existente reutilizado, sin clave en este entorno. No hay IA simulada. |
| Browser Use | Implementado | Edge aislado con `puppeteer-core`; título real de `example.com`, SSRF bloqueado. |
| Agente Windows | Implementado | Loopback, token, Host/Origin, allowlists, UI Automation, archivos seguros y limpieza verificada de recursos propios; 36/36 comprobaciones reales. |
| Interfaz `/jarvis` | Implementada | Ruta lazy, HUD animado, telemetría, línea de tiempo, chat, herramientas, confirmaciones, temas y voz configurable; 49/49 comprobaciones reales. |
| Automatizaciones | Implementadas | Rutinas persistidas y ejecución manual verificada; scheduler por intervalos con `America/Bogota`, opcional. |
| Scripts `01`–`06` | Implementados | Instalar, iniciar, probar, diagnosticar, detener solo PID propios y actualizar sin fusionar ni hacer push. |

## 2. Resultados de verificación

- **Aislado:** 9 suites / 157 pruebas Jest del backend con `JWT_SECRET` común y PostgreSQL aislado (`--runInBand --silent`).
- **Integración real:** 64/64 comprobaciones contra backend, PostgreSQL aislado, Ollama y agente local.
- **Agente local:** 36/36 comprobaciones reales de CPU/RAM/disco/batería, archivos, 9 apps en catálogo / 7 instaladas, cámara, Calculadora y Bloc de notas, UI Automation (45 controles y escritura verificada) y cierre A41 por HWND + PID + ruta + FILETIME.
- **Selección por lenguaje natural:** cámara abre la app; grabar/fotografiar se rechaza; la instrucción ambigua sobre recursos del servidor elige telemetría actual; capacidades se describen sin inferencia.
- **Interfaz real:** 49/49 comprobaciones en 3 temas × 3 resoluciones y un recorrido E2E con lenguaje natural, confirmaciones, botones, parada de emergencia y navegación; sin errores de consola y 0 px de desbordamiento. Páginas, contextos y navegador se cierran en `finally` con timeout y fallback de kill.
- **Compilación:** `npm run build` correcto (1841 módulos, `Jarvis` CSS 5,01 kB / JS 53,03 kB, `index` CSS 73,12 kB / JS 640,55 kB); único aviso de chunk principal mayor a 500 kB.
- **URL local verificada:** `http://127.0.0.1:5173/jarvis` (backend `5000`, agente `8765`, PostgreSQL aislado `55432`, Ollama `11434`).

La matriz completa A01–A40 y la distinción entre pruebas aisladas, integraciones reales y pendientes están en [`JARVIS_PRUEBAS.md`](JARVIS_PRUEBAS.md).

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

## 4. Pendiente y limitaciones reales

- Gemini nube requiere `GEMINI_API_KEY` y consentimiento explícito; no se ha ejecutado inferencia real ni se simulará sin clave.
- Voz y micrófono requieren prueba interactiva con Web Speech API; dependen del navegador.
- Activar el sensor de la cámara, tomar fotografías, grabar pantalla o video, escuchar el micrófono y transmitir imágenes no están implementados ni autorizados.
- `docs/referencias-jarvis/` permanece sin seguimiento Git: se usó para derivar la paleta del HUD, pero sus imágenes no se publican.
- Docker daemon y credenciales de PostgreSQL productivo no estuvieron disponibles; no se aplicaron migraciones a producción.
- No se realizaron auditoría externa de penetración, compras, despliegue, push ni merge.
- Ollama en CPU puede dejar una generación atascada si el cliente aborta; se reinició el servicio local con autorización y quedó documentado.

## 5. Historial de la auditoría inicial (2026-11-28)

- La copia original estaba en `fix/estabilizacion-final-documind` sin cambios Git registrados ni archivos no ignorados sin seguimiento. Los archivos ignorados no fueron inventariados ni modificados.
- Los cinco commits más recientes consultados de ambos repositorios coincidían; la rama listada en GitHub para ambos era `main`. No se realizó sincronización ni escritura en GitHub.
- Antes de la corrección, 137 pruebas del backend pasaban sin PostgreSQL ni claves externas, incluidas expectativas de autenticación inseguras.
- Se reprodujeron dos vías de autenticación indebida: contraseña alternativa distinta al hash y acceso de demostración ante fallo de base de datos. La rama de desarrollo las elimina y conserva bcrypt.
- Después de la corrección inicial, 140 pruebas pasaban con PostgreSQL inaccesible; ese resultado no certificaba servicios reales, interfaz ni despliegue.

## 6. Reproducción de pruebas aisladas en Windows

En `backend`, instalar dependencias desde `package-lock.json` con `npm ci --ignore-scripts`. En una consola `cmd`, definir `JWT_SECRET`, `NODE_ENV=test`, `DB_HOST=127.0.0.1`, `DB_PORT=1` y dejar vacías las claves externas. Ejecutar `npm test -- --runInBand --silent`. Esta configuración no prueba una conexión real a PostgreSQL; las pruebas crean y limpian archivos en `uploads` del checkout, por lo que deben ejecutarse en una copia aislada sin datos del usuario.
