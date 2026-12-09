/**
 * Satış zekâsı — son dönem çağrı özetlerinden Claude ile kayıp nedenleri,
 * itirazlar, rakip klinikler, fırsatlar ve somut öneriler çıkarır.
 */

export type SalesIntel = {
  overview: string;
  lossReasons: string[];
  objections: string[];
  competitors: string[];
  opportunities: string[];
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

export async function analyzeSales(
  summaries: string[],
  stats: { gorusuldu: number; ulasilamadi: number; period: string },
): Promise<SalesIntel> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen 20 yıllık bir çağrı merkezi satış direktörü + danışmansal satış koçusun. Sana bir sağlık kliniğinin " +
    "telefon görüşmelerinin AI özetleri + istatistikler verilecek. Amaç: dönüşümü artırmak.\n\n" +
    "UZMAN BAKIŞ — şu kanıtlanmış çerçevelerle değerlendir (çerçeve ADINI SAYMA, uygula):\n" +
    "• İtiraz yönetimi (LAER): temsilci Dinle→Kabul et→KEŞFET(gerçek nedeni bul)→Yanıtla uyguluyor mu? En kritik adım KEŞFET.\n" +
    "• Hız (speed-to-lead): sıcak niyet hızla soğur; geç/kaçan çağrı kayıptır.\n" +
    "• Takip ısrarı: dönüşüm çoğu kez 5+ temas ister; 'düşüneceğim' diyene sistematik geri-arama şart.\n" +
    "• Danışmansal satış: fiyatı erken ve NET ver, güven kur; fiyat opaklığı en büyük dönüşüm katilidir.\n\n" +
    "ÇIKTI KURALI — KISA VE İNSAN DİLİ: patrona sözlü brifing gibi, sade Türkçe, jargon yok. HER LİSTE ≤5 madde, " +
    "HER MADDE tek satır ≤15 kelime, alt-açıklama yok. Mümkünse oran ver ('~%40 fiyat kaynaklı'). " +
    "Uydurma, yalnızca verilenden çıkar. Tüm alanları doldur. Türkçe. 'rapor' aracını kullan.";

  const joined = summaries.map((s, i) => `${i + 1}. ${s}`).join("\n").slice(0, 24000);
  const user =
    `Dönem: ${stats.period}\nGörüşülen çağrı: ${stats.gorusuldu} · Ulaşılamayan: ${stats.ulasilamadi}\n\n` +
    `Görüşme özetleri (örneklem):\n"""${joined}"""`;

  const sf = (d: string) => ({ type: "string", description: d });
  const tool = {
    name: "rapor",
    description: "Satış zekâsı raporu",
    input_schema: {
      type: "object",
      properties: {
        overview: sf("2-4 cümlelik genel satış/dönüşüm değerlendirmesi"),
        lossReasons: sf("kayıp nedenleri, mümkünse oranla — her madde yeni satır"),
        objections: sf("en sık gelen hasta itirazları — her madde yeni satır"),
        competitors: sf("görüşmelerde geçen rakip klinik/doktor isimleri — her madde yeni satır"),
        opportunities: sf("kaçan ama kurtarılabilir fırsatlar — her madde yeni satır"),
        recommendations: sf("yönetim için somut, uygulanabilir öneriler — her madde yeni satır"),
      },
      required: ["overview", "lossReasons", "objections", "competitors", "opportunities", "recommendations"],
    },
  };

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 2000,
      thinking: { type: "disabled" },
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: "rapor" },
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};

  return {
    overview: clean(String(p.overview ?? "")).slice(0, 500) || "(analiz üretilemedi)",
    lossReasons: splitList(p.lossReasons),
    objections: splitList(p.objections),
    competitors: splitList(p.competitors),
    opportunities: splitList(p.opportunities),
    recommendations: splitList(p.recommendations),
  };
}
