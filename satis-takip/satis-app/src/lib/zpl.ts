/**
 * Zebra mobil yazıcılar (ZQ310/320/510/520, iMZ, QLn vb.) için ZPL II çıktı üretimi.
 * 203 dpi: 2" = 384 nokta, 3" = 576 nokta, 4" = 832 nokta.
 * Fiş uzunluğu içeriğe göre dinamik hesaplanır (^LL).
 */
import type { DocumentFull, Collection, Customer } from './repo';
import { payLabel } from './paymethods';
import { amountInWords, dateTimeTr, money, qtyFmt, round2, toAscii } from './format';

export interface ZplOptions {
  paperInches: 2 | 3 | 4;
  ascii: boolean; // Eski firmware: Türkçe karakterleri sadeleştir
}

const WIDTH: Record<number, number> = { 2: 384, 3: 576, 4: 832 };
const MARGIN = 10;

class ZplBuilder {
  private parts: string[] = [];
  y = 20;
  readonly w: number;
  constructor(private opt: ZplOptions) {
    this.w = WIDTH[opt.paperInches] ?? 576;
  }

  private esc(s: string): string {
    let t = this.opt.ascii ? toAscii(s) : s;
    // ^ ve ~ ZPL komut karakterleridir; ^FH ile hex olarak kaçır
    t = t.replace(/_/g, '_5F').replace(/\^/g, '_5E').replace(/~/g, '_7E');
    return t;
  }

  /** Karakter genişliği tahmini (font 0, yükseklik h için ortalama ~0.55h) */
  charsFor(width: number, h: number) {
    return Math.max(4, Math.floor(width / (h * 0.55)));
  }

  text(s: string, opts: { x?: number; h?: number; bold?: boolean; align?: 'L' | 'C' | 'R'; width?: number; advance?: boolean } = {}) {
    const h = opts.h ?? 24;
    const x = opts.x ?? MARGIN;
    const width = opts.width ?? this.w - x - MARGIN;
    const align = opts.align ?? 'L';
    const maxChars = this.charsFor(width, h);
    const str = s.length > maxChars ? s.slice(0, maxChars) : s;
    this.parts.push(`^FO${x},${this.y}^A0N,${h},${h}^FB${width},1,0,${align},0^FH^FD${this.esc(str)}^FS`);
    if (opts.bold) {
      // Kalın efekti: 1 nokta kaydırılmış ikinci baskı (sağa hizalıda sola kaydır ki kenardan taşmasın)
      const bx = align === 'R' ? x - 1 : x + 1;
      this.parts.push(`^FO${bx},${this.y}^A0N,${h},${h}^FB${width},1,0,${align},0^FH^FD${this.esc(str)}^FS`);
    }
    if (opts.advance !== false) this.y += h + 6;
  }

  /** Uzun metni satırlara bölerek yazar */
  wrap(s: string, h = 22, align: 'L' | 'C' | 'R' = 'L') {
    const width = this.w - 2 * MARGIN;
    const max = this.charsFor(width, h);
    const words = s.split(/\s+/);
    let line = '';
    for (const w of words) {
      if ((line + ' ' + w).trim().length > max) {
        if (line) this.text(line, { h, align });
        line = w;
      } else line = (line + ' ' + w).trim();
    }
    if (line) this.text(line, { h, align });
  }

  /** Sol ve sağa hizalı iki kolon */
  pair(left: string, right: string, h = 24, bold = false) {
    const half = Math.floor((this.w - 2 * MARGIN) * 0.55);
    this.text(left, { h, bold, width: half, advance: false });
    this.text(right, { h, bold, x: MARGIN + half, width: this.w - 2 * MARGIN - half, align: 'R' });
  }

  line(thick = 2) {
    this.parts.push(`^FO${MARGIN},${this.y}^GB${this.w - 2 * MARGIN},${thick},${thick}^FS`);
    this.y += thick + 8;
  }

  gap(n = 10) {
    this.y += n;
  }

  qr(data: string, mag = 4) {
    const x = Math.floor(this.w / 2 - mag * 15);
    this.parts.push(`^FO${x},${this.y}^BQN,2,${mag}^FDLA,${data}^FS`);
    this.y += mag * 33 + 10;
  }

