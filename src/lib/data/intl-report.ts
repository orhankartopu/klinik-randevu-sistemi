import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Uluslararası hasta göstergeleri (Sağlık Bakanlığı sağlık turizmi denetimi için):
 * yıl içindeki yabancı hasta / operasyon sayısı, ülke kırılımı, randevu ve tedavi
 * bekleme süreleri. Yalnız toplu sayılar döner — ad, telefon vb. kişisel veri YOK.
 *
 * Yabancı hasta = patient_type 'yabanci' VEYA yurt dışı telefon numarası.
 * Ülke: önce serbest metin `country` alanı (TR/AR/EN yazımları normalize edilir),
 * çözülemezse telefonun ülke kodu.
 */

type Row = Record<string, unknown>;
const N = (v: unknown) => Number(v) || 0;
const rows = (res: unknown): Row[] => ((res as { rows?: Row[] }).rows ?? []);

export type IntlCountry = { country: string; patients: number; operations: number; visits: number };
export type IntlMonth = { month: number; patients: number; operations: number; visits: number };
export type IntlReport = {
  year: number;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD (bugün veya yıl sonu)
  generatedAt: string; // ISO
  totals: { patients: number; visits: number; examinations: number; operations: number; countries: number };
  months: IntlMonth[];
  countries: IntlCountry[];
  waiting: {
    appointment: { n: number; median: number; avg: number; max: number };
    treatment: { n: number; median: number; avg: number; sameDayPct: number };
  };
};

const FOREIGN = sql.raw(`(p.patient_type = 'yabanci' OR (length(regexp_replace(coalesce(p.phone,''),'\\D','','g')) >= 10 AND regexp_replace(coalesce(p.phone,''),'\\D','','g') !~ '^(90|0|5)'))`);

// --- ülke çözümleme --------------------------------------------------------

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[ةه](?=\s|$)/g, "ه")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const TURKEY = "Türkiye";
// anahtar = fold() edilmiş yazım
const COUNTRY_ALIASES: Record<string, string[]> = {
  Türkiye: ["turkiye", "turkey", "tr", "تركيا", "ترکیه", "istanbul", "ankara", "izmir", "bursa"],
  Bulgaristan: ["bulgaristan", "bulgaria", "bulgarie", "българия", "bulgarya"],
  Romanya: ["romanya", "romania", "roumanie", "rom", "românia"],
  Cezayir: ["cezayir", "algeria", "algerie", "الجزائر", "الجزاءر", "الجزاير", "الجزائر العاصمة"],
  Irak: ["irak", "iraq", "العراق", "عراق"],
  "Suudi Arabistan": ["suudi arabistan", "saudi arabia", "السعوديه", "السعودية", "المملكه العربيه السعوديه", "المملكة العربية السعودية", "الرياض", "جده", "جدة"],
  Libya: ["libya", "ليبيا", "طرابلس"],
  Tunus: ["tunus", "tunisia", "tunisie", "تونس"],
  Suriye: ["suriye", "syria", "سوريا"],
  Kuveyt: ["kuveyt", "kuwait", "الكويت"],
  Katar: ["katar", "qatar", "قطر"],
  Sudan: ["sudan", "السودان"],
  Yemen: ["yemen", "اليمن"],
  Mısır: ["misir", "egypt", "مصر"],
  Ürdün: ["urdun", "jordan", "الاردن"],
  Fas: ["fas", "morocco", "maroc", "المغرب"],
  "Birleşik Arap Emirlikleri": ["birlesik arap emirlikleri", "bae", "uae", "الامارات", "دبي"],
  İtalya: ["italya", "italy", "italia"],
  Kazakistan: ["kazakistan", "kazakhstan", "казахстан"],
  Sırbistan: ["sirbistan", "serbia", "srbija", "србија"],
  Rusya: ["rusya", "russia", "россия"],
  Ukrayna: ["ukrayna", "ukraine", "украина", "україна"],
  Özbekistan: ["ozbekistan", "uzbekistan", "узбекистан"],
  Azerbaycan: ["azerbaycan", "azerbaijan", "azerbaycan", "azərbaycan"],
  Gürcistan: ["gurcistan", "georgia"],
  Türkmenistan: ["turkmenistan"],
  Kırgızistan: ["kirgizistan", "kyrgyzstan"],
  Almanya: ["almanya", "germany", "deutschland"],
  "Birleşik Krallık": ["ingiltere", "birlesik krallik", "united kingdom", "uk", "england", "londra", "london"],
  Fransa: ["fransa", "france"],
  Hollanda: ["hollanda", "netherlands", "nederland"],
  Belçika: ["belcika", "belgium", "belgique"],
  Avusturya: ["avusturya", "austria", "osterreich"],
  İsviçre: ["isvicre", "switzerland", "schweiz", "suisse"],
  Polonya: ["polonya", "poland"],
  Macaristan: ["macaristan", "hungary"],
  Yunanistan: ["yunanistan", "greece"],
  Kosova: ["kosova", "kosovo"],
  Arnavutluk: ["arnavutluk", "albania", "shqiperia"],
  "Kuzey Makedonya": ["makedonya", "kuzey makedonya", "north macedonia", "macedonia"],
  "Bosna-Hersek": ["bosna", "bosna hersek", "bosnia"],
  Moldova: ["moldova"],
  İran: ["iran", "ایران"],
  Afganistan: ["afganistan", "afghanistan"],
  "Amerika Birleşik Devletleri": ["amerika birlesik devletleri", "abd", "usa", "united states", "amerika"],
  Kanada: ["kanada", "canada"],
  Nijerya: ["nijerya", "nigeria"],
  Somali: ["somali", "somalia"],
  "Sri Lanka": ["sri lanka"],
  İsveç: ["isvec", "sweden"],
  Norveç: ["norvec", "norway"],
  Danimarka: ["danimarka", "denmark"],
  İspanya: ["ispanya", "spain"],
};
const ALIAS = new Map<string, string>();
for (const [country, list] of Object.entries(COUNTRY_ALIASES)) {
  ALIAS.set(fold(country), country);
  for (const a of list) ALIAS.set(fold(a), country);
}

