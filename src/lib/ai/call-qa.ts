import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * MVP-1 AI QA Karnesi: her transkriptli çağrıyı kliniğe özel 6 kriterle puanlar.
 * Kriter başına 1-5 + çağrıdan birebir kanıt cümlesi + kısa not; tek cümle koçluk çıkarımı.
 */

export const QA_CRITERIA = [
  { key: "acilis", label: "Açılış & empati" },
  { key: "kesif", label: "İhtiyaç/şikayet keşfi" },
  { key: "deger", label: "Değer & güven anlatımı" },
  { key: "itiraz", label: "Fiyat & itiraz yönetimi" },
  { key: "kapanis", label: "Randevu kapatma / net adım" },
  { key: "teyit", label: "Teyit & takip" },
] as const;
export type QaKey = (typeof QA_CRITERIA)[number]["key"];

const RUBRIC = `Kriterler (her biri 1-5; konuşmada geçmiyorsa 0=uygulanamaz):
- acilis (Açılış & empati): selamlama, kendini/klinigi tanıtma, ismiyle hitap, hastanın derdini anlama tonu.
- kesif (İhtiyaç/şikayet keşfi): doğru sorularla şikayeti/beklentiyi anlama, dinleme, aciliyet tespiti.
- deger (Değer & güven): neden bu klinik/doktor, uzmanlık/sonuç/güven verme; fiyatı değere bağlama.
- itiraz (Fiyat & itiraz yönetimi): fiyatı net ve çerçeveli verme, "pahalı/düşüneyim/başka yer" itirazını değere çevirme, kaçınmama.
- kapanis (Randevu kapatma / net adım): net teklif, somut tarih/saat önerme, randevuyu bağlama, muallakta bırakmama.
- teyit (Teyit & takip): randevu/bilgiyi özetleyip teyit, takip sözü, kanal (WhatsApp/tel) netliği.
Seviye çıpası: 5=örnek düzey, tam uyguladı; 4=iyi, küçük eksik; 3=orta, kısmen; 2=zayıf, çoğunu kaçırdı; 1=hiç/yanlış.`;

type Crit = { score: number; quote: string; note: string };
export type QaResult = {
  relevant: boolean;
  criteria: Record<QaKey, Crit>;
  overall: number; // 0-100
  takeaway: string;
  summary: string;
};

function rows(res: unknown): Record<string, unknown>[] {
  return ((res as { rows?: Record<string, unknown>[] }).rows) ?? [];
}
const S = (v: unknown) => (v == null ? "" : String(v));

async function scoreTranscript(transcript: string, meta: { agent: string; direction: string }): Promise<QaResult | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const clip = transcript.slice(0, 7000);

  const system =
    "Sen bir sağlık kliniği çağrı merkezi KALİTE DEĞERLENDİRME uzmanısın (proktoloji/genel cerrahi randevu hattı). " +
    "Sana bir çağrının transkripti verilecek. Temsilcinin performansını AŞAĞIDAKİ 6 kriterle 1-5 puanla. " +
    "Her kriter için transkriptten TEMSİLCİNİN söylediği BİREBİR kısa bir kanıt cümlesi (quote) ve tek cümle not yaz. " +
    "SADECE yeni hasta kazanımı/satış-randevu görüşmelerini puanla. Şu çağrılarda relevant=FALSE ver (koçluğa girmez): " +
    "TEYİT/HATIRLATMA/ONAY çağrıları (mevcut bir randevuyu teyit etme, 'yarın saat X'te bekliyoruz', 'randevunuzu hatırlatmak için aradım', geldi/gelmeyecek teyidi), " +
    "kontrol/pansuman hatırlatma, yol tarifi, yanlış/iç arama, sadece bilgi verme. " +
    "Adil ve somut ol; abartma. Türkçe. 'karne' aracını kullan.\n\n" + RUBRIC;
  const user = `Temsilci dahili: ${meta.agent} · yön: ${meta.direction}\n\nTRANSKRİPT:\n${clip}`;

  const critProp = {
    type: "object",
    properties: { score: { type: "number" }, quote: { type: "string" }, note: { type: "string" } },
    required: ["score", "quote", "note"],
  };
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 1600,
        thinking: { type: "disabled" },
        system,
        tools: [{
          name: "karne",
          input_schema: {
            type: "object",
            properties: {
              relevant: { type: "boolean" },
              summary: { type: "string", description: "çağrının 1 cümle özeti" },
              takeaway: { type: "string", description: "temsilciye tek cümle, somut koçluk çıkarımı" },
              acilis: critProp, kesif: critProp, deger: critProp, itiraz: critProp, kapanis: critProp, teyit: critProp,
            },
            required: ["relevant", "summary", "takeaway", "acilis", "kesif", "deger", "itiraz", "kapanis", "teyit"],
          },
        }],
        tool_choice: { type: "tool", name: "karne" },
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
    const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input as Record<string, unknown> | undefined;
    if (!p) return null;

    const criteria = {} as Record<QaKey, Crit>;
    let sum = 0, n = 0;
    for (const { key: k } of QA_CRITERIA) {
      const c = (p[k] ?? {}) as Record<string, unknown>;
      const score = Math.max(0, Math.min(5, Math.round(Number(c.score) || 0)));
      criteria[k] = { score, quote: S(c.quote).slice(0, 400), note: S(c.note).slice(0, 300) };
      if (score > 0) { sum += score; n += 1; }
    }
    const overall = n ? Math.round((sum / n) * 20) : 0;
    return {
      relevant: Boolean(p.relevant),
      criteria, overall,
      takeaway: S(p.takeaway).slice(0, 500),
      summary: S(p.summary).slice(0, 500),
    };
  } catch {
    return null;
  }
}

