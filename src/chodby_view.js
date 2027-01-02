// Leopoldovská vzbura — Kapitola 7: the player's own hands. The jointed gloves and sleeves of the other chapters (ug_hands.js,
// strecha_arms.js) with what a man of the section carried: baton and duralumin shield, the stun charge, then the pick and
// the crowbar at the door. Everything is in camera space; a hold is found once per tool and moves with it.
import { THREE, clamp, damp, lerp, smooth } from './core.js';
import { loadHands } from './ug_hands.js';
import { Arms, UPPER, FORE } from './strecha_arms.js';
import { straightArm, easeHand, elbowOf } from './hold_man.js';
import { makeShield, makeBaton } from './squad_gear.js';
import { TOOLS } from './chodby_crew.js';
import { V, M, metreUV } from './chodby_build.js';
import { bracelet, chain, lay } from './chodby_cuff.js';
import { closing } from './hand_moves.js';
import { pickPose, PICK, throwArm, pinHand, THROW, wristHands, rodHand, unhurried } from './fpv_moves.js';

const root = new THREE.Group(); let arms = null, ready = false;
export const view = { mode: 'baton', guard: 0, wantGuard: false, swing: -1, swingDur: 0.42, throwT: -1, hasPin: false, cook: 0, pull: 0, bobX: 0, bobY: 0, lagX: 0, lagY: 0, switchK: 1, next: null, hurt: 0, bashT: -1, onRelease: null, onHit: null, hit: false, down: 0 };
const T = {}, HOLD = {};
export function chargeMesh() {          // the stun charge: a dull aluminium can with a lever and a ring
  const g = new THREE.Group(), can = new THREE.MeshStandardMaterial({ color: '#8f938c', roughness: 0.42, metalness: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: '#2c302a', roughness: 0.6, metalness: 0.3 }), add = (geo, m, x, y, z, r) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); if (r) o.rotation.set(...r); o.castShadow = true; g.add(o); return o; };
  add(new THREE.CylinderGeometry(0.0265, 0.0265, 0.105, 24), can, 0, 0, 0); add(new THREE.CylinderGeometry(0.0272, 0.0272, 0.022, 24), dark, 0, 0.02, 0); add(new THREE.CylinderGeometry(0.012, 0.016, 0.028, 16), dark, 0, 0.066, 0); add(new THREE.BoxGeometry(0.012, 0.09, 0.004), can, 0.03, 0.035, 0, [0, 0, -0.1]);
  g.userData.ring = add(new THREE.TorusGeometry(0.013, 0.0016, 6, 20), can, -0.02, 0.07, 0); return g;
}
/* The player's right leg for kicking a door in: trousers, a laced black boot. Two bones, the knee bent upward. */
const leg = { t: -1, dur: 0.62, hit: null, root: new THREE.Group() };
export function kickLeg(onHit) { if (leg.t >= 0) return false; leg.t = 0; leg.hit = onHit; return true; }
function buildLeg(cloth) {
  const lea = new THREE.MeshStandardMaterial({ color: '#080706', roughness: 0.55 }), sole = new THREE.MeshStandardMaterial({ color: '#0b0b0a', roughness: 0.9 }), lace = new THREE.MeshStandardMaterial({ color: '#24221c', roughness: 0.9 });
  const tube = (pts, mat, sx = 1) => { const m = new THREE.Mesh(new THREE.LatheGeometry(new THREE.CatmullRomCurve3(pts.map(([r, y]) => new THREE.Vector3(r, y, 0))).getPoints(36).map((q) => new THREE.Vector2(q.x, q.y)), 28), mat); m.scale.x = sx; return m; };
  leg.thigh = tube([[0.105, 0], [0.1, 0.12], [0.094, 0.25], [0.084, 0.36], [0.079, 0.45]], cloth);
  leg.shin = new THREE.Group(); leg.shin.add(tube([[0.079, -0.03], [0.081, 0.05], [0.078, 0.14], [0.08, 0.21], [0.071, 0.262], [0.05, 0.275]], cloth), tube([[0.054, 0.22], [0.056, 0.3], [0.05, 0.37], [0.052, 0.45]], lea));
  // the foot along +z of its own group, the sole at -y
  const foot = leg.foot = new THREE.Group(), shape = new THREE.SphereGeometry(1, 28, 18), p = shape.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i), y = p.getY(i); p.setXYZ(i, p.getX(i) * (0.046 + 0.007 * Math.sin((z + 0.4) * 1.9)), Math.max(y, -0.45) * (z > 0 ? 0.062 - 0.02 * z : 0.066), z * 0.142); } shape.computeVertexNormals();
  const upper = new THREE.Mesh(shape, lea); upper.position.z = 0.062; foot.add(upper); const o = new THREE.Shape(); o.absellipse(0, 0, 0.052, 0.15, 0, Math.PI * 2); const under = new THREE.Mesh(new THREE.ExtrudeGeometry(o, { depth: 0.024, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, curveSegments: 28 }), sole); under.rotation.x = Math.PI / 2; under.position.set(0, -0.026, 0.062); foot.add(under);
  for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0032, 6, 14, Math.PI), lace); l.position.set(0, 0.026 - i * 0.004, 0.045 + i * 0.024); l.rotation.x = -0.25; foot.add(l); }
  leg.root.add(leg.thigh, leg.shin, foot); leg.root.traverse((m) => { m.frustumCulled = false; if (m.isMesh) m.castShadow = false; }); leg.root.visible = false; root.add(leg.root);
}
function updateLeg(dt) {
  if (leg.t < 0) { leg.root.visible = false; return; } leg.t += dt / leg.dur; if (leg.hit && leg.t >= 0.45) { const h = leg.hit; leg.hit = null; h(); } if (leg.t >= 1) { leg.t = -1; leg.root.visible = false; return; }
  const [a, h] = keys(leg.t, [[0, [0.2, -1.15, -0.22], [0.17, -0.86, 0.02]], [0.26, [0.13, -0.66, -0.4], [0.15, -0.82, -0.02]], [0.45, [0.15, -0.4, -0.96], [0.16, -0.72, -0.15]], [0.58, [0.15, -0.42, -0.94], [0.16, -0.73, -0.14]], [0.78, [0.13, -0.72, -0.42], [0.15, -0.82, 0]], [1, [0.2, -1.15, -0.22], [0.17, -0.86, 0.02]]]);
  const H = V(...h), A = V(...a), n = A.clone().sub(H), L = 0.44, d = Math.min(n.length(), 2 * L - 0.004); n.normalize(); A.copy(H).addScaledVector(n, d); const up = V(0.12, 1, -0.25); up.addScaledVector(n, -up.dot(n)).normalize(); const K = H.clone().addScaledVector(n, d / 2).addScaledVector(up, Math.sqrt(L * L - d * d / 4));
  const put = (m, from, to) => { m.position.copy(from); m.quaternion.setFromUnitVectors(V(0, 1, 0), to.clone().sub(from).normalize()); }; put(leg.thigh, H, K); put(leg.shin, K, A);
  // the sole turned at the door, the toes up
  const S = A.clone().sub(K).normalize(), toe = V(0.05, 1, 0.12); toe.addScaledVector(S, -toe.dot(S) * 0.9).normalize(); const y = S.clone().negate(); y.addScaledVector(toe, -y.dot(toe)).normalize(); leg.foot.position.copy(A).addScaledVector(S, 0.03); leg.foot.quaternion.setFromRotationMatrix(_m.makeBasis(V().crossVectors(y, toe), y, toe)); leg.root.visible = true;
}
export async function setupView(camera) {
  const gloves = await loadHands(); for (const h of Object.values(gloves)) { h.wrap('stick', 0.0165); h.wrap('fist', 0.0165, { fist: true, fwd: -0.01, flesh: 0.0165 }); h.wrap('haft', 0.0185, { fist: true, fwd: -0.01, flesh: 0.0165 }); h.wrap('can', 0.0265, { fist: true, fwd: -0.008, flesh: 0.0165 }); h.wrap('grip', 0.0125); }
  const cloth = new THREE.MeshStandardMaterial({ color: '#33382a', roughness: 0.95 });
  arms = view.arms = new Arms(gloves, cloth); camera.add(root); root.add(arms.root); buildLeg(cloth);
  T.baton = makeBaton(); T.shield = makeShield(); T.charge = chargeMesh(); T.pick = TOOLS.pick(); T.bar = TOOLS.bar();
  T.baton.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.color.multiplyScalar(0.2); m.material.roughness = 0.7; } });
  T.shield.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.color.multiplyScalar(0.28); } });
  // the camera's lamp is a hand's breadth away from these: held down so they stay the dark shapes they are in the footage
  for (const o of [T.baton, T.shield, T.bar, T.pick]) o.traverse((m) => { if (!m.isMesh) return; m.material = m.material.clone(); m.material.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= .38;\n#include <opaque_fragment>'); }; m.material.customProgramCacheKey = () => 'heldclose'; });
  for (const o of Object.values(T)) { root.add(o); o.visible = false; o.traverse((m) => { m.frustumCulled = false; if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; } }); }
  // where the hands hold, in each tool's own frame (ax: index → little finger)
  HOLD.baton = arms.hold('Right', { p: V(0, -0.045, 0), ax: V(0, -1, 0), f: V(-1, 0, -0.25), u: V(0.2, 0, -1).negate(), grip: 'fist' });
  HOLD.shield = arms.hold('Left', { p: V(0, 0, 0), ax: V(-1, 0, 0), f: V(0, -0.3, -1).negate(), u: V(0, 1, -0.2), grip: 'grip' });
  HOLD.charge = arms.hold('Left', { p: V(0, 0, 0), ax: V(0, 1, 0), f: V(0, 0, 1), u: V(1, 0, 0), grip: 'can' });          // (the ring at the thumb, the lever under the palm)
  HOLD.inHand = new THREE.Matrix4().compose(HOLD.charge.pos, HOLD.charge.q, V(1, 1, 1)).invert();          // the can in the frame of the glove
  HOLD.barL = easy('Left', BAR_AT, { p: V(0, 0.46, 0), ax: V(0, -1, 0), f: V(1, 0, -0.2), u: V(0.2, 0, 1), grip: 'fist' }); HOLD.barR = easy('Right', BAR_AT, { p: V(0, 0.12, 0), ax: V(0, -1, 0), f: V(-1, 0, -0.25), u: V(-0.2, 0, 1), grip: 'fist' });
  // hands on the edge of what he pulls apart, palms down (off: the hand from the middle of what it holds)
  view.cuffHand = {}; for (const S of ['Right', 'Left']) { const h = arms.hold(S, { p: V(), ax: V(1, 0, 0), f: V(0, 0, -1), u: V(0, 1, 0), grip: 'stick' }); view.cuffHand[S] = { q: h.q.clone(), off: h.pos.clone().applyQuaternion(h.q.clone().invert()), grip: h.grip }; }
  ready = true;
}
export function setTool(m) { if (view.mode === m || view.next === m) return; view.next = m; }
export function swing(onHit, dur) { if (view.swing >= 0 || view.throwT >= 0 || view.switchK < 0.9) return false; view.swing = 0; view.hit = false; view.onHit = onHit; view.swingLead = view.mode === 'baton' ? view.lead : null; view.swingDur = dur || (view.mode === 'pick' ? 1 : 0.46); return true; }
/** The shield pushed forward from the guard. */
export function bash(onHit) { if (view.bashT >= 0 || view.swing >= 0 || view.throwT >= 0 || view.switchK < 0.9) return false; view.bashT = 0; view.onBash = onHit; return true; }
export function startThrow() { if (view.throwT >= 0 || view.swing >= 0) return false; view.throwT = 0; view.cook = 1; return true; }
export function releaseThrow(cb) { if (view.throwT < 0 || view.onRelease) return; view.onRelease = cb; }

