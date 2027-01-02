// Leopoldovská vzbura — the skirts of the greatcoat, tunic and blouse are cloth. Bound to the thighs they were torn into tubes
// round a bent knee. Here each skirt is a net of points hung from the waist: gravity pulls it, the threads between the points
// keep their length, the legs, the seat and the floor push it away, and a weak memory of the cut keeps the flare of the wool.
// The garment's vertices below the belt ride on the points (a bone each); belt and upper body keep their own bones.
// hangSkirt(o, body, meshes, waist) → from putOnUniform (src/uniforms.js)
import * as THREE from 'three';
import { pass } from './thrift.js';

const NC = 30, DA = (Math.PI * 2) / NC, DY = 0.05;                   // the net: points round the waist, spacing downwards
const STEP = 1 / 60, ITER = 8, DAMP = 0.9, G = 9.8, SHAPE = 0.035, FOLLOW = 0.9;
const KICK = 0.85, BEND = 0.3, HANG = 0.02;
const LAP = 0.12, HELD = [1, 0.3, 0.1];          // rows under the belt: how much they go with the body (the waist row is the belt itself)
const THIGH = [0.060, 0.116, 0.114], SHIN = [0.118, 0.128], HIPS = 0.096, BELLY = 0.118;         // what the cloth lies on: the trousers and the cloth's own thickness; the thigh is thin at its root (the hip joint sits high)
const ARM = [0.050, 0.042], HAND = [0.042, 0.030];       // a hanging arm presses the cloth in (it went through it)
const PUSH = [[0.075, 0.122], [0.122, 0.122], [0.122, 0.132]];       // drawn never inside the trousers (between two points of the net): thigh root, thigh, shin
const LIFTED = 0.008;             // and a raised thigh that much more: lying over it, the net's flats let the trousers through
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const V = () => new THREE.Vector3();
const short = (n) => n.replace(/^mixamorig:?/, '');

