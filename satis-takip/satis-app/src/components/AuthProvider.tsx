import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Image, KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Btn, C, Card, Field, s } from './ui';
import {
  ApiError, checkCompanySession, clearCompanySession, CompanySession, companyLogin, getServerUrl, loadCompanySession, login,
  logout as apiLogout, Role, ROLE_LABEL, Session, setServerUrl, verifySession,
} from '../lib/auth';

interface AuthCtx {
  session: Session;
  role: Role;
  /** Şirket yöneticisi / süper admin ya da yönetici onayıyla geçici yetki almış satıcı */
  isAdmin: boolean;
  isSuperAdmin: boolean;
  elevated: boolean;
  elevate: (minutes?: number) => void;
  offlineDaysLeft: number | null;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

export function useAuth(): AuthCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth AuthProvider dışında kullanıldı');
  return c;
}

type State =
  | { kind: 'loading' }
  | { kind: 'logged_out'; message?: string }
  | { kind: 'locked'; message: string }
  | { kind: 'ready'; session: Session; offlineDaysLeft: number | null };

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [elevatedUntil, setElevatedUntil] = useState(0);
  const [, tick] = useState(0);

  const refresh = useCallback(async () => {
    const r = await verifySession();
    if (r.status === 'ok') setState({ kind: 'ready', session: r.session, offlineDaysLeft: null });
    else if (r.status === 'offline') setState({ kind: 'ready', session: r.session, offlineDaysLeft: r.daysLeft });
    else if (r.status === 'locked') setState({ kind: 'locked', message: r.message });
    else setState({ kind: 'logged_out', message: r.message });
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Uygulama ön plana geldiğinde lisans/hesap durumunu tekrar doğrula
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') refresh();
      else if (st === 'background') setElevatedUntil(0); // arka plana alınınca geçici yönetici yetkisi biter
    });
    return () => sub.remove();
  }, [refresh]);

  // Geçici yetkinin süresi dolunca ekranı güncelle
  useEffect(() => {
    if (!elevatedUntil) return;
    const t = setTimeout(() => { setElevatedUntil(0); tick((x) => x + 1); }, Math.max(0, elevatedUntil - Date.now()));
    return () => clearTimeout(t);
  }, [elevatedUntil]);

  const logout = useCallback(async () => {
    await apiLogout();
    setElevatedUntil(0);
    setState({ kind: 'logged_out' });
  }, []);

  if (state.kind === 'loading') {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}><ActivityIndicator size="large" /></View>;
  }
  if (state.kind === 'logged_out') {
    return <LoginScreen message={state.message} onDone={(session) => setState({ kind: 'ready', session, offlineDaysLeft: null })} />;
  }
  if (state.kind === 'locked') {
    return <LockedScreen message={state.message} onRetry={refresh} onLogout={logout} />;
  }

  const role = state.session.user.role;
  const elevated = elevatedUntil > Date.now();
  const value: AuthCtx = {
    session: state.session,
    role,
    isSuperAdmin: role === 'SUPER_ADMIN',
    isAdmin: role !== 'SELLER' || elevated,
    elevated,
    elevate: (minutes = 10) => setElevatedUntil(Date.now() + minutes * 60000),
    offlineDaysLeft: state.offlineDaysLeft,
    logout,
    refresh,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.primary }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', marginBottom: 24 }}>
            <Image source={require('../../assets/icon.png')} style={{ width: 72, height: 72, borderRadius: 16 }} />
            <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900', marginTop: 12 }}>Satış Takip</Text>
          </View>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type LoginMode = 'company' | 'employee';

/**
 * İki adımlı giriş:
 *  1) Şirket girişi (şirket kodu + şirket şifresi) — cihazda hatırlanır.
 *  2) Çalışan girişi — yalnızca o şirketin kullanıcıları.
 * Süper admin, şirket giriş ekranına kendi kullanıcı adı ve şifresini yazarak tek adımda girer.
 */
