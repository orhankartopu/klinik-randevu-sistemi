-- =====================================================================
--  ROLLBACK · PRD-1 Faz D3 — ML altyapı tablolarını GERİ AL
--  Yalnız ml_* tablolarını düşürür (FK bağımlılığının TERSİ sırada).
--  Mevcut hiçbir tabloya dokunmaz. Idempotent (IF EXISTS).
-- =====================================================================
DROP TABLE IF EXISTS ml_feature_snapshots;
DROP TABLE IF EXISTS ml_predictions;
DROP TABLE IF EXISTS ml_model_metrics;
DROP TABLE IF EXISTS ml_model_versions;
DROP TABLE IF EXISTS ml_training_runs;
