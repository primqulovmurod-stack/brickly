// Brickly — Vercel serverless API (server.ps1 bilan bir xil API).
// Maʼlumotlar Vercel Blob (private) da saqlanadi: sections/<boʻlim>.json, users.json, log.json
// Internetda XAVFSIZ rejim: parol majburiy, birinchi admin faqat BRICKLY_SETUP_CODE bilan yaratiladi.
import { get, put } from '@vercel/blob';
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import PLAN_AI from './plan-ai.json' with { type: 'json' };

const SECTIONS = ['meta', 'projects', 'leads', 'deals', 'payments', 'materials', 'moves', 'plans'];
const ROLES = {
  admin: { read: SECTIONS, write: SECTIONS },
  menejer: { read: ['meta', 'projects', 'leads', 'deals', 'payments', 'plans'], write: ['projects', 'leads', 'deals', 'payments'] },
  kassir: { read: ['meta', 'projects', 'deals', 'payments'], write: ['deals', 'payments'] },
  omborchi: { read: ['meta', 'projects', 'materials', 'moves', 'plans'], write: ['materials', 'moves'] },
};
// Maxfiy kalitlar: env'da boʻlsa — undan, boʻlmasa birinchi ishga tushishda avtomatik yaratilib
// maxfiy Blob'da (config.json) saqlanadi. Hech kim ularni qoʻlda kiritishi shart emas.
let SECRET = process.env.SESSION_SECRET || '';
let SETUP_CODE = process.env.BRICKLY_SETUP_CODE || '';
const SESSION_HOURS = 12;
async function ensureConfig() {
  if (SECRET.length >= 32 && SETUP_CODE) return;
  let cfg = await readJson('config.json', null);
  if (!cfg?.sessionSecret || !cfg?.setupCode) {
    cfg = { sessionSecret: crypto.randomBytes(48).toString('base64url'), setupCode: crypto.randomBytes(6).toString('hex').toUpperCase() };
    await writeBlob('config.json', JSON.stringify(cfg));
  }
  if (SECRET.length < 32) SECRET = cfg.sessionSecret;
  if (!SETUP_CODE) SETUP_CODE = cfg.setupCode;
}
const LOGIN_RE = /^[a-z0-9._-]{3,32}$/;

