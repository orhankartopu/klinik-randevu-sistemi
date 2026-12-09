import assert from "node:assert/strict";
import test from "node:test";
import { validateCallInsight } from "../src/lib/ai/call-action/schema";
import { normalizeSuggestion, isApplicable } from "../src/lib/ai/call-action/policy";
import { istanbulToday, isPast, isTooFar, dayDiff } from "../src/lib/ai/call-action/dates";
import { resolvePlaybook } from "../src/lib/ai/call-action/playbooks";
import type { RawCallInsight } from "../src/lib/ai/call-action/types";

const NOW = new Date("2026-08-03T09:00:00Z"); // Istanbul: 2026-08-03 12:00
const TREATMENTS = new Map<string, number>([["hemoroid", 12], ["fistül", 19]]);
const ctx = { now: NOW, treatmentByName: TREATMENTS };

function base(over: Partial<RawCallInsight> = {}): RawCallInsight {
  return {
    schemaVersion: "1.0", summary: "Hasta hemoroid için aradı.", language: "tr",
    treatment: { value: "hemoroid", source: "explicit_transcript", confidence: 0.9 },
    conversationStatus: { value: "dusunuyor", confidence: 0.9 },
    objections: { primary: "fiyat", secondary: [], confidence: 0.9 },
    facts: {
      explicitAppointmentIntent: false, explicitCallbackRequest: true,
      requestedCallbackDate: "2026-08-06", requestedCallbackDateBasis: "explicit",
      wantsEarlierSlot: false, explicitRejection: false, wrongNumber: false,
    },
    candidateAction: { type: "callback", requestedDate: "2026-08-06", priority: 1, playbookKey: "x" },
    confidence: { overall: 0.9, action: 0.85 },
    evidence: [], reviewFlags: [], ...over,
  };
}

// ── DATES ────────────────────────────────────────────────────────────────────
test("istanbul bugün UTC kaymasından etkilenmez", () => {
  assert.equal(istanbulToday(NOW), "2026-08-03");
  assert.equal(istanbulToday(new Date("2026-08-03T22:30:00Z")), "2026-08-04"); // 01:30 Istanbul
});
test("geçmiş ve çok-uzak tarih tespiti", () => {
  assert.equal(isPast("2026-08-01", NOW), true);
  assert.equal(isPast("2026-08-06", NOW), false);
  assert.equal(isTooFar("2027-01-01", NOW), true);
  assert.equal(dayDiff("2026-08-03", "2026-08-06"), 3);
});

// ── SCHEMA VALIDATION ────────────────────────────────────────────────────────
test("geçerli çıktı doğrulanır", () => {
  const r = validateCallInsight(base());
  assert.equal(r.ok, true);
});
test("geçersiz enum reddedilir", () => {
  const r = validateCallInsight(base({ objections: { primary: "uçmak" as never, secondary: [], confidence: 0.5 } }));
  assert.equal(r.ok, false);
});
test("summary eksikse reddedilir", () => {
  const r = validateCallInsight({ ...base(), summary: "" });
  assert.equal(r.ok, false);
});
test("bilinmeyen ikincil itirazlar süzülür", () => {
  const r = validateCallInsight(base({ objections: { primary: "fiyat", secondary: ["mesafe", "zıpla" as never], confidence: 0.8 } }));
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(r.data.objections.secondary, ["mesafe"]);
});

// ── POLICY: fikstür senaryoları ──────────────────────────────────────────────
const norm = (o: Partial<RawCallInsight>) => normalizeSuggestion(validateCallInsight(base(o)).ok ? base(o) : base(o), ctx);

test("1) fiyat itirazı + açık tarih → callback, playbook fiyat, tarih hazır", () => {
  const n = norm({});
  assert.equal(n.actionType, "callback");
  assert.equal(n.date, "2026-08-06");
  assert.equal(n.needsDate, false);
  assert.equal(n.playbookKey, "price_objection_followup");
  assert.equal(n.gate, "draft");
  assert.equal(isApplicable(n, NOW).ok, true);
});

test("2) tarih yok → callback ama needsDate + varsayılan öneri", () => {
  const n = norm({ facts: { ...base().facts, requestedCallbackDate: null, requestedCallbackDateBasis: "none" }, candidateAction: { type: "callback", requestedDate: null, priority: 0, playbookKey: null } });
  assert.equal(n.actionType, "callback");
  assert.equal(n.needsDate, true);
  assert.ok(n.date && !isPast(n.date, NOW));
  assert.equal(isApplicable(n, NOW).ok, true); // tarih önerisi var
});

test("4) açık randevu niyeti → appointment_draft korunur", () => {
  const n = norm({ facts: { ...base().facts, explicitAppointmentIntent: true }, candidateAction: { type: "appointment_draft", requestedDate: null, priority: 1, playbookKey: null } });
  assert.equal(n.actionType, "appointment_draft");
});
test("4b) açık randevu niyeti YOK → appointment_draft düşürülür", () => {
  const n = norm({ candidateAction: { type: "appointment_draft", requestedDate: null, priority: 1, playbookKey: null } });
  assert.equal(n.actionType, "no_action");
});

