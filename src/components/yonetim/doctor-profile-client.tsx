"use client";

import { useState, useMemo } from "react";
import {
  FlaskConical, Stethoscope, Clock, CalendarDays, Layers, TrendingUp,
  TrendingDown, Minus, AlertTriangle, Activity, Info,
} from "lucide-react";
import type { DoctorProfileData, DoctorProfile } from "@/lib/data/doctor-profile";
import { CountUp } from "@/components/count-up";
import { cn } from "@/lib/utils";
import styles from "./doctor-profile-client.module.css";

function fmt(n: number) {
  return Math.round(n).toLocaleString("tr-TR");
}
function pct(n: number) {
  return `%${n.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
}

function Trend({ value }: { value: number }) {
  const up = value > 3, down = value < -3;
  const Icon = up ? TrendingUp : down ? TrendingDown : Minus;
  return (
    <span className={cn(styles.trend, up ? styles.up : down ? styles.down : styles.flat)}>
      <Icon size={11} />{value >= 0 ? "+" : ""}{pct(Math.abs(value)).replace("%", "")}%
    </span>
  );
}

function HourChart({ d }: { d: DoctorProfile }) {
  // 08..20 aralığını göster (klinik saatleri); veri olan saatler
  const map = new Map(d.hours.map((h) => [h.hour, h.total]));
  const slots = Array.from({ length: 13 }, (_, i) => String(8 + i).padStart(2, "0"));
  const max = Math.max(1, ...slots.map((s) => map.get(s) ?? 0));
  const peakHour = d.peakHour?.slice(0, 2);
  return (
    <div className={styles.hourChart}>
      {slots.map((s) => {
        const v = map.get(s) ?? 0;
        const h = Math.round((v / max) * 100);
        return (
          <div key={s} className={cn(styles.hourBar, s === peakHour && v > 0 && styles.peak)} title={`${s}:00 — ${v} randevu`}>
            <div className={styles.stem} style={{ height: `${h}%` }} />
            <span className={styles.hx}>{s}</span>
          </div>
        );
      })}
    </div>
  );
}

function DowBars({ d }: { d: DoctorProfile }) {
  const max = Math.max(1, ...d.dows.map((x) => x.total));
  const peak = d.peakDow;
  return (
    <div className={styles.bars}>
      {d.dows.map((x) => (
        <div key={x.dow} className={styles.barRow}>
          <span className={styles.barLbl}>{x.label}</span>
          <div className={styles.barTrack}>
            <div className={cn(styles.barFill, x.label === peak && styles.peak)} style={{ width: `${(x.total / max) * 100}%` }} />
          </div>
          <span className={styles.barVal}>{fmt(x.total)}</span>
        </div>
      ))}
    </div>
  );
}

function TrendSpark({ d }: { d: DoctorProfile }) {
  const vals = d.weeks.map((w) => w.total);
  if (vals.length < 2) return <p className={styles.kpiHint}>Trend için yeterli haftalık veri yok.</p>;
  const w = 320, h = 56, pad = 4;
  const mn = Math.min(...vals), mx = Math.max(...vals), rng = mx - mn || 1;
  const pts = vals.map((v, i) => {
    const x = pad + i * ((w - 2 * pad) / (vals.length - 1));
    const y = h - pad - ((v - mn) / rng) * (h - 2 * pad);
    return [x, y] as const;
  });
  const line = "M" + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${h - pad} L${pts[0][0].toFixed(1)} ${h - pad} Z`;
  return (
    <svg className={styles.spark} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <defs>
        <linearGradient id="dpTrend" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#34e7c4" stopOpacity=".28" />
          <stop offset="100%" stopColor="#34e7c4" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#dpTrend)" />
      <path d={line} fill="none" stroke="#34e7c4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="3" fill="#34e7c4" />
    </svg>
  );
}

