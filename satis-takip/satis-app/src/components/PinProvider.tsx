import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Modal, Text, TextInput, View } from 'react-native';
import { Btn, C, Field, Row, s } from './ui';
import { getSettings } from '../lib/repo';
import { verifyAdmin } from '../lib/auth';
import { useAuth } from './AuthProvider';

type Ask = (reason: string) => Promise<boolean>;
const PinContext = createContext<Ask>(async () => false);

/**
 * Yönetici onayı gerektiren işlemler: const requirePin = usePin(); if (!(await requirePin('...'))) return;
 * - Şirket yöneticisi / süper admin (veya geçici yetkili) için onay gerekmez.
 * - Satıcı için: cihazda yönetici PIN'i tanımlıysa PIN (internetsiz çalışır),
 *   ya da yöneticinin kullanıcı adı + şifresi (sunucudan doğrulanır).
 */
export const usePin = () => useContext(PinContext);

export function PinProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const [state, setState] = useState<{ reason: string; pin: string; mode: 'pin' | 'cred' } | null>(null);
  const [value, setValue] = useState('');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const isAdmin = auth.isAdmin;

  const ask = useCallback<Ask>(async (reason) => {
    if (isAdmin) return true;
    const st = await getSettings();
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setValue(''); setUser(''); setPass(''); setError('');
      setState({ reason, pin: st.admin_pin, mode: st.admin_pin ? 'pin' : 'cred' });
    });
  }, [isAdmin]);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setState(null);
  };

  const submit = async () => {
    if (!state) return;
    if (state.mode === 'pin') {
      if (value === state.pin) finish(true);
      else { setError('PIN hatalı.'); setValue(''); }
      return;
    }
    setBusy(true); setError('');
    try {
      await verifyAdmin(user, pass);
      finish(true);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <PinContext.Provider value={ask}>
      {children}
      <Modal visible={!!state} transparent animationType="fade" onRequestClose={() => finish(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 }}>
          <View style={[s.card, { padding: 20 }]}>
            <Text style={s.cardTitle}>Yönetici onayı</Text>
            <Text style={[s.sub, { marginTop: 6, marginBottom: 12 }]}>{state?.reason}</Text>
            {state?.mode === 'pin' ? (
              <TextInput
                value={value}
                onChangeText={(t) => { setValue(t.replace(/\D/g, '')); setError(''); }}
                keyboardType="number-pad" secureTextEntry autoFocus maxLength={8} onSubmitEditing={submit}
                placeholder="PIN" placeholderTextColor="#9AA3B2"
                style={[s.input, { textAlign: 'center', fontSize: 24, letterSpacing: 8 }]}
              />
            ) : (
              <>
                <Field label="Yönetici kullanıcı adı" value={user} onChangeText={setUser} autoCapitalize="none" autoCorrect={false} autoFocus />
                <Field label="Şifre" value={pass} onChangeText={setPass} secureTextEntry onSubmitEditing={submit} />
              </>
            )}
            {error ? <Text style={{ color: C.red, marginTop: 6 }}>{error}</Text> : null}
            <Row style={{ marginTop: 14 }}>
              <Btn title="Vazgeç" variant="ghost" style={{ flex: 1 }} onPress={() => finish(false)} />
              <Btn title="Onayla" style={{ flex: 1 }} onPress={submit} loading={busy} />
            </Row>
            {state?.mode === 'pin' ? (
              <Btn title="Yönetici şifresiyle onayla" variant="ghost" small style={{ marginTop: 8 }}
                onPress={() => { setError(''); setState({ ...state, mode: 'cred' }); }} />
            ) : null}
          </View>
        </View>
      </Modal>
    </PinContext.Provider>
  );
}
