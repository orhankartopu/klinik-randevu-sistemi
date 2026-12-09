# Phase 1.32 — Persistent AI Evidence Store

**Tarih:** 2026-09-03 · **Baseline:** 1617ef7 (Phase 1.31 pure-domain evidence). **Prod migration/write/deploy/cron YOK.**
Design → migration file → throwaway DB → real-data dry-run → integrity/tenant/idempotency/rollback/perf → commit.
Production migration ayrı GO gate'e bırakıldı → **Phase 1.33'te APPLIED** (bkz. §18 + phase-1.33 doc).

## 1. Problem
Phase 1.31 evidence in-memory (dry-run). "AI ne dedi, sonra ne oldu?" sorusu 6 ay sonra deterministik
sorgulanamıyor. Bu faz: aynı ilişkiyi **kalıcı, değişmez, idempotent, tenant-safe, leakage-safe,
provenance-backed** operasyonel kayda taşır. Persistence **truth üretmez**; yalnız ölçülebilir
signal/decision/outcome/provenance ilişkisini saklar ("model doğru" DEMEZ; association ≠ causality).

## 2. Phase 1.31 baseline
`buildEvidence(decision, predictionAt, outcome)` → `EvidenceRecord` (pure). Gerçek dry-run (tenant=1, 50+50):
candidate **100**, matured 30, immature 50, unknown 20, invalid 0, dup 0. T3 eval INSUFFICIENT_EVIDENCE.

## 3. Persistence rationale (§4/§34)
Tek tablo `ai_evidence` (normalize patlaması yok — signal/decision persistent değil, ayrı tablo gerekçesiz).
Pure domain (`evidence.ts`/`outcome.ts`) **DB import etmez**; köprü ayrı katman `evidence-repository.ts` + migration.

## 4. Schema (`ai_evidence`)
Skalar (sorgulanır): id, tenant_id, evidence_id, evidence_version, correlation_id, decision_id, entity_type,
entity_id, prediction_at, outcome_type, outcome_status, outcome_fact, outcome_at, lead_time_ms, quality, value,
created_at. JSONB: signal_ids (string[]), provenance ({sourceService,modelVersion,outcomeSourceEntityType,
outcomeSourceEntityId}), limitations (string[]). **Sorgulanacak alan JSON'a gömülmez.**

## 5. Identity (§7)
`evidence_id = makeEvidenceId(tenant, decision, outcomeType, outcomeAt|"immature")` — deterministik.
Idempotency: **UNIQUE(tenant_id, evidence_id)** (tenant-aware; ASLA global UNIQUE(evidence_id)).

## 6. Immutability (§6)
**Append-only**; kör UPDATE YOK. IMMATURE ↔ MATURED: `outcomeAt` farkı (null→"immature" vs tarih) →
**farklı evidence_id → AYRI immutable satır**. History kaybolmaz (aynı decision için ≥1 gözlem). Seçim:
"aynı evidenceId ile immutable event append" — versioning/parent gerekmez çünkü identity zaten outcomeAt taşır.

## 7. Maturity lifecycle (§19/§20)
IMMATURE (pending/future) → sonradan MATURED (positive/negative) = YENİ observation (yeni evidence_id).
Dry-run kanıtı (throwaway): aynı decision → immature + matured = **2 satır** (findByDecision=2).

## 8. Tenant isolation (§9)
tenant_id NOT NULL + CHECK(>0) (fallback YOK, fail-closed). UNIQUE(tenant_id, evidence_id). Dry-run tenant=2
→ **0 candidate, 0 db** (fallback yok). Cross-tenant source entity: outcome resolver'lar SQL'de
`a.tenant_id = p.tenant_id` ile süzer → tenant=1 evidence tenant=2 varlığa bağlanamaz.

## 9. Provenance (§13) — PII YOK
JSONB {sourceService, modelVersion, outcomeSourceEntityType, outcomeSourceEntityId}. transcript/telefon/isim/
email/tc **taşınmaz** (unit test ile statik doğrulandı).

## 10. Outcome semantics (§16) — Phase 1.31 DEĞİŞMEDİ
ATTENDANCE: geldi=POSITIVE/ATTENDED, gelmedi=NEGATIVE/NO_SHOW, iptal/ulasilamadi=UNKNOWN, bekliyor=IMMATURE.
BOOKING: call sonrası (a.date>callDate)=BOOKED, öncesi=context. OPERATION: operasyon+geldi+future=OPERATED,
yokluk=UNKNOWN (absence≠negative). REVENUE: pozitif değer=descriptive REVENUE.

