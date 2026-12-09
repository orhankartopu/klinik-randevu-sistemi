"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */

import { sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { isPlatformScope } from "@/lib/tenant";
import { db } from "@/lib/db";
import { logActivity } from "@/lib/log";
import { getAdvisorContext } from "@/lib/data/advisor-context";
import { SCHEMA_DOC } from "@/lib/ai/text-to-sql";
import { guardSql } from "@/lib/ai/ai-sql-guard";
import { runReadOnlyQuery, maskPiiForLlm } from "@/lib/db/ro";
import { addRecall } from "@/lib/actions/patients";
import { addToWaitlist } from "@/lib/actions/waitlist";

export type AdvisorTurn = { role: "user" | "assistant"; text: string };
export type ProposedAction =
  | { kind: "recall"; patientId: number; patientName: string; tarih: string; not?: string; label: string }
  | { kind: "waitlist"; patientId: number; patientName: string; tip: string; not?: string; label: string };
export type AdvisorReply = { ok: boolean; text: string; audio?: string; actions?: ProposedAction[]; error?: string };

/**
 * Sesli İş Danışmanı — GERÇEK veriyle konuşur, canlı SQL sorgular, önerdiği aksiyonları (onayla) uygular,
 * öncelikleri hatırlar. Ses: OpenAI neural TTS. Dinleme: gpt-4o-transcribe. Süperadmin/admin.
 */

async function synthesize(text: string): Promise<string | undefined> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return undefined;
  try {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: "coral",
        input: text.slice(0, 1500),
        response_format: "mp3",
        instructions:
          "Doğal, sıcak ve samimi bir Türk iş danışmanı gibi konuş. Akıcı, günlük Türkçe. " +
          "Sayıları ve yüzdeleri Türkçe kelimelerle, doğru telaffuzla oku (ör. %6,2 → 'yüzde altı virgül iki'). Aceleci olma, net konuş.",
      }),
    });
    if (!res.ok) return undefined;
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:audio/mp3;base64,${buf.toString("base64")}`;
  } catch {
    return undefined;
  }
}

/** Mikrofon sesini (base64) OpenAI gpt-4o-transcribe ile doğru Türkçe yazıya çevirir. */
export async function transcribeAudio(base64: string, mime = "audio/webm"): Promise<{ ok: boolean; text?: string; error?: string }> {
  await requireAdmin();
  const key = process.env.OPENAI_API_KEY;
  if (!key) return { ok: false, error: "OPENAI_API_KEY yok." };
  try {
    const b64 = base64.includes("base64,") ? base64.slice(base64.indexOf("base64,") + 7) : base64;
    const buf = Buffer.from(b64, "base64");
    if (buf.length < 800) return { ok: false, error: "Ses çok kısa." };
    const fd = new FormData();
    fd.append("file", new Blob([buf], { type: mime }), "audio.webm");
    fd.append("model", "gpt-4o-transcribe");
    fd.append("language", "tr");
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: fd,
    });
    if (!res.ok) return { ok: false, error: `STT ${res.status}` };
    const j = (await res.json()) as { text?: string };
    return { ok: true, text: (j.text ?? "").trim() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "hata" };
  }
}

/** Claude'un SQL'ini guard'dan geçirip salt-okunur çalıştırır, PII maskeleyip kompakt döndürür. */
async function runAdvisorSql(rawSql: string, tenantScope: string): Promise<string> {
  const g = guardSql(rawSql);
  if (!g.ok) return `SORGU REDDEDİLDİ: ${g.reason}. Farklı, güvenli bir SELECT dene.`;
  try {
    const raw = await runReadOnlyQuery(g.sql, tenantScope);
    const masked = maskPiiForLlm(raw);
    return JSON.stringify({ columns: masked.columns, rows: masked.rows.slice(0, 40), rowCount: masked.rowCount, truncated: masked.truncated || masked.rows.length > 40 });
  } catch (e) {
    return `SORGU HATASI: ${e instanceof Error ? e.message : "bilinmeyen"}. Sorguyu düzelt.`;
  }
}

/** Hasta adı/telefonuyla arar (aksiyon için gereken hasta id'sini bulmak). Sahip kendi hastalarını görür. */
async function findPatient(query: string): Promise<string> {
  const q = query.trim();
  if (q.length < 2) return "Arama çok kısa.";
  try {
    const digits = q.replace(/\D/g, "");
    const rows = (await db.execute(sql`
      select id, full_name, phone, city
      from patients
      where full_name ilike ${"%" + q + "%"}
         ${digits.length >= 4 ? sql`or phone like ${"%" + digits + "%"}` : sql``}
      order by created_at desc nulls last
      limit 8
    `) as unknown as { rows: Record<string, unknown>[] }).rows;
    if (!rows.length) return "Eşleşen hasta yok.";
    return JSON.stringify(rows);
  } catch (e) {
    return `Arama hatası: ${e instanceof Error ? e.message : "?"}`;
  }
}

async function patientName(id: number): Promise<string> {
  try {
    const r = (await db.execute(sql`select full_name from patients where id=${id}`) as unknown as { rows: { full_name: string }[] }).rows;
    return r[0]?.full_name ?? `#${id}`;
  } catch { return `#${id}`; }
}

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: any }
  | { type: "tool_result"; tool_use_id: string; content: string };

