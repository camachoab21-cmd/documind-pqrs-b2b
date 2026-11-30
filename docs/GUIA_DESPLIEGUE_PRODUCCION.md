# Guía de despliegue en producción — DocuMind + JARVIS

Fecha: 2026-11-29. Rama de trabajo: `codex/documind-jarvis`.
Destinatario: compañero responsable de actualizar la versión publicada.

> **Estado de verificación:** todo lo que se describe fue probado en local o con
> servicios aislados. **No se ha verificado el despliegue público**: no hay
> acceso autorizado al entorno publicado y no se hizo merge a `main`. Esta guía
> es el procedimiento para que el responsable realice esa actualización.

---

## 1. Arquitectura y límites de confianza

```
Navegador del usuario (HTTPS)
  ├── SPA React  ─── /api/* ──▶ Gateway (Nginx / Render) ──▶ Backend Node.js
  └── JARVIS web (conversación, RAG, PQRS, herramientas sin agente)

Computador del usuario (Windows)
  └── Agente local: escucha SOLO en 127.0.0.1:8765
        └── conexión SALIENTE HTTPS al gateway con token de dispositivo
              └── /api/jarvis/agent/device/queue  (Bearer device)
              └── /api/jarvis/agent/device/queue/:id/result
```

Reglas que no deben cambiar:

- El servicio local del agente **nunca** se expone a Internet: no abrir el puerto
  8765 en el firewall, no mapearlo en Docker ni publicarlo en el router.
- El token de dispositivo se entrega **una sola vez** y en la base solo se guarda
  su HMAC-SHA256. Si se pierde, se revoca el dispositivo y se vincula otro.
- Las órdenes remotas solo pueden usar una lista cerrada de herramientas de
  lectura/estimación (`system.status`, `app.list`, `app.open`, `app.focus`,
  `files.search`, `ui.inspect`). Cámara, escritura de archivos y `ui.set_text`
  siguen disponibles únicamente por el canal local autenticado.
- Confirmaciones de un solo uso, cancelación, parada de emergencia, RBAC y
  auditoría se mantienen intactos en todas las rutas nuevas.
- Un usuario sin agente Windows puede seguir usando la conversación, el RAG,
  las PQRS y la búsqueda web: la ausencia del agente devuelve 503 honesto, no
  una simulación.

---

## 2. Requisitos

### Servidor / nube

- Node.js 20 LTS o superior y npm (para construir el frontend).
- PostgreSQL 16 (gestionado o propio), con TLS y red privada.
- HTTPS con certificado válido en el dominio público.
- Nginx (topología de referencia: `docker-compose.prod.example.yml` y
  `docs/nginx.conf.example`) o un servicio equivalente que sirva `frontend/dist`
  y redirija `/api` al backend.
- Gemini API key (recomendado en la nube) y, opcionalmente, Ollama si el backend
  corre en el mismo host o en un servicio interno del mismo Docker compose.
- Docker 24+ / Compose v2 si se usa la topología de contenedores.

### Computador de cada usuario

- Windows 10/11, PowerShell 5.1+, Python 3.11+ (el instalador crea un venv).
- Sesión autenticada en DocuMind con permiso para usar JARVIS.
- No se requieren privilegios de administrador salvo que se active la tarea
  programada `-InstallTask` (opcional).

---

## 3. Variables de entorno

Plantillas sin secretos reales:

- `backend/.env.example` → `backend/.env`
- `.env.production.example` → entorno del servidor
- `frontend/.env.example` → `frontend/.env` (solo si frontend y backend están en dominios distintos)

### Backend (obligatorias en producción)

