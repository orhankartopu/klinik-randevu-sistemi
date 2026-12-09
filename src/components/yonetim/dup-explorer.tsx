"use client";

import { useState } from "react";
import { ChevronRight, ArrowLeft, Users } from "lucide-react";
import { cn } from "@/lib/utils";

type Detail = {
  dt: string; id: number; name: string; phone: string; rep: string;
  origId: number; origName: string; origCreated: string; origSrc: string;
};
type PerRep = { name: string; role: string; count: number };

export function DupExplorer({ perRep, detail }: { perRep: PerRep[]; detail: Detail[] }) {
  const [sel, setSel] = useState<string | null>(null);
  const prMax = Math.max(1, ...perRep.map((r) => r.count));
  const rows = sel ? detail.filter((d) => d.rep === sel) : [];
  const norm = (p: string) => p.replace(/[^0-9]/g, "");

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {/* Temsilci listesi — tıklanabilir */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Users className="h-4 w-4 text-brand-500" /> Temsilciler
          <span className="font-normal text-slate-400">— isme tıkla</span>
        </h3>
        <ul className="space-y-1.5">
          {perRep.map((r) => {
            const active = sel === r.name;
            return (
              <li key={r.name}>
                <button
                  type="button"
                  onClick={() => setSel(active ? null : r.name)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors",
                    active ? "border-brand-300 bg-brand-50" : "border-slate-100 hover:bg-slate-50",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-slate-700">
                      {r.name} <span className="text-[11px] font-normal text-slate-400">{r.role}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <span className="block h-full rounded-full bg-brand-500" style={{ width: `${(r.count / prMax) * 100}%` }} />
                    </div>
                  </div>
                  <span className={cn("shrink-0 rounded-lg px-2 py-1 text-sm font-bold tabular-nums", active ? "bg-brand-500 text-white" : "bg-slate-100 text-slate-700")}>
                    {r.count}
                  </span>
                  <ChevronRight className={cn("h-4 w-4 shrink-0", active ? "text-brand-500" : "text-slate-300")} />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Sağ: seçili temsilcinin kayıtları */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 lg:col-span-2">
        {!sel ? (
          <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Users className="h-6 w-6" />
            </div>
            <p className="text-sm text-slate-400">Soldan bir temsilciye tıkla — sadece onun açtığı mükerrer kayıtları burada listelenir.</p>
          </div>
        ) : (
          <>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">
                {sel} — <span className="text-rose-600">{rows.length}</span> mükerrer kayıt
              </h3>
              <button type="button" onClick={() => setSel(null)} className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-600">
                <ArrowLeft className="h-3.5 w-3.5" /> Tümü
              </button>
            </div>
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white">
                  <tr className="border-b-2 border-slate-100 text-left text-[11px] uppercase tracking-wide text-slate-400">
                    <th className="px-2 py-2">Tarih/Saat</th>
                    <th className="px-2 py-2">Açtığı (mükerrer) kayıt</th>
                    <th className="px-2 py-2">Kopyası olduğu kayıt</th>
                    <th className="px-2 py-2">Orijinali açan</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => {
                    const star = norm(x.phone).endsWith("5550000000");
                    return (
                      <tr key={x.id} className={cn("border-b border-slate-100", star && "bg-rose-50 shadow-[inset_3px_0_0_#e5384f]")}>
                        <td className="whitespace-nowrap px-2 py-2 text-xs text-slate-500">{x.dt}</td>
                        <td className="px-2 py-2 text-slate-700">
                          {x.name}
                          <div className="text-[11px] text-slate-500">{x.phone}</div>
                          <div className="text-[10px] text-slate-400">#{x.id}</div>
                        </td>
                        <td className="px-2 py-2 text-slate-700">
                          {x.origName}
                          <div className="text-[11px] text-slate-500">{x.origCreated}</div>
                          <div className="text-[10px] text-slate-400">#{x.origId}</div>
                        </td>
                        <td className="px-2 py-2 text-slate-600">{x.origSrc}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
