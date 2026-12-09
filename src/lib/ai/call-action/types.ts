/**
 * AI Faz 1 domain tipleri. UI tiplerinden ayrıdır.
 * `RawCallInsight` = modelin ürettiği (güvenilmez) yapı.
 * `NormalizedSuggestion` = politika motorunun ürettiği (güvenli) yapı.
 */
import type {
  ConversationStatus, Objection, TreatmentSource, CandidateActionType,
  CallbackDateBasis, SuggestionGate,
} from "./config";

export type ConfidenceScored<T> = { value: T; confidence: number };

export type EvidenceItem = {
  field: string;
  excerpt: string;
  startOffset?: number;
  endOffset?: number;
};

/** Modelin structured output'u — HENÜZ DOĞRULANMAMIŞ / GÜVENİLMEZ. */
export type RawCallInsight = {
  schemaVersion: string;
  summary: string;
  language: string;
  treatment: { value: string | null; source: TreatmentSource; confidence: number };
  conversationStatus: ConfidenceScored<ConversationStatus>;
  objections: { primary: Objection; secondary: Objection[]; confidence: number };
  facts: {
    explicitAppointmentIntent: boolean;
    explicitCallbackRequest: boolean;
    requestedCallbackDate: string | null;
    requestedCallbackDateBasis: CallbackDateBasis;
    wantsEarlierSlot: boolean;
    explicitRejection: boolean;
    wrongNumber: boolean;
  };
  candidateAction: {
    type: CandidateActionType;
    requestedDate: string | null;
    priority: number;
    playbookKey: string | null;
  };
  confidence: { overall: number; action: number };
  evidence: EvidenceItem[];
  reviewFlags: string[];
};

/** Politika motorunun deterministik çıktısı — UYGULANABİLİR ve GÜVENLİ. */
export type NormalizedSuggestion = {
  gate: SuggestionGate; // draft | review | summary_only
  actionType: CandidateActionType; // no_action'a düşmüş olabilir
  /** YYYY-MM-DD (Europe/Istanbul) — belirsizse null (süperadmin seçmeli) */
  date: string | null;
  /** tarih gerekli ama modelden güvenli tarih gelmedi → süperadmin girmeli */
  needsDate: boolean;
  priority: number; // 0 normal | 1 yüksek | 2 acil
  /** doğrulanmış tedavi id'si (varsa) */
  treatmentId: number | null;
  playbookKey: string | null;
  /** onaylı playbook + özetten üretilmiş güvenli iç not (model serbest metni DEĞİL) */
  safeNote: string;
  reviewFlags: string[];
  /** politika neden aksiyonu düşürdü/işaretledi (denetim/şeffaflık) */
  policyNotes: string[];
};

/** Uygulanan gerçek aksiyon (AI önerisinden AYRI saklanır). */
export type AppliedAction = {
  type: CandidateActionType;
  date: string | null;
  priority: number;
  treatmentId: number | null;
  playbookKey: string | null;
  note: string;
  entityType: "recall" | "waitlist" | "appointment" | "interview" | null;
  entityId: number | null;
};
