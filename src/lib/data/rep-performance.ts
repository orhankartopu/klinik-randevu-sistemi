import "server-only";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { patients, appointments, interviews, users } from "@/lib/db/schema";
import { tenantWhere, currentTenantWhere, isPlatformScope } from "@/lib/tenant";
import type { SessionUser } from "@/lib/auth";

export type RepRow = {
  id: number;
  name: string;
  role: string;
  hasta: number;
  gorusme: number;
  randevu: number;
  kontrol: number;
  seans: number;
  operasyon: number;
  gelen: number;
};

export async function getRepPerformance(
  session: SessionUser,
  from: string,
  to: string,
  repIds?: number[],
) {
  const isAdmin = session.role === "admin" || session.role === "superadmin";
  const cid = session.centerId ?? -1;
  const apScope = isAdmin ? undefined : eq(appointments.centerId, cid);
  const ivScope = and(tenantWhere(interviews, session), isAdmin ? undefined : eq(interviews.centerId, cid)); // Phase 2B-2

  // Randevu/operasyon/kontrol/seans HEPSİ tek rep'e (fiilen yapan: booked_by_id,
  // yoksa randevunun kendi temsilcisi, o da yoksa hastayı açan) sayılır.
  const centerFilter = apScope ? sql`and a.center_id = ${cid}` : sql``;
  // Phase 2B-2 READ ISOLATION (raw SQL): platform hariç tenant zorunlu.
  const tenantFilter = isPlatformScope(session) ? sql`` : sql`and a.tenant_id = ${session.tenantId}`;
  type ApRow = { repId: number; randevu: number; gelen: number; operasyon: number; kontrol: number; seans: number };

  const [patRows, apRes, ivRows, userRows] = await Promise.all([
    db
      .select({ repId: patients.representativeId, c: sql<number>`count(*)::int` })
      .from(patients)
      .where(and(gte(sql`${patients.createdAt}::date`, from), lte(sql`${patients.createdAt}::date`, to), tenantWhere(patients, session)))
      .groupBy(patients.representativeId),
    db.execute(sql`
      with appt as (
        select a.type, a.status,
          coalesce(a.booked_by_id, a.representative_id, p.representative_id) as primary_rep
        from appointments a
        join patients p on p.id = a.patient_id
        where a.date between ${from} and ${to} ${centerFilter} ${tenantFilter}
      ),
      credited as (
        select primary_rep as rep_id, type, status from appt where primary_rep is not null
      )
      select rep_id::int as "repId",
        count(*) filter (where type='randevu')::int as randevu,
        count(*) filter (where type='randevu' and status='geldi')::int as gelen,
        count(*) filter (where type='operasyon')::int as operasyon,
        count(*) filter (where type='kontrol')::int as kontrol,
        count(*) filter (where type='seans')::int as seans
      from credited group by rep_id`),
    db
      .select({ repId: interviews.representativeId, c: sql<number>`count(*)::int` })
      .from(interviews)
      .where(and(gte(sql`${interviews.createdAt}::date`, from), lte(sql`${interviews.createdAt}::date`, to), ivScope))
      .groupBy(interviews.representativeId),
    db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(tenantWhere(users, session)),
  ]);

  const apRows = ((apRes as unknown as { rows?: ApRow[] }).rows ?? []).map((r) => ({
    repId: Number(r.repId),
    randevu: Number(r.randevu) || 0,
    gelen: Number(r.gelen) || 0,
    operasyon: Number(r.operasyon) || 0,
    kontrol: Number(r.kontrol) || 0,
    seans: Number(r.seans) || 0,
  }));

  const patMap = new Map(patRows.map((r) => [r.repId, r.c]));
  const ivMap = new Map(ivRows.map((r) => [r.repId, r.c]));
  const apMap = new Map(apRows.map((r) => [r.repId, r]));

  const rows: RepRow[] = userRows
    .filter((u) => u.id !== 900001) // yedek admin hariç
    .map((u) => {
      const ap = apMap.get(u.id);
      return {
        id: u.id,
        name: u.name,
        role: u.role,
        hasta: patMap.get(u.id) ?? 0,
        gorusme: ivMap.get(u.id) ?? 0,
        randevu: ap?.randevu ?? 0,
        kontrol: ap?.kontrol ?? 0,
        seans: ap?.seans ?? 0,
        operasyon: ap?.operasyon ?? 0,
        gelen: ap?.gelen ?? 0,
      };
    })
    // repIds elle seçildiyse (kullanıcı listeyi kendi düzenledi): aktivitesi sıfır olsa da göster.
    // Aksi halde varsayılan: yalnızca bu aralıkta gerçek aktivitesi olanlar.
    .filter((r) => (repIds ? repIds.includes(r.id) : r.hasta + r.gorusme + r.randevu + r.operasyon > 0))
    .sort((a, b) => b.hasta - a.hasta);

  const totals = rows.reduce(
    (t, r) => ({
      hasta: t.hasta + r.hasta,
      gorusme: t.gorusme + r.gorusme,
      randevu: t.randevu + r.randevu,
      kontrol: t.kontrol + r.kontrol,
      seans: t.seans + r.seans,
      operasyon: t.operasyon + r.operasyon,
      gelen: t.gelen + r.gelen,
    }),
    { hasta: 0, gorusme: 0, randevu: 0, kontrol: 0, seans: 0, operasyon: 0, gelen: 0 },
  );

  return { rows, totals };
}

