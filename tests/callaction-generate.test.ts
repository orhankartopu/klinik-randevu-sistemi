import assert from "node:assert/strict";
import test from "node:test";
import { generateCallActionSuggestion } from "../src/lib/ai/call-action/generate";
import { fingerprintKey, idempotencyKey, sha256 } from "../src/lib/ai/call-action/fingerprint";
import { ProviderError } from "../src/lib/ai/call-action/errors";
import type { ProviderCall } from "../src/lib/ai/call-action/anthropic";

const NOW = new Date("2026-08-03T09:00:00Z");
const TREATMENTS = new Map<string, number>([["hemoroid", 12]]);
const LONG = "Merhaba ben hasta, hemoroid için aradım. ".repeat(6); // >100 char

function validToolOutput() {
  return {
    summary: "Hasta hemoroid için aradı, fiyat sordu.", language: "tr",
    treatment: { value: "hemoroid", source: "explicit_transcript", confidence: 0.9 },
    conversationStatus: { value: "dusunuyor", confidence: 0.9 },
    objections: { primary: "fiyat", secondary: [], confidence: 0.9 },
    facts: { explicitAppointmentIntent: false, explicitCallbackRequest: true, requestedCallbackDate: "2026-08-06", requestedCallbackDateBasis: "explicit", wantsEarlierSlot: false, explicitRejection: false, wrongNumber: false },
    candidateAction: { type: "callback", requestedDate: "2026-08-06", priority: 1, playbookKey: null },
    confidence: { overall: 0.9, action: 0.85 }, evidence: [], reviewFlags: [],
  };
}

const mockProvider = (out: unknown, capture?: (msg: string) => void): ProviderCall =>
  async (args) => { capture?.(args.userMessage); return { toolInput: out, inputTokens: 800, outputTokens: 200 }; };

test("geçerli çıktı → completed + normalized aksiyon", async () => {
  const r = await generateCallActionSuggestion({ callLogId: 1, transcript: LONG, direction: "outbound", treatments: ["hemoroid"], treatmentByName: TREATMENTS, now: NOW, provider: mockProvider(validToolOutput()) });
  assert.equal(r.outcome, "completed");
  if (r.outcome === "completed") {
    assert.equal(r.normalized.actionType, "callback");
    assert.equal(r.treatmentId, 12);
    assert.ok(r.usage.estimatedCostUsd > 0);
    assert.equal(r.model.name.length > 0, true);
  }
});

test("geçersiz çıktı → invalid_output", async () => {
  const bad = { ...validToolOutput(), objections: { primary: "UYDURMA", secondary: [], confidence: 0.5 } };
  const r = await generateCallActionSuggestion({ callLogId: 1, transcript: LONG, direction: "inbound", treatments: ["hemoroid"], treatmentByName: TREATMENTS, now: NOW, provider: mockProvider(bad) });
  assert.equal(r.outcome, "invalid_output");
});

test("geçici hata → failed/transient", async () => {
  const p: ProviderCall = async () => { throw new ProviderError("transient", "HTTP_503"); };
  const r = await generateCallActionSuggestion({ callLogId: 1, transcript: LONG, direction: "inbound", treatments: [], treatmentByName: TREATMENTS, now: NOW, provider: p });
  assert.equal(r.outcome, "failed");
  if (r.outcome === "failed") assert.equal(r.errorKind, "transient");
});

test("kalıcı hata → failed/permanent", async () => {
  const p: ProviderCall = async () => { throw new ProviderError("permanent", "NO_TOOL_USE"); };
  const r = await generateCallActionSuggestion({ callLogId: 1, transcript: LONG, direction: "inbound", treatments: [], treatmentByName: TREATMENTS, now: NOW, provider: p });
  assert.equal(r.outcome, "failed");
  if (r.outcome === "failed") assert.equal(r.errorKind, "permanent");
});

test("çok kısa transkript → skipped, provider ÇAĞRILMAZ", async () => {
  let called = false;
  const p: ProviderCall = async () => { called = true; return { toolInput: validToolOutput(), inputTokens: 0, outputTokens: 0 }; };
  const r = await generateCallActionSuggestion({ callLogId: 1, transcript: "kısa", direction: "inbound", treatments: [], treatmentByName: TREATMENTS, now: NOW, provider: p });
  assert.equal(r.outcome, "skipped");
  assert.equal(called, false);
});

test("PII maskeleme provider ÇAĞRISINDAN ÖNCE — ham telefon modele gitmez", async () => {
  let sent = "";
  const transcript = "Numaram 0532 123 45 67 hemoroid tedavisi için aradım lütfen bilgi verin ".repeat(3);
  await generateCallActionSuggestion({ callLogId: 1, transcript, direction: "inbound", treatments: ["hemoroid"], treatmentByName: TREATMENTS, now: NOW, provider: mockProvider(validToolOutput(), (m) => (sent = m)) });
  assert.ok(sent.includes("[TELEFON]"));
  assert.ok(!sent.includes("0532 123 45 67"));
});

test("fingerprint deterministik + ham transkript sızmaz", async () => {
  const t = "hemoroid için aradım detaylı bilgi istiyorum fiyat ne kadar acaba lütfen ".repeat(3);
  const r1 = await generateCallActionSuggestion({ callLogId: 7, transcript: t, direction: "inbound", treatments: [], treatmentByName: TREATMENTS, now: NOW, provider: mockProvider(validToolOutput()) });
  const r2 = await generateCallActionSuggestion({ callLogId: 7, transcript: t, direction: "inbound", treatments: [], treatmentByName: TREATMENTS, now: NOW, provider: mockProvider(validToolOutput()) });
  if (r1.outcome === "completed" && r2.outcome === "completed") {
    assert.equal(r1.idempotencyKey, r2.idempotencyKey);
    assert.equal(r1.fingerprint.inputHash, r2.fingerprint.inputHash);
    // inputHash 64-hex, transkripti içermez
    assert.match(r1.fingerprint.inputHash, /^[0-9a-f]{64}$/);
    assert.ok(!fingerprintKey(r1.fingerprint).includes("hemoroid"));
  } else assert.fail("completed bekleniyordu");
});

test("idempotencyKey farklı callLog için farklı", () => {
  const fp = (id: number) => ({ callLogId: id, promptVersion: "p", schemaVersion: "s", modelName: "m", redactionVersion: "r", inputHash: sha256("x") });
  assert.notEqual(idempotencyKey(fp(1)), idempotencyKey(fp(2)));
});
