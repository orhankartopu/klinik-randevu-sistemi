"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { notificationChannels, notificationLog } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { getDailyBrief, formatDailyBrief } from "@/lib/data/daily-brief";

const NTFY_BASE_URL = process.env.NTFY_BASE_URL || "https://panel.example.com:8443";

export async function createChannel(formData: FormData) {
  const session = await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Kanal adı gerekli." };

  const topic = `randevu-${randomBytes(6).toString("hex")}`;
  await db.insert(notificationChannels).values({ name, topic, createdBy: session.id });
  revalidatePath("/yonetim/bildirimler");
  return { success: true };
}

export async function deleteChannel(id: number) {
  await requireAdmin();
  await db.delete(notificationChannels).where(eq(notificationChannels.id, id));
  revalidatePath("/yonetim/bildirimler");
  return { success: true };
}

export async function sendNotification(formData: FormData) {
  const session = await requireAdmin();
  const channelId = Number(formData.get("channelId"));
  const title = String(formData.get("title") ?? "").trim();
  const message = String(formData.get("message") ?? "").trim();
  const priority = Math.min(5, Math.max(1, Number(formData.get("priority")) || 3));

  if (!channelId) return { error: "Kanal seçin." };
  if (!message) return { error: "Mesaj gerekli." };

  const [channel] = await db
    .select({ id: notificationChannels.id, topic: notificationChannels.topic })
    .from(notificationChannels)
    .where(eq(notificationChannels.id, channelId));
  if (!channel) return { error: "Kanal bulunamadı." };

  try {
    // JSON yayın uç noktası kullanılıyor (header değil, gövde) — böylece Türkçe
    // karakterli başlık/mesaj HTTP header ASCII kısıtına takılmadan gönderilir.
    const res = await fetch(NTFY_BASE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: channel.topic,
        title: title || undefined,
        message,
        priority,
      }),
    });
    if (!res.ok) {
      return { error: `Bildirim servisi hata döndürdü (${res.status}).` };
    }
  } catch {
    return { error: "Bildirim servisine ulaşılamadı." };
  }

  await db.insert(notificationLog).values({
    channelId,
    title: title || null,
    message,
    priority,
    sentBy: session.id,
  });
  revalidatePath("/yonetim/bildirimler");
  return { success: true };
}


export async function generateDailyBrief(doctorId: number, date: string, dayWord: "Yarın" | "Bugün") {
  await requireAdmin();
  if (!doctorId || !date) return { error: "Doktor ve tarih gerekli." };
  const brief = await getDailyBrief(doctorId, date);
  return { success: true, message: formatDailyBrief(brief, dayWord) };
}
