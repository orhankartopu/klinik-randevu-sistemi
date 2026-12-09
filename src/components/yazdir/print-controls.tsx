"use client";

import { useEffect, useRef } from "react";
import { Printer, X } from "lucide-react";

/**
 * Çıktı sayfalarının üst araç çubuğu (baskıda gizlenir).
 * auto=true ise sayfa açılınca bir kez otomatik yazdırma penceresi açar.
 */
export function PrintControls({ auto = false }: { auto?: boolean }) {
  const done = useRef(false);
  useEffect(() => {
    if (auto && !done.current) {
      done.current = true;
      const t = setTimeout(() => window.print(), 600);
      return () => clearTimeout(t);
    }
  }, [auto]);

  return (
    <div className="no-print sticky top-0 z-10 mb-6 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/80 px-4 py-3 backdrop-blur">
      <p className="text-sm text-slate-500">
        Yazdırma penceresinde <strong>Hedef: PDF olarak kaydet</strong> seçerek PDF alabilirsiniz.
      </p>
      <div className="flex items-center gap-2">
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600"
        >
          <Printer className="h-4 w-4" />
          Yazdır / PDF
        </button>
        <button
          onClick={() => window.close()}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
        >
          <X className="h-4 w-4" />
          Kapat
        </button>
      </div>
    </div>
  );
}