/**
 * Tek temsilcinin KENDİ performansı (Raporum sayfası) — merkez kapsamı YOK.
 * Randevu/operasyon/kontrol/seans hepsi fiilen yaptığı (primary_rep) üzerinden sayılır.
 */
export async function getMyPerformance(
  session: SessionUser,
  from: string,
  to: string,
): Promise<RepRow> {
  const me = session.id;
  // Phase 2B-2 READ ISOLATION: kendi verisi (primary_rep=me) zaten tek tenant; yine de
  // savunma amaçlı tenant filtresi (platform hariç).
  const tenantFilter = isPlatformScope(session) ? sql`` : sql`and a.tenant_id = ${session.tenantId}`;
  const apRes = await db.execute(sql`
    with appt as (
      select a.type, a.status,
        coalesce(a.booked_by_id, a.representative_id, p.representative_id) as primary_rep
      from appointments a join patients p on p.id = a.patient_id
      where a.date between ${from} and ${to} ${tenantFilter}
    ),
    mine as (
      select type, status from appt where primary_rep = ${me}
    )
    select
      count(*) filter (where type='randevu')::int as randevu,
      count(*) filter (where type='randevu' and status='geldi')::int as gelen,
      count(*) filter (where type='operasyon')::int as operasyon,
      count(*) filter (where type='kontrol')::int as kontrol,
      count(*) filter (where type='seans')::int as seans
    from mine`);
  const ap = (((apRes as unknown as { rows?: Record<string, unknown>[] }).rows) ?? [{}])[0];

  const [gorusmeRow] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(interviews)
    .where(and(
      eq(interviews.representativeId, me),
      gte(sql`${interviews.createdAt}::date`, from),
      lte(sql`${interviews.createdAt}::date`, to),
    ));
  const [hastaRow] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(patients)
    .where(and(
      eq(patients.representativeId, me),
      gte(sql`${patients.createdAt}::date`, from),
      lte(sql`${patients.createdAt}::date`, to),
    ));

  const N = (v: unknown) => Number(v) || 0;
  return {
    id: me,
    name: session.name,
    role: session.role,
    hasta: N(hastaRow?.c),
    gorusme: N(gorusmeRow?.c),
    randevu: N(ap.randevu),
    kontrol: N(ap.kontrol),
    seans: N(ap.seans),
    operasyon: N(ap.operasyon),
    gelen: N(ap.gelen),
  };
}