  build(copies = 1): string {
    const len = this.y + 60;
    return `^XA^CI28^PW${this.w}^LL${len}^LH0,0^PQ${Math.max(1, copies)}\n${this.parts.join('\n')}\n^XZ`;
  }
}

export interface CompanyInfo {
  company_name: string; company_address: string; company_city: string; company_tax_office: string;
  company_tax_no: string; company_phone: string; company_email: string;
}

function header(b: ZplBuilder, c: CompanyInfo) {
  b.text(c.company_name, { h: 32, bold: true, align: 'C' });
  if (c.company_address) b.wrap(`${c.company_address}${c.company_city ? ' ' + c.company_city : ''}`, 20, 'C');
  if (c.company_tax_office || c.company_tax_no) b.text(`V.D.: ${c.company_tax_office}  VKN: ${c.company_tax_no}`, { h: 20, align: 'C' });
  if (c.company_phone) b.text(`Tel: ${c.company_phone}`, { h: 20, align: 'C' });
  b.line(3);
}

function customerBlock(b: ZplBuilder, cu: Customer) {
  b.text('SAYIN', { h: 20 });
  b.text(cu.name, { h: 24, bold: true });
  if (cu.address) b.wrap(`${cu.address} ${cu.district ?? ''} ${cu.city ?? ''}`.trim(), 20);
  if (cu.tax_no) b.text(`V.D.: ${cu.tax_office ?? ''}  ${cu.tax_no.length === 11 ? 'TCKN' : 'VKN'}: ${cu.tax_no}`, { h: 20 });
  if (cu.phone) b.text(`Tel: ${cu.phone}`, { h: 20 });
}

/** Satır iskontosunu genel iskontodan ayırmak için: satırın payına düşen genel iskonto */
function lineGenDisc(l: { gross: number; discount1: number; discount2: number; net: number }) {
  const afterLine = round2(l.gross * (1 - l.discount1 / 100) * (1 - l.discount2 / 100));
  return round2(afterLine - l.net);
}

export function documentZpl(full: DocumentFull, company: CompanyInfo, opt: ZplOptions, copies = 1): string {
  const { doc, lines, customer, seller, calc } = full;
  const b = new ZplBuilder(opt);
  header(b, company);

  const title = doc.type === 'ORDER'
    ? 'SİPARİŞ FORMU'
    : doc.type === 'RETURN' ? 'İADE FİŞİ'
    : doc.einvoice_profile === 'EARSIVFATURA' ? 'e-ARŞİV FATURA' : 'e-FATURA';
  b.text(title, { h: 34, bold: true, align: 'C' });
  if (doc.status === 'CANCELLED') b.text('*** İPTAL EDİLMİŞTİR ***', { h: 28, bold: true, align: 'C' });
  b.gap(4);
  b.pair('Belge No:', doc.doc_no, 22);
  b.pair('Tarih:', dateTimeTr(doc.date), 22);
  if (seller) b.pair('Satıcı:', seller.name, 22);
  if (doc.einvoice_uuid) {
    b.text('ETTN:', { h: 20 });
    b.text(doc.einvoice_uuid, { h: 18 });
  }
  b.line();
  customerBlock(b, customer);
  b.line();

  // Kalemler
  b.pair('ÜRÜN / MİKTAR x FİYAT', 'TUTAR', 20, true);
  b.line(1);
  for (const l of lines) {
    b.text(l.condition ? `[${l.condition === 'DAMAGED' ? 'BOZUK' : 'SAĞLAM'}] ${l.name}` : l.name, { h: 22, bold: true });
    const disc = [l.discount1, l.discount2].filter((d) => d > 0).map((d) => `%${qtyFmt(d)}`).join('+');
    b.pair(`${qtyFmt(l.qty)} ${l.unit} x ${money(l.unit_price, false)}  KDV%${qtyFmt(l.vat_rate)}`, money(l.net, false), 20);
    if (disc) b.text(`  ${l.condition === 'DAMAGED' ? 'Bozuk farkı' : 'İskonto'} ${disc} (-${money(round2(l.gross - l.net - lineGenDisc(l)), false)})`, { h: 18 });
  }
  b.line();

  b.pair('Brüt Toplam', money(calc.gross_total), 22);
  if (calc.line_discount_total > 0) b.pair('Satır İskontosu', '-' + money(calc.line_discount_total), 22);
  if (calc.general_discount_total > 0) b.pair(`Genel İskonto (%${qtyFmt(calc.general_discount_rate)})`, '-' + money(calc.general_discount_total), 22);
  b.pair('Ara Toplam (KDV Hariç)', money(calc.net_total), 22);
  for (const v of calc.vat_breakdown) b.pair(`KDV %${qtyFmt(v.rate)} (Matrah ${money(v.base, false)})`, money(v.vat), 20);
  b.line(1);
  b.pair(doc.type === 'RETURN' ? 'İADE TOPLAMI' : 'GENEL TOPLAM', money(calc.grand_total), 30, true);
  b.gap(4);
  b.wrap(amountInWords(calc.grand_total), 18);
  if (doc.note) {
    b.line(1);
    b.wrap('Not: ' + doc.note, 20);
  }
  if (doc.einvoice_uuid) {
    b.gap(6);
    b.qr(doc.einvoice_uuid, opt.paperInches === 2 ? 3 : 4);
  }
  b.gap(20);
  b.pair('Teslim Eden', 'Teslim Alan', 20);
  b.gap(60);
  if (doc.type === 'INVOICE') b.text('e-Belge yerine geçen bilgi fişidir.', { h: 18, align: 'C' });
  return b.build(copies);
}

