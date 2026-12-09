import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointments, patients, users, inquiries, segmentRoutes, nurseFollowupNotes, treatments } from "@/lib/db/schema";
import { getWaitingRoomRaw } from "@/lib/data/video";

/**
 * Canlı bildirimler için paylaşımlı sunucu-taraflı yoklama + SSE dağıtım merkezi.
 * Amaç: her istemcinin ayrı ayrı DB'yi yoklaması yerine (N istemci × 20sn) tek bir
 * döngü DB'yi yoklar (3sn), bağlı tüm istemcilere anlık (SSE) dağıtır. Bağlı istemci
 * yoksa döngü durur (boşuna DB yoklamaz). Tek Node süreci varsayımıyla (bkz.
 * compose.server.yml — replica yok) bellek-içi singleton güvenlidir.
 */

const POLL_MS = 3000;
const TZ = "Europe/Istanbul";

/* ------------------------------------------------------------------ */
/*  Randevu/işlem güncellemeleri ("updates")                           */
/* ------------------------------------------------------------------ */

export type UpdateItem = {
  id: number;
  patientId: number;
  patientName: string | null;
  type: string;
  date: string;
  time: string;
  createdAt: Date;
  repName: string | null;
};

type UpdatesClient = {
  isAdmin: boolean;
  centerId: number | null;
  send: (payload: { maxId: number; todayCount: number; items: UpdateItem[] }) => void;
};

const updatesClients = new Set<UpdatesClient>();
let updatesTimer: ReturnType<typeof setInterval> | null = null;

async function fetchUpdatesRaw() {
  const createdToday = sql`${appointments.createdAt}::date = (now() AT TIME ZONE ${TZ})::date`;
  const [items, countRows] = await Promise.all([
    db
      .select({
        id: appointments.id,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        type: appointments.type,
        date: appointments.date,
        time: appointments.time,
        createdAt: appointments.createdAt,
        repName: users.name,
        centerId: appointments.centerId,
      })
      .from(appointments)
      .leftJoin(patients, eq(patients.id, appointments.patientId))
      .leftJoin(users, eq(users.id, appointments.representativeId))
      .where(createdToday)
      .orderBy(desc(appointments.id))
      .limit(25),
    db
      .select({ centerId: appointments.centerId, n: sql<number>`count(*)::int` })
      .from(appointments)
      .where(createdToday)
      .groupBy(appointments.centerId),
  ]);
  return { items, countRows };
}

/** REST route (/api/live/updates) da bunu kullanır — tek istemcilik, oturuma göre filtreli anlık kesit. */
export async function getUpdatesSnapshot(session: { role: string; centerId: number | null }) {
  const { items, countRows } = await fetchUpdatesRaw();
  const scoped = session.role !== "admin" && session.role !== "superadmin" && session.centerId;
  const filtered = scoped ? items.filter((i) => i.centerId === session.centerId) : items;
  const todayCount = scoped
    ? countRows.find((r) => r.centerId === session.centerId)?.n ?? 0
    : countRows.reduce((a, r) => a + r.n, 0);
  const maxId = items.length > 0 ? items[0].id : 0;
  return { maxId, todayCount, items: filtered.map(({ centerId: _c, ...rest }) => rest) };
}

async function pollUpdates() {
  if (updatesClients.size === 0) return;
  try {
    const { items, countRows } = await fetchUpdatesRaw();
    const maxId = items.length > 0 ? items[0].id : 0;
    const totalCount = countRows.reduce((a, r) => a + r.n, 0);
    for (const c of updatesClients) {
      const scoped = !c.isAdmin && c.centerId;
      const filtered = scoped ? items.filter((i) => i.centerId === c.centerId) : items;
      const todayCount = scoped ? countRows.find((r) => r.centerId === c.centerId)?.n ?? 0 : totalCount;
      c.send({ maxId, todayCount, items: filtered.map(({ centerId: _c, ...rest }) => rest) });
    }
  } catch {
    /* DB gecici hata — bir sonraki turda dener */
  }
}

export function subscribeUpdates(client: UpdatesClient) {
  updatesClients.add(client);
  if (!updatesTimer) {
    updatesTimer = setInterval(pollUpdates, POLL_MS);
    pollUpdates();
  } else {
    pollUpdates();
  }
}

export function unsubscribeUpdates(client: UpdatesClient) {
  updatesClients.delete(client);
  if (updatesClients.size === 0 && updatesTimer) {
    clearInterval(updatesTimer);
    updatesTimer = null;
  }
}

