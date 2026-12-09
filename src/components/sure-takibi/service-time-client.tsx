"use client";

import { useState, useEffect, useTransition } from "react";
import { Play, Square, Timer, Check, RotateCcw, BarChart3, Loader2 } from "lucide-react";
import { startService, endService, setServiceDuration, resetService } from "@/lib/actions/service-time";
import type { ServiceRow, DurationStat } from "@/lib/data/service-time";

const TYPE_LABEL: Record<string, string> = { randevu: "Muayene", kontrol: "Kontrol", seans: "Seans", operasyon: "Operasyon" };
const TYPE_ORDER = ["randevu", "operasyon", "kontrol", "seans"];

function fmtElapsed(sec: number): string {
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function ServiceTimeClient({ rows: initial, stats }: { rows: ServiceRow[]; stats: DurationStat[] }) {
  const [rows, setRows] = useState<ServiceRow[]>(initial);
  const [manual, setManual] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const [, start] = useTransition();

  useEffect(() => {
    const anyRunning = rows.some((r) => r.startedAt && !r.endedAt && r.durationMin == null);
    if (!anyRunning) return;
    const iv = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(iv);
  }, [rows]);

  const run = (id: number, fn: () => Promise<any>, patch: Partial<ServiceRow>) => {
    setBusyId(id);
    start(async () => {
      const res = await fn();
      setBusyId(null);
      if ((res as any)?.error) return;
      setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    });
  };

  const onStart = (r: ServiceRow) => run(r.id, () => startService(r.id), { startedAt: new Date().toISOString() });
  const onEnd = (r: ServiceRow) => {
    const dur = r.startedAt ? Math.max(1, Math.round((Date.now() - new Date(r.startedAt).getTime()) / 60000)) : null;
    run(r.id, () => endService(r.id), { endedAt: new Date().toISOString(), durationMin: dur });
  };
  const onManual = (r: ServiceRow) => {
    const v = Number(manual[r.id]);
    if (!v || v < 1) return;
    run(r.id, () => setServiceDuration(r.id, v), { durationMin: v });
    setManual((m) => ({ ...m, [r.id]: "" }));
  };
  const onReset = (r: ServiceRow) => run(r.id, () => resetService(r.id), { startedAt: null, endedAt: null, durationMin: null });

  const grouped = TYPE_ORDER.map((t) => ({ type: t, list: stats.filter((s) => s.type === t) })).filter((g) => g.list.length);

  return (
    <div className="mt-4 flex flex-col gap-5">
      {/* Bugünkü liste */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800"><Timer className="h-4 w-4 text-brand-600" /> Bugün ({rows.length})</div>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">Bugün randevu yok.</p>
        ) : (
          <div className="flex flex-col divide-y divide-slate-100">
            {rows.map((r) => {
              const running = r.startedAt && !r.endedAt && r.durationMin == null;
              const elapsed = running ? Math.max(0, Math.floor((Date.now() - new Date(r.startedAt!).getTime()) / 1000)) : 0;
              const busy = busyId === r.id;
              return (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800">
                      <span className="text-slate-400">{r.time}</span> · {r.patientName ?? "—"}
                    </div>
                    <div className="text-xs text-slate-500">
                      {TYPE_LABEL[r.type] ?? r.type}{r.treatmentName ? ` · ${r.treatmentName}` : ""}{r.doctorName ? ` · ${r.doctorName}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {r.durationMin != null ? (
                      <>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-sm font-semibold text-emerald-700 ring-1 ring-emerald-200"><Check className="h-3.5 w-3.5" />{r.durationMin} dk</span>
                        <button type="button" disabled={busy} onClick={() => onReset(r)} title="Sıfırla" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"><RotateCcw className="h-4 w-4" /></button>
                      </>
                    ) : running ? (
                      <>
                        <span className="tabular-nums rounded-lg bg-amber-50 px-2.5 py-1 text-sm font-semibold text-amber-700 ring-1 ring-amber-200">{fmtElapsed(elapsed)}</span>
                        <button type="button" disabled={busy} onClick={() => onEnd(r)} className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" />} Bitti</button>
                      </>
                    ) : (
                      <>
                        <button type="button" disabled={busy} onClick={() => onStart(r)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Başladı</button>
                        <div className="flex items-center gap-1">
                          <input type="number" inputMode="numeric" placeholder="dk" value={manual[r.id] ?? ""} onChange={(e) => setManual((m) => ({ ...m, [r.id]: e.target.value }))} className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-brand-400" />
                          <button type="button" disabled={busy || !manual[r.id]} onClick={() => onManual(r)} className="rounded-lg bg-slate-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40">Kaydet</button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Ortalama süreler */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800"><BarChart3 className="h-4 w-4 text-brand-600" /> Ortalama Süreler (son 30 gün)</div>
        <p className="mb-3 text-xs text-slate-500">Biriken gerçek verilerden. Randevu slotlarını buna göre ayarlamak için kullan.</p>
        {stats.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">Henüz yeterli süre verisi yok. Başladı/Bitti işaretledikçe burada birikir.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {grouped.map((g) => (
              <div key={g.type}>
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{TYPE_LABEL[g.type] ?? g.type}</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-[11px] text-slate-400"><th className="py-1 pr-3">Tedavi</th><th className="py-1 pr-3">Ortalama</th><th className="py-1 pr-3">Medyan</th><th className="py-1 pr-3">Aralık</th><th className="py-1">Örneklem</th></tr></thead>
                    <tbody>
                      {g.list.map((s, i) => (
                        <tr key={i} className="border-t border-slate-100">
                          <td className="py-1.5 pr-3 text-slate-700">{s.label}</td>
                          <td className="py-1.5 pr-3 font-semibold tabular-nums text-brand-700">{s.avgMin} dk</td>
                          <td className="py-1.5 pr-3 tabular-nums text-slate-600">{s.medianMin} dk</td>
                          <td className="py-1.5 pr-3 tabular-nums text-slate-400">{s.minMin}–{s.maxMin}</td>
                          <td className="py-1.5 tabular-nums text-slate-500">{s.n}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
