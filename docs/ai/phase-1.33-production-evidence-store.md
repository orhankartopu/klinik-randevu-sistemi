# Phase 1.33 — Production Evidence Store (GO Gate)

**Tarih:** 2026-09-03 · **Baseline:** 576fc49 (master) · **DB:** acrandevu @ PostgreSQL 16.14 (db-randevu)
**Sonuç:** `ai_evidence` PRODUCTION'a uygulandı (schema-only, backfill yok, runtime write yok).

## 1. Purpose
Phase 1.32'de tasarlanıp throwaway PG16'da kanıtlanan `ai_evidence` tablosunu **production**'a güvenli
uygulamak. Yalnız schema. Yeni AI/LLM/STT/model YOK · retraining YOK · Action Engine YOK · autonomous action
YOK · runtime evidence write YOK · historical backfill YOK · T3/AI-action activation YOK · existing AI davranış
değişikliği YOK. "Persistent Evidence Store production'da gerçekten var mı?" → **EVET (boş, hazır).**

## 2. Baseline
HEAD 576fc49, branch master, working tree tracked-clean (yalnız 5 `._` AppleDouble untracked — dokunulmadı).
Listeler branch feature/listeler-ali-orhan @ 4705aa9 — dokunulmadı.

## 3. Preflight (§12 GO checklist — HEPSİ PASS)
HEAD/branch/tree correct · migration reviewed (ADDITIVE ONLY: tek CREATE TABLE + 5 index, hepsi IF NOT EXISTS;
DROP/TRUNCATE/DELETE/UPDATE/ALTER-existing/trigger/function/extension/FK/CASCADE YOK) · rollback reviewed
(scoped, CASCADE yok) · production DB verified (acrandevu, PG16.14, patients/appointments/tenants mevcut,
tenants=1) · ai_evidence absent (to_regclass=NULL) · backup OK+gzip OK · disk 48G avail · row-count snapshot ·
restore smoke-tested · T3 inactive · mode review_only.

## 4. Backup
`/opt/backups/acrandevu-auto-20260903-2034-phase133-pre-migration.sql.gz` — 21M, mode 0600, pg_dump|gzip exit 0,
`gzip -t` OK, geçerli PostgreSQL dump header, ai_evidence içermiyor. **Restore smoke test (§9):** throwaway PG16'ya
tam restore → appointments/call_logs/ml_predictions birebir; patients backup anında +1 (canlı intake, beklenen).
"Backup exists" ≠ "restore tested" — ikisi de PASS.

## 5. Migration
`scripts/migrations/20260903_ai_evidence.sql` (committed, Phase 1.32) verbatim, `psql -1` (single-transaction,
all-or-nothing) `-v ON_ERROR_STOP=1`. start 20:35:56.999Z → end 20:35:57.160Z · **DURATION 157ms** · **exit 0** ·
CREATE TABLE + 5×CREATE INDEX. Maintenance window gerekmedi; app/db restart YOK.

## 6. Schema verification (§14/§15 — parity %100)
20 kolon (id bigserial PK, tenant_id int NOT NULL, evidence_id text NOT NULL, evidence_version varchar(16) NOT NULL,
correlation_id text, decision_id text NOT NULL, signal_ids jsonb NOT NULL DEFAULT '[]', entity_type/entity_id,
prediction_at timestamptz NOT NULL, outcome_type/outcome_status/quality text NOT NULL, outcome_fact,
outcome_at timestamptz, lead_time_ms bigint, value float8, provenance jsonb DEFAULT '{}', limitations jsonb
DEFAULT '[]', created_at timestamptz DEFAULT now()). 5 CHECK (tenant>0, quality, outcome_type, outcome_status,
temporal date). PK(id) + UNIQUE(tenant_id,evidence_id) + 4 query index. **FK=0, trigger=0.** Prod ≡ throwaway ≡ tasarım.

## 7. Constraint verification (§18 — prod, transaction+ROLLBACK)
7/7 reject: tenant_id=0 (tenant_positive), bad quality, bad outcome_type, bad outcome_status, temporal ihlali
(outcome<prediction), NULL decision_id (NOT NULL), tenant_id=-1. Test verisi ROLLBACK ile silindi.