/* A hold whose wrist follows the forearm: of all the ways round the shaft the one that bends the wrist least over the tool's poses. */
const BAR_AT = [[[0.3, -0.44, -0.2], [-1.28, 0.34, 0]], [[0.4, -0.42, -0.08], [-1.2, 0.62, 0]]];
const ELBOW = { Right: new THREE.Vector3(0.36, -0.38, -0.12), Left: new THREE.Vector3(-0.24, -0.5, -0.16) };
function easy(S, at, spec) {
  const H = []; for (let i = 0; i < 48; i++) H.push(arms.hold(S, { ...spec, th: (i / 48) * Math.PI * 2 }));
  let best = 0, cost = 1e9; const o = new THREE.Object3D();
  H.forEach((h, i) => { let c = 0; for (const [p, r] of at) { o.position.set(...p); o.rotation.set(r[0], r[1], r[2], 'YXZ'); o.updateMatrix(); c += wristAt(S, o, h) ** 2; } if (c < cost) { cost = c; best = i; } });
  return Object.assign({}, H[best], { all: H, i: best });
}
const wristAt = (S, o, h, pole = null) => { const w = h.pos.clone().applyMatrix4(o.matrix), b = new THREE.Vector3(0, 0, 1).applyQuaternion(h.q).applyQuaternion(o.quaternion); return b.angleTo(arms.elbow(S, w, b, undefined, pole).sub(w)); };
/* where an elbow may go for a tool: hanging, half out, out, out and a little up */
const FREE = { Right: [[0.9, -0.7, 0.25], [1, -0.3, 0.2], [1, 0.1, 0.1], [0.4, -1, 0.3]], Left: [[-0.35, -1, 0.1], [-0.8, -0.7, 0.1], [-1, -0.2, 0], [-1, 0.2, -0.1]] };
/** The same hand on a tool that moves: the elbow goes out and the hand gives round the shaft, up to 45° either way, before the wrist would bend. */
function gives(S, o, h, dt) {
  const n = h.all.length, at = (x) => h.all[((h.i + x) % n + n) % n]; let best = 0, c = 9, bp = 0; FREE[S].forEach((f, j) => { const pole = V(...f); for (let x = -6; x <= 6; x++) { const e = wristAt(S, o, at(x), pole) + 0.035 * Math.abs(x) + [0, 0.07, 0.17, 0.34][j]; if (e < c) { c = e; best = x; bp = j; } } });
  h.x = damp(h.x ?? best, best, 9, dt); h.pole = (h.pole || V(...FREE[S][bp])).lerp(V(...FREE[S][bp]), 1 - Math.exp(-9 * dt)); const a = Math.floor(h.x), k = h.x - a, A = held(o, at(a)), B = held(o, at(a + 1)); return { pos: A.pos.lerp(B.pos, k), q: A.q.slerp(B.q, k), grip: h.grip, pole: h.pole };
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = V(), I = new THREE.Matrix4(), e = new THREE.Euler();
const pose = (o, p, r) => { o.position.copy(p); o.rotation.set(r[0], r[1], r[2], 'YXZ'); o.updateMatrix(); };
const held = (o, h) => { _p.copy(h.pos).applyMatrix4(o.matrix); _q.setFromRotationMatrix(_m.extractRotation(o.matrix)).multiply(h.q); return { pos: _p.clone(), q: _q.clone(), grip: h.grip }; };
const L3 = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));
const keys = (t, ks) => { let i = 0; while (i < ks.length - 2 && t > ks[i + 1][0]) i++; const a = ks[i], b = ks[i + 1], k = smooth(clamp((t - a[0]) / (b[0] - a[0]), 0, 1)); return [L3(a[1], b[1], k), L3(a[2], b[2], k)]; };

