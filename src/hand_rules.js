// Leopoldovská vzbura — the one rule for arms and hands, for every man of the game and of the films:
//   1. a joint turns only as far as a man's does (LIMITS): a wrist is never broken, a forearm never wrung;
//   2. an arm never goes through a thing: whoever holds or passes something solid tells its shape (solids), and the elbow finds the way round it;
//   3. fingers close until they touch what they hold, no further and no less (wrap).
// solveReach() finds such an arm, lawful() watches over every skeleton in a scene right before it is drawn, inspect() measures the finished bones, so
// a check does not have to believe the solver. Who puts a hand on something calls solveReach; nobody sets a hand's turn after it.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), D = 180 / Math.PI;
/** rad: the wrist toward the palm, the back of the hand, the little finger, the thumb; the forearm's turn from "thumb up" either way; the elbow */
export const LIMITS = { palm: 1.05, back: 0.95, little: 0.55, thumb: 0.36, turn: 1.5, elbow: 2.55 };
/** m: how thick the arm is in its sleeve [place 0 shoulder … 1 elbow … 2 wrist … 3 knuckles, radius] */
export const FLESH = [[0.55, 0.055], [0.8, 0.055], [1, 0.05], [1.2, 0.05], [1.4, 0.05], [1.6, 0.048], [1.8, 0.045], [1.95, 0.04], [2.3, 0.024], [2.65, 0.02], [3, 0.016]];

/* ── solid things. Each: { o: Object3D, sd(p): metres from its surface in o's own space, minus inside } ── */
export function solidPlate(o, points, z0, z1) {      // an outline in xy, drawn out from z0 to z1
  const n = points.length, P = points.map((p) => [p.x, p.y]);
  return { o, sd(p) { let d = 1e9, s = 1; for (let i = 0, j = n - 1; i < n; j = i++) { const [ax, ay] = P[i], [bx, by] = P[j], ex = bx - ax, ey = by - ay, wx = p.x - ax, wy = p.y - ay, t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1), 0, 1), x = wx - ex * t, y = wy - ey * t; d = Math.min(d, x * x + y * y); const a = p.y >= ay, b = p.y < by, c = ex * wy > ey * wx; if ((a && b && c) || (!a && !b && !c)) s = -s; }
    const f = s * Math.sqrt(d), z = Math.max(p.z - z1, z0 - p.z); return Math.min(Math.max(f, z), 0) + Math.hypot(Math.max(f, 0), Math.max(z, 0)); } };
}
export const solidBox = (o, c, h) => ({ o, sd(p) { const x = Math.abs(p.x - c.x) - h.x, y = Math.abs(p.y - c.y) - h.y, z = Math.abs(p.z - c.z) - h.z; return Math.min(Math.max(x, y, z), 0) + Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)); } });
export const solidRod = (o, a, b, r) => { const e = b.clone().sub(a), l = e.lengthSq(), w = V(); return { o, sd(p) { w.subVectors(p, a); return w.addScaledVector(e, -clamp(w.dot(e) / l, 0, 1)).length() - r; } }; };

/* ── the wrist ── */
const _s = V(), _k = V(), _n0 = V(), _q = Q(), _p = V();
/** f: the way the forearm goes, h: the fingers, n: out of the palm, sg: 1 left, −1 right → [toward the palm +, toward the thumb +] rad */
export function wrist(f, h, n, sg) { _s.crossVectors(n, h).multiplyScalar(sg); const a = f.dot(h); return [Math.atan2(-f.dot(n), a), Math.atan2(-f.dot(_s), Math.max(a, 0.05))]; }
const strain = ([a, b]) => Math.hypot(a / (a > 0 ? LIMITS.palm : LIMITS.back), b / (b > 0 ? LIMITS.thumb : LIMITS.little));      // 1: at the limit
/** the forearm's own turn from "thumb up" (rad, + palm down); u, f: the ways of the upper arm and the forearm; nearly straight arms (sure → 0) turn from the shoulder too */
function turnOf(u, f, n, sg) { _k.crossVectors(u, f); const sure = _k.length(); if (sure < 1e-3) return [0, 0]; _n0.copy(_k).multiplyScalar(sg / sure); return [sg * Math.atan2(_k.crossVectors(_n0, n).dot(f), _n0.dot(n)), clamp((sure - 0.25) / 0.4, 0, 1)]; }
/** a hand bent too far comes back toward its forearm, by the shortest way; → how much it was turned (rad) */
export function clampHand(f, h, n, sg, lim = 1) {
  let all = 0; for (let i = 0; i < 4; i++) { const e = strain(wrist(f, h, n, sg)); if (e <= lim + 0.005) break; const an = h.angleTo(f); _k.crossVectors(h, f); if (_k.lengthSq() < 1e-8) _k.copy(n).cross(h); _k.normalize(); const t = an * (1 - lim / e); _q.setFromAxisAngle(_k, t); h.applyQuaternion(_q); n.applyQuaternion(_q); all += t; } return all;
}

