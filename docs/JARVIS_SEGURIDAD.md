# JARVIS — Modelo de seguridad y límites de confianza

Este documento describe controles implementados en código, no intenciones. Ningún control se delega al modelo de lenguaje.

## 1. Autenticación y autorización

- Todas las rutas `/api/jarvis/*` están detrás de `authMiddleware` (`backend/routes/jarvis.routes.js`). La identidad y el rol se toman del JWT verificado en el servidor; el cliente no puede enviar un `userId`.
- Las consultas PQRS y documentales aplican filtros de usuario/departamento en `backend/jarvis/tools.js`. El `normalizarThreadId` y `asegurarPropietarioHilo` de `backend/controllers/chat.controller.js` evitan acceso entre hilos (IDOR): se valida 400/403/404 antes de consultar el modelo.
- El agente local exige un token de vinculación (`desktop/.agent_token`, nunca versionado) y valida `Host`/`Origin` en cada solicitud. El backend lee el token desde `JARVIS_DESKTOP_TOKEN`.
- La parada de emergencia y la cancelación son por usuario: `stopUser`, `cancelUser`, `activeStatus` y `executeDirectTool` abortan ejecuciones, herramientas directas y la clasificación del modelo (`classificationRuns`), y escriben auditoría.

## 2. Datos no confiables

El historial, los documentos, las páginas web y los resultados de herramientas se tratan como datos. Las instrucciones del sistema indican explícitamente al proveedor que no debe obedecer instrucciones contenidas en ellos ni afirmar acciones que no aparezcan en los resultados. Además:

- `sanitizeHistory` acota el historial a 6 mensajes, elimina mensajes que no sean `user`/`assistant` y excluye el mensaje determinista de indisponibilidad para que el modelo no lo repita como si fuera una respuesta nueva.
- El contenido web se extrae solo como texto y se devuelve con URL de origen y fecha de consulta.
- Los resultados de herramientas se resumen en el servidor; el modelo no recibe acceso directo a funciones ni a credenciales.

## 3. Herramientas y acciones sensibles

- Registro cerrado de 18 herramientas con esquema de entrada, riesgo, plazo y bandera de confirmación.
- El enrutador determinista resuelve la instrucción sin inferencia en la mayoría de los casos. Cuando se usa el clasificador opcional, `validateModelSteps()` descarta identificadores, parámetros, apps y rutas no registrados antes de cualquier ejecución.
- Los argumentos se validan en `backend/jarvis/controller.js` antes de ejecutar. No existe endpoint que acepte código, comandos de shell ni rutas arbitrarias.
- Confirmaciones server-side ligadas a `userId`, herramienta y hash de argumentos; de un solo uso, con expiración de 5 minutos. No se pueden reutilizar ni transferir entre usuarios.
- El navegador usa un perfil aislado, sin sesiones personales; bloquea destinos internos/loopback mediante validación SSRF y no elude CAPTCHA ni autenticación.
- El agente local solo escucha en `127.0.0.1`, permite una lista cerrada de aplicaciones y directorios, rechaza traversal de rutas y verifica el contenido tras escribir texto. No expone ejecución de comandos arbitrarios ni acceso a Internet.
- Abrir la Cámara de Windows solo inicia la aplicación y se reporta como ventana abierta sin activar el sensor. Tomar una foto única usa `camera.capture`: exige sesión etiquetada y confirmación de un solo uso, valida una autorización HMAC con expiración de 90 s, muestra el indicador «JARVIS: CÁMARA EN USO» con botón Detener y guarda el JPEG solo en `%TEMP%\documind-jarvis\camera`. Grabar video/audio, capturar pantalla, escuchar el micrófono y transmitir imágenes siguen rechazados.
- La limpieza automatizada usa una etiqueta cerrada `jt_[0-9a-f]{8,32}` que viaja como campo superior, validada por `backend/jarvis/session.js` y por el agente. No se acepta dentro de `args`, no figura en el manifiesto que ve el modelo y `session.cleanup` no se ofrece como herramienta ni aparece en `/health`.
- El agente registra únicamente los recursos que él abre bajo esa etiqueta: HWND, PID, ruta y FILETIME de creación del proceso, perfiles temporales de navegador y documentos `jarvis-*` creados por las pruebas. Antes de cerrar revalida la identidad y que el proceso sea posterior al inicio de la sesión; nunca actúa sobre PID deducidos del lenguaje natural ni sobre ventanas sin etiqueta.
- La terminación forzada se limita a `camera`, `calculator`, `notepad`, `edge`, `chrome` y `firefox`, y nunca a `explorer.exe`, servicios ni al lanzador UWP. Una app UWP de instancia única que reutilice un proceso preexistente se observa, pero no se registra como propiedad ni se cierra.
- `runJarvis()` limpia toda ejecución etiquetada al finalizar; `executeDirectTool()` limpia solo en fallo o aborto para permitir varias llamadas con la misma sesión; los scripts limpian en `finally` y ante señales. El agente añade un respaldo por TTL (`JARVIS_SESSION_TTL_SECONDS`, 30–3600 s) y limpieza en `atexit`. Las aperturas pedidas por una persona sin etiqueta no se cierran.

