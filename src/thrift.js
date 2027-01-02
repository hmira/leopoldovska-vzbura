// Leopoldovská vzbura — drawing only what the picture needs, without changing the picture.
//   inSquares(mesh)        one huge mesh (the fortress is merged by material, so a part of every mesh is always in view) is drawn by the squares
//                          of ground that the camera of this very pass sees: picture, shadow map, mirror, reflection each on its own
//   farShapes(g, name)     a parked vehicle gets simpler index buffers (baked by tools/vehicle_lod.py); which one is drawn is decided by how many
//                          pixels it is off by, never more than PX
//   followBone(mesh, bone) a skinned man is left out when he is not in the picture (his meshes' own spheres stand where he was first posed)
//   pass.n                 the number of the picture being made: what has been worked out for it is not worked out again for its other passes
// The swap is made in the hooks right round the draw call, so everything else (rays, damage, colliders) sees the whole mesh.
import * as THREE from 'three';

export const pass = { n: 0, poses: true };
// the ambient occlusion looks at the same scene through the same camera a moment later: bones stand as they stood
const _update = THREE.Skeleton.prototype.update;
THREE.Skeleton.prototype.update = function () { if (pass.poses) _update.call(this); };

const _m = new THREE.Matrix4(), _pl = Array.from({ length: 6 }, () => new THREE.Vector4());
/** The six planes of a camera's view in the mesh's own space (x, y, z, w; inside is positive). */
function planes(camera, mesh) {
  const e = _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld).elements;
  _pl[0].set(e[3] + e[0], e[7] + e[4], e[11] + e[8], e[15] + e[12]); _pl[1].set(e[3] - e[0], e[7] - e[4], e[11] - e[8], e[15] - e[12]);
  _pl[2].set(e[3] + e[1], e[7] + e[5], e[11] + e[9], e[15] + e[13]); _pl[3].set(e[3] - e[1], e[7] - e[5], e[11] - e[9], e[15] - e[13]);
  _pl[4].set(e[3] + e[2], e[7] + e[6], e[11] + e[10], e[15] + e[14]);      // near (the far one is not asked: in the wet ground's mirrored view it is bent)
  return _pl;
}