## 8. Tenant verification (§21)
tenant=1 & tenant=2 valid (positive integer); tenant≤0 DB-level reddedilir (fail-closed). Cross-tenant: aynı
evidence_id tenant1+tenant2 → **2 ayrı satır** (UNIQUE tenant-aware, ASLA global). Cross-tenant source-entity
semantiği DB tek başına doğrulayamaz → **application-layer invariant** (outcome resolver'lar `a.tenant_id=p.tenant_id`).

## 9. Idempotency (§20)
Raw duplicate → unique violation. `INSERT ... ON CONFLICT (tenant_id, evidence_id) DO NOTHING` → 0 satır (race-safe,
app-level SELECT-then-INSERT değil). Phase 1.32 EvidenceRepository.insertMany tasarımıyla birebir.

## 10. PII (§22)
Schema'da phone/name/email/transcript kolonu YOK. provenance/limitations/signal_ids JSONB yalnız
{sourceService, modelVersion, outcomeSourceEntityType, outcomeSourceEntityId} / string[] taşır. Prod synthetic
test satırı PII-free. Static test (evidence-repository.test.ts §18/§19) repository param'larını PII-free doğrular.

## 11. Existing data reconciliation (§17)
Pre/post migration EXACT MATCH: patients 233182=233182 · appointments 122524=122524 · call_logs 37171=37171 ·
call_ai_suggestions 107=107 · ml_predictions 189=189 · ml_model_versions 1=1. (operations: ayrı tablo yok;
semantik appointments'tan türetilir.) Migration hiçbir mevcut tabloya dokunmadı — CREATE TABLE only.

## 12. Runtime safety (§25/§26/§30)
/giris=200 · root=307 (baseline) · mode=review_only · T3 active=0 · db-randevu restarts=0 (Up 5 weeks; psql
migration restart etmez) · ntfy dokunulmadı. ai_evidence prod row count = **0**.

## 13. Rollback readiness (§33)
`scripts/migrations/20260903_ai_evidence_rollback.sql` mevcut, scoped (5 index + DROP TABLE ai_evidence, CASCADE
yok, yalnız ai_evidence), lossless (itest §29 doğrular), backup hazır. **Normal akışta çalıştırılmadı** — migration
başarılı; tabloyu silmiyoruz. Rollback yalnız kritik defect durumunda.

## 14. No-backfill policy (§28)
ai_evidence = 0 satır. T3/call/historical backfill YOK. 2.094 transcript, 37k call, ml_predictions dokunulmadı.

## 15. No-runtime-write policy (§27)
Runtime evidence ingestion adapter YOK (Phase 1.34). Shadow/call-action/T3 evidence yazmıyor. Tablo hazır ama boş.
Cron değişikliği YOK (§29); evidence ledger cron aktif edilmedi.

## 16. Immutability (§23)
Append-only **architecture-level**: EvidenceRepository'de UPDATE metodu yok; makeEvidenceId outcomeAt taşır →
IMMATURE↔MATURED farklı evidence_id → ayrı immutable satır. DB rolü acrandevu UPDATE yetkisine sahip
(has_update_priv=true) → immutability DB-enforce DEĞİL; DB trigger bu fazda **eklenmedi** (kapsam dışı, gereksiz;
runtime writer de yok). Gerçek immutability gereksinimi doğarsa ayrı migration/faz.

## 17. Scientific boundary
Persistence **truth üretmez** — yalnız "bu decision sonrasında bu outcome gözlendi" (association ≠ causality;
treatment effect YOK, ROI YOK, model validation YOK). T3=INSUFFICIENT_EVIDENCE (matured<100) · Conversation=
NO_INCREMENTAL_VALUE · Operation=HISTORICALLY_WEAK — değişmedi, şişirilmedi.

## 18. Production status + Next gate
**Production status:** ai_evidence EXISTS · COUNT=0 · schema parity %100 · existing data unchanged · runtime
unchanged. Persistent Evidence Store **production'da GERÇEK** (boş kasa hazır). **Next gate: Phase 1.34 —
Runtime Evidence Ingestion** (önce T3 shadow-only, sonra call intelligence; tüm AI'ları aynı anda bağlama YOK).
Data lineage 8.0→9.0 (persistent store prod'da; runtime→evidence ingestion henüz yok → 10.0 değil).
