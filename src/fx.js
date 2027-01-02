// Weapon and impact effects: the flame at the muzzle, bullets in flight, bullet holes, grit and splinters, dust and smoke puffs, ejected brass.
// What a rifle really does by day: a small dull flame for a few milliseconds (often none), a wisp of smoke, nothing to be seen of the
// bullet itself; where it strikes, dust and grit in the colour of the wall. Sparks only off steel, a few, and not every time.
import { THREE, scene, canvasTex, UP, WIND } from './core.js';
import { groundHeightAt } from './world.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

/* ───────────── Muzzle flash (1 shared recycled PointLight across all shooters) ───────────── */
const sharedMuzzleLight = new THREE.PointLight('#ffb469', 0, 7, 2);
sharedMuzzleLight.castShadow = false;
scene.add(sharedMuzzleLight);
let muzzleLightT = 0;
const MUZZLE_LIGHT_DUR = 0.035, MUZZLE_LIGHT = 4.5;

const _hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const _noise = (u, v) => { const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b); return (_hash(i, j) * (1 - p) + _hash(i + 1, j) * p) * (1 - q) + (_hash(i, j + 1) * (1 - p) + _hash(i + 1, j + 1) * p) * q; };
/** Burning powder gas: a ragged soft tongue, hottest at the muzzle (left edge), or a ragged blob seen from in front. */
const flame = (tongue) => canvasTex(96, 96, (x, w, h) => {
  const I = x.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = i / w, v = (j / h - 0.5) * 2, n = 0.6 * _noise(u * 5 + 3, v * 4 + 9) + 0.4 * _noise(u * 12, v * 9 + 4);
    let a;
    if (tongue) { const wide = 0.16 + 0.75 * Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.08)) * (0.55 + 0.6 * n); a = Math.max(0, 1 - Math.abs(v) / wide) ** 1.4 * Math.max(0, 1 - u) ** 0.8 * Math.min(1, u * 14); }
    else { const d = Math.hypot(u * 2 - 1, v); a = Math.max(0, 1 - d * (1.05 + 0.9 * n)) ** 1.5; }
    const k = (j * w + i) * 4, hot = Math.min(1, a * 1.5);
    I.data[k] = 255; I.data[k + 1] = 120 + 105 * hot; I.data[k + 2] = 40 + 120 * hot * hot; I.data[k + 3] = 255 * a;
  }
  x.putImageData(I, 0, 0);
});
const flashMats = [flame(true), flame(false)].map((map) => new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, color: new THREE.Color(1.5, 1.3, 1.1) }));
export function makeFlash() {
  const flash = new THREE.Group(), g = new THREE.PlaneGeometry(0.17, 0.085); g.rotateY(-Math.PI / 2); g.translate(0, 0, 0.08);
  const a = new THREE.Mesh(g, flashMats[0]), b = new THREE.Mesh(g, flashMats[0]), c = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.09), flashMats[1]);
  b.rotation.z = Math.PI / 2; c.position.z = 0.03;
  flash.add(a, b, c); flash.visible = false; flash.userData.t = 0;
  flash.traverse((o) => { o.userData.noAO = true; });
  scene.add(flash);
  return { flash };
}

