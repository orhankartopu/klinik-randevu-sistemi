import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { notificationChannels, notificationLog } from "@/lib/db/schema";
import { getCombinedDailyBrief, formatCombinedDailyBrief } from "@/lib/data/daily-brief";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NTFY_BASE_URL = process.env.NTFY_BASE_URL || "https://panel.example.com:8443";

/**
 * Günlük özet mesajını (bkz /yonetim/bildirimler "Günlük Özet Oluştur") otomatik
 * hesaplayıp ntfy kanalına gönderir. Cron ile günde 2 kez çağrılır (08:00 Bugün,
 * 21:00 Yarın — TR saatiyle). Token ile korunur, aynı desende /api/mail/pull.
 *   GET /api/notifications/daily-brief?when=morning|evening
 *   Header: x-cron-token: <DAILY_BRIEF_TOKEN>
 */
export async function GET(req: Request) {
  const header = req.headers.get("x-cron-token");
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const url = new URL(req.url);
  const token = header || bearer || url.searchParams.get("token");
  if (!process.env.DAILY_BRIEF_TOKEN || token !== process.env.DAILY_BRIEF_TOKEN) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const when = url.searchParams.get("when");
  const dayWord = when === "evening" ? "Yarın" : "Bugün";

  const channelId = Number(process.env.DAILY_BRIEF_CHANNEL_ID);
  const doctorIds = (process.env.DAILY_BRIEF_DOCTOR_IDS || "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (!channelId || doctorIds.length === 0) {
    return NextResponse.json({ error: "DAILY_BRIEF_CHANNEL_ID / DAILY_BRIEF_DOCTOR_IDS ayarlı değil" }, { status: 500 });
  }

  try {
    const [channel] = await db
      .select({ id: notificationChannels.id, topic: notificationChannels.topic })
      .from(notificationChannels)
      .where(eq(notificationChannels.id, channelId));
    if (!channel) return NextResponse.json({ error: "kanal bulunamadı" }, { status: 500 });

    const today = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 10);
    const targetDate =
      dayWord === "Yarın"
        ? new Date(new Date(today + "T00:00:00").getTime() + 86400000).toLocaleDateString("en-CA")
        : today;

    const briefs = await getCombinedDailyBrief(doctorIds, targetDate);
    const message = formatCombinedDailyBrief(briefs, dayWord);
    const title = `Günlük Özet — ${dayWord} (${targetDate})`;

    const res = await fetch(NTFY_BASE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: channel.topic, title, message, priority: 4 }),
    });
    if (!res.ok) return NextResponse.json({ error: `ntfy ${res.status}` }, { status: 502 });

    await db.insert(notificationLog).values({
      channelId, title, message, priority: 4, sentBy: null,
    });

    return NextResponse.json({ success: true, dayWord, targetDate }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
