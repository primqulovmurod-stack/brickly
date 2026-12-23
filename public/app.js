// Brickly — quruvchilar uchun sotuv, shaxmatka, ombor va 3D (MVP)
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
function setSave(txt, err) { const s = $('#saveState'); s.textContent = txt; s.classList.toggle('err', !!err); }

/* ---------- auth / rollar ---------- */
const SECTIONS = ['meta', 'projects', 'leads', 'deals', 'payments', 'materials', 'moves', 'plans'];
const ROLE_NAMES = { admin: 'Administrator (rahbar)', menejer: 'Sotuv menejeri', kassir: 'Kassir', omborchi: 'Omborchi' };
const ROLE_CAN = {
  admin: ['*'],
  menejer: ['sell', 'book', 'leads', 'pay'],
  kassir: ['pay'],
  omborchi: ['warehouse'],
};
let me = null, perms = { read: [], write: [] }, staff = [];
const can = a => !!me && (ROLE_CAN[me.role]?.includes('*') || ROLE_CAN[me.role]?.includes(a));
const isAdmin = () => me?.role === 'admin';
const roleBadge = r => `<span class="badge role-${r}">${ROLE_NAMES[r] || r}</span>`;
async function api(url, opt = {}) {
  const headers = { ...(opt.body && typeof opt.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(opt.headers || {}) };
  const r = await fetch(url, { credentials: 'same-origin', ...opt, headers });
  let j = null; try { j = await r.json(); } catch { }
  if (r.status === 401 && !url.includes('/api/login') && !url.includes('/api/me')) { showLogin('Sessiya tugadi — qayta kiring'); throw new Error('auth'); }
  if (!r.ok) { const e = new Error(j?.error || 'Server xatosi'); e.status = r.status; throw e; }
  return j;
}
let verMap = {};
const sectionValue = sec => sec === 'meta' ? { version: 2, company: db.company, managers: db.managers } : db[sec];
let lastSaved = {};
let saveTimer, saving = false;
// projects birinchi: kvartira holati boshqa xodim tomonidan oʻzgargan boʻlsa, shartnoma yozilmaydi
const SAVE_ORDER = ['projects', 'deals', 'payments', 'leads', 'materials', 'moves', 'plans', 'meta'];
const hasPending = () => saving || !!saveTimer || SAVE_ORDER.some(sec => perms.write.includes(sec) && db && JSON.stringify(sectionValue(sec)) !== lastSaved[sec]);
function save() {
  setSave('Saqlanmoqda…'); clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null; saving = true;
    try {
      for (const sec of SAVE_ORDER) {
        if (!perms.write.includes(sec)) continue;
        const s = JSON.stringify(sectionValue(sec));
        if (s === lastSaved[sec]) continue;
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
  if (path === 'view3d' || path === 'plans' || path === 'users') return; // 3D kamerani buzmaslik uchun
  if (busy && !force) return;
  route();
}
setInterval(async () => {
  if (!me || !db || document.hidden || hasPending()) return;
  try {
    const v = await api('/api/ver');
    const changed = Object.keys(v).filter(k => v[k] !== verMap[k]);
    if (!changed.length || hasPending()) return;
    const busy = $('#modal').classList.contains('open') || $('#drawer').classList.contains('open');
    if (busy) return; // ochiq oynani buzmaymiz — keyingi safar yangilanadi
    await loadDb(); softRefresh();
    setSave('Yangilandi ↻');
  } catch { }
}, 15000);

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
  dashboard: ['Dashboard', renderDashboard, A], projects: ['Obyektlar', renderProjects, A],
  shaxmatka: ['Shaxmatka', renderShaxmatka, ['admin', 'menejer', 'kassir']], view3d: ['3D bino', render3D, ALL],
  crm: ['CRM · Lidlar', renderCRM, ['admin', 'menejer']],
  deals: ['Shartnomalar va toʻlovlar', renderDeals, ['admin', 'menejer', 'kassir']], warehouse: ['Ombor', renderWarehouse, ['admin', 'omborchi']],
  users: ['Foydalanuvchilar va faoliyat', renderUsers, A],
};
const HOME = { admin: 'dashboard', menejer: 'shaxmatka', kassir: 'deals', omborchi: 'warehouse' };
function route() {
  if (!me) return;
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const key = ROUTES[path] && ROUTES[path][2].includes(me.role) ? path : HOME[me.role];
  if (cleanup) { try { cleanup(); } catch { } cleanup = null; }
  closeDrawer(); closeModal();
  $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.r === key));
  $('#pageTitle').textContent = ROUTES[key][0];
  VIEW.innerHTML = '';
  ROUTES[key][1](new URLSearchParams(qs || ''));
}
const rerender = () => route();

