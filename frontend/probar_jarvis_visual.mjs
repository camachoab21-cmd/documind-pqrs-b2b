/**
 * Prueba visual real de la página JARVIS con Microsoft Edge (puppeteer-core).
 * Requiere backend y frontend en marcha. No simula respuestas de la API.
 *
 *   EDGE_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" \
 *   node probar_jarvis_visual.mjs
 *
 * El navegador usa un perfil temporal explícito y todas las llamadas JARVIS
 * llevan una etiqueta jt_...; ventana, PID, perfil y capturas se liberan en
 * `finally`, incluso ante errores, señales o timeouts.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const base = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';
const api = process.env.BACKEND_URL || 'http://127.0.0.1:5000';
const edge = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const email = process.env.JARVIS_TEST_EMAIL || 'jarvis.prueba@documind.test';
const password = process.env.JARVIS_TEST_PASSWORD;
// Alternativa para entornos aislados: inyectar un JWT real firmado con el
// secreto local, sin pedir la contraseña ni modificar cuentas.
const tokenInicial = process.env.JARVIS_TEST_TOKEN || '';
const usuarioInicial = process.env.JARVIS_TEST_USER || '';
if (!password && !tokenInicial) {
  console.error('Defina JARVIS_TEST_PASSWORD o JARVIS_TEST_TOKEN antes de ejecutar la prueba visual.');
  process.exit(1);
}
const session = `jt_${crypto.randomBytes(8).toString('hex')}`;
const shots = process.env.SCREENSHOT_DIR || path.join(os.tmpdir(), 'opencode', 'jarvis-ui');
fs.mkdirSync(shots, { recursive: true });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-ui-'));

const results = [];
function check(id, ok, detail = '') {
  results.push({ id, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ` :: ${detail}` : ''}`);
}

let token = '';
let browser = null;
const openPages = new Set();
const openContexts = new Set();
let cleaned = false;

async function closeWithTimeout(action, ms = 3000) {
  await Promise.race([
    action(),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout tras ${ms} ms`)), ms)),
  ]);
}

async function closeBrowser() {
  for (const page of openPages) {
    try { await closeWithTimeout(() => page.close(), 3000); } catch { /* se fuerza al cerrar el proceso */ }
  }
  openPages.clear();
  for (const context of openContexts) {
    try { await closeWithTimeout(() => context.close(), 3000); } catch { /* se fuerza al cerrar el proceso */ }
  }
  openContexts.clear();
  if (!browser) return;
  try {
    await closeWithTimeout(() => browser.close(), 8000);
  } catch {
    try { browser.process()?.kill('SIGKILL'); } catch { /* ya finalizó */ }
  }
  browser = null;
}

function newPage() {
  const promise = browser.newPage();
  openPages.add(promise);
  return promise.then((page) => { openPages.delete(promise); openPages.add(page); return page; });
}