/** A hand round a bar: its middle c, a = from the index to the little finger, D = out of the back of the hand (camera space). A hand can
    only be turned, never mirrored, so the way the fingers point follows from these two. */
function round(S, name, c, a, D) {
  const I = arms.H[S][name], A = a.clone().normalize(), d = D.clone().addScaledVector(A, -D.dot(A)).normalize(), F = S === 'Right' ? V().crossVectors(d, A) : V().crossVectors(A, d);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(A, F, d).multiply(new THREE.Matrix4().makeBasis(I.ax, I.F, I.D).transpose())); return { pos: c.clone().sub(I.C.clone().applyQuaternion(q)), q, grip: name };
}
/** Where the can left his hand (world) */
export const thrownFrom = () => root.parent.localToWorld((view.canAt || V(-0.2, 0.1, -0.55)).clone());
/** Where a rod held in that fist lies now (world): its middle and the way from the little finger to the thumb. */
export function gripPoint(S = 'Right') {
  const H = arms.H[S], I = H.stick, o = H.obj; root.parent.updateWorldMatrix(true, false); const m = root.parent.matrixWorld;
  return { p: o.position.clone().add(I.C.clone().applyQuaternion(o.quaternion)).applyMatrix4(m), y: I.ax.clone().applyQuaternion(o.quaternion).transformDirection(m).negate() };
}
/* the handcuffs in his hand, before they are on: drawn in the world, like the ones on the wrists */
let carried = null; const world = new THREE.Vector3();
function showHeld(p, up, y, from) {
  if (!carried) { if (!p) return; carried = [bracelet(), bracelet(), chain()]; let s = root; while (s.parent) s = s.parent; s.add(...carried); }
  carried.forEach((o) => { o.visible = !!p; }); if (!p) return; const set = (o, q, n) => { o.position.copy(q); const Y = n.clone().normalize(), Z = up.clone().addScaledVector(Y, -up.dot(Y)).normalize(); o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(Y, Z), Y, Z)); };
  set(carried[0], p, y.clone().negate()); const lock = p.clone().addScaledVector(y, 0.056); if (from) { carried[1].visible = false; lay(carried[2], from, lock); } else { const q = lock.clone().add(V(0.02, -0.075, 0.01)); set(carried[1], q.clone().add(V(0, -0.045, 0)), V(0, -1, 0).multiplyScalar(1)); lay(carried[2], lock, q.clone().add(V(0, 0.012, 0))); }
}
export const CUFF = { home: 1.61, first: 1.55, second: 2.1, end: 2.65 };
/** Cuffing. The left hand catches the wrist on its side and holds it across the back; the right one brings the cuffs and closes them on the other
    wrist. Then the right hand keeps that lock down and the left lets go, takes the second ring and closes it on the wrist it held: the arms never cross.
    c = { t, W: [the wrist on his left, on his right] as { p, up }, out: away from the man's back, on, lock }, all in the world. */