// en uzun önek eşleşmesi kazanır
const DIAL: [string, string][] = [
  ["359", "Bulgaristan"], ["40", "Romanya"], ["213", "Cezayir"], ["964", "Irak"], ["966", "Suudi Arabistan"],
  ["218", "Libya"], ["216", "Tunus"], ["963", "Suriye"], ["965", "Kuveyt"], ["974", "Katar"], ["249", "Sudan"],
  ["967", "Yemen"], ["20", "Mısır"], ["962", "Ürdün"], ["212", "Fas"], ["971", "Birleşik Arap Emirlikleri"],
  ["39", "İtalya"], ["381", "Sırbistan"], ["380", "Ukrayna"], ["998", "Özbekistan"], ["994", "Azerbaycan"],
  ["995", "Gürcistan"], ["993", "Türkmenistan"], ["996", "Kırgızistan"], ["49", "Almanya"], ["44", "Birleşik Krallık"],
  ["33", "Fransa"], ["31", "Hollanda"], ["32", "Belçika"], ["43", "Avusturya"], ["41", "İsviçre"], ["48", "Polonya"],
  ["36", "Macaristan"], ["30", "Yunanistan"], ["383", "Kosova"], ["355", "Arnavutluk"], ["389", "Kuzey Makedonya"],
  ["387", "Bosna-Hersek"], ["373", "Moldova"], ["98", "İran"], ["93", "Afganistan"], ["234", "Nijerya"],
  ["252", "Somali"], ["94", "Sri Lanka"], ["46", "İsveç"], ["47", "Norveç"], ["45", "Danimarka"], ["34", "İspanya"],
  ["352", "Lüksemburg"], ["77", "Kazakistan"], ["7", "Rusya"], ["1", "ABD / Kanada"],
].sort((a, b) => b[0].length - a[0].length) as [string, string][];

const UNKNOWN = "Belirtilmemiş";

function resolveCountry(countryText: string, phoneDigits: string): string {
  const t = fold(countryText || "");
  if (t) {
    const hit = ALIAS.get(t) ?? ALIAS.get(t.split(" ")[0]);
    if (hit && hit !== TURKEY) return hit;
  }
  let d = phoneDigits || "";
  if (d.startsWith("00")) d = d.slice(2);
  const looksTurkish = /^(90|0|5)/.test(d);
  if (d.length >= 10 && !looksTurkish) {
    for (const [code, c] of DIAL) if (d.startsWith(code)) return c;
  }
  return UNKNOWN;
}

// --- rapor -----------------------------------------------------------------

