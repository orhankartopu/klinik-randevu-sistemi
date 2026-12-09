"use client";

import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Lightbulb, Pencil, ChevronDown, CalendarX2, ArrowUp, ArrowDown, ChevronsUpDown, AlertTriangle } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn, formatDate } from "@/lib/utils";
import {
  APPOINTMENT_TYPE_LABELS,
  APPOINTMENT_TYPE_BADGE,
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STATUS_DOT,
  APPOINTMENT_STATUS_TEXT,
} from "@/lib/constants";
import type { AppointmentRow } from "@/lib/data/appointments";
import type { AppointmentStatus } from "@/lib/db/schema";
import {
  updateAppointmentStatus,
  fetchPatientReminders,
  setAppointmentMessageSent,
} from "@/lib/actions/appointments";

const STATUS_OPTIONS: AppointmentStatus[] = [
  "bekliyor",
  "geldi",
  "ulasilamadi",
  "gelmedi",
  "iptal",
];

function ReminderPopover({
  patientId,
  count,
}: {
  patientId: number;
  count: number;
}) {
  const [items, setItems] = useState<
    { id: number; remindAt: string; note: string; repName: string | null }[]
  >([]);
  const [loading, setLoading] = useState(false);

  const load = async (open: boolean) => {
    if (open && items.length === 0) {
      setLoading(true);
      const data = await fetchPatientReminders(patientId);
      setItems(data);
      setLoading(false);
    }
  };

  return (
    <Popover onOpenChange={load}>
      <PopoverTrigger
        className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400 text-white transition-transform hover:scale-105"
        title="Hatırlatmalar"
      >
        <Lightbulb className="h-4 w-4" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b border-slate-100 px-4 py-3">
          <p className="text-sm font-semibold text-slate-800">
            Hatırlatma İçeriği
          </p>
        </div>
        <div className="max-h-72 overflow-y-auto">
          {loading ? (
            <p className="px-4 py-6 text-center text-sm text-slate-400">
              Yükleniyor...
            </p>
          ) : items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-400">
              Kayıt bulunamadı.
            </p>
          ) : (
            items.map((r) => (
              <div
                key={r.id}
                className="border-b border-slate-50 px-4 py-3 last:border-0"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600">
                    {r.repName ?? "-"}
                  </span>
                  <span className="text-slate-400">{formatDate(r.remindAt)}</span>
                </div>
                <p className="mt-1 text-sm text-slate-600">{r.note}</p>
              </div>
            ))
          )}
        </div>
        <input type="hidden" value={count} readOnly />
      </PopoverContent>
    </Popover>
  );
}