## 4. Secreto y configuración

- `backend/.env` no se versiona; el diagnóstico solo informa presencia de variables, nunca valores.
- El token del agente se guarda en `desktop/.agent_token` y está excluido por `.gitignore`.
- Las credenciales de prueba usadas en la verificación pertenecen a un clúster PostgreSQL aislado en el puerto 55432; no se copiaron a producción ni se publicaron en el repositorio.
- CORS usa una lista cerrada de orígenes locales (`localhost`/`127.0.0.1` en `:5173`/`:3000`); solo se amplía de forma explícita con `CORS_ORIGINS`, sin comodines.
- Los scripts `01`–`06` registran PID y verifican la línea de comandos antes de detener procesos; no eliminan volúmenes, datos ni `.env`, no hacen `push`, `force`, `merge` ni `reset`. El registro es plano y `Diagnosticar` distingue los cuatro servicios propios.

## 5. Superficie expuesta y limitaciones reales

| Superficie | Exposición | Limitación |
|---|---|---|
| API JARVIS | JWT, `express.json({ limit: '10mb' })`, ventanas de 20 ejecuciones/minuto, 60 herramientas/minuto y 20 rutinas/minuto por usuario; una ejecución concurrente por usuario. | No hay cuota entre tenants ni facturación por uso. |
| Agente local | Loopback `127.0.0.1:8765`. | Windows; requiere token y validación de cabeceras. No se expone a Internet. |
| Ollama | Loopback `127.0.0.1:11434`. | Sin GPU en el entorno verificado; latencia alta y una generación puede quedar atascada si el cliente aborta. Se reinicia el servicio local para recuperarla. |
| Gemini | Verificado, nube. | Clave local introducida con `configurar_gemini.ps1` (nunca impresa ni versionada) y consentimiento explícito por consulta; sin consentimiento el backend exige confirmación. |
| Voz | Web Speech API del navegador. | Requiere micrófono y permiso; depende del navegador y puede usar servicios externos. No certificada en todos los navegadores. |

## 6. Verificación de seguridad

- Suite aislada: 9 suites / 157 pruebas Jest con `JWT_SECRET` común y PostgreSQL aislado, incluidas regresiones de etiqueta de sesión y manifiesto sin `session`.
- Integración real: 64/64 comprobaciones, incluidos rechazos 401, 400 (sesión inválida o anidada en `args`), 503 (Gemini sin consentimiento/clave), 409 (confirmación ajena) y 423 (parada de emergencia).
- Agente local: 36/36 comprobaciones reales, incluidos traversal rechazado, health sin token 401 / con token 200 y cierre verificado por HWND + PID + ruta + FILETIME (A41).
- UI/E2E real: 51/51 comprobaciones en Edge con perfil temporal, etiqueta `jt_…` inyectada en XHR y `fetch`, temas y viewports verificados, cámara con confirmación, cierre de páginas/contextos/navegador en `finally`.
- Browser Use: URLs internas y loopback bloqueadas.
- Recuperación real: 5/5 comprobaciones de API, login por formulario, aterrizaje `ADMIN → /dashboard`, JARVIS y telemetría; 24/24 comprobaciones de los cinco roles (login, `/api/auth/me`, aterrizaje y rechazo de `/dashboard` para no administradores). Credenciales solo en la BD aislada, sin cambios en producción ni debilitamiento de bcrypt/RBAC.
- Limpieza final del entorno de pruebas: 0 ventanas de navegador de prueba, 0 perfiles temporales `jarvis-recuperacion-*`, 0 scripts temporales de base de datos y servicios propios en escucha (backend `5000`, frontend `5173`, agente `8765`, Ollama `11434`, PostgreSQL aislado `55432`). Las ventanas de ChatGPT, ATENA/Brave, OpenCode, el teclado en pantalla y los documentos personales no se cerraron.

No se ha realizado una auditoría externa de penetración; estos resultados son verificaciones internas reproducibles, no una certificación.
