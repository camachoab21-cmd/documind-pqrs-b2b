/**
 * Verificación real del agente local de Windows a través del gateway de JARVIS.
 * Requiere: backend en marcha contra PostgreSQL y desktop/jarvis_desktop.py activo.
 *
 *   node scripts/verificar_agente_local.mjs
 *
 * Solo utiliza herramientas registradas, directorios temporales autorizados y
 * la Calculadora de Windows. No ejecuta comandos arbitrarios ni cierra procesos.
 */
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
const testDir = path.join(os.tmpdir(), 'opencode', 'jarvis-files');
const testFile = process.env.JARVIS_TEST_FILE || path.join(testDir, 'jarvis-agente.txt');

const results = [];
let token = '';

function check(id, ok, detail = '') {
  results.push({ id, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ` :: ${detail}` : ''}`);
}

async function api(urlPath, { method = 'GET', body, expect = [200] } = {}) {
  const response = await fetch(base + urlPath, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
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

async function main() {
  fs.mkdirSync(testDir, { recursive: true });
  fs.rmSync(testFile, { force: true });
  const login = await api('/api/auth/login', { method: 'POST', expect: [200], body: { email, password } });
  token = login.body?.token || '';
  check('A02 sesión para agente local', Boolean(token), '');
  if (!token) throw new Error('No se obtuvo token.');

  const status = await api('/api/jarvis/status');
  check('A30 agente local conectado y vinculado', status.body?.desktop?.available === true, JSON.stringify(status.body?.desktop || {}));

  const system = await api('/api/jarvis/tool/desktop.system.status', { method: 'POST', body: { args: {} } });
  const summary = String(system.body?.summary || '');
  check('A12 métricas reales del computador', /RAM total:|Disco del sistema/.test(summary), summary.replace(/\n/g, ' | ').slice(0, 160));

  const created = await confirmedTool('desktop.files.create', { path: testFile, content: 'JARVIS verificó este archivo.\n' });
  check('A14 archivo creado en ruta autorizada', created.body?.status === 'completed' && fs.existsSync(testFile), String(created.body?.summary || ''));
  check('A14 contenido exacto del archivo', fs.existsSync(testFile) && fs.readFileSync(testFile, 'utf8').includes('JARVIS verificó'), '');

  const searched = await api('/api/jarvis/tool/desktop.files.search', {
    method: 'POST', body: { args: { query: 'jarvis-agente', directory: testDir } },
  });
  check('A13 búsqueda real de archivos', String(searched.body?.summary || '').includes('jarvis-agente'), String(searched.body?.summary || '').slice(0, 120));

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
  check('A11 aplicación autorizada abierta', opened.body?.status === 'completed', String(opened.body?.summary || ''));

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

  const failed = results.filter((r) => !r.ok);
  console.log(`\nResumen: ${results.length - failed.length}/${results.length} comprobaciones correctas.`);
  if (failed.length) {
    console.error('Fallos:', failed.map((r) => r.id).join(', '));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('Error de verificación del agente:', error.message);
  process.exitCode = 1;
});
