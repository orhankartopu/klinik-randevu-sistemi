import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { LabTabs } from "@/components/yonetim/lab-tabs";
import { PageHeader } from "@/components/page-header";
import { getBusinessIntel } from "@/lib/data/business-intel";
import { getAdSpendSummary } from "@/lib/data/ad-spend";
import { getAdIntelData } from "@/lib/data/ad-intel";
import { CeoBriefClient } from "@/components/yonetim/ceo-brief-client";
import { AdIntelClient } from "@/components/yonetim/ad-intel-client";

const BASE = "/yonetim/yonetim-zekasi";
const TABS = [
  { key: "ceo", label: "CEO Brifingi" },
  { key: "reklam", label: "Reklam Zekâsı" },
];

type SP = Record<string, string | string[] | undefined>;

export default async function YonetimZekasiPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") notFound();

  const sp = await searchParams;
  const raw = typeof sp.tab === "string" ? sp.tab : "ceo";
  const tab = TABS.some((t) => t.key === raw) ? raw : "ceo";

  let content: React.ReactNode;
  if (tab === "reklam") {
    content = (
      <div>
        <PageHeader title="Reklam Zekâsı" subtitle="Kampanya performansı + 20 yıllık reklamcı gibi düşünen AI · Deneysel (Lab)" />
        <AdIntelClient data={await getAdIntelData()} />
      </div>
    );
  } else {
    const [data, adSpend] = await Promise.all([getBusinessIntel(), getAdSpendSummary(90)]);
    content = (
      <div>
        <PageHeader title="İş Zekâsı — CEO Brifingi" subtitle="Satış hunisi + segment/kanal ekonomisi + turnaround danışmanı AI · Deneysel (Lab)" />
        <CeoBriefClient data={data} adSpend={adSpend} />
      </div>
    );
  }

  return (
    <div>
      <LabTabs base={BASE} active={tab} tabs={TABS} />
      {content}
    </div>
  );
}
