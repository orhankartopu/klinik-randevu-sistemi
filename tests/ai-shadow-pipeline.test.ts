/**
 * Phase 1.29/1.30 — Shadow pipeline unit tests (pure) + architectural isolation test.
 *   npx tsx --test tests/ai-shadow-pipeline.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { runShadowPipeline, type T3ShadowInput, type CallShadowInput } from "../src/lib/ai/shadow-pipeline";

const NOW = "2026-09-03T12:00:00.000Z";
const FRESH = "2026-09-03T06:00:00.000Z";
const OLD = "2026-08-28T12:00:00.000Z";

function t3(over: Partial<T3ShadowInput> = {}): T3ShadowInput {
  return { tenantId: 1, appointmentId: 100, predId: 900, probability: 0.42, riskBand: "MEDIUM", modelVersion: "t3-serve-v2", availableAt: FRESH, ...over };
}
function call(over: Partial<CallShadowInput> = {}): CallShadowInput {
  return { tenantId: 1, callLogId: 55, correlationId: "corr-xyz", primaryObjection: "price", confidence: 0.8, evidenceFields: ["primary_objection"], service: "call-intelligence", version: "1.0.0", timestamp: FRESH, ...over };
}

test("T3 girdi → shadow signal + REVIEW (SHADOW + FRESHNESS_UNKNOWN)", () => {
  const r = runShadowPipeline({ tenantId: 1, t3: [t3()], calls: [], now: NOW });
  assert.equal(r.metrics.t3_shadow_signals, 1);
  assert.equal(r.metrics.signals_valid, 1);
  assert.equal(r.metrics.signals_policy_eligible, 1);
  assert.equal(r.signals[0].safety, "SHADOW_EVIDENCE_ONLY");
  assert.equal(r.signals[0].correlationId, "t3:pred:900");
  assert.equal(r.decisions[0].decisionType, "REVIEW_REQUIRED");
  assert.ok(r.decisions[0].policyStatus.includes("SHADOW_EVIDENCE_ONLY"));
  assert.ok(r.decisions[0].policyStatus.includes("FRESHNESS_UNKNOWN"));
});

test("Call girdi → call_objection signal + REVIEW; provenance/PII-safe", () => {
  const r = runShadowPipeline({ tenantId: 1, t3: [], calls: [call()], now: NOW });
  assert.equal(r.metrics.call_objection_signals, 1);
  assert.equal(r.metrics.signals_policy_eligible, 1);
  assert.equal(r.signals[0].value, "price");
  assert.equal(r.signals[0].correlationId, "corr-xyz");
  for (const e of r.signals[0].evidence) assert.deepEqual(Object.keys(e).sort(), ["field", "ref"]);
  assert.equal(r.decisions[0].decisionType, "REVIEW_REQUIRED");
});

test("cross-tenant sinyal dışlanır (fail-closed)", () => {
  const r = runShadowPipeline({ tenantId: 1, t3: [t3({ tenantId: 2 })], calls: [call({ tenantId: 2 })], now: NOW });
  assert.equal(r.metrics.signals_cross_tenant, 2);
  assert.equal(r.metrics.signals_valid, 0);
  assert.equal(r.signals.length, 0);
  assert.equal(r.decisions.length, 0);
});

test("correlation yok → call sinyali signals_invalid (fabrication yok)", () => {
  const r = runShadowPipeline({ tenantId: 1, t3: [], calls: [call({ correlationId: null })], now: NOW });
  assert.equal(r.metrics.signals_invalid, 1);
  assert.equal(r.metrics.signals_valid, 0);
});

test("T3 eski availableAt → FRESHNESS_UNKNOWN → REVIEW (generic 48h YOK, STALE değil)", () => {
  const r = runShadowPipeline({ tenantId: 1, t3: [t3({ availableAt: OLD })], calls: [], now: NOW });
  assert.equal(r.metrics.signals_stale, 0);            // adapter expiresAt üretmez → asla STALE
  assert.equal(r.metrics.decisions_no_action, 0);
  assert.equal(r.metrics.decisions_review_required, 1); // freshness-unknown yine REVIEW
  assert.ok(r.decisions[0].policyStatus.includes("FRESHNESS_UNKNOWN"));
});

test("aynı girdi → aynı metrikler + aynı decisionId (idempotent)", () => {
  const a = runShadowPipeline({ tenantId: 1, t3: [t3()], calls: [call()], now: NOW });
  const b = runShadowPipeline({ tenantId: 1, t3: [t3()], calls: [call()], now: NOW });
  assert.deepEqual(a.metrics, b.metrics);
  assert.deepEqual(a.decisions.map((d) => d.decisionId), b.decisions.map((d) => d.decisionId));
});

test("mükerrer sinyal → signals_duplicate + tek karar", () => {
  const r = runShadowPipeline({ tenantId: 1, t3: [t3(), t3()], calls: [], now: NOW }); // aynı predId → aynı signalId
  assert.equal(r.metrics.signals_valid, 2);      // ikisi de valid görülür
  assert.equal(r.metrics.signals_duplicate, 1);  // dedupe → 1 mükerrer
  assert.equal(r.decisions.length, 1);           // tek benzersiz sinyal değerlendirilir
});

test("metrikler tutarlı: seen = valid + invalid + cross_tenant + adapter_errors; eligible=valid(temiz)", () => {
  const r = runShadowPipeline({ tenantId: 1, t3: [t3(), t3({ tenantId: 2, predId: 901 })], calls: [call(), call({ correlationId: null, callLogId: 56 })], now: NOW });
  const m = r.metrics;
  assert.equal(m.signals_seen, m.signals_valid + m.signals_invalid + m.signals_cross_tenant + m.adapter_errors);
  assert.equal(m.signals_valid, 2);
  assert.equal(m.signals_policy_eligible, 2); // temiz adapter çıktısı policy'den geçer
  assert.equal(m.signals_policy_rejected, 0);
});

test("ARKİTEKTÜR: pure AI çekirdeği action/mutation/notification/AI-call import etmez", () => {
  const forbidden = ["applySuggestion", "createRecall", "recall", "waitlist", "sendNotification",
    "sendWhatsApp", "sendSms", "updateAppointment", "actions/", "/notify", "twilio", "netgsm",
    "drizzle", "next/", "openai", "anthropic", "transcribe"];
  for (const f of ["src/lib/ai/signal.ts", "src/lib/ai/signal-policy.ts", "src/lib/ai/decision-core.ts", "src/lib/ai/shadow-pipeline.ts"]) {
    const src = readFileSync(f, "utf8");
    const importLines = src.split("\n").filter((l) => /^\s*import\b/.test(l));
    for (const bad of forbidden) {
      assert.ok(!importLines.some((l) => l.includes(bad)), `${f} yasak import: ${bad}`);
    }
    for (const ai of ["OpenAI", "Anthropic"]) assert.ok(!src.includes(ai), `${f} AI çağrısı: ${ai}`);
  }
});
