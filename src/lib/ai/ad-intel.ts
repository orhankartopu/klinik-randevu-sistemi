/**
 * Reklam zekâsı — 20 yıllık sağlık sektörü performans-reklamcısı gibi, kampanya
 * kırılımı + CRM eşleşmesinden para yakan/ölçeklenecek kampanyaları, bütçe planını
 * ve sağlık reklamına özel içgörüleri çıkarır.
 */

export type AdIntel = {
  overview: string;
  wasteful: string[];
  scale: string[];
  budgetPlan: string[];
  healthcareInsights: string[];
  recommendations: string[];
};

function clean(x: string): string {
  return x.replace(/<\/?[^>]*>/g, "").replace(/parameter\s+name="[^"]*"/gi, "").replace(/^[\s\-•*\d.)]+/, "").trim();
}
function splitList(v: unknown): string[] {
  const items = Array.isArray(v)
    ? v.map((x) => String(x))
    : String(v ?? "").split(/\r?\n|<\/?item>/i);
  return items.map(clean).filter((x) => x.length > 1).slice(0, 5);
}

export async function analyzeAds(adText: string): Promise<AdIntel> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen 20 yıllık, sağlık sektörüne özelleşmiş bir performans reklamcısısın (Google Ads/Meta uzmanı). Sana bir " +
    "proktoloji kliniğinin kampanya kırılımı + CRM eşleşmesi (lead/operasyon) verilecek. OPERASYON = gerçek gelir.\n\n" +
    "UZMAN BAKIŞ — şu çerçevelerle değerlendir (çerçeve ADINI SAYMA, uygula):\n" +
    "• Sadece tık/lead değil, LEAD→OPERASYON dönüşümüne ve operasyon başı maliyete bak — asıl KPI kârlı operasyon.\n" +
    "• Birim ekonomisi: kampanya/kanal başına edinme maliyeti vs hasta değeri ve geri-ödeme; zayıf dönüşen/pahalı kanaldan kısıp kazanana kaydır.\n" +
    "• Dönüşüm '0' büyük harcamayı sorgula: takip mi kopuk, kanal mı ölü? Ölçemediğini yönetemezsin.\n" +
    "• Operasyon lead'den haftalar sonra oluşur — kısa pencerede lead-maliyeti/dönüşüm sinyaline daha çok güven, operasyon-maliyetini mutlaklaştırma.\n\n" +
    "ÇIKTI KURALI — KISA VE İNSAN DİLİ: patrona sözlü brifing gibi, sade Türkçe, jargon yok. HER LİSTE ≤5 madde, " +
    "HER MADDE tek satır ≤15 kelime, KAMPANYA ADI+SAYI ile. Uydurma, verilenden çıkar; varsayımı belirt. Türkçe. 'rapor' aracını kullan.";

  const sf = (dsc: string) => ({ type: "string", description: dsc });
  const tool = {
    name: "rapor",
    description: "Sağlık reklam performans analizi",
    input_schema: {
      type: "object",
      properties: {
        overview: sf("2-4 cümlelik keskin durum teşhisi — bütçe verimli mi, para nereye gidiyor"),
        wasteful: sf("PARA YAKAN kampanyalar (ad + sayı + neden) — her madde yeni satır"),
        scale: sf("ÖLÇEKLENECEK kazanan kampanyalar (ad + sayı) — her madde yeni satır"),
        budgetPlan: sf("somut bütçe kaydırma planı (nereden ne kadar kıs, nereye ekle) — her madde yeni satır"),
        healthcareInsights: sf("sağlık reklamına özel profesyonel içgörüler — her madde yeni satır"),
        recommendations: sf("bu hafta uygulanacak aksiyonlar — her madde yeni satır"),
      },
      required: ["overview", "wasteful", "scale", "budgetPlan", "healthcareInsights", "recommendations"],
    },
  };

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 2500,
      thinking: { type: "disabled" },
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: "rapor" },
      messages: [{ role: "user", content: `Reklam verisi:\n"""${adText.slice(0, 16000)}"""` }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};

  return {
    overview: clean(String(p.overview ?? "")).slice(0, 500) || "(analiz üretilemedi)",
    wasteful: splitList(p.wasteful),
    scale: splitList(p.scale),
    budgetPlan: splitList(p.budgetPlan),
    healthcareInsights: splitList(p.healthcareInsights),
    recommendations: splitList(p.recommendations),
  };
}
