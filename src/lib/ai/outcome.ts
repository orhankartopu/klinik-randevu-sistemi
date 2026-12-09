/**
 * Phase 1.31 — OUTCOME model (pure domain resolvers).
 *
 * "AI bir şey söyledi; sonra GERÇEKTE ne oldu?" — deterministik, point-in-time, tenant-safe,
 * leakage-safe. PURE TS: db/drizzle/next/AI/action IMPORT ETMEZ (SQL çağıranın işi; resolver
 * yalnız çekilmiş event verisini normalize eder). Mevcut gerçek semantik REUSE edilir:
 *   attendance: geldi=ATTENDED, gelmedi=NO_SHOW, iptal/ulasilamadi=UNKNOWN, bekliyor=IMMATURE
 *   booking/operation: conversion_training_base ile aynı (a.date > call.date; operasyon+geldi)
 *
 * KURALLAR:
 *  - UNKNOWN ≠ NEGATIVE (iptal/ulaşılamadı asla no-show sayılmaz).
 *  - IMMATURE ≠ NEGATIVE (bekleyen/gelecek randevu sonuç değildir).
 *  - Yalnız predictionAt SONRASI gerçekleşen olay OUTCOME'dur; öncesi CONTEXT'tir (feature değil).
 *  - Gelecek olay outcome olabilir ama prediction-time feature ASLA olamaz (leakage firewall).
 *  - Belirsiz outcomeAt → uydurma timestamp YOK (null).
 */

export type OutcomeType = "APPOINTMENT_ATTENDANCE" | "OPERATION" | "BOOKING" | "REVENUE";
export type OutcomeStatus = "POSITIVE" | "NEGATIVE" | "UNKNOWN" | "IMMATURE";

/** Ham gerçek olay etiketi (valence'tan bağımsız; evaluation bunu kullanır). */
export type OutcomeFact = "ATTENDED" | "NO_SHOW" | "OPERATED" | "BOOKED" | "REVENUE" | "NONE" | null;

export type OutcomeResult = {
  outcomeType: OutcomeType;
  status: OutcomeStatus;
  fact: OutcomeFact;
  outcomeAt: string | null; // ISO veya YYYY-MM-DD; belirsizse null (uydurma yok)
  value: number | null; // yalnız descriptive (revenue); feature DEĞİL
  sourceEntityType: string | null;
  sourceEntityId: number | null;
  limitations: string[];
};

const dateOf = (iso: string): string => (iso ?? "").slice(0, 10);

/**
 * Attendance — T3'ün tahmin ettiği randevunun KENDİ gerçekleşmiş durumu.
 * geldi→POSITIVE/ATTENDED, gelmedi→NEGATIVE/NO_SHOW, iptal/ulasilamadi→UNKNOWN, bekliyor→IMMATURE.
 */
export function resolveAttendanceOutcome(input: {
  appointment: { id: number; status: string; date: string } | null;
}): OutcomeResult {
  const a = input.appointment;
  const base = { outcomeType: "APPOINTMENT_ATTENDANCE" as const, value: null, sourceEntityType: a ? "appointment" : null, sourceEntityId: a?.id ?? null };
  if (!a) return { ...base, status: "UNKNOWN", fact: "NONE", outcomeAt: null, limitations: ["no_appointment"] };
  switch (a.status) {
    case "geldi": return { ...base, status: "POSITIVE", fact: "ATTENDED", outcomeAt: a.date, limitations: [] };
    case "gelmedi": return { ...base, status: "NEGATIVE", fact: "NO_SHOW", outcomeAt: a.date, limitations: [] };
    case "iptal": return { ...base, status: "UNKNOWN", fact: null, outcomeAt: null, limitations: ["cancelled_not_noshow"] };
    case "ulasilamadi": return { ...base, status: "UNKNOWN", fact: null, outcomeAt: null, limitations: ["unreachable_not_noshow"] };
    case "bekliyor": return { ...base, status: "IMMATURE", fact: null, outcomeAt: null, limitations: ["pending"] };
    default: return { ...base, status: "UNKNOWN", fact: null, outcomeAt: null, limitations: [`unknown_status:${a.status}`] };
  }
}

/**
 * Booking — çağrı SONRASI (a.date > callDate) randevu oluşması. conversion_training_base ile aynı.
 * predictionAt öncesi randevu CONTEXT'tir → outcome değil (UNKNOWN).
 */
export function resolveBookingOutcome(input: {
  predictionAt: string; // call started_at (ISO)
  firstAppointmentAfter: { id: number; date: string } | null;
}): OutcomeResult {
  const callDate = dateOf(input.predictionAt);
  const f = input.firstAppointmentAfter;
  if (f && f.date > callDate) {
    return { outcomeType: "BOOKING", status: "POSITIVE", fact: "BOOKED", outcomeAt: f.date, value: null,
      sourceEntityType: "appointment", sourceEntityId: f.id, limitations: [] };
  }
  return { outcomeType: "BOOKING", status: "UNKNOWN", fact: "NONE", outcomeAt: null, value: null,
    sourceEntityType: null, sourceEntityId: null, limitations: ["no_booking_after_prediction"] };
}

/**
 * Operation — predictionAt SONRASI type='operasyon' status='geldi'. Yokluk NEGATIVE DEĞİL (UNKNOWN;
 * gelecekte olabilir, keyfi gözlem penceresi YOK). Öncesi CONTEXT (UNKNOWN + limitation).
 */
export function resolveOperationOutcome(input: {
  predictionAt: string;
  operationAfter: { id: number; date: string } | null; // type=operasyon & status=geldi & date>predictionDate (SQL'de süzülür)
}): OutcomeResult {
  const opDate = dateOf(input.predictionAt);
  const o = input.operationAfter;
  if (o && o.date > opDate) {
    return { outcomeType: "OPERATION", status: "POSITIVE", fact: "OPERATED", outcomeAt: o.date, value: null,
      sourceEntityType: "appointment", sourceEntityId: o.id, limitations: ["association_not_causal"] };
  }
  return { outcomeType: "OPERATION", status: "UNKNOWN", fact: "NONE", outcomeAt: null, value: null,
    sourceEntityType: null, sourceEntityId: null, limitations: ["no_operation_observed", "absence_not_negative"] };
}

/**
 * Revenue — YALNIZ descriptive. Feature/decision-input/causal/ROI DEĞİL. Medisis lifetime revenue
 * prediction-time feature OLAMAZ; yalnız post-outcome betimleyici değer.
 */
export function resolveRevenueOutcome(input: { value: number | null; sourceEntityType?: string; sourceEntityId?: number }): OutcomeResult {
  const v = input.value;
  const lim = ["descriptive_only", "not_feature", "not_causal", "not_roi"];
  if (v != null && Number.isFinite(v) && v > 0) {
    return { outcomeType: "REVENUE", status: "POSITIVE", fact: "REVENUE", outcomeAt: null, value: v,
      sourceEntityType: input.sourceEntityType ?? null, sourceEntityId: input.sourceEntityId ?? null, limitations: lim };
  }
  return { outcomeType: "REVENUE", status: "UNKNOWN", fact: "NONE", outcomeAt: null, value: null,
    sourceEntityType: null, sourceEntityId: null, limitations: lim };
}

/** Olgunlaşma yardımcıları. */
export function isMatured(o: OutcomeResult): boolean {
  return o.status === "POSITIVE" || o.status === "NEGATIVE";
}
export function isImmature(o: OutcomeResult): boolean {
  return o.status === "IMMATURE";
}
