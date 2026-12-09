# Phase 1.30 — Signal Policy + Decision Intelligence Foundation

Akış: `AI SERVICES → UnifiedSignal → SIGNAL POLICY → Decision Core → SHADOW/REVIEW → EVIDENCE`.
Bu faz **signal governance**'dır — daha fazla AI değil. Amaç: her AI sinyalinin *ne anlama geldiği, ne zaman geçerli, hangi kanıtla, hangi tenant/entity'ye ait, ne kadar güvenilir ve Decision Core'a hangi koşulda girebileceği* sorusunun deterministik cevabını merkezîleştirmek.

## Neden policy layer
Sistem bundan sonra `AI service → signal` üretecek. Sinyal semantiği merkezî değilse Decision Engine "garbage in → garbage decision" üretir. `signal-policy.ts` bu semantiği tek, pure, test edilebilir yerde toplar; `decision-core.ts` artık T3/call/freshness'e özgü hard-coded iş kuralı içermez, yalnız policy sonucunu yönlendirir.

## Dosyalar
- `src/lib/ai/signal-policy.ts` — **PURE** governance: `applySignalPolicy`, `dedupeSignals`, `assessCompatibility`, `ENTITY_FOR_TYPE`, kanonik `PolicyStatus`.
- `src/lib/ai/decision-core.ts` — policy'yi tüketir; `PolicyStatus` re-export (duplicate enum yok).
- `src/lib/ai/shadow-pipeline.ts` — akışa policy adımı + governance metrikleri eklendi (eski metrik adları korundu).

## Signal semantics
| Tip | Entity | Safety | Value | Confidence |
|---|---|---|---|---|
| T3_NO_SHOW_RISK | appointment | SHADOW_EVIDENCE_ONLY | kalibre olasılık | **null** (probability ≠ confidence) |
| CALL_OBJECTION | call | OBSERVATIONAL | primary objection | varsa call confidence (predictive-conversion DEĞİL) |
| PATIENT_HISTORY | patient | (tanımlı) | — | — (production sinyali ÜRETİLMİYOR; sahte sinyal yok) |

## Freshness semantics (generic 48h YOK)
- `expiresAt` geçmişse → **STALE** (dışlanır).
- **T3**: geçerlilik appointment yaşam döngüsüne bağlı; sinyal appointment tarihini taşımadığından semantik veri yok → **FRESHNESS_UNKNOWN → REVIEW** (bilimsel olarak daha güvenli; kafadan pencere üretilmez).
- **CALL_OBJECTION**: gözlemsel; explicit expiry yoksa uydurma pencere YOK → OK.
- **PATIENT_HISTORY**: as-of snapshot → OK.

## Confidence semantics
`probability ≠ confidence`. T3 confidence null → düşük-confidence reddi DEĞİL. LOW_CONFIDENCE **yalnız çağıran açık eşik verirse** işaretlenir (uydurma threshold yok).

## Tenant / Provenance / Entity
- Tenant: pozitif tam sayı; signal.tenantId === ctx.tenantId; mismatch → **REJECTED_TENANT** (fail-closed, tenant=1 fallback yok, session bypass yok).
- Provenance min: sourceService + correlationId + evidence-ref; eksik → **PROVENANCE_MISSING** (eligible=false). Ham transcript/telefon/isim/PII taşınmaz (evidence yalnız `{field, ref}`).
- Entity/type uyumu (`ENTITY_FOR_TYPE`): uyumsuz → **ENTITY_MISMATCH** (REJECTED_INVALID).

## Correlation
- CALL_OBJECTION → `call_logs.correlation_id` (gerçek).
- T3 → `t3:pred:<prediction-id>` = **sinyal-yaşamdöngüsü teknik kimliği** (prediction'ın kendi DB kimliği). Bu bir call/patient-communication correlation'ı DEĞİL, astera_call_id DEĞİL, geçmiş olaya yapıştırılmış uydurma DEĞİL.

## Dedup / Compatibility
- Dedup: deterministik `signalId` üzerinden; mükerrer → **DUPLICATE**, tek seçim (yeni persistence yok).
- Compatibility: çelişki **yalnız AYNI entity** (entityType+entityId) için farklı value varsa → **CONFLICT**. Farklı entity'ler otomatik çelişki DEĞİL → ayrı inceleme (combined-intelligence iddiası yok).

## Decision flow
`dedupe → applySignalPolicy → eligible → assessCompatibility → NO_ACTION | REVIEW_REQUIRED`. Yeni DecisionType YOK (ACTION/EXECUTE/SEND/BOOK/CALL yok). `actionable` her zaman **false**.

## Safety / invariantlar (testli)
invalid → asla ACTION · T3 → asla ACTION · cross-tenant → yabancı sinyal karara girmez · missing provenance → asla eligible · same input → same decisionId · duplicate → benzersiz seçim · farklı entity → otomatik conflict yok · policy DB mutasyon yapamaz (pure; static import testi). Tümü `tests/ai-signal-policy.test.ts` (30) + `ai-signal-decision.test.ts` (20) + `ai-shadow-pipeline.test.ts` (9).

## Scientific limitations (değişmedi)
T3: INSUFFICIENT_EVIDENCE (risk estimate only). Conversation: NO_INCREMENTAL_VALUE. Operation: HISTORICALLY_WEAK. Hiçbir "conversion increased / causal / best response / patient will attend/undergo" iddiası YOK. Decision Core = review routing only.

## Future Action Engine boundary
Action Engine bu fazda YOK ve sonraki ayrı gate'tir; yalnız human review sonrası, açık onayla eklenir. Policy `actionable=false` sözleşmesi bu sınırı kod seviyesinde sabitler.

## Persistence
YOK (bilinçli). Migration/table yok; observability = shadow metrics + structured (PII'siz) çıktı. Kalıcı lineage gerekirse ayrı gate.
