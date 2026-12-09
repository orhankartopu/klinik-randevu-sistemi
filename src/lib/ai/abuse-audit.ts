import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * AI Suistimal Denetçisi — çağrı merkezi temsilcilerinin sistemi kandırma/kurnazlık
 * girişimlerini yakalar. Kurallar aday üretir (kesin, ucuz); Claude bunları puanlar,
 * açıklar ve yeni örüntü arar. Günlük cron + panel.
 *
 * Araştırma tabanı (çağrı merkezi/CRM hile örüntüleri): KPI şişirme (sahte/placeholder
 * kayıt), mükerrer ile atıf bölme, kredi/sahiplik çalma, durum/no-show manipülasyonu
 * ("saati durdurma", ileri-geri oynatma), aç-sil churn, telefon düzenleyip kontrol atlatma,
 * mesai dışı yığın giriş.
 */

export type Finding = {
  category: string;
  severity: number; // 1-5
  userId: number | null;
  repName: string;
  subject: string;
  detail: string;
  eventAt: string | null;
};

function rows(res: unknown): Record<string, unknown>[] {
  return ((res as { rows?: Record<string, unknown>[] }).rows) ?? [];
}
const S = (v: unknown) => (v == null ? "" : String(v));
const N = (v: unknown) => (v == null ? null : Number(v));

const CAT_LABEL: Record<string, string> = {
  sahte_isim: "Sahte/placeholder isim",
  placeholder_rename: "Placeholder açıp sonra düzeltme",
  telefon_degisimi: "Telefon düzenleyip atlatma",
  kredi_capma: "Başkasının kaydında durum değiştirme (kredi)",
  durum_oynatma: "Aynı kayıtta durum ileri-geri",
  hizli_sil: "Kayıt/randevu silme",
  impersonate: "Başka kullanıcı gibi giriş (impersonate)",
};

export function categoryLabel(c: string): string {
  return CAT_LABEL[c] ?? c;
}