/** Near its end a joint gets stiff: up to EASY nothing changes, past it less and less is given, and the limit itself is never reached */
const EASY = 0.8, soft = (e) => (e <= EASY ? e : EASY + (1 - EASY) * (1 - Math.exp(-(e - EASY) / (1 - EASY))));
/** A hand as a man's joints allow it: the wrist stiff toward its limits, the palm turned no further than a forearm turns it (u: the way of the upper arm, or null). f, h, n as in wrist(); h and n are changed. → rad it was turned */
export function lawHand(u, f, h, n, sg) {
  let all = 0; if (u) { const [t, sure] = turnOf(u, f, n, sg), over = Math.max(0, Math.abs(t) - LIMITS.turn * 1.12) * sure * clamp((Math.PI - Math.abs(t)) / 0.6, 0, 1); if (over > 0.01) { _q.setFromAxisAngle(f, -Math.sign(t) * sg * over); h.applyQuaternion(_q); n.applyQuaternion(_q); all += over; } }
  const e = strain(wrist(f, h, n, sg)); return e > EASY ? all + clampHand(f, h, n, sg, soft(e)) : all;
}

/* ── the arm ── */
const _b0 = V(), _E = V(), _W = V(), _t = V(), _x = V(), _y = V(), _f = V(), _u = V(), _h = V(), _n = V();
const place = (a, S, E, W, h, L, out) => (a <= 1 ? out.lerpVectors(S, E, a) : a <= 2 ? out.lerpVectors(E, W, a - 1) : out.copy(W).addScaledVector(h, (a - 2) * L));
/**
 * An arm that reaches a place the way a man would. All in one space (`space`: that space → the world, for the solids).
 * S shoulder, La, Lb the bones, sg 1 left −1 right; P where the palm's (or the grip's) middle has to be, along/out: that middle from the wrist along the fingers and
 * out of the palm; h, n: how the hand would like to lie; lazy: an arm that is right as it is stays as it is; bar: instead of h a held rod's direction (toward the thumb): the hand turns round it as the forearm comes;
 * pole: where the elbow would like to be; prev: the last answer, keep: how much he minds another elbow than that; solids; body(p, r) → metres inside his own clothes
 * → { E, W, h, n, pole, depth (m inside something), gave (rad the hand gave up), strain }
 */
