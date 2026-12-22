import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Btn, C, Card, Empty, Field, KV, PickerModal, Row, Screen, Segmented, s } from '../../components/ui';
import { showError } from '../../lib/hooks';
import { usePin } from '../../components/PinProvider';
import { pickBus } from '../../lib/pickBus';
import {
  createDocument, Customer, DocType, getCustomer, getSettings, listCustomers, listProducts, listSellers, Product, Seller,
} from '../../lib/repo';
import { calcDocument, LineInput } from '../../lib/calc';
import { money, nowIso, parseNum, qtyFmt } from '../../lib/format';

interface EditLine {
  key: string; product_id: number | null; name: string; unit: string; stock: number | null; listPrice: number;
  qty: string; price: string; d1: string; d2: string; vat: number;
}

let keySeq = 0;

export default function NewSale() {
  const requirePin = usePin();
  const params = useLocalSearchParams<{ type?: string; customerId?: string }>();
  const [type, setType] = useState<DocType>(params.type === 'ORDER' ? 'ORDER' : 'INVOICE');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [lines, setLines] = useState<EditLine[]>([]);
  const [genDisc, setGenDisc] = useState('');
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
      if (params.customerId) setCustomer(await getCustomer(Number(params.customerId)));
    })().catch(showError);
  }, []);

  // Yeni müşteri ekranından dönülünce eklenen müşteriyi otomatik seç
  useFocusEffect(useCallback(() => {
    const newId = pickBus.takeCustomer();
    if (newId) getCustomer(newId).then((c) => c && setCustomer(c)).catch(showError);
  }, []));

  // Seçicilerde arama doğrudan veritabanında yapılır (liste sınırına takılmaz)
  const searchCustomers = (q: string) => listCustomers(q).then(setCustomers).catch(showError);
  const searchProducts = (q: string) => listProducts(q).then(setProducts).catch(showError);
  const openPicker = (p: 'customer' | 'product' | 'seller') => {
    if (p === 'customer') searchCustomers('');
    if (p === 'product') searchProducts('');
    setPicker(p);
  };

  const inputs: LineInput[] = lines.map((l) => ({
    product_id: l.product_id, name: l.name, unit: l.unit, qty: parseNum(l.qty), unit_price: parseNum(l.price),
    discount1: parseNum(l.d1), discount2: parseNum(l.d2), vat_rate: l.vat,
  }));
  const calc = useMemo(() => calcDocument(inputs, parseNum(genDisc)), [lines, genDisc]);

  const addProduct = (p: Product) => {
    setPicker(null);
    setLines((ls) => {
      const existing = ls.find((l) => l.product_id === p.id);
      if (existing) return ls.map((l) => (l === existing ? { ...l, qty: qtyFmt(parseNum(l.qty) + 1) } : l));
      return [...ls, {
        key: String(++keySeq), product_id: p.id, name: p.name, unit: p.unit, stock: p.stock,
        qty: '1', price: String(p.price), listPrice: p.price, d1: '', d2: '', vat: p.vat_rate,
      }];
    });
  };

  const upd = (key: string, patch: Partial<EditLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));

  const save = async () => {
    if (!customer) return Alert.alert('Uyarı', 'Müşteri seçin.');
    if (!lines.length) return Alert.alert('Uyarı', 'En az bir ürün ekleyin.');
    // İskonto sınırı: liste fiyatına göre toplam indirim (fiyat düşürme + iskontolar + genel iskonto)
    const st = await getSettings();
    const maxPct = parseNum(st.max_discount_pct);
    if (maxPct > 0) {
      const over = calc.lines.map((lc, i) => {
        const listGross = lc.qty * lines[i].listPrice;
        return { name: lc.name, pct: listGross > 0 ? (1 - lc.net / listGross) * 100 : 0 };
      }).filter((x) => x.pct > maxPct + 0.001);
      if (over.length) {
        const msg = `İskonto sınırı %${qtyFmt(maxPct)}. Aşan: ${over.map((o) => `${o.name} (%${qtyFmt(Math.round(o.pct * 100) / 100)})`).join(', ')}`;
        if (!(await requirePin(msg))) return;
      }
    }
    setSaving(true);
    try {
      const id = await createDocument({
        type, customer_id: customer.id, seller_id: seller?.id ?? null, date: nowIso(),
        general_discount_rate: parseNum(genDisc), note: note.trim() || null, lines: inputs,
      });
      router.replace(`/sales/${id}?created=1`);
    } catch (e) { showError(e); } finally { setSaving(false); }
  };

  return (
    <Screen
      footer={
        <Row>
          <View style={{ flex: 1 }}>
            <Text style={s.sub}>Genel Toplam</Text>
            <Text style={{ fontSize: 22, fontWeight: '900', color: C.text }}>{money(calc.grand_total)}</Text>
          </View>
          <Btn title={type === 'INVOICE' ? 'Faturayı Kaydet' : 'Siparişi Kaydet'} onPress={save} loading={saving} style={{ flex: 1.3 }} />
        </Row>
      }
    >
      <Stack.Screen options={{ title: type === 'INVOICE' ? 'Yeni Fatura' : 'Yeni Sipariş' }} />
      <Segmented value={type} onChange={setType} options={[{ key: 'INVOICE', label: 'Fatura (stok düşer)' }, { key: 'ORDER', label: 'Sipariş' }]} />

      <Card>
        <Pressable onPress={() => openPicker('customer')}>
          <Text style={s.label}>Müşteri</Text>
          <View style={[s.input, { justifyContent: 'center' }]}>
            <Text style={{ fontSize: 16, color: customer ? C.text : '#9AA3B2', fontWeight: customer ? '700' : '400' }}>
              {customer ? customer.name : 'Müşteri seçin...'}
            </Text>
            {customer ? <Text style={[s.sub, { fontSize: 12 }]}>{customer.is_einvoice_user ? 'e-Fatura mükellefi' : 'e-Arşiv'}{customer.tax_no ? ` · ${customer.tax_no}` : ''}</Text> : null}
          </View>
        </Pressable>
        <Row style={{ marginTop: 8 }}>
          <Btn title="+ Yeni müşteri" small variant="ghost" onPress={() => router.push('/customers/new?pick=1')} style={{ flex: 1 }} />
          <Btn title={`Satıcı: ${seller?.name ?? '-'}`} small variant="ghost" onPress={() => setPicker('seller')} style={{ flex: 1 }} />
        </Row>
      </Card>

      <Card title={`Ürünler (${lines.length})`} right={<Btn title="+ Ürün Ekle" small onPress={() => openPicker('product')} />}>
        {lines.length === 0 ? <Empty text="Ürün eklemek için “+ Ürün Ekle”ye dokunun." /> : null}
        {lines.map((l, i) => {
          const lc = calc.lines[i];
          const q = parseNum(l.qty);
          const overStock = type === 'INVOICE' && l.stock !== null && q > l.stock;
          return (
            <View key={l.key} style={{ borderTopWidth: i ? 1 : 0, borderColor: C.border, paddingVertical: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={[s.itemTitle, { flex: 1 }]} numberOfLines={2}>{l.name}</Text>
                <Pressable onPress={() => remove(l.key)} hitSlop={10}><Text style={{ color: C.red, fontWeight: '700' }}>Sil</Text></Pressable>
              </Row>
              <Row style={{ marginTop: 8 }} gap={6}>
                <Pressable style={stepBtn} onPress={() => upd(l.key, { qty: qtyFmt(Math.max(0, q - 1)) })}><Text style={stepTxt}>−</Text></Pressable>
                <TextInput value={l.qty} onChangeText={(v) => upd(l.key, { qty: v })} keyboardType="decimal-pad" style={[s.input, { width: 70, textAlign: 'center', paddingVertical: 6 }]} />
                <Pressable style={stepBtn} onPress={() => upd(l.key, { qty: qtyFmt(q + 1) })}><Text style={stepTxt}>+</Text></Pressable>
                <Text style={s.sub}>{l.unit}</Text>
                <View style={{ flex: 1 }} />
                <Text style={{ fontWeight: '800', fontSize: 16, color: C.text }}>{money(lc?.total ?? 0)}</Text>
              </Row>
              {overStock ? <Text style={{ color: C.red, fontSize: 12, marginTop: 4 }}>Stok yetersiz (mevcut {qtyFmt(l.stock!)})</Text> : null}
              <Row style={{ marginTop: 8 }} gap={6}>
                <MiniField label="Birim fiyat ₺" value={l.price} onChange={(v) => upd(l.key, { price: v })} flex={1.4} />
                <MiniField label="İsk.1 %" value={l.d1} onChange={(v) => upd(l.key, { d1: v })} />
                <MiniField label="İsk.2 %" value={l.d2} onChange={(v) => upd(l.key, { d2: v })} />
                <View style={{ flex: 0.8, alignItems: 'center' }}>
                  <Text style={[s.label, { fontSize: 11 }]}>KDV</Text>
                  <Text style={[s.text, { paddingVertical: 8 }]}>%{l.vat}</Text>
                </View>
              </Row>
            </View>
          );
        })}
      </Card>

      <Card title="İskonto & Not">
        <Field label="Genel iskonto %" value={genDisc} onChangeText={setGenDisc} keyboardType="decimal-pad" placeholder="0" />
        <Field label="Not / açıklama" value={note} onChangeText={setNote} multiline />
      </Card>

      <Card title="Toplamlar">
        <KV k="Brüt toplam" v={money(calc.gross_total)} />
        {calc.line_discount_total > 0 ? <KV k="Satır iskontoları" v={'-' + money(calc.line_discount_total)} color={C.red} /> : null}
        {calc.general_discount_total > 0 ? <KV k={`Genel iskonto (%${qtyFmt(calc.general_discount_rate)})`} v={'-' + money(calc.general_discount_total)} color={C.red} /> : null}
        <KV k="Ara toplam (KDV hariç)" v={money(calc.net_total)} />
        {calc.vat_breakdown.map((v) => <KV key={v.rate} k={`KDV %${qtyFmt(v.rate)}`} v={money(v.vat)} />)}
        <KV k="GENEL TOPLAM" v={money(calc.grand_total)} bold />
      </Card>

      <PickerModal
        visible={picker === 'customer'} title="Müşteri Seç" items={customers} onClose={() => setPicker(null)}
        keyOf={(c) => c.id} labelOf={(c) => c.name} subOf={(c) => [c.tax_no, c.city].filter(Boolean).join(' · ')}
        onSelect={(c) => { setCustomer(c); setPicker(null); }} onSearch={searchCustomers}
      />
      <PickerModal
        visible={picker === 'product'} title="Ürün Ekle" items={products} onClose={() => setPicker(null)}
        keyOf={(p) => p.id} labelOf={(p) => p.name}
        subOf={(p) => `${money(p.price)} · Stok ${qtyFmt(p.stock)} ${p.unit}${p.barcode ? ' · ' + p.barcode : ''}${p.code ? ' · ' + p.code : ''}`}
        onSelect={addProduct} onSearch={searchProducts}
      />
      <PickerModal
        visible={picker === 'seller'} title="Satıcı Seç" items={sellers} onClose={() => setPicker(null)}
        keyOf={(x) => x.id} labelOf={(x) => x.name} subOf={(x) => x.code ?? ''}
        onSelect={(x) => { setSeller(x); setPicker(null); }}
      />
    </Screen>
  );
}

function MiniField({ label, value, onChange, flex = 1 }: { label: string; value: string; onChange: (v: string) => void; flex?: number }) {
  return (
    <View style={{ flex }}>
      <Text style={[s.label, { fontSize: 11 }]}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} keyboardType="decimal-pad" placeholder="0" placeholderTextColor="#9AA3B2"
        style={[s.input, { paddingVertical: 6, fontSize: 15 }]} />
    </View>
  );
}

const stepBtn = { width: 36, height: 36, borderRadius: 8, backgroundColor: C.primarySoft, alignItems: 'center' as const, justifyContent: 'center' as const };
const stepTxt = { fontSize: 20, fontWeight: '800' as const, color: C.primary };
