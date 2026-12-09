/**
 * Phase 1.34B — RUNTIME EVIDENCE INGEST (T3 SHADOW-ONLY).
 *
 * Yeni T3 shadow prediction'larını MEVCUT zincir üzerinden ai_evidence'a yazar:
 *   t3ToSignal → validateSignal → decide → resolveAttendanceOutcome → buildEvidence → validateEvidence
 *   → EvidenceRepository.insertMany (INSERT ... ON CONFLICT (tenant_id, evidence_id) DO NOTHING).
 *
 * KESİN SINIRLAR:
 *  - Yeni domain contract YOK (yalnız reuse). Action/LLM/STT IMPORT ETMEZ. UPDATE/DELETE YOK.
 *  - Yalnız ai_evidence yazar; başka tabloya mutation YOK. Append-only (IMMATURE→MATURED = yeni row).
 *  - Tenant fail-closed: prediction.tenant ≠ appointment.tenant → yazma. tenantId<=0 → yazma. Fallback YOK.
 *  - predictionAt = as_of_ts (point-in-time; forward monitor lead anchor'ı ile aynı). Negative lead → yazma.
 *  - T3 aktivasyonu DEĞİL: signal SHADOW_EVIDENCE_ONLY, decision actionable=false (aksiyon üretilmez).
 *  - Flag-gated (isRuntimeEvidenceWriteEnabled). Default OFF → hiçbir write.
 */
import { t3ToSignal, validateSignal } from "./signal";
import { decide } from "./decision-core";
import { resolveAttendanceOutcome } from "./outcome";
import { buildEvidence, validateEvidence } from "./evidence";
import { EvidenceRepository, type SqlExecutor } from "./evidence-repository";
import type { T3Prediction } from "../ml/inference/t3-model";

/** Bu run'da işlenen (tercihen created:true) tek T3 prediction için evidence girdisi. */
export type T3EvidenceInput = {
  predictionId: number;
  tenantId: number;
  appointmentId: number;
  appointmentTenantId: number | null; // tenant-doğrulanmış lookup; null → appointment yok
  appointmentStatus: string | null;
  appointmentDate: string | null; // YYYY-MM-DD
  asOf: string; // ISO — predictionAt (as_of_ts)
  probability: number;
  riskBand: string;
  modelVersion: string | null; // ml_model_versions.model_version (gerçek; hard-code DEĞİL)
};

export type IngestMetrics = {
  attempted: number;
  inserted: number;
  duplicate: number;
  invalidSignal: number;
  invalidEvidence: number;
  missingEntity: number;
  tenantMismatch: number;
  negativeLead: number;
  error: number;
};

/** Fail-safe flag: SADECE "1" açar. Eksik/0/geçersiz → OFF. `!== "0"` gibi tehlikeli default YOK. */
export function isRuntimeEvidenceWriteEnabled(): boolean {
  return process.env.AI_EVIDENCE_RUNTIME_WRITE === "1";
}

/** Canary limiti (pozitif tam sayı). Yoksa/geçersizse null (limitsiz). */
export function canaryLimit(): number | null {
  const raw = process.env.AI_EVIDENCE_CANARY_LIMIT;
  if (!raw || !/^[0-9]+$/.test(raw.trim())) return null;
  const n = parseInt(raw.trim(), 10);
  return n > 0 ? n : null;
}

/**
 * T3 evidence ingest. inputs = bu run'ın yeni prediction'ları. maxWrites verilirse ilk N input işlenir
 * (canary). Idempotent: aynı prediction tekrar → DB conflict → duplicate (yeni row YOK).
 */
export async function ingestT3Evidence(
  exec: SqlExecutor,
  inputs: T3EvidenceInput[],
  opts: { maxWrites?: number | null; now: string },
): Promise<IngestMetrics> {
  const m: IngestMetrics = {
    attempted: 0, inserted: 0, duplicate: 0, invalidSignal: 0, invalidEvidence: 0,
    missingEntity: 0, tenantMismatch: 0, negativeLead: 0, error: 0,
  };
  const repo = new EvidenceRepository(exec);
  const cap = opts.maxWrites ?? null;
  const slice = cap == null ? inputs : inputs.slice(0, cap);

  for (const inp of slice) {
    m.attempted++;
    try {
      // Tenant fail-closed (§33/§34)
      if (!Number.isInteger(inp.tenantId) || inp.tenantId <= 0) { m.tenantMismatch++; continue; }
      // Missing entity (§22): UNKNOWN evidence YAZMA, atla + metric
      if (inp.appointmentTenantId == null || inp.appointmentStatus == null || inp.appointmentDate == null) {
        m.missingEntity++; continue;
      }
      // Cross-tenant (§21/§34): prediction.tenant ≠ appointment.tenant → reddet
      if (inp.appointmentTenantId !== inp.tenantId) { m.tenantMismatch++; continue; }

      const sig = t3ToSignal(
        { probability: inp.probability, riskBand: inp.riskBand as T3Prediction["riskBand"] } as T3Prediction,
        { tenantId: inp.tenantId, appointmentId: inp.appointmentId, correlationId: `t3:pred:${inp.predictionId}`,
          modelVersion: inp.modelVersion, availableAt: inp.asOf },
      );
      if (!validateSignal(sig).ok || sig.tenantId !== inp.tenantId) { m.invalidSignal++; continue; }

      const d = decide({ tenantId: inp.tenantId, signals: [sig], now: opts.now });
      const outcome = resolveAttendanceOutcome({
        appointment: { id: inp.appointmentId, status: inp.appointmentStatus, date: inp.appointmentDate },
      });
      const ev = buildEvidence({ decision: d, predictionAt: inp.asOf, outcome, sourceService: "t3-no-show", modelVersion: sig.modelVersion });

      // Negative lead guard (§30): predictionAt > outcomeAt → INVALID, silent-correction YOK
      if (ev.leadTimeMs != null && ev.leadTimeMs < 0) { m.negativeLead++; continue; }
      if (!validateEvidence(ev).ok) { m.invalidEvidence++; continue; }

      const res = await repo.insertMany([ev]);
      if (res.inserted) m.inserted++;
      else if (res.conflicts) m.duplicate++;
      else if (res.skippedInvalid) m.invalidEvidence++;
    } catch {
      m.error++; // sessiz swallow DEĞİL — sayılır + çağıran loglar (§50)
    }
  }
  return m;
}