export function solveReach({ S, La, Lb, sg, P, along = 0.08, out = 0.02, h, n, bar = null, pole, prev = null, keep = 0.8, solids = [], space = null, hand = 0.095, body = null, N = 40, lazy = false }) {
  const M = solids.map((s) => { s.o.updateWorldMatrix(true, false); const m = new THREE.Matrix4().copy(s.o.matrixWorld).invert(); return space ? m.multiply(space) : m; }); let best = null;
  const axis = _t.subVectors(P, S).normalize().clone(), px = pole.clone().addScaledVector(axis, -pole.dot(axis)).normalize(), py = V().crossVectors(axis, px), was = prev ? Math.atan2(prev.pole.dot(py), prev.pole.dot(px)) : null;
  const look = (phi) => {
    _x.copy(px).multiplyScalar(Math.cos(phi)).addScaledVector(py, Math.sin(phi)); _h.copy(h); _n.copy(n); let gave = 0, short = 0;
    for (let i = 0, last = bar ? 9 : 3; i <= last; i++) {
      _W.copy(P).addScaledVector(_h, -along).addScaledVector(_n, -out); _t.subVectors(_W, S); let L = _t.length(); _t.divideScalar(L); const L1 = clamp(L, Math.sqrt(La * La + Lb * Lb + 2 * La * Lb * Math.cos(LIMITS.elbow)), (La + Lb) * 0.992); short = Math.abs(L - L1); L = L1; _W.copy(S).addScaledVector(_t, L);
      const c = (La * La + L * L - Lb * Lb) / (2 * L * La); _y.copy(_x).addScaledVector(_t, -_x.dot(_t)).normalize(); _E.copy(S).addScaledVector(_t, La * c).addScaledVector(_y, La * Math.sqrt(Math.max(0, 1 - c * c))); _f.subVectors(_W, _E).normalize();
      if (bar) {      // (thumb = sg · n×h = bar. Hand and forearm follow each other: half the way each time, or they chase each other round; the last time only the arm is worked out, so what is answered fits together)
        if (i === last) break; _b0.copy(_h); _h.copy(_f).addScaledVector(bar, -_f.dot(bar)).normalize(); _n.crossVectors(_h, bar).multiplyScalar(sg); gave = clampHand(_f, _h, _n, sg, 0.85);
        if (i) { const k = _h.angleTo(_b0); if (k > 1e-3) { _q.setFromAxisAngle(_s.crossVectors(_h, _b0).normalize(), k * 0.5); _h.applyQuaternion(_q); _n.applyQuaternion(_q); } } continue;
      }
      const g = clampHand(_f, _h, _n, sg, 0.92); gave += g; if (g < 0.004) break;
    }
    let deep = 0, sum = 0; for (const [a, r] of FLESH) { place(a, S, _E, _W, _h, hand, _p); let d = 0; for (let k = 0; k < M.length; k++) d = Math.max(d, r - solids[k].sd(_k.copy(_p).applyMatrix4(M[k]))); if (body && a > 0.9) d = Math.max(d, body(_p, r) * 0.7); if (d > 0) { deep = Math.max(deep, d); sum += d; } }
    _u.subVectors(_E, S).normalize(); const st = strain(wrist(_f, _h, _n, sg)), [tw, sure] = turnOf(_u, _f, _n, sg), over = Math.max(0, Math.abs(tw) - LIMITS.turn * 0.8) * sure;
    const cost = sum * 120 + deep * 200 + gave * gave * 9 + st * st * 0.5 + over * over * 14 + (1 - Math.cos(phi)) * 0.45 + (was === null ? 0 : (1 - Math.cos(phi - was)) * keep) + Math.max(0, _u.y - 0.1) * 1.2 + short * 60;
    if (!best || cost < best.cost) best = { cost, phi, E: _E.clone(), W: _W.clone(), h: _h.clone(), n: _n.clone(), pole: _x.clone(), depth: deep, gave, strain: st, short, turn: tw * sure };
  };
  if (lazy) { look(0); if (best.depth < 1e-4 && best.gave < 1e-3 && best.strain < 0.9) return best; }      // (as he would do it anyway: nothing to find)
  for (let i = 0; i < N; i++) look(i / N * 2 * Math.PI); for (let w = Math.PI / N; w > 0.004; w /= 2) { const c = best.phi; look(c - w); look(c + w); }
  return best;
}

/** A fist round a rod (a handle, a bar): the hand goes round it, and lies aslant on it, as the forearm comes; only the elbow is looked for. P: where the rod goes through the fist, rod: its way toward the thumb. */
export const reachRod = ({ S, La, Lb, sg, P, rod, along, out = 0.028, pole, prev = null, keep = 0.8 }) => solveReach({ S, La, Lb, sg, P, along, out, h: P.clone().sub(S).normalize(), n: new THREE.Vector3(0, -1, 0), bar: rod, pole, prev, keep, N: 24 });

