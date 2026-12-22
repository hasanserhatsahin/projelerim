import { Text, View } from 'react-native';
import { Badge, Card, Empty, KV, Screen, s, C } from '../components/ui';
import { useAuth } from '../components/AuthProvider';
import { useFocusData } from '../lib/hooks';
import { companyUsers, ROLE_LABEL } from '../lib/auth';
import { dateTimeTr, dateTr, nowIso } from '../lib/format';

/** Şirket yöneticisi: kendi şirketinin kullanıcılarını GÖRÜR (açma / düzenleme yetkisi yoktur) */
export default function Team() {
  const { role } = useAuth();
  const { data, loading } = useFocusData(() => (role === 'COMPANY_ADMIN' ? companyUsers() : Promise.resolve(null)), [role]);

  if (role !== 'COMPANY_ADMIN') return <Screen><Empty text="Bu ekran şirket yöneticisi içindir." /></Screen>;
  if (!data) return <Screen><Text style={s.sub}>{loading ? 'Yükleniyor...' : 'Sunucuya ulaşılamadı.'}</Text></Screen>;
  const { company, users } = data;

  return (
    <Screen>
      <Card title={company.name}>
        <KV k="Lisans bitişi" v={company.license_until ? dateTr(company.license_until) : 'Süresiz'} />
        <KV k="Kullanıcı" v={`${users.filter((u) => u.active).length} / ${company.max_users}`} />
        <Text style={[s.sub, { fontSize: 12, marginTop: 8 }]}>
          Yeni kullanıcı açma, şifre sıfırlama ve kullanıcı limitini artırma işlemleri için uygulama sağlayıcınızla iletişime geçin.
        </Text>
      </Card>
      <Card title="Kullanıcılar">
        {users.map((u) => (
          <View key={u.id} style={{ paddingVertical: 10, borderTopWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={s.itemTitle}>{u.full_name}</Text>
              <Text style={[s.sub, { fontSize: 13 }]}>@{u.username} · {ROLE_LABEL[u.role]}</Text>
              <Text style={[s.sub, { fontSize: 12 }]}>Son giriş: {u.last_login_at ? dateTimeTr(nowIso(new Date(u.last_login_at))) : '—'}</Text>
            </View>
            <Badge text={u.active ? 'Aktif' : 'Pasif'} tone={u.active ? 'green' : 'red'} />
          </View>
        ))}
      </Card>
    </Screen>
  );
}
