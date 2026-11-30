# JARVIS — Análisis visual de referencias y criterios de diseño

Estado: 2026-11-29. Rama `codex/documind-jarvis`. Documento persistente: conserva las conclusiones del análisis multimodal aunque se compacte el contexto de trabajo.

## 1. Metodología

- **Corpus**: 13 imágenes públicas en `docs/referencias-jarvis/` (PNG, JPG y WEBP). No se analizaron documentos privados ni capturas con datos personales.
- **Herramienta**: Gemini `gemini-3.1-flash-lite` vía `@google/genai`, usando la clave local configurada en `backend/.env` (nunca impresa ni versionada). El modelo principal (Big Pickle) no interpreta píxeles: actuó como coordinador y Gemini como especialista visual.
- **Procedimiento**: una solicitud por imagen con el archivo en `inlineData` y un prompt estructurado que pedía **JSON válido** con 16 campos: distribución, colores/contrastes, tipografía, jerarquía, animaciones, núcleo central, widget flotante, ondas de voz, paneles de conversación, paneles de monitorización, controles de permisos, efectos visuales, experiencia de usuario, ideas originales y riesgos. Se prohibió inventar funciones no visibles.
- **Resultado**: 13/13 imágenes analizadas, 0 fallos, 16 campos por imagen. Los resultados crudos se generaron en un archivo temporal (`%TEMP%\opencode\analisis_referencias_raw.json`) y **no se versionan**. Las conclusiones persistentes están en este documento.
- **Límite epistémico**: las imágenes son estáticas. Toda animación descrita es una inferencia de Gemini a partir de indicios visuales (anillos, glow, barras, estados), no una medición de movimiento. No se publicaron imágenes de terceros en GitHub: solo se conserva este texto.

### Inventario

| # | Archivo | Tema dominante |
|---|---|---|
| 1 | `01-nucleo-jarvis.png` | Núcleo cian, tres columnas, métricas + chat |
| 2 | `02-interfaz-voz.png` | Voz con cian/magenta, espectro y métricas |
| 3 | `03-panel-operaciones.jpg` | Cerebro HUD, tareas en progreso, CRM |
| 4 | `04-nucleo-holografico.png` | HUD orbital, rejilla, terminal y transcripción |
| 5 | `05-widget-flotante.png` | Orbe compacto + panel flotante de control |
| 6 | `06-centro-operaciones.webp` | Centro modular, chat central, módulos de IA |
| 7 | `07-esfera-voz.jpg` | Esfera de cristal con rayos y ondas |
| 8 | `08-integracion-empresarial.png` | Agentes en sidebar, núcleo HUD, chat inferior |
| 9 | `10-centro-permisos.png` | Permisos con estados semánticos |
| 10 | `12-control-dispositivos.webp` | Grid de control, toggles y registro de comandos |
| 11 | `13-personalizacion.webp` | Preferencias, estilos, atajos y micrófono |
| 12 | `14-ondas-audio.png` | Espectrograma en rombo, actividad reciente |
| 13 | `15-conversacion-voz.webp` | Micrófono central y chat lateral minimalista |

## 2. Hallazgos por imagen

### 1. `01-nucleo-jarvis.png`
- **Distribución**: tres columnas — métricas/configuración a la izquierda, núcleo central, historial y agenda a la derecha; entrada de texto fija abajo.
- **Color/tipografía**: negro profundo, cian neón, naranja para CPU, verde para conexión; sans-serif geométrica con pesos variables y datos en monospace.
- **Jerarquía y efectos**: el núcleo manda por brillo y posición; círculos concéntricos con glow, tarjetas con glassmorphism oscuro y sombras suaves.
- **Panels**: izquierda con barras CPU/RAM/almacenamiento y motor de IA; derecha con burbujas en tarjetas y acciones de historial.
- **UX**: alta densidad bien contenida, pero riesgo de fatiga por neón y confusión entre alerta naranja y error.
- **Ideas superadoras**: glow reactivo al estado de la voz; ondas en tiempo real dentro del núcleo; modo minimalista que oculte métricas.
- **Riesgos**: saturación luminosa; jerarquía de color ambigua en alertas.

