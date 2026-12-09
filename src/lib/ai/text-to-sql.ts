import "server-only";
import type { RoQueryResult } from "@/lib/db/ro";

/**
 * AI Yönetici Asistanı — Text-to-SQL (Lab/Beta).
 * Adım 1: soru → güvenli tek SELECT (LLM, tool-forced).
 * Adım 2: (maskeli) sonuç → doğal dil açıklama (LLM).
 * LLM'nin ürettiği SQL guardSql + salt-okunur rolden geçer; LLM'in DB'ye doğrudan erişimi YOK.
 */

const MODEL = "claude-sonnet-5";

export const SCHEMA_DOC = `
Veritabanı: PostgreSQL. YALNIZCA aşağıdaki tablolar ve kolonlar kullanılabilir (başka tablo/kolon YOK):

appointments (randevular) — bir hastanın bir işlemi:
  id, patient_id→patients.id, doctor_id→doctors.id, date (date), time (varchar 'HH:MM'),
  type: 'randevu'(muayene) | 'kontrol' | 'seans' | 'operasyon',
  treatment_id→treatments.id, insurance_id→insurances.id,
  status: 'bekliyor' | 'geldi'(geldi) | 'ulasilamadi'(ulaşılamadı) | 'gelmedi'(no-show) | 'iptal',
  center_id→centers.id, representative_id→users.id (randevuyu açan temsilci),
  booked_by_id→users.id (fiilen yapan temsilci), created_at, cancelled_at, auto_created (bool)

patients (hastalar): id, full_name, patient_type, call_type, phone, phone2, email, city, country,
  insurance_id→insurances.id, representative_id→users.id, center_id, created_at
  (NOT: TC kimlik no ERİŞİLEMEZ.)

doctors (doktorlar): id, name (ünvan dahil, ör. 'OP. DR. Yasir GÖZÜ'), is_active, branch_id, center_id
treatments (tedaviler): id, name, branch_id
insurances (sigortalar/kurumlar): id, name
centers (şubeler/merkezler): id, name
branches (branşlar): id, name
users (personel): id, name, email, role ('superadmin'|'admin'|'temsilci'|'doktor'|'vezne'|'hemsire'),
  center_id, doctor_id, is_active   — temsilci performansı için representative_id/booked_by_id buraya bağlanır
interviews (görüşmeler/çağrılar): id, patient_id, representative_id→users.id, center_id, created_at

patient_medisis_enrichment (Medisis ERP zenginleştirme — 1 SATIR = 1 TELEFON, phone_key10 UNIQUE):
  phone_key10, gender ('E'/'K'), birth_year, total_revenue_tl (o telefonun Medisis'teki toplam cirosu, TL),
  visit_count, first_visit, last_visit.
  *** DOĞRULUK KURALI (ÇOK ÖNEMLİ) *** Gelir/yaş/cinsiyet toplamlarını DOĞRUDAN bu tablodan hesapla
  (SELECT ... FROM patient_medisis_enrichment GROUP BY ...). patients ile JOIN edip SUM(total_revenue_tl)
  YAPMA — bir telefon birden çok patients satırına bağlı olabilir ve ciro ÇİFT SAYILIR (~%7 şişer).
  Yaş = 2026 - birth_year. Sadece CRM'de olan hastalarla sınırlamak istersen:
  WHERE phone_key10 IN (SELECT phone_key10 FROM patients WHERE phone_key10 IS NOT NULL).
  Belirli hastaları (ör. bir doktorun/temsilcinin) gelirle ilişkilendireceksen önce DISTINCT phone_key10
  çıkar, sonra enrichment'a bağla — asla patients satırı başına toplama.
  NOT: bu gelir verisi yalnız SÜPERADMİN asistanında; mümkünse TOPLU (yaş grubu/cinsiyet/dönem) sun.
  *** GELİR GİZLİLİK/KODLAMA KURALI *** Sorgu ÇIKTISINDA ham para (total_revenue_tl, SUM/AVG(...tutar...)) bir
  sonuç kolonu olarak GÖSTERME. Parayı yalnızca ORDER BY veya sıralama için kullan; çıktı kolonu olarak GÖRECELİ
  bant üret — ör. CASE ile NTILE(3) OVER(ORDER BY sum_rev) => 1='düşük değer',2='orta değer',3='yüksek değer'.
  Yani kullanıcı 'yaşa göre gelir' sorunca tabloda TL yerine 'değer bandı' (yüksek/orta/düşük) çıksın.

KURALLAR:
- Bugün = CURRENT_DATE. No-show = status='gelmedi'. Gelen = status='geldi'.
- DÖNEM TANIMLARI SABİT (bunları kullan): 'son 7 gün' = date >= CURRENT_DATE-7 AND date < CURRENT_DATE (dün dahil, bugün hariç); 'son 30 gün'/'son 1 ay' = date >= CURRENT_DATE-30 AND date < CURRENT_DATE; 'bu ay' = date >= date_trunc('month',CURRENT_DATE); 'geçen ay' = date >= date_trunc('month',CURRENT_DATE)-interval '1 month' AND date < date_trunc('month',CURRENT_DATE). Dönem belirsizse son 30 günü kullan.
- GELMEYEN ORANI FORMÜLÜ SABİT: payda yalnız status IN ('geldi','gelmedi','ulasilamadi'); pay status='gelmedi'. 'bekliyor' ve 'iptal' orana GİRMEZ. Ör: round(100.0*count(*) filter(where status='gelmedi')/nullif(count(*) filter(where status in ('geldi','gelmedi','ulasilamadi')),0),1). Örneklem için count(*) de ekle.
- Doktor/temsilci adı için ilgili tabloya JOIN yap (id gösterme, ad göster).
- Tek bir SELECT üret (WITH/CTE serbest). ASLA INSERT/UPDATE/DELETE/DDL üretme.
- Sonuç çok satırlı olabilecekse makul bir LIMIT ekle (en fazla 500).
- Hasta gizliliği: gerekmedikçe hasta ad/telefonunu SELECT etme; toplulaştır (COUNT/AVG/oran).
- Soru bu veriyle cevaplanamıyorsa sql'i boş bırak, note'ta nedenini yaz.
`;

