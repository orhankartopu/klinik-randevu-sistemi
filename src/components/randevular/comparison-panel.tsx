"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { BarChart3, ChevronDown, Loader2, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fetchTypeBreakdown } from "@/lib/actions/appointments";

type Breakdown = {
  operasyon: number;
  randevu: number;
  kontrol: number;
  seans: number;
  toplam: number;
  iptal: number;
};

const ROWS: { key: keyof Breakdown; label: string; dot: string }[] = [
  { key: "operasyon", label: "Operasyon", dot: "bg-rose-400" },
  { key: "randevu", label: "Randevu", dot: "bg-brand-400" },
  { key: "kontrol", label: "Kontrol", dot: "bg-indigo-400" },
  { key: "seans", label: "Seans", dot: "bg-sky-400" },
];

const pad2 = (n: number) => String(n).padStart(2, "0");

function monthDefaults() {
  const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD (yerel)
  const monthStart = `${today.slice(0, 7)}-01`;
  const [y, m] = today.slice(0, 7).split("-").map(Number);
  // Geçen ayın ilk ve son günü (Ocak ise bir önceki yılın Aralık'ı)
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
  const prevLastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const prevFrom = `${py}-${pad2(pm)}-01`;
  const prevTo = `${py}-${pad2(pm)}-${pad2(prevLastDay)}`;
  return { today, monthStart, prevFrom, prevTo };
}

function DateRange({
  label,
  from,
  to,
  onFrom,
  onTo,
  accent,
}: {
  label: string;
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  accent: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold", accent)}>
        {label}
      </span>
      <input
        type="date"
        value={from}
        onChange={(e) => onFrom(e.target.value)}
        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-700 focus:border-brand-400 focus:outline-none"
      />
      <span className="text-slate-400">–</span>
      <input
        type="date"
        value={to}
        onChange={(e) => onTo(e.target.value)}
        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-700 focus:border-brand-400 focus:outline-none"
      />
    </div>
  );
}

export function ComparisonPanel() {
  const d = monthDefaults();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const [from1, setFrom1] = useState(d.monthStart);
  const [to1, setTo1] = useState(d.today);
  const [cmp, setCmp] = useState(false);
  const [from2, setFrom2] = useState(d.prevFrom);
  const [to2, setTo2] = useState(d.prevTo);

  const [res1, setRes1] = useState<Breakdown | null>(null);
  const [res2, setRes2] = useState<Breakdown | null>(null);

  const run = () => {
    if (!from1 || !to1) {
      toast.error("Dönem 1 için iki tarih de girin.");
      return;
    }
    start(async () => {
      const r1 = await fetchTypeBreakdown(from1, to1);
      if ("error" in r1) {
        toast.error(r1.error);
        return;
      }
      setRes1(r1.data);
      if (cmp && from2 && to2) {
        const r2 = await fetchTypeBreakdown(from2, to2);
        if ("error" in r2) {
          toast.error(r2.error);
          setRes2(null);
          return;
        }
        setRes2(r2.data);
      } else {
        setRes2(null);
      }
    });
  };

  const diffCell = (a: number, b: number) => {
    const fark = a - b;
    const pct = b === 0 ? null : Math.round((fark / b) * 100);
    const color = fark > 0 ? "text-emerald-600" : fark < 0 ? "text-rose-600" : "text-slate-400";
    return (
      <span className={cn("font-semibold tabular-nums", color)}>
        {fark > 0 ? "+" : ""}
        {fark}
        {pct !== null && (
          <span className="ml-1 text-[11px] font-medium opacity-80">
            ({pct > 0 ? "+" : ""}
            {pct}%)
          </span>
        )}
      </span>
    );
  };

  return (
    <div className="my-5 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-slate-50"
      >
        <span className="flex items-center gap-2 font-semibold text-slate-700">
          <BarChart3 className="h-4 w-4 text-brand-500" />
          Tarih Aralığı Analizi / Karşılaştırma
        </span>
        <ChevronDown className={cn("h-4 w-4 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="space-y-4 border-t border-slate-100 px-4 py-4">
          <p className="text-xs text-slate-500">
            Tarih aralığı seçin; o aralıktaki randevular tipe göre (operasyon / randevu / kontrol / seans)
            ayrıntılı sayılır. İstersen ikinci bir dönem girip karşılaştır.
          </p>

          <div className="space-y-2.5">
            <DateRange
              label="Dönem 1"
              from={from1}
              to={to1}
              onFrom={setFrom1}
              onTo={setTo1}
              accent="bg-brand-50 text-brand-700"
            />
            {cmp && (
              <DateRange
                label="Dönem 2"
                from={from2}
                to={to2}
                onFrom={setFrom2}
                onTo={setTo2}
                accent="bg-amber-50 text-amber-700"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="default" onClick={run} disabled={pending} className="gap-1.5">
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <BarChart3 className="h-4 w-4" />}
              {pending ? "Hesaplanıyor…" : "Hesapla"}
            </Button>
            <button
              type="button"
              onClick={() => setCmp((c) => !c)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium ring-1 transition-colors",
                cmp
                  ? "bg-amber-50 text-amber-700 ring-amber-200"
                  : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
              )}
            >
              <Scale className="h-4 w-4" />
              {cmp ? "Karşılaştırma açık" : "İkinci dönemle karşılaştır"}
            </button>
          </div>

          {res1 && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase text-slate-500">
                    <th className="px-3 py-2">Tip</th>
                    <th className="px-3 py-2 text-right">Dönem 1</th>
                    {res2 && <th className="px-3 py-2 text-right">Dönem 2</th>}
                    {res2 && <th className="px-3 py-2 text-right">Fark (D1−D2)</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {ROWS.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-2 font-medium">
                          <span className={cn("h-2 w-2 rounded-full", row.dot)} />
                          {row.label}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{res1[row.key]}</td>
                      {res2 && <td className="px-3 py-2 text-right font-semibold tabular-nums">{res2[row.key]}</td>}
                      {res2 && <td className="px-3 py-2 text-right">{diffCell(res1[row.key], res2[row.key])}</td>}
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-200 bg-slate-50/50">
                    <td className="px-3 py-2 font-bold text-slate-800">Toplam (iptal hariç)</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-800">{res1.toplam}</td>
                    {res2 && <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-800">{res2.toplam}</td>}
                    {res2 && <td className="px-3 py-2 text-right">{diffCell(res1.toplam, res2.toplam)}</td>}
                  </tr>
                </tbody>
              </table>
              <p className="px-3 pt-2 text-[11px] text-slate-400">
                İptal (bilgi): Dönem 1 → {res1.iptal}
                {res2 && ` · Dönem 2 → ${res2.iptal}`}. Tip sayıları iptal edilenleri içermez.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
