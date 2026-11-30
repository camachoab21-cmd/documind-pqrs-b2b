# DocuMind & PQRS B2B Enterprise — Guía Ejecutiva de Operación y Sustentación

Plataforma empresarial unificada para **Gestión Documental Inteligente (RAG + Visión Multimodal)** y **Mesa de Ayuda PQRS B2B** con motor propio de automatización en Node.js/Express (Ruta A), respaldo n8n + PostgreSQL 16 y **Recorrido Guiado interactivo de 5 pasos** integrado directamente en la interfaz web.

---

## 1. Arquitectura y Módulos del Sistema

| Módulo / Ruta | Propósito Operativo |
|---|---|
| **Portal Ciudadano & Tracking** (`/radicar`, y portal autónomo `index.html`) | Radicación con generación de `request_id` idempotente, política SLA automática (2h/4h/24h/48h), comprobante con `tracking_token` UUIDv4, deep-linking (`#token=...&id=...`) y encuesta CSAT de 1 a 5 estrellas. |
| **Workspace Agentes PQRS** (`/pqrs`, y vista Agente en `index.html`) | Franja de 5 KPIs ejecutivos (`Total`, `Críticos`, `En Gestión`, `Cumplimiento SLA`, `Satisfacción CSAT`), filtros RBAC (`Todos`, `Mis Asignados`, `Mi Departamento`), gestión con concurrencia optimista (`version`), notas internas/públicas y exportación CSV neutralizada (`csvCell()`). |
| **Visión Multimodal** (`/vision`) | Digitalización de formularios físicos y evidencias con Gemini Vision + Plan B heurístico local (`score_confianza < 0.85` activa validación Human-in-the-Loop) y radicación directa en PQRS. |
| **Asistente RAG DocuMind** (`/chat`) | Consultas documentales con citas verificadas, comparación de contratos, circuito de falla rápido (`lastWorkingModel` + `AbortSignal.timeout(3000)` + warm-up `/api/documind/warmup`), y visión multimodal en chat. |
| **Ingesta & Dashboard TI** (`/ingesta`, `/dashboard`) | Carga de PDF/DOCX/TXT, indexación vectorial en Pinecone / búsqueda léxica en PostgreSQL y telemetría operativa del sistema. |
| **Automatización n8n / Express** (`/api/pqrs/*`, `/webhook/*`) | 5 flujos completos (`radicar-pqrs`, `consultar-pqrs`, `consultar-ticket`, `actualizar-ticket`, `calificar-ticket`) respaldados por 6 funciones PL/pgSQL y triggers duales en `database/init_db.sql`. |
| **JARVIS AI** (`/jarvis`, `/api/jarvis/*`) | Asistente operativo con 18 herramientas validadas, memoria en PostgreSQL, inferencia real con Ollama local y Gemini nube (clave local, consentimiento explícito), confirmaciones de un solo uso, cancelación, parada de emergencia, rutinas, Browser Use y agente Windows en loopback. Incluye captura de una foto con cámara local, solo con confirmación e indicador visible. Ver [`docs/JARVIS_ARQUITECTURA.md`](docs/JARVIS_ARQUITECTURA.md). |

---

## 2. Arranque Rápido y Credenciales de Prueba

### Arranque del Entorno Unificado (Windows)
```bat
01_INSTALAR.bat
02_INICIAR_DOCUMIND_JARVIS.bat
```
Los scripts numerados delegan en `scripts\documind_servicios.ps1`: detectan servicios ya activos por puerto, no duplican instancias, inician solo lo que falta (incluido Ollama), verifican salud HTTP y registran únicamente los PID propios en `%TEMP%\documind-jarvis\pids.json`. Solo detienen procesos registrados y verificados; no eliminan bases de datos ni `.env`. Para diagnóstico, pruebas, parada segura y actualización: `04_DIAGNOSTICO.bat`, `03_EJECUTAR_PRUEBAS.bat`, `05_DETENER_SERVICIOS.bat`, `06_ACTUALIZAR.bat`. Los servicios permanecen activos al cerrar la terminal de OpenCode.

> **Entorno aislado verificado:** el backend usa `backend\.env` (local, ignoreado por Git) apuntando a PostgreSQL de demostración en `127.0.0.1:55432` (`pqrs_db` / `pqrs_user`), con `JWT_SECRET` aleatorio. No se modificó ni reinició la base en `:5432`. Para replicar, copiar `.env.example` a `.env` y ajustar `DB_PORT`, secretos y `CORS_ORIGINS`; nunca publicar valores reales.

Servicios expuestos:
- **Aplicación Principal (React + Vite):** `http://127.0.0.1:5173` (temas Daylight, Slate y Obsidian; botón **Recorrido Guiado**).
- **JARVIS AI:** `http://127.0.0.1:5173/jarvis` (requiere iniciar sesión; agente local en `127.0.0.1:8765`).
- **Backend API REST (Express):** `http://127.0.0.1:5000/api/health`
- **Ollama local:** `http://127.0.0.1:11434` con modelo `qwen3:4b` ya descargado (sin descargas automáticas).
- **Portal Autónomo HTML:** `index.html` (compatible con `:5000` Express o simulador local `node tests/servidor_simulador.js` en `:5678`).
- **PostgreSQL:** `:55432` (demostración aislada) y `:5432` (instancia estándar, no usada por la recuperación). n8n `:5678` no está activo en local.

CORS del backend queda limitado a una lista cerrada (`localhost`/`127.0.0.1` en `:5173`/`:3000`), ampliable solo mediante `CORS_ORIGINS`; no se usan comodines.

### Credenciales de Evaluación

**Entorno aislado de recuperación (`:55432`). Las cinco credenciales rápidas del formulario de login están sincronizadas con la BD y verificadas una por una en navegador real (24/24 comprobaciones):**