/* ------------------------------------------------------------------ */
/*  Gelen talep güncellemeleri ("messages")                            */
/* ------------------------------------------------------------------ */

export type MessageItem = {
  id: number;
  fullName: string;
  phone: string | null;
  segment: string | null;
  requestNote: string | null;
  createdAt: Date;
};

type MessagesClient = {
  isAdmin: boolean;
  segments: string[]; // bos + isAdmin=false => hicbir talep gorunmez
  send: (payload: { maxId: number; unreadCount: number; items: MessageItem[] }) => void;
};

const messagesClients = new Set<MessagesClient>();
let messagesTimer: ReturnType<typeof setInterval> | null = null;

const MESSAGES_WHERE: SQL = and(eq(inquiries.status, "yeni"), isNotNull(inquiries.segment))!;

async function fetchMessagesRaw() {
  const [items, countRows] = await Promise.all([
    db
      .select({
        id: inquiries.id,
        fullName: inquiries.fullName,
        phone: inquiries.phone,
        segment: inquiries.segment,
        requestNote: inquiries.requestNote,
        createdAt: inquiries.createdAt,
      })
      .from(inquiries)
      .where(MESSAGES_WHERE)
      .orderBy(desc(inquiries.id))
      .limit(50),
    db
      .select({ segment: inquiries.segment, n: sql<number>`count(*)::int` })
      .from(inquiries)
      .where(MESSAGES_WHERE)
      .groupBy(inquiries.segment),
  ]);
  return { items, countRows };
}

/** REST route (/api/live/messages) icin — oturuma gore (segment_routes) filtreli anlik kesit. */
export async function getMessagesSnapshot(session: { id: number; role: string }) {
  const isAdmin = session.role === "admin" || session.role === "superadmin";
  let segments: string[] = [];
  if (!isAdmin) {
    const rows = await db
      .select({ segment: segmentRoutes.segment })
      .from(segmentRoutes)
      .where(eq(segmentRoutes.userId, session.id));
    segments = rows.map((r) => r.segment);
    if (segments.length === 0) return { maxId: 0, unreadCount: 0, items: [] as MessageItem[] };
  }
  const { items, countRows } = await fetchMessagesRaw();
  const filtered = isAdmin ? items : items.filter((i) => i.segment && segments.includes(i.segment));
  const unreadCount = isAdmin
    ? countRows.reduce((a, r) => a + r.n, 0)
    : countRows.filter((r) => r.segment && segments.includes(r.segment)).reduce((a, r) => a + r.n, 0);
  const maxId = items.length > 0 ? items[0].id : 0;
  return { maxId, unreadCount, items: filtered.slice(0, 15) };
}

async function pollMessages() {
  if (messagesClients.size === 0) return;
  try {
    const { items, countRows } = await fetchMessagesRaw();
    const maxId = items.length > 0 ? items[0].id : 0;
    const totalCount = countRows.reduce((a, r) => a + r.n, 0);
    for (const c of messagesClients) {
      const filtered = c.isAdmin ? items : items.filter((i) => i.segment && c.segments.includes(i.segment));
      const unreadCount = c.isAdmin
        ? totalCount
        : countRows.filter((r) => r.segment && c.segments.includes(r.segment)).reduce((a, r) => a + r.n, 0);
      c.send({ maxId, unreadCount, items: filtered.slice(0, 15) });
    }
  } catch {
    /* DB gecici hata — bir sonraki turda dener */
  }
}

export function subscribeMessages(client: MessagesClient) {
  messagesClients.add(client);
  if (!messagesTimer) {
    messagesTimer = setInterval(pollMessages, POLL_MS);
    pollMessages();
  } else {
    pollMessages();
  }
}

export function unsubscribeMessages(client: MessagesClient) {
  messagesClients.delete(client);
  if (messagesClients.size === 0 && messagesTimer) {
    clearInterval(messagesTimer);
    messagesTimer = null;
  }
}

/* ------------------------------------------------------------------ */
/*  Hemşire notu düzeltmeleri ("corrections")                          */
/*  Bir not zaten temsilci tarafından planlandıktan (kilitlendikten)   */
/*  sonra hemşire eksik/hatalı yazdığını fark edip düzeltme eklerse,   */
/*  bu buradan tüm bağlı temsilci/admin istemcilerine anlık push olur. */
/* ------------------------------------------------------------------ */

export type CorrectionItem = {
  noteId: number;
  appointmentId: number;
  patientId: number;
  patientName: string | null;
  treatmentName: string | null;
  correctionNote: string | null;
  nurseName: string | null;
  correctionAt: Date | null;
};

