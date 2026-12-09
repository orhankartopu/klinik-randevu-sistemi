import { Lightbulb, AlertTriangle, Info, ArrowUpCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Suggestion } from "@/lib/data/suggestions";

const STYLE: Record<Suggestion["severity"], { chip: string; icon: React.ComponentType<{ className?: string }>; label: string; iconColor: string }> = {
  high: { chip: "bg-rose-50 text-rose-700 ring-rose-200", icon: AlertTriangle, label: "Öncelikli", iconColor: "text-rose-500" },
  medium: { chip: "bg-amber-50 text-amber-700 ring-amber-200", icon: ArrowUpCircle, label: "İyileştir", iconColor: "text-amber-500" },
  low: { chip: "bg-slate-100 text-slate-600 ring-slate-200", icon: Info, label: "Bilgi", iconColor: "text-slate-400" },
};

export function Suggestions({ items, plain = false }: { items: Suggestion[]; plain?: boolean }) {
  return (
    <div className={plain ? "" : "rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70"}>
      {!plain && (
        <h3 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-800">
          <Lightbulb className="h-5 w-5 text-brand-500" />
          İyileştirme Önerileri
          <span className="text-xs font-normal text-slate-400">(otomatik analiz)</span>
        </h3>
      )}
      <ul className="space-y-2.5">
        {items.map((s, i) => {
          const st = STYLE[s.severity];
          return (
            <li key={i} className="flex items-start gap-3 rounded-xl border border-slate-100 p-3">
              <st.icon className={cn("mt-0.5 h-5 w-5 shrink-0", st.iconColor)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset", st.chip)}>
                    {st.label}
                  </span>
                  <span className="text-xs font-medium text-slate-400">{s.target}</span>
                  <span className="text-sm font-semibold text-slate-800">{s.title}</span>
                </div>
                <p className="mt-0.5 text-sm text-slate-600">{s.detail}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
