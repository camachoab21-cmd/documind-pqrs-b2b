# JARVIS — control local real y estado de entrega

Este documento registra verificaciones **reales** contra los servicios en ejecución, no simulaciones.
El acceso público (Tailscale Funnel) está cerrado; la presentación es local.

## Servicios verificados

- Backend `:5000` con `/api/health` OK y agente local disponible (`Agente local conectado.`).
- Agente Windows `:8765` en loopback, token local, con herramientas `ui.calculate`, `ui.read`, `ui.invoke`, `ui.set_text`, `app.open`, `app.close`, `app.list`, `camera.capture` y otras.
- Widget flotante nativo (tkinter) con `-topmost=True`, proceso independiente del navegador y de la página `/jarvis`.
- PostgreSQL aislado `:55432` activo; `:5432` intacto. Gemini/Ollama y el widget web se conservan.

## Pruebas reales ejecutadas

| Prueba | Resultado observado |
|---|---|
| `multiplica en la calculadora 2*3` | Plan `desktop.app.open` + `desktop.ui.calculate`. El agente pulsó `clearButton`, `num2Button`, `multiplyButton`, `num3Button`, `equalButton` y leyó `6` en `CalculatorResults`. Verificado: `verificado=true`. |
| `escribe en word JARVIS prueba real` | Confirmación aprobada; Word abierto, se creó/enfocó un documento y `ui.read` devolvió el texto exacto dentro de `Documento1 - Word`. |
| `abre yutu` | Confirmación aprobada; navegador aislado **headless** navegó a `https://www.youtube.com/`, título «YouTube», con fuente registrada. No deja pestaña visible ni perfil temporal: se cierra al terminar. |
| `busca información sobre inteligencia artificial` | Confirmación aprobada; `web.search` devolvió 5 resultados con URLs reales. |
| `¿Quién es Alvino?` | `identity.guard`: responde que no hay información autorizada y se niega a inventar. |
| `¿Quién soy?` | `profile.identity`: solo nombre, correo y rol del JWT autenticado. |
| `Hola` | `conversation.brief`: respuesta natural breve, sin inferencia. |
| `cierra lo que acabas de abrir` | `desktop.app.close_last`: cerró únicamente la última ventana abierta por JARVIS (Word), sin afectar ventanas del usuario. |
| Limpieza de ventanas acumuladas | Se cerraron 5 calculadoras y 1 Word creados por pruebas anteriores, por PID verificado. El Explorador del usuario (12 ventanas) quedó intacto. |
| `multiplica en la calculadora 4*5` (tras el cambio) | Terminó con resultado verificado `20` y `app.list` mostró `0` calculadoras y `0` Word. Solo quedaron las 12 ventanas del Explorador del usuario. |
| `multiplica en la calculadora 7*8 y déjalo abierto` | Excepción respetada: dejó 1 calculadora abierta con el resultado verificado `56`; esa ventana de prueba se cerró manualmente al finalizar la comprobación. |

## Cierre automático

Cada ejecución de `runJarvis` usa una sesión etiquetada (`jt_…`) y, al terminar,
llama a `session.cleanup` en el agente. Ese cierre solo afecta a ventanas creadas
durante la sesión, identificadas por PID y handle; nunca cierra ventanas del
usuario ni perfiles de navegador ajenos. La navegación a sitios públicos usa un
navegador aislado sin interfaz visible que se cierra en `finally`, por lo que no
acumula pestañas. Si el texto incluye «déjalo abierto», «no lo cierres» o equivalente,
se omite la limpieza automática y la ventana permanece disponible.

## Voz y widget

- El widget expone micrófono, activación por palabra `JARVIS`, silenciar, detener, minimizar, entrada de texto, confirmar/rechazar y salir.
- La escucha se inicia solo tras una acción explícita y se anuncia con el indicador «ESCUCHANDO» y el orbe en rojo.
- SAPI de Windows: `SpVoice` respondió `Speak` correctamente y el contexto `SpSharedRecognizer` con gramática de dictado y eventos `OnRecognition` se inicializó sin error.
- **Pendiente del usuario:** hablar al micrófono físico para certificar el reconocimiento de voz de extremo a extremo. No se presenta como verificado sin esa prueba.

## Seguridad conservada

- Confirmaciones de un solo uso para escritura, navegación, búsqueda externa y cierre.
- Catálogo cerrado de aplicaciones, listas de directorios permitidos y sesiones etiquetadas para limpieza.
- Sin control local por enlace público: `PUBLIC_SHARE_MODE=false` solo en la sesión local; Funnel apagado.
- Sin secretos versionados. El widget guarda el JWT cifrado con DPAPI en `%LOCALAPPDATA%\DocumindJarvis\user_token`.
