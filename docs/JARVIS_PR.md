# Pull request preparado (no abierto)

`gh` no está autenticado en este entorno, por lo que **no se abrió** el PR. El
responsable puede abrirlo con los comandos al final o desde la interfaz de GitHub
usando el título y el cuerpo siguientes. No se realizó merge a `main`.

## Título

```
feat(jarvis): interfaz operativa, vinculación segura del agente Windows y guía de despliegue
```

## Cuerpo

```markdown
## Qué incluye

- Rediseño de JARVIS: núcleo reactivo al nivel real de audio, modo foco, widget
  global dentro de DocuMind, voces latinoamericanas y tres temas accesibles.
- Análisis de 13 referencias visuales con Gemini, persistido como texto en
  `docs/JARVIS_ANALISIS_VISUAL.md` (sin imágenes de terceros versionadas).
- Vinculación segura del agente Windows por usuario:
  - código de 8 caracteres, 10 minutos y un solo uso;
  - token de dispositivo de 32 bytes mostrado una sola vez (solo HMAC en BD);
  - revocación inmediata y auditoría;
  - cola de comandos con lista cerrada de herramientas;
  - canal saliente HTTPS, sin exponer `127.0.0.1:8765` a Internet;
  - descarga del instalador, actualización y desinstalación reproducibles;
  - widget flotante nativo de Windows.
- Compatibilidad con la versión publicada:
  - `VITE_API_BASE_URL` respetado por el cliente axios;
  - `CORS_ORIGINS`, `FRONTEND_URL`, `AGENT_LINK_SECRET` y `JARVIS_OLLAMA_URL`
    documentados y añadidos a las plantillas;
  - migración PostgreSQL idempotente `backend/migrations/001_jarvis_agent_link.sql`;
  - topología Docker/Render actualizada sin secretos reales.
- `docs/GUIA_DESPLIEGUE_PRODUCCION.md` con requisitos, variables, Gemini,
  Ollama, PostgreSQL, migraciones, instalación del agente, verificación,
  errores comunes y recuperación.

## Seguridad

- No se cambiaron contraseñas ni se debilitaron JWT, RBAC, SSRF,
  confirmaciones, cancelación, parada de emergencia ni auditoría.
- El token del dispositivo se persiste solo como HMAC; la UI lo muestra una vez.
- Sin claves API, `.env`, tokens ni datos personales versionados.

## Verificación

- Backend: 157/157 pruebas con PostgreSQL aislado en `:55432`.
- Frontend: `npm run build` correcto.
- Interfaz: E2E visual 51/51; cinco roles 24/24; cámara 7/7; rutinas 8/8.
- Endpoints del agente: verificados con JWT y token de dispositivo reales
  contra el entorno aislado (ver `docs/JARVIS_PRUEBAS.md`).

## Límites

- **No se verificó el despliegue público** ni se hizo merge a `main`; se
  requiere autorización y acceso del responsable.
- Micrófono físico pendiente de autorización del usuario; la API de voz,
  síntesis y `autoSpeak` sí están verificadas.
```

## Comandos para abrirlo

```bash
git fetch origin
git checkout codex/documind-jarvis
gh auth login            # una sola vez, si aún no hay sesión
gh pr create \
  --base main \
  --head codex/documind-jarvis \
  --title "feat(jarvis): interfaz operativa, vinculación segura del agente Windows y guía de despliegue" \
  --body-file docs/JARVIS_PR.md
```

Si se usa el cuerpo del archivo directamente, eliminar del archivo el encabezado
«Pull request preparado» o pasar el bloque `body` con `--body`. Verificar antes:

```bash
git rev-parse HEAD
git rev-parse origin/codex/documind-jarvis
git status --short
```
