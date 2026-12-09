/**
 * Phase 1.29/1.30 — PRODUCTION SHADOW SIGNAL PIPELINE (pure orchestration).
 *
 * Akış: MEVCUT AI çıktısı → adapter → validateSignal → dedupe → SIGNAL POLICY → Decision Core → gözlem.
 * Yeni AI/LLM/STT/model YOK; DB/ağ/yan-etki YOK (pure → unit-test). Adapter/decision hatası mevcut
 * runtime'ı ETKİLEMEZ (best-effort; sayaca yazılır). Güvenlik ihlalinde FAIL-CLOSED (cross-tenant discard).
 *
 * ÖNEMLİ: Action Engine / mutation / notification / SMS / WhatsApp / recall / waitlist IMPORT EDİLMEZ.
 * Çıktı yalnız gözlemsel (metrics + DecisionResult); aksiyon üretmez.
 */
import { t3ToSignal, callObjectionToSignal, validateSignal, type UnifiedSignal } from "./signal";
import { decide, type DecisionResult } from "./decision-core";
import { applySignalPolicy, dedupeSignals } from "./signal-policy";
import type { AiServiceResult } from "./contract";
import type { NormalizedSuggestion } from "./call-action/types";
import type { T3Prediction } from "../ml/inference/t3-model";

export const SHADOW_PIPELINE_VERSION = "1.1.0";

export type T3ShadowInput = {
  tenantId: number;
  appointmentId: number;
  predId: number; // ml_predictions.id → sinyal-yaşamdöngüsü teknik kimliği
  probability: number;
  riskBand: T3Prediction["riskBand"];
  modelVersion: string | null;
  availableAt: string; // as_of_ts (ISO)
};

export type CallShadowInput = {
  tenantId: number;
  callLogId: number;
  correlationId: string | null; // call_logs.correlation_id (yoksa güvenli discard)
  primaryObjection: string | null;
  confidence: number | null;
  evidenceFields: string[]; // yalnız alan ADLARI (ham metin/PII YOK)
  service?: string;
  version?: string;
  timestamp?: string;
};

export type ShadowMetrics = {
  signals_seen: number;
  signals_valid: number;
  signals_invalid: number;
  signals_cross_tenant: number;
  signals_stale: number;
  decisions_no_action: number;
  decisions_review_required: number;
  decision_conflict: number;
  decision_low_confidence: number;
  t3_shadow_signals: number;
  call_objection_signals: number;
  adapter_errors: number;
  // Phase 1.30 — policy governance metrikleri (eski adlar korunur; backward-compatible)
  signals_policy_eligible: number;
  signals_policy_rejected: number;
  signals_duplicate: number;
  signals_entity_mismatch: number;
  signals_provenance_invalid: number;
};

function emptyMetrics(): ShadowMetrics {
  return {
    signals_seen: 0, signals_valid: 0, signals_invalid: 0, signals_cross_tenant: 0, signals_stale: 0,
    decisions_no_action: 0, decisions_review_required: 0, decision_conflict: 0, decision_low_confidence: 0,
    t3_shadow_signals: 0, call_objection_signals: 0, adapter_errors: 0,
    signals_policy_eligible: 0, signals_policy_rejected: 0, signals_duplicate: 0,
    signals_entity_mismatch: 0, signals_provenance_invalid: 0,
  };
}

/** T3 sinyal-yaşamdöngüsü teknik correlation'ı = prediction DB kimliği (astera/call DEĞİL, uydurma DEĞİL). */
function t3Correlation(predId: number): string {
  return `t3:pred:${predId}`;
}

function buildCallResult(c: CallShadowInput): AiServiceResult<NormalizedSuggestion> {
  return {
    service: c.service ?? "call-intelligence",
    version: c.version ?? "1.0.0",
    status: "success",
    data: { objections: { primary: c.primaryObjection } } as unknown as NormalizedSuggestion,
    correlationId: c.correlationId ?? "",
    confidence: c.confidence,
    evidence: c.evidenceFields.map((f) => ({ field: f, excerpt: "" })), // excerpt adapter'da düşer
    timestamp: c.timestamp,
    limitations: [],
  };
}

export type ShadowRunResult = { metrics: ShadowMetrics; signals: UnifiedSignal[]; decisions: DecisionResult[] };

export function runShadowPipeline(input: {
  tenantId: number;
  t3: T3ShadowInput[];
  calls: CallShadowInput[];
  now: string;
  lowConfidenceThreshold?: number;
}): ShadowRunResult {
  const m = emptyMetrics();
  const built: UnifiedSignal[] = [];

  const consider = (sig: UnifiedSignal | null, kind: "t3" | "call") => {
    m.signals_seen++;
    if (!sig) { m.adapter_errors++; return; }
    if (sig.tenantId !== input.tenantId) { m.signals_cross_tenant++; return; } // fail-closed discard
    if (!validateSignal(sig).ok) { m.signals_invalid++; return; }
    m.signals_valid++;
    if (kind === "t3") m.t3_shadow_signals++; else m.call_objection_signals++;
    built.push(sig);
  };

  for (const t of input.t3) {
    let sig: UnifiedSignal | null = null;
    try {
      sig = t3ToSignal(
        { probability: t.probability, riskBand: t.riskBand } as T3Prediction,
        { tenantId: t.tenantId, appointmentId: t.appointmentId, correlationId: t3Correlation(t.predId), modelVersion: t.modelVersion, availableAt: t.availableAt },
      );
    } catch { sig = null; }
    consider(sig, "t3");
  }
  for (const c of input.calls) {
    // correlation yoksa buildCallResult correlationId="" üretir → validateSignal reddeder (signals_invalid).
    let sig: UnifiedSignal | null = null;
    try {
      sig = callObjectionToSignal(buildCallResult(c), { tenantId: c.tenantId, callLogId: c.callLogId });
    } catch { sig = null; }
    consider(sig, "call");
  }

  // dedupe (semantic) → policy → decision
  const { unique, duplicateIds } = dedupeSignals(built);
  m.signals_duplicate = duplicateIds.length;

  const decisions: DecisionResult[] = [];
  for (const s of unique) {
    const p = applySignalPolicy(s, { tenantId: input.tenantId, now: input.now, lowConfidenceThreshold: input.lowConfidenceThreshold });
    if (p.statuses.includes("ENTITY_MISMATCH")) m.signals_entity_mismatch++;
    if (p.statuses.includes("PROVENANCE_MISSING")) m.signals_provenance_invalid++;
    if (p.eligible) m.signals_policy_eligible++; else m.signals_policy_rejected++;

    let d: DecisionResult;
    try {
      d = decide({ tenantId: input.tenantId, signals: [s], now: input.now, lowConfidenceThreshold: input.lowConfidenceThreshold });
    } catch { m.adapter_errors++; continue; }
    if (d.policyStatus.includes("STALE")) m.signals_stale++;
    if (d.decisionType === "NO_ACTION") m.decisions_no_action++; else m.decisions_review_required++;
    if (d.policyStatus.includes("CONFLICT")) m.decision_conflict++;
    if (d.policyStatus.includes("LOW_CONFIDENCE")) m.decision_low_confidence++;
    decisions.push(d);
  }

  return { metrics: m, signals: unique, decisions };
}
