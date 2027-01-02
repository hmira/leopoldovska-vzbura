// Leopoldovská vzbura — a prisoner hit by a live round (7.62 mm). Where the bullet meets his body decides what becomes of him:
//   head, neck       he drops at once and is dead
//   chest            staggers, goes down, holds the wound, dies within some ten seconds; nobody can help him
//   belly            folds up and curls on his side; dies in about a minute and a quarter unless the bleeding is stopped
//   thigh            the leg gives way, both hands on the wound; bleeds to death in under two minutes unless treated
//   shin, foot       can't stand on it, goes down, holds it; lives
//   shoulder, arm    drops what he held, grips the arm, goes down; the upper arm bleeds dangerously
//   forearm, hand    crouches over it; lives
// More wounds add up. First aid (E, next to him) stops the bleeding of a belly, an arm or a leg. What happens then (radio, the end of the
// game when a man dies) is up to main.js through `casualties`.
// The falls and the writhing are Mixamo's (blender/crowd_wounded.sh → models/crowd/Wounded.glb). Here the clips are read directly, without an
// AnimationMixer: each new one starts from the pose he is in and grows out of it, and hands, breath and head are laid over it.
import { THREE, clamp, damp } from './core.js';
import { groundHeightAt, spaceFree } from './world.js';
import { twoBoneIK } from './gait.js';
import { layHand, readyArms, softWrist } from './officer.js';
import { pool, splat, drip, burst } from './blood.js';
import { sfx } from './audio.js';

