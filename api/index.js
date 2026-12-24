// Brickly — Vercel serverless API, koʻp mijozli (multi-tenant) platforma.
// Rollar: owner (platforma egasi — Admin panel), mijoz ichida: admin, menejer, kassir, omborchi.
// Maʼlumotlar maxfiy Vercel Blob'da:
//   users.json            — barcha foydalanuvchilar (login global noyob, tenant maydoni bilan)
//   tenants.json          — mijoz kompaniyalar
//   t/<tenant>/sections/<boʻlim>.json, t/<tenant>/log.json — mijozning oʻz maʼlumotlari
//   log.json              — platforma jurnali (owner)
import { get, put, del, list } from '@vercel/blob';
import crypto from 'node:crypto';
// AI kutubxonasi faqat /api/plan-ai da kerak boʻlganda yuklanadi (sovuq ishga tushish tezroq)

// "integrations" — tokenlar/kalitlar: faqat admin oʻqiydi va yozadi (boshqa rollarga umuman berilmaydi)
const SECTIONS = ['meta', 'projects', 'leads', 'deals', 'payments', 'materials', 'moves', 'plans', 'integrations'];
const ROLES = {
  owner: { read: [], write: [] },
  admin: { read: SECTIONS, write: SECTIONS },
  menejer: { read: ['meta', 'projects', 'leads', 'deals', 'payments', 'plans'], write: ['projects', 'leads', 'deals', 'payments'] },
  kassir: { read: ['meta', 'projects', 'deals', 'payments'], write: ['deals', 'payments'] },
  omborchi: { read: ['meta', 'projects', 'materials', 'moves', 'plans'], write: ['materials', 'moves'] },
};
const TENANT_ROLES = ['admin', 'menejer', 'kassir', 'omborchi'];
const SESSION_HOURS = 12;
const LOGIN_RE = /^[a-z0-9._-]{3,32}$/;
const MIN_PW = 8;

/* ---------- Blob + xotira keshi ----------
   Funksiya nusxasi qayta ishlatilganda (Fluid compute) oʻqilgan fayllar xotirada qoladi.
   maxAgeMs ichida — umuman soʻrov yoʻq; undan keyin — ETag bilan "oʻzgarganmi?" tekshiruvi (304 → tanasiz, tez). */
/* Ikki ombor: eski (Vashington, BLOB_STORE_ID) va yangi (Frankfurt, BLOB_EU_STORE_ID).
   Yangi omborda "migrated.json" paydo boʻlgach — sayt butunlay Frankfurtga oʻtadi (qaytmaydi). */
