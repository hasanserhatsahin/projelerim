import * as SQLite from 'expo-sqlite';

export const db = SQLite.openDatabaseSync('satis.db');

const SCHEMA_VERSION = 4;

const MIGRATION_1 = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT
);

CREATE TABLE IF NOT EXISTS sellers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT,
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  tax_no TEXT,
  tax_office TEXT,
  address TEXT,
  city TEXT,
  district TEXT,
  phone TEXT,
  email TEXT,
  is_einvoice_user INTEGER NOT NULL DEFAULT 0,
  einvoice_alias TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT,
  barcode TEXT,
  unit TEXT NOT NULL DEFAULT 'ADET',
  price REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  vat_rate REAL NOT NULL DEFAULT 20,
  stock REAL NOT NULL DEFAULT 0,
  critical_stock REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty REAL NOT NULL,
  type TEXT NOT NULL,
  document_id INTEGER,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  doc_no TEXT NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  seller_id INTEGER REFERENCES sellers(id),
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  gross_total REAL NOT NULL DEFAULT 0,
  line_discount_total REAL NOT NULL DEFAULT 0,
  general_discount_rate REAL NOT NULL DEFAULT 0,
  general_discount_total REAL NOT NULL DEFAULT 0,
  net_total REAL NOT NULL DEFAULT 0,
  vat_total REAL NOT NULL DEFAULT 0,
  grand_total REAL NOT NULL DEFAULT 0,
  note TEXT,
  source_order_id INTEGER,
  einvoice_status TEXT NOT NULL DEFAULT 'NONE',
  einvoice_uuid TEXT,
  einvoice_profile TEXT,
  einvoice_message TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id),
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty REAL NOT NULL,
  unit_price REAL NOT NULL,
  discount1 REAL NOT NULL DEFAULT 0,
  discount2 REAL NOT NULL DEFAULT 0,
  vat_rate REAL NOT NULL,
  gross REAL NOT NULL,
  discount_total REAL NOT NULL,
  net REAL NOT NULL,
  vat REAL NOT NULL,
  total REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_no TEXT NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  seller_id INTEGER REFERENCES sellers(id),
  document_id INTEGER,
  date TEXT NOT NULL,
  amount REAL NOT NULL,
  method TEXT NOT NULL,
  note TEXT,
  cancelled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_docs_date ON documents(date);
CREATE INDEX IF NOT EXISTS idx_docs_customer ON documents(customer_id);
CREATE INDEX IF NOT EXISTS idx_lines_doc ON document_lines(document_id);
CREATE INDEX IF NOT EXISTS idx_coll_date ON collections(date);
CREATE INDEX IF NOT EXISTS idx_moves_product ON stock_moves(product_id);
`;

// v2: müşteri konumu + haftalık rut planı
const MIGRATION_2 = `
ALTER TABLE customers ADD COLUMN lat REAL;
ALTER TABLE customers ADD COLUMN lng REAL;
ALTER TABLE customers ADD COLUMN location_at TEXT;
CREATE TABLE IF NOT EXISTS route_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (customer_id, weekday)
);
CREATE INDEX IF NOT EXISTS idx_route_day ON route_plans(weekday, sort_order);
`;

// v3: depolar (depo bazlı stok) + iade belgeleri (satır durumu: sağlam / bozuk)
const MIGRATION_3 = `
CREATE TABLE IF NOT EXISTS warehouses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS product_stock (
  product_id INTEGER NOT NULL REFERENCES products(id),
  warehouse_id INTEGER NOT NULL REFERENCES warehouses(id),
  qty REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, warehouse_id)
);
ALTER TABLE stock_moves ADD COLUMN warehouse_id INTEGER;
ALTER TABLE document_lines ADD COLUMN condition TEXT;
CREATE INDEX IF NOT EXISTS idx_pstock_wh ON product_stock(warehouse_id);
`;

async function migrate3() {
  await db.execAsync(MIGRATION_3);
  const t = new Date().toISOString().slice(0, 19);
  const main = (await db.runAsync("INSERT INTO warehouses (name, note, created_at) VALUES ('Merkez Depo', 'Satışlar bu depodan düşer', ?)", t)).lastInsertRowId;
  const good = (await db.runAsync("INSERT INTO warehouses (name, note, created_at) VALUES ('İade Deposu', 'Sağlam iadeler', ?)", t)).lastInsertRowId;
  const bad = (await db.runAsync("INSERT INTO warehouses (name, note, created_at) VALUES ('Bozuk İade Deposu', 'Bozuk iadeler', ?)", t)).lastInsertRowId;
  // Mevcut stoklar Merkez Depo'ya aktarılır
  await db.runAsync('INSERT INTO product_stock (product_id, warehouse_id, qty) SELECT id, ?, stock FROM products', main);
  await db.runAsync('UPDATE stock_moves SET warehouse_id = ? WHERE warehouse_id IS NULL', main);
  for (const [k, v] of [['sales_warehouse_id', main], ['good_return_warehouse_id', good], ['damaged_return_warehouse_id', bad]] as const) {
    await db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, String(v));
  }
}

export async function initDatabase(): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current < 1) {
    await db.execAsync(MIGRATION_1);
    await seedDefaults();
  }
  if (current < 2) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATION_2);
    });
  }
  if (current < 3) {
    await db.withTransactionAsync(migrate3);
  }
  if (current < 4) {
    // v4: ürün bazlı bozuk iade fiyat farkı (boş = genel ayar)
    await db.execAsync('ALTER TABLE products ADD COLUMN damaged_return_pct REAL');
  }
  if (current < SCHEMA_VERSION) {
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
}

async function seedDefaults() {
  const count = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) AS c FROM sellers');
  if ((count?.c ?? 0) === 0) {
    await db.runAsync("INSERT INTO sellers (name, code) VALUES ('Merkez', 'S01')");
  }
}
