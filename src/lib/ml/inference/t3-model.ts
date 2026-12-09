/**
 * PRD-1 Faz G/H — T3 (no-show) SAF TS inference (DB'siz, deterministik).
 * Python HGB+sigmoid artifact'ini (train_serve.py) birebir replike eder:
 *   transform (median-impute + standardize + one-hot) → tree ensemble → expit →
 *   Platt/sigmoid kalibrasyon → kalibre olasılık + risk band.
 * Ham model çıktısı DEĞİL, KALİBRE olasılık döndürülür. Nedensellik iddiası yok.
 */

export interface T3Artifact {
  model_version: string;
  prediction_type: "T3";
  entity_type: "appointment";
  feature_set_version: string;
  dataset_version: string;
  numeric: string[];
  categorical: string[];
  categories: Record<string, (number | string)[]>;
  medians: Record<string, number>;
  means: Record<string, number>;
  stds: Record<string, number>;
  feature_order: (string | number)[][]; // ["num",col] | ["cat",col,val]
  baseline: number;
  trees: number[][][]; // tree -> node -> [feature_idx,num_threshold,missing_left,left,right,is_leaf,value]
  calibration: { method: string; w: number; b: number };
  risk_bands: { high_ge: number; medium_ge: number };
}

export type RiskBand = "LOW" | "MEDIUM" | "HIGH";
export interface T3Prediction {
  probability: number; // kalibre
  riskBand: RiskBand;
  modelVersion: string;
  featureSetVersion: string;
  explanation: { factor: string; value: number | null; note: string }[];
}

const expit = (z: number) => 1 / (1 + Math.exp(-z));

/** Feature vektörünü artifact'in feature_order'ına göre transform eder (TZ/dil bağımsız). */
export function transformFeatures(art: T3Artifact, f: Record<string, number | null | undefined>): number[] {
  const vec: number[] = [];
  for (const o of art.feature_order) {
    if (o[0] === "num") {
      const col = o[1] as string;
      let x = f[col];
      if (x == null || Number.isNaN(x)) x = art.medians[col]; // median-impute
      vec.push((Number(x) - art.means[col]) / (art.stds[col] || 1));
    } else {
      const col = o[1] as string;
      const val = o[2];
      vec.push(f[col] != null && f[col] === val ? 1 : 0); // one-hot (unknown → 0)
    }
  }
  return vec;
}

/** Tek ağaç: kökten yaprağa. sklearn HGB: x<=threshold → left; NaN → missing_go_to_left. */
function walkTree(nodes: number[][], x: number[]): number {
  let n = 0;
  // [0]=feature_idx [1]=threshold [2]=missing_left [3]=left [4]=right [5]=is_leaf [6]=value
  while (nodes[n][5] === 0) {
    const xv = x[nodes[n][0]];
    const goLeft = Number.isNaN(xv) ? nodes[n][2] === 1 : xv <= nodes[n][1];
    n = goLeft ? nodes[n][3] : nodes[n][4];
  }
  return nodes[n][6];
}

/** Ham margin → ham proba (kalibrasyon ÖNCESİ). */
export function rawProba(art: T3Artifact, x: number[]): number {
  let m = art.baseline;
  for (const tree of art.trees) m += walkTree(tree, x);
  return expit(m);
}

function riskBand(p: number, rb: T3Artifact["risk_bands"]): RiskBand {
  if (p >= rb.high_ge) return "HIGH";
  if (p >= rb.medium_ge) return "MEDIUM";
  return "LOW";
}

/** Deterministik, operasyonel (hasta-facing DEĞİL, nedensellik iddiası YOK) açıklama. */
function explain(f: Record<string, number | null | undefined>): T3Prediction["explanation"] {
  const out: T3Prediction["explanation"] = [];
  const push = (factor: string, value: number | null, note: string) => out.push({ factor, value, note });
  const lt = f.leadTimeDays;
  if (lt != null && lt <= 1) push("leadTimeDays", lt, "çok kısa/aynı-gün randevu — model yüksek risk sinyali olarak değerlendiriyor");
  if (f.sameDayFlag === 1) push("sameDayFlag", 1, "aynı gün alınan randevu");
  if (f.priorNoshowCount != null && f.priorNoshowCount > 0) push("priorNoshowCount", f.priorNoshowCount, "geçmişte no-show davranışı");
  if (f.patientNoshowRate != null && f.patientNoshowRate >= 0.1) push("patientNoshowRate", f.patientNoshowRate, "geçmiş no-show oranı yüksek");
  if (f.priorUnreachedCount != null && f.priorUnreachedCount > 0) push("priorUnreachedCount", f.priorUnreachedCount, "geçmişte ulaşılamama");
  if (out.length === 0) push("genel", null, "belirgin risk faktörü yok — düşük risk sinyali");
  return out.slice(0, 4);
}

/** Ana inference: feature vektörü → kalibre olasılık + risk band + açıklama. */
export function predictT3(art: T3Artifact, f: Record<string, number | null | undefined>): T3Prediction {
  const x = transformFeatures(art, f);
  const praw = rawProba(art, x);
  const p = expit(art.calibration.w * praw + art.calibration.b); // Platt/sigmoid kalibrasyon
  return {
    probability: p,
    riskBand: riskBand(p, art.risk_bands),
    modelVersion: art.model_version,
    featureSetVersion: art.feature_set_version,
    explanation: explain(f),
  };
}
