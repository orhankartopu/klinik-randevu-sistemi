import { Trophy, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { KpiRow, KpiBand } from "@/lib/data/rep-performance";

const BAND: Record<KpiBand, { label: string; chip: string; bar: string; dot: string }> = {
  yuksek: { label: "Yüksek", chip: "bg-emerald-50 text-emerald-700 ring-emerald-200", bar: "bg-emerald-500", dot: "bg-emerald-500" },
  orta: { label: "Orta", chip: "bg-amber-50 text-amber-700 ring-amber-200", bar: "bg-amber-500", dot: "bg-amber-400" },
  dusuk: { label: "Düşük", chip: "bg-rose-50 text-rose-600 ring-rose-200", bar: "bg-rose-500", dot: "bg-rose-500" },
};

export function RepKpi({ rows }: { rows: KpiRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl bg-white p-12 text-center text-sm text-slate-400 shadow-sm ring-1 ring-slate-200/70">
        Bu tarih aralığında değerlendirilecek temsilci aktivitesi yok.
      </div>
    );
  }

  const best = rows[0];
  const worst = rows[rows.length - 1];

  return (
    <div className="space-y-5">
      {/* Öne çıkanlar */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-400 p-5 text-white shadow-sm">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15">
            <Trophy className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-white/80">En Yüksek Performans</p>
            <p className="truncate text-lg font-bold">{best.name}</p>
            <p className="text-xs text-white/80">
              Skor {best.score} · {best.operasyon} operasyon · %{best.gelisOrani} geliş
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-br from-rose-500 to-rose-400 p-5 text-white shadow-sm">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15">
            <TrendingDown className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-white/80">Gelişmesi Gereken</p>
            <p className="truncate text-lg font-bold">{worst.name}</p>
            <p className="text-xs text-white/80">
              Skor {worst.score} · zayıf yön: {worst.weak}
            </p>
          </div>
        </div>
      </div>

      {/* Sıralama tablosu */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[13px] font-bold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Temsilci</th>
                <th className="px-4 py-3 w-48">Performans Skoru</th>
                <th className="px-4 py-3 text-right">Hasta</th>
                <th className="px-4 py-3 text-right">Randevu</th>
                <th className="px-4 py-3 text-right">Gelen</th>
                <th className="px-4 py-3 text-right">Operasyon</th>
                <th className="px-4 py-3">Güçlü / Zayıf</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const b = BAND[r.band];
                return (
                  <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 text-xs font-bold text-slate-500">
                        {i + 1}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className={cn("h-2 w-2 rounded-full", b.dot)} />
                        <span className="font-semibold text-slate-700">{r.name}</span>
                        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset", b.chip)}>
                          {b.label}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div className={cn("h-full rounded-full", b.bar)} style={{ width: `${r.score}%` }} />
                        </div>
                        <span className="w-8 shrink-0 text-right text-xs font-bold tabular-nums text-slate-600">{r.score}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-brand-600 tabular-nums">{r.hasta.toLocaleString("tr-TR")}</td>
                    <td className="px-4 py-3 text-right text-slate-600 tabular-nums">{r.randevu.toLocaleString("tr-TR")}</td>
                    <td className="px-4 py-3 text-right text-slate-500 tabular-nums">{r.gelen.toLocaleString("tr-TR")}</td>
                    <td className="px-4 py-3 text-right font-bold text-rose-600 tabular-nums">{r.operasyon.toLocaleString("tr-TR")}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-0.5 text-[11px] leading-tight">
                        <span className="text-emerald-600">↑ {r.strong}</span>
                        <span className="text-rose-500">↓ {r.weak}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-[11px] text-slate-400">
        <strong>Skor</strong> takım içinde göreli hesaplanır (her metriğin lideri tam puan) ve ağırlıklandırılır:
        Operasyon %40 · Hasta %20 · Randevu %20 · Geliş oranı %20. <strong>Geliş</strong> = gelen ÷ randevu
        (no-show performansı). Bantlar: 🟢 Yüksek ≥60 · 🟡 Orta 30–59 · 🔴 Düşük &lt;30.
        <br />Randevu/Gelen/Operasyon, <strong>fiilen gerçekleştiren temsilciye</strong> ve randevu tipine göre
        sayılır (canlı sistemle aynı mantık); iptal/silinmiş randevular sayılmaz.
      </p>
    </div>
  );
}
