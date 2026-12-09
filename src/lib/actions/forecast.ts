"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { aiReports } from "@/lib/db/schema";
import { requireAdmin } from "@/lib/auth";
import { analyzeForecast } from "@/lib/ai/forecast";
import { getForecastMetrics, getFunnelStats, getSimulationBase, forecastToText, FORECAST_WEEKS } from "@/lib/data/forecast";

/** Son dönem tahmin/simülasyon raporunu AI ile üretir (superadmin — erken erişim). */
export async function runForecastAnalysis() {
  const session = await requireAdmin();
  if (session.role !== "superadmin" && session.role !== "admin") {
    return { error: "Bu özellik yalnızca süper admin panelinde." };
  }

  const metrics = await getForecastMetrics(FORECAST_WEEKS);
  const enough = metrics.some((m) => m.series.filter((s) => s.value > 0).length >= 4);
  if (!enough) {
    return { error: "Tahmin için yeterli haftalık veri yok." };
  }
  const randevuMetric = metrics.find((m) => m.key === "randevu");
  const funnel = await getFunnelStats(FORECAST_WEEKS * 7);
  const simBase = await getSimulationBase(randevuMetric?.forecastNext ?? 0);

  let result;
  try {
    result = await analyzeForecast(forecastToText(metrics, funnel, simBase));
  } catch (e) {
    return { error: `AI hatası: ${(e as Error).message}` };
  }

  await db.insert(aiReports).values({
    kind: "forecast",
    periodDays: FORECAST_WEEKS * 7,
    content: result,
  });

  revalidatePath("/yonetim/tahmin");
  return { success: true, ...result };
}
