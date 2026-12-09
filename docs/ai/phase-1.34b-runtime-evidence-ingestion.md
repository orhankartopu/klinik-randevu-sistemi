# PHASE 1.34B — Runtime Evidence Ingestion (T3 shadow-only)

**Tarih:** 2026-09-03 (server) · **Baseline:** f941213 → **commit bu faz** · **DB:** acrandevu @ PG16.14
**Sonuç:** İlk gerçek production evidence write kanıtlandı (canary 5 IMMATURE row). T3 is_active=false, mode=review_only.

## 1. Decision → GO_FOR_RUNTIME_INGESTION (canary proven)
Canary 5/5 başarılı; runtime path gerçek prod'a yazdı ve %100 reconcile oldu. Günlük cron ingestion'ı
**henüz AÇILMADI** (run-shadow-daily.sh flag OFF) — bu ayrı controlled toggle (§48).

## 2. Architecture (reuse; yeni contract YOK)
`forward-shadow.ts` (mevcut T3 shadow entrypoint) içinde, prediction persistence'tan sonra, **yalnız bu run'da
CREATED prediction'lar** için:
`t3ToSignal → validateSignal → decide(review-only) → resolveAttendanceOutcome → buildEvidence → validateEvidence
→ EvidenceRepository.insertMany (INSERT ai_evidence ON CONFLICT (tenant_id,evidence_id) DO NOTHING)`.
Yeni modül: `src/lib/ai/evidence-ingest.ts` (orchestrator; Action/LLM/STT import YOK, UPDATE/DELETE YOK,
yalnız ai_evidence yazar). Yeni pipeline/cron YOK; yeni inference YOK (mevcut ml_predictions kullanılır).

## 3. Flag (fail-safe)
`AI_EVIDENCE_RUNTIME_WRITE === "1"` → ON; eksik/`0`/`true`/geçersiz → **OFF** (tehlikeli `!== "0"` default YOK).
`AI_EVIDENCE_CANARY_LIMIT` (pozitif int) → ilk N input işlenir (canary). Default: flag OFF, cap yok.
T3 activation flag'i DEĞİL — yalnız evidence persistence'ı kontrol eder.

## 4. §23 predictionAt KARARI = as_of_ts
`ml_predictions.as_of_ts` (forward-shadow `new Date(CUTOFF+"T00:00:00Z")` ile KASITLI set eder) = prediction'ın
point-in-time cutoff anchor'ı. **Neden:** (1) leakage-safe as-of cutoff; (2) forward_evidence_monitor.py lead'i
`appt.date - as_of_ts::date` ile hesaplıyor → evidence lead-time bilimsel katmanla AYNI anchor; (3) mevcut 1.31
dry-run zaten as_of_ts kullanıyor. `available_at`/`prediction_ts` (06:00) yalnız compute zamanı — kullanılmadı.

## 5. §24 Model version = DB'den
`select model_version from ml_model_versions where id=mvId` → `t3-serve-v2` (DB değeri). TS'de hard-code YOK.