/** Puanlanmamış transkriptli çağrıları sırayla puanla (en yeni önce). Puanlanan sayıyı döner. */
export async function scoreUnscored(limit = 20): Promise<{ scored: number; failed: number }> {
  const lim = Math.max(1, Math.min(100, Math.floor(limit)));
  const cands = rows(await db.execute(sql`
    select cl.id, cl.agent_name, cl.patient_id, cl.started_at, cl.direction, cl.transcript
    from call_logs cl
    left join call_qa_scores q on q.call_log_id = cl.id
    where cl.transcript is not null and cl.transcript <> '' and q.id is null
    order by cl.started_at desc nulls last
    limit ${lim}`));

  let scored = 0, failed = 0;
  for (const r of cands) {
    const id = Number(r.id);
    const result = await scoreTranscript(S(r.transcript), { agent: S(r.agent_name), direction: S(r.direction) });
    if (!result) { failed += 1; continue; }
    await db.execute(sql`
      insert into call_qa_scores (call_log_id, agent_name, patient_id, started_at, relevant, overall, scores, evidence, takeaway, summary, model)
      values (${id}, ${S(r.agent_name) || null}, ${r.patient_id ?? null}, ${r.started_at ?? null},
              ${result.relevant}, ${result.overall},
              ${JSON.stringify(Object.fromEntries(QA_CRITERIA.map((c) => [c.key, result.criteria[c.key].score])))},
              ${JSON.stringify(Object.fromEntries(QA_CRITERIA.map((c) => [c.key, { quote: result.criteria[c.key].quote, note: result.criteria[c.key].note }])))},
              ${result.takeaway}, ${result.summary}, ${"claude-sonnet-5"})
      on conflict (call_log_id) do nothing`);
    scored += 1;
  }
  return { scored, failed };
}

/* ============== İKNA ÇABASI DENETİMİ (order-taker panzehiri) ============== */
// "Kapattın mı?" değil "denedin mi?" — pasifliği baskı yapmadan görünür kılar.
// Araştırma: müşterilerin %60'ı 4 hayır der, temsilcilerin %92'si 4 hayırda pes eder.

type EffortResult = {
  caba: number; // 0-100 ikna çabası
  erkenPes: boolean; erkenPesNeden: string;
  etikIhlal: boolean; etikNot: string;
  detay: Record<string, unknown>;
  kanit: string; ozet: string;
};

