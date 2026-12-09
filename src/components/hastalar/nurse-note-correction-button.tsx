"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PenLine } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { addNurseNoteCorrection } from "@/lib/actions/nurse-queue";

/** Zaten planlanmış (kilitli) bir nota düzeltme eklemek için — temsilciye anlık bildirim gider. */
export function NurseNoteCorrectionButton({ noteId }: { noteId: number }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  const submit = () => {
    if (!text.trim()) { toast.error("Düzeltme metni boş olamaz."); return; }
    start(async () => {
      const res = await addNurseNoteCorrection(noteId, text);
      if (res?.error) toast.error(res.error);
      else {
        toast.success("Düzeltme gönderildi, temsilciye bildirim gitti.");
        setOpen(false);
        setText("");
        router.refresh();
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs">
          <PenLine className="h-3 w-3" /> Düzeltme Ekle
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Düzeltme Ekle</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-slate-500">
          Bu not temsilci tarafından zaten planlandığı için doğrudan düzenlenemiyor. Eklediğiniz
          düzeltme orijinal notun altında görünecek ve temsilciye anında bildirim gidecek.
        </p>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Örn. Not eksik yazılmış, doğrusu: ..."
          rows={3}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Vazgeç</Button>
          <Button type="button" variant="teal" onClick={submit} disabled={pending}>Gönder</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
