// Brickly 3D: bino (statuslar bilan) va chizma → 3D
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createFurnitureLayer, autoFurnish } from './furniture.js';

const COLORS = { free: 0x22c55e, booked: 0xf59e0b, sold: 0xef4444, blocked: 0x94a3b8 };

function baseScene(container, bg = 0xdbe7f3) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.display = 'block';
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bg);
  scene.fog = new THREE.Fog(bg, 250, 600);
  const camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 2000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(80, 140, 60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, far: 500 });
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshStandardMaterial({ color: 0xc9d8c4, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  let raf = 0, alive = true;
  const loop = () => { if (!alive) return; controls.update(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); };
  loop();
  const ro = new ResizeObserver(() => {
    const w = container.clientWidth, h = container.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  });
  ro.observe(container);
  const dispose = () => {
    alive = false; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose();
    scene.traverse(o => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach(x => { x.map?.dispose?.(); x.dispose(); }); });
    renderer.dispose(); renderer.domElement.remove();
  };
  return { renderer, scene, camera, controls, dispose };
}

function label(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(15,23,42,.85)'; g.beginPath(); g.roundRect(8, 8, 240, 80, 18); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 44px Inter, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 50);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(10, 3.75, 1); return s;
}

/* ---------- Premium bino: fasad, shisha, balkonlar, osmon, kun/tun, qavat ochish ---------- */
const lerp = (a, b, t) => a + (b - a) * t;
const easeIO = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
function hash01(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; }

// soat, osmon tepasi, ufq, quyosh rangi, quyosh kuchi, atrof yorugʻligi, tun (0..1), ekspozitsiya
const SKY = [
  [0, 0x070b1a, 0x1b2546, 0x8fa6ff, 0.25, 0.22, 1, 0.95],
  [5, 0x0d1430, 0x3a3f66, 0x9fb0ff, 0.3, 0.26, 0.9, 0.95],
  [6.5, 0x3a4a7a, 0xf0a886, 0xffa066, 1.1, 0.5, 0.45, 1],
  [9, 0x4f86d4, 0xcfe2f5, 0xfff0dc, 2.0, 0.7, 0, 0.95],
  [13, 0x3f7fd6, 0xd9e8f6, 0xffffff, 2.3, 0.72, 0, 0.92],
  [17, 0x5a7fc4, 0xf2d2a4, 0xffcc8e, 1.9, 0.65, 0.05, 0.95],
  [19, 0x34406e, 0xec9468, 0xff8a4c, 1.0, 0.5, 0.5, 1],
  [20.5, 0x0f1833, 0x2d3a66, 0xa0b4ff, 0.35, 0.28, 0.95, 0.95],
  [24, 0x070b1a, 0x1b2546, 0x8fa6ff, 0.25, 0.22, 1, 0.95],
];
function skyAt(hour) {
  const h = ((hour % 24) + 24) % 24; let i = 0;
  while (i < SKY.length - 2 && SKY[i + 1][0] <= h) i++;
  const a = SKY[i], b = SKY[i + 1], t = (h - a[0]) / (b[0] - a[0]);
  const c = (x, y) => new THREE.Color(x).lerp(new THREE.Color(y), t);
  return { top: c(a[1], b[1]), hor: c(a[2], b[2]), sun: c(a[3], b[3]), sunI: lerp(a[4], b[4], t), hemiI: lerp(a[5], b[5], t), night: lerp(a[6], b[6], t), exp: lerp(a[7], b[7], t) };
}

function tagSprite(text, { bg = 'rgba(255,255,255,.94)', fg = '#0f172a', w = 4.2 } = {}) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.roundRect(6, 10, 244, 76, 38); g.fill();
  g.fillStyle = fg; g.font = '600 46px Inter, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false }));
  s.scale.set(w, w * 0.375, 1); s.renderOrder = 10; return s;
}

