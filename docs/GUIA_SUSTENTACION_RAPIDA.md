# Guía rápida de sustentación — DocuMind + JARVIS

## 1. Levantar la aplicación

```bat
cd C:\Users\camac\.codex\worktrees\documind-jarvis\Documind-PQRS-B2B
02_INICIAR_DOCUMIND_JARVIS.bat
04_DIAGNOSTICO.bat
```

URL: `http://127.0.0.1:5173/jarvis` · Salud: `http://127.0.0.1:5000/api/health`

Puertos: frontend `5173`, backend `5000`, agente `8765`, Ollama `11434`, PostgreSQL aislado `55432`. El script no duplica servicios y solo detiene los suyos con `05_DETENER_SERVICIOS.bat`.

## 2. Ingresar (credenciales rápidas del formulario)

| Rol | Correo | Contraseña | Aterrizaje |
|---|---|---|---|
| Admin Global | `admin@documind.com` | `Admin2026*!` | `/dashboard` |
| Supervisor | `andrea.silva@techflow.co` | `SupervisorSoporte2026*` | `/pqrs` |
| Agente Facturación | `carlos.restrepo@techflow.co` | `AgenteFacturacion2026*` | `/pqrs` |
| Agente Calidad | `valeria.gomez@techflow.co` | `AgenteCalidad2026*` | `/pqrs` |
| Legal | `diana.legal@documind.com` | `Legal2026*!` | `/ingesta` |

## 3. Recorrido JARVIS (texto real)

1. «¿Qué puedes hacer?» → describe 17 herramientas reales.
2. «Abre la calculadora» / «Abre el Bloc de notas» → aplicación autorizada; se cierra sola.
3. «RAM y CPU del PC» → telemetría real del agente `8765`.
4. «Busca en Internet …» → confirmación visible; rechazar para probar cancelación.
5. «Explícame DocuMind» → respuesta de Ollama `qwen3:4b` (local, sin nube).
6. Parada de emergencia desde el panel; luego restablecer.

## 4. Evidencias rápidas

- `node frontend/verificar_cinco_roles.mjs` con `JARVIS_DEMO_USERS_JSON` → 24/24.
- `node frontend/verificar_recuperacion_ui.mjs` con `JARVIS_DEMO_PASSWORD` → 5/5.
- `node frontend/probar_jarvis_visual.mjs` → 49/49, capturas en `%TEMP%\opencode\jarvis-ui`.
- Backend: `cd backend && npm test -- --runInBand` → 157/157.

## 5. Límites reales

Gemini requiere `GEMINI_API_KEY` local y consentimiento; voz/micrófono dependen de permiso del navegador y no están certificados físicamente; cámara solo abre la app, sin sensor. No se han hecho push, merge ni despliegue.
