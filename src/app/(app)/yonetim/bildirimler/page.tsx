import { Clock } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getChannels, getRecentLog } from "@/lib/data/notifications";
import { getDoctors } from "@/lib/data/lookups";
import { getCombinedDailyBrief, formatCombinedDailyBrief } from "@/lib/data/daily-brief";
import { db } from "@/lib/db";
import { notificationChannels } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { PageHeader } from "@/components/page-header";
import { NotificationsClient } from "@/components/yonetim/notifications-client";

function trToday(): string {
  return new Date().toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 10);
}
function trTomorrow(): string {
  const today = trToday();
  return new Date(new Date(today + "T00:00:00").getTime() + 86400000).toLocaleDateString("en-CA");
}

async function AutoSendPreview() {
  const channelId = Number(process.env.DAILY_BRIEF_CHANNEL_ID);
  const doctorIds = (process.env.DAILY_BRIEF_DOCTOR_IDS || "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (!channelId || doctorIds.length === 0) return null;

  const [channel] = await db
    .select({ name: notificationChannels.name })
    .from(notificationChannels)
    .where(eq(notificationChannels.id, channelId));

  const [morningBriefs, eveningBriefs] = await Promise.all([
    getCombinedDailyBrief(doctorIds, trToday()),
    getCombinedDailyBrief(doctorIds, trTomorrow()),
  ]);
  const morningMsg = formatCombinedDailyBrief(morningBriefs, "Bugün");
  const eveningMsg = formatCombinedDailyBrief(eveningBriefs, "Yarın");

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
      <h3 className="mb-1 flex items-center gap-2 font-semibold text-slate-800">
        <Clock className="h-4 w-4 text-brand-500" /> Otomatik Gönderim (aktif)
      </h3>
      <p className="mb-4 text-xs text-slate-400">
        Her gün <b>08:00</b>'de bugünün, <b>21:00</b>'de yarının özeti{" "}
        <b>{channel?.name ?? `kanal #${channelId}`}</b> kanalına otomatik gönderiliyor. Şu an gönderilecek olan tam metin aşağıda — kanal koduna abone olan herkese bu gidiyor.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">08:00 — Bugün</p>
          <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 font-sans text-sm text-slate-700 ring-1 ring-slate-200">{morningMsg}</pre>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">21:00 — Yarın</p>
          <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 font-sans text-sm text-slate-700 ring-1 ring-slate-200">{eveningMsg}</pre>
        </div>
      </div>
    </div>
  );
}

export default async function BildirimlerPage() {
  await requireAdmin();
  const [channels, log, doctors] = await Promise.all([getChannels(), getRecentLog(30), getDoctors()]);

  return (
    <div>
      <PageHeader
        title="Bildirimler"
        subtitle="Kanal oluşturun, kodunu istediğiniz kişiyle paylaşın (ntfy uygulamasıyla abone olur), ne zaman ne göndereceğinize siz karar verin."
      />
      <div className="mb-5">
        <AutoSendPreview />
      </div>
      <NotificationsClient
        channels={channels}
        log={log}
        doctors={doctors.map((d) => ({ id: d.id, name: d.name }))}
      />
    </div>
  );
}
