import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const base = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';
const edge = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const email = process.env.JARVIS_DEMO_EMAIL || 'admin@documind.com';
const password = process.env.JARVIS_DEMO_PASSWORD;
if (!password) {
  console.error('Se requiere JARVIS_DEMO_PASSWORD en el entorno; la credencial no se almacena en el repositorio.');
  process.exit(2);
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-recuperacion-'));
let browser = null;
const checks = [];
const check = (id, ok, detail = '') => { checks.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ` :: ${detail}` : ''}`); };

try {
  browser = await puppeteer.launch({ executablePath: edge, headless: 'new', userDataDir: profile,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(base + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await page.waitForFunction(() => document.body.innerText.includes('API Operativa'), { timeout: 15000 });
  check('UI detecta API operativa', true);
  await page.type('#input-email', email);
  await page.type('#input-password', password);
  await page.click('#btn-login-submit');
  await page.waitForFunction(() => location.pathname === '/dashboard', { timeout: 20000 });
  check('Login real por formulario y redirección ADMIN a /dashboard', true);
  await page.goto(base + '/jarvis', { waitUntil: 'networkidle2', timeout: 30000 });
  await page.waitForSelector('.jarvis-core', { timeout: 15000 });
  check('JARVIS accesible con núcleo y HUD', true);
  const submit = async (texto) => { await page.type('#jarvis-input', texto); await page.click('button[aria-label="Enviar instrucción"]'); };
  const waitText = (t) => page.waitForFunction((v) => document.body.innerText.toLowerCase().includes(v.toLowerCase()), { timeout: 30000 }, t);
  await submit('¿Qué puedes hacer?');
  await waitText('Mis capacidades reales son:');
  check('Capacidades reales desde lenguaje natural', true);
  await submit('RAM libre del PC');
  await waitText('RAM total');
  check('Telemetría real del agente Windows', true);
} catch (e) {
  check('Flujo de recuperación UI', false, e.message);
} finally {
  if (browser) { try { await browser.close(); } catch { try { browser.process()?.kill('SIGKILL'); } catch {} } }
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  const fallos = checks.filter(c => !c.ok);
  console.log(`Resumen: ${checks.length - fallos.length}/${checks.length} comprobaciones UI correctas.`);
  if (fallos.length) process.exitCode = 1;
}
