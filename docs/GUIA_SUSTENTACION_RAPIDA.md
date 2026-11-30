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

1. «¿Qué puedes hacer?» → describe 18 herramientas reales.
2. «Abre la calculadora» / «Abre el Bloc de notas» → aplicación autorizada; se cierra sola.
3. «Abre la cámara» → abre la app sin activar el sensor. «Toma una foto» → confirmación, indicador «JARVIS: CÁMARA EN USO», botón Detener y archivo en `%TEMP%\documind-jarvis\camera`.
4. «RAM y CPU del PC» → telemetría real del agente `8765`.
5. «Busca en Internet …» → confirmación visible; rechazar para probar cancelación.
6. «Explícame DocuMind» → respuesta real de Ollama `qwen3:4b` (local, sin nube); con proveedor Gemini y consentimiento explícito, respuesta de `gemini-3.1-flash-lite`.
7. Parada de emergencia desde el panel; luego restablecer.

## 4. Evidencias rápidas

- `node frontend/verificar_cinco_roles.mjs` con `JARVIS_DEMO_USERS_JSON` → 24/24.
- `node frontend/verificar_recuperacion_ui.mjs` con `JARVIS_DEMO_PASSWORD` → 5/5.
- `node frontend/probar_jarvis_visual.mjs` → 51/51, capturas en `%TEMP%\opencode\jarvis-ui`.
- `node frontend/verificar_camara.mjs` → 7/7 con foto real; `node frontend/verificar_rutinas.mjs` → 8/8.
- Backend: `cd backend && npm test -- --runInBand` → 157/157.

## 5. Límites reales

Gemini quedó configurado localmente con `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configurar_gemini.ps1` y verificado con inferencia real (`gemini-3.1-flash-lite`, consentimiento explícito). Voz: síntesis, voces y `autoSpeak` verificados; la dictación depende del micrófono físico y su permiso. Cámara: captura real verificada; las fotos de prueba se eliminan. Push autorizado y ejecutado en la rama `codex/documind-jarvis`; no hubo merge ni despliegue.