/* ───────────── Bullets in flight: nothing to see, only the time they take (vz. 58: 705 m/s) ───────────── */
const rounds = Array.from({ length: 48 }, () => ({ dist: 0, t: 0, live: false, hit: null, cb: null }));
const BULLET_SPEED = 705;
/** A bullet on its way to `hit` (or null), nothing at the muzzle: also every pane a round goes through before it stops (`always`: tell even without a hit). */
export function passRound(dir, dist, hit, onImpact, always = false) {
  const t = rounds.find((x) => !x.live) || rounds[0];
  t.dist = dist; t.t = 0; t.live = true; t.cb = onImpact; t.always = always;
  t.hit = hit ? { point: hit.point.clone(), normal: hit.face.normal.clone().transformDirection(hit.object.matrixWorld), obj: hit.object, dir: dir.clone(), face: hit.face, pane: hit.pane } : null;
  if (hit?.object.userData.veh) t.hit.at = hit.object.worldToLocal(hit.point.clone());      // (a helicopter has flown on by the time the bullet is there)
}
/** A shot: the flame's light and smoke at the muzzle now, the strike (`hit` of a raycast, or null) when the bullet gets there. */
export function fireRound(start, dir, dist, hit, onImpact) {
  passRound(dir, dist, hit, onImpact);
  sharedMuzzleLight.position.copy(start).addScaledVector(dir, 0.15);
  sharedMuzzleLight.intensity = MUZZLE_LIGHT * (0.6 + 0.6 * Math.random()); muzzleLightT = MUZZLE_LIGHT_DUR;
  puff(_v.copy(start).addScaledVector(dir, 0.1), _v2.copy(dir).multiplyScalar(1.1).add(_v3.set((Math.random() - 0.5) * 0.2, 0.25, (Math.random() - 0.5) * 0.2)), '#b9bcc0', 0.07, 0.8, 2.6, 0.13);
}

