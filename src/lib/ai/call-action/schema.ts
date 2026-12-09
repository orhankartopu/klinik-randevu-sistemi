/**
 * AI structured output'un ikinci-katman RUNTIME doğrulaması (elle, repo stili).
 * Model tool_use ile şema-zorunlu üretse bile burada TEKRAR doğrularız —
 * güvenilmez girdi ilkesi. Serbest JSON.parse'a güvenmeyiz.
 */
import {
  CONVERSATION_STATUS, OBJECTIONS, TREATMENT_SOURCES, CANDIDATE_ACTIONS,
  CALLBACK_DATE_BASES,
} from "./config";
import type { RawCallInsight } from "./types";
import type { Objection } from "./config";

export type ValidationResult =
  | { ok: true; data: RawCallInsight }
  | { ok: false; reason: string };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const inEnum = <T extends readonly string[]>(v: unknown, e: T): v is T[number] =>
  isStr(v) && (e as readonly string[]).includes(v);
const conf = (v: unknown): number => (isNum(v) ? Math.max(0, Math.min(1, v)) : 0);
const isDateStr = (v: unknown): v is string => isStr(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Modelin ham çıktısını sıkı doğrular. Uymuyorsa reddeder (invalid_output). */
export function validateCallInsight(input: unknown): ValidationResult {
  if (!isObj(input)) return { ok: false, reason: "kök nesne değil" };

  const summary = input.summary;
  if (!isStr(summary) || summary.trim().length < 3) return { ok: false, reason: "summary geçersiz" };

  const t = input.treatment;
  if (!isObj(t) || !inEnum(t.source, TREATMENT_SOURCES))
    return { ok: false, reason: "treatment.source geçersiz" };
  const treatmentValue = t.value == null ? null : isStr(t.value) ? t.value.trim() || null : null;

  const cs = input.conversationStatus;
  if (!isObj(cs) || !inEnum(cs.value, CONVERSATION_STATUS))
    return { ok: false, reason: "conversationStatus geçersiz" };

  const obj = input.objections;
  if (!isObj(obj) || !inEnum(obj.primary, OBJECTIONS))
    return { ok: false, reason: "objections.primary geçersiz" };
  const secondary = Array.isArray(obj.secondary)
    ? obj.secondary.filter((x): x is Objection => inEnum(x, OBJECTIONS)).slice(0, 4)
    : [];

  const f = input.facts;
  if (!isObj(f)) return { ok: false, reason: "facts yok" };
  const facts = {
    explicitAppointmentIntent: isBool(f.explicitAppointmentIntent) ? f.explicitAppointmentIntent : false,
    explicitCallbackRequest: isBool(f.explicitCallbackRequest) ? f.explicitCallbackRequest : false,
    requestedCallbackDate: isDateStr(f.requestedCallbackDate) ? f.requestedCallbackDate : null,
    requestedCallbackDateBasis: inEnum(f.requestedCallbackDateBasis, CALLBACK_DATE_BASES)
      ? f.requestedCallbackDateBasis : "none" as const,
    wantsEarlierSlot: isBool(f.wantsEarlierSlot) ? f.wantsEarlierSlot : false,
    explicitRejection: isBool(f.explicitRejection) ? f.explicitRejection : false,
    wrongNumber: isBool(f.wrongNumber) ? f.wrongNumber : false,
  };

  const ca = input.candidateAction;
  if (!isObj(ca) || !inEnum(ca.type, CANDIDATE_ACTIONS))
    return { ok: false, reason: "candidateAction.type geçersiz" };
  const priority = isNum(ca.priority) ? Math.max(0, Math.min(2, Math.round(ca.priority))) : 0;

  const c = input.confidence;
  const confidence = { overall: conf(isObj(c) ? c.overall : 0), action: conf(isObj(c) ? c.action : 0) };

  const evidence = Array.isArray(input.evidence)
    ? input.evidence
        .filter(isObj)
        .filter((e) => isStr(e.field) && isStr(e.excerpt))
        .slice(0, 8)
        .map((e) => ({
          field: String(e.field).slice(0, 60),
          excerpt: String(e.excerpt).slice(0, 300),
          startOffset: isNum(e.startOffset) ? e.startOffset : undefined,
          endOffset: isNum(e.endOffset) ? e.endOffset : undefined,
        }))
    : [];

  const reviewFlags = Array.isArray(input.reviewFlags)
    ? input.reviewFlags.filter(isStr).slice(0, 12)
    : [];

  return {
    ok: true,
    data: {
      schemaVersion: isStr(input.schemaVersion) ? input.schemaVersion : "1.0",
      summary: summary.trim().slice(0, 1200),
      language: isStr(input.language) ? input.language.slice(0, 8) : "tr",
      treatment: { value: treatmentValue, source: t.source, confidence: conf(t.confidence) },
      conversationStatus: { value: cs.value, confidence: conf(cs.confidence) },
      objections: { primary: obj.primary, secondary, confidence: conf(obj.confidence) },
      facts,
      candidateAction: {
        type: ca.type,
        requestedDate: isDateStr(ca.requestedDate) ? ca.requestedDate : null,
        priority,
        playbookKey: isStr(ca.playbookKey) ? ca.playbookKey : null,
      },
      confidence,
      evidence,
      reviewFlags,
    },
  };
}
