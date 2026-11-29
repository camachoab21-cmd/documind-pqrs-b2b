export const ROLES = ['ADMIN','SUPERVISOR','AGENTE','LEGAL','FINANCIERO','RECLUTADOR'];
export const OPERATIONAL = ['SUPERVISOR','AGENTE'];
const DEPARTMENTS = {LEGAL:'Legal',FINANCIERO:'Financiero',RECLUTADOR:'Recursos Humanos'};
export function department(user) {
  return DEPARTMENTS[user.rol] || user.departamento || null;
}

export class JarvisError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function ensure(ok, status, message) {
  if (!ok) throw new JarvisError(status, message);
}
export function positiveId(raw) {
  ensure(/^[1-9]\d{0,9}$/.test(String(raw)) && Number(raw) <= 2147483647, 400, 'Identificador inválido.');
  return Number(raw);
}
export const normalize = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export function inputText(value, limit=2000) {
  ensure(typeof value === 'string' && value.trim().length > 0 && value.length <= limit, 400, 'Texto vacío o demasiado largo.');
  return value.trim();
}
export function safeMemory(text) {
  return text.replace(/\bBearer\s+[^\s]+/gi,'[credencial omitida]')
    .replace(/\b(?:eyJ[\w-]+\.[\w-]+\.[\w-]+|AIza[\w-]{20,}|sk-[\w-]{15,}|gh[pousr]_[\w-]{15,})/g,'[credencial omitida]')
    .replace(/((?:contrase[ñn]a|password|token|clave|api[_ -]?key|secret)\s*[:=]\s*)[^\s,;]+/gi,'$1[omitido]')
    .slice(0,4000);
}
