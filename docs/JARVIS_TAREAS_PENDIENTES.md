# Registro de trabajo pendiente — DocuMind + JARVIS

Estado: 2026-11-29. Rama `codex/documind-jarvis`. Registro vivo; se actualiza tras cada tarea verificada.

| ID | Tarea | Estado | Evidencia |
|---|---|---|---|
| T01 | Sincronizar cinco credenciales rápidas en BD aislada | HECHO | API 5/5 y navegador 24/24; commit `854dac8` |
| T02 | Mecanismo local seguro para `GEMINI_API_KEY` | HECHO | `scripts/configurar_gemini.ps1` (entrada oculta / `-DesdeEntorno`), sintaxis OK, prueba con clave dummy sin imprimirla, valor restaurado a vacío |
| T03 | Verificar inferencia real Gemini | BLOQUEADO: requiere clave introducida localmente por el usuario | Sin clave en repositorio ni OpenCode; no se extraerá |
| T04 | Verificar inferencia real Ollama | HECHO | `provider=ollama`, `model=qwen3:4b` |
| T05 | Voz: dictado, palabra JARVIS, respuestas habladas e indicadores | HECHO (implementación y API del navegador) | Build OK; navegador 5/5: reconocimiento, síntesis, voces `es-ES` locales, controles habilitados, `speak()` real; E2E `autoSpeak` invoca `speechSynthesis.speak` tras una respuesta. Falta solo prueba física de micrófono del usuario |
| T06 | Cámara con autorización explícita, indicador y detención | HECHO | `frontend/verificar_camara.mjs` 7/7: captura JPEG real 1920×1080, indicador cerrado, confirmación no reutilizable (409), sin grabación; OpenCV 4.14 instalado en venv; imagen de prueba eliminada |
| T07 | Tareas complejas / multi-paso desde lenguaje natural | HECHO | `frontend/verificar_rutinas.mjs` 8/8: crear, rechazo sin confirmar (409), ejecutar, historial, borrar y limpieza |
| T08 | Navegación, búsqueda y automatización autorizada | HECHO | E2E visual 49/49 (confirmación/cancelación/parada) |
| T09 | Integración JARVIS con DocuMind (RAG, PQRS, repositorios) | HECHO | 17 herramientas reales y E2E 49/49; selección por lenguaje natural verificada 4/4 (capacidades, PQRS, documentos con cita, telemetría) |
| T10 | Diseño, temas y responsive | HECHO | DOM/CSS 49/49; sin inspección de píxeles (modelo sin visión) |
| T11 | Servicios persistentes y scripts | HECHO | Ciclo Detener→Iniciar verificado; 5 puertos activos |
| T12 | Limpieza de recursos de prueba | HECHO | 0 perfiles, 0 scripts temporales, 0 huérfanos |
| T13 | Push / merge / despliegue | BLOQUEADO: requiere autorización explícita | Sin publicar |

Bloqueos externos (solo requieren intervención puntual del usuario):
1. Gemini: ejecutar `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\configurar_gemini.ps1` y pegar la clave (no se muestra ni se versiona); luego reiniciar backend.
2. Micrófono físico: conceder permiso al navegador y dictar una frase. La API y los controles ya están verificados.
3. Cámara física: resuelta. Hay dispositivo en índice 0 y la captura real fue verificada; no se conservan imágenes de prueba.

Regla: tras completar cada tarea, verificar, corregir, commitear y actualizar esta tabla.
