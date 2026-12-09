# PHASE 1.35 — Evidence Maturation & Forward Validation

**Tarih:** 2026-09-03 (server) · **Baseline:** 2688295 → **commit bu faz** · **DB:** acrandevu @ PG16.14
**Executive Decision → GO_FOR_WAITING** (lifecycle kanıtlandı; mevcut 5 canary evidence henüz olgunlaşmadı → 0 prod maturation, doğru no-op).

## 1. Objective
IMMATURE T3 evidence → gerçek appointment outcome → MATURED (VALID) evidence lifecycle'ının **append-only**,
tenant-safe, idempotent, deterministic olduğunu kanıtlamak. Eski IMMATURE row KORUNUR (DELETE/UPDATE YOK);
matured evidence YENİ immutable row (farklı evidenceId).

## 2. Architecture (reuse; yeni contract YOK)
`src/lib/ai/evidence-maturation.ts`: `planMaturation(immatureRow, currentAppointment)` (pure sınıflandırma) +
`matureEvidenceBatch(exec, pairs, {maxWrites})` (insert). Zincir REUSE: `resolveAttendanceOutcome → buildEvidence →
validateEvidence → EvidenceRepository.insertMany (ON CONFLICT DO NOTHING)`. Original decision `reconstructDecision`
ile korunur (yeni decision/signal ÜRETİLMEZ). Action/LLM/STT import YOK; yalnız ai_evidence INSERT.
Runner: `scripts/ml/evidence-maturation-run.ts` (controlled one-shot; cron DEĞİL).

## 3. Flag (fail-safe, ingestion'dan AYRI)
`AI_EVIDENCE_MATURATION_WRITE === "1"` → canary write (cap `AI_EVIDENCE_MATURATION_LIMIT`, default 5).
Default: dry-run (SELECT+sınıflandırma, WRITE YOK). **`AI_EVIDENCE_RUNTIME_WRITE` (ingestion) DEĞİL — 0 kalır (§62).**

## 4. Maturation semantics (§9-§12; Phase 1.31 değişmedi)
geldi→MATURED/VALID/POSITIVE/ATTENDED · gelmedi→MATURED/VALID/NEGATIVE/NO_SHOW · bekliyor→STILL_IMMATURE (write yok) ·
iptal/ulasilamadi→UNKNOWN_RESOLVED. UNKNOWN, outcomeAt=null → id immature ile çakışır → distinct row YOK
(yalnız geldi/gelmedi yeni matured evidence üretir). isMatured = POSITIVE|NEGATIVE.

## 5. Identity & preservation (§16-§18)
matured evidenceId = makeEvidenceId(tenant, ORIGINAL decisionId, APPOINTMENT_ATTENDANCE, appointmentDate) →
immature (:immature) ile FARKLI. predictionAt/correlationId/signalIds/decisionId/provenance(model,source) KORUNUR.
Aynı prediction lifecycle correlation üzerinden izlenir. IDENTITY_COLLISION guard (id çakışırsa BLOCKER).

## 6. Production dry-run (§33) — READ-ONLY
5 IMMATURE T3 attendance evidence, appointment'ları JOIN: **candidates=5, STILL_IMMATURE=5** (hepsi 09-11'de
bekliyor). write_enabled=false. no-op: ai_evidence 5→5, maxid 17→17.

## 7. Canary (§52) — DOĞRU NO-OP
`AI_EVIDENCE_MATURATION_WRITE=1 cap=5` ile çalıştırıldı: `attempted:5 matured:0 stillImmature:5 duplicate:0
invalid:0 tenantMismatch:0 negativeLead:0 error:0`, matured_ids=[]. Write flag ON olmasına rağmen 0 write —
**maturity ZORLANMADI** (§88/§90): sadece gerçekten resolved appointment mature edilir; 5'i hâlâ bekliyor.

## 8. Lifecycle proof (throwaway PG16, itest 15/15)
- bekliyor→geldi: MATURED, count 1→2 (IMMATURE + VALID), id farklı, immature history KORUNUR (row aynen durur,
  outcome_at null).