/* ───────────── The net, once per cut (and man): points, threads, pins ───────────── */
const CUTS = new WeakMap();
function profile(geo, yP) {                                          // the garment's outer radius by angle and height
  const P = geo.attributes.position, NA = 64, H = 0.02; let yH = 9;
  for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y < yP && y > 0.3 && Math.abs(P.getX(i)) < 0.3 && y < yH) yH = y; }
  const ny = Math.max(2, Math.ceil((yP - yH) / H) + 1), R = new Float32Array(NA * ny);
  let cz = 0, n = 0; for (let i = 0; i < P.count; i++) if (Math.abs(P.getY(i) - yP) < 0.03 && Math.abs(P.getX(i)) < 0.3) { cz += P.getZ(i); n++; } cz = n ? cz / n : 0.02;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i); if (y > yP + 0.02 || y < yH - 0.01 || Math.abs(x) > 0.3) continue;
    const a = Math.atan2(x, cz - z), k = ((Math.round((a / (Math.PI * 2)) * NA) % NA) + NA) % NA, j = Math.min(ny - 1, Math.max(0, Math.round((yP - y) / H)));
    R[j * NA + k] = Math.max(R[j * NA + k], Math.hypot(x, z - cz));
  }
  for (let pass = 0; pass < 4; pass++) for (let j = 0; j < ny; j++) for (let k = 0; k < NA; k++) if (!R[j * NA + k]) {      // empty cells from their neighbours
    const q = [R[j * NA + ((k + 1) % NA)], R[j * NA + ((k + NA - 1) % NA)], j ? R[(j - 1) * NA + k] : 0, j < ny - 1 ? R[(j + 1) * NA + k] : 0].filter(Boolean); if (q.length) R[j * NA + k] = q.reduce((s, v) => s + v, 0) / q.length; }
  const at = (a, y) => { const k = (((a / (Math.PI * 2)) * NA) % NA + NA) % NA, i = Math.floor(k), t = k - i, f = Math.min(ny - 1.001, Math.max(0, (yP - y) / H)), j = Math.floor(f), u = f - j,
    r = (jj) => R[jj * NA + i] * (1 - t) + R[jj * NA + ((i + 1) % NA)] * t; return r(j) * (1 - u) + r(j + 1) * u || 0.17; };
  return { yH, cz, at };
}
/** The frame of point n of the net x (tangent round, tangent down, outward normal) written into the 4×4 elements e, scaled by s. */
function frame(x, NR, i, j, s, e) {
  const n = (j * NC + i) * 3, r = (j * NC + ((i + 1) % NC)) * 3, l = (j * NC + ((i + NC - 1) % NC)) * 3, d = (Math.min(NR - 1, j + 1) * NC + i) * 3, u = (Math.max(0, j - 1) * NC + i) * 3;
  let ax = x[r] - x[l], ay = x[r + 1] - x[l + 1], az = x[r + 2] - x[l + 2], k = Math.hypot(ax, ay, az) || 1; ax /= k; ay /= k; az /= k;
  const bx = x[d] - x[u], by = x[d + 1] - x[u + 1], bz = x[d + 2] - x[u + 2];
  let cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx; k = Math.hypot(cx, cy, cz) || 1; cx /= k; cy /= k; cz /= k;
  e[0] = ax * s; e[1] = ay * s; e[2] = az * s; e[3] = 0;
  e[4] = (cy * az - cz * ay) * s; e[5] = (cz * ax - cx * az) * s; e[6] = (cx * ay - cy * ax) * s; e[7] = 0;
  e[8] = cx * s; e[9] = cy * s; e[10] = cz * s; e[11] = 0;
  e[12] = x[n]; e[13] = x[n + 1]; e[14] = x[n + 2]; e[15] = 1;
}
function cutOf(geo, yP) {
  let c = CUTS.get(geo); if (c) return c;
  const pr = profile(geo, yP), NR = Math.max(3, Math.round((yP - pr.yH) / DY) + 1), dy = (yP - pr.yH) / (NR - 1), N = NC * NR;
  const rest = new Float32Array(N * 3);
  for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) { const a = i * DA, y = yP - j * dy, r = pr.at(a, y) - 0.004, k = (j * NC + i) * 3; rest[k] = Math.sin(a) * r; rest[k + 1] = y; rest[k + 2] = pr.cz - Math.cos(a) * r; }
  const links = [], at = (i, j) => j * NC + ((i + NC) % NC), link = (a, b, s) => links.push(a, b, Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]), s);
  for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) {
    const split = j > 2 ? (i === NC - 1 || i === 0 ? 0.12 : i === NC / 2 - 1 || i === NC / 2 ? 0.35 : 1) : 1;      // the front opens below the buttons and there is a vent behind
    if (j) link(at(i, j), at(i + 1, j), split);
    if (j < NR - 1) { link(at(i, j), at(i, j + 1), 1); link(at(i, j), at(i + 1, j + 1), 0.45 * split); link(at(i + 1, j), at(i, j + 1), 0.45 * split); }
    if (j < NR - 2) link(at(i, j), at(i, j + 2), 0.22);
    if (j) link(at(i, j), at(i + 2, j), 0.22 * split);
  }
  // the rows under the belt go (the first wholly, the next ones a little) where the body's skin takes them: the bones and weights of the nearest vertex
  const P = geo.attributes.position, J = geo.attributes.skinIndex, W = geo.attributes.skinWeight, pins = [];
  for (let n = 0; n < NC * Math.min(NR - 1, HELD.length); n++) {
    let best = 0, bd = 1e9; for (let v = 0; v < P.count; v++) { const d = (P.getX(v) - rest[n * 3]) ** 2 + (P.getY(v) - rest[n * 3 + 1]) ** 2 + (P.getZ(v) - rest[n * 3 + 2]) ** 2; if (d < bd) { bd = d; best = v; } }
    const l = []; for (let k = 0; k < 4; k++) if (W.getComponent(best, k) > 0.001) l.push([J.getComponent(best, k), W.getComponent(best, k)]); pins.push(l);
  }
  const reach = new Float32Array(N);                                    // no point further from its pin than the cloth is long
  for (let j = 1; j < NR; j++) for (let i = 0; i < NC; i++) { const a = at(i, j), b = at(i, j - 1); reach[a] = reach[b] + Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]); }
  const inv = []; for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) { const m = new THREE.Matrix4(); frame(rest, NR, i, j, 1, m.elements); inv.push(m.invert()); }
  c = { cz: pr.cz, yP, yH: pr.yH, NR, dy, rest, links: new Float32Array(links), pins, reach, inv }; CUTS.set(geo, c); return c;
}

