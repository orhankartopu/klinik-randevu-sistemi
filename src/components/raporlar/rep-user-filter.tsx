"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Users, Loader2, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { ROLE_LABELS } from "@/lib/constants";
import type { Role } from "@/lib/db/schema";

type Candidate = { id: number; name: string; role: string };

export function RepUserFilter({
  candidates,
  currentIds,
  customized,
}: {
  candidates: Candidate[];
  currentIds: number[];
  customized: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(() => new Set(currentIds));
  const [pending, start] = useTransition();

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pushWith = (reps: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (reps) params.set("reps", reps);
    else params.delete("reps");
    start(() => {
      router.push(`${pathname}?${params.toString()}`);
      setOpen(false);
    });
  };

  const apply = () => pushWith([...selected].sort((a, b) => a - b).join(","));
  const reset = () => {
    setSelected(new Set(currentIds));
    pushWith(null);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors",
            customized
              ? "border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100"
              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
          )}
        >
          <Users className="h-4 w-4" />
          Kullanıcılar {customized ? `(${currentIds.length})` : ""}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80" align="end">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Listede görünecek kullanıcılar
        </p>
        <div className="max-h-72 space-y-0.5 overflow-y-auto pr-1">
          {candidates.map((c) => (
            <label
              key={c.id}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50"
            >
              <input
                type="checkbox"
                checked={selected.has(c.id)}
                onChange={() => toggle(c.id)}
                className="h-4 w-4 rounded border-slate-300 text-brand-500 focus:ring-brand-400"
              />
              <span className="flex-1 truncate text-slate-700">{c.name}</span>
              <span className="text-[11px] text-slate-400">
                {ROLE_LABELS[c.role as Role] ?? c.role}
              </span>
            </label>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <button
            onClick={reset}
            disabled={pending}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Varsayılana dön
          </button>
          <button
            onClick={apply}
            disabled={pending || selected.size === 0}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
          >
            {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Uygula
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
