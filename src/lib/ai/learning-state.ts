/**
 * Phase 1.39/1.40 — LEARNING-LOOP STATE classifier (pure domain).
 *
 * Kalıcı evidence + (1.40) error/hypothesis sayımlarından öğrenme-döngüsü durumunu deterministik
 * türetir. PURE TS: db/drizzle/next/AI/action IMPORT ETMEZ (yan etki yok, unit-test).
 *
 * KRİTİK bilimsel sınır: yalnız KALICI evidence'a bakar.
 *  - outcome-observed ml_predictions ≠ persistent evidence. IMMATURE ≠ matured.
 *  - VALID>0 ≠ evaluation-ready. evaluation-ready ≠ model validated ≠ causal.
 *  - LEARNING_READY yalnız gerçek model-learning kriterleri karşılandığında (bu faz DEĞİL) — bu
 *    sınıflandırıcı LEARNING_READY'i ASLA otomatik üretmez.
 */

export type LearningState =
  | "BOOTSTRAP"               // hiç kalıcı evidence yok
  | "EVIDENCE_ACCUMULATING"   // IMMATURE birikiyor, matured (VALID) yok
  | "EVIDENCE_MATURING"       // bir miktar VALID var ama eşik altında
  | "EVALUATION_READY"        // VALID >= MIN_MATURED ve pozitif >= MIN_POSITIVE
  | "ERROR_ANALYSIS_READY"    // (1.40) evaluation-ready + hata analizi üretildi
  | "HYPOTHESIS_READY"        // (1.40) hata analizinden hipotez önerildi
  | "CANDIDATE_VALIDATION"    // (1.40) aday model temporal-holdout validasyonunda
  ;

export type LearningStateInput = {
  immatureCount: number;
  validCount: number;      // matured VALID evidence
  positiveCount: number;   // matured NO_SHOW (T3 pozitif etiket)
  minMatured: number;      // = 100 (değiştirilmez)
  minPositive: number;     // = 20  (değiştirilmez)
  // 1.40 opsiyonel sinyaller (yoksa eski davranış korunur)
  errorsAnalyzed?: number;
  hypothesesProposed?: number;
  candidateInValidation?: boolean;
};

export function classifyLearningState(x: LearningStateInput): LearningState {
  const im = Math.max(0, x.immatureCount | 0);
  const va = Math.max(0, x.validCount | 0);
  const po = Math.max(0, x.positiveCount | 0);
  if (im === 0 && va === 0) return "BOOTSTRAP";
  if (va === 0) return "EVIDENCE_ACCUMULATING";
  if (va < x.minMatured || po < x.minPositive) return "EVIDENCE_MATURING";
  // Eşik karşılandı → evaluation-ready ve ötesi (opsiyonel sinyallerle)
  if (x.candidateInValidation) return "CANDIDATE_VALIDATION";
  if ((x.hypothesesProposed ?? 0) > 0) return "HYPOTHESIS_READY";
  if ((x.errorsAnalyzed ?? 0) > 0) return "ERROR_ANALYSIS_READY";
  return "EVALUATION_READY";
}

/** İnsan-okunur, overclaim'siz gerekçe. */
export function learningStateRationale(state: LearningState, x: LearningStateInput): string {
  switch (state) {
    case "BOOTSTRAP":
      return "hiç kalıcı evidence yok.";
    case "EVIDENCE_ACCUMULATING":
      return `IMMATURE=${x.immatureCount} birikiyor, matured VALID=0 → randevu sonuçları bekleniyor. `
        + "outcome-observed ml_predictions kalıcı evidence DEĞİLDİR.";
    case "EVIDENCE_MATURING":
      return `VALID=${x.validCount} (pozitif=${x.positiveCount}) ama eşik altında `
        + `(MIN_MATURED=${x.minMatured}, MIN_POSITIVE=${x.minPositive}) → INSUFFICIENT_EVIDENCE.`;
    case "EVALUATION_READY":
      return `VALID=${x.validCount} (pozitif=${x.positiveCount}) eşiği karşılıyor → evaluation koşulabilir `
        + "(bu, model doğrulandı/causal/ROI anlamına GELMEZ).";
    case "ERROR_ANALYSIS_READY":
      return "evaluation-ready + hata analizi üretildi (henüz hipotez/model yok).";
    case "HYPOTHESIS_READY":
      return "hata analizinden test edilebilir hipotez(ler) önerildi (PROPOSED; doğrulanmadı).";
    case "CANDIDATE_VALIDATION":
      return "aday model temporal-holdout validasyonunda (production'a yaklaşmadı; forward-evidence gerekli).";
  }
}
