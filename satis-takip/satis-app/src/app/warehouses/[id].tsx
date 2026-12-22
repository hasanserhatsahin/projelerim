import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Card, Empty, KV, ListItem, Screen, SearchBox } from '../../components/ui';
import { useFocusData } from '../../lib/hooks';
import { getWarehouse, listWarehouseStock } from '../../lib/repo';
import { money, qtyFmt } from '../../lib/format';

/** Bir depodaki ürünler */
export default function WarehouseStock() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [q, setQ] = useState('');
  const { data } = useFocusData(async () => ({ w: await getWarehouse(Number(id)), items: await listWarehouseStock(Number(id)) }), [id]);
  const t = q.trim().toLocaleLowerCase('tr');
  const items = (data?.items ?? []).filter((p) => !t || p.name.toLocaleLowerCase('tr').includes(t) || (p.code ?? '').toLowerCase().includes(t) || (p.barcode ?? '').includes(t));
  const value = items.reduce((a, p) => a + Math.max(0, p.wh_qty) * p.cost, 0);

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ title: data?.w?.name ?? 'Depo' }} />
      <FlatList
        data={items}
        keyExtractor={(p) => String(p.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        ListHeaderComponent={
          <View>
            <SearchBox value={q} onChangeText={setQ} placeholder="Ürün adı, kod veya barkod" />
            <Card>
              <KV k="Ürün çeşidi" v={String(items.length)} />
              <KV k="Stok değeri (maliyet)" v={money(value)} />
            </Card>
          </View>
        }
        ListEmptyComponent={<Empty text="Bu depoda stok yok." />}
        renderItem={({ item: p }) => (
          <ListItem title={p.name} subtitle={[p.code, p.barcode].filter(Boolean).join(' · ')}
            right={`${qtyFmt(p.wh_qty)} ${p.unit}`} rightSub={`Toplam: ${qtyFmt(p.stock)}`}
            onPress={() => router.push(`/products/${p.id}`)} />
        )}
      />
    </Screen>
  );
}
