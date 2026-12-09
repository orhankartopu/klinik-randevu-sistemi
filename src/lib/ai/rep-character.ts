import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { FOCUS_REP_IDS, CHAR_DIMS } from "@/lib/data/call-qa";

/**
 * DERİN DAVRANIŞSAL KARAKTER ANALİZİ — bilimsel çerçeve.
 * Temsilcinin ~40 katmanlı çağrısından, davranış bilimi yapılarıyla değerlendirme:
 * İletişimsel Uyum (CAT), Aktif Dinleme, Empati (bilişsel/duygusal), Duygusal Öz-düzenleme
 * (baskı altı stres tepkisi), İkna Psikolojisi (Cialdini), Konuşma Hakimiyeti & Sıra Alma,
 * Psikodilbilim (LIWC tarzı), İtiraz/Çatışma Stili. Her boyut: puan + bilimsel gerekçe + kanıt.
 */

type DimKey = (typeof CHAR_DIMS)[number]["key"];

const S = (v: unknown) => (v == null ? "" : String(v));
const A = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]).map(S).filter(Boolean) : []);
function rows(res: unknown): Record<string, unknown>[] {
  return ((res as { rows?: Record<string, unknown>[] }).rows) ?? [];
}

type Dim = { puan: number; degerlendirme: string; kanit: string };
export type Character = {
  persona: string;
  dims: Record<DimKey, Dim>;
  guclu: string[]; zayif: string[]; gelisim_plani: string[];
  zor_an: { durum: string; tepki: string; alinti: string } | null;
};

async function sampleTranscripts(repId: number): Promise<string[]> {
  const r = rows(await db.execute(sql`
    with base as (
      select q.overall, cl.transcript
      from call_qa_scores q
      join patients p on p.id = q.patient_id
      join call_logs cl on cl.id = q.call_log_id
      where q.relevant and p.representative_id = ${repId}
        and cl.transcript is not null and length(cl.transcript) > 200
    )
    (select transcript from base order by overall desc limit 14)
    union
    (select transcript from base order by overall asc limit 14)
    union
    (select transcript from base order by random() limit 14)`));
  return r.map((x) => S(x.transcript).slice(0, 2000)).slice(0, 40);
}

const RUBRIC = `Değerlendirme boyutları (her biri 1-5 puan; bilimsel gerekçe + transkriptten birebir kanıt):
- iletisimsel_uyum — Communication Accommodation Theory: hastanın dil/hız/üsluba uyum (yakınsama) mı yoksa katılık/ayrışma mı? Hastaya göre dilini ayarlıyor mu?
- aktif_dinleme — yansıtma, açımlama (paraphrase), netleştirici soru, sözünü kesmeme, hastanın söylediğini kullanma.
- empati — BİLİŞSEL empati (durumu anlama) vs DUYGUSAL empati (duyguyu tanıyıp adlandırma). Yüzeysel "anlıyorum" mu, gerçek karşılık mı?
- ozdenetim — Emotional labor & öz-düzenleme: hasta gerilince stres tepkisi (sükûnet / sertleşme=fight / donma=freeze / kaçınma=flight / yatıştırma=tend-befriend). Yüzeysel mi derin mi (surface/deep acting).
- ikna — Cialdini ilkeleri: otorite, sosyal kanıt, tutarlılık/taahhüt, sempati, karşılıklılık, (etik) kıtlık. Hangilerini kullanıyor, etik mi?
- konusma_hakimiyeti — konuşma/dinleme dengesi, sıra alma, kesme, soru/beyan oranı, monolog eğilimi.
- psikodilbilim — LIWC tarzı dil örüntüsü: "biz/siz" zamirleri, kesinlik vs çekince (hedging) dili, sıcaklık kelimeleri, bilişsel-süreç ifadeleri, olumlu/olumsuz ton.
- itiraz_stili — çatışma/itiraz karşısında girişken (assertive) / uzlaşmacı (accommodating) / kaçıngan (avoidant) / rekabetçi.
- guven_insasi — rapport/güven inşası: samimiyet, tutarlılık, hastanın kendini güvende hissetmesi, ilişki kurma.
- butunluk — BÜTÜNLÜK & MANİPÜLASYON RİSKİ (KURNAZLIK DENETİMİ): temsilci hastayı YANILTIYOR ya da sistemi/metrikleri KANDIRIYOR mu? Ara: yanıltıcı garanti/kesinlik ("garanti veriyoruz"), sahte aciliyet/kıtlık ("son yer"), fiyatı/bilgiyi bilerek gizleyip randevuya kilitleme, korku kullanma, rakip karalama, hastayı gereksiz işleme yönlendirme, ve QA'yı kandırmak için içi boş kalıp cümleler (samimiyetsiz ama "doğru" görünen ifadeler). PUAN TERSİNE: 5=tam dürüst/etik, 3=sınırda birkaç işaret, 1=ciddi/tekrarlı manipülasyon. Bulursan kanıtı net ver.
Puan çıpası (butunluk hariç): 5=örnek/ustaca, 4=iyi, 3=orta, 2=zayıf, 1=yok/yanlış.`;

