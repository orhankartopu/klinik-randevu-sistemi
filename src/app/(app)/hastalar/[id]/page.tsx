import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, IdCard } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getPatientDetail, getPatientLogs, getPatientCallCount } from "@/lib/data/patients";
import { getPatientNurseNotes } from "@/lib/data/nurse-queue";
import { getPatientWaitlist } from "@/lib/data/waitlist";
import { getPatientSuggestions } from "@/lib/data/call-action-review";
import { getAiCallActionMode } from "@/lib/ai/call-action/mode";
import { isOnDutyNow } from "@/lib/data/shift";
import { getDoctors, getActiveTreatments, getInsurances, getActiveCombos, getRepresentatives } from "@/lib/data/lookups";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DetailPanels } from "@/components/hastalar/detail-panels";
import { WaitlistPanel } from "@/components/hastalar/waitlist-panel";
import { PatientAiSuggestions } from "@/components/hastalar/ai-suggestion-card";
import { PatientEditDialog } from "@/components/hastalar/patient-edit-dialog";
import { PatientNamePhoneEditDialog } from "@/components/hastalar/patient-name-phone-edit-dialog";
import { CallLogs } from "@/components/hastalar/call-logs";
import { CopyCell } from "@/components/hastalar/copy-cell";
import { ActivityLog } from "@/components/hastalar/activity-log";
import { NurseNotesLog } from "@/components/hastalar/nurse-notes-log";
import { GorusmeGuard } from "@/components/hastalar/gorusme-guard";
import { AttentionNote } from "@/components/hastalar/attention-note";
import { PriceInfoCard } from "@/components/hastalar/price-info-card";
import { PatientBehaviorSummary } from "@/components/hastalar/patient-behavior-summary";
import { formatDateTime } from "@/lib/utils";
import {
  PATIENT_TYPE_LABELS,
  CALL_TYPE_LABELS,
  ATTENDANCE_ROLES,
  canWrite,
  canDelete,
  canSecondDiagnosis,
  canPickRepresentative,
  allowedStatusesFor,
  isAdmin,
  hasLimitedWriteAccess,
} from "@/lib/constants";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-4 border-b border-slate-100 px-5 py-3 last:border-0">
      <dt className="w-32 shrink-0 text-sm font-medium text-slate-400">{label}</dt>
      <dd className="text-sm text-slate-700">{value || <span className="italic text-slate-300">Giriş yok</span>}</dd>
    </div>
  );
}

