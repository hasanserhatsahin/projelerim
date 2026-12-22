import { PermissionsAndroid, Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getSettings } from './repo';
import type { ZplOptions } from './zpl';

/* Native modüller yalnızca development/production build'de vardır (Expo Go'da yok).
   Bu yüzden require ile tembel yüklüyoruz ki uygulama Expo Go'da da açılsın. */
function bt(): typeof import('react-native-bluetooth-classic').default | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-bluetooth-classic').default;
  } catch {
    return null;
  }
}
function tcp(): typeof import('react-native-tcp-socket').default | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-tcp-socket').default;
  } catch {
    return null;
  }
}

export async function zplOptions(): Promise<{ opt: ZplOptions; copies: number }> {
  const s = await getSettings();
  const w = Number(s.paper_width);
  return {
    opt: { paperInches: (w === 2 || w === 4 ? w : 3) as 2 | 3 | 4, ascii: s.printer_ascii === '1' },
    copies: Math.max(1, parseInt(s.print_copies, 10) || 1),
  };
}

async function ensureBtPermissions() {
  if (Platform.OS !== 'android') return;
  if (Number(Platform.Version) >= 31) {
    const res = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
    ]);
    if (Object.values(res).some((r) => r !== PermissionsAndroid.RESULTS.GRANTED)) {
      throw new Error('Bluetooth izni verilmedi.');
    }
  } else {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  }
}

export interface PairedPrinter { name: string; address: string }

/** Telefonla daha önce eşleştirilmiş Bluetooth cihazlarını listeler */
export async function listPairedPrinters(): Promise<PairedPrinter[]> {
  const B = bt();
  if (!B) throw new Error('Bluetooth modülü yok. Uygulamayı development build olarak çalıştırın (Expo Go desteklemez).');
  await ensureBtPermissions();
  if (!(await B.isBluetoothEnabled())) {
    const ok = await B.requestBluetoothEnabled().catch(() => false);
    if (!ok) throw new Error('Bluetooth kapalı.');
  }
  const devices = await B.getBondedDevices();
  return devices.map((d) => ({ name: d.name, address: d.address }));
}

async function sendBluetooth(address: string, data: string) {
  const B = bt();
  if (!B) throw new Error('Bluetooth modülü yok. Development build gerekli.');
  await ensureBtPermissions();
  let connected = await B.isDeviceConnected(address).catch(() => false);
  if (!connected) {
    await B.connectToDevice(address, { delimiter: '', charset: 'utf-8' } as never);
    connected = true;
  }
  // Büyük fişleri parça parça gönder (bazı modellerde tampon taşmasını önler)
  const CHUNK = 2048;
  for (let i = 0; i < data.length; i += CHUNK) {
    await B.writeToDevice(address, data.slice(i, i + CHUNK), 'utf-8');
  }
}

function sendTcp(host: string, port: number, data: string): Promise<void> {
  const T = tcp();
  if (!T) return Promise.reject(new Error('TCP modülü yok. Development build gerekli.'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.destroy();
      reject(new Error('Yazıcıya bağlanılamadı (zaman aşımı).'));
    }, 8000);
    const client = T.createConnection({ host, port }, () => {
      client.write(data, 'utf8', (err?: Error) => {
        clearTimeout(timer);
        client.destroy();
        if (err) reject(err);
        else resolve();
      });
    });
    client.on('error', (e: Error) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

/** ZPL'i dosya olarak paylaşır (Zebra Printer Setup / Printer Connect uygulamasıyla yazdırmak veya arşiv için) */
export async function shareText(fileName: string, content: string, mimeType = 'text/plain') {
  const f = new File(Paths.cache, fileName);
  if (f.exists) f.delete();
  f.create();
  f.write(content);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(f.uri, { mimeType, dialogTitle: fileName });
  } else {
    throw new Error('Bu cihazda paylaşım desteklenmiyor.');
  }
}

/** Ayarlardaki yazıcıya ZPL gönderir. Yazıcı tanımlı değilse dosya olarak paylaşır. */
export async function printZpl(zpl: string, fileName = 'belge.zpl'): Promise<'printed' | 'shared'> {
  const s = await getSettings();
  if (s.printer_type === 'bt') {
    if (!s.printer_address) throw new Error('Ayarlar > Yazıcı bölümünden Bluetooth yazıcı seçin.');
    await sendBluetooth(s.printer_address, zpl);
    return 'printed';
  }
  if (s.printer_type === 'wifi') {
    if (!s.printer_ip) throw new Error('Ayarlar > Yazıcı bölümünden IP adresi girin.');
    await sendTcp(s.printer_ip, parseInt(s.printer_port, 10) || 9100, zpl);
    return 'printed';
  }
  await shareText(fileName, zpl);
  return 'shared';
}
