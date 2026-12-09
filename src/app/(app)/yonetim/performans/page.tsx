import { Printer } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getRepKpi, getRepCandidates } from "@/lib/data/rep-performance";
import { getPerformanceSuggestions } from "@/lib/data/suggestions";
import { PageHeader } from "@/components/page-header";
import { RepKpi } from "@/components/raporlar/rep-kpi";
import { Suggestions } from "@/components/raporlar/suggestions";
import { RepDateRange } from "@/components/raporlar/rep-date-range";
import { RepUserFilter } from "@/components/raporlar/rep-user-filter";
import { formatDate } from "@/lib/utils";

type SP = Record<string, string | string[] | undefined>;
const one = (v: SP[string]) => (Array.isArray(v) ? v[0] : v);

function shiftDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}`;
}

export default async function PerformansPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const session = await requireAdmin();
  const sp = await searchParams;

  const today = new Date().toLocaleDateString("en-CA");
  const from = one(sp.from) ?? shiftDays(today, -29);
  const to = one(sp.to) ?? today;
  const repsParam = one(sp.reps);
  const repIds = repsParam
    ? repsParam.split(",").map(Number).filter((n) => Number.isFinite(n))
    : undefined;

  const [{ rows }, suggestions, candidates] = await Promise.all([
    getRepKpi(session, from, to, repIds),
    getPerformanceSuggestions(session, from, to),
    getRepCandidates(),
  ]);

  return (
    <div>
      <PageHeader
        title="Performans KPI"
        subtitle={`${formatDate(from)} – ${formatDate(to)} · ${rows.length} temsilci değerlendirildi`}
      >
        <div className="flex items-center gap-2">
          <a
            href={`/yazdir/performans?from=${from}&to=${to}&auto=1`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            PDF / Yazdır
          </a>
          <RepUserFilter
            candidates={candidates}
            currentIds={rows.map((r) => r.id)}
            customized={!!repIds}
          />
          <RepDateRange from={from} to={to} today={today} />
        </div>
      </PageHeader>

      <RepKpi rows={rows} />

      <div className="mt-5">
        <Suggestions items={suggestions} />
      </div>
    </div>
  );
}
