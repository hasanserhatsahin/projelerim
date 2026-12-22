# Satış Takip – Mobil Satış, Sipariş & Fatura Uygulaması

Saha satışı için telefondan çalışan, internet olmadan da kullanılabilen (veriler cihazda SQLite'ta tutulur) satış/sipariş uygulaması.

## Özellikler

| Modül | Neler var |
|---|---|
| **Ürünler & Stok** | Ürün ekleme/düzenleme (kod, barkod, birim, KDV hariç fiyat, maliyet, KDV %0/1/10/20), açılış stoğu, stok giriş/çıkış/sayım, hareket geçmişi, kritik stok uyarısı, stok değeri, CSV dışa aktarma |
| **Satış** | Fatura veya sipariş oluşturma, satır bazında **2 kademeli iskonto** (İsk.1 + İsk.2), belge geneli **genel iskonto %**, KDV kırılımı, yazıyla tutar, stok kontrolü |
| **Sipariş** | Siparişi tek dokunuşla faturaya dönüştürme (stok o anda düşer), açık sipariş takibi |
| **e-Fatura / e-Arşiv** | Müşteri e-Fatura mükellefiyse TİCARİFATURA, değilse EARSIVFATURA profili; UBL-TR 1.2 XML üretimi; entegratöre gönderim; ETTN takibi; XML paylaşma |
| **Tahsilat** | Nakit / kredi kartı / havale / çek / senet, cari bakiye, makbuz no, iptal |
| **Zebra yazdırma** | Fatura, sipariş formu, tahsilat makbuzu ve gün sonu raporu **ZPL** formatında; Bluetooth, Wi-Fi (port 9100) veya .zpl dosyası paylaşma; 2"/3"/4" kağıt; Türkçe karakter (^CI28) veya sade mod |
| **Raporlar** | Ciro (KDV hariç/dahil), satıcı bazlı rapor, ürün bazlı satış ve brüt kâr, günlük ciro, cari bakiye listesi, CSV dışa aktarma, gün sonu raporunu yazdırma |
| **Satıcılar** | Birden çok satıcı, cihaz başına aktif satıcı, tüm belgeler satıcıya bağlı |

## Çalıştırma

Bluetooth/Wi-Fi yazıcı modülleri yerel (native) kod içerdiği için uygulama **Expo Go'da değil, development build** ile çalışır.

### Android telefona APK kurmak (önerilen, Mac'te Android Studio gerekmez)
```bash
npm install
npx eas-cli@latest login
npx eas-cli@latest build --profile preview --platform android
```
Derleme bitince verilen bağlantıdan APK'yı telefona indirip kurun.

### Geliştirme sırasında
```bash
npx eas-cli@latest build --profile development --platform android   # bir kez
npx expo start --dev-client                                         # sonra her seferinde
```

### Kontroller
```bash
npx tsc --noEmit
```

## Üyelik, roller ve lisans

Hesaplar yalnızca **süper admin** (uygulama sahibi) tarafından açılır. Uygulamada “kayıt ol” yoktur.

| Rol | Yetkiler |
|---|---|
| **Süper Admin** | Şirket açar/kapatır, lisans süresi ve kullanıcı limiti verir, tüm kullanıcıları açar, şifre sıfırlar, pasifleştirir, oturum kapatır. Uygulamada “Şirketler & Kullanıcılar” ekranı. |
| **Şirket Yöneticisi** (şirket başına 1) | Firma/e-fatura/seri/stok/güvenlik ayarları, ürün-fiyat-stok yönetimi, rut planı, iptaller, sınırsız iskonto. Kendi kullanıcılarını **görür ama açamaz**. |
| **Satıcı** | Satış, sipariş, tahsilat, müşteri ekleme, konum alma, raporlar, yazıcı ayarı. Ürün/fiyat değiştiremez; iptal, rut değişikliği ve sınırı aşan iskonto için yönetici onayı (PIN veya yönetici şifresi) gerekir. |

- Bir kullanıcı aynı anda tek cihazda oturum açabilir; yeni cihazdan giriş eskisini kapatır.
- Uygulama her açılışta hesabı ve lisansı sunucudan doğrular. İnternet yoksa son doğrulamadan itibaren **7 gün** çalışır.
- Şirket pasif yapılınca veya lisansı bitince uygulama kilitlenir (cihazdaki veriler silinmez).
- Satış verileri her telefonda ayrı tutulur; sunucu yalnızca üyelik ve lisans içindir.

### Sunucuyu çalıştırma (`../server`)
Ek paket gerekmez (Node.js 22.5+).
```bash
cd server && npm start          # yalnızca bu bilgisayardan erişim (emülatör: http://10.0.2.2:4000)
cd server && npm run start:lan  # aynı Wi-Fi'deki gerçek telefonlar için (http://<bilgisayar-ip>:4000)
cd server && npm test           # yetki testleri
```
İlk çalıştırmada süper admin hesabı oluşturulur ve giriş bilgileri `server/data/ilk-giris.txt` dosyasına yazılır. İlk girişten sonra şifreyi uygulamadan (Ayarlar → Hesabım) değiştirip bu dosyayı silin.

> Canlı kullanımda sunucu HTTPS arkasında (ör. bir VPS + Caddy/Nginx) çalışmalı ve uygulama `SERVER_URL=https://...` ile derlenmelidir. Şu anki derleme yerel test için şifresiz HTTP'ye izin verir.

## Konum ve 7 günlük rut planı
- **Müşteri kartı → Konum → “Konumu Al”**: telefonun GPS'iyle müşterinin koordinatı kaydedilir; haritada işaret sürüklenerek ince ayar yapılabilir; “Yol tarifi” Google Maps'i açar.
- **Müşteri kartı → Rut Günleri**: müşteri Pazartesi–Pazar arasında bir veya birkaç güne eklenir.
- **Rut Planı** ekranı: gün seçip müşteri ekleme, sıralama (▲▼), çıkarma; tüm rutu Google Maps'te sırayla yol tarifi olarak açma.
- **Müşteriler** ekranı açılınca o günün rutu gelir; **Harita** sekmesi o günün müşterilerini numaralı işaretlerle gösterir (bakiyesi olanlar kırmızı).

### Google Maps anahtarı
Uygulama içi harita için Google Cloud'da “Maps SDK for Android” etkinleştirilmiş bir API anahtarı gerekir. Proje klasöründe `.env.local` dosyasına yazıp yeniden derleyin:
```
GOOGLE_MAPS_API_KEY=AIza...
```
Anahtar yokken harita yerine “Google Maps'te aç” düğmesi görünür (anahtar gerektirmez).

## Zebra yazıcı kurulumu
1. Yazıcıyı telefonun **Bluetooth ayarlarından** eşleştirin (Zebra ZQ310/ZQ320/ZQ510/ZQ520/ZQ610/iMZ/QLn gibi mobil modeller).
2. Uygulamada **Ayarlar → Zebra Yazıcı → Bluetooth → Eşleşmiş yazıcılardan seç**.
3. Kağıt genişliğini seçin ve **Test Yazdır**'a basın.
4. Türkçe karakterler bozuk çıkarsa “Türkçe karakterleri sadeleştir” seçeneğini açın.

> iPhone'da Zebra Bluetooth yazıcılar Apple MFi protokolü (`com.zebra.rawport`) ile çalışır; bu ayar `app.json`'da tanımlıdır ancak uygulama öncelikle Android için tasarlanmıştır. iPhone'da Wi-Fi yazıcı veya “Dosya Paylaş” modu sorunsuz çalışır.

## e-Fatura entegrasyonu
GİB'e doğrudan gönderim yapılamaz; faturalar bir **özel entegratör** üzerinden gönderilir (Uyumsoft, Sovos/Foriba, Logo, İzibiz, QNB eFinans, Mysoft vb.).

- **Test Modu** (varsayılan): Gerçek gönderim yapmaz; ETTN üretir ve faturayı “gönderildi” olarak işaretler.
- **Entegratör (HTTP)**: Faturanın UBL-TR XML'ini aşağıdaki JSON ile ayarlardaki adrese `POST` eder. Bu adres, entegratörünüzün API'sini çağıran küçük bir ara servis olmalıdır (entegratör API'lerinin çoğu SOAP'tır ve imza/kimlik bilgilerinin telefonda tutulmaması daha güvenlidir).

```json
// İstek
{ "uuid": "ETTN", "documentNo": "FTR2026000000001", "profile": "TICARIFATURA|EARSIVFATURA",
  "receiverTaxNo": "1234567890", "receiverAlias": "urn:mail:...", "receiverEmail": "...",
  "total": 375.88, "earsivSendType": "KAGIT|ELEKTRONIK|null", "xmlBase64": "..." }
// Beklenen yanıt (documentNo isteğe bağlı: entegratör numara veriyorsa belge no onunla güncellenir)
{ "success": true, "uuid": "ETTN", "documentNo": "FTR2026000000001", "message": "Kuyruğa alındı" }
```
- ETTN gönderimden **önce** kaydedilir; zaman aşımı sonrası tekrar gönderimde aynı ETTN kullanılır. Ara servisiniz aynı ETTN ikinci kez gelirse yeni fatura oluşturmamalı, mevcut sonucu dönmelidir.
- e-Arşivde gönderim şekli müşterinin e-postası varsa `ELEKTRONIK`, yoksa `KAGIT` olarak işaretlenir.

Başka bir entegratörü doğrudan bağlamak için `src/lib/einvoice.ts` içindeki `EInvoiceProvider` arayüzünü uygulamanız yeterli.

> Üretilen XML, UBL-TR 1.2 yapısına uygundur ancak canlıya geçmeden önce entegratörünüzün test ortamında doğrulatılmalıdır (bazı entegratörler ek alan veya XSLT şablonu ister).

## Proje yapısı
```
src/app/            Ekranlar (Expo Router)
  index.tsx         Ana sayfa / günlük özet
  sales/            Yeni satış, belge listesi, belge detayı
  collections/      Tahsilat al, liste, makbuz
  products/         Ürün listesi, ürün & stok
  customers/        Müşteri listesi, müşteri kartı
  reports.tsx       Raporlar
  settings.tsx      Firma, satıcılar, yazıcı, e-fatura, seriler
src/lib/
  db.ts             SQLite şeması
  repo.ts           Veri işlemleri ve rapor sorguları
  calc.ts           İskonto / KDV hesapları
  zpl.ts            Zebra ZPL çıktıları
  printer.ts        Bluetooth / Wi-Fi / paylaşım
  einvoice.ts       UBL-TR XML ve entegratör katmanı
```

## Güvenlik
- **Ayarlar → Güvenlik** bölümünden yönetici PIN'i tanımlanabilir. PIN varken ayarlara giriş, fatura/sipariş/makbuz iptali ve iskonto sınırını aşan satışlar PIN ister.
- **En fazla iskonto %** liste fiyatına göre hesaplanır (fiyatı elle düşürmek de iskonto sayılır).
- PIN ve entegratör şifresi/token'ı cihazın şifreli deposunda (Android Keystore / iOS Keychain) tutulur.

## Fatura numaraları
- Hiç gönderilmemiş, serinin son numaralı faturası iptal edilirse sayaç geri alınır; seride boşluk kalmaz (iptal edilen kayıt `İ-` önekiyle saklanır).
- Gönderimi denenmiş bir fatura iptal edilirse numara korunur; iptalden önce entegratör portalında faturanın oluşmadığı kontrol edilmelidir.
- Her cihaza **farklı seri** verilmelidir, aksi halde iki cihaz aynı numarayı üretir.

## Bilinen sınırlar
- **Yazıcı kütüphaneleri (`react-native-bluetooth-classic`, `react-native-tcp-socket`) React Native'in yeni mimarisinde resmi olarak test edilmemiştir.** İlk APK derlemesinde Zebra yazıcıyla mutlaka denenmelidir; sorun çıkarsa Zebra'nın kendi Link-OS SDK'sı ile bir yerel modül yazılması gerekir.
- Satış verileri, ürünler ve rut planları yalnızca cihazdadır; telefonlar arasında senkronizasyon yoktur. Şirket yöneticisinin hazırladığı ürün listesi veya rut planı satıcının telefonuna otomatik gitmez (yönetici onayıyla satıcının telefonunda düzenlenir). Ortak veri için sunucuya senkronizasyon eklenmesi gerekir.
- Barkod okuyucu (kamera) henüz yok; ürün arama barkod numarasıyla yapılabilir.
