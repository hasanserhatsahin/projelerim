import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Btn, C, Card, Empty, Field, KV, ListItem, PickerModal, Row, Screen, Segmented, s } from '../components/ui';
import { showError, useFocusData } from '../lib/hooks';
import {
  getSettings, listSellers, reportByDay, reportByProduct, reportBySeller, reportCustomerBalances, reportSummary, Seller,
} from '../lib/repo';
import { addDays, dateTr, isValidDate, money, qtyFmt, round2, todayStr } from '../lib/format';
import { printZpl, shareText, zplOptions } from '../lib/printer';
import { CompanyInfo, reportZpl } from '../lib/zpl';

type Tab = 'summary' | 'seller' | 'product' | 'day' | 'balance';
type Preset = 'today' | 'yesterday' | 'week' | 'month' | 'lastmonth' | 'custom';

function presetRange(p: Preset): [string, string] {
  const t = todayStr();
  switch (p) {
    case 'today': return [t, t];
    case 'yesterday': { const y = addDays(t, -1); return [y, y]; }
    case 'week': return [addDays(t, -6), t];
    case 'month': return [t.slice(0, 8) + '01', t];
    case 'lastmonth': {
      const first = t.slice(0, 8) + '01';
      const lastPrev = addDays(first, -1);
      return [lastPrev.slice(0, 8) + '01', lastPrev];
    }
    default: return [t, t];
  }
}

const csv = (rows: (string | number)[][]) => '﻿' + rows.map((r) => r.map((v) => String(v).replace(/;/g, ',')).join(';')).join('\n');

