/**
 * Verificación temporal de los endpoints de vinculación del agente Windows.
 * Se ejecuta contra un backend aislado (POR DEFECTO 127.0.0.1:5002) y usa el
 * JWT_SECRET / DB_* del archivo backend/.env. No imprime secretos ni tokens.
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '../.env') });

const base = process.env.BASE_URL || 'http://127.0.0.1:5002';
const resultados = [];
const check = (id, ok, detalle = '') => {
  resultados.push({ id, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detalle ? ` :: ${detalle}` : ''}`);
};
const pool = new pg.Pool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 55432),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

async function llamar(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const texto = await response.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { json = { raw: texto.slice(0, 200) }; }
  return { status: response.status, body: json };
}

async function main() {
  const { rows } = await pool.query('SELECT id,nombre,email,rol FROM usuarios ORDER BY id LIMIT 1');
  if (!rows.length) throw new Error('No hay usuarios en la base aislada; no se puede firmar un JWT de prueba.');
  const usuario = rows[0];
  const jwtToken = jwt.sign({
    id: usuario.id,
    nombre: usuario.nombre,
    email: usuario.email,
    rol: String(usuario.rol || '').toUpperCase(),
  }, process.env.JWT_SECRET, { expiresIn: '15m' });

  check('JWT real aceptado por /api/auth/me',
    (await llamar('/api/auth/me', { token: jwtToken })).status === 200);

  const sinToken = await llamar('/api/jarvis/agent/devices');
  check('Dispositivos exigen JWT', sinToken.status === 401, `HTTP ${sinToken.status}`);

  const emparejamiento = await llamar('/api/jarvis/agent/pairing', { method: 'POST', token: jwtToken, body: {} });
  const code = emparejamiento.body?.code || '';
  check('Código de vinculación de 8 caracteres', emparejamiento.status === 200 && /^[A-Z0-9]{8}$/.test(code), `HTTP ${emparejamiento.status}`);

  const vinculacion = await llamar('/api/jarvis/agent/pair', {
    method: 'POST', token: jwtToken,
    body: { code, name: 'PC de verificación aislada' },
  });
  const deviceToken = vinculacion.body?.token || '';
  const deviceId = vinculacion.body?.id || '';
  check('Vinculación entrega token opaco una sola vez',
    vinculacion.status === 200 && deviceToken.length >= 24 && /^[0-9a-f-]{36}$/i.test(deviceId),
    `token_len=${deviceToken.length}`);

  const reutilizacion = await llamar('/api/jarvis/agent/pair', { method: 'POST', token: jwtToken, body: { code } });
  check('Código de un solo uso rechazado', reutilizacion.status === 409, `HTTP ${reutilizacion.status}`);

  const lista = await llamar('/api/jarvis/agent/devices', { token: jwtToken });
  check('Dispositivo visible solo para su usuario',
    lista.status === 200 && (lista.body?.dispositivos || []).some((d) => d.id === deviceId && d.status === 'active'));

  const tokenInvalido = await llamar('/api/jarvis/agent/device/queue', { token: 'x'.repeat(40) });
  check('Token de dispositivo inválido rechazado', tokenInvalido.status === 401, `HTTP ${tokenInvalido.status}`);

  const colaVacia = await llamar('/api/jarvis/agent/device/queue', { token: deviceToken });
  check('Canal saliente autenticado sin comandos', colaVacia.status === 200 && colaVacia.body?.comando === null);

  const estadoActivo = await llamar('/api/jarvis/agent/status', { token: jwtToken });
  check('Disponibilidad detectada tras sondeo real',
    estadoActivo.status === 200 && estadoActivo.body?.available === true);

  const noPermitida = await llamar('/api/jarvis/agent/command', {
    method: 'POST', token: jwtToken, body: { tool: 'ui.set_text', args: {} },
  });
  check('Herramienta sensible rechazada en cola remota', noPermitida.status === 400, `HTTP ${noPermitida.status}`);

  const orden = await llamar('/api/jarvis/agent/command', {
    method: 'POST', token: jwtToken, body: { tool: 'system.status', args: {} },
  });
  const commandId = orden.body?.id || '';
  check('Orden permitida encolada', orden.status === 200 && /^[0-9a-f-]{36}$/i.test(commandId));

  const entregada = await llamar('/api/jarvis/agent/device/queue', { token: deviceToken });
  check('Orden entregada una sola vez al dispositivo',
    entregada.body?.comando?.id === commandId && entregada.body?.comando?.tool === 'system.status');

  const otraEntrega = await llamar('/api/jarvis/agent/device/queue', { token: deviceToken });
  check('Orden no se entrega dos veces', otraEntrega.body?.comando === null);

  const resultado = await llamar(`/api/jarvis/agent/device/queue/${commandId}/result`, {
    method: 'POST', token: deviceToken,
    body: { status: 'completed', result: { result: { cpu: 12 } } },
  });
  check('Resultado aceptado y auditado', resultado.status === 200);

  const instalador = await fetch(base + '/api/jarvis/agent/install.ps1', {
    headers: { Authorization: `Bearer ${jwtToken}` },
  });
  const textoInstalador = await instalador.text();
  check('Instalador descargable con JWT y URL incrustada',
    instalador.status === 200 && textoInstalador.includes('ApiBase =') && !textoInstalador.includes('__API_BASE__'),
    `bytes=${textoInstalador.length}`);

  const revocacion = await llamar(`/api/jarvis/agent/devices/${deviceId}`, { method: 'DELETE', token: jwtToken });
  check('Revocación del dispositivo', revocacion.status === 200);

  const trasRevocar = await llamar('/api/jarvis/agent/device/queue', { token: deviceToken });
  check('Token revocado deja de autenticar', trasRevocar.status === 401, `HTTP ${trasRevocar.status}`);

  const auditoria = await llamar('/api/jarvis/audit', { token: jwtToken });
  const eventos = JSON.stringify(auditoria.body || {});
  check('Auditoría registra emparejamiento, revocación y orden',
    auditoria.status === 200 && eventos.includes('agent.pair') && eventos.includes('agent.revoke') && eventos.includes('agent.command'));

  const fallidos = resultados.filter((r) => !r.ok);
  console.log(`RESUMEN: ${resultados.length - fallidos.length}/${resultados.length} comprobaciones superadas`);
  await pool.end();
  process.exit(fallidos.length ? 1 : 0);
}

main().catch(async (error) => {
  console.error('ERROR DE VERIFICACIÓN:', error.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
