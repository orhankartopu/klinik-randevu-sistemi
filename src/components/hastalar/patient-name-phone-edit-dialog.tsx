"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updatePatientNamePhone } from "@/lib/actions/patients";

/** Kısıtlı düzenleme: yalnızca ad soyad + telefon (LIMITED_WRITE_USER_IDS için). */
export function PatientNamePhoneEditDialog({
  patientId,
  fullName,
  phone,
}: {
  patientId: number;
  fullName: string;
  phone: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const res = await updatePatientNamePhone(patientId, fd);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Ad ve telefon güncellendi.");
        setOpen(false);
        router.refresh();
      }
    });
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-xs font-medium text-white ring-1 ring-white/30 transition-colors hover:bg-white/30"
      >
        <Pencil className="h-3.5 w-3.5" />
        Ad/Telefon Düzenle
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ad Soyad / Telefon Düzenle</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="np-fullName">Ad Soyad <span className="text-rose-500">*</span></Label>
              <Input id="np-fullName" name="fullName" required defaultValue={fullName} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="np-phone">Cep Telefonu <span className="text-rose-500">*</span></Label>
              <Input id="np-phone" name="phone" required defaultValue={phone} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button>
              <Button type="submit" variant="teal" disabled={pending}>
                {pending ? "Kaydediliyor..." : "Kaydet"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
