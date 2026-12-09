/**
 * Nöbet çizelgesi — saf (DB'siz) mantık. Hem sunucu hem istemci kullanabilir.
 *
 * Slotlar ve vardiya pencereleri:
 *  - gunduz    : Pzt–Cum 09:00–18:00, Cmt 09:00–16:00
 *  - gece_pzt  : Pzt 18:00 → Sal 09:00
 *  - gece_sal  : Sal 18:00 → Çar 09:00
 *  - gece_car  : Çar 18:00 → Per 09:00
 *  - gece_per  : Per 18:00 → Cum 09:00
 *  - gece_cum  : Cum 18:00 → Cmt 09:00
 *  - cmt       : Cmt 16:00 → Paz 09:00
 *  - paz       : Paz 09:00 → Pzt 09:00
 */

export type ShiftSlot =
  | "gunduz"
  | "gece_pzt"
  | "gece_sal"
  | "gece_car"
  | "gece_per"
  | "gece_cum"
  | "cmt"
  | "paz";

export const SHIFT_SLOTS: { key: ShiftSlot; label: string; hint: string }[] = [
  { key: "gunduz", label: "Gündüz", hint: "Pzt–Cum 09:00–18:00, Cmt 09:00–16:00" },
  { key: "gece_pzt", label: "Pazartesi Gecesi", hint: "Pzt 18:00 → Sal 09:00" },
  { key: "gece_sal", label: "Salı Gecesi", hint: "Sal 18:00 → Çar 09:00" },
  { key: "gece_car", label: "Çarşamba Gecesi", hint: "Çar 18:00 → Per 09:00" },
  { key: "gece_per", label: "Perşembe Gecesi", hint: "Per 18:00 → Cum 09:00" },
  { key: "gece_cum", label: "Cuma Gecesi", hint: "Cum 18:00 → Cmt 09:00" },
  { key: "cmt", label: "Cumartesi", hint: "Cmt 16:00 → Paz 09:00" },
  { key: "paz", label: "Pazar", hint: "Paz 09:00 → Pzt 09:00" },
];

// JS getDay(): 0=Pazar,1=Pzt,...,6=Cmt. Hafta içi gece slot anahtarı:
const WEEKDAY_NIGHT: Record<number, ShiftSlot> = {
  1: "gece_pzt",
  2: "gece_sal",
  3: "gece_car",
  4: "gece_per",
  5: "gece_cum",
};

/**
 * Verilen gün (0=Paz..6=Cmt) ve dakika (00:00'dan itibaren) için o an nöbetçi olan slotu döner.
 */
export function onDutySlot(day: number, mins: number): ShiftSlot {
  const NINE = 9 * 60; // 540
  const SIX = 18 * 60; // 1080
  const FOUR = 16 * 60; // 960

  if (day === 0) {
    // Pazar
    return mins < NINE ? "cmt" : "paz"; // 00-09 Cumartesi nöbeti, 09-24 Pazar nöbeti
  }
  if (day === 6) {
    // Cumartesi
    if (mins < NINE) return "gece_cum"; // 00-09 Cuma gecesi
    if (mins < FOUR) return "gunduz"; // 09-16 gündüz
    return "cmt"; // 16-24 Cumartesi nöbeti
  }
  if (day === 1) {
    // Pazartesi
    if (mins < NINE) return "paz"; // 00-09 Pazar nöbeti (Paz 09 → Pzt 09)
    if (mins < SIX) return "gunduz"; // 09-18 gündüz
    return "gece_pzt"; // 18-24 Pazartesi gecesi
  }
  // Salı–Cuma (2..5)
  if (mins < NINE) return WEEKDAY_NIGHT[day - 1]; // 00-09 önceki günün gecesi
  if (mins < SIX) return "gunduz"; // 09-18 gündüz
  return WEEKDAY_NIGHT[day]; // 18-24 o günün gecesi
}
