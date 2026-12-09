"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Languages, X, Plus } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { INQUIRY_SEGMENTS } from "@/lib/constants";
import { addSegmentRoute, removeSegmentRoute } from "@/lib/actions/settings";

type Rep = { id: number; name: string };
type RouteRow = { segment: string; userId: number; userName: string | null };

export function SegmentRoutes({
  reps,
  routeRows,
}: {
  reps: Rep[];
  routeRows: RouteRow[];
}) {
  const [pending, start] = useTransition();
  // segment -> assigned rep listesi (yerel durum)
  const [map, setMap] = useState<Record<string, { userId: number; userName: string }[]>>(() => {
    const m: Record<string, { userId: number; userName: string }[]> = {};
    for (const s of INQUIRY_SEGMENTS) m[s.code] = [];
    for (const r of routeRows) {
      if (!m[r.segment]) m[r.segment] = [];
      m[r.segment].push({ userId: r.userId, userName: r.userName ?? "?" });
    }
    return m;
  });

  const add = (segment: string, userId: number) => {
    const rep = reps.find((r) => r.id === userId);
    if (!rep) return;
    if (map[segment]?.some((x) => x.userId === userId)) return;
    setMap((p) => ({ ...p, [segment]: [...(p[segment] ?? []), { userId, userName: rep.name }] }));
    start(async () => {
      await addSegmentRoute(segment, userId);
      toast.success(`${rep.name} → eklendi`);
    });
  };

  const remove = (segment: string, userId: number) => {
    setMap((p) => ({ ...p, [segment]: (p[segment] ?? []).filter((x) => x.userId !== userId) }));
    start(async () => {
      await removeSegmentRoute(segment, userId);
      toast.success("Çıkarıldı");
    });
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="mb-4 flex items-center gap-2 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-700 ring-1 ring-brand-100">
        <Languages className="h-4 w-4 shrink-0" />
        <span>
          Her dile bir veya <strong>birden çok</strong> temsilci atayın (ör. Türkçe → Temsilci B, Temsilci C, Temsilci D, Temsilci A).
          Gelen talep, o dile atanmış temsilcilerin ortak gelen kutusuna düşer; okundu/okunmadı hepsinde ortak görünür.
        </span>
      </div>

      <div className="space-y-2">
        {INQUIRY_SEGMENTS.map((s) => {
          const assigned = map[s.code] ?? [];
          const available = reps.filter((r) => !assigned.some((a) => a.userId === r.id));
          return (
            <div
              key={s.code}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 p-3"
            >
              <div className="w-28 shrink-0">
                <p className="text-sm font-semibold text-slate-700">{s.label}</p>
                <p className="text-[11px] uppercase tracking-wide text-slate-400">{s.code}</p>
              </div>

              <div className="flex flex-1 flex-wrap items-center gap-1.5">
                {assigned.length === 0 && (
                  <span className="text-xs italic text-slate-300">Atanmamış</span>
                )}
                {assigned.map((a) => (
                  <span
                    key={a.userId}
                    className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-2.5 pr-1 text-xs font-medium text-brand-700 ring-1 ring-brand-100"
                  >
                    {a.userName}
                    <button
                      onClick={() => remove(s.code, a.userId)}
                      disabled={pending}
                      className="flex h-4 w-4 items-center justify-center rounded-full hover:bg-brand-200"
                      title="Çıkar"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>

              <Select value="" onValueChange={(v) => add(s.code, Number(v))} disabled={pending || available.length === 0}>
                <SelectTrigger className="h-9 w-44 bg-white">
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <Plus className="h-3.5 w-3.5" /> Temsilci ekle
                  </span>
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {available.map((r) => (
                    <SelectItem key={r.id} value={String(r.id)}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>
    </div>
  );
}
