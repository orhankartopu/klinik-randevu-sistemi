"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { MessageCircleWarning } from "lucide-react";

/**
 * Yeni kaydedilen hastada görüşme girilmeden sayfadan çıkılmasını ENGELLER (zorunlu).
 * `active` true iken: üstte uyarı bandı + uygulama içi tüm link/geri gezinmelerini bloklar,
 * sekme kapatmada tarayıcı uyarısı çıkar. Görüşme eklenince sayfa yenilenir, guard kapanır.
 */
export function GorusmeGuard({ active }: { active: boolean }) {
  useEffect(() => {
    if (!active) return;

    const warn = () =>
      toast.error("Bu hasta için önce görüşme eklemelisiniz. Görüşme girmeden çıkamazsınız.", {
        duration: 4000,
      });

    // Sekme kapatma / yenileme / adres çubuğu (tarayıcı yerel uyarısı)
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    // Uygulama içi link tıklamaları (sidebar, "Hastalar" geri linki, topbar vb.) — tamamen engelle
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // Aynı sayfada kalıyorsa (aynı hasta) engelleme
      if (url.pathname === window.location.pathname) return;

      // Görüşme eklenmeden çıkışa izin yok
      e.preventDefault();
      e.stopPropagation();
      warn();
    };

    // Tarayıcı geri/ileri tuşu ile çıkışı da engelle
    const onPopState = () => {
      history.pushState(null, "", window.location.href);
      warn();
    };

    history.pushState(null, "", window.location.href);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onClick, true); // capture: Link'ten önce yakala
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick, true);
    };
  }, [active]);

  if (!active) return null;

  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
      <MessageCircleWarning className="h-5 w-5 shrink-0 text-amber-500" />
      <p>
        <strong>Görüşme kaydı zorunlu.</strong> Bu hasta için bir görüşme eklemeden
        sayfadan çıkamazsınız. Lütfen aşağıdaki <strong>Görüşme Ekle</strong> ile görüşmeyi kaydedin.
      </p>
    </div>
  );
}
