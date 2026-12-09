/**
 * Phase 1.35 — EVIDENCE MATURATION (IMMATURE → MATURED, append-only).
 *
 * Mevcut IMMATURE T3 attendance evidence'ı, appointment GERÇEK outcome oluştuğunda, YENİ immutable
 * evidence'a olgunlaştırır. Eski IMMATURE row KORUNUR (DELETE/UPDATE YOK). Yeni evidenceId (outcomeAt
 * değiştiği için) farklıdır; original predictionAt/correlationId/signalIds/decisionId/provenance KORUNUR.
 *
 * KESİN SINIRLAR: yeni domain contract YOK (reuse: outcome.ts/evidence.ts/evidence-repository.ts).
 * Action/LLM/STT import YOK. Yalnız ai_evidence INSERT (ON CONFLICT DO NOTHING). Appointment/patient/…
 * mutation YOK. Deterministic. Tenant fail-closed. Outcome fabrication YOK (DB status neyse o).
 */
import { resolveAttendanceOutcome, isMatured } from "./outcome";
import { buildEvidence, validateEvidence, type EvidenceRecord } from "./evidence";
import { EvidenceRepository, type SqlExecutor } from "./evidence-repository";
import type { DecisionResult } from "./decision-core";

/** ai_evidence'tan okunan IMMATURE kayıt (teknik alanlar; PII yok). */
export type ImmatureEvidenceRow = {
  id: number;
  tenantId: number;
  evidenceId: string;
  correlationId: string | null;
  decisionId: string;
  signalIds: string[];
  entityType: string | null;
  entityId: number | null;
  predictionAt: string; // ORIGINAL (korunur)
  sourceService: string | null; // provenance
  modelVersion: string | null; // provenance (gerçek; hard-code yok)
};
export type CurrentAppointment = { id: number; tenantId: number; status: string; date: string } | null;

export type MaturationOutcome =
  | "MATURED"            // geldi/gelmedi → yeni VALID evidence eklendi
  | "DUPLICATE"          // matured evidence zaten var (ON CONFLICT no-op)
  | "STILL_IMMATURE"     // bekliyor → yazma yok
  | "UNKNOWN_RESOLVED"   // iptal/ulasilamadi → UNKNOWN (outcomeAt null → immature ile aynı id; distinct row yok)
  | "SKIPPED_MISSING_ENTITY"
  | "TENANT_MISMATCH"
  | "NEGATIVE_LEAD"
  | "INVALID"
  | "IDENTITY_COLLISION" // matured ama id immature ile çakıştı → BLOCKER (olmamalı)
  | "ERROR";

export type MaturationResult = { immatureEvidenceId: string; outcome: MaturationOutcome; newEvidenceId?: string };
export type MaturationMetrics = {
  attempted: number; matured: number; stillImmature: number; unknownResolved: number;
  duplicate: number; invalid: number; missingEntity: number; tenantMismatch: number;
  negativeLead: number; identityCollision: number; error: number;
};

export function isMaturationWriteEnabled(): boolean {
  return process.env.AI_EVIDENCE_MATURATION_WRITE === "1"; // fail-safe: yalnız "1"
}
export function maturationLimit(): number | null {
  const raw = process.env.AI_EVIDENCE_MATURATION_LIMIT;
  if (!raw || !/^[0-9]+$/.test(raw.trim())) return null;
  const n = parseInt(raw.trim(), 10);
  return n > 0 ? n : null;
}

/** buildEvidence için IMMATURE row'dan orijinal decision'ı yeniden kur (yeni decision ÜRETİLMEZ). */
function reconstructDecision(row: ImmatureEvidenceRow): DecisionResult {
  return {
    decisionId: row.decisionId,
    decisionType: "REVIEW_REQUIRED",
    entityType: row.entityType,
    entityId: row.entityId,
    tenantId: row.tenantId,
    correlationId: row.correlationId,
    selectedSignals: row.signalIds ?? [],
    rationale: [], confidence: null, policyStatus: [], reviewRequired: true,
    createdAt: row.predictionAt,
  };
}

/**
 * Tek IMMATURE evidence + güncel appointment → plan. Yazma YAPMAZ (pure): sınıflandırma + (varsa) yeni
 * matured EvidenceRecord döner. Yalnız geldi/gelmedi yeni distinct evidence üretir.
 */