export function createBuildingView(container, project, { onPick, onHover } = {}) {
  const FH = 3.2, AW = 6.2, AD = 9, COR = 2.4, GAP = 18, PODIUM = 0.7, LIFT = 13;

  /* --- renderer, sahna, kamera --- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement); renderer.domElement.style.display = 'block';
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(renderer), 0.04);
  scene.environment = envRT.texture;
  const camera = new THREE.PerspectiveCamera(38, container.clientWidth / container.clientHeight, 0.5, 5000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.48; controls.minDistance = 10; controls.maxDistance = 1100;

  /* --- osmon gumbazi --- */
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 hor; varying vec3 vP; void main(){ float h = clamp(vP.y, 0.0, 1.0); vec3 c = mix(hor, top, pow(h, 0.55)); if (vP.y < 0.0) c = hor * 0.8; gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), skyMat);
  sky.renderOrder = -1; scene.add(sky);
  scene.fog = new THREE.Fog(0xcfe2f5, 300, 1300);

  const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x6b6150, 1); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun); scene.add(sun.target);

  /* --- materiallar --- */
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const MAT = {
    slab: new THREE.MeshStandardMaterial({ color: 0xeae5dc, roughness: 0.72 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xcdbca2, roughness: 0.62 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.35, metalness: 0.6 }),
    podium: new THREE.MeshStandardMaterial({ color: 0x8b8378, roughness: 0.8 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x86a0b6, metalness: 0.25, roughness: 0.06, transparent: true, opacity: 0.45, envMapIntensity: 1.6, clearcoat: 1 }),
    inter: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    strip: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    rail: new THREE.MeshStandardMaterial({ color: 0xc4d6e3, metalness: 0.1, roughness: 0.1, transparent: true, opacity: 0.35, depthWrite: false }),
    tile: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xf8f6f2, roughness: 0.8 }),
    corr: new THREE.MeshStandardMaterial({ color: 0xb8bec8, roughness: 0.9 }),
    pick: new THREE.MeshBasicMaterial({ visible: false }),
  };
  const SHADOW = { slab: 1, stone: 1, dark: 1, podium: 1, wall: 1 };
  const parts = Object.fromEntries(Object.keys(MAT).map(k => [k, []]));
  const add = (k, x, y, z, sx, sy, sz, o = {}) => parts[k].push({ x, y, z, sx, sy, sz, ...o });

  /* --- bloklar geometriyasi --- */
  const blocks = project.blocks.map(b => {
    const two = b.perFloor > 3, front = two ? Math.ceil(b.perFloor / 2) : b.perFloor;
    return { b, two, front, back: b.perFloor - front, W: front * AW, D: two ? AD * 2 + COR : AD };
  });
  const totalW = Math.max(10, blocks.reduce((s, k) => s + k.W, 0) + GAP * Math.max(0, blocks.length - 1));
  let cx = -totalW / 2; blocks.forEach(k => { k.x0 = cx; cx += k.W + GAP; });
  const maxD = Math.max(AD, ...blocks.map(k => k.D));
  const maxFloors = Math.max(1, ...project.blocks.map(b => b.floors));
  const H = PODIUM + maxFloors * FH;
  const aptInfo = new Map();
  const labels = [];

  for (const k of blocks) {
    const { b, W, D, x0 } = k, mid = x0 + W / 2;
    add('podium', mid, PODIUM / 2, 0, W + 3, PODIUM, D + 3);
    for (let f = 1; f <= b.floors; f++) {
      const y0 = PODIUM + (f - 1) * FH;
      add('slab', mid, y0, 0, W + 0.7, 0.34, D + 0.7, { floor: f });
      add('stone', x0 + 0.25, y0 + FH / 2, 0, 0.5, FH, D + 0.3, { floor: f });
      add('stone', x0 + W - 0.25, y0 + FH / 2, 0, 0.5, FH, D + 0.3, { floor: f });
      for (let c = 0; c <= k.front; c++) {
        add('stone', x0 + c * AW, y0 + FH / 2, D / 2 + 0.05, 0.42, FH, 0.6, { floor: f });
        add('stone', x0 + c * AW, y0 + FH / 2, -D / 2 - 0.05, 0.42, FH, 0.6, { floor: f });
      }
      if (k.two) {
        add('corr', mid, y0 + 0.2, 0, W - 0.6, 0.06, COR - 0.3, { floor: f, onlyOpen: true });
        for (let c = k.back; c < k.front; c++) add('stone', x0 + W - c * AW - AW / 2, y0 + FH / 2, -D / 2 + 0.2, AW - 0.1, FH, 0.3, { floor: f });
      } else {
        add('stone', mid, y0 + FH / 2, -D / 2 + 0.2, W, FH, 0.3, { floor: f });
      }
    }
    const top = b.floors + 1, yR = PODIUM + b.floors * FH;
    add('slab', mid, yR + 0.15, 0, W + 1.0, 0.6, D + 1.0, { floor: top, roof: b.floors });
    add('dark', mid, yR + 0.55, 0, W + 1.1, 0.22, D + 1.1, { floor: top, roof: b.floors });
    add('stone', mid, yR + 1.9, 0, Math.min(W * 0.35, 12), 3, D * 0.45, { floor: top, roof: b.floors });
    const lb = tagSprite('Blok ' + b.name, { bg: 'rgba(15,23,42,.82)', fg: '#fff', w: 9 });
    lb.userData = { x: mid, y: yR + 7, floor: top, roof: b.floors }; scene.add(lb); labels.push(lb);

    for (const a of b.apartments) {
      let row = 0, col = a.idx;
      if (k.two && a.idx >= k.front) { row = 1; col = a.idx - k.front; }
      const face = row === 0 ? 1 : -1;
      const x = row === 0 ? x0 + col * AW + AW / 2 : x0 + W - col * AW - AW / 2;
      const zF = face * D / 2, zC = row === 0 ? D / 2 - AD / 2 : -D / 2 + AD / 2;
      const y0 = PODIUM + (a.floor - 1) * FH, fl = a.floor;
      add('pick', x, y0 + FH / 2, zC, AW, FH, AD, { floor: fl, apt: a });
      add('glass', x, y0 + FH / 2 + 0.12, zF - face * 0.25, AW - 0.5, FH - 0.6, 0.06, { floor: fl, apt: a, hideOpen: true });
      add('inter', x, y0 + FH / 2 + 0.12, zF - face * 0.9, AW - 0.6, FH - 0.7, 0.04, { floor: fl, apt: a, hideOpen: true });
      add('dark', x, y0 + FH / 2 + 0.12, zF - face * 0.2, 0.08, FH - 0.6, 0.1, { floor: fl, hideOpen: true });
      add('strip', x, y0 + 0.24, zF + face * 0.3, AW - 0.7, 0.09, 0.05, { floor: fl, apt: a });
      if (a.floor > 1 && col % 2 === 0) {
        add('slab', x, y0 + 0.06, zF + face * 0.9, AW * 0.72, 0.2, 1.4, { floor: fl });
        add('rail', x, y0 + 0.66, zF + face * 1.58, AW * 0.72, 1.0, 0.05, { floor: fl });
        add('dark', x, y0 + 1.17, zF + face * 1.58, AW * 0.72, 0.06, 0.09, { floor: fl });
      }
      add('tile', x, y0 + 0.2, zC, AW - 0.4, 0.06, AD - 0.4, { floor: fl, apt: a, onlyOpen: true });
      add('wall', x - AW / 2 + 0.1, y0 + 0.75, zC, 0.14, 1.1, AD - 0.2, { floor: fl, onlyOpen: true });
      add('wall', x + AW / 2 - 0.1, y0 + 0.75, zC, 0.14, 1.1, AD - 0.2, { floor: fl, onlyOpen: true });
      aptInfo.set(a.id, { x, y: y0 + FH / 2, z: zC, face, floor: fl, a, rnd: hash01(a.id) });
    }
  }

  const meshes = {};
  for (const k of Object.keys(parts)) {
    if (!parts[k].length) continue;
    const m = new THREE.InstancedMesh(unit, MAT[k], parts[k].length);
    m.castShadow = !!SHADOW[k]; m.receiveShadow = k !== 'inter' && k !== 'strip' && k !== 'pick';
    if (k === 'glass' || k === 'rail') m.castShadow = false;
    m.frustumCulled = false; scene.add(m); meshes[k] = m;
  }

  /* --- landshaft --- */
  const env = [];
  const envMesh = (geo, mat, o = {}) => { const m = new THREE.Mesh(geo, mat); Object.assign(m.position, o.p || {}); m.receiveShadow = true; scene.add(m); env.push(m); return m; };
  const ground = envMesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: 0x7f9964, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  envMesh(new THREE.BoxGeometry(totalW + 46, 0.1, maxD + 30), new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.9 }), { p: { y: 0.05 } });
  const roadZ = maxD / 2 + 26;
  envMesh(new THREE.BoxGeometry(totalW + 900, 0.06, 12), new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.85 }), { p: { y: 0.03, z: roadZ } });
  envMesh(new THREE.BoxGeometry(totalW + 900, 0.18, 3.5), new THREE.MeshStandardMaterial({ color: 0xbdb5a8, roughness: 0.9 }), { p: { y: 0.09, z: roadZ - 7.7 } });
  const dashN = Math.ceil((totalW + 900) / 9);
  const dash = new THREE.InstancedMesh(unit, new THREE.MeshBasicMaterial({ color: 0xe8e8e0 }), dashN);
  const T = new THREE.Matrix4();
  for (let i = 0; i < dashN; i++) { T.compose(new THREE.Vector3(-(totalW + 900) / 2 + i * 9, 0.07, roadZ), new THREE.Quaternion(), new THREE.Vector3(3.5, 0.02, 0.22)); dash.setMatrixAt(i, T); }
  scene.add(dash); env.push(dash);

  const treePos = [];
  for (let x = -totalW / 2 - 26; x <= totalW / 2 + 26; x += 9) { treePos.push([x, maxD / 2 + 16]); treePos.push([x + 4, -maxD / 2 - 16]); }
  for (let i = 0; i < blocks.length - 1; i++) { const gx = blocks[i].x0 + blocks[i].W + GAP / 2; for (let z = -maxD / 2 + 3; z <= maxD / 2 - 3; z += 8) treePos.push([gx, z]); }
  for (const s of [-1, 1]) for (let z = -maxD / 2 - 10; z <= maxD / 2 + 10; z += 9) treePos.push([s * (totalW / 2 + 18), z]);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.25, 2.4, 6), new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 1 }), treePos.length);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.9, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }), treePos.length);
  treePos.forEach(([x, z], i) => {
    const r = hash01(x * 7 + z), s = 0.8 + r * 0.6;
    T.compose(new THREE.Vector3(x, 1.2, z), new THREE.Quaternion(), new THREE.Vector3(1, s, 1)); trunk.setMatrixAt(i, T);
    T.compose(new THREE.Vector3(x, 2.4 * s + 1.4 * s, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r * 6, 0)), new THREE.Vector3(s, s * 1.15, s)); crown.setMatrixAt(i, T);
    crown.setColorAt(i, new THREE.Color().setHSL(0.27 + r * 0.06, 0.38, 0.28 + r * 0.1));
  });
  for (const m of [trunk, crown]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); env.push(m); }

  const lampXs = []; for (let x = -totalW / 2 - 30; x <= totalW / 2 + 30; x += 18) lampXs.push(x);
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.12, 6, 6), MAT.dark, lampXs.length);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffc77a, emissiveIntensity: 0 });
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.18, 0.4), lampMat, lampXs.length);
  lampXs.forEach((x, i) => {
    T.compose(new THREE.Vector3(x, 3, roadZ - 6.6), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)); pole.setMatrixAt(i, T);
    T.compose(new THREE.Vector3(x, 6, roadZ - 6.2), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)); head.setMatrixAt(i, T);
  });
  scene.add(pole, head); env.push(pole, head);

  const cityN = 90;
  const city = new THREE.InstancedMesh(unit, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), cityN);
  for (let i = 0; i < cityN; i++) {
    const r1 = hash01('c' + i), r2 = hash01('d' + i), r3 = hash01('e' + i);
    const ang = Math.PI * (0.9 + r1 * 1.2), dist = Math.max(totalW, 120) * 1.8 + 220 + r2 * 420;
    const h = 12 + r3 * r3 * 90, w = 14 + r2 * 22;
    T.compose(new THREE.Vector3(Math.cos(ang) * dist, h / 2, Math.sin(ang) * dist), new THREE.Quaternion(), new THREE.Vector3(w, h, w * (0.7 + r1 * 0.6)));
    city.setMatrixAt(i, T); city.setColorAt(i, new THREE.Color().setHSL(0.6, 0.1, 0.42 + r1 * 0.12));
  }
  scene.add(city); env.push(city);

  /* --- holat --- */
  let filter = null, selected = null, hover = null, cutN = Infinity, openF = null, liftK = 0, liftTarget = 0, night = 0, numTags = [];
  const liftOf = fl => (openF == null || fl == null || fl <= openF) ? 0 : liftK * (LIFT + (fl - openF) * 1.1);
  const shown = it => {
    const cf = it.roof ?? it.floor;
    if (cf != null && cf > cutN) return false;
    const onOpen = openF != null && it.floor === openF && liftK > 0.02;
    if (it.onlyOpen) return onOpen;
    if (it.hideOpen && onOpen) return false;
    return true;
  };
  const P = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4();
  function writeMatrices() {
    for (const k in meshes) {
      const m = meshes[k];
      parts[k].forEach((it, i) => {
        const v = shown(it);
        P.set(it.x, it.y + liftOf(it.floor), it.z); S.set(v ? it.sx : 0, v ? it.sy : 0, v ? it.sz : 0);
        M.compose(P, Q, S); m.setMatrixAt(i, M);
      });
      m.instanceMatrix.needsUpdate = true; m.boundingSphere = null; m.boundingBox = null;
    }
    for (const lb of labels) { lb.position.set(lb.userData.x, lb.userData.y + liftOf(lb.userData.floor), 0); lb.visible = cutN >= lb.userData.roof; }
    for (const t of numTags) t.position.y = t.userData.y + liftOf(t.userData.floor);
    placeHL(hoverHL, hover); placeHL(selHL, selected);
  }

  const C = new THREE.Color(), WARM = new THREE.Color(0xffcf8a), DAYIN = new THREE.Color(0x3a4350), OFF = new THREE.Color(0x15181d);
  function paintAll() {
    const fill = (k, fn) => { const m = meshes[k]; if (!m) return; parts[k].forEach((it, i) => m.setColorAt(i, fn(it.apt))); m.instanceColor.needsUpdate = true; };
    const on = a => !filter || filter(a);
    fill('glass', a => C.set(on(a) ? 0xffffff : 0x4a505a));
    fill('inter', a => {
      if (!on(a)) return C.copy(OFF);
      const info = aptInfo.get(a.id), bias = a.status === 'sold' ? 0.2 : a.status === 'free' ? -0.15 : 0;
      const lit = info.rnd < night * 0.8 + bias * night;
      return lit ? C.copy(WARM).multiplyScalar(0.55 + info.rnd * 0.7) : C.copy(DAYIN).lerp(OFF, night * 0.8);
    });
    fill('strip', a => C.set(on(a) ? COLORS[a.status] : 0x3a3f47));
    fill('tile', a => on(a) ? C.set(COLORS[a.status]).lerp(new THREE.Color(0xffffff), 0.45) : C.set(0x9aa0a8));
  }

  /* --- tanlash / hover belgisi --- */
  const hlGeo = new THREE.BoxGeometry(AW + 0.1, FH + 0.06, AD + 0.1);
  const mkHL = (color, op) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(hlGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, toneMapped: false })));
    g.add(new THREE.LineSegments(new THREE.EdgesGeometry(hlGeo), new THREE.LineBasicMaterial({ color, toneMapped: false })));
    g.visible = false; scene.add(g); return g;
  };
  const hoverHL = mkHL(0xffffff, 0.16), selHL = mkHL(0x3b82f6, 0.3);
  function placeHL(g, a) {
    const info = a && aptInfo.get(a.id);
    if (!info || info.floor > cutN) { g.visible = false; return; }
    g.visible = true; g.position.set(info.x, info.y + liftOf(info.floor), info.z);
  }

  /* --- kamera harakati --- */
  let fly = null;
  const flyTo = (pos, tgt, dur = 1.2) => { fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: tgt, s: performance.now(), dur: dur * 1000 }; };
  controls.addEventListener('start', () => { fly = null; });
  const homePos = () => new THREE.Vector3(totalW * 0.42 + 28, H * 0.72 + 16, totalW * 0.62 + H + 52);
  const homeTgt = () => new THREE.Vector3(0, H * 0.36, 0);
  camera.position.copy(homePos()).multiplyScalar(1.9).setY(H * 2.4 + 60);
  controls.target.copy(homeTgt());
  flyTo(homePos(), homeTgt(), 2.2);

  /* --- kun / tun --- */
  let hour = 14, envMats = null;
  function setTime(h) {
    hour = h; const s = skyAt(h);
    skyMat.uniforms.top.value.copy(s.top); skyMat.uniforms.hor.value.copy(s.hor);
    scene.fog.color.copy(s.hor);
    hemi.intensity = s.hemiI; hemi.color.copy(s.top).lerp(new THREE.Color(0xffffff), 0.6);
    sun.color.copy(s.sun); sun.intensity = s.sunI;
    let az, el;
    if (h >= 6 && h <= 19.6) { const t = (h - 6) / 13.6; az = lerp(-1.9, 1.9, t); el = Math.sin(Math.PI * t) * 1.0 + 0.1; }
    else { az = 0.7; el = 0.95; }
    const R = Math.max(totalW, maxD, H) + 60;
    sun.position.set(Math.cos(el) * Math.sin(az) * R * 2, Math.sin(el) * R * 2, Math.cos(el) * Math.cos(az) * R * 2);
    Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: R * 5 });
    sun.shadow.camera.updateProjectionMatrix();
    renderer.toneMappingExposure = s.exp;
    if (!envMats) { envMats = []; scene.traverse(o => { const m = o.material; if (m && 'envMapIntensity' in m && !envMats.includes(m)) { m.userData.envBase = m === MAT.glass ? 1.6 : 0.55; envMats.push(m); } }); }
    for (const m of envMats) m.envMapIntensity = m.userData.envBase * lerp(1, 0.1, s.night);
    lampMat.emissiveIntensity = s.night * 3.2;
    city.material.color.setScalar(lerp(1, 0.35, s.night));
    night = s.night; paintAll();
  }

  /* --- qavatni ochish --- */
  function clearTags() { numTags.forEach(t => { scene.remove(t); t.material.map.dispose(); t.material.dispose(); }); numTags = []; }
  function makeTags() {
    clearTags(); if (openF == null) return;
    for (const info of aptInfo.values()) {
      if (info.floor !== openF) continue;
      const t = tagSprite('№' + info.a.num + ' · ' + info.a.rooms + 'x', { w: 4.6 });
      t.userData = { y: info.y - FH / 2 + 2.2, floor: info.floor };
      t.position.set(info.x, t.userData.y, info.z); scene.add(t); numTags.push(t);
    }
  }
  function openFloor(n) {
    if (n == null || n >= maxFloors + 1) {
      if (openF == null) return; liftTarget = 0;
      flyTo(homePos(), homeTgt(), 1.3); return;
    }
    openF = n; liftK = 0; liftTarget = 1; makeTags(); writeMatrices();
    const yF = PODIUM + (n - 1) * FH, R = Math.max(totalW, maxD);
    flyTo(new THREE.Vector3(R * 0.2 + 10, yF + R * 0.72 + 45, maxD / 2 + R * 0.62 + 50), new THREE.Vector3(0, yF, 0), 1.4);
  }

  /* --- sichqoncha --- */
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), el = renderer.domElement;
  const hit = e => {
    const r = el.getBoundingClientRect();
    v2.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v2, camera);
    const h = ray.intersectObject(meshes.pick, false)[0];
    if (!h) return null;
    const it = parts.pick[h.instanceId];
    return shown(it) ? it.apt : null;
  };
  let down = null;
  el.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  el.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    selected = hit(e); placeHL(selHL, selected); onPick?.(selected);
  });
  el.addEventListener('pointermove', e => {
    const a = hit(e), r = el.getBoundingClientRect();
    if (a !== hover) { hover = a; placeHL(hoverHL, hover); el.style.cursor = a ? 'pointer' : 'grab'; }
    onHover?.(a, e.clientX - r.left, e.clientY - r.top);
  });
  el.addEventListener('pointerleave', () => { hover = null; placeHL(hoverHL, null); onHover?.(null); });

  /* --- sikl --- */
  let raf = 0, alive = true, last = performance.now();
  const loop = now => {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (liftK !== liftTarget) {
      liftK = liftTarget > liftK ? Math.min(1, liftK + dt / 0.9) : Math.max(0, liftK - dt / 0.7);
      if (liftK === 0 && liftTarget === 0) { openF = null; clearTags(); }
      writeMatrices();
    }
    if (fly) {
      const t = Math.min(1, (now - fly.s) / fly.dur), k = easeIO(t);
      camera.position.lerpVectors(fly.p0, fly.p1, k); controls.target.lerpVectors(fly.t0, fly.t1, k);
      if (t >= 1) fly = null;
    }
    controls.update(); sky.position.copy(camera.position);
    renderer.render(scene, camera); raf = requestAnimationFrame(loop);
  };
  const ro = new ResizeObserver(() => {
    const w = container.clientWidth, h = container.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  });
  ro.observe(container);

  writeMatrices(); setTime(hour); raf = requestAnimationFrame(loop);

  return {
    setCut(n) { cutN = n; writeMatrices(); },
    openFloor,
    setTime,
    get floors() { return maxFloors; },
    setFilter(fn) { filter = fn; paintAll(); },
    refresh() { paintAll(); },
    focusApt(id) {
      const info = aptInfo.get(id); if (!info) return;
      selected = info.a; placeHL(selHL, selected);
      const p = new THREE.Vector3(info.x, info.y + liftOf(info.floor), info.z);
      flyTo(new THREE.Vector3(p.x + 22, p.y + 12, p.z + info.face * 42), p, 1.6);
    },
    dispose() {
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); clearTags();
      scene.traverse(o => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach(x => { x.map?.dispose?.(); x.dispose(); }); });
      unit.dispose(); envRT.dispose(); pmrem.dispose(); renderer.dispose(); el.remove();
    },
  };
}

