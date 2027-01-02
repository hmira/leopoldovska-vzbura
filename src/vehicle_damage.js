// Leopoldovská vzbura — vehicles shot to pieces. Every vehicle of the game goes through breakable(): its panes, lamps, tyres, sheet metal,
// engine and tanks each answer a bullet in their own way. A pane: the first round leaves a hole with cracks running out of it, the next one
// brings it down and only teeth stay in the rubber. A tyre bangs, hisses and goes flat, the body sinks on that corner. The engine steams,
// smokes and catches fire; holes in a tank run out. An armoured carrier only gets scars, but its tyres, lamps and periscopes go as well.
// Nothing is prepared ahead: meshes are taken apart when the first bullet gets there (a few ms), so an untouched vehicle costs nothing.
import { THREE, scene, camera, clamp, eyes, canvasTex } from './core.js';
import { bulletTargets, camBlockers, groundHeightAt } from './world.js';
import { puff, spawnDebris } from './fx.js';
import { throwShard } from './panes.js';
import { sfx, stopEngineAt } from './audio.js';
import { Smoke, levelSmokes, addFire } from './props.js';
import { flameMaterial, flameMesh } from './flame.js';

export const HIT_LAYER = 5;               // what only bullets and the aim can touch: glass and lamps are on layer 2, which rays pass by
export const vehicleEvents = { bang: null };      // (point, radius): people near take fright (main.js)
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), rr = (a, b) => a + Math.random() * (b - a), ease = (x) => x * x * (3 - 2 * x);
const _v = V(), _w = V(), _n = V(), _d = V(), _a = V(), _b = V(), _c = V(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _ray = new THREE.Ray(), _box = new THREE.Box3();
const box = (a, b) => new THREE.Box3(V(...a), V(...b));

/* ───────────── What is where in each model (x left, y up, z forward, metres; from the Blender scripts) ─────────────
   wheels: nodes of their own ("wheel_fl"…) or [x, z, …] places in a model whose wheels are part of the body. R tyre, rim, hw half width, twin: middles of a pair of tyres. */
const four = { nodes: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] };
const RIGS = {
  zhiguli: { ...four, R: 0.288, rim: 0.205, hw: 0.09, engine: box([-0.6, 0.3, 1.0], [0.6, 0.95, 2.1]), tank: box([-0.75, 0.3, -1.95], [-0.25, 0.8, -1.15]), cabin: box([-0.63, 0.3, -1.15], [0.63, 1.28, 0.8]), burns: true },
  van: { ...four, soft: 0.045 /* (straw over the ground where it stands) */, R: 0.36, rim: 0.225, hw: 0.105, engine: box([-0.45, 0.4, 1.2], [0.45, 1.25, 2.5]), tank: box([0.45, 0.3, -0.6], [1.05, 0.8, 0.4]), cabin: box([-0.9, 0.75, -2.4], [0.9, 2.3, 2.2]), burns: true },
  firetruck: { ...four, R: 0.51, rim: 0.29, hw: 0.14, twin: { wheel_rl: [0, -0.29], wheel_rr: [0, 0.29] }, engine: box([-1, 0.6, 2.7], [1, 1.45, 4.15]), tank: box([0.5, 0.4, 0.2], [0.95, 0.85, 1.0]), water: box([-1.3, 1.1, -2.9], [1.3, 2.7, 0.9]), cabin: box([-1.1, 1.0, 1.0], [1.1, 2.6, 3.4]) },
  truck: { at: [[0.99, 2.085], [-0.99, 2.085], [0.825, -0.93, 1], [-0.825, -0.93, 1], [0.825, -2.055, 1], [-0.825, -2.055, 1]], R: 0.5, rim: 0.3, hw: 0.16, twinHw: 0.325, twinAt: [0.17, -0.17],
    engine: box([-0.6, 0.7, 2.0], [0.6, 1.75, 3.55]), tank: box([0.55, 0.5, 0.0], [1.2, 1.1, 1.0]), water: box([-1.25, 1.0, -3.5], [1.25, 2.1, 0.5]), cabin: box([-0.9, 1.0, 0.75], [0.9, 2.5, 1.75]), burns: true },
  apc: { at: [2.7, 1.4, -1.3, -2.6].flatMap((z) => [[1.08, z], [-1.08, z]]), R: 0.62, rim: 0.35, hw: 0.21, armour: true, slow: 3 },
  mi8: { at: [[1.95, 0.45], [-1.95, 0.45]], R: 0.43, rim: 0.25, hw: 0.12, engine: box([-0.9, 3.0, -1.6], [0.9, 4.3, 3.6]), flies: true },
  mi2: { at: [[1.5, -0.62], [-1.5, -0.62]], R: 0.31, rim: 0.18, hw: 0.1, engine: box([-0.7, 2.2, -1.2], [0.7, 3.3, 1.7]), flies: true },
};