/* ── any skeleton of the game: Mixamo names, whatever the prefix ── */
const at = (b, o) => o.setFromMatrixPosition(b.matrixWorld), SEEN = new WeakMap(), ARMS = new WeakMap();
/** the arms of a skeleton: [{ side, sg, up, fore, hand, mid, idx, pin, fingers }] */
export function armsOf(bones) {
  const B = {}; for (const b of bones) B[b.name.replace(/^mixamorig\d*:?/, '')] ??= b;
  return ['Left', 'Right'].map((s) => ({ side: s, sg: s === 'Left' ? 1 : -1, up: B[s + 'Arm'], fore: B[s + 'ForeArm'], hand: B[s + 'Hand'], mid: B[s + 'HandMiddle1'], idx: B[s + 'HandIndex1'], pin: B[s + 'HandPinky1'], fingers: ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].map((f) => [1, 2, 3, 4].map((i) => B[s + 'Hand' + f + i]).filter(Boolean)).filter((f) => f.length > 1) })).filter((a) => a.up && a.fore && a.hand && a.mid && a.idx && a.pin);
}
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V();
/** the ways of a finished arm, from its bones as they stand in the world */
function read(a, o) { at(a.up, _a); at(a.fore, _b); at(a.hand, _c); o.S = _a.clone(); o.E = _b.clone(); o.W = _c.clone(); o.u = _b.clone().sub(_a).normalize(); o.f = _c.clone().sub(_b).normalize(); o.h = at(a.mid, _d).clone().sub(_c).normalize(); const i = at(a.idx, V()).sub(_c), p = at(a.pin, V()).sub(_c); o.n = p.cross(i).multiplyScalar(a.sg); o.n.addScaledVector(o.h, -o.n.dot(o.h)).normalize(); o.L = _c.distanceTo(_d); return o; }
/** measured, not believed: per arm the wrist (degrees to the palm and to the thumb), strain (over 1: no man can), the forearm's turn, the elbow, and cm inside solids for the arm and for the fingers */
export function inspect(arms, solids = []) {
  const M = solids.map((s) => { s.o.updateWorldMatrix(true, false); return new THREE.Matrix4().copy(s.o.matrixWorld).invert(); }), into = (p, r) => { let d = 0; solids.forEach((s, k) => { d = Math.max(d, r - s.sd(_k.copy(p).applyMatrix4(M[k]))); }); return d; };
  return arms.map((a) => { const o = read(a, {}), w = wrist(o.f, o.h, o.n, a.sg), [t, sure] = turnOf(o.u, o.f, o.n, a.sg); let deep = 0, where = 0, fing = 0; for (const [q, r] of FLESH) { const d = into(place(q, o.S, o.E, o.W, o.h, o.L, _p), r); if (d > deep) { deep = d; where = q; } }
    for (const F of a.fingers) for (let i = 1; i < F.length; i++) { at(F[i - 1], _a); at(F[i], _b); for (const k of [0.5, 1]) fing = Math.max(fing, into(_p.lerpVectors(_a, _b, k), 0.0065)); }
    return { side: a.side, palm: w[0] * D, thumb: w[1] * D, strain: strain(w), turn: t * sure * D, elbow: o.u.angleTo(o.f) * D, cm: deep * 100, where, fingers: fing * 100 }; });
}

