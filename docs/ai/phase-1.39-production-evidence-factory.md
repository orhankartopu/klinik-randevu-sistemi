# Phase 1.39 — Production Evidence Factory & Continuous Learning Loop

> **Executive Decision: `GO_FOR_WAITING`** — kalıcı IMMATURE evidence (5) birikmiş durumda; bunlara bağlı randevular hâlâ **bekliyor (2026-09-11, gelecek)** → doğal terminal outcome YOK → maturation write=0. Bu fazda **hiçbir production yazması yapılmadı** (tüm tablolar delta=0). T3 shadow-only kalır.

## 1. Current state
Altyapının tamamı 1.32–1.37'de kuruldu ve **çalışıyor**: `evidence-ingest.ts` (runtime T3 ingest, flag-gated), `evidence-repository.ts` (append-only `INSERT … ON CONFLICT (tenant_id,evidence_id) DO NOTHING`), `evidence-maturation.ts` + `evidence-maturation-run.ts` (dry-run default), `forward-shadow.ts` ingest hook, `evidence-persistence-dryrun.ts` (throwaway-only). Kalıcı evidence: **5 IMMATURE** (canary 693–697), **0 VALID**.

## 2. Target runtime flow
`06:00 shadow → new ml_predictions → T3 signal → decision → evidence-ingest (flag) → ai_evidence IMMATURE → appointment terminal (geldi/gelmedi) → maturation → new VALID evidence → evaluation → error analysis`. Her aşama fail-isolated (evidence hatası prediction'ı düşürmez; maturation hatası appointment'ı değiştirmez).

## 3. Neden bu fazda evidence write canary YAPILMADI
Tek production evidence-write yolu `forward-shadow.ts`'tir ve o **`ml_predictions`'a yazar**. §1/§38 bu fazda **yalnız `ai_evidence`** yazımına izin verir (ml_predictions delta=0 zorunlu). Ayrıca 06:00 cron bugünün prediction'larını zaten oluşturdu → yeniden koşmak `r.created=false` → 0 evidence. Sonuç: kurallara uyan bir in-session evidence write canary **mümkün değil**; sınırlı yazma zaten 1.34B'de yapıldı (5 IMMATURE canary). Yeni evidence, flag açıkken doğal 06:00 cron'da oluşur — ama flag'i kalıcı açmak §14'e aykırıdır (ayrı gate).

## 4. Runtime evidence ingestion (mevcut, doğrulandı)
Yalnız yeni T3 prediction · prediction_type=T3 · tenant explicit + pozitif (fail-closed) · model_version DB'den · predictionAt=as_of_ts · correlation `t3:pred:{id}` · signal/decision/evidence kanonik adapter · IMMATURE/fact=null/outcomeAt=null/quality=IMMATURE · negative-lead guard · deterministik evidence_id · append-only. Idempotency: `ON CONFLICT DO NOTHING` (aynı prediction 2x → 0 yeni). Failure isolation: evidence hatası shadow prediction'ı **düşürmez**.

## 5. Maturation (mevcut, dry-run kanıtlı)
`geldi→NEGATIVE/ATTENDED`, `gelmedi→POSITIVE/NO_SHOW` → **yeni VALID row** (eski IMMATURE değişmez, append-only). `bekliyor→STILL_IMMATURE` (yazma yok). `iptal/ulasilamadi→UNKNOWN_RESOLVED` (POSITIVE/NEGATIVE uydurma YOK). **Dry-run sonucu: 5 candidate, hepsi STILL_IMMATURE, write_enabled=false → 0 eligible.**

## 6. Observability (bu fazda EKLENEN — read-only)
- `src/lib/ai/learning-state.ts` (pure): `classifyLearningState` → BOOTSTRAP / EVIDENCE_ACCUMULATING / EVIDENCE_MATURING / EVALUATION_READY. LEARNING_READY **asla** otomatik verilmez.
- `scripts/ml/evidence-health.ts` (SELECT-only): total/IMMATURE/VALID/UNKNOWN, distinct tenant/correlation, duplicate_evidence_ids, oldest immature, maturation_rate, avg_valid_lead_ms, evaluation gate + learning state. Tenant fail-closed. PII yok.

## 7. Current health (read-only, tenant=1)
total **5** · IMMATURE **5** · VALID **0** · duplicate_evidence_ids **0** · maturation_rate **0** · learning_state **EVIDENCE_ACCUMULATING** · evaluation **INSUFFICIENT_EVIDENCE** (0/100 matured, 0/20 positive). tenant=2 → total 0 / BOOTSTRAP (izolasyon).

## 8. Idempotency / replay / concurrency
DB-level `UNIQUE(tenant_id, evidence_id)` + `ON CONFLICT DO NOTHING` → replay/partial-rerun/iki-worker durumunda **duplicate yok** (uygulama-seviyesi "already processed" değil, DB nihai savunma). `evidence-repository.test` + `evidence-ingest.test/.itest` bunu kapsar.

## 9. Tenant isolation
Her read/write tenant-scoped; TENANT_ID fail-closed; fallback/SessionUser/superadmin bypass yok; cross-tenant entity mismatch → reddedilir. tenant 2 → tenant 1 evidence'ı göremez/yazamaz.

## 10. Evaluation gate
MIN_MATURED=100, MIN_POSITIVE=20 (değiştirilmedi). Persistent VALID=0 → **INSUFFICIENT_EVIDENCE**, metrics N/A. IMMATURE matured sayılmaz; outcome-observed ml_predictions kalıcı evidence sayılmaz.

## 11. Canary policy / rollback
Yeni evidence canary yalnız yeni prediction'larla + `AI_EVIDENCE_RUNTIME_WRITE=1` + `AI_EVIDENCE_CANARY_LIMIT=5`, ardından flag hemen OFF. Rollback = **flag OFF** (evidence DELETE/UPDATE YOK; append-only). Kanary 693–697 dokunulmadı.

## 12. Scientific boundaries
**T3 remains shadow-only (is_active=false).** *Evidence persistence does not imply model validity. Evidence accumulation does not imply causal efficacy.* No ROI claim; no population generalization; no autonomous action/retrain/threshold change.

## 13. Production mutation proof
ai_evidence 5/17 · ml_predictions 288 · appointments 122528 · patients 233193 · call_logs 37176 · call_ai_suggestions 107 → **before == after (tüm delta=0)**. Bu faz sıfır production yazması yaptı.