### 2. `02-interfaz-voz.png`
- **Distribución**: navegación izquierda, interacción de voz central, historial y métricas a la derecha.
- **Color/tipografía**: carbón con degradados cian-magenta; sans-serif geométrica, títulos bold y cuerpo regular.
- **Núcleo y ondas**: círculo con icono de micrófono y borde cian-magenta, rodeado por barras verticales de altura variable.
- **Panels**: conversaciones recientes con metadatos de tiempo; métricas con mini-gráficas de tendencia.
- **UX**: flujo intuitivo: separa la acción principal (voz) de la información secundaria.
- **Ideas**: modo foco al empezar a hablar; transcripción en vivo bajo las ondas; indicador de latencia.
- **Riesgos**: fatiga por neón; las métricas pueden competir con la interacción.

### 3. `03-panel-operaciones.jpg`
- **Distribución**: navegación izquierda, núcleo y progreso de tareas al centro, CRM y logs a la derecha; tarjetas de métricas abajo.
- **Color/tipografía**: negro profundo con azul y violeta neón; sans-serif moderna con negritas para métricas.
- **Núcleo**: cerebro 3D azul sobre base circular, con nodos que conectan con los paneles de tareas.
- **Permisos**: icono de candado para estados `Read-Only` / `Read+Write`.
- **UX**: modularidad clara; separa monitoreo, ejecución y configuración.
- **Ideas**: modo foco en tareas críticas; timeline interactivo de decisiones; feedback perimetral por urgencia.
- **Riesgos**: saturación por neón; el panel central se vuelve caótico con muchas tareas.

### 4. `04-nucleo-holografico.png`
- **Distribución**: dashboard simétrico; núcleo dominante, sistema/inbox/GitHub a la izquierda, transcripción y terminal a la derecha, comandos abajo.
- **Color/tipografía**: azul marino, cian y ámbar; monoespaciada ligera, prioriza datos técnicos.
- **Núcleo y efectos**: círculo brillante, polígono irregular, anillos segmentados con graduación, partículas y rejilla de fondo; esquinas recortadas estilo HUD.
- **UX**: inmersiva y técnica; densidad alta con riesgo de fatiga.
- **Ideas**: atenuar paneles inactivos; paralaje sutil del cursor; visualización 3D ligada a tareas activas.
- **Riesgos**: texto pequeño poco legible; las barras ámbar pueden perderse frente al glow.

### 5. `05-widget-flotante.png`
- **Distribución**: horizontal — orbe a la izquierda, panel rectangular de control a la derecha, fondo oscuro uniforme.
- **Color/tipografía**: negro y carbón con naranja y blanco; sans-serif geométrica de peso medio.
- **Núcleo**: esfera de retícula fina con luz intensa y partículas; sugiere rotación orbital y pulsación.
- **Widget**: panel semitransparente redondeado con indicador de actividad, configuración, desplegable y cierre.
- **UX**: minimalista y directa; separa el elemento interactivo del panel de estado.
- **Ideas**: color según tono del texto; estela de partículas; barra de progreso en el borde del orbe.
- **Riesgos**: brillo excesivo; texto gris de bajo contraste con luz ambiental fuerte.

### 6. `06-centro-operaciones.webp`
- **Distribución**: tres columnas; izquierda módulos Voz/Rostro/Acciones, centro chat, derecha rendimiento y módulos de IA.
- **Color/tipografía**: azul marino profundo, cian en CTA, blanco y gris claro; sans-serif jerárquica.
- **Panels**: burbujas diferenciadas JARVIS/You con entrada inferior; barras de rendimiento y estados `ready`.
- **Ondas/controles**: línea discontinua en el módulo de voz; CTA prominente `Start Listening`.
- **UX**: lógica y organizada; requiere colapso de paneles para evitar fatiga.
- **Ideas**: modo foco; onda dinámica real; notificaciones contextuales sobre el chat.
- **Riesgos**: densidad distractora; gris sobre azul oscuro poco legible con brillo bajo.

### 7. `07-esfera-voz.jpg`
- **Distribución**: dashboard flotante simétrico, navegación superior, visualización central y paneles laterales.
- **Color/tipografía**: cian y azul eléctrico sobre degradado oscuro; sans-serif ligera y minimalista.
- **Núcleo/ondas**: esfera translúcida con descargas internas y glow; barras verticales superpuestas detrás.
- **Efectos**: glassmorphism, gradientes radiales, blur y luz volumétrica.
- **UX**: estética fuerte, baja densidad informativa; legibilidad aceptable pero tipografía fina.
- **Ideas**: color por intensidad de audio; partículas que orbitan según frecuencia; expansión a pantalla completa.
- **Riesgos**: fatiga lumínica; baja accesibilidad para sensibilidad lumínica o visión reducida.

