import { CheckCircle2, PenLine, Stethoscope } from "lucide-react";
import { formatDateTime, initials } from "@/lib/utils";
import { NurseNoteCorrectionButton } from "@/components/hastalar/nurse-note-correction-button";

type NurseNote = {
  noteId: number;
  appointmentDate: string;
  appointmentType: string;
  treatmentName: string | null;
  note: string | null;
  kontrolBitti: boolean;
  nurseName: string | null;
  createdAt: Date;
  plannedAt: Date | null;
  correctionNote: string | null;
  correctionAt: Date | null;
  correctionAcknowledgedAt: Date | null;
};

const TYPE_LABEL: Record<string, string> = { operasyon: "Operasyon", kontrol: "Kontrol", seans: "Seans" };

function formatApptDate(dateStr: string) {
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
}

export function NurseNotesLog({ notes }: { notes: NurseNote[] }) {
  return (
    <div className="relative rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      <div className="absolute -top-3.5 left-5">
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm">
          <Stethoscope className="h-4 w-4" />
          Hemşire Takibi
        </span>
      </div>
      <div className="p-5 pt-9">
        {notes.length === 0 ? (
          <div className="rounded-xl bg-slate-50 px-4 py-5 text-center text-sm text-slate-400">
            Bu hasta için henüz hemşire notu girilmemiş.
          </div>
        ) : (
          <ul className="space-y-2">
            {notes.map((n) => (
              <li key={n.noteId} className="border-b border-slate-50 pb-2 last:border-0">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[10px] font-semibold text-teal-700">
                    {initials(n.nurseName ?? "?")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-700">{n.nurseName ?? "Bilinmiyor"}</span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                        {TYPE_LABEL[n.appointmentType] ?? n.appointmentType} · {formatApptDate(n.appointmentDate)}
                      </span>
                      {n.treatmentName && <span className="text-[11px] text-slate-400">{n.treatmentName}</span>}
                      {n.kontrolBitti && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                          <CheckCircle2 className="h-3 w-3" /> Bitti
                        </span>
                      )}
                      {n.plannedAt && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Planlandı
                        </span>
                      )}
                      <span className="ml-auto text-[11px] text-slate-400">{formatDateTime(n.createdAt)}</span>
                    </div>
                    {n.note && <p className="mt-0.5 text-sm text-slate-600">{n.note}</p>}

                    {n.correctionNote && (
                      <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700">
                          <PenLine className="h-3 w-3" /> Düzeltme
                          {n.correctionAcknowledgedAt ? (
                            <span className="ml-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-emerald-700">Revize edildi</span>
                          ) : (
                            <span className="ml-1 rounded-full bg-rose-100 px-1.5 py-0.5 text-rose-700">Bekliyor</span>
                          )}
                          {n.correctionAt && <span className="ml-auto font-normal text-amber-500">{formatDateTime(n.correctionAt)}</span>}
                        </div>
                        <p className="mt-1 text-sm text-amber-800">{n.correctionNote}</p>
                      </div>
                    )}

                    {n.plannedAt && !n.correctionNote && (
                      <div className="mt-2">
                        <NurseNoteCorrectionButton noteId={n.noteId} />
                      </div>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
