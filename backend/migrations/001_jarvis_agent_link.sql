-- Migración idempotente: vinculación segura del agente Windows de JARVIS.
-- Aplica a PostgreSQL (mismo motor que usa DocuMind/PQRS en producción).
-- No elimina ni modifica datos existentes; puede ejecutarse varias veces.
-- En desarrollo, backend/jarvis/agentLink.js crea el mismo esquema de forma
-- automática. En producción se recomienda aplicar este archivo explícitamente.

CREATE TABLE IF NOT EXISTS jarvis_agent_pairing (
  code_hash varchar(64) PRIMARY KEY,
  user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jarvis_agent_devices (
  id uuid PRIMARY KEY,
  user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  token_hash varchar(64) NOT NULL UNIQUE,
  status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS jarvis_agent_devices_user
  ON jarvis_agent_devices (user_id, status);

CREATE TABLE IF NOT EXISTS jarvis_agent_commands (
  id uuid PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES jarvis_agent_devices(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tool varchar(80) NOT NULL,
  args jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(16) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'delivered', 'completed', 'failed')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS jarvis_agent_commands_next
  ON jarvis_agent_commands (device_id, status, created_at);

-- Verificación rápida tras aplicar la migración:
-- SELECT tablename FROM pg_tables WHERE tablename LIKE 'jarvis_agent_%';