/** Kural tabanlı dedektörler — verilen pencere (gün) için aday bulguları döndürür. */
export async function runDetectors(windowDays: number): Promise<Finding[]> {
  const W = sql.raw(String(Math.max(1, Math.min(365, Math.floor(windowDays)))));
  const out: Finding[] = [];

  // 1) Sahte/placeholder isim ile hasta açma
  for (const r of rows(await db.execute(sql`
    select a.user_id, coalesce(u.name,'?') rep, p.id pid, p.full_name name, a.created_at ts
    from activity_logs a
    join patients p on p.id = a.patient_id
    left join users u on u.id = a.user_id
    where a.action='hasta_ekle' and a.created_at >= now() - interval '${W} days'
      and (
        char_length(btrim(p.full_name)) <= 2
        or btrim(p.full_name) ~ '^(.)\\1+$'
        or (char_length(btrim(p.full_name)) <= 4 and p.full_name !~* '[aeıioöuüAEIİOÖUÜ]')
        or p.full_name ~ '^[^[:alpha:]]+$'
      )
    order by a.created_at desc limit 300`))) {
    out.push({ category: "sahte_isim", severity: 3, userId: N(r.user_id), repName: S(r.rep),
      subject: `#${S(r.pid)} "${S(r.name)}"`, detail: `Sahte/anlamsız isimle hasta açıldı: "${S(r.name)}"`, eventAt: S(r.ts) });
  }

  // 2) Placeholder isim açıp sonra düzeltme (ör. "as → Yıldız Sarı")
  for (const r of rows(await db.execute(sql`
    select a.user_id, coalesce(u.name,'?') rep, p.id pid, a.detail, a.created_at ts
    from activity_logs a
    left join patients p on p.id = a.patient_id
    left join users u on u.id = a.user_id
    where a.action in ('hasta_duzenle','hasta_guncelle')
      and a.created_at >= now() - interval '${W} days'
      and a.detail ~ 'Ad Soyad: .{1,3} →'
    order by a.created_at desc limit 200`))) {
    out.push({ category: "placeholder_rename", severity: 3, userId: N(r.user_id), repName: S(r.rep),
      subject: r.pid ? `#${S(r.pid)}` : "-", detail: S(r.detail), eventAt: S(r.ts) });
  }

  // 3) Telefon düzenleyip mükerrer/atlatma riski
  for (const r of rows(await db.execute(sql`
    select a.user_id, coalesce(u.name,'?') rep, p.id pid, a.detail, a.created_at ts
    from activity_logs a
    left join patients p on p.id = a.patient_id
    left join users u on u.id = a.user_id
    where a.action in ('hasta_duzenle','hasta_guncelle')
      and a.created_at >= now() - interval '${W} days'
      and a.detail ILIKE '%Telefon:%→%'
    order by a.created_at desc limit 200`))) {
    out.push({ category: "telefon_degisimi", severity: 4, userId: N(r.user_id), repName: S(r.rep),
      subject: r.pid ? `#${S(r.pid)}` : "-", detail: `Telefon değiştirildi — ${S(r.detail)}`, eventAt: S(r.ts) });
  }

  // 4) Kredi çalma: temsilci, BAŞKA temsilcinin sahibi olduğu hastanın durumunu değiştiriyor
  for (const r of rows(await db.execute(sql`
    select a.user_id, coalesce(u.name,'?') rep, p.id pid, p.full_name name,
           coalesce(o.name,'?') owner, a.detail, a.created_at ts
    from activity_logs a
    join patients p on p.id = a.patient_id
    join users u on u.id = a.user_id and u.role = 'temsilci'
    left join users o on o.id = p.representative_id
    where a.action='durum_degistir' and a.created_at >= now() - interval '${W} days'
      and p.representative_id is not null and p.representative_id <> a.user_id
      and o.role = 'temsilci'
    order by a.created_at desc limit 250`))) {
    out.push({ category: "kredi_capma", severity: 4, userId: N(r.user_id), repName: S(r.rep),
      subject: `#${S(r.pid)} "${S(r.name)}" (sahip: ${S(r.owner)})`,
      detail: `Başka temsilcinin (${S(r.owner)}) hastasında durum değiştirdi — ${S(r.detail)}`, eventAt: S(r.ts) });
  }

  // 5) Durum ileri-geri oynatma: aynı temsilci aynı hastada 3+ kez durum değiştirmiş
  for (const r of rows(await db.execute(sql`
    select a.user_id, coalesce(u.name,'?') rep, p.id pid, p.full_name name,
           count(*) cnt, max(a.created_at) ts
    from activity_logs a
    join patients p on p.id = a.patient_id
    left join users u on u.id = a.user_id
    where a.action='durum_degistir' and a.created_at >= now() - interval '${W} days'
    group by a.user_id, u.name, p.id, p.full_name
    having count(*) >= 3
    order by count(*) desc limit 200`))) {
    out.push({ category: "durum_oynatma", severity: 4, userId: N(r.user_id), repName: S(r.rep),
      subject: `#${S(r.pid)} "${S(r.name)}"`, detail: `Aynı hastada ${S(r.cnt)} kez durum değiştirildi (no-show KPI manipülasyonu olabilir)`, eventAt: S(r.ts) });
  }

  // 6) Silme (randevu/görüşme) — nadir, yüksek sinyal
  for (const r of rows(await db.execute(sql`
    select a.user_id, coalesce(u.name,'?') rep, a.patient_id pid, a.action, a.detail, a.created_at ts
    from activity_logs a
    left join users u on u.id = a.user_id
    where a.action in ('randevu_sil','gorusme_sil','hasta_sil')
      and a.created_at >= now() - interval '${W} days'
    order by a.created_at desc limit 200`))) {
    out.push({ category: "hizli_sil", severity: 3, userId: N(r.user_id), repName: S(r.rep),
      subject: r.pid ? `#${S(r.pid)}` : "-", detail: `${S(r.action)} — ${S(r.detail)}`, eventAt: S(r.ts) });
  }

  // (Mesai dışı sinyali kaldırıldı — klinik parametresi değil.)

  // 8) Impersonate kullanımı
  for (const r of rows(await db.execute(sql`
    select a.user_id, coalesce(u.name,'?') rep, a.detail, a.created_at ts
    from activity_logs a left join users u on u.id = a.user_id
    where a.action='impersonate' and a.created_at >= now() - interval '${W} days'
    order by a.created_at desc limit 100`))) {
    out.push({ category: "impersonate", severity: 2, userId: N(r.user_id), repName: S(r.rep),
      subject: "-", detail: `Başka kullanıcı gibi giriş — ${S(r.detail)}`, eventAt: S(r.ts) });
  }

  return out;
}

/* ---------------- AI katmanı: Claude puanlar/açıklar/yeni örüntü arar ---------------- */

type AiRep = { userId: number | null; name: string; risk: number; note: string };
type AiResult = { summary: string; reps: AiRep[]; novel: string[] };