/* ------------------------------------------------------------------ */
/*  KPI — performans skoru + iyi/düşük değerlendirme (yönetici)        */
/* ------------------------------------------------------------------ */

export type KpiBand = "yuksek" | "orta" | "dusuk";

export type KpiRow = RepRow & {
  gelisOrani: number; // gelen / randevu  (%)
  opVerim: number; // operasyon / gelen  (%)
  score: number; // 0-100 bileşik skor
  band: KpiBand;
  strong: string; // en güçlü yön
  weak: string; // en zayıf yön
};

/**
 * Temsilci KPI'si. Skor takım-içi normalize edilir (her metriğin lideri tam puan)
 * ve ağırlıklandırılır: Operasyon %40 · Hasta %20 · Randevu %20 · Geliş oranı %20.
 * Operasyon (sonuç) en yüksek ağırlıkta; hacim ve kalite (no-show) dengelenir.
 */
// Performans KPI sayfasının standart (varsayılan) temsilci kadrosu — 2026-08-04'te
// yönetici tarafından elle onaylandı. "Kullanıcılar" seçicisinde "Varsayılana dön"
// bu listeye döner. Kadro değişince (işe giriş/çıkış) buradan güncellenir.
// Temsilci D, Temsilci B, Temsilci C, Temsilci A, Temsilci E, Temsilci F, Temsilci G, Temsilci H, Temsilci I
const STANDARD_KPI_REP_IDS = [24, 1051, 1105, 22, 1103, 1101, 43, 46, 1098];

/** Performans KPI sayfasındaki "kullanıcı ekle/çıkar" seçici için aday listesi. */
export async function getRepCandidates() {
  return db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(and(sql`${users.id} != 900001`, await currentTenantWhere(users)))
    .orderBy(users.name);
}

export async function getRepKpi(session: SessionUser, from: string, to: string, repIds?: number[]) {
  // repIds verilmezse standart kadro kullanılır (aktivite/rol filtresi yok — kadro elle onaylı).
  const { rows, totals } = await getRepPerformance(session, from, to, repIds ?? STANDARD_KPI_REP_IDS);

  const maxOp = Math.max(1, ...rows.map((r) => r.operasyon));
  const maxHasta = Math.max(1, ...rows.map((r) => r.hasta));
  const maxRandevu = Math.max(1, ...rows.map((r) => r.randevu));

  const scored: KpiRow[] = rows
    .map((r) => {
      const gelis = r.randevu > 0 ? r.gelen / r.randevu : 0;
      const opVerim = r.gelen > 0 ? r.operasyon / r.gelen : 0;
      const nOp = r.operasyon / maxOp;
      const nHasta = r.hasta / maxHasta;
      const nRand = r.randevu / maxRandevu;
      const score = Math.round(100 * (0.4 * nOp + 0.2 * nHasta + 0.2 * nRand + 0.2 * gelis));

      // En güçlü / en zayıf yön (normalize edilmiş metrikler üzerinden)
      const metrics: { key: string; label: string; val: number }[] = [
        { key: "op", label: "Operasyon", val: nOp },
        { key: "hasta", label: "Hasta hacmi", val: nHasta },
        { key: "randevu", label: "Randevu hacmi", val: nRand },
        { key: "gelis", label: "Geliş oranı", val: gelis },
      ];
      const sorted = [...metrics].sort((a, b) => b.val - a.val);

      return {
        ...r,
        gelisOrani: Math.round(gelis * 100),
        opVerim: Math.round(opVerim * 100),
        score,
        band: (score >= 60 ? "yuksek" : score >= 30 ? "orta" : "dusuk") as KpiBand,
        strong: sorted[0].label,
        weak: sorted[sorted.length - 1].label,
      };
    })
    .sort((a, b) => b.score - a.score);

  return { rows: scored, totals };
}
