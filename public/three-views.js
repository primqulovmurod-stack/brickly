// Brickly 3D: bino (statuslar bilan) va chizma → 3D
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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

export function createBuildingView(container, project, { onPick } = {}) {
  const S = baseScene(container);
  const FH = 3.2, AW = 6.2, AD = 9, COR = 2.4, GAP = 16;
  const group = new THREE.Group(); S.scene.add(group);
  const box = new THREE.BoxGeometry(AW - 0.18, FH - 0.22, AD - 0.18);
  const edges = new THREE.EdgesGeometry(box);
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.2, metalness: 0.5 });
  const winGeo = new THREE.PlaneGeometry(AW * 0.55, FH * 0.5);
  const meshes = []; const extras = [];
  let x0 = 0, maxFloors = 1;
  for (const b of project.blocks) {
    maxFloors = Math.max(maxFloors, b.floors);
    const two = b.perFloor > 3; const front = two ? Math.ceil(b.perFloor / 2) : b.perFloor;
    const width = front * AW; const depth = two ? AD * 2 + COR : AD;
    for (const a of b.apartments) {
      let row = 0, col = a.idx; if (two && a.idx >= front) { row = 1; col = a.idx - front; }
      const mat = new THREE.MeshStandardMaterial({ color: COLORS[a.status], roughness: 0.55 });
      const m = new THREE.Mesh(box, mat);
      const z = row === 0 ? depth / 2 - AD / 2 : -depth / 2 + AD / 2;
      const x = row === 0 ? x0 + col * AW + AW / 2 : x0 + width - col * AW - AW / 2; // orqa tomon oʻngdan chapga
      m.position.set(x, (a.floor - 1) * FH + FH / 2, z);
      m.castShadow = m.receiveShadow = true;
      m.userData = { apt: a };
      m.add(new THREE.LineSegments(edges, edgeMat));
      const w = new THREE.Mesh(winGeo, glassMat); w.position.set(0, 0.1, (row === 0 ? 1 : -1) * (AD / 2 - 0.05)); if (row === 1) w.rotation.y = Math.PI; m.add(w);
      group.add(m); meshes.push(m);
    }
    if (two) {
      const core = new THREE.Mesh(new THREE.BoxGeometry(width - 0.2, 1, COR), new THREE.MeshStandardMaterial({ color: 0xcbd5e1 }));
      core.userData = { core: true, floors: b.floors }; core.castShadow = true; group.add(core); extras.push({ core, b, x: x0 + width / 2 });
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 0.5, depth + 0.6), new THREE.MeshStandardMaterial({ color: 0x475569 }));
    roof.position.set(x0 + width / 2, b.floors * FH + 0.25, 0); roof.castShadow = true; group.add(roof);
    const lb = label('Blok ' + b.name); lb.position.set(x0 + width / 2, b.floors * FH + 4, 0); group.add(lb);
    extras.push({ roof, lb, b });
    x0 += width + GAP;
  }
  const totalW = Math.max(10, x0 - GAP);
  group.position.x = -totalW / 2;
  const setCore = n => extras.forEach(e => { if (e.core) { const h = Math.min(n, e.b.floors) * FH; e.core.scale.y = Math.max(h, 0.01); e.core.position.set(e.x, h / 2, 0); } });
  setCore(maxFloors);
  const H = maxFloors * FH;
  S.camera.position.set(totalW * 0.55 + 20, H * 0.9 + 10, totalW * 0.75 + H + 30);
  S.controls.target.set(0, H * 0.4, 0);

  let filter = null, selected = null, hover = null;
  const paint = m => {
    const a = m.userData.apt; const mat = m.material;
    mat.color.setHex(COLORS[a.status]);
    const on = !filter || filter(a);
    mat.transparent = !on; mat.opacity = on ? 1 : 0.12; mat.depthWrite = on;
    mat.emissive.setHex(m === selected ? 0x1d4ed8 : m === hover ? 0x333333 : 0x000000);
    mat.emissiveIntensity = m === selected ? 0.7 : 0.4;
  };
  const repaint = () => meshes.forEach(paint);

  const ray = new THREE.Raycaster(); const v = new THREE.Vector2();
  const hit = e => {
    const r = S.renderer.domElement.getBoundingClientRect();
    v.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v, S.camera);
    return ray.intersectObjects(meshes.filter(m => m.visible), false)[0]?.object || null;
  };
  let down = null;
  const el = S.renderer.domElement;
  el.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  el.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const m = hit(e); const prev = selected; selected = m; if (prev) paint(prev); if (m) paint(m);
    onPick?.(m ? m.userData.apt : null);
  });
  el.addEventListener('pointermove', e => {
    const m = hit(e); if (m === hover) return; const prev = hover; hover = m;
    if (prev) paint(prev); if (m) paint(m); el.style.cursor = m ? 'pointer' : 'grab';
  });

  return {
    setCut(n) {
      meshes.forEach(m => { m.visible = m.userData.apt.floor <= n; });
      extras.forEach(e => { if (e.roof) { const vis = n >= e.b.floors; e.roof.visible = vis; e.lb.position.y = Math.min(n, e.b.floors) * FH + 4; } });
      setCore(n);
    },
    setFilter(fn) { filter = fn; repaint(); },
    refresh: repaint,
    focusApt(id) {
      const m = meshes.find(x => x.userData.apt.id === id); if (!m) return;
      selected = m; repaint();
      const p = new THREE.Vector3(); m.getWorldPosition(p);
      S.controls.target.copy(p);
      S.camera.position.set(p.x + 25, p.y + 12, p.z + 45);
    },
    dispose() { box.dispose(); edges.dispose(); winGeo.dispose(); S.dispose(); },
  };
}

