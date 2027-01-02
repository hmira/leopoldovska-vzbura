// Leopoldovská vzbura — every window of the game breaks. Three kinds of panes, one list:
//   glass    a real pane in a static mesh (upper storeys, dormers, towers, workshops, the block of level Vpád): its triangles go, teeth of glass stay in the frame
//   flat     a window only painted on a wall, or glass with a wall right behind it: a picture of the smashed window is laid over it
//   sashes   the windows one can open (doors.js) break there; they join in through `hooks.sashes` for blasts and things thrown
// Who breaks them: bullets (officer.js bulletPath → main.js), blasts (`blast`), a thrown can (`canFlies`), the marksman's rubber rounds (strecha.js).
// Broken glass itself (pieces in the air and on the ground, the teeth in the frame) is here too. Nothing in this file knows a level: see `hooks`.
import { THREE, scene, camera, canvasTex } from './core.js';

/** What the level gives: the floor under a place, sounds, dust, and the sashes of doors.js as they stand now ([{ c, n, r, u, w, h, gone, smash(dir, pieces) }]). */
export const hooks = { floor: () => 0, glass: null, tinkle: null, puff: null, sashes: () => [] };
export const panes = [];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), R = Math.random;
const _a = V(), _b = V(), _c = V(), _d = V(), UP = V(0, 1, 0);

