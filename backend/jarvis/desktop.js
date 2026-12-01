import crypto from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ensure, JarvisError } from './policy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_URL = 'http://127.0.0.1:8765';
const MAX_RESPONSE = 512 * 1024;
const CAMERA_AUTH_MS = 90 * 1000;

export function desktopUrl() {
  const raw = process.env.JARVIS_DESKTOP_URL || DEFAULT_URL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new JarvisError(500, 'JARVIS_DESKTOP_URL no es una URL válida.');
  }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new JarvisError(500, 'El agente local solo puede escuchar en loopback.');
  }
  return url;
}

export function desktopToken() {
  if (process.env.JARVIS_DESKTOP_TOKEN) return process.env.JARVIS_DESKTOP_TOKEN.trim();
  const configured = process.env.JARVIS_DESKTOP_TOKEN_FILE;
  const candidates = configured
    ? [configured]
    : [path.join(__dirname, '../../desktop/.agent_token')];
  for (const file of candidates) {
    try {
      const value = fs.readFileSync(file, 'utf8').trim();
      if (value.length >= 24) return value;
    } catch {
      // El agente no está vinculado todavía.
    }
  }
  return null;
}

async function request(pathname, { method = 'GET', body, signal, timeoutMs = 6000 } = {}) {
  const token = desktopToken();
  if (!token) throw new JarvisError(503, 'El agente local no está vinculado. Inicia desktop/start_agent.ps1.');
  const url = new URL(pathname, desktopUrl());
  let response;
  try {
    response = await fetch(url, {
      method,
      redirect: 'error',
      headers: {
        'X-Jarvis-Token': token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.any([signal || new AbortController().signal, AbortSignal.timeout(timeoutMs)]),
    });
  } catch (error) {
    signal?.throwIfAborted();
    if (error?.name === 'TimeoutError') throw new JarvisError(504, 'El agente local no respondió a tiempo.');
    throw new JarvisError(503, 'El agente local no está disponible.');
  }
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_RESPONSE) {
    await response.body?.cancel();
    throw new JarvisError(502, 'El agente local devolvió una respuesta demasiado grande.');
  }
  const text = await response.text();
  if (Buffer.byteLength(text) > MAX_RESPONSE) throw new JarvisError(502, 'El agente local devolvió una respuesta demasiado grande.');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new JarvisError(502, 'El agente local devolvió una respuesta no válida.');
  }
  if (!response.ok || data?.ok !== true) {
    const status = response.status === 401 ? 503 : response.status >= 400 && response.status < 600
      ? response.status
      : 502;
    throw new JarvisError(status, data?.error || 'El agente local rechazó la operación.');
  }
  return data;
}

let statusCache = { at: 0, value: null };
const STATUS_TTL_MS = 8000;

function publicShareMode() {
  return process.env.PUBLIC_SHARE_MODE === 'true';
}

export async function desktopStatus(signal) {
  signal?.throwIfAborted();
  if (publicShareMode()) return { configured: false, available: false, detail: 'Control local deshabilitado en el enlace público compartido.', apps: [] };
  if (!desktopToken()) return { configured: false, available: false, detail: 'Sin token de vinculación.', apps: [] };
  if (statusCache.value && Date.now() - statusCache.at < STATUS_TTL_MS) return statusCache.value;
  try {
    const data = await request('/health', { signal, timeoutMs: 1800 });
    const health = {
      configured: true,
      available: true,
      detail: 'Agente local conectado.',
      version: data.version || null,
      apps: Array.isArray(data.appCatalog || data.apps)
        ? (data.appCatalog || data.apps).map((app) => (typeof app === 'string' ? { key: app, label: app } : app))
        : [],
      tools: Array.isArray(data.tools) ? data.tools : [],
    };
    statusCache = { at: Date.now(), value: health };
    return health;
  } catch (error) {
    signal?.throwIfAborted();
    return { configured: true, available: false, detail: error.message, apps: [] };
  }
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Autorización de un solo uso para `camera.capture`. Se deriva del token de
 * vinculación que ya comparten gateway y agente: no se crea ni se expone una
 * credencial nueva. El gateway ya consumió el `confirmationId`; el agente
 * verifica la firma, la sesión, los argumentos y que el id no haya sido usado.
 */
export function cameraAuthorization({ confirmationId, userId, session, tool, args }) {
  ensure(tool === 'camera.capture', 400, 'Autorización de cámara inválida.');
  ensure(session && /^jt_[0-9a-f]{8,32}$/.test(session), 400, 'La captura requiere una etiqueta de sesión válida.');
  ensure(typeof confirmationId === 'string' && confirmationId.length >= 16, 409, 'Se requiere una confirmación aprobada.');
  const token = desktopToken();
  ensure(token, 503, 'El agente local no está vinculado.');
  const payload = {
    v: 1,
    id: confirmationId,
    userId: String(userId),
    tool,
    session,
    argsHash: crypto.createHash('sha256').update(canonicalJson(args || {})).digest('hex'),
    exp: Math.floor(Date.now() / 1000) + Math.floor(CAMERA_AUTH_MS / 1000),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', token).update(encoded).digest('base64url');
  return `${encoded}.${mac}`;
}

export async function callDesktop(tool, args = {}, signal, timeoutMs = 8000, session = null, authorization = null) {
  if (publicShareMode()) throw new JarvisError(403, 'Las herramientas de control local están deshabilitadas en el enlace público compartido.');
  const data = await request('/execute', {
    method: 'POST',
    body: {
      tool,
      args,
      requestId: crypto.randomUUID(),
      ...(session ? { session } : {}),
      ...(authorization ? { authorization } : {}),
    },
    signal,
    timeoutMs,
  });
  return data.result;
}