async function aiEvaluate(findings: Finding[]): Promise<AiResult> {
  const key = process.env.ANTHROPIC_API_KEY;
  // Temsilci bazında özet çıkar
  const byRep = new Map<string, { userId: number | null; name: string; cats: Record<string, number>; total: number }>();
  for (const f of findings) {
    const k = `${f.userId ?? "?"}|${f.repName}`;
    const e = byRep.get(k) ?? { userId: f.userId, name: f.repName, cats: {}, total: 0 };
    e.cats[f.category] = (e.cats[f.category] ?? 0) + 1;
    e.total += 1;
    byRep.set(k, e);
  }
  const repArr = [...byRep.values()].sort((a, b) => b.total - a.total);
  if (!key || repArr.length === 0) {
    return {
      summary: repArr.length ? "AI değerlendirmesi yapılamadı (anahtar yok) — kural bulguları listeleniyor." : "Bu pencerede şüpheli aktivite bulunmadı.",
      reps: repArr.map((r) => ({ userId: r.userId, name: r.name, risk: Math.min(100, r.total * 8), note: "" })),
      novel: [],
    };
  }

  const repLines = repArr
    .map((r) => `- ${r.name} (id ${r.userId ?? "?"}): ${r.total} bulgu — ${Object.entries(r.cats).map(([c, n]) => `${categoryLabel(c)}×${n}`).join(", ")}`)
    .join("\n");
  const samples = findings.slice(0, 60).map((f) => `[${categoryLabel(f.category)}] ${f.repName}: ${f.detail}`).join("\n");

  const system =
    "Sen bir çağrı merkezi/CRM suistimal denetçisisin. Amacın: temsilcilerin sistemi kandırma/kurnazlık " +
    "girişimlerini (KPI şişirme, sahte/placeholder kayıt, mükerrer, kredi/atıf çalma, no-show durum manipülasyonu, " +
    "aç-sil churn, telefon düzenleyip kontrol atlatma) değerlendirmek. Kural motorunun bulguları verilecek. " +
    "Her temsilciye 0-100 risk puanı ver ve TEK cümlelik Türkçe gerekçe yaz. Ayrıca bulgularda görünen ama " +
    "kurallara girmemiş YENİ şüpheli örüntüleri 'novel' olarak yaz (yoksa boş). Adil ol: az/rutin bulgu düşük risk. " +
    "Suçlama değil, 'incelenmeli' dilini kullan. 'sonuc' aracını kullan.";
  const user = `PENCERE bulgu özeti (temsilci bazında):\n${repLines}\n\nÖRNEK BULGULAR:\n${samples}`;

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 2000,
        thinking: { type: "disabled" },
        system,
        tools: [{
          name: "sonuc",
          input_schema: {
            type: "object",
            properties: {
              summary: { type: "string", description: "Genel durum 2-3 cümle Türkçe" },
              reps: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    userId: { type: "number" }, name: { type: "string" },
                    risk: { type: "number", description: "0-100" },
                    note: { type: "string", description: "tek cümle gerekçe" },
                  },
                  required: ["name", "risk", "note"],
                },
              },
              novel: { type: "array", items: { type: "string" }, description: "kurala girmemiş yeni şüpheli örüntüler" },
            },
            required: ["summary", "reps", "novel"],
          },
        }],
        tool_choice: { type: "tool", name: "sonuc" },
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) throw new Error(`LLM ${res.status}`);
    const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
    const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};
    const aiReps: AiRep[] = Array.isArray(p.reps)
      ? (p.reps as Record<string, unknown>[]).map((r) => ({
          userId: r.userId != null ? Number(r.userId) : null,
          name: S(r.name), risk: Math.max(0, Math.min(100, Number(r.risk) || 0)), note: S(r.note),
        }))
      : [];
    // Kurallardaki temsilci sayısıyla eşitle (AI atlarsa doldur)
    for (const r of repArr) {
      if (!aiReps.some((a) => a.name === r.name)) aiReps.push({ userId: r.userId, name: r.name, risk: Math.min(100, r.total * 8), note: "(AI değerlendirmedi)" });
    }
    return {
      summary: S(p.summary) || "Değerlendirme tamamlandı.",
      reps: aiReps.sort((a, b) => b.risk - a.risk),
      novel: Array.isArray(p.novel) ? (p.novel as unknown[]).map(S).filter(Boolean) : [],
    };
  } catch {
    return {
      summary: "AI değerlendirmesi başarısız — kural bulguları listeleniyor.",
      reps: repArr.map((r) => ({ userId: r.userId, name: r.name, risk: Math.min(100, r.total * 8), note: "" })),
      novel: [],
    };
  }
}

/** Denetimi çalıştır: dedektörler + AI + DB'ye yaz. runId döner. */
export async function runAbuseAudit(windowDays = 30, createdBy: number | null = null): Promise<{ runId: string; flags: number; reps: number }> {
  const findings = await runDetectors(windowDays);
  const ai = await aiEvaluate(findings);
  const runId = new Date().toISOString();
  const fullSummary = ai.novel.length
    ? `${ai.summary}\n\nYeni şüpheli örüntüler (AI):\n- ${ai.novel.join("\n- ")}`
    : ai.summary;

  await db.execute(sql`
    insert into abuse_runs (run_id, window_days, flags_total, reps_flagged, ai_summary, ai_reps, created_by)
    values (${runId}, ${windowDays}, ${findings.length}, ${ai.reps.length}, ${fullSummary},
            ${JSON.stringify(ai.reps)}, ${createdBy})`);

  for (const f of findings) {
    await db.execute(sql`
      insert into abuse_findings (run_id, category, severity, user_id, rep_name, subject, detail, event_at)
      values (${runId}, ${f.category}, ${f.severity}, ${f.userId}, ${f.repName}, ${f.subject}, ${f.detail}, ${f.eventAt})`);
  }

  return { runId, flags: findings.length, reps: ai.reps.length };
}
