// Brickly: kvartira rejasini jihozlash — xonalarni aniqlash, avto mebel, GLB modellar
import * as THREE from 'three';

/* ---------- Xonalarni devorlardan aniqlash (0.1 m to'r, eshik tirqishlarini yopib) ---------- */
export function detectRooms(plan) {
  const walls = (plan.walls || []).map(w => Array.isArray(w) ? w : [w.x1, w.y1, w.x2, w.y2]);
  if (walls.length < 3) return [];
  const C = 0.1, R = 0.55; // R: 1.1 m gacha tirqish yopiladi
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [a, b, c, d] of walls) { minX = Math.min(minX, a, c); maxX = Math.max(maxX, a, c); minY = Math.min(minY, b, d); maxY = Math.max(maxY, b, d); }
  const ox = minX - 1, oy = minY - 1, W = Math.ceil((maxX - minX + 2) / C), H = Math.ceil((maxY - minY + 2) / C);
  const g = new Uint8Array(W * H); // 0 bo'sh, 1 devor, 2 tashqari, 3+ xonalar
  const rc = Math.ceil(R / C);
  for (const [x1, y1, x2, y2] of walls) {
    const L = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.ceil(L / 0.05));
    for (let i = 0; i <= n; i++) {
      const px = Math.round((x1 + (x2 - x1) * i / n - ox) / C), py = Math.round((y1 + (y2 - y1) * i / n - oy) / C);
      for (let dy = -rc; dy <= rc; dy++) for (let dx = -rc; dx <= rc; dx++) {
        if (dx * dx + dy * dy > rc * rc) continue;
        const X = px + dx, Y = py + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) g[Y * W + X] = 1;
      }
    }
  }
  const flood = (start, mark, cb) => {
    const st = [start]; g[start] = mark;
    while (st.length) {
      const k = st.pop(); cb?.(k); const x = k % W, y = (k / W) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx; if (g[j] === 0) { g[j] = mark; st.push(j); }
      }
    }
  };
  flood(0, 2);
  const rooms = []; let id = 3;
  for (let k = 0; k < g.length; k++) {
    if (g[k] !== 0) continue;
    let n = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, sx = 0, sy = 0;
    flood(k, id++ % 250 + 3, j => { const x = j % W, y = (j / W) | 0; n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
    if (n * C * C < 0.25) continue;
    const rect = [ox + x0 * C - R + 0.1, oy + y0 * C - R + 0.1, ox + (x1 + 1) * C + R - 0.1, oy + (y1 + 1) * C + R - 0.1];
    const fill = n / ((x1 - x0 + 1) * (y1 - y0 + 1));
    const area = (rect[2] - rect[0]) * (rect[3] - rect[1]) * Math.min(1, fill + 0.08);
    rooms.push({ rect, area, x: ox + (sx / n + 0.5) * C, y: oy + (sy / n + 0.5) * C });
  }
  // nom: AI yorlig'i bo'lsa — undan, bo'lmasa xonalar soni va maydon bo'yicha
  const sp = plan.spaces || [];
  if (sp.length) {
    for (const r of rooms) {
      const hit = sp.find(s => s.x >= r.rect[0] && s.x <= r.rect[2] && s.y >= r.rect[1] && s.y <= r.rect[3]);
      r.name = hit?.name || 'Xona';
    }
  } else {
    // eng kattalari — yashash xonalari, keyin oshxona, qolgani — hammom/dahliz
    const sorted = [...rooms].sort((a, b) => b.area - a.area);
    const N = Math.max(1, Math.min(plan.rooms || 1, sorted.length - 1));
    sorted.slice(0, N).forEach((r, i) => { r.name = N === 1 ? 'Xona' : i === 0 ? 'Mehmonxona' : 'Yotoqxona'; });
    const rest = sorted.slice(N);
    const kit = rest.filter(r => r.area >= 5).reduce((a, b) => !a || Math.abs(b.area - 9) < Math.abs(a.area - 9) ? b : a, null);
    if (kit) kit.name = 'Oshxona';
    let baths = 0;
    rest.filter(r => !r.name).sort((a, b) => a.area - b.area).forEach(r => {
      r.name = r.area < 7 ? (baths++ ? 'Hojatxona' : 'Hammom') : 'Dahliz';
    });
  }
  return rooms;
}

/* ---------- Avto jihozlash: xona turi → mebel joylashuvi ---------- */
const kindOf = n => {
  n = String(n || '').toLowerCase();
  if (/oshxona|kuxn|kitchen/.test(n)) return 'kitchen';
  if (/mehmon|zal|living|gost/.test(n)) return 'living';
  if (/yotoq|bolalar|spal|bed/.test(n)) return 'bed';
  if (/hammom|vanna|sanuzel|bath/.test(n)) return 'bath';
  if (/hojat|wc|tualet/.test(n)) return 'wc';
  if (/dahliz|koridor|holl|hall|prixo/.test(n)) return 'hall';
  if (/balkon|lodj/.test(n)) return 'balcony';
  if (/kiyim|garderob/.test(n)) return 'closet';
  if (/^xona/.test(n)) return 'studio';
  return '';
};
let seq = 0; const fid = () => 'f' + Date.now().toString(36) + (seq++).toString(36);

export function autoFurnish(plan) {
  const out = [];
  for (const r of detectRooms(plan)) {
    const k = kindOf(r.name);
    const [x0, y0, x1, y1] = [r.rect[0] + 0.08, r.rect[1] + 0.08, r.rect[2] - 0.08, r.rect[3] - 0.08];
    const w = x1 - x0, h = y1 - y0, horiz = w >= h, L = horiz ? w : h, S = horiz ? h : w;
    // lokal (u — uzun tomon bo'ylab, v — ko'ndalang); face A: v=0 devoriga orqasi bilan, B: v=S devoriga
    const put = (kind, u, v, face = 'A', extra = {}) => out.push({
      id: fid(), kind, x: horiz ? x0 + u : x0 + v, y: horiz ? y0 + v : y0 + u,
      rot: horiz ? (face === 'A' ? 0 : Math.PI) : (face === 'A' ? Math.PI / 2 : -Math.PI / 2), ...extra,
    });
    if (k === 'living' && S >= 2.4) {
      put('rug', L / 2, S / 2 + 0.15); put('sofa', L / 2, S - 0.47, 'B'); put('tv', L / 2, 0.22);
      if (S >= 3) put('coffee', L / 2, S - 1.45);
      if (L >= 4) put('armchair', L / 2 + 1.65, S - 0.6, 'B');
      if (L >= 3) put('plant', L - 0.3, 0.3);
    } else if (k === 'bed' && S >= 2.3) {
      put('bed', L / 2, 1.05, 'A');
      if (L >= 2.8) { put('nightstand', L / 2 - 1.08, 0.22); put('nightstand', L / 2 + 1.08, 0.22); }
      if (S >= 3.35) put('wardrobe', Math.min(L - 0.85, L / 2 + 1.2), S - 0.31, 'B');
      else if (L >= 4) put('wardrobe', L - 0.85, 0.31);
    } else if (k === 'studio' && S >= 2.3) {
      if (L >= 4.2) { put('bed', L * 0.27, 1.05, 'A'); put('nightstand', L * 0.27 + 1.08, 0.22); put('sofa', L * 0.72, S - 0.47, 'B'); put('rug', L * 0.72, S - 1.3); }
      else { put('bed', L / 2, 1.05, 'A'); if (S >= 3.4) put('wardrobe', L / 2, S - 0.31, 'B'); }
    } else if (k === 'kitchen' && S >= 1.7) {
      const len = Math.min(L - 0.1, 3.2); put('kitchen', 0.05 + len / 2, 0.31, 'A', { len });
      if (S >= 2.6 && L >= 2.4) put('dining', L * 0.55, S - 0.95);
    } else if (k === 'bath') {
      if (L >= 1.75 && S >= 1.4) put('bathtub', 0.87, 0.39); else put('shower', 0.47, 0.47);
      if (L >= 2) put('sink', L - 0.35, S - 0.24, 'B');
      if (L >= 2.4 || S >= 2) put('toilet', L - 0.35, 0.34);
    } else if (k === 'wc') put('toilet', L / 2, 0.34);
    else if (k === 'hall' && S >= 1.2) put('shoes', Math.min(0.6, L / 2), 0.19);
    else if (k === 'balcony' && S >= 0.9) { put('chair', 0.5, S / 2); put('sidetable', 1.05, S / 2); }
    else if (k === 'closet') put('wardrobe', L / 2, 0.31);
  }
  return out;
}

/* ---------- Protsedura mebel modellari (old tomoni +z, markaz 0,0) ---------- */
const MAT = {};
const mat = (key, color, rough = 0.7, metal = 0) => MAT[key] ||= new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
const FAB = () => mat('fab', 0x7b8a99, 0.95), FAB2 = () => mat('fab2', 0xd9cfc1, 0.95), WOOD = () => mat('wood', 0x9b7651, 0.6),
  DARK = () => mat('dark', 0x2a2f38, 0.5), WHITE = () => mat('white', 0xf4f4f2, 0.25), CER = () => mat('cer', 0xffffff, 0.12),
  STEEL = () => mat('steel', 0xb8c0c8, 0.3, 0.8), LEAF = () => mat('leaf', 0x4f8a4b, 0.8), RUG = () => mat('rug', 0xcbb79a, 1), BED = () => mat('bed', 0xf1ede6, 0.9);
function B(g, w, h, d, m, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y + h / 2, z); o.castShadow = o.receiveShadow = true; o.userData.own = true; g.add(o); return o;
}
function Cyl(g, r, h, m, x = 0, y = 0, z = 0, seg = 20) {
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); o.position.set(x, y + h / 2, z); o.castShadow = o.receiveShadow = true; o.userData.own = true; g.add(o); return o;
}
const MODELS = {
  sofa(g) { B(g, 2.1, 0.42, 0.9, FAB()); B(g, 2.1, 0.45, 0.2, FAB(), 0, 0.42, -0.35); B(g, 0.18, 0.25, 0.9, FAB(), -0.96, 0.42); B(g, 0.18, 0.25, 0.9, FAB(), 0.96, 0.42); B(g, 0.85, 0.12, 0.62, FAB2(), -0.43, 0.42, 0.08); B(g, 0.85, 0.12, 0.62, FAB2(), 0.43, 0.42, 0.08); },
  armchair(g) { B(g, 0.85, 0.42, 0.85, FAB()); B(g, 0.85, 0.42, 0.18, FAB(), 0, 0.42, -0.33); B(g, 0.15, 0.22, 0.85, FAB(), -0.35, 0.42); B(g, 0.15, 0.22, 0.85, FAB(), 0.35, 0.42); },
  coffee(g) { B(g, 1.1, 0.05, 0.6, WOOD(), 0, 0.36); for (const sx of [-0.5, 0.5]) for (const sz of [-0.25, 0.25]) B(g, 0.05, 0.36, 0.05, DARK(), sx, 0, sz); },
  tv(g) { B(g, 1.7, 0.45, 0.4, WOOD()); B(g, 1.45, 0.82, 0.05, DARK(), 0, 0.62, -0.08); },
  rug(g) { const o = B(g, 2.4, 0.015, 1.7, RUG()); o.castShadow = false; },
  plant(g) { Cyl(g, 0.17, 0.35, WHITE()); const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 1), LEAF()); s.position.y = 0.75; s.castShadow = true; s.userData.own = true; g.add(s); },
  bed(g) { B(g, 1.7, 0.3, 2.1, WOOD()); B(g, 1.62, 0.22, 2.0, BED(), 0, 0.3, 0.03); B(g, 1.7, 0.6, 0.08, WOOD(), 0, 0.3, -1.01); B(g, 0.6, 0.12, 0.38, CER(), -0.4, 0.52, -0.72); B(g, 0.6, 0.12, 0.38, CER(), 0.4, 0.52, -0.72); B(g, 1.64, 0.05, 1.2, FAB(), 0, 0.52, 0.35); },
  nightstand(g) { B(g, 0.45, 0.5, 0.4, WOOD()); Cyl(g, 0.08, 0.3, WHITE(), 0, 0.5, 0); },
  wardrobe(g) { B(g, 1.6, 2.2, 0.6, WHITE()); B(g, 0.02, 2.0, 0.01, DARK(), 0, 0.1, 0.305); },
  kitchen(g, it) { const L = it.len || 2.4; B(g, L, 0.86, 0.6, WHITE()); B(g, L, 0.04, 0.62, DARK(), 0, 0.86); B(g, L, 0.7, 0.35, WHITE(), 0, 1.45, -0.13);
    B(g, 0.6, 1.85, 0.65, STEEL(), L / 2 - 0.3, 0, 0); B(g, 0.5, 0.02, 0.4, STEEL(), -L / 4, 0.9, 0); Cyl(g, 0.012, 0.3, STEEL(), -L / 4, 0.9, -0.2, 8); },
  dining(g) { B(g, 1.2, 0.04, 0.8, WOOD(), 0, 0.72); for (const sx of [-0.55, 0.55]) for (const sz of [-0.35, 0.35]) B(g, 0.05, 0.72, 0.05, WOOD(), sx, 0, sz);
    for (const [cx, cz, r] of [[-0.3, -0.62, 0], [0.3, -0.62, 0], [-0.3, 0.62, Math.PI], [0.3, 0.62, Math.PI]]) { const c = new THREE.Group(); MODELS.chair(c); c.position.set(cx, 0, cz); c.rotation.y = r; g.add(c); } },
  chair(g) { B(g, 0.42, 0.04, 0.42, WOOD(), 0, 0.45); B(g, 0.42, 0.42, 0.04, WOOD(), 0, 0.45, -0.19); for (const sx of [-0.18, 0.18]) for (const sz of [-0.18, 0.18]) B(g, 0.035, 0.45, 0.035, DARK(), sx, 0, sz); },
  sidetable(g) { Cyl(g, 0.25, 0.04, WOOD(), 0, 0.55); Cyl(g, 0.03, 0.55, DARK()); },
  bathtub(g) { B(g, 1.7, 0.55, 0.75, CER()); const w = B(g, 1.55, 0.02, 0.6, mat('water', 0x9fd3ea, 0.05), 0, 0.5); w.castShadow = false; },
  shower(g) { B(g, 0.9, 0.06, 0.9, CER()); const gl = B(g, 0.9, 1.9, 0.02, mat('sglass', 0xcfe8f5, 0.05), 0, 0.06, 0.44); gl.material.transparent = true; gl.material.opacity = 0.35; gl.castShadow = false; },
  sink(g) { B(g, 0.6, 0.8, 0.45, WOOD()); B(g, 0.62, 0.08, 0.47, CER(), 0, 0.8); B(g, 0.5, 0.65, 0.02, mat('mirror', 0xdfe9f0, 0.02, 0.9), 0, 1.15, -0.22); },
  toilet(g) { B(g, 0.38, 0.4, 0.22, CER(), 0, 0, -0.2); Cyl(g, 0.19, 0.4, CER(), 0, 0, 0.05); B(g, 0.4, 0.35, 0.16, CER(), 0, 0.4, -0.25); },
  shoes(g) { B(g, 1.0, 0.9, 0.35, WHITE()); B(g, 0.6, 0.8, 0.02, mat('mirror', 0xdfe9f0, 0.02, 0.9), 0, 1.2, -0.17); },
};

