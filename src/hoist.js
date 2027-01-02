// Leopoldovská vzbura: a cuffed man is got up off the floor. He does not rise by himself: the policeman kneels at his right side, takes him under the
// upper arm and by the cuffs, and pulls twice: first the chest and the knees, a breath, then up on the feet. The man's own motion (GetUp / CowerUp) runs
// only as far as the hands have him, and the shoulders and the eyes of the policeman go up with the same pull. Then he steps behind him and the right
// hand goes over to the shoulder: from there he leads him (chodby_relay.js).
import { THREE, clamp, smooth, lerp } from './core.js';
import { grips } from './hold_man.js';
import { shellOf } from './body_shell.js';
import { forearmTo } from './chodby_view.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), ph = (t, a, b) => clamp((t - a) / (b - a), 0, 1), cubic = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (2 - 2 * k) ** 3 / 2);
/** A smooth way through [[t, v] …], never back and without a corner (the man's own clip is not even: his hips go up half a metre in a tenth of it). */
export function along(K, t) {
  const n = K.length - 1; if (t <= K[0][0]) return K[0][1]; if (t >= K[n][0]) return K[n][1]; let i = 0; while (t > K[i + 1][0]) i++;
  const sl = (j) => (K[j + 1][1] - K[j][1]) / (K[j + 1][0] - K[j][0]), m = (j) => { if (j === 0 || j === n) return 0; const a = sl(j - 1), b = sl(j); return a * b <= 0 ? 0 : 2 * a * b / (a + b); }, h = K[i + 1][0] - K[i][0], x = (t - K[i][0]) / h, x2 = x * x, x3 = x2 * x;
  return (2 * x3 - 3 * x2 + 1) * K[i][1] + (x3 - 2 * x2 + x) * h * m(i) + (3 * x2 - 2 * x3) * K[i + 1][1] + (x3 - x2) * h * m(i + 1);
}
/* how far GetUp has gone while he is pulled up: on his knees, a breath, the weight over the foot, up. Even by everything that moves (hips, shoulder, the turn of the trunk): by the height
   of the hips alone his trunk rolled 60° in a fifth of a second */
const UP1 = [[0, 0], [0.196, 0.117], [0.328, 0.184], [0.444, 0.252], [0.556, 0.301], [0.672, 0.352], [0.804, 0.396], [1, 0.47]], UP2 = [[0, 0.5], [0.196, 0.55], [0.328, 0.608], [0.444, 0.664], [0.556, 0.704], [0.672, 0.744], [0.804, 0.808], [1, 0.94]];
const UPC = [[0, 0], [0.182, 0.305], [0.3, 0.401], [0.403, 0.46], [0.5, 0.519], [0.597, 0.591], [0.7, 0.666], [0.818, 0.757], [1, 0.94]];          // the same of CowerUp, in one pull
/* seconds: down to him · first pull · breath · second pull · behind him */
const T = { GetUp: [0.8, 1.4, 0.2, 1.45, 0.7], CowerUp: [0.6, 0, 0, 1.75, 0.75] }, SIDE = [[0.56, 0.1], [0.52, -0.12], [0.5, 0.34], [0.42, 0.1]];

/** Under his right arm: the palm on the front of the upper arm, the fingers through between the arm and the ribs. mem keeps the place: the hand does not slide on him. */
function underArm(m, mem, body, dt) {
  const a = m.p.yaw, F = V(Math.sin(a), 0, Math.cos(a)), R = V(-F.z, 0, F.x), sh = shellOf(m.p.root).fresh(), b = (n) => m.p.model.getObjectByName('mixamorig' + n).getWorldPosition(V());
  if (mem.a === undefined) {          // which side of the sleeve looks away from his back and a little out
    const up = b('Neck').sub(b('Hips')).normalize(), rr = b('RightArm').sub(b('LeftArm')); rr.addScaledVector(up, -rr.dot(up)).normalize(); const front = V().crossVectors(up, rr).normalize().multiplyScalar(-1); if (front.dot(V(0, -1, 0)) < 0 && Math.abs(up.y) < 0.6) front.negate();
    const want = front.multiplyScalar(0.8).addScaledVector(rr, 0.45); let best = -9; for (let i = 0; i < 16; i++) { const q = i / 16 * Math.PI * 2, d = sh.at('armR', 0.3, q).n.dot(want); if (d > best) { best = d; mem.a = q; } }
  }
  {          // as he comes up the hand goes a little round the sleeve, so that the palm lies along the forearm and the wrist stays straight
    const p0 = sh.at('armR', 0.3, mem.a).p, d = forearmTo('Right', p0.addScaledVector(mem.f || V(), -0.09), body); mem.a0 ??= mem.a; let best = mem.a0, c = 9; for (let i = -6; i <= 6; i++) { const q = mem.a0 + i * 0.22, e = Math.abs(sh.at('armR', 0.3, q).n.dot(d)) + 0.045 * Math.abs(i); if (e < c) { c = e; best = q; } } mem.a += (best - mem.a) * (1 - Math.exp(-7 * dt));
  }
  // the fingers go on from where the forearm comes, and only as much inwards as a wrist gives
  const q = sh.at('armR', 0.3, mem.a), in_ = b('LeftArm').sub(b('RightArm')).normalize(), d = forearmTo('Right', q.p.clone().addScaledVector(mem.f || in_, -0.09).addScaledVector(q.n, 0.03), body), d0 = d.clone(), f = d.multiplyScalar(0.8).addScaledVector(in_, 0.35); f.addScaledVector(q.n, -f.dot(q.n)).normalize(); mem.f = f.clone(); void R; return { shell: sh, p: q.p, n: q.n, f, ax: V().crossVectors(f, q.n).normalize(), d: d0 };
}
/** The other palm on his back between the shoulder blades, the fingers on from where the forearm comes. From the side a fist round the chain would break the wrist:
    that hand goes over to the cuffs only when he steps behind him. */
