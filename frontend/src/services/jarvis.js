import api from './api';

const root = '/jarvis';
const data = (promise) => promise.then((response) => response.data);
export const jarvis = {
  status: (signal) => data(api.get(root + '/status', { signal, timeout: 15000 })),
  history: (signal) => data(api.get(root + '/history', { signal, timeout: 12000 })),
  run: (body, signal) => data(api.post(root + '/run', body, { signal, timeout: 200000 })),
  runTool: (tool, body) => data(api.post(root + '/tool/' + encodeURIComponent(tool), body, { timeout: 200000 })),
  emergencyStop: () => data(api.post(root + '/stop', {}, { timeout: 15000 })),
  resume: () => data(api.post(root + '/resume', {}, { timeout: 15000 })),
  cancel: () => data(api.post(root + '/cancel', {}, { timeout: 15000 })),
  audit: (signal) => data(api.get(root + '/audit', { signal, timeout: 12000 })),
  preferences: (signal) => data(api.get(root + '/preferences', { signal, timeout: 12000 })),
  savePreferences: (body) => data(api.put(root + '/preferences', body)),
  clearPreferences: () => data(api.delete(root + '/preferences')),
  routines: (signal) => data(api.get(root + '/routines', { signal, timeout: 12000 })),
  createRoutine: (body) => data(api.post(root + '/routines', body)),
  editRoutine: (id, body) => data(api.put(root + '/routines/' + encodeURIComponent(id), body)),
  deleteRoutine: (id) => data(api.delete(root + '/routines/' + encodeURIComponent(id), { data: { confirmed: true } })),
  runRoutine: (id) => data(api.post(root + '/routines/' + encodeURIComponent(id) + '/run', { confirmed: true }, { timeout: 95000 })),
  routineHistory: (id, signal) => data(api.get(root + '/routines/' + encodeURIComponent(id) + '/history', { signal })),
  agentPairing: () => data(api.post(root + '/agent/pairing', {})),
  agentPair: (body) => data(api.post(root + '/agent/pair', body)),
  agentDevices: () => data(api.get(root + '/agent/devices')),
  agentRevoke: (id) => data(api.delete(root + '/agent/devices/' + encodeURIComponent(id))),
  agentStatus: () => data(api.get(root + '/agent/status')),
  agentCommand: (body) => data(api.post(root + '/agent/command', body)),
  agentInstaller: () => api.get(root + '/agent/install.ps1', { responseType: 'blob' }),
};

export const messageFor = (err) => err?.response?.data?.mensaje || (err?.code === 'ECONNABORTED'
  ? 'Se agotó el tiempo de espera. Consulta la actividad antes de repetir la operación.'
  : 'No se pudo contactar con JARVIS. Comprueba tu conexión.');

export function downloadIntent(tool) {
  const intents = {
    'system.status': { version: 1, tool: 'system.status', args: {} },
    'app.open': { version: 1, tool: 'app.open', args: { app: 'calculator' } },
  };
  if (!Object.hasOwn(intents, tool)) return;
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify(intents[tool], null, 2)], { type: 'application/json' }));
  link.href = url;
  link.download = 'jarvis-' + tool.replace('.', '-') + '.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
