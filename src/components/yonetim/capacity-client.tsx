"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Sparkles, Loader2, Flame, Wind, UserX, Lightbulb, Clock, CalendarDays, Stethoscope, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { runCapacityAnalysis } from "@/lib/actions/capacity";
import type { CapacityView } from "@/lib/data/capacity";
import type { CapacityIntel } from "@/lib/ai/capacity";

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className={`text-2xl font-bold ${tone ?? "text-slate-800"}`}>{value}</p>
      <p className="text-[12px] text-slate-500">{label}</p>
    </div>
  );
}

function ListCard({ icon: Icon, title, items, tone }: {
  icon: typeof Flame; title: string; items: string[]; tone: string;
}) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className={`mb-2 flex items-center gap-1.5 text-sm font-bold ${tone}`}>
        <Icon className="h-4 w-4" /> {title}
      </p>
      {items?.length ? (
        <ul className="space-y-1.5 text-sm text-slate-600">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2"><span className="text-slate-300">•</span><span>{t}</span></li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-300">—</p>
      )}
    </div>
  );
}

export function CapacityClient({ data }: { data: CapacityView }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<CapacityIntel | null>(data.report);
  const m = data.metrics;

  const analyze = () => {
    start(async () => {
      const res = await runCapacityAnalysis();
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setR({ overview: res.overview, bottlenecks: res.bottlenecks, slack: res.slack, noShow: res.noShow, recommendations: res.recommendations });
        toast.success("Kapasite analizi oluşturuldu.");
      }
    });
  };

  const maxHour = Math.max(1, ...m.hours.map((h) => h.total));
  const maxDoc = Math.max(1, ...m.doctors.map((d) => d.total));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Toplam randevu (60g)" value={m.totalAppts.toLocaleString("tr-TR")} />
        <Stat label="En yoğun saat" value={m.peakHour} tone="text-rose-600" />
        <Stat label="En boş saat" value={m.quietHour} tone="text-emerald-600" />
        <Stat label="No-show oranı" value={`%${m.overallNoShowRate}`} tone={m.overallNoShowRate > 15 ? "text-rose-600" : "text-slate-800"} />
        <Stat label="Yabancı hasta" value={`%${m.foreign.foreignPct}`} tone="text-brand-600" />
      </div>

      {/* Saat ısı haritası */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <p className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-700"><Clock className="h-4 w-4" /> Saat Yükü (kaçak oranı ile)</p>
        <div className="space-y-1.5">
          {m.hours.map((h) => (
            <div key={h.hour} className="flex items-center gap-2 text-xs">
              <span className="w-10 shrink-0 font-medium text-slate-500">{h.hour}:00</span>
              <div className="relative h-5 flex-1 overflow-hidden rounded bg-slate-100">
                <div className="absolute inset-y-0 left-0 rounded bg-brand-400" style={{ width: `${(h.total / maxHour) * 100}%` }} />
                <span className="absolute inset-y-0 left-2 flex items-center text-[11px] font-medium text-slate-700">{h.total}</span>
              </div>
              <span className={`w-24 shrink-0 text-right ${h.noShowRate > 15 ? "text-rose-500 font-semibold" : "text-slate-400"}`}>kaçak %{h.noShowRate}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {/* Gün dağılımı */}
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <p className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-700"><CalendarDays className="h-4 w-4" /> Gün Yükü</p>
          <div className="flex items-end justify-between gap-2 pt-2" style={{ height: 120 }}>
            {m.dows.map((d) => {
              const max = Math.max(1, ...m.dows.map((x) => x.total));
              return (
                <div key={d.dow} className="flex flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-[11px] font-medium text-slate-600">{d.total}</span>
                  <div className="w-full rounded-t bg-brand-400" style={{ height: `${(d.total / max) * 90}px` }} />
                  <span className="text-[11px] text-slate-500">{d.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Doktor yükü */}
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <p className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-700"><Stethoscope className="h-4 w-4" /> Doktor Yükü</p>
          <div className="space-y-1.5">
            {m.doctors.slice(0, 8).map((d) => (
              <div key={d.name} className="flex items-center gap-2 text-xs">
                <span className="w-28 shrink-0 truncate text-slate-600" title={d.name}>{d.name}</span>
                <div className="relative h-4 flex-1 overflow-hidden rounded bg-slate-100">
                  <div className="absolute inset-y-0 left-0 rounded bg-teal-400" style={{ width: `${(d.total / maxDoc) * 100}%` }} />
                </div>
                <span className="w-10 shrink-0 text-right font-medium text-slate-600">{d.total}</span>
                <span className={`w-16 shrink-0 text-right ${d.noShowRate > 15 ? "text-rose-500" : "text-slate-400"}`}>%{d.noShowRate}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Tip dağılımı + AI butonu */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
          <Globe className="h-4 w-4 text-slate-400" />
          {m.types.map((t) => (
            <span key={t.type}><span className="font-semibold text-slate-800">{t.count}</span> {t.type}</span>
          ))}
        </div>
        <Button variant="teal" onClick={analyze} disabled={pending} className="shrink-0">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {pending ? "Analiz ediliyor..." : r ? "Yeniden Analiz Et" : "AI ile Optimize Et"}
        </Button>
      </div>

      {!r ? (
        <p className="rounded-2xl bg-white p-8 text-center text-sm text-slate-400 ring-1 ring-slate-200/70">
          Henüz AI analizi yok. "AI ile Optimize Et" ile darboğazları, atıl kapasiteyi ve talebi
          boş dilimlere kaydırma önerilerini çıkarın.
        </p>
      ) : (
        <>
          {r.overview && (
            <div className="rounded-2xl bg-brand-50/60 p-4 ring-1 ring-brand-100">
              <p className="text-sm leading-relaxed text-slate-700">{r.overview}</p>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-3">
            <ListCard icon={Flame} title="Darboğazlar" items={r.bottlenecks} tone="text-rose-600" />
            <ListCard icon={Wind} title="Atıl Kapasite" items={r.slack} tone="text-emerald-600" />
            <ListCard icon={UserX} title="No-show Sıcak Noktalar" items={r.noShow} tone="text-amber-600" />
          </div>
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-2 ring-brand-200">
            <p className="mb-2 flex items-center gap-1.5 text-sm font-bold text-brand-600">
              <Lightbulb className="h-4 w-4" /> Öneriler (Aksiyon)
            </p>
            <ul className="space-y-1.5 text-sm text-slate-700">
              {r.recommendations.map((t, i) => (
                <li key={i} className="flex gap-2"><span className="font-bold text-brand-500">{i + 1}.</span><span>{t}</span></li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
