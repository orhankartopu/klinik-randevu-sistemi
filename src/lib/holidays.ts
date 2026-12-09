/**
 * Türkiye resmi tatilleri ve otomatik operasyon tarih kaydırma kuralları.
 *
 * Kural (Genital Siğil kontrol operasyonu zinciri):
 *  - Baz tarihe +30 gün eklenir.
 *  - Pazar gününe denk gelirse → bir SONRAKİ güne (Pazartesi) kaydırılır.
 *  - Resmi tatile denk gelirse → bir ÖNCEKİ güne kaydırılır (o da Pazar/tatilse geri gider).
 *
 * NOT: Dini bayram (Ramazan/Kurban) tarihleri yaklaşıktır; her yıl güncellenmeli/doğrulanmalı.
 */

// Her yıl sabit milli tatiller (AA-GG)
const FIXED_MMDD = new Set([
  "01-01", // Yılbaşı
  "04-23", // Ulusal Egemenlik ve Çocuk Bayramı
  "05-01", // Emek ve Dayanışma Günü
  "05-19", // Atatürk'ü Anma, Gençlik ve Spor Bayramı
  "07-15", // Demokrasi ve Milli Birlik Günü
  "08-30", // Zafer Bayramı
  "10-29", // Cumhuriyet Bayramı
]);

// Dini bayramlar — YIL BAZLI (doğrulanmalı)
const RELIGIOUS = new Set([
  // Ramazan Bayramı 2026 (~20-22 Mart)
  "2026-03-20", "2026-03-21", "2026-03-22",
  // Kurban Bayramı 2026 (~27-30 Mayıs)
  "2026-05-27", "2026-05-28", "2026-05-29", "2026-05-30",
  // Ramazan Bayramı 2027 (~10-12 Mart)
  "2027-03-10", "2027-03-11", "2027-03-12",
  // Kurban Bayramı 2027 (~17-20 Mayıs)
  "2027-05-17", "2027-05-18", "2027-05-19", "2027-05-20",
]);

function parse(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function fmt(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}
function addDays(dt: Date, n: number): Date {
  const c = new Date(dt);
  c.setUTCDate(c.getUTCDate() + n);
  return c;
}
function isSunday(dt: Date): boolean {
  return dt.getUTCDay() === 0;
}

export function isHoliday(dateStr: string): boolean {
  const full = dateStr.slice(0, 10);
  return FIXED_MMDD.has(full.slice(5)) || RELIGIOUS.has(full);
}

/**
 * Baz tarihe `add` gün ekler ve Pazar/resmi tatil kuralına göre kaydırır.
 * Dönen değer "YYYY-MM-DD".
 */
export function nextChainDate(baseDateStr: string, add = 30): string {
  let d = addDays(parse(baseDateStr), add);
  // Pazar → sonraki gün
  if (isSunday(d)) d = addDays(d, 1);
  // Resmi tatil → önceki gün (Pazar'a denk gelirse bir gün daha geri)
  let guard = 0;
  while (isHoliday(fmt(d)) && guard++ < 30) {
    d = addDays(d, -1);
    while (isSunday(d)) d = addDays(d, -1);
  }
  return fmt(d);
}

/**
 * Hemşire kontrol/seans verme slotları (TR):
 *  - Hafta içi (Pzt–Cum): 11:30 – 16:30
 *  - Cumartesi: 10:30 – 12:30
 *  - Pazar: kapalı
 *  - Türkiye resmi tatilleri: kapalı
 * Boş dizi = o gün randevu verilemez.
 */
export function nurseFollowupSlots(dateStr: string): string[] {
  if (!dateStr) return [];
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const dow = new Date(y, m - 1, d).getDay(); // 0=Pazar .. 6=Cumartesi (TZ-bağımsız)
  if (dow === 0) return [];
  if (isHoliday(dateStr)) return [];
  if (dow === 6) return ["10:30", "11:30", "12:30"];
  return ["11:30", "12:30", "13:30", "14:30", "15:30", "16:30"];
}
