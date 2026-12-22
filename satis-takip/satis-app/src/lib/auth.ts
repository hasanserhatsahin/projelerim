/**
 * Üyelik sunucusu ile iletişim ve oturum yönetimi.
 * Oturum (token + kullanıcı + şirket) cihazın şifreli deposunda tutulur.
 * İnternet yokken son başarılı doğrulamadan itibaren OFFLINE_GRACE_DAYS gün çalışmaya izin verilir.
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { db } from './db';
import { secureStore } from './secure';
import { uuidv4 } from './einvoice';

export type Role = 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'SELLER';
export const ROLE_LABEL: Record<Role, string> = { SUPER_ADMIN: 'Süper Admin', COMPANY_ADMIN: 'Şirket Yöneticisi', SELLER: 'Satıcı' };

export interface ApiUser { id: number; username: string; full_name: string; role: Role; active: boolean; company_id: number | null; last_login_at: string | null }
export interface ApiCompany {
  id: number; name: string; tax_no: string | null; phone: string | null; contact_name: string | null; active: boolean;
  license_until: string | null; max_users: number; note: string | null; active_users?: number;
  login_code?: string | null; has_password?: boolean;
}
/** 1. adım (şirket girişi) sonucunda cihazda saklanan şirket oturumu */
export interface CompanySession { token: string; company: { id: number; name: string; login_code: string | null } }
export interface Session { token: string; user: ApiUser; company: ApiCompany | null; verifiedAt: string }

export const OFFLINE_GRACE_DAYS = 7;
const SESSION_KEY = 'session';
const COMPANY_KEY = 'company_session';

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

// ---------- Sunucu adresi ----------
export function defaultServerUrl(): string {
  return (Constants.expoConfig?.extra as { defaultServerUrl?: string } | undefined)?.defaultServerUrl ?? 'http://10.0.2.2:4000';
}
export async function getServerUrl(): Promise<string> {
  const r = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'server_url'");
  return (r?.value || defaultServerUrl()).replace(/\/+$/, '');
}
export async function setServerUrl(url: string) {
  await db.runAsync("INSERT INTO settings (key, value) VALUES ('server_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", url.trim());
}

async function deviceId(): Promise<string> {
  let id = await secureStore.get('device_id');
  if (!id) { id = uuidv4(); await secureStore.set('device_id', id); }
  return id;
}

