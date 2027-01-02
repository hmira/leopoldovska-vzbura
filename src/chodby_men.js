// Leopoldovská vzbura — Kapitola 7: the barricaded inmates. Bodies and clips of the crowd (src/strecha_people.js), moved on the
// house's nav grid. The aim of the chapter is to take them alive: a flash or a couple of baton blows and a man gives up.
//   run → hold (behind cover, throws what is at hand) → rush (with a club) → stun (flash) → give (hands up, lies down) → cuffed
import { lieSpot, crowdedAt, DRAG } from './chodby_lie.js';
import { ON, gap, strip, beside, toStrip } from './lie_plan.js';
import { THREE, scene, clamp, damp, smooth } from './core.js';
import { along } from './hoist.js';
import { Person } from './strecha_people.js';
import { V, M, metreUV, findPath, walkable, collide, rnd, pick, sees } from './chodby_build.js';
import { sfx } from './audio.js';
import { Bind } from './chodby_cuff.js';
import { easeJumps } from './nosnap.js';

export const men = [];
export const missiles = [];
const HOLD_LINES = ['Dnu nejdete!', 'Vypadnite, lebo hádžem!', 'My sa nevzdáme!', 'Amnestiu chceme, nie obušky!', 'Zatarasené je! Choďte domov!'];
const GIVE_LINES = ['Dosť! Dosť, vzdávam sa!', 'Nebite! Už ležím!', 'Dobre, dobre, idem na zem.'];
const DOWN_LINES = ['Veď už ležím!', 'Dosť! Ja už nič nerobím!', 'Za čo?! Ležím predsa!', 'Au! Nechajte ma!'];
const RUN_LINES = ['Idú! Zdrhaj!', 'Dozadu, do poslednej!', 'Zavri za mnou!'];
export const hooks = { yell: null, hitPlayer: null, gave: null, player: null, mates: [] };

/** GetUp with the hands bound: how far over the floor the clip leaves him while it leans on its hands (measured on the body, m). */
const KNEEL = [[0.12, 0], [0.16, 0.02], [0.2, 0.004], [0.25, 0.022], [0.29, 0.068], [0.335, 0.03], [0.39, 0]];
const clubGeo = metreUV(new THREE.CylinderGeometry(0.021, 0.017, 0.62, 10), 'wood'), brickGeo = new THREE.BoxGeometry(0.24, 0.065, 0.12), stoolLeg = metreUV(new THREE.BoxGeometry(0.045, 0.45, 0.045), 'wood'), mug = new THREE.CylinderGeometry(0.045, 0.04, 0.09, 14);

/** Nobody treads on the men who lie there: whoever comes over one of them is led off to the side (by `step` metres at most). */
export function besideLying(p, r, step, but = null) {
  for (const m of men) { const g = m !== but && m.pos !== p && m.seg; if (!g) continue; const [a, b] = g, dx = b.x - a.x, dz = b.z - a.z, k = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1), ox = p.x - a.x - dx * k, oz = p.z - a.z - dz * k, d = Math.hypot(ox, oz); if (d >= r || d < 1e-4) continue; const s = Math.min(step, r - d) / d; p.x += ox * s; p.z += oz * s; }
}

/** The way to (x, z) goes over a man on the floor: a point beside his feet or his head to walk to first, or null. */
export function skirt(p, x, z, but = null) {
  const X = x - p.x, Z = z - p.z, D = X * X + Z * Z; if (D < 0.09) return null; let best = null, near = 1e9;
  for (const m of men) {
    const g = m !== but && m.pos !== p && m.seg; if (!g) continue; const [a, b] = g, dx = b.x - a.x, dz = b.z - a.z, c = X * dz - Z * dx; if (Math.abs(c) < 1e-4) continue;
    const s = ((a.x - p.x) * dz - (a.z - p.z) * dx) / c, k = ((a.x - p.x) * Z - (a.z - p.z) * X) / c, l = Math.hypot(dx, dz), e = 0.3 / l; if (s < 0 || s > 1 || k < -e || k > 1 + e || s > near) continue;
    const W = [[a, -1], [b, 1]].map(([q, w]) => ({ x: q.x + dx / l * 0.5 * w, z: q.z + dz / l * 0.5 * w })).map((q) => ({ q, d: Math.hypot(q.x - p.x, q.z - p.z) + Math.hypot(q.x - x, q.z - z) })).filter(({ q }) => walkable(p.x, p.z, q.x, q.z)).sort((u, v) => u.d - v.d)[0]; if (W) { near = s; best = W.q; }
  }
  return best;
}

