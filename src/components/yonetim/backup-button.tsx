"use client";

import { useState } from "react";
import { Download, Loader2, Database } from "lucide-react";
import { toast } from "sonner";

export function BackupButton() {
  const [loading, setLoading] = useState(false);

  const download = () => {
    setLoading(true);
    toast.info("Yedek hazırlanıyor, indirme birazdan başlayacak…");
    // Content-Disposition: attachment → tarayıcı dosyayı indirir, sayfa değişmez
    window.location.href = "/api/yedek/indir";
    // Dump birkaç saniye sürebilir; butonu makul sürede geri aç
    setTimeout(() => setLoading(false), 8000);
  };

  return (
    <button
      onClick={download}
      disabled={loading}
      className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:opacity-60"
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
      {loading ? "Hazırlanıyor…" : "Yedeği İndir (.sql.gz)"}
      {!loading && <Database className="h-4 w-4 opacity-70" />}
    </button>
  );
}
