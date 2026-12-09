/**
 * Tahmin/simülasyon zekâsı — haftalık hacim serisi ve basit tahminlerden Claude ile
 * beklentiler, riskler, "ya şöyle olursa" senaryoları ve önlem önerileri çıkarır.
 */

export type ForecastIntel = {
  overview: string;
  expectations: string[];
  risks: string[];
  scenarios: string[];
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

export async function analyzeForecast(metricsText: string): Promise<ForecastIntel> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen bir sağlık kliniği talep planlama ve iş tahmini analistisin. Sana kliniğin son haftaların " +
    "hacim serisi (yeni hasta/çağrı/randevu/operasyon), 12 haftalık LİNEER REGRESYON eğilimi (haftalık " +
    "değişim + R²) ve GERÇEK ÖLÇÜLMÜŞ oranlar verilecek: randevu→operasyon dönüşüm yüzdesi, temsilci " +
    "başına haftalık randevu kapasitesi, saat başına yoğunluk, geçmişte fiilen ulaşılmış haftalık " +
    "operasyon tavanı. Amaç: yönetimin önümüzdeki dönemi öngörmesine ve kapasite/kadro planlamasına " +
    "yardım etmek.\n" +
    "Şunları çıkar: (1) BEKLENTİLER — önümüzdeki 1-4 hafta için gerçekçi hacim öngörüleri (sayıyla), " +
    "kısa vadeli ortalama İLE yapısal regresyon eğilimi çelişiyorsa bunu AÇIKÇA belirt; " +
    "(2) RİSKLER — düşen lead/çağrı, operasyon dönüşümünde zayıflama, mevsimsel/tatil etkisi, GERÇEK " +
    "tavana yaklaşma gibi erken uyarılar; (3) SENARYOLAR — 'ya operasyon talebi %20 artarsa / 1 temsilci " +
    "daha alınırsa / X saat açılırsa ne olur' gibi somut ya-şöyle-olursa analizleri — VERİLEN GERÇEK " +
    "ORANLARLA HESAPLA (ör. +1 temsilci = +temsilci başı ort. randevu × dönüşüm oranı = tahmini ek " +
    "operasyon), sayı uydurma, yalnız verilen çarpanları kullan; (4) ÖNERİLER — kadro/kapasite/kampanya " +
    "için uygulanabilir önlemler, mümkünse GERÇEK sayılarla gerekçelendir. Yalnızca verilen sayı/oranlardan " +
    "çıkarım yap, asla uydurma; belirsizse belirt. Türkçe. Tüm alanları doldur, liste alanlarında her " +
    "madde yeni satırda. 'rapor' aracını kullan. Not: sayfada ayrıca kullanıcının kendi sayılarını " +
    "girebileceği interaktif bir simülatör VAR — senin SENARYOLAR bölümün onun yerini tutmaz, tamamlar; " +
    "gerçek oranlara dayanan KISA örnekler ver, simülatörün yapacağı ayrıntılı hesaplamayı tekrarlama.";

  const sf = (dsc: string) => ({ type: "string", description: dsc });
  const tool = {
    name: "rapor",
    description: "Tahmin/simülasyon raporu",
    input_schema: {
      type: "object",
      properties: {
        overview: sf("2-4 cümlelik genel gidişat ve önümüzdeki dönem özeti"),
        expectations: sf("önümüzdeki 1-4 hafta hacim beklentileri, sayıyla — her madde yeni satır"),
        risks: sf("erken uyarı/riskler — her madde yeni satır"),
        scenarios: sf("ya-şöyle-olursa senaryoları ve etkileri — her madde yeni satır"),
        recommendations: sf("kadro/kapasite/kampanya önlemleri — her madde yeni satır"),
      },
      required: ["overview", "expectations", "risks", "scenarios", "recommendations"],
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
      messages: [{ role: "user", content: `Haftalık hacim verileri:\n"""${metricsText.slice(0, 12000)}"""` }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};

  return {
    overview: String(p.overview ?? "").slice(0, 1500) || "(analiz üretilemedi)",
    expectations: splitList(p.expectations),
    risks: splitList(p.risks),
    scenarios: splitList(p.scenarios),
    recommendations: splitList(p.recommendations),
  };
}