// his blows (blender/people/fight_clips.py): the share of the clip at which each lands
const BLOWS = { PunchCross: 0.43, PunchHook: 0.48, PunchJab: 0.41, ClubDown: 0.47 };
const ChodbyStun = { last: '' };
export class Con {
  constructor(body, { clone = false, name, x, z, yaw = 0, group, state = 'wait', armed = false, tough = 1, home = null }) {
    this.p = new Person(body, { clone, name }); scene.add(this.p.root); this.name = this.p.name; this.group = group; this.p.pos.set(x, 0, z); this.p.yaw = yaw; this.home = home || { x, z };
    this.state = state; this.t = rnd() * 2; this.hp = 2 + tough; this.nerve = tough; this.path = null; this.repath = 0; this.after = 'hold'; this.throwIn = 0.5 + rnd() * 2; this.alive = true; this.strikeT = -1;
    this.p.root.traverse((m) => { if (m.isMesh) m.frustumCulled = false; });
    // fingers: the clips keep the hands open, whoever fights clenches them (src/fingers.js folds them; turned about the bone's own x they went out sideways)
    this.fingers = []; this.p.root.traverse((b) => { if (b.isBone && /Hand(Index|Middle|Ring|Pinky|Thumb)[123]$/.test(b.name)) this.fingers.push({ b }); }); this.fist = this.p.fists = [0, 0]; this.handRest = [this.p.bones.lHand.quaternion.clone(), this.p.bones.rHand.quaternion.clone()]; this.p.root.updateMatrixWorld(true);
    this.ease = easeJumps(['Left', 'Right'].flatMap((s) => ['Arm', 'ForeArm', 'Hand'].map((n) => this.p.model.getObjectByName('mixamorig' + s + n))), { T: 0.4 }); if (armed) this.arm();
    this.liftTo = this.liftK = this.liftV = 0; men.push(this);
  }
  arm() { if (this.club) return; this.club = new THREE.Mesh(clubGeo, M.wood); this.club.castShadow = true; scene.add(this.club); this.club.visible = this.p.root.visible; }
  get pos() { return this.p.pos; }
  get active() { return !['give', 'cuffed', 'gone', 'civil', 'rise', 'led', 'lane'].includes(this.state); }
  /** Is there a straight way to that point? */
  reach(q) { return !!findPath(this.pos.x, this.pos.z, q.x, q.z); }
  get dangerous() { return this.state === 'hold' || this.state === 'rush'; }
  to(state) { this.state = state; this.t = 0; }
  /** Run somewhere, then do `after`. */
  runTo(x, z, after = 'hold', speed = 3.9) { this.goal = { x, z }; this.after = after; this.speed = speed; this.path = null; this.repath = 0; this.to('run'); }
  move(x, z, dt, speed) {
    this.repath -= dt;
    if (walkable(this.pos.x, this.pos.z, x, z)) this.path = [[x, z]]; else if (!this.path || this.repath <= 0) { this.path = findPath(this.pos.x, this.pos.z, x, z); this.repath = 1; }
    if (!this.path?.length) return true;
    if (this.path.length > 1 && Math.hypot(this.path[0][0] - this.pos.x, this.path[0][1] - this.pos.z) < 0.4) this.path.shift();
    let [a, b] = this.path[0]; if (this.path.length > 1 && this.lane) { const n = this.path[1], l = Math.hypot(n[0] - a, n[1] - b) || 1, x = a - (n[1] - b) / l * this.lane * 0.6, z = b + (n[0] - a) / l * this.lane * 0.6; if (walkable(this.pos.x, this.pos.z, x, z)) { a = x; b = z; } } const by = skirt(this.pos, a, b); if (by) { this.p.walkTo(by.x, by.z, dt, speed); return false; } const there = this.p.walkTo(a, b, dt, speed); if (there && this.path.length > 1) this.path.shift(); return there && this.path.length <= 1;
  }
  /** Falling, lying or getting up he takes more room than his feet: whatever part of him is in a piece of furniture, he slides away from it. */
  clear(dt) {
    const D = V(); this.limbs ||= ['Hips', 'Head', 'LeftFoot', 'RightFoot', 'LeftLeg', 'RightLeg'].map((n) => this.p.model.getObjectByName('mixamorig' + n)); for (const b of this.limbs) { const p = b.getWorldPosition(V()), q = p.clone().setY(0); collide(q, 0.1); const x = q.x - p.x, z = q.z - p.z; if (Math.hypot(x, z) > Math.hypot(D.x, D.z)) D.set(x, 0, z); }
    const l = Math.hypot(D.x, D.z); if (l < 0.01) return; const k = Math.min(1, 1.3 * dt / l), x = this.pos.x + D.x * k, z = this.pos.z + D.z * k; if (walkable(this.pos.x, this.pos.z, x, z)) { this.pos.x = x; this.pos.z = z; }
  }
  /** The flash went off near: k 0…1 how much of it he took. */
  stun(k) {
    if (!this.active) return; this.stunK = k; this.to('stun'); this.stunFor = 3.2 + 4.5 * k + rnd(); this.phase = -1;
    // each in his own way and his own moment: three of them flinched in one frame with one clip, like one man in three mirrors
    this.stunIn = 0.02 + 0.2 * rnd() * (1.3 - k); this.cowerAt = 0.6 + 0.55 * rnd(); const c = ['HitSmallFront', 'Flinch', 'HitSmallFrontM'].filter((n) => this.p.clips[n] && n !== ChodbyStun.last); this.stunClip = ChodbyStun.last = c[Math.floor(rnd() * c.length)] || 'Flinch';
    this.hp -= 1.5 * k;
  }
  /** The bang from behind cover: no flash in the eyes, but he starts, loses the throw and keeps his head down for a moment. */
  rattle(k) {
    if (this.state !== 'hold' && this.state !== 'back') return; this.to('hold'); this.throwT = 0; this.standT = 0; this.throwIn = Math.max(this.throwIn, 1.6 + 2.4 * k + rnd()); this.jolt = this.p.play('Flinch', { once: true, fade: 0.07 }) * 0.9 || 0.8;
  }
  /** A blow of a baton (or the shield) from `from`. */
  hurt(n, from, shove = 0.25) {
    if (['cuffed', 'give', 'civil', 'rise', 'led', 'lane'].includes(this.state)) return false; if (this.cover > 0 && shove < 0.5) { this.cover = 0; this.beatT = 0; this.cool = Math.min(this.cool ?? 1, 0.35); sfx.impact(V(this.pos.x, 1.4, this.pos.z), 'wood'); n *= 0.25; if (this.hp - n > 0) { this.hp -= n; this.p.play('Flinch', { once: true, fade: 0.06, speed: 1.5 }); return 'cover'; } } this.hp -= n; const p = this.p, a = Math.atan2(from.x - this.pos.x, from.z - this.pos.z) - p.yaw, s = Math.sin(a);
    const big = this.hp <= 0; p.play((big ? 'HitLarge' : 'HitSmall') + (Math.abs(s) > 0.7 ? (s > 0 ? 'L' : 'R') : Math.cos(a) > 0 ? 'Front' : 'Back'), { once: true, fade: 0.08 });
    const d = Math.hypot(this.pos.x - from.x, this.pos.z - from.z) || 1; this.push = V((this.pos.x - from.x) / d, 0, (this.pos.z - from.z) / d).multiplyScalar(shove * 6);
    if (big) this.give(); else { this.to('hit'); } return true;
  }
  /** A blow at a man who already lies: he covers his head and will not give his hands for a while; nothing is gained by it. */
  beat(from) {
    this.beaten = (this.beaten || 0) + 1; this.jerk = 1; const d = Math.hypot(this.pos.x - from.x, this.pos.z - from.z) || 1; this.push = V((this.pos.x - from.x) / d, 0, (this.pos.z - from.z) / d).multiplyScalar(0.45);
    if (this.bind) this.bind.shake = 1; if (this.state === 'give') { this.balk = Math.min(10, Math.max(0, this.balk || 0) + 4); if (this.bind && !this.bind.side.some((o) => o.clicked)) this.bind = null; if (this.phase >= 4 && !this.bind) this.p.play('ProneHands', { fade: 0.18 }); }
    if (rnd() < 0.8) hooks.yell?.(this, pick(DOWN_LINES));
  }
  /** Struck while he is giving himself up, on his feet or on his knees: he goes down on the tiles where he is (forward on his hands, or sideways away
      from the blow, where there is room for it) and from there puts his hands on his head. false: he lies already. */
  knock(from) {
    if (this.state !== 'give' || this.phase >= 4 || this.fell) return false; const p = this.p, gd = p.actName === 'GetDown' ? p.act.time : 0; if (this.phase === 3 && gd > 2.75) return false;
    const up = this.phase < 3 || gd < 0.75, a = Math.atan2(from.x - this.pos.x, from.z - this.pos.z) - p.yaw, s = Math.sin(a), side = (k) => crowdedAt(this.pos.x + Math.cos(p.yaw) * 0.7 * k - Math.sin(p.yaw) * 0.6, this.pos.z - Math.sin(p.yaw) * 0.7 * k - Math.cos(p.yaw) * 0.6, p.yaw, 1.5) < 1;
    const n = up ? 'StandFall' : s < -0.6 && side(1) ? 'KneelFallSide' : s > 0.6 && side(-1) ? 'KneelFallSideM' : 'KneelFall'; if (!p.clips[n]) return false;
    // (the blow turns him as he falls, so that he does not land across somebody who lies there)
    if (up) { const near = others(this).map(([h, f]) => ({ ax: f.x, az: f.z, bx: h.x, bz: h.z, yaw: Math.atan2(h.x - f.x, h.z - f.z) })); let b = null; for (let i = 0; i <= 8; i++) for (const k of i ? [1, -1] : [1]) { const y = p.yaw + k * i * 0.2, c = i * 0.12 + beside(strip(this.pos.x, this.pos.z, y), near) + crowdedAt(this.pos.x, this.pos.z, y) * 1.5; if (!b || c < b.c) b = { c, y }; } this.fallYaw = b.y; }
    this.lie = strip(this.pos.x, this.pos.z, up ? this.fallYaw : p.yaw); this.phase = 3; this.fell = true; this.turnTo = null; this.wait = this.t + p.play(n, { once: true, fade: up ? 0.12 : 0.16 }) * 0.97; this.balk = Math.max(this.balk || 0, 1.2); hooks.yell?.(this, pick(DOWN_LINES)); return true;
  }
  give() { if (!this.active) return; this.fell = false; this.lie = null; this.tries = 0; this.turnTo = null; this.mark = null; this.duel = false; hooks.fell?.(this); const blind = this.state === 'stun'; this.to('give'); this.phase = 0; this.dropClub(); hooks.gave?.(this); if (rnd() < 0.7) hooks.yell?.(this, blind && rnd() < 0.5 ? 'Nič nevidím! Nič nevidím!' : pick(GIVE_LINES)); }
  /** Behind his cover: shouts, waves them closer, paces on the spot; the guard goes up only when they are near. Everybody in his own time. */
  stand(dt, fd) {
    const p = this.p, near = fd < 4.4; this.standT = (this.standT ?? 0) - dt; if (this.standT > 0 && near === this.wasNear) return; this.wasNear = near;
    const n = near ? 'IdleBox' : pick(this.tight() ? ['Idle', 'IdleTalk', 'IdleBox'] : ['Beckon', 'Taunt', 'IdleTalk', 'Idle', 'IdleBox']), was = p.actName; p.play(n, { fade: 0.35, speed: 0.85 + rnd() * 0.3 });
    if (n !== was && p.act && !['Taunt', 'Beckon'].includes(n)) p.act.time = rnd() * p.act.getClip().duration; this.standT = near ? 3 + rnd() * 3 : 1.8 + rnd() * 2.6;
  }
  /** The small of his back, where the cuffs go on. */
  small() { const B = this.p.bones; return B.hips.getWorldPosition(V()).lerp(B.spine.getWorldPosition(V()), 0.45); }
  /** Lying: from his left side to his right, and away from the floor out of his back. */
  across() { const b = (n) => this.p.model.getObjectByName('mixamorig' + n).getWorldPosition(V()), v = b('RightArm').sub(b('LeftArm')); v.y = 0; return v.normalize(); }
  along() { const B = this.p.bones, v = (B.neck || B.head).getWorldPosition(V()).sub(B.hips.getWorldPosition(V())); v.y = 0; return v.normalize(); }
  back() { const B = this.p.bones, up = (B.neck || B.head).getWorldPosition(V()).sub(B.hips.getWorldPosition(V())).normalize(), b = V().crossVectors(this.across(), up); if (b.y < 0) b.negate(); return b.normalize(); }
  /** Turning (and, where it is tight, stepping) to the place where he will lie: off slowly, settling slowly. true once he is there. */
  turnIn(dt) {
    const T = this.turnTo, d = Math.atan2(Math.sin(T.yaw - this.p.yaw), Math.cos(T.yaw - this.p.yaw)), w = 4.2; this.turnV = clamp((this.turnV + w * w * d * dt) / (1 + 2 * w * dt), -2.6, 2.6); this.p.yaw += this.turnV * dt;
    const dx = T.x - this.pos.x, dz = T.z - this.pos.z, l = Math.hypot(dx, dz), v = this.goV = Math.min((this.goV || 0) + 2 * dt, 0.75, l * 2.6); if (l > 0.01) { this.pos.x += dx / l * v * dt; this.pos.z += dz / l * v * dt; } T.for = (T.for || 0) + dt; return (Math.abs(d) < 0.06 && l < 0.06) || T.for > 9;
  }
  /** Dragged by the ankles: his shins come up from the knees, both ankles to the height of the hands that hold them (liftTo 0…1), a little closer together. */
  liftLegs(dt) {
    const w = 7; this.liftV += (w * w * (this.liftTo - this.liftK) - 2 * w * this.liftV) * dt; this.liftK = clamp(this.liftK + this.liftV * dt, 0, 1.05); const g = (n) => this.p.model.getObjectByName('mixamorig' + n), L = new THREE.Vector3(Math.cos(this.p.yaw), 0, -Math.sin(this.p.yaw)), q = new THREE.Quaternion(), P = new THREE.Quaternion(); this.legQ = []; this.p.root.updateMatrixWorld(true);
    for (const s of ['Left', 'Right']) {
      const th = g(s + 'UpLeg'), sh = g(s + 'Leg'), ft = g(s + 'Foot'), k = sh.getWorldPosition(V()), a = ft.getWorldPosition(V()), len = k.distanceTo(a), side = s === 'Left' ? 1 : -1; this.legQ.push([sh, sh.quaternion.clone()], [ft, ft.quaternion.clone()]);
      const mid = V(this.pos.x, 0, this.pos.z), to = a.clone(), up = Math.min(len * 0.86, DRAG.up - k.y), F = V(Math.sin(this.p.yaw), 0, Math.cos(this.p.yaw)), x = side * 0.13, kx = k.clone().sub(mid).dot(L), dx = clamp(x - kx, -0.2, 0.2); to.copy(k).addScaledVector(V(0, 1, 0), up).addScaledVector(L, dx).addScaledVector(F, -Math.sqrt(Math.max(0.001, len * len - up * up - dx * dx)));
      const from = a.sub(k).normalize(), dir = to.sub(k).normalize(); q.setFromUnitVectors(from, from.clone().lerp(dir, this.liftK).normalize()); sh.parent.getWorldQuaternion(P); sh.quaternion.premultiply(P.clone().invert().multiply(q).multiply(P)); void th; sh.updateMatrixWorld(true);
    }
  }
  /** Lying on the floor: from his head to his feet, for whoever has to go round him; null when he does not lie. */
  get seg() {
    if (!(this.state === 'cuffed' || (this.state === 'give' && this.phase >= 4)) || !this.p.root.visible) return null; const n = performance.now(); if (this.segA && n - this.segT < 400 && this.segP === this.pos.x + this.pos.z) return this.segA; this.segT = n; this.segP = this.pos.x + this.pos.z;
    const b = (q) => this.p.model.getObjectByName('mixamorig' + q).getWorldPosition(V()); return (this.segA = [b('Head'), b('LeftFoot').lerp(b('RightFoot'), 0.5)]);
  }
  /** The floor that is his: where he lies, or from the moment he puts his hands up where he is going to lie. So the next one lies down beside him, not across him. */
  get place() { if (this.state === 'give' && this.phase < 4) { const q = this.lie; return q ? [V(q.bx, 0, q.bz), V(q.ax, 0, q.az)] : null; } return this.seg; }
  /** Somebody who is giving himself up too still stands where he is about to lie. */
  inMyPlace() { return !!this.lie && men.some((o) => o !== this && o.state === 'give' && o.phase < 3 && toStrip(this.lie, o.pos.x, o.pos.z) < 0.4); }
  /** He gives his hands behind his back (src/chodby_cuff.js); whoever cuffs him takes the wrists on their way. */
  offer() { if (!this.bind && !(this.balk > 0)) { this.bind = new Bind(this.p); if (this.p.actName !== 'Prone') this.p.play('Prone', { fade: 0.3 }); } }
  clench(dt) {
    const angry = ['hold', 'rush', 'hit', 'run'].includes(this.state) && !(this.throwT > 0) || this.state === 'back' && this.p.actName === 'IdleBox'; this.fist[0] = damp(this.fist[0], angry ? 1 : 0, 7, dt); this.fist[1] = damp(this.fist[1], this.club ? 0.78 : this.ammo ? 0.5 : angry ? 1 : 0, this.ammo ? 14 : 7, dt);
  }
  /** No room for spread arms: a wall or a door frame at his side. */
  /** Room for the foot that he puts forward, not only for his body (not where he is wedged in: there he shuffles). */
  toes() { const r = 0.17 * (this.wedged ?? 1), a = this.p.yaw; if (r < 0.02) return; for (const s of [-1, 1]) { const q = V(this.pos.x + Math.sin(a) * r + Math.cos(a) * 0.09 * s, 0, this.pos.z + Math.cos(a) * r - Math.sin(a) * 0.09 * s), x = q.x, z = q.z; collide(q, 0.19); this.pos.x += (q.x - x) * 0.5; this.pos.z += (q.z - z) * 0.5; } }
  tight() { const a = this.p.yaw; for (const s of [-1, 1]) { const q = V(this.pos.x + Math.cos(a) * 0.62 * s, 0, this.pos.z - Math.sin(a) * 0.62 * s), x = q.x, z = q.z; collide(q, 0.12); if (Math.abs(q.x - x) + Math.abs(q.z - z) > 0.005) return true; } return false; }
  dropClub() { if (!this.club) return; const c = this.club; this.club = null; missiles.push({ m: c, v: V((rnd() - 0.5) * 1.5, 0.5, (rnd() - 0.5) * 1.5), w: V(3, 1, 4), spent: true, r: 0.02, n: 0, t: 0 }); }
  /** How hard he will wrench himself when the cuffs go on: his nature, the blows he got, and whether anybody holds him down. */
  get temper() { return clamp(({ brawler: 0.7, guard: 0.6, flanker: 0.45, thrower: 0.3, waverer: 0 }[this.role] ?? 0.35) + 0.15 * Math.min(2, this.beaten || 0) - (this.fought || 0) * 0.5, 0, 0.9); }
  /** He tore himself out of the hold: whatever was closed on him comes off with the policeman's grip. */
  breakFree() { this.bind?.hide(); this.bind = null; this.p.bound = false; this.taken = null; this.fought = (this.fought || 0) + 1; this.hp = Math.max(this.hp, 1.3); this.springUp('rush'); }
  /** Up from the floor in a hurry, then `after`. */
  springUp(after) { this.to('spring'); this.springTo = after; this.wait = this.p.play('GetUp', { once: true, fade: 0.2, speed: 1.9 }) * 0.94; }
  /** Raised to his feet with his hands bound; then he is led ('led': src/chodby_out.js moves him). */
  raise(after = 'led') { this.to('rise'); this.riseTo = after; this.wait = this.p.play('GetUp', { once: true, fade: 0.35, speed: 1.25 }) * 0.97; }
  vanish() { this.to('gone'); this.p.root.visible = false; this.bind?.hide(); if (this.club) this.club.visible = false; }
  cuff() { if (this.state === 'cuffed') return; this.balk = 0; this.to('cuffed'); this.offer(); }
  /** What he is about to throw, already in his hand: a brick, a leg of a stool or a mug. */
  load() { if (this.ammo) return; const kind = rnd(), m = kind < 0.4 ? new THREE.Mesh(brickGeo, M.brick) : kind < 0.75 ? new THREE.Mesh(stoolLeg, M.wood) : new THREE.Mesh(mug, M.porcelain); m.castShadow = true; m.userData.palm = kind < 0.4 ? 0.062 : kind < 0.75 ? 0.035 : 0.052; scene.add(m); this.ammo = m; this.holdAmmo(); }
  holdAmmo() {
    const h = this.p.bones.rHand; h.updateWorldMatrix(true, true); const q = h.getWorldQuaternion(new THREE.Quaternion()), fing = V(0, 1, 0).applyQuaternion(q), at = (n) => this.fingers.find((f) => f.b.name.endsWith(n)).b.getWorldPosition(V()), row = at('RightHandPinky1').sub(at('RightHandIndex1')).normalize(), palm = V().crossVectors(fing, row).normalize();
    this.ammo.position.copy(h.getWorldPosition(V())).addScaledVector(fing, 0.085).addScaledVector(palm, this.ammo.userData.palm);
    // its long side across the palm, its flat side on it
    const box = this.ammo.geometry === brickGeo, X = box ? row : V().crossVectors(row, palm), Y = box ? palm : row; this.ammo.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, V().crossVectors(X, Y)));
  }
  dropAmmo() { const m = this.ammo; this.ammo = null; if (!this.p.root.visible) { scene.remove(m); return; } missiles.push({ m, v: V((rnd() - 0.5), 0.3, (rnd() - 0.5)), w: V(2, 1, 3), spent: true, r: 0.04, n: 0, t: 0 }); }
  throwAt(target) {
    this.load(); const m = this.ammo, h = m.position.clone(); this.ammo = null;
    const t = clamp(h.distanceTo(target) / 9.5, 0.3, 1.1), v = target.clone().sub(h).divideScalar(t); v.y += 0.5 * 9.8 * t; v.x += (rnd() - 0.5) * 0.7; v.z += (rnd() - 0.5) * 0.4; missiles.push({ m, v, w: V(rnd() * 14 - 7, rnd() * 10 - 5, rnd() * 14 - 7), r: 0.05, n: 0, t: 0 }); sfx.whistle(h);
  }
  update(dt) {
    const p = this.p, P = hooks.player; this.t += dt; if (this.push) { this.pos.addScaledVector(this.push, dt); this.push.multiplyScalar(Math.exp(-7 * dt)); if (this.push.lengthSq() < 0.01) this.push = null; }
    // whom he minds: his own opponent (src/chodby_tactics.js), but first of all whoever stands over him
    if (this.balk > 0) this.balk -= dt; let foe = P.pos, fd = Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z), mate = null; const T = this.mark; if (T && T !== P) { mate = T; foe = T.pos; fd = Math.hypot(foe.x - this.pos.x, foe.z - this.pos.z); }
    if (!this.duel && fd > 1.9) for (const m of [P, ...hooks.mates]) { const d = Math.hypot(m.pos.x - this.pos.x, m.pos.z - this.pos.z); if (d < 1.6 && d < fd && !(m === P && P.duel && P.duel.active)) { fd = d; foe = m.pos; mate = m === P ? null : m; } }
    switch (this.state) {
      case 'wait': p.play(this.idle || 'Idle'); break;
      case 'civil': p.play(this.idle || 'Cower'); break;
      case 'run': if (this.move(this.goal.x, this.goal.z, dt, this.speed) || this.t > 14) { this.to(this.after); if (this.after === 'gone') { p.root.visible = false; if (this.club) this.club.visible = false; } } break;
      case 'hold': {
        p.face(foe.x, foe.z, dt, 6); const see = sees(V(this.pos.x, 1.9, this.pos.z), V(foe.x, 1.9, foe.z)) && fd < 13; this.throwIn -= dt * (see ? 1 : 0); if (this.jolt > 0) { this.jolt -= dt; break; }
        if (this.throwT > 0) { this.throwT -= dt; if (!this.thrown && p.actName === 'Throw' && p.clipT > 0.525) { this.thrown = true; this.throwAt(V(foe.x, 1.35, foe.z)); } if (this.throwT <= 0) this.standT = 0; }
        else if (this.throwIn <= 0 && !this.club) { this.throwIn = 2.4 + rnd() * 3.4; this.thrown = false; this.throwT = p.play('Throw', { once: true, fade: 0.15, speed: 1.25 }) * 0.95; this.load(); if (rnd() < 0.4) hooks.yell?.(this, pick(HOLD_LINES)); }
        else this.stand(dt, fd);
        if (fd < (this.role === 'guard' ? 2.6 : 3.2) && !(this.throwT > 0) && walkable(this.pos.x, this.pos.z, foe.x, foe.z)) this.to(this.duel || (this.turn !== false && (this.nerve > 0.8 || this.club)) ? 'rush' : 'back');
        break; }
      case 'back': { const dx = this.pos.x - foe.x, dz = this.pos.z - foe.z, l = Math.hypot(dx, dz) || 1; p.play(this.tight() ? 'IdleBox' : 'BackOff'); p.face(foe.x, foe.z, dt, 8); this.pos.x += dx / l * 0.9 * dt; this.pos.z += dz / l * 0.9 * dt; if (this.t > 1.6 && fd < 2) { if (rnd() < 0.5) this.give(); else this.to('rush'); } else if (fd > 4.5) this.to('hold'); break; }
      case 'rush':
        if (this.strikeT >= 0) { this.strikeT += dt; p.face(foe.x, foe.z, dt, 7); if (!this.struck && (p.actName === this.blow ? p.clipT > BLOWS[this.blow] - 0.02 : this.strikeT > 0.5)) { this.struck = true; if (fd < 1.55) { if (mate) { sfx.tileShield(mate.pos); mate.hitBy?.(this); } else hooks.hitPlayer?.(this.club ? 16 : 10, this.pos); } } if (this.strikeT > (this.blowT || 1.05)) { this.strikeT = -1; this.cool = 0.7 + rnd() * 1.2; this.beatT = 0; this.want = 1.6; } }
        else if (this.turn === false && !this.duel && !mate?.busyWith && fd > 1.3) this.to('hold');          // somebody else is at that man already
        else if (fd > (this.close ? 1.9 : 1.35)) {          // not in a line: he comes in an arc, on his own side
          this.close = false; const w = clamp((fd - 1.4) / 3, 0, 1) * 0.9 * (this.hand || 1), nx = -(foe.z - this.pos.z) / fd, nz = (foe.x - this.pos.x) / fd, tx = foe.x + nx * w, tz = foe.z + nz * w, ok = walkable(this.pos.x, this.pos.z, tx, tz);
          this.move(ok ? tx : foe.x, ok ? tz : foe.z, dt, 3.3 * (this.pace || 1)); if (this.t > 9) this.to('hold');
        } else {          // face to face: he goes round his man, steps in and out, covers himself, and strikes when he thinks he can
          this.close = true; p.play('IdleBox', { at: 4.7, fade: 0.25 }); p.face(foe.x, foe.z, dt, 9); this.cool = (this.cool ?? 0.35) - dt; this.beatT = (this.beatT ?? 0) - dt; if (this.beatT <= 0) { this.beatT = 0.7 + rnd() * 1.1; if (rnd() < 0.3) this.hand = -(this.hand || 1); this.want = this.cool < 0.5 ? 1.1 : 1.25 + rnd() * 0.55; this.cover = rnd() < (this.duel ? 0.45 : 0.25) ? 0.9 : 0; }
          this.cover = Math.max(0, (this.cover || 0) - dt); const ux = (this.pos.x - foe.x) / (fd || 1), uz = (this.pos.z - foe.z) / (fd || 1), v = (this.hand || 1) * 0.55 * (this.pace || 1), r = clamp((this.want || 1.2) - fd, -1, 1) * 1.6; this.pos.x += (-uz * v + ux * r) * dt; this.pos.z += (ux * v + uz * r) * dt;
          if (this.cool <= 0 && fd < 1.4 && !(this.cover > 0)) { this.strikeT = 0; this.struck = false; this.blow = this.club ? 'ClubDown' : pick(['PunchCross', 'PunchCross', 'PunchHook', 'PunchHook', 'PunchJab'].filter((n) => n !== this.blow || rnd() < 0.3)) || 'PunchCross'; this.blowT = p.play(this.blow, { once: true, fade: this.club ? 0.24 : 0.15, speed: 1.05 + rnd() * 0.2 }) * 0.93; }
        }
        break;
      case 'hit': if (this.t > 0.75) this.to(this.hp < 1.2 && rnd() < 0.5 ? 'back' : 'rush'); break;
      case 'stun':
        if (this.phase === -1 && this.t > this.stunIn) { this.phase = 0; p.play(this.stunClip, { once: true, fade: 0.16, speed: 0.85 + 0.3 * rnd() }); }
        if (this.phase === 0 && this.t > this.cowerAt + this.stunIn) { this.phase = 1; p.play('Cower', { fade: 0.65, speed: 0.85 + 0.3 * rnd() }); }
        if (this.t > this.stunFor) { if (this.tenacious) { this.tenacious = false; this.hp = Math.max(this.hp, 2); this.to('wait'); this.idle = 'IdleBox'; } else if (rnd() < 0.45 + 0.5 * this.stunK || this.hp < 1) this.give(); else this.to(rnd() < 0.5 ? 'back' : 'rush'); } break;
      case 'give':
        if (this.phase === 0) { this.phase = 1; this.wait = this.p.actName.startsWith('Hit') ? 0.6 : 0; }
        if (this.phase === 1 && this.t > this.wait) { this.phase = 2; p.play('HandsUp', { fade: 0.35 }); this.wait = this.t + 1.3 + rnd(); const T = this.turnTo = lieSpot(this, { lying: others(this), people: hooks.cops?.() || [] }); this.lie = strip(T.x, T.z, T.yaw); this.turnV = 0; this.waitT = 0; }
        if (this.phase === 2 && this.turnTo && !this.turnIn(dt)) this.wait = Math.max(this.wait, this.t + 0.35);          // hands up, he turns to where there is room for him to lie
        else if (this.phase === 2 && this.t > this.wait && this.inMyPlace() && (this.waitT += dt) < 3) this.wait = this.t + 0.1;          // …and waits until the other one is out of it
        if (this.phase === 2 && this.t > this.wait && (this.tries = (this.tries || 0) + 1) < 4) {          // (pushed aside on the way, or somebody was knocked down there meanwhile: he looks once more)
          const st = strip(this.pos.x, this.pos.z, this.p.yaw); if (others(this).some(([h, f]) => gap(st, { ax: f.x, az: f.z, bx: h.x, bz: h.z }) < ON)) { const T = this.turnTo = lieSpot(this, { lying: others(this), people: hooks.cops?.() || [] }); this.lie = strip(T.x, T.z, T.yaw); this.turnV = 0; if (Math.hypot(T.x - this.pos.x, T.z - this.pos.z) > 0.06 || Math.abs(Math.sin((T.yaw - this.p.yaw) / 2)) > 0.04) this.wait = this.t + 0.1; }
        }
        if (this.phase === 2 && this.t > this.wait) { this.lie = strip(this.pos.x, this.pos.z, this.p.yaw); this.phase = 3; this.turnTo = null; this.goV = 0; this.wait = this.t + p.play('GetDown', { once: true, fade: 0.35 }) * 0.96; }
        if (this.phase === 3 && this.fallYaw != null) { const d = Math.atan2(Math.sin(this.fallYaw - p.yaw), Math.cos(this.fallYaw - p.yaw)); p.yaw += d * (1 - Math.exp(-7 * dt)); if (Math.abs(d) < 0.02) this.fallYaw = null; }
        if (this.phase === 3 && this.t > this.wait) { this.fallYaw = null; this.phase = 4; this.alone = 0; p.play('Prone', { fade: 0.4 }); }
        if (this.phase === 5) {          // nobody minds him: he lifts himself, slowly, looking round; a shout or a step nearer and he lies again
          if (this.t > this.wait) { this.to('hold'); this.mark = null; this.hp = Math.max(this.hp, 1.3); this.throwIn = 3; hooks.yell?.(this, 'Nikto sa nedíva!'); this.to('rush'); }
        } break;
      case 'spring': if (this.t > this.wait) this.to(this.springTo || 'rush'); break;
      case 'rise': if (this.t > this.wait) { this.to(this.riseTo || 'led'); p.play('Idle', { fade: 0.3 }); } break;
      case 'led': case 'lane': this.ctl?.(dt); break;
    }
    if (['give', 'rise', 'spring', 'hit'].includes(this.state) && !(this.state === 'give' && this.taken)) this.clear(dt);
    if (['led', 'lane'].includes(this.state) || (this.state === 'give' && this.phase < 3)) { if (this.state === 'give') for (const o of men) if (o !== this && o.state === 'give' && o.phase < 4) { const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d = Math.hypot(dx, dz); if (d < 0.5 && d > 0.001) { const k = Math.min(0.5 - d, 1.2 * dt); this.pos.x += dx / d * k; this.pos.z += dz / d * k; } } collide(this.pos, 0.24); if (this.state === 'led' && !this.fallen) this.toes(); } else if (!['give', 'cuffed', 'civil', 'gone', 'rise', 'spring'].includes(this.state) || this.push) { collide(this.pos, 0.28); for (const o of men) if (o !== this && o.active && o.state !== 'gone') { const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d = Math.hypot(dx, dz); if (d < 0.6 && d > 0.001) { this.pos.x += dx / d * (0.6 - d) * 0.3; this.pos.z += dz / d * (0.6 - d) * 0.3; } else if (d < 1.25) { const k = (1.25 - d) * 0.9 * dt; this.pos.x += dx / d * k; this.pos.z += dz / d * k; } } }
    if (['led', 'lane', 'run', 'rush', 'hold', 'back'].includes(this.state) && !this.fallen) besideLying(this.pos, 0.42 * (this.state === 'led' ? this.wedged ?? 1 : 1), 1.7 * dt); { const u = this.bind && p.actName === 'GetUp' && p.act ? p.act.time / p.act.getClip().duration : 0; this.pos.y = -along(KNEEL, u); }          // (the clip pushes itself up by the hands: with them behind his back his knees bear him)
    const sp = p.bones.spine; if (this.spineQ) { sp.quaternion.copy(this.spineQ); this.spineQ = null; } if (this.neckQ) { p.bones.neck.quaternion.copy(this.neckQ); this.neckQ = null; } p.steps = this.state === 'rush' && (p.actName === 'IdleBox' || p.actName in BLOWS); p.update(dt);
    if (this.jerk > 0) { this.jerk -= dt * 2.6; const j = Math.max(0, this.jerk); this.spineQ = sp.quaternion.clone(); sp.rotateX(-0.3 * Math.sin(j * Math.PI) * j); sp.rotateY(0.14 * Math.sin(j * 7) * j); }
    if (Math.abs(this.yank || 0) > 0.01) { this.spineQ ??= sp.quaternion.clone(); sp.rotateY(-0.85 * this.yank); sp.rotateZ(-0.24 * this.yank); sp.rotateX(0.16 * Math.abs(this.yank)); }          // he wrenches the shoulder out from under the hand
    if (this.sag > 0) { this.sag = Math.max(0, this.sag - dt * 1.3); this.spineQ ??= sp.quaternion.clone(); sp.rotateX(0.35 * Math.sin(Math.PI * this.sag ** 0.6)); }
    if (this.bind?.liftK > 0.01) { this.spineQ ??= sp.quaternion.clone(); sp.rotateX(0.17 * this.bind.liftK); }          // the cuffs held up behind him tip him a little forward
    if (this.legQ) { for (const [b, q] of this.legQ) b.quaternion.copy(q); this.legQ = null; }
    if (Math.abs(this.liftTo - this.liftK) > 1e-3 || this.liftK > 1e-3) this.liftLegs(dt);
    if (this.bow || this.glance) {          // led with his head down; or looking about for a way out
      const nk = p.bones.neck; if (nk) { this.neckQ = nk.quaternion.clone(); nk.rotateX(0.38 * (this.bow || 0)); nk.rotateZ(this.tilt || 0); nk.rotateY(this.glance || 0); } if (this.bow) { this.spineQ ??= sp.quaternion.clone(); sp.rotateX(0.16 * this.bow); }
    }
    this.clench(dt); if (this.bind) { p.bound = true; this.bind.update(dt); if (this.bind.over) { this.bind = null; p.bound = false; } }
    this.ease(dt, !(this.bind || ['give', 'cuffed', 'rise', 'spring', 'led', 'lane'].includes(this.state)));          // hands taken, let go, thrown out in a fall: the arms never jump
    if (this.bind) { if (this.state === 'cuffed' && this.bind.home) for (const i of [1, 0]) if (!this.bind.side[i].clicked) { this.bind.click(i); break; } } if (this.club) this.holdClub(); if (this.ammo) { if (this.state === 'hold' && this.throwT > 0 && !(this.jolt > 0)) this.holdAmmo(); else this.dropAmmo(); }
  }
  get down() { return this.state === 'cuffed' || this.fallen || this.state === 'rise' || (this.state === 'give' && this.phase >= 3); }
  holdClub() {
    // gripped across the palm, pointing up and out in front of him; in a blow it follows the forearm
    const B = this.p.bones, h = B.rHand; h.updateWorldMatrix(true, false); const p = h.getWorldPosition(V()), fing = V(0, 1, 0).applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion())), yaw = this.p.yaw, F = V(Math.sin(yaw), 0, Math.cos(yaw)), R = V(-F.z, 0, F.x);
    const d = this.strikeT >= 0 ? p.clone().sub(h.parent.getWorldPosition(V())).normalize().multiplyScalar(0.9).addScaledVector(UPV, 0.45).addScaledVector(F, 0.35) : V().addScaledVector(UPV, 0.72).addScaledVector(F, 0.55).addScaledVector(R, 0.5);
    // it lies in the palm, not through the middle of the hand (it came out of its back): the palm's side from the knuckles, pinky → index
    const K = this.knuck ??= ['Index1', 'Pinky1'].map((n) => this.p.model.getObjectByName('mixamorigRightHand' + n)), palm = V(); if (K[0] && K[1]) palm.subVectors(K[0].getWorldPosition(V()), K[1].getWorldPosition(V())).cross(fing).normalize();
    d.addScaledVector(palm, -d.dot(palm)).addScaledVector(fing, -0.75 * d.dot(fing)).normalize(); this.clubD = (this.clubD || d.clone()).lerp(d, 0.35).normalize();
    this.club.quaternion.setFromUnitVectors(UPV, this.clubD); this.club.position.copy(p).addScaledVector(fing, 0.088).addScaledVector(palm, 0.034).addScaledVector(this.clubD, 0.2);
  }
}
const UPV = V(0, 1, 0), others = (m) => men.filter((o) => o !== m).map((o) => o.place).filter(Boolean);

