import { AlertTriangle } from "lucide-react";
import { formatDate, cn } from "@/lib/utils";
import type { DayCapRow } from "@/lib/data/day-caps";

const TYPE_LABEL: Record<string, string> = { randevu: "Randevu", kontrol: "Kontrol", seans: "Seans", operasyon: "Operasyon" };

/** Görüntülenen tarih/aralıkta aktif "İstisna Günü" (randevu tipi bazlı günlük sınır) varsa
 *  Randevular ekranında sürekli görünen uyarı — sınır dolduğunda kırmızıya döner. */
export function DayCapAlert({ caps }: { caps: DayCapRow[] }) {
  if (caps.length === 0) return null;
  return (
    <div className="mb-4 space-y-2">
      {caps.map((c) => {
        const full = c.booked >= c.maxCount;
        return (
          <div
            key={c.id}
            className={cn(
              "flex items-start gap-3 rounded-xl px-4 py-3 ring-1",
              full ? "bg-rose-50 ring-rose-200" : "bg-amber-50 ring-amber-200",
            )}
          >
            <AlertTriangle className={cn("mt-0.5 h-5 w-5 shrink-0", full ? "text-rose-500" : "text-amber-500")} />
            <p className={cn("text-sm leading-relaxed", full ? "text-rose-800" : "text-amber-800")}>
              <b>İstisna Günü — {formatDate(c.date)}:</b> {TYPE_LABEL[c.type] ?? c.type} için günlük sınır{" "}
              <b>{c.maxCount}</b>{c.doctorName ? ` (${c.doctorName})` : " (tüm doktorlar)"} · şu an{" "}
              <b>{c.booked}/{c.maxCount}</b> dolu
              {full && <span className="font-bold"> — SINIR DOLDU, bu tip için yeni randevu eklenemez</span>}
              {c.note && <span className="text-slate-500"> · {c.note}</span>}
            </p>
          </div>
        );
      })}
    </div>
  );
}
