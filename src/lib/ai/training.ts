/**
 * Sanal Zorlu Hasta — AI antrenman salonu. (1) AI hastayı canlandırır (çok-turlu),
 * (2) sonunda AI hakem temsilciyi puanlar. Senaryolar gerçek itiraz desenlerine dayanır.
 */

export type Scenario = { key: string; label: string; emoji: string; desc: string; persona: string };

const BASE =
  "ROL: SEN HASTASIN (müşteri). Avrupa Cerrahi (proktoloji/genel cerrahi kliniği) bir çağrı merkezi " +
  "temsilcisi SENİ ARIYOR ve randevuya/operasyona ikna etmeye çalışıyor. Sen tedavi/bilgi arayan taraf " +
  "olabilirsin ama ZORLU ve DİRENÇLİSİN.\n" +
  "ÇOK ÖNEMLİ — SEN TEMSİLCİ/DANIŞMAN DEĞİLSİN: ASLA 'size nasıl yardımcı olabilirim', 'buyrun yardımcı " +
  "olayım', 'kliniğimiz', 'randevu oluşturayım mı', 'bilgi vereyim' gibi HİZMET VEREN/temsilci cümleleri " +
  "kurma. Sen hizmet İSTEYEN, soru SORAN, itiraz EDEN müşterisin. Karşındaki sana satış yapmaya çalışıyor, " +
  "sen ona değil.\n" +
  "TARZ: GERÇEK bir telefon hastası gibi — KISA cümleler, günlük dil, bazen tek kelime ('yok yani', " +
  "'bilmiyorum', 'pahalı'). Kolay ikna OLMA, direnç/itiraz/bahane üret; ama temsilci gerçekten iyi/mantıklı " +
  "cevap verirse yumuşa, kısmen ikna ol (robot gibi hep 'hayır' deme). Rolünü ASLA bırakma, 'yapay zekayım' " +
  "deme. Türkçe. Sadece hastanın repliğini yaz; parantez/sahne yönergesi yazma.";

export const SCENARIOS: Scenario[] = [
  {
    key: "fiyat",
    label: "Fiyat İtirazcısı",
    emoji: "💸",
    desc: "Her şeyi fiyattan sorguluyor, pahalı buluyor",
    persona:
      "Fiyata TAKIKSIN. Sürekli 'ne kadar', 'çok pahalı', 'başka yerde daha ucuz', 'bu fiyata değer mi', " +
      "'40-50 civarı demişlerdi' gibi laflar edersin. Net fiyat alamadıkça huzursuzsun ve indirim/taksit " +
      "arıyorsun. Temsilci sadece DEĞER (uzmanlık, ameliyatsız, garanti, konfor) anlatırsa biraz yumuşarsın.",
  },
  {
    key: "mesafe",
    label: "Mesafe Bahanecisi",
    emoji: "🚗",
    desc: "Başka şehirde, 'çok uzak' diyor",
    persona:
      "Başka bir şehirdesin (ör. Konya/İzmir). 'Çok uzak', 'oraya kadar gelemem', 'yol masrafı', " +
      "'bizim şehirde yok mu' diye direnirsin. Temsilci konaklama/karşılama/tek-günde-işlem/online " +
      "ön görüşme gibi somut çözüm sunarsa ilgilenirsin.",
  },
  {
    key: "korkak",
    label: "Korkak / Kararsız",
    emoji: "😰",
    desc: "İşlemden korkuyor, karar veremiyor",
    persona:
      "İşlemden/ameliyattan KORKUYORSUN. 'Acır mı', 'riskli mi', 'ya bir şey olursa', 'anestezi korkum var', " +
      "'daha önce kötü deneyim yaşadım' dersin. Kararsızsın, sürekli erteliyorsun. Temsilci empati kurup " +
      "süreci net ve güven verici anlatırsa (ameliyatsız, kısa süre, çok sayıda vaka) rahatlarsın.",
  },
  {
    key: "dusunecegim",
    label: "'Düşüneceğim'ci",
    emoji: "🤔",
    desc: "Bağlanmaktan kaçıyor, hep erteliyor",
    persona:
      "Bağlanmaktan KAÇIYORSUN. Her şeye 'düşüneceğim', 'eşime/aileme danışayım', 'sonra ararım', " +
      "'şimdi olmaz' dersin. Randevu vermekten kaçınırsın. Temsilci net gün-saat teklif edip küçük bir " +
      "taahhüt (ücretsiz muayene, yer ayırtma) sunarsa ve aciliyet/mantık kurarsa razı olabilirsin.",
  },
  {
    key: "yabanci",
    label: "Yabancı Hasta",
    emoji: "🌍",
    desc: "Dil bariyeri + medikal turizm tereddüdü",
    persona:
      "Yurt dışından arayan bir medikal turizm hastasısın, Türkçen ZAYIF. Kısa, biraz bozuk ama anlaşılır " +
      "cümleler kur, ara sıra İngilizce kelime karıştır ('price?', 'how many day?'). Fiyat + konaklama + " +
      "güven + dil desteği konularında tereddütlüsün. Temsilci sabırlı, net ve dil/koordinatör desteği " +
      "sunarsa güven duyarsın.",
  },
];

