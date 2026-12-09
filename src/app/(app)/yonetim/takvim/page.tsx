import { requireAdmin } from "@/lib/auth";
import { getCalendarBlocks } from "@/lib/data/settings";
import { getDoctors } from "@/lib/data/lookups";
import { PageHeader } from "@/components/page-header";
import { CalendarBlocks } from "@/components/yonetim/calendar-blocks";

export default async function TakvimAyarlariPage() {
  await requireAdmin();
  const [blocks, doctors] = await Promise.all([
    getCalendarBlocks(),
    getDoctors(),
  ]);

  return (
    <div>
      <PageHeader
        title="Takvim Ayarları"
        subtitle="Doktor izinleri ve takvim kapatmaları (tatil, kongre vb.)"
      />
      <CalendarBlocks
        blocks={blocks}
        doctors={doctors.map((d) => ({ id: d.id, name: d.name }))}
      />
    </div>
  );
}