/* ───────────── The fortress by squares ───────────── */
const BRIDGE = 8000 * 3, MOST = 3;       // a gap this small is drawn through rather than starting another call; and at most so many calls
/** Sorts the mesh's triangles by squares (before anything remembers their numbers) and draws only the squares in view. */
export function inSquares(mesh, size = 14, least = 4000) {
  const g = mesh.geometry, I = g.index, P = g.attributes.position; if (!I || I.count < least * 3 || g.groups.length > 1 || Array.isArray(mesh.material) || g.userData.squares) return false;
  mesh.updateWorldMatrix(true, false); const v = new THREE.Vector3(), M = mesh.matrixWorld, n = I.count / 3, key = new Float64Array(n); let x0 = 1e9, z0 = 1e9; const cx = new Float32Array(n), cz = new Float32Array(n);
  for (let t = 0; t < n; t++) { let x = 0, z = 0; for (let k = 0; k < 3; k++) { v.fromBufferAttribute(P, I.getX(t * 3 + k)).applyMatrix4(M); x += v.x / 3; z += v.z / 3; } cx[t] = x; cz[t] = z; x0 = Math.min(x0, x); z0 = Math.min(z0, z); }
  for (let t = 0; t < n; t++) key[t] = hilbert(Math.floor((cx[t] - x0) / size), Math.floor((cz[t] - z0) / size));      // neighbours on the ground are neighbours in the buffer
  const order = Uint32Array.from({ length: n }, (_, t) => t).sort((a, b) => key[a] - key[b] || a - b), old = I.array.slice(), cells = [];
  let c = null;
  for (let i = 0; i < n; i++) {
    const t = order[i]; if (!c || c.key !== key[t]) { c = { key: key[t], start: i * 3, count: 0, lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }; cells.push(c); }
    for (let k = 0; k < 3; k++) { const q = old[t * 3 + k]; I.array[i * 3 + k] = q; v.fromBufferAttribute(P, q); for (const [a, w] of [[0, v.x], [1, v.y], [2, v.z]]) { if (w < c.lo[a]) c.lo[a] = w; if (w > c.hi[a]) c.hi[a] = w; } }
    c.count += 3;
  }
  I.needsUpdate = true; if (cells.length < 2) return false;
  g.userData.squares = cells.length; const N = cells.length, box = new Float32Array(N * 6), from = new Uint32Array(N), many = new Uint32Array(N);
  cells.forEach((q, i) => { box.set([...q.lo, ...q.hi], i * 6); from[i] = q.start; many[i] = q.count; });
  const runs = [], all = g.drawRange.count;
  const look = (camera) => {
    const pl = planes(camera, mesh); runs.length = 0; let end = -1;
    for (let i = 0; i < N; i++) {
      const b = i * 6; let see = true;
      for (let p = 0; p < 5; p++) { const q = pl[p]; if (q.x * box[q.x > 0 ? b + 3 : b] + q.y * box[q.y > 0 ? b + 4 : b + 1] + q.z * box[q.z > 0 ? b + 5 : b + 2] + q.w < 0) { see = false; break; } }
      if (!see) continue;
      if (end >= 0 && from[i] - end <= BRIDGE) runs[runs.length - 1] = from[i] + many[i]; else runs.push(from[i], from[i] + many[i]);
      end = from[i] + many[i];
    }
    while (runs.length > MOST * 2) { let w = 1, d = Infinity; for (let i = 1; i + 1 < runs.length; i += 2) if (runs[i + 1] - runs[i] < d) { d = runs[i + 1] - runs[i]; w = i; } runs.splice(w, 2); }      // the smallest gaps are closed
  };
  const first = () => g.setDrawRange(runs[0] ?? 0, runs.length ? runs[1] - runs[0] : 0);
  const rest = (renderer, camera, scene, geometry, material, group) => {
    for (let i = 2; i < runs.length; i += 2) { g.setDrawRange(runs[i], runs[i + 1] - runs[i]); renderer.renderBufferDirect(camera, scene, geometry, material, mesh, group); }
    g.setDrawRange(0, all);
  };
  const b0 = mesh.onBeforeRender, a0 = mesh.onAfterRender, bs = mesh.onBeforeShadow, as = mesh.onAfterShadow;
  mesh.onBeforeRender = function (r, s, camera, ...q) { b0.call(this, r, s, camera, ...q); if (geoOf(this, g)) { look(camera); first(); } };
  mesh.onAfterRender = function (r, s, camera, geometry, material, group) { if (geoOf(this, g)) rest(r, camera, s, geometry, material, group); a0.call(this, r, s, camera, geometry, material, group); };
  mesh.onBeforeShadow = function (r, o, camera, sc, ...q) { bs.call(this, r, o, camera, sc, ...q); if (geoOf(this, g)) { look(sc); first(); } };
  mesh.onAfterShadow = function (r, o, camera, sc, geometry, material, group) { if (geoOf(this, g)) rest(r, sc, null, geometry, material, group); as.call(this, r, o, camera, sc, geometry, material, group); };
  return true;
}
const geoOf = (m, g) => m.geometry === g;
function hilbert(x, y, n = 64) { let d = 0; for (let s = n >> 1; s > 0; s >>= 1) { const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0; d += s * s * ((3 * rx) ^ ry); if (!ry) { if (rx) { x = n - 1 - x; y = n - 1 - y; } const t = x; x = y; y = t; } } return d; }

