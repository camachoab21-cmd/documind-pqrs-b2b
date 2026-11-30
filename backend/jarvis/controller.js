import { JarvisError, ensure } from './policy.js';
import { TOOL_REGISTRY } from './tools.js';
import { ALLOWED_APP_KEYS } from './capabilities.js';
import { sessionTag } from './session.js';
import { status as providerStatus } from './models.js';
import {
  cancelUser,
  cleanupAgentSession,
  emergencyStatus,
  executeDirectTool,
  issueConfirmation,
  consumeConfirmation,
  resumeUser,
  runJarvis,
  statusSnapshot,
  stopUser,
} from './orchestrator.js';
import {
  auditHistory,
  clearPreferences,
  databaseStatus,
  ensureSchema,
  getPreferences,
  history,
  savePreferences,
} from './store.js';
import { history as routineHistory, list as listRoutines, remove as removeRoutine, save as saveRoutine, execute as executeRoutine, schedulerEnabled } from './routines.js';

const rate = new Map();

function limit(userId, key, max, windowMs = 60000) {
  const now = Date.now();
  const id = `${userId}:${key}`;
  const item = rate.get(id);
  if (!item || item.reset <= now) {
    rate.set(id, { count: 1, reset: now + windowMs });
    return;
  }
  item.count++;
  if (item.count > max) throw new JarvisError(429, 'Demasiadas solicitudes. Espera un momento antes de reintentar.');
}

function handle(action) {
  return async (req, res, next) => {
    try {
      await ensureSchema();
      await action(req, res);
    } catch (error) {
      if (error instanceof JarvisError) {
        return res.status(error.status).json({ ok: false, mensaje: error.message });
      }
      if (['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', '28P01', '3D000', '57P01'].includes(error?.code)) {
        return res.status(503).json({ ok: false, mensaje: 'La base de datos de JARVIS no está disponible.' });
      }
      next(error);
    }
  };
}

function validateArgs(tool, args) {
  ensure(args && typeof args === 'object' && !Array.isArray(args), 400, 'Argumentos inválidos.');
  const definition = TOOL_REGISTRY[tool];
  ensure(definition, 400, 'Herramienta no registrada.');
  const allowed = Object.keys(definition.input);
  for (const key of Object.keys(args)) {
    ensure(allowed.includes(key), 400, `Parámetro no permitido: ${key}`);
  }
  const limits = { text: 2000, app: 20, query: 120, directory: 500, path: 500, content: 48000, url: 2000, control: 120 };
  for (const [key, definitionType] of Object.entries(definition.input || {})) {
    if (definitionType.endsWith('?')) continue;
    ensure(Object.prototype.hasOwnProperty.call(args, key), 400, `Falta el parámetro obligatorio: ${key}`);
  }
  for (const [key, value] of Object.entries(args)) {
    if (key === 'content') {
      ensure(typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= limits.content, 400, 'Contenido inválido.');
      continue;
    }
    ensure(typeof value === 'string' && value.trim().length > 0 && value.length <= (limits[key] || 500), 400, `Parámetro inválido: ${key}`);
  }
  if (Object.prototype.hasOwnProperty.call(args, 'app')) {
    ensure(ALLOWED_APP_KEYS.includes(args.app), 400, 'Aplicación no autorizada.');
  }
  if (tool === 'desktop.app.close') ensure(args.app === 'calculator', 400, 'Solo se permite cerrar Calculadora.');
  if (tool === 'desktop.ui.set_text') ensure(args.app === 'notepad', 400, 'La escritura solo está permitida en el Bloc de notas.');
  if (tool === 'web.search') ensure(args.text.length <= 250, 400, 'La consulta pública es demasiado larga.');
  return args;
}

export const getStatus = handle(async (req, res) => {
  const [preferences, db, providers] = await Promise.all([
    getPreferences(req.user.id),
    databaseStatus(),
    providerStatus(),
  ]);
  const runtime = await statusSnapshot(req.user, preferences);
  res.json({
    ok: true,
    database: db,
    providers,
    preferences,
    emergency: runtime.emergency,
    active: runtime.active,
    desktop: runtime.desktop,
    mode: runtime.mode,
    pendingConfirmations: runtime.confirmations,
    scheduler: schedulerEnabled(),
    tools: Object.entries(TOOL_REGISTRY).map(([id, definition]) => ({
      id,
      name: definition.name,
      description: definition.description,
      risk: definition.risk,
      confirmation: definition.confirmation,
      input: definition.input,
    })),
  });
});

