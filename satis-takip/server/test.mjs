// Uçtan uca yetki testleri: geçici veri klasörü ve port ile sunucuyu başlatır.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'satis-srv-'));
const PORT = 4900 + Math.floor(Math.random() * 90);
const SA = { username: 'sa', password: 'Test1234pass' };
const srv = spawn(process.execPath, ['--no-warnings', path.join(import.meta.dirname, 'index.mjs')], {
  env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), SUPERADMIN_USERNAME: SA.username, SUPERADMIN_PASSWORD: SA.password },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('sunucusu') && r()));

const base = `http://127.0.0.1:${PORT}/api`;
async function call(method, p, body, token) {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
}
let fails = 0;
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fails++; };

try {
  let sa = (await call('POST', '/auth/login', { ...SA, deviceId: 'd1' })).body.token;
  ok(!!sa, 'süper admin girişi');
  ok((await call('POST', '/auth/login', { username: 'sa', password: 'yanlis' })).status === 401, 'hatalı şifre reddedilir');

  ok((await call('POST', '/admin/companies', { name: 'Kodsuz' }, sa)).status === 400, 'şirket kodu/şifresi olmadan şirket açılmaz');
  const co = (await call('POST', '/admin/companies', { name: 'ABC Gıda', license_until: '2099-12-31', max_users: 2, login_code: 'abc', password: 'abc1' }, sa)).body;
  ok(co.login_code === 'abc' && co.has_password === true, 'şirket kodu ve şifresi kaydedildi');
  ok((await call('POST', '/admin/companies', { name: 'Kopya', login_code: 'ABC', password: 'x' }, sa)).status === 409, 'aynı şirket kodu ikinci kez kullanılamaz');
  ok((await call('POST', '/auth/company-login', { code: 'abc', password: 'yanlis' })).status === 401, 'yanlış şirket şifresi reddedilir');
  const ct = (await call('POST', '/auth/company-login', { code: 'ABC', password: 'abc1', deviceId: 'dev' })).body.company_token;
  ok(!!ct, 'şirket girişi (kod büyük/küçük harf duyarsız)');
  ok((await call('POST', '/auth/company-check', { company_token: ct })).body.company?.name === 'ABC Gıda', 'şirket oturumu doğrulanır');
  ok((await call('POST', '/auth/login', { ...SA, company_token: ct })).status === 401, 'süper admin şirket girişi üzerinden giremez');
  const viaCompany = (await call('POST', '/auth/company-login', { code: SA.username, password: SA.password, deviceId: 'sa2' })).body;
  ok(viaCompany.type === 'super' && viaCompany.user?.role === 'SUPER_ADMIN' && !!viaCompany.token, 'şirket giriş ekranından süper admin girişi');
  ok((await call('POST', '/auth/company-login', { code: SA.username, password: 'yanlis' })).status === 401, 'süper admin yanlış şifreyle şirket ekranından giremez');
  ok((await call('POST', '/auth/company-login', { code: 'xyz.user', password: 'x' })).status === 401, 'çalışan bilgileri şirket ekranında kabul edilmez');
  sa = viaCompany.token;
  const co2 = (await call('POST', '/admin/companies', { name: 'XYZ', login_code: 'xyz', password: 'x1' }, sa)).body;
  await call('POST', '/admin/users', { company_id: co2.id, username: 'xyz.user', full_name: 'X', password: 'x', role: 'SELLER' }, sa);
  ok((await call('POST', '/auth/login', { username: 'xyz.user', password: 'x', company_token: ct })).status === 401, 'başka şirketin çalışanı bu şirketten giremez');
  ok((await call('POST', '/auth/login', { username: 'xyz.user', password: 'x' })).body.code === 'COMPANY_LOGIN_REQUIRED', 'çalışan şirket girişi olmadan giremez');
  ok(co.id > 0, 'şirket açıldı');
  const adm = await call('POST', '/admin/users', { company_id: co.id, username: 'abc.admin', full_name: 'Ali Yönetici', password: 'Admin1234', role: 'COMPANY_ADMIN' }, sa);
  ok(adm.status === 200 && adm.body.role === 'COMPANY_ADMIN', 'şirket yöneticisi açıldı');
  ok((await call('POST', '/admin/users', { company_id: co.id, username: 'abc.admin2', full_name: 'X', password: 'Admin1234', role: 'COMPANY_ADMIN' }, sa)).status === 400, 'şirket başına tek yönetici');
  ok((await call('POST', '/admin/users', { company_id: co.id, username: 'bossifre', full_name: 'X', password: '   ', role: 'SELLER' }, sa)).status === 400, 'boş şifre reddedilir');
  const tr = await call('POST', '/admin/users', { company_id: co.id, username: 'şükrü', full_name: 'Şükrü Satıcı', password: 'x', role: 'SELLER' }, sa);
  ok(tr.status === 200, 'Türkçe harfli kısa şifreli satıcı açılır');
  await call('PATCH', `/admin/users/${tr.body.id}`, { active: false }, sa);
  const sel = await call('POST', '/admin/users', { company_id: co.id, username: 'abc.satici', full_name: 'Veli Satıcı', password: 'Satici123', role: 'SELLER' }, sa);
  ok(sel.status === 200, 'satıcı açıldı');
  ok((await call('POST', '/admin/users', { company_id: co.id, username: 'boşluk var', full_name: 'X', password: 'a', role: 'SELLER' }, sa)).status === 400, 'boşluklu kullanıcı adı reddedilir');
  ok((await call('POST', '/admin/users', { company_id: co.id, username: 'fazla', full_name: 'X', password: 'Satici123', role: 'SELLER' }, sa)).status === 400, 'kullanıcı limiti uygulanır');

  const at = (await call('POST', '/auth/login', { username: 'abc.admin', password: 'Admin1234', deviceId: 'a', company_token: ct })).body.token;
  const st = (await call('POST', '/auth/login', { username: 'ABC.SATICI', password: 'Satici123', deviceId: 's', company_token: ct })).body.token;
  ok(!!at && !!st, 'yönetici ve satıcı girişi (kullanıcı adı büyük/küçük harf duyarsız)');

  ok((await call('POST', '/admin/users', { company_id: co.id, username: 'hack', full_name: 'X', password: 'Hack12345', role: 'SELLER' }, at)).status === 403, 'şirket yöneticisi kullanıcı AÇAMAZ');
  ok((await call('POST', '/admin/companies', { name: 'Y' }, at)).status === 403, 'şirket yöneticisi şirket açamaz');
  ok((await call('PATCH', `/admin/users/${sel.body.id}`, { active: false }, at)).status === 403, 'şirket yöneticisi kullanıcı düzenleyemez');
  ok((await call('POST', '/admin/users', { company_id: co.id, username: 'hack2', full_name: 'X', password: 'Hack12345' }, st)).status === 403, 'satıcı kullanıcı açamaz');
  const cu = await call('GET', '/company/users', null, at);
  ok(cu.status === 200 && cu.body.users.length === 3, 'şirket yöneticisi kendi kullanıcılarını görür');
  ok((await call('GET', '/company/users', null, st)).status === 403, 'satıcı kullanıcı listesini göremez');

  ok((await call('POST', '/auth/verify-admin', { username: 'abc.admin', password: 'Admin1234' }, st)).body.ok === true, 'satıcı cihazında yönetici onayı');
  ok((await call('POST', '/auth/verify-admin', { username: 'abc.satici', password: 'Satici123' }, st)).status === 403, 'satıcı kendini yönetici yapamaz');

  // Tek cihaz kuralı
  const st2 = (await call('POST', '/auth/login', { username: 'abc.satici', password: 'Satici123', deviceId: 's2', company_token: ct })).body.token;
  ok((await call('GET', '/auth/me', null, st)).status === 401 && (await call('GET', '/auth/me', null, st2)).status === 200, 'yeni cihazdan girişte eski oturum kapanır');

  // Lisans ve pasifleştirme
  await call('PATCH', `/admin/companies/${co.id}`, { license_until: '2020-01-01' }, sa);
  const exp = await call('GET', '/auth/me', null, st2);
  ok(exp.status === 403 && exp.body.code === 'LICENSE_EXPIRED', 'lisansı biten şirket kullanılamaz');
  ok((await call('POST', '/auth/login', { username: 'abc.satici', password: 'Satici123', company_token: ct })).body.code === 'LICENSE_EXPIRED', 'lisansı biten şirkete giriş yapılamaz');
  await call('PATCH', `/admin/companies/${co.id}`, { license_until: '2099-12-31' }, sa);
  await call('PATCH', `/admin/users/${sel.body.id}`, { active: false }, sa);
  ok((await call('GET', '/auth/me', null, st2)).status === 401, 'pasif yapılan kullanıcının oturumu kapanır');
  ok((await call('POST', '/auth/login', { username: 'abc.satici', password: 'Satici123', company_token: ct })).body.code === 'USER_INACTIVE', 'pasif kullanıcı giriş yapamaz');

  ok((await call('POST', '/auth/change-password', { old_password: 'Admin1234', new_password: 'YeniSifre99' }, at)).status === 200, 'şifre değiştirme');
  ok((await call('POST', '/auth/login', { username: 'abc.admin', password: 'YeniSifre99', company_token: ct })).status === 200, 'yeni şifreyle giriş');
  ok((await call('GET', '/admin/audit', null, sa)).body.length > 5, 'işlem kaydı tutuluyor');
  await call('PATCH', `/admin/companies/${co.id}`, { password: 'yeni1' }, sa);
  ok((await call('POST', '/auth/company-check', { company_token: ct })).status === 401, 'şirket şifresi değişince cihazların şirket oturumu kapanır');
  for (let i = 0; i < 11; i++) await call('POST', '/auth/login', { username: 'kaba', password: 'x' });
  ok((await call('POST', '/auth/login', { username: 'kaba', password: 'x' })).status === 429, 'kaba kuvvet denemesi engellenir');
} finally {
  srv.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(fails ? `${fails} test başarısız` : 'Tüm testler geçti');
process.exit(fails ? 1 : 0);
