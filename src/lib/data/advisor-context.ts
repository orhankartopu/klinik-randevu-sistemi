import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Sesli Danışman için kompakt GERÇEK-VERİ anlık görüntüsü.
 * Danışman AI buna dayanarak konuşur — sayı uydurmaz. Kişi-bazlı para İÇERMEZ.
 */
export async function getAdvisorContext(tenantScope: string = "ALL"): Promise<string> {
  const N = (v: unknown) => Number(v) || 0;
  // AI context tenant izolasyonu (main db owner RLS'yi bypass ettiği için AÇIK filtre):
  // platform (superadmin) → tümü; diğer → yalnız kendi tenant'ı.
  const tid = tenantScope === "ALL" ? null : Number(tenantScope);
  const tf = tid == null ? sql`` : sql` and tenant_id = ${tid}`;
  const tfa = tid == null ? sql`` : sql` and a.tenant_id = ${tid}`;
  const tfp = tid == null ? sql`` : sql` and p.tenant_id = ${tid}`;
  const one = async (q: ReturnType<typeof sql>) =>
    ((await db.execute(q)) as unknown as { rows: Record<string, unknown>[] }).rows;

  const [today, week, busy, calls, seg] = await Promise.all([
    // Bugün randevu durumları
    one(sql`select
      count(*)::int total,
      count(*) filter (where status='geldi')::int geldi,
      count(*) filter (where status='bekliyor')::int bekliyor,
      count(*) filter (where status='gelmedi')::int gelmedi,
      count(*) filter (where status='ulasilamadi')::int ulasilamadi
      from appointments where date=(now() at time zone 'Europe/Istanbul')::date${tf}`),
    // Son 7 gün no-show
    one(sql`select
      round(100.0*count(*) filter (where status='gelmedi')/nullif(count(*) filter (where status in ('geldi','gelmedi','ulasilamadi')),0),1) noshow
      from appointments where date >= current_date-7 and date < current_date${tf}`),
    // Bu hafta en yoğun doktor
    one(sql`select d.name, count(*)::int c from appointments a join doctors d on d.id=a.doctor_id
      where a.date >= current_date-7${tfa} group by d.name order by c desc limit 1`),
    // Çağrı analizi: sonuç dağılımı (analiz edilmiş çağrılardan)
    one(sql`select
      count(*) filter (where summary ~* 'randevu (oluşturuldu|planlandı|netleşti|verildi|onaylan)')::int booked,
      count(*) filter (where summary ~* 'düşüne|tekrar aray|netleşmedi')::int lost,
      count(*)::int toplam
      from call_logs where ai_status='done' and summary is not null${tf}`),
    // Segment: aktif/pasif kabaca
    one(sql`select
      count(*) filter (where p.id in (select patient_id from appointments where date>=current_date-365${tf}))::int aktif_yil
      from patients p where 1=1${tfp} limit 1`),
  ]);

  const feeRows = ((await db.execute(sql`
    select distinct on (category, currency) category, currency, amount_tl
    from exam_fee where effective_from <= (now() at time zone 'Europe/Istanbul')::date
    order by category, currency, effective_from desc, id desc
  `)) as unknown as { rows: Record<string, unknown>[] }).rows;
  const feeStr = (() => {
    const yerli = feeRows.find((r) => r.category === 'yerli');
    const yab = feeRows.filter((r) => r.category === 'yabanci').map((r) => `${Number(r.amount_tl)} ${r.currency}`).join(' veya ');
    const parts: string[] = [];
    if (yerli) parts.push(`yerli ${Number(yerli.amount_tl).toLocaleString('tr-TR')} TL`);
    if (yab) parts.push(`yurtdışı ${yab}`);
    return parts.join(', ');
  })();
  const t = today[0] ?? {}, w = week[0] ?? {}, b = busy[0] ?? {}, c = calls[0] ?? {}, s = seg[0] ?? {};
  const bugunTarih = new Date().toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "full" });

  return [
    `Bugün: ${bugunTarih}.`,
    `Bugünkü randevular: toplam ${N(t.total)} — gelen ${N(t.geldi)}, bekleyen ${N(t.bekliyor)}, gelmeyen ${N(t.gelmedi)}, ulaşılamadı ${N(t.ulasilamadi)}.`,
    `Son 7 gün no-show oranı: %${N(w.noshow)}.`,
    b.name ? `Bu hafta en yoğun doktor: ${b.name} (${N(b.c)} randevu).` : ``,
    `Analiz edilen ${N(c.toplam)} çağrıda: ${N(c.booked)} randevuya döndü, ${N(c.lost)} "düşüneceğim/arayacağım" ile kaybedildi.`,
    `Çağrı analizinden çıkan en büyük kayıp nedeni: FİYAT OPAKLIĞI — hastalar işlem fiyatını muayene öncesi öğrenemeyince tereddüt edip vazgeçiyor. Ayrıca muayene ücreti tutarsızlığı (2500/4000/4300 TL farklı söyleniyor).`,
    feeStr ? `Muayene ücreti: ${feeStr} (yurtdışında Rus/Arap/İngiliz hasta USD, diğer yabancılar EUR öder). İşlem/operasyon ücreti muayenede duruma göre doktor belirler (temsilci sabit rakam söylemez).` : "",
    `Not: gelir/ciro bilgisini rakamla söyleme; "daha değerli / yüksek gelir getiren profil" gibi göreceli konuş.`,
  ].filter(Boolean).join(" ");
}
