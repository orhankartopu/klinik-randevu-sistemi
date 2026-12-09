/**
 * Temsilci DERİN performans karnesi — son dönem çağrı AI özetlerinden Claude ile
 * kişilik/iletişim tarzı, çalışma şekli, ikna kabiliyeti + alt-puanlar çıkarır.
 * Puan, temsilcinin EKİP İÇİ OBJEKTİF DURUŞUNA çıpalanır (mutlak 1-10 sorulunca
 * model herkese ~7 veriyordu); rubrik + kıyas ile puanlar ayrışır.
 */

export type RepEvaluation = {
  score: number; // 1-10 genel
  scoreIletisim: number;
  scoreBilgi: number;
  scoreIkna: number;
  overview: string;
  personality: string;
  workingStyle: string;
  persuasion: string;
  strengths: string[];
  weaknesses: string[];
  coaching: string[];
};

function num(v: unknown, def = 5): number {
  let n = Number(v);
  if (!Number.isFinite(n)) return def;
  if (n > 10) n = n / 10; // model bazen 0-100 döndürüyor
  return Math.max(1, Math.min(10, Math.round(n)));
}

function splitList(v: unknown): string[] {
  const items = Array.isArray(v)
    ? v.map((x) => String(x))
    : String(v ?? "").split(/\r?\n|<\/?item>|(?:^|\s)[•]\s/i);
  return items
    .map((x) => x.replace(/^[\s\-•*•\d.)]+/, "").replace(/<\/?[a-z][^>]*>/gi, "").trim())
    .filter((x) => x.length > 1)
    .slice(0, 8);
}

/**
 * Model bazen alanları ayrı JSON yerine tek alana <parameter name="X">..</X> etiketleriyle
 * döküyor (11 alanlı tool + uzun çıktı). Bir alanı güvenle çıkar: (1) doğrudan alan temizse onu,
 * (2) içinde etiket varsa ilk '<' öncesini, (3) alan boşsa blob'dan açılış etiketiyle.
 */
function cleanField(p: Record<string, unknown>, name: string): string {
  const direct = String(p[name] ?? "");
  if (direct && !direct.includes("<")) return direct.trim();
  if (direct.includes("<")) {
    const before = direct.split("<")[0].trim();
    if (before) return before;
  }
  const blob = ["overview", "personality", "workingStyle", "persuasion", "strengths", "weaknesses", "coaching"]
    .map((f) => String(p[f] ?? "")).join("\n");
  const m = blob.match(new RegExp(`<(?:parameter\\s+name=")?${name}"?\\s*>\\s*([\\s\\S]*?)\\s*<\\/`, "i"));
  return m ? m[1].trim() : "";
}

