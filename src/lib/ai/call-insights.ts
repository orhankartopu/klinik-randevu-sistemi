import "server-only";
import type { CallInsightReport } from "@/lib/data/call-insights";

/**
 * Çağrı İçgörüleri AI sentezi — AI-üretilmiş çağrı özetlerinden (PII maskeli)
 * Claude ile toplu içgörü: en sık itirazlar, kayıp nedenleri, talep temaları,
 * temsilci gözlemleri, öneriler. Yalnız verilen özetlere dayanır, uydurmaz.
 */

function splitList(v: unknown): string[] {
  const clean = (arr: string[]) =>
    arr.map((s) => s.replace(/^[-•\d.\s]+/, "").trim()).filter(Boolean).slice(0, 5);
  if (Array.isArray(v)) return clean(v.map(String));
  if (typeof v === "string") return clean(v.split(/\n+/));
  return [];
}

export async function analyzeCallInsights(
  summaries: string[],
  metrics: { total: number; booked: number; lost: number },
): Promise<CallInsightReport> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen 20 yıllık bir çağrı merkezi satış direktörü + danışmansal satış koçusun. Sana bir proktoloji kliniğine " +
    "gelen gerçek çağrıların AI özetleri verilir (hasta adları [X] maskeli). Bunlardan TOPLU örüntü çıkar.\n\n" +
    "UZMAN BAKIŞ — şu kanıtlanmış çerçevelerle değerlendir (çerçeve ADINI SAYMA, sadece uygula):\n" +
    "• İtiraz yönetimi (LAER): temsilci Dinle→Kabul et→KEŞFET(gerçek nedeni bul)→Yanıtla uyguluyor mu? En kritik adım KEŞFET; çoğu temsilci gerçek itirazı bulmadan yüzeysel cevap verip bırakır.\n" +
    "• Hız (speed-to-lead): sıcak niyet hızla soğur — geç dönülen/kaçan çağrı doğrudan kayıptır.\n" +
    "• Takip ısrarı: dönüşümlerin çoğu 5+ temas ister; temsilciler çoğu kez 1 denemede bırakır. 'Düşüneceğim' diyene sistematik geri-arama yoksa kayıp.\n" +
    "• Danışmansal satış: fiyatı erken ve NET ver, güven kur; önce ihtiyacı anla sonra öner. Fiyat opaklığı en büyük dönüşüm katilidir.\n\n" +
    "ÇIKTI KURALI — KISA VE İNSAN DİLİ: Patrona sözlü brifing verir gibi yaz. Sade, günlük Türkçe, jargon YOK. " +
    "HER LİSTE en fazla 5 madde. HER MADDE tek satır, EN FAZLA 12 kelime, alt-açıklama/parantez içi uzatma YOK. " +
    "Paragraf/analiz yazma, laf kalabalığı yapma — sadece net madde.\n\n" +
    "Üret: (1) GENEL BAKIŞ — en fazla 2 kısa cümle; (2) EN SIK İTİRAZLAR — hastanın çıkardığı engeller; " +
    "(3) KAYIP NEDENLERİ — randevuya dönüşmeme, en sık olan önce; (4) TALEP TEMALARI — en çok sorulan konular; " +
    "(5) TEMSİLCİ GÖZLEMLERİ — kısa: neyi iyi, neyi eksik yapıyorlar (isim verme); (6) ÖNERİLER — net, uygulanabilir aksiyonlar. " +
    "YALNIZ verilen özetlere dayan, UYDURMA. 'rapor' aracını kullan.";

  const sf = (d: string) => ({ type: "string", description: d });
  const short = "en fazla 5 madde, her madde tek satır ≤12 kelime, sade konuşma dili, alt-açıklama yok";
  const tool = {
    name: "rapor",
    description: "Çağrı içgörü raporu — kısa ve insan dili",
    input_schema: {
      type: "object",
      properties: {
        overview: sf("en fazla 2 kısa cümle, sade konuşma dili"),
        topObjections: sf("en sık itirazlar — " + short),
        lossReasons: sf("randevuya dönüşmeme nedenleri — " + short),
        demandThemes: sf("en çok sorulan tedavi/konu — " + short),
        repObservations: sf("temsilci iyi/eksik yönleri — " + short),
        recommendations: sf("somut öneriler — " + short),
      },
      required: ["overview", "topObjections", "lossReasons", "demandThemes", "repObservations", "recommendations"],
    },
  };

  const body = summaries.slice(0, 200).map((s, i) => `${i + 1}. ${s}`).join("\n").slice(0, 40000);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 1600,
      thinking: { type: "disabled" },
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: "rapor" },
      messages: [{
        role: "user",
        content: `Analiz edilen çağrı sayısı: ${metrics.total} (randevu olan ~${metrics.booked}, kayıp ~${metrics.lost}).\n\nÇağrı özetleri:\n"""${body}"""`,
      }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};

  return {
    overview: String(p.overview ?? "").slice(0, 500) || "(analiz üretilemedi)",
    topObjections: splitList(p.topObjections),
    lossReasons: splitList(p.lossReasons),
    demandThemes: splitList(p.demandThemes),
    repObservations: splitList(p.repObservations),
    recommendations: splitList(p.recommendations),
  };
}