- bekliyor→gelmedi: VALID/NEGATIVE/NO_SHOW.
- bekliyor→iptal: UNKNOWN_RESOLVED, yeni row yok.
- idempotency: geldi maturation 2×/3× → en fazla 1 matured row (ON CONFLICT).
- tenant mismatch / missing entity / negative-lead → no write.
- provenance/model/signal/decision/predictionAt DB matured row'da KORUNUR.
- no UPDATE/DELETE on immature.

## 9. Mutation safety (§59) — canary before/after
appointments 122525 · patients 233182 · call_logs 37171 · recalls 217 · waitlist 1 · call_ai_suggestions 107 →
**HEPSİ UNCHANGED**. ai_evidence 5→5. Yalnız ai_evidence yazılabilir (yazılmadı — 0 eligible).

## 10. Safety invariants (§60-§63)
T3 is_active=false · mode=review_only · **AI_EVIDENCE_RUNTIME_WRITE=0 (ingestion OFF, Phase 1.34C AÇILMADI)** ·
shadow cron (0 6) değişmedi · yeni maturation cron YOK · /giris=200 · app/db restart=0.

## 11. Parity (§70/§71/§75) — PASS
Matured NO_SHOW ≡ forward_evidence_monitor.py / t3_evaluation.py `eventual_outcome=1` (OutcomeFact üzerinden).
OutcomeStatus (POSITIVE=attended) ayrı valence ekseni — polarite bug'ı DEĞİL.

## 12. Tests (§76/§77)
Yeni: `evidence-maturation.test.ts` (19 unit) + `evidence-maturation.itest.ts` (15 throwaway) = **34 yeni**.
Full unit suite **274/274** · TSC exit 0 · diff-check PASS.

## 13. Rollback (§92/§93)
L1: runner'ı çalıştırma / `AI_EVIDENCE_MATURATION_WRITE=0` (default). L2: maturation path kapat. L3: kod revert.
Evidence rows DELETE YOK; yanlış matured olursa incident + append-only correction.

## 14. Scientific boundary (§97/§98/§105)
Phase 1.35 forward evidence — historical performans hesaplamaz; gerçek gelecek outcome'u prediction ile eşler.
T3 hâlâ **INSUFFICIENT_EVIDENCE** (matured=0 prod; canary 5'i IMMATURE). Eşik MIN_MATURED=100/MIN_POSITIVE=20
değişmedi. Association ≠ causality; ROI/klinik iddia YOK.

## 15. Production status
ai_evidence: 5 IMMATURE (değişmedi). Maturation kodu canlı ama flag OFF → otomatik maturation yok. Bu 5 kayıt
appointment 09-11'de resolve olunca (geldi/gelmedi) controlled runner ile MATURED evidence (yeni id) alacak;
eski IMMATURE korunur. Ongoing ingestion (1.34C) ve maturation cron (1.36?) AYRI controlled toggle'lar.

## 16. Next
**Bekleme:** appointment 09-11 outcome'ları oluşunca controlled maturation runner (flag ON) → ilk gerçek MATURED
evidence. Sonra: 1.34C (ongoing ingestion) / maturation cron / call-intelligence evidence — hepsi ayrı GO gate.

## Score (§103/§104 — maturation GERÇEKLEŞMEDİ → Δ0)
| Boyut | Önce | Δ | Sonra | Gerekçe |
|---|---:|---:|---:|---|
| CRM | 8.0 | 0 | 8.0 | — |
| AI capability | 9.5 | 0 | 9.5 | — |
| AI architecture | 10.0 | 0 | 10.0 | — |
| Safety | 9.5 | 0 | 9.5 | Korundu |
| Data lineage | 9.5 | 0 | 9.5 | Maturation kodu hazır ama gerçek maturation olmadı (5 hâlâ IMMATURE) |
| Learning loop | 5.0 | 0 | 5.0 | §103: 5 hâlâ IMMATURE → maturation gerçekleşmedi → Δ0 |