### 8. `08-integracion-empresarial.png`
- **Distribución**: sidebar estrecho de agentes, contenido amplio con cabecera, pestañas, visualizador y chat inferior.
- **Color/tipografía**: gris oscuro/negro con cian activo; sans-serif técnica con jerarquía clara.
- **Núcleo**: anillos concéntricos con graduación, centro brillante y triángulos; cuadrícula tipo radar.
- **Controles**: estados `Wake word`, `Auto` y `Briefing` con indicadores visuales.
- **UX**: flujo organizado; el espacio negativo reduce fatiga y facilita multitarea.
- **Ideas**: color del núcleo según tono; historial como nodos conectados; vista de datos en tiempo real.
- **Riesgos**: neón prolongado; área de chat demasiado pequeña frente al elemento visual.

### 9. `10-centro-permisos.png`
- **Distribución**: dos columnas — sidebar de agentes y menús categorizados; panel principal de `Tools & Permissions`.
- **Color/tipografía**: carbón con verde (concedido), rojo (denegado), azul (acción) y naranja (agentes); sans-serif limpia.
- **Permisos**: tarjetas con icono, etiqueta de estado (`Granted`, `Denied`, `Not Set`) y botón `Open Settings`.
- **Efectos/UX**: fondos diferenciados y bordes sutiles, sin sombras pesadas; agrupación lógica y alta accesibilidad semántica.
- **Ideas**: explicar el impacto de cada permiso antes de abrir ajustes; vista previa de funciones desbloqueadas; buscador global.
- **Riesgos**: depender solo de rojo/verde perjudica a usuarios con daltonismo; jerarquía débil si la lista crece.

### 10. `12-control-dispositivos.webp`
- **Distribución**: grid modular — núcleo a la izquierda, tarjetas de control al centro, logs y redes neuronales a la derecha.
- **Color/tipografía**: azul medianoche/negro con cian activo y rojo crítico; monoespaciada ligera, títulos en mayúsculas.
- **Núcleo/controles**: esfera con anillos concéntricos; toggles y botón rojo de `Lockdown`.
- **Panels**: `System Status`, `Cyber Defense`, `Neural Network` y `Command Log` cronológico.
- **UX**: eficiencia técnica; densidad alta que exige jerarquía estricta.
- **Ideas**: zoom semántico al expandir tarjetas; mapa de calor; temas por modo de sistema.
- **Riesgos**: demasiados decimales y textos finos de bajo contraste.

### 11. `13-personalizacion.webp`
- **Distribución**: sidebar izquierda y panel de configuración con secciones apiladas (licencia, micrófono, apariencia, grabación, atajos).
- **Color/tipografía**: grises profundos con verde neón para selección; sans-serif moderna con negritas de sección.
- **Elementos**: anillos concéntricos del estilo `Sling Ring`, barras de grabación y selectores de color.
- **UX**: agrupación por categorías, flujo lógico y bordes brillantes para marcar lo activo.
- **Ideas**: vista previa reactiva al micrófono; selector de opacidad; buscador de ajustes y atajos.
- **Riesgos**: exceso de oscuridad sin espacio negativo; confusión entre `Preview` y selección activa.

### 12. `14-ondas-audio.png`
- **Distribución**: sidebar fijo a la izquierda; a la derecha, métricas superiores, visualizador central y actividad reciente.
- **Color/tipografía**: carbón y negro con cian/azul eléctrico; sans-serif tipo Inter/Roboto, jerarquía por peso.
- **Ondas**: matriz de barras en forma de rombo, degradado cian a azul, como espectrograma simétrico.
- **Panels**: tarjetas de actividad con marca de tiempo; métricas de velocidad, palabras y conexión.
- **UX**: predecible y utilitaria; separa configuración de monitoreo.
- **Ideas**: modo compacto; color del visualizador según estado; historial filtrable.
- **Riesgos**: gris oscuro sobre negro en actividad; densa barra lateral.

