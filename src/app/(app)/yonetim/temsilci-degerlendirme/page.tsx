import { requireAdmin } from "@/lib/auth";
import { getRepsForEval } from "@/lib/data/rep-eval";
import { PageHeader } from "@/components/page-header";
import { RepEvalClient } from "@/components/yonetim/rep-eval-client";

export default async function TemsilciDegerlendirmePage() {
  await requireAdmin(); // yönetici + süper admin

  const rows = await getRepsForEval();

  return (
    <div>
      <PageHeader
        title="Temsilci Değerlendirme"
        subtitle="Son 2 ayın AI çağrı analizinden temsilci karneleri · Bir temsilciye tıklayıp detaylı karnesini açın · Deneysel (Lab)"
      />
      <RepEvalClient rows={rows} />
    </div>
  );
}
