/**
 * CEO Brifingi — tüm iş hunisi + segment/kanal ekonomisinden, bir turnaround
 * danışmanı/CEO gibi düşünen derin stratejik analiz: nerede para kaçıyor,
 * en yüksek kaldıraçlı hamleler (rakamla etki), neyi bırakmalı, tek kuzey yıldızı.
 */

export type CeoBrief = {
  diagnosis: string;
  biggestLeaks: string[];
  priorityMoves: string[];
  quickWins: string[];
  stopDoing: string[];
  northStar: string;
};

/** Çıktıya sızabilen ham araç/etiket artefaktlarını temizle (<...>, parameter name="...", </diagnosis> vb.) */
function clean(x: string): string {
  return x
    .replace(/<\/?[^>]*>/g, "")
    .replace(/parameter\s+name="[^"]*"/gi, "")
    .replace(/^[\s\-•*\d.)]+/, "")
    .trim();
}

function splitList(v: unknown): string[] {
  const items = Array.isArray(v)
    ? v.map((x) => String(x))
    : String(v ?? "").split(/\r?\n|<\/?item>/i);
  return items
    .map(clean)
    .filter((x) => x.length > 1)
    .slice(0, 5);
}

export async function analyzeCeoBrief(snapshotText: string): Promise<CeoBrief> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen 20 yıllık bir turnaround/büyüme danışmanısın (McKinsey ortağı + operasyon CEO'su bakışı). Bir sağlık " +
    "kliniğinin iş hunisi ve segment/kanal verisi verilecek. OPERASYON = ana gelir birimi.\n\n" +
    "UZMAN BAKIŞ — şu kanıtlanmış çerçevelerle analiz et (çerçeve ADINI SAYMA, sadece uygula):\n" +
    "• Korsan Hunisi (AARRR) mantığı: en büyük YÜZDE düşüşün olduğu kademe DARBOĞAZDIR; en büyük fırsat oradadır, önce onu işaret et.\n" +
    "• Kısıtlar Teorisi: tek seferde TEK darboğaza odaklan; diğer iyileştirmeler ona tabidir.\n" +
    "• Birim ekonomisi: her segment/kanal için edinme maliyeti vs hasta değeri ve geri-ödeme; zayıf dönüşen kanal para yakar — ya düzelt ya bütçeyi kazanan kanala kaydır.\n" +
    "• Hacim mi dönüşüm mü: operasyon düşüşünün ne kadarı hacimden, ne kadarı dönüşümden geldiğini ayır.\n\n" +
    "ÇIKTI KURALI — KISA VE İNSAN DİLİ: Patrona sözlü brifing verir gibi yaz. Sade, günlük Türkçe, jargon YOK. " +
    "HER LİSTE en fazla 5 madde. HER MADDE tek satır, EN FAZLA 15 kelime. Uzun paragraf/deneme YAZMA. " +
    "Sayıyı KORU ama kısa ver (ör. 'Gelen 745, ameliyat 349 — 281 hasta masaya çıkmıyor'). Parantez içi uzun açıklama yok.\n\n" +
    "ALANLARI KARIŞTIRMA, HER BİRİNİ AYRI VE DOLU ver:\n" +
    "• diagnosis = genel durum (nerede duruyoruz, 2-3 cümle).\n" +
    "• biggestLeaks = SADECE sorun/kayıp noktaları — huninin nerelerinde ne kadar değer kaçıyor (sayıyla). " +
    "BU ALANI MUTLAKA 3-5 maddeyle DOLDUR, ASLA boş bırakma (ör. 'Gelen 745 ama ameliyat 349 — 281 hasta kayıp').\n" +
    "• priorityMoves = ne YAPMALI (çözüm hamleleri, en etkili önce). biggestLeaks ile aynı şeyi tekrarlama.\n\n" +
    "Dürüst ve keskin ol; 'iyi gidiyor' deme, zayıf noktayı söyle. YALNIZ verilen sayılardan çıkar, UYDURMA; " +
    "varsayım yaparsan başına 'varsayım:' koy. Türkçe. 'brifing' aracını kullan.";

  const sf = (dsc: string) => ({ type: "string", description: dsc });
  const short = "en fazla 5 madde, her madde tek satır ≤15 kelime, sade dil, sayı içerebilir ama kısa";
  const tool = {
    name: "brifing",
    description: "CEO brifingi — kısa ve insan dili",
    input_schema: {
      type: "object",
      properties: {
        diagnosis: sf("işin dürüst teşhisi — en fazla 3 kısa cümle, sade dil"),
        biggestLeaks: sf("en çok değer kaçan noktalar (sayıyla, kısa) — " + short),
        priorityMoves: sf("öncelikli hamleler (en etkili önce, kısa) — " + short),
        quickWins: sf("bu hafta yapılabilecek hızlı işler — " + short),
        stopDoing: sf("bırakılacak/azaltılacak şeyler — " + short),
        northStar: sf("tek kuzey-yıldızı metrik + mevcut değer + hedef, tek cümle"),
      },
      required: ["diagnosis", "biggestLeaks", "priorityMoves", "quickWins", "stopDoing", "northStar"],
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
      tool_choice: { type: "tool", name: "brifing" },
      messages: [{ role: "user", content: `İş verisi:\n"""${snapshotText.slice(0, 14000)}"""` }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};

  return {
    diagnosis: clean(String(p.diagnosis ?? "")).slice(0, 600) || "(brifing üretilemedi)",
    biggestLeaks: splitList(p.biggestLeaks),
    priorityMoves: splitList(p.priorityMoves),
    quickWins: splitList(p.quickWins),
    stopDoing: splitList(p.stopDoing),
    northStar: clean(String(p.northStar ?? "")).slice(0, 300),
  };
}
