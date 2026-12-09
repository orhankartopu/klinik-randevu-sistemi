import { requireSession } from "@/lib/auth";
import { getWaitlist } from "@/lib/data/waitlist";
import { getDoctors, getActiveTreatments } from "@/lib/data/lookups";
import { canWrite } from "@/lib/constants";
import { PageHeader } from "@/components/page-header";
import { WaitlistClient } from "@/components/bekleme/waitlist-client";

type SP = Record<string, string | string[] | undefined>;
const s = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

export default async function BeklemePage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const status = s(sp.status) ?? "bekliyor";
  const doctorId = s(sp.doctor) ? Number(s(sp.doctor)) : undefined;
  const treatmentId = s(sp.treatment) ? Number(s(sp.treatment)) : undefined;

  const [rows, doctors, treatments] = await Promise.all([
    getWaitlist(session, { status: status === "hepsi" ? undefined : status, doctorId, treatmentId }),
    getDoctors(),
    getActiveTreatments(),
  ]);

  return (
    <div>
      <PageHeader
        title="Bekleme Listesi"
        subtitle="Daha erken tarih bekleyen hastalar — bir randevu iptal olunca boşalan slotu buradan doldur"
      />
      <WaitlistClient
        rows={rows}
        doctors={doctors.map((d) => ({ id: d.id, name: d.name }))}
        treatments={treatments.map((t) => ({ id: t.id, name: t.name }))}
        current={{ status, doctor: doctorId ? String(doctorId) : "", treatment: treatmentId ? String(treatmentId) : "" }}
        canWrite={canWrite(session.role)}
      />
    </div>
  );
}
