import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const base = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';
const edge = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const raw = process.env.JARVIS_DEMO_USERS_JSON;
if (!raw) {
  console.error('Se requiere JARVIS_DEMO_USERS_JSON con los cinco usuarios demo; no se versionan credenciales.');
  process.exit(2);
}
const usuarios = JSON.parse(raw);
const destinos = { ADMIN: '/dashboard', SUPERVISOR: '/pqrs', AGENTE: '/pqrs', LEGAL: '/ingesta', FINANCIERO: '/ingesta', RECLUTADOR: '/ingesta' };
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-roles-'));
let browser = null;
const checks = [];
const check = (id, ok, detalle = '') => { checks.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detalle ? ` :: ${detalle}` : ''}`); };

try {
  browser = await puppeteer.launch({ executablePath: edge, headless: 'new', userDataDir: profile,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-extensions'] });
  for (const u of usuarios) {
    const contexto = await browser.createBrowserContext();
    try {
      const page = await contexto.newPage();
      await page.setViewport({ width: 1280, height: 800 });
      await page.goto(base + '/login', { waitUntil: 'networkidle2', timeout: 30000 });
      await page.waitForFunction(() => document.body.innerText.includes('API Operativa'), { timeout: 15000 });
      check(`${u.email}: API operativa`, true);
      await page.type('#input-email', u.email);
      await page.type('#input-password', u.password);
      await page.click('#btn-login-submit');
      await page.waitForFunction((d) => location.pathname === d, { timeout: 20000 }, destinos[u.rol]);
      check(`${u.email}: login y destino ${destinos[u.rol]}`, true);
      const perfil = await page.evaluate(async () => {
        const token = localStorage.getItem('documind_token');
        const r = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
        const data = await r.json();
        return { status: r.status, rol: data.usuario?.rol || data.rol || data.user?.rol };
      });
      check(`${u.email}: /api/auth/me rol ${u.rol}`, perfil.status === 200 && perfil.rol === u.rol, JSON.stringify(perfil));
      await page.goto(base + '/jarvis', { waitUntil: 'networkidle2', timeout: 30000 });
      await page.waitForSelector('.jarvis-core', { timeout: 15000 });
      check(`${u.email}: acceso a JARVIS`, true);
      if (u.rol !== 'ADMIN') {
        await page.goto(base + '/dashboard', { waitUntil: 'networkidle2', timeout: 30000 });
        await page.waitForFunction(() => document.body.innerText.includes('Acceso Denegado'), { timeout: 15000 });
        check(`${u.email}: /dashboard denegado por RBAC`, true);
      }
    } finally {
      await contexto.close().catch(() => {});
    }
  }
} catch (e) {
  check('Verificación de cinco roles', false, e.message);
} finally {
  if (browser) { try { await browser.close(); } catch { try { browser.process()?.kill('SIGKILL'); } catch {} } }
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  const fallos = checks.filter((ok) => !ok).length;
  console.log(`Resumen: ${checks.length - fallos}/${checks.length} comprobaciones correctas.`);
  if (fallos) process.exitCode = 1;
}
