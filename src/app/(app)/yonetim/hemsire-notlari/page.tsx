import { AlertTriangle, Clock } from "lucide-react";
import { requireWriter } from "@/lib/auth";
import { getPendingRepQueue, getPendingCorrections } from "@/lib/data/nurse-queue";
import { PageHeader } from "@/components/page-header";
import { HemsireNotlariClient } from "@/components/randevular/hemsire-notlari-client";
import { PendingCorrectionsPanel } from "@/components/randevular/pending-corrections-panel";
import { cn } from "@/lib/utils";

function trHourNow(): number {
  const s = new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul", hour: "2-digit", hour12: false });
  return Number(s.split(":")[0] ?? s);
}

export default async function HemsireNotlariPage() {
  await requireWriter();
  const [rows, corrections] = await Promise.all([getPendingRepQueue(), getPendingCorrections()]);
  const hour = trHourNow();
  const overdue = hour >= 20;
  const warning = hour >= 19 && hour < 20;

  return (
    <div>
      <PageHeader
        title="Hemşire Notları"
        subtitle="Hemşirelerin girdiği 'bir sonraki işlem' notları — hastayı arayıp gerçek randevuyu oluşturduktan sonra 'Planlandı' işaretleyin."
      />

      <PendingCorrectionsPanel
        rows={corrections.map((c) => ({ ...c, correctionAt: c.correctionAt.toString() }))}
      />

      {rows.length > 0 && (overdue || warning) && (
        <div
          className={cn(
            "mb-4 flex items-center gap-3 rounded-xl px-4 py-3 ring-1",
            overdue ? "bg-rose-50 ring-rose-200" : "bg-amber-50 ring-amber-200",
          )}
        >
          {overdue ? <AlertTriangle className="h-5 w-5 shrink-0 text-rose-500" /> : <Clock className="h-5 w-5 shrink-0 text-amber-500" />}
          <p className={cn("text-sm", overdue ? "text-rose-800" : "text-amber-800")}>
            {overdue ? (
              <>
                <b>Süre doldu:</b> {rows.length} hemşire notu saat 20:00'ye kadar planlanmalıydı, hâlâ bekliyor. Lütfen en kısa sürede tamamlayın.
              </>
            ) : (
              <>
                <b>{rows.length}</b> hemşire notu bekliyor — saat <b>20:00</b>'ye kadar planlanması gerekiyor.
              </>
            )}
          </p>
        </div>
      )}

      <HemsireNotlariClient
        rows={rows.map((r) => ({ ...r, createdAt: r.createdAt.toString() }))}
      />
    </div>
  );
}
