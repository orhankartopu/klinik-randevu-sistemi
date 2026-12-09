/**
 * Phase 1.32 — EVIDENCE persistence repository (data-access; pure domain'dan AYRI).
 *
 * Phase 1.31 EvidenceRecord'u ai_evidence tablosuna DEĞİŞMEZ (append-only), idempotent, tenant-safe
 * yazar/okur. Pure domain (evidence.ts/outcome.ts) DB import ETMEZ; bu katman köprüdür.
 * DB-agnostik `SqlExecutor` (pg.Pool.query ile uyumlu) → prod adapter VEYA throwaway aynı kodla.
 *
 * FAIL-CLOSED: INVALID evidence persist EDİLMEZ (validateEvidence). Idempotency DB'de:
 * INSERT ... ON CONFLICT (tenant_id, evidence_id) DO NOTHING (race-safe; app-level SELECT-then-INSERT değil).
 * Runtime OTOMATİK ÇAĞRILMAZ (yalnız dry-run / gelecekteki adapter). Action/LLM/STT IMPORT ETMEZ.
 */
import type { EvidenceRecord } from "./evidence";
import { validateEvidence, EVIDENCE_VERSION } from "./evidence";

export interface SqlExecutor {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export type PersistResult = { attempted: number; inserted: number; skippedInvalid: number; conflicts: number };

const COLS = [
  "tenant_id", "evidence_id", "evidence_version", "correlation_id", "decision_id", "signal_ids",
  "entity_type", "entity_id", "prediction_at", "outcome_type", "outcome_status", "outcome_fact",
  "outcome_at", "lead_time_ms", "quality", "value", "provenance", "limitations",
];

/** EvidenceRecord → satır değerleri (JSONB alanları JSON string). PII taşımaz. */
export function evidenceToParams(r: EvidenceRecord): unknown[] {
  return [
    r.tenantId, r.evidenceId, EVIDENCE_VERSION, r.correlationId, r.decisionId,
    JSON.stringify(r.signalIds ?? []), r.entityType, r.entityId, r.predictionAt, r.outcomeType,
    r.outcomeStatus, r.outcomeFact, r.outcomeAt, r.leadTimeMs, r.quality, r.value,
    JSON.stringify(r.provenance ?? {}), JSON.stringify(r.limitations ?? []),
  ];
}

export class EvidenceRepository {
  constructor(private readonly exec: SqlExecutor) {}

  /** VALID/IMMATURE/UNKNOWN persist; INVALID atlanır. Idempotent (ON CONFLICT DO NOTHING). */
  async insertMany(records: EvidenceRecord[]): Promise<PersistResult> {
    const res: PersistResult = { attempted: records.length, inserted: 0, skippedInvalid: 0, conflicts: 0 };
    for (const r of records) {
      const v = validateEvidence(r);
      if (!v.ok) { res.skippedInvalid++; continue; }
      const params = evidenceToParams(r);
      const ph = params.map((_, i) => `$${i + 1}`).join(", ");
      const out = await this.exec.query(
        `INSERT INTO ai_evidence (${COLS.join(", ")}) VALUES (${ph})
         ON CONFLICT (tenant_id, evidence_id) DO NOTHING RETURNING id`,
        params,
      );
      if (out.rows.length) res.inserted++; else res.conflicts++;
    }
    return res;
  }

  async findByEvidenceId(tenantId: number, evidenceId: string) {
    return (await this.exec.query(
      `SELECT * FROM ai_evidence WHERE tenant_id = $1 AND evidence_id = $2`, [tenantId, evidenceId],
    )).rows;
  }
  async findByDecision(tenantId: number, decisionId: string) {
    return (await this.exec.query(
      `SELECT * FROM ai_evidence WHERE tenant_id = $1 AND decision_id = $2 ORDER BY prediction_at`, [tenantId, decisionId],
    )).rows;
  }
  async findByEntity(tenantId: number, entityType: string, entityId: number) {
    return (await this.exec.query(
      `SELECT * FROM ai_evidence WHERE tenant_id = $1 AND entity_type = $2 AND entity_id = $3`, [tenantId, entityType, entityId],
    )).rows;
  }
  async findByCorrelation(tenantId: number, correlationId: string) {
    return (await this.exec.query(
      `SELECT * FROM ai_evidence WHERE tenant_id = $1 AND correlation_id = $2`, [tenantId, correlationId],
    )).rows;
  }
  async count(tenantId: number): Promise<number> {
    const r = (await this.exec.query(`SELECT count(*)::int AS c FROM ai_evidence WHERE tenant_id = $1`, [tenantId])).rows[0];
    return Number(r?.c ?? 0);
  }
}
