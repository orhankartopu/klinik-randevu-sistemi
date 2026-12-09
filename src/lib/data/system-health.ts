import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type PipeStat = { lastAt: string | null; minsAgo: number | null; extra?: string };

export type SystemHealth = {
  nowTr: string;
  app: { uptimeSec: number; memMB: number; node: string };
  dbOk: boolean;
  dbSizeMB: number;
  counts: { patients: number; appointments: number; callLogs: number; inquiries: number; users: number };
  mail: PipeStat;
  callSync: PipeStat & { lastSyncAt: string | null };
  ai: PipeStat & { pending: number };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rows(r: any): any[] {
  return (r?.rows ?? r ?? []) as any[];
}

export async function getSystemHealth(): Promise<SystemHealth> {
  const mem = process.memoryUsage();

  let dbOk = true;
  let dbSizeMB = 0;
  let counts = { patients: 0, appointments: 0, callLogs: 0, inquiries: 0, users: 0 };
  let mail: PipeStat = { lastAt: null, minsAgo: null };
  let callSync: PipeStat & { lastSyncAt: string | null } = { lastAt: null, minsAgo: null, lastSyncAt: null };
  let ai: PipeStat & { pending: number } = { lastAt: null, minsAgo: null, pending: 0 };

  try {
    const c = rows(
      await db.execute(sql`
        select
          (select count(*) from patients)::int p,
          (select count(*) from appointments)::int a,
          (select count(*) from call_logs)::int cl,
          (select count(*) from inquiries)::int i,
          (select count(*) from users)::int u,
          (pg_database_size(current_database())/1048576)::int sz,
          to_char(now() at time zone 'Europe/Istanbul','DD.MM.YYYY HH24:MI') nowtr
      `),
    )[0];
    counts = { patients: c.p, appointments: c.a, callLogs: c.cl, inquiries: c.i, users: c.u };
    dbSizeMB = c.sz;

    const mins = (col: string) =>
      sql.raw(`round(extract(epoch from ((now() at time zone 'Europe/Istanbul') - max(${col})))/60)::int`);

    const m = rows(
      await db.execute(sql`
        select to_char(max(created_at),'DD.MM HH24:MI') last_at, ${mins("created_at")} mins
        from inquiries where ext_id is not null
      `),
    )[0];
    const [uidRow] = rows(await db.execute(sql`select value from app_state where key='hubspot_last_uid'`));
    mail = { lastAt: m.last_at, minsAgo: m.mins, extra: uidRow?.value ?? null };

    const cs = rows(
      await db.execute(sql`
        select to_char(max(started_at),'DD.MM HH24:MI') last_call, ${mins("started_at")} mins,
               to_char(max(created_at),'DD.MM HH24:MI') last_sync
        from call_logs
      `),
    )[0];
    callSync = { lastAt: cs.last_call, minsAgo: cs.mins, lastSyncAt: cs.last_sync };

    const a = rows(
      await db.execute(sql`
        select to_char(max(created_at),'DD.MM HH24:MI') last_at, ${mins("created_at")} mins
        from interviews where ai_generated=true
      `),
    )[0];
    const pend = rows(
      await db.execute(sql`
        select count(*)::int n from call_logs
        where recording_url like '/api/recording/%' and ai_status is null
          and call_result='görüşüldü' and duration_sec>=20 and patient_id is not null
          and started_at >= now() - interval '60 days'
      `),
    )[0];
    ai = { lastAt: a.last_at, minsAgo: a.mins, pending: pend.n };
  } catch {
    dbOk = false;
  }

  return {
    nowTr: new Date().toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 16),
    app: {
      uptimeSec: Math.round(process.uptime()),
      memMB: Math.round(mem.rss / 1048576),
      node: process.version,
    },
    dbOk,
    dbSizeMB,
    counts,
    mail,
    callSync,
    ai,
  };
}
