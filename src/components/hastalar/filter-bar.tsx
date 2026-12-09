"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { Search, RotateCcw, Loader2, SlidersHorizontal } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";

type Option = { id: number; name: string };
const ALL = "all";

export function PatientFilterBar({
  reps,
  cities,
  insurances,
}: {
  reps: Option[];
  cities: string[];
  insurances: Option[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [open, setOpen] = useState(false);

  const setParam = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (v === null || v === "" || v === ALL) next.delete(k);
        else next.set(k, v);
      }
      next.delete("page"); // filtre değişince ilk sayfaya dön
      startTransition(() => router.push(`${pathname}?${next.toString()}`));
    },
    [params, pathname, router],
  );

  useEffect(() => {
    const current = params.get("q") ?? "";
    if (q === current) return;
    const t = setTimeout(() => setParam({ q: q || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const rep = params.get("rep") ?? ALL;
  const city = params.get("city") ?? ALL;
  const insurance = params.get("insurance") ?? ALL;
  const ptype = params.get("ptype") ?? ALL;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";

  const activeCount = ["rep", "city", "insurance", "ptype", "from", "to"].filter(
    (k) => params.get(k),
  ).length;

  const reset = () => {
    setQ("");
    startTransition(() => router.push(pathname));
  };

  return (
    <div className="mb-5 space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Ad soyad veya telefon ile ara..."
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
        <Button
          type="button"
          variant={activeCount ? "default" : "outline"}
          onClick={() => setOpen((o) => !o)}
          className="h-11"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filtreler
          {activeCount > 0 && (
            <span className="ml-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-white/25 px-1 text-xs font-bold">
              {activeCount}
            </span>
          )}
        </Button>
        {isPending && <Loader2 className="h-4 w-4 animate-spin text-brand-500" />}
      </div>

      {open && (
        <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-500">Temsilci</label>
            <Select value={rep} onValueChange={(v) => setParam({ rep: v })}>
              <SelectTrigger><SelectValue placeholder="Tümü" /></SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value={ALL}>Tümü</SelectItem>
                {reps.map((r) => (
                  <SelectItem key={r.id} value={String(r.id)}>{r.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-500">Şehir</label>
            <Select value={city} onValueChange={(v) => setParam({ city: v })}>
              <SelectTrigger><SelectValue placeholder="Tümü" /></SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value={ALL}>Tümü</SelectItem>
                {cities.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-500">Sigorta</label>
            <Select value={insurance} onValueChange={(v) => setParam({ insurance: v })}>
              <SelectTrigger><SelectValue placeholder="Tümü" /></SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value={ALL}>Tümü</SelectItem>
                {insurances.map((i) => (
                  <SelectItem key={i.id} value={String(i.id)}>{i.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-500">Hasta Tipi</label>
            <Select value={ptype} onValueChange={(v) => setParam({ ptype: v })}>
              <SelectTrigger><SelectValue placeholder="Tümü" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tümü</SelectItem>
                <SelectItem value="turk">Türk</SelectItem>
                <SelectItem value="yabanci">Yabancı</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-500">Başlangıç Tarihi</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setParam({ from: e.target.value || null })}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-500">Bitiş Tarihi</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setParam({ to: e.target.value || null })}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div className="flex items-end sm:col-span-2 lg:col-span-3">
            <Button variant="ghost" onClick={reset} type="button">
              <RotateCcw className="h-4 w-4" />
              Tüm filtreleri temizle
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
