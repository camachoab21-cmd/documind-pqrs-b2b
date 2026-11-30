import crypto from 'node:crypto';
import { JarvisError } from './policy.js';

/**
 * Etiqueta de sesión de prueba. Es un dato de infraestructura, no una tool:
 * viaja como campo superior, nunca dentro de `args` ni en el manifiesto que ve
 * el modelo. El formato cerrado impide rutas, comandos o identificadores ajenos.
 */
const SESSION_PATTERN = /^jt_[0-9a-f]{8,32}$/;

export function sessionTag(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !SESSION_PATTERN.test(value)) {
    throw new JarvisError(400, 'Etiqueta de sesión de prueba inválida.');
  }
  return value;
}

/**
 * Etiqueta generada por el gateway para operaciones sensibles que no llegaron
 * con una etiqueta del llamador. Sigue siendo una sesión etiquetada: el agente
 * registra y libera bajo esta etiqueta, y el modelo nunca la ve.
 */
export function newSessionTag() {
  return `jt_${crypto.randomBytes(8).toString('hex')}`;
}
