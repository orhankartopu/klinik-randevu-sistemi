"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Timer } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/**
 * Asistan her giriş yaptığında (?hosgeldin=1) "süre sayacını kullan" hatırlatması.
 * Hoşgeldin sahnesi (~3.2sn) bittikten sonra görünür; "Tamam" ile kapanır.
 * `show` yalnız Asistan için true (layout'ta kullanıcı id'siyle kapıda süzülür).
 */
export function SureSayaciReminder({ show }: { show: boolean }) {
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!show) return;
    if (searchParams.get("hosgeldin") !== "1") return;
    const t = setTimeout(() => setOpen(true), 3400); // karşılama sahnesinden sonra
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!show) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Timer className="h-5 w-5" />
            </span>
            Süre Sayacını Kullan
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm leading-relaxed text-slate-600">
          Muayene ve operasyonlarda <b>süre sayacını</b> kullanmayı unutma. Hasta içeri girince
          <b> &quot;Başladı&quot;</b>, çıkınca <b>&quot;Bitti&quot;</b> de — süreler buradan ölçülüyor.
        </p>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Tamam
          </Button>
          <Button asChild variant="teal">
            <Link href="/sure-takibi" onClick={() => setOpen(false)}>
              Süre Takibine Git
            </Link>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
