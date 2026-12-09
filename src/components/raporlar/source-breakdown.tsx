import { Globe, Phone, MessageCircle, Stethoscope, Share2 } from "lucide-react";

type Row = { source: string; patients: number; operations: number };

const META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; ring: string; text: string; bar: string }> = {
  web: { label: "İnfo", icon: Globe, ring: "ring-sky-200", text: "text-sky-600", bar: "bg-sky-500" },
  telefon: { label: "Telefon", icon: Phone, ring: "ring-emerald-200", text: "text-emerald-600", bar: "bg-emerald-500" },
  whatsapp: { label: "WhatsApp", icon: MessageCircle, ring: "ring-green-200", text: "text-green-600", bar: "bg-green-500" },
  doktor_sitesi: { label: "Doktor Sitesi", icon: Stethoscope, ring: "ring-violet-200", text: "text-violet-600", bar: "bg-violet-500" },
  sosyal_medya: { label: "Sosyal Medya", icon: Share2, ring: "ring-amber-200", text: "text-amber-600", bar: "bg-amber-500" },
};

export function SourceBreakdown({ rows }: { rows: Row[] }) {
  const maxPat = Math.max(1, ...rows.map((r) => r.patients));

  return (
    <div className="space-y-4">
      {rows.map((r) => {
        const m = META[r.source] ?? META.telefon;
        const rate = r.patients > 0 ? Math.round((r.operations / r.patients) * 100) : 0;
        const width = Math.max(4, Math.round((r.patients / maxPat) * 100));
        return (
          <div key={r.source} className={`rounded-xl bg-white p-4 ring-1 ${m.ring}`}>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 ${m.text}`}>
                  <m.icon className="h-4 w-4" />
                </div>
                <span className="text-sm font-semibold text-slate-700">{m.label}</span>
              </div>
              <span className="text-xs text-slate-400">
                <span className={`font-bold ${m.text}`}>{r.operations.toLocaleString("tr-TR")}</span> operasyon
                {" · "}
                <span className="font-medium text-slate-500">%{rate} dönüşüm</span>
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                <div className={`h-full rounded-full ${m.bar}`} style={{ width: `${width}%` }} />
              </div>
              <span className="w-20 shrink-0 text-right text-sm font-bold text-slate-700">
                {r.patients.toLocaleString("tr-TR")} <span className="text-xs font-normal text-slate-400">hasta</span>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