## 11. Point-in-time (§18)
outcomeAt > predictionAt (outcome prediction SONRASI). Belirsizse outcomeAt=NULL (uydurma timestamp yok).
lead_time_ms yalnız iki geçerli timestamp varsa.

## 12. Leakage firewall
outcome/revenue/future-appointment **feature DEĞİL**; yalnız label/observation. Revenue: descriptive_only,
not_feature, not_causal, not_roi (limitations'ta). Repository/evidence Action/LLM/STT import etmez (test §43).

## 13. Backfill (§24/§25/§55)
Kaynak: ml_predictions (T3) + call_ai_suggestions (call) — Phase 1.31 linkage REUSE. **Production INSERT = 0.**
Output: throwaway. Tarihsel 2094 transcript / 37k call / ml_predictions → prod'a YAZILMADI (yalnız simülasyon).

## 14. Idempotency (§8/§26) — kanıt
INSERT ... ON CONFLICT (tenant_id, evidence_id) DO NOTHING (race-safe; app-level SELECT-then-INSERT değil).
Real-data dry-run: run1 inserted **100**/0 conflict; run2 inserted **0**/conflict **100**; db_count 100. ✅

## 15. Indexes (§22) — query-plan gerekçeli
UNIQUE(tenant_id, evidence_id) + (tenant_id,prediction_at) + (tenant_id,outcome_type,outcome_status) +
(tenant_id,decision_id) + (tenant_id,entity_type,entity_id). Throwaway EXPLAIN: index scan (tenant lead).

## 16. Retention (§23)
Policy YOK → **invent edilmedi**. "retention policy future governance decision". Otomatik silme cron YOK.

## 17. Rollback (§30)
up + down migration. Throwaway: up→insert→verify→down→tablo yok (lossless). itest §29 doğruladı.

## 18. Production gate
Bu faz (1.32): design + simulation + dry-run. Production migration ayrı GO gate'e bırakıldı.
**→ UPDATE (Phase 1.33, 2026-09-03): production migration APPLIED.** `ai_evidence` prod PG16.14'te
oluşturuldu (psql -1 single-transaction, 157ms, exit 0); schema parity %100; existing tables UNCHANGED;
row count 0 (backfill yok); constraint/idempotency/tenant/index testleri prod'da transaction+ROLLBACK ile
doğrulandı; app health 200; mode=review_only, T3 active=0. Detay: `docs/ai/phase-1.33-production-evidence-store.md`.

## 19. Security (§42)
Kolonlarda/JSON'da PII yok (unit test). tenant fail-closed. INVALID evidence persist edilmez (fail-closed).
Runtime otomatik yazmaz (shadow/call-action/T3 evidence write YOK; cron YOK). Static: yasak import yok (test).

## 20. Performance (§41)
CREATE TABLE + 5 index instant. Throwaway insert 100 satır sorunsuz. EXPLAIN index kullanımı doğrulandı.

## 21. Learning loop (§48)
Zincir: DATA→PREDICTION→SIGNAL→DECISION→OUTCOME→**EVIDENCE (kalıcı)**→EVALUATION→ERROR ANALYSIS→LEARNING.
Evidence persistence = learning **altyapısı**; automatic learning/retraining **YOK**. T3 hâlâ INSUFFICIENT_EVIDENCE
(matured<100) → şişirilmedi.

## 22. Scientific limitations (§52)
Evidence = association/provenance; **causality YOK, treatment effect YOK, ROI YOK, model validation YOK**
(T3 threshold sağlanana kadar). Conversation NO_INCREMENTAL_VALUE; Operation HISTORICALLY_WEAK. DATE vs TIMESTAMP:
outcome date-tipli (a.date) → lead_time_ms timestamp-skew'den küçük-negatif olabilir (bilinen sınır, temporal
integrity DATE düzeyinde CHECK ile korunur). Bunlar değiştirilmedi.

---
### Deliverables (bu faz — commit, prod-write YOK)
`scripts/migrations/20260903_ai_evidence.sql` (+rollback) · drizzle `aiEvidence` (schema.ts) ·
`src/lib/ai/evidence-repository.ts` · `scripts/ml/evidence-persistence-dryrun.ts` ·
`tests/evidence-repository.test.ts` (15 unit) + `tests/evidence-persistence.itest.ts` (11 integration).
Suite 219/219 + itest 11/11 + real-data dry-run reconciliation match=TRUE, idempotent=TRUE. TSC PASS.
