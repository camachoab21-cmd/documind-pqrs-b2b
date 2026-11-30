# Registro de trabajo pendiente — DocuMind + JARVIS

Estado: 2026-11-29. Rama `codex/documind-jarvis`. Registro vivo; se actualiza tras cada tarea verificada.

| ID | Tarea | Estado | Evidencia |
|---|---|---|---|
| T01 | Sincronizar cinco credenciales rápidas en BD aislada | HECHO | API 5/5 y navegador 24/24; commit `854dac8` |
| T02 | Mecanismo local seguro para `GEMINI_API_KEY` | HECHO | `scripts/configurar_gemini.ps1` (entrada oculta / `-DesdeEntorno`), sintaxis OK, probado con clave dummy sin imprimirla y luego con la clave real introducida por el usuario; valor nunca versionado |
| T03 | Verificar inferencia real Gemini | HECHO | Clave introducida localmente con `scripts/configurar_gemini.ps1` (nunca impresa ni versionada); backend reiniciado; `/api/jarvis/status` `gemini.configured=true`; respuesta real `provider=gemini`, `model=gemini-3.1-flash-lite` con `cloudConsent: true` |
| T04 | Verificar inferencia real Ollama | HECHO | `provider=ollama`, `model=qwen3:4b` |
| T05 | Voz: dictado, palabra JARVIS, respuestas habladas e indicadores | HECHO (implementación y API del navegador) | Build OK; navegador 5/5: reconocimiento, síntesis, voces `es-ES` locales, controles habilitados, `speak()` real; E2E `autoSpeak` invoca `speechSynthesis.speak` tras una respuesta. Falta solo prueba física de micrófono del usuario |
| T06 | Cámara con autorización explícita, indicador y detención | HECHO | `frontend/verificar_camara.mjs` 7/7: captura JPEG real 1920×1080, indicador cerrado, confirmación no reutilizable (409), sin grabación; OpenCV 4.14 instalado en venv; imagen de prueba eliminada |
| T07 | Tareas complejas / multi-paso desde lenguaje natural | HECHO | `frontend/verificar_rutinas.mjs` 8/8: crear, rechazo sin confirmar (409), ejecutar, historial, borrar y limpieza |
| T08 | Navegación, búsqueda y automatización autorizada | HECHO | E2E visual 51/51 (confirmación/cancelación/parada/cámara) |
| T09 | Integración JARVIS con DocuMind (RAG, PQRS, repositorios) | HECHO | 18 herramientas reales y E2E 51/51; selección por lenguaje natural verificada 4/4 (capacidades, PQRS, documentos con cita, telemetría) |
| T10 | Diseño, temas y responsive | HECHO | DOM/CSS 51/51 y análisis multimodal Gemini 10/10 de capturas propias (82–88 puntos); correcciones de barra en reposo, CPU truncado y contraste aplicadas y reanalizadas; `docs/JARVIS_ANALISIS_CAPTURAS.md` |
| T11 | Servicios persistentes y scripts | HECHO | Ciclo Detener→Iniciar verificado; 5 puertos activos |
| T12 | Limpieza de recursos de prueba | HECHO | 0 perfiles, 0 scripts temporales, 0 huérfanos |
| T13 | Push / merge / despliegue | HECHO parcial | Push autorizado y ejecutado en `origin/codex/documind-jarvis`; esta entrega se publica en esa misma rama. Merge a `main` y despliegue siguen sin autorizar |
| T14 | Agente Windows vinculado por usuario | HECHO | `backend/jarvis/agentLink.js`, rutas `/api/jarvis/agent/*`, widget/installer/desinstalador y UI «Mi PC»; verificación `18/18` con JWT y token reales en `backend/scripts/verificar_agente_link.mjs` |
| T15 | Migración y compatibilidad con la versión publicada | HECHO | `backend/migrations/001_jarvis_agent_link.sql` idempotente; `VITE_API_BASE_URL`, `CORS_ORIGINS`, `FRONTEND_URL`, `AGENT_LINK_SECRET` y `JARVIS_OLLAMA_URL` en plantillas, `render.yaml` y Docker; build y 157/157 pruebas tras los cambios |
| T16 | Guía de despliegue y PR preparado | HECHO parcial | `docs/GUIA_DESPLIEGUE_PRODUCCION.md` y `docs/JARVIS_PR.md` listos; PR **no abierto** porque `gh` no está autenticado; despliegue público no verificado |

Bloqueo externo restante (solo requiere intervención puntual del usuario o del responsable):
1. Micrófono físico: conceder permiso al navegador y dictar una frase. La API, los controles, las voces y `autoSpeak` ya están verificados.
2. PR: ejecutar `gh auth login` y crear el PR desde `docs/JARVIS_PR.md`; no se hizo merge a `main`.
3. Despliegue publicado: ejecutar `docs/GUIA_DESPLIEGUE_PRODUCCION.md` en el entorno del compañero; este entorno solo verificó local/aislado.
4. Docker daemon: no disponible aquí; las plantillas de Compose no se ejecutaron.

Resueltos: Gemini real verificado con clave local; Ollama local como alternativa; cámara real verificada con foto 1920×1080; 13 referencias y 10 capturas analizadas con Gemini; push autorizado y ejecutado en `origin/codex/documind-jarvis`; endpoints del agente vinculado verificados 18/18. No se hicieron merge a `main` ni despliegue público.

Regla: tras completar cada tarea, verificar, corregir, commitear y actualizar esta tabla.
