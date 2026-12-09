"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useState } from "react";
import { Search, X, ShieldAlert, ArrowRight } from "lucide-react";

type Row = {
  id: number;
  createdAt: Date | string;
  userId: number | null;
  userName: string | null;
  action: string;
  actionText: string;
  detail: string | null;
  patientId: number | null;
  patientName: string | null;
  outOfShift: boolean;
};
type Cur = { user: string; action: string; q: string; from: string; to: string; oos: boolean };

function fmt(d: Date | string) {
  const dt = typeof d === "string" ? new Date(d) : d;
  return dt.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}

const ACTION_TONE = (a: string) =>
  a.includes("sil") || a.includes("iptal")
    ? "bg-rose-50 text-rose-700 ring-rose-200"
    : a === "impersonate" || a === "hasta_birlestir"
      ? "bg-violet-50 text-violet-700 ring-violet-200"
      : a.includes("ekle")
        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
        : "bg-slate-100 text-slate-600 ring-slate-200";

export function AuditClient({
  rows,
  users,
  actionOptions,
  current,
}: {
  rows: Row[];
  users: { id: number; name: string }[];
  actionOptions: { value: string; label: string }[];
  current: Cur;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(current.q);

  const apply = (patch: Partial<Cur>) => {
    const next = { ...current, ...patch };
    const p = new URLSearchParams();
    if (next.user) p.set("user", next.user);
    if (next.action) p.set("action", next.action);
    if (next.q) p.set("q", next.q);
    if (next.from) p.set("from", next.from);
    if (next.to) p.set("to", next.to);
    if (next.oos) p.set("oos", "1");
    router.push(`${pathname}${p.toString() ? `?${p}` : ""}`);
  };

  const hasFilter = current.user || current.action || current.q || current.from || current.to || current.oos;
  const inputCls = "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100";

  return (
    <div className="space-y-4">
      {/* Filtreler */}
      <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70">
        <form
          onSubmit={(e) => { e.preventDefault(); apply({ q }); }}
          className="relative"
        >
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Hasta / detay / kullanıcı ara..." className={`${inputCls} w-56 pl-8`} />
        </form>

        <select value={current.user} onChange={(e) => apply({ user: e.target.value })} className={inputCls}>
          <option value="">Tüm kullanıcılar</option>
          {users.map((u) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
        </select>

        <select value={current.action} onChange={(e) => apply({ action: e.target.value })} className={inputCls}>
          <option value="">Tüm işlemler</option>
          {actionOptions.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </select>

        <label className="flex items-center gap-1 text-xs text-slate-500">
          <span>Başlangıç</span>
          <input type="date" value={current.from} onChange={(e) => apply({ from: e.target.value })} className={inputCls} />
        </label>
        <label className="flex items-center gap-1 text-xs text-slate-500">
          <span>Bitiş</span>
          <input type="date" value={current.to} onChange={(e) => apply({ to: e.target.value })} className={inputCls} />
        </label>

        <button
          onClick={() => apply({ oos: !current.oos })}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium ring-1 transition-colors ${
            current.oos ? "bg-amber-500 text-white ring-amber-500" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
          }`}
        >
          <ShieldAlert className="h-4 w-4" /> Vardiya dışı
        </button>

        {hasFilter && (
          <button onClick={() => router.push(pathname)} className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm text-slate-500 hover:text-rose-600">
            <X className="h-4 w-4" /> Temizle
          </button>
        )}
      </div>

      {/* Tablo */}
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-semibold">Zaman</th>
              <th className="px-4 py-3 font-semibold">Kullanıcı</th>
              <th className="px-4 py-3 font-semibold">İşlem</th>
              <th className="px-4 py-3 font-semibold">Hasta</th>
              <th className="px-4 py-3 font-semibold">Detay</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {rows.map((r) => (
              <tr key={r.id} className="align-top hover:bg-slate-50/60">
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-500">{fmt(r.createdAt)}</td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  <span className="font-medium text-slate-700">{r.userName ?? "-"}</span>
                  {r.outOfShift && <span className="ml-1.5 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">vardiya dışı</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${ACTION_TONE(r.action)}`}>{r.actionText}</span>
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  {r.patientId ? (
                    <Link href={`/hastalar/${r.patientId}`} className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline">
                      {r.patientName ?? `#${r.patientId}`} <ArrowRight className="h-3 w-3" />
                    </Link>
                  ) : <span className="text-slate-300">—</span>}
                </td>
                <td className="px-4 py-2.5 text-slate-600">{r.detail ?? <span className="text-slate-300">—</span>}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-400">Kayıt bulunamadı.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="text-center text-xs text-slate-400">En yeni {rows.length} işlem gösteriliyor{rows.length >= 400 ? " (filtre daraltın)" : ""}.</p>
    </div>
  );
}
