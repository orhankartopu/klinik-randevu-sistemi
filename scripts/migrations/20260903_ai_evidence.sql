-- ============================================================================
-- Phase 1.32 — PERSISTENT AI EVIDENCE STORE (ai_evidence)
-- STATUS: DRAFT — PROD'A UYGULANMADI. Yalnız throwaway/test DB'de valide edilir.
--
-- Phase 1.31 EvidenceRecord (pure domain) → kalıcı, DEĞİŞMEZ (append-only), idempotent,
-- tenant-safe, leakage-safe, provenance-backed operasyonel kayıt.
-- "model doğruydu" DEMEZ; yalnız "bu decision sonrasında bu outcome gözlendi" der (association ≠ causality).
-- PII/telefon/isim/transcript TAŞIMAZ. Sorgulanacak alanlar skalar; provenance/limitations/signal_ids JSONB.
--
-- IMMATURE ↔ MATURED: farklı evidence_id (makeEvidenceId'de outcomeAt null→"immature") → AYRI immutable
-- satır; UPDATE YOK, history kaybolmaz. Idempotency: UNIQUE(tenant_id, evidence_id).
-- ============================================================================

CREATE TABLE IF NOT EXISTS ai_evidence (
  id               bigserial PRIMARY KEY,
  tenant_id        integer NOT NULL,
  evidence_id      text NOT NULL,                     -- makeEvidenceId (ev:tenant:decision:outcomeType:outcomeAt|immature)
  evidence_version varchar(16) NOT NULL,              -- EVIDENCE_VERSION (contract sürümü)
  correlation_id   text,                              -- lifecycle korelasyonu (nullable)
  decision_id      text NOT NULL,                     -- logical provenance (decision persistent değil → FK YOK)
  signal_ids       jsonb NOT NULL DEFAULT '[]'::jsonb, -- string[] (signal store yok → JSON referans)
  entity_type      text,                              -- ör: appointment (nullable)
  entity_id        integer,                           -- tenant-scoped kaynak varlık (nullable)
  prediction_at    timestamptz NOT NULL,              -- AI'nın "konuştuğu" an (point-in-time)
  outcome_type     text NOT NULL,                     -- APPOINTMENT_ATTENDANCE | OPERATION | BOOKING | REVENUE
  outcome_status   text NOT NULL,                     -- POSITIVE | NEGATIVE | UNKNOWN | IMMATURE
  outcome_fact     text,                              -- ATTENDED|NO_SHOW|OPERATED|BOOKED|REVENUE|NONE|null
  outcome_at       timestamptz,                       -- gerçek olay anı; belirsizse NULL (uydurma timestamp yok)
  lead_time_ms     bigint,                            -- outcomeAt - predictionAt (timestamp-bazlı; DATE skew notu ↓)
  quality          text NOT NULL,                     -- VALID | IMMATURE | UNKNOWN | INVALID (lifecycle state, ML doğruluğu DEĞİL)
  value            double precision,                  -- YALNIZ descriptive revenue; feature/decision-input/causal/ROI DEĞİL
  provenance       jsonb NOT NULL DEFAULT '{}'::jsonb, -- {sourceService, modelVersion, outcomeSourceEntityType, outcomeSourceEntityId} — PII YOK
  limitations      jsonb NOT NULL DEFAULT '[]'::jsonb, -- string[]
  created_at       timestamptz NOT NULL DEFAULT now(),

  -- Integrity (DB seviyesi; iş semantiği aşırı gömülmez)
  CONSTRAINT ai_evidence_tenant_positive   CHECK (tenant_id > 0),                                   -- tenant fallback YOK, fail-closed
  CONSTRAINT ai_evidence_quality_chk       CHECK (quality       IN ('VALID','IMMATURE','UNKNOWN','INVALID')),
  CONSTRAINT ai_evidence_outcome_type_chk  CHECK (outcome_type  IN ('APPOINTMENT_ATTENDANCE','OPERATION','BOOKING','REVENUE')),
  CONSTRAINT ai_evidence_outcome_status_chk CHECK (outcome_status IN ('POSITIVE','NEGATIVE','UNKNOWN','IMMATURE')),
  -- Temporal integrity DATE düzeyinde (Phase 1.31: a.date > callDate; T3 as_of < appt). Timestamp-skew'e
  -- takılmaz; gross ihlali (outcome tarihi < prediction tarihi) reddeder.
  CONSTRAINT ai_evidence_temporal_date_chk CHECK (outcome_at IS NULL OR outcome_at::date >= prediction_at::date)
);

-- Idempotency + tenant-aware kimlik (append-only). ASLA UNIQUE(evidence_id) global — cross-tenant collision riski.
CREATE UNIQUE INDEX IF NOT EXISTS ai_evidence_tenant_evidence_key ON ai_evidence (tenant_id, evidence_id);

-- Query index'leri (gerçek kullanım — §22)
CREATE INDEX IF NOT EXISTS ai_evidence_tenant_pred_idx     ON ai_evidence (tenant_id, prediction_at);
CREATE INDEX IF NOT EXISTS ai_evidence_tenant_outcome_idx  ON ai_evidence (tenant_id, outcome_type, outcome_status);
CREATE INDEX IF NOT EXISTS ai_evidence_tenant_decision_idx ON ai_evidence (tenant_id, decision_id);
CREATE INDEX IF NOT EXISTS ai_evidence_tenant_entity_idx   ON ai_evidence (tenant_id, entity_type, entity_id);

-- NOT (DATE vs TIMESTAMP): lead_time_ms timestamp-bazlıdır; date-tipli outcome'larda (appt.date → 00:00)
-- DATE-vs-TIMESTAMP granülerlik farkından KÜÇÜK-NEGATİF olabilir — bu bir temporal İHLAL DEĞİL, bilinen
-- sınırlamadır. Temporal integrity DATE düzeyinde CHECK ile korunur. lead_time_ms'e hard >=0 CHECK KONMAZ.
-- Retention: policy YOK (future governance); otomatik silme cron'u YOK.
