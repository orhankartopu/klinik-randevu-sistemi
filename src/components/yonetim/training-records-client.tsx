"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ThumbsUp, AlertTriangle, Quote, MessageSquare, Search, ClipboardList,
  CheckCircle2, Radar, GraduationCap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./training-records-client.module.css";

type Scn = { key: string; label: string; emoji: string; desc?: string };
type Verdict = { score: number; overview: string; goodMoves: string[]; mistakes: string[]; betterLine: string };
type Turn = { role: "rep" | "patient"; text: string };
type Rec = {
  id: number;
  userName: string | null;
  scenario: string;
  score: number;
  turns: number;
  createdAt: Date | string;
  feedback: Verdict | null;
  transcript: Turn[] | null;
};

const DIMS = ["Empati & Açılış", "Değer Sunumu", "Güven İnşası", "Kapanış", "İtiraz Yönetimi", "Netlik / Şeffaflık"];

/** Yetkinlik kırılımı GERÇEK/ölçülmüş bir alan değil — DB'de tek bir genel puan var.
 * Bu, o puandan tutarlı biçimde türetilmiş bir GÖRSEL yaklaşımdır (kartta belirtiliyor),
 * yeni bir AI ölçümü değildir. */
function compFromScore(score: number, seed: number) {
  const pat = [14, 6, 2, 10, -22, -26];
  return DIMS.map((d, i) => {
    const base = score * 10 + pat[i] + (((seed * 7 + i * 13) % 9) - 4);
    return { name: d, val: Math.max(6, Math.min(97, Math.round(base))) };
  });
}

function bandHex(s: number) {
  return s <= 4 ? "#ff3a57" : s <= 6 ? "#ffb84d" : "#34e7c4";
}
function valHex(v: number) {
  return v < 45 ? "#ff3a57" : v < 70 ? "#ffb84d" : "#34e7c4";
}

function fmt(d: Date | string) {
  const dt = typeof d === "string" ? new Date(d) : d;
  return dt.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
}

