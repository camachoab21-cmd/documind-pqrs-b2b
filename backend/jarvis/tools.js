import db from '../config/db.js';
import { department, normalize, OPERATIONAL } from './policy.js';

/**
 * Registro estable de herramientas. El modelo nunca recibe acceso directo a
 * funciones: solo puede proponer un identificador registrado y argumentos que
 * se validan antes de ejecutar. `risk` y `confirmation` son la fuente de verdad
 * para la capa de políticas.
 */
export const TOOL_REGISTRY = Object.freeze({
  'pqrs.list': {
    name: 'Consultar PQRS y SLA',
    description: 'Consulta tickets y plazos del departamento autorizado.',
    risk: 'read',
    confirmation: false,
    timeoutMs: 12000,
    input: { text: 'string' },
  },
  'docs.search': {
    name: 'Buscar documentos',
    description: 'Busca fragmentos en repositorios autorizados y cita la fuente.',
    risk: 'read',
    confirmation: false,
    timeoutMs: 15000,
    input: { text: 'string' },
  },
  'web.search': {
    name: 'Buscar en Internet',
    description: 'Consulta el catálogo público de Datos Abiertos de Colombia.',
    risk: 'external',
    confirmation: true,
    timeoutMs: 12000,
    input: { text: 'string' },
  },
  navigate: {
    name: 'Abrir módulo',
    description: 'Propone una ruta interna validada de DocuMind.',
    risk: 'ui',
    confirmation: false,
    timeoutMs: 1000,
    input: { path: 'string' },
  },
  chat: {
    name: 'Conversar',
    description: 'Genera una respuesta con un proveedor de inferencia disponible.',
    risk: 'read',
    confirmation: false,
    timeoutMs: 20000,
    input: { text: 'string' },
  },
  'desktop.system.status': {
    name: 'Estado del computador',
    description: 'Lee CPU, RAM, disco y batería del agente local autorizado.',
    risk: 'read',
    confirmation: false,
    timeoutMs: 6000,
    input: {},
  },
  'desktop.app.open': {
    name: 'Abrir aplicación autorizada',
    description: 'Abre una aplicación de la lista permitida del agente local.',
    risk: 'action',
    confirmation: false,
    timeoutMs: 10000,
    input: { app: 'string' },
  },
  'desktop.app.focus': {
    name: 'Enfocar aplicación autorizada',
    description: 'Trae al frente una ventana previamente abierta y verificada.',
    risk: 'action',
    confirmation: false,
    timeoutMs: 6000,
    input: { app: 'string' },
  },
  'desktop.app.close': {
    name: 'Cerrar aplicación autorizada',
    description: 'Cierra únicamente Calculadora, que no edita documentos.',
    risk: 'action',
    confirmation: true,
    timeoutMs: 6000,
    input: { app: 'string' },
  },
  'desktop.files.search': {
    name: 'Buscar archivos locales',
    description: 'Busca nombres de archivo dentro de directorios permitidos.',
    risk: 'read',
    confirmation: false,
    timeoutMs: 10000,
    input: { query: 'string', directory: 'string?' },
  },
  'desktop.files.read': {
    name: 'Leer archivo local',
    description: 'Lee un archivo de texto autorizado sin salir del directorio permitido.',
    risk: 'read',
    confirmation: false,
    timeoutMs: 8000,
    input: { path: 'string' },
  },
  'desktop.files.create': {
    name: 'Crear archivo local',
    description: 'Crea un archivo .txt o .md nuevo sin sobrescribir.',
    risk: 'write',
    confirmation: true,
    timeoutMs: 8000,
    input: { path: 'string', content: 'string' },
  },
  'desktop.ui.inspect': {
    name: 'Inspeccionar interfaz',
    description: 'Inspecciona controles de una aplicación autorizada mediante UI Automation.',
    risk: 'read',
    confirmation: false,
    timeoutMs: 10000,
    input: { app: 'string' },
  },
  'desktop.ui.invoke': {
    name: 'Accionar control',
    description: 'Invoca un control semántico identificado por nombre en una app autorizada.',
    risk: 'action',
    confirmation: true,
    timeoutMs: 10000,
    input: { app: 'string', control: 'string' },
  },
  'desktop.ui.set_text': {
    name: 'Escribir texto verificado',
    description: 'Escribe en el campo editable de Bloc de notas y verifica el contenido.',
    risk: 'write',
    confirmation: true,
    timeoutMs: 10000,
    input: { app: 'string', text: 'string' },
  },
  'browser.open': {
    name: 'Navegar en navegador',
    description: 'Abre una URL pública en un navegador aislado y devuelve el contenido visible.',
    risk: 'external',
    confirmation: true,
    timeoutMs: 25000,
    input: { url: 'string' },
  },
});

