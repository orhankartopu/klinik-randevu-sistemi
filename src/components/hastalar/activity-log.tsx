import { History, ShieldCheck } from "lucide-react";
import { formatDateTime, initials } from "@/lib/utils";

type Log = {
  id: number;
  action: string;
  detail: string | null;
  userName: string | null;
  createdAt: Date;
};

const ACTION_LABEL: Record<string, { label: string; color: string }> = {
  hasta_ekle: { label: "Hasta eklendi", color: "bg-emerald-100 text-emerald-700" },
  randevu_ekle: { label: "Randevu eklendi", color: "bg-sky-100 text-sky-700" },
  randevu_sil: { label: "Randevu silindi", color: "bg-rose-100 text-rose-700" },
  randevu_duzenle: { label: "Randevu düzenlendi", color: "bg-sky-100 text-sky-700" },
  randevu_iptal: { label: "Randevu iptal edildi", color: "bg-amber-100 text-amber-700" },
  durum_degistir: { label: "Durum değişti", color: "bg-amber-100 text-amber-700" },
  gorusme_ekle: { label: "Görüşme eklendi", color: "bg-amber-100 text-amber-700" },
  gorusme_sil: { label: "Görüşme silindi", color: "bg-rose-100 text-rose-700" },
  hatirlatma_ekle: { label: "Hatırlatma eklendi", color: "bg-teal-100 text-teal-700" },
  tekrar_ara_ekle: { label: "Tekrar ara eklendi", color: "bg-brand-100 text-brand-700" },
  tekrar_ara_sil: { label: "Tekrar ara silindi", color: "bg-rose-100 text-rose-700" },
  lokal_muayene: { label: "Lokal muayene", color: "bg-teal-100 text-teal-700" },
};

export function ActivityLog({ logs }: { logs: Log[] }) {
  return (
    <div className="relative rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      <div className="absolute -top-3.5 left-5">
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm">
          <History className="h-4 w-4" />
          İşlem Kayıtları
        </span>
      </div>
      <div className="p-5 pt-9">
        <p className="mb-4 flex items-center gap-1.5 text-xs text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          Yalnızca yöneticiler görebilir
        </p>

        {logs.length === 0 ? (
          <div className="rounded-xl bg-slate-50 px-4 py-5 text-center text-sm text-slate-400">
            Henüz işlem kaydı yok. Bu hasta üzerinde yapılan işlemler burada listelenecek.
          </div>
        ) : (
          <ul className="space-y-2">
            {logs.map((l) => {
              const meta = ACTION_LABEL[l.action] ?? {
                label: l.action,
                color: "bg-slate-100 text-slate-600",
              };
              return (
                <li key={l.id} className="flex items-start gap-3 border-b border-slate-50 pb-2 last:border-0">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-500">
                    {initials(l.userName ?? "?")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${meta.color}`}>
                        {meta.label}
                      </span>
                      <span className="text-xs font-medium text-slate-600">{l.userName ?? "-"}</span>
                      <span className="text-[11px] text-slate-400">{formatDateTime(l.createdAt)}</span>
                    </div>
                    {l.detail && <p className="mt-0.5 text-sm text-slate-600">{l.detail}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
