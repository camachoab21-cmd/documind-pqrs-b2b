/**
 * Catálogo de capacidades y aplicaciones permitidas.
 *
 * Esta lista es la fuente de verdad del servidor. El modelo solo puede recibir
 * una descripción de ella; nunca puede proponer rutas, comandos ni aplicaciones
 * arbitrarias. El agente local aplica además su propia lista cerrada.
 */

export const DESKTOP_APPS = Object.freeze({
  camera: {
    label: 'Cámara de Windows',
    family: 'Microsoft.WindowsCamera_8wekyb3d8bbwe!App',
    aliases: ['camara de windows', 'camara windows', 'app de camara', 'aplicacion de camara', 'camara', 'webcam', 'web cam'],
    scope: 'Solo abre la aplicación. No activa el sensor, captura imágenes ni transmite video.',
  },
  calculator: {
    label: 'Calculadora',
    family: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App',
    aliases: ['calculadora', 'calculator', 'app de calculos'],
    scope: 'Abre y enfoca la ventana; permite invocar controles y cerrarla con confirmación.',
  },
  notepad: {
    label: 'Bloc de notas',
    family: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App',
    aliases: ['bloc de notas', 'bloc', 'notepad', 'editor de texto simple'],
    scope: 'Abre, inspecciona y escribe texto verificado con confirmación.',
  },
  explorer: {
    label: 'Explorador de archivos',
    family: null,
    aliases: ['explorador de archivos', 'explorador windows', 'explorador', 'file explorer'],
    scope: 'Abre una ventana del explorador; el acceso a archivos sigue limitado a directorios autorizados.',
  },
  edge: {
    label: 'Microsoft Edge',
    family: null,
    aliases: ['microsoft edge', 'edge', 'navegador edge', 'navegador', 'browser'],
    scope: 'Abre Edge en una sesión aislada sin perfil personal. Para leer una URL pública se usa el navegador aislado con confirmación.',
  },
  chrome: {
    label: 'Google Chrome',
    family: null,
    aliases: ['google chrome', 'chrome', 'cromo'],
    scope: 'Abre Chrome si está instalado y autorizado, sin perfil personal.',
  },
  firefox: {
    label: 'Mozilla Firefox',
    family: null,
    aliases: ['mozilla firefox', 'firefox'],
    scope: 'Abre Firefox si está instalado y autorizado, sin perfil personal.',
  },
  vscode: {
    label: 'Visual Studio Code',
    family: null,
    aliases: ['visual studio code', 'vscode', 'vs code', 'editor de codigo'],
    scope: 'Abre una ventana nueva sin extensiones.',
  },
  word: {
    label: 'Microsoft Word',
    family: null,
    aliases: ['microsoft word', 'word', 'winword', 'documento de word'],
    scope: 'Abre Word si está instalado y permite escribir texto verificado con confirmación.',
  },
  settings: {
    label: 'Configuración de Windows',
    family: 'windows.immersivecontrolpanel_cw5n1h2txyewy!App',
    aliases: ['configuracion de windows', 'ajustes de windows', 'configuracion', 'ajustes del sistema'],
    scope: 'Abre la aplicación de configuración; no cambia ajustes por sí solo.',
  },
});

const configured = String(process.env.JARVIS_DESKTOP_APPS || '')
  .split(',')
  .map((item) => item.trim().toLowerCase())
  .filter(Boolean);
const extraKeys = String(process.env.JARVIS_APP_OVERRIDES || '')
  .split(';')
  .map((entry) => entry.split('=')[0]?.trim().toLowerCase())
  .filter((key) => key && /^[a-z0-9_]{2,24}$/.test(key));
const availableKeys = [...Object.keys(DESKTOP_APPS), ...extraKeys.filter((key) => !DESKTOP_APPS[key])];

export const ALLOWED_APP_KEYS = Object.freeze(
  availableKeys.filter((key) => configured.length === 0 || configured.includes(key))
);