const B = 'mixamorig', V = () => new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const _v = V(), _v2 = V(), _v3 = V(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _ray = new THREE.Raycaster();
const ease = (x) => { const t = clamp(x, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); }, pick = (l) => l[Math.floor(Math.random() * l.length)], rand = (a, b) => a + Math.random() * (b - a);

/** Who can be hit (set by the game), and what the game wants to know. */
export const casualties = { men: () => [], list: [], dead: null, onWound: null, onDeath: null, onTreated: null };

/* ───────────── where the bullet meets him ───────────── */
// bone, the bone at its far end, how far from the line between them his body can reach
const SEG = [['Head', 'HeadTop_End', 0.2], ['Neck', 'Head', 0.14], ['Spine2', 'Neck', 0.3], ['Spine1', 'Spine2', 0.28], ['Spine', 'Spine1', 0.28], ['Hips', 'Spine', 0.28],
  ...['Left', 'Right'].flatMap((s) => [[s + 'Shoulder', s + 'Arm', 0.18], [s + 'Arm', s + 'ForeArm', 0.13], [s + 'ForeArm', s + 'Hand', 0.11], [s + 'Hand', s + 'HandMiddle1', 0.13], [s + 'UpLeg', s + 'Leg', 0.18], [s + 'Leg', s + 'Foot', 0.14], [s + 'Foot', s + 'ToeBase', 0.14]])];
const REGION = (n) => (/Head|Neck/.test(n) ? 'head' : /Spine[12]|Shoulder/.test(n) ? 'chest' : /Spine|Hips/.test(n) ? 'belly' : /UpLeg/.test(n) ? 'thigh' : /(Left|Right)Leg/.test(n) ? 'shin' : /Foot|Toe/.test(n) ? 'foot' : /ForeArm/.test(n) ? 'forearm' : /Hand/.test(n) ? 'hand' : 'arm');
const SKINS = new Set(['Uniform', 'Skin', 'Hands', 'Shoes']);
const family = (n) => { n = n.replace(B, ''); return /Hand/.test(n) ? n.replace(/Hand.*/, 'Hand') : /Toe/.test(n) ? n.replace(/Toe.*/, 'Foot') : /Head|Eye|Jaw/.test(n) ? 'Head' : n; };

function bonesOf(m) { if (!m._bones) { m._bones = {}; m.model.traverse((o) => { if (o.isBone) m._bones[o.name.replace(B, '')] = o; }); } return m._bones; }
const triCache = new WeakMap();
/** The triangles of a mesh, by the bone that carries them most. */
function trisOf(mesh, geo) {
  let c = triCache.get(geo); if (c) return c; const I = geo.index?.array, n = I ? I.length : geo.attributes.position.count, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, names = mesh.skeleton.bones.map((b) => family(b.name)); c = {};
  for (let t = 0; t < n; t += 3) { const v = I ? I[t] : t; let b = 0, w = -1; for (let k = 0; k < 4; k++) { const x = sw.getComponent(v, k); if (x > w) { w = x; b = si.getComponent(v, k); } } (c[names[b]] ??= []).push(I ? I[t] : t, I ? I[t + 1] : t + 1, I ? I[t + 2] : t + 2); }
  triCache.set(geo, c); return c;
}
function segDist(ray, a, b) { return Math.sqrt(Math.max(0, ray.distanceSqToSegment(a, b))); }      // (a hair under zero when it goes right through the joint)
const _a = V(), _b = V(), _c = V(), _p = V();
/** The bones a ray passes close to; null when it goes clear of him. */
function near(m, ray, dist) {
  const H = bonesOf(m); if (!m.root.visible || !H.Hips) return null; H.Hips.getWorldPosition(_a); const t = _b.subVectors(_a, ray.origin).dot(ray.direction); if (t < -1 || t > dist + 1.3 || ray.distanceSqToPoint(_a) > 1.7) return null;
  const out = []; for (const [n, e, r] of SEG) { const p = H[n], q = H[e]; if (!p) continue; p.getWorldPosition(_a); if (q) q.getWorldPosition(_b); else { p.getWorldQuaternion(_q); _b.set(0, 0.2, 0).applyQuaternion(_q).add(_a); } if (segDist(ray, _a, _b) < r) out.push(n); }
  return out.length ? out : null;
}
/** Is one of the prisoners in the line of fire? (The others hold theirs then.) r: how close is too close. */
export function manInLine(from, dir, dist, r = 0.45) {
  _ray.ray.set(from, dir); for (const m of casualties.men()) { const H = bonesOf(m); if (!m.root.visible || !H.Hips) continue;
    for (const n of ['Head', 'Hips', 'LeftFoot', 'RightFoot', 'Spine2']) { if (!H[n]) continue; H[n].getWorldPosition(_a); const t = _b.subVectors(_a, from).dot(dir); if (t > 0 && t < dist && _ray.ray.distanceSqToPoint(_a) < r * r) return m; } }
  return null;
}
/** The first prisoner in the way of a bullet: { man, bone, region, side, point, exit, dist } or null. */
export function hitMan(from, dir, dist) {
  _ray.ray.set(from, dir); const ray = _ray.ray; let best = null;
  for (const m of casualties.men()) {
    m.root.updateMatrixWorld(true); const N = near(m, ray, dist); if (!N) continue; let t0 = Infinity, t1 = -1, bone = null; const P = [];
    m.model.traverse((o) => {
      if (!o.isSkinnedMesh || !SKINS.has(o.userData.man)) return; const g = o.userData.hi ?? o.geometry, T = trisOf(o, g), pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, S = o.skeleton, M = [], memo = new Map();
      const at = (i) => { let p = memo.get(i); if (p) return p; p = V(); _p.fromBufferAttribute(pos, i).applyMatrix4(o.bindMatrix); for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (!w) continue; const b = si.getComponent(i, k); M[b] ??= new THREE.Matrix4().multiplyMatrices(S.bones[b].matrixWorld, S.boneInverses[b]); p.addScaledVector(_c.copy(_p).applyMatrix4(M[b]), w); } memo.set(i, p); return p; };
      for (const n of N) { const L = T[n]; if (!L) continue; for (let k = 0; k < L.length; k += 3) { const h = ray.intersectTriangle(at(L[k]), at(L[k + 1]), at(L[k + 2]), false, _v); if (!h) continue; const t = _v2.subVectors(h, from).dot(dir); if (t > 0.05 && t < dist) P.push([t, n]); } }
    });
    if (!P.length) continue; P.sort((a, b) => a[0] - b[0]); [t0, bone] = P[0]; for (const [t] of P) if (t < t0 + 0.5) t1 = t;
    if (!best || t0 < best.dist) best = { man: m, bone, region: REGION(bone), side: bone.startsWith('Left') ? 'Left' : bone.startsWith('Right') ? 'Right' : null, dist: t0, point: from.clone().addScaledVector(dir, t0), exit: t1 > t0 + 0.02 ? from.clone().addScaledVector(dir, t1) : null };
  }
  return best;
}
/** He is in somebody's sights: his triangles are sorted now, a mesh a frame, not in the frame of the shot. */
function warm(m) { let todo = false; m.model.traverse((o) => { if (todo || !o.isSkinnedMesh || !SKINS.has(o.userData.man)) return; const g = o.userData.hi ?? o.geometry; if (!triCache.has(g)) { trisOf(o, g); todo = true; } }); m._warm = !todo; }
/** How far along a line of sight the first prisoner stands (rough: for where the officer aims). */
export function aimMan(from, dir, dist, min = 0) {
  _ray.ray.set(from, dir); let t = Infinity;
  for (const m of casualties.men()) { const N = near(m, _ray.ray, dist); if (!N) continue; const H = bonesOf(m); for (const n of N) { H[n].getWorldPosition(_a); const s = _b.subVectors(_a, from).dot(dir); if (s > min && s < dist && s < t) t = s; } if (!m._warm) warm(m); }
  return t;
}

