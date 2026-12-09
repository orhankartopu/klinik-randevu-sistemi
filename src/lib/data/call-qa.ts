import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { QA_CRITERIA } from "@/lib/ai/call-qa";

export type QaCall = {
  id: number; callLogId: number; agent: string; patientName: string | null;
  startedAt: string | null; overall: number; relevant: boolean;
  scores: Record<string, number>; evidence: Record<string, { quote: string; note: string }>;
  takeaway: string; summary: string;
  caba: number | null; erkenPes: boolean; etikIhlal: boolean; cabaOzet: string;
};
export type QaOverview = {
  scored: number; relevant: number; unscored: number; avgOverall: number;
  perCriteria: { key: string; label: string; avg: number }[];
  avgCaba: number; cabaOlculen: number; cabaKuyrukta: number; erkenPesSayi: number; etikIhlalSayi: number;
};

function rows(res: unknown): Record<string, unknown>[] {
  return ((res as { rows?: Record<string, unknown>[] }).rows) ?? [];
}
const S = (v: unknown) => (v == null ? "" : String(v));
const N = (v: unknown) => (v == null ? 0 : Number(v));

function asObj(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object") return v as Record<string, unknown>;
  try { return JSON.parse(S(v)) as Record<string, unknown>; } catch { return {}; }
}

export async function getQaOverview(): Promise<QaOverview> {
  const [tot] = rows(await db.execute(sql`
    select count(*) scored,
           count(*) filter (where relevant) relevant,
           coalesce(round(avg(overall) filter (where relevant)),0) avg_overall
    from call_qa_scores`));
  const [un] = rows(await db.execute(sql`
    select count(*) c from call_logs cl
    left join call_qa_scores q on q.call_log_id = cl.id
    where cl.transcript is not null and cl.transcript <> '' and q.id is null`));

  const critAvgSql = QA_CRITERIA.map(
    (c) => sql`coalesce(round(avg( nullif((scores->>${c.key})::int,0) )),0) as ${sql.raw(c.key)}`,
  );
  const [avgRow] = rows(await db.execute(sql`
    select ${sql.join(critAvgSql, sql`, `)} from call_qa_scores where relevant`));

  const [caba] = rows(await db.execute(sql`
    select coalesce(round(avg(caba)),0) avg_caba,
           count(*) filter (where caba is not null) olculen,
           count(*) filter (where relevant and caba is null) kuyrukta,
           count(*) filter (where erken_pes) erken_pes,
           count(*) filter (where etik_ihlal) etik
    from call_qa_scores`));

  return {
    scored: N(tot?.scored), relevant: N(tot?.relevant), unscored: N(un?.c),
    avgOverall: N(tot?.avg_overall),
    perCriteria: QA_CRITERIA.map((c) => ({ key: c.key, label: c.label, avg: N(avgRow?.[c.key]) })),
    avgCaba: N(caba?.avg_caba), cabaOlculen: N(caba?.olculen), cabaKuyrukta: N(caba?.kuyrukta),
    erkenPesSayi: N(caba?.erken_pes), etikIhlalSayi: N(caba?.etik),
  };
}

export const CHAR_DIMS = [
  { key: "iletisimsel_uyum", label: "İletişimsel Uyum (CAT)" },
  { key: "aktif_dinleme", label: "Aktif Dinleme" },
  { key: "empati", label: "Empati (bilişsel/duygusal)" },
  { key: "ozdenetim", label: "Duygusal Öz-denetim (baskı altı)" },
  { key: "ikna", label: "İkna Psikolojisi (Cialdini)" },
  { key: "konusma_hakimiyeti", label: "Konuşma Hakimiyeti & Sıra Alma" },
  { key: "psikodilbilim", label: "Psikodilbilim (dil örüntüsü)" },
  { key: "itiraz_stili", label: "İtiraz/Çatışma Stili" },
  { key: "guven_insasi", label: "Güven & İlişki İnşası" },
  { key: "butunluk", label: "Bütünlük & Manipülasyon Riski" },
] as const;

export type RepCharacter = {
  persona: string;
  dims: { key: string; label: string; puan: number; degerlendirme: string; kanit: string }[];
  guclu: string[]; zayif: string[]; gelisimPlani: string[];
  zorAn: { durum: string; tepki: string; alinti: string } | null;
  sampleSize: number;
};

