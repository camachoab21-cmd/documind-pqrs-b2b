import crypto from 'node:crypto';
import { JarvisError, ensure, inputText } from './policy.js';
import { TOOL_REGISTRY, listTickets, planDetailed, searchDocuments } from './tools.js';
import { capabilityAnswer, normalizeCapabilityText, toolManifest } from './capabilities.js';
import { validateModelSteps, publicQueryRequested } from './router.js';
import { newSessionTag, sessionTag } from './session.js';
import { searchPublic } from './web.js';
import { openPublicPage } from './browser.js';
import { classifyTool, converse, status as providerStatus } from './models.js';
import { callDesktop, cameraAuthorization, desktopStatus } from './desktop.js';
import { audit, recentConversation, saveTurn } from './store.js';

const MAX_STEPS = 8;
// Un modelo local en CPU puede tardar varios minutos. El plazo es configurable
// y se informa como 504 cuando se agota; nunca se presenta como respuesta válida.
const MAX_RUN_MS = (() => {
  const valor = Number(process.env.JARVIS_MAX_RUN_MS);
  if (!Number.isFinite(valor) || valor <= 0) return 180000;
  return Math.min(300000, Math.max(15000, Math.floor(valor)));
})();
const CONFIRMATION_MS = 5 * 60 * 1000;
const MODEL_ROUTER_ENABLED = !/^(0|false|no)$/i.test(String(process.env.JARVIS_MODEL_ROUTER ?? '1'));
const ALLOWED_PATHS = new Set(['/vision', '/radicar', '/dashboard', '/pqrs', '/ingesta', '/chat', '/jarvis']);

const activeRuns = new Map();
const classificationRuns = new Map();
const directRuns = new Map();
const emergencyStops = new Map();
const confirmations = new Map();
// Memoria de trabajo por usuario: solo la última ventana que JARVIS abrió.
const lastOpenedByUser = new Map();

function cleanupConfirmations() {
  const now = Date.now();
  for (const [id, item] of confirmations) {
    if (item.expiresAt <= now || item.used) confirmations.delete(id);
  }
}

function planHash(steps) {
  return crypto.createHash('sha256').update(JSON.stringify(steps)).digest('hex');
}

function isConfirmationStep(step) {
  return TOOL_REGISTRY[step.id]?.confirmation === true;
}

/** La captura solo se autoriza después de consumir la confirmación del gateway. */
function captureAuthorization({ tool, confirmationId, user, session, args }) {
  if (tool !== 'camera.capture') return null;
  ensure(session, 400, 'La captura requiere una etiqueta de sesión.');
  ensure(confirmationId, 409, 'La captura requiere una confirmación aprobada.');
  return cameraAuthorization({ confirmationId, userId: user.id, session, tool, args });
}

export function issueConfirmation(userId, tool, args, summary) {
  cleanupConfirmations();
  const confirmation = {
    id: crypto.randomUUID(),
    userId,
    hash: planHash([{ id: tool, args }]),
    tool,
    expiresAt: Date.now() + CONFIRMATION_MS,
    summary: summary || TOOL_REGISTRY[tool]?.name || tool,
    used: false,
  };
  confirmations.set(confirmation.id, confirmation);
  return {
    id: confirmation.id,
    tool: confirmation.tool,
    summary: confirmation.summary,
    expiresAt: new Date(confirmation.expiresAt).toISOString(),
  };
}

export function consumeConfirmation(userId, id, tool, args) {
  cleanupConfirmations();
  const confirmation = confirmations.get(String(id));
  ensure(confirmation && confirmation.userId === userId, 409, 'La confirmación no existe o no pertenece a este usuario.');
  ensure(!confirmation.used, 409, 'La confirmación ya fue utilizada.');
  ensure(confirmation.expiresAt > Date.now(), 409, 'La confirmación expiró. Solicita una nueva.');
  ensure(confirmation.tool === tool && confirmation.hash === planHash([{ id: tool, args }]), 409, 'La confirmación no corresponde a esta acción o a estos parámetros.');
  confirmation.used = true;
  confirmations.delete(confirmation.id);
  return true;
}