| Variable | Uso | Nota |
|---|---|---|
| `NODE_ENV=production` | Activa validación estricta de secretos | Nunca usar claves de desarrollo aquí |
| `PORT=5000` | Puerto interno del API | Nginx es el único publicado |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL` | PostgreSQL | Admite `*_FILE` para Docker Secrets |
| `JWT_SECRET` / `JWT_SECRET_FILE` | Firma JWT y HMAC del agente si no hay secreto dedicado | Aleatorio, largo, distinto en cada entorno |
| `AGENT_LINK_SECRET` / `AGENT_LINK_SECRET_FILE` | HMAC de códigos de emparejamiento y tokens de dispositivo | Recomendado; mínimo 16 caracteres |
| `CORS_ORIGINS` | Lista cerrada de orígenes del frontend | Sin comodines; incluir el dominio HTTPS exacto |
| `FRONTEND_URL` | Enlaces generados por automatizaciones | Dominio público del SPA |
| `TRUST_PROXY=true` | `req.protocol` debe ser `https` detrás de Nginx/Render | Solo si el proxy es de confianza |
| `GEMINI_API_KEY` / `GEMINI_API_KEY_FILE` | Proveedor de inferencia en la nube | Sin clave, JARVIS informa indisponibilidad; no inventa respuestas |

### Backend (opcionales)

| Variable | Uso |
|---|---|
| `JARVIS_OLLAMA_URL` | Base de Ollama; por defecto `http://127.0.0.1:11434`. En Docker: `http://ollama:11434`. |
| `JARVIS_OLLAMA_MODEL` | Modelo preferido; verificado `qwen3:4b`. |
| `JARVIS_SCHEDULER_ENABLED=true` | Habilita rutinas programadas. |
| `JARVIS_DESKTOP_URL`, `JARVIS_DESKTOP_TOKEN` | **Solo modo local de desarrollo**. No definir en producción. |
| `PINECONE_API_KEY`, `PINECONE_INDEX` | Base vectorial; si falta, hay respaldo heurístico documentado. |
| SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`) | Notificaciones PQRS. |

### Frontend

- Desarrollo: no hace falta configurar nada; `vite.config.js` redirige `/api` a
  `http://localhost:5000`.
- Producción con mismo dominio: dejar `VITE_API_BASE_URL` sin definir; el
  cliente usa `/api` relativo.
- Producción con dominios separados: definir
  `VITE_API_BASE_URL=https://api.tu-dominio.example/api` **y** añadir el dominio
  del frontend a `CORS_ORIGINS`. El cliente axios ya respeta esta variable.

---

## 4. Gemini

1. Obtener una clave de Google AI Studio y guardarla solo en el servidor:
   - Variable `GEMINI_API_KEY`, o
   - Docker Secret montado en `/run/secrets/gemini_api_key` y variable
     `GEMINI_API_KEY_FILE=/run/secrets/gemini_api_key`.
2. Reiniciar el backend y comprobar:

   ```bash
   curl -sS "$API_URL/api/jarvis/status" -H "Authorization: Bearer $JWT" | jq '.providers.gemini'
   ```

   Esperado: `configured: true`.

3. Modelo verificado en este trabajo: `gemini-3.1-flash-lite`. Las acciones que
   salen a Internet requieren `cloudConsent: true` explícito del usuario.
4. Si no hay clave, `/api/jarvis/status` debe mostrar `configured: false` y las
   rutas de inferencia responder 503 sin fingir una respuesta.

**No pegar la clave en `docs/`, issues, correos, capturas ni logs.** El
repositorio contiene solo marcadores de posición.

---

## 5. Ollama (opcional)

Solo tiene sentido si el backend comparte host o red privada con Ollama:

```bash
ollama pull qwen3:4b
export JARVIS_OLLAMA_URL=http://127.0.0.1:11434   # o http://ollama:11434 en Docker
export JARVIS_OLLAMA_MODEL=qwen3:4b
```

Comprobación:

```bash
curl -sS "$API_URL/api/jarvis/status" -H "Authorization: Bearer $JWT" | jq '.providers.ollama'
```

En Render u otros PaaS sin Ollama, dejar estas variables sin definir: JARVIS
utilizará Gemini. Nunca instalar el agente Windows en el servidor: pertenece al
computador de cada usuario.

---

## 6. PostgreSQL y migraciones