export function planMaturation(row: ImmatureEvidenceRow, appt: CurrentAppointment):
  { outcome: MaturationOutcome; evidence?: EvidenceRecord } {
  if (!Number.isInteger(row.tenantId) || row.tenantId <= 0) return { outcome: "TENANT_MISMATCH" };
  if (!appt) return { outcome: "SKIPPED_MISSING_ENTITY" };
  if (appt.tenantId !== row.tenantId) return { outcome: "TENANT_MISMATCH" };

  const outcome = resolveAttendanceOutcome({ appointment: { id: appt.id, status: appt.status, date: appt.date } });
  if (outcome.status === "IMMATURE") return { outcome: "STILL_IMMATURE" };

  const decision = reconstructDecision(row);
  const ev = buildEvidence({
    decision, predictionAt: row.predictionAt, outcome,
    sourceService: row.sourceService, modelVersion: row.modelVersion,
  });

  // outcomeAt null (iptal/ulasilamadi) → id immature ile AYNI → distinct matured row yok.
  if (ev.evidenceId === row.evidenceId) {
    return outcome.status === "UNKNOWN" ? { outcome: "UNKNOWN_RESOLVED" } : { outcome: "IDENTITY_COLLISION" };
  }
  if (ev.leadTimeMs != null && ev.leadTimeMs < 0) return { outcome: "NEGATIVE_LEAD" };
  if (!validateEvidence(ev).ok) return { outcome: "INVALID" };
  if (!isMatured(outcome)) return { outcome: "UNKNOWN_RESOLVED" }; // güvenlik: yalnız POSITIVE/NEGATIVE matured
  return { outcome: "MATURED", evidence: ev };
}

/** Batch: her IMMATURE için plan + (MATURED ise) insert. Idempotent (ON CONFLICT). Record-level isolation. */
export async function matureEvidenceBatch(
  exec: SqlExecutor,
  pairs: { immature: ImmatureEvidenceRow; appointment: CurrentAppointment }[],
  opts: { maxWrites?: number | null } = {},
): Promise<{ metrics: MaturationMetrics; results: MaturationResult[] }> {
  const m: MaturationMetrics = {
    attempted: 0, matured: 0, stillImmature: 0, unknownResolved: 0, duplicate: 0, invalid: 0,
    missingEntity: 0, tenantMismatch: 0, negativeLead: 0, identityCollision: 0, error: 0,
  };
  const results: MaturationResult[] = [];
  const repo = new EvidenceRepository(exec);
  const cap = opts.maxWrites ?? null;
  let written = 0;

  for (const { immature, appointment } of pairs) {
    m.attempted++;
    try {
      const plan = planMaturation(immature, appointment);
      switch (plan.outcome) {
        case "STILL_IMMATURE": m.stillImmature++; break;
        case "UNKNOWN_RESOLVED": m.unknownResolved++; break;
        case "SKIPPED_MISSING_ENTITY": m.missingEntity++; break;
        case "TENANT_MISMATCH": m.tenantMismatch++; break;
        case "NEGATIVE_LEAD": m.negativeLead++; break;
        case "INVALID": m.invalid++; break;
        case "IDENTITY_COLLISION": m.identityCollision++; break;
        case "MATURED": {
          if (cap != null && written >= cap) { results.push({ immatureEvidenceId: immature.evidenceId, outcome: "STILL_IMMATURE" }); m.stillImmature++; break; }
          const res = await repo.insertMany([plan.evidence!]);
          if (res.inserted) { m.matured++; written++; results.push({ immatureEvidenceId: immature.evidenceId, outcome: "MATURED", newEvidenceId: plan.evidence!.evidenceId }); }
          else if (res.conflicts) { m.duplicate++; results.push({ immatureEvidenceId: immature.evidenceId, outcome: "DUPLICATE", newEvidenceId: plan.evidence!.evidenceId }); }
          else { m.invalid++; results.push({ immatureEvidenceId: immature.evidenceId, outcome: "INVALID" }); }
          continue;
        }
      }
      if (plan.outcome !== "MATURED") results.push({ immatureEvidenceId: immature.evidenceId, outcome: plan.outcome });
    } catch {
      m.error++; results.push({ immatureEvidenceId: immature.evidenceId, outcome: "ERROR" });
    }
  }
  return { metrics: m, results };
}
