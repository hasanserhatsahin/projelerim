import { db } from './db';
import { calcDocument, DocCalc, LineInput } from './calc';
import { nowIso, round2 } from './format';
import { secureStore } from './secure';

// ---------- Tipler ----------
export interface Seller { id: number; name: string; code: string | null; phone: string | null; active: number }
export interface Customer {
  id: number; name: string; tax_no: string | null; tax_office: string | null; address: string | null;
  city: string | null; district: string | null; phone: string | null; email: string | null;
  is_einvoice_user: number; einvoice_alias: string | null; active: number;
  lat: number | null; lng: number | null; location_at: string | null;
}
export interface Product {
  id: number; name: string; code: string | null; barcode: string | null; unit: string; price: number;
  cost: number; vat_rate: number; stock: number; critical_stock: number; active: number;
  /** Bu ürün bozuk iade alındığında uygulanacak fiyat farkı %; null = genel ayar */
  damaged_return_pct: number | null;
}
export interface StockMove { id: number; product_id: number; qty: number; type: string; document_id: number | null; note: string | null; created_at: string; warehouse_id: number | null; warehouse_name?: string | null }
export interface Warehouse { id: number; name: string; note: string | null; active: number; created_at: string }
export type ReturnCondition = 'GOOD' | 'DAMAGED';
export const CONDITION_LABEL: Record<ReturnCondition, string> = { GOOD: 'Sağlam', DAMAGED: 'Bozuk' };
export type DocType = 'ORDER' | 'INVOICE' | 'RETURN';
export type DocStatus = 'OPEN' | 'INVOICED' | 'CANCELLED';
export interface DocumentRow {
  id: number; type: DocType; doc_no: string; customer_id: number; seller_id: number | null; date: string;
  status: DocStatus; gross_total: number; line_discount_total: number; general_discount_rate: number;
  general_discount_total: number; net_total: number; vat_total: number; grand_total: number; note: string | null;
  source_order_id: number | null; einvoice_status: 'NONE' | 'SENT' | 'ERROR'; einvoice_uuid: string | null;
  einvoice_profile: string | null; einvoice_message: string | null; created_at: string;
  customer_name?: string; seller_name?: string;
}
export interface DocumentLine {
  id: number; document_id: number; product_id: number | null; name: string; unit: string; qty: number;
  unit_price: number; discount1: number; discount2: number; vat_rate: number; gross: number;
  discount_total: number; net: number; vat: number; total: number;
  condition: ReturnCondition | null;
}
export interface DocumentFull { doc: DocumentRow; lines: DocumentLine[]; customer: Customer; seller: Seller | null; calc: DocCalc }
export { PAY_METHODS, payLabel } from './paymethods';
export type { PayMethod } from './paymethods';
import type { PayMethod } from './paymethods';
export interface Collection {
  id: number; receipt_no: string; customer_id: number; seller_id: number | null; document_id: number | null;
  date: string; amount: number; method: PayMethod; note: string | null; cancelled: number; created_at: string;
  customer_name?: string; seller_name?: string;
}

// ---------- Ayarlar ----------
export const DEFAULT_SETTINGS: Record<string, string> = {
  company_name: 'FİRMA ADI',
  company_address: '',
  company_city: '',
  company_tax_office: '',
  company_tax_no: '',
  company_phone: '',
  company_email: '',
  invoice_prefix: 'FTR',
  earsiv_prefix: 'EAR',
  order_prefix: 'SIP',
  receipt_prefix: 'THS',
  active_seller_id: '1',
  allow_negative_stock: '0',
  printer_type: 'none',
  printer_address: '',
  printer_name: '',
  printer_ip: '',
  printer_port: '9100',
  paper_width: '3',
  printer_ascii: '0',
  print_copies: '1',
  einvoice_provider: 'mock',
  einvoice_endpoint: '',
  einvoice_username: '',
  einvoice_password: '',
  einvoice_token: '',
  admin_pin: '',
  return_prefix: 'IAD',
  damaged_return_pct: '0',
  sales_warehouse_id: '',
  good_return_warehouse_id: '',
  damaged_return_warehouse_id: '',
  max_discount_pct: '',
};

/** Hassas ayarlar veritabanında değil, cihazın şifreli deposunda (Keychain / Keystore) tutulur */
export const SECRET_KEYS = ['einvoice_password', 'einvoice_token', 'admin_pin'];

export async function getSettings(): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value ?? '';
  for (const k of SECRET_KEYS) {
    const legacy = rows.find((r) => r.key === k);
    if (legacy) {
      // Eski sürümden kalan düz metin değeri şifreli depoya taşı
      if (legacy.value) await secureStore.set(k, legacy.value);
      await db.runAsync('DELETE FROM settings WHERE key = ?', k);
    }
    s[k] = (await secureStore.get(k)) ?? '';
  }
  return s;
}

export async function saveSettings(values: Record<string, string>) {
  for (const k of SECRET_KEYS) if (k in values) await secureStore.set(k, values[k] ?? '');
  await db.withTransactionAsync(async () => {
    for (const [k, v] of Object.entries(values)) {
      if (SECRET_KEYS.includes(k) || k.startsWith('seq_')) continue;
      await db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
    }
  });
}

/** GİB formatı: 3 harf seri + yıl + 9 haneli sıra no (ör. FTR2026000000001) */
async function nextNumber(prefix: string, dateIso: string): Promise<string> {
  const year = dateIso.slice(0, 4);
  const key = `seq_${prefix}${year}`;
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  const next = (parseInt(row?.value ?? '0', 10) || 0) + 1;
  await db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(next));
  return `${prefix.toUpperCase().padEnd(3, 'X').slice(0, 3)}${year}${String(next).padStart(9, '0')}`;
}