El esquema JARVIS original se crea automáticamente al primer uso
(`backend/jarvis/store.js`). La vinculación del agente tiene además una migración
explícita e idempotente:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/migrations/001_jarvis_agent_link.sql
```

Crea:

- `jarvis_agent_pairing`: códigos de 8 caracteres, 10 minutos, un solo uso.
- `jarvis_agent_devices`: dispositivos por usuario, HMAC del token, última
  conexión, estado `active`/`revoked`.
- `jarvis_agent_commands`: cola con estados `queued`, `delivered`, `completed`,
  `failed` y resultado JSON.

Verificación:

```bash
psql "$DATABASE_URL" -c "SELECT tablename FROM pg_tables WHERE tablename LIKE 'jarvis_agent_%' ORDER BY tablename;"
```

La migración **no elimina ni reescribe** datos existentes y puede repetirse.

---

## 7. Actualización del frontend y del backend

```bash
git fetch origin
git checkout codex/documind-jarvis
git pull --ff-only origin codex/documind-jarvis

cd backend && npm ci && npm test && cd ..
cd frontend && npm ci && npm run build && cd ..
```

Publicar el contenido de `frontend/dist` y reiniciar solo el backend. La rama
`main` no debe recibir merge sin autorización; el responsable decidirá cuándo
integrar el PR preparado en `docs/JARVIS_PR.md`.

Comprobación de secretos antes de publicar: ningún `.env`, `.agent_token`,
`config.json` del agente ni clave real debe entrar en el repositorio ni en la
imagen Docker.

---

## 8. Instalación del agente Windows por cada usuario

1. En JARVIS → pestaña **Mi PC**, pulsar **Descargar instalador**. El archivo
   `install-jarvis-agent.ps1` se genera con la URL pública de la API incrustada.
2. Pulsar **Generar código** (válido 10 minutos, un solo uso).
3. En el computador del usuario, en PowerShell:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-jarvis-agent.ps1
   ```

   El instalador solicita el token de dispositivo de forma oculta. Ese token se
   muestra una sola vez en la web; solo se guarda su HMAC en el servidor.
4. Volver a JARVIS → **Mi PC** → **Vincular mi computador** con el código.
   Alternativamente, el instalador acepta `-Token "<token>"`.
5. Para iniciar sesión automáticamente: añadir `-InstallTask`. El acceso directo
   «JARVIS Desktop» inicia el agente y el widget flotante nativo.
6. Actualización: ejecutar el mismo instalador con `-Update`.
7. Retiro: revocar primero el dispositivo en la web y ejecutar
   `desktop/uninstall_agent.ps1`.

> El instalador descarga los archivos desde la rama publicada indicada en
> `$RepoRaw`. Después del merge autorizado a `main`, cambiar ese valor a la rama
> estable o a un tag versionado. Mientras tanto, usar la rama
> `codex/documind-jarvis` indicada en el script.

---

## 9. Verificación funcional tras el despliegue

Sustituir `$API_URL`, `$JWT` y `$DEVICE_TOKEN` por valores del entorno (no por
secretos escritos en este documento).

```bash
# Salud y proveedores
curl -sS "$API_URL/api/health"
curl -sS "$API_URL/api/jarvis/status" -H "Authorization: Bearer $JWT"

# Emparejamiento (usuario autenticado)
curl -sS -X POST "$API_URL/api/jarvis/agent/pairing" -H "Authorization: Bearer $JWT"
curl -sS -X POST "$API_URL/api/jarvis/agent/pair" -H "Authorization: Bearer $JWT" \
  -H 'Content-Type: application/json' -d '{"code":"XXXXXXXX","name":"PC de prueba"}'
curl -sS "$API_URL/api/jarvis/agent/devices" -H "Authorization: Bearer $JWT"

# Cola saliente (token de dispositivo)
curl -sS "$API_URL/api/jarvis/agent/device/queue" -H "Authorization: Bearer $DEVICE_TOKEN"

# Encolar una orden real y comprobar su resultado
curl -sS -X POST "$API_URL/api/jarvis/agent/command" -H "Authorization: Bearer $JWT" \
  -H 'Content-Type: application/json' -d '{"tool":"system.status","args":{}}'

# Revocación: el token debe dejar de funcionar (401)
curl -sS -X DELETE "$API_URL/api/jarvis/agent/devices/$DEVICE_ID" -H "Authorization: Bearer $JWT"
```

