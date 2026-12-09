import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { callLogs, callAiSuggestions, treatments } from "@/lib/db/schema";
import {
  WORKER, MODELS, USE_CHEAP_MODEL, PROMPT_VERSION, OUTPUT_SCHEMA_VERSION, REDACTION_VERSION,
  shadowMaxAgeHours, shadowSamplePercent,
} from "./config";
import type { FeatureMode } from "./config";
import { modeAllows } from "./mode";
import { getOrInitActivationWatermark, getRollingCounters } from "./state";
import { isSampled } from "./sampling";
import { generateCallActionSuggestion } from "./generate";
import { recordWorkerStart, recordWorkerResult } from "./heartbeat";
import type { ProviderCall } from "./anthropic";

/**
 * Bağımsız SHADOW worker. Mevcut legacy hattına (transcribe/summarizeCall/interviews/
 * call_logs.summary/aiStatus) HİÇ dokunmaz — yalnız call_ai_suggestions'a yazar.
 * Backlog birikmez: watermark + max-age penceresi + deterministik örnekleme.
 * Yanıt yalnız aggregate sayaç (hasta verisi YOK).
 */
export type ShadowRunResult = {
  ok: true; mode: FeatureMode; claimed: number; completed: number; invalid: number;
  failed: number; retryExhausted: number; skipped: number; capReached: boolean;
};
type ClaimedRow = { id: number; call_log_id: number; patient_id: number | null };
type CounterKey = "completed" | "invalid" | "failed" | "retryExhausted" | "skipped";

/**
 * Dışa açık giriş noktası — heartbeat'i (PII yok, yalnız zaman/sayaç) başlangıçta ve HER
 * çıkış yolunda (başarı/hata) güvenli biçimde günceller, gerçek işi `runShadowGenerationInner`'a
 * bırakır. mode="off" İSTİSNA: mevcut "off → tam no-op, app_state'e HİÇ dokunma (watermark bile
 * oluşmaz)" sözleşmesi (bkz. tests/callaction-worker.itest.ts) KORUNUR — heartbeat de off'ta
 * yazılmaz. shadow/review_only/active'de heartbeat her turda güncellenir; böylece "worker hiç
 * çalışmadı" (heartbeat yok) ile "çalıştı ama claimed=0" readiness'te ayırt edilebilir.
 */
export async function runShadowGeneration(opts: {
  now: Date; provider: ProviderCall; mode: FeatureMode;
}): Promise<ShadowRunResult> {
  if (!modeAllows.generate(opts.mode)) return runShadowGenerationInner(opts); // off → no-op, heartbeat YOK

  await recordWorkerStart(opts.now);
  try {
    const result = await runShadowGenerationInner(opts);
    await recordWorkerResult(opts.now, {
      status: "completed", claimed: result.claimed, completed: result.completed, failed: result.failed,
    });
    return result;
  } catch (e) {
    await recordWorkerResult(opts.now, { status: "failed", claimed: 0, completed: 0, failed: 0 });
    throw e;
  }
}

