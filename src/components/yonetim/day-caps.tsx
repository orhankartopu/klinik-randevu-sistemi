"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertTriangle, Trash2, Pencil, Plus, Stethoscope, ShieldAlert, X } from "lucide-react";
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
import { addDayCap, deleteDayCap } from "@/lib/actions/settings";

const ALL = "all";
const TYPE_LABEL: Record<string, string> = { randevu: "Randevu", kontrol: "Kontrol", seans: "Seans", operasyon: "Operasyon" };
const TYPES = ["randevu", "kontrol", "seans", "operasyon"];

type Doctor = { id: number; name: string };
type Cap = {
  id: number;
  date: string;
  doctorId: number | null;
  doctorName: string | null;
  type: string;
  maxCount: number;
  note: string | null;
  booked: number;
};

export function DayCaps({ caps, doctors }: { caps: Cap[]; doctors: Doctor[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<Cap | null>(null);
  const [doctorId, setDoctorId] = useState(ALL);
  const [type, setType] = useState("seans");

  const startEdit = (c: Cap) => {
    setEditing(c);
    setType(c.type);
    setDoctorId(c.doctorId ? String(c.doctorId) : ALL);
  };

  const cancelEdit = () => {
    setEditing(null);
    setDoctorId(ALL);
    setType("seans");
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (doctorId !== ALL) fd.set("doctorId", doctorId);
    fd.set("type", type);
    start(async () => {
      const res = await addDayCap(fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success(editing ? "İstisna günü güncellendi." : "İstisna günü kaydedildi.");
        cancelEdit();
        router.refresh();
      }
    });
  };

  const remove = (id: number) => {
    if (!window.confirm("Bu istisna kaldırılsın mı? (Sınır kalkar, günlük normal kapasiteye döner)")) return;
    start(async () => {
      await deleteDayCap(id);
      toast.success("Kaldırıldı.");
      if (editing?.id === id) cancelEdit();
      router.refresh();
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {/* Ekleme / Düzenleme formu */}
      <div className={cn("rounded-2xl bg-white p-5 shadow-sm ring-1", editing ? "ring-2 ring-brand-300" : "ring-slate-200/70")}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-semibold text-slate-800">
            {editing ? <Pencil className="h-4 w-4 text-brand-500" /> : <Plus className="h-4 w-4 text-brand-500" />}
            {editing ? "İstisnayı Düzenle" : "Yeni İstisna Günü"}
          </h3>
          {editing && (
            <button type="button" onClick={cancelEdit} className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-600">
              <X className="h-3.5 w-3.5" /> İptal
            </button>
          )}
        </div>
        <form key={editing?.id ?? "new"} onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label>Tarih</Label>
            <Input type="date" name="date" defaultValue={editing?.date} required />
          </div>
          <div className="space-y-1.5">
            <Label>Randevu Tipi</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {TYPES.map((t) => (
                  <SelectItem key={t} value={t}>{TYPE_LABEL[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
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
          <div className="space-y-1.5">
            <Label>Üst Sınır (o gün en fazla kaç {TYPE_LABEL[type].toLocaleLowerCase("tr")})</Label>
            <Input type="number" name="maxCount" min={0} step={1} placeholder="Örn. 10" defaultValue={editing?.maxCount} required />
          </div>
          <div className="space-y-1.5">
            <Label>Not (opsiyonel)</Label>
            <Input name="note" placeholder="Örn. Yarım gün çalışılacak" defaultValue={editing?.note ?? ""} />
          </div>
          <Button type="submit" variant="teal" className="w-full" disabled={pending}>
            {editing ? <Pencil className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
            {editing ? "Güncelle" : "İstisna Ekle"}
          </Button>
        </form>
      </div>

      {/* Liste */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70 lg:col-span-2">
        <h3 className="mb-4 font-semibold text-slate-800">
          Yaklaşan İstisna Günleri ({caps.length})
        </h3>
        {caps.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <p className="text-sm text-slate-400">Henüz istisna günü tanımlanmadı — tüm günler normal kapasitede.</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {caps.map((c) => {
              const full = c.booked >= c.maxCount;
              const near = !full && c.maxCount > 0 && c.booked / c.maxCount >= 0.7;
              return (
                <li
                  key={c.id}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border px-4 py-3",
                    editing?.id === c.id ? "border-brand-300 bg-brand-50/40" : "border-slate-100",
                  )}
                >
                  <span className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                    full ? "bg-rose-50 text-rose-600" : near ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600",
                  )}>
                    <AlertTriangle className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 font-medium text-slate-700">
                      {formatDate(c.date)} · {TYPE_LABEL[c.type] ?? c.type}
                      <span className="inline-flex items-center gap-1 text-xs font-normal text-slate-400">
                        <Stethoscope className="h-3 w-3" />{c.doctorName ?? "Tüm Doktorlar"}
                      </span>
                    </p>
                    <p className="text-sm text-slate-500">
                      <span className={cn("font-bold", full ? "text-rose-600" : near ? "text-amber-600" : "text-emerald-600")}>
                        {c.booked}/{c.maxCount}
                      </span>{" "}
                      dolu{c.note && <span className="text-slate-400"> · {c.note}</span>}
                    </p>
                  </div>
                  <button
                    onClick={() => startEdit(c)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500 transition-transform hover:scale-105 hover:bg-slate-200"
                    title="Düzenle"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => remove(c.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-400 text-white transition-transform hover:scale-105"
                    title="Sil"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
