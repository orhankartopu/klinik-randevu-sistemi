import "server-only";
import { and, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { callAiSuggestions, callLogs } from "@/lib/db/schema";

/**
 * SHADOW inceleme verisi (yalnız süperadmin çağırır — guard sayfa/aksiyon katmanında).
 * Liste GÜVENLİ kolonlar: transcript ve raw_structured_output ÇEKİLMEZ (N+1/PII yok).
 */
export type ReviewFilters = {
  from?: string; to?: string; status?: string; objection?: string;
  actionType?: string; band?: "high" | "mid" | "low"; model?: string; promptVersion?: string; invalid?: string;
};
export type ReviewRow = {
  id: number; callLogId: number; createdAt: Date; startedAt: Date | null;
  generationStatus: string; gate: string | null; reviewStatus: string;
  detectedLanguage: string | null; treatmentRaw: string | null; primaryObjection: string | null;
  normalizedSuggestedAction: unknown; confidenceOverall: number | null; confidenceAction: number | null;
  reviewFlags: unknown; modelName: string | null; promptVersion: string | null; schemaVersion: string | null;
  latencyMs: number | null; inputTokens: number | null; outputTokens: number | null;
  estimatedCostUsd: number | null; invalidReason: string | null; attempts: number;
};

function conds(f: ReviewFilters) {
  const c = [];
  if (f.from) c.push(gte(callAiSuggestions.createdAt, sql`${f.from}::date`));
  if (f.to) c.push(lte(callAiSuggestions.createdAt, sql`${f.to}::date + interval '1 day'`));
  if (f.status) c.push(eq(callAiSuggestions.generationStatus, f.status));
  if (f.objection) c.push(eq(callAiSuggestions.primaryObjection, f.objection));
  if (f.model) c.push(eq(callAiSuggestions.modelName, f.model));
  if (f.promptVersion) c.push(eq(callAiSuggestions.promptVersion, f.promptVersion));
  if (f.invalid) c.push(eq(callAiSuggestions.invalidReason, f.invalid));
  if (f.actionType) c.push(sql`${callAiSuggestions.normalizedSuggestedAction}->>'actionType' = ${f.actionType}`);
  if (f.band === "high") c.push(gte(callAiSuggestions.confidenceOverall, 0.8));
  if (f.band === "mid") c.push(and(gte(callAiSuggestions.confidenceOverall, 0.6), sql`${callAiSuggestions.confidenceOverall} < 0.8`));
  if (f.band === "low") c.push(sql`${callAiSuggestions.confidenceOverall} < 0.6`);
  return c.length ? and(...c) : undefined;
}

export async function listShadowSuggestions(
  f: ReviewFilters, page = 1, pageSize = 25,
): Promise<{ rows: ReviewRow[]; total: number }> {
  const where = conds(f);
  const rows = await db
    .select({
      id: callAiSuggestions.id, callLogId: callAiSuggestions.callLogId, createdAt: callAiSuggestions.createdAt,
      startedAt: callLogs.startedAt, generationStatus: callAiSuggestions.generationStatus, gate: callAiSuggestions.gate,
      reviewStatus: callAiSuggestions.reviewStatus, detectedLanguage: callAiSuggestions.detectedLanguage,
      treatmentRaw: callAiSuggestions.treatmentRaw, primaryObjection: callAiSuggestions.primaryObjection,
      normalizedSuggestedAction: callAiSuggestions.normalizedSuggestedAction,
      confidenceOverall: callAiSuggestions.confidenceOverall, confidenceAction: callAiSuggestions.confidenceAction,
      reviewFlags: callAiSuggestions.reviewFlags, modelName: callAiSuggestions.modelName,
      promptVersion: callAiSuggestions.promptVersion, schemaVersion: callAiSuggestions.schemaVersion,
      latencyMs: callAiSuggestions.latencyMs, inputTokens: callAiSuggestions.inputTokens,
      outputTokens: callAiSuggestions.outputTokens, estimatedCostUsd: callAiSuggestions.estimatedCostUsd,
      invalidReason: callAiSuggestions.invalidReason, attempts: callAiSuggestions.attempts,
    })
    .from(callAiSuggestions)
    .leftJoin(callLogs, eq(callAiSuggestions.callLogId, callLogs.id))
    .where(where)
    .orderBy(desc(callAiSuggestions.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(callAiSuggestions).where(where);
  return { rows: rows as ReviewRow[], total: n ?? 0 };
}

/** Detay — yapılandırılmış çıkarım + evidence + policy. Transcript ÇEKİLMEZ. */
export async function getSuggestionDetail(id: number) {
  const [row] = await db
    .select({
      id: callAiSuggestions.id, callLogId: callAiSuggestions.callLogId, patientId: callAiSuggestions.patientId,
      createdAt: callAiSuggestions.createdAt, generationStatus: callAiSuggestions.generationStatus,
      reviewStatus: callAiSuggestions.reviewStatus, gate: callAiSuggestions.gate, summary: callAiSuggestions.summary,
      detectedLanguage: callAiSuggestions.detectedLanguage, treatmentRaw: callAiSuggestions.treatmentRaw,
      treatmentId: callAiSuggestions.treatmentId, conversationStatus: callAiSuggestions.conversationStatus,
      primaryObjection: callAiSuggestions.primaryObjection, secondaryObjections: callAiSuggestions.secondaryObjections,
      facts: callAiSuggestions.facts, aiCandidateAction: callAiSuggestions.aiCandidateAction,
      normalizedSuggestedAction: callAiSuggestions.normalizedSuggestedAction, policyNotes: callAiSuggestions.policyNotes,
      confidenceOverall: callAiSuggestions.confidenceOverall, confidenceAction: callAiSuggestions.confidenceAction,
      evidence: callAiSuggestions.evidence, reviewFlags: callAiSuggestions.reviewFlags,
      modelName: callAiSuggestions.modelName, modelProvider: callAiSuggestions.modelProvider,
      promptVersion: callAiSuggestions.promptVersion, schemaVersion: callAiSuggestions.schemaVersion,
      latencyMs: callAiSuggestions.latencyMs, inputTokens: callAiSuggestions.inputTokens,
      outputTokens: callAiSuggestions.outputTokens, estimatedCostUsd: callAiSuggestions.estimatedCostUsd,
      invalidReason: callAiSuggestions.invalidReason, attempts: callAiSuggestions.attempts,
    })
    .from(callAiSuggestions)
    .where(eq(callAiSuggestions.id, id));
  return row ?? null;
}

export async function getReviewFacets() {
  const models = await db.selectDistinct({ v: callAiSuggestions.modelName }).from(callAiSuggestions);
  const prompts = await db.selectDistinct({ v: callAiSuggestions.promptVersion }).from(callAiSuggestions);
  const statuses = await db.selectDistinct({ v: callAiSuggestions.generationStatus }).from(callAiSuggestions);
  const objections = await db.selectDistinct({ v: callAiSuggestions.primaryObjection }).from(callAiSuggestions);
  const clean = (a: { v: string | null }[]) => a.map((x) => x.v).filter((x): x is string => !!x).sort();
  return { models: clean(models), prompts: clean(prompts), statuses: clean(statuses), objections: clean(objections) };
}

/** Bir hastanın GÜNCEL (superseded olmayan) AI önerileri — hasta detayı "AI Taslak" kartı için. */
export type PatientSuggestionRow = {
  id: number; callLogId: number; startedAt: Date | null; generationStatus: string; reviewStatus: string;
  gate: string | null; summary: string | null; treatmentRaw: string | null; treatmentId: number | null;
  primaryObjection: string | null; normalizedSuggestedAction: unknown; confidenceOverall: number | null;
  reviewFlags: unknown; appliedAction: unknown; appliedEntityType: string | null; appliedEntityId: number | null;
  dismissReason: string | null; invalidReason: string | null; editedBeforeApply: boolean;
};

export async function getPatientSuggestions(patientId: number): Promise<PatientSuggestionRow[]> {
  const rows = await db
    .select({
      id: callAiSuggestions.id, callLogId: callAiSuggestions.callLogId, startedAt: callLogs.startedAt,
      generationStatus: callAiSuggestions.generationStatus, reviewStatus: callAiSuggestions.reviewStatus,
      gate: callAiSuggestions.gate, summary: callAiSuggestions.summary, treatmentRaw: callAiSuggestions.treatmentRaw,
      treatmentId: callAiSuggestions.treatmentId, primaryObjection: callAiSuggestions.primaryObjection,
      normalizedSuggestedAction: callAiSuggestions.normalizedSuggestedAction,
      confidenceOverall: callAiSuggestions.confidenceOverall, reviewFlags: callAiSuggestions.reviewFlags,
      appliedAction: callAiSuggestions.appliedAction, appliedEntityType: callAiSuggestions.appliedEntityType,
      appliedEntityId: callAiSuggestions.appliedEntityId, dismissReason: callAiSuggestions.dismissReason,
      invalidReason: callAiSuggestions.invalidReason, editedBeforeApply: callAiSuggestions.editedBeforeApply,
    })
    .from(callAiSuggestions)
    .leftJoin(callLogs, eq(callAiSuggestions.callLogId, callLogs.id))
    .where(and(
      eq(callAiSuggestions.patientId, patientId),
      isNull(callAiSuggestions.supersededAt),
      sql`${callAiSuggestions.generationStatus} IN ('analyzing','completed','invalid_output','failed','retry_exhausted')`,
    ))
    .orderBy(desc(callAiSuggestions.createdAt))
    .limit(5);
  return rows as PatientSuggestionRow[];
}
