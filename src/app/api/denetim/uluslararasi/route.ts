import { NextResponse } from "next/server";
import { getIntlReport } from "@/lib/data/intl-report";

export const dynamic = "force-dynamic";

/**
 * Uluslararası hasta göstergeleri (JSON). Denetim sayfası ve basılı rapor aynı
 * veriyi kullanır. Yetki URL token'ıyla: /api/denetim/uluslararasi?t=<INTL_REPORT_TOKEN>.
 * Yalnız toplu sayılar döner, kişisel veri yok.
 */
export async function GET(req: Request) {
  const token = process.env.INTL_REPORT_TOKEN;
  if (!token) return NextResponse.json({ error: "server not configured" }, { status: 500 });

  const url = new URL(req.url);
  if ((url.searchParams.get("t") ?? "") !== token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const yearParam = Number(url.searchParams.get("yil"));
  const year = Number.isInteger(yearParam) && yearParam >= 2020 && yearParam <= 2100 ? yearParam : 2026;

  const data = await getIntlReport(year);
  return NextResponse.json(data, {
    headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
  });
}
