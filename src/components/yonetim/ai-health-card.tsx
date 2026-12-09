import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AiCallActionReadiness } from "@/lib/ai/call-action/readiness";

/**
 * Süperadmin AI Health kartı — YALNIZ okur/gösterir. Mode değiştirme butonu YOK
 * (bilinçli — bkz. görev bölüm 6). Hasta verisi/transcript/callLogId İÇERMEZ;
 * `getAiCallActionReadiness()`'in aggregate çıktısını birebir görselleştirir.
 */
type OverallLabel = "Hazır" | "Kısmen Hazır" | "Bloke" | "Bilinmiyor";

function overallLabel(r: AiCallActionReadiness): OverallLabel {
  if (r.stt.status === "unknown" && r.worker.status === "not_scheduled") return "Bilinmiyor";
  if (r.readiness.canEnableShadow) return "Hazır";
  if (r.stt.status === "blocked" || r.worker.status === "blocked") return "Bloke";
  return "Kısmen Hazır";
}

const OVERALL_UI: Record<OverallLabel, { icon: typeof CheckCircle2; tone: string }> = {
  "Hazır": { icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  "Kısmen Hazır": { icon: AlertTriangle, tone: "bg-amber-50 text-amber-700 ring-amber-200" },
  "Bloke": { icon: XCircle, tone: "bg-rose-50 text-rose-700 ring-rose-200" },
  "Bilinmiyor": { icon: HelpCircle, tone: "bg-slate-100 text-slate-600 ring-slate-200" },
};

const STT_STATUS_LABEL: Record<AiCallActionReadiness["stt"]["status"], string> = {
  healthy: "Sağlıklı", degraded: "Zayıflamış", blocked: "Bloke", unknown: "Bilinmiyor",
};
const STT_STATUS_TONE: Record<AiCallActionReadiness["stt"]["status"], string> = {
  healthy: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  degraded: "bg-amber-50 text-amber-700 ring-amber-200",
  blocked: "bg-rose-50 text-rose-700 ring-rose-200",
  unknown: "bg-slate-100 text-slate-600 ring-slate-200",
};
const WORKER_STATUS_LABEL: Record<AiCallActionReadiness["worker"]["status"], string> = {
  not_scheduled: "Kurulu değil", ready: "Hazır (boşta)", running: "Çalışıyor", blocked: "Bloke",
};

const BLOCKER_LABEL: Record<string, string> = {
  STT_NO_RECENT_TRANSCRIPTS: "Son pencerede yeterli transkript yok",
  STT_SUCCESS_RATE_LOW: "STT başarı oranı eşiğin altında",
  STT_INSUFFICIENT_QUOTA: "OpenAI STT kredisi/kotası bitmiş",
  STT_AUTH_ERROR: "OpenAI STT kimlik doğrulama hatası (API anahtarı)",
  WORKER_NOT_SCHEDULED: "AI worker cron'u kurulmamış (hiç çalışmamış)",
  WORKER_BLOCKED: "AI worker son turda hata verdi / takılı kaldı",
  CRON_TOKEN_MISSING: "AI_CALL_ACTION_CRON_TOKEN tanımlı değil",
  SUGGESTIONS_TABLE_MISSING: "call_ai_suggestions tablosu yok (migration uygulanmamış)",
  PROVIDER_CONFIG_MISSING: "ANTHROPIC_API_KEY tanımlı değil",
  DAILY_LIMITS_INVALID: "Günlük çağrı/maliyet limitleri geçersiz",
  RETENTION_GATE_NOT_DOCUMENTED: "Saklama (retention) politikası onaylanmamış",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
}
function fmtPercent(rate: number): string {
  return `${Math.round(rate * 1000) / 10}%`;
}

function sttBannerMessages(r: AiCallActionReadiness): string[] {
  const msgs: string[] = [];
  if (r.stt.status === "blocked" || r.stt.status === "degraded") {
    msgs.push("AI Çağrı→Aksiyon şu anda yeni veri üretemiyor. Son dönemde işlenebilir transkript bulunamadı.");
  }
  if (r.stt.topErrorCode === "STT_INSUFFICIENT_QUOTA") {
    msgs.push("OpenAI STT kotası veya kredi durumu nedeniyle transkript üretimi durmuş olabilir. OpenAI hesap ve faturalandırma durumu kontrol edilmelidir.");
  } else if (r.stt.topErrorCode === "STT_AUTH_ERROR") {
    msgs.push("OpenAI STT kimlik doğrulaması başarısız oluyor olabilir. API anahtarı/erişim yapılandırması kontrol edilmelidir.");
  }
  return msgs;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-slate-800">{value}</p>
    </div>
  );
}

