/**
 * Phase 1.31 — EVALUATION contract (pure gating + counts).
 *
 * "Ne kadar doğruydu?" — ama YALNIZ yeterli matured kanıt varken. PURE TS (yan etki yok).
 * INSUFFICIENT_EVIDENCE iken metrics=null (sahte "0.00" YOK; "yetersiz veri" ≠ "başarısız").
 *
 * Duplikasyon önleme: ağır metrikler (AUC/PR/Brier/lift/kalibrasyon/confusion/segment) ZATEN
 * scripts/ml/t3_evaluation.py + forward_evidence_monitor.py'de üretilir. Bu TS katmanı yalnız
 * sayım + eşik + durum üretir; metrik motorunu tekrar yazmaz (limitations'ta referans verir).
 * Eşikler forward evidence monitörü ile AYNI: MIN_MATURED=100, MIN_POSITIVE=20.
 */
import type { EvidenceRecord } from "./evidence";

export const EVALUATION_VERSION = "1.0.0";
export const MIN_MATURED = 100;
export const MIN_POSITIVE = 20;

export type EvaluationStatus = "INSUFFICIENT_EVIDENCE" | "EVALUATION_READY";

export type EvaluationResult = {
  evaluationId: string;
  tenantId: number;
  protocolVersion: string;
  sampleCount: number;
  maturedCount: number;
  positiveCount: number;
  status: EvaluationStatus;
  metrics: null | Record<string, number | null>; // yetersizken null
  limitations: string[];
};

/**
 * T3 kanıt değerlendirmesi. matured = attendance fact ∈ {ATTENDED, NO_SHOW}; positive(T3) = NO_SHOW
 * (ml_predictions.eventual_outcome=1 ile aynı). Eşikler sağlanmadan status=INSUFFICIENT, metrics=null.
 * "model validated" DEMEZ.
 */
export function evaluateT3Evidence(input: {
  tenantId: number;
  records: EvidenceRecord[];
  protocolVersion: string;
}): EvaluationResult {
  // Tenant izolasyonu: yalnız bu tenant'ın kayıtları (cross-tenant kanıt asla karışmaz).
  const scoped = input.records.filter((r) => r.tenantId === input.tenantId);
  const attendance = scoped.filter((r) => r.outcomeType === "APPOINTMENT_ATTENDANCE");
  const matured = attendance.filter((r) => r.outcomeFact === "ATTENDED" || r.outcomeFact === "NO_SHOW");
  const positive = matured.filter((r) => r.outcomeFact === "NO_SHOW");
  const maturedCount = matured.length;
  const positiveCount = positive.length;
  const status: EvaluationStatus =
    maturedCount >= MIN_MATURED && positiveCount >= MIN_POSITIVE ? "EVALUATION_READY" : "INSUFFICIENT_EVIDENCE";

  const limitations: string[] = [
    "metrics_engine:scripts/ml/t3_evaluation.py",
    "positive=NO_SHOW (T3 label)",
  ];
  if (status === "INSUFFICIENT_EVIDENCE") {
    limitations.push(`insufficient: matured=${maturedCount}/${MIN_MATURED}, positive=${positiveCount}/${MIN_POSITIVE}`);
    limitations.push("metrics_unavailable_not_zero"); // 0 ≠ hesaplanamadı
  }

  return {
    evaluationId: `eval:t3:${input.tenantId}:${input.protocolVersion}`,
    tenantId: input.tenantId,
    protocolVersion: input.protocolVersion,
    sampleCount: scoped.length,
    maturedCount,
    positiveCount,
    status,
    metrics: null, // TS katmanı sahte metrik üretmez; motor Python'da (yukarıdaki referans)
    limitations,
  };
}
