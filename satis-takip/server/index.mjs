/**
 * Satış Takip – Üyelik & Lisans Sunucusu
 *
 * Görevleri: şirket (müşteri firma) ve kullanıcı hesaplarını yönetmek, giriş yapmak,
 * lisans süresini ve hesap durumunu doğrulamak. Satış verileri telefonlarda kalır.
 *
 * Roller:
 *   SUPER_ADMIN   – Uygulamanın sahibi. Şirket ve kullanıcı açabilen TEK rol.
 *   COMPANY_ADMIN – Şirket yöneticisi. Uygulamada yönetici yetkileri var, kullanıcı AÇAMAZ.
 *   SELLER        – Satıcı.
 *
 * Bağımlılık yok: Node.js 22.5+ (node:http, node:sqlite, node:crypto).
 * Çalıştırma: node index.mjs   (PORT=4000, HOST=127.0.0.1 varsayılan)
 */
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || path.join(DIR, 'data');
const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '127.0.0.1';
const SESSION_DAYS = 30;

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'uyelik.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  tax_no TEXT,
  phone TEXT,
  contact_name TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  license_until TEXT,
  max_users INTEGER NOT NULL DEFAULT 5,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER REFERENCES companies(id),
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('SUPER_ADMIN','COMPANY_ADMIN','SELLER')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_login_at TEXT,
  last_device TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  device_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
-- Cihazın hangi şirkete bağlandığını tutan şirket oturumları (1. adım: şirket girişi)
CREATE TABLE IF NOT EXISTS company_sessions (
  token_hash TEXT PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  device_id TEXT,
  created_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);