/* ───────────── Bullet holes: each material breaks its own way (pooled) ───────────── */
const px = (w, h, fn) => canvasTex(w, h, (x) => { const I = x.createImageData(w, h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = fn((i / w - 0.5) * 2, (j / h - 0.5) * 2), k = (j * w + i) * 4; I.data[k] = c[0]; I.data[k + 1] = c[1]; I.data[k + 2] = c[2]; I.data[k + 3] = 255 * Math.max(0, Math.min(1, c[3])); } x.putImageData(I, 0, 0); });
const ease01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rag = (u, v, f, s) => { const a = Math.atan2(v, u); return 0.65 * _noise(Math.cos(a) * f + s, Math.sin(a) * f + s) + 0.35 * _noise(Math.cos(a) * f * 2.7 + s, Math.sin(a) * f * 2.7 - s); };
const HOLES = {
  // a crater knocked out of plaster or concrete: pale fresh break, its upper lip in shadow, the hole itself off its middle, a little dust round it
  masonry: { size: 0.085, tex: [3, 17, 41].map((s) => px(96, 96, (u, v) => { const r = Math.hypot(u, v), R = 0.3 + 0.62 * rag(u, v, 0.75, s) + 0.1 * _noise(u * 16, v * 16), g = _noise(u * 9 + s, v * 9) * 34, hole = 1 - ease01(0.09, 0.17, Math.hypot(u - 0.04, v + 0.03) + 0.05 * _noise(u * 20, v * 20)), rim = ease01(R + 0.03, R - 0.03, r), lip = rim * ease01(R - 0.22, R - 0.02, r) * ease01(0.2, -0.6, v / (r + 0.01)); const c = 168 + g - 95 * lip - 40 * (1 - r / R) * rim; return hole > 0.02 ? [c * (1 - hole) + 12 * hole, (c - 5) * (1 - hole) + 11 * hole, (c - 14) * (1 - hole) + 10 * hole, Math.max(rim, hole)] : [c, c - 5, c - 14, rim > 0.02 ? rim : 0.22 * ease01(1, R, r) * (0.4 + 0.6 * _noise(u * 5 + s, v * 5))]; })), rough: 0.98, metal: 0 },
  // sheet steel: a clean round hole, the paint burst off round it
  metal: { size: 0.05, tex: [5, 23].map((s) => px(64, 64, (u, v) => { const r = Math.hypot(u, v), R = 0.36 + 0.3 * rag(u, v, 0.9, s) + 0.06 * _noise(u * 18, v * 18), hole = 1 - ease01(0.25, 0.3, r), bare = ease01(R + 0.04, R - 0.04, r), c = 84 + 50 * _noise(u * 7, v * 7) - 60 * ease01(0.5, 0.28, r) * (v < 0 ? 1 : 0.2); return [c * (1 - hole) + 5 * hole, c * (1 - hole) + 5 * hole, c * 1.03 * (1 - hole) + 6 * hole, Math.max(hole, bare)]; })), rough: 0.45, metal: 0.7 },
  // armour plate: no hole, the paint knocked off round a bright shallow dish, lead splashed over it
  armour: { size: 0.055, tex: [9, 31].map((s) => px(64, 64, (u, v) => { const r = Math.hypot(u, v), R = 0.3 + 0.26 * rag(u, v, 1.1, s), bare = ease01(R + 0.05, R - 0.05, r), dish = ease01(0.3, 0.05, r), c = 118 + 46 * _noise(u * 9, v * 9) - 52 * dish * (v < 0 ? 1 : -0.3), ray = ease01(0.95, 0.3, r) * ease01(0.62, 0.8, _noise(Math.atan2(v, u) * 5 + s, r * 2)); return [c, c, c * 1.04, Math.max(bare, 0.45 * ray)]; })), rough: 0.4, metal: 0.75 },
  // rubber and upholstery: a small dark hole that has closed again
  rubber: { size: 0.026, tex: [13].map((s) => px(32, 32, (u, v) => { const r = Math.hypot(u, v), R = 0.45 + 0.4 * rag(u, v, 1.2, s), k = 1 - ease01(0.2, 0.42, r), c = 46 * (1 - k); return [c, c, c, ease01(R + 0.1, R - 0.1, r)]; })), rough: 0.95, metal: 0 },
  // wood: the hole closes up again, pale splinters torn out along the grain
  wood: { size: 0.075, tex: [7, 29].map((s) => px(64, 96, (u, v) => { const n = _noise(u * 13 + s, v * 2.2), r = Math.hypot(u * 1.15, v), hole = 1 - ease01(0.1, 0.19, Math.hypot(u, v * 0.9)), torn = ease01(0.1, -0.04, Math.abs(u) - 0.3 * n * (1 - Math.abs(v)) - 0.03) * ease01(0.95, 0.5, r), c = 0.72 + 0.4 * _noise(u * 24, v * 3); return [(196 * c) * (1 - hole) + 14 * hole, (152 * c) * (1 - hole) + 10 * hole, (100 * c) * (1 - hole) + 7 * hole, Math.max(hole, torn * 0.95)]; })), rough: 0.9, metal: 0 },
  // a pane: a small hole, white crushed glass round it, cracks running out
  glass: { size: 0.2, tex: [11].map((s) => px(160, 160, (u, v) => { const r = Math.hypot(u, v), a = Math.atan2(v, u), hole = 1 - ease01(0.035, 0.05, r); let c = 0; for (let k = 0; k < 11; k++) { const d = Math.abs(((a - k * 0.571 - 0.25 * _noise(k * 7, r * 5) + 9.42) % 6.283) - 3.1416) * r; c = Math.max(c, ease01(0.014, 0.004, d) * ease01(0.5 + 0.5 * _hash(k, s), 0.1, r)); } return hole > 0.3 ? [8, 9, 10, 0.9] : [225, 232, 232, Math.max(c * 0.7, 0.75 * ease01(0.17, 0.06, r + 0.05 * _noise(u * 14, v * 14)))]; })), rough: 0.35, metal: 0 },
};
for (const h of Object.values(HOLES)) { h.mats = h.tex.map((map) => new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, roughness: h.rough, metalness: h.metal })); delete h.tex; }
const decalGeo = new THREE.PlaneGeometry(1, 1);
const DECAL_MAX = 120;
const decals = []; let decalIdx = 0;