/* ───────────── Vehicles from afar ───────────── */
const PX = 0.6;             // how far off a simpler shape may be, in pixels of the picture it is drawn into
const _c = new THREE.Vector3(), _e = new THREE.Vector3(), _size = new THREE.Vector2();
const baked = {};
/** models/vehicles/<name>.lod.json + .bin → index buffers for the meshes of g (by name). Without the files the vehicle stays whole. */
export async function farShapes(g, name) {
  const d = await (baked[name] ??= Promise.all([fetch(`models/vehicles/${name}.lod.json`).then((r) => r.json()), fetch(`models/vehicles/${name}.lod.bin`).then((r) => r.arrayBuffer())])
    .then(([m, b]) => Object.fromEntries(Object.entries(m).map(([k, q]) => [k, { ...q, at: q.levels.map((l) => ({ err: l.err, index: new THREE.BufferAttribute(q.wide ? new Uint32Array(b, l.from, l.count) : new Uint16Array(b, l.from, l.count), 1) })) }]))).catch(() => ({})));
  g.traverse((m) => {
    const q = m.isMesh && d[m.name], geo = m.geometry; if (!q || !geo.index || geo.index.count !== q.count || geo.attributes.position.count !== q.verts) return;      // (the bake belongs to another model: whole)
    if (!geo.boundingSphere) geo.computeBoundingSphere(); const whole = geo.index;
    const pick = (camera, h) => {
      const s = m.matrixWorld.getMaxScaleOnAxis(); _c.copy(geo.boundingSphere.center).applyMatrix4(m.matrixWorld); const near = Math.max(0.3, _c.distanceTo(_e.setFromMatrixPosition(camera.matrixWorld)) - geo.boundingSphere.radius * s);
      const px = camera.isOrthographicCamera ? h * camera.zoom / (camera.top - camera.bottom) : h * 0.5 * camera.projectionMatrix.elements[5] / near;
      let best = null; if (m.userData.whole) return best; for (const l of q.at) if (l.err * s * px < PX) best = l.index; return best;
    };
    const put = (i) => { if (i && m.geometry === geo && geo.index === whole) geo.index = i; }, back = () => { if (geo.index !== whole && q.at.some((l) => l.index === geo.index)) geo.index = whole; };
    const b0 = m.onBeforeRender, a0 = m.onAfterRender, bs = m.onBeforeShadow, as = m.onAfterShadow;
    m.onBeforeRender = function (r, s, camera, ...z) { b0.call(this, r, s, camera, ...z); const t = r.getRenderTarget(); put(pick(camera, t ? t.height : r.getDrawingBufferSize(_size).y)); };
    m.onAfterRender = function (...z) { back(); a0.apply(this, z); };
    m.onBeforeShadow = function (r, o, camera, sc, ...z) { bs.call(this, r, o, camera, sc, ...z); put(pick(sc, r.getRenderTarget()?.height ?? 1024)); };
    m.onAfterShadow = function (...z) { back(); as.apply(this, z); };
  });
}

/* ───────────── Men out of the picture ───────────── */
const _inv = new THREE.Matrix4();
/** A skinned mesh is in the picture when the ball round this bone is (r in metres, generous: outstretched arms, a wide coat). */
export function followBone(mesh, bone, r = 1.6) {
  const at = new THREE.Vector3();
  mesh.frustumCulled = true;
  mesh.boundingSphere = { isSphere: true, clone: () => null,
    get center() { return at.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(_inv.copy(mesh.matrixWorld).invert()); },
    get radius() { return r / mesh.matrixWorld.getMaxScaleOnAxis(); } };
}