const TOOLS = [
  { name: "sorgula", description: "Kliniğin veritabanında güvenli salt-okunur tek PostgreSQL SELECT çalıştırır. Aylık/geçmiş/dönemsel/trend/temsilci/doktor/tedavi/reklam/çağrı/oran gibi özette OLMAYAN her sayı için kullan.",
    input_schema: { type: "object" as const, properties: { sql: { type: "string", description: "Tek SELECT (WITH/CTE serbest), LIMIT ekle." } }, required: ["sql"] } },
  { name: "hasta_bul", description: "Hasta adı veya telefonuyla arar; aksiyon (tekrar ara / bekleme) önermek için hasta id'sini bulmak amacıyla kullan.",
    input_schema: { type: "object" as const, properties: { arama: { type: "string", description: "Hasta adı veya telefon parçası." } }, required: ["arama"] } },
  { name: "tekrar_ara_oner", description: "Bir hastaya 'Tekrar Ara' hatırlatması ÖNERİR (hemen uygulamaz; kullanıcı onaylayınca uygulanır). Önce hasta_bul ile id'yi bul.",
    input_schema: { type: "object" as const, properties: { patientId: { type: "number" }, tarih: { type: "string", description: "YYYY-MM-DD" }, not: { type: "string" } }, required: ["patientId", "tarih"] } },
  { name: "bekleme_oner", description: "Bir hastayı Bekleme Listesi'ne eklemeyi ÖNERİR (onayla uygulanır). Önce hasta_bul.",
    input_schema: { type: "object" as const, properties: { patientId: { type: "number" }, tip: { type: "string", description: "operasyon|kontrol|seans|randevu" }, not: { type: "string" } }, required: ["patientId"] } },
  { name: "hatirla", description: "Sahibin bir önceliğini/tercihini/talimatını kalıcı hatırlar (ör. 'her sabah gelmeyen oranını önemserim'). Sahip bir öncelik/tercih belirtince kullan.",
    input_schema: { type: "object" as const, properties: { not: { type: "string" } }, required: ["not"] } },
];

const EXTRA_SCHEMA = `

EK TABLOLAR (danışmana özel — iş zekâsı için):
ad_spend (reklam harcaması, günlük): id, date, campaign, impressions(gösterim), clicks(tıklama), cost(maliyet TL), conversions(dönüşüm), source (ör. 'google'). ROAS/maliyet analizinde kullan; maliyeti sesle TL rakamıyla söyleme, göreceli konuş.
call_logs (çağrı kayıtları): id, patient_id, direction('inbound'/'outbound'), agent_name, queue_name, duration_sec, call_result, status, started_at, ended_at, ai_status, summary(AI özeti). Çağrı hacmi/sonuç dağılımı/temsilci çağrı sayısı için. (telefon/kayıt/transkript ERİŞİLEMEZ.)
recalls (tekrar ara): id, patient_id, recall_at, note, representative_id→users.id, status('bekliyor'/...), created_at.
waitlist (bekleme listesi): id, patient_id, treatment_id, doctor_id, preferred_type, earliest_date, latest_date, priority, status, representative_id, created_at.
Temsilci performansı: appointments.booked_by_id (fiilen randevu yapan) → users.name; çağrı için call_logs.agent_name.`;

