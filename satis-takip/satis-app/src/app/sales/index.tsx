import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Btn, Empty, ListItem, Row, Screen, SearchBox, Segmented, Card, KV } from '../../components/ui';
import { useFocusData } from '../../lib/hooks';
import { docBadge } from '../../components/docBadge';
import { DocType, listDocuments } from '../../lib/repo';
import { addDays, dateTr, money, todayStr } from '../../lib/format';

type Range = 'today' | 'week' | 'month' | 'all';
const rangeFrom = (r: Range) => {
  const t = todayStr();
  if (r === 'today') return t;
  if (r === 'week') return addDays(t, -6);
  if (r === 'month') return t.slice(0, 8) + '01';
  return undefined;
};

export default function Sales() {
  const params = useLocalSearchParams<{ type?: string }>();
  const [type, setType] = useState<'ALL' | DocType>((params.type as DocType) ?? 'ALL');
  const [range, setRange] = useState<Range>('month');
  const [q, setQ] = useState('');
  const { data } = useFocusData(
    () => listDocuments({ type: type === 'ALL' ? undefined : type, from: rangeFrom(range), search: q || undefined }),
    [type, range, q],
  );
  const items = data ?? [];
  const active = items.filter((d) => d.status !== 'CANCELLED');
  const invTotal = active.filter((d) => d.type === 'INVOICE').reduce((t, d) => t + d.grand_total, 0);
  const ordTotal = active.filter((d) => d.type === 'ORDER').reduce((t, d) => t + d.grand_total, 0);

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ headerRight: () => <Btn title="+ Yeni" small variant="secondary" onPress={() => router.push(`/sales/new?type=${type === 'ORDER' ? 'ORDER' : 'INVOICE'}`)} /> }} />
      <FlatList
        data={items}
        keyExtractor={(d) => String(d.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        ListHeaderComponent={
          <View>
            <Segmented value={type} onChange={setType} options={[{ key: 'ALL', label: 'Tümü' }, { key: 'INVOICE', label: 'Fatura' }, { key: 'ORDER', label: 'Sipariş' }, { key: 'RETURN', label: 'İade' }]} />
            <Segmented value={range} onChange={setRange} options={[{ key: 'today', label: 'Bugün' }, { key: 'week', label: '7 Gün' }, { key: 'month', label: 'Bu Ay' }, { key: 'all', label: 'Tümü' }]} />
            <SearchBox value={q} onChangeText={setQ} placeholder="Müşteri veya belge no" />
            <Card>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}><KV k="Fatura" v={money(invTotal)} /></View>
              </Row>
              <KV k="Sipariş" v={money(ordTotal)} />
            </Card>
          </View>
        }
        ListEmptyComponent={<Empty text="Belge bulunamadı." />}
        renderItem={({ item: d }) => (
          <ListItem
            title={d.customer_name ?? ''}
            subtitle={`${d.doc_no} · ${dateTr(d.date)}${d.seller_name ? ' · ' + d.seller_name : ''}`}
            right={money(d.grand_total)}
            badge={docBadge(d)}
            onPress={() => router.push(`/sales/${d.id}`)}
          />
        )}
      />
    </Screen>
  );
}
