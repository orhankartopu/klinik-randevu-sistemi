/**
 * Phase 1.28/1.30 — DECISION CORE (deterministik, açıklanabilir, YALNIZ-İNCELEME).
 *
 * UnifiedSignal[] → DecisionResult. Yalnız NO_ACTION / REVIEW_REQUIRED. ACTION ENGINE YOK.
 * Saf/deterministik (DB/ağ/yan-etki yok). now çağıran tarafından verilir.
 *
 * Phase 1.30: sinyal-seviyesi uygunluk (validate + tenant + entity + freshness + provenance +
 * confidence) ve dedup/compatibility artık signal-policy.ts'tedir. Decision Core T3/call/freshness'e
 * özgü hard-coded iş kuralı İÇERMEZ; yalnız policy sonuçlarını yönlendirir. PolicyStatus kanoniği
 * signal-policy.ts'te; burada re-export edilir (duplicate enum yok).
 */
import type { UnifiedSignal } from "./signal";
import { applySignalPolicy, dedupeSignals, assessCompatibility, type PolicyStatus } from "./signal-policy";

export const DECISION_CORE_VERSION = "1.1.0";
export type { PolicyStatus } from "./signal-policy"; // geriye-uyum

export type DecisionType = "NO_ACTION" | "REVIEW_REQUIRED";

export type DecisionResult = {
  decisionId: string;
  decisionType: DecisionType;
  entityType: string | null;
  entityId: number | null;
  tenantId: number;
  correlationId: string | null;
  selectedSignals: string[];
  rationale: string[];
  confidence: number | null;
  policyStatus: PolicyStatus[];
  reviewRequired: boolean;
  createdAt: string;
};

export type DecideInput = {
  tenantId: number;
  signals: UnifiedSignal[];
  now: string; // ISO
  lowConfidenceThreshold?: number; // yalnız verilirse uygulanır (uydurma eşik yok)
};

function stableDecisionId(tenantId: number, correlationId: string | null, selected: string[], type: DecisionType): string {
  const key = [...selected].sort().join(",");
  return `dec:${tenantId}:${correlationId ?? "na"}:${type}:${key}`;
}

function dedup<T>(a: T[]): T[] {
  return a.filter((x, i) => a.indexOf(x) === i);
}

/**
 * Deterministik, review-only değerlendirme. Akış: dedupe → applySignalPolicy → eligible →
 * compatibility → karar. Asla ACTION üretmez; geçersiz/cross-tenant/entity-mismatch fail-closed.
 */
export function decide(input: DecideInput): DecisionResult {
  const { tenantId, signals, now } = input;

  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    return {
      decisionId: stableDecisionId(tenantId, null, [], "NO_ACTION"),
      decisionType: "NO_ACTION", entityType: null, entityId: null, tenantId,
      correlationId: null, selectedSignals: [], rationale: ["tenantId geçersiz (fail-closed)"],
      confidence: null, policyStatus: ["REJECTED_TENANT"], reviewRequired: false, createdAt: now,
    };
  }

  const policyAll: PolicyStatus[] = [];
  const rationale: string[] = [];

  const { unique, duplicateIds } = dedupeSignals(signals);
  if (duplicateIds.length) {
    policyAll.push("DUPLICATE");
    rationale.push(`${duplicateIds.length} mükerrer sinyal atlandı (semantic dedup)`);
  }

  const eligible: UnifiedSignal[] = [];
  for (const s of unique) {
    const p = applySignalPolicy(s, { tenantId, now, lowConfidenceThreshold: input.lowConfidenceThreshold });
    policyAll.push(...p.statuses);
    if (p.eligible) eligible.push(s);
    else rationale.push(`sinyal dışlandı (${s.signalId}): ${p.statuses.join(",")}`);
  }

  if (eligible.length === 0) {
    if (policyAll.length === 0) rationale.push("değerlendirilecek sinyal yok");
    return {
      decisionId: stableDecisionId(tenantId, null, [], "NO_ACTION"),
      decisionType: "NO_ACTION", entityType: null, entityId: null, tenantId,
      correlationId: null, selectedSignals: [], rationale,
      confidence: null, policyStatus: dedup(policyAll), reviewRequired: false, createdAt: now,
    };
  }

  const compat = assessCompatibility(eligible);
  if (compat.conflict) { policyAll.push("CONFLICT"); rationale.push(compat.reason ?? "çelişki"); }

  const ids = eligible.map((s) => s.signalId);
  const confs = eligible.map((s) => s.confidence).filter((c): c is number => c !== null);
  const confidence = confs.length ? Math.min(...confs) : null; // en zayıf halka; yoksa null
  policyAll.push("OK");
  rationale.push(`${eligible.length} eligible sinyal → REVIEW_REQUIRED (aksiyon yok)`);

  return {
    decisionId: stableDecisionId(tenantId, eligible[0].correlationId, ids, "REVIEW_REQUIRED"),
    decisionType: "REVIEW_REQUIRED",
    entityType: eligible[0].entityType,
    entityId: eligible[0].entityId,
    tenantId,
    correlationId: eligible[0].correlationId,
    selectedSignals: ids,
    rationale,
    confidence,
    policyStatus: dedup(policyAll),
    reviewRequired: true,
    createdAt: now,
  };
}
