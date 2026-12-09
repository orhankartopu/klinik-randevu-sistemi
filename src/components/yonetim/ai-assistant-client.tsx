"use client";

import { useState, useTransition, useRef } from "react";
import {
  FlaskConical, Sparkles, Send, Loader2, ShieldCheck, Table2, Code2,
  ChevronDown, ChevronRight, AlertTriangle, MessageSquareText,
} from "lucide-react";
import { askAssistant, type AiAnswer } from "@/lib/actions/ai-assistant";
import { cn } from "@/lib/utils";
import styles from "./ai-assistant-client.module.css";

const EXAMPLES = [
  "Geçen ay en çok randevusu olan doktor kimdi?",
  "Son 30 günde no-show oranı nedir?",
  "Bu hafta hangi gün en yoğun?",
  "Şubelere göre bu ayki randevu sayısı",
  "En çok işlem yapılan 5 tedavi hangileri?",
];

function fmtCell(v: unknown): { text: string; num: boolean } {
  if (v == null) return { text: "—", num: false };
  if (typeof v === "number") return { text: v.toLocaleString("tr-TR"), num: true };
  if (typeof v === "boolean") return { text: v ? "evet" : "hayır", num: false };
  const s = String(v);
  // ISO tarih kısalt
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return { text: s.slice(0, 10), num: false };
  return { text: s, num: false };
}

export function AiAssistantClient() {
  const [q, setQ] = useState("");
  const [ans, setAns] = useState<AiAnswer | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [pending, start] = useTransition();
  const taRef = useRef<HTMLTextAreaElement>(null);

  const submit = (question: string) => {
    const text = question.trim();
    if (!text || pending) return;
    setShowSql(false);
    start(async () => {
      const res = await askAssistant(text);
      setAns(res);
    });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(q); }
  };

  return (
    <div className={styles.root}>
      <div className={styles.atmos} />

      <div>
        <span className={styles.eyebrow}>
          <FlaskConical size={13} /> Lab · Doğal Dil Analitik <span className={styles.betaTag}>BETA</span>
        </span>
        <h1 className={styles.h1}>AI Yönetici Asistanı</h1>
        <p className={styles.sub}>
          Verinize Türkçe soru sorun; asistan güvenli bir SELECT sorgusu üretir, <b>salt-okunur</b> çalıştırır
          ve sonucu açıklar. Hiçbir sayı uydurulmaz — hepsi canlı veritabanından gelir.
        </p>
      </div>

      <div className={styles.inputWrap}>
        <textarea
          ref={taRef}
          className={styles.input}
          rows={1}
          placeholder="Örn: Son 3 ayda en çok randevu alan doktorları göster"
          value={q}
          onChange={(e) => { setQ(e.target.value); if (taRef.current){ taRef.current.style.height="auto"; taRef.current.style.height=taRef.current.scrollHeight+"px"; } }}
          onKeyDown={onKey}
          disabled={pending}
        />
        <button className={styles.send} onClick={() => submit(q)} disabled={pending || q.trim().length < 3}>
          {pending ? <Loader2 size={16} className={styles.spin} /> : <Send size={16} />} Sor
        </button>
      </div>

      <div className={styles.examples}>
        {EXAMPLES.map((ex) => (
          <button key={ex} className={styles.chip} onClick={() => { setQ(ex); submit(ex); }} disabled={pending}>{ex}</button>
        ))}
      </div>

      {pending && (
        <div className={styles.loading}>
          <Loader2 size={16} className={styles.spin} /> Sorgu üretiliyor, çalıştırılıyor ve açıklanıyor…
        </div>
      )}

      {ans && !pending && (
        <div className={styles.answer}>
          {ans.error && (
            <div className={styles.errBox}><AlertTriangle size={14} style={{ verticalAlign: "-2px", marginRight: 6 }} />{ans.error}</div>
          )}
          {!ans.ok && !ans.error && ans.note && (
            <div className={styles.noteBox}>{ans.note}</div>
          )}

          {ans.explanation && (
            <div className={styles.explain}>
              <div className={styles.explainHead}><MessageSquareText size={13} /> Asistan Açıklaması</div>
              <div className={styles.explainText}>{ans.explanation}</div>
            </div>
          )}

          {ans.result && ans.result.rows.length > 0 && (
            <div className={styles.tableWrap}>
              <div className={styles.tableHead}>
                <span className={styles.tableTitle}><Table2 size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />Sonuç</span>
                <span className={styles.tableTitle}>{ans.result.rowCount.toLocaleString("tr-TR")} satır{ans.result.truncated ? " (ilk 500)" : ""}</span>
              </div>
              <div className={styles.scroll}>
                <table>
                  <thead>
                    <tr>{ans.result.columns.map((c) => <th key={c}>{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {ans.result.rows.map((row, i) => (
                      <tr key={i}>
                        {ans.result!.columns.map((c) => {
                          const cell = fmtCell(row[c]);
                          return <td key={c} className={cn(cell.num && styles.num)}>{cell.text}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {ans.result && ans.result.rows.length === 0 && ans.ok && (
            <div className={styles.noteBox}>Sorgu çalıştı ancak sonuç boş.</div>
          )}

          {ans.sql && (
            <div className={styles.sqlBox}>
              <button className={styles.sqlToggle} onClick={() => setShowSql((s) => !s)}>
                {showSql ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <Code2 size={13} /> Çalıştırılan SQL (şeffaflık)
              </button>
              {showSql && <pre className={styles.sqlCode}>{ans.sql}</pre>}
            </div>
          )}
        </div>
      )}

      <div className={styles.secNote}>
        <ShieldCheck size={14} />
        <span>
          Güvenlik: asistan yalnızca <b>salt-okunur</b> bir DB rolüyle çalışır (yazma/silme imkânsız, TC kimlik ve
          parola alanlarına erişimi yoktur). Her sorgu doğrulayıcıdan geçer, kişisel veriler açıklama adımında
          maskelenir ve tüm sorgular denetim günlüğüne yazılır.
        </span>
      </div>
    </div>
  );
}
