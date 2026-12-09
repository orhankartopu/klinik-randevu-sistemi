"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { TvDashData } from "@/lib/data/tv-dash";

/**
 * TV Reklam Panosu — sürekli açık ekran için tam-ekran koyu pano.
 * Kullanım: /tv?t=<TV_DASH_TOKEN>  (token /api/tv'yi açar; sayfa public'tir,
 * veri token'sız gelmez). 15 sn'de bir kendini yeniler; saat canlıdır.
 * Google Ads verisi Ads Script kadansında (saatlik) gelir, CRM sayaçları
 * gerçek zamanlıdır. Artışlarda KPI yanında ▲ rozeti + kart parlaması, yeni
 * dönüşüm/hasta/işlemde zil sesi çalar (tarayıcı autoplay kısıtı yüzünden ses
 * ilk tıklamayla açılır — 🔊 düğmesi).
 */

const REFRESH_MS = 15_000;
const FLASH_TTL_MS = 90_000; // ▲ rozeti bu süre görünür kalır

const fmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const tl = (v: number) => `${fmt.format(Math.round(v))} ₺`;

const C = {
  bg: "#070d16",
  panel: "#0d1626",
  panelBorder: "#1b2a44",
  text: "#e8eefb",
  dim: "#7d8fae",
  green: "#34d399",
  amber: "#fbbf24",
  red: "#f87171",
  blue: "#60a5fa",
  bar: "#2563eb",
  line: "#34d399",
};

/* iOS "Liquid Glass" biçim dili — RENK PALETİ DEĞİŞMEZ: aynı panel renginin
   yarı saydamı + arka plan bulanıklığı + üst kenar ışığı (C.text'in düşük alfası)
   + yumuşak katmanlı gölge + iri sürekli köşe. */
// Cam gövdesi: yarı saydam panel rengi + üstten süzülen ışık yansıması (sheen).
// Tüm ışıklar C.text/C.panel'in alfaları — palet değişmez.
const GLASS_BG =
  "linear-gradient(160deg, rgba(232, 238, 251, 0.07), rgba(232, 238, 251, 0.02) 38%, rgba(232, 238, 251, 0) 62%), rgba(13, 22, 38, 0.34)";
const EDGE_LIGHT = "rgba(232, 238, 251, 0.16)"; // üst kenar ışığı
const GLASS_SHADOW = `inset 0 1px 0 ${EDGE_LIGHT}, inset 0 -1px 0 rgba(0, 0, 0, 0.3), inset 0 0 0 0.5px rgba(232, 238, 251, 0.05), 0 14px 44px rgba(0, 0, 0, 0.55)`;
const glass = (radius: number): CSSProperties => ({
  background: GLASS_BG,
  backdropFilter: "blur(32px) saturate(175%)",
  WebkitBackdropFilter: "blur(32px) saturate(175%)",
  border: `1px solid ${C.panelBorder}`,
  borderRadius: radius,
  boxShadow: GLASS_SHADOW,
});

/* ---------------- yardımcı hook'lar ---------------- */

/**
 * Dar ekran (telefon / dikey tablet): TV'nin vmin tipografisi telefonda
 * okunamayacak kadar küçülür → px boyutlara ve sarmalanan 2'li kart düzenine geç.
 * İlk render masaüstü varsayar (SSR ile uyum), mount'ta gerçek genişliğe oturur.
 */
function useIsMobile() {
  const [m, setM] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 820px)");
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

/** Saat: iki nokta her saniye yumuşakça yanıp söner (canlılık mikro-detayı). */
function TvClock({ d }: { d: Date }) {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    <span>
      {p(d.getHours())}
      <span className="tv-colon">:</span>
      {p(d.getMinutes())}
      <span className="tv-colon">:</span>
      {p(d.getSeconds())}
    </span>
  );
}

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * Odometre: biçimlenmiş sayının her rakamı 0-9 sütunu olarak durur; değer
 * değişince sütun dikey kayarak yeni rakama döner (iOS/havaalanı panosu hissi).
 * Kimlikler SAĞDAN indekslenir ki basamak sayısı artınca soldan eklensin,
 * mevcut basamaklar kimliğini koruyup yerinde dönsün. Rakam-dışı karakterler
 * (nokta, ₺, boşluk) aynı 1em kutu düzeninde sabit durur.
 */