| Rol / Perfil | Correo / Usuario | Contraseña de Prueba | Aterrizaje |
|---|---|---|---|
| **Administrador Global** (`ADMIN`) | `admin@documind.com` | `Admin2026*!` | `/dashboard` |
| **Supervisor Soporte** (`SUPERVISOR`) | `andrea.silva@techflow.co` | `SupervisorSoporte2026*` | `/pqrs` |
| **Agente Facturación** (`AGENTE`) | `carlos.restrepo@techflow.co` | `AgenteFacturacion2026*` | `/pqrs` |
| **Agente Calidad** (`AGENTE`) | `valeria.gomez@techflow.co` | `AgenteCalidad2026*` | `/pqrs` |
| **Auditoría Legal** (`LEGAL`) | `diana.legal@documind.com` | `Legal2026*!` | `/ingesta` |

Los cuatro roles no administradores reciben «Acceso Denegado» al intentar `/dashboard`; `JARVIS` es accesible para los cinco. Solo se actualizaron hashes bcrypt en la base aislada; la autenticación, el RBAC y la BD de `:5432` quedaron intactos.

Dos cuentas técnicas adicionales de la BD aislada (`wilson.admin@documind.com`, `jarvis.prueba@documind.test`, ambas `ADMIN`) no forman parte del selector rápido y no fueron certificadas en esta entrega.

Los scripts de verificación no contienen credenciales: `frontend\verificar_recuperacion_ui.mjs` exige `JARVIS_DEMO_PASSWORD` y `frontend\verificar_cinco_roles.mjs` exige `JARVIS_DEMO_USERS_JSON` desde el entorno.

---

## 3. Flujo de los 5 Pasos de Negocio (Sustentación en Vivo)

1. **Entrada de Información:** Radicación desde `/radicar` (o plantilla rápida en `index.html`) generando `request_id` UUIDv4 para garantizar idempotencia ante reintentos.
2. **Procesamiento y Cálculo de SLA:** Normalización de tipología/prioridad (`Crítica` 2h, `Alta`/`Reclamo` 4h, `Media` 24h, `Baja` 48h) e inserción en PostgreSQL vía `pqrs_radicar(jsonb)`.
3. **Toma de Decisión y Acción Automática:** Detección de urgencia (`es_urgente = true`), despacho de notificaciones SMTP y entrega del comprobante con `tracking_token` privado.
4. **Almacenamiento PostgreSQL y Workspace RBAC:** Gestión operativa desde `/pqrs` o Workspace con filtros por departamento/asignación, incremento optimista de `version` y registro en `pqrs_actividades`.
5. **Rastreo del Cliente, CSAT e Inteligencia Documental (RAG):** Consulta pública segura (`#token=...&id=...`), calificación CSAT de 1 a 5 estrellas reflejada en KPIs y consulta/resolución asistida en `/chat` con respuesta en `< 1.5s`.

> El detalle interactivo de estos 5 pasos puede proyectarse directamente desde el botón **"Recorrido Guiado"** ubicado en la barra superior de la aplicación.

---

## 4. Documentación Técnica de Referencia (`docs/`)

| Documento | Contenido |
|---|---|
| [`docs/DOCUMENTO_TECNICO_TERCER_CORTE.md`](docs/DOCUMENTO_TECNICO_TERCER_CORTE.md) | Arquitectura Ruta A, Visión Multimodal, contratos y métricas técnicas. |
| [`docs/REPORTE_EVALUACION_VISION_20.md`](docs/REPORTE_EVALUACION_VISION_20.md) | Benchmark sobre 20 fotografías reales con umbral Human-in-the-Loop (`0.85`). |
| [`docs/ESTADO_PRODUCCION_ORACLE.md`](docs/ESTADO_PRODUCCION_ORACLE.md) | Estado de despliegue productivo en Oracle Cloud Always Free. |
| [`docs/MATRIZ_ACEPTACION_DOCUMIND.md`](docs/MATRIZ_ACEPTACION_DOCUMIND.md) | Criterios de aceptación UAT y seguridad. |
| [`STATUS_AUDIT.md`](STATUS_AUDIT.md) y [`ESTADO_ORQUESTACION.md`](ESTADO_ORQUESTACION.md) | Auditoría 360°, cierre de bugs (`BUG-001`..`BUG-005`) y registro de verificación final. |
| [`docs/JARVIS_ARQUITECTURA.md`](docs/JARVIS_ARQUITECTURA.md) | Componentes, flujos, contratos y límites reales de JARVIS. |
| [`docs/JARVIS_HERRAMIENTAS.md`](docs/JARVIS_HERRAMIENTAS.md) | Catálogo de 18 herramientas, riesgos, confirmaciones y proveedores. |
| [`docs/JARVIS_TAREAS_PENDIENTES.md`](docs/JARVIS_TAREAS_PENDIENTES.md) | Registro vivo de tareas, evidencia y bloqueos externos. |
| [`docs/GUIA_SUSTENTACION_RAPIDA.md`](docs/GUIA_SUSTENTACION_RAPIDA.md) | Pasos exactos para iniciar y demostrar la aplicación. |
| [`docs/JARVIS_SEGURIDAD.md`](docs/JARVIS_SEGURIDAD.md) | Controles de auth/RBAC, SSRF, prompt injection, secretos y agente local. |
| [`docs/JARVIS_PRUEBAS.md`](docs/JARVIS_PRUEBAS.md) | Matriz A01–A40, evidencia aislada, integraciones reales y pendientes. |
| [`docs/JARVIS_ESTADO_DESARROLLO.md`](docs/JARVIS_ESTADO_DESARROLLO.md) | Estado actual, correcciones y limitaciones verificadas. |