// ---------- Satıcılar ----------
export const listSellers = (onlyActive = false) =>
  db.getAllAsync<Seller>(`SELECT * FROM sellers ${onlyActive ? 'WHERE active = 1' : ''} ORDER BY name`);
export const getSeller = (id: number) => db.getFirstAsync<Seller>('SELECT * FROM sellers WHERE id = ?', id);
export async function saveSeller(s: Partial<Seller> & { name: string }) {
  if (s.id) {
    await db.runAsync('UPDATE sellers SET name=?, code=?, phone=?, active=? WHERE id=?', s.name, s.code ?? null, s.phone ?? null, s.active ?? 1, s.id);
    return s.id;
  }
  const r = await db.runAsync('INSERT INTO sellers (name, code, phone) VALUES (?, ?, ?)', s.name, s.code ?? null, s.phone ?? null);
  return r.lastInsertRowId;
}

// ---------- Müşteriler ----------
/** Müşteri bakiyesi = faturalar − iadeler − tahsilatlar (iptal edilenler hariç) */
const BALANCE_SQL = (alias: string) => `
  COALESCE((SELECT SUM(CASE d.type WHEN 'INVOICE' THEN d.grand_total WHEN 'RETURN' THEN -d.grand_total ELSE 0 END)
    FROM documents d WHERE d.customer_id=${alias}.id AND d.status!='CANCELLED'),0)
  - COALESCE((SELECT SUM(k.amount) FROM collections k WHERE k.customer_id=${alias}.id AND k.cancelled=0),0)`;
export function listCustomers(search = '') {
  const q = `%${search.trim()}%`;
  return db.getAllAsync<Customer & { balance: number }>(
    `SELECT c.*, ${BALANCE_SQL('c')} AS balance
     FROM customers c WHERE c.active=1 AND (c.name LIKE ? OR IFNULL(c.tax_no,'') LIKE ? OR IFNULL(c.phone,'') LIKE ?)
     ORDER BY c.name LIMIT 300`,
    q, q, q,
  );
}
export const getCustomer = (id: number) => db.getFirstAsync<Customer>('SELECT * FROM customers WHERE id = ?', id);
export async function customerBalance(id: number): Promise<number> {
  const r = await db.getFirstAsync<{ b: number }>(
    `SELECT ${BALANCE_SQL('c')} AS b FROM customers c WHERE c.id = ?`,
    id,
  );
  return round2(r?.b ?? 0);
}
export async function saveCustomer(c: Partial<Customer> & { name: string }) {
  const vals = [c.name, c.tax_no ?? null, c.tax_office ?? null, c.address ?? null, c.city ?? null, c.district ?? null,
    c.phone ?? null, c.email ?? null, c.is_einvoice_user ?? 0, c.einvoice_alias ?? null];
  if (c.id) {
    await db.runAsync(
      'UPDATE customers SET name=?, tax_no=?, tax_office=?, address=?, city=?, district=?, phone=?, email=?, is_einvoice_user=?, einvoice_alias=? WHERE id=?',
      ...vals, c.id,
    );
    return c.id;
  }
  const r = await db.runAsync(
    'INSERT INTO customers (name, tax_no, tax_office, address, city, district, phone, email, is_einvoice_user, einvoice_alias) VALUES (?,?,?,?,?,?,?,?,?,?)',
    ...vals,
  );
  return r.lastInsertRowId;
}
export const deactivateCustomer = (id: number) => db.runAsync('UPDATE customers SET active=0 WHERE id=?', id);

// ---------- Ürünler & Stok ----------
export function listProducts(search = '') {
  const q = `%${search.trim()}%`;
  return db.getAllAsync<Product>(
    `SELECT * FROM products WHERE active=1 AND (name LIKE ? OR IFNULL(code,'') LIKE ? OR IFNULL(barcode,'') LIKE ?) ORDER BY name LIMIT 500`,
    q, q, q,
  );
}
export const getProduct = (id: number) => db.getFirstAsync<Product>('SELECT * FROM products WHERE id = ?', id);
export async function saveProduct(p: Partial<Product> & { name: string }, initialStock = 0) {
  if (p.id) {
    await db.runAsync(
      'UPDATE products SET name=?, code=?, barcode=?, unit=?, price=?, cost=?, vat_rate=?, critical_stock=?, damaged_return_pct=? WHERE id=?',
      p.name, p.code ?? null, p.barcode ?? null, p.unit ?? 'ADET', p.price ?? 0, p.cost ?? 0, p.vat_rate ?? 20, p.critical_stock ?? 0,
      p.damaged_return_pct ?? null, p.id,
    );
    return p.id;
  }
  const r = await db.runAsync(
    'INSERT INTO products (name, code, barcode, unit, price, cost, vat_rate, critical_stock, damaged_return_pct, stock) VALUES (?,?,?,?,?,?,?,?,?,0)',
    p.name, p.code ?? null, p.barcode ?? null, p.unit ?? 'ADET', p.price ?? 0, p.cost ?? 0, p.vat_rate ?? 20, p.critical_stock ?? 0,
    p.damaged_return_pct ?? null,
  );
  const id = r.lastInsertRowId;
  if (initialStock) await moveStock(id, initialStock, 'ACILIS', null, 'Açılış stoğu');
  return id;
}
export const deactivateProduct = (id: number) => db.runAsync('UPDATE products SET active=0 WHERE id=?', id);

export const STOCK_TYPES: Record<string, string> = {
  ACILIS: 'Açılış', GIRIS: 'Giriş', CIKIS: 'Çıkış', SATIS: 'Satış', IPTAL: 'İptal', SAYIM: 'Sayım Farkı', IADE: 'İade',
  TRANSFER_CIKIS: 'Transfer (çıkış)', TRANSFER_GIRIS: 'Transfer (giriş)',
};

