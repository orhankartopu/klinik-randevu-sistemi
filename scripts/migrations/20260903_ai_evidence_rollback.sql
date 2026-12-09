-- ROLLBACK for 20260903_ai_evidence.sql (DRAFT — lossless; tablo tümden kaldırılır).
-- Index'ler tabloyla birlikte düşer; yine de idempotent olması için açıkça DROP edilir.
DROP INDEX IF EXISTS ai_evidence_tenant_entity_idx;
DROP INDEX IF EXISTS ai_evidence_tenant_decision_idx;
DROP INDEX IF EXISTS ai_evidence_tenant_outcome_idx;
DROP INDEX IF EXISTS ai_evidence_tenant_pred_idx;
DROP INDEX IF EXISTS ai_evidence_tenant_evidence_key;
DROP TABLE IF EXISTS ai_evidence;
