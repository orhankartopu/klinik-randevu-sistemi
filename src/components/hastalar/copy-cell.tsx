"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Copy, Check, MessageCircle } from "lucide-react";

/**
 * Telefon/WhatsApp değeri + kopyala butonu. `wa` true ise WhatsApp'ta aç bağlantısı da gösterir.
 */
export function CopyCell({ value, wa = false }: { value: string; wa?: boolean }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Kopyalandı: " + value);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Kopyalanamadı");
    }
  };

  // WhatsApp linki için rakamları çıkar (başında + varsa koru)
  const waNumber = value.replace(/[^\d]/g, "");

  return (
    <span className="inline-flex items-center gap-2">
      <span className="tabular-nums">{value}</span>
      {wa && waNumber.length >= 10 && (
        <a
          href={`https://wa.me/${waNumber}`}
          target="_blank"
          rel="noopener noreferrer"
          title="WhatsApp'ta aç"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 transition-colors hover:bg-emerald-100"
        >
          <MessageCircle className="h-4 w-4" />
        </a>
      )}
      <button
        type="button"
        onClick={copy}
        title="Kopyala"
        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700"
      >
        {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
      </button>
    </span>
  );
}
