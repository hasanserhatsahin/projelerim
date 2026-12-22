import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Btn, C, Card, Field, KV, Row, Screen, Segmented, s } from '../../components/ui';
import { confirm, showError } from '../../lib/hooks';
import { useAuth } from '../../components/AuthProvider';
import {
  deactivateProduct, getProduct, listStockMoves, listWarehouses, moveStock, Product, productStockByWarehouse, saveProduct,
  setStockCount, STOCK_TYPES, StockMove, transferStock, Warehouse, warehouseRoles,
} from '../../lib/repo';
import { dateTimeTr, money, parseNum, qtyFmt, round2 } from '../../lib/format';

const VAT_RATES = ['0', '1', '10', '20'];
const UNITS = ['ADET', 'KG', 'LT', 'KOLİ', 'PAKET', 'KUTU', 'METRE'];

export default function ProductEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { isAdmin } = useAuth();
  const readOnly = !isAdmin; // ürün, fiyat ve stok yalnızca yönetici tarafından değiştirilir
  const [p, setP] = useState<Record<string, string>>({
    name: '', code: '', barcode: '', unit: 'ADET', price: '', cost: '', vat_rate: '20', critical_stock: '0', initial: '', damaged_pct: '',
  });
  const [product, setProduct] = useState<Product | null>(null);
  const [moves, setMoves] = useState<StockMove[]>([]);
  const [moveType, setMoveType] = useState<'GIRIS' | 'CIKIS' | 'SAYIM' | 'TRANSFER'>('GIRIS');
  const [byWh, setByWh] = useState<{ warehouse_id: number; name: string; active: number; qty: number }[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [whId, setWhId] = useState<number | null>(null);
  const [toWhId, setToWhId] = useState<number | null>(null);
  const [moveQty, setMoveQty] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    if (isNew) return;
    const prod = await getProduct(Number(id));
    if (!prod) return;
    setProduct(prod);
    setP({
      name: prod.name, code: prod.code ?? '', barcode: prod.barcode ?? '', unit: prod.unit, price: String(prod.price),
      cost: String(prod.cost), vat_rate: String(prod.vat_rate), critical_stock: String(prod.critical_stock), initial: '',
      damaged_pct: prod.damaged_return_pct == null ? '' : String(prod.damaged_return_pct),
    });
    setMoves(await listStockMoves(prod.id));
    setByWh(await productStockByWarehouse(prod.id));
    const whs = await listWarehouses(true);
    setWarehouses(whs);
    const roles = await warehouseRoles();
    setWhId((cur) => cur ?? roles.sales);
    setToWhId((cur) => cur ?? whs.find((w) => w.id !== roles.sales)?.id ?? null);
  };
  useEffect(() => { load().catch(showError); }, [id]);

  const set = (k: string) => (v: string) => setP((o) => ({ ...o, [k]: v }));
  const priceWithVat = round2(parseNum(p.price) * (1 + parseNum(p.vat_rate) / 100));

  const save = async () => {
    if (!p.name.trim()) return Alert.alert('Uyarı', 'Ürün adı zorunlu.');
    const dp = p.damaged_pct.trim() === '' ? null : parseNum(p.damaged_pct);
    if (dp != null && (dp < 0 || dp > 100)) return Alert.alert('Uyarı', 'Bozuk iade farkı 0 ile 100 arasında olmalı.');
    setSaving(true);
    try {
      const newId = await saveProduct({
        id: isNew ? undefined : Number(id), name: p.name.trim(), code: p.code.trim() || null, barcode: p.barcode.trim() || null,
        unit: p.unit.trim().toUpperCase() || 'ADET', price: parseNum(p.price), cost: parseNum(p.cost),
        vat_rate: parseNum(p.vat_rate), critical_stock: parseNum(p.critical_stock), damaged_return_pct: dp,
      }, isNew ? parseNum(p.initial) : 0);
      if (isNew) router.replace(`/products/${newId}`);
      else { await load(); Alert.alert('Kaydedildi'); }
    } catch (e) { showError(e); } finally { setSaving(false); }
  };

  const doMove = async () => {
    if (!product) return;
    const q = parseNum(moveQty);
    if (moveType !== 'SAYIM' && !(q > 0)) return Alert.alert('Uyarı', 'Miktar girin.');
    if (!whId) return Alert.alert('Uyarı', 'Depo seçin.');
    try {
      if (moveType === 'SAYIM') await setStockCount(product.id, q, moveNote || 'Sayım', whId);
      else if (moveType === 'TRANSFER') {
        if (!toWhId) return Alert.alert('Uyarı', 'Hedef depoyu seçin.');
        await transferStock(product.id, whId, toWhId, q, moveNote || null);
      } else await moveStock(product.id, moveType === 'GIRIS' ? q : -q, moveType, null, moveNote || null, whId);
      setMoveQty(''); setMoveNote('');
      await load();
    } catch (e) { showError(e); }
  };

  const remove = async () => {
    if (!product) return;
    if (await confirm('Ürünü kaldır', 'Ürün listeden kaldırılacak (geçmiş belgeler etkilenmez).', 'Kaldır')) {
      await deactivateProduct(product.id);
      router.back();
    }
  };

  return (
    <Screen footer={readOnly ? undefined : <Btn title={isNew ? 'Ürünü Kaydet' : 'Değişiklikleri Kaydet'} onPress={save} loading={saving} />}>
      <Stack.Screen options={{ title: isNew ? 'Yeni Ürün' : p.name || 'Ürün' }} />
      {readOnly ? (
        <View style={{ backgroundColor: C.amberSoft, padding: 10, borderRadius: 10, marginBottom: 12 }}>
          <Text style={{ color: C.amber, fontWeight: '600' }}>Ürün bilgilerini, fiyatları ve stoğu yalnızca şirket yöneticisi değiştirebilir.</Text>
        </View>
      ) : null}
      <View pointerEvents={readOnly ? 'none' : 'auto'}>
      <Card title="Ürün Bilgileri">
        <Field label="Ürün adı *" value={p.name} onChangeText={set('name')} />
        <Row>
          <Field label="Stok kodu" value={p.code} onChangeText={set('code')} style={{ flex: 1 }} />
          <Field label="Barkod" value={p.barcode} onChangeText={set('barcode')} keyboardType="number-pad" style={{ flex: 1 }} />
        </Row>
        <Text style={s.label}>Birim</Text>
        <Row style={{ flexWrap: 'wrap', marginBottom: 10 }} gap={6}>
          {UNITS.map((u) => <Btn key={u} title={u} small variant={p.unit === u ? 'primary' : 'ghost'} onPress={() => set('unit')(u)} />)}
        </Row>
      </Card>

      <Card title="Fiyat">
        <Row>
          <Field label="Satış fiyatı (KDV hariç) ₺" value={p.price} onChangeText={set('price')} keyboardType="decimal-pad" style={{ flex: 1 }} />
          <Field label="Maliyet ₺" value={p.cost} onChangeText={set('cost')} keyboardType="decimal-pad" style={{ flex: 1 }} />
        </Row>
        <Text style={s.label}>KDV oranı</Text>
        <Segmented value={p.vat_rate} onChange={set('vat_rate')} options={VAT_RATES.map((v) => ({ key: v, label: `%${v}` }))} />
        <KV k="KDV dahil satış fiyatı" v={money(priceWithVat)} bold />
        {!readOnly ? (
          <View style={{ marginTop: 10 }}>
            <Field label="Bozuk iade fiyat farkı % (boş = genel ayar, 0 = farksız)" value={p.damaged_pct} onChangeText={set('damaged_pct')} keyboardType="decimal-pad" placeholder="Genel ayar" />
            {p.damaged_pct.trim() !== '' && parseNum(p.price) > 0 ? (
              <KV k="Bozuk iadede alınacak fiyat (KDV dahil)" v={money(round2(priceWithVat * (1 - parseNum(p.damaged_pct) / 100)))} />
            ) : null}
          </View>
        ) : null}
        {parseNum(p.cost) > 0 && parseNum(p.price) > 0 ? (
          <KV k="Kâr marjı" v={`%${qtyFmt(round2(((parseNum(p.price) - parseNum(p.cost)) / parseNum(p.price)) * 100))}`} color={C.green} />
        ) : null}
      </Card>

      </View>

      <Card title="Stok">
        <View pointerEvents={readOnly ? 'none' : 'auto'}>
        <Field label="Kritik stok seviyesi" value={p.critical_stock} onChangeText={set('critical_stock')} keyboardType="decimal-pad" />
        {isNew ? (
          <Field label="Açılış stoğu" value={p.initial} onChangeText={set('initial')} keyboardType="decimal-pad" />
        ) : null}
        </View>
        {!isNew && product ? (
          <>
            <KV k="Toplam stok" v={`${qtyFmt(product.stock)} ${product.unit}`} bold color={product.stock <= product.critical_stock ? C.red : C.text} />
            {byWh.map((w) => <KV key={w.warehouse_id} k={`  ${w.name}${w.active ? '' : ' (pasif)'}`} v={`${qtyFmt(w.qty)} ${product.unit}`} />)}
            {!readOnly ? <>
            <View style={{ height: 10 }} />
            <Segmented value={moveType} onChange={setMoveType} options={[{ key: 'GIRIS', label: 'Giriş' }, { key: 'CIKIS', label: 'Çıkış' }, { key: 'SAYIM', label: 'Sayım' }, { key: 'TRANSFER', label: 'Transfer' }]} />
            <Text style={s.label}>{moveType === 'TRANSFER' ? 'Çıkış deposu' : 'Depo'}</Text>
            <Row style={{ flexWrap: 'wrap', marginBottom: 8 }} gap={6}>
              {warehouses.map((w) => <Btn key={w.id} title={w.name} small variant={whId === w.id ? 'primary' : 'ghost'} onPress={() => setWhId(w.id)} />)}
            </Row>
            {moveType === 'TRANSFER' ? (
              <>
                <Text style={s.label}>Giriş deposu</Text>
                <Row style={{ flexWrap: 'wrap', marginBottom: 8 }} gap={6}>
                  {warehouses.filter((w) => w.id !== whId).map((w) => <Btn key={w.id} title={w.name} small variant={toWhId === w.id ? 'primary' : 'ghost'} onPress={() => setToWhId(w.id)} />)}
                </Row>
              </>
            ) : null}
            <Row>
              <Field label={moveType === 'SAYIM' ? 'Sayılan miktar' : 'Miktar'} value={moveQty} onChangeText={setMoveQty} keyboardType="decimal-pad" style={{ flex: 1 }} />
              <Field label="Açıklama" value={moveNote} onChangeText={setMoveNote} style={{ flex: 2 }} />
            </Row>
            <Btn title="Stok Hareketi Kaydet" variant="secondary" onPress={doMove} />
            </> : null}
          </>
        ) : null}
      </Card>

      {!isNew && moves.length > 0 ? (
        <Card title="Stok Hareketleri">
          {moves.map((m) => (
            <View key={m.id} style={[s.row, { paddingVertical: 6, borderBottomWidth: 1, borderColor: C.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.text}>{STOCK_TYPES[m.type] ?? m.type}{m.note ? ` · ${m.note}` : ''}</Text>
                <Text style={[s.sub, { fontSize: 12 }]}>{dateTimeTr(m.created_at)}{m.warehouse_name ? ` · ${m.warehouse_name}` : ''}</Text>
              </View>
              <Text style={{ fontWeight: '800', color: m.qty >= 0 ? C.green : C.red }}>{m.qty > 0 ? '+' : ''}{qtyFmt(m.qty)}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      {!isNew && !readOnly ? <Btn title="Ürünü Kaldır" variant="ghost" onPress={remove} /> : null}
    </Screen>
  );
}