function onBack(m, mem, body, dt) {
  const sh = shellOf(m.p.root).fresh(), way = (q) => forearmTo('Left', q.p.clone().addScaledVector(mem.g || V(), -0.09).addScaledVector(q.n, 0.04), body);
  {          // where on his back the palm lies along the forearm; it moves there slowly, he feels it slide a little as he comes up
    let c = 9, bt = 0.72, ba = 0.35; for (const t of [0.55, 0.64, 0.73, 0.82]) for (const a of [-0.3, 0, 0.3, 0.6, 0.9]) { const q = sh.at('torso', t, a), e = Math.abs(q.n.dot(way(q))) + 0.25 * Math.abs(t - 0.7) + 0.06 * Math.abs(a - 0.35); if (e < c) { c = e; bt = t; ba = a; } } const k = mem.bt === undefined ? 1 : 1 - Math.exp(-3 * dt); mem.bt = lerp(mem.bt ?? bt, bt, k); mem.ba = lerp(mem.ba ?? ba, ba, k);
  }
  const q = sh.at('torso', mem.bt, mem.ba), d = way(q), f = d.clone().addScaledVector(q.n, -d.dot(q.n)); if (f.lengthSq() < 0.04 && mem.g) f.copy(mem.g); f.normalize(); if (mem.g) f.lerp(mem.g, Math.exp(-9 * dt)); f.addScaledVector(q.n, -f.dot(q.n)).normalize(); mem.g = f.clone();
  return { shell: sh, p: q.p, n: q.n, f, ax: V().crossVectors(f, q.n).normalize(), d, flat: true };
}
/** The fist round the chain of the cuffs from his side: a chain is short and loose, it turns with the fist, so the hand goes on from the forearm; only into his back it cannot go. */
function onChain(m, mem, C, body, dt) {
  const b = (n) => m.p.model.getObjectByName('mixamorig' + n).getWorldPosition(V()), up = b('Neck').sub(b('Hips')).normalize(), rr = b('RightArm').sub(b('LeftArm')); rr.addScaledVector(up, -rr.dot(up)).normalize(); const back = V().crossVectors(up, rr).normalize();
  const d = forearmTo('Left', C.p.clone().addScaledVector(mem.cf || C.f, -0.09), body), dn = -d.dot(back), f = d.clone().addScaledVector(back, dn); if (f.lengthSq() < 0.02) f.copy(mem.cf || C.f); f.normalize().multiplyScalar(Math.sqrt(1 - Math.min(0.75, Math.max(0, dn)) ** 2)).addScaledVector(back, -Math.min(0.75, Math.max(-0.4, dn))).normalize();
  if (mem.cf) f.lerp(mem.cf, Math.exp(-10 * dt)).normalize(); mem.cf = f.clone(); const n = back.clone().addScaledVector(f, -f.dot(back)).normalize(); return { p: C.p, n, f, ax: V().crossVectors(f, n).normalize(), d };
}
const blend = (A, B, k, off, d) => { const n = A.n.clone().lerp(B.n, k).normalize(), f = A.f.clone().lerp(B.f, k).addScaledVector(d, Math.sin(Math.PI * k)); f.addScaledVector(n, -f.dot(n)).normalize(); return { shell: B.shell, p: A.p.clone().lerp(B.p, k).addScaledVector(n, off * Math.sin(Math.PI * k)), n, f, ax: V().crossVectors(f, n).normalize() }; };

