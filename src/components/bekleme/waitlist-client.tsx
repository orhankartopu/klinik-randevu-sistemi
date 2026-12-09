"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { PhoneCall, CalendarCheck2, XCircle, Clock, ArrowRight, AlarmClock, Flame } from "lucide-react";
import { CopyCell } from "@/components/hastalar/copy-cell";
import { setWaitlistStatus } from "@/lib/actions/waitlist";

type Row = {
  id: number; patientId: number; patientName: string; phone: string | null;
  treatmentName: string | null; doctorName: string | null; preferredType: string;
  earliestDate: string | null; latestDate: string | null; priority: number;
  note: string | null; status: string; repName: string | null; createdAt: Date | string; calledAt: Date | string | null;
};
type Opt = { id: number; name: string };

const TYPE_LBL: Record<string, string> = { randevu: "Randevu", kontrol: "Kontrol", seans: "Seans", operasyon: "Operasyon" };
const STATUS_TABS = [
  { key: "bekliyor", label: "Bekleyenler" },
  { key: "cagrildi", label: "Çağrılanlar" },
  { key: "planlandi", label: "Planlananlar" },
  { key: "iptal", label: "Çıkarılanlar" },
  { key: "hepsi", label: "Tümü" },
];
const PRI = (p: number) =>
  p >= 2 ? { label: "Acil", cls: "bg-rose-100 text-rose-700", icon: Flame }
  : p === 1 ? { label: "Yüksek", cls: "bg-amber-100 text-amber-700", icon: AlarmClock }
  : null;

const fmtDate = (d: string | Date | null) => (d ? new Date(d).toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "—");

export function WaitlistClient({
  rows, doctors, treatments, current, canWrite,
}: {
  rows: Row[]; doctors: Opt[]; treatments: Opt[];
  current: { status: string; doctor: string; treatment: string };
  canWrite: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [busy, start] = useTransition();

  const apply = (patch: Partial<typeof current>) => {
    const next = { ...current, ...patch };
    const p = new URLSearchParams();
    if (next.status && next.status !== "bekliyor") p.set("status", next.status);
    if (next.doctor) p.set("doctor", next.doctor);
    if (next.treatment) p.set("treatment", next.treatment);
    router.push(`${pathname}${p.toString() ? `?${p}` : ""}`);
  };

  const act = (id: number, status: string, msg: string) => {
    start(async () => {
      const res = await setWaitlistStatus(id, status);
      if (res?.error) toast.error(res.error);
      else { toast.success(msg); router.refresh(); }
    });
  };

  const inputCls = "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none";

  return (
    <div className="space-y-4">
      {/* Sekmeler + filtreler */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => apply({ status: t.key })}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                current.status === t.key ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <select value={current.doctor} onChange={(e) => apply({ doctor: e.target.value })} className={inputCls}>
            <option value="">Tüm doktorlar</option>
            {doctors.map((d) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
          </select>
          <select value={current.treatment} onChange={(e) => apply({ treatment: e.target.value })} className={inputCls}>
            <option value="">Tüm tedaviler</option>
            {treatments.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
          </select>
        </div>
      </div>

      {/* Liste */}
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-semibold">Hasta</th>
              <th className="px-4 py-3 font-semibold">İstenen</th>
              <th className="px-4 py-3 font-semibold">Tarih Aralığı</th>
              <th className="px-4 py-3 font-semibold">Öncelik</th>
              <th className="px-4 py-3 font-semibold">Ekleyen</th>
              {canWrite && <th className="px-4 py-3 font-semibold">İşlem</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {rows.map((r) => {
              const pri = PRI(r.priority);
              return (
                <tr key={r.id} className="align-top hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/hastalar/${r.patientId}`} className="font-semibold text-brand-600 hover:underline">{r.patientName}</Link>
                    <div className="mt-0.5">{r.phone ? <CopyCell value={r.phone} /> : <span className="text-slate-300">—</span>}</div>
                    {r.note && <p className="mt-1 max-w-xs text-xs text-slate-400">{r.note}</p>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <span className="font-medium">{TYPE_LBL[r.preferredType] ?? r.preferredType}</span>
                    <div className="text-xs text-slate-400">{r.treatmentName ?? "Tedavi farketmez"}{r.doctorName ? ` · ${r.doctorName}` : " · Doktor farketmez"}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{fmtDate(r.earliestDate)} – {fmtDate(r.latestDate)}</span>
                  </td>
                  <td className="px-4 py-3">
                    {pri ? (
                      <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${pri.cls}`}><pri.icon className="h-3.5 w-3.5" />{pri.label}</span>
                    ) : <span className="text-xs text-slate-400">Normal</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                    {r.repName ?? "—"}<div className="text-slate-300">{fmtDate(r.createdAt)}</div>
                  </td>
                  {canWrite && (
                    <td className="whitespace-nowrap px-4 py-3">
                      {r.status === "bekliyor" && (
                        <div className="flex gap-1.5">
                          <button onClick={() => act(r.id, "cagrildi", "Çağrıldı olarak işaretlendi")} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 disabled:opacity-50"><PhoneCall className="h-3.5 w-3.5" />Çağrıldı</button>
                          <button onClick={() => act(r.id, "iptal", "Listeden çıkarıldı")} disabled={busy} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-400 hover:text-rose-600 disabled:opacity-50"><XCircle className="h-3.5 w-3.5" />Çıkar</button>
                        </div>
                      )}
                      {r.status === "cagrildi" && (
                        <div className="flex gap-1.5">
                          <button onClick={() => act(r.id, "planlandi", "Planlandı olarak işaretlendi")} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"><CalendarCheck2 className="h-3.5 w-3.5" />Planlandı</button>
                          <button onClick={() => act(r.id, "bekliyor", "Tekrar sıraya alındı")} disabled={busy} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-700 disabled:opacity-50"><ArrowRight className="h-3.5 w-3.5" />Geri</button>
                        </div>
                      )}
                      {(r.status === "planlandi" || r.status === "iptal") && (
                        <button onClick={() => act(r.id, "bekliyor", "Tekrar sıraya alındı")} disabled={busy} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-400 hover:text-brand-600 disabled:opacity-50"><ArrowRight className="h-3.5 w-3.5" />Sıraya al</button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={canWrite ? 6 : 5} className="px-4 py-12 text-center text-sm text-slate-400">Bu filtrede bekleyen hasta yok.<br /><span className="text-xs">Hasta detay sayfasından "Bekleme Listesine Ekle" ile ekleyebilirsin.</span></td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
