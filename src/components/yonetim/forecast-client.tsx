"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Sparkles, Loader2, TrendingUp, TrendingDown, Minus, Target, AlertTriangle,
  FlaskConical, Lightbulb, Users, Clock, Gauge, ArrowRight, Waves,
} from "lucide-react";
import { runForecastAnalysis } from "@/lib/actions/forecast";
import type { ForecastData, MetricForecast, FunnelStats } from "@/lib/data/forecast";
import type { ForecastIntel } from "@/lib/ai/forecast";
import { simulateScenario, type SimulationBase, type SimulationInput } from "@/lib/data/forecast-sim";
import { CountUp } from "@/components/count-up";
import { cn } from "@/lib/utils";
import styles from "./forecast-client.module.css";

const METRIC_COLOR: Record<string, string> = {
  yeni_hasta: "#34e7c4",
  cagri: "#9585ff",
  randevu: "#ffb84d",
  operasyon: "#ff3a57",
};
const METRIC_ORDER = ["yeni_hasta", "cagri", "randevu", "operasyon"];

function fmt(n: number) {
  return Math.round(n).toLocaleString("tr-TR");
}

/** Geçmiş serinin standart sapmasından türetilmiş güven aralığı — uydurma sabit değil. */
function computeBand(series: { value: number }[], forecastNext: number): [number, number] {
  const vals = series.map((s) => s.value);
  const n = vals.length || 1;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const std = Math.sqrt(variance);
  return [Math.max(0, Math.round(forecastNext - std)), Math.round(forecastNext + std)];
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, String(Math.round(v)).length - 1);
  return Math.ceil(v / p) * p;
}

function sparkPath(vals: number[], fc: number, w: number, h: number) {
  const all = [...vals, fc];
  const mn = Math.min(...all), mx = Math.max(...all);
  const pad = 4, n = all.length, rng = mx - mn || 1;
  const pts = all.map((v, i) => {
    const x = pad + i * ((w - 2 * pad) / (n - 1));
    const y = h - pad - ((v - mn) / rng) * (h - 2 * pad);
    return [x, y] as const;
  });
  const hist = "M" + pts.slice(0, vals.length).map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L");
  const last = pts[vals.length - 1], fcp = pts[n - 1];
  const dash = `M${last[0].toFixed(1)} ${last[1].toFixed(1)} L${fcp[0].toFixed(1)} ${fcp[1].toFixed(1)}`;
  return { hist, dash, fcp };
}

function TrendBadge({ pct }: { pct: number }) {
  const up = pct > 3, down = pct < -3;
  const Icon = up ? TrendingUp : down ? TrendingDown : Minus;
  return (
    <span className={cn(styles.trend, up ? styles.up : down ? styles.down : styles.flat)}>
      <Icon size={11} />{pct >= 0 ? "+" : ""}%{Math.abs(pct)}
    </span>
  );
}

function MetricCard({ m, active, onSelect }: { m: MetricForecast; active: boolean; onSelect: () => void }) {
  const hex = METRIC_COLOR[m.key] ?? "#34e7c4";
  const vals = m.series.map((s) => s.value);
  const s = sparkPath(vals, m.forecastNext, 150, 38);
  return (
    <button
      type="button"
      className={cn(styles.metric, active && styles.on)}
      style={{ "--mc": hex } as React.CSSProperties}
      onClick={onSelect}
    >
      <span className={styles.accent} style={{ background: hex }} />
      <div className={styles.mTop}>
        <span className={styles.mName}>{m.label}</span>
        <TrendBadge pct={m.trendPct} />
      </div>
      <div className={styles.mVal}><CountUp value={m.forecastNext} duration={900} /></div>
      <div className={styles.mLbl}>önümüzdeki hafta (tahmin)</div>
      <svg className={styles.spark} viewBox="0 0 150 38" preserveAspectRatio="none">
        <path d={s.hist} fill="none" stroke={hex} strokeWidth="2" opacity=".9" strokeLinecap="round" strokeLinejoin="round" />
        <path d={s.dash} fill="none" stroke={hex} strokeWidth="2" strokeDasharray="3 3" opacity=".7" />
        <circle cx={s.fcp[0]} cy={s.fcp[1]} r="3" fill="var(--void)" stroke={hex} strokeWidth="2" />
      </svg>
    </button>
  );
}