export default function Reports() {
  const [tab, setTab] = useState<Tab>('summary');
  const [preset, setPreset] = useState<Preset>('today');
  const [from, setFrom] = useState(todayStr());
  const [to, setTo] = useState(todayStr());
  const [seller, setSeller] = useState<Seller | null>(null);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [pick, setPick] = useState(false);

  useEffect(() => { listSellers().then(setSellers).catch(showError); }, []);
  useEffect(() => {
    if (preset !== 'custom') { const [f, t] = presetRange(preset); setFrom(f); setTo(t); }
  }, [preset]);

  const validRange = isValidDate(from) && isValidDate(to);
  const sid = seller?.id;
  const { data } = useFocusData(async () => {
    if (!validRange) return null;
    return {
      summary: await reportSummary(from, to, sid),
      sellers: await reportBySeller(from, to),
      products: await reportByProduct(from, to, sid),
      days: await reportByDay(from, to, sid),
      balances: await reportCustomerBalances(),
    };
  }, [from, to, sid, validRange]);

  const sm = data?.summary;
  const rangeText = from === to ? dateTr(from) : `${dateTr(from)} - ${dateTr(to)}`;

  const exportCsv = async () => {
    if (!data) return;
    try {
      let rows: (string | number)[][] = [];
      if (tab === 'summary' || tab === 'seller') {
        rows = [['Satıcı', 'Fatura Adedi', 'Ciro KDV Hariç', 'Ciro KDV Dahil', 'İskonto', 'Tahsilat', 'Sipariş Adedi', 'Müşteri Sayısı'],
          ...data.sellers.map((r) => [r.seller_name, r.invoice_count, r.net, r.gross, r.discount, r.collected, r.order_count, r.customer_count])];
      } else if (tab === 'product') {
        rows = [['Ürün', 'Birim', 'Miktar', 'Ciro KDV Hariç', 'Ciro KDV Dahil', 'Maliyet', 'Brüt Kâr'],
          ...data.products.map((r) => [r.name, r.unit, r.qty, round2(r.net), round2(r.gross), round2(r.cost), round2(r.net - r.cost)])];
      } else if (tab === 'day') {
        rows = [['Gün', 'Fatura Adedi', 'Ciro KDV Hariç', 'Ciro KDV Dahil'], ...data.days.map((r) => [r.day, r.count, round2(r.net), round2(r.gross)])];
      } else {
        rows = [['Müşteri', 'Faturalanan', 'Tahsil Edilen', 'Bakiye'], ...data.balances.map((r) => [r.name, round2(r.invoiced), round2(r.collected), r.balance])];
      }
      await shareText(`rapor-${tab}-${from}_${to}.csv`, csv(rows), 'text/csv');
    } catch (e) { showError(e); }
  };

  const printDayEnd = async () => {
    if (!sm || !data) return;
    try {
      const st = await getSettings();
      const { opt } = await zplOptions();
      const zpl = reportZpl(
        'GÜN SONU RAPORU',
        `${rangeText}${seller ? ' · ' + seller.name : ''}`,
        [
          { title: 'Satış', rows: [['Fatura adedi', String(sm.invoice_count)], ['Ciro (KDV hariç)', money(sm.net)], ['KDV', money(sm.vat)], ['Ciro (KDV dahil)', money(sm.gross)], ['Verilen iskonto', money(sm.discount)], ['İadeler', money(sm.return_total)], ['Net ciro', money(sm.gross - sm.return_total)]] },
          { title: 'Sipariş', rows: [['Sipariş adedi', String(sm.order_count)], ['Sipariş tutarı', money(sm.order_total)]] },
          { title: 'Tahsilat', rows: [['Toplam tahsilat', money(sm.collected)]] },
          { title: 'Ürünler', rows: data.products.slice(0, 30).map((p) => [`${p.name} (${qtyFmt(p.qty)} ${p.unit})`, money(p.gross)] as [string, string]) },
        ],
        st as unknown as CompanyInfo, opt,
      );
      await printZpl(zpl, `gun-sonu-${from}.zpl`);
    } catch (e) { showError(e); }
  };

  return (
    <Screen>
      <Segmented value={preset} onChange={setPreset} options={[
        { key: 'today', label: 'Bugün' }, { key: 'yesterday', label: 'Dün' }, { key: 'week', label: '7 Gün' },
        { key: 'month', label: 'Bu Ay' }, { key: 'lastmonth', label: 'Geçen Ay' }, { key: 'custom', label: 'Özel' },
      ]} />
      {preset === 'custom' ? (
        <Row>
          <Field label="Başlangıç (YYYY-AA-GG)" value={from} onChangeText={setFrom} style={{ flex: 1 }} />
          <Field label="Bitiş (YYYY-AA-GG)" value={to} onChangeText={setTo} style={{ flex: 1 }} />
        </Row>
      ) : null}
      <Pressable onPress={() => setPick(true)} style={[s.input, { marginBottom: 12 }]}>
        <Text style={s.text}>Satıcı: <Text style={{ fontWeight: '700' }}>{seller?.name ?? 'Tüm satıcılar'}</Text></Text>
      </Pressable>

      <Segmented value={tab} onChange={setTab} options={[
        { key: 'summary', label: 'Özet' }, { key: 'seller', label: 'Satıcı' }, { key: 'product', label: 'Ürün' },
        { key: 'day', label: 'Gün' }, { key: 'balance', label: 'Cari' },
      ]} />

      {!validRange ? <Empty text="Tarihleri YYYY-AA-GG biçiminde girin." /> : null}

      {tab === 'summary' && sm ? (
        <>
          <Card title={`Ciro · ${rangeText}`}>
            <KV k="Fatura adedi" v={String(sm.invoice_count)} />
            <KV k="Ciro (KDV hariç)" v={money(sm.net)} />
            <KV k="KDV" v={money(sm.vat)} />
            <KV k="Ciro (KDV dahil)" v={money(sm.gross)} bold />
            <KV k="Verilen iskonto" v={money(sm.discount)} color={C.red} />
            {sm.cost > 0 ? <KV k="Brüt kâr (KDV hariç ciro − maliyet)" v={money(sm.net - sm.cost)} color={C.green} /> : null}
            <KV k={`İadeler (${sm.return_count} adet)`} v={'-' + money(sm.return_total)} color={C.red} />
            <KV k="Net ciro (iadeler düşülmüş, KDV dahil)" v={money(sm.gross - sm.return_total)} bold />
          </Card>
          <Card title="Sipariş & Tahsilat">
            <KV k="Sipariş adedi" v={String(sm.order_count)} />
            <KV k="Sipariş tutarı" v={money(sm.order_total)} />
            <KV k="Tahsilat" v={money(sm.collected)} bold color={C.green} />
          </Card>
          <Btn title="🖨  Gün Sonu Raporu Yazdır" onPress={printDayEnd} />
        </>
      ) : null}

      {tab === 'seller' && data ? (
        data.sellers.length ? data.sellers.map((r) => (
          <Card key={r.seller_id} title={r.seller_name}>
            <KV k="Fatura" v={`${r.invoice_count} adet`} />
            <KV k="Ciro (KDV hariç)" v={money(r.net)} />
            <KV k="Ciro (KDV dahil)" v={money(r.gross)} bold />
            <KV k="İskonto" v={money(r.discount)} color={C.red} />
            <KV k="Tahsilat" v={money(r.collected)} color={C.green} />
            {r.return_total ? <KV k="İade" v={'-' + money(r.return_total)} color={C.red} /> : null}
            <KV k="Sipariş / Müşteri" v={`${r.order_count} / ${r.customer_count}`} />
            {sm && sm.gross > 0 && !seller ? <BarLine pct={r.gross / sm.gross} /> : null}
          </Card>
        )) : <Empty text="Satıcı yok." />
      ) : null}

      {tab === 'product' && data ? (
        data.products.length ? data.products.map((p, i) => (
          <ListItem key={`${p.product_id}-${i}`} title={p.name} subtitle={`${qtyFmt(p.qty)} ${p.unit}${p.cost ? ' · Kâr ' + money(p.net - p.cost) : ''}`}
            right={money(p.gross)} rightSub={`KDV hariç ${money(p.net)}`} onPress={p.product_id ? () => router.push(`/products/${p.product_id}`) : undefined} />
        )) : <Empty text="Bu aralıkta satış yok." />
      ) : null}

      {tab === 'day' && data ? (
        data.days.length ? (
          <Card>
            {data.days.map((d) => {
              const max = Math.max(...data.days.map((x) => x.gross), 1);
              return (
                <View key={d.day} style={{ marginBottom: 10 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={s.text}>{dateTr(d.day)} · {d.count} fatura</Text>
                    <Text style={{ fontWeight: '800', color: C.text }}>{money(d.gross)}</Text>
                  </Row>
                  <BarLine pct={d.gross / max} />
                </View>
              );
            })}
          </Card>
        ) : <Empty text="Bu aralıkta satış yok." />
      ) : null}

      {tab === 'balance' && data ? (
        <>
          <Card><KV k="Toplam alacak" v={money(data.balances.reduce((a, r) => a + r.balance, 0))} bold /></Card>
          {data.balances.length ? data.balances.map((r) => (
            <ListItem key={r.id} title={r.name} subtitle={`Fatura ${money(r.invoiced)} · Tahsilat ${money(r.collected)}`} right={money(r.balance)}
              onPress={() => router.push(`/customers/${r.id}`)} />
          )) : <Empty text="Açık bakiye yok." />}
        </>
      ) : null}

      <View style={{ height: 12 }} />
      <Btn title="Bu raporu CSV olarak dışa aktar" variant="ghost" onPress={exportCsv} />

      <PickerModal visible={pick} title="Satıcı" items={[{ id: 0, name: 'Tüm satıcılar', code: null, phone: null, active: 1 } as Seller, ...sellers]}
        onClose={() => setPick(false)} keyOf={(x) => x.id} labelOf={(x) => x.name}
        onSelect={(x) => { setSeller(x.id ? x : null); setPick(false); }} />
    </Screen>
  );
}

function BarLine({ pct }: { pct: number }) {
  return (
    <View style={{ height: 8, backgroundColor: '#E8ECF2', borderRadius: 4, marginTop: 6, overflow: 'hidden' }}>
      <View style={{ width: `${Math.min(100, Math.max(2, pct * 100))}%`, height: 8, backgroundColor: C.primary, borderRadius: 4 }} />
    </View>
  );
}
