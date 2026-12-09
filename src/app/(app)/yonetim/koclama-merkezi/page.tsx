import { requireAdmin } from "@/lib/auth";
import { getQaOverview, getRecentQaCalls, getRepProfiles } from "@/lib/data/call-qa";
import { getRepBookingFunnel } from "@/lib/data/rep-booking-funnel";
import { PageHeader } from "@/components/page-header";
import { KoclamaMerkezi } from "@/components/yonetim/koclama-merkezi";

export const dynamic = "force-dynamic";

export default async function KoclamaMerkeziPage() {
  await requireAdmin();
  const [overview, reps, calls, funnel] = await Promise.all([getQaOverview(), getRepProfiles(), getRecentQaCalls(200), getRepBookingFunnel(365)]);

  return (
    <div>
      <PageHeader
        title="Koçluk Merkezi"
        subtitle="Çağrı kalitesi, ikna çabası ve temsilci gelişimi tek yerde. Genel bakış → temsilciye tıkla → puan, çaba, zayıflık, karakter, hedef ve örnek çağrılar. (Yalnız satış/randevu çağrıları.)"
      />
      <KoclamaMerkezi overview={overview} reps={reps} calls={calls} funnel={funnel} />
    </div>
  );
}
