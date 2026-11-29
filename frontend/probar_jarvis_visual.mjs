/**
 * Prueba visual real de la página JARVIS con Microsoft Edge (puppeteer-core).
 * Requiere backend y frontend en marcha. No simula respuestas de la API.
 *
 *   EDGE_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" \
 *   node probar_jarvis_visual.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const base = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';
const api = process.env.BACKEND_URL || 'http://127.0.0.1:5000';
const edge = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const email = process.env.JARVIS_TEST_EMAIL || 'jarvis.prueba@documind.test';
const password = process.env.JARVIS_TEST_PASSWORD;
if (!password) {
  console.error('Defina JARVIS_TEST_PASSWORD antes de ejecutar la prueba visual.');
  process.exit(1);
}
const shots = process.env.SCREENSHOT_DIR || path.join(os.tmpdir(), 'opencode', 'jarvis-ui');
fs.mkdirSync(shots, { recursive: true });

const results = [];
function check(id, ok, detail = '') {
  results.push({ id, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail ? ` :: ${detail}` : ''}`);
}

const login = await fetch(api + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
const auth = await login.json();
if (!auth.token) throw new Error('No se pudo iniciar sesión para la prueba visual.');

const browser = await puppeteer.launch({
  executablePath: edge,
  headless: 'new',
  args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'],
});

try {
  for (const theme of ['daylight', 'slate', 'obsidian']) {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage();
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
      await page.close();
    }
  }
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\nResumen: ${results.length - failed.length}/${results.length} comprobaciones correctas. Capturas: ${shots}`);
if (failed.length) {
  console.error('Fallos:', failed.map((r) => r.id).join(', '));
  process.exitCode = 1;
}