/* ---------- Blob ---------- */
async function readBlob(pathname) {
  try {
    const r = await get(pathname, { access: 'private', useCache: false });
    if (!r || r.statusCode !== 200) return null;
    return { text: await new Response(r.stream).text(), etag: r.blob.etag };
  } catch (e) {
    if (/not ?found/i.test(String(e?.name) + String(e?.message))) return null;
    throw e;
  }
}
async function writeBlob(pathname, text) {
  const r = await put(pathname, text, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
  return r.etag || String(Date.now());
}
async function readJson(pathname, fallback) { const b = await readBlob(pathname); if (!b) return fallback; try { return JSON.parse(b.text); } catch { return fallback; } }
const secPath = s => `sections/${s}.json`;
const loadUsers = () => readJson('users.json', []);
const saveUsers = u => writeBlob('users.json', JSON.stringify(u));
async function log(s, action) {
  try {
    const arr = await readJson('log.json', []);
    const t = new Date(Date.now() + 5 * 3600e3).toISOString().replace('T', ' ').slice(0, 19); // Toshkent vaqti
    arr.push(`${t}\t${s ? s.login : '-'}\t${s ? s.role : '-'}\t${action}`);
    await writeBlob('log.json', JSON.stringify(arr.slice(-500)));
  } catch { /* jurnal xatosi asosiy amalni toʻxtatmaydi */ }
}

/* ---------- Parol va sessiya (HMAC imzoli cookie) ---------- */
const hashPw = (pw, salt) => crypto.pbkdf2Sync(String(pw), Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
const newSalt = () => crypto.randomBytes(16).toString('base64');
const sign = data => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function makeCookie(u) {
  const payload = Buffer.from(JSON.stringify({ login: u.login, name: u.name, role: u.role, exp: Date.now() + SESSION_HOURS * 3600e3 })).toString('base64url');
  return `bsid=${payload}.${sign(payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`;
}
async function getSession(req) {
  const m = /(?:^|;\s*)bsid=([^;]+)/.exec(req.headers.get('cookie') || '');
  if (!m) return null;
  const [payload, sig] = m[1].split('.');
  if (!payload || !sig || !eq(sign(payload), sig)) return null;
  let s; try { s = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!(s.exp > Date.now()) || !ROLES[s.role]) return null;
  // foydalanuvchi oʻchirilgan/bloklangan/roli oʻzgargan boʻlsa sessiya bekor
  const u = (await loadUsers()).find(x => x.login === s.login);
  if (!u || !u.active || u.role !== s.role) return null;
  return s;
}

/* ---------- Javoblar ---------- */
const json = (obj, status = 200, headers = {}) => new Response(typeof obj === 'string' ? obj : JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
const err = (status, msg) => json({ error: msg }, status);
const publicUser = u => ({ login: u.login, name: u.name, role: u.role, active: !!u.active });
// Profil (ism, familiya, rasm) — profiles.json: { login: { first, last, name, photo } }
const loadProfiles = () => readJson('profiles.json', {});
async function meJson(s) {
  const [users, profs] = await Promise.all([loadUsers(), loadProfiles()]);
  const staff = users.filter(u => u.active).map(u => ({ name: u.name, role: u.role }));
  const p = profs[s.login] || {};
  return { user: { login: s.login, name: p.name || s.name, role: s.role, first: p.first || '', last: p.last || '', photo: p.photo || '' }, perms: ROLES[s.role], staff };
}
async function body(req) { try { return await req.json(); } catch { return {}; } }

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
  await ensureConfig();
  const url = new URL(req.url);
  const path = '/api/' + (url.searchParams.get('__p') ?? url.pathname.replace(/^\/api\/?/, ''));
  const m = req.method;

  if (path === '/api/me' && m === 'GET') {
    const s = await getSession(req);
    if (s) return json(await meJson(s));
    const users = await loadUsers();
    if (users.length) return json({ user: null });
    // Admin hali yoʻq: sozlash kodi faqat Vercel → Logs da koʻrinadi (saytda emas)
    console.log(`BRICKLY SETUP CODE: ${SETUP_CODE}`);
    return json({ setup: true, needCode: true });
  }

  if (path === '/api/setup' && m === 'POST') {
    const users = await loadUsers();
    if (users.length) return err(403, 'Administrator allaqachon yaratilgan');
    const b = await body(req);
    if (!SETUP_CODE || !eq(String(b.code || ''), SETUP_CODE)) { await log(null, 'setup: notoʻgʻri kod'); await new Promise(r => setTimeout(r, 800)); return err(403, 'Sozlash kodi notoʻgʻri'); }
    const login = String(b.login || '').toLowerCase();
    if (!LOGIN_RE.test(login) || String(b.password || '').length < 8) return err(400, 'Login 3–32 belgi (a-z, 0-9, . _ -), parol kamida 8 belgi');
    const salt = newSalt();
    const u = { login, name: String(b.name || '').trim() || login, role: 'admin', active: true, salt, hash: hashPw(b.password, salt) };
    await saveUsers([u]); await log(u, 'setup: administrator yaratildi');
    return json(await meJson(u), 200, { 'Set-Cookie': makeCookie(u) });
  }

  if (path === '/api/login' && m === 'POST') {
    const b = await body(req);
    const key = String(b.login || '').trim().toLowerCase();
    const u = (await loadUsers()).find(x => x.login === key);
    if (u && u.active && eq(hashPw(b.password || '', u.salt), u.hash)) {
      await log(u, 'login');
      return json(await meJson(u), 200, { 'Set-Cookie': makeCookie(u) });
    }
    await log(null, `login xato: ${key.slice(0, 40)}`);
    await new Promise(r => setTimeout(r, 700)); // parol tanlashni sekinlashtirish
    return err(401, 'Login yoki parol notoʻgʻri');
  }

  const s = await getSession(req);
  if (!s) return err(401, 'Avval tizimga kiring');

  if (path === '/api/logout' && m === 'POST') {
    await log(s, 'logout');
    return json({ ok: true }, 200, { 'Set-Cookie': 'bsid=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
  }

  // Fayl yuklash (3D mebel .glb, rasmlar) — maxfiy Blob, faqat tizimdagilar oʻqiydi
  if (path === '/api/upload' && m === 'POST') {
    if (!ROLES[s.role].write.includes('plans')) return err(403, 'Ruxsat yoʻq');
    const ext = (String(url.searchParams.get('name') || '').toLowerCase().match(/\.(png|jpe?g|webp|glb)$/) || [])[1];
    if (!ext) return err(400, 'Faqat rasm (png, jpg, webp) yoki 3D model (glb)');
    const buf = Buffer.from(await req.arrayBuffer());
    if (!buf.length) return err(400, 'Fayl boʻsh');
    if (buf.length > 4.4e6) return err(413, 'Fayl 4.4 MB dan katta — modelni siqing (meshopt/Draco)');
    const file = crypto.randomBytes(8).toString('hex') + '.' + ext;
    await put('uploads/' + file, buf, { access: 'private', addRandomSuffix: false, contentType: ext === 'glb' ? 'model/gltf-binary' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext) });
    await log(s, `fayl yukladi: ${file}`);
    return json({ url: '/api/file?f=' + file });
  }
  if (path === '/api/file' && m === 'GET') {
    const f = String(url.searchParams.get('f') || '');
    if (!/^[a-f0-9]{16}\.(png|jpe?g|webp|glb)$/.test(f)) return err(404, 'Topilmadi');
    const r = await get('uploads/' + f, { access: 'private' }).catch(() => null);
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

  if ((path === '/api/db' || path === '/api/ver') && m === 'GET') {
    const secs = ROLES[s.role].read;
    const blobs = await Promise.all(secs.map(sec => readBlob(secPath(sec))));
    const ver = Object.fromEntries(secs.map((sec, i) => [sec, blobs[i]?.etag || '0']));
    if (path === '/api/ver') return json(ver);
    return json(`{${secs.map((sec, i) => `"${sec}":${blobs[i]?.text || 'null'}`).join(',')},"_ver":${JSON.stringify(ver)}}`);
  }

  if (path.startsWith('/api/db/') && m === 'POST') {
    const sec = path.slice(8);
    if (!SECTIONS.includes(sec)) return err(404, 'Nomaʼlum boʻlim');
    if (!ROLES[s.role].write.includes(sec)) { await log(s, `RAD ETILDI: ${sec} ga yozish`); return err(403, 'Bu boʻlimni oʻzgartirishga ruxsatingiz yoʻq'); }
    const text = await req.text();
    if (text.length > 4_000_000) return err(413, 'Maʼlumot juda katta');
    let data; try { data = JSON.parse(text); } catch { return err(400, 'JSON kutilgan'); }
    if (typeof data !== 'object' || data === null) return err(400, 'JSON kutilgan');
    const cur = await readBlob(secPath(sec));
    const base = req.headers.get('x-base-ver');
    const curVer = cur?.etag || '0';
    if (base && base !== curVer) { await log(s, `TOʻQNASHUV: ${sec}`); return json({ error: 'Maʼlumotni boshqa xodim oʻzgartirdi', ver: curVer }, 409); }
    if (sec === 'projects' && s.role !== 'admin' && cur) {
      let old = []; try { old = JSON.parse(cur.text); } catch { }
      if (projSig(old) !== projSig(data)) { await log(s, 'RAD ETILDI: obyekt tuzilmasi/narxini oʻzgartirish'); return err(403, 'Narx va obyekt tuzilmasini faqat administrator oʻzgartiradi'); }
    }
    const ver = await writeBlob(secPath(sec), text);
    await log(s, `saqladi: ${sec}`);
    return json({ ok: true, ver });
  }

  if (path === '/api/legacy' && m === 'GET') return json('null');

  if (path === '/api/password' && m === 'POST') {
    const b = await body(req); const users = await loadUsers();
    const u = users.find(x => x.login === s.login);
    if (!u || !eq(hashPw(b.old || '', u.salt), u.hash)) return err(400, 'Joriy parol notoʻgʻri');
    if (String(b.new || '').length < 8) return err(400, 'Yangi parol kamida 8 belgi');
    u.salt = newSalt(); u.hash = hashPw(b.new, u.salt); await saveUsers(users); await log(s, 'parolni oʻzgartirdi');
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
    const users = await loadUsers(); const u = users.find(x => x.login === s.login);
    if (u && u.name !== name) { u.name = name; await saveUsers(users); }
    await log(s, 'profilni yangiladi');
    return json(await meJson(s));
  }

  if (path === '/api/users' || path === '/api/log') {
    if (s.role !== 'admin') return err(403, 'Faqat administrator');
    if (path === '/api/log') return json((await readJson('log.json', [])).slice(-300).reverse());
    const users = await loadUsers();
    if (m === 'GET') return json(users.map(publicUser));
    if (m === 'POST') {
      const b = await body(req); const login = String(b.login || '').toLowerCase();
      let u = users.find(x => x.login === login);
      const adminsLeft = users.filter(x => x.role === 'admin' && x.active && x.login !== login).length;
      if (!LOGIN_RE.test(login)) return err(400, 'Login 3–32 belgi: a-z, 0-9, . _ -');
      if (!ROLES[b.role]) return err(400, 'Notoʻgʻri rol');
      if (!u && String(b.password || '').length < 8) return err(400, 'Yangi foydalanuvchi uchun parol kamida 8 belgi');
      if (b.password && String(b.password).length < 8) return err(400, 'Parol kamida 8 belgi');
      if (u && u.role === 'admin' && (b.role !== 'admin' || !b.active) && adminsLeft === 0) return err(400, 'Oxirgi faol administratorni oʻzgartirib boʻlmaydi');
      const act = u ? 'tahrirladi' : 'yaratdi';
      if (!u) { u = { login }; users.push(u); }
      u.name = String(b.name || '').trim() || login; u.role = b.role; u.active = !!b.active;
      if (b.password) { u.salt = newSalt(); u.hash = hashPw(b.password, u.salt); }
      await saveUsers(users); await log(s, `foydalanuvchi ${act}: ${login} (${u.role})`);
      return json(publicUser(u));
    }
    if (m === 'DELETE') {
      const login = String(url.searchParams.get('login') || '').toLowerCase();
      if (login === s.login) return err(400, 'Oʻzingizni oʻchira olmaysiz');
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