/* ---------- Kvartira rejasi 3D (chizmadan) ---------- */
// plan: { widthM, heightM, wallH, walls:[[x1,y1,x2,y2,ext?]], doors:[[x1,y1,x2,y2]], windows:[[...]], spaces:[{name,areaM2,x,y}] }
function parquetTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  const tones = ['#c89f72', '#bf9468', '#d2aa7e', '#b98d62', '#c49a6c'];
  for (let row = 0; row < 8; row++) {
    let x = -((row * 97) % 256);
    while (x < 512) {
      const w = 180 + ((row * 31 + x) % 7) * 18;
      g.fillStyle = tones[Math.abs(row * 3 + Math.floor(x / 50)) % tones.length]; g.fillRect(x, row * 64, w, 64);
      g.strokeStyle = 'rgba(70,45,25,.35)'; g.lineWidth = 2; g.strokeRect(x + 1, row * 64 + 1, w - 2, 62);
      x += w;
    }
  }
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(90,60,30,${Math.random() * 0.08})`; g.fillRect(Math.random() * 512, Math.random() * 512, 30 + Math.random() * 60, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function roomTag(name, area) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 168; const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,.93)'; g.beginPath(); g.roundRect(8, 8, 496, 152, 40); g.fill();
  g.fillStyle = '#0f172a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 52px Inter, Arial'; g.fillText(name.length > 16 ? name.slice(0, 15) + '…' : name, 256, area ? 62 : 84);
  if (area) { g.fillStyle = '#64748b'; g.font = '500 40px Inter, Arial'; g.fillText(`${(+area).toFixed(1).replace(/\.0$/, '')} m²`, 256, 118); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false }));
  s.scale.set(1.9, 1.9 * 168 / 512, 1); s.renderOrder = 10; return s;
}

export function createPlanView(container, { onFurnitureChange, onFurnitureSelect } = {}) {
  const S = baseScene(container, 0xeef2f6);
  S.scene.fog = null;
  const R = S.renderer;
  R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.0; R.outputColorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(R);
  const envRT = pmrem.fromScene(new RoomEnvironment(R), 0.04); S.scene.environment = envRT.texture; pmrem.dispose();
  let sun = null; S.scene.traverse(o => { if (o.isDirectionalLight) sun = o; if (o.isHemisphereLight) o.intensity = 0.55; if (o.isMesh) o.material.color?.set(0xe3e8ee); });
  if (sun) { sun.intensity = 1.5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; }

  const group = new THREE.Group(); S.scene.add(group);
  const labels = new THREE.Group(); group.add(labels);
  const furnG = new THREE.Group(); group.add(furnG);
  const furn = createFurnitureLayer({ parent: furnG, camera: S.camera, dom: R.domElement, controls: S.controls, onChange: l => onFurnitureChange?.(l), onSelect: it => onFurnitureSelect?.(it) });
  const M = {
    wall: new THREE.MeshStandardMaterial({ color: 0xf7f5f2, roughness: 0.85, envMapIntensity: 0.6 }),
    cap: new THREE.MeshStandardMaterial({ color: 0x2b3240, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9cc7e6, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.38, envMapIntensity: 1.6 }),
    frame: new THREE.MeshStandardMaterial({ color: 0xe8ebef, roughness: 0.4 }),
    door: new THREE.MeshStandardMaterial({ color: 0x8a6a4c, roughness: 0.55 }),
    slab: new THREE.MeshStandardMaterial({ color: 0xbfc6cf, roughness: 0.9 }),
    floor: new THREE.MeshStandardMaterial({ map: parquetTexture(), roughness: 0.55, envMapIntensity: 0.5 }),
  };
  let firstKey = null;
  const clear = () => {
    for (const o of [...group.children]) if (o !== labels && o !== furnG) { group.remove(o); o.traverse(x => x.geometry?.dispose?.()); }
    for (const o of [...labels.children]) { labels.remove(o); o.material.map.dispose(); o.material.dispose(); }
  };
  const box = (len, h, t, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, t), mat); m.castShadow = m.receiveShadow = true; return m; };

  return {
    setPlan(plan) {
      clear();
      if (!plan?.walls?.length) return;
      const H = plan.wallH || 2.8, DOOR_H = Math.min(2.1, H - 0.2), SILL = 0.85, WIN_TOP = Math.min(2.2, H - 0.15);
      const walls = plan.walls.map(w => Array.isArray(w) ? w : [w.x1, w.y1, w.x2, w.y2, w.exterior ? 1 : 0]);
      const opens = [...(plan.doors || []).map(o => ['d', o]), ...(plan.windows || []).map(o => ['w', o])];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [x1, y1, x2, y2] of walls) { minX = Math.min(minX, x1, x2); maxX = Math.max(maxX, x1, x2); minY = Math.min(minY, y1, y2); maxY = Math.max(maxY, y1, y2); }
      const W = maxX - minX, D = maxY - minY, cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;

      // pol (parket) va plita
      M.floor.map.repeat.set(W / 2.4, D / 2.4);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), M.floor);
      floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0.01, cy); floor.receiveShadow = true; group.add(floor);
      const slab = box(W + 0.8, 0.25, D + 0.8, M.slab); slab.position.set(cx, -0.125, cy); group.add(slab);

      for (const [x1, y1, x2, y2, ext] of walls) {
        const L = Math.hypot(x2 - x1, y2 - y1); if (L < 0.05) continue;
        const ux = (x2 - x1) / L, uy = (y2 - y1) / L, T = ext ? 0.3 : 0.14;
        // devordagi teshiklar (eshik/deraza) — devor chizigʻiga proyeksiya
        const cuts = [];
        for (const [kind, o] of opens) {
          const [a1, b1, a2, b2] = Array.isArray(o) ? o : [o.x1, o.y1, o.x2, o.y2];
          const off = p => Math.abs((p[0] - x1) * uy - (p[1] - y1) * ux);
          if (off([a1, b1]) > 0.35 || off([a2, b2]) > 0.35) continue;
          let t1 = (a1 - x1) * ux + (b1 - y1) * uy, t2 = (a2 - x1) * ux + (b2 - y1) * uy;
          if (t1 > t2) [t1, t2] = [t2, t1];
          t1 = Math.max(0, t1); t2 = Math.min(L, t2);
          if (t2 - t1 > 0.3) cuts.push([t1, t2, kind]);
        }
        cuts.sort((a, b) => a[0] - b[0]);
        const seg = new THREE.Group();
        seg.position.set(x1, 0, y1); seg.rotation.y = -Math.atan2(y2 - y1, x2 - x1); group.add(seg);
        const piece = (t0, t1, y0, y1, mat = M.wall, extend = true) => {
          const e0 = extend && t0 <= 0.001 ? T / 2 : 0, e1 = extend && t1 >= L - 0.001 ? T / 2 : 0;
          const len = t1 - t0 + e0 + e1; if (len < 0.01 || y1 - y0 < 0.01) return;
          const m = box(len, y1 - y0, T, mat); m.position.set(t0 - e0 + len / 2, (y0 + y1) / 2, 0); seg.add(m);
        };
        let t = 0;
        for (const [c0, c1, kind] of cuts) {
          if (c0 < t) continue;
          piece(t, c0, 0, H);
          if (kind === 'd') {
            piece(c0, c1, DOOR_H, H, M.wall, false);
            const leaf = new THREE.Group(); leaf.position.set(c0 + 0.03, 0, 0); leaf.rotation.y = -Math.PI * 0.42; seg.add(leaf);
            const p = box(c1 - c0 - 0.08, DOOR_H - 0.02, 0.04, M.door); p.position.set((c1 - c0 - 0.08) / 2, (DOOR_H - 0.02) / 2, 0); leaf.add(p);
          } else {
            piece(c0, c1, 0, SILL, M.wall, false); piece(c0, c1, WIN_TOP, H, M.wall, false);
            const g = box(c1 - c0, WIN_TOP - SILL, 0.03, M.glass); g.castShadow = false; g.position.set((c0 + c1) / 2, (SILL + WIN_TOP) / 2, 0); seg.add(g);
            const sill = box(c1 - c0 + 0.1, 0.04, T + 0.08, M.frame); sill.position.set((c0 + c1) / 2, SILL, 0); seg.add(sill);
          }
          t = c1;
        }
        piece(t, L, 0, H);
        const cap = box(L + T, 0.03, T + 0.005, M.cap); cap.castShadow = false; cap.position.set(L / 2, H + 0.015, 0); seg.add(cap);
      }

      const Rr = Math.max(W, D), tw = Math.min(3.2, Math.max(1.9, Rr * 0.26));
      for (const sp of plan.spaces || []) {
        if (!sp?.name) continue;
        const s = roomTag(sp.name, sp.areaM2); s.scale.set(tw, tw * 168 / 512, 1); s.position.set(sp.x, 1.4, sp.y); labels.add(s);
      }
      group.position.set(-cx, 0, -cy);
      furn.setItems(plan.furniture ?? autoFurnish(plan));
      if (sun) { sun.position.set(Rr * 0.8, Rr * 2.2, Rr * 0.6); Object.assign(sun.shadow.camera, { left: -Rr, right: Rr, top: Rr, bottom: -Rr, near: 0.5, far: Rr * 6 }); sun.shadow.camera.updateProjectionMatrix(); }
      S.controls.minDistance = Rr * 0.4; S.controls.maxDistance = Rr * 4;
      const key = plan.id + ':' + W.toFixed(1) + ':' + D.toFixed(1);
      if (key !== firstKey) {
        firstKey = key;
        const k = Math.max(1, 1.3 / (S.camera.aspect || 1));
        S.camera.position.set(Rr * 0.28 * k, Rr * 1.05 * k, Rr * 0.72 * k); S.controls.target.set(0, 0, 0);
      }
    },
    setLabels(on) { labels.visible = on; },
    furniture: furn,
    center() { const b = new THREE.Box3().setFromObject(group); const c = b.getCenter(new THREE.Vector3()); return { x: c.x - group.position.x, y: c.z - group.position.z }; },
    dispose() { furn.dispose(); clear(); Object.values(M).forEach(m => { m.map?.dispose(); m.dispose(); }); envRT.dispose(); S.dispose(); },
  };
}