function StatusMenu({
  id,
  status,
  allowedStatuses,
}: {
  id: number;
  status: AppointmentStatus;
  allowedStatuses: AppointmentStatus[];
}) {
  const [pending, startTransition] = useTransition();
  const [current, setCurrent] = useState(status);
  const menuRouter = useRouter();

  const change = (next: AppointmentStatus) => {
    if (next === current) return;
    const prev = current;
    setCurrent(next);
    startTransition(async () => {
      const res = await updateAppointmentStatus(id, next);
      if (res?.error) {
        setCurrent(prev);
        toast.error(res.error);
      } else {
        toast.success("Durum güncellendi.");
        menuRouter.refresh(); // üstteki "kalan randevu" sayacı canlı düşsün
      }
    });
  };

  // Durum değiştirme yetkisi yoksa salt-okunur rozet
  if (allowedStatuses.length === 0) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 px-2 py-1 text-sm font-medium",
          APPOINTMENT_STATUS_TEXT[current],
        )}
        title="Durumu değiştirme yetkiniz yok"
      >
        <span className={cn("h-2 w-2 rounded-full", APPOINTMENT_STATUS_DOT[current])} />
        {APPOINTMENT_STATUS_LABELS[current]}
      </span>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium transition-colors hover:bg-slate-100 focus:outline-none",
          APPOINTMENT_STATUS_TEXT[current],
          pending && "opacity-60",
        )}
      >
        <span
          className={cn("h-2 w-2 rounded-full", APPOINTMENT_STATUS_DOT[current])}
        />
        {APPOINTMENT_STATUS_LABELS[current]}
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        {STATUS_OPTIONS.filter((s) => allowedStatuses.includes(s)).map((s) => (
          <DropdownMenuItem key={s} onClick={() => change(s)}>
            <span
              className={cn("h-2 w-2 rounded-full", APPOINTMENT_STATUS_DOT[s])}
            />
            {APPOINTMENT_STATUS_LABELS[s]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MessageSentCheckbox({
  id,
  initial,
}: {
  id: number;
  initial: boolean;
}) {
  const [checked, setChecked] = useState(initial);
  const [pending, startTransition] = useTransition();

  const toggle = () => {
    const next = !checked;
    const prev = checked;
    setChecked(next); // iyimser
    startTransition(async () => {
      const res = await setAppointmentMessageSent(id, next);
      if (res?.error) {
        setChecked(prev);
        toast.error(res.error);
      } else {
        toast.success(next ? "Mesaj atıldı olarak işaretlendi." : "Mesaj işareti kaldırıldı.");
      }
    });
  };

  return (
    <label
      className="flex cursor-pointer items-center justify-center"
      title={checked ? "Mesaj atıldı — kaldırmak için tıkla" : "Mesaj atıldı olarak işaretle"}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={pending}
        onChange={toggle}
        className={cn(
          "h-4 w-4 cursor-pointer rounded border-slate-300 text-emerald-600 focus:ring-emerald-500",
          pending && "opacity-50",
        )}
      />
    </label>
  );
}

const SORT_COLUMNS: { key: string; label: string; align?: "right" }[] = [
  { key: "saat", label: "Saat" },
  { key: "tip", label: "Tip" },
  { key: "ad", label: "Ad Soyad" },
  { key: "doktor", label: "Doktor" },
  { key: "hastalik", label: "Tanı" },
  { key: "telefon", label: "Telefon" },
  { key: "il", label: "İl" },
  { key: "sigorta", label: "Sigorta" },
  { key: "temsilci", label: "Temsilci" },
  { key: "durum", label: "Durum" },
];

export function AppointmentsTable({
  rows,
  allowedStatuses,
  canMarkMessage = false,
}: {
  rows: AppointmentRow[];
  allowedStatuses: AppointmentStatus[];
  canMarkMessage?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [, startSort] = useTransition();

  const activeSort = params.get("sort") ?? "saat";
  const activeDir = params.get("dir") === "desc" ? "desc" : "asc";

  const setSort = (key: string) => {
    const next = new URLSearchParams(params.toString());
    const dir = activeSort === key && activeDir === "asc" ? "desc" : "asc";
    next.set("sort", key);
    next.set("dir", dir);
    startSort(() => router.push(`${pathname}?${next.toString()}`));
  };

  const SortTh = ({ col }: { col: { key: string; label: string; align?: "right" } }) => {
    const active = activeSort === col.key;
    return (
      <th className={cn("px-3 py-3", col.align === "right" && "text-right")}>
        <button
          onClick={() => setSort(col.key)}
          className={cn(
            "inline-flex origin-left items-center gap-1 font-bold uppercase transition-all hover:scale-110 hover:text-slate-800",
            active ? "text-brand-600" : "text-slate-500",
          )}
        >
          {col.label}
          {active ? (
            activeDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
          ) : (
            <ChevronsUpDown className="h-3 w-3 opacity-40" />
          )}
        </button>
      </th>
    );
  };

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <CalendarX2 className="h-7 w-7" />
        </div>
        <div>
          <p className="font-medium text-slate-600">Randevu bulunamadı</p>
          <p className="text-sm text-slate-400">
            Seçili filtrelere uygun kayıt yok.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1250px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-[13px] font-bold tracking-wide">
            {SORT_COLUMNS.map((col) => (
              <SortTh key={col.key} col={col} />
            ))}
            {canMarkMessage && (
              <th className="px-3 py-3 text-center font-bold uppercase text-slate-500" title="Hastaya mesaj atıldı mı?">
                Mesaj
              </th>
            )}
            <th className="px-3 py-3 text-right font-bold uppercase text-slate-500">İşlemler</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
          {rows.map((r) => (
            <tr key={r.id} className="group hover:bg-slate-50/70">
              <td className="whitespace-nowrap px-3 py-3">
                <div className="font-semibold text-slate-700">{r.time}</div>
                <div className="text-[11px] text-slate-400">
                  {formatDate(r.date)}
                </div>
              </td>
              <td className="px-3 py-3">
                <span
                  className={cn(
                    "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset",
                    APPOINTMENT_TYPE_BADGE[r.type],
                  )}
                >
                  {APPOINTMENT_TYPE_LABELS[r.type]}
                </span>
              </td>
              <td className="px-3 py-3">
                {r.attentionNote && (
                  <span
                    title={`DİKKAT: ${r.attentionNote}`}
                    className="dikkat-blink mr-1 inline-flex align-[-3px] cursor-help"
                    aria-label="Dikkat notu var"
                  >
                    <AlertTriangle className="h-4 w-4 text-rose-500" />
                  </span>
                )}
                <Link
                  href={`/hastalar/${r.patientId}`}
                  className="font-medium text-slate-700 hover:text-brand-600"
                >
                  {r.patientName}
                </Link>
                {r.note && (
                  <p className="max-w-[220px] truncate text-[11px] text-slate-400">
                    {r.note}
                  </p>
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                {r.doctorName ? (
                  <button
                    onClick={() => setSort("doktor")}
                    className="font-medium text-slate-600 transition-colors hover:text-brand-600 hover:underline"
                    title="Doktora göre sırala"
                  >
                    {r.doctorName}
                  </button>
                ) : (
                  "-"
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                {r.treatmentName ?? "-"}
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-slate-500">
                {r.phone}
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-slate-500">
                {r.city ?? "-"}
              </td>
              <td className="whitespace-nowrap px-3 py-3">
                <span className="text-slate-500">{r.insuranceName ?? "-"}</span>
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                {r.repName
                  ? r.repName
                  : r.bookedByRole === "hemsire" && r.bookedByName
                    ? <span className="text-teal-600">Hemşire {r.bookedByName}</span>
                    : "-"}
              </td>
              <td className="whitespace-nowrap px-3 py-3">
                <StatusMenu id={r.id} status={r.status} allowedStatuses={allowedStatuses} />
              </td>
              {canMarkMessage && (
                <td className="px-3 py-3 text-center">
                  <MessageSentCheckbox id={r.id} initial={r.messageSent} />
                </td>
              )}
              <td className="px-3 py-3">
                <div className="flex items-center justify-end gap-1.5">
                  {r.reminderCount > 0 && (
                    <ReminderPopover
                      patientId={r.patientId}
                      count={r.reminderCount}
                    />
                  )}
                  <Link
                    href={`/hastalar/${r.patientId}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-400 text-white transition-transform hover:scale-105"
                    title="Detay / Düzenle"
                  >
                    <Pencil className="h-4 w-4" />
                  </Link>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
