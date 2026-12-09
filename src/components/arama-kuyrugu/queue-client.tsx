"use client";

import { useState, useTransition } from "react";
import { Phone, Check, PhoneOff, CalendarX, Clock3, AlertTriangle, Loader2 } from "lucide-react";
import { setCallOutcome, type CallOutcome } from "@/lib/actions/call-queue";
import type { QueueRow } from "@/lib/data/call-queue";

const TYPE_LABEL: Record<string, string> = { randevu: "Muayene", kontrol: "Kontrol", seans: "Seans", operasyon: "Operasyon" };
const BAND: Record<string, { c: string; t: string }> = {
  yuksek: { c: "bg-rose-100 text-rose-700 ring-rose-200", t: "Yüksek risk" },
  orta: { c: "bg-amber-100 text-amber-700 ring-amber-200", t: "Orta risk" },
  dusuk: { c: "bg-emerald-100 text-emerald-700 ring-emerald-200", t: "Düşük risk" },
};
const OUTCOMES: { key: CallOutcome; label: string; icon: typeof Check; c: string }[] = [
  { key: "geliyor", label: "Geliyor", icon: Check, c: "bg-emerald-600 hover:bg-emerald-700" },
  { key: "ulasilamadi", label: "Ulaşılamadı", icon: PhoneOff, c: "bg-slate-500 hover:bg-slate-600" },
  { key: "erteledi", label: "Erteledi", icon: Clock3, c: "bg-amber-500 hover:bg-amber-600" },
  { key: "iptal", label: "İptal", icon: CalendarX, c: "bg-rose-600 hover:bg-rose-700" },
];

export function QueueClient({ rows: initial }: { rows: QueueRow[] }) {
  const [rows, setRows] = useState<QueueRow[]>(initial);
  const [doneMsg, setDoneMsg] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [, start] = useTransition();

  const act = (r: QueueRow, o: CallOutcome, label: string) => {
    setBusyId(r.appointmentId);
    start(async () => {
      const res = await setCallOutcome(r.appointmentId, o);
      setBusyId(null);
      if ((res as any)?.error) { setDoneMsg((m) => ({ ...m, [r.appointmentId]: `Hata: ${(res as any).error}` })); return; }
      setDoneMsg((m) => ({ ...m, [r.appointmentId]: label }));
      setTimeout(() => setRows((rs) => rs.filter((x) => x.appointmentId !== r.appointmentId)), 700);
    });
  };

  if (rows.length === 0) {
    return (
      <div className="mt-10 flex flex-col items-center gap-2 text-center text-slate-400">
        <Check className="h-10 w-10 text-emerald-400" />
        <p className="text-sm">Teyit bekleyen randevu yok. Kuyruk temiz.</p>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      <p className="text-xs text-slate-500">
        Yaklaşan randevular no-show riskine göre sıralı. Hastayı arayıp sonucu işaretle — işaretlenen randevu kuyruktan düşer.
      </p>
      {rows.map((r) => {
        const band = BAND[r.band] ?? BAND.orta;
        const done = doneMsg[r.appointmentId];
        return (
          <div key={r.appointmentId} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">{r.patientName ?? "—"}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${band.c}`}>%{r.score} · {band.t}</span>
                  {r.isToday && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-200">Bugün</span>}
                </div>
                <div className="mt-0.5 text-sm text-slate-600">
                  {r.date} · {r.time} · {TYPE_LABEL[r.type] ?? r.type}
                  {r.doctorName ? ` · ${r.doctorName}` : ""}{r.treatmentName ? ` · ${r.treatmentName}` : ""}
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
