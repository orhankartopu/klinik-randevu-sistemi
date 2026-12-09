import "server-only";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { inquiries, appState } from "@/lib/db/schema";

const SEG_CODES = ["TR", "AR", "EN", "FR", "FAR", "AZ", "GR", "IT", "RS", "RU", "RO", "BG", "ES"];
// Form adının ilk kelimesi kod değilse tam ad → kod eşlemesi
const SEG_ALIAS: Record<string, string> = {
  SERBIA: "RS", SRB: "RS", SR: "RS",
  GREECE: "GR", GRE: "GR", GREEK: "GR", YUNAN: "GR", YUNANCA: "GR",
  ITALY: "IT", ITALYA: "IT", ITALIA: "IT",
  RUSSIA: "RU", RUSYA: "RU",
  ROMANIA: "RO", ROMANYA: "RO",
  BULGARIA: "BG", BULGARISTAN: "BG",
  SPAIN: "ES", ESP: "ES", ISPANYA: "ES",
  ARABIC: "AR", ARAP: "AR", ARAPCA: "AR",
  FARSI: "FAR", PERSIAN: "FAR", FARSCA: "FAR",
  ENGLISH: "EN", ING: "EN", INGILIZCE: "EN",
  FRENCH: "FR", FRANSA: "FR", FRANSIZCA: "FR",
  AZERBAIJAN: "AZ", AZERBAYCAN: "AZ",
};
const STATE_KEY = "hubspot_last_uid";

/** Konu satırındaki form adının ilk kelimesinden dil/segment çıkarır. */
function segmentFromSubject(subject: string | undefined): string | null {
  if (!subject) return null;
  const m = subject.match(/"([^"]+)"/);
  const formName = (m ? m[1] : subject).trim();
  // Türkçe İ/ı dahil normalize et: sadece A-Z bırak
  const first = (formName.split(/\s+/)[0] || "")
    .toUpperCase()
    .replace(/İ/g, "I")
    .replace(/[^A-Z]/g, "");
  if (!first) return null;
  if (SEG_CODES.includes(first)) return first;
  return SEG_ALIAS[first] || null;
}

// Çok-dilli alan etiketleri (satır sonundaki * ve : temizlendikten sonra eşleşir)
const AD_LABEL = /^(ad|first name|prénom|prenom|nombre|prenume|имя|όνομα)$/i;
const SOYAD_LABEL = /^(soyad|last name|nom|apellidos?|фамилия|επώνυμο)$/i;
const COMBINED_NAME_LABEL =
  /^(ad[ıi]? ?soyad[ıi]?|adınız soyadınız|full name|name( surname| and surname)?|surname|nom( et prénom| complet)?|nome( e cognome| completo)?|cognome|nombre( completo| y apellidos)?|nume (și|si) prenume|prenume (și|si) nume|ime i prezime|ime( i)? prezime|имя фамилия|имя и фамилия|фамилия имя|име( и)? фамилия|ονοματεπώνυμο|الاسم( الكامل| واللقب)?)$/i;
const PHONE_LABEL =
  /^(tel\.?|telefon|telefonu|telephone|phone|téléphone|telefono|teléfono|broj telefona|телефон|тел\.?|телефонен номер|τηλέφωνο|رقم الهاتف|الهاتف|هاتف)$/i;

const stripLabel = (l: string) => l.replace(/[*:：\s]+$/, "").trim();
const looksLikePhone = (l: string) => {
  const digits = l.replace(/[^\d]/g, "");
  return /^\+?[\d\s()\-]{9,}$/.test(l) && digits.length >= 10 && digits.length <= 15;
};