const frame = (y, x) => { const a = y.clone().normalize(), b = x.clone().addScaledVector(a, -x.dot(a)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(b, a, V().crossVectors(b, a))); };
const face = (b, q) => { b.quaternion.copy(b.parent.getWorldQuaternion(Q()).invert().multiply(q)); b.updateMatrixWorld(true); };
/** An arm made ready for poseArm(): call in the bind pose (T-pose, palms down, an elbow then folds forward, the way the thumbs point) */
export function readyArm(a) {
  const o = read(a, {}), k = V().crossVectors(o.u, V().crossVectors(o.n, o.h).multiplyScalar(a.sg)).normalize(), w = (b) => b.getWorldQuaternion(Q()); a.La = o.S.distanceTo(o.E); a.Lb = o.E.distanceTo(o.W); a.L = o.L; a.curl = curler(a);
  a.q0 = { up: frame(o.u, k).invert().multiply(w(a.up)), fore: frame(o.f, k).invert().multiply(w(a.fore)), hand: frame(o.h, o.n).invert().multiply(w(a.hand)) }; return a;
}
/** The bones set to an answer of solveReach (world space): the elbow folds about its own hinge, the turn of the palm is shared between the sleeve and the wrist */
export function poseArm(a, r) {
  const S = at(a.up, V()), u = r.E.clone().sub(S).normalize(), f = r.W.clone().sub(r.E).normalize(), k = V().crossVectors(u, f).normalize(), n0 = k.clone().multiplyScalar(a.sg), n = r.n.clone().addScaledVector(f, -r.n.dot(f)).normalize(), t = Math.atan2(V().crossVectors(n0, n).dot(f), n0.dot(n));
  face(a.up, frame(u, k).multiply(a.q0.up)); face(a.fore, frame(f, k.clone().applyAxisAngle(f, t * 0.6)).multiply(a.q0.fore)); face(a.hand, frame(r.h, r.n).multiply(a.q0.hand)); return at(a.hand, V());
}

/** Hands that say something: rad per joint, thumb … little finger, the last number the spread toward the thumb. Each finger of `arm` is set from straight. */
export const SIGNS = {
  victory: [[0.55, 0.75, 0.75, 0], [0.02, 0.05, 0.03, 0.17], [0.02, 0.05, 0.03, -0.14], [1.35, 1.6, 0.95, 0], [1.38, 1.5, 0.95, 0]],
  hold: [[0.3, 0.35, 0.2, 0], [0.5, 0.75, 0.4, 0], [0.55, 0.8, 0.4, 0], [0.6, 0.85, 0.45, 0], [0.65, 0.85, 0.45, 0]],
  pinch: [[0.35, 0.3, 0.15, 0], [0.72, 0.9, 0.25, 0], [0.95, 1.1, 0.6, 0], [1.1, 1.25, 0.7, 0], [1.15, 1.25, 0.75, 0]],
};
export function sign(arm, name) { arm.fingers.forEach((F, i) => F.slice(0, 3).forEach((b, j) => arm.curl(b, j, F, SIGNS[name][i][j], j ? 0 : SIGNS[name][i][3]))); }

/* ── fingers close on what they hold ── */
/** Call in the bind pose (straight fingers): → curl(bone, joint, finger, rad) for wrap(), each joint about its own hinge; the thumb closes across the palm; spread (rad): toward the thumb */
export function curler(arm) {
  const o = read(arm, {}), across = at(arm.pin, V()).sub(at(arm.idx, V())).normalize(), M = new Map();
  for (const F of arm.fingers) { const th = /Thumb/.test(F[0].name), into = th ? o.n.clone().multiplyScalar(0.75).add(across) : o.n; F.forEach((b, i) => { const d = i < F.length - 1 ? at(F[i + 1], V()).sub(at(b, V())) : at(b, V()).sub(at(F[i - 1], V())); M.set(b, [b.quaternion.clone(), V().crossVectors(d.normalize(), into).normalize().applyQuaternion(b.getWorldQuaternion(Q()).invert()), o.n.clone().applyQuaternion(b.getWorldQuaternion(Q()).invert())]); }); }
  return (b, j, F, a, spread = 0) => { const [q, x, n] = M.get(b); b.quaternion.copy(q); if (spread) b.quaternion.multiply(_q.setFromAxisAngle(n, spread * arm.sg)); b.quaternion.multiply(_q.setFromAxisAngle(x, a)); };
}
/** → [[bone, joint, finger, rad]…], to set the same grip again. arm: of armsOf; sd: metres from the held thing (world point); curl(bone, joint 0…2, finger, rad) bends one joint from its open pose; r: the finger's own thickness */
export function wrap(arm, sd, curl, { max = [1.45, 1.75, 1.15], r = 0.0085, thumb = true } = {}) {
  const got = []; for (const F of arm.fingers) { const th = /Thumb/.test(F[0].name); if (th && !thumb) continue; let a = 0; for (let j = 0; j < Math.min(3, F.length - 1); j++) { const top = max[j] * (th ? 0.55 : 1); a = 0;
    const hit = () => { let d = 1e9; for (let i = j; i < F.length - 1; i++) { at(F[i], _a); at(F[i + 1], _b); for (const k of i === j ? [0.5, 0.85, 1] : [0.4]) d = Math.min(d, sd(_p.lerpVectors(_a, _b, k))); } return d < r; };
    curl(F[j], j, F, 0); F[j].updateWorldMatrix(false, true); for (let s = 0.16; s > 0.012; s /= 2) while (a + s <= top) { curl(F[j], j, F, a + s); F[j].updateWorldMatrix(false, true); if (hit()) { curl(F[j], j, F, a); F[j].updateWorldMatrix(false, true); break; } a += s; } got.push([F[j], j, F, a]); }
    if (F.length === 3) { curl(F[2], 2, F, a * 0.6); got.push([F[2], 2, F, a * 0.6]); } } return got;
}