export function emergencyStatus(userId) {
  const since = emergencyStops.get(userId);
  return since ? { active: true, since: new Date(since).toISOString() } : { active: false, since: null };
}

export function stopUser(userId) {
  emergencyStops.set(userId, Date.now());
  const abortReason = new JarvisError(499, 'Parada de emergencia activada.');
  const active = activeRuns.get(userId);
  if (active) active.controller.abort(abortReason);
  const classification = classificationRuns.get(userId);
  if (classification) classification.abort(abortReason);
  const direct = directRuns.get(userId);
  if (direct) direct.abort(abortReason);
  return emergencyStatus(userId);
}

export function resumeUser(userId) {
  emergencyStops.delete(userId);
  return emergencyStatus(userId);
}

export function cancelUser(userId) {
  const reason = new JarvisError(499, 'Tarea cancelada por el usuario.');
  const active = activeRuns.get(userId);
  const direct = directRuns.get(userId);
  const classification = classificationRuns.get(userId);
  if (!active && !direct && !classification) return { cancelled: false, detail: 'No hay una ejecución activa.' };
  if (active) active.controller.abort(reason);
  if (classification) classification.abort(reason);
  if (direct) direct.abort(reason);
  return { cancelled: true, runId: active?.runId || direct?.runId || null };
}

export function activeStatus(userId) {
  const active = activeRuns.get(userId) || directRuns.get(userId);
  return active
    ? { active: true, runId: active.runId, startedAt: new Date(active.startedAt).toISOString() }
    : { active: false, runId: null, startedAt: null };
}

/** Cierre explícito de los recursos de una sesión de pruebas en el agente. */
export async function cleanupAgentSession(session, userId) {
  const tag = sessionTag(session);
  ensure(tag, 400, 'Se requiere la etiqueta de la sesión de prueba.');
  const runId = crypto.randomUUID();
  const result = await callDesktop('session.cleanup', {}, new AbortController().signal, 15000, tag);
  await audit({
    userId,
    runId,
    tool: 'session.cleanup',
    status: 'completed',
    detail: { session: tag, ventanas: result?.ventanas ?? 0, errores: result?.errores?.length ?? 0 },
  });
  return result;
}

function stepSummary(step, result) {
  if (result?.answer) return String(result.answer).slice(0, 1200);
  if (step.id === 'navigate') return `Ruta interna validada: ${step.args.path}`;
  return 'Operación completada.';
}