export async function getIntlReport(year = 2026): Promise<IntlReport> {
  const start = `${year}-01-01`;
  const todayRes = await db.execute(sql`select (now() at time zone 'Europe/Istanbul')::date::text as d`);
  const today = String(rows(todayRes)[0]?.d);
  const yearEnd = `${year}-12-31`;
  const end = today < yearEnd ? today : yearEnd;

  // Bu dönemde en az bir kez "geldi" olan yabancı hastaların ziyaretleri
  const visitRes = await db.execute(sql`
    select p.id as pid, coalesce(p.country,'') as country,
           regexp_replace(coalesce(p.phone,''),'\\D','','g') as phone,
           a.type::text as type, extract(month from a.date)::int as m
    from appointments a join patients p on p.id = a.patient_id
    where ${FOREIGN} and a.status = 'geldi' and a.date between ${start}::date and ${end}::date
  `);

  const months: IntlMonth[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, patients: 0, operations: 0, visits: 0 }));
  const monthPatients = months.map(() => new Set<number>());
  const byPatient = new Map<number, { country: string; ops: number; visits: number }>();
  let examinations = 0;
  let operations = 0;
  let visits = 0;
  for (const r of rows(visitRes)) {
    const pid = N(r.pid);
    const m = N(r.m) - 1;
    let p = byPatient.get(pid);
    if (!p) {
      p = { country: resolveCountry(String(r.country), String(r.phone)), ops: 0, visits: 0 };
      byPatient.set(pid, p);
    }
    p.visits++;
    visits++;
    months[m].visits++;
    monthPatients[m].add(pid);
    if (r.type === "operasyon") {
      p.ops++;
      operations++;
      months[m].operations++;
    } else if (r.type === "randevu") examinations++;
  }
  months.forEach((mo, i) => (mo.patients = monthPatients[i].size));

  const cMap = new Map<string, IntlCountry>();
  for (const p of byPatient.values()) {
    const c = cMap.get(p.country) ?? { country: p.country, patients: 0, operations: 0, visits: 0 };
    c.patients++;
    c.operations += p.ops;
    c.visits += p.visits;
    cMap.set(p.country, c);
  }
  const countries = [...cMap.values()].sort((a, b) => {
    if ((a.country === UNKNOWN) !== (b.country === UNKNOWN)) return a.country === UNKNOWN ? 1 : -1;
    return b.patients - a.patients || b.operations - a.operations || a.country.localeCompare(b.country, "tr");
  });

  // Randevu bekleme: kaydın oluşturulduğu gün → muayene günü
  const apptRes = await db.execute(sql`
    select count(*) as n,
           coalesce(percentile_cont(0.5) within group (order by a.date - a.created_at::date), 0) as median,
           coalesce(avg(a.date - a.created_at::date), 0) as avg,
           coalesce(max(a.date - a.created_at::date), 0) as max
    from appointments a join patients p on p.id = a.patient_id
    where ${FOREIGN} and a.type = 'randevu' and a.status = 'geldi'
      and a.date between ${start}::date and ${end}::date
      and a.date >= a.created_at::date
  `);
  // Tedavi bekleme: son muayene günü → operasyon günü (365 gün içinde muayenesi olanlar)
  const trtRes = await db.execute(sql`
    with ops as (
      select a.patient_id, a.date from appointments a join patients p on p.id = a.patient_id
      where ${FOREIGN} and a.type = 'operasyon' and a.status = 'geldi'
        and a.date between ${start}::date and ${end}::date
    ), w as (
      select o.date - (select max(b.date) from appointments b
                       where b.patient_id = o.patient_id and b.type = 'randevu' and b.status = 'geldi'
                         and b.date <= o.date and b.date > o.date - 365) as d
      from ops o
    )
    select count(d) as n,
           coalesce(percentile_cont(0.5) within group (order by d), 0) as median,
           coalesce(avg(d), 0) as avg,
           coalesce(100.0 * count(*) filter (where d = 0) / nullif(count(d), 0), 0) as same_day
    from w
  `);
  const ap = rows(apptRes)[0] ?? {};
  const tr = rows(trtRes)[0] ?? {};

  return {
    year,
    periodStart: start,
    periodEnd: end,
    generatedAt: new Date().toISOString(),
    totals: {
      patients: byPatient.size,
      visits,
      examinations,
      operations,
      countries: countries.filter((c) => c.country !== UNKNOWN).length,
    },
    months,
    countries,
    waiting: {
      appointment: { n: N(ap.n), median: N(ap.median), avg: N(ap.avg), max: N(ap.max) },
      treatment: { n: N(tr.n), median: N(tr.median), avg: N(tr.avg), sameDayPct: N(tr.same_day) },
    },
  };
}
