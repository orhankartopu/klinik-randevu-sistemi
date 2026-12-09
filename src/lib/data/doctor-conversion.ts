import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { cleanDoctorName } from "@/lib/utils";

export type DoctorConversion = {
  doctorId: number; name: string; examined: number; converted: number; rate: number; top: boolean;
};
export type YearlyConversion = { yil: number; examined: number; operated: number; rate: number };
export type ConversionView = {
  doctors: DoctorConversion[];
  overall: { examined: number; converted: number; rate: number };
  appts: { randevu: number; operasyon: number; ratio: number };
  yearly: YearlyConversion[];
  minSample: number;
};

const N = (v: unknown) => Number(v) || 0;
const MIN_SAMPLE = 20; // gürültüyü ele: en az 20 muayene hastası

/**
 * Doktor bazında "yatış oranı" = muayeneye GELEN (type=randevu, status=geldi) hastalardan,
 * AYNI doktorda operasyona (type=operasyon, iptal değil) dönenlerin oranı.
 * + klinik geneli dönüşüm + ham randevu/operasyon sayıları.
 */
export async function getDoctorConversion(): Promise<ConversionView> {
  const rows = (await db.execute(sql`
    with exam as (
      select distinct a.doctor_id, a.patient_id
      from appointments a
      where a.type = 'randevu' and a.status = 'geldi' and a.doctor_id is not null
    ),
    op as (
      select distinct doctor_id, patient_id
      from appointments where type = 'operasyon' and status <> 'iptal' and doctor_id is not null
    )
    select d.id doctor_id, d.name,
      count(distinct e.patient_id)::int examined,
      count(distinct case when o.patient_id is not null then e.patient_id end)::int converted
    from exam e
    join doctors d on d.id = e.doctor_id
    left join op o on o.doctor_id = e.doctor_id and o.patient_id = e.patient_id
    group by d.id, d.name
    having count(distinct e.patient_id) >= ${MIN_SAMPLE}
  `) as unknown as { rows: Array<{ doctor_id: number; name: string; examined: number; converted: number }> }).rows;

  // Aynı temizlenmiş isimli mükerrer doktor kayıtlarını birleştir
  const byName = new Map<string, DoctorConversion>();
  for (const r of rows) {
    const name = cleanDoctorName(r.name) || r.name || `#${r.doctor_id}`;
    const ex = byName.get(name);
    if (ex) {
      ex.examined += N(r.examined);
      ex.converted += N(r.converted);
    } else {
      byName.set(name, { doctorId: N(r.doctor_id), name, examined: N(r.examined), converted: N(r.converted), rate: 0, top: false });
    }
  }
  const doctors = Array.from(byName.values()).map((d) => ({
    ...d, rate: d.examined ? Math.round((1000 * d.converted) / d.examined) / 10 : 0,
  })).sort((a, b) => b.rate - a.rate);
  if (doctors.length) doctors[0].top = true; // en yüksek yatış oranı

  // Klinik geneli (herhangi bir doktorda muayene→operasyon)
  const ov = (await db.execute(sql`
    with exam as (select distinct patient_id from appointments where type='randevu' and status='geldi'),
         op as (select distinct patient_id from appointments where type='operasyon' and status<>'iptal')
    select (select count(*) from exam)::int examined,
           (select count(*) from exam e where exists (select 1 from op o where o.patient_id=e.patient_id))::int converted
  `) as unknown as { rows: Array<{ examined: number; converted: number }> }).rows[0];
  const oe = N(ov?.examined), oc = N(ov?.converted);

  const ac = (await db.execute(sql`
    select count(*) filter (where type='randevu' and status<>'iptal')::int randevu,
           count(*) filter (where type='operasyon' and status<>'iptal')::int operasyon
    from appointments
  `) as unknown as { rows: Array<{ randevu: number; operasyon: number }> }).rows[0];
  const ar = N(ac?.randevu), ao = N(ac?.operasyon);

  // Yıl yıl: o yıl muayeneye gelen hasta vs o yıl operasyon olan hasta (yıl-içi oran)
  const yr = (await db.execute(sql`
    with exam as (
      select distinct extract(year from a.date)::int yil, a.patient_id
      from appointments a where a.type='randevu' and a.status='geldi' and a.date is not null
    ),
    op as (
      select distinct extract(year from date)::int yil, patient_id
      from appointments where type='operasyon' and status<>'iptal' and date is not null
    )
    select e.yil,
      count(distinct e.patient_id)::int examined,
      (select count(distinct o.patient_id) from op o where o.yil = e.yil)::int operated
    from exam e group by e.yil order by e.yil
  `) as unknown as { rows: Array<{ yil: number; examined: number; operated: number }> }).rows;
  const yearly: YearlyConversion[] = yr.map((r) => ({
    yil: N(r.yil), examined: N(r.examined), operated: N(r.operated),
    rate: N(r.examined) ? Math.round((1000 * N(r.operated)) / N(r.examined)) / 10 : 0,
  }));

  return {
    doctors,
    overall: { examined: oe, converted: oc, rate: oe ? Math.round((1000 * oc) / oe) / 10 : 0 },
    appts: { randevu: ar, operasyon: ao, ratio: ar ? Math.round((1000 * ao) / ar) / 10 : 0 },
    yearly,
    minSample: MIN_SAMPLE,
  };
}
