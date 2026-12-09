import { MessageSquare, MessagesSquare, CalendarClock, UserCheck, Stethoscope } from "lucide-react";

type Stage = {
  key: string;
  label: string;
  hint: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  bar: string;
  text: string;
  // Bir önceki adımın gerçek alt-kümesi mi? (yalnızca o zaman "dönüşüm %" anlamlı)
  showConv?: boolean;
};

export function Funnel({
  data,
}: {
  data: { talep: number; gorusme: number; randevu: number; geldi: number; operasyon: number };
}) {
  const stages: Stage[] = [
    { key: "talep", label: "Talep", hint: "Gelen mesaj/talep", value: data.talep, icon: MessageSquare, bar: "bg-sky-500", text: "text-sky-600" },
    { key: "gorusme", label: "Görüşme", hint: "Yapılan görüşme", value: data.gorusme, icon: MessagesSquare, bar: "bg-amber-500", text: "text-amber-600" },
    { key: "randevu", label: "Randevu", hint: "Oluşturulan randevu", value: data.randevu, icon: CalendarClock, bar: "bg-indigo-500", text: "text-indigo-600" },
    { key: "geldi", label: "Geldi", hint: "Randevuya gelen", value: data.geldi, icon: UserCheck, bar: "bg-emerald-500", text: "text-emerald-600", showConv: true },
    { key: "operasyon", label: "Operasyon", hint: "Gerçekleşen operasyon", value: data.operasyon, icon: Stethoscope, bar: "bg-rose-500", text: "text-rose-600", showConv: true },
  ];

  const max = Math.max(1, ...stages.map((s) => s.value));

  return (
    <div className="space-y-3">
      {stages.map((s, i) => {
        const prev = i === 0 ? null : stages[i - 1].value;
        const conv = s.showConv && prev && prev > 0 ? Math.round((s.value / prev) * 100) : null;
        const width = Math.max(6, Math.round((s.value / max) * 100));
        return (
          <div key={s.key} className="flex items-center gap-3">
            <div className="flex w-32 shrink-0 items-center gap-2">
              <div className={`flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 ${s.text}`}>
                <s.icon className="h-4 w-4" />
              </div>
              <div className="leading-tight">
                <p className="text-sm font-medium text-slate-700">{s.label}</p>
                <p className="text-[10px] text-slate-400">{s.hint}</p>
              </div>
            </div>
            <div className="relative flex-1">
              <div
                className={`flex h-10 items-center rounded-lg ${s.bar} px-3 text-sm font-bold text-white shadow-sm transition-all`}
                style={{ width: `${width}%` }}
              >
                {s.value.toLocaleString("tr-TR")}
              </div>
            </div>
            <div className="w-16 shrink-0 text-right">
              {conv !== null && (
                <span
                  className={`text-xs font-semibold ${conv >= 50 ? "text-emerald-600" : conv >= 25 ? "text-amber-600" : "text-rose-500"}`}
                >
                  {conv}%
                </span>
              )}
            </div>
          </div>
        );
      })}
      <p className="pt-1 text-[11px] text-slate-400">
        Sağdaki yüzde geliş ve operasyon dönüşümünü gösterir (Geldi = randevuların
        yüzdesi, Operasyon = gelenlerin yüzdesi). Talep/Görüşme kayıt tarihine,
        Randevu/Geldi/Operasyon randevu tarihine göre dönem içi hacimdir.
      </p>
    </div>
  );
}