/** HubSpot bildirim mailinden ad-soyad, telefon ve sayfa/tedavi bilgisini ayrıştırır. */
function parseHubspot(text: string): { fullName: string | null; phone: string | null; page: string | null } {
  const lines = (text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  let fullName: string | null = null;
  let page: string | null = null;

  // Sayfa/tedavi başlığı + (varsa) "X submitted a form on the page" biçimindeki ad
  const pageIdx = lines.findIndex((l) =>
    /submitted a form on the page|a form was submitted on the page/i.test(l),
  );
  if (pageIdx >= 0) {
    const m = lines[pageIdx].match(/^(.*?)\s+submitted a form on the page/i);
    if (m && m[1].trim()) fullName = m[1].trim();
    // Başlık satırı; URL kısmını (":https://...") at, sade başlık kalsın
    page = (lines[pageIdx + 1] || "").split(/:\s*https?:\/\//i)[0].trim() || null;
  }

  // Etiket→değer çiftlerinden ad-soyad (çok-dilli birleşik alan dahil)
  if (!fullName) {
    let ad: string | null = null;
    let soyad: string | null = null;
    let combined: string | null = null;
    for (let i = 0; i < lines.length - 1; i++) {
      const lbl = stripLabel(lines[i]);
      const val = stripLabel(lines[i + 1]);
      if (!val || PHONE_LABEL.test(val) || looksLikePhone(val)) continue;
      if (AD_LABEL.test(lbl)) ad = val;
      else if (SOYAD_LABEL.test(lbl)) soyad = val;
      else if (COMBINED_NAME_LABEL.test(lbl) && !combined) combined = val;
    }
    fullName = [ad, soyad].filter(Boolean).join(" ").trim() || combined || null;
  }

  let phone: string | null = null;
  for (const l of lines) {
    if (looksLikePhone(l)) {
      phone = l.replace(/\s+/g, "");
      break;
    }
  }
  return { fullName, phone, page };
}

/** parsed.date → İstanbul duvar-saati (naive) "YYYY-MM-DD HH:MM:SS". */
function istanbulNaive(d: Date | null | undefined): string {
  const dt = d && !isNaN(d.getTime()) ? d : new Date();
  // sv-SE -> "YYYY-MM-DD HH:MM:SS"
  return dt.toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" });
}

export type IntakeResult = {
  processed: number;
  created: number;
  segments: Record<string, number>;
  lastUid: number;
  error?: string;
};

export async function runMailIntake(): Promise<IntakeResult> {
  const result: IntakeResult = { processed: 0, created: 0, segments: {}, lastUid: 0 };
  if (!process.env.IMAP_HOST || !process.env.IMAP_USER || !process.env.IMAP_PASS) {
    return { ...result, error: "IMAP yapılandırılmamış (.env.prod: IMAP_HOST/USER/PASS)" };
  }
  const fromAllow = process.env.HUBSPOT_FROM || "notifications.hubspot.com";

  const client = new ImapFlow({
    host: process.env.IMAP_HOST,
    port: Number(process.env.IMAP_PORT || 993),
    secure: true,
    auth: { user: process.env.IMAP_USER, pass: process.env.IMAP_PASS },
    logger: false,
  });

  await client.connect();
  const lock = await client.getMailboxLock("INBOX");
  try {
    const st = await db.select().from(appState).where(eq(appState.key, STATE_KEY));
    let lastUid = st[0]?.value ? Number(st[0].value) : 0;

    // Hangi UID'ler işlenecek
    let uids: number[];
    if (lastUid > 0) {
      const found = await client.search({ from: fromAllow, uid: `${lastUid + 1}:*` }, { uid: true });
      // uid:* aralığı lastUid'i de döndürebilir; filtrele
      uids = (found || []).filter((u) => u > lastUid);
    } else {
      // İlk çalıştırma: yalnızca BUGÜN gelenleri işle (2127 eski maili çekme)
      const today = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
      today.setHours(0, 0, 0, 0);
      uids = (await client.search({ from: fromAllow, since: today }, { uid: true })) || [];
    }

    for (const uid of uids) {
      // Her mail kendi try'ında — tek bir bozuk mail tüm partiyi durdurmasın.
      // Tekrar önleme YALNIZCA aynı e-posta (messageId=extId) için; hiçbir gerçek lead düşmez.
      try {
        const msg = await client.fetchOne(uid, { source: true, envelope: true }, { uid: true });
        if (!msg || !msg.source) continue;
        result.processed++;

        const parsed = await simpleParser(msg.source as Buffer);
        const subject = parsed.subject || msg.envelope?.subject || "";
        const { fullName, phone, page } = parseHubspot(parsed.text || "");

        const segment = segmentFromSubject(subject);
        const extId = (parsed.messageId || `hs-${uid}`).slice(0, 255);
        const note = page ? `Web formu — ${page}` : "Web formu (HubSpot)";

        const res = await db
          .insert(inquiries)
          .values({
            fullName: fullName || "İsimsiz",
            phone: phone || null,
            source: "web",
            status: "yeni",
            segment,
            extId,
            requestNote: note,
            createdAt: sql`${istanbulNaive(parsed.date)}::timestamp`,
          })
          .onConflictDoNothing()
          .returning({ id: inquiries.id });

        if (res.length > 0) {
          result.created++;
          const s = segment || "?";
          result.segments[s] = (result.segments[s] || 0) + 1;
        }
      } catch {
        // Bu mail işlenemedi — atla, akışı durdurma (bir sonraki maile geç).
      }
      // Başarılı/başarısız fark etmez: ilerlemeyi kaydet ki takılıp kalmasın.
      if (uid > lastUid) lastUid = uid;
    }

    // Son UID'yi kaydet
    if (lastUid > 0) {
      await db
        .insert(appState)
        .values({ key: STATE_KEY, value: String(lastUid) })
        .onConflictDoUpdate({ target: appState.key, set: { value: String(lastUid) } });
    }
    result.lastUid = lastUid;
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
  return result;
}
