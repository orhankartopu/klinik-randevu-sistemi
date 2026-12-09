# T3 EVIDENCE-DRIVEN LEARNING LOOP — durum + tasarım (Phase 1.27)

Bu belge, AC-RANDEVU AI sisteminin **data → prediction → signal → decision → outcome → evidence (kalıcı) → evaluation → error analysis → learning → new model** döngüsünün her halkasının bugünkü gerçek durumunu ve kontrollü yaşam döngüsü tasarımını kaydeder. Yeni AI özelliği eklemez; mevcut altyapıyı bir öğrenme döngüsüne bağlar. **Phase 1.32→1.33:** EVIDENCE halkası artık **production'da kalıcı** (`ai_evidence` — append-only, idempotent, tenant-safe, PII yok; 1.32 design+dry-run → **1.33 prod migration APPLIED**, boş & hazır). Üç kavramı karıştırma: **(1)** Evidence Store PERSISTENT IN PRODUCTION (var), **(2)** runtime evidence ingestion **PROVEN (1.34B, 5 IMMATURE)** ama günlük cron kapalı (1.34C); **maturation lifecycle PROVEN (1.35, throwaway 15/15)** ama prod'da henüz 0 matured (5'i bekliyor→GO_FOR_WAITING), **(3)** learning **NOT AUTOMATIC** + T3 hâlâ **INSUFFICIENT_EVIDENCE** (matured=0). Evidence persistence = learning **altyapısı**; otomatik learning/retraining YOK.

> Bilimsel sınır: retrospektif başarım ≠ forward validation · association ≠ causality · predictive validity ≠ business ROI. Kapalı dallar (aşağıda) yeni güçlü kanıt olmadan yeniden açılmaz.

## 1. Halka halka durum (gap analysis)

| Halka | Durum | Nerede | Eksik |
|---|---|---|---|
| DATA | ✅ | `appointments`, `call_logs`, `patients` (tenant-scoped) | — |
| PREDICTION | ✅ shadow | `scripts/ml/forward-shadow.ts` → `ml_predictions` (t3-serve-v2, is_active=false, HORIZON=7, günlük cron 06:00) | — |
| OUTCOME | ✅ | `matchOutcomesT3` (`src/lib/ml/monitoring/t3-monitor.ts`): geldi=0/gelmedi=1 → `eventual_outcome`; idempotent; retrain YOK | ≤24s gecikme (günlük cron'a bağlı) |
| EVALUATION (forward) | ✅ ledger | `scripts/ml/forward_evidence_monitor.py` (fixed-lead 7d, tenant-safe, readonly, append-only JSONL) + wrapper `run-evidence-ledger-daily.sh` (cron **aktif değil**) | — |
| EVALUATION (deep) | ✅ **YENİ (1.27)** | `scripts/ml/t3_evaluation.py`: confusion + lead-time + segment-stability + FP/FN error-analysis; eligibility-gated, readonly, reuse | çalışması için matured veri bekliyor |
| CALIBRATION/DRIFT | ✅ | `t3-monitor.ts`: `t3CalibrationMonitor` (Brier + 10-bin), `t3BaseRateDrift` | (Python eval bunları duplike etmez) |
| ERROR ANALYSIS | ✅ **YENİ (1.27)** kod / ⏳ veri | `t3_evaluation.error_analysis` (risk_band=HIGH+geldi / LOW+gelmedi) | 0 matured → henüz koşamaz (dürüstçe null) |
| SIGNAL/DECISION | ✅ shadow (1.28-1.30) | `signal.ts`/`decision-core.ts`/`signal-policy.ts` (review-only, tenant-safe, deterministik) | Action Engine yok (bilerek) |
| EVIDENCE (kalıcı) | ✅ **PROD + RUNTIME PROVEN (1.34B)** | `ai_evidence` prod'da CANLI + `evidence-ingest.ts` (forward-shadow, flag-gated). 1.34B canary: **ilk gerçek prod write** (5 IMMATURE row, reconciliation 5/5) | günlük cron ingestion KAPALI (AI_EVIDENCE_RUNTIME_WRITE=0; 1.34C) |
| MATURATION (IMMATURE→VALID) | ✅ **kod hazır + lifecycle proven (1.35)** / ⏳ prod outcome bekliyor | `evidence-maturation.ts` + runner (append-only: eski IMMATURE korunur, yeni VALID row farklı id; original predictionAt/correlation/signal/decision korunur). Throwaway itest 15/15; prod dry-run+canary DOĞRU NO-OP. **1.35.1 first-matured check (server 09-03): 5/5 appointment (09-11) hâlâ bekliyor → 0 matured → GO_FOR_WAITING** | flag `AI_EVIDENCE_MATURATION_WRITE=0`; server tarihi ≥09-11 sonrası kontrolü tekrarla, eligible çıkarsa controlled runner ile ilk MATURED |
| LEARNING | ⛔ tasarım | — | otomatik retrain YOK (bilerek); aday üretimi manuel/offline |
| NEW MODEL | ⛔ manuel | offline ML (SSE2 pinned stack) | champion/challenger + temporal-validation gate (§6) |

**Bugünkü bilimsel durum:** fixed-lead selected=47, matured=**0**, positive=**0** → `INSUFFICIENT_EVIDENCE`. Eşikler: MIN_MATURED=100, MIN_POSITIVE=20. Pozitif birikimi (~1/gün) ana darboğaz; en erken savunulabilir forward okuma birkaç hafta ötede.

## 2. Neden şimdi elaborate error-analysis "sonucu" YOK
Matured=0 iken FP/FN/segment/confusion **hesaplanamaz**. Bu batch bu analizleri **kod + test** olarak (sentetik veriyle doğrulanmış, eligibility-gated) hazır eder; gerçek çıktı ancak eşikler aşılınca üretilir. Kod, yetersiz veride "0" yerine **null** döner (uydurma yok).

## 3. Context Layer / feature adayları (yalnız bilimsel gerekçeli)
Canonical `getPatientContextForTenant` (point-in-time, tenant-safe, leakage-safe) T3'e %100 parity ile bağlı. T3 zaten şunları kullanıyor: leadTime, dow, hour, apptType, sameDay, firstAppt, priorAppt/showed/noshow/unreached, patientNoshowRate, callCountBefore, cityKnown, source, treatment, f082(segment no-show). **Yeni aday üretimi bu batch'te YAPILMADI** — mevcut set point-in-time ve yeterli; yeni feature ancak forward evidence olgunlaşıp error-analysis gerçek zayıflık gösterince, her biri için {availability timestamp, definition, SQL source, point-in-time koşulu, leakage riski, missingness, beklenen fayda} ile değerlendirilecek.

## 4. Model improvement framework (tasarım — bu batch'te model YOK)
Yeni model YALNIZCA: (a) **temporal (out-of-time)** split'te ROC/PR artışı, (b) calibration kötüleşmemesi, (c) subgroup collapse yok, (d) leakage yok, (e) gereksiz complexity yok → aksi halde **REJECT**. Random split yasak. Champion/challenger → shadow → forward evidence → human approval. **Otomatik retrain/aktivasyon YOK.**

## 5. AI mimari boşlukları (big-bang rewrite YOK)
Hedef: Data → Event Bus → Context/Feature → AI Services → Orchestrator → **Decision Engine → Action Engine** → Outcome → Learning (Safety/Policy/Observability yatay). Mevcut: modüler monolit + bağımsız AI servisleri + `call-action` (generate/review/apply) + `contract.ts`. **Eksik:** formal Event Bus, Decision Engine, Action Engine, birleşik evidence ledger. **Ama** bunları inşa etmek T3 forward-kanıtlanana kadar erken (kanıtsız sinyale karar/aksiyon altyapısı kurulmaz). AI servis başka servisi yönetmez; signal/evidence üretir, Decision Engine karar verir, Action Engine uygular.

## 6. Kapalı dallar (yeniden açma koşulu)
- **Operation prediction** — HISTORICALLY_WEAK (K1/L/1.20, ROC~0.51). Açma koşulu: yeni **klinik/tanısal** karar-öncesi veri. CRM eligibility ≠ operation propensity; hasta UI'ında doğrulanmamış yüzde **yok**.
- **Conversation intelligence** — NO_INCREMENTAL_VALUE (1.16–1.18, temporal split, ΔROC≈−0.017). Açma koşulu: prospektif ölçülen yeni sinyal (ör. diarization + yapılandırılmış sonuç kodu). Yeni feature mining / LLM-STT bütçesi **harcanmaz**.

## 7. Güvenlik (korunan invariantlar)
tenant isolation (SQL parametrik + fail-closed, tenant=1 fallback yok) · readonly evidence/eval monitor · otomatik intervention yok · T3 is_active=false · otomatik retrain/aktivasyon yok · provenance (`ml_predictions.model_version_id`, `as_of_ts`, `eventual_outcome`, `outcome_recorded_at`) · action ownership (mevcut `call-action` guard'ları). **Cross-tenant risk:** ledger `identity`=date|protocol|cutoff tenant-agnostic → gerçek multi-tenant başlamadan tenant-aware yapılmalı (kayıtlı risk, bu batch'te değiştirilmedi).

## 8. Kalan blocker'lar
1. **Matured evidence** (calendar-bound): eval/error-analysis gerçek çıktı için MIN_MATURED=100 & MIN_POSITIVE=20 bekliyor.
2. **Evidence ledger cron** aktif değil (ayrı operational gate).
3. **Ledger identity tenant-aware değil** (multi-tenant öncesi düzeltilmeli).

## 9. Phase 1.31 — Evidence & Outcome layer (additive)

Akış genişledi: `DATA → PREDICTION → SIGNAL → DECISION → OUTCOME → EVALUATION → ERROR ANALYSIS → LEARNING`.

Yeni pure katmanlar (DB write yok, action yok): `src/lib/ai/outcome.ts` (attendance/booking/operation/revenue resolver'ları — mevcut semantik reuse), `src/lib/ai/evidence.ts` (EvidenceRecord + deterministik evidenceId + metrics), `src/lib/ai/evaluation.ts` (sayım+eşik+durum; ağır metrikler Python'da).

| Halka | Phase 1.31 durumu |
|---|---|
| OUTCOME | ✅ pure resolver (point-in-time, UNKNOWN≠NEGATIVE, IMMATURE≠NEGATIVE); read-only dry-run gerçek veride |
| EVIDENCE | ✅ pure kayıt + provenance + tenant-safe; **persistence YOK → lineage partial (in-memory)** |
| EVALUATION | ✅ gating; T3 hâlâ **INSUFFICIENT_EVIDENCE** (attendance matured=0; tahminler gelecek randevulara ait) |
| LEARNING | ⛔ otomatik değil; retrain/aktivasyon yok (değişmedi) |

**LEARNING hâlâ otomatik DEĞİL.** T3 forward evidence yetersiz. Bkz. `docs/ai/phase-1.31-evidence-outcome.md`.

## 10. Phase 1.39 — Production Evidence Factory (durum: GO_FOR_WAITING)

Runtime evidence pipeline (ingest/maturation/repository) **kurulu ve çalışıyor**; sınırlı yazma 1.34B'de yapıldı (5 IMMATURE canary). Bu faz **observability** ekledi (read-only `evidence-health.ts` + pure `learning-state.ts`) ve **hiçbir production yazması yapmadı** (tüm tablolar delta=0).

Öğrenme-döngüsü mevcut durumu: **EVIDENCE_ACCUMULATING** — kalıcı IMMATURE=5, VALID=0. Bağlı randevular `bekliyor` (2026-09-11) → doğal terminal outcome yok → maturation write=0 (**GO_FOR_WAITING**). Sahte outcome/backfill YOK; T3 shadow-only (is_active=false). Eşikler MIN_MATURED=100, MIN_POSITIVE=20 → **INSUFFICIENT_EVIDENCE**. Detay: `docs/ai/phase-1.39-production-evidence-factory.md`.

## 11. Phase 1.40 — Error Intelligence (durum: GO_WITH_LIMITATIONS)

Evaluation-sonrası halkalar (error-intelligence → learning-hypothesis → model-comparison → extended state) **pure + read-only** kuruldu ve test edildi (21 test). Matured VALID=0 → gerçek hata/hipotez YOK → Learning Loop **5.0** (yapay artış yok). Bkz. docs/ai/phase-1.40-error-intelligence.md.

## 12. Phase 1.41 — Statistical Validation & Candidate Gate (GO_WITH_LIMITATIONS)

Candidate gate sertleştirildi: paired bootstrap CI + minimum effect + statistical/practical ayrımı + calibration + segment regression + temporal/untouched holdout (src/lib/ai/statistical-validation.ts, validateCandidate). compareModels artık CANDIDATE_PROMISING veremez. MODEL üretilmedi; Learning Loop 5.0. Bkz. docs/ai/phase-1.41-statistical-validation.md.
