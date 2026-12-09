/**
 * Onaylı playbook kaydı. AI "değer anlat / kampanya hatırlat / taksit sun" gibi
 * KONTROLSÜZ serbest metin ÜRETEMEZ; yalnız buradaki anahtarlardan birini seçer.
 * Notlar SÜPERADMIN için iç operasyon yönergesidir — hastaya gönderilmez,
 * fiyat/indirim/kampanya/tıbbi vaat İÇERMEZ.
 */
import type { Objection } from "./config";

export type Playbook = {
  key: string;
  title: string;
  /** süperadmine operasyonel yönerge (iç not) */
  guidance: string;
  /** güvenli varsayılan takip süresi (gün) */
  defaultFollowupDays: number;
  /** hangi durumlarda uygulanabilir */
  appliesWhen: string;
};

export const PLAYBOOKS: Record<string, Playbook> = {
  price_objection_followup: {
    key: "price_objection_followup",
    title: "Fiyat itirazı takibi",
    guidance: "Değer ve süreç netliğini öne çıkar; hastaya somut fiyat/indirim taahhüdü VERME. Uygun ödeme seçeneklerini kliniğin onaylı çerçevesinde konuş.",
    defaultFollowupDays: 3,
    appliesWhen: "primaryObjection=fiyat",
  },
  distance_objection_followup: {
    key: "distance_objection_followup",
    title: "Mesafe itirazı takibi",
    guidance: "Ulaşım/konaklama/tek-günde-işlem gibi somut kolaylıkları operasyonel olarak konuş; taahhüt uydurma.",
    defaultFollowupDays: 3,
    appliesWhen: "primaryObjection=mesafe",
  },
  fear_objection_followup: {
    key: "fear_objection_followup",
    title: "Korku/tereddüt takibi",
    guidance: "Empati kur, süreci net ve sakin anlat; tıbbi garanti/başarı vaadi VERME.",
    defaultFollowupDays: 2,
    appliesWhen: "primaryObjection=korku",
  },
  trust_objection_followup: {
    key: "trust_objection_followup",
    title: "Güven itirazı takibi",
    guidance: "Referans/uzmanlık bilgisini kliniğin onaylı çerçevesinde paylaş; abartılı iddia kurma.",
    defaultFollowupDays: 3,
    appliesWhen: "primaryObjection=guven",
  },
  thinking_followup: {
    key: "thinking_followup",
    title: "'Düşüneceğim' takibi",
    guidance: "Net bir gün-saat teklif et; küçük bir taahhüt (ör. yer ayırma) öner. Baskı kurma.",
    defaultFollowupDays: 3,
    appliesWhen: "status=dusunuyor",
  },
  time_objection_followup: {
    key: "time_objection_followup",
    title: "Zaman/uygunluk takibi",
    guidance: "Hastanın müsait zamanını öğren, esnek slot öner.",
    defaultFollowupDays: 4,
    appliesWhen: "primaryObjection=zaman",
  },
  no_answer_retry: {
    key: "no_answer_retry",
    title: "Ulaşılamadı — tekrar dene",
    guidance: "Farklı saat diliminde tekrar ara; ısrarcı ama rahatsız edici olma.",
    defaultFollowupDays: 1,
    appliesWhen: "status=ulasilamadi",
  },
  generic_followup: {
    key: "generic_followup",
    title: "Genel takip",
    guidance: "Çağrı özetine göre uygun takip yap.",
    defaultFollowupDays: 3,
    appliesWhen: "varsayılan",
  },
};

/** İtiraz/duruma göre onaylı playbook seç (deterministik — model seçimine güvenmez). */
export function resolvePlaybook(objection: Objection, status: string): Playbook {
  const byObjection: Partial<Record<Objection, string>> = {
    fiyat: "price_objection_followup",
    mesafe: "distance_objection_followup",
    korku: "fear_objection_followup",
    guven: "trust_objection_followup",
    zaman: "time_objection_followup",
    ulasilamadi: "no_answer_retry",
  };
  if (status === "ulasilamadi") return PLAYBOOKS.no_answer_retry;
  const key = byObjection[objection];
  if (key && PLAYBOOKS[key]) return PLAYBOOKS[key];
  if (status === "dusunuyor") return PLAYBOOKS.thinking_followup;
  return PLAYBOOKS.generic_followup;
}