/* ── the watch over everybody ── */
/** Right before the picture is drawn: no wrist in the scene is bent further than a wrist goes, whoever posed it. → a function that puts the bones back right after, so no clip and no solver ever sees it.
 *  camera, reach: only the men within that many metres (the game: nobody sees a wrist from farther) */
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
export function lawful(scene, camera = null, reach = 14) {
  if (scene.userData.noHands) return () => {};      // (tools/hands_check.py: the same picture without the rule)
  let L = SEEN.get(scene); if (!L || --L.left < 0) { const K = new Set(), H = new Set(), arms = []; scene.traverse((o) => { if (o.isSkinnedMesh && o.skeleton && !K.has(o.skeleton.bones[0])) { K.add(o.skeleton.bones[0]); let A = ARMS.get(o.skeleton.bones[0]); if (!A) ARMS.set(o.skeleton.bones[0], A = armsOf(o.skeleton.bones)); for (const a of A) if (!H.has(a.hand)) { H.add(a.hand); arms.push(Object.assign(a, { mesh: o })); } } }); SEEN.set(scene, L = { left: 45, arms, back: [] }); }
  const o = {}, B = L.back; B.length = 0; L.worst = 0; L.seen = 0; if (camera) at(camera, _e); let root = null;
  for (const a of L.arms) { let v = a.mesh, on = true; for (; v; v = v.parent) if (!v.visible) { on = false; break; } if (!on) continue;
    if (camera) { if (at(a.up, _a).distanceToSquared(_e) > reach * reach) continue; const r = a.mesh.skeleton.bones[0]; if (r !== root) { root = r; r.updateWorldMatrix(true, true); } }      // (the game draws before the matrices of this frame are made)
    L.seen++; read(a, o); const e = strain(wrist(o.f, o.h, o.n, a.sg)); L.worst = Math.max(L.worst, e); if (e > 1.02) scene.userData.handsLog?.(a, e, o);
    const h = o.h.clone(), n = o.n.clone(); if (lawHand(o.u, o.f, h, n, a.sg) < 0.004) continue;
    _m1.makeBasis(_a.crossVectors(o.h, o.n), o.h, o.n); _m2.makeBasis(_b.crossVectors(h, n), h, n); const p = a.hand.parent.getWorldQuaternion(Q()), w = p.clone().multiply(a.hand.quaternion).premultiply(Q().setFromRotationMatrix(_m2.multiply(_m1.transpose()))); B.push([a.hand, a.hand.quaternion.clone()]); a.hand.quaternion.copy(p.invert().multiply(w)); a.hand.updateMatrixWorld(true); }
  scene.userData.hands = L; return () => { for (const [b, q] of B) { b.quaternion.copy(q); } };
}