/* ───────────── Pieces of glass ───────────── */
const shards = [];
// window glass is green at the edge and dark against the ground: a pale blue-white triangle read as a lit paper scrap
const shardMat = new THREE.MeshStandardMaterial({ color: '#4f5c59', roughness: 0.22, metalness: 0.0, envMapIntensity: 0.6, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
const shardGeo = (() => {          // an irregular sliver (fan of 5 edges), long and narrow like broken pane, not an equilateral triangle
  const pts = [[0, 0.052], [0.016, 0.014], [0.024, -0.026], [0.002, -0.044], [-0.019, -0.012]], v = [];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; v.push(0, 0, 0, a[0], a[1], 0, b[0], b[1], 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
})();
/** One piece of a broken pane thrown from `at` with the speed `v`. */
export function throwShard(at, v, size = 1) {
  const m = new THREE.Mesh(shardGeo, shardMat); m.position.copy(at); m.scale.setScalar(size); m.rotation.set(R() * 6, R() * 6, R() * 6); scene.add(m);
  shards.push({ m, v: v.clone(), w: V(R() * 14 - 7, R() * 14 - 7, R() * 14 - 7), life: 7 + R() * 6 });
}
// glass already lying on the floor: one instanced mesh for all of it (the night left well over a thousand pieces)
const LIE = 4096, lying = { m: null, n: 0 }, _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = V();
export function restShard(pos, scale, spin) {
  if (!lying.m) { lying.m = new THREE.InstancedMesh(shardGeo, shardMat, LIE); lying.m.count = 0; lying.m.frustumCulled = false; scene.add(lying.m); }
  lying.m.setMatrixAt(lying.n++ % LIE, _m4.compose(pos, _q.setFromEuler(_e.set(-Math.PI / 2, 0, spin)), _s.setScalar(scale)));      // (full: the oldest pieces go first)
  lying.m.count = Math.min(LIE, lying.n); lying.m.instanceMatrix.needsUpdate = true;
}
export function updateShards(dt) {
  for (let i = shards.length - 1; i >= 0; i--) {
    const s = shards[i], p = s.m.position; s.life -= dt;
    if (s.life > 0) {
      s.v.y -= 9.8 * dt; p.addScaledVector(s.v, dt); s.m.rotation.x += s.w.x * dt; s.m.rotation.y += s.w.y * dt; s.m.rotation.z += s.w.z * dt;
      const gh = hooks.floor(p.x, p.z, p.y + 0.3) + 0.01; if (p.y > gh) continue;
      p.y = gh; if (s.v.y < -1.5 && R() < 0.4) hooks.tinkle?.(p); restShard(p, s.m.scale.x, R() * 6);
    }
    scene.remove(s.m); shards.splice(i, 1);
  }
}

/* ───────────── What stays in the frame ───────────── */
/** Teeth of glass round the edge of a w × h picture, in the fill style already set. */
function teeth(x, w, h, rnd = R) {
  for (let e = 0; e < 4; e++) for (let i = 0; i < 9; i++) {
    const t0 = (i + rnd() * 0.6) / 9, t1 = (i + 0.4 + rnd() * 0.6) / 9, tm = (t0 + t1) / 2, k = 0.03 + rnd() * 0.15, P = { 0: [[t0, 0], [tm, k], [t1, 0]], 1: [[t0, 1], [tm, 1 - k], [t1, 1]], 2: [[0, t0], [k, tm], [0, t1]], 3: [[1, t0], [1 - k, tm], [1, t1]] }[e];
    x.beginPath(); for (const [u, v] of P) x.lineTo(u * w, v * h); x.fill();
  }
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { x.beginPath(); x.moveTo(u * w, v * h); x.lineTo((u + (u ? -1 : 1) * (0.1 + rnd() * 0.22)) * w, v * h); x.lineTo(u * w, (v + (v ? -1 : 1) * (0.1 + rnd() * 0.25)) * h); x.fill(); }
}
let teethTex = null;
/** The glass material cut down to its teeth (uv 0…1 across the pane). */
export function teethMat(base) {
  teethTex ??= canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; teeth(x, w, h); });
  const m = base.clone(); m.alphaMap = teethTex; m.alphaTest = 0.5; m.transparent = false; m.opacity = 1; m.depthWrite = true; m.side = THREE.DoubleSide; m.color.set('#b8c9cf'); return m;
}
// a smashed window as a picture: the dark room, teeth in the colour the whole pane had, the grille where it is painted too
const STYLES = { bars: { room: ['#08090a', '#121312'], glass: ['#3a4550', '#56646f'], bars: 5 }, dark: { room: ['#060707', '#0e0f0f'], glass: ['#39434a', '#4f5c64'] }, night: { room: ['#020203', '#05060a'], glass: ['#2a3740', '#3d4e59'], glow: 0.2 } };
const pictures = {};
function picture(style) {
  if (pictures[style]) return pictures[style];
  const S = STYLES[style], W = 256, H = 384, map = canvasTex(W * 4, H, (x) => {
    for (let k = 0; k < 4; k++) {
      x.save(); x.translate(k * W, 0); x.beginPath(); x.rect(0, 0, W, H); x.clip();
      const g = (c) => { const q = x.createLinearGradient(0, 0, 0, H); q.addColorStop(0, c[0]); q.addColorStop(1, c[1]); return q; };
      x.fillStyle = g(S.room); x.fillRect(0, 0, W, H); x.fillStyle = g(S.glass); teeth(x, W, H);
      if (S.bars) for (let i = 1; i <= S.bars; i++) { const b = W * i / (S.bars + 1); x.fillStyle = '#1c1d1e'; x.fillRect(b - 5, 0, 10, H); x.fillStyle = '#34363a'; x.fillRect(b - 5, 0, 2, H); }
      x.restore();
    }
  });
  const m = new THREE.MeshStandardMaterial({ name: 'smashed_' + style, map, roughness: 0.85, envMapIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  if (S.glow) { m.emissive = new THREE.Color('#ffffff'); m.emissiveMap = map; m.emissiveIntensity = S.glow; }
  return (pictures[style] = m);
}
/** One mesh for everything laid into the windows of `host` (a mesh or a group), filled as they break. */
function layer(host, mat, n) {
  const g = new THREE.BufferGeometry(), at = (k, s) => { const b = new THREE.BufferAttribute(new Float32Array(n * 6 * s), s); g.setAttribute(k, b); return b; }, P = at('position', 3), N = at('normal', 3), U = at('uv', 2); g.setDrawRange(0, 0);
  const m = new THREE.Mesh(g, mat); m.name = 'broken_panes'; m.frustumCulled = false; m.visible = false; m.receiveShadow = true; m.userData.noAO = true; m.layers.mask = host.layers.mask; host.add(m);
  let used = 0; const inv = new THREE.Matrix4(), rot = new THREE.Matrix3();
  m.userData.lay = (p, off, u0 = 0, u1 = 1) => {
    host.updateWorldMatrix(true, false); inv.copy(host.matrixWorld).invert(); rot.setFromMatrix4(inv); const fu = R() < 0.5, n_ = _b.copy(p.n).applyMatrix3(rot).normalize();
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      (p.at ? _a.copy(p.at[t < 0 ? (s < 0 ? 0 : 1) : s < 0 ? 3 : 2]) : _a.copy(p.c).addScaledVector(p.r, s * p.w / 2).addScaledVector(p.u, t * p.h / 2)).addScaledVector(p.n, off).applyMatrix4(inv);
      P.setXYZ(used, _a.x, _a.y, _a.z); N.setXYZ(used, n_.x, n_.y, n_.z); const k = (s + 1) / 2; U.setXY(used++, u0 + (u1 - u0) * (fu ? 1 - k : k), (t + 1) / 2);
    }
    P.needsUpdate = N.needsUpdate = U.needsUpdate = true; g.setDrawRange(0, used); m.visible = true;
  };
  return m;
}

/* ───────────── The panes of a mesh ───────────── */
/** A flat piece of glass from its corner points (world): middle, outward normal, its own right and up, size. */
function frameOf(pts, n) {
  n = n.clone().normalize(); const u = (Math.abs(n.y) > 0.95 ? V(0, 0, 1) : UP.clone()); u.addScaledVector(n, -u.dot(n)).normalize(); const r = V().crossVectors(u, n);
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 0; for (const p of pts) { const s = p.dot(r), t = p.dot(u); a = Math.min(a, s); b = Math.max(b, s); c = Math.min(c, t); d = Math.max(d, t); e += p.dot(n) / pts.length; }
  // a pane with four corners keeps them (the skylights are a little askew)
  const q = []; for (const p of pts) if (!q.some((o) => o.distanceTo(p) < 0.003)) q.push(p.clone()); const S = (i, j) => q.reduce((m, p) => (i * p.dot(r) + j * p.dot(u) > i * m.dot(r) + j * m.dot(u) ? p : m)), at = q.length === 4 ? [S(-1, -1), S(1, -1), S(1, 1), S(-1, 1)] : null;
  return { at: at && new Set(at).size === 4 ? at : null, c: V().addScaledVector(r, (a + b) / 2).addScaledVector(u, (c + d) / 2).addScaledVector(n, e), n, r, u, w: b - a, h: d - c, gone: false };
}
function triangles(mesh) {
  mesh.updateWorldMatrix(true, false); const g = mesh.geometry, P = g.attributes.position, I = g.index, n = (I ? I.count : P.count) / 3, out = [];
  const nm = g.attributes.normal, rot = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let t = 0; t < n; t++) {
    const i = [0, 1, 2].map((k) => (I ? I.getX(t * 3 + k) : t * 3 + k)), p = i.map((k) => V().fromBufferAttribute(P, k).applyMatrix4(mesh.matrixWorld)), N = V().crossVectors(_a.subVectors(p[1], p[0]), _b.subVectors(p[2], p[0])), area = N.length() / 2; if (area < 1e-6) continue;
    N.normalize(); if (nm && N.dot(_c.fromBufferAttribute(nm, i[0]).applyMatrix3(rot)) < 0) N.negate(); out.push({ t, i, p, n: N, area, key: p.map((q) => `${Math.round(q.x * 500)},${Math.round(q.y * 500)},${Math.round(q.z * 500)}`) });
  }
  return out;
}
/** Triangles into panes: a quad is a pane; a thin slab (a sheet of glass with edges) is one; of anything thicker every side is one. */
function split(tris) {
  const root = tris.map((_, i) => i), find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, seen = new Map();
  tris.forEach((t, i) => { for (const k of t.key) { if (seen.has(k)) root[find(i)] = find(seen.get(k)); else seen.set(k, i); } });
  const bodies = new Map(), out = []; tris.forEach((t, i) => { const r = find(i); if (!bodies.has(r)) bodies.set(r, []); bodies.get(r).push(t); });
  for (const B of bodies.values()) {
    const big = B.reduce((a, b) => (b.area > a.area ? b : a)), N = big.n; let lo = 1e9, hi = -1e9; for (const t of B) for (const p of t.p) { const d = p.dot(N); lo = Math.min(lo, d); hi = Math.max(hi, d); }
    if (hi - lo > 0.06) { const L = B.slice(); while (L.length) { const a = L.shift(), g = [a]; for (let i = L.length - 1; i >= 0; i--) if (L[i].n.dot(a.n) > 0.94) g.push(...L.splice(i, 1)); out.push(g); } continue; }
    if (B.some((t) => t.n.dot(N) < 0.9)) { out.push(Object.assign(B, { n: N })); continue; }
    const L = B.slice(); while (L.length) { const a = L.shift(), j = L.findIndex((b) => b.key.filter((k) => a.key.includes(k)).length === 2); out.push(j < 0 ? [a] : [a, ...L.splice(j, 1)]); }
  }
  return out;
}
/** The glass of a static mesh (`style`: it is dark and nothing is built behind it, so the picture of a smashed window comes in its place; `only`: which pieces are windows). Returns the mesh of what will stay in the frames (it has to be hidden along with its storey). */
export function glassPanes(mesh, { style = null, only = null } = {}) {
  const list = split(triangles(mesh)), g = mesh.geometry = mesh.geometry.clone(); if (!list.length) return null;
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  const lay = layer(mesh, style ? picture(style) : teethMat(mesh.material), list.length);
  for (const L of list) { const p = frameOf(L.flatMap((t) => t.p), L.n ?? L[0].n); if (Math.min(p.w, p.h) < 0.12 || (only && !only(p))) continue; p.tris = L.map((t) => t.t); p.mesh = mesh; p.lay = lay; p.style = style; panes.push(p); }
  return lay;
}
/** Windows painted on a wall: `rects` = where the glass is in the texture ([u0, v0, u1, v1] of one tile, v down). */
export function paintedPanes(mesh, rects, style = 'bars', near = null) {
  const list = [];
  for (const T of triangles(mesh)) {      // the tile of a quad is found from either of its triangles: each window once
    const U = mesh.geometry.attributes.uv, [a, b, c] = T.i.map((i) => [U.getX(i), U.getY(i)]), D = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(D) < 1e-6 || Math.abs(T.n.y) > 0.3 || (near && !T.p.some(near))) continue;
    const at = (u, v) => { const s = ((u - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (v - a[1])) / D, t = ((b[0] - a[0]) * (v - a[1]) - (u - a[0]) * (b[1] - a[1])) / D; return { in: s > 0 && t > 0 && s + t <= 1, p: V().copy(T.p[0]).addScaledVector(_a.subVectors(T.p[1], T.p[0]), s).addScaledVector(_b.subVectors(T.p[2], T.p[0]), t) }; };
    const u0 = Math.floor(Math.min(a[0], b[0], c[0])), u1 = Math.ceil(Math.max(a[0], b[0], c[0])), v0 = Math.floor(Math.min(a[1], b[1], c[1])), v1 = Math.ceil(Math.max(a[1], b[1], c[1]));
    for (let i = u0; i < u1; i++) for (let j = v0; j < v1; j++) for (const r of rects) {
      if (!at(i + (r[0] + r[2]) / 2 + 1e-4, j + (r[1] + r[3]) / 2 + 2e-4).in) continue;      // (the middle lies in one of the two)
      list.push(frameOf([[0, 1], [2, 1], [2, 3], [0, 3]].map(([p, q]) => at(i + r[p], j + r[q]).p), T.n));
    }
  }
  return lays(mesh, list, style);
}
/** Windows given by their middle, outward normal and size, with a wall right behind them. */
export const flatPanes = (host, list, style = 'night') => lays(host, list.map(({ c, n, w, h }) => { const r = V().crossVectors(UP, n); return { c: c.clone(), n: n.clone(), r, u: UP.clone(), w, h, gone: false }; }), style);
function lays(host, list, style) {
  if (!list.length) return null; const lay = layer(host, picture(style), list.length);
  for (const p of list) { p.lay = lay; p.flat = true; p.style = style; panes.push(p); }
  return lay;
}
/** The fire took this one long ago: nothing of it is left to break. */
export function burntPane(c) { for (const p of panes) if (!p.gone && p.c.distanceTo(c) < 0.3) { p.gone = true; cut(p); } }
function cut(p) { if (!p.tris) return; const I = p.mesh.geometry.index; for (const t of p.tris) { const a = I.getX(t * 3); I.setX(t * 3 + 1, a); I.setX(t * 3 + 2, a); } I.needsUpdate = true; }

/* ───────────── Breaking ───────────── */
/** Every pane on the way of a ray, broken ones too, nearest first: [{ pane, distance, point }]. */
export function panesOn(from, dir, far, list = panes) {
  const out = [];
  for (const p of list) {
    const k = dir.dot(p.n); if (Math.abs(k) < 0.02) continue; const t = _a.subVectors(p.c, from).dot(p.n) / k; if (t < 0.02 || t > far) continue;
    if (within(p, _b.copy(from).addScaledVector(dir, t))) out.push({ pane: p, distance: t, point: _b.clone() });
  }
  return out.sort((a, b) => a.distance - b.distance);
}
const within = (p, q, m = 0) => { _c.subVectors(q, p.c); return Math.abs(_c.dot(p.r)) < p.w / 2 + m && Math.abs(_c.dot(p.u)) < p.h / 2 + m; };
/** Did what struck the outside of a building at `q` fly into the opening of this window (the glass sits back in the wall, the collider is a plain box)? */
export const entered = (p, q) => within(p, q, 0.02);
/** The opening of a window that opens, which the wall's collider covers: does a shot along `dir` that struck it at `q` go through there? (the sash itself may stand open) */
export function inSash(list, q, dir) {
  return list.some((p) => { const N = p.part.meta.nrm, C = p.hole ??= { c: V().copy(p.part.pivot).add(p.part.ctr), n: V(N[0], 0, -N[1]), r: V().crossVectors(UP, V(N[0], 0, -N[1])), u: UP, w: p.w, h: p.h }, k = dir.dot(C.n), d = _a.subVectors(C.c, q).dot(C.n);
    return Math.abs(d) < 0.6 && Math.abs(k) > 0.05 && within(C, q, 0.02) && within(C, _b.copy(q).addScaledVector(dir, d / k), 0.02); });
}
/** `dir`: which way the blow went; n: how many pieces fly. */
export function smash(p, dir, n = 34) {
  if (p.gone) return false; p.gone = true; if (p.smash) { p.smash(dir, n); return true; }
  cut(p);
  if (p.style) { const k = Math.floor(R() * 4) / 4; p.lay.userData.lay(p, 0.006, k + 0.002, k + 0.248); } else p.lay.userData.lay(p, 0);
  spray(p, dir, n); return true;
}
/** The pieces of a pane: most go the way of the blow, some fall back out; with a wall behind it all of them do. */
export function spray(p, dir, n = 34) {
  const s = dir.dot(p.n) < 0 ? -1 : 1;
  for (let i = 0; i < n; i++) {
    const back = p.flat || R() < 0.35, out = p.flat ? 1 : back ? -s : s;
    _d.copy(p.c).addScaledVector(p.r, (R() - 0.5) * p.w * 0.94).addScaledVector(p.u, (R() - 0.5) * p.h * 0.94).addScaledVector(p.n, out * 0.03);
    const v = V((R() - 0.5) * 1.6, R() * 1.4 - 0.2, (R() - 0.5) * 1.6).addScaledVector(p.n, out * (back ? 0.5 + R() * 1.2 : 1.5 + R() * 2)); if (v.dot(p.n) * out < 0.2) v.addScaledVector(p.n, out * 0.6);
    throwShard(_d, v, 0.5 + R() * 1.6);
  }
  hooks.glass?.(p.c); if (hooks.puff) for (let i = 0; i < 3; i++) hooks.puff(_d.copy(p.c).addScaledVector(p.n, p.flat || p.style ? 0.2 : 0), V().copy(p.n).multiplyScalar(p.flat ? 0.4 : s * 0.5).setY(0.2));
}
const AIR = 170;      // pieces one blast throws at most: every one in the air is drawn on its own
/** A blast at `at`: the panes within r that face it (see: is the way from the blast to this place clear?). Returns how many broke. */
export function blast(at, r, see = null) {
  const hit = [...panes, ...hooks.sashes()].filter((p) => { if (p.gone) return false; const d = p.c.distanceTo(at); return d < r && (d < r * 0.65 || R() < (r - d) / (r * 0.35)) && (!p.flat || _a.subVectors(at, p.c).dot(p.n) > 0) && (!see || see(at, p)); });
  const n = Math.min(34, Math.ceil(AIR / Math.max(1, hit.length))); for (const p of hit) smash(p, V().subVectors(p.c, at).normalize(), n); return hit.length;
}
/** The place in a window the player aims at (`aim`: where his aim meets something), or null. A can is thrown there, not at the ground under it. */
export function windowAt(aim, far = 20) {
  const d = V().subVectors(aim, camera.position), l = d.length(); d.divideScalar(l);
  const w = [...panesOn(camera.position, d, l + 1.2), ...panesOn(camera.position, d, l + 1.2, hooks.sashes())].sort((a, b) => a.distance - b.distance)[0];
  return w && w.distance < far && Math.abs(w.pane.n.y) < 0.3 ? w.point : null;
}
/** The speed that takes a can from a to b, a little over the straight line; null: too far for a man's arm. */
export function lobTo(a, b) {
  const d = V().subVectors(b, a), T = Math.min(1.3, Math.max(0.3, Math.hypot(d.x, d.z) / 11)); d.divideScalar(T); d.y += 4.9 * T; return d.length() < 17 ? d : null;
}
/** A thrown can on its way from `from` to c.m.position, speed c.v. It breaks the window it meets and, where there is a room behind, flies in.
 *  free(x, z, y): is there no wall? → true: it is in the opening, the walls do not count now. */
export function canFlies(c, from, free) {
  const p = c.m.position, step = p.distanceTo(from);
  if (c.pass > 0) { c.pass -= step; return c.pass > 0 && !free(p.x, p.z, p.y); }
  const sp = c.v.length(); if (sp < 2.5 || step < 1e-5) return false;
  const d = V().subVectors(p, from).divideScalar(step), wall = !free(p.x, p.z, p.y), far = step + (wall ? 0.8 : 0.04); let best = null, bt = far;
  for (const q of [...panes, ...hooks.sashes()]) {
    if (q.c.distanceToSquared(p) > 9) continue; const k = d.dot(q.n); if (Math.abs(k) < 0.15) continue; const t = _a.subVectors(q.c, from).dot(q.n) / k; if (t < 0 || t > bt) continue;
    if (within(q, _b.copy(from).addScaledVector(d, t), -0.03) && (!wall || within(q, p, 0))) { best = q; bt = t; }
  }
  if (!best) return false;
  if (!best.gone) smash(best, d); if (best.flat) return false;
  const q = _b.copy(from).addScaledVector(d, bt + 0.75); if (!free(q.x, q.z, q.y)) return false;
  c.pass = bt + 0.75; c.v.multiplyScalar(0.65); return true;
}