async function runShadowGenerationInner(opts: {
  now: Date; provider: ProviderCall; mode: FeatureMode;
}): Promise<ShadowRunResult> {
  const base: ShadowRunResult = {
    ok: true, mode: opts.mode, claimed: 0, completed: 0, invalid: 0, failed: 0,
    retryExhausted: 0, skipped: 0, capReached: false,
  };
  if (!modeAllows.generate(opts.mode)) return base; // off → no-op (watermark bile oluşmaz)

  const counters = await getRollingCounters();
  if (counters.completed >= WORKER.dailyCallCap || counters.costUsd >= WORKER.dailyCostCapUsd) {
    return { ...base, capReached: true };
  }
  // Tek worker asla cap aşmaz: batch kalan kotayla sınırlı (overshoot bounded — docs C.5)
  const batch = Math.min(WORKER.batchSize, Math.max(0, WORKER.dailyCallCap - counters.completed));
  if (batch <= 0) return { ...base, capReached: true };

  const watermark = await getOrInitActivationWatermark(opts.now);
  const model = USE_CHEAP_MODEL ? MODELS.cheap : MODELS.strong;
  const maxAgeHours = shadowMaxAgeHours();
  const samplePercent = shadowSamplePercent();

  // Stale recovery: lease geçmiş 'analyzing' → 'failed' (retry havuzuna)
  await db.execute(sql`
    UPDATE call_ai_suggestions SET generation_status = 'failed', last_error_code = 'LEASE_EXPIRED'
    WHERE generation_status = 'analyzing' AND claimed_at IS NOT NULL
      AND claimed_at < now() - (${WORKER.leaseMinutes} * interval '1 minute')
  `);

  // 1) ADAY havuzu (watermark + max-age penceresi + güncel öneri yok)
  const cand = await db.execute(sql`
    SELECT cl.id, cl.patient_id FROM call_logs cl
    WHERE cl.transcript IS NOT NULL
      AND char_length(cl.transcript) >= ${WORKER.minTranscriptChars}
      AND cl.call_result = 'görüşüldü'
      AND cl.started_at >= ${watermark}::timestamptz
      AND cl.started_at >= now() - (${maxAgeHours} * interval '1 hour')
      AND NOT EXISTS (SELECT 1 FROM call_ai_suggestions s WHERE s.call_log_id = cl.id AND s.superseded_at IS NULL)
    ORDER BY cl.started_at DESC
    LIMIT ${batch * 20}
  `);
  const candidates = (cand.rows ?? []) as unknown as Array<{ id: number; patient_id: number | null }>;
  // 2) Deterministik örnekleme → batch kadar
  const sampledIds = candidates.filter((c) => isSampled(c.id, samplePercent)).slice(0, batch).map((c) => c.id);

  let claimed: ClaimedRow[] = [];
  if (sampledIds.length) {
    const claimNew = await db.execute(sql`
      INSERT INTO call_ai_suggestions
        (call_log_id, patient_id, tenant_id, generation_status, generation_version,
         model_provider, model_name, prompt_version, schema_version, redaction_version, claimed_at, attempts, created_at)
      SELECT cl.id, cl.patient_id, cl.tenant_id, 'analyzing', COALESCE((SELECT max(generation_version) FROM call_ai_suggestions s2 WHERE s2.call_log_id = cl.id), 0) + 1,
         ${model.provider}, ${model.model}, ${PROMPT_VERSION}, ${OUTPUT_SCHEMA_VERSION}, ${REDACTION_VERSION}, now(), 0, now()
      FROM call_logs cl
      WHERE cl.id IN (${sql.join(sampledIds.map((id) => sql`${id}`), sql`, `)})
        AND NOT EXISTS (SELECT 1 FROM call_ai_suggestions s WHERE s.call_log_id = cl.id AND s.superseded_at IS NULL)
      ON CONFLICT DO NOTHING
      RETURNING id, call_log_id, patient_id
    `);
    claimed = (claimNew.rows ?? []) as unknown as ClaimedRow[];
  }

  // 3) Kalan kota → geçici hatalıları retry claim (attempts hata anında artar)
  if (claimed.length < batch) {
    const retryLimit = batch - claimed.length;
    const claimRetry = await db.execute(sql`
      UPDATE call_ai_suggestions SET generation_status = 'analyzing', claimed_at = now()
      WHERE id IN (
        SELECT id FROM call_ai_suggestions
        WHERE generation_status = 'failed' AND superseded_at IS NULL
          AND attempts < ${WORKER.maxAttempts}
          AND (last_error_code IS NULL OR last_error_code <> 'INVALID_OUTPUT')
        ORDER BY created_at ASC LIMIT ${retryLimit} FOR UPDATE SKIP LOCKED
      )
      RETURNING id, call_log_id, patient_id
    `);
    claimed = claimed.concat((claimRetry.rows ?? []) as unknown as ClaimedRow[]);
  }

  const result: ShadowRunResult = { ...base, claimed: claimed.length };
  if (claimed.length === 0) return result;

  const trows = await db.select({ id: treatments.id, name: treatments.name }).from(treatments);
  const treatmentNames = trows.map((t) => t.name);
  const treatmentByName = new Map(trows.map((t) => [t.name.toLocaleLowerCase("tr"), t.id]));

  await runPool(claimed, WORKER.concurrency, async (row) => {
    const key = await processOne(row, treatmentNames, treatmentByName, opts);
    result[key] += 1;
  });
  return result;
}

