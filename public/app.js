// Brickly — quruvchilar uchun sotuv, shaxmatka, CRM, ombor va 3D (MVP)
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const VIEW = $('#view');
let db = null;
let cleanup = null;

const STATUS = {
  free: { t: 'Boʻsh', c: 'free' }, booked: { t: 'Bron', c: 'booked' },
  sold: { t: 'Sotilgan', c: 'sold' }, blocked: { t: 'Sotuvda emas', c: 'blocked' },
};
const STAGES = [['new', 'Yangi'], ['contacted', 'Bogʻlanildi'], ['meeting', 'Uchrashuv'], ['booking', 'Bron'], ['contract', 'Shartnoma'], ['lost', 'Rad etildi']];
const SOURCES = ['Instagram', 'Telegram', 'Facebook', 'Sayt', 'Marketpleys', 'Qoʻngʻiroq', 'Tavsiya'];
const METHODS = ['Naqd', 'Terminal', 'Bank', 'Payme', 'Click'];
const AREA = { 1: 41.5, 2: 62.3, 3: 84.7, 4: 112.4, 5: 138 };

/* ---------- utils ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const addMonths = (s, n) => {
  const d = parseD(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return ymd(d);
};
const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);
const r2 = n => Math.round(n * 100) / 100;
const money = n => '$' + Math.round(n || 0).toLocaleString('ru-RU');
const kmoney = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'k' : money(n);
const fmtD = s => s ? s.split('-').reverse().join('.') : '—';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const MONTHS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyun', 'Iyul', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];
const badge = st => `<span class="badge b-${STATUS[st].c}">${STATUS[st].t}</span>`;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400);
}
const KI = (cls, d) => `<div class="ki ${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg></div>`;
const KIC = {
  cash: KI('g', '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>'),
  trend: KI('', '<path d="m3 17 6-6 4 4 8-8"/><path d="M14 7h7v7"/>'),
  key: KI('v', '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M14 9l2 2"/>'),
  alert: KI('r', '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'),
  home: KI('b', '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-6h6v6"/>'),
  box: KI('', '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>'),
};
function setSave(txt, err) { const s = $('#saveState'); s.textContent = txt; s.classList.toggle('err', !!err); }

/* ---------- auth / rollar ---------- */
const SECTIONS = ['meta', 'projects', 'leads', 'deals', 'payments', 'materials', 'moves', 'plans', 'integrations'];
const ROLE_NAMES = { owner: 'Platforma egasi', admin: 'Administrator (rahbar)', menejer: 'Sotuv menejeri', kassir: 'Kassir', omborchi: 'Omborchi' };
const ROLE_CAN = {
  owner: [],
  admin: ['*'],
  menejer: ['sell', 'book', 'leads', 'pay'],
  kassir: ['pay'],
  omborchi: ['warehouse'],
};
let me = null, perms = { read: [], write: [] }, staff = [], tenantInfo = null;
// Xavfsiz tasodifiy parol (chalkash belgilarsiz: 0/O, 1/l/I yoʻq)
function genPw(n = 12) {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const a = new Uint32Array(n); crypto.getRandomValues(a);
  return [...a].map(x => abc[x % abc.length]).join('');
}
const can = a => !!me && (ROLE_CAN[me.role]?.includes('*') || ROLE_CAN[me.role]?.includes(a));
const isAdmin = () => me?.role === 'admin';
const roleBadge = r => `<span class="badge role-${r}">${ROLE_NAMES[r] || r}</span>`;
// Ikki panel: /admin — platforma egasi (Admin panel), / — mijozlar (foydalanuvchi paneli). Sessiyalar alohida.
const PANEL = location.pathname.replace(/\/+$/, '') === '/admin' ? 'admin' : 'app';
if (PANEL === 'admin') document.title = 'Brickly — Admin panel';
async function api(url, opt = {}) {
  const headers = { 'X-Panel': PANEL, ...(opt.body && typeof opt.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(opt.headers || {}) };
  // Tarmoq uzilishi yoki server vaqtincha xatosida (502–504) GET soʻrovlari 2 marta qayta urinadi; har soʻrov 25 s ichida tugaydi
  const isGet = !opt.method || opt.method === 'GET';
  let r;
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), opt.timeout || 25000);
    try {
      r = await fetch(url, { credentials: 'same-origin', ...opt, headers, signal: ctrl.signal });
      clearTimeout(tm);
      if (isGet && r.status >= 502 && r.status <= 504 && attempt < 2) { await new Promise(x => setTimeout(x, 700 * (attempt + 1))); continue; }
      break;
    } catch (e) {
      clearTimeout(tm);
      if (isGet && attempt < 2) { await new Promise(x => setTimeout(x, 700 * (attempt + 1))); continue; }
      throw new Error(e.name === 'AbortError' ? 'Server javob bermadi — internetni tekshiring' : 'Internet aloqasi yoʻq');
    }
  }
  let j = null; try { j = await r.json(); } catch { }
  if (r.status === 401 && !url.includes('/api/login') && !url.includes('/api/me')) { showLogin('Sessiya tugadi — qayta kiring'); throw new Error('auth'); }
  if (!r.ok) { const e = new Error(j?.error || 'Server xatosi'); e.status = r.status; throw e; }
  return j;
}
let verMap = {};
const sectionValue = sec => sec === 'meta' ? { version: 2, company: db.company, managers: db.managers } : db[sec];
let lastSaved = {};
let saveTimer, saving = false, batchSave = null; // null — hali nomaʼlum, true — server batch'ni biladi, false — bilmaydi
// projects birinchi: kvartira holati boshqa xodim tomonidan oʻzgargan boʻlsa, shartnoma yozilmaydi
const SAVE_ORDER = ['projects', 'deals', 'payments', 'leads', 'materials', 'moves', 'plans', 'integrations', 'meta'];
const hasPending = () => saving || !!saveTimer || SAVE_ORDER.some(sec => perms.write.includes(sec) && db && JSON.stringify(sectionValue(sec)) !== lastSaved[sec]);
function save() {
  setSave('Saqlanmoqda…'); clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null; saving = true;
    try {
      const changed = SAVE_ORDER.filter(sec => perms.write.includes(sec))
        .map(sec => [sec, JSON.stringify(sectionValue(sec))]).filter(([sec, s]) => s !== lastSaved[sec]);
      // Barcha oʻzgargan boʻlimlar BITTA soʻrovda (Vercel). Localhost serveri buni bilmasa (404) — eski usul.
      let done = false;
      if (changed.length && batchSave !== false) {
        try {
          const base = Object.fromEntries(changed.map(([sec]) => [sec, verMap[sec] || '']));
          const r = await api('/api/db/batch', { method: 'POST', body: `{"sections":{${changed.map(([sec, s]) => `"${sec}":${s}`).join(',')}},"base":${JSON.stringify(base)}}` });
          for (const [sec, s] of changed) { lastSaved[sec] = s; if (r?.ver?.[sec]) verMap[sec] = r.ver[sec]; }
          batchSave = true; done = true;
        } catch (e) { if (e.status === 404 && batchSave === null) batchSave = false; else throw e; }
      }
      if (!done) for (const [sec, s] of changed) {
        const r = await api('/api/db/' + sec, { method: 'POST', body: s, headers: verMap[sec] ? { 'X-Base-Ver': verMap[sec] } : {} });
        lastSaved[sec] = s; if (r?.ver) verMap[sec] = r.ver;
      }
      setSave('Saqlandi ✓');
    } catch (e) {
      if (e.message === 'auth') return;
      if (e.status === 409 || e.status === 403) {
        await loadDb().catch(() => { });
        softRefresh(true);
        setSave(e.status === 409 ? 'Yangilandi' : 'Rad etildi', e.status === 403);
        alert(e.status === 409
          ? 'Bu maʼlumotni hozirgina boshqa xodim oʻzgartirdi.\nEkran yangilandi — amalni qaytadan bajaring (masalan, kvartira allaqachon band boʻlishi mumkin).'
          : e.message + '. Oʻzgarish bekor qilindi.');
      } else setSave('Saqlashda xato: ' + e.message, true);
    } finally { saving = false; }
  }, 400);
}
// Boshqa xodimlarning oʻzgarishlarini kuzatish (15 soniyada bir)
function softRefresh(force) {
  const [path] = location.hash.replace(/^#\/?/, '').split('?');
  const busy = $('#modal').classList.contains('open') || $('#drawer').classList.contains('open');
  if (path === 'view3d' || path === 'lead' || path === 'plans' || path === 'users') return; // 3D kamera va yozilayotgan zametka buzilmasin
  if (busy && !force) return;
  route();
}
setInterval(async () => {
  if (!me || !db || me.role === 'owner' || document.hidden || hasPending()) return;
  try {
    const v = await api('/api/ver');
    const changed = Object.keys(v).filter(k => v[k] !== verMap[k]);
    if (!changed.length || hasPending()) return;
    const busy = $('#modal').classList.contains('open') || $('#drawer').classList.contains('open');
    if (busy) return; // ochiq oynani buzmaymiz — keyingi safar yangilanadi
    await loadDb(); softRefresh();
    setSave('Yangilandi ↻');
  } catch { }
}, 30000);

/* ---------- data helpers ---------- */
function allApts() { const o = []; for (const p of db.projects) for (const b of p.blocks) for (const a of b.apartments) o.push({ p, b, a }); return o; }
function findApt(id) { for (const p of db.projects) for (const b of p.blocks) for (const a of b.apartments) if (a.id === id) return { p, b, a }; return null; }
const findProject = id => db.projects.find(p => p.id === id);
const findDeal = id => db.deals.find(d => d.id === id);

function dealStats(d) {
  const t = today(); let paid = 0, overdue = 0, next = null, oldest = null;
  for (const s of d.schedule) {
    paid += s.paid; const left = s.amount - s.paid;
    if (left > 0.5) {
      if (s.date < t) { overdue += left; if (!oldest) oldest = s.date; }
      else if (!next) next = s;
    }
  }
  return { paid: r2(paid), remaining: r2(d.total - paid), overdue: r2(overdue), next, oldest, days: oldest ? daysBetween(oldest, t) : 0 };
}
function makeSchedule(total, down, months, start) {
  if (!months) return [{ n: 0, date: start, amount: r2(total), paid: 0 }];
  const sch = [{ n: 0, date: start, amount: r2(down), paid: 0 }];
  const rest = total - down; const m = Math.floor(rest / months * 100) / 100;
  for (let i = 1; i <= months; i++) sch.push({ n: i, date: addMonths(start, i), amount: i === months ? r2(rest - m * (months - 1)) : m, paid: 0 });
  return sch;
}
function applyPayment(deal, amount, method, date) {
  let left = amount;
  for (const s of deal.schedule) {
    const need = r2(s.amount - s.paid); if (need <= 0) continue;
    const x = Math.min(need, left); s.paid = r2(s.paid + x); left = r2(left - x); if (left <= 0) break;
  }
  db.payments.push({ id: uid(), dealId: deal.id, amount: r2(amount - Math.max(left, 0)), method, date, by: me?.name || '' });
  return left; // ortiqcha summa
}
function createDeal({ apt, proj, block, client, phone, total, downPct, months, start, manager }) {
  const down = r2(total * downPct / 100);
  const d = {
    id: uid(), no: 'BR-' + String(db.deals.reduce((mx, x) => Math.max(mx, parseInt(String(x.no).slice(3)) || 0), 0) + 1).padStart(4, '0'),
    aptId: apt.id, projectId: proj.id, blockId: block.id, client, phone, total: r2(total), down, months, start, manager, by: me?.name || '',
    createdAt: start, schedule: makeSchedule(total, down, months, start),
  };
  db.deals.push(d);
  Object.assign(apt, { status: 'sold', client, phone, dealId: d.id, bookedUntil: null });
  return d;
}
function makeBlock(name, floors, per, ppm, layout) {
  const L = String(layout).split(/[,\s]+/).map(x => parseInt(x)).filter(x => x > 0);
  if (!L.length) L.push(2);
  const b = { id: uid(), name, floors, perFloor: per, pricePerM2: ppm, layout: L.join(','), apartments: [] };
  let n = 1;
  for (let f = 1; f <= floors; f++) for (let i = 0; i < per; i++) {
    const rooms = L[i % L.length];
    const area = Math.round(((AREA[rooms] || rooms * 28) + ((i % 3) - 1) * 1.8) * 10) / 10;
    const k = (1 + (f - 1) * 0.006) * (f === 1 ? 0.95 : 1);
    b.apartments.push({ id: uid(), num: n++, floor: f, idx: i, rooms, area, price: Math.round(area * ppm * k / 100) * 100, status: 'free' });
  }
  return b;
}
function releaseExpired() {
  const t = today(); let n = 0;
  for (const { a } of allApts()) if (a.status === 'booked' && a.bookedUntil && a.bookedUntil < t) {
    Object.assign(a, { status: 'free', client: null, phone: null, bookedUntil: null }); n++;
  }
  if (n) { save(); setTimeout(() => toast(`${n} ta muddati oʻtgan bron avtomatik bekor qilindi`), 600); }
}

/* ---------- demo seed ---------- */
function seed() {
  let s = 20261216; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const first = ['Malika', 'Jasur', 'Nodira', 'Aziz', 'Kamola', 'Rustam', 'Dilshod', 'Feruza', 'Sherzod', 'Nigora', 'Bekzod', 'Shahnoza', 'Otabek', 'Madina', 'Sardor', 'Gulnora', 'Ulugʻbek', 'Dilnoza', 'Farrux', 'Zarina', 'Javohir', 'Sevara'];
  const L = 'ABDEGHIJKMNORSTUXYZ';
  const name = () => pick(first) + ' ' + L[Math.floor(rnd() * L.length)] + '.';
  const phone = () => `+998 9${Math.floor(rnd() * 10)} ${100 + Math.floor(rnd() * 900)} ${10 + Math.floor(rnd() * 90)} ${10 + Math.floor(rnd() * 90)}`;
  const managers = ['Jasur', 'Nodira', 'Bekzod', 'Sardor'];
  const T = today();
  db = { version: 2, company: { name: 'Brickly Demo Qurilish' }, managers, projects: [], leads: [], deals: [], payments: [], materials: [], moves: [], plans: [] };
  const specs = [
    { name: 'Yashil Vodiy', address: 'Toshkent sh., Mirzo Ulugʻbek tumani', deadline: '2027-12', blocks: [['A', 12, 6, 820, '1,2,3,3,2,1'], ['B', 16, 6, 850, '2,1,3,2,1,4'], ['C', 9, 4, 780, '2,3,3,2']] },
    { name: 'Navroʻz Residence', address: 'Toshkent sh., Chilonzor tumani', deadline: '2028-09', blocks: [['1', 10, 5, 700, '1,2,2,3,1']] },
  ];
  for (const sp of specs) {
    const p = { id: uid(), name: sp.name, address: sp.address, deadline: sp.deadline, blocks: [] };
    db.projects.push(p);
    for (const [bn, fl, per, ppm, lay] of sp.blocks) {
      const b = makeBlock(bn, fl, per, ppm, lay); p.blocks.push(b);
      for (const a of b.apartments) {
        if (a.floor === 1 && bn === 'A') { a.status = 'blocked'; a.note = 'Tijorat maydoni'; continue; }
        const r = rnd(); const soldP = (sp.name === 'Yashil Vodiy' ? 0.55 : 0.3) - a.floor * 0.018;
        if (r < soldP) {
          const start = addDays(addMonths(T, -Math.floor(rnd() * 14)), -Math.floor(rnd() * 14));
          const total = a.price * (1 - pick([0, 0, 0.03, 0.05]));
          const d = createDeal({ apt: a, proj: p, block: b, client: name(), phone: phone(), total, downPct: pick([20, 30, 30, 40, 50]), months: pick([12, 24, 24, 36]), start, manager: pick(managers) });
          const debtor = rnd() < 0.2;
          for (const it of d.schedule) {
            if (it.date > T) break;
            if (debtor && it.n > 0 && it.date > addMonths(T, -3)) continue;
            it.paid = it.amount; db.payments.push({ id: uid(), dealId: d.id, amount: it.amount, method: pick(METHODS), date: it.date });
          }
        } else if (r < soldP + 0.08) {
          Object.assign(a, { status: 'booked', client: name(), phone: phone(), bookedUntil: addDays(T, 1 + Math.floor(rnd() * 5)), manager: pick(managers) });
        }
      }
    }
  }
  // bugungi tushum uchun bir nechta oldindan toʻlov
  for (const d of db.deals.slice(0, 40).filter((_, i) => i % 7 === 0)) {
    const st = dealStats(d); if (st.overdue === 0 && st.next) applyPayment(d, st.next.amount, pick(METHODS), T);
  }
  const interests = ['1 xonali', '2 xonali', '3 xonali', '4 xonali', 'Boʻlib toʻlash', 'Ipoteka', 'Tijorat'];
  for (let i = 0; i < 18; i++) {
    const created = addDays(T, -Math.floor(rnd() * 12));
    db.leads.push({ id: uid(), name: name(), phone: phone(), source: pick(SOURCES), interest: pick(interests), budget: 30000 + Math.floor(rnd() * 12) * 5000, stage: pick(['new', 'new', 'contacted', 'contacted', 'meeting', 'booking', 'contract', 'lost']), manager: pick(managers), createdAt: created, updatedAt: addDays(created, Math.floor(rnd() * 3)), note: '' });
  }
  const mats = [
    ['Sement M400', 'qop', 1200, 300, 6.5, 'Asosiy'], ['Armatura Ø12', 'tonna', 4, 6, 720, 'Metall'], ['Armatura Ø16', 'tonna', 11, 5, 735, 'Metall'],
    ['Gʻisht (pishiq)', 'dona', 42000, 10000, 0.12, 'Devor'], ['Gazoblok D500', 'm³', 85, 30, 58, 'Devor'], ['Qum', 'm³', 140, 50, 9, 'Asosiy'],
    ['Shagʻal 5–20', 'm³', 35, 40, 14, 'Asosiy'], ['Gipsokarton 12.5mm', 'list', 620, 200, 5.2, 'Pardozlash'], ['Kabel VVG 3×2.5', 'm', 5200, 2000, 0.85, 'Elektr'],
    ['PPR quvur Ø20', 'm', 1800, 800, 0.6, 'Santexnika'], ['Oyna paket (2 kamerali)', 'm²', 90, 60, 48, 'Deraza'], ['Shpaklyovka', 'qop', 45, 80, 7.5, 'Pardozlash'],
  ];
  const suppliers = ['Sement zavodi MChJ', 'Metall Savdo', 'Qurilish Bozori', 'Elektro Ulgurji', 'Oyna Profil MChJ'];
  for (const [n, u, q, min, price, cat] of mats) db.materials.push({ id: uid(), name: n, unit: u, qty: q, minQty: min, price, category: cat });
  for (let i = 0; i < 34; i++) {
    const m = pick(db.materials); const type = rnd() < 0.45 ? 'in' : 'out';
    const qty = Math.max(1, Math.round(m.minQty * (0.1 + rnd() * 0.5)));
    db.moves.push({ id: uid(), materialId: m.id, type, qty, price: m.price, projectId: pick(db.projects).id, supplier: type === 'in' ? pick(suppliers) : '', note: type === 'out' ? pick(['Karkas', 'Devor terish', 'Pardozlash', 'Elektr montaj', 'Poydevor']) : '', date: addDays(T, -Math.floor(rnd() * 60)) });
  }
  db.moves.sort((a, b) => b.date.localeCompare(a.date));
  db.plans.push(
    { id: uid(), name: '2 xonali — 62 m²', rooms: 2, widthM: 10, heightM: 6.4, wallH: 2.8, image: null,
      walls: [[0, 0, 10, 0], [10, 0, 10, 6.4], [10, 6.4, 0, 6.4], [0, 6.4, 0, 0], [4.2, 0, 4.2, 3.4], [4.2, 4.4, 4.2, 6.4], [4.2, 3.4, 6.6, 3.4], [7.6, 3.4, 10, 3.4], [7.2, 3.4, 7.2, 6.4], [0, 3.6, 1.6, 3.6], [2.6, 3.6, 4.2, 3.6]] },
    { id: uid(), name: '1 xonali — 41 m²', rooms: 1, widthM: 7.2, heightM: 5.8, wallH: 2.8, image: null,
      walls: [[0, 0, 7.2, 0], [7.2, 0, 7.2, 5.8], [7.2, 5.8, 0, 5.8], [0, 5.8, 0, 0], [0, 3.6, 2.6, 3.6], [3.6, 3.6, 4.4, 3.6], [4.4, 3.6, 4.4, 5.8], [4.4, 0, 4.4, 2.6]] },
  );
}

/* ---------- modal / drawer ---------- */
function openModal(html, wide) {
  const m = $('#modal'); m.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`; m.classList.add('open');
  m.onclick = e => { if (e.target === m || e.target.closest('[data-close]')) closeModal(); };
  return m.firstElementChild;
}
function closeModal() { $('#modal').classList.remove('open'); $('#modal').innerHTML = ''; }
function openDrawer(html) { const d = $('#drawer'); d.innerHTML = `<button class="x" data-xd>✕</button>` + html; d.classList.add('open'); $('[data-xd]', d).onclick = closeDrawer; return d; }
function closeDrawer() { $('#drawer').classList.remove('open'); $$('.cell.sel').forEach(c => c.classList.remove('sel')); }

function fieldHtml(f) {
  const v = f.value ?? '';
  const cls = f.full ? 'full' : '';
  if (f.type === 'select') return `<label class="${cls}">${f.label}<select name="${f.name}">${f.options.map(o => { const [ov, ot] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ot)}</option>`; }).join('')}</select></label>`;
  if (f.type === 'textarea') return `<label class="full">${f.label}<textarea name="${f.name}" rows="3">${esc(v)}</textarea></label>`;
  if (f.type === 'checkbox') return `<label class="chk full"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${f.label}</label>`;
  return `<label class="${cls}">${f.label}<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.required ? 'required' : ''}></label>`;
}
function formModal(title, fields, onSubmit, opt = {}) {
  const m = openModal(`<h3>${title}</h3><form class="form" id="mf">${fields.map(fieldHtml).join('')}${opt.preview ? '<div class="preview" id="mfPrev"></div>' : ''}</form>
    <div class="actions"><button class="btn" data-close>Bekor qilish</button><button class="btn primary" id="mfOk">${opt.submit || 'Saqlash'}</button></div>`);
  const form = $('#mf', m);
  const read = () => {
    const o = {};
    for (const f of fields) {
      const el = form.elements[f.name]; if (!el) continue;
      o[f.name] = f.type === 'checkbox' ? el.checked : f.type === 'number' ? parseFloat(el.value) || 0 : el.value.trim();
    }
    return o;
  };
  const upd = () => { if (opt.preview) $('#mfPrev', m).innerHTML = opt.preview(read()); };
  form.addEventListener('input', upd); upd();
  const ok = () => { if (!form.reportValidity()) return; if (onSubmit(read()) !== false) closeModal(); };
  $('#mfOk', m).onclick = ok;
  form.onsubmit = e => { e.preventDefault(); ok(); };
  setTimeout(() => form.querySelector('input,select')?.focus(), 50);
}

/* ---------- router ---------- */
const A = ['admin'], ALL = ['admin', 'menejer', 'kassir', 'omborchi'];
const ROUTES = {
  dashboard: ['Dashboard', renderDashboard, A], sotuv: ['Sotuv hisoboti', renderSotuv, A], projects: ['Obyektlar', renderProjects, A],
  shaxmatka: ['Shaxmatka', renderShaxmatka, ['admin', 'menejer', 'kassir']], view3d: ['3D bino', render3D, ALL],
  crm: ['CRM · Lidlar', renderCRM, ['admin', 'menejer']], lead: ['CRM · Lid kartasi', renderLead, ['admin', 'menejer']],
  deals: ['Shartnomalar va toʻlovlar', renderDeals, ['admin', 'menejer', 'kassir']], warehouse: ['Ombor', renderWarehouse, ['admin', 'omborchi']],
  users: ['Xodimlar va faoliyat', renderUsers, A],
  integrations: ['Integratsiyalar', renderIntegrations, A],
  inbox: ['Inbox', renderInbox, ['admin', 'menejer']],
  admin: ['Admin panel — mijozlar', renderAdmin, ['owner']],
};
const HOME = { owner: 'admin', admin: 'dashboard', menejer: 'shaxmatka', kassir: 'deals', omborchi: 'warehouse' };
function route() {
  if (!me) return;
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const key = ROUTES[path] && ROUTES[path][2].includes(me.role) ? path : HOME[me.role];
  if (cleanup) { try { cleanup(); } catch { } cleanup = null; }
  closeDrawer(); closeModal();
  $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.r === (key === 'lead' ? 'crm' : key)));
  $('#pageTitle').textContent = ROUTES[key][0];
  document.body.classList.add('no-title'); // sahifa sarlavhalari koʻrsatilmaydi
  VIEW.innerHTML = '';
  // Sahifa chizishda xato boʻlsa — butun sayt yiqilmasin, faqat shu boʻlimda xabar chiqsin
  const showErr = e => { console.error(e); VIEW.innerHTML = `<div class="card"><h3>Bu boʻlimni ochishda xato</h3><p class="muted">${esc(e?.message || e)}</p><button class="btn primary" onclick="location.reload()">Sahifani yangilash</button></div>`; };
  try { const p = ROUTES[key][1](new URLSearchParams(qs || '')); if (p?.catch) p.catch(showErr); } catch (e) { showErr(e); }
}
const rerender = () => route();

/* ================= DASHBOARD ================= */
// Dashboard holati: tab, davr (7/30/90 kun yoki aniq sana oraligʻi), obyekt/menejer filtri
// p — davr: '7' | '30' | '90' | 'today' | 'yesterday' | 'month' | 'lastMonth'; from/to — aniq oraliq
const dash = { p: '30', from: '', to: '', project: 'all', manager: 'all', scope: 'all', repView: 'staff' };
const PRESETS = { dashboard: [['7', '7 kun'], ['30', '30 kun'], ['90', '90 kun']], sotuv: [['7', '7 kun'], ['30', '30 kun'], ['month', 'Bu oy'], ['lastMonth', 'Oʻtgan oy']] };
const fmtDM = s => { const d = parseD(s); return `${d.getDate()} ${MONTHS[d.getMonth()].toLowerCase()}`; };
function dashRange() {
  const t = today(), m1 = t.slice(0, 8) + '01';
  if (dash.from && dash.to) return [dash.from, dash.to];
  if (dash.p === 'today') return [t, t];
  if (dash.p === 'yesterday') { const y = addDays(t, -1); return [y, y]; }
  if (dash.p === 'month') return [m1, t];
  if (dash.p === 'lastMonth') { const s = addMonths(m1, -1); return [s, addDays(m1, -1)]; }
  return [addDays(t, -(+dash.p - 1)), t];
}
const BELL = '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>';

function dashNotifs() {
  const t = today(), o = [];
  for (const d of db.deals) { const st = dealStats(d); if (st.overdue > 0) o.push({ k: 'r', t: `${d.client} — qarz ${money(st.overdue)}`, s: `${d.no} · ${st.days} kun kechikdi`, deal: d.id }); }
  for (const l of db.leads) { const f = leadFlag(l); if (l.stage === 'new' || f === 'late') o.push({ k: f === 'late' ? 'w' : 'b', t: `${l.name || 'Nomsiz lid'}${f === 'late' ? ' — vazifa muddati oʻtdi' : ' — yangi lid'}`, s: `${l.source || ''} · ${fmtD((l.createdAt || t).slice(0, 10))}`, lead: l.id }); }
  for (const m of db.materials) if (m.qty < m.minQty) o.push({ k: 'w', t: `${m.name} — omborda kam`, s: `${m.qty} / ${m.minQty} ${m.unit}`, href: '#/warehouse' });
  return o;
}

