import { requireAdmin } from "@/lib/auth";
import { getDayCaps, getHourWindows } from "@/lib/data/day-caps";
import { getDoctors } from "@/lib/data/lookups";
import { PageHeader } from "@/components/page-header";
import { DayCaps } from "@/components/yonetim/day-caps";
import { DoctorHours } from "@/components/yonetim/doctor-hours";

export default async function IstisnaGunleriPage() {
  await requireAdmin();
  const [caps, windows, doctors] = await Promise.all([
    getDayCaps(),
    getHourWindows(),
    getDoctors(),
  ]);
  const doctorList = doctors.map((d) => ({ id: d.id, name: d.name }));

  return (
    <div>
      <PageHeader
        title="İstisna Günleri"
        subtitle='Belirli bir gün için kısıtlama: randevu tipi bazlı üst sınır (ör. "sadece 10 seans") ve doktor çalışma saati (ör. "14:00–18:00 çalışır"). Sınır/saat dışında temsilciler o tarihte randevu ekleyemez.'
      />
      <DayCaps caps={caps} doctors={doctorList} />
      <DoctorHours windows={windows} doctors={doctorList} />
    </div>
  );
}
