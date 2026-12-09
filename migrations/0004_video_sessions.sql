-- Online Görüşme (Teletıp) — Faz 1
-- video_session_status enum + video_sessions tablosu.
-- Idempotent: tekrar çalıştırmaya güvenli.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'video_session_status') THEN
    CREATE TYPE video_session_status AS ENUM (
      'planlandi', 'hasta_bekliyor', 'aktif', 'bitti', 'kacirildi', 'iptal'
    );
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS video_sessions (
  id                  serial PRIMARY KEY,
  tenant_id           integer NOT NULL DEFAULT 1 REFERENCES tenants(id),
  appointment_id      integer REFERENCES appointments(id) ON DELETE SET NULL,
  patient_id          integer NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id           integer REFERENCES doctors(id),
  created_by_id       integer REFERENCES users(id),
  room_name           varchar(80) NOT NULL UNIQUE,
  status              video_session_status NOT NULL DEFAULT 'planlandi',
  patient_token_hash  varchar(64) NOT NULL UNIQUE,
  scheduled_at        timestamptz,
  token_expires_at    timestamptz NOT NULL,
  joined_doctor_at    timestamptz,
  joined_patient_at   timestamptz,
  ended_at            timestamptz,
  center_id           integer REFERENCES centers(id),
  note                text,
  created_at          timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS video_sessions_status_idx       ON video_sessions (status);
CREATE INDEX IF NOT EXISTS video_sessions_patient_idx      ON video_sessions (patient_id);
CREATE INDEX IF NOT EXISTS video_sessions_appointment_idx  ON video_sessions (appointment_id);
CREATE INDEX IF NOT EXISTS video_sessions_scheduled_idx    ON video_sessions (scheduled_at);
