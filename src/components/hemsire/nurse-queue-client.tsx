"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckCircle2, ClipboardList, Save, Stethoscope } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { saveNurseNote, markKontrolBitti } from "@/lib/actions/nurse-queue";

const TYPE_LABEL: Record<string, string> = { operasyon: "Operasyon", kontrol: "Kontrol", seans: "Seans" };
const TYPE_BADGE: Record<string, string> = {
  operasyon: "bg-rose-50 text-rose-700 ring-rose-600/20",
  kontrol: "bg-amber-50 text-amber-700 ring-amber-600/20",
  seans: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
};

type QueueRow = {
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  doctorId: number | null;
  doctorName: string | null;
  treatmentName: string | null;
  type: string;
  time: string;
  noteId: number | null;
  note: string | null;
  kontrolBitti: boolean;
  plannedAt: string | Date | null;
  nurseName: string | null;
  followupGiven?: boolean;
};

function QueueRowItem({ r }: { r: QueueRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState(r.note ?? "");
  const locked = !!r.plannedAt;
  // "Randevu Ver" ile ileri bir kontrol/seans açıldıysa işlem tamamlanmış sayılır (not gerekmez).
  const given = !!r.followupGiven;
  const done = !!r.note || r.kontrolBitti || given;

  const save = () => {
    if (!note.trim()) { toast.error("Not boş olamaz."); return; }
    start(async () => {
      const res = await saveNurseNote(r.appointmentId, r.patientId, note);
      if (res?.error) toast.error(res.error);
      else { toast.success("Not kaydedildi."); router.refresh(); }
    });
  };

  const seriBittiLabel = r.type === "seans" ? "seans" : "kontrol";
  const seriBittiClick = () => {
    if (!window.confirm(`${r.patientName ?? "Hasta"} için ${seriBittiLabel} serisini "bitti" olarak işaretleyeyim mi?`)) return;
    start(async () => {
      const res = await markKontrolBitti(r.appointmentId, r.patientId);
      if (res?.error) toast.error(res.error);
      else { toast.success(`${seriBittiLabel[0].toUpperCase()}${seriBittiLabel.slice(1)} bitti olarak işaretlendi.`); router.refresh(); }
    });
  };

  return (
    <div className={cn("rounded-2xl bg-white p-4 shadow-sm ring-1", locked ? "ring-emerald-200 bg-emerald-50/30" : done ? "ring-brand-200" : "ring-slate-200/70")}>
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
        {locked && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Planlandı
          </span>
        )}
        {!locked && r.kontrolBitti && (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
            <CheckCircle2 className="h-3.5 w-3.5" /> {seriBittiLabel[0].toUpperCase()}{seriBittiLabel.slice(1)} bitti
          </span>
        )}
        {!locked && !r.kontrolBitti && given && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Randevu verildi
          </span>
        )}
      </div>

      {!r.kontrolBitti && (
        <div className="mt-3 space-y-2">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Bir sonraki işlem tarihi/planı — örn. 15 gün sonra kontrole gelecek"
            rows={2}
            disabled={locked}
            className="text-sm"
          />
          {!locked && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="teal" onClick={save} disabled={pending}>
                <Save className="h-3.5 w-3.5" /> Kaydet
              </Button>
              {(r.type === "kontrol" || r.type === "seans") && (
                <Button type="button" size="sm" variant="outline" onClick={seriBittiClick} disabled={pending}>
                  <CheckCircle2 className="h-3.5 w-3.5" /> {r.type === "seans" ? "Seans Bitti" : "Kontrol Bitti"}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function NurseQueueClient({ rows }: { rows: QueueRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-10 text-center shadow-sm ring-1 ring-slate-200/70">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <ClipboardList className="h-6 w-6" />
        </div>
        <p className="text-sm text-slate-400">Bugün için "geldi" işaretlenmiş operasyon/kontrol/seans yok.</p>
      </div>
    );
  }
  const simdi = rows.filter((r) => !r.note && !r.kontrolBitti && !r.followupGiven);
  const oncekiler = rows.filter((r) => !!r.note || r.kontrolBitti || !!r.followupGiven);
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <p className="text-sm text-slate-500">
          <b className="text-brand-600">{simdi.length}</b> işlem için henüz not girilmedi.
        </p>
        {simdi.length === 0 ? (
          <p className="rounded-2xl bg-white p-6 text-center text-sm text-slate-400 shadow-sm ring-1 ring-slate-200/70">
            Bekleyen işlem yok.
          </p>
        ) : (
          simdi.map((r) => <QueueRowItem key={r.appointmentId} r={r} />)
        )}
      </div>

      {oncekiler.length > 0 && (
        <div className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-500">
            Öncekiler <span className="text-slate-400">({oncekiler.length})</span>
          </h3>
          {oncekiler.map((r) => <QueueRowItem key={r.appointmentId} r={r} />)}
        </div>
      )}
    </div>
  );
}