### 13. `15-conversacion-voz.webp`
- **Distribución**: tres columnas — historial izquierdo, interacción de voz central, chat y entrada derecha.
- **Color/tipografía**: azul medianoche con cian neón; sans-serif geométrica.
- **Núcleo/controles**: círculo concéntrico con micrófono tachado y halo cian; iconos de llave y engranaje arriba.
- **UX**: minimalista y enfocada; el espacio central vacío pierde oportunidad de retroalimentación.
- **Ideas**: espectro reactivo a latencia; indicador de conexión; atajos visuales al pulsar modificadoras.
- **Riesgos**: fatiga por cian; falta de feedback cuando el micrófono está inactivo.

## 3. Síntesis transversal

Patrones observados en 13/13 imágenes y suinterpretación para DocuMind:

| Patrón | Frecuencia | Conclusión aplicable |
|---|---|---|
| Fondo oscuro con un acento frío dominante (cian/azul) | 13/13 | Abstractar el acento en una variable de tema; nunca fijarlo en CSS. |
| Núcleo central como foco visual | 11/13 (ausente en 6 y 10) | El núcleo debe ser el único elemento con glow fuerte; todo lo demás baja un nivel. |
| Paneles laterales de métricas o conversación | 10/13 | Tres zonas: actividad real a la izquierda, núcleo al centro, conversación a la derecha. |
| Ondas/espectro de voz | 6/13 | La voz necesita feedback visual continuo con estado semántico, no solo un icono. |
| Widget flotante compacto | 2/13 (5 y 6) | Orbe pequeño + panel expandible, con indicador y cierre; útil en escritorio y dentro de DocuMind. |
| Controles de permisos con colores semánticos | 4/13 | Verde/ámbar/rojo **siempre acompañados de icono y texto**. |
| Glassmorphism, glow y sombras suaves | 12/13 | Profundidad con capas, pero con contraste verificado y `prefers-reduced-motion`. |
| Alta densidad informativa | 9/13 | Riesgo principal: fatiga. Mitigarlo con modo foco, colapso de paneles y jerarquía clara. |

### Principios de diseño derivados

1. **Originalidad**: inspiración en patrones, no copia de composiciones. Se conservan los contratos funcionales (`/jarvis`, selectores, endpoints) y se cambia la expresión visual.
2. **Un solo foco**: el núcleo concentra la animación; los paneles usan movimiento mínimo y estados discretos.
3. **Estado antes que adorno**: glow, color y ondas comunican estados **reales** (escuchando, procesando, ejecutando,等待 confirmación, error). Nunca se simula actividad.
4. **Accesibilidad**: contraste AA en los tres temas, foco de teclado visible, `aria-live` para respuestas, etiquetas de estado en texto y `prefers-reduced-motion`.
5. **Densidad controlada**: vista completa por defecto y modo foco que oculta paneles secundarios durante la dictación o tareas críticas.
6. **Tres temas**: el mismo acento semántico se redefine por tema (claro, oscuro, alto contraste), sin depender de un único cian neón.

## 4. Mapa a la implementación

Las decisiones anteriores se traducen en estos componentes (detalles y verificación se añaden abajo tras implementar):

- **Núcleo reactivo a voz**: capas orbitales, anillo de nivel y barras de espectro alimentadas por `AnalyserNode` cuando hay micrófono; estados inactivo/escuchando/pensando/respondiendo.
- **Widget flotante nativo de Windows**: agente loopback `8765`, ventana compacta siempre visible con orbe, estado, micrófono, cancelar y cerrar; sin permisos elevados ni exposición a Internet.
- **Widget global en DocuMind**: botón flotante disponible en todas las rutas autenticadas, con panel expandible y acceso directo a `/jarvis`.
- **Conversación continua**: historial persistente, indicador de escritura real ligado al estado de la petición y respuestas habladas opcionales.
- **Paneles profesionales**: telemetría del agente, permisos/cámara, herramientas y actividad reciente con datos reales del backend.
- **Control inteligente de aplicaciones**: catálogo cerrado del agente local; ninguna acción nueva sin validación server-side.
- **Voz latinoamericana**: selección preferida de voces `es-*` con prioridad `es-MX`/`es-CO`/`es-419` y fallback `es-ES`, sin cambiar el motor Web Speech.

## 5. Seguimiento de implementación

_(Se completa después del rediseño y de la verificación con capturas analizadas por Gemini.)_
