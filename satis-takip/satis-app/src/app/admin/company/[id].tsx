import { useEffect, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Badge, Btn, C, Card, Empty, Field, KV, Row, Screen, Segmented, s } from '../../../components/ui';
import { useAuth } from '../../../components/AuthProvider';
import { confirm, showError } from '../../../lib/hooks';
import { adminApi, ApiCompany, ApiUser, Role, ROLE_LABEL } from '../../../lib/auth';
import { dateTimeTr, isValidDate, nowIso } from '../../../lib/format';

const PW_HINT = 'Şifre boş bırakılamaz.';

/** Süper admin: şirket düzenleme ve şirketin kullanıcılarını yönetme */
export default function AdminCompany() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { isSuperAdmin } = useAuth();
  const [company, setCompany] = useState<ApiCompany | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [active, setActive] = useState(true);
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [newUser, setNewUser] = useState<{ username: string; full_name: string; password: string; role: Role } | null>(null);
  const [resetFor, setResetFor] = useState<ApiUser | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const all = await adminApi.companies();
    const c = all.find((x) => x.id === Number(id)) ?? null;
    setCompany(c);
    if (c) {
      setForm({ name: c.name, tax_no: c.tax_no ?? '', phone: c.phone ?? '', contact_name: c.contact_name ?? '', license_until: c.license_until ?? '', max_users: String(c.max_users), note: c.note ?? '', login_code: c.login_code ?? '', new_password: '' });
      setActive(c.active);
    }
    setUsers(await adminApi.users(Number(id)));
  };
  useEffect(() => { if (isSuperAdmin) load().catch(showError); }, [id, isSuperAdmin]);

  if (!isSuperAdmin) return <Screen><Empty text="Bu ekran yalnızca süper admin içindir." /></Screen>;
  if (!company) return <Screen><Text style={s.sub}>Yükleniyor...</Text></Screen>;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e) { showError(e); } finally { setBusy(null); }
  };

  const saveCompany = () => run('company', async () => {
    if (form.license_until && !isValidDate(form.license_until)) throw new Error('Lisans bitişi YYYY-AA-GG olmalı.');
    if (!form.login_code.trim()) throw new Error('Şirket kodu boş olamaz.');
    if (!company.has_password && !form.new_password) throw new Error('Bu şirketin henüz şifresi yok; şirket şifresi girin.');
    if (form.new_password && company.has_password && !(await confirm('Şirket şifresini değiştir', 'Şirkete bağlı tüm telefonlar şirket girişini yeni şifreyle yeniden yapmak zorunda kalacak.', 'Değiştir'))) return;
    if (!active && company.active && !(await confirm('Şirketi pasifleştir', 'Şirketin tüm kullanıcılarının oturumu kapanacak ve uygulamayı kullanamayacaklar.', 'Pasifleştir'))) return;
    await adminApi.updateCompany(company.id, {
      name: form.name, tax_no: form.tax_no || null, phone: form.phone || null, contact_name: form.contact_name || null,
      license_until: form.license_until || null, max_users: Number(form.max_users), note: form.note || null, active,
      login_code: form.login_code.trim(), ...(form.new_password ? { password: form.new_password } : {}),
    } as never);
    await load();
    Alert.alert('Kaydedildi');
  });

  const extend = (months: number) => {
    const base = form.license_until && form.license_until > new Date().toISOString().slice(0, 10) ? form.license_until : new Date().toISOString().slice(0, 10);
    const d = new Date(`${base}T12:00:00`);
    d.setMonth(d.getMonth() + months);
    setForm({ ...form, license_until: d.toISOString().slice(0, 10) });
  };

  const createUser = () => run('user', async () => {
    if (!newUser) return;
    await adminApi.createUser({ company_id: company.id, ...newUser });
    setNewUser(null);
    await load();
    Alert.alert('Kullanıcı açıldı', `Kullanıcı adı: ${newUser.username}\nŞifreyi kullanıcıya güvenli bir yolla iletin.`);
  });

  const toggleUser = (u: ApiUser) => run(`t${u.id}`, async () => {
    if (u.active && !(await confirm('Kullanıcıyı pasifleştir', `${u.full_name} artık giriş yapamayacak ve açık oturumu kapanacak.`, 'Pasifleştir'))) return;
    await adminApi.updateUser(u.id, { active: !u.active });
    await load();
  });

  const changeRole = (u: ApiUser) => run(`r${u.id}`, async () => {
    const role: Role = u.role === 'COMPANY_ADMIN' ? 'SELLER' : 'COMPANY_ADMIN';
    if (!(await confirm('Rolü değiştir', `${u.full_name} → ${ROLE_LABEL[role]}`, 'Değiştir'))) return;
    await adminApi.updateUser(u.id, { role });
    await load();
  });

  const doReset = () => run('reset', async () => {
    if (!resetFor) return;
    await adminApi.updateUser(resetFor.id, { password: resetPw });
    Alert.alert('Şifre değiştirildi', `${resetFor.full_name} için yeni şifre kaydedildi. Kullanıcının açık oturumu kapatıldı.`);
    setResetFor(null); setResetPw('');
  });

  const logoutDevices = (u: ApiUser) => run(`l${u.id}`, async () => {
    if (!(await confirm('Oturumu kapat', `${u.full_name} tüm cihazlardan çıkış yapacak.`, 'Kapat'))) return;
    await adminApi.updateUser(u.id, { logout_devices: true });
    Alert.alert('Oturum kapatıldı');
  });

  const activeCount = users.filter((u) => u.active).length;

  return (
    <Screen>
      <Stack.Screen options={{ title: company.name }} />
      <Card title="Şirket" right={<Badge text={company.active ? 'Aktif' : 'Pasif'} tone={company.active ? 'green' : 'red'} />}>
        <Field label="Şirket adı" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} />
        <Row>
          <Field label="VKN" value={form.tax_no} onChangeText={(v) => setForm({ ...form, tax_no: v })} keyboardType="number-pad" style={{ flex: 1 }} />
          <Field label="Telefon" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" style={{ flex: 1 }} />
        </Row>
        <Field label="Yetkili kişi" value={form.contact_name} onChangeText={(v) => setForm({ ...form, contact_name: v })} />
        {!company.login_code || !company.has_password ? (
          <View style={{ backgroundColor: C.amberSoft, padding: 10, borderRadius: 10, marginBottom: 10 }}>
            <Text style={{ color: C.amber, fontWeight: '600' }}>Bu şirketin giriş kodu/şifresi yok. Çalışanlar giriş yapamaz; kod ve şifre belirleyip kaydedin.</Text>
          </View>
        ) : null}
        <Row>
          <Field label="Şirket kodu" value={form.login_code} onChangeText={(v) => setForm({ ...form, login_code: v.replace(/\s/g, '') })} autoCapitalize="none" autoCorrect={false} style={{ flex: 1 }} />
          <Field label={company.has_password ? 'Yeni şirket şifresi (boş = değişmez)' : 'Şirket şifresi'} value={form.new_password} onChangeText={(v) => setForm({ ...form, new_password: v })} autoCapitalize="none" autoCorrect={false} style={{ flex: 1 }} />
        </Row>
        <Row>
          <Field label="Lisans bitişi (YYYY-AA-GG, boş = süresiz)" value={form.license_until} onChangeText={(v) => setForm({ ...form, license_until: v })} style={{ flex: 1.5 }} />
          <Field label="Kullanıcı limiti" value={form.max_users} onChangeText={(v) => setForm({ ...form, max_users: v })} keyboardType="number-pad" style={{ flex: 1 }} />
        </Row>
        <Row style={{ marginBottom: 10 }} gap={6}>
          <Btn title="+1 ay" small variant="ghost" onPress={() => extend(1)} />
          <Btn title="+6 ay" small variant="ghost" onPress={() => extend(6)} />
          <Btn title="+1 yıl" small variant="ghost" onPress={() => extend(12)} />
        </Row>
        <Field label="Not" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} multiline />
        <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <Text style={s.text}>Şirket aktif</Text>
          <Switch value={active} onValueChange={setActive} />
        </Row>
        <Btn title="Şirketi Kaydet" onPress={saveCompany} loading={busy === 'company'} />
      </Card>

      <Card title={`Kullanıcılar (${activeCount}/${company.max_users})`}
        right={<Btn title="+ Kullanıcı" small variant="secondary" disabled={activeCount >= company.max_users}
          onPress={() => setNewUser({ username: '', full_name: '', password: '', role: users.some((u) => u.role === 'COMPANY_ADMIN' && u.active) ? 'SELLER' : 'COMPANY_ADMIN' })} />}>
        {newUser ? (
          <View style={{ padding: 10, backgroundColor: C.bg, borderRadius: 10, marginBottom: 10 }}>
            <Segmented value={newUser.role} onChange={(role) => setNewUser({ ...newUser, role })}
              options={[{ key: 'COMPANY_ADMIN', label: 'Şirket Yöneticisi' }, { key: 'SELLER', label: 'Satıcı' }]} />
            <Field label="Ad soyad" value={newUser.full_name} onChangeText={(v) => setNewUser({ ...newUser, full_name: v })} />
            <Field label="Kullanıcı adı" value={newUser.username} onChangeText={(v) => setNewUser({ ...newUser, username: v.replace(/\s/g, '') })} autoCapitalize="none" autoCorrect={false} />
            <Field label="Şifre" value={newUser.password} onChangeText={(v) => setNewUser({ ...newUser, password: v })} autoCapitalize="none" autoCorrect={false} />
            <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>{PW_HINT} Şirket başına yalnızca 1 aktif yönetici olabilir.</Text>
            <Row>
              <Btn title="Vazgeç" variant="ghost" style={{ flex: 1 }} onPress={() => setNewUser(null)} />
              <Btn title="Kullanıcıyı Aç" style={{ flex: 1 }} onPress={createUser} loading={busy === 'user'} />
            </Row>
          </View>
        ) : null}

        {users.length === 0 ? <Empty text="Bu şirkette kullanıcı yok." /> : null}
        {users.map((u) => (
          <View key={u.id} style={{ paddingVertical: 10, borderTopWidth: 1, borderColor: C.border }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={s.itemTitle}>{u.full_name}</Text>
                <Text style={[s.sub, { fontSize: 13 }]}>@{u.username} · {ROLE_LABEL[u.role]}</Text>
                <Text style={[s.sub, { fontSize: 12 }]}>Son giriş: {u.last_login_at ? dateTimeTr(nowIso(new Date(u.last_login_at))) : '—'}</Text>
              </View>
              <Badge text={u.active ? 'Aktif' : 'Pasif'} tone={u.active ? 'green' : 'red'} />
            </Row>
            <Row style={{ marginTop: 8, flexWrap: 'wrap' }} gap={6}>
              <Btn title={u.active ? 'Pasifleştir' : 'Aktifleştir'} small variant="ghost" onPress={() => toggleUser(u)} loading={busy === `t${u.id}`} />
              <Btn title="Şifre sıfırla" small variant="ghost" onPress={() => { setResetFor(u); setResetPw(''); }} />
              <Btn title={u.role === 'COMPANY_ADMIN' ? 'Satıcı yap' : 'Yönetici yap'} small variant="ghost" onPress={() => changeRole(u)} loading={busy === `r${u.id}`} />
              <Btn title="Oturumu kapat" small variant="ghost" onPress={() => logoutDevices(u)} loading={busy === `l${u.id}`} />
            </Row>
            {resetFor?.id === u.id ? (
              <View style={{ marginTop: 8 }}>
                <Field label={`Yeni şifre (${PW_HINT})`} value={resetPw} onChangeText={setResetPw} autoCapitalize="none" autoCorrect={false} />
                <Row>
                  <Btn title="Vazgeç" small variant="ghost" style={{ flex: 1 }} onPress={() => setResetFor(null)} />
                  <Btn title="Şifreyi Kaydet" small style={{ flex: 1 }} onPress={doReset} loading={busy === 'reset'} />
                </Row>
              </View>
            ) : null}
          </View>
        ))}
      </Card>
      <KV k="Şirket no" v={String(company.id)} />
    </Screen>
  );
}
