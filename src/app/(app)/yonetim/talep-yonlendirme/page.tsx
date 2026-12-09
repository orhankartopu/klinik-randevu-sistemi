import { requireAdmin } from "@/lib/auth";
import { getRepresentatives } from "@/lib/data/lookups";
import { getSegmentRoutes } from "@/lib/data/messages";
import { PageHeader } from "@/components/page-header";
import { SegmentRoutes } from "@/components/yonetim/segment-routes";

export default async function TalepYonlendirmePage() {
  await requireAdmin();
  const [reps, routeRows] = await Promise.all([getRepresentatives(), getSegmentRoutes()]);

  return (
    <div>
      <PageHeader
        title="Talep Yönlendirme"
        subtitle="Web/form taleplerini dile göre temsilcilere yönlendirin (bir dile birden çok temsilci atanabilir)"
      />
      <SegmentRoutes reps={reps.map((r) => ({ id: r.id, name: r.name }))} routeRows={routeRows} />
    </div>
  );
}
