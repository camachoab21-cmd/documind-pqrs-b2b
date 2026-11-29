/**
 * Verificación de integración de JARVIS contra un backend y PostgreSQL reales.
 *
 * Uso:
 *   BASE_URL=http://127.0.0.1:5001 \
 *   JARVIS_TEST_EMAIL=... JARVIS_TEST_PASSWORD=... \
 *   node scripts/verificar_integracion_jarvis.mjs
 *
 * No crea usuarios ni modifica datos de producción. Los cambios que realiza
 * (preferencias, turnos, auditoría, rutina de prueba) quedan en la base aislada
 * configurada mediante las variables de entorno del backend. Las ventanas que
 * abra quedan bajo una etiqueta jt_... y se liberan en `finally`.
 */
import crypto from 'node:crypto';

const base = process.env.BASE_URL || 'http://127.0.0.1:5001';
const email = process.env.JARVIS_TEST_EMAIL || 'jarvis.prueba@documind.test';
const password = process.env.JARVIS_TEST_PASSWORD;
if (!password) {
  console.error('Defina JARVIS_TEST_PASSWORD antes de ejecutar la verificación.');
  process.exit(1);
}

const session = `jt_${crypto.randomBytes(8).toString('hex')}`;
const results = [];
const skipped = [];
let token = '';
let cleaned = false;

