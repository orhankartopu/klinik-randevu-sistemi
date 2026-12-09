/**
 * Sunucu-içi ntfy yayın yardımcıları (server action DEĞİL — düz util).
 * JSON gövde uç noktası kullanılır ki Türkçe karakterli başlık/mesaj HTTP header
 * ASCII kısıtına takılmasın. Yayın "best-effort"tur: hata olsa da çağıran akışı bozmaz.
 */
const NTFY_BASE_URL = process.env.NTFY_BASE_URL || "https://panel.example.com:8443";

/** Mükerrer kayıt DENEMESİ olduğunda süperadmine anında gidecek özel kanal konusu. */
export const MUKERRER_TOPIC = process.env.NTFY_MUKERRER_TOPIC ?? "mukerrer-uyari";

export async function publishNtfy(
  topic: string,
  opts: { title?: string; message: string; priority?: number; tags?: string[] },
): Promise<boolean> {
  try {
    const res = await fetch(NTFY_BASE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic,
        title: opts.title || undefined,
        message: opts.message,
        priority: opts.priority ?? 3,
        tags: opts.tags && opts.tags.length ? opts.tags : undefined,
      }),
    });
    return res.ok;
  } catch {
    return false; // bildirim servisine ulaşılamazsa çağıran akış etkilenmez
  }
}
