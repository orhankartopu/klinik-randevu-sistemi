import Link from "next/link";
import { ArrowLeft, Users } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getRepPerformance } from "@/lib/data/rep-performance";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { RepDateRange } from "@/components/raporlar/rep-date-range";
import { formatDate } from "@/lib/utils";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);

export default async function TemsilciPerformansPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const session = await requireAdmin();
  const sp = await searchParams;

  const today = new Date().toLocaleDateString("en-CA");
  const from = one(sp.from) ?? today.slice(0, 4) + "-01-01";
  const to = one(sp.to) ?? today;

  const { rows, totals } = await getRepPerformance(session, from, to);

  return (
    <div>
      <div className="mb-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/">
            <ArrowLeft className="h-4 w-4" />
            Dashboard
          </Link>
        </Button>
      </div>

      <PageHeader
        title="Temsilci Performansı"
        subtitle={`${formatDate(from)} – ${formatDate(to)} · ${rows.length} temsilci`}
      >
        <RepDateRange from={from} to={to} today={today} />
      </PageHeader>

      {/* Personel dağılımı tablosu */}
      <div className="relative mt-6 rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <div className="absolute -top-3.5 left-5">
          <span className="inline-flex rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-semibold text-white shadow-sm">
            Personel Dağılımı
          </span>
        </div>
        <div className="p-5 pt-9">
          <p className="mb-1 text-sm text-slate-400">Avrupa Cerrahi</p>
          <p className="mb-4 text-xs text-slate-400">
            Randevu/Gelen/Operasyon, fiilen gerçekleştiren temsilciye ve randevu tipine göre sayılır
            (canlı sistemle aynı mantık); iptal/silinmiş randevular hariç.
          </p>

          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                <Users className="h-6 w-6" />
              </div>
              <p className="text-sm text-slate-400">Bu tarih aralığında kayıt yok.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="bg-amber-400 text-left text-xs font-semibold uppercase tracking-wide text-white">
                    <th className="rounded-l-lg px-4 py-3">Ad Soyad</th>
                    <th className="px-4 py-3 text-right">Hasta</th>
                    <th className="px-4 py-3 text-right">Görüşme</th>
                    <th className="px-4 py-3 text-right">Randevu</th>
                    <th className="px-4 py-3 text-right">Gelen Sayısı</th>
                    <th className="rounded-r-lg px-4 py-3 text-right">Operasyon</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.id} className="border-b border-slate-100 odd:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-md bg-slate-100 text-[11px] font-bold text-slate-400">
                          {i + 1}
                        </span>
                        <span className="font-semibold text-slate-700">{r.name}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-brand-600">
                        {r.hasta.toLocaleString("tr-TR")}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">
                        {r.gorusme.toLocaleString("tr-TR")}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600">
                        {r.randevu.toLocaleString("tr-TR")}
                      </td>
                      <td className="px-4 py-3 text-right text-emerald-600">
                        {r.gelen.toLocaleString("tr-TR")}
                      </td>
                      <td className="px-4 py-3 text-right text-rose-600">
                        {r.operasyon.toLocaleString("tr-TR")}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-bold text-slate-800">
                    <td className="px-4 py-3">TOPLAM</td>
                    <td className="px-4 py-3 text-right">{totals.hasta.toLocaleString("tr-TR")}</td>
                    <td className="px-4 py-3 text-right">{totals.gorusme.toLocaleString("tr-TR")}</td>
                    <td className="px-4 py-3 text-right">{totals.randevu.toLocaleString("tr-TR")}</td>
                    <td className="px-4 py-3 text-right">{totals.gelen.toLocaleString("tr-TR")}</td>
                    <td className="px-4 py-3 text-right">{totals.operasyon.toLocaleString("tr-TR")}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
