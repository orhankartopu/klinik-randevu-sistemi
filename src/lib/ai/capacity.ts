/**
 * Kapasite zekâsı — saat/gün/doktor yükü + no-show + yabancı hasta dağılımından
 * Claude ile darboğazları, atıl kapasiteyi ve somut kaydırma önerilerini çıkarır.
 */

export type CapacityIntel = {
  overview: string;
  bottlenecks: string[];
  slack: string[];
  noShow: string[];
  recommendations: string[];
};

function splitList(v: unknown): string[] {
  const items = Array.isArray(v)
    ? v.map((x) => String(x))
    : String(v ?? "").split(/\r?\n|<\/?item>/i);
  return items
    .map((x) => x.replace(/^[\s\-•*\d.)]+/, "").replace(/<\/?[a-z]+>/gi, "").trim())
    .filter((x) => x.length > 1)
    .slice(0, 10);
}

export async function analyzeCapacity(metricsText: string): Promise<CapacityIntel> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen bir sağlık kliniği operasyon/kapasite planlama analistisin. Sana kliniğin son dönem " +
    "randevu yükü verilecek: saat dağılımı, gün dağılımı, no-show (kaçak) oranları, randevu tipleri, " +
    "doktor yükü ve yabancı hasta oranı. Amaç: doktor ve temsilci kapasitesini en verimli kullanmak.\n" +
    "Şunları çıkar: (1) DARBOĞAZLAR — dolup taşan saat/gün/doktor dilimleri; (2) ATIL KAPASİTE — " +
    "boş/az kullanılan saat/gün dilimleri; (3) NO-SHOW — kaçakların yoğunlaştığı yerler ve azaltma yolları; " +
    "(4) ÖNERİLER — talebi boş dilimlere kaydırma, overbooking, hatırlatma, yabancı-hasta yük dengesi için " +
    "SOMUT, sayısal, uygulanabilir aksiyonlar. Yalnızca verilen sayılardan çıkarım yap, uydurma. " +
    "Türkçe. Tüm alanları doldur, liste alanlarında her madde yeni satırda. 'rapor' aracını kullan.";

  const sf = (dsc: string) => ({ type: "string", description: dsc });
  const tool = {
    name: "rapor",
    description: "Kapasite optimizasyon raporu",
    input_schema: {
      type: "object",
      properties: {
        overview: sf("2-4 cümlelik genel kapasite değerlendirmesi (yük ne kadar dengeli?)"),
        bottlenecks: sf("darboğazlar: dolu saat/gün/doktor dilimleri, sayıyla — her madde yeni satır"),
        slack: sf("atıl kapasite: boş/az kullanılan saat/gün dilimleri — her madde yeni satır"),
        noShow: sf("no-show/kaçak sıcak noktaları ve azaltma önerileri — her madde yeni satır"),
        recommendations: sf("talebi kaydırma/dengeleme için somut aksiyonlar — her madde yeni satır"),
      },
      required: ["overview", "bottlenecks", "slack", "noShow", "recommendations"],
    },
  };

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 4096,
      thinking: { type: "disabled" },
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: "rapor" },
      messages: [{ role: "user", content: `Kapasite verileri:\n"""${metricsText.slice(0, 12000)}"""` }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};

  return {
    overview: String(p.overview ?? "").slice(0, 1500) || "(analiz üretilemedi)",
    bottlenecks: splitList(p.bottlenecks),
    slack: splitList(p.slack),
    noShow: splitList(p.noShow),
    recommendations: splitList(p.recommendations),
  };
}