`);

// v2: şirket giriş kodu ve şirket şifresi
{
  const cols = db.prepare('PRAGMA table_info(companies)').all().map((c) => c.name);
  if (!cols.includes('login_code')) db.exec('ALTER TABLE companies ADD COLUMN login_code TEXT');
  if (!cols.includes('password_hash')) db.exec('ALTER TABLE companies ADD COLUMN password_hash TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_company_code ON companies(login_code COLLATE NOCASE)');
}

const now = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- Şifre (scrypt) ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, keyHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const key = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(key, Buffer.from(keyHex, 'hex'));
}
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString('hex'));

// Uzunluk ve harf/rakam zorunluluğu uygulama sahibinin isteğiyle kaldırıldı; şifre yalnızca boş olamaz.
function validPassword(pw) {
  return typeof pw === 'string' && pw.trim().length > 0;
}
const PW_RULE = 'Şifre boş olamaz.';

// ---------- İlk süper admin ----------
{
  const has = db.prepare("SELECT COUNT(*) c FROM users WHERE role='SUPER_ADMIN'").get().c;
  if (!has) {
    const username = process.env.SUPERADMIN_USERNAME || 'superadmin';
    const password = process.env.SUPERADMIN_PASSWORD || `Sa${crypto.randomBytes(9).toString('base64url')}7`;
    db.prepare("INSERT INTO users (company_id, username, password_hash, full_name, role, created_at) VALUES (NULL, ?, ?, 'Süper Admin', 'SUPER_ADMIN', ?)")
      .run(username, hashPassword(password), now());
    const file = path.join(DATA_DIR, 'ilk-giris.txt');
    fs.writeFileSync(file, `Süper admin hesabı oluşturuldu.\nKullanıcı adı: ${username}\nŞifre: ${password}\n\nİlk girişten sonra uygulamadan şifrenizi değiştirin ve bu dosyayı silin.\n`, { mode: 0o600 });
    console.log(`[kurulum] Süper admin oluşturuldu. Giriş bilgileri: ${file}`);
  }
}

// ---------- Yardımcılar ----------
class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const audit = (actor, action, detail) =>
  db.prepare('INSERT INTO audit_log (actor_user_id, action, detail, created_at) VALUES (?,?,?,?)').run(actor ?? null, action, detail ? JSON.stringify(detail) : null, now());

function publicUser(u) {
  return { id: u.id, username: u.username, full_name: u.full_name, role: u.role, active: !!u.active, company_id: u.company_id, last_login_at: u.last_login_at };
}
function publicCompany(c) {
  if (!c) return null;
  return {
    id: c.id, name: c.name, tax_no: c.tax_no, phone: c.phone, contact_name: c.contact_name, active: !!c.active,
    license_until: c.license_until, max_users: c.max_users, note: c.note, login_code: c.login_code ?? null, has_password: !!c.password_hash,
  };
}

/** Şirketin giriş yapılabilir durumda olduğunu doğrular (aktif + lisans geçerli) */
function assertCompanyUsable(c) {
  if (!c || !c.active) throw new HttpError(403, 'Şirket hesabı pasif.', 'COMPANY_INACTIVE');
  if (c.license_until && c.license_until < today()) throw new HttpError(403, `Lisans süresi ${c.license_until} tarihinde doldu.`, 'LICENSE_EXPIRED');
}

/** 1. adımda verilen şirket oturumunu çözer */
function companyFromToken(token) {
  if (!token) return null;
  const s = db.prepare('SELECT * FROM company_sessions WHERE token_hash = ?').get(sha256(String(token)));
  if (!s || s.revoked) throw new HttpError(401, 'Şirket oturumu geçersiz. Şirket girişini yeniden yapın.', 'COMPANY_SESSION_INVALID');
  const c = db.prepare('SELECT * FROM companies WHERE id = ?').get(s.company_id);
  assertCompanyUsable(c);
  return c;
}

const CODE_RE = /^[\p{L}\p{N}._-]{2,40}$/u;

/** Kullanıcının ve şirketinin aktif/lisanslı olduğunu doğrular */
function assertAccountUsable(u) {
  if (!u.active) throw new HttpError(403, 'Hesabınız pasif. Yöneticinize başvurun.', 'USER_INACTIVE');
  if (u.role === 'SUPER_ADMIN') return null;
  const c = db.prepare('SELECT * FROM companies WHERE id = ?').get(u.company_id);
  if (!c || !c.active) throw new HttpError(403, 'Şirket hesabı pasif.', 'COMPANY_INACTIVE');
  if (c.license_until && c.license_until < today()) throw new HttpError(403, `Lisans süresi ${c.license_until} tarihinde doldu.`, 'LICENSE_EXPIRED');
  return c;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 1e6) { reject(new HttpError(413, 'İstek çok büyük')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'Geçersiz JSON')); }
    });
    req.on('error', reject);
  });
}

function authUser(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) throw new HttpError(401, 'Oturum gerekli', 'NO_SESSION');
  const s = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(sha256(token));
  if (!s || s.revoked || s.expires_at < now()) throw new HttpError(401, 'Oturum süresi doldu veya başka cihazdan giriş yapıldı. Tekrar giriş yapın.', 'SESSION_EXPIRED');
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(s.user_id);
  if (!u) throw new HttpError(401, 'Kullanıcı bulunamadı', 'NO_USER');
  const company = assertAccountUsable(u);
  return { user: u, company, tokenHash: s.token_hash };
}
const requireRole = (ctx, ...roles) => { if (!roles.includes(ctx.user.role)) throw new HttpError(403, 'Bu işlem için yetkiniz yok.', 'FORBIDDEN'); };

// Basit giriş denemesi sınırı (IP + kullanıcı adı başına 15 dakikada 10 deneme)
const attempts = new Map();
function checkRate(key) {
  const t = Date.now();
  const a = (attempts.get(key) || []).filter((x) => t - x < 15 * 60 * 1000);
  if (a.length >= 10) throw new HttpError(429, 'Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.', 'RATE_LIMIT');
  a.push(t); attempts.set(key, a);
}

function activeUserCount(companyId, exceptId = 0) {
  return db.prepare('SELECT COUNT(*) c FROM users WHERE company_id = ? AND active = 1 AND id != ?').get(companyId, exceptId).c;
}

const str = (v, max = 200) => (v === undefined || v === null ? null : String(v).trim().slice(0, max) || null);
const isDate = (v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v);

// ---------- Rotalar ----------
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler });

route('GET', '/api/health', () => ({ ok: true, time: now() }));

/** Kullanıcı için oturum açar (tek cihaz kuralı: kullanıcının diğer oturumları kapanır) */
function issueSession(u, body) {
  const company = assertAccountUsable(u);
  const deviceId = str(body.deviceId, 100);
  db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ? AND revoked = 0').run(u.id);
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at) VALUES (?,?,?,?,?)').run(sha256(token), u.id, deviceId, now(), expires);
  db.prepare('UPDATE users SET last_login_at = ?, last_device = ? WHERE id = ?').run(now(), str(body.deviceName, 100), u.id);
  audit(u.id, 'LOGIN', { device: str(body.deviceName, 100) });
  return { token, expires_at: expires, user: publicUser(u), company: publicCompany(company) };
}

/**
 * 1. adım: şirket girişi (şirket kodu + şirket şifresi). Cihaz bu şirkete bağlanır.
 * Aynı alanlara süper admin kullanıcı adı ve şifresi girilirse doğrudan süper admin oturumu açılır
 * (yanıtta `type: 'super'`); şirket girişi ise `type: 'company'` döner.
 */
route('POST', '/api/auth/company-login', (req, body) => {
  const code = str(body.code, 40);
  const password = String(body.password || '');
  const ip = req.socket.remoteAddress || '';
  checkRate(`${ip}|company|${(code || '').toLowerCase()}`);
  const c = code ? db.prepare('SELECT * FROM companies WHERE login_code = ? COLLATE NOCASE').get(code) : null;
  const ok = verifyPassword(password, c?.password_hash || DUMMY_HASH) && !!c?.password_hash;
  if (!ok) {
    const sa = code ? db.prepare("SELECT * FROM users WHERE username = ? AND role = 'SUPER_ADMIN'").get(code) : null;
    if (sa && verifyPassword(password, sa.password_hash)) return { type: 'super', ...issueSession(sa, body) };
    throw new HttpError(401, 'Şirket kodu veya şirket şifresi hatalı.', 'BAD_COMPANY_CREDENTIALS');
  }
  assertCompanyUsable(c);
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO company_sessions (token_hash, company_id, device_id, created_at) VALUES (?,?,?,?)').run(sha256(token), c.id, str(body.deviceId, 100), now());
  audit(null, 'COMPANY_LOGIN', { company_id: c.id, device: str(body.deviceName, 100) });
  return { type: 'company', company_token: token, company: { id: c.id, name: c.name, login_code: c.login_code } };
});

/** Cihazdaki şirket oturumunun hâlâ geçerli olup olmadığını döner */
route('POST', '/api/auth/company-check', (req, body) => {
  const c = companyFromToken(body.company_token);
  if (!c) throw new HttpError(401, 'Şirket oturumu yok.', 'COMPANY_SESSION_INVALID');
  return { company: { id: c.id, name: c.name, login_code: c.login_code } };
});

/**
 * 2. adım: çalışan girişi. company_token zorunludur ve kullanıcı o şirkete ait olmalıdır.
 * Süper admin company_token olmadan (tek adımda) giriş yapar.
 */
route('POST', '/api/auth/login', async (req, body) => {
  const username = str(body.username, 60);
  const password = String(body.password || '');
  const ip = req.socket.remoteAddress || '';
  checkRate(`${ip}|${(username || '').toLowerCase()}`);
  const loginCompany = body.company_token ? companyFromToken(body.company_token) : null;
  const u = username ? db.prepare('SELECT * FROM users WHERE username = ?').get(username) : null;
  // Kullanıcı yoksa da aynı sürede cevap ver (kullanıcı adı tahminini zorlaştırır)
  const ok = verifyPassword(password, u ? u.password_hash : DUMMY_HASH) && !!u;
  if (!ok) throw new HttpError(401, 'Kullanıcı adı veya şifre hatalı.', 'BAD_CREDENTIALS');
  if (loginCompany) {
    // Şirket girişinden sonra yalnızca o şirketin çalışanları girebilir
    if (u.role === 'SUPER_ADMIN' || u.company_id !== loginCompany.id) throw new HttpError(401, 'Kullanıcı adı veya şifre hatalı.', 'BAD_CREDENTIALS');
  } else if (u.role !== 'SUPER_ADMIN') {
    throw new HttpError(400, 'Önce şirket girişi yapın.', 'COMPANY_LOGIN_REQUIRED');
  }
  return issueSession(u, body);
});

route('GET', '/api/auth/me', (req) => {
  const ctx = authUser(req);
  return { user: publicUser(ctx.user), company: publicCompany(ctx.company), server_time: now() };
});

route('POST', '/api/auth/logout', (req) => {
  const ctx = authUser(req);
  db.prepare('UPDATE sessions SET revoked = 1 WHERE token_hash = ?').run(ctx.tokenHash);
  return { ok: true };
});

route('POST', '/api/auth/change-password', (req, body) => {
  const ctx = authUser(req);
  if (!verifyPassword(String(body.old_password || ''), ctx.user.password_hash)) throw new HttpError(400, 'Mevcut şifre hatalı.');
  if (!validPassword(body.new_password)) throw new HttpError(400, PW_RULE);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(body.new_password), ctx.user.id);
  db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ? AND token_hash != ?').run(ctx.user.id, ctx.tokenHash);
  audit(ctx.user.id, 'CHANGE_PASSWORD');
  return { ok: true };
});

/** Satıcının telefonunda yönetici ayarlarını açmak için: aynı şirketin yöneticisi (veya süper admin) kimlik doğrular */
route('POST', '/api/auth/verify-admin', (req, body) => {
  const ctx = authUser(req);
  const ip = req.socket.remoteAddress || '';
  checkRate(`${ip}|verify|${ctx.user.id}`);
  const a = db.prepare('SELECT * FROM users WHERE username = ?').get(str(body.username, 60) || '');
  const ok = verifyPassword(String(body.password || ''), a ? a.password_hash : DUMMY_HASH) && !!a;
  if (!ok || !a.active) throw new HttpError(401, 'Yönetici bilgileri hatalı.');
  const allowed = a.role === 'SUPER_ADMIN' || (a.role === 'COMPANY_ADMIN' && a.company_id === ctx.user.company_id);
  if (!allowed) throw new HttpError(403, 'Bu kullanıcı bu şirketin yöneticisi değil.');
  audit(a.id, 'ADMIN_UNLOCK', { on_device_of: ctx.user.id });
  return { ok: true, admin: publicUser(a) };
});

// ----- Şirket yöneticisi: kendi kullanıcılarını sadece GÖRÜR -----
route('GET', '/api/company/users', (req) => {
  const ctx = authUser(req);
  requireRole(ctx, 'COMPANY_ADMIN');
  const users = db.prepare('SELECT * FROM users WHERE company_id = ? ORDER BY role, full_name').all(ctx.user.company_id);
  return { company: publicCompany(ctx.company), users: users.map(publicUser) };
});

// ----- Süper admin -----
route('GET', '/api/admin/companies', (req) => {
  requireRole(authUser(req), 'SUPER_ADMIN');
  const rows = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.active = 1) AS active_users
    FROM companies c ORDER BY c.name`).all();
  return rows.map((c) => ({ ...publicCompany(c), active_users: c.active_users }));
});

