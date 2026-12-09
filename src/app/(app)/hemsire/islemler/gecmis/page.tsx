import { requireHemsireOrAdmin } from "@/lib/auth";
import { getNurseQueueHistory } from "@/lib/data/nurse-queue";
import { PageHeader } from "@/components/page-header";
import { HemsireTabs } from "@/components/hemsire/hemsire-tabs";
import { NurseQueueHistory } from "@/components/hemsire/nurse-queue-history";

export default async function HemsireGecmisPage() {
  await requireHemsireOrAdmin();
  const rows = await getNurseQueueHistory();

  return (
    <div>
      <PageHeader
        title="Hemşire İşlemleri"
        subtitle="Dünden geriye — geçmişte gelen operasyon/kontrol/seans hastaları ve girilen notlar."
      >
        <HemsireTabs active="gecmis" />
      </PageHeader>

      <NurseQueueHistory rows={rows} />
    </div>
  );
}
