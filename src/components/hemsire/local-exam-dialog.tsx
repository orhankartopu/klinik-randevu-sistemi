"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Stethoscope, Loader2, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { addLocalExam } from "@/lib/actions/nurse-queue";

type Patient = { id: number; name: string; phone: string | null };

export function LocalExamDialog({ patients }: { patients: Patient[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [patientId, setPatientId] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  const submit = () => {
    if (!patientId) {
      toast.error("Lütfen hasta seçin.");
      return;
    }
    start(async () => {
      const res = await addLocalExam(Number(patientId), note);
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("Lokal muayene eklendi.");
      setOpen(false);
      setPatientId("");
      setNote("");
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="teal" className="w-full justify-center gap-1.5 sm:w-auto">
          <Plus className="h-4 w-4" /> Lokal Muayene Ekle
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-teal-700">
            <Stethoscope className="h-5 w-5" /> Lokal Muayene Ekle
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-slate-500">
            Yalnızca bugün muayeneye gelen hastalardan seçilebilir. Bu kayıt hasta geçmişine düşer
            ve performansınızda sayılır; randevu/takvim oluşturmaz.
          </p>
          <div className="space-y-1.5">
            <Label>Hasta <span className="text-rose-500">*</span></Label>
            {patients.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3 py-3 text-sm text-slate-400">
                Bugün muayeneye gelen hasta yok.
              </p>
            ) : (
              <Select value={patientId} onValueChange={setPatientId}>
                <SelectTrigger>
                  <SelectValue placeholder="Hasta seçin" />
                </SelectTrigger>
                <SelectContent>
                  {patients.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}{p.phone ? ` · ${p.phone}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="le-note">Not (opsiyonel)</Label>
            <Textarea
              id="le-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Lokal muayene notu..."
              rows={2}
            />
          </div>
          <Button variant="teal" onClick={submit} disabled={pending || patients.length === 0} className="w-full">
            {pending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            {pending ? "Ekleniyor..." : "Ekle"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
