import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { LabTabs } from "@/components/yonetim/lab-tabs";
import { PageHeader } from "@/components/page-header";
import { getDoctorProfiles } from "@/lib/data/doctor-profile";
import { getNoShowRisk } from "@/lib/data/no-show-risk";
import { getPatientSegments } from "@/lib/data/patient-segments";
import { getCapacityView } from "@/lib/data/capacity";
import { getForecastData } from "@/lib/data/forecast";
import { getDoctorConversion } from "@/lib/data/doctor-conversion";
import { DoctorConversionView } from "@/components/yonetim/doctor-conversion-view";
import { DoctorProfileClient } from "@/components/yonetim/doctor-profile-client";
import { NoShowRiskClient } from "@/components/yonetim/no-show-risk-client";
import { PatientSegmentsClient } from "@/components/yonetim/patient-segments-client";
import { CapacityClient } from "@/components/yonetim/capacity-client";
import { ForecastClient } from "@/components/yonetim/forecast-client";

const BASE = "/yonetim/klinik-zekasi";
const TABS = [
  { key: "doktor", label: "Doktor Profili" },
  { key: "yatis", label: "Yatış Oranı" },
  { key: "noshow", label: "No-show Risk" },
  { key: "segment", label: "Segmentasyon" },
  { key: "kapasite", label: "Kapasite" },
  { key: "tahmin", label: "Tahmin" },
];

type SP = Record<string, string | string[] | undefined>;

export default async function KlinikZekasiPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") notFound();

  const sp = await searchParams;
  const raw = typeof sp.tab === "string" ? sp.tab : "doktor";
  const tab = TABS.some((t) => t.key === raw) ? raw : "doktor";

  let content: React.ReactNode;
  if (tab === "yatis") content = <DoctorConversionView data={await getDoctorConversion()} />;
  else if (tab === "noshow") content = <NoShowRiskClient data={await getNoShowRisk()} />;
  else if (tab === "segment") content = <PatientSegmentsClient data={await getPatientSegments()} />;
  else if (tab === "kapasite")
    content = (
      <div>
        <PageHeader title="Kapasite Optimizasyonu" subtitle="Son 60 günün saat/gün/doktor yükü + AI kaydırma önerileri" />
        <CapacityClient data={await getCapacityView()} />
      </div>
    );
  else if (tab === "tahmin") content = <ForecastClient data={await getForecastData()} />;
  else content = <DoctorProfileClient data={await getDoctorProfiles()} />;

  return (
    <div>
      <LabTabs base={BASE} active={tab} tabs={TABS} />
      {content}
    </div>
  );
}
