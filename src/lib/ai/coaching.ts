/** Kapalı-döngü koçluk AI: (1) mikro-hedef üret, (2) gelişimi ölç. */

const HEADERS = (key: string) => ({
  "content-type": "application/json",
  "anthropic-version": "2023-06-01",
  "x-api-key": key,
});

async function callTool(
  system: string,
  user: string,
  props: Record<string, unknown>,
  required: string[],
): Promise<Record<string, unknown>> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: HEADERS(key),
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 1200,
      thinking: { type: "disabled" },
      system,
      tools: [{ name: "sonuc", input_schema: { type: "object", properties: props, required } }],
      tool_choice: { type: "tool", name: "sonuc" },
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  return (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};
}

export type CoachingGoal = { goal: string; focusArea: string; baseNote: string };

export async function makeCoachingGoal(
  repName: string,
  weaknesses: string[],
  coaching: string[],
): Promise<CoachingGoal> {
  const system =
    "Sen bir çağrı merkezi koçusun. Temsilcinin gelişim alanları ve koçluk notları verilecek. " +
    "Bunlardan EN ÖNEMLİ tek bir konuyu seç ve bu hafta için NET, ÖLÇÜLEBİLİR, tek cümlelik bir " +
    "mikro-hedef yaz (ör. 'Fiyat itirazı gelen her görüşmede en az bir değer/avantaj cümlesi kur'). " +
    "Türkçe. 'sonuc' aracını kullan.";
  const user = `Temsilci: ${repName}\nGelişim alanları:\n- ${weaknesses.join("\n- ")}\nKoçluk notları:\n- ${coaching.join("\n- ")}`;
  const p = await callTool(
    system,
    user,
    {
      goal: { type: "string", description: "tek cümlelik, ölçülebilir haftalık mikro-hedef" },
      focusArea: { type: "string", description: "2-3 kelimelik odak etiketi (ör. 'fiyat itirazı yönetimi')" },
      baseNote: { type: "string", description: "şu anki durumun 1 cümlelik özeti (başlangıç)" },
    },
    ["goal", "focusArea", "baseNote"],
  );
  return {
    goal: String(p.goal ?? "").slice(0, 400) || "(hedef üretilemedi)",
    focusArea: String(p.focusArea ?? "").slice(0, 80),
    baseNote: String(p.baseNote ?? "").slice(0, 400),
  };
}

export type CoachingMeasure = { score: number; verdict: "gelisti" | "ayni" | "geriledi"; note: string };

export async function measureCoaching(
  repName: string,
  goal: string,
  focusArea: string,
  summaries: string[],
): Promise<CoachingMeasure> {
  const system =
    "Sen bir çağrı merkezi koçusun. Bir temsilciye verilmiş haftalık hedef ve odak alanı var. " +
    "Temsilcinin SON görüşme özetleri verilecek. YALNIZCA bu odak alanına odaklan: temsilci hedefe " +
    "ne kadar uyuyor? 1-10 puan ver (10=hedefe tam uyum), bir cümlelik somut gözlem yaz ve " +
    "önceki döneme göre 'gelisti | ayni | geriledi' değerlendir. Uydurma. Türkçe. 'sonuc' aracını kullan.";
  const joined = summaries.map((s, i) => `${i + 1}. ${s}`).join("\n").slice(0, 16000);
  const user = `Temsilci: ${repName}\nHedef: ${goal}\nOdak: ${focusArea}\n\nSon görüşme özetleri:\n"""${joined}"""`;
  const p = await callTool(
    system,
    user,
    {
      score: { type: "integer", minimum: 1, maximum: 10, description: "odak alanına uyum puanı" },
      verdict: { type: "string", enum: ["gelisti", "ayni", "geriledi"], description: "önceki döneme göre" },
      note: { type: "string", description: "1-2 cümlelik somut gözlem" },
    },
    ["score", "verdict", "note"],
  );
  let sc = Number(p.score) || 0;
  if (sc > 10) sc = sc / 10;
  const v = String(p.verdict ?? "ayni");
  return {
    score: Math.max(1, Math.min(10, Math.round(sc))),
    verdict: (v === "gelisti" || v === "geriledi" ? v : "ayni") as CoachingMeasure["verdict"],
    note: String(p.note ?? "").slice(0, 500),
  };
}