function identityGuardAnswer(user, text) {
  const subject = normalizeCapabilityText(text)
    .replace(/^(quien|quienes) es\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const nombre = normalizeCapabilityText(user?.nombre || user?.name || '');
  if (subject && nombre && (subject === nombre || nombre.includes(subject))) return profileAnswer(user);
  return {
    answer: subject
      ? `No tengo información autorizada sobre ${subject} en el perfil del usuario ni en fuentes consultadas. No voy a inventarla. Si quieres, puedo buscar en Internet con tu confirmación.`
      : 'No tengo información autorizada sobre esa persona. No voy a inventarla.',
    sources: [],
  };
}

function briefAnswer(text) {
  const n = normalizeCapabilityText(text);
  if (/^(gracias|muchas gracias)/.test(n)) return 'Con gusto. ¿Necesitas algo más?';
  if (/^(adios|hasta luego)/.test(n)) return 'Hasta luego. Quedo atento.';
  if (/^(como estas|como va|que tal)/.test(n)) return 'Bien, gracias. ¿En qué puedo ayudarte?';
  return 'Hola, ¿en qué puedo ayudarte?';
}

function profileAnswer(user) {
  const nombre = String(user?.nombre || user?.name || '').trim();
  const email = String(user?.email || '').trim();
  const rol = String(user?.rol || '').trim();
  const lines = [
    nombre ? `Nombre registrado: ${nombre}.` : 'No tengo un nombre registrado en tu perfil autorizado.',
    email ? `Correo: ${email}.` : 'No tengo un correo registrado en tu perfil autorizado.',
    rol ? `Rol: ${rol}.` : '',
  ].filter(Boolean);
  return { answer: lines.join('\n'), sources: [{ title: 'Perfil autenticado', url: '', source: 'Token de usuario', consultedAt: new Date().toISOString() }] };
}

async function executeStep({ user, step, text, provider, cloudConsent, prefs, signal, runId, session = null, authorization = null }) {
  if (!TOOL_REGISTRY[step.id]) throw new JarvisError(400, 'Herramienta no registrada.');
  if (step.id === 'navigate') {
    ensure(ALLOWED_PATHS.has(step.args?.path), 400, 'Ruta interna no permitida.');
    return { answer: `Puedes abrir el módulo ${step.args.path}.`, sources: [], action: { type: 'navigate', path: step.args.path } };
  }
  if (step.id === 'pqrs.list') return listTickets(user, text, signal);
  if (step.id === 'docs.search') return searchDocuments(user, text, signal);
  if (step.id === 'web.search') return searchPublic(text, signal);
  if (step.id === 'conversation.brief') {
    return { answer: briefAnswer(step.args?.text || text), sources: [] };
  }
  if (step.id === 'profile.identity') {
    return profileAnswer(user);
  }
  if (step.id === 'identity.guard') {
    return identityGuardAnswer(user, step.args?.text || text);
  }
  if (step.id === 'capabilities.describe') {
    const [desktopState, providers] = await Promise.all([desktopStatus(signal), providerStatus(signal)]);
    return {
      answer: capabilityAnswer(step.args?.text || text, {
        desktopAvailable: desktopState.available,
        geminiConfigured: providers.gemini?.configured,
      }),
      sources: [],
    };
  }
  if (step.id === 'chat') {
    const [history, desktopState] = await Promise.all([recentConversation(user.id, 6), desktopStatus(signal)]);
    const manifest = toolManifest(TOOL_REGISTRY, { desktopAvailable: desktopState.available });
    return converse({ text, provider, cloudConsent, history, signal, toolManifest: manifest });
  }
  if (step.id === 'browser.open') {
    const page = await openPublicPage(step.args?.url, { signal, timeoutMs: TOOL_REGISTRY['browser.open'].timeoutMs });
    return {
      answer: `Navegación completada.\nTítulo: ${page.title || '(sin título)'}\nURL final: ${page.url}\n${page.text.slice(0, 4000)}`,
      sources: [{ title: page.title || page.url, url: page.url, source: 'Navegador aislado', consultedAt: new Date().toISOString() }],
      data: page,
    };
  }
  if (step.id === 'camera.capture') {
    ensure(session, 400, 'La captura requiere una etiqueta de sesión.');
    ensure(authorization, 409, 'La captura requiere una confirmación aprobada.');
    const result = await callDesktop('camera.capture', step.args || {}, signal, TOOL_REGISTRY[step.id].timeoutMs, session, authorization);
    return { answer: summarizeCamera(result), sources: [], data: result };
  }
  if (step.id === 'desktop.app.close_last') {
    const app = lastOpenedByUser.get(user.id);
    ensure(app, 409, 'JARVIS no tiene una ventana reciente abierta por él en esta sesión.');
    const result = await callDesktop('app.close', { app }, signal, TOOL_REGISTRY[step.id].timeoutMs, session);
    lastOpenedByUser.delete(user.id);
    return { answer: summarizeDesktop('app.close', result), sources: [], data: result };
  }
  if (step.id.startsWith('desktop.')) {
    const tool = step.id.slice('desktop.'.length);
    const timeout = TOOL_REGISTRY[step.id].timeoutMs;
    const result = await callDesktop(tool, step.args || {}, signal, timeout, session);
    if (tool === 'app.open' && result?.app) lastOpenedByUser.set(user.id, result.app);
    return { answer: summarizeDesktop(tool, result), sources: [], data: result };
  }
  throw new JarvisError(400, 'Herramienta no ejecutable.');
}

function summarizeCamera(result) {
  return `Foto capturada y guardada: ${result.archivo} (${result.bytes} bytes). Indicador: ${result.indicador?.estado || 'cerrado'}. No se grabó video ni audio y no se transmitió nada.`;
}

function summarizeDesktop(tool, result) {
  if (tool === 'system.status') {
    const gb = (bytes) => (typeof bytes === 'number' ? (bytes / 1073741824).toFixed(1) + ' GB' : 'no disponible');
    return [
      `CPU: ${result.cpu || 'no disponible'}`,
      `RAM total: ${gb(result.ram_total_bytes)} · disponible: ${gb(result.ram_disponible_bytes)}`,
      `Disco del sistema libre: ${gb(result.disco_sistema_libre_bytes)} de ${gb(result.disco_sistema_total_bytes)}`,
      `Batería: ${result.bateria_porcentaje == null ? 'no disponible' : result.bateria_porcentaje + '%'}`,
    ].join('\n');
  }
  if (tool === 'app.open' || tool === 'app.focus' || tool === 'app.close') {
    const base = `${result.app}: ${result.estado}${result.pid ? ' (PID ' + result.pid + ')' : ''}`;
    return result.app === 'camera' && tool === 'app.open'
      ? `${base}. Solo se abrió la aplicación; JARVIS no activó el sensor, tomó imágenes ni transmitió video.`
      : base;
  }
  if (tool === 'files.search') {
    const items = Array.isArray(result.files) ? result.files : [];
    return items.length
      ? items.slice(0, 20).map((item) => `${item.nombre} · ${item.ruta}`).join('\n')
      : 'No se encontraron archivos coincidentes en los directorios permitidos.';
  }
  if (tool === 'files.read') return String(result.content || '').slice(0, 6000);
  if (tool === 'files.create') return `Archivo creado: ${result.archivo} (${result.bytes} bytes).`;
  if (tool === 'ui.inspect') {
    const controls = Array.isArray(result.controls) ? result.controls : [];
    return controls.slice(0, 30).map((control) => `${control.name || control.type} [${control.control_type}]`).join('\n');
  }
  if (tool === 'ui.invoke') return `Control accionado en ${result.app}: ${result.control}.`;
  if (tool === 'ui.read') {
    const items = Array.isArray(result.textos) ? result.textos : [];
    return items.slice(0, 20).map((item) => `${item.control}: ${item.texto}`).join('\n') || 'No se encontraron textos expuestos por UI Automation.';
  }
  if (tool === 'ui.calculate') {
    return `${result.expression} = ${result.pantalla}. Resultado comprobado en la pantalla de la Calculadora de Windows (${result.pasos?.length || 0} pulsaciones reales).`;
  }
  if (tool === 'ui.set_text') return `${result.estado} en ${result.app} (${result.caracteres} caracteres).`;
  return JSON.stringify(result).slice(0, 4000);
}

/**
 * Ejecuta un plan acotado. No hay ejecución de código generado por el modelo:
 * solo herramientas registradas, argumentos validados y políticas de riesgo.
 */
export async function runJarvis({ user, body, preferences, session = null }) {
  const text = inputText(body?.text, 2000);
  // Cada ejecución usa una sesión etiquetada para poder cerrar al final los
  // recursos que el propio asistente abrió. El usuario puede conservarlos
  // diciendo explícitamente que los deje abiertos.
  let tag = sessionTag(session) || newSessionTag();
  const mode = preferences.mode || 'supervised';
  const provider = ['auto', 'local', 'ollama', 'gemini'].includes(body?.provider) ? body.provider : preferences.provider;
  const cloudConsent = body?.cloudConsent === true;
  const emergency = emergencyStatus(user.id);
  if (emergency.active) throw new JarvisError(423, 'La parada de emergencia está activa. Restablécala para ejecutar nuevas tareas.');
  if (activeRuns.has(user.id)) throw new JarvisError(409, 'Ya hay una tarea de JARVIS en ejecución para este usuario.');

  const routing = planDetailed(text, { publicQuery: publicQueryRequested(text) });
  let steps = routing.steps;
  // La mayoría de las instrucciones se resuelven sin inferencia. Solo una
  // intención conversacional ambigua pide una clasificación breve y validada.
  if (MODEL_ROUTER_ENABLED && routing.needsModel && provider !== 'local' && !emergency.active) {
    const desktopState = await desktopStatus();
    const manifest = toolManifest(TOOL_REGISTRY, { desktopAvailable: desktopState.available });
    const classifier = new AbortController();
    classificationRuns.set(user.id, classifier);
    try {
      const proposal = await classifyTool({ text, toolManifest: manifest, provider, cloudConsent, signal: classifier.signal });
      classifier.signal.throwIfAborted();
      const validated = validateModelSteps(proposal, TOOL_REGISTRY);
      if (validated) steps = validated;
    } catch (error) {
      if (classifier.signal.aborted) {
        throw emergencyStatus(user.id).active
          ? new JarvisError(423, 'Parada de emergencia activada.')
          : new JarvisError(499, 'Tarea cancelada por el usuario.');
      }
      // Una clasificación no disponible no bloquea el plan determinista.
    } finally {
      classificationRuns.delete(user.id);
    }
  }
  ensure(steps.length > 0 && steps.length <= MAX_STEPS, 400, 'El plan excede el límite de pasos.');
  const captureStep = steps.find((step) => step.id === 'camera.capture');
  if (captureStep) tag = tag || newSessionTag();

  for (const step of steps) {
    const definition = TOOL_REGISTRY[step.id];
    ensure(definition, 400, 'El plan contiene una herramienta no registrada.');
    if (mode === 'assistant' && !['read', 'ui'].includes(definition.risk)) {
      throw new JarvisError(403, `El modo asistente no ejecuta acciones de tipo ${definition.risk}. Cambia a modo supervisado.`);
    }
    if (step.id === 'web.search' && mode === 'assistant') {
      throw new JarvisError(403, 'El modo asistente no realiza consultas externas.');
    }
  }

  const confirmationSteps = steps.filter(isConfirmationStep);
  if (confirmationSteps.length > 0) {
    cleanupConfirmations();
    const hash = planHash(confirmationSteps);
    const id = body?.confirmationId;
    if (!id) {
      const confirmation = {
        id: crypto.randomUUID(),
        userId: user.id,
        hash,
        tool: confirmationSteps[0].id,
        expiresAt: Date.now() + CONFIRMATION_MS,
        summary: confirmationSteps.map((step) => TOOL_REGISTRY[step.id].name).join(', '),
        used: false,
      };
      confirmations.set(confirmation.id, confirmation);
      return {
        status: 'awaiting_confirmation',
        confirmation: {
          id: confirmation.id,
          tool: confirmation.tool,
          summary: confirmation.summary,
          expiresAt: new Date(confirmation.expiresAt).toISOString(),
        },
        steps: steps.map((step) => ({ id: step.id, status: 'pending' })),
      };
    }
    const confirmation = confirmations.get(String(id));
    ensure(confirmation && confirmation.userId === user.id, 409, 'La confirmación no existe o no pertenece a este usuario.');
    ensure(!confirmation.used, 409, 'La confirmación ya fue utilizada.');
    ensure(confirmation.expiresAt > Date.now(), 409, 'La confirmación expiró. Solicita una nueva.');
    ensure(confirmation.hash === hash, 409, 'La confirmación no corresponde a esta acción o a estos parámetros.');
    confirmation.used = true;
    confirmations.delete(confirmation.id);
  }

  const authorization = captureStep
    ? captureAuthorization({
      tool: captureStep.id,
      confirmationId: body?.confirmationId,
      user,
      session: tag,
      args: captureStep.args || {},
    })
    : null;

  const runId = crypto.randomUUID();
  const controller = new AbortController();
  const startedAt = Date.now();
  const timer = setTimeout(() => controller.abort(new JarvisError(504, 'La tarea excedió el tiempo máximo.')), MAX_RUN_MS);
  timer.unref?.();
  activeRuns.set(user.id, { runId, controller, startedAt });

  const results = [];
  let providerUsed = 'local';
  let modelUsed = null;
  let executed = false;
  const sources = [];
  const actions = [];

  try {
    executed = true;
    for (const step of steps) {
      if (controller.signal.aborted) break;
      const stepStarted = Date.now();
      try {
        const definition = TOOL_REGISTRY[step.id];
        const result = await executeStep({
          user,
          step,
          text,
          provider,
          cloudConsent,
          prefs: preferences,
          signal: controller.signal,
          runId,
          session: tag,
          authorization,
        });
        controller.signal.throwIfAborted();
        if (result.provider) providerUsed = result.provider;
        if (result.model) modelUsed = result.model;
        if (Array.isArray(result.sources)) sources.push(...result.sources);
        if (result.action) actions.push(result.action);
        results.push({
          id: step.id,
          name: definition.name,
          status: 'completed',
          durationMs: Date.now() - stepStarted,
          summary: stepSummary(step, result),
          sources: result.sources || [],
          data: result.data ?? null,
        });
        await audit({
          userId: user.id,
          runId,
          tool: step.id,
          status: 'completed',
          detail: { durationMs: Date.now() - stepStarted, risk: definition.risk },
        });
      } catch (error) {
        if (controller.signal.aborted) throw controller.signal.reason || error;
        results.push({
          id: step.id,
          name: TOOL_REGISTRY[step.id].name,
          status: 'failed',
          durationMs: Date.now() - stepStarted,
          error: error.message || 'Error en la herramienta.',
          statusCode: error instanceof JarvisError ? error.status : 500,
        });
        await audit({
          userId: user.id,
          runId,
          tool: step.id,
          status: 'failed',
          detail: { error: String(error.message || 'error').slice(0, 500) },
        });
      }
    }
    controller.signal.throwIfAborted();

    const completed = results.filter((item) => item.status === 'completed');
    const failed = results.filter((item) => item.status === 'failed');
    const status = failed.length === 0 ? 'completed' : completed.length === 0 ? 'failed' : 'partial';
    if (status === 'failed') {
      const firstFailure = results.find((item) => item.status === 'failed');
      if (firstFailure?.statusCode >= 400 && firstFailure.statusCode < 600) {
        throw new JarvisError(firstFailure.statusCode, firstFailure.error);
      }
      throw new JarvisError(502, 'Ninguna herramienta del plan pudo completarse.');
    }

    const answer = completed.map((item) => item.summary).filter(Boolean).join('\n\n') || 'La tarea terminó sin resultados.';
    const finishedAt = Date.now();
    const stepsForStore = results.map(({ data, ...rest }) => rest);
    const saved = await saveTurn({
      userId: user.id,
      prompt: text,
      answer,
      steps: { status, mode, provider: providerUsed, model: modelUsed, results: stepsForStore },
      provider: providerUsed,
    });
    return {
      status,
      runId,
      turnId: saved?.id ?? null,
      answer,
      sources,
      actions,
      steps: results,
      provider: providerUsed,
      model: modelUsed,
      mode,
      startedAt: new Date(startedAt).toISOString(),
      finishedAt: new Date(finishedAt).toISOString(),
      durationMs: finishedAt - startedAt,
    };
  } catch (error) {
    if (controller.signal.aborted) {
      const reason = controller.signal.reason;
      const cancelled = reason instanceof JarvisError ? reason : new JarvisError(499, 'Tarea cancelada.');
      await audit({ userId: user.id, runId, tool: 'run', status: 'cancelled', detail: { detail: cancelled.message } });
      throw cancelled;
    }
    if (error instanceof JarvisError) throw error;
    throw new JarvisError(500, 'La ejecución de JARVIS falló.');
  } finally {
    clearTimeout(timer);
    activeRuns.delete(user.id);
    // Cierra los recursos abiertos por esta ejecución. El agente solo cierra
    // ventanas creadas durante la sesión y verificadas por identidad de proceso.
    const conservar = /(dejalo abierto|dejar abierto|dejala abierta|dejar abierta|mantener abierto|no lo cierres|no la cierres)/.test(normalizeCapabilityText(text));
    if (tag && executed && !conservar) {
      try {
        await callDesktop('session.cleanup', {}, new AbortController().signal, 15000, tag);
      } catch {
        // El agente mantiene su propio respaldo por TTL si no está disponible.
      }
    }
  }
}

export async function executeDirectTool({ user, tool, args, preferences, signal, session = null, confirmationId = null }) {
  const definition = TOOL_REGISTRY[tool];
  ensure(definition, 400, 'Herramienta no registrada.');
  let tag = sessionTag(session);
  if (tool === 'camera.capture') tag = tag || newSessionTag();
  const mode = preferences.mode || 'supervised';
  if (mode === 'assistant' && !['read', 'ui'].includes(definition.risk)) {
    throw new JarvisError(403, `El modo asistente no ejecuta acciones de tipo ${definition.risk}.`);
  }
  const controller = new AbortController();
  const forward = () => controller.abort();
  signal?.addEventListener('abort', forward, { once: true });
  const runId = crypto.randomUUID();
  const startedAt = Date.now();
  Object.assign(controller, { runId, startedAt });
  if (emergencyStatus(user.id).active) throw new JarvisError(423, 'La parada de emergencia está activa.');
  if (directRuns.has(user.id)) throw new JarvisError(409, 'Ya hay una herramienta directa en ejecución.');
  const authorization = tool === 'camera.capture'
    ? captureAuthorization({ tool, confirmationId, user, session: tag, args: args || {} })
    : null;
  directRuns.set(user.id, controller);
  let failed = false;
  try {
    const result = await executeStep({
      user,
      step: { id: tool, args: args || {} },
      text: typeof args?.text === 'string' ? args.text : '',
      provider: preferences.provider,
      cloudConsent: false,
      prefs: preferences,
      signal: controller.signal,
      runId,
      session: tag,
      authorization,
    });
    await audit({ userId: user.id, runId, tool, status: 'completed', detail: { direct: true, risk: definition.risk } });
    return { tool, runId, status: 'completed', summary: stepSummary({ id: tool, args: args || {} }, result), data: result.data ?? null, sources: result.sources || [] };
  } catch (error) {
    failed = true;
    const cancelled = controller.signal.aborted;
    const reason = controller.signal.reason;
    const normalized = cancelled
      ? (reason instanceof JarvisError ? reason : new JarvisError(499, 'Tarea cancelada por el usuario.'))
      : error;
    await audit({
      userId: user.id,
      runId,
      tool,
      status: cancelled ? 'cancelled' : 'failed',
      detail: { direct: true, error: String(normalized.message || 'error').slice(0, 500) },
    });
    throw normalized;
  } finally {
    signal?.removeEventListener('abort', forward);
    directRuns.delete(user.id);
    // La captura se limpia también cuando termina bien: el indicador ya se
    // cerró, pero el inventario de la sesión no debe quedar abierto.
    if (tag && (failed || tool === 'camera.capture')) {
      try {
        await callDesktop('session.cleanup', {}, new AbortController().signal, 15000, tag);
      } catch {
        // El scripts también limpia en `finally`; el TTL del agente es el respaldo.
      }
    }
  }
}

export async function statusSnapshot(user, preferences) {
  const desktop = await desktopStatus();
  return {
    emergency: emergencyStatus(user.id),
    active: activeStatus(user.id),
    mode: preferences.mode,
    provider: preferences.provider,
    desktop,
    confirmations: [...confirmations.values()].filter((item) => item.userId === user.id && !item.used && item.expiresAt > Date.now()).length,
  };
}
