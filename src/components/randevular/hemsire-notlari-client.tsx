"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { CheckCircle2, MessageSquareText, Stethoscope, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { markPlanned } from "@/lib/actions/nurse-queue";

const TYPE_LABEL: Record<string, string> = { operasyon: "Operasyon", kontrol: "Kontrol", seans: "Seans" };

type Row = {
  noteId: number;
  patientId: number;
  patientName: string | null;
  doctorName: string | null;
  treatmentName: string | null;
  type: string;
  apptDate: string;
  note: string;
  nurseName: string | null;
  createdAt: string | Date;
};

export function HemsireNotlariClient({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const done = (noteId: number) => {
    start(async () => {
      await markPlanned(noteId);
      toast.success("Planlandı olarak işaretlendi.");
      router.refresh();
    });
  };

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-10 text-center shadow-sm ring-1 ring-slate-200/70">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-500">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <p className="text-sm text-slate-400">Bekleyen hemşire notu yok — hepsi planlandı.</p>
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.noteId} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Link href={`/hastalar/${r.patientId}`} className="font-semibold text-slate-800 hover:underline">
                {r.patientName ?? "Hasta"}
              </Link>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">{TYPE_LABEL[r.type] ?? r.type}</span>
                <span>{formatDate(r.apptDate)}</span>
                {r.doctorName && <span className="flex items-center gap-1"><Stethoscope className="h-3 w-3" />{r.doctorName}</span>}
                {r.treatmentName && <span>· {r.treatmentName}</span>}
              </p>
              <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-brand-50/60 p-2.5 text-sm text-slate-700">
                <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                {r.note}
              </p>
              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-400">
                <User className="h-3 w-3" /> {r.nurseName ?? "—"} girdi
              </p>
            </div>
            <Button type="button" size="sm" variant="teal" onClick={() => done(r.noteId)} disabled={pending}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Planlandı Olarak İşaretle
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
