// Leopoldovská vzbura: how a policeman holds a cuffed man he leads: one hand on his shoulder, the other on the cuffs, a little lifted. Both
// hands are fixed to the man and never turn on him; the wrists stay almost straight and whatever moves between the two of them is taken up
// by the elbow and the shoulder (he pulls with his arms and his weight, not with his wrists). Used by the player (chodby_view.js) and by
// the others (chodby_crew.js).
import { THREE, clamp, smooth } from './core.js';
import { solveArm, orientHand } from './officer.js';
import { shellOf } from './body_shell.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
/** Where the two hands lie on him now: { S: the right hand on his right shoulder, C: the left one round the chain between the bracelets }, each
    { p: the middle of the palm on the cloth (or of what the fist goes round), n: out of the back of the hand, f: the way the fingers point, ax: along the row
    of the knuckles, his left → right }, all in the world. */
export function grips(m, left = false) {          // left: for one who has him from his left side, the shoulder of that side
  const a = m.p.yaw, F = V(Math.sin(a), 0, Math.cos(a)), R = V(-F.z, 0, F.x), sh = shellOf(m.p.root).fresh(), q = sh.pin(left ? 'shoulderL' : 'shoulderR'), n = q.n.clone().addScaledVector(F, -0.35).normalize();
  const f = F.clone().addScaledVector(R, left ? 0.16 : -0.16); f.addScaledVector(n, -f.dot(n)).normalize();
  const b = m.bind, l0 = b?.lock(0), l1 = b?.lock(1), P = l0 && l1 ? l0.clone().lerp(l1, 0.5).addScaledVector(F, -0.016) : m.small().addScaledVector(F, -0.12), ax = l0 && l1 ? l1.clone().sub(l0).normalize() : R.clone();
  const cf = F.clone().multiplyScalar(0.8).addScaledVector(UP, -0.6); cf.addScaledVector(ax, -cf.dot(ax)).normalize(); const cn = V().crossVectors(ax, cf).normalize();
  return { S: { shell: sh, p: q.p, n, f, ax: V().crossVectors(f, n).normalize() }, C: { p: P, n: cn, f: cf, ax } };
}
/** The two ankles of a man who is dragged by them: { S: his right one for the right hand, C: his left one for the left hand }, as grips(). The palm lies on the outer
    side above the ankle bone, the fingers go round it from above, the thumb over the shin: the heel keeps the hand from slipping off. */
export function ankleGrips(m) {
  const a = m.p.yaw, F = V(Math.sin(a), 0, Math.cos(a)), R = V(-F.z, 0, F.x), g = (s, k) => {
    const knee = m.p.model.getObjectByName('mixamorig' + s + 'Leg').getWorldPosition(V()), ank = m.p.model.getObjectByName('mixamorig' + s + 'Foot').getWorldPosition(V()), ax = knee.clone().sub(ank).normalize(), n = R.clone().multiplyScalar(0.62 * k).addScaledVector(UP, 0.78); n.addScaledVector(ax, -n.dot(ax)).normalize();
    const f = V().crossVectors(n, ax).multiplyScalar(-k); if (f.dot(R) * k > 0) f.negate(); f.multiplyScalar(0.72).addScaledVector(ax, 0.7).normalize(); return { p: ank.addScaledVector(ax, 0.075).addScaledVector(n, 0.05), n, f, ax: V().crossVectors(f, n).normalize() };
  }; return { S: g('Right', 1), C: g('Left', -1) };
}
/** An arm whose wrist stays straight: W the wrist, back = from the fingers up the hand (unit), Sh = where his shoulder is, a, b = upper arm, forearm.
    The elbow goes where the hand's own line has it, as far as `lim` (rad) of bend; the shoulder comes after it by what is missing.
    → { E, S, bend: what the wrist is bent by, slid: how far the shoulder had to come } */
