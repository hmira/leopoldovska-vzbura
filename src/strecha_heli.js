// Leopoldovská vzbura — Strecha Hradu: how the paratroopers' helicopter flies. It comes low from beyond the town, a grey speck in the haze behind the
// roofs, sweeps in over them, goes once round the landing place with its disc leaning into the turn, tightens the turn as it slows, flares and settles.
// The way is one smooth curve (a cubic B-spline: no corners in speed or in acceleration). How fast it goes follows from the curve: never more than it can
// bank for, slowing as early as it must. How it leans follows from that: a helicopter flies where its rotor pulls, so the mast points along
// gravity + acceleration + drag. Nothing of the attitude is keyed.
import { THREE, clamp } from './core.js';

const G = 9.81, UP = new THREE.Vector3(0, 1, 0), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const CRUISE = 54, LAT = 5.6, BRAKE = 2.9, SETTLE = 2.1, STEP = 0.5;      // m/s; m/s² sideways (a bank of 30°); m/s² slowing; s, how softly it comes to a stop; m between the table's points

/** hover: where it stops; yaw: where its nose points then (the model's nose is +Z, its door on the left, +X) */
export function planFlight(hover, { R = 28, r = 12, top = 25, seed = Math.random() } = {}) {
  const C = [hover.x, hover.z], pts = [], k = (a, b, t) => a + (b - a) * t;
  // from far beyond the blocks, in an easy S over the roofs
  for (const [x, y, z] of [[-215, 24, -800], [-190, 24, -720], [-150, 25, -630], [-96, 29, -540], [-38, 36, -450], [14, 43, -360], [50, 47, -275], [62, 47, -198], [54, 45, -128], [42, 43, -70]]) pts.push(V(x, y, z));
  // once round, to the right: nose ψ, the middle of the circle on the right hand
  const a0 = -0.12, a1 = -2 * Math.PI + Math.asin(r / (R - r)), end = -2.5 * Math.PI, n = 15, hi = hover.y + top * 0.72, lo = hover.y + top * 0.36;
  for (let i = 0; i <= n; i++) { const a = k(a0, a1, i / n); pts.push(V(C[0] + R * Math.cos(a), k(hover.y + top * 0.8, hi, i / n), C[1] - R * Math.sin(a))); }
  // the turn tightens as it slows, until the nose points at the place
  const c2 = [C[0] + (R - r) * Math.cos(a1), C[1] - (R - r) * Math.sin(a1)];
  for (let i = 1; i <= 7; i++) { const a = k(a1, end, i / 7); pts.push(V(c2[0] + r * Math.cos(a), k(hi, lo, i / 7), c2[1] - r * Math.sin(a))); }
  for (const t of [0.35, 0.65, 0.88]) pts.push(V(k(c2[0], C[0], t), k(lo, hover.y, [0.42, 0.75, 0.95][[0.35, 0.65, 0.88].indexOf(t)]), C[1]));
  for (let i = 0; i < 3; i++) pts.push(hover.clone());

  // the spline, then the same curve by its length
  const raw = []; for (let i = 0; i + 3 < pts.length; i++) for (let j = 0; j < 40; j++) {
    const t = j / 40, t2 = t * t, t3 = t2 * t, w = [(1 - 3 * t + 3 * t2 - t3) / 6, (4 - 6 * t2 + 3 * t3) / 6, (1 + 3 * t + 3 * t2 - 3 * t3) / 6, t3 / 6], p = V(); for (let q = 0; q < 4; q++) p.addScaledVector(pts[i + q], w[q]); raw.push(p);
  }
  raw.push(hover.clone()); const P = [raw[0]]; let left = STEP;
  for (let i = 1; i < raw.length; i++) { const a = raw[i - 1].clone(), b = raw[i]; let d = a.distanceTo(b); while (d >= left && d > 1e-9) { a.lerp(b, left / d); P.push(a.clone()); d = a.distanceTo(b); left = STEP; } left -= d; }
  const N = P.length, L = (N - 1) * STEP, at = (i) => P[clamp(i, 0, N - 1)];
  // how fast at each place
  const soft = (a, w) => a.map((_, i) => { let s = 0, m = 0; for (let j = -w; j <= w; j++) { const q = w + 1 - Math.abs(j), x = a[clamp(i + j, 0, N - 1)]; s += x * q; m += q; } return s / m; });
  const bend = soft(P.map((_, i) => { const a = at(i - 4), b = at(i), c = at(i + 4), u = V().subVectors(b, a).setY(0), v = V().subVectors(c, b).setY(0); return u.lengthSq() < 1e-6 || v.lengthSq() < 1e-6 ? 0 : u.angleTo(v) / (4 * STEP); }), 8);
  let v = bend.map((c) => Math.min(CRUISE, Math.sqrt(LAT / Math.max(c, 1e-4))));
  for (let i = N - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * BRAKE * STEP)); for (let i = 1; i < N; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * 2 * STEP));
  v = soft(v, 14); for (let i = 0; i < N; i++) v[i] = Math.min(v[i], (L - i * STEP) / SETTLE + 0.02);
  v = soft(v, 5);
  const vel = P.map((_, i) => V().subVectors(at(i + 1), at(i - 1)).normalize().multiplyScalar(v[i])), acc = P.map((_, i) => V().subVectors(vel[Math.min(N - 1, i + 3)], vel[Math.max(0, i - 3)]).multiplyScalar(v[i] / (STEP * (Math.min(N - 1, i + 3) - Math.max(0, i - 3)))));
  const T = new Float32Array(N); for (let i = N - 2; i >= 0; i--) T[i] = T[i + 1] + STEP / Math.max(0.12, (v[i] + v[i + 1]) / 2);
  const sample = (A, s, o) => { const x = clamp(s / STEP, 0, N - 1.001), i = Math.floor(x); return o.lerpVectors(A[i], A[i + 1], x - i); }, num = (A, s) => { const x = clamp(s / STEP, 0, N - 1.001), i = Math.floor(x); return A[i] + (A[i + 1] - A[i]) * (x - i); };
  return new Flight({ P, v, vel, acc, T, L, sample, num, hover, endYaw: -Math.PI / 2, seed: seed * 50 });
}

