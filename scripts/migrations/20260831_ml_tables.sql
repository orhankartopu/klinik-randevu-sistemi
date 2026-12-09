-- =====================================================================
--  PRD-1 · Faz D3 — AI CONVERSION ENGINE · ML ALTYAPI TABLOLARI
--  T1 (operasyon) + T3 (no-show) tahmin motoru için model/prediction kaydı.
--
--  TAMAMEN ADDITIVE: yalnız yeni ml_* tabloları oluşturur. Mevcut hiçbir tabloya
--  ALTER yok, mevcut veri DOKUNULMAZ. Idempotent (IF NOT EXISTS). Bu fazda model
--  eğitimi / prediction üretimi / prod deploy YOK — yalnız şema.
--
--  TÜM tablolar tenant_id taşır (Phase 2B çok-kiracılık ile uyumlu). FK → tenants.
--  Oluşturma sırası FK bağımlılığına göre: training_runs → model_versions →
--  model_metrics → predictions → feature_snapshots.
-- =====================================================================

-- 1) EĞİTİM KOŞULARI ---------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_training_runs (
  id                  serial PRIMARY KEY,
  tenant_id           integer NOT NULL DEFAULT 1 REFERENCES tenants(id),
  model_type          varchar(20)  NOT NULL,                 -- 'T1' | 'T3'
  feature_set_version varchar(20)  NOT NULL,
  dataset_from        timestamptz,                           -- dataset zaman aralığı (baş)
  dataset_to          timestamptz,                           -- dataset zaman aralığı (son)
  sample_count        integer,
  status              varchar(20)  NOT NULL DEFAULT 'pending', -- pending|running|completed|failed
  artifact_ref        text,                                  -- model artifact (JSON) referansı
  metrics             jsonb,                                 -- özet metrikler (ayrıntı ml_model_metrics)
  created_at          timestamptz  NOT NULL DEFAULT now(),
  completed_at        timestamptz
);
CREATE INDEX IF NOT EXISTS idx_ml_run_tenant_type ON ml_training_runs (tenant_id, model_type);
CREATE INDEX IF NOT EXISTS idx_ml_run_status      ON ml_training_runs (tenant_id, status);

-- 2) MODEL VERSİYONLARI ------------------------------------------------
CREATE TABLE IF NOT EXISTS ml_model_versions (
  id                    serial PRIMARY KEY,
  tenant_id             integer NOT NULL DEFAULT 1 REFERENCES tenants(id),
  model_type            varchar(20)  NOT NULL,               -- 'T1' | 'T3'
  algorithm             varchar(40)  NOT NULL,               -- 'logreg' | 'gbm' | ...
  feature_set_version   varchar(20)  NOT NULL,
  model_version         varchar(40)  NOT NULL,               -- 'v1' | semver | hash
  training_run_id       integer REFERENCES ml_training_runs(id) ON DELETE SET NULL,
  training_sample_count integer,
  metrics               jsonb,
  calibration_method    varchar(20),                         -- 'isotonic' | 'platt' | null
  is_active             boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now()
);
-- (tenant, model_type, model_version) benzersiz
CREATE UNIQUE INDEX IF NOT EXISTS uq_ml_model_version
  ON ml_model_versions (tenant_id, model_type, model_version);
-- tenant + model_type başına EN FAZLA 1 aktif model (partial unique)
CREATE UNIQUE INDEX IF NOT EXISTS uq_ml_model_active
  ON ml_model_versions (tenant_id, model_type) WHERE is_active;

-- 3) MODEL METRİKLERİ (training_run üzerinden) ------------------------
CREATE TABLE IF NOT EXISTS ml_model_metrics (
  id               serial PRIMARY KEY,
  tenant_id        integer NOT NULL DEFAULT 1 REFERENCES tenants(id),
  training_run_id  integer NOT NULL REFERENCES ml_training_runs(id) ON DELETE CASCADE,
  model_version_id integer REFERENCES ml_model_versions(id) ON DELETE SET NULL,
  metric_set       varchar(20) NOT NULL DEFAULT 'validation', -- train|validation|test
  metric_name      varchar(40) NOT NULL,                    -- auc|pr_auc|logloss|brier|lift10|...
  metric_value     double precision,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ml_metrics_run
  ON ml_model_metrics (tenant_id, training_run_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ml_metric
  ON ml_model_metrics (training_run_id, metric_set, metric_name);

-- 4) PREDICTIONS ------------------------------------------------------
--  as_of_ts ZORUNLU (point-in-time). eventual_outcome nullable — ileride ayrı
--  prediction_outcomes tablosuna ayrıştırılabilir (aşağıdaki kolonlar oraya taşınır).
CREATE TABLE IF NOT EXISTS ml_predictions (
  id                  serial PRIMARY KEY,
  tenant_id           integer NOT NULL DEFAULT 1 REFERENCES tenants(id),
  prediction_type     varchar(20) NOT NULL,                 -- 'T1' | 'T3' | 'T5'
  entity_type         varchar(20) NOT NULL,                 -- 'patient' | 'appointment'
  entity_id           integer     NOT NULL,
  model_version_id    integer     NOT NULL REFERENCES ml_model_versions(id),
  feature_set_version varchar(20) NOT NULL,
  as_of_ts            timestamptz NOT NULL,                 -- ZORUNLU (point-in-time çıpa)
  probability         double precision NOT NULL,
  risk_band           varchar(10),                          -- dusuk|orta|yuksek
  explanation         jsonb,                                -- top_features / SHAP
  prediction_ts       timestamptz NOT NULL DEFAULT now(),   -- inference anı
  available_at        timestamptz,                          -- kullanıcıya görünür olduğu an
  -- === ileride prediction_outcomes'a ayrıştırılabilir alanlar ===
  eventual_outcome    integer,                              -- nullable; 0/1 (sonra doldurulur)
  outcome_recorded_at timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ml_pred_entity
  ON ml_predictions (tenant_id, prediction_type, entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_ml_pred_model    ON ml_predictions (model_version_id);
CREATE INDEX IF NOT EXISTS idx_ml_pred_asof     ON ml_predictions (tenant_id, as_of_ts);
-- outcome bekleyenler (learning loop dolumu için hızlı tarama)
CREATE INDEX IF NOT EXISTS idx_ml_pred_outcome_pending
  ON ml_predictions (tenant_id, prediction_type) WHERE eventual_outcome IS NULL;
-- reproducibility/idempotency: aynı (model, entity, as_of) tek tahmin
CREATE UNIQUE INDEX IF NOT EXISTS uq_ml_pred
  ON ml_predictions (tenant_id, model_version_id, entity_type, entity_id, as_of_ts);

-- 5) FEATURE SNAPSHOTS (point-in-time audit + reproducibility) --------
CREATE TABLE IF NOT EXISTS ml_feature_snapshots (
  id                  serial PRIMARY KEY,
  tenant_id           integer NOT NULL DEFAULT 1 REFERENCES tenants(id),
  prediction_id       integer REFERENCES ml_predictions(id) ON DELETE CASCADE,
  entity_type         varchar(20) NOT NULL,
  entity_id           integer     NOT NULL,
  feature_set_version varchar(20) NOT NULL,
  as_of_ts            timestamptz NOT NULL,
  features            jsonb       NOT NULL,                 -- point-in-time feature vektörü
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ml_snap_pred   ON ml_feature_snapshots (prediction_id);
CREATE INDEX IF NOT EXISTS idx_ml_snap_entity
  ON ml_feature_snapshots (tenant_id, entity_type, entity_id, as_of_ts);