// ---------- Depolar ----------
export const listWarehouses = (onlyActive = false) =>
  db.getAllAsync<Warehouse>(`SELECT * FROM warehouses ${onlyActive ? 'WHERE active = 1' : ''} ORDER BY id`);
export const getWarehouse = (id: number) => db.getFirstAsync<Warehouse>('SELECT * FROM warehouses WHERE id = ?', id);
export async function saveWarehouse(w: { id?: number; name: string; note?: string | null; active?: number }) {
  const name = w.name.trim();
  if (!name) throw new Error('Depo adı boş olamaz.');
  if (w.id) {
    if (w.active === 0) {
      const roles = await warehouseRoles();
      if ([roles.sales, roles.goodReturn, roles.damagedReturn].includes(w.id)) {
        throw new Error('Satış veya iade deposu olarak seçili depo pasif yapılamaz. Önce başka bir depo seçin.');
      }
    }
    await db.runAsync('UPDATE warehouses SET name=?, note=?, active=? WHERE id=?', name, w.note ?? null, w.active ?? 1, w.id);
    return w.id;
  }
  return (await db.runAsync('INSERT INTO warehouses (name, note, created_at) VALUES (?, ?, ?)', name, w.note ?? null, nowIso())).lastInsertRowId;
}

/** Satışın düştüğü depo ve iadelerin girdiği depolar (şirket yöneticisi seçer) */
export async function warehouseRoles() {
  const s = await getSettings();
  const all = await listWarehouses(true);
  const pick = (v: string, fallback: number) => (all.some((w) => w.id === Number(v)) ? Number(v) : fallback);
  const first = all[0]?.id ?? 0;
  return {
    sales: pick(s.sales_warehouse_id, first),
    goodReturn: pick(s.good_return_warehouse_id, first),
    damagedReturn: pick(s.damaged_return_warehouse_id, first),
  };
}

export interface WarehouseSummary extends Warehouse { product_count: number; total_qty: number; cost_value: number; sale_value: number }
export const listWarehouseSummaries = () =>
  db.getAllAsync<WarehouseSummary>(
    `SELECT w.*,
      (SELECT COUNT(*) FROM product_stock ps JOIN products p ON p.id=ps.product_id WHERE ps.warehouse_id=w.id AND p.active=1 AND ps.qty != 0) product_count,
      COALESCE((SELECT SUM(ps.qty) FROM product_stock ps JOIN products p ON p.id=ps.product_id WHERE ps.warehouse_id=w.id AND p.active=1),0) total_qty,
      COALESCE((SELECT SUM(MAX(ps.qty,0) * p.cost) FROM product_stock ps JOIN products p ON p.id=ps.product_id WHERE ps.warehouse_id=w.id AND p.active=1),0) cost_value,
      COALESCE((SELECT SUM(MAX(ps.qty,0) * p.price) FROM product_stock ps JOIN products p ON p.id=ps.product_id WHERE ps.warehouse_id=w.id AND p.active=1),0) sale_value
     FROM warehouses w ORDER BY w.active DESC, w.id`);

/** Bir depodaki ürünler ve miktarları */
export const listWarehouseStock = (warehouseId: number) =>
  db.getAllAsync<Product & { wh_qty: number }>(
    `SELECT p.*, ps.qty AS wh_qty FROM product_stock ps JOIN products p ON p.id = ps.product_id
     WHERE ps.warehouse_id = ? AND p.active = 1 AND ps.qty != 0 ORDER BY p.name`, warehouseId);

/** Bir ürünün depolara göre stoğu */
export const productStockByWarehouse = (productId: number) =>
  db.getAllAsync<{ warehouse_id: number; name: string; active: number; qty: number }>(
    `SELECT w.id AS warehouse_id, w.name, w.active, COALESCE(ps.qty, 0) AS qty FROM warehouses w
     LEFT JOIN product_stock ps ON ps.warehouse_id = w.id AND ps.product_id = ?
     WHERE w.active = 1 OR COALESCE(ps.qty, 0) != 0 ORDER BY w.id`, productId);

export async function stockIn(productId: number, warehouseId: number): Promise<number> {
  const r = await db.getFirstAsync<{ qty: number }>('SELECT qty FROM product_stock WHERE product_id=? AND warehouse_id=?', productId, warehouseId);
  return r?.qty ?? 0;
}

/**
 * Stok hareketi. Depo verilmezse satış deposu kullanılır.
 * products.stock tüm depoların toplamıdır; product_stock depo bazlı miktarı tutar.
 */
export async function moveStock(productId: number, qty: number, type: string, documentId: number | null, note: string | null, warehouseId?: number) {
  const wh = warehouseId ?? (await warehouseRoles()).sales;
  if (!wh) throw new Error('Tanımlı depo yok. Önce bir depo açın.');
  await db.runAsync('UPDATE products SET stock = stock + ? WHERE id = ?', qty, productId);
  await db.runAsync(
    `INSERT INTO product_stock (product_id, warehouse_id, qty) VALUES (?, ?, ?)
     ON CONFLICT(product_id, warehouse_id) DO UPDATE SET qty = qty + excluded.qty`, productId, wh, qty);
  await db.runAsync(
    'INSERT INTO stock_moves (product_id, qty, type, document_id, note, created_at, warehouse_id) VALUES (?,?,?,?,?,?,?)',
    productId, qty, type, documentId, note, nowIso(), wh,
  );
}

/** Depolar arası transfer */
export async function transferStock(productId: number, fromWh: number, toWh: number, qty: number, note: string | null) {
  if (fromWh === toWh) throw new Error('Çıkış ve giriş deposu aynı olamaz.');
  if (!(qty > 0)) throw new Error('Transfer miktarı sıfırdan büyük olmalı.');
  const s = await getSettings();
  if (s.allow_negative_stock !== '1' && (await stockIn(productId, fromWh)) < qty) throw new Error('Çıkış deposunda yeterli stok yok.');
  await db.withTransactionAsync(async () => {
    await moveStock(productId, -qty, 'TRANSFER_CIKIS', null, note, fromWh);
    await moveStock(productId, qty, 'TRANSFER_GIRIS', null, note, toWh);
  });
}

