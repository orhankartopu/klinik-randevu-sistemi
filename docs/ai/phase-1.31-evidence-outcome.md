# Phase 1.31 — Evidence & Outcome Layer

Ana soru: *"AI ne söyledi?"* değil, ***"AI'nın söylediğinin sonrasında ne oldu?"*** Zincir:
`SOURCE EVENT → AI SIGNAL → DECISION → OUTCOME → EVALUATION`, her halka provenance ile izlenebilir.
Bu faz **more AI değil**; observability + provenance + outcome linkage + evaluation foundation. DB write yok, migration yok, action yok, yeni model/LLM/STT yok.

## 1. Evidence model (`src/lib/ai/evidence.ts`, pure)
`EvidenceRecord` bir decision'ı (dolayısıyla sinyali) sonucuna bağlar: evidenceId (deterministik), tenantId, correlationId, signalIds, decisionId, entity, predictionAt, outcome(type/status/fact/at), leadTimeMs, quality (VALID/IMMATURE/UNKNOWN/INVALID), provenance, limitations. PII/telefon/isim/transcript **yok**. "model doğru" **demez** — yalnız bağlar.

## 2. Outcome model (`src/lib/ai/outcome.ts`, pure)
`OutcomeType`: APPOINTMENT_ATTENDANCE, OPERATION, BOOKING, REVENUE. `OutcomeStatus`: POSITIVE/NEGATIVE/UNKNOWN/IMMATURE. `OutcomeFact` (valence-bağımsız ham gerçek): ATTENDED/NO_SHOW/OPERATED/BOOKED/REVENUE/NONE.

## 3. Maturity
Sonuç hemen ölçülebilir olmayabilir. `bekliyor`/gelecek randevu → **IMMATURE** (sonuç değil). Yalnız gerçekleşmiş (POSITIVE/NEGATIVE) matured'dır. Keyfi gözlem penceresi **üretilmez**.

## 4. Point-in-time
Yalnız `predictionAt` **sonrası** gerçekleşen olay OUTCOME'dur; öncesi CONTEXT (feature). Booking = `appointment.date > call.date` (conversion_training_base ile aynı); operation = predictionAt sonrası `type=operasyon & status=geldi`.

## 5. Leakage firewall
`revenue`, future appointment/operation/attendance/call/patient-status **prediction feature DEĞİL** — yalnız OUTCOME. Belirsiz outcomeAt → **uydurma timestamp yok** (null; evidenceId `:immature`).

## 6. T3 linkage
T3 (`ml_predictions`) → attendance outcome (tahmin edilen randevunun kendi durumu). Mevcut `matchOutcomesT3` semantiği **reuse**: geldi=ATTENDED, gelmedi=NO_SHOW, iptal/ulaşılamadı=UNKNOWN, bekliyor=IMMATURE. Fixed-lead(7d)/maturity/positive kuralları **değişmedi**. Dry-run: T3 tahminleri gelecek/pending randevulara ait → attendance **IMMATURE**, T3 evaluation = **INSUFFICIENT_EVIDENCE** (matured=0). "model validated" **YASAK** (MIN_MATURED=100, MIN_POSITIVE=20).

## 7. Call linkage
`call_ai_suggestions` → CALL_OBJECTION signal (OBSERVATIONAL) → booking/attendance/operation outcome. Predictive-conversion / causal claim **yok**. Dry-run: call → booking (call sonrası ilk randevu).

## 8–10. Booking / Attendance / Operation
Booking: `appointment_after_call` semantiği (a.date > call.date). Attendance: T3 label semantiği. Operation: `operasyon+geldi`, yokluk **NEGATIVE değil UNKNOWN** (keyfi pencere yok). Operation candidate prediction **yeniden açılmadı** (HISTORICALLY_WEAK korunur); yalnız gerçek outcome temsil edilir.

## 11. Revenue
Yalnız **descriptive** OUTCOME. Feature/decision-input/causal/ROI **DEĞİL**. Medisis lifetime revenue prediction-time feature **olamaz**; yalnız post-outcome betimleyici değer (`limitations: descriptive_only, not_feature, not_causal, not_roi`).

## 12. Provenance
Her outcome kaynak entity'sini taşır (sourceEntityType/Id — internal kimlik, PII değil). Correlation: call → `call_logs.correlation_id`; T3 → `t3:pred:<id>` (**sinyal-yaşamdöngüsü teknik kimliği**; call/patient-communication correlation'ı DEĞİL, astera DEĞİL).

## 13. Tenant isolation
Tüm evidence/evaluation tenant-scoped. `evaluateT3Evidence` yalnız `r.tenantId === input.tenantId` kayıtları toplar. Cross-tenant asla karışmaz; tenant≤0 fail-closed; tenant=1 fallback yok. Dry-run: tenant=2 → 0 (izolasyon kanıtı).

## 14. Evaluation boundary (`src/lib/ai/evaluation.ts`, pure)
Yalnız sayım + eşik + durum. INSUFFICIENT_EVIDENCE iken `metrics=null` (sahte "0.00" yok; "yetersiz veri" ≠ "başarısız"). **Ağır metrikler (AUC/PR/Brier/lift/kalibrasyon/confusion/segment) `scripts/ml/t3_evaluation.py` + `forward_evidence_monitor.py`'de**; TS motoru tekrar yazmaz (duplikasyon önleme).

## 15. Scientific limitations
Association ≠ causality; treatment effect/RCT yok. T3 INSUFFICIENT_EVIDENCE, Conversation NO_INCREMENTAL_VALUE, Operation HISTORICALLY_WEAK — hiçbiri yükseltilmedi.

## 16. Persistence boundary
**Migration YOK, tablo YOK** (bilinçli). Evidence in-memory türetilir; observability = metrics + PII'siz çıktı. Bu yüzden data lineage **partial** (kalıcı değil). Kalıcı lineage ayrı gate (additive tablo tasarımı raporlanır, uygulanmaz).

## 17. Future Learning Loop
`DATA → PREDICTION → SIGNAL → DECISION → OUTCOME → EVALUATION → ERROR ANALYSIS → LEARNING`. LEARNING otomatik **değil**; retrain/aktivasyon yok. Evidence katmanı gelecekte human-review outcome + matured T3 ile evaluation-ready hale gelince kapanır.