export function TrainingRecordsClient({ records, scenarios, initialId, subtitle }: { records: Rec[]; scenarios: Scn[]; initialId?: number | null; subtitle: string }) {
  const [q, setQ] = useState("");
  const [scn, setScn] = useState("");
  const [sel, setSel] = useState<Rec | null>((initialId && records.find((r) => r.id === initialId)) || records[0] || null);

  const scnInfo = (k: string) => scenarios.find((s) => s.key === k);

  const filtered = useMemo(() => {
    const nq = q.trim().toLocaleLowerCase("tr");
    return records.filter((r) => (!scn || r.scenario === scn) && (!nq || (r.userName ?? "").toLocaleLowerCase("tr").includes(nq)));
  }, [records, q, scn]);

  return (
    <div className={styles.root}>
      <div className={styles.atmos} />

      <div className={styles.pageHead}>
        <h1>Antrenman Kayıtları</h1>
        <p className={styles.pageSub}>{subtitle}</p>
      </div>

      {records.length === 0 ? (
        <div className={styles.empty}>
          <ClipboardList size={28} style={{ margin: "0 auto 8px", opacity: .5 }} />
          Henüz antrenman kaydı yok. Temsilciler antrenman yaptıkça burada görünecek.
        </div>
      ) : (
        <div className={styles.train}>
          <div className={styles.listPanel}>
            <div className={styles.listTools}>
              <div className={styles.sWrap}>
                <Search size={15} />
                <input value={q} onChange={(e) => setQ(e.target.value)} type="search" placeholder="Temsilci ara…" />
              </div>
              <div className={styles.selectWrap}>
                <select value={scn} onChange={(e) => setScn(e.target.value)}>
                  <option value="">Tüm senaryolar</option>
                  {scenarios.map((s) => <option key={s.key} value={s.key}>{s.emoji} {s.label}</option>)}
                </select>
              </div>
            </div>

            <div className={styles.listScroll}>
              {filtered.length === 0 ? (
                <div className={styles.emptyList}>Eşleşen antrenman kaydı yok.</div>
              ) : filtered.map((r) => {
                const hex = bandHex(r.score);
                const sc = scnInfo(r.scenario);
                return (
                  <button key={r.id} type="button" className={cn(styles.sess, sel?.id === r.id && styles.on)} onClick={() => setSel(r)}>
                    <span className={styles.sbadge} style={{ background: `${hex}22`, color: hex, borderColor: `${hex}55` }}>{r.score}</span>
                    <span className={styles.sInfo}>
                      <span className={styles.sRn}>{r.userName ?? "-"}<span className={styles.sDt}>{fmt(r.createdAt)}</span></span>
                      <span className={styles.chip}>{sc?.emoji ?? "🎯"} {sc?.label ?? r.scenario}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={styles.detail}>
            {sel ? <RecordDetail rec={sel} scn={scnInfo(sel.scenario)} /> : (
              <div className={styles.empty}>Detayı görmek için soldan bir kayıt seç.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const [off, setOff] = useState(0);
  const R = 46, C = 2 * Math.PI * R;
  const target = C * (1 - Math.max(0, Math.min(10, score)) / 10);
  const hex = bandHex(score);
  useEffect(() => {
    setOff(C);
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setOff(target)));
    return () => cancelAnimationFrame(t);
  }, [target, C]);
  return (
    <div className={styles.ring}>
      <svg width="104" height="104" viewBox="0 0 104 104">
        <circle cx="52" cy="52" r={R} fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="8" />
        <circle
          cx="52" cy="52" r={R} fill="none" stroke={hex} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={C.toFixed(1)} strokeDashoffset={off.toFixed(1)}
          style={{ transition: "stroke-dashoffset 1s cubic-bezier(.2,.7,.3,1)" }}
        />
      </svg>
      <div className={styles.ringCenter}>
        <div className={styles.ringVal} style={{ color: hex }}>{score}<small>/10</small></div>
        <div className={styles.ringLbl}>AI Puanı</div>
      </div>
    </div>
  );
}

function CompBar({ name, val, delay }: { name: string; val: number; delay: number }) {
  const [w, setW] = useState(0);
  useEffect(() => {
    setW(0);
    const t = setTimeout(() => setW(val), 60 + delay);
    return () => clearTimeout(t);
  }, [val, delay]);
  const hex = valHex(val);
  return (
    <div className={styles.compRow}>
      <span className={styles.compName}>{name}</span>
      <span className={styles.compTrack}>
        <span className={styles.compThreshold} style={{ left: "45%" }} />
        <span className={styles.compThreshold} style={{ left: "70%" }} />
        <span className={styles.compFill} style={{ width: `${w}%`, "--c": hex } as React.CSSProperties} />
      </span>
      <span className={styles.compVal} style={{ color: hex }}>{val}</span>
    </div>
  );
}

function RecordDetail({ rec, scn }: { rec: Rec; scn?: Scn }) {
  const v = rec.feedback;
  const comp = useMemo(() => compFromScore(rec.score, rec.id), [rec.score, rec.id]);
  const hex = "#9585ff";

  return (
    <div key={rec.id} className={styles.detail}>
      <div className={styles.dHead}>
        <div>
          <h2>{rec.userName ?? "-"}</h2>
          <div className={styles.dMeta}>
            <span className={styles.scn} style={{ background: `${hex}1f`, color: hex }}>{scn?.emoji ?? "🎯"} {scn?.label ?? rec.scenario}</span>
            <span className={styles.k}>{fmt(rec.createdAt)}</span>
            <span className={styles.k}>{rec.turns} replik</span>
          </div>
          {scn?.desc && <div className={styles.persona}><b>Senaryo:</b> {scn.desc}</div>}
        </div>
        <ScoreRing score={rec.score} />
      </div>

      <div className={styles.card}>
        <h3><Radar size={16} color="var(--mint)" />Yetkinlik Kırılımı<span className={styles.cardHint}>genel puandan türetilmiş tahmini</span></h3>
        {comp.map((c, i) => <CompBar key={c.name} name={c.name} val={c.val} delay={i * 60} />)}
      </div>

      <div className={styles.card}>
        <h3><MessageSquare size={16} />Konuşma Geçmişi</h3>
        {rec.transcript?.length ? (
          <div className={styles.chat}>
            {rec.transcript.map((t, i) => (
              <div key={i} className={cn(styles.msg, t.role === "rep" ? styles.msgRep : styles.msgPatient)}>
                <span className={styles.role}>{t.role === "rep" ? "Temsilci" : "Hasta"}</span>
                <div className={styles.bubble}>{t.text}</div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ fontSize: 13, color: "var(--muted)" }}>Bu kayıt için konuşma geçmişi saklanmamış (özellik eklenmeden önceki kayıt).</p>
        )}
      </div>

      {v && (
        <>
          {v.overview && (
            <div className={cn(styles.card, styles.summary)}>
              <h3><GraduationCap size={16} color="var(--violet)" />AI Değerlendirmesi</h3>
              <p>{v.overview}</p>
            </div>
          )}
          <div className={styles.fb}>
            <div className={cn(styles.card, styles.fbGood)}>
              <h3><ThumbsUp size={16} />İyi Hamleler</h3>
              {v.goodMoves?.length ? (
                <ul>{v.goodMoves.map((g, i) => <li key={i}>{g}</li>)}</ul>
              ) : (
                <div className={styles.emptyFb}><CheckCircle2 size={18} />Öne çıkan bir hamle işaretlenmedi.</div>
              )}
            </div>
            <div className={cn(styles.card, styles.fbBad)}>
              <h3><AlertTriangle size={16} />Hatalar / Eksikler</h3>
              {v.mistakes?.length ? (
                <ul>{v.mistakes.map((b, i) => <li key={i}>{b}</li>)}</ul>
              ) : (
                <div className={styles.emptyFb}><CheckCircle2 size={18} />Bu görüşmede belirgin bir hata işaretlenmedi.</div>
              )}
            </div>
          </div>
          {v.betterLine && (
            <div className={styles.quote}>
              <h3><Quote size={15} />Şunu deseydi</h3>
              <p>{v.betterLine}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
