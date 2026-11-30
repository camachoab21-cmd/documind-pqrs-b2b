const BASE = process.env.BACKEND_URL || 'http://127.0.0.1:5000';
const email = process.env.JARVIS_DEMO_EMAIL || 'admin@documind.com';
const password = process.env.JARVIS_DEMO_PASSWORD;
if (!password) {
  console.error('Se requiere JARVIS_DEMO_PASSWORD; no se versionan credenciales.');
  process.exit(2);
}
const session = 'jt_cc11dd22ee33ff44';
const check = (id, ok, detalle = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detalle ? ' :: ' + detalle : ''}`); if (!ok) process.exitCode = 1; };
let token = null, confirmationId = null, archivo = null;
try {
  const login = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const datos = await login.json();
  check('login demo', login.status === 200, JSON.stringify({ status: login.status, rol: datos.usuario?.rol }));
  token = datos.token;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const pre = await fetch(BASE + '/api/jarvis/tool/camera.capture', { method: 'POST', headers, body: JSON.stringify({ args: {}, session }) });
  const solicitud = await pre.json();
  confirmationId = solicitud.confirmation?.id || solicitud.confirmationId;
  check('sin confirmar devuelve 202 con id de un solo uso', pre.status === 202 && !!confirmationId, JSON.stringify({ status: pre.status }));

  const sin = await fetch(BASE + '/api/jarvis/tool/camera.capture', { method: 'POST', headers, body: JSON.stringify({ args: {}, session }) });
  check('solicitudes sin confirmar no activan la camara', sin.status === 202 && !sin.data?.archivo, JSON.stringify({ status: sin.status }));

  const captura = await fetch(BASE + '/api/jarvis/tool/camera.capture', { method: 'POST', headers, body: JSON.stringify({ args: {}, session, confirmationId }) });
  const resultado = await captura.json();
  archivo = resultado.data?.archivo || resultado.result?.archivo || null;
  check('captura confirmada ejecuta', captura.status === 200 && resultado.status === 'completed', JSON.stringify({ status: captura.status, estado: resultado.status }));
  check('devuelve imagen real en directorio autorizado',
    !!archivo && /documind-jarvis[\\/]camera[\\/]jt_[0-9a-f]{8,32}_.+\.jpg$/i.test(archivo), String(archivo));
  check('indicador visible cerrado y sin grabacion', /Indicador: cerrado/.test(resultado.summary || '') && /No se grab[óo] video ni audio/.test(resultado.summary || ''));

  const replay = await fetch(BASE + '/api/jarvis/tool/camera.capture', { method: 'POST', headers, body: JSON.stringify({ args: {}, session, confirmationId }) });
  check('confirmacion no reutilizable', replay.status === 409, JSON.stringify({ status: replay.status }));
} catch (e) {
  check('Flujo de camara', false, e.message);
} finally {
  if (token) {
    try {
      await fetch(BASE + '/api/jarvis/session/cleanup', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ session }) });
      console.log('Limpieza de sesion: ejecutada.');
    } catch (e) { console.log('Limpieza fallida:', e.message); process.exitCode = 1; }
  }
}
console.log('Nota: la imagen capturada se elimina manualmente para no conservar fotos del entorno del usuario.');
if (archivo) console.log('ARCHIVO=' + archivo);
