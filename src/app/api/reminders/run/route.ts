import { NextResponse } from "next/server";
import { getDailyAppointments } from "@/lib/data/appointments";
import { getPerformanceSuggestions } from "@/lib/data/suggestions";
import { getFunnelData } from "@/lib/data/reports";
import {
  sendTelegram,
  getTelegramChats,
  isTelegramConfigured,
  esc,
} from "@/lib/notify";
import { APPOINTMENT_TYPE_LABELS, APPOINTMENT_STATUS_LABELS } from "@/lib/constants";
import type { SessionUser } from "@/lib/auth";
import { DEFAULT_TENANT_ID, type AppointmentType, type AppointmentStatus } from "@/lib/db/schema";

// Cron için sentetik yönetici oturumu (tüm merkezler kapsamı)
const CRON_ADMIN: SessionUser = {
  id: 0, name: "Sistem", email: "", role: "admin", tenantId: DEFAULT_TENANT_ID, centerId: null, doctorId: null,
};

function monthRange(): { from: string; to: string } {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const from = `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-01`;
  const to = `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())}`;
  return { from, to };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LINES = 60;

function formatDateTr(date: string): string {
  const [y, m, d] = date.split("-");
  return d && m && y ? `${d}.${m}.${y}` : date;
}

type Row = {
  time: string;
  fullName: string;
  doctorName: string | null;
  treatmentName: string | null;
  type: AppointmentType;
  status: AppointmentStatus;
};

/** Günün randevularından doktora göre gruplu Telegram (HTML) mesajı üretir. */
function buildDigest(date: string, rows: Row[]): string {
  const header = `<b>📅 ${formatDateTr(date)} Randevuları</b> (Toplam: ${rows.length})`;
  if (rows.length === 0) {
    return `${header}\n\nBu tarihte randevu yok.`;
  }

  // Doktora göre grupla (sıra zaten doktor+saat)
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = r.doctorName ?? "Doktor atanmamış";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }

  const parts: string[] = [header];
  let lineCount = 0;
  let truncated = 0;

  for (const [doctor, items] of groups) {
    parts.push(`\n<b>${esc(doctor)}</b> — ${items.length}`);
    for (const r of items) {
      if (lineCount >= MAX_LINES) {
        truncated++;
        continue;
      }
      const t = APPOINTMENT_TYPE_LABELS[r.type];
      const treat = r.treatmentName ? ` · ${esc(r.treatmentName)}` : "";
      const st = r.status !== "bekliyor" ? ` [${APPOINTMENT_STATUS_LABELS[r.status]}]` : "";
      parts.push(`• ${r.time} ${esc(r.fullName)}${treat} · ${t}${st}`);
      lineCount++;
    }
  }

  if (truncated > 0) parts.push(`\n…ve ${truncated} randevu daha.`);
  return parts.join("\n");
}

/**
 * Günlük randevu özeti — Telegram ekip grubuna. Sunucu cron'undan çağrılır:
 *   POST /api/reminders/run                 → yarının özeti
 *   POST /api/reminders/run?date=YYYY-MM-DD
 *   POST /api/reminders/run?dryRun=1        → göndermeden mesaj metnini döndürür
 *   POST /api/reminders/run?test=1          → gruba kısa test mesajı gönderir
 *   POST /api/reminders/run?whoami=1        → chat_id keşfi (getUpdates)
 *   Header: x-cron-token: <CRON_TOKEN>  (veya Authorization: Bearer <token>)
 */
export async function POST(req: Request) {
  const configured = process.env.CRON_TOKEN;
  if (!configured) {
    return NextResponse.json({ ok: false, error: "CRON_TOKEN yapılandırılmamış." }, { status: 500 });
  }
  const token =
    req.headers.get("x-cron-token") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (token !== configured) {
    return NextResponse.json({ ok: false, error: "Yetkisiz." }, { status: 401 });
  }

  const url = new URL(req.url);

  // chat_id keşfi
  if (url.searchParams.get("whoami") === "1") {
    const chats = await getTelegramChats();
    return NextResponse.json({ ok: true, telegramConfigured: isTelegramConfigured(), chats });
  }

  // Test mesajı
  if (url.searchParams.get("test") === "1") {
    const r = await sendTelegram("✅ AC Randevu — Telegram bağlantı testi başarılı.");
    return NextResponse.json({ ok: r.sent, result: r });
  }

  // Aylık performans + öneri özeti (arka plan analizi)
  if (url.searchParams.get("monthly") === "1") {
    const { from, to } = monthRange();
    const [funnel, suggestions] = await Promise.all([
      getFunnelData(CRON_ADMIN, { from, to }),
      getPerformanceSuggestions(CRON_ADMIN, from, to),
    ]);
    const top = suggestions.filter((s) => s.severity !== "low").slice(0, 6);
    const lines = [
      `<b>📊 Aylık Performans Özeti</b> (${formatDateTr(from)}–${formatDateTr(to)})`,
      ``,
      `Talep ${funnel.talep} · Görüşme ${funnel.gorusme} · Randevu ${funnel.randevu} · Geldi ${funnel.geldi} · Operasyon ${funnel.operasyon}`,
      ``,
      `<b>🔧 Öneriler</b>`,
      ...top.map((s) => `• <b>${esc(s.target)}</b>: ${esc(s.title)}`),
    ];
    const msg = lines.join("\n");
    const monthlyDry = url.searchParams.get("dryRun") === "1" || !isTelegramConfigured();
    if (monthlyDry) {
      return NextResponse.json({ ok: true, dryRun: true, telegramConfigured: isTelegramConfigured(), message: msg, suggestions });
    }
    const r = await sendTelegram(msg);
    return NextResponse.json({ ok: r.sent, dryRun: false, result: r, count: suggestions.length });
  }

  const dryRun = url.searchParams.get("dryRun") === "1" || !isTelegramConfigured();

  // Hedef tarih: verilmemişse yarın (UTC).
  let date = url.searchParams.get("date") ?? "";
  if (!date) {
    const now = new Date();
    const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    date = t.toISOString().slice(0, 10);
  }

  const rows = await getDailyAppointments(date);
  const message = buildDigest(date, rows);

  if (dryRun) {
    return NextResponse.json({
      ok: true,
      dryRun: true,
      telegramConfigured: isTelegramConfigured(),
      date,
      total: rows.length,
      message,
    });
  }

  const result = await sendTelegram(message);
  return NextResponse.json({ ok: result.sent, dryRun: false, date, total: rows.length, result });
}
