# PHASE 1.34A — Runtime Evidence Ingestion Preflight (READ-ONLY)

**Tarih:** 2026-09-04 · **Baseline:** df88577 (master) · **DB:** acrandevu @ PostgreSQL 16.14
**Kapsam:** T3 shadow → signal → decision → outcome → evidence zincirinin production runtime write
ÖNCESİ tamamen READ-ONLY doğrulaması. **ai_evidence WRITE = 0** (count START=END=0, maxid=NULL).

## Executive Decision
**GO_FOR_IMPLEMENTATION.** Zincirin identity/tenant/provenance/idempotency/outcome/timestamp/PII/safety
koşulları gerçek 189 production T3 prediction üzerinde READ-ONLY kanıtlandı. Runtime writer HENÜZ YOK
(Phase 1.34B). BLOCKER yok. Bu faz GO_FOR_LIVE_WRITE VERMEZ.

## Baseline
HEAD df88577, branch master, working tree tracked-clean (yalnız 5 `._` AppleDouble — dokunulmadı).
Listeler branch @4705aa9 dokunulmadı.

## Production State
randevu-app Up (restarts=0, dokunulmadı) · db-randevu Up 5w · ntfy dokunulmadı · /giris=200 ·
AI action mode=**review_only** · T3 is_active=**false**. Hiçbir container restart/recreate YAPILMADI.

## Database
ai_evidence EXISTS, 20 kolon, count=0. Schema/constraint/index Phase 1.33 ile **%100 parity**
(FK=0, trigger=0, PK(id)+UNIQUE(tenant_id,evidence_id)+4 query index, 5 CHECK). Değiştirilmedi.

