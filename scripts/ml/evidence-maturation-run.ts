/**
 * Phase 1.35 — EVIDENCE MATURATION runner (controlled one-shot; cron DEĞİL).
 *
 * IMMATURE T3 attendance evidence + güncel appointment durumu → maturation planı.
 * Default: DRY-RUN (yalnız SELECT + sınıflandırma, WRITE YOK).
 * AI_EVIDENCE_MATURATION_WRITE=1 → canary write (cap: AI_EVIDENCE_MATURATION_LIMIT, default 5).
 * AI_EVIDENCE_RUNTIME_WRITE (ingestion flag) DEĞİL — ona dokunulmaz.
 *   DATABASE_URL=... npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/evidence-maturation-run.ts
 */
import { sql } from "drizzle-orm";
import { Pool } from "pg";
import { db } from "../../src/lib/db";
import { planMaturation, matureEvidenceBatch, isMaturationWriteEnabled, maturationLimit,
  type ImmatureEvidenceRow, type CurrentAppointment } from "../../src/lib/ai/evidence-maturation";

async function main() {
  const rows = ((await db.execute(sql`
    select e.id, e.tenant_id, e.evidence_id, e.correlation_id, e.decision_id, e.signal_ids,
           e.entity_type, e.entity_id, e.prediction_at,
           e.provenance->>'sourceService' as source_service, e.provenance->>'modelVersion' as model_version,
           a.id as appt_id, a.tenant_id as appt_tenant, a.status as appt_status, to_char(a.date,'YYYY-MM-DD') as appt_date
    from ai_evidence e
    left join appointments a on a.id = e.entity_id and a.tenant_id = e.tenant_id
    where e.quality = 'IMMATURE' and e.outcome_type = 'APPOINTMENT_ATTENDANCE'
      and e.provenance->>'sourceService' = 't3-no-show'
    order by e.id
  `)) as unknown as { rows: Record<string, unknown>[] }).rows;

  const pairs = rows.map((r) => {
    const immature: ImmatureEvidenceRow = {
      id: Number(r.id), tenantId: Number(r.tenant_id), evidenceId: String(r.evidence_id),
      correlationId: r.correlation_id == null ? null : String(r.correlation_id), decisionId: String(r.decision_id),
      signalIds: Array.isArray(r.signal_ids) ? (r.signal_ids as string[]) : [],
      entityType: r.entity_type == null ? null : String(r.entity_type),
      entityId: r.entity_id == null ? null : Number(r.entity_id),
      predictionAt: new Date(r.prediction_at as string).toISOString(),
      sourceService: r.source_service == null ? null : String(r.source_service),
      modelVersion: r.model_version == null ? null : String(r.model_version),
    };
    const appointment: CurrentAppointment = r.appt_id == null ? null
      : { id: Number(r.appt_id), tenantId: Number(r.appt_tenant), status: String(r.appt_status), date: String(r.appt_date) };
    return { immature, appointment };
  });

  // DRY-RUN sınıflandırma (her zaman; WRITE YOK)
  const dry: Record<string, number> = {};
  for (const p of pairs) { const o = planMaturation(p.immature, p.appointment).outcome; dry[o] = (dry[o] ?? 0) + 1; }

  const writeEnabled = isMaturationWriteEnabled();
  const out: Record<string, unknown> = { candidates: pairs.length, dry_run: dry, write_enabled: writeEnabled };

  if (writeEnabled) {
    const cap = maturationLimit() ?? 5;
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    try {
      const exec = { query: async (t: string, p?: unknown[]) => ({ rows: (await pool.query(t, p as unknown[])).rows as Record<string, unknown>[] }) };
      const { metrics, results } = await matureEvidenceBatch(exec, pairs, { maxWrites: cap });
      out.canary_write = metrics; out.cap = cap;
      out.matured_ids = results.filter((x) => x.outcome === "MATURED").map((x) => ({ from: x.immatureEvidenceId, to: x.newEvidenceId }));
    } finally { await pool.end(); }
  }
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}
main().catch((e) => { console.error("ERROR", (e as Error).message); process.exit(1); });
