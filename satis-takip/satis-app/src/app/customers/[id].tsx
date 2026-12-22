import { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Badge, Btn, C, Card, Field, KV, ListItem, Row, Screen, s } from '../../components/ui';
import { confirm, showError } from '../../lib/hooks';
import { pickBus } from '../../lib/pickBus';
import { usePin } from '../../components/PinProvider';
import { openDirections, RouteMap } from '../../components/RouteMap';
import {
  Collection, customerBalance, deactivateCustomer, DocumentRow, getCustomer, getCustomerRouteDays, listCollections, listDocuments, payLabel,
  saveCustomer, setCustomerLocation, setCustomerRouteDays, WEEKDAYS,
} from '../../lib/repo';
import { dateTimeTr, dateTr, money, nowIso } from '../../lib/format';

export default function CustomerEdit() {
  const { id, pick } = useLocalSearchParams<{ id: string; pick?: string }>();
  const isNew = id === 'new';
  const [c, setC] = useState<Record<string, string>>({
    name: '', tax_no: '', tax_office: '', address: '', district: '', city: '', phone: '', email: '', einvoice_alias: '',
  });
  const [einv, setEinv] = useState(false);
  const [balance, setBalance] = useState(0);
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [cols, setCols] = useState<Collection[]>([]);
  const [saving, setSaving] = useState(false);
  const [loc, setLoc] = useState<{ lat: number; lng: number; at: string | null } | null>(null);
  const [locBusy, setLocBusy] = useState(false);
  const [locVersion, setLocVersion] = useState(0); // GPS ile yeni konum alınınca haritayı yeniden ortala
  const [days, setDays] = useState<number[]>([]);
  const requirePin = usePin();

  const load = async () => {
    if (isNew) return;
    const cu = await getCustomer(Number(id));
    if (!cu) return;
    setC({
      name: cu.name, tax_no: cu.tax_no ?? '', tax_office: cu.tax_office ?? '', address: cu.address ?? '', district: cu.district ?? '',
      city: cu.city ?? '', phone: cu.phone ?? '', email: cu.email ?? '', einvoice_alias: cu.einvoice_alias ?? '',
    });
    setEinv(!!cu.is_einvoice_user);
    setLoc(cu.lat != null && cu.lng != null ? { lat: cu.lat, lng: cu.lng, at: cu.location_at } : null);
    setDays(await getCustomerRouteDays(cu.id));
    setBalance(await customerBalance(cu.id));
    setDocs((await listDocuments({ customerId: cu.id })).slice(0, 10));
    setCols((await listCollections({ customerId: cu.id })).slice(0, 10));
  };
  useEffect(() => { load().catch(showError); }, [id]);

  const set = (k: string) => (v: string) => setC((o) => ({ ...o, [k]: v }));

  const save = async () => {
    if (!c.name.trim()) return Alert.alert('Uyarı', 'Ünvan / ad soyad zorunlu.');
    const tax = c.tax_no.replace(/\D/g, '');
    if (tax && tax.length !== 10 && tax.length !== 11) return Alert.alert('Uyarı', 'VKN 10, TCKN 11 haneli olmalı.');
    setSaving(true);
    try {
      const newId = await saveCustomer({
        id: isNew ? undefined : Number(id), name: c.name.trim(), tax_no: tax || null, tax_office: c.tax_office.trim() || null,
        address: c.address.trim() || null, district: c.district.trim() || null, city: c.city.trim() || null,
        phone: c.phone.trim() || null, email: c.email.trim() || null, is_einvoice_user: einv ? 1 : 0,
        einvoice_alias: c.einvoice_alias.trim() || null,
      });
      if (isNew) {
        // Yeni müşteride form üzerinde seçilen konum ve rut günleri kayıttan sonra yazılır
        if (loc) await setCustomerLocation(newId, loc.lat, loc.lng);
        if (days.length) await setCustomerRouteDays(newId, days);
      }
      if (pick) { pickBus.setCustomer(newId); router.back(); }
      else if (isNew) router.replace(`/customers/${newId}`);
      else { await load(); Alert.alert('Kaydedildi'); }
    } catch (e) { showError(e); } finally { setSaving(false); }
  };

  const captureLocation = async () => {
    if (loc && !(await new Promise<boolean>((r) => Alert.alert('Konumu güncelle', 'Kayıtlı konum, şu an bulunduğunuz konumla değiştirilecek.', [
      { text: 'Vazgeç', style: 'cancel', onPress: () => r(false) }, { text: 'Güncelle', onPress: () => r(true) },
    ])))) return;
    setLocBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') throw new Error('Konum izni verilmedi. Telefon ayarlarından uygulamaya konum izni verin.');
      if (!(await Location.hasServicesEnabledAsync())) throw new Error('Telefonun konum servisi (GPS) kapalı.');
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const next = { lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6, at: nowIso() };
      if (!isNew) await setCustomerLocation(Number(id), next.lat, next.lng);
      setLoc(next);
      setLocVersion((v) => v + 1);
      const acc = p.coords.accuracy ? ` (±${Math.round(p.coords.accuracy)} m)` : '';
      Alert.alert('Konum alındı', `${next.lat}, ${next.lng}${acc}${isNew ? '\nMüşteriyi kaydettiğinizde konum da kaydedilecek.' : ''}`);
    } catch (e) { showError(e); } finally { setLocBusy(false); }
  };

  const moveLocation = async (lat: number, lng: number) => {
    const next = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, at: nowIso() };
    if (!isNew) await setCustomerLocation(Number(id), next.lat, next.lng).catch(showError);
    setLoc(next);
  };

  const clearLocation = async () => {
    if (!(await confirm('Konumu sil', 'Müşterinin kayıtlı konumu silinecek.', 'Sil'))) return;
    if (!isNew) await setCustomerLocation(Number(id), null, null);
    setLoc(null);
  };

  const toggleDay = async (d: number) => {
    if (!(await requirePin('Rut planını değiştirmek yönetici onayı gerektirir.'))) return;
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort();
    if (!isNew) await setCustomerRouteDays(Number(id), next).catch(showError);
    setDays(next);
  };

  const remove = async () => {
    if (await confirm('Müşteriyi kaldır', 'Müşteri listeden kaldırılacak (belgeleri silinmez).', 'Kaldır')) {
      await deactivateCustomer(Number(id));
      router.back();
    }
  };

  return (
    <Screen footer={<Btn title="Kaydet" onPress={save} loading={saving} />}>
      <Stack.Screen options={{ title: isNew ? 'Yeni Müşteri' : c.name || 'Müşteri' }} />
      {!isNew ? (
        <Card>
          <KV k="Cari bakiye" v={money(balance)} bold color={balance > 0 ? C.red : C.green} />
          <Row style={{ marginTop: 10 }}>
            <Btn title="Fatura" small style={{ flex: 1 }} onPress={() => router.push(`/sales/new?type=INVOICE&customerId=${id}`)} />
            <Btn title="Sipariş" small variant="secondary" style={{ flex: 1 }} onPress={() => router.push(`/sales/new?type=ORDER&customerId=${id}`)} />
            <Btn title="Tahsilat" small variant="success" style={{ flex: 1 }} onPress={() => router.push(`/collections/new?customerId=${id}`)} />
            <Btn title="İade" small variant="ghost" style={{ flex: 1 }} onPress={() => router.push(`/returns/new?customerId=${id}`)} />
          </Row>
        </Card>
      ) : null}

      <Card title="Firma / Kişi">
        <Field label="Ünvan / Ad Soyad *" value={c.name} onChangeText={set('name')} />
        <Row>
          <Field label="VKN / TCKN" value={c.tax_no} onChangeText={set('tax_no')} keyboardType="number-pad" maxLength={11} style={{ flex: 1 }} />
          <Field label="Vergi dairesi" value={c.tax_office} onChangeText={set('tax_office')} style={{ flex: 1 }} />
        </Row>
        <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <Text style={s.text}>e-Fatura mükellefi</Text>
          <Switch value={einv} onValueChange={setEinv} />
        </Row>
        <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>
          Açıksa e-Fatura (TİCARİFATURA), kapalıysa e-Arşiv fatura kesilir. Nihai tüketici için TCKN 11111111111 kullanılabilir.
        </Text>
        {einv ? <Field label="Posta kutusu etiketi (alias)" value={c.einvoice_alias} onChangeText={set('einvoice_alias')} placeholder="urn:mail:defaultpk@..." autoCapitalize="none" /> : null}
      </Card>

      <Card title="Konum" right={loc ? <Btn title="Yol tarifi" small variant="ghost" onPress={() => openDirections([loc])} /> : undefined}>
        {loc ? (
          <>
            <Text style={s.text}>{loc.lat}, {loc.lng}</Text>
            {loc.at ? <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>Kaydedildi: {dateTimeTr(loc.at)}</Text> : null}
            <RouteMap key={locVersion} points={[{ id: 1, title: c.name || 'Müşteri', lat: loc.lat, lng: loc.lng }]} style={{ height: 220, marginBottom: 6 }}
              draggableId={1} onDragEnd={moveLocation} />
            <Text style={[s.sub, { fontSize: 12, marginBottom: 8 }]}>İnce ayar için işarete basılı tutup sürükleyin. İşarete dokununca yol tarifi alabilirsiniz.</Text>
          </>
        ) : (
          <Text style={[s.sub, { marginBottom: 8 }]}>Konum kayıtlı değil. Müşterinin yanındayken “Konumu Al”a basın.</Text>
        )}
        <Row>
          <Btn title={loc ? 'Konumu Güncelle' : '📍 Konumu Al'} onPress={captureLocation} loading={locBusy} style={{ flex: 1 }} />
          {loc ? <Btn title="Sil" variant="ghost" onPress={clearLocation} /> : null}
        </Row>
      </Card>

      <Card title="Rut Günleri">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {WEEKDAYS.map((w) => {
            const on = days.includes(w.day);
            return (
              <Pressable key={w.day} onPress={() => toggleDay(w.day)} style={{
                paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, borderWidth: 1,
                borderColor: on ? C.primary : C.border, backgroundColor: on ? C.primary : '#fff',
              }}>
                <Text style={{ color: on ? '#fff' : C.text, fontWeight: '700' }}>{w.short}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[s.sub, { fontSize: 12, marginTop: 8 }]}>Müşteri seçilen günlerin rut listesine eklenir. Sırayı “Rut Planı” ekranından değiştirebilirsiniz.</Text>
      </Card>

      <Card title="İletişim & Adres">
        <Field label="Adres" value={c.address} onChangeText={set('address')} multiline />
        <Row>
          <Field label="İlçe" value={c.district} onChangeText={set('district')} style={{ flex: 1 }} />
          <Field label="İl" value={c.city} onChangeText={set('city')} style={{ flex: 1 }} />
        </Row>
        <Row>
          <Field label="Telefon" value={c.phone} onChangeText={set('phone')} keyboardType="phone-pad" style={{ flex: 1 }} />
          <Field label="E-posta" value={c.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" style={{ flex: 1 }} />
        </Row>
      </Card>

      {docs.length ? (
        <Card title="Son Belgeler">
          {docs.map((d) => (
            <ListItem key={d.id} title={d.doc_no} subtitle={dateTr(d.date)} right={money(d.grand_total)}
              badge={<Badge text={d.type === 'ORDER' ? 'Sipariş' : 'Fatura'} tone={d.status === 'CANCELLED' ? 'red' : d.type === 'ORDER' ? 'amber' : 'blue'} />}
              onPress={() => router.push(`/sales/${d.id}`)} />
          ))}
        </Card>
      ) : null}
      {cols.length ? (
        <Card title="Son Tahsilatlar">
          {cols.map((k) => (
            <ListItem key={k.id} title={k.receipt_no} subtitle={`${dateTr(k.date)} · ${payLabel(k.method)}`} right={money(k.amount)}
              badge={k.cancelled ? <Badge text="İptal" tone="red" /> : undefined}
              onPress={() => router.push(`/collections/${k.id}`)} />
          ))}
        </Card>
      ) : null}
      {!isNew ? <Btn title="Müşteriyi Kaldır" variant="ghost" onPress={remove} /> : null}
    </Screen>
  );
}
