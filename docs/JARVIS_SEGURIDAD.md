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

- Registro cerrado de 17 herramientas con esquema de entrada, riesgo, plazo y bandera de confirmación.
- El enrutador determinista resuelve la instrucción sin inferencia en la mayoría de los casos. Cuando se usa el clasificador opcional, `validateModelSteps()` descarta identificadores, parámetros, apps y rutas no registrados antes de cualquier ejecución.
- Los argumentos se validan en `backend/jarvis/controller.js` antes de ejecutar. No existe endpoint que acepte código, comandos de shell ni rutas arbitrarias.
- Confirmaciones server-side ligadas a `userId`, herramienta y hash de argumentos; de un solo uso, con expiración de 5 minutos. No se pueden reutilizar ni transferir entre usuarios.
- El navegador usa un perfil aislado, sin sesiones personales; bloquea destinos internos/loopback mediante validación SSRF y no elude CAPTCHA ni autenticación.
- El agente local solo escucha en `127.0.0.1`, permite una lista cerrada de aplicaciones y directorios, rechaza traversal de rutas y verifica el contenido tras escribir texto. No expone ejecución de comandos arbitrarios ni acceso a Internet.
- Abrir la Cámara de Windows solo inicia la aplicación y se reporta como ventana abierta sin verificar sensor. Las peticiones de grabar, tomar fotografías, escuchar el micrófono o transmitir imágenes se desvían a `capabilities.describe` y se rechazan: no están implementadas ni autorizadas.

## 4. Secreto y configuración

- `backend/.env` no se versiona; el diagnóstico solo informa presencia de variables, nunca valores.
- El token del agente se guarda en `desktop/.agent_token` y está excluido por `.gitignore`.
- Las credenciales de prueba usadas en la verificación pertenecen a un clúster PostgreSQL aislado en el puerto 55432; no se copiaron a producción ni se publicaron en el repositorio.
- Los scripts `01`–`06` registran PID y verifican la línea de comandos antes de detener procesos; no eliminan volúmenes, datos ni `.env`, no hacen `push`, `force`, `merge` ni `reset`.

## 5. Superficie expuesta y limitaciones reales

| Superficie | Exposición | Limitación |
|---|---|---|
| API JARVIS | JWT, `express.json({ limit: '10mb' })`, ventanas de 20 ejecuciones/minuto, 60 herramientas/minuto y 20 rutinas/minuto por usuario; una ejecución concurrente por usuario. | No hay cuota entre tenants ni facturación por uso. |
| Agente local | Loopback `127.0.0.1:8765`. | Windows; requiere token y validación de cabeceras. No se expone a Internet. |
| Ollama | Loopback `127.0.0.1:11434`. | Sin GPU en el entorno verificado; latencia alta y una generación puede quedar atascada si el cliente aborta. Se reinicia el servicio local para recuperarla. |
| Gemini | Opcional, nube. | Requiere `GEMINI_API_KEY` y consentimiento explícito; sin clave no hay inferencia real. |
| Voz | Web Speech API del navegador. | Requiere micrófono y permiso; depende del navegador y puede usar servicios externos. No certificada en todos los navegadores. |

## 6.Verificación de seguridad

- Suite aislada: 9 suites / 155 pruebas con PostgreSQL inaccesible y sin claves externas, incluidas pruebas de autenticación que fallan cerrado.
- Integración real: 56/56 comprobaciones, incluidos rechazos 401, 400 y 503 (Gemini sin consentimiento/clave), 409 (confirmación ajena) y 423 (parada de emergencia).
- Agente local: 27/27 comprobaciones reales, incluido traversal rechazado y health sin token 401 / con token 200.
- Browser Use: URLs internas y loopback bloqueadas.

No se ha realizado una auditoría externa de penetración; estos resultados son verificaciones internas reproducibles, no una certificación.
