/**
 * Phase 1.22B — AI Service Contract adapter.
 *
 * Mevcut call-action çıktısı (`NormalizedSuggestion` + persist edilen alanlar) üzerinde SAF (pure)
 * bir normalization view'ıdır. YENİ LLM / model / AI service / Decision Engine / Action YOKTUR.
 * Mevcut `call_ai_suggestions` persistence davranışını DEĞİŞTİRMEZ — yalnız okur.
 *
 * correlationId ÇAĞIRAN tarafından çözülür (zincir): call_ai_suggestions.call_log_id →
 * call_logs.correlation_id. Adapter YENİ correlation ÜRETMEZ; patient/phone/astera_call_id kullanmaz.
 *
 * `import type` kullanılır → runtime bağımlılığı yok (DB/ağ/yan-etki yok; unit-test edilebilir).
 */
import type { NormalizedSuggestion, EvidenceItem } from "./call-action/types";

export const AI_CONTRACT_VERSION = "1.0.0";

export type AiServiceResultKind = "OBSERVATION" | "PREDICTION" | "RECOMMENDATION";

/** Ortak AI servis sonucu. `data` servise özel yapılandırılmış çıktı; ACTION burada YOK. */
export type AiServiceResult<T> = {
  service: string;
  version: string;
  status: "success" | "partial" | "error";
  data: T;
  correlationId: string;
  evidence?: Array<{ field: string; excerpt: string }>;
  confidence?: number | null;
  kind?: AiServiceResultKind;
  timestamp?: string;
  limitations?: string[];
};

/** Adapter girişi = persist edilmiş suggestion'ın contract için gereken alt kümesi. */
export type CallActionContractInput = {
  normalized: NormalizedSuggestion;
  confidenceOverall: number | null;
  evidence: EvidenceItem[] | null;
  reviewFlags: string[] | null;
  invalidReason: string | null;
};

/**
 * `NormalizedSuggestion` → `AiServiceResult<NormalizedSuggestion>` (kind=RECOMMENDATION).
 * @param correlationId zincirle çözülmüş kimlik (call_log_id → call_logs.correlation_id)
 * @param timestamp ISO damga (çağıran verir — adapter saf/deterministik kalsın)
 * Not: tam provenance (input_hash/idempotency/token/cost/latency) contract yüzeyinde TAŞINMAZ;
 * `call_ai_suggestions`'ta AYNEN korunur. limitations'a işaret bırakılır.
 */
export function toAiServiceResult(
  input: CallActionContractInput,
  correlationId: string,
  timestamp?: string,
): AiServiceResult<NormalizedSuggestion> {
  const limitations: string[] = [];
  if (input.reviewFlags && input.reviewFlags.length) limitations.push(...input.reviewFlags);
  if (input.invalidReason) limitations.push(`invalid:${input.invalidReason}`);
  limitations.push("provenance_full_in:call_ai_suggestions");

  return {
    service: "call-intelligence",
    version: AI_CONTRACT_VERSION,
    status: input.invalidReason ? "partial" : "success",
    kind: "RECOMMENDATION",
    data: input.normalized,
    correlationId,
    confidence: input.confidenceOverall,
    evidence: (input.evidence ?? []).map((e) => ({ field: e.field, excerpt: e.excerpt })),
    timestamp,
    limitations,
  };
}