/* ───────────── The first thing a ray meets ───────────── */
const _hits = [], _last = new WeakMap();
/** Can the ray meet the ball round this mesh at all? (thousands of targets: this is asked of every one of them, by plain numbers) */
function mayMeet(rc, o) {
  const s = o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.geometry?.boundingSphere; if (!s) return true;
  const e = o.matrixWorld.elements, c = s.center, O = rc.ray.origin, D = rc.ray.direction, x = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12] - O.x, y = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13] - O.y, z = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14] - O.z;
  const r2 = s.radius * s.radius * Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]) * 1.002 + 1e-6, d2 = x * x + y * y + z * z;
  if (d2 <= r2) return true; const t = x * D.x + y * D.y + z * D.z; if (t < 0 || d2 - t * t > r2) return false;
  const f = rc.far; return t <= f || (t - f) * (t - f) <= r2;
}
/* What asOne has found standing still is asked by squares: one ball round the square, and only when the ray meets it, the things in it. Whoever moves is asked by himself (asOne looks every picture). */
const _still = new WeakMap(), CELL = 6; let _stir = 0;
function squaresOf(list) {
  let q = _still.get(list); if (q && q.stir === _stir && q.n === list.length && q.a === list[0] && q.b === list[q.n - 1]) return q;
  q = { stir: _stir, n: list.length, a: list[0], b: list[list.length - 1], cells: [], rest: [] }; const by = new Map();
  for (const o of list) {
    const s = o.userData.still && o.geometry.boundingSphere; if (!s) { q.rest.push(o); continue; }
    const e = o.matrixWorld.elements, c = s.center, x = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12], y = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13], z = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14], r = s.radius * o.matrixWorld.getMaxScaleOnAxis() * 1.001 + 1e-3;
    const k = Math.floor(x / CELL) + ' ' + Math.floor(y / CELL) + ' ' + Math.floor(z / CELL); let w = by.get(k); if (!w) { w = { list: [], at: [], x: 0, y: 0, z: 0, r: 0 }; by.set(k, w); q.cells.push(w); } w.list.push(o); w.at.push(x, y, z, r);
  }
  for (const w of q.cells) { const n = w.list.length; for (let i = 0; i < n * 4; i += 4) { w.x += w.at[i] / n; w.y += w.at[i + 1] / n; w.z += w.at[i + 2] / n; } for (let i = 0; i < n * 4; i += 4) w.r = Math.max(w.r, Math.hypot(w.at[i] - w.x, w.at[i + 1] - w.y, w.at[i + 2] - w.z) + w.at[i + 3]); }
  _still.set(list, q); return q;
}
function ballMet(rc, cx, cy, cz, r) {
  const O = rc.ray.origin, D = rc.ray.direction, x = cx - O.x, y = cy - O.y, z = cz - O.z, r2 = r * r, d2 = x * x + y * y + z * z; if (d2 <= r2) return true;
  const t = x * D.x + y * D.y + z * D.z; if (t < 0 || d2 - t * t > r2) return false; const f = rc.far; return t <= f || (t - f) * (t - f) <= r2;
}
/** The nearest hit beyond `near` (what intersectObjects(list).find(…) gives): what was hit last time goes first, and nothing behind the best hit so far is looked through. */
export function firstHit(rc, list, near = 0) {
  const n0 = rc.near, f0 = rc.far, was = _last.get(list), Q = squaresOf(list); let best = null; rc.near = Math.max(0, near); rc.first = true;
  const ask = (o) => { _hits.length = 0; rc.intersectObject(o, false, _hits); for (const h of _hits) if (h.distance >= near && (!best || h.distance < best.distance)) best = h; if (best) rc.far = Math.min(f0, best.distance); };
  if (was && list.includes(was) && mayMeet(rc, was)) ask(was);
  for (const o of Q.rest) if (o !== was && mayMeet(rc, o)) ask(o);
  for (const w of Q.cells) if (ballMet(rc, w.x, w.y, w.z, w.r)) for (let i = 0; i < w.list.length; i++) { const o = w.list[i], k = i * 4; if (o !== was && ballMet(rc, w.at[k], w.at[k + 1], w.at[k + 2], w.at[k + 3])) ask(o); }
  rc.near = n0; rc.far = f0; rc.first = false; if (best) _last.set(list, best.object); return best;
}

