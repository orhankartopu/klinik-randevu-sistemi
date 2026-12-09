-- AI Faz 1 "Çağrı → Aksiyon": versiyonlu, eklemeli, geriye uyumlu.
-- Bu migration YALNIZCA yeni tablo ekler; mevcut call_logs/interviews'a DOKUNMAZ
-- (büyük tabloda lock/rewrite yok). Feature OFF iken sistem davranışı değişmez.
-- NOT: bu migration henüz HİÇBİR ortama uygulanmadı → Faz C alanları aynı dosyaya eklendi.
BEGIN;

CREATE TABLE IF NOT EXISTS call_ai_suggestions (
  id                          serial PRIMARY KEY,
  call_log_id                 integer NOT NULL REFERENCES call_logs(id) ON DELETE CASCADE,
  patient_id                  integer REFERENCES patients(id) ON DELETE SET NULL,

  generation_version          integer NOT NULL DEFAULT 1,
  generation_status           varchar(20) NOT NULL DEFAULT 'queued',
  review_status               varchar(20) NOT NULL DEFAULT 'pending',
  gate                        varchar(16),

  -- AI çıkarımı (ham/doğrulanmış) — GÜVENİLMEZ tarafın kaydı
  summary                     text,
  detected_language           varchar(8),
  treatment_raw               text,
  conversation_status         varchar(16),
  primary_objection           varchar(16),
  secondary_objections        jsonb,
  facts                       jsonb,
  ai_candidate_action         jsonb,
  confidence_overall          double precision,
  confidence_action           double precision,
  evidence                    jsonb,
  review_flags                jsonb,
  raw_structured_output       jsonb,
  invalid_reason              text,

  -- Politika motoru çıktısı (güvenli/uygulanabilir) — AI önerisinden AYRI
  treatment_id                integer REFERENCES treatments(id),
  normalized_suggested_action jsonb,
  policy_notes                jsonb,

  -- Süperadminin GERÇEKTEN uyguladığı aksiyon — öneriden AYRI alan (Faz D)
  applied_action              jsonb,
  applied_entity_type         varchar(20),
  applied_entity_id           integer,
  edited_before_apply         boolean NOT NULL DEFAULT false,
  dismiss_reason              varchar(32),
  dismiss_note                text,

  -- Provenance / ölçüm
  model_provider              varchar(20),
  model_name                  varchar(60),
  prompt_version              varchar(40),
  schema_version              varchar(16),
  input_tokens                integer,
  output_tokens               integer,
  stt_seconds                 integer,
  estimated_cost_usd          double precision,
  latency_ms                  integer,

  -- Faz C: üretim/idempotency/versiyonlama/retry
  input_hash                  varchar(64),   -- SHA-256(redactedTranscript) — ham metin DEĞİL
  redaction_version           varchar(20),
  attempts                    integer NOT NULL DEFAULT 0,
  last_error_code             varchar(40),
  claimed_at                  timestamp,      -- lease/stale-recovery için

  -- İnceleme (Faz D)
  reviewed_by                 integer REFERENCES users(id),
  reviewed_at                 timestamp,
  applied_by                  integer REFERENCES users(id),
  applied_at                  timestamp,
  idempotency_key             varchar(80),
  superseded_at               timestamp,
  created_at                  timestamp NOT NULL DEFAULT now()
);

-- Sorgu/işçi kuyruğu indeksleri
CREATE INDEX IF NOT EXISTS cas_call_log_idx      ON call_ai_suggestions (call_log_id);
CREATE INDEX IF NOT EXISTS cas_patient_idx       ON call_ai_suggestions (patient_id);
CREATE INDEX IF NOT EXISTS cas_gen_status_idx    ON call_ai_suggestions (generation_status);
CREATE INDEX IF NOT EXISTS cas_review_status_idx ON call_ai_suggestions (review_status);
CREATE INDEX IF NOT EXISTS cas_status_claimed_idx ON call_ai_suggestions (generation_status, claimed_at);
CREATE INDEX IF NOT EXISTS cas_created_idx        ON call_ai_suggestions (created_at);

-- Bir çağrı için AYNI ANDA en fazla BİR "güncel" öneri (concurrency + versiyonlama)
CREATE UNIQUE INDEX IF NOT EXISTS cas_one_current_per_call
  ON call_ai_suggestions (call_log_id) WHERE superseded_at IS NULL;

-- Aynı üretimin tekrarını engelle
CREATE UNIQUE INDEX IF NOT EXISTS cas_call_version_uq
  ON call_ai_suggestions (call_log_id, generation_version);

-- Tek-tık uygula idempotency (Faz D)
CREATE UNIQUE INDEX IF NOT EXISTS cas_idempotency_uq
  ON call_ai_suggestions (idempotency_key) WHERE idempotency_key IS NOT NULL;

COMMIT;

-- GERİ ALMA (rollback): docs/ai-call-action.md "Rollback" bölümüne bakın.
--   A) Migration uygulandı ama HİÇ suggestion verisi YOK → gerekirse DROP TABLE değerlendirilebilir.
--   B) Shadow/prod suggestion verisi VAR → BİRİNCİL rollback: feature mode=off (kod eski davranışa döner);
--      tablo/veri KORUNUR; DROP TABLE YAPILMAZ; şema sorunu varsa forward-fix migration.