/** Sayım: seçilen depodaki stoğu verilen değere eşitler, farkı hareket olarak yazar */
export async function setStockCount(productId: number, counted: number, note: string | null, warehouseId?: number) {
  const wh = warehouseId ?? (await warehouseRoles()).sales;
  const diff = round2(counted - (await stockIn(productId, wh)));
  if (diff !== 0) await moveStock(productId, diff, 'SAYIM', null, note, wh);
}

export const listStockMoves = (productId: number) =>
  db.getAllAsync<StockMove>(
    `SELECT m.*, w.name AS warehouse_name FROM stock_moves m LEFT JOIN warehouses w ON w.id = m.warehouse_id
     WHERE m.product_id=? ORDER BY m.id DESC LIMIT 200`, productId);

// ---------- Belgeler (Sipariş / Fatura) ----------
export interface NewDocument {
  type: DocType;
  customer_id: number;
  seller_id: number | null;
  date: string; // ISO
  general_discount_rate: number;
  note: string | null;
  lines: LineInput[];
  source_order_id?: number | null;
}

async function checkStock(lines: LineInput[]) {
  const s = await getSettings();
  if (s.allow_negative_stock === '1') return;
  const need = new Map<number, number>();
  for (const l of lines) if (l.product_id) need.set(l.product_id, (need.get(l.product_id) ?? 0) + l.qty);
  const wh = (await warehouseRoles()).sales;
  const whName = (await getWarehouse(wh))?.name ?? 'satış deposu';
  for (const [pid, q] of need) {
    const p = await getProduct(pid);
    const have = await stockIn(pid, wh);
    if (p && have < q) throw new Error(`Yetersiz stok: ${p.name} (${whName}: ${have}, istenen ${q})`);
  }
}

export async function createDocument(input: NewDocument): Promise<number> {
  if (!input.lines.length) throw new Error('Belgede en az bir satır olmalı.');
  if (input.lines.some((l) => !(l.qty > 0))) throw new Error('Miktarlar sıfırdan büyük olmalı.');
  const calc = calcDocument(input.lines, input.general_discount_rate);
  const customer = await getCustomer(input.customer_id);
  if (!customer) throw new Error('Müşteri bulunamadı.');
  const s = await getSettings();
  if (input.type === 'RETURN') throw new Error('İadeler createReturn ile oluşturulur.');
  if (input.type === 'INVOICE') await checkStock(input.lines);

  let docId = 0;
  await db.withTransactionAsync(async () => {
    const prefix = input.type === 'ORDER' ? s.order_prefix : customer.is_einvoice_user ? s.invoice_prefix : s.earsiv_prefix;
    const docNo = await nextNumber(prefix, input.date);
    const r = await db.runAsync(
      `INSERT INTO documents (type, doc_no, customer_id, seller_id, date, status, gross_total, line_discount_total,
        general_discount_rate, general_discount_total, net_total, vat_total, grand_total, note, source_order_id,
        einvoice_profile, created_at) VALUES (?,?,?,?,?,'OPEN',?,?,?,?,?,?,?,?,?,?,?)`,
      input.type, docNo, input.customer_id, input.seller_id, input.date, calc.gross_total, calc.line_discount_total,
      calc.general_discount_rate, calc.general_discount_total, calc.net_total, calc.vat_total, calc.grand_total,
      input.note, input.source_order_id ?? null,
      input.type === 'INVOICE' ? (customer.is_einvoice_user ? 'TICARIFATURA' : 'EARSIVFATURA') : null, nowIso(),
    );
    docId = r.lastInsertRowId;
    for (const l of calc.lines) {
      await db.runAsync(
        `INSERT INTO document_lines (document_id, product_id, name, unit, qty, unit_price, discount1, discount2, vat_rate,
          gross, discount_total, net, vat, total) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        docId, l.product_id, l.name, l.unit, l.qty, l.unit_price, l.discount1, l.discount2, l.vat_rate,
        l.gross, l.discount_total, l.net, l.vat, l.total,
      );
      if (input.type === 'INVOICE' && l.product_id) await moveStock(l.product_id, -l.qty, 'SATIS', docId, docNo);
    }
    if (input.source_order_id) {
      await db.runAsync("UPDATE documents SET status='INVOICED' WHERE id=?", input.source_order_id);
    }
  });
  return docId;
}

// ---------- İadeler ----------
export interface NewReturnLine { product_id: number; name: string; unit: string; qty: number; unit_price: number; vat_rate: number; condition: ReturnCondition }
export interface NewReturn {
  customer_id: number;
  seller_id: number | null;
  date: string;
  note: string | null;
  lines: NewReturnLine[];
}

const clampPct = (v: number) => (isFinite(v) ? Math.min(100, Math.max(0, v)) : 0);

/** Genel bozuk iade fiyat farkı % (ürüne özel oran girilmemişse kullanılır; yalnızca şirket yöneticisi ayarlar) */
export async function damagedReturnPct(): Promise<number> {
  return clampPct(Number(String((await getSettings()).damaged_return_pct).replace(',', '.')));
}

/** Bir ürün için geçerli bozuk iade farkı: ürüne özel oran varsa o, yoksa genel oran */
export function effectiveDamagedPct(product: { damaged_return_pct: number | null } | null | undefined, generalPct: number): number {
  return product?.damaged_return_pct != null ? clampPct(product.damaged_return_pct) : generalPct;
}

/**
 * İade belgesi: sağlam satırlar ürün fiyatından (farksız), bozuk satırlar yöneticinin belirlediği
 * yüzde kadar düşük fiyattan alınır. Tutar müşterinin bakiyesinden düşer, ürünler iade depolarına girer.
 */
export async function createReturn(input: NewReturn): Promise<number> {
  if (!input.lines.length) throw new Error('İadede en az bir ürün olmalı.');
  if (input.lines.some((l) => !(l.qty > 0))) throw new Error('Miktarlar sıfırdan büyük olmalı.');
  const customer = await getCustomer(input.customer_id);
  if (!customer) throw new Error('Müşteri bulunamadı.');
  const generalPct = await damagedReturnPct();
  const roles = await warehouseRoles();
  if (!roles.goodReturn || !roles.damagedReturn) throw new Error('İade depoları tanımlı değil. Depolar ekranından seçin.');
  // Fark oranı iade anında seçilmez: ürün kartındaki oran (yoksa genel oran) uygulanır
  const lineInputs: LineInput[] = [];
  for (const l of input.lines) {
    const pct = l.condition === 'DAMAGED' ? effectiveDamagedPct(await getProduct(l.product_id), generalPct) : 0;
    lineInputs.push({
      product_id: l.product_id, name: l.name, unit: l.unit, qty: l.qty, unit_price: l.unit_price,
      discount1: pct, discount2: 0, vat_rate: l.vat_rate,
    });
  }
  const calc = calcDocument(lineInputs, 0);
  const s = await getSettings();
  let docId = 0;
  await db.withTransactionAsync(async () => {
    const docNo = await nextNumber(s.return_prefix || 'IAD', input.date);
    const r = await db.runAsync(
      `INSERT INTO documents (type, doc_no, customer_id, seller_id, date, status, gross_total, line_discount_total,
        general_discount_rate, general_discount_total, net_total, vat_total, grand_total, note, created_at)
       VALUES ('RETURN',?,?,?,?,'OPEN',?,?,0,0,?,?,?,?,?)`,
      docNo, input.customer_id, input.seller_id, input.date, calc.gross_total, calc.line_discount_total,
      calc.net_total, calc.vat_total, calc.grand_total, input.note, nowIso(),
    );
    docId = r.lastInsertRowId;
    for (let i = 0; i < calc.lines.length; i++) {
      const l = calc.lines[i];
      const cond = input.lines[i].condition;
      await db.runAsync(
        `INSERT INTO document_lines (document_id, product_id, name, unit, qty, unit_price, discount1, discount2, vat_rate,
          gross, discount_total, net, vat, total, condition) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        docId, l.product_id, l.name, l.unit, l.qty, l.unit_price, l.discount1, 0, l.vat_rate,
        l.gross, l.discount_total, l.net, l.vat, l.total, cond,
      );
      await moveStock(l.product_id!, l.qty, 'IADE', docId, `${docNo} (${CONDITION_LABEL[cond]})`,
        cond === 'GOOD' ? roles.goodReturn : roles.damagedReturn);
    }
  });
  return docId;
}

