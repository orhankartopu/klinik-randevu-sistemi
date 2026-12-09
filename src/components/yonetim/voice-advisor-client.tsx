"use client";

import { useState, useRef, useEffect, useTransition, useCallback } from "react";
import { Mic, Square, Loader2, Volume2, VolumeX, Send, Sparkles, Play, Check, X } from "lucide-react";
import { askAdvisor, transcribeAudio, confirmAdvisorAction, getOpeningBriefing, type AdvisorTurn, type ProposedAction } from "@/lib/actions/voice-advisor";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function VoiceAdvisorClient() {
  type Turn = AdvisorTurn & { audio?: string; actions?: ProposedAction[] };
  const [turns, setTurns] = useState<Turn[]>([]);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [typed, setTyped] = useState("");
  const [speakOn, setSpeakOn] = useState(true);
  const [briefLoading, setBriefLoading] = useState(true);
  const [actionStatus, setActionStatus] = useState<Record<string, "done" | "err" | "loading">>({});
  const [pending, start] = useTransition();

  const scrollRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objUrlRef = useRef<string | null>(null);
  const unlockedRef = useRef(false);
  const mrRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const submitRef = useRef<(t: string) => void>(() => {});

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [turns, transcribing, pending]);

  // --- ses (blob URL; CSP data: engelli) ---
  const toBlobUrl = useCallback((dataUri: string): string => {
    const idx = dataUri.indexOf("base64,");
    const b64 = idx >= 0 ? dataUri.slice(idx + 7) : dataUri;
    const mime = dataUri.match(/^data:([^;]+)/)?.[1] || "audio/mpeg";
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  }, []);
  const revokeUrl = useCallback(() => { if (objUrlRef.current) { try { URL.revokeObjectURL(objUrlRef.current); } catch { /* */ } objUrlRef.current = null; } }, []);
  const stopAudio = useCallback(() => { try { audioRef.current?.pause(); } catch { /* */ } }, []);
  const unlockAudio = useCallback(() => {
    if (unlockedRef.current) return;
    if (!audioRef.current) audioRef.current = new Audio();
    const a = audioRef.current;
    try {
      const url = toBlobUrl("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=");
      a.src = url; a.play().then(() => { a.pause(); URL.revokeObjectURL(url); unlockedRef.current = true; }).catch(() => { try { URL.revokeObjectURL(url); } catch { /* */ } });
    } catch { /* */ }
  }, [toBlobUrl]);
  const playAudio = useCallback((audio: string) => {
    if (!audioRef.current) audioRef.current = new Audio();
    const a = audioRef.current;
    try { a.pause(); } catch { /* */ }
    revokeUrl();
    try { const url = toBlobUrl(audio); objUrlRef.current = url; a.src = url; a.play().catch(() => { /* */ }); } catch { /* */ }
  }, [toBlobUrl, revokeUrl]);

  // --- açılış brifingi ---
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const b = await getOpeningBriefing();
        if (alive && b.ok && b.text) setTurns((t) => [{ role: "assistant", text: b.text, audio: b.audio }, ...t]);
      } catch { /* */ }
      finally { if (alive) setBriefLoading(false); }
    })();
    return () => { alive = false; };
  }, []);

  // --- soru gönder ---
  const submit = useCallback((text: string) => {
    const q = text.trim();
    if (!q || pending) return;
    setTurns((prev) => [...prev, { role: "user", text: q }]);
    setTyped("");
    start(async () => {
      const res = await askAdvisor(q, turns, speakOn);
      if (!res.ok) { setTurns((t) => [...t, { role: "assistant", text: `⚠️ ${res.error ?? "hata"}` }]); return; }
      setTurns((t) => [...t, { role: "assistant", text: res.text, audio: res.audio, actions: res.actions }]);
      if (speakOn && res.audio) playAudio(res.audio);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns, pending, speakOn, playAudio]);
  submitRef.current = submit;

  // --- push-to-talk: kaydet → gpt-4o-transcribe → gönder ---
  const startRec = useCallback(async () => {
    unlockAudio(); stopAudio();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.onstop = async () => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        if (blob.size < 1200) { setTranscribing(false); return; }
        setTranscribing(true);
        try {
          const dataUrl: string = await new Promise((resolve, reject) => {
            const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.onerror = reject; fr.readAsDataURL(blob);
          });
          const r = await transcribeAudio(dataUrl, blob.type || "audio/webm");
          if (r.ok && r.text) submitRef.current(r.text);
        } catch { /* */ } finally { setTranscribing(false); }
      };
      mr.start(); mrRef.current = mr; setRecording(true);
    } catch { setRecording(false); }
  }, [unlockAudio, stopAudio]);

  const stopRec = useCallback(() => {
    setRecording(false);
    try { if (mrRef.current && mrRef.current.state !== "inactive") mrRef.current.stop(); } catch { /* */ }
  }, []);

  const toggleMic = () => { if (recording) stopRec(); else startRec(); };

  // --- aksiyon onayı ---
  const confirmAction = async (key: string, action: ProposedAction) => {
    setActionStatus((s) => ({ ...s, [key]: "loading" }));
    try {
      const r = await confirmAdvisorAction(action);
      setActionStatus((s) => ({ ...s, [key]: r.ok ? "done" : "err" }));
    } catch { setActionStatus((s) => ({ ...s, [key]: "err" })); }
  };

  const busy = pending || transcribing;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="text-center">
        <div className="mx-auto mb-2 inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-600">
          <Sparkles className="h-3.5 w-3.5" /> Sesli İş Danışmanı · Beta
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Konuş, danışmanın yanıtlasın</h1>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
          Mikrofona bas, konuş, tekrar bas. Kliniğin gerçek verisiyle cevaplar; istersen tekrar-ara / bekleme gibi işleri de senin onayınla yapar.
        </p>
      </div>

      {/* Konuşma */}
      <div ref={scrollRef} className="flex h-[46vh] flex-col gap-3 overflow-y-auto rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
        {briefLoading && (
          <div className="flex justify-start"><div className="rounded-2xl bg-white px-4 py-2.5 text-sm text-slate-500 shadow-sm ring-1 ring-slate-200"><Loader2 className="inline h-4 w-4 animate-spin" /> günün özeti hazırlanıyor…</div></div>
        )}
        {!briefLoading && turns.length === 0 && (
          <div className="m-auto max-w-xs text-center text-sm text-slate-400">Mikrofona basıp konuşmaya başla.</div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`flex ${t.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm ${t.role === "user" ? "bg-brand-600 text-white" : "bg-white text-slate-800 shadow-sm ring-1 ring-slate-200"}`}>
              <span className="whitespace-pre-wrap">{t.text}</span>
              {t.role === "assistant" && t.audio && (
                <button type="button" onClick={() => playAudio(t.audio!)} className="mt-1.5 flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700">
                  <Play className="h-3.5 w-3.5" /> Dinle
                </button>
              )}
              {t.role === "assistant" && t.actions?.map((a, ai) => {
                const key = `${i}-${ai}`; const st = actionStatus[key];
                return (
                  <div key={ai} className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 ring-1 ring-amber-200">
                    <span className="text-xs font-medium text-amber-900">{a.label}</span>
                    {st === "done" ? (
                      <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600"><Check className="h-3.5 w-3.5" /> Uygulandı</span>
                    ) : st === "err" ? (
                      <span className="flex items-center gap-1 text-xs font-semibold text-rose-600"><X className="h-3.5 w-3.5" /> Hata</span>
                    ) : (
                      <button type="button" disabled={st === "loading"} onClick={() => confirmAction(key, a)}
                        className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                        {st === "loading" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Onayla
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {transcribing && (
          <div className="flex justify-end"><div className="max-w-[80%] rounded-2xl bg-brand-500/60 px-4 py-2.5 text-sm text-white"><Loader2 className="inline h-4 w-4 animate-spin" /> yazıya çevriliyor…</div></div>
        )}
        {pending && (
          <div className="flex justify-start"><div className="rounded-2xl bg-white px-4 py-2.5 text-sm text-slate-500 shadow-sm ring-1 ring-slate-200"><Loader2 className="inline h-4 w-4 animate-spin" /> düşünüyor…</div></div>
        )}
      </div>

      {/* Kontroller */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggleMic}
          disabled={busy}
          className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-white shadow-lg transition-all disabled:opacity-40 ${recording ? "animate-pulse bg-rose-500" : "bg-brand-600 hover:bg-brand-700"}`}
          title={recording ? "Bitir ve gönder" : "Konuşmak için bas"}
        >
          {recording ? <Square className="h-6 w-6" /> : <Mic className="h-7 w-7" />}
        </button>

        <form className="flex flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); unlockAudio(); submit(typed); }}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="…ya da yaz"
            className="flex-1 rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100" disabled={busy} />
          <button type="submit" disabled={busy || !typed.trim()} className="rounded-xl bg-slate-800 px-4 py-3 text-white disabled:opacity-40"><Send className="h-4 w-4" /></button>
        </form>

        <button type="button" onClick={() => { setSpeakOn((s) => !s); stopAudio(); }}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ${speakOn ? "bg-brand-50 text-brand-600 ring-brand-200" : "bg-slate-100 text-slate-400 ring-slate-200"}`}
          title={speakOn ? "Sesli yanıt açık" : "Sesli yanıt kapalı"}>
          {speakOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
        </button>
      </div>

      <p className="text-center text-xs text-slate-400">Mikrofona bas → konuş → bitince tekrar bas. Sesin OpenAI ile yazıya çevrilir.</p>
    </div>
  );
}
