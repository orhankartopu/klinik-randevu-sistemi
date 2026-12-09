/**
 * CallActionPolicy — DETERMİNİSTİK politika motoru.
 * Mimari ilke: AI karar veren tek otorite DEĞİLDİR. AI gerçekleri çıkarır;
 * bu motor onları doğrular, güvenli bir aksiyona indirger ya da düşürür.
 * İş kuralları burada (TypeScript'te), modelde değil.
 */
import { CONFIDENCE, DATE_RULES } from "./config";
import type { CandidateActionType, SuggestionGate } from "./config";
import type { RawCallInsight, NormalizedSuggestion } from "./types";
import { resolvePlaybook } from "./playbooks";
import { istanbulToday, isValidDateStr, isPast, isTooFar, dayDiff } from "./dates";

export type PolicyContext = {
  now: Date;
  /** tedavi adı(lc, tr) → id — modelin tedavisini DOĞRULAMAK için */
  treatmentByName: Map<string, number>;
};

function addDaysISO(baseISO: string, n: number): string {
  const d = new Date(`${baseISO}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Callback tarihini güvenli biçimde çöz. needsDate=true → süperadmin onaylamadan uygulanamaz. */
function resolveCallbackDate(
  insight: RawCallInsight, now: Date, defaultDays: number,
): { date: string; needsDate: boolean; flags: string[] } {
  const flags: string[] = [];
  const today = istanbulToday(now);
  const fallback = addDaysISO(today, defaultDays);
  const basis = insight.facts.requestedCallbackDateBasis;
  const candidate = insight.facts.requestedCallbackDate ?? insight.candidateAction.requestedDate;

  if (candidate && isValidDateStr(candidate)) {
    if (isPast(candidate, now)) { flags.push("past_date_rejected"); return { date: fallback, needsDate: true, flags }; }
    if (isTooFar(candidate, now)) { flags.push("too_far_rejected"); return { date: fallback, needsDate: true, flags }; }
    if (basis === "explicit") return { date: candidate, needsDate: false, flags };
    // relative/inferred → öneri olarak koy ama süperadmin onaylasın
    flags.push("callback_date_relative");
    return { date: candidate, needsDate: true, flags };
  }
  flags.push("date_inferred_default");
  return { date: fallback, needsDate: true, flags };
}

/**
 * AI çıkarımını güvenli, uygulanabilir bir öneriye normalize eder.
 * Serbest satış/tıbbi metin ASLA geçmez — not yalnız playbook + tarafsız özetten üretilir.
 */
export function normalizeSuggestion(insight: RawCallInsight, ctx: PolicyContext): NormalizedSuggestion {
  const policyNotes: string[] = [];
  const flags = [...insight.reviewFlags];

  // 1) Güven kapısı (overall)
  const overall = insight.confidence.overall;
  let gate: SuggestionGate =
    overall >= CONFIDENCE.draft ? "draft" : overall >= CONFIDENCE.reviewNeeded ? "review" : "summary_only";

  // 2) Tedavi doğrulama — ASLA tahmin etme
  let treatmentId: number | null = null;
  if (insight.treatment.value && insight.treatment.source !== "unknown") {
    const found = ctx.treatmentByName.get(insight.treatment.value.toLocaleLowerCase("tr"));
    if (found) treatmentId = found;
    else flags.push("treatment_unresolved");
  } else if (insight.treatment.source === "unknown") {
    flags.push("treatment_unknown");
  }

  // 3) Aday aksiyonu güvenli aksiyona indirge
  const status = insight.conversationStatus.value;
  let actionType: CandidateActionType = insight.candidateAction.type;
  let needsDate = false;
  let date: string | null = null;

  const playbook = resolvePlaybook(insight.objections.primary, status);

  // 3a) summary_only kapısı → hiçbir aksiyon
  if (gate === "summary_only") {
    actionType = "no_action";
    policyNotes.push("düşük genel güven → yalnız özet");
  } else if (insight.confidence.action < CONFIDENCE.actionFloor && actionType !== "no_action") {
    // 3b) Aksiyon güveni düşük → aksiyonu düşür, özet kalsın
    actionType = "no_action";
    flags.push("low_confidence_action");
    policyNotes.push("aksiyon güveni eşik altında → no_action");
  } else {
    // 3c) Tip-özel güvenlik kuralları
    switch (actionType) {
      case "callback": {
        const r = resolveCallbackDate(insight, ctx.now, playbook.defaultFollowupDays);
        date = r.date; needsDate = r.needsDate; flags.push(...r.flags);
        break;
      }
      case "waitlist":
        if (!insight.facts.wantsEarlierSlot) {
          actionType = "no_action";
          policyNotes.push("bekleme önerisi ama 'erken slot' isteği yok → düşürüldü");
        }
        break;
      case "appointment_draft":
        // AI ASLA doğrudan randevu oluşturmaz; yalnız açık niyet varsa TASLAK açılır
        if (!insight.facts.explicitAppointmentIntent) {
          actionType = "no_action";
          policyNotes.push("randevu taslağı ama açık randevu niyeti yok → düşürüldü");
        }
        break;
      case "close_review":
        if (!insight.facts.explicitRejection && !insight.facts.wrongNumber) {
          actionType = "no_action";
          policyNotes.push("kapanış önerisi ama açık ret/yanlış numara yok → düşürüldü");
        }
        break;
      case "no_action":
      default:
        break;
    }
  }

  // 4) Aksiyon düştüyse kapı en fazla "review" (özet gösterilir)
  if (actionType === "no_action" && gate === "draft") gate = "review";

  // 5) Güvenli not — SADECE playbook + tarafsız özet (model serbest metni DEĞİL)
  const safeNote =
    actionType === "no_action"
      ? ""
      : `${playbook.title}: ${playbook.guidance} · Özet: ${insight.summary.slice(0, 220)}`;

  return {
    gate,
    actionType,
    date,
    needsDate,
    priority: insight.candidateAction.priority,
    treatmentId,
    playbookKey: actionType === "no_action" ? null : playbook.key,
    safeNote,
    reviewFlags: [...new Set(flags)].slice(0, 16),
    policyNotes,
  };
}

/** Uygulama anı ikinci savunma: aksiyon gerçekten uygulanabilir mi? */
export function isApplicable(n: NormalizedSuggestion, now: Date): { ok: boolean; reason?: string } {
  if (n.actionType === "no_action") return { ok: false, reason: "no_action" };
  if (n.gate === "summary_only") return { ok: false, reason: "summary_only" };
  if ((n.actionType === "callback") && n.date) {
    if (isPast(n.date, now)) return { ok: false, reason: "geçmiş tarih" };
    if (dayDiff(istanbulToday(now), n.date) > DATE_RULES.maxCallbackDays) return { ok: false, reason: "çok uzak tarih" };
  }
  if (n.needsDate && !n.date) return { ok: false, reason: "tarih gerekli" };
  return { ok: true };
}
