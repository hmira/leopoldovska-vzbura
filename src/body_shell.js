// Leopoldovská vzbura: where a man's clothes are. Hands laid on somebody (a search, a hand on the shoulder) have to lie on the cloth: not in
// it, not over it. The skinned meshes are measured once in the pose they were made in: rays out of the axis of the trunk, of each leg and of
// each arm, the farthest cloth they meet. Every such point keeps the weights of the triangle it lies on, so later it moves with the cloth
// exactly as the graphics card moves it, for the price of a few matrices.
//   const S = shellOf(person.root)          (kept on the root; about 20 ms the first time)
//   S.at('torso' | 'legL' | 'legR' | 'armL' | 'armR', t, a)  → { p, n, u } in the world: the point, out of the cloth, along the limb
//       t: 0 hips … 1 neck · 0 hip joint … 1 ankle · 0 shoulder … 1 wrist
//       a: angle round it, 0 = his back; + to his right (trunk, legs), + to the outside of a hanging arm
//   S.pin('shoulderL' | 'shoulderR')  → { p, n, u }: the top of the shoulder, u from the neck outward
import { THREE } from './core.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), NA = 24, TAU = Math.PI * 2;
const NAMES = ['torso', 'legL', 'legR', 'armL', 'armR'];
const cache = new WeakMap();
export function shellOf(root) { let s = cache.get(root); if (!s) cache.set(root, (s = new Shell(root))); return s; }