function cuffHands(c, inv, live, dt) {
  const t = c.t, D = (v) => v.clone().transformDirection(inv), Pt = (v) => v.clone().applyMatrix4(inv), out = D(c.out), [wl, wr] = c.W, ph = (a, b) => smooth(clamp((t - a) / (b - a), 0, 1)), me = V(0, 0.35, 1).normalize(), over = (up) => c.out.clone().addScaledVector(up, -c.out.dot(up)).normalize();
  // left: waits over the small of the back, comes down on the wrist from above and presses it there, the fingers closing one by one
  const kl = ph(0.55, 1.05), free = ph(CUFF.first + 0.02, 1.85), off = ph(2.3, 2.6), cl = clamp((t - 0.98) / 0.42, 0, 1);
  // right: up from the belt with the cuffs, on to the wrist, a click, and it stays on the lock until the other one is shut
  const press = ph(1.28, CUFF.first - 0.02), lift = (1 - press) * 0.075 + off * 0.1, y = over(wr.up), at = wr.p.clone().addScaledVector(c.out, lift), k0 = 1 - ph(0.1, 0.95), sway = V(0.12 * k0, -0.35 * k0, 0.12 * k0).addScaledVector(me, lift * 0.35), hc = Pt(at.clone().addScaledVector(y, 0.064)).add(sway);
  if (live && !c.on) { const n = sway.length(); showHeld(at.clone().add(world.copy(sway).transformDirection(root.parent.matrixWorld).multiplyScalar(n)), wr.up, y, null); }
  // then he takes the second ring, beside the first lock, and brings it over to that same wrist
  const y2 = over(wl.up), p2 = ph(1.93, CUFF.second - 0.02), ring = wl.p.clone().addScaledVector(c.out, (1 - p2) * 0.05 * free + off * 0.1); if (c.on && c.lock) ring.lerp(c.lock.clone().addScaledVector(c.out, -0.02), 1 - free);
  const rest = wl.p.clone().addScaledVector(wl.up, 0.055).addScaledVector(y2, -0.012), toL = Pt(rest.lerp(ring, free).addScaledVector(y2, 0.064)).addScaledVector(out, (1 - kl) * 0.12 + Math.sin(free * Math.PI) * 0.03).addScaledVector(me, (1 - kl) * 0.1 + off * 0.05);
  // both hands wait before his chest until he kneels square to the man (c.al): turned away, left and right were not yet what they would be and the arms crossed
  const al = c.al ?? 1, go = (a, b) => ph(a, b) * al, h = wristHands(arms, { to: toL, rod: D(V().crossVectors(wl.up, y2)), w: go(0.5, 1) }, { to: hc, rod: D(V().crossVectors(wr.up, y)), w: go(0.45, 0.95) }, out, bodyFrame().sh, c, dt);
  if (live && c.on && t < CUFF.second) showHeld(ring, wl.up, y2, c.lock);
  const op = 1 - ph(CUFF.second + 0.12, 2.45) * 0.8, L = closing(free > 0 ? lerp(0.55, 1, free) * op : cl * 0.55), R = closing(op), sq = 0.03 * ph(1.4, 1.55) * (1 - free); for (const f in L) L[f] += sq;
  return { Left: h.Left, Right: h.Right, close: { Left: L, Right: R } };
}

function fitTo(S, g, shell, n, inv, dt, most = 1.15, on = 0) {          // the glove laid on the cloth: the palm just on it, every finger bent as far as the cloth is
  if (!shell) { g.fit = { index: 0.3, middle: 0.3, ring: 0.3, pinky: 0.3, thumb: 0.3 }; return; } const M = new THREE.Matrix4().compose(g.pos, g.q, V(1, 1, 1)).premultiply(root.parent.matrixWorld), r = arms.H[S].conform((q) => shell.dist(q), M, n, { most }), K = (view['fit' + S] ||= { up: r.up, c: { ...r.c } }), e = 1 - Math.exp(-22 * dt);
  K.up += (r.up - K.up) * e; for (const f in r.c) K.c[f] += (r.c[f] - K.c[f]) * e; g.pos.addScaledVector(n.clone().transformDirection(inv), Math.max(K.up, r.up - 0.006) - 0.003 * on); g.fit = { ...K.c };
}
/** The world in the camera's frame, and his shoulders in it: they stay under his head and level however he looks up or down. */
function bodyFrame() {
  root.parent.updateWorldMatrix(true, false); const M = root.parent.matrixWorld, inv = M.clone().invert(), eye = V().setFromMatrixPosition(M), F = V(0, 0, -1).transformDirection(M).setY(0).normalize(), R = V(-F.z, 0, F.x);
  if (view.body != null) { F.set(-Math.sin(view.body), 0, -Math.cos(view.body)); R.set(-F.z, 0, F.x); }          // (a man in his hands: the chest faces him, only the head turns)
  const at = (s) => eye.clone().addScaledVector(R, 0.19 * s).addScaledVector(F, -0.05).add(V(0, -0.23, 0)).applyMatrix4(inv); return { inv, eye, F, R, sh: { Right: at(1), Left: at(-1) } };
}

/** An arm that holds a man: the wrist as straight as it goes, but the shoulder stays in its socket: it comes forward or up by a few centimetres (SOCKET), the
    elbow takes up the rest, and only then the wrist. */
const SOCKET = 0.085, POLE = { Right: [0.4, -1], Left: [0.5, -1] };          // where the elbow points (out, down), in the frame of his chest: always there
function heldArm(W, back, Sh, S, inv, R) {
  // the elbow does not look for the straightest wrist from frame to frame (it went up and down by 60° as the two of them walked): it hangs one way, and the
  // arm only gets longer and shorter
  const n = W.clone().sub(Sh), d = n.length(), short = (UPPER + FORE) * 0.93, S1 = Sh.clone().addScaledVector(n.normalize(), Math.max(0, d - short) - Math.max(0, d - short - SOCKET) * 0.4), [o, u] = (view.lead?.pole || POLE)[S];
  const E = elbowOf(W, S1, UPPER, FORE, R.clone().multiplyScalar(S === 'Right' ? o : -o).add(V(0, u, 0)).transformDirection(inv));
  return { E, S: S1, bend: E.clone().sub(W).angleTo(back), slid: S1.distanceTo(Sh) };
}