## 6. Only-new + No-backfill (§103/§59)
Evidence yalnız `persistT3Prediction` `created:true` dönen (bu run'da yeni yaratılan) prediction'lar için yazılır.
Historical 189/201 prediction ASLA taranmaz → otomatik backfill İMKANSIZ. Re-run → created:false → 0 evidence.

## 7. Canary (§40-§43) — İLK GERÇEK PROD WRITE
Komut: forward-shadow, `AI_EVIDENCE_RUNTIME_WRITE=1 AI_EVIDENCE_CANARY_LIMIT=5 HORIZON=8` (day-8'de 11 yeni
pending prediction yarattı; 5'ine evidence). Metric: `attempted:5 inserted:5 duplicate:0 invalid:0 missingEntity:0
tenantMismatch:0 negativeLead:0 error:0`. ai_evidence 0→5.
- quality: IMMATURE=5 (tümü pending, §27) · outcome_type: APPOINTMENT_ATTENDANCE=5 · tenant 1=5 · src t3-no-show=5
- DUPLICATES=0 · INVALID=0
- **Reconciliation 5/5:** her evidence corr=`t3:pred:{693-697}`, predAt=as_of_ts (09-03 00:00), model=t3-serve-v2,
  IMMATURE/null, entity+tenant → ml_predictions PRED_MATCH=true.

## 8. Idempotency (§45/§57/§60)
Aynı komut 2. kez → `attempted:0 inserted:0 new_preds:0` (created:false); count 5→5; DUPLICATES=0; orijinal 5 tekil.
DB-level ON CONFLICT (tenant_id,evidence_id) + itest ile ayrıca kanıtlı.

## 9. Mutation safety (§63/§64) — canary before/after
appointments 122525=122525 · patients 233182=233182 · call_logs 37171=37171 · recalls 217=217 · waitlist 1=1 ·
call_ai_suggestions 107=107 → **HEPSİ UNCHANGED**. Yalnız ml_predictions 201→212 (+11 yeni shadow prediction =
shadow'un normal işi; evidence write DEĞİL). recall/waitlist/appointment/SMS/WhatsApp/action = 0.

## 10. Safety invariants (§65/§66)
T3 is_active=false (değişmedi) · AI action mode=review_only (değişmedi) · /giris=200 · root=307 · app/db restart=0 ·
evidence cron eklenmedi · shadow cron (0 6) değişmedi.

## 11. Immature → Matured (§27/§28/§61)
Canary çıktısı IMMATURE (pending). MATURED evidence AYRI maturation pass gerektirir (bu run created:true-only →
resolved prediction'ları tekrar işlemez) → **Phase 1.35**. Transition MEKANİZMASI itest'te kanıtlı (immature→matured
= farklı evidenceId, 2 row, history korunur). Bu 5 row appointment 09-11'de olgunlaşınca 1.35 maturation pass ile
MATURED evidence (farklı id) alacak; eski IMMATURE silinmez (§73 append-only).

## 12. Tests (§69)
Yeni: `evidence-ingest.test.ts` (18 unit, mock) + `evidence-ingest.itest.ts` (11 throwaway) = **29 yeni**.
Full unit suite **255/255** · TSC **exit 0** · itest 11/11 · diff-check PASS.

## 13. Rollback (§71/§72)
L1: `AI_EVIDENCE_RUNTIME_WRITE=0` (default; anında durur). L2: kod revert. L3 (DB migration): **YAPILMAZ** —
ai_evidence tablosu ve 5 row KALIR (§73 no mass delete). Backup: Phase 1.33 pre-migration (migration bu fazda yok).

## 14. Scientific boundary (§82/§105)
Evidence oluşması = model valid/useful/causal DEĞİL; yalnız prediction+observed-outcome kalıcı kaydı
(association ≠ causality). T3 hâlâ INSUFFICIENT_EVIDENCE (matured<100; canary 5'i IMMATURE). Eşik MIN_MATURED=100,
MIN_POSITIVE=20 (positive=NO_SHOW) değişmedi.

## 15. Production status
ai_evidence: **5 row (IMMATURE, tenant=1, t3-no-show)**. Günlük cron ingestion: **KAPALI** (flag OFF). Ongoing
ingestion'ı açmak = run-shadow-daily.sh'e `AI_EVIDENCE_RUNTIME_WRITE=1` eklemek (standing-config; ayrı controlled
toggle, §48). Açılırsa her günlük shadow run kendi yeni prediction'larına (~55-73/gün) IMMATURE evidence yazar.

## 16. Next
**Phase 1.34C:** günlük cron ingestion'ı aç (run-shadow-daily.sh flag) — ayrı controlled toggle.
**Phase 1.35:** maturation pass (resolved prediction → MATURED evidence) + call-intelligence evidence (§88 ayrı).

## Score (§99/§100 — şişirme yok)
| Boyut | Önce | Δ | Sonra | Gerekçe |
|---|---:|---:|---:|---|
| CRM | 8.0 | 0 | 8.0 | CRM işi yok |
| AI capability | 9.5 | 0 | 9.5 | Yeni AI capability yok (persistence bağlama) |
| AI architecture | 10.0 | 0 | 10.0 | Değişmedi |
| Safety | 9.5 | 0 | 9.5 | Korundu; ilk prod write güvenli ama borçlar sürüyor |
| Data lineage | 9.0 | +0.5 | 9.5 | Gerçek runtime evidence write PROVEN + %100 reconcile (yalnız schema değil) |
| Learning loop | 5.0 | 0 | 5.0 | matured=0, evaluation/learning YOK; canary IMMATURE; günlük ingestion kapalı (§99 5.5 önerdi ama şişirme yok) |
