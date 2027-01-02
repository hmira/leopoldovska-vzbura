// Leopoldovská vzbura — Kapitola 7: a man on the floor gives his hands behind his back and is cuffed. No clip has it, so the
// arms are set from the skeleton's own rest pose every frame: the elbow bends only the way an elbow bends, the hand's turn is shared
// between the forearm and the wrist, and the way there leads round the side of the body, one arm after the other. The fingers move by
// Handcraft's clips (src/hand_moves.js).
import { THREE, scene, clamp, smooth } from './core.js';
import { V, M } from './chodby_build.js';
import { sfx } from './audio.js';
import { fingersAt, DIGITS } from './hand_moves.js';

const ringGeo = new THREE.TorusGeometry(0.0415, 0.0042, 8, 32), boxGeo = new THREE.BoxGeometry(0.018, 0.024, 0.014), linkGeo = new THREE.TorusGeometry(0.0075, 0.0022, 6, 12), steel = () => (steel.m = steel.m || Object.assign(M.mirror.clone(), { name: 'steel', roughness: 0.28 }));
/** One bracelet: the ring lies round its own z axis, the lock at −y. */
export function bracelet() { const g = new THREE.Group(), r = new THREE.Mesh(ringGeo, steel()), b = new THREE.Mesh(boxGeo, steel()); b.position.y = -0.045; g.add(r, b); g.traverse((m) => { m.castShadow = !!m.isMesh; m.frustumCulled = false; }); return g; }
export const chain = () => { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(linkGeo, steel()); l.scale.y = 1.35; l.frustumCulled = false; g.add(l); } return g; };
/** Lay the chain's links from a to b. */
export function lay(c, a, b) { const d = b.clone().sub(a), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()), t = new THREE.Quaternion(); c.children.forEach((l, i) => { l.position.copy(a).addScaledVector(d, (i + 0.5) / 4); l.quaternion.copy(q).multiply(t.setFromAxisAngle(V(0, 1, 0), i % 2 ? Math.PI / 2 : 0)); }); }

const basis = (y, h) => { const Y = y.clone().normalize(), H = h.clone().addScaledVector(Y, -h.dot(Y)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(H, Y, V().crossVectors(H, Y))); };
const wq = (o) => o.getWorldQuaternion(new THREE.Quaternion()), at = (o) => o.getWorldPosition(V());
function setWorld(bone, q) { bone.quaternion.copy(wq(bone.parent).invert().multiply(q)); bone.updateMatrixWorld(true); }
/** The turn of q about the (unit) axis a alone, as an angle. */
const twistOf = (q, a) => { const w = 2 * Math.atan2(q.x * a.x + q.y * a.y + q.z * a.z, q.w); return Math.atan2(Math.sin(w), Math.cos(w)); };