function dashHeader(page = 'dashboard') {
  const sales = page === 'sotuv';
  const [from, to] = dashRange();
  const nf = (dash.project !== 'all') + (dash.manager !== 'all');
  const notifs = dashNotifs(), nn = notifs.length;
  const scopes = [['all', 'Hammasi'], ['leads', 'Lidlar'], ['deals', 'Shartnomalar']];
  return `
  <div class="dash-top">
    <div class="crm-searchbar dash-search">${SVG(ICO.search, 17)}<input id="dq" placeholder="Mijoz, shartnoma yoki lidni qidirish…" autocomplete="off">
      <button class="fbtn ${dash.scope !== 'all' ? 'on' : ''}" id="dqF" type="button">${SVG(ICO.filter, 15)} Filtr${dash.scope !== 'all' ? '<b>1</b>' : ''}</button>
      <div class="fpop dpop-sm" id="dqPop"><div class="fstat-h">Qayerdan qidirish</div>
        ${scopes.map(([k, l]) => `<label class="dradio"><input type="radio" name="dqs" value="${k}" ${dash.scope === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <div class="dres" id="dRes"></div>
    </div>
    <span class="sp"></span>
    <div class="bell-wrap"><button class="bell" id="bellBtn" title="Bildirishnomalar">${SVG(BELL, 18)}${nn ? `<b>${nn > 99 ? '99+' : nn}</b>` : ''}</button>
      <div class="fpop bellpop" id="bellPop"><div class="fstat-h">Bildirishnomalar · ${nn}</div>
        <div class="blist">${notifs.slice(0, 40).map((n, i) => `<button class="bitem" data-ni="${i}"><span class="bdot ${n.k}"></span><span><b>${esc(n.t)}</b><small>${esc(n.s)}</small></span></button>`).join('') || '<div class="muted" style="padding:8px">Yangi bildirishnoma yoʻq</div>'}</div></div>
    </div>
  </div>
  <div class="dash-head">
    <div><h1>${sales ? 'Sotuv hisoboti' : 'Asosiy Dashboard'}</h1>
      <p class="muted">${sales ? `Lidlar, voronka, menejerlar va shartnomalar natijasi · ${fmtDM(from)} – ${fmtDM(to)}` : 'Kim keldi, qayerdan keldi, voronka va sotuvlar — hammasi bir joyda'}</p></div>
    <div class="dash-ctrl">
      <div class="dwrap"><button class="dbtn drange ${dash.from ? 'on' : ''}" id="drBtn">${SVG(ICO.cal, 15)} ${fmtDM(from)} – ${fmtDM(to)}</button>
        <div class="fpop dpop-r cal-pop" id="drPop"><div id="drCal" data-from="${from}" data-to="${to}"></div>
          ${dash.from ? '<button class="btn sm ghost cal-clear" id="drX" type="button">Tozalash</button>' : ''}</div></div>
      <div class="dwrap"><button class="dbtn ${nf ? 'on' : ''}" id="dfBtn">${SVG(ICO.filter, 15)} Filtr${nf ? `<b>${nf}</b>` : ''}</button>
        <div class="fpop dpop-r" id="dfPop">
          <label>Obyekt<select id="dfP"><option value="all">Barcha obyektlar</option>${db.projects.map(p => `<option value="${p.id}" ${dash.project === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <label>Menejer<select id="dfM"><option value="all">Barcha menejerlar</option>${(db.managers || []).map(m => `<option value="${esc(m)}" ${dash.manager === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
          ${nf ? '<button class="btn sm ghost" id="dfX" type="button">Filtrni tozalash</button>' : ''}</div></div>
    </div>
  </div>`;
}

/* Sana oraligʻi kalendari: oy boʻyicha oʻtish, 1-bosish — boshlanish, 2-bosish — tugash (darhol qoʻllanadi).
   Oraliq lenta bilan, chetki kunlar toʻq sariq; kelajakdagi kunlar tanlanmaydi. */
function calRange(el, onPick) {
  if (!el) return;
  const t = today();
  let a = el.dataset.from || '', b = el.dataset.to || '', hover = '';
  let view = (b || t).slice(0, 7);
  const draw = () => {
    const [y, mo] = view.split('-').map(Number);
    const first = new Date(y, mo - 1, 1), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7)); // dushanbadan
    const lo = b ? a : (hover && a ? (hover < a ? hover : a) : a), hi = b ? b : (hover && a ? (hover < a ? a : hover) : a);
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const s = ymd(d), out = d.getMonth() !== mo - 1, fut = s > t;
      const inR = lo && hi && s >= lo && s <= hi, edge = s === lo || s === hi;
      const cls = ['cal-d', out && 'out', fut && 'fut', inR && 'in', edge && lo && 'edge', inR && s === lo && 'lo', inR && s === hi && 'hi', s === t && 'tod'].filter(Boolean).join(' ');
      cells += `<button type="button" class="${cls}" data-d="${s}" ${fut ? 'disabled' : ''}><span>${d.getDate()}</span></button>`;
    }
    const nextOk = view < t.slice(0, 7);
    el.innerHTML = `<div class="cal-h"><button type="button" class="cal-nav" data-m="-1">‹</button><b>${MONTHS_FULL[mo - 1]} ${y}</b><button type="button" class="cal-nav" data-m="1" ${nextOk ? '' : 'disabled'}>›</button></div>
      <div class="cal-w">${['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'].map(w => `<span>${w}</span>`).join('')}</div>
      <div class="cal-g">${cells}</div><div class="cal-hint">${a && !b ? 'Endi tugash kunini bosing' : 'Boshlanish va tugash kunini bosing'}</div>`;
    $$('[data-m]', el).forEach(btn => btn.onclick = e => { e.stopPropagation(); view = addMonths(view + '-01', +btn.dataset.m).slice(0, 7); draw(); });
    $$('[data-d]', el).forEach(btn => {
      btn.onclick = e => { e.stopPropagation(); const s = btn.dataset.d; if (!a || b) { a = s; b = ''; hover = ''; draw(); } else { let f = a, z = s; if (z < f) [f, z] = [z, f]; a = f; b = z; draw(); onPick(f, z); } };
      btn.onmouseenter = () => { if (a && !b && hover !== btn.dataset.d) { hover = btn.dataset.d; draw(); } };
    });
  };
  draw();
}

function dashBind() {
  const pops = ['#dqPop', '#bellPop', '#drPop', '#dfPop'].map(s => $(s));
  const closeAll = except => pops.forEach(p => p !== except && p.classList.remove('open'));
  const tog = (btn, pop) => { $(btn).onclick = e => { e.stopPropagation(); closeAll(pop); pop.classList.toggle('open'); }; pop.onclick = e => e.stopPropagation(); };
  tog('#dqF', pops[0]); tog('#bellBtn', pops[1]); tog('#drBtn', pops[2]); tog('#dfBtn', pops[3]);
  const res = $('#dRes');
  const onDoc = () => { closeAll(); res.classList.remove('open'); };
  document.addEventListener('click', onDoc);
  cleanup = () => document.removeEventListener('click', onDoc);
  // qidiruv — natijalar joyida yangilanadi (fokus yoʻqolmaydi)
  const runQ = () => {
    const q = $('#dq').value.trim().toLowerCase();
    if (!q) { res.classList.remove('open'); return; }
    const L = dash.scope === 'deals' ? [] : db.leads.filter(l => (l.name + ' ' + l.phone).toLowerCase().includes(q)).slice(0, 6);
    const D = dash.scope === 'leads' ? [] : db.deals.filter(d => (d.client + ' ' + d.no + ' ' + d.phone).toLowerCase().includes(q)).slice(0, 6);
    res.innerHTML = (L.length ? `<div class="fstat-h">Lidlar</div>${L.map(l => `<button class="bitem" data-rl="${l.id}"><span class="bdot b"></span><span><b>${esc(l.name || 'Nomsiz lid')}</b><small>${esc(l.phone)} · ${esc(STAGES.find(s => s[0] === l.stage)?.[1] || '')}</small></span></button>`).join('')}` : '')
      + (D.length ? `<div class="fstat-h">Shartnomalar</div>${D.map(d => `<button class="bitem" data-rd="${d.id}"><span class="bdot g"></span><span><b>${esc(d.client)}</b><small>${d.no} · ${money(d.total)}</small></span></button>`).join('')}` : '')
      || '<div class="muted" style="padding:10px">Hech narsa topilmadi</div>';
    res.classList.add('open');
    $$('[data-rl]', res).forEach(b => b.onclick = () => { location.hash = '#/lead?id=' + b.dataset.rl; });
    $$('[data-rd]', res).forEach(b => b.onclick = () => openDeal(b.dataset.rd));
  };
  $('#dq').oninput = runQ; $('#dq').onfocus = runQ; $('#dq').onclick = e => e.stopPropagation(); res.onclick = e => e.stopPropagation();
  $$('[name=dqs]').forEach(r => r.onchange = () => { dash.scope = r.value; const b = $('#dqF'); b.classList.toggle('on', dash.scope !== 'all'); b.innerHTML = `${SVG(ICO.filter, 15)} Filtr${dash.scope !== 'all' ? '<b>1</b>' : ''}`; runQ(); });
  const notifs = dashNotifs();
  $$('[data-ni]').forEach(b => b.onclick = () => { const n = notifs[+b.dataset.ni]; closeAll(); if (n.deal) openDeal(n.deal); else if (n.lead) location.hash = '#/lead?id=' + n.lead; else if (n.href) location.hash = n.href; });
  $$('[data-days]').forEach(b => b.onclick = () => { dash.p = b.dataset.days; dash.from = dash.to = ''; rerender(); });
  calRange($('#drCal'), (f, t) => { dash.from = f; dash.to = t; rerender(); });
  if ($('#drX')) $('#drX').onclick = () => { dash.from = dash.to = ''; rerender(); };
  const reopen = () => { rerender(); $('#dfPop')?.classList.add('open'); };
  $('#dfP').onchange = e => { dash.project = e.target.value; reopen(); };
  $('#dfM').onchange = e => { dash.manager = e.target.value; reopen(); };
  if ($('#dfX')) $('#dfX').onclick = () => { dash.project = dash.manager = 'all'; rerender(); };
  $$('[data-deal]').forEach(r => r.onclick = () => openDeal(r.dataset.deal));
}

function dashData() {
  const [from, to] = dashRange();
  const filtered = dash.project !== 'all' || dash.manager !== 'all';
  const deals = db.deals.filter(d => (dash.project === 'all' || d.projectId === dash.project) && (dash.manager === 'all' || d.manager === dash.manager));
  const ids = new Set(deals.map(d => d.id));
  const pays = filtered ? db.payments.filter(p => ids.has(p.dealId)) : db.payments;
  const apts = allApts().filter(x => dash.project === 'all' || x.p.id === dash.project);
  const leads = db.leads.filter(l => dash.manager === 'all' || l.manager === dash.manager);
  const inR = s => { const d = String(s || '').slice(0, 10); return d >= from && d <= to; };
  return { from, to, deals, pays, apts, leads, inR };
}

function renderDashboard() {
  // Asosiy sahifada "Bugun/Bu oy" kabi davr tugmasi yoʻq — 30 kunga qaytamiz (sana oraligʻi saqlanadi)
  if (!PRESETS.dashboard.some(([k]) => k === dash.p) && !dash.from) dash.p = '30';
  const F = dashData();
  VIEW.innerHTML = `<div class="dash">${dashHeader()}<div class="dash-body">${dashMain(F)}</div></div>`;
  dashBind();
}
function renderSotuv() {
  // "Bugun/Kecha" tugmalari olib tashlangan — eski tanlov qolgan boʻlsa 30 kunga qaytamiz
  if (!PRESETS.sotuv.some(([k]) => k === dash.p) && !dash.from) dash.p = '30';
  const F = dashData();
  VIEW.innerHTML = `<div class="dash">${dashHeader('sotuv')}<div class="dash-body">${dashSales(F)}</div></div>`;
  dashBind(); svBind(F);
}

/* ================= SOTUV HISOBOTI =================
   Ilm Town "Sotuv hisoboti" (reja/fakt, kunlik hisobot, dinamika, voronka, manbalar, menejerlar)
   + Brickly sotuvlari (obyektlar, shartnomalar). Davr va filtr Dashboard bilan umumiy. */
const OPEN_STAGES = STAGES.filter(([k]) => k !== 'lost').map(([k]) => k);
const STAGE_BY_NAME = Object.fromEntries(STAGES.map(([k, n]) => [n, k]));
const svPct = (a, b) => b ? Math.round(a / b * 100) : 0;
const svMedian = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const svMin = m => m == null ? '—' : m < 60 ? `${m} daq` : m < 1440 ? `${Math.floor(m / 60)} s ${m % 60 ? (m % 60) + ' daq' : ''}`.trim() : `${Math.round(m / 1440)} kun`;
const tsMin = s => { const t = new Date(String(s).length <= 10 ? s + 'T00:00' : s).getTime(); return isNaN(t) ? null : t / 6e4; };
// lidning bosqich oʻtishlari: {to, at}. Eski/namunaviy lidlarda tarix yoʻq — hozirgi bosqich oxirgi yangilangan kuni deb olinadi
function stageMoves(l) {
  const mv = (l.events || []).filter(e => e.t === 'stage').map(e => ({ to: STAGE_BY_NAME[String(e.text).split('→').pop().trim()], at: e.at })).filter(x => x.to);
  if (!mv.length && l.stage !== 'new') mv.push({ to: l.stage, at: l.updatedAt || l.createdAt });
  return mv;
}
// lid qaysi bosqichgacha yetgan (rad etilgan lid ham erishgan eng uzoq bosqichini saqlaydi)
const furthest = l => Math.max(0, OPEN_STAGES.indexOf(l.stage), ...stageMoves(l).map(m => OPEN_STAGES.indexOf(m.to)));
// lid kelgandan birinchi harakatgacha (bosqich, izoh, vazifa) daqiqalar; null — hali olinmagan
function reactMin(l) {
  const ev = l.events || [], c = ev.find(e => e.t === 'create'); if (!c) return null;
  const t0 = tsMin(c.at), first = ev.filter(e => e !== c && ['stage', 'note', 'task', 'done'].includes(e.t)).map(e => tsMin(e.at)).filter(t => t != null && t >= t0).sort((a, b) => a - b)[0];
  return first == null ? null : Math.round(first - t0);
}
const barList = (items, color) => { const mx = Math.max(1, ...items.map(i => i.value)); return `<div class="blst">${items.map(i => `<div class="bl-row"><div class="bl-top"><span>${i.label}</span><b>${i.value}${i.sub ? ` <small class="muted">${i.sub}</small>` : ''}</b></div><div class="bl-track"><div style="width:${i.value / mx * 100}%;min-width:${i.value ? 6 : 0}px;background:${i.color || color}"></div></div></div>`).join('')}</div>`; };
// Kunlik hisobot qatorlari (Ilm Town REPORT_LINES kabi, Brickly maʼlumotiga moslab)
const REP_LINES = [['Instagram lidlar', 'srcInstagram'], ['Telegram lidlar', 'srcTelegram'], ['Facebook lidlar', 'srcFacebook'], ['Boshqa manbalar', 'srcOther'],
  ['Ishlangan lidlar', 'worked'], ['Izoh yozildi', 'notes'], ['Vazifa qoʻyildi', 'tasks'], ['Uchrashuvga yozildi', 'meeting'], ['Bronga oʻtdi', 'booking'], ['Rad etildi', 'lostN']];
const ROLE_LABEL = { admin: 'Admin', menejer: 'Sotuv menejeri', kassir: 'Kassir', omborchi: 'Omborchi' };
const staffRole = n => ROLE_LABEL[(staff || []).find(u => u.name === n)?.role] || 'Sotuv menejeri';
const pctCls = p => p >= 100 ? 'ok' : p >= 80 ? 'mid' : 'low';
const PF_METRICS = [['leads', 'Yangi lidlar', '#3b82f6'], ['meeting', 'Uchrashuvga keldi', '#f59e0b'], ['sales', 'Sotuv', '#22c55e']];
const WD = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];

/* Plan/Fakt kartochkasi ichi: Bugun | Oy tablari, har qator lid kartasi yoki shartnomani ochadi */
function pfOpen(k, F) {
  const t = today(), mon = dash.pfMon || t.slice(0, 7);
  const [, title, color] = PF_METRICS.find(x => x[0] === k) || [];
  let items = [];
  if (k === 'leads') items = F.leads.filter(l => String(l.createdAt || '').startsWith(mon)).map(l => ({ at: String(l.createdAt).slice(0, 10), name: l.name || 'Nomsiz lid', sub: [l.phone, l.source].filter(Boolean).join(' · '), right: l.manager || '', open: () => { location.hash = '#/lead?id=' + encodeURIComponent(l.id); } }));
  else if (k === 'meeting') for (const l of F.leads) for (const mv of stageMoves(l)) { const d = String(mv.at || '').slice(0, 10); if (mv.to === 'meeting' && d.startsWith(mon)) items.push({ at: d, name: l.name || 'Nomsiz lid', sub: [l.phone, l.source].filter(Boolean).join(' · '), right: l.manager || '', open: () => { location.hash = '#/lead?id=' + encodeURIComponent(l.id); } }); }
  else items = F.deals.filter(d => String(d.createdAt || '').startsWith(mon)).map(d => { const x = findApt(d.aptId); return { at: String(d.createdAt).slice(0, 10), name: `${d.no} · ${d.client}`, sub: x ? `${x.p.name} · ${x.b.name}-№${x.a.num}` : '', right: money(d.total), open: () => openDeal(d.id) }; });
  items.sort((a, b) => b.at.localeCompare(a.at));
  const todayItems = items.filter(i => i.at === t);
  let tab = mon === t.slice(0, 7) ? 'today' : 'month';
  const m = openModal(`<button class="x" data-close>✕</button><h3><span class="pf-dot" style="background:${color}"></span> ${title} · ${MONTHS_FULL[+mon.slice(5) - 1]} ${mon.slice(0, 4)}</h3><div id="pfList"></div>
    <div class="actions"><button class="btn" data-close>Yopish</button></div>`);
  const draw = () => {
    const list = tab === 'today' ? todayItems : items;
    $('#pfList', m).innerHTML = `<div class="imod-tabs">${mon === t.slice(0, 7) ? `<button class="${tab === 'today' ? 'on' : ''}" data-pt="today">Bugun (${todayItems.length})</button>` : ''}<button class="${tab === 'month' ? 'on' : ''}" data-pt="month">Oy (${items.length})</button></div>
      <div class="pf-list">${list.map((it, i) => `<button class="pf-row" data-pi="${i}"><span class="pf-rd">${fmtD(it.at).slice(0, 5)}</span><span class="pf-rn"><b>${esc(it.name)}</b><small>${esc(it.sub)}</small></span><span class="pf-rr">${esc(it.right)}</span><span class="pf-go">›</span></button>`).join('') || '<div class="ibx-empty">Bu davrda yozuv yoʻq</div>'}</div>`;
    $$('[data-pt]', m).forEach(b => b.onclick = () => { tab = b.dataset.pt; draw(); });
    $$('[data-pi]', m).forEach(b => b.onclick = () => { const it = list[+b.dataset.pi]; closeModal(); it.open(); });
  };
  draw();
}

/* Plan / Fakt — Ilm Town kabi: 3 koʻrsatkich, bugun va oy, bugungacha plan, prognoz va kunlik jadval */
function planFact(F) {
  const t = today(), mon = dash.pfMon || t.slice(0, 7), m1 = mon + '-01';
  const D = new Date(+mon.slice(0, 4), +mon.slice(5), 0).getDate();
  const last = mon === t.slice(0, 7) ? +t.slice(8) : mon < t.slice(0, 7) ? D : 0;   // nechta kun oʻtdi
  const plan = db.company?.salesPlan?.[mon] || {};
  const dayPlan = (P, i) => Math.floor((i + 1) * P / D) - Math.floor(i * P / D);
  // har kun uchun fakt
  const fact = { leads: {}, meeting: {}, sales: {} }, inc = (k, d) => { if (d && d.startsWith(mon)) fact[k][d.slice(0, 10)] = (fact[k][d.slice(0, 10)] || 0) + 1; };
  for (const l of F.leads) { inc('leads', l.createdAt); for (const mv of stageMoves(l)) if (mv.to === 'meeting') inc('meeting', String(mv.at)); }
  for (const d of F.deals) inc('sales', d.createdAt);
  const day = i => `${mon}-${pad(i + 1)}`;
  const curI = Math.max(0, last - 1), dayLbl = last === +t.slice(8) && mon === t.slice(0, 7) ? 'Bugun' : 'Oxirgi kun';
  const cards = PF_METRICS.map(([k, l, c]) => {
    const P = plan[k] || 0, fm = Object.values(fact[k]).reduce((a, b) => a + b, 0);
    const fd = last ? fact[k][day(curI)] || 0 : 0, pd = last ? dayPlan(P, curI) : 0;
    let upTo = 0; for (let i = 0; i < last; i++) upTo += dayPlan(P, i);
    const prog = last ? Math.round(fm / last * D) : 0;
    return `<div class="pf-card pf-click" data-pfk="${k}" role="button" tabindex="0" title="Roʻyxatni ochish"><div class="pf-t"><span class="pf-dot" style="background:${c}"></span>${l}<span class="pf-go">›</span></div>
      <div class="pf-lbl">${dayLbl}</div><div class="pf-big"><b>${fd}</b><small>/ ${pd}</small><span class="pf-p ${pctCls(svPct(fd, pd))}">${pd ? svPct(fd, pd) + '%' : '—'}</span></div>
      <div class="pf-mon"><span class="pf-lbl">Oy</span><span><b>${fm}</b> <small class="muted">/ ${P || '—'}</small></span></div>
      <div class="bl-track"><div style="width:${Math.min(100, svPct(fm, P))}%;background:${c}"></div></div>
      <div class="pf-foot"><span>Bugungacha plan: ${upTo} · <b class="pf-p ${pctCls(svPct(fm, upTo))}">${upTo ? svPct(fm, upTo) + '%' : '—'}</b></span><span>Prognoz: ${prog}</span></div></div>`;
  }).join('');
  const days = []; for (let i = last - 1; i >= 0; i--) days.push(i);
  const shown = dash.pfAll ? days : days.slice(0, 7);
  const rows = shown.map(i => { const d = day(i), wd = WD[parseD(d).getDay()];
    return `<tr><td class="pf-day"><b>${pad(i + 1)}.${mon.slice(5)}</b> <small class="muted">${wd}</small>${d === t ? ' <small class="pf-today">bugun</small>' : ''}</td>${PF_METRICS.map(([k], j) => { const p = dayPlan(plan[k] || 0, i), f = fact[k][d] || 0;
      return `<td class="num pfc c${j}">${p}</td><td class="num pfc c${j}"><b>${f}</b></td><td class="num pfc c${j}"><span class="pf-p ${pctCls(svPct(f, p))}">${p ? svPct(f, p) + '%' : '—'}</span></td>`; }).join('')}</tr>`; }).join('');
  return `<div class="card pf"><div class="sv-h"><div><h3>Plan / Fakt</h3><p class="muted">Lid va sotuv kun boʻyicha (00:00–24:00), uchrashuv — lid «Uchrashuv» bosqichiga oʻtgan kun</p></div>
    <div class="sv-act"><button class="pf-nav" data-pfm="-1" title="Oldingi oy">‹</button><b class="pf-month">${MONTHS_FULL[+mon.slice(5) - 1]} ${mon.slice(0, 4)}</b><button class="pf-nav" data-pfm="1" title="Keyingi oy">›</button>
    ${isAdmin() ? `<button class="btn sm" id="svPlan">✎ Planni oʻzgartirish</button>` : ''}</div></div>
    <div class="pf-cards">${cards}</div>
    ${last ? `<div style="overflow:auto;margin-top:16px"><table class="pf-table"><tr><th rowspan="2">Kun</th>${PF_METRICS.map(([, l, c], j) => `<th colspan="3" class="pfc c${j} pf-gh"><span class="pf-dot" style="background:${c}"></span>${l}</th>`).join('')}</tr>
      <tr>${PF_METRICS.map((_, j) => `<th class="num pfc c${j}">Plan</th><th class="num pfc c${j}">Fakt</th><th class="num pfc c${j}">%</th>`).join('')}</tr>${rows}</table></div>
      ${days.length > 7 ? `<button class="btn sm ghost" id="pfAll" style="margin-top:8px">${dash.pfAll ? 'Yigʻish' : `Hamma kunlar (${days.length})`}</button>` : ''}` : '<p class="muted" style="margin-top:12px">Bu oy hali boshlanmagan</p>'}
    ${!Object.values(plan).some(Boolean) ? '<p class="muted" style="font-size:12px;margin:10px 0 0">Bu oyga plan kiritilmagan — «Planni oʻzgartirish» tugmasi orqali kiriting.</p>' : ''}</div>`;
}
const MONTHS_FULL = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
const svKpi = (ic, l, v, s, cls = '') => `<div class="kpi ${cls}">${ic}<div class="l">${l}</div><div class="v">${v}</div><div class="s" title="${esc(s)}">${s}</div></div>`;

function svCompute({ from, to, deals, pays, leads, inR }) {
  const ds = deals.filter(d => inR(d.createdAt)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const dsIds = new Set(ds.map(d => d.id));
  const payR = pays.filter(p => inR(p.date));
  const dealOf = Object.fromEntries(deals.map(d => [d.id, d]));
  const revenue = payR.reduce((s, p) => s + p.amount, 0);
  const sum = ds.reduce((s, d) => s + d.total, 0), down = ds.reduce((s, d) => s + d.down, 0);
  const lr = leads.filter(l => inR(l.createdAt));
  const byPhone = new Map(leads.map(l => [normPhone(l.phone), l]));
  const leadOfDeal = d => byPhone.get(normPhone(d.phone));
  const won = l => l.stage === 'contract';
  const lost = lr.filter(l => l.stage === 'lost');
  const reacts = lr.map(reactMin);
  const far = lr.map(furthest);
  const reached = k => far.filter(f => f >= OPEN_STAGES.indexOf(k)).length;
  const funnel = OPEN_STAGES.map((k, i) => ({ k, n: far.filter(f => f >= i).length, base: i ? far.filter(f => f >= i - 1).length : null }));
  const reasons = new Map(); for (const l of lost) { const r = l.lostReason || 'Sabab yozilmagan'; reasons.set(r, (reasons.get(r) || 0) + 1); }
  // manba boʻyicha: davrdagi yangi lidlar + davrdagi sotuvlar (shartnoma telefoni orqali lidga bogʻlanadi)
  const src = new Map(); const row = k => { if (!src.has(k)) src.set(k, { leads: [], sold: [], rev: 0 }); return src.get(k); };
  for (const l of lr) row(l.source || 'Manba nomaʼlum').leads.push(l);
  for (const d of ds) row(leadOfDeal(d)?.source || 'Manba nomaʼlum').sold.push(d);
  for (const p of payR) if (dsIds.has(p.dealId)) { const d = dealOf[p.dealId]; row(leadOfDeal(d)?.source || 'Manba nomaʼlum').rev += p.amount; }
  const bySrc = [...src].sort((a, b) => b[1].sold.length - a[1].sold.length || b[1].leads.length - a[1].leads.length);
  // menejerlar
  const names = [...new Set([...(db.managers || []), ...ds.map(d => d.manager), ...lr.map(l => l.manager)].filter(Boolean))];
  const now = nowLocal();
  const mgr = names.map(n => {
    const ul = lr.filter(l => l.manager === n), ud = ds.filter(d => d.manager === n), all = leads.filter(l => l.manager === n);
    const moves = all.flatMap(l => stageMoves(l)).filter(m => inR(m.at));
    return {
      n, leads: ul.length, sales: ud.length, sum: ud.reduce((s, d) => s + d.total, 0),
      rev: payR.filter(p => dealOf[p.dealId]?.manager === n).reduce((s, p) => s + p.amount, 0),
      conv: svPct(ul.filter(won).length, ul.length), react: svMedian(ul.map(reactMin).filter(x => x != null)),
      worked: all.filter(l => (l.events || []).some(e => e.t !== 'create' && inR(e.at))).length,
      meeting: moves.filter(m => m.to === 'meeting').length, booking: moves.filter(m => m.to === 'booking').length, lostN: moves.filter(m => m.to === 'lost').length,
      notes: all.reduce((s, l) => s + (l.events || []).filter(e => e.t === 'note' && inR(e.at)).length, 0),
      tasks: all.reduce((s, l) => s + (l.events || []).filter(e => e.t === 'task' && inR(e.at)).length, 0),
      srcInstagram: ul.filter(l => l.source === 'Instagram').length, srcTelegram: ul.filter(l => l.source === 'Telegram').length,
      srcFacebook: ul.filter(l => l.source === 'Facebook').length, srcOther: ul.filter(l => !['Instagram', 'Telegram', 'Facebook'].includes(l.source)).length,
      overdue: all.reduce((s, l) => s + openTasks(l).filter(t => t.due && t.due < now).length, 0),
      bare: all.filter(l => leadFlag(l) === 'bare').length,
    };
  }).sort((a, b) => b.sales - a.sales || b.sum - a.sum);
  const group = key => { const m = new Map(); for (const d of ds) { const k = key(d) || '—'; const g = m.get(k) || { n: 0, s: 0 }; g.n++; g.s += d.total; m.set(k, g); } return [...m].sort((a, b) => b[1].s - a[1].s); };
  // dinamika: 31 kungacha — kunlik, undan koʻp — haftalik
  const nd = daysBetween(from, to) + 1, step = nd > 31 ? 7 : 1, slots = [];
  for (let s = from; s <= to; s = addDays(s, step)) { const e = addDays(s, step - 1) > to ? to : addDays(s, step - 1); const dd = ds.filter(d => d.createdAt >= s && d.createdAt <= e); slots.push({ s, e, n: dd.length, sum: dd.reduce((a, d) => a + d.total, 0) }); }
  return { ds, revenue, sum, down, lr, lost, reacts, reached, funnel, reasons: [...reasons].sort((a, b) => b[1] - a[1]), bySrc, mgr, slots, step,
    byProj: group(d => findProject(d.projectId)?.name), conv: svPct(lr.filter(won).length, lr.length) };
}

function svReportText(S, from, to) {
  const L = [...REP_LINES, ['Sotuv', 'sales']];
  const tot = Object.fromEntries(L.map(([, k]) => [k, S.mgr.reduce((s, m) => s + m[k], 0)]));
  const block = (name, r, sum, rev) => `${name}\n${L.map(([l, k]) => `${l}: ${r[k]}`).join('\n')}\nSumma: ${money(sum)}\nTushum: ${money(rev)}`;
  const head = `${db.company?.name || 'Brickly'} — sotuv hisoboti (${fmtD(from)}${from !== to ? ' – ' + fmtD(to) : ''})`;
  const parts = dash.repView === 'total' ? [] : S.mgr.map(m => block(m.n, m, m.sum, m.rev));
  return [head, ...parts, block('JAMI', tot, S.sum, S.revenue)].join('\n\n');
}

function dashSales(F) {
  const { from, to } = F, S = svCompute(F), per = `${fmtDM(from)} – ${fmtDM(to)}`;
  const repCols = REP_LINES;
  const tot = Object.fromEntries([...REP_LINES.map(([, k]) => k), 'sales'].map(k => [k, S.mgr.reduce((s, m) => s + m[k], 0)]));
  const repCards = (dash.repView === 'total' ? [] : S.mgr.map(m => ({ name: m.n, r: m, sum: m.sum, rev: m.rev }))).concat([{ name: dash.repView === 'total' ? `Umumiy natija · ${S.mgr.length} xodim` : 'Jami', r: tot, sum: S.sum, rev: S.revenue, total: true }]);
  const mxS = Math.max(1, ...S.slots.map(s => s.n));
  const SRC = s => { const [c, d] = SRC_ICON[s] || ['#64748b', '']; return `${d ? `<span style="color:${c}">${SVG(d, 13)}</span> ` : ''}${esc(s)}`; };
  return `
  ${planFact(F)}

  <div class="card" style="margin-top:16px"><div class="sv-h"><div><h3>${from === to ? 'Kunlik hisobot' : 'Davr hisoboti'}</h3><p class="muted">${fmtD(from)}${from !== to ? ' — ' + fmtD(to) : ''} · menejerlar boʻyicha</p></div>
    <div class="sv-act"><div class="dseg sm">${[['staff', 'Xodimlar boʻyicha'], ['total', 'Umumiy']].map(([k, l]) => `<button data-rv="${k}" class="${dash.repView === k ? 'on' : ''}">${l}</button>`).join('')}</div><button class="btn sm primary" id="svCopy">Nusxa olish</button></div></div>
    <div class="rep-cards">${repCards.map(c => `<div class="rep-card ${c.total ? 'tot' : ''}"><div class="rep-h">${c.total ? `<span class="rep-ok">✓</span>` : avatar(c.name, 28)}<span class="rep-n"><b>${esc(c.name)}</b>${c.total ? '' : `<small>${esc(staffRole(c.name))}</small>`}</span><span class="rep-s"><b style="color:${c.r.sales ? '#16a34a' : 'inherit'}">${c.r.sales}</b><small>sotuv</small></span></div>
      ${repCols.map(([l, k]) => `<div class="rep-l"><span>${l}</span><b class="${c.r[k] ? '' : 'muted'}">${c.r[k]}</b></div>`).join('')}<div class="rep-l"><span>Sotuv summasi</span><b>${kmoney(c.sum)}</b></div><div class="rep-l"><span>Tushum</span><b>${kmoney(c.rev)}</b></div></div>`).join('')}</div></div>

  <div class="card" style="margin-top:16px"><div class="sv-h"><div><h3>Sotuvlar dinamikasi</h3><p class="muted">Tuzilgan shartnomalar · ${S.step > 1 ? 'haftalik' : 'kunlik'}</p></div><div style="text-align:right"><b style="font-size:20px">${S.ds.length} ta</b><div class="muted" style="font-size:12px">${per}</div></div></div>
    <div class="svbars">${S.slots.map((s, i) => `<div class="svb" title="${fmtD(s.s)}${s.e !== s.s ? ' – ' + fmtD(s.e) : ''}: ${s.n} ta · ${money(s.sum)}"><span>${s.n || ''}</span><i style="height:${s.n / mxS * 100}%"></i><em>${S.slots.length > 16 && i % 3 ? '' : fmtDM(s.s)}</em></div>`).join('')}</div></div>

  <h2 class="dash-sec">Sotuv</h2>
  <div class="kpis">
    ${svKpi(KIC.key, 'Yangi lidlar', S.lr.length, `shu davrda ${S.ds.length} ta sotuv`)}
    ${svKpi(KIC.trend, 'Lidni ishga olish', svMin(svMedian(S.reacts.filter(x => x != null))), `kutmoqda ${S.reacts.filter(x => x == null).length} · bosqich, izoh yoki vazifa`)}
    ${svKpi(KIC.key, 'Sotuvlar · konversiya', `${S.ds.length} · ${S.conv}%`, `liddan shartnomaga · rad etdi: ${S.lost.length}`)}
    ${svKpi(KIC.home, 'Uchrashuvga yozildi', `${S.reached('meeting')} · ${svPct(S.reached('meeting'), S.lr.length)}%`, 'davrdagi lidlardan')}
    ${svKpi(KIC.home, 'Bronga oʻtdi', `${S.reached('booking')} · ${svPct(S.reached('booking'), S.lr.length)}%`, 'davrdagi lidlardan')}
    ${svKpi(KIC.cash, 'Tushum', kmoney(S.revenue), money(S.revenue))}
    ${svKpi(KIC.trend, 'Sotuv summasi', kmoney(S.sum), `oʻrtacha ${kmoney(S.ds.length ? S.sum / S.ds.length : 0)}`)}
    ${svKpi(KIC.cash, 'Boshlangʻich toʻlovlar', kmoney(S.down), `${svPct(S.down, S.sum)}% summadan`)}
    ${svKpi(KIC.alert, 'Rad etildi', S.lost.length, `${svPct(S.lost.length, S.lr.length)}% lidlardan`, S.lost.length ? 'warn' : '')}
  </div>

  <div class="row">
    <div class="card grow"><h3>Voronka</h3><p class="muted sv-sub">Shu davrda kelgan lidlar qaysi bosqichgacha yetdi</p>
      ${S.lr.length ? barList(S.funnel.map(f => ({ label: STAGE_NAME[f.k], value: f.n, sub: f.base != null ? svPct(f.n, f.base) + '%' : '', color: STAGE_COLOR[f.k] }))) : '<p class="muted">Bu davrda lid yoʻq</p>'}</div>
    <div class="card grow"><h3>Manbalar</h3><p class="muted sv-sub">Lidlar soni va shartnomaga oʻtganlar ulushi</p>
      ${S.lr.length ? barList(SOURCES.map(s => { const ls = S.lr.filter(l => l.source === s), w = ls.filter(l => l.stage === 'contract').length; return { label: SRC(s), value: ls.length, sub: `${w} ta · ${svPct(w, ls.length)}%`, color: (SRC_ICON[s] || [])[0] }; }).filter(x => x.value).sort((a, b) => b.value - a.value), 'var(--blue)') : '<p class="muted">Bu davrda lid yoʻq</p>'}</div>
    <div class="card grow"><h3>Rad etish sabablari</h3><p class="muted sv-sub">${S.lost.length} ta lid rad etdi</p>
      ${S.reasons.length ? barList(S.reasons.map(([r, n]) => ({ label: esc(r), value: n })), '#ef4444') : '<p class="muted">Rad etganlar yoʻq</p>'}</div>
  </div>

  <div class="card" style="margin-top:16px"><h3>Sotuvlar qaysi manbadan</h3><p class="muted sv-sub">Sotuv — shu davrda tuzilgan shartnomalar, lid qachon kelganidan qatʼi nazar (shartnoma lidga telefon raqami orqali bogʻlanadi)</p>
    <div style="overflow:auto"><table><tr><th>Manba</th><th class="num">Yangi lidlar</th><th class="num">Sotuv</th><th class="num">Konv.</th><th class="num">Summa</th><th class="num">Tushum</th></tr>
    ${S.bySrc.map(([s, r]) => `<tr><td>${SRC(s)}</td><td class="num">${r.leads.length}</td><td class="num"><b style="color:${r.sold.length ? '#16a34a' : 'inherit'}">${r.sold.length}</b></td><td class="num">${svPct(r.leads.filter(l => l.stage === 'contract').length, r.leads.length)}%</td><td class="num">${r.sold.length ? kmoney(r.sold.reduce((a, d) => a + d.total, 0)) : '—'}</td><td class="num">${r.rev ? kmoney(r.rev) : '—'}</td></tr>`).join('') || '<tr><td colspan=6 class="muted">Bu davrda lid ham, sotuv ham yoʻq</td></tr>'}</table></div></div>

  <div class="card" style="margin-top:16px"><h3>Menejerlar natijasi</h3><p class="muted sv-sub">Kim qancha lid oldi, qanchasini sotdi va lidlarni qanchalik tez ishga oldi</p>
    <div style="overflow:auto"><table><tr><th>Xodim</th><th class="num">Lidlar</th><th class="num">Sotuv</th><th class="num">Konv.</th><th class="num">Summa</th><th class="num">Tushum</th><th class="num">Lidni olish</th><th class="num">Izohlar</th><th class="num">Kechikkan vazifa</th><th class="num">Vazifasiz lid</th></tr>
    ${S.mgr.map(m => `<tr><td><span class="sv-who">${avatar(m.n)}<b>${esc(m.n)}</b></span></td><td class="num">${m.leads}</td><td class="num"><b>${m.sales}</b></td><td class="num">${m.conv}%</td><td class="num">${kmoney(m.sum)}</td><td class="num">${kmoney(m.rev)}</td><td class="num">${svMin(m.react)}</td><td class="num">${m.notes}</td>
      <td class="num">${m.overdue ? `<a class="sv-chip r" data-crm="${esc(m.n)}" data-only="late">${m.overdue}</a>` : 0}</td><td class="num">${m.bare ? `<a class="sv-chip w" data-crm="${esc(m.n)}" data-only="bare">${m.bare}</a>` : 0}</td></tr>`).join('') || '<tr><td colspan=10 class="muted">Menejerlar yoʻq</td></tr>'}</table></div></div>

  <h2 class="dash-sec">Shartnomalar</h2>
  <div class="row">
    <div class="card grow"><h3>Menejerlar boʻyicha</h3>
      <table><tr><th>Menejer</th><th class="num">Sotuv</th><th class="num">Summa</th></tr>${S.mgr.filter(m => m.sales).map(m => `<tr><td>${esc(m.n)}</td><td class="num">${m.sales}</td><td class="num"><b>${kmoney(m.sum)}</b></td></tr>`).join('') || '<tr><td colspan=3 class="muted">Bu davrda sotuv yoʻq</td></tr>'}</table></div>
    <div class="card grow"><h3>Obyektlar boʻyicha</h3>
      <table><tr><th>Obyekt</th><th class="num">Sotuv</th><th class="num">Summa</th></tr>${S.byProj.map(([k, g]) => `<tr><td>${esc(k)}</td><td class="num">${g.n}</td><td class="num"><b>${kmoney(g.s)}</b></td></tr>`).join('') || '<tr><td colspan=3 class="muted">—</td></tr>'}</table></div>
  </div>
  <div class="card" style="margin-top:16px"><h3>Davrdagi shartnomalar · ${S.ds.length}</h3>
    <div style="overflow:auto"><table><tr><th>№</th><th>Mijoz</th><th>Obyekt</th><th>Menejer</th><th>Sana</th><th class="num">Summa</th><th class="num">Toʻlangan</th></tr>
    ${S.ds.map(d => { const x = findApt(d.aptId), st = dealStats(d); return `<tr class="click" data-deal="${d.id}"><td>${d.no}</td><td>${esc(d.client)}</td><td>${esc(x ? `${x.p.name} · ${x.b.name}-blok · ${x.a.num}-kv` : findProject(d.projectId)?.name || '—')}</td><td>${esc(d.manager || '—')}</td><td>${fmtD(d.createdAt)}</td><td class="num"><b>${money(d.total)}</b></td><td class="num">${money(st.paid)}</td></tr>`; }).join('') || '<tr><td colspan=7 class="muted">Bu davrda shartnoma yoʻq</td></tr>'}</table></div></div>`;
}

function svBind(F) {
  $$('[data-rv]').forEach(b => b.onclick = () => { dash.repView = b.dataset.rv; rerender(); });
  $('#svCopy').onclick = () => {
    const txt = svReportText(svCompute(F), F.from, F.to), btn = $('#svCopy');
    (navigator.clipboard?.writeText(txt) || Promise.reject()).then(() => { btn.textContent = '✓ Nusxa olindi'; setTimeout(() => { if (btn.isConnected) btn.textContent = 'Nusxa olish'; }, 2000); }).catch(() => toast('Nusxa olib boʻlmadi'));
  };
  $$('[data-crm]').forEach(a => a.onclick = () => { Object.assign(crm, { manager: a.dataset.crm, only: a.dataset.only, source: 'all', q: '' }); location.hash = '#/crm'; });
  $$('[data-pfm]').forEach(b => b.onclick = () => { dash.pfMon = addMonths((dash.pfMon || today().slice(0, 7)) + '-01', +b.dataset.pfm).slice(0, 7); dash.pfAll = false; rerender(); });
  // Plan/Fakt kartochkasi bosilganda — shu raqamni tashkil qilgan lidlar / shartnomalar roʻyxati
  $$('[data-pfk]').forEach(c => { c.onclick = () => pfOpen(c.dataset.pfk, F); c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pfOpen(c.dataset.pfk, F); } }; });
  if ($('#pfAll')) $('#pfAll').onclick = () => { dash.pfAll = !dash.pfAll; rerender(); };
  if ($('#svPlan')) $('#svPlan').onclick = () => {
    const mon = dash.pfMon || today().slice(0, 7), cur = db.company?.salesPlan?.[mon] || {};
    formModal(`Oy plani — ${MONTHS_FULL[+mon.slice(5) - 1]} ${mon.slice(0, 4)}`, [
      { name: 'leads', label: 'Yangi lidlar (oyiga)', type: 'number', min: 0, value: cur.leads || '' },
      { name: 'meeting', label: 'Uchrashuvga keldi (oyiga)', type: 'number', min: 0, value: cur.meeting || '' },
      { name: 'sales', label: 'Sotuv — kvartira (oyiga)', type: 'number', min: 0, value: cur.sales || '' },
    ], v => { db.company ||= {}; (db.company.salesPlan ||= {})[mon] = { leads: v.leads, meeting: v.meeting, sales: v.sales }; save(); rerender(); toast('Plan saqlandi'); });
  };
}

function dashMain({ from, to, deals, pays, apts, leads, inR }) {
  const t = today(), month = t.slice(0, 7);
  const cnt = { free: 0, booked: 0, sold: 0, blocked: 0 }; let freeValue = 0;
  for (const { a } of apts) { cnt[a.status]++; if (a.status === 'free') freeValue += a.price; }
  const payToday = pays.filter(p => p.date === t);
  const sumToday = payToday.reduce((s, p) => s + p.amount, 0);
  const sumMonth = pays.filter(p => inR(p.date)).reduce((s, p) => s + p.amount, 0);
  const salesMonth = deals.filter(d => inR(d.createdAt));
  const debtors = deals.map(d => ({ d, st: dealStats(d) })).filter(x => x.st.overdue > 0).sort((a, b) => b.st.overdue - a.st.overdue);
  const debt = debtors.reduce((s, x) => s + x.st.overdue, 0);
  const stockVal = db.materials.reduce((s, m) => s + m.qty * m.price, 0);
  const low = db.materials.filter(m => m.qty < m.minQty);
  const months = []; for (let i = 5; i >= 0; i--) months.push(addMonths(month + '-01', -i).slice(0, 7));
  const coll = months.map(m => pays.filter(p => p.date.startsWith(m)).reduce((s, p) => s + p.amount, 0));
  const sales = months.map(m => deals.filter(d => d.createdAt.startsWith(m)).length);
  const maxC = Math.max(...coll, 1), maxS = Math.max(...sales, 1);
  const total = apts.length || 1;
  const pct = k => cnt[k] / total * 100;
  const cg = `conic-gradient(var(--sold) 0 ${pct('sold')}%, var(--booked) 0 ${pct('sold') + pct('booked')}%, var(--free) 0 ${pct('sold') + pct('booked') + pct('free')}%, var(--blocked) 0 100%)`;
  const byMethod = METHODS.map(m => [m, payToday.filter(p => p.method === m).reduce((s, p) => s + p.amount, 0)]);
  const leadsNew = leads.filter(l => l.stage === 'new');
  const leadsR = leads.filter(l => inR(l.createdAt));
  return `
  <div class="kpis">
    <div class="kpi">${KIC.cash}<div class="l">Bugungi tushum</div><div class="v">${money(sumToday)}</div><div class="s">${payToday.length} ta toʻlov</div></div>
    <div class="kpi">${KIC.trend}<div class="l">Davr tushumi</div><div class="v">${kmoney(sumMonth)}</div><div class="s">${fmtDM(from)} – ${fmtDM(to)}</div></div>
    <div class="kpi">${KIC.key}<div class="l">Davrda sotildi</div><div class="v">${salesMonth.length} kv.</div><div class="s">${kmoney(salesMonth.reduce((s, d) => s + d.total, 0))}</div></div>
    <div class="kpi warn">${KIC.alert}<div class="l">Muddati oʻtgan qarz</div><div class="v">${kmoney(debt)}</div><div class="s">${debtors.length} ta shartnoma</div></div>
    <div class="kpi">${KIC.home}<div class="l">Boʻsh kvartiralar</div><div class="v">${cnt.free}</div><div class="s">qiymati ${kmoney(freeValue)}</div></div>
    <div class="kpi ${low.length ? 'warn' : ''}">${KIC.box}<div class="l">Ombor qiymati</div><div class="v">${kmoney(stockVal)}</div><div class="s">${low.length} ta material kam</div></div>
  </div>
  <div class="row">
    <div class="card grow" style="flex:2">
      <h3>Tushum dinamikasi (6 oy)</h3>
      <div class="bars">${months.map((m, i) => `<div class="bar"><div class="vl">${kmoney(coll[i])}</div><div class="col" style="height:${coll[i] / maxC * 130}px"></div><div class="lb">${MONTHS[+m.slice(5) - 1]}</div></div>`).join('')}</div>
      <div class="muted" style="margin-top:10px;font-size:12px">Sotuvlar soni: ${months.map((m, i) => `${MONTHS[+m.slice(5) - 1]} <b>${sales[i]}</b>`).join(' · ')}</div>
    </div>
    <div class="card grow">
      <h3>Kvartiralar holati</h3>
      <div style="display:flex;gap:20px;align-items:center">
        <div class="donut" style="background:${cg}"><span>${Math.round(pct('sold'))}%<br><small class="muted" style="font-size:11px;font-weight:500">sotilgan</small></span></div>
        <div class="legend">${Object.keys(STATUS).map(k => `<div class="it"><span class="dot" style="background:var(--${k})"></span>${STATUS[k].t}: <b>${cnt[k]}</b></div>`).join('')}</div>
      </div>
    </div>
  </div>
  <div class="row" style="margin-top:16px">
    <div class="card grow">
      <h3>Qarzdorlar (top)</h3>
      <table><tr><th>Mijoz</th><th>Shartnoma</th><th class="num">Qarz</th><th class="num">Kun</th></tr>
      ${debtors.slice(0, 7).map(x => `<tr class="click" data-deal="${x.d.id}"><td>${esc(x.d.client)}</td><td>${x.d.no}</td><td class="num" style="color:var(--sold);font-weight:600">${money(x.st.overdue)}</td><td class="num">${x.st.days}</td></tr>`).join('') || '<tr><td colspan=4 class="muted">Qarzdorlar yoʻq 🎉</td></tr>'}</table>
    </div>
    <div class="card grow">
      <h3>Bugungi toʻlovlar usuli</h3>
      <table>${byMethod.map(([m, v]) => `<tr><td>${m}</td><td class="num"><b>${money(v)}</b></td></tr>`).join('')}</table>
      <h3 style="margin-top:16px">Lidlar voronkasi <small class="muted" style="font-weight:500">· davrda ${leadsR.length} ta</small></h3>
      <table>${STAGES.map(([k, l]) => `<tr><td>${l}</td><td class="num"><b>${leadsR.filter(x => x.stage === k).length}</b></td></tr>`).join('')}</table>
    </div>
    <div class="card grow">
      <h3>Omborda kam qolgan</h3>
      <table>${low.map(m => `<tr><td>${esc(m.name)}</td><td class="num" style="color:var(--sold)">${m.qty} / ${m.minQty} ${m.unit}</td></tr>`).join('') || '<tr><td class="muted">Hammasi yetarli</td></tr>'}</table>
      <h3 style="margin-top:16px">Yangi lidlar</h3>
      <table>${leadsNew.slice(0, 5).map(l => `<tr><td>${esc(l.name)}</td><td><span class="badge b-blue">${l.source}</span></td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table>
      <div style="margin-top:10px"><a href="#/crm">Barcha lidlar →</a></div>
    </div>
  </div>`;
}

/* ================= PROJECTS ================= */
function renderProjects() {
  VIEW.innerHTML = `<div class="toolbar"><button class="btn primary" id="addProj">+ Yangi obyekt (TJM)</button><span class="sp"></span><span class="muted">Blok yaratilganda barcha qavat va kvartiralar avtomatik generatsiya qilinadi</span></div>
  ${db.projects.map(p => {
    const rows = p.blocks.map(b => {
      const c = { free: 0, booked: 0, sold: 0, blocked: 0 }; b.apartments.forEach(a => c[a.status]++);
      const sold = b.apartments.length ? Math.round(c.sold / b.apartments.length * 100) : 0;
      return `<tr><td><b>Blok ${esc(b.name)}</b></td><td class="num">${b.floors}</td><td class="num">${b.perFloor}</td><td class="num">${b.apartments.length}</td>
      <td><span class="badge b-free">${c.free}</span> <span class="badge b-booked">${c.booked}</span> <span class="badge b-sold">${c.sold}</span></td>
      <td><div class="progress"><div style="width:${sold}%"></div></div><small class="muted">${sold}%</small></td><td class="num">${money(b.pricePerM2)}</td>
      <td style="white-space:nowrap"><a class="btn sm" href="#/shaxmatka?block=${b.id}">Shaxmatka</a> <a class="btn sm" href="#/view3d?project=${p.id}">3D</a>
      <button class="btn sm" data-price="${b.id}">Narx %</button> <button class="btn sm danger" data-delb="${b.id}">✕</button></td></tr>`;
    }).join('');
    return `<div class="card" style="margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div><h3 style="margin:0">${esc(p.name)}</h3><div class="muted">${esc(p.address)} · Topshirish: ${esc(p.deadline || '—')}</div></div>
        <div><button class="btn" data-addb="${p.id}">+ Blok qoʻshish</button> <button class="btn" data-editp="${p.id}">Tahrirlash</button> <button class="btn danger" data-delp="${p.id}">Oʻchirish</button></div>
      </div>
      <table style="margin-top:12px"><tr><th>Blok</th><th class="num">Qavat</th><th class="num">Qavatda</th><th class="num">Jami</th><th>Boʻsh / Bron / Sotilgan</th><th>Sotuv</th><th class="num">1 m² narxi</th><th></th></tr>${rows || '<tr><td colspan=8 class="muted">Blok yoʻq</td></tr>'}</table></div>`;
  }).join('')}`;
  $('#addProj').onclick = () => formModal('Yangi obyekt', [
    { name: 'name', label: 'Nomi', required: true, full: true }, { name: 'address', label: 'Manzil', full: true }, { name: 'deadline', label: 'Topshirish muddati', type: 'month' },
  ], d => { db.projects.push({ id: uid(), ...d, blocks: [] }); save(); rerender(); toast('Obyekt qoʻshildi'); });
  $$('[data-editp]').forEach(b => b.onclick = () => {
    const p = findProject(b.dataset.editp);
    formModal('Obyektni tahrirlash', [{ name: 'name', label: 'Nomi', value: p.name, full: true }, { name: 'address', label: 'Manzil', value: p.address, full: true }, { name: 'deadline', label: 'Topshirish', type: 'month', value: p.deadline }],
      d => { Object.assign(p, d); save(); rerender(); });
  });
  $$('[data-delp]').forEach(b => b.onclick = () => {
    const p = findProject(b.dataset.delp);
    if (db.deals.some(d => d.projectId === p.id)) return toast('Shartnomalari bor obyektni oʻchirib boʻlmaydi');
    if (confirm(`"${p.name}" oʻchirilsinmi?`)) { db.projects = db.projects.filter(x => x !== p); save(); rerender(); }
  });
  $$('[data-addb]').forEach(btn => btn.onclick = () => {
    const p = findProject(btn.dataset.addb);
    formModal(`${esc(p.name)} — yangi blok`, [
      { name: 'name', label: 'Blok nomi', value: String.fromCharCode(65 + p.blocks.length), required: true },
      { name: 'floors', label: 'Qavatlar soni', type: 'number', value: 12, min: 1, max: 60 },
      { name: 'per', label: 'Har qavatda kvartira', type: 'number', value: 6, min: 1, max: 20 },
      { name: 'ppm', label: '1 m² narxi ($)', type: 'number', value: 800 },
      { name: 'layout', label: 'Xonalar ketma-ketligi (masalan 1,2,3,2)', value: '1,2,3,3,2,1', full: true },
    ], d => {
      if (d.floors < 1 || d.per < 1) return false;
      p.blocks.push(makeBlock(d.name, Math.min(60, d.floors), Math.min(20, d.per), d.ppm, d.layout)); save(); rerender(); toast(`Blok yaratildi: ${d.floors * d.per} ta kvartira`);
    }, { preview: d => `Jami <b>${(d.floors || 0) * (d.per || 0)}</b> ta kvartira generatsiya qilinadi. Narx qavat oshgani sari +0.6%.`, submit: 'Yaratish' });
  });
  $$('[data-price]').forEach(btn => btn.onclick = () => {
    const b = allApts().find(x => x.b.id === btn.dataset.price).b;
    formModal(`Blok ${esc(b.name)} — narxni oʻzgartirish`, [{ name: 'pct', label: 'Oʻzgarish % (masalan 5 yoki -3)', type: 'number', value: 5, step: 0.1 }, { name: 'onlyFree', label: 'Faqat boʻsh kvartiralarga', type: 'checkbox', value: true }],
      d => { b.apartments.forEach(a => { if (!d.onlyFree || a.status === 'free') a.price = Math.round(a.price * (1 + d.pct / 100) / 100) * 100; }); b.pricePerM2 = Math.round(b.pricePerM2 * (1 + d.pct / 100)); save(); rerender(); toast('Narxlar yangilandi'); });
  });
  $$('[data-delb]').forEach(btn => btn.onclick = () => {
    for (const p of db.projects) {
      const b = p.blocks.find(x => x.id === btn.dataset.delb); if (!b) continue;
      if (b.apartments.some(a => a.status === 'sold')) return toast('Sotilgan kvartirasi bor blokni oʻchirib boʻlmaydi');
      if (confirm(`Blok ${b.name} oʻchirilsinmi?`)) { p.blocks = p.blocks.filter(x => x !== b); save(); rerender(); }
    }
  });
}

/* ================= SHAXMATKA ================= */
const shx = { projectId: null, blockId: null, rooms: 'all', status: 'all', mode: 'grid', q: '' };
function renderShaxmatka(params) {
  if (params.get('block')) { const x = allApts().find(o => o.b.id === params.get('block')); if (x) { shx.projectId = x.p.id; shx.blockId = x.b.id; } }
  if (params.get('apt')) { const x = findApt(params.get('apt')); if (x) { shx.projectId = x.p.id; shx.blockId = x.b.id; } }
  let p = findProject(shx.projectId) || db.projects[0];
  if (!p) { VIEW.innerHTML = '<div class="card">Avval obyekt yarating. <a href="#/projects">Obyektlar →</a></div>'; return; }
  shx.projectId = p.id;
  let b = p.blocks.find(x => x.id === shx.blockId) || p.blocks[0];
  if (!b) { VIEW.innerHTML = '<div class="card">Bu obyektda blok yoʻq. <a href="#/projects">Blok qoʻshish →</a></div>'; return; }
  shx.blockId = b.id;
  const roomsSet = [...new Set(b.apartments.map(a => a.rooms))].sort();
  const match = a => (shx.rooms === 'all' || a.rooms == shx.rooms) && (shx.status === 'all' || a.status === shx.status) && (!shx.q || String(a.num) === shx.q || (a.client || '').toLowerCase().includes(shx.q.toLowerCase()));
  const c = { free: 0, booked: 0, sold: 0, blocked: 0 }; b.apartments.forEach(a => c[a.status]++);
  VIEW.innerHTML = `
  <div class="toolbar">
    <select id="sProj">${db.projects.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <div class="seg">${p.blocks.map(x => `<button data-blk="${x.id}" class="${x.id === b.id ? 'on' : ''}">Blok ${esc(x.name)}</button>`).join('')}</div>
    <div class="seg"><button data-rooms="all" class="${shx.rooms === 'all' ? 'on' : ''}">Hammasi</button>${roomsSet.map(r => `<button data-rooms="${r}" class="${shx.rooms == r ? 'on' : ''}">${r}-xona</button>`).join('')}</div>
    <select id="sStatus"><option value="all">Barcha statuslar</option>${Object.keys(STATUS).map(k => `<option value="${k}" ${shx.status === k ? 'selected' : ''}>${STATUS[k].t}</option>`).join('')}</select>
    <input id="sQ" placeholder="№ yoki mijoz" value="${esc(shx.q)}" style="width:140px">
    <span class="sp"></span>
    <div class="seg"><button data-mode="grid" class="${shx.mode === 'grid' ? 'on' : ''}">Shaxmatka</button><button data-mode="table" class="${shx.mode === 'table' ? 'on' : ''}">Jadval</button></div>
    <a class="btn" href="#/view3d?project=${p.id}">◈ 3D</a>
  </div>
  <div class="stat-chips">${Object.keys(STATUS).map(k => `<span class="chip"><span class="dot" style="background:var(--${k})"></span>${STATUS[k].t} <b>${c[k]}</b></span>`).join('')}
    <span class="chip">Boʻsh qiymati <b>${kmoney(b.apartments.filter(a => a.status === 'free').reduce((s, a) => s + a.price, 0))}</b></span></div>
  <div class="card" id="shxBody"></div>`;
  const body = $('#shxBody');
  if (shx.mode === 'grid') {
    let html = '<div class="chess-wrap"><div class="chess">';
    for (let f = b.floors; f >= 1; f--) {
      html += `<div class="floor-row"><div class="fl">${f}</div>`;
      for (const a of b.apartments.filter(x => x.floor === f).sort((x, y) => x.idx - y.idx))
        html += `<div class="cell s-${a.status} ${match(a) ? '' : 'dim'}" data-apt="${a.id}" title="${STATUS[a.status].t}${a.client ? ' · ' + esc(a.client) : ''}"><b>№${a.num}</b><span>${a.rooms}x · ${a.area} m²</span><small>${kmoney(a.price)}</small></div>`;
      html += '</div>';
    }
    body.innerHTML = html + '</div></div>';
  } else {
    const list = b.apartments.filter(match);
    body.innerHTML = `<table><tr><th>№</th><th>Qavat</th><th>Xona</th><th class="num">Maydon</th><th class="num">Narx</th><th class="num">1 m²</th><th>Status</th><th>Mijoz</th></tr>
    ${list.map(a => `<tr class="click" data-apt="${a.id}"><td><b>${a.num}</b></td><td>${a.floor}</td><td>${a.rooms}</td><td class="num">${a.area} m²</td><td class="num">${money(a.price)}</td><td class="num">${money(a.price / a.area)}</td><td>${badge(a.status)}</td><td>${esc(a.client || '')}</td></tr>`).join('')}</table>`;
  }
  $('#sProj').onchange = e => { shx.projectId = e.target.value; shx.blockId = null; rerender(); };
  $$('[data-blk]').forEach(x => x.onclick = () => { shx.blockId = x.dataset.blk; rerender(); });
  $$('[data-rooms]').forEach(x => x.onclick = () => { shx.rooms = x.dataset.rooms; rerender(); });
  $$('[data-mode]').forEach(x => x.onclick = () => { shx.mode = x.dataset.mode; rerender(); });
  $('#sStatus').onchange = e => { shx.status = e.target.value; rerender(); };
  $('#sQ').onchange = e => { shx.q = e.target.value.trim(); rerender(); };
  $$('[data-apt]', body).forEach(x => x.onclick = () => openApt(x.dataset.apt));
  if (params.get('apt')) openApt(params.get('apt'));
}

function openApt(id, onChange) {
  const found = findApt(id); if (!found) return;
  const { p, b, a } = found;
  const after = () => { save(); if (onChange) onChange(); else rerender(); };
  $$('.cell.sel').forEach(c => c.classList.remove('sel')); $(`.cell[data-apt="${id}"]`)?.classList.add('sel');
  const deal = a.dealId && findDeal(a.dealId);
  const d = openDrawer(`
    <div class="muted">${esc(p.name)} · Blok ${esc(b.name)}</div>
    <h2>Kvartira №${a.num}</h2>${badge(a.status)} ${a.note ? `<span class="badge b-gray">${esc(a.note)}</span>` : ''}
    <div class="kv">
      <div><small>Xonalar</small><b>${a.rooms}</b></div><div><small>Maydon</small><b>${a.area} m²</b></div>
      <div><small>Qavat</small><b>${a.floor} / ${b.floors}</b></div><div><small>1 m² narxi</small><b>${money(a.price / a.area)}</b></div>
      <div style="grid-column:1/-1"><small>Narx</small><b style="font-size:20px">${money(a.price)}</b></div>
      ${a.client ? `<div style="grid-column:1/-1"><small>Mijoz</small><b>${esc(a.client)}</b> <span class="muted">${esc(a.phone || '')}</span></div>` : ''}
      ${a.status === 'booked' ? `<div style="grid-column:1/-1"><small>Bron muddati</small><b>${fmtD(a.bookedUntil)}</b> <span class="muted">(${a.manager || ''})</span></div>` : ''}
      ${deal ? `<div style="grid-column:1/-1"><small>Shartnoma</small><b>${deal.no}</b> · toʻlangan ${money(dealStats(deal).paid)} / ${money(deal.total)}</div>` : ''}
    </div>
    <div class="actions">
      ${a.status === 'free' && can('sell') ? `<button class="btn primary" data-a="sell">Sotish (shartnoma)</button><button class="btn" data-a="book">Bron qilish</button>` : ''}
      ${a.status === 'booked' && can('sell') ? `<button class="btn primary" data-a="sell">Shartnoma tuzish</button><button class="btn" data-a="extend">Bronni uzaytirish</button><button class="btn danger" data-a="unbook">Bronni bekor qilish</button>` : ''}
      ${a.status === 'sold' && deal && perms.read.includes('deals') ? `<button class="btn primary" data-a="deal">Shartnomani ochish</button>` : ''}
      ${a.status === 'free' && isAdmin() ? `<button class="btn" data-a="block">Sotuvdan olish</button><button class="btn" data-a="price">Narxni oʻzgartirish</button>` : ''}
      ${a.status === 'blocked' && isAdmin() ? `<button class="btn" data-a="unblock">Sotuvga qaytarish</button>` : ''}
      ${!can('sell') && !isAdmin() ? '<span class="muted">Sizning rolingizda faqat koʻrish mumkin</span>' : ''}
    </div>
    <div class="actions">
      <button class="btn" data-a="offer">🖨 Tijoriy taklif</button>
      <a class="btn" href="#/view3d?project=${p.id}&apt=${a.id}">◈ 3D binoda</a>
    </div>
    <p class="hint">Bir kvartirani ikki marta sotib boʻlmaydi: bron yoki shartnoma boʻlgan kvartira uchun “Sotish” tugmasi chiqmaydi. Bron muddati oʻtsa — avtomatik boʻshaydi.</p>`);
  const act = $$('[data-a]', d);
  act.forEach(btn => btn.onclick = () => {
    const k = btn.dataset.a;
    if (k === 'book') formModal(`№${a.num} — bron`, [
      { name: 'client', label: 'Mijoz F.I.Sh.', required: true }, { name: 'phone', label: 'Telefon', value: '+998 ' },
      { name: 'days', label: 'Bron muddati (kun)', type: 'number', value: 3, min: 1, max: 30 }, { name: 'manager', label: 'Menejer', type: 'select', options: db.managers },
    ], v => { Object.assign(a, { status: 'booked', client: v.client, phone: v.phone, manager: v.manager, bookedUntil: addDays(today(), v.days) }); after(); toast('Bron qilindi'); openApt(id, onChange); });
    if (k === 'extend') formModal('Bronni uzaytirish', [{ name: 'days', label: 'Qoʻshimcha kun', type: 'number', value: 2, min: 1 }], v => { a.bookedUntil = addDays(a.bookedUntil || today(), v.days); after(); openApt(id, onChange); });
    if (k === 'unbook' && confirm('Bron bekor qilinsinmi?')) { Object.assign(a, { status: 'free', client: null, phone: null, bookedUntil: null }); after(); openApt(id, onChange); }
    if (k === 'block') { a.status = 'blocked'; after(); openApt(id, onChange); }
    if (k === 'unblock') { a.status = 'free'; a.note = ''; after(); openApt(id, onChange); }
    if (k === 'price') formModal('Narxni oʻzgartirish', [{ name: 'price', label: 'Yangi narx ($)', type: 'number', value: a.price }], v => { a.price = v.price; after(); openApt(id, onChange); });
    if (k === 'deal') openDeal(a.dealId);
    if (k === 'offer') printOffer(p, b, a);
    if (k === 'sell') sellModal(p, b, a, () => { after(); openApt(id, onChange); });
  });
}

function sellModal(p, b, a, done) {
  formModal(`№${a.num} — shartnoma tuzish`, [
    { name: 'client', label: 'Mijoz F.I.Sh.', value: a.client || '', required: true }, { name: 'phone', label: 'Telefon', value: a.phone || '+998 ' },
    { name: 'price', label: 'Kvartira narxi ($)', type: 'number', value: a.price }, { name: 'discount', label: 'Chegirma %', type: 'number', value: 0, step: 0.5, min: 0, max: 50 },
    { name: 'downPct', label: 'Boshlangʻich toʻlov %', type: 'number', value: 30, min: 0, max: 100 },
    { name: 'months', label: 'Boʻlib toʻlash (oy)', type: 'select', value: 24, options: [[0, 'Toʻliq (100%)'], 6, 12, 18, 24, 36, 48, 60] },
    { name: 'start', label: 'Shartnoma sanasi', type: 'date', value: today() }, { name: 'manager', label: 'Menejer', type: 'select', options: db.managers, value: a.manager },
    { name: 'payNow', label: 'Boshlangʻich toʻlovni hozir qabul qilish', type: 'checkbox', value: true }, { name: 'method', label: 'Toʻlov usuli', type: 'select', options: METHODS },
  ], v => {
    if (a.status === 'sold') { toast('Bu kvartira allaqachon sotilgan!'); return; }
    const total = r2(v.price * (1 - v.discount / 100)); const months = +v.months;
    const deal = createDeal({ apt: a, proj: p, block: b, client: v.client, phone: v.phone, total, downPct: months ? v.downPct : 100, months, start: v.start, manager: v.manager });
    if (v.payNow) applyPayment(deal, deal.schedule[0].amount, v.method, today());
    db.leads.filter(l => l.phone && l.phone === v.phone).forEach(l => {
      if (l.stage !== 'contract') { addEvent(l, 'stage', `${STAGE_NAME[l.stage]} → ${STAGE_NAME.contract}`); l.stage = 'contract'; }
      addEvent(l, 'sys', `Shartnoma ${deal.no} tuzildi · ${p.name}, ${b.name}, №${a.num}`);
    });
    done(); toast(`Shartnoma ${deal.no} tuzildi`);
  }, {
    submit: 'Shartnomani tuzish',
    preview: v => {
      const total = v.price * (1 - v.discount / 100); const months = +v.months;
      if (!months) return `Jami: <b>${money(total)}</b> — bir martada toʻliq toʻlov.`;
      const down = total * v.downPct / 100;
      return `Jami: <b>${money(total)}</b> · Boshlangʻich: <b>${money(down)}</b> · Oylik: <b>${money((total - down) / months)}</b> × ${months} oy · Oxirgi toʻlov: ${fmtD(addMonths(v.start || today(), months))}`;
    },
  });
}

function printOffer(p, b, a) {
  const down = a.price * 0.3, m = (a.price - down) / 24;
  const w = window.open('', '_blank');
  if (!w) return toast('Brauzer yangi oynani blokladi');
  w.document.write(`<!doctype html><meta charset="utf-8"><title>Tijoriy taklif №${a.num}</title>
  <style>body{font-family:Inter,Arial,sans-serif;max-width:720px;margin:40px auto;color:#0f172a}h1{margin:0}.b{color:#f97316}table{width:100%;border-collapse:collapse;margin:20px 0}td{padding:10px;border-bottom:1px solid #e2e8f0}.big{font-size:28px;font-weight:700}</style>
  <div style="display:flex;justify-content:space-between"><h1><span class="b">■</span> ${esc(db.company.name)}</h1><div>${fmtD(today())}</div></div>
  <h2>Tijoriy taklif — ${esc(p.name)}</h2><p>${esc(p.address)} · Topshirish: ${esc(p.deadline || '')}</p>
  <table><tr><td>Blok / Kvartira</td><td><b>${esc(b.name)} / №${a.num}</b></td></tr><tr><td>Qavat</td><td>${a.floor} / ${b.floors}</td></tr>
  <tr><td>Xonalar</td><td>${a.rooms}</td></tr><tr><td>Maydon</td><td>${a.area} m²</td></tr><tr><td>1 m² narxi</td><td>${money(a.price / a.area)}</td></tr></table>
  <div class="big">${money(a.price)}</div>
  <p>Boʻlib toʻlash namunasi: boshlangʻich 30% — <b>${money(down)}</b>, soʻng 24 oy davomida oyiga <b>${money(m)}</b>.</p>
  <p style="color:#64748b;font-size:12px">Taklif 3 kun amal qiladi. Narxlar oʻzgarishi mumkin.</p><script>setTimeout(()=>print(),300)<\/script>`);
  w.document.close();
}

/* ================= DEALS / PAYMENTS ================= */
const dl = { tab: 'deals', q: '', debtOnly: false, project: 'all' };
function renderDeals() {
  const t = today();
  const list = db.deals.map(d => ({ d, st: dealStats(d), x: findApt(d.aptId) }))
    .filter(o => (dl.project === 'all' || o.d.projectId === dl.project) && (!dl.debtOnly || o.st.overdue > 0) && (!dl.q || (o.d.client + o.d.no + o.d.phone).toLowerCase().includes(dl.q.toLowerCase())))
    .sort((a, b) => b.d.createdAt.localeCompare(a.d.createdAt));
  const totals = list.reduce((s, o) => ({ total: s.total + o.d.total, paid: s.paid + o.st.paid, over: s.over + o.st.overdue }), { total: 0, paid: 0, over: 0 });
  VIEW.innerHTML = `
  <div class="tabs"><button data-tab="deals" class="${dl.tab === 'deals' ? 'on' : ''}">Shartnomalar</button><button data-tab="pays" class="${dl.tab === 'pays' ? 'on' : ''}">Toʻlovlar tarixi</button><button data-tab="cal" class="${dl.tab === 'cal' ? 'on' : ''}">Kutilayotgan toʻlovlar</button></div>
  <div id="dBody"></div>`;
  const body = $('#dBody');
  if (dl.tab === 'deals') {
    body.innerHTML = `
    <div class="kpis"><div class="kpi"><div class="l">Shartnomalar</div><div class="v">${list.length}</div></div>
      <div class="kpi"><div class="l">Shartnomalar summasi</div><div class="v">${kmoney(totals.total)}</div></div>
      <div class="kpi"><div class="l">Toʻlangan</div><div class="v">${kmoney(totals.paid)}</div><div class="s">${Math.round(totals.paid / (totals.total || 1) * 100)}%</div></div>
      <div class="kpi warn"><div class="l">Muddati oʻtgan</div><div class="v">${kmoney(totals.over)}</div></div></div>
    <div class="toolbar"><input id="dq" placeholder="Qidirish: mijoz, №, telefon" value="${esc(dl.q)}" style="width:260px">
      <select id="dp"><option value="all">Barcha obyektlar</option>${db.projects.map(p => `<option value="${p.id}" ${dl.project === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <label class="chip"><input type="checkbox" id="dd" ${dl.debtOnly ? 'checked' : ''}> Faqat qarzdorlar</label><span class="sp"></span>
      <button class="btn" id="smsAll">✉ Qarzdorlarga SMS (demo)</button></div>
    <div class="card" style="padding:0;overflow:auto"><table><tr><th>№</th><th>Sana</th><th>Mijoz</th><th>Obyekt</th><th class="num">Summa</th><th>Toʻlangan</th><th class="num">Qoldiq</th><th class="num">Muddati oʻtgan</th><th>Keyingi toʻlov</th><th>Menejer</th></tr>
    ${list.map(({ d, st, x }) => `<tr class="click" data-deal="${d.id}"><td><b>${d.no}</b></td><td>${fmtD(d.createdAt)}</td><td>${esc(d.client)}<br><small class="muted">${esc(d.phone)}</small></td>
      <td>${x ? `${esc(x.p.name)} · ${esc(x.b.name)}-№${x.a.num}` : '—'}</td><td class="num">${money(d.total)}</td>
      <td><div class="progress"><div style="width:${st.paid / d.total * 100}%"></div></div><small class="muted">${money(st.paid)}</small></td>
      <td class="num">${money(st.remaining)}</td><td class="num">${st.overdue ? `<span class="badge b-sold">${money(st.overdue)} · ${st.days} kun</span>` : '—'}</td>
      <td>${st.next ? `${fmtD(st.next.date)} · ${money(st.next.amount - st.next.paid)}` : (st.remaining <= 0.5 ? '<span class="badge b-free">Yopilgan</span>' : '—')}</td><td>${esc(d.manager || '')}</td></tr>`).join('')}</table></div>`;
    $('#dq').onchange = e => { dl.q = e.target.value; rerender(); };
    $('#dp').onchange = e => { dl.project = e.target.value; rerender(); };
    $('#dd').onchange = e => { dl.debtOnly = e.target.checked; rerender(); };
    $('#smsAll').onclick = () => { const n = db.deals.filter(d => dealStats(d).overdue > 0).length; toast(`${n} ta qarzdorga eslatma navbatga qoʻyildi (demo — SMS shlyuz ulanmagan)`); };
  } else if (dl.tab === 'pays') {
    const pays = [...db.payments].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 300);
    body.innerHTML = `<div class="card" style="padding:0;overflow:auto"><table><tr><th>Sana</th><th>Shartnoma</th><th>Mijoz</th><th>Usul</th><th>Qabul qilgan</th><th class="num">Summa</th></tr>
    ${pays.map(p => { const d = findDeal(p.dealId); return `<tr class="click" data-deal="${p.dealId}"><td>${fmtD(p.date)}</td><td>${d?.no || '—'}</td><td>${esc(d?.client || '')}</td><td><span class="badge b-gray">${p.method}</span></td><td>${esc(p.by || '—')}</td><td class="num"><b>${money(p.amount)}</b></td></tr>`; }).join('')}</table></div>
    <p class="muted">Oxirgi 300 ta toʻlov koʻrsatilgan.</p>`;
  } else {
    const rows = [];
    for (const d of db.deals) for (const s of d.schedule) if (s.amount - s.paid > 0.5 && s.date >= t && s.date <= addDays(t, 30)) rows.push({ d, s });
    rows.sort((a, b) => a.s.date.localeCompare(b.s.date));
    body.innerHTML = `<div class="card"><h3>Keyingi 30 kunda kutilayotgan toʻlovlar — ${money(rows.reduce((s, r) => s + r.s.amount - r.s.paid, 0))}</h3>
    <table><tr><th>Sana</th><th>Shartnoma</th><th>Mijoz</th><th>Telefon</th><th class="num">Summa</th></tr>
    ${rows.map(({ d, s }) => `<tr class="click" data-deal="${d.id}"><td>${fmtD(s.date)}</td><td>${d.no}</td><td>${esc(d.client)}</td><td>${esc(d.phone)}</td><td class="num">${money(s.amount - s.paid)}</td></tr>`).join('')}</table></div>`;
  }
  $$('[data-tab]').forEach(b => b.onclick = () => { dl.tab = b.dataset.tab; rerender(); });
  $$('[data-deal]', body).forEach(r => r.onclick = () => openDeal(r.dataset.deal));
}

function openDeal(id) {
  const d = findDeal(id); if (!d) return;
  const st = dealStats(d); const x = findApt(d.aptId); const t = today();
  const m = openModal(`
    <h3>Shartnoma ${d.no} — ${esc(d.client)}</h3>
    <div class="muted">${x ? `${esc(x.p.name)} · Blok ${esc(x.b.name)} · №${x.a.num} · ${x.a.rooms} xona · ${x.a.area} m²` : ''} · ${esc(d.phone)} · Menejer: ${esc(d.manager || '')}</div>
    <div class="kpis" style="margin-top:14px">
      <div class="kpi"><div class="l">Summa</div><div class="v">${money(d.total)}</div></div><div class="kpi"><div class="l">Toʻlangan</div><div class="v">${money(st.paid)}</div></div>
      <div class="kpi"><div class="l">Qoldiq</div><div class="v">${money(st.remaining)}</div></div><div class="kpi ${st.overdue ? 'warn' : ''}"><div class="l">Muddati oʻtgan</div><div class="v">${money(st.overdue)}</div></div>
    </div>
    <div class="row">
      <div class="grow" style="max-height:340px;overflow:auto;flex:2"><table><tr><th>#</th><th>Sana</th><th class="num">Summa</th><th class="num">Toʻlangan</th><th>Holat</th></tr>
      ${d.schedule.map(s => { const left = s.amount - s.paid; const stt = left <= 0.5 ? '<span class="badge b-free">Toʻlangan</span>' : s.date < t ? `<span class="badge b-sold">Kechikkan ${daysBetween(s.date, t)} kun</span>` : s.paid > 0 ? '<span class="badge b-booked">Qisman</span>' : '<span class="badge b-gray">Kutilmoqda</span>';
        return `<tr><td>${s.n === 0 ? 'Boshl.' : s.n}</td><td>${fmtD(s.date)}</td><td class="num">${money(s.amount)}</td><td class="num">${money(s.paid)}</td><td>${stt}</td></tr>`; }).join('')}</table></div>
      <div class="grow card" style="flex:1;align-self:flex-start">
        <h3>Toʻlov qabul qilish</h3>
        ${can('pay') ? '' : '<div class="readonly-note">Toʻlov qabul qilish ruxsati yoʻq</div>'}
        <form class="form" id="payF" style="grid-template-columns:1fr;${can('pay') ? '' : 'display:none'}">
          <label>Summa ($)<input name="amount" type="number" step="0.01" value="${(st.overdue || (st.next ? st.next.amount - st.next.paid : 0)).toFixed(2)}"></label>
          <label>Usul<select name="method">${METHODS.map(x => `<option>${x}</option>`).join('')}</select></label>
          <label>Sana<input name="date" type="date" value="${t}"></label>
          <button class="btn primary" ${st.remaining <= 0.5 ? 'disabled' : ''}>Qabul qilish</button>
        </form>
      </div>
    </div>
    <div class="muted" style="font-size:12px;margin-top:8px">Shartnomani tuzgan: ${esc(d.by || d.manager || '—')}</div>
    <div class="actions"><button class="btn danger" id="cancelDeal" ${isAdmin() ? '' : 'style="display:none"'}>Shartnomani bekor qilish</button><button class="btn" id="smsOne">✉ SMS eslatma (demo)</button><button class="btn" id="printDeal">🖨 Toʻlov jadvali</button><span style="flex:1"></span><button class="btn" data-close>Yopish</button></div>`, true);
  $('#payF', m).onsubmit = e => {
    e.preventDefault(); const f = e.target; const amount = parseFloat(f.amount.value);
    if (!(amount > 0)) return toast('Summani kiriting');
    const extra = applyPayment(d, Math.min(amount, st.remaining), f.method.value, f.date.value || t);
    save(); toast(`${money(amount)} qabul qilindi${extra > 0 ? ' (ortiqcha summa hisobga olinmadi)' : ''}`); openDeal(id); if (location.hash.match(/deals|dashboard/)) rerenderKeepModal(id);
  };
  $('#cancelDeal', m).onclick = () => {
    if (!confirm(`${d.no} bekor qilinsinmi? Kvartira boʻshatiladi, toʻlovlar tarixi oʻchiriladi.`)) return;
    db.deals = db.deals.filter(z => z !== d); db.payments = db.payments.filter(p => p.dealId !== d.id);
    if (x) Object.assign(x.a, { status: 'free', client: null, phone: null, dealId: null });
    save(); closeModal(); rerender(); toast('Shartnoma bekor qilindi');
  };
  $('#smsOne', m).onclick = () => toast(`${d.phone} raqamiga eslatma navbatga qoʻyildi (demo)`);
  $('#printDeal', m).onclick = () => {
    const w = window.open('', '_blank'); if (!w) return;
    w.document.write(`<!doctype html><meta charset="utf-8"><title>${d.no}</title><style>body{font-family:Arial;max-width:720px;margin:30px auto}td,th{border:1px solid #ccc;padding:6px}table{border-collapse:collapse;width:100%}</style>
    <h2>${esc(db.company.name)} — Toʻlov jadvali</h2><p>Shartnoma <b>${d.no}</b> · ${fmtD(d.start)} · ${esc(d.client)} · ${esc(d.phone)}<br>${x ? `${esc(x.p.name)}, Blok ${esc(x.b.name)}, kv. №${x.a.num}, ${x.a.area} m²` : ''}</p>
    <p>Summa: <b>${money(d.total)}</b> · Boshlangʻich: ${money(d.down)} · Muddat: ${d.months} oy</p>
    <table><tr><th>#</th><th>Sana</th><th>Summa</th><th>Toʻlangan</th></tr>${d.schedule.map(s => `<tr><td>${s.n || 'Boshl.'}</td><td>${fmtD(s.date)}</td><td>${money(s.amount)}</td><td>${money(s.paid)}</td></tr>`).join('')}</table><script>setTimeout(()=>print(),300)<\/script>`);
    w.document.close();
  };
}
function rerenderKeepModal(id) { const h = $('#modal').innerHTML; const open = $('#modal').classList.contains('open'); if (cleanup) return; VIEW.innerHTML = ''; const [path] = location.hash.replace(/^#\/?/, '').split('?'); (ROUTES[path] || ROUTES.dashboard)[1](new URLSearchParams()); if (open) openDeal(id); }

/* ================= CRM ================= */
// Ilm Town CRM uslubida: shishasimon ustunlar, ixcham 2 qatorli kartalar, vazifa belgilari, alohida lid sahifasi
const crm = { q: '', source: 'all', manager: 'all', only: 'all' };
const crmScroll = { x: 0, cols: {} };
const STAGE_COLOR = { new: '#3b82f6', contacted: '#8b5cf6', meeting: '#f59e0b', booking: '#f97316', contract: '#22c55e', lost: '#ef4444' };
const STAGE_NAME = Object.fromEntries(STAGES);
const SVG = (d, s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICO = {
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  send: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M14 9l2 2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
};
const SRC_ICON = {
  Instagram: ['#e1306c', '<rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>'],
  Telegram: ['#229ed9', '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>'],
  Facebook: ['#1877f2', '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>'],
  Sayt: ['#0ea5e9', '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>'],
  Marketpleys: ['#7c3aed', '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>'],
  'Qoʻngʻiroq': ['#16a34a', ICO.phone],
  Tavsiya: ['#d97706', '<path d="M12 2 15 8.5l7 1-5 5 1.2 7L12 18l-6.2 3.5L7 14.5l-5-5 7-1z"/>'],
};
const AV_COLORS = ['#f97316', '#3b82f6', '#8b5cf6', '#16a34a', '#e11d48', '#0891b2', '#ca8a04'];
const avColor = name => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return AV_COLORS[h % AV_COLORS.length]; };
function avatar(name, size = 20) {
  if (!name) return `<span class="lav empty" style="width:${size}px;height:${size}px;flex-basis:${size}px" title="Masʼul tanlanmagan"></span>`;
  const ini = name.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return `<span class="lav" style="background:${avColor(name)};width:${size}px;height:${size}px;flex-basis:${size}px;font-size:${Math.round(size * .42)}px" title="${esc(name)}">${esc(ini)}</span>`;
}
const MON_LOW = ['yan', 'fev', 'mar', 'apr', 'may', 'iyun', 'iyul', 'avg', 'sen', 'okt', 'noy', 'dek'];
const pad2 = n => String(n).padStart(2, '0');
const nowLocal = () => { const d = new Date(); return `${ymd(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const fmtShort = s => { if (!s) return '—'; const [y, m, d] = s.slice(0, 10).split('-'); return `${+d} ${MON_LOW[+m - 1]}`; };
const fmtDT = s => { if (!s) return '—'; const [y, m, d] = s.slice(0, 10).split('-'); return `${+d} ${MON_LOW[+m - 1]} ${y}${s.length > 10 ? ' ' + s.slice(11, 16) : ''}`; };
const working = k => !['contract', 'lost'].includes(k);
const openTasks = l => (l.tasks || []).filter(t => !t.done);
// Ilm Town kabi: ishlayotgan bosqichda rejalashtirilgan vazifa yoʻq — "bare", vazifa muddati oʻtgan — "late"
function leadFlag(l) {
  if (!working(l.stage)) return '';
  const ot = openTasks(l); if (!ot.length) return 'bare';
  const n = nowLocal(); return ot.some(t => t.due && t.due < n) ? 'late' : '';
}
const lastNote = l => { const n = (l.events || []).filter(e => e.t === 'note').at(-1); return n ? n.text : (l.note || ''); };
const noteCount = l => (l.events || []).filter(e => e.t === 'note').length + (l.note && !(l.events || []).some(e => e.t === 'note' && e.legacy) ? 1 : 0);
const normPhone = p => String(p || '').replace(/\D/g, '').slice(-9);
const meName = () => me?.name || me?.login || '';
function addEvent(l, t, text, extra = {}) { (l.events ||= []).push({ id: uid(), t, text, at: nowLocal(), by: meName(), ...extra }); l.updatedAt = today(); }
const FIELD_LABEL = { name: 'Ism', manager: 'Masʼul', source: 'Manba', interest: 'Qiziqish', budget: 'Byudjet', phone: 'Telefon' };
const fieldVal = (f, v) => v === '' || v == null || (f === 'budget' && !+v) || (f === 'phone' && normPhone(v).length < 3) ? '—' : f === 'budget' ? money(+v) : String(v);
// lid kartasidagi har bir maydon oʻzgarishi tarixga yoziladi (masʼul — alohida "owner" qatori)
function logField(l, f, from, to) {
  if (fieldVal(f, from) === fieldVal(f, to)) return;
  addEvent(l, f === 'manager' ? 'owner' : 'field', '', { f, from: from ?? '', to: to ?? '' });
}
function setStage(l, stage) {
  if (l.stage === stage) return;
  addEvent(l, 'stage', `${STAGE_NAME[l.stage]} → ${STAGE_NAME[stage]}`);
  l.stage = stage; save();
  if (stage === 'booking' || stage === 'contract') toast('Endi shaxmatkadan kvartira tanlang');
}
function newLead() {
  const l = { id: uid(), name: '', phone: '+998 ', source: SOURCES[0], interest: '', budget: 0, manager: db.managers.includes(meName()) ? meName() : '', stage: 'new', note: '',
    createdAt: today(), updatedAt: today(), by: meName(), events: [], tasks: [] };
  addEvent(l, 'create', '');
  db.leads.unshift(l); save();
  location.hash = '#/lead?id=' + l.id;
}

function renderCRM() {
  const list = db.leads.filter(l => (crm.source === 'all' || l.source === crm.source) && (crm.manager === 'all' || l.manager === crm.manager)
    && (!crm.q || (l.name + ' ' + l.phone).toLowerCase().includes(crm.q.toLowerCase())) && (crm.only === 'all' || leadFlag(l) === crm.only));
  const bySource = SOURCES.map(s => { const ls = db.leads.filter(l => l.source === s); return [s, ls.length, ls.filter(l => l.stage === 'contract').length]; }).filter(x => x[1]);
  const nf = (crm.source !== 'all') + (crm.manager !== 'all') + (crm.only !== 'all');
  VIEW.innerHTML = `
  <div class="crm-top">
    <div class="crm-searchbar">${SVG(ICO.search, 17)}<input id="lq" placeholder="Lid ismi yoki telefon raqami…" value="${esc(crm.q)}" autocomplete="off">
      <button class="fbtn ${nf ? 'on' : ''}" id="fBtn" type="button">${SVG(ICO.filter, 15)} Filtr${nf ? `<b>${nf}</b>` : ''}</button>
      <div class="fpop" id="fPop">
        <label>Manba<select id="ls"><option value="all">Barcha manbalar</option>${SOURCES.map(s => `<option value="${esc(s)}" ${crm.source === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label>Menejer<select id="lm"><option value="all">Barcha menejerlar</option>${db.managers.map(s => `<option value="${esc(s)}" ${crm.manager === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
        <label>Vazifa<select id="lo"><option value="all">Hammasi</option><option value="bare" ${crm.only === 'bare' ? 'selected' : ''}>Vazifa yoʻq</option><option value="late" ${crm.only === 'late' ? 'selected' : ''}>Muddati oʻtdi</option></select></label>
        <div class="fstat"><div class="fstat-h">Manbalar</div>${bySource.map(([s, n, c]) => { const [col, d] = SRC_ICON[s] || ['#64748b', '']; return `<div class="fsrow"><span style="color:${col}">${SVG(d, 13)}</span><span>${s}</span><b>${n}</b><span class="muted">→ ${c} shartnoma</span></div>`; }).join('')}</div>
        ${nf ? '<button class="btn sm ghost" id="fReset" type="button">Filtrni tozalash</button>' : ''}
      </div>
    </div>
    <span class="sp"></span>
    ${perms.write.includes('leads') ? `<button class="btn primary pill" id="addLead">${SVG(ICO.plus, 16)} Yangi lid</button>` : ''}
  </div>
  <div class="crm-board" id="crmBoard">${STAGES.map(([k, lbl]) => {
    const ls = list.filter(x => x.stage === k).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const bare = ls.filter(x => leadFlag(x)).length;
    return `<div class="kcol" data-stage="${k}" style="--st:${STAGE_COLOR[k]}">
      <div class="kcol-h"><span class="kcol-t"><span class="stdot"></span>${lbl}</span>
        <span class="kcol-n">${bare ? `<span class="ichip warn" title="Vazifasiz yoki muddati oʻtgan lidlar">${SVG(ICO.clock, 12)} ${bare}</span>` : ''}<span class="ichip">${ls.length}</span></span></div>
      <div class="kcol-list" data-col="${k}">
      ${ls.map((x, i) => { const f = leadFlag(x); const [scol, sd] = SRC_ICON[x.source] || ['#64748b', ''];
        const note = lastNote(x), nc = noteCount(x);
        return `<div class="lead ${f}" draggable="true" data-lead="${x.id}" title="${esc(x.phone)}">
          <div class="lr1"><span class="ln"><span class="li">${i + 1}.</span>${esc(x.name) || 'Nomsiz lid'}</span>
            ${f === 'bare' ? `<span class="lbadge bare">${SVG(ICO.clock, 10)} Vazifa yoʻq</span>` : f === 'late' ? `<span class="lbadge late">${SVG(ICO.clock, 10)} Muddati oʻtdi</span>` : ''}${avatar(x.manager)}</div>
          <div class="lr2"><span class="lint">${note ? `<span class="lnote">${SVG(ICO.msg, 11)} Izoh:</span> ${esc(note)}` : esc(x.interest || '—')}</span>
            ${sd ? `<span style="color:${scol}" title="${esc(x.source)}">${SVG(sd, 12)}</span>` : ''}
            <span class="ld">${SVG(ICO.cal, 11)} ${fmtShort(x.createdAt)}</span>${nc ? `<span class="ld">${SVG(ICO.msg, 11)} ${nc}</span>` : ''}</div>
        </div>`; }).join('') || '<div class="kempty">Boʻsh</div>'}
      </div></div>`; }).join('')}</div>`;

  // qidiruv: yozish davomida (fokus va kursor saqlanadi)
  let qt; $('#lq').oninput = e => { clearTimeout(qt); const v = e.target.value, pos = e.target.selectionStart;
    qt = setTimeout(() => { crm.q = v; rerender(); const i = $('#lq'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 250); };
  const pop = $('#fPop');
  $('#fBtn').onclick = e => { e.stopPropagation(); pop.classList.toggle('open'); };
  pop.onclick = e => e.stopPropagation();
  const closePop = () => pop.classList.remove('open'); document.addEventListener('click', closePop);
  cleanup = () => document.removeEventListener('click', closePop);
  const reopen = () => { rerender(); $('#fPop')?.classList.add('open'); };
  $('#ls').onchange = e => { crm.source = e.target.value; reopen(); };
  $('#lm').onchange = e => { crm.manager = e.target.value; reopen(); };
  $('#lo').onchange = e => { crm.only = e.target.value; reopen(); };
  if ($('#fReset')) $('#fReset').onclick = () => { Object.assign(crm, { source: 'all', manager: 'all', only: 'all' }); rerender(); };
  if ($('#addLead')) $('#addLead').onclick = newLead;
  // qaytib kelganda doska oʻsha joyda qolsin
  const board = $('#crmBoard'); board.scrollLeft = crmScroll.x; board.onscroll = () => crmScroll.x = board.scrollLeft;
  $$('.kcol-list').forEach(el => { el.scrollTop = crmScroll.cols[el.dataset.col] || 0; el.onscroll = () => crmScroll.cols[el.dataset.col] = el.scrollTop; });
  // kartani chetga olib borganda doska oʻzi suriladi
  board.ondragover = e => { const r = board.getBoundingClientRect(), z = 140, L = e.clientX - r.left, R = r.right - e.clientX;
    if (R < z) board.scrollLeft += Math.ceil((z - Math.max(R, 0)) / z * 28); else if (L < z) board.scrollLeft -= Math.ceil((z - Math.max(L, 0)) / z * 28); };
  $$('[data-lead]').forEach(el => {
    el.onclick = () => { location.hash = '#/lead?id=' + el.dataset.lead; };
    el.ondragstart = e => { e.dataTransfer.setData('text/plain', el.dataset.lead); el.classList.add('dragging'); };
    el.ondragend = () => el.classList.remove('dragging');
  });
  $$('.kcol').forEach(col => {
    col.ondragover = e => { e.preventDefault(); col.classList.add('over'); };
    col.ondragleave = e => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); };
    col.ondrop = e => {
      e.preventDefault(); col.classList.remove('over'); const l = db.leads.find(x => x.id === e.dataTransfer.getData('text/plain'));
      if (l && l.stage !== col.dataset.stage) { setStage(l, col.dataset.stage); rerender(); }
    };
  });
}

/* ---------- Lid sahifasi (Ilm Town lid kartasi uslubida) ---------- */
const NOTE_CHIPS = ['Koʻtarmadi', 'Qayta qoʻngʻiroq qilinadi', 'Maʼlumot berildi'];
const TASK_CHIPS = ['Qoʻngʻiroq qilish', 'Uchrashuv', 'Obyektni koʻrsatish', 'Shartnoma tayyorlash'];
const lp = { tab: 'main', comp: 'note' };
// SMS shablonlari: {ism}, {menejer}, {kompaniya} lid maʼlumotidan toʻldiriladi
const SMS_TPL = [
  ['Salomlashish', 'Assalomu alaykum, {ism}! {kompaniya}dan {menejer} bezovta qilmoqda. Sizga qulay vaqtda qoʻngʻiroq qilsak boʻladimi?'],
  ['Qoʻngʻiroq qilolmadik', 'Assalomu alaykum, {ism}! Sizga qoʻngʻiroq qildik, lekin bogʻlana olmadik. Qulay vaqtda qayta qoʻngʻiroq qiling.'],
  ['Uchrashuv', 'Hurmatli {ism}, uchrashuvga kutib qolamiz. Savollar boʻlsa — {menejer}.'],
];
const fillSms = (t, l) => t.replace(/\{ism\}/g, (l.name || '').split(' ')[0] || 'mijoz').replace(/\{menejer\}/g, l.manager || meName() || 'menejer').replace(/\{kompaniya\}/g, me?.tenant?.name || 'kompaniyamiz');
function renderLead(params) {
  const l = db.leads.find(x => x.id === params.get('id'));
  if (!l) { location.hash = '#/crm'; return; }
  l.events ||= []; l.tasks ||= [];
  if (l.note && !l.events.some(e => e.legacy)) l.events.unshift({ id: uid(), t: 'note', text: l.note, at: (l.createdAt || today()) + 'T09:00', by: l.by || '', legacy: true });
  const canEdit = perms.write.includes('leads');
  const dis = canEdit ? '' : 'disabled';
  const touch = () => { l.updatedAt = today(); save(); };
  // nomi ham, telefoni ham kiritilmagan, hech narsa yozilmagan lid sahifadan chiqqanda oʻchadi (Ilm Town kabi)
  cleanup = () => {
    if (!l.name.trim() && normPhone(l.phone).length < 3 && !l.events.some(e => e.t !== 'create') && !l.tasks.length) {
      db.leads = db.leads.filter(x => x !== l); save();
    }
  };
  const sIdx = STAGES.findIndex(s => s[0] === l.stage);
  VIEW.innerHTML = `<div class="lpage">
    <section class="lp-left lp-card">
      <div class="lp-head">
        <button class="ib" id="lBack" title="Orqaga">${SVG(ICO.back, 18)}</button>
        <input class="lp-name" id="lName" value="${esc(l.name)}" placeholder="Nomsiz lid" maxlength="60" ${dis}>
        <span class="lp-id">#${esc(l.id.slice(0, 6))}</span>
        ${canEdit ? `<button class="ib danger" id="lDel" title="Lidni oʻchirish">${SVG(ICO.trash, 17)}</button>` : ''}
      </div>
      <div class="lp-cap">CRM · Voronka</div>
      <label class="lp-stage" style="--st:${STAGE_COLOR[l.stage]}"><span class="stdot"></span>
        <select id="lStage" ${dis}>${STAGES.map(([k, n]) => `<option value="${k}" ${k === l.stage ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <div class="lp-prog ${l.stage === 'lost' ? 'lost' : ''}">${STAGES.map((s, i) => `<i class="${i <= sIdx ? 'on' : ''}" style="--st:${STAGE_COLOR[s[0]]}" title="${s[1]}"></i>`).join('')}</div>
      <div class="lp-tabs"><button data-lt="main">Asosiy</button><button data-lt="stat">Statistika</button></div>
      <div class="lp-scroll" id="lTab"></div>
    </section>
    <section class="lp-mid lp-card">
      <div class="lp-tl" id="lTl"></div>
      <div class="lp-taskbar" id="lTasks"></div>
      ${canEdit ? `<div class="lp-comp">
        <div class="lp-ctabs"><button data-ct="note">Zametka</button><button data-ct="task">Vazifa</button><button data-ct="chat">Chat</button><button data-ct="sms">SMS</button></div>
        <div id="lComp"></div>
      </div>` : ''}
    </section>
    <aside class="lp-right">
      <h3 class="lp-wt">Vidjetlar</h3>
      <div class="lp-card lp-w" id="lQuick"></div>
      <div class="lp-card lp-w" id="lFit"></div>
    </aside>
  </div>`;

  /* chap panel */
  const tabMain = () => {
    const dups = normPhone(l.phone).length >= 7 ? db.leads.filter(x => x !== l && normPhone(x.phone) === normPhone(l.phone)) : [];
    return `<div class="lp-contact">${avatar(l.name || '?', 40)}<div><b>${esc(l.name) || 'Nomsiz lid'}</b><small>Kontakt</small></div></div>
    <div class="lp-fields">
      <div class="lp-row"><span>Masʼul</span><label class="lp-sel">${avatar(l.manager, 22)}<select data-f="manager" ${dis}><option value="">Tanlanmagan</option>${db.managers.map(m => `<option value="${esc(m)}" ${m === l.manager ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label></div>
      <div class="lp-row"><span>Manba</span><label class="lp-sel">${(() => { const [c, d] = SRC_ICON[l.source] || ['#64748b', '']; return `<span class="lp-src" style="color:${c}">${SVG(d, 15)}</span>`; })()}<select data-f="source" ${dis}>${SOURCES.map(s => `<option value="${esc(s)}" ${s === l.source ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
      <div class="lp-row"><span>Qiziqish</span><input data-f="interest" value="${esc(l.interest || '')}" placeholder="masalan: 2 xonali" ${dis}></div>
      <div class="lp-row"><span>Byudjet ($)</span><input data-f="budget" type="number" min="0" step="1000" value="${l.budget || ''}" placeholder="—" ${dis}></div>
      <div class="lp-row"><span>Yaratilgan</span><b class="lp-ro">${fmtDT(l.createdAt)}${l.by ? ` · ${esc(l.by)}` : ''}</b></div>
    </div>
    <div class="lp-row"><span>Telefon</span><div class="lp-val"><input data-f="phone" value="${esc(l.phone || '')}" placeholder="+998" ${dis}><a class="ib" href="tel:${esc(String(l.phone || '').replace(/[^\d+]/g, ''))}" title="Qoʻngʻiroq qilish">${SVG(ICO.phone, 15)}</a></div></div>
    ${dups.length ? `<div class="lp-dup"><div class="lp-dup-h">${SVG(ICO.alert, 15)} Bu raqam bilan lid bor</div>${dups.map(d => `<div class="lp-dup-r"><div><b>${esc(d.name) || 'Nomsiz lid'}</b> <span class="muted">#${esc(d.id.slice(0, 6))}</span><small>${STAGE_NAME[d.stage]} · ${esc(d.manager || '—')} · ${fmtShort(d.createdAt)}</small></div><button class="itbtn" data-open="${d.id}">${SVG(ICO.arrow, 13)} Ochish</button></div>`).join('')}</div>` : ''}`;
  };
  const tabStat = () => {
    const notes = l.events.filter(e => e.t === 'note').length, done = l.tasks.filter(t => t.done).length;
    const stages = l.events.filter(e => e.t === 'stage');
    return `<div class="lp-stats">
      <div><small>Voronkada</small><b>${daysBetween(l.createdAt, today())} kun</b></div>
      <div><small>Oxirgi faollik</small><b>${fmtShort(l.updatedAt)}</b></div>
      <div><small>Zametkalar</small><b>${notes}</b></div>
      <div><small>Vazifalar</small><b>${done} / ${l.tasks.length}</b></div></div>
      <div class="set-sec">Bosqichlar tarixi</div>
      ${stages.length ? `<div class="lp-hist">${stages.map(e => `<div><span>${esc(e.text)}</span><small>${fmtDT(e.at)}${e.by ? ' · ' + esc(e.by) : ''}</small></div>`).reverse().join('')}</div>` : '<div class="muted" style="font-size:13px">Bosqich hali oʻzgarmagan</div>'}`;
  };
  const paintTab = () => {
    $$('.lp-tabs button').forEach(b => b.classList.toggle('on', b.dataset.lt === lp.tab));
    $('#lTab').innerHTML = lp.tab === 'main' ? tabMain() : tabStat();
    $$('#lTab [data-f]').forEach(el => el.onchange = () => {
      const f = el.dataset.f, v = f === 'budget' ? (parseFloat(el.value) || 0) : el.value.trim();
      if (l[f] === v) return;
      logField(l, f, l[f], v);
      l[f] = v; touch(); paintTab(); paintTl(); if (f === 'budget' || f === 'interest') paintFit();
    });
    $$('#lTab [data-open]').forEach(b => b.onclick = () => { location.hash = '#/lead?id=' + b.dataset.open; });
  };
  $$('.lp-tabs button').forEach(b => b.onclick = () => { lp.tab = b.dataset.lt; paintTab(); });
  paintTab();
  $('#lBack').onclick = () => { location.hash = '#/crm'; };
  $('#lName').onchange = e => { const v = e.target.value.trim(); if (v === l.name) return; logField(l, 'name', l.name, v); l.name = v; touch(); paintTab(); paintTl(); };
  $('#lName').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('#lStage').onchange = e => { setStage(l, e.target.value); rerender(); };
  if ($('#lDel')) $('#lDel').onclick = () => {
    if (!confirm(`“${l.name || 'Nomsiz lid'}” lidini oʻchirasizmi? Bu amalni qaytarib boʻlmaydi.`)) return;
    db.leads = db.leads.filter(x => x !== l); save(); cleanup = null; location.hash = '#/crm'; toast('Lid oʻchirildi');
  };
  if (!l.name && canEdit) setTimeout(() => $('#lName')?.focus(), 60);

  /* oʻrta: tarix (Ilm Town: tizim qatorlari, zametkalar, vazifa plitkalari) */
  const first = s => String(s || '').split(' ')[0];
  // Ilm Town kabi: lidga bogʻlangan Telegram/Instagram yozishmasi ham shu tarixda koʻrinadi
  const chat = { conv: null, msgs: [], loaded: false, busy: false };
  const isoLocal = s => { const d = new Date(s); return isNaN(d) ? String(s || '') : `${ymd(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
  const paintTl = () => {
    const items = [...l.events, ...chat.msgs.map(m => ({ t: 'msg', at: isoLocal(m.at), from: m.from, text: m.text, by: m.by }))].sort((a, b) => a.at.localeCompare(b.at));
    if (!items.some(e => e.t === 'create')) items.unshift({ t: 'create', at: (l.createdAt || today()) + 'T09:00', by: l.by || '' });
    const n = nowLocal();
    $('#lTl').innerHTML = items.map(e => {
      if (e.t === 'create') return `<div class="tl-sys">${fmtDT(e.at)} · ${esc(first(e.by) || '—')} lid yaratdi · Manba: ${esc(l.source)}</div>`;
      if (e.t === 'stage') { const [from, to] = e.text.split(' → '); const k = STAGES.find(s => s[1] === to)?.[0];
        return `<div class="tl-sys row">${fmtDT(e.at)} ${esc(first(e.by))} Bosqich: <span class="fg2">${esc(from)}</span><span>→</span><span class="tl-stg"><span>CRM</span><span style="background:color-mix(in oklab,${STAGE_COLOR[k] || '#888'} 22%,transparent)">${esc(to)}</span></span></div>`; }
      if (e.t === 'task') { const t = l.tasks.find(x => x.text === e.text && (x.at === e.at || x.due === e.due)) || { text: e.text, due: e.due, done: true };
        const late = !t.done && t.due && t.due < n;
        return `<div class="tl-task ${t.done ? 'done' : late ? 'late' : ''}"><span class="tl-tic">${SVG(t.done ? ICO.check : ICO.clock, 14)}</span>
          <div class="tl-tb"><div class="tl-meta">${t.due ? fmtDT(t.due) : '—'} · Vazifa · ${esc(e.by || '')}</div><div class="tl-tt">${esc(t.text)}</div></div>
          ${!t.done && canEdit && t.id ? `<button class="itbtn" data-done="${t.id}">${SVG(ICO.check, 13)} Bajarildi</button>` : ''}</div>`; }
      if (e.t === 'done') return `<div class="tl-sys row">${fmtDT(e.at)} ${esc(first(e.by))} Vazifa bajarildi: <span class="fg">${esc(e.text)}</span></div>`;
      // Ilm Town kabi: har bir oʻzgarish izi — eski qiymat → yangi qiymat
      if (e.t === 'owner' || e.t === 'field') return `<div class="tl-sys row">${fmtDT(e.at)} ${esc(first(e.by))} ${esc(e.label || FIELD_LABEL[e.f] || 'Masʼul')}: <span class="fg2">${esc(fieldVal(e.f, e.from))}</span><span>→</span><span class="fg">${esc(fieldVal(e.f, e.to))}</span></div>`;
      if (e.t === 'sys') return `<div class="tl-sys row">${fmtDT(e.at)} ${esc(first(e.by))} ${esc(e.text)}</div>`;
      if (e.t === 'msg') { const ch = chat.conv?.channel === 'instagram' ? 'ig' : 'tg';
        return `<div class="tl-msg ${e.from === 'me' ? 'me' : ''}"><span class="tl-ch ${ch}">${SVG(ch === 'ig' ? '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/>' : '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>', 13)}</span>
          <div class="tl-mb"><div class="tl-meta">${fmtDT(e.at)} · ${e.from === 'me' ? esc(e.by || 'Javob') : esc(l.name || chat.conv?.name || 'Mijoz')}</div><div class="tl-bub">${esc(e.text)}</div></div></div>`; }
      if (e.t === 'sms') return `<div class="tl-msg me"><span class="tl-ch sms">SMS</span>
          <div class="tl-mb"><div class="tl-meta">${fmtDT(e.at)} · SMS · ${esc(e.by || '')} → ${esc(e.phone || l.phone || '')}</div><div class="tl-bub">${esc(e.text)}</div></div></div>`;
      return `<div class="tl-note">${avatar(e.by || '?', 34)}<div class="tl-nb"><div class="tl-meta">${fmtDT(e.at)} · Zametka · ${esc(e.by || '')}</div><div class="tl-text">${esc(e.text)}</div></div></div>`;
    }).join('');
    $$('#lTl [data-done]').forEach(b => b.onclick = () => {
      const t = l.tasks.find(x => x.id === b.dataset.done); t.done = true; t.doneAt = nowLocal();
      addEvent(l, 'done', t.text); save(); paintTl(); paintTasks();
    });
    const tl = $('#lTl'); tl.scrollTop = tl.scrollHeight;
  };
  const paintTasks = () => {
    const ot = openTasks(l);
    const people = new Set([l.manager, ...l.events.map(e => e.by), meName()].filter(Boolean)).size;
    $('#lTasks').innerHTML = (ot.length ? `<span class="tb-open">${SVG(ICO.clock, 12)} ${ot.length} ta ochiq vazifa</span>`
      : working(l.stage) ? `<button class="tb-warn" id="tAdd" ${canEdit ? '' : 'disabled'}>${SVG(ICO.alert, 12)}<span>Vazifa yoʻq</span>${canEdit ? '<b>Qoʻshish</b>' : ''}</button>` : '<span></span>')
      + `<span class="tb-ppl">Ishtirokchilar: ${people}</span>`;
    if ($('#tAdd') && canEdit) $('#tAdd').onclick = () => { lp.comp = 'task'; paintComp(); $('#cText')?.focus(); };
  };
  const paintComp = () => {
    if (!canEdit) return;
    $$('.lp-ctabs button').forEach(b => b.classList.toggle('on', b.dataset.ct === lp.comp));
    const box = $('#lComp');
    if (lp.comp === 'chat') {
      if (!chat.conv) {
        box.innerHTML = `<div class="lp-cnote">${!chat.loaded ? 'Yozishmalar yuklanmoqda…' : 'Bu lid bilan Telegram yoki Instagram yozishmasi yoʻq. Mijoz yozsa, <a href="#/inbox">Inbox</a>da “Lid yaratish” orqali shu kartaga bogʻlanadi.'}</div>`;
        return;
      }
      box.innerHTML = `<textarea id="cText" rows="1" placeholder="${chat.conv.channel === 'instagram' ? 'Instagram' : 'Telegram'}ga javob yozing…"></textarea>
        <div class="lp-cfoot"><span class="lp-cto">${chat.conv.channel === 'instagram' ? 'Instagram' : 'Telegram'} · ${esc(chat.conv.name || '')}${chat.conv.handle ? ' · ' + esc(chat.conv.handle) : ''}</span>
        <span class="ml-auto"></span><button class="itbtn primary" id="cSend" disabled>${SVG(ICO.send, 13)} Yuborish</button></div>`;
    } else if (lp.comp === 'sms') {
      const ok = normPhone(l.phone).length === 9;
      box.innerHTML = `<textarea id="cText" rows="1" maxlength="900" placeholder="${ok ? 'SMS matni…' : 'Avval chap panelda telefon raqamini kiriting'}" ${ok ? '' : 'disabled'}></textarea>
        <div class="lp-cfoot">${SMS_TPL.map(([k, t]) => `<button class="qchip" type="button" data-stpl="${esc(t)}">${k}</button>`).join('')}
        <span class="ml-auto lp-cto" id="cCnt"></span><button class="itbtn primary" id="cSend" disabled>${SVG(ICO.send, 13)} SMS yuborish</button></div>`;
    } else if (lp.comp === 'note') {
      box.innerHTML = `<textarea id="cText" rows="1" placeholder="Zametka yozing…"></textarea>
        <div class="lp-cfoot">${NOTE_CHIPS.map(c => `<button class="qchip" type="button" data-mark="${esc(c)}">${c}</button>`).join('')}
        <span class="ml-auto"></span><button class="itbtn primary" id="cSend" disabled>${SVG(ICO.msg, 13)} Yuborish</button></div>`;
    } else {
      const t = new Date(Date.now() + 864e5);
      box.innerHTML = `<textarea id="cText" rows="1" placeholder="Masalan: ertaga qayta qoʻngʻiroq qilish"></textarea>
        <div class="lp-cfoot"><input type="date" id="cDate" value="${ymd(t)}"><input type="time" id="cTime" value="10:00">
        ${TASK_CHIPS.map(c => `<button class="qchip" type="button" data-tpl="${esc(c)}">${c}</button>`).join('')}
        <span class="ml-auto"></span><button class="itbtn primary" id="cSend">${SVG(ICO.plus, 13)} Qoʻshish</button></div>`;
    }
    const txt = $('#cText'), send = $('#cSend');
    const sync = () => {
      if (lp.comp !== 'task') send.disabled = !txt.value.trim() || chat.busy || txt.disabled;
      if (lp.comp === 'sms') { const n = txt.value.length, lat = !/[^\x00-\x7F]/.test(txt.value); $('#cCnt').textContent = n ? `${n} belgi · ${Math.max(1, Math.ceil(n / (lat ? 153 : 67)))} SMS` : ''; }
      txt.style.height = 'auto'; txt.style.height = Math.min(txt.scrollHeight, 160) + 'px';
    };
    txt.oninput = sync;
    $$('[data-stpl]', box).forEach(c => c.onclick = () => { txt.value = fillSms(c.dataset.stpl, l); sync(); txt.focus(); });
    // Ilm Town kabi: tezkor belgilar zametkani darhol yozadi, vazifa shablonlari matnni toʻldiradi
    $$('[data-mark]', box).forEach(c => c.onclick = () => { addEvent(l, 'note', c.dataset.mark); save(); paintTl(); paintTasks(); });
    $$('[data-tpl]', box).forEach(c => c.onclick = () => { txt.value = c.dataset.tpl; sync(); txt.focus(); });
    const submit = async () => {
      const v = txt.value.trim();
      if (lp.comp === 'chat' || lp.comp === 'sms') {
        if (!v || chat.busy) return;
        const label = send.innerHTML;
        chat.busy = true; sync(); send.textContent = 'Yuborilmoqda…';
        try {
          if (lp.comp === 'chat') {
            const r = await api('/api/telegram/send', { method: 'POST', body: JSON.stringify({ c: chat.conv.id, text: v }) });
            chat.msgs.push(r.message);
          } else {
            await api('/api/sms/send', { method: 'POST', body: JSON.stringify({ phone: l.phone, text: v }) });
            addEvent(l, 'sms', v, { phone: l.phone }); save();
            toast('SMS yuborildi');
          }
          txt.value = '';
        } catch (er) { toast((lp.comp === 'sms' ? 'SMS yuborilmadi: ' : 'Yuborilmadi: ') + (/404|Not Found|^Topilmadi$/i.test(er.message) ? 'bu amal faqat saytda (Vercel) ishlaydi' : er.message)); }
        // xato boʻlsa matn qutida qoladi
        finally { chat.busy = false; send.innerHTML = label; sync(); paintTl(); }
        return;
      }
      if (lp.comp === 'note') { if (!v) return; addEvent(l, 'note', v); }
      else { const text = v || 'Qayta aloqa', due = `${$('#cDate').value || today()}T${$('#cTime').value || '10:00'}`, at = nowLocal();
        l.tasks.push({ id: uid(), text, due, done: false, by: meName(), at }); addEvent(l, 'task', text, { due }); l.events.at(-1).at = at; }
      save(); txt.value = ''; sync(); paintTl(); paintTasks();
    };
    send.onclick = submit;
    txt.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } };
  };
  $$('.lp-ctabs button').forEach(b => b.onclick = () => { lp.comp = b.dataset.ct; paintComp(); });
  paintTl(); paintTasks(); paintComp();
  // lidga bogʻlangan suhbatni yuklash (Inbox); kartadan chiqib ketilgan boʻlsa chizilmaydi
  (async () => {
    try {
      const r = await api('/api/inbox');
      chat.conv = (r.convs || []).find(c => c.leadId === l.id) || null;
      if (chat.conv) chat.msgs = (await api('/api/inbox/messages?c=' + encodeURIComponent(chat.conv.id))).messages || [];
    } catch { }
    chat.loaded = true;
    if (!$('#lTl') || new URLSearchParams(location.hash.split('?')[1] || '').get('id') !== l.id) return;
    // chatdan kelgan lid chat bilan ochiladi (Ilm Town kabi)
    if (chat.conv && chat.msgs.length && lp.comp === 'note' && !l.events.some(e => e.t === 'note' && !e.legacy)) lp.comp = 'chat';
    paintTl(); paintComp();
  })();

  /* oʻng: vidjetlar */
  $('#lQuick').innerHTML = `<div class="lp-wh">Tezkor amallar</div>
    <a class="wbtn primary" href="#/shaxmatka">${SVG(ICO.grid, 14)} Kvartira tanlash</a>
    ${canEdit ? (l.stage === 'lost' ? `<button class="wbtn" data-go="new">${SVG(ICO.undo, 14)} Qayta ochish</button>`
      : `${l.stage !== 'booking' && l.stage !== 'contract' ? `<button class="wbtn" data-go="booking">${SVG(ICO.key, 14)} Bronga oʻtkazish</button>` : ''}
         <button class="wbtn danger" data-go="lost">${SVG(ICO.x, 14)} Rad etildi</button>`) : ''}`;
  $$('#lQuick [data-go]').forEach(b => b.onclick = () => { setStage(l, b.dataset.go); rerender(); });
  const paintFit = () => {
    const budget = +l.budget || 0, rooms = parseInt(l.interest) || 0;
    const fit = budget ? allApts().filter(o => o.a.status === 'free' && o.a.price <= budget && (!rooms || o.a.rooms === rooms)).sort((a, b) => b.a.price - a.a.price) : [];
    $('#lFit').innerHTML = `<div class="lp-wh">Byudjetga mos kvartiralar</div>
      ${!budget ? '<div class="lp-wsub">Chap panelda byudjetni kiriting</div>'
        : fit.length ? `<div class="lp-wsub">${fit.length} ta boʻsh kvartira${rooms ? ` · ${rooms} xonali` : ''}</div>${fit.slice(0, 6).map(o => `<a class="fitrow" href="#/shaxmatka?apt=${o.a.id}"><span><b>№${o.a.num}</b> · ${o.a.rooms} xona · ${o.a.area} m²<small>${esc(o.p.name)} · ${esc(o.b.name)} · ${o.a.floor}-qavat</small></span><b>${kmoney(o.a.price)}</b></a>`).join('')}`
        : '<div class="lp-wsub">Bu byudjetga mos boʻsh kvartira yoʻq</div>'}`;
  };
  paintFit();
}

/* ================= WAREHOUSE ================= */
const wh = { tab: 'stock' };
function renderWarehouse() {
  const val = db.materials.reduce((s, m) => s + m.qty * m.price, 0);
  const low = db.materials.filter(m => m.qty < m.minQty);
  const month = today().slice(0, 7);
  const inM = db.moves.filter(x => x.type === 'in' && x.date.startsWith(month)).reduce((s, x) => s + x.qty * x.price, 0);
  const outM = db.moves.filter(x => x.type === 'out' && x.date.startsWith(month)).reduce((s, x) => s + x.qty * x.price, 0);
  VIEW.innerHTML = `
  <div class="kpis"><div class="kpi"><div class="l">Pozitsiyalar</div><div class="v">${db.materials.length}</div></div>
    <div class="kpi"><div class="l">Ombor qiymati</div><div class="v">${kmoney(val)}</div></div>
    <div class="kpi"><div class="l">Oy kirimi</div><div class="v">${kmoney(inM)}</div></div><div class="kpi"><div class="l">Oy chiqimi (sarf)</div><div class="v">${kmoney(outM)}</div></div>
    <div class="kpi ${low.length ? 'warn' : ''}"><div class="l">Kam qolgan</div><div class="v">${low.length}</div><div class="s">minimal qoldiqdan past</div></div></div>
  <div class="toolbar"><div class="tabs" style="margin:0"><button data-wt="stock" class="${wh.tab === 'stock' ? 'on' : ''}">Qoldiqlar</button><button data-wt="moves" class="${wh.tab === 'moves' ? 'on' : ''}">Kirim / chiqim</button><button data-wt="obj" class="${wh.tab === 'obj' ? 'on' : ''}">Obyektlar boʻyicha sarf</button></div>
    <span class="sp"></span><button class="btn blue" data-mv="in">+ Kirim</button><button class="btn" data-mv="out">− Chiqim (obyektga)</button><button class="btn" id="addMat">+ Material</button></div>
  <div class="card" style="padding:0;overflow:auto" id="wBody"></div>`;
  const body = $('#wBody');
  if (wh.tab === 'stock') {
    body.innerHTML = `<table><tr><th>Material</th><th>Kategoriya</th><th class="num">Qoldiq</th><th class="num">Min.</th><th class="num">Narx</th><th class="num">Qiymat</th><th>Holat</th><th></th></tr>
    ${db.materials.map(m => `<tr><td><b>${esc(m.name)}</b></td><td>${esc(m.category)}</td><td class="num">${m.qty.toLocaleString('ru-RU')} ${esc(m.unit)}</td><td class="num">${m.minQty} ${esc(m.unit)}</td><td class="num">$${m.price < 100 ? m.price.toFixed(2) : Math.round(m.price).toLocaleString('ru-RU')}</td><td class="num">${money(m.qty * m.price)}</td>
    <td>${m.qty < m.minQty ? '<span class="badge b-sold">Buyurtma kerak</span>' : '<span class="badge b-free">Yetarli</span>'}</td>
    <td style="white-space:nowrap"><button class="btn sm" data-mv="in" data-m="${m.id}">Kirim</button> <button class="btn sm" data-mv="out" data-m="${m.id}">Chiqim</button> <button class="btn sm" data-em="${m.id}">✎</button></td></tr>`).join('')}</table>`;
  } else if (wh.tab === 'moves') {
    body.innerHTML = `<table><tr><th>Sana</th><th>Turi</th><th>Material</th><th class="num">Miqdor</th><th class="num">Summa</th><th>Obyekt</th><th>Taʼminotchi / Izoh</th><th>Kim</th></tr>
    ${db.moves.map(x => { const m = db.materials.find(z => z.id === x.materialId); const p = findProject(x.projectId);
      return `<tr><td>${fmtD(x.date)}</td><td>${x.type === 'in' ? '<span class="badge b-free">Kirim</span>' : '<span class="badge b-booked">Chiqim</span>'}</td><td>${esc(m?.name || '?')}</td><td class="num">${x.qty} ${esc(m?.unit || '')}</td><td class="num">${money(x.qty * x.price)}</td><td>${esc(p?.name || '—')}</td><td>${esc(x.supplier || x.note || '')}</td><td>${esc(x.by || '—')}</td></tr>`; }).join('')}</table>`;
  } else {
    body.innerHTML = `<div style="padding:16px" class="row">${db.projects.map(p => {
      const mv = db.moves.filter(x => x.type === 'out' && x.projectId === p.id); const byM = {};
      mv.forEach(x => { byM[x.materialId] = (byM[x.materialId] || 0) + x.qty * x.price; });
      const tot = mv.reduce((s, x) => s + x.qty * x.price, 0); const arr = Object.entries(byM).sort((a, b) => b[1] - a[1]);
      return `<div class="card grow"><h3>${esc(p.name)} — ${money(tot)}</h3><table>${arr.map(([id, v]) => `<tr><td>${esc(db.materials.find(m => m.id === id)?.name)}</td><td style="width:40%"><div class="progress"><div style="width:${v / (arr[0][1] || 1) * 100}%;background:var(--brand)"></div></div></td><td class="num">${money(v)}</td></tr>`).join('') || '<tr><td class="muted">Sarf yoʻq</td></tr>'}</table></div>`;
    }).join('')}</div>`;
  }
  $$('[data-wt]').forEach(b => b.onclick = () => { wh.tab = b.dataset.wt; rerender(); });
  $$('[data-mv]').forEach(b => b.onclick = () => moveForm(b.dataset.mv, b.dataset.m));
  $('#addMat').onclick = () => matForm();
  $$('[data-em]').forEach(b => b.onclick = () => matForm(db.materials.find(m => m.id === b.dataset.em)));
}
function moveForm(type, matId) {
  formModal(type === 'in' ? 'Omborga kirim' : 'Ombordan chiqim (obyektga)', [
    { name: 'materialId', label: 'Material', type: 'select', options: db.materials.map(m => [m.id, `${m.name} (${m.qty} ${m.unit})`]), value: matId, full: true },
    { name: 'qty', label: 'Miqdor', type: 'number', value: 1, step: 0.01, min: 0.01 }, { name: 'date', label: 'Sana', type: 'date', value: today() },
    ...(type === 'in' ? [{ name: 'price', label: 'Birlik narxi ($)', type: 'number', step: 0.01, value: db.materials.find(m => m.id === matId)?.price || '' }, { name: 'supplier', label: 'Taʼminotchi' }] : [{ name: 'note', label: 'Ish turi / izoh', value: 'Karkas' }]),
    { name: 'projectId', label: 'Obyekt', type: 'select', options: db.projects.map(p => [p.id, p.name]) },
  ], v => {
    const m = db.materials.find(x => x.id === v.materialId); if (!m || v.qty <= 0) return false;
    if (type === 'out' && v.qty > m.qty) { toast(`Omborda faqat ${m.qty} ${m.unit} bor`); return false; }
    const price = type === 'in' && v.price > 0 ? v.price : m.price;
    if (type === 'in') { m.price = r2((m.qty * m.price + v.qty * price) / (m.qty + v.qty)); m.qty = r2(m.qty + v.qty); } else m.qty = r2(m.qty - v.qty);
    db.moves.unshift({ id: uid(), materialId: m.id, type, qty: v.qty, price, projectId: v.projectId, supplier: v.supplier || '', note: v.note || '', date: v.date || today(), by: me?.name || '' });
    save(); rerender(); toast(type === 'in' ? 'Kirim qayd etildi' : 'Chiqim qayd etildi');
  }, { preview: v => { const m = db.materials.find(x => x.id === v.materialId); if (!m) return ''; const after = type === 'in' ? m.qty + v.qty : m.qty - v.qty; return `Qoldiq: ${m.qty} → <b style="color:${after < m.minQty ? 'var(--sold)' : 'inherit'}">${r2(after)} ${m.unit}</b>${after < 0 ? ' — yetarli emas!' : after < m.minQty ? ' — minimaldan past' : ''}`; } });
}
function matForm(m) {
  formModal(m ? 'Materialni tahrirlash' : 'Yangi material', [
    { name: 'name', label: 'Nomi', value: m?.name, required: true, full: true }, { name: 'category', label: 'Kategoriya', value: m?.category || 'Asosiy' },
    { name: 'unit', label: 'Oʻlchov birligi', value: m?.unit || 'dona' }, { name: 'price', label: 'Narx ($)', type: 'number', step: 0.01, value: m?.price || 0 },
    { name: 'minQty', label: 'Minimal qoldiq', type: 'number', value: m?.minQty || 0 }, ...(m ? [] : [{ name: 'qty', label: 'Boshlangʻich qoldiq', type: 'number', value: 0 }]),
  ], v => { if (m) Object.assign(m, v); else db.materials.push({ id: uid(), ...v }); save(); rerender(); });
}

/* ================= 3D BUILDING ================= */
/* ---------- Chizmalar: chizma → AI → 3D kvartira ---------- */
const canPlans = () => perms.write.includes('plans');
const fileB64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(f); });
function shrinkImage(f, max, q) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', q));
    };
    im.onerror = () => { URL.revokeObjectURL(url); no(new Error('Rasmni ochib boʻlmadi')); };
    im.src = url;
  });
}
// AI javobini tekshirish va reja modeliga aylantirish
function planFromAi(r, name, wallH) {
  const n = v => Number.isFinite(+v) ? Math.round(+v * 100) / 100 : NaN;
  const seg = o => [n(o.x1), n(o.y1), n(o.x2), n(o.y2)];
  const ok = a => a.every(Number.isFinite) && Math.hypot(a[2] - a[0], a[3] - a[1]) > 0.05;
  const walls = (r.walls || []).map(w => [...seg(w), w.exterior ? 1 : 0]).filter(ok);
  if (walls.length < 3) throw new Error('Chizmadan devorlar topilmadi. Aniqroq rasm yuklang.');
  const spaces = (r.rooms || []).filter(x => x.name).map(x => ({ name: String(x.name).slice(0, 40), areaM2: n(x.areaM2) || 0, x: n(x.x), y: n(x.y) }));
  const living = spaces.filter(x => /mehmon|yotoq|^xona|bolalar|kabinet/i.test(x.name)).length || 1;
  const area = spaces.reduce((t, x) => t + (x.areaM2 || 0), 0) || n(r.widthM) * n(r.heightM);
  return {
    id: uid(), name: name || `${living} xonali — ${Math.round(area)} m²`, rooms: living, areaM2: Math.round(area * 10) / 10,
    widthM: n(r.widthM), heightM: n(r.heightM), wallH, walls, doors: (r.doors || []).map(seg).filter(ok), windows: (r.windows || []).map(seg).filter(ok),
    spaces, note: String(r.note || '').slice(0, 400), ai: true, created: new Date().toISOString().slice(0, 16).replace('T', ' '),
  };
}
function openPlanUpload(done, fixedRooms) {
  const m = openModal(`<h3 style="margin-top:0">Chizmadan 3D kvartira${fixedRooms ? ` · ${fixedRooms} xonali tur` : ''}</h3>
    <p class="muted" style="margin-top:-6px">Kvartira rejasi: rasm (PNG, JPG, WebP), telefon surati, qoʻlda chizilgan eskiz yoki PDF. AI devorlar, eshiklar, derazalar va xonalarni topib, 3D yasaydi.</p>
    <label class="pl-drop" id="plDrop"><input type="file" id="plFile" accept="image/png,image/jpeg,image/webp,application/pdf" hidden><span id="plPrev">Faylni tanlang yoki shu yerga tashlang</span></label>
    <div class="pl-form">
      <label>Nomi (ixtiyoriy)<input id="plName" placeholder="masalan: 2 xonali — A tip"></label>
      <label>Shift balandligi, m<input id="plH" type="number" step="0.1" min="2.4" max="4" value="2.8"></label>
      <label class="full">AI uchun izoh (ixtiyoriy)<input id="plHint" maxlength="300" placeholder="masalan: oʻlchamlar mm da, umumiy maydon 62 m²"></label>
    </div>
    <div class="pl-status" id="plSt"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn" data-close>Bekor</button><button class="btn primary" id="plGo" disabled>AI bilan 3D yasash</button></div>`);
  let file = null;
  const pick = f => {
    if (!f) return;
    if (!/^(image\/(png|jpeg|webp)|application\/pdf)$/.test(f.type)) { $('#plSt', m).textContent = 'Faqat rasm (PNG, JPG, WebP) yoki PDF'; return; }
    if (f.type === 'application/pdf' && f.size > 3e6) { $('#plSt', m).textContent = 'PDF 3 MB dan katta — kerakli sahifani rasm qilib yuklang'; return; }
    file = f; $('#plGo', m).disabled = false; $('#plSt', m).textContent = '';
    $('#plPrev', m).innerHTML = f.type === 'application/pdf' ? `📄 ${esc(f.name)}` : `<img src="${URL.createObjectURL(f)}" alt="">`;
  };
  $('#plFile', m).onchange = e => pick(e.target.files[0]);
  const drop = $('#plDrop', m);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); };
  $('#plGo', m).onclick = async () => {
    const go = $('#plGo', m), st = $('#plSt', m); go.disabled = true;
    st.innerHTML = '<span class="pl-spin"></span> AI chizmani oʻqiyapti… (odatda 20–60 soniya)';
    try {
      const pdf = file.type === 'application/pdf';
      const data = pdf ? await fileB64(file) : (await shrinkImage(file, 1600, 0.9)).split(',')[1];
      const r = await api('/api/plan-ai', { method: 'POST', body: JSON.stringify({ mediaType: pdf ? 'application/pdf' : 'image/jpeg', data, hint: $('#plHint', m).value.trim() }) });
      if (!r.isPlan) throw new Error(r.note || 'Bu fayl kvartira chizmasiga oʻxshamaydi');
      const nm = $('#plName', m).value.trim();
      const plan = planFromAi(r, nm, Math.min(4, Math.max(2.4, +$('#plH', m).value || 2.8)));
      if (fixedRooms) { plan.rooms = fixedRooms; if (!nm) plan.name = `${fixedRooms} xonali — ${Math.round(plan.areaM2)} m²`; }
      if (!pdf) plan.image = await shrinkImage(file, 480, 0.7);
      closeModal(); done(plan); toast('3D reja tayyor ✓');
    } catch (e) {
      if (e.message === 'auth') return;
      st.innerHTML = `<span class="pl-err">${esc(e.message)}</span>`; go.disabled = false;
    }
  };
}

async function loadThree(el) {
  try { return await import('./three-views.js'); }
  catch (e) { el.innerHTML = `<div class="err3d"><div><b>3D kutubxona yuklanmadi</b><br>Three.js internetdan (cdn.jsdelivr.net) yuklanadi — internet ulanishini tekshiring.<br><small>${esc(e.message)}</small></div></div>`; return null; }
}
const V3_SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const V3_MOON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
const V3_MAX = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
const V3_MIN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>';
const FURN_PRESETS = [['sofa', 'Divan'], ['armchair', 'Kreslo'], ['coffee', 'Jurnal stoli'], ['tv', 'TV tumba'], ['rug', 'Gilam'], ['plant', 'Gul'],
  ['bed', 'Karavot'], ['nightstand', 'Tumbochka'], ['wardrobe', 'Shkaf'], ['kitchen', 'Oshxona garnituri'], ['dining', 'Ovqat stoli'],
  ['chair', 'Stul'], ['bathtub', 'Vanna'], ['shower', 'Dush'], ['sink', 'Rakovina'], ['toilet', 'Unitaz'], ['shoes', 'Poyabzal shkafi']];
// Kvartira turi (obyekt + xonalar soni) boʻyicha reja; boʻlmasa umumiy namunadan maydoni yaqini
function findPlanFor(p, a) {
  const ps = db.plans || [], ar = x => x.areaM2 || x.widthM * x.heightM;
  const near = arr => arr.sort((x, y) => Math.abs(ar(x) - a.area) - Math.abs(ar(y) - a.area))[0];
  return near(ps.filter(x => x.projectId === p.id && x.rooms === a.rooms)) || near(ps.filter(x => !x.projectId && x.rooms === a.rooms)) || null;
}
async function render3D(params) {
  let p = findProject(params.get('project')) || (params.get('apt') && findApt(params.get('apt'))?.p) || db.projects[0];
  if (!p) { VIEW.innerHTML = '<div class="card">Obyekt yoʻq</div>'; return; }
  const maxF = Math.max(1, ...p.blocks.map(b => b.floors));
  VIEW.innerHTML = `<div class="view3d" id="v3"><div class="toolbar v3-bar">
    <select id="p3">${db.projects.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <label class="chip"><input type="checkbox" id="onlyFree"> Faqat boʻshlarni ajratish</label>
    <div class="seg"><button data-room="0" class="on">Hammasi</button>${[1, 2, 3, 4].map(r => `<button data-room="${r}">${r}x</button>`).join('')}</div>
    <span class="sp"></span>
    <button class="btn v3-icon v3-dn" id="v3Night" title="Tun" aria-label="Tun"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>
    <button class="btn v3-icon" id="v3Full" title="Kattalashtirish" aria-label="Kattalashtirish"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button></div>
  <div class="overlay">${Object.keys(STATUS).map(k => `<span style="margin-right:10px"><span class="dot" style="background:var(--${k})"></span> ${STATUS[k].t}</span>`).join('')}<br><span class="muted">Sichqoncha: aylantirish · gʻildirak: zoom · bosish: kvartirani tanlash</span></div>
  <div class="v3-floors" id="v3Floors"><div class="v3-ft">Qavat</div><button data-fl="0" class="on" title="Hammasi" aria-label="Hammasi"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:block;margin:auto"><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/></svg></button>${Array.from({ length: maxF }, (_, i) => maxF - i).map(f => `<button data-fl="${f}">${f}</button>`).join('')}</div>
  <div class="v3-tip" id="v3Tip"></div>
  <div class="apt-panel" id="aptPanel"></div></div>`;
  const el = $('#v3');
  const mod = await loadThree(el); if (!mod || !el.isConnected) return;
  let aptView = null;
  const closeApt = () => { aptView?.dispose(); aptView = null; $('#aptPanel')?.classList.remove('show'); };
  const showPick = a => {
    const pk = $('#aptPanel'); if (!a) { closeApt(); return; }
    const x = findApt(a.id), plan = findPlanFor(p, a);
    aptView?.dispose(); aptView = null;
    pk.innerHTML = `<div class="ap-head"><div><div class="muted">Blok ${esc(x.b.name)} · ${a.floor}-qavat</div><h3>Kvartira №${a.num} ${badge(a.status)}</h3>
        <div class="ap-kv"><span><small>Xona</small><b>${a.rooms}</b></span><span><small>Maydon</small><b>${a.area} m²</b></span><span><small>Narx</small><b>${money(a.price)}</b></span></div></div>
        <button class="ap-x" id="apX" aria-label="Yopish">✕</button></div>
      <div class="ap-3d" id="ap3d">${plan ? '' : `<div class="ap-empty"><div>▦</div><b>${a.rooms} xonali kvartira chizmasi hali yuklanmagan</b><span>${canPlans() ? 'Chizma yoki eskizni yuklang — AI undan 3D reja yasaydi. U shu obyektdagi barcha ' + a.rooms + ' xonali kvartiralarda koʻrinadi.' : 'Administrator chizma yuklagach, bu yerda 3D reja koʻrinadi.'}</span></div>`}</div>
      ${plan && canPlans() ? `<div class="ap-edit" id="apEdit">
        <div class="ap-edit-row"><div class="ap-dd"><button class="btn sm primary" id="apAdd">+ Mebel</button><div class="ap-menu" id="apMenu">
          ${FURN_PRESETS.map(([k, t]) => `<button data-fk="${k}">${t}</button>`).join('')}
          <label class="ap-glb">⬆ GLB model yuklash…<input type="file" id="apGlb" accept=".glb,model/gltf-binary" hidden></label></div></div>
          <button class="btn sm" id="apAuto" title="Xonalarga qarab qaytadan joylashtirish">Avto jihozlash</button>
          <button class="btn sm" id="apDone">Tayyor</button></div>
        <div class="ap-edit-row" id="apSel"><span class="muted">Mebelni bosing va sichqoncha bilan suring</span></div></div>` : ''}
      <div class="ap-foot">${plan ? `<label class="chip"><input type="checkbox" id="apLab" checked> Xona nomlari</label><label class="chip"><input type="checkbox" id="apFurn" checked> Mebel</label>` : ''}<span class="sp"></span>
        ${plan && canPlans() ? '<button class="btn sm" id="apEditBtn">✎ Jihozlash</button>' : ''}
        ${canPlans() ? `<button class="btn sm" id="apUp">${plan ? 'Chizmani almashtirish' : 'Chizma yuklash'}</button>` : ''}
        <button class="btn primary sm" id="pkOpen">Batafsil / Bron</button></div>`;
    pk.classList.add('show');
    if (plan) {
      const selBox = () => $('#apSel');
      aptView = mod.createPlanView($('#ap3d'), {
        onFurnitureChange: list => { plan.furniture = list; save(); },
        onFurnitureSelect: it => {
          const b = selBox(); if (!b) return;
          if (!it) { b.innerHTML = '<span class="muted">Mebelni bosing va sichqoncha bilan suring</span>'; return; }
          const nm = it.kind === 'glb' ? (it.name || 'GLB model') : (FURN_PRESETS.find(x => x[0] === it.kind)?.[1] || it.kind);
          b.innerHTML = `<b>${esc(nm)}</b><span class="sp"></span><button class="btn sm" data-fa="rl" title="Chapga 90°">⟲</button><button class="btn sm" data-fa="rr" title="Oʻngga 90°">⟳</button>
            <button class="btn sm" data-fa="r15" title="15° burish">15°</button>${it.kind === 'glb' ? '<button class="btn sm" data-fa="sm" title="Kichraytirish">−</button><button class="btn sm" data-fa="sp" title="Kattalashtirish">+</button>' : ''}
            <button class="btn sm danger" data-fa="del">Oʻchirish</button>`;
          $$('[data-fa]', b).forEach(x => x.onclick = () => { const f = aptView.furniture, a = x.dataset.fa;
            if (a === 'rl') f.rotate(90); if (a === 'rr') f.rotate(-90); if (a === 'r15') f.rotate(15);
            if (a === 'sm') f.scale(1 / 1.15); if (a === 'sp') f.scale(1.15); if (a === 'del') f.remove(); });
        },
      });
      aptView.setPlan(plan);
      $('#apLab').onchange = e => aptView?.setLabels(e.target.checked);
      $('#apFurn').onchange = e => aptView?.furniture.setVisible(e.target.checked);
      const edit = on => { pk.classList.toggle('editing', on); aptView.furniture.setEditable(on); if (on) { $('#apFurn').checked = true; aptView.furniture.setVisible(true); } };
      if ($('#apEditBtn')) {
        $('#apEditBtn').onclick = () => edit(!pk.classList.contains('editing'));
        $('#apDone').onclick = () => edit(false);
        $('#apAdd').onclick = e => { e.stopPropagation(); $('#apMenu').classList.toggle('open'); };
        pk.onclick = e => { if (!e.target.closest('.ap-dd')) $('#apMenu')?.classList.remove('open'); };
        const addAt = it => { const c = aptView.center(); aptView.furniture.add({ x: Math.round(c.x * 100) / 100, y: Math.round(c.y * 100) / 100, rot: 0, ...it }); $('#apMenu').classList.remove('open'); };
        $$('[data-fk]', pk).forEach(b => b.onclick = () => addAt({ kind: b.dataset.fk, ...(b.dataset.fk === 'kitchen' ? { len: 2.4 } : {}) }));
        $('#apGlb').onchange = async e => {
          const f = e.target.files[0]; e.target.value = ''; if (!f) return;
          if (!/\.glb$/i.test(f.name)) { toast('Faqat .glb fayl'); return; }
          toast('Model yuklanmoqda…');
          try {
            const r = await api('/api/upload?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
            addAt({ kind: 'glb', url: r.url, name: f.name.replace(/\.glb$/i, '').slice(0, 40) }); toast('Model qoʻshildi ✓');
          } catch (er) { if (er.message !== 'auth') toast(er.message); }
        };
        $('#apAuto').onclick = () => { if (plan.furniture?.length && !confirm('Mebellar xonalarga qarab qaytadan joylashtiriladi. Davom etasizmi?')) return; delete plan.furniture; aptView.setPlan(plan); save(); };
      }
    }
    $('#apX').onclick = closeApt;
    $('#pkOpen').onclick = () => openApt(a.id, () => { view.refresh(); showPick(findApt(a.id).a); });
    if ($('#apUp')) $('#apUp').onclick = () => openPlanUpload(np => {
      np.projectId = p.id;
      db.plans = (db.plans || []).filter(z => !(z.projectId === p.id && z.rooms === a.rooms)); db.plans.unshift(np);
      save(); showPick(findApt(a.id).a);
    }, a.rooms);
  };
  const tip = $('#v3Tip');
  const showTip = (a, x, y) => {
    if (!a) { tip.classList.remove('show'); return; }
    const x2 = findApt(a.id);
    tip.innerHTML = `<b>№${a.num}</b> · ${a.rooms} xona · ${a.area} m² · ${a.floor}-qavat<br><span class="muted">Blok ${esc(x2?.b.name || '')} · ${money(a.price)}</span> ${badge(a.status)}`;
    tip.style.left = Math.min(x + 16, el.clientWidth - 260) + 'px'; tip.style.top = Math.max(y - 12, 60) + 'px';
    tip.classList.add('show');
  };
  const view = mod.createBuildingView(el, p, { onPick: showPick, onHover: showTip });
  // Prezentatsiya: brauzer toʻliq ekrani, ruxsat boʻlmasa — butun oynani egallash (CSS)
  const setFs = on => { el.classList.toggle('fs', on); document.body.classList.toggle('v3-fs', on); const fb = $('#v3Full'); fb.innerHTML = on ? V3_MIN : V3_MAX; fb.title = on ? 'Kichraytirish (Esc)' : 'Kattalashtirish'; fb.setAttribute('aria-label', fb.title); };
  const onFs = () => setFs(document.fullscreenElement === el);
  const onKey = e => { if (e.key === 'Escape' && el.classList.contains('fs') && !document.fullscreenElement) setFs(false); };
  document.addEventListener('fullscreenchange', onFs); document.addEventListener('keydown', onKey);
  cleanup = () => { document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('keydown', onKey); if (document.fullscreenElement === el) document.exitFullscreen?.(); setFs(false); aptView?.dispose(); view.dispose(); };
  $('#v3Full').onclick = async () => {
    if (el.classList.contains('fs')) { if (document.fullscreenElement) document.exitFullscreen(); else setFs(false); return; }
    try {
      if (!document.fullscreenEnabled || !el.requestFullscreen) throw 0;
      await Promise.race([el.requestFullscreen(), new Promise((_, rej) => setTimeout(rej, 900))]);
      if (document.fullscreenElement !== el) throw 0;
    }
    catch { setFs(true); }
  };
  if (params.get('apt')) { view.focusApt(params.get('apt')); showPick(findApt(params.get('apt'))?.a); }
  $('#p3').onchange = e => { location.hash = '#/view3d?project=' + e.target.value; };
  $$('[data-fl]').forEach(b => b.onclick = () => {
    const f = +b.dataset.fl; $$('[data-fl]').forEach(z => z.classList.toggle('on', z === b));
    view.openFloor(f || null);
  });
  // Kun / tun: silliq oʻtish (14:00 ↔ 21:30)
  let hourNow = 14, night = false, anim = 0;
  $('#v3Night').onclick = () => {
    night = !night; const b = $('#v3Night');
    b.innerHTML = night ? V3_SUN : V3_MOON; b.title = night ? 'Kun' : 'Tun'; b.setAttribute('aria-label', b.title);
    const from = hourNow, to = night ? 21.5 : 14, t0 = performance.now(); cancelAnimationFrame(anim);
    const step = now => { if (!el.isConnected) return; const k = Math.min(1, (now - t0) / 1400), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      hourNow = from + (to - from) * e; view.setTime(hourNow); if (k < 1) anim = requestAnimationFrame(step); };
    anim = requestAnimationFrame(step);
  };
  let room = 0, only = false;
  const applyF = () => view.setFilter(a => (!only || a.status === 'free') && (!room || a.rooms === room));
  $('#onlyFree').onchange = e => { only = e.target.checked; applyF(); };
  $$('[data-room]').forEach(b => b.onclick = () => { room = +b.dataset.room; $$('[data-room]').forEach(z => z.classList.toggle('on', z === b)); applyF(); });
}

/* ================= USERS (admin) ================= */
async function renderUsers() {
  VIEW.innerHTML = '<div class="muted">Yuklanmoqda…</div>';
  let users = [], log = [];
  try { [users, log] = await Promise.all([api('/api/users'), api('/api/log')]); } catch (e) { VIEW.innerHTML = `<div class="card">${esc(e.message)}</div>`; return; }
  VIEW.innerHTML = `
  <div class="row">
    <div class="card grow" style="flex:3">
      <div class="toolbar"><h3 style="margin:0">Xodimlar</h3><span class="sp"></span><button class="btn primary" id="addUser">+ Xodim</button></div>
      <table><tr><th>Ism</th><th>Login</th><th>Rol</th><th>Holat</th><th></th></tr>
      ${users.map(u => `<tr><td><b>${esc(u.name)}</b>${u.login === me.login ? ' <span class="muted">(siz)</span>' : ''}</td><td>${esc(u.login)}</td><td>${roleBadge(u.role)}</td>
        <td>${u.active ? '<span class="badge b-free">Faol</span>' : '<span class="badge b-gray">Bloklangan</span>'}</td>
        <td style="white-space:nowrap"><button class="btn sm" data-eu="${esc(u.login)}">Tahrirlash</button> ${u.login !== me.login ? `<button class="btn sm danger" data-du="${esc(u.login)}">Oʻchirish</button>` : ''}</td></tr>`).join('')}</table>
    </div>
    <div class="card grow" style="flex:2">
      <h3>Rollar va ruxsatlar</h3>
      <table>
        <tr><td>${roleBadge('admin')}</td><td>Hammasi: obyektlar, narxlar, foydalanuvchilar, shartnomani bekor qilish, dashboard</td></tr>
        <tr><td>${roleBadge('menejer')}</td><td>Shaxmatka, bron, shartnoma, CRM, toʻlov qabul qilish, 3D, rejalarni koʻrish</td></tr>
        <tr><td>${roleBadge('kassir')}</td><td>Shartnomalar va toʻlov qabul qilish, shaxmatkani koʻrish</td></tr>
        <tr><td>${roleBadge('omborchi')}</td><td>Ombor: kirim/chiqim, materiallar; 3D va rejalarni koʻrish</td></tr>
      </table>
      <p class="hint">Ruxsatlar serverda tekshiriladi: masalan, omborchi shartnomalar maʼlumotini umuman olmaydi va oʻzgartira olmaydi.</p>
    </div>
  </div>
  <div class="card" style="margin-top:16px;padding:0;overflow-x:auto">
    <div style="padding:16px 16px 0"><h3>Faoliyat jurnali (oxirgi 300)</h3></div>
    <table><tr><th>Vaqt</th><th>Login</th><th>Rol</th><th>Harakat</th></tr>
    ${log.map(l => { const [t, lg, rl, ...a] = String(l).split('\t'); const act = a.join(' ');
      return `<tr><td style="white-space:nowrap">${esc(t)}</td><td>${esc(lg)}</td><td>${rl && rl !== '-' ? roleBadge(rl) : '—'}</td><td style="${/RAD|xato/.test(act) ? 'color:var(--sold)' : ''}">${esc(act)}</td></tr>`; }).join('') || '<tr><td colspan=4 class="muted">Boʻsh</td></tr>'}</table>
  </div>`;
  const form = u => formModal(u ? `Tahrirlash: ${esc(u.login)}` : 'Yangi foydalanuvchi', [
    { name: 'login', label: 'Login (a-z, 0-9)', value: u?.login, required: true },
    { name: 'name', label: 'Ism (ixtiyoriy)', value: u?.name },
    { name: 'role', label: 'Rol', type: 'select', options: Object.entries(ROLE_NAMES), value: u?.role || 'menejer' },
    { name: 'password', label: u ? 'Yangi parol (boʻsh = oʻzgarmaydi)' : 'Parol (kamida 6 belgi)', type: 'password' },
    { name: 'active', label: 'Faol (tizimga kira oladi)', type: 'checkbox', value: u ? u.active : true },
  ], v => {
    if (u) v.login = u.login;
    api('/api/users', { method: 'POST', body: JSON.stringify(v) })
      .then(() => { closeModal(); toast('Saqlandi'); refreshStaff(); rerender(); })
      .catch(e => toast(e.message));
    return false;
  });
  $('#addUser').onclick = () => form();
  $$('[data-eu]').forEach(b => b.onclick = () => form(users.find(u => u.login === b.dataset.eu)));
  $$('[data-du]').forEach(b => b.onclick = async () => {
    if (!confirm(`${b.dataset.du} oʻchirilsinmi?`)) return;
    try { await api('/api/users?login=' + encodeURIComponent(b.dataset.du), { method: 'DELETE' }); toast('Oʻchirildi'); rerender(); } catch (e) { toast(e.message); }
  });
}
async function refreshStaff() { try { const r = await api('/api/me'); staff = r.staff || []; applyStaff(); } catch { } }
function applyStaff() {
  const names = staff.filter(s => s.role === 'menejer' || s.role === 'admin').map(s => s.name).filter(Boolean);
  db.managers = [...new Set([...names, ...(db.managers || [])])];
}

/* ---------- Sozlamalar: profil, koʻrinish (rejim + fon), til ---------- */
const PREF_KEY = 'brickly.prefs', BGIMG_KEY = 'brickly.bgimg';
const prefs = Object.assign({ theme: 'light', bg: 'tuman', lang: 'uz', lite: false }, (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; } })());
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { } };

// Fonlar (Ilm Town uslubida katta kartochkalar). Eski nomlar (iliq, lavanda…) avtomatik eng yaqiniga oʻtadi.
const BGS = [
  ['tuman', 'Tuman', 'radial-gradient(900px 600px at 0% 0%,rgba(191,219,254,.75),transparent 60%),radial-gradient(900px 600px at 100% 100%,rgba(251,207,232,.75),transparent 60%),linear-gradient(135deg,#f8fafc,#fdf2f8)'],
  ['aurora', 'Aurora', 'radial-gradient(800px 600px at 15% 10%,rgba(96,165,250,.9),transparent 60%),radial-gradient(700px 500px at 85% 15%,rgba(192,132,252,.85),transparent 60%),radial-gradient(800px 600px at 50% 100%,rgba(94,234,212,.85),transparent 60%),linear-gradient(135deg,#bfdbfe,#e9d5ff)'],
  ['atirgul', 'Atirgul', 'linear-gradient(180deg,#f2c6c6 0%,#c76b75 55%,#8b2a35 100%)'],
  ['okean', 'Okean', 'radial-gradient(800px 600px at 90% 20%,rgba(59,130,246,.95),transparent 60%),radial-gradient(800px 600px at 10% 90%,rgba(29,78,216,.95),transparent 60%),linear-gradient(135deg,#93c5fd,#2563eb)'],
  ['grafit', 'Grafit', 'linear-gradient(180deg,#f3f4f6,#d1d5db)'],
];
const BG_OLD = { none: 'grafit', iliq: 'atirgul', lavanda: 'aurora', yalpiz: 'aurora', shom: 'atirgul', tun: 'okean' };
if (BG_OLD[prefs.bg]) prefs.bg = BG_OLD[prefs.bg];
prefs.lite = true; // Sayt doim shishasiz (yengil) rejimda — blur effektlarisiz, tez ishlaydi
const LANGS = [['uz', 'Oʻzbekcha', 'Uzbek'], ['ru', 'Русский', 'Russian'], ['en', 'English', 'Ingliz']];

const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && darkMq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
darkMq.addEventListener?.('change', () => { if (prefs.theme === 'auto') applyTheme(); });
function applyBg() {
  let img = 'none';
  if (prefs.bg === 'custom') { const d = localStorage.getItem(BGIMG_KEY); img = d ? `url("${d}")` : 'none'; }
  else img = (BGS.find(b => b[0] === prefs.bg) || BGS[0])[2];
  document.body.style.setProperty('--app-img', img);
  document.body.classList.toggle('has-bg', img !== 'none');
  document.body.classList.toggle('bg-photo', prefs.bg === 'custom' && img !== 'none');
  document.body.classList.toggle('bg-deep', ['atirgul', 'okean'].includes(prefs.bg) || prefs.bg === 'custom');
  // Shisha panellar (Ilm Town uslubi); "Yengil rejim" yoqilsa — effektlarsiz, tez
  document.body.classList.toggle('glass', !prefs.lite);
  document.body.classList.toggle('lite', !!prefs.lite);
}

/* --- Tarjima: interfeys matnlari lugʻat orqali (foydalanuvchi maʼlumotlari tarjima qilinmaydi) --- */
const I18N_ROWS = [
  ['Vazifa yoʻq', 'Нет задачи', 'No task'], ['Muddati oʻtdi', 'Просрочено', 'Overdue'], ['Filtr', 'Фильтр', 'Filter'], ['Zametka', 'Заметка', 'Note'], ['Vazifa', 'Задача', 'Task'],
  ['Yuborish', 'Отправить', 'Send'], ['Vidjetlar', 'Виджеты', 'Widgets'], ['Tezkor amallar', 'Быстрые действия', 'Quick actions'], ['Asosiy', 'Основное', 'Main'], ['Statistika', 'Статистика', 'Stats'],
  ['Masʼul', 'Ответственный', 'Owner'], ['Manba', 'Источник', 'Source'], ['Qiziqish', 'Интерес', 'Interest'], ['Byudjet ($)', 'Бюджет ($)', 'Budget ($)'], ['Yaratilgan', 'Создан', 'Created'],
  ['Telefon', 'Телефон', 'Phone'], ['Kontakt', 'Контакт', 'Contact'], ['Tanlanmagan', 'Не выбран', 'Not set'], ['Kvartira tanlash', 'Выбрать квартиру', 'Pick an apartment'],
  ['Bronga oʻtkazish', 'Перевести в бронь', 'Move to booking'], ['Qayta ochish', 'Открыть снова', 'Reopen'], ['Byudjetga mos kvartiralar', 'Квартиры по бюджету', 'Apartments in budget'],
  ['Bu raqam bilan lid bor', 'Лид с этим номером уже есть', 'A lead with this number exists'], ['Ochish', 'Открыть', 'Open'], ['Qoʻshish', 'Добавить', 'Add'], ['Nomsiz lid', 'Лид без имени', 'Unnamed lead'],
  ['Zametka yozing…', 'Напишите заметку…', 'Write a note…'], ['Lid ismi yoki telefon raqami…', 'Имя лида или телефон…', 'Lead name or phone…'], ['Barcha manbalar', 'Все источники', 'All sources'],
  ['Barcha menejerlar', 'Все менеджеры', 'All managers'], ['Hammasi', 'Все', 'All'], ['Manbalar', 'Источники', 'Sources'], ['Filtrni tozalash', 'Сбросить фильтр', 'Clear filter'], ['Voronkada', 'В воронке', 'In funnel'],
  ['Oxirgi faollik', 'Последняя активность', 'Last activity'], ['Zametkalar', 'Заметки', 'Notes'], ['Vazifalar', 'Задачи', 'Tasks'], ['Bosqichlar tarixi', 'История этапов', 'Stage history'], ['CRM · Lid kartasi', 'CRM · Карточка лида', 'CRM · Lead card'],
  // menyu va sahifalar
  ['Dashboard', 'Дашборд', 'Dashboard'], ['CRM · Lidlar', 'CRM · Лиды', 'CRM · Leads'], ['Obyektlar', 'Объекты', 'Projects'], ['Shaxmatka', 'Шахматка', 'Unit grid'],
  ['3D bino', '3D здание', '3D building'], ['Shartnoma · Toʻlov', 'Договоры · Оплата', 'Contracts · Payments'], ['Ombor', 'Склад', 'Warehouse'], ['Xodimlar', 'Сотрудники', 'Employees'], ['Integratsiyalar', 'Интеграции', 'Integrations'],
  ['Shartnomalar va toʻlovlar', 'Договоры и платежи', 'Contracts and payments'], ['Xodimlar va faoliyat', 'Сотрудники и активность', 'Employees and activity'],
  ['+ Xodim', '+ Сотрудник', '+ Employee'], ['Ulash', 'Подключить', 'Connect'], ['Ulangan', 'Подключено', 'Connected'], ['Ulanmagan', 'Не подключено', 'Not connected'], ['Sozlash', 'Настроить', 'Configure'], ['Uzish', 'Отключить', 'Disconnect'],
  ['Messenjerlar va ijtimoiy tarmoqlar', 'Мессенджеры и соцсети', 'Messengers and social'], ['Telefoniya va SMS', 'Телефония и SMS', 'Telephony and SMS'],
  ['Sozlamalar', 'Настройки', 'Settings'], ['Parolni oʻzgartirish', 'Сменить пароль', 'Change password'], ['Chiqish', 'Выйти', 'Log out'],
  ['Administrator (rahbar)', 'Администратор (руководитель)', 'Administrator (owner)'], ['Sotuv menejeri', 'Менеджер продаж', 'Sales manager'], ['Kassir', 'Кассир', 'Cashier'], ['Omborchi', 'Кладовщик', 'Storekeeper'],
  ['Saqlanmoqda…', 'Сохранение…', 'Saving…'], ['Saqlandi ✓', 'Сохранено ✓', 'Saved ✓'], ['Yangilandi ↻', 'Обновлено ↻', 'Updated ↻'],
  // sozlamalar oynasi
  ['Profil', 'Профиль', 'Profile'], ['Interfeys', 'Интерфейс', 'Interface'], ['Til', 'Язык', 'Language'], ['Xavfsizlik', 'Безопасность', 'Security'],
  ['Joriy parol', 'Текущий пароль', 'Current password'], ['Yangi parol', 'Новый пароль', 'New password'], ['Takrorlang', 'Повторите', 'Repeat'], ['Parolni saqlash', 'Сохранить пароль', 'Save password'],
  ['Yangi parol kamida 6 belgidan iborat boʻlsin.', 'Новый пароль — не менее 6 символов.', 'New password must be at least 6 characters.'],
  ['Parollar mos emas', 'Пароли не совпадают', 'Passwords do not match'], ['Parol oʻzgartirildi', 'Пароль изменён', 'Password changed'],
  ['Ismingiz va rasmingiz menyuda va hamkasblaringizga koʻrinadi.', 'Ваше имя и фото видны в меню и коллегам.', 'Your name and photo appear in the menu and to colleagues.'],
  ['Rasm yuklash', 'Загрузить фото', 'Upload photo'], ['Rasmni oʻchirish', 'Удалить фото', 'Remove photo'],
  ['JPG, PNG yoki WEBP. Rasm 256×256 ga kichraytiriladi.', 'JPG, PNG или WEBP. Фото уменьшается до 256×256.', 'JPG, PNG or WEBP. The photo is resized to 256×256.'],
  ['Familiya', 'Фамилия', 'Last name'], ['Rejim', 'Режим', 'Mode'], ['Kunduzgi', 'Дневной', 'Light'], ['Tungi', 'Ночной', 'Dark'], ['Tizim boʻyicha', 'Как в системе', 'System'],
  ['Fon', 'Фон', 'Background'], ['Oddiy', 'Обычный', 'Plain'], ['Iliq', 'Тёплый', 'Warm'], ['Okean', 'Океан', 'Ocean'], ['Lavanda', 'Лаванда', 'Lavender'], ['Yalpiz', 'Мята', 'Mint'],
  ['Shom', 'Закат', 'Sunset'], ['Tungi osmon', 'Ночное небо', 'Night sky'], ['Oʻz rasmingiz', 'Своё фото', 'Your photo'], ['Rasm tanlash', 'Выбрать фото', 'Choose photo'],
  ['Rejim, fon va til shu brauzerda saqlanadi.', 'Режим, фон и язык сохраняются в этом браузере.', 'Mode, background and language are saved in this browser.'],
  ['Interfeys tili', 'Язык интерфейса', 'Interface language'], ['Profil saqlandi', 'Профиль сохранён', 'Profile saved'], ['Ismni kiriting', 'Введите имя', 'Enter your first name'],
  // umumiy
  ['Saqlash', 'Сохранить', 'Save'], ['Bekor qilish', 'Отмена', 'Cancel'], ['Yopish', 'Закрыть', 'Close'], ['Tahrirlash', 'Изменить', 'Edit'], ['Oʻchirish', 'Удалить', 'Delete'],
  ['Yaratish', 'Создать', 'Create'], ['Hammasi', 'Все', 'All'], ['Jami', 'Итого', 'Total'], ['Sana', 'Дата', 'Date'], ['Summa', 'Сумма', 'Amount'], ['Mijoz', 'Клиент', 'Client'],
  ['Toʻlangan', 'Оплачено', 'Paid'], ['Shartnoma', 'Договор', 'Contract'], ['Shartnomalar', 'Договоры', 'Contracts'], ['Qavat', 'Этаж', 'Floor'], ['Maydon', 'Площадь', 'Area'], ['Narx', 'Цена', 'Price'],
  ['Menejer', 'Менеджер', 'Manager'], ['Telefon', 'Телефон', 'Phone'], ['Login', 'Логин', 'Login'], ['Parol', 'Пароль', 'Password'], ['1 m² narxi', 'Цена за 1 м²', 'Price per m²'],
  ['Muddati oʻtgan', 'Просрочено', 'Overdue'], ['Obyekt', 'Объект', 'Project'], ['Qoldiq', 'Остаток', 'Balance'], ['Holat', 'Статус', 'Status'], ['Status', 'Статус', 'Status'], ['Material', 'Материал', 'Material'],
  ['Rol', 'Роль', 'Role'], ['Nomi', 'Название', 'Name'], ['Ism', 'Имя', 'First name'], ['Xona', 'Комн.', 'Rooms'], ['Xonalar', 'Комнаты', 'Rooms'], ['Usul', 'Способ', 'Method'],
  ['Kategoriya', 'Категория', 'Category'], ['Kirim', 'Приход', 'Income'], ['Chiqim', 'Расход', 'Outflow'], ['Miqdor', 'Количество', 'Quantity'], ['Manzil', 'Адрес', 'Address'],
  ['Mijoz F.I.Sh.', 'ФИО клиента', 'Client full name'], ['Qarz', 'Долг', 'Debt'], ['Kun', 'Дней', 'Days'], ['Blok', 'Блок', 'Block'], ['Qavatda', 'На этаже', 'Per floor'], ['Sotuv', 'Продажи', 'Sales'],
  ['Jadval', 'Таблица', 'Table'], ['Vaqt', 'Время', 'Time'], ['Harakat', 'Действие', 'Action'], ['Kim', 'Кто', 'Who'], ['Turi', 'Тип', 'Type'], ['Qiymat', 'Стоимость', 'Value'], ['Min.', 'Мин.', 'Min.'],
  ['Faol', 'Активен', 'Active'], ['Bloklangan', 'Заблокирован', 'Blocked'], ['(siz)', '(вы)', '(you)'], ['Yuklanmoqda…', 'Загрузка…', 'Loading…'],
  // statuslar, bosqichlar, usullar
  ['Boʻsh', 'Свободно', 'Available'], ['Bron', 'Бронь', 'Booked'], ['Sotilgan', 'Продано', 'Sold'], ['Sotuvda emas', 'Не в продаже', 'Not for sale'], ['sotilgan', 'продано', 'sold'],
  ['Yangi', 'Новые', 'New'], ['Bogʻlanildi', 'Связались', 'Contacted'], ['Uchrashuv', 'Встреча', 'Meeting'], ['Rad etildi', 'Отказ', 'Lost'],
  ['Naqd', 'Наличные', 'Cash'], ['Terminal', 'Терминал', 'Card terminal'], ['Bank', 'Банк', 'Bank transfer'], ['Qisman', 'Частично', 'Partial'], ['Kutilmoqda', 'Ожидается', 'Pending'], ['Yopilgan', 'Закрыт', 'Closed'],
  ['Qoʻngʻiroq', 'Звонок', 'Call'], ['Tavsiya', 'Рекомендация', 'Referral'], ['Sayt', 'Сайт', 'Website'], ['Marketpleys', 'Маркетплейс', 'Marketplace'],
  // dashboard
  ['Bugungi tushum', 'Поступления сегодня', 'Today’s revenue'], ['Oy tushumi', 'Поступления за месяц', 'Monthly revenue'], ['Oyda sotildi', 'Продано за месяц', 'Sold this month'],
  ['Muddati oʻtgan qarz', 'Просроченный долг', 'Overdue debt'], ['Boʻsh kvartiralar', 'Свободные квартиры', 'Available units'], ['Ombor qiymati', 'Стоимость склада', 'Stock value'],
  ['Tushum dinamikasi (6 oy)', 'Динамика поступлений (6 мес.)', 'Revenue trend (6 months)'], ['Kvartiralar holati', 'Статус квартир', 'Unit status'], ['Qarzdorlar (top)', 'Должники (топ)', 'Top debtors'],
  ['Qarzdorlar yoʻq 🎉', 'Должников нет 🎉', 'No debtors 🎉'], ['Bugungi toʻlovlar usuli', 'Способы оплаты сегодня', 'Today’s payment methods'], ['Lidlar voronkasi', 'Воронка лидов', 'Lead funnel'],
  ['Omborda kam qolgan', 'Заканчивается на складе', 'Low stock'], ['Hammasi yetarli', 'Всего достаточно', 'Everything in stock'], ['Yangi lidlar', 'Новые лиды', 'New leads'], ['Barcha lidlar →', 'Все лиды →', 'All leads →'],
  // CRM
  ['Yangi lid', 'Новый лид', 'New lead'], ['Ism yoki telefon', 'Имя или телефон', 'Name or phone'], ['Barcha manbalar', 'Все источники', 'All sources'], ['Barcha menejerlar', 'Все менеджеры', 'All managers'],
  ['2+ kun eʼtiborsiz', '2+ дня без внимания', '2+ days idle'], ['5+ kun', '5+ дней', '5+ days'], ['Nomsiz lid', 'Лид без имени', 'Unnamed lead'], ['Lid kartochkasi', 'Карточка лида', 'Lead card'],
  ['Manba', 'Источник', 'Source'], ['Qiziqish', 'Интерес', 'Interest'], ['Byudjet ($)', 'Бюджет ($)', 'Budget ($)'], ['Bosqich', 'Этап', 'Stage'], ['Izoh', 'Комментарий', 'Note'],
  ['Shaxmatkani ochish →', 'Открыть шахматку →', 'Open unit grid →'], ['Endi shaxmatkadan kvartira tanlang', 'Теперь выберите квартиру в шахматке', 'Now pick a unit in the grid'],
  // obyektlar / shaxmatka
  ['+ Yangi obyekt (TJM)', '+ Новый объект (ЖК)', '+ New project'], ['+ Blok qoʻshish', '+ Добавить блок', '+ Add block'], ['Narx %', 'Цена %', 'Price %'], ['Blok yoʻq', 'Блоков нет', 'No blocks'],
  ['Barcha statuslar', 'Все статусы', 'All statuses'], ['№ yoki mijoz', '№ или клиент', '№ or client'], ['Boʻsh qiymati', 'Стоимость свободных', 'Available value'], ['Bron muddati', 'Срок брони', 'Booking expires'],
  ['Bron qilish', 'Забронировать', 'Book'], ['Shartnoma tuzish', 'Оформить договор', 'Create contract'], ['Bronni uzaytirish', 'Продлить бронь', 'Extend booking'], ['Bronni bekor qilish', 'Отменить бронь', 'Cancel booking'],
  ['Shartnomani ochish', 'Открыть договор', 'Open contract'], ['Sotuvdan olish', 'Снять с продажи', 'Take off sale'], ['Narxni oʻzgartirish', 'Изменить цену', 'Change price'], ['Sotuvga qaytarish', 'Вернуть в продажу', 'Return to sale'],
  ['Sizning rolingizda faqat koʻrish mumkin', 'Для вашей роли доступен только просмотр', 'Your role is view-only'], ['🖨 Tijoriy taklif', '🖨 Коммерческое предложение', '🖨 Sales offer'], ['◈ 3D binoda', '◈ В 3D здании', '◈ In 3D building'],
  // shartnomalar
  ['Toʻlovlar tarixi', 'История платежей', 'Payment history'], ['Kutilayotgan toʻlovlar', 'Ожидаемые платежи', 'Upcoming payments'], ['Shartnomalar summasi', 'Сумма договоров', 'Contracts total'],
  ['Barcha obyektlar', 'Все объекты', 'All projects'], ['Faqat qarzdorlar', 'Только должники', 'Debtors only'], ['Keyingi toʻlov', 'Следующий платёж', 'Next payment'], ['Qabul qilgan', 'Принял', 'Received by'],
  ['Toʻlov qabul qilish', 'Принять оплату', 'Receive payment'], ['Qabul qilish', 'Принять', 'Receive'], ['Shartnomani bekor qilish', 'Расторгнуть договор', 'Cancel contract'], ['🖨 Toʻlov jadvali', '🖨 График платежей', '🖨 Payment schedule'],
  ['Qidirish: mijoz, №, telefon', 'Поиск: клиент, №, телефон', 'Search: client, №, phone'], ['Toʻlov usuli', 'Способ оплаты', 'Payment method'],
  // ombor
  ['Pozitsiyalar', 'Позиции', 'Items'], ['Oy kirimi', 'Приход за месяц', 'Monthly income'], ['Oy chiqimi (sarf)', 'Расход за месяц', 'Monthly usage'], ['Kam qolgan', 'Заканчивается', 'Low stock'],
  ['minimal qoldiqdan past', 'ниже минимального остатка', 'below minimum'], ['Qoldiqlar', 'Остатки', 'Stock'], ['Kirim / chiqim', 'Приход / расход', 'In / out'], ['Obyektlar boʻyicha sarf', 'Расход по объектам', 'Usage by project'],
  ['+ Kirim', '+ Приход', '+ Income'], ['− Chiqim (obyektga)', '− Расход (на объект)', '− Issue (to project)'], ['+ Material', '+ Материал', '+ Material'], ['Buyurtma kerak', 'Нужно заказать', 'Reorder'], ['Yetarli', 'Достаточно', 'In stock'],
  ['Taʼminotchi / Izoh', 'Поставщик / Комментарий', 'Supplier / Note'], ['Sarf yoʻq', 'Расхода нет', 'No usage'],
  // 3D, foydalanuvchilar, kirish
  ['Qavat kesimi:', 'Срез этажа:', 'Floor cut:'], ['Faqat boʻshlarni ajratish', 'Выделить только свободные', 'Highlight available only'], ['Batafsil / Bron', 'Подробнее / Бронь', 'Details / Book'],
  ['+ Foydalanuvchi', '+ Пользователь', '+ User'], ['Rollar va ruxsatlar', 'Роли и права', 'Roles and permissions'], ['Faoliyat jurnali (oxirgi 300)', 'Журнал активности (последние 300)', 'Activity log (last 300)'],
  ['Tizimga kirish', 'Вход в систему', 'Sign in'], ['Quruvchilar uchun umumiy yechim', 'Единое решение для застройщиков', 'All-in-one platform for developers'], ['Kirish', 'Войти', 'Sign in'],
  ['Joriy parol', 'Текущий пароль', 'Current password'], ['Yangi parol', 'Новый пароль', 'New password'], ['Takrorlang', 'Повторите', 'Repeat'],
];
const I18N = { ru: {}, en: {} };
for (const [uz, ru, en] of I18N_ROWS) { I18N.ru[uz] = ru; I18N.en[uz] = en; }
const MON = { uz: ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyun', 'Iyul', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'], ru: ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'], en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] };
const I18N_RULES = [
  [/^(\d+) ta toʻlov$/, { ru: '$1 платежей', en: '$1 payments' }], [/^(\d+) ta shartnoma$/, { ru: '$1 договоров', en: '$1 contracts' }],
  [/^→ (\d+) shartnoma$/, { ru: '→ $1 договоров', en: '→ $1 contracts' }], [/^(\d+) ta material kam$/, { ru: 'мало $1 материалов', en: '$1 items low' }],
  [/^qiymati (.+)$/, { ru: 'на $1', en: 'worth $1' }], [/^(\d+) kv\.$/, { ru: '$1 кв.', en: '$1 units' }], [/^(\d+) kun$/, { ru: '$1 дн.', en: '$1 d' }],
];
const T = k => {
  if (prefs.lang === 'uz') return k;
  const d = I18N[prefs.lang][k]; if (d) return d;
  const mi = MON.uz.indexOf(k); if (mi >= 0) return MON[prefs.lang][mi];
  const md = /^(Yan|Fev|Mar|Apr|May|Iyun|Iyul|Avg|Sen|Okt|Noy|Dek) (\d{4})$/.exec(k); if (md) return MON[prefs.lang][MON.uz.indexOf(md[1])] + ' ' + md[2];
  for (const [re, to] of I18N_RULES) if (re.test(k)) return k.replace(re, to[prefs.lang]);
  const c = /^(.+?)\s*:$/.exec(k); if (c && I18N[prefs.lang][c[1]]) return I18N[prefs.lang][c[1]] + ':';  // "Boʻsh:" kabi yorliqlar
  return k;
};
const ORIG = new WeakMap(), ORIG_ATTR = new WeakMap();
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'svg']);
function trText(n) {
  const p = n.parentNode; if (!p || SKIP.has(p.nodeName) || p.closest?.('[data-noi18n]')) return;
  const o = ORIG.has(n) ? ORIG.get(n) : n.nodeValue; const k = o.trim(); if (!k) return;
  const v = T(k); if (v === k && !ORIG.has(n)) return;
  if (!ORIG.has(n)) {
    ORIG.set(n, o);
    // qiymati yoʻq <option> matni qiymat boʻlib xizmat qiladi — tarjimadan oldin asl qiymatni mahkamlaymiz
    if (p.nodeName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', k);
  }
  const nv = v === k ? o : o.replace(k, v); if (n.nodeValue !== nv) n.nodeValue = nv;
}
function trAttrs(el) {
  for (const a of ['placeholder', 'title']) {
    if (!el.hasAttribute?.(a)) continue;
    let rec = ORIG_ATTR.get(el); const cur = el.getAttribute(a);
    const o = rec && a in rec && (rec[a].t === cur) ? rec[a].o : cur;
    const v = T(o.trim()); if (v === o.trim() && !(rec && a in rec)) continue;
    if (!rec) { rec = {}; ORIG_ATTR.set(el, rec); }
    rec[a] = { o, t: v }; if (cur !== v) el.setAttribute(a, v);
  }
}
function trTree(root) {
  if (root.nodeType === 3) return trText(root);
  if (root.nodeType !== 1 || SKIP.has(root.nodeName)) return;
  trAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? trText(n) : trAttrs(n);
}
new MutationObserver(ms => { if (prefs.lang === 'uz' && !document.documentElement.dataset.trd) return; for (const m of ms) m.addedNodes.forEach(trTree); })
  .observe(document.body, { childList: true, subtree: true });
function applyLang() {
  document.documentElement.lang = prefs.lang;
  if (prefs.lang !== 'uz') document.documentElement.dataset.trd = '1';
  trTree(document.body);
}

/* --- Profil va menyu --- */
const initials = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const avaHtml = (u, cls) => `<span class="${cls}">${u.photo ? `<img src="${esc(u.photo)}" alt="">` : esc(initials(u.name || u.login))}</span>`;
function renderMe() {
  if (!me) return;
  $('#meBox').innerHTML = `${avaHtml(me, 'me-ava')}<span class="me-txt"><b>${esc(me.name || me.login)}</b><small>${ROLE_NAMES[me.role] || me.role}${tenantInfo ? ' · ' + esc(tenantInfo.name) : ''}</small></span>`;
}
function loadImage(file) {
  return new Promise((res, rej) => {
    if (!/^image\//.test(file.type)) return rej(new Error('Faqat rasm fayli'));
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Rasm ochilmadi')); };
    img.src = url;
  });
}
// kvadrat qilib qirqib, 256×256 JPEG ga aylantiradi (~20–40 KB)
async function avatarData(file) {
  const img = await loadImage(file), s = Math.min(img.width, img.height), c = document.createElement('canvas');
  c.width = c.height = 256;
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256);
  return c.toDataURL('image/jpeg', 0.85);
}
async function bgData(file) {
  const img = await loadImage(file), k = Math.min(1, 1920 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

const SI = {
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2a10 10 0 0 0 0 20c.9 0 1.7-.8 1.7-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7h2A5.6 5.6 0 0 0 22 10.8C22 5.9 17.5 2 12 2z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><circle cx="12" cy="16" r="1"/>',
};

function openSettings(tab = 'profile') {
  // profil hali saqlanmagan boʻlsa, ism-familiyani toʻliq ismdan ajratib olamiz
  const nm = String(me.name || me.login).trim().split(/\s+/);
  const draft = me.first ? { first: me.first, last: me.last || '', photo: me.photo || '' } : { first: nm[0] || '', last: nm.slice(1).join(' '), photo: me.photo || '' };
  const m = openModal(`<button class="x" data-close>✕</button>
    <div class="set-wrap"><aside class="set-nav"><div class="set-title">Sozlamalar</div>
      <button data-t="profile">${SVG(SI.user, 17)}<span>Profil</span></button>
      <button data-t="look">${SVG(SI.palette, 17)}<span>Interfeys</span></button>
      <button data-t="security">${SVG(SI.lock, 17)}<span>Xavfsizlik</span></button></aside>
    <section class="set-body" id="setBody"></section></div>`, true);
  m.classList.add('set-modal');
  const body = $('#setBody', m);
  const show = t => {
    tab = t; $$('.set-nav button', m).forEach(b => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'profile') {
      body.innerHTML = `<h3>Profil</h3><p class="muted set-sub">Ismingiz va rasmingiz menyuda va hamkasblaringizga koʻrinadi.</p>
        <div class="prof-row"><label class="prof-ava" title="Rasm yuklash"><span id="pAva"></span><span class="prof-cam">${SVG(SI.camera, 15)}</span><input type="file" accept="image/*" id="pFile" hidden></label>
          <div><div class="prof-btns"><label class="btn sm">${SVG(SI.image, 14)} Rasm yuklash<input type="file" accept="image/*" id="pFile2" hidden></label>
          <button class="btn sm danger" id="pDel" type="button">${SVG(SI.trash, 14)} Rasmni oʻchirish</button></div>
          <div class="hint">JPG, PNG yoki WEBP. Rasm 256×256 ga kichraytiriladi.</div></div></div>
        <form class="form" id="pForm"><label>Ism<input name="first" maxlength="40" required value="${esc(draft.first)}"></label>
          <label>Familiya<input name="last" maxlength="40" value="${esc(draft.last)}"></label>
          <label>Login<input value="${esc(me.login)}" disabled></label><label>Rol<input value="${esc(T(ROLE_NAMES[me.role] || me.role))}" disabled></label></form>
        <div class="actions"><button class="btn primary" id="pSave">Saqlash</button></div>`;
      const paint = () => { $('#pAva', body).outerHTML = avaHtml({ ...me, photo: draft.photo, name: `${draft.first} ${draft.last}` }, 'prof-img" id="pAva'); $('#pDel', body).disabled = !draft.photo; };
      paint();
      const form = $('#pForm', body);
      form.oninput = () => { draft.first = form.first.value; draft.last = form.last.value; if (!draft.photo) paint(); };
      const pick = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { draft.photo = await avatarData(f); paint(); } catch (er) { toast(er.message); } };
      $('#pFile', body).onchange = pick; $('#pFile2', body).onchange = pick;
      $('#pDel', body).onclick = () => { draft.photo = ''; paint(); };
      const saveP = async () => {
        if (!draft.first.trim()) { toast(T('Ismni kiriting')); form.first.focus(); return; }
        const btn = $('#pSave', body); btn.disabled = true;
        try {
          const r = await api('/api/profile', { method: 'POST', body: JSON.stringify({ first: draft.first.trim(), last: draft.last.trim(), photo: draft.photo }) });
          me = r.user; staff = r.staff || staff; if (db) applyStaff(); renderMe(); toast(T('Profil saqlandi'));
        } catch (er) { toast(er.message); } finally { btn.disabled = false; }
      };
      $('#pSave', body).onclick = saveP; form.onsubmit = e => { e.preventDefault(); saveP(); };
    } else if (t === 'look') {
      const custom = localStorage.getItem(BGIMG_KEY);
      body.innerHTML = `<div class="ui-head"><span class="ui-ico">${SVG(SI.palette, 18)}</span><div><h3>Interfeys</h3><p class="muted">Til va koʻrinish rejimi</p></div></div>
        <div class="ui-cols">
          <div><div class="set-sec">Interfeys tili</div>
            <div class="pill-seg">${[['uz', 'Oʻzbekcha'], ['en', 'English'], ['ru', 'Русский']].map(([k, l]) => `<button class="${prefs.lang === k ? 'on' : ''}" data-lg="${k}" data-noi18n>${l}</button>`).join('')}</div></div>
          <div><div class="set-sec">Rejim</div>
            <div class="pill-seg">${[['light', 'Kunduzgi', SI.sun], ['dark', 'Tungi', SI.moon], ['auto', 'Tizim', SI.monitor]].map(([k, l, ic]) => `<button class="${prefs.theme === k ? 'on' : ''}" data-th="${k}">${SVG(ic, 15)} ${l}</button>`).join('')}</div></div>
        </div>
        <div class="set-sec">Fon</div>
        <div class="bg-tiles">${BGS.map(([k, l, css]) => `<button class="bgt ${prefs.bg === k ? 'on' : ''}" data-bg="${k}"><span class="bgt-sw" style="background-image:${css}"><i></i></span><span class="bgt-l">${l}</span></button>`).join('')}
          <label class="bgt ${prefs.bg === 'custom' ? 'on' : ''}" ${custom ? 'data-bg="custom"' : ''}><span class="bgt-sw ${custom ? '' : 'bgt-up'}" ${custom ? `style="background-image:url('${custom}')"` : ''}>${custom ? '<i></i>' : SVG(SI.image, 22)}</span>
            <span class="bgt-l">Mening rasmim</span><input type="file" accept="image/*" id="bgFile" hidden></label></div>
        ${custom ? `<button class="btn sm ghost" id="bgDel" style="margin-top:10px">${SVG(SI.trash, 14)} Rasmni oʻchirish</button>` : ''}`;
      $$('[data-th]', body).forEach(b => b.onclick = () => { prefs.theme = b.dataset.th; savePrefs(); applyTheme(); show('look'); });
      $$('[data-lg]', body).forEach(b => b.onclick = () => { if (prefs.lang === b.dataset.lg) return; prefs.lang = b.dataset.lg; savePrefs(); applyLang(); show('look'); });
      $$('button[data-bg]', body).forEach(b => b.onclick = () => { prefs.bg = b.dataset.bg; savePrefs(); applyBg(); show('look'); });
      const up = $('label.bgt', body);
      // oʻz rasmi bor boʻlsa, bosilganda avval uni tanlaydi; qayta bosilsa yangi rasm soʻraydi
      if (custom) up.onclick = e => { if (prefs.bg !== 'custom') { e.preventDefault(); prefs.bg = 'custom'; savePrefs(); applyBg(); show('look'); } };
      $('#bgFile', body).onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        try { const d = await bgData(f); localStorage.setItem(BGIMG_KEY, d); prefs.bg = 'custom'; savePrefs(); applyBg(); show('look'); }
        catch (er) { toast(/quota/i.test(er.name + er.message) ? 'Rasm juda katta, kichikroq rasm tanlang' : er.message); }
      };
      const del = $('#bgDel', body);
      if (del) { del.onclick = () => { localStorage.removeItem(BGIMG_KEY); if (prefs.bg === 'custom') prefs.bg = 'none'; savePrefs(); applyBg(); show('look'); }; }
    } else if (t === 'security') {
      body.innerHTML = `<h3>Parolni oʻzgartirish</h3><p class="muted set-sub">Yangi parol kamida 6 belgidan iborat boʻlsin.</p>
        <form class="form" id="pwForm"><label class="full">Joriy parol<input name="old" type="password" required autocomplete="current-password"></label>
          <label>Yangi parol<input name="new" type="password" required minlength="6" autocomplete="new-password"></label>
          <label>Takrorlang<input name="new2" type="password" required minlength="6" autocomplete="new-password"></label>
          <div class="actions" style="grid-column:1/-1;margin:0"><button class="btn primary" id="pwSave">Parolni saqlash</button></div></form>`;
      const f = $('#pwForm', body);
      f.onsubmit = async e => {
        e.preventDefault();
        if (f.new.value !== f.new2.value) { toast(T('Parollar mos emas')); f.new2.focus(); return; }
        const btn = $('#pwSave', body); btn.disabled = true;
        try { await api('/api/password', { method: 'POST', body: JSON.stringify({ old: f.old.value, new: f.new.value }) }); f.reset(); toast(T('Parol oʻzgartirildi')); }
        catch (er) { toast(er.message); } finally { btn.disabled = false; }
      };
    } else {
      body.innerHTML = `<h3>Til</h3><p class="muted set-sub">Interfeys tili</p>
        <div class="lang-list">${LANGS.map(([k, l, sub]) => `<button class="lango ${prefs.lang === k ? 'on' : ''}" data-lg="${k}" data-noi18n><span class="lcode">${k.toUpperCase()}</span><span class="lname"><b>${l}</b><small>${sub}</small></span><span class="lchk">${SVG(SI.check, 16)}</span></button>`).join('')}</div>`;
      $$('[data-lg]', body).forEach(b => b.onclick = () => { if (prefs.lang === b.dataset.lg) return; prefs.lang = b.dataset.lg; savePrefs(); applyLang(); show('lang'); });
    }
  };
  $$('.set-nav button', m).forEach(b => b.onclick = () => show(b.dataset.t));
  show(tab);
}
applyTheme(); applyBg();

/* ================= INTEGRATSIYALAR (mijoz administratori) =================
   Ulanish maʼlumotlari "integrations" boʻlimida saqlanadi — uni server faqat administratorga beradi. */
const INT_LOGO = {
  telegram: '<span class="int-logo" style="background:#2aabee"><svg viewBox="0 0 24 24" fill="#fff"><path d="M21.5 4.3 2.9 11.5c-1.3.5-1.3 1.2-.2 1.5l4.8 1.5 1.8 5.6c.2.6.4.8.8.8.4 0 .6-.2.9-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.9-1.3-1.5zM8.8 14.1l9.6-6.1c.5-.3.9-.1.5.2l-8 7.3-.3 3.4z"/></svg></span>',
  instagram: '<span class="int-logo" style="background:radial-gradient(circle at 30% 110%,#fdf497 0,#fd5949 45%,#d6249f 60%,#285aeb 90%)"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".9" fill="#fff" stroke="none"/></svg></span>',
  facebook: '<span class="int-logo" style="background:#1877f2"><svg viewBox="0 0 24 24" fill="#fff"><path d="M13.5 21v-7.5h2.6l.4-3.1h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.2a21 21 0 0 0-2.3-.1c-2.3 0-3.9 1.4-3.9 4v2.3H7.8v3.1h2.6V21z"/></svg></span>',
  onlinepbx: '<span class="int-logo" style="background:#111;box-shadow:inset 0 0 0 3px #22c55e"><b style="color:#fff;font-size:11px;letter-spacing:-.02em">pbx</b></span>',
  eskiz: '<span class="int-logo" style="background:linear-gradient(135deg,#7c3aed,#c026d3)"><b style="color:#fff;background:#ec4899;border-radius:50%;width:22px;height:22px;display:grid;place-items:center;font-size:13px">e</b></span>',
};
const INTEGRATIONS = [
  { key: 'telegram', group: 'msg', name: 'Telegram', desc: 'Shaxsiy chatlar Inboxʼga keladi', maker: 'Telegram',
    help: 'Telegramʼda <b>@BotFather</b> ga <code>/newbot</code> yozing, bot yarating va bergan tokenni shu yerga qoʻying. Mijozlar botga yozganda xabar lid sifatida CRMʼga tushadi.',
    fields: [{ name: 'botToken', label: 'Bot token', secret: true, required: true, ph: '123456789:AA…' }, { name: 'botName', label: 'Bot nomi (@username)', ph: '@kompaniya_bot' }] },
  { key: 'instagram', group: 'msg', name: 'Instagram', desc: 'Direct xabarlari va izohlar Inboxʼga keladi', maker: 'Meta',
    help: 'Instagram akkaunt <b>Professional (Business)</b> boʻlishi va Facebook sahifaga ulangan boʻlishi kerak. Maʼlumotlar Meta Business Suite → Sozlamalar boʻlimida.',
    fields: [{ name: 'accountId', label: 'Instagram Business akkaunt ID', required: true, ph: '1784…' }, { name: 'pageToken', label: 'Sahifa access token', secret: true, required: true, ph: 'EAAG…' }] },
  { key: 'facebook', group: 'msg', name: 'Facebook', desc: 'Target formalaridan lidlar Inboxʼga keladi', maker: 'Meta',
    help: 'Facebook reklamadagi <b>Lead Ads</b> formalari toʻldirilganda mijoz avtomatik lid boʻlib tushadi. Sahifa ID va tokenni Meta Business Suite dan oling.',
    fields: [{ name: 'pageId', label: 'Facebook sahifa ID', required: true, ph: '1029…' }, { name: 'pageToken', label: 'Sahifa access token', secret: true, required: true, ph: 'EAAG…' }, { name: 'formIds', label: 'Lid forma ID lari (vergul bilan, ixtiyoriy)', ph: 'boʻsh — barcha formalar' }] },
  { key: 'onlinepbx', group: 'tel', name: 'onlinePBX', desc: 'Telefoniya', maker: 'onlinePBX',
    help: 'Kiruvchi qoʻngʻiroqlar lid kartasiga yoziladi, menejer CRMʼdan bir bosishda qoʻngʻiroq qiladi. Domen va API kalit onlinePBX kabinetida: Sozlamalar → API.',
    fields: [{ name: 'domain', label: 'Domen', required: true, ph: 'kompaniya.onpbx.ru' }, { name: 'apiKey', label: 'API kalit', secret: true, required: true }] },
  { key: 'eskiz', group: 'tel', name: 'SMS Eskiz.uz', desc: 'SMS xabarnomalar', maker: 'Eskiz.uz',
    help: 'Toʻlov eslatmalari, bron tasdigʻi va boshqa SMSʼlar Eskiz orqali yuboriladi. Maʼlumotlar my.eskiz.uz kabinetida.',
    fields: [{ name: 'email', label: 'Eskiz email', required: true, ph: 'info@kompaniya.uz' }, { name: 'secret', label: 'Secret key', secret: true, required: true }, { name: 'sender', label: 'Yuboruvchi nomi', ph: '4546' }] },
];
const intState = key => db.integrations.find(x => x.key === key) || null;
const intBadge = st => st?.enabled ? '<span class="badge b-free">Ulangan</span>' : '<span class="badge int-off">Ulanmagan</span>';
function renderIntegrations() {
  const card = d => { const st = intState(d.key); return `<button class="int-card" data-int="${d.key}">${INT_LOGO[d.key]}
      <span class="int-txt"><b>${d.name}</b><small>${esc(d.desc)}</small></span>${st?.enabled && d.key !== 'telegram' ? '<span class="int-dot" title="Ulangan"></span>' : ''}<span class="int-chev">›</span></button>`; };
  const row = d => { const st = intState(d.key); return `<div class="int-row">${INT_LOGO[d.key]}
      <span class="int-txt"><b>${d.name}</b><small>${esc(d.desc)}</small></span><span class="sp"></span>
      ${intBadge(st)}<span class="muted int-maker">Ishlab chiqaruvchi: ${esc(d.maker)}</span>
      <button class="btn sm" data-int="${d.key}">${st?.enabled ? 'Sozlash' : 'Ulash'}</button></div>`; };
  VIEW.innerHTML = `
  <div class="readonly-note">Ulanish maʼlumotlari (tokenlar, kalitlar) faqat administratorga koʻrinadi. Hozir ular xavfsiz saqlanadi; xabar va lidlarni avtomatik qabul qilish keyingi bosqichda shu sozlamalar asosida yoqiladi.</div>
  <h3 class="int-h">Messenjerlar va ijtimoiy tarmoqlar</h3>
  <div class="int-grid">${INTEGRATIONS.filter(d => d.group === 'msg').map(card).join('')}</div>
  <h3 class="int-h">Telefoniya va SMS</h3>
  <div class="int-list">${INTEGRATIONS.filter(d => d.group === 'tel').map(row).join('')}</div>`;
  $$('[data-int]').forEach(b => b.onclick = () => openIntegration(INTEGRATIONS.find(d => d.key === b.dataset.int)));
}
/* --- Integratsiya oynalari (Ilm Town uslubi) --- */
const INT_INFO = {
  onlinepbx: { site: 'https://onlinepbx.ru', about: 'IP-telefoniya: qoʻngʻiroqlar toʻgʻridan-toʻgʻri CRM ichidan, yozuvlari mijoz kartochkasida.',
    features: ['Mijozga bir bosishda CRMʼdan qoʻngʻiroq qilish', 'Kiruvchi qoʻngʻiroqda mijoz ismi chiqadi va kartochkasiga oʻtish mumkin', 'Yangi raqamdan qoʻngʻiroq — lid avtomatik yaratiladi, oʻtkazib yuborilganda — vazifa', 'Qoʻngʻiroqlar tarixi va yozuvlarini tinglash', 'Qoʻngʻiroq menejerga (masʼulga) yoʻnaltiriladi'],
    perms: ['Qoʻngʻiroqlar tarixini oʻqish', 'Qoʻngʻiroq yozuvlarini tinglash', 'Raqam terish (SIP)', 'Webhook orqali qoʻngʻiroq hodisalarini qabul qilish'],
    status: st => [`Domen: ${esc(st.domain || '—')}`, 'Webhook — qoʻngʻiroqlar CRMʼga yoziladi', 'API kalit — qoʻngʻiroq yozuvlarini tinglash', 'SIP — CRMʼdan bir bosishda qoʻngʻiroq'] },
  eskiz: { site: 'https://eskiz.uz', about: 'Oʻzbekiston raqamlariga SMS: kartochkadan, shablon boʻyicha yoki voronka bosqichida avtomatik.',
    features: ['SMSʼni toʻgʻridan-toʻgʻri lid yoki mijoz kartochkasidan yuborish', 'SMS shablonlari (ism, obyekt, sana kabi maydonlar bilan)', 'Voronka bosqichiga oʻtganda avtomatik SMS', 'Toʻlov muddati yaqinlashganda eslatma', '+998 kodi avtomatik qoʻshiladi', 'Yuborish holati kartochkada koʻrinadi'],
    perms: ['SMS yuborish', 'Balansni koʻrish', 'Yuborish holatini tekshirish'],
    status: st => [`Akkaunt: ${esc(st.email || '—')}`, `Yuboruvchi nomi: ${esc(st.sender || '4546')}`, 'Secret key — saqlangan'] },
};
const intSave = (key, patch) => {
  const cur = intState(key) || { key };
  db.integrations = [...db.integrations.filter(x => x.key !== key), { ...cur, ...patch, key, updatedAt: today(), by: me?.name || '' }];
  save();
};
const intRemove = key => { db.integrations = db.integrations.filter(x => x.key !== key); save(); };
const CHK = '<svg viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
const checkList = arr => `<ul class="imod-checks">${arr.map(x => `<li>${CHK}<span>${x}</span></li>`).join('')}</ul>`;
// Kichik ichki forma (maxfiy maydonlar boʻsh qoldirilsa — eskisi saqlanadi)
function intForm(d, st, onDone, submit = 'Ulash') {
  const fs = d.fields.map(f => `<label class="${f.secret ? '' : ''}">${esc(f.label)}${f.secret && st?.[f.name] ? ` <small class="muted">(saqlangan •••• ${esc(String(st[f.name]).slice(-4))})</small>` : ''}
    <input name="${f.name}" type="${f.secret ? 'password' : 'text'}" placeholder="${esc(f.ph || '')}" value="${f.secret ? '' : esc(st?.[f.name] || '')}" ${f.required && !(f.secret && st?.[f.name]) ? 'required' : ''} autocomplete="off"></label>`).join('');
  return { html: `<form class="form imod-form" id="intF" style="grid-template-columns:1fr">${fs}<div class="hint">${d.help}</div><div><button class="btn primary">${submit}</button></div></form>`,
    bind: root => { const f = $('#intF', root); f.onsubmit = e => { e.preventDefault(); const v = {}; for (const fd of d.fields) { v[fd.name] = f.elements[fd.name].value.trim(); if (fd.secret && !v[fd.name] && st?.[fd.name]) v[fd.name] = st[fd.name]; }
      intSave(d.key, { ...v, enabled: true, connectedAt: st?.connectedAt || today() }); toast(`${d.name} ulandi`); onDone(); }; } };
}
function openIntegration(d) {
  const m = openModal(`<button class="x" data-close>✕</button><h3>${d.name}</h3><div id="imod"></div>
    <div class="actions"><button class="btn" data-close>Yopish</button></div>`, d.key === 'facebook' || d.key === 'instagram');
  m.classList.add('imod-modal');
  if (d.key === 'facebook') m.classList.add('fb-wide');
  const box = $('#imod', m);
  let tab = 'about';
  const left = st => `<aside class="imod-left">${INT_LOGO[d.key].replace('int-logo', 'int-logo int-logo-lg')}
      <div><b>${d.name}</b><small>Ishlab chiqaruvchi: ${esc(d.maker)}</small></div>
      ${intBadge(st)}
      ${INT_INFO[d.key] ? `<a class="btn sm" href="${INT_INFO[d.key].site}" target="_blank" rel="noopener">◎ Texnik yordam</a>` : ''}
      ${st?.enabled ? '<button class="btn sm" data-off>Uzish</button>' : ''}</aside>`;
  const draw = () => {
    const st = intState(d.key);
    rerenderBg();
    if (d.key === 'telegram') {
      // Ilm Town TelegramSection.tsx bilan bir xil: QR yoki telefon → kod → (2FA parol)
      m.classList.add('tg-modal');
      box.innerHTML = `<div class="tg-hero"><span class="tg-big">${LI.send(52)}</span><p>${esc(d.desc)}</p></div>
        <p class="tg-text">Shaxsiy Telegram akkauntingizni ulang — mijozlar yozgan xabarlar Inboxʼda chiqadi, javobingiz shu akkauntdan ketadi</p>
        <div id="tgBody"></div>`;
      tgRender($('#tgBody', box), d);
    } else if (d.key === 'instagram') {
      box.innerHTML = `<div class="imod-split">${left(st)}<section class="imod-right">
        <h4>Akkauntingiz</h4><p class="muted">Instagram Facebook akkaunt orqali yoki token bilan ulanadi. Akkauntni almashtirish uchun “Chiqish”ni bosing.</p>
        ${st?.enabled ? `<div class="imod-acc"><span class="imod-ava">${esc((st.username || 'I').replace('@', '').slice(0, 1).toUpperCase())}</span><b>${esc(st.username || 'Instagram akkaunt')}</b><button class="linkbtn danger" data-off>⎋ Chiqish</button></div>`
          : `<button class="btn fb-btn" data-fb-login>${LI.facebook(15)} Facebook orqali kirish</button><div id="igForm"></div>`}
        <h4>Instagram orqali lid olish vositalari</h4><p class="muted">Instagram xabarlari va izohlari Inboxʼga tushadi, javob CRMʼdan ketadi.</p>
        <h5>Direct & Stories</h5><p class="muted">Mijozlar bilan chat orqali yozishing</p>
        ${st?.enabled ? `<div class="imod-item">◎ <b>${esc(st.username || 'akkaunt')}</b> <button class="icon-del" data-off title="Uzish">🗑</button></div>` : ''}
        <details class="imod-det" ${st?.greeting ? 'open' : ''}><summary>Salomlashish xabarlari</summary><textarea id="igGreet" rows="2" placeholder="Assalomu alaykum! Qaysi xonadon qiziqtiradi?">${esc(st?.greeting || '')}</textarea><button class="btn sm" id="igGreetSave">Saqlash</button></details>
        <h5>Izohlar</h5><p class="muted">Instagram izohlaridan lid oling va CRMʼdan javob bering</p>
        <label class="switch-row"><input type="checkbox" id="igCom" ${st?.comments ? 'checked' : ''} ${st?.enabled ? '' : 'disabled'}><span class="switch"></span><span>Izohlarni Inboxʼga olish</span></label>
      </section></div>`;
      const igFields = { ...d, fields: [{ name: 'username', label: 'Instagram username', ph: '@kompaniya', required: true }, ...d.fields] };
      // Meta ilovasi tasdiqlanguncha "Facebook orqali kirish" akkaunt maʼlumotlari formasini ochadi
      $('[data-fb-login]', box) && ($('[data-fb-login]', box).onclick = () => { const f = intForm({ ...igFields, help: 'Meta ilovasi tasdiqlangach bu tugma bir bosishda Facebook orqali kiradi. Hozircha akkaunt maʼlumotlari bilan ulang.' }, st, draw, 'Ulash'); $('#igForm', box).innerHTML = f.html; f.bind($('#igForm', box)); });
      $('#igGreetSave', box).onclick = () => { intSave(d.key, { greeting: $('#igGreet', box).value.trim() }); toast('Salomlashish xabari saqlandi'); };
      $('#igCom', box).onchange = e => { intSave(d.key, { comments: e.target.checked }); };
    } else if (d.key === 'facebook') {
      // Ilm Town FacebookIntegration.tsx bilan bir xil tuzilma: chapda integratsiya, oʻngda vositalar
      const live = !!st?.enabled;
      const forms = st?.forms || [];
      const FB_SHOWN = 4;
      const shown = fbShowAll ? forms : forms.slice(0, FB_SHOWN);
      const hidden = forms.length - FB_SHOWN;
      const pic = (size) => `<span class="fb-pic" style="width:${size}px;height:${size}px">${LI.facebook(size * 0.45)}</span>`;
      box.innerHTML = `<div class="fbi">
        <aside class="fbi-left"><div class="fbi-brand"><span class="fbi-logo">${LI.facebook(24)}</span><div><b>Facebook</b><small>Ishlab chiqaruvchi: Brickly</small></div></div>
          ${live ? '<div><button class="btn sm" data-fbout>Uzish</button></div>' : ''}</aside>
        <div class="fbi-main">
          <div><h3 class="fbi-h">Facebook orqali lid olish vositalari</h3><p class="fbi-sub">Facebook vositalari orqali lidlarni olish va ular bilan ishlashni osonlashtiring: formalar, reklama va boshqalar.</p></div>
          ${live ? `<div class="fbi-acc">${pic(36)}<b>${esc(st.userName || st.pageName || 'Facebook')}</b><button class="fbi-out" data-fbout>${LI.logout(15)} Chiqish</button></div>`
            : `<div><button class="btn fb-btn" id="fbSignIn">${LI.facebook(15)} Facebook bilan kirish</button></div><div id="fbConnect"></div>`}
          <div class="fbi-tiles">
            <div class="fbi-tile"><span class="fbi-ic">${LI.msg(30)}</span><b>Messenger</b><p>Mijozlar bilan chat orqali yozishing</p></div>
            <div class="fbi-tile"><span class="fbi-ic">${LI.file(30)}</span><b>Facebook forma</b><p>Lidlarni Facebook formasi orqali oling</p>
              ${live ? `<div class="fbi-body"><button class="fbi-add" id="fbAddForm"><span>${LI.plus(14)}</span> Forma qoʻshish</button>
                ${forms.length ? `<div class="fbi-forms"><div class="fbi-forms-h"><span>${esc(st.pageName || 'Ulangan formalar')}</span><span class="fbi-count">${forms.length}</span></div>
                  <div class="${fbShowAll && forms.length > 8 ? 'fbi-scroll' : ''}">${shown.map(f => `<div class="fbi-form"><button class="fbi-fname" data-openform="${esc(f.id)}" title="${esc(f.name)}">${esc(f.name)}</button><button class="fbi-del" data-delform="${esc(f.id)}" title="Formani oʻchirish">${LI.trash(14)}</button></div>`).join('')}</div>
                  ${hidden > 0 ? `<button class="fbi-more" id="fbMore">${fbShowAll ? LI.up(14) : LI.down(14)} ${fbShowAll ? 'Yigʻish' : `Yana ${hidden} ta koʻrsatish`}</button>` : ''}</div>` : ''}</div>` : ''}</div>
            <div class="fbi-tile"><span class="fbi-ic">${LI.mega(30)}</span><b>Facebook reklama</b><p>Reklama akkauntini ulang va kampaniyalarni kuzating</p>
              ${live ? `<div class="fbi-body"><div class="fbi-adrow"><button class="fbi-adbtn" id="fbAdAcc" title="Reklama akkaunti">${pic(24)}<span><b>${esc(st.userName || st.pageName || 'Facebook')}</b><small>${esc(st.adAccount || 'Kampaniyalar')}</small></span></button><button class="fbi-del" data-fbout title="Chiqish">${LI.logout(14)}</button></div></div>` : ''}</div>
            <div class="fbi-tile"><span class="fbi-ic">${LI.msgs(30)}</span><b>Izohlar</b><p>Facebook izohlaridan lid oling va CRMʼdan javob bering</p></div>
          </div>
        </div></div>`;
      $$('[data-fbout]', box).forEach(b => b.onclick = () => { if (!confirm('Facebook akkauntdan chiqasizmi? Formalardan lidlar kelmay qoladi.')) return; intRemove(d.key); toast('Facebook uzildi'); draw(); });
      $('#fbSignIn', box) && ($('#fbSignIn', box).onclick = () => {
        const fbF = { ...d, help: 'Meta ilovasi tasdiqlangach “Facebook bilan kirish” bir bosishda ishlaydi. Hozircha sahifa maʼlumotlari bilan ulang (Meta Business Suite → Sozlamalar).',
          fields: [{ name: 'userName', label: 'Akkaunt nomi', ph: 'Ism Familiya', required: true }, { name: 'pageName', label: 'Sahifa nomi', ph: 'Kompaniya', required: true }, ...d.fields.filter(f => f.name !== 'formIds')] };
        const f = intForm(fbF, st, draw, 'Ulash'); $('#fbConnect', box).innerHTML = f.html; f.bind($('#fbConnect', box));
      });
      $('#fbMore', box) && ($('#fbMore', box).onclick = () => { fbShowAll = !fbShowAll; draw(); });
      $$('[data-delform]', box).forEach(b => b.onclick = () => { const f = forms.find(x => x.id === b.dataset.delform); if (!f || !confirm(`"${f.name}" formasini oʻchirasizmi? Undan lidlar kelmay qoladi.`)) return; intSave(d.key, { forms: forms.filter(x => x.id !== f.id) }); draw(); });
      $$('[data-openform]', box).forEach(b => b.onclick = () => openFbForm(d, b.dataset.openform));
      $('#fbAddForm', box) && ($('#fbAddForm', box).onclick = () => formModal('Forma qoʻshish', [
        { name: 'name', label: 'Forma nomi (Meta Lead Ads dagi nomi)', required: true, full: true },
        { name: 'id', label: 'Forma ID', required: true, full: true },
      ], v => { if (forms.some(x => x.id === v.id)) { toast('Bu forma allaqachon qoʻshilgan'); return false; } intSave(d.key, { forms: [...forms, { id: v.id, name: v.name, tags: [], stage: 'new', map: {} }] }); setTimeout(() => openFbForm(d, v.id), 0); }, { submit: 'Qoʻshish' }));
      $('#fbAdAcc', box) && ($('#fbAdAcc', box).onclick = () => formModal('Facebook reklama · akkaunt', [{ name: 'adAccount', label: 'Reklama akkaunti nomi (act_…)', value: st.adAccount || '', full: true }],
        v => { intSave(d.key, { adAccount: v.adAccount }); setTimeout(() => openIntegration(d), 0); }));
    } else {
      const info = INT_INFO[d.key];
      box.innerHTML = `<div class="imod-split">${left(st)}<section class="imod-right">
        <div class="imod-tabs">${[['about', 'Tavsif'], ['connect', 'Ulash'], ['perms', 'Berilgan ruxsatlar']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
        <div id="imTab"></div></section></div>`;
      const tb = $('#imTab', box);
      if (tab === 'about') tb.innerHTML = `<p class="imod-text">${info.about}</p>${checkList(info.features)}`;
      else if (tab === 'perms') tb.innerHTML = checkList(info.perms);
      else if (st?.enabled) { tb.innerHTML = `${checkList(info.status(st))}<p class="hint">Kalitlar faqat administratorga ochiq va bu yerda koʻrsatilmaydi.</p><button class="btn sm" id="imEdit">Sozlamalarni oʻzgartirish</button>`; $('#imEdit', tb).onclick = () => { const f = intForm(d, st, draw, 'Saqlash'); tb.innerHTML = f.html; f.bind(tb); }; }
      else { const f = intForm(d, st, () => { tab = 'connect'; draw(); }); tb.innerHTML = f.html; f.bind(tb); }
      $$('[data-tab]', box).forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
    }
    $$('[data-off]', box).forEach(b => b.onclick = () => { if (!confirm(`${d.name} uzilsinmi? Saqlangan kalitlar oʻchiriladi.`)) return; intRemove(d.key); toast(`${d.name} uzildi`); draw(); });
  };
  const rerenderBg = () => { if (location.hash.startsWith('#/integrations')) { const keep = $('#modal').innerHTML; void keep; renderIntegrationsQuiet(); } };
  draw();
}
// Lucide uslubidagi ikonkalar (Ilm Town bilan bir xil)
const lic = (size, body, fill) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill || 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const LI = {
  facebook: s => lic(s, '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>'),
  msg: s => lic(s, '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>'),
  file: s => lic(s, '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>'),
  mega: s => lic(s, '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>'),
  msgs: s => lic(s, '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>'),
  logout: s => lic(s, '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>'),
  plus: s => lic(s, '<path d="M5 12h14M12 5v14"/>'),
  trash: s => lic(s, '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>'),
  down: s => lic(s, '<path d="m6 9 6 6 6-6"/>'),
  up: s => lic(s, '<path d="m18 15-6-6-6 6"/>'),
  link: s => lic(s, '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
  send: s => lic(s, '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>'),
};
let fbShowAll = false;
// Telegram ulash oqimi (TelegramSection.tsx): holatlar — null (boshlanish), 'qr', 'code', 'password', 'active'
const QR_ICON = s => lic(s, '<rect x="3" y="3" width="5" height="5" rx="1"/><rect x="16" y="3" width="5" height="5" rx="1"/><rect x="3" y="16" width="5" height="5" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3M21 21v.01M12 7v3a2 2 0 0 1-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1"/>');
const PHONE_ICON = s => lic(s, '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>');
const SPIN = s => `<span class="spin">${lic(s, '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>')}</span>`;
async function tgApi(body) {
  try { return await api('/api/telegram/auth', body ? { method: 'POST', body: JSON.stringify(body) } : {}); }
  catch (e) { return { error: e.status === 404 ? 'Server sozlanmagan (TELEGRAM_API_ID / API_HASH)' : e.message }; }
}
async function tgRender(el, d) {
  const s = { acc: null, usePhone: false, busy: false, error: '', qr: '', via: '', canResend: false, ready: true, loaded: false, phone: '+998' };
  let poll = null;
  const load = async () => { const r = await tgApi(); s.ready = r.configured !== false && !r.error; if (r.error && !s.error) s.error = r.error; s.acc = r.account || null; s.loaded = true; };
  const step = async body => { s.busy = true; s.error = ''; draw(); const r = await tgApi(body); s.busy = false; if (r.error) { s.error = r.error; return draw(); } if (r.qr) s.qr = r.qr; if (r.via) { s.via = r.via; s.canResend = !!r.canResend; } await load(); draw(); };
  const draw = () => {
    if (!el.isConnected) { clearInterval(poll); return; }
    const st = s.acc?.status;
    clearInterval(poll); poll = null;
    if (!s.loaded) el.innerHTML = SPIN(18);
    else if (!s.ready && !s.usePhone && !st && s.error && s.error.includes('TELEGRAM_API_ID') && false) el.innerHTML = `<p class="tg-muted">Server sozlanmagan (TELEGRAM_API_ID / API_HASH)</p>`;
    else if (st === 'active') {
      el.innerHTML = `<div class="tg-active"><div><div class="tg-name">${CHK} ${esc(s.acc.name || '')} ${s.acc.username ? `<span class="tg-muted">@${esc(s.acc.username)}</span>` : ''}</div>
        <div class="tg-muted tg-small">${esc(s.acc.phone || '')}</div></div><button class="btn sm" id="tgOut">${LI.logout(14)} Uzish</button></div>`;
      $('#tgOut', el).onclick = () => confirm('Telegram akkauntni uzasizmi?') && step({ step: 'logout' });
    } else if (st === 'qr') {
      el.innerHTML = `<div class="tg-qr"><div class="tg-qrbox">${s.qr || SPIN(20)}</div><div class="tg-qrtxt"><b>Telefoningizdagi Telegram bilan skanerlang</b>
        <ol><li>Telegramʼni oching → Sozlamalar</li><li>Qurilmalar → Kompyuterni ulash (Link Desktop Device)</li><li>Kamerani shu QR kodga qarating</li></ol>
        <div class="tg-muted tg-small">${SPIN(12)} Skanerlanishini kutyapmiz…</div>${s.error ? `<div class="tg-err">${esc(s.error)}</div>` : ''}
        <div class="imod-btns"><button class="btn sm" id="tgToPhone">${PHONE_ICON(13)} Telefon raqam orqali kirish</button><button class="btn sm" id="tgCancel">Bekor qilish</button></div></div></div>`;
      $('#tgToPhone', el).onclick = () => { s.qr = ''; s.usePhone = true; step({ step: 'cancel' }); };
      $('#tgCancel', el).onclick = () => { s.qr = ''; s.usePhone = false; step({ step: 'cancel' }); };
      poll = setInterval(async () => { const r = await tgApi({ step: 'qr_poll' }); if (r.error) { s.error = r.error; return; } if (r.qr) { s.qr = r.qr; const b = $('.tg-qrbox', el); if (b) b.innerHTML = r.qr; } if (r.next && r.next !== 'qr') { s.qr = ''; await load(); draw(); } }, 3000);
    } else if (!st && !s.usePhone) {
      el.innerHTML = `<div class="imod-btns"><button class="btn primary" id="tgQr" ${s.busy ? 'disabled' : ''}>${s.busy ? SPIN(14) : QR_ICON(15)} QR kod bilan ulash</button>
        <button class="btn" id="tgPhone" ${s.busy ? 'disabled' : ''}>${PHONE_ICON(14)} Telefon raqam orqali</button></div>${s.error ? `<div class="tg-err">${esc(s.error)}</div>` : ''}`;
      $('#tgQr', el).onclick = () => step({ step: 'qr' });
      $('#tgPhone', el).onclick = () => { s.usePhone = true; s.error = ''; draw(); };
    } else {
      const via = { sms: 'Kod SMS orqali yuborildi', call: 'Telegram qoʻngʻiroq qiladi — kodni aytadi yoki raqamning oxirgi xonalari kod boʻladi', email: 'Kod Telegramʼga bogʻlangan elektron pochtangizga yuborildi' }[s.via]
        || 'Kod SMS emas — Telegram ilovasiga, rasmiy “Telegram” chatiga keladi (shu raqam ochiq turgan telefon yoki kompyuterda)';
      el.innerHTML = `<form class="tg-form" id="tgF">
        ${!st ? `<label><span class="label">Telefon raqam</span><input name="phone" inputmode="tel" autocomplete="tel" value="${esc(s.phone)}" placeholder="+998 90 123 45 67"></label>` : ''}
        ${st === 'code' ? `<label><span class="label">Telegramʼga kelgan kod (${esc(s.acc?.phone || '')})</span><input name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="12345" style="letter-spacing:.3em" autofocus>
          <span class="tg-muted tg-small">${via}</span>${s.canResend ? '<button type="button" class="fbi-link" id="tgResend">Kod kelmadimi? Boshqa usulda yuborish (SMS / qoʻngʻiroq)</button>' : ''}</label>` : ''}
        ${st === 'password' ? '<label><span class="label">Ikki bosqichli tekshiruv paroli</span><input name="password" type="password" autocomplete="current-password" autofocus></label>' : ''}
        ${s.error ? `<div class="tg-err">${esc(s.error)}</div>` : ''}
        <div class="imod-btns"><button class="btn primary" ${s.busy ? 'disabled' : ''}>${s.busy ? SPIN(14) : ''} ${!st ? 'Kod yuborish' : st === 'code' ? 'Tasdiqlash' : 'Kirish'}</button><button class="btn" type="button" id="tgBack" ${s.busy ? 'disabled' : ''}>Bekor qilish</button></div>
        <p class="tg-muted tg-small">Faqat shaxsiy chatlar olinadi (guruh va kanallar emas). Sessiya shifrlangan holda saqlanadi; Telegram → Qurilmalar boʻlimidan istalgan payt uzishingiz mumkin.</p></form>`;
      const f = $('#tgF', el);
      f.onsubmit = e => { e.preventDefault(); if (!st) { s.phone = f.phone.value.trim(); step({ step: 'phone', phone: s.phone }); } else if (st === 'code') step({ step: 'code', code: f.code.value.trim() }); else step({ step: 'password', password: f.password.value }); };
      $('#tgBack', el).onclick = () => { s.usePhone = false; s.error = ''; step({ step: 'cancel' }); };
      $('#tgResend', el) && ($('#tgResend', el).onclick = () => step({ step: 'resend' }));
    }
  };
  draw(); await load(); s.error = ''; draw();
}
// Bitta Facebook forma: "Maydonlar mosligi" va "Forma sozlamalari" (Ilm Town FormModal bilan bir xil)
const FB_QUESTIONS = [['full_name', 'Toʻliq ism'], ['phone_number', 'Telefon raqam'], ['email', 'Email'], ['city', 'Shahar'], ['custom_rooms', 'Nechi xonali kvartira kerak?'], ['custom_budget', 'Byudjet']];
const FB_TARGETS = [['', 'Yozilmasin'], ['name', 'Ism'], ['phone', 'Telefon'], ['interest', 'Qiziqish'], ['budget', 'Byudjet ($)'], ['note', 'Izoh']];
const FB_DEFAULT_MAP = { full_name: 'name', phone_number: 'phone', custom_rooms: 'interest', custom_budget: 'budget', email: 'note', city: 'note' };
function openFbForm(d, formId) {
  const st = intState(d.key); const form0 = (st?.forms || []).find(f => f.id === formId); if (!form0) return;
  const draft = { tags: [], stage: 'new', ...JSON.parse(JSON.stringify(form0)) };
  draft.map = { ...FB_DEFAULT_MAP, ...(draft.map || {}) };
  let tab = 'fields';
  const m = openModal(`<button class="x" data-close>✕</button><h3>Facebook forma</h3><div id="fbfm"></div>
    <div class="actions"><button class="btn" id="fbfCancel">Bekor qilish</button><button class="btn primary" id="fbfSave">Saqlash</button></div>`);
  const back = () => setTimeout(() => openIntegration(d), 0);
  const persist = () => { const s = intState(d.key); intSave(d.key, { forms: (s?.forms || []).map(f => f.id === draft.id ? draft : f) }); };
  const body = $('#fbfm', m);
  const draw = () => {
    body.innerHTML = `<div class="imod-tabs fbf-tabs">${[['fields', 'Maydonlar mosligi'], ['settings', 'Forma sozlamalari']].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-ft="${k}">${l}</button>`).join('')}</div>
      ${tab === 'fields' ? `<div class="fbf-grid fbf-head"><span title="${esc(draft.name)}">${esc(draft.name)}</span><span></span><span>CRM maydonlari</span></div>
        ${FB_QUESTIONS.map(([k, l]) => `<div class="fbf-grid"><div class="fbf-q" title="${esc(l)}">${esc(l)}</div><span class="muted">${LI.link(14)}</span>
          <select data-q="${k}">${FB_TARGETS.map(([v, t]) => `<option value="${v}" ${draft.map[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`).join('')}`
      : `<div class="fbf-row"><span>Teglar qoʻshish</span><div class="fbf-tags">${draft.tags.map(t => `<span class="chip">${esc(t)} <button data-rmtag="${esc(t)}">×</button></span>`).join('')}<input id="fbTag" placeholder="${draft.tags.length ? '' : 'Teglar qoʻshish'}"></div></div>
        <div class="fbf-row"><span>Lid bosqichi</span><div class="fbf-stage"><span>Voronka</span><select id="fbStage">${STAGES.filter(([k]) => k !== 'lost').map(([k, l]) => `<option value="${k}" ${draft.stage === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <div class="fbf-acts"><button class="fbi-link" id="fbTest">${LI.send(14)} Sinov lidi</button><button class="fbi-link danger" id="fbRm">${LI.trash(14)} Formani oʻchirish</button></div>`}`;
    $$('[data-ft]', body).forEach(b => b.onclick = () => { tab = b.dataset.ft; draw(); });
    $$('[data-q]', body).forEach(s => s.onchange = () => { draft.map[s.dataset.q] = s.value; });
    const tagIn = $('#fbTag', body);
    if (tagIn) {
      const addTag = () => { const t = tagIn.value.trim().replace(/,$/, ''); if (t && !draft.tags.includes(t)) draft.tags.push(t); tagIn.value = ''; draw(); $('#fbTag', body)?.focus(); };
      tagIn.onkeydown = e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } else if (e.key === 'Backspace' && !tagIn.value && draft.tags.length) { draft.tags.pop(); draw(); $('#fbTag', body)?.focus(); } };
      tagIn.onblur = () => { if (tagIn.value.trim()) addTag(); };
    }
    $$('[data-rmtag]', body).forEach(b => b.onclick = () => { draft.tags = draft.tags.filter(t => t !== b.dataset.rmtag); draw(); });
    $('#fbStage', body) && ($('#fbStage', body).onchange = e => { draft.stage = e.target.value; });
    $('#fbTest', body) && ($('#fbTest', body).onclick = () => {
      persist();
      // namunaviy javoblar → maydonlar mosligi boʻyicha CRMʼga lid
      const sample = { full_name: 'Sinov Mijoz', phone_number: '+998 90 000 00 00', email: 'sinov@example.com', city: 'Toshkent', custom_rooms: '2 xonali', custom_budget: '55000' };
      const lead = { id: uid(), name: '', phone: '', source: 'Facebook', interest: '', budget: 0, stage: draft.stage || 'new', manager: db.managers[0] || '', createdAt: today(), updatedAt: today(), note: '', by: 'Facebook: ' + draft.name, tags: [...draft.tags] };
      for (const [q, target] of Object.entries(draft.map)) { if (!target) continue; const v = sample[q]; if (target === 'budget') lead.budget = +v || 0; else if (target === 'note') lead.note = [lead.note, v].filter(Boolean).join('; '); else lead[target] = v; }
      lead.events = []; lead.tasks = []; addEvent(lead, 'create', '', { by: lead.by });
      db.leads.unshift(lead); save(); closeModal(); toast('Sinov lidi CRMʼga tushdi'); location.hash = '#/crm';
    });
    $('#fbRm', body) && ($('#fbRm', body).onclick = () => { if (!confirm(`"${draft.name}" formasini oʻchirasizmi?`)) return; const s = intState(d.key); intSave(d.key, { forms: (s?.forms || []).filter(f => f.id !== draft.id) }); closeModal(); back(); });
  };
  $('#fbfCancel', m).onclick = () => { closeModal(); back(); };
  $('#fbfSave', m).onclick = () => { persist(); closeModal(); toast('Forma saqlandi'); back(); };
  draw();
}

// Orqadagi sahifadagi holat belgilarini modalni yopmasdan yangilash
function renderIntegrationsQuiet() { const v = VIEW.innerHTML; try { renderIntegrations(); } catch { VIEW.innerHTML = v; } }
// Modal ichida kichik forma (asosiy oynani yopmaydi)
function formModalInline(title, fields, onOk) {
  const vals = {};
  for (const f of fields) { const v = prompt(`${title} — ${f.label}`); if (v === null) return; if (f.required && !v.trim()) return toast('Maydon boʻsh'); vals[f.name] = v.trim(); }
  onOk(vals);
}

/* ================= INBOX — Telegram yozishmalari (Ilm Town Inbox uslubida) =================
   Sahifa ochiq turganda har 8 soniyada: Telegram'dan yangi xabarlar olinadi → ro'yxat va ochiq chat yangilanadi. */
const ibx = { c: null, q: '' };
const ibxTime = iso => { if (!iso) return ''; const d = new Date(iso), n = new Date(); return d.toDateString() === n.toDateString() ? d.toTimeString().slice(0, 5) : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`; };
const ibxAva = (name, size = 40) => { const h = [...String(name || '?')].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 360; return `<span class="ibx-ava" style="width:${size}px;height:${size}px;background:hsl(${h} 55% 52%)">${esc(String(name || '?').trim().slice(0, 1).toUpperCase())}<i>${LI.send(9)}</i></span>`; };
async function renderInbox(params) {
  if (params?.get('c')) ibx.c = params.get('c');
  VIEW.innerHTML = '<div class="muted">Yuklanmoqda…</div>';
  let data;
  try { data = await api('/api/inbox'); }
  catch (e) { VIEW.innerHTML = `<div class="card"><h3>Inbox</h3><p class="muted">${e.status === 404 ? 'Inbox faqat internetdagi saytda (Vercel) ishlaydi — localhost serverida Telegram yoʻq.' : esc(e.message)}</p></div>`; return; }
  let alive = true, msgs = [], busySend = false;
  cleanup = () => { alive = false; clearInterval(timer); };
  const tgOk = data.tg?.status === 'active';
  const banner = !data.configured ? 'Telegram serverda sozlanmagan (TELEGRAM_API_ID / API_HASH). Administrator kalitlarni qoʻshgach, shu yerda yozishmalar chiqadi.'
    : !tgOk ? 'Telegram akkauntingiz ulanmagan. Ulang — mijozlar yozgan xabarlar shu yerda chiqadi.' : data.tg?.error ? `Telegram: ${data.tg.error}` : '';
  VIEW.innerHTML = `${banner ? `<div class="ibx-banner"><span>${esc(banner)}</span>${data.configured && !tgOk && isAdmin() ? '<a class="btn sm primary" href="#/integrations">Telegramni ulash</a>' : ''}</div>` : ''}
    <div class="ibx"><aside class="ibx-list"><div class="ibx-search"><input id="ibxQ" placeholder="Qidirish…" value="${esc(ibx.q)}"></div><div id="ibxConvs"></div></aside>
    <section class="ibx-chat" id="ibxChat"></section></div>`;
  const drawList = () => {
    const q = ibx.q.toLowerCase();
    const list = data.convs.filter(c => !q || (c.name + ' ' + (c.handle || '') + ' ' + (c.lastText || '')).toLowerCase().includes(q));
    $('#ibxConvs').innerHTML = list.map(c => `<button class="ibx-item ${c.id === ibx.c ? 'on' : ''}" data-c="${esc(c.id)}">${ibxAva(c.name)}
      <span class="ibx-it"><span class="ibx-row"><b>${esc(c.name)}</b><small>${ibxTime(c.lastAt)}</small></span>
      <span class="ibx-row"><span class="ibx-last">${c.lastFrom === 'me' ? 'Siz: ' : ''}${esc(c.lastText || '')}</span>${c.unread ? `<span class="ibx-badge">${c.unread}</span>` : ''}</span></span></button>`).join('')
      || `<div class="ibx-empty">${data.convs.length ? 'Topilmadi' : 'Hozircha yozishmalar yoʻq.<br>Mijoz Telegramʼda yozganda shu yerda chiqadi.'}</div>`;
    $$('[data-c]', $('#ibxConvs')).forEach(b => b.onclick = () => openConv(b.dataset.c));
  };
  const drawChat = () => {
    const c = data.convs.find(x => x.id === ibx.c), box = $('#ibxChat');
    if (!c) { box.innerHTML = `<div class="ibx-none">${LI.msgs(40)}<p>Suhbatni tanlang</p></div>`; return; }
    const lead = c.leadId && db.leads?.find(l => l.id === c.leadId);
    box.innerHTML = `<header class="ibx-head">${ibxAva(c.name, 36)}<div><b>${esc(c.name)}</b><small>${esc(c.handle || '')} · Telegram</small></div><span class="sp"></span>
      ${lead ? `<button class="btn sm" id="ibxLead">Lid kartasi</button>` : `<button class="btn sm primary" id="ibxLead">+ Lid yaratish</button>`}</header>
      <div class="ibx-msgs" id="ibxMsgs">${msgs.map(m => `<div class="ibx-m ${m.from === 'me' ? 'me' : ''}"><div class="ibx-bub">${esc(m.text).replace(/\n/g, '<br>')}<small>${m.by && m.from === 'me' ? esc(m.by) + ' · ' : ''}${ibxTime(m.at)}</small></div></div>`).join('') || '<div class="ibx-empty">Xabarlar yoʻq</div>'}</div>
      <form class="ibx-send" id="ibxF"><textarea id="ibxT" rows="1" placeholder="${tgOk || isAdmin() ? 'Xabar yozing… (Enter — yuborish, Shift+Enter — yangi qator)' : 'Telegram ulanmagan'}"></textarea><button class="btn primary" ${busySend ? 'disabled' : ''}>${LI.send(16)}</button></form>`;
    const mb = $('#ibxMsgs'); mb.scrollTop = mb.scrollHeight;
    const t = $('#ibxT');
    t.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#ibxF').requestSubmit(); } };
    $('#ibxF').onsubmit = async e => {
      e.preventDefault(); const text = t.value.trim(); if (!text || busySend) return;
      busySend = true; t.disabled = true;
      try { const r = await api('/api/telegram/send', { method: 'POST', body: JSON.stringify({ c: c.id, text }) }); msgs.push(r.message); Object.assign(c, { lastAt: r.message.at, lastText: text, lastFrom: 'me', unread: 0 }); drawList(); }
      catch (er) { toast('Yuborilmadi: ' + er.message); }
      finally { busySend = false; drawChat(); const t2 = $('#ibxT'); if (t2 && !t2.value) t2.focus(); }
    };
    $('#ibxLead').onclick = async () => {
      if (lead) { location.hash = '#/crm'; return; }
      const nl = { id: uid(), name: c.name, phone: /^\+/.test(c.handle || '') ? c.handle : '', source: 'Telegram', interest: '', budget: 0, stage: 'new', manager: me?.name || db.managers[0] || '', createdAt: today(), updatedAt: today(), note: c.handle && !/^\+/.test(c.handle) ? `Telegram: ${c.handle}` : '', by: me?.name || '' };
      nl.events = []; nl.tasks = []; addEvent(nl, 'create', '');
      db.leads.unshift(nl); save();
      try { await api('/api/inbox/link', { method: 'POST', body: JSON.stringify({ c: c.id, leadId: nl.id }) }); c.leadId = nl.id; } catch { }
      toast('Lid yaratildi'); drawChat();
    };
  };
  async function openConv(id) {
    ibx.c = id; history.replaceState(null, '', '#/inbox?c=' + encodeURIComponent(id));
    drawList(); $('#ibxChat').innerHTML = '<div class="ibx-none">Yuklanmoqda…</div>';
    try { const r = await api('/api/inbox/messages?c=' + encodeURIComponent(id)); if (!alive || ibx.c !== id) return; msgs = r.messages || []; }
    catch (e) { msgs = []; toast(e.message); }
    const c = data.convs.find(x => x.id === id);
    if (c?.unread) { c.unread = 0; api('/api/inbox/read', { method: 'POST', body: JSON.stringify({ c: id }) }).catch(() => { }); drawList(); }
    drawChat();
  }
  $('#ibxQ').oninput = e => { ibx.q = e.target.value; drawList(); };
  drawList();
  if (ibx.c && data.convs.some(x => x.id === ibx.c)) openConv(ibx.c); else drawChat();
  // Har 8 s: Telegram'dan yangi xabarlarni olish va ko'rsatish
  const tick = async () => {
    if (!alive || document.hidden || busySend) return;
    try {
      if (tgOk) await api('/api/telegram/sync', { method: 'POST', body: '{}' }).catch(() => { });
      const d2 = await api('/api/inbox'); if (!alive) return;
      const changed = JSON.stringify(d2.convs) !== JSON.stringify(data.convs);
      data = d2; if (changed) drawList();
      const cur = data.convs.find(x => x.id === ibx.c);
      if (cur && changed) { const r = await api('/api/inbox/messages?c=' + encodeURIComponent(cur.id)); if (!alive) return; const typed = $('#ibxT')?.value || ''; msgs = r.messages || []; drawChat(); if (typed && $('#ibxT')) $('#ibxT').value = typed; if (cur.unread) { cur.unread = 0; api('/api/inbox/read', { method: 'POST', body: JSON.stringify({ c: cur.id }) }).catch(() => { }); drawList(); } }
    } catch { }
  };
  const timer = setInterval(tick, 8000);
  tick();
}

/* ================= ADMIN PANEL (platforma egasi) ================= */
function credsModal(title, company, login, password) {
  const site = location.origin;
  const text = `Brickly — ${company}\nSayt: ${site}\nLogin: ${login}\nParol: ${password}\n\nBirinchi kirishda parolni oʻzgartiring (pastdagi ism → Sozlamalar → Xavfsizlik).`;
  const m = openModal(`<h3>${title}</h3>
    <p class="muted">Bu maʼlumotlarni mijozga yuboring. <b>Parol faqat hozir koʻrinadi</b> — keyin uni koʻrib boʻlmaydi, faqat yangisini berish mumkin.</p>
    <div class="kv" style="grid-template-columns:1fr">
      <div><small>Sayt</small><b>${esc(site)}</b></div>
      <div><small>Login</small><b style="font-family:monospace">${esc(login)}</b></div>
      <div><small>Parol</small><b style="font-family:monospace;font-size:18px;letter-spacing:.05em">${esc(password)}</b></div>
    </div>
    <div class="actions"><button class="btn" data-close>Yopish</button><button class="btn primary" id="copyCreds">📋 Nusxa olish</button></div>`);
  $('#copyCreds', m).onclick = async () => {
    try { await navigator.clipboard.writeText(text); toast('Nusxa olindi — mijozga yuboring'); }
    catch { toast('Nusxa olinmadi — qoʻlda belgilang'); }
  };
}
async function renderAdmin() {
  VIEW.innerHTML = '<div class="muted">Yuklanmoqda…</div>';
  let tenants = [], log = [], link = '', storage = {};
  try { [tenants, log, { link }, storage] = await Promise.all([api('/api/owner/tenants'), api('/api/owner/log'), api('/api/owner/link'), api('/api/owner/storage').catch(() => ({}))]); }
  catch (e) { VIEW.innerHTML = `<div class="card">${esc(e.message)}</div>`; return; }
  const q = (renderAdmin.q || '').toLowerCase();
  const list = tenants.filter(t => !q || (t.name + ' ' + t.adminLogin + ' ' + t.note).toLowerCase().includes(q))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const totalUsers = tenants.reduce((s, t) => s + t.users, 0);
  VIEW.innerHTML = `
  ${storage.euConnected && !storage.moved ? `<div class="card" style="margin-bottom:16px;border-color:#fdba74;background:#fff7ed">
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center">
      <div><h3 style="margin:0">Maʼlumotlarni Frankfurtga koʻchirish</h3>
        <div class="muted" style="font-size:13px;margin-top:4px">Hozir maʼlumotlar Vashingtonda (AQSh). Frankfurtga koʻchirilsa, Oʻzbekistondan sayt ~2 barobar tezlashadi. Nusxalash ~1 daqiqa — shu vaqt ichida saytda oʻzgartirish kiritmang. Eski nusxa zaxira sifatida qoladi.</div></div>
      <button class="btn primary" id="migrateBtn">Frankfurtga koʻchirish</button>
    </div></div>` : storage.moved ? `<div class="muted" style="margin:-4px 0 12px;font-size:12px">Maʼlumotlar joylashuvi: <b>${esc(storage.region)}</b> ✓</div>` : ''}
  <div class="card" style="margin-bottom:16px">
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center">
      <div><h3 style="margin:0">Sizning admin havolangiz</h3>
        <div class="muted" style="font-size:13px;margin-top:4px">Admin panel: <b>${esc(location.origin)}/admin</b> · Mijozlar paneli: <b><a href="/" target="_blank">${esc(location.origin)}</a></b><br>Shu havolani bosganda login va parolsiz Admin panelga kirasiz. <b>Hech kimga bermang</b> — havolasi bor odam hamma mijozlarni boshqara oladi. Brauzerda “Zakladka”ga saqlab qoʻying.</div></div>
      <div style="display:flex;gap:8px"><button class="btn primary" id="copyLink">📋 Nusxa olish</button><button class="btn danger" id="rotLink">↻ Yangi havola</button></div>
    </div>
    <input id="ownerLink" readonly value="${esc(link)}" style="width:100%;margin-top:12px;font-family:monospace;font-size:12px" onfocus="this.select()">
  </div>
  <div class="kpis">
    <div class="kpi"><div class="l">Mijozlar</div><div class="v">${tenants.length}</div><div class="s">kompaniya</div></div>
    <div class="kpi"><div class="l">Faol</div><div class="v" style="color:#16a34a">${tenants.filter(t => t.active).length}</div></div>
    <div class="kpi ${tenants.some(t => !t.active) ? 'warn' : ''}"><div class="l">Bloklangan</div><div class="v">${tenants.filter(t => !t.active).length}</div></div>
    <div class="kpi"><div class="l">Xodimlar</div><div class="v">${totalUsers}</div><div class="s">barcha mijozlarda</div></div>
  </div>
  <div class="card" style="padding:0;overflow:auto">
    <div class="toolbar" style="padding:16px 16px 0"><h3 style="margin:0">Mijozlar (kompaniyalar)</h3><span class="sp"></span>
      <input id="tq" placeholder="Qidirish: nom yoki login" value="${esc(renderAdmin.q || '')}" style="width:220px">
      <button class="btn primary" id="addTenant">+ Yangi mijoz</button></div>
    <table style="margin-top:12px"><tr><th>Kompaniya</th><th>Admin login</th><th class="num">Xodimlar</th><th>Ochilgan</th><th>Maʼlumot</th><th>Holat</th><th></th></tr>
    ${list.map(t => `<tr>
      <td><b>${esc(t.name)}</b>${t.note ? `<div class="muted" style="font-size:12px">${esc(t.note)}</div>` : ''}</td>
      <td style="font-family:monospace">${esc(t.adminLogin || '—')}</td>
      <td class="num">${t.activeUsers} / ${t.users}</td>
      <td>${esc(String(t.createdAt || '').slice(0, 10))}</td>
      <td>${t.demo ? '<span class="badge b-blue">Demo</span>' : '<span class="badge b-gray">Boʻsh baza</span>'}</td>
      <td>${t.active ? '<span class="badge b-free">Faol</span>' : '<span class="badge b-sold">Bloklangan</span>'}</td>
      <td style="white-space:nowrap">
        <button class="btn sm" data-tpw="${t.id}">🔑 Yangi parol</button>
        <button class="btn sm" data-tact="${t.id}">${t.active ? 'Bloklash' : 'Faollashtirish'}</button>
        <button class="btn sm" data-tedit="${t.id}">✎</button>
        <button class="btn sm danger" data-tdel="${t.id}">✕</button></td></tr>`).join('') || `<tr><td colspan=7 class="muted" style="padding:20px">Hali mijoz yoʻq. “+ Yangi mijoz” tugmasi bilan birinchisini qoʻshing.</td></tr>`}
    </table>
  </div>
  <div class="card" style="margin-top:16px;padding:0;overflow:auto;max-height:380px">
    <div style="padding:16px 16px 0"><h3>Platforma jurnali</h3></div>
    <table><tr><th>Vaqt</th><th>Login</th><th>Harakat</th></tr>
    ${log.map(l => { const [t, lg, , ...a] = String(l).split('\t'); const act = a.join(' ');
      return `<tr><td style="white-space:nowrap">${esc(t)}</td><td>${esc(lg)}</td><td style="${/xato|notoʻgʻri/.test(act) ? 'color:var(--sold)' : ''}">${esc(act)}</td></tr>`; }).join('') || '<tr><td colspan=3 class="muted">Boʻsh</td></tr>'}</table>
  </div>`;
  const byId = id => tenants.find(t => t.id === id);
  $('#migrateBtn') && ($('#migrateBtn').onclick = async () => {
    if (!confirm('Barcha maʼlumotlar Frankfurtga nusxalanadi va sayt yangi omborga oʻtadi. Davom etilsinmi?')) return;
    const b = $('#migrateBtn'); b.disabled = true; b.textContent = 'Koʻchirilmoqda… (1 daqiqagacha)';
    try {
      const r = await api('/api/owner/migrate', { method: 'POST', timeout: 175000 });
      toast(r.already ? 'Allaqachon koʻchirilgan' : `Tayyor: ${r.files} ta fayl ${r.seconds} s da koʻchirildi`);
      rerender();
    } catch (e) { b.disabled = false; b.textContent = 'Frankfurtga koʻchirish'; toast('Xato: ' + e.message); }
  });
  $('#copyLink').onclick = async () => { try { await navigator.clipboard.writeText($('#ownerLink').value); toast('Havola nusxalandi — xavfsiz joyda saqlang'); } catch { $('#ownerLink').select(); toast('Belgilandi — Ctrl+C bosing'); } };
  $('#rotLink').onclick = async () => {
    if (!confirm('Yangi admin havolasi yaratilsinmi? Eski havola darhol ishlamay qoladi (masalan, u tarqalib ketgan boʻlsa).')) return;
    try { const r = await api('/api/owner/link/rotate', { method: 'POST' }); $('#ownerLink').value = r.link; toast('Yangi havola tayyor — uni saqlab qoʻying'); } catch (e) { toast(e.message); }
  };
  $('#tq').onchange = e => { renderAdmin.q = e.target.value.trim(); rerender(); };
  $('#addTenant').onclick = () => formModal('Yangi mijoz — kirish ochish', [
    { name: 'name', label: 'Kompaniya nomi', required: true, full: true },
    { name: 'adminLogin', label: 'Admin login (a-z, 0-9, . _ -)', required: true },
    { name: 'adminName', label: 'Masʼul shaxs ismi (ixtiyoriy)' },
    { name: 'password', label: 'Parol (avtomatik yaratildi, oʻzgartirsa boʻladi)', value: genPw(), full: true },
    { name: 'demo', label: 'Namunaviy (demo) maʼlumot bilan boshlansin', type: 'checkbox', value: true },
    { name: 'note', label: 'Izoh (telefon, shartnoma, tarif…)', full: true },
  ], v => {
    v.adminLogin = v.adminLogin.toLowerCase();
    api('/api/owner/tenants', { method: 'POST', body: JSON.stringify(v) })
      .then(() => { rerender(); credsModal('Mijoz yaratildi ✓', v.name, v.adminLogin, v.password); })
      .catch(e => toast(e.message));
    return false;
  }, { submit: 'Yaratish', preview: v => `Mijoz <b>${esc(v.name || '…')}</b> oʻz alohida bazasiga ega boʻladi va oʻz xodimlarini oʻzi qoʻshadi. Parol kamida 8 belgi.` });
  $$('[data-tpw]').forEach(b => b.onclick = () => {
    const t = byId(b.dataset.tpw);
    formModal(`${esc(t.name)} — yangi parol`, [{ name: 'password', label: `Admin (${t.adminLogin}) uchun yangi parol`, value: genPw(), full: true }], v => {
      api('/api/owner/tenants/password', { method: 'POST', body: JSON.stringify({ id: t.id, password: v.password }) })
        .then(r => credsModal('Parol yangilandi ✓', t.name, r.login, v.password)).catch(e => toast(e.message));
      return false;
    }, { submit: 'Parolni oʻrnatish' });
  });
  $$('[data-tact]').forEach(b => b.onclick = async () => {
    const t = byId(b.dataset.tact);
    if (!confirm(t.active ? `“${t.name}” bloklansinmi? Uning barcha xodimlari tizimga kira olmaydi (maʼlumotlar saqlanadi).` : `“${t.name}” qayta faollashtirilsinmi?`)) return;
    try { await api('/api/owner/tenants/update', { method: 'POST', body: JSON.stringify({ id: t.id, active: !t.active }) }); toast(t.active ? 'Bloklandi' : 'Faollashtirildi'); rerender(); } catch (e) { toast(e.message); }
  });
  $$('[data-tedit]').forEach(b => b.onclick = () => {
    const t = byId(b.dataset.tedit);
    formModal('Mijozni tahrirlash', [{ name: 'name', label: 'Kompaniya nomi', value: t.name, full: true }, { name: 'note', label: 'Izoh', value: t.note, full: true }], v => {
      api('/api/owner/tenants/update', { method: 'POST', body: JSON.stringify({ id: t.id, ...v }) }).then(() => { closeModal(); rerender(); }).catch(e => toast(e.message));
      return false;
    });
  });
  $$('[data-tdel]').forEach(b => b.onclick = async () => {
    const t = byId(b.dataset.tdel);
    const typed = prompt(`DIQQAT: “${t.name}” va uning BARCHA maʼlumotlari (shaxmatka, shartnomalar, toʻlovlar, ombor, xodimlar) butunlay oʻchiriladi. Qaytarib boʻlmaydi.\n\nTasdiqlash uchun kompaniya nomini yozing:`);
    if (typed === null) return;
    if (typed.trim() !== t.name) return toast('Nom mos kelmadi — oʻchirilmadi');
    try { await api('/api/owner/tenants?id=' + encodeURIComponent(t.id), { method: 'DELETE' }); toast('Mijoz oʻchirildi'); rerender(); } catch (e) { toast(e.message); }
  });
}

/* ---------- auth screens ---------- */
function authCard(inner) {
  const a = $('#auth'); a.innerHTML = `<div class="auth-card"><div class="logo" style="color:var(--ink);padding:0"><span class="logo-mark">B</span> Brickly</div>${inner}</div>`;
  a.classList.add('open'); return a;
}
let demoMode = false, setupNeedCode = false;
// Admin panel (/admin) parol formasi koʻrsatmaydi — unga faqat maxfiy admin havolasi orqali kiriladi
function showAdminGate(msg) {
  me = null; closeModal(); closeDrawer();
  authCard(`<h2>Admin panel</h2>
    <div class="muted">Bu sahifaga faqat platforma egasining <b>maxfiy admin havolasi</b> orqali kiriladi. Havolani zakladkadan oching.</div>
    ${msg ? `<div class="auth-err" style="margin-top:12px">${esc(msg)}</div>` : ''}
    <div class="readonly-note" style="margin-top:16px">Havolani yoʻqotdingizmi? Vercel → brickly → Logs sahifasida “BRICKLY ADMIN LINK” qatorini toping.</div>
    <a class="btn" href="/" style="margin-top:8px;justify-content:center;display:flex">Foydalanuvchi paneliga oʻtish →</a>`);
}
function showLogin(msg) {
  if (PANEL === 'admin') return showAdminGate(msg);
  me = null; closeModal(); closeDrawer();
  const req = demoMode ? '' : 'required';
  const a = authCard(`<h2>Tizimga kirish</h2><div class="muted">Quruvchilar uchun umumiy yechim</div>
    ${demoMode ? `<div class="readonly-note" style="margin:14px 0 0;background:#fff7ed;color:#9a3412">Demo rejim: istalgan login va parol bilan kirasiz.<br>Rollarni sinash uchun login sifatida <b>menejer</b>, <b>kassir</b> yoki <b>omborchi</b> yozing.</div>` : ''}
    <form id="lf"><label>Login<input name="login" autocomplete="username" ${req}></label>
    <label>Parol<input name="password" type="password" autocomplete="current-password" ${req}></label>
    <div class="auth-err" id="lerr">${esc(msg || '')}</div><button class="btn primary">Kirish</button></form>`);
  $('#lf', a).onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try { const r = await api('/api/login', { method: 'POST', body: JSON.stringify({ login: f.login.value.trim().toLowerCase(), password: f.password.value }) }); await start(r); }
    catch (err) { $('#lerr').textContent = err.message; }
  };
  setTimeout(() => $('#lf input')?.focus(), 50);
}
function showSetup() {
  const a = authCard(`<h2>Birinchi sozlash</h2><div class="muted">${setupNeedCode ? 'Platforma egasi (sizning) hisobingizni yarating. Keyin Admin panelda mijozlarga kirish ochasiz.' : 'Administrator (rahbar) hisobini yarating. Keyin xodimlarni “Xodimlar” boʻlimida qoʻshasiz.'}</div>
    <form id="sf">${setupNeedCode ? '<label>Sozlash kodi — Vercel → brickly → Logs sahifasida “BRICKLY SETUP CODE:” dan keyingi 12 ta harf/raqam<input name="code" required autocomplete="off" placeholder="masalan: A1B2C3D4E5F6" maxlength="12" style="text-transform:uppercase;letter-spacing:.1em"></label>' : ''}
    <label>Login<input name="login" required pattern="[a-z0-9._\\-]{3,32}" placeholder="masalan: rahbar" autocomplete="username"></label>
    <label>Parol (kamida 8 belgi)<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
    <div class="auth-err" id="serr"></div><button class="btn primary">Yaratish va kirish</button></form>`);
  setTimeout(() => $('#sf input')?.focus(), 50);
  $('#sf', a).onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try { const r = await api('/api/setup', { method: 'POST', body: JSON.stringify({ code: f.code?.value.trim() || '', login: f.login.value.trim().toLowerCase(), password: f.password.value }) }); await start(r); }
    catch (err) { $('#serr').textContent = err.message; }
  };
}

async function loadDb() {
  const raw = await api('/api/db');
  const meta = raw.meta || {};
  db = { version: 2, company: meta.company || { name: 'Brickly' }, managers: meta.managers || [] };
  for (const s of SECTIONS) if (s !== 'meta') db[s] = Array.isArray(raw[s]) ? raw[s] : [];
  const empty = !raw.projects && isAdmin();
  if (empty) {
    const legacy = await api('/api/legacy').catch(() => null);
    if (legacy && Array.isArray(legacy.projects)) { db = legacy; delete db.seq; for (const k of SECTIONS) if (k !== 'meta') db[k] ||= []; toast('Eski maʼlumotlar yangi formatga koʻchirildi'); }
    else if (!tenantInfo || tenantInfo.demo) seed();          // localhost yoki demo mijoz — namunaviy maʼlumot
    else db.managers = [];                                   // haqiqiy mijoz — boʻsh baza
    if (tenantInfo) db.company = { name: tenantInfo.name };
    for (const k of SECTIONS) if (k !== 'meta') db[k] ||= [];   // seed() yangi boʻlimlarni bilmasa ham boʻsh roʻyxat boʻlsin
  }
  lastSaved = {};
  verMap = { ...(raw._ver || {}) };
  for (const s of SECTIONS) if (raw[s] != null && !empty) lastSaved[s] = JSON.stringify(sectionValue(s));
  applyStaff();
  if (empty) save();
}
async function start(r) {
  me = r.user; perms = r.perms || { read: [], write: [] }; staff = r.staff || []; tenantInfo = r.tenant || null;
  $('#auth').classList.remove('open');
  renderMe();
  $$('#nav a').forEach(a => { a.style.display = ROUTES[a.dataset.r]?.[2].includes(me.role) ? '' : 'none'; });
  $$('.admin-only').forEach(b => { b.style.display = isAdmin() ? '' : 'none'; });
  if (me.role === 'owner') { db = { company: { name: 'Brickly' }, managers: [], projects: [], leads: [], deals: [], payments: [], materials: [], moves: [], plans: [] }; lastSaved = {}; route(); return; }
  try { await loadDb(); } catch (e) { if (e.message !== 'auth') toast('Maʼlumot yuklanmadi: ' + e.message); return; }
  if (perms.write.includes('projects')) releaseExpired();
  route();
}

async function init() {
  const menu = $('#meMenu'), meBtn = $('#meBtn');
  const setMenu = open => { menu.classList.toggle('open', open); meBtn.setAttribute('aria-expanded', String(open)); };
  meBtn.onclick = e => { e.stopPropagation(); setMenu(!menu.classList.contains('open')); };
  menu.addEventListener('click', () => setMenu(false));
  document.addEventListener('click', e => { if (!e.target.closest('.me-wrap')) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  $('#btnLogout').onclick = async () => {
    try { await api('/api/logout', { method: 'POST' }); } catch { }
    if (cleanup) { try { cleanup(); } catch { } cleanup = null; }
    db = null; VIEW.innerHTML = ''; showLogin();
  };
  $('#btnSettings').onclick = () => openSettings();
  window.addEventListener('hashchange', route);
  let r = null;
  try { r = await api('/api/me'); } catch { authCard('<h2>Server bilan aloqa yoʻq</h2><p class="muted">server.ps1 ishga tushirilganini tekshiring.</p>'); return; }
  demoMode = !!r.demo; setupNeedCode = !!r.needCode;
  if (PANEL === 'admin') { if (r.user?.role === 'owner') await start(r); else showAdminGate(r.user ? 'Bu hisob platforma egasi emas.' : ''); }
  else if (r.setup) showSetup(); else if (!r.user || r.user.role === 'owner') showLogin(); else await start(r);
  applyLang();
}
init();