Comprobaciones de interfaz:

- Widget flotante visible en rutas distintas de `/jarvis` y atajo `Ctrl+Shift+J`.
- Pestaña «Mi PC» con descarga, código, vinculación, estado y revocación.
- Núcleo HUD con telemetría real; sin agente, el estado debe decir «Sin agente en
  línea» y la conversación debe seguir respondiendo.
- Tres temas (`daylight`, `slate`, `obsidian`) y sin desbordamiento horizontal en
  móvil.

---

## 10. Resolución de problemas

| Síntoma | Causa probable | Acción |
|---|---|---|
| `401` en el widget global | JWT vencido o `VITE_API_BASE_URL` apunta a otro origen | Cerrar sesión y entrar; revisar CORS y la URL pública |
| `CORS` en consola | Falta el dominio del frontend en `CORS_ORIGINS` | Añadir el origen exacto HTTPS y reiniciar backend |
| `Mixed content` al usar el agente | La página HTTPS intentó llamar `http://127.0.0.1:8765` | Usar el canal saliente (`--cloud-url`); no habilitar acceso local desde HTTPS |
| `/api/jarvis/agent/device/queue` devuelve 401 | Token revocado o reemplazado | Generar un nuevo código y vincular otro dispositivo |
| El agente no aparece «en línea» | No ha sondeado en 2 minutos o está apagado | Abrir «JARVIS Desktop»; revisar conectividad saliente HTTPS |
| `503` al encolar | No hay dispositivo activo del usuario | Instalar/vincular agente; las funciones web siguen operativas |
| `409` al vincular | Código expirado o ya usado | Generar otro código |
| Gemini `configured=false` | Falta clave o variable `*_FILE` mal montada | Revisar secreto y reiniciar; no inventar respuestas |
| Ollama no disponible | Backend no ve `11434` o el modelo no existe | Ajustar `JARVIS_OLLAMA_URL`, hacer `ollama pull` o usar Gemini |
| Error de migración `relation usuarios does not exist` | Se aplicó la migración antes del esquema base | Ejecutar primero `database/documind_postgres_schema.sql` |
| Instalador no descarga archivos | `$RepoRaw` apunta a una rama ya eliminada | Actualizar la URL a la rama/tag publicado |

---

## 11. Recuperación ante fallos

1. **Sin pérdida de datos:** no ejecutar scripts de reinicialización de BD.
   PostgreSQL conserva los volúmenes (`pqrs_pgdata`). La migración es
   idempotente y no borra filas.
2. **Backend caído:** `docker compose -f docker-compose.prod.example.yml restart
   backend`; verificar `/api/health` y `/api/jarvis/status`.
3. **Frontend desactualizado:** reconstruir `npm ci && npm run build` y
   republish `frontend/dist`; invalidar caché del CDN si aplica.
4. **Agente comprometido:** revocar el dispositivo en «Mi PC», borrar
   `config.json` local con `uninstall_agent.ps1`, generar nuevo código y
   reinstalar. El token anterior deja de autenticar de inmediato.
5. **Secretos expuestos:** rotar `JWT_SECRET`, `AGENT_LINK_SECRET` y la clave
   afectada; reiniciar backend; revocar dispositivos y forzar nuevo login.
   Documentar el incidente sin publicar los valores.
6. **Reversión de la actualización:** conservar la versión anterior del
   frontend y de la imagen del backend; las tablas nuevas son aditivas y no
   impiden que la versión anterior siga funcionando.

---

## 12. Alcance de lo verificado

| Elemento | Estado real |
|---|---|
| Compilación frontend y pruebas backend | Verificado en local/aislado |
| Migración y endpoints del agente | Verificados contra PostgreSQL aislado y JWT/token reales (ver `docs/JARVIS_PRUEBAS.md`) |
| Widget global y pestaña «Mi PC» | Verificados con navegador real y datos ficticios |
| Agente Windows y widget nativo | Verificados en el computador de desarrollo |
| Despliegue público | **No verificado**: requiere ejecutar esta guía en el entorno del compañero |
| Merge a `main` | **No realizado**: pendiente de autorización |