export async function evaluateRep(
  repName: string,
  summaries: string[],
  periodLabel = "son 1 ay",
  objectiveContext = "",
): Promise<RepEvaluation> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen deneyimli bir çağrı merkezi kalite/koçluk uzmanı ve iletişim analistisin. " +
    "Sana bir müşteri temsilcisinin " + periodLabel + " telefon görüşmelerinin AI özetleri ve " +
    "EKİP İÇİ OBJEKTİF DURUŞU verilecek. Derin, DÜRÜST ve somut bir performans karnesi çıkar.\n" +
    "PUANLAMA (çok önemli):\n" +
    "• Notu, temsilcinin (a) kendi iş türündeki çağrı KALİTESİ ve (b) verilen OBJEKTİF ekip-içi duruşu " +
    "(operasyon/geliş/hasta sıralaması) ile birlikte ver. Objektif duruş birincil çıpadır.\n" +
    "• TÜM 1-10 aralığını kullan; HERKESE 7 VERME, ayrıştır. Çıpalar: 9-10 ekip lideri/istisnai · " +
    "7-8 güçlü/güvenilir · 5-6 ortalama, belirgin gelişim alanı · 3-4 zayıf · 1-2 yetersiz. " +
    "Ekip sıralamasında üstlerde olan yüksek, gerilerde olan düşük almalı.\n" +
    "• Her temsilci farklı iş yapar (kimi satış/danışma, kimi randevu teyidi/hatırlatma); " +
    "teyitçiyi netlik/doğruluk/ton/katılım teyidinden, satışçıyı ikna/itiraz yönetimi/kapanıştan değerlendir. " +
    "İş türü farkı NOTU DÜŞÜRME gerekçesi değildir; kişiyi kendi işinde ne kadar iyi olduğuna göre puanla.\n" +
    "TÜM alanları doldur, hiçbirini boş bırakma; liste alanlarında her maddeyi yeni satıra yaz, en az 2-3 madde. " +
    "Uydurma; yalnızca özetlerden ve objektif duruştan çıkarım yap. Türkçe. 'karne' aracını kullan. " +
    "ÇOK ÖNEMLİ BİÇİM KURALI: Her bilgiyi 'karne' aracının KENDİ AYRI alanına yaz. Bir alanın içine " +
    "ASLA <etiket>, </etiket> veya <parameter name=...> yazma; alanları birbirine karıştırma. Her alan sade düz metindir.";

  const joined = summaries.map((s, i) => `${i + 1}. ${s}`).join("\n").slice(0, 22000);
  const user =
    `Temsilci: ${repName}\n` +
    (objectiveContext ? `\n${objectiveContext}\n` : "") +
    `\nİncelenecek görüşme özeti sayısı: ${summaries.length}\n\nÖzetler:\n"""${joined}"""`;

  const strField = (d: string) => ({ type: "string", description: d });
  const tool = {
    name: "karne",
    description: "Temsilci derin performans karnesi",
    input_schema: {
      type: "object",
      properties: {
        score: { type: "integer", minimum: 1, maximum: 10, description: "1-10 genel — ekip-içi objektif duruşa çıpalı" },
        scoreIletisim: { type: "integer", minimum: 1, maximum: 10, description: "iletişim/nezaket puanı" },
        scoreBilgi: { type: "integer", minimum: 1, maximum: 10, description: "bilgi doğruluğu puanı" },
        scoreIkna: { type: "integer", minimum: 1, maximum: 10, description: "ikna/kapanış puanı" },
        overview: strField("2-4 cümlelik genel değerlendirme"),
        personality: strField("kişilik ve iletişim tarzı analizi (2-3 cümle)"),
        workingStyle: strField("çalışma şekli: ne tür çağrılar, tempo, yaklaşım (2-3 cümle)"),
        persuasion: strField("hasta ikna kabiliyeti analizi (2-3 cümle)"),
        strengths: strField("güçlü yönler — her madde YENİ SATIRDA, en az 2"),
        weaknesses: strField("geliştirilecek yönler — her madde YENİ SATIRDA, en az 2"),
        coaching: strField("somut koçluk önerileri — her madde YENİ SATIRDA, en az 2"),
      },
      required: [
        "score", "scoreIletisim", "scoreBilgi", "scoreIkna",
        "overview", "personality", "workingStyle", "persuasion",
        "strengths", "weaknesses", "coaching",
      ],
    },
  };

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 8000,
      thinking: { type: "disabled" },
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: "karne" },
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};

  return {
    score: num(p.score),
    scoreIletisim: num(p.scoreIletisim),
    scoreBilgi: num(p.scoreBilgi),
    scoreIkna: num(p.scoreIkna),
    overview: cleanField(p, "overview").slice(0, 1500) || "(değerlendirme üretilemedi)",
    personality: cleanField(p, "personality").slice(0, 1000),
    workingStyle: cleanField(p, "workingStyle").slice(0, 1000),
    persuasion: cleanField(p, "persuasion").slice(0, 1000),
    strengths: splitList(cleanField(p, "strengths")),
    weaknesses: splitList(cleanField(p, "weaknesses")),
    coaching: splitList(cleanField(p, "coaching")),
  };
}
