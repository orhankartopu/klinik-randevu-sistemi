import { test } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { computeT3Features } from "@/lib/ml/features/t3-appointment";
import { encodeSourceChannel } from "@/lib/ml/types";

/**
 * Phase 1.24H — OLD-vs-NEW T3 feature parity (regression).
 * NEW computeT3Features (canonical-context-backed) çıktısını, prior-history alanları için
 * ESKİ T3 tanımının (doğrudan SQL) verdiği değerlerle karşılaştırır. Salt-okuma; prod DB'ye YAZMAZ.
 */
test("T3 migrated feature'lar OLD SQL tanımıyla %100 parity", async () => {
  // Tenant-1, çeşitli geçmişli bir örneklem (son randevular).
  const anchors = (await db.execute(sql`
    select id from appointments where tenant_id = 1 and type = 'randevu' order by id desc limit 40
  `) as unknown as { rows: { id: number }[] }).rows;
  assert.ok(anchors.length >= 20, "yeterli anchor olmalı");

  let checked = 0;
  for (const a of anchors) {
    const nf = await computeT3Features({ tenantId: 1, appointmentId: a.id });
    if (!nf) continue;
    const appt = (await db.execute(sql`
      select patient_id, date from appointments where tenant_id = 1 and id = ${a.id} limit 1
    `) as unknown as { rows: { patient_id: number; date: string }[] }).rows[0];
    const pid = appt.patient_id;
    const d = appt.date;
    // ESKİ T3 tanımları (doğrudan SQL)
    const h = (await db.execute(sql`
      select
        count(*) filter (where date < ${d}::date)::int                                      as prior_appt,
        count(*) filter (where date < ${d}::date and status='geldi')::int                    as prior_showed,
        count(*) filter (where date < ${d}::date and status='gelmedi')::int                  as prior_noshow,
        count(*) filter (where date < ${d}::date and status='ulasilamadi')::int              as prior_unreached
      from appointments where tenant_id=1 and patient_id=${pid}
    `) as unknown as { rows: Record<string, number>[] }).rows[0];
    const c = (await db.execute(sql`
      select count(*)::int as c from call_logs
      where tenant_id=1 and patient_id=${pid} and started_at is not null and started_at < ${d}::date
    `) as unknown as { rows: { c: number }[] }).rows[0];
    const p = (await db.execute(sql`
      select call_type, (city is not null and city <> '') as city_known
      from patients where tenant_id=1 and id=${pid} limit 1
    `) as unknown as { rows: { call_type: string | null; city_known: boolean }[] }).rows[0];

    assert.equal(nf.priorApptCount, Number(h.prior_appt), `priorAppt appt=${a.id}`);
    assert.equal(nf.priorShowedCount, Number(h.prior_showed), `priorShowed appt=${a.id}`);
    assert.equal(nf.priorNoshowCount, Number(h.prior_noshow), `priorNoshow appt=${a.id}`);
    assert.equal(nf.priorUnreachedCount, Number(h.prior_unreached), `priorUnreached appt=${a.id}`);
    assert.equal(nf.callCountBefore, Number(c.c), `callCount appt=${a.id}`);
    assert.equal(nf.cityKnownFlag, p?.city_known ? 1 : 0, `cityKnown appt=${a.id}`);
    assert.equal(nf.sourceChannelCode, encodeSourceChannel(p?.call_type), `source appt=${a.id}`);
    assert.equal(nf.firstApptFlag, Number(h.prior_appt) === 0 ? 1 : 0, `firstAppt appt=${a.id}`);
    checked++;
  }
  assert.ok(checked >= 20, `en az 20 anchor doğrulanmalı (checked=${checked})`);
});
