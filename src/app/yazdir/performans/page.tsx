import { requireAdmin } from "@/lib/auth";
import { getRepKpi } from "@/lib/data/rep-performance";
import { PrintControls } from "@/components/yazdir/print-controls";
import { formatDate } from "@/lib/utils";
import type { KpiBand } from "@/lib/data/rep-performance";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);

const BAND_LABEL: Record<KpiBand, string> = { yuksek: "Yüksek", orta: "Orta", dusuk: "Düşük" };

export default async function PerformansYazdirPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const session = await requireAdmin();
  const sp = await searchParams;
  const today = new Date().toLocaleDateString("en-CA");
  const from = one(sp.from) ?? today.slice(0, 7) + "-01";
  const to = one(sp.to) ?? today;
  const auto = one(sp.auto) === "1";

  const { rows } = await getRepKpi(session, from, to);

  return (
    <div className="mx-auto max-w-[1100px] px-6 pb-10 text-slate-900 print:max-w-none print:px-0">
      <style>{`
        @page { size: A4 landscape; margin: 12mm; }
        @media print {
          .no-print { display: none !important; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          tr { page-break-inside: avoid; }
          .avoid-break { page-break-inside: avoid; }
        }
      `}</style>

      <PrintControls auto={auto} />

      {/* Başlık */}
      <div className="mb-4 flex items-end justify-between border-b-2 border-slate-800 pb-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight">Avrupa Cerrahi</h1>
          <p className="text-sm font-medium text-slate-500">Performans KPI</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold">{formatDate(from)} – {formatDate(to)}</p>
          <p className="text-xs text-slate-400">{rows.length} temsilci değerlendirildi</p>
        </div>
      </div>

      {/* KPI tablosu */}
      <table className="w-full border-collapse text-[12px]">
        <thead>
          <tr className="border-b-2 border-slate-300 bg-slate-100 text-left text-[10px] uppercase tracking-wide text-slate-500">
            <th className="px-2 py-1.5">#</th>
            <th className="px-2 py-1.5">Temsilci</th>
            <th className="px-2 py-1.5 text-right">Skor</th>
            <th className="px-2 py-1.5">Değerlendirme</th>
            <th className="px-2 py-1.5 text-right">Hasta</th>
            <th className="px-2 py-1.5 text-right">Görüşme</th>
            <th className="px-2 py-1.5 text-right">Randevu</th>
            <th className="px-2 py-1.5 text-right">Geliş %</th>
            <th className="px-2 py-1.5 text-right">Operasyon</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} className="border-b border-slate-100">
              <td className="px-2 py-1.5 text-slate-400">{i + 1}</td>
              <td className="px-2 py-1.5 font-semibold">{r.name}</td>
              <td className="px-2 py-1.5 text-right font-bold tabular-nums">{r.score}</td>
              <td className="px-2 py-1.5">{BAND_LABEL[r.band]}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{r.hasta}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{r.gorusme}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{r.randevu}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">%{r.gelisOrani}</td>
              <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{r.operasyon}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
