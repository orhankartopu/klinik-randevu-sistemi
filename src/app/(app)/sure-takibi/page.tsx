import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { serviceTimeTypesFor } from "@/lib/constants";
import { getTodayServiceList, getDurationStats } from "@/lib/data/service-time";
import { PageHeader } from "@/components/page-header";
import { ServiceTimeClient } from "@/components/sure-takibi/service-time-client";

export const dynamic = "force-dynamic";

export default async function SureTakibiPage() {
  const session = await requireSession();
  const types = serviceTimeTypesFor(session.id, session.role);
  if (types.length === 0) notFound();
  const [rows, stats] = await Promise.all([getTodayServiceList(types), getDurationStats(types)]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Süre Takibi" subtitle="Muayene/operasyon süreleri — Başladı/Bitti işaretle ya da dakikayı elle gir" />
      <ServiceTimeClient rows={rows} stats={stats} />
    </div>
  );
}
