import Link from "next/link";
import { ChevronRight, Sparkles } from "lucide-react";
import type { RepEvalRow } from "@/lib/data/rep-eval";

function ScoreBadge({ score }: { score: number | null }) {
  if (score == null)
    return <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-medium text-slate-400">—</span>;
  const color = score >= 8 ? "bg-emerald-500" : score >= 5 ? "bg-amber-500" : "bg-rose-500";
  return (
    <span className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm font-bold text-white ${color}`}>
      {score}
    </span>
  );
}

export function RepEvalClient({ rows }: { rows: RepEvalRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="rounded-2xl bg-white p-8 text-center text-sm text-slate-400 ring-1 ring-slate-200/70">
        Son 2 ayda AI çağrı özeti bulunan temsilci yok. (Çağrı kayıtları AI'dan geçtikçe burası dolar.)
      </p>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => (
        <Link
          key={r.repId}
          href={`/yonetim/temsilci-degerlendirme/${r.repId}`}
          className="group flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 transition-all hover:ring-brand-300"
        >
          <ScoreBadge score={r.score} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-slate-800">{r.repName ?? "—"}</p>
            <p className="text-[11px] text-slate-400">
              Son 2 ay · {r.callCount} görüşme
              {r.score == null && (
                <span className="ml-1 inline-flex items-center gap-0.5 text-brand-500">
                  <Sparkles className="h-3 w-3" /> değerlendirilmedi
                </span>
              )}
            </p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 transition-colors group-hover:text-brand-500" />
        </Link>
      ))}
    </div>
  );
}
