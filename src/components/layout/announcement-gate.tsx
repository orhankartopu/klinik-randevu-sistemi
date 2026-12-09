"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { acknowledgeAnnouncement, pendingAnnouncement } from "@/lib/actions/announcements";

/**
 * Kırmızı (alert) duyuru kapısı. Aktif duyuru varsa ve kullanıcı onaylamadıysa,
 * kapatılamayan bir modal gösterilir. "Okudum, anladım"a basınca ack kaydı düşer.
 */
export function AnnouncementGate({ announcement }: { announcement: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [current, setCurrent] = useState<string | null>(announcement);

  // Açık/boşta sekmeler için anlık gösterim: sunucuda yoksa ~10sn'de bir yokla.
  useEffect(() => {
    setCurrent(announcement);
    if (announcement) return;
    let active = true;
    const tick = async () => {
      try {
        const key = await pendingAnnouncement();
        if (active && key) setCurrent(key);
      } catch {
        /* sessiz geç */
      }
    };
    const id = setInterval(tick, 10000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [announcement]);

  if (!current) return null;

  const confirm = () => {
    start(async () => {
      const res = await acknowledgeAnnouncement(current);
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("Teşekkürler. İyi çalışmalar.");
      setCurrent(null);
      router.refresh();
    });
  };

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        className="max-w-md border-2 border-rose-300 p-0 overflow-hidden"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        hideClose
      >
        <div className="bg-rose-600 px-5 py-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5 text-white">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <div>
                <div className="text-base font-semibold">Önemli duyuru · Important notice</div>
                <div className="text-[13px] font-normal text-rose-100">
                  Op. Dr. Yasir Gözü — randevu kuralı
                </div>
              </div>
            </DialogTitle>
          </DialogHeader>
        </div>

        <div className="space-y-3.5 px-5 py-4">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[11px] font-bold text-rose-700">
              TR
            </span>
            <p className="text-sm leading-relaxed text-slate-700">
              Op. Dr. Yasir Gözü için <b>kontrol</b> ve <b>seans</b> randevuları artık yalnızca
              saatlerin <b>yarımında (XX:30)</b> verilebilir. Her yarım saat dilimine{" "}
              <b>en fazla 3 hasta</b>.
              <br />
              <span className="text-slate-500">Örnek: 09:30’da 3, 10:30’da 3, 11:30’da 3 …</span>
            </p>
          </div>

          <div className="h-px bg-slate-100" />

          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-100 text-[11px] font-bold text-rose-700">
              EN
            </span>
            <p className="text-sm leading-relaxed text-slate-700">
              For Op. Dr. Yasir Gözü, <b>follow-up (kontrol)</b> and <b>session (seans)</b>{" "}
              appointments can now only be booked at <b>half past the hour (XX:30)</b>, with a{" "}
              <b>maximum of 3 patients</b> per slot.
              <br />
              <span className="text-slate-500">E.g. 3 at 09:30, 3 at 10:30, 3 at 11:30 …</span>
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] text-rose-700 ring-1 ring-rose-100">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Devam etmek için onaylamanız gerekir · You must confirm to continue
          </div>

          <Button
            onClick={confirm}
            disabled={pending}
            className="w-full bg-rose-600 text-white hover:bg-rose-700"
          >
            {pending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}
            Okudum, anladım · I have read and understood
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
