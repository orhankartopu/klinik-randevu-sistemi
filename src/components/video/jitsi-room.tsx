"use client";

import { useEffect, useRef } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    JitsiMeetExternalAPI?: any;
  }
}

/**
 * Self-host Jitsi odasını `external_api.js` (iframe API) ile gömer.
 * JWT sunucuda üretilir; bu bileşen yalnızca katılımı başlatır.
 * Marka: koyu sidebar rengi arka plan, Jitsi filigranları gizli.
 */
export function JitsiRoom({
  domain,
  room,
  jwt,
  displayName,
  onEnd,
}: {
  domain: string;
  room: string;
  jwt: string;
  displayName: string;
  onEnd?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const apiRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;

    function start() {
      if (cancelled || !ref.current || !window.JitsiMeetExternalAPI) return;
      const api = new window.JitsiMeetExternalAPI(domain, {
        roomName: room,
        jwt,
        parentNode: ref.current,
        userInfo: { displayName },
        // Arayüz dili Türkçe (hata mesajları, "görüşmeden ayrıldınız", araç
        // ipuçları dahil). lang + defaultLanguage + LANG_DETECTION:false birlikte,
        // tarayıcı dili İngilizce olsa bile Türkçe'ye sabitler.
        lang: "tr",
        configOverwrite: {
          defaultLanguage: "tr",
          prejoinPageEnabled: false,
          disableDeepLinking: true,
          startWithAudioMuted: false,
          startWithVideoMuted: false,
          enableClosePage: false,
          // Düşük gecikme + bozulmayan ses için: ses katmanı son-N dışı kalmasın.
          enableLayerSuspension: true,
          disableReactions: true,
        },
        interfaceConfigOverwrite: {
          LANG_DETECTION: false,
          MOBILE_APP_PROMO: false,
          SHOW_JITSI_WATERMARK: false,
          SHOW_WATERMARK_FOR_GUESTS: false,
          DEFAULT_BACKGROUND: "#1f2437",
          TOOLBAR_BUTTONS: [
            "microphone",
            "camera",
            "desktop",
            "tileview",
            "hangup",
            "fullscreen",
            "settings",
            "chat",
          ],
        },
      });
      apiRef.current = api;
      api.addEventListener("readyToClose", () => onEnd?.());
    }

    const SRC = `https://${domain}/external_api.js`;
    if (window.JitsiMeetExternalAPI) {
      start();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(`script[data-jitsi="1"]`);
      if (existing) {
        existing.addEventListener("load", start);
      } else {
        const s = document.createElement("script");
        s.src = SRC;
        s.async = true;
        s.dataset.jitsi = "1";
        s.onload = start;
        document.body.appendChild(s);
      }
    }

    return () => {
      cancelled = true;
      try {
        apiRef.current?.dispose?.();
      } catch {
        /* yut */
      }
    };
  }, [domain, room, jwt, displayName, onEnd]);

  return <div ref={ref} className="h-full w-full" />;
}
