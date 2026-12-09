"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { Search, Loader2, Ban } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

const ALL = "all";

export function FilterBar() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");

  const setParam = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "" || value === ALL) next.delete(key);
        else next.set(key, value);
      }
      startTransition(() => {
        router.push(`${pathname}?${next.toString()}`);
      });
    },
    [params, pathname, router],
  );

  // arama debounce
  useEffect(() => {
    const current = params.get("q") ?? "";
    if (q === current) return;
    const t = setTimeout(() => setParam({ q: q || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const type = params.get("type") ?? ALL;
  const status = params.get("status") ?? ALL;
  const showCancelled = params.get("cancelled") === "1";

  return (
    <div className="space-y-4">
      {/* Tablo üstü filtreler */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={type} onValueChange={(v) => setParam({ type: v })}>
            <SelectTrigger className="h-9 w-[150px]">
              <SelectValue placeholder="Randevu Tipi" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tüm Tipler</SelectItem>
              <SelectItem value="randevu">Randevu</SelectItem>
              <SelectItem value="kontrol">Kontrol</SelectItem>
              <SelectItem value="seans">Seans</SelectItem>
              <SelectItem value="operasyon">Operasyon</SelectItem>
            </SelectContent>
          </Select>

          <Select value={status} onValueChange={(v) => setParam({ status: v })}>
            <SelectTrigger className="h-9 w-[150px]">
              <SelectValue placeholder="Durum" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tüm Durumlar</SelectItem>
              <SelectItem value="bekliyor">Bekliyor</SelectItem>
              <SelectItem value="geldi">Geldi</SelectItem>
              <SelectItem value="ulasilamadi">Ulaşılamadı</SelectItem>
              <SelectItem value="gelmedi">Gelmedi</SelectItem>
              <SelectItem value="iptal">İptal</SelectItem>
            </SelectContent>
          </Select>

          <button
            type="button"
            onClick={() => setParam({ cancelled: showCancelled ? null : "1" })}
            title="İptal edilen randevuları da göster (varsayılan: gizli)"
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition-colors",
              showCancelled
                ? "border-rose-200 bg-rose-50 text-rose-600"
                : "border-slate-200 text-slate-500 hover:bg-slate-50",
            )}
          >
            <Ban className="h-4 w-4" />
            İptalleri göster
          </button>

          {isPending && (
            <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Hasta ara..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-700 placeholder:text-slate-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
      </div>
    </div>
  );
}
