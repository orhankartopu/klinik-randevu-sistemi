"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  MessageCircle,
  CalendarPlus,
  Bell,
  PhoneCall,
  Trash2,
  Eye,
  Info,
  Ban,
  Pencil,
  Clock,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatDate } from "@/lib/utils";
import {
  APPOINTMENT_TYPE_LABELS,
  APPOINTMENT_TYPE_BADGE,
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STATUS_DOT,
  YASIR_DOCTOR_ID,
  YASIR_MAX_KONTROL_PER_HOUR,
  canUseSecondCall,
} from "@/lib/constants";
import {
  addAppointment,
  addInterview,
  addRecall,
  deleteInterview,
  deleteAppointment,
} from "@/lib/actions/patients";
import {
  addReminderForPatient,
  getSlotInfo,
  getHourlyNoShow,
  updateAppointment,
  updateAppointmentStatus,
  cancelAppointment,
} from "@/lib/actions/appointments";
import { matchCombo, type Combo } from "@/lib/combo-match";
import type { AppointmentType, AppointmentStatus } from "@/lib/db/schema";

type Option = { id: number; name: string };
type TreatmentOption = {
  id: number;
  name: string;
  bufferMinutes: number;
  ruleNote: string | null;
};

type Appt = {
  id: number;
  date: string;
  time: string;
  type: AppointmentType;
  status: AppointmentStatus;
  doctorId: number | null;
  treatmentId: number | null;
  treatmentId2: number | null;
  insuranceId: number | null;
  representativeId: number | null;
  autoCreated: boolean;
  doctorName: string | null;
  treatmentName: string | null;
  treatmentName2: string | null;
  repName: string | null;
  bookedByName: string | null;
  bookedByRole: string | null;
  centerName: string | null;
};

type OperationDiagnosis = {
  treatmentId: number | null;
  treatmentId2: number | null;
  treatmentName: string | null;
  treatmentName2: string | null;
} | null;
type Interview = {
  id: number;
  status: string;
  closeStatus: string | null;
  note: string | null;
  createdAt: Date;
  treatmentName: string | null;
  repName: string | null;
};
type Reminder = {
  id: number;
  remindAt: string;
  note: string;
  isDone: boolean;
  repName: string | null;
};
type Recall = {
  id: number;
  recallAt: string;
  status: string;
  note: string | null;
  repName: string | null;
};

// Randevu saat slotları: 09:00 – 18:00, 10 dk aralık
const TIME_SLOTS: string[] = (() => {
  const s: string[] = [];
  for (let h = 9; h <= 18; h++) {
    for (let m = 0; m < 60; m += 10) {
      if (h === 18 && m > 0) break;
      s.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    }
  }
  return s;
})();

// TR temsilci muayene slotları: 09:00 – 18:00, her saat :00 / :15 / :30.
const MUAYENE_TR_SLOTS: string[] = (() => {
  const s: string[] = [];
  for (let h = 9; h <= 18; h++) {
    for (const m of [0, 15, 30]) {
      if (h === 18 && m > 0) break;
      s.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    }
  }
  return s;
})();

const INTERVIEW_STATUS_LABELS: Record<string, string> = {
  acik: "Açık",
  olumlu: "Olumlu",
  olumsuz: "Olumsuz",
  dusunuyor: "Beklemede",
  kapandi: "Kapalı",
};
const RECALL_STATUS_LABELS: Record<string, string> = {
  bekliyor: "Bekliyor",
  arandi: "Arandı",
  ulasilamadi: "Ulaşılamadı",
  kapandi: "Kapandı",
};

type Palette = "amber" | "sky" | "emerald" | "brand";
const TAB: Record<Palette, string> = {
  amber: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200",
  sky: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200",
  emerald: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200",
  brand: "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200",
};
const PILL: Record<Palette, string> = {
  amber: "bg-amber-500 hover:bg-amber-600",
  sky: "bg-sky-500 hover:bg-sky-600",
  emerald: "bg-emerald-500 hover:bg-emerald-600",
  brand: "bg-brand-500 hover:bg-brand-600",
};
const HEAD: Record<Palette, string> = {
  amber: "bg-amber-400",
  sky: "bg-sky-500",
  emerald: "bg-emerald-500",
  brand: "bg-brand-500",
};

function useSubmit(
  action: (fd: FormData) => Promise<{ error?: string } | { success: boolean } | void>,
) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      try {
        const res = await action(fd);
        if (res && "error" in res && res.error) toast.error(res.error);
        else {
          toast.success("Kaydedildi.");
          setOpen(false);
          router.refresh();
        }
      } catch {
        // Ağ/sunucu aksaklığı (ör. güncelleme anı) — dialog açık kalsın,
        // girilen bilgiler KORUNSUN; kullanıcı tekrar denesin, baştan yazmasın.
        toast.error("Kaydedilemedi (bağlantı hatası). Bilgiler duruyor, tekrar 'Kaydet'e basın.");
      }
    });
  };
  return { pending, open, setOpen, submit };
}

/* ------------------------------------------------------------------ */
/*  Panel çerçevesi (sekme + merkez etiketi + ekle butonu)            */
/* ------------------------------------------------------------------ */

function TabPanel({
  title,
  palette,
  centerName,
  action,
  children,
}: {
  title: string;
  palette: Palette;
  centerName: string | null;
  action: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="relative rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      <div className="absolute -top-3.5 left-5">
        <span
          className={cn(
            "inline-flex rounded-lg px-5 py-2.5 text-sm font-semibold",
            TAB[palette],
          )}
        >
          {title}
        </span>
      </div>
      <div className="p-5 pt-9">
        <div className="mb-4 flex items-center justify-between gap-2">
          <span className="text-sm text-slate-400">{centerName ?? "-"}</span>
          {action}
        </div>
        {children}
      </div>
    </div>
  );
}

