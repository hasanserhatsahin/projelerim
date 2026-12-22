import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { Badge, Btn, Card, Empty, KV, ListItem, Screen, Segmented } from '../../components/ui';
import { useFocusData } from '../../lib/hooks';
import { listCollections, PAY_METHODS, payLabel } from '../../lib/repo';
import { addDays, dateTr, money, todayStr } from '../../lib/format';

type Range = 'today' | 'week' | 'month' | 'all';

export default function Collections() {
  const [range, setRange] = useState<Range>('today');
  const t = todayStr();
  const from = range === 'today' ? t : range === 'week' ? addDays(t, -6) : range === 'month' ? t.slice(0, 8) + '01' : undefined;
  const { data } = useFocusData(() => listCollections({ from }), [from]);
  const items = data ?? [];
  const active = items.filter((k) => !k.cancelled);
  const total = active.reduce((a, k) => a + k.amount, 0);

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ headerRight: () => <Btn title="+ Tahsilat" small variant="secondary" onPress={() => router.push('/collections/new')} /> }} />
      <FlatList
        data={items}
        keyExtractor={(k) => String(k.id)}
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        ListHeaderComponent={
          <View>
            <Segmented value={range} onChange={setRange} options={[{ key: 'today', label: 'Bugün' }, { key: 'week', label: '7 Gün' }, { key: 'month', label: 'Bu Ay' }, { key: 'all', label: 'Tümü' }]} />
            <Card>
              {PAY_METHODS.map((m) => {
                const sum = active.filter((k) => k.method === m.key).reduce((a, k) => a + k.amount, 0);
                return sum ? <KV key={m.key} k={m.label} v={money(sum)} /> : null;
              })}
              <KV k="Toplam" v={money(total)} bold />
            </Card>
          </View>
        }
        ListEmptyComponent={<Empty text="Tahsilat yok." />}
        renderItem={({ item: k }) => (
          <ListItem
            title={k.customer_name ?? ''}
            subtitle={`${k.receipt_no} · ${dateTr(k.date)} · ${payLabel(k.method)}`}
            right={money(k.amount)}
            rightSub={k.seller_name ?? ''}
            badge={k.cancelled ? <Badge text="İptal" tone="red" /> : undefined}
            onPress={() => router.push(`/collections/${k.id}`)}
          />
        )}
      />
    </Screen>
  );
}
