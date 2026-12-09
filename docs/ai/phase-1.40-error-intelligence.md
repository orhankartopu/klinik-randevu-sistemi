# Phase 1.40 — Error Intelligence & Learning Hypothesis Engine

> **Decision: `GO_WITH_LIMITATIONS`** — Evaluation-sonrası öğrenme altyapısı (error-intelligence → hypothesis → model-comparison → extended state) **pure + read-only** olarak kuruldu ve test edildi. Ama matured VALID evidence = **0** olduğundan gerçek hata/hipotez üretimi henüz yok → **Learning Loop = 5.0** (yapay artış YOK). Gerçek analiz 2026-09-11 randevu sonuçlarıyla kendiliğinden başlar.

## Ne yapıldı (dosya dosya, hepsi PURE/READ-ONLY)
- `src/lib/ai/error-intelligence.ts` — deterministik hata sınıflandırma (TP/TN/FP/FN + IMMATURE/UNKNOWN/TEMPORAL_INVALID/DATA_QUALITY, hata SAYILMAZ), Wilson CI, segment sinyal gücü (INSUFFICIENT<30 / DESCRIPTIVE<100 / WEAK / ROBUST=yüksek bar), effect metrics + adequacy, `summarizeErrors`.
- `src/lib/ai/learning-hypothesis.ts` — Error Intelligence'tan **PROPOSED** hipotezler; association dili (causal/ROI YASAK); yetersiz örneklem/temporal-invalid/leakage → hipotez YOK; otomatik SUPPORTED YOK.
- `src/lib/ai/model-comparison.ts` — BASELINE vs CANDIDATE sözleşmesi + gate: temporal+untouched holdout zorunlu, PR-AUC iyileşmesi + calibration bozulmaması → en fazla `CANDIDATE_PROMISING` (yine forward gerekli). **Model üretilmedi.**
- `src/lib/ai/learning-state.ts` — genişletildi: +ERROR_ANALYSIS_READY/HYPOTHESIS_READY/CANDIDATE_VALIDATION (geriye uyumlu; eski testler yeşil). **LEARNING_READY asla otomatik.**
- `scripts/ml/learning-intelligence-health.ts` — SALT-OKUMA: evidence→error→hypothesis→state per-tenant raporu.
- `tests/ai-error-intelligence.test.ts` — 21 test.

## Ne YAPILMADI
Yeni model YOK · model activation YOK · autonomous learning/action YOK · production prediction değişikliği YOK · T3 activation YOK · **migration/persistence YOK** (0 matured evidence → error tablosu prematüre; ayrı gate) · CRM/business write YOK · PII kopyası YOK · threshold gevşetme YOK.

## Learning Loop state (tenant bazında)
tenant 1: **EVIDENCE_ACCUMULATING** (IMMATURE=5, VALID=0, errors n=0/INSUFFICIENT, hypotheses=0). tenant 2: **BOOTSTRAP** (evidence yok). İzolasyon kanıtlı (tenant 2 → tenant 1 verisini görmez).

## Error Intelligence (mevcut gerçek)
total errors **0** · FP 0 · FN 0 · TP 0 · TN 0 · INSUFFICIENT_EVIDENCE. (matured VALID=0 → sınıflandırılacak kayıt yok — dürüst.)

## Hypotheses
total **0** (matured evidence yok → hipotez üretilmedi). PROPOSED/TESTED/SUPPORTED hepsi 0.

## Bilimsel sınırlar (WHAT WE KNOW / INFER / DON'T KNOW)
- **KNOW:** altyapı pure, deterministik, test-edilmiş; kalıcı evidence 5 IMMATURE; 0 matured.
- **INFER:** olgunlaşınca pipeline hata/hipotez üretecek (kod hazır).
- **DON'T KNOW:** T3'ün forward geçerliliği, herhangi bir segment sinyali, nedensellik, iş etkisi — **hiçbiri kanıtlı değil.**
- association ≠ causality · small sample ≠ signal · historical ≠ forward · representative_id gerçek agent DEĞİL (proxy) · prediction confidence ≠ probability.

## Production safety
T3 shadow-only (is_active=false) · AI mode review_only · learning write flag kavramı OFF-default · **AI tablolarına (ai_evidence/ml_predictions/call_ai_suggestions) sıfır yazma** · appointments/patients/call_logs snapshot-penceresi deltaları = **canlı call-center trafiği** (bu fazın kodu DEĞİL; yalnız read-only + pure TS) · canaries/09-11 outcomes dokunulmadı.

## Score
Learning Loop **5.0** (değişmedi — gerçek matured evidence yok; §14/§29). "Phase 1.40 infrastructure readiness" ayrı metrik olarak: error-analysis + hypothesis + model-comparison katmanları **hazır ve test-edilmiş** (7.0–7.5 halkalarının KODU mevcut, ama VERİSİ yok). Skor ancak 09-11 sonrası matured VALID + gerçek analiz ile yükselir.
