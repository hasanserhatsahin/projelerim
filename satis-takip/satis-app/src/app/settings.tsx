import { useEffect, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { router } from 'expo-router';
import { Btn, C, Card, Field, ListItem, PickerModal, Row, Screen, Segmented, s } from '../components/ui';
import { showError } from '../lib/hooks';
import { getSettings, listSellers, saveSeller, saveSettings, Seller } from '../lib/repo';
import { listPairedPrinters, PairedPrinter, printZpl, zplOptions } from '../lib/printer';
import { testZpl } from '../lib/zpl';
import { db } from '../lib/db';
import { usePin } from '../components/PinProvider';
import { useAuth } from '../components/AuthProvider';
import { changePassword, getServerUrl, ROLE_LABEL } from '../lib/auth';
import { dateTr } from '../lib/format';

export default function Settings() {
  const requirePin = usePin();
  const auth = useAuth();
  const { isAdmin } = auth;
  const [serverUrl, setServerUrlState] = useState('');
  const [pw, setPw] = useState<{ old: string; next: string } | null>(null);
  const [st, setSt] = useState<Record<string, string> | null>(null);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [editSeller, setEditSeller] = useState<Partial<Seller> | null>(null);
  const [printers, setPrinters] = useState<PairedPrinter[]>([]);
  const [pickPrinter, setPickPrinter] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setSt(await getSettings());
    setSellers(await listSellers());
  };
  useEffect(() => { load().catch(showError); getServerUrl().then(setServerUrlState); }, []);
  if (!st) return null;

  const unlockAdmin = async () => {
    if (await requirePin('Yönetici ayarlarını açmak için onay gerekli (10 dakika geçerli).')) auth.elevate(10);
  };

  const doChangePassword = async () => {
    if (!pw) return;
    try {
      await changePassword(pw.old, pw.next);
      setPw(null);
      Alert.alert('Şifre değiştirildi', 'Diğer cihazlardaki oturumlarınız kapatıldı.');
    } catch (e) { showError(e); }
  };

  const doLogout = async () => {
    Alert.alert('Çıkış yap', 'Hesabınızdan çıkış yapılacak. Cihazdaki satış verileri silinmez.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Çıkış Yap', style: 'destructive', onPress: () => { auth.logout().catch(showError); } },
    ]);
  };

  const set = (k: string) => (v: string) => setSt((o) => ({ ...o!, [k]: v }));
  const bool = (k: string) => st[k] === '1';
  const toggle = (k: string) => (v: boolean) => set(k)(v ? '1' : '0');

  const save = async () => {
    setSaving(true);
    try {
      for (const k of ['invoice_prefix', 'earsiv_prefix', 'order_prefix', 'receipt_prefix', 'return_prefix']) {
        if (isAdmin && !/^[A-Za-z]{3}$/.test(st[k])) throw new Error('Seri önekleri 3 harf olmalı (ör. FTR).');
      }
      const dp = Number(String(st.damaged_return_pct || '0').replace(',', '.'));
      if (isAdmin && (!isFinite(dp) || dp < 0 || dp > 100)) throw new Error('Bozuk iade farkı 0 ile 100 arasında olmalı.');
      if (st.admin_pin && !/^\d{4,8}$/.test(st.admin_pin)) throw new Error('PIN 4-8 haneli rakam olmalı.');
      const PRINTER_KEYS = ['printer_type', 'printer_address', 'printer_name', 'printer_ip', 'printer_port', 'paper_width', 'printer_ascii', 'print_copies'];
      const toSave = isAdmin ? { ...st } : Object.fromEntries(PRINTER_KEYS.map((k) => [k, st[k]]));
      if (isAdmin) for (const k of ['invoice_prefix', 'earsiv_prefix', 'order_prefix', 'receipt_prefix', 'return_prefix']) toSave[k] = st[k].toUpperCase();
      // seq_ anahtarlarını ezmeyelim
      for (const k of Object.keys(toSave)) if (k.startsWith('seq_')) delete toSave[k];
      await saveSettings(toSave);
      Alert.alert('Kaydedildi');
    } catch (e) { showError(e); } finally { setSaving(false); }
  };

  const findPrinters = async () => {
    try {
      const list = await listPairedPrinters();
      if (!list.length) { Alert.alert('Yazıcı yok', 'Önce telefonun Bluetooth ayarlarından Zebra yazıcıyı eşleştirin.'); return; }
      setPrinters(list);
      setPickPrinter(true);
    } catch (e) { showError(e); }
  };

  const testPrint = async () => {
    try {
      await saveSettings(Object.fromEntries(Object.entries(st).filter(([k]) => !k.startsWith('seq_'))));
      const { opt } = await zplOptions();
      const r = await printZpl(testZpl(opt), 'test.zpl');
      if (r === 'printed') Alert.alert('Gönderildi', 'Test etiketi yazıcıya gönderildi.');
    } catch (e) { showError(e); }
  };

  const backup = async () => {
    try {
      await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE)');
      await Sharing.shareAsync('file://' + db.databasePath.replace(/^file:\/\//, ''), { dialogTitle: 'Veritabanı yedeği', mimeType: 'application/octet-stream' });
    } catch (e) { showError(e); }
  };

  const saveSellerForm = async () => {
    if (!editSeller?.name?.trim()) return Alert.alert('Uyarı', 'Satıcı adı girin.');
    await saveSeller({ ...editSeller, name: editSeller.name.trim() });
    setEditSeller(null);
    setSellers(await listSellers());
  };

  return (
    <Screen footer={<Btn title="Ayarları Kaydet" onPress={save} loading={saving} />}>
      <Card title="Hesabım">
        <Text style={s.itemTitle}>{auth.session.user.full_name}</Text>
        <Text style={[s.sub, { marginBottom: 6 }]}>@{auth.session.user.username} · {ROLE_LABEL[auth.role]}{auth.elevated ? ' · geçici yönetici yetkisi' : ''}</Text>
        {auth.session.company ? (
          <Text style={[s.sub, { fontSize: 13, marginBottom: 6 }]}>
            {auth.session.company.name} · Lisans: {auth.session.company.license_until ? dateTr(auth.session.company.license_until) : 'süresiz'}
          </Text>
        ) : null}
        <Text style={[s.sub, { fontSize: 12, marginBottom: 10 }]}>Sunucu: {serverUrl}</Text>
        {pw ? (
          <View style={{ padding: 10, backgroundColor: C.bg, borderRadius: 10, marginBottom: 10 }}>
            <Field label="Mevcut şifre" value={pw.old} onChangeText={(v) => setPw({ ...pw, old: v })} secureTextEntry />
            <Field label="Yeni şifre" value={pw.next} onChangeText={(v) => setPw({ ...pw, next: v })} secureTextEntry />
            <Row>
              <Btn title="Vazgeç" small variant="ghost" style={{ flex: 1 }} onPress={() => setPw(null)} />
              <Btn title="Şifreyi Değiştir" small style={{ flex: 1 }} onPress={doChangePassword} />
            </Row>
          </View>
        ) : null}
        <Row>
          {!pw ? <Btn title="Şifre değiştir" small variant="ghost" style={{ flex: 1 }} onPress={() => setPw({ old: '', next: '' })} /> : null}
          <Btn title="Çıkış yap" small variant="ghost" style={{ flex: 1 }} onPress={doLogout} />
        </Row>
      </Card>

      <Card title="Zebra Yazıcı">
        <Segmented value={st.printer_type} onChange={set('printer_type')} options={[
          { key: 'bt', label: 'Bluetooth' }, { key: 'wifi', label: 'Wi-Fi / Ağ' }, { key: 'none', label: 'Dosya Paylaş' },
        ]} />
        {st.printer_type === 'bt' ? (
          <>
            <Text style={s.text}>{st.printer_name ? `${st.printer_name} (${st.printer_address})` : 'Yazıcı seçilmedi'}</Text>
            <Btn title="Eşleşmiş yazıcılardan seç" variant="secondary" small onPress={findPrinters} style={{ marginTop: 8 }} />
          </>
        ) : null}
        {st.printer_type === 'wifi' ? (
          <Row>
            <Field label="IP adresi" value={st.printer_ip} onChangeText={set('printer_ip')} keyboardType="numbers-and-punctuation" style={{ flex: 2 }} />
            <Field label="Port" value={st.printer_port} onChangeText={set('printer_port')} keyboardType="number-pad" style={{ flex: 1 }} />
          </Row>
        ) : null}
        {st.printer_type === 'none' ? (
          <Text style={[s.sub, { fontSize: 13 }]}>Yazdır'a basınca .zpl dosyası oluşturulur ve paylaşım menüsü açılır (ör. Zebra Printer Setup Utility ile yazdırılabilir).</Text>
        ) : null}
        <Text style={[s.label, { marginTop: 12 }]}>Kağıt genişliği</Text>
        <Segmented value={st.paper_width} onChange={set('paper_width')} options={[
          { key: '2', label: '2" (58mm)' }, { key: '3', label: '3" (80mm)' }, { key: '4', label: '4" (104mm)' },
        ]} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={[s.text, { flex: 1 }]}>Türkçe karakterleri sadeleştir (eski firmware)</Text>
          <Switch value={bool('printer_ascii')} onValueChange={toggle('printer_ascii')} />
        </Row>
        <Field label="Kopya sayısı" value={st.print_copies} onChangeText={set('print_copies')} keyboardType="number-pad" />
        <Btn title="Test Yazdır" variant="ghost" onPress={testPrint} />
      </Card>

      {!isAdmin ? (
        <Card title="Yönetici Ayarları">
          <Text style={[s.sub, { marginBottom: 10 }]}>Firma bilgileri, e-fatura, belge serileri, stok ve güvenlik ayarları yalnızca şirket yöneticisi tarafından değiştirilebilir.</Text>
          <Btn title="Yönetici onayıyla aç" variant="secondary" onPress={unlockAdmin} />
        </Card>
      ) : null}
      {isAdmin ? (
        <>
      <Card title="Firma Bilgileri (faturada görünür)">
        <Field label="Firma ünvanı" value={st.company_name} onChangeText={set('company_name')} />
        <Field label="Adres" value={st.company_address} onChangeText={set('company_address')} multiline />
        <Row>
          <Field label="İl" value={st.company_city} onChangeText={set('company_city')} style={{ flex: 1 }} />
          <Field label="Telefon" value={st.company_phone} onChangeText={set('company_phone')} keyboardType="phone-pad" style={{ flex: 1 }} />
        </Row>
        <Row>
          <Field label="Vergi dairesi" value={st.company_tax_office} onChangeText={set('company_tax_office')} style={{ flex: 1 }} />
          <Field label="VKN / TCKN" value={st.company_tax_no} onChangeText={set('company_tax_no')} keyboardType="number-pad" maxLength={11} style={{ flex: 1 }} />
        </Row>
        <Field label="E-posta" value={st.company_email} onChangeText={set('company_email')} keyboardType="email-address" autoCapitalize="none" />
      </Card>

      <Card title="Satıcılar" right={<Btn title="+ Ekle" small variant="secondary" onPress={() => setEditSeller({ name: '', code: '' })} />}>
        <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>Bu cihazın varsayılan satıcısını “Aktif” yapın. Raporlar satıcı bazında alınır.</Text>
        {sellers.map((x) => (
          <ListItem key={x.id} title={x.name} subtitle={[x.code, x.phone, x.active ? null : 'Pasif'].filter(Boolean).join(' · ')}
            right={String(x.id) === st.active_seller_id ? '✓ Aktif' : ''}
            onPress={() => Alert.alert(x.name, undefined, [
              { text: 'Bu cihazda aktif yap', onPress: () => {
                set('active_seller_id')(String(x.id));
                saveSettings({ active_seller_id: String(x.id) }).catch(showError);
              } },
              { text: 'Düzenle', onPress: () => setEditSeller(x) },
              { text: 'Vazgeç', style: 'cancel' },
            ])} />
        ))}
        {editSeller ? (
          <View style={{ marginTop: 8, padding: 10, backgroundColor: C.bg, borderRadius: 10 }}>
            <Field label="Satıcı adı" value={editSeller.name ?? ''} onChangeText={(v) => setEditSeller({ ...editSeller, name: v })} />
            <Row>
              <Field label="Kod" value={editSeller.code ?? ''} onChangeText={(v) => setEditSeller({ ...editSeller, code: v })} style={{ flex: 1 }} />
              <Field label="Telefon" value={editSeller.phone ?? ''} onChangeText={(v) => setEditSeller({ ...editSeller, phone: v })} style={{ flex: 1 }} />
            </Row>
            {editSeller.id ? (
              <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <Text style={s.text}>Aktif</Text>
                <Switch value={editSeller.active !== 0} onValueChange={(v) => setEditSeller({ ...editSeller, active: v ? 1 : 0 })} />
              </Row>
            ) : null}
            <Row>
              <Btn title="Vazgeç" variant="ghost" small style={{ flex: 1 }} onPress={() => setEditSeller(null)} />
              <Btn title="Satıcıyı Kaydet" small style={{ flex: 1 }} onPress={saveSellerForm} />
            </Row>
          </View>
        ) : null}
      </Card>

      <Card title="e-Fatura / e-Arşiv">
        <Segmented value={st.einvoice_provider} onChange={set('einvoice_provider')} options={[
          { key: 'mock', label: 'Test Modu' }, { key: 'http', label: 'Entegratör (HTTP)' },
        ]} />
        {st.einvoice_provider === 'mock' ? (
          <Text style={[s.sub, { fontSize: 13 }]}>Test modunda faturalar GİB'e gönderilmez; yalnızca ETTN üretilip “gönderildi” işaretlenir.</Text>
        ) : (
          <>
            <Field label="Servis adresi (endpoint)" value={st.einvoice_endpoint} onChangeText={set('einvoice_endpoint')} autoCapitalize="none" placeholder="https://..." />
            <Field label="API anahtarı / token" value={st.einvoice_token} onChangeText={set('einvoice_token')} autoCapitalize="none" secureTextEntry />
            <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>Token yoksa kullanıcı adı / şifre ile Basic Auth kullanılır.</Text>
            <Row>
              <Field label="Kullanıcı adı" value={st.einvoice_username} onChangeText={set('einvoice_username')} autoCapitalize="none" style={{ flex: 1 }} />
              <Field label="Şifre" value={st.einvoice_password} onChangeText={set('einvoice_password')} secureTextEntry style={{ flex: 1 }} />
            </Row>
          </>
        )}
      </Card>

      <Card title="Belge Serileri (3 harf)">
        <Row>
          <Field label="e-Fatura" value={st.invoice_prefix} onChangeText={set('invoice_prefix')} autoCapitalize="characters" maxLength={3} style={{ flex: 1 }} />
          <Field label="e-Arşiv" value={st.earsiv_prefix} onChangeText={set('earsiv_prefix')} autoCapitalize="characters" maxLength={3} style={{ flex: 1 }} />
        </Row>
        <Row>
          <Field label="Sipariş" value={st.order_prefix} onChangeText={set('order_prefix')} autoCapitalize="characters" maxLength={3} style={{ flex: 1 }} />
          <Field label="Tahsilat" value={st.receipt_prefix} onChangeText={set('receipt_prefix')} autoCapitalize="characters" maxLength={3} style={{ flex: 1 }} />
        </Row>
        <Text style={[s.sub, { fontSize: 12 }]}>Numara biçimi: SERİ + YIL + 9 hane (ör. FTR2026000000001). Her cihaza farklı seri verin.</Text>
      </Card>

      <Card title="İade">
        <Field label="Genel bozuk iade fiyat farkı % (0 = farksız)" value={st.damaged_return_pct} onChangeText={set('damaged_return_pct')} keyboardType="decimal-pad" />
        <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>Sağlam iadeler her zaman ürünün kendi fiyatından alınır. Bozuk iadelerde ürün kartında özel oran girildiyse o, girilmediyse bu genel oran uygulanır. Satıcılar iade sırasında oranı göremez ve değiştiremez.</Text>
        <Field label="İade fişi serisi (3 harf)" value={st.return_prefix} onChangeText={set('return_prefix')} autoCapitalize="characters" maxLength={3} />
      </Card>

      <Card title="Stok">
        <Btn title="Depoları yönet" variant="secondary" small onPress={() => router.push('/warehouses')} style={{ marginBottom: 10 }} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={[s.text, { flex: 1 }]}>Eksi stokla fatura kesmeye izin ver</Text>
          <Switch value={bool('allow_negative_stock')} onValueChange={toggle('allow_negative_stock')} />
        </Row>
      </Card>

      <Card title="Güvenlik">
        <Field label="Yönetici PIN'i (4-8 rakam, boş = kapalı)" value={st.admin_pin} onChangeText={(v) => set('admin_pin')(v.replace(/\D/g, ''))}
          keyboardType="number-pad" secureTextEntry maxLength={8} />
        <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>PIN tanımlıysa ayarlara giriş, belge/makbuz iptali ve iskonto sınırını aşan satışlar yönetici onayı ister.</Text>
        <Field label="En fazla iskonto % (liste fiyatına göre, boş = sınırsız)" value={st.max_discount_pct} onChangeText={set('max_discount_pct')} keyboardType="decimal-pad" />
        <Text style={[s.sub, { fontSize: 12 }]}>PIN ve entegratör şifresi cihazın şifreli deposunda saklanır.</Text>
      </Card>

      <Card title="Yedekleme">
        <Btn title="Veritabanı yedeğini paylaş" variant="ghost" onPress={backup} />
      </Card>

        </>
      ) : null}

      <PickerModal visible={pickPrinter} title="Bluetooth Yazıcı" items={printers} onClose={() => setPickPrinter(false)}
        keyOf={(p) => p.address} labelOf={(p) => p.name || p.address} subOf={(p) => p.address}
        onSelect={(p) => { setSt((o) => ({ ...o!, printer_address: p.address, printer_name: p.name })); setPickPrinter(false); }} />
    </Screen>
  );
}