/* ================= DASHBOARD ================= */
function renderDashboard() {
  const t = today(), month = t.slice(0, 7);
  const apts = allApts();
  const cnt = { free: 0, booked: 0, sold: 0, blocked: 0 }; let freeValue = 0;
  for (const { a } of apts) { cnt[a.status]++; if (a.status === 'free') freeValue += a.price; }
  const payToday = db.payments.filter(p => p.date === t);
  const sumToday = payToday.reduce((s, p) => s + p.amount, 0);
  const sumMonth = db.payments.filter(p => p.date.startsWith(month)).reduce((s, p) => s + p.amount, 0);
  const salesMonth = db.deals.filter(d => d.createdAt.startsWith(month));
  const debtors = db.deals.map(d => ({ d, st: dealStats(d) })).filter(x => x.st.overdue > 0).sort((a, b) => b.st.overdue - a.st.overdue);
  const debt = debtors.reduce((s, x) => s + x.st.overdue, 0);
  const stockVal = db.materials.reduce((s, m) => s + m.qty * m.price, 0);
  const low = db.materials.filter(m => m.qty < m.minQty);
  const months = []; for (let i = 5; i >= 0; i--) months.push(addMonths(month + '-01', -i).slice(0, 7));
  const coll = months.map(m => db.payments.filter(p => p.date.startsWith(m)).reduce((s, p) => s + p.amount, 0));
  const sales = months.map(m => db.deals.filter(d => d.createdAt.startsWith(m)).length);
  const maxC = Math.max(...coll, 1), maxS = Math.max(...sales, 1);
  const total = apts.length;
  const pct = k => cnt[k] / total * 100;
  const cg = `conic-gradient(var(--sold) 0 ${pct('sold')}%, var(--booked) 0 ${pct('sold') + pct('booked')}%, var(--free) 0 ${pct('sold') + pct('booked') + pct('free')}%, var(--blocked) 0 100%)`;
  const byMethod = METHODS.map(m => [m, payToday.filter(p => p.method === m).reduce((s, p) => s + p.amount, 0)]);
  const leadsNew = db.leads.filter(l => l.stage === 'new');
  VIEW.innerHTML = `
  <div class="kpis">
    <div class="kpi"><div class="l">Bugungi tushum</div><div class="v">${money(sumToday)}</div><div class="s">${payToday.length} ta toʻlov</div></div>
    <div class="kpi"><div class="l">Oy tushumi</div><div class="v">${kmoney(sumMonth)}</div><div class="s">${MONTHS[+month.slice(5) - 1]} ${month.slice(0, 4)}</div></div>
    <div class="kpi"><div class="l">Oyda sotildi</div><div class="v">${salesMonth.length} kv.</div><div class="s">${kmoney(salesMonth.reduce((s, d) => s + d.total, 0))}</div></div>
    <div class="kpi warn"><div class="l">Muddati oʻtgan qarz</div><div class="v">${kmoney(debt)}</div><div class="s">${debtors.length} ta shartnoma</div></div>
    <div class="kpi"><div class="l">Boʻsh kvartiralar</div><div class="v">${cnt.free}</div><div class="s">qiymati ${kmoney(freeValue)}</div></div>
    <div class="kpi ${low.length ? 'warn' : ''}"><div class="l">Ombor qiymati</div><div class="v">${kmoney(stockVal)}</div><div class="s">${low.length} ta material kam</div></div>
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
      <h3 style="margin-top:16px">Lidlar voronkasi</h3>
      <table>${STAGES.map(([k, l]) => `<tr><td>${l}</td><td class="num"><b>${db.leads.filter(x => x.stage === k).length}</b></td></tr>`).join('')}</table>
    </div>
    <div class="card grow">
      <h3>Omborda kam qolgan</h3>
      <table>${low.map(m => `<tr><td>${esc(m.name)}</td><td class="num" style="color:var(--sold)">${m.qty} / ${m.minQty} ${m.unit}</td></tr>`).join('') || '<tr><td class="muted">Hammasi yetarli</td></tr>'}</table>
      <h3 style="margin-top:16px">Yangi lidlar</h3>
      <table>${leadsNew.slice(0, 5).map(l => `<tr><td>${esc(l.name)}</td><td><span class="badge b-blue">${l.source}</span></td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table>
      <div style="margin-top:10px"><a href="#/crm">Barcha lidlar →</a></div>
    </div>
  </div>`;
  $$('[data-deal]').forEach(r => r.onclick = () => openDeal(r.dataset.deal));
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
    db.leads.filter(l => l.phone && l.phone === v.phone).forEach(l => { l.stage = 'contract'; l.updatedAt = today(); });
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
const crm = { q: '', source: 'all', manager: 'all' };
function renderCRM() {
  const t = today();
  const list = db.leads.filter(l => (crm.source === 'all' || l.source === crm.source) && (crm.manager === 'all' || l.manager === crm.manager) && (!crm.q || (l.name + l.phone).toLowerCase().includes(crm.q.toLowerCase())));
  const bySource = SOURCES.map(s => { const ls = db.leads.filter(l => l.source === s); return [s, ls.length, ls.filter(l => l.stage === 'contract').length]; }).filter(x => x[1]);
  VIEW.innerHTML = `
  <div class="toolbar"><button class="btn primary" id="addLead">+ Yangi lid</button>
    <input id="lq" placeholder="Ism yoki telefon" value="${esc(crm.q)}">
    <select id="ls"><option value="all">Barcha manbalar</option>${SOURCES.map(s => `<option ${crm.source === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
    <select id="lm"><option value="all">Barcha menejerlar</option>${db.managers.map(s => `<option ${crm.manager === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
    <span class="sp"></span><span class="muted">Qizil chiziq — 2+ kun eʼtiborsiz qolgan lid</span></div>
  <div class="stat-chips">${bySource.map(([s, n, c]) => `<span class="chip">${s}: <b>${n}</b> <span class="muted">→ ${c} shartnoma</span></span>`).join('')}</div>
  <div class="kanban">${STAGES.map(([k, l]) => { const ls = list.filter(x => x.stage === k);
    return `<div class="kcol" data-stage="${k}"><h4>${l}<span class="muted">${ls.length}</span></h4>
    ${ls.map(x => { const stale = !['contract', 'lost'].includes(k) && daysBetween(x.updatedAt, t) >= 2;
      return `<div class="lead ${stale ? 'stale' : ''}" draggable="true" data-lead="${x.id}"><b>${esc(x.name)}</b><div class="muted" style="font-size:12px">${esc(x.phone)}</div>
      <div class="meta"><span class="badge b-blue">${x.source}</span><span>${esc(x.interest)}</span></div><div class="meta"><span>${esc(x.manager)}</span><span>${stale ? `<b style="color:var(--sold)">${daysBetween(x.updatedAt, t)} kun</b>` : fmtD(x.createdAt)}</span></div></div>`; }).join('')}</div>`; }).join('')}</div>`;
  $('#lq').onchange = e => { crm.q = e.target.value; rerender(); };
  $('#ls').onchange = e => { crm.source = e.target.value; rerender(); };
  $('#lm').onchange = e => { crm.manager = e.target.value; rerender(); };
  $('#addLead').onclick = () => leadForm();
  $$('[data-lead]').forEach(el => {
    el.onclick = () => leadForm(db.leads.find(l => l.id === el.dataset.lead));
    el.ondragstart = e => e.dataTransfer.setData('text/plain', el.dataset.lead);
  });
  $$('.kcol').forEach(col => {
    col.ondragover = e => { e.preventDefault(); col.classList.add('over'); };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = e => {
      e.preventDefault(); const l = db.leads.find(x => x.id === e.dataTransfer.getData('text/plain'));
      if (l) { l.stage = col.dataset.stage; l.updatedAt = today(); save(); rerender(); if (l.stage === 'booking' || l.stage === 'contract') toast('Endi shaxmatkadan kvartira tanlang'); }
    };
  });
}
function leadForm(l) {
  formModal(l ? 'Lid kartochkasi' : 'Yangi lid', [
    { name: 'name', label: 'Ism', value: l?.name, required: true }, { name: 'phone', label: 'Telefon', value: l?.phone || '+998 ' },
    { name: 'source', label: 'Manba', type: 'select', options: SOURCES, value: l?.source }, { name: 'interest', label: 'Qiziqish', value: l?.interest || '2 xonali' },
    { name: 'budget', label: 'Byudjet ($)', type: 'number', value: l?.budget || 50000 }, { name: 'manager', label: 'Menejer', type: 'select', options: db.managers, value: l?.manager },
    { name: 'stage', label: 'Bosqich', type: 'select', options: STAGES, value: l?.stage || 'new' }, { name: 'note', label: 'Izoh', type: 'textarea', value: l?.note },
  ], v => {
    if (l) Object.assign(l, v, { updatedAt: today() });
    else db.leads.unshift({ id: uid(), ...v, createdAt: today(), updatedAt: today(), by: me?.name || '' });
    save(); rerender();
  }, { preview: v => { const fit = allApts().filter(o => o.a.status === 'free' && o.a.price <= (v.budget || 0)).length; return `Byudjetga mos boʻsh kvartiralar: <b>${fit}</b> ta. <a href="#/shaxmatka" onclick="document.getElementById('modal').classList.remove('open')">Shaxmatkani ochish →</a>`; } });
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
async function loadThree(el) {
  try { return await import('./three-views.js'); }
  catch (e) { el.innerHTML = `<div class="err3d"><div><b>3D kutubxona yuklanmadi</b><br>Three.js internetdan (cdn.jsdelivr.net) yuklanadi — internet ulanishini tekshiring.<br><small>${esc(e.message)}</small></div></div>`; return null; }
}
async function render3D(params) {
  let p = findProject(params.get('project')) || (params.get('apt') && findApt(params.get('apt'))?.p) || db.projects[0];
  if (!p) { VIEW.innerHTML = '<div class="card">Obyekt yoʻq</div>'; return; }
  const maxF = Math.max(1, ...p.blocks.map(b => b.floors));
  VIEW.innerHTML = `<div class="toolbar">
    <select id="p3">${db.projects.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <label class="chip">Qavat kesimi: <input type="range" id="cut" min="1" max="${maxF}" value="${maxF}"> <b id="cutV">${maxF}</b></label>
    <label class="chip"><input type="checkbox" id="onlyFree"> Faqat boʻshlarni ajratish</label>
    <div class="seg"><button data-room="0" class="on">Hammasi</button>${[1, 2, 3, 4].map(r => `<button data-room="${r}">${r}x</button>`).join('')}</div>
    <span class="sp"></span><a class="btn" href="#/shaxmatka">▤ Shaxmatka</a></div>
  <div class="view3d" id="v3"><div class="overlay">${Object.keys(STATUS).map(k => `<span style="margin-right:10px"><span class="dot" style="background:var(--${k})"></span> ${STATUS[k].t}</span>`).join('')}<br><span class="muted">Sichqoncha: aylantirish · gʻildirak: zoom · bosish: kvartirani tanlash</span></div><div class="pick" id="pick"></div></div>`;
  const el = $('#v3');
  const mod = await loadThree(el); if (!mod || !el.isConnected) return;
  const showPick = a => {
    const pk = $('#pick'); if (!a) { pk.classList.remove('show'); return; }
    const x = findApt(a.id);
    pk.innerHTML = `<div class="muted">Blok ${esc(x.b.name)} · ${a.floor}-qavat</div><h3 style="margin:4px 0">Kvartira №${a.num}</h3>${badge(a.status)}
      <div class="kv" style="margin:10px 0"><div><small>Xona</small><b>${a.rooms}</b></div><div><small>Maydon</small><b>${a.area} m²</b></div><div style="grid-column:1/-1"><small>Narx</small><b>${money(a.price)}</b></div></div>
      <button class="btn primary sm" id="pkOpen">Batafsil / Bron</button>`;
    pk.classList.add('show');
    $('#pkOpen').onclick = () => openApt(a.id, () => { view.refresh(); showPick(findApt(a.id).a); });
  };
  const view = mod.createBuildingView(el, p, { onPick: showPick });
  cleanup = () => view.dispose();
  if (params.get('apt')) { view.focusApt(params.get('apt')); showPick(findApt(params.get('apt'))?.a); }
  $('#p3').onchange = e => { location.hash = '#/view3d?project=' + e.target.value; };
  $('#cut').oninput = e => { $('#cutV').textContent = e.target.value; view.setCut(+e.target.value); };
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
      <div class="toolbar"><h3 style="margin:0">Foydalanuvchilar</h3><span class="sp"></span><button class="btn primary" id="addUser">+ Foydalanuvchi</button></div>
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
  <div class="card" style="margin-top:16px;padding:0;overflow:auto;max-height:420px">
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

/* ---------- auth screens ---------- */
function authCard(inner) {
  const a = $('#auth'); a.innerHTML = `<div class="auth-card"><div class="logo" style="color:var(--ink);padding:0"><span class="logo-mark">B</span> Brickly</div>${inner}</div>`;
  a.classList.add('open'); return a;
}
let demoMode = false, setupNeedCode = false;
function showLogin(msg) {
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
  const a = authCard(`<h2>Birinchi sozlash</h2><div class="muted">Administrator (rahbar) hisobini yarating. Keyin xodimlarni “Foydalanuvchilar” boʻlimida qoʻshasiz.</div>
    <form id="sf">${setupNeedCode ? '<label>Sozlash kodi (Vercel → Settings → Environment Variables → BRICKLY_SETUP_CODE)<input name="code" required autocomplete="off"></label>' : ''}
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
    else seed();
  }
  lastSaved = {};
  verMap = { ...(raw._ver || {}) };
  for (const s of SECTIONS) if (raw[s] != null && !empty) lastSaved[s] = JSON.stringify(sectionValue(s));
  applyStaff();
  if (empty) save();
}
async function start(r) {
  me = r.user; perms = r.perms || { read: [], write: [] }; staff = r.staff || [];
  $('#auth').classList.remove('open');
  $('#meBox').innerHTML = `<b>${esc(me.name || me.login)}</b><small>${ROLE_NAMES[me.role] || me.role}</small>`;
  $$('#nav a').forEach(a => { a.style.display = ROUTES[a.dataset.r]?.[2].includes(me.role) ? '' : 'none'; });
  $$('.admin-only').forEach(b => { b.style.display = isAdmin() ? '' : 'none'; });
  try { await loadDb(); } catch (e) { if (e.message !== 'auth') toast('Maʼlumot yuklanmadi: ' + e.message); return; }
  if (perms.write.includes('projects')) releaseExpired();
  route();
}

async function init() {
  $('#todayLbl').textContent = fmtD(today());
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
  $('#btnPass').onclick = () => formModal('Parolni oʻzgartirish', [
    { name: 'old', label: 'Joriy parol', type: 'password', required: true, full: true }, { name: 'new', label: 'Yangi parol', type: 'password', required: true }, { name: 'new2', label: 'Takrorlang', type: 'password', required: true },
  ], v => {
    if (v.new !== v.new2) { toast('Parollar mos emas'); return false; }
    api('/api/password', { method: 'POST', body: JSON.stringify({ old: v.old, new: v.new }) }).then(() => { closeModal(); toast('Parol oʻzgartirildi'); }).catch(e => toast(e.message));
    return false;
  });
  window.addEventListener('hashchange', route);
  let r = null;
  try { r = await api('/api/me'); } catch { authCard('<h2>Server bilan aloqa yoʻq</h2><p class="muted">server.ps1 ishga tushirilganini tekshiring.</p>'); return; }
  demoMode = !!r.demo; setupNeedCode = !!r.needCode;
  if (r.setup) showSetup(); else if (!r.user) showLogin(); else await start(r);
}
init();
