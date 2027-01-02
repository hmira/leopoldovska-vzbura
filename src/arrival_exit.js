// Leopoldovská vzbura — Príjazd: men getting out of the van. Nothing is cut: the man who sat is the man who climbs down. His hips go along a
// curve, each foot steps from place to place (floor → step plate → ground) and stays planted in between, a hand holds the door, the seat or
// the frame while the weight goes down. Everything in the van's own frame (blender/vehicles_van.py: +z forward, +x its left, y up). It runs on
// top of the officer's own pose, from the pose he was in (sitting) and into the pose he stands in.
import { THREE, clamp, smooth, wrapAngle } from './core.js';
import { easeJumps } from './nosnap.js';
import { freeClip, sampleFree, BONES } from './free_moves.js';
import { solveArm, orientHand, rotateBoneWorld, keysAt, easeTwist } from './officer.js';
import { gripArm } from './hold_man.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), Y = V(0, 1, 0), ss = (a, b, t) => smooth(clamp((t - a) / (b - a), 0, 1));
const ANK = 0.095;             // the ankle over the sole

/* hip: [t, x, y, z, yaw (0 = the way the van faces), lean, turn of the head]; foot L / R: [t, x, sole y, z, height of the step that leads here];
   hand L / R: [from, to, x, y, z, fingers…, palm…]: held from – to, reached and let go over half a second;
   a last 1: a point of the door (shut), the hand goes with it as it swings. */
