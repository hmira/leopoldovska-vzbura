// Leopoldovská vzbura — the player's own arms when they work: a blow with the pick, a throw, hands on a man's wrists. Everything in camera space. Nothing here is a typed-in
// wrist: a hand on a handle, on a ring or on a wrist is found by the rule for arms (hand_rules.js reachRod), a free hand is carried by its forearm and only flexes as a man's does.
import * as THREE from 'three';
import { reachRod, lawHand } from './hand_rules.js';
import { UPPER, FORE } from './strecha_arms.js';
import { POINT } from './pick_swing.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k, sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const SG = { Left: 1, Right: -1 };

/** A glove round a rod. P: where the rod goes through the fist, rod: its way toward the thumb, Sh: the shoulder, was: what it answered the last time.
 *  → { pos, q, grip, arm: { S, E }, pole, strain, gave } */
export function rodHand(arms, S, grip, P, rod, Sh, pole, was = null, keep = 0.8) {
  const I = arms.H[S][grip], r = reachRod({ S: Sh, La: UPPER, Lb: FORE, sg: SG[S], P, rod, along: I.C.dot(I.F), out: -I.C.dot(I.D), pole, prev: was?.pole ? was : null, keep });
  return { ...glove(arms, S, grip, P, r.h, r.n), arm: { S: Sh.clone(), E: r.E }, pole: r.pole, strain: r.strain, gave: r.gave };
}
/** the glove whose fingers go along h and whose palm looks along n, its grip's middle in P */
function glove(arms, S, grip, P, h, n) { const thumb = V().crossVectors(n, h).multiplyScalar(SG[S]), g = arms.hold(S, { p: P, ax: thumb.multiplyScalar(S === 'Right' ? -1 : 1), f: h, u: n.clone().negate(), grip }); return { pos: g.pos, q: g.q, grip }; }

/* ── the pick ── */
const SH = { Right: V(0.19, -0.23, 0.05), Left: V(-0.19, -0.23, 0.05) }, unit = (...a) => V(...a).normalize();
const frame = (t, z) => { const y = t.clone().normalize(), c = z.clone().addScaledVector(y, -z.dot(y)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(y, c), y, c)); };
// a: the lower fist (the left one, 10 cm from the butt), q: how the pick lies, b: the upper fist's place on the handle
const REST = { a: V(-0.1, -0.5, -0.5), q: frame(unit(0.55, 0.8, -0.2), V(-0.25, 0, -1)), b: 0.42 }, TOP = { a: V(0.02, -0.13, -0.4), q: frame(unit(0.5, 0.55, 0.67), V(0, 0.75, -0.65)), b: 0.5 }, HIT = { q: frame(unit(-0.15, 0.85, -0.5), V(0, -0.4, -1)), b: 0.29 };
export const PICK = { up: 0.4, go: 0.47, hit: 0.58, free: 0.7 };          // the stroke, 0…1: up over the shoulder, off, in, rocked loose
/** s: −1 at rest, 0…1 in the stroke; deep: how far ahead the wall is; off: the sway of his walk → { pos, q (of the pick), right, left } */
export function pickPose(arms, s, deep, off, mem) {
  const H = HIT, D = clamp(deep, 0.84, 1.06), t = V(0, 1, 0).applyQuaternion(H.q), z = V(0, 0, 1).applyQuaternion(H.q); H.a = V(0, -0.01, -D).addScaledVector(t, 0.1 - POINT.y).addScaledVector(z, 0.025 - POINT.z);
  let A = REST, B = REST, k = 0, arc = 0, shock = 0; if (s >= 0) {
    if (s < PICK.up) { A = REST; B = TOP; k = sm(s / PICK.up); arc = 0.5; } else if (s < PICK.go) { A = B = TOP; } else if (s < PICK.hit) { A = TOP; B = H; k = ((s - PICK.go) / (PICK.hit - PICK.go)) ** 1.9; arc = 1; }
    else if (s < PICK.free) { A = B = H; const u = s - PICK.hit; shock = Math.exp(-u * 26) * Math.cos(u * 75); } else { A = H; B = REST; k = sm((s - PICK.free) / (1 - PICK.free)); arc = 0.35; }
  }
  const a = A.a.clone().lerp(B.a, k).add(V(0, 0.07, -0.09).multiplyScalar(arc * Math.sin(Math.PI * k))).add(off), q = A.q.clone().slerp(B.q, k), slide = A === TOP && B === H ? Math.min(1, k * 1.5) : k, up = lerp(A.b, B.b, slide), y = V();
  if (s >= PICK.up && s < PICK.go) { const u = Math.sin((s - PICK.up) / (PICK.go - PICK.up) * Math.PI); q.premultiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.1 * u)); }          // (at the top it hangs on for a moment and sinks a little further back)
  if (shock) { q.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -0.045 * shock)); a.y += 0.008 * shock; } if (s >= PICK.free - 0.05 && s < PICK.free + 0.1) q.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.07 * Math.sin((s - PICK.free + 0.05) / 0.15 * Math.PI)));
  y.set(0, 1, 0).applyQuaternion(q); const turn = s < 0 ? 0 : A === REST ? k : B === H ? 1 - 1.6 * k : B === REST ? -0.6 * (1 - k) : A === TOP ? 1 : -0.6, sh = { Right: SH.Right.clone().add(V(0.01, 0.03, 0.05).multiplyScalar(turn)), Left: SH.Left.clone().add(V(0.05, 0.02, -0.07).multiplyScalar(Math.max(turn, -0.3))) };          // (the shoulders go with it: the left one forward at the top, the right one in the blow)
  const b = a.clone().addScaledVector(y, up - 0.1); for (let i = 0; i < 4; i++) for (const [p, S] of [[b, 'Right'], [a, 'Left']]) { const d = p.distanceTo(sh[S]) - (UPPER + FORE + 0.05); if (d > 0) { const m = sh[S].clone().sub(p).normalize().multiplyScalar(d); a.add(m); b.add(m); } }          // (nothing is farther than his arms: the whole tool comes nearer, not the hand off it)
  const right = mem.R = rodHand(arms, 'Right', 'haft', b, y, sh.Right, V(0.8, -0.75, 0.1), mem.R), left = mem.L = rodHand(arms, 'Left', 'haft', a, y, sh.Left, V(-0.7, -0.8, 0.1), mem.L);
  return { pos: a.clone().addScaledVector(y, -0.1), q, right, left };
}