export type RepProfile = {
  agent: string; label: string; calls: number; avgOverall: number;
  perCriteria: { key: string; label: string; avg: number }[];
  weakest: { key: string; label: string; avg: number } | null;
  examples: { quote: string; note: string; date: string | null; patient: string | null; score: number }[];
  goal: { goal: string; focusArea: string } | null;
  character: RepCharacter | null;
  avgCaba: number; erkenPesRate: number;
  abuse: { category: string; label: string; count: number }[];
};

const ABUSE_LABEL: Record<string, string> = {
  sahte_isim: "Sahte/placeholder isim", placeholder_rename: "Placeholder açıp düzeltme",
  telefon_degisimi: "Telefon düzenleyip atlatma", kredi_capma: "Kredi/sahiplik çalma",
  durum_oynatma: "Durum ileri-geri (no-show)", hizli_sil: "Kayıt/randevu silme",
  impersonate: "Impersonate",
};

// Şu anlık odaklanılan temsilciler (kullanıcı isteği). Boş = herkes. Değiştirmek için düzenle.
export const FOCUS_REP_IDS: number[] = [1051, 22, 1105, 24]; // Temsilci B, Temsilci A, Temsilci C, Temsilci D

/**
 * MVP-2: TEMSİLCİ bazında zayıflık profili. Çağrının dahilisi kişiyi vermediği için
 * (hepsi ortak hat), atıf HASTAYI KAYDEDEN TEMSİLCİdir (patients.representative_id → users.name).
 * En iyi→en kötü sıralı; her temsilcinin #1 gelişim alanı + kanıt örnekleri.
 */
