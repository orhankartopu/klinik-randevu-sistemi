import { requireAdmin } from "@/lib/auth";
import { getCurrentExamFees, getExamFeeHistory, getPriceScript } from "@/lib/data/pricing";
import { PageHeader } from "@/components/page-header";
import { PricingAdminClient } from "@/components/yonetim/pricing-admin-client";

export const dynamic = "force-dynamic";

export default async function FiyatlandirmaPage() {
  await requireAdmin();
  const [fees, history, script] = await Promise.all([getCurrentExamFees(), getExamFeeHistory(), getPriceScript()]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Fiyatlandırma" subtitle="Muayene ücreti ve temsilci scripti — herkes aynı fiyatı söylesin" />
      <PricingAdminClient fees={fees} history={history} script={script} />
    </div>
  );
}
