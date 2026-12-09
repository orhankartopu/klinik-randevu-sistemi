"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Sparkles, Loader2, Droplet, Rocket, Zap, Ban, Compass, Stethoscope, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { runCeoBrief } from "@/lib/actions/ceo-brief";
import type { BusinessSnapshot, Funnel } from "@/lib/data/business-intel";
import type { AdSpendSummary } from "@/lib/data/ad-spend";
import type { CeoBrief } from "@/lib/ai/ceo-brief";

const TRY = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 0 }) + " ₺";

function AdEconomy({ ad }: { ad: AdSpendSummary }) {
  if (!ad.hasData) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-4 text-center">
        <p className="flex items-center justify-center gap-1.5 text-sm font-bold text-slate-500">
          <Megaphone className="h-4 w-4" /> Reklam Ekonomisi
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Google Ads henüz bağlı değil. Ads Script kurulunca harcama, lead başı maliyet ve
          operasyon başı maliyet burada görünecek.
        </p>
      </div>
    );
  }
  const cell = (label: string, value: string, sub?: string, tone?: string) => (
    <div>
      <p className={`text-lg font-black ${tone ?? "text-slate-800"}`}>{value}</p>
      <p className="text-[11px] text-slate-500">{label}</p>
      {sub && <p className="text-[10px] text-slate-400">{sub}</p>}
    </div>
  );
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-700">
        <Megaphone className="h-4 w-4 text-brand-500" /> Reklam Ekonomisi
        <span className="ml-auto text-[10px] font-normal text-slate-400">
          {ad.windowDays} günlük veri · {ad.firstDate ?? "—"} → {ad.lastDate ?? "—"}
        </span>
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {cell("Reklam harcaması", TRY(ad.cost), undefined, "text-rose-600")}
        {cell("Tıklama", ad.clicks.toLocaleString("tr-TR"))}
        {cell("Ads dönüşüm", Math.round(ad.conversions).toLocaleString("tr-TR"))}
        {cell("Lead başı maliyet", ad.costPerLead ? TRY(ad.costPerLead) : "—", `${ad.leads} lead`, "text-amber-600")}
        {cell("Operasyon başı maliyet", ad.costPerOp ? TRY(ad.costPerOp) : "—", `${ad.operations} op`, "text-brand-600")}
      </div>
    </div>
  );
}

const CH_LABEL: Record<string, string> = {
  telefon: "Telefon", web: "Web / İnfo", whatsapp: "WhatsApp",
  sosyal_medya: "Sosyal Medya", doktor_sitesi: "Doktor Sitesi",
};

