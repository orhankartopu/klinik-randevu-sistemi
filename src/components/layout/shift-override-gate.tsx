"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { setShiftOverride } from "@/lib/actions/shift";

/**
 * Vardiya dışı çalışma kapısı. Kullanıcı kendi vardiyası dışındaysa ve o gün henüz
 * neden girmemişse, kapatılamayan bir modal ile nedeni ister. Neden girmeden işlem yapamaz.
 */
export function ShiftOverrideGate({ needs }: { needs: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [reason, setReason] = useState("");

  if (!needs) return null;

  const submit = () => {
    if (reason.trim().length < 3) {
      toast.error("Lütfen bir neden girin.");
      return;
    }
    start(async () => {
      const res = await setShiftOverride(reason);
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("Kaydedildi. İyi çalışmalar.");
      router.refresh();
    });
  };

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        className="max-w-md"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-700">
            <AlertTriangle className="h-5 w-5" /> Vardiyanız Dışındasınız
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Şu an nöbetiniz değil. İşlem yapabilmek için nedenini girin (ör. geç kaldım,
            Temsilci D yerine bakıyorum, mesai dışı acil vb.). Bu, bugünkü işlemleriniz için
            yöneticiye kayıt olarak düşer.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="shift-reason">Çalışma nedeni <span className="text-rose-500">*</span></Label>
            <Textarea
              id="shift-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Nedeni yazın..."
              rows={3}
              autoFocus
            />
          </div>
          <Button variant="teal" onClick={submit} disabled={pending} className="w-full">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {pending ? "Kaydediliyor..." : "Kaydet ve Devam Et"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
