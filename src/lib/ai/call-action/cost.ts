/**
 * AI kullanım maliyeti hesabı. Fiyatlar COST_MAP'ten (config) okunur — kod içine
 * gömülmez. Değer USD cinsindendir; DB'de estimatedCost olarak saklanır.
 */
import { COST_MAP } from "./config";

export type UsageCost = { model: string; inputTokens: number; outputTokens: number; sttSeconds: number; usd: number };

export function calculateAiUsageCost(input: {
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  sttSeconds?: number;
}): UsageCost {
  const m = COST_MAP[input.model] ?? {};
  const inTok = Math.max(0, input.inputTokens ?? 0);
  const outTok = Math.max(0, input.outputTokens ?? 0);
  const sttSec = Math.max(0, input.sttSeconds ?? 0);
  const usd =
    (inTok / 1_000_000) * (m.inPerM ?? 0) +
    (outTok / 1_000_000) * (m.outPerM ?? 0) +
    (sttSec / 60) * (m.perMinute ?? 0);
  return {
    model: input.model,
    inputTokens: inTok,
    outputTokens: outTok,
    sttSeconds: sttSec,
    usd: Math.round(usd * 1e6) / 1e6, // 6 ondalık
  };
}
