import crypto from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { JarvisError } from './policy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_URL = 'http://127.0.0.1:8765';
const MAX_RESPONSE = 512 * 1024;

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

export async function desktopStatus(signal) {
  signal?.throwIfAborted();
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

export async function callDesktop(tool, args = {}, signal, timeoutMs = 8000, session = null) {
  const data = await request('/execute', {
    method: 'POST',
    body: {
      tool,
      args,
      requestId: crypto.randomUUID(),
      ...(session ? { session } : {}),
    },
    signal,
    timeoutMs,
  });
  return data.result;
}
