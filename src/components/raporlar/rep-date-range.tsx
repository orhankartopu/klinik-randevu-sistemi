"use client";

import { useRouter, usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarRange, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function shiftDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function RepDateRange({
  from,
  to,
  today,
}: {
  from: string;
  to: string;
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const [pending, start] = useTransition();

  const apply = (nf: string, nt: string) => {
    setF(nf);
    setT(nt);
    start(() => router.push(`${pathname}?from=${nf}&to=${nt}`));
  };

  const monthStart = today.slice(0, 7) + "-01";
  const yearStart = today.slice(0, 4) + "-01-01";
  const presets = [
    { label: "Bu Ay", from: monthStart, to: today },
    { label: "Son 30 Gün", from: shiftDays(today, -29), to: today },
    { label: "Bu Yıl", from: yearStart, to: today },
    { label: "Tümü", from: "2010-01-01", to: today },
  ];
  const activePreset = presets.find((p) => p.from === from && p.to === to)?.label;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200/70">
        {presets.map((p) => (
          <button
            key={p.label}
            onClick={() => apply(p.from, p.to)}
            className={cn(
              "h-8 rounded-lg px-3 text-sm font-medium transition-colors",
              activePreset === p.label
                ? "bg-brand-500 text-white"
                : "text-slate-500 hover:bg-slate-50",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-slate-200/70">
        <CalendarRange className="ml-1.5 h-4 w-4 text-slate-400" />
        <input
          type="date"
          value={f}
          onChange={(e) => setF(e.target.value)}
          className="h-8 rounded-lg border-0 bg-transparent px-1 text-sm text-slate-600 focus:outline-none"
        />
        <span className="text-slate-300">—</span>
        <input
          type="date"
          value={t}
          onChange={(e) => setT(e.target.value)}
          className="h-8 rounded-lg border-0 bg-transparent px-1 text-sm text-slate-600 focus:outline-none"
        />
        <button
          onClick={() => apply(f, t)}
          disabled={pending}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
        >
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Uygula
        </button>
      </div>
    </div>
  );
}
