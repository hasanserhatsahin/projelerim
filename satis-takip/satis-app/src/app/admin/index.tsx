import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { Badge, Btn, Card, Empty, Field, ListItem, Row, Screen, SearchBox, s } from '../../components/ui';
import { useAuth } from '../../components/AuthProvider';
import { showError, useFocusData } from '../../lib/hooks';
import { adminApi, ApiCompany } from '../../lib/auth';
import { dateTr, isValidDate, todayStr } from '../../lib/format';

/** Süper admin: şirket listesi ve yeni şirket açma */
export default function AdminCompanies() {
  const { isSuperAdmin } = useAuth();
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  const { data, reload } = useFocusData(() => (isSuperAdmin ? adminApi.companies() : Promise.resolve([] as ApiCompany[])), [isSuperAdmin]);

  if (!isSuperAdmin) return <Screen><Empty text="Bu ekran yalnızca süper admin içindir." /></Screen>;

  const t = q.trim().toLocaleLowerCase('tr');
  const items = (data ?? []).filter((c) => !t || c.name.toLocaleLowerCase('tr').includes(t) || (c.tax_no ?? '').includes(t));
  const today = todayStr();

  const create = async () => {
    if (!form) return;
    if (form.license_until && !isValidDate(form.license_until)) return showError(new Error('Lisans bitişi YYYY-AA-GG olmalı.'));
    if (!form.login_code.trim() || !form.password) return showError(new Error('Şirket kodu ve şirket şifresi zorunlu (şirket girişi için).'));
    setSaving(true);
    try {
      const c = await adminApi.createCompany({
        name: form.name, tax_no: form.tax_no || null, phone: form.phone || null, contact_name: form.contact_name || null,
        license_until: form.license_until || null, max_users: Number(form.max_users) || 5,
        login_code: form.login_code.trim(), password: form.password,
      } as never);
      setForm(null);
      await reload();
      router.push(`/admin/company/${c.id}`);
    } catch (e) { showError(e); } finally { setSaving(false); }
  };

  const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;

  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ headerRight: () => <Btn title="+ Şirket" small variant="secondary" onPress={() => setForm({ name: '', tax_no: '', phone: '', contact_name: '', license_until: nextYear, max_users: '5', login_code: '', password: '' })} /> }} />
      <FlatList
        data={items}
        keyExtractor={(c) => String(c.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 14, paddingBottom: 40 }}
        ListHeaderComponent={
          <View>
            {form ? (
              <Card title="Yeni Şirket">
                <Field label="Şirket adı *" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} />
                <Row>
                  <Field label="VKN" value={form.tax_no} onChangeText={(v) => setForm({ ...form, tax_no: v })} keyboardType="number-pad" style={{ flex: 1 }} />
                  <Field label="Telefon" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" style={{ flex: 1 }} />
                </Row>
                <Field label="Yetkili kişi" value={form.contact_name} onChangeText={(v) => setForm({ ...form, contact_name: v })} />
                <Row>
                  <Field label="Şirket kodu *" value={form.login_code} onChangeText={(v) => setForm({ ...form, login_code: v.replace(/\s/g, '') })} autoCapitalize="none" autoCorrect={false} style={{ flex: 1 }} />
                  <Field label="Şirket şifresi *" value={form.password} onChangeText={(v) => setForm({ ...form, password: v })} autoCapitalize="none" autoCorrect={false} style={{ flex: 1 }} />
                </Row>
                <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>Şirket, uygulamaya önce bu kod ve şifreyle, sonra çalışan hesabıyla girer.</Text>
                <Row>
                  <Field label="Lisans bitişi (YYYY-AA-GG)" value={form.license_until} onChangeText={(v) => setForm({ ...form, license_until: v })} style={{ flex: 1.4 }} />
                  <Field label="Kullanıcı limiti" value={form.max_users} onChangeText={(v) => setForm({ ...form, max_users: v })} keyboardType="number-pad" style={{ flex: 1 }} />
                </Row>
                <Row>
                  <Btn title="Vazgeç" variant="ghost" style={{ flex: 1 }} onPress={() => setForm(null)} />
                  <Btn title="Şirketi Aç" style={{ flex: 1 }} onPress={create} loading={saving} />
                </Row>
              </Card>
            ) : null}
            <SearchBox value={q} onChangeText={setQ} placeholder="Şirket adı veya VKN" />
            <Text style={[s.sub, { marginBottom: 8 }]}>{items.length} şirket</Text>
          </View>
        }
        ListEmptyComponent={<Empty text="Henüz şirket yok. Sağ üstten “+ Şirket” ile açın." />}
        renderItem={({ item: c }) => {
          const expired = !!c.license_until && c.license_until < today;
          return (
            <ListItem
              title={c.name}
              subtitle={`Kod: ${c.login_code || '—'} · Lisans: ${c.license_until ? dateTr(c.license_until) : 'süresiz'} · ${c.active_users ?? 0}/${c.max_users} kullanıcı`}
              badge={!c.active ? <Badge text="Pasif" tone="red" /> : expired ? <Badge text="Lisans bitti" tone="amber" /> : !c.login_code || !c.has_password ? <Badge text="Giriş kodu yok" tone="amber" /> : <Badge text="Aktif" tone="green" />}
              onPress={() => router.push(`/admin/company/${c.id}`)}
            />
          );
        }}
      />
    </Screen>
  );
}
