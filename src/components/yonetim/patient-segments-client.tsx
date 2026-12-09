"use client";

import { FlaskConical, Users, CalendarCheck, Activity, Info } from "lucide-react";
import type { PatientSegmentData, SegmentKey } from "@/lib/data/patient-segments";
import styles from "./patient-segments-client.module.css";

const COLORS: Record<SegmentKey, string> = {
  duzenli: "#34e7c4",
  seyrek: "#5ec8ff",
  yeni: "#9585ff",
  yuksek_noshow: "#ff6f84",
  pasif: "#7f93ab",
  randevusuz: "#54657c",
};

function fmt(n: number) { return Math.round(n).toLocaleString("tr-TR"); }

export function PatientSegmentsClient({ data }: { data: PatientSegmentData }) {
  const genAt = new Date(data.generatedAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
  const maxN = Math.max(1, ...data.segments.map((s) => s.n));

  return (
    <div className={styles.root}>
      <div className={styles.atmos} />

      <div>
        <span className={styles.eyebrow}>
          <FlaskConical size={13} /> Lab · Davranış Analizi <span className={styles.betaTag}>BETA</span>
        </span>
        <h1 className={styles.h1}>Hasta Segmentasyonu</h1>
        <p className={styles.sub}>
          Hastalar, randevu davranışlarına göre <b>şeffaf kurallarla</b> gruplanır (kara-kutu değil).
          Her segmentin eşiği ve gerçek davranış ortalamaları aşağıda — tıbbi değil, operasyonel bir analizdir.
        </p>
        <p className={styles.genAt}>Hesaplandı: {genAt}</p>
      </div>

      <div className={styles.tiles}>
        <div className={styles.tile}>
          <span className={styles.accent} style={{ background: "#9585ff" }} />
          <div className={styles.tileLbl}>Toplam Kayıtlı Hasta</div>
          <div className={styles.tileVal} style={{ color: "#9585ff" }}>{fmt(data.totalPatients)}</div>
          <div className={styles.tileHint}>tüm veritabanı</div>
        </div>
        <div className={styles.tile}>
          <span className={styles.accent} style={{ background: "#34e7c4" }} />
          <div className={styles.tileLbl}>Randevu Geçmişi Olan</div>
          <div className={styles.tileVal} style={{ color: "#34e7c4" }}>{fmt(data.withAppointments)}</div>
          <div className={styles.tileHint}>en az 1 randevu almış</div>
        </div>
        <div className={styles.tile}>
          <span className={styles.accent} style={{ background: "#5ec8ff" }} />
          <div className={styles.tileLbl}>Aktif Popülasyon</div>
          <div className={styles.tileVal} style={{ color: "#5ec8ff" }}>{fmt(data.activePopulation)}</div>
          <div className={styles.tileHint}>son 1 yılda hareketli (pasif hariç)</div>
        </div>
      </div>

      <div className={styles.cards}>
        {data.segments.map((s) => {
          const color = COLORS[s.key];
          return (
            <div key={s.key} className={styles.card}>
              <div className={styles.cardTop}>
                <div>
                  <div className={styles.cName} style={{ color }}>{s.label}</div>
                  <div className={styles.cRule}>Kural: {s.rule}</div>
                </div>
                <div className={styles.cCount}>
                  <div className={styles.cN} style={{ color }}>{fmt(s.n)}</div>
                  <div className={styles.cPct}>
                    tümünün %{s.pctAll}{s.pctActive > 0 ? ` · aktifin %${s.pctActive}` : ""}
                  </div>
                </div>
              </div>
              <div className={styles.bar}>
                <div className={styles.barFill} style={{ width: `${(s.n / maxN) * 100}%`, background: color }} />
              </div>
              <div className={styles.stats}>
                <div className={styles.stat}><span className={styles.sVal}>{s.avgResolved}</span><span className={styles.sLbl}>ort. randevu</span></div>
                <div className={styles.stat}><span className={styles.sVal}>{s.avgCame}</span><span className={styles.sLbl}>ort. gelme</span></div>
                <div className={styles.stat}><span className={styles.sVal}>%{s.segNoShowRate}</span><span className={styles.sLbl}>no-show oranı</span></div>
                <div className={styles.stat}><span className={styles.sVal}>{s.avgNoShow}</span><span className={styles.sLbl}>ort. no-show sayısı</span></div>
                <div className={styles.stat}><span className={styles.sVal}>{s.avgCancelled}</span><span className={styles.sLbl}>ort. iptal</span></div>
              </div>
            </div>
          );
        })}
      </div>

      <div className={styles.note}>
        <div className={styles.noteHead}><Info size={14} /> Segmentler nasıl tanımlandı?</div>
        <p>
          Segmentler istatistiksel eşiklerle (yukarıda her kartta "Kural" olarak yazılı) belirlenir — bir AI kendi
          kafasına göre isim/anlam atamaz. "Randevusuz kayıt" çoğunlukla lead veya eski içe aktarımlardır. Rakamların
          hepsi canlı veritabanından hesaplanır; uydurma yoktur.
        </p>
      </div>
    </div>
  );
}