export function DoctorProfileClient({ data }: { data: DoctorProfileData }) {
  const [sel, setSel] = useState(data.doctors[0]?.doctorId ?? 0);
  const doc = useMemo(() => data.doctors.find((x) => x.doctorId === sel) ?? data.doctors[0], [data.doctors, sel]);
  const genAt = new Date(data.generatedAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });

  if (!doc) {
    return (
      <div className={styles.root}>
        <div className={styles.atmos} />
        <p className={styles.pageSub}>Bu pencerede yeterli randevu verisi olan doktor bulunamadı.</p>
      </div>
    );
  }

  return (
    <div className={styles.root}>
      <div className={styles.atmos} />

      <div className={styles.pageHead}>
        <div>
          <span className={styles.eyebrow}>
            <FlaskConical size={13} /> Lab · Doktor Analizi <span className={styles.betaTag}>BETA</span>
          </span>
          <h1>Doktor Çalışma Profili</h1>
          <p className={styles.pageSub}>
            Son {data.windowDays} günün gerçek randevu verisinden hesaplanır — hiçbir sayı tahmin/uydurma değildir.
            Toplam {fmt(data.totals.appointments)} randevu · {data.totals.doctors} doktor · genel no-show {pct(data.totals.overallNoShowRate)}.
          </p>
        </div>
        <span className={styles.genAt}>Hesaplandı: {genAt}</span>
      </div>

      {/* Doktor seçici */}
      <div className={styles.docBar}>
        {data.doctors.map((x) => (
          <button key={x.doctorId} type="button" className={cn(styles.docChip, x.doctorId === sel && styles.on)} onClick={() => setSel(x.doctorId)}>
            <span className={styles.docName}>{x.name}</span>
            <span className={styles.docMeta}>{fmt(x.total)} randevu · no-show {pct(x.noShowRate)}</span>
          </button>
        ))}
      </div>

      {/* KPI'lar */}
      <div className={styles.kpis}>
        <div className={styles.kpi}>
          <span className={styles.accent} style={{ background: "#34e7c4" }} />
          <div className={styles.kpiLbl}>Toplam Randevu</div>
          <div className={styles.kpiVal} style={{ color: "#34e7c4" }}><CountUp value={doc.total} duration={800} /></div>
          <div className={styles.kpiHint}>{doc.activeDays} aktif gün · günde ort. {doc.avgPerActiveDay}</div>
        </div>
        <div className={styles.kpi}>
          <span className={styles.accent} style={{ background: "#ff3a57" }} />
          <div className={styles.kpiLbl}>No-show Oranı</div>
          <div className={styles.kpiVal} style={{ color: "#ff6f84" }}>{pct(doc.noShowRate)}</div>
          <div className={styles.kpiHint}>{fmt(doc.gelmedi)} gelmedi / {fmt(doc.resolved)} sonuçlanan</div>
        </div>
        <div className={styles.kpi}>
          <span className={styles.accent} style={{ background: "#ffb84d" }} />
          <div className={styles.kpiLbl}>Ulaşılamadı</div>
          <div className={styles.kpiVal} style={{ color: "#ffb84d" }}>{pct(doc.unreachableRate)}</div>
          <div className={styles.kpiHint}>{fmt(doc.ulasilamadi)} randevu</div>
        </div>
        <div className={styles.kpi}>
          <span className={styles.accent} style={{ background: "#9585ff" }} />
          <div className={styles.kpiLbl}>6 Haftalık Trend</div>
          <div className={styles.kpiVal} style={{ color: "#9585ff" }}>
            <Trend value={doc.trendPct} />
          </div>
          <div className={styles.kpiHint}>önceki 6 haftaya göre hacim</div>
        </div>
      </div>

      <div className={styles.grid2}>
        {/* Saatlik yoğunluk */}
        <div className={styles.panel}>
          <div className={styles.panelHead}><Clock size={15} /> Saatlik Yoğunluk (08–20)</div>
          <HourChart d={doc} />
          <p className={styles.kpiHint} style={{ marginTop: 10 }}>
            En yoğun saat: <b style={{ color: "#ffb84d" }}>{doc.peakHour ?? "—"}</b> · en sakin: {doc.quietHour ?? "—"}
          </p>
        </div>
        {/* Günlere göre */}
        <div className={styles.panel}>
          <div className={styles.panelHead}><CalendarDays size={15} /> Günlere Göre Dağılım</div>
          <DowBars d={doc} />
          <p className={styles.kpiHint} style={{ marginTop: 10 }}>En yoğun gün: <b style={{ color: "#ffb84d" }}>{doc.peakDow ?? "—"}</b></p>
        </div>
      </div>

      <div className={styles.grid2}>
        {/* Trend */}
        <div className={styles.panel}>
          <div className={styles.panelHead}><Activity size={15} /> 12 Haftalık Hacim Trendi</div>
          <TrendSpark d={doc} />
        </div>
        {/* Tip kırılımı */}
        <div className={styles.panel}>
          <div className={styles.panelHead}><Layers size={15} /> İşlem Tipi Kırılımı</div>
          <div className={styles.typeRow}>
            {doc.types.map((t) => (
              <div key={t.type} className={styles.typeChip}>
                <div className={styles.tv}>{fmt(t.count)}</div>
                <div className={styles.tl}>{t.label}</div>
              </div>
            ))}
          </div>
          <p className={styles.kpiHint} style={{ marginTop: 12 }}>
            Son randevu tarihi: {doc.lastApptDate ?? "—"} · iptal oranı {pct(doc.cancelRate)}
          </p>
        </div>
      </div>

      {/* Dürüstlük notu — veride olmayan metrikler */}
      <div className={styles.note}>
        <div className={styles.noteHead}><AlertTriangle size={14} /> Bu metrikler kasıtlı olarak GÖSTERİLMİYOR (veride yok)</div>
        <ul>
          {data.unavailableMetrics.map((m, i) => <li key={i}>{m}</li>)}
        </ul>
      </div>
    </div>
  );
}