function FunnelBar({ f }: { f: Funnel }) {
  const steps = [
    { label: "Lead", value: f.lead, sub: `${f.cagriPerLead} çağrı/lead` },
    { label: "Randevu", value: f.randevu, sub: `%${f.leadToRandevu} dönüşüm` },
    { label: "Geliş", value: f.randevuGeldi, sub: `no-show %${f.noShowRate}` },
    { label: "Operasyon", value: f.operasyonGeldi, sub: `Lead→Op %${f.leadToOp}` },
  ];
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <p className="mb-3 text-sm font-bold text-slate-700">Satış Hunisi (son 90 gün)</p>
      <div className="grid grid-cols-4 gap-2">
        {steps.map((s, i) => (
          <div key={i} className="text-center">
            <div className="flex h-24 items-end justify-center">
              <div className="w-full rounded-t-lg bg-gradient-to-t from-brand-500 to-brand-300" style={{ height: `${Math.max(8, (s.value / max) * 96)}px` }} />
            </div>
            <p className="mt-1 text-lg font-black text-slate-800">{s.value.toLocaleString("tr-TR")}</p>
            <p className="text-[11px] font-semibold text-slate-600">{s.label}</p>
            <p className="text-[10px] text-brand-600">{s.sub}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ListCard({ icon: Icon, title, items, tone, numbered }: {
  icon: typeof Rocket; title: string; items: string[]; tone: string; numbered?: boolean;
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

export function CeoBriefClient({ data, adSpend }: { data: BusinessSnapshot; adSpend: AdSpendSummary }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<CeoBrief | null>(data.report);

  const analyze = () => {
    start(async () => {
      const res = await runCeoBrief();
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setR({ diagnosis: res.diagnosis, biggestLeaks: res.biggestLeaks, priorityMoves: res.priorityMoves, quickWins: res.quickWins, stopDoing: res.stopDoing, northStar: res.northStar });
        toast.success("CEO brifingi oluşturuldu.");
      }
    });
  };

  return (
    <div className="space-y-4">
      <FunnelBar f={data.funnel} />

      <AdEconomy ad={adSpend} />

      <div className="grid gap-3 md:grid-cols-3">
        {/* Segment */}
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <p className="mb-2 text-sm font-bold text-slate-700">Segment Dönüşümü</p>
          {data.segments.map((s) => (
            <div key={s.key} className="mb-1.5 flex items-center justify-between text-sm">
              <span className="capitalize text-slate-600">{s.key === "turk" ? "Türk" : "Yabancı"}</span>
              <span className="text-slate-400">{s.lead}→{s.operasyon}</span>
              <span className={`font-bold ${s.convPct >= 20 ? "text-emerald-600" : "text-rose-600"}`}>%{s.convPct}</span>
            </div>
          ))}
        </div>
        {/* Kanal */}
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <p className="mb-2 text-sm font-bold text-slate-700">Kanal (kayıt kaynağı)</p>
          {data.channels.slice(0, 5).map((c) => (
            <div key={c.key} className="mb-1.5 flex items-center justify-between text-sm">
              <span className="text-slate-600">{CH_LABEL[c.key] ?? c.key}</span>
              <span className="text-slate-400">{c.lead}→{c.operasyon}</span>
              <span className="font-semibold text-slate-700">%{c.convPct}</span>
            </div>
          ))}
        </div>
        {/* Tedavi */}
        <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-700"><Stethoscope className="h-4 w-4" /> Operasyon Kırılımı</p>
          {data.treatments.slice(0, 5).map((t) => (
            <div key={t.name} className="mb-1.5 flex items-center justify-between gap-2 text-sm">
              <span className="truncate text-slate-600" title={t.name}>{t.name}</span>
              <span className="shrink-0 font-semibold text-slate-700">{t.op} <span className="text-slate-400">%{t.share}</span></span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <Button variant="teal" onClick={analyze} disabled={pending}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {pending ? "Analiz ediliyor..." : r ? "Yeniden Brifing Çıkar" : "CEO Brifingi Çıkar"}
        </Button>
      </div>

      {!r ? (
        <p className="rounded-2xl bg-white p-8 text-center text-sm text-slate-400 ring-1 ring-slate-200/70">
          Henüz brifing yok. "CEO Brifingi Çıkar" ile huninin neresinde değer kaçtığını, en yüksek kaldıraçlı
          hamleleri (sayısal etkiyle) ve neyi bırakman gerektiğini gösteren derin strateji çıkar.
        </p>
      ) : (
        <>
          {r.northStar && (
            <div className="rounded-2xl bg-gradient-to-r from-brand-600 to-teal-600 p-4 text-white shadow">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide opacity-90"><Compass className="h-4 w-4" /> Kuzey Yıldızı</p>
              <p className="mt-1 text-sm font-medium leading-relaxed">{r.northStar}</p>
            </div>
          )}
          {r.diagnosis && (
            <div className="rounded-2xl bg-slate-900 p-4 text-slate-100 shadow-sm">
              <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-400">Teşhis</p>
              <p className="text-sm leading-relaxed">{r.diagnosis}</p>
            </div>
          )}
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-2 ring-brand-200">
            <p className="mb-2 flex items-center gap-1.5 text-sm font-bold text-brand-600"><Rocket className="h-4 w-4" /> Öncelikli Hamleler (etki × kolaylık)</p>
            <ul className="space-y-2 text-sm text-slate-700">
              {r.priorityMoves.map((t, i) => (
                <li key={i} className="flex gap-2"><span className="font-black text-brand-500">{i + 1}.</span><span>{t}</span></li>
              ))}
            </ul>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <ListCard icon={Droplet} title="En Büyük Değer Kaçakları" items={r.biggestLeaks} tone="text-rose-600" />
            <ListCard icon={Zap} title="Hızlı Kazanımlar" items={r.quickWins} tone="text-emerald-600" />
            <ListCard icon={Ban} title="Bırak / Azalt" items={r.stopDoing} tone="text-slate-600" />
          </div>
        </>
      )}
    </div>
  );
}
