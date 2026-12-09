import { CheckCircle2, ClipboardList, Stethoscope } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NurseQueueHistoryRow } from "@/lib/data/nurse-queue";

const TYPE_LABEL: Record<string, string> = { operasyon: "Operasyon", kontrol: "Kontrol", seans: "Seans" };
const TYPE_BADGE: Record<string, string> = {
  operasyon: "bg-rose-50 text-rose-700 ring-rose-600/20",
  kontrol: "bg-amber-50 text-amber-700 ring-amber-600/20",
  seans: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
};

function formatDate(dateStr: string) {
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long" });
}

function HistoryRowItem({ r }: { r: NurseQueueHistoryRow }) {
  const done = !!r.note || r.kontrolBitti;
  const seriBittiLabel = r.type === "seans" ? "Seans" : "Kontrol";
  return (
    <div className={cn("rounded-2xl bg-white p-4 shadow-sm ring-1", done ? "ring-slate-200/70" : "ring-amber-200 bg-amber-50/30")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-800">{r.patientName ?? "Hasta"}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <span className={cn("rounded-full px-2 py-0.5 font-semibold ring-1 ring-inset", TYPE_BADGE[r.type])}>{TYPE_LABEL[r.type] ?? r.type}</span>
            <span>{r.time}</span>
            {r.doctorName && <span className="flex items-center gap-1"><Stethoscope className="h-3 w-3" />{r.doctorName}</span>}
            {r.treatmentName && <span>· {r.treatmentName}</span>}
          </p>
        </div>
        {r.kontrolBitti && (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
            <CheckCircle2 className="h-3.5 w-3.5" /> {seriBittiLabel} bitti
          </span>
        )}
      </div>
      {r.note ? (
        <p className="mt-2 rounded-xl bg-slate-50 p-2.5 text-sm text-slate-600">
          {r.note}
          {r.nurseName && <span className="ml-1.5 text-xs text-slate-400">— {r.nurseName}</span>}
        </p>
      ) : !r.kontrolBitti ? (
        <p className="mt-2 text-xs italic text-amber-600">Not girilmemiş.</p>
      ) : null}
    </div>
  );
}

export function NurseQueueHistory({ rows }: { rows: NurseQueueHistoryRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-10 text-center shadow-sm ring-1 ring-slate-200/70">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <ClipboardList className="h-6 w-6" />
        </div>
        <p className="text-sm text-slate-400">Geçmişte "geldi" işaretlenmiş operasyon/kontrol/seans yok.</p>
      </div>
    );
  }

  const byDate = new Map<string, NurseQueueHistoryRow[]>();
  for (const r of rows) {
    const list = byDate.get(r.date) ?? [];
    list.push(r);
    byDate.set(r.date, list);
  }

  return (
    <div className="space-y-6">
      {[...byDate.entries()].map(([date, dateRows]) => (
        <div key={date} className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-500">
            {formatDate(date)} <span className="text-slate-400">({dateRows.length})</span>
          </h3>
          {dateRows.map((r) => <HistoryRowItem key={r.appointmentId} r={r} />)}
        </div>
      ))}
    </div>
  );
}