type CorrectionsClient = {
  send: (payload: { maxId: number; unreadCount: number; items: CorrectionItem[] }) => void;
};

const correctionsClients = new Set<CorrectionsClient>();
let correctionsTimer: ReturnType<typeof setInterval> | null = null;

const CORRECTIONS_WHERE: SQL = and(
  isNotNull(nurseFollowupNotes.correctionNote),
  isNull(nurseFollowupNotes.correctionAcknowledgedAt),
)!;

async function fetchCorrectionsRaw() {
  const items = await db
    .select({
      noteId: nurseFollowupNotes.id,
      appointmentId: nurseFollowupNotes.appointmentId,
      patientId: nurseFollowupNotes.patientId,
      patientName: patients.fullName,
      treatmentName: treatments.name,
      correctionNote: nurseFollowupNotes.correctionNote,
      nurseName: users.name,
      correctionAt: nurseFollowupNotes.correctionAt,
    })
    .from(nurseFollowupNotes)
    .innerJoin(patients, eq(patients.id, nurseFollowupNotes.patientId))
    .innerJoin(appointments, eq(appointments.id, nurseFollowupNotes.appointmentId))
    .leftJoin(treatments, eq(treatments.id, appointments.treatmentId))
    .leftJoin(users, eq(users.id, nurseFollowupNotes.nurseId))
    .where(CORRECTIONS_WHERE)
    .orderBy(desc(nurseFollowupNotes.correctionAt))
    .limit(50);
  return items;
}

/** REST route (/api/live/corrections) icin — anlik kesit. */
export async function getCorrectionsSnapshot() {
  const items = await fetchCorrectionsRaw();
  const maxId = items.length > 0 ? items[0].noteId : 0;
  return { maxId, unreadCount: items.length, items };
}

async function pollCorrections() {
  if (correctionsClients.size === 0) return;
  try {
    const items = await fetchCorrectionsRaw();
    const maxId = items.length > 0 ? items[0].noteId : 0;
    for (const c of correctionsClients) {
      c.send({ maxId, unreadCount: items.length, items });
    }
  } catch {
    /* DB gecici hata — bir sonraki turda dener */
  }
}

export function subscribeCorrections(client: CorrectionsClient) {
  correctionsClients.add(client);
  if (!correctionsTimer) {
    correctionsTimer = setInterval(pollCorrections, POLL_MS);
    pollCorrections();
  } else {
    pollCorrections();
  }
}

export function unsubscribeCorrections(client: CorrectionsClient) {
  correctionsClients.delete(client);
  if (correctionsClients.size === 0 && correctionsTimer) {
    clearInterval(correctionsTimer);
    correctionsTimer = null;
  }
}

/* ------------------------------------------------------------------ */
/*  Online görüşme bekleme odası ("waiting")                          */
/*  Hasta katılma linkine girip "Katıl" deyince doktorun paneline      */
/*  anlık "hasta bekliyor" düşer. Yoklama getWaitingRoomRaw ile.       */
/* ------------------------------------------------------------------ */

export type WaitingItem = Awaited<ReturnType<typeof getWaitingRoomRaw>>[number];

type WaitingClient = {
  isAdmin: boolean;
  centerId: number | null;
  doctorId: number | null;
  role: string;
  send: (payload: { count: number; items: WaitingItem[] }) => void;
};

const waitingClients = new Set<WaitingClient>();
let waitingTimer: ReturnType<typeof setInterval> | null = null;

// Admin/superadmin tüm bekleyenleri görür; doktor yalnız kendi hastalarını.
function waitingItemsFor(client: WaitingClient, items: WaitingItem[]): WaitingItem[] {
  if (client.isAdmin) return items;
  if (client.doctorId != null) return items.filter((i) => i.doctorId === client.doctorId);
  return items;
}

async function pollWaiting() {
  if (waitingClients.size === 0) return;
  try {
    const items = await getWaitingRoomRaw();
    for (const c of waitingClients) {
      const mine = waitingItemsFor(c, items);
      c.send({ count: mine.length, items: mine });
    }
  } catch {
    /* DB geçici hata — sonraki turda dener */
  }
}

export function subscribeWaiting(client: WaitingClient) {
  waitingClients.add(client);
  if (!waitingTimer) {
    waitingTimer = setInterval(pollWaiting, POLL_MS);
    pollWaiting();
  } else {
    pollWaiting();
  }
}

export function unsubscribeWaiting(client: WaitingClient) {
  waitingClients.delete(client);
  if (waitingClients.size === 0 && waitingTimer) {
    clearInterval(waitingTimer);
    waitingTimer = null;
  }
}
