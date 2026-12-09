"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Hourglass, Plus, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { addToWaitlist, setWaitlistStatus } from "@/lib/actions/waitlist";

type Entry = {
  id: number; treatmentName: string | null; doctorName: string | null; preferredType: string;
  earliestDate: string | null; latestDate: string | null; priority: number; status: string; note: string | null;
};
type Opt = { id: number; name: string };

const TYPE_LBL: Record<string, string> = { randevu: "Randevu", kontrol: "Kontrol", seans: "Seans", operasyon: "Operasyon" };
const STATUS_LBL: Record<string, { t: string; c: string }> = {
  bekliyor: { t: "Bekliyor", c: "bg-amber-100 text-amber-700" },
  cagrildi: { t: "Çağrıldı", c: "bg-brand-100 text-brand-700" },
  planlandi: { t: "Planlandı", c: "bg-emerald-100 text-emerald-700" },
  iptal: { t: "Çıkarıldı", c: "bg-slate-100 text-slate-500" },
};

export function WaitlistPanel({
  patientId, entries, doctors, treatments, canWrite,
}: {
  patientId: number; entries: Entry[]; doctors: Opt[]; treatments: Opt[]; canWrite: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [f, setF] = useState({ preferredType: "operasyon", treatmentId: "", doctorId: "", priority: "0", earliestDate: "", latestDate: "", note: "" });

  const active = entries.filter((e) => e.status === "bekliyor" || e.status === "cagrildi");

  const submit = () => {
    start(async () => {
      const res = await addToWaitlist({
        patientId,
        preferredType: f.preferredType,
        treatmentId: f.treatmentId ? Number(f.treatmentId) : null,
        doctorId: f.doctorId ? Number(f.doctorId) : null,
        priority: Number(f.priority),
        earliestDate: f.earliestDate || null,
        latestDate: f.latestDate || null,
        note: f.note || null,
      });
      if (res?.error) { toast.error(res.error); return; }
      toast.success("Bekleme listesine eklendi.");
      setOpen(false);
      setF({ preferredType: "operasyon", treatmentId: "", doctorId: "", priority: "0", earliestDate: "", latestDate: "", note: "" });
      router.refresh();
    });
  };

  const remove = (id: number) => {
    start(async () => {
      const res = await setWaitlistStatus(id, "iptal");
      if (res?.error) toast.error(res.error);
      else { toast.success("Listeden çıkarıldı."); router.refresh(); }
    });
  };

  const inputCls = "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none";

  return (
    <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-center gap-3 rounded-t-2xl border-b border-amber-100 bg-amber-50 px-5 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-700"><Hourglass className="h-5 w-5" /></div>
        <div className="flex-1">
          <h2 className="font-semibold text-amber-900">Bekleme Listesi</h2>
          <p className="text-xs text-amber-700/70">Erken tarih / iptal doldurma</p>
        </div>
        {canWrite && !open && (
          <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-amber-700 ring-1 ring-inset ring-amber-200 hover:bg-amber-100">
            <Plus className="h-4 w-4" /> Ekle
          </button>
        )}
      </div>

      <div className="p-4">
        {/* Ekleme formu */}
        {open && (
          <div className="mb-4 space-y-3 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/60">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-500">Tip
                <select value={f.preferredType} onChange={(e) => setF({ ...f, preferredType: e.target.value })} className={`mt-1 ${inputCls}`}>
                  {["operasyon", "randevu", "kontrol", "seans"].map((t) => <option key={t} value={t}>{TYPE_LBL[t]}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-500">Öncelik
                <select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} className={`mt-1 ${inputCls}`}>
                  <option value="0">Normal</option><option value="1">Yüksek</option><option value="2">Acil</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-500">Tedavi (opsiyonel)
                <select value={f.treatmentId} onChange={(e) => setF({ ...f, treatmentId: e.target.value })} className={`mt-1 ${inputCls}`}>
                  <option value="">Farketmez</option>
                  {treatments.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-500">Doktor (opsiyonel)
                <select value={f.doctorId} onChange={(e) => setF({ ...f, doctorId: e.target.value })} className={`mt-1 ${inputCls}`}>
                  <option value="">Farketmez</option>
                  {doctors.map((d) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
                </select>
              </label>
              <div className="text-xs font-medium text-slate-500">En erken (opsiyonel)
                <div className="mt-1"><DatePicker value={f.earliestDate} onChange={(v) => setF({ ...f, earliestDate: v })} placeholder="Tarih seç" /></div>
              </div>
              <div className="text-xs font-medium text-slate-500">En geç (opsiyonel)
                <div className="mt-1"><DatePicker value={f.latestDate} onChange={(v) => setF({ ...f, latestDate: v })} placeholder="Tarih seç" align="right" /></div>
              </div>
            </div>
            <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Not (ör. hafta içi olmaz, sabah tercih)" className={inputCls} />
            <div className="flex gap-2">
              <Button variant="teal" size="sm" onClick={submit} disabled={busy}><Check className="h-4 w-4" /> Kaydet</Button>
              <Button variant="outline" size="sm" onClick={() => setOpen(false)} disabled={busy}>Vazgeç</Button>
            </div>
          </div>
        )}

        {/* Mevcut kayıtlar */}
        {active.length === 0 && !open ? (
          <p className="py-2 text-center text-sm text-slate-400">Bu hasta bekleme listesinde değil.</p>
        ) : (
          <div className="space-y-2">
            {entries.filter((e) => e.status !== "iptal").map((e) => {
              const st = STATUS_LBL[e.status] ?? STATUS_LBL.bekliyor;
              return (
                <div key={e.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm">
                  <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${st.c}`}>{st.t}</span>
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-slate-700">{TYPE_LBL[e.preferredType] ?? e.preferredType}</span>
                    <span className="text-slate-400"> · {e.treatmentName ?? "Tedavi farketmez"}{e.doctorName ? ` · ${e.doctorName}` : ""}</span>
                    {e.priority > 0 && <span className="ml-1 text-xs font-semibold text-amber-600">({e.priority === 2 ? "Acil" : "Yüksek"})</span>}
                    {e.note && <p className="truncate text-xs text-slate-400">{e.note}</p>}
                  </div>
                  {canWrite && e.status !== "planlandi" && (
                    <button onClick={() => remove(e.id)} disabled={busy} className="shrink-0 text-slate-300 hover:text-rose-600 disabled:opacity-50" title="Listeden çıkar"><X className="h-4 w-4" /></button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
