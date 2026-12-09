/**
 * Phase 1.31 — EVIDENCE dry-run (SALT-OKUMA).
 *
 * Mevcut T3 prediction → attendance outcome; call_ai_suggestions → booking outcome. Signal→decision
 * (reuse) → Evidence → Evaluation. YENİ AI/LLM/STT YOK. DB'ye YAZMAZ. Aksiyon YOK.
 *
 * Bayrak AI_UNIFIED_SIGNAL_SHADOW=1 değilse NO-OP. TENANT_ID zorunlu (fail-closed; fallback yok).
 *   AI_UNIFIED_SIGNAL_SHADOW=1 TENANT_ID=1 DATABASE_URL=... npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/evidence-dryrun.ts
 */
import { sql } from "drizzle-orm";
import { db } from "../../src/lib/db";
import { t3ToSignal, callObjectionToSignal } from "../../src/lib/ai/signal";
import { decide } from "../../src/lib/ai/decision-core";
import { resolveAttendanceOutcome, resolveBookingOutcome } from "../../src/lib/ai/outcome";
import { buildEvidence, evidenceMetrics, type EvidenceRecord } from "../../src/lib/ai/evidence";
import { evaluateT3Evidence } from "../../src/lib/ai/evaluation";
import type { AiServiceResult } from "../../src/lib/ai/contract";
import type { NormalizedSuggestion } from "../../src/lib/ai/call-action/types";
import type { T3Prediction } from "../../src/lib/ml/inference/t3-model";

function resolveTenantId(): number {
  const raw = process.env.TENANT_ID;
  if (!raw || !/^[0-9]+$/.test(raw.trim())) throw new Error("TENANT_ID pozitif tam sayı olmalı (fail-closed).");
  const t = parseInt(raw.trim(), 10);
  if (t <= 0) throw new Error("TENANT_ID pozitif olmalı.");
  return t;
}

async function main() {
  if ((process.env.AI_UNIFIED_SIGNAL_SHADOW ?? "0") !== "1") {
    console.log("AI_UNIFIED_SIGNAL_SHADOW OFF → no-op."); process.exit(0);
  }
  const tenantId = resolveTenantId();
  const now = new Date().toISOString();
  const LIMIT = Number(process.env.SAMPLE_LIMIT || 50);
  const records: EvidenceRecord[] = [];

  // T3 → attendance outcome (entity = tahmin edilen randevunun kendisi)
  const t3rows = (await db.execute(sql`
    select p.id as pred_id, p.entity_id as appt_id, p.probability, p.risk_band, p.as_of_ts,
           mv.model_version, a.status as appt_status, to_char(a.date,'YYYY-MM-DD') as appt_date
    from ml_predictions p
    join ml_model_versions mv on mv.id = p.model_version_id
    join appointments a on a.id = p.entity_id and a.tenant_id = p.tenant_id
    where p.tenant_id = ${tenantId} and p.prediction_type = 'T3'
    order by p.id desc limit ${LIMIT}
  `) as unknown as { rows: Record<string, unknown>[] }).rows;

  for (const r of t3rows) {
    const predAt = new Date(r.as_of_ts as string).toISOString();
    const sig = t3ToSignal(
      { probability: Number(r.probability), riskBand: String(r.risk_band) as T3Prediction["riskBand"] } as T3Prediction,
      { tenantId, appointmentId: Number(r.appt_id), correlationId: `t3:pred:${Number(r.pred_id)}`, modelVersion: r.model_version == null ? null : String(r.model_version), availableAt: predAt },
    );
    const d = decide({ tenantId, signals: [sig], now });
    const outcome = resolveAttendanceOutcome({ appointment: { id: Number(r.appt_id), status: String(r.appt_status), date: String(r.appt_date) } });
    records.push(buildEvidence({ decision: d, predictionAt: predAt, outcome, sourceService: "t3-no-show", modelVersion: sig.modelVersion }));
  }

  // Call → booking outcome (call SONRASI ilk randevu)
  const callrows = (await db.execute(sql`
    select cas.call_log_id, cl.correlation_id, cas.primary_objection, cas.confidence_overall,
           cas.created_at, cl.started_at, fa.id as fa_id, to_char(fa.date,'YYYY-MM-DD') as fa_date
    from call_ai_suggestions cas
    join call_logs cl on cl.id = cas.call_log_id
    left join lateral (
      select a.id, a.date from appointments a
      where a.tenant_id = cl.tenant_id and a.patient_id = cas.patient_id and cl.started_at is not null
        and a.date > cl.started_at::date
      order by a.date asc limit 1
    ) fa on true
    where cl.tenant_id = ${tenantId} and cl.started_at is not null
    order by cas.id desc limit ${LIMIT}
  `) as unknown as { rows: Record<string, unknown>[] }).rows;

  for (const r of callrows) {
    const predAt = new Date(r.started_at as string).toISOString();
    const result: AiServiceResult<NormalizedSuggestion> = {
      service: "call-intelligence", version: "1.0.0", status: "success",
      data: { objections: { primary: r.primary_objection == null ? null : String(r.primary_objection) } } as unknown as NormalizedSuggestion,
      correlationId: r.correlation_id == null ? "" : String(r.correlation_id),
      confidence: r.confidence_overall == null ? null : Number(r.confidence_overall),
      evidence: [{ field: "primary_objection", excerpt: "" }], timestamp: predAt, limitations: [],
    };
    const sig = callObjectionToSignal(result, { tenantId, callLogId: Number(r.call_log_id) });
    if (sig.tenantId !== tenantId || !sig.correlationId) continue; // güvenli discard
    const d = decide({ tenantId, signals: [sig], now });
    const outcome = resolveBookingOutcome({ predictionAt: predAt, firstAppointmentAfter: r.fa_id == null ? null : { id: Number(r.fa_id), date: String(r.fa_date) } });
    records.push(buildEvidence({ decision: d, predictionAt: predAt, outcome, sourceService: "call-intelligence", modelVersion: "1.0.0" }));
  }

  const em = evidenceMetrics(records);
  const evalT3 = evaluateT3Evidence({ tenantId, records, protocolVersion: "fixed-lead-7d-v1" });

  console.log(JSON.stringify({
    tenantId, sample_limit: LIMIT,
    evidence_metrics: em,
    t3_evaluation: { status: evalT3.status, sampleCount: evalT3.sampleCount, maturedCount: evalT3.maturedCount, positiveCount: evalT3.positiveCount, metrics: evalT3.metrics },
    sample_evidence: records.slice(0, 3).map((e) => ({ evidenceId: e.evidenceId, outcomeType: e.outcomeType, outcomeStatus: e.outcomeStatus, fact: e.outcomeFact, quality: e.quality, corr: e.correlationId })),
  }, null, 2));
  process.exit(0);
}

main().catch((e) => { console.error("ERROR", (e as Error).message); process.exit(1); });
