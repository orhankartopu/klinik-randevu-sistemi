"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, Loader2, Ban, ChevronLeft, ChevronRight } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { YASIR_DOCTOR_ID, YASIR_MAX_KONTROL_PER_HOUR } from "@/lib/constants";
import { nurseFollowupSlots } from "@/lib/holidays";
import { getSlotInfo, getMonthDayLoad, findEarliestNurseSlot } from "@/lib/actions/appointments";
import { nurseBookFollowup } from "@/lib/actions/patients";

// Hızlı randevu butonları: etiket + gün sayısı (ay = takvim ayı)
const QUICK_OPTS: { label: string; days?: number; months?: number }[] = [
  { label: "7 gün", days: 7 },
  { label: "10 gün", days: 10 },
  { label: "15 gün", days: 15 },
  { label: "20 gün", days: 20 },
  { label: "1 ay", months: 1 },
];

const CAL_WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const CAL_MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const pad2 = (n: number) => String(n).padStart(2, "0");

type DayLoad = { booked: number; capacity: number; closed: boolean; blocked: boolean };

export function NurseBookDialog({
  patientId,
  patientName,
  doctorId,
  treatmentName,
}: {
  patientId: number;
  patientName: string | null;
  doctorId: number | null;
  treatmentName: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // İşlem tipi tanıya göre OTOMATİK: Kıl Dönmesi → KONTROL, diğer tüm tanılar → SEANS.
  // Hemşire seçemez; sunucu da aynı kuralı uygular (nurseBookFollowup).
  const isKilDonmesi = (treatmentName ?? "").toLowerCase().includes("kıl dönmesi");
  const type: "kontrol" | "seans" = isKilDonmesi ? "kontrol" : "seans";
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [booked, setBooked] = useState<Record<string, string[]>>({});
  const [blocked, setBlocked] = useState<string | null>(null);
  const [hours, setHours] = useState<{ start: string; end: string; note: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, start] = useTransition();
  const [seeking, setSeeking] = useState(false);

  const todayStr = useMemo(() => new Date().toLocaleDateString("en-CA"), []);
  const [ym, setYm] = useState(() => new Date().toLocaleDateString("en-CA").slice(0, 7));
  const [monthLoad, setMonthLoad] = useState<Record<string, DayLoad>>({});
  const [monthLoading, setMonthLoading] = useState(false);

  const isYasir = Number(doctorId) === YASIR_DOCTOR_ID;
  // Güne göre slotlar: hafta içi 11:30–16:30, Cumartesi 10:30–12:30, Pazar/resmi tatil kapalı.
  const daySlots = useMemo(() => nurseFollowupSlots(date), [date]);

  useEffect(() => {
    if (!open || !date) {
      setBooked({});
      setBlocked(null);
      setHours(null);
      setTime("");
      return;
    }
    let active = true;
    setLoading(true);
    getSlotInfo(doctorId ?? null, date)
      .then((res) => {
        if (!active) return;
        setBooked(res.bookedByType ?? {});
        setBlocked(res.blocked ?? null);
        setHours(res.hours ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setBooked({});
        setBlocked(null);
        setHours(null);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, date, doctorId]);

  // Ay doluluk verisi (takvim gün renkleri)
  useEffect(() => {
    if (!open) {
      setMonthLoad({});
      return;
    }
    let active = true;
    setMonthLoading(true);
    getMonthDayLoad(doctorId ?? null, type, ym)
      .then((res) => {
        if (!active) return;
        setMonthLoad(res ?? {});
        setMonthLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setMonthLoad({});
        setMonthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, ym, type, doctorId]);

  // Takvim ızgarası hücreleri (Pazartesi başlangıçlı)
  const calCells = useMemo(() => {
    const [cy, cm] = ym.split("-").map(Number); // cm 1-based
    const first = new Date(Date.UTC(cy, cm - 1, 1));
    const startWeekday = (first.getUTCDay() + 6) % 7; // Mon=0
    const days = new Date(Date.UTC(cy, cm, 0)).getUTCDate();
    const cells: ({ day: number; date: string } | null)[] = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= days; d++) cells.push({ day: d, date: `${cy}-${pad2(cm)}-${pad2(d)}` });
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [ym]);

  const shiftMonth = (delta: number) => {
    const [cy, cm] = ym.split("-").map(Number);
    const nd = new Date(Date.UTC(cy, cm - 1 + delta, 1));
    setYm(`${nd.getUTCFullYear()}-${pad2(nd.getUTCMonth() + 1)}`);
  };
  const canGoPrev = ym > todayStr.slice(0, 7); // geçmiş aylara gitme yok

  // Slot başına doluluk + kapasite
  const slotInfo = useMemo(() => {
    const k = booked["kontrol"] ?? [];
    const s = booked["seans"] ?? [];
    const kCount: Record<string, number> = {};
    const sCount: Record<string, number> = {};
    for (const t of k) kCount[t] = (kCount[t] ?? 0) + 1;
    for (const t of s) sCount[t] = (sCount[t] ?? 0) + 1;
    return { kCount, sCount, kToplam: k.length, sToplam: s.length };
  }, [booked]);

  const offHours = (slot: string) => !!hours && (slot < hours.start || slot >= hours.end);

  const cap = isYasir ? YASIR_MAX_KONTROL_PER_HOUR : 1;
  const slotFill = (slot: string) =>
    isYasir ? (slotInfo.kCount[slot] ?? 0) + (slotInfo.sCount[slot] ?? 0) : (type === "kontrol" ? slotInfo.kCount[slot] : slotInfo.sCount[slot]) ?? 0;

  // Hızlı buton: bugünden +N gün (veya +1 ay) sonrasından İTİBAREN kurallara uygun en erken boş slotu bul + seç.
  const quickPick = (opt: { days?: number; months?: number }) => {
    const [y, m, d] = todayStr.split("-").map(Number);
    const base = opt.months
      ? new Date(Date.UTC(y, m - 1 + opt.months, d)).toISOString().slice(0, 10)
      : new Date(Date.UTC(y, m - 1, d + (opt.days ?? 0))).toISOString().slice(0, 10);
    setSeeking(true);
    (async () => {
      try {
        const res = await findEarliestNurseSlot(doctorId ?? null, type, base);
        if (!res) {
          toast.error("90 gün içinde uygun boş slot bulunamadı.");
          return;
        }
        setYm(res.date.slice(0, 7));
        setDate(res.date);
        setTime(res.time);
        const nice = res.date.split("-").reverse().join(".");
        if (res.baseReason) {
          toast.warning(
            `İstenen güne verilemedi (${res.baseReason}). En erken uygun gün: ${nice} · ${res.time} seçildi.`,
            { duration: 9000 },
          );
        } else {
          toast.success(`Uygun gün seçildi: ${nice} · ${res.time}`);
        }
      } catch {
        toast.error("Uygun slot aranırken hata oluştu.");
      } finally {
        setSeeking(false);
      }
    })();
  };

  const submit = () => {
    if (!date || !time) {
      toast.error("Tarih ve saat seçin.");
      return;
    }
    start(async () => {
      const res = await nurseBookFollowup(patientId, doctorId ?? null, date, time);
      if (res && "error" in res && res.error) {
        toast.error(res.error);
        return;
      }
      const finalType = res && "type" in res && res.type ? res.type : type;
      toast.success(`${finalType === "seans" ? "Seans" : "Kontrol"} verildi: ${date} ${time}`);
      setOpen(false);
      setDate("");
      setTime("");
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="gap-1.5">
          <CalendarPlus className="h-3.5 w-3.5" /> Randevu Ver
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-teal-700">
            <CalendarPlus className="h-5 w-5" /> Kontrol / Seans Ver
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-slate-500">
            <b className="text-slate-700">{patientName ?? "Hasta"}</b> için sonraki işlemi doğrudan
            randevu sistemine girin. Günü seçince o günün doluluğunu görürsünüz.
          </p>

          {/* Tip — tanıya göre otomatik, hemşire seçemez */}
          <div
            className={cn(
              "flex items-center justify-between rounded-lg px-3 py-2 text-sm ring-1",
              type === "kontrol"
                ? "bg-amber-50 text-amber-800 ring-amber-200"
                : "bg-indigo-50 text-indigo-800 ring-indigo-200",
            )}
          >
            <span className="font-semibold">
              İşlem tipi: {type === "kontrol" ? "Kontrol" : "Seans"}
            </span>
            <span className="text-xs opacity-80">
              {isKilDonmesi ? "Kıl Dönmesi → otomatik kontrol" : "Tanıya göre otomatik seans"}
            </span>
          </div>

          {/* Hızlı: bugünden sonra en erken uygun slota atla */}
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              {seeking ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              Hızlı seç — bugünden sonra en erken boş slot
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_OPTS.map((o) => (
                <button
                  key={o.label}
                  type="button"
                  disabled={seeking}
                  onClick={() => quickPick(o)}
                  className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 transition-colors hover:bg-teal-50 hover:text-teal-700 hover:ring-teal-300 disabled:opacity-50"
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tarih — gün doluluğu renkli takvim */}
          <div className="space-y-1.5">
            <Label>Tarih <span className="text-rose-500">*</span></Label>
            <div className="rounded-xl p-2 ring-1 ring-slate-200">
              <div className="mb-1.5 flex items-center justify-between">
                <button
                  type="button"
                  disabled={!canGoPrev}
                  onClick={() => shiftMonth(-1)}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-lg",
                    canGoPrev ? "text-slate-500 hover:bg-slate-100" : "cursor-not-allowed text-slate-200",
                  )}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-semibold text-slate-700">
                  {CAL_MONTHS[Number(ym.split("-")[1]) - 1]} {ym.split("-")[0]}
                </span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-7 text-center text-[10px] font-semibold uppercase text-slate-400">
                {CAL_WEEKDAYS.map((w) => (
                  <div key={w} className="py-1">{w}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {calCells.map((cell, i) => {
                  if (!cell) return <div key={i} />;
                  const info = monthLoad[cell.date];
                  const isPast = cell.date < todayStr;
                  // Pazar/resmi tatil saf client kuralıyla KESİN kapalı (sunucu verisi gelmese/boş olsa bile).
                  const dayClosed = nurseFollowupSlots(cell.date).length === 0;
                  const closed = isPast || (info?.closed ?? false) || dayClosed;
                  const blk = info?.blocked ?? false;
                  const capacity = info?.capacity ?? 0;
                  const bk = info?.booked ?? 0;
                  const full = capacity > 0 && bk >= capacity;
                  // Gün rengi: boş=yeşil, kısmen=sarı, DOLU=kırmızı. Geçmiş/Pazar/tatil/takvim-kapalı(Dr yok)=gri.
                  // Kırmızı YALNIZCA gerçekten dolu günler içindir; "Dr yok" blok günleri gri (kapalı) gösterilir.
                  const level = closed || blk ? "off" : full ? "red" : bk > 0 ? "yellow" : "green";
                  const sel = date === cell.date;
                  const isToday = cell.date === todayStr;
                  const disabled = closed || blk || full;
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={disabled}
                      onClick={() => { setDate(cell.date); setTime(""); }}
                      title={
                        isPast ? "Geçmiş gün"
                          : (info?.closed || dayClosed) ? "Kapalı (Pazar/resmi tatil)"
                            : blk ? "Takvim kapalı (Dr yok)"
                              : `${bk}/${capacity} dolu`
                      }
                      className={cn(
                        "flex h-8 items-center justify-center rounded-lg text-xs font-semibold ring-1 transition-colors",
                        isToday && !sel && "font-extrabold outline outline-2 outline-teal-500",
                        sel
                          ? "bg-teal-500 text-white ring-teal-500"
                          : level === "off"
                            ? "cursor-not-allowed bg-slate-50 text-slate-300 ring-transparent"
                            : level === "red"
                              ? "cursor-not-allowed bg-rose-100 text-rose-400 ring-rose-200"
                              : level === "yellow"
                                ? "bg-amber-50 text-amber-700 ring-amber-300 hover:bg-amber-100"
                                : "bg-emerald-50 text-emerald-700 ring-emerald-300 hover:bg-emerald-100",
                      )}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>
              {monthLoading && (
                <p className="pt-1 text-center text-[10px] text-slate-400">Yükleniyor…</p>
              )}
              <div className="mt-1.5 flex items-center justify-center gap-3 text-[10px] text-slate-500">
                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-emerald-400" /> Boş</span>
                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-amber-400" /> Kısmen</span>
                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-rose-400" /> Dolu</span>
                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-slate-300" /> Kapalı</span>
              </div>
            </div>
          </div>

          {/* Slotlar */}
          {date && (
            blocked ? (
              <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-3 text-sm font-medium text-rose-600 ring-1 ring-rose-200">
                <Ban className="h-4 w-4" /> Bu tarihte takvim kapalı ({blocked}).
              </div>
            ) : loading ? (
              <p className="py-3 text-center text-sm text-slate-400">Saatler yükleniyor...</p>
            ) : daySlots.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-3 text-sm font-medium text-amber-700 ring-1 ring-amber-200">
                <Ban className="h-4 w-4" /> Bu gün kapalı (Pazar veya resmi tatil) — kontrol/seans verilemez.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  Bu gün: <b className="text-slate-700">{slotInfo.kToplam} kontrol</b> · <b className="text-slate-700">{slotInfo.sToplam} seans</b>
                  {isYasir && <span className="text-slate-400"> · her :30 slotuna en fazla {cap}</span>}
                </div>
                <div className="flex items-center gap-3 px-1 text-[10px] text-slate-500">
                  <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-emerald-400" /> Müsait</span>
                  <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-amber-400" /> Kısmen dolu</span>
                  <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-rose-400" /> Dolu</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {daySlots.map((slot) => {
                    const fill = slotFill(slot);
                    const off = offHours(slot);
                    const full = fill >= cap;
                    const sel = time === slot;
                    const disabled = off || full;
                    // Doluluk oranına göre trafik ışığı: boş=yeşil, kısmen=sarı, dolu=kırmızı, çalışma dışı=gri.
                    const level = off ? "off" : full ? "red" : fill > 0 ? "yellow" : "green";
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={disabled}
                        onClick={() => setTime(slot)}
                        className={cn(
                          "rounded-lg px-2 py-1.5 text-xs font-medium ring-1 transition-colors",
                          sel
                            ? "bg-teal-500 text-white ring-teal-500"
                            : level === "off"
                              ? "cursor-not-allowed bg-slate-50 text-slate-300 ring-slate-100"
                              : level === "red"
                                ? "cursor-not-allowed bg-rose-100 text-rose-400 ring-rose-200"
                                : level === "yellow"
                                  ? "bg-amber-50 text-amber-700 ring-amber-300 hover:bg-amber-100 hover:ring-amber-400"
                                  : "bg-emerald-50 text-emerald-700 ring-emerald-300 hover:bg-emerald-100 hover:ring-emerald-400",
                        )}
                        title={off ? "Çalışma saati dışı" : full ? "Dolu" : fill > 0 ? "Kısmen dolu" : "Müsait"}
                      >
                        <div>{slot}</div>
                        <div
                          className={cn(
                            "text-[10px]",
                            sel
                              ? "text-teal-100"
                              : level === "off"
                                ? "text-slate-300"
                                : level === "red"
                                  ? "text-rose-400"
                                  : level === "yellow"
                                    ? "text-amber-600"
                                    : "text-emerald-600",
                          )}
                        >
                          {off ? "kapalı" : `${fill}/${cap}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )
          )}

          <Button
            variant="teal"
            onClick={submit}
            disabled={pending || !date || !time || !!blocked}
            className="w-full"
          >
            {pending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            {pending ? "Kaydediliyor..." : "Tamam, Ver"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
