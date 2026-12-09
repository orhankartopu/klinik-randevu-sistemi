/**
 * Kişisel veri maskeleme (KVKK). Transkript model sağlayıcısına gitmeden ÖNCE
 * çalışır. Klinik anlamı bozmadan telefon/e-posta/kimlik/kart/adres izlerini
 * yer tutucularla değiştirir. Ham PII asla log'a yazılmaz.
 */

export type RedactionStats = { phone: number; email: number; id: number; card: number; address: number };
export type RedactionResult = { text: string; stats: RedactionStats };

/** Görsel/klinik anlamı korur; yalnız PII kalıplarını maskeler. */
export function redactTranscript(input: string): RedactionResult {
  const stats: RedactionStats = { phone: 0, email: 0, id: 0, card: 0, address: 0 };
  let t = input ?? "";

  // 1) E-posta
  t = t.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, () => (stats.email++, "[EPOSTA]"));

  // 2) Kart numarası (13-19 hane, gruplu ya da bitişik) — kimlikten ÖNCE
  t = t.replace(/\b(?:\d[ -]?){13,19}\b/g, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19) { stats.card++; return "[ODEME]"; }
    return m;
  });

  // 3) TC kimlik (tam 11 hane)
  t = t.replace(/\b\d{11}\b/g, () => (stats.id++, "[KIMLIK]"));

  // 4) Telefon (TR/uluslararası: +90, 0, boşluk/tire/parantez varyasyonları)
  t = t.replace(/(?:\+?\d{1,3}[ .-]?)?(?:\(?\d{3}\)?[ .-]?)\d{3}[ .-]?\d{2}[ .-]?\d{2}\b/g, (m) => {
    if (m.replace(/\D/g, "").length >= 10) { stats.phone++; return "[TELEFON]"; }
    return m;
  });

  // 5) Kalan uzun sayısal diziler (10+ hane) — olası kimlik/hesap
  t = t.replace(/\b\d{10,}\b/g, () => (stats.id++, "[KIMLIK]"));

  // 6) Açık adres ipuçları (mahalle/sokak/cadde/apartman/no) — satır bazlı, best-effort
  t = t.replace(
    /\b([A-Za-zçğıöşüÇĞİÖŞÜ0-9.\/ ]{0,40})(mahalle(?:si)?|mah\.|sokak|sok\.|cadde(?:si)?|cad\.|apartman|apt\.|blok|daire|kat|no[:\s])/gi,
    () => (stats.address++, "[ADRES] "),
  );

  return { text: t, stats };
}

/** Log'a güvenli kısa iz (ham içerik değil, yalnız sayaçlar). */
export function redactionSummary(s: RedactionStats): string {
  return `maskelenen: tel=${s.phone} eposta=${s.email} kimlik=${s.id} kart=${s.card} adres=${s.address}`;
}
