// Leopoldovská vzbura — Kapitola 7, the end of it: how the inmates get out of the house. Two ways so far:
//   Relay   the men taken behind the last door are led out one by one, from hand to hand (src/chodby_relay.js)
//   Lane    those who gave up in the cells run out between two rows of policemen who shout at them: do not stop, run
// In the lane the player is there to watch. Nobody does anything out of nothing: whoever is up to something shows it first (he looks round,
// slows down, works at his wrists), and a look, a shout [R] or a hand on his shoulder [E] in time is enough. Blows at those who only do
// as they are told are counted against him. A new way: a class with the same methods (update, action, shout, struck, hud, done).
import { clamp, damp } from './core.js';
import { V, rnd, pick, walkable, findPath, sees, EXIT } from './chodby_build.js';
import { Bind } from './chodby_cuff.js';
import { play } from './chodby_sound.js';
import { sfx } from './audio.js';
import { Hoist, pulled } from './hoist.js';

export const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** A way through the house by its middle; where a straight piece is not free, round it by the nav grid. */
export class Track {
  constructor(points) {
    const L = [points[0]]; for (const q of points.slice(1)) { const a = L[L.length - 1]; if (walkable(a[0], a[1], q[0], q[1])) L.push(q); else for (const s of findPath(a[0], a[1], q[0], q[1]) || [q]) L.push(s); }
    this.p = L; this.l = [0]; for (let i = 1; i < L.length; i++) this.l.push(this.l[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1])); this.len = this.l[this.l.length - 1];
  }
  at(s, side = 0) {
    s = clamp(s, 0, this.len); let i = 1; while (i < this.l.length - 1 && this.l[i] < s) i++; const a = this.p[i - 1], b = this.p[i], d = this.l[i] - this.l[i - 1] || 1, k = (s - this.l[i - 1]) / d, dx = (b[0] - a[0]) / d, dz = (b[1] - a[1]) / d;
    return { x: a[0] + (b[0] - a[0]) * k - dz * side, z: a[1] + (b[1] - a[1]) * k + dx * side, dx, dz };          // side > 0: to the right of the way
  }
  /** How far along the way the nearest point to p is, looked for between s0 and s1. */
  near(p, s0 = 0, s1 = this.len) { let best = s0, bd = 1e9; for (let s = Math.max(0, s0); s <= Math.min(this.len, s1); s += 0.12) { const d = flat(this.at(s), p); if (d < bd) { bd = d; best = s; } } return best; }
}
export const WAY_OUT = [[0.1, -1.2], [0.35, 1.2], [1.3, EXIT.c], [3.6, EXIT.c], [3.6, 1.3]];

