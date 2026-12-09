"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getRequestSound } from "@/lib/constants";

type Item = {
  noteId: number;
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  treatmentName: string | null;
  correctionNote: string | null;
  nurseName: string | null;
  correctionAt: string;
};

const LS_LASTID = "ac_correction_lastid";

const CorrectionsLiveContext = createContext<{ unreadCount: number }>({ unreadCount: 0 });

/** Sidebar/topbar rozeti için bekleyen (revize edilmemiş) düzeltme sayısı. */
export function useCorrectionsLive() {
  return useContext(CorrectionsLiveContext);
}

/**
 * Bir hemşire, temsilci tarafından ZATEN PLANLANMIŞ bir nota düzeltme eklediğinde
 * — bu sıradan bir toast değil: ses çalar, kalıcı (kapanmayan) bir bildirim gösterir,
 * "Aç ve revize et" ile doğrudan hastaya götürür. enabled=false ise (hemşire/salt-okunur
 * roller) hiç bağlantı açmaz — bu yalnızca temsilci/admin'e yöneliktir.
 */
export function CorrectionsLiveProvider({
  enabled,
  userId,
  children,
}: {
  enabled: boolean;
  userId?: number;
  children: React.ReactNode;
}) {
  const soundSrc = getRequestSound(userId);
  const [unreadCount, setUnreadCount] = useState(0);
  const router = useRouter();
  const lastIdRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio(soundSrc);
      audioRef.current.volume = 1;
      audioRef.current.preload = "auto";
    }
    return audioRef.current;
  }, [soundSrc]);

  const playChime = useCallback(() => {
    const a = ensureAudio();
    a.currentTime = 0;
    a.play().catch(() => {});
    // Dikkat çekmesi için ikinci bir çalma
    setTimeout(() => {
      a.currentTime = 0;
      a.play().catch(() => {});
    }, 600);
  }, [ensureAudio]);

  useEffect(() => {
    if (!enabled) return;
    const saved = localStorage.getItem(LS_LASTID);
    if (saved != null && saved !== "") lastIdRef.current = Number(saved);
    const unlock = () => {
      const a = ensureAudio();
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
  }, [enabled, ensureAudio]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const es = new EventSource("/api/live/corrections/stream");

    es.onmessage = (ev) => {
      if (!alive) return;
      let data: { maxId: number; unreadCount: number; items: Item[] };
      try {
        data = JSON.parse(ev.data);
      } catch {
        return;
      }

      setUnreadCount(data.unreadCount);

      if (lastIdRef.current === null) {
        lastIdRef.current = data.maxId;
        localStorage.setItem(LS_LASTID, String(data.maxId));
        return;
      }

      if (data.maxId > lastIdRef.current) {
        const fresh = data.items.filter((i) => i.noteId > lastIdRef.current!);
        lastIdRef.current = data.maxId;
        localStorage.setItem(LS_LASTID, String(data.maxId));
        if (fresh.length > 0) {
          playChime();
          for (const item of fresh) {
            toast.error(`Hemşire notu düzeltmesi: ${item.patientName ?? "Hasta"}`, {
              description: [item.treatmentName, item.nurseName ? `Hemşire: ${item.nurseName}` : null, item.correctionNote]
                .filter(Boolean)
                .join(" — "),
              duration: Infinity,
              closeButton: true,
              action: {
                label: "Aç ve revize et",
                onClick: () => router.push(`/hastalar/${item.patientId}`),
              },
            });
          }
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
  }, [enabled, playChime, router]);

  return (
    <CorrectionsLiveContext.Provider value={{ unreadCount }}>
      {children}
    </CorrectionsLiveContext.Provider>
  );
}
