BEGIN;
CREATE TABLE IF NOT EXISTS jarvis_preferences (
  user_id integer PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  settings jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS jarvis_turns (
  id bigserial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  prompt text NOT NULL,
  answer text NOT NULL,
  steps jsonb NOT NULL,
  provider text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jarvis_turns_user ON jarvis_turns(user_id,id DESC);
CREATE TABLE IF NOT EXISTS jarvis_routines (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  name varchar(80) NOT NULL,
  kind text NOT NULL CHECK(kind IN ('pqrs.pending','pqrs.sla')),
  minutes integer NOT NULL CHECK(minutes BETWEEN 15 AND 10080),
  enabled boolean NOT NULL DEFAULT false,
  next_run_at timestamptz NOT NULL,
  last_run_at timestamptz,
  last_result jsonb
);
CREATE INDEX IF NOT EXISTS jarvis_routines_due ON jarvis_routines(next_run_at) WHERE enabled;
CREATE TABLE IF NOT EXISTS jarvis_routine_runs (
  id bigserial PRIMARY KEY,
  routine_id integer NOT NULL REFERENCES jarvis_routines(id) ON DELETE CASCADE,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jarvis_runs_recent ON jarvis_routine_runs(routine_id,id DESC);
CREATE TABLE IF NOT EXISTS jarvis_events (
  id bigserial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  run_id uuid,
  tool text NOT NULL,
  status text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jarvis_events_user ON jarvis_events(user_id,id DESC);
COMMIT;