export class Way {
  constructor(A) { this.A = A; this.t = 0; for (const k of A.mates) { k.calm = false; k.with = null; k.shove = null; } this.deed = null; this.tell = null; this.cool = 4; this.doneAt = 0; this.shoutT = 0; A.keepOut((p) => { if (p.z > 1 && p.x > 1.95) p.x = 1.95; }); }
  get P() { return this.A.P; }
  /** Does the player have this man in his eye? */
  seen(m, far = 8, cone = 0.87) { const P = this.P, dx = m.pos.x - P.pos.x, dz = m.pos.z - P.pos.z, d = Math.hypot(dx, dz) || 1; return !P.dead && d < far && (-Math.sin(P.yaw) * dx - Math.cos(P.yaw) * dz) / d > cone && sees(V(P.pos.x, 1.7, P.pos.z), V(m.pos.x, 1.6, m.pos.z)); }
  /** Cuffed men on the floor are helped up: by whoever is free; `keep` = how many are left to the player for a while. */
  lift(dt, list, keep = 0) {
    const lying = list.filter((m) => m.state === 'cuffed' && (!m.bind || m.bind.home) && !m.lifting).sort((a, b) => (a.mine && !a.searched ? 1 : 0) - (b.mine && !b.searched ? 1 : 0)), { mates } = this.A;          // the one the player has not searched is left to him
    for (const k of mates) {
      if (!k.lift) continue; const c = k.lift, d = Math.hypot(k.pos.x - k.spot.x, k.pos.z - k.spot.z); k.liftT += dt;
      if (k.heaving) {          // both hands on him: he comes up only as far as he is pulled
        const p = c.p, u = pulled(k.liftK += dt), end = c.state !== 'rise' || u >= 0.999; if (p.act && p.actName === 'GetUp') { p.act.paused = false; p.act.timeScale = 0; p.act.time = Math.min(u, 0.999) * p.act.getClip().duration; }
        k.crouch = u < 0.63; k.look = c.pos; { const q = this.rightOf(c, 0.42) || k.spot, e = 1 - Math.exp(-6 * dt); k.pos.x += (q.x - k.pos.x) * e; k.pos.z += (q.z - k.pos.z) * e; } k.goal = null; if (end) { k.heaving = false; k.haul = k.with = k.lift = null; k.crouch = false; c.lifting = false; if (c.state === 'rise') { c.taken = null; c.to('led'); p.play('Idle', { fade: 0.3 }); } } continue;
      }
      if (c.state !== 'cuffed') { k.lift = k.haul = null; k.crouch = false; continue; }
      if (d < 0.35 || k.liftT > 7) { k.crouch = true; k.goal = null; k.look = c.pos; k.liftK += dt; k.pos.x += (k.spot.x - k.pos.x) * Math.min(1, 6 * dt); k.pos.z += (k.spot.z - k.pos.z) * Math.min(1, 6 * dt); if (k.liftK > 0.35 && k.kit !== 'shield') { k.haul = c; k.with = c.pos; } if (k.liftK > 0.9) { if (k.kit === 'shield') { this.raise(c); k.lift = null; k.crouch = false; } else { k.heaving = true; k.liftK = 0; c.to('rise'); c.wait = 1e9; c.p.play('GetUp', { once: true, fade: 0.3, speed: 0 }); } } }
    }
    for (const c of lying.slice(0, Math.max(0, lying.length - keep))) { let best = null, bd = 14; for (const k of mates) { if (k.lift || k.busyWith || k.foe || k.struggle) continue; const d = flat(k.pos, c.pos); if (d < bd) { bd = d; best = k; } } if (!best) break; c.lifting = true; best.lift = c; best.liftT = best.liftK = 0; best.hold = null; const p = best.spot = this.rightOf(c) || this.A.beside(c, best.pos); best.go(p.x, p.z, c.pos, bd > 3); }
  }
  /** The player gets a man up with his own hands (src/hoist.js): from the floor, or one who sat down on the way. */
  hoistUp(m, clip, then, wait = false) {
    const { P } = this; if (P.hoist) return; const floor = clip === 'GetUp'; m.lifting = true; if (floor) { m.to('rise'); m.wait = 1e9; } else if (!wait) { m.fallen = false; m.up = 1e9; }
    P.hoist = new Hoist(P, m, clip, { wait, free: (x, z) => walkable(x, z, x, z), sound: (n) => { if (n === 'take') play('cloth', m.pos); else { play('cloth', m.pos); sfx.scuff?.(m.pos); } }, done: () => { P.hoist = null; m.lifting = false; if (floor) { m.taken = null; m.to('led'); } else m.up = 0; m.p.play('Idle', { fade: 0.35 }); then(m); } });
  }
  hoisting(dt) { const { P } = this, H = P.hoist; if (!H) return false; if (P.dead) { H.drop(); P.hoist = null; H.m.lifting = false; if (H.wait) return false; if (H.clip === 'GetUp') H.m.wait = H.m.t + 2.5; else H.m.up = 1.2; return false; } H.update(dt); return true; }
  regrip() { if (this.P.hoist && this.P.lead) this.P.hoist.hands(); }
  /** Where one kneels to get him up: at his right side, the right hand to his shoulder, the left one to the cuffs. */
  rightOf(c, r = 0.42) { const a = c.p.yaw, F = { x: Math.sin(a), z: Math.cos(a) }; for (const [s, f] of [[r, 0.16], [r, 0], [r, 0.3]]) { const x = c.pos.x - F.z * s + F.x * f, z = c.pos.z + F.x * s + F.z * f; if (walkable(x, z, x, z)) return V(x, 0, z); } return null; }
  raise(c) { c.lifting = false; c.taken = null; c.raise('led'); }
  /** A man fights with free hands and the player does not manage him: after a while the nearest colleague goes at him (the blow itself: matesFight). */
  wade(D, after = 8) {
    const { m } = D; if (!m.active) { D.by = null; D.fight = 0; return; } const now = this.t; if (!D.fight) D.fight = now; if (now - D.fight < after) return;
    if (!D.by || D.by.busyWith) D.by = this.A.mates.filter((k) => !k.busyWith && !k.lift && !k.struggle).sort((a, b) => flat(a.pos, m.pos) - flat(b.pos, m.pos))[0]; const k = D.by; if (!k) return;
    k.hold = null; k.look = m.pos; k.run = flat(k.pos, m.pos) > 2; k.arrived = false; k.goal = flat(k.pos, m.pos) > 1.2 ? { x: m.pos.x, z: m.pos.z } : null;
  }
  /** The player may help up / catch / push on: the nearest thing to do, or null. */
  liftAct(list) { const c = list.find((m) => m.state === 'cuffed' && (!m.bind || m.bind.home) && Math.min(flat(m.pos, this.P.pos), flat(m.small(), this.P.pos)) < 1.6); return c && { key: 'lift' + c.name, text: 'Postaviť na nohy', hold: 0.4, run: () => this.hoistUp(c, 'GetUp', () => { this.P.lead = null; this.P.body = null; }) }; }
  /** What he is up to shows on him. */
  signs(m, dt, on, side = 1) { m.glance = damp(m.glance || 0, on ? side * (0.75 + 0.25 * Math.sin(this.t * 5)) : 0, on ? 6 : 4, dt); }
  shout() {
    if (this.t < this.shoutT || this.P.dead) return; this.shoutT = this.t + 2.2; this.A.shoutLine(this.CALL); play('bark', this.P.pos); this.heard((m, r = 6.5) => flat(m.pos, this.P.pos) < r && this.seen(m, r, 0.6));
  }
  /** The one who is up to something was noticed in time. */
  cowed(m, how) { this.tell = null; m.dare = 0; this.cool = 4 + rnd() * 3; this.A.stats.cowed++; if (!this.A.flag('cow' + how)) this.A.tip(how === 'look' ? 'Všimol si si ho. Nechal to tak.' : 'Zabralo. Ide ďalej.', 2600); }
  wrong(m) {
    const { stats, mates } = this.A; stats.wrong++; sfx.thud(m.pos); m.p.play('Flinch', { once: true, fade: 0.08, speed: 1.4 }); m.dazed = 1.1; this.A.blame(5); const k = mates.filter((q) => !q.busyWith).sort((a, b) => flat(a.pos, this.P.pos) - flat(b.pos, this.P.pos))[0];
    if (stats.wrong <= 2 && k) this.A.speak(k, pick(['Čo robíš?! Veď ide!', 'Nebi ho, ide poslušne!'])); if (stats.wrong === 3) this.A.radio('VELÍN', 'Sokol, von majú vyjsť po vlastných. Kto poslúcha, toho sa nedotýkaj.');
  }
  /** Somebody else had to deal with it. */
  slipped(text) { this.A.stats.missed++; if (text) this.A.tip(text, 3000); }
}

