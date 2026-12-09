/**
 * Phase 1.28 — UNIFIED AI SIGNAL contract + validation + adapters.
 *
 * Mevcut `AiServiceResult<T>` (contract.ts, Phase 1.22B) ve T3 inference çıktısı üzerinde SAF
 * (pure) bir normalization view'ıdır. YENİ LLM/model/AI service/Action YOKTUR; DB/ağ/yan-etki YOK
 * (`import type` → runtime bağımlılığı yok, unit-test edilebilir). Signal = AI servisinin ürettiği
 * kanıt/işaret; KARAR DEĞİL (karar = decision-core.ts).
 *
 * Güvenlik sözleşmesi:
 *  - tenantId açıkça taşınır; geçersiz (0/negatif/tam-sayı-değil) → fail-closed (validateSignal).
 *  - confidence YALNIZ [0,1] sonlu sayı VEYA null; uydurma değer yok.
 *  - evidence = provenance REFERANSI (field + ref); ham transcript/telefon/PII payload'a KONMAZ.
 *  - T3 sinyali SHADOW_EVIDENCE_ONLY; T3 is_active=false invariant'ını taşır (aksiyon üretemez).
 */
import type { AiServiceResult } from "./contract";
import type { NormalizedSuggestion } from "./call-action/types";
import type { T3Prediction } from "../ml/inference/t3-model";

export const UNIFIED_SIGNAL_VERSION = "1.0.0";

export type SignalType = "T3_NO_SHOW_RISK" | "CALL_OBJECTION" | "PATIENT_HISTORY";
export const KNOWN_SIGNAL_TYPES: ReadonlySet<string> = new Set<SignalType>([
  "T3_NO_SHOW_RISK",
  "CALL_OBJECTION",
  "PATIENT_HISTORY",
]);

/** Sinyal güvenlik sınıfı. SHADOW_EVIDENCE_ONLY → asla aksiyona yol açamaz (yalnız kanıt/inceleme). */
export type SafetyClass = "SHADOW_EVIDENCE_ONLY" | "OBSERVATIONAL" | "ADVISORY";

export type SignalEvidenceRef = { field: string; ref: string };

export type UnifiedSignal = {
  signalId: string;
  signalType: SignalType;
  sourceService: string;
  entityType: string; // "appointment" | "call" | "patient"
  entityId: number;
  tenantId: number;
  correlationId: string;
  value: number | string | null;
  confidence: number | null; // [0,1] veya null (uydurma yok)
  evidence: SignalEvidenceRef[]; // referans; ham metin/PII YOK
  modelVersion: string | null;
  availableAt: string; // ISO
  expiresAt?: string | null;
  safety: SafetyClass;
  limitations?: string[];
};

export type SignalValidation = { ok: boolean; errors: string[] };

/** Deterministik sinyal kimliği (idempotency anahtarı). */
export function makeSignalId(
  signalType: SignalType,
  entityType: string,
  entityId: number,
  modelVersion: string | null,
): string {
  return `${signalType}:${entityType}:${entityId}:${modelVersion ?? "na"}`;
}