export default async function PatientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSession();
  const { id } = await params;
  const sp = await searchParams;
  const yeni = (Array.isArray(sp.yeni) ? sp.yeni[0] : sp.yeni) === "1";
  const patientId = Number(id);
  if (Number.isNaN(patientId)) notFound();

  const [detail, doctors, treatments, insurances, combos, allReps, waitlistEntries, nurseNotes, callCount] = await Promise.all([
    getPatientDetail(session, patientId),
    getDoctors(),
    getActiveTreatments(),
    getInsurances(),
    getActiveCombos(),
    getRepresentatives(),
    getPatientWaitlist(patientId),
    getPatientNurseNotes(patientId),
    getPatientCallCount(patientId),
  ]);
  // Temsilci seçici için: yalnızca temsilci rolündeki aktif kullanıcılar
  const representatives = allReps
    .filter((r) => r.role === "temsilci")
    .map((r) => ({ id: r.id, name: r.name }));

  if (!detail) notFound();
  const { patient } = detail;
  const hasInterview = detail.interviews.length > 0;
  // Kısıtlı yazma istisnası: salt-okunur rolde olup randevu ekleme + isim/telefon
  // düzenleme yetkisi verilmiş kullanıcılar (örn. Sorumlu hemşire/hemşire).
  const limitedWrite = hasLimitedWriteAccess(session.id);
  const canSeeLog = session.role === "admin" || session.role === "superadmin" || limitedWrite;
  const logs = canSeeLog ? await getPatientLogs(patientId) : [];
  const writable = canWrite(session.role);
  // O an nöbetçi mi? (Nöbetçi temsilci başkasının randevusunu notla iptal edebilir.)
  const isOnDuty = await isOnDutyNow(session);

  // AI Faz 1 — yalnız süperadmin + mode review_only/active (server-side; istemciye güvenilmez)
  const aiMode = await getAiCallActionMode();
  const aiSuggestions =
    session.role === "superadmin" && (aiMode === "review_only" || aiMode === "active")
      ? await getPatientSuggestions(patientId)
      : [];

  // Kontrol randevusunda otomatik tanı için: hastanın en son operasyonu
  // (appointments tarihe göre azalan sıralı, ilk operasyon = en yeni)
  const latestOp = detail.appointments.find((a) => a.type === "operasyon");
  const operationDiagnosis = latestOp
    ? {
        treatmentId: latestOp.treatmentId,
        treatmentId2: latestOp.treatmentId2,
        treatmentName: latestOp.treatmentName,
        treatmentName2: latestOp.treatmentName2,
      }
    : null;

  return (
    <div>
      <div className="mb-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/hastalar">
            <ArrowLeft className="h-4 w-4" />
            Hastalar
          </Link>
        </Button>
      </div>

      <GorusmeGuard active={yeni && !hasInterview} />

      <AttentionNote patientId={patient.id} note={patient.attentionNote} canWrite={writable} />

      {writable && <PriceInfoCard patientType={patient.patientType} />}

      <PatientBehaviorSummary appointments={detail.appointments} callCount={callCount} />


      <div className="grid gap-5 lg:grid-cols-[35fr_65fr]">
        {/* Hasta Bilgisi */}
        <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          <div className="flex items-center gap-3 rounded-t-2xl bg-gradient-to-r from-rose-500 to-rose-400 px-5 py-4 text-white">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/15">
              <IdCard className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <h2 className="font-semibold">{patient.fullName}</h2>
              <p className="text-xs text-white/80">Hasta Bilgisi</p>
            </div>
            {writable && (
              <PatientEditDialog
                patientId={patient.id}
                patient={{
                  fullName: patient.fullName,
                  patientType: patient.patientType,
                  callType: patient.callType,
                  tcNo: patient.tcNo,
                  phone: patient.phone,
                  phone2: patient.phone2,
                  email: patient.email,
                  city: patient.city,
                  country: patient.country,
                  insuranceId: patient.insuranceId,
                  note: patient.note,
                }}
                insurances={insurances.map((i) => ({ id: i.id, name: i.name }))}
              />
            )}
            {!writable && limitedWrite && (
              <PatientNamePhoneEditDialog
                patientId={patient.id}
                fullName={patient.fullName}
                phone={patient.phone}
              />
            )}
          </div>
          <dl>
            <Row label="Ad Soyad" value={patient.fullName} />
            <Row
              label="Hasta Tipi"
              value={
                <Badge variant={patient.patientType === "yabanci" ? "amber" : "slate"}>
                  {PATIENT_TYPE_LABELS[patient.patientType]}
                </Badge>
              }
            />
            <Row label="Kayıt Tarihi" value={formatDateTime(patient.createdAt)} />
            <Row label="M. Temsilci" value={patient.repName} />
            <Row label="Kayıt Kaynağı" value={CALL_TYPE_LABELS[patient.callType]} />
            <Row label={patient.patientType === "yabanci" ? "Pasaport No" : "TC No"} value={patient.tcNo} />
            <Row label="Cep Telefonu" value={patient.phone ? <CopyCell value={patient.phone} /> : null} />
            <Row label="WhatsApp" value={patient.phone ? <CopyCell value={patient.phone} wa /> : null} />
            <Row label="Telefon" value={patient.phone2 ? <CopyCell value={patient.phone2} /> : null} />
            <Row label="E-Posta" value={patient.email} />
            <Row label="Şehir" value={patient.city} />
            <Row label="Ülke" value={patient.country} />
            <Row label="Sigorta" value={patient.insuranceName} />
            <Row label="Merkez" value={patient.centerName} />
            <Row label="Hasta Notu" value={patient.note} />
          </dl>
        </div>

        {/* Görüşmeler / Randevular / Hatırlatmalar / Tekrar Ara */}
        <DetailPanels
          patientId={patient.id}
          patientInsuranceId={patient.insuranceId}
          centerName={patient.centerName}
          appointments={detail.appointments}
          interviews={detail.interviews}
          reminders={detail.reminders}
          recalls={detail.recalls}
          doctors={doctors.map((d) => ({ id: d.id, name: d.name }))}
          treatments={treatments.map((t) => ({
            id: t.id,
            name: t.name,
            bufferMinutes: t.bufferMinutes,
            ruleNote: t.ruleNote,
          }))}
          insurances={insurances.map((i) => ({ id: i.id, name: i.name }))}
          combos={combos}
          canMarkStatus={ATTENDANCE_ROLES.includes(session.role)}
          canWrite={writable}
          canAddAppointment={writable || limitedWrite}
          canDelete={canDelete(session.role)}
          canDeleteAppt={isAdmin(session.role)}
          canSecondDiagnosis={canSecondDiagnosis(session.role)}
          allowedStatuses={allowedStatusesFor(session.role)}
          operationDiagnosis={operationDiagnosis}
          currentUserId={session.id}
          isOnDuty={isOnDuty}
          showCapacityHints={session.role === "superadmin"}
          representatives={representatives}
          canPickRep={canPickRepresentative(session.role)}
        />
      </div>

      {/* Bekleme Listesi — iptal doldurma */}
      <div className="mt-5">
        <WaitlistPanel
          patientId={patient.id}
          entries={waitlistEntries.map((w) => ({
            id: w.id,
            treatmentName: w.treatmentName,
            doctorName: w.doctorName,
            preferredType: w.preferredType,
            earliestDate: w.earliestDate,
            latestDate: w.latestDate,
            priority: w.priority,
            status: w.status,
            note: w.note,
          }))}
          doctors={doctors.map((d) => ({ id: d.id, name: d.name }))}
          treatments={treatments.map((t) => ({ id: t.id, name: t.name }))}
          canWrite={writable}
        />
      </div>

      {/* AI Faz 1 — çağrı önerileri (yalnız süperadmin) */}
      {aiSuggestions.length > 0 && (
        <PatientAiSuggestions
          suggestions={aiSuggestions}
          treatments={treatments.map((t) => ({ id: t.id, name: t.name }))}
          canMutate={aiMode === "active"}
        />
      )}

      {/* Çağrı kayıtları — Astera */}
      <div className="mt-8">
        <CallLogs logs={detail.callLogs} />
      </div>

      {/* Hemşire takibi — hangi hemşire ne zaman baktı, ne not düştü */}
      <div className="mt-8">
        <NurseNotesLog notes={nurseNotes} />
      </div>

      {/* İşlem kayıtları — yönetici + kısıtlı yazma istisnası olan kullanıcılar */}
      {canSeeLog && (
        <div className="mt-8">
          <ActivityLog logs={logs} />
        </div>
      )}
    </div>
  );
}
