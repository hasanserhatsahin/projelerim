# Projelerim

Hasan Serhat Şahin, Yazılım Mühendisliği öğrencisi (Nişantaşı Üniversitesi)

## Satış Takip Mobil Uygulaması
Saha satış ekipleri için mobil uygulama ve üyelik sunucusu. Yapay zekâ desteğiyle geliştirildi.

- Sipariş, fatura, tahsilat, stok ve cari bakiye takibi
- Haftalık rut planı, harita ve Zebra yazıcıdan belge yazdırma
- Rol bazlı kullanıcı ve lisans yönetimi

**Teknolojiler:** React Native (Expo), TypeScript, SQLite, Node.js

| Klasör | İçerik |
|---|---|
| [satis-takip/satis-app](satis-takip/satis-app) | Mobil uygulama |
| [satis-takip/server](satis-takip/server) | Üyelik ve lisans sunucusu |

Sunucu testleri (Node.js 22.5+): `cd satis-takip/server && npm test`

## Serhat Oto Tamir
Oto yedek parça mağazası için e-ticaret web uygulaması. Bitirme projesi, Ekim 2026.

- Ürün, sepet, kupon, sipariş ve iade yönetimi
- JWT ile giriş, müşteri ve yönetici yetkileri
- Docker, GitHub Actions ile CI/CD, Prometheus ve Grafana ile izleme

**Teknolojiler:** Java, Spring Boot, React, PostgreSQL, Docker