/** Which way his forearm goes when that hand is at the point W of the world (the arm as heldArm has it). */
export function forearmTo(S, W, body) {
  const was = view.body; if (body != null) view.body = body; const { inv, sh, R } = bodyFrame(); view.body = was; const w = W.clone().applyMatrix4(inv); return w.clone().sub(heldArm(w, V(0, 0, 1), sh[S], S, inv, R).E).transformDirection(root.parent.matrixWorld);
}

/** The blow for a man he leads: up beside his own ear, down flat on the top of that shoulder, and there it stops and springs back (it went right through him). S: the hold on the shoulder. */
/** The turn about the baton's own length is the arm's to choose: the one that leaves the wrist straight. */
const rollB = (o) => { let c = 9, b = 0; for (let i = -12; i < 12; i++) { const q = o.q.clone().multiply(_qa.setFromAxisAngle(UPQ, i / 12 * Math.PI)), w = HOLD.baton.pos.clone().applyQuaternion(q).add(o.p), d = V(0, 0, 1).applyQuaternion(HOLD.baton.q).applyQuaternion(q), e = d.angleTo(arms.elbow('Right', w, d).sub(w)) + 0.12 * Math.abs(i / 12); if (e < c) { c = e; b = i / 12 * Math.PI; } } o.q.multiply(_qa.setFromAxisAngle(UPQ, b)); o.bend = c; o.roll = b; return o; };
/** The blow into the open: drawn up beside the ear, a beat there, down across with all its speed, let run out low on the other side and brought back. */
let SW = null; const swingB = (s, p, r) => {
  SW ??= [[[0.33, 0.0, -0.27], [0.75, -0.2, -0.6]], [[0.1, -0.13, -0.6], [-1.25, 0.3, 0.45]], [[-0.04, -0.33, -0.5], [-1.75, 0.5, 0.8]]].map(([p, r]) => rollB({ p: V(...p), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(...r, 'YXZ')) }));
  const rest = { p: V(...p), q: r }, [top, hit, end] = SW, inQ = (k) => k * k, out = (k) => k * (2 - k), ks = [[0, rest, out], [0.28, top, inQ], [0.43, hit, out], [0.62, end, smooth], [1, rest]];
  let i = 0; while (i < ks.length - 2 && s > ks[i + 1][0]) i++; const [t0, a, e] = ks[i], [t1, b] = ks[i + 1], k = e(clamp((s - t0) / (t1 - t0), 0, 1)); T.baton.position.lerpVectors(a.p, b.p, k); T.baton.quaternion.copy(a.q).slerp(_qb.copy(b.q), k); T.baton.updateMatrix(); view.swBend = SW.map((o) => o.bend.toFixed(2));
};
const UPQ = V(0, 1, 0), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
function onHeld(s, S) {
  root.parent.updateWorldMatrix(true, false); const inv = new THREE.Matrix4().copy(root.parent.matrixWorld).invert(), n = S.n.clone().transformDirection(inv), d = S.f.clone().transformDirection(inv), X = V().crossVectors(d, n).normalize(), at = S.p.clone().applyMatrix4(inv).addScaledVector(n, 0.024);
  const P = (tilt, lift) => { const y = d.clone().applyAxisAngle(X, tilt); return { p: at.clone().addScaledVector(y, -0.33).addScaledVector(n, lift), q: new THREE.Quaternion().setFromUnitVectors(UPQ, y) }; }, low = { p: V(0.36, -0.62, -0.34), q: _qa.setFromEuler(new THREE.Euler(-0.5, 0.1, -0.35, 'YXZ')).clone() };
  const top = P(1.75, 0); top.p.set(0.31, 0.0, -0.2); const hit = P(0.12, 0), back = P(0.6, 0.1), ks = [[0, low, (k) => k * (2 - k)], [0.27, top, (k) => k * k], [0.42, hit, (k) => k * (2 - k)], [0.56, back, smooth], [0.92, low, smooth], [1, low]];
  [low, top, hit, back].forEach(rollB);
  let i = 0; while (i < ks.length - 2 && s > ks[i + 1][0]) i++; const [t0, a, e] = ks[i], [t1, b] = ks[i + 1], k = e(clamp((s - t0) / (t1 - t0), 0, 1)); T.baton.position.lerpVectors(a.p, b.p, k); T.baton.quaternion.copy(a.q).slerp(_qb.copy(b.q), k); T.baton.updateMatrix();
}