async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  if (token) {
    try {
      const response = await fetch(api + '/api/jarvis/session/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ session }),
      });
      const json = await response.json();
      const info = json?.result || {};
      const sinControlLocal = !Object.keys(info).length && /público|deshabilitado/i.test(String(json?.mensaje || ''));
      const liberada = response.ok && (sinControlLocal || (info.ventanas_vivas === 0 && Array.isArray(info.procesos_vivos)
        && info.procesos_vivos.length === 0 && info.perfiles_vivos === 0));
      check('A41 sesión visual liberada sin ventanas ni procesos huérfanos',
        liberada, JSON.stringify(info || { mensaje: json?.mensaje || '' }));
    } catch (error) {
      check('A41 sesión visual liberada sin ventanas ni procesos huérfanos', false, error.message);
    }
  }
  try {
    fs.rmSync(profileDir, { recursive: true, force: true });
    check('A41 perfil temporal del navegador eliminado', !fs.existsSync(profileDir), profileDir);
  } catch (error) {
    check('A41 perfil temporal del navegador eliminado', false, error.message);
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

/**
 * Redirige la API de la interfaz al backend aislado y etiqueta las llamadas
 * JARVIS sin tocar el código de la aplicación: solo afecta a esta ejecución.
 * La UI usa axios (XHR), por lo que interceptar únicamente fetch no bastaría.
 */
async function injectSession(page) {
  await page.evaluateOnNewDocument(({ tag, apiBase }) => {
    const origin = window.location.origin;
    const rewrite = (raw) => {
      if (typeof raw !== 'string') return raw;
      if (raw.startsWith('/api/')) return apiBase + raw;
      try {
        const parsed = new URL(raw, origin);
        if (parsed.origin === origin && parsed.pathname.startsWith('/api/')) {
          return apiBase + parsed.pathname + parsed.search;
        }
      } catch { /* URL absoluta no perteneciente a la API */ }
      return raw;
    };
    const tagJarvis = (url, body) => {
      if (!/\/api\/jarvis\/(run|tool\/)/.test(url) || typeof body !== 'string') return body;
      try {
        const payload = JSON.parse(body);
        if (payload && typeof payload === 'object' && !Array.isArray(payload) && payload.session === undefined) {
          return JSON.stringify({ ...payload, session: tag });
        }
      } catch { /* cuerpo no JSON: se envía tal cual */ }
      return body;
    };

    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function open(method, url, ...rest) {
      const next = rewrite(url);
      this.__jarvisTarget = String(next);
      return originalOpen.call(this, method, next, ...rest);
    };
    const originalSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function send(body) {
      return originalSend.call(this, tagJarvis(this.__jarvisTarget || '', body));
    };

    const originalFetch = window.fetch;
    window.fetch = (input, init) => {
      const target = typeof input === 'string' ? rewrite(input) : input;
      if (init && typeof init.body === 'string') {
        const url = typeof target === 'string' ? target : target?.url || '';
        init = { ...init, body: tagJarvis(url, init.body) };
      }
      return originalFetch(target, init);
    };
  }, { tag: session, apiBase: api });
}

async function main() {
  let auth;
  if (tokenInicial) {
    const usuario = usuarioInicial ? JSON.parse(usuarioInicial)
      : { id: 1, nombre: 'Usuario de verificación', email, rol: 'ADMIN' };
    auth = { token: tokenInicial, usuario };
  } else {
    const login = await fetch(api + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    auth = await login.json();
  }
  if (!auth.token) throw new Error('No se pudo iniciar sesión para la prueba visual.');
  token = auth.token;

  browser = await puppeteer.launch({
    executablePath: edge,
    headless: 'new',
    userDataDir: profileDir,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'],
  });

  for (const theme of ['daylight', 'slate', 'obsidian']) {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
      await checkTheme(theme, viewport, auth);
    }
  }

  await runE2E(auth);
}

async function checkTheme(theme, viewport, auth) {
  const page = await newPage();
  try {
    await injectSession(page);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.setViewport(viewport);
    // La sesión y el tema se inyectan antes de que React monte; de lo
    // contrario el efecto inicial de ThemeProvider sobrescribe el tema.
    await page.evaluateOnNewDocument((data) => {
      localStorage.setItem('documind_token', data.token);
      localStorage.setItem('documind_user', JSON.stringify(data.user));
      localStorage.setItem('documind_theme', data.theme);
    }, { token: auth.token, user: auth.usuario, theme });
    await page.goto(base + '/jarvis', { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise((resolve) => setTimeout(resolve, 600));
    const state = await page.evaluate(() => ({
      theme: document.documentElement.dataset.corpTheme,
      overflow: document.body.scrollWidth - window.innerWidth,
      text: document.body.innerText,
      buttons: document.querySelectorAll('button').length,
    }));
    const id = `A34 ${theme} ${viewport.width}x${viewport.height}`;
    check(`${id} tema aplicado`, state.theme === theme, state.theme);
    check(`${id} sin desbordamiento horizontal`, state.overflow <= 2, `${state.overflow}px`);
    check(`${id} contenido JARVIS visible`, /JARVIS/.test(state.text) && state.buttons > 8, `${state.buttons} botones`);
    check(`${id} sin errores de ejecución`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await page.screenshot({ path: path.join(shots, `jarvis-${theme}-${viewport.width}.png`), fullPage: false });
  } finally {
    try { await closeWithTimeout(() => page.close(), 3000); } catch { /* cierre global */ }
    openPages.delete(page);
  }
}

async function runE2E(auth) {
  // Recorrido E2E: el lenguaje natural debe convertirse en herramientas reales
  // y los controles visibles deben ejecutarse contra el backend, no simulados.
  const page = await newPage();
  try {
    await injectSession(page);
    const e2eErrors = [];
    page.on('pageerror', (error) => e2eErrors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') e2eErrors.push(message.text()); });
    await page.setViewport({ width: 1440, height: 900 });
    await page.evaluateOnNewDocument((data) => {
      localStorage.setItem('documind_token', data.token);
      localStorage.setItem('documind_user', JSON.stringify(data.user));
      localStorage.setItem('documind_theme', 'obsidian');
    }, { token: auth.token, user: auth.usuario });
    await page.goto(base + '/jarvis', { waitUntil: 'networkidle2', timeout: 30000 });

    const waitText = (needle, timeout = 20000) => page.waitForFunction(
      (value) => document.body.innerText.toLowerCase().includes(value.toLowerCase()), { timeout }, needle);
    const waitLastMessage = (needle, timeout = 20000) => page.waitForFunction((value) => {
      const items = [...document.querySelectorAll('article')];
      return items.length > 0 && items[items.length - 1].innerText.includes(value);
    }, { timeout }, needle);
    const clickButton = async (label) => {
      const found = await page.evaluate((text) => {
        const button = [...document.querySelectorAll('button')].find((item) => item.innerText.trim().includes(text));
        if (!button) return false;
        button.click();
        return true;
      }, label);
      if (!found) throw new Error(`No se encontró el botón «${label}».`);
    };
    const submit = async (text) => {
      await page.type('#jarvis-input', text);
      await page.click('button[aria-label="Enviar instrucción"]');
    };

    await page.waitForSelector('.jarvis-core', { timeout: 10000 });
    await waitText('RAM libre');
    check('A34 HUD con núcleo animado y telemetría real', (await page.$('.jarvis-core')) !== null);

    await submit('¿Qué puedes hacer?');
    await waitText('Mis capacidades reales son:');
    check('A04/A40 capacidades describen herramientas reales desde la UI',
      /Cámara de Windows/.test(await page.evaluate(() => document.body.innerText)));

    await submit('Abre la cámara');
    await waitLastMessage('Solo se abrió la aplicación');
    const afterOpen = await page.evaluate(() => document.body.innerText);
    check('A11 lenguaje natural abre la Cámara sin capturar dispositivo',
      /Abrir aplicación autorizada|desktop\.app\.open/.test(afterOpen) && !/Foto capturada|CÁMARA EN USO/.test(afterOpen));

    await submit('toma una foto');
    await waitText('Confirmación requerida');
    check('A11 la captura de cámara exige confirmación explícita',
      /Capturar una foto con la cámara local/.test(await page.evaluate(() => document.body.innerText)));
    await clickButton('Rechazar');
    await waitText('Acción rechazada');
    check('A11 rechazar la captura no activa el sensor',
      !/Foto capturada|CÁMARA EN USO/.test(await page.evaluate(() => document.body.innerText)));

    await clickButton('Límites de privacidad');
    await waitLastMessage('No puedo activar el sensor');
    check('A39 límites sensibles visibles y verificados', true);

    await submit('ir al dashboard');
    await page.waitForFunction(() => location.pathname === '/dashboard', { timeout: 15000 });
    check('A09 navegación autorizada ejecutada desde lenguaje natural', true);
    await page.goBack({ waitUntil: 'networkidle2' });
    await page.waitForSelector('#jarvis-input');

    await submit('busca información actualizada en Internet sobre PQRS');
    await waitText('Confirmación requerida');
    check('A27 confirmación visible antes de consulta externa',
      /Buscar en Internet/.test(await page.evaluate(() => document.body.innerText)));
    await clickButton('Rechazar');
    await waitText('Acción rechazada');
    check('A27 rechazo cancela la operación sin ejecutarla', true);

    await clickButton('Herramientas');
    await clickButton('Estado del PC');
    await waitText('RAM total');
    check('A12 botón de herramienta ejecuta telemetría real', true);

    await clickButton('Parada de emergencia');
    await waitText('Parada de emergencia activada');
    check('A29 parada de emergencia desde la UI', true);
    await clickButton('Restablecer');
    await waitText('Parada de emergencia restablecida');
    check('A29 restablecimiento desde la UI', true);
    check('A34 recorrido E2E sin errores de ejecución', e2eErrors.length === 0, e2eErrors.slice(0, 2).join(' | '));
    await page.screenshot({ path: path.join(shots, 'jarvis-e2e-final.png'), fullPage: false });
  } finally {
    try { await closeWithTimeout(() => page.close(), 3000); } catch { /* cierre global */ }
    openPages.delete(page);
  }
}

try {
  await main();
} catch (error) {
  console.error('Error de prueba visual:', error.message);
  process.exitCode = 1;
} finally {
  await closeBrowser();
  await cleanup();
  const failed = results.filter((item) => !item.ok);
  console.log(`\nResumen: ${results.length - failed.length}/${results.length} comprobaciones correctas. Capturas: ${shots}. Sesión: ${session}`);
  if (failed.length) {
    console.error('Fallos:', failed.map((item) => item.id).join(', '));
    process.exitCode = 1;
  }
}
