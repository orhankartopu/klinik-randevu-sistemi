/**
 * Phase 1.31 — EVIDENCE model (pure domain).
 *
 * Bir decision'ın (dolayısıyla sinyalin) SONUCUNU (outcome) değişmez, izlenebilir bir kayda bağlar.
 * PURE TS: db/drizzle/next/AI/action IMPORT ETMEZ (unit-test edilebilir; yan etki yok).
 *
 * Ayrım: SIGNAL="ne gördük", DECISION="ne düşündük", OUTCOME="ne oldu", EVIDENCE="bunların bağı",
 * EVALUATION="ne kadar doğruydu" (ayrı katman). Evidence "model doğru" DEMEZ; yalnız bağlar.
 * PII/telefon/isim/transcript TAŞINMAZ. Association ≠ causality.
 */
import type { DecisionResult } from "./decision-core";
import type { OutcomeResult } from "./outcome";
import { isMatured, isImmature } from "./outcome";

export const EVIDENCE_VERSION = "1.0.0";

export type EvidenceQuality = "VALID" | "IMMATURE" | "UNKNOWN" | "INVALID";

export type EvidenceProvenance = {
  sourceService: string | null;
  modelVersion: string | null;
  outcomeSourceEntityType: string | null;
  outcomeSourceEntityId: number | null;
};

export type EvidenceRecord = {
  evidenceId: string;
  tenantId: number;
  correlationId: string | null;
  signalIds: string[];
  decisionId: string;
  entityType: string | null;
  entityId: number | null;
  predictionAt: string;
  outcomeType: OutcomeResult["outcomeType"];
  outcomeStatus: OutcomeResult["status"];
  outcomeFact: OutcomeResult["fact"];
  outcomeAt: string | null;
  leadTimeMs: number | null; // outcomeAt - predictionAt; belirsizse null
  quality: EvidenceQuality;
  value: number | null; // descriptive (revenue); feature değil
  provenance: EvidenceProvenance;
  limitations: string[];
};

function qualityOf(o: OutcomeResult): EvidenceQuality {
  if (isMatured(o)) return "VALID";
  if (isImmature(o)) return "IMMATURE";
  return "UNKNOWN";
}

function leadMs(predictionAt: string, outcomeAt: string | null): number | null {
  if (!outcomeAt) return null;
  const p = Date.parse(predictionAt);
  const o = Date.parse(outcomeAt.length <= 10 ? outcomeAt + "T00:00:00Z" : outcomeAt);
  if (!Number.isFinite(p) || !Number.isFinite(o)) return null;
  return o - p;
}

/** Deterministik evidenceId (idempotency). outcomeAt yoksa "immature" (uydurma timestamp yok). */
export function makeEvidenceId(tenantId: number, decisionId: string, outcomeType: string, outcomeAt: string | null): string {
  return `ev:${tenantId}:${decisionId}:${outcomeType}:${outcomeAt ?? "immature"}`;
}

/** Decision + Outcome → EvidenceRecord (pure, deterministik). */
export function buildEvidence(input: {
  decision: DecisionResult;
  predictionAt: string;
  outcome: OutcomeResult;
  sourceService: string | null;
  modelVersion: string | null;
}): EvidenceRecord {
  const { decision, outcome } = input;
  const quality = qualityOf(outcome);
  return {
    evidenceId: makeEvidenceId(decision.tenantId, decision.decisionId, outcome.outcomeType, outcome.outcomeAt),
    tenantId: decision.tenantId,
    correlationId: decision.correlationId,
    signalIds: decision.selectedSignals,
    decisionId: decision.decisionId,
    entityType: decision.entityType,
    entityId: decision.entityId,
    predictionAt: input.predictionAt,
    outcomeType: outcome.outcomeType,
    outcomeStatus: outcome.status,
    outcomeFact: outcome.fact,
    outcomeAt: outcome.outcomeAt,
    leadTimeMs: leadMs(input.predictionAt, outcome.outcomeAt),
    quality,
    value: outcome.value,
    provenance: {
      sourceService: input.sourceService,
      modelVersion: input.modelVersion,
      outcomeSourceEntityType: outcome.sourceEntityType,
      outcomeSourceEntityId: outcome.sourceEntityId,
    },
    limitations: outcome.limitations,
  };
}

export type EvidenceValidation = { ok: boolean; quality: EvidenceQuality; errors: string[] };

/** Fail-closed doğrulama: tenant + provenance + kimlik. INVALID → eligible değil. */
export function validateEvidence(rec: EvidenceRecord): EvidenceValidation {
  const errors: string[] = [];
  if (!Number.isInteger(rec.tenantId) || rec.tenantId <= 0) errors.push("tenantId pozitif tam sayı olmalı (fail-closed)");
  if (!rec.decisionId) errors.push("decisionId zorunlu");
  if (!rec.predictionAt || Number.isNaN(Date.parse(rec.predictionAt))) errors.push("predictionAt geçerli ISO olmalı");
  if (!rec.provenance || !rec.provenance.sourceService) errors.push("provenance.sourceService zorunlu");
  const quality: EvidenceQuality = errors.length ? "INVALID" : rec.quality;
  return { ok: errors.length === 0, quality, errors };
}

export type EvidenceMetrics = {
  evidence_candidates: number;
  evidence_matured: number;
  evidence_immature: number;
  evidence_unknown: number;
  evidence_invalid: number;
  evidence_duplicates: number;
  outcome_by_type: Record<string, number>;
};

/** Kayıt listesi → gözlemsel metrikler (PII yok). Dedup deterministik evidenceId ile. */
export function evidenceMetrics(records: EvidenceRecord[]): EvidenceMetrics {
  const m: EvidenceMetrics = {
    evidence_candidates: 0, evidence_matured: 0, evidence_immature: 0, evidence_unknown: 0,
    evidence_invalid: 0, evidence_duplicates: 0, outcome_by_type: {},
  };
  const seen = new Set<string>();
  for (const r of records) {
    m.evidence_candidates++;
    if (seen.has(r.evidenceId)) { m.evidence_duplicates++; continue; }
    seen.add(r.evidenceId);
    const v = validateEvidence(r);
    if (!v.ok) { m.evidence_invalid++; continue; }
    if (r.quality === "VALID") m.evidence_matured++;
    else if (r.quality === "IMMATURE") m.evidence_immature++;
    else m.evidence_unknown++;
    m.outcome_by_type[r.outcomeType] = (m.outcome_by_type[r.outcomeType] ?? 0) + 1;
  }
  return m;
}