class Shell {
  constructor(root) {
    this.root = root; this.G = {}; this.P = {}; const meshes = []; root.traverse((o) => { if (o.isSkinnedMesh && o.visible && !/^(Hands|Buttons)$|Head|Hair|Beard|Eye|Brow|Lash/i.test(o.name)) meshes.push(o); });
    let big = null; root.traverse((o) => { if (o.isSkinnedMesh && (!big || o.skeleton.bones.length > big.skeleton.bones.length)) big = o; }); const rest = {}; big.skeleton.bones.forEach((b, i) => { rest[b.name.replace(/^mixamorig:?/, '')] ??= V().setFromMatrixPosition(big.skeleton.boneInverses[i].clone().invert()); }); this.rest = rest;
    const R = rest, up = R.Neck.clone().sub(R.Hips), len = up.length(); up.normalize(); const right = R.RightArm.clone().sub(R.LeftArm); right.addScaledVector(up, -right.dot(up)).normalize(); const back = V().crossVectors(right, up).normalize(); this.unit = len / 0.5; const m = this.unit;          // (a trunk is about half a metre: the files are in metres or centimetres)
    // triangles with their weights, by what they belong to
    const T = this.T = []; const _v = V(); for (const o of meshes) {
      const g = o.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, ix = g.index?.array, n = ix ? ix.length : pos.count, B = o.skeleton.bones, kind = B.map((b) => (/Left(Arm|ForeArm|Hand)/.test(b.name) ? 1 : /Right(Arm|ForeArm|Hand)/.test(b.name) ? 2 : /Left(UpLeg|Leg|Foot|Toe)/.test(b.name) ? 3 : /Right(UpLeg|Leg|Foot|Toe)/.test(b.name) ? 4 : 0));
      const vert = []; for (let i = 0; i < pos.count; i++) { _v.fromBufferAttribute(pos, i).applyMatrix4(o.bindMatrix); const w = [0, 0, 0, 0, 0]; for (let k = 0; k < 4; k++) w[kind[si.getComponent(i, k)]] += sw.getComponent(i, k); vert.push({ p: _v.clone(), w, o, i }); }
      for (let i = 0; i < n; i += 3) { const a = vert[ix ? ix[i] : i], b = vert[ix ? ix[i + 1] : i + 1], c = vert[ix ? ix[i + 2] : i + 2]; T.push([a, b, c, [0, 1, 2, 3, 4].map((k) => (a.w[k] + b.w[k] + c.w[k]) / 3)]); }
    }
    const grid = (name, A, B, zero, side, t0, t1, NT, ok, far) => {
      const ax = B.clone().sub(A), l = ax.length(); ax.normalize(); const z = zero.clone().addScaledVector(ax, -zero.dot(ax)).normalize(), s = side.clone().addScaledVector(ax, -side.dot(ax)).addScaledVector(z, -side.dot(z)).normalize(), use = T.filter(ok), pts = [];
      for (let i = 0; i < NT; i++) {
        const t = t0 + (t1 - t0) * i / (NT - 1), o = A.clone().addScaledVector(ax, l * t), near = use.filter(([a, b, c]) => { const x = a.p.clone().sub(o).dot(ax), y = b.p.clone().sub(o).dot(ax), w = c.p.clone().sub(o).dot(ax); return Math.min(x, y, w) <= 0 && Math.max(x, y, w) >= 0; }), row = [];
        for (let j = 0; j < NA; j++) { const th = j / NA * TAU, d = z.clone().multiplyScalar(Math.cos(th)).addScaledVector(s, Math.sin(th)); row.push(cast(near, o, d, far * m)); }
        // where a ray found nothing (an open hem, the arm's root): as far out as its neighbours
        const have = row.map((h, j) => (h ? j : -1)).filter((j) => j >= 0); if (have.length) for (let j = 0; j < NA; j++) if (!row[j]) { let b = have[0], bd = 99; for (const q of have) { const e = Math.min(Math.abs(q - j), NA - Math.abs(q - j)); if (e < bd) { bd = e; b = q; } } row[j] = row[b]; }
        pts.push(have.length ? row.map((h) => bake(h)) : null);
      }
      for (let i = 0; i < NT; i++) if (!pts[i]) pts[i] = pts[i - 1] || pts.slice(i).find(Boolean); this.G[name] = { pts, t0, t1, NT, sg: V().crossVectors(s, ax).dot(z) < 0 ? -1 : 1 };
    };
    grid('torso', R.Hips, R.Neck, back, right, -0.3, 1, 18, (t) => t[3][1] + t[3][2] < 0.4, 0.4);
    for (const [k, S, wl, wa] of [['L', 'Left', 3, 1], ['R', 'Right', 4, 2]]) {
      grid('leg' + k, R[S + 'UpLeg'], R[S + 'Foot'], back, right, 0, 1.04, 18, (t) => t[3][wl] > 0.5, 0.2);
      grid('arm' + k, R[S + 'Arm'], R[S + 'Hand'], back, up, 0.08, 0.98, 12, (t) => t[3][wa] > 0.5, 0.16);
      const o = R.Neck.clone().lerp(R[S + 'Arm'], 0.7).addScaledVector(back, 0.035 * m), out = R[S + 'Arm'].clone().sub(R.Neck).normalize(), tap = (x, z) => bake(cast(T, o.clone().addScaledVector(out, x * m).addScaledVector(back, z * m), up, 0.25 * m) || cast(T, o, up, 0.4 * m)); this.P['shoulder' + k] = [tap(0, 0), tap(0.035, 0), tap(-0.035, 0), tap(0, 0.03), tap(0, -0.03)];
    }
    this.T = null;
  }
  at(name, t, a) {
    const G = this.G[name], u = Math.min(G.NT - 1.001, Math.max(0, (t - G.t0) / (G.t1 - G.t0) * (G.NT - 1))), i = Math.floor(u), fu = u - i, v = ((a / TAU % 1) + 1) % 1 * NA, j = Math.floor(v) % NA, fv = v - Math.floor(v), g = (x, y) => world(G.pts[Math.min(G.NT - 1, Math.max(0, x))][(y + NA) % NA]);
    const p = g(i, j).multiplyScalar((1 - fu) * (1 - fv)).addScaledVector(g(i + 1, j), fu * (1 - fv)).addScaledVector(g(i, j + 1), (1 - fu) * fv).addScaledVector(g(i + 1, j + 1), fu * fv);
    // the cloth's slope over a palm's width, not over one fold of it
    const w = name === 'torso' ? 1 : 2, d = (x, y) => g(i - 1 + x, y).multiplyScalar(1 - fu).addScaledVector(g(i + x, y), fu), al = d(2, j).sub(d(0, j)), rd = g(i, j + w + 1).sub(g(i, j - w)); const U = al.normalize(), n = V().crossVectors(rd, U).normalize().multiplyScalar(G.sg);
    return { p, n, u: U };
  }
  /** How far a point is from the cloth (m; − = under it), of all of him or of the named pieces. fresh() first, once he has taken this frame's pose. */
  fresh() { this.R = {}; return this; }
  ring(G, name, i) {
    const K = (this.R[name] ||= []); if (K[i]) return K[i]; const P = G.pts[i].map(world), c = V(); for (const p of P) c.add(p); c.multiplyScalar(1 / NA); return (K[i] = { c, P });
  }
  frame(G, name, i) {
    const r = this.ring(G, name, i); if (r.ang) return r; const a = this.ring(G, name, Math.max(0, i - 1)).c, b = this.ring(G, name, Math.min(G.NT - 1, i + 1)).c, z = b.clone().sub(a).normalize(), x = r.P[0].clone().sub(r.c); x.addScaledVector(z, -x.dot(z)).normalize(); const y = r.P[NA / 4].clone().sub(r.c); y.addScaledVector(z, -y.dot(z)).addScaledVector(x, -y.dot(x)).normalize();
    r.x = x; r.y = y; r.z = z; r.tab = r.P.map((p) => { const v = p.clone().sub(r.c), u = v.dot(x), w = v.dot(y); return [Math.atan2(w, u), Math.hypot(u, w)]; }).sort((p, q) => p[0] - q[0]); r.max = Math.max(...r.tab.map((q) => q[1])); r.ang = true; return r;
  }
  dist(q, names = NAMES) {
    let best = 9; const v = V(), rad = (r) => { v.subVectors(q, r.c); const a = Math.atan2(v.dot(r.y), v.dot(r.x)), T = r.tab; let i = 0; while (i < NA && T[i][0] < a) i++; const h = T[i % NA], l = T[(i + NA - 1) % NA]; let d = h[0] - l[0], e = a - l[0]; if (d <= 0) d += TAU; if (e < 0) e += TAU; return l[1] + (h[1] - l[1]) * Math.min(1, e / (d || 1)); };
    for (const name of names) {
      const G = this.G[name]; let bi = 0, bk = 0, bd = 1e9, over = 0; for (let i = 0; i < G.NT - 1; i++) { const a = this.ring(G, name, i).c, b = this.ring(G, name, i + 1).c, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = dx * dx + dy * dy + dz * dz || 1e-9, k0 = ((q.x - a.x) * dx + (q.y - a.y) * dy + (q.z - a.z) * dz) / L, k = Math.min(1, Math.max(0, k0)), x = a.x + dx * k - q.x, y = a.y + dy * k - q.y, z = a.z + dz * k - q.z, d = x * x + y * y + z * z; if (d < bd) { bd = d; bi = i; bk = k; over = (i === 0 && k0 < 0) ? -k0 * Math.sqrt(L) : (i === G.NT - 2 && k0 > 1) ? (k0 - 1) * Math.sqrt(L) : 0; } }
      bd = Math.sqrt(bd); if (bd > 0.32) { best = Math.min(best, bd - 0.25); continue; } const A = this.frame(G, name, bi), B = this.frame(G, name, bi + 1), r = rad(A) * (1 - bk) + rad(B) * bk, side = Math.sqrt(Math.max(0, bd * bd - over * over)) - r; best = Math.min(best, over > 0 ? (side > 0 ? Math.hypot(side, over) : over) : side);
    }
    return best;
  }
  pin(name) { const [c, o, i, b, f] = this.P[name].map((q) => world(q)), u = o.clone().sub(i).normalize(), n = V().crossVectors(b.clone().sub(f), u).normalize(); if (name.endsWith('L')) n.negate(); return { p: c.lerp(o.add(i).add(b).add(f).multiplyScalar(0.25), 0.4), n, u }; }
}