/* ───────────── Sparks (hair-thin streaks, off steel only) and grit (small lit solids) ───────────── */
const SPARKS = 40;
const sparkP = Array.from({ length: SPARKS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, T: 1 })), sparkPos = new Float32Array(SPARKS * 6), sparkCol = new Float32Array(SPARKS * 6);
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
const sparks = new THREE.LineSegments(sparkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
sparks.frustumCulled = false; sparks.visible = false; sparks.userData.noAO = true; sparks.layers.set(2); scene.add(sparks);
let sparkIdx = 0;
function spawnSpark(p, v, life) { const k = sparkP[sparkIdx]; sparkIdx = (sparkIdx + 1) % SPARKS; k.p.copy(p); k.v.copy(v); k.t = k.T = life; }

const DEBRIS = 260;
const debGeo = new THREE.TetrahedronGeometry(1, 0);
const debris = new THREE.InstancedMesh(debGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }), DEBRIS);
debris.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(DEBRIS * 3), 3);
debris.castShadow = false; debris.receiveShadow = true; debris.frustumCulled = false; debris.userData.noAO = true; debris.layers.set(2); debris.visible = false; debris.count = 0; scene.add(debris);
const chips = Array.from({ length: DEBRIS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: new THREE.Vector3(), c: new THREE.Color(), t: 0, floor: 0, still: false }));
let debIdx = 0;
/** A bit of the wall: `size` m across (3–15 mm off a bullet), it falls, bounces and stays lying for a few seconds. */
export function spawnDebris(x, y, z, vx, vy, vz, col, floorY, size = 0.007, long = 1) {
  const k = chips[debIdx]; debIdx = (debIdx + 1) % DEBRIS;
  k.p.set(x, y, z); k.v.set(vx, vy, vz); k.q.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(); k.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(40);
  const r = size * (0.45 + 0.75 * Math.random()) * 0.6; k.s.set(r * (0.6 + 0.5 * Math.random()), r * long, r * (0.5 + 0.5 * Math.random())); k.t = 3.5 + 3 * Math.random(); k.floor = floorY - 0.014; k.still = false;
  const sc = 0.72 + Math.random() * 0.4; k.c.setRGB(col[0] * sc, col[1] * sc, col[2] * sc);
}

/* ───────────── Puffs (dust, smoke) as soft organic fbm sprites ───────────── */
const puffTex = canvasTex(128, 128, (x, w, h) => {
  const img = x.createImageData(w, h);
  const h2 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (u, v) => {
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
    return (h2(i, j) * (1 - su) + h2(i + 1, j) * su) * (1 - sv) + (h2(i, j + 1) * (1 - su) + h2(i + 1, j + 1) * su) * sv;
  };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (i - w / 2) / (w / 2), dy = (j - h / 2) / (h / 2), d = Math.hypot(dx, dy);
    const n = vn(i * 0.06, j * 0.06) * 0.55 + vn(i * 0.13 + 7, j * 0.13 + 3) * 0.3 + vn(i * 0.27 + 19, j * 0.27 + 11) * 0.15;
    const core = Math.max(0, 1 - d * (0.82 + (1 - n) * 0.32));
    const a = (core ** 1.55) * (0.62 + n * 0.55);
    const k = (j * w + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.min(255, a * 252);
  }
  x.putImageData(img, 0, 0);
});
const puffs = Array.from({ length: 100 }, () => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0 }));
  s.visible = false; s.userData.noAO = true; s.layers.set(2); scene.add(s);
  return { s, v: new THREE.Vector3(), life: 0, max: 1, grow: 1, a0: 0.5, rot: 0, gas: false };
});
let puffIdx = 0;
export function puff(pos, vel, color, size, life, grow = 1.6, alpha = 0.5) {
  const p = puffs[puffIdx]; puffIdx = (puffIdx + 1) % puffs.length;
  const isGas = color === '#d6d8d2' || color === '#c9ccc4';
  p.s.position.copy(pos); p.v.copy(vel);
  p.life = p.max = isGas ? life * 1.45 : life;
  p.grow = isGas ? grow * 1.55 : grow;
  p.a0 = isGas ? Math.min(0.45, alpha * 1.45) : alpha;
  p.gas = isGas;
  p.rot = (Math.random() - 0.5) * (isGas ? 0.55 : 1.1);
  p.s.material.color.set(color); p.s.scale.setScalar(isGas ? size * 1.35 : size); p.s.material.rotation = Math.random() * 6.28; p.s.visible = true;
}

