const BASE = process.env.BACKEND_URL || 'http://127.0.0.1:5000';
const email = process.env.JARVIS_DEMO_EMAIL || 'admin@documind.com';
const password = process.env.JARVIS_DEMO_PASSWORD;
if (!password) {
  console.error('Se requiere JARVIS_DEMO_PASSWORD; no se versionan credenciales.');
  process.exit(2);
}
const check = (id, ok, detalle = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detalle ? ' :: ' + detalle : ''}`); if (!ok) process.exitCode = 1; };
let token = null, routineId = null;

try {
  const login = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const datos = await login.json();
  check('login demo', login.status === 200, JSON.stringify({ status: login.status, rol: datos.usuario?.rol }));
  token = datos.token || datos.accessToken || datos.data?.token;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const listar = await fetch(BASE + '/api/jarvis/routines', { headers });
  const pre = await listar.json();
  check('GET /routines', listar.status === 200 && Array.isArray(pre.routines), JSON.stringify({ status: listar.status, n: pre.routines?.length }));

  const crear = await fetch(BASE + '/api/jarvis/routines', { method: 'POST', headers, body: JSON.stringify({ name: 'Verificación de entrega', kind: 'pqrs.pending', minutes: 15, enabled: false, confirmed: true }) });
  const creado = await crear.json();
  routineId = creado.routine?.id;
  check('POST /routines', crear.status === 201 && !!routineId, JSON.stringify({ status: crear.status, id: routineId }));

  const sinConfirmar = await fetch(BASE + `/api/jarvis/routines/${routineId}/run`, { method: 'POST', headers, body: JSON.stringify({}) });
  check('run sin confirmación rechazado', [400, 403, 409].includes(sinConfirmar.status), JSON.stringify({ status: sinConfirmar.status }));

  const ejecutar = await fetch(BASE + `/api/jarvis/routines/${routineId}/run`, { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) });
  const run = await ejecutar.json();
  check('run con confirmación ejecutado', ejecutar.status === 200 && !!run.run?.id, JSON.stringify({ status: ejecutar.status, result: run.run?.result }));

  const hist = await fetch(BASE + `/api/jarvis/routines/${routineId}/history`, { headers });
  const historial = await hist.json();
  check('GET /history registra ejecución', hist.status === 200 && (historial.runs || []).length >= 1, JSON.stringify({ status: hist.status, n: historial.runs?.length }));

  const borrarSin = await fetch(BASE + `/api/jarvis/routines/${routineId}`, { method: 'DELETE', headers, body: JSON.stringify({}) });
  check('delete sin confirmación rechazado', [400, 403, 409].includes(borrarSin.status), JSON.stringify({ status: borrarSin.status }));

  const borrar = await fetch(BASE + `/api/jarvis/routines/${routineId}`, { method: 'DELETE', headers, body: JSON.stringify({ confirmed: true }) });
  check('delete con confirmación', borrar.status === 200, JSON.stringify({ status: borrar.status }));
  routineId = null;
} catch (e) {
  check('Rutinas multi-paso', false, e.message);
} finally {
  if (token && routineId) {
    try {
      await fetch(BASE + `/api/jarvis/routines/${routineId}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ confirmed: true }) });
      console.log('Limpieza: rutina de prueba eliminada.');
    } catch (e) { console.log('Limpieza fallida:', e.message); process.exitCode = 1; }
  }
}
console.log('Recursos de prueba: ninguno (solo peticiones HTTP).');
