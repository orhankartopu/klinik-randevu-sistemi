"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Sparkles, Loader2, TrendingDown, MessageSquareWarning, Swords, Target, Lightbulb,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { runSalesAnalysis } from "@/lib/actions/sales-intel";
import type { SalesIntelView } from "@/lib/data/sales-intel";
import type { SalesIntel } from "@/lib/ai/sales-intel";

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className={`text-2xl font-bold ${tone ?? "text-slate-800"}`}>{value}</p>
      <p className="text-[12px] text-slate-500">{label}</p>
    </div>
  );
}

function ListCard({ icon: Icon, title, items, tone }: {
  icon: typeof Target; title: string; items: string[]; tone: string;
}) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className={`mb-2 flex items-center gap-1.5 text-sm font-bold ${tone}`}>
        <Icon className="h-4 w-4" /> {title}
      </p>
      {items?.length ? (
        <ul className="space-y-1.5 text-sm text-slate-600">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2"><span className="text-slate-300">•</span><span>{t}</span></li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-300">—</p>
      )}
    </div>
  );
}

export function SalesIntelClient({ data }: { data: SalesIntelView }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<SalesIntel | null>(data.report);

  const analyze = () => {
    start(async () => {
      const res = await runSalesAnalysis();
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setR({
          overview: res.overview, lossReasons: res.lossReasons, objections: res.objections,
          competitors: res.competitors, opportunities: res.opportunities, recommendations: res.recommendations,
        });
        toast.success("Satış analizi oluşturuldu.");
      }
    });
  };

  const m = data.metrics;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Görüşülen çağrı (30g)" value={m.gorusuldu.toLocaleString("tr-TR")} tone="text-emerald-600" />
        <Stat label="Ulaşılamayan" value={m.ulasilamadi.toLocaleString("tr-TR")} tone="text-amber-600" />
        <Stat label="Ulaşılamama oranı" value={`%${m.ulasRate}`} tone={m.ulasRate > 40 ? "text-rose-600" : "text-slate-800"} />
        <div className="flex items-center justify-center rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <Button variant="teal" onClick={analyze} disabled={pending} className="w-full">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {pending ? "Analiz ediliyor..." : r ? "Yeniden Analiz Et" : "AI ile Analiz Et"}
          </Button>
        </div>
      </div>

      {!r ? (
        <p className="rounded-2xl bg-white p-8 text-center text-sm text-slate-400 ring-1 ring-slate-200/70">
          Henüz analiz yok. "AI ile Analiz Et" ile son 30 günün görüşmelerinden kayıp nedenleri, itirazlar,
          rakipler ve öneriler çıkarın.
        </p>
      ) : (
        <>
          {r.overview && (
            <div className="rounded-2xl bg-brand-50/60 p-4 ring-1 ring-brand-100">
              <p className="text-sm leading-relaxed text-slate-700">{r.overview}</p>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <ListCard icon={TrendingDown} title="Kayıp Nedenleri" items={r.lossReasons} tone="text-rose-600" />
            <ListCard icon={MessageSquareWarning} title="En Sık İtirazlar" items={r.objections} tone="text-amber-600" />
            <ListCard icon={Swords} title="Geçen Rakipler" items={r.competitors} tone="text-slate-700" />
            <ListCard icon={Target} title="Kurtarılabilir Fırsatlar" items={r.opportunities} tone="text-emerald-600" />
          </div>
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-2 ring-brand-200">
            <p className="mb-2 flex items-center gap-1.5 text-sm font-bold text-brand-600">
              <Lightbulb className="h-4 w-4" /> Öneriler (Aksiyon)
            </p>
            <ul className="space-y-1.5 text-sm text-slate-700">
              {r.recommendations.map((t, i) => (
                <li key={i} className="flex gap-2"><span className="font-bold text-brand-500">{i + 1}.</span><span>{t}</span></li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