/* ───────────── The lane ───────────── */
/* The doors that stand open; nobody of the row is in front of them: that is the player's worry. */
const GAPS = [{ x: -3.7, z: -11.6, s: -1 }, { x: -3.7, z: -19.4, s: -1 }, { x: 3.7, z: -7.5, s: 1 }, { x: 3.7, z: -15.9, s: 1 }];
export const POSTS = [[-1.2, -17.4], [-1.2, -13.5], [-1.2, -5.5], [-1.2, -1.7], [1.2, -21.5], [1.2, -17.5], [1.2, -11.5], [1.2, -3.5], [-1.2, -21.7], [1.55, 1.7]];
export const RUNNERS = 14, POOL = 7;
const BARKS = ['Bež! Nezastavuj!', 'Von! Všetci von!', 'Rýchlo! Rýchlo!', 'Ruky na hlavu!', 'Pozeraj pred seba!', 'Hýb sa! Ďalší!', 'Nikto nezastane! Bež!'];
export class Lane extends Way {
  constructor(A, pool) {
    super(A); this.CALL = 'Bež! Nezastavuj!'; this.pool = pool; this.sent = 0; this.outN = 0; this.nextIn = 5; this.run = []; this.barkT = 3; this.cool = 0;
    this.track = [3.4, -3.4].map((x) => new Track([[x, -25.4], [Math.sign(x) * 0.6, -25], [0, -23.4], [0, -12], ...WAY_OUT]));
    // who will try something: never the first two, never three one after another
    const D = ['dart', 'stop', 'snatch', 'trip', 'dart', 'stop', 'trip'].map((d) => [rnd(), d]).sort((a, b) => a[0] - b[0]).map((d) => d[1]); this.plan = Array.from({ length: RUNNERS }, (_, i) => (i > 1 && i % 5 !== 0 && i % 5 !== 3 ? D.shift() || null : null));
    A.mates.forEach((k, i) => { k.work(null); k.hold = null; k.lift = null; k.crouch = false; if (k.kit !== 'shield') k.setTool('baton'); const [x, z] = POSTS[i % POSTS.length]; k.post = { x, z }; k.pos.set(x, 0, z); k.o.yaw = x < 0 ? Math.PI / 2 : -Math.PI / 2; k.goal = null; });
  }
  get done() { return this.sent >= RUNNERS && !this.run.length; }
  send() {
    const m = this.pool.find((q) => q.state === 'gone' && !this.run.some((r) => r.m === q)); if (!m) return; const i = this.sent++, tr = this.track[i % 2], a = tr.at(0), kind = this.plan[i];
    Object.assign(m, { hp: 2.4, nerve: 1, role: 'brawler', taken: null, lifting: false, fallen: false, beaten: 0, fought: 0, balk: 0, counted: false, searched: true, item: null, mark: null, duel: false, glance: 0, bow: 0.4, dazed: 0, push: null, rose: true, path: null });
    m.pos.set(a.x, 0, a.z); m.p.yaw = Math.atan2(a.dx, a.dz); m.bind = new Bind(m.p, 'head'); m.bind.t = 2; m.to('lane'); m.p.root.visible = true; const r = { m, tr, s: 0, v: 2.8, v0: 3 + rnd() * 0.6, lane: (rnd() - 0.5) * 0.5, kind }; m.ctl = (dt) => this.step(r, dt); this.run.push(r);
    if (kind === 'dart') { r.gap = pick(GAPS); r.at = tr.near({ x: 0, z: r.gap.z - 0.3 }); } else if (kind === 'snatch') { r.k = pick(this.A.mates.filter((k) => k.kind === 'baton' && k.post.z < -3 && k.post.z > -18)); r.at = tr.near({ x: 0, z: r.k.post.z - 0.8 }); } else if (kind) r.at = tr.near({ x: 0, z: -19 + rnd() * 13 });
  }
  update(dt) {
    this.t += dt; const { A } = this, active = this.run.some((r) => r.m.active); this.nextIn -= dt; if (this.sent < RUNNERS && this.nextIn <= 0 && this.run.length < 5 && !(this.deed && this.run.length > 2) && !active) { this.send(); this.nextIn = 1.7 + rnd() * 2; }
    this.hoisting(dt); this.lift(dt, this.run.map((r) => r.m)); this.runDeed(dt); this.run = this.run.filter((r) => r.m.state !== 'gone'); this.posts(); this.barks(dt);
  }
  barks(dt) {
    if ((this.barkT -= dt) > 0) return; const live = this.run.filter((r) => r.m.state === 'lane'); if (!live.length) { this.barkT = 0.5; return; } this.barkT = 0.5 + rnd() * 0.7; const r = pick(live), k = this.A.mates.slice().sort((a, b) => flat(a.pos, r.m.pos) - flat(b.pos, r.m.pos))[Math.floor(rnd() * 2)]; play('bark', V(k.pos.x, 1.6, k.pos.z)); k.barked = 0.5; if (rnd() < 0.5) this.A.yell({ name: 'Ulička' }, pick(BARKS));
  }
  posts() {
    for (const k of this.A.mates) {
      k.barked = Math.max(0, (k.barked || 0) - 1 / 60); if (k.lift || k.busyWith || k.foe || k === this.deed?.by || k.struggle) continue; const near = this.run.filter((r) => r.m.state !== 'gone').sort((a, b) => flat(a.m.pos, k.pos) - flat(b.m.pos, k.pos))[0], d = near ? flat(near.m.pos, k.pos) : 99;
      const away = flat(k.pos, k.post); if (away > 0.35) { k.goal = { ...k.post }; k.run = away > 3; } k.look = d < 6 ? near.m.pos : { x: 0, z: k.post.z - 1 }; k.wantRaise = d < 2.6 || k.barked > 0 ? 0.55 : 0;
    }
  }
  step(r, dt) {
    const { m } = r, p = m.p, D = this.deed?.r === r ? this.deed : null; if (m.dazed > 0) { m.dazed -= dt; return; } if (D && !D.back) return this.play(D, dt); if (D?.up > 0) return;
    if (D) { const q = r.tr.at(r.tr.near(m.pos)); m.move(q.x, q.z, dt, 2.8); return; }
    if (m.state === 'led') { r.v0 = 1.25; r.kind = null; m.bow = 1; }          // he had to be cuffed: he walks out
    // out of a cell he was cuffed in: by the door, not at the wall; whoever still gets nowhere is put on the way after a while
    if (!r.off && flat(m.pos, r.tr.at(r.tr.near(m.pos, r.s - 0.6, r.s + 1.6))) > (m.state === 'led' ? 0.8 : 1.4)) { r.off = r.tr.near(m.pos); r.offT = 0; m.path = null; }
    if (r.off) { const q = r.tr.at(r.off); r.offT += dt; if (r.offT > 14) m.pos.set(q.x, 0, q.z); m.move(q.x, q.z, dt, m.state === 'led' ? 1.35 : 2.6); if (flat(m.pos, q) > 0.35) return; r.s = r.off; r.off = 0; }
    r.s = r.tr.near(m.pos, r.s - 0.6, r.s + 1.6); let v = r.v0; for (const o of this.run) if (o !== r && o.m.state !== 'gone' && !(this.deed?.r === o && this.deed.off)) { const a = o.m.fallen ? Math.min(flat(o.m.pos, m.pos), flat(o.m.small(), m.pos) - 0.6) : flat(o.m.pos, m.pos), ahead = o.s > r.s + 0.05 || (o.tr !== r.tr && o.s > r.s); if (ahead && a < 1.9) v = Math.min(v, a < 1.05 ? 0 : 3.4 * (a - 1.0)); }
    // what he is up to: he looks that way and runs slower
    const plan = r.kind && !this.deed && m.state === 'lane', on = plan && r.s > r.at - 2.9; if (on) { r.tell = (r.tell || 0) + dt; v = Math.min(v, 2.25); const q = r.gap || r.k?.pos, F = r.tr.at(r.s), sd = q ? ((q.x - m.pos.x) * -F.dz + (q.z - m.pos.z) * F.dx > 0 ? -1 : 1) : 1; this.signs(m, dt, true, sd); this.tell = { m, r }; if (this.seen(m, 3.6, 0.85)) r.eye = (r.eye || 0) + dt; if (r.kind !== 'trip' && r.eye > 0.7) { r.kind = null; this.cowed(m, 'look'); } else if (r.s >= r.at) { this.tell = null; this.begin(r); return; } } else { this.signs(m, dt, false); if (this.tell?.m === m) this.tell = null; }
    if (r.s > r.tr.len - 0.5) { m.vanish(); this.outN++; this.A.stats.ran++; this.A.hud(); return; }
    r.v = damp(r.v, v, v < r.v ? 9 : 4, dt); if (r.v < 0.25) { p.play('Idle', { fade: 0.25 }); return; } const q = r.tr.at(r.s + 0.7, r.lane * clamp((r.tr.len - r.s - 5) / 4, 0, 1)); p.walkTo(q.x, q.z, dt, r.v);
  }
  begin(r) {
    const { m, kind } = r, { A } = this; r.kind = null; if (kind === 'dart' && Math.hypot(this.P.pos.x - r.gap.s * 1.45, this.P.pos.z - r.gap.z) < 1.15) { this.cowed(m, 'look'); return; }          // the player stands in the door
    this.deed = { r, m, kind, t: 0, gap: r.gap, k: r.k, off: kind === 'dart' }; if (kind !== 'trip') m.bind?.letGo();
    if (kind === 'dart') A.yell(m, 'Tadiaľto!'); if (kind === 'stop') A.yell(m, pick(['Ja ďalej nejdem! Čo nám urobíte?', 'Počkajte, chlapi, stojte!'])); if (kind === 'trip') { m.fallen = true; m.bind = null; m.p.bound = false; sfx.thud(m.pos); this.deed.lie = m.p.play('GetDown', { once: true, fade: 0.2, speed: 3 }) * 0.95; }
    if (kind === 'snatch') { r.k.struggle = true; A.yell(m, 'Daj sem ten obušok!'); }
  }
  /** While he does it. */
  play(D, dt) {
    const { m, kind } = D, p = m.p; this.signs(m, dt, false); if (m.state !== 'lane') return; if (kind === 'stop') { p.play('IdleTalk', { fade: 0.25 }); p.face(m.pos.x + (this.P.pos.x - m.pos.x), this.P.pos.z, dt, 3); }
    if (kind === 'trip' && D.lie > 0 && (D.lie -= dt) <= 0) p.play('Prone', { fade: 0.3 });
    if (kind === 'dart' && !D.there) { if (m.move(D.gap.x, D.gap.z, dt, 3.5) || D.t > 5) { D.there = D.t; } } else if (kind === 'dart') { p.play('IdleBox'); p.face(0, D.gap.z, dt, 6); }
    if (kind === 'snatch') { const k = D.k, d = flat(k.pos, m.pos); p.face(k.pos.x, k.pos.z, dt, 12); if (!D.at && d > 0.72 && D.t < 1.6) p.walkTo(k.pos.x, k.pos.z, dt, 3); else { if (!D.at) { D.at = D.t; k.hitBy?.(m); sfx.tileShield(k.pos); } p.play('IdleBox'); k.look = m.pos; k.goal = null; k.wantRaise = 0.7 + 0.3 * Math.sin(this.t * 11); const w = Math.sin(this.t * 6.3) * 0.25 * dt; m.pos.x += w; k.o.pos.x += w; } }
  }
  runDeed(dt) {
    const D = this.deed; if (!D) return; D.t += dt; const { m, kind } = D, { A } = this; if (m.state === 'led' || m.state === 'gone') { this.end(); return; } if (m.state !== 'lane') { this.wade(D); return; }          // (it came to a fight: he is taken down and cuffed like anybody else)
    if (D.back) { if (D.up > 0) { D.up -= dt; return; } D.r.s = D.r.tr.near(m.pos); if (flat(m.pos, D.r.tr.at(D.r.s)) > 0.5 && D.t < 6) return; this.end(); return; }
    if (kind === 'dart' && D.there && D.t - D.there > 2.6) { this.slipped('Nestrážené dvere: našiel si, čím sa bije'); m.bind = null; m.p.bound = false; m.arm(); m.to('rush'); A.yell(m, 'No poďte si po mňa!'); return; }
    if (kind === 'snatch' && D.at && D.t - D.at > 4.4) { this.slipped('Vytrhol kolegovi obušok!'); D.k.struggle = false; D.k.setTool(null); D.k.o.vel.x = -Math.sign(m.pos.x || 1) * 1.5; m.bind = null; m.p.bound = false; m.arm(); m.to('rush'); return; }
    if ((kind === 'stop' && D.t > 7) || (kind === 'trip' && D.t > 9)) {          // the nearest man of the row does it
      if (!D.by) D.by = A.mates.filter((k) => !k.busyWith && !k.lift).sort((a, b) => flat(a.pos, m.pos) - flat(b.pos, m.pos))[0]; const k = D.by; k.goal = { x: m.pos.x, z: m.pos.z }; k.arrived = false; k.look = m.pos; if (flat(k.pos, m.pos) < 1 || D.t > 14) { this.slipped(kind === 'stop' ? 'Rozhýbal ho kolega' : 'Zodvihol ho kolega'); this.settle(); }
    }
  }
  settle() { const D = this.deed; if (!D || D.back) return; const m = D.m; D.back = true; D.t = 0; D.by = null; if (D.k) D.k.struggle = false; if (D.kind === 'trip') { D.up = m.p.play('GetUp', { once: true, fade: 0.25, speed: 1.7 }) * 0.95; m.fallen = false; } m.bind = m.bind || new Bind(m.p, 'head'); m.bind.dir = 1; m.bind.over = false; m.path = null; }
  end() { const D = this.deed; this.deed = null; if (D.k) { D.k.struggle = false; if (!D.k.tool) D.k.setTool('baton'); } if (D.m.club) D.m.dropClub(); D.r.s = D.r.tr.near(D.m.pos); }
  /** Pulled off the policeman he had hold of: down on the floor, and the cuffs. */
  floor(m) { const D = this.deed; if (D.k) D.k.struggle = false; m.bind = null; m.p.bound = false; m.to('hold'); m.give(); }
  action() {
    const D = this.deed, P = this.P; if (D && !D.back && D.m.state === 'lane' && Math.min(flat(D.m.pos, P.pos), D.m.fallen ? flat(D.m.small(), P.pos) : 9) < 1.65) {
      const m = D.m, { stats } = this.A, grab = () => this.A.grasp(V(m.pos.x, 1.25, m.pos.z));
      const win = (text, hold, run) => ({ key: D.kind, text, hold, run }), back = () => { stats.caught++; grab(); this.settle(); };
      if (D.kind === 'dart') return win('Chytiť a vrátiť do uličky', 0.1, back); if (D.kind === 'stop') return win('Popohnať ho', 0.15, back); if (D.kind === 'snatch') return win('Strhnúť ho na zem', 0.2, () => { stats.caught++; grab(); this.floor(m); });
      return win('Pomôcť mu vstať', 0.6, () => { stats.helped++; this.A.grasp(m.small()); this.A.yell(m, 'Noha… ďakujem.'); this.settle(); });
    }
    return this.liftAct(this.run.map((r) => r.m));
  }
  heard(near) {
    const T = this.tell, D = this.deed; if (T && T.r.kind !== 'trip' && near(T.m, 7)) { T.r.kind = null; this.cowed(T.m, 'shout'); return; } if (D && !D.back && near(D.m) && D.m.state === 'lane') { if (D.kind === 'stop' || (D.kind === 'dart' && rnd() < 0.35)) { this.A.stats.caught++; this.settle(); } else if (D.kind === 'trip') this.A.yell(D.m, 'Nemôžem! Noha!'); }
  }
  struck(m) { const r = this.run.find((q) => q.m === m), D = this.deed; if (!r || !['lane', 'led'].includes(m.state)) return false; if (D?.m === m && !D.back && D.kind !== 'trip' && D.kind !== 'stop') { this.A.stats.caught++; sfx.thud(m.pos); this.floor(m); } else this.wrong(m); return true; }
  hud() { return { title: 'Ulička', pips: Array.from({ length: RUNNERS }, (_, i) => (i < this.outN ? 'out' : i < this.outN + (this.deed ? 1 : 0) ? 'bad' : i < this.outN + 1 && this.tell && this.seen(this.tell.m, 8, 0.8) ? 'warn' : '')) }; }
}
