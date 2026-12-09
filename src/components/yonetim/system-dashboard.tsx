import {
  Server, Cpu, Database, Activity, Mail, PhoneCall, Sparkles,
  CheckCircle2, AlertTriangle, XCircle, Users, CalendarClock, Inbox,
  UserPlus, ArrowRight, TrendingUp, TrendingDown,
} from "lucide-react";
import type { SystemHealth } from "@/lib/data/system-health";
import type { MetricForecast, FunnelStats } from "@/lib/data/forecast";
import type { AuditRow } from "@/lib/data/audit";
import { actionLabel } from "@/lib/data/audit";
import { CountUp } from "@/components/count-up";
import { EcgCanvas } from "@/components/yonetim/vitals/ecg-canvas";
import { PulseWalker } from "@/components/yonetim/pulse-walker";
import { LiveClock } from "@/components/yonetim/vitals/live-clock";
import { cn } from "@/lib/utils";
import styles from "./system-dashboard.module.css";

function agoText(mins: number | null): string {
  if (mins == null) return "—";
  if (mins < 1) return "az önce";
  if (mins < 60) return `${mins} dk önce`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h} sa ${mins % 60} dk önce`;
  return `${Math.floor(h / 24)} gün önce`;
}
function agoTextDate(d: Date): string {
  const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  return agoText(mins);
}
function uptimeText(sec: number): string {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? `${d}g ${h}s` : h ? `${h}s ${m}dk` : `${m}dk`;
}

type Health = "ok" | "warn" | "bad";
function statusOf(mins: number | null, warnMin: number, badMin: number): Health {
  if (mins == null) return "warn";
  if (mins >= badMin) return "bad";
  if (mins >= warnMin) return "warn";
  return "ok";
}

const STATUS_UI: Record<Health, {
  label: string; icon: typeof CheckCircle2; accent: string; accent2: string; glowA: string;
  pillGrad: string; pillShadow: string;
}> = {
  ok: {
    label: "Sağlıklı", icon: CheckCircle2, accent: "#34e7c4", accent2: "#13b89f", glowA: "rgba(52,231,196,.14)",
    pillGrad: "linear-gradient(135deg, #34e7c4, #13b89f)", pillShadow: "rgba(52,231,196,.7)",
  },
  warn: {
    label: "Dikkat", icon: AlertTriangle, accent: "#ffb84d", accent2: "#ff9a3d", glowA: "rgba(255,184,77,.16)",
    pillGrad: "linear-gradient(135deg, #ffb84d, #ff9a3d)", pillShadow: "rgba(255,184,77,.7)",
  },
  bad: {
    label: "Sorun Var", icon: XCircle, accent: "#ff3a57", accent2: "#e0233f", glowA: "rgba(255,58,87,.18)",
    pillGrad: "linear-gradient(135deg, #ff3a57, #e0233f)", pillShadow: "rgba(255,58,87,.8)",
  },
};

const EVENT_DOT: Record<string, string> = {
  hasta_ekle: "#34e7c4", hasta_duzenle: "#34e7c4", hasta_birlestir: "#34e7c4",
  randevu_ekle: "#9585ff", randevu_duzenle: "#9585ff", randevu_durum: "#9585ff",
  randevu_sil: "#ff3a57", randevu_iptal: "#ff3a57",
  gorusme_ekle: "#ffb84d", tekrar_ara_ekle: "#ffb84d",
  bekleme_ekle: "#38e0a0", bekleme_durum: "#38e0a0",
};
const EVENT_DOT_DEFAULT = "#7f93ab";

function Vital({
  icon: Icon, state, stateTone, value, unit, label,
}: {
  icon: typeof Server; state: string; stateTone: Health; value: string; unit?: string; label: string;
}) {
  return (
    <div className={cn(styles.card, styles.vital)}>
      <div className={styles.vitalRow}>
        <div className={styles.glyph}><Icon size={18} /></div>
        <span className={styles.state}><span className={cn(styles.sdot, styles[stateTone])} />{state}</span>
      </div>
      <div>
        <div className={styles.vitalBig}>{value}{unit && <small>{unit}</small>}</div>
        <div className={styles.vitalLbl}>{label}</div>
      </div>
    </div>
  );
}

function FunnelStage({ label, num, forecast, trendPct, tone }: { label: string; num: number; forecast: number; trendPct: number; tone?: string }) {
  const up = trendPct >= 0;
  return (
    <div className={cn(styles.stage, tone)}>
      <div className={styles.top}>
        <span className={styles.name}>{label}</span>
        <span className={cn(styles.trendBadge, up ? styles.up : styles.down)}>
          {up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{Math.abs(trendPct)}%
        </span>
      </div>
      <div className={styles.num}><CountUp value={num} duration={1200} /></div>
      <div className={styles.fc}>gelecek hafta beklenen <b>≈{forecast}</b></div>
    </div>
  );
}

function Conn({ rate, label }: { rate: string; label: string }) {
  return (
    <div className={styles.conn}>
      <div className={styles.connArrow}><ArrowRight size={16} /></div>
      <span className={styles.rate}>{rate}</span>
      <span className={styles.rlbl}>{label}</span>
    </div>
  );
}

function Pipe({
  icon: Icon, title, sub, mins, status,
}: { icon: typeof Mail; title: string; sub: string; mins: number | null; status: Health }) {
  const tone = status === "ok" ? styles.pipeOk : status === "warn" ? styles.pipeWarn : styles.pipeBad;
  return (
    <div className={cn(styles.pipe, tone)}>
      <div className={styles.pipePic}><Icon size={18} /></div>
      <div className={styles.pipeMeta}>
        <b>{title}</b>
        <small>{sub}</small>
      </div>
      <div className={styles.pipeWhen}>
        <div className={styles.ago}>{agoText(mins)}</div>
        <div className={styles.st}>{status === "ok" ? "aktif" : status === "warn" ? "yavaş" : "durdu"}</div>
      </div>
    </div>
  );
}

function Cell({ icon: Icon, count, label }: { icon: typeof Users; count: number; label: string }) {
  return (
    <div className={cn(styles.card, styles.count)}>
      <div className={styles.countIc}><Icon size={16} /></div>
      <div>
        <div className={styles.countN}><CountUp value={count} duration={1600} /></div>
        <div className={styles.countLbl}>{label}</div>
      </div>
    </div>
  );
}

export function SystemDashboard({
  h, metrics, funnel, feed,
}: {
  h: SystemHealth;
  metrics: MetricForecast[];
  funnel: FunnelStats;
  feed: AuditRow[];
}) {
  const mailS = statusOf(h.mail.minsAgo, 20, 90);
  const callS = statusOf(h.callSync.minsAgo, 45, 150);
  const aiS = statusOf(h.ai.minsAgo, 40, 240);
  const overall: Health = [mailS, callS, aiS].includes("bad") || !h.dbOk
    ? "bad"
    : [mailS, callS, aiS].includes("warn") ? "warn" : "ok";
  const S = STATUS_UI[overall];

  const byKey = Object.fromEntries(metrics.map((m) => [m.key, m]));
  const yeniHasta = byKey["yeni_hasta"], cagri = byKey["cagri"], randevu = byKey["randevu"], operasyon = byKey["operasyon"];
  const rateCagri = yeniHasta?.forecastNext ? (cagri.forecastNext / yeniHasta.forecastNext).toFixed(1) : "—";
  const rateRandevu = cagri?.forecastNext ? Math.round((randevu.forecastNext / cagri.forecastNext) * 100) : 0;

  const rootStyle = {
    "--accent": S.accent, "--accent-2": S.accent2, "--glow-a": S.glowA,
    "--pillGrad": S.pillGrad, "--pillShadow": S.pillShadow,
  } as React.CSSProperties;

  return (
    <div className={styles.root} style={rootStyle}>
      <div className={styles.atmos} />
      <div className={styles.content}>
        {/* ===== HERO ===== */}
        <section className={styles.hero}>
          <div className={styles.heroHead}>
            <div>
              <div className={styles.live}><span className={styles.dotLive} />Komuta Merkezi</div>
              <h1 className={styles.heroTitle}>Sistem Nabzı</h1>
              <p className={styles.heroSub}>
                Sunucu &amp; veri hatları <span className={styles.ok}>·</span>{" "}
                <LiveClock initial={h.nowTr} />
              </p>
            </div>
            <div className={styles.statusPill}><S.icon size={16} />{S.label}</div>
          </div>
          <div className={styles.ecgWrap}>
            <EcgCanvas color={S.accent} glowColor={`${S.accent}44`} />
            {/* Nabız çizgisinde yürüyen çantalı adam: sistem iyiyken yürür,
                sorunluyken yürüyüp yorgun oturur (renk --accent'ten). */}
            <PulseWalker status={overall} />
          </div>
          <div className={styles.ecgFoot}>
            <span className={styles.k}>UPTIME <span className={styles.v}>{uptimeText(h.app.uptimeSec)}</span></span>
            <span className={styles.k}>NODE <span className={styles.v}>{h.app.node}</span></span>
            <span className={styles.k}>BELLEK <span className={styles.v}>{h.app.memMB} MB</span></span>
          </div>
        </section>

        {/* ===== UYARILAR ===== */}
        {callS === "bad" && (
          <div className={styles.alertBox} role="alert">
            <div className={styles.alertIc}><PhoneCall size={20} /></div>
            <div className={styles.alertTx}>
              <b>Çağrı köprüsü sessiz — son çağrı {agoText(h.callSync.minsAgo)}</b>
              <p>Ofis bilgisayarında <code>AsteraKopru</code> görevini kontrol edin.</p>
            </div>
          </div>
        )}
        {mailS === "bad" && (
          <div className={styles.alertBox} role="alert">
            <div className={styles.alertIc}><Mail size={20} /></div>
            <div className={styles.alertTx}>
              <b>Mail çekme durmuş olabilir — son talep {agoText(h.mail.minsAgo)}</b>
              <p>Cron / IMAP bağlantısı kontrol edilmeli.</p>
            </div>
          </div>
        )}

        {/* ===== VİTALLER ===== */}
        <div className={styles.secHead}><h3>Sunucu Vitalleri</h3><div className={styles.line} /></div>
        <div className={styles.grid4}>
          <Vital icon={Server} state="Çalışıyor" stateTone="ok" value={uptimeText(h.app.uptimeSec)} label={`Node ${h.app.node}`} />
          <Vital icon={Cpu} state="Normal" stateTone="warn" value={String(h.app.memMB)} unit=" MB" label="Bellek (RSS)" />
          <Vital icon={Database} state={h.dbOk ? "Bağlı" : "HATA"} stateTone={h.dbOk ? "ok" : "bad"} value={String(h.dbSizeMB)} unit=" MB" label="Veritabanı Boyutu" />
          <Vital icon={Activity} state={h.dbOk ? "Sağlıklı" : "Sorun"} stateTone={h.dbOk ? "ok" : "bad"} value={h.dbOk ? "OK" : "HATA"} label="DB Bağlantısı" />
        </div>

        {/* ===== HAFTALIK İŞ AKIŞI (FUNNEL) ===== */}
        <div className={styles.secHead}><h3>Haftalık İş Akışı</h3><span className={styles.hint}>son 4 hafta ort. → gelecek hafta tahmini</span><div className={styles.line} /></div>
        <div className={cn(styles.card, styles.funnel)}>
          <FunnelStage label="Yeni Hasta" num={yeniHasta.forecastNext} forecast={yeniHasta.forecastNext} trendPct={yeniHasta.trendPct} />
          <Conn rate={`${rateCagri}×`} label="çağrı / hasta" />
          <FunnelStage label="Çağrı" num={cagri.forecastNext} forecast={cagri.forecastNext} trendPct={cagri.trendPct} tone={styles.stLead} />
          <Conn rate={`%${rateRandevu}`} label="çağrı → randevu" />
          <FunnelStage label="Randevu" num={randevu.forecastNext} forecast={randevu.forecastNext} trendPct={randevu.trendPct} />
          <Conn rate={`%${Math.round(funnel.randevuToOperasyonPct)}`} label="randevu → operasyon" />
          <FunnelStage label="Operasyon" num={operasyon.forecastNext} forecast={operasyon.forecastNext} trendPct={operasyon.trendPct} tone={styles.stOp} />
        </div>

        {/* ===== VERİ HATLARI + CANLI AKIŞ ===== */}
        <div className={styles.two}>
          <div>
            <div className={styles.secHead}><h3>Veri Hatları</h3><div className={styles.line} /></div>
            <div className={cn(styles.card)}>
              <Pipe icon={Mail} title="HubSpot Mail Çekme" sub={h.mail.extra ? `uid ${h.mail.extra}` : "IMAP"} mins={h.mail.minsAgo} status={mailS} />
              <Pipe icon={PhoneCall} title="Çağrı Köprüsü (Astera)" sub="AsteraKopru" mins={h.callSync.minsAgo} status={callS} />
              <Pipe icon={Sparkles} title="AI Özet İşleme" sub={`${h.ai.pending} bekleyen`} mins={h.ai.minsAgo} status={aiS} />
            </div>
          </div>
          <div>
            <div className={styles.secHead}><h3>Canlı Akış</h3><div className={styles.line} /></div>
            <div className={cn(styles.card, styles.feed)}>
              {feed.length === 0 ? (
                <p className={styles.hint}>Henüz işlem yok.</p>
              ) : feed.map((ev, i) => (
                <div key={ev.id} className={styles.ev}>
                  <div className={styles.evMarker}>
                    <span className={styles.evDot} style={{ background: EVENT_DOT[ev.action] ?? EVENT_DOT_DEFAULT }} />
                    {i < feed.length - 1 && <span className={styles.evLine} />}
                  </div>
                  <div className={styles.evBody}>
                    <b>{actionLabel(ev.action)}{ev.patientName ? ` · ${ev.patientName}` : ""}</b>
                    <div className={styles.t}>{ev.userName ?? "sistem"} · {agoTextDate(ev.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ===== VERİTABANI ===== */}
        <div className={styles.secHead}><h3>Veritabanı</h3><div className={styles.line} /></div>
        <div className={styles.grid5}>
          <Cell icon={Users} count={h.counts.patients} label="Hasta" />
          <Cell icon={CalendarClock} count={h.counts.appointments} label="Randevu" />
          <Cell icon={PhoneCall} count={h.counts.callLogs} label="Çağrı Kaydı" />
          <Cell icon={Inbox} count={h.counts.inquiries} label="Talep" />
          <Cell icon={UserPlus} count={h.counts.users} label="Kullanıcı" />
        </div>

        <div className={styles.foot}><span className={styles.g}>●</span> canlı izleme aktif · Avrupa Cerrahi Randevu Sistemi</div>
      </div>
    </div>
  );
}
