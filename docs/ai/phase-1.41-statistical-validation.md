# Phase 1.41 — Statistical Validation Hardening & Candidate Gate

> **Decision: `GO_WITH_LIMITATIONS`** — candidate gate istatistiksel olarak sertleştirildi (paired bootstrap CI + minimum effect + statistical/practical ayrımı + calibration + segment regression + temporal/untouched holdout + obs-set hash). MODEL üretilmedi, production'a dokunulmadı, T3 shadow-only. **Learning Loop = 5.0** (yapay artış yok; gerçek matured evidence hâlâ 0).

## Audit bulgusu
Eski `model-comparison.compareModels` yalnız **agregat** metrik kullanıyordu: `candidate PR-AUC > baseline PR-AUC` + calibration → `CANDIDATE_PROMISING`. Sorun: 0.300→0.301 gibi belirsiz farkı "promising" sayabiliyordu; **paired karşılaştırma / uncertainty / minimum effect / segment regression / holdout leakage** kontrolü yoktu. Per-observation veri yoktu (bootstrap imkânsızdı).

## Implemented (pure)
- **`src/lib/ai/statistical-validation.ts`** (yeni, yetkili gate): `prAuc`/`rocAuc`, `mulberry32` (seed'li reproducible RNG — Math.random YOK), `bootstrapPairedDelta` (paired %95 CI, güvenilmezse `UNCERTAINTY_UNAVAILABLE`), `practicalEffectGate`, `statisticalSupport`, `calibrationRegression`, `segmentRegression`, `observationSetHash` (PII'siz canonical entity IDs), **`validateCandidate`** (sıralı 11 gate + provenance).
- **`src/lib/ai/model-comparison.ts`** (revize): `compareModels` artık en fazla `AGGREGATE_IMPROVEMENT_UNVERIFIED` verir (CANDIDATE_PROMISING VEREMEZ); yetkili gate `validateCandidate`'e köprü.
- **`scripts/ml/statistical-validation-health.ts`** (read-only): config + 0 candidate + learning state.
- **`tests/ai-statistical-validation.test.ts`** (24 test), `tests/ai-error-intelligence.test.ts` güncellendi.

## Statistical validation — gerçekten implement edilenler
| Bileşen | Durum |
|---|---|
| paired comparison (aynı entity set) | ✅ obs-set hash + PairedObservation |
| paired bootstrap CI (seed) | ✅ reproducible; unreliable → UNCERTAINTY_UNAVAILABLE |
| minimum effect (practical) | ✅ MIN_PR_AUC_ABSOLUTE_DELTA=0.02 (ön-kayıtlı, veriden sonra AYARLANMAZ) |
| statistical ≠ practical | ✅ iki ayrı gate (CI>0 **ve** delta≥effect) |
| calibration | ✅ candidateGap ≤ baselineGap (yön doğru) |
| segment regression | ✅ n≥30 & pos≥5 & delta≤−0.10 → BLOCKED(priority)/REVIEW |
| temporal + untouched holdout | ✅ zorunlu; random split reddedilir |
| holdout leakage (§34) | ✅ selectionHoldoutSeparate=false → VALIDATION_BLOCKED |

## Candidate gate: eski vs yeni
**Eski:** PR-AUC agregat iyileşme → PROMISING. **Yeni:** `CANDIDATE_PROMISING` yalnız — paired + temporal/untouched holdout + n≥100 + pos≥20 + practical effect (Δ≥0.02) + bootstrap CI tamamen>0 + calibration bozulmamış + kritik segment regresyonu yok — hepsi geçerse. Aksi: `INSUFFICIENT_EVIDENCE / REQUIRES_TEMPORAL_HOLDOUT / COMPARISON_NOT_PAIRED / NO_PRACTICAL_IMPROVEMENT / STATISTICAL_SUPPORT_INSUFFICIENT / UNCERTAINTY_UNAVAILABLE / CALIBRATION_REGRESSION / SEGMENT_REGRESSION_BLOCKED / SEGMENT_REGRESSION_REVIEW / VALIDATION_BLOCKED`.

## Current real data (fake candidate ÜRETİLMEDİ)
evidence 5 (IMMATURE 5, VALID 0) · error count 0 · hypothesis count 0 · **candidate count 0**. tenant 1: EVIDENCE_ACCUMULATING · tenant 2: BOOTSTRAP.

## Safety
T3 shadow-only (false) · AI action review_only · model activation YOK · training job YOK · prediction logic değişmedi · **AI tablolarına (ai_evidence/ml_predictions/call_ai_suggestions) 0 yazma** · migration YOK · tenant fail-closed · canaries + 5 IMMATURE evidence dokunulmadı.

## Scientific limitations (WHAT WE KNOW / INFER / DON'T KNOW)
- **KNOW:** gate pure, deterministik, seed-reproducible, 24 test; agregat-only zayıflık kapatıldı.
- **INFER:** gerçek candidate + holdout oluşunca gate anlamlı ayrım yapacak.
- **DON'T KNOW:** herhangi bir candidate'ın gerçekten daha iyi/geçerli/nedensel/kârlı olduğu — hiçbiri yok/kanıtlı değil.
- `CANDIDATE_PROMISING ≠ VALIDATED ≠ CAUSAL ≠ BUSINESS ROI ≠ PRODUCTION SAFE`. statistical ≠ practical. association ≠ causality. random split ≠ validation. representative_id gerçek agent değil.

## Score
**Learning Loop = 5.0** (değişmedi; gerçek matured evidence yok). "Phase 1.41 statistical validation infrastructure readiness": candidate gate katmanı **hazır+test-edilmiş** (skor tablosundaki 8.0 halkasının KODU), ama VERİSİ (candidate model + holdout) yok. Skor ancak gerçek matured evidence + candidate + forward validation ile yükselir.