export async function getDocument(id: number): Promise<DocumentFull | null> {
  const doc = await db.getFirstAsync<DocumentRow>('SELECT * FROM documents WHERE id = ?', id);
  if (!doc) return null;
  const lines = await db.getAllAsync<DocumentLine>('SELECT * FROM document_lines WHERE document_id=? ORDER BY id', id);
  const customer = (await getCustomer(doc.customer_id))!;
  const seller = doc.seller_id ? await getSeller(doc.seller_id) : null;
  const calc = calcDocument(lines, doc.general_discount_rate);
  return { doc, lines, customer, seller, calc };
}

export interface DocFilter { type?: DocType; from?: string; to?: string; search?: string; sellerId?: number; customerId?: number }
export function listDocuments(f: DocFilter) {
  const where: string[] = ['1=1'];
  const params: (string | number)[] = [];
  if (f.type) { where.push('d.type = ?'); params.push(f.type); }
  if (f.from) { where.push('substr(d.date,1,10) >= ?'); params.push(f.from); }
  if (f.to) { where.push('substr(d.date,1,10) <= ?'); params.push(f.to); }
  if (f.sellerId) { where.push('d.seller_id = ?'); params.push(f.sellerId); }
  if (f.customerId) { where.push('d.customer_id = ?'); params.push(f.customerId); }
  if (f.search) { where.push('(c.name LIKE ? OR d.doc_no LIKE ?)'); params.push(`%${f.search}%`, `%${f.search}%`); }
  return db.getAllAsync<DocumentRow>(
    `SELECT d.*, c.name AS customer_name, s.name AS seller_name FROM documents d
     JOIN customers c ON c.id = d.customer_id LEFT JOIN sellers s ON s.id = d.seller_id
     WHERE ${where.join(' AND ')} ORDER BY d.date DESC, d.id DESC LIMIT 500`,
    ...params,
  );
}

/** Siparişi faturaya dönüştürür (stok düşer, sipariş FATURALANDI olur) */
export async function convertOrderToInvoice(orderId: number, sellerId: number | null): Promise<number> {
  const full = await getDocument(orderId);
  if (!full) throw new Error('Sipariş bulunamadı.');
  if (full.doc.type !== 'ORDER') throw new Error('Bu belge sipariş değil.');
  if (full.doc.status !== 'OPEN') throw new Error('Sipariş zaten faturalanmış ya da iptal edilmiş.');
  return createDocument({
    type: 'INVOICE',
    customer_id: full.doc.customer_id,
    seller_id: full.doc.seller_id ?? sellerId,
    date: nowIso(),
    general_discount_rate: full.doc.general_discount_rate,
    note: full.doc.note,
    source_order_id: orderId,
    lines: full.lines.map((l) => ({
      product_id: l.product_id, name: l.name, unit: l.unit, qty: l.qty, unit_price: l.unit_price,
      discount1: l.discount1, discount2: l.discount2, vat_rate: l.vat_rate,
    })),
  });
}

