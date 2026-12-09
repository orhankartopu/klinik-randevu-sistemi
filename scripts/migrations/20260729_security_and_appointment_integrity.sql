BEGIN;

CREATE TABLE IF NOT EXISTS login_attempts (
  id serial PRIMARY KEY,
  identifier_hash varchar(64) NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS login_attempts_identifier_time_idx
  ON login_attempts (identifier_hash, attempted_at);

-- Eski tarihli içe aktarılmış çakışmaları etkilemeden bu sürümden sonraki
-- aktif doktor slotlarının tekil olmasını garanti eder.
CREATE UNIQUE INDEX IF NOT EXISTS appointments_active_doctor_slot_uq
  ON appointments (doctor_id, date, time)
  WHERE doctor_id IS NOT NULL
    AND status <> 'iptal'
    AND date >= DATE '2026-07-29';

COMMIT;