function PillButton({
  label,
  icon: Icon,
  palette,
  onClick,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  palette: Palette;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors",
        PILL[palette],
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <th
      className={cn(
        "px-4 py-2.5 text-left text-[13px] font-bold uppercase tracking-wide text-white first:rounded-l-lg last:rounded-r-lg",
        className,
      )}
    >
      {children}
    </th>
  );
}

function EmptyRow({ colSpan }: { colSpan: number }) {
  return (
    <tr>
      <td colSpan={colSpan} className="rounded-b-lg bg-slate-50 px-4 py-5 text-center text-sm text-slate-400">
        Kayıt bulunamadı.
      </td>
    </tr>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Randevu tablosunda R.DURUMU hücresi. Yetkili (vezne/yönetici) için satır içi
 * hızlı durum değiştirme (düzenle'ye girmeden). İptal HARİÇ — iptal, neden
 * gerektirdiği için yalnızca Düzenle diyaloğundan yapılır.
 */
function StatusCell({
  id,
  status,
  canEdit,
  allowedStatuses,
}: {
  id: number;
  status: AppointmentStatus;
  canEdit: boolean;
  allowedStatuses: AppointmentStatus[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const options = allowedStatuses.filter((s) => s !== "iptal");
  const editable = canEdit && status !== "iptal" && options.length > 0;

  const badge = (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
      <span className={cn("h-2 w-2 rounded-full", APPOINTMENT_STATUS_DOT[status])} />
      {APPOINTMENT_STATUS_LABELS[status]}
    </span>
  );
  if (!editable) return badge;

  const change = (v: string) => {
    if (v === status) return;
    start(async () => {
      const res = await updateAppointmentStatus(id, v as AppointmentStatus);
      if (res && "error" in res && res.error) toast.error(res.error);
      else {
        toast.success("Durum güncellendi.");
        router.refresh();
      }
    });
  };

  return (
    <Select value={status} onValueChange={change} disabled={pending}>
      <SelectTrigger className="h-8 w-[132px] gap-1.5 bg-white/70 text-xs">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", APPOINTMENT_STATUS_DOT[status])} />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((s) => (
          <SelectItem key={s} value={s} className="text-xs">{APPOINTMENT_STATUS_LABELS[s]}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function DetailPanels({
  patientId,
  patientInsuranceId,
  centerName,
  appointments,
  interviews,
  reminders,
  recalls,
  doctors,
  treatments,
  insurances,
  combos = [],
  canMarkStatus,
  canWrite = true,
  canAddAppointment = canWrite,
  canDelete = true,
  canDeleteAppt = false,
  canSecondDiagnosis = false,
  allowedStatuses = [],
  operationDiagnosis = null,
  currentUserId,
  isOnDuty = false,
  showCapacityHints = false,
  representatives = [],
  canPickRep = false,
}: {
  patientId: number;
  patientInsuranceId: number | null;
  centerName: string | null;
  appointments: Appt[];
  interviews: Interview[];
  reminders: Reminder[];
  recalls: Recall[];
  doctors: Option[];
  treatments: TreatmentOption[];
  insurances: Option[];
  combos?: Combo[];
  canMarkStatus: boolean;
  canWrite?: boolean;
  /** Yalnızca YENİ randevu ekleme — canWrite'tan bağımsız (kısıtlı yazma istisnası için). */
  canAddAppointment?: boolean;
  canDelete?: boolean;
  canDeleteAppt?: boolean;
  canSecondDiagnosis?: boolean;
  allowedStatuses?: AppointmentStatus[];
  operationDiagnosis?: OperationDiagnosis;
  currentUserId: number;
  isOnDuty?: boolean;
  showCapacityHints?: boolean;
  representatives?: Option[];
  canPickRep?: boolean;
}) {
  const router = useRouter();
  const [, startDelete] = useTransition();
  const [openReminder, setOpenReminder] = useState<Reminder | null>(null);

  const removeInterview = (id: number) => {
    if (!window.confirm("Bu görüşme kaydı silinsin mi?")) return;
    startDelete(async () => {
      await deleteInterview(id, patientId);
      toast.success("Görüşme silindi.");
      router.refresh();
    });
  };

  return (
    <div className="space-y-7 pt-3">
      {/* ---------------- Görüşmeler ---------------- */}
      <TabPanel
        title="Görüşmeler"
        palette="amber"
        centerName={centerName}
        action={canWrite ? <InterviewDialog patientId={patientId} treatments={treatments} /> : null}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-separate border-spacing-0 text-sm font-medium">
            <thead>
              <tr className={HEAD.amber}>
                <Th>Kayıt Tarihi</Th>
                <Th>M.Temsilci</Th>
                <Th>Tedavi</Th>
                <Th>Durum</Th>
                <Th>Kapatma Durum</Th>
                <Th>Not</Th>
                <Th className="text-right">&nbsp;</Th>
              </tr>
            </thead>
            <tbody>
              {interviews.length === 0 ? (
                <EmptyRow colSpan={7} />
              ) : (
                interviews.map((i) => (
                  <tr key={i.id} className="border-b border-slate-100 odd:bg-slate-50/60">
                    <td className="px-4 py-3 font-semibold text-slate-700">
                      {formatDate(i.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-medium text-brand-600">
                      {i.repName ?? "-"}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700">
                      {i.treatmentName ?? "-"}
                    </td>
                    <td className="px-4 py-3 text-brand-600">
                      {INTERVIEW_STATUS_LABELS[i.status] ?? i.status}
                    </td>
                    <td className="px-4 py-3 text-brand-600">
                      {i.closeStatus ?? "-"}
                    </td>
                    <td className="max-w-[180px] truncate px-4 py-3 text-slate-500">
                      {i.note ?? ""}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canWrite && canDelete && (
                        <button
                          onClick={() => removeInterview(i.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-rose-400 text-white transition-transform hover:scale-105"
                          title="Sil"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </TabPanel>

      {/* ---------------- Randevular ---------------- */}
      <TabPanel
        title="Randevular"
        palette="sky"
        centerName={centerName}
        action={
          canAddAppointment ? (
            <AppointmentDialog
              patientId={patientId}
              patientInsuranceId={patientInsuranceId}
              doctors={doctors}
              treatments={treatments}
              insurances={insurances}
              combos={combos}
              canMarkStatus={canMarkStatus}
              canDelete={canDelete}
              canDeleteAppt={canDeleteAppt}
              canSecondDiagnosis={canSecondDiagnosis}
              allowedStatuses={allowedStatuses}
              operationDiagnosis={operationDiagnosis}
              showCapacityHints={showCapacityHints}
              representatives={representatives}
              canPickRep={canPickRep}
            />
          ) : null
        }
      >
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm font-medium">
            <thead>
              <tr className={HEAD.sky}>
                <Th>Tarihi</Th>
                <Th>Saat</Th>
                <Th>Doktor</Th>
                <Th>Tedavi</Th>
                <Th>R.Tipi</Th>
                <Th>M.Temsilci</Th>
                <Th>R.Durumu</Th>
                <Th className="text-right">&nbsp;</Th>
              </tr>
            </thead>
            <tbody>
              {appointments.length === 0 ? (
                <EmptyRow colSpan={7} />
              ) : (
                appointments.map((a) => (
                  <tr key={a.id} className="border-b border-slate-100 odd:bg-slate-50/60">
                    <td className="px-4 py-3 font-semibold text-slate-700">{formatDate(a.date)}</td>
                    <td className="px-4 py-3 text-slate-600">{a.time}</td>
                    <td className="px-4 py-3 text-slate-600">{a.doctorName ?? "-"}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {a.treatmentName ?? "-"}
                      {a.treatmentName2 && (
                        <span className="text-slate-400"> + {a.treatmentName2}</span>
                      )}
                      {a.autoCreated && (
                        <span
                          title="Genital Siğil operasyonu 'Geldi' işaretlenince +30 gün sonrasına sistem tarafından otomatik oluşturuldu"
                          className="ml-1.5 inline-flex items-center rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-600 ring-1 ring-inset ring-violet-200"
                        >
                          ⚙ Otomatik
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset", APPOINTMENT_TYPE_BADGE[a.type])}>
                        {APPOINTMENT_TYPE_LABELS[a.type]}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-brand-600">
                      {a.repName
                        ? a.repName
                        : a.bookedByRole === "hemsire" && a.bookedByName
                          ? <span className="text-teal-600">Hemşire {a.bookedByName}</span>
                          : "-"}
                      {/* "+ ekleyen" yalnız ekleyen de TEMSİLCİ ise (gerçek çifte randevu) gösterilir;
                          vezne/admin masada girmişse (ör. Vezne B/Vezne A/Asistan) kredi tek temsilcide kalır. */}
                      {a.bookedByName && a.bookedByName !== a.repName && a.bookedByRole === "temsilci" && (
                        <span className="text-slate-400"> + {a.bookedByName}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusCell
                        id={a.id}
                        status={a.status}
                        canEdit={canMarkStatus}
                        allowedStatuses={allowedStatuses}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canWrite && (
                        <AppointmentDialog
                          patientId={patientId}
                          patientInsuranceId={patientInsuranceId}
                          doctors={doctors}
                          treatments={treatments}
                          insurances={insurances}
                          combos={combos}
                          existing={a}
                          canMarkStatus={canMarkStatus}
                          canDelete={canDelete}
                          canDeleteAppt={canDeleteAppt}
                          canSecondDiagnosis={canSecondDiagnosis}
                          allowedStatuses={allowedStatuses}
                          operationDiagnosis={operationDiagnosis}
                          currentUserId={currentUserId}
                          isOnDuty={isOnDuty}
                          showCapacityHints={showCapacityHints}
                          representatives={representatives}
                          canPickRep={canPickRep}
                        />
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {/* Mobil: yatay kaydırma yerine kart listesi (Düzenle + durum erişilir) */}
        <div className="space-y-2.5 sm:hidden">
          {appointments.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-4 py-5 text-center text-sm text-slate-400">Kayıt bulunamadı.</p>
          ) : (
            appointments.map((a) => (
              <div key={a.id} className="rounded-xl bg-slate-50/70 p-3 ring-1 ring-slate-200/70">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-bold text-slate-700">{formatDate(a.date)}</span>
                    <span className="text-xs text-slate-500">{a.time}</span>
                  </div>
                  <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset", APPOINTMENT_TYPE_BADGE[a.type])}>
                    {APPOINTMENT_TYPE_LABELS[a.type]}
                  </span>
                </div>
                <dl className="space-y-1 text-[13px]">
                  <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">Doktor</dt><dd className="text-slate-600">{a.doctorName ?? "-"}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">Tedavi</dt><dd className="text-slate-600">{a.treatmentName ?? "-"}{a.treatmentName2 && <span className="text-slate-400"> + {a.treatmentName2}</span>}{a.autoCreated && <span className="ml-1 rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-600 ring-1 ring-inset ring-violet-200">⚙ Otomatik</span>}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 text-slate-400">Temsilci</dt><dd className="font-medium text-brand-600">{a.repName ? a.repName : a.bookedByRole === "hemsire" && a.bookedByName ? <span className="text-teal-600">Hemşire {a.bookedByName}</span> : "-"}{a.bookedByName && a.bookedByName !== a.repName && a.bookedByRole === "temsilci" && <span className="text-slate-400"> + {a.bookedByName}</span>}</dd></div>
                </dl>
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5">
                  <StatusCell id={a.id} status={a.status} canEdit={canMarkStatus} allowedStatuses={allowedStatuses} />
                  {canWrite && (
                    <AppointmentDialog
                      patientId={patientId}
                      patientInsuranceId={patientInsuranceId}
                      doctors={doctors}
                      treatments={treatments}
                      insurances={insurances}
                      combos={combos}
                      existing={a}
                      canMarkStatus={canMarkStatus}
                      canDelete={canDelete}
                      canDeleteAppt={canDeleteAppt}
                      canSecondDiagnosis={canSecondDiagnosis}
                      allowedStatuses={allowedStatuses}
                      operationDiagnosis={operationDiagnosis}
                      currentUserId={currentUserId}
                      isOnDuty={isOnDuty}
                      showCapacityHints={showCapacityHints}
                      representatives={representatives}
                      canPickRep={canPickRep}
                    />
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </TabPanel>

      {/* ---------------- Hatırlatmalar ---------------- */}
      <TabPanel
        title="Hatırlatmalar"
        palette="emerald"
        centerName={centerName}
        action={canWrite ? <ReminderDialog patientId={patientId} /> : null}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] border-separate border-spacing-0 text-sm font-medium">
            <thead>
              <tr className={HEAD.emerald}>
                <Th>Tarihi</Th>
                <Th>M.Temsilci</Th>
                <Th className="text-right">&nbsp;</Th>
              </tr>
            </thead>
            <tbody>
              {reminders.length === 0 ? (
                <EmptyRow colSpan={3} />
              ) : (
                reminders.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 odd:bg-slate-50/60">
                    <td className="px-4 py-3 font-semibold text-slate-700">{formatDate(r.remindAt)}</td>
                    <td className="px-4 py-3 font-medium text-slate-700">{r.repName ?? "-"}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setOpenReminder(r)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-600"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Göster
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </TabPanel>

      {/* ---------------- Tekrar Ara ---------------- */}
      <TabPanel
        title="Tekrar Ara"
        palette="brand"
        centerName={centerName}
        action={canWrite ? <RecallDialog patientId={patientId} /> : null}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] border-separate border-spacing-0 text-sm font-medium">
            <thead>
              <tr className={HEAD.brand}>
                <Th>Tarihi</Th>
                <Th>M.Temsilci</Th>
                <Th>Durum</Th>
                <Th>Not</Th>
              </tr>
            </thead>
            <tbody>
              {recalls.length === 0 ? (
                <EmptyRow colSpan={4} />
              ) : (
                recalls.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 odd:bg-slate-50/60">
                    <td className="px-4 py-3 font-semibold text-slate-700">{formatDate(r.recallAt)}</td>
                    <td className="px-4 py-3 font-medium text-slate-700">{r.repName ?? "-"}</td>
                    <td className="px-4 py-3 text-brand-600">
                      {RECALL_STATUS_LABELS[r.status] ?? r.status}
                    </td>
                    <td className="max-w-[180px] truncate px-4 py-3 text-slate-500">
                      {r.note ?? ""}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </TabPanel>

      {/* Hatırlatma detay modalı */}
      <Dialog open={!!openReminder} onOpenChange={(o) => !o && setOpenReminder(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hasta Hatırlatma Detay</DialogTitle>
          </DialogHeader>
          <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">
            {openReminder?.note}
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
            <span>{openReminder?.repName ?? "-"}</span>
            <span>{openReminder ? formatDate(openReminder.remindAt) : ""}</span>
          </div>
          <DialogFooter>
            <Button variant="default" onClick={() => setOpenReminder(null)}>
              Kapat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ----------------------------- Dialogs ---------------------------- */

function AppointmentDialog({
  patientId,
  patientInsuranceId,
  doctors,
  treatments,
  insurances,
  combos = [],
  existing,
  canMarkStatus,
  canDelete = true,
  canDeleteAppt = false,
  canSecondDiagnosis = false,
  allowedStatuses = [],
  operationDiagnosis = null,
  currentUserId,
  isOnDuty = false,
  showCapacityHints = false,
  representatives = [],
  canPickRep = false,
}: {
  patientId: number;
  patientInsuranceId: number | null;
  doctors: Option[];
  treatments: TreatmentOption[];
  insurances: Option[];
  combos?: Combo[];
  existing?: Appt;
  canMarkStatus?: boolean;
  canDelete?: boolean;
  canDeleteAppt?: boolean;
  canSecondDiagnosis?: boolean;
  allowedStatuses?: AppointmentStatus[];
  operationDiagnosis?: OperationDiagnosis;
  currentUserId?: number;
  isOnDuty?: boolean;
  showCapacityHints?: boolean;
  representatives?: Option[];
  canPickRep?: boolean;
}) {
  const router = useRouter();
  const isEdit = !!existing;
  const [pending, start] = useTransition();
  const [deleting, startDelete] = useTransition();
  const [cancelling, startCancel] = useTransition();
  // İptal yetkisi: randevuyu oluşturan temsilci, o an nöbetçi temsilci ya da Vezne/yönetici; zaten iptalse gizle
  const canCancel =
    isEdit &&
    existing!.status !== "iptal" &&
    (canMarkStatus || isOnDuty || existing!.representativeId === currentUserId);
  const [open, setOpen] = useState(false);
  const [doctorId, setDoctorId] = useState(existing?.doctorId ? String(existing.doctorId) : "");
  const [treatmentId, setTreatmentId] = useState(existing?.treatmentId ? String(existing.treatmentId) : "");
  const [treatmentId2, setTreatmentId2] = useState(existing?.treatmentId2 ? String(existing.treatmentId2) : "");
  const [type, setType] = useState<AppointmentType>(existing?.type ?? "randevu");
  const [status, setStatus] = useState<AppointmentStatus>(existing?.status ?? "bekliyor");
  const [insuranceId, setInsuranceId] = useState(
    existing?.insuranceId
      ? String(existing.insuranceId)
      : patientInsuranceId
        ? String(patientInsuranceId)
        : "",
  );
  const [date, setDate] = useState(existing?.date ?? "");
  const [time, setTime] = useState(existing?.time ?? "");
  const [bookedByType, setBookedByType] = useState<Record<string, string[]>>({});
  const [blocked, setBlocked] = useState<string | null>(null);
  const [hours, setHours] = useState<{ start: string; end: string; note: string | null } | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  // Sadece SEÇİLİ TİPİN dolu saatleri engeller (muayene ≠ seans çakışmaz).
  const ownTime = isEdit && existing && date === existing.date ? existing.time : null;
  // TR temsilci (2. arama kadrosu) mı? Muayene :00/:15/:30, kontrol/seans tüm doktorlarda :30×3.
  const isTrRep = canUseSecondCall(currentUserId ?? 0);
  // Kontrol+seans YARIM SAAT şeması: yalnızca XX:30 ve her :30 slotuna en fazla 4 (birlikte).
  // Yasir'de her zaman; TR temsilci randevu verirken tüm doktorlarda.
  const halfHour =
    (Number(doctorId) === YASIR_DOCTOR_ID || isTrRep) && (type === "kontrol" || type === "seans");
  const booked = useMemo(() => {
    if (halfHour) {
      // kontrol + seans birlikte say; 3 dolan :30 slotu kapalı (düzenlemede kendi saatini düş)
      const counts: Record<string, number> = {};
      for (const t of bookedByType["kontrol"] ?? []) counts[t] = (counts[t] ?? 0) + 1;
      for (const t of bookedByType["seans"] ?? []) counts[t] = (counts[t] ?? 0) + 1;
      if (ownTime) counts[ownTime] = (counts[ownTime] ?? 0) - 1;
      return Object.entries(counts)
        .filter(([, c]) => c >= YASIR_MAX_KONTROL_PER_HOUR)
        .map(([t]) => t);
    }
    const list = bookedByType[type] ?? [];
    return ownTime ? list.filter((b) => b !== ownTime) : list;
  }, [bookedByType, type, ownTime, halfHour]);
  useEffect(() => {
    if (time && booked.includes(time)) setTime("");
  }, [booked, time]);
  // Çalışma saati dışı bir saat seçiliyse temizle
  const offHours = (slot: string) => !!hours && (slot < hours.start || slot >= hours.end);
  useEffect(() => {
    if (time && offHours(time)) setTime("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hours, time]);
  // Beta kapasite ipucu (yalnızca süperadmin): saat-bazlı geçmiş gelmeme oranı
  const [hourlyRisk, setHourlyRisk] = useState<{ hour: string; rate: number; sample: number }[]>([]);
  // Vezne/yönetici temsilci seçimi ("" = otomatik atama)
  const [representativeId, setRepresentativeId] = useState(
    existing?.representativeId ? String(existing.representativeId) : "",
  );
  const selectedTreatment = treatments.find((t) => String(t.id) === treatmentId);
  const matchedCombo = matchCombo(
    combos,
    doctorId ? Number(doctorId) : null,
    treatmentId ? Number(treatmentId) : null,
    type,
  );
  // Vezne + operasyon → ikinci tanı seçimi
  const showSecondDiagnosis = canSecondDiagnosis && type === "operasyon";
  // Kontrol/Seans + hastanın operasyonu var → tanı otomatik (seçim gizlenir)
  const kontrolAuto =
    (type === "kontrol" || type === "seans") &&
    !!operationDiagnosis &&
    (operationDiagnosis.treatmentId != null || operationDiagnosis.treatmentId2 != null);
  const kontrolAutoLabel = kontrolAuto
    ? [operationDiagnosis!.treatmentName, operationDiagnosis!.treatmentName2]
        .filter(Boolean)
        .join(" + ")
    : "";

  useEffect(() => {
    if (!open || !date) {
      setBookedByType({});
      setBlocked(null);
      setHours(null);
      return;
    }
    let active = true;
    setLoadingSlots(true);
    getSlotInfo(doctorId ? Number(doctorId) : null, date)
      .then((res) => {
        if (!active) return;
        setBookedByType(res.bookedByType);
        setBlocked(res.blocked);
        setHours(res.hours ?? null);
        setLoadingSlots(false);
      })
      .catch(() => {
        // Örn. deploy sonrası eski sekme → "Server Action bulunamadı".
        // Sonsuz "yükleniyor"da takılma; boş liste göster + kullanıcıyı uyar.
        if (!active) return;
        setBookedByType({});
        setBlocked(null);
        setHours(null);
        setLoadingSlots(false);
        toast.error("Saatler yüklenemedi. Sayfayı yenileyin (Ctrl/Cmd+Shift+R) ve tekrar deneyin.");
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctorId, date, open]);

  // Kapasite ipucu verisi: diyalog açılınca bir kez (süperadmin beta)
  useEffect(() => {
    if (!open || !showCapacityHints || hourlyRisk.length) return;
    let active = true;
    getHourlyNoShow().then((res) => {
      if (active) setHourlyRisk(res);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, showCapacityHints]);

  // Seçili gün + doktor için en boş saatler ve geçmişte riskli saatler
  const capacityHint = useMemo(() => {
    if (!showCapacityHints || !date || blocked) return null;
    const bySlotHour = (s: string) => s.slice(0, 2);
    const perHour = new Map<string, { total: number; free: number }>();
    for (const s of TIME_SLOTS) {
      const h = bySlotHour(s);
      const e = perHour.get(h) ?? { total: 0, free: 0 };
      e.total += 1;
      if (!booked.includes(s)) e.free += 1;
      perHour.set(h, e);
    }
    const freest = [...perHour.entries()]
      .filter(([, v]) => v.free > 0)
      .sort((a, b) => b[1].free - a[1].free)
      .slice(0, 3)
      .map(([h]) => `${h}:00`);
    const risky = hourlyRisk
      .filter((r) => r.rate >= 15 && r.sample >= 8 && (perHour.get(r.hour)?.free ?? 0) > 0)
      .sort((a, b) => b.rate - a.rate)
      .slice(0, 3)
      .map((r) => `${r.hour}:00 %${r.rate}`);
    return { freest, risky };
  }, [showCapacityHints, date, blocked, booked, hourlyRisk]);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const res = isEdit
        ? await updateAppointment(existing!.id, fd)
        : await addAppointment(fd);
      if (res && "error" in res && res.error) toast.error(res.error);
      else {
        toast.success(isEdit ? "Randevu güncellendi." : "Kaydedildi.");
        setOpen(false);
        router.refresh();
      }
    });
  };

  const remove = () => {
    if (!existing) return;
    if (!window.confirm("Bu randevu silinsin mi?")) return;
    startDelete(async () => {
      await deleteAppointment(existing.id, patientId);
      toast.success("Randevu silindi.");
      setOpen(false);
      router.refresh();
    });
  };

  const cancel = () => {
    if (!existing) return;
    const note = window.prompt(
      "Randevu iptal edilecek (kayıt silinmez, durumu İptal olur).\n\nİptal nedeni / not (ZORUNLU):",
      "",
    );
    if (note === null) return; // vazgeçildi
    if (!note.trim()) {
      toast.error("İptal nedeni zorunludur.");
      return;
    }
    startCancel(async () => {
      const res = await cancelAppointment(existing.id, note.trim());
      if (res && "error" in res && res.error) toast.error(res.error);
      else {
        toast.success("Randevu iptal edildi.");
        // İPTAL DOLDURMA: boşalan slota uyan bekleyen hasta varsa temsilciyi yönlendir
        const matches = res && "waitMatches" in res ? res.waitMatches : undefined;
        if (matches && matches.length > 0) {
          const names = matches.slice(0, 3).map((m) => m.patientName).join(", ");
          toast(`📋 Bu boşluğa uygun ${matches.length} bekleyen hasta var${names ? `: ${names}` : ""}`, {
            description: "Bekleme Listesi'nden hemen çağırabilirsin.",
            duration: 12000,
            action: { label: "Aç", onClick: () => router.push("/bekleme") },
          });
        }
        setOpen(false);
        router.refresh();
      }
    });
  };

  return (
    <>
      {isEdit ? (
        <button
          onClick={() => setOpen(true)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-sky-100 text-sky-600 transition-transform hover:scale-105"
          title="Düzenle"
        >
          <Pencil className="h-4 w-4" />
        </button>
      ) : (
        <PillButton label="Randevu Ekle" icon={CalendarPlus} palette="sky" onClick={() => setOpen(true)} />
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl rounded-3xl border border-white/40 bg-white/70 shadow-2xl ring-1 ring-white/50 backdrop-blur-2xl">
          <DialogHeader>
            <DialogTitle>{isEdit ? "Randevu Düzenle" : "Randevu Ekle"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <input type="hidden" name="patientId" value={patientId} />
            <input type="hidden" name="doctorId" value={doctorId} />
            <input type="hidden" name="treatmentId" value={treatmentId} />
            <input type="hidden" name="treatmentId2" value={showSecondDiagnosis ? treatmentId2 : ""} />
            <input type="hidden" name="type" value={type} />
            <input type="hidden" name="status" value={status} />
            <input type="hidden" name="insuranceId" value={insuranceId} />
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="time" value={time} />
            {canPickRep && <input type="hidden" name="representativeId" value={representativeId} />}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Doktor</Label>
                <Select value={doctorId} onValueChange={setDoctorId}>
                  <SelectTrigger className="bg-white/70"><SelectValue placeholder="Seçiniz" /></SelectTrigger>
                  <SelectContent>
                    {doctors.map((d) => (
                      <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Tarih</Label>
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="bg-white/70"
                  required
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Tip</Label>
                <Select value={type} onValueChange={(v) => setType(v as AppointmentType)}>
                  <SelectTrigger className="bg-white/70"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="randevu">Randevu</SelectItem>
                    <SelectItem value="kontrol">Kontrol</SelectItem>
                    <SelectItem value="seans">Seans</SelectItem>
                    <SelectItem value="operasyon">Operasyon</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Sigorta</Label>
                <Select value={insuranceId} onValueChange={setInsuranceId}>
                  <SelectTrigger className="bg-white/70"><SelectValue placeholder="Seçiniz" /></SelectTrigger>
                  <SelectContent>
                    {insurances.map((i) => (
                      <SelectItem key={i.id} value={String(i.id)}>{i.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{showSecondDiagnosis ? "1. Tanı" : "Tedavi"}</Label>
                {kontrolAuto ? (
                  <div className="flex h-10 items-center rounded-md bg-emerald-50 px-3 text-sm font-medium text-emerald-700 ring-1 ring-emerald-200">
                    {kontrolAutoLabel || "Operasyondan"}
                  </div>
                ) : (
                  <Select value={treatmentId} onValueChange={setTreatmentId}>
                    <SelectTrigger className="bg-white/70"><SelectValue placeholder="Seçiniz" /></SelectTrigger>
                    <SelectContent className="max-h-60">
                      {treatments.map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>

            {kontrolAuto && (
              <p className="-mt-2 text-xs text-emerald-700">
                Kontrol/seans randevusunda tanı, hastanın operasyonundan otomatik atanır.
              </p>
            )}

            {showSecondDiagnosis && (
              <div className="space-y-1.5">
                <Label>2. Tanı (opsiyonel — yalnızca Vezne / operasyon)</Label>
                <Select
                  value={treatmentId2 || "__none__"}
                  onValueChange={(v) => setTreatmentId2(v === "__none__" ? "" : v)}
                >
                  <SelectTrigger className="bg-white/70"><SelectValue placeholder="Seçiniz (opsiyonel)" /></SelectTrigger>
                  <SelectContent className="max-h-60">
                    <SelectItem value="__none__">Yok</SelectItem>
                    {treatments.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {canPickRep && representatives.length > 0 && (
              <div className="space-y-1.5">
                <Label>Temsilci</Label>
                <Select
                  value={representativeId || "__auto__"}
                  onValueChange={(v) => setRepresentativeId(v === "__auto__" ? "" : v)}
                >
                  <SelectTrigger className="bg-white/70"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-60">
                    <SelectItem value="__auto__">Otomatik (90 gün kuralı)</SelectItem>
                    {representatives.map((r) => (
                      <SelectItem key={r.id} value={String(r.id)}>{r.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {isEdit && allowedStatuses.length > 0 && (
              <div className="space-y-1.5">
                <Label>Randevu Durumu</Label>
                <Select value={status} onValueChange={(v) => setStatus(v as AppointmentStatus)}>
                  <SelectTrigger className="bg-white/70"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(APPOINTMENT_STATUS_LABELS).map(([v, l]) => (
                      <SelectItem
                        key={v}
                        value={v}
                        disabled={!allowedStatuses.includes(v as AppointmentStatus)}
                      >
                        {l}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!canMarkStatus && (
                  <p className="text-xs text-slate-400">
                    Yalnızca &quot;Bekliyor&quot; ve &quot;Ulaşılamadı&quot; işaretleyebilirsiniz.
                  </p>
                )}
              </div>
            )}

            {matchedCombo && (
              <div className="flex items-start gap-2 rounded-xl bg-emerald-50/80 px-3 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    ⏱ Bu işlem yaklaşık {matchedCombo.durationMinutes} dk sürer.
                  </p>
                  <p className="text-xs text-emerald-700">
                    Sonraki randevuyu buna göre planlayın (kombinasyon kuralı).
                  </p>
                  {matchedCombo.note && <p className="mt-0.5">{matchedCombo.note}</p>}
                </div>
              </div>
            )}

            {selectedTreatment && (selectedTreatment.bufferMinutes > 0 || selectedTreatment.ruleNote) && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50/80 px-3 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  {selectedTreatment.bufferMinutes > 0 && (
                    <p className="font-medium">
                      ⏱ Bu tedavi sonrası {selectedTreatment.bufferMinutes} dk boşluk bırakın.
                    </p>
                  )}
                  {selectedTreatment.ruleNote && <p>{selectedTreatment.ruleNote}</p>}
                </div>
              </div>
            )}

            {/* Boş saatler */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Boş Saatler</Label>
                {time && !blocked && (
                  <span className="text-xs font-medium text-brand-600">Seçili: {time}</span>
                )}
              </div>
              {blocked ? (
                <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-3 text-sm font-medium text-rose-600 ring-1 ring-rose-200">
                  <Ban className="h-4 w-4" />
                  Bu tarihte takvim kapalı ({blocked}). Randevu eklenemez.
                </div>
              ) : !date ? (
                <p className="rounded-xl bg-slate-50/70 px-3 py-4 text-center text-sm text-slate-400">
                  Boş saatleri görmek için önce tarih (ve doktor) seçin.
                </p>
              ) : loadingSlots ? (
                <p className="py-4 text-center text-sm text-slate-400">Saatler yükleniyor...</p>
              ) : (
                <>
                  {capacityHint && (capacityHint.freest.length > 0 || capacityHint.risky.length > 0) && (
                    <div className="mb-2 space-y-1 rounded-xl bg-amber-50/70 px-3 py-2.5 ring-1 ring-amber-200">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-amber-700">
                        ⚡ Kapasite İpucu
                        <span className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Beta</span>
                      </p>
                      {capacityHint.freest.length > 0 && (
                        <p className="text-xs text-slate-600">
                          En boş saatler: <span className="font-semibold text-emerald-600">{capacityHint.freest.join(" · ")}</span>
                        </p>
                      )}
                      {capacityHint.risky.length > 0 && (
                        <p className="text-xs text-slate-600">
                          ⚠️ Geçmişte gelmeme yüksek: <span className="font-semibold text-rose-600">{capacityHint.risky.join(" · ")}</span> — teyit isteyin
                        </p>
                      )}
                    </div>
                  )}
                {hours && (
                  <div className="mb-2 flex items-center gap-2 rounded-xl bg-amber-50/80 px-3 py-2 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
                    <Clock className="h-3.5 w-3.5" />
                    Çalışma saati: <span className="font-bold">{hours.start}–{hours.end}</span>
                    {hours.note && <span className="font-normal text-amber-600/80">· {hours.note}</span>}
                    <span className="font-normal text-amber-600/80">— dışındaki saatler kapalı</span>
                  </div>
                )}
                <div className="grid max-h-48 grid-cols-4 gap-1.5 overflow-y-auto rounded-xl bg-white/40 p-2 ring-1 ring-slate-200/60 sm:grid-cols-6">
                  {/* Saatler tipe gore ayrilir (cakismasin diye):
                      - Muayene (randevu): TUM kullanicilar -> :00 / :15 / :30.
                      - Kontrol/seans YARIM SAAT (Yasir her zaman, TR temsilci tum doktorlar): yalnizca :30.
                      - Diger kontrol/seans/operasyon: kalan 10 dk'lik slotlar (:10/:30/:50). */}
                  {(type === "randevu"
                    ? MUAYENE_TR_SLOTS
                    : halfHour
                      ? TIME_SLOTS.filter((s) => s.slice(3) === "30")
                      : TIME_SLOTS.filter((s) => Number(s.slice(3)) % 20 !== 0)
                  ).map((slot) => {
                    const taken = booked.includes(slot);
                    const off = offHours(slot);
                    const sel = time === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={taken || off}
                        title={off ? "Çalışma saati dışı" : undefined}
                        onClick={() => setTime(slot)}
                        className={cn(
                          "rounded-lg px-2 py-1.5 text-xs font-medium ring-1 transition-colors",
                          off
                            ? "cursor-not-allowed bg-amber-50/60 text-amber-300 ring-amber-100"
                            : taken
                              ? "cursor-not-allowed bg-slate-100 text-slate-300 line-through ring-slate-100"
                              : sel
                                ? "bg-brand-500 text-white ring-brand-500"
                                : "bg-white/80 text-slate-600 ring-slate-200 hover:bg-brand-50 hover:text-brand-700 hover:ring-brand-300",
                        )}
                      >
                        {slot}
                      </button>
                    );
                  })}
                </div>
                </>
              )}
            </div>

            <DialogFooter className="sm:justify-between">
              {isEdit ? (
                <div className="flex gap-2">
                  {canCancel && (
                    <Button type="button" variant="outline" onClick={cancel} disabled={cancelling}
                      className="border-amber-200 text-amber-700 hover:bg-amber-50">
                      <Ban className="h-4 w-4" />
                      {cancelling ? "İptal ediliyor..." : "İptal Et"}
                    </Button>
                  )}
                  {canDeleteAppt && (
                    <Button type="button" variant="outline" onClick={remove} disabled={deleting}
                      className="border-rose-200 text-rose-600 hover:bg-rose-50">
                      <Trash2 className="h-4 w-4" />
                      {deleting ? "Siliniyor..." : "Sil"}
                    </Button>
                  )}
                </div>
              ) : <span />}
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button>
                <Button type="submit" variant="teal" disabled={pending || !date || !time || (!!blocked && status !== "iptal")}>
                  {pending ? "Kaydediliyor..." : "Kaydet"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function InterviewDialog({ patientId, treatments }: { patientId: number; treatments: Option[] }) {
  const { pending, open, setOpen, submit } = useSubmit(addInterview);
  const [treatmentId, setTreatmentId] = useState("");
  const [status, setStatus] = useState("acik");
  const [contactResult, setContactResult] = useState("");

  return (
    <>
      <PillButton label="Görüşme Ekle" icon={MessageCircle} palette="amber" onClick={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Görüşme Ekle</DialogTitle></DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <input type="hidden" name="patientId" value={patientId} />
            <input type="hidden" name="treatmentId" value={treatmentId} />
            <input type="hidden" name="status" value={status} />
            <input type="hidden" name="contactResult" value={contactResult} />

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Tedavi</Label>
                <Select value={treatmentId} onValueChange={setTreatmentId}>
                  <SelectTrigger><SelectValue placeholder="Seçiniz" /></SelectTrigger>
                  <SelectContent className="max-h-60">
                    {treatments.map((t) => (
                      <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Durum</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(INTERVIEW_STATUS_LABELS).map(([v, l]) => (
                      <SelectItem key={v} value={v}>{l}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Temas Sonucu</Label>
              <Select value={contactResult} onValueChange={setContactResult}>
                <SelectTrigger><SelectValue placeholder="Belirtilmedi" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ulasilamadi">Ulaşılamadı</SelectItem>
                  <SelectItem value="bilgi_verildi">Bilgi verildi</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Kapatma Durumu</Label>
              <Input name="closeStatus" placeholder="Örn. Sadece Bilgi Aldı" />
            </div>

            <div className="space-y-1.5">
              <Label>Not</Label>
              <Textarea name="note" placeholder="Görüşme notu..." />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button>
              <Button type="submit" variant="teal" disabled={pending}>
                {pending ? "Kaydediliyor..." : "Kaydet"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ReminderDialog({ patientId }: { patientId: number }) {
  const { pending, open, setOpen, submit } = useSubmit(addReminderForPatient);
  return (
    <>
      <PillButton label="Hatırlatma Ekle" icon={Bell} palette="emerald" onClick={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Hatırlatma Ekle</DialogTitle></DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <input type="hidden" name="patientId" value={patientId} />
            <div className="space-y-1.5">
              <Label>Hatırlatma Tarihi</Label>
              <Input type="date" name="remindAt" required />
            </div>
            <div className="space-y-1.5">
              <Label>Not</Label>
              <Textarea name="note" required placeholder="Hatırlatma notu..." />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button>
              <Button type="submit" variant="teal" disabled={pending}>
                {pending ? "Kaydediliyor..." : "Kaydet"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RecallDialog({ patientId }: { patientId: number }) {
  const { pending, open, setOpen, submit } = useSubmit(addRecall);
  return (
    <>
      <PillButton label="Tekrar Ara Ekle" icon={PhoneCall} palette="brand" onClick={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tekrar Ara Ekle</DialogTitle></DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <input type="hidden" name="patientId" value={patientId} />
            <div className="space-y-1.5">
              <Label>Aranacak Tarih</Label>
              <Input type="date" name="recallAt" required />
            </div>
            <div className="space-y-1.5">
              <Label>Not</Label>
              <Textarea name="note" placeholder="Not..." />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button>
              <Button type="submit" variant="teal" disabled={pending}>
                {pending ? "Kaydediliyor..." : "Kaydet"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