export async function cancelDocument(id: number) {
  const full = await getDocument(id);
  if (!full) throw new Error('Belge bulunamadı.');
  const { doc } = full;
  if (doc.status === 'CANCELLED') return;
  if (doc.type === 'ORDER' && doc.status === 'INVOICED') {
    throw new Error('Bu sipariş faturalanmış. Önce faturayı iptal edin.');
  }
  if (doc.type === 'INVOICE' && doc.einvoice_status === 'SENT') {
    throw new Error('GİB\'e gönderilmiş fatura iptal edilemez. e-Arşiv için entegratör portalından iptal edin, e-Faturada iade faturası düzenleyin.');
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync("UPDATE documents SET status='CANCELLED' WHERE id=?", id);
    if (doc.type === 'INVOICE' && doc.einvoice_status === 'NONE') {
      // Hiç gönderilmemiş, serinin SON numaralı faturasıysa sayacı geri al: fatura serisinde boşluk kalmaz.
      // İptal edilen kaydın numarası "İ-" ile işaretlenir ki yeni faturayla karışmasın.
      const m = /^([A-Z]{3})(\d{4})(\d{9})$/.exec(doc.doc_no);
      if (m) {
        const key = `seq_${m[1]}${m[2]}`;
        const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
        if (row && parseInt(row.value, 10) === parseInt(m[3], 10)) {
          await db.runAsync('UPDATE settings SET value = ? WHERE key = ?', String(parseInt(m[3], 10) - 1), key);
          await db.runAsync('UPDATE documents SET doc_no = ? WHERE id = ?', 'İ-' + doc.doc_no, id);
        }
      }
    }
    if (doc.type === 'INVOICE' || doc.type === 'RETURN') {
      // Belgenin yaptığı stok hareketleri, yapıldıkları depolarda aynen geri alınır
      const moves = await db.getAllAsync<{ product_id: number; qty: number; warehouse_id: number | null }>(
        "SELECT product_id, qty, warehouse_id FROM stock_moves WHERE document_id = ? AND type IN ('SATIS','IADE')", id);
      for (const m of moves) await moveStock(m.product_id, -m.qty, 'IPTAL', id, doc.doc_no, m.warehouse_id ?? undefined);
      if (doc.type === 'INVOICE' && doc.source_order_id) await db.runAsync("UPDATE documents SET status='OPEN' WHERE id=?", doc.source_order_id);
    }
  });
}

export const setEInvoiceResult = (id: number, status: 'SENT' | 'ERROR', uuid: string | null, message: string | null, docNo?: string | null) =>
  db.runAsync(
    'UPDATE documents SET einvoice_status=?, einvoice_uuid=COALESCE(?, einvoice_uuid), einvoice_message=?, doc_no=COALESCE(?, doc_no) WHERE id=?',
    status, uuid, message, docNo ?? null, id,
  );

export const setEInvoiceUuid = (id: number, uuid: string) =>
  db.runAsync('UPDATE documents SET einvoice_uuid=? WHERE id=? AND einvoice_uuid IS NULL', uuid, id);

// ---------- Tahsilatlar ----------
export async function createCollection(c: { customer_id: number; seller_id: number | null; document_id?: number | null; date: string; amount: number; method: PayMethod; note: string | null }) {
  if (!(c.amount > 0)) throw new Error('Tutar sıfırdan büyük olmalı.');
  const s = await getSettings();
  let id = 0;
  await db.withTransactionAsync(async () => {
    const no = await nextNumber(s.receipt_prefix, c.date);
    const r = await db.runAsync(
      'INSERT INTO collections (receipt_no, customer_id, seller_id, document_id, date, amount, method, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      no, c.customer_id, c.seller_id, c.document_id ?? null, c.date, round2(c.amount), c.method, c.note, nowIso(),
    );
    id = r.lastInsertRowId;
  });
  return id;
}
export const getCollection = (id: number) =>
  db.getFirstAsync<Collection>(
    `SELECT k.*, c.name AS customer_name, s.name AS seller_name FROM collections k
     JOIN customers c ON c.id=k.customer_id LEFT JOIN sellers s ON s.id=k.seller_id WHERE k.id=?`, id);
export function listCollections(f: { from?: string; to?: string; customerId?: number; sellerId?: number }) {
  const where = ['1=1'];
  const params: (string | number)[] = [];
  if (f.from) { where.push('substr(k.date,1,10) >= ?'); params.push(f.from); }
  if (f.to) { where.push('substr(k.date,1,10) <= ?'); params.push(f.to); }
  if (f.customerId) { where.push('k.customer_id = ?'); params.push(f.customerId); }
  if (f.sellerId) { where.push('k.seller_id = ?'); params.push(f.sellerId); }
  return db.getAllAsync<Collection>(
    `SELECT k.*, c.name AS customer_name, s.name AS seller_name FROM collections k
     JOIN customers c ON c.id=k.customer_id LEFT JOIN sellers s ON s.id=k.seller_id
     WHERE ${where.join(' AND ')} ORDER BY k.date DESC, k.id DESC LIMIT 500`, ...params);
}
export const cancelCollection = (id: number) => db.runAsync('UPDATE collections SET cancelled=1 WHERE id=?', id);

// ---------- Raporlar ----------
export interface Summary { invoice_count: number; net: number; vat: number; gross: number; discount: number; collected: number; order_count: number; order_total: number; cost: number; return_count: number; return_total: number }