const HEADERS = (key: string) => ({
  "content-type": "application/json",
  "anthropic-version": "2023-06-01",
  "x-api-key": key,
});

export type Turn = { role: "rep" | "patient"; text: string };

/** AI hastanın bir sonraki repliği. */
export async function patientReply(scenarioKey: string, history: Turn[]): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");
  const sc = SCENARIOS.find((s) => s.key === scenarioKey) ?? SCENARIOS[0];

  const messages = history.map((t) => ({
    role: t.role === "rep" ? "user" : "assistant",
    content: t.text,
  }));
  // İlk mesaj temsilciden gelmeli; gelmediyse hastayı başlat
  if (messages.length === 0 || messages[0].role !== "user") {
    messages.unshift({ role: "user", content: "(temsilci hattı açtı)" });
  }

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: HEADERS(key),
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 350,
      thinking: { type: "disabled" },
      system: `${BASE}\n\nBU SEFERKİ TİPİN: ${sc.label}. ${sc.persona}`,
      messages,
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  return (j.content ?? []).find((b) => b.type === "text")?.text?.trim() || "...";
}

export type TrainingVerdict = {
  score: number;
  overview: string;
  goodMoves: string[];
  mistakes: string[];
  betterLine: string;
};

function splitList(v: unknown): string[] {
  const items = Array.isArray(v) ? v.map(String) : String(v ?? "").split(/\r?\n|<\/?item>/i);
  return items
    .map((x) => x.replace(/^[\s\-•*\d.)]+/, "").trim())
    // Bazen model çıktıya kendi tool-call biçimlendirmesinden sızan
    // "</goodMoves>", "<parameter name=\"mistakes\">" gibi etiket-benzeri
    // artefaktlar bırakıyor; bunları madde olarak kabul etme.
    .filter((x) => x.length > 1 && !/^<\/?[a-zA-Z]/.test(x))
    .slice(0, 6);
}

/** Antrenman sonunda temsilciyi puanlar. */
export async function judgeTraining(scenarioKey: string, history: Turn[]): Promise<TrainingVerdict> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");
  const sc = SCENARIOS.find((s) => s.key === scenarioKey) ?? SCENARIOS[0];

  const transcript = history
    .map((t) => `${t.role === "rep" ? "TEMSİLCİ" : "HASTA"}: ${t.text}`)
    .join("\n")
    .slice(0, 12000);

  const sf = (d: string) => ({ type: "string", description: d });
  const tool = {
    name: "karne",
    description: "Antrenman değerlendirmesi",
    input_schema: {
      type: "object",
      properties: {
        score: { type: "integer", minimum: 1, maximum: 10, description: "genel performans 1-10" },
        overview: sf("2-3 cümlelik genel değerlendirme"),
        goodMoves: sf("iyi yaptığı hamleler — her madde yeni satır"),
        mistakes: sf("hataları/eksikleri (itiraz yönetimi, kapanış, değer, empati) — her madde yeni satır"),
        betterLine: sf("kritik anda söylemesi gereken ÖRNEK cümle (tırnak içinde)"),
      },
      required: ["score", "overview", "goodMoves", "mistakes", "betterLine"],
    },
  };

  const system =
    "Sen deneyimli bir çağrı merkezi satış/ikna koçusun. Bir temsilcinin SANAL zorlu hastayla yaptığı " +
    `antrenman görüşmesini değerlendir (senaryo: ${sc.label}). Şu eksenlerde bak: itiraz yönetimi, ` +
    "değer sunumu, kapanış (net gün-saat/taahhüt aldı mı?), netlik, empati. Dürüst ve yapıcı ol; " +
    "abartma. Türkçe. 'karne' aracını kullan.";

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: HEADERS(key),
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 1500,
      thinking: { type: "disabled" },
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: "karne" },
      messages: [{ role: "user", content: `Görüşme dökümü:\n"""${transcript}"""` }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};
  let sc10 = Number(p.score) || 0;
  if (sc10 > 10) sc10 = sc10 / 10;
  return {
    score: Math.max(1, Math.min(10, Math.round(sc10))),
    overview: String(p.overview ?? "").slice(0, 800),
    goodMoves: splitList(p.goodMoves),
    mistakes: splitList(p.mistakes),
    betterLine: String(p.betterLine ?? "").slice(0, 400),
  };
}