export async function getRepProfiles(): Promise<RepProfile[]> {
  const critAvgSql = QA_CRITERIA.map(
    (c) => sql`coalesce(round(avg( nullif((q.scores->>${c.key})::int,0) )),0) as ${sql.raw(c.key)}`,
  );
  const focusFilter = FOCUS_REP_IDS.length
    ? sql` and u.id in (${sql.join(FOCUS_REP_IDS.map((id) => sql`${id}`), sql`, `)})`
    : sql``;
  const agg = rows(await db.execute(sql`
    select u.id rep_id, u.name rep_name, count(*)::int n, coalesce(round(avg(q.overall)),0) avg_overall,
           coalesce(round(avg(q.caba)),0) avg_caba,
           coalesce(round(100.0*count(*) filter (where q.erken_pes)/nullif(count(*) filter (where q.caba is not null),0)),0) erken_pes_rate,
           ${sql.join(critAvgSql, sql`, `)}
    from call_qa_scores q
    join patients p on p.id = q.patient_id
    join users u on u.id = p.representative_id
    where q.relevant${focusFilter}
    group by u.id, u.name having count(*) >= 3
    order by avg(q.overall) desc`));

  const profiles: RepProfile[] = [];
  for (const r of agg) {
    const repId = N(r.rep_id);
    const perCriteria = QA_CRITERIA.map((c) => ({ key: c.key, label: c.label, avg: N(r[c.key]) }));
    const weakest = perCriteria.filter((c) => c.avg > 0).sort((a, b) => a.avg - b.avg)[0] ?? null;
    let examples: RepProfile["examples"] = [];
    if (weakest) {
      const ex = rows(await db.execute(sql`
        select (q.evidence->${weakest.key}->>'quote') quote, (q.evidence->${weakest.key}->>'note') note,
               to_char(q.started_at,'YYYY-MM-DD HH24:MI') date, (q.scores->>${weakest.key})::int score,
               p.full_name patient
        from call_qa_scores q
        join patients p on p.id = q.patient_id
        where q.relevant and p.representative_id = ${repId}
          and nullif((q.scores->>${weakest.key})::int,0) is not null
        order by (q.scores->>${weakest.key})::int asc, q.started_at desc
        limit 3`));
      examples = ex.map((e) => ({
        quote: S(e.quote), note: S(e.note), date: e.date ? S(e.date) : null,
        patient: e.patient ? S(e.patient) : null, score: N(e.score),
      }));
    }
    profiles.push({ agent: String(repId), label: S(r.rep_name), calls: N(r.n), avgOverall: N(r.avg_overall), perCriteria, weakest, examples, goal: null, character: null, avgCaba: N(r.avg_caba), erkenPesRate: N(r.erken_pes_rate), abuse: [] });
  }

  // Bu haftanın koçluk hedeflerini iliştir
  if (profiles.length) {
    const goals = rows(await db.execute(sql`
      select rep_id, goal, focus_area from rep_coaching_goals
      where week_start = date_trunc('week', now())::date`));
    const gmap = new Map(goals.map((g) => [String(N(g.rep_id)), { goal: S(g.goal), focusArea: S(g.focus_area) }]));
    for (const pr of profiles) pr.goal = gmap.get(pr.agent) ?? null;

    // Karakter analizini iliştir
    const chars = rows(await db.execute(sql`select rep_id, sample_size, data from rep_character`));
    const cmap = new Map<string, RepCharacter>();
    for (const c of chars) {
      let d: Record<string, unknown> = {};
      try { d = typeof c.data === "object" && c.data ? (c.data as Record<string, unknown>) : JSON.parse(S(c.data)); } catch { d = {}; }
      const za = (d.zor_an ?? null) as Record<string, unknown> | null;
      const dd = (d.dims ?? {}) as Record<string, unknown>;
      const dims = CHAR_DIMS.map((dim) => {
        const x = (dd[dim.key] ?? {}) as Record<string, unknown>;
        return { key: dim.key, label: dim.label, puan: N(x.puan), degerlendirme: S(x.degerlendirme), kanit: S(x.kanit) };
      }).filter((x) => x.degerlendirme || x.puan > 0);
      cmap.set(String(N(c.rep_id)), {
        persona: S(d.persona),
        dims,
        guclu: Array.isArray(d.guclu) ? (d.guclu as unknown[]).map(S) : [],
        zayif: Array.isArray(d.zayif) ? (d.zayif as unknown[]).map(S) : [],
        gelisimPlani: Array.isArray(d.gelisim_plani) ? (d.gelisim_plani as unknown[]).map(S) : [],
        zorAn: za && za.alinti ? { durum: S(za.durum), tepki: S(za.tepki), alinti: S(za.alinti) } : null,
        sampleSize: N(c.sample_size),
      });
    }
    for (const pr of profiles) pr.character = cmap.get(pr.agent) ?? null;

    // Operasyonel suistimal (Suistimal Denetimi son çalışması) — temsilci bazında
    const abuse = rows(await db.execute(sql`
      select user_id, category, count(*)::int c from abuse_findings
      where run_id = (select run_id from abuse_runs order by created_at desc limit 1)
        and category <> 'mesai_disi'
      group by user_id, category`));
    const amap = new Map<string, { category: string; label: string; count: number }[]>();
    for (const a of abuse) {
      const uid = String(N(a.user_id));
      const arr = amap.get(uid) ?? [];
      arr.push({ category: S(a.category), label: ABUSE_LABEL[S(a.category)] ?? S(a.category), count: N(a.c) });
      amap.set(uid, arr);
    }
    for (const pr of profiles) pr.abuse = (amap.get(pr.agent) ?? []).sort((x, y) => y.count - x.count);
  }
  return profiles;
}

export async function getRecentQaCalls(limit = 200): Promise<QaCall[]> {
  const r = rows(await db.execute(sql`
    select q.id, q.call_log_id, q.agent_name, p.full_name patient_name,
           to_char(q.started_at, 'YYYY-MM-DD HH24:MI') started_at,
           q.overall, q.relevant, q.scores, q.evidence, q.takeaway, q.summary,
           q.caba, q.erken_pes, q.etik_ihlal, q.caba_detay
    from call_qa_scores q
    left join patients p on p.id = q.patient_id
    order by q.started_at desc nulls last
    limit ${Math.max(1, Math.min(500, limit))}`));
  return r.map((x) => ({
    id: N(x.id), callLogId: N(x.call_log_id), agent: S(x.agent_name),
    patientName: x.patient_name ? S(x.patient_name) : null,
    startedAt: x.started_at ? S(x.started_at) : null,
    overall: N(x.overall), relevant: Boolean(x.relevant),
    scores: asObj(x.scores) as Record<string, number>,
    evidence: asObj(x.evidence) as Record<string, { quote: string; note: string }>,
    takeaway: S(x.takeaway), summary: S(x.summary),
    caba: x.caba == null ? null : N(x.caba),
    erkenPes: Boolean(x.erken_pes), etikIhlal: Boolean(x.etik_ihlal),
    cabaOzet: S(asObj(x.caba_detay).ozet),
  }));
}
