import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth";
import { isAdmin, canWrite } from "@/lib/constants";
import { getActiveVideoSessions } from "@/lib/data/video";
import { getDoctorsPlain } from "@/lib/data/users";
import { PageHeader } from "@/components/page-header";
import { DoctorConsole } from "@/components/video/doctor-console";

export const dynamic = "force-dynamic";

export default async function OnlineGorusmePage() {
  const session = await requireSession();
  // Hemşire (salt-okunur) tıbbi görüşme konsolunu görmez.
  if (!(isAdmin(session.role) || session.role === "doktor" || canWrite(session.role))) {
    redirect("/randevular");
  }

  const [sessions, doctors] = await Promise.all([
    getActiveVideoSessions(session),
    getDoctorsPlain(),
  ]);

  return (
    <div>
      <PageHeader
        title="Online Görüşme"
        subtitle="Doktor ve hasta arasında canlı görüntülü görüşme. Hasta, gönderilen bağlantıyla hesapsız katılır."
      />
      <DoctorConsole initialSessions={sessions} canCreate={canWrite(session.role)} doctors={doctors} />
    </div>
  );
}
