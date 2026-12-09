Avrupa Cerrahi kliniğinin hasta kabulünden randevuya, çağrı merkezinden raporlamaya kadar günlük işini yürüttüğü web paneli. Temmuz 2026'dan beri geliştiriliyor ve klinikte üretimde kullanılıyor.

Bu depo üretim kodunun kişisel veriden arındırılmış kopyasıdır. Hasta kaydı, personel adı, sunucu adresi, ortam değişkenleri ve yedekler burada yoktur. Örnek veri (`src/lib/db/seed.ts`) uydurmadır.

Boyut: 56 ekran, 37 API ucu, 49 veritabanı tablosu, yaklaşık 50 bin satır TypeScript.

## Ne işe yarıyor

Kliniğe hasta talebi web formundan, e-postadan ve telefondan gelir. Panel bu talebi kayda geçirir, bir temsilciye yönlendirir ve randevuya çevirir. Randevudan sonraki kontrol, seans ve operasyon adımları da aynı hasta kartında izlenir. Yönetici raporları ve çağrı kalite analizi bu veriden üretilir.

Altı kullanıcı rolü vardır: süper yönetici, yönetici, temsilci, doktor, vezne, hemşire. Yetki denetimi sunucu tarafında yapılır.

## Modüller

### Randevu

- Tekil hasta kartı, telefon numarasından mükerrer kayıt denetimi
- Randevu, kontrol, seans ve operasyon tipleri; gün ve ay görünümlü takvim
- Doktor çalışma saatleri, günlük kota, kapalı günler, tedavi süresi ve tedavi kombinasyonu kuralları
- İki tarih aralığını randevu tipine göre karşılaştıran panel
- Bekleme listesi, hatırlatmalar, görüşme notları
- Hemşire kuyruğu, takip notları, hizmet süresi takibi
- Günlük liste ve performans raporu için yazdırma sayfaları

### Çağrı merkezi

- Arama kuyruğu, tekrar arama ve ikinci arama ekranları
- Web formundan ve HubSpot e-postalarından (IMAP) otomatik talep alımı
- Santralden çağrı kaydı ve ses dosyası alımı, kayıtların yazıya dökülmesi
- Randevu kredisinin hangi temsilciye yazılacağını belirleyen kurallar
- Vardiya ve nöbet planı, vardiya dışı işlem kaydı
- Ekip içi mesajlaşma ve duyurular

### Yapay zeka

- Çağrı kalite puanlama ve temsilci değerlendirme
- Koçluk merkezi ve temsilci antrenman simülasyonu
- Çağrı dökümünden geri arama ve bekleme listesi önerisi
- Türkçe soruyu SQL'e çeviren yönetici asistanı
- Randevuya gelmeme riski tahmini, kapasite tahmini, reklam ve satış analizi

### Raporlar

- Dönüşüm hunisi, kaynak kırılımı, temsilci ve doktor bazlı raporlar
- TV panosu, sistem sağlığı ekranı
- Denetim günlüğü, mükerrer kayıt takibi, suistimal taraması

### Entegrasyonlar

- Google Ads: reklam harcaması alımı, operasyon ve bot dönüşümlerinin gclid ile geri gönderimi
- Web sitesindeki belirti botunun kayıtları ve bot içeriği için dil bazlı onay ekranı
- Jitsi ile online görüşme: hasta kendisine gönderilen bağlantıyla hesap açmadan katılır
- ntfy, Firebase ve Telegram bildirimleri
- Android uygulaması

## Mimari

```mermaid
flowchart LR
    U[Personel tarayıcısı] -->|HTTPS, JWT çerezi| C[Caddy]
    W[Web formu ve site botu] -->|token| C
    A[Santral] -->|token ve HMAC| C
    CRON[Zamanlanmış görevler] -->|token| C
    H[HubSpot e-postaları] -->|IMAP| APP
    C --> APP[Next.js 16 uygulaması]
    APP --> ACT[Server Actions ve API uçları]
    ACT --> DB[(PostgreSQL 16)]
    ACT --> REC[Çağrı kayıtları]
    ACT --> PUSH[ntfy, Firebase, Telegram]
    ACT --> LLM[Claude API]
    ACT --> STT[OpenAI ses API'leri]
    ACT --> VID[Jitsi]
    SQLAI[Doğal dil sorgu asistanı] -->|salt okunur rol| DB
```

## Teknolojiler

| Katman | Teknoloji |
|---|---|
| Web | Next.js 16 (App Router, Server Actions), React 19 |
| Dil | TypeScript 5 |
| Arayüz | Tailwind CSS 4, Radix UI |
| Veritabanı | PostgreSQL 16, Drizzle ORM |
| Kimlik doğrulama | JWT çerezi (jose), bcrypt |
| Anlık güncelleme | Server-Sent Events |
| Yapay zeka | Anthropic Claude, OpenAI ses tanıma ve seslendirme |
| Bildirim | ntfy, Firebase Cloud Messaging, Telegram |
| Görüntülü görüşme | Jitsi |
| Dağıtım | Docker Compose, Caddy |
| Test | Node test runner, tsx |

## Yapay zeka tarafındaki önlemler

- Çağrı dökümü modele gitmeden önce telefon ve kimlik numaraları maskelenir.
- Model çıktısı şemaya göre doğrulanır, aynı çağrı ikinci kez işlenmez.
- Öneriler dört modda çalışır: kapalı, gölge, yalnız inceleme, etkin. Etkin modda da işlem yönetici onayıyla uygulanır, randevuyu model oluşturmaz.
- Yönetici asistanı ayrı bir salt okunur veritabanı rolü kullanır. Üretilen SQL denetimden geçer, yazma ve şema değiştirme komutları reddedilir.
- Her model çağrısının token sayısı ve tahmini maliyeti kaydedilir.

## Klasör yapısı

```text
src/app/(app)      panel ekranları
src/app/api        API uçları
src/lib/actions    sunucu aksiyonları (yazma işlemleri)
src/lib/data       sorgular ve raporlar
src/lib/ai         yapay zeka modülleri
src/lib/db         Drizzle şeması ve örnek veri
scripts            veri aktarımı, ML betikleri, SQL geçişleri
tests              birim ve entegrasyon testleri
docs               yapay zeka aşama notları, yayın kılavuzları
```

## Kurulum

Node.js 22, pnpm ve Docker gerekir.

```bash
pnpm install
cp .env.example .env
docker compose up -d
pnpm db:push
pnpm db:seed
pnpm dev
```

Panel `http://localhost:3030` adresinde açılır. Örnek veriyle giriş: `admin@ornek.local`. Parola `.env` dosyasındaki `SEED_PASSWORD` değeridir, tanımlı değilse `ornek-parola` olur.

## Testler

```bash
pnpm test
pnpm test:integration
```

Entegrasyon testleri boş bir PostgreSQL veritabanı ister.

## Bu kopyada olmayanlar

- Hasta ve personel verisi, veritabanı yedekleri, çağrı ses kayıtları
- Ortam değişkenleri ve sunucu adresleri (alan adı `panel.example.com` ile değiştirildi)
- Eski sistemi incelemek için yazılmış tek seferlik betikler
- Bildirim ses dosyaları ve Android uygulamasının APK dosyası

## Durum

- Gelmeme riski modeli gölge modda çalışıyor, tahminleri işleme dönüşmüyor.
- Görüşme sırasında ipucu veren koç modülü varsayılan olarak kapalı.
- Çoklu klinik (multi-tenant) altyapısına başlandı, sistem şu an tek klinikle çalışıyor.
