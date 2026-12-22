import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Btn, C, Card, KV, Row, Screen, s } from '../../components/ui';
import { confirm, showError, useFocusData } from '../../lib/hooks';
import {
  cancelDocument, convertOrderToInvoice, getDocument, getSettings, setEInvoiceResult, setEInvoiceUuid,
} from '../../lib/repo';
import { CompanyInfo, documentZpl } from '../../lib/zpl';
import { printZpl, shareText, zplOptions } from '../../lib/printer';
import { buildUblXml, sendInvoice, uuidv4, validateForEInvoice } from '../../lib/einvoice';
import { amountInWords, dateTimeTr, money, qtyFmt } from '../../lib/format';
import { docBadge } from '../../components/docBadge';
import { usePin } from '../../components/PinProvider';

export default function DocumentDetail() {
  const requirePin = usePin();
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const { data: full, reload } = useFocusData(() => getDocument(Number(id)), [id]);
  const [busy, setBusy] = useState<string | null>(null);

  if (!full) return <Screen><Text style={s.sub}>Yükleniyor...</Text></Screen>;
  const { doc, lines, customer, seller, calc } = full;
  const isInvoice = doc.type === 'INVOICE';
  const isReturn = doc.type === 'RETURN';
  const typeName = isInvoice ? 'Fatura' : isReturn ? 'İade' : 'Sipariş';
  const cancelled = doc.status === 'CANCELLED';

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e) { showError(e); } finally { setBusy(null); }
  };

  const print = () => run('print', async () => {
    const st = await getSettings();
    const { opt, copies } = await zplOptions();
    const zpl = documentZpl(full, st as unknown as CompanyInfo, opt, copies);
    const r = await printZpl(zpl, `${doc.doc_no}.zpl`);
    if (r === 'printed') Alert.alert('Yazdırıldı', 'Belge Zebra yazıcıya gönderildi.');
  });

  const shareZpl = () => run('zpl', async () => {
    const st = await getSettings();
    const { opt } = await zplOptions();
    await shareText(`${doc.doc_no}.zpl`, documentZpl(full, st as unknown as CompanyInfo, opt, 1));
  });

  const sendEinv = () => run('einv', async () => {
    const errs = await validateForEInvoice(full);
    if (errs.length) { Alert.alert('Eksik bilgi', errs.join('\n')); return; }
    // ETTN'yi göndermeden ÖNCE kaydet: zaman aşımından sonra tekrar denenirse aynı ETTN gider,
    // entegratör mükerrer kaydı reddeder ve fatura GİB'e iki kez ulaşmaz.
    const uuid = doc.einvoice_uuid ?? uuidv4();
    if (!doc.einvoice_uuid) await setEInvoiceUuid(doc.id, uuid);
    const r = await sendInvoice({ ...full, doc: { ...doc, einvoice_uuid: uuid } });
    await setEInvoiceResult(doc.id, r.ok ? 'SENT' : 'ERROR', r.ok ? (r.uuid ?? uuid) : uuid, r.message, r.ok ? r.documentNo : null);
    await reload();
    Alert.alert(r.ok ? 'Gönderildi' : 'Gönderilemedi', r.message);
  });

  const shareXml = () => run('xml', async () => {
    const st = await getSettings();
    const uuid = doc.einvoice_uuid ?? uuidv4();
    if (!doc.einvoice_uuid) await setEInvoiceUuid(doc.id, uuid);
    await shareText(`${doc.doc_no}.xml`, buildUblXml({ ...full, doc: { ...doc, einvoice_uuid: uuid } }, st as unknown as CompanyInfo, uuid), 'application/xml');
    await reload();
  });

  const convert = () => run('convert', async () => {
    if (!(await confirm('Faturaya dönüştür', 'Sipariş faturalanacak ve stoktan düşülecek. Devam edilsin mi?', 'Faturala'))) return;
    const st = await getSettings();
    const newId = await convertOrderToInvoice(doc.id, Number(st.active_seller_id) || null);
    router.replace(`/sales/${newId}?created=1`);
  });

  const cancel = () => run('cancel', async () => {
    const warn = isInvoice && doc.einvoice_status === 'ERROR'
      ? '\n\nDİKKAT: Bu fatura entegratöre gönderilmeye çalışıldı. İptal etmeden önce entegratör portalında faturanın OLUŞMADIĞINI kontrol edin.'
      : '';
    if (!(await confirm('Belgeyi iptal et', (isInvoice ? 'Fatura iptal edilecek ve stoklar geri alınacak.' : isReturn ? 'İade iptal edilecek; ürünler iade deposundan düşülecek ve tutar müşterinin bakiyesine geri eklenecek.' : 'Sipariş iptal edilecek.') + warn, 'İptal Et'))) return;
    if (!(await requirePin('Belge iptali için yönetici PIN\'i'))) return;
    await cancelDocument(doc.id);
    await reload();
  });

  return (
    <Screen>
      <Stack.Screen options={{ title: typeName }} />
      {created ? (
        <View style={{ backgroundColor: C.greenSoft, padding: 12, borderRadius: 10, marginBottom: 12 }}>
          <Text style={{ color: C.green, fontWeight: '700' }}>✓ {typeName} kaydedildi.{isReturn ? ' Tutar müşterinin bakiyesinden düşüldü.' : ''}</Text>
        </View>
      ) : null}

      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{customer.name}</Text>
            <Text style={s.sub}>{doc.doc_no}</Text>
            <Text style={s.sub}>{dateTimeTr(doc.date)}{seller ? ` · ${seller.name}` : ''}</Text>
          </View>
          {docBadge(doc)}
        </Row>
        {doc.einvoice_uuid ? <Text style={[s.sub, { fontSize: 11, marginTop: 6 }]}>ETTN: {doc.einvoice_uuid}</Text> : null}
        {doc.einvoice_message && doc.einvoice_status !== 'NONE' ? (
          <Text style={{ fontSize: 12, marginTop: 4, color: doc.einvoice_status === 'SENT' ? C.green : C.red }}>{doc.einvoice_message}</Text>
        ) : null}
      </Card>

      <Card title="Kalemler">
        {lines.map((l, i) => (
          <View key={l.id} style={{ paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderColor: C.border }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={[s.text, { flex: 1, fontWeight: '700' }]}>
                {l.condition ? <Text style={{ color: l.condition === 'DAMAGED' ? C.amber : C.green }}>{l.condition === 'DAMAGED' ? '[Bozuk] ' : '[Sağlam] '}</Text> : null}
                {l.name}
              </Text>
              <Text style={{ fontWeight: '800', color: C.text }}>{money(l.total)}</Text>
            </Row>
            <Text style={[s.sub, { fontSize: 13 }]}>
              {qtyFmt(l.qty)} {l.unit} × {money(l.unit_price)}
              {l.discount1 ? `  ${l.condition === 'DAMAGED' ? 'Bozuk farkı' : 'İsk'} %${qtyFmt(l.discount1)}` : ''}{l.discount2 ? `+%${qtyFmt(l.discount2)}` : ''}  KDV %{qtyFmt(l.vat_rate)}
            </Text>
          </View>
        ))}
      </Card>

      <Card title="Toplamlar">
        <KV k="Brüt toplam" v={money(calc.gross_total)} />
        {calc.line_discount_total > 0 ? <KV k="Satır iskontoları" v={'-' + money(calc.line_discount_total)} color={C.red} /> : null}
        {calc.general_discount_total > 0 ? <KV k={`Genel iskonto (%${qtyFmt(calc.general_discount_rate)})`} v={'-' + money(calc.general_discount_total)} color={C.red} /> : null}
        <KV k="KDV hariç" v={money(calc.net_total)} />
        {calc.vat_breakdown.map((v) => <KV key={v.rate} k={`KDV %${qtyFmt(v.rate)}`} v={money(v.vat)} />)}
        <KV k="GENEL TOPLAM" v={money(calc.grand_total)} bold />
        <Text style={[s.sub, { fontSize: 12, marginTop: 4 }]}>{amountInWords(calc.grand_total)}</Text>
        {doc.note ? <Text style={[s.text, { marginTop: 8 }]}>Not: {doc.note}</Text> : null}
      </Card>

      <View style={{ gap: 10 }}>
        <Btn title="🖨  Zebra'dan Yazdır" onPress={print} loading={busy === 'print'} />
        {!cancelled && doc.type === 'ORDER' && doc.status === 'OPEN' ? (
          <Btn title="Faturaya Dönüştür" variant="success" onPress={convert} loading={busy === 'convert'} />
        ) : null}
        {!cancelled && isInvoice && doc.einvoice_status !== 'SENT' ? (
          <Btn title={customer.is_einvoice_user ? 'e-Fatura Gönder' : 'e-Arşiv Gönder'} variant="success" onPress={sendEinv} loading={busy === 'einv'} />
        ) : null}
        {!cancelled && isInvoice ? (
          <Btn title="Tahsilat Al" variant="secondary" onPress={() => router.push(`/collections/new?customerId=${customer.id}&documentId=${doc.id}&amount=${calc.grand_total}`)} />
        ) : null}
        <Row>
          <Btn title="ZPL Paylaş" variant="ghost" small style={{ flex: 1 }} onPress={shareZpl} loading={busy === 'zpl'} />
          {isInvoice ? <Btn title="UBL XML Paylaş" variant="ghost" small style={{ flex: 1 }} onPress={shareXml} loading={busy === 'xml'} /> : null}
        </Row>
        {!cancelled ? <Btn title="Belgeyi İptal Et" variant="ghost" onPress={cancel} loading={busy === 'cancel'} /> : null}
      </View>
    </Screen>
  );
}
