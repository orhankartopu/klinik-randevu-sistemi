"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Clock, Trash2, Plus, Stethoscope } from "lucide-react";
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
import { formatDate, cn } from "@/lib/utils";
import { addHourWindow, deleteHourWindow } from "@/lib/actions/settings";

const ALL = "all";

type Doctor = { id: number; name: string };
type Window = {
  id: number;
  date: string;
  doctorId: number | null;
  doctorName: string | null;
  startTime: string;
  endTime: string;
  note: string | null;
};

export function DoctorHours({ windows, doctors }: { windows: Window[]; doctors: Doctor[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [doctorId, setDoctorId] = useState(ALL);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (doctorId !== ALL) fd.set("doctorId", doctorId);
    start(async () => {
      const res = await addHourWindow(fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Çalışma saati kaydedildi.");
        setDoctorId(ALL);
        (e.target as HTMLFormElement).reset();
        router.refresh();
      }
    });
  };

  const remove = (id: number) => {
    if (!window.confirm("Bu çalışma saati kısıtlaması kaldırılsın mı? (O gün tüm saatler açılır)")) return;
    start(async () => {
      await deleteHourWindow(id);
      toast.success("Kaldırıldı.");
      router.refresh();
    });
  };

  return (
    <div className="mt-6 grid gap-5 lg:grid-cols-3">
      {/* Ekleme formu */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-semibold text-slate-800">
            <Plus className="h-4 w-4 text-brand-500" />
            Doktor Çalışma Saati
          </h3>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label>Tarih</Label>
            <Input type="date" name="date" required />
          </div>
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
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Başlangıç</Label>
              <Input type="time" name="startTime" defaultValue="09:00" required />
            </div>
            <div className="space-y-1.5">
              <Label>Bitiş</Label>
              <Input type="time" name="endTime" defaultValue="18:00" required />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Not (opsiyonel)</Label>
            <Input name="note" placeholder="Örn. Hoca öğleden sonra gelecek" />
          </div>
          <p className="text-xs text-slate-400">
            O gün doktor <b>sadece</b> bu saat aralığında çalışır; dışındaki saatlere randevu verilemez.
            Tüm gün kapatmak için Takvim Kapatma kullanın.
          </p>
          <Button type="submit" variant="teal" className="w-full" disabled={pending}>
            <Clock className="h-4 w-4" /> Çalışma Saati Ekle
          </Button>
        </form>
      </div>

      {/* Liste */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 lg:col-span-2">
        <h3 className="mb-4 font-semibold text-slate-800">
          Tanımlı Çalışma Saatleri ({windows.length})
        </h3>
        {windows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Clock className="h-6 w-6" />
            </div>
            <p className="text-sm text-slate-400">Çalışma saati kısıtlaması yok — tüm günler 09:00–18:00 açık.</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {windows.map((w) => (
              <li key={w.id} className="flex items-center gap-3 rounded-xl border border-slate-100 px-4 py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <Clock className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 font-medium text-slate-700">
                    {formatDate(w.date)}
                    <span className="inline-flex items-center gap-1 text-xs font-normal text-slate-400">
                      <Stethoscope className="h-3 w-3" />{w.doctorName ?? "Tüm Doktorlar"}
                    </span>
                  </p>
                  <p className="text-sm text-slate-500">
                    <span className="font-bold text-amber-600">{w.startTime}–{w.endTime}</span> çalışır
                    {w.note && <span className="text-slate-400"> · {w.note}</span>}
                  </p>
                </div>
                <button
                  onClick={() => remove(w.id)}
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