class Flight {
  constructor(o) { Object.assign(this, o); this.total = this.T[0]; this.s = 0; this.t = 0; this.pos = V(); this.speed = 0; this.velocity = V(); this.q = new THREE.Quaternion(); this.q1 = new THREE.Quaternion(); this.fresh = true; this._a = V(); this._v = V(); this._u = V(); this._f = V(); this._r = V(); this._m = new THREE.Matrix4(); this.still = 0; }
  /** seconds to go until it stands over the place */
  get left() { return this.num(this.T, this.s); }
  get there() { return this.L - this.s < 0.25; }
  /** one step; obj (the model) is put where it is now */
  step(dt, obj) {
    this.t += dt; const t = this.t + this.seed, v = this.num(this.v, this.s), { _a: a, _v: w, _u: u, _f: f, _r: r } = this;
    this.s = Math.min(this.L, this.s + v * dt); this.speed = v; this.sample(this.P, this.s, this.pos); this.sample(this.vel, this.s, this.velocity);
    // slow, it has no speed to hold it straight: the gusts push it about and the pilot keeps bringing it back
    const loose = this.still = 1 - clamp((v - 2) / 9, 0, 1) ** 0.7, wave = (p, q) => Math.sin(t * p + q) * 0.6 + Math.sin(t * p * 1.73 + q * 2.1) * 0.4;
    this.pos.x += wave(0.61, 0) * 0.38 * loose; this.pos.z += wave(0.53, 2) * 0.34 * loose; this.pos.y += wave(0.78, 4) * 0.24 * (0.35 + 0.65 * loose);
    // the pilot leans it a moment before the turn
    const ahead = Math.min(this.L, this.s + v * 0.5); this.sample(this.acc, ahead, a); this.sample(this.vel, this.s, w);
    a.addScaledVector(w, 0.00055 * v); a.y = a.y * 0.5 + G;      // (drag: at full speed it flies nose down)
    a.x += wave(0.83, 1) * 0.28 + wave(2.1, 3) * 0.1; a.z += wave(0.91, 5) * 0.28 + wave(2.3, 6) * 0.1;
    u.copy(a).normalize();
    const k = clamp((v - 2.5) / 6, 0, 1); f.set(Math.sin(this.endYaw), 0, Math.cos(this.endYaw)).multiplyScalar(1 - k); w.setY(0); if (w.lengthSq() > 1e-4) f.addScaledVector(w.normalize(), k); f.applyAxisAngle(UP, wave(0.43, 7) * (0.015 + 0.05 * loose));
    f.addScaledVector(u, -f.dot(u)).normalize(); r.crossVectors(u, f); this._m.makeBasis(r, u, f); const q = this._q ??= new THREE.Quaternion(); q.setFromRotationMatrix(this._m);
    if (this.fresh) { this.q1.copy(q); this.q.copy(q); this.fresh = false; } else { this.q1.slerp(q, 1 - Math.exp(-4.2 * dt)); this.q.slerp(this.q1, 1 - Math.exp(-4.2 * dt)); }      // six tonnes: it neither starts nor stops turning at once
    obj.position.copy(this.pos); obj.quaternion.copy(this.q);
  }
}

/** Two ropes out of the door: thrown out they run down and then sway in the downwash. */
export function makeRopes(scene, deckY) {
  const mat = new THREE.LineBasicMaterial({ color: '#1f1b17' }), N = 14, L = [2.35, 3.05].map((z, i) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); const l = new THREE.Line(g, mat); l.frustumCulled = false; scene.add(l); return { l, g, z, i, top: V(), out: -i * 0.35 }; }); let t = 0;
  return (dt, heli) => {
    t += dt; for (const o of L) {
      o.out += dt; heli.updateMatrixWorld(); heli.localToWorld(o.top.set(1.95, 3.25, o.z)); const fall = clamp(o.out / 1.15, 0, 1) ** 1.6, len = (o.top.y - deckY - 0.02) * fall, a = o.g.attributes.position;
      o.foot ??= [o.top.x, o.top.z]; o.foot[0] += (o.top.x - o.foot[0]) * (1 - Math.exp(-0.9 * dt)); o.foot[1] += (o.top.z - o.foot[1]) * (1 - Math.exp(-0.9 * dt));
      for (let i = 0; i < N; i++) { const k = i / (N - 1), s = Math.sin(k * Math.PI) * 0.16 + k * 0.05; a.setXYZ(i, o.top.x + (o.foot[0] - o.top.x) * k + Math.sin(t * 2.3 + k * 4 + o.i * 2) * s, o.top.y - len * k, o.top.z + (o.foot[1] - o.top.z) * k + Math.cos(t * 1.9 + k * 3.4 + o.i) * s); }
      a.needsUpdate = true;
    }
  };
}