export function AiHealthCard({ readiness }: { readiness: AiCallActionReadiness }) {
  const overall = overallLabel(readiness);
  const O = OVERALL_UI[overall];
  const banners = sttBannerMessages(readiness);

  return (
    <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-slate-700">AI Faz 1 — Sistem Sağlığı</p>
          <p className="text-xs text-slate-400">Yalnız süperadmin · hasta verisi içermez · salt-okunur</p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ring-1 ring-inset", O.tone)}>
          <O.icon className="h-3.5 w-3.5" /> {overall}
        </span>
      </div>

      {banners.length > 0 && (
        <div className="space-y-1.5 rounded-xl bg-amber-50/70 p-3 ring-1 ring-amber-200">
          {banners.map((m, i) => (
            <p key={i} className="flex items-start gap-2 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {m}
            </p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
        <Stat label="Mode" value={readiness.mode} />
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">STT Durumu</p>
          <span className={cn("mt-0.5 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset", STT_STATUS_TONE[readiness.stt.status])}>
            {STT_STATUS_LABEL[readiness.stt.status]}
          </span>
        </div>
        <Stat label="Son başarılı transkript" value={fmtDate(readiness.stt.lastSuccessfulTranscriptAt)} />
        <Stat label="Son 24s çağrı" value={String(readiness.stt.callsLast24h)} />
        <Stat label="Son 24s transkript" value={String(readiness.stt.transcriptsLast24h)} />
        <Stat label="STT başarı oranı" value={fmtPercent(readiness.stt.successRate)} />
        <Stat label="En sık STT hatası" value={readiness.stt.topErrorCode ?? "—"} />
        <Stat label="Worker durumu" value={WORKER_STATUS_LABEL[readiness.worker.status]} />
        <Stat label="Worker son çalışma" value={fmtDate(readiness.worker.lastRunAt)} />
        <Stat label="Son suggestion" value={fmtDate(readiness.suggestions.lastSuggestionAt)} />
        <Stat label="Son 24s tamamlanan" value={String(readiness.suggestions.completedLast24h)} />
        <Stat label="Son 24s geçersiz" value={String(readiness.suggestions.invalidLast24h)} />
        <Stat label="Son 24s hatalı" value={String(readiness.suggestions.failedLast24h)} />
        <Stat label="Günlük çağrı limiti" value={String(readiness.limits.dailyCallCap)} />
        <Stat label="Günlük maliyet limiti" value={`$${readiness.limits.dailyCostCapUsd.toFixed(2)}`} />
        <Stat label="Bugün kullanılan kota" value={`${readiness.usageToday.completed} / ${readiness.limits.dailyCallCap}`} />
        <Stat label="Bugün tahmini maliyet" value={`$${readiness.usageToday.costUsd.toFixed(4)}`} />
      </div>

      <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600">
          Shadow&apos;a geçiş hazırlığı:{" "}
          <span className={readiness.readiness.canEnableShadow ? "text-emerald-600" : "text-rose-600"}>
            {readiness.readiness.canEnableShadow ? "Hazır" : "Bloke"}
          </span>
        </p>
        {readiness.readiness.blockers.length > 0 ? (
          <ul className="space-y-1 text-xs text-slate-600">
            {readiness.readiness.blockers.map((b) => (
              <li key={b} className="flex items-start gap-1.5">
                <span className="text-rose-400">•</span> {BLOCKER_LABEL[b] ?? b}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-400">Aktif blocker yok.</p>
        )}
      </div>
    </div>
  );
}
