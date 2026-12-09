/**
 * Europe/Istanbul tarih yardımcıları. `now` enjekte edilebilir → deterministik test.
 * Tüm karşılaştırmalar Istanbul yerel gününe göre yapılır (UTC kayması olmaz).
 */
import { DATE_RULES } from "./config";

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: DATE_RULES.timezone,
  year: "numeric", month: "2-digit", day: "2-digit",
});

/** now → "YYYY-MM-DD" (Istanbul yerel günü). */
export function istanbulToday(now: Date): string {
  return fmt.format(now); // en-CA → YYYY-MM-DD
}

/** İki YYYY-MM-DD arasındaki gün farkı (b - a). Geçersizse NaN. */
export function dayDiff(a: string, b: string): number {
  const da = Date.parse(`${a}T00:00:00Z`);
  const db = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(da) || Number.isNaN(db)) return NaN;
  return Math.round((db - da) / 86400000);
}

export function isValidDateStr(d: unknown): d is string {
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
}

/** Verilen tarih Istanbul bugününe göre geçmişte mi? */
export function isPast(date: string, now: Date): boolean {
  return dayDiff(istanbulToday(now), date) < 0;
}

/** Bugünden maxDays'ten daha uzak mı? */
export function isTooFar(date: string, now: Date, maxDays = DATE_RULES.maxCallbackDays): boolean {
  const diff = dayDiff(istanbulToday(now), date);
  return Number.isNaN(diff) || diff > maxDays;
}