const cab = {                  // out of the front seat on the RIGHT; the driver does the same mirrored
  dur: 7.4, door: [0.75, 1.75], shut: [5.4, 6.4], eye: 0.1,
  hip: [[0, -0.47, 1.25, 1.40, 0, -0.04, 0], [0.7, -0.48, 1.25, 1.42, -0.12, 0.05, -0.5], [1.4, -0.55, 1.26, 1.52, -0.7, 0.1, -0.3], [2.1, -0.70, 1.27, 1.68, -1.3, 0.26, 0], [2.8, -0.90, 1.28, 1.80, -1.5, 0.46, 0], [3.4, -1.14, 1.05, 1.86, -1.55, 0.36, 0], [3.9, -1.32, 0.88, 1.86, -1.57, 0.2, 0], [4.5, -1.55, 0.93, 1.80, -1.62, 0.06, 0], [5.1, -1.80, 0.95, 1.58, -1.85, 0.03, 0], [5.7, -2.02, 0.96, 1.36, -2.2, 0.01, 0], [6.3, -2.35, 0.96, 1.33, -2.45, 0, 0], [7.4, -2.62, 0.97, 1.32, -2.5, 0, 0]],
  L: [[0, -0.36, 0.78, 2.0, 0], [1.35, -0.36, 0.78, 2.0, 0], [2.35, -0.93, 0.52, 2.03, 0.24], [3.75, -0.93, 0.52, 2.03, 0], [4.45, -1.62, 0, 1.98, 0.08], [5.0, -1.62, 0, 1.98, 0], [5.6, -2.17, 0, 1.36, 0.09], [6.1, -2.17, 0, 1.36, 0], [6.7, -2.70, 0, 1.40, 0.07], [9, -2.70, 0, 1.40, 0]],
  R: [[0, -0.58, 0.78, 2.0, 0], [0.75, -0.58, 0.78, 2.0, 0], [1.3, -0.72, 0.78, 1.84, 0.06], [2.45, -0.72, 0.78, 1.84, 0], [3.4, -1.36, 0, 1.74, 0.2], [4.45, -1.36, 0, 1.74, 0], [5.0, -1.74, 0, 1.42, 0.09], [5.6, -1.74, 0, 1.42, 0], [6.15, -2.20, 0, 1.17, 0.07], [6.65, -2.20, 0, 1.17, 0], [7.15, -2.54, 0, 1.24, 0.06], [9, -2.54, 0, 1.24, 0]],
  hR: [[0.55, 1.2, -0.90, 1.24, 1.74, -0.05, 0.3, 1, -1, 0, 0, 1], [1.85, 2.75, -0.70, 1.19, 1.44, -0.3, -0.5, -0.8, 0, -1, 0]],
  hL: [[1.95, 3.15, -1.22, 1.36, 2.31, -0.9, -0.1, 0.4, 0, -1, 0], [5.25, 5.62, -0.96, 1.22, 1.10, -1, 0.15, 0.1, 0, 0, 1, 1]],
};
const side = {                 // out of the box by the side door, one hand on the frame
  dur: 4.3, door: [0.35, 1.35], eye: 0,
  hip: [[0, -0.22, 1.62, -0.10, -1.45, 0.05, 0], [0.8, -0.32, 1.61, -0.12, -1.5, 0.08, 0], [1.5, -0.68, 1.55, -0.13, -1.55, 0.26, 0], [2.1, -0.98, 1.25, -0.13, -1.57, 0.42, 0], [2.6, -1.20, 0.90, -0.13, -1.57, 0.3, 0], [3.15, -1.44, 0.945, -0.13, -1.57, 0.1, 0], [4.3, -1.66, 0.96, -0.13, -1.57, 0, 0]],
  L: [[0, -0.24, 0.7, 0.03, 0], [0.7, -0.24, 0.7, 0.03, 0], [1.25, -0.78, 0.7, 0.04, 0.09], [1.6, -0.78, 0.7, 0.04, 0], [2.45, -1.36, 0, 0.0, 0.16], [3.2, -1.36, 0, 0, 0], [3.8, -1.66, 0, 0, 0.08], [9, -1.66, 0, 0, 0]],
  R: [[0, -0.2, 0.7, -0.24, 0], [1.05, -0.2, 0.7, -0.24, 0], [1.55, -0.86, 0.7, -0.24, 0.09], [2.2, -0.86, 0.7, -0.24, 0], [2.95, -1.62, 0, -0.26, 0.05], [9, -1.62, 0, -0.26, 0]],
  hR: [[0.3, 0.72, -0.93, 1.32, -0.36, -0.1, 0.9, 0.2, -1, 0, 0, 1]],
  hL: [[1.15, 2.15, -0.97, 1.60, 0.36, -0.15, 0.75, 0.65, -1, 0, 0.35]],      // (the palm ahead, on the inside of the frame: outwards it had to turn right over when he let go)
};
const flip = (s) => ({ ...s, hip: s.hip.map(([t, x, y, z, w, l, h]) => [t, -x, y, z, -w, l, -h]), L: s.R.map(([t, x, ...r]) => [t, -x, ...r]), R: s.L.map(([t, x, ...r]) => [t, -x, ...r]), hL: turn(s.hR), hR: turn(s.hL) });
const turn = (h) => h.map(([a, b, x, y, z, fx, fy, fz, px, py, pz, d]) => [a, b, -x, y, z, -fx, fy, fz, -px, py, pz, d]);
for (const [s, x, z, a] of [[cab, -0.955, 2.30, 1.42], [side, -1.0, 0.355, 2.9]]) s.hinge = [x, z, a];
export const EXITS = { right: cab, left: { ...flip(cab), hinge: [0.955, 2.30, -1.42] }, side };

/* The way out itself is NVIDIA Kimodo's (models/free_clips.json, blender/people/free_kimodo.py), whole: hips, trunk, arms and legs of one motion, in the van's frame. The tables above only hold
   him sitting until he goes, and stand in when the file did not load. wait: how long he stays before it; ease: into it from how he sat; land: his foot on the ground (for the sound). */
