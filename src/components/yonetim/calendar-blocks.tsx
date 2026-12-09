"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { CalendarOff, Trash2, Plus, Stethoscope } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { addCalendarBlock, deleteCalendarBlock } from "@/lib/actions/settings";

type Doctor = { id: number; name: string };
type Block = {
  id: number;
  doctorId: number | null;
  doctorName: string | null;
  startDate: string;
  endDate: string;
  reason: string | null;
};
const ALL = "all";

export function CalendarBlocks({
  blocks,
  doctors,
}: {
  blocks: Block[];
  doctors: Doctor[];
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  const [doctorId, setDoctorId] = useState(ALL);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (doctorId !== ALL) fd.set("doctorId", doctorId);
    start(async () => {
      const res = await addCalendarBlock(fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Takvim kapatma eklendi.");
        formRef.current?.reset();
        setDoctorId(ALL);
        router.refresh();
      }
    });
  };

  const remove = (id: number) => {
    if (!window.confirm("Bu kapatma silinsin mi?")) return;
    start(async () => {
      await deleteCalendarBlock(id);
      toast.success("Kaldırıldı.");
      router.refresh();
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {/* Ekleme formu */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <h3 className="mb-4 flex items-center gap-2 font-semibold text-slate-800">
          <Plus className="h-4 w-4 text-brand-500" />
          Yeni Kapatma
        </h3>
        <form ref={formRef} onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label>Doktor</Label>
            <Select value={doctorId} onValueChange={setDoctorId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Tüm Doktorlar</SelectItem>
                {doctors.map((d) => (
                  <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label>Başlangıç</Label>
              <Input type="date" name="startDate" required />
            </div>
            <div className="space-y-1.5">
              <Label>Bitiş</Label>
              <Input type="date" name="endDate" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Sebep</Label>
            <Input name="reason" placeholder="Örn. Yıllık izin, kongre..." />
          </div>
          <Button type="submit" variant="teal" className="w-full" disabled={pending}>
            <CalendarOff className="h-4 w-4" />
            Takvimi Kapat
          </Button>
        </form>
      </div>

      {/* Liste */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 lg:col-span-2">
        <h3 className="mb-4 font-semibold text-slate-800">
          Kapatmalar ({blocks.length})
        </h3>
        {blocks.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <CalendarOff className="h-6 w-6" />
            </div>
            <p className="text-sm text-slate-400">Henüz kapatma yok.</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {blocks.map((b) => (
              <li
                key={b.id}
                className="flex items-center gap-3 rounded-xl border border-slate-100 px-4 py-3"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <CalendarOff className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 font-medium text-slate-700">
                    <Stethoscope className="h-3.5 w-3.5 text-slate-400" />
                    {b.doctorName ?? "Tüm Doktorlar"}
                  </p>
                  <p className="text-sm text-slate-500">
                    {formatDate(b.startDate)}
                    {b.endDate !== b.startDate && ` – ${formatDate(b.endDate)}`}
                    {b.reason && <span className="text-slate-400"> · {b.reason}</span>}
                  </p>
                </div>
                <button
                  onClick={() => remove(b.id)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-400 text-white transition-transform hover:scale-105"
                  title="Sil"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