/** The farthest triangle a ray meets. */
function cast(list, o, d, far) {
  let best = null, bt = 0; const e1 = V(), e2 = V(), p = V(), s = V(), q = V();
  for (const t of list) { const [a, b, c] = t; e1.subVectors(b.p, a.p); e2.subVectors(c.p, a.p); p.crossVectors(d, e2); const det = e1.dot(p); if (Math.abs(det) < 1e-12) continue; const f = 1 / det; s.subVectors(o, a.p); const u = s.dot(p) * f; if (u < -1e-3 || u > 1.001) continue; q.crossVectors(s, e1); const v = d.dot(q) * f; if (v < -1e-3 || u + v > 1.001) continue; const k = e2.dot(q) * f; if (k > bt && k < far) { bt = k; best = [t, u, v]; } }
  return best;
}
/** What is needed to move that point with the bones: [bone, its weight, the weighted point in the bone's own frame] */
function bake(h) {
  if (!h) return []; const [t, u, v] = h, W = new Map(), q = V(); for (const [vert, w0] of [[t[0], 1 - u - v], [t[1], u], [t[2], v]]) { const { o, i } = vert, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k) * w0; if (w < 1e-4) continue; const n = si.getComponent(i, k), b = o.skeleton.bones[n]; q.copy(vert.p).applyMatrix4(o.skeleton.boneInverses[n]); const e = W.get(b) || W.set(b, [b, 0, V()]).get(b); e[1] += w; e[2].addScaledVector(q, w); } } return [...W.values()];
}
function world(q) { const p = V(); let s = 0; for (const [b, w, l] of q) { const e = b.matrixWorld.elements; p.x += e[0] * l.x + e[4] * l.y + e[8] * l.z + e[12] * w; p.y += e[1] * l.x + e[5] * l.y + e[9] * l.z + e[13] * w; p.z += e[2] * l.x + e[6] * l.y + e[10] * l.z + e[14] * w; s += w; } return s > 0 ? p.multiplyScalar(1 / s) : p; }