/* ───────────── Taking meshes apart ───────────── */
/** The pieces a mesh falls into (vertices joined through triangles and equal places; pieces nearer than `gap` count as one): { of: piece of each vertex, n }. */
function pieces(geo, gap = -1) {
  const P = geo.attributes.position, I = geo.index, n = P.count, par = new Int32Array(n).map((_, i) => i), at = new Map();
  const root = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let i = 0; i < n; i++) { const k = `${Math.round(P.getX(i) * 1000)},${Math.round(P.getY(i) * 1000)},${Math.round(P.getZ(i) * 1000)}`, o = at.get(k); if (o === undefined) at.set(k, i); else par[root(i)] = root(o); }
  const m = I ? I.count : n, ix = (i) => (I ? I.getX(i) : i);
  for (let i = 0; i < m; i += 3) { const a = root(ix(i)); par[root(ix(i + 1))] = a; par[root(ix(i + 2))] = a; }
  if (gap >= 0) {
    const B = new Map(); for (let i = 0; i < n; i++) { const a = root(i); if (!B.has(a)) B.set(a, new THREE.Box3()); B.get(a).expandByPoint(_v.fromBufferAttribute(P, i)); }
    const L = [...B]; for (const [, b] of L) b.expandByScalar(gap);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (L[i][1].intersectsBox(L[j][1])) par[root(L[j][0])] = root(L[i][0]);
  }
  const no = new Map(), of = new Int32Array(n); for (let i = 0; i < n; i++) { const a = root(i); if (!no.has(a)) no.set(a, no.size); of[i] = no.get(a); }
  return { of, n: no.size };
}
/** The triangles `tri` (vertex numbers) of a geometry as one of its own, moved by −c. */
function cutOut(geo, tri, c = null) {
  const no = new Int32Array(geo.attributes.position.count).fill(-1), idx = new Uint32Array(tri.length), from = []; for (let i = 0; i < tri.length; i++) { const v = tri[i]; if (no[v] < 0) { no[v] = from.length; from.push(v); } idx[i] = no[v]; }
  const g = new THREE.BufferGeometry(); g.setIndex(new THREE.BufferAttribute(idx, 1));
  for (const k in geo.attributes) { const a = geo.attributes[k], s = a.itemSize, o = new Float32Array(from.length * s), A = !a.isInterleavedBufferAttribute && !a.normalized && a.array; for (let i = 0; i < from.length; i++) for (let q = 0; q < s; q++) o[i * s + q] = A ? A[from[i] * s + q] : a.getComponent(from[i], q); g.setAttribute(k, new THREE.BufferAttribute(o, s)); }
  if (c) g.translate(-c.x, -c.y, -c.z); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
const swap = (list, old, now) => { const i = list.indexOf(old); if (i >= 0) list.splice(i, 1, ...now); };
function split(mesh, gap) {
  const geo = mesh.geometry, p = pieces(geo, gap), I = geo.index, m = I ? I.count : geo.attributes.position.count, tri = Array.from({ length: p.n }, () => []);
  for (let i = 0; i < m; i++) { const v = I ? I.getX(i) : i; tri[p.of[v]].push(v); }
  const parts = p.n === 1 ? [mesh] : tri.map((t) => {
    const o = new THREE.Mesh(cutOut(geo, t), mesh.material); o.name = mesh.name + '_part'; o.position.copy(mesh.position); o.quaternion.copy(mesh.quaternion); o.scale.copy(mesh.scale); o.layers.mask = mesh.layers.mask;
    o.renderOrder = mesh.renderOrder; o.castShadow = mesh.castShadow; o.receiveShadow = mesh.receiveShadow; Object.assign(o.userData, mesh.userData); mesh.parent.add(o); o.updateMatrixWorld(true); return o;
  });
  if (p.n > 1) { mesh.removeFromParent(); swap(bulletTargets, mesh, parts); swap(camBlockers, mesh, []); }
  return { of: p.of, parts };
}

/* ───────────── A pane ───────────── */
const paneMat = (map) => new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.3, metalness: 0, envMapIntensity: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
class Pane {
  constructor(mesh, veh) { this.mesh = mesh; this.veh = veh; this.hits = 0; this.gone = false; mesh.userData.pane = this; const s = mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox); this.small = s.getSize(_v).length() < 0.24; this.mirror = /mirror/i.test(mesh.material.name); }
  /** Its own flat picture: u across, v up, in metres; a second skin with that picture lies on the glass. */
  lay() {
    if (this.skin) return; const g = this.mesh.geometry, P = g.attributes.position, I = g.index, m = I ? I.count : P.count, ix = (i) => (I ? I.getX(i) : i), big = V(), n = V(), F = [];
    for (let i = 0; i < m; i += 3) { _a.fromBufferAttribute(P, ix(i)); _b.fromBufferAttribute(P, ix(i + 1)).sub(_a); _c.fromBufferAttribute(P, ix(i + 2)).sub(_a); const c = _b.cross(_c).clone(); F.push(c); if (c.lengthSq() > big.lengthSq()) big.copy(c); }
    for (const c of F) if (Math.abs(c.dot(big)) > 0.5 * c.length() * big.length()) n.addScaledVector(c, Math.sign(c.dot(big)) || 1);
    let bent = 0, sum = 0; n.normalize(); for (const c of F) { const a = c.length(), k = Math.abs(c.dot(n)) / (a || 1); sum += a; if (k > 0.25 && k < 0.88) bent += a; } this.bent = bent > 0.18 * sum;
    const U = Math.abs(n.y) > 0.93 ? V(1, 0, 0) : V(0, 1, 0).cross(n).normalize(), W = V().crossVectors(n, U).normalize(), N = g.attributes.normal; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, top = -1e9; const mid = V();
    for (let i = 0; i < P.count; i++) { _a.fromBufferAttribute(P, i); top = Math.max(top, _a.dot(n)); mid.addScaledVector(_a, 1 / P.count); } Object.assign(this, { n, U, W, top, mu: mid.dot(U), mv: mid.dot(W) });
    const uvs = []; for (let i = 0; i < P.count; i++) { const [u, v] = this.at(_a.fromBufferAttribute(P, i), _b.fromBufferAttribute(N, i)); uvs.push(u, v); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    Object.assign(this, { u0, v0, w: u1 - u0, h: v1 - v0 }); this.s = Math.min(430, 700 / Math.max(this.w, this.h)); const pw = Math.max(16, Math.ceil(this.w * this.s)), ph = Math.max(16, Math.ceil(this.h * this.s));
    this.cv = document.createElement('canvas'); this.cv.width = pw; this.cv.height = ph; this.x = this.cv.getContext('2d', { willReadFrequently: true }); const uv = new Float32Array(P.count * 2); this.tri = [];
    for (let i = 0; i < P.count; i++) { uv[i * 2] = (uvs[i * 2] - u0) / this.w; uv[i * 2 + 1] = (uvs[i * 2 + 1] - v0) / this.h; }
    for (let i = 0; i < m; i++) { const k = ix(i); this.tri.push(uv[k * 2] * pw, (1 - uv[k * 2 + 1]) * ph); }
    this.torn = []; for (let i = 0; i < m; i += 3) { let t = false; for (let e = 0; e < 3; e++) { const a = ix(i + e), b = ix(i + (e + 1) % 3), L = _a.fromBufferAttribute(P, a).distanceTo(_b.fromBufferAttribute(P, b)); if (L > 0.004 && L > 1.7 * Math.hypot((uv[a * 2] - uv[b * 2]) * this.w, (uv[a * 2 + 1] - uv[b * 2 + 1]) * this.h)) t = true; } this.torn.push(t); }      // (where the picture would be drawn out into streaks no glass is left)
    const q = new THREE.BufferGeometry(); q.setAttribute('position', P); q.setAttribute('normal', g.attributes.normal); q.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (I) q.setIndex(I); q.boundingSphere = g.boundingSphere;
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.skin = new THREE.Mesh(q, paneMat(this.tex)); this.skin.layers.set(2); this.skin.renderOrder = this.mesh.renderOrder + 1; this.skin.userData.noAO = true; this.skin.castShadow = false; this.mesh.add(this.skin);
  }
  /** Place on the picture of a point with this normal: a pane bent round a corner is unrolled, what runs back from the front counts sideways. */
  at(p, nr) { if (!this.bent) return [p.dot(this.U), p.dot(this.W)]; const d = this.top - p.dot(this.n), a = Math.abs(nr.dot(this.U)), b = Math.abs(nr.dot(this.W)), s = a + b + 0.02, u = p.dot(this.U), v = p.dot(this.W); return [u + Math.sign(u - this.mu) * d * a / s * Math.min(1, s), v + Math.sign(v - this.mv) * d * b / s * Math.min(1, s)]; }
  struck(h) {
    if (this.gone) return; this.hits++; _d.copy(h.dir);
    if (this.small || this.hits > 1) this.shatter(_d); else { this.lay(); this.crack(h.point, h.normal); sfx.tinkle(h.point); }
  }
  /** The first hole: crushed glass round it, cracks out of it, a web of chords between them. */
  crack(point, normal) {
    const p = this.mesh.worldToLocal(_v.copy(point)), [pu, pv] = this.at(p, _n.copy(normal).transformDirection(_m.copy(this.mesh.matrixWorld).invert())), x = this.x, s = this.s, cx = (pu - this.u0) * s, cy = this.cv.height - (pv - this.v0) * s, n = 10 + Math.floor(Math.random() * 5), R = [], a0 = Math.random() * 6.28;
    x.lineCap = 'round'; x.lineJoin = 'round';
    const line = (pts, w, a) => { for (const [dx, col, k] of [[0.8, '20,28,28', 0.45], [0, '232,240,238', 1]]) { x.strokeStyle = `rgba(${col},${a * k})`; x.lineWidth = w; x.beginPath(); pts.forEach(([u, v], i) => (i ? x.lineTo(u + dx, v + dx) : x.moveTo(u + dx, v + dx))); x.stroke(); } };
    const run = (u, v, a, L, w) => { const pts = [[u, v, 0]]; let r = 0; while (r < L) { const st = rr(0.012, 0.045); r += st; a += rr(-0.16, 0.16); u += Math.cos(a) * st * s; v += Math.sin(a) * st * s; pts.push([u, v, r, a]); } const c = Math.ceil(pts.length * 0.45); line(pts.slice(0, c + 1), w, 0.85); line(pts.slice(c), w * 0.6, 0.55); return pts; };
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, 0.075 * s); g.addColorStop(0, 'rgba(226,234,233,.62)'); g.addColorStop(0.4, 'rgba(222,231,230,.2)'); g.addColorStop(1, 'rgba(222,231,230,0)'); x.fillStyle = g; x.fillRect(0, 0, this.cv.width, this.cv.height);
    for (let i = 0; i < n; i++) { const L = 0.06 + 0.16 * Math.random() + (Math.random() < 0.45 ? rr(0.15, 0.7) : 0), pts = run(cx, cy, a0 + (i + rr(-0.3, 0.3)) / n * 6.283, L, 1.7); R.push(pts); if (Math.random() < 0.55 && pts.length > 5) { const q = pts[Math.floor(rr(2, pts.length - 2))]; run(q[0], q[1], q[3] + rr(0.35, 0.8) * (Math.random() < 0.5 ? 1 : -1), rr(0.04, 0.22), 1); } }
    const on = (pts, r) => { const i = pts.findIndex((q) => q[2] >= r); if (i < 1) return null; const a = pts[i - 1], b = pts[i], t = (r - a[2]) / (b[2] - a[2]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    for (const r of [0.014, 0.022, 0.033, 0.048, 0.07, 0.1, 0.15]) for (let i = 0; i < n; i++) { const a = on(R[i], r * rr(0.9, 1.1)), b = on(R[(i + 1) % n], r * rr(0.9, 1.1)); if (a && b && Math.random() < 1.05 - r * 4.5) line([a, b], 1, 0.75 - r * 2.5); }
    const blob = (r, col) => { x.fillStyle = col; x.beginPath(); for (let i = 0; i < 13; i++) { const a = i / 13 * 6.283, q = r * s * rr(0.72, 1.25); x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.fill(); };
    blob(0.0135, 'rgba(238,243,242,.95)'); blob(0.0068, 'rgba(6,7,8,.97)'); this.tex.needsUpdate = true;
  }
  /** Down it comes: teeth stay along the rubber, the rest falls. */
  shatter(dir, quiet = false) {
    if (this.gone) return; this.gone = true; const M = this.mesh; M.updateWorldMatrix(true, false); swap(bulletTargets, M, []);
    if (this.small) this.fall(dir, 4, 8);
    else {
      this.lay(); this.teeth(); const area = this.w * this.h; this.fall(dir, clamp(Math.round(area * 46), 6, 30), clamp(Math.round(area * 120), 14, 64));
    }
    if (this.mirror) M.material = DARK; else { const sk = this.skin; if (sk) { sk.position.copy(M.position); sk.quaternion.copy(M.quaternion); sk.scale.copy(M.scale); M.parent.add(sk); } M.removeFromParent(); }
    _v.copy(M.geometry.boundingSphere?.center ?? (M.geometry.computeBoundingSphere(), M.geometry.boundingSphere.center)).applyMatrix4(M.matrixWorld);
    if (!quiet || Math.random() < 0.5) (this.small ? sfx.tinkle : sfx.glass)(_v); if (!this.small) puff(_v, _w.copy(dir).multiplyScalar(0.5).setY(0.15), '#cfd8da', 0.2, 0.6, 1.8, 0.16);
  }
  teeth() {
    const k = Math.min(1, 330 / Math.max(this.cv.width, this.cv.height)), w = Math.max(8, Math.round(this.cv.width * k)), h = Math.max(8, Math.round(this.cv.height * k)), x = this.x, s = this.s * k, D = new Float32Array(w * h); this.cv.width = w; this.cv.height = h;
    x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineWidth = 1; for (let i = 0; i < this.tri.length; i += 6) { if (this.torn[i / 6]) continue; x.beginPath(); x.moveTo(this.tri[i] * k, this.tri[i + 1] * k); x.lineTo(this.tri[i + 2] * k, this.tri[i + 3] * k); x.lineTo(this.tri[i + 4] * k, this.tri[i + 5] * k); x.closePath(); x.fill(); x.stroke(); }
    const I = x.getImageData(0, 0, w, h), at = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : D[j * w + i]);      // how far from the rubber (px)
    for (let i = 0; i < w * h; i++) D[i] = I.data[i * 4 + 3] > 120 ? 1e4 : 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (D[j * w + i]) D[j * w + i] = Math.min(D[j * w + i], at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + 1.41, at(i + 1, j - 1) + 1.41);
    for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) if (D[j * w + i]) D[j * w + i] = Math.min(D[j * w + i], at(i + 1, j) + 1, at(i, j + 1) + 1, at(i + 1, j + 1) + 1.41, at(i - 1, j + 1) + 1.41);
    const big = this.w * this.h > 0.42, q = Math.max(3, (big ? 0.05 : 0.03) * s), W = Math.ceil(w / q) + 2, H = Math.ceil(h / q) + 2, S = [], keep = (big ? 0.075 : 0.042) * s, f = rr(0, 9);      // cells of broken glass: those whose middle is near the rubber stay
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const u = (i - 1 + Math.random()) * q, v = (j - 1 + Math.random()) * q, d = at(clamp(Math.round(u), 0, w - 1), clamp(Math.round(v), 0, h - 1)); S.push([u, v, d < keep * (0.25 + 1.1 * Math.random() ** 1.6 + 0.55 * Math.sin(Math.atan2(v - h / 2, u - w / 2) * 3 + f))]); }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const o = (j * w + i) * 4; if (!D[j * w + i]) { I.data[o + 3] = 0; continue; } const ci = Math.floor(i / q) + 1, cj = Math.floor(j / q) + 1; let a = 1e9, b = 1e9, who = null;
      for (let y = Math.max(0, cj - 1); y <= Math.min(H - 1, cj + 1); y++) for (let z = Math.max(0, ci - 1); z <= Math.min(W - 1, ci + 1); z++) { const c = S[y * W + z], e = Math.hypot(c[0] - i, c[1] - j); if (e < a) { b = a; a = e; who = c; } else if (e < b) b = e; }
      const edge = clamp(1 - (b - a) / 1.7, 0, 1), on = who?.[2] || D[j * w + i] < 1.5; I.data[o] = 150 + 80 * edge; I.data[o + 1] = 172 + 68 * edge; I.data[o + 2] = 168 + 68 * edge; I.data[o + 3] = on ? 70 + 165 * edge : 0;
    }
    x.putImageData(I, 0, 0); this.tex.dispose(); this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.skin.material.map = this.tex;
  }
  fall(dir, shards, crumbs) {
    const g = this.mesh.geometry, P = g.attributes.position, I = g.index, n = (I ? I.count : P.count) / 3, M = this.mesh.matrixWorld;
    const at = () => { const t = Math.floor(Math.random() * n) * 3, q = (k) => (I ? I.getX(t + k) : t + k); let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; } _a.fromBufferAttribute(P, q(0)); _b.fromBufferAttribute(P, q(1)).sub(_a); _c.fromBufferAttribute(P, q(2)).sub(_a); return _a.addScaledVector(_b, u).addScaledVector(_c, v).applyMatrix4(M); };
    const fl = groundHeightAt(M.elements[12], M.elements[14], M.elements[13] + 0.5) + 0.02;
    for (let i = 0; i < shards; i++) throwShard(at(), _w.set(rr(-0.7, 0.7), rr(-0.3, 0.9), rr(-0.7, 0.7)).addScaledVector(dir, rr(-0.3, 1.6)), rr(0.35, 1.1));
    for (let i = 0; i < crumbs; i++) { const p = at(); spawnDebris(p.x, p.y, p.z, rr(-0.9, 0.9) + dir.x * rr(-0.8, 2.2), rr(-0.2, 1.1), rr(-0.9, 0.9) + dir.z * rr(-0.8, 2.2), [0.56, 0.64, 0.62], fl, rr(0.009, 0.018)); }
  }
}
const DARK = new THREE.MeshStandardMaterial({ color: '#0e0f10', roughness: 0.75, metalness: 0.2, name: 'broken_lamp' });

