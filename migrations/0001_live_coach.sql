-- Canlı Koç tabloları — SADECE-EKLEME. Mevcut hiçbir tabloya/veriye dokunmaz.
-- call_qa_scores ile aynı tenant deseni + RLS.
BEGIN;

CREATE TABLE IF NOT EXISTS live_coach_sessions (
  id           serial PRIMARY KEY,
  call_log_id  integer REFERENCES call_logs(id) ON DELETE SET NULL,
  agent_name   text,
  source       varchar(32),
  status       varchar(16) NOT NULL DEFAULT 'active',
  transcript   text,
  started_at   timestamptz NOT NULL DEFAULT now(),
  ended_at     timestamptz,
  tenant_id    integer NOT NULL DEFAULT 1 REFERENCES tenants(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS live_coach_cues (
  id                serial PRIMARY KEY,
  session_id        integer NOT NULL REFERENCES live_coach_sessions(id) ON DELETE CASCADE,
  dimension         varchar(16),
  cue_text          text NOT NULL,
  transcript_chunk  text,
  source            varchar(16),
  at                timestamptz NOT NULL DEFAULT now(),
  tenant_id         integer NOT NULL DEFAULT 1 REFERENCES tenants(id),
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lcs_started ON live_coach_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_lcc_session ON live_coach_cues(session_id);

-- Mevcut tablolarla aynı tenant izolasyonu (RLS)
ALTER TABLE live_coach_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_coach_cues     ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON live_coach_sessions
  USING ((current_setting('app.current_tenant', true) = 'ALL') OR (tenant_id = NULLIF(NULLIF(current_setting('app.current_tenant', true), ''), 'ALL')::integer))
  WITH CHECK ((current_setting('app.current_tenant', true) = 'ALL') OR (tenant_id = NULLIF(NULLIF(current_setting('app.current_tenant', true), ''), 'ALL')::integer));

CREATE POLICY tenant_isolation ON live_coach_cues
  USING ((current_setting('app.current_tenant', true) = 'ALL') OR (tenant_id = NULLIF(NULLIF(current_setting('app.current_tenant', true), ''), 'ALL')::integer))
  WITH CHECK ((current_setting('app.current_tenant', true) = 'ALL') OR (tenant_id = NULLIF(NULLIF(current_setting('app.current_tenant', true), ''), 'ALL')::integer));

COMMIT;
