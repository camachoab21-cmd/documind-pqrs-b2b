# Estado de desarrollo: DocuMind + JARVIS

Fecha de auditoría inicial: 2026-11-28. Base: `6d415d92a408e944cc75bfb0521e5fca3af2ed26`.

## Comprobado

- La copia original estaba en `fix/estabilizacion-final-documind` sin cambios Git registrados ni archivos no ignorados sin seguimiento. Los archivos ignorados no fueron inventariados ni modificados.
- Los cinco commits más recientes consultados de ambos repositorios coinciden; la rama listada en GitHub para ambos es `main`. No se realizó ninguna sincronización ni escritura en GitHub.
- Antes de la corrección, 137 pruebas del backend pasaron sin acceso a PostgreSQL ni claves externas. Esto incluía expectativas de autenticación inseguras.
- Se reprodujeron dos vías de autenticación indebida: contraseña alternativa distinta al hash y acceso de demostración ante fallo de base de datos. La rama de desarrollo elimina ambas rutas y conserva la verificación bcrypt.
- Después de la corrección, 140 pruebas del backend pasaron con PostgreSQL deliberadamente inaccesible y sin claves de Gemini ni Pinecone. Son pruebas aisladas; no certifican servicios reales, interfaz ni despliegue.

## Pendiente

JARVIS y sus integraciones de voz, memoria, herramientas, navegación, automatizaciones, Ollama y control de Windows aún no están implementados ni verificados. También están pendientes la auditoría integral, revisión de dependencias, validación con PostgreSQL y proveedores reales, pruebas E2E y documentación completa. No activar la aplicación en producción basándose en este resultado parcial.

OpenCode, Ollama, Aider y Cline no se encontraron en el PATH de la sesión. No se verificó su disponibilidad fuera del PATH ni se instalaron.

## Reproducción de pruebas aisladas en Windows

En `backend`, instalar dependencias de `package-lock.json` con `npm ci --ignore-scripts`. En una consola `cmd`, definir un secreto de prueba `JWT_SECRET`, `NODE_ENV=test`, `DB_HOST=127.0.0.1`, `DB_PORT=1` y dejar vacías las claves externas. Ejecutar `npm test -- --runInBand --silent`. Esta configuración no prueba una conexión real a PostgreSQL. Las pruebas crean y limpian archivos de prueba en el directorio `uploads` del checkout: usarlas únicamente en una copia aislada sin datos del usuario.
