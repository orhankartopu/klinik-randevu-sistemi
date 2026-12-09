import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

const ACCENTS: Record<string, { bar: string; icon: string; value: string }> = {
  brand: { bar: "bg-brand-500", icon: "bg-brand-50 text-brand-600", value: "text-brand-600" },
  emerald: { bar: "bg-emerald-500", icon: "bg-emerald-50 text-emerald-600", value: "text-emerald-600" },
  amber: { bar: "bg-amber-500", icon: "bg-amber-50 text-amber-600", value: "text-amber-600" },
  indigo: { bar: "bg-indigo-500", icon: "bg-indigo-50 text-indigo-600", value: "text-indigo-600" },
  rose: { bar: "bg-rose-500", icon: "bg-rose-50 text-rose-600", value: "text-rose-600" },
  sky: { bar: "bg-sky-500", icon: "bg-sky-50 text-sky-600", value: "text-sky-600" },
  slate: { bar: "bg-slate-400", icon: "bg-slate-100 text-slate-500", value: "text-slate-600" },
};

export function StatCard({
  label,
  value,
  icon: Icon,
  accent = "brand",
  hint,
  badge,
}: {
  label: string;
  value: number | string;
  icon?: LucideIcon;
  accent?: keyof typeof ACCENTS;
  hint?: string;
  /** Değerin altında öne çıkan küçük yeşil rozet (ör. "+3 bugün eklenen"). */
  badge?: string;
}) {
  const a = ACCENTS[accent] ?? ACCENTS.brand;
  return (
    <div className="relative overflow-hidden rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-slate-500">{label}</p>
          <p className={cn("mt-1.5 text-2xl font-bold", a.value)}>{value}</p>
          {badge && (
            <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 ring-1 ring-emerald-200">
              {badge}
            </span>
          )}
          {hint && <p className="mt-0.5 text-[11px] text-slate-400">{hint}</p>}
        </div>
        {Icon && (
          <div
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
              a.icon,
            )}
          >
            <Icon className="h-[18px] w-[18px]" />
          </div>
        )}
      </div>
      <div className={cn("absolute inset-x-0 bottom-0 h-1", a.bar)} />
    </div>
  );
}