export const tools = Object.values(TOOL_REGISTRY);

const APPS = [
  { key: 'calculator', re: /calculadora/ },
  { key: 'notepad', re: /bloc de notas|notepad/ },
  { key: 'explorer', re: /explorador de archivos|explorador/ },
  { key: 'vscode', re: /visual studio code|vscode|\bvs code\b/ },
  { key: 'edge', re: /microsoft edge|\bedge\b|navegador/ },
];

const modulePatterns = [
  [/escaner|digitaliz|vision/, '/vision'],
  [/radica/, '/radicar'],
  [/dashboard|panel de ti|indicadores/, '/dashboard'],
  [/pqrs|ticket/, '/pqrs'],
  [/ingesta|repositorio|boveda|gestion documental/, '/ingesta'],
  [/chat|documento/, '/chat'],
];

function appFromText(text) {
  return APPS.find(({ re }) => re.test(text))?.key || null;
}

/**
 * Construye un plan determinista y acotado. El texto del usuario solo se usa
 * para clasificar la intención; nunca se convierte en comandos ni rutas.
 */
export function plan(text, { publicQuery = false } = {}) {
  const normalized = normalize(text);
  const steps = [];

  if (/\b(abre|abrir|lleva\w*|ir a|muestrame)\b/.test(normalized)) {
    const module = modulePatterns.find(([re]) => re.test(normalized));
    if (module) steps.push({ id: 'navigate', args: { path: module[1] } });
  }

  const urlMatch = text.match(/https?:\/\/[^\s<>"']+/i);
  if (urlMatch && /\b(abre|abrir|navega|navegar|consulta|revisa|resume)\b/.test(normalized)) {
    steps.push({ id: 'browser.open', args: { url: urlMatch[0].slice(0, 2000) } });
  }

  const app = appFromText(normalized);
  const wantsOpen = /\b(abre|abrir|lanzar|inicia|iniciar)\b/.test(normalized);
  if (app && wantsOpen && !/\b(archivo|documento)\b/.test(normalized)) {
    steps.push({ id: 'desktop.app.open', args: { app } });
  }

  if (/\b(ram|memoria|disco|almacenamiento|bateria|cpu|recursos del (computador|equipo)|estado del (computador|equipo)|espacio disponible)\b/.test(normalized)) {
    steps.push({ id: 'desktop.system.status', args: {} });
  }

  if (/\b(busca|buscar|encuentra|encontrar|localiza)\b/.test(normalized) &&
      /\b(archivos?|documentos?)\b/.test(normalized) &&
      !/\b(internet|web|fuentes|noticias|departamento|repositorio|pqrs|boveda)\b/.test(normalized)) {
    const query = normalized.replace(/^.*?\b(busca|buscar|encuentra|encontrar|localiza)\b/, '').trim();
    steps.push({ id: 'desktop.files.search', args: { query: query.slice(0, 120) || normalized.slice(0, 120) } });
  }

  if (/\b(pqrs|tickets?|sla|radicados?|solicitudes)\b/.test(normalized)) {
    steps.push({ id: 'pqrs.list', args: { text } });
  }

  if (/\b(document\w*|contrato\w*|repositorio\w*|normativa|politic\w*|protocol\w*|boveda)\b/.test(normalized)) {
    steps.push({ id: 'docs.search', args: { text } });
  }

  if (publicQuery) steps.push({ id: 'web.search', args: { text } });

  if (!steps.length) steps.push({ id: 'chat', args: { text } });
  return steps;
}

export async function listTickets(user, text, signal) {
  signal?.throwIfAborted();
  const n = normalize(text);
  const critical = /critic|urgente/.test(n);
  const deadline = /venc|sla|proxim/.test(n);
  const exact = n.match(/\bpqrs-\d{4}-\d+\b/)?.[0]?.toUpperCase() || null;
  const pending = /pendient|abiert|venc|sla|critic|urgente|proxim/.test(n);
  const rows = await db.query(`SELECT ticket_id,estado,prioridad,sla_fecha_limite,departamento,asunto
    FROM pqrs_solicitudes WHERE ($1::boolean OR departamento=$2)
    AND ($3::text IS NULL OR ticket_id=$3)
    AND (NOT $4 OR upper(estado) NOT IN ('CERRADO','RESUELTO','CANCELADO'))
    AND (NOT $5 OR es_urgente OR lower(prioridad) IN ('crítica','critica'))
    AND (NOT $6 OR sla_fecha_limite <= now()+interval '24 hours')
    ORDER BY sla_fecha_limite,ticket_id LIMIT 26`, [user.rol === 'ADMIN', department(user), exact, pending, critical, deadline]);
  signal?.throwIfAborted();
  const items = rows.slice(0, 25);
  const drafts = /prepara.*respuesta|borrador/.test(n);
  const lines = items.map((row) => {
    const when = new Date(row.sla_fecha_limite).toISOString();
    const line = `${row.ticket_id} · ${row.estado} · ${row.prioridad} · SLA ${when}${row.asunto ? ` · ${row.asunto}` : ''}`;
    return drafts
      ? line + '\nBorrador: Su solicitud ' + row.ticket_id + ' figura en estado ' + row.estado + '. El equipo responsable revisará el caso.'
      : line;
  });
  return {
    answer: lines.length
      ? 'Casos consultados (' + items.length + (rows.length > 25 ? ' de más de 25' : '') + '):\n' + lines.join('\n')
      : 'No hay casos que coincidan dentro de tu ámbito.',
    sources: items.map((x) => ({ title: x.ticket_id })),
  };
}

const stopWords = new Set('jarvis busca buscar muestra muestrame resume resumen compara documentos documento sobre segun todos departamento consultar prepara informe protocolo los las una del con que para este esta estos'.split(' '));

export async function searchDocuments(user, text, signal) {
  signal?.throwIfAborted();
  const words = normalize(text).match(/[\p{L}\d]{3,}/gu) || [];
  const terms = words.filter((w) => !stopWords.has(w)).slice(0, 8);
  // La búsqueda es parametrizada y cada fila se restringe antes de puntuar.
  const rows = await db.query(`SELECT d.id,d.nombre_archivo,r.nombre AS repo,
    left(coalesce(hit.texto_chunk,d.resumen_ia,''),700) AS excerpt
    FROM documentos d JOIN repositorios r ON r.id=d.repositorio_id
    LEFT JOIN LATERAL (
      SELECT c.texto_chunk FROM documentos_chunks c WHERE c.documento_id=d.id
      ORDER BY (SELECT count(*) FROM unnest($5::text[]) w WHERE c.texto_chunk ILIKE '%'||w||'%') DESC,c.chunk_index LIMIT 1
    ) hit ON true
    CROSS JOIN LATERAL (SELECT count(*) AS score FROM unnest($5::text[]) w
      WHERE concat_ws(' ',d.nombre_archivo,d.resumen_ia,hit.texto_chunk,r.nombre,r.departamento) ILIKE '%'||w||'%') ranked
    WHERE ($1::boolean OR r.usuario_id=$2 OR r.departamento=$3 OR ($4::boolean AND (r.slug='normativa-pqrs' OR r.departamento='Normativa PQRS')))
    AND (cardinality($5::text[])=0 OR ranked.score>0)
    ORDER BY ranked.score DESC,d.id DESC LIMIT 6`, [user.rol === 'ADMIN', user.id, department(user), OPERATIONAL.includes(user.rol), terms]);
  signal?.throwIfAborted();
  return {
    answer: rows.length
      ? rows.map((r, i) => `[${i + 1}] ${r.nombre_archivo} (${r.repo})\n${r.excerpt || 'Sin extracto disponible.'}`).join('\n\n')
      : 'Ningún documento autorizado coincide con la búsqueda.',
    sources: rows.map((r) => ({ title: r.nombre_archivo, documentId: r.id })),
  };
}