export function straightArm(W, back, Sh, a, b, lim = 0.3, hint = null, much = 0.15) {
  const n = W.clone().sub(Sh), d = clamp(n.length(), 0.05, a + b - 0.002); n.normalize(); const x = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), pole = W.clone().addScaledVector(back, b).sub(Sh); if (hint) pole.normalize().addScaledVector(much > 1 ? poleTo(n, hint) : hint, much); pole.addScaledVector(n, -pole.dot(n)); if (pole.lengthSq() < 1e-6) pole.copy(UP).negate().addScaledVector(n, n.y); pole.normalize();
  const E = Sh.clone().addScaledVector(n, a * x).addScaledVector(pole, a * Math.sqrt(1 - x * x)), dir = E.clone().sub(W).normalize(), ang = dir.angleTo(back); if (ang > lim) dir.copy(back).applyAxisAngle(V().crossVectors(back, dir).normalize(), lim);
  E.copy(W).addScaledVector(dir, b); const to = Sh.clone().sub(E), S = E.clone().addScaledVector(to.normalize(), a); return { E, S, bend: Math.min(ang, lim), slid: S.distanceTo(Sh) };
}
/** A flat hand turned back about its knuckles so that the wrist is bent no more than `lim` against a forearm that comes from the elbow E: the heel of
    the palm leaves the cloth a little instead of the elbow going up in the air. f, n are changed. */
export function easeHand(f, n, W, E, lim) {
  const d = W.clone().sub(E).normalize(), a = f.angleTo(d); if (a <= lim) return a; const ax = V().crossVectors(f, d); if (ax.lengthSq() < 1e-6) return a; ax.normalize(); f.applyAxisAngle(ax, a - lim); n.applyAxisAngle(ax, a - lim); n.addScaledVector(f, -n.dot(f)).normalize(); return lim;
}
/** Which way an elbow points off the line n from shoulder to hand: `hint`, and where that lies along the arm itself, out to the side (no flip there). */
function poleTo(n, hint) { const p = hint.clone().addScaledVector(n, -hint.dot(n)), l = p.length(), s = V(hint.x, 0, hint.z).normalize(); if (l < 0.6) p.addScaledVector(s.addScaledVector(n, -s.dot(n)), (0.6 - l) * 1.5); return p.normalize(); }
/** Where the elbow is with the hand at W and the arm hanging the way arms do: toward `hint`. */
export function elbowOf(W, Sh, a, b, hint) { const n = W.clone().sub(Sh), d = clamp(n.length(), 0.05, a + b - 0.002); n.normalize(); const x = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), p = poleTo(n, hint); return Sh.clone().addScaledVector(n, a * x).addScaledVector(p, a * Math.sqrt(1 - x * x)); }

/** How far a wrist may bend (rad) against the forearm: anything more comes from the elbow and the shoulder. */
export const WRIST = 0.5;
/** An officer's hand goes to a thing and takes hold of it, the way an arm does it: the shoulder and the elbow bring it there with the wrist straight, the hand
    just the forearm's own end; only at the very last does it turn to what it grips, and never bends more than `lim`.
    p: where the middle of the grip is, f: the way the fingers point there, palm: the way the palm faces, h: from the wrist to that middle, off: from the palm's bone to
    the surface, hint: which way the elbow points, k: 0 where the arm was (its own motion) … 1 holding. → how much of the turning of the hand is done (for the fingers) */
/* How far the palm n of a hand along g is turned from "thumb up" for this elbow (rad, − … +): a forearm goes 90° to either side, no further. */
export const turnOf = (S, sh, E, W, g, n) => {
  const u = V().subVectors(E, sh).normalize(), w = V().subVectors(W, E).normalize(), m = S === 'Right' ? V().crossVectors(w, u) : V().crossVectors(u, w), bent = m.length(); if (bent < 0.12) return 0;
  m.addScaledVector(g, -m.dot(g)); if (m.lengthSq() < 1e-4) return 0; m.normalize(); return Math.atan2(V().crossVectors(m, n).dot(g), m.dot(n)) * Math.min(1, bent / 0.35);
};
const TURN = 1.45;
/** How far the elbow goes round the line from the shoulder to the wrist W (from where `hint` has it) so that the forearm can turn the palm to where it should face;
    hand(elbow) → [the way of the fingers, the way of the palm]. It moves there smoothly from one frame to the next. */