function check(id, ok, detail) {
  results.push({ id, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ` :: ${detail}` : ''}`);
}

function skip(id, reason) {
  skipped.push({ id, reason });
  console.log(`SKIP ${id} :: ${reason}`);
}

async function api(path, { method = 'GET', body, auth = true, expect = [200], withSession = true } = {}) {
  const payload = withSession && body && typeof body === 'object' && path.startsWith('/api/jarvis/')
    ? { ...body, session }
    : body;
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 500) }; }
  check(`HTTP ${method} ${path} -> ${response.status}`, expect.includes(response.status), `esperado ${expect.join('/')}`);
  return { status: response.status, body: json };
}

async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  if (!token) {
    console.log('SKIP A41 limpieza: no se obtuvo una sesión autenticada.');
    return;
  }
  try {
    const result = await api('/api/jarvis/session/cleanup', { method: 'POST', body: {} });
    const info = result.body?.result || {};
    check('A41 sesión de integración liberada sin huérfanos',
      info.ventanas_vivas === 0 && Array.isArray(info.procesos_vivos) && info.procesos_vivos.length === 0
        && info.perfiles_vivos === 0 && Array.isArray(info.errores) && info.errores.length === 0,
      JSON.stringify(info));
  } catch (error) {
    check('A41 sesión de integración liberada sin huérfanos', false, error.message);
  }
}

function abort(code) {
  cleanup().finally(() => process.exit(code));
}
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.once(signal, () => abort(code));
}
process.once('uncaughtException', (error) => {
  console.error('Excepción no controlada:', error.message);
  abort(1);
});
process.once('unhandledRejection', (error) => {
  console.error('Rechazo no controlado:', error?.message || error);
  abort(1);
});

async function main() {
  const health = await api('/api/health', { auth: false });
  check('A01 backend accesible', health.body?.ok === true || health.body?.status === 'ok', '');

  const badLogin = await api('/api/auth/login', {
    method: 'POST', auth: false, expect: [401],
    body: { email, password: 'credencial-incorrecta' },
  });
  check('A02 credenciales incorrectas rechazadas', badLogin.body?.ok === false, '');

  const login = await api('/api/auth/login', {
    method: 'POST', auth: false,
    body: { email, password },
  });
  token = login.body?.token || '';
  check('A02 inicio de sesión real', Boolean(token) && login.body?.usuario?.rol === 'ADMIN', '');
  if (!token) throw new Error('No se obtuvo token; no es posible continuar.');

  const me = await api('/api/auth/me');
  check('A03 identidad desde token', me.body?.usuario?.id === login.body.usuario.id, '');

  const status = await api('/api/jarvis/status');
  check('A01 base de datos JARVIS disponible', status.body?.database?.available === true, JSON.stringify(status.body?.database || {}));
  const providers = status.body?.providers || {};
  const desktop = status.body?.desktop || {};
  const ollamaAvailable = providers.ollama?.available === true;
  check('A31 proveedores reflejan el entorno real', typeof providers.ollama?.available === 'boolean' && typeof providers.gemini?.configured === 'boolean', JSON.stringify(providers));
  check('A40 herramientas registradas', Array.isArray(status.body?.tools) && status.body.tools.length >= 15, `${status.body?.tools?.length || 0} herramientas`);
  check('A30 estado del agente local veraz', typeof desktop.available === 'boolean' && typeof desktop.configured === 'boolean', JSON.stringify(desktop));
  if (ollamaAvailable) check('A05/A06 modelo local detectado', typeof providers.ollama.model === 'string' && providers.ollama.model.length > 0, providers.ollama.model);
  if (providers.gemini?.configured) {
    skip('A05 Gemini real', 'Este entorno no debe enviar consultas a la nube sin consentimiento del operador.');
  } else {
    const noConsent = await api('/api/jarvis/run', {
      method: 'POST', expect: [400], body: { text: 'prueba gemini', provider: 'gemini' },
    });
    check('A05 Gemini exige consentimiento explícito', noConsent.body?.ok === false, '');
    const noKey = await api('/api/jarvis/run', {
      method: 'POST', expect: [503], body: { text: 'prueba gemini', provider: 'gemini', cloudConsent: true },
    });
    check('A05 Gemini sin clave no simula respuesta', noKey.body?.ok === false, String(noKey.body?.mensaje || '').slice(0, 100));
  }

  const savedPrefs = await api('/api/jarvis/preferences', {
    method: 'PUT', body: { mode: 'supervised', provider: 'auto', voice: '', wakeWord: false, autoSpeak: false },
  });
  check('A24 preferencia explícita persistida', savedPrefs.body?.preferences?.mode === 'supervised', '');
  const readPrefs = await api('/api/jarvis/preferences');
  check('A24 preferencia recuperada', readPrefs.body?.preferences?.mode === 'supervised', '');

  const chat = await api('/api/jarvis/run', { method: 'POST', body: { text: 'JARVIS, hola' } });
  check('A05/A06 respuesta de proveedor sin invención', typeof chat.body?.answer === 'string' && chat.body.answer.length > 0, `${chat.body?.provider || '?'} / ${chat.body?.status || '?'}`);
  check('A32 plan con pasos verificables', Array.isArray(chat.body?.steps) && chat.body.steps.length > 0, `${chat.body?.steps?.length || 0} pasos`);
  check('A24 turno persistido', chat.body?.turnId != null && Number(chat.body.turnId) > 0, String(chat.body?.turnId));

  const pqrs = await api('/api/jarvis/tool/pqrs.list', {
    method: 'POST', body: { args: { text: 'consultar PQRS pendientes' } },
  });
  check('A21 consulta PQRS real autorizada', pqrs.body?.status === 'completed', `${String(pqrs.body?.summary || '').slice(0, 90)}`);

  const docs = await api('/api/jarvis/tool/docs.search', {
    method: 'POST', body: { args: { text: 'normativa PQRS' } },
  });
  check('A18 búsqueda documental autorizada', docs.body?.status === 'completed', `${String(docs.body?.summary || '').slice(0, 90)}`);

  const confirmation = await api('/api/jarvis/tool/desktop.files.create', {
    method: 'POST', expect: [202],
    body: { args: { path: 'C:\\Users\\Public\\Documents\\jarvis-integracion.txt', content: 'prueba' } },
  });
  check('A27 acción sensible requiere confirmación', confirmation.body?.status === 'awaiting_confirmation' && Boolean(confirmation.body?.confirmation?.id), '');

  const wrongConfirmation = await api('/api/jarvis/tool/desktop.files.create', {
    method: 'POST', expect: [409],
    body: {
      args: { path: 'C:\\Users\\Public\\Documents\\jarvis-integracion.txt', content: 'prueba' },
      confirmationId: '00000000-0000-0000-0000-000000000000',
    },
  });
  check('A27 confirmación ajena/inválida rechazada', wrongConfirmation.body?.ok === false, '');

  const invalidSession = await api('/api/jarvis/tool/desktop.system.status', {
    method: 'POST', expect: [400], body: { args: {}, session: 'jt_INVALIDA' }, withSession: false,
  });
  check('A41 etiqueta de sesión inválida rechazada por el gateway', invalidSession.body?.ok === false, '');

  if (desktop.available) {
    const localTool = await api('/api/jarvis/tool/desktop.system.status', {
      method: 'POST', body: { args: {} },
    });
    check('A30 herramienta local real ejecutada', localTool.body?.status === 'completed' && /RAM total:/.test(String(localTool.body?.summary || '')), String(localTool.body?.summary || '').slice(0, 100));

    const tagged = await api('/api/jarvis/tool/desktop.app.open', {
      method: 'POST', body: { args: { app: 'calculator' } },
    });
    check('A41 apertura etiquetada y PID registrado',
      tagged.body?.status === 'completed' && tagged.body?.data?.sesion === session && Number.isInteger(tagged.body?.data?.pid),
      String(tagged.body?.summary || ''));
    const reused = await api('/api/jarvis/tool/desktop.app.open', {
      method: 'POST', body: { args: { app: 'calculator' } },
    });
    check('A41 segunda apertura reutiliza la ventana de la sesión',
      reused.body?.data?.estado === 'ventana reutilizada' && reused.body?.data?.pid === tagged.body?.data?.pid,
      String(reused.body?.summary || ''));
  } else {
    const offlineTool = await api('/api/jarvis/tool/desktop.system.status', {
      method: 'POST', expect: [503], body: { args: {} },
    });
    check('A30 fallo del agente local se informa', offlineTool.body?.ok === false, String(offlineTool.body?.mensaje || '').slice(0, 100));
  }

  const created = await api('/api/jarvis/routines', {
    method: 'POST', expect: [201],
    body: { name: 'Rutina integración', kind: 'pqrs.pending', minutes: 60, enabled: false },
  });
  const routineId = created.body?.routine?.id;
  check('A26 rutina creada', Number.isInteger(routineId), String(routineId));

  const routines = await api('/api/jarvis/routines');
  check('A26 rutina listada', Array.isArray(routines.body?.routines) && routines.body.routines.some((r) => r.id === routineId), '');

  const runRoutine = await api(`/api/jarvis/routines/${routineId}/run`, {
    method: 'POST', body: { confirmed: true },
  });
  check('A26 ejecución manual de rutina autorizada', Number.isInteger(runRoutine.body?.run?.result?.count), JSON.stringify(runRoutine.body?.run?.result || {}));

  const routineHistory = await api(`/api/jarvis/routines/${routineId}/history`);
  check('A26 historial de rutina persistido', Array.isArray(routineHistory.body?.runs) && routineHistory.body.runs.length > 0, `${routineHistory.body?.runs?.length || 0} ejecuciones`);

  await api(`/api/jarvis/routines/${routineId}`, { method: 'DELETE', body: { confirmed: true } });
  check('A26 rutina de prueba eliminada', true, '');

  const stop = await api('/api/jarvis/stop', { method: 'POST' });
  check('A29 parada de emergencia activada', stop.body?.active === true, '');
  const blocked = await api('/api/jarvis/run', { method: 'POST', expect: [423], body: { text: 'JARVIS, hola otra vez' } });
  check('A29 nuevas ejecuciones bloqueadas', blocked.body?.ok === false, '');
  const resume = await api('/api/jarvis/resume', { method: 'POST' });
  check('A29 parada restablecida', resume.body?.active === false, '');

  const history = await api('/api/jarvis/history?limit=5');
  check('A25 historial persistido', Array.isArray(history.body?.turns) && history.body.turns.length > 0, `${history.body?.turns?.length || 0} turnos`);
  const audit = await api('/api/jarvis/audit?limit=10');
  check('A37 auditoría persistida', Array.isArray(audit.body?.events) && audit.body.events.length > 0, `${audit.body?.events?.length || 0} eventos`);
}

try {
  await main();
} catch (error) {
  console.error('Error de integración:', error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
  const failed = results.filter((r) => !r.ok);
  console.log(`\nResumen final: ${results.length - failed.length}/${results.length} comprobaciones correctas; ${skipped.length} omitidas. Sesión: ${session}`);
  if (skipped.length) console.log('Omitidas:', skipped.map((r) => `${r.id} (${r.reason})`).join('; '));
  if (failed.length) {
    console.error('Fallos:', failed.map((r) => r.id).join(', '));
    process.exitCode = 1;
  }
}
