import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Stethoscope, Scissors, TrendingUp, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ConversionView } from "@/lib/data/doctor-conversion";

export function DoctorConversionView({ data }: { data: ConversionView }) {
  const { doctors, overall, appts, yearly, minSample } = data;
  const top = doctors.find((d) => d.top) ?? null;
  const maxRate = Math.max(1, ...doctors.map((d) => d.rate));
  const maxYearRate = Math.max(1, ...yearly.map((y) => y.rate));

  return (
    <div>
      <PageHeader
        title="Yatış Oranı"
        subtitle="Muayeneye gelen hastalardan operasyona dönenlerin oranı — doktor bazında"
      />

      {/* Üst kartlar */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Klinik yatış oranı" value={`%${overall.rate}`} icon={TrendingUp} accent="emerald"
          hint={`${overall.converted.toLocaleString("tr-TR")} / ${overall.examined.toLocaleString("tr-TR")} hasta`} />
        <StatCard label="Toplam muayene (randevu)" value={appts.randevu.toLocaleString("tr-TR")} icon={Stethoscope} accent="brand" />
        <StatCard label="Toplam operasyon" value={appts.operasyon.toLocaleString("tr-TR")} icon={Scissors} accent="rose" />
        <StatCard label="Randevu→Operasyon" value={`%${appts.ratio}`} icon={TrendingUp} accent="indigo"
          hint="randevu başına operasyon" />
      </div>

      {/* En yüksek yatış oranı vurgusu */}
      {top && (
        <div className="mb-5 flex items-center gap-3 rounded-2xl bg-gradient-to-r from-emerald-50 to-white p-4 ring-1 ring-emerald-200">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500 text-white">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">En yüksek yatış oranı</div>
            <div className="text-lg font-bold text-slate-800">
              {top.name} · <span className="text-emerald-600">%{top.rate}</span>
              <span className="ml-2 text-sm font-normal text-slate-500">
                ({top.converted.toLocaleString("tr-TR")}/{top.examined.toLocaleString("tr-TR")} hasta)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Yıl yıl oran */}
      {yearly.length > 0 && (
        <div className="mb-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
          <h3 className="mb-4 text-sm font-semibold text-slate-800">
            Yıl yıl yatış oranı <span className="font-normal text-slate-400">— o yıl operasyon olan / o yıl muayeneye gelen</span>
          </h3>
          {/* Dikey çubuk trend */}
          <div className="mb-4 flex h-40 items-end gap-2 overflow-x-auto">
            {yearly.map((y) => (
              <div key={y.yil} className="flex min-w-[42px] flex-1 flex-col items-center justify-end gap-1"
                title={`${y.yil}: %${y.rate} (${y.operated}/${y.examined})`}>
                <span className="text-[11px] font-semibold tabular-nums text-slate-700">%{y.rate}</span>
                <div className="flex w-full items-end justify-center">
                  <div className="w-[70%] rounded-t bg-gradient-to-t from-brand-500 to-brand-400"
                    style={{ height: `${Math.max(4, (y.rate / maxYearRate) * 120)}px` }} />
                </div>
                <span className="text-[11px] text-slate-400">{y.yil}</span>
              </div>
            ))}
          </div>
          {/* Tablo */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[12px] font-bold uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Yıl</th>
                  <th className="px-3 py-2 text-right">Muayene hasta</th>
                  <th className="px-3 py-2 text-right">Operasyon hasta</th>
                  <th className="px-3 py-2 text-right">Oran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {yearly.map((y) => (
                  <tr key={y.yil} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-semibold">{y.yil}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-500">{y.examined.toLocaleString("tr-TR")}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{y.operated.toLocaleString("tr-TR")}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold text-brand-600">%{y.rate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Doktor tablosu */}
      <div className="rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200/70 sm:p-4">
        {doctors.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-400">Yeterli veri yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[12px] font-bold uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Doktor</th>
                  <th className="px-3 py-2 text-right">Muayene hasta</th>
                  <th className="px-3 py-2 text-right">Operasyona dönen</th>
                  <th className="px-3 py-2">Yatış oranı</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {doctors.map((d) => (
                  <tr key={d.doctorId} className={cn("hover:bg-slate-50/70", d.top && "bg-emerald-50/50")}>
                    <td className="px-3 py-2.5">
                      {d.name}
                      {d.top && <span className="ml-2 rounded-md bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-white">EN YÜKSEK</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{d.examined.toLocaleString("tr-TR")}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{d.converted.toLocaleString("tr-TR")}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
                          <div className={cn("h-full rounded-full", d.top ? "bg-emerald-500" : "bg-brand-400")}
                            style={{ width: `${Math.max(3, (d.rate / maxRate) * 100)}%` }} />
                        </div>
                        <span className="tabular-nums font-semibold text-slate-800">%{d.rate}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 px-1 text-[11px] text-slate-400">
          Yatış oranı = aynı doktorda muayeneye gelen hastalardan operasyona dönenlerin yüzdesi. En az {minSample} muayene hastası olan doktorlar listelenir.
        </p>
      </div>
    </div>
  );
}
