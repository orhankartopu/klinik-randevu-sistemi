"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Power, Eye, EyeOff, Zap, Loader2 } from "lucide-react";
import { setCallActionMode } from "@/lib/actions/call-action-mode";

const MODES: { key: string; label: string; desc: string; icon: typeof Power; color: string }[] = [
  { key: "off", label: "Kapalı", desc: "Sistem durur (cron çalışsa da hiçbir şey yapmaz)", icon: EyeOff, color: "#7f93ab" },
  { key: "shadow", label: "Shadow", desc: "AI sessizce öneri üretir, kimse görmez", icon: Eye, color: "#9585ff" },
  { key: "review_only", label: "İnceleme", desc: "AI öneri üretir, kartta gösterir (veri değişmez)", icon: Power, color: "#34e7c4" },
  { key: "active", label: "Aktif", desc: "Karttan tek tıkla uygula (geri-arama/kayıt oluşur)", icon: Zap, color: "#ffb84d" },
];

export function CallActionModeToggle({ current }: { current: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();

  const set = (mode: string) => {
    if (mode === current || pending) return;
    start(async () => {
      const res = await setCallActionMode(mode);
      if (res?.error) { toast.error(res.error); return; }
      const lbl = MODES.find((m) => m.key === mode)?.label ?? mode;
      toast.success(`Otomasyon: ${lbl}`);
      router.refresh();
    });
  };

  const active = MODES.find((m) => m.key === current) ?? MODES[0];

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-800">Çağrı→Aksiyon Otomasyonu</p>
          <p className="text-xs text-slate-500">Sistemi buradan aç/kapat. Cron sürekli çalışır; mod ne yapacağını belirler.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold"
          style={{ background: `${active.color}1a`, color: active.color, border: `1px solid ${active.color}55` }}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <active.icon className="h-3.5 w-3.5" />}
          {active.label}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {MODES.map((m) => {
          const on = m.key === current;
          const Icon = m.icon;
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => set(m.key)}
              disabled={pending}
              title={m.desc}
              className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors disabled:opacity-60 ${
                on ? "border-transparent" : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
              style={on ? { background: `${m.color}14`, borderColor: `${m.color}66` } : undefined}
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: on ? m.color : "#334155" }}>
                <Icon className="h-4 w-4" /> {m.label}
              </span>
              <span className="text-[11px] leading-tight text-slate-500">{m.desc}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