async function processOne(
  row: ClaimedRow, treatmentNames: string[], treatmentByName: Map<string, number>,
  opts: { now: Date; provider: ProviderCall },
): Promise<CounterKey> {
  const [cl] = await db
    .select({ transcript: callLogs.transcript, direction: callLogs.direction })
    .from(callLogs).where(eq(callLogs.id, row.call_log_id));

  const res = await generateCallActionSuggestion({
    callLogId: row.call_log_id, transcript: cl?.transcript ?? "", direction: cl?.direction ?? "inbound",
    treatments: treatmentNames, treatmentByName, now: opts.now, provider: opts.provider,
  });

  if (res.outcome === "skipped") {
    await db.update(callAiSuggestions).set({ generationStatus: "skipped", lastErrorCode: res.reason }).where(eq(callAiSuggestions.id, row.id));
    return "skipped";
  }
  if (res.outcome === "failed") {
    const [cur] = await db.select({ attempts: callAiSuggestions.attempts }).from(callAiSuggestions).where(eq(callAiSuggestions.id, row.id));
    const attempts = (cur?.attempts ?? 0) + 1;
    const exhausted = res.errorKind === "permanent" || attempts >= WORKER.maxAttempts;
    await db.update(callAiSuggestions).set({
      generationStatus: exhausted ? "retry_exhausted" : "failed",
      lastErrorCode: res.errorCode, attempts, latencyMs: res.latencyMs,
    }).where(eq(callAiSuggestions.id, row.id));
    return exhausted ? "retryExhausted" : "failed";
  }
  if (res.outcome === "invalid_output") {
    await db.update(callAiSuggestions).set({
      generationStatus: "invalid_output", invalidReason: res.invalidReason, lastErrorCode: "INVALID_OUTPUT",
      latencyMs: res.latencyMs, inputTokens: res.usage.inputTokens, outputTokens: res.usage.outputTokens,
      estimatedCostUsd: res.usage.estimatedCostUsd,
    }).where(eq(callAiSuggestions.id, row.id));
    return "invalid";
  }
  const c = res;
  await db.update(callAiSuggestions).set({
    generationStatus: "completed", reviewStatus: "pending", gate: c.normalized.gate,
    summary: c.raw.summary, detectedLanguage: c.raw.language, treatmentRaw: c.raw.treatment.value,
    conversationStatus: c.raw.conversationStatus.value, primaryObjection: c.raw.objections.primary,
    secondaryObjections: c.raw.objections.secondary, facts: c.raw.facts, aiCandidateAction: c.raw.candidateAction,
    confidenceOverall: c.raw.confidence.overall, confidenceAction: c.raw.confidence.action,
    evidence: c.raw.evidence, reviewFlags: c.raw.reviewFlags, rawStructuredOutput: c.raw,
    treatmentId: c.treatmentId, normalizedSuggestedAction: c.normalized, policyNotes: c.normalized.policyNotes,
    modelProvider: c.model.provider, modelName: c.model.name,
    inputTokens: c.usage.inputTokens, outputTokens: c.usage.outputTokens, estimatedCostUsd: c.usage.estimatedCostUsd, latencyMs: c.latencyMs,
    inputHash: c.fingerprint.inputHash, redactionVersion: c.fingerprint.redactionVersion, idempotencyKey: c.idempotencyKey,
  }).where(eq(callAiSuggestions.id, row.id));
  return "completed";
}

async function runPool<T>(items: T[], limit: number, fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const idx = i++; await fn(items[idx]); }
  }));
}