// ---------- HTTP ----------
export async function api<T>(path: string, opts: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const base = await getServerUrl();
  const token = opts.token === undefined ? (await loadSession())?.token : opts.token;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let res: Response;
  try {
    res = await fetch(`${base}/api${path}`, {
      method: opts.method ?? 'GET',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new ApiError('Sunucuya ulaşılamadı. İnternet bağlantınızı ve sunucu adresini kontrol edin.', 0, 'NETWORK');
  } finally {
    clearTimeout(timer);
  }
  let data: unknown = null;
  try { data = await res.json(); } catch { /* boş yanıt */ }
  if (!res.ok) {
    const d = data as { error?: string; code?: string } | null;
    throw new ApiError(d?.error || `Sunucu hatası (${res.status})`, res.status, d?.code);
  }
  return data as T;
}

// ---------- Oturum ----------
export async function loadSession(): Promise<Session | null> {
  const raw = await secureStore.get(SESSION_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw) as Session; } catch { return null; }
}
async function saveSession(s: Session | null) {
  await secureStore.set(SESSION_KEY, s ? JSON.stringify(s) : '');
}

/** Giriş yapan kullanıcıyı yerel satıcı tablosuyla eşler (raporlar satıcı bazlı çalışsın) */
async function syncLocalSeller(u: ApiUser) {
  const code = `U${u.id}`;
  const row = await db.getFirstAsync<{ id: number }>('SELECT id FROM sellers WHERE code = ?', code);
  let id = row?.id;
  if (id) await db.runAsync('UPDATE sellers SET name = ?, active = 1 WHERE id = ?', u.full_name, id);
  else id = (await db.runAsync('INSERT INTO sellers (name, code) VALUES (?, ?)', u.full_name, code)).lastInsertRowId;
  await db.runAsync("INSERT INTO settings (key, value) VALUES ('active_seller_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(id));
}

// ---------- 1. adım: şirket girişi ----------
export async function loadCompanySession(): Promise<CompanySession | null> {
  const raw = await secureStore.get(COMPANY_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw) as CompanySession; } catch { return null; }
}
export async function clearCompanySession() {
  await secureStore.set(COMPANY_KEY, '');
}
const deviceName = () => `${Platform.OS} ${(Platform.constants as { Model?: string }).Model ?? ''}`.trim();

export type CompanyLoginResult = { kind: 'company'; company: CompanySession } | { kind: 'super'; session: Session };

/**
 * Şirket giriş ekranı: şirket kodu + şirket şifresi girilirse cihaz şirkete bağlanır.
 * Aynı alanlara süper admin kullanıcı adı ve şifresi girilirse doğrudan süper admin oturumu açılır.
 */
export async function companyLogin(code: string, password: string): Promise<CompanyLoginResult> {
  type Resp =
    | { type: 'company'; company_token: string; company: CompanySession['company'] }
    | { type: 'super'; token: string; user: ApiUser; company: ApiCompany | null };
  const r = await api<Resp>('/auth/company-login', {
    method: 'POST', token: null, body: { code: code.trim(), password, deviceId: await deviceId(), deviceName: deviceName() },
  });
  if (r.type === 'super') {
    const s: Session = { token: r.token, user: r.user, company: r.company, verifiedAt: new Date().toISOString() };
    await saveSession(s);
    await syncLocalSeller(r.user);
    return { kind: 'super', session: s };
  }
  const cs: CompanySession = { token: r.company_token, company: r.company };
  await secureStore.set(COMPANY_KEY, JSON.stringify(cs));
  return { kind: 'company', company: cs };
}

/** Saklı şirket oturumu hâlâ geçerli mi? Geçersizse temizler. İnternet yoksa olduğu gibi bırakır. */
export async function checkCompanySession(cs: CompanySession): Promise<CompanySession | null> {
  try {
    const r = await api<{ company: CompanySession['company'] }>('/auth/company-check', { method: 'POST', token: null, body: { company_token: cs.token } });
    const next = { ...cs, company: r.company };
    await secureStore.set(COMPANY_KEY, JSON.stringify(next));
    return next;
  } catch (e) {
    const err = e as ApiError;
    if (err.status === 401 || err.status === 403) { await clearCompanySession(); throw err; }
    return cs;
  }
}

// ---------- 2. adım: çalışan girişi (süper admin için tek adım) ----------
/** companyToken verilirse çalışan girişi; verilmezse yalnızca süper admin girebilir */
export async function login(username: string, password: string, companyToken?: string | null): Promise<Session> {
  const r = await api<{ token: string; user: ApiUser; company: ApiCompany | null }>('/auth/login', {
    method: 'POST', token: null,
    body: { username: username.trim(), password, company_token: companyToken ?? undefined, deviceId: await deviceId(), deviceName: deviceName() },
  });
  const s: Session = { token: r.token, user: r.user, company: r.company, verifiedAt: new Date().toISOString() };
  await saveSession(s);
  await syncLocalSeller(r.user);
  return s;
}

export async function logout() {
  const s = await loadSession();
  if (s) await api('/auth/logout', { method: 'POST', token: s.token }).catch(() => undefined);
  await saveSession(null);
}

export type VerifyResult =
  | { status: 'ok'; session: Session }
  | { status: 'offline'; session: Session; daysLeft: number }
  | { status: 'locked'; message: string; session: Session | null }
  | { status: 'logged_out'; message?: string };

/** Uygulama açılışında oturumu sunucuyla doğrular; internet yoksa çevrimdışı süreye bakar */
export async function verifySession(): Promise<VerifyResult> {
  const s = await loadSession();
  if (!s) return { status: 'logged_out' };
  try {
    const r = await api<{ user: ApiUser; company: ApiCompany | null }>('/auth/me', { token: s.token });
    const ns: Session = { ...s, user: r.user, company: r.company, verifiedAt: new Date().toISOString() };
    await saveSession(ns);
    await syncLocalSeller(r.user);
    return { status: 'ok', session: ns };
  } catch (e) {
    const err = e as ApiError;
    if (err.status === 401) { await saveSession(null); return { status: 'logged_out', message: err.message }; }
    if (err.status === 403) return { status: 'locked', message: err.message, session: s };
    const days = (Date.now() - new Date(s.verifiedAt).getTime()) / 864e5;
    if (days <= OFFLINE_GRACE_DAYS) return { status: 'offline', session: s, daysLeft: Math.max(0, Math.floor(OFFLINE_GRACE_DAYS - days)) };
    return { status: 'locked', message: `${OFFLINE_GRACE_DAYS} günden uzun süredir sunucuya bağlanılamadı. Lisans doğrulaması için internete bağlanın.`, session: s };
  }
}

export const verifyAdmin = (username: string, password: string) =>
  api<{ ok: boolean; admin: ApiUser }>('/auth/verify-admin', { method: 'POST', body: { username: username.trim(), password } });

export const changePassword = (old_password: string, new_password: string) =>
  api<{ ok: boolean }>('/auth/change-password', { method: 'POST', body: { old_password, new_password } });

// ---------- Süper admin ----------
export const adminApi = {
  companies: () => api<ApiCompany[]>('/admin/companies'),
  createCompany: (c: Partial<ApiCompany>) => api<ApiCompany>('/admin/companies', { method: 'POST', body: c }),
  updateCompany: (id: number, c: Partial<ApiCompany>) => api<ApiCompany>(`/admin/companies/${id}`, { method: 'PATCH', body: c }),
  users: (companyId?: number) => api<ApiUser[]>(`/admin/users${companyId ? `?companyId=${companyId}` : ''}`),
  createUser: (u: { company_id: number; username: string; full_name: string; password: string; role: Role }) =>
    api<ApiUser>('/admin/users', { method: 'POST', body: u }),
  updateUser: (id: number, u: Partial<{ full_name: string; role: Role; active: boolean; password: string; logout_devices: boolean }>) =>
    api<ApiUser>(`/admin/users/${id}`, { method: 'PATCH', body: u }),
};

// ---------- Şirket yöneticisi ----------
export const companyUsers = () => api<{ company: ApiCompany; users: ApiUser[] }>('/company/users');
