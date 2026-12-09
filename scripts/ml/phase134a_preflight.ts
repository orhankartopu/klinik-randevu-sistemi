/**
 * Phase 1.34A — RUNTIME EVIDENCE PREFLIGHT (SALT-OKUMA / READ-ONLY).
 *
 * Gerçek production T3 shadow predictions üzerinde tam zinciri (t3ToSignal → decide →
 * resolveAttendanceOutcome → buildEvidence) çalıştırır ve evidence identity / collision / tenant /
 * immature-matured / lead-time / PII özelliklerini KANITLAR. DB'ye HİÇBİR ŞEY YAZMAZ (yalnız SELECT).
 * INSERT/UPDATE/DELETE/UPSERT/DDL YOKTUR. Runtime writer DEĞİLDİR (bu Phase 1.34B).
 *
 *   DATABASE_URL=... npx tsx --tsconfig tests/tsconfig.itest.json scripts/ml/phase134a_preflight.ts
 */
import { sql } from "drizzle-orm";
import { db } from "../../src/lib/db";
import { t3ToSignal } from "../../src/lib/ai/signal";
import { decide } from "../../src/lib/ai/decision-core";
import { resolveAttendanceOutcome } from "../../src/lib/ai/outcome";
import { buildEvidence, makeEvidenceId, validateEvidence, type EvidenceRecord } from "../../src/lib/ai/evidence";
import type { T3Prediction } from "../../src/lib/ml/inference/t3-model";

async function main() {
  const now = new Date().toISOString();
  const rows = ((await db.execute(sql`
    select p.id as pred_id, p.tenant_id, p.entity_id as appt_id, p.probability, p.risk_band, p.as_of_ts,
           mv.model_version, a.status as appt_status, to_char(a.date,'YYYY-MM-DD') as appt_date
    from ml_predictions p
    join ml_model_versions mv on mv.id = p.model_version_id
    join appointments a on a.id = p.entity_id and a.tenant_id = p.tenant_id
    where p.prediction_type = 'T3'
    order by p.id
  `)) as unknown as { rows: Record<string, unknown>[] }).rows;

  const records: EvidenceRecord[] = [];
  const idSet = new Set<string>();
  const tenantEvSet = new Set<string>(); // (tenant_id|evidence_id) — DB unique anahtarı simülasyonu
  let determinismOk = true, tenantIssues = 0, negLead = 0, invalid = 0;
  const byTenant: Record<number, number> = {};
  const byQuality: Record<string, number> = {};
  const immatureIds: string[] = [], maturedIds: string[] = [];

  for (const r of rows) {
    const tenantId = Number(r.tenant_id);
    const predAt = new Date(r.as_of_ts as string).toISOString();
    const sig = t3ToSignal(
      { probability: Number(r.probability), riskBand: String(r.risk_band) as T3Prediction["riskBand"] } as T3Prediction,
      { tenantId, appointmentId: Number(r.appt_id), correlationId: `t3:pred:${Number(r.pred_id)}`,
        modelVersion: r.model_version == null ? null : String(r.model_version), availableAt: predAt },
    );
    if (sig.tenantId !== tenantId) tenantIssues++;
    const d = decide({ tenantId, signals: [sig], now });
    const outcome = resolveAttendanceOutcome({ appointment: { id: Number(r.appt_id), status: String(r.appt_status), date: String(r.appt_date) } });
    const ev = buildEvidence({ decision: d, predictionAt: predAt, outcome, sourceService: "t3-no-show", modelVersion: sig.modelVersion });

    // Determinizm: aynı girdi iki kez → aynı evidenceId (buildEvidence + doğrudan makeEvidenceId)
    const ev2 = buildEvidence({ decision: d, predictionAt: predAt, outcome, sourceService: "t3-no-show", modelVersion: sig.modelVersion });
    const idDirect = makeEvidenceId(tenantId, d.decisionId, outcome.outcomeType, outcome.outcomeAt);
    if (ev.evidenceId !== ev2.evidenceId || ev.evidenceId !== idDirect) determinismOk = false;

    if (!validateEvidence(ev).ok) invalid++;
    records.push(ev);
    idSet.add(ev.evidenceId);
    tenantEvSet.add(`${ev.tenantId}|${ev.evidenceId}`);
    byTenant[tenantId] = (byTenant[tenantId] ?? 0) + 1;
    byQuality[ev.quality] = (byQuality[ev.quality] ?? 0) + 1;
    if (ev.leadTimeMs != null && ev.leadTimeMs < 0) negLead++;
    if (ev.quality === "IMMATURE") immatureIds.push(ev.evidenceId);
    if (ev.quality === "VALID") maturedIds.push(ev.evidenceId);
  }

  // §25 immature→matured identity: aynı decision, farklı outcomeAt → farklı id (contract kanıtı, prod mutasyonu YOK)
  const sampleDecision = "dec:1:t3:pred:999:REVIEW_REQUIRED:T3_NO_SHOW_RISK:appointment:999:t3-serve-v2";
  const idImmature = makeEvidenceId(1, sampleDecision, "APPOINTMENT_ATTENDANCE", null);
  const idMaturedPos = makeEvidenceId(1, sampleDecision, "APPOINTMENT_ATTENDANCE", "2026-09-10");
  const idMaturedNeg = makeEvidenceId(1, sampleDecision, "APPOINTMENT_ATTENDANCE", "2026-09-10");

  // PII taraması (serialize edilmiş tüm evidence)
  const flat = JSON.stringify(records).toLowerCase();
  const piiHits = ["phone", "telefon", "@", "transcript", "tc_no", "adres", "address", "email", "isim", "surname"].filter((k) => flat.includes(k));

  console.log(JSON.stringify({
    READ_ONLY: true, wrote_to_db: false,
    total_predictions: rows.length,
    total_evidence: records.length,
    distinct_evidence_ids: idSet.size,
    distinct_tenant_evidence_pairs: tenantEvSet.size,
    collisions_global_id: records.length - idSet.size,          // §23 (bilgi)
    collisions_tenant_scoped: records.length - tenantEvSet.size, // §24 (DB unique anahtarı) — 0 beklenir
    determinism_ok: determinismOk,                               // §22 — true beklenir
    tenant_issues: tenantIssues,                                 // §21 — 0 beklenir
    by_tenant: byTenant,
    by_quality: byQuality,                                       // §20/§25
    immature_count: immatureIds.length,
    matured_count: maturedIds.length,
    negative_lead: negLead,                                      // §27
    invalid_records: invalid,                                    // fail-closed
    pii_hits: piiHits,                                           // §29 — [] beklenir
    identity_immature_vs_matured_differ: idImmature !== idMaturedPos, // §25 — true
    matured_pos_neg_same_date_same_id: idMaturedPos === idMaturedNeg, // aynı outcomeAt → aynı id (append tek gözlem)
    sample_immature_id: immatureIds[0] ?? null,
    sample_matured_id: maturedIds[0] ?? null,
  }, null, 2));
  process.exit(0);
}
main().catch((e) => { console.error("ERROR", (e as Error).message); process.exit(1); });