function LoginScreen({ message, onDone }: { message?: string; onDone: (s: Session) => void }) {
  const [mode, setMode] = useState<LoginMode | null>(null);
  const [company, setCompany] = useState<CompanySession | null>(null);
  const [code, setCode] = useState('');
  const [companyPw, setCompanyPw] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(message ?? '');
  const [busy, setBusy] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [server, setServer] = useState('');

  useEffect(() => {
    getServerUrl().then(setServer);
    loadCompanySession().then(async (cs) => {
      if (!cs) { setMode('company'); return; }
      setCompany(cs);
      setMode('employee');
      try {
        const fresh = await checkCompanySession(cs);
        if (fresh) setCompany(fresh);
      } catch (e) {
        // Şirket pasif / lisans bitti / şirket şifresi değişti: şirket girişine dön
        setCompany(null); setMode('company'); setError((e as ApiError).message);
      }
    });
  }, []);

  const go = (m: LoginMode) => { setMode(m); setError(''); setPassword(''); setUsername(''); };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try {
      if (showServer) await setServerUrl(server);
      await fn();
    } catch (e) {
      setError((e as ApiError).message);
    } finally { setBusy(false); }
  };

  const submitCompany = () => {
    if (!code.trim() || !companyPw) { setError('Şirket kodu ve şirket şifresi girin.'); return; }
    run(async () => {
      const r = await companyLogin(code, companyPw);
      if (r.kind === 'super') { onDone(r.session); return; }
      setCompany(r.company); setCompanyPw(''); go('employee');
    });
  };

  const submitEmployee = () => {
    if (!username.trim() || !password) { setError('Kullanıcı adı ve şifre girin.'); return; }
    run(async () => {
      try {
        onDone(await login(username, password, company?.token));
      } catch (e) {
        const err = e as ApiError;
        if (err.code === 'COMPANY_SESSION_INVALID' || err.code === 'COMPANY_INACTIVE' || err.code === 'LICENSE_EXPIRED') {
          await clearCompanySession(); setCompany(null); setMode('company');
        }
        throw err;
      }
    });
  };

  const changeCompany = async () => {
    await clearCompanySession();
    setCompany(null); setCode(''); go('company');
  };

  if (!mode) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primary }}><ActivityIndicator color="#fff" /></View>;

  return (
    <Shell>
      <Card>
        {mode === 'company' ? (
          <>
            <Text style={s.cardTitle}>Şirket Girişi</Text>
            <Text style={[s.sub, { fontSize: 13, marginTop: 4, marginBottom: 12 }]}>Adım 1/2 · Şirketinize verilen kod ve şifreyle giriş yapın.</Text>
            <Field label="Şirket kodu" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} />
            <Field label="Şirket şifresi" value={companyPw} onChangeText={setCompanyPw} secureTextEntry onSubmitEditing={submitCompany} />
            {error ? <Text style={{ color: C.red, marginBottom: 10 }}>{error}</Text> : null}
            <Btn title="Devam" onPress={submitCompany} loading={busy} />
          </>
        ) : mode === 'employee' ? (
          <>
            <Text style={s.cardTitle}>Çalışan Girişi</Text>
            <Text style={[s.sub, { fontSize: 13, marginTop: 4 }]}>Adım 2/2 · Şirket:</Text>
            <Text style={{ fontSize: 17, fontWeight: '800', color: C.primary, marginBottom: 12 }}>{company?.company.name}</Text>
            <Field label="Kullanıcı adı" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} textContentType="username" />
            <Field label="Şifre" value={password} onChangeText={setPassword} secureTextEntry textContentType="password" onSubmitEditing={submitEmployee} />
            {error ? <Text style={{ color: C.red, marginBottom: 10 }}>{error}</Text> : null}
            <Btn title="Giriş" onPress={submitEmployee} loading={busy} />
            <Btn title="Şirket değiştir" variant="ghost" small style={{ marginTop: 10 }} onPress={changeCompany} />
          </>
        ) : null}
        <Text style={[s.sub, { fontSize: 12, marginTop: 12, textAlign: 'center' }]}>
          Hesaplar yalnızca uygulama sağlayıcısı tarafından açılır. Hesabınız yoksa satıcınızla iletişime geçin.
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Btn title={showServer ? 'Sunucuyu gizle' : 'Sunucu ayarı'} variant="ghost" small style={{ flex: 1 }} onPress={() => setShowServer(!showServer)} />
        </View>
        {showServer ? <Field label="Sunucu adresi" value={server} onChangeText={setServer} autoCapitalize="none" keyboardType="url" /> : null}
      </Card>
    </Shell>
  );
}

function LockedScreen({ message, onRetry, onLogout }: { message: string; onRetry: () => Promise<void>; onLogout: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Shell>
      <Card>
        <Text style={[s.cardTitle, { color: C.red }]}>Erişim durduruldu</Text>
        <Text style={[s.text, { marginVertical: 12 }]}>{message}</Text>
        <Text style={[s.sub, { fontSize: 13, marginBottom: 12 }]}>Cihazdaki verileriniz silinmedi; hesap yeniden etkinleştirildiğinde kaldığınız yerden devam edebilirsiniz.</Text>
        <Btn title="Tekrar Dene" loading={busy} onPress={async () => { setBusy(true); await onRetry(); setBusy(false); }} />
        <Btn title="Farklı hesapla giriş" variant="ghost" style={{ marginTop: 10 }} onPress={onLogout} />
      </Card>
    </Shell>
  );
}

export { ROLE_LABEL };