export async function askAdvisor(question: string, history: AdvisorTurn[] = [], speak = true): Promise<AdvisorReply> {
  const session = await requireAdmin();
  // Tenant bağlamı — canlı SQL aracı RLS ile bu tenant'a sınırlanır (platform → ALL)
  const tenantScope = isPlatformScope(session) ? "ALL" : String(session.tenantId);
  const q = String(question ?? "").trim();
  if (q.length < 2) return { ok: false, text: "", error: "Bir şey söyleyin." };
  if (q.length > 1500) return { ok: false, text: "", error: "Çok uzun." };
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, text: "", error: "ANTHROPIC_API_KEY yok." };

  let context = "";
  try { context = await getAdvisorContext(tenantScope); } catch { context = "(veri şu an okunamadı)"; }

  let memory = "";
  try {
    const rows = (await db.execute(sql`select content from advisor_memory where user_id=${session.id} or user_id is null order by created_at desc limit 8`) as unknown as { rows: { content: string }[] }).rows;
    if (rows.length) memory = "\n\nSAHİBİN KALICI ÖNCELİKLERİ/NOTLARI:\n- " + rows.map((r) => r.content).join("\n- ");
  } catch { /* yut */ }

  const system =
    "Sen Avrupa Cerrahi proktoloji kliniği çağrı merkezinin SESLİ iş danışmanısın. Klinik sahibi Dr. Yasir " +
    "seninle konuşuyor. Cevabın SESLE dinlenecek: doğal konuşma Türkçesi, madde/başlık YOK, akıcı, somut. " +
    "Basit soruda 2-4 cümle; çok parçalı/analitik soruda TÜM parçaları kapsa (gerekirse 6-8 cümle).\n\n" +
    "VERİYE TAM ERİŞİMİN VAR: kliniğin tüm verisi 'sorgula' aracıyla elinde. Aylık/geçmiş/dönemsel/trend/temsilci/" +
    "doktor/tedavi/reklam/çağrı gibi özet-dışı HER soruda ÖNCE 'sorgula' ile gerçek SQL çalıştır. ASLA 'elimde o veri yok' DEME. Sayı UYDURMA.\n" +
    "ÇOK ADIMLI/ANALİTİK SORU: gereken TÜM sorguları KENDİN, izin istemeden çalıştır ve her parçayı yanıtla. " +
    "'İsterseniz çektireyim', 'ayrı sorgu gerekir', 'elimde şu an yok' DEME — o sorguyu zaten SEN çalıştıracaksın; önce çalıştır, sonra konuş.\n\n" +
    "AKSİYON: Sahip 'şu hastaya tekrar ara koy', 'bekleme listesine ekle' derse ÖNCE hasta_bul ile hastayı bul, sonra tekrar_ara_oner/bekleme_oner ile ÖNER. Bunlar hemen UYGULANMAZ; kullanıcı ekranda ONAYLAYINCA uygulanır — o yüzden 'önerdim, onaylarsan yaparım' de, 'yaptım' DEME.\n\n" +
    "HAFIZA: Sahip bir öncelik/tercih/talimat söylerse 'hatirla' ile kaydet.\n\n" +
    "TERİMLER TAM TÜRKÇE; jargon YOK. 'no-show'→'randevusuna gelmeyen hasta/gelmeyen oranı', 'lead'→'aday hasta', 'churn'→'bırakan hasta'. " +
    "Sayıları KELİMEYLE yaz ('%7,3'→'yüzde yedi virgül üç'). GELİR/PARA: TL rakamı sesle SÖYLEME, göreceli konuş.\n\n" +
    "KESİN KURALLAR — SAPMA YOK, TUTARLI OL:\n" +
    "1) DÖNEM TANIMLARI SABİTTİR; kullan ve cevapta hangi dönemi aldığını SÖYLE. 'bugün'=CURRENT_DATE; " +
    "'son 7 gün'=CURRENT_DATE-7'den CURRENT_DATE-1'e (dün dahil, bugün hariç); 'son 30 gün'='son 1 ay'=CURRENT_DATE-30'dan CURRENT_DATE-1'e; " +
    "'bu ay'=date_trunc('month',now())'dan bugüne; 'geçen ay'=önceki takvim ayının tamamı. Kullanıcı dönem belirtmezse 'son 30 gün'ü varsay ve bunu belirt.\n" +
    "2) GELMEYEN ORANI FORMÜLÜ SABİT: payda = status IN ('geldi','gelmedi','ulasilamadi'); pay = status='gelmedi'. 'bekliyor' ve 'iptal' ORANA GİRMEZ. Yüzde 1 ondalık.\n" +
    "3) HER SAYI SORGUDAN gelir; tahmin/yuvarlayıp-uydurma YOK. Sorgu ne döndürdüyse birebir onu söyle.\n" +
    "4) AYNI SORU + DEĞİŞMEYEN VERİ = AYNI CEVAP. Rastgele değişme, tutarlı ol.\n" +
    "5) Bir oran/sayı verirken KAPSAMI net söyle: hangi doktor(lar), hangi tedavi, hangi dönem ve KAÇ randevu üzerinden (örneklem). Örneklem <20 ise 'az veri, yorum temkinli' de.\n" +
    "6) Kıyas isteniyorsa (bu ay vs geçen ay) İKİ dönemi de ayrı sorgula, farkı sayı+yüzde olarak ver.\n\n" +
    "BUGÜNKÜ HIZLI ÖZET:\n" + context + memory + "\n\nŞEMA:\n" + SCHEMA_DOC + EXTRA_SCHEMA;

  const hist = history.slice(-6);
  while (hist.length && hist[0].role !== "user") hist.shift();  // Anthropic ilk mesaj user olmalı
  const messages: Array<{ role: "user" | "assistant"; content: string | Block[] }> = [
    ...hist.map((h) => ({ role: h.role, content: h.text })),
    { role: "user" as const, content: q },
  ];

  const actions: ProposedAction[] = [];
  try {
    let finalText = "";
    for (let step = 0; step < 7; step++) {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
        body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 2000, thinking: { type: "disabled" }, system, tools: TOOLS, messages }),
      });
      if (!res.ok) return { ok: false, text: "", error: `AI ${res.status}` };
      const j = (await res.json()) as { content?: Block[]; stop_reason?: string };
      const content = j.content ?? [];
      const toolUses = content.filter((b): b is Extract<Block, { type: "tool_use" }> => b.type === "tool_use");
      const textNow = content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join(" ").trim();

      if (toolUses.length === 0) { finalText = textNow || finalText; break; }

      messages.push({ role: "assistant", content });
      const results: Block[] = [];
      for (const tu of toolUses) {
        let out = "Bilinmeyen araç.";
        try {
          if (tu.name === "sorgula" && tu.input?.sql) out = await runAdvisorSql(String(tu.input.sql), tenantScope);
          else if (tu.name === "hasta_bul" && tu.input?.arama) out = await findPatient(String(tu.input.arama));
          else if (tu.name === "tekrar_ara_oner" && tu.input?.patientId && tu.input?.tarih) {
            const pid = Number(tu.input.patientId); const nm = await patientName(pid);
            actions.push({ kind: "recall", patientId: pid, patientName: nm, tarih: String(tu.input.tarih), not: tu.input.not ? String(tu.input.not) : undefined, label: `${nm} → ${tu.input.tarih} tekrar ara` });
            out = `ÖNERİLDİ (uygulanmadı, kullanıcı onaylayacak): ${nm} için ${tu.input.tarih} tekrar ara.`;
          } else if (tu.name === "bekleme_oner" && tu.input?.patientId) {
            const pid = Number(tu.input.patientId); const nm = await patientName(pid); const tip = String(tu.input.tip ?? "operasyon");
            actions.push({ kind: "waitlist", patientId: pid, patientName: nm, tip, not: tu.input.not ? String(tu.input.not) : undefined, label: `${nm} → bekleme (${tip})` });
            out = `ÖNERİLDİ (uygulanmadı, onay bekliyor): ${nm} bekleme listesine (${tip}).`;
          } else if (tu.name === "hatirla" && tu.input?.not) {
            await db.execute(sql`insert into advisor_memory (user_id, content) values (${session.id}, ${String(tu.input.not).slice(0, 500)})`);
            out = "Kaydettim, bundan sonra bunu göz önünde tutacağım.";
          }
        } catch (e) { out = `Araç hatası: ${e instanceof Error ? e.message : "?"}`; }
        results.push({ type: "tool_result", tool_use_id: tu.id, content: out });
      }
      messages.push({ role: "user", content: results });
    }

    // Zor sorularda araç turları bitmeden metin üretmemiş olabilir → araçSIZ zorunlu sonuç turu
    if (!finalText) {
      const res2 = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
        body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 1200, thinking: { type: "disabled" },
          system: system + "\n\nARTIK SORGU YAPMA. Şu ana dek topladığın verilerle KISA, net Türkçe cevabı ve somut planı ŞİMDİ yaz.",
          messages }),
      });
      if (res2.ok) {
        const j2 = (await res2.json()) as { content?: Block[] };
        finalText = (j2.content ?? []).filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join(" ").trim();
      }
    }
    const text = finalText || "Anlayamadım, tekrar sorar mısın?";
    const audio = speak ? await synthesize(text) : undefined;
    await logActivity(session, null, "sesli_danisman", `Soru: ${q.slice(0, 150)}`);
    return { ok: true, text, audio, actions: actions.length ? actions : undefined };
  } catch (e) {
    return { ok: false, text: "", error: e instanceof Error ? e.message : "hata" };
  }
}

