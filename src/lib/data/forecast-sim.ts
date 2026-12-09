/**
 * "Ya şöyle olursa" simülatörü — SAF fonksiyon, DB'ye dokunmaz, anında (client-side)
 * çalışır. AI'nın serbestçe metin uydurduğu eski yaklaşımın yerine GERÇEK, geçmiş
 * verilerden türetilmiş oranlarla (bkz. getSimulationBase, forecast.ts) hesap yapar.
 *
 * Model mantığı:
 *  - Talep artışı (%) → "istenen" haftalık randevu sayısını büyütür.
 *  - +Temsilci / +Saat → gerçek KAPASİTEyi büyütür (temsilci başı ort. randevu,
 *    saat başı ort. randevu — geçmiş 60-90 günden ölçülmüş).
 *  - Gerçekleşen randevu = min(istenen talep, mevcut+eklenen kapasite) — darboğaz
 *    varsa (talep kapasiteyi aşarsa) bu AÇIKÇA "karşılanamayan talep" olarak raporlanır.
 *  - Operasyon = randevu × geçmiş randevu→operasyon dönüşüm oranı.
 *  - Operasyon, geçmişte fiilen ulaşılmış haftalık tavanı (maxWeeklyOperasyonCeiling)
 *    aşarsa kapasite riski işaretlenir (doktor/ameliyat kapasitesi ayrı bir kısıt).
 */

export type SimulationBase = {
  activeRepCount: number;
  avgRandevuPerRepPerWeek: number;
  randevuToOperasyonRate: number; // 0..1
  avgApptsPerExtraHour: number;
  maxWeeklyOperasyonCeiling: number;
  avgWeeklyOperasyon: number;
  currentWeeklyRandevu: number;
};

export type SimulationInput = {
  extraReps: number; // ör. +1 temsilci
  demandChangePct: number; // ör. +20 (talep %20 artarsa)
  extraHoursPerWeek: number; // ör. +7 (haftada 7 saat ek açılış)
};

export type SimulationResult = {
  currentCapacity: number;
  addedCapacityFromReps: number;
  addedCapacityFromHours: number;
  newCapacity: number;
  demandDrivenRandevu: number;
  projectedWeeklyRandevu: number;
  unmetDemand: number; // talep karşılanamayan kısım (varsa)
  isCapacityBound: boolean; // talep, kapasiteyi aştı mı
  projectedWeeklyOperasyon: number;
  operasyonCeilingUtilizationPct: number;
  isOperasyonCeilingExceeded: boolean;
};

export function simulateScenario(base: SimulationBase, input: SimulationInput): SimulationResult {
  const currentCapacity = base.activeRepCount * base.avgRandevuPerRepPerWeek;
  const addedCapacityFromReps = Math.max(0, input.extraReps) * base.avgRandevuPerRepPerWeek;
  const addedCapacityFromHours = Math.max(0, input.extraHoursPerWeek) * base.avgApptsPerExtraHour;
  const newCapacity = currentCapacity + addedCapacityFromReps + addedCapacityFromHours;

  const demandDrivenRandevu = Math.max(0, base.currentWeeklyRandevu * (1 + input.demandChangePct / 100));
  const projectedWeeklyRandevu = Math.min(demandDrivenRandevu, newCapacity);
  const unmetDemand = Math.max(0, demandDrivenRandevu - newCapacity);
  const isCapacityBound = unmetDemand > 0.5; // yuvarlama gürültüsünü ele

  const projectedWeeklyOperasyon = projectedWeeklyRandevu * base.randevuToOperasyonRate;
  const ceiling = Math.max(1, base.maxWeeklyOperasyonCeiling);
  const operasyonCeilingUtilizationPct = (projectedWeeklyOperasyon / ceiling) * 100;
  const isOperasyonCeilingExceeded = projectedWeeklyOperasyon > ceiling;

  return {
    currentCapacity: round1(currentCapacity),
    addedCapacityFromReps: round1(addedCapacityFromReps),
    addedCapacityFromHours: round1(addedCapacityFromHours),
    newCapacity: round1(newCapacity),
    demandDrivenRandevu: round1(demandDrivenRandevu),
    projectedWeeklyRandevu: round1(projectedWeeklyRandevu),
    unmetDemand: round1(unmetDemand),
    isCapacityBound,
    projectedWeeklyOperasyon: round1(projectedWeeklyOperasyon),
    operasyonCeilingUtilizationPct: round1(operasyonCeilingUtilizationPct),
    isOperasyonCeilingExceeded,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Basit en-küçük-kareler (least squares) doğrusal regresyon — y = slope*x + intercept. */
export function linearRegression(values: number[]): { slope: number; intercept: number; r2: number } {
  const n = values.length;
  if (n < 2) return { slope: 0, intercept: values[0] ?? 0, r2: 0 };
  const xs = values.map((_, i) => i);
  const xMean = xs.reduce((a, b) => a + b, 0) / n;
  const yMean = values.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - xMean) * (values[i] - yMean);
    den += (xs[i] - xMean) ** 2;
  }
  const slope = den ? num / den : 0;
  const intercept = yMean - slope * xMean;

  let ssRes = 0, ssTot = 0;
  for (let i = 0; i < n; i++) {
    const pred = slope * xs[i] + intercept;
    ssRes += (values[i] - pred) ** 2;
    ssTot += (values[i] - yMean) ** 2;
  }
  const r2 = ssTot ? Math.max(0, 1 - ssRes / ssTot) : 0;
  return { slope: Math.round(slope * 100) / 100, intercept: Math.round(intercept * 100) / 100, r2: Math.round(r2 * 100) / 100 };
}