/* ───────────── Weights: the skirt on the net, blending into the body's own at the waist ───────────── */
const WEIGHTED = new WeakMap();     // geometry → the same geometry with the skirt's weights
function skirted(geo, cut, names, base) {
  let g = WEIGHTED.get(geo); if (g) return g;
  const P = geo.attributes.position, J = geo.attributes.skinIndex, W = geo.attributes.skinWeight, n = P.count, I = new Uint16Array(n * 4), F = new Float32Array(n * 4), arm = names.map((s) => /Arm|Hand|Shoulder/.test(s)), { NR, dy, yP, cz } = cut; let any = false;
  for (let v = 0; v < n; v++) {
    const w = new Map(); let a_ = 0; for (let k = 0; k < 4; k++) { const b = J.getComponent(v, k), q = W.getComponent(v, k); if (q > 0) { w.set(b, (w.get(b) || 0) + q); if (arm[b]) a_ += q; } }
    const x = P.getX(v), y = P.getY(v), z = P.getZ(v), kk = a_ > 0.3 || Math.abs(x) > 0.3 ? 0 : sm(yP + 0.012, yP - 0.03, y);
    let list = [...w];
    if (kk > 0) {
      any = true; const u = ((Math.atan2(x, cz - z) / DA) % NC + NC) % NC, i0 = Math.floor(u) % NC, i1 = (i0 + 1) % NC, t = u - Math.floor(u);
      const h = Math.min(NR - 1, Math.max(0, (yP - y) / dy)), j0 = Math.min(NR - 2, Math.floor(h)), s_ = h - j0;
      const s = new Map(list.map(([b, q]) => [b, q * (1 - kk)]));
      for (const [b, q] of [[j0 * NC + i0, (1 - t) * (1 - s_)], [j0 * NC + i1, t * (1 - s_)], [(j0 + 1) * NC + i0, (1 - t) * s_], [(j0 + 1) * NC + i1, t * s_]]) if (q > 0) s.set(base + b, (s.get(base + b) || 0) + q * kk);
      list = [...s];
    }
    list.sort((p, q) => q[1] - p[1]); list = list.slice(0, 4); const sum = list.reduce((s, q) => s + q[1], 0) || 1;
    list.forEach(([b, q], k) => { I[v * 4 + k] = b; F[v * 4 + k] = q / sum; });
  }
  if (!any) { WEIGHTED.set(geo, geo); return geo; }
  g = new THREE.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(F, 4));
  g.setIndex(geo.index); g.morphAttributes = geo.morphAttributes; g.morphTargetsRelative = geo.morphTargetsRelative; g.userData = geo.userData; g.boundingBox = geo.boundingBox; g.boundingSphere = geo.boundingSphere;
  WEIGHTED.set(geo, g); WEIGHTED.set(g, g); return g;
}

