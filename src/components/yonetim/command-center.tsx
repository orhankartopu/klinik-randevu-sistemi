import Link from "next/link";
import {
  UserPlus, Phone, CalendarClock, Scissors, ArrowRight, ArrowUpRight,
  TrendingUp, TrendingDown,
} from "lucide-react";
import type { MetricForecast, FunnelStats } from "@/lib/data/forecast";
import type { SystemHealth } from "@/lib/data/system-health";
import type { CommandTasks } from "@/lib/data/command-center";

const nf = (n: number) => n.toLocaleString("tr-TR");
const fmtAgo = (mins: number | null): string =>
  mins == null ? "bilinmiyor"
    : mins < 1 ? "az önce"
    : mins >= 1440 ? `${Math.floor(mins / 1440)} gün ${Math.floor((mins % 1440) / 60)} sa önce`
    : mins >= 60 ? `${Math.floor(mins / 60)} sa ${mins % 60} dk önce`
    : `${mins} dk önce`;

/* --- küçük SVG sparkline --- */
function Spark({ values, w = 150, h = 38 }: { values: number[]; w?: number; h?: number }) {
  if (values.length < 2) return <svg width={w} height={h} />;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * (w - 4) + 2;
    const y = h - 4 - ((v - min) / span) * (h - 8);
    return [x, y] as const;
  });
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  return (
    <svg width={w} height={h} className="overflow-visible">
      <path d={d} fill="none" stroke="#2dd4bf" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* --- büyük alan grafiği (hasta akışı) --- */
function AreaChart({ values, labels }: { values: number[]; labels: string[] }) {
  const W = 560, H = 190, pad = 28;
  if (values.length < 2) return <div className="py-16 text-center text-sm text-slate-500">Veri yok.</div>;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const X = (i: number) => pad + (i / (values.length - 1)) * (W - pad * 2);
  const Y = (v: number) => H - 26 - ((v - min) / span) * (H - 50);
  const line = values.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${X(values.length - 1).toFixed(1)} ${H - 26} L${X(0).toFixed(1)} ${H - 26} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" preserveAspectRatio="none" style={{ height: 210 }}>
      <defs>
        <linearGradient id="cc-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#2dd4bf" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#cc-area)" />
      <path d={line} fill="none" stroke="#2dd4bf" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={X(values.length - 1)} cy={Y(values[values.length - 1])} r="4" fill="#2dd4bf" />
      {labels.map((l, i) => (
        <text key={i} x={X(i)} y={H - 8} fill="#64748b" fontSize="10" textAnchor="middle">{l}</text>
      ))}
    </svg>
  );
}