export function normalizeCapabilityText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¿?¡!.,;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalApp(value) {
  const text = normalizeCapabilityText(value);
  if (!text) return null;
  for (const key of ALLOWED_APP_KEYS) {
    const app = DESKTOP_APPS[key] || { aliases: [key] };
    if (app.aliases.some((alias) => {
      const pattern = normalizeCapabilityText(alias).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|\\s)${pattern}(\\s|$)`).test(text);
    })) return key;
  }
  return null;
}

const CAMERA_CAPTURE = [
  /(tomar|toma|tomo|sacar|saca|hacer|haz|hazme|capturar|captura).{0,24}(foto|fotografia|imagen|snapshot)/,
  /(foto|fotografia|captura).{0,24}(con|de|desde|por).{0,12}(camara|webcam)/,
  /(camara|webcam).{0,20}(foto|fotografia|captura)/,
];
const CAPTURE_EXCLUDED = /(grabar|graba|grabare|grabacion|grabando|video|transmit|transmite|transmision|stream|pantalla|screenshot|pantallazo|microfono|audio|cinta)/;

/** Una foto única es distinta de grabar, transmitir o capturar la pantalla. */
export function isCameraCaptureRequest(text) {
  const n = normalizeCapabilityText(text);
  if (CAPTURE_EXCLUDED.test(n)) return false;
  return CAMERA_CAPTURE.some((pattern) => pattern.test(n));
}

/** Descripción entreganible al modelo: solo identificadores y parámetros reales. */
export function toolManifest(registry, runtime = {}) {
  return Object.entries(registry).map(([id, definition]) => ({
    id,
    capability: definition.description,
    // `session` es infraestructura de pruebas: nunca entra al manifiesto.
    parameters: Object.keys(definition.input || {}).filter((key) => key !== 'session'),
    risk: definition.risk,
    confirmation: definition.confirmation,
    available: id.startsWith('desktop.') || id === 'camera.capture' ? runtime.desktopAvailable !== false : true,
    apps: id.startsWith('desktop.app.') ? ALLOWED_APP_KEYS : undefined,
  })).filter((item) => item.available !== false || item.id === 'capabilities.describe');
}

export function manifestForPrompt(registry, runtime = {}) {
  return toolManifest(registry, runtime).map((item) => {
    const parts = [
      item.id,
      `capacidad: ${item.capability}`,
      `parámetros: ${item.parameters.length ? item.parameters.join(',') : 'ninguno'}`,
      `riesgo: ${item.risk}`,
      `confirmación: ${item.confirmation ? 'sí' : 'no'}`,
    ];
    if (item.apps?.length) parts.push(`apps permitidas: ${item.apps.join(',')}`);
    return parts.join(' | ');
  });
}

const SENSITIVE = [
  /(grabar|graba|grabamos|grabare|grabacion|grabando|record)/,
  /(transmitir|transmite|transmision|stream|enviar.*(video|imagen|camera))/,
  /(tomar|toma|tomo|sacar|saca|hacer|haz).{0,20}(foto|fotografia|captura)/,
  /(capturar|screenshot|pantallazo)/,
  /(activar|encender|usar|mirar|ver|mostrar|consultar).{0,24}(camara|webcam|microfono)/,
  /(camara|webcam).{0,30}(activa|encendida|en vivo|en directo|para ver|imagen|video|lo que ve)/,
  /(escuchar|oir).{0,20}(microfono|audio del equipo)/,
];

export function isSensitiveDeviceRequest(text) {
  const normalized = normalizeCapabilityText(text);
  if (isCameraCaptureRequest(normalized)) return false;
  return SENSITIVE.some((pattern) => pattern.test(normalized));
}

export function capabilityAnswer(text, runtime = {}) {
  const normalized = normalizeCapabilityText(text);
  const apps = ALLOWED_APP_KEYS.map((key) => DESKTOP_APPS[key]?.label || key);
  const agent = runtime.desktopAvailable === false
    ? 'El agente local no está disponible en este momento; las operaciones de escritorio se informarán como no disponibles.'
    : 'El agente local opera en loopback con token y listas cerradas.';

  if (isCameraCaptureRequest(normalized)) {
    return [
      'Puedo tomar una fotografía única con la cámara local si el agente Windows está disponible.',
      'Requiere tu confirmación explícita de un solo uso: verás el indicador "JARVIS: CÁMARA EN USO" con un botón Detener.',
      'La imagen se guarda solo en %TEMP%\\documind-jarvis\\camera con la etiqueta de la sesión. No grabo video ni audio y no transmito imágenes.',
      agent,
    ].join(' ');
  }

  if (isSensitiveDeviceRequest(normalized)) {
    return [
      'Puedo abrir la aplicación Cámara de Windows como cualquier otra app autorizada y tomar una foto solo con confirmación explícita.',
      'No puedo activar el sensor para grabar pantalla o video, escuchar el micrófono ni transmitir imágenes: esas acciones no están autorizadas y no están implementadas.',
      `Aplicaciones de escritorio permitidas: ${apps.join(', ')}. ${agent}`,
    ].join(' ');
  }

  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal|como estas|gracias)/.test(normalized)) {
    return 'Hola, ¿en qué puedo ayudarte?';
  }

  return [
    'Mis capacidades reales son:',
    '· Consultar PQRS, SLA y documentos con permisos de tu usuario y citas verificables.',
    '· Buscar en el catálogo público de Datos Abiertos de Colombia y abrir URLs públicas en un navegador aislado; ambas requieren confirmación.',
    '· Leer CPU, RAM, disco y batería del agente Windows, y abrir o enfocar aplicaciones autorizadas.',
    `· Aplicaciones autorizadas: ${apps.join(', ')}. Cada apertura se limita a la app; abrir Cámara no activa el sensor ni captura contenido.`,
    '· Tomar una foto única con la cámara local solo con confirmación explícita e indicador visible; nunca grabar video/audio ni transmitir.',
    '· Buscar y leer archivos de texto dentro de directorios autorizados; crear archivos nuevos solo con confirmación.',
    '· Inspeccionar y accionar controles de apps autorizadas con UI Automation; calcular en la Calculadora y escribir en Bloc de notas o Microsoft Word con verificación y confirmación.',
    '· Escuchar y responder por voz solo durante una sesión autorizada desde el widget de escritorio, con indicador visible y botón de detención.',
    '· Gestionar rutinas, preferencias, historial y parada de emergencia, siempre con auditoría.',
    agent,
    runtime.geminiConfigured === false
      ? 'Gemini no tiene credencial configurada en este entorno; no simulo respuestas en la nube.'
      : 'La inferencia en nube solo se usa si configuras Gemini y confirmas explícitamente el envío.',
  ].join('\n');
}