## T3 Source
`scripts/ml/forward-shadow.ts` → `ml_predictions` (prediction_type='T3', 06:00 cron, HORIZON=7, is_active=false).
ml_predictions gerçek kolonlar: id, tenant_id, prediction_type, entity_type, **entity_id** (appointment),
model_version_id, feature_set_version, **as_of_ts** (point-in-time), probability, risk_band, explanation,
prediction_ts, available_at, eventual_outcome, outcome_recorded_at, created_at.
- **prediction identity:** ml_predictions.id (PK) → correlation `t3:pred:{id}` (deterministik).
- **timestamp:** predictionAt = `as_of_ts` (00:00 point-in-time). `new Date()` KULLANILMIYOR. (bkz. Warning W2)
- **model version:** `ml_model_versions.model_version` = `t3-serve-v2` (DB değeri, TS'de hard-coded DEĞİL).

## Signal
`t3ToSignal`: signalId=`T3_NO_SHOW_RISK:appointment:{apptId}:{modelVersion}` (deterministik); **value=probability,
confidence=null** (probability≠confidence); sourceService=`t3-no-show`; evidence=[{riskBand}] (PII yok);
safety=**SHADOW_EVIDENCE_ONLY**; limitations=[t3_inactive, forward_evidence_insufficient, shadow_only,
not_business_roi]. `validateSignal` fail-closed (tenant/entity/type/provenance/correlation/confidence).

## Decision
`decide` → yalnız **NO_ACTION / REVIEW_REQUIRED**. `actionable` alanı DecisionResult'ta YOK.
Geçerli T3 sinyali → REVIEW_REQUIRED (aksiyon yok). Cross-tenant/geçersiz → NO_ACTION (fail-closed).
`applySignalPolicy`: `actionable:false` tip-seviyesi sabit; SHADOW_EVIDENCE_ONLY aksiyona yol açamaz.

## Outcome
`resolveAttendanceOutcome`: geldi→POSITIVE/ATTENDED · gelmedi→NEGATIVE/NO_SHOW · bekliyor→IMMATURE ·
iptal/ulasilamadi→UNKNOWN. UNKNOWN≠NEGATIVE, IMMATURE≠NEGATIVE. Değiştirilmedi.
**Production dağılımı (189 T3):** IMMATURE=133, POSITIVE(geldi)=41, NEGATIVE(gelmedi)=4, UNKNOWN(iptal 10+ulasilamadi 1)=11
→ matured=45<100 (T3 INSUFFICIENT_EVIDENCE tutarlı).

## Evidence — builder / identity / provenance / quality
`buildEvidence` → EvidenceRecord; `makeEvidenceId=ev:{tenant}:{decisionId}:{outcomeType}:{outcomeAt|"immature"}`.
provenance={sourceService, modelVersion, outcomeSourceEntityType, outcomeSourceEntityId} (PII yok).
quality: matured→VALID, pending→IMMATURE, iptal/ulasilamadi→UNKNOWN. `validateEvidence` fail-closed.

## Collision (gerçek 189 prediction, READ-ONLY)
total_evidence=189 · distinct_evidence_ids=189 · distinct(tenant,evidence_id)=189 ·
**collision_global=0 · collision_tenant_scoped=0** · **determinism_ok=true** (aynı girdi 3× → aynı id) ·
invalid_records=0 · negative_lead=0.

## Tenant
tenants=1 · ml_predictions hepsi tenant=1 · tenant_issues=0. DB unique = (tenant_id, evidence_id) —
global evidence_id uniqueness VARSAYILMIYOR (cross-tenant collision koruması). Cross-tenant source-entity
= application-layer invariant (`a.tenant_id=p.tenant_id` join). tenant≤0 fail-closed.

## PII — PASS
Prod 189 evidence serialize edilip tarandı → pii_hits=[] (phone/telefon/@/transcript/tc_no/isim/surname/
address). Schema'da PII kolonu yok. Provenance yalnız referans.

## Runtime Hook — **MISSING (beklenen)**
`forward-shadow.ts` prediction persistence'tan SONRA signal/evidence zincirine BAĞLANMIYOR.
`EvidenceRepository.insertMany` yalnız `evidence-persistence-dryrun.ts`'de (throwaway) çağrılıyor.
Production runtime writer YOK → Phase 1.34B. **Bu fazda hook EKLENMEDİ.**

## Repository — write scope / idempotency
`EvidenceRepository`: yalnız `INSERT INTO ai_evidence ... ON CONFLICT (tenant_id, evidence_id) DO NOTHING`.
UPDATE/DELETE metodu YOK · başka tablo mutation YOK · find'lar tenant-scoped · Action/LLM/STT import YOK.

## Cron — current state
`0 0 * * *` backup · `0 6 * * *` run-shadow-daily.sh (T3 shadow). **Evidence cron YOK.** Yeni cron EKLENMEDİ.

## Flag — current state
app_state'te evidence/runtime-write/shadow persistent flag YOK. Dry-run env-var'ları
(AI_UNIFIED_SIGNAL_SHADOW, TENANT_ID) ephemeral. Flag EKLENMEDİ/DEĞİŞTİRİLMEDİ.

## Performance
EXPLAIN(T3→appointment): appointments PK index scan + Memoize; ml_predictions seq scan (189 satır — trivial).
Yeni index EKLENMEDİ. (bkz. W3)

## Tests
Full suite **237/237 pass** (219 mevcut + 18 yeni preflight) · **TSC exit 0** · yeni read-only test seti
`tests/ai-runtime-evidence-preflight.test.ts` (18 test, DB write yok).

## No-op Proof
ai_evidence: START count=0/maxid=NULL → preflight script (SELECT-only) → END count=0/maxid=NULL.
Snapshot (patients 233182 · appointments 122525 · call_logs 37171 · ml_predictions 189) start=end.
Preflight script §34 write-keyword scan: gerçek INSERT/UPDATE/DELETE/DDL YOK (yalnız docstring).

## Blockers
**YOK.** (§49 BLOCKER listesi: tenant mismatch=0, collision=0, nondeterministic=false, outcome doğru,
prediction timestamp doğru [as_of_ts], PII yok, action mutation path yok, schema parity %100, repository
yalnız ai_evidence, cross-tenant bypass yok.)

## Warnings
- **W1 (ledger):** `logs/forward-evidence-ledger.jsonl` identity tenant-agnostic (date|protocol|cutoff hash,
  tenant alanı yok). ai_evidence DB tablosu tenant-safe; yalnız bu **legacy JSONL** ledger multi-tenant öncesi
  tenant-aware yapılmalı. Bu fazda düzeltilmedi (single-tenant → mevcut exposure yok).
- **W2 (predictionAt semantiği):** Zincir `as_of_ts` (00:00 point-in-time) kullanıyor; alternatif `available_at`
  (06:00 "prediction available"). as_of_ts konservatif + forward-monitor ile aynı anchor. 1.34B'de kesinleştir.
- **W3 (index):** ml_predictions seq scan 189 satırda optimal; hacim 100k+ olursa `(prediction_type, tenant_id)`
  kısmi index düşünülebilir. Şimdi gereksiz.
- **W4 (retention):** evidence büyümesi ~55-73/gün (~1800/ay); retention policy yok (future governance).

## Info
- I1: `signal.ts` → `import type NormalizedSuggestion from ./call-action/types` (type-only, runtime etkisi
  SIFIR; CALL_OBJECTION adapter DTO'su, T3 yolunda kullanılmıyor).
- I2: matured sayımı katmanlara göre farklı — evidence layer (tüm matured=45) vs forward-monitor fixed-lead-7d
  protokolü (0). Farklı örnekleme, KASITLI; label semantiği (positive=NO_SHOW) AYNI.
- I3: audit script `.ts` (spec §51 `.py` önerdi) — gerçek TS domain kodunu çalıştırmak için; kesinlikle READ-ONLY.

## §43/§44 Forward-monitor / t3_evaluation parity — PASS
Python `eventual_outcome`: 1=gelmedi=no-show=**pozitif**, 0=geldi=negatif. TS `evaluateT3Evidence`:
matured fact∈{ATTENDED,NO_SHOW}, **positive=NO_SHOW** (`evaluation.ts:46`, "eventual_outcome=1 ile aynı").
Parity `OutcomeFact` (raw label) üzerinden; `OutcomeStatus` (POSITIVE=attended) ayrı valence ekseni,
evaluation onu KULLANMAZ → polarite bug'ı DEĞİL, kasıtlı çift-eksen.

## Next Exact Step
**Phase 1.34B — Runtime Evidence Ingestion (T3 SHADOW-ONLY writer), ayrı explicit GO gate ile.**
Yeni/güncellenen T3 prediction'lar üzerinde zinciri çalıştırıp `EvidenceRepository.insertMany` ile prod
`ai_evidence`'a idempotent + tenant-scoped yazan bir adapter; mevcut 06:00 shadow cron'una veya ayrı adıma
bağlı; explicit flag arkasında. Call intelligence evidence AYRI ve SONRA (aynı anda tüm AI'ları bağlama YOK).

## Score (Δ=0 — audit read-only, şişirme yok)
| Boyut | Önce | Δ | Sonra | Neden |
|---|---:|---:|---:|---|
| CRM | 8.0 | 0 | 8.0 | CRM işi yok |
| AI capability | 9.5 | 0 | 9.5 | Yeni capability yok (audit) |
| AI architecture | 10.0 | 0 | 10.0 | Değişmedi |
| Safety | 9.5 | 0 | 9.5 | Korundu; audit yeni risk açmadı |
| Data lineage | 9.0 | 0 | 9.0 | Persistence prod'da var ama runtime ingestion henüz canlı değil (audit hazırlığı doğruladı, lineage eklemedi) |
| Learning loop | 5.0 | 0 | 5.0 | matured<100, INSUFFICIENT_EVIDENCE |

## Absolute Final
Başarı = "ai_evidence'a kayıt yazıldı" DEĞİL. Başarı = zincirin tüm identity/tenant/provenance/idempotency/
safety koşulları READ-ONLY kanıtlandı, ai_evidence WRITE=0. Production write Phase 1.34B'de ayrı GO gate ile.
