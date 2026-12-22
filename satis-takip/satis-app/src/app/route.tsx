import { useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Btn, C, Empty, PickerModal, Screen, s } from '../components/ui';
import { openDirections } from '../components/RouteMap';
import { usePin } from '../components/PinProvider';
import { showError, useFocusData } from '../lib/hooks';
import {
  Customer, getCustomerRouteDays, listCustomers, listRoute, removeFromRoute, reorderRoute, routeDayCounts, setCustomerRouteDays,
  todayWeekday, WEEKDAYS,
} from '../lib/repo';
import { money } from '../lib/format';

/** 7 günlük rut planı: güne müşteri ekleme, sıralama, çıkarma */
export default function RoutePlan() {
  const params = useLocalSearchParams<{ day?: string }>();
  const [day, setDay] = useState<number>(Number(params.day) || todayWeekday());
  const [picker, setPicker] = useState(false);
  const [candidates, setCandidates] = useState<Customer[]>([]);
  const requirePin = usePin();
  const { data, reload } = useFocusData(async () => ({ rows: await listRoute(day), counts: await routeDayCounts() }), [day]);
  const rows = data?.rows ?? [];
  const today = todayWeekday();

  const guard = () => requirePin('Rut planını değiştirmek yönetici onayı gerektirir.');

  const move = async (index: number, dir: -1 | 1) => {
    const j = index + dir;
    if (j < 0 || j >= rows.length || !(await guard())) return;
    const ids = rows.map((r) => r.id);
    [ids[index], ids[j]] = [ids[j], ids[index]];
    await reorderRoute(day, ids).catch(showError);
    reload();
  };

  const remove = async (customerId: number) => {
    if (!(await guard())) return;
    await removeFromRoute(day, customerId).catch(showError);
    reload();
  };

  const openPicker = async () => {
    if (!(await guard())) return;
    searchCandidates('');
    setPicker(true);
  };
  const searchCandidates = (q: string) =>
    listCustomers(q).then((all) => setCandidates(all.filter((c) => !rows.some((r) => r.id === c.id)))).catch(showError);

  const add = async (c: Customer) => {
    setPicker(false);
    try {
      const days = await getCustomerRouteDays(c.id);
      await setCustomerRouteDays(c.id, [...days, day]);
      reload();
    } catch (e) { showError(e); }
  };

  const located = rows.filter((r) => r.lat != null && r.lng != null).map((r) => ({ lat: r.lat!, lng: r.lng! }));

  return (
    <Screen scroll={false}>
      <FlatList
        data={rows}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        ListHeaderComponent={
          <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }} contentContainerStyle={{ gap: 6 }}>
              {WEEKDAYS.map((w) => {
                const on = w.day === day;
                const n = data?.counts[w.day] ?? 0;
                return (
                  <Pressable key={w.day} onPress={() => setDay(w.day)} style={{
                    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1,
                    borderColor: on ? C.primary : C.border, backgroundColor: on ? C.primary : '#fff',
                  }}>
                    <Text style={{ color: on ? '#fff' : C.text, fontWeight: '700' }}>{w.short}{w.day === today ? ' •' : ''}{n ? ` (${n})` : ''}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Text style={[s.cardTitle, { marginBottom: 8 }]}>{WEEKDAYS[day - 1].long} · {rows.length} müşteri</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <Btn title="+ Müşteri Ekle" small style={{ flex: 1 }} onPress={openPicker} />
              <Btn title="🗺  Haritada Gör" small variant="secondary" style={{ flex: 1 }} onPress={() => router.push(`/customers?day=${day}&view=map`)} />
            </View>
            {located.length ? <Btn title="Google Maps'te sırayla yol tarifi" small variant="ghost" style={{ marginBottom: 12 }} onPress={() => openDirections(located)} /> : null}
          </View>
        }
        ListEmptyComponent={<Empty text="Bu güne müşteri eklenmemiş." />}
        renderItem={({ item: r, index }) => (
          <View style={[s.item, { paddingVertical: 10 }]}>
            <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
              <Text style={{ color: C.primary, fontWeight: '800' }}>{index + 1}</Text>
            </View>
            <Pressable style={{ flex: 1 }} onPress={() => router.push(`/customers/${r.id}`)}>
              <Text style={s.itemTitle} numberOfLines={1}>{r.name}</Text>
              <Text style={[s.sub, { fontSize: 12 }]} numberOfLines={1}>
                {[r.district, r.city].filter(Boolean).join(', ') || '—'} · {money(r.balance)}{r.lat == null ? ' · konum yok' : ''}
              </Text>
            </Pressable>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              <IconBtn label="▲" onPress={() => move(index, -1)} disabled={index === 0} />
              <IconBtn label="▼" onPress={() => move(index, 1)} disabled={index === rows.length - 1} />
              <IconBtn label="✕" onPress={() => remove(r.id)} danger />
            </View>
          </View>
        )}
      />
      <PickerModal visible={picker} title={`${WEEKDAYS[day - 1].long} rutuna ekle`} items={candidates} onClose={() => setPicker(false)}
        keyOf={(c) => c.id} labelOf={(c) => c.name} subOf={(c) => [c.district, c.city, c.phone].filter(Boolean).join(' · ')}
        onSelect={add} onSearch={searchCandidates} />
    </Screen>
  );
}

function IconBtn({ label, onPress, disabled, danger }: { label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={4} style={{
      width: 34, height: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center',
      backgroundColor: danger ? C.redSoft : C.primarySoft, opacity: disabled ? 0.35 : 1,
    }}>
      <Text style={{ color: danger ? C.red : C.primary, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
}
