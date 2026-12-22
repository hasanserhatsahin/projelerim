export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function parseNum(s: string | number | null | undefined): number {
  if (typeof s === 'number') return isFinite(s) ? s : 0;
  if (!s) return 0;
  // "1.234,56" veya "1234.56" ikisini de kabul et
  let t = String(s).trim().replace(/\s/g, '');
  if (t.includes(',') && t.includes('.')) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(',', '.');
  const n = parseFloat(t);
  return isFinite(n) ? n : 0;
}

export function money(n: number, withSymbol = true): string {
  const fixed = round2(n).toFixed(2);
  const [int, dec] = fixed.split('.');
  const neg = int.startsWith('-');
  const digits = neg ? int.slice(1) : int;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${grouped},${dec}${withSymbol ? ' ₺' : ''}`;
}

export function qtyFmt(n: number): string {
  return Number.isInteger(n) ? String(n) : round2(n).toFixed(2).replace('.', ',');
}

const pad = (n: number, l = 2) => String(n).padStart(l, '0');

/** ISO (YYYY-MM-DDTHH:mm:ss) yerel saat */
export function nowIso(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function todayStr(d = new Date()): string {
  return nowIso(d).slice(0, 10);
}

export function dateTr(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export function dateTimeTr(iso: string): string {
  return `${dateTr(iso)} ${iso.slice(11, 16)}`;
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return todayStr(dt);
}

export function isValidDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s).getTime());
}

const ONES = ['', 'Bir', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz'];
const TENS = ['', 'On', 'Yirmi', 'Otuz', 'Kırk', 'Elli', 'Altmış', 'Yetmiş', 'Seksen', 'Doksan'];
const SCALES = ['', 'Bin', 'Milyon', 'Milyar', 'Trilyon'];

function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const o = n % 10;
  let s = '';
  if (h > 0) s += (h > 1 ? ONES[h] : '') + 'Yüz';
  s += TENS[t] + ONES[o];
  return s;
}

function intToWords(n: number): string {
  if (n === 0) return 'Sıfır';
  let s = '';
  let i = 0;
  while (n > 0) {
    const chunk = n % 1000;
    if (chunk > 0) {
      // "Bir Bin" değil "Bin"
      const w = i === 1 && chunk === 1 ? '' : threeDigits(chunk);
      s = w + SCALES[i] + s;
    }
    n = Math.floor(n / 1000);
    i++;
  }
  return s;
}

/** 1250.5 -> "YalnızBinİkiYüzElliTürkLirasıElliKuruş" (faturalardaki yazıyla tutar) */
export function amountInWords(amount: number): string {
  const r = round2(Math.abs(amount));
  const lira = Math.floor(r);
  const kurus = Math.round((r - lira) * 100);
  let s = 'Yalnız' + intToWords(lira) + 'TürkLirası';
  if (kurus > 0) s += intToWords(kurus) + 'Kuruş';
  return s;
}

const TR_MAP: Record<string, string> = {
  ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U', '₺': 'TL',
};

export function toAscii(s: string): string {
  return s.replace(/[çÇğĞıİöÖşŞüÜ₺]/g, (c) => TR_MAP[c] ?? c);
}