function KpiCard({ label, value, trend, series, icon: Icon, note }: {
  label: string; value: number; trend: number; series: number[]; icon: typeof UserPlus; note?: string;
}) {
  const up = trend >= 0;
  return (
    <div className="rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/10">
      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-400">{label}</span>
        <Icon className="h-4 w-4 text-slate-500" />
      </div>
      <div className="mt-1 text-3xl font-bold tracking-tight text-white">{nf(value)}</div>
      <div className={`mt-1 flex items-center gap-1 text-xs font-medium ${up ? "text-emerald-400" : "text-rose-400"}`}>
        {up ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
        {up ? "↑" : "↓"} %{Math.abs(trend)} {note ?? "önceki haftaya göre"}
      </div>
      <div className="mt-2"><Spark values={series} /></div>
    </div>
  );
}

function FunnelStep({ label, value, sub, pct }: { label: string; value: number; sub: string; pct?: number }) {
  return (
    <div className="min-w-[130px] flex-1">
      <div className="text-sm text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-bold text-white">{nf(value)}</div>
      <div className="mt-0.5 text-xs text-slate-500">{sub}</div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-teal-400" style={{ width: `${Math.max(4, Math.min(100, pct ?? 100))}%` }} />
      </div>
    </div>
  );
}

export function CommandCenter({
  metrics, funnel, health, tasks, dateLabel,
}: {
  metrics: MetricForecast[]; funnel: FunnelStats; health: SystemHealth; tasks: CommandTasks;
  dateLabel: string;
}) {
  const m = (k: string) => metrics.find((x) => x.key === k);
  const last = (k: string) => { const s = m(k)?.series ?? []; return s.length ? s[s.length - 1].value : 0; };
  const avg4 = (k: string) => m(k)?.forecastNext ?? 0;
  const seriesOf = (k: string) => (m(k)?.series ?? []).map((p) => p.value);

  const yeni = m("yeni_hasta"), cagri = m("cagri"), rand = m("randevu"), op = m("operasyon");
  const flow = yeni?.series ?? [];

  // Huni (son 4 hafta ort.) — gerçek oranlar
  const aYeni = avg4("yeni_hasta"), aCagri = avg4("cagri"), aRand = avg4("randevu"), aOp = avg4("operasyon");
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

  // Köprü/AI durumu
  const bridgeStale = (health.callSync.minsAgo ?? 99999) > 60;
  const aiStale = (health.ai.minsAgo ?? 99999) > 180 || health.ai.pending > 50;
  const mailStale = (health.mail.minsAgo ?? 99999) > 60;
  const agoText = fmtAgo(health.callSync.minsAgo);

  return (
    <div className="-mx-4 -mt-6 -mb-24 min-h-screen bg-[#0a0f18] px-4 py-7 text-slate-200 lg:-mx-8 lg:-mb-8 lg:px-8">
      {/* Başlık */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-400">Avrupa Cerrahi · Komuta Merkezi</div>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white sm:text-4xl">Kliniğin tek bakışta.</h1>
          <p className="mt-1 text-sm text-slate-400">{dateLabel} · Hasta akışı, ekip performansı ve bağlantılar</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/?klasik=1" className="rounded-xl px-3 py-2 text-sm font-medium text-slate-400 ring-1 ring-white/10 hover:text-white">Klasik görünüm</Link>
          <Link href="/hastalar/ekle" className="inline-flex items-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-teal-400">
            <UserPlus className="h-4 w-4" /> Hasta ekle
          </Link>
        </div>
      </div>

      {/* KPI kartları */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Yeni hasta (hafta)" value={last("yeni_hasta")} trend={yeni?.trendPct ?? 0} series={seriesOf("yeni_hasta")} icon={UserPlus} />
        <KpiCard label="Çağrı (hafta)" value={last("cagri")} trend={cagri?.trendPct ?? 0} series={seriesOf("cagri")} icon={Phone} />
        <KpiCard label="Randevu (hafta)" value={last("randevu")} trend={rand?.trendPct ?? 0} series={seriesOf("randevu")} icon={CalendarClock} />
        <KpiCard label="Operasyon (hafta)" value={last("operasyon")} trend={op?.trendPct ?? 0} series={seriesOf("operasyon")} icon={Scissors} />
      </div>

      {/* Uyarı şeridi (köprü kesintisi) */}
      {bridgeStale && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-rose-950/40 p-4 ring-1 ring-rose-500/30">
          <div>
            <div className="font-semibold text-rose-200">Çağrı köprüsünde bağlantı kesintisi</div>
            <div className="text-sm text-rose-300/70">Son veri {agoText} · çağrı kayıtları gecikebilir</div>
          </div>
          <Link href="/?klasik=1" className="inline-flex items-center gap-1 rounded-xl bg-white/5 px-4 py-2 text-sm font-medium text-slate-200 ring-1 ring-white/10 hover:bg-white/10">
            Sorunu incele <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Hasta akışı + Öncelikli işler */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl bg-white/[0.03] p-5 ring-1 ring-white/10 lg:col-span-2">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="font-semibold text-white">Hasta akışı</h3>
            <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${(yeni?.trendPct ?? 0) >= 0 ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
              {(yeni?.trendPct ?? 0) >= 0 ? "+" : ""}%{yeni?.trendPct ?? 0} eğilim
            </span>
          </div>
          <p className="mb-2 text-xs text-slate-500">Haftalık yeni hasta sayısı</p>
          <AreaChart values={flow.map((p) => p.value)} labels={flow.map((p) => p.hafta)} />
        </div>

        <div className="rounded-2xl bg-white/[0.03] p-5 ring-1 ring-white/10">
          <h3 className="mb-4 font-semibold text-white">Öncelikli işler</h3>
          <ul className="space-y-4">
            <TaskRow n={tasks.geriArama} title="Geri aranmayı bekliyor" sub={`Çağrı kuyruğu${tasks.geriAramaEnEskiGun ? ` · en eski ${tasks.geriAramaEnEskiGun} gün` : ""}`} href="/tekrar-ara" />
            <TaskRow n={tasks.randevuOnay} title="Randevu onayı gerekli" sub="Yarınki randevular" href="/arama-kuyrugu" />
            <TaskRow n={health.ai.pending} title="AI özeti bekliyor" sub={aiStale ? "İşleme hattı durmuş" : "İşleniyor"} href="/?klasik=1" />
          </ul>
          <Link href="/arama-kuyrugu" className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-200 ring-1 ring-white/10 hover:bg-white/10">
            İş kuyruğunu incele <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* Hasta yolculuğu hunisi */}
      <div className="mt-4 rounded-2xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-semibold text-white">Hasta yolculuğu</h3>
          <span className="text-xs text-slate-500">Son 4 hafta ortalaması</span>
        </div>
        <div className="flex flex-wrap items-stretch gap-4">
          <FunnelStep label="Yeni hasta" value={Math.round(aYeni)} sub={`${pct(aCagri, aYeni) ? (aCagri / Math.max(1, aYeni)).toFixed(1) : 0} çağrı / hasta`} pct={100} />
          <Arrow />
          <FunnelStep label="Çağrı" value={Math.round(aCagri)} sub={`%${pct(aRand, aCagri)} randevu dönüşümü`} pct={pct(aRand, aCagri)} />
          <Arrow />
          <FunnelStep label="Randevu" value={Math.round(aRand)} sub={`%${funnel.randevuToOperasyonPct} operasyon dönüşümü`} pct={funnel.randevuToOperasyonPct} />
          <Arrow />
          <FunnelStep label="Operasyon" value={Math.round(aOp)} sub="tamamlanan işlem" pct={pct(aOp, aRand)} />
        </div>
      </div>

      {/* Sistem sağlığı — kutu kutu, zaman bilgili */}
      <div className="mt-4 rounded-2xl bg-white/[0.03] p-5 ring-1 ring-white/10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-white">Sistem sağlığı</h3>
          <span className="text-xs text-slate-400">Sunucu saati: <span className="font-medium text-slate-300">{health.nowTr}</span></span>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <HealthCard ok={health.dbOk} title="Veritabanı" status={health.dbOk ? "Bağlı" : "Hata"}
            lines={[`${nf(health.dbSizeMB)} MB`, "anlık bağlantı"]} />
          <HealthCard ok={!mailStale} title="Mail hattı" status={mailStale ? "Gecikmeli" : "Aktif"}
            lines={[health.mail.lastAt ? `Son: ${health.mail.lastAt}` : "Veri yok", fmtAgo(health.mail.minsAgo)]} />
          <HealthCard ok={!bridgeStale} title="Çağrı köprüsü" status={bridgeStale ? "Durmuş" : "Aktif"}
            lines={[health.callSync.lastAt ? `Son veri: ${health.callSync.lastAt}` : "Veri yok", agoText]} />
          <HealthCard ok={!aiStale} title="AI işleme" status={aiStale ? "Durmuş" : "Aktif"}
            lines={[`${nf(health.ai.pending)} kayıt bekliyor`, health.ai.lastAt ? `Son işlem ${fmtAgo(health.ai.minsAgo)}` : "işlem yok"]} />
        </div>
      </div>

      {/* Alt */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>{nf(health.counts.patients)} hasta · {nf(health.counts.appointments)} randevu · {nf(health.counts.users)} kullanıcı</span>
        <span>Komuta Merkezi · canlı veri</span>
      </div>
    </div>
  );
}

function Arrow() {
  return <div className="flex items-center self-center text-slate-600"><ArrowRight className="h-5 w-5" /></div>;
}
function TaskRow({ n, title, sub, href }: { n: number; title: string; sub: string; href: string }) {
  return (
    <li>
      <Link href={href} className="flex items-start gap-3 rounded-xl p-1 -m-1 hover:bg-white/5">
        <span className="w-10 shrink-0 text-2xl font-bold tabular-nums text-teal-300">{nf(n)}</span>
        <span>
          <span className="block text-sm font-medium text-white">{title}</span>
          <span className="block text-xs text-slate-500">{sub}</span>
        </span>
      </Link>
    </li>
  );
}
function HealthCard({ ok, title, status, lines }: { ok: boolean; title: string; status: string; lines: string[] }) {
  return (
    <div className="rounded-xl bg-white/[0.02] p-4 ring-1 ring-white/10">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-slate-300">{title}</span>
        <span className={`h-2.5 w-2.5 rounded-full ${ok ? "bg-emerald-400" : "bg-amber-400"}`} />
      </div>
      <div className={`mt-1.5 text-lg font-bold ${ok ? "text-emerald-300" : "text-amber-300"}`}>{status}</div>
      {lines.map((l, i) => (
        <div key={i} className="mt-0.5 text-xs text-slate-500">{l}</div>
      ))}
    </div>
  );
}