const CLIPS = { right: { names: ['FExitCab'], wait: 0, ease: 0.45, door: [0.5, 1.3], land: 2.93 }, left: { names: ['FExitDrv'], wait: 0, ease: 0.6, door: [0.5, 1.3], land: 2.93 }, side: { names: ['FExitSide'], wait: 0.75, ease: 0.9, door: [0.15, 1.05], land: 1.5 } };
/* What the hands do meanwhile, phase by phase (the clip knows of no van): the door is pushed open by its latch, one hand on the seat takes the weight as he slides off it, the other
   holds the sill of the open door until he stands; out of the box both hands hold the frame. { t: [holds from, to], in, off: how long the hand is on its way there and away (s), p: the
   grip, f: the way of the fingers, n: the way the palm faces, all in the van's frame; to: it slides down by so much as he goes down; door: with the door, as it is shut; stay: where the hand was; fist: how far the fingers close }.
   For the driver (his left hand the outer one) and for the side door; the man in the other seat does the same mirrored, sitting 8 cm further forward. */
const GRIPS = {
  left: {
    Left: [{ t: [0.46, 0.8], in: 0.46, off: 0.45, p: [0.902, 1.2, 1.62], f: [0, 0.4, 0.9], n: [1, 0, 0], door: 1, fist: 0.5 }, { t: [1.45, 2.36], in: 0.5, off: 0.55, p: [0.725, 1.19, 1.4], f: [0.95, -0.1, -0.2], n: [0, -1, 0], fist: 0.15 }],
    Right: [{ t: [0, 0.75], in: 0.01, off: 0.7, stay: 1, fist: 0.9 }, { t: [1.85, 3.15], in: 0.62, off: 0.55, p: [0.93, 1.36, 2.12], f: [1, -0.2, 0], n: [0, -1, 0], door: 1, fist: 0.75 }],
  },
  side: {          // (the front post is too near his left shoulder: that arm folded right up to his face)
    Left: [],
    Right: [{ t: [0.3, 0.42], in: 0.3, off: 0.45, p: [-0.93, 1.32, -0.3], f: [-0.1, 0.9, 0.1], n: [-1, 0, 0], door: 1, fist: 0.1 }, { t: [0.98, 1.66], in: 0.5, off: 0.55, p: [-0.985, 1.4, -0.62], to: -0.3, f: [-0.8, 0.45, 0], n: [0, 0, -1], fist: 0.35 }],
  },
  other: {          // the next one finds the door open
    Left: [],
    Right: [{ t: [0.8, 1.62], in: 0.55, off: 0.55, p: [-0.985, 1.46, -0.62], to: -0.34, f: [-0.8, 0.45, 0], n: [0, 0, -1], fist: 0.35 }],
  },
};
{ const m = (h) => h.filter((x) => !x.stay).map((x) => ({ ...x, p: [-x.p[0], x.p[1], x.p[2] + (x.door ? 0 : 0.08)], f: [-x.f[0], x.f[1], x.f[2]], n: [-x.n[0], x.n[1], x.n[2]] })); GRIPS.right = { Left: m(GRIPS.left.Right), Right: m(GRIPS.left.Left) }; }
const cubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (2 - 2 * x) ** 3 / 2);
const _p = V(), _h = V(), _w = Q(), _k = [];
export class GetOut {
  /** kind: 'left' | 'right' | 'side'; hold: he stays in the first pose (sitting) until go(). */
  constructor(o, van, kind, { hold = false, shift = 0 } = {}) { this.o = o; this.van = van; this.s = EXITS[kind]; this.kind = kind; this.clip = null; this.t = 0; this.hold = hold; this.shift = this.shift0 = shift; this.from = null; this.fresh = true; this.done = false; this.reach = null; this.lean = 0; }
  /** from the pose his bones are in now */
  go() {
    this.hold = false; this.t = 0; this.fresh = true; const c = CLIPS[this.kind], K = c.names.map(freeClip).filter((x) => x?.way); if (!K.length) return;
    this.clip = K[(this.o.name || '').length % K.length]; this.s = { ...this.s, dur: c.wait + this.clip.dur, door: c.door, shut: null }; this.c = c; this.P = new Float32Array(BONES.length * 4 + 3); this.bone22 = BONES.map((n) => this.o.b(n));
  }
  /** Where the clip has him: x, z, heading in the van's frame. */
  way(t) { const c = this.clip, f = clamp((t - this.c.wait) * c.fps, 0, c.n - 1), i = Math.min(c.n - 2, Math.floor(f)), k = f - i, W = c.way, a = i * 3; return [0, 1, 2].map((j) => W[a + j] + (W[a + 3 + j] - W[a + j]) * k); }
  get land() { return this.c?.land ?? (this.kind === 'side' ? 2.5 : 3.35); }
  get door() { return this.hold ? 0 : ss(...this.s.door, this.t) * (this.s.shut ? 1 - ss(...this.s.shut, this.t) : 1); }
  foot(K, t, out) { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1), e = smooth(k); return out.set(a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * (b[2] < a[2] ? smooth(clamp(k * 1.7 - 0.7, 0, 1)) : smooth(clamp(k * 1.7, 0, 1))) + b[4] * 4 * k * (1 - k), a[3] + (b[3] - a[3]) * e); }
  /** Which way a foot points (off the van's heading): it turns only while it is in the air; and how far its toe hangs then. */
  footTurn(K, t) {
    const yawAt = (i) => { while (i > 0 && K[i][1] === K[i - 1][1] && K[i][3] === K[i - 1][3]) i--; return i ? keysAt(this.s.hip, Math.min(K[i][0] + 0.25, this.s.dur), [])[3] : keysAt(this.s.hip, 0, [])[3]; };
    let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1), mv = a[1] !== b[1] || a[3] !== b[3], y0 = yawAt(i), y1 = yawAt(i + 1);
    return [mv ? y0 + (y1 - y0) * smooth(k) : y0, mv ? Math.sin(Math.PI * Math.min(1, k * 1.25)) * (b[2] < a[2] - 0.1 ? 0.5 : 0.28) : 0];
  }
  /** A held point, in the van's frame: with the door as it swings. */
  at(h) {
    const P = V(h[2], h[3], h[4]), f = V(h[5], h[6], h[7]).normalize(), p = V(h[8], h[9], h[10]).normalize(); if (!h[11]) return [P, f, p];
    const [x, z, a] = this.s.hinge, C = V(x, 0, z), A = a * this.door; return [P.sub(C).applyAxisAngle(Y, A).add(C), f.applyAxisAngle(Y, A), p.applyAxisAngle(Y, A)];
  }
  /** Before his animate(): where he is, for the ground under him and his heading. */
  place() {
    if (this.clip) { const [x, z, y] = this.way(this.t); this.yaw = this.van.rotation.y + y; this.van.localToWorld(_p.set(x, 0, z + this.shift)); this.o.pos.set(_p.x, 0, _p.z); this.o.visY = 0; this.o.vel.set(0, 0, 0); this.o.yaw = this.o.feetYaw = this.yaw; this.o.onGround = true; return; }
    const k = keysAt(this.s.hip, clamp(this.t, 0, this.s.dur), _k), q = this.van.quaternion; this.yaw = this.van.rotation.y + k[3];
    this.van.localToWorld(_p.set(k[0], 0, k[2] + this.shift)); this.o.pos.set(_p.x, 0, _p.z); this.o.visY = 0; this.o.vel.set(0, 0, 0); this.o.yaw = this.yaw; this.o.feetYaw = this.yaw; this.o.onGround = true; void q;
  }
  /** After his pose(): the bones. True while it lasts. */
  update(dt) {
    if (this.clip) return this.play(dt);
    const { o, van, s } = this, r = o.rig; if (this.done) return false;
    if (!this.hold) this.t += dt; const t = this.t, k = keysAt(s.hip, clamp(t, 0, s.dur), _k).slice(), out = ss(s.dur - 0.7, s.dur, t);
    const all = (this.bones ??= (() => { const l = []; o.model.traverse((b) => b.isBone && l.push(b)); return l; })()), plain = out > 0 ? { q: all.map((b) => b.quaternion.clone()), p: o.root.position.clone(), y: o.root.rotation.y } : null;
    const F = V(Math.sin(this.yaw = van.rotation.y + k[3]), 0, Math.cos(this.yaw)), Lf = V(F.z, 0, -F.x), up = V(0, 1, 0).applyQuaternion(van.quaternion);
    o.root.rotation.set(0, this.yaw, 0); o.root.updateMatrixWorld(true);
    van.localToWorld(_p.set(k[0], k[1], k[2] + this.shift)); r.hips.getWorldPosition(_h); o.root.position.add(_p.sub(_h)); o.root.updateMatrixWorld(true);
    for (const b of r.spine) rotateBoneWorld(b, Lf, k[4] / 3);
    const lead = s.eye ? clamp(keysAt(s.hip, clamp(t + 0.22, 0, s.dur), [])[3] - k[3], -0.45, 0.45) * (this.hold ? 0 : 1) * (1 - out) : 0; for (const b of r.spine) rotateBoneWorld(b, Y, lead / 3);      // the shoulders turn first, the hips after them
    rotateBoneWorld(r.neck, Lf, -k[4] * 0.55); rotateBoneWorld(r.neck, Y, k[5] * 0.4); rotateBoneWorld(r.head, Y, k[5] * 0.6);
    o.legs.forEach((l, i) => {
      const A = van.localToWorld(this.foot(i ? s.R : s.L, t, V()).add(V(0, ANK, this.shift))), hip = l.up.getWorldPosition(V()), bent = clamp((hip.y - A.y) / 0.85, 0, 1);
      const L0 = ((this.leg0 ??= [])[i] ??= [l.up.quaternion.clone(), l.knee.quaternion.clone()]); l.up.quaternion.copy(L0[0]); l.knee.quaternion.copy(L0[1]); l.up.updateMatrixWorld(true);      // (always from the same turn: the stand running underneath made the seated legs twitch)
      solveArm(l.up, l.knee, l.A, l.B, A, hip.clone().addScaledVector(F, 1).addScaledVector(Y, 0.9 - 0.7 * bent).addScaledVector(Lf, i ? -0.12 : 0.12));
      const [fy, toe] = this.footTurn(i ? s.R : s.L, t); const fq = _w.setFromAxisAngle(Y, van.rotation.y + fy + (i ? -0.12 : 0.12)).clone(); fq.multiply(Q().setFromAxisAngle(V(1, 0, 0), toe)).multiply(l.foot.userData.flat); l.foot.quaternion.copy(l.foot.parent.getWorldQuaternion(Q()).invert().multiply(fq)); l.foot.updateMatrixWorld(true);
    });
    o.gripK = [0, 0];
    for (const [i, H, arm, fore, hand, a, b, S] of [[0, s.hL, r.lArm, r.lFore, r.lHand, r.lA, r.lB, 'Left'], [1, s.hR, r.rArm, r.rFore, r.rHand, r.rA, r.rB, 'Right']]) {
      // where the hand is, which way it points and where the elbow goes: hanging, on the thigh, on what he holds, mixed as places, and the arm solved once. (Whole poses of an arm mixed
      // by their turns swung the elbow round over the shoulder: the twisted arms)
      const sh = arm.getWorldPosition(V()), wv = van.quaternion, side_ = i ? Lf.clone().negate() : Lf, sit = clamp((van.worldToLocal(sh.clone()).y - 1.55) / 0.15, 0, 1) * (1 - out) * (s.eye ? 1 : 0) * (1 - ss(2.0, 2.9, t) * (this.hold ? 0 : 1));
      const P = hand.getWorldPosition(V()), q = hand.getWorldQuaternion(Q()), el = fore.getWorldPosition(V()).sub(sh), hang = ss(0.05, 0.4, Math.abs(k[4])) * (1 - out);
      if (hang > 0) P.lerp(sh.clone().addScaledVector(Y, -(a + b) * 0.93).addScaledVector(F, 0.10).addScaledVector(side_, 0.10), hang * 0.7);      // (leaning forward the arms hang down, not along the chest)
      const orient = (f, p) => { const was = hand.quaternion.clone(); orientHand(hand, f, p, o.palm[S]); const z = hand.getWorldQuaternion(Q()); hand.quaternion.copy(was); hand.updateMatrixWorld(true); return z; };
      if (sit > 0.01) {      // a man sitting has his hands on his thighs, not hanging through the seat
        const knee = o.legs[i].knee.getWorldPosition(V()), lap = o.legs[i].up.getWorldPosition(V()).lerp(knee, 0.62).addScaledVector(Y, 0.10).addScaledVector(F, -0.10);
        P.lerp(lap, sit); q.slerp(orient(F.clone().addScaledVector(Y, -0.35).addScaledVector(side_, -0.15).normalize(), Y.clone().negate().addScaledVector(side_, -0.2).normalize()), sit); el.lerp(V().addScaledVector(Y, -0.7).addScaledVector(side_, 0.45).addScaledVector(F, -0.25).setLength(a), sit);
      }
      let w = 0; const holds = H.map((x) => [x, ss(x[0] - 0.55, x[0], t) * (1 - ss(x[1], x[1] + 0.8, t))]); if (this.hold) { holds.length = 0; if (this.reach?.side === S) holds.push([this.reach.h, this.reach.w]); }
      for (const [h, u] of holds) if (u > 0.001) {
        const [T, f, p] = this.at(h); T.z += this.shift; van.localToWorld(T); f.applyQuaternion(wv); p.applyQuaternion(wv); T.addScaledVector(f, -o.handLen[S] * 0.8).addScaledVector(p, -0.03); const d = T.clone().sub(sh), L = (a + b) * 0.96; if (d.length() > L) T.copy(sh).add(d.setLength(L));
        // once let go, the place goes along with him: he turned away and the hand, drawn to the door behind, went through his back
        const R = o.root.getWorldQuaternion(Q()), rel = (this.rel ??= new Map()); if (h.length > 9 && t > h[1] && !this.hold) { const m = rel.get(h); if (m) { T.copy(m[0]).applyQuaternion(R).add(sh); f.copy(m[1]).applyQuaternion(R); p.copy(m[2]).applyQuaternion(R); } else { const I = R.clone().invert(); rel.set(h, [T.clone().sub(sh).applyQuaternion(I), f.clone().applyQuaternion(I), p.clone().applyQuaternion(I)]); } } else rel.delete(h);
        P.lerp(T, u); q.slerp(orient(f, p), u); el.lerp(V().addScaledVector(Y, -0.75).addScaledVector(side_, 0.4).addScaledVector(F, -0.2).setLength(a), u * 0.85); w = Math.max(w, u);
      }
      // on its way down the hand keeps off the shoulder: close to it the elbow folds right up and whirls round
      if (!this.hold && sit < 0.5) { const c = P.clone().sub(sh), m = (a + b) * 0.72, f = V().addScaledVector(side_, 0.6).addScaledVector(F, 0.6).addScaledVector(Y, -0.5).normalize(), cf = c.dot(f), D = m * m - c.lengthSq(); if (D > 0) P.addScaledVector(f, (Math.sqrt(cf * cf + D) - cf) * (1 - sit * 2) * (1 - w * w)); }
      // the hand has weight: no corner in its way
      const lp = van.worldToLocal(P.clone()), g = (this.handAt ??= []); if (g[i] && dt > 0 && !this.hold) { lp.copy(g[i].lerp(lp, 1 - Math.exp(-22 * dt))); P.copy(van.localToWorld(lp.clone())); } g[i] = lp.clone();
      solveArm(arm, fore, a, b, P, sh.clone().add(el)); hand.quaternion.copy(fore.getWorldQuaternion(Q()).invert().multiply(q)); hand.updateMatrixWorld(true); easeTwist(hand);          // (a palm down on the thigh is the forearm's turn, not the wrist's)
      o.gripK[i] = w;
    }
    if (this.fresh) { this.fresh = false; this.from = this.last ?? null; this.inT = 0; }
    this.inT = (this.inT ?? 1) + dt; const kin = this.from ? 1 - ss(0, 0.5, this.inT) : 0;
    if (kin > 0) {        // (by where his hips are: the seat's own pose holds the root elsewhere)
      const H = r.hips.getWorldPosition(V()).lerp(van.localToWorld(this.from.h.clone()), kin); all.forEach((b, i) => b.quaternion.slerp(this.from.q[i], kin)); o.root.updateMatrixWorld(true); o.root.position.add(H.sub(r.hips.getWorldPosition(_h))); o.root.updateMatrixWorld(true);
    }
    if (plain) { all.forEach((b, i) => b.quaternion.slerp(plain.q[i], out)); o.root.position.lerp(plain.p, out); o.root.rotation.y = this.yaw + wrapAngle(plain.y - this.yaw) * out; }
    o.root.updateMatrixWorld(true); if (!this.hold) (this.legs ??= easeJumps(['Left', 'Right'].flatMap((n) => ['UpLeg', 'Leg', 'Foot'].map((m) => o.b(n + m))), { T: 0.25 }))(dt);
    if (t >= s.dur) { this.done = true; return false; } return true;
  }
  play(dt) {
    const { o, van, c, P } = this, r = o.rig; if (this.done) return false; this.t += dt; const t = this.t, dur = this.s.dur, out = ss(dur - 0.6, dur, t), all = (this.bones ??= (() => { const l = []; o.model.traverse((b) => b.isBone && l.push(b)); return l; })());
    const plain = out > 0 ? { q: all.map((b) => b.quaternion.clone()), p: o.root.position.clone(), h: r.hips.position.clone() } : null, [x, z, y] = this.way(t);
    this.yaw = van.rotation.y + y; van.localToWorld(o.root.position.set(x, 0, z + this.shift)); o.root.rotation.set(0, this.yaw, 0); sampleFree(this.clip, Math.max(0, t - c.wait), P);
    this.bone22.forEach((b, j) => b.quaternion.set(P[j * 4], P[j * 4 + 1], P[j * 4 + 2], P[j * 4 + 3]).normalize()); const k = BONES.length * 4; r.hips.position.set(P[k], P[k + 1], P[k + 2]); o.gripK = [0, 0]; o.root.updateMatrixWorld(true);
    if (this.kind !== 'side' && this.door > 0.3) {      // the open door beside him: a hand on its way through it lies on it instead
      const [hx, hz, a] = this.s.hinge, A = a * this.door, sx = Math.sign(hx), D = V(-Math.sin(A), 0, -Math.cos(A)), N = V(D.z * sx, 0, -D.x * sx); if (N.z > 0) N.negate();
      for (const [up, fore, hand, la, lb] of [[r.lArm, r.lFore, r.lHand, r.lA, r.lB], [r.rArm, r.rFore, r.rHand, r.rA, r.rB]]) {
        const w = hand.getWorldPosition(V()), l = van.worldToLocal(w.clone()).sub(V(hx, 0, hz)), al = l.dot(D), d = l.dot(N) - 0.09; if (al < 0.05 || al > 1.35 || d > 0.08) continue;
        const push = d < -0.08 ? -d : (0.08 - d) ** 2 / 0.32, e = 1 - ss(1.15, 1.35, al), el = fore.getWorldPosition(V()).addScaledVector(N.clone().applyQuaternion(van.quaternion), push * 1.2 * e), q = hand.getWorldQuaternion(Q());
        w.addScaledVector(N.clone().applyQuaternion(van.quaternion), push * e); solveArm(up, fore, la, lb, w, el); hand.quaternion.copy(fore.getWorldQuaternion(Q()).invert().multiply(q)); hand.updateMatrixWorld(true);
      }
    }
    if (this.fresh) { this.fresh = false; this.from = this.last ?? null; }
    const kin = this.from ? 1 - ss(0, c.ease, t - c.wait * 0.4) : 0;
    if (this.from && t - c.wait * 0.4 < c.ease * 2.2) { const H = r.hips.getWorldPosition(V()).lerp(van.localToWorld(this.from.h.clone()), kin); const slow = 1 - ss(0, c.ease * 2.2, t - c.wait * 0.4); all.forEach((b, i) => b.quaternion.slerp(this.from.q[i], b === r.head || b === r.neck ? slow : kin)); o.root.updateMatrixWorld(true); o.root.position.add(H.sub(r.hips.getWorldPosition(_h))); }
    o.root.updateMatrixWorld(true); this.grips(t);
    if (plain) { all.forEach((b, i) => b.quaternion.slerp(plain.q[i], out)); o.root.position.lerp(plain.p, out); r.hips.position.lerp(plain.h, out); }
    o.root.updateMatrixWorld(true); if (t >= dur) { this.done = true; return false; } return true;
  }
  /** The hands on the door, the seat, the frame (GRIPS). */
  grips(t) {
    const { o, van } = this, Rq = o.root.getWorldQuaternion(Q()), rel = (this.rel ??= new Map());
    for (const S of ['Left', 'Right']) for (const h of GRIPS[this.kind === 'side' && this.shift0 ? 'other' : this.kind][S]) {
      const k = t < h.t[0] ? cubic(clamp(1 - (h.t[0] - t) / h.in, 0, 1)) : 1 - smooth(clamp((t - h.t[1]) / h.off, 0, 1)); if (k < 0.002) { rel.delete(h); continue; } if (h.stay && !this.last?.hands) continue;
      const sh = (S === 'Left' ? o.rig.lArm : o.rig.rArm).getWorldPosition(V()); let p, f, n;
      if (h.stay) [p, f, n] = this.last.hands[S].map((v) => v.clone()); else [p, f, n] = this.at([0, 0, ...h.p, ...h.f, ...h.n, h.door]);
      if (h.to) p.y += h.to * smooth(clamp((t - h.t[0]) / (h.t[1] - h.t[0]), 0, 1)); van.localToWorld(p); f.applyQuaternion(van.quaternion); n.applyQuaternion(van.quaternion);
      if (t > h.t[1]) {          // let go: from there on the hand goes along with him
        const m = rel.get(h); if (m) { p.copy(m[0]).applyQuaternion(Rq).add(sh); f.copy(m[1]).applyQuaternion(Rq); n.copy(m[2]).applyQuaternion(Rq); } else { const I = Rq.clone().invert(); rel.set(h, [p.clone().sub(sh).applyQuaternion(I), f.clone().applyQuaternion(I), n.clone().applyQuaternion(I)]); }
      }
      const F = V(Math.sin(this.yaw), 0, Math.cos(this.yaw)), out = V(F.z, 0, -F.x).multiplyScalar(S === 'Left' ? 1 : -1), hint = V(0, -0.7, 0).addScaledVector(out, 0.4).addScaledVector(F, -0.35);
      const l = gripArm(o, S, { p, f, palm: n, h: o.handLen[S] * 0.85, off: 0.025, hint, k, lim: 0.6 }); if (l > 0.02) o.fold(S, h.fist * l);
    }
  }
  /** The pose his bones are in, to start from (the driver's hands on the wheel). */
  keep() { const l = []; this.o.model.traverse((b) => b.isBone && l.push(b)); this.last = { q: l.map((b) => b.quaternion.clone()), h: this.van.worldToLocal(this.o.rig.hips.getWorldPosition(V())), hands: Object.fromEntries(['Left', 'Right'].map((S) => { const h = S === 'Left' ? this.o.rig.lHand : this.o.rig.rHand, q = h.getWorldQuaternion(Q()), f = V(0, 1, 0).applyQuaternion(q), n = this.o.palm[S].clone().applyQuaternion(q), I = this.van.quaternion.clone().invert(); return [S, [this.van.worldToLocal(h.getWorldPosition(V()).addScaledVector(f, this.o.handLen[S] * 0.85).addScaledVector(n, 0.025)), f.applyQuaternion(I), n.applyQuaternion(I)]]; })) }; }
}
