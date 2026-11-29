import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const catalog = 'https://api.us.socrata.com/api/catalog/v1';
const MAX_BYTES = 384 * 1024;
const MAX_REDIRECTS = 3;
const ALLOWED_TYPES = /^(text\/html|text\/plain|application\/json|application\/xml|text\/xml)\b/i;

function publicIpv4(address) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false;
  return true;
}

export function isPublicIp(address) {
  const family = net.isIP(address);
  if (family === 4) return publicIpv4(address);
  if (family !== 6) return false;
  const normalized = address.toLowerCase();
  if (normalized === '::' || normalized === '::1') return false;
  if (normalized.startsWith('::ffff:')) return isPublicIp(normalized.slice(7));
  if (/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(normalized)) return false;
  if (normalized.startsWith('2001:db8')) return false;
  if (normalized.startsWith('2001:0:')) return false;
  return true;
}

function validateUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('La URL no es válida.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Solo se permite HTTP o HTTPS.');
  if (url.username || url.password) throw new Error('La URL no puede incluir credenciales.');
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('El puerto no está permitido.');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    throw new Error('El destino no es público.');
  }
  if (net.isIP(host) && !isPublicIp(host)) throw new Error('El destino no es público.');
  return url;
}

function lookupPublic(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some(({ address }) => !isPublicIp(address))) {
      return callback(new Error('El destino resuelve a una red no pública.'));
    }
    if (options?.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function requestOnce(url, signal, timeoutMs) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(url, {
      method: 'GET',
      lookup: lookupPublic,
      headers: {
        Accept: 'text/html,application/json,text/plain;q=0.9',
        'User-Agent': 'DocuMind-JARVIS/1.0 (+https://localhost)',
      },
      timeout: timeoutMs,
    }, (response) => {
      const status = response.statusCode || 0;
      const location = response.headers.location;
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.resume();
        return resolve({ redirect: location });
      }
      if (status < 200 || status >= 300) {
        response.resume();
        return reject(new Error(`El servidor remoto respondió HTTP ${status}.`));
      }
      const type = String(response.headers['content-type'] || '');
      if (!ALLOWED_TYPES.test(type)) {
        response.resume();
        return reject(new Error('El contenido remoto no es texto legible.'));
      }
      const declared = Number(response.headers['content-length'] || 0);
      if (declared > MAX_BYTES) {
        response.destroy();
        return reject(new Error('La página supera el tamaño permitido.'));
      }
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          response.destroy(new Error('La página supera el tamaño permitido.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve({ status, type, body: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', reject);
    });
    const abort = () => request.destroy(new Error('Operación cancelada.'));
    signal?.addEventListener('abort', abort, { once: true });
    request.on('close', () => signal?.removeEventListener('abort', abort));
    request.on('timeout', () => request.destroy(new Error('El servidor remoto no respondió a tiempo.')));
    request.on('error', reject);
    request.end();
  });
}

export function readableText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Descarga una URL pública validando el destino real de cada conexión. El
 * `lookup` personalizado impide que una resolución DNS posterior redirija la
 * petición a loopback o redes privadas.
 */
export async function fetchPublicText(raw, { signal, timeoutMs = 8000 } = {}) {
  let url = validateUrl(raw);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const result = await requestOnce(url, signal, timeoutMs);
    if (result.redirect) {
      if (redirects === MAX_REDIRECTS) throw new Error('Demasiadas redirecciones.');
      url = validateUrl(new URL(result.redirect, url).toString());
      continue;
    }
    return { url: url.toString(), status: result.status, contentType: result.type, text: readableText(result.body) };
  }
  throw new Error('No se pudo completar la navegación.');
}

export async function searchPublic(query, signal) {
  if (typeof query !== 'string' || !query.trim() || query.length > 250) {
    throw new Error('La búsqueda pública requiere entre 1 y 250 caracteres.');
  }
  const url = new URL(catalog);
  url.search = new URLSearchParams({ search_context: 'www.datos.gov.co', q: query.trim(), limit: '5' });
  const page = await fetchPublicText(url.toString(), { signal, timeoutMs: 8000 });
  const { results } = JSON.parse(page.text);
  if (!Array.isArray(results)) throw new Error('Respuesta del catálogo no válida.');
  const sources = results.slice(0, 5).flatMap(({ resource }) => {
    if (!resource || !/^[a-z0-9]{4}-[a-z0-9]{4}$/.test(resource.id) || typeof resource.name !== 'string') return [];
    return [{
      title: resource.name.slice(0, 160),
      url: 'https://www.datos.gov.co/d/' + resource.id,
      excerpt: String(resource.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 400),
      source: 'Datos Abiertos Colombia',
      consultedAt: new Date().toISOString(),
    }];
  });
  return {
    sources,
    answer: sources.length
      ? sources.map((s, i) => `[${i + 1}] ${s.title}\n${s.excerpt}\n${s.url}`).join('\n\n')
      : 'El catálogo Datos Abiertos Colombia no devolvió resultados.',
  };
}
