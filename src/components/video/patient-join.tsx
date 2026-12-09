"use client";

import { useCallback, useState } from "react";
import { Video, Loader2, Mic, Camera } from "lucide-react";
import { JitsiRoom } from "@/components/video/jitsi-room";

type JoinInfo = { domain: string; room: string; jwt: string; displayName: string; doctorName: string | null };

export function PatientJoin({
  token,
  patientName,
  doctorName,
}: {
  token: string;
  patientName: string;
  doctorName: string | null;
}) {
  const [phase, setPhase] = useState<"intro" | "connecting" | "in" | "error">("intro");
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  const join = useCallback(async () => {
    setPhase("connecting");
    try {
      const res = await fetch("/api/video/patient-join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error ?? "Bağlantı kurulamadı.");
        setPhase("error");
        return;
      }
      setInfo(data as JoinInfo);
      setPhase("in");
    } catch {
      setErrorMsg("Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.");
      setPhase("error");
    }
  }, [token]);

  if (phase === "in" && info) {
    return (
      <div className="fixed inset-0 z-50 bg-[#1f2437]">
        <JitsiRoom domain={info.domain} room={info.room} jwt={info.jwt} displayName={info.displayName} />
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200/70">
      <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--brand-500,#6d5ce7)]/10 text-[var(--brand-500,#6d5ce7)]">
        <Video className="h-8 w-8" />
      </div>
      <h1 className="mb-1 text-xl font-semibold text-slate-800">Online Görüşme</h1>
      <p className="mb-1 text-sm text-slate-500">
        Sayın <span className="font-medium text-slate-700">{patientName}</span>
      </p>
      {doctorName && <p className="mb-5 text-sm text-slate-500">Dr. {doctorName} sizi bekliyor.</p>}

      <div className="mb-6 flex items-center justify-center gap-5 text-xs text-slate-400">
        <span className="flex items-center gap-1.5">
          <Camera className="h-4 w-4" /> Kamera
        </span>
        <span className="flex items-center gap-1.5">
          <Mic className="h-4 w-4" /> Mikrofon
        </span>
      </div>

      {phase === "error" ? (
        <>
          <p className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-600">{errorMsg}</p>
          <button
            onClick={join}
            className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Tekrar dene
          </button>
        </>
      ) : (
        <button
          onClick={join}
          disabled={phase === "connecting"}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-500,#6d5ce7)] px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60"
        >
          {phase === "connecting" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Video className="h-5 w-5" />}
          {phase === "connecting" ? "Bağlanıyor…" : "Görüşmeye Katıl"}
        </button>
      )}

      <p className="mt-4 text-xs text-slate-400">
        Uygulama kurmanıza gerek yok. Tarayıcı kamera ve mikrofon izni isteyecektir; lütfen “İzin ver” deyin.
      </p>
    </div>
  );
}
