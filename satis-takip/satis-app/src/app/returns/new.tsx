import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Btn, C, Card, Empty, Field, KV, PickerModal, Row, Screen, Segmented, s } from '../../components/ui';
import { showError } from '../../lib/hooks';
import { pickBus } from '../../lib/pickBus';
import {
  createReturn, Customer, damagedReturnPct, effectiveDamagedPct, getCustomer, getSettings, listCustomers, listProducts, listSellers, Product,
  ReturnCondition, Seller,
} from '../../lib/repo';
import { calcDocument } from '../../lib/calc';
import { money, nowIso, parseNum, qtyFmt, round2 } from '../../lib/format';

interface RLine { key: string; product: Product; qty: string }
let seq = 0;

/**
 * İade alma: "Sağlam" ve "Bozuk" iki sekme.
 * Sağlam iade ürünün kendi fiyatından (farksız), bozuk iade ürün kartında (yoksa ayarlarda) şirket
 * yöneticisinin belirlediği % farkla alınır. Satıcı iade sırasında oranı göremez/değiştiremez.
 * Toplam tutar müşterinin bakiyesinden düşer.
 */
export default function NewReturn() {
  const params = useLocalSearchParams<{ customerId?: string }>();
  const [tab, setTab] = useState<ReturnCondition>('GOOD');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [good, setGood] = useState<RLine[]>([]);
  const [damaged, setDamaged] = useState<RLine[]>([]);
  const [pct, setPct] = useState(0); // genel oran (ürüne özel oran yoksa)
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [picker, setPicker] = useState<'customer' | 'product' | 'seller' | null>(null);

  useEffect(() => {
    (async () => {
      const st = await getSettings();
      const sl = await listSellers(true);
      setSellers(sl);
      setSeller(sl.find((x) => x.id === Number(st.active_seller_id)) ?? sl[0] ?? null);
      setPct(await damagedReturnPct());
      if (params.customerId) setCustomer(await getCustomer(Number(params.customerId)));
    })().catch(showError);
  }, []);

  useFocusEffect(useCallback(() => {
    const id = pickBus.takeCustomer();
    if (id) getCustomer(id).then((c) => c && setCustomer(c)).catch(showError);
  }, []));

  const searchCustomers = (q: string) => listCustomers(q).then(setCustomers).catch(showError);
  const searchProducts = (q: string) => listProducts(q).then(setProducts).catch(showError);
  const openPicker = (p: 'customer' | 'product' | 'seller') => {
    if (p === 'customer') searchCustomers('');
    if (p === 'product') searchProducts('');
    setPicker(p);
  };

  const lines = tab === 'GOOD' ? good : damaged;
  const setLines = tab === 'GOOD' ? setGood : setDamaged;
  const pctOf = (p: Product) => effectiveDamagedPct(p, pct);

  const addProduct = (p: Product) => {
    setPicker(null);
    setLines((ls) => {
      const ex = ls.find((l) => l.product.id === p.id);
      if (ex) return ls.map((l) => (l === ex ? { ...l, qty: qtyFmt(parseNum(l.qty) + 1) } : l));
      return [...ls, { key: String(++seq), product: p, qty: '1' }];
    });
  };
  const upd = (key: string, qty: string) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, qty } : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));

  const toInputs = (ls: RLine[], damagedTab: boolean) => ls.map((l) => ({
    product_id: l.product.id, name: l.product.name, unit: l.product.unit, qty: parseNum(l.qty),
    unit_price: l.product.price, discount1: damagedTab ? pctOf(l.product) : 0, discount2: 0, vat_rate: l.product.vat_rate,
  }));
  const goodCalc = useMemo(() => calcDocument(toInputs(good, false), 0), [good]);
  const damagedCalc = useMemo(() => calcDocument(toInputs(damaged, true), 0), [damaged, pct]);
  const total = round2(goodCalc.grand_total + damagedCalc.grand_total);

  const save = async () => {
    if (!customer) return Alert.alert('Uyarı', 'Müşteri seçin.');
    if (!good.length && !damaged.length) return Alert.alert('Uyarı', 'En az bir ürün ekleyin.');
    setSaving(true);
    try {
      const mk = (ls: RLine[], condition: ReturnCondition) => ls.map((l) => ({
        product_id: l.product.id, name: l.product.name, unit: l.product.unit, qty: parseNum(l.qty),
        unit_price: l.product.price, vat_rate: l.product.vat_rate, condition,
      }));
      const id = await createReturn({
        customer_id: customer.id, seller_id: seller?.id ?? null, date: nowIso(), note: note.trim() || null,
        lines: [...mk(good, 'GOOD'), ...mk(damaged, 'DAMAGED')],
      });
      router.replace(`/sales/${id}?created=1`);
    } catch (e) { showError(e); } finally { setSaving(false); }
  };

  return (
    <Screen
      footer={
        <Row>
          <View style={{ flex: 1 }}>
            <Text style={s.sub}>Bakiyeden düşecek</Text>
            <Text style={{ fontSize: 22, fontWeight: '900', color: C.green }}>{money(total)}</Text>
          </View>
          <Btn title="İadeyi Kaydet" variant="success" onPress={save} loading={saving} style={{ flex: 1.2 }} />
        </Row>
      }
    >
      <Card>
        <Pressable onPress={() => openPicker('customer')}>
          <Text style={s.label}>Müşteri</Text>
          <View style={[s.input, { justifyContent: 'center' }]}>
            <Text style={{ fontSize: 16, color: customer ? C.text : '#9AA3B2', fontWeight: customer ? '700' : '400' }}>{customer?.name ?? 'Müşteri seçin...'}</Text>
          </View>
        </Pressable>
        <Row style={{ marginTop: 8 }}>
          <Btn title="+ Yeni müşteri" small variant="ghost" style={{ flex: 1 }} onPress={() => router.push('/customers/new?pick=1')} />
          <Btn title={`Satıcı: ${seller?.name ?? '-'}`} small variant="ghost" style={{ flex: 1 }} onPress={() => setPicker('seller')} />
        </Row>
      </Card>

      <Segmented value={tab} onChange={setTab} options={[
        { key: 'GOOD', label: `Sağlam (${good.length})` },
        { key: 'DAMAGED', label: `Bozuk (${damaged.length})` },
      ]} />

      {tab === 'DAMAGED' ? (
        <Text style={[s.sub, { fontSize: 13, marginBottom: 10 }]}>Bozuk iadeler, şirket yöneticisinin ürün için belirlediği fiyat farkıyla alınır.</Text>
      ) : (
        <Text style={[s.sub, { fontSize: 13, marginBottom: 10 }]}>Sağlam iadeler ürünün kendi fiyatından, farksız alınır.</Text>
      )}

      <Card title={tab === 'GOOD' ? 'Sağlam ürünler' : 'Bozuk ürünler'} right={<Btn title="+ Ürün" small onPress={() => openPicker('product')} />}>
        {lines.length === 0 ? <Empty text="Ürün eklemek için “+ Ürün”e dokunun." /> : null}
        {lines.map((l, i) => {
          const c = (tab === 'GOOD' ? goodCalc : damagedCalc).lines[i];
          const q = parseNum(l.qty);
          return (
            <View key={l.key} style={{ borderTopWidth: i ? 1 : 0, borderColor: C.border, paddingVertical: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={[s.itemTitle, { flex: 1 }]} numberOfLines={2}>{l.product.name}</Text>
                <Pressable onPress={() => remove(l.key)} hitSlop={10}><Text style={{ color: C.red, fontWeight: '700' }}>Sil</Text></Pressable>
              </Row>
              <Row style={{ marginTop: 8 }} gap={6}>
                <Pressable style={stepBtn} onPress={() => upd(l.key, qtyFmt(Math.max(0, q - 1)))}><Text style={stepTxt}>−</Text></Pressable>
                <TextInput value={l.qty} onChangeText={(v) => upd(l.key, v)} keyboardType="decimal-pad" style={[s.input, { width: 70, textAlign: 'center', paddingVertical: 6 }]} />
                <Pressable style={stepBtn} onPress={() => upd(l.key, qtyFmt(q + 1))}><Text style={stepTxt}>+</Text></Pressable>
                <Text style={s.sub}>{l.product.unit}</Text>
                <View style={{ flex: 1 }} />
                <Text style={{ fontWeight: '800', fontSize: 16, color: C.text }}>{money(c?.total ?? 0)}</Text>
              </Row>
              <Text style={[s.sub, { fontSize: 12, marginTop: 4 }]}>
                Birim {money(l.product.price)} + KDV %{qtyFmt(l.product.vat_rate)}{tab === 'DAMAGED' && pctOf(l.product) > 0 ? ` · Bozuk farkı -%${qtyFmt(pctOf(l.product))}` : ''}
              </Text>
            </View>
          );
        })}
      </Card>

      <Card title="Özet">
        <KV k={`Sağlam (${good.length} kalem)`} v={money(goodCalc.grand_total)} />
        <KV k={`Bozuk (${damaged.length} kalem)`} v={money(damagedCalc.grand_total)} />
        {damagedCalc.line_discount_total > 0 ? <KV k="Bozuk fiyat farkı" v={'-' + money(round2(damagedCalc.line_discount_total * 1))} color={C.amber} /> : null}
        <KV k="Bakiyeden düşecek" v={money(total)} bold color={C.green} />
        <Field label="Açıklama" value={note} onChangeText={setNote} multiline />
      </Card>

      <PickerModal visible={picker === 'customer'} title="Müşteri Seç" items={customers} onClose={() => setPicker(null)}
        keyOf={(c) => c.id} labelOf={(c) => c.name} subOf={(c) => [c.tax_no, c.city].filter(Boolean).join(' · ')}
        onSelect={(c) => { setCustomer(c); setPicker(null); }} onSearch={searchCustomers} />
      <PickerModal visible={picker === 'product'} title={tab === 'GOOD' ? 'Sağlam iade ürünü' : 'Bozuk iade ürünü'} items={products} onClose={() => setPicker(null)}
        keyOf={(p) => p.id} labelOf={(p) => p.name} subOf={(p) => `${money(p.price)}${p.barcode ? ' · ' + p.barcode : ''}${p.code ? ' · ' + p.code : ''}`}
        onSelect={addProduct} onSearch={searchProducts} />
      <PickerModal visible={picker === 'seller'} title="Satıcı Seç" items={sellers} onClose={() => setPicker(null)}
        keyOf={(x) => x.id} labelOf={(x) => x.name} onSelect={(x) => { setSeller(x); setPicker(null); }} />
    </Screen>
  );
}

const stepBtn = { width: 36, height: 36, borderRadius: 8, backgroundColor: C.primarySoft, alignItems: 'center' as const, justifyContent: 'center' as const };
const stepTxt = { fontSize: 20, fontWeight: '800' as const, color: C.primary };
