"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Video,
  PhoneOff,
  Copy,
  X,
  Plus,
  Search,
  Loader2,
  CircleDot,
} from "lucide-react";
import { JitsiRoom } from "@/components/video/jitsi-room";
import {
  getDoctorRoomToken,
  endVideoSession,
  cancelVideoSession,
  createVideoSession,
  searchPatientsForVideo,
} from "@/lib/actions/video";
import type { VideoSessionRow } from "@/lib/data/video";

const STATUS_LABEL: Record<string, string> = {
  planlandi: "Planlandı",
  hasta_bekliyor: "Hasta bekliyor",
  aktif: "Görüşmede",
  bitti: "Bitti",
  kacirildi: "Kaçırıldı",
  iptal: "İptal",
};

const STATUS_DOT: Record<string, string> = {
  planlandi: "bg-slate-400",
  hasta_bekliyor: "bg-emerald-500",
  aktif: "bg-[var(--brand-500,#6d5ce7)]",
  bitti: "bg-slate-400",
  kacirildi: "bg-rose-500",
  iptal: "bg-slate-400",
};

type ActiveCall = { id: number; domain: string; room: string; jwt: string; displayName: string };

export function DoctorConsole({
  initialSessions,
  canCreate,
  doctors,
}: {
  initialSessions: VideoSessionRow[];
  canCreate: boolean;
  doctors: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [waitingIds, setWaitingIds] = useState<Set<number>>(new Set());
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showNew, setShowNew] = useState(false);

  /* Canlı bekleme-odası bildirimi (SSE). Akış 3 sn'de bir push eder; yalnızca
     bekleyen hasta kümesi DEĞİŞTİĞİNDE listeyi tazeleriz (gereksiz refetch/titreme yok). */
  const lastKey = useRef("");
  useEffect(() => {
    const es = new EventSource("/api/live/waiting/stream");
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data) as { items: Array<{ id: number }> };
        const ids = data.items.map((i) => i.id).sort((a, b) => a - b);
        const key = ids.join(",");
        if (key === lastKey.current) return;
        lastKey.current = key;
        setWaitingIds(new Set(ids));
        router.refresh();
      } catch {
        /* yut */
      }
    };
    return () => es.close();
  }, [router]);

  const join = useCallback(async (id: number) => {
    setBusyId(id);
    const res = await getDoctorRoomToken(id);
    setBusyId(null);
    if ("error" in res) {
      alert(res.error);
      return;
    }
    setCall({ id, ...res });
  }, []);

  const end = useCallback(
    async (id: number) => {
      setCall(null);
      await endVideoSession(id);
      router.refresh();
    },
    [router],
  );

  return (
    <div className="space-y-4">
      {canCreate && (
        <div className="flex justify-end">
          <button
            onClick={() => setShowNew(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand-500,#6d5ce7)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
          >
            <Plus className="h-4 w-4" /> Yeni online görüşme
          </button>
        </div>
      )}

      {initialSessions.length === 0 ? (
        <div className="card p-10 text-center text-slate-500">
          <Video className="mx-auto mb-3 h-8 w-8 text-slate-300" />
          Şu an aktif ya da bugün planlı online görüşme yok.
        </div>
      ) : (
        <ul className="grid gap-3">
          {initialSessions.map((s) => {
            const waiting = waitingIds.has(s.id) || s.status === "hasta_bekliyor";
            const joinUrl =
              typeof window !== "undefined" ? `${window.location.origin}` : "";
            return (
              <li
                key={s.id}
                className={`card flex flex-wrap items-center gap-3 p-4 ${
                  waiting ? "ring-2 ring-emerald-400/70" : ""
                }`}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${STATUS_DOT[s.status] ?? "bg-slate-400"} ${
                      waiting ? "animate-pulse" : ""
                    }`}
                  />
                  <span className="text-xs font-medium text-slate-500">
                    {STATUS_LABEL[s.status] ?? s.status}
                  </span>
                </span>

                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-slate-800">
                    {s.patientName ?? `Hasta #${s.patientId}`}
                  </div>
                  <div className="text-xs text-slate-500">
                    {s.doctorName ? `Dr. ${s.doctorName}` : "Doktor atanmadı"}
                    {s.scheduledAt
                      ? ` · ${new Date(s.scheduledAt).toLocaleString("tr-TR", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}`
                      : ""}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {(s.status === "planlandi" || s.status === "hasta_bekliyor" || s.status === "aktif") && (
                    <>
                      <button
                        onClick={() => join(s.id)}
                        disabled={busyId === s.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-white transition ${
                          waiting
                            ? "bg-emerald-600 hover:bg-emerald-700"
                            : "bg-[var(--brand-500,#6d5ce7)] hover:brightness-110"
                        }`}
                      >
                        {busyId === s.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Video className="h-4 w-4" />
                        )}
                        {waiting ? "Hastayı al" : "Başlat"}
                      </button>
                      <button
                        onClick={() => cancelVideoSession(s.id).then(() => router.refresh())}
                        title="İptal et"
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-rose-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {showNew && canCreate && (
        <NewSessionModal doctors={doctors} onClose={() => setShowNew(false)} onCreated={() => router.refresh()} />
      )}

      {call && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#1f2437]">
          <div className="flex items-center justify-between px-4 py-2 text-white">
            <span className="flex items-center gap-2 text-sm font-medium">
              <CircleDot className="h-4 w-4 text-emerald-400" /> Online görüşme
            </span>
            <button
              onClick={() => end(call.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-700"
            >
              <PhoneOff className="h-4 w-4" /> Görüşmeyi bitir
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <JitsiRoom
              domain={call.domain}
              room={call.room}
              jwt={call.jwt}
              displayName={call.displayName}
              onEnd={() => end(call.id)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function NewSessionModal({
  doctors,
  onClose,
  onCreated,
}: {
  doctors: { id: number; name: string }[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [doctorId, setDoctorId] = useState("");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Array<{ id: number; fullName: string; phone: string | null }>>([]);
  const [searching, setSearching] = useState(false);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ joinUrl: string; waHref: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    timer.current = setTimeout(async () => {
      setSearching(true);
      const r = await searchPatientsForVideo(q);
      setResults(r);
      setSearching(false);
    }, 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q]);

  const create = useCallback(
    async (patientId: number) => {
      setCreating(true);
      const res = await createVideoSession({
        patientId,
        doctorId: doctorId ? Number(doctorId) : undefined,
      });
      setCreating(false);
      if ("error" in res) {
        alert(res.error);
        return;
      }
      setCreated({ joinUrl: res.joinUrl, waHref: res.waHref });
      onCreated();
    },
    [onCreated, doctorId],
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24">
      <div className="card w-full max-w-md p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold text-slate-800">Yeni online görüşme</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        {created ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Görüşme oluşturuldu. Hastaya katılım bağlantısını gönderin:
            </p>
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
              <span className="truncate">{created.joinUrl}</span>
              <button
                onClick={() => navigator.clipboard.writeText(created.joinUrl)}
                className="ml-auto rounded p-1 text-slate-500 hover:bg-slate-200"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
            <a
              href={created.waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              WhatsApp ile gönder
            </a>
            <button onClick={onClose} className="w-full rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">
              Kapat
            </button>
          </div>
        ) : (
          <>
            <div className="mb-3">
              <label className="mb-1.5 block text-xs font-medium text-slate-500">
                Doktor (isteğe bağlı)
              </label>
              <select
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-sm outline-none"
              >
                <option value="">Doktor seçilmedi</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Hasta adı veya telefon"
                className="w-full bg-transparent text-sm outline-none"
              />
              {searching && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
            </div>
            <ul className="mt-3 max-h-64 space-y-1 overflow-auto">
              {results.map((p) => (
                <li key={p.id}>
                  <button
                    disabled={creating}
                    onClick={() => create(p.id)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50"
                  >
                    <span>
                      <span className="font-medium text-slate-800">{p.fullName}</span>
                      <span className="ml-2 text-xs text-slate-400">{p.phone}</span>
                    </span>
                    {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 text-slate-400" />}
                  </button>
                </li>
              ))}
              {q.trim().length >= 2 && !searching && results.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-slate-400">Hasta bulunamadı.</li>
              )}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
