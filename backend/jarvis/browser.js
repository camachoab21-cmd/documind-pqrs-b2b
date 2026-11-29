import dns from 'node:dns/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JarvisError } from './policy.js';
import { isPublicIp } from './web.js';

const CANDIDATES = [
  process.env.JARVIS_BROWSER_EXECUTABLE,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

export function browserExecutable() {
  return CANDIDATES.find((candidate) => {
    try {
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  }) || null;
}

function validatePublicUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new JarvisError(400, 'La URL no es válida.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new JarvisError(400, 'Solo se permite HTTP o HTTPS.');
  if (url.username || url.password) throw new JarvisError(400, 'La URL no puede incluir credenciales.');
  if (url.port && !['80', '443'].includes(url.port)) throw new JarvisError(400, 'El puerto no está permitido.');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new JarvisError(400, 'El destino no es público.');
  }
  if (host === '169.254.169.254' || host === 'metadata.google.internal') throw new JarvisError(400, 'Destino de metadatos bloqueado.');
  return url;
}

async function assertPublicHost(url, cache) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (cache.has(host)) {
    if (!cache.get(host)) throw new JarvisError(400, 'El destino no es público.');
    return;
  }
  let publicHost = true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    publicHost = false;
  } else if (host === '169.254.169.254') {
    publicHost = false;
  } else {
    try {
      const addresses = await dns.lookup(host, { all: true });
      publicHost = addresses.length > 0 && addresses.every(({ address }) => isPublicIp(address));
    } catch {
      publicHost = false;
    }
  }
  cache.set(host, publicHost);
  if (!publicHost) throw new JarvisError(400, 'El destino resuelve a una red no pública.');
}

/**
 * Navegación real con un navegador aislado. Cada petición, incluidas las
 * subrecursos y redirecciones, se valida contra loopback/redes privadas.
 */
export async function openPublicPage(rawUrl, { signal, timeoutMs = 20000 } = {}) {
  const url = validatePublicUrl(rawUrl);
  const executablePath = browserExecutable();
  if (!executablePath) throw new JarvisError(503, 'No se encontró un navegador compatible instalado.');
  const { default: puppeteer } = await import('puppeteer-core');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-browser-'));
  const cache = new Map();
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath,
      headless: 'new',
      userDataDir: profile,
      defaultViewport: { width: 1280, height: 800 },
      args: ['--disable-extensions', '--no-first-run', '--disable-background-networking', '--disable-sync'],
    });
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', async (request) => {
      try {
        const requestUrl = new URL(request.url());
        if (!['http:', 'https:'].includes(requestUrl.protocol)) {
          if (requestUrl.protocol === 'about:') return request.continue();
          return request.abort('blockedbyclient');
        }
        await assertPublicHost(requestUrl, cache);
        request.continue();
      } catch {
        request.abort('blockedbyclient').catch(() => {});
      }
    });
    const abort = () => page.close().catch(() => {});
    signal?.addEventListener('abort', abort, { once: true });
    try {
      await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: timeoutMs });
      await new Promise((resolve) => setTimeout(resolve, 600));
      const result = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href]'))
          .map((anchor) => ({ text: (anchor.textContent || '').trim().slice(0, 120), href: anchor.href }))
          .filter((link) => /^https?:/i.test(link.href))
          .slice(0, 20);
        return {
          title: document.title.slice(0, 300),
          url: location.href,
          text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 8000),
          links,
        };
      });
      signal?.throwIfAborted();
      return { ...result, requestedUrl: url.toString(), navigated: result.url !== url.toString() };
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  } catch (error) {
    if (error instanceof JarvisError) throw error;
    if (signal?.aborted) throw new JarvisError(499, 'Navegación cancelada.');
    throw new JarvisError(502, 'El navegador no pudo completar la navegación: ' + (error.message || 'error desconocido'));
  } finally {
    await browser?.close().catch(() => {});
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 2 });
    } catch {
      // El perfil temporal se limpiará en el siguiente arranque del sistema.
    }
  }
}