/** Things in the air: thrown at the unit, then lying about. */
export function updateMissiles(dt) {
  const P = hooks.player;
  for (let i = missiles.length - 1; i >= 0; i--) {
    const b = missiles[i]; b.t += dt; b.v.y -= 9.8 * dt; const prev = b.m.position.clone(); b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += b.w.x * dt; b.m.rotation.y += b.w.y * dt; b.m.rotation.z += b.w.z * dt;
    if (!b.spent) {
      const e = P.pos, d = Math.hypot(b.m.position.x - e.x, b.m.position.z - e.z);
      if (d < 0.5 && b.m.position.y < 1.85 && b.m.position.y > 0.2) { b.spent = true; b.v.multiplyScalar(-0.2); hooks.hitPlayer?.(12, prev, true); }
      for (const m of hooks.mates) if (Math.hypot(b.m.position.x - m.pos.x, b.m.position.z - m.pos.z) < 0.4 && b.m.position.y < 1.8 && !b.spent) { b.spent = true; b.v.multiplyScalar(-0.2); sfx.tileShield(m.pos); }
    }
    const q = V(b.m.position.x, 0, b.m.position.z), o = q.clone(); if (b.m.position.y < 3 && b.t > 0.25) { collide(q, 0.05); if (q.distanceToSquared(o) > 1e-6 && b.m.position.y < 1.9) { const n = q.clone().sub(o).normalize(), k = b.v.dot(n); if (k < 0) { b.v.addScaledVector(n, -1.35 * k); sfx.impact(b.m.position, 'wood'); b.spent = true; } b.m.position.x = q.x; b.m.position.z = q.z; } }
    if (b.m.position.y < b.r) { b.m.position.y = b.r; if (Math.abs(b.v.y) > 1) sfx.impact(b.m.position, 'wood'); b.v.y *= -0.28; b.v.x *= 0.6; b.v.z *= 0.6; b.w.multiplyScalar(0.5); b.spent = true; if (++b.n > 4) { b.m.rotation.set(Math.PI / 2 * Math.round(b.m.rotation.x / (Math.PI / 2)), b.m.rotation.y, Math.PI / 2 * Math.round(b.m.rotation.z / (Math.PI / 2))); missiles.splice(i, 1); } }
  }
}
export { RUN_LINES, damp };
