# Phase 1.38 — Historical T3 Evidence Backfill Readiness Audit

> **Executive Decision: `BACKFILL_READY_WITH_LIMITATIONS`** — bu yalnız bir READINESS kararıdır; **backfill YAPILMADI**, hiçbir prod yazması olmadı.

Salt-okuma denetim. Soru: *45 outcome-gözlemli T3 tahmini, gelecekteki açık bir fazda kalıcı ai_evidence'a güvenle ve dürüstçe dönüştürülebilir mi?* Cevap: mekanik olarak **evet ve reprodüksiyonlu** — ama bilimsel sınırlarla (aşağıda). Reprodüksiyon: `scripts/ml/phase138_historical_evidence_audit.py` (read-only).

## 1. Baseline
HEAD **352b3a0** · branch master · tracked working tree **temiz** · yalnız **5 `._`** AppleDouble (untracked, **dokunulmadı**).

## 2. Production Safety
T3 is_active **false** · AI mode **review_only** · `AI_EVIDENCE_RUNTIME_WRITE`/`AI_EVIDENCE_MATURATION_WRITE` **unset** · maturation cron **yok** · shadow cron `0 6 * * *` **değişmedi**. → güvenli.

## 3. Historical Population
Outcome-gözlemli T3 (`eventual_outcome IS NOT NULL`) = **45** (recompute). Tarih: as_of **2026-09-01 (28) + 2026-09-02 (17)**. Tümü model **t3-serve-v2** (is_active=false), tenant **1**. Kanary 693–697 bu kümede **DEĞİL** (onların eventual_outcome NULL).

## 4. Outcome Distribution
POSITIVE/NO_SHOW **4** · NEGATIVE/ATTENDED **41** · UNKNOWN **0** · IMMATURE **0** · INVALID **0**. (NO_SHOW = modelin pozitif etiketi; "kötü sonuç" anlamı taşımaz.)

## 5. Appointment Linkage
linked **45/45** · missing **0** · tenant_mismatch **0** · status_mismatch **0** (41 geldi↔eo=0, 4 gelmedi↔eo=1 — tam tutarlı) · identity_conflict **0**.

## 6. Temporal Audit
valid **45** · unknown 0 · invalid 0. appt_date ≥ as_of_date her kayıtta; negatif lead yok. **Lead 0–2 gün** (bkz. §11 seçim yanlılığı).

## 7. Evidence Contract Reconstructability
| Alan | Durum |
|---|---|
| correlation_id (`t3:pred:<id>`) | RECONSTRUCTIBLE (deterministik) |
| signal_id (`T3_NO_SHOW_RISK:appointment:<apptId>:t3-serve-v2`) | RECONSTRUCTIBLE |
| decision_id (`dec:1:<corr>:REVIEW_REQUIRED:<signal>`) | RECONSTRUCTIBLE (gerçek canary evidence deseniyle birebir) |
| evidence_id (`ev:1:<decision>:APPOINTMENT_ATTENDANCE:<outcomeAt>`) | RECONSTRUCTIBLE (deterministik idempotency anahtarı) |
| prediction_at (as_of_ts) | AVAILABLE |
| outcome_at (appt date) | AVAILABLE (matured) |
| model_version | AVAILABLE |
| entity (appointment) | AVAILABLE |
| lead_time | AVAILABLE |
| provenance (sourceService=t3-no-show, modelVersion=t3-serve-v2) | RECONSTRUCTIBLE — **ama runtime provenance DEĞİL** (§9) |

## 8. Persistent Evidence Collision
Mevcut ai_evidence = **5 satır = kanary 693–697 (IMMATURE)**. 45 kaydın hiçbiri için ai_evidence **YOK** → collision **0**.

## 9. Signal/Decision Reconstruction — kritik ayrım
Kimlikler deterministik olarak yeniden kurulabilir; ANCAK bu 45 tahmin runtime evidence-ingestion'dan ÖNCE üretilmiş shadow tahminleridir → **çalışma anında bir karar PERSIST EDİLMEDİ**. Durum: **`RECONSTRUCTABLE_FOR_EVIDENCE` ama `NOT_RUNTIME_PROVENANCE`**. Backfill evidence'ı `limitations` alanında **`reconstructed_not_runtime`** taşımalıdır. Uydurma karar/kimlik YOK.