export async function reportSummary(from: string, to: string, sellerId?: number): Promise<Summary> {
  const sf = sellerId ? ' AND d.seller_id = ' + Number(sellerId) : '';
  const kf = sellerId ? ' AND seller_id = ' + Number(sellerId) : '';
  const inv = await db.getFirstAsync<{ c: number; net: number; vat: number; gross: number; disc: number }>(
    `SELECT COUNT(*) c, COALESCE(SUM(net_total),0) net, COALESCE(SUM(vat_total),0) vat, COALESCE(SUM(grand_total),0) gross,
      COALESCE(SUM(line_discount_total + general_discount_total),0) disc
     FROM documents d WHERE type='INVOICE' AND status!='CANCELLED' AND substr(date,1,10) BETWEEN ? AND ?${sf}`, from, to);
  const ord = await db.getFirstAsync<{ c: number; t: number }>(
    `SELECT COUNT(*) c, COALESCE(SUM(grand_total),0) t FROM documents d WHERE type='ORDER' AND status!='CANCELLED' AND substr(date,1,10) BETWEEN ? AND ?${sf}`, from, to);
  const col = await db.getFirstAsync<{ t: number }>(
    `SELECT COALESCE(SUM(amount),0) t FROM collections WHERE cancelled=0 AND substr(date,1,10) BETWEEN ? AND ?${kf}`, from, to);
  const cost = await db.getFirstAsync<{ t: number }>(
    `SELECT COALESCE(SUM(l.qty * p.cost),0) t FROM document_lines l JOIN documents d ON d.id=l.document_id
     JOIN products p ON p.id=l.product_id WHERE d.type='INVOICE' AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ? AND ?${sf}`, from, to);
  const ret = await db.getFirstAsync<{ c: number; t: number }>(
    `SELECT COUNT(*) c, COALESCE(SUM(grand_total),0) t FROM documents d WHERE type='RETURN' AND status!='CANCELLED' AND substr(date,1,10) BETWEEN ? AND ?${sf}`, from, to);
  return {
    invoice_count: inv?.c ?? 0, net: round2(inv?.net ?? 0), vat: round2(inv?.vat ?? 0), gross: round2(inv?.gross ?? 0),
    discount: round2(inv?.disc ?? 0), collected: round2(col?.t ?? 0), order_count: ord?.c ?? 0, order_total: round2(ord?.t ?? 0),
    cost: round2(cost?.t ?? 0),
    return_count: ret?.c ?? 0, return_total: round2(ret?.t ?? 0),
  };
}

export interface SellerReportRow { seller_id: number; seller_name: string; invoice_count: number; net: number; gross: number; discount: number; collected: number; order_count: number; customer_count: number; return_total: number }
export async function reportBySeller(from: string, to: string): Promise<SellerReportRow[]> {
  return db.getAllAsync<SellerReportRow>(
    `SELECT s.id seller_id, s.name seller_name,
      (SELECT COUNT(*) FROM documents d WHERE d.seller_id=s.id AND d.type='INVOICE' AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ?1 AND ?2) invoice_count,
      (SELECT COALESCE(SUM(net_total),0) FROM documents d WHERE d.seller_id=s.id AND d.type='INVOICE' AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ?1 AND ?2) net,
      (SELECT COALESCE(SUM(grand_total),0) FROM documents d WHERE d.seller_id=s.id AND d.type='INVOICE' AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ?1 AND ?2) gross,
      (SELECT COALESCE(SUM(line_discount_total+general_discount_total),0) FROM documents d WHERE d.seller_id=s.id AND d.type='INVOICE' AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ?1 AND ?2) discount,
      (SELECT COALESCE(SUM(amount),0) FROM collections k WHERE k.seller_id=s.id AND k.cancelled=0 AND substr(k.date,1,10) BETWEEN ?1 AND ?2) collected,
      (SELECT COUNT(*) FROM documents d WHERE d.seller_id=s.id AND d.type='ORDER' AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ?1 AND ?2) order_count,
      (SELECT COUNT(DISTINCT customer_id) FROM documents d WHERE d.seller_id=s.id AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ?1 AND ?2) customer_count,
      (SELECT COALESCE(SUM(grand_total),0) FROM documents d WHERE d.seller_id=s.id AND d.type='RETURN' AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ?1 AND ?2) return_total
     FROM sellers s ORDER BY gross DESC`,
    from, to,
  );
}

export interface ProductReportRow { product_id: number; name: string; unit: string; qty: number; net: number; gross: number; cost: number }
export function reportByProduct(from: string, to: string, sellerId?: number) {
  const sf = sellerId ? ' AND d.seller_id = ' + Number(sellerId) : '';
  return db.getAllAsync<ProductReportRow>(
    `SELECT l.product_id, l.name, l.unit, SUM(l.qty) qty, SUM(l.net) net, SUM(l.total) gross,
      SUM(l.qty * COALESCE(p.cost,0)) cost
     FROM document_lines l JOIN documents d ON d.id=l.document_id LEFT JOIN products p ON p.id=l.product_id
     WHERE d.type='INVOICE' AND d.status!='CANCELLED' AND substr(d.date,1,10) BETWEEN ? AND ?${sf}
     GROUP BY l.product_id, l.name, l.unit ORDER BY net DESC LIMIT 200`, from, to);
}

export function reportByDay(from: string, to: string, sellerId?: number) {
  const sf = sellerId ? ' AND seller_id = ' + Number(sellerId) : '';
  return db.getAllAsync<{ day: string; count: number; net: number; gross: number }>(
    `SELECT substr(date,1,10) day, COUNT(*) count, SUM(net_total) net, SUM(grand_total) gross FROM documents
     WHERE type='INVOICE' AND status!='CANCELLED' AND substr(date,1,10) BETWEEN ? AND ?${sf}
     GROUP BY day ORDER BY day`, from, to);
}