async function scoreEffortOne(transcript: string): Promise<EffortResult | null> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const clip = transcript.slice(0, 7000);
  const system =
    "Sen bir çağrı merkezi İKNA ÇABASI denetçisisin (sağlık kliniği randevu hattı). Amacın: temsilci hastayı ikna " +
    "etmek için GERÇEKTEN çabaladı mı, yoksa 'order-taker' gibi ilk itirazda/hayırda kolayca pes mi etti onu ölçmek. " +
    "SATIŞ/randevu sonucu ne olursa olsun ÇABAYI puanla (kapattın mı değil, denedin mi). Transkriptteki SOMUT kanıta " +
    "dayan. ETİK: sağlıkta agresif satış YANLIŞ — sahte aciliyet ('son yer'), korku dili, net 'hayır'a rağmen taciz, " +
    "fiyatı gizleyip randevuya kilitleme = etik ihlal (işaretle, çabayı meşrulaştırma). Türkçe. 'caba' aracını kullan.";
  const user = `TRANSKRİPT:\n${clip}`;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 1200,
        thinking: { type: "disabled" },
        system,
        tools: [{
          name: "caba",
          input_schema: {
            type: "object",
            properties: {
              caba: { type: "number", description: "0-100 ikna çabası puanı" },
              erken_pes: { type: "boolean", description: "çözülmemiş itiraz + belirsiz kapanış + tek turda vazgeçme birlikte ise true" },
              erken_pes_neden: { type: "string" },
              etik_ihlal: { type: "boolean", description: "baskı/korku/sahte aciliyet/fiyat gizleme varsa true" },
              etik_not: { type: "string" },
              detay: {
                type: "object",
                properties: {
                  itiraz_geldi: { type: "boolean" },
                  netlestirici_soru: { type: "boolean", description: "itiraz sonrası nedenini sordu mu" },
                  deger_cumlesi: { type: "boolean", description: "itiraz sonrası değer/fayda cümlesi kurdu mu" },
                  alternatif_onerdi: { type: "boolean", description: "saat/taksit/önce muayene gibi alternatif" },
                  kapatma_denedi: { type: "boolean", description: "randevuyu/sonraki adımı açıkça istedi mi" },
                  kac_deneme: { type: "number", description: "ilk hayırdan sonra kaç ikna denemesi (0=hiç)" },
                  somut_sonraki_adim: { type: "boolean", description: "net tarih/saat/geri arama taahhüdü ile bitti mi" },
                },
                required: ["itiraz_geldi", "netlestirici_soru", "deger_cumlesi", "alternatif_onerdi", "kapatma_denedi", "kac_deneme", "somut_sonraki_adim"],
              },
              kanit: { type: "string", description: "transkriptten birebir kısa alıntı" },
              ozet: { type: "string", description: "tek cümle" },
            },
            required: ["caba", "erken_pes", "etik_ihlal", "detay", "kanit", "ozet"],
          },
        }],
        tool_choice: { type: "tool", name: "caba" },
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
    const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input as Record<string, unknown> | undefined;
    if (!p) return null;
    return {
      caba: Math.max(0, Math.min(100, Math.round(Number(p.caba) || 0))),
      erkenPes: Boolean(p.erken_pes), erkenPesNeden: S(p.erken_pes_neden),
      etikIhlal: Boolean(p.etik_ihlal), etikNot: S(p.etik_not),
      detay: (p.detay ?? {}) as Record<string, unknown>,
      kanit: S(p.kanit).slice(0, 400), ozet: S(p.ozet).slice(0, 400),
    };
  } catch {
    return null;
  }
}

/** Puanlanmış (relevant) çağrılardan çaba ölçümü olmayanları işle. */
export async function scoreEffort(limit = 20): Promise<{ scored: number; failed: number }> {
  const lim = Math.max(1, Math.min(100, Math.floor(limit)));
  const cands = rows(await db.execute(sql`
    select q.id, cl.transcript
    from call_qa_scores q join call_logs cl on cl.id = q.call_log_id
    where q.relevant and q.caba is null and cl.transcript is not null and cl.transcript <> ''
    order by q.started_at desc nulls last
    limit ${lim}`));
  let scored = 0, failed = 0;
  for (const r of cands) {
    const e = await scoreEffortOne(S(r.transcript));
    if (!e) { failed += 1; continue; }
    await db.execute(sql`
      update call_qa_scores set caba=${e.caba}, erken_pes=${e.erkenPes}, etik_ihlal=${e.etikIhlal},
        caba_detay=${JSON.stringify({ detay: e.detay, erken_pes_neden: e.erkenPesNeden, etik_not: e.etikNot, kanit: e.kanit, ozet: e.ozet })}
      where id=${Number(r.id)}`);
    scored += 1;
  }
  return { scored, failed };
}
