import { requireSession } from "@/lib/auth";
import { getDailyAppointments } from "@/lib/data/appointments";
import { PrintControls } from "@/components/yazdir/print-controls";
import { APPOINTMENT_TYPE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/utils";
import { Fragment } from "react";
import type { AppointmentType } from "@/lib/db/schema";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);

export default async function GunlukYazdirPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const session = await requireSession();
  const sp = await searchParams;
  const date = one(sp.date) ?? new Date().toLocaleDateString("en-CA");
  const auto = one(sp.auto) === "1";
  const dateTr = formatDate(date);

  // Merkez filtresi kapalı — tüm randevular (tek-merkez operasyon)
  void session;
  const rows = await getDailyAppointments(date, null);
  // Sıralama: ekrandaki seçimi korur (saat varsayılan | tip'e göre gruplu)
  const sort = one(sp.sort) === "tip" ? "tip" : "saat";
  // Sıra: Randevu -> Operasyon -> Kontrol -> Seans
  const TYPE_ORDER: Record<string, number> = { randevu: 0, operasyon: 1, kontrol: 2, seans: 3 };
  const list = [...rows].sort((a, b) =>
    sort === "tip"
      ? (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) || a.time.localeCompare(b.time)
      : a.time.localeCompare(b.time),
  );

  const th = "px-2 py-[0.55rem] text-left font-bold";
  const td = "px-2 py-[0.55rem] align-top";

  // Doktor adını BAŞ HARFLERE indir (ünvan atılır): "OP. DR. Yasir Gözü" → "YG".
  const TITLE = /^(op|dr|uzm|prof|doç|doc|md|kln)\.?$/i;
  const doctorInitials = (name: string | null | undefined) => {
    if (!name) return "-";
    const parts = name.trim().split(/\s+/).filter((w) => !TITLE.test(w));
    if (!parts.length) return name.trim();
    return parts.map((w) => (w[0] ?? "").toLocaleUpperCase("tr-TR")).join("");
  };

  // Tanı kısaltmaları (yalnızca PDF).
  const TANI_MAP: [RegExp, string][] = [
    [/hemoroid|basur/i, "Hmrd"],
    [/fistül/i, "A. Fistül"],
    [/fissür/i, "A. Fissür"],
    [/hidraden|köpek/i, "Hidradenitis"],
    [/kıl dön/i, "Kıl Dn"],
    [/genital.*siğil/i, "Gnt Sğl"],
    [/makat siğil/i, "Mkt Sğl"],
    [/prolapsus|sarkma/i, "Rkt Prl"],
    [/rektal kanama|makat kanama|kanama/i, "Rkt Kan"],
    [/makat apse|apse/i, "Mkt Aps"],
    [/genel cerrahi/i, "Gnl Cer"],
  ];
  const taniKisa = (name: string | null | undefined) => {
    if (!name) return "-";
    for (const [re, ab] of TANI_MAP) if (re.test(name)) return ab;
    const clean = name
      .replace(/Ameliyatsız/gi, "")
      .replace(/\s*\([^)]*\)/g, "")
      .replace(/\s*tedavisi\b/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    return clean.length > 10 ? clean.slice(0, 10) : clean || "-";
  };

  // Temsilci: yalnızca ilk ad (soyad atılır)
  const repFirst = (name: string | null | undefined) => (name ? name.trim().split(/\s+/)[0] : "-");

  // Tip kısaltmaları (PDF)
  const TIP_KISA: Record<string, string> = { randevu: "R", kontrol: "K", seans: "S", operasyon: "Op" };

  return (
    <div className="mx-auto max-w-[900px] px-6 pb-10 text-black print:max-w-none print:px-0">
      <style>{`
        @page { size: A4 portrait; margin: 12mm 35mm 12mm 12mm; } /* sağda not yazmak için boşluk */
        @media print { .no-print { display: none !important; } tr { page-break-inside: avoid; } }
      `}</style>

      <PrintControls auto={auto} />

      <div className="mb-3 text-center">
        <h1 className="text-lg font-bold">Avrupa Cerrahi</h1>
        <p className="text-sm">{dateTr} · {list.length} hasta</p>
      </div>

      {list.length === 0 ? (
        <p className="py-16 text-center text-slate-500">Bu tarihte randevu bulunmuyor.</p>
      ) : (
        <table className="w-full border-collapse text-[11px] leading-tight">
          <thead>
            <tr className="border-b-2 border-black">
              <th className={th}>Doktor</th>
              <th className={th}>Tip</th>
              <th className={th}>Saat</th>
              <th className={th}>Ad Soyad</th>
              <th className={th}>Tanı</th>
              <th className={th}>Numara</th>
              <th className={th}>Temsilci</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r, i) => {
              const prev = list[i - 1];
              // Randevu bölümünden bir sonraki tipe geçişte 4 satır boşluk bırak
              const spacer =
                prev && prev.type === "randevu" && r.type !== "randevu"
                  ? Array.from({ length: 4 }, (_, k) => (
                      <tr key={`spacer-${i}-${k}`}>
                        <td colSpan={7} className="h-6">&nbsp;</td>
                      </tr>
                    ))
                  : null;
              return (
                <Fragment key={i}>
                  {spacer}
                  <tr className="border-b border-slate-300">
                    <td className={`${td} font-bold`}>{doctorInitials(r.doctorName)}</td>
                    <td className={`${td} font-bold`}>{TIP_KISA[r.type] ?? APPOINTMENT_TYPE_LABELS[r.type as AppointmentType]}</td>
                    <td className={`${td} whitespace-nowrap tabular-nums`}>{r.time}</td>
                    <td className={td}>{r.fullName}</td>
                    <td className={td}>{taniKisa(r.treatmentName)}</td>
                    <td className={`${td} whitespace-nowrap tabular-nums`}>{r.phone ?? "-"}</td>
                    <td className={td}>{repFirst(r.repName)}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