function Odometer({ text }: { text: string }) {
  const chars = Array.from(text);
  const L = chars.length;
  const cell: CSSProperties = { height: "1em", lineHeight: "1em", display: "block" };
  return (
    <span style={{ display: "inline-flex", verticalAlign: "baseline" }}>
      {chars.map((ch, i) => {
        const key = `p${L - i}`;
        if (!/[0-9]/.test(ch)) {
          return (
            <span key={`${key}-${ch}`} style={{ display: "inline-block", height: "1em", lineHeight: "1em" }}>
              {ch === " " ? " " : ch}
            </span>
          );
        }
        return (
          <span key={key} style={{ display: "inline-block", height: "1em", overflow: "hidden" }}>
            <span
              style={{
                display: "block",
                transform: `translateY(${-Number(ch)}em)`,
                transition: "transform 0.9s cubic-bezier(0.2, 0.75, 0.25, 1)",
                willChange: "transform",
              }}
            >
              {["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => (
                <span key={n} style={cell}>{n}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/* ---------------- ses (WebAudio zil) ---------------- */

function useChime() {
  const ctxRef = useRef<AudioContext | null>(null);
  const [ready, setReady] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    try {
      setMuted(localStorage.getItem("tv_muted") === "1");
    } catch { /* yok say */ }
  }, []);

  const ensure = useCallback(() => {
    try {
      type W = Window & { webkitAudioContext?: typeof AudioContext };
      const AC = window.AudioContext ?? (window as W).webkitAudioContext;
      if (!AC) return null;
      if (!ctxRef.current) ctxRef.current = new AC();
      if (ctxRef.current.state === "suspended") void ctxRef.current.resume();
      setReady(ctxRef.current.state === "running");
      return ctxRef.current;
    } catch {
      return null;
    }
  }, []);

  // Herhangi bir tıklama/tuş sesi açar (autoplay kısıtı tek jestle kalkar).
  useEffect(() => {
    const unlock = () => {
      const ctx = ensure();
      if (ctx && ctx.state === "running") setReady(true);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [ensure]);

  const play = useCallback(
    (kind: "ding" | "op") => {
      if (muted) return;
      const ctx = ensure();
      if (!ctx || ctx.state !== "running") return;
      const notes = kind === "op" ? [523.25, 659.25, 783.99] : [880, 1318.5];
      const t0 = ctx.currentTime + 0.02;
      notes.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = f;
        const start = t0 + i * 0.16;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(0.35, start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
        osc.connect(g).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 1);
      });
    },
    [ensure, muted],
  );

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      try {
        localStorage.setItem("tv_muted", next ? "1" : "0");
      } catch { /* yok say */ }
      if (!next) ensure();
      return next;
    });
  }, [ensure]);

  return { play, ready, muted, toggleMute, ensure };
}

/* ---------------- ▲/▼ rozetleri ---------------- */

type Flash = { dir: "up" | "down"; amount: number; tone: "good" | "bad" | "info"; ts: number };

function flashColor(f: Flash) {
  return f.tone === "good" ? C.green : f.tone === "bad" ? C.red : C.blue;
}

function DeltaBadge({ flash, format, m }: { flash: Flash; format: (n: number) => string; m: boolean }) {
  return (
    <span
      className="tv-delta"
      style={{
        color: flashColor(flash),
        fontSize: m ? "11px" : "1.6vmin",
        fontWeight: 700,
        whiteSpace: "nowrap",
        fontFamily: "var(--font-mono-vitals), ui-monospace, monospace",
      }}
    >
      {flash.dir === "up" ? "▲" : "▼"} {flash.dir === "up" ? "+" : "−"}{format(Math.abs(flash.amount))}
    </span>
  );
}

function Kpi({ label, num, format, sub, accent, big, flash, m, spark }: {
  label: string;
  num: number | null;
  format: (n: number) => string;
  sub?: string;
  accent?: string;
  big?: boolean;
  flash?: Flash | null;
  m: boolean;
  /** Sağ altta silik mini-eğri (son günlerin seyri) */
  spark?: number[];
}) {
  const glow = flash ? flashColor(flash) : null;
  // Yeni artışta iOS yay animasyonu: rozetin geldiği ilk ~saniyede kart hafifçe
  // büyüyüp yerine oturur (yalnız o pencerede animation property'si takılıdır).
  const springing = flash ? Date.now() - flash.ts < 900 : false;
  return (
    <div
      className={flash ? "tv-glow" : undefined}
      style={{
        ...glass(m ? 16 : 20),
        ...(springing ? { animation: "tvSpring 0.7s cubic-bezier(0.3, 1.4, 0.4, 1)" } : {}),
        border: `1px solid ${glow ? `${glow}66` : C.panelBorder}`,
        padding: m ? "9px 14px" : "1.1vmin 1.7vmin",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        minWidth: 0,
        flex: m ? "1 1 42%" : 1,
        ["--glow" as string]: glow ?? "transparent",
        transition: "border-color 0.4s",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {spark && spark.length > 1 ? (
        <svg
          viewBox="0 0 100 28"
          preserveAspectRatio="none"
          style={{
            position: "absolute", right: m ? 10 : "1.2vmin", bottom: m ? 6 : "0.8vmin",
            width: m ? 54 : "7vmin", height: m ? 16 : "2.1vmin",
            opacity: 0.4, pointerEvents: "none",
          }}
        >
          <polyline
            points={(() => {
              const mn = Math.min(...spark), mx = Math.max(...spark);
              const rng = mx - mn || 1;
              return spark
                .map((v, i) => `${(i * 100) / (spark.length - 1)},${27 - ((v - mn) / rng) * 24}`)
                .join(" ");
            })()}
            fill="none" stroke={accent ?? C.dim} strokeWidth={2.5}
            strokeLinejoin="round" strokeLinecap="round"
          />
        </svg>
      ) : null}
      <div style={{ display: "flex", alignItems: "center", minWidth: 0 }}>
        <span style={{ color: C.dim, fontSize: m ? "10px" : "1.5vmin", letterSpacing: "0.12em", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {label}
        </span>
        {flash ? (
          <span style={{ marginLeft: "auto", paddingLeft: m ? "6px" : "0.6vmin" }}>
            <DeltaBadge flash={flash} format={format} m={m} />
          </span>
        ) : null}
      </div>
      <div
        style={{
          color: accent ?? C.text,
          fontWeight: 700,
          lineHeight: 1.08,
          fontSize: m ? (big ? "23px" : "18px") : big ? "min(4.6vmin, 2.1vw)" : "min(3.2vmin, 1.6vw)",
          letterSpacing: "-0.02em",
          fontFamily: "var(--font-mono-vitals), ui-monospace, monospace",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {num == null ? "—" : <Odometer text={format(num)} />}
      </div>
      {sub ? <div style={{ color: C.dim, fontSize: m ? "10px" : "1.4vmin", marginTop: m ? "2px" : "0.3vmin" }}>{sub}</div> : null}
    </div>
  );
}

/* ---------------- gözlem odası krokisi ---------------- */

// Yerleşim, yönetimdeki Gözlem Odası ekranıyla AYNI (kullanıcı onaylı kroki):
// components/yonetim/gozlem-odasi-client.tsx POS/ELEV değerlerinin kopyası.
const KROKI_POS: Record<number, { top: number; left: number; w: number; h: number }> = {
  1: { top: 9, left: 74, w: 19, h: 20 },
  2: { top: 40, left: 74, w: 19, h: 20 },
  3: { top: 71, left: 74, w: 19, h: 20 },
  4: { top: 6, left: 38, w: 11, h: 12 },
  5: { top: 6, left: 51, w: 11, h: 12 },
  6: { top: 9, left: 7, w: 19, h: 20 },
  7: { top: 40, left: 7, w: 19, h: 20 },
  8: { top: 71, left: 7, w: 19, h: 20 },
};
const KROKI_ELEV = { top: 22, left: 37, w: 26, h: 32 };
// Hasta alınmayan odalar (bekleme odası) — yönetim ekranındaki WAITING setiyle aynı:
// nötr görünür, boş/dolu sayımına girmez.
const KROKI_WAITING = new Set<number>([6]);
const krokiPct = (p: { top: number; left: number; w: number; h: number }): CSSProperties => ({
  top: `${p.top}%`, left: `${p.left}%`, width: `${p.w}%`, height: `${p.h}%`,
});

function Kroki({ wards, m }: { wards: TvDashData["wards"]; m: boolean }) {
  const active = wards.filter((w) => !KROKI_WAITING.has(w.id));
  const busy = active.filter((w) => w.status === "dolu").length;
  return (
    <div
      style={{
        ...glass(m ? 16 : 20),
        flex: m ? "0 0 auto" : 0.8, padding: m ? "10px 14px" : "1.2vmin 1.5vmin",
        display: "flex", flexDirection: "column", minWidth: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: m ? "8px" : "1vmin", marginBottom: m ? "6px" : "0.6vmin" }}>
        <span style={{ color: C.dim, fontSize: m ? "10px" : "1.5vmin", letterSpacing: "0.12em", fontWeight: 600 }}>
          GÖZLEM ODASI · KAT PLANI
        </span>
        <span style={{ marginLeft: "auto", fontSize: m ? "10px" : "1.4vmin", fontWeight: 700, color: C.green }}>
          {active.length - busy} boş
        </span>
        <span style={{ fontSize: m ? "10px" : "1.4vmin", fontWeight: 700, color: C.red }}>{busy} dolu</span>
      </div>
      <div
        style={{
          position: "relative", flex: 1, minHeight: m ? 230 : 0,
          borderRadius: m ? 10 : 12, overflow: "hidden",
          border: `1px solid ${C.panelBorder}`,
          background: `linear-gradient(${C.panelBorder}59 1px, transparent 1px) 0 0 / 34px 34px, linear-gradient(90deg, ${C.panelBorder}59 1px, transparent 1px) 0 0 / 34px 34px, rgba(13, 22, 38, 0.35)`,
        }}
      >
        {/* Asansör */}
        <div
          style={{
            position: "absolute", ...krokiPct(KROKI_ELEV), borderRadius: 10,
            border: `1.5px dashed ${C.dim}66`,
            background: `repeating-linear-gradient(45deg, ${C.dim}14, ${C.dim}14 9px, transparent 9px, transparent 18px)`,
            display: "flex", alignItems: "center", justifyContent: "center",
            color: C.dim, fontSize: m ? "10px" : "1.3vmin", fontWeight: 700, letterSpacing: "0.06em",
          }}
        >
          Asansör
        </div>
        {/* Odalar */}
        {wards.map((w) => {
          const p = KROKI_POS[w.id];
          if (!p) return null;
          // Bekleme odası: yönetim ekranındaki gibi nötr, durum yazmaz
          if (KROKI_WAITING.has(w.id)) {
            return (
              <div
                key={w.id}
                style={{
                  position: "absolute", ...krokiPct(p), borderRadius: m ? 8 : 10,
                  background: `${C.dim}14`, boxShadow: `inset 0 0 0 1.5px ${C.dim}44`,
                  display: "flex", flexDirection: "column", alignItems: "center",
                  justifyContent: "center", gap: "0.3vmin", minWidth: 0,
                }}
              >
                <span style={{ fontSize: m ? "10px" : "1.35vmin", fontWeight: 800, color: C.text, whiteSpace: "nowrap" }}>
                  Bekleme
                </span>
                <span style={{ fontSize: m ? "8px" : "1vmin", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: C.dim, whiteSpace: "nowrap" }}>
                  Hasta alınmaz
                </span>
              </div>
            );
          }
          const isBusy = w.status === "dolu";
          const col = isBusy ? C.red : C.green;
          const num = w.name.match(/(\d+)\s*$/)?.[1] ?? String(w.id);
          // Dolu odada geçen süre (updated_at TR-naive, TV de TR saatinde)
          let elapsed: string | null = null;
          if (isBusy && w.updatedHm) {
            const [hh, mm] = w.updatedHm.split(":").map(Number);
            const now = new Date();
            const mins = now.getHours() * 60 + now.getMinutes() - (hh * 60 + mm);
            if (mins >= 0 && mins < 720) elapsed = mins < 60 ? `${mins} dk` : `${Math.floor(mins / 60)} sa ${mins % 60} dk`;
          }
          if (p.h < 15) elapsed = null; // küçük odalara (4-5) süre sığmıyor
          // Kapı işareti: odanın koridora bakan kenarı
          const doorStyle: CSSProperties =
            w.id >= 6
              ? { right: -2, top: "35%", width: 4, height: "30%" }
              : w.id <= 3
                ? { left: -2, top: "35%", width: 4, height: "30%" }
                : { bottom: -2, left: "35%", height: 4, width: "30%" };
          return (
            <div
              key={w.id}
              style={{
                position: "absolute", ...krokiPct(p), borderRadius: m ? 8 : 10,
                background: `${col}1f`, boxShadow: `inset 0 0 0 1.5px ${col}88`,
                display: "flex", flexDirection: "column", alignItems: "center",
                justifyContent: "center", gap: "0.3vmin", minWidth: 0,
              }}
            >
              <span style={{ position: "absolute", top: m ? 3 : "0.4vmin", left: m ? 6 : "0.7vmin", fontSize: m ? "8px" : "1vmin", fontWeight: 800, color: `${C.dim}cc` }}>
                {num}
              </span>
              <span style={{ position: "absolute", ...doorStyle, borderRadius: 3, background: `${C.text}40` }} />
              <span style={{ fontSize: m ? "10px" : "1.35vmin", fontWeight: 800, color: C.text, whiteSpace: "nowrap" }}>
                {w.name.replace(/\s*\d+\s*$/, "").trim() || "Oda"}
              </span>
              <span
                style={{
                  fontSize: m ? "8.5px" : "1.1vmin", fontWeight: 800, letterSpacing: "0.08em",
                  textTransform: "uppercase", color: col, whiteSpace: "nowrap",
                  display: "flex", alignItems: "center", gap: m ? "4px" : "0.4vmin",
                }}
              >
                <span
                  className={isBusy ? "tv-dot" : undefined}
                  style={{
                    width: m ? "5px" : "0.7vmin", height: m ? "5px" : "0.7vmin",
                    borderRadius: "50%", background: col,
                    boxShadow: isBusy ? `0 0 0.6vmin ${col}` : "none",
                  }}
                />
                {isBusy ? "Dolu" : "Boş"}
                {elapsed ? <span style={{ color: `${col}cc`, fontWeight: 700, textTransform: "none", letterSpacing: 0 }}>· {elapsed}</span> : null}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- grafik ---------------- */

function Chart({ daily }: { daily: TvDashData["daily"] }) {
  const W = 1000, H = 260, padB = 26, padT = 14;
  const n = daily.length;
  if (!n) return null;
  const maxCost = Math.max(...daily.map((d) => d.cost), 1);
  const maxConv = Math.max(...daily.map((d) => d.conversions), 1);
  const bw = W / n;
  const yCost = (v: number) => H - padB - (v / maxCost) * (H - padB - padT);
  const yConv = (v: number) => H - padB - (v / maxConv) * (H - padB - padT);
  const linePts = daily.map((d, i) => `${i * bw + bw / 2},${yConv(d.conversions)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "100%", display: "block" }} preserveAspectRatio="none">
      {[0.25, 0.5, 0.75].map((f) => {
        const y = padT + (H - padB - padT) * f;
        return <line key={f} x1={0} x2={W} y1={y} y2={y} stroke={C.panelBorder} strokeWidth={1} opacity={0.55} />;
      })}
      {daily.map((d, i) => (
        <rect
          key={d.date}
          x={i * bw + bw * 0.14} y={yCost(d.cost)}
          width={bw * 0.72} height={Math.max(1, H - padB - yCost(d.cost))}
          rx={3} fill={C.bar} opacity={i === n - 1 ? 1 : 0.8}
        />
      ))}
      <polyline points={linePts} fill="none" stroke={C.line} strokeWidth={3.5}
        strokeLinejoin="round" strokeLinecap="round" />
      {daily.map((d, i) => (
        <circle key={d.date} cx={i * bw + bw / 2} cy={yConv(d.conversions)} r={i === n - 1 ? 6 : 4} fill={C.line}>
          {i === n - 1 ? <animate attributeName="opacity" values="1;0.35;1" dur="2s" repeatCount="indefinite" /> : null}
        </circle>
      ))}
      {daily.map((d, i) =>
        n <= 16 || i % Math.ceil(n / 15) === 0 ? (
          <text key={d.date} x={i * bw + bw / 2} y={H - 8} textAnchor="middle"
            fontSize={11} fill={C.dim}>
            {d.date.slice(8, 10)}.{d.date.slice(5, 7)}
          </text>
        ) : null,
      )}
    </svg>
  );
}

/* ---------------- ana sayfa ---------------- */

type FlashMap = Record<string, Flash>;

export default function TvPage() {
  const [data, setData] = useState<TvDashData | null>(null);
  const [online, setOnline] = useState(true);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [flashes, setFlashes] = useState<FlashMap>({});
  // Kenar ışık dalgası: zil ile senkron, ts değişince animasyon yeniden oynar.
  const [wave, setWave] = useState<{ kind: "ding" | "op"; ts: number } | null>(null);
  const tokenRef = useRef<string>("");
  const prevRef = useRef<TvDashData | null>(null);
  // Şerit "YENİ" vurgusu: olay ilk ne zaman görüldü (0 = ilk yüklemeden, asla yeni sayılmaz).
  const seenEventsRef = useRef<Map<string, number>>(new Map());
  const clock = useClock();
  const m = useIsMobile();
  const { play, ready, muted, toggleMute, ensure } = useChime();

  // Sık kullanılan responsive boyutlar (m = dar ekran).
  const GAP = m ? "10px" : "1.2vmin";
  const pillStyle = (color: string): CSSProperties => ({
    fontSize: m ? "10px" : "1.5vmin", fontWeight: 700, letterSpacing: "0.08em",
    color, border: `1px solid ${color}44`, background: `${color}14`,
    backdropFilter: "blur(14px) saturate(150%)",
    WebkitBackdropFilter: "blur(14px) saturate(150%)",
    boxShadow: `inset 0 1px 0 ${EDGE_LIGHT}`,
    borderRadius: 999, padding: m ? "4px 11px" : "0.55vmin 1.3vmin", whiteSpace: "nowrap",
  });

  const applyDeltas = useCallback(
    (prev: TvDashData | null, next: TvDashData) => {
      // Gün değişince sayaçlar sıfırlanır — o geçişte rozet/ses üretme.
      if (!prev || prev.todayIst !== next.todayIst) return;
      const now = Date.now();
      const add: FlashMap = {};
      const check = (id: string, from: number, to: number, tone: Flash["tone"], goodDown = false) => {
        const diff = to - from;
        if (Math.abs(diff) < 0.005) return;
        const dir: Flash["dir"] = diff > 0 ? "up" : "down";
        let t = tone;
        if (goodDown) t = dir === "down" ? "good" : "bad"; // maliyetlerde düşüş iyidir
        add[id] = { dir, amount: diff, tone: t, ts: now };
      };

      const pAds = prev.today, nAds = next.today;
      if (pAds && nAds) {
        check("spend", pAds.cost, nAds.cost, "info");
        check("conv", pAds.conversions, nAds.conversions, "good");
        check("clicks", pAds.clicks, nAds.clicks, "info");
        const pCpa = pAds.conversions > 0 ? pAds.cost / pAds.conversions : 0;
        const nCpa = nAds.conversions > 0 ? nAds.cost / nAds.conversions : 0;
        if (pCpa && nCpa) check("cpa", pCpa, nCpa, "info", true);
        const pCpc = pAds.clicks > 0 ? pAds.cost / pAds.clicks : 0;
        const nCpc = nAds.clicks > 0 ? nAds.cost / nAds.clicks : 0;
        if (pCpc && nCpc) check("cpc", pCpc, nCpc, "info", true);
      }
      check("monthSpend", prev.month.cost, next.month.cost, "info");
      check("monthConv", prev.month.conversions, next.month.conversions, "good");
      check("leads", prev.crm.leadsToday, next.crm.leadsToday, "good");
      check("islem", prev.crm.appointmentsToday, next.crm.appointmentsToday, "good");
      check("ops", prev.crm.operationsToday, next.crm.operationsToday, "good");

      if (Object.keys(add).length) {
        setFlashes((f) => ({ ...f, ...add }));
        const opUp = add.ops?.dir === "up";
        const goodUp = ["conv", "leads", "islem"].some((k) => add[k]?.dir === "up" && add[k]?.tone === "good");
        if (opUp) {
          play("op");
          setWave({ kind: "op", ts: now });
        } else if (goodUp) {
          play("ding");
          setWave({ kind: "ding", ts: now });
        }
      }
    },
    [play],
  );

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/tv?t=${encodeURIComponent(tokenRef.current)}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const next = (await res.json()) as TvDashData;
      applyDeltas(prevRef.current, next);
      // Şerit olayları: ilk yüklemedekiler "yeni" sayılmaz (ts=0), sonradan
      // belirenler görüldüğü anla işaretlenir ve 30 sn "YENİ" rozetiyle akar.
      const seen = seenEventsRef.current;
      const firstLoad = prevRef.current == null;
      for (const e of next.events) {
        const k = `${e.time}|${e.label}`;
        if (!seen.has(k)) seen.set(k, firstLoad ? 0 : Date.now());
      }
      if (seen.size > 300) {
        const cutoff = Date.now() - 3600_000;
        for (const [k, t] of seen) if (t !== 0 && t < cutoff) seen.delete(k);
      }
      prevRef.current = next;
      setData(next);
      setOnline(true);
      setFetchedAt(new Date());
    } catch {
      setOnline(false);
    }
  }, [applyDeltas]);

  useEffect(() => {
    tokenRef.current = new URLSearchParams(window.location.search).get("t") ?? "";
    void load();
    const id = setInterval(() => void load(), REFRESH_MS);
    const onVis = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);

  // Dalga overlay'ini animasyon bittikten sonra DOM'dan kaldır.
  useEffect(() => {
    if (!wave) return;
    const id = setTimeout(() => setWave(null), 4200);
    return () => clearTimeout(id);
  }, [wave]);

  // Süresi dolan rozetleri temizle (saat her sn render ettiği için ucuz kontrol).
  useEffect(() => {
    const id = setInterval(() => {
      setFlashes((f) => {
        const now = Date.now();
        const kept = Object.entries(f).filter(([, v]) => now - v.ts < FLASH_TTL_MS);
        return kept.length === Object.keys(f).length ? f : Object.fromEntries(kept);
      });
    }, 5000);
    return () => clearInterval(id);
  }, []);

  const ads = data?.today ?? data?.lastDay ?? null;
  const usingToday = Boolean(data?.today);

  // Kıyas: dün ve geçen haftanın aynı günü (günlük seriden türetilir).
  const addDays = (d: string, n: number) => {
    const t = new Date(`${d}T12:00:00`);
    t.setDate(t.getDate() + n);
    return t.toISOString().slice(0, 10);
  };
  const byDate = new Map((data?.daily ?? []).map((d) => [d.date, d]));
  const yday = data ? byDate.get(addDays(data.todayIst, -1)) : undefined;
  const lweek = data ? byDate.get(addDays(data.todayIst, -7)) : undefined;
  const cmpSub = (f: (n: number) => string, k: "cost" | "conversions") => {
    const parts: string[] = [];
    if (yday) parts.push(`dün ${f(yday[k])}`);
    if (lweek) parts.push(`geçen hafta ${f(lweek[k])}`);
    return parts.length ? parts.join(" · ") : undefined;
  };

  // Ay sonu projeksiyonu: ayın geçen kısmına göre doğrusal tempo.
  let projCost = 0, projConv = 0;
  if (data && clock) {
    const day = Number(data.todayIst.slice(8, 10));
    const [yy, mm] = [Number(data.todayIst.slice(0, 4)), Number(data.todayIst.slice(5, 7))];
    const daysInMonth = new Date(yy, mm, 0).getDate();
    const frac = (day - 1 + clock.getHours() / 24) / daysInMonth;
    if (frac > 0.05) {
      projCost = data.month.cost / frac;
      projConv = data.month.conversions / frac;
    }
  }

  // Sessiz saat alarmı: mesai içinde (09-21) 2+ saattir yeni hasta yoksa.
  const quietMins = data?.minutesSinceLastLead ?? null;
  const hour = clock ? clock.getHours() : 12;
  const quietAlarm = quietMins != null && quietMins >= 120 && hour >= 9 && hour < 21;

  const cpl = data?.today && data.crm.leadsToday > 0 ? data.today.cost / data.crm.leadsToday : 0;
  const adsLabel = usingToday ? "BUGÜN" : data?.lastDay ? `SON VERİ · ${data.lastDay.date.split("-").reverse().join(".")}` : "";
  const cpa = ads && ads.conversions > 0 ? ads.cost / ads.conversions : null;
  const cpc = ads && ads.clicks > 0 ? ads.cost / ads.clicks : null;
  const monthCpa = data && data.month.conversions > 0 ? data.month.cost / data.month.conversions : 0;
  const fresh = data ? data.staleDays <= 1 : false;
  const fl = (id: string) => (usingToday || ["leads", "islem", "ops", "monthSpend", "monthConv"].includes(id) ? flashes[id] ?? null : null);
  const int = (n: number) => fmt.format(Math.round(n));
  const isNewEvent = (e: { time: string; label: string }) => {
    const t = seenEventsRef.current.get(`${e.time}|${e.label}`);
    return !!t && Date.now() - t < 30_000;
  };

  return (
    <div
      style={{
        // TV/masaüstü: sabit tam ekran, kaydırma yok. Mobil: normal akış + dikey kaydırma.
        ...(m
          ? { position: "relative" as const, minHeight: "100dvh", overflow: "visible" as const }
          : { position: "fixed" as const, inset: 0, overflow: "hidden" as const }),
        // Ambiyans artık statik gradient değil, yavaşça gezinen aurora katmanları
        // (aşağıdaki .tv-aur div'leri). isolation: aurora'nın z-index:-1'inin
        // zeminin altına düşmeden bu kapsayıcının içinde kalmasını sağlar.
        background: C.bg,
        isolation: "isolate",
        color: C.text,
        fontFamily: "var(--font-display), system-ui, sans-serif",
        display: "flex", flexDirection: "column", gap: GAP,
        padding: m ? "10px 12px 14px" : "1.4vmin 1.8vmin",
      }}
    >
      <style>{`
        .tv-glow { animation: tvGlow 2.4s ease-in-out infinite; }
        @keyframes tvGlow {
          0%, 100% { box-shadow: inset 0 1px 0 rgba(232,238,251,0.16), inset 0 -1px 0 rgba(0,0,0,0.3), 0 14px 44px rgba(0,0,0,0.55); }
          50% { box-shadow: inset 0 1px 0 rgba(232,238,251,0.16), inset 0 -1px 0 rgba(0,0,0,0.3), 0 14px 44px rgba(0,0,0,0.55), 0 0 2.2vmin 0 var(--glow); }
        }
        .tv-delta { animation: tvPop 0.5s cubic-bezier(0.2, 1.6, 0.4, 1); display: inline-block; }
        @keyframes tvPop {
          0% { transform: translateY(0.8vmin) scale(0.6); opacity: 0; }
          100% { transform: none; opacity: 1; }
        }
        .tv-ticker { display: inline-flex; animation: tvTicker 45s linear infinite; will-change: transform; }
        @keyframes tvTicker { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        .tv-aur { position: absolute; border-radius: 50%; filter: blur(70px); will-change: transform, opacity; }
        .tv-aur1 { width: 75vmax; height: 75vmax; top: -35vmax; right: -20vmax; background: radial-gradient(closest-side, ${C.bar}5e, transparent 70%); animation: tvAur1 75s ease-in-out infinite; }
        .tv-aur2 { width: 65vmax; height: 65vmax; bottom: -30vmax; left: -18vmax; background: radial-gradient(closest-side, ${C.green}30, transparent 70%); animation: tvAur2 90s ease-in-out infinite; }
        .tv-aur3 { width: 55vmax; height: 55vmax; top: 25%; left: 28%; background: radial-gradient(closest-side, ${C.panelBorder}80, transparent 70%); animation: tvAur3 60s ease-in-out infinite; }
        @keyframes tvAur1 { 0%, 100% { transform: translate(0, 0) scale(1); opacity: 0.95; } 50% { transform: translate(-16vmax, 12vmax) scale(1.25); opacity: 0.5; } }
        @keyframes tvAur2 { 0%, 100% { transform: translate(0, 0) scale(1); opacity: 0.9; } 50% { transform: translate(14vmax, -10vmax) scale(1.2); opacity: 0.45; } }
        @keyframes tvAur3 { 0%, 100% { transform: translate(0, 0) scale(1); opacity: 0.7; } 33% { transform: translate(10vmax, 6vmax) scale(1.15); opacity: 1; } 66% { transform: translate(-8vmax, -5vmax) scale(0.95); opacity: 0.5; } }
        @keyframes tvSpring { 0% { transform: scale(1); } 35% { transform: scale(1.045); } 70% { transform: scale(0.992); } 100% { transform: scale(1); } }
        .tv-wave { animation: tvWave 2.2s ease-out forwards; }
        .tv-wave-op { animation: tvWaveOp 3.6s ease-out forwards; }
        @keyframes tvWave {
          0% { box-shadow: inset 0 0 0 0 transparent; }
          18% { box-shadow: inset 0 0 16vmin 1.5vmin ${C.green}59; }
          100% { box-shadow: inset 0 0 5vmin 0 transparent; }
        }
        @keyframes tvWaveOp {
          0% { box-shadow: inset 0 0 0 0 transparent; }
          12% { box-shadow: inset 0 0 22vmin 3vmin ${C.green}8c; }
          40% { box-shadow: inset 0 0 10vmin 1vmin ${C.green}40; }
          62% { box-shadow: inset 0 0 20vmin 2.5vmin ${C.green}73; }
          100% { box-shadow: inset 0 0 6vmin 0 transparent; }
        }
        .tv-sweep { position: absolute; top: -50%; left: 0; width: 38vmax; height: 200%; background: linear-gradient(90deg, transparent, rgba(232, 238, 251, 0.035), transparent); animation: tvSweep 26s linear infinite; will-change: transform; }
        @keyframes tvSweep { from { transform: translateX(-60vmax) rotate(16deg); } to { transform: translateX(190vmax) rotate(16deg); } }
        .tv-p { position: absolute; border-radius: 50%; will-change: transform; }
        @keyframes tvFloatA { from { transform: translate(0, 0); } to { transform: translate(4vmin, -118vh); } }
        @keyframes tvFloatB { from { transform: translate(0, 0); } to { transform: translate(-4vmin, -118vh); } }
        .tv-colon { animation: tvColon 1s steps(1) infinite; display: inline-block; }
        @keyframes tvColon { 0% { opacity: 1; } 50% { opacity: 0.25; } 100% { opacity: 1; } }
        .tv-dot { animation: tvDotPulse 1.6s ease-in-out infinite; }
        @keyframes tvDotPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
        .tv-newtag { animation: tvNewPulse 1.1s ease-in-out infinite; }
        @keyframes tvNewPulse { 0%, 100% { opacity: 1; text-shadow: 0 0 6px ${C.green}b3; } 50% { opacity: 0.55; text-shadow: 0 0 2px ${C.green}40; } }
      `}</style>

      {/* Aurora — nefes alan ambiyans (mevcut paletin ışıkları, içerik altında) */}
      <div aria-hidden style={{ position: "absolute", inset: 0, overflow: "hidden", zIndex: -1, pointerEvents: "none" }}>
        <div className="tv-aur tv-aur1" />
        <div className="tv-aur tv-aur2" />
        <div className="tv-aur tv-aur3" />
        {/* Ekranı ağır ağır kat eden ışık süpürmesi */}
        <div className="tv-sweep" />
        {/* Aşağıdan süzülen minik ışık parçacıkları (indeks-türevi = SSR/CSR aynı) */}
        {Array.from({ length: 16 }, (_, i) => {
          const left = (i * 61) % 100;
          const size = 2 + ((i * 37) % 3);
          const dur = 22 + ((i * 7) % 16);
          const delay = -((i * 5.3) % dur);
          const col = [C.blue, C.green, C.dim][i % 3];
          return (
            <span
              key={i}
              className="tv-p"
              style={{
                left: `${left}%`, top: "102%", width: size, height: size,
                background: col, opacity: 0.14 + ((i * 13) % 14) / 100,
                boxShadow: `0 0 ${size * 2}px ${col}40`,
                animation: `${i % 2 ? "tvFloatA" : "tvFloatB"} ${dur}s linear ${delay.toFixed(1)}s infinite`,
              }}
            />
          );
        })}
      </div>

      {/* Kenar ışık dalgası — yeni dönüşüm/hasta/operasyon anında zil ile senkron */}
      {wave ? (
        <div
          key={wave.ts}
          aria-hidden
          className={wave.kind === "op" ? "tv-wave-op" : "tv-wave"}
          style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 40 }}
        />
      ) : null}

      {/* Üst bar */}
      <div style={{ display: "flex", alignItems: "center", gap: m ? "8px" : "1.5vmin", flexWrap: m ? "wrap" : "nowrap" }}>
        <div style={{ fontSize: m ? "14px" : "2.4vmin", fontWeight: 700, letterSpacing: "0.06em" }}>
          AVRUPA CERRAHİ <span style={{ color: C.blue }}>· REKLAM PANOSU</span>
        </div>
        {m ? <div style={{ flex: 1 }} /> : null}
        {m ? (
          <div
            style={{
              fontFamily: "var(--font-mono-vitals), ui-monospace, monospace",
              fontSize: "16px", fontWeight: 700,
            }}
            suppressHydrationWarning
          >
            {clock ? <TvClock d={clock} /> : ""}
          </div>
        ) : null}
        {data ? (
          <div style={pillStyle(fresh ? C.green : C.amber)}>
            {fresh ? "ADS VERİSİ GÜNCEL" : `ADS VERİSİ ${data.staleDays} GÜN ESKİ`}
          </div>
        ) : null}
        {quietAlarm && quietMins != null ? (
          <div style={pillStyle(C.amber)}>
            ⚠ {Math.floor(quietMins / 60)} sa {quietMins % 60} dk&apos;dır yeni hasta yok
          </div>
        ) : null}
        <button
          onClick={() => { ensure(); toggleMute(); }}
          title={muted ? "Sesi aç" : "Sesi kapat"}
          style={{
            ...pillStyle(muted ? C.dim : ready ? C.green : C.amber),
            background: "transparent",
            borderColor: muted ? C.panelBorder : undefined,
            cursor: "pointer",
          }}
        >
          {muted ? "🔇 SES KAPALI" : ready ? "🔊 SES AÇIK" : "🔊 SESİ AÇ (tıkla)"}
        </button>
        {!m ? <div style={{ flex: 1 }} /> : null}
        <div style={{ display: "flex", alignItems: "center", gap: m ? "6px" : "1vmin" }}>
          <span
            style={{
              width: m ? "8px" : "1.1vmin", height: m ? "8px" : "1.1vmin", borderRadius: "50%",
              background: online ? C.green : C.red,
              boxShadow: `0 0 ${m ? "8px" : "1.2vmin"} ${online ? C.green : C.red}`,
            }}
          />
          <span style={{ color: C.dim, fontSize: m ? "10px" : "1.4vmin" }}>
            {online
              ? fetchedAt ? `Güncellendi ${fetchedAt.toLocaleTimeString("tr-TR")}` : "Yükleniyor…"
              : "BAĞLANTI YOK"}
          </span>
        </div>
        {!m ? (
          <div
            style={{
              fontFamily: "var(--font-mono-vitals), ui-monospace, monospace",
              fontSize: "2.6vmin", fontWeight: 700, minWidth: "12vmin", textAlign: "right",
            }}
            suppressHydrationWarning
          >
            {clock ? <TvClock d={clock} /> : ""}
            <div style={{ fontSize: "1.3vmin", color: C.dim, fontWeight: 500 }} suppressHydrationWarning>
              {clock
                ? clock.toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" })
                : ""}
            </div>
          </div>
        ) : null}
      </div>

      {/* KPI satırı — Google Ads */}
      <div style={{ display: "flex", gap: GAP, flexWrap: m ? "wrap" : "nowrap" }}>
        <Kpi m={m} big label={`HARCAMA · ${adsLabel}`} num={ads ? ads.cost : null} format={tl} accent={C.blue} flash={fl("spend")}
          sub={usingToday ? cmpSub(tl, "cost") : undefined}
          spark={(data?.daily ?? []).slice(-14).map((d) => d.cost)} />
        <Kpi m={m} big label={`DÖNÜŞÜM · ${adsLabel}`} num={ads ? ads.conversions : null} format={int} accent={C.green} flash={fl("conv")}
          sub={usingToday ? cmpSub((n) => int(n), "conversions") : undefined}
          spark={(data?.daily ?? []).slice(-14).map((d) => d.conversions)} />
        <Kpi m={m} big label="DÖNÜŞÜM MALİYETİ" num={cpa} format={tl} flash={fl("cpa")} />
        <Kpi m={m} label="TIKLAMA" num={ads ? ads.clicks : null} format={int} flash={fl("clicks")}
          sub={ads && ads.impressions ? `CTR %${((ads.clicks / ads.impressions) * 100).toFixed(1)}` : undefined} />
        <Kpi m={m} label="TIK MALİYETİ" num={cpc} format={tl} flash={fl("cpc")} />
      </div>

      {/* KPI satırı — CRM canlı + bu ay */}
      <div style={{ display: "flex", gap: GAP, flexWrap: m ? "wrap" : "nowrap" }}>
        <Kpi m={m} label="YENİ HASTA · BUGÜN (CRM · CANLI)" num={data ? data.crm.leadsToday : null} format={int} accent={C.green} flash={fl("leads")}
          sub={cpl ? `lead başı ~${tl(cpl)}` : undefined} />
        <Kpi m={m} label="TOPLAM İŞLEM · BUGÜN" num={data ? data.crm.appointmentsToday : null} format={int} flash={fl("islem")}
          sub={data ? `${data.crm.randevuToday} randevu · ${data.crm.kontrolToday} kontrol · ${data.crm.seansToday} seans · ${data.crm.operationsToday} operasyon` : undefined} />
        <Kpi m={m} label="OPERASYON · BUGÜN" num={data ? data.crm.operationsToday : null} format={int} flash={fl("ops")} />
        <Kpi m={m} label="BU AY HARCAMA" num={data ? data.month.cost : null} format={tl} accent={C.blue} flash={fl("monthSpend")}
          sub={projCost ? `bu tempoyla ay sonu ~${tl(projCost)}` : undefined} />
        <Kpi m={m} label="BU AY DÖNÜŞÜM" num={data ? data.month.conversions : null} format={int} flash={fl("monthConv")}
          sub={[monthCpa ? `dönüşüm başı ${tl(monthCpa)}` : "", projConv ? `ay sonu ~${int(projConv)}` : ""].filter(Boolean).join(" · ") || undefined} />
      </div>

      {/* Oda durumu — doktor bazlı anlık meşguliyet (CRM, 15sn'de bir tazelenir) */}
      {data && data.rooms.length ? (
        <div style={{ display: "flex", gap: m ? "8px" : "1vmin", flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ color: C.dim, fontSize: m ? "10px" : "1.5vmin", letterSpacing: "0.12em", fontWeight: 600 }}>
            ODA DURUMU
          </span>
          {data.rooms.map((r) => {
            const busy = r.state !== "bos";
            const color = r.state === "operasyon" ? C.green : busy ? C.blue : C.dim;
            const label =
              r.state === "operasyon" ? "OPERASYONDA"
              : r.state === "kontrol" ? "KONTROLDE"
              : r.state === "seans" ? "SEANSTA"
              : r.state === "muayene" ? "MUAYENEDE"
              : "BOŞ";
            return (
              <span
                key={r.doctor}
                style={{
                  ...glass(999),
                  display: "inline-flex", alignItems: "center", gap: m ? "6px" : "0.7vmin",
                  padding: m ? "4px 12px" : "0.5vmin 1.3vmin",
                  fontSize: m ? "10.5px" : "1.45vmin",
                  border: `1px solid ${busy ? `${color}44` : C.panelBorder}`,
                }}
              >
                <span
                  className={busy ? "tv-dot" : undefined}
                  style={{
                    width: m ? "16px" : "2.1vmin", height: m ? "16px" : "2.1vmin", borderRadius: "50%",
                    background: `${color}26`, boxShadow: `inset 0 0 0 1px ${color}${busy ? "88" : "44"}${busy ? `, 0 0 ${m ? "6px" : "0.8vmin"} ${color}66` : ""}`,
                    color, fontWeight: 800, fontSize: m ? "8px" : "0.95vmin", letterSpacing: "0.02em",
                    display: "grid", placeItems: "center", flexShrink: 0,
                  }}
                >
                  {r.doctor.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                </span>
                <span style={{ fontWeight: 700 }}>{r.doctor}</span>
                <span style={{ color, fontWeight: 700, letterSpacing: "0.06em" }}>
                  {label}{busy && r.since ? ` · ${r.since}` : ""}
                </span>
                {r.next ? (
                  <span style={{ color: C.dim }}>sıradaki {r.next} · bekleyen {r.waiting}</span>
                ) : (
                  <span style={{ color: C.dim }}>bugün başka randevu yok</span>
                )}
              </span>
            );
          })}
        </div>
      ) : null}

      {/* Kroki + grafik + kampanya tablosu (mobilde alt alta) */}
      <div style={{ display: "flex", flexDirection: m ? "column" : "row", gap: GAP, flex: m ? "0 0 auto" : 1, minHeight: 0 }}>
        {data && data.wards.length ? <Kroki wards={data.wards} m={m} /> : null}
        <div
          style={{
            ...glass(m ? 16 : 20),
            flex: m ? "0 0 auto" : 1.15, padding: m ? "10px 14px" : "1.2vmin 1.5vmin", display: "flex",
            flexDirection: "column", minWidth: 0,
          }}
        >
          <div style={{ display: "flex", gap: m ? "12px" : "2vmin", alignItems: "center", marginBottom: m ? "6px" : "0.6vmin" }}>
            <span style={{ color: C.dim, fontSize: m ? "10px" : "1.5vmin", letterSpacing: "0.12em", fontWeight: 600 }}>
              SON 30 GÜN
            </span>
            <span style={{ fontSize: m ? "10px" : "1.4vmin", color: C.blue }}>■ Harcama</span>
            <span style={{ fontSize: m ? "10px" : "1.4vmin", color: C.green }}>● Dönüşüm</span>
            {data?.daily.length ? (
              <span style={{ marginLeft: "auto", fontSize: m ? "10px" : "1.4vmin", color: C.dim, whiteSpace: "nowrap" }}>
                son gün{" "}
                <span style={{ color: C.blue, fontWeight: 700 }}>{tl(data.daily[data.daily.length - 1].cost)}</span>
                {" · "}
                <span style={{ color: C.green, fontWeight: 700 }}>{Math.round(data.daily[data.daily.length - 1].conversions)} dönüşüm</span>
              </span>
            ) : null}
          </div>
          <div style={{ flex: m ? "0 0 auto" : 1, minHeight: 0, height: m ? 170 : undefined }}>
            {data ? <Chart daily={data.daily} /> : null}
          </div>
        </div>

        <div
          style={{
            ...glass(m ? 16 : 20),
            flex: m ? "0 0 auto" : 1, padding: m ? "10px 14px" : "1.2vmin 1.5vmin", minWidth: 0,
            display: "flex", flexDirection: "column",
          }}
        >
          <div style={{ color: C.dim, fontSize: m ? "10px" : "1.5vmin", letterSpacing: "0.12em", fontWeight: 600, marginBottom: m ? "6px" : "0.6vmin" }}>
            KAMPANYALAR · SON 7 GÜN
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: m ? "11px" : "1.6vmin" }}>
            <thead>
              <tr style={{ color: C.dim, textAlign: "right" }}>
                <th style={{ textAlign: "left", padding: m ? "3px 0" : "0.4vmin 0", fontWeight: 600 }}>Kampanya</th>
                <th style={{ fontWeight: 600 }}>Harcama</th>
                {!m ? <th style={{ fontWeight: 600 }}>Tık</th> : null}
                <th style={{ fontWeight: 600 }}>Dönüşüm</th>
                <th style={{ fontWeight: 600 }}>Maliyet/Dön.</th>
              </tr>
            </thead>
            <tbody style={{ fontFamily: "var(--font-mono-vitals), ui-monospace, monospace" }}>
              {(data?.campaigns ?? []).slice(0, 9).map((cmp) => (
                <tr key={cmp.campaign} style={{ borderTop: `1px solid ${C.panelBorder}`, textAlign: "right" }}>
                  <td
                    style={{
                      textAlign: "left", padding: m ? "5px 6px 5px 0" : "0.55vmin 0.5vmin 0.55vmin 0",
                      fontFamily: "var(--font-display), sans-serif", fontWeight: 600,
                      maxWidth: m ? "32vw" : "18vw",
                    }}
                  >
                    <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cmp.campaign}</div>
                    <div
                      style={{
                        height: m ? 2 : "0.3vmin",
                        width: `${Math.max(4, (cmp.cost / ((data?.campaigns[0]?.cost ?? 1) || 1)) * 100)}%`,
                        background: `${C.bar}66`, borderRadius: 2, marginTop: m ? 2 : "0.25vmin",
                      }}
                    />
                  </td>
                  <td style={{ color: C.blue }}>{tl(cmp.cost)}</td>
                  {!m ? <td>{fmt.format(cmp.clicks)}</td> : null}
                  <td style={{ color: cmp.conversions ? C.green : C.red, fontWeight: 700 }}>
                    {Math.round(cmp.conversions * 10) / 10}
                  </td>
                  <td style={{ color: cmp.conversions ? C.text : C.red }}>
                    {cmp.costPerConv ? tl(cmp.costPerConv) : "YOK"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !data.campaigns.length ? (
            <div style={{ color: C.dim, marginTop: m ? "12px" : "2vmin", fontSize: m ? "13px" : "1.8vmin" }}>Kampanya verisi yok</div>
          ) : null}
        </div>
      </div>

      {/* Alt olay şeridi — bugünkü son hareketler (anonim) */}
      {data && data.events.length ? (
        <div
          style={{
            ...glass(999),
            padding: m ? "5px 0" : "0.55vmin 0", overflow: "hidden", whiteSpace: "nowrap", flexShrink: 0,
          }}
        >
          <div className="tv-ticker">
            {[0, 1].map((rep) => (
              <span key={rep} style={{ display: "inline-flex" }}>
                {data.events.map((e, i) => (
                  <span key={`${rep}-${i}`} style={{ display: "inline-flex", alignItems: "center", padding: m ? "0 14px" : "0 2.4vmin", fontSize: m ? "11px" : "1.5vmin" }}>
                    {isNewEvent(e) ? (
                      <span className="tv-newtag" style={{ color: C.green, fontWeight: 800, fontSize: m ? "9px" : "1.3vmin", letterSpacing: "0.12em", marginRight: m ? "5px" : "0.6vmin" }}>
                        YENİ
                      </span>
                    ) : null}
                    <span style={{ color: C.blue, fontFamily: "var(--font-mono-vitals), ui-monospace, monospace", fontWeight: 700, marginRight: m ? "5px" : "0.7vmin" }}>
                      {e.time}
                    </span>
                    <span style={{ color: C.text, fontWeight: 500 }}>{e.label}</span>
                    <span style={{ color: C.panelBorder, marginLeft: m ? "14px" : "2.4vmin" }}>•</span>
                  </span>
                ))}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
