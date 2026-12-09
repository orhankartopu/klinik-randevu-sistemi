"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  FlaskConical, Phone, CheckCircle2, XCircle, PhoneOff, Layers,
  Sparkles, Loader2, ShieldAlert, TrendingDown, MessageSquareWarning, Lightbulb, Users,
} from "lucide-react";
import type { CallInsightsView } from "@/lib/data/call-insights";
import { runCallInsights } from "@/lib/actions/call-insights";
import styles from "./call-insights-client.module.css";

function fmt(n: number) { return Math.round(n).toLocaleString("tr-TR"); }

export function CallInsightsClient({ data }: { data: CallInsightsView }) {
  const { metrics, report } = data;
  const [pending, start] = useTransition();
  const router = useRouter();

  const generate = () => {
    start(async () => {
      const res = await runCallInsights();
      if (res?.error) toast.error(res.error);
      else { toast.success("Çağrı içgörü raporu üretildi."); router.refresh(); }
    });
  };

  const maxT = Math.max(1, ...metrics.treatments.map((t) => t.count));
  const stamp = report ? new Date(report.createdAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" }) : null;

  return (
    <div className={styles.root}>
      <div className={styles.atmos} />

      <div>
        <span className={styles.eyebrow}><FlaskConical size={13} /> Lab · Çağrı Analizi <span className={styles.betaTag}>BETA</span></span>
        <h1 className={styles.h1}>Çağrı İçgörüleri</h1>
        <p className={styles.sub}>
          AI ile yazıya dökülüp analiz edilen gerçek çağrılardan toplu içgörü. Sayımlar deterministik
          (uydurma yok); metin içgörüleri Claude sentezi. Toplam {fmt(metrics.totalAnalyzed)} analiz edilmiş çağrı.
        </p>
      </div>

      {/* Deterministik sonuç kartları */}
      <div className={styles.tiles}>
        <div className={styles.tile}><span className={styles.accent} style={{ background: "#34e7c4" }} />
          <div className={styles.tileLbl}>Randevu Oldu</div>
          <div className={styles.tileVal} style={{ color: "#34e7c4" }}>{fmt(metrics.outcome.booked)}</div>
          <div className={styles.tileHint}>çağrı randevuya döndü</div>
        </div>
        <div className={styles.tile}><span className={styles.accent} style={{ background: "#ff3a57" }} />
          <div className={styles.tileLbl}>Kararsız / Kayıp</div>
          <div className={styles.tileVal} style={{ color: "#ff6f84" }}>{fmt(metrics.outcome.lost)}</div>
          <div className={styles.tileHint}>"düşüneceğim / arayacağım"</div>
        </div>
        <div className={styles.tile}><span className={styles.accent} style={{ background: "#ffb84d" }} />
          <div className={styles.tileLbl}>İptal</div>
          <div className={styles.tileVal} style={{ color: "#ffb84d" }}>{fmt(metrics.outcome.cancelled)}</div>
          <div className={styles.tileHint}>randevu iptali</div>
        </div>
        <div className={styles.tile}><span className={styles.accent} style={{ background: "#7f93ab" }} />
          <div className={styles.tileLbl}>Çöp Çağrı</div>
          <div className={styles.tileVal} style={{ color: "#bccadb" }}>{fmt(metrics.outcome.junk)}</div>
          <div className={styles.tileHint}>bekleme/konuşma yok</div>
        </div>
      </div>

      <div className={styles.grid2}>
        {/* Talep temaları */}
        <div className={styles.panel}>
          <div className={styles.panelHead}><Layers size={15} /> Talep — En Çok Sorulan Tedaviler</div>
          <div className={styles.bars}>
            {metrics.treatments.map((t) => (
              <div key={t.key} className={styles.barRow}>
                <span className={styles.barLbl}>{t.label}</span>
                <div className={styles.barTrack}><div className={styles.barFill} style={{ width: `${(t.count / maxT) * 100}%` }} /></div>
                <span className={styles.barVal}>{fmt(t.count)}</span>
              </div>
            ))}
          </div>
          <p className={styles.tileHint} style={{ marginTop: 12 }}>
            Fiyat konuşulan: {fmt(metrics.priceSignal.priceMentioned)} · "muayene sonrası belirlenir": {fmt(metrics.priceSignal.priceDeferred)}
          </p>
        </div>

        {/* Temsilci karnesi */}
        <div className={styles.panel}>
          <div className={styles.panelHead}><Users size={15} /> Temsilci (Hat) Karnesi · kapatma oranı</div>
          {metrics.agents.length === 0 ? <div className={styles.empty}>Yeterli veri yok.</div> : (
            <div>
              {metrics.agents.map((a) => (
                <div key={a.agent} className={styles.agentRow}>
                  <span className={styles.agentName}>{a.agent}</span>
                  <span className={`${styles.agentRate} ${a.bookRate >= 30 ? styles.hi : a.bookRate >= 20 ? styles.mid : styles.lo}`}>%{a.bookRate}</span>
                  <span className={styles.agentMeta}>{fmt(a.booked)}/{fmt(a.total)}</span>
                </div>
              ))}
              <p className={styles.tileHint} style={{ marginTop: 10 }}>
                Not: hat = paylaşılan masa, kişi değil. Satış-dışı (kontrol/iptal) çağrılar oranı düşürebilir.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* AI sentez raporu */}
      <div className={styles.aiWrap}>
        <div className={styles.aiTop}>
          <span className={styles.aiTitle}><Sparkles size={17} /> AI Sentezi — İtirazlar, Kayıp Nedenleri, Öneriler</span>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {stamp && <span className={styles.stamp}>Son: {stamp}</span>}
            <button className={styles.genBtn} onClick={generate} disabled={pending}>
              {pending ? <><Loader2 size={15} className={styles.spin} /> Üretiliyor…</> : <><Sparkles size={15} /> {report ? "Yeniden Üret" : "Oluştur"}</>}
            </button>
          </div>
        </div>

        {!report ? (
          <div className={styles.empty}>
            Henüz AI sentezi üretilmedi. <b>Oluştur</b>'a bas — {fmt(metrics.totalAnalyzed)} çağrı özetinden
            en sık itirazları, kayıp nedenlerini ve önerileri çıkarır (kişisel veriler maskeli).
          </div>
        ) : (
          <>
            <p className={styles.overview}>{report.overview}</p>
            <div className={styles.rgrid}>
              <div className={styles.rsec}>
                <div className={`${styles.rsecH} ${styles.obj}`}><MessageSquareWarning size={13} /> En Sık İtirazlar</div>
                <ul>{report.topObjections.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
              <div className={styles.rsec}>
                <div className={`${styles.rsecH} ${styles.loss}`}><TrendingDown size={13} /> Kayıp Nedenleri</div>
                <ul>{report.lossReasons.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
              <div className={styles.rsec}>
                <div className={`${styles.rsecH} ${styles.demand}`}><Layers size={13} /> Talep Temaları</div>
                <ul>{report.demandThemes.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
              <div className={styles.rsec}>
                <div className={`${styles.rsecH} ${styles.rep}`}><Users size={13} /> Temsilci Gözlemleri</div>
                <ul>{report.repObservations.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
              <div className={styles.rsec} style={{ gridColumn: "1 / -1" }}>
                <div className={`${styles.rsecH} ${styles.rec}`}><Lightbulb size={13} /> Öneriler</div>
                <ul>{report.recommendations.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