## 10. Identity / Idempotency
deterministic **evet** (aynı girdi → aynı evidence_id) · tenant-scoped **evet** (`UNIQUE(tenant_id, evidence_id)`) · collision **hayır** · UPDATE/DELETE/duplicate yolu **yok**.

## 11. Selection Bias — bilimsel dürüstlük
45 matured kayıt **kısa-lead (0–2 gün)**: yakın-tarihli randevular en hızlı olgunlaştığı için outcome-driven biçimde bu alt-küme olgunlaştı. Bu, **fixed-lead-7d forward protokolünün temsili örneklemi DEĞİLDİR** → **NOT A REPRESENTATIVE POPULATION SAMPLE.** Bu fazda düzeltme/yeniden-ağırlıklandırma **yapılmadı**.

## 12. Five Canary Isolation
historical 45 ∩ canary {693,694,695,696,697} = **∅ (0)**. Kanaryalar IMMATURE (appt bekliyor, 2026-09-11) — **dokunulmadı**, eligibility'e **dahil edilmedi**.

## 13. PII
Üretilen JSON/MD artefaktlarda telefon/e-posta/isim/adres/transkript **0 hit**. Yalnız teknik ID'ler.

## 14. Production Mutation Proof
| Tablo | Before | After | Δ |
|---|---|---|---|
| ai_evidence (count / max_id) | 5 / 17 | 5 / 17 | **0** |
| ml_predictions | 288 | 288 | **0** |
| appointments | 122528 | 122528 | **0** |
Ayrıca patients/call_logs/call_ai_suggestions/recalls/waitlist'e **hiç** yazılmadı (script SELECT-only, `readonly=True`; statik test INSERT/UPDATE/DELETE yokluğunu kanıtlar).

## 15. T3 Evaluation
outcome-observed **45** · persistent VALID evidence **0** · NO_SHOW **4** · ATTENDED **41** · MIN_MATURED **100** · MIN_POSITIVE **20** → **INSUFFICIENT_EVIDENCE**. Metrics: ROC-AUC / PR-AUC / Brier / Calibration = **N/A** (resmi olmayan metrik hesaplanmadı). Backfill YAPILSA bile: 45 matured / 4 positive → yine **INSUFFICIENT**.

## 16. Learning Loop (mevcut gerçek)
`DATA → PREDICTION(aktif shadow) → SIGNAL → DECISION → OUTCOME(45 gözlemli) → EVIDENCE(5 canary, VALID persistent=0) → MATURATION(kurulu, çalıştırılmadı) → EVALUATION(INSUFFICIENT)`. Döngü **tam aktif DEĞİL**; LEARNING otomatik değil.

## 17. Scientific Boundary
**Kanıtlanan:** 45 tahmin geçerli, kanonik, deterministik olarak appointment'a bağlanabilir, tenant-safe, temporal-safe, collision'sız; kimlikler yeniden kurulabilir; backfill mekaniği güvenli ve reprodüksiyonlu. **Kanıtlanmayan:** T3'ün forward geçerliliği (INSUFFICIENT); 45'in temsili olduğu (değil, kısa-lead yanlı); T3'ün nedensel/ticari etkisi. *45 outcome-observed ≠ 45 validated evidence; 45 evidence ≠ T3 validated; evaluation-ready ≠ causally effective.*

## 18. Recommendation
**Şimdi backfill YAPMA.** Gelecekte backfill **düşünülebilir** ama **ayrı, açık bir GO gate** gerektirir; o gate şunları taşımalı: (a) evidence `limitations`'a `backfill` + `reconstructed_not_runtime` + `short_lead_biased`, (b) idempotent yazım (UNIQUE tenant+evidence_id), (c) kanaryaların hariç tutulması, (d) backfill sonrası bile INSUFFICIENT kalacağının açıkça belirtilmesi, (e) evaluation için temsili (fixed-lead-7d) popülasyonun ayrıca olgunlaşmasının beklenmesi.

## 19. Tests
Python: `test_phase138_audit` **15/15** · `test_forward_evidence_monitor` 23 · `test_t3_evaluation` 15 — hepsi OK. Full JS suite **274/274** · TSC **0**.

## 20. Git
HEAD → yeni commit (aşağıda) · push **YOK** · working tree commit sonrası yalnız `._` junk.
