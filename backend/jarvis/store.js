import db from '../config/db.js';
import { ensure, JarvisError } from './policy.js';

export const DEFAULT_PREFERENCES = Object.freeze({
  language: 'es-CO',
  voice: '',
  rate: 1,
  volume: 1,
  wakeWord: false,
  autoSpeak: true,
  provider: 'auto',
  mode: 'supervised',
  compact: false,
});

const PROVIDERS = new Set(['auto', 'local', 'ollama', 'gemini']);
const MODES = new Set(['assistant', 'supervised', 'automation']);

let schemaPromise = null;

export async function ensureSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
  await db.query(`CREATE TABLE IF NOT EXISTS jarvis_preferences (
    user_id integer PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    settings jsonb NOT NULL DEFAULT '{}'
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS jarvis_turns (
    id bigserial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    prompt text NOT NULL,
    answer text NOT NULL,
    steps jsonb NOT NULL,
    provider text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS jarvis_turns_user ON jarvis_turns(user_id,id DESC)');
  await db.query(`CREATE TABLE IF NOT EXISTS jarvis_routines (
    id serial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    name varchar(80) NOT NULL,
    kind text NOT NULL CHECK(kind IN ('pqrs.pending','pqrs.sla')),
    minutes integer NOT NULL CHECK(minutes BETWEEN 15 AND 10080),
    enabled boolean NOT NULL DEFAULT false,
    next_run_at timestamptz NOT NULL,
    last_run_at timestamptz,
    last_result jsonb
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS jarvis_routines_due ON jarvis_routines(next_run_at) WHERE enabled');
  await db.query(`CREATE TABLE IF NOT EXISTS jarvis_routine_runs (
    id bigserial PRIMARY KEY,
    routine_id integer NOT NULL REFERENCES jarvis_routines(id) ON DELETE CASCADE,
    result jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS jarvis_runs_recent ON jarvis_routine_runs(routine_id,id DESC)');
  await db.query(`CREATE TABLE IF NOT EXISTS jarvis_events (
    id bigserial PRIMARY KEY,
    user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    run_id uuid,
    tool text NOT NULL,
    status text NOT NULL,
    detail jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS jarvis_events_user ON jarvis_events(user_id,id DESC)');
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

export async function databaseStatus(signal) {
  try {
    await Promise.race([
      db.query('SELECT 1 AS ok'),
      new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 2000);
        timer.unref?.();
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        }, { once: true });
      }),
    ]);
    return { available: true, detail: 'PostgreSQL disponible.' };
  } catch {
    return { available: false, detail: 'PostgreSQL no disponible.' };
  }
}

export async function getPreferences(userId) {
  const rows = await db.query('SELECT settings FROM jarvis_preferences WHERE user_id=$1', [userId]);
  const stored = rows[0]?.settings && typeof rows[0].settings === 'object' ? rows[0].settings : {};
  return { ...DEFAULT_PREFERENCES, ...stored };
}

function boundedNumber(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
}

export async function savePreferences(userId, input) {
  ensure(input && typeof input === 'object' && !Array.isArray(input), 400, 'Configuración inválida.');
  const current = await getPreferences(userId);
  const next = { ...current };
  if ('language' in input) {
    ensure(typeof input.language === 'string' && /^[a-z]{2}-[A-Z]{2}$/.test(input.language), 400, 'Idioma inválido.');
    next.language = input.language;
  }
  if ('voice' in input) {
    ensure(typeof input.voice === 'string' && input.voice.length <= 300, 400, 'Voz inválida.');
    next.voice = input.voice;
  }
  if ('rate' in input) next.rate = boundedNumber(input.rate, 0.5, 2, current.rate);
  if ('volume' in input) next.volume = boundedNumber(input.volume, 0, 1, current.volume);
  if ('wakeWord' in input) {
    ensure(typeof input.wakeWord === 'boolean', 400, 'Valor de activación inválido.');
    next.wakeWord = input.wakeWord;
  }
  if ('autoSpeak' in input) {
    ensure(typeof input.autoSpeak === 'boolean', 400, 'Valor de voz inválido.');
    next.autoSpeak = input.autoSpeak;
  }
  if ('compact' in input) {
    ensure(typeof input.compact === 'boolean', 400, 'Valor de vista inválido.');
    next.compact = input.compact;
  }
  if ('provider' in input) {
    ensure(PROVIDERS.has(input.provider), 400, 'Proveedor inválido.');
    next.provider = input.provider;
  }
  if ('mode' in input) {
    ensure(MODES.has(input.mode), 400, 'Modo de autonomía inválido.');
    next.mode = input.mode;
  }
  await db.query(
    `INSERT INTO jarvis_preferences(user_id,settings) VALUES($1,$2::jsonb)
     ON CONFLICT (user_id) DO UPDATE SET settings=EXCLUDED.settings
     RETURNING user_id`,
    [userId, JSON.stringify(next)]
  );
  return next;
}

export async function clearPreferences(userId) {
  await db.query('DELETE FROM jarvis_preferences WHERE user_id=$1', [userId]);
  return { ...DEFAULT_PREFERENCES };
}

export async function history(userId, limit = 20) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  return db.query(
    'SELECT id,prompt,answer,steps,provider,created_at FROM jarvis_turns WHERE user_id=$1 ORDER BY id DESC LIMIT $2',
    [userId, safeLimit]
  );
}

export async function recentConversation(userId, limit = 6) {
  const rows = await db.query(
    'SELECT prompt,answer FROM jarvis_turns WHERE user_id=$1 ORDER BY id DESC LIMIT $2',
    [userId, Math.min(Math.max(Number(limit) || 6, 1), 12)]
  );
  return rows.reverse().flatMap((row) => ([
    { role: 'user', content: row.prompt },
    { role: 'assistant', content: row.answer },
  ]));
}

export async function saveTurn({ userId, prompt, answer, steps, provider }) {
  const rows = await db.query(
    `INSERT INTO jarvis_turns(user_id,prompt,answer,steps,provider)
     VALUES($1,$2,$3,$4::jsonb,$5) RETURNING id,created_at`,
    [userId, prompt.slice(0, 4000), answer.slice(0, 20000), JSON.stringify(steps), provider]
  );
  return rows[0];
}

export async function audit({ userId, runId, tool, status, detail = {} }) {
  try {
    await db.query(
      'INSERT INTO jarvis_events(user_id,run_id,tool,status,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
      [userId, runId, tool.slice(0, 80), status.slice(0, 40), JSON.stringify(detail)]
    );
  } catch (error) {
    console.warn('[JARVIS] No se pudo registrar el evento de auditoría:', error.message);
  }
}

export async function auditHistory(userId, limit = 30) {
  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  return db.query(
    'SELECT id,run_id,tool,status,detail,created_at FROM jarvis_events WHERE user_id=$1 ORDER BY id DESC LIMIT $2',
    [userId, safeLimit]
  );
}

export function assertDatabase(error) {
  if (error instanceof JarvisError) throw error;
  if (['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', '28P01', '3D000'].includes(error?.code)) {
    throw new JarvisError(503, 'La base de datos de JARVIS no está disponible.');
  }
  throw error;
}
