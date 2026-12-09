import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { repCoaching } from "@/lib/db/schema";

export type Coaching = {
  id: number;
  goal: string;
  focusArea: string | null;
  status: string;
  baseNote: string | null;
  lastScore: number | null;
  lastNote: string | null;
  createdAt: Date;
  measuredAt: Date | null;
};

/** Temsilcinin en güncel koçluk hedefi (varsa). */
export async function getActiveCoaching(repId: number): Promise<Coaching | null> {
  const [c] = await db
    .select()
    .from(repCoaching)
    .where(eq(repCoaching.repId, repId))
    .orderBy(desc(repCoaching.createdAt))
    .limit(1);
  return c ?? null;
}
