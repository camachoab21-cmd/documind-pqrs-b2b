import { ALLOWED_APP_KEYS, canonicalApp, isCameraCaptureRequest, isSensitiveDeviceRequest, normalizeCapabilityText } from './capabilities.js';

const MODULES = [
  { path: '/vision', patterns: [/escaner|digitaliz|lector de documentos|vision artificial|modulo de vision/] },
  { path: '/radicar', patterns: [/radicar|radicacion|nueva pqrs|nuevo ticket/] },
  { path: '/dashboard', patterns: [/dashboard|panel de indicadores|panel de control|metricas|tablero/] },
  { path: '/pqrs', patterns: [/\bpqrs\b|tickets?|radicados/] },
  { path: '/ingesta', patterns: [/ingesta|boveda|repositorios? documentales|gestion documental/] },
  { path: '/chat', patterns: [/\bchat\b|asistente documental|consultar documentos/] },
];

const OPEN_VERB = /(abre|abrir|abreme|lanzar|inicia|iniciar|ejecuta|ejecutar|arranca|arrancar|leva|llevame|vamos a|ir al|ir a|muestrame|muéstrame|despliega)/;
const SMALL_TALK = /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal|como estas|gracias|muchas gracias|adios|hasta luego)/;
const CAPABILITY = /(que puedes hacer|que sabes hacer|tus capacidades|capacidades|que herramientas|que puedes abrir|como funcionas|que soy|quien eres)/;
const SYSTEM = /(ram|memoria|disco|almacenamiento|bateria|cpu|procesador|recursos (del|de (la|mi|el)) (computador|equipo|pc|servidor|sistema)|estado (del|de (la|mi|el)) (computador|equipo|pc|servidor|sistema)|espacio (libre|disponible)|como (esta|van|estan) (la |el |mi )?(pc|computador|equipo|servidor|sistema)|rendimiento del (pc|equipo|servidor|sistema))/;
const LOCAL_FILES = /(archivos? locales|archivos? en (mi |el )?(computador|equipo|pc)|busca (un |el |los )?archivo|buscar (un |el |los )?archivo|encuentra (un |el |los )?archivo|localiza (un |el |los )?archivo)/;
const DOCS = /(documentos? autorizados|documentos? de|busca (en )?documentos?|repositorio documental|normativa|politicas?|protocolos?|contratos?|boveda|guia|manual)/;
const PQRS = /(pqrs|tickets?|sla|radicados?|solicitudes|casos urgentes|casos criticos)/;
const WEB = /(internet|web publica|busca en la web|noticias|investiga|busca informacion actualizada|datos abiertos)/;

function match(text, pattern) {
  return pattern.test(text);
}

function openModule(text) {
  if (!match(text, OPEN_VERB)) return null;
  return MODULES.find(({ patterns }) => patterns.some((pattern) => match(text, pattern)))?.path || null;
}

function openApp(text) {
  if (!match(text, OPEN_VERB)) return null;
  const app = canonicalApp(text);
  if (!app || !ALLOWED_APP_KEYS.includes(app)) return null;
  // "Abrir el archivo con el explorador" es una operación de archivos, no una app.
  if (/\b(archivo|documento)\b/.test(text) && app === 'explorer') return null;
  return app;
}

function queryText(text, verbs) {
  const pattern = new RegExp(`^.*?(?:${verbs})\\s*(?:de\\s+|en\\s+|por\\s+|sobre\\s+|para\\s+)?`);
  return text.replace(pattern, '').replace(/\s+(en|de|del|para|por|sobre)$/, '').trim().slice(0, 120) || text.slice(0, 120);
}

/**
 * Clasificador determinista de intenciones. No ejecuta código del texto y solo
 * devuelve pasos registrados. La confianza permite al orquestador decidir si
 * conviene pedir una segunda opinión al modelo.
 */