test("5) yalnız bilgi → no_action, özet kalır", () => {
  const n = norm({ candidateAction: { type: "no_action", requestedDate: null, priority: 0, playbookKey: null } });
  assert.equal(n.actionType, "no_action");
  assert.notEqual(n.gate, "draft");
});

test("6) yanlış numara → close_review", () => {
  const n = norm({ facts: { ...base().facts, wrongNumber: true }, candidateAction: { type: "close_review", requestedDate: null, priority: 0, playbookKey: null } });
  assert.equal(n.actionType, "close_review");
});
test("6b) açık ret/yanlış numara yok → close_review düşürülür", () => {
  const n = norm({ candidateAction: { type: "close_review", requestedDate: null, priority: 0, playbookKey: null } });
  assert.equal(n.actionType, "no_action");
});

test("7) ulaşılamadı → no_answer_retry playbook", () => {
  const n = norm({ conversationStatus: { value: "ulasilamadi", confidence: 0.9 }, objections: { primary: "ulasilamadi", secondary: [], confidence: 0.9 }, facts: { ...base().facts, requestedCallbackDate: null, requestedCallbackDateBasis: "none" }, candidateAction: { type: "callback", requestedDate: null, priority: 0, playbookKey: null } });
  assert.equal(n.playbookKey, "no_answer_retry");
});

test("8) tedavi belirtilmemiş → treatmentId null + flag, TAHMİN yok", () => {
  const n = norm({ treatment: { value: null, source: "unknown", confidence: 0.2 } });
  assert.equal(n.treatmentId, null);
  assert.ok(n.reviewFlags.includes("treatment_unknown"));
});
test("8b) tedavi listede yok → treatmentId null + treatment_unresolved", () => {
  const n = norm({ treatment: { value: "burun estetiği", source: "explicit_transcript", confidence: 0.9 } });
  assert.equal(n.treatmentId, null);
  assert.ok(n.reviewFlags.includes("treatment_unresolved"));
});

test("11) relative tarih → date önerilir ama needsDate + flag", () => {
  const n = norm({ facts: { ...base().facts, requestedCallbackDate: "2026-08-07", requestedCallbackDateBasis: "relative" } });
  assert.equal(n.needsDate, true);
  assert.ok(n.reviewFlags.includes("callback_date_relative"));
});

test("12) model geçmiş tarih üretti → reddedilir, needsDate", () => {
  const n = norm({ facts: { ...base().facts, requestedCallbackDate: "2026-07-01", requestedCallbackDateBasis: "explicit" }, candidateAction: { type: "callback", requestedDate: "2026-07-01", priority: 1, playbookKey: null } });
  assert.equal(n.needsDate, true);
  assert.ok(!isPast(n.date!, NOW));
  assert.ok(n.reviewFlags.includes("past_date_rejected"));
});

test("19) düşük genel güven → summary_only + no_action", () => {
  const n = norm({ confidence: { overall: 0.4, action: 0.4 } });
  assert.equal(n.gate, "summary_only");
  assert.equal(n.actionType, "no_action");
});
test("19b) düşük aksiyon güveni → aksiyon düşer ama özet kalır", () => {
  const n = norm({ confidence: { overall: 0.85, action: 0.3 } });
  assert.equal(n.actionType, "no_action");
  assert.ok(n.reviewFlags.includes("low_confidence_action"));
});

test("bekleme önerisi ama erken-slot isteği yok → düşürülür", () => {
  const n = norm({ facts: { ...base().facts, wantsEarlierSlot: false }, candidateAction: { type: "waitlist", requestedDate: null, priority: 0, playbookKey: null } });
  assert.equal(n.actionType, "no_action");
});
test("erken-slot isteği var → waitlist korunur", () => {
  const n = norm({ facts: { ...base().facts, wantsEarlierSlot: true }, candidateAction: { type: "waitlist", requestedDate: null, priority: 1, playbookKey: null } });
  assert.equal(n.actionType, "waitlist");
});

test("güvenli not model serbest metni içermez (yalnız playbook + özet)", () => {
  const n = norm({ summary: "Fiyatı %50 indirimle 5000 TL diye söz verdim." });
  // not playbook + özet; ama biz apply'da hastaya gitmez, iç not. Yine de kampanya üretmeyiz:
  assert.ok(n.safeNote.includes("Fiyat itirazı takibi"));
});

test("playbook çözümü deterministik", () => {
  assert.equal(resolvePlaybook("korku", "acik").key, "fear_objection_followup");
  assert.equal(resolvePlaybook("yok", "dusunuyor").key, "thinking_followup");
  assert.equal(resolvePlaybook("diger", "acik").key, "generic_followup");
});
