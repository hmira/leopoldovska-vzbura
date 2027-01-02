// Leopoldovská vzbura — a blow with a pick into a wall, the way a man does it: he rocks the point free, brings the pick up over his right shoulder with his weight on the
// back foot, the hips start before the arms, the whole arc falls into the wall in a fifth of a second (the upper hand slides down the handle on the way), the point bites and
// the shock goes back through his arms. The tool is only ever where his fists are: what the arms cannot reach, he steps or leans to (stand), the tool never goes there alone.
// Used by the men of the section (chodby_crew.js).
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k, sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
/** the point of the pick in its own frame: along the handle from its butt, before the handle */
export const POINT = { y: 0.79, z: 0.29 };
export const HIT = 0.7;          // the moment of the stroke (0…1) the point goes in
const FREE = 0.1, TOP = 0.47, GO = 0.575;          // rocked loose, up over the shoulder, and off again

/** The measures of the stroke, found by trying it on the men of the game (wrists under their limits in a low, a middle and a high place) */
export const P = { far: 1, side: 0.44, into: 0.45, left: 0, twist: 0.33, turn: 0.36, lean: 0.35, fwd: 0.1, apart: 0.21, topOut: 0.34, topUp: 0.21, topSide: -0.12, back: 0.72, over: 0.52, wide: 0.35, hFar: -0.1, hUp: 1.35, hSide: 0.045, hLean: -0.35, gFar: -0.1, gDrop: 0.17, gLean: 0.17, gUp: 0.2, gSide: -0.05 };      // (h…: what changes for a place over his reach, g…: for one by the floor)
/** How far up he is: 0 in the wall … 1 over the shoulder; early: how much sooner (the hips, the back) */
export const raised = (t, early = 0) => {
  t = t + early; if (t >= 1) t -= 1; if (t < FREE) return 0; if (t < TOP) return sm((t - FREE) / (TOP - FREE)); if (t < GO) return 1; const h = HIT; return t < h ? 1 - ((t - GO) / (h - GO)) ** 2.1 : 0;
};
/** What is left of the shock after the point went in, −1…1 */
export const shock = (t, T) => { const s = (t - HIT) * T; return s < 0 || s > 0.5 ? 0 : Math.exp(-s * 11) * Math.cos(s * 62); };
/** low 0…1, high 0…1: how far the place is under or over his chest */
export const level = (y) => ({ low: sm((1.45 - y) / 0.9), high: sm((y - 1.5) / 0.6), sky: sm((y - 1.9) / 0.4), ground: sm((0.95 - y) / 0.37) });
/** Where he stands for a place W of a wall he faces along `into` (unit, level): on the ground */
export function stand(W, into) { const { low, high, sky, ground } = level(W.y), R = V(-into.z, 0, into.x); return W.clone().setY(0).addScaledVector(into, -(P.far - 0.06 * high + 0.08 * low + P.hFar * sky + P.gFar * ground)).addScaledVector(R, P.side + 0.12 * low - 0.06 * high + P.hSide * sky + P.gSide * ground); }
const _a = V(), _q = new THREE.Quaternion();
/**
 * The pick at the moment t of a stroke. W: the place on the wall, into: the way into it, c: the middle of his chest, F, R: his front and right.
 * → { a: the lower fist (his left) on the handle, tip: up the handle, z: the way the point looks, apart: from the lower fist to the upper one, k: how far up }
 */
export function pick(t, T, W, into, c, F, R) {
  const { low, high, sky, ground } = level(W.y), L = R.clone().negate(), IL = V(into.z, 0, -into.x), k = raised(t), s = shock(t, T);
  // in the wall: the handle stands before a high place, lies across for a low one; the point looks into the wall and a little down
  const hit = V().addScaledVector(into, lerp(P.into, 0.42, low)).addScaledVector(UP, lerp(0.8, 0.0, low) + 0.1 * high + P.hUp * sky + P.gUp * ground).addScaledVector(IL, lerp(P.left, 0.9, low) - 0.22 * high).normalize();
  const top = V().addScaledVector(F, -P.back).addScaledVector(UP, 0.42).addScaledVector(R, P.over).normalize();
  const axis = V().crossVectors(top, hit).normalize(), all = top.angleTo(hit), loose = t < FREE ? 0.05 * Math.sin(t / FREE * Math.PI * 2) : 0;
  const an = (1 - k) * all + loose + s * 0.05, tip = top.clone().applyQuaternion(_q.setFromAxisAngle(axis, an)).normalize(), z = V().crossVectors(axis, tip).normalize();
  // the fists: from before the forehead down and forward, a little out on the way, so that the arc is wide
  const end = W.clone().addScaledVector(into, 0.03).addScaledVector(hit, -POINT.y).addScaledVector(V().crossVectors(axis, hit).normalize(), -POINT.z), a1 = end.addScaledVector(hit, 0.1), a0 = c.clone().addScaledVector(F, P.topOut).addScaledVector(UP, P.topUp).addScaledVector(L, P.topSide);
  const a = a1.lerp(a0, k).addScaledVector(F, 0.1 * Math.sin(Math.PI * k)).addScaledVector(into, s * 0.006); void _a;
  return { a, tip, z, apart: lerp(P.apart, P.wide, sm(k * 1.3)), k, low, high, s };
}
/** His body at the same moment: lean (rad, forward), twist of the chest (+ to his left), drop and way forward of the hips, their turn */
export function body(t, T, W) {
  const { low, high, sky, ground } = level(W.y), k = raised(t, 0.05), h = raised(t, 0.085), s = shock(t, T), d = 1 - k, e = 1 - h;
  return { lean: lerp(-0.14, P.lean + 0.34 * low - 0.16 * high + P.hLean * sky + P.gLean * ground, d) + 0.05 * Math.max(0, s), twist: lerp(-0.5, P.twist, d), drop: lerp(0.03 + 0.05 * low, 0.13 + 0.15 * low - 0.09 * high + P.gDrop * ground, e), fwd: lerp(-0.1, P.fwd, e), turn: lerp(-0.42, P.turn, e), stag: 0.2 };
}
