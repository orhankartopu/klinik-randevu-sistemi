"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BellRing, Volume2, VolumeX, CalendarPlus } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  APPOINTMENT_TYPE_LABELS,
  APPOINTMENT_TYPE_BADGE,
  getAppointmentSound,
} from "@/lib/constants";
import type { AppointmentType } from "@/lib/db/schema";

type Item = {
  id: number;
  patientId: number;
  patientName: string | null;
  type: AppointmentType;
  date: string;
  time: string;
  createdAt: string;
  repName: string | null;
};

const LS_LASTID = "ac_live_lastid";
const LS_MUTED = "ac_live_muted";

function relTime(iso: string): string {
  const t = new Date(iso).getTime();
  const diff = Date.now() - t;
  if (Number.isNaN(diff)) return "";
  const m = Math.floor(diff / 60000);
  if (m < 1) return "az önce";
  if (m < 60) return `${m} dk önce`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} sa önce`;
  return `${Math.floor(h / 24)} gün önce`;
}

export function LiveBell({ userId }: { userId?: number } = {}) {
  const [items, setItems] = useState<Item[]>([]);
  const [todayCount, setTodayCount] = useState(0);
  const [unseen, setUnseen] = useState(0);
  const [muted, setMuted] = useState(false);
  const [flash, setFlash] = useState(false);

  // null = henüz taban belirlenmedi (ilk yükleme alarm çalmaz)
  const lastIdRef = useRef<number | null>(null);
  // src -> HTMLAudioElement (kullanıcıya göre randevu tipi başına farklı ses olabilir)
  const audioCacheRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  const ensureAudio = useCallback((src: string) => {
    let a = audioCacheRef.current.get(src);
    if (!a) {
      a = new Audio(src);
      a.volume = 0.85;
      a.preload = "auto";
      audioCacheRef.current.set(src, a);
    }
    return a;
  }, []);

  const playDing = useCallback(
    (src: string) => {
      const a = ensureAudio(src);
      a.currentTime = 0;
      a.play().catch(() => {});
    },
    [ensureAudio],
  );

  /* --------- ilk kurulum: ses kilidini aç (tarayıcı autoplay kısıtı) --------- */
  useEffect(() => {
    const savedMuted = localStorage.getItem(LS_MUTED) === "1";
    setMuted(savedMuted);
    const savedLast = localStorage.getItem(LS_LASTID);
    if (savedLast != null && savedLast !== "") {
      lastIdRef.current = Number(savedLast);
    }
    // Tek bir dosyayı sessizce çalıp durdurmak, tarayıcının "kullanıcı etkileşimi
    // oldu" iznini bu sekme için açar — sonraki farklı kaynaklı play() çağrıları
    // (kontrol/seans/randevu farklı sesler olsa da) bu izinden yararlanır.
    const unlock = () => {
      const a = ensureAudio(getAppointmentSound(userId, "randevu"));
      a.play()
        .then(() => {
          a.pause();
          a.currentTime = 0;
        })
        .catch(() => {});
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [ensureAudio, userId]);

  /* --------- canlı akış (SSE) --------- */
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    let alive = true;
    const es = new EventSource("/api/live/updates/stream");

    es.onmessage = (ev) => {
      if (!alive) return;
      let data: { maxId: number; todayCount: number; items: Item[] };
      try {
        data = JSON.parse(ev.data);
      } catch {
        return;
      }

      setTodayCount(data.todayCount);
      setItems(data.items);

      if (lastIdRef.current === null) {
        // Taban belirleme — mevcut kayıtlar için alarm çalma
        lastIdRef.current = data.maxId;
        localStorage.setItem(LS_LASTID, String(data.maxId));
        return;
      }

      if (data.maxId > lastIdRef.current) {
        const fresh = data.items.filter((i) => i.id > lastIdRef.current!);
        lastIdRef.current = data.maxId;
        localStorage.setItem(LS_LASTID, String(data.maxId));
        if (fresh.length > 0) {
          setUnseen((u) => u + fresh.length);
          setFlash(true);
          setTimeout(() => alive && setFlash(false), 2200);
          const first = fresh[0];
          if (!mutedRef.current) playDing(getAppointmentSound(userId, first.type));
          const label = APPOINTMENT_TYPE_LABELS[first.type];
          toast.success(
            fresh.length === 1
              ? `Yeni işlem eklendi: ${first.patientName ?? "Hasta"} · ${label}`
              : `${fresh.length} yeni işlem eklendi`,
            { description: fresh.length === 1 ? `${first.date} · ${first.time}` : undefined, duration: 6000 },
          );
        }
      }
    };

    es.onerror = () => {
      /* EventSource tarayici tarafinda otomatik yeniden baglanir */
    };

    return () => {
      alive = false;
      es.close();
    };
  }, [playDing, userId]);

  const toggleMute = () => {
    setMuted((m) => {
      const next = !m;
      localStorage.setItem(LS_MUTED, next ? "1" : "0");
      if (!next) playDing(getAppointmentSound(userId, "randevu")); // sesi açınca örnek çal
      return next;
    });
  };

  return (
    <Popover onOpenChange={(o) => o && setUnseen(0)}>
      <PopoverTrigger
        className={cn(
          "relative flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition-colors duration-300 hover:bg-slate-100 hover:text-slate-700",
          flash && "text-emerald-600",
        )}
        title="Canlı bildirimler"
      >
        {flash && (
          <span className="absolute inset-1.5 animate-ping rounded-full bg-emerald-400/50" />
        )}
        <BellRing className={cn("relative h-5 w-5 transition-transform duration-300", flash && "scale-110")} />
        {unseen > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {unseen}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-slate-800">
              Canlı Bildirimler
            </p>
            <p className="text-[11px] text-slate-400">
              Bugün eklenen: <span className="font-semibold text-emerald-600">{todayCount}</span> işlem
            </p>
          </div>
          <button
            onClick={toggleMute}
            title={muted ? "Sesi aç" : "Sesi kapat"}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-lg transition-colors",
              muted
                ? "bg-slate-100 text-slate-400 hover:bg-slate-200"
                : "bg-emerald-50 text-emerald-600 hover:bg-emerald-100",
            )}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto">
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-400">
              Bugün henüz kayıt eklenmedi.
            </p>
          ) : (
            items.map((it) => (
              <Link
                key={it.id}
                href={`/hastalar/${it.patientId}`}
                className="flex items-start gap-3 border-b border-slate-50 px-4 py-3 last:border-0 hover:bg-slate-50"
              >
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <CalendarPlus className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium text-slate-700">
                      {it.patientName ?? "Hasta"}
                    </p>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset",
                        APPOINTMENT_TYPE_BADGE[it.type],
                      )}
                    >
                      {APPOINTMENT_TYPE_LABELS[it.type]}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {it.date} · {it.time}
                    {it.repName ? ` · ${it.repName}` : ""} · {relTime(it.createdAt)}
                  </p>
                </div>
              </Link>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