/* ───────────── One man's skirt ───────────── */
const _T = new THREE.Matrix4(), _M = new THREE.Matrix4(), _p = V(), _q = new THREE.Quaternion(), _s = V(), _f = V(), _a = V(), _b = V();
class Skirt {
  constructor(o, body, cut) {
    this.o = o; this.cut = cut; this.near = cut.NR < 7 ? 0.88 : 1; this.lead = cut.NR < 7 ? 0.45 : LAP;       // (and it has no weight to fall round a knee by: down on one knee it turned inside out, so the thigh leads it firmly)
          // a short thin skirt lies close on the thigh, not a heavy coat's thickness off it
    const S = body.skeleton, at = (n) => S.bones.findIndex((b) => short(b.name) === n);
    const h = at('Hips'); this.body = S; this.hipsBone = S.bones[h]; this.hipsInv = S.boneInverses[h];
    this.legs = ['Left', 'Right'].map((s) => [S.bones[at(s + 'UpLeg')], S.bones[at(s + 'Leg')], S.bones[at(s + 'Foot')]]);
    const N = NC * cut.NR;
    this.bones = []; for (let n = 0; n < N; n++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; this.bones.push(b); }
    this.skeleton = new THREE.Skeleton([...S.bones, ...this.bones], [...S.boneInverses, ...cut.inv]);
    this.x = new Float32Array(N * 3); this.px = new Float32Array(N * 3); this.aim = new Float32Array(N * 3); this.held = new Float32Array(cut.pins.length * 3); this.lap = new Float32Array(N * 3); this.lapW = new Float32Array(NC); this.out = new Float32Array(NC * 2);
    // as cut and standing, the cloth is outside the trousers already: a leg never pushes a point further than it lay from it (the sides of a short jacket stuck out in wings)
    const toGeo = body.bindMatrix.clone().invert(), joint = (n) => V().setFromMatrixPosition(_M.copy(S.boneInverses[at(n)]).invert()).applyMatrix4(toGeo);
    const rest = ['Left', 'Right'].map((s) => { const up = joint(s + 'UpLeg'), knee = joint(s + 'Leg'), foot = joint(s + 'Foot'), mid = V().lerpVectors(up, knee, 0.45); return [[V().lerpVectors(up, knee, 0.14), mid], [mid, knee], [knee, foot]]; }).flat();
    this.lim = new Float32Array(N * 6);
    for (let n = 0; n < N; n++) for (let k = 0; k < 6; k++) { const [a, b] = rest[k], ab = _a.subVectors(b, a), t = Math.min(1, Math.max(0, _b.fromArray(cut.rest, n * 3).sub(a).dot(ab) / ab.lengthSq())); this.lim[n * 6 + k] = _b.fromArray(cut.rest, n * 3).sub(a).addScaledVector(ab, -t).length() + 0.008; }
    this.t = 0; this.frame = -1; this.dtFix = 0; this.debt = 0; this.centre = V(); this.yaw = 0; this.mesh = null; this.rel = new THREE.Vector2();
    this.J = this.legs.map(() => [V(), V(), V()]); this.spine = S.bones[at('Spine1')]; this.chest = V(); this.arms = ['Left', 'Right'].map((s) => [S.bones[at(s + 'ForeArm')], S.bones[at(s + 'Hand')], S.bones[at(s + 'HandMiddle1')] ?? S.bones[at(s + 'Hand')]]); this.A = this.arms.map(() => [V(), V(), V()]); this.caps = [...Array(12)].map(() => ({ a: V(), b: V(), r0: 0, r1: 0, x: 0, y: 0, z: 0, far: 0 }));
    this.uni = { uSkirtBase: { value: S.bones.length }, uUnit: { value: 1 }, uRel: { value: this.rel }, uRestA: { value: rest.map((q) => q[0]) }, uRestB: { value: rest.map((q) => q[1]) }, uCapA: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4()) }, uCapB: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4()) } };
  }
  /* where everything of the body is now: the waist row, the shape the skirt would hang in, the legs */
  place() {
    const { cut, x, aim, out } = this, { rest, NR, cz, yP, pins } = cut;
    _T.multiplyMatrices(this.hipsBone.matrixWorld, this.hipsInv).decompose(_p, _q, _s); const S = this.S = _s.x;
    const centre = _a.set(0, yP, cz).applyMatrix4(_T);
    _f.set(0, 0, -1).applyQuaternion(_q); if (Math.hypot(_f.x, _f.z) < 0.25) _f.set(1, 0, 0).applyQuaternion(_q).set(_f.z, 0, -_f.x); const yaw = Math.atan2(-_f.x, -_f.z), c = Math.cos(yaw), s = Math.sin(yaw);
    for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) {
      const k = (j * NC + i) * 3, dx = rest[k] * S, dz = (rest[k + 2] - cz) * S;
      aim[k] = centre.x + dx * c + dz * s; aim[k + 1] = centre.y - (yP - rest[k + 1]) * S; aim[k + 2] = centre.z - dx * s + dz * c;
    }
    for (let i = 0; i < NC; i++) { const a = i * DA, dx = Math.sin(a), dz = -Math.cos(a); out[i * 2] = dx * c + dz * s; out[i * 2 + 1] = -dx * s + dz * c; }
    // the waist row (and, loosely, the next) rides on the body's own skin
    const held = this.held;
    for (let n = 0; n < pins.length; n++) {
      _p.set(0, 0, 0); let sum = 0;
      for (const [b, w] of pins[n]) { _M.multiplyMatrices(this.body.bones[b].matrixWorld, this.body.boneInverses[b]); _b.set(rest[n * 3], rest[n * 3 + 1], rest[n * 3 + 2]).applyMatrix4(_M); _p.addScaledVector(_b, w); sum += w; }
      _p.divideScalar(sum || 1); held[n * 3] = _p.x; held[n * 3 + 1] = _p.y; held[n * 3 + 2] = _p.z; if (n < NC) { aim[n * 3] = _p.x; aim[n * 3 + 1] = _p.y; aim[n * 3 + 2] = _p.z; }
    }
    this.legs.forEach((leg, l) => leg.forEach((b, j) => this.J[l][j].setFromMatrixPosition(b.matrixWorld)));
    this.chest.setFromMatrixPosition(this.spine.matrixWorld);
    this.arms.forEach((arm, l) => arm.forEach((b, j) => this.A[l][j].setFromMatrixPosition(b.matrixWorld)));
    this.ground = this.o.root.position.y + 0.012; this.yaw = yaw;
    this.legCaps(this.J);
    return { centre: this.centre.copy(centre), yaw };
  }
  /* the body's capsules for these leg joints [hip, knee, foot] × 2, and the seat under a sitting man */
  legCaps(J) {
    const S = this.S; let n = 0; const cap = (a, b, r0, r1) => { const q = this.caps[n++]; q.a.copy(a); q.b.copy(b); q.r0 = r0 * S; q.r1 = r1 * S; q.x = (a.x + b.x) / 2; q.y = (a.y + b.y) / 2; q.z = (a.z + b.z) / 2; q.far = (a.distanceTo(b) / 2 + Math.max(q.r0, q.r1)) ** 2; };         // (far: no point further than that from its middle can touch it)
    for (const [elbow, wrist, knuckle] of this.A) { cap(elbow, wrist, ARM[0], ARM[1]); cap(wrist, _b.copy(knuckle).sub(wrist).multiplyScalar(1.8).add(wrist), HAND[0], HAND[1]); }
    for (const [up, knee, foot] of J) {
      const mid = _b.lerpVectors(up, knee, 0.45);
      cap(_s.lerpVectors(up, knee, 0.14), mid, THIGH[0] * this.near, THIGH[1] * this.near); cap(mid, knee, THIGH[1] * this.near, THIGH[2] * this.near); cap(knee, foot, SHIN[0], SHIN[1]);
    }
    cap(J[0][0], J[1][0], HIPS, HIPS); cap(_b.lerpVectors(J[0][0], J[1][0], 0.5), this.chest, BELLY, BELLY);
    this.rel.fromArray(J.map(([up, knee]) => sm(0.03, 0.15, 1 - Math.max(0, (up.y - knee.y) / up.distanceTo(knee)))));       // a leg swinging or raised pushes with all its thickness again
    // how far each thigh is raised: 0 standing, 1 level
    this.raise = Math.max(...J.map(([up, knee]) => 1 - Math.max(0, (up.y - knee.y) / up.distanceTo(knee))));
    this.bend = Math.max(...J.map(([up, knee, foot]) => 1 - _b.subVectors(knee, up).normalize().dot(_s.subVectors(foot, knee).normalize())));
    // sitting: both thighs forward and level, the tail is under him
    this.seat = J.every(([up, knee]) => (up.y - knee.y) < 0.5 * up.distanceTo(knee)) ? Math.min(J[0][0].y, J[1][0].y) - 0.11 * S : -1e9;
    this.layLap(J);
  }
  /* A raised thigh takes the front of the skirt: from the belt along the top of the leg, past the knee it hangs. The cloth is only
     led there (in step), the threads and the legs still decide. */
  layLap(J) {
    const { cut, lap, lapW } = this, { rest, NR, reach, yP, cz } = cut, S = this.S, c = Math.cos(this.yaw), s = Math.sin(this.yaw), R = 0.118 * S;
    const dir = V(), up = V(), side = V(c, 0, -s), p = V(), fwd = V(), up_ = J.map(([A, K]) => sm(0.45, 0.85, 1 - Math.max(0, (A.y - K.y) / A.distanceTo(K))));         // (a running thigh only passes under it)
    for (let i = 0; i < NC; i++) {
      const a = i * DA, front = this.near < 1 ? sm(-0.6, 0.1, Math.cos(a)) : sm(-0.15, 0.45, Math.cos(a));                        // 1 before him, 0 behind
      const legs = i === 0 || i === NC / 2 ? (up_[0] > up_[1] + 0.3 ? [0] : up_[1] > up_[0] + 0.3 ? [1] : [0, 1]) : [i < NC / 2 ? 1 : 0];          // columns on his right go over the right thigh, the middle one with the higher
      let w = 0; for (const l of legs) w = Math.max(w, up_[l]);
      lapW[i] = w * front; if (lapW[i] <= 0) continue;
      for (let j = 1; j < NR; j++) {
        const n = j * NC + i; let x = 0, y = 0, z = 0;
        for (const l of legs) {
          const [A, K] = J[l], len = A.distanceTo(K); dir.subVectors(K, A).divideScalar(len); up.set(0, 1, 0).addScaledVector(dir, -dir.y); if (up.lengthSq() < 0.01) up.set(0, 0, 1); up.normalize();
          // as far along the leg as the belt is already, and the cloth's own length further
          const along = reach[n] * S + Math.max(0, p.set(this.held[i * 3], this.held[i * 3 + 1], this.held[i * 3 + 2]).sub(A).dot(dir));
          const legX = l ? 0.1 : -0.1, phi = Math.max(-1.45, Math.min(1.45, (rest[n * 3] - legX) / 0.11));
          if (along <= len) p.copy(A).addScaledVector(dir, along).addScaledVector(up, R * Math.cos(phi)).addScaledVector(side, R * Math.sin(phi));
          else { fwd.set(dir.x, 0, dir.z); if (fwd.lengthSq() < 0.04) fwd.set(-s, 0, -c); fwd.normalize();       // past the knee: down in front of the shin
            p.copy(K).addScaledVector(fwd, R * 0.95).addScaledVector(side, R * Math.sin(phi)); p.y += R * 0.5 * Math.cos(phi) - (along - len); }
          x += p.x; y += p.y; z += p.z;
        }
        lap[n * 3] = x / legs.length; lap[n * 3 + 1] = Math.max(this.ground, y / legs.length); lap[n * 3 + 2] = z / legs.length;
      }
    }
  }
  /* Just appeared in a pose: the cloth hangs, then his legs come up into it from standing, as they would have */
  settle() {
    const x = this.x, px = this.px, down = V().set(0, -1, 0), turn = new THREE.Quaternion(), still = new THREE.Quaternion(), d = V(), J = this.J.map((l) => l.map((v) => v.clone()));
    x.set(this.aim); px.set(this.aim);
    const legs = this.J.map(([up, knee, foot]) => ({ up, l1: up.distanceTo(knee), l2: knee.distanceTo(foot), q1: turn.clone().setFromUnitVectors(down, V().subVectors(knee, up).normalize()), q2: turn.clone().setFromUnitVectors(down, V().subVectors(foot, knee).normalize()) }));
    const up = this.raise > 0.1, up_ = up ? 40 : -1;       // standing, there is nothing to lift
    for (let n = 0; n < (up ? 64 : 24); n++) {
      if (n <= up_ && n % 2 === 0) {
        const k = sm(0, up_, n);
        legs.forEach((g, i) => { J[i][0].copy(g.up); J[i][1].copy(g.up).addScaledVector(d.set(0, -1, 0).applyQuaternion(turn.copy(still).slerp(g.q1, k)), g.l1); J[i][2].copy(J[i][1]).addScaledVector(d.set(0, -1, 0).applyQuaternion(turn.copy(still).slerp(g.q2, k)), g.l2); });
        this.legCaps(J);
      }
      this.step(STEP, 0.8);
    }
    this.legCaps(this.J);
  }
  /* push a point out of the legs: a skirt's cloth belongs outside them (away from the body's middle), or on top of a level limb */
  collide(n, i, friction) {
    const x = this.x, px = this.px, k = n * 3, ox = this.out[i * 2], oz = this.out[i * 2 + 1];
    for (let c = 0; c < 12; c++) {
      const q = this.caps[c]; if ((x[k] - q.x) ** 2 + (x[k + 1] - q.y) ** 2 + (x[k + 2] - q.z) ** 2 >= q.far) continue;
      const ax = q.a.x, ay = q.a.y, az = q.a.z, bx = q.b.x - ax, by = q.b.y - ay, bz = q.b.z - az, L = bx * bx + by * by + bz * bz || 1;
      const t = Math.min(1, Math.max(0, ((x[k] - ax) * bx + (x[k + 1] - ay) * by + (x[k + 2] - az) * bz) / L)); let r = q.r0 + (q.r1 - q.r0) * t;
      if (c >= 4 && c < 10) { const m = this.lim[n * 6 + c - 4] * this.S; if (r > m) r = m + (r - m) * (c < 7 ? this.rel.x : this.rel.y); }
      let dx = x[k] - ax - bx * t, dy = x[k + 1] - ay - by * t, dz = x[k + 2] - az - bz * t; let l = Math.hypot(dx, dy, dz);
      if (l >= r) continue;
      if (c < 10) {       // the hands (0–3) have the cloth on the inner side, the legs (4–9) on the outer side and on top
        const h = c < 4, qx = h ? -ox : ox, u = h ? 0 : 0.9, qz = h ? -oz : oz, m = (qx * bx + u * by + qz * bz) / L; let wx = qx - bx * m, wy = u - by * m, wz = qz - bz * m; const wl = Math.hypot(wx, wy, wz) || 1; wx /= wl; wy /= wl; wz /= wl;
        const d = dx * wx + dy * wy + dz * wz;
        if (d < 0) { dx -= 2 * d * wx; dy -= 2 * d * wy; dz -= 2 * d * wz; l = Math.hypot(dx, dy, dz); }      // on the wrong side of the leg: round to the right one
        if (l < 1e-4) { dx = wx; dy = wy; dz = wz; l = 1; }
      }
      const f = r / (l || 1), nx = ax + bx * t + dx * f, ny = ay + by * t + dy * f, nz = az + bz * t + dz * f;
      px[k] += (nx - x[k]) * KICK; px[k + 1] += (ny - x[k + 1]) * KICK; px[k + 2] += (nz - x[k + 2]) * KICK;      // a leg moves the cloth, it does not throw it
      x[k] = nx; x[k + 1] = ny; x[k + 2] = nz;
      px[k] += (nx - px[k]) * friction; px[k + 1] += (ny - px[k + 1]) * friction; px[k + 2] += (nz - px[k + 2]) * friction;
    }
  }
  step(dt, damp) {
    const { x, px, aim, cut } = this, { NR, links, reach } = cut, N = NC * NR, S = this.S, g = G * S * dt * dt, back = this.seat;
    for (let n = NC; n < N; n++) {
      const k = n * 3;
      for (let a = 0; a < 3; a++) { const v = (x[k + a] - px[k + a]) * damp; px[k + a] = x[k + a]; x[k + a] += v; }
      x[k + 1] -= g;
      const i = n % NC, lw = this.lapW[i], w = i > NC * 0.3 && i < NC * 0.7 ? SHAPE : SHAPE * (1 - sm(0.45, 0.85, this.raise));
      x[k] += (aim[k] - x[k]) * w; x[k + 2] += (aim[k + 2] - x[k + 2]) * w;      // the wool remembers its flare (not when a leg lifts its front)
      x[k + 1] += (aim[k + 1] - x[k + 1]) * HANG * (1 - sm(0.2, 0.6, this.raise)) * (1 - sm(0.3, 0.8, this.bend));      // and, the legs straight, how it hung: no fold stays in it
      if (lw > 0) for (let a = 0; a < 3; a++) x[k + a] += (this.lap[k + a] - x[k + a]) * this.lead * lw;
    }
    for (let k = 0; k < NC * 3; k++) { px[k] = x[k]; x[k] = aim[k]; }
    for (let k = NC * 3; k < this.held.length; k++) { const h = HELD[Math.floor(k / (NC * 3))]; x[k] += (this.held[k] - x[k]) * h; }
    for (let it = 0; it < ITER; it++) {
      for (let l = 0; l < links.length; l += 4) {
        const a = links[l], b = links[l + 1], i = a * 3, j = b * 3, dx = x[j] - x[i], dy = x[j + 1] - x[i + 1], dz = x[j + 2] - x[i + 2], d = Math.hypot(dx, dy, dz) || 1e-6, rest = links[l + 2] * S;
        let w = links[l + 3]; if (d < rest) w *= w < 0.3 ? BEND : 0.2;                    // cloth folds, it hardly stretches; heavy wool not into tight rolls
        const f = ((d - rest) / d) * w * (a < NC || b < NC ? 1 : 0.5);
        if (a >= NC) { x[i] += dx * f; x[i + 1] += dy * f; x[i + 2] += dz * f; }
        if (b >= NC) { x[j] -= dx * f; x[j + 1] -= dy * f; x[j + 2] -= dz * f; }
      }
      if (it % 2) for (let n = NC; n < N; n++) this.collide(n, n % NC, 0.08);
    }
    for (let n = NC; n < N; n++) {
      const k = n * 3, p = (n % NC) * 3, dx = x[k] - x[p], dy = x[k + 1] - x[p + 1], dz = x[k + 2] - x[p + 2], d = Math.hypot(dx, dy, dz), m = reach[n] * S * 1.04;
      if (d > m) { const f = m / d; x[k] = x[p] + dx * f; x[k + 1] = x[p + 1] + dy * f; x[k + 2] = x[p + 2] + dz * f; }
      this.collide(n, n % NC, 0.08);
      const i = n % NC, floor = i > NC * 0.3 && i < NC * 0.7 ? Math.max(this.ground, back) : this.ground;
      if (x[k + 1] < floor) { x[k + 1] = floor; px[k] += (x[k] - px[k]) * 0.6; px[k + 2] += (x[k + 2] - px[k + 2]) * 0.6; }
    }
  }
  solve(renderFrame) {
    if (renderFrame === this.frame) return; this.frame = renderFrame;
    const now = performance.now(), dt = this.dtFix || (this.t ? (now - this.t) / 1000 : 9); this.t = now;
    const was = _s.clone().copy(this.centre), yaw0 = this.yaw, { yaw } = this.place();
    const x = this.x, px = this.px, moved = was.distanceTo(this.centre);
    if (dt > 0.4 || moved > 0.6) {                                        // just appeared or put elsewhere: let it fall into place at once
      this.debt = 0; this.settle();
    } else {
      // the skirt goes with him, lagging a little behind
      const dx = (this.centre.x - was.x) * FOLLOW, dy = (this.centre.y - was.y) * FOLLOW, dz = (this.centre.z - was.z) * FOLLOW;
      const turn = Math.atan2(Math.sin(yaw - yaw0), Math.cos(yaw - yaw0)) * FOLLOW, c = Math.cos(turn), s = Math.sin(turn);
      for (const a of [x, px]) for (let k = 0; k < a.length; k += 3) { const rx = a[k] - was.x, rz = a[k + 2] - was.z; a[k] = was.x + rx * c + rz * s + dx; a[k + 1] += dy; a[k + 2] = was.z - rx * s + rz * c + dz; }
      this.debt = Math.min(this.debt + dt, STEP * 4);
      while (this.debt >= STEP * 0.5) { this.debt -= STEP; this.step(STEP, DAMP); }
    }
    const NR = this.cut.NR;
    for (let j = 0; j < NR; j++) for (let i = 0; i < NC; i++) frame(x, NR, i, j, this.S, this.bones[j * NC + i].matrixWorld.elements);
    this.capsules();
    this.skeleton.update();
  }
  /* the legs for the shader, in the meshes' own space (the rig is in centimetres): what comes through the net is pushed out there */
  capsules() {
    _T.copy(this.mesh.matrixWorld).invert(); const unit = this.S / _s.setFromMatrixScale(this.mesh.matrixWorld).x; this.uni.uUnit.value = unit;
    for (let k = 0; k < 6; k++) {
      const q = this.caps[k + 4], A = this.uni.uCapA.value[k], B = this.uni.uCapB.value[k], r = PUSH[k % 3];
      const up = k % 3 < 2 ? LIFTED * sm(0.6, 0.9, this.raise) + r[1] * (this.near - 1) * sm(0.45, 0.85, this.raise) : 0;
      _s.copy(q.a).applyMatrix4(_T); A.set(_s.x, _s.y, _s.z, (r[0] + up) * unit); _s.copy(q.b).applyMatrix4(_T); B.set(_s.x, _s.y, _s.z, (r[1] + up) * unit);
    }
  }
}

