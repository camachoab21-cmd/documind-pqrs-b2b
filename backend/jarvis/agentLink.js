import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'url';
import db from '../config/db.js';
import { getSecret } from '../utils/secrets.js';
import { ensure, JarvisError } from './policy.js';

/**
 * Vinculación segura del agente Windows con la cuenta autenticada.
 * El agente nunca expone su servicio local a Internet: establece una conexión
 * saliente HTTPS al gateway y presenta un token de dispositivo revocable.
 */

const HERRAMIENTAS_PERMITIDAS = new Set([
  'system.status',
  'app.list',
  'app.open',
  'app.focus',
  'files.search',
  'ui.inspect',
]);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function secreto() {
  const dedicado = process.env.AGENT_LINK_SECRET;
  if (dedicado && dedicado.trim().length >= 16) return dedicado.trim();
  return getSecret('JWT_SECRET');
}

function mac(valor) {
  return crypto.createHmac('sha256', secreto()).update(valor).digest('hex');
}

function tokenOpaco(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

let schemaPromise = null;

export async function ensureAgentSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await db.query('CREATE TABLE IF NOT EXISTS jarvis_agent_pairing (code_hash varchar(64) PRIMARY KEY, user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())');
      await db.query('CREATE TABLE IF NOT EXISTS jarvis_agent_devices (id uuid PRIMARY KEY, user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, name varchar(80) NOT NULL, token_hash varchar(64) NOT NULL UNIQUE, status varchar(16) NOT NULL DEFAULT \'active\' CHECK(status IN (\'active\',\'revoked\')), last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz)');
      await db.query('CREATE INDEX IF NOT EXISTS jarvis_agent_devices_user ON jarvis_agent_devices(user_id,status)');
      await db.query('CREATE TABLE IF NOT EXISTS jarvis_agent_commands (id uuid PRIMARY KEY, device_id uuid NOT NULL REFERENCES jarvis_agent_devices(id) ON DELETE CASCADE, user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, tool varchar(80) NOT NULL, args jsonb NOT NULL DEFAULT \'{}\'::jsonb, status varchar(16) NOT NULL DEFAULT \'queued\' CHECK(status IN (\'queued\',\'delivered\',\'completed\',\'failed\')), result jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())');
      await db.query('CREATE INDEX IF NOT EXISTS jarvis_agent_commands_next ON jarvis_agent_commands(device_id,status,created_at)');
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

function userIdDe(req) {
  const id = Number(req.user?.id);
  ensure(Number.isInteger(id) && id > 0, 401, 'La sesión no incluye una identidad válida.');
  return id;
}

export async function crearCodigoVinculacion(req) {
  await ensureAgentSchema();
  const userId = userIdDe(req);
  const code = crypto.randomBytes(6).toString('base64url').toUpperCase().replace(/[-_]/g, 'X').slice(0, 8);
  await db.query('DELETE FROM jarvis_agent_pairing WHERE user_id = $1 AND (expires_at < now() OR used_at IS NOT NULL)', [userId]);
  // RETURNING explícito: el adaptador DB añade "RETURNING id" a los INSERT sin
  // cláusula RETURNING, y esta tabla no tiene columna id (su PK es code_hash).
  await db.query('INSERT INTO jarvis_agent_pairing (code_hash,user_id,expires_at) VALUES ($1,$2,now() + interval \'10 minutes\') RETURNING code_hash', [mac(code), userId]);
  return { code, expiresInSeconds: 600 };
}

export async function vincularDispositivo(req) {
  await ensureAgentSchema();
  const userId = userIdDe(req);
  const code = String(req.body?.code || '').trim().toUpperCase();
  const name = String(req.body?.name || 'Este computador').trim().slice(0, 80) || 'Este computador';
  ensure(/^[A-Z0-9]{8}$/.test(code), 400, 'El código de vinculación debe tener 8 caracteres.');
  const filas = await db.query(
    'UPDATE jarvis_agent_pairing SET used_at = now() WHERE code_hash = $1 AND user_id = $2 AND used_at IS NULL AND expires_at > now() RETURNING user_id',
    [mac(code), userId]
  );
  ensure(filas.length === 1, 409, 'El código no es válido, ya se usó o expiró. Solicita uno nuevo.');
  const deviceId = crypto.randomUUID();
  const token = tokenOpaco();
  await db.query('INSERT INTO jarvis_agent_devices (id,user_id,name,token_hash) VALUES ($1,$2,$3,$4)', [deviceId, userId, name, mac(token)]);
  await db.query('INSERT INTO jarvis_events (user_id,tool,status,detail) VALUES ($1,$2,$3,$4)', [userId, 'agent.pair', 'completed', { deviceId, name }]);
  // El token se entrega una sola vez: solo se persiste su HMAC.
  return { id: deviceId, name, token };
}

export async function listarDispositivos(req) {
  await ensureAgentSchema();
  const userId = userIdDe(req);
  const filas = await db.query('SELECT id,name,status,last_seen_at,created_at,revoked_at FROM jarvis_agent_devices WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
  return filas.map((fila) => ({
    id: fila.id,
    name: fila.name,
    status: fila.status,
    lastSeenAt: fila.last_seen_at,
    createdAt: fila.created_at,
    revokedAt: fila.revoked_at,
  }));
}

export async function revocarDispositivo(req) {
  await ensureAgentSchema();
  const userId = userIdDe(req);
  const deviceId = String(req.params?.id || '');
  ensure(/^[0-9a-f-]{36}$/i.test(deviceId), 400, 'Identificador de dispositivo no válido.');
  const filas = await db.query("UPDATE jarvis_agent_devices SET status = 'revoked', revoked_at = now() WHERE id = $1 AND user_id = $2 AND status = 'active' RETURNING id", [deviceId, userId]);
  ensure(filas.length === 1, 404, 'No se encontró un dispositivo activo con ese identificador.');
  await db.query('INSERT INTO jarvis_events (user_id,tool,status,detail) VALUES ($1,$2,$3,$4)', [userId, 'agent.revoke', 'completed', { deviceId }]);
  return { ok: true, id: deviceId };
}

export async function autenticarDispositivo(req) {
  await ensureAgentSchema();
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (token.length < 24) return null;
  // La latencia se actualiza como máximo cada 30 s: el sondeo del agente no
  // debe convertirse en una carga de escrituras continua sobre PostgreSQL.
  const filas = await db.query(
    `UPDATE jarvis_agent_devices SET last_seen_at = now()
     WHERE token_hash = $1 AND status = 'active'
       AND (last_seen_at IS NULL OR last_seen_at < now() - interval '30 seconds')
     RETURNING id,user_id,name`,
    [mac(token)]
  );
  if (!filas.length) {
    const vigentes = await db.query("SELECT id,user_id,name FROM jarvis_agent_devices WHERE token_hash = $1 AND status = 'active'", [mac(token)]);
    return vigentes.length ? { id: vigentes[0].id, userId: vigentes[0].user_id, name: vigentes[0].name } : null;
  }
  if (!filas.length) return null;
  return { id: filas[0].id, userId: filas[0].user_id, name: filas[0].name };
}

export async function encolarComando(req) {
  await ensureAgentSchema();
  const userId = userIdDe(req);
  const tool = String(req.body?.tool || '');
  const args = req.body?.args ?? {};
  ensure(HERRAMIENTAS_PERMITIDAS.has(tool), 400, 'Herramienta no permitida para ejecución remota.');
  ensure(args && typeof args === 'object' && !Array.isArray(args), 400, 'Los argumentos deben ser un objeto.');
  const activos = await db.query("SELECT id FROM jarvis_agent_devices WHERE user_id = $1 AND status = 'active' ORDER BY last_seen_at DESC NULLS LAST LIMIT 1", [userId]);
  ensure(activos.length === 1, 503, 'No tienes un agente Windows vinculado y activo.');
  const id = crypto.randomUUID();
  await db.query('INSERT INTO jarvis_agent_commands (id,device_id,user_id,tool,args) VALUES ($1,$2,$3,$4,$5)', [id, activos[0].id, userId, tool, JSON.stringify(args)]);
  await db.query('INSERT INTO jarvis_events (user_id,tool,status,detail) VALUES ($1,$2,$3,$4)', [userId, 'agent.command', 'pending', { id, tool, deviceId: activos[0].id }]);
  return { id, tool, status: 'queued' };
}

export async function siguienteComando(device) {
  await ensureAgentSchema();
  const filas = await db.query(
    `UPDATE jarvis_agent_commands AS c SET status = 'delivered', updated_at = now()
     WHERE c.id = (
       SELECT id FROM jarvis_agent_commands
       WHERE device_id = $1 AND status = 'queued' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
     ) RETURNING id,tool,args`,
    [device.id]
  );
  if (!filas.length) return null;
  return { id: filas[0].id, tool: filas[0].tool, args: filas[0].args || {} };
}

export async function guardarResultado(device, req) {
  await ensureAgentSchema();
  const id = String(req.params?.id || '');
  const status = String(req.body?.status || '');
  ensure(/^[0-9a-f-]{36}$/i.test(id), 400, 'Identificador de comando no válido.');
  ensure(['completed', 'failed'].includes(status), 400, 'Estado de resultado no válido.');
  const resultado = req.body?.result ?? {};
  ensure(resultado && typeof resultado === 'object' && !Array.isArray(resultado), 400, 'El resultado debe ser un objeto.');
  const filas = await db.query("UPDATE jarvis_agent_commands SET status = $1, result = $2, updated_at = now() WHERE id = $3 AND device_id = $4 AND status = 'delivered' RETURNING id,tool", [status, JSON.stringify(resultado), id, device.id]);
  ensure(filas.length === 1, 404, 'Comando no encontrado, ya respondido o no pertenece a este dispositivo.');
  await db.query('INSERT INTO jarvis_events (user_id,tool,status,detail) VALUES ($1,$2,$3,$4)', [device.userId, 'agent.command', status, { id, tool: filas[0].tool }]);
  return { ok: true };
}

export async function estadoAgente(req) {
  await ensureAgentSchema();
  const userId = userIdDe(req);
  const filas = await db.query("SELECT id,name,status,last_seen_at FROM jarvis_agent_devices WHERE user_id = $1 AND status = 'active' AND last_seen_at > now() - interval '2 minutes' ORDER BY last_seen_at DESC LIMIT 1", [userId]);
  return { available: filas.length === 1, device: filas[0] || null };
}

export function installScript(apiBase) {
  const archivo = path.join(__dirname, '../../desktop/install_agent.ps1');
  let contenido;
  try {
    contenido = fs.readFileSync(archivo, 'utf8');
  } catch {
    throw new JarvisError(404, 'El instalador del agente no está disponible en este despliegue.');
  }
  try {
    const url = new URL(apiBase);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('protocolo');
    return contenido.replaceAll('__API_BASE__', url.origin.replace(/\/$/, ''));
  } catch {
    throw new JarvisError(500, 'La URL pública de la API no es válida.');
  }
}

export { HERRAMIENTAS_PERMITIDAS };
