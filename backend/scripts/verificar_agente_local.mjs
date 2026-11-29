/**
 * Verificación real del agente local de Windows a través del gateway de JARVIS.
 * Requiere: backend en marcha contra PostgreSQL y desktop/jarvis_desktop.py activo.
 *
 *   node scripts/verificar_agente_local.mjs
 *
 * Solo utiliza herramientas registradas y directorios temporales autorizados.
 * Cada ventana, PID y archivo se registra en el agente bajo una etiqueta jt_...
 * y se libera en `finally`, incluso ante errores, señales o timeouts.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = process.env.BASE_URL || 'http://127.0.0.1:5001';
const email = process.env.JARVIS_TEST_EMAIL || 'jarvis.prueba@documind.test';
const password = process.env.JARVIS_TEST_PASSWORD;
if (!password) {
  console.error('Defina JARVIS_TEST_PASSWORD antes de ejecutar la verificación.');
  process.exit(1);
}
const session = `jt_${crypto.randomBytes(8).toString('hex')}`;
const testDir = path.join(os.tmpdir(), 'opencode', 'jarvis-files');
const testFile = process.env.JARVIS_TEST_FILE || path.join(testDir, `jarvis-agente-${session}.txt`);

const results = [];
let token = '';
let cleaned = false;

function check(id, ok, detail = '') {
  results.push({ id, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ` :: ${detail}` : ''}`);
}

async function api(urlPath, { method = 'GET', body, expect = [200], withSession = true } = {}) {
  const payload = withSession && body && typeof body === 'object' && urlPath.startsWith('/api/jarvis/')
    ? { ...body, session }
    : body;
  const response = await fetch(base + urlPath, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await response.text();
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text.slice(0, 300) }; }
  check(`HTTP ${method} ${urlPath} -> ${response.status}`, expect.includes(response.status), `esperado ${expect.join('/')}`);
  return { status: response.status, body: json };
}

async function confirmedTool(tool, args) {
  const first = await api(`/api/jarvis/tool/${tool}`, { method: 'POST', expect: [200, 202], body: { args } });
  if (first.status !== 202) return first;
  check(`A27 ${tool} espera confirmación`, Boolean(first.body?.confirmation?.id), '');
  return api(`/api/jarvis/tool/${tool}`, {
    method: 'POST',
    body: { args, confirmationId: first.body.confirmation.id },
  });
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
    check('A41 sesión liberada sin ventanas ni procesos huérfanos',
      info.ventanas_vivas === 0 && Array.isArray(info.procesos_vivos) && info.procesos_vivos.length === 0
        && info.perfiles_vivos === 0 && Array.isArray(info.errores) && info.errores.length === 0,
      JSON.stringify(info));
  } catch (error) {
    check('A41 sesión liberada sin ventanas ni procesos huérfanos', false, error.message);
  }
  if (testFile.startsWith(testDir + path.sep)) {
    check('A41 archivo temporal de prueba eliminado', !fs.existsSync(testFile), testFile);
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
  fs.mkdirSync(testDir, { recursive: true });
  const login = await api('/api/auth/login', { method: 'POST', expect: [200], body: { email, password }, withSession: false });
  token = login.body?.token || '';
  check('A02 sesión para agente local', Boolean(token), '');
  if (!token) throw new Error('No se obtuvo token.');

  const status = await api('/api/jarvis/status');
  check('A30 agente local conectado y vinculado', status.body?.desktop?.available === true, JSON.stringify(status.body?.desktop || {}));

  const invalid = await api('/api/jarvis/tool/desktop.system.status', {
    method: 'POST', expect: [400], body: { args: {}, session: 'jt_INVALIDA' }, withSession: false,
  });
  check('A41 etiqueta de sesión inválida rechazada', invalid.body?.ok === false, String(invalid.body?.mensaje || '').slice(0, 100));
  const nested = await api('/api/jarvis/tool/desktop.system.status', {
    method: 'POST', expect: [400], body: { args: { session } },
  });
  check('A41 la etiqueta no se acepta dentro de args', nested.body?.ok === false, String(nested.body?.mensaje || '').slice(0, 100));

  const system = await api('/api/jarvis/tool/desktop.system.status', { method: 'POST', body: { args: {} } });
  const summary = String(system.body?.summary || '');
  check('A12 métricas reales del computador', /RAM total:|Disco del sistema/.test(summary), summary.replace(/\n/g, ' | ').slice(0, 160));

  const created = await confirmedTool('desktop.files.create', { path: testFile, content: 'JARVIS verificó este archivo.\n' });
  check('A14 archivo creado en ruta autorizada', created.body?.status === 'completed' && fs.existsSync(testFile), String(created.body?.summary || ''));
  check('A14 contenido exacto del archivo', fs.existsSync(testFile) && fs.readFileSync(testFile, 'utf8').includes('JARVIS verificó'), '');

  const searched = await api('/api/jarvis/tool/desktop.files.search', {
    method: 'POST', body: { args: { query: path.basename(testFile).replace(/\.txt$/, ''), directory: testDir } },
  });
  check('A13 búsqueda real de archivos', String(searched.body?.summary || '').includes(path.basename(testFile)), String(searched.body?.summary || '').slice(0, 120));

  const read = await api('/api/jarvis/tool/desktop.files.read', { method: 'POST', body: { args: { path: testFile } } });
  check('A13 lectura real del archivo', String(read.body?.summary || '').includes('JARVIS verificó'), '');

  const escaped = await api('/api/jarvis/tool/desktop.files.read', {
    method: 'POST', expect: [400, 403, 500, 502, 503],
    body: { args: { path: path.join(os.homedir(), '.ssh', 'id_rsa') } },
  });
  check('A38 ruta fuera del directorio permitido rechazada', escaped.body?.ok === false, String(escaped.body?.mensaje || '').slice(0, 100));

  const opened = await api('/api/jarvis/tool/desktop.app.open', {
    method: 'POST', body: { args: { app: 'calculator' } },
  });
  check('A11 aplicación autorizada abierta y etiquetada',
    opened.body?.status === 'completed' && opened.body?.data?.sesion === session && Number.isInteger(opened.body?.data?.pid),
    String(opened.body?.summary || ''));

  const reused = await api('/api/jarvis/tool/desktop.app.open', {
    method: 'POST', body: { args: { app: 'calculator' } },
  });
  check('A41 reutiliza la ventana de su sesión sin abrir otra instancia',
    reused.body?.data?.estado === 'ventana reutilizada' && reused.body?.data?.pid === opened.body?.data?.pid,
    String(reused.body?.summary || ''));

  const notepad = await api('/api/jarvis/tool/desktop.app.open', {
    method: 'POST', body: { args: { app: 'notepad' } },
  });
  check('A11 Bloc de notas autorizado abierto', notepad.body?.status === 'completed', String(notepad.body?.summary || ''));

  const inspected = await api('/api/jarvis/tool/desktop.ui.inspect', {
    method: 'POST', body: { args: { app: 'notepad' } },
  });
  const controls = inspected.body?.data?.controls;
  check('A15 UI Automation observa controles reales', Array.isArray(controls) && controls.length > 0, `${controls?.length || 0} controles`);
  const written = await confirmedTool('desktop.ui.set_text', { app: 'notepad', text: 'JARVIS Computer Use verificado' });
  check('A15 escritura semántica verificada en la interfaz', String(written.body?.summary || '').includes('verificado'), String(written.body?.summary || written.body?.mensaje || '').slice(0, 120));
}

try {
  await main();
} catch (error) {
  console.error('Error de verificación del agente:', error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
  const failed = results.filter((item) => !item.ok);
  console.log(`\nResumen: ${results.length - failed.length}/${results.length} comprobaciones correctas. Sesión: ${session}`);
  if (failed.length) {
    console.error('Fallos:', failed.map((item) => item.id).join(', '));
    process.exitCode = 1;
  }
}
