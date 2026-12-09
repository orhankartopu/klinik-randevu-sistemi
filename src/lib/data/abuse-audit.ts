import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type AbuseRep = { userId: number | null; name: string; risk: number; note: string; flags: number };
export type AbuseFinding = {
  id: number; category: string; severity: number; userId: number | null;
  repName: string; subject: string; detail: string; eventAt: string | null;
};
export type AbuseSnapshot = {
  runId: string | null; runAt: string | null; windowDays: number;
  flagsTotal: number; aiSummary: string; reps: AbuseRep[]; findings: AbuseFinding[];
};

function rows(res: unknown): Record<string, unknown>[] {
  return ((res as { rows?: Record<string, unknown>[] }).rows) ?? [];
}
const S = (v: unknown) => (v == null ? "" : String(v));
const N = (v: unknown) => (v == null ? null : Number(v));

/** Panel: en son denetim çalışmasının anlık görüntüsü. */
export async function getLatestAbuseSnapshot(): Promise<AbuseSnapshot> {
  const [run] = rows(await db.execute(sql`
    select run_id, window_days, flags_total, ai_summary, ai_reps, created_at
    from abuse_runs order by created_at desc limit 1`));
  if (!run) {
    return { runId: null, runAt: null, windowDays: 30, flagsTotal: 0, aiSummary: "", reps: [], findings: [] };
  }
  const runId = S(run.run_id);

  let reps: AbuseRep[] = [];
  try {
    const parsed = JSON.parse(S(run.ai_reps) || "[]") as Record<string, unknown>[];
    reps = parsed.map((r) => ({ userId: N(r.userId), name: S(r.name), risk: Number(r.risk) || 0, note: S(r.note), flags: 0 }));
  } catch { /* yut */ }

  const findingRows = rows(await db.execute(sql`
    select id, category, severity, user_id, rep_name, subject, detail,
           to_char(event_at, 'YYYY-MM-DD HH24:MI') event_at
    from abuse_findings where run_id = ${runId}
    order by severity desc, event_at desc nulls last limit 2000`));
  const findings: AbuseFinding[] = findingRows.map((r) => ({
    id: N(r.id) ?? 0, category: S(r.category), severity: N(r.severity) ?? 2, userId: N(r.user_id),
    repName: S(r.rep_name), subject: S(r.subject), detail: S(r.detail), eventAt: r.event_at ? S(r.event_at) : null,
  }));

  // temsilci bulgu sayısını doldur
  const cnt = new Map<string, number>();
  for (const f of findings) cnt.set(f.repName, (cnt.get(f.repName) ?? 0) + 1);
  reps = reps.map((r) => ({ ...r, flags: cnt.get(r.name) ?? 0 })).sort((a, b) => b.risk - a.risk || b.flags - a.flags);

  return {
    runId, runAt: S(run.created_at), windowDays: N(run.window_days) ?? 30,
    flagsTotal: N(run.flags_total) ?? findings.length, aiSummary: S(run.ai_summary),
    reps, findings,
  };
}
