/**
 * Phase 1.30 — SIGNAL POLICY (pure domain governance).
 *
 * Bir UnifiedSignal'ın Decision Core'a GİREBİLİRLİĞİNİ merkezî, deterministik, açıklanabilir
 * kurallarla belirler. PURE TS: db/drizzle/next/http/openai/anthropic/stt/action/notification/
 * recall/waitlist/appointment-mutation IMPORT ETMEZ. Yan etki YOK (unit-test edilebilir).
 *
 * Bilimsel/güvenlik sınırları:
 *  - actionable HER ZAMAN false (bu faz Action Engine DEĞİL).
 *  - generic "48 saat" gibi kafadan freshness YOK; type-specific; semantik veri yoksa
 *    FRESHNESS_UNKNOWN → REVIEW (bilimsel olarak daha güvenli).
 *  - confidence eşiği yalnız çağıran açıkça verirse uygulanır (uydurma threshold YOK).
 *  - probability ≠ confidence; T3 confidence null → düşük-confidence reddi DEĞİL.
 *  - provenance eksik → eligible=false. Correlation uydurma YOK.
 *  - PolicyStatus BURADA kanoniktir; decision-core re-export eder (duplicate enum yok).
 */
import { validateSignal, type SignalType, type UnifiedSignal } from "./signal";

export const SIGNAL_POLICY_VERSION = "1.0.0";

export type PolicyStatus =
  | "OK"
  | "REJECTED_TENANT"
  | "REJECTED_INVALID"
  | "STALE"
  | "UNKNOWN_SIGNAL"
  | "LOW_CONFIDENCE"
  | "CONFLICT"
  | "SHADOW_EVIDENCE_ONLY"
  | "ENTITY_MISMATCH"
  | "PROVENANCE_MISSING"
  | "FRESHNESS_UNKNOWN"
  | "DUPLICATE";

/** signalType → beklenen entityType (tip/entity uyumu). */
export const ENTITY_FOR_TYPE: Record<SignalType, string> = {
  T3_NO_SHOW_RISK: "appointment",
  CALL_OBJECTION: "call",
  PATIENT_HISTORY: "patient",
};

export type SignalPolicyResult = {
  eligible: boolean;
  statuses: PolicyStatus[];
  rationale: string[];
  effectiveAt: string; // = signal.availableAt
  expiresAt: string | null;
  actionable: false; // bu faz: HER ZAMAN false
};

export type SignalPolicyContext = {
  tenantId: number;
  now: string; // ISO
  lowConfidenceThreshold?: number; // yalnız çağıran verirse uygulanır (uydurma yok)
};

/**
 * Freshness (type-specific). expiresAt geçmişse STALE. Aksi halde:
 *  - T3_NO_SHOW_RISK: geçerlilik appointment yaşam döngüsüne bağlıdır; signal appointment
 *    tarihini TAŞIMADIĞINDAN semantik veri yok → FRESHNESS_UNKNOWN (eligible, REVIEW'e yönlendirir).
 *  - CALL_OBJECTION: gözlemsel (call olayına ait); explicit expiry yoksa süresiz gözlem → OK.
 *  - PATIENT_HISTORY: as-of snapshot → OK.
 */
function assessFreshness(sig: UnifiedSignal, nowMs: number): { status: PolicyStatus; hardStale: boolean } {
  if (sig.expiresAt) {
    const exp = Date.parse(sig.expiresAt);
    if (Number.isFinite(exp) && exp < nowMs) return { status: "STALE", hardStale: true };
  }
  if (sig.signalType === "T3_NO_SHOW_RISK") return { status: "FRESHNESS_UNKNOWN", hardStale: false };
  return { status: "OK", hardStale: false };
}

