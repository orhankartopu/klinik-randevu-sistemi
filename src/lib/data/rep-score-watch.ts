import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { FOCUS_REP_IDS } from "@/lib/data/call-qa";
import { publishNtfy } from "@/lib/ntfy";

const REP_SCORE_TOPIC = process.env.NTFY_REP_SCORE_TOPIC ?? "temsilci-puan";

type CurRow = { rep_id: number; rep_name: string; score: number; n: number };
type Movement = { name: string; prev: number | null; cur: number; delta: number; n: number };

/**
 * Koçluk Merkezi'ndeki temsilci çağrı-kalite puanını (avgOverall = round(avg(overall)),
 * ilgili çağrılar, >=3 çağrı) her TR temsilci için hesaplar; bir önceki anlık görüntüyle
 * karşılaştırır. Değişen (yükselen/düşen) olursa yönetici/süperadmin ntfy kanalına bildirir.
 * Her çalışmada güncel puanları snapshot olarak kaydeder.
 */
export async function checkRepScoreChanges(): Promise<{
  movements: Movement[]; notified: boolean; checked: number;
}> {
  const focus = FOCUS_REP_IDS.length
    ? sql` and u.id in (${sql.join(FOCUS_REP_IDS.map((id) => sql`${id}`), sql`, `)})`
    : sql``;

  // Güncel puanlar (hub avgOverall ile birebir)
  const cur = (await db.execute(sql`
    select u.id rep_id, u.name rep_name,
           coalesce(round(avg(q.overall)),0)::int score, count(*)::int n
    from call_qa_scores q
    join patients p on p.id = q.patient_id
    join users u on u.id = p.representative_id
    where q.relevant${focus}
    group by u.id, u.name having count(*) >= 3
    order by u.name
  `) as unknown as { rows: CurRow[] }).rows;

  const movements: Movement[] = [];
  for (const r of cur) {
    const repId = Number(r.rep_id);
    const prevRow = (await db.execute(sql`
      select score from rep_score_snapshots where rep_id = ${repId}
      order by snapshot_at desc limit 1
    `) as unknown as { rows: { score: number }[] }).rows[0];
    const prev = prevRow ? Number(prevRow.score) : null;
    const curScore = Number(r.score);
    // "Her değişimde": önceki değerden farklıysa hareket say (ilk ölçüm = baseline, hareket değil).
    if (prev !== null && prev !== curScore) {
      movements.push({ name: String(r.rep_name), prev, cur: curScore, delta: curScore - prev, n: Number(r.n) });
    }
    // Yeni snapshot kaydet
    await db.execute(sql`
      insert into rep_score_snapshots (rep_id, rep_name, score, n_calls)
      values (${repId}, ${r.rep_name}, ${curScore}, ${Number(r.n)})
    `);
  }

  let notified = false;
  if (movements.length) {
    const up = movements.filter((m) => m.delta > 0).sort((a, b) => b.delta - a.delta);
    const down = movements.filter((m) => m.delta < 0).sort((a, b) => a.delta - b.delta);
    const line = (m: Movement) =>
      `${m.delta > 0 ? "▲" : "▼"} ${m.name}: ${m.prev} → ${m.cur} (${m.delta > 0 ? "+" : ""}${m.delta})`;
    const parts: string[] = [];
    if (up.length) parts.push("Yükselenler:\n" + up.map(line).join("\n"));
    if (down.length) parts.push("Düşenler:\n" + down.map(line).join("\n"));
    notified = await publishNtfy(REP_SCORE_TOPIC, {
      title: "📊 Temsilci puan değişimi",
      message: parts.join("\n\n"),
      priority: 4,
      tags: down.length ? ["chart_with_downwards_trend"] : ["chart_with_upwards_trend"],
    });
  }

  return { movements, notified, checked: cur.length };
}