/* ---------- GLB yuklovchi (Draco va meshopt siqilgan fayllar ham) ---------- */
let loaderP = null; const glbCache = new Map();
async function getLoader() {
  return loaderP ||= (async () => {
    const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/DRACOLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]);
    const l = new GLTFLoader();
    const d = new DRACOLoader(); d.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/'); l.setDRACOLoader(d);
    l.setMeshoptDecoder(MeshoptDecoder); return l;
  })();
}
function loadGlb(url) {
  if (!glbCache.has(url)) glbCache.set(url, getLoader().then(l => new Promise((ok, no) => l.load(url, g => ok(g.scene), undefined, no))));
  return glbCache.get(url);
}

/* ---------- Mebel qatlami: chizish, tanlash, surish ---------- */
export function createFurnitureLayer({ parent, camera, dom, controls, onChange, onSelect }) {
  const root = new THREE.Group(); parent.add(root);
  let items = [], editable = false, sel = null, drag = null, gen = 0;
  const box = new THREE.BoxHelper(undefined, 0xf97316); box.visible = false; parent.add(box);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
  const objOf = it => root.children.find(o => o.userData.item === it);
  const place = (o, it) => { o.position.set(it.x, 0, it.y); o.rotation.y = it.rot || 0; };
  const outline = () => { const o = sel && objOf(sel); box.visible = !!o && root.visible; if (o) box.setFromObject(o); };
  async function build(it, my) {
    const o = new THREE.Group(); o.userData.item = it; place(o, it); root.add(o);
    if (it.kind === 'glb') {
      try {
        const src = (await loadGlb(it.url)).clone(true); if (my !== gen) return;
        src.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
        const bb = new THREE.Box3().setFromObject(src), size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
        // o'lcham noma'lum bo'lsa (sm yoki juda kichik) — 1.6 m ga moslash
        if (!it.s) { const mx = Math.max(size.x, size.z); it.s = mx > 0.15 && mx < 6 ? 1 : 1.6 / (mx || 1); }
        src.position.set(-c.x, -bb.min.y, -c.z); const holder = new THREE.Group(); holder.add(src); holder.scale.setScalar(it.s); o.add(holder);
      } catch (e) { console.warn('GLB yuklanmadi', it.url, e); B(o, 0.6, 0.6, 0.6, mat('err', 0xf87171, 0.8)); }
    } else (MODELS[it.kind] || MODELS.coffee)(o, it);
    if (sel === it) outline();
  }
  const clear = () => { for (const o of [...root.children]) { root.remove(o); o.traverse(x => { if (x.userData.own) x.geometry.dispose(); }); } };
  function select(it) { sel = it; outline(); onSelect?.(it); }
  function setItems(list) { gen++; clear(); items = list || []; select(null); for (const it of items) build(it, gen); }
  const changed = () => onChange?.(items);
  const setNdc = e => { const r = dom.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); };
  const pick = e => { setNdc(e); let o = ray.intersectObjects(root.children, true)[0]?.object; while (o && !o.userData.item) o = o.parent; return o; };
  const toLocal = e => { setNdc(e); if (!ray.ray.intersectPlane(floor, hitP)) return null; return root.worldToLocal(hitP.clone()); };
  const down = e => {
    if (!editable || e.button !== 0) return;
    const o = pick(e); if (!o) { select(null); return; }
    select(o.userData.item); const p = toLocal(e); if (!p) return;
    drag = { it: o.userData.item, dx: o.position.x - p.x, dz: o.position.z - p.z, moved: false };
    controls.enabled = false; dom.setPointerCapture?.(e.pointerId);
  };
  const move = e => {
    if (!drag) { if (editable) dom.style.cursor = pick(e) ? 'grab' : ''; return; }
    const p = toLocal(e); if (!p) return;
    drag.it.x = Math.round((p.x + drag.dx) * 100) / 100; drag.it.y = Math.round((p.z + drag.dz) * 100) / 100; drag.moved = true;
    place(objOf(drag.it), drag.it); outline(); dom.style.cursor = 'grabbing';
  };
  const up = () => { if (!drag) return; const m = drag.moved; drag = null; controls.enabled = true; dom.style.cursor = ''; if (m) changed(); };
  dom.addEventListener('pointerdown', down); dom.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  return {
    setItems, get items() { return items; }, get selected() { return sel; },
    setVisible(v) { root.visible = v; outline(); },
    setEditable(v) { editable = v; if (!v) select(null); dom.style.cursor = ''; },
    add(it) { it.id ||= fid(); items.push(it); build(it, gen).then(() => select(it)); changed(); },
    rotate(deg) { if (!sel) return; sel.rot = ((sel.rot || 0) + deg * Math.PI / 180) % (Math.PI * 2); place(objOf(sel), sel); outline(); changed(); },
    scale(f) { if (!sel || sel.kind !== 'glb') return; sel.s = Math.max(0.01, (sel.s || 1) * f); objOf(sel).children[0]?.scale.setScalar(sel.s); outline(); changed(); },
    remove() { if (!sel) return; const o = objOf(sel); root.remove(o); items.splice(items.indexOf(sel), 1); select(null); changed(); },
    dispose() { dom.removeEventListener('pointerdown', down); dom.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); clear(); parent.remove(root); parent.remove(box); },
  };
}
