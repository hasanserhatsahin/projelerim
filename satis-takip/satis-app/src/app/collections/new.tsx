import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Btn, C, Card, Field, KV, PickerModal, Row, Screen, s } from '../../components/ui';
import { showError } from '../../lib/hooks';
import {
  createCollection, Customer, customerBalance, getCustomer, getSettings, listCustomers, listSellers, PAY_METHODS, PayMethod, Seller,
} from '../../lib/repo';
import { money, nowIso, parseNum, round2 } from '../../lib/format';

export default function NewCollection() {
  const params = useLocalSearchParams<{ customerId?: string; documentId?: string; amount?: string }>();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [balance, setBalance] = useState(0);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [amount, setAmount] = useState(params.amount ? String(round2(Number(params.amount))) : '');
  const [method, setMethod] = useState<PayMethod>('NAKIT');
  const [note, setNote] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [picker, setPicker] = useState<'customer' | 'seller' | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const st = await getSettings();
      const sl = await listSellers(true);
      setSellers(sl);
      setSeller(sl.find((x) => x.id === Number(st.active_seller_id)) ?? sl[0] ?? null);
      if (params.customerId) setCustomer(await getCustomer(Number(params.customerId)));
    })().catch(showError);
  }, []);

  const searchCustomers = (q: string) => listCustomers(q).then(setCustomers).catch(showError);
  useFocusEffect(useCallback(() => { searchCustomers(''); }, []));
  useEffect(() => { if (customer) customerBalance(customer.id).then(setBalance); }, [customer]);

  const save = async () => {
    if (!customer) return Alert.alert('Uyarı', 'Müşteri seçin.');
    const a = parseNum(amount);
    if (!(a > 0)) return Alert.alert('Uyarı', 'Tutar girin.');
    setSaving(true);
    try {
      const id = await createCollection({
        customer_id: customer.id, seller_id: seller?.id ?? null, document_id: params.documentId ? Number(params.documentId) : null,
        date: nowIso(), amount: a, method, note: note.trim() || null,
      });
      router.replace(`/collections/${id}?created=1`);
    } catch (e) { showError(e); } finally { setSaving(false); }
  };

  return (
    <Screen footer={<Btn title="Tahsilatı Kaydet" variant="success" onPress={save} loading={saving} />}>
      <Card>
        <Pressable onPress={() => setPicker('customer')}>
          <Text style={s.label}>Müşteri</Text>
          <View style={[s.input, { justifyContent: 'center' }]}>
            <Text style={{ fontSize: 16, color: customer ? C.text : '#9AA3B2', fontWeight: customer ? '700' : '400' }}>{customer?.name ?? 'Müşteri seçin...'}</Text>
          </View>
        </Pressable>
        {customer ? <KV k="Güncel bakiye" v={money(balance)} color={balance > 0 ? C.red : C.green} bold /> : null}
        <Btn title={`Tahsil eden: ${seller?.name ?? '-'}`} small variant="ghost" onPress={() => setPicker('seller')} style={{ marginTop: 8 }} />
      </Card>

      <Card title="Ödeme">
        <Field label="Tutar ₺" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" style={{ fontSize: 22 }} />
        {customer && balance > 0 ? <Btn title={`Bakiyenin tamamı (${money(balance)})`} small variant="ghost" onPress={() => setAmount(String(balance))} /> : null}
        <Text style={[s.label, { marginTop: 12 }]}>Ödeme şekli</Text>
        <Row style={{ flexWrap: 'wrap' }} gap={6}>
          {PAY_METHODS.map((m) => <Btn key={m.key} title={m.label} small variant={method === m.key ? 'primary' : 'ghost'} onPress={() => setMethod(m.key)} />)}
        </Row>
        <View style={{ height: 10 }} />
        <Field label={method === 'CEK' || method === 'SENET' ? 'Açıklama (vade, seri no, banka)' : 'Açıklama'} value={note} onChangeText={setNote} multiline />
        {customer ? <KV k="Tahsilat sonrası bakiye" v={money(round2(balance - parseNum(amount)))} /> : null}
      </Card>

      <PickerModal visible={picker === 'customer'} title="Müşteri Seç" items={customers} onClose={() => setPicker(null)}
        keyOf={(c) => c.id} labelOf={(c) => c.name} subOf={(c) => [c.tax_no, c.city].filter(Boolean).join(' · ')}
        onSelect={(c) => { setCustomer(c); setPicker(null); }} onSearch={searchCustomers} />
      <PickerModal visible={picker === 'seller'} title="Satıcı Seç" items={sellers} onClose={() => setPicker(null)}
        keyOf={(x) => x.id} labelOf={(x) => x.name} onSelect={(x) => { setSeller(x); setPicker(null); }} />
    </Screen>
  );
}
