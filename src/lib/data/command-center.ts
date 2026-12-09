import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type CommandTasks = {
  geriArama: number; geriAramaEnEskiGun: number | null;
  randevuOnay: number;
};

const N = (v: unknown) => Number(v) || 0;

/** Komuta Merkezi "Öncelikli işler" — gerçek canlı sayımlar. (AI bekleyen: SystemHealth.ai.pending) */
export async function getCommandTasks(): Promise<CommandTasks> {
  const r = (await db.execute(sql`
    select
      (select count(*) from recalls
         where status = 'bekliyor' and recall_at <= (now() at time zone 'Europe/Istanbul')::date)::int geri_arama,
      (select max((now() at time zone 'Europe/Istanbul')::date - recall_at) from recalls
         where status = 'bekliyor' and recall_at <= (now() at time zone 'Europe/Istanbul')::date)::int geri_arama_en_eski,
      (select count(*) from appointments
         where date = (now() at time zone 'Europe/Istanbul')::date + 1
           and status = 'bekliyor' and confirm_status is null)::int randevu_onay
  `) as unknown as { rows: Array<{ geri_arama: number; geri_arama_en_eski: number | null; randevu_onay: number }> }).rows[0];

  return {
    geriArama: N(r?.geri_arama),
    geriAramaEnEskiGun: r?.geri_arama_en_eski == null ? null : N(r.geri_arama_en_eski),
    randevuOnay: N(r?.randevu_onay),
  };
}
