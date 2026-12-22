import { useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { Badge, Btn, C, Card, Empty, Field, KV, Row, Screen, s } from '../../components/ui';
import { useAuth } from '../../components/AuthProvider';
import { showError, useFocusData } from '../../lib/hooks';
import { listWarehouseSummaries, saveSettings, saveWarehouse, Warehouse, warehouseRoles } from '../../lib/repo';
import { money, qtyFmt } from '../../lib/format';

type RoleKey = 'sales_warehouse_id' | 'good_return_warehouse_id' | 'damaged_return_warehouse_id';
const ROLE_LABELS: { key: RoleKey; label: string; short: string }[] = [
  { key: 'sales_warehouse_id', label: 'Satış deposu (faturalar buradan düşer)', short: 'Satış' },
  { key: 'good_return_warehouse_id', label: 'Sağlam iade deposu', short: 'Sağlam iade' },
  { key: 'damaged_return_warehouse_id', label: 'Bozuk iade deposu', short: 'Bozuk iade' },
];

/** Şirket yöneticisi: depoları açar, adlandırır, pasifleştirir ve satış/iade depolarını seçer */
export default function Warehouses() {
  const { isAdmin } = useAuth();
  const [form, setForm] = useState<{ id?: number; name: string; note: string; active: boolean } | null>(null);
  const { data, reload } = useFocusData(async () => ({ list: await listWarehouseSummaries(), roles: await warehouseRoles() }), []);

  if (!isAdmin) return <Screen><Empty text="Depoları yalnızca şirket yöneticisi yönetebilir." /></Screen>;
  const list = data?.list ?? [];
  const roles = data?.roles;
  const roleOf = (id: number) => ROLE_LABELS.filter((r) =>
    (r.key === 'sales_warehouse_id' && roles?.sales === id) ||
    (r.key === 'good_return_warehouse_id' && roles?.goodReturn === id) ||
    (r.key === 'damaged_return_warehouse_id' && roles?.damagedReturn === id));

  const save = async () => {
    if (!form) return;
    try {
      await saveWarehouse({ id: form.id, name: form.name, note: form.note.trim() || null, active: form.active ? 1 : 0 });
      setForm(null);
      await reload();
    } catch (e) { showError(e); }
  };

  const setRole = (w: Warehouse) => {
    Alert.alert(w.name, 'Bu depoyu hangi iş için kullanmak istiyorsunuz?', [
      ...ROLE_LABELS.map((r) => ({
        text: r.label,
        onPress: async () => {
          try { await saveSettings({ [r.key]: String(w.id) }); await reload(); } catch (e) { showError(e); }
        },
      })),
      { text: 'Vazgeç', style: 'cancel' as const },
    ]);
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerRight: () => <Btn title="+ Depo" small variant="secondary" onPress={() => setForm({ name: '', note: '', active: true })} /> }} />
      {form ? (
        <Card title={form.id ? 'Depoyu Düzenle' : 'Yeni Depo'}>
          <Field label="Depo adı *" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Merkez Depo, Araç 1, İade Deposu..." />
          <Field label="Açıklama" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} />
          {form.id ? (
            <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <Text style={s.text}>Depo aktif</Text>
              <Switch value={form.active} onValueChange={(v) => setForm({ ...form, active: v })} />
            </Row>
          ) : null}
          <Row>
            <Btn title="Vazgeç" variant="ghost" style={{ flex: 1 }} onPress={() => setForm(null)} />
            <Btn title="Kaydet" style={{ flex: 1 }} onPress={save} />
          </Row>
        </Card>
      ) : null}

      <Card title="Depo görevleri">
        {ROLE_LABELS.map((r) => {
          const id = r.key === 'sales_warehouse_id' ? roles?.sales : r.key === 'good_return_warehouse_id' ? roles?.goodReturn : roles?.damagedReturn;
          return <KV key={r.key} k={r.label} v={list.find((w) => w.id === id)?.name ?? '—'} />;
        })}
        <Text style={[s.sub, { fontSize: 12, marginTop: 6 }]}>Değiştirmek için aşağıdan depoya dokunup “Görev ata”yı seçin.</Text>
      </Card>

      {list.length === 0 ? <Empty text="Depo yok." /> : null}
      {list.map((w) => (
        <Card key={w.id} title={w.name} right={!w.active ? <Badge text="Pasif" tone="red" /> : undefined}>
          {w.note ? <Text style={[s.sub, { marginBottom: 6 }]}>{w.note}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
            {roleOf(w.id).map((r) => <Badge key={r.key} text={r.short} tone={r.key === 'sales_warehouse_id' ? 'blue' : r.key === 'good_return_warehouse_id' ? 'green' : 'amber'} />)}
          </View>
          <KV k="Ürün çeşidi" v={String(w.product_count)} />
          <KV k="Toplam miktar" v={qtyFmt(w.total_qty)} />
          <KV k="Stok değeri (maliyet)" v={money(w.cost_value)} />
          <KV k="Stok değeri (satış, KDV hariç)" v={money(w.sale_value)} />
          <Row style={{ marginTop: 8, flexWrap: 'wrap' }} gap={6}>
            <Btn title="Stoğu gör" small variant="secondary" onPress={() => router.push(`/warehouses/${w.id}`)} />
            {w.active ? <Btn title="Görev ata" small variant="ghost" onPress={() => setRole(w)} /> : null}
            <Btn title="Düzenle" small variant="ghost" onPress={() => setForm({ id: w.id, name: w.name, note: w.note ?? '', active: !!w.active })} />
          </Row>
        </Card>
      ))}
      <Text style={[s.sub, { fontSize: 12, color: C.sub }]}>Depolar arası transfer ve depo bazlı sayım ürün kartındaki Stok bölümünden yapılır.</Text>
    </Screen>
  );
}
