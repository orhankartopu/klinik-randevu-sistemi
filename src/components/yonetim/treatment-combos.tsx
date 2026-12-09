"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, Trash2, Clock } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { APPOINTMENT_TYPE_LABELS } from "@/lib/constants";
import {
  addTreatmentCombo,
  deleteTreatmentCombo,
  setTreatmentComboActive,
} from "@/lib/actions/settings";
import type { AppointmentType } from "@/lib/db/schema";

type Option = { id: number; name: string };
type Combo = {
  id: number;
  doctorId: number | null;
  treatmentId: number | null;
  appointmentType: AppointmentType | null;
  durationMinutes: number;
  note: string | null;
  isActive: boolean;
  doctorName: string | null;
  treatmentName: string | null;
};

const ALL = "__all__";
const TYPES: AppointmentType[] = ["randevu", "kontrol", "seans", "operasyon"];

export function TreatmentCombos({
  doctors,
  treatments,
  combos,
}: {
  doctors: Option[];
  treatments: Option[];
  combos: Combo[];
}) {
  const [doctorId, setDoctorId] = useState(ALL);
  const [treatmentId, setTreatmentId] = useState(ALL);
  const [type, setType] = useState(ALL);
  const [duration, setDuration] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  const add = () => {
    if (!duration || Number(duration) <= 0) {
      toast.error("Geçerli bir süre (dk) girin.");
      return;
    }
    if (doctorId === ALL && treatmentId === ALL && type === ALL) {
      toast.error("Doktor, tedavi veya işlem tipinden en az birini seçin.");
      return;
    }
    const fd = new FormData();
    if (doctorId !== ALL) fd.set("doctorId", doctorId);
    if (treatmentId !== ALL) fd.set("treatmentId", treatmentId);
    if (type !== ALL) fd.set("appointmentType", type);
    fd.set("durationMinutes", duration);
    fd.set("note", note);
    start(async () => {
      const res = await addTreatmentCombo(fd);
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("Kombinasyon kuralı eklendi.");
      setDoctorId(ALL);
      setTreatmentId(ALL);
      setType(ALL);
      setDuration("");
      setNote("");
    });
  };

  const remove = (id: number) => {
    if (!window.confirm("Bu kural silinsin mi?")) return;
    start(async () => {
      await deleteTreatmentCombo(id);
      toast.success("Kural silindi.");
    });
  };

  const toggle = (id: number, next: boolean) => {
    start(async () => {
      await setTreatmentComboActive(id, next);
    });
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      {/* Ekleme formu */}
      <div className="grid gap-3 rounded-xl bg-slate-50/70 p-4 ring-1 ring-slate-100 md:grid-cols-[1.2fr_1.4fr_1fr_0.7fr_1.4fr_auto] md:items-end">
        <Field label="Doktor">
          <Select value={doctorId} onValueChange={setDoctorId}>
            <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tüm doktorlar</SelectItem>
              {doctors.map((d) => (
                <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Tedavi / Hastalık">
          <Select value={treatmentId} onValueChange={setTreatmentId}>
            <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value={ALL}>Tüm tedaviler</SelectItem>
              {treatments.map((t) => (
                <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="İşlem Tipi">
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tüm tipler</SelectItem>
              {TYPES.map((t) => (
                <SelectItem key={t} value={t}>{APPOINTMENT_TYPE_LABELS[t]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Süre (dk)">
          <Input
            type="number"
            min={1}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            className="bg-white"
            placeholder="20"
          />
        </Field>
        <Field label="Not (opsiyonel)">
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="bg-white"
            placeholder="Örn. onam formu al"
          />
        </Field>
        <Button onClick={add} disabled={pending} variant="teal">
          <Plus className="h-4 w-4" />
          Ekle
        </Button>
      </div>

      {/* Liste */}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[13px] font-bold uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3">Aktif</th>
              <th className="px-4 py-3">Doktor</th>
              <th className="px-4 py-3">Tedavi / Hastalık</th>
              <th className="px-4 py-3">İşlem Tipi</th>
              <th className="px-4 py-3">Süre</th>
              <th className="px-4 py-3">Not</th>
              <th className="px-4 py-3 text-right">İşlem</th>
            </tr>
          </thead>
          <tbody>
            {combos.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                  Henüz kombinasyon kuralı eklenmedi.
                </td>
              </tr>
            ) : (
              combos.map((c) => (
                <tr
                  key={c.id}
                  className={cn("border-b border-slate-100 hover:bg-slate-50/50", !c.isActive && "opacity-50")}
                >
                  <td className="px-4 py-3">
                    <button onClick={() => toggle(c.id, !c.isActive)} title="Aktif/pasif">
                      <span className={cn("relative block h-5 w-9 rounded-full transition-colors", c.isActive ? "bg-emerald-500" : "bg-slate-300")}>
                        <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", c.isActive ? "left-4" : "left-0.5")} />
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-700">
                    {c.doctorName ?? <span className="italic text-slate-400">Tüm doktorlar</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {c.treatmentName ?? <span className="italic text-slate-400">Tüm tedaviler</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {c.appointmentType ? APPOINTMENT_TYPE_LABELS[c.appointmentType] : <span className="italic text-slate-400">Tüm tipler</span>}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {c.durationMinutes} dk
                    </span>
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 text-slate-500">{c.note ?? ""}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => remove(c.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-rose-100 text-rose-600 transition-transform hover:scale-105"
                      title="Sil"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-slate-500">{label}</label>
      {children}
    </div>
  );
}
