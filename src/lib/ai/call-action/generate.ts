/**
 * generateCallActionSuggestion — TEK çağrının Faz 1 analizini üretir (persist ETMEZ).
 * Akış: eligibility → PII redaction → inputHash → tool_use → runtime validation →
 * CallActionPolicy → cost/latency. Provider ENJEKTE edilir (test için mock).
 * Modele hasta adı/telefon GÖNDERİLMEZ; yalnız maskeli transkript + tedavi listesi.
 */
import {
  MODELS, USE_CHEAP_MODEL, WORKER, PROMPT_VERSION, OUTPUT_SCHEMA_VERSION, REDACTION_VERSION,
} from "./config";
import { redactTranscript } from "./redact";
import { sha256, idempotencyKey, type Fingerprint } from "./fingerprint";
import { SYSTEM_PROMPT, buildUserMessage, CALL_ACTION_TOOL } from "./prompt";
import { validateCallInsight } from "./schema";
import { normalizeSuggestion, type PolicyContext } from "./policy";
import { calculateAiUsageCost } from "./cost";
import { istanbulToday } from "./dates";
import { ProviderError } from "./errors";
import type { ProviderCall } from "./anthropic";
import type { RawCallInsight, NormalizedSuggestion } from "./types";

export type GenerateInput = {
  callLogId: number;
  transcript: string;
  direction: string;
  treatments: string[];
  treatmentByName: Map<string, number>;
  now: Date;
  provider: ProviderCall;
};

export type GenerateResult =
  | { outcome: "skipped"; reason: string }
  | { outcome: "failed"; errorKind: "transient" | "permanent"; errorCode: string; latencyMs: number }
  | { outcome: "invalid_output"; invalidReason: string; latencyMs: number; usage: Usage }
  | {
      outcome: "completed";
      raw: RawCallInsight;
      normalized: NormalizedSuggestion;
      treatmentId: number | null;
      fingerprint: Fingerprint;
      idempotencyKey: string;
      usage: Usage;
      latencyMs: number;
      model: { provider: string; name: string };
    };

type Usage = { inputTokens: number; outputTokens: number; estimatedCostUsd: number };

const activeModel = () => (USE_CHEAP_MODEL ? MODELS.cheap : MODELS.strong);

export async function generateCallActionSuggestion(input: GenerateInput): Promise<GenerateResult> {
  const t = (input.transcript ?? "").trim();
  if (t.replace(/\s/g, "").length < WORKER.minTranscriptChars) {
    return { outcome: "skipped", reason: "transcript_too_short" };
  }

  // 1) PII maskeleme (modele maskeli metin gider) + 2) input hash
  const { text: redacted } = redactTranscript(t.slice(0, WORKER.maxTranscriptChars));
  const inputHash = sha256(redacted);
  const model = activeModel();
  const fingerprint: Fingerprint = {
    callLogId: input.callLogId,
    promptVersion: PROMPT_VERSION,
    schemaVersion: OUTPUT_SCHEMA_VERSION,
    modelName: model.model,
    redactionVersion: REDACTION_VERSION,
    inputHash,
  };

  const userMessage = buildUserMessage(redacted, {
    treatments: input.treatments,
    direction: input.direction,
    todayIstanbul: istanbulToday(input.now),
  });

  // 3) Provider (structured tool_use) + timeout
  const startedMs = input.now.getTime();
  let providerOut;
  try {
    providerOut = await input.provider({
      model: model.model,
      system: SYSTEM_PROMPT,
      userMessage,
      tool: CALL_ACTION_TOOL,
      toolName: CALL_ACTION_TOOL.name,
      maxTokens: 1500,
      timeoutMs: WORKER.providerTimeoutMs,
    });
  } catch (e) {
    const pe = e instanceof ProviderError ? e : new ProviderError("transient", "UNKNOWN");
    return { outcome: "failed", errorKind: pe.kind, errorCode: pe.code, latencyMs: elapsed(startedMs) };
  }
  const latencyMs = elapsed(startedMs);
  const usage: Usage = {
    inputTokens: providerOut.inputTokens,
    outputTokens: providerOut.outputTokens,
    estimatedCostUsd: calculateAiUsageCost({
      model: model.model, inputTokens: providerOut.inputTokens, outputTokens: providerOut.outputTokens,
    }).usd,
  };

  // 4) Runtime doğrulama (ikinci katman)
  const v = validateCallInsight(providerOut.toolInput);
  if (!v.ok) return { outcome: "invalid_output", invalidReason: v.reason, latencyMs, usage };

  // 5) Politika motoru
  const ctx: PolicyContext = { now: input.now, treatmentByName: input.treatmentByName };
  const normalized = normalizeSuggestion(v.data, ctx);

  return {
    outcome: "completed",
    raw: v.data,
    normalized,
    treatmentId: normalized.treatmentId,
    fingerprint,
    idempotencyKey: idempotencyKey(fingerprint),
    usage,
    latencyMs,
    model: { provider: model.provider, name: model.model },
  };
}

function elapsed(startMs: number): number {
  return Math.max(0, Date.now() - startMs);
}