/* ───────────── What stands still is drawn as one ───────────── */
// A yard full of window frames, bars and doors was 500 draw calls of a hundred triangles each: half of all the calls of a picture, and calls are what heats the Mac.
const AWAY = new THREE.Sphere(new THREE.Vector3(), -1e12);      // a ball no camera ever meets: the mesh stays visible, hit by rays and everything else, only it is not drawn by itself
const _meets = THREE.Frustum.prototype.intersectsObject;
THREE.Frustum.prototype.intersectsObject = function (o) { return o.boundingSphere === AWAY ? false : _meets.call(this, o); };
/** A childless thing whose place, turn, size and parent are as last time keeps its matrices (three works them all out again every picture). */
function keepMatrix(m) {
  const plain = m.updateMatrixWorld, w = new Float64Array(22).fill(NaN); m.moves = 0;      // (moves: how many times they were worked out; sift looks at the matrix only when this has grown)
  m.updateMatrixWorld = function (force) {
    const P = this.parent; if (!P || !this.matrixAutoUpdate || !this.matrixWorldAutoUpdate || this.children.length) { this.moves++; return plain.call(this, force); }
    const p = this.position, q = this.quaternion, s = this.scale, e = P.matrixWorld.elements;
    if (w[0] === p.x && w[1] === p.y && w[2] === p.z && w[3] === q._x && w[4] === q._y && w[5] === q._z && w[6] === q._w && w[7] === s.x && w[8] === s.y && w[9] === s.z
      && w[10] === e[0] && w[11] === e[1] && w[12] === e[2] && w[13] === e[4] && w[14] === e[5] && w[15] === e[6] && w[16] === e[8] && w[17] === e[9] && w[18] === e[10] && w[19] === e[12] && w[20] === e[13] && w[21] === e[14]) return;
    this.moves++; plain.call(this, force); w[0] = p.x; w[1] = p.y; w[2] = p.z; w[3] = q._x; w[4] = q._y; w[5] = q._z; w[6] = q._w; w[7] = s.x; w[8] = s.y; w[9] = s.z;
    w[10] = e[0]; w[11] = e[1]; w[12] = e[2]; w[13] = e[4]; w[14] = e[5]; w[15] = e[6]; w[16] = e[8]; w[17] = e[9]; w[18] = e[10]; w[19] = e[12]; w[20] = e[13]; w[21] = e[14];
  };
}
const PLAIN = THREE.Object3D.prototype, RAYS = 0b11100000;      // (layers 5-7 are for rays only)
const _sets = []; let _seen = -1;
/** Small opaque meshes of one material under `root` get one common geometry, where each stands. Every picture asks: has he moved, been hidden, broken, given another look? Then he is out of it (or back). */
export function asOne(root, scene, most = 6000) {
  root.updateMatrixWorld(true); const by = new Map(), n3 = new THREE.Matrix3(), v = new THREE.Vector3();
  root.traverse((m) => {
    const g = m.geometry, mt = m.material; if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || m.isBatchedMesh || Array.isArray(mt) || !mt || mt.transparent || mt.isShaderMaterial || m.userData.asOne || m.children.length || !m.frustumCulled || m.renderOrder || m.customDepthMaterial || Object.hasOwn(m, 'boundingSphere')) return;
    if (m.onBeforeRender !== PLAIN.onBeforeRender || m.onAfterRender !== PLAIN.onAfterRender || m.onBeforeShadow !== PLAIN.onBeforeShadow || Object.keys(g.morphAttributes).length || g.groups.length > 1 || g.drawRange.count !== Infinity || g.drawRange.start) return;
    const P = g.attributes.position, N = (g.index ?? P)?.count; if (!N || N > most || N % 3 || m.matrixWorld.determinant() <= 0) return; for (let p = m.parent; p; p = p.parent) if (p.isBone || p.isSprite) return;
    const A = Object.keys(g.attributes).sort(); if (A.some((k) => g.attributes[k].isInterleavedBufferAttribute || g.attributes[k].isInstancedBufferAttribute)) return;
    const key = [mt.uuid, m.castShadow, m.receiveShadow, m.layers.mask & ~RAYS, ...A.map((k) => k + g.attributes[k].itemSize + g.attributes[k].normalized + g.attributes[k].array.constructor.name)].join(); (by.get(key) ?? by.set(key, []).get(key)).push(m);
  });
  let many = 0, calls = 0;
  for (const list of by.values()) {
    if (list.length < 2) continue; const m0 = list[0], total = list.reduce((s, m) => s + m.geometry.attributes.position.count, 0), g = new THREE.BufferGeometry(), set = { list: [], scene, index: null, src: null };
    for (const k in m0.geometry.attributes) { const a = m0.geometry.attributes[k], world = k === 'position' || k === 'normal' || k === 'tangent'; g.setAttribute(k, new THREE.BufferAttribute(world ? new Float32Array(total * a.itemSize) : new a.array.constructor(total * a.itemSize), a.itemSize, world ? false : a.normalized)); }
    const src = new Uint32Array(list.reduce((s, m) => s + (m.geometry.index ?? m.geometry.attributes.position).count, 0)); let at = 0, i = 0;
    for (const m of list) {
      const h = m.geometry, c = h.attributes.position.count, n = (h.index ?? h.attributes.position).count; n3.getNormalMatrix(m.matrixWorld);
      for (const k in h.attributes) {
        const a = h.attributes[k], b = g.attributes[k]; if (k !== 'position' && k !== 'normal' && k !== 'tangent') { b.array.set(a.array.subarray(0, c * a.itemSize), at * a.itemSize); continue; }
        for (let t = 0; t < c; t++) { v.fromBufferAttribute(a, t); if (k === 'position') v.applyMatrix4(m.matrixWorld); else if (k === 'normal') v.applyMatrix3(n3).normalize(); else v.transformDirection(m.matrixWorld); b.setXYZ(at + t, v.x, v.y, v.z); if (a.itemSize === 4) b.setW(at + t, a.getW(t)); }
      }
      for (let t = 0; t < n; t++) src[i + t] = at + (h.index ? h.index.getX(t) : t);
      set.list.push({ m, from: i, n, e: m.matrixWorld.elements.slice(), geo: h, mat: m.material, ver: version(h), mask: m.layers.mask & ~RAYS, cast: m.castShadow, s: -1 }); m.userData.asOne = true; keepMatrix(m); if (!h.boundingSphere) h.computeBoundingSphere(); at += c; i += n;
    }
    set.src = src; set.index = new THREE.BufferAttribute(new Uint32Array(src.length), 1); set.index.setUsage(THREE.DynamicDrawUsage); g.setIndex(set.index); g.setDrawRange(0, 0);
    const o = new THREE.Mesh(g, m0.material); o.name = 'asOne'; o.castShadow = m0.castShadow; o.receiveShadow = m0.receiveShadow; o.layers.mask = m0.layers.mask & ~RAYS; o.frustumCulled = false; o.matrixAutoUpdate = false; o.raycast = () => {}; o.userData.asOne = true; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); g.boundingBox = new THREE.Box3();
    set.mesh = o; scene.add(o); _sets.push(set); many += list.length; calls++;
  }
  if (!scene.userData.asOne) { scene.userData.asOne = true; const b = scene.onBeforeRender; scene.onBeforeRender = function (...a) { b.apply(this, a); if (_seen !== pass.n || !pass.n) { _seen = pass.n; for (const s of _sets) if (s.scene === scene) sift(s); } }; }
  return { many, calls };
}
const version = (g) => g.attributes.position.version + (g.index?.version ?? 0);
function sift(S) {
  let fresh = false;
  for (const q of S.list) {
    const m = q.m, e = m.matrixWorld.elements, w = q.e; let s = 1;
    if (m.geometry !== q.geo || m.material !== q.mat || m.castShadow !== q.cast || (m.layers.mask & ~RAYS) !== q.mask || version(q.geo) !== q.ver) s = 2;
    else { if (q.moves !== m.moves) { q.moves = m.moves; q.away = false; for (let k = 0; k < 15; k++) if (e[k] !== w[k]) { q.away = true; break; } } if (q.away) s = 2; }
    if (s === 1) { let p = m; while (p && p.visible && p !== S.scene) p = p.parent; if (p !== S.scene) s = 0; }      // hidden, or taken out of the scene
    if (s === q.s) continue;
    if (s === 2) delete m.boundingSphere; else if (q.s === 2 || q.s === -1) m.boundingSphere = AWAY;
    const still = s !== 2; if (m.userData.still !== still) { m.userData.still = still; _stir++; } q.s = s; fresh = true;
  }
  if (!fresh) return; const I = S.index.array; let n = 0;
  for (const q of S.list) if (q.s === 1) { I.set(S.src.subarray(q.from, q.from + q.n), n); n += q.n; }
  S.mesh.geometry.setDrawRange(0, n); S.mesh.visible = n > 0; S.index.clearUpdateRanges(); S.index.addUpdateRange(0, n); S.index.needsUpdate = true;
}
