import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Mükerrer Takip: yeni sistemde (hasta_ekle) elle açılan ve telefonu (son 10 hane)
 * daha önce başka bir kayıtta bulunan hastalar. Aynı-rakam/placeholder ve geçersiz hariç.
 */
// PERF: created'i activity_logs'tan (küçük ~1900 satır) sür + MATERIALIZED ile sabitle;
// aynı-rakam regex'ini (!~ '^(.)\1{9}$') created'in WHERE'inden çıkardık çünkü regex,
// planlayıcıyı 234K hastanın TAMAMINI seq-scan etmeye zorluyordu (~6sn × 3 sorgu = sayfa
// açılmıyordu). Regex artık küçük materialized set üzerinde dups'ta uygulanıyor → ~285ms.
const DUPS_CTE = sql`
  with created as materialized (
    select distinct p.id, p.full_name, p.phone, p.phone_key10, p.representative_id, p.created_at, p.tenant_id
    from activity_logs a
    join patients p on p.id = a.patient_id
    where a.action = 'hasta_ekle'
      and p.phone_key10 is not null and length(p.phone_key10) = 10
  ),
  dups as (
    select c.*,
      exists (select 1 from patients o
              where o.tenant_id = c.tenant_id and o.phone_key10 = c.phone_key10
                and o.id <> c.id and o.created_at < c.created_at) as is_dup
    from created c
    where c.phone_key10 !~ '^(.)\\1{9}$'
  )`;

export type DupSummary = {
  newTotal: number; dupTotal: number; pct: number;
  first: string; last: string; daysWith: number; nDays: number; maxDay: string; maxDayN: number;
};
export type DupDaily = { gun: string; tot: number; dup: number };
export type DupPerRep = { name: string; role: string; count: number };
export type DupDetail = {
  dt: string; id: number; name: string; phone: string; rep: string;
  origId: number; origName: string; origCreated: string; origSrc: string;
};

function rows(res: unknown): Record<string, unknown>[] {
  return ((res as { rows?: Record<string, unknown>[] }).rows) ?? [];
}
const N = (v: unknown) => Number(v) || 0;
const S = (v: unknown) => (v == null ? "" : String(v));

export async function getDuplicateReport(): Promise<{
  summary: DupSummary; daily: DupDaily[]; perRep: DupPerRep[]; detail: DupDetail[];
}> {
  const dailyRes = rows(
    await db.execute(sql`${DUPS_CTE}
      select to_char(created_at,'YYYY-MM-DD') gun, count(*)::int tot,
             count(*) filter (where is_dup)::int dup
      from dups group by 1 order by 1`),
  );
  const daily: DupDaily[] = dailyRes.map((r) => ({ gun: S(r.gun), tot: N(r.tot), dup: N(r.dup) }));

  const perRepRes = rows(
    await db.execute(sql`${DUPS_CTE}
      select coalesce(u.name,'?') name, coalesce(u.role::text,'-') role, count(*)::int c
      from dups d left join users u on u.id = d.representative_id
      where d.is_dup group by u.name, u.role order by 3 desc`),
  );
  const perRep: DupPerRep[] = perRepRes.map((r) => ({ name: S(r.name), role: S(r.role), count: N(r.c) }));

  const detailRes = rows(
    await db.execute(sql`${DUPS_CTE}
      select to_char(d.created_at,'YYYY-MM-DD HH24:MI') dt, d.id::int id, d.full_name name, d.phone phone,
             coalesce(u.name,'?') rep, o.id::int orig_id, o.full_name orig_name,
             to_char(o.created_at,'YYYY-MM-DD') orig_created,
             case when o.representative_id is null then 'import/eski kayıt' else coalesce(ou.name,'?') end orig_src
      from dups d
      left join users u on u.id = d.representative_id
      left join lateral (
        select * from patients o2
        where o2.tenant_id = d.tenant_id and o2.phone_key10 = d.phone_key10
          and o2.id <> d.id and o2.created_at < d.created_at
        order by o2.created_at limit 1
      ) o on true
      left join users ou on ou.id = o.representative_id
      where d.is_dup order by d.created_at desc`),
  );
  const detail: DupDetail[] = detailRes.map((r) => ({
    dt: S(r.dt), id: N(r.id), name: S(r.name), phone: S(r.phone), rep: S(r.rep),
    origId: N(r.orig_id), origName: S(r.orig_name), origCreated: S(r.orig_created), origSrc: S(r.orig_src),
  }));

  const newTotal = daily.reduce((a, d) => a + d.tot, 0);
  const dupTotal = daily.reduce((a, d) => a + d.dup, 0);
  const withDup = daily.filter((d) => d.dup > 0);
  const maxDay = withDup.reduce<DupDaily | null>((m, d) => (!m || d.dup > m.dup ? d : m), null);
  const summary: DupSummary = {
    newTotal, dupTotal,
    pct: newTotal ? Math.round((1000 * dupTotal) / newTotal) / 10 : 0,
    first: daily[0]?.gun ?? "-", last: daily[daily.length - 1]?.gun ?? "-",
    daysWith: withDup.length, nDays: daily.length,
    maxDay: maxDay?.gun ?? "-", maxDayN: maxDay?.dup ?? 0,
  };

  return { summary, daily, perRep, detail };
}
