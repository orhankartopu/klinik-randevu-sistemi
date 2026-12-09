# Phase 1.38.1 — Historical Evidence Audit Hardening

> **Executive Decision: `BACKFILL_READY_WITH_LIMITATIONS`** — **NO BACKFILL EXECUTED.** Sıfır prod yazması. Bu faz audit'in İDDİALARINI kodun FİİLİ ENFORCEMENT'ıyla eşitler.

## 1. Baseline
HEAD **470ea51** (Phase 1.38) · branch master · tracked working tree **temiz** · yalnız **5 `._`** (untouched). Yeni commit oluşturuldu; 470ea51 amend EDİLMEDİ.

## 2. Why Hardening Was Needed
Phase 1.38 raporu 45 kaydın backfill-eligible olduğunu ve şu alanların doğrulandığını iddia etti: correlation/signal/decision/evidence identity, predictionAt, outcomeAt, provenance, identity validity. Ancak `backfill_eligible()` **yalnız 7 koşulu** (appt/tenant/mature/temporal/model/canary/correlation-collision) enforce ediyordu. İddia edilen diğer koşullar **kod tarafından zorlanmıyordu** (informal varsayım). Ek olarak iki gerçek hata:
- **Lead-time day-of-month çıkarması** (`day(appt)-day(as_of)`) → ay/yıl sınırında YANLIŞ.
- **Collision yalnız correlation_id** ile → evidence_id collision kontrol edilmiyordu.

## 3. Production Safety
T3 is_active **false** · AI mode **review_only** · runtime/maturation write flags **unset** · maturation cron **yok** · shadow cron **değişmedi**.

## 4. Hardened Eligibility Contract (`validate_backfill_record`, 28 açık koşul)
1 pred_id_valid · 2 tenant_positive · 3 appt_id_exists · 4 appt_tenant_exists · 5 appt_tenant_match · 6 appt_status_exists · 7 outcome_matured · 8 outcome_consistent · 9 model_version_exists · 10 model_version_expected · 11 prediction_at_exists · 12 outcome_at_exists · 13 temporal_valid · 14 correlation_reconstructible · 15 signal_reconstructible · 16 decision_reconstructible · 17 evidence_reconstructible · 18 identities_non_empty · 19 evidence_deterministic · 20 no_evidence_collision (correlation **ve** evidence_id) · 21 not_canary · 22 provenance_reconstructible · 23 provenance_model_match · 24 entity_type_valid · 25 outcome_type_valid · 26 lead_non_negative · 27 no_pii · 28 no_missing_critical. **eligible = 28/28 True.**

Ayrıca düzeltilen bir **summary bug'ı**: `lead_days or -1` (falsy-0) → lead=0 kayıt yanlışlıkla temporal-not-ok sayılıyordu; gerçek `is not None and >= 0` ile düzeltildi + regresyon testi eklendi.

## 5. Historical Population
45 outcome-observed T3 · as_of **2026-09-01 (28) + 09-02 (17)** · model **t3-serve-v2** (inactive) · tenant 1 · forward-shadow scope.

## 6. Outcome Distribution
NO_SHOW **4** · ATTENDED **41** · UNKNOWN 0 · INVALID 0.

## 7. Appointment Linkage
linked **45/45** · missing 0 · tenant_mismatch 0 · status_mismatch 0 · identity_conflict 0.

## 8. Temporal Audit
predictionAt (as_of) 45/45 valid · outcomeAt (appt date) AVAILABLE_DATE **45** / UNKNOWN 0 / INVALID 0 · temporal ok **45** / invalid 0 (gerçek `datetime.date` aritmetiği).

## 9. Lead Time
min **0** · max **2** · median **1** (gerçek tarih aritmetiği). **SHORT-LEAD BIAS**: outcome-driven; fixed-lead-7d protokolünün temsili örneklemi DEĞİL.

## 10. Identity Reconstruction
correlation / signal / decision / evidence → hepsi **RECONSTRUCTIBLE** (deterministik, canary evidence_id deseniyle doğrulandı), all_reconstructible=**true**. Boş/`None` içeren kimlik → 18_identities_non_empty ile reddedilir.

## 11. Collision
correlation_collision **0** · evidence_id_collision **0** (deterministik evidence_id ile ayrı ayrı kontrol).

## 12. Provenance
runtime provenance: **YOK** (persist edilmemiş) · reconstructed provenance: sourceService=t3-no-show, modelVersion=t3-serve-v2, correlationId=t3:pred:{id}, predictionAt=as_of_ts → **RECONSTRUCTABLE_NOT_RUNTIME** · zorunlu limitation **`reconstructed_not_runtime`**.

## 13. Canary
historical **45** · canary **5** (693–697) · intersection **∅** · canary state ai_evidence=**IMMATURE**, appt=bekliyor → **dokunulmadı**. Hard-coded invariant (`CANARY_PRED_IDS`) ile eligibility'den hariç.

## 14. Tenant
tenant 1 → **45** eligible · tenant 2 → **0** (izolasyon; tenant-1 kayıtları sızmaz). TENANT_ID fail-closed, fallback yok.

## 15. PII
pii_hits **0** (record_has_pii tarayıcısı + artefakt taraması). Yalnız teknik ID.

## 16. Production Mutation Proof
| Tablo | Before | After | Δ |
|---|---|---|---|
| ai_evidence (count/max_id) | 5/17 | 5/17 | **0** |
| ml_predictions | 288 | 288 | **0** |
| appointments | 122528 | 122528 | **0** |
patients/call_logs/call_ai_suggestions/recalls/waitlist: **hiç yazılmadı** (SELECT-only, `readonly=True`; statik test _Q/_CORR_Q/_EVID_Q'nun SELECT-only olduğunu + hiçbir writer çağrısı olmadığını kanıtlar).

## 17. T3 Evaluation
outcome-observed **45** · persistent VALID ai_evidence **0** · NO_SHOW **4** · ATTENDED **41** · MIN_MATURED 100 · MIN_POSITIVE 20 → **INSUFFICIENT_EVIDENCE**. ROC/PR/Brier/Calibration = **N/A**.

## 18. Scientific Boundary
outcome-observed (45) ≠ evidence-ready (mekanik uygun) ≠ validated evidence (persist edilmemiş) ≠ evaluation-ready (INSUFFICIENT) ≠ causal evidence (kanıt yok). Hardening audit **doğruluğunu** artırdı, gerçek-dünya öğrenmesini değil.

## 19. Future Backfill Recommendation
**Execute ETME.** Gelecekte ayrı, açık bir GO gate altında düşünülebilir; zorunlu limitations: `reconstructed_not_runtime`, `short_lead_biased`, `not_representative`, `evaluation_insufficient`; kanary hariç; idempotent + append-only (UNIQUE tenant+evidence_id).

## 20. Tests
`test_phase138_audit` **18/18** (tarih sınırı, evidence_id collision, 28-check, identity, PII, SQL-safety, lead-0 regresyon) · `test_forward_evidence_monitor` 23 · `test_t3_evaluation` 15 · Full JS suite **274/274** · TSC **0**.

## 21. Git
HEAD → yeni commit (aşağıda) · push **YOK** · 470ea51 amend edilmedi · working tree tracked-clean (yalnız 5 `._`).
