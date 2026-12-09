import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { LabTabs } from "@/components/yonetim/lab-tabs";
import { PageHeader } from "@/components/page-header";
import { getCallInsights } from "@/lib/data/call-insights";
import { getSalesIntel } from "@/lib/data/sales-intel";
import { getAiCallActionMode } from "@/lib/ai/call-action/mode";
import { getAiCallActionReadiness } from "@/lib/ai/call-action/readiness";
import { listShadowSuggestions, getReviewFacets } from "@/lib/data/call-action-review";
import { CallInsightsClient } from "@/components/yonetim/call-insights-client";
import { SalesIntelClient } from "@/components/yonetim/sales-intel-client";
import { CallActionModeToggle } from "@/components/yonetim/call-action-mode-toggle";
import { AiHealthCard } from "@/components/yonetim/ai-health-card";
import { CallActionReviewClient } from "@/components/yonetim/call-action-review-client";

const BASE = "/yonetim/cagri-zekasi";
const TABS = [
  { key: "icgoru", label: "Çağrı İçgörüleri" },
  { key: "satis", label: "Satış Zekâsı" },
  { key: "aksiyon", label: "Çağrı-Aksiyon" },
];

type SP = Record<string, string | string[] | undefined>;
const s = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

export default async function CagriZekasiPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") notFound();

  const sp = await searchParams;
  const raw = typeof sp.tab === "string" ? sp.tab : "icgoru";
  const tab = TABS.some((t) => t.key === raw) ? raw : "icgoru";

  let content: React.ReactNode;

  if (tab === "satis") {
    content = (
      <div>
        <PageHeader title="Satış Zekâsı" subtitle="Son dönem çağrı özetlerinden kayıp nedenleri, itirazlar ve öneriler · Deneysel (Lab)" />
        <SalesIntelClient data={await getSalesIntel()} />
      </div>
    );
  } else if (tab === "aksiyon") {
    if (session.role !== "superadmin") {
      content = (
        <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm ring-1 ring-slate-200/70">
          <b>Çağrı-Aksiyon otomasyonu</b> yalnızca süper admin tarafından yönetilir. İçgörüler ve Satış Zekâsı sekmelerini görüntüleyebilirsiniz.
        </div>
      );
    } else {
    const mode = await getAiCallActionMode();
    const readiness = await getAiCallActionReadiness();
    if (mode === "off") {
      content = (
        <div className="space-y-4">
          <PageHeader title="AI Çağrı-Aksiyon" subtitle="Deneysel (Lab) · yalnız süperadmin" />
          <CallActionModeToggle current={mode} />
          <AiHealthCard readiness={readiness} />
          <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm ring-1 ring-slate-200/70">
            Özellik şu an <b>kapalı</b> (mode: off). Açıldığında AI önerileri burada görünür.
          </div>
        </div>
      );
    } else {
      const page = Math.max(1, Number(s(sp.page) ?? 1) || 1);
      const filters = {
        from: s(sp.from), to: s(sp.to), status: s(sp.status), objection: s(sp.objection),
        actionType: s(sp.action), band: s(sp.band) as "high" | "mid" | "low" | undefined,
        model: s(sp.model), promptVersion: s(sp.prompt), invalid: s(sp.invalid),
      };
      const [{ rows, total }, facets] = await Promise.all([listShadowSuggestions(filters, page, 25), getReviewFacets()]);
      const totalPages = Math.max(1, Math.ceil(total / 25));
      content = (
        <div className="space-y-4">
          <PageHeader title="AI Çağrı-Aksiyon" subtitle={`Deneysel (Lab) · yalnız süperadmin · mode: ${mode} · ${total} kayıt`} />
          <CallActionModeToggle current={mode} />
          <AiHealthCard readiness={readiness} />
          <CallActionReviewClient
            rows={rows} facets={facets} mode={mode} total={total} page={page} totalPages={totalPages}
            current={{ status: filters.status ?? "", objection: filters.objection ?? "", action: filters.actionType ?? "", band: filters.band ?? "", model: filters.model ?? "", prompt: filters.promptVersion ?? "", from: filters.from ?? "", to: filters.to ?? "" }}
          />
        </div>
      );
    }
    }
  } else {
    content = <CallInsightsClient data={await getCallInsights()} />;
  }

  return (
    <div>
      <LabTabs base={BASE} active={tab} tabs={TABS} />
      {content}
    </div>
  );
}
