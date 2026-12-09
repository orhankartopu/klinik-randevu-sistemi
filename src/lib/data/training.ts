import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { trainingSessions, segmentRoutes } from "@/lib/db/schema";
import type { SessionUser } from "@/lib/auth";

/**
 * Antrenman Salonu erişimi: her zaman süperadmin + isimle eklenen erken-erişim
 * kullanıcıları + TR segmentine atanmış temsilciler (dinamik — yeni bir Türkçe
 * temsilci segment_routes'a eklenince otomatik erişir, kod değişikliği gerekmez).
 */
const TRAINING_EARLY_ACCESS_USER_IDS = new Set<number>([44, 43]); // Temsilci J, Temsilci G

/** TR (Turkce) segmentine atanmis temsilci mi? (dinamik - segment_routes'tan okur) */
export async function isTrTemsilci(session: SessionUser): Promise<boolean> {
  if (session.role !== "temsilci") return false;
  const [row] = await db
    .select({ userId: segmentRoutes.userId })
    .from(segmentRoutes)
    .where(and(eq(segmentRoutes.segment, "TR"), eq(segmentRoutes.userId, session.id)))
    .limit(1);
  return !!row;
}

export async function canAccessTrainingGym(session: SessionUser): Promise<boolean> {
  if (session.role === "superadmin" || session.role === "admin") return true;
  if (TRAINING_EARLY_ACCESS_USER_IDS.has(session.id)) return true;
  return isTrTemsilci(session);
}

export type TrainingRow = {
  id: number;
  userName: string | null;
  scenario: string;
  score: number;
  turns: number;
  createdAt: Date;
};

export async function getRecentTraining(limit = 25): Promise<TrainingRow[]> {
  return db
    .select({
      id: trainingSessions.id,
      userName: trainingSessions.userName,
      scenario: trainingSessions.scenario,
      score: trainingSessions.score,
      turns: trainingSessions.turns,
      createdAt: trainingSessions.createdAt,
    })
    .from(trainingSessions)
    .orderBy(desc(trainingSessions.createdAt))
    .limit(limit);
}

export type TrainingVerdictJSON = {
  score: number;
  overview: string;
  goodMoves: string[];
  mistakes: string[];
  betterLine: string;
};
export type TrainingTurnJSON = { role: "rep" | "patient"; text: string };

export type TrainingRecord = TrainingRow & {
  feedback: TrainingVerdictJSON | null;
  transcript: TrainingTurnJSON[] | null;
};

/** İnceleme bölümü: skor + tam geri bildirim + konuşma geçmişi. */
export async function getTrainingRecords(limit = 100, userNameFilter?: string | string[]): Promise<TrainingRecord[]> {
  const names = Array.isArray(userNameFilter) ? userNameFilter : userNameFilter ? [userNameFilter] : null;
  const rows = await db
    .select({
      id: trainingSessions.id,
      userName: trainingSessions.userName,
      scenario: trainingSessions.scenario,
      score: trainingSessions.score,
      turns: trainingSessions.turns,
      createdAt: trainingSessions.createdAt,
      feedback: trainingSessions.feedback,
      transcript: trainingSessions.transcript,
    })
    .from(trainingSessions)
    .where(names ? (names.length === 1 ? eq(trainingSessions.userName, names[0]) : inArray(trainingSessions.userName, names)) : undefined)
    .orderBy(desc(trainingSessions.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    ...r,
    feedback: (r.feedback as TrainingVerdictJSON) ?? null,
    transcript: (r.transcript as TrainingTurnJSON[]) ?? null,
  }));
}