/* ───────────── What runs out of the holes: thin arcs of liquid and a puddle under them ───────────── */
const SEG = 18, LEAKS = 14, leakPos = new Float32Array(LEAKS * SEG * 6), leakGeo = new THREE.BufferGeometry(); leakGeo.setAttribute('position', new THREE.BufferAttribute(leakPos, 3));
const leakMesh = new THREE.LineSegments(leakGeo, new THREE.LineBasicMaterial({ color: '#b4c0c2', transparent: true, opacity: 0.55, depthWrite: false })); leakMesh.frustumCulled = false; leakMesh.visible = false; leakMesh.layers.set(2); leakMesh.userData.noAO = true; scene.add(leakMesh);
const leaks = [];
const poolTex = () => canvasTex(128, 128, (x, w) => { const B = Array.from({ length: 13 }, () => { const a = Math.random() * 6.28, d = Math.random() ** 0.8 * 33; return [64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rr(7, 14)]; }), I = x.createImageData(w, w); for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { let f = 0; for (const [a, b, r] of B) f += r * r / ((i - a) ** 2 + (j - b) ** 2 + 20); const k = (j * w + i) * 4; I.data[k] = I.data[k + 1] = I.data[k + 2] = 255; I.data[k + 3] = 255 * clamp((f - 1) * 5, 0, 1); } x.putImageData(I, 0, 0); });
let poolMats = null; const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const pool = (kind) => { poolMats ??= { water: ['#1b1d1e', 0.5], oil: ['#08080a', 0.8] }; const p = poolMats[kind]; if (Array.isArray(p)) poolMats[kind] = new THREE.MeshStandardMaterial({ map: poolTex(), color: p[0], roughness: 0.08, metalness: 0, transparent: true, opacity: p[1], depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const m = new THREE.Mesh(poolGeo, poolMats[kind]); m.rotation.y = Math.random() * 6; m.scale.setScalar(0.01); m.layers.set(2); m.renderOrder = 1; m.receiveShadow = true; m.userData.noAO = true; scene.add(m); return m; };
/** A hole at `p` (world) that runs out along `n` for `life` s; speed: how hard. */
function leak(p, n, { speed = 1.6, life = 40, kind = 'water', size = 1 } = {}) {
  if (leaks.length >= LEAKS) { const o = leaks.shift(); void o; }
  leaks.push({ p: p.clone(), v: n.clone().setY(n.y * 0.3).normalize(), speed, life, t: 0, size, floor: groundHeightAt(p.x, p.z, p.y) + 0.012, pool: pool(kind) });
}
function updateLeaks(dt) {
  leakMesh.visible = leaks.length > 0; if (!leaks.length) return; leakPos.fill(-50);
  for (let i = leaks.length - 1; i >= 0; i--) {
    const l = leaks[i]; l.t += dt; const k = 1 - l.t / l.life; if (k <= 0) { leaks.splice(i, 1); continue; }
    const sp = l.speed * Math.sqrt(k), T = Math.sqrt(2 * Math.max(0.02, l.p.y - l.floor) / 9.8); const y = (t) => Math.max(l.floor, l.p.y - 4.9 * t * t);
    for (let q = 0; q < SEG; q++) { const a = ((q / SEG + l.t * 2.1 + 0.02 * Math.sin(q * 7)) % 1) * T, b = Math.min(T, a + T / SEG * (0.55 + 0.45 * k)), o = (i * SEG + q) * 6, j = 0.012 * Math.sin(q * 12.9 + l.t * 9) * a / T; leakPos.set([l.p.x + l.v.x * sp * a + j, y(a), l.p.z + l.v.z * sp * a - j, l.p.x + l.v.x * sp * b + j, y(b), l.p.z + l.v.z * sp * b - j], o); }
    const R = l.size * (0.25 + 1.15 * Math.sqrt(1 - k)); l.pool.scale.set(R, 1, R * 0.8); l.pool.position.set(l.p.x + l.v.x * (l.speed * T * 0.75), l.floor + 0.002 * (i % 5), l.p.z + l.v.z * (l.speed * T * 0.75));
  }
  leakGeo.attributes.position.needsUpdate = true;
}

/* ───────────── The vehicle ───────────── */
const all = [];
export class Vehicle {
  constructor(g, name, on) {
    Object.assign(this, { g, name, on, rig: RIGS[name], panes: [], lamps: [], wheels: null, sprung: null, pose: [0, 0, 0], vel: [0, 0, 0], goal: [0, 0, 0], engine: 0, tank: 0, fire: null, t: 0, idle: true, lifted: 0 });
    g.traverse((m) => {
      if (!m.isMesh || m.userData.air || m.name === 'rotor' || m.name === 'tail_rotor' || m.material.name === 'under_shadow' || Array.isArray(m.material)) return; const mn = m.material.name || '', u = m.userData; u.veh = this;
      u.kind = /lens/i.test(mn + m.name) ? 'lamp' : m.name === 'beacon' ? 'beacon' : m.material.transparent || /glass/i.test(mn + m.name) ? 'glass' : /mirror/i.test(mn) ? 'mirror' : /^(lamp|amber)/i.test(mn) || m.name === 'lamps' || u.lamp ? 'lamp' : 'body'; m.layers.enable(HIT_LAYER);
    });
    if (this.rig.at && !this.rig.flies) this.cuts = this.cutWheels(); all.push(this);
  }
  has(m) { return m.userData.veh === this; }
  /** The pane (or lamp) a ray found: the first time the glass of the vehicle is cut into its panes. Changes h.object to the one hit. */
  part(h) {
    const m = h.object ?? h.obj, u = m.userData; if (u.pane) return u.pane; if (!u.cut) { const lamp = u.kind === 'lamp'; u.cut = split(m, lamp ? 0.02 : -1); for (const o of u.cut.parts) { if (o !== m) o.userData.cut = null; if (lamp) this.lamps.push(o.userData.pane = { lamp: o }); else this.panes.push(new Pane(o, this)); } }
    return u.cut.parts[h.face ? u.cut.of[h.face.a] : 0].userData.pane;
  }
  /** A pane lets the bullet through: officer.js asks for each thing on its way. */
  glassAt(h) { return h.object.userData.kind === 'glass' ? this.part(h) : null; }
  local(p) { return (this.sprung ?? this.g).worldToLocal(_v.copy(p)); }

  /** A bullet arrives (fx.js): what it does to the thing it hit. Returns what to show there: { surf, decal, on }. */
  struck(h) {
    const m = h.obj, kind = m.userData.kind, home = this.sprung ?? this.g; this.idle = false; m.userData.whole = true; this.jolt(h);      // (the marks lie on the whole shape: thrift.js leaves it)
   
    if (kind === 'glass' || kind === 'mirror') { const p = h.pane ?? this.part(h); p.struck(h); return { surf: 'glass', decal: false }; }
    if (kind === 'lamp') { const p = h.pane ?? this.part(h); this.breakLamp(p.lamp, h); return { surf: 'glass', decal: false }; }
    if (kind === 'beacon') { if (!m.userData.dead) this.breakBeacon(m, h); return { surf: 'glass', decal: false }; }
    const w = this.wheelAt(m, h.point);
    if (w) { const rim = w.r < w.w.rim; if (!rim && !w.w.flat) this.blow(w.w, h.point, h.normal); return rim ? { surf: 'metal', on: w.w.o ?? home } : { surf: 'rubber', on: w.w.o ?? home, decal: !w.low }; }
    const R = this.rig, p = this.local(h.point).clone(); if (R.armour) return { surf: 'armour', on: home };
    _ray.origin.copy(p); _ray.direction.copy(h.dir).transformDirection(_m.copy(home.matrixWorld).invert());
    const into = (b, far) => b && (b.containsPoint(p) || (_ray.intersectBox(b, _w) && _w.distanceTo(p) < far));
    if (into(R.engine, 0.5)) this.hurtEngine(h);
    else if (into(R.tank, 0.35)) { this.tank++; if (this.tank < 5) leak(h.point, h.normal, { speed: 1.3, life: 55, kind: 'water', size: 1.3 }); if (R.burns && this.tank > 2 && (this.engine > 3 || Math.random() < 0.2)) this.ignite(); }
    else if (into(R.water, 0.2)) { this.wet = (this.wet ?? 0) + 1; if (this.wet < 8) leak(h.point, h.normal, { speed: 2 + 1.6 * clamp(R.water.max.y - p.y, 0, 1.2), life: 70, size: 1.7 }); }
    return R.cabin?.containsPoint(p) ? { surf: 'cloth', on: home } : { surf: 'metal', on: home };
  }
  jolt(h) { if (!this.sprung) return; const p = this.local(h.point), d = _d.copy(h.dir).transformDirection(_m.copy(this.g.matrixWorld).invert()); this.vel[1] += 0.02 * d.x * clamp(p.y, 0, 2) * 0.5; this.vel[2] += 0.008 * d.z * clamp(p.y, 0, 2); }

  breakLamp(o, h) {
    if (o.userData.dead) return; o.userData.dead = true; if (o.material.transparent) { o.removeFromParent(); swap(bulletTargets, o, []); } else o.material = DARK;
    this.crumbs(h, 16); sfx.tinkle(h.point); sfx.tinkle(h.point);
  }
  breakBeacon(m, h) {
    m.userData.dead = true; const geo = m.geometry, P = geo.attributes.position, I = geo.index, n = I ? I.count : P.count, ix = (i) => (I ? I.getX(i) : i); geo.computeBoundingBox(); const b = geo.boundingBox, hh = b.max.y - b.min.y, tri = [], f = Math.random() * 6;
    for (let i = 0; i < n; i += 3) { const a = Math.atan2(P.getZ(ix(i)), P.getX(ix(i))), y = Math.max(P.getY(ix(i)), P.getY(ix(i + 1)), P.getY(ix(i + 2))); if (y < b.min.y + hh * (0.42 + 0.2 * Math.sin(a * 3 + f) + 0.12 * Math.sin(a * 7 + f * 2))) tri.push(ix(i), ix(i + 1), ix(i + 2)); }
    m.geometry = cutOut(geo, tri); m.material = m.material.clone(); m.material.emissiveIntensity = 0; m.material.color.multiplyScalar(0.55); m.material.side = THREE.DoubleSide; delete m.raycast; this.on.beacon?.(m); this.crumbs(h, 18, [0.1, 0.2, 0.5]); sfx.glass(h.point);
  }
  crumbs(h, n, col = [0.6, 0.66, 0.64]) { const fl = groundHeightAt(h.point.x, h.point.z, h.point.y) + 0.02; for (let i = 0; i < n; i++) spawnDebris(h.point.x + rr(-0.05, 0.05), h.point.y + rr(-0.05, 0.05), h.point.z + rr(-0.05, 0.05), h.normal.x * rr(0.3, 2) + rr(-0.7, 0.7), rr(-0.2, 1.3), h.normal.z * rr(0.3, 2) + rr(-0.7, 0.7), col, fl, rr(0.006, 0.014)); }

  /* ── tyres ── */
  places() {
    if (this.wheels) return this.wheels; const R = this.rig;
    this.wheels = R.nodes ? R.nodes.map((n) => this.g.getObjectByName(n)).filter(Boolean).map((o) => ({ o, c: o.position.clone(), R: R.R, rim: R.rim, hw: R.hw, twin: R.twin?.[o.name] ?? [0] }))
      : R.at.map(([x, z, two, flat]) => ({ o: null, c: V(x, R.R, z), R: R.R, rim: R.rim, hw: two ? R.twinHw : R.hw, twin: two ? R.twinAt : [0], flat: !!flat, k: flat ? 1 : 0, drop: 0 }));
    for (const w of this.wheels) { w.k ??= 0; w.drop ??= 0; } return this.wheels;
  }
  /** The wheel a point lies on, how far from its axle, and whether it is at the bottom (where the tyre gets squashed). */
  wheelAt(m, point) {
    const W = this.places(), own = W.find((w) => w.o && (m === w.o || m.parent === w.o || m.parent?.parent === w.o)), p = own ? null : this.g.worldToLocal(_v.copy(point)).clone();
    for (const w of own ? [own] : W) { if (!own && w.o && !w.cut) continue; const q = own ? own.o.worldToLocal(_w.copy(point)) : _w.copy(p).sub(w.c), r = Math.hypot(q.y, q.z); if (own || (Math.abs(q.x) < w.hw + 0.04 && r < w.R + 0.04)) return { w, r, low: point.y < this.g.position.y + (w.R - w.rim) * 1.4 }; }
    return null;
  }
  blow(w, point, normal) {
    w.flat = true; sfx.tyre(point); for (let i = 0; i < 4; i++) puff(_v.copy(point).addScaledVector(normal, 0.05), _w.copy(normal).multiplyScalar(rr(1.5, 3.5)).add(_d.set(rr(-0.4, 0.4), rr(0, 0.5), rr(-0.4, 0.4))), '#8c8880', 0.08, rr(0.4, 0.9), 3.2, 0.4);
    const fl = groundHeightAt(point.x, point.z, point.y) + 0.02; for (let i = 0; i < 9; i++) spawnDebris(point.x, point.y, point.z, normal.x * rr(1, 4) + rr(-1, 1), rr(0, 2.5), normal.z * rr(1, 4) + rr(-1, 1), [0.03, 0.03, 0.03], fl, rr(0.01, 0.025), 1.6);
    if (this.rig.flies) return; this.free(); w.hole = { p: w.o.worldToLocal(point.clone()), n: normal.clone() }; w.speed = 1 / ((this.rig.slow ?? 1.3) * rr(0.8, 1.3)); w.o.getWorldPosition(_v); w.under = clamp(groundHeightAt(_v.x, _v.z, _v.y) - (_v.y - w.R), this.rig.soft ?? 0, (w.R - w.rim) * 0.5);      // (how deep it stood in the grass)
    w.fall = (w.R - w.rim) * 0.76 - w.under;
    for (const m of w.meshes) { m.geometry = m.geometry.clone(); m.userData.rest = m.geometry.attributes.position.array.slice(); }
  }
  /** The first flat tyre: the wheels come apart from the body, the body goes on springs of its own. */
  cutWheels() {       // while the level loads (100–200 ms for the lorry): in play it would be a hitch
      const g = this.g, W = this.places(), out = []; const src = []; g.traverse((m) => { if (m.isMesh && m.userData.kind === 'body') src.push(m); }); const got = W.map(() => []), R = this.rig;
      for (const m of src) {
        const geo = m.geometry, P = geo.attributes.position, I = geo.index; if (!I) continue; if (!geo.boundingBox) geo.computeBoundingBox(); if (!W.some((w) => _box.setFromCenterAndSize(w.c, _v.set(w.hw * 2, R.R * 2, R.R * 2)).intersectsBox(geo.boundingBox))) continue; const J = I.array, n = I.count, whose = new Int8Array(P.count), A = P.isInterleavedBufferAttribute ? null : P.array, cut = W.map(() => []), stay = [];
        for (let i = 0; i < P.count; i++) { const x = A ? A[i * 3] : P.getX(i), y = A ? A[i * 3 + 1] : P.getY(i), z = A ? A[i * 3 + 2] : P.getZ(i); for (let k = 0; k < W.length; k++) { const w = W[k], dz = z - w.c.z, dy = y - w.c.y; if (Math.abs(x - w.c.x) < w.hw + 0.03 && dz * dz + dy * dy < (R.R + 0.025) ** 2) { whose[i] = k + 1; break; } } }
        for (let i = 0; i < n; i += 3) { const a = J[i], b = J[i + 1], c = J[i + 2], k = whose[a]; (k && whose[b] === k && whose[c] === k ? cut[k - 1] : stay).push(a, b, c); }
        if (stay.length === n) continue; cut.forEach((t, k) => { if (t.length) got[k].push([m, cutOut(geo, t, W[k].c)]); });
        if (stay.length) { const q = new THREE.BufferGeometry(); for (const k in geo.attributes) q.setAttribute(k, geo.attributes[k]); q.setIndex(new THREE.BufferAttribute(new Uint32Array(stay), 1)); q.boundingSphere = geo.boundingSphere; q.boundingBox = geo.boundingBox; out.push([m, q]); } else out.push([m, null]);
      }
      return { got, out };
  }
  free() {
    if (this.sprung) return; const g = this.g, W = this.places();
    if (this.cuts) {
      const got = this.cuts.got.map((L) => L.map(([m, geo]) => { const o = new THREE.Mesh(geo, m.material); o.castShadow = m.castShadow; o.receiveShadow = true; o.layers.mask = m.layers.mask; Object.assign(o.userData, { surface: 'metal', veh: this, kind: 'body' }); return o; }));
      for (const [m, q] of this.cuts.out) if (q) m.geometry = q; else { m.removeFromParent(); swap(bulletTargets, m, []); swap(camBlockers, m, []); } this.cuts = null;
      W.forEach((w, k) => { w.o = new THREE.Group(); w.o.position.copy(w.c); w.cut = true; w.o.add(...got[k]); g.add(w.o); bulletTargets.push(...got[k]); });
    }
    for (const w of W) { w.meshes = []; w.o.traverse((m) => { if (m.isMesh && m.userData.veh) w.meshes.push(m); }); }
    const own = new Set(W.map((w) => w.o)), S = this.sprung = new THREE.Group(); S.name = 'sprung'; for (const c of [...g.children]) if (!own.has(c) && c.material?.name !== 'under_shadow') S.add(c); g.add(S); g.updateMatrixWorld(true);
  }
  /** The tyre at k (0 … 1 flat): what would be under the ground is pressed up to it, the side wall folds out. */
  press(w) {
    const d = w.fall * ease(w.k); w.drop = d; w.o.position.y = w.c.y - d;
    for (const m of w.meshes) {
      const P = m.geometry.attributes.position, A = m.userData.rest, out = P.array; if (!A) continue; _n.set(0, -1, 0).applyQuaternion(_q.copy(w.o.quaternion).invert()); const F = w.R - d - w.under * ease(w.k);
      for (let i = 0; i < A.length; i += 3) {
        let x = A[i], y = A[i + 1], z = A[i + 2]; const r = Math.hypot(y, z), h = y * _n.y + z * _n.z; if (r > w.rim * 1.02 && h > 0) {
          let c = w.twin[0]; for (const t of w.twin) if (Math.abs(x - t) < Math.abs(x - c)) c = t; const s = h / r, t = clamp((r - w.rim) / (w.R - w.rim), 0, 1), side = clamp((x - c) / (w.R * 0.2), -1, 1); x += side * d * 0.5 * s * s * s * ease(clamp((t - 0.16) / 0.4, 0, 1)) * (1 - 0.6 * ease(clamp((t - 0.7) / 0.3, 0, 1)));
          if (h > F) { const e = h - F + 0.0015 * t; y -= _n.y * e; z -= _n.z * e; x += side * e * 0.35; }
        }
        out[i] = x; out[i + 1] = y; out[i + 2] = z;
      }
      P.needsUpdate = true;
    }
  }
  /** The plane the body settles on, by least squares over the wheels' drops: down, roll, pitch. */
  settle() {
    let n = 0, xx = 0, zz = 0, d = 0, dx = 0, dz = 0, mz = 0; for (const w of this.wheels) { n++; mz += w.c.z; } mz /= n; for (const w of this.wheels) { const z = w.c.z - mz; xx += w.c.x ** 2; zz += z * z; d += w.drop; dx += w.drop * w.c.x; dz += w.drop * z; }
    const b = dx / xx, c = dz / zz; this.goal = [-(d / n - c * mz), -b, c];
  }

  /* ── engine, fire ── */
  hurtEngine(h) {
    const E = ++this.engine, R = this.rig; if (R.flies) { if (E === 3) this.trail = this.plume({ n: 22, size: 0.7, life: 5, color: '#2c2a28', opacity: 0.8, rise: -0.1, grow: 1.6 }); if (E === 8) { this.trail.baseCol.set('#0f0e0d'); this.trail.size = 1.2; this.on.leave?.(); } return; }
    if (this.fire) return; if (E === 2) { leak(h.point.clone().setY(this.g.position.y + 0.45), h.normal, { speed: 0.25, life: 45, kind: 'oil', size: 1.2 }); this.steam = 1; sfx.hiss(h.point, 1.9); }
    if (E === 5) { this.smoke = this.plume({ n: 12, size: 0.5, life: 4.5, color: '#2a2826', opacity: 0.75, rise: 1.1, grow: 1.4 }); stopEngineAt(this.g.position.x, this.g.position.z); }
    if (E >= 11 && R.burns) this.ignite();
  }
  plume(o) { const s = new Smoke(this.top(), { spread: 0.5, ...o }); levelSmokes.push(s); return s; }
  top() { const b = this.rig.engine; return (this.sprung ?? this.g).localToWorld(V(0, b.max.y, (b.min.z + b.max.z) / 2)); }
  ignite() {
    if (this.fire || this.burnt) return; const R = this.rig, L = [], E = R.engine, C = R.cabin, g = this.g, add = (b, n, y0, h, w, a, c) => { for (let i = 0; i < n; i++) { const p = g.localToWorld(_v.set(rr(b.min.x, b.max.x) * 0.9, 0, rr(b.min.z, b.max.z))); L.push([p.x, g.position.y + y0 + rr(0, 0.2), p.z, rr(...h), rr(...w), rr(a, c)]); } };
    const body = []; g.traverse((m) => { if (m.isMesh && m.userData.kind === 'body') body.push(m); }); const rc = new THREE.Raycaster(); rc.far = 1.6;
    for (let i = 0; i < 15; i++) { rc.set(g.localToWorld(_v.set(rr(E.min.x, E.max.x) * 0.85, E.max.y + 0.6, rr(E.min.z, E.max.z - 0.12))).clone(), V(0, -1, 0)); const h = rc.intersectObjects(body, false)[0]; if (h && h.point.y > g.position.y + E.min.y + 0.2) L.push([h.point.x, h.point.y - 0.06, h.point.z, rr(0.5, 1.15), rr(0.35, 0.7), rr(0, 0.3)]); }
    add(E, 6, 0.15, [0.3, 0.6], [0.35, 0.6], 0.2, 0.5); const sill = C.min.y + (C.max.y - C.min.y) * 0.55, side = (x) => new THREE.Box3(V(x, 0, C.min.z + 0.1), V(x, 0, C.max.z - 0.1)); add(C, 7, sill - 0.25, [0.35, 0.6], [0.5, 0.8], 0.45, 0.9); for (const x of [C.min.x, C.max.x]) add(side(x * 1.08), 5, sill, [0.6, 1.25], [0.35, 0.65], 0.5, 1); if (R.tank) add(R.tank, 5, 0.05, [0.4, 0.9], [0.4, 0.7], 0.6, 1);
    const mat = flameMaterial(), m = flameMesh(L, mat); scene.add(m); mat.uniforms.k.value = 0;
    this.smoke ??= this.plume({ n: 12 }); Object.assign(this.smoke, { size: 1.0, grow: 1.5, life: 7.5, rise: 1.9, opacity: 1.1, spread: 0.9, lit: true, soot: true }); this.smoke.baseCol.set('#15120f'); while (this.smoke.parts.length < 34) this.smoke.parts.push({ p: V(), v: V(), t: 0, live: false, rot: 0, ang: 0, ph: Math.random() * 6.28, s: 1, op: 0, col: new THREE.Color() });
    levelSmokes.splice(levelSmokes.indexOf(this.smoke), 1); this.glow = addFire({ smoke: this.smoke, lit: true, basePos: this.top().setY(g.position.y + E.max.y + 1.5), range: 15, baseInt: 0, ph: Math.random() * 9, jitter: 0, jitterTarget: 0, jitterT: 0 });
    this.fire = { t: 0, k: 0, m, mat, next: 6, crack: 0 }; this.steam = 0; stopEngineAt(g.position.x, g.position.z); sfx.whoosh(this.top(), 0.5);
    this.coat = new Map(); g.traverse((o) => { if (o.isMesh && o.userData.veh && o.userData.kind === 'body') { if (!this.coat.has(o.material)) { const c = o.material.clone(); c.userData = {}; this.coat.set(o.material, { c, k: scorch(c), r: c.roughness, e: c.envMapIntensity, m: c.metalness }); } o.material = this.coat.get(o.material).c; } });
  }
  burn(dt) {
    const f = this.fire, g = this.g; f.t += dt; const t = f.t, up = t < 52 ? 1 - Math.exp(-t / 7) : Math.max(0, 1 - (t - 52) / 16); f.k = up; f.mat.uniforms.t.value = t + 7; f.mat.uniforms.ex.value = Math.max(1, eyes.k ?? 1); f.mat.uniforms.k.value = Math.min(1, up * 1.05); this.glow.baseInt = 15 * up; this.smoke.opacity = 0.35 + 0.8 * up;
    const ch = ease(clamp((t - 3) / 26, 0, 1)); for (const q of this.coat.values()) { q.k.value = ch; q.c.roughness = q.r + (0.97 - q.r) * ch; q.c.envMapIntensity = q.e * (1 - 0.8 * ch); q.c.metalness = q.m * (1 - 0.7 * ch); }
    if ((f.crack -= dt) < 0 && up > 0.1) { f.crack = 0.34; sfx.crackle(this.top(), up); }
    if (t > f.next) {        // the heat: panes crack and fall, lamps, one tyre after another
      f.next = t + rr(0.7, 1.9); if (!f.cut) { f.cut = true; const L = []; g.traverse((m) => { if (m.isMesh && m.userData.kind === 'glass' && !m.userData.pane && m.userData.veh) L.push(m); }); for (const m of L) this.part({ object: m, face: null }); }
      const p = this.panes.find((q) => !q.gone), w = t > 12 && this.places().find((q) => !q.flat); if (p && (!w || Math.random() < 0.7)) p.shatter(_d.set(rr(-1, 1), 0.3, rr(-1, 1)).normalize()); else if (w) { const s = Math.sign(w.c.x); this.blow(w, g.localToWorld(V(w.c.x + s * w.hw, w.c.y, w.c.z)), V(s, 0, 0).transformDirection(g.matrixWorld)); }
    }
    if (!f.bang && t > 15 && this.rig.tank) { f.bang = true; this.flash(); }
    if (f.ball && (f.ball.t += dt) > 1.5) { f.ball.m.removeFromParent(); f.ball.m.geometry.dispose(); f.ball = null; } else if (f.ball) { const b = f.ball; b.mat.uniforms.t.value = b.t * 1.6 + 3; b.mat.uniforms.k.value = Math.min(1, b.t * 7) * clamp((1.5 - b.t) / 0.9, 0, 1); this.glow.baseInt = 15 + 60 * clamp(1 - b.t, 0, 1); }
    if (t > 68) { f.m.removeFromParent(); f.m.geometry.dispose(); this.fire = null; this.burnt = true; this.glow.lit = false; this.cold = 45; }
  }
  /** The vapour in the tank goes up: one big breath of fire, every pane left goes, the car jumps. */
  flash() {
    const g = this.g, c = g.localToWorld(this.rig.tank.getCenter(V())), L = []; for (let i = 0; i < 16; i++) { const a = Math.random() * 6.28, r = rr(0, 1.1); L.push([c.x + Math.cos(a) * r, g.position.y + rr(0.1, 0.7), c.z + Math.sin(a) * r, rr(1.8, 3.6) * (1 - r * 0.4), rr(1, 1.9), rr(0, 0.5)]); }
    const mat = flameMaterial(), m = flameMesh(L, mat); scene.add(m); this.fire.ball = { m, mat, t: 0 }; sfx.whoosh(c, 1.4); for (const p of this.panes) p.shatter(_d.set(rr(-1, 1), 0.4, rr(-1, 1)).normalize(), true);
    this.free(); this.vel[0] += 1.15; this.vel[2] += this.rig.tank.min.z < 0 ? 0.3 : -0.3; for (let i = 0; i < 9; i++) puff(_v.copy(c).add(_w.set(rr(-0.7, 0.7), rr(0.6, 2), rr(-0.7, 0.7))), _w.set(rr(-1.4, 1.4), rr(1, 3), rr(-1.4, 1.4)), '#161310', rr(0.7, 1.2), rr(1.6, 2.8), 1.8, 0.65);
    const fl = g.position.y + 0.02; for (let i = 0; i < 26; i++) spawnDebris(c.x, c.y + 0.3, c.z, rr(-5, 5), rr(2, 6), rr(-5, 5), [0.05, 0.045, 0.04], fl, rr(0.02, 0.05), 1.4); vehicleEvents.bang?.(c, 9);
  }

  update(dt) {
    if (this.idle) return; this.t += dt;
    if (this.steam && (this.sT = (this.sT ?? 0) - dt) < 0) { this.sT = 0.11; this.steam = Math.max(0, this.steam - 0.11 / 50); const b = this.rig.engine, p = (this.sprung ?? this.g).localToWorld(_v.set(rr(-0.3, 0.3), b.max.y, rr(b.min.z + 0.3, b.max.z))); puff(p, _w.set(rr(-0.15, 0.15), rr(0.7, 1.3), rr(-0.15, 0.15)), '#dfe3e3', 0.24, rr(1.1, 2), 2.5, 0.42 * Math.min(1, this.steam * 2)); }
    if (this.trail) this.trail.pos.copy(this.top()); if (this.fire) this.burn(dt); else if (this.smoke && !this.burnt) this.smoke.pos.copy(this.top());
    if (this.cold > 0) { this.cold -= dt; this.smoke.opacity = 0.35 * clamp(this.cold / 20, 0, 1); }
    if (!this.sprung) return; let moved = false;
    for (const w of this.wheels) if (w.hole && w.k < 1) { w.k = Math.min(1, w.k + dt * w.speed); this.press(w); moved = true; if (Math.random() < dt * 14 * (1 - w.k)) { w.o.localToWorld(_v.copy(w.hole.p)); puff(_v, _w.copy(w.hole.n).multiplyScalar(1.4), '#a29d93', 0.05, 0.4, 3, 0.22); } }
    if (moved) this.settle(); const S = this.sprung, K = [90, 70, 60]; let live = moved;
    for (let n = 0; n < 2; n++) for (let i = 0; i < 3; i++) { this.vel[i] += ((this.goal[i] - this.pose[i]) * K[i] - this.vel[i] * 4.2) * dt / 2; this.pose[i] += this.vel[i] * dt / 2; if (Math.abs(this.vel[i]) > 1e-4) live = true; }
    if (live) { S.position.y = this.pose[0]; S.rotation.set(this.pose[2], 0, this.pose[1]); }
  }
}
/** Paint that burns off: soot first, from the noise outwards, in the end bare steel grey with ash and rust. Returns the uniform 0 … 1. */
function scorch(m) {
  const k = { value: 0 }; m.onBeforeCompile = (sh) => {
    sh.uniforms.bK = k; sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vBp;\nvoid main() { vBp = position;');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `uniform float bK; varying vec3 vBp;
      float bh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float bn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y), mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {`).replace('#include <map_fragment>', `#include <map_fragment>
      { float a = bn(vBp * 2.3) * 0.6 + bn(vBp * 6.1) * 0.28 + bn(vBp * 17.0) * 0.12, b = bn(vBp * 4.0 + 7.0) * 0.6 + bn(vBp * 23.0) * 0.4;
        vec3 burnt = mix(vec3(0.012, 0.010, 0.009), vec3(0.085, 0.076, 0.068), smoothstep(0.5, 0.72, a)); burnt = mix(burnt, vec3(0.095, 0.036, 0.014), smoothstep(0.52, 0.68, b) * 0.75);
        diffuseColor.rgb = mix(diffuseColor.rgb, burnt, smoothstep(0.0, 0.32, bK * 1.32 - a)); }`);
  }; m.customProgramCacheKey = () => 'scorch'; return k;
}

/** Make a loaded vehicle (root `g`, name as in RIGS) breakable. Call when its materials are final. on.beacon(mesh): its blue light is gone; on.leave(): a helicopter has had enough. */
export function breakable(g, name, on = {}) { return new Vehicle(g, name, on); }
export function updateDamage(dt) { for (const v of all) v.update(dt); updateLeaks(dt); }
export const damaged = all;
void camera;