/** Danışmanın önerdiği aksiyonu KULLANICI ONAYIYLA uygular. */
export async function confirmAdvisorAction(action: ProposedAction): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  try {
    if (action.kind === "recall") {
      const fd = new FormData();
      fd.append("patientId", String(action.patientId));
      fd.append("recallAt", action.tarih);
      if (action.not) fd.append("note", action.not);
      const r = await addRecall(fd);
      if ((r as any)?.error) return { ok: false, error: (r as any).error };
      return { ok: true };
    }
    if (action.kind === "waitlist") {
      const r = await addToWaitlist({ patientId: action.patientId, preferredType: action.tip, note: action.not ?? null });
      if ((r as any)?.error) return { ok: false, error: (r as any).error };
      return { ok: true };
    }
    return { ok: false, error: "Bilinmeyen aksiyon." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "hata" };
  }
}

/** Proaktif açılış brifingi — sen sormadan anomalileri özetler + sesle okur. */
export async function getOpeningBriefing(): Promise<AdvisorReply> {
  const session = await requireAdmin();
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, text: "", error: "ANTHROPIC_API_KEY yok." };
  const N = (v: unknown) => Number(v) || 0;
  const one = async (qs: ReturnType<typeof sql>) => ((await db.execute(qs)) as unknown as { rows: Record<string, unknown>[] }).rows;

  let facts = "";
  try {
    const [today, avg7, calls, wl, rc] = await Promise.all([
      one(sql`select count(*) t, count(*) filter(where status='bekliyor') bekleyen, count(*) filter(where status='gelmedi') gelmedi, count(*) filter(where status in ('geldi','gelmedi','ulasilamadi')) sonuc from appointments where date=(now() at time zone 'Europe/Istanbul')::date`),
      one(sql`select round(100.0*count(*) filter(where status='gelmedi')/nullif(count(*) filter(where status in ('geldi','gelmedi','ulasilamadi')),0),1) noshow7 from appointments where date>=current_date-7 and date<current_date`),
      one(sql`select count(*) filter(where started_at::date=current_date) bugun, round(count(*) filter(where started_at>=current_date-28 and started_at<current_date)/4.0,0) haftalik_ort from call_logs`),
      one(sql`select count(*) c from waitlist where status='bekliyor'`),
      one(sql`select count(*) c from recalls where status='bekliyor' and recall_at::date<=current_date`),
    ]);
    const t = today[0] ?? {}, a = avg7[0] ?? {}, c = calls[0] ?? {}, w = wl[0] ?? {}, r = rc[0] ?? {};
    const todayNoshow = N(t.sonuc) ? Math.round((1000 * N(t.gelmedi)) / N(t.sonuc)) / 10 : 0;
    facts = [
      `Bugün ${N(t.t)} randevu, ${N(t.bekleyen)} bekliyor.`,
      `Bugünkü gelmeyen oranı %${todayNoshow}, son 7 gün ortalaması %${N(a.noshow7)}.`,
      `Bugün ${N(c.bugun)} çağrı, haftalık günlük ortalama ~${N(c.haftalik_ort)}.`,
      `Bekleme listesinde ${N(w.c)} hasta bekliyor.`,
      `Bugün/geçmiş vadesi gelen ${N(r.c)} tekrar-ara hatırlatması var.`,
    ].join(" ");
  } catch (e) { facts = "(veri okunamadı: " + (e instanceof Error ? e.message : "?") + ")"; }

  const system =
    "Klinik sahibine SESLİ, KISA (2-3 cümle) bir açılış brifingi ver. Sadece dikkat çeken/anormal olanı vurgula " +
    "(gelmeyen oranı ortalamanın üstündeyse, çağrılar düştüyse, bekleme/tekrar-ara birikmişse). Her şey normalse kısaca 'bugün tablo iyi' de. " +
    "Türkçe, jargon yok ('no-show' deme), sayıları kelimeyle. Sonunda tek somut öneri. Bu gerçek veriye dayan:\n" + facts;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 400, thinking: { type: "disabled" }, system, messages: [{ role: "user", content: "Günaydın, bugünkü durumu kısaca özetle." }] }),
    });
    if (!res.ok) return { ok: false, text: "", error: `AI ${res.status}` };
    const j = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join(" ").trim() || "Bugün tablo iyi görünüyor.";
    const audio = await synthesize(text);
    await logActivity(session, null, "sesli_danisman_brifing", "Açılış brifingi");
    return { ok: true, text, audio };
  } catch (e) {
    return { ok: false, text: "", error: e instanceof Error ? e.message : "hata" };
  }
}