export type SqlPlan = { sql: string; note: string };

export async function generateSql(question: string): Promise<SqlPlan> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY yok");

  const system =
    "Sen bir sağlık kliniği yönetim paneli için Text-to-SQL asistanısın. Kullanıcı (süper admin) " +
    "doğal dilde soru sorar; sen PostgreSQL için GÜVENLİ, tek bir SELECT sorgusu üretirsin. " +
    "Yalnızca sana verilen şemadaki tablo/kolonları kullan. Yazma/DDL ASLA üretme. " +
    "Sonucu 'sorgu' aracıyla ver.\n\n" + SCHEMA_DOC;

  const tool = {
    name: "sorgu",
    description: "Kullanıcının sorusunu karşılayan tek SELECT sorgusu",
    input_schema: {
      type: "object",
      properties: {
        sql: { type: "string", description: "Tek bir PostgreSQL SELECT sorgusu (cevaplanamıyorsa boş string)" },
        note: { type: "string", description: "Kısa Türkçe açıklama: sorgu ne yapıyor ya da neden üretilemedi" },
      },
      required: ["sql", "note"],
    },
  };

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1500,
      thinking: { type: "disabled" },
      system,
      tools: [tool],
      tool_choice: { type: "tool", name: "sorgu" },
      messages: [{ role: "user", content: String(question).slice(0, 2000) }],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
  const p = (j.content ?? []).find((b) => b.type === "tool_use")?.input ?? {};
  return { sql: String(p.sql ?? "").trim(), note: String(p.note ?? "").trim() };
}

export async function explainResult(question: string, sql: string, masked: RoQueryResult): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return "";

  // Kompakt, PII-maskeli özet gönder (en fazla 40 satır)
  const sample = masked.rows.slice(0, 40);
  const payload = JSON.stringify({ columns: masked.columns, rowCount: masked.rowCount, rows: sample });

  const system =
    "Sen bir klinik yönetim asistanısın. Sana kullanıcının sorusu, çalıştırılan SQL ve GERÇEK sonuç " +
    "(hasta ad/telefon gibi kişisel veriler *** ile maskeli) verilir. Sonucu 2-4 cümlede, Türkçe, " +
    "yöneticiye hitap eder biçimde AÇIKLA. SADECE verilen sonuçtaki sayılara dayan — asla sayı uydurma. " +
    "Sonuç boşsa bunu belirt. Kısa ve net ol, tabloyu tekrar etme. " +
    "*** GELİR/PARA KURALI *** Ciro/gelir/para tutarını ASLA rakamla söyleme (ör. \"112 milyon TL\", " +
    "\"şu kadar para getirir\" KESİNLİKLE YASAK). Geliri yalnızca GÖRECELİ/kodlu ifade et: " +
    "\"bu yaş grubu bize daha yüksek gelir getirir\", \"daha değerli/öncelikli profil\", " +
    "\"X, Y\u2019den daha kazançlı\" gibi — hiçbir zaman somut para miktarı, TL, milyon vb. verme. " +
    "Sana rakam gelse bile onu göreceli kıyasa çevir.";

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 600,
      thinking: { type: "disabled" },
      system,
      messages: [{
        role: "user",
        content: `Soru: ${question}\n\nÇalıştırılan SQL:\n${sql}\n\nSonuç (JSON, kişisel veriler maskeli):\n${payload.slice(0, 8000)}`,
      }],
    }),
  });
  if (!res.ok) return "";
  const j = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  return (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join(" ").trim();
}