/** The same two pulls by a colleague, t seconds from when he has hold of him: → how far the man's GetUp has gone (0 … 1); over at 1. */
export const pulled = (t) => (t < 1.6 ? along(UP1, ph(t, 0, 1.4)) + 0.03 * smooth(ph(t, 1.4, 1.6)) : along(UP2, ph(t, 1.6, 3.05)) + 0.06 * smooth(ph(t, 2.9, 3.3)));

export class Hoist {
  /** P: the player ({ pos, yaw, pitch, … }); free(x, z): can one stand there; done(): he stands and is held. */
  constructor(P, m, clip, { free, done, sound, wait = false }) {
    Object.assign(this, { P, m, clip, done, sound, t: 0, u: 0, mem: {}, over: false }); this.S = T[clip].reduce((a, d) => [...a, a[a.length - 1] + d], [0]); const a = m.p.yaw; this.F = V(Math.sin(a), 0, Math.cos(a)); this.R = V(-this.F.z, 0, this.F.x);
    const at = ([r, f]) => m.pos.clone().addScaledVector(this.R, r).addScaledVector(this.F, f), sd = SIDE.find((s) => { const q = at(s); return free(q.x, q.z); }) || SIDE[3]; this.at = () => at(sd).setY(0); this.spot = this.at(); this.wait = wait;          // wait: he holds on to something: both hands on him, but he does not come up until pull() has got him loose
    const d = P.pos.clone().sub(m.pos), left = d.dot(this.R) < 0; this.from = P.pos.clone(); this.mid = left ? m.pos.clone().addScaledVector(this.F, d.dot(this.F) > 0.45 ? 1.05 : -0.8).addScaledVector(this.R, 0.05) : null; if (left) this.S = this.S.map((s, i) => (i ? s + 0.45 : s));          // (from his other side: round his head or over his legs)
    this.eye = 0.9; this.look = null; P.vel.set(0, 0, 0);
  }
  /** One pull together with the other one, along dir. */
  pull(dir) { this.tug = 0; this.dir = dir.clone(); this.P.shake = Math.max(this.P.shake, 0.35); this.sound?.('two'); }
  /** How far his motion is allowed to go now. */
  gone(t) { const S = this.S; if (this.clip !== 'GetUp') return along(UPC, ph(t, S[3], S[4])); return t < S[3] ? along(UP1, ph(t, S[1], S[2])) + 0.03 * smooth(ph(t, S[2], S[3])) : along(UP2, ph(t, S[3], S[4])); }
  update(dt) {
    const { P, m, S } = this; if (this.wait) { this.t = Math.min(this.t, S[3] - dt); this.spot.lerp(this.at(), 1 - Math.exp(-10 * dt)); } const t = (this.t += dt), p = m.p, k1 = 1 - Math.exp(-6 * dt); if (this.over) return;
    if (!this.on && t >= S[1] - 0.05) { this.on = true; p.play(this.clip, { once: true, fade: 0.3, speed: 0 }); this.sound?.('take'); }
    if (this.on && p.actName === this.clip && p.act) { p.act.paused = false; p.act.timeScale = 0; p.act.time = clamp(this.gone(t) + 0.06 * ph(t, S[4], S[5]), 0, 0.999) * p.act.getClip().duration; }
    for (const [i, n] of [[1, 'one'], [3, 'two']]) if (S[i + 1] > S[i] && t > S[i] + 0.12 && this.said !== n && !(n === 'one' && this.said)) { this.said = n; this.sound?.(n); P.shake = Math.max(P.shake, 0.22); }
    const bone = (n) => p.model.getObjectByName('mixamorig' + n).getWorldPosition(V());
    // where he stands: down at the man's right side, there while he pulls, then round behind him
    const go = cubic(ph(t, 0, S[1])), q = this.mid ? this.from.clone().multiplyScalar((1 - go) ** 2).addScaledVector(this.mid, 2 * go * (1 - go)).addScaledVector(this.spot, go * go) : this.from.clone().lerp(this.spot, go), e = cubic(ph(t, S[4] - 0.15, S[5]));
    if (e > 0) { const d = this.spot.clone().sub(m.pos), a0 = Math.atan2(d.dot(this.F), d.dot(this.R)), a = lerp(a0, Math.atan2(-0.54, 0.2), e), r = lerp(d.length(), 0.576, e); q.copy(m.pos).addScaledVector(this.R, Math.cos(a) * r).addScaledVector(this.F, Math.sin(a) * r); }
    if (this.on) { const s = bone('RightArm'), h = clamp((s.y - 0.6) / 0.6, 0, 1), out = (0.07 * smooth(h) + (this.clip === 'CowerUp' ? 0.13 * smooth(ph(t, S[3], S[3] + 0.5)) : 0)) * (1 - e); q.addScaledVector(this.R, out); }          // (upright he takes more room)
    this.tug = this.tug === undefined || this.tug > 0.7 ? undefined : this.tug + dt; const tg = this.tug === undefined ? 0 : this.tug < 0.14 ? 1 - (1 - this.tug / 0.14) ** 3 : 1 - smooth((this.tug - 0.14) / 0.56); if (tg) q.addScaledVector(this.dir, 0.13 * tg);          // his whole weight thrown back
    P.pos.x = q.x; P.pos.z = q.z; P.vel.set(0, 0, 0);
    // his eyes and shoulders go up with the man's shoulder, not by a clock
    const sh = bone('RightArm'), up = smooth(clamp((sh.y - 0.2) / 1.1, 0, 1)), dip = 0.05 * (Math.sin(Math.PI * ph(t, S[1] - 0.1, S[1] + 0.4)) * (this.clip === 'GetUp' ? 1 : 0) + Math.sin(Math.PI * ph(t, S[3] - 0.15, S[3] + 0.4)));
    this.eye = lerp(0.86, 1.68, this.clip === 'CowerUp' && !this.wait ? Math.max(up, smooth(ph(t, S[3] - 0.05, S[3] + 1.15))) : up) - dip - 0.05 * tg;          // (a curled man comes up head first: the policeman is up before him)
    const c = sh.clone().lerp(m.small(), 0.45); c.y += lerp(0.05, 0.12, up); this.look = this.look ? this.look.lerp(c, k1) : c; const dx = this.look.x - q.x, dz = this.look.z - q.z, ld = Math.hypot(dx, dz) || 1, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), end = p.yaw - Math.PI;
    const chest = Math.atan2(-(m.pos.x - q.x), -(m.pos.z - q.z)), face = chest + wrap(end - chest) * e; P.body = (P.body ?? P.yaw) + wrap(face - (P.body ?? P.yaw)) * (1 - Math.exp(-9 * dt));
    const ty = Math.atan2(-dx, -dz), y = ty + wrap(end - ty) * e, kk = 1 - Math.exp(-(e > 0 ? 12 : 7) * dt); P.yaw += wrap(y - P.yaw) * kk; P.pitch += (lerp(-Math.atan2(this.eye - this.look.y, ld) * 0.9, -0.22, e) - P.pitch) * kk;
    const lean = V(this.look.x - q.x, 0, this.look.z - q.z).normalize().multiplyScalar(0.13 * smooth(ph(t, 0.2, S[1])) * (1 - up)); P.lean = (P.lean || V()).lerp(lean, k1);
    if (t > S[1] - 0.45) this.hands(dt); else P.lead = null; if (m.bind) { m.bind.by = P; m.bind.lift = up; }
    if (t >= S[5]) { this.over = true; this.done(); }
  }
  /** Both hands on him, once he has his pose of this frame. */
  hands(dt = 0) { const { P, m, S, t } = this, g = grips(m), a = underArm(m, this.mem, P.body, dt), k = smooth(ph(t, S[4] - 0.05, S[5] - 0.1)); let C = g.C; if (this.clip === 'CowerUp') { const c = smooth(ph(t, S[4] + 0.2, S[5])); if (c < 1) { const b = onBack(m, this.mem, P.body, dt); C = c <= 0 ? b : { ...blend(b, g.C, c, 0.06, b.d), flat: c < 0.6 }; } } else if (k < 1) { const c = onChain(m, this.mem, g.C, P.body, dt); C = k <= 0 ? c : { ...blend(c, g.C, k, 0, V()), shell: undefined }; } P.lead = { S: k <= 0 ? a : k >= 1 ? g.S : blend(a, g.S, k, 0.05, a.d), C, k: k < 0.5 ? 1 : 0, pole: { Right: [0.4, -1], Left: this.clip === 'GetUp' ? [lerp(1, 0.5, k), lerp(0.5, -1, k)] : [0.5, -1] } }; }          // (from his side the left forearm goes over the man's own arm to the chain, not under it: the elbow is up)
  /** Shot, or dead: he lets go, and the man gets up or stays as he can. */
  drop() { this.over = true; this.P.lead = null; this.P.body = null; const a = this.m.p.act; if (this.on && a) a.timeScale = 1.2; }
}
