/**
 * Phase 1.32 — EVIDENCE PERSISTENCE dry-run.
 *
 * Production DB: SELECT ONLY (kaynak). Throwaway DB: INSERT (ai_evidence). Production WRITE = 0.
 * Phase 1.31 evidence-dryrun linkage'ı REUSE edilir (aynı source→signal→decision→outcome→evidence);
 * ek olarak kayıtlar throwaway'e persist edilir + idempotency (2 kez insert) + reconciliation ölçülür.
 * YENİ AI/LLM/STT YOK. Action YOK. Production migration YOK.
 *
 *   AI_UNIFIED_SIGNAL_SHADOW=1 TENANT_ID=1 DATABASE_URL=<prod-ro> THROWAWAY_DATABASE_URL=<throwaway> \
 *   MIGRATION_PATH=scripts/migrations/20260903_ai_evidence.sql \
 *   npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/evidence-persistence-dryrun.ts
 */
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { db } from "../../src/lib/db";
import { t3ToSignal, callObjectionToSignal } from "../../src/lib/ai/signal";
import { decide } from "../../src/lib/ai/decision-core";
import { resolveAttendanceOutcome, resolveBookingOutcome } from "../../src/lib/ai/outcome";
import { buildEvidence, evidenceMetrics, type EvidenceRecord } from "../../src/lib/ai/evidence";
import { EvidenceRepository } from "../../src/lib/ai/evidence-repository";
import type { AiServiceResult } from "../../src/lib/ai/contract";
import type { NormalizedSuggestion } from "../../src/lib/ai/call-action/types";
import type { T3Prediction } from "../../src/lib/ml/inference/t3-model";

function tenant(): number {
  const raw = process.env.TENANT_ID;
  if (!raw || !/^[0-9]+$/.test(raw.trim())) throw new Error("TENANT_ID pozitif tam sayı olmalı (fail-closed).");
  const t = parseInt(raw.trim(), 10);
  if (t <= 0) throw new Error("TENANT_ID pozitif olmalı.");
  return t;
}

async function buildRecords(tenantId: number, now: string, limit: number): Promise<EvidenceRecord[]> {
  const records: EvidenceRecord[] = [];
  const t3rows = (await db.execute(sql`
    select p.id as pred_id, p.entity_id as appt_id, p.probability, p.risk_band, p.as_of_ts,
           mv.model_version, a.status as appt_status, to_char(a.date,'YYYY-MM-DD') as appt_date
    from ml_predictions p
    join ml_model_versions mv on mv.id = p.model_version_id
    join appointments a on a.id = p.entity_id and a.tenant_id = p.tenant_id
    where p.tenant_id = ${tenantId} and p.prediction_type = 'T3'
    order by p.id desc limit ${limit}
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
  const callrows = (await db.execute(sql`
    select cas.call_log_id, cl.correlation_id, cas.primary_objection, cas.confidence_overall,
           cl.started_at, fa.id as fa_id, to_char(fa.date,'YYYY-MM-DD') as fa_date
    from call_ai_suggestions cas
    join call_logs cl on cl.id = cas.call_log_id
    left join lateral (
      select a.id, a.date from appointments a
      where a.tenant_id = cl.tenant_id and a.patient_id = cas.patient_id and cl.started_at is not null
        and a.date > cl.started_at::date
      order by a.date asc limit 1
    ) fa on true
    where cl.tenant_id = ${tenantId} and cl.started_at is not null
    order by cas.id desc limit ${limit}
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
    if (sig.tenantId !== tenantId || !sig.correlationId) continue;
    const d = decide({ tenantId, signals: [sig], now });
    const outcome = resolveBookingOutcome({ predictionAt: predAt, firstAppointmentAfter: r.fa_id == null ? null : { id: Number(r.fa_id), date: String(r.fa_date) } });
    records.push(buildEvidence({ decision: d, predictionAt: predAt, outcome, sourceService: "call-intelligence", modelVersion: "1.0.0" }));
  }
  return records;
}

async function main() {
  if ((process.env.AI_UNIFIED_SIGNAL_SHADOW ?? "0") !== "1") { console.log("SHADOW OFF → no-op."); process.exit(0); }
  const throwaway = process.env.THROWAWAY_DATABASE_URL;
  if (!throwaway) throw new Error("THROWAWAY_DATABASE_URL zorunlu (production DB'ye ASLA yazılmaz).");
  const tenantId = tenant();
  const now = new Date().toISOString();
  const LIMIT = Number(process.env.SAMPLE_LIMIT || 50);

  const records = await buildRecords(tenantId, now, LIMIT);           // PRODUCTION: SELECT ONLY
  const em = evidenceMetrics(records);

  const pool = new Pool({ connectionString: throwaway });             // THROWAWAY: INSERT
  const exec = { query: (t: string, p?: unknown[]) => pool.query(t, p).then((r) => ({ rows: r.rows as Record<string, unknown>[] })) };
  if (process.env.MIGRATION_PATH) await pool.query(readFileSync(process.env.MIGRATION_PATH, "utf8"));
  const repo = new EvidenceRepository(exec);

  const run1 = await repo.insertMany(records);
  const run2 = await repo.insertMany(records);                        // idempotency: 0 yeni, hepsi conflict
  const dbCount = await repo.count(tenantId);
  const distinctEligible = new Set(records.filter((r) => r.quality !== "INVALID").map((r) => r.evidenceId)).size;

  console.log(JSON.stringify({
    tenantId, sample_limit: LIMIT,
    evidence_metrics: em,
    persistence: { run1, run2, db_count: dbCount },
    reconciliation: {
      candidate: em.evidence_candidates,
      persisted_distinct_expected: distinctEligible,
      db_count: dbCount,
      match: dbCount === distinctEligible,
      idempotent: run2.inserted === 0 && run2.conflicts === run1.inserted + run1.conflicts,
    },
  }, null, 2));
  await pool.end();
  process.exit(0);
}
main().catch((e) => { console.error("ERROR", (e as Error).message); process.exit(1); });
