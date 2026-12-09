"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Wallet, Save, Loader2, History } from "lucide-react";
import { setExamFee, setPriceScript } from "@/lib/actions/pricing";

type Fee = { category: string; currency: string; amount: number; effectiveFrom: string };
type Hist = Fee & { note: string | null; createdAt: string };

const SLOTS = [
  { category: "yerli", currency: "TRY", label: "Yerli hasta", unit: "TL" },
  { category: "yabanci", currency: "USD", label: "Yurtdışı hasta", unit: "USD" },
  { category: "yabanci", currency: "EUR", label: "Yurtdışı hasta", unit: "EUR" },
];
const fmt = (n: number) => n.toLocaleString("tr-TR");

export function PricingAdminClient({ fees, history, script }: { fees: Fee[]; history: Hist[]; script: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [scriptText, setScriptText] = useState(script);
  const [drafts, setDrafts] = useState<Record<string, { amount: string; eff: string }>>({});

  const cur = (c: string, u: string) => fees.find((f) => f.category === c && f.currency === u);
  const keyOf = (c: string, u: string) => `${c}-${u}`;

  const save = (category: string, currency: string) => {
    const d = drafts[keyOf(category, currency)];
    if (!d?.amount) { setMsg("Tutar girin."); return; }
    setMsg("");
    start(async () => {
      const res = await setExamFee({ category, currency, amount: Number(d.amount), effectiveFrom: d.eff || undefined });
      if ((res as any)?.error) { setMsg((res as any).error); return; }
      setMsg("Kaydedildi.");
      setDrafts((s) => ({ ...s, [keyOf(category, currency)]: { amount: "", eff: "" } }));
      router.refresh();
    });
  };

  const saveScript = () => {
    setMsg("");
    start(async () => {
      const res = await setPriceScript(scriptText);
      if ((res as any)?.error) { setMsg((res as any).error); return; }
      setMsg("Script kaydedildi.");
      router.refresh();
    });
  };

  return (
    <div className="mt-4 flex flex-col gap-5">
      {msg && <div className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700 ring-1 ring-brand-200">{msg}</div>}

      {/* Ücret slotları */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800"><Wallet className="h-4 w-4 text-emerald-600" /> Güncel Muayene Ücretleri</div>
        <div className="flex flex-col gap-3">
          {SLOTS.map((s) => {
            const c = cur(s.category, s.currency);
            const k = keyOf(s.category, s.currency);
            const d = drafts[k] ?? { amount: "", eff: "" };
            return (
              <div key={k} className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
                <div className="min-w-[150px]">
                  <div className="text-sm font-medium text-slate-700">{s.label}</div>
                  <div className="text-lg font-bold text-emerald-700 tabular-nums">{c ? `${fmt(c.amount)} ${s.unit}` : "—"}</div>
                  {c && <div className="text-[11px] text-slate-400">{c.effectiveFrom} tarihinden beri</div>}
                </div>
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <input type="number" inputMode="numeric" placeholder={`Yeni ${s.unit}`} value={d.amount}
                    onChange={(e) => setDrafts((x) => ({ ...x, [k]: { ...d, amount: e.target.value } }))}
                    className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-400" />
                  <input type="date" value={d.eff} title="Geçerlilik başlangıcı (boş = bugün)"
                    onChange={(e) => setDrafts((x) => ({ ...x, [k]: { ...d, eff: e.target.value } }))}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-400" />
                  <button type="button" disabled={pending} onClick={() => save(s.category, s.currency)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                    {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Güncelle
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Script */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="mb-2 text-sm font-semibold text-slate-800">Temsilci Scripti</div>
        <p className="mb-2 text-xs text-slate-500">Hastayla konuşurken temsilciye gösterilir. <code className="rounded bg-slate-100 px-1">{"{FEE}"}</code> yazısı hastanın tipine göre otomatik ücretle değişir.</p>
        <textarea value={scriptText} onChange={(e) => setScriptText(e.target.value)} rows={3}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-400" />
        <button type="button" disabled={pending} onClick={saveScript}
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-50">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Scripti Kaydet
        </button>
      </div>

      {/* Geçmiş */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800"><History className="h-4 w-4 text-slate-500" /> Değişiklik Geçmişi</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-400">
              <th className="py-1 pr-3">Kategori</th><th className="py-1 pr-3">Tutar</th><th className="py-1 pr-3">Geçerli</th><th className="py-1">Not</th>
            </tr></thead>
            <tbody>
              {history.map((h, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="py-1.5 pr-3 text-slate-600">{h.category === "yabanci" ? "Yurtdışı" : "Yerli"} / {h.currency}</td>
                  <td className="py-1.5 pr-3 font-medium tabular-nums text-slate-800">{fmt(h.amount)} {h.currency === "TRY" ? "TL" : h.currency}</td>
                  <td className="py-1.5 pr-3 text-slate-500">{h.effectiveFrom}</td>
                  <td className="py-1.5 text-slate-400">{h.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