function companyInput(body, partial) {
  const out = {};
  if (!partial || 'name' in body) { out.name = str(body.name, 120); if (!out.name) throw new HttpError(400, 'Şirket adı zorunlu.'); }
  for (const k of ['tax_no', 'phone', 'contact_name', 'note']) if (!partial || k in body) out[k] = str(body[k], k === 'note' ? 500 : 120);
  if (!partial || 'license_until' in body) {
    out.license_until = str(body.license_until, 10);
    if (!isDate(out.license_until)) throw new HttpError(400, 'Lisans bitiş tarihi YYYY-AA-GG olmalı.');
  }
  if (!partial || 'max_users' in body) {
    out.max_users = Number(body.max_users ?? 5);
    if (!Number.isInteger(out.max_users) || out.max_users < 1 || out.max_users > 1000) throw new HttpError(400, 'Kullanıcı limiti 1-1000 arası olmalı.');
  }
  if ('active' in body) out.active = body.active ? 1 : 0;
  if (!partial || 'login_code' in body) {
    out.login_code = str(body.login_code, 40);
    if (!out.login_code || !CODE_RE.test(out.login_code)) throw new HttpError(400, 'Şirket kodu 2-40 karakter olmalı; boşluk ve özel karakter içeremez.');
  }
  if (!partial || body.password) {
    if (!validPassword(body.password)) throw new HttpError(400, 'Şirket şifresi boş olamaz.');
    out.password_hash = hashPassword(String(body.password));
  }
  return out;
}