/* ───────────── Ejected brass (1 recycled InstancedMesh draw call, hidden when idle) ───────────── */
const SHELL_MAX = 32;
const shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.039, 8); shellGeo.rotateX(Math.PI / 2);
const shellMat = new THREE.MeshStandardMaterial({ color: '#d4a44a', metalness: 0.95, roughness: 0.26, envMapIntensity: 1.4 });
const shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, SHELL_MAX);
shellMesh.castShadow = false; shellMesh.receiveShadow = true; shellMesh.frustumCulled = false;
shellMesh.userData.noAO = true; shellMesh.layers.set(2); shellMesh.visible = false; shellMesh.count = 0;
scene.add(shellMesh);
const shells = Array.from({ length: SHELL_MAX }, () => ({
  p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3(), w: new THREE.Vector3(),
  age: 99, live: false, rest: false, bounces: 0,
}));
let shellIdx = 0;
export let onShellBounce = null;
export function setShellBounce(fn) { onShellBounce = fn; }
export function ejectShell(pos, vel) {
  const sh = shells[shellIdx]; shellIdx = (shellIdx + 1) % SHELL_MAX;
  sh.p.copy(pos); sh.q.identity(); sh.v.copy(vel);
  sh.w.set(Math.random() * 30 - 15, Math.random() * 30 - 15, Math.random() * 30 - 15);
  sh.age = 0; sh.live = true; sh.rest = false; sh.bounces = 0;
}

