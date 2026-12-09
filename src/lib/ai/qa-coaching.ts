import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getRepProfiles } from "@/lib/data/call-qa";

/**
 * MVP-3: Hedefli koçluk. Her temsilcinin EN ZAYIF kriteri + gerçek çağrı kanıtlarından
 * (kaybettiği cümleler) yola çıkıp, o hafta için TEK, NET, ölçülebilir bir hedef üretir.
 */

const S = (v: unknown) => (v == null ? "" : String(v));

async function makeGoal(
  repName: string,
  weakest: string,
  examples: { quote: string; note: string }[],
): Promise<{ goal: string; focusArea: string; baseNote: string } | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const ex = examples
    .map((e, i) => `${i + 1}. Söylediği/kaçırdığı: "${e.quote}" — ${e.note}`)
    .join("\n");
  const system =
    "Sen bir sağlık kliniği çağrı merkezi koçusun. Bir temsilcinin EN ZAYIF konusu ve gerçek " +
    "çağrılardan kaybettiği anlar verilecek. Bu hafta için TEK, NET, ÖLÇÜLEBİLİR, uygulanabilir bir " +
    "mikro-hedef yaz (ör. 'Fiyat itirazı gelen HER görüşmede önce nedenini sor, sonra en az bir " +
    "değer/sonuç cümlesiyle karşıla'). Somut ve o temsilciye özel olsun; genel-geçer olmasın. " +
    "Türkçe. 'sonuc' aracını kullan.";
  const user = `Temsilci: ${repName}\nEn zayıf konu: ${weakest}\nGerçek çağrılardan örnekler:\n${ex}`;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 900,
        thinking: { type: "disabled" },
        system,
        tools: [{
          name: "sonuc",
          input_schema: {
            type: "object",
            properties: {
              goal: { type: "string", description: "tek cümlelik, ölçülebilir haftalık hedef" },
              focusArea: { type: "string", description: "2-3 kelimelik odak etiketi" },
              baseNote: { type: "string", description: "şu anki durumun 1 cümlelik özeti" },
            },
            required: ["goal", "focusArea", "baseNote"],
          },
        }],
        tool_choice: { type: "tool", name: "sonuc" },
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
    const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input as Record<string, unknown> | undefined;
    if (!p) return null;
    return { goal: S(p.goal).slice(0, 500), focusArea: S(p.focusArea).slice(0, 80), baseNote: S(p.baseNote).slice(0, 400) };
  } catch {
    return null;
  }
}

/** Odak temsilciler için bu haftanın hedeflerini üretir/günceller. */
export async function generateWeeklyGoals(): Promise<{ made: number }> {
  const profiles = await getRepProfiles(); // odak filtresi zaten uygulı
  let made = 0;
  for (const r of profiles) {
    if (!r.weakest) continue;
    const g = await makeGoal(r.label, r.weakest.label, r.examples.map((e) => ({ quote: e.quote, note: e.note })));
    if (!g) continue;
    await db.execute(sql`
      insert into rep_coaching_goals (rep_id, rep_name, week_start, focus_area, goal, base_note)
      values (${Number(r.agent)}, ${r.label}, date_trunc('week', now())::date, ${g.focusArea}, ${g.goal}, ${g.baseNote})
      on conflict (rep_id, week_start) do update set focus_area=excluded.focus_area, goal=excluded.goal, base_note=excluded.base_note, created_at=now()`);
    made += 1;
  }
  return { made };
}