function assertCodeFree(code, exceptId = 0) {
  if (code && db.prepare('SELECT id FROM companies WHERE login_code = ? COLLATE NOCASE AND id != ?').get(code, exceptId)) {
    throw new HttpError(409, 'Bu şirket kodu başka bir şirkette kullanılıyor.');
  }
}

route('POST', '/api/admin/companies', (req, body) => {
  const ctx = authUser(req);
  requireRole(ctx, 'SUPER_ADMIN');
  const c = companyInput(body, false);
  assertCodeFree(c.login_code);
  const r = db.prepare('INSERT INTO companies (name, tax_no, phone, contact_name, note, license_until, max_users, active, login_code, password_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(c.name, c.tax_no, c.phone, c.contact_name, c.note, c.license_until, c.max_users, c.active ?? 1, c.login_code, c.password_hash, now());
  audit(ctx.user.id, 'COMPANY_CREATE', { id: Number(r.lastInsertRowid), name: c.name });
  return publicCompany(db.prepare('SELECT * FROM companies WHERE id = ?').get(r.lastInsertRowid));
});

route('PATCH', '/api/admin/companies/:id', (req, body, p) => {
  const ctx = authUser(req);
  requireRole(ctx, 'SUPER_ADMIN');
  const id = Number(p.id);
  if (!db.prepare('SELECT id FROM companies WHERE id = ?').get(id)) throw new HttpError(404, 'Şirket bulunamadı.');
  const c = companyInput(body, true);
  assertCodeFree(c.login_code, id);
  const keys = Object.keys(c);
  if (keys.length) db.prepare(`UPDATE companies SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => c[k]), id);
  if (c.active === 0) db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id IN (SELECT id FROM users WHERE company_id = ?)').run(id);
  // Şirket şifresi değişince ya da şirket pasif olunca cihazların şirket oturumları kapanır
  if (c.password_hash || c.active === 0) db.prepare('UPDATE company_sessions SET revoked = 1 WHERE company_id = ?').run(id);
  const { password_hash: _ph, ...logged } = c;
  audit(ctx.user.id, 'COMPANY_UPDATE', { id, ...logged, password_changed: !!c.password_hash });
  return publicCompany(db.prepare('SELECT * FROM companies WHERE id = ?').get(id));
});

route('GET', '/api/admin/users', (req) => {
  requireRole(authUser(req), 'SUPER_ADMIN');
  const url = new URL(req.url, 'http://x');
  const cid = url.searchParams.get('companyId');
  const rows = cid
    ? db.prepare('SELECT * FROM users WHERE company_id = ? ORDER BY role, full_name').all(Number(cid))
    : db.prepare('SELECT * FROM users ORDER BY company_id, role, full_name').all();
  return rows.map(publicUser);
});

route('POST', '/api/admin/users', (req, body) => {
  const ctx = authUser(req);
  requireRole(ctx, 'SUPER_ADMIN');
  const companyId = Number(body.company_id);
  const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
  if (!company) throw new HttpError(400, 'Şirket seçin.');
  const role = body.role === 'COMPANY_ADMIN' ? 'COMPANY_ADMIN' : 'SELLER';
  const username = str(body.username, 60);
  // Türkçe harfler dahil her harf, rakam ve . _ - kabul edilir; boşluk kabul edilmez
  if (!username) throw new HttpError(400, 'Kullanıcı adı boş olamaz.');
  if (!/^[\p{L}\p{N}._-]{1,60}$/u.test(username)) throw new HttpError(400, 'Kullanıcı adında boşluk veya özel karakter olamaz (harf, rakam, nokta, tire, alt çizgi kullanılabilir).');
  const fullName = str(body.full_name, 120);
  if (!fullName) throw new HttpError(400, 'Ad soyad zorunlu.');
  if (!validPassword(body.password)) throw new HttpError(400, PW_RULE);
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) throw new HttpError(409, 'Bu kullanıcı adı kullanılıyor.');
  if (activeUserCount(companyId) >= company.max_users) throw new HttpError(400, `Şirketin kullanıcı limiti dolu (${company.max_users}).`);
  if (role === 'COMPANY_ADMIN' && db.prepare("SELECT COUNT(*) c FROM users WHERE company_id = ? AND role = 'COMPANY_ADMIN' AND active = 1").get(companyId).c >= 1) {
    throw new HttpError(400, 'Bu şirketin zaten aktif bir yöneticisi var (şirket başına 1 yönetici).');
  }
  const r = db.prepare('INSERT INTO users (company_id, username, password_hash, full_name, role, created_at) VALUES (?,?,?,?,?,?)')
    .run(companyId, username, hashPassword(body.password), fullName, role, now());
  audit(ctx.user.id, 'USER_CREATE', { id: Number(r.lastInsertRowid), username, role, companyId });
  return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid));
});

route('PATCH', '/api/admin/users/:id', (req, body, p) => {
  const ctx = authUser(req);
  requireRole(ctx, 'SUPER_ADMIN');
  const id = Number(p.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) throw new HttpError(404, 'Kullanıcı bulunamadı.');
  if (u.role === 'SUPER_ADMIN' && u.id !== ctx.user.id) throw new HttpError(403, 'Başka bir süper admin düzenlenemez.');
  const sets = []; const vals = [];
  if ('full_name' in body) { const n = str(body.full_name, 120); if (!n) throw new HttpError(400, 'Ad soyad zorunlu.'); sets.push('full_name = ?'); vals.push(n); }
  if ('role' in body && u.role !== 'SUPER_ADMIN') {
    const role = body.role === 'COMPANY_ADMIN' ? 'COMPANY_ADMIN' : 'SELLER';
    if (role === 'COMPANY_ADMIN' && u.role !== 'COMPANY_ADMIN' &&
      db.prepare("SELECT COUNT(*) c FROM users WHERE company_id = ? AND role = 'COMPANY_ADMIN' AND active = 1 AND id != ?").get(u.company_id, id).c >= 1) {
      throw new HttpError(400, 'Bu şirketin zaten aktif bir yöneticisi var.');
    }
    sets.push('role = ?'); vals.push(role);
  }
  if ('active' in body && u.role !== 'SUPER_ADMIN') {
    const active = body.active ? 1 : 0;
    if (active && !u.active) {
      const c = db.prepare('SELECT * FROM companies WHERE id = ?').get(u.company_id);
      if (activeUserCount(u.company_id, id) >= c.max_users) throw new HttpError(400, `Şirketin kullanıcı limiti dolu (${c.max_users}).`);
    }
    sets.push('active = ?'); vals.push(active);
  }
  let revoke = false;
  if (body.password) {
    if (!validPassword(body.password)) throw new HttpError(400, PW_RULE);
    sets.push('password_hash = ?'); vals.push(hashPassword(body.password)); revoke = true;
  }
  if (body.active === false) revoke = true;
  if (body.logout_devices) revoke = true;
  if (sets.length) db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
  if (revoke && id !== ctx.user.id) db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ?').run(id);
  audit(ctx.user.id, 'USER_UPDATE', { id, fields: Object.keys(body).filter((k) => k !== 'password'), password_reset: !!body.password });
  return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
});

route('GET', '/api/admin/audit', (req) => {
  requireRole(authUser(req), 'SUPER_ADMIN');
  return db.prepare(`SELECT a.*, u.username FROM audit_log a LEFT JOIN users u ON u.id = a.actor_user_id ORDER BY a.id DESC LIMIT 200`).all();
});

// ---------- Sunucu ----------
const server = http.createServer(async (req, res) => {
  const send = (status, obj) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  try {
    const url = new URL(req.url, 'http://x');
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      const body = req.method === 'GET' ? {} : await readBody(req);
      return send(200, await r.handler(req, body, m.groups || {}));
    }
    send(404, { error: 'Bulunamadı' });
  } catch (e) {
    if (e instanceof HttpError) return send(e.status, { error: e.message, code: e.code });
    console.error(e);
    send(500, { error: 'Sunucu hatası' });
  }
});

server.listen(PORT, HOST, () => console.log(`Satış Takip üyelik sunucusu: http://${HOST}:${PORT}`));
