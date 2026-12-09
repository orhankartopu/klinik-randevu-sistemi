import { requireAdmin } from "@/lib/auth";
import { getAiCallActionMode } from "@/lib/ai/call-action/mode";
import { getAiCallActionReadiness } from "@/lib/ai/call-action/readiness";
import { listShadowSuggestions, getReviewFacets } from "@/lib/data/call-action-review";
import { PageHeader } from "@/components/page-header";
import { CallActionReviewClient } from "@/components/yonetim/call-action-review-client";
import { AiHealthCard } from "@/components/yonetim/ai-health-card";
import { CallActionModeToggle } from "@/components/yonetim/call-action-mode-toggle";

type SP = Record<string, string | string[] | undefined>;
const s = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

export default async function AiCallActionReviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin(); // yalnız süperadmin (server-side; istemci rolüne güvenilmez)
  const mode = await getAiCallActionMode();
  // Health kartı mode'dan BAĞIMSIZ görünür (off dahil) — bkz. görev bölüm 6.
  // Kart yalnız aggregate/teknik durum gösterir; hasta verisi/transcript İÇERMEZ.
  const readiness = await getAiCallActionReadiness();

  if (mode === "off") {
    return (
      <div className="space-y-4">
        <PageHeader title="AI Çağrı-Aksiyon — Shadow İnceleme" subtitle="Deneysel (Lab) · yalnız süperadmin · salt-okunur" />
        <CallActionModeToggle current={mode} />
      <AiHealthCard readiness={readiness} />
        <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm ring-1 ring-slate-200/70">
          Özellik şu an <b>kapalı</b> (mode: off). Shadow üretim açıldığında AI önerileri burada
          <b> yalnızca inceleme</b> için görünür. Bu ekran hiçbir operasyonel kayıt oluşturmaz.
        </div>
      </div>
    );
  }

  const sp = await searchParams;
  const page = Math.max(1, Number(s(sp.page) ?? 1) || 1);
  const filters = {
    from: s(sp.from), to: s(sp.to), status: s(sp.status), objection: s(sp.objection),
    actionType: s(sp.action), band: s(sp.band) as "high" | "mid" | "low" | undefined,
    model: s(sp.model), promptVersion: s(sp.prompt), invalid: s(sp.invalid),
  };
  const [{ rows, total }, facets] = await Promise.all([listShadowSuggestions(filters, page, 25), getReviewFacets()]);
  const totalPages = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI Çağrı-Aksiyon — Shadow İnceleme"
        subtitle={`Deneysel (Lab) · yalnız süperadmin · SALT-OKUNUR · mode: ${mode} · ${total} kayıt`}
      />
      <CallActionModeToggle current={mode} />
      <AiHealthCard readiness={readiness} />
      <CallActionReviewClient
        rows={rows} facets={facets} mode={mode} total={total} page={page} totalPages={totalPages}
        current={{ status: filters.status ?? "", objection: filters.objection ?? "", action: filters.actionType ?? "", band: filters.band ?? "", model: filters.model ?? "", prompt: filters.promptVersion ?? "", from: filters.from ?? "", to: filters.to ?? "" }}
      />
    </div>
  );
}
