import "server-only";

/**
 * Telegram bot bildirimi. Mesajlar ekip grubuna/kanalına gönderilir (hastaya değil).
 *
 * Kurulum:
 *   1) Telegram'da @BotFather ile bot oluştur → TELEGRAM_BOT_TOKEN
 *   2) Botu ekip grubuna ekle, gruba bir mesaj yaz
 *   3) chat_id'yi öğren (panel: /api/reminders/run?whoami=1) → TELEGRAM_CHAT_ID
 *
 * TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID .env'de tanımlı değilse gönderim yapılmaz
 * (dry-run): { sent:false, reason:"not-configured" }.
 */

export type NotifyResult = { sent: true } | { sent: false; reason: string };

export function isTelegramConfigured(): boolean {
  return !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

/** HTML parse_mode için kaçış. */
export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function sendTelegram(
  text: string,
  chatIdOverride?: string,
): Promise<NotifyResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = chatIdOverride ?? process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { sent: false, reason: "not-configured" };

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { sent: false, reason: `http-${res.status}${body ? ": " + body.slice(0, 140) : ""}` };
    }
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: e instanceof Error ? e.message : "error" };
  }
}

/** chat_id keşfi: botun aldığı son güncellemelerden sohbet kimliklerini çıkarır. */
export async function getTelegramChats(): Promise<
  { chatId: number | string; title: string; lastText: string }[]
> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return [];
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      result?: { message?: { chat?: { id: number; title?: string; username?: string; first_name?: string }; text?: string } }[];
    };
    const seen = new Map<string, { chatId: number | string; title: string; lastText: string }>();
    for (const u of data.result ?? []) {
      const chat = u.message?.chat;
      if (!chat) continue;
      seen.set(String(chat.id), {
        chatId: chat.id,
        title: chat.title ?? chat.username ?? chat.first_name ?? "?",
        lastText: (u.message?.text ?? "").slice(0, 40),
      });
    }
    return [...seen.values()];
  } catch {
    return [];
  }
}