export function reportCustomerBalances() {
  return db.getAllAsync<{ id: number; name: string; invoiced: number; returned: number; collected: number }>(
    `SELECT c.id, c.name,
      COALESCE((SELECT SUM(grand_total) FROM documents d WHERE d.customer_id=c.id AND d.type='INVOICE' AND d.status!='CANCELLED'),0) invoiced,
      COALESCE((SELECT SUM(grand_total) FROM documents d WHERE d.customer_id=c.id AND d.type='RETURN' AND d.status!='CANCELLED'),0) returned,
      COALESCE((SELECT SUM(amount) FROM collections k WHERE k.customer_id=c.id AND k.cancelled=0),0) collected
     FROM customers c WHERE c.active=1`,
  ).then((rows) =>
    rows.map((r) => ({ ...r, balance: round2(r.invoiced - r.returned - r.collected) })).filter((r) => r.balance !== 0).sort((a, b) => b.balance - a.balance),
  );
}

export async function dashboard(today: string, sellerId?: number) {
  const sum = await reportSummary(today, today, sellerId);
  const critical = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) c FROM products WHERE active=1 AND stock <= critical_stock');
  const openOrders = await db.getFirstAsync<{ c: number }>("SELECT COUNT(*) c FROM documents WHERE type='ORDER' AND status='OPEN'");
  const pendingEinv = await db.getFirstAsync<{ c: number }>("SELECT COUNT(*) c FROM documents WHERE type='INVOICE' AND status!='CANCELLED' AND einvoice_status!='SENT'");
  return { ...sum, critical: critical?.c ?? 0, openOrders: openOrders?.c ?? 0, pendingEinvoice: pendingEinv?.c ?? 0 };
}

// ---------- Konum & Rut planı ----------
export const WEEKDAYS = [
  { day: 1, short: 'Pzt', long: 'Pazartesi' }, { day: 2, short: 'Sal', long: 'Salı' }, { day: 3, short: 'Çar', long: 'Çarşamba' },
  { day: 4, short: 'Per', long: 'Perşembe' }, { day: 5, short: 'Cum', long: 'Cuma' }, { day: 6, short: 'Cmt', long: 'Cumartesi' },
  { day: 7, short: 'Paz', long: 'Pazar' },
];
/** 1 = Pazartesi ... 7 = Pazar */
export const todayWeekday = (d = new Date()) => ((d.getDay() + 6) % 7) + 1;

export async function setCustomerLocation(id: number, lat: number | null, lng: number | null) {
  if (lat !== null && (lat < -90 || lat > 90 || lng === null || lng < -180 || lng > 180)) throw new Error('Geçersiz koordinat.');
  await db.runAsync('UPDATE customers SET lat=?, lng=?, location_at=? WHERE id=?', lat, lng, lat === null ? null : nowIso(), id);
}

export async function getCustomerRouteDays(customerId: number): Promise<number[]> {
  const rows = await db.getAllAsync<{ weekday: number }>('SELECT weekday FROM route_plans WHERE customer_id=? ORDER BY weekday', customerId);
  return rows.map((r) => r.weekday);
}

/** Müşterinin rut günlerini ayarlar; yeni eklenen günlerde müşteri listenin sonuna eklenir */
export async function setCustomerRouteDays(customerId: number, days: number[]) {
  const wanted = [...new Set(days.filter((d) => d >= 1 && d <= 7))];
  await db.withTransactionAsync(async () => {
    if (wanted.length) {
      await db.runAsync(`DELETE FROM route_plans WHERE customer_id=? AND weekday NOT IN (${wanted.map(() => '?').join(',')})`, customerId, ...wanted);
    } else {
      await db.runAsync('DELETE FROM route_plans WHERE customer_id=?', customerId);
    }
    for (const d of wanted) {
      await db.runAsync(
        `INSERT OR IGNORE INTO route_plans (customer_id, weekday, sort_order)
         VALUES (?, ?, COALESCE((SELECT MAX(sort_order) FROM route_plans WHERE weekday=?), 0) + 1)`,
        customerId, d, d,
      );
    }
  });
}

export type RouteCustomer = Customer & { balance: number; sort_order: number; route_days: string | null };

export function listRoute(weekday: number) {
  return db.getAllAsync<RouteCustomer>(
    `SELECT c.*, r.sort_order,
      (SELECT GROUP_CONCAT(weekday) FROM route_plans r2 WHERE r2.customer_id=c.id) AS route_days,
      ${BALANCE_SQL('c')} AS balance
     FROM route_plans r JOIN customers c ON c.id = r.customer_id
     WHERE r.weekday = ? AND c.active = 1 ORDER BY r.sort_order, c.name`,
    weekday,
  );
}

/** Rut sırasını yeniden yazar (ids sırasıyla 1..n) */
export async function reorderRoute(weekday: number, ids: number[]) {
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < ids.length; i++) {
      await db.runAsync('UPDATE route_plans SET sort_order=? WHERE weekday=? AND customer_id=?', i + 1, weekday, ids[i]);
    }
  });
}

export const removeFromRoute = (weekday: number, customerId: number) =>
  db.runAsync('DELETE FROM route_plans WHERE weekday=? AND customer_id=?', weekday, customerId);

export async function routeDayCounts(): Promise<Record<number, number>> {
  const rows = await db.getAllAsync<{ weekday: number; c: number }>(
    'SELECT r.weekday, COUNT(*) c FROM route_plans r JOIN customers c ON c.id=r.customer_id WHERE c.active=1 GROUP BY r.weekday');
  return Object.fromEntries(rows.map((r) => [r.weekday, r.c]));
}

/** Google Maps yol tarifi bağlantısı (API anahtarı gerektirmez). En fazla 9 ara durak. */
export function directionsUrl(points: { lat: number; lng: number }[]): string | null {
  if (!points.length) return null;
  const dest = points[points.length - 1];
  const way = points.slice(0, -1).slice(0, 9).map((p) => `${p.lat},${p.lng}`).join('|');
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${dest.lat},${dest.lng}${way ? `&waypoints=${encodeURIComponent(way)}` : ''}`;
}