/* ───────────── his body, read from the clips ───────────── */
const readers = new WeakMap();
function reader(clip, H) {
  let r = readers.get(clip); if (r) return r; const rot = [], pos = [];
  for (const t of clip.tracks) { const d = t.name.lastIndexOf('.'), b = H[t.name.slice(0, d).replace(B, '')]; if (!b) continue; if (t.name.endsWith('.quaternion')) rot.push([b, t.createInterpolant(new Float32Array(4))]); else if (t.name.endsWith('.position')) pos.push([b, t.createInterpolant(new Float32Array(3))]); }
  r = { rot, pos, d: clip.duration }; readers.set(clip, r); return r;
}
const FALLS = {
  head: { front: ['WHeadFront', 'WHeadOneKnee', 'WDeathBack', 'WHeadFront'], back: ['WHeadBack', 'WRearKnees', 'WDeathFwd'], left: ['WDeathRight', 'WHeadOneKnee', 'WHeadFront'], right: ['WDeathLeft', 'WHeadOneKnee', 'WHeadFront'] },
  chest: { front: ['WChestBack', 'WChestKnees', 'WDeathBack', 'WChestBack'], back: ['WRearKnees', 'WRearOneKnee', 'WDeathFwd'], left: ['WDeathRight', 'WChestKnees'], right: ['WDeathLeft', 'WChestKnees'] },
};
const BLEED = { head: 0.05, chest: () => rand(9, 14), belly: () => rand(68, 85), thigh: () => rand(95, 120), arm: () => rand(150, 180) };      // seconds he has, untreated
const TREATABLE = new Set(['belly', 'thigh', 'arm', 'shin', 'forearm', 'foot', 'hand']);
export const WHERE = { head: 'do hlavy', chest: 'do hrudníka', belly: 'do brucha', thigh: 'do stehna', shin: 'do predkolenia', foot: 'do nohy', arm: 'do ramena', forearm: 'do predlaktia', hand: 'do ruky' };
const STAIN = { head: 0.07, chest: 0.13, belly: 0.13, thigh: 0.14, arm: 0.1, shin: 0.08, forearm: 0.07, foot: 0.05, hand: 0.05 }, POOLS = { head: [0.42, 26], chest: [0.34, 30], belly: [0.26, 60], thigh: [0.5, 80], arm: [0.24, 70], shin: [0.18, 60], forearm: [0.1, 40], foot: [0.12, 50], hand: [0.08, 30] };

/** A bullet hit him: from now on this drives his body (m.hurt), the level's own mind for him is out. */
export function wound(m, hit, dir, wall = null) {
  if (!m.hurt) { m.hurt = new Wounded(m, hit, dir); casualties.list.push(m); }
  m.hurt.take(hit, dir);
  burst(hit.point, hit.exit, dir, hit.region === 'head' ? 1.3 : /hand|foot|forearm/.test(hit.region) ? 0.5 : 1);
  if (wall && hit.exit) { const d = wall.distance - hit.dist; if (d < 2.6) splat(wall.point.clone(), wall.face.normal.clone().transformDirection(wall.object.matrixWorld), 0.22 + 0.16 * d); }
  sfx.bodyHit?.(hit.point);
  return m.hurt;
}

class Wounded {
  constructor(m, hit, dir) {
    this.m = m; this.H = bonesOf(m); this.lay = m.lay ?? (m.lay = readyArms(m.model)); this.wounds = []; this.t = 0; this.left = Infinity; this.dead = false; this.fatal = false; this.treated = false; this.phase = 'fall';
    this.vel = V().set(Math.sin(m.yaw), 0, Math.cos(m.yaw)).multiplyScalar(clamp(m.speed || 0, 0, 5)); this.breathT = Math.random() * 9; this.moan = 0.12; this.low = m.lowness?.() ?? 0; this.wasLow = this.low; this.seed = Math.random() * 99;
    this.roof = m.perch ? { x: m.perch.x, y: m.perch.y, z: m.perch.z, sl: m.perchSlope ?? 0.6 } : null; this.tilt = [0, 0]; this.slide = V(); this.hands = { Left: { k: 0 }, Right: { k: 0 } }; this.last = new Map();
    for (const r of ['rock', 'club', 'stick']) if (m[r]?.removeFromParent) { m[r].removeFromParent(); m[r] = null; }
    this.root = m.root; this.root.rotation.order = 'XYZ'; this.pos = m.root.position.clone(); this.yaw = m.root.rotation.y; this.root.quaternion.setFromAxisAngle(UP, this.yaw);
    this.wasPac = !!m.pacified; this.pick(hit, dir);
    m.path = null; m.state = 'prone'; m.speed = 0; m.pacified = true; m.debugThreat = null; m.foe = null;
  }
  clip(n) { return this.m.hurtClip(n); }
  floor(x, z) { return this.roof ? this.roof.y - this.roof.sl * (z - this.roof.z) : groundHeightAt(x, z, this.pos.y + 0.35); }

