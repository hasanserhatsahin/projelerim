import { useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Badge, Btn, C, Empty, ListItem, Screen, SearchBox, Segmented, s } from '../../components/ui';
import { MapPoint, openDirections, RouteMap } from '../../components/RouteMap';
import { useFocusData } from '../../lib/hooks';
import { listCustomers, listRoute, routeDayCounts, todayWeekday, WEEKDAYS } from '../../lib/repo';
import { money } from '../../lib/format';

type DayFilter = 'all' | number;

export default function Customers() {
  const params = useLocalSearchParams<{ day?: string; view?: string }>();
  const [q, setQ] = useState('');
  const [day, setDay] = useState<DayFilter>(params.day ? (params.day === 'all' ? 'all' : Number(params.day)) : todayWeekday());
  const [view, setView] = useState<'list' | 'map'>(params.view === 'map' ? 'map' : 'list');
  const { data } = useFocusData(async () => {
    const counts = await routeDayCounts();
    if (day === 'all') return { counts, rows: (await listCustomers(q)).map((c) => ({ ...c, sort_order: 0 })) };
    const t = q.trim().toLocaleLowerCase('tr');
    const rows = (await listRoute(day)).filter((c) => !t || c.name.toLocaleLowerCase('tr').includes(t) || (c.phone ?? '').includes(t));
    return { counts, rows };
  }, [q, day]);

  const rows = data?.rows ?? [];
  const located = rows.filter((c) => c.lat != null && c.lng != null);
  const points: MapPoint[] = located.map((c, i) => ({
    id: c.id, title: c.name, lat: c.lat!, lng: c.lng!,
    order: day === 'all' ? undefined : rows.indexOf(c) + 1,
    subtitle: `Bakiye ${money(c.balance)}${c.phone ? ' · ' + c.phone : ''}`,
    color: c.balance > 0 ? C.red : C.primary,
  }));
  const missing = rows.length - located.length;
  const today = todayWeekday();

  const header = (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }} contentContainerStyle={{ gap: 6 }}>
        <DayChip label="Tümü" active={day === 'all'} onPress={() => setDay('all')} />
        {WEEKDAYS.map((w) => (
          <DayChip key={w.day} label={`${w.short}${w.day === today ? ' •' : ''}`} count={data?.counts[w.day]}
            active={day === w.day} onPress={() => setDay(w.day)} />
        ))}
      </ScrollView>
      <Segmented value={view} onChange={setView} options={[{ key: 'list', label: 'Liste' }, { key: 'map', label: `Harita (${located.length})` }]} />
      {view === 'list' ? <SearchBox value={q} onChangeText={setQ} placeholder="Ad, VKN/TCKN veya telefon" /> : null}
      {day !== 'all' ? (
        <View style={[s.row, { marginBottom: 10 }]}>
          <Text style={s.sub}>{WEEKDAYS[day - 1].long} rutu · {rows.length} müşteri</Text>
          <Btn title="Rutu düzenle" small variant="ghost" onPress={() => router.push(`/route?day=${day}`)} />
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ headerRight: () => <Btn title="+ Müşteri" small variant="secondary" onPress={() => router.push('/customers/new')} /> }} />
      {view === 'map' ? (
        <View style={{ flex: 1, padding: 14 }}>
          {header}
          <RouteMap points={points} style={{ flex: 1, minHeight: 300 }} onPressPoint={(id) => router.push(`/customers/${id}`)} />
          {missing > 0 ? <Text style={[s.sub, { fontSize: 12, marginTop: 6 }]}>{missing} müşterinin konumu kayıtlı değil (haritada görünmez).</Text> : null}
          {points.length ? <Btn title="Bu rutu Google Maps'te yol tarifiyle aç" variant="ghost" small style={{ marginTop: 8 }} onPress={() => openDirections(points)} /> : null}
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(c) => String(c.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
          ListHeaderComponent={header}
          ListEmptyComponent={<Empty text={day === 'all' ? 'Müşteri yok. Sağ üstten ekleyin.' : 'Bu güne ait rutta müşteri yok.'} />}
          renderItem={({ item: c, index }) => (
            <ListItem
              title={day === 'all' ? c.name : `${index + 1}. ${c.name}`}
              subtitle={[c.district, c.city, c.phone].filter(Boolean).join(' · ') || (c.tax_no ?? '')}
              right={money(c.balance)}
              rightSub="bakiye"
              badge={
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Badge text={c.is_einvoice_user ? 'e-Fatura' : 'e-Arşiv'} tone={c.is_einvoice_user ? 'blue' : 'gray'} />
                  {c.lat == null ? <Badge text="Konum yok" tone="amber" /> : null}
                </View>
              }
              onPress={() => router.push(`/customers/${c.id}`)}
            />
          )}
        />
      )}
    </Screen>
  );
}

function DayChip({ label, active, count, onPress }: { label: string; active: boolean; count?: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{
      paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1,
      borderColor: active ? C.primary : C.border, backgroundColor: active ? C.primary : '#fff',
    }}>
      <Text style={{ color: active ? '#fff' : C.text, fontWeight: '700' }}>{label}{count ? ` (${count})` : ''}</Text>
    </Pressable>
  );
}
