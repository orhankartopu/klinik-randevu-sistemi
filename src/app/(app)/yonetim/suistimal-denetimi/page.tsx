import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { canViewAbuseAudit } from "@/lib/constants";
import { getLatestAbuseSnapshot } from "@/lib/data/abuse-audit";
import { PageHeader } from "@/components/page-header";
import { AbuseAuditClient } from "@/components/yonetim/abuse-audit-client";

export const dynamic = "force-dynamic";

export default async function SuistimalDenetimiPage() {
  const session = await requireSession();
  if (!canViewAbuseAudit(session.role, session.id)) notFound();

  const snapshot = await getLatestAbuseSnapshot();

  return (
    <div>
      <PageHeader
        title="Suistimal Denetimi"
        subtitle="AI destekli — temsilcilerin sistemi kandırma/kurnazlık girişimlerini (sahte kayıt, mükerrer, kredi çalma, no-show durum oynatma, telefon atlatma, silme) her gece tarar ve riskli isimleri sıralar."
      />
      <AbuseAuditClient snapshot={snapshot} />
    </div>
  );
}