const SURF = {
  plaster: { chip: [0.74, 0.7, 0.6], dust: '#cfc7b0', hole: 'masonry', n: 11, dustK: 1 },
  concrete: { chip: [0.5, 0.5, 0.47], dust: '#aeaba1', hole: 'masonry', n: 9, dustK: 0.85 },
  asphalt: { chip: [0.16, 0.16, 0.16], dust: '#7d7a74', hole: 'masonry', n: 8, dustK: 0.7, dark: true },
  grass: { chip: [0.13, 0.09, 0.05], dust: '#6d5c46', hole: null, n: 14, dustK: 0.9 },
  metal: { chip: [0.3, 0.3, 0.3], dust: '#8d8d8a', hole: 'metal', n: 2, dustK: 0.25 },
  wood: { chip: [0.58, 0.42, 0.25], dust: '#a58c6b', hole: 'wood', n: 9, dustK: 0.4, long: 3.4 },
  glass: { chip: [0.7, 0.75, 0.75], dust: '#c5cbcb', hole: 'glass', n: 12, dustK: 0.2 },
  armour: { chip: [0.3, 0.32, 0.26], dust: '#8d8d8a', hole: 'armour', n: 4, dustK: 0.35 },
  rubber: { chip: [0.03, 0.03, 0.03], dust: '#55524d', hole: 'rubber', n: 4, dustK: 0.3 },
  cloth: { chip: [0.3, 0.26, 0.2], dust: '#8b8272', hole: 'rubber', n: 5, dustK: 0.45 },
};
/** Flakes / splinters knocked off something hit (rust off bars, wood splinters, grit): `n` bits of colour `col` [r,g,b] thrown along `normal`, and a little dust. */
export function flakes(point, normal, n = 10, col = [0.45, 0.28, 0.18]) {
  const floorY = groundHeightAt(point.x, point.z, point.y + 0.3) + 0.02;
  for (let i = 0; i < n; i++) {
    const v = _v2.copy(normal).multiplyScalar(0.9 + Math.random() * 1.9).add(_v3.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(1.8));
    spawnDebris(point.x + (Math.random() - 0.5) * 0.28, point.y + (Math.random() - 0.5) * 0.35, point.z + (Math.random() - 0.5) * 0.15, v.x, v.y, v.z, col, floorY, 0.013, 1.8);
  }
  puff(_v.copy(point).addScaledVector(normal, 0.08), _v2.copy(normal).multiplyScalar(0.45).add(_v3.set(0, 0.22, 0)), '#a89f92', 0.32, 0.95, 1.8, 0.34);
}
/** Drops thrown along `dir` out of a wound: dark, a few millimetres, gone as they land. */
export function droplets(point, dir, n, col) {
  const floorY = groundHeightAt(point.x, point.z, point.y + 0.3) + 0.02;
  for (let i = 0; i < n; i++) { const v = _v2.copy(dir).multiplyScalar(1 + 4 * Math.random() ** 2).add(_v3.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(1.3)), k = chips[debIdx]; spawnDebris(point.x, point.y, point.z, v.x, v.y, v.z, col, floorY, 0.0045, 1.5); k.t = 0.55 + 0.3 * Math.random(); }
}
/** Terracotta roof tile shattering on courtyard pavement: 14 clay shards + brick-dust puffs from existing pools (0 extra draw calls). */
export function tileSmash(pos) {
  const floorY = groundHeightAt(pos.x, pos.z, pos.y + 0.3) + 0.02;
  const terraA = [0.58, 0.27, 0.18], terraB = [0.72, 0.38, 0.24];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * 6.283 + (Math.random() - 0.5) * 0.45;
    const sp = 1.2 + Math.random() * 2.6;
    spawnDebris(
      pos.x + (Math.random() - 0.5) * 0.18,
      Math.max(floorY + 0.04, pos.y),
      pos.z + (Math.random() - 0.5) * 0.18,
      Math.cos(a) * sp, 1.3 + Math.random() * 2.5, Math.sin(a) * sp,
      i % 2 ? terraA : terraB,
      floorY, 0.045, 1.2,
    );
  }
  puff(_v.set(pos.x, Math.max(floorY + 0.06, pos.y), pos.z), _v2.set((Math.random() - 0.5) * 0.4, 0.55, (Math.random() - 0.5) * 0.4), '#a86a54', 0.28, 0.75, 2.3, 0.48);
  puff(_v.set(pos.x, Math.max(floorY + 0.12, pos.y), pos.z), _v2.set((Math.random() - 0.5) * 0.25, 0.32, (Math.random() - 0.5) * 0.25), '#9e6b58', 0.44, 1.35, 1.9, 0.28);
}
const _edge = new THREE.Raycaster(), _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3();
/** Does the hole lie on what was hit with its whole width? */
function fits(h, d) {
  _edge.layers.mask = h.obj.layers.mask; _edge.far = 0.1; _e2.copy(h.normal).negate();
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; _e1.set(Math.cos(a), Math.sin(a), 0).multiplyScalar(0.34 * d.scale.x).applyQuaternion(d.quaternion).add(d.position).addScaledVector(h.normal, 0.05); _edge.set(_e1, _e2); if (!_edge.intersectObject(h.obj, false).length) return false; }
  return true;
}
function impact(h) {
  if (h.at) { h.obj.updateWorldMatrix(true, false); h.point.copy(h.at).applyMatrix4(h.obj.matrixWorld); }
  const own = h.obj.userData.veh?.struck(h) ?? null;      // a vehicle breaks in its own ways (vehicle_damage.js) and says what the place is made of
  h.surface = own?.surf ?? h.obj.userData.surface; const surf = SURF[h.surface] || SURF.concrete, H = own?.decal === false ? null : HOLES[surf.hole];
  if (H) {
    let d = decals[decalIdx];
    if (!d) { d = new THREE.Mesh(decalGeo, H.mats[0]); d.castShadow = false; d.receiveShadow = true; d.userData.noAO = true; d.layers.set(2); scene.add(d); decals[decalIdx] = d; }
    decalIdx = (decalIdx + 1) % DECAL_MAX;
    if (d.parent !== scene) scene.attach(d);
    d.material = H.mats[Math.floor(Math.random() * H.mats.length)];
    d.position.copy(h.point).addScaledVector(h.normal, 0.004);
    d.up.set(0, Math.abs(h.normal.y) > 0.9 ? 0 : 1, Math.abs(h.normal.y) > 0.9 ? 1 : 0); d.lookAt(_v.copy(h.point).add(h.normal));
    if (surf.hole !== 'wood') d.rotateZ((Math.random() - 0.5) * (surf.hole === 'masonry' ? 0.9 : 6.28)); else if (h.obj.name === 'crate') d.rotateZ(Math.PI / 2);      // (the crater's lip stays in shadow above, the splinters along the grain)
    d.scale.setScalar(H.size * (0.75 + Math.random() * 0.5) * (surf.dark ? 0.6 : 1));
    d.visible = fits(h, d) || (d.scale.multiplyScalar(0.5), fits(h, d));      // on a bar or by an edge: a smaller one, or none, never one hanging in the air
    if (own) own.on.attach(d); else if (h.obj.userData.part) h.obj.attach(d);            // a hit on a door / grille / pane travels with it
  }
  const floorY = groundHeightAt(h.point.x, h.point.z, h.point.y + 0.3) + 0.02, back = _v.copy(h.dir).addScaledVector(h.normal, -2 * h.dir.dot(h.normal));      // which way it glances off
  if ((surf.hole === 'metal' || surf.hole === 'armour') && Math.random() < (surf.hole === 'armour' ? 0.85 : 0.55)) for (let i = 0, n = 1 + Math.floor(Math.random() * (surf.hole === 'armour' ? 7 : 4)); i < n; i++)
    spawnSpark(h.point, _v2.copy(back).multiplyScalar(4 + 7 * Math.random()).addScaledVector(h.normal, 2 * Math.random()).add(_v3.set(Math.random() - 0.5, Math.random() - 0.4, Math.random() - 0.5).multiplyScalar(5)), 0.05 + 0.11 * Math.random());
  for (let i = 0; i < surf.n; i++) {
    const fast = Math.random() < 0.35, v = _v2.copy(h.normal).multiplyScalar((fast ? 2.4 : 0.8) + Math.random() * 1.8).add(_v3.set(Math.random() - 0.5, Math.random() * 0.8 - 0.1, Math.random() - 0.5).multiplyScalar(fast ? 2.6 : 1.5));
    if (surf === SURF.grass) v.y += 1.2 + Math.random() * 1.6;
    spawnDebris(h.point.x, h.point.y, h.point.z, v.x, v.y, v.z, surf.chip, floorY, fast ? 0.005 : 0.01, surf.long ?? 1);
  }
  // a quick jet of dust straight out of the hole, then a small cloud that hangs and thins
  const k = surf.dustK;
  puff(_v.copy(h.point).addScaledVector(h.normal, 0.03), _v2.copy(h.normal).multiplyScalar(1.6).add(_v3.set(0, 0.1, 0)), surf.dust, 0.07, 0.35, 4.5, 0.5 * k);
  puff(_v.copy(h.point).addScaledVector(h.normal, 0.08), _v2.copy(h.normal).multiplyScalar(0.5).add(_v3.set(0, 0.12, 0)), surf.dust, 0.17, 1.3, 2.2, 0.32 * k);
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m4 = new THREE.Matrix4(), _s1 = new THREE.Vector3(1, 1, 1), _s2 = new THREE.Vector3();
export function updateFx(dt) {
  if (muzzleLightT > 0) { muzzleLightT = Math.max(0, muzzleLightT - dt); if (!muzzleLightT) sharedMuzzleLight.intensity = 0; }
  for (const t of rounds) {
    if (!t.live) continue;
    t.t += dt * BULLET_SPEED; if (t.t < t.dist) continue;
    t.live = false; if (t.hit) impact(t.hit); if (t.hit || t.always) t.cb?.(t.hit);
  }
  let any = false;
  sparkP.forEach((k, i) => {
    const o = i * 6; if (k.t <= 0) { if (sparkCol[o]) sparkCol.fill(0, o, o + 6); return; }
    any = true; k.t -= dt; k.v.y -= 9.8 * dt; k.v.multiplyScalar(1 - Math.min(0.5, 5 * dt)); k.p.addScaledVector(k.v, dt);
    const f = Math.max(0, k.t / k.T); k.p.toArray(sparkPos, o); _v.copy(k.p).addScaledVector(k.v, -0.011).toArray(sparkPos, o + 3);
    sparkCol[o] = 1.3 * f; sparkCol[o + 1] = 0.8 * f * f; sparkCol[o + 2] = 0.35 * f * f * f; sparkCol.fill(0, o + 3, o + 6);
  });
  if (any || sparks.visible) { sparkGeo.attributes.position.needsUpdate = true; sparkGeo.attributes.color.needsUpdate = true; } sparks.visible = any;
  let nd = 0;
  for (const k of chips) {
    if (k.t <= 0) continue; k.t -= dt;
    if (!k.still) {
      k.v.y -= 9.8 * dt; k.p.addScaledVector(k.v, dt); _e.set(k.w.x * dt, k.w.y * dt, k.w.z * dt); k.q.multiply(_q.setFromEuler(_e));
      if (k.p.y < k.floor) { k.p.y = k.floor; k.v.y = Math.abs(k.v.y) * 0.28; k.v.x *= 0.5; k.v.z *= 0.5; k.w.multiplyScalar(0.4); if (k.v.y < 0.25) k.still = true; }
    }
    _s2.copy(k.s).multiplyScalar(Math.min(1, k.t / 0.6)); debris.setMatrixAt(nd, _m4.compose(k.p, k.q, _s2)); debris.setColorAt(nd++, k.c);
  }
  debris.count = nd; debris.visible = nd > 0; if (nd) { debris.instanceMatrix.needsUpdate = true; debris.instanceColor.needsUpdate = true; }
  const wx = WIND.x * WIND.gust, wz = WIND.z * WIND.gust;
  for (const p of puffs) {
    if (!p.s.visible) continue;
    p.life -= dt;
    if (p.life <= 0) { p.s.visible = false; continue; }
    const k = 1 - p.life / p.max;
    p.s.position.addScaledVector(p.v, dt);
    if (p.gas) {
      // tear-gas wisps hug the ground and drift with the unified morning wind
      p.s.position.x += wx * 0.95 * dt; p.s.position.z += wz * 0.95 * dt;
      p.v.multiplyScalar(1 - dt * 1.1);
      p.s.scale.multiplyScalar(1 + p.grow * dt * (1 - k * 0.75));
      p.s.material.opacity = p.a0 * Math.min(1, k * 4.5) * ((1 - k) ** 1.35);
    } else {
      // gunsmoke & impact dust gently follow the same morning wind
      p.s.position.x += wx * 0.45 * dt; p.s.position.z += wz * 0.45 * dt;
      p.v.multiplyScalar(1 - dt * 1.5);
      p.s.scale.multiplyScalar(1 + p.grow * dt * (1 - k));
      p.s.material.opacity = p.a0 * Math.sin(Math.PI * Math.min(1, k * 1.6 + 0.08)) * (1 - k);
    }
    p.s.material.rotation += p.rot * dt;
  }
  let activeShells = 0;
  for (const sh of shells) {
    if (!sh.live) continue;
    sh.age += dt;
    if (sh.age > 12) { sh.live = false; continue; }
    if (!sh.rest) {
      sh.v.y -= 9.8 * dt;
      sh.p.addScaledVector(sh.v, dt);
      _e.set(sh.w.x * dt, sh.w.y * dt, sh.w.z * dt);
      _q.setFromEuler(_e);
      sh.q.multiply(_q);
      const gh = groundHeightAt(sh.p.x, sh.p.z, sh.p.y + 0.2) + 0.006;
      if (sh.p.y < gh) {
        sh.p.y = gh;
        if (sh.bounces === 0 || sh.v.y < -0.8) onShellBounce?.(sh.p, sh.bounces);
        sh.v.y = -sh.v.y * 0.35; sh.v.x *= 0.5; sh.v.z *= 0.5; sh.w.multiplyScalar(0.5); sh.bounces++;
        if (Math.abs(sh.v.y) < 0.3 || sh.bounces > 3) {
          sh.rest = true;
          sh.q.setFromAxisAngle(UP, Math.random() * 6.28);
        }
      }
    }
    _m4.compose(sh.p, sh.q, _s1);
    shellMesh.setMatrixAt(activeShells++, _m4);
  }
  shellMesh.count = activeShells;
  shellMesh.visible = activeShells > 0;
  if (activeShells > 0) shellMesh.instanceMatrix.needsUpdate = true;
}