const PUSH_GLSL = `
#ifdef USE_SKINNING
{ float sk = dot(skinWeight, step(vec4(uSkirtBase - 0.5), skinIndex));
  if (sk > 0.0) { vec3 nr = normalize(objectNormal);
    // the lining is told from the cloth by the cut, not by how it lies now (in a fold it was taken for the cloth and came through it in dark patches)
    vec2 ax = position.xz - 0.5 * (uRestA[0].xz + uRestA[3].xz); float lin = 1.0 - smoothstep(-0.6, -0.2, dot(normalize(ax), normal.xz));
    transformed += nr * lin * 0.007 * uUnit * smoothstep(0.0, 0.6, sk);
#ifdef SKIRT_PIECES
    transformed += nr * (1.0 - lin) * step(0.5, vSew.b) * 0.010 * uUnit * smoothstep(0.2, 0.7, sk);          // (the darker cloth under a pocket came through it in a run)
#endif
    for (int i = 0; i < 6; i++) {
      vec3 a = uCapA[i].xyz, ab = uCapB[i].xyz - a; float t = clamp(dot(transformed - a, ab) / dot(ab, ab), 0.0, 1.0);
      vec3 d = transformed - a - ab * t; float r = mix(uCapA[i].w, uCapB[i].w, t), l = length(d);
      vec3 ra = uRestA[i], rb = uRestB[i] - ra; r = mix(min(r, length(position - ra - rb * clamp(dot(position - ra, rb) / dot(rb, rb), 0.0, 1.0)) * uUnit), r, i < 3 ? uRel.x : uRel.y);      // a hanging leg: not where it was cut that close
      float side = lin > 0.5 ? -1.0 : lin > 0.01 ? (dot(nr, d) < 0.0 ? -1.0 : 1.0) : dot(nr, d) < -0.5 * l ? -1.0 : 1.0; r *= mix(side < 0.0 ? 0.95 : 1.0, 0.92, lin);          // the lining stays inside the cloth
#ifdef SKIRT_PIECES
      r += step(0.5, vSew.b) * 0.005 * uUnit;          // a pocket stays on top of the cloth: pushed out to the same place the two came through each other
#endif
      if (l < r) transformed += normalize(d / r + nr * side * 0.6) * (r - l) * smoothstep(0.0, 0.5, sk);
    } } }
#endif`;
function pushOut(m, uni) {
  if (m.userData.skirt) return; m.userData.skirt = true; const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = function (s, r) { before.call(this, s, r); Object.assign(s.uniforms, uni);
    s.vertexShader = (/varying vec4 vSew/.test(s.vertexShader) ? '#define SKIRT_PIECES\n' : '') + s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uSkirtBase; uniform float uUnit; uniform vec2 uRel; uniform vec4 uCapA[6]; uniform vec4 uCapB[6]; uniform vec3 uRestA[6]; uniform vec3 uRestB[6];').replace('#include <skinning_vertex>', '#include <skinning_vertex>' + PUSH_GLSL); };
  m.customProgramCacheKey = () => key + '|skirt'; m.needsUpdate = true;
}

/** Hangs the skirt of a dressed man's top garment. meshes: its SkinnedMeshes, bound to the body's skeleton; waist: the belt's height in the bind pose. */
export function hangSkirt(o, body, meshes, waist) {
  const cloth = meshes.find((m) => /_cloth$/.test(m.name)); if (!cloth) return;
  const names = body.skeleton.bones.map((b) => short(b.name));
  const cut = cutOf(cloth.geometry, waist - 0.02), sk = new Skirt(o, body, cut), hook = (r) => sk.solve(pass.n ? -pass.n : r.info.render.frame)      /* once a picture, not once for each of its passes */;
  for (const m of meshes) {
    const g = skirted(m.geometry, cut, names, body.skeleton.bones.length); if (g === m.geometry) continue;
    m.geometry = g; m.bind(sk.skeleton, body.bindMatrix); m.onBeforeRender = hook; m.onBeforeShadow = hook; pushOut(m.material, sk.uni); sk.mesh ??= m;
    m.frustumCulled = false;
  }
  if (sk.mesh) o.skirt = sk;
}
