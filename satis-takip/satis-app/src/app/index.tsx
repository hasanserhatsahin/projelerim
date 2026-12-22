import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { C, Card, Row, Screen, Stat, s } from '../components/ui';
import { useFocusData } from '../lib/hooks';
import { dashboard, getSeller, getSettings, listRoute, todayWeekday, WEEKDAYS } from '../lib/repo';
import { useAuth } from '../components/AuthProvider';
import { ROLE_LABEL } from '../lib/auth';
import { dateTr, money, todayStr } from '../lib/format';

type Tile = { label: string; icon: string; href: string; color: string; show?: 'super' | 'companyAdmin' | 'admin' };
const TILES: Tile[] = [
  { label: 'Fatura Kes', icon: '🧾', href: '/sales/new?type=INVOICE', color: C.primary },
  { label: 'Sipariş Al', icon: '📝', href: '/sales/new?type=ORDER', color: '#6B3FD4' },
  { label: 'Tahsilat Al', icon: '💰', href: '/collections/new', color: C.green },
  { label: 'Belgeler', icon: '📂', href: '/sales', color: '#0E7C86' },
  { label: 'Ürün & Stok', icon: '📦', href: '/products', color: C.amber },
  { label: 'Müşteriler', icon: '👥', href: '/customers', color: '#B03A7A' },
  { label: 'Tahsilatlar', icon: '📒', href: '/collections', color: '#3D6B2E' },
  { label: 'Raporlar', icon: '📊', href: '/reports', color: '#2E4A7D' },
  { label: 'İade Al', icon: '↩️', href: '/returns/new', color: '#0F766E' },
  { label: 'Rut Planı', icon: '🗺️', href: '/route', color: '#C2410C' },
  { label: 'Depolar', icon: '🏬', href: '/warehouses', color: '#6D28D9', show: 'admin' },
  { label: 'Ayarlar', icon: '⚙️', href: '/settings', color: '#55606F' },
  { label: 'Kullanıcılarım', icon: '🪪', href: '/team', color: '#4B5563', show: 'companyAdmin' },
  { label: 'Şirketler & Kullanıcılar', icon: '🛡️', href: '/admin', color: '#7C2D12', show: 'super' },
];

export default function Home() {
  const { session, role, offlineDaysLeft } = useAuth();
  const today = todayStr();
  const { data } = useFocusData(async () => {
    const st = await getSettings();
    const seller = await getSeller(Number(st.active_seller_id));
    const d = await dashboard(today);
    const route = await listRoute(todayWeekday());
    return { d, seller, company: st.company_name, routeCount: route.length };
  }, [today]);
  const d = data?.d;
  const tiles = TILES.filter((t) => !t.show || (t.show === 'admin' ? role !== 'SELLER' : t.show === 'super' ? role === 'SUPER_ADMIN' : role === 'COMPANY_ADMIN'));
  const fillers = (3 - (tiles.length % 3)) % 3;

  return (
    <Screen>
      <View style={{ marginBottom: 10 }}>
        <Text style={{ fontWeight: '800', color: C.text, fontSize: 15 }}>
          {session.user.full_name} · <Text style={{ color: C.sub, fontWeight: '600' }}>{ROLE_LABEL[role]}</Text>
        </Text>
        {session.company ? (
          <Text style={[s.sub, { fontSize: 12 }]}>
            {session.company.name}{session.company.license_until ? ` · Lisans ${dateTr(session.company.license_until)}'e kadar` : ''}
          </Text>
        ) : null}
        {offlineDaysLeft !== null ? (
          <Text style={{ color: C.amber, fontSize: 12, marginTop: 2 }}>Çevrimdışı çalışıyor · {offlineDaysLeft} gün içinde internete bağlanın</Text>
        ) : null}
      </View>
      <Card>
        <Text style={s.sub}>{dateTr(today)} · {data?.seller ? `Satıcı: ${data.seller.name}` : 'Satıcı seçilmedi'}</Text>
        <Text style={{ fontSize: 13, color: C.sub, marginTop: 10 }}>Bugünkü Ciro (KDV dahil)</Text>
        <Text style={{ fontSize: 30, fontWeight: '900', color: C.text }}>{money(d?.gross ?? 0)}</Text>
        <Text style={s.sub}>{d?.invoice_count ?? 0} fatura · KDV hariç {money(d?.net ?? 0)}</Text>
      </Card>

      <Row style={{ marginBottom: 12 }}>
        <Stat label="Bugün Tahsilat" value={money(d?.collected ?? 0)} tone={C.green} onPress={() => router.push('/collections')} />
        <Stat label="Bugün Sipariş" value={`${d?.order_count ?? 0} · ${money(d?.order_total ?? 0)}`} />
      </Row>
      <Row style={{ marginBottom: 14 }}>
        <Stat label="Açık Sipariş" value={String(d?.openOrders ?? 0)} tone={C.primary} onPress={() => router.push('/sales?type=ORDER')} />
        <Stat label="Kritik Stok" value={String(d?.critical ?? 0)} tone={d?.critical ? C.red : C.text} onPress={() => router.push('/products?critical=1')} />
        <Stat label="e-Belge Bekleyen" value={String(d?.pendingEinvoice ?? 0)} tone={d?.pendingEinvoice ? C.amber : C.text} onPress={() => router.push('/sales?type=INVOICE')} />
      </Row>

      <Pressable onPress={() => router.push(`/customers?day=${todayWeekday()}`)} style={[s.card, { flexDirection: 'row', alignItems: 'center', padding: 12 }]}>
        <Text style={{ fontSize: 22, marginRight: 10 }}>📍</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '800', color: C.text }}>Bugünün rutu · {WEEKDAYS[todayWeekday() - 1].long}</Text>
          <Text style={s.sub}>{data?.routeCount ?? 0} müşteri ziyaret edilecek</Text>
        </View>
        <Text style={{ color: C.primary, fontWeight: '800' }}>Gör ›</Text>
      </Pressable>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {tiles.map((t) => (
          <Pressable
            key={t.href}
            onPress={() => router.push(t.href as never)}
            style={({ pressed }) => [{
              width: '31.5%', aspectRatio: 1, backgroundColor: '#fff', borderRadius: 14, marginBottom: 10,
              alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border, opacity: pressed ? 0.7 : 1,
            }]}
          >
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: t.color + '1A', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 24 }}>{t.icon}</Text>
            </View>
            <Text style={{ marginTop: 8, fontWeight: '700', color: C.text, fontSize: 13, textAlign: 'center' }}>{t.label}</Text>
          </Pressable>
        ))}
        {Array.from({ length: fillers }).map((_, i) => <View key={`f${i}`} style={{ width: '31.5%' }} />)}
      </View>
    </Screen>
  );
}
