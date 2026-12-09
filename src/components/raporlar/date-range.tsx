"use client";

import { useRouter, usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarRange, Loader2 } from "lucide-react";

export function DateRange({ from, to }: { from: string; to: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const [pending, start] = useTransition();

  const apply = () => {
    start(() => {
      router.push(`${pathname}?from=${f}&to=${t}`);
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-slate-200/70">
      <CalendarRange className="ml-2 h-4 w-4 text-slate-400" />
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
        onClick={apply}
        disabled={pending}
        className="flex h-8 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
      >
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        Uygula
      </button>
    </div>
  );
}