/** Fail-closed doğrulama. Geçersiz tenant/confidence/provenance/tip → ok:false. */
export function validateSignal(sig: UnifiedSignal): SignalValidation {
  const errors: string[] = [];
  if (!Number.isInteger(sig.tenantId) || sig.tenantId <= 0) {
    errors.push("tenantId pozitif tam sayı olmalı (fail-closed; tenant=1 fallback yok)");
  }
  if (!Number.isInteger(sig.entityId) || sig.entityId <= 0) {
    errors.push("entityId pozitif tam sayı olmalı");
  }
  if (!KNOWN_SIGNAL_TYPES.has(sig.signalType)) {
    errors.push(`bilinmeyen signalType: ${String(sig.signalType)}`);
  }
  if (!sig.sourceService || !sig.sourceService.trim()) errors.push("sourceService zorunlu (provenance)");
  if (!sig.correlationId || !sig.correlationId.trim()) errors.push("correlationId zorunlu (provenance)");
  if (!sig.availableAt || Number.isNaN(Date.parse(sig.availableAt))) errors.push("availableAt geçerli ISO olmalı");
  if (sig.confidence !== null) {
    if (typeof sig.confidence !== "number" || !Number.isFinite(sig.confidence) || sig.confidence < 0 || sig.confidence > 1) {
      errors.push("confidence [0,1] sonlu sayı veya null olmalı (uydurma yok)");
    }
  }
  // PII sızıntısı önlemi: evidence referans olmalı (field+ref), serbest metin taşımamalı.
  for (const e of sig.evidence ?? []) {
    if (typeof e.ref !== "string" || typeof e.field !== "string") errors.push("evidence {field, ref} olmalı");
  }
  return { ok: errors.length === 0, errors };
}

// --------------------------------------------------------------------------- //
//  ADAPTERS — mevcut servis çıktısı → UnifiedSignal (big-bang rewrite YOK)     //
// --------------------------------------------------------------------------- //

/**
 * T3 no-show tahmini → UnifiedSignal. SHADOW_EVIDENCE_ONLY (T3 is_active=false invariant).
 * value = kalibre olasılık; confidence = null (per-prediction confidence YOK → uydurma yok).
 * Ham hasta verisi/PII payload'a girmez; evidence yalnız risk-band + model referansı.
 */
export function t3ToSignal(
  pred: T3Prediction,
  ctx: { tenantId: number; appointmentId: number; correlationId: string; modelVersion: string | null; availableAt: string },
): UnifiedSignal {
  return {
    signalId: makeSignalId("T3_NO_SHOW_RISK", "appointment", ctx.appointmentId, ctx.modelVersion),
    signalType: "T3_NO_SHOW_RISK",
    sourceService: "t3-no-show",
    entityType: "appointment",
    entityId: ctx.appointmentId,
    tenantId: ctx.tenantId,
    correlationId: ctx.correlationId,
    value: pred.probability,
    confidence: null,
    evidence: [{ field: "riskBand", ref: pred.riskBand }],
    modelVersion: ctx.modelVersion,
    availableAt: ctx.availableAt,
    safety: "SHADOW_EVIDENCE_ONLY",
    limitations: ["t3_inactive", "forward_evidence_insufficient", "shadow_only", "not_business_roi"],
  };
}

/**
 * Mevcut call-intelligence sonucu (AiServiceResult<NormalizedSuggestion>) → CALL_OBJECTION signal.
 * OBSERVATIONAL (predictive-conversion DEĞİL). Ham transcript/excerpt payload'a KONMAZ; evidence
 * yalnız alan adı + provenance referansı (tam provenance call_ai_suggestions'ta korunur).
 */
export function callObjectionToSignal(
  result: AiServiceResult<NormalizedSuggestion>,
  ctx: { tenantId: number; callLogId: number },
): UnifiedSignal {
  const primary = (result.data as { objections?: { primary?: string } })?.objections?.primary ?? null;
  return {
    signalId: makeSignalId("CALL_OBJECTION", "call", ctx.callLogId, result.version),
    signalType: "CALL_OBJECTION",
    sourceService: result.service, // "call-intelligence"
    entityType: "call",
    entityId: ctx.callLogId,
    tenantId: ctx.tenantId,
    correlationId: result.correlationId,
    value: primary,
    confidence: result.confidence ?? null,
    evidence: (result.evidence ?? []).map((e) => ({ field: e.field, ref: "call_ai_suggestions" })),
    modelVersion: result.version,
    availableAt: result.timestamp ?? new Date(0).toISOString(),
    safety: "OBSERVATIONAL",
    limitations: [...(result.limitations ?? []), "not_predictive_conversion"],
  };
}
