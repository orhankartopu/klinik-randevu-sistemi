/**
 * Phase 1.29 — SHADOW SIGNAL PIPELINE dry-run (SALT-OKUMA).
 *
 * Mevcut T3 shadow prediction + call_ai_suggestions çıktısını okur (YENİ AI/LLM/STT YOK),
 * shadow-pipeline'dan geçirir, yalnız METRİK basar. DB'ye YAZMAZ. Aksiyon YOK.
 *
 * Bayrak: AI_UNIFIED_SIGNAL_SHADOW=1 değilse NO-OP (varsayılan OFF; runtime davranışı değişmez).
 * Tenant: TENANT_ID zorunlu (fail-closed; tenant=1 fallback YOK).
 *   AI_UNIFIED_SIGNAL_SHADOW=1 TENANT_ID=1 DATABASE_URL=... npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/shadow-signal-dryrun.ts
 */
import { sql } from "drizzle-orm";
import { db } from "../../src/lib/db";
import { runShadowPipeline, type T3ShadowInput, type CallShadowInput } from "../../src/lib/ai/shadow-pipeline";

function resolveTenantId(): number {
  const raw = process.env.TENANT_ID;
  if (!raw || !/^[0-9]+$/.test(raw.trim())) throw new Error("TENANT_ID pozitif tam sayı olmalı (fail-closed; fallback yok).");
  const t = parseInt(raw.trim(), 10);
  if (t <= 0) throw new Error("TENANT_ID pozitif olmalı.");
  return t;
}

async function main() {
  if ((process.env.AI_UNIFIED_SIGNAL_SHADOW ?? "0") !== "1") {
    console.log("AI_UNIFIED_SIGNAL_SHADOW OFF → no-op (varsayılan). Runtime davranışı değişmedi.");
    process.exit(0);
  }
  const tenantId = resolveTenantId();
  const LIMIT = Number(process.env.SAMPLE_LIMIT || 25);

  const t3rows = (await db.execute(sql`
    select p.id as pred_id, p.entity_id as appt_id, p.probability, p.risk_band,
           p.as_of_ts, mv.model_version
    from ml_predictions p
    join ml_model_versions mv on mv.id = p.model_version_id
    where p.tenant_id = ${tenantId} and p.prediction_type = 'T3'
    order by p.id desc limit ${LIMIT}
  `) as unknown as { rows: Record<string, unknown>[] }).rows;

  const t3: T3ShadowInput[] = t3rows.map((r) => ({
    tenantId,
    appointmentId: Number(r.appt_id),
    predId: Number(r.pred_id),
    probability: Number(r.probability),
    riskBand: String(r.risk_band) as T3ShadowInput["riskBand"],
    modelVersion: r.model_version == null ? null : String(r.model_version),
    availableAt: new Date(r.as_of_ts as string).toISOString(),
  }));

  const callrows = (await db.execute(sql`
    select cas.call_log_id, cl.correlation_id, cas.primary_objection, cas.confidence_overall, cas.created_at
    from call_ai_suggestions cas
    join call_logs cl on cl.id = cas.call_log_id
    where cl.tenant_id = ${tenantId}
    order by cas.id desc limit ${LIMIT}
  `) as unknown as { rows: Record<string, unknown>[] }).rows;

  const calls: CallShadowInput[] = callrows.map((r) => ({
    tenantId,
    callLogId: Number(r.call_log_id),
    correlationId: r.correlation_id == null ? null : String(r.correlation_id),
    primaryObjection: r.primary_objection == null ? null : String(r.primary_objection),
    confidence: r.confidence_overall == null ? null : Number(r.confidence_overall),
    evidenceFields: ["primary_objection"], // yalnız alan adı — ham metin/PII YOK
    service: "call-intelligence",
    version: "1.0.0",
    timestamp: r.created_at ? new Date(r.created_at as string).toISOString() : undefined,
  }));

  const res = runShadowPipeline({ tenantId, t3, calls, now: new Date().toISOString() });

  // Gözlemsel çıktı — PII YOK (yalnız tenant/correlation/decision/policy kimlikleri).
  console.log(JSON.stringify({
    tenantId,
    sample_limit: LIMIT,
    metrics: res.metrics,
    sample_decisions: res.decisions.slice(0, 3).map((d) => ({
      decisionId: d.decisionId, type: d.decisionType, policy: d.policyStatus,
      correlationId: d.correlationId, signals: d.selectedSignals,
    })),
  }, null, 2));
  process.exit(0);
}

main().catch((e) => { console.error("ERROR", (e as Error).message); process.exit(1); });