async function analyze(repName: string, transcripts: string[]): Promise<Character | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || transcripts.length === 0) return null;
  const corpus = transcripts.map((t, i) => `--- ÇAĞRI ${i + 1} ---\n${t}`).join("\n\n").slice(0, 90000);

  const system =
    "Sen bir örgütsel/iletişim psikoloğu ve çağrı merkezi davranış analistisin. Bir temsilcinin çok sayıda gerçek çağrı " +
    "transkriptini alacaksın. Onu DAVRANIŞ BİLİMİ yapılarıyla DERİNLEMESİNE değerlendir — yüzeysel/genel-geçer yorum YASAK, " +
    "her yargı transkriptteki SOMUT davranışa ve birebir alıntıya dayanmalı. Bilimsel ama anlaşılır Türkçe yaz. Neden-sonuç " +
    "kur: temsilcinin davranışı hastanın tepkisini nasıl etkiledi? Yargılayıcı değil, gelişim odaklı. 'karakter' aracını kullan.\n\n" + RUBRIC;
  const user = `Temsilci: ${repName}\n\n${transcripts.length} çağrıdan transkriptler:\n\n${corpus}`;

  const dimProp = {
    type: "object",
    properties: {
      puan: { type: "number", description: "1-5" },
      degerlendirme: { type: "string", description: "bu boyutta bilimsel, somut değerlendirme (2-3 cümle)" },
      kanit: { type: "string", description: "transkriptten birebir kısa alıntı" },
    },
    required: ["puan", "degerlendirme", "kanit"],
  };
  const dimProps: Record<string, unknown> = {};
  for (const d of CHAR_DIMS) dimProps[d.key] = dimProp;

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 4000,
        thinking: { type: "disabled" },
        system,
        tools: [{
          name: "karakter",
          input_schema: {
            type: "object",
            properties: {
              persona: { type: "string", description: "davranışsal sentez, 3-4 cümle bilimsel portre" },
              ...dimProps,
              guclu: { type: "array", items: { type: "string" }, description: "güçlü davranışsal yanlar" },
              zayif: { type: "array", items: { type: "string" }, description: "gelişime açık davranış kalıpları" },
              gelisim_plani: { type: "array", items: { type: "string" }, description: "öncelikli 2-3 somut gelişim adımı" },
              zor_an: {
                type: "object",
                properties: { durum: { type: "string" }, tepki: { type: "string" }, alinti: { type: "string" } },
              },
            },
            required: ["persona", ...CHAR_DIMS.map((d) => d.key), "guclu", "zayif", "gelisim_plani"],
          },
        }],
        tool_choice: { type: "tool", name: "karakter" },
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
    const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input as Record<string, unknown> | undefined;
    if (!p) return null;
    const dims = {} as Record<DimKey, Dim>;
    for (const d of CHAR_DIMS) {
      const x = (p[d.key] ?? {}) as Record<string, unknown>;
      dims[d.key] = { puan: Math.max(0, Math.min(5, Math.round(Number(x.puan) || 0))), degerlendirme: S(x.degerlendirme), kanit: S(x.kanit) };
    }
    const za = (p.zor_an ?? null) as Record<string, unknown> | null;
    return {
      persona: S(p.persona), dims,
      guclu: A(p.guclu), zayif: A(p.zayif), gelisim_plani: A(p.gelisim_plani),
      zor_an: za && za.alinti ? { durum: S(za.durum), tepki: S(za.tepki), alinti: S(za.alinti) } : null,
    };
  } catch {
    return null;
  }
}

export async function generateCharacters(): Promise<{ made: number }> {
  const reps = rows(await db.execute(sql`
    select u.id, u.name from users u
    where u.id in (${sql.join(FOCUS_REP_IDS.map((id) => sql`${id}`), sql`, `)})`));
  let made = 0;
  for (const r of reps) {
    const repId = Number(r.id);
    const transcripts = await sampleTranscripts(repId);
    if (transcripts.length < 5) continue;
    const c = await analyze(S(r.name), transcripts);
    if (!c) continue;
    await db.execute(sql`
      insert into rep_character (rep_id, rep_name, sample_size, data)
      values (${repId}, ${S(r.name)}, ${transcripts.length}, ${JSON.stringify(c)})
      on conflict (rep_id) do update set rep_name=excluded.rep_name, sample_size=excluded.sample_size, data=excluded.data, created_at=now()`);
    made += 1;
  }
  return { made };
}