/* ── the throw: lifted before the chest, the ring out, back past the ear, the elbow first, then the whip of the forearm, let go before the face, and the arm runs out across the body ── */
// [moment, shoulder, wrist, the way the elbow looks, the way the palm looks, the wrist: + bent back − to the palm, how closed the fingers are]
const ARM = [
  [0, [-0.19, -0.23, 0.05], [-0.25, -0.66, -0.16], [-0.5, -0.5, 0.7], [1, 0, 0.1], 0, 1],
  [0.2, [-0.18, -0.23, 0.02], [-0.17, -0.34, -0.37], [-0.6, -1, 0.2], [1, 0, 0.25], 0.15, 1],
  [0.3, [-0.18, -0.22, 0], [-0.13, -0.235, -0.4], [-0.6, -1, 0.15], [1, -0.05, 0.3], 0.2, 1],
  [0.45, [-0.18, -0.22, 0], [-0.15, -0.225, -0.385], [-0.6, -1, 0.15], [1, -0.05, 0.25], 0.2, 1],
  [0.6, [-0.23, -0.17, 0.11], [-0.36, 0.06, 0.04], [-1, 0.1, -0.35], [0.45, 0.35, -0.85], 0.5, 1],
  [0.655, [-0.19, -0.16, 0], [-0.3, 0.14, -0.2], [-0.8, 0.05, -0.8], [0.25, 0.15, -1], 0.6, 1],
  [0.7, [-0.13, -0.17, -0.09], [-0.2, 0.08, -0.52], [-0.9, -0.2, 0], [0.15, -0.5, -0.85], 0, 0.6],
  [0.76, [-0.11, -0.19, -0.11], [-0.07, -0.12, -0.6], [-1, -0.1, 0.1], [0.15, -0.95, -0.3], -0.45, 0.25],
  [0.88, [-0.13, -0.22, -0.06], [0.06, -0.42, -0.45], [-1, -0.2, 0.2], [0, -0.75, 0.65], -0.3, 0.3],
  [1.1, [-0.19, -0.23, 0.05], [-0.16, -0.78, -0.22], [-0.6, -0.6, 0.5], [0.8, -0.3, 0.5], 0, 0.4],
];
const flat = ARM.map((k) => k.slice(1).flat());
/** through the keys without a corner in any of them (a monotone cubic: it never runs past a key) */
function between(t) {
  let i = 0; while (i < ARM.length - 2 && t > ARM[i + 1][0]) i++; const x = (j) => ARM[clamp(j, 0, ARM.length - 1)][0], h = x(i + 1) - x(i), u = clamp((t - x(i)) / h, 0, 1), d = (j, n) => (flat[j + 1][n] - flat[j][n]) / (x(j + 1) - x(j)), m = (j, n) => { if (j <= 0 || j >= ARM.length - 1) return 0; const a = d(j - 1, n), b = d(j, n); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
  return flat[i].map((a, n) => { const b = flat[i + 1][n], u2 = u * u, u3 = u2 * u; return a * (2 * u3 - 3 * u2 + 1) + m(i, n) * h * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + m(i + 1, n) * h * (u3 - u2); });
}
export const THROW = { end: 1.1, hold: 0.45, release: 0.7, pin: 0.33, out: 0.42 };
/** the left arm at the moment t → { hand: { pos, q, grip, arm }, mid: the middle of the fist, close } */
export function throwArm(arms, t) {
  const k = between(t), S = V(...k.slice(0, 3)), W = V(...k.slice(3, 6)), pole = V(...k.slice(6, 9)), n = V(...k.slice(9, 12)), flex = k[12], I = arms.H.Left.can;
  const d = W.clone().sub(S), L = Math.min(d.length(), (UPPER + FORE) * 0.985); d.normalize(); W.copy(S).addScaledVector(d, L); const c = (UPPER * UPPER + L * L - FORE * FORE) / (2 * UPPER * L), E = S.clone().addScaledVector(d, UPPER * c).addScaledVector(pole.addScaledVector(d, -pole.dot(d)).normalize(), UPPER * Math.sqrt(Math.max(0, 1 - c * c)));
  const u = E.clone().sub(S).normalize(), f = W.clone().sub(E).normalize(); n.addScaledVector(f, -n.dot(f)).normalize(); const h = f.clone().multiplyScalar(Math.cos(flex)).addScaledVector(n, -Math.sin(flex)), m = n.clone().multiplyScalar(Math.cos(flex)).addScaledVector(f, Math.sin(flex)); lawHand(u, f, h, m, 1);
  const mid = W.clone().addScaledVector(h, I.C.dot(I.F)).addScaledVector(m, -I.C.dot(I.D)); return { hand: { ...glove(arms, 'Left', 'can', mid, h, m), arm: { S, E } }, mid, close: k[13] };
}
/** The right hand on the ring: it comes across, hooks a finger in, pulls it out to its own side and goes back. → { w: how much of it is there, P: the fist's middle } */
export function pinHand(t, ring) { const go = sm((t - 0.13) / 0.15), pull = sm((t - THROW.pin) / (THROW.out - THROW.pin)), back = sm((t - THROW.out) / 0.15); return { w: go * (1 - back), P: ring.clone().add(V(0.13, -0.03, 0.05).multiplyScalar(pull)) }; }

/* ── hands on a man's wrists ── */
const HOME = { Right: V(0.17, -0.22, -0.48), Left: V(-0.17, -0.22, -0.48) }, THUMB = { Right: V(-1, 0.15, 0.1).normalize(), Left: V(1, 0.15, 0.1).normalize() };
/** Where a hand goes for a ring on a wrist. to, rod: the place and the line it closes round; out: away from the man's back; w: 0 waiting before his own chest … 1 there; m: its memory (one object per cuffing); Sh: both shoulders */
export function wristHands(arms, L, R, out, Sh, m, dt) {
  const P = {}, N = {}; for (const [S, h] of [['Left', L], ['Right', R]]) {
    const g = m[S] ||= { w: 0 }; P[S] = HOME[S].clone().lerp(h.to, h.w);
    if (!g.sg || h.w < 0.04) { const d = h.to.clone().sub(Sh[S]); g.sg = V().crossVectors(d, h.rod).multiplyScalar(SG[S]).dot(out) < 0 ? 1 : -1; }          // (the palm comes down on him; which way round is settled before the hand leaves)
    N[S] = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(THUMB[S], h.rod.clone().multiplyScalar(g.sg).normalize()), h.w);
    N[S] = THUMB[S].clone().applyQuaternion(N[S]);
  }
  // his right hand is always to the right of his left one
  const gap = P.Right.x - P.Left.x - 0.075; if (gap < 0) { P.Right.x -= gap / 2; P.Left.x += gap / 2; }
  const r = {}; for (const S of ['Left', 'Right']) {          // no hand is anywhere at once
    const g = m[S]; if (g.P) { const d = P[S].clone().sub(g.P), l = d.length(), top = 2.6 * dt; if (l > top) P[S].copy(g.P).addScaledVector(d, top / l); const a = g.N.angleTo(N[S]), b = 9 * dt; if (a > b) N[S] = g.N.clone().applyAxisAngle(V().crossVectors(g.N, N[S]).normalize(), b); } g.P = P[S]; g.N = N[S];
    // (looking down he would see into his own shoulders: they stay behind his eyes and come forward only as far as the reach needs)
    const sh = Sh[S].clone(); sh.z = Math.max(sh.z, 0.03); const d = P[S].clone().sub(sh), far = d.length() - (UPPER + FORE) * 0.97; if (far > 0) sh.addScaledVector(d.normalize(), far);
    r[S] = g.hand = rodHand(arms, S, 'grip', P[S], N[S], sh, V(S === 'Right' ? 0.75 : -0.75, -0.7, 0.1), g.hand, 12);
  } return r;
}
/** The last word on both gloves while they let go of one thing and go for another: no faster than hands go */
export function unhurried(h, was, dt, top = 3.4, turn = 13) {
  if (!was) return h; const d = h.pos.clone().sub(was.pos), l = d.length(), a = was.q.angleTo(h.q), k = Math.min(1, l > 0 ? top * dt / l : 1), j = Math.min(1, a > 0 ? turn * dt / a : 1); if (k >= 1 && j >= 1) return h;
  return { ...h, pos: was.pos.clone().addScaledVector(d, k), q: was.q.clone().slerp(h.q, j) };
}
