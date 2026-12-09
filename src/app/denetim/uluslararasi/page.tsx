import type { Metadata } from "next";
import { getIntlReport } from "@/lib/data/intl-report";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Uluslararası Hasta Göstergeleri | Avrupa Cerrahi",
  robots: { index: false, follow: false },
};

/**
 * Denetim sayfası — basılı "Uluslararası Hasta Göstergeleri" raporundaki karekod
 * buraya açılır. Oturum gerektirmez; yetki URL token'ıyla (INTL_REPORT_TOKEN).
 * Canlı veridir: her açılışta yılbaşından bugüne yeniden hesaplanır.
 */

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const fmtInt = new Intl.NumberFormat("tr-TR");
const fmt1 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const trDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

const C = {
  bg: "#f5f8fc",
  card: "#ffffff",
  line: "#e3e9f2",
  ink: "#0b1b3a",
  dim: "#5b6b86",
  brand: "#1f6fb2",
  brandSoft: "#e8f1fa",
  teal: "#0e9fbf",
};

export default async function Page({ searchParams }: { searchParams: Promise<{ t?: string; yil?: string }> }) {
  const sp = await searchParams;
  const token = process.env.INTL_REPORT_TOKEN;
  if (!token || sp.t !== token) {
    return (
      <main style={{ fontFamily: "system-ui, sans-serif", padding: 40, color: C.ink, background: "#fff", minHeight: "100vh" }}>
        <p>Bu sayfayı görüntülemek için geçerli bir bağlantı gerekir.</p>
      </main>
    );
  }
  const yearParam = Number(sp.yil);
  const year = Number.isInteger(yearParam) && yearParam >= 2020 && yearParam <= 2100 ? yearParam : 2026;
  const r = await getIntlReport(year);
  const maxPatients = Math.max(1, ...r.countries.map((c) => c.patients));
  const generated = new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  }).format(new Date(r.generatedAt));
  const lastMonth = Number(r.periodEnd.slice(5, 7));
  const months = r.months.slice(0, lastMonth);

  return (
    <main style={{ background: C.bg, minHeight: "100vh", color: C.ink, fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" }}>
      <style>{`
        .ir-wrap{max-width:960px;margin:0 auto;padding:28px 16px 48px}
        .ir-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
        .ir-two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
        .ir-card{background:${C.card};border:1px solid ${C.line};border-radius:14px;padding:18px}
        .ir-t{width:100%;border-collapse:collapse;font-size:14px}
        .ir-t th{text-align:left;color:${C.dim};font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding:8px 6px;border-bottom:1px solid ${C.line}}
        .ir-t td{padding:9px 6px;border-bottom:1px solid ${C.line};font-variant-numeric:tabular-nums}
        .ir-t td.n,.ir-t th.n{text-align:right}
        .ir-t tr:last-child td{border-bottom:0}
        @media (max-width:720px){.ir-kpis{grid-template-columns:repeat(2,1fr)}.ir-two{grid-template-columns:1fr}.ir-hide-sm{display:none}}
        @media print{body{background:#fff}.ir-card{break-inside:avoid}}
      `}</style>
      <div className="ir-wrap">
        <header style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: ".12em", color: C.brand, textTransform: "uppercase" }}>
            Avrupa Cerrahi Sağlık Merkezi
          </div>
          <h1 style={{ fontSize: "clamp(24px,4vw,34px)", margin: "6px 0 6px", lineHeight: 1.15 }}>
            Uluslararası Hasta Göstergeleri — {year}
          </h1>
          <div style={{ color: C.dim, fontSize: 15 }}>
            Dönem: <b style={{ color: C.ink }}>{trDate(r.periodStart)} – {trDate(r.periodEnd)}</b> · Güncelleme: {generated}
          </div>
          <div style={{ color: C.dim, fontSize: 13, marginTop: 4 }}>
            Veriler hasta kayıt sisteminden canlı olarak hesaplanır. Kişisel bilgi içermez.
          </div>
        </header>

        <section className="ir-kpis" style={{ marginBottom: 12 }}>
          {[
            { label: "Yabancı hasta", value: r.totals.patients, note: "en az bir kez kliniğe gelen" },
            { label: "Operasyon", value: r.totals.operations, note: "gerçekleşen" },
            { label: "Muayene", value: r.totals.examinations, note: "gerçekleşen" },
            { label: "Ülke", value: r.totals.countries, note: "belirlenebilen" },
          ].map((k) => (
            <div key={k.label} className="ir-card">
              <div style={{ color: C.dim, fontSize: 13, fontWeight: 600 }}>{k.label}</div>
              <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.1, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>
                {fmtInt.format(k.value)}
              </div>
              <div style={{ color: C.dim, fontSize: 12, marginTop: 2 }}>{k.note}</div>
            </div>
          ))}
        </section>

        <section className="ir-card" style={{ marginBottom: 12 }}>
          <h2 style={{ fontSize: 18, margin: "0 0 10px" }}>Ülkelere göre hasta ve operasyon sayısı</h2>
          <table className="ir-t">
            <thead>
              <tr>
                <th>Ülke</th>
                <th className="n">Hasta</th>
                <th className="n">Operasyon</th>
                <th className="ir-hide-sm" style={{ width: "34%" }}></th>
              </tr>
            </thead>
            <tbody>
              {r.countries.map((c) => (
                <tr key={c.country}>
                  <td style={{ fontWeight: 600, color: c.country === "Belirtilmemiş" ? C.dim : C.ink }}>{c.country}</td>
                  <td className="n">{fmtInt.format(c.patients)}</td>
                  <td className="n">{fmtInt.format(c.operations)}</td>
                  <td className="ir-hide-sm">
                    <div style={{ height: 8, borderRadius: 4, background: C.brandSoft }}>
                      <div style={{ height: 8, borderRadius: 4, background: C.brand, width: `${(c.patients / maxPatients) * 100}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
              <tr>
                <td style={{ fontWeight: 800 }}>Toplam</td>
                <td className="n" style={{ fontWeight: 800 }}>{fmtInt.format(r.totals.patients)}</td>
                <td className="n" style={{ fontWeight: 800 }}>{fmtInt.format(r.totals.operations)}</td>
                <td className="ir-hide-sm" />
              </tr>
            </tbody>
          </table>
        </section>

        <div className="ir-two" style={{ marginBottom: 12 }}>
          <section className="ir-card">
            <h2 style={{ fontSize: 18, margin: "0 0 10px" }}>Aylara göre</h2>
            <table className="ir-t">
              <thead>
                <tr>
                  <th>Ay</th>
                  <th className="n">Hasta</th>
                  <th className="n">Operasyon</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month}>
                    <td>{MONTHS[m.month - 1]}</td>
                    <td className="n">{fmtInt.format(m.patients)}</td>
                    <td className="n">{fmtInt.format(m.operations)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ color: C.dim, fontSize: 12, margin: "10px 0 0" }}>
              Bir hasta birden fazla ay gelmişse her ayda ayrı sayılır; yıllık toplam tekil hasta sayısıdır.
            </p>
          </section>

          <section className="ir-card">
            <h2 style={{ fontSize: 18, margin: "0 0 10px" }}>Bekleme süreleri</h2>
            <div style={{ display: "grid", gap: 14 }}>
              <div style={{ background: C.brandSoft, borderRadius: 12, padding: 14 }}>
                <div style={{ fontWeight: 700 }}>Randevu bekleme süresi</div>
                <div style={{ color: C.dim, fontSize: 13 }}>Başvuru kaydından muayene gününe</div>
                <div style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>
                  {fmt1.format(r.waiting.appointment.median)} gün <span style={{ fontSize: 14, fontWeight: 600, color: C.dim }}>ortanca</span>
                </div>
                <div style={{ color: C.dim, fontSize: 13 }}>
                  Ortalama {fmt1.format(r.waiting.appointment.avg)} gün · {fmtInt.format(r.waiting.appointment.n)} muayene
                </div>
              </div>
              <div style={{ background: C.brandSoft, borderRadius: 12, padding: 14 }}>
                <div style={{ fontWeight: 700 }}>Tedavi bekleme süresi</div>
                <div style={{ color: C.dim, fontSize: 13 }}>Muayeneden operasyon gününe</div>
                <div style={{ fontSize: 28, fontWeight: 800, marginTop: 6 }}>
                  {fmt1.format(r.waiting.treatment.median)} gün <span style={{ fontSize: 14, fontWeight: 600, color: C.dim }}>ortanca</span>
                </div>
                <div style={{ color: C.dim, fontSize: 13 }}>
                  Operasyonların %{fmt1.format(r.waiting.treatment.sameDayPct)}&apos;i muayeneyle aynı gün · ortalama{" "}
                  {fmt1.format(r.waiting.treatment.avg)} gün · {fmtInt.format(r.waiting.treatment.n)} operasyon
                </div>
              </div>
            </div>
          </section>
        </div>

        <section className="ir-card" style={{ fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
          <b style={{ color: C.ink }}>Tanımlar.</b> Yabancı hasta: kayıtta yabancı olarak işaretlenen ya da yurt dışı telefon
          numarasıyla kayıtlı hasta. Ülke: hasta kaydındaki ülke bilgisi; yoksa telefonun ülke kodu. Türkiye&apos;de
          ikamet eden ve ülkesi kayıtlı olmayan yabancı hastalar &quot;Belirtilmemiş&quot; altında gösterilir. Sayılar yalnız
          gerçekleşen (hastanın geldiği) muayene ve operasyonları içerir.
        </section>
      </div>
    </main>
  );
}
