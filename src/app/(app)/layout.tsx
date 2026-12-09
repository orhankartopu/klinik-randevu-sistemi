import { cookies } from "next/headers";
import { requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { reminders } from "@/lib/db/schema";
import { and, eq, gte, asc } from "drizzle-orm";
import { Sidebar } from "@/components/layout/sidebar";
import { BottomNav } from "@/components/layout/bottom-nav";
import { Topbar } from "@/components/layout/topbar";
import { MessagesLiveProvider } from "@/components/layout/messages-live";
import { CorrectionsLiveProvider } from "@/components/layout/corrections-live";
import { ThemeSetter } from "@/components/layout/theme-setter";
import { ShiftOverrideGate } from "@/components/layout/shift-override-gate";
import { AnnouncementGate } from "@/components/layout/announcement-gate";
import { ImpersonationBanner } from "@/components/layout/impersonation-banner";
import { shiftNeedsReason } from "@/lib/data/shift";
import { announcementToShow } from "@/lib/data/announcements";
import { canAccessTrainingGym, isTrTemsilci } from "@/lib/data/training";
import { allowedBotLangs } from "@/lib/data/bot-access";
import { serviceTimeTypesFor, canWrite, isAdmin, ROOM_MANAGER_USER_IDS, DUP_REPORT_USER_IDS, SECOND_CALL_REP_IDS } from "@/lib/constants";
import { getPendingRepQueueCount } from "@/lib/data/nurse-queue";
import { WelcomeToast } from "@/components/layout/welcome-toast";
import { SureSayaciReminder } from "@/components/layout/sure-sayaci-reminder";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();

  const today = new Date().toLocaleDateString("en-CA");
  // Merkez filtresi kapalı — tüm hatırlatmalar (tek-merkez operasyon).
  const rows = await db.query.reminders.findMany({
    where: and(eq(reminders.isDone, false), gte(reminders.remindAt, today)),
    orderBy: [asc(reminders.remindAt)],
    limit: 8,
    with: { patient: { columns: { fullName: true } } },
  });

  const reminderItems = rows.map((r) => ({
    id: r.id,
    note: r.note,
    remindAt: r.remindAt,
    patientName: r.patient?.fullName ?? null,
  }));

  // Tema tercihi: kullanıcı cookie'siyle (ac_theme) belirlenir; yoksa
  // superadmin varsayılan koyu, diğerleri açık. Topbar'daki rocker switch
  // bu cookie'yi yazar → herkes kendi tercihini seçer.
  const themeCookie = (await cookies()).get("ac_theme")?.value;
  const dark =
    themeCookie === "dark"
      ? true
      : themeCookie === "light"
        ? false
        : session.role === "superadmin";
  // Vardiya dışında ve bu oturumda neden girmemişse → zorunlu modal.
  // Impersonation sırasında sorma (süper admin sadece izliyor).
  const needsShift = session.impersonatedBy ? false : await shiftNeedsReason(session);
  const announcement = await announcementToShow(session);
  // Erken erişim: Antrenman Salonu superadminOnly nav öğesi ama Temsilci J + TR temsilcileri de görsün.
  const trainingAccess = await canAccessTrainingGym(session);
  // Antrenman Kayıtları: TR temsilcileri Yöneticinin örnek kayıtlarını görebilir (yalnız TR — Temsilci J/Temsilci G dahil değil).
  const trRep = session.role === "temsilci" && (await isTrTemsilci(session));
  const hemsirePending = canWrite(session.role) ? await getPendingRepQueueCount() : 0;
  // Bot panelleri (Bot Kayıtları / İçerik Onayı): admin/superadmin rolle görür;
  // diğer roller yalnızca en az bir dil atanmışsa (users.bot_langs).
  const botPanelLangs = await allowedBotLangs(session);
  const extraAllowedHrefs = [
    ...(trainingAccess ? ["/yonetim/antrenman"] : []),
    ...(trRep ? ["/yonetim/antrenman-kayitlari"] : []),
    ...(serviceTimeTypesFor(session.id, session.role).length > 0 ? ["/sure-takibi"] : []),
    ...(ROOM_MANAGER_USER_IDS.has(session.id) ? ["/yonetim/gozlem-odasi"] : []),
    ...(DUP_REPORT_USER_IDS.has(session.id) ? ["/yonetim/mukerrer-takip", "/yonetim/suistimal-denetimi"] : []),
    ...(SECOND_CALL_REP_IDS.has(session.id) || isAdmin(session.role) ? ["/ikinci-arama"] : []),
    ...(botPanelLangs !== null && botPanelLangs.length > 0 ? ["/bot-kayitlari", "/icerik-onay"] : []),
  ];
  return (
    <MessagesLiveProvider enabled={canWrite(session.role)} userId={session.id}>
    <CorrectionsLiveProvider enabled={canWrite(session.role)} userId={session.id}>
      <ThemeSetter dark={dark} />
      <WelcomeToast name={session.name} />
      <span id="ac-temsilci" data-name={session.name} hidden />
      <SureSayaciReminder show={session.id === 26} />{/* 26 = Asistan (vezne) */}
      <ImpersonationBanner currentName={session.name} by={session.impersonatedBy} />
      <ShiftOverrideGate needs={needsShift} />
      <AnnouncementGate announcement={announcement} />
      <div className="min-h-screen">
        <Sidebar role={session.role} extraAllowedHrefs={extraAllowedHrefs} hemsirePending={hemsirePending} />
        <div className="lg:pl-64">
          <Topbar
            user={{ name: session.name, role: session.role, id: session.id }}
            reminders={reminderItems}
            extraAllowedHrefs={extraAllowedHrefs}
            dark={dark}
          />
          <main className="overflow-x-clip px-4 py-6 pb-24 lg:px-8 lg:pb-8">{children}</main>
        </div>
        <BottomNav role={session.role} extraAllowedHrefs={extraAllowedHrefs} />
      </div>
    </CorrectionsLiveProvider>
    </MessagesLiveProvider>
  );
}