export function createPlanView(container) {
  const S = baseScene(container, 0xe8eef5);
  S.scene.fog = null;
  const group = new THREE.Group(); S.scene.add(group);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x64748b });
  let firstKey = null, tex = null;
  const clear = () => {
    for (const o of [...group.children]) {
      group.remove(o);
      o.traverse(x => { x.geometry?.dispose?.(); if (x.material && x.material !== wallMat && x.material !== edgeMat) x.material.dispose(); });
    }
    if (tex) { tex.dispose(); tex = null; }
  };
  return {
    setPlan(plan, img) {
      clear();
      if (!plan) return;
      const W = plan.widthM, D = img ? plan.widthM * img.naturalHeight / img.naturalWidth : plan.heightM;
      const H = plan.wallH || 2.8, T = 0.2;
      let floorMat;
      if (img) { tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true; floorMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }); }
      else floorMat = new THREE.MeshStandardMaterial({ color: 0xd6c3a5, roughness: 0.9 });
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
      floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0.02, D / 2); floor.receiveShadow = true; group.add(floor);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.2, D + 0.4), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
      slab.position.set(W / 2, -0.09, D / 2); slab.receiveShadow = true; group.add(slab);
      for (const [x1, y1, x2, y2] of plan.walls) {
        const len = Math.hypot(x2 - x1, y2 - y1); if (len < 0.01) continue;
        const g = new THREE.BoxGeometry(len + T, H, T);
        const m = new THREE.Mesh(g, wallMat);
        m.position.set((x1 + x2) / 2, H / 2, (y1 + y2) / 2);
        m.rotation.y = -Math.atan2(y2 - y1, x2 - x1);
        m.castShadow = m.receiveShadow = true;
        m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), edgeMat));
        group.add(m);
      }
      group.position.set(-W / 2, 0, -D / 2);
      const key = plan.id + ':' + W.toFixed(1) + ':' + D.toFixed(1);
      if (key !== firstKey) {
        firstKey = key; const R = Math.max(W, D);
        const k = Math.max(1, 1.3 / (S.camera.aspect || 1));
        S.camera.position.set(R * 0.6 * k, R * 1.5 * k, R * 1.5 * k); S.controls.target.set(0, 0, 0);
      }
    },
    dispose() { clear(); wallMat.dispose(); edgeMat.dispose(); S.dispose(); },
  };
}