const OLD_STORE = process.env.BLOB_STORE_ID || undefined;
const NEW_STORE = process.env.BLOB_EU_STORE_ID || undefined;
let movedToNew = false;
let STORE = OLD_STORE; // joriy soʻrov uchun faol ombor
async function pickStore() {
  if (NEW_STORE && !movedToNew) {
    try { const r = await get('migrated.json', { access: 'private', useCache: false, storeId: NEW_STORE }); if (r && r.statusCode === 200) movedToNew = true; } catch { /* hali yoʻq */ }
  }
  STORE = movedToNew ? NEW_STORE : OLD_STORE;
}
const CACHE = new Map(); // "<ombor>|<pathname>" -> { text, etag, at } | { missing: true, at }
const ck = p => `${STORE || 'default'}|${p}`;
const isNotFound = e => /not ?found/i.test(String(e?.name) + String(e?.message));
async function readBlob(pathname, maxAgeMs = 0) {
  const key = ck(pathname);
  const c = CACHE.get(key);
  if (c && Date.now() - c.at < maxAgeMs) return c.missing ? null : c;
  try {
    const r = await get(pathname, { access: 'private', useCache: false, ifNoneMatch: c && !c.missing ? c.etag : undefined, storeId: STORE });
    if (!r) { CACHE.set(key, { missing: true, at: Date.now() }); return null; }
    if (r.statusCode === 304 && c && !c.missing) { c.at = Date.now(); return c; }
    if (r.statusCode !== 200) return null;
    const v = { text: await new Response(r.stream).text(), etag: r.blob.etag, at: Date.now() };
    if (CACHE.size > 800) CACHE.clear();
    CACHE.set(key, v);
    return v;
  } catch (e) {
    if (isNotFound(e)) { CACHE.set(key, { missing: true, at: Date.now() }); return null; }
    throw e;
  }
}
async function writeBlob(pathname, text) {
  const r = await put(pathname, text, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json', storeId: STORE });
  const etag = r.etag || String(Date.now());
  CACHE.set(ck(pathname), { text, etag, at: Date.now() });
  return etag;
}
// Eski ombordagi barcha fayllarni yangisiga nusxalash (8 tadan parallel)
async function migrateStores() {
  let cursor, files = 0, bytes = 0;
  do {
    const r = await list({ cursor, limit: 1000, storeId: OLD_STORE });
    const items = r.blobs.filter(b => b.pathname !== 'migrated.json');
    for (let i = 0; i < items.length; i += 8) {
      await Promise.all(items.slice(i, i + 8).map(async b => {
        const g = await get(b.pathname, { access: 'private', useCache: false, storeId: OLD_STORE });
        if (!g || g.statusCode !== 200) return;
        const buf = Buffer.from(await new Response(g.stream).arrayBuffer());
        await put(b.pathname, buf, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: g.blob.contentType || 'application/octet-stream', storeId: NEW_STORE });
        files++; bytes += buf.length;
      }));
    }
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return { files, bytes };
}
async function readJson(pathname, fallback, maxAgeMs = 0) { const b = await readBlob(pathname, maxAgeMs); if (!b) return fallback; try { return JSON.parse(b.text); } catch { return fallback; } }
const secPath = (t, s) => `t/${t}/sections/${s}.json`;

/* Eskiz.uz SMS API: email + secret → bearer token (~30 kun), xotirada keshlanadi; 401 bo'lsa yangisi olinib, so'rov bir marta qaytariladi */
const ESKIZ = 'https://notify.eskiz.uz/api';
const eskizTok = new Map();
async function eskizLogin(ez) {
  const fd = new FormData(); fd.set('email', ez.email); fd.set('password', ez.secret);
  const r = await fetch(`${ESKIZ}/auth/login`, { method: 'POST', body: fd, signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.data?.token) throw new Error('Eskiz: ' + (j.message || `login ${r.status}`));
  eskizTok.set(ez.email + '|' + ez.secret, j.data.token);
  return j.data.token;
}
async function eskizSend(ez, phone, message) {
  const k = ez.email + '|' + ez.secret;
  const go = async t => {
    const fd = new FormData(); fd.set('mobile_phone', phone); fd.set('message', message); fd.set('from', ez.sender || '4546');
    const r = await fetch(`${ESKIZ}/message/sms/send`, { method: 'POST', body: fd, headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(15000) });
    return { r, j: await r.json().catch(() => ({})) };
  };
  let { r, j } = await go(eskizTok.get(k) || await eskizLogin(ez));
  if (r.status === 401) ({ r, j } = await go(await eskizLogin(ez)));
  if (!r.ok || !j.id) { const m = j.message; throw new Error('Eskiz: ' + (typeof m === 'string' ? m : m ? JSON.stringify(m) : `send ${r.status}`)); }
  return { id: String(j.id), status: j.status || 'waiting' };
}
// Foydalanuvchi/mijoz roʻyxati 5 soniya keshlanadi (bloklash boshqa nusxalarda 5 s ichida kuchga kiradi)
const loadUsers = () => readJson('users.json', [], 5000);
const saveUsers = u => writeBlob('users.json', JSON.stringify(u));
const loadTenants = () => readJson('tenants.json', [], 5000);
const saveTenants = t => writeBlob('tenants.json', JSON.stringify(t));
const nowTashkent = () => new Date(Date.now() + 5 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
async function log(s, action, tenant = s?.tenant) {
  try {
    const path = tenant ? `t/${tenant}/log.json` : 'log.json';
    const arr = await readJson(path, []);
    arr.push(`${nowTashkent()}\t${s ? s.login : '-'}\t${s ? s.role : '-'}\t${action}`);
    await writeBlob(path, JSON.stringify(arr.slice(-500)));
  } catch { /* jurnal xatosi asosiy amalni toʻxtatmaydi */ }
}

/* ---------- Maxfiy kalitlar (avtomatik, Blob'da) ---------- */
let SECRET = process.env.SESSION_SECRET || '';
let SETUP_CODE = process.env.BRICKLY_SETUP_CODE || '';
let OWNER_KEY = '';   // maxfiy admin havolasi kaliti (64 belgi) — havolani bosgan kishi platforma egasi boʻlib kiradi
const newOwnerKey = () => crypto.randomBytes(48).toString('base64url');
async function ensureConfig() {
  if (SECRET.length >= 32 && SETUP_CODE && OWNER_KEY) return;
  let cfg = await readJson('config.json', null);
  if (!cfg?.sessionSecret || !cfg?.setupCode || !cfg?.ownerKey) {
    cfg = { sessionSecret: cfg?.sessionSecret || crypto.randomBytes(48).toString('base64url'), setupCode: cfg?.setupCode || crypto.randomBytes(6).toString('hex').toUpperCase(), ownerKey: cfg?.ownerKey || newOwnerKey() };
    await writeBlob('config.json', JSON.stringify(cfg));
  }
  if (SECRET.length < 32) SECRET = cfg.sessionSecret;
  if (!SETUP_CODE) SETUP_CODE = cfg.setupCode;
  OWNER_KEY = cfg.ownerKey;
}
async function rotateOwnerKey() {
  const cfg = await readJson('config.json', {});
  cfg.ownerKey = newOwnerKey();
  await writeBlob('config.json', JSON.stringify(cfg));
  OWNER_KEY = cfg.ownerKey;
}
const ownerLink = req => `${new URL(req.url).origin}/api/owner-link?k=${OWNER_KEY}`;

/* ---------- Parol va sessiya ---------- */
const hashPw = (pw, salt) => crypto.pbkdf2Sync(String(pw), Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
const newSalt = () => crypto.randomBytes(16).toString('base64');
const setPw = (u, pw) => { u.salt = newSalt(); u.hash = hashPw(pw, u.salt); };
const sign = data => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// Ikki panel — ikki alohida sessiya cookie'si: admin panel (/admin) → "bsadm" (faqat owner),
// foydalanuvchi paneli (/) → "bsid" (mijoz xodimlari). Frontend qaysi paneldaligini X-Panel sarlavhasida yuboradi.
const cookieName = u => (u.role === 'owner' ? 'bsadm' : 'bsid');
const panelCookie = req => (req.headers.get('x-panel') === 'admin' ? 'bsadm' : 'bsid');
function makeCookie(u, hours = SESSION_HOURS) {
  const payload = Buffer.from(JSON.stringify({ login: u.login, role: u.role, tenant: u.tenant || null, k: u.role === 'owner' ? OWNER_KEY.slice(0, 8) : undefined, exp: Date.now() + hours * 3600e3 })).toString('base64url');
  return `${cookieName(u)}=${payload}.${sign(payload)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${hours * 3600}`;
}
const clearCookie = req => `${panelCookie(req)}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
async function getSession(req, users, tenants) {
  const name = panelCookie(req);
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.get('cookie') || '');
  if (!m) return null;
  const [payload, sig] = m[1].split('.');
  if (!payload || !sig || !eq(sign(payload), sig)) return null;
  let s; try { s = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!(s.exp > Date.now()) || !ROLES[s.role]) return null;
  if ((s.role === 'owner') !== (name === 'bsadm')) return null; // owner faqat admin panelda, xodimlar faqat foydalanuvchi panelida
  // Admin havolasi yangilansa — eski havola orqali ochilgan barcha egasi sessiyalari bekor
  if (s.role === 'owner' && s.k !== OWNER_KEY.slice(0, 8)) return null;
  // foydalanuvchi yoki mijoz oʻchirilgan / bloklangan / roli oʻzgargan boʻlsa sessiya bekor
  const u = users.find(x => x.login === s.login);
  if (!u || !u.active || u.role !== s.role || (u.tenant || null) !== (s.tenant || null)) return null;
  let tenant = null;
  if (u.tenant) { tenant = tenants.find(t => t.id === u.tenant); if (!tenant || !tenant.active) return null; }
  return { login: u.login, name: u.name, role: u.role, tenant: u.tenant || null, tenantInfo: tenant };
}

/* ---------- Javoblar ---------- */
const json = (obj, status = 200, headers = {}) => new Response(typeof obj === 'string' ? obj : JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
const err = (status, msg) => json({ error: msg }, status);
const publicUser = u => ({ login: u.login, name: u.name, role: u.role, active: !!u.active });
// Profil (ism, familiya, rasm) — profiles.json: { login: { first, last, name, photo } } (login global noyob)
const loadProfiles = () => readJson('profiles.json', {}, 5000);
async function meJson(s, users) {
  const profs = await loadProfiles();
  const p = profs[s.login] || {};
  const staff = s.tenant ? users.filter(u => u.tenant === s.tenant && u.active).map(u => ({ name: u.name, role: u.role })) : [];
  const t = s.tenantInfo;
  return {
    user: { login: s.login, name: p.name || s.name, role: s.role, first: p.first || '', last: p.last || '', photo: p.photo || '' },
    perms: ROLES[s.role], staff, tenant: t ? { id: t.id, name: t.name, demo: !!t.demo } : null,
  };
}
async function body(req) { try { return await req.json(); } catch { return {}; } }
const slow = ms => new Promise(r => setTimeout(r, ms));

// Admin boʻlmagan rol obyekt tuzilmasi, narx va "sotuvda emas" holatini oʻzgartira olmaydi
function projSig(arr) {
  let s = '';
  for (const p of arr || []) {
    s += `P|${p.id}|${p.name}|${p.address}|${p.deadline};`;
    for (const b of p.blocks || []) {
      s += `B|${b.id}|${b.name}|${b.floors}|${b.perFloor}|${b.pricePerM2};`;
      for (const a of b.apartments || []) s += `${a.id}|${a.num}|${a.floor}|${a.rooms}|${a.area}|${a.price}|${a.status === 'blocked'};`;
    }
  }
  return s;
}

/* ---------- Router ---------- */
async function handle(req) {
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return err(500, 'Server sozlanmagan: Vercel Blob ombori ulanmagan');
  await pickStore();
  await ensureConfig();
  const url = new URL(req.url);
  const path = '/api/' + (url.searchParams.get('__p') ?? url.pathname.replace(/^\/api\/?/, ''));
  const m = req.method;
  const [users, tenants] = await Promise.all([loadUsers(), loadTenants()]);

  if (path === '/api/me' && m === 'GET') {
    const s = await getSession(req, users, tenants);
    if (s) return json(await meJson(s, users));
    // Platforma egasi hali kirmagan boʻlsa — maxfiy admin havolasi faqat Vercel → Logs da koʻrinadi
    if (!users.some(u => u.role === 'owner')) console.log(`BRICKLY ADMIN LINK: ${ownerLink(req)}`);
    return json({ user: null });
  }

  // Maxfiy admin havolasi: ?k=<kalit> boʻlsa — parolsiz platforma egasi boʻlib kiradi.
  // Kalitsiz ochilsa — havola qaytadan Vercel Logs ga yoziladi (yoʻqotib qoʻyilgan boʻlsa tiklash uchun).
  if (path === '/api/owner-link' && m === 'GET') {
    const k = String(url.searchParams.get('k') || '');
    if (!k) {
      console.log(`BRICKLY ADMIN LINK: ${ownerLink(req)}`);
      return new Response('Admin havolasi Vercel → brickly → Logs sahifasiga yozildi ("BRICKLY ADMIN LINK" qatori).', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
    }
    if (!eq(k, OWNER_KEY)) { await log(null, 'admin havolasi: notoʻgʻri kalit', null); await slow(800); return new Response(null, { status: 302, headers: { Location: '/', 'Cache-Control': 'no-store' } }); }
    let u = users.find(x => x.role === 'owner');
    if (!u) { u = { login: 'owner', name: 'Platforma egasi', role: 'owner', tenant: null, active: true, createdAt: nowTashkent() }; await saveUsers([...users, u]); }
    if (!u.active) { u.active = true; await saveUsers(users); }
    await log(u, 'admin havolasi orqali kirdi', null);
    return new Response(null, { status: 302, headers: { Location: '/admin', 'Set-Cookie': makeCookie(u, 24 * 30), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }

  if (path === '/api/setup' && m === 'POST') {
    if (users.some(u => u.role === 'owner')) return err(403, 'Platforma egasi allaqachon yaratilgan');
    const b = await body(req);
    if (!eq(String(b.code || '').trim().toUpperCase(), SETUP_CODE)) { await log(null, 'setup: notoʻgʻri kod', null); await slow(800); return err(403, 'Sozlash kodi notoʻgʻri. U Vercel → Logs da “BRICKLY SETUP CODE:” dan keyin turadi (12 ta harf/raqam).'); }
    const login = String(b.login || '').trim().toLowerCase();
    if (!LOGIN_RE.test(login) || String(b.password || '').length < MIN_PW) return err(400, `Login 3–32 belgi (a-z, 0-9, . _ -), parol kamida ${MIN_PW} belgi`);
    if (users.some(u => u.login === login)) return err(400, 'Bu login band');
    const u = { login, name: String(b.name || '').trim() || login, role: 'owner', tenant: null, active: true, createdAt: nowTashkent() };
    setPw(u, b.password);
    await saveUsers([...users, u]); await log(u, 'setup: platforma egasi yaratildi', null);
    return json(await meJson({ ...u, tenantInfo: null }, users), 200, { 'Set-Cookie': makeCookie(u) });
  }

  if (path === '/api/login' && m === 'POST') {
    const b = await body(req);
    const key = String(b.login || '').trim().toLowerCase();
    const u = users.find(x => x.login === key && x.role !== 'owner'); // owner parol bilan emas, faqat admin havolasi orqali kiradi
    if (u && u.hash && u.salt && eq(hashPw(b.password || '', u.salt), u.hash)) {
      if (!u.active) { await slow(400); return err(403, 'Hisobingiz bloklangan. Administratorga murojaat qiling.'); }
      const t = u.tenant ? tenants.find(x => x.id === u.tenant) : null;
      if (u.tenant && (!t || !t.active)) { await slow(400); return err(403, 'Kompaniyangiz hisobi faol emas. Brickly bilan bogʻlaning.'); }
      await log(u, 'login', u.tenant);
      return json(await meJson({ ...u, tenantInfo: t }, users), 200, { 'Set-Cookie': makeCookie(u) });
    }
    await log(null, `login xato: ${key.slice(0, 40)}`, null);
    await slow(700);
    return err(401, 'Login yoki parol notoʻgʻri');
  }

  const s = await getSession(req, users, tenants);
  if (!s) return json({ error: 'Avval tizimga kiring' }, 401, { 'Set-Cookie': clearCookie(req) });

  if (path === '/api/logout' && m === 'POST') {
    await log(s, 'logout');
    return json({ ok: true }, 200, { 'Set-Cookie': clearCookie(req) });
  }

  if (path === '/api/password' && m === 'POST') {
    const b = await body(req);
    const u = users.find(x => x.login === s.login);
    if (!u || !eq(hashPw(b.old || '', u.salt), u.hash)) return err(400, 'Joriy parol notoʻgʻri');
    if (String(b.new || '').length < MIN_PW) return err(400, `Yangi parol kamida ${MIN_PW} belgi`);
    setPw(u, b.new); await saveUsers(users); await log(s, 'parolni oʻzgartirdi');
    return json({ ok: true });
  }

  if (path === '/api/profile' && m === 'POST') {
    const b = await body(req);
    const first = String(b.first || '').trim(), last = String(b.last || '').trim(), photo = String(b.photo || '');
    if (!first || first.length > 40 || last.length > 40) return err(400, 'Ism 1–40 belgi, familiya 40 belgigacha');
    if (photo && (photo.length > 150000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo))) return err(400, 'Rasm notoʻgʻri yoki juda katta');
    const name = `${first} ${last}`.trim();
    const profs = await loadProfiles();
    profs[s.login] = { first, last, name, photo };
    await writeBlob('profiles.json', JSON.stringify(profs));
    const u = users.find(x => x.login === s.login);
    if (u && u.name !== name) { u.name = name; await saveUsers(users); }
    await log(s, 'profilni yangiladi');
    return json(await meJson({ ...s, name }, users));
  }

  /* ===== Platforma egasi: Admin panel ===== */
  if (path.startsWith('/api/owner/')) {
    if (s.role !== 'owner') return err(403, 'Faqat platforma egasi');
    const sub = path.slice(11);

    if (sub === 'tenants' && m === 'GET') {
      return json(tenants.filter(t => !t.deleted).map(t => {
        const tu = users.filter(u => u.tenant === t.id);
        const adm = tu.find(u => u.role === 'admin');
        return { id: t.id, name: t.name, active: !!t.active, demo: !!t.demo, createdAt: t.createdAt, note: t.note || '', adminLogin: adm?.login || '', adminName: adm?.name || '', users: tu.length, activeUsers: tu.filter(u => u.active).length };
      }));
    }
    if (sub === 'tenants' && m === 'POST') {
      const b = await body(req);
      const name = String(b.name || '').trim().slice(0, 80);
      const login = String(b.adminLogin || '').trim().toLowerCase();
      if (!name) return err(400, 'Kompaniya nomini kiriting');
      if (!LOGIN_RE.test(login)) return err(400, 'Admin login 3–32 belgi: a-z, 0-9, . _ -');
      if (users.some(u => u.login === login)) return err(400, `“${login}” login band — boshqasini tanlang`);
      if (String(b.password || '').length < MIN_PW) return err(400, `Parol kamida ${MIN_PW} belgi`);
      const t = { id: crypto.randomBytes(6).toString('hex'), name, active: true, demo: !!b.demo, createdAt: nowTashkent(), note: String(b.note || '').slice(0, 200) };
      const u = { login, name: String(b.adminName || '').trim() || name, role: 'admin', tenant: t.id, active: true, createdAt: nowTashkent() };
      setPw(u, b.password);
      await saveTenants([...tenants, t]); await saveUsers([...users, u]);
      await log(s, `mijoz yaratildi: ${name} (admin: ${login})`, null);
      return json({ ok: true, id: t.id });
    }
    if (sub === 'tenants/update' && m === 'POST') {
      const b = await body(req);
      const t = tenants.find(x => x.id === b.id && !x.deleted); if (!t) return err(404, 'Mijoz topilmadi');
      if (typeof b.active === 'boolean') t.active = b.active;
      if (typeof b.name === 'string' && b.name.trim()) t.name = b.name.trim().slice(0, 80);
      if (typeof b.note === 'string') t.note = b.note.slice(0, 200);
      await saveTenants(tenants);
      await log(s, `mijoz yangilandi: ${t.name}${typeof b.active === 'boolean' ? (b.active ? ' — faollashtirildi' : ' — bloklandi') : ''}`, null);
      return json({ ok: true });
    }
    if (sub === 'tenants/password' && m === 'POST') {
      const b = await body(req);
      const t = tenants.find(x => x.id === b.id && !x.deleted); if (!t) return err(404, 'Mijoz topilmadi');
      const u = users.find(x => x.tenant === t.id && (b.login ? x.login === b.login : x.role === 'admin'));
      if (!u) return err(404, 'Foydalanuvchi topilmadi');
      if (String(b.password || '').length < MIN_PW) return err(400, `Parol kamida ${MIN_PW} belgi`);
      setPw(u, b.password); u.active = true; await saveUsers(users);
      await log(s, `parol tiklandi: ${t.name} / ${u.login}`, null);
      return json({ ok: true, login: u.login });
    }
    if (sub === 'tenants' && m === 'DELETE') {
      const id = url.searchParams.get('id');
      const t = tenants.find(x => x.id === id && !x.deleted); if (!t) return err(404, 'Mijoz topilmadi');
      t.deleted = true; t.active = false;
      await saveTenants(tenants); await saveUsers(users.filter(u => u.tenant !== id));
      try { await del([...SECTIONS.map(sec => secPath(id, sec)), `t/${id}/log.json`], { storeId: STORE }); } catch { /* fayllar boʻlmasa ham davom etamiz */ }
      await log(s, `mijoz oʻchirildi: ${t.name}`, null);
      return json({ ok: true });
    }
    if (sub === 'log' && m === 'GET') return json((await readJson('log.json', [])).slice(-300).reverse());
    if (sub === 'link' && m === 'GET') return json({ link: ownerLink(req) });
    if (sub === 'storage' && m === 'GET') return json({ euConnected: !!NEW_STORE, moved: movedToNew, region: movedToNew ? 'Frankfurt (fra1)' : 'Vashington (iad1)' });
    if (sub === 'migrate' && m === 'POST') {
      if (!NEW_STORE) return err(400, 'Frankfurt ombori (BLOB_EU_STORE_ID) ulanmagan');
      if (movedToNew) return json({ ok: true, already: true });
      const t0 = Date.now();
      const r = await migrateStores();
      await put('migrated.json', JSON.stringify({ at: nowTashkent(), ...r }), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json', storeId: NEW_STORE });
      movedToNew = true; STORE = NEW_STORE; CACHE.clear();
      await log(s, `maʼlumotlar Frankfurtga koʻchirildi: ${r.files} fayl, ${Math.round(r.bytes / 1024)} KB, ${Math.round((Date.now() - t0) / 1000)} s`, null);
      return json({ ok: true, ...r, seconds: Math.round((Date.now() - t0) / 1000) });
    }
    if (sub === 'link/rotate' && m === 'POST') {
      await rotateOwnerKey();
      await log(s, 'admin havolasi yangilandi (eskisi bekor qilindi)', null);
      return json({ link: ownerLink(req) }, 200, { 'Set-Cookie': makeCookie(users.find(x => x.login === s.login), 24 * 30) });
    }
    return err(404, 'Topilmadi');
  }

  /* ===== Mijoz ichidagi API ===== */
  if (!s.tenant) return err(403, 'Bu boʻlim mijoz hisoblari uchun');
  const T = s.tenant;

  if ((path === '/api/db' || path === '/api/ver') && m === 'GET') {
    const secs = ROLES[s.role].read;
    const blobs = await Promise.all(secs.map(sec => readBlob(secPath(T, sec))));
    const ver = Object.fromEntries(secs.map((sec, i) => [sec, blobs[i]?.etag || '0']));
    if (path === '/api/ver') return json(ver);
    return json(`{${secs.map((sec, i) => `"${sec}":${blobs[i]?.text || 'null'}`).join(',')},"_ver":${JSON.stringify(ver)}}`);
  }

  // Bir nechta boʻlimni BITTA soʻrovda saqlash: avval hammasining versiyasi tekshiriladi, keyin parallel yoziladi
  if (path === '/api/db/batch' && m === 'POST') {
    const text = await req.text();
    if (text.length > 6_000_000) return err(413, 'Maʼlumot juda katta');
    let b; try { b = JSON.parse(text); } catch { return err(400, 'JSON kutilgan'); }
    const data = b?.sections && typeof b.sections === 'object' ? b.sections : {};
    const secs = Object.keys(data);
    if (!secs.length) return json({ ok: true, ver: {} });
    for (const sec of secs) {
      if (!SECTIONS.includes(sec)) return err(404, 'Nomaʼlum boʻlim: ' + sec);
      if (!ROLES[s.role].write.includes(sec)) { await log(s, `RAD ETILDI: ${sec} ga yozish`); return err(403, 'Bu boʻlimni oʻzgartirishga ruxsatingiz yoʻq'); }
      if (typeof data[sec] !== 'object' || data[sec] === null) return err(400, 'JSON kutilgan');
    }
    const curs = await Promise.all(secs.map(sec => readBlob(secPath(T, sec))));
    const base = b.base || {};
    const conflicts = secs.filter((sec, i) => base[sec] && base[sec] !== (curs[i]?.etag || '0'));
    if (conflicts.length) { await log(s, `TOʻQNASHUV: ${conflicts.join(', ')}`); return json({ error: 'Maʼlumotni boshqa xodim oʻzgartirdi', conflicts }, 409); }
    const pi = secs.indexOf('projects');
    if (pi >= 0 && s.role !== 'admin' && curs[pi]) {
      let old = []; try { old = JSON.parse(curs[pi].text); } catch { }
      if (projSig(old) !== projSig(data.projects)) { await log(s, 'RAD ETILDI: obyekt tuzilmasi/narxini oʻzgartirish'); return err(403, 'Narx va obyekt tuzilmasini faqat administrator oʻzgartiradi'); }
    }
    const vers = await Promise.all(secs.map(sec => writeBlob(secPath(T, sec), JSON.stringify(data[sec]))));
    return json({ ok: true, ver: Object.fromEntries(secs.map((sec, i) => [sec, vers[i]])) });
  }

  if (path.startsWith('/api/db/') && m === 'POST') {
    const sec = path.slice(8);
    if (!SECTIONS.includes(sec)) return err(404, 'Nomaʼlum boʻlim');
    if (!ROLES[s.role].write.includes(sec)) { await log(s, `RAD ETILDI: ${sec} ga yozish`); return err(403, 'Bu boʻlimni oʻzgartirishga ruxsatingiz yoʻq'); }
    const text = await req.text();
    if (text.length > 4_000_000) return err(413, 'Maʼlumot juda katta');
    let data; try { data = JSON.parse(text); } catch { return err(400, 'JSON kutilgan'); }
    if (typeof data !== 'object' || data === null) return err(400, 'JSON kutilgan');
    const cur = await readBlob(secPath(T, sec));
    const base = req.headers.get('x-base-ver');
    const curVer = cur?.etag || '0';
    if (base && base !== curVer) { await log(s, `TOʻQNASHUV: ${sec}`); return json({ error: 'Maʼlumotni boshqa xodim oʻzgartirdi', ver: curVer }, 409); }
    if (sec === 'projects' && s.role !== 'admin' && cur) {
      let old = []; try { old = JSON.parse(cur.text); } catch { }
      if (projSig(old) !== projSig(data)) { await log(s, 'RAD ETILDI: obyekt tuzilmasi/narxini oʻzgartirish'); return err(403, 'Narx va obyekt tuzilmasini faqat administrator oʻzgartiradi'); }
    }
    const ver = await writeBlob(secPath(T, sec), text);
    return json({ ok: true, ver });
  }

  if (path === '/api/legacy' && m === 'GET') return json('null');

  // Telegram shaxsiy akkaunt (Ilm Town TelegramSection oqimi): QR / telefon → kod → 2FA → chiqish.
  // Kalitlar: TELEGRAM_API_ID / TELEGRAM_API_HASH (my.telegram.org). Sessiya shifrlangan holda t/<mijoz>/tg/<login>.json da.
  if (path === '/api/telegram/auth' && (m === 'GET' || m === 'POST')) {
    const { telegramAuth } = await import('../lib/telegram.js');
    const p = `t/${T}/tg/${s.login}.json`;
    const store = {
      get: () => readJson(p, null),
      put: a => writeBlob(p, JSON.stringify(a)),
      del: async () => { try { await del([p], { storeId: STORE }); } catch { } CACHE.delete(ck(p)); },
    };
    const r = await telegramAuth({ method: m, body: m === 'POST' ? await body(req) : {}, store, secret: SECRET });
    if (m === 'POST' && r.status === 200 && r.body?.next === 'done') await log(s, 'Telegram akkaunt ulandi');
    return json(r.body, r.status);
  }

  /* ===== Inbox: Telegram yozishmalari (Ilm Town store/sendText/saveOutgoing bo'yicha) =====
     t/<mijoz>/inbox.json — suhbatlar ro'yxati; t/<mijoz>/msgs/<suhbat>.json — xabarlar (oxirgi 500 ta).
     Suhbat egasi — Telegram'ni ulagan xodim; admin hamma suhbatni ko'radi, qolganlar faqat o'zinikini. */
  const tgPath = login => `t/${T}/tg/${login}.json`;
  const inboxPath = `t/${T}/inbox.json`;
  const msgsPath = id => `t/${T}/msgs/${id}.json`;
  const canSee = c => s.role === 'admin' || c.owner === s.login;
  async function applyTg(login, batches) {
    const ib = await readJson(inboxPath, { convs: [] });
    for (const b of batches) {
      const id = `tg_${login}_${b.peer}`;
      let c = ib.convs.find(x => x.id === id);
      // CRM'da hali yo'q chat faqat mijozning o'zi yozganda paydo bo'ladi
      if (!c && !b.messages.some(x => x.from === 'them')) continue;
      const old = await readJson(msgsPath(id), []);
      const byId = new Map(old.map(x => [String(x.id), x]));
      const incomingNew = b.messages.filter(x => x.from === 'them' && !byId.has(String(x.id)));
      for (const x of b.messages) byId.set(String(x.id), { ...byId.get(String(x.id)), ...x });
      const all = [...byId.values()].sort((a, z) => String(a.at).localeCompare(String(z.at))).slice(-500);
      await writeBlob(msgsPath(id), JSON.stringify(all));
      if (!c) { c = { id, channel: 'telegram', owner: login, unread: 0, createdAt: new Date().toISOString() }; ib.convs.push(c); }
      const last = all[all.length - 1];
      const lastMine = [...all].reverse().find(x => x.from === 'me');
      Object.assign(c, {
        name: b.name, handle: b.handle, peer: b.peer, accessHash: b.accessHash || c.accessHash,
        lastAt: last.at, lastText: last.text, lastFrom: last.from,
        // telefondan javob yozilsa — chat o'qilgan hisoblanadi
        unread: lastMine && lastMine.at >= last.at ? 0 : (c.unread || 0) + incomingNew.length,
      });
    }
    await writeBlob(inboxPath, JSON.stringify(ib));
  }

  if (path === '/api/inbox' && m === 'GET') {
    const [ib, acc] = await Promise.all([readJson(inboxPath, { convs: [] }), readJson(tgPath(s.login), null)]);
    return json({
      convs: ib.convs.filter(canSee).sort((a, z) => String(z.lastAt || '').localeCompare(String(a.lastAt || ''))),
      tg: acc ? { status: acc.status, name: acc.name || '', username: acc.username || '', error: acc.error || null, syncedAt: acc.syncedAt || null } : null,
      configured: !!(process.env.TELEGRAM_API_ID && process.env.TELEGRAM_API_HASH),
    });
  }
  if (path === '/api/inbox/messages' && m === 'GET') {
    const id = String(url.searchParams.get('c') || '');
    const ib = await readJson(inboxPath, { convs: [] });
    const c = ib.convs.find(x => x.id === id);
    if (!c || !canSee(c)) return err(404, 'Suhbat topilmadi');
    return json({ conv: c, messages: await readJson(msgsPath(id), []) });
  }
  if ((path === '/api/inbox/read' || path === '/api/inbox/link') && m === 'POST') {
    const b = await body(req);
    const ib = await readJson(inboxPath, { convs: [] });
    const c = ib.convs.find(x => x.id === b.c);
    if (!c || !canSee(c)) return err(404, 'Suhbat topilmadi');
    if (path === '/api/inbox/read') { if (!c.unread) return json({ ok: true }); c.unread = 0; }
    else c.leadId = String(b.leadId || '').slice(0, 40) || undefined;
    await writeBlob(inboxPath, JSON.stringify(ib));
    return json({ ok: true });
  }
  if (path === '/api/telegram/sync' && m === 'POST') {
    const acc = await readJson(tgPath(s.login), null);
    if (!acc || acc.status !== 'active') return json({ skipped: true });
    if ((acc.lockUntil || 0) > Date.now() || (acc.syncedAt && Date.now() - acc.syncedAt < 4000)) return json({ skipped: true });
    await writeBlob(tgPath(s.login), JSON.stringify({ ...acc, lockUntil: Date.now() + 50000 }));
    const { telegramSync } = await import('../lib/telegram.js');
    try {
      const r = await telegramSync({ acc, secret: SECRET, saveAcc: a => writeBlob(tgPath(s.login), JSON.stringify({ ...a, lockUntil: 0 })), apply: batches => applyTg(s.login, batches) });
      return json(r);
    } catch (e) { return err(502, e.message); }
  }
  if (path === '/api/telegram/send' && m === 'POST') {
    const b = await body(req);
    const text = String(b.text || '').trim();
    if (!text) return err(400, 'Boʻsh xabar');
    if (text.length > 4096) return err(400, 'Xabar juda uzun (4096 belgigacha)');
    const ib = await readJson(inboxPath, { convs: [] });
    const c = ib.convs.find(x => x.id === b.c);
    if (!c || !canSee(c)) return err(404, 'Suhbat topilmadi');
    // javob suhbat kelgan akkauntdan ketadi (admin boshqa xodimning chatiga yozsa ham)
    const acc = await readJson(tgPath(c.owner), null);
    if (acc?.status !== 'active') return err(409, 'Telegram akkaunt ulanmagan');
    const { telegramSend } = await import('../lib/telegram.js');
    try {
      const r = await telegramSend({ acc, peer: c.peer, accessHash: c.accessHash, text, secret: SECRET });
      const msg = { id: r.id, from: 'me', text, at: r.at, by: s.name || s.login };
      const msgs = await readJson(msgsPath(c.id), []);
      await writeBlob(msgsPath(c.id), JSON.stringify([...msgs, msg].slice(-500)));
      const ib2 = await readJson(inboxPath, { convs: [] });
      const c2 = ib2.convs.find(x => x.id === c.id);
      if (c2) { Object.assign(c2, { lastAt: msg.at, lastText: text, lastFrom: 'me', unread: 0 }); await writeBlob(inboxPath, JSON.stringify(ib2)); }
      return json({ message: msg });
    } catch (e) { return err(502, e.message); }
  }

  // SMS (Ilm Town lib/server/eskiz.ts bo'yicha): kalitlar mijozning Integratsiyalar → SMS Eskiz.uz bo'limida.
  // Lid kartasidagi tarix qatorini brauzer yozadi; bu yerda — faqat yuborish va jurnal.
  if (path === '/api/sms/send' && m === 'POST') {
    if (!ROLES[s.role].write.includes('leads')) return err(403, 'Ruxsat yoʻq');
    const ints = await readJson(secPath(T, 'integrations'), []);
    const ez = (Array.isArray(ints) ? ints : []).find(x => x.key === 'eskiz');
    if (!ez?.email || !ez?.secret) return json({ error: 'SMS Eskiz.uz ulanmagan (Integratsiyalar boʻlimida ulang)', code: 'not_configured' }, 501);
    const b = await body(req);
    const d = String(b.phone || '').replace(/\D/g, ''), phone = d.length === 9 ? '998' + d : d;
    const text = String(b.text || '').trim();
    if (!/^998\d{9}$/.test(phone)) return err(400, 'Telefon raqami notoʻgʻri (Oʻzbekiston raqami kerak)');
    if (!text) return err(400, 'Xabar matni boʻsh');
    if (text.length > 900) return err(400, 'Xabar juda uzun');
    try {
      const r = await eskizSend(ez, phone, text);
      await log(s, `SMS yubordi: +${phone}`);
      return json(r);
    } catch (e) { return err(502, e.message); }
  }

  // Fayl yuklash (3D mebel .glb, rasmlar) — maxfiy Blob, mijozning oʻz papkasida, faqat oʻz xodimlari oʻqiydi
  if (path === '/api/upload' && m === 'POST') {
    if (!ROLES[s.role].write.includes('plans')) return err(403, 'Ruxsat yoʻq');
    const ext = (String(url.searchParams.get('name') || '').toLowerCase().match(/\.(png|jpe?g|webp|glb)$/) || [])[1];
    if (!ext) return err(400, 'Faqat rasm (png, jpg, webp) yoki 3D model (glb)');
    const buf = Buffer.from(await req.arrayBuffer());
    if (!buf.length) return err(400, 'Fayl boʻsh');
    if (buf.length > 4.4e6) return err(413, 'Fayl 4.4 MB dan katta — modelni siqing (meshopt/Draco)');
    const file = crypto.randomBytes(8).toString('hex') + '.' + ext;
    await put(`t/${T}/uploads/${file}`, buf, { access: 'private', addRandomSuffix: false, contentType: ext === 'glb' ? 'model/gltf-binary' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext), storeId: STORE });
    await log(s, `fayl yukladi: ${file}`);
    return json({ url: '/api/file?f=' + file });
  }
  if (path === '/api/file' && m === 'GET') {
    const f = String(url.searchParams.get('f') || '');
    if (!/^[a-f0-9]{16}\.(png|jpe?g|webp|glb)$/.test(f)) return err(404, 'Topilmadi');
    const r = await get(`t/${T}/uploads/${f}`, { access: 'private', storeId: STORE }).catch(() => null);
    if (!r || r.statusCode !== 200) return err(404, 'Topilmadi');
    return new Response(r.stream, { headers: { 'Content-Type': r.blob.contentType || 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable' } });
  }

  // Chizma → 3D: Claude chizmadan devor/eshik/deraza/xonalarni ajratadi (kalit faqat serverda)
  if (path === '/api/plan-ai' && m === 'POST') {
    if (!ROLES[s.role].write.includes('plans')) return err(403, 'Ruxsat yoʻq');
    if (!process.env.ANTHROPIC_API_KEY) return err(503, 'AI ulanmagan: Vercel → Settings → Environment Variables ga ANTHROPIC_API_KEY qoʻshing va qayta deploy qiling');
    const b = await body(req);
    const mt = String(b.mediaType || ''), data = String(b.data || '');
    const IMG = ['image/png', 'image/jpeg', 'image/webp'];
    if (![...IMG, 'application/pdf'].includes(mt) || !data || data.length > 4.2e6 || !/^[A-Za-z0-9+/=]+$/.test(data)) return err(400, 'Rasm (png, jpg, webp) yoki PDF, 3 MB gacha');
    const src = { type: 'base64', media_type: mt, data };
    const hint = String(b.hint || '').slice(0, 300);
    const [{ default: Anthropic }, { default: PLAN_AI }] = await Promise.all([import('@anthropic-ai/sdk'), import('./plan-ai.json', { with: { type: 'json' } })]);
    const client = new Anthropic();
    try {
      const r = await client.beta.messages.create({
        model: PLAN_AI.model, max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        system: PLAN_AI.system,
        output_config: { effort: 'high', format: { type: 'json_schema', schema: PLAN_AI.schema } },
        messages: [{ role: 'user', content: [mt === 'application/pdf' ? { type: 'document', source: src } : { type: 'image', source: src }, { type: 'text', text: PLAN_AI.user + (hint ? `\nQoʻshimcha: ${hint}` : '') }] }],
      });
      if (r.stop_reason === 'refusal') return err(422, 'AI bu faylni tahlil qilmadi');
      if (r.stop_reason === 'max_tokens') return err(422, 'Chizma juda murakkab — qismlarga boʻlib yuklang');
      const txt = r.content.find(c => c.type === 'text')?.text;
      let plan; try { plan = JSON.parse(txt); } catch { return err(502, 'AI javobini oʻqib boʻlmadi'); }
      await log(s, `AI chizma tahlili: ${plan.walls?.length || 0} devor, ${plan.rooms?.length || 0} xona`);
      return json(plan);
    } catch (e) {
      console.error('plan-ai', e?.status, e?.message);
      if (e instanceof Anthropic.AuthenticationError) return err(503, 'ANTHROPIC_API_KEY notoʻgʻri');
      if (e instanceof Anthropic.RateLimitError) return err(429, 'AI band — birozdan keyin qayta urinib koʻring');
      if (e instanceof Anthropic.APIError) return err(502, 'AI xatosi: ' + (e.message || e.status));
      throw e;
    }
  }

  if (path === '/api/users' || path === '/api/log') {
    if (s.role !== 'admin') return err(403, 'Faqat administrator');
    if (path === '/api/log') return json((await readJson(`t/${T}/log.json`, [])).slice(-300).reverse());
    const mine = users.filter(u => u.tenant === T);
    if (m === 'GET') return json(mine.map(publicUser));
    if (m === 'POST') {
      const b = await body(req); const login = String(b.login || '').trim().toLowerCase();
      let u = users.find(x => x.login === login);
      if (u && u.tenant !== T) return err(400, `“${login}” login band — boshqasini tanlang`);
      const adminsLeft = mine.filter(x => x.role === 'admin' && x.active && x.login !== login).length;
      if (!LOGIN_RE.test(login)) return err(400, 'Login 3–32 belgi: a-z, 0-9, . _ -');
      if (!TENANT_ROLES.includes(b.role)) return err(400, 'Notoʻgʻri rol');
      if (!u && String(b.password || '').length < MIN_PW) return err(400, `Yangi foydalanuvchi uchun parol kamida ${MIN_PW} belgi`);
      if (b.password && String(b.password).length < MIN_PW) return err(400, `Parol kamida ${MIN_PW} belgi`);
      if (u && u.role === 'admin' && (b.role !== 'admin' || !b.active) && adminsLeft === 0) return err(400, 'Oxirgi faol administratorni oʻzgartirib boʻlmaydi');
      const act = u ? 'tahrirladi' : 'yaratdi';
      if (!u) { u = { login, tenant: T, createdAt: nowTashkent() }; users.push(u); }
      u.name = String(b.name || '').trim() || login; u.role = b.role; u.active = !!b.active;
      if (b.password) setPw(u, b.password);
      await saveUsers(users); await log(s, `foydalanuvchi ${act}: ${login} (${u.role})`);
      return json(publicUser(u));
    }
    if (m === 'DELETE') {
      const login = String(url.searchParams.get('login') || '').toLowerCase();
      if (login === s.login) return err(400, 'Oʻzingizni oʻchira olmaysiz');
      if (!mine.some(u => u.login === login)) return err(404, 'Foydalanuvchi topilmadi');
      await saveUsers(users.filter(x => x.login !== login)); await log(s, `foydalanuvchi oʻchirildi: ${login}`);
      return json({ ok: true });
    }
  }

  return err(404, 'Topilmadi');
}

async function safe(req) {
  try { return await handle(req); }
  catch (e) { console.error(e); return err(500, 'Server xatosi'); }
}
export const GET = safe;
export const POST = safe;
export const DELETE = safe;