const TWIST = 2.35, FROM = [0.5, 0], TAKE = 1.1;          // when each arm (left, right) sets out, and how long it takes
export class Bind {
  /** mode 'back': behind his back, for the cuffs · 'head': both hands on the back of his head while he runs. */
  constructor(person, mode = 'back') { this.mode = mode; this.dir = 1;
    const root = this.root = person.root, B = this.B = person.bones; let mesh = null; root.traverse((o) => { if (o.isSkinnedMesh && (!mesh || o.skeleton.bones.length > mesh.skeleton.bones.length)) mesh = o; });
    const rest = new Map(); mesh.skeleton.bones.forEach((b, i) => { const m = mesh.skeleton.boneInverses[i].clone().invert(), p = V(), q = new THREE.Quaternion(); m.decompose(p, q, V()); rest.set(b.name.replace('mixamorig', ''), { b, p, q }); });
    const R = (n) => rest.get(n), up = R('Neck').p.clone().sub(R('Hips').p), across = R('RightArm').p.clone().sub(R('LeftArm').p), front = V().crossVectors(up, across).normalize();
    this.side = ['Left', 'Right'].map((s, i) => {
      const A = R(s + 'Arm'), F = R(s + 'ForeArm'), H = R(s + 'Hand'), I = R(s + 'HandIndex1'), Mi = R(s + 'HandMiddle1'), P = R(s + 'HandPinky1');
      const ya = F.p.clone().sub(A.p).normalize(), yf = H.p.clone().sub(F.p).normalize(), hinge = V().crossVectors(ya, front).normalize(), f = Mi.p.clone().sub(H.p).normalize(), row = P.p.clone().sub(I.p), palm = V().crossVectors(f, row).normalize(); if (!i) palm.negate();
      // rest orientation of each bone inside the frame its joint is set by
      const loc = (y, h, q) => basis(y, h).invert().multiply(q), o = { A: A.b, F: F.b, H: H.b, i, s: i ? 1 : -1, a: A.p.distanceTo(F.p), qa: loc(ya, hinge, A.q), qf: loc(yf, hinge, F.q), qh: loc(f, palm, H.q), hinge0: basis(yf, hinge), palm0: basis(f, palm), clicked: false };
      // the way every finger joint bends: toward the palm; the thumb toward the root of the little finger
      o.sh = A.b.parent; { const par = R(o.sh.name.replace('mixamorig', '')); o.ra = par.q.clone().invert().multiply(A.q); }
      o.fing = []; for (const d of DIGITS) { const N = d[0].toUpperCase() + d.slice(1); for (let k = 1; k <= 3; k++) { const J = R(`${s}Hand${N}${k}`), next = R(`${s}Hand${N}${k + 1}`) || null; if (!J) { o.fing.push(null); continue; } const y = (next ? next.p.clone().sub(J.p) : J.p.clone().sub(R(`${s}Hand${N}${k - 1}`).p)).normalize(), to = d === 'thumb' ? P.p.clone().addScaledVector(palm, 0.35 * P.p.distanceTo(I.p)).sub(J.p).normalize() : palm, ax = V().crossVectors(y, to).normalize(), iq = J.q.clone().invert(); const par = R(J.b.parent.name.replace('mixamorig', '')); o.fing.push({ b: J.b, r: par ? par.q.clone().invert().multiply(J.q) : J.b.quaternion.clone(), ax: ax.applyQuaternion(iq), sp: palm.clone().multiplyScalar(i ? 1 : -1).applyQuaternion(iq) }); } }
      return o;
    });
    this.lift = this.liftK = 0; this.t = 0; this.seed = Math.random() * 20; this.odd = [Math.random() * 2 - 1, Math.random() * 2 - 1]; this.shake = 0; this.rings = null; this.v = new Array(20);
  }
  /** His arms as they lie now: where the movement starts. */
  begin() { this.from = this.side.map((o) => [o.A.quaternion.clone(), o.F.quaternion.clone(), o.H.quaternion.clone(), o.fing.map((f) => f && f.b.quaternion.clone())]); }
  get home() { return this.t > FROM[0] + TAKE; }
  k(i) { return clamp((this.t - FROM[i]) / TAKE, 0, 1); }
  /** Wrist (world) and the way up the forearm: what whoever cuffs him takes hold of. */
  wrist(i) { const o = this.side[i], p = at(o.H); return { p, up: at(o.F).sub(p).normalize(), k: this.k(i) }; }
  click(i) { const o = this.side[i]; if (o.clicked) return; o.clicked = true; sfx.clack(i ? 1.7 : 1.4, at(o.H)); }
  update(dt) {
    if (!this.from || this.mode === 'head') this.begin(); this.liftK += (this.lift - this.liftK) * (1 - Math.exp(-5 * dt)); this.t = this.dir > 0 ? this.t + dt : Math.min(this.t, FROM[0] + TAKE) - dt * 1.6; if (this.dir < 0 && this.t <= 0) { this.over = true; return; } this.shake = Math.max(0, this.shake - dt); const root = this.root, B = this.B; if (!root.visible) { if (this.rings) for (const r of this.rings) r.visible = false; return; }
    root.updateWorldMatrix(true, true); const hip = at(B.hips), nk = at(B.neck || B.head), up = nk.clone().sub(hip).normalize(), S = this.side.map((o) => at(o.A)), side = S[1].clone().sub(S[0]).normalize(), back = V().crossVectors(side, up); if (back.y < 0 && up.y < 0.35) back.negate(); back.normalize(); const crown = this.mode === 'head' ? at(B.head) : null;
    const len = nk.distanceTo(hip), tug = 0.004 * Math.sin((this.t + this.seed) * 2.3) + (this.shake > 0 ? 0.02 * Math.sin(this.t * 31) * this.shake : 0);
    // on his feet the bound arms hang down, almost straight, the wrists low behind him; only on the floor do they lie up on the small of the back
    const st = crown ? 0 : smooth(clamp((up.y - 0.45) / 0.45, 0, 1)), L2 = (p, q) => p + (q - p) * st, held = st * this.liftK, sway = st * (1 - 0.8 * held) * 0.012 * Math.sin((this.t + this.seed) * 5.1);
    this.side.forEach((o, i) => {
      const s = o.s, t = this.k(i), k = smooth(t), from = this.from[i]; if (t <= 0) { o.A.quaternion.copy(from[0]); o.F.quaternion.copy(from[1]); o.H.quaternion.copy(from[2]); o.A.updateMatrixWorld(true); return; }
      const Sh = S[i], a = at(o.F).distanceTo(Sh), b = at(o.H).distanceTo(at(o.F));
      // where the wrist ends: over the small of the back, the two a hand's breadth apart
      const end = hip.clone().addScaledVector(up, L2(len * 0.24, -0.045 + 0.025 * this.odd[0] + s * 0.014 * this.odd[1] * (1 - held) + 0.085 * held) + sway * s * 0.4).addScaledVector(back, L2(0.15, 0.175 + 0.058 * held) + (i ? 0.012 * (1 - held) : 0)).addScaledVector(side, s * L2(0.074, 0.066 + 0.033 * held) + tug + sway + st * 0.02 * this.odd[1]);
      if (crown) end.copy(crown).addScaledVector(up, 0.06).addScaledVector(back, 0.1).addScaledVector(side, s * 0.115);
      o.A.quaternion.copy(from[0]); o.F.quaternion.copy(from[1]); o.H.quaternion.copy(from[2]); o.A.updateMatrixWorld(true); const E0 = at(o.F), W0 = at(o.H), D0 = W0.clone().sub(Sh), Q0 = wq(o.H), half = Sh.clone().addScaledVector(side, s * (crown ? 0.44 : 0.44 + 0.5 * (1 - st))).addScaledVector(up, crown ? 0.12 : -0.26).addScaledVector(back, crown ? -0.2 : 0.05);
      const W = W0.multiplyScalar((1 - k) ** 2).addScaledVector(half, 2 * k * (1 - k)).addScaledVector(end, k * k); W.y = Math.max(W.y, 0.055);
      const D = W.clone().sub(Sh), d = Math.min(D.length(), (a + b) * 0.992); D.normalize(); const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x)), pole = side.clone().multiplyScalar(s * L2(1, 0.62)).addScaledVector(back, crown ? -0.25 : 0.12 + 1 * k).addScaledVector(up, crown ? 0.1 : -0.1); pole.addScaledVector(D, -pole.dot(D)).normalize();
      // the elbow starts from where it lies and swings over evenly the arm almost straight out to the side on the way, then down along him, and bent only there (it went round like a mill's sail in a fifth of a second)
      { const p0 = E0.sub(Sh); D0.normalize(); p0.addScaledVector(D0, -p0.dot(D0)); if (p0.lengthSq() > 4e-4) { _q.setFromUnitVectors(D0, D); p0.applyQuaternion(_q); p0.addScaledVector(D, -p0.dot(D)).normalize(); const u = smooth(clamp(t / 0.8, 0, 1)); pole.multiplyScalar(u * u).addScaledVector(p0, (1 - u) ** 2).addScaledVector(up, -1.2 * u * (1 - u)).addScaledVector(back, 1.6 * u * (1 - u)); pole.addScaledVector(D, -pole.dot(D)).normalize(); } }
      const E = Sh.clone().addScaledVector(D, x).addScaledVector(pole, h); if (E.y < 0.07) E.y = 0.07;
      const ya = E.clone().sub(Sh).normalize(), yf = W.clone().sub(E).normalize(), hinge = V().crossVectors(ya, yf).normalize();
      // the hand: on over the other wrist and down toward the belt, on its edge, backs together, the palm turned out
      const f = up.clone().multiplyScalar(-0.86).addScaledVector(side, -s * L2(0.2, 0.26)).addScaledVector(back, L2(0, 0.06)).normalize(), n = side.clone().multiplyScalar(s * L2(0.7, 0.42)).addScaledVector(back, L2(0.72, 0.9)); if (crown) { f.copy(side).multiplyScalar(-s).addScaledVector(up, 0.45).addScaledVector(back, 0.15).normalize(); n.copy(back).negate().addScaledVector(side, -s * 0.35); }
      { const g = f.angleTo(yf), lim = crown ? 0.9 : 0.55; if (g > lim) { const x = V().crossVectors(f, yf); if (x.lengthSq() > 1e-8) { x.normalize(); f.applyAxisAngle(x, g - lim); n.applyAxisAngle(x, g - lim); } } }          // no more bend in the wrist than a man's wrist rests in
      const Qh = basis(f, n).multiply(o.qh);
      const e = smooth(clamp(t * 1.25, 0, 1)), w = smooth(clamp(t / 0.22, 0, 1));
      const A = basis(ya, hinge), F0 = basis(yf, hinge);
      // turn of the hand against the forearm as it was made at rest; half of it is the forearm's
      const palmRest = F0.clone().multiply(o.hinge0.clone().invert()).multiply(o.palm0), Q1 = Q0.clone().slerp(Qh, e), rel = Q1.clone().multiply(o.qh.clone().invert()).multiply(palmRest.invert()); let tw = twistOf(rel, yf);
      // the shoulder does not turn as far as the elbow alone would ask (the sleeve would wring): what is left is shared along the arm
      const Aq = A.multiply(o.qa), plain = wq(o.sh).multiply(o.ra), dir = V(0, 1, 0).applyQuaternion(plain); plain.premultiply(new THREE.Quaternion().setFromUnitVectors(dir, ya)); const roll = o.roll = twistOf(Aq.clone().multiply(plain.clone().invert()), ya), rk = 0.55;
      // the whole turn from the upper arm to the hand has an end; half of it is in the forearm, half in the wrist
      { const all = (1 - rk) * roll + tw, over = all - clamp(all, -TWIST, TWIST), c = over * smooth(clamp(t * 2, 0, 1)); tw -= c; Q1.premultiply(new THREE.Quaternion().setFromAxisAngle(yf, -c)); o.tw = tw; o.phi = tw * 0.5 - (1 - rk) * roll * 0.5; }
      const Fq = new THREE.Quaternion().setFromAxisAngle(yf, o.phi).multiply(F0).multiply(o.qf);
      // on the way there the hand comes along behind the forearm, it does not stay the way it lay (the wrist was bent 65–77 degrees for half a second)
      { const fd = V(0, 1, 0).applyQuaternion(_q.copy(Q1).multiply(_r.copy(o.qh).invert())), g = fd.angleTo(yf), lim = crown ? 0.9 : 0.6; if (g > lim) { const x = V().crossVectors(fd, yf); if (x.lengthSq() > 1e-8) Q1.premultiply(_q.setFromAxisAngle(x.normalize(), (g - lim) * smooth(clamp(t * 3, 0, 1)))); } }
      const la = o.A.quaternion.clone(), lf = o.F.quaternion.clone();
      setWorld(o.A, new THREE.Quaternion().setFromAxisAngle(ya, roll * rk).multiply(plain)); o.A.quaternion.copy(la.slerp(o.A.quaternion, w)); o.A.updateMatrixWorld(true); setWorld(o.F, Fq); o.F.quaternion.copy(lf.slerp(o.F.quaternion, w)); o.F.updateMatrixWorld(true); setWorld(o.H, Q1);
      this.fingers(o, e, from[3], st);
    });
    this.steel(back);
  }
  fingers(o, e, from, st = 0) {
    const T = this.t + this.seed + o.i * 1.7, v = this.shake > 0 ? fingersAt('Chill', T * 1.6, true, this.v) : fingersAt('Rest', T, true, this.v);
    o.fing.forEach((f, j) => { if (!f) return; const d = Math.floor(j / 3), k = j % 3, th = d === 4, fl = v[d * 4 + (k ? k + 1 : 0)] * (th ? 0.8 : 1.25) + (th ? 0.12 * st : 0.06 + st * (0.2 + 0.05 * d)); _q.copy(f.r); if (!k) _q.multiply(_r.setFromAxisAngle(f.sp, (th ? 0.35 : 1 - 0.65 * st) * v[d * 4 + 1])); _q.multiply(_r.setFromAxisAngle(f.ax, fl)); f.b.quaternion.copy(from[j]).slerp(_q, e); });
  }
  steel(back) {
    if (!this.side.some((o) => o.clicked)) return; if (!this.rings) { this.rings = [bracelet(), bracelet(), chain()]; for (const r of this.rings) scene.add(r); }
    const P = this.side.map((o) => { const p = at(o.H), up = at(o.F).sub(p).normalize(); return { p: p.addScaledVector(up, -0.012), up }; }), mid = P[0].p.clone().lerp(P[1].p, 0.5).addScaledVector(back, 0.02);
    this.side.forEach((o, i) => { const r = this.rings[i]; r.visible = o.clicked; r.position.copy(P[i].p); const y = P[i].p.clone().sub(mid); y.addScaledVector(P[i].up, -y.dot(P[i].up)); y.normalize(); P[i].lock = P[i].p.clone().addScaledVector(y, -0.056); r.quaternion.copy(basis(y, V().crossVectors(y, P[i].up))); });
    this.locks = P.map((q) => q.lock); const both = this.side.every((o) => o.clicked), c = this.rings[2]; c.visible = both; if (both) lay(c, P[0].lock, P[1].lock);
  }
  /** Where the chain hangs from the bracelet of one wrist. */
  lock(i) { return this.locks?.[i]; }
  hide() { if (this.rings) for (const r of this.rings) r.visible = false; }
  /** The hands go back to what the rest of the body does; `over` once they are there. */
  letGo() { this.dir = -1; }
}
const _q = new THREE.Quaternion(), _r = new THREE.Quaternion();