export const getTools = handle(async (req, res) => {
  res.json({
    ok: true,
    tools: Object.entries(TOOL_REGISTRY).map(([id, definition]) => ({ id, ...definition })),
  });
});

export const run = handle(async (req, res) => {
  limit(req.user.id, 'run', 20);
  const preferences = await getPreferences(req.user.id);
  const session = sessionTag(req.body?.session);
  const result = await runJarvis({ user: req.user, body: req.body, preferences, session });
  res.status(result.status === 'awaiting_confirmation' ? 202 : 200).json({ ok: true, ...result });
});

export const cancel = handle(async (req, res) => {
  res.json({ ok: true, ...cancelUser(req.user.id) });
});

export const stop = handle(async (req, res) => {
  res.json({ ok: true, ...stopUser(req.user.id) });
});

export const resume = handle(async (req, res) => {
  res.json({ ok: true, ...resumeUser(req.user.id) });
});

export const getHistory = handle(async (req, res) => {
  const rows = await history(req.user.id, req.query.limit);
  res.json({ ok: true, turns: rows });
});

export const getAudit = handle(async (req, res) => {
  const rows = await auditHistory(req.user.id, req.query.limit);
  res.json({ ok: true, events: rows });
});

export const getPreferencesHandler = handle(async (req, res) => {
  res.json({ ok: true, preferences: await getPreferences(req.user.id) });
});

export const putPreferences = handle(async (req, res) => {
  const preferences = await savePreferences(req.user.id, req.body);
  res.json({ ok: true, preferences });
});

export const deletePreferences = handle(async (req, res) => {
  res.json({ ok: true, preferences: await clearPreferences(req.user.id) });
});

export const tool = handle(async (req, res) => {
  limit(req.user.id, 'tool', 60);
  const toolId = String(req.params.tool || '');
  const definition = TOOL_REGISTRY[toolId];
  ensure(definition, 404, 'Herramienta no registrada.');
  const args = validateArgs(toolId, req.body?.args || {});
  const session = sessionTag(req.body?.session);
  const preferences = await getPreferences(req.user.id);
  let confirmationId = null;
  if (definition.confirmation) {
    confirmationId = typeof req.body?.confirmationId === 'string' ? req.body.confirmationId : null;
    if (!confirmationId) {
      const confirmation = issueConfirmation(req.user.id, toolId, args, definition.name);
      return res.status(202).json({ ok: true, status: 'awaiting_confirmation', confirmation });
    }
    consumeConfirmation(req.user.id, confirmationId, toolId, args);
  }
  const result = await executeDirectTool({
    user: req.user,
    tool: toolId,
    args,
    preferences,
    session,
    confirmationId,
  });
  res.json({ ok: true, ...result });
});

/**
 * Limpieza explícita de una sesión de pruebas. No figura en TOOL_REGISTRY:
 * solo existe para las verificaciones automatizadas y pasa por el mismo JWT,
 * RBAC implícito y auditoría que cualquier otra operación de JARVIS.
 */
export const cleanupSession = handle(async (req, res) => {
  limit(req.user.id, 'session-cleanup', 30);
  const session = sessionTag(req.body?.session);
  ensure(session, 400, 'Se requiere la etiqueta de la sesión de prueba.');
  const result = await cleanupAgentSession(session, req.user.id);
  res.json({ ok: true, session, result });
});

export const listRoutinesHandler = handle(async (req, res) => {
  res.json({ ok: true, routines: await listRoutines(req.user.id) });
});

export const createRoutine = handle(async (req, res) => {
  limit(req.user.id, 'routine', 20);
  res.status(201).json({ ok: true, routine: await saveRoutine(req.user.id, req.body) });
});

export const updateRoutine = handle(async (req, res) => {
  limit(req.user.id, 'routine', 20);
  res.json({ ok: true, routine: await saveRoutine(req.user.id, req.body, req.params.id) });
});

export const deleteRoutine = handle(async (req, res) => {
  await removeRoutine(req.user.id, req.params.id, req.body);
  res.json({ ok: true });
});

export const runRoutine = handle(async (req, res) => {
  ensure(req.body?.confirmed === true, 409, 'Confirma la ejecución manual de la rutina.');
  const row = await executeRoutine(req.params.id, req.user.id);
  res.json({ ok: true, run: row });
});

export const routineRuns = handle(async (req, res) => {
  res.json({ ok: true, runs: await routineHistory(req.user.id, req.params.id) });
});

export const getEmergency = handle(async (req, res) => {
  res.json({ ok: true, emergency: emergencyStatus(req.user.id) });
});
