"use client";

import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { CheckCircle2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { acknowledgeCorrection } from "@/lib/actions/nurse-queue";
import { formatDateTime } from "@/lib/utils";

type Row = {
  noteId: number;
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  treatmentName: string | null;
  originalNote: string | null;
  correctionNote: string;
  nurseName: string | null;
  correctionAt: string;
};

function Item({ r }: { r: Row }) {
  const [pending, start] = useTransition();
  const ack = () => {
    start(async () => {
      const res = await acknowledgeCorrection(r.noteId);
      if ("error" in res) toast.error(res.error);
      else toast.success("Düzeltme kapatıldı.");
    });
  };
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-amber-200">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={`/hastalar/${r.patientId}`} className="font-semibold text-slate-800 hover:underline">
            {r.patientName ?? "Hasta"}
          </Link>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {r.treatmentName && <span>{r.treatmentName}</span>}
            {r.nurseName && <span>· Hemşire: {r.nurseName}</span>}
            <span>· {formatDateTime(r.correctionAt)}</span>
          </p>
        </div>
        <Button type="button" size="sm" variant="teal" onClick={ack} disabled={pending} className="gap-1">
          <CheckCircle2 className="h-3.5 w-3.5" /> Gördüm, revize ettim
        </Button>
      </div>
      {r.originalNote && (
        <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-500">
          <span className="font-semibold">Orijinal not:</span> {r.originalNote}
        </p>
      )}
      <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm text-amber-800">
        <PenLine className="mr-1 inline h-3.5 w-3.5" />
        {r.correctionNote}
      </p>
    </div>
  );
}

export function PendingCorrectionsPanel({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mb-5 space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-rose-700">
        <PenLine className="h-4 w-4" /> Düzeltme Bekleyen Notlar ({rows.length})
      </h2>
      <div className="space-y-2">
        {rows.map((r) => <Item key={r.noteId} r={r} />)}
      </div>
    </div>
  );
}