export function routeInstruction(text, { publicQuery = false } = {}) {
  const raw = String(text || '');
  const n = normalizeCapabilityText(raw);
  const steps = [];
  let intent = 'conversation';
  let confidence = 0.35;

  const push = (id, args, reason, level = 0.9) => {
    if (!steps.some((step) => step.id === id && JSON.stringify(step.args) === JSON.stringify(args))) {
      steps.push({ id, args });
      intent = reason;
      confidence = Math.max(confidence, level);
    }
  };

  if (isCameraCaptureRequest(n)) {
    push('camera.capture', {}, 'camera-capture', 1);
    return { steps, intent, confidence, needsModel: false };
  }
  if (isSensitiveDeviceRequest(n)) {
    push('capabilities.describe', { text: raw }, 'sensitive-device', 1);
    return { steps, intent, confidence, needsModel: false };
  }
  if (SMALL_TALK.test(n) || CAPABILITY.test(n)) {
    push('capabilities.describe', { text: raw }, 'capabilities', 0.98);
    return { steps, intent, confidence, needsModel: false };
  }

  const url = raw.match(/https?:\/\/[^\s<>"']+/i)?.[0]?.slice(0, 2000);
  if (url && /(abre|abrir|navega|navegar|consulta|revisa|resume|ve a|ir a)/.test(n)) {
    push('browser.open', { url }, 'browser', 1);
  }

  const app = openApp(n);
  if (app) {
    push('desktop.app.open', { app }, 'desktop-app', 1);
    // La aclaración evita que el usuario interprete la apertura como captura.
    if (app === 'camera' && /(camara|webcam)/.test(n)) confidence = 1;
  }

  if (match(n, SYSTEM)) push('desktop.system.status', {}, 'system-status', 0.96);

  if (match(n, LOCAL_FILES)) {
    push('desktop.files.search', { query: queryText(n, 'busca|buscar|encuentra|encontrar|localiza|localizar') }, 'local-files', 0.86);
  }

  const wantsPqrs = match(n, PQRS) && !/abre (el )?modulo/.test(n);
  if (wantsPqrs) push('pqrs.list', { text: raw }, 'pqrs', 0.9);

  const wantsDocs = match(n, DOCS) && !match(n, WEB) && !match(n, LOCAL_FILES);
  if (wantsDocs) push('docs.search', { text: raw }, 'documents', 0.88);

  if (publicQuery || match(n, WEB)) push('web.search', { text: raw.slice(0, 250) }, 'web-search', 0.95);

  const module = openModule(n);
  if (module) push('navigate', { path: module }, 'navigate', 0.92);

  // Operaciones de escritura y UI se solicitan con verbos explícitos.
  if (/(escribe|escribir|redacta|redactar)/.test(n) && /bloc|notepad/.test(n)) {
    const text = raw.match(/(?:escribe|escribir|redacta|redactar)\s+(?:en el bloc(?: de notas)?|en notepad)?\s*[«"']?(.+)/i)?.[1];
    if (text) push('desktop.ui.set_text', { app: 'notepad', text: text.slice(0, 2000) }, 'write-notepad', 0.93);
  }
  if (/(inspecciona|inspeccionar|lista los controles|controles de)/.test(n)) {
    const app = canonicalApp(n);
    if (app) push('desktop.ui.inspect', { app }, 'inspect-ui', 0.9);
  }
  if (/(cierra|cerra|cerrar)\s+(la\s+)?calculadora/.test(n)) {
    push('desktop.app.close', { app: 'calculator' }, 'close-app', 0.95);
  }

  if (!steps.length) {
    // Saludos y preguntas sobre identidad ya se resolvieron arriba sin modelo.
    steps.push({ id: 'chat', args: { text: raw } });
    confidence = n.length < 12 ? 0.55 : 0.3;
  }

  const needsModel = confidence < 0.7 && steps.length === 1 && steps[0].id === 'chat' && n.length >= 12;
  return { steps, intent, confidence, needsModel };
}

/** Valida y normaliza un plan propuesto por el modelo. Nunca confía en sus args. */
export function validateModelSteps(candidate, registry) {
  const proposed = Array.isArray(candidate?.steps) ? candidate.steps.slice(0, 4) : [];
  const clean = [];
  for (const item of proposed) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string') continue;
    const definition = registry[item.id];
    if (!definition || item.id === 'chat' || item.id === 'capabilities.describe') continue;
    const args = {};
    const input = definition.input || {};
    for (const [key, type] of Object.entries(input)) {
      if (key === 'session') continue;
      const optional = type.endsWith('?');
      const value = item.args?.[key];
      if (typeof value !== 'string' || !value.trim()) {
        if (optional) continue;
        args[key] = undefined;
        break;
      }
      const limits = { text: 2000, app: 20, query: 120, directory: 500, path: 500, url: 2000, control: 120 };
      args[key] = value.trim().slice(0, limits[key] || 500);
    }
    if (Object.values(args).some((value) => value === undefined || value === '')) continue;
    if (keyHas(args, 'app')) {
      const app = ALLOWED_APP_KEYS.includes(args.app) ? args.app : canonicalApp(args.app);
      if (!app || !ALLOWED_APP_KEYS.includes(app)) continue;
      args.app = app;
      if (item.id === 'desktop.app.close' && app !== 'calculator') continue;
      if (item.id === 'desktop.ui.set_text' && app !== 'notepad') continue;
    }
    if (keyHas(args, 'url') && !/^https?:\/\//i.test(args.url)) continue;
    if (keyHas(args, 'path') && item.id === 'navigate' && !MODULES.some((module) => module.path === args.path)) continue;
    clean.push({ id: item.id, args });
  }
  return clean.length ? clean.slice(0, 4) : null;
}

function keyHas(args, key) {
  return Object.prototype.hasOwnProperty.call(args, key);
}

export function publicQueryRequested(text) {
  // "cámara web" no es una consulta pública.
  const n = normalizeCapabilityText(text);
  return /(internet|web publica|busca en la web|noticias|investiga|datos abiertos|informacion actualizada)/.test(n) && !/(camara|webcam)/.test(n);
}