export function updateView(dt, moving) {
  if (!ready) return; const v = view;
  if (v.next) { v.switchK -= dt * 5; if (v.switchK <= 0) { v.mode = v.next; v.next = null; v.switchK = 0; } } else v.switchK = Math.min(1, v.switchK + dt * 4);
  v.guard = damp(v.guard, v.wantGuard && v.mode === 'baton' && v.throwT < 0 ? 1 : 0, 11, dt); v.lagX = damp(v.lagX, 0, 8, dt); v.lagY = damp(v.lagY, 0, 8, dt);
  const sw = 1 - smooth(v.switchK), bx = v.bobX * 0.012 + clamp(v.lagX, -0.05, 0.05), by = v.bobY * 0.012 + clamp(v.lagY, -0.05, 0.05) - sw * 0.5 - v.down * 0.5;
  for (const o of Object.values(T)) o.visible = false; let right = null, left = null;
  if (v.swing >= 0) { v.swing += dt / v.swingDur; const at = v.mode === 'pick' ? PICK.hit : 0.42; if (!v.hit && v.swing >= at) { v.hit = true; v.onHit?.(); } if (v.swing >= 1) v.swing = -1; }
  const s = Math.max(0, v.swing), P = (a) => V(a[0] + bx, a[1] + by, a[2]);
  if (v.mode === 'baton') {
    const g = v.guard, rest = [L3([0.33, -0.44, -0.5], [0.34, -0.28, -0.42], g), L3([-0.3, 0.1, -0.42], [-0.15, 0, -0.5], g)];
    const [p, r] = rest;
    pose(T.baton, P(p), r); v.restRoll ??= [[[0.33, -0.44, -0.5], [-0.3, 0.1, -0.42]], [[0.34, -0.28, -0.42], [-0.15, 0, -0.5]]].map(([p, r]) => rollB({ p: V(...p), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(...r, 'YXZ')) }).roll); T.baton.quaternion.multiply(_qb.setFromAxisAngle(UPQ, lerp(...v.restRoll, g))); T.baton.updateMatrix(); if (v.swing >= 0) { if (v.swingLead?.S) onHeld(s, v.swingLead.S); else { swingB(s, p, T.baton.quaternion.clone()); T.baton.position.add(V(bx, by, 0)); T.baton.updateMatrix(); } } T.baton.visible = true; right = held(T.baton, HOLD.baton);
    if (v.throwT < 0) { const [q, w] = [L3([-0.47, -0.62, -0.46], [-0.07, -0.2, -0.44], g), L3([0.36, 0.7, 0.2], [0.02, 0.04, 0], g)]; if (v.bashT >= 0) { const was = v.bashT; v.bashT += dt / 0.5; if (was < 0.32 && v.bashT >= 0.32) v.onBash?.(); const b = v.bashT < 0.32 ? smooth(v.bashT / 0.32) : 1 - smooth(clamp((v.bashT - 0.4) / 0.6, 0, 1)); q[2] -= 0.2 * b; q[1] += 0.03 * b; w[0] -= 0.16 * b; if (v.bashT >= 1) v.bashT = -1; } pose(T.shield, P(q), [w[0], w[1] + Math.PI, w[2]]); T.shield.visible = true; left = held(T.shield, HOLD.shield); }
  } else if (v.mode === 'pick') {
    const g = pickPose(arms, v.swing, v.pickD ?? 1, V(bx, by, 0), (v.pickMem ||= {})); T.pick.position.copy(g.pos); T.pick.quaternion.copy(g.q); T.pick.updateMatrix(); T.pick.visible = true; right = g.right; left = g.left;
  } else if (v.mode === 'bar') {
    const k = v.pull; pose(T.bar, P(L3([0.3, -0.44, -0.2], [0.4, -0.42, -0.08], k)), [lerp(-1.28, -1.2, k), lerp(0.34, 0.62, k), 0]);
    v.wedgeK = damp(v.wedgeK || 0, v.wedge ? 1 : 0, 7, dt);
    if (v.wedge) { root.parent.updateWorldMatrix(true, false); (v.wedgeAt = v.wedgeAt || V()).copy(v.wedge).applyMatrix4(_m.copy(root.parent.matrixWorld).invert()); }
    if (v.wedgeAt && v.wedgeK > 0.004) {          // the claw stays in the joint of the frame, the hands lean on the other end
      const h = V(...L3([0.1, -0.29, -0.36], [0.36, -0.2, -0.28], k)), d = v.wedgeAt.clone().sub(h).normalize(), w = smooth(v.wedgeK);
      T.bar.position.lerp(v.wedgeAt.clone().addScaledVector(d, -1.27), w); T.bar.quaternion.slerp(_q.setFromUnitVectors(V(0, 1, 0), d), w); T.bar.updateMatrix();
    }
    T.bar.visible = true; right = gives('Right', T.bar, HOLD.barR, dt); left = gives('Left', T.bar, HOLD.barL, dt);
  }
  const armOf = {};
  // both hands away from baton and shield: on a man's wrists, or on the furniture he pulls apart or pushes away
  const cf = v.cuffing, fr = v.frisk, over = v.lead && (v.cuffK || 0) > 0.3 && !(v.leadK > 0.97), wantC = !v.lead && (v.cuff || cf || fr) && v.swing < 0 && v.throwT < 0 && v.mode === 'baton'; /* (from holding him straight to leading him: the hands never go back to the baton in between) */ if (!over) v.cuffK = damp(v.cuffK || 0, wantC ? 1 : 0, wantC ? 8 : 11, dt); if (v.cuff) (v.cuffAt = v.cuffAt || V()).copy(v.cuff); if (fr) v.friskLast = fr; else if (v.cuff || cf || v.cuffK < 0.03) v.friskLast = null;
  let close = {}; if (cf) v.cuffLast = cf; else if (v.cuff) v.cuffLast = null; showHeld(null);
  if (v.cuffK > 0.02 && v.mode === 'baton' && (v.cuffAt || v.cuffLast || v.friskLast)) {
    const w = smooth(v.cuffK); root.parent.updateWorldMatrix(true, false); const inv = _m.copy(root.parent.matrixWorld).invert().clone();
    for (const o of [T.baton, T.shield]) { o.position.y -= w * 0.75; o.updateMatrix(); if (w > 0.7) o.visible = false; }
    const mix = (h, was) => (was ? { pos: was.pos.clone().setY(was.pos.y - w * 0.3).lerp(h.pos, w), q: was.q.clone().slerp(h.q, w), grip: w > 0.5 ? h.grip : was.grip } : h);
    if (v.friskLast) {          // his palms on the clothes. The wrist follows the forearm as far as the cloth lets it; the shoulders come after the hands
      const B = bodyFrame(), put = (S, h, was) => {
        const D = (q) => q.clone().transformDirection(inv), sg = S === 'Right' ? 1 : -1, n = h.n.clone().normalize(); let g;
        if (h.exact) { const f = D(h.f), nn = D(n); g = arms.hold(S, { p: h.p.clone().applyMatrix4(inv).addScaledVector(nn, h.up ?? 0), ax: V().crossVectors(f, nn), f, u: nn, grip: 'stick' }); }
        else {          // the fingers go on from where the elbow is (low, a little out), laid down into the cloth
          const M = root.parent.matrixWorld, sh = B.sh[S].clone().applyMatrix4(M), hint = B.R.clone().multiplyScalar(0.55 * sg).add(V(0, -0.75, 0)).addScaledVector(B.F, -0.2), el = elbowOf(h.p.clone().addScaledVector(n, 0.05), sh, UPPER, FORE, hint), f = h.p.clone().sub(el).normalize(); f.addScaledVector(n, -f.dot(n)); { const e = Math.max(0, 0.6 - f.length()); f.addScaledVector(B.F, e).addScaledVector(n, -B.F.dot(n) * e); } f.normalize();
          const old = v['fdir' + S]; if (old) f.lerp(old, Math.exp(-14 * dt)).addScaledVector(n, -f.dot(n)).normalize(); v['fdir' + S] = f.clone(); easeHand(f, n, h.p.clone().addScaledVector(n, 0.05).addScaledVector(f, -0.09), el, 0.8);
          g = arms.hold(S, { p: h.p.clone().addScaledVector(n, 0.004).applyMatrix4(inv), ax: D(V().crossVectors(f, n)), f: D(f), u: D(n), grip: 'flat' }); fitTo(S, g, h.shell, n, inv, dt, 1.15, h.on);
        }
        const q = v['frisk' + S], jump = h.exact || v['exact' + S] > 0; v['exact' + S] = h.exact ? 0.35 : Math.max(0, (v['exact' + S] || 0) - dt); if (q && jump) { const e = 1 - Math.exp(-14 * dt); g.pos.lerpVectors(q.pos, g.pos, e); g.q = q.q.clone().slerp(g.q, e); } v['frisk' + S] = { pos: g.pos.clone(), q: g.q.clone() };
        const A = straightArm(g.pos, V(0, 0, 1).applyQuaternion(g.q), B.sh[S], UPPER, FORE, h.exact ? 0.5 : 0.9, V(0.55 * sg, -0.75, 0.2).normalize(), h.exact ? 0.15 : 3); armOf[S] = { ...A, k: w }; v['bend' + S] = A.bend; v['slid' + S] = A.slid; v['elbow' + S] = A.E; g.grip = h.exact ? 'stick' : 'slab'; return Object.assign(mix(g, was), { fit: h.exact || w < 0.4 ? null : g.fit });
      };
      right = put('Right', v.friskLast.R, right); left = put('Left', v.friskLast.L, left); if (w > 0.5) { close = { Right: v.friskLast.R.exact ? v.friskLast.R.c : 1, Left: v.friskLast.L.exact ? v.friskLast.L.c : 1 }; for (const h of [right, left]) if (!h.fit) h.grip = 'stick'; }
    } else if (v.cuffLast) { const h = cuffHands(v.cuffLast, inv, !!cf, dt); for (const S of ['Right', 'Left']) armOf[S] = { ...h[S].arm, k: w }; right = mix(h.Right, right); left = mix(h.Left, left); if (w > 0.5) close = h.close; }
    else {
      const c = v.cuffAt.clone().applyMatrix4(inv), l = c.length(), hv = v.heave || v.heaveLast; if (l > 0.74) c.multiplyScalar(0.74 / l); v.heaveLast = hv;
      const beat = v.heave ? Math.pow(Math.max(0, Math.sin(v.cuffT = (v.cuffT || 0) + dt * 7.5)), 2) : 0;
      const hand = (S, was) => { const s = S === 'Right' ? 1 : -1, h = v.cuffHand[S], q = new THREE.Quaternion().setFromEuler(new THREE.Euler(hv ? hv.tip : -0.75, s * 0.12, 0, 'YXZ')).multiply(h.q); return mix({ pos: c.clone().add(hv ? V(s * hv.w, beat * 0.03 + s * beat * 0.012, beat * hv.push) : V()).add(h.off.clone().applyQuaternion(q)), q, grip: hv?.grip || h.grip }, was); };
      right = hand('Right', right); left = hand('Left', left);
    }
  }
  // a man led out: the right hand on his shoulder, the left one round the chain of the cuffs behind his back; baton and shield are away. Both hands
  // are fixed to him; the arms follow with a straight wrist, and what is missing comes from the shoulders (src/hold_man.js)
  v.leadK = damp(v.leadK || 0, v.lead ? 1 : 0, 7, dt); v.leadR = v.leadK < 0.02 ? 0 : over ? Math.max(v.leadR ?? 0, v.leadK) : damp(v.leadR ?? 0, v.lead && (v.swing < 0 || v.swing > 0.8) ? 1 : 0, v.swing >= 0 && v.swing < 0.8 ? 20 : 8, dt); if (v.swing >= 0 && v.swingLead && v.lead) v.swingLead = v.lead;          // (to strike him only the right hand lets go: the left one keeps him by the cuffs)
  if (v.lead) v.leadAt = v.lead; if (v.leadK > 0.02 && v.leadAt && v.mode === 'baton' && left && right) {
    const W = { Left: smooth(v.leadK), Right: smooth(Math.min(v.leadK, v.leadR)) }, { inv, sh, R: Rb } = bodyFrame(); for (const [o, w] of [[T.baton, W.Right], [T.shield, W.Left]]) { o.position.y -= w * 0.8; o.updateMatrix(); if (w > 0.6) o.visible = false; }
    const put = (S, g0, grip, was) => { let g = g0; const w = W[S]; if (w < 0.01) return was; const D = (q) => q.clone().transformDirection(inv);
      if (grip === 'grip') {          // a fist turns round the chain it holds: as far as the forearm wants it, not further than 40°
        const W = g.p.clone().addScaledVector(g.f, -0.09).applyMatrix4(inv), E = heldArm(W, D(g.f).negate(), sh[S], S, inv, Rb).E, d = W.sub(E).transformDirection(root.parent.matrixWorld), a = clamp(Math.atan2(V().crossVectors(g.f, d).dot(g.ax), g.f.dot(d)), -0.7, 0.7); v.turnC = damp(v.turnC ?? a, a, 10, dt); g = { ...g, f: g.f.clone().applyAxisAngle(g.ax, v.turnC), n: g.n.clone().applyAxisAngle(g.ax, v.turnC) };
      }
      if (grip === 'flat') {          // more than a wrist gives: the heel of the palm leaves the cloth and the fingers hold (the hand on a back pulled up stood at 90° and over)
        const f = g.f.clone(), n = g.n.clone(), M4 = root.parent.matrixWorld; let E = null; for (let i = 0; i < 2; i++) { const W = g.p.clone().addScaledVector(f, -0.09).applyMatrix4(inv); E = heldArm(W, D(f).negate(), sh[S], S, inv, Rb).E.applyMatrix4(M4); easeHand(f, n, W.applyMatrix4(M4), E, 0.9); } const k = 1 - Math.exp(-12 * dt), m = (v.easeQ ||= {}); const q = new THREE.Quaternion().setFromUnitVectors(g.f, f); m[S] = m[S] && w > 0.03 ? m[S].slerp(q, k) : q; g = { ...g, f: g.f.clone().applyQuaternion(m[S]), n: g.n.clone().applyQuaternion(m[S]), ax: g.ax.clone().applyQuaternion(m[S]) };
      }
      const h = arms.hold(S, { p: g.p.clone().addScaledVector(g.n, grip === 'flat' ? 0.004 : 0).applyMatrix4(inv), ax: D(g.ax), f: D(g.f), u: D(g.n), grip }); if (grip === 'flat') fitTo(S, h, g.shell, g.n, inv, dt, 0.8); const A = heldArm(h.pos, V(0, 0, 1).applyQuaternion(h.q), sh[S], S, inv, Rb); armOf[S] = { ...A, k: w }; v['bend' + S] = A.bend; v['slid' + S] = A.slid; v['elbow' + S] = A.E; return { pos: was.pos.clone().setY(was.pos.y - w * 0.3 * (1 - Math.min(1, v.cuffK || 0))).lerp(h.pos, w), q: was.q.clone().slerp(h.q, w), grip: w > 0.4 ? (grip === 'flat' ? 'hug' : grip) : was.grip, fit: w > 0.4 && h.fit ? h.fit : null }; };
    right = put('Right', v.leadAt.S, 'flat', right); left = put('Left', v.leadAt.C, v.leadAt.C.flat ? 'flat' : 'grip', left); { const g = 0.12 * (v.leadAt.k || 0), q = 0.65; close = { Right: W.Right < 0.4 ? close.Right : { index: q + g, middle: q + g, ring: q + g, pinky: q + g, thumb: 1 }, Left: W.Left < 0.4 ? close.Left : v.leadAt.C.flat ? { index: q, middle: q, ring: q, pinky: q, thumb: 1 } : { index: 1, middle: 1, ring: 1, pinky: 1, thumb: 1 } }; }
  }
  if (v.throwT >= 0) {          // the left hand: up from the belt, the ring drawn, back past the ear and over
    if (v.throwT < THROW.hold || v.onRelease) v.throwT = Math.min(v.onRelease ? 9 : THROW.hold, v.throwT + dt / 0.95); const t = v.throwT, g = throwArm(arms, t), c = T.charge, ring = c.userData.ring; left = g.hand; left.pos.x += bx; left.pos.y += by; armOf.Left = { ...left.arm, k: 1 }; close = { ...close, Left: g.close };
    c.matrix.compose(left.pos, left.q, V(1, 1, 1)).multiply(HOLD.inHand).decompose(c.position, c.quaternion, _p); c.updateMatrix(); c.visible = t < THROW.release; v.canAt = c.position.clone();
    // the other hand lets the baton sink, draws the ring and takes the baton up again
    ring.userData.at ||= ring.position.clone(); ring.position.copy(ring.userData.at); const at = ring.position.clone().applyMatrix4(c.matrix), h = pinHand(t, at); ring.visible = t < THROW.out;
    if (h.w > 0.01 && right) { const P = h.P, R = (v.pinR = rodHand(arms, 'Right', 'grip', P, V(-0.35, 0.9, 0.1).normalize(), V(0.19, -0.23, 0.02), V(0.9, -0.6, 0.1), v.pinR)), w = h.w; T.baton.position.y -= Math.min(1, w * 1.4) * 0.7; T.baton.updateMatrix(); if (w > 0.75) T.baton.visible = false;
      right = { pos: right.pos.clone().setY(right.pos.y - 0.25 * Math.sin(Math.PI * w)).lerp(R.pos, w), q: right.q.clone().slerp(R.q, w), grip: w > 0.5 ? 'grip' : right.grip }; armOf.Right = { ...R.arm, k: w }; if (t > THROW.pin) ring.position.copy(P).applyMatrix4(_m.copy(c.matrix).invert()); } else v.pinR = null;
    if (t >= THROW.release && v.onRelease && !v.gone) { v.gone = true; v.onRelease(); } if (t >= THROW.end) { v.throwT = -1; v.onRelease = null; v.gone = false; v.cook = 0; }
  }
  // from a baton to a man's wrists, from the wrists to his clothes: a hand needs its time for every way
  const H2 = (v.was2 ||= {}); for (const [S, h] of [['Right', right], ['Left', left]]) { if (h && H2[S] && (v.cuffK || 0) > 0.02 && !(v.leadK > 0.02) && v.throwT < 0) { const q = unhurried(h, H2[S], dt); if (q !== h) { if (armOf[S]) armOf[S] = { ...armOf[S], E: armOf[S].E.clone().add(q.pos).sub(h.pos) }; if (S === 'Right') right = q; else left = q; } } const g = S === 'Right' ? right : left; H2[S] = g ? { pos: g.pos.clone(), q: g.q.clone() } : null; }
  const away = { pos: V(-0.35, -0.8, -0.1), q: new THREE.Quaternion(), grip: 'open' };
  for (const [S, h] of [['Right', right], ['Left', left]]) if (h && !h.pole && !armOf[S]) {          // (whatever else he holds: the elbow goes where the wrist is straight)
    const b = V(0, 0, 1).applyQuaternion(h.q); let c = 9, bp = 0; FREE[S].forEach((f, j) => { const e = b.angleTo(arms.elbow(S, h.pos, b, undefined, V(...f)).sub(h.pos)) + [0, 0.07, 0.17, 0.34][j]; if (e < c) { c = e; bp = j; } }); const P = (v.poles ||= {}), to = V(...FREE[S][bp]); h.pole = (P[S] ||= to.clone()).lerp(to, 1 - Math.exp(-9 * dt));
  }
  arms.update(I, { Right: [[1, right || { ...away, pos: V(0.35, -0.8, -0.1) }]], Left: [[1, left || away]], LeftPole: cf ? V(-1, 0.1, -0.3) : left?.pole || null, RightPole: right?.pole || null, RightArm: armOf.Right, LeftArm: armOf.Left }, close);
  updateLeg(dt); root.visible = v.down < 0.98; void moving; void e; void M; void metreUV;
}
