import { requireAdmin } from "@/lib/auth";
import { getRepresentatives } from "@/lib/data/lookups";
import { getShiftMap, shiftRulesEnabled } from "@/lib/data/shift";
import { onDutySlot, SHIFT_SLOTS } from "@/lib/shift";
import { PageHeader } from "@/components/page-header";
import { ShiftSchedule } from "@/components/yonetim/shift-schedule";

export default async function NobetPage() {
  await requireAdmin();
  const [reps, map, rulesEnabled] = await Promise.all([
    getRepresentatives(),
    getShiftMap(),
    shiftRulesEnabled(),
  ]);

  const assignments: Record<string, number | null> = {};
  for (const s of SHIFT_SLOTS) assignments[s.key] = map[s.key]?.userId ?? null;

  // İstanbul saatine göre o an nöbetçi slotu
  const local = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
  const dutySlot = onDutySlot(local.getDay(), local.getHours() * 60 + local.getMinutes());
  const dutyName = map[dutySlot]?.userName ?? null;

  return (
    <div>
      <PageHeader
        title="Nöbet Çizelgesi"
        subtitle="Haftalık nöbet düzeni. Çizelgede adı geçen temsilciler yalnızca kendi vardiyalarında işlem yapabilir; vardiya dışında engellenir."
      />
      <ShiftSchedule
        reps={reps.map((r) => ({ id: r.id, name: r.name }))}
        assignments={assignments}
        dutySlot={dutySlot}
        dutyName={dutyName}
        rulesEnabled={rulesEnabled}
      />
    </div>
  );
}