export function collectionZpl(c: Collection, customer: Customer, balanceAfter: number, company: CompanyInfo, opt: ZplOptions, copies = 1): string {
  const b = new ZplBuilder(opt);
  header(b, company);
  b.text('TAHSİLAT MAKBUZU', { h: 34, bold: true, align: 'C' });
  if (c.cancelled) b.text('*** İPTAL EDİLMİŞTİR ***', { h: 28, bold: true, align: 'C' });
  b.gap(4);
  b.pair('Makbuz No:', c.receipt_no, 22);
  b.pair('Tarih:', dateTimeTr(c.date), 22);
  if (c.seller_name) b.pair('Tahsil Eden:', c.seller_name, 22);
  b.line();
  customerBlock(b, customer);
  b.line();
  b.pair('Ödeme Şekli', payLabel(c.method), 24);
  b.pair('TAHSİL EDİLEN', money(c.amount), 32, true);
  b.wrap(amountInWords(c.amount), 18);
  if (c.note) b.wrap('Açıklama: ' + c.note, 20);
  b.line(1);
  b.pair('Kalan Bakiye', money(balanceAfter), 24, true);
  b.gap(20);
  b.pair('Teslim Eden', 'Teslim Alan', 20);
  b.gap(70);
  b.text('Yukarıdaki tutar tarafımızca tahsil edilmiştir.', { h: 18, align: 'C' });
  return b.build(copies);
}

/** Gün sonu / satıcı raporu gibi basit anahtar-değer çıktıları */
export function reportZpl(title: string, subtitle: string, sections: { title?: string; rows: [string, string][] }[], company: CompanyInfo, opt: ZplOptions): string {
  const b = new ZplBuilder(opt);
  header(b, company);
  b.text(title, { h: 32, bold: true, align: 'C' });
  b.text(subtitle, { h: 20, align: 'C' });
  b.line();
  for (const sec of sections) {
    if (sec.title) b.text(sec.title, { h: 24, bold: true });
    for (const [k, v] of sec.rows) b.pair(k, v, 22);
    b.line(1);
  }
  b.gap(40);
  b.pair('Hazırlayan', 'Onay', 20);
  b.gap(60);
  return b.build(1);
}

/** Yazıcı bağlantısını denemek için kısa test etiketi */
export function testZpl(opt: ZplOptions): string {
  const b = new ZplBuilder(opt);
  b.text('YAZICI TESTİ', { h: 34, bold: true, align: 'C' });
  b.text('Türkçe: ç ğ ı İ ö ş ü Ç Ğ Ö Ş Ü', { h: 24, align: 'C' });
  b.text(`Kağıt: ${opt.paperInches}" (${b.w} nokta)`, { h: 22, align: 'C' });
  b.line();
  return b.build(1);
}
