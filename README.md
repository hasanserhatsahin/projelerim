# Projelerim

Hasan Serhat Şahin, Yazılım Mühendisliği öğrencisi (Nişantaşı Üniversitesi)

## Satış Takip Mobil Uygulaması
Saha satış ekipleri için mobil uygulama ve üyelik sunucusu. Yapay zekâ desteğiyle geliştirildi.

- Sipariş, fatura, tahsilat, stok ve cari bakiye takibi
- Haftalık rut planı, harita ve Zebra yazıcıdan belge yazdırma
- Rol bazlı kullanıcı ve lisans yönetimi

**Teknolojiler:** React Native (Expo), TypeScript, SQLite, Node.js

### Ekran görüntüleri

| Ana sayfa | Fatura | Rut planı | Ürün ve stok |
|---|---|---|---|
| <img src="satis-takip/ekran-goruntuleri/ana-sayfa.png" width="200" alt="Ana sayfa: günlük ciro, tahsilat ve menü"> | <img src="satis-takip/ekran-goruntuleri/belge.png" width="200" alt="Fatura: kalemler, iskonto ve KDV toplamları"> | <img src="satis-takip/ekran-goruntuleri/rut.png" width="200" alt="Haftalık rut planı"> | <img src="satis-takip/ekran-goruntuleri/urunler.png" width="200" alt="Ürün listesi ve stok durumu"> |

Görüntülerdeki firma, müşteri ve tutarlar örnektir. Ekranlar uygulamanın tarayıcı önizlemesinden alınmıştır.

| Klasör | İçerik |
|---|---|
| [satis-takip/satis-app](satis-takip/satis-app) | Mobil uygulama |
| [satis-takip/server](satis-takip/server) | Üyelik ve lisans sunucusu |

Sunucu testleri (Node.js 22.5+): `cd satis-takip/server && npm test`
