import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Badge, Btn, C, Card, KV, Screen, s } from '../../components/ui';
import { confirm, showError, useFocusData } from '../../lib/hooks';
import { usePin } from '../../components/PinProvider';
import { cancelCollection, customerBalance, getCollection, getCustomer, getSettings, payLabel } from '../../lib/repo';
import { collectionZpl, CompanyInfo } from '../../lib/zpl';
import { printZpl, shareText, zplOptions } from '../../lib/printer';
import { amountInWords, dateTimeTr, money } from '../../lib/format';

export default function CollectionDetail() {
  const requirePin = usePin();
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const { data, reload } = useFocusData(async () => {
    const c = await getCollection(Number(id));
    if (!c) return null;
    const customer = await getCustomer(c.customer_id);
    const balance = await customerBalance(c.customer_id);
    return { c, customer: customer!, balance };
  }, [id]);
  const [busy, setBusy] = useState<string | null>(null);

  if (!data) return <Screen><Text style={s.sub}>Yükleniyor...</Text></Screen>;
  const { c, customer, balance } = data;

  const build = async (copies?: number) => {
    const st = await getSettings();
    const o = await zplOptions();
    return collectionZpl(c, customer, balance, st as unknown as CompanyInfo, o.opt, copies ?? o.copies);
  };

  const print = async () => {
    setBusy('print');
    try {
      const r = await printZpl(await build(), `${c.receipt_no}.zpl`);
      if (r === 'printed') Alert.alert('Yazdırıldı', 'Makbuz Zebra yazıcıya gönderildi.');
    } catch (e) { showError(e); } finally { setBusy(null); }
  };

  const cancel = async () => {
    if (!(await confirm('Makbuzu iptal et', 'Tahsilat iptal edilecek ve bakiyeye geri eklenecek.', 'İptal Et'))) return;
    if (!(await requirePin('Makbuz iptali için yönetici PIN\'i'))) return;
    await cancelCollection(c.id);
    await reload();
  };

  return (
    <Screen>
      {created ? (
        <View style={{ backgroundColor: C.greenSoft, padding: 12, borderRadius: 10, marginBottom: 12 }}>
          <Text style={{ color: C.green, fontWeight: '700' }}>✓ Tahsilat kaydedildi.</Text>
        </View>
      ) : null}
      <Card>
        <Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{c.customer_name}</Text>
        <Text style={s.sub}>{c.receipt_no} · {dateTimeTr(c.date)}</Text>
        {c.cancelled ? <View style={{ marginTop: 6 }}><Badge text="İptal" tone="red" /></View> : null}
        <View style={{ height: 10 }} />
        <KV k="Ödeme şekli" v={payLabel(c.method)} />
        {c.seller_name ? <KV k="Tahsil eden" v={c.seller_name} /> : null}
        <KV k="Tutar" v={money(c.amount)} bold color={C.green} />
        <Text style={[s.sub, { fontSize: 12 }]}>{amountInWords(c.amount)}</Text>
        {c.note ? <Text style={[s.text, { marginTop: 8 }]}>{c.note}</Text> : null}
        <View style={{ height: 8 }} />
        <KV k="Müşteri güncel bakiye" v={money(balance)} />
      </Card>
      <View style={{ gap: 10 }}>
        <Btn title="🖨  Makbuzu Yazdır" onPress={print} loading={busy === 'print'} />
        <Btn title="ZPL Paylaş" variant="ghost" small onPress={async () => { try { await shareText(`${c.receipt_no}.zpl`, await build(1)); } catch (e) { showError(e); } }} />
        {!c.cancelled ? <Btn title="Makbuzu İptal Et" variant="ghost" onPress={cancel} /> : null}
      </View>
    </Screen>
  );
}