export function elbowTurn(o, S, sh, a, b, W, hint, hand, rate = 0.16, N = 5, inner = 14, front = 0) {          // front: how much he minds the elbow going forward of the line from the shoulder to the hand (a man's stays out to the side or back)
  const fw = front ? V(0, 0, 1).applyQuaternion(o.root.getWorldQuaternion(new THREE.Quaternion())) : null;
  const ax = W.clone().sub(sh).normalize(), out = V(1, 0, 0).applyQuaternion(o.root.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(S === 'Right' ? -1 : 1), M = (o.elbows ||= {}); let best = 0, bc = 1e9;
  for (let i = -N; i <= N; i++) {
    const t = i * 0.28, e = elbowOf(W, sh, a, b, hint.clone().applyAxisAngle(ax, t)), [g, n] = hand(e), over = Math.max(0, Math.abs(turnOf(S, sh, e, W, g, n)) - 1.25), into = Math.max(0, -0.05 - e.clone().sub(sh).dot(out)), high = Math.max(0, e.y - sh.y + 0.09);
    const c = over * 3 + Math.abs(t) * 0.55 + into * inner + high * 8 + (fw ? front * Math.max(0, e.clone().addScaledVector(sh, -0.5).addScaledVector(W, -0.5).normalize().dot(fw) - 0.2) : 0) + Math.abs(t - (M[S] ?? 0)) * 0.12; if (c < bc) { bc = c; best = t; }
  }
  return M[S] = (M[S] ?? best) + (best - (M[S] ?? best)) * rate;
}
export function gripArm(o, S, { p, f, palm, h, off = 0.028, hint, k = 1, lim = WRIST, was = null, free = true }) {
  const r = o.rig, A = S === 'Right' ? [r.rArm, r.rFore, r.rHand, r.rA, r.rB] : [r.lArm, r.lFore, r.lHand, r.lA, r.lB]; if (k <= 0.001) return 0;
  was ||= A[2].getWorldPosition(V()); const sh = A[0].getWorldPosition(V()), q0 = A[2].getWorldQuaternion(new THREE.Quaternion()), n0 = o.palm[S].clone().applyQuaternion(q0), last = smooth(clamp((k - 0.62) / 0.38, 0, 1)), pole = sh.clone().add(hint);
  // (it starts from the arm as it is: its elbow, its turn of the sleeve; from the first moment on another elbow the arm jumped)
  const keep = k < 0.3 ? [A[0].quaternion.clone(), A[1].quaternion.clone(), A[2].quaternion.clone()] : null; if (k < 0.6) { const e0 = A[1].getWorldPosition(V()).sub(sh).normalize(); hint = e0.multiplyScalar(hint.length()).lerp(hint, smooth(k / 0.6)); pole.copy(sh).add(hint); }
  let g = f.clone().normalize(), n = palm.clone(); n.addScaledVector(g, -n.dot(g)).normalize(); const W = V(), E = V();
  // a palm the forearm cannot turn to is brought there by the elbow: it goes out or in round the line from the shoulder to the hand, no further than it must
  if (free) {
    const W1 = p.clone().addScaledVector(g, -h).addScaledVector(n, -off), a = elbowTurn(o, S, sh, A[3], A[4], W1, hint, () => [g, n]); if (Math.abs(a) > 0.01) { hint = hint.clone().applyAxisAngle(W1.clone().sub(sh).normalize(), a); pole.copy(sh).add(hint); }
    const e = elbowOf(W1, sh, A[3], A[4], hint), t = turnOf(S, sh, e, W1, g, n); if (Math.abs(t) > TURN) n.applyAxisAngle(g, -(t - Math.sign(t) * TURN));          // what is still left over is given up: the palm does not lie quite flat, but the arm is a man's
  }
  for (let i = 0; i < 6; i++) {          // the hand turned back towards the line of the forearm until the wrist can do it; the grip stays where it is
    W.copy(p).addScaledVector(g, -h).addScaledVector(n, -off); if (k < 1) W.copy(was).lerp(p.clone().addScaledVector(g, -h).addScaledVector(n, -off), k);
    E.copy(elbowOf(W, sh, A[3], A[4], hint)); const d = W.clone().sub(E).normalize(), a = g.angleTo(d); if (a <= lim + 0.01) break; const ax = V().crossVectors(g, d); if (ax.lengthSq() < 1e-8) break; ax.normalize(); const t = (a - lim) * 0.8; g.applyAxisAngle(ax, t); n.applyAxisAngle(ax, t);
  }
  solveArm(A[0], A[1], A[3], A[4], W, pole);
  if (last < 1) {          // on the way there: straight on from the forearm, the palm as it was
    const d = W.clone().sub(A[1].getWorldPosition(V())).normalize(), c0 = V(0, 1, 0).applyQuaternion(q0), m = V(); d.lerp(c0, (1 - smooth(clamp(k * 4, 0, 1))) * 1).normalize(); m.copy(n0).addScaledVector(d, -n0.dot(d)).normalize(); g = d.lerp(g, last).normalize(); n = m.lerp(n, last); n.addScaledVector(g, -n.dot(g)).normalize();
  }
  orientHand(A[2], g, n, o.palm[S]); if (keep) { const w = smooth(k / 0.3); A[0].quaternion.copy(keep[0].slerp(A[0].quaternion, w)); A[1].quaternion.copy(keep[1].slerp(A[1].quaternion, w)); A[2].quaternion.copy(keep[2].slerp(A[2].quaternion, w)); A[0].updateMatrixWorld(true); }
  return last;
}

const _q = new THREE.Quaternion(), FLAT = { f: [0.04, 0.08, 0.05], t: [0, 0, 0] }, ROUND = { f: [0.78, 0.85, 0.5], t: [0.3, 0.4, 0.3] };
/** An officer's fingers (Officer.fingers) bent one by one until they meet what they lie on: dist(q) = how far a point is from it. */
export function fitFingers(o, side, dist, dt = 1) {
  const p = V(), y = V(), memo = (o.fitK ||= {}), e = 1 - Math.exp(-20 * dt); for (const ch of o.fingers) {
    if (ch.side !== side) continue; const th = ch.f === 'Thumb', A = th ? FLAT.t : FLAT.f, B = th ? ROUND.t : ROUND.f, set = (c) => { ch.bones.forEach((b, i) => { b.quaternion.copy(ch.rest[i]).multiply(_q.setFromAxisAngle(ch.axis, A[i] + (B[i] - A[i]) * c)); if (!i && !th) b.quaternion.premultiply(o.closed(ch)); }); ch.bones[0].updateMatrixWorld(true); };
    let r = 1, was = 0; for (let i = 0; i <= 5; i++) { set(i / 5); const L = ch.bones.length, last = ch.bones[L - 1]; let d = 9; for (let j = 1; j < L; j++) d = Math.min(d, dist(ch.bones[j].getWorldPosition(p)) - 0.01); last.getWorldPosition(p); y.set(0, 1, 0).transformDirection(last.matrixWorld); d = Math.min(d, dist(p.addScaledVector(y, 0.02)) - 0.009); if (d < 0) { r = i ? (i - 1 + was / (was - d || 1)) / 5 : 0; break; } was = d; }
    const k = side + ch.f, m = memo[k] ?? r; set((memo[k] = m + (r - m) * e));
  }
}
/** How far his palm has to be lifted along n so that nothing of it is under the cloth (W: the wrist, f: the way of the fingers, len: wrist to knuckles).
    First the hand is tipped the way the cloth slopes under the fingers (f, n are changed, by `tip` at most), then it is raised. */
const PALM = [[0.3, -0.022], [0.3, 0.022], [0.95, -0.035], [0.95, 0.03]], TIPS = [[1.45, -0.03], [1.55, 0], [1.4, 0.028]];
export function palmUp(dist, W, f, n, len, tip = 0) {
  const ax = V().crossVectors(f, n), p = V(), lo = (L, up, sink = 0.024) => { let d = 9; for (const [a, b] of L) d = Math.min(d, dist(p.copy(W).addScaledVector(f, len * a).addScaledVector(ax, b).addScaledVector(n, up - sink))); return d; };
  for (let i = 0; i < 3 && tip > 1e-3; i++) { const d = lo(TIPS, 0, 0.012); if (d >= 0) break; const a = Math.min(tip, -d / (len * 1.5)); tip -= a; f.applyAxisAngle(ax, a); n.applyAxisAngle(ax, a); }
  let up = 0; for (let i = 0; i < 3; i++) up -= Math.min(0, lo(PALM, up), lo(TIPS, up, 0.006)); return up;
}
