import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Badge, Btn, Empty, ListItem, Row, Screen, SearchBox, Segmented, Card, KV } from '../../components/ui';
import { useFocusData } from '../../lib/hooks';
import { listProducts } from '../../lib/repo';
import { money, qtyFmt } from '../../lib/format';
import { shareText } from '../../lib/printer';
import { showError } from '../../lib/hooks';
import { useAuth } from '../../components/AuthProvider';

export default function Products() {
  const { isAdmin } = useAuth();
  const params = useLocalSearchParams<{ critical?: string }>();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'critical'>(params.critical ? 'critical' : 'all');
  const { data } = useFocusData(() => listProducts(q), [q]);
  const all = data ?? [];
  const items = filter === 'critical' ? all.filter((p) => p.stock <= p.critical_stock) : all;
  const stockValue = all.reduce((t, p) => t + Math.max(0, p.stock) * p.cost, 0);
  const saleValue = all.reduce((t, p) => t + Math.max(0, p.stock) * p.price, 0);

  const exportCsv = async () => {
    try {
      const head = 'Kod;Barkod;Ürün;Birim;Fiyat;Maliyet;KDV;Stok;Kritik\n';
      const rows = all.map((p) => [p.code, p.barcode, p.name, p.unit, p.price, p.cost, p.vat_rate, p.stock, p.critical_stock]
        .map((v) => String(v ?? '').replace(/;/g, ',')).join(';')).join('\n');
      await shareText('stok-raporu.csv', '﻿' + head + rows, 'text/csv');
    } catch (e) { showError(e); }
  };

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ headerRight: () => (isAdmin ? <Btn title="+ Ürün" small variant="secondary" onPress={() => router.push('/products/new')} /> : null) }} />
      <FlatList
        data={items}
        keyExtractor={(p) => String(p.id)}
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <SearchBox value={q} onChangeText={setQ} placeholder="Ürün adı, kod veya barkod" />
            <Segmented value={filter} onChange={setFilter} options={[{ key: 'all', label: `Tümü (${all.length})` }, { key: 'critical', label: 'Kritik Stok' }]} />
            <Card>
              <KV k="Stok değeri (maliyet)" v={money(stockValue)} />
              <KV k="Stok değeri (satış, KDV hariç)" v={money(saleValue)} />
              <Row style={{ marginTop: 8 }}>
                <Btn title="Stok listesini dışa aktar (CSV)" small variant="ghost" onPress={exportCsv} style={{ flex: 1 }} />
              </Row>
            </Card>
          </View>
        }
        ListEmptyComponent={<Empty text="Ürün yok. Sağ üstten ürün ekleyin." />}
        renderItem={({ item: p }) => (
          <ListItem
            title={p.name}
            subtitle={[p.code, p.barcode].filter(Boolean).join(' · ') || `KDV %${p.vat_rate}`}
            right={money(p.price)}
            rightSub={`Stok: ${qtyFmt(p.stock)} ${p.unit}`}
            badge={p.stock <= p.critical_stock ? <Badge text={p.stock <= 0 ? 'Stok yok' : 'Kritik stok'} tone={p.stock <= 0 ? 'red' : 'amber'} /> : undefined}
            onPress={() => router.push(`/products/${p.id}`)}
          />
        )}
      />
    </Screen>
  );
}
