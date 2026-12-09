"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Sparkles, Loader2, Flame, Rocket, Wallet, HeartPulse, Lightbulb, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { runAdAnalysis } from "@/lib/actions/ad-intel";
import type { AdIntelData } from "@/lib/data/ad-intel";
import type { AdIntel } from "@/lib/ai/ad-intel";

const money = (n: number) => Math.round(n).toLocaleString("tr-TR") + " ₺";
const num = (n: number) => Math.round(n).toLocaleString("tr-TR");

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className={`text-xl font-black ${tone ?? "text-slate-800"}`}>{value}</p>
      <p className="text-[12px] text-slate-500">{label}</p>
      {sub && <p className="text-[10px] text-slate-400">{sub}</p>}
    </div>
  );
}

function ListCard({ icon: Icon, title, items, tone, numbered }: {
  icon: typeof Flame; title: string; items: string[]; tone: string; numbered?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className={`mb-2 flex items-center gap-1.5 text-sm font-bold ${tone}`}>
        <Icon className="h-4 w-4" /> {title}
      </p>
      {items?.length ? (
        <ul className="space-y-1.5 text-sm text-slate-600">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2">
              <span className={numbered ? "font-bold text-brand-500" : "text-slate-300"}>{numbered ? `${i + 1}.` : "•"}</span>
              <span>{t}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-slate-300">—</p>}
    </div>
  );
}

export function AdIntelClient({ data }: { data: AdIntelData }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<AdIntel | null>(data.report);

  const analyze = () => {
    start(async () => {
      const res = await runAdAnalysis();
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setR({ overview: res.overview, wasteful: res.wasteful, scale: res.scale, budgetPlan: res.budgetPlan, healthcareInsights: res.healthcareInsights, recommendations: res.recommendations });
        toast.success("Reklam analizi oluşturuldu.");
      }
    });
  };

  if (!data.hasData) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <Megaphone className="mx-auto mb-2 h-8 w-8 text-slate-300" />
        <p className="text-sm font-semibold text-slate-500">Henüz reklam verisi yok</p>
        <p className="mt-1 text-xs text-slate-400">
          Google Ads Script'i çalışınca kampanya performansı ve AI analizi burada görünecek.
        </p>
      </div>
    );
  }

  const maxDay = Math.max(1, ...data.daily.map((x) => x.cost));

  return (
    <div className="space-y-4">
      {/* KPI */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Harcama" value={money(data.cost)} sub={`${data.windowDays} gün`} tone="text-rose-600" />
        <Stat label="Gösterim" value={num(data.impressions)} />
        <Stat label="Tıklama" value={num(data.clicks)} sub={`CTR %${data.ctr}`} />
        <Stat label="Ort. tık-maliyeti" value={money(data.cpc)} tone="text-amber-600" />
        <Stat label="Lead başı maliyet" value={data.costPerLead ? money(data.costPerLead) : "—"} sub={`${data.leads} lead`} tone="text-brand-600" />
        <Stat label="Operasyon başı*" value={data.costPerOp ? money(data.costPerOp) : "—"} sub={`${data.operations} op · gecikmeli`} />
      </div>
      <p className="-mt-2 text-[11px] text-slate-400">
        * Operasyon lead&apos;den haftalar sonra oluşur; kısa pencerede operasyon-maliyeti şişik görünür. Kısa vadede <b>lead başı maliyet</b> daha güvenilir.
      </p>

      {/* Günlük harcama */}
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
        <p className="mb-3 text-sm font-bold text-slate-700">Günlük Harcama ({data.firstDate} → {data.lastDate})</p>
        <div className="flex h-20 items-end gap-1">
          {data.daily.map((x, i) => (
            <div key={i} className="flex flex-1 flex-col items-center justify-end" title={`${x.date}: ${money(x.cost)}`}>
              <div className="w-full rounded-t bg-brand-400" style={{ height: `${Math.max(3, (x.cost / maxDay) * 72)}px` }} />
            </div>
          ))}
        </div>
      </div>

      {/* Kampanya tablosu */}
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[12px] font-bold uppercase text-slate-500">
              <th className="px-3 py-2.5">Kampanya</th>
              <th className="px-3 py-2.5 text-right">Harcama</th>
              <th className="px-3 py-2.5 text-right">Tık</th>
              <th className="px-3 py-2.5 text-right">CTR</th>
              <th className="px-3 py-2.5 text-right">Tık-mal.</th>
              <th className="px-3 py-2.5 text-right">Dönüşüm</th>
              <th className="px-3 py-2.5 text-right">Dön.-mal.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.campaigns.map((c) => {
              const dead = c.conversions === 0 && c.cost > (data.cost / data.campaigns.length);
              return (
                <tr key={c.campaign} className={dead ? "bg-rose-50/50" : "hover:bg-slate-50/60"}>
                  <td className="px-3 py-2 font-medium text-slate-700">{c.campaign}</td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-700">
                    {money(c.cost)} <span className="text-[11px] text-slate-400">%{c.share}</span>
                  </td>
                  <td className="px-3 py-2 text-right text-slate-600">{num(c.clicks)}</td>
                  <td className="px-3 py-2 text-right text-slate-500">%{c.ctr}</td>
                  <td className="px-3 py-2 text-right text-slate-500">{money(c.cpc)}</td>
                  <td className={`px-3 py-2 text-right font-semibold ${c.conversions > 0 ? "text-emerald-600" : "text-rose-500"}`}>{c.conversions}</td>
                  <td className="px-3 py-2 text-right text-slate-500">{c.costPerConv ? money(c.costPerConv) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end">
        <Button variant="teal" onClick={analyze} disabled={pending}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {pending ? "Analiz ediliyor..." : r ? "Yeniden Analiz Et" : "AI Reklam Uzmanı Analizi"}
        </Button>
      </div>

      {!r ? (
        <p className="rounded-2xl bg-white p-8 text-center text-sm text-slate-400 ring-1 ring-slate-200/70">
          "AI Reklam Uzmanı Analizi" ile 20 yıllık bir sağlık reklamcısının gözüyle: hangi kampanya para yakıyor,
          hangisi ölçeklenmeli, bütçeyi nasıl kaydırmalı.
        </p>
      ) : (
        <>
          {r.overview && (
            <div className="rounded-2xl bg-slate-900 p-4 text-slate-100 shadow-sm">
              <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-400">Uzman Teşhisi</p>
              <p className="text-sm leading-relaxed">{r.overview}</p>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <ListCard icon={Flame} title="Para Yakan Kampanyalar" items={r.wasteful} tone="text-rose-600" />
            <ListCard icon={Rocket} title="Ölçeklenecekler" items={r.scale} tone="text-emerald-600" />
          </div>
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-2 ring-brand-200">
            <p className="mb-2 flex items-center gap-1.5 text-sm font-bold text-brand-600"><Wallet className="h-4 w-4" /> Bütçe Kaydırma Planı</p>
            <ul className="space-y-1.5 text-sm text-slate-700">
              {r.budgetPlan.map((t, i) => (
                <li key={i} className="flex gap-2"><span className="font-black text-brand-500">{i + 1}.</span><span>{t}</span></li>
              ))}
            </ul>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <ListCard icon={HeartPulse} title="Sağlık Reklamına Özel İçgörüler" items={r.healthcareInsights} tone="text-violet-600" />
            <ListCard icon={Lightbulb} title="Bu Hafta Yap" items={r.recommendations} tone="text-amber-600" numbered />
          </div>
        </>
      )}
    </div>
  );
}