/** Tek sinyal için policy değerlendirmesi. */
export function applySignalPolicy(sig: UnifiedSignal, ctx: SignalPolicyContext): SignalPolicyResult {
  const statuses = new Set<PolicyStatus>();
  const rationale: string[] = [];
  const nowMs = Date.parse(ctx.now);
  const effectiveAt = sig?.availableAt ?? new Date(0).toISOString();
  const expiresAt = sig?.expiresAt ?? null;
  let eligible = true;

  const v = validateSignal(sig);
  if (!v.ok) {
    const typeErr = v.errors.some((e) => e.includes("signalType"));
    const provErr = v.errors.some((e) => e.includes("provenance") || e.includes("correlationId") || e.includes("sourceService"));
    if (typeErr) statuses.add("UNKNOWN_SIGNAL");
    if (provErr) statuses.add("PROVENANCE_MISSING");
    if (!typeErr && !provErr) statuses.add("REJECTED_INVALID");
    rationale.push(`geçersiz sinyal: ${v.errors.join("; ")}`);
    eligible = false;
    return { eligible, statuses: [...statuses], rationale, effectiveAt, expiresAt, actionable: false };
  }

  // Tenant
  if (sig.tenantId !== ctx.tenantId) {
    statuses.add("REJECTED_TENANT");
    rationale.push("cross-tenant sinyal (fail-closed)");
    eligible = false;
  }
  // Entity/type uyumu
  if (ENTITY_FOR_TYPE[sig.signalType] !== sig.entityType) {
    statuses.add("ENTITY_MISMATCH");
    rationale.push(`entity uyumsuz: ${sig.signalType} → beklenen ${ENTITY_FOR_TYPE[sig.signalType]}, gelen ${sig.entityType}`);
    eligible = false;
  }
  // Freshness (type-specific)
  const fr = assessFreshness(sig, nowMs);
  if (fr.status !== "OK") statuses.add(fr.status);
  if (fr.hardStale) { rationale.push("expiresAt geçmiş (STALE)"); eligible = false; }
  else if (fr.status === "FRESHNESS_UNKNOWN") rationale.push("freshness semantiği yok → REVIEW (güvenli)");
  // Safety
  if (sig.safety === "SHADOW_EVIDENCE_ONLY") {
    statuses.add("SHADOW_EVIDENCE_ONLY");
    rationale.push("shadow/evidence-only: aksiyona yol açamaz");
  }
  // Confidence — YALNIZ çağıran eşik verirse (uydurma yok); null confidence reddi DEĞİL
  if (ctx.lowConfidenceThreshold != null && sig.confidence != null && sig.confidence < ctx.lowConfidenceThreshold) {
    statuses.add("LOW_CONFIDENCE");
    rationale.push(`confidence ${sig.confidence} < eşik ${ctx.lowConfidenceThreshold}`);
  }

  if (eligible && statuses.size === 0) statuses.add("OK");
  return { eligible, statuses: [...statuses], rationale, effectiveAt, expiresAt, actionable: false };
}

/** Deterministik dedup (signalId). Yeni persistence YOK. */
export function dedupeSignals(signals: UnifiedSignal[]): { unique: UnifiedSignal[]; duplicateIds: string[] } {
  const seen = new Set<string>();
  const unique: UnifiedSignal[] = [];
  const duplicateIds: string[] = [];
  for (const s of signals) {
    if (seen.has(s.signalId)) { duplicateIds.push(s.signalId); continue; }
    seen.add(s.signalId);
    unique.push(s);
  }
  return { unique, duplicateIds };
}

/**
 * Uyumluluk: çelişki YALNIZ AYNI entity (entityType+entityId) için farklı value varsa.
 * FARKLI entity'ler otomatik çelişki DEĞİL → ayrı inceleme bağlamı (combined-intelligence iddiası yok).
 */
export function assessCompatibility(signals: UnifiedSignal[]): { conflict: boolean; reason: string | null } {
  const byEntity = new Map<string, Set<string>>();
  for (const s of signals) {
    const key = `${s.entityType}:${s.entityId}`;
    const set = byEntity.get(key) ?? new Set<string>();
    set.add(`${s.signalType}=${String(s.value)}`);
    byEntity.set(key, set);
  }
  for (const [key, vals] of byEntity) {
    if (vals.size > 1) return { conflict: true, reason: `aynı entity ${key} için çelişen sinyaller` };
  }
  return { conflict: false, reason: null };
}
