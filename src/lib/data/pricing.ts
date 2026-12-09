import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { appState } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export type ExamFee = { category: string; currency: string; amount: number; effectiveFrom: string };
export const PRICE_SCRIPT_KEY = "fiyat_script_muayene";
export const DEFAULT_SCRIPT =
  "Muayene ücretimiz {FEE}. İşlem/operasyon ücreti muayeneden sonra, duruma göre doktorumuz tarafından belirlenir; muayene olmadan net rakam veremiyoruz.";

const CUR: Record<string, string> = { TRY: "TL", USD: "USD", EUR: "EUR" };

export function fmtTR(n: number): string {
  return n.toLocaleString("tr-TR");
}
export function feeLabel(f: ExamFee): string {
  return f.currency === "TRY" ? `${fmtTR(f.amount)} TL` : `${fmtTR(f.amount)} ${CUR[f.currency] ?? f.currency}`;
}

/** Her (kategori,para birimi) için bugüne göre GÜNCEL muayene ücreti. */
export async function getCurrentExamFees(): Promise<ExamFee[]> {
  const rows = (await db.execute(sql`
    select distinct on (category, currency) category, currency, amount_tl, effective_from
    from exam_fee
    where effective_from <= (now() at time zone 'Europe/Istanbul')::date
    order by category, currency, effective_from desc, id desc
  `) as unknown as { rows: Record<string, unknown>[] }).rows;
  return rows.map((r) => ({
    category: String(r.category),
    currency: String(r.currency),
    amount: Number(r.amount_tl) || 0,
    effectiveFrom: String(r.effective_from),
  }));
}

export async function getExamFeeHistory(): Promise<(ExamFee & { note: string | null; createdAt: string })[]> {
  const rows = (await db.execute(sql`
    select category, currency, amount_tl, effective_from, note, created_at
    from exam_fee order by created_at desc limit 100
  `) as unknown as { rows: Record<string, unknown>[] }).rows;
  return rows.map((r) => ({
    category: String(r.category), currency: String(r.currency), amount: Number(r.amount_tl) || 0,
    effectiveFrom: String(r.effective_from), note: (r.note as string) ?? null, createdAt: String(r.created_at),
  }));
}

export async function getPriceScript(): Promise<string> {
  const [row] = await db.select().from(appState).where(eq(appState.key, PRICE_SCRIPT_KEY));
  return (row?.value as string) || DEFAULT_SCRIPT;
}

/** Hasta tipine göre muayene ücreti metni (yabancı → USD veya EUR). */
export function examFeeTextFor(patientType: string | null, fees: ExamFee[]): string {
  if (patientType === "yabanci") {
    const parts = fees.filter((f) => f.category === "yabanci").sort((a, b) => a.currency.localeCompare(b.currency)).map(feeLabel);
    return parts.length ? parts.join(" veya ") : "—";
  }
  const tl = fees.find((f) => f.category === "yerli" && f.currency === "TRY");
  return tl ? feeLabel(tl) : "—";
}

/** Temsilciye gösterilecek tam script (fiyat yerleştirilmiş). */
export function renderScript(script: string, feeText: string): string {
  return script.replace(/\{FEE\}/g, feeText);
}
