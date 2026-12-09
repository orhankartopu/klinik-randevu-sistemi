"use client";

import { useState, useTransition } from "react";
import { Phone, CalendarPlus, ThumbsDown, PhoneOff, Loader2, Star, AlertTriangle } from "lucide-react";
import { setWinbackOutcome, type WinbackOutcome } from "@/lib/actions/call-queue";
import type { WinbackRow } from "@/lib/data/call-queue";

const TYPE_LABEL: Record<string, string> = { randevu: "Muayene", kontrol: "Kontrol", seans: "Seans", operasyon: "Operasyon" };
const OUTCOMES: { key: WinbackOutcome; label: string; icon: typeof CalendarPlus; c: string }[] = [
  { key: "randevu", label: "Yeni randevu aldı", icon: CalendarPlus, c: "bg-emerald-600 hover:bg-emerald-700" },
  { key: "ulasilamadi", label: "Ulaşılamadı", icon: PhoneOff, c: "bg-slate-500 hover:bg-slate-600" },
  { key: "ilgilenmiyor", label: "İlgilenmiyor", icon: ThumbsDown, c: "bg-rose-600 hover:bg-rose-700" },
];

export function WinbackClient({ rows: initial }: { rows: WinbackRow[] }) {
  const [rows, setRows] = useState<WinbackRow[]>(initial);
  const [doneMsg, setDoneMsg] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [, start] = useTransition();

  const act = (r: WinbackRow, o: WinbackOutcome, label: string) => {
    setBusyId(r.appointmentId);
    start(async () => {
      const res = await setWinbackOutcome(r.appointmentId, o);
      setBusyId(null);
      if ((res as any)?.error) { setDoneMsg((m) => ({ ...m, [r.appointmentId]: `Hata: ${(res as any).error}` })); return; }
      setDoneMsg((m) => ({ ...m, [r.appointmentId]: label }));
      setTimeout(() => setRows((rs) => rs.filter((x) => x.appointmentId !== r.appointmentId)), 700);
    });
  };

  if (rows.length === 0) {
    return (
      <div className="mt-10 flex flex-col items-center gap-2 text-center text-slate-400">
        <Star className="h-10 w-10 text-emerald-400" />
        <p className="text-sm">Geri kazanılacak hasta yok. Kuyruk temiz.</p>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      <p className="text-xs text-slate-500">
        Geçmişte gelmeyen ve henüz yeniden randevu almamış hastalar; öncelikli tedavi ve hasta değerine göre sıralı. Ara, fiyatı net söyle, sonucu işaretle.
      </p>
      {rows.map((r) => {
        const done = doneMsg[r.appointmentId];
        const priority = r.reasons.includes("Öncelikli tedavi");
        return (
          <div key={r.appointmentId} className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ${priority ? "ring-amber-200" : "ring-slate-200"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">{r.patientName ?? "—"}</span>
                  {r.valueBand === "yuksek" && <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-700 ring-1 ring-violet-200"><Star className="h-3 w-3" />Yüksek değerli</span>}
                  {r.valueBand === "orta" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">Orta değerli</span>}
                </div>
                <div className="mt-0.5 text-sm text-slate-600">
                  {TYPE_LABEL[r.type] ?? r.type}{r.treatmentName ? ` · ${r.treatmentName}` : ""}
                </div>
                {r.reasons.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {r.reasons.map((rs, i) => (
                      <span key={i} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                        <AlertTriangle className="h-3 w-3 text-amber-500" />{rs}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {r.phone && (
                <a href={`tel:${r.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-100">
                  <Phone className="h-4 w-4" />{r.phone}
                </a>
              )}
            </div>
            {done ? (
              <div className="mt-3 text-sm font-semibold text-emerald-600">✓ {done}</div>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {OUTCOMES.map((o) => (
                  <button key={o.key} type="button" disabled={busyId === r.appointmentId}
                    onClick={() => act(r, o.key, o.label)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${o.c}`}>
                    {busyId === r.appointmentId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <o.icon className="h-3.5 w-3.5" />}
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
