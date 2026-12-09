import "server-only";
import { getRepKpi } from "@/lib/data/rep-performance";
import { getFunnelData, getSourceData } from "@/lib/data/reports";
import type { SessionUser } from "@/lib/auth";

export type Suggestion = {
  severity: "high" | "medium" | "low";
  target: string; // temsilci adı veya "Genel"
  title: string;
  detail: string;
};

/**
 * Performans verisinden kural-bazlı iyileştirme önerileri üretir.
 * (İleride LLM ile zenginleştirilebilir; şimdilik şeffaf kurallar.)
 */
export async function getPerformanceSuggestions(
  session: SessionUser,
  from: string,
  to: string,
): Promise<Suggestion[]> {
  const [{ rows }, funnel, sources] = await Promise.all([
    getRepKpi(session, from, to),
    getFunnelData(session, { from, to }),
    getSourceData(session, { from, to }),
  ]);

  const out: Suggestion[] = [];

  // Takım ortalaması operasyon dönüşümü (yeterli hacimli temsilciler)
  const active = rows.filter((r) => r.gelen >= 5);
  const avgOpVerim = active.length
    ? Math.round(active.reduce((s, r) => s + r.opVerim, 0) / active.length)
    : 0;

  for (const r of rows) {
    // 1) Geliş oranı düşük (no-show)
    if (r.randevu >= 8 && r.gelisOrani < 65) {
      out.push({
        severity: r.gelisOrani < 50 ? "high" : "medium",
        target: r.name,
        title: `Geliş oranı düşük (%${r.gelisOrani})`,
        detail: `${r.randevu} randevudan %${r.gelisOrani}'i geldi. Randevu öncesi hatırlatma araması/SMS ile gelmeme oranı düşürülebilir.`,
      });
    }

    // 2) Görüşme kayıt disiplini
    const comp = r.hasta > 0 ? Math.round((r.gorusme / r.hasta) * 100) : 100;
    if (r.hasta >= 10 && comp < 40) {
      out.push({
        severity: comp < 20 ? "high" : "medium",
        target: r.name,
        title: `Görüşme kaydı disiplini düşük (%${comp})`,
        detail: `${r.hasta} hasta kaydı var ama yalnızca ${r.gorusme} görüşme girilmiş. Her yeni hastaya görüşme kaydı girilmesi hatırlatılmalı.`,
      });
    }

    // 3) Operasyona dönüşüm takım ortalamasının altında
    if (r.gelen >= 8 && avgOpVerim > 0 && r.opVerim < avgOpVerim * 0.6) {
      out.push({
        severity: "medium",
        target: r.name,
        title: `Operasyona dönüşüm düşük (%${r.opVerim})`,
        detail: `Gelen hastayı operasyona çevirme oranı %${r.opVerim}; takım ortalaması %${avgOpVerim}. Bilgilendirme/ikna sürecine destek verilebilir.`,
      });
    }

    // 4) Genel düşük performans
    if (r.band === "dusuk" && r.hasta + r.randevu >= 15) {
      out.push({
        severity: "medium",
        target: r.name,
        title: `Genel performans düşük (skor ${r.score})`,
        detail: `Aktivite mevcut ancak sonuç düşük. En zayıf yön: ${r.weak}. Birebir değerlendirme önerilir.`,
      });
    }
  }

  // 5) Klinik geneli geliş oranı
  if (funnel.randevu >= 20) {
    const gelisRate = Math.round((funnel.geldi / funnel.randevu) * 100);
    if (gelisRate < 70) {
      out.push({
        severity: "medium",
        target: "Genel",
        title: `Klinik geneli geliş oranı %${gelisRate}`,
        detail: `Randevuların %${100 - gelisRate}'i gelmedi. Otomatik hatırlatma (Telegram/SMS) ve teyit aramaları gelmeme oranını düşürür.`,
      });
    }
  }

  // 6) Kaynak kalitesi (web vs telefon dönüşümü)
  const web = sources.find((s) => s.source === "web");
  const tel = sources.find((s) => s.source === "telefon");
  if (web && tel && web.patients >= 20) {
    const webRate = web.patients ? web.operations / web.patients : 0;
    const telRate = tel.patients ? tel.operations / tel.patients : 0;
    if (telRate > 0 && webRate < telRate * 0.5) {
      out.push({
        severity: "low",
        target: "Genel",
        title: `Web kaynağı düşük dönüşüyor (%${Math.round(webRate * 100)})`,
        detail: `Web'den ${web.patients} hasta geldi ama operasyon dönüşümü %${Math.round(webRate * 100)} (telefon %${Math.round(telRate * 100)}). Web formu kalitesi ve ilk karşılama/arama hızı gözden geçirilebilir.`,
      });
    }
  }

  if (out.length === 0) {
    out.push({
      severity: "low",
      target: "Genel",
      title: "Belirgin bir sorun görünmüyor",
      detail: "Seçili dönemde performans metrikleri makul aralıkta. Mevcut düzen sürdürülebilir.",
    });
  }

  const order = { high: 0, medium: 1, low: 2 };
  out.sort((a, b) => order[a.severity] - order[b.severity]);
  return out.slice(0, 15);
}
