"use client";

import { FlaskConical, AlertTriangle, BellRing, TrendingUp, TrendingDown, ShieldCheck } from "lucide-react";
import type { NoShowRiskData, RiskRow } from "@/lib/data/no-show-risk";
import { cn } from "@/lib/utils";
import styles from "./no-show-risk-client.module.css";

const TYPE_LABEL: Record<string, string> = { randevu:"Muayene", kontrol:"Kontrol", seans:"Seans", operasyon:"Operasyon" };
const BAND_LABEL: Record<string, string> = { yuksek:"Yüksek risk", orta:"Orta risk", dusuk:"Düşük risk" };

function fmtDate(d: string) {
  const [y, m, day] = d.split("-");
  return `${day}.${m}.${y}`;
}

function Card({ r }: { r: RiskRow }) {
  return (
    <div className={cn(styles.card, styles[r.band])}>
      <div className={styles.score}>
        <span className={styles.scoreVal}>%{r.score % 1 === 0 ? r.score : r.score.toFixed(1)}</span>
        <span className={styles.scoreUnit}>risk</span>
      </div>
      <div className={styles.mid}>
        <div className={styles.pName}>
          {r.patientName ?? "Hasta"}
          <span className={cn(styles.badge, styles.bType)}>{TYPE_LABEL[r.type] ?? r.type}</span>
        </div>
        <div className={styles.pMeta}>
          {fmtDate(r.date)} · {r.time} · {r.doctorName ?? "—"}{r.treatmentName ? ` · ${r.treatmentName}` : ""}
        </div>
        <div className={styles.factors}>
          {r.factors.map((f, i) => (
            <span key={i} className={cn(styles.factor, f.impact === "up" && styles.up, f.impact === "down" && styles.down)}>
              {f.impact === "up" && <TrendingUp size={11} style={{ verticalAlign: "-1px", marginRight: 3 }} />}
              {f.impact === "down" && <TrendingDown size={11} style={{ verticalAlign: "-1px", marginRight: 3 }} />}
              {f.label}
            </span>
          ))}
        </div>
      </div>
      <div className={styles.right}>
        <span className={styles.bandLbl}>{BAND_LABEL[r.band]}</span>
        {r.recommendReminder && (
          <span className={styles.reminder}><BellRing size={13} /> Hatırlatma önerilir</span>
        )}
      </div>
    </div>
  );
}

export function NoShowRiskClient({ data }: { data: NoShowRiskData }) {
  const genAt = new Date(data.generatedAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });

  return (
    <div className={styles.root}>
      <div className={styles.atmos} />

      <div>
        <span className={styles.eyebrow}>
          <FlaskConical size={13} /> Lab · Öngörü <span className={styles.betaTag}>BETA</span>
        </span>
        <h1 className={styles.h1}>No-show Risk Skoru</h1>
        <p className={styles.sub}>
          Önümüzdeki {data.windowDays} günün bekleyen randevuları, gelmeme (no-show) olasılığına göre sıralanır.
          Skor tamamen gerçek geçmiş oranlardan hesaplanır (LLM yok) ve açıklanabilir — genel taban no-show %{data.baselines.overall}.
        </p>
        <p className={styles.genAt} style={{ marginTop: 6 }}>Hesaplandı: {genAt}</p>
      </div>

      <div className={styles.tiles}>
        <div className={styles.tile}>
          <span className={styles.accent} style={{ background: "#34e7c4" }} />
          <div className={styles.tileLbl}>Bekleyen Randevu</div>
          <div className={styles.tileVal} style={{ color: "#34e7c4" }}>{data.summary.total}</div>
          <div className={styles.tileHint}>önümüzdeki {data.windowDays} gün</div>
        </div>
        <div className={styles.tile}>
          <span className={styles.accent} style={{ background: "#ff3a57" }} />
          <div className={styles.tileLbl}>Yüksek Risk</div>
          <div className={styles.tileVal} style={{ color: "#ff6f84" }}>{data.summary.yuksek}</div>
          <div className={styles.tileHint}>≥%25 — hatırlatma önerilir</div>
        </div>
        <div className={styles.tile}>
          <span className={styles.accent} style={{ background: "#ffb84d" }} />
          <div className={styles.tileLbl}>Orta Risk</div>
          <div className={styles.tileVal} style={{ color: "#ffb84d" }}>{data.summary.orta}</div>
          <div className={styles.tileHint}>%10–25</div>
        </div>
        <div className={styles.tile}>
          <span className={styles.accent} style={{ background: "#7f93ab" }} />
          <div className={styles.tileLbl}>Düşük Risk</div>
          <div className={styles.tileVal} style={{ color: "#bccadb" }}>{data.summary.dusuk}</div>
          <div className={styles.tileHint}>&lt;%10</div>
        </div>
      </div>

      {data.rows.length === 0 ? (
        <div className={styles.empty}>Önümüzdeki {data.windowDays} günde bekleyen randevu yok.</div>
      ) : (
        <div className={styles.list}>
          {data.rows.map((r) => <Card key={r.appointmentId} r={r} />)}
        </div>
      )}

      <div className={styles.note}>
        <div className={styles.noteHead}><AlertTriangle size={14} /> Önemli</div>
        <p>
          Bu skor <b>operasyonel bir öneridir</b>, tıbbi karar değildir — yalnızca hangi hastalara öncelikli
          hatırlatma yapılabileceğini gösterir. Hesaplama şeffaftır: her faktör gerçekten ölçülmüş bir orandır,
          hiçbir sayı uydurulmaz. Otomatik mesaj gönderilmez; hatırlatma kararı insana aittir.
        </p>
      </div>
    </div>
  );
}