type Hover = { x: number; y: number; label: string; value: number } | null;

function ForecastChart({ m }: { m: MetricForecast }) {
  const hex = METRIC_COLOR[m.key] ?? "#34e7c4";
  const band = useMemo(() => computeBand(m.series, m.forecastNext), [m]);
  const [hover, setHover] = useState<Hover>(null);
  const W = 900, H = 320, PADL = 52, PADR = 28, PADT = 22, PADB = 34;
  const plotW = W - PADL - PADR, plotH = H - PADT - PADB;
  const vals = m.series.map((s) => s.value);
  const n = vals.length + 1;
  const mx = niceMax(Math.max(...vals, m.forecastNext, band[1]) * 1.08);
  const X = (i: number) => PADL + i * (plotW / (n - 1));
  const Y = (v: number) => PADT + plotH - (v / mx) * plotH;
  const lastIdx = vals.length - 1;
  const fx = X(lastIdx + 1);

  const ticks = 4;
  const yTicks = Array.from({ length: ticks + 1 }, (_, g) => (mx * g) / ticks);
  const showIdx = new Set([0, Math.round(lastIdx / 3), Math.round((lastIdx * 2) / 3), lastIdx, lastIdx + 1]);

  const histPts = vals.map((v, i) => [X(i), Y(v)] as const);
  const histD = "M" + histPts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L");
  const areaD = `M${PADL} ${PADT + plotH} L${histPts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" L")} L${X(lastIdx).toFixed(1)} ${PADT + plotH} Z`;
  const areaId = `area-${m.key}`;

  return (
    <div className={styles.chartWrap}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {yTicks.map((v, g) => {
          const y = Y(v);
          return (
            <g key={g}>
              <line x1={PADL} y1={y} x2={W - PADR} y2={y} stroke="rgba(255,255,255,.05)" strokeWidth="1" />
              <text x={PADL - 10} y={y + 3.5} textAnchor="end" fontFamily="var(--font-mono-vitals), monospace" fontSize="10" fill="#54657c">{fmt(v)}</text>
            </g>
          );
        })}
        {m.series.map((s, i) => {
          if (!showIdx.has(i)) return null;
          return <text key={i} x={X(i)} y={H - 10} textAnchor="middle" fontFamily="var(--font-mono-vitals), monospace" fontSize="10" fill="#54657c">{s.hafta}</text>;
        })}
        <text x={fx} y={H - 10} textAnchor="middle" fontFamily="var(--font-mono-vitals), monospace" fontSize="10" fill={hex}>+1 hf</text>

        <line x1={(X(lastIdx) + fx) / 2} y1={PADT} x2={(X(lastIdx) + fx) / 2} y2={PADT + plotH} stroke="rgba(255,255,255,.16)" strokeWidth="1" strokeDasharray="4 4" />
        <text x={(X(lastIdx) + fx) / 2 + 6} y={PADT + 11} fontFamily="var(--font-mono-vitals), monospace" fontSize="9.5" letterSpacing="1" fill="#7f93ab">TAHMİN</text>

        <polygon points={`${X(lastIdx)},${Y(vals[lastIdx])} ${fx},${Y(band[1])} ${fx},${Y(band[0])}`} fill={hex} opacity=".2" />

        <defs>
          <linearGradient id={areaId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={hex} stopOpacity=".22" />
            <stop offset="1" stopColor={hex} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={areaD} fill={`url(#${areaId})`} />

        <path className={styles.drawLine} pathLength={1} d={histD} fill="none" stroke={hex} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d={`M${X(lastIdx).toFixed(1)} ${Y(vals[lastIdx]).toFixed(1)} L${fx.toFixed(1)} ${Y(m.forecastNext).toFixed(1)}`} fill="none" stroke={hex} strokeWidth="2.6" strokeDasharray="6 5" />

        {m.series.map((s, i) => (
          <circle
            key={i} cx={X(i)} cy={Y(s.value)} r="3.4" fill="var(--void)" stroke={hex} strokeWidth="2" style={{ cursor: "pointer" }}
            onMouseEnter={() => setHover({ x: X(i) / W * 100, y: Y(s.value) / H * 100, label: `${s.hafta} haftası`, value: s.value })}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        <circle
          cx={fx} cy={Y(m.forecastNext)} r="5.5" fill="var(--void)" stroke={hex} strokeWidth="2.4" style={{ cursor: "pointer" }}
          onMouseEnter={() => setHover({ x: fx / W * 100, y: Y(m.forecastNext) / H * 100, label: "önümüzdeki hafta (tahmin)", value: m.forecastNext })}
          onMouseLeave={() => setHover(null)}
        />
        <text x={fx - 8} y={Y(m.forecastNext) - 12} textAnchor="end" fontFamily="var(--font-mono-vitals), monospace" fontWeight="700" fontSize="13" fill={hex}>{fmt(m.forecastNext)}</text>
      </svg>
      {hover && (
        <div className={styles.tip} style={{ left: `${hover.x}%`, top: `${hover.y}%` }}>
          <div className={styles.tl}>{hover.label}</div>
          <b style={{ color: hex }}>{fmt(hover.value)}</b>
        </div>
      )}
    </div>
  );
}

function FunnelCapacityCards({ funnel, sim }: { funnel: FunnelStats; sim: SimulationBase }) {
  const ceilingPct = sim.maxWeeklyOperasyonCeiling ? Math.round((sim.avgWeeklyOperasyon / sim.maxWeeklyOperasyonCeiling) * 100) : 0;
  return (
    <div className={styles.grid4}>
      <div className={styles.card}>
        <p className={styles.capLbl}><ArrowRight size={13} /> Randevu → Operasyon</p>
        <div className={styles.capBig}>%{funnel.randevuToOperasyonPct}</div>
        <p className={styles.capSub}>son {funnel.windowDays} gün · {funnel.operasyonaDonen}/{funnel.randevuGelenHasta} hasta</p>
      </div>
      <div className={styles.card}>
        <p className={styles.capLbl}><Users size={13} /> Temsilci Kapasitesi</p>
        <div className={styles.capBig}>{sim.avgRandevuPerRepPerWeek}<small> rd/hf</small></div>
        <p className={styles.capSub}>{sim.activeRepCount} aktif temsilci</p>
      </div>
      <div className={styles.card}>
        <p className={styles.capLbl}><Clock size={13} /> Saat Başı Yoğunluk</p>
        <div className={styles.capBig}>{sim.avgApptsPerExtraHour}<small> rd/saat</small></div>
        <p className={styles.capSub}>son 60 gün ortalaması</p>
      </div>
      <div className={styles.card}>
        <p className={styles.capLbl}><Gauge size={13} /> Operasyon Tavanı</p>
        <div className={styles.capBig}>{sim.avgWeeklyOperasyon}<small> / {sim.maxWeeklyOperasyonCeiling}</small></div>
        <div className={styles.capBar}><div className={styles.capBarFill} style={{ width: `${Math.min(100, ceilingPct)}%` }} /></div>
        <p className={styles.capSub}>ort. kullanım %{ceilingPct} · tavan = son 26hf en yüksek</p>
      </div>
    </div>
  );
}

function Slider({ label, value, onChange, min, max, step, unit }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; unit: string;
}) {
  return (
    <div>
      <div className={styles.sliderTop}>
        <label>{label}</label>
        <span className={styles.sliderVal}>{value > 0 ? "+" : ""}{value}{unit}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className={styles.range} />
    </div>
  );
}

function SimulatorPanel({ simBase }: { simBase: SimulationBase }) {
  const [input, setInput] = useState<SimulationInput>({ extraReps: 0, demandChangePct: 0, extraHoursPerWeek: 0 });
  const result = useMemo(() => simulateScenario(simBase, input), [simBase, input]);

  return (
    <div className={styles.sim}>
      <p className={styles.simHead}><span className={styles.ci}><FlaskConical size={16} /></span>Ya-Şöyle-Olursa Simülatörü</p>
      <p className={styles.simSub}>Kolları hareket ettir — sonuç ANINDA, gerçek ölçülmüş oranlarla (yukarıdaki kartlar) hesaplanır, AI tahmin etmiyor.</p>

      <div className={styles.sliders}>
        <Slider label="Ek Temsilci" value={input.extraReps} onChange={(v) => setInput((s) => ({ ...s, extraReps: v }))} min={0} max={10} step={1} unit=" kişi" />
        <Slider label="Talep Değişimi" value={input.demandChangePct} onChange={(v) => setInput((s) => ({ ...s, demandChangePct: v }))} min={-50} max={100} step={5} unit="%" />
        <Slider label="Ek Açılış (haftalık)" value={input.extraHoursPerWeek} onChange={(v) => setInput((s) => ({ ...s, extraHoursPerWeek: v }))} min={0} max={40} step={1} unit=" saat" />
      </div>

      <div className={styles.simResults}>
        <div className={styles.simCell}>
          <p className={styles.simCellLbl}>Yeni Kapasite</p>
          <p className={styles.simCellVal}>{result.newCapacity}<small> rd/hf</small></p>
          <p className={styles.simCellSub}>mevcut {result.currentCapacity} + temsilci {result.addedCapacityFromReps} + saat {result.addedCapacityFromHours}</p>
        </div>
        <div className={styles.simCell}>
          <p className={styles.simCellLbl}>Projeksiyon Randevu</p>
          <p className={styles.simCellVal} style={{ color: "var(--mint)" }}>{result.projectedWeeklyRandevu}<small> /hf</small></p>
          <p className={styles.simCellSub}>talep: {result.demandDrivenRandevu}/hf</p>
        </div>
        <div className={styles.simCell}>
          <p className={styles.simCellLbl}>Projeksiyon Operasyon</p>
          <p className={styles.simCellVal} style={{ color: "var(--violet)" }}>{result.projectedWeeklyOperasyon}<small> /hf</small></p>
          <p className={styles.simCellSub}>dönüşüm oranıyla hesaplandı</p>
        </div>
        <div className={cn(styles.simCell, result.isOperasyonCeilingExceeded && styles.warn)}>
          <p className={styles.simCellLbl}>Tavan Kullanımı</p>
          <p className={styles.simCellVal} style={{ color: result.isOperasyonCeilingExceeded ? "var(--pulse-2)" : "var(--ok)" }}>%{result.operasyonCeilingUtilizationPct}</p>
          <p className={styles.simCellSub}>geçmiş tavana göre</p>
        </div>
      </div>

      {(result.isCapacityBound || result.isOperasyonCeilingExceeded) && (
        <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
          {result.isCapacityBound && (
            <div className={styles.warnBox}>
              <AlertTriangle size={16} style={{ flex: "none", marginTop: 2 }} />
              <span><b>Darboğaz:</b> talep edilen {result.demandDrivenRandevu} randevudan {result.unmetDemand} tanesi mevcut+eklenen kapasiteyle karşılanamaz — daha fazla temsilci/saat gerekir.</span>
            </div>
          )}
          {result.isOperasyonCeilingExceeded && (
            <div className={cn(styles.warnBox, styles.bad)}>
              <AlertTriangle size={16} style={{ flex: "none", marginTop: 2 }} />
              <span><b>Kapasite riski:</b> projeksiyon operasyon sayısı ({result.projectedWeeklyOperasyon}), geçmişte fiilen ulaşılmış haftalık tavanı ({simBase.maxWeeklyOperasyonCeiling}) aşıyor — doktor/ameliyat kapasitesi ayrıca planlanmalı.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ListCol({ icon: Icon, title, items, tone }: { icon: typeof Target; title: string; items: string[]; tone: string }) {
  return (
    <div className={cn(styles.col, tone)}>
      <h3><span className={styles.ci}><Icon size={16} /></span>{title}</h3>
      {items?.length ? (
        <ul>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
      ) : (
        <p className={styles.colEmpty}>—</p>
      )}
    </div>
  );
}

export function ForecastClient({ data }: { data: ForecastData }) {
  const [pending, start] = useTransition();
  const [r, setR] = useState<ForecastIntel | null>(data.report);
  const [activeKey, setActiveKey] = useState(data.metrics[0]?.key ?? METRIC_ORDER[0]);
  const active = data.metrics.find((m) => m.key === activeKey) ?? data.metrics[0];
  const activeHex = METRIC_COLOR[activeKey] ?? "#34e7c4";

  const analyze = () => {
    start(async () => {
      const res = await runForecastAnalysis();
      if (res && "error" in res && res.error) { toast.error(res.error); return; }
      if (res && "success" in res) {
        setR({ overview: res.overview, expectations: res.expectations, risks: res.risks, scenarios: res.scenarios, recommendations: res.recommendations });
        toast.success("Tahmin analizi oluşturuldu.");
      }
    });
  };

  return (
    <div className={styles.root}>
      <div className={styles.atmos} />

      <div className={styles.pageHead}>
        <div>
          <span className={styles.eyebrow}><Waves size={14} />Lab · Deneysel</span>
          <h1>Tahmin &amp; Simülasyon</h1>
          <p className={styles.pageSub}>Son 12 tam haftanın hacim trendi, önümüzdeki hafta tahmini ve gerçek dönüşüm/kapasite oranlarıyla interaktif simülatör. Metrik kartına dokunarak grafiği değiştirin.</p>
        </div>
      </div>

      <div className={styles.metrics}>
        {data.metrics.map((m) => (
          <MetricCard key={m.key} m={m} active={m.key === activeKey} onSelect={() => setActiveKey(m.key)} />
        ))}
      </div>

      {active && (
        <div className={styles.chartCard}>
          <div className={styles.chartHead}>
            <div className={styles.lead}>
              <span className={styles.dotm} style={{ background: activeHex }} />
              <h3>{active.label}</h3>
              <span className={styles.now}>son {active.series.length} hafta → <b>+1 hafta tahmini</b></span>
            </div>
            <div className={styles.legend} style={{ color: activeHex }}>
              <span><i className={styles.lgSolid} />gerçekleşen</span>
              <span><i className={styles.lgDash} />tahmin</span>
              <span><i className={styles.lgBand} />güven aralığı</span>
            </div>
          </div>
          <ForecastChart m={active} />
        </div>
      )}

      <FunnelCapacityCards funnel={data.funnel} sim={data.simBase} />
      <SimulatorPanel simBase={data.simBase} />

      <div className={styles.analyzeRow}>
        <button type="button" className={styles.analyzeBtn} onClick={analyze} disabled={pending}>
          {pending ? <Loader2 size={16} className={styles.spin} /> : <Sparkles size={16} />}
          {pending ? "Analiz ediliyor..." : r ? "Yeniden Tahmin Et" : "AI ile Tahmin Et"}
        </button>
      </div>

      {!r ? (
        <div className={styles.emptyAi}>
          Henüz AI tahmini yok. &quot;AI ile Tahmin Et&quot; ile önümüzdeki dönemin beklentilerini, risklerini ve
          &quot;ya şöyle olursa&quot; senaryolarını çıkarın — yukarıdaki gerçek oranlarla demirlenmiş olarak.
        </div>
      ) : (
        <>
          {r.overview && (
            <div className={styles.ai}>
              <div className={styles.glyph}><Sparkles size={22} /></div>
              <div className={styles.aiBody}>
                <h4>AI Yorumu <span className={styles.aiChip}>model çıktısı</span></h4>
                <p>{r.overview}</p>
              </div>
            </div>
          )}
          <div className={styles.cols}>
            <ListCol icon={Target} title="Beklentiler" items={r.expectations} tone={styles.cExp} />
            <ListCol icon={AlertTriangle} title="Riskler" items={r.risks} tone={styles.cRisk} />
            <ListCol icon={FlaskConical} title="Senaryolar (Ya-Şöyle-Olursa)" items={r.scenarios} tone={styles.cScn} />
          </div>
          <div className={styles.actions}>
            <h3><span className={styles.ci}><Lightbulb size={17} /></span>Öneriler (Aksiyon)</h3>
            <div className={styles.actGrid}>
              {r.recommendations.map((t, i) => (
                <div key={i} className={styles.act}><span className={styles.n}>{i + 1}</span><p>{t}</p></div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