  /** The pose of clip `n` at time t, onto his bones. */
  sample(n, t) { const R = reader(this.clip(n), this.H); for (const [b, i] of R.rot) b.quaternion.fromArray(i.evaluate(clamp(t, 0, R.d))); for (const [b, i] of R.pos) b.position.fromArray(i.evaluate(clamp(t, 0, R.d))); return R; }
  marks() { return ['Hips', 'Spine2', 'Head', 'LeftArm', 'RightArm', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'].map((n) => this.H[n].getWorldPosition(V())); }
  place() { this.root.position.copy(this.pos); this.root.quaternion.setFromAxisAngle(UP, this.yaw); this.root.updateMatrixWorld(true); }
  /** When in a clip his hips are as low as they are now (he may be on his knees already), or when they start to drop. */
  startAt(n, dropOnly) {
    const R = reader(this.clip(n), this.H), h = (t) => { const p = R.pos.find(([b]) => b === this.H.Hips); return p[1].evaluate(clamp(t, 0, R.d))[1]; }, h0 = h(0); let now = 1;
    { const y = this.H.Hips.getWorldPosition(_v).y - this.floor(_v.x, _v.z); now = clamp(y / (0.93 * (this.m.scale ?? 1)), 0, 1); }
    for (let t = 0; t < R.d; t += 1 / 30) if (h(t) < (dropOnly ? Math.min(now, 0.95) : now < 0.85 ? now : -1) * h0) return Math.max(0, t - (dropOnly && now > 0.85 ? 0.1 : 0)); return now < 0.85 ? R.d * 0.9 : 0;
  }
  /** Start clip `n` from the pose he is in: the body as a whole stays where it is and as it is turned, the rest melts away over `fade` s. */
  play(n, { t = 0, rate = 1, fade = 0.3, loop = null, turn = true } = {}) {
    const H = this.H, was = new Map(); for (const k in H) was.set(H[k], H[k].quaternion.clone()); const hy = H.Hips.position.clone(); this.place(); const A = this.marks(), hipA = A[0].clone();
    const R = this.sample(n, t); this.root.updateMatrixWorld(true); const C = this.marks(), hc = C[0].clone(); let s = 0, c = 0; for (let i = 1; i < A.length; i++) { const ax = A[i].x - hipA.x, az = A[i].z - hipA.z, bx = C[i].x - hc.x, bz = C[i].z - hc.z; s += bz * ax - bx * az; c += bx * ax + bz * az; }
    if (turn && Math.hypot(s, c) > 0.02) this.yaw += Math.atan2(s, c); this.place(); H.Hips.getWorldPosition(hc); this.pos.x += hipA.x - hc.x; this.pos.z += hipA.z - hc.z; this.place();
    this.off = R.rot.map(([b]) => was.get(b).clone().multiply(_q.copy(b.quaternion).invert())); this.offY = hy.y - H.Hips.position.y;
    this.cur = { n, t, rate, fade, R, loop, age: 0, dir: 1 };
    for (const k in H) if (was.has(H[k])) H[k].quaternion.copy(was.get(H[k])); H.Hips.position.y += this.offY; this.root.updateMatrixWorld(true);
  }

  /** The fall: by where he is hit and from which side; of those that fit, one with room for the whole body. */
  pick(hit, dir) {
    const f = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), ahead = dir.x * f.x + dir.z * f.z, left = dir.x * f.z - dir.z * f.x, from = Math.abs(ahead) > 0.5 ? (ahead < 0 ? 'front' : 'back') : left > 0 ? 'right' : 'left', r = hit.region, S = hit.side ?? pick(['Left', 'Right']), M = S === 'Left' ? '' : 'M';
    this.side = S; const flat = this.wasLow > 0.8; let list, o = {};
    if (flat) { list = r === 'head' || r === 'chest' ? ['WProneDeath'] : ['WGroinFall' + M]; o = r === 'head' ? { t: 0.9, fade: 0.35, rate: 1.4 } : r === 'chest' ? { fade: 0.5, rate: 0.55 } : { t: 2.6, fade: 1.1, rate: 0.6 }; }
    else if (r === 'head') { list = FALLS.head[from]; o = { rate: 1.35, fade: 0.16, drop: true }; }
    else if (r === 'chest') { list = FALLS.chest[from]; o = { rate: 1.12, fade: 0.2 }; }
    else if (r === 'belly') { list = ['WGroinFall', 'WGroinFallM']; o = { rate: 1.05, fade: 0.2 }; }
    else if (r === 'thigh') { list = ['WGroinFall' + M, 'WShoulderFall' + M]; o = { rate: 1.25, fade: 0.2, drop: true }; }
    else if (r === 'shin' || r === 'foot') { list = ['WShoulderFall' + M, 'WGroinFall' + M]; o = { rate: 1.1, fade: 0.22, hop: this.wasLow < 0.2 && Math.random() < 0.6 }; }
    else if (r === 'arm') { list = ['WShoulderFall' + M]; o = { rate: 1.05, fade: 0.2 }; }
    else { list = this.wasLow < 0.2 ? ['WGroinFall' + M, 'WShoulderFall' + M] : ['WGroinFall' + M]; o = { rate: 0.85, fade: 0.25 }; }
    const H = this.H, was = new Map(); for (const k in H) was.set(H[k], [H[k].quaternion.clone(), H[k].position.clone()]);
    let best = null; for (const n of list) {
      if (!this.clip(n)) continue; const t = o.t ?? this.startAt(n, o.drop); this.sample(n, t); this.place(); const h0 = H.Hips.getWorldPosition(V()); this.sample(n, 99); this.root.updateMatrixWorld(true);
      const P = [...this.marks(), H.LeftHand.getWorldPosition(V()), H.RightHand.getWorldPosition(V())].map((p) => p.sub(h0));
      for (const [k, dx, dz] of this.roof ? [[0, 0, 0]] : SHIFTS) { const bad = this.crowded(P, dx, dz) + k * 0.6 + Math.random() * 0.9; if (!best || bad < best.bad) best = { n, t, bad, dx, dz }; }
      for (const [b, [q, p]] of was) { b.quaternion.copy(q); b.position.copy(p); } this.root.updateMatrixWorld(true);
    }
    this.slide.set(best.dx, 0, best.dz); this.slideLeft = 1; this.fall = best.n; this.posture = /Groin/.test(best.n) ? 'side' : /Rear|Fwd|Prone|ChestKnees|HeadBack|OneKnee/.test(best.n) ? 'prone' : 'back';
    if (o.hop && this.clip('WHurtLegIdle')) { this.play('WHurtLegIdle' + M, { t: 0.5, rate: 1.25, fade: 0.32 }); this.next = { at: 1.0, n: best.n, o: { rate: o.rate, fade: 0.35 } }; }
    else this.play(best.n, { ...o, t: best.t });
  }
  /** How much of him would end up in something, lying as P says (offsets from where his hips are now), moved by dx, dz. */
  crowded(P, dx, dz) { const h = this.H.Hips.getWorldPosition(_v3), y = this.floor(h.x, h.z); let n = 0; for (const p of P) { const x = h.x + p.x + dx, z = h.z + p.z + dz; if (!spaceFree(x, z, y + 0.1, y + 0.7, 0.12)) n += 2; else if (Math.abs(groundHeightAt(x, z, y + 0.35) - y) > 0.2) n += 0.7; } for (let k = 1; k < 5; k++) if (!spaceFree(h.x + (P[0].x + dx) * k / 5, h.z + (P[0].z + dz) * k / 5, y + 0.1, y + 1.2, 0.08)) n += 3; return n; }

  take(hit, dir) {
    const b = this.H[hit.bone] ?? this.H.Hips, r = hit.region, w = { ...hit, b, local: b.worldToLocal(hit.point.clone()), t: 0, r1: STAIN[r], pool: null, drip: 0 };
    { const H = this.H, seg = SEG.find((s) => s[0] === hit.bone), a = b.getWorldPosition(V()), e = H[seg?.[1]]?.getWorldPosition(V()) ?? a.clone().addScaledVector(UP, 0.1), ax = e.clone().sub(a), l2 = ax.lengthSq() || 1, on = a.clone().addScaledVector(ax, clamp(hit.point.clone().sub(a).dot(ax) / l2, 0, 1)); w.out = b.worldToLocal(hit.point.clone().sub(on).normalize().multiplyScalar(0.05).add(hit.point)).sub(w.local); w.axis = ax.normalize(); w.on = on; }
    const blood = this.m.man?.blood; if (blood) {      // where on him: back into the bind pose, through the bone that was hit
      const S = this.skel ??= (() => { let s = null; this.m.model.traverse((o) => { if (!s && o.isSkinnedMesh && o.userData.man === 'Uniform') s = o; }); return s; })(), i = S.skeleton.bones.indexOf(b); if (i >= 0) {
        _m.multiplyMatrices(b.matrixWorld, S.skeleton.boneInverses[i]).multiply(S.bindMatrix).invert(); const back = (p) => p.clone().applyMatrix4(_m); w.spots = [[blood.add(back(hit.point), 0.012), 1]]; if (hit.exit) w.spots.push([blood.add(back(hit.exit), 0.03), 1.25]); w.bindAxis = w.axis.clone().transformDirection(_m); w.bindOn = back(w.on); } }
    this.wounds.push(w); const had = this.left;
    if (!this.dead) {
      let s = typeof BLEED[r] === 'function' ? BLEED[r]() : BLEED[r] ?? Infinity; const n = this.wounds.length, core = this.wounds.filter((x) => /chest|belly/.test(x.region)).length;
      if (n >= 3 || core >= 2) s = Math.min(s, rand(7, 16)); this.left = Math.min(this.treated && !/head|chest/.test(r) ? had : had * 0.8, s); this.treated = false;
      if (this.left < 20 && !this.fatal) this.fatal = true;
      casualties.onWound?.(this.m, w, this);
      if (n > 1) this.jerk = { b, ax: V().crossVectors(UP, dir).normalize(), t: 0 };
      if (r === 'head') this.die(0);
    } else this.jerk = { b, ax: V().crossVectors(UP, dir).normalize(), t: 0 };
  }
  get canTreat() { return !this.dead && !this.treated && this.phase === 'lie' && this.wounds.every((w) => TREATABLE.has(w.region)) && !this.fatal; }
  treat() { this.treated = true; this.left = Infinity; for (const w of this.wounds) { if (w.pool) w.pool.stop = true; if (w.spots && w.bindAxis) this.m.man.blood.bandage(w.spots[0][0], w.bindAxis, w.bindOn, { belly: 0.3, thigh: 0.115, shin: 0.095, foot: 0.09, arm: 0.095, forearm: 0.08, hand: 0.07 }[w.region] ?? 0.1); } casualties.onTreated?.(this.m, this); }
  die(after = 0) {
    this.dead = true; this.deadT = -after; this.left = 0; const n = this.cur?.n;
    if (this.phase === 'lie') { if (this.posture === 'back') this.play('WLyingDying', { t: 9, rate: 0, fade: 1.8 }); else if (this.posture === 'prone' && n !== 'WProneDeath') this.play('WProneDeath', { t: 0.7, rate: 0.8, fade: 0.9 }); }
    if (!casualties.dead) casualties.dead = { man: this.m, region: this.wounds.reduce((a, w) => (['head', 'chest', 'belly', 'thigh'].indexOf(w.region) >= 0 && (a === null || ['head', 'chest', 'belly', 'thigh'].indexOf(w.region) < ['head', 'chest', 'belly', 'thigh'].indexOf(a)) ? w.region : a), null) ?? this.wounds[0].region };
    casualties.onDeath?.(this.m, this);
  }

  turn(b, axis, a) { if (!b) return; b.parent.getWorldQuaternion(_q); _q2.setFromAxisAngle(axis, a); b.quaternion.premultiply(_q3.copy(_q).invert().multiply(_q2).multiply(_q)); b.updateMatrixWorld(true); }

  update(dt) {
    const m = this.m, H = this.H, C = this.cur; this.t += dt; C.age += dt;
    // time and the clip
    if (this.next && C.age > this.next.at) { const N = this.next; this.next = null; this.play(N.n, { ...N.o, t: this.startAt(N.n, false) }); return this.update(0); }
    const weak = clamp(1 - this.left / 25, 0, 1); let end = false;
    C.t += dt * C.rate * C.dir * (this.phase === 'lie' && !this.dead ? 1 - 0.55 * weak : 1);
    if (C.loop === 'wrap') { while (C.t > C.R.d) C.t -= C.R.d; } else if (C.loop === 'sway') { if (C.t > C.R.d) { C.t = C.R.d; C.dir = -1; } else if (C.t < C.from) { C.t = C.from; C.dir = 1; } } else if (C.t >= C.R.d) { C.t = C.R.d; end = true; }
    if (!this.dead) { this.left -= dt; if (this.left <= 0 && (this.phase === 'lie' || this.t > 6)) this.die(); } else this.deadT += dt;
    if (end && this.phase === 'fall') this.lie();
    const K = this.cur; this.sample(K.n, K.t);
    { const w = 1 - ease(K.age / K.fade); if (w > 0.001) { K.R.rot.forEach(([b], i) => { const o = this.off[i]; if (o) b.quaternion.premultiply(_q.identity().slerp(o, w)); }); H.Hips.position.y += this.offY * w; } }
    // where he is: carried on by his run, moved over from what stands in the way, laid along the slope of the ground
    this.vel.multiplyScalar(Math.exp(-4.5 * dt)); if (this.vel.lengthSq() > 0.01 && !this.roof) { const x = this.pos.x + this.vel.x * dt, z = this.pos.z + this.vel.z * dt; H.Hips.getWorldPosition(_v); if (spaceFree(_v.x + this.vel.x * dt * 4, _v.z + this.vel.z * dt * 4, _v.y - 0.3, _v.y + 0.5, 0.25)) { this.pos.x = x; this.pos.z = z; } else this.vel.set(0, 0, 0); }
    if (this.slideLeft > 0) { const s = Math.min(this.slideLeft, dt / 0.9); this.slideLeft -= s; this.pos.addScaledVector(this.slide, s); }
    for (const n of ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot']) { const b = H[n]; if (b) this.calm(b, 9, dt); }      // (the clips flick them over in a single frame)
    this.settle(dt); this.overlay(dt, weak); this.reach(dt, weak); this.bleed(dt); this.voice(dt, weak);
    // for everyone else: where he lies and how
    H.Hips.getWorldPosition(m.body); m.pos.set(m.body.x, m.pos.y, m.body.z); if (!this.roof) m.pos.y = this.floor(m.body.x, m.body.z); H.Head.getWorldPosition(_v).sub(m.body); if (this.low > 0.5) m.yaw = Math.atan2(_v.x, _v.z); m.state = this.low > 0.5 ? 'prone' : 'hurt';
    m.man?.far(m.far ?? 0); this.face(dt);
  }
  /** Down: what he does on the ground. */
  lie() {
    this.phase = 'lie'; if (this.dead) return; const r = this.wounds[0].region, f = this.fall;
    if (/Shoulder/.test(f)) this.play('WWrithing' + (f.endsWith('M') ? 'M' : ''), { fade: 0.8, loop: 'wrap', rate: rand(0.8, 1.05) });
    else if (/Groin/.test(f)) { this.cur.loop = 'sway'; this.cur.from = this.cur.R.d - 1.1; this.cur.rate = rand(0.25, 0.4); }
    else if (this.posture === 'back') this.play(r === 'belly' ? 'WMoaning' : 'WBreathless', { fade: 1.3, loop: 'wrap', rate: 1.1 });
  }
  settle(dt) {
    this.root.position.copy(this.pos); this.root.quaternion.setFromAxisAngle(UP, this.yaw); this.root.updateMatrixWorld(true); const h = this.H.Hips.getWorldPosition(_v), g = this.floor(h.x, h.z); let sx = 0, sz = 0;
    if (this.roof) sz = -this.roof.sl; else if (this.low > 0.3) { const a = this.H.Head.getWorldPosition(_v2), f = _v3.addVectors(this.H.LeftFoot.getWorldPosition(_a), this.H.RightFoot.getWorldPosition(_b)).multiplyScalar(0.5), dx = a.x - f.x, dz = a.z - f.z, L = Math.hypot(dx, dz); if (L > 0.8) { const s = clamp((this.floor(a.x, a.z) - this.floor(f.x, f.z)) / L, -0.7, 0.7); sx = s * dx / L; sz = s * dz / L; } }
    const k = this.roof ? clamp((this.low - 0.15) / 0.6, 0, 1) : 1; this.tilt[0] = damp(this.tilt[0], sx * k, 7, dt); this.tilt[1] = damp(this.tilt[1], sz * k, 7, dt); const [tx, tz] = this.tilt; this.gy = this.gy === undefined ? g : damp(this.gy, g, 12, dt);
    _q.setFromUnitVectors(UP, _v2.set(-tx, 1, -tz).normalize()); this.root.quaternion.premultiply(_q); this.root.position.y = this.gy + tx * (this.pos.x - h.x) + tz * (this.pos.z - h.z); this.pos.y = this.root.position.y; this.root.updateMatrixWorld(true);
    this.low = clamp(1.12 - (this.H.Spine2.getWorldPosition(_v).y - g) / 0.95, 0, 1);
  }
  overlay(dt, weak) {
    const H = this.H, live = this.dead ? Math.exp(-3 * Math.max(0, this.deadT)) : 1, F = _a.subVectors(H.Head.getWorldPosition(_a), H.Hips.getWorldPosition(_b)).normalize(), L = V().subVectors(H.LeftArm.getWorldPosition(_b), H.RightArm.getWorldPosition(_c)).normalize();
    // quick shallow breath, slower and with gaps toward the end; a shiver through him now and then
    this.breathT += dt * (this.treated ? 2.2 : 3.4 - 1.6 * weak); const br = Math.sin(this.breathT) * (0.022 + 0.012 * weak) * live, sh = live * (this.phase === 'lie' ? 0.35 : 1) * 0.012 * Math.sin(this.t * 31 + this.seed) * Math.max(0, Math.sin(this.t * 0.9 + this.seed));
    this.turn(H.Spine1, L, -br); this.turn(H.Spine2, L, -br * 0.7 + sh); this.turn(H.Neck, L, br);
    if (this.phase === 'lie' && !this.dead) { const s = Math.sin(this.t * 0.8 + this.seed) * Math.sin(this.t * 0.31) * 0.22 * (1 - 0.6 * weak); this.turn(H.Neck, F, s * 0.5); this.turn(H.Head, F, s * 0.5); }
    if (this.dead) { const k = ease(this.deadT / 0.9) * (this.posture === 'back' ? 0.5 : 0.12) * (this.seed > 50 ? 1 : -1); this.turn(H.Neck, F, k * 0.5); this.turn(H.Head, F, k * 0.5); }
    if (this.jerk) { const J = this.jerk; J.t += dt; const a = 0.16 * Math.exp(-7 * J.t) * Math.sin(Math.min(Math.PI, J.t * 26)); if (J.t > 0.8) this.jerk = null; else this.turn(J.b, J.ax, a); }
  }
  /** His hands go to the wound (the arm that is hit hangs loose), and no hand goes under the ground. */
  reach(dt, weak) {
    const H = this.H, w = this.wounds.filter((x) => x.region !== 'head').sort((a, b) => (b.region === 'chest') - (a.region === 'chest') || b.r1 - a.r1)[0], hurtArm = {}; for (const x of this.wounds) if (/arm|hand/.test(x.region)) hurtArm[x.side] = 1;
    const want = this.dead || !w || this.t < 0.18 ? 0 : 1, wp = w && w.b.localToWorld(w.local.clone()), out = w && w.b.localToWorld(w.local.clone().add(w.out)).sub(wp).normalize(), both = w && /belly|thigh|shin|foot/.test(w.region);
    for (const s of ['Left', 'Right']) {
      const up = H[s + 'Arm'], fore = H[s + 'ForeArm'], hand = H[s + 'Hand'], A = this.hands[s], lay = this.lay.find((q) => q.side === s); if (!up || !fore || !hand) continue; const sh = up.getWorldPosition(V()), el = fore.getWorldPosition(V()), wr = hand.getWorldPosition(V()), len = sh.distanceTo(el) + el.distanceTo(wr);
      let on = want && !hurtArm[s] && (both || (w.side ? w.side !== s : (A.pref ??= w.point && sh.distanceTo(wp) < H[(s === 'Left' ? 'Right' : 'Left') + 'Arm'].getWorldPosition(_v).distanceTo(wp) + 0.02))) ? 1 : 0;
      if (on) {
        const t = V().copy(wp); if (both) t.addScaledVector(w.b.getWorldPosition(V()).sub(wp).normalize(), s === w.side || !w.side ? 0 : w.region === 'belly' ? 0 : 0.09); let d = t.distanceTo(sh); const knee = w.region === 'shin' || w.region === 'foot' ? H[w.side + 'Leg'].getWorldPosition(V()) : null;
        if (knee && d > len * 0.97) { t.lerp(knee, clamp((d - len * 0.9) / Math.max(0.05, d - knee.distanceTo(sh)), 0, 1)); d = t.distanceTo(sh); } if (d > len * 1.12) on = 0; A.t = t;
      }
      A.k = damp(A.k, on * (1 - 0.35 * weak), this.dead ? 1.6 : on ? 7 : 3, dt);
      if (A.k > 0.01 && A.t && out) {
        const dirF = A.t.clone().sub(el).normalize(), T = A.t.clone().addScaledVector(out, 0.035).addScaledVector(dirF, -0.075), pole = el.clone().addScaledVector(out, 0.12); pole.y = Math.max(pole.y, this.floor(pole.x, pole.z) + 0.07); twoBoneIK(up, fore, hand, T, pole, ease(A.k));
        if (lay) { layHand(lay, dirF, out.clone().negate(), 0.8 * ease(A.k), 0.4); softWrist(lay); }
      }
      hand.getWorldPosition(wr); fore.getWorldPosition(el); const g = this.floor(wr.x, wr.z) + 0.045, ge = this.floor(el.x, el.z) + 0.05;
      if (wr.y < g || el.y < ge) { const T = wr.clone(); T.y = Math.max(wr.y, g); const pole = el.clone(); pole.y = Math.max(el.y, ge) + 0.25; twoBoneIK(up, fore, hand, T, pole, 1); hand.getWorldPosition(wr); if (wr.y < g - 0.01) { T.y = g + (g - wr.y); twoBoneIK(up, fore, hand, T, pole, 1); } }
      // the fingers follow the hand: not into the ground
      const mid = H[s + 'HandMiddle3'] ?? H[s + 'HandMiddle1']; if (mid) { const p = mid.getWorldPosition(_v), low = this.floor(p.x, p.z) + 0.015 - p.y; if (low > 0.004) { hand.getWorldPosition(wr); const d = _v2.subVectors(p, wr), ax = V().crossVectors(d, UP); if (ax.lengthSq() > 1e-6) this.turn(hand, ax.normalize(), Math.min(1.2, low / Math.max(0.05, Math.hypot(d.x, d.z)))); } }
      // nothing snaps from one frame to the next
      for (const b of [up, fore, hand]) this.calm(b, 13, dt);
    }
  }
  /** Bone b turns by no more than `rate` rad/s. */
  calm(b, rate, dt) { const q = this.last.get(b); if (!q) { this.last.set(b, b.quaternion.clone()); return; } const max = rate * Math.max(dt, 1 / 240); if (q.angleTo(b.quaternion) > max) { b.quaternion.copy(q.rotateTowards(b.quaternion, max)); b.updateMatrixWorld(true); } else q.copy(b.quaternion); }
  bleed(dt) {
    for (const w of this.wounds) {
      w.t += dt; const run = this.treated ? 0 : this.dead ? Math.exp(-0.05 * Math.max(0, this.deadT)) : 1; w.soak = (w.soak ?? 0) + dt * run * (0.5 + 0.5 * !this.dead);
      if (w.spots) { const s = 1 - Math.exp(-w.soak / (w.region === 'head' ? 5 : 11)); for (const [i, k] of w.spots) this.m.man.blood.set(i, (0.014 + (w.r1 - 0.014) * s) * k); }
      const p = w.b.localToWorld(_v.copy(w.local));
      if (this.low < 0.75 && w.t > 0.25 && (w.drip -= dt) < 0 && !this.roof) { w.drip = rand(0.12, 0.4); drip(p.x + rand(-0.06, 0.06), p.z + rand(-0.06, 0.06), this.pos.y + 0.3); }
      if (!w.pool && this.low > 0.8 && this.phase === 'lie' && !this.roof) w.pool = pool(p, this.floor(p.x, p.z), POOLS[w.region][0], POOLS[w.region][1]);
      w.pool?.grow(dt * run);
    }
  }
  voice(dt, weak) { if (this.dead) return; if ((this.moan -= dt) < 0) { const first = !this.cried; this.cried = true; sfx.pain?.(this.m.pos, first ? 1 : (this.treated ? 0.25 : 0.55) * (1 - 0.6 * weak), this.seed); this.groan = first ? 0.7 : 0.5; this.moan = first ? 1.6 : rand(2.4, 5.5) * (1 + weak) * (this.treated ? 2.2 : 1); } this.groan = Math.max(0, (this.groan ?? 0) - dt); }
  face(dt) {
    const M = this.m.man; if (!M) return; if (!this.dead) { M.update(dt, { mood: 'fear', talk: this.groan > 0 ? 0.9 : 0 }); return; }
    if (!this.eyes) { this.eyes = true; this.lid = rand(0.25, 0.7); } const k = ease(this.deadT / 0.5); M.set('Blink', this.lid * k); M.set('Jaw', 0.32 * k); M.set('Fear', 0.9 * (1 - k)); // (half open, looking nowhere)
  }
}
const SHIFTS = [[0, 0, 0]]; for (const r of [0.3, 0.6]) for (let k = 0; k < 8; k++) SHIFTS.push([r / 0.3, Math.cos(k * Math.PI / 4) * r, Math.sin(k * Math.PI / 4) * r]);

/** The wounded man in reach who can still be helped. */
export function toTreat(p, r = 1.7) { let b = null, d = r; for (const m of casualties.list) { if (!m.hurt?.canTreat || Math.abs(m.pos.y - p.y) > 0.8) continue; const q = Math.hypot(m.body.x - p.x, m.body.z - p.z); if (q < d) { d = q; b = m; } } return b; }
