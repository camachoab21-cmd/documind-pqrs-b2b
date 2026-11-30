import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import {
  autenticarDispositivo,
  crearCodigoVinculacion,
  encolarComando,
  estadoAgente,
  guardarResultado,
  installScript,
  listarDispositivos,
  revocarDispositivo,
  siguienteComando,
  vincularDispositivo,
} from '../jarvis/agentLink.js';

const envolver = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

async function deviceAuth(req, res, next) {
  try {
    const device = await autenticarDispositivo(req);
    if (!device) {
      return res.status(401).json({ ok: false, mensaje: 'Token de dispositivo inválido o revocado.' });
    }
    req.device = device;
    return next();
  } catch (error) {
    return next(error);
  }
}

const router = Router();
const dispositivo = Router();
dispositivo.use(deviceAuth);

// Canal saliente del agente: nunca escucha en Internet, solo consulta al gateway.
dispositivo.get('/queue', envolver(async (req, res) => {
  const comando = await siguienteComando(req.device);
  res.json({ ok: true, comando });
}));
dispositivo.post('/queue/:id/result', envolver(async (req, res) => {
  await guardarResultado(req.device, req);
  res.json({ ok: true });
}));
router.use('/device', dispositivo);

const usuario = Router();
usuario.use(authMiddleware);

usuario.post('/pairing', envolver(async (req, res) => {
  res.json({ ok: true, ...(await crearCodigoVinculacion(req)) });
}));
usuario.post('/pair', envolver(async (req, res) => {
  res.json({ ok: true, ...(await vincularDispositivo(req)) });
}));
usuario.get('/devices', envolver(async (req, res) => {
  res.json({ ok: true, dispositivos: await listarDispositivos(req) });
}));
usuario.delete('/devices/:id', envolver(async (req, res) => {
  res.json({ ok: true, ...(await revocarDispositivo(req)) });
}));
usuario.post('/command', envolver(async (req, res) => {
  res.json({ ok: true, ...(await encolarComando(req)) });
}));
usuario.get('/status', envolver(async (req, res) => {
  res.json({ ok: true, ...(await estadoAgente(req)) });
}));
usuario.get('/install.ps1', envolver(async (req, res) => {
  const base = `${req.protocol}://${req.get('host')}/api`;
  res.type('text/plain; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="install-jarvis-agent.ps1"');
  res.set('Cache-Control', 'no-store');
  res.send(installScript(base));
}));

router.use(usuario);

export default router;
