import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { FOCUS_REP_IDS } from "@/lib/data/call-qa";

export type RepBookingFunnel = {
  repId: number;
  name: string;
  verilen: number; // son 1 yıl verilen randevu (type='randevu')
  tarihDegisti: number; // sonradan tarihi (gün) değiştirilen
  gelmeyen: number; // gelmedi + ulasilamadi
  geldi: number; // muayeneye geldi
  geldiOp: number; // geldi + sonra operasyon oldu
  geldiIslemsiz: number; // geldi ama operasyon yok
  bekliyor: number; // tarihi gelmemiş / bekleyen
  iptal: number; // iptal
};

/**
 * 4 TR temsilcinin (Temsilci A/Temsilci B/Temsilci D/Temsilci C) son `days` günde verdiği randevuların
 * huni metrikleri: tarih değiştirme, gelmeyen, gelip işlem olmayan, operasyona dönüşen.
 *
 * - Temel (payda): temsilcinin verdiği (representativeId) type='randevu' kayıtlar,
 *   son `days` günde oluşturulmuş.
 * - "Tarih değişti": o hastaya ait bir randevu_duzenle logunda "önceki tarih" GÜN olarak
 *   yeni tarihten farklıysa (saat-içi değişiklik sayılmaz).
 * - "Operasyona dönüşen": geldi + hastanın iptal olmayan bir operasyon kaydı var.
 * Status'ler kesişmez: geldi + gelmeyen + bekliyor + iptal = verilen.
 */
export async function getRepBookingFunnel(days = 365): Promise<RepBookingFunnel[]> {
  const ids = sql.join(FOCUS_REP_IDS.map((id) => sql`${id}`), sql`, `);
  const rows = (
    (await db.execute(sql`
      with base as (
        select a.id, a.patient_id, a.representative_id as rep, a.status,
          exists (
            select 1 from activity_logs l
            where l.patient_id = a.patient_id and l.action = 'randevu_duzenle'
              and l.detail like '%önceki tarih:%'
              and substring(l.detail from 'güncellendi: ([0-9]{4}-[0-9]{2}-[0-9]{2})')
                  is distinct from substring(l.detail from 'önceki tarih: ([0-9]{4}-[0-9]{2}-[0-9]{2})')
          ) as rescheduled,
          exists (
            select 1 from appointments o
            where o.patient_id = a.patient_id and o.type = 'operasyon' and o.status <> 'iptal'
          ) as operated
        from appointments a
        where a.tenant_id = 1 and a.type = 'randevu'
          and a.representative_id in (${ids})
          and a.created_at >= now() - make_interval(days => ${days})
      )
      select u.id as rep_id, u.name,
        count(*)::int as verilen,
        count(*) filter (where b.rescheduled)::int as tarih_degisti,
        count(*) filter (where b.status in ('gelmedi','ulasilamadi'))::int as gelmeyen,
        count(*) filter (where b.status = 'geldi')::int as geldi,
        count(*) filter (where b.status = 'geldi' and b.operated)::int as geldi_op,
        count(*) filter (where b.status = 'geldi' and not b.operated)::int as geldi_islemsiz,
        count(*) filter (where b.status = 'bekliyor')::int as bekliyor,
        count(*) filter (where b.status = 'iptal')::int as iptal
      from base b join users u on u.id = b.rep
      group by u.id, u.name
      order by verilen desc
    `)) as unknown as {
      rows: {
        rep_id: number;
        name: string;
        verilen: number;
        tarih_degisti: number;
        gelmeyen: number;
        geldi: number;
        geldi_op: number;
        geldi_islemsiz: number;
        bekliyor: number;
        iptal: number;
      }[];
    }
  ).rows;

  return rows.map((r) => ({
    repId: Number(r.rep_id),
    name: String(r.name),
    verilen: Number(r.verilen),
    tarihDegisti: Number(r.tarih_degisti),
    gelmeyen: Number(r.gelmeyen),
    geldi: Number(r.geldi),
    geldiOp: Number(r.geldi_op),
    geldiIslemsiz: Number(r.geldi_islemsiz),
    bekliyor: Number(r.bekliyor),
    iptal: Number(r.iptal),
  }));
}
