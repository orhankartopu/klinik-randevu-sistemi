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
import { SEGMENT_LABELS, getRequestSound } from "@/lib/constants";

type Item = {
  id: number;
  fullName: string;
  phone: string | null;
  segment: string | null;
  requestNote: string | null;
  createdAt: string;
};

const LS_LASTID = "ac_msg_lastid";

const MessagesLiveContext = createContext<{ unreadCount: number }>({ unreadCount: 0 });

/** Sidebar/MobileNav rozeti için okunmamış talep sayısı. */
export function useMessagesLive() {
  return useContext(MessagesLiveContext);
}

/**
 * Yeni "Gelen Talep" geldiğinde ekran bildirimi + ses çıkarır ve
 * Mesajlar menüsündeki okunmamış sayısını canlı tutar.
 * enabled=false ise (salt-okunur roller) hiç bağlantı açmaz.
 */
export function MessagesLiveProvider({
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
      audioRef.current.volume = 0.9;
      audioRef.current.preload = "auto";
    }
    return audioRef.current;
  }, [soundSrc]);

  const playChime = useCallback(() => {
    const a = ensureAudio();
    a.currentTime = 0;
    a.play().catch(() => {});
  }, [ensureAudio]);

  /* ------- ses kilidini aç (tarayıcı autoplay) ------- */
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

  /* ------- canlı akış (SSE) ------- */
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const es = new EventSource("/api/live/messages/stream");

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
        const fresh = data.items.filter((i) => i.id > lastIdRef.current!);
        lastIdRef.current = data.maxId;
        localStorage.setItem(LS_LASTID, String(data.maxId));
        if (fresh.length > 0) {
          playChime();
          const first = fresh[0];
          const lang = first.segment ? SEGMENT_LABELS[first.segment] ?? first.segment : null;
          const desc = [lang ? `Dil: ${lang}` : null, first.phone]
            .filter(Boolean)
            .join(" · ");
          toast.success(
            fresh.length === 1
              ? `Yeni talep: ${first.fullName}`
              : `${fresh.length} yeni talep geldi`,
            {
              description: fresh.length === 1 ? desc || undefined : undefined,
              duration: 8000,
              action: {
                label: "Aç",
                onClick: () => router.push("/mesajlar"),
              },
            },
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
  }, [enabled, playChime, router]);

  return (
    <MessagesLiveContext.Provider value={{ unreadCount }}>
      {children}
    </MessagesLiveContext.Provider>
  );
}
