// SOKOL-2: the AI partner. Follows in formation, paths around obstacles, holds or moves on command,
// covers where the player aims and engages what the player engages.
import { manInLine } from './wounded.js';
import { THREE, CFG, clamp, damp, wrapAngle, turnBody } from './core.js';
import { bump } from './steps.js';
import { crowd } from './crowd.js';
import { collide, groundHeightAt, findPath, isFree, nearestFree, lineFree, walkToward, buildingAt, oneFloor } from './world.js';

const _v = new THREE.Vector3(), _wish = new THREE.Vector3(), _pp = new THREE.Vector3();
const LINES = {
  hold: ['Rozumiem, držím pozíciu.', 'Stojím, kryjem sektor.', 'Pozícia zaistená, čakám.'],
  follow: ['Rozumiem, idem za tebou.', 'Za tebou, veliteľ.', 'Kryjem chrbát, ideme.'],
  goto: ['Rozumiem, presúvam sa.', 'Idem na vyznačený bod.', 'Presun na pozíciu!'],
  arrived: ['Som na mieste.', 'Pozícia obsadená.', 'Na bode, kryjem okolie.'],
};

export class PartnerAI {
  constructor(officer, player) {
    this.o = officer; this.p = player;
    this.mode = 'follow';          // follow | hold | goto
    this.goal = new THREE.Vector3(); this.path = null; this.repath = 0; this.stuck = 0;
    this.forcePathT = 0; this.sidestepT = 0; this.sidestepDir = 1;
    this.lastPos = officer.pos.clone();
    this.status = 'Ide za tebou';
    this.engageDelay = 0; this.burst = 0; this.idleLook = 0; this.lookT = 0;
    this.say = () => {};
    this._lastLine = {};
    // used by the gate level (level_gate.js): a spot to stand on ('task' mode), what to face and cover there, when to hold fire
    this.task = null; this.faceAt = null; this.coverAt = null; this.mayShoot = true; this.side = -1; this.back = 1.6; this.lat = 1.7;
  }
  pickLine(kind) {
    const arr = LINES[kind]; if (!arr) return '';
    let i = Math.floor(Math.random() * arr.length);
    if (arr.length > 1 && i === this._lastLine[kind]) i = (i + 1) % arr.length;
    this._lastLine[kind] = i;
    return arr[i];
  }
  command(kind, point) {
    if (kind === 'toggle') {
      if (this.mode === 'follow') { this.mode = 'hold'; this.goal.copy(this.o.pos); this.path = null; this.p.signal?.('halt'); this.say(this.pickLine('hold')); }
      else { this.mode = 'follow'; this.path = null; this.p.signal?.('move'); this.say(this.pickLine('follow')); }
    } else if (kind === 'goto' && (this.high(this.o.pos) || this.high(this.p.pos))) {
      const to = new THREE.Vector3(point.x, this.o.pos.y, point.z); if (Math.abs(point.y - this.o.pos.y) > 0.5 || !this.walkable(this.o.pos, to)) { this.say('Tam sa nedostanem.'); return false; }
      this.mode = 'goto'; this.goal.copy(to); this.path = null; this.p.signal?.('move'); this.say(this.pickLine('goto'));
    } else if (kind === 'goto') {
      const f = nearestFree(point.x, point.z, 10, point.y);
      if (!f) { this.say('Tam sa nedostanem.'); return false; }
      this.mode = 'goto'; this.goal.set(f[0], f[2] ?? 0, f[1]); this.path = null; this.repath = 0;
      this.p.signal?.('move');
      this.say(this.pickLine('goto'));
    }
    return true;
  }
  /* The yard's map of free places is flat: it knows nothing of stairs. Up and down them, and on the floors they lead to, he goes where the player went,
     step by step (this.trail), and walks at his back. */
  high(q) { return oneFloor() && q.y > 0.9 && buildingAt(q.x, q.z, q.y + 0.5) !== null; }
  crumb() {
    const t = this.trail ??= [], p = this.p.pos, l = t[t.length - 1], d = l ? Math.hypot(p.x - l.x, p.z - l.z) + Math.abs(p.y - l.y) : 1e9;
    if (l && d > 3) t.length = 0;
    if (d > 0.4 && this.p.onGround && !this.p.move) { t.push(p.clone()); if (t.length > 900) t.shift(); }
  }
  trailTo() {      // the next place to go to along the player's way, or null: he is there
    const t = this.trail, o = this.o.pos, p = this.p.pos;
    if (Math.hypot(p.x - o.x, p.z - o.z) < 1.5 && Math.abs(p.y - o.y) < 0.5) return null;
    for (let i = t.length - 1; i >= 0; i--) if (Math.hypot(t[i].x - o.x, t[i].z - o.z) < 0.5 && Math.abs(t[i].y - o.y) < 0.45) return (t[i + 1] ?? p).clone();
    let b = null, bd = 1e9; for (const q of t) { const d = Math.hypot(q.x - o.x, q.z - o.z); if (Math.abs(q.y - o.y) < 0.45 && d <= bd) { bd = d; b = q; } }
    return b && bd > 0.4 ? b.clone() : null;
  }
  walkable(a, b) {      // a straight walk on one floor, tried step by step
    const n = Math.ceil(a.distanceTo(b) / 0.25), q = new THREE.Vector3(), e = new THREE.Vector3();
    for (let i = 1; i <= n; i++) { q.lerpVectors(a, b, i / n); q.y = a.y; e.copy(q); collide(e); if (Math.hypot(e.x - q.x, e.z - q.z) > 0.06 || Math.abs(groundHeightAt(q.x, q.z, a.y) - a.y) > 0.3) return false; }
    return true;
  }
  slot() {
    // formation: behind-left of the player's facing, pulled toward a free cell
    const y = this.p.yaw;
    const fx = Math.sin(y), fz = Math.cos(y), rx = -Math.cos(y), rz = Math.sin(y);
    const s = _v.set(this.p.pos.x - fx * this.back + rx * this.lat * this.side, this.p.pos.y, this.p.pos.z - fz * this.back + rz * this.lat * this.side);   // behind-left: clear of the right-shoulder camera
    // indoors the place beside him may be behind a wall: stop where the straight walk to it ends, on his side of the wall
    const w = walkToward(this.p.pos.x, this.p.pos.z, s.x, s.z, this.p.pos.y);
    if (w) { if (Math.hypot(w[0] - this.p.pos.x, w[1] - this.p.pos.z) < 1) { const b = walkToward(this.p.pos.x, this.p.pos.z, this.p.pos.x - fx * (this.back + 0.8), this.p.pos.z - fz * (this.back + 0.8), this.p.pos.y); return s.set(b[0], b[2], b[1]); } return s.set(w[0], w[2], w[1]); }
    if (!isFree(s.x, s.z)) { const f = nearestFree(s.x, s.z, 6); if (f) s.set(f[0], 0, f[1]); }
    return s;
  }
  update(dt, now, ctx) {
    const o = this.o;
    let target = null, run = false;
    this.crumb(); const upstairs = this.high(o.pos) || this.high(this.p.pos);
    if (this.mode === 'follow' && upstairs) {
      target = this.trailTo(); run = Math.hypot(this.p.pos.x - o.pos.x, this.p.pos.z - o.pos.z) + 2 * Math.abs(this.p.pos.y - o.pos.y) > 8;
    } else if (this.mode === 'follow') {
      const s = this.slot();
      const dSlot = Math.hypot(s.x - o.pos.x, s.z - o.pos.z);
      const dPlayer = Math.hypot(this.p.pos.x - o.pos.x, this.p.pos.z - o.pos.z);
      const storey = Math.abs(this.p.pos.y - o.pos.y) > 1.2;
      if (dSlot > 1.2 || dPlayer > 4.5 || storey) target = s.clone();
      run = dPlayer > 7 || storey;
    } else if (this.mode === 'goto') {
      target = this.goal.clone();
      run = Math.hypot(target.x - o.pos.x, target.z - o.pos.z) > 6;
      if (Math.hypot(target.x - o.pos.x, target.z - o.pos.z) < 0.6) { this.mode = 'hold'; this.say(this.pickLine('arrived')); target = null; }
    }

    else if (this.mode === 'task' && this.task) {
      const d = Math.hypot(this.task.x - o.pos.x, this.task.z - o.pos.z);
      if (d > (this.arrived ? 0.6 : 0.25)) { target = this.task.clone(); this.arrived = false; } else this.arrived = true;
      run = d > (this.runFrom ?? 5);
    }

    // path following
    this.forcePathT = Math.max(0, this.forcePathT - dt);
    this.sidestepT = Math.max(0, this.sidestepT - dt);
    const wish = _wish.set(0, 0, 0);
    if (target) {
      this.repath -= dt;
      const direct = this.high(o.pos) || (upstairs && Math.hypot(target.x - o.pos.x, target.z - o.pos.z) < 0.9) || this.forcePathT <= 0 && lineFree(o.pos.x, o.pos.z, target.x, target.z, o.pos.y, target.y);
      if (direct) this.path = [target];
      else if (!this.path || this.repath <= 0) { this.path = findPath(o.pos.x, o.pos.z, target.x, target.z, o.pos.y, target.y); this.repath = 0.55; }
      if (this.path && this.path.length) {
        let wp = this.path[0];
        while (this.path.length > 1) {
          const d0 = Math.hypot(wp.x - o.pos.x, wp.z - o.pos.z);
          if (d0 < 0.55 || (d0 < 1.8 && lineFree(o.pos.x, o.pos.z, this.path[1].x, this.path[1].z, o.pos.y, this.path[1].y))) { this.path.shift(); wp = this.path[0]; }
          else break;
        }
        wish.set(wp.x - o.pos.x, 0, wp.z - o.pos.z);
        const d = wish.length();
        if (d > 1e-4) wish.divideScalar(d).multiplyScalar(Math.min(1, d / (upstairs ? 0.4 : 1.2)));
        if (this.sidestepT > 0 && d > 0.4) {
          const sx = -wish.z * this.sidestepDir, sz = wish.x * this.sidestepDir;
          wish.x += sx * 0.75; wish.z += sz * 0.75;
        }
      }
    }
    // keep out of the player's way and out of his line of fire
    const dx = o.pos.x - this.p.pos.x, dz = o.pos.z - this.p.pos.z, dp = Math.hypot(dx, dz);
    if (dp < 1.2 && dp > 0.01 && Math.abs(o.pos.y - this.p.pos.y) < 1.6) wish.add(_v.set(dx / dp, 0, dz / dp).multiplyScalar((1.2 - dp) * 1.5));
    if (ctx.playerAiming) {
      const ad = ctx.playerAimDir; const rel = _v.set(dx, 0, dz);
      const along = rel.dot(ad);
      if (along > 0 && along < 25) {
        const side = rel.addScaledVector(ad, -along); const off = side.length();
        if (off < 1.0) wish.add(side.lengthSq() > 1e-4 ? side.normalize().multiplyScalar(1.4) : _v.set(-ad.z, 0, ad.x));
      }
    }
    if (wish.lengthSq() > 1) wish.normalize();

    // combat: cover the player's aim point, engage when he fires
    const engaging = this.mayShoot && (ctx.playerFiring || now - ctx.playerLastShot < 0.6);
    const covering = this.o.carry !== 'shield' && (ctx.playerAiming || engaging || !!this.coverAt);
    if (engaging) this.engageDelay = Math.min(this.engageDelay + dt, 1); else this.engageDelay = Math.max(0, this.engageDelay - dt * 2);
    // match the player's gait: walk with him, run when he runs or when far behind (a touch faster, so he catches up)
    // and the lead's crouch: when he goes down (C), the buddy goes down with him, unless he has to run to keep up
    o.crouch = !!this.p.crouch && !run && o.carry !== 'shield'; o.ready = o.carry === 'shield' && !!(engaging || ctx.playerAiming || covering);
    const speed = run ? CFG.run * 1.1 : o.crouch ? CFG.crouch * 1.1 : covering ? CFG.walk * 1.1 : this.p.sprinting ? CFG.run : CFG.walk * 1.2;
    o.sprinting = (run || this.p.sprinting) && !covering && !o.crouch && wish.lengthSq() > 0.25;
    {   // the same limited acceleration as the player (see updatePlayer): the legs keep in step with the ground
      const dvx = wish.x * speed - o.vel.x, dvz = wish.z * speed - o.vel.z, dl = Math.hypot(dvx, dvz) || 1;
      const speeding = wish.lengthSq() > 0.01 && Math.hypot(o.vel.x, o.vel.z) < speed;
      const k = Math.min(1, (speeding ? CFG.accelGround : CFG.brakeGround) * dt / dl);
      o.vel.x += dvx * k; o.vel.z += dvz * k;
    }
    o.vel.y -= CFG.gravity * dt;
    o.pos.addScaledVector(o.vel, dt); const goX = o.pos.x, goZ = o.pos.z;
    collide(o.pos); bump(o.vel, goX, goZ, o.pos, dt);
    // round the prisoners, not through them (he stood with his boots in a man on the ground); met head on he slips along him to one side
    { const bx = o.pos.x, bz = o.pos.z, still = wish.lengthSq() < 0.05; for (const m of crowd) m.pushOut(o.pos, 0.3, still);
      let nx = o.pos.x - bx, nz = o.pos.z - bz, n = Math.hypot(nx, nz); if (still && n > 1.1 * dt) { const k = 1.1 * dt / n; nx *= k; nz *= k; n *= k; o.pos.x = bx + nx; o.pos.z = bz + nz; }        // he steps off, he is not shot aside
      if (n > 1e-4) {
        if (wish.lengthSq() > 0.05) { const s = -nz * o.vel.x + nx * o.vel.z; if (!(this.roundT > 0)) this.roundDir = s >= 0 ? 1 : -1; this.roundT = 0.6; const q = Math.min(n, 1.3 * dt) * this.roundDir / n; o.pos.x += -nz * q; o.pos.z += nx * q; }
        collide(o.pos);
      }
      this.roundT = (this.roundT || 0) - dt; }
    // don't overlap the player (re-collide so he is never pushed into a wall)
    const ex = o.pos.x - this.p.pos.x, ez = o.pos.z - this.p.pos.z, ed = Math.hypot(ex, ez);
    if (ed < 0.72 && ed > 1e-4 && Math.abs(o.pos.y - this.p.pos.y) < 1.6) { o.pos.x = this.p.pos.x + ex / ed * 0.72; o.pos.z = this.p.pos.z + ez / ed * 0.72; collide(o.pos); }
    const gh = groundHeightAt(o.pos.x, o.pos.z, o.pos.y);
    if (o.pos.y <= gh) { o.pos.y = gh; o.vel.y = 0; o.onGround = true; }
    else if (o.onGround && o.vel.y <= 0.01 && o.pos.y - gh < 0.45) { o.pos.y = gh; o.vel.y = 0; }
    else if (o.pos.y > gh + 0.05) o.onGround = false;

    // unstick: if we want to move but don't (e.g. grazing a vehicle or barrier corner), force an A* repath + brief lateral sidestep
    const moved = Math.hypot(o.pos.x - this.lastPos.x, o.pos.z - this.lastPos.z);
    this.lastPos.copy(o.pos);
    if (wish.lengthSq() > 0.2 && moved < dt * 0.35) {
      this.stuck += dt;
      if (this.stuck > 0.5 && this.sidestepT <= 0) {
        this.forcePathT = 2.0; this.sidestepT = 0.55; this.sidestepDir *= -1;
        if (this.mode === 'goto' && Math.hypot(this.goal.x - o.pos.x, this.goal.z - o.pos.z) < 1.8) {
          const nf = nearestFree(this.goal.x, this.goal.z, 3, this.goal.y);
          if (nf) this.goal.set(nf[0], nf[2] ?? 0, nf[1]);
        }
        this.path = null; this.repath = 0;
      }
      if (this.stuck > 1.4 && !upstairs) {
        const free = nearestFree(o.pos.x, o.pos.z, 3, o.pos.y);
        if (free) { o.pos.x = damp(o.pos.x, free[0], 6, dt); o.pos.z = damp(o.pos.z, free[1], 6, dt); collide(o.pos); }
        this.path = null; this.repath = 0; this.stuck = 0;
      }
    } else this.stuck = Math.max(0, this.stuck - dt * 2);

    // facing and aim
    const hs = Math.hypot(o.vel.x, o.vel.z);
    if (covering) {
      o.aimPoint.copy(this.coverAt ?? ctx.playerAimPoint);
    } else {
      const ahead = hs > 0.4 ? _v.set(o.vel.x, 0, o.vel.z).normalize() : _v.set(Math.sin(o.yaw), 0, Math.cos(o.yaw));
      o.aimPoint.set(o.pos.x + ahead.x * 10, o.pos.y + 1.3, o.pos.z + ahead.z * 10);
    }
    const chest = _v.copy(o.pos); chest.y += 1.35 - (o.hipsDrop || 0);
    {      // the sights go over from one thing to the next by turning (the point used to jump back in front of him, or fly through his own body, and his trunk with it)
      const x = o.aimPoint.x - chest.x, y = o.aimPoint.y - chest.y, z = o.aimPoint.z - chest.z, h = Math.hypot(x, z), A = this.sight ??= { yaw: Math.atan2(x, z), up: Math.atan2(y, h), d: Math.hypot(h, y) }, k = 1 - Math.exp(-8 * dt), cap = 7 * dt;
      if (h > 0.8) A.yaw += clamp(wrapAngle(Math.atan2(x, z) - A.yaw) * k, -cap, cap); A.up += clamp((clamp(Math.atan2(y, Math.max(h, 0.8)), -1.2, 1.3) - A.up) * k, -cap, cap); A.d += (Math.max(1.5, Math.hypot(h, y)) - A.d) * k;
      o.aimPoint.set(chest.x + Math.sin(A.yaw) * Math.cos(A.up) * A.d, chest.y + Math.sin(A.up) * A.d, chest.z + Math.cos(A.yaw) * Math.cos(A.up) * A.d);
    }
    o.aimDir.subVectors(o.aimPoint, chest);
    if (o.aimDir.lengthSq() < 0.04) o.aimDir.set(Math.sin(o.yaw), 0, Math.cos(o.yaw));
    o.aimDir.normalize();
    let ty = o.yaw;
    if (covering) ty = Math.atan2(o.aimDir.x, o.aimDir.z);
    else if (hs > 0.3) ty = Math.atan2(o.vel.x, o.vel.z);
    else if (this.faceAt) ty = Math.atan2(this.faceAt.x - o.pos.x, this.faceAt.z - o.pos.z);
    else if (this.mode === 'follow') ty = this.p.yaw;   // standing with the player: watch the same sector
    turnBody(o, ty, covering ? 14 : 8, dt, covering ? 9 : 5.5, covering ? 80 : 32);
    o.aim = damp(o.aim, covering && o.reload <= 0 && !o.sprinting ? 1 : 0, 10, dt);

    // natural head tracking: glance toward squad lead when idle nearby, or toward cover/threat sector
    this.lookT -= dt;
    if (this.lookT <= 0) {
      this.lookT = 1.8 + Math.random() * 2.6;
      if (hs < 0.35 && !covering) {
        if (dp < 6.5 && Math.random() < 0.55) {
          const toP = Math.atan2(this.p.pos.x - o.pos.x, this.p.pos.z - o.pos.z);
          this.idleLook = clamp(wrapAngle(toP - o.yaw), -0.95, 0.95);
        } else this.idleLook = (Math.random() - 0.5) * 1.0;
      } else this.idleLook = 0;
    }
    const wantLook = covering ? clamp(wrapAngle(Math.atan2(o.aimDir.x, o.aimDir.z) - o.yaw), -0.6, 0.6) : this.idleLook;
    o.lookYaw = damp(o.lookYaw, wantLook, 4.5, dt);

    // shooting
    let shot = null;
    if (o.reload <= 0 && o.ammo === 0) { o.startReload(); this.say('Prebíjam!'); ctx.onReload?.(o); }
    if (engaging && this.engageDelay > 0.3 && o.aim > 0.8 && o.cooldown <= 0 && o.reload <= 0 && o.ammo > 0) {
      // only with a clear line: never across the player
      const m = o.rifle.position;
      const to = _v.subVectors(ctx.playerAimPoint, m); const L = to.length(); to.normalize();
      const pp = _pp.set(this.p.pos.x, this.p.pos.y + 1.2, this.p.pos.z).sub(m);
      const along = pp.dot(to);
      const clear = along < 0 || along > L || pp.addScaledVector(to, -along).length() > 0.9;
      if (clear && L < 70 && !manInLine(m, to, L + 1)) {      // (nor when a prisoner stands in it)
        if (this.burst <= 0) this.burst = 3 + Math.floor(Math.random() * 3);
        shot = o.fire(now, 0.018, ctx.overhead);
        this.burst--;
        o.cooldown = this.burst > 0 ? 1 / CFG.fireRate : 0.35 + Math.random() * 0.3;
      }
    }
    if (!engaging) this.burst = 0;
    this.status = o.reload > 0 ? 'Prebíja' : engaging ? 'Strieľa' : covering ? 'Kryje' : this.mode === 'hold' ? 'Drží pozíciu' : this.mode === 'goto' ? 'Presúva sa' : hs > 0.5 ? 'Ide za tebou' : 'Pri tebe';
    return shot;
  }
}
