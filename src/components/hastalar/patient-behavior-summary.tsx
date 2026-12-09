import { Activity, Phone, Scissors, CalendarClock } from "lucide-react";
import { formatDate } from "@/lib/utils";

/**
 * Hasta Davranış Özeti — YALNIZCA veritabanındaki gerçek geçmişi özetler.
 * ML/tahmin/olasılık YOK (T3 forward doğrulama INSUFFICIENT_EVIDENCE; operation modeli
 * HISTORICALLY_WEAK). Tüm değerler descriptive ve DB'den doğrulanabilir.
 * Veri kaynağı: getPatientDetail'in zaten yüklediği tam appointment listesi + doğru çağrı sayısı.
 */
type Appt = { date: string | null; type: string; status: string; treatmentName?: string | null };

const TYPE_LABEL: Record<string, string> = { randevu: "Randevu", operasyon: "Operasyon", kontrol: "Kontrol", seans: "Seans" };
const STATUS_LABEL: Record<string, string> = { geldi: "Geldi", gelmedi: "Gelmedi", ulasilamadi: "Ulaşılamadı", iptal: "İptal", bekliyor: "Bekliyor" };
const STATUS_DOT: Record<string, string> = { geldi: "bg-emerald-500", gelmedi: "bg-rose-500", ulasilamadi: "bg-amber-500", iptal: "bg-slate-400", bekliyor: "bg-sky-400" };
const STATUS_TEXT: Record<string, string> = { geldi: "text-emerald-700", gelmedi: "text-rose-700", ulasilamadi: "text-amber-700", iptal: "text-slate-500", bekliyor: "text-sky-700" };

export function PatientBehaviorSummary({
  appointments,
  callCount,
}: {
  appointments: Appt[];
  callCount: number;
}) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }); // YYYY-MM-DD
  // Geçmiş = tarihi bugüne kadar olan randevular (gelecek/pending özet sayımına girmez)
  const past = appointments.filter((a) => a.date && a.date <= today);
  const total = past.length;
  const attended = past.filter((a) => a.status === "geldi").length;
  const noshow = past.filter((a) => a.status === "gelmedi").length;
  const cancelled = past.filter((a) => a.status === "iptal").length;
  const ops = appointments.filter((a) => a.type === "operasyon" && a.status === "geldi");
  const priorOp = ops.length;
  const decided = attended + noshow;
  const attendanceRate = decided > 0 ? Math.round((attended / decided) * 100) : null;
  // appointments zaten tarihe göre AZALAN sıralı → geçmişin ilk 5'i en yeni
  const last5 = past.slice(0, 5);
  const lastAppt = past[0]?.date ?? null;
  const lastOp = ops[0]?.date ?? null; // ops da desc sıralı (kaynak desc)

  const Stat = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <div className="mt-0.5 text-sm text-slate-700">{children}</div>
    </div>
  );

  return (
    <div className="mb-4 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-indigo-200/70">
      <div className="flex items-center gap-3 bg-gradient-to-r from-indigo-600 to-indigo-500 px-4 py-2.5 text-white">
        <Activity className="h-5 w-5" />
        <span className="text-sm font-semibold">Hasta Davranış Özeti</span>
        <span className="ml-auto text-[11px] text-white/70">Tarihsel kayıt · tahmin değildir</span>
      </div>

      {total === 0 && priorOp === 0 && callCount === 0 ? (
        <p className="px-4 py-4 text-sm text-slate-400">Henüz randevu veya çağrı geçmişi yok.</p>
      ) : (
        <div className="grid gap-4 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Randevu özeti */}
          <Stat label="Randevu">
            {total === 0 ? (
              <span className="text-slate-400">Geçmiş randevu yok</span>
            ) : (
              <>
                <span className="text-lg font-semibold tabular-nums">{total}</span>
                <span className="text-slate-400"> toplam</span>
                <div className="mt-0.5 text-xs">
                  <span className="text-emerald-700">{attended} geldi</span>
                  <span className="text-slate-300"> · </span>
                  <span className="text-rose-700">{noshow} gelmedi</span>
                  {cancelled > 0 && (
                    <>
                      <span className="text-slate-300"> · </span>
                      <span className="text-slate-500">{cancelled} iptal</span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  Devam oranı: {attendanceRate === null ? "—" : `%${attendanceRate}`}
                </div>
              </>
            )}
          </Stat>

          {/* Son 5 randevu */}
          <Stat label="Son 5 Randevu">
            {last5.length === 0 ? (
              <span className="text-slate-400">—</span>
            ) : (
              <ul className="space-y-0.5">
                {last5.map((a, i) => (
                  <li key={i} className="flex items-center gap-1.5 text-xs">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[a.status] ?? "bg-slate-300"}`} />
                    <span className="tabular-nums text-slate-500">{formatDate(a.date)}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{TYPE_LABEL[a.type] ?? a.type}</span>
                    <span className={`ml-auto ${STATUS_TEXT[a.status] ?? "text-slate-500"}`}>{STATUS_LABEL[a.status] ?? a.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </Stat>

          {/* Çağrı + Operasyon */}
          <div className="space-y-3">
            <Stat label="Çağrı">
              <span className="inline-flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-slate-400" />
                {callCount === 0 ? <span className="text-slate-400">Yok</span> : <span className="text-lg font-semibold tabular-nums">{callCount}</span>}
              </span>
            </Stat>
            <Stat label="Önceki Operasyon">
              <span className="inline-flex items-center gap-1.5">
                <Scissors className="h-3.5 w-3.5 text-slate-400" />
                {priorOp === 0 ? <span className="text-slate-400">Yok</span> : <span className="text-lg font-semibold tabular-nums">{priorOp}</span>}
              </span>
            </Stat>
          </div>

          {/* Tarihler */}
          <div className="space-y-3">
            <Stat label="Son Randevu">
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                {lastAppt ? formatDate(lastAppt) : <span className="text-slate-400">—</span>}
              </span>
            </Stat>
            <Stat label="Son Operasyon">
              <span className="tabular-nums">{lastOp ? formatDate(lastOp) : <span className="text-slate-400">Yok</span>}</span>
            </Stat>
          </div>
        </div>
      )}
    </div>
  );
}
