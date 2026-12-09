import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getCurrentTenantId } from "@/lib/tenant";

export type SecondCallRow = {
  patientId: number;
  fullName: string | null;
  phone: string | null;
  city: string | null;
  createdAt: string;
  repName: string | null;
  closeStatus: string | null;
};

/**
 * 2. Arama havuzu (ORTAK): bugünden geriye 7 gün içinde kaydı açılmış, AKTİF randevusu
 * olmayan (randevu almamış / ulaşılamamış) hastalar. Placeholder/geçersiz telefonlar ve
 * daha önce 2. araması yapılmış olanlar hariç. Tüm temsilciler aynı havuzu görür.
 */
export async function getSecondCallQueue(): Promise<{ rows: SecondCallRow[]; total: number }> {
  const tid = await getCurrentTenantId();
  const res = (await db.execute(sql`
    select p.id, p.full_name, p.phone, p.city,
           to_char(p.created_at, 'YYYY-MM-DD HH24:MI') created_at,
           u.name rep_name,
           (select i.close_status from interviews i
             where i.patient_id = p.id order by i.created_at desc limit 1) close_status
    from patients p
    left join users u on u.id = p.representative_id
    where p.tenant_id = ${tid}
      and p.patient_type = 'turk'
      and p.created_at >= (timezone('Europe/Istanbul', now()) - interval '7 days')
      and p.phone_key10 is not null and length(p.phone_key10) = 10
      and p.phone_key10 !~ '^(.)\\1{9}$'
      and not exists (select 1 from appointments a where a.patient_id = p.id and a.status <> 'iptal')
      and not exists (select 1 from second_call_log s where s.patient_id = p.id)
    order by p.created_at desc
    limit 500
  `) as unknown as {
    rows: Array<{ id: number; full_name: string | null; phone: string | null; city: string | null;
      created_at: string; rep_name: string | null; close_status: string | null }>;
  }).rows;

  const rows: SecondCallRow[] = res.map((r) => ({
    patientId: Number(r.id),
    fullName: r.full_name,
    phone: r.phone,
    city: r.city,
    createdAt: r.created_at,
    repName: r.rep_name,
    closeStatus: r.close_status,
  }));
  return { rows, total: rows.length };
}

export type SecondCallRepStat = {
  repName: string;
  bugun: number;
  hafta: number;
  toplam: number;
  ulasildi: number;
  ulasilamadi: number;
  randevu: number;
};
export type SecondCallLogItem = {
  id: number; patientId: number; repName: string; patientName: string | null; result: string; at: string;
};

const RESULT_LABEL: Record<string, string> = {
  ulasildi: "Ulaşıldı", ulasilamadi: "Ulaşılamadı", randevu_aldi: "Randevu Aldı",
};
export const secondCallResultLabel = (r: string) => RESULT_LABEL[r] ?? r;

/** Yönetici/süperadmin logu: kim kaç kişi aradı + son hareketler. */
export async function getSecondCallLog(): Promise<{ stats: SecondCallRepStat[]; recent: SecondCallLogItem[] }> {
  const tid = await getCurrentTenantId();
  const statRes = (await db.execute(sql`
    select coalesce(rep_name, '?') rep_name,
      count(*) filter (where created_at::date = (timezone('Europe/Istanbul', now()))::date)::int bugun,
      count(*) filter (where created_at >= (timezone('Europe/Istanbul', now()) - interval '7 days'))::int hafta,
      count(*)::int toplam,
      count(*) filter (where result = 'ulasildi')::int ulasildi,
      count(*) filter (where result = 'ulasilamadi')::int ulasilamadi,
      count(*) filter (where result = 'randevu_aldi')::int randevu
    from second_call_log
    where tenant_id = ${tid}
    group by rep_name
    order by hafta desc, toplam desc
  `) as unknown as { rows: Array<Record<string, unknown>> }).rows;

  const stats: SecondCallRepStat[] = statRes.map((r) => ({
    repName: String(r.rep_name ?? "?"),
    bugun: Number(r.bugun) || 0,
    hafta: Number(r.hafta) || 0,
    toplam: Number(r.toplam) || 0,
    ulasildi: Number(r.ulasildi) || 0,
    ulasilamadi: Number(r.ulasilamadi) || 0,
    randevu: Number(r.randevu) || 0,
  }));

  const recentRes = (await db.execute(sql`
    select s.id, s.patient_id, coalesce(s.rep_name,'?') rep_name, p.full_name,
           s.result, to_char(s.created_at, 'DD.MM HH24:MI') at
    from second_call_log s
    left join patients p on p.id = s.patient_id
    where s.tenant_id = ${tid}
    order by s.created_at desc
    limit 100
  `) as unknown as {
    rows: Array<{ id: number; patient_id: number; rep_name: string; full_name: string | null; result: string; at: string }>;
  }).rows;

  const recent: SecondCallLogItem[] = recentRes.map((r) => ({
    id: Number(r.id), patientId: Number(r.patient_id), repName: r.rep_name, patientName: r.full_name, result: r.result, at: r.at,
  }));
  return { stats, recent };
}
