"use client";

import { useState, useTransition } from "react";
import { Phone, Check, PhoneOff, CalendarCheck, Loader2, MapPin, Clock3 } from "lucide-react";
import { logSecondCall, type SecondCallResult } from "@/lib/actions/second-call";
import type { SecondCallRow } from "@/lib/data/second-call";

const RESULTS: { key: SecondCallResult; label: string; icon: typeof Check; c: string }[] = [
  { key: "randevu_aldi", label: "Randevu Aldı", icon: CalendarCheck, c: "bg-emerald-600 hover:bg-emerald-700" },
  { key: "ulasildi", label: "Ulaşıldı", icon: Check, c: "bg-sky-600 hover:bg-sky-700" },
  { key: "ulasilamadi", label: "Ulaşılamadı", icon: PhoneOff, c: "bg-slate-500 hover:bg-slate-600" },
];

export function SecondCallClient({ rows: initial }: { rows: SecondCallRow[] }) {
  const [rows, setRows] = useState<SecondCallRow[]>(initial);
  const [doneMsg, setDoneMsg] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [, start] = useTransition();

  const act = (r: SecondCallRow, res: SecondCallResult, label: string) => {
    setBusyId(r.patientId);
    start(async () => {
      const out = await logSecondCall(r.patientId, res);
      setBusyId(null);
      if ((out as { error?: string })?.error) {
        setDoneMsg((m) => ({ ...m, [r.patientId]: `Hata: ${(out as { error?: string }).error}` }));
        return;
      }
      setDoneMsg((m) => ({ ...m, [r.patientId]: label }));
      setTimeout(() => setRows((rs) => rs.filter((x) => x.patientId !== r.patientId)), 700);
    });
  };

  if (rows.length === 0) {
    return (
      <div className="mt-10 flex flex-col items-center gap-2 text-center text-slate-400">
        <Check className="h-10 w-10 text-emerald-400" />
        <p className="text-sm">2. arama bekleyen hasta yok. Havuz temiz.</p>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      <p className="text-xs text-slate-500">
        Son 7 günde kaydı açılıp randevu almamış / ulaşılamamış hastalar. Ara, sonucu işaretle — işaretlenen hasta havuzdan düşer. (Ortak havuz)
      </p>
      {rows.map((r) => {
        const done = doneMsg[r.patientId];
        return (
          <div key={r.patientId} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">{r.fullName || "—"}</span>
                  {r.closeStatus && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
                      {r.closeStatus}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-slate-600">
                  <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5 text-slate-400" />{r.createdAt}</span>
                  {r.city && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-slate-400" />{r.city}</span>}
                  {r.repName && <span className="text-slate-400">Kaydı açan: {r.repName}</span>}
                </div>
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
                {RESULTS.map((o) => (
                  <button key={o.key} type="button" disabled={busyId === r.patientId}
                    onClick={() => act(r, o.key, o.label)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${o.c}`}>
                    {busyId === r.patientId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <o.icon className="h-3.5 w-3.5" />}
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
