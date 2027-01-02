// The lone man of the training yard: one of the new prisoners (blender/people, src/people_look.js) with the shared clips.
// Covered by a rifle he goes through, in order:
//   HandsUp (raises his hands, holds) → GetDown (kneels, hands to the floor, lies flat) → ProneHands (only once
//   he's down: hands behind the head) → Prone (lies still) … uncovered for 5 s → GetUp.
// Every clip after Idle/Walk is optional; missing ones are skipped (no GetDown at all: he just freezes). He wanders between free
// spots near his home; when a rifle is pointed at him he turns to the shooter and gets down, stays down while
// covered, and gets back up a few seconds after the muzzle leaves him.
import { THREE, scene, clamp, damp, wrapAngle } from './core.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { collide, groundHeightAt, findPath, nearestFree } from './world.js';
import { relaxUpperArms } from './gait.js';
import { calibrateFingers, curlFingers } from './fingers.js';
import { armsClear } from './arms_clear.js';
import { dressMan } from './people_look.js';
import { loadBody } from './people_walk.js';
import { readyArms } from './officer.js';

let T = null;
/** The template: one of the men of src/people_look.js (a face of his own), the shared clips carried over to his skeleton. */
export async function loadInmate(base = '') {
  const b = await loadBody(base, HERO.body), clips = [['Idle', 'PIdleWait', 'Idle'], ['Walk', 'PWalkCalm', 'Walk'], ...['HandsUp', 'GetDown', 'ProneHands', 'Prone', 'GetUp'].map((n) => [n, n])];
  return { ...b, animations: clips.map(([n, ...from]) => { const c = b.clip(from.find((f) => b.clips.includes(f))); if (c) c.name = n; return c; }).filter(Boolean) };
}
const HERO = { body: 'lubo', seed: 'hlavný', hair: '#4a3b2c', shaved: false };
export function setInmateTemplate(t) { T = t; WALK = strideSpeed(t.scene, t.animations.find((c) => c.name === 'Walk')); }

// Ground speed the Walk clip was made for: a cycle is two steps, each as long as the foot's fore-aft swing.
function strideSpeed(root, clip) {
  if (!clip) return 1.2;
  const mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip).play();
  const feet = ['Left', 'Right'].map((k) => root.getObjectByName(`mixamorig${k}Foot`)), N = Math.round(clip.duration * 30), F = [[], []], s = [];
  for (let k = 0; k <= N; k++) { mixer.setTime(clip.duration * k / N * 0.99999); root.updateMatrixWorld(true); feet.forEach((f, i) => { f.getWorldPosition(_v); root.worldToLocal(_v); F[i].push([_v.y, _v.z]); }); }
  for (let k = 1; k <= N; k++) { const i = F[0][k][0] < F[1][k][0] ? 0 : 1; s.push(Math.abs(F[i][k][1] - F[i][k - 1][1]) * N / clip.duration); }
  act.stop(); mixer.uncacheRoot(root);
  s.sort((a, b) => a - b); return clamp(s[s.length >> 1], 0.6, 2.2);
}

const smoothstep = (x) => x * x * (3 - 2 * x);
let WALK = 1.2;            // m/s the Walk clip moves at — measured from the clip when it loads
const _v = new THREE.Vector3(), _look = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _lq = new THREE.Quaternion(), _lq2 = new THREE.Quaternion(), _lq3 = new THREE.Quaternion();

export class Inmate {
  constructor({ pos, yaw = 0, home = pos, roam = 9 }) {
    this.model = cloneSkinned(T.scene);
    this.model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    this.fingers = calibrateFingers(this.model, HERO.seed); this.clear = armsClear(this.model); this.lay = readyArms(this.model); this.id = 'vazen'; this.nick = 'Väzeň';
    this.man = dressMan(this.model, HERO.body, T.parts, { twin: { seed: HERO.seed, hair: HERO.hair, shaved: HERO.shaved } });
    this.visual = new THREE.Group(); this.visual.rotation.y = Math.PI;   // the asset faces -Z; the game uses +Z as forward
    this.visual.add(this.model);
    this.root = new THREE.Group(); this.root.add(this.visual); scene.add(this.root);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.act = {};
    for (const clip of T.animations) {
      const a = this.mixer.clipAction(clip);
      a.enabled = true; a.setEffectiveWeight(0); a.play();
      this.act[clip.name] = a;
    }
    this.ONCE = ['HandsUp', 'GetDown', 'ProneHands', 'GetUp'];
    for (const n of this.ONCE) {
      const a = this.act[n]; if (!a) continue;
      a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.paused = true; a.time = 0;
    }
    this.act.Walk.time = Math.random() * this.act.Walk.getClip().duration;
    this.w = Object.fromEntries(Object.keys(this.act).map((n) => [n, n === 'Idle' ? 1 : 0]));
    this.held = 0;            // seconds spent with the hands up

    this.pos = pos.clone(); this.yaw = yaw; this.speed = 0;
    this.home = home.clone(); this.roam = roam;
    this.state = 'pause'; this.wait = 1 + Math.random() * 2; this.path = null;
    this.calm = 0;            // seconds since he was last covered
    this.threatFrom = new THREE.Vector3();
    this.onGetDown = null;    // callback (inmate) when he starts going down
    this.hips = this.model.getObjectByName('mixamorigHips');
    this.headBone = this.model.getObjectByName('mixamorigHead'); this.neckBone = this.model.getObjectByName('mixamorigNeck');
    this.arms = ['Left', 'Right'].map((k) => [this.model.getObjectByName(`mixamorig${k}Arm`), this.model.getObjectByName(`mixamorig${k}ForeArm`)]).filter(([a, b]) => a && b);
    this.body = this.pos.clone();  // where his hips are on the ground (lying down moves them ~1 m ahead of pos)
  }

  get down() { return ['down', 'hands', 'prone', 'up'].includes(this.state); }

  hurtClip(n) { return ((this.hurtClips ??= {})[n] ??= T.clip(n)); }      // (src/wounded.js moves him once he is hit)
  play(n) { const a = this.act[n]; if (!a) return false; a.reset(); a.paused = false; a.timeScale = 1; a.play(); return true; }
  done(n) { const a = this.act[n]; return !a || a.time >= a.getClip().duration - 1e-3; }
  progress(n) { const a = this.act[n]; return a ? clamp(a.time / a.getClip().duration, 0, 1) : 1; }
  /** 0 standing … 1 flat on the ground */
  lowness() {
    if (this.hurt) return this.hurt.low;
    if (this.state === 'down') return smoothstep(this.progress('GetDown'));
    if (this.state === 'hands' || this.state === 'prone') return 1;
    if (this.state === 'up') return 1 - smoothstep(this.progress('GetUp'));
    return 0;
  }

  /** Aim point for threat checks: chest standing, back when lying. */
  chest(out) {
    return out.set(this.body.x, this.pos.y + (1.25 - 0.95 * this.lowness()), this.body.z);
  }

  pickGoal() {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * this.roam;
      const f = nearestFree(this.home.x + Math.cos(a) * r, this.home.z + Math.sin(a) * r, 6);
      if (!f || Math.hypot(f[0] - this.pos.x, f[1] - this.pos.z) < 2.5) continue;
      const path = findPath(this.pos.x, this.pos.z, f[0], f[1]);
      if (path && path.length) { this.path = path; return true; }
    }
    return false;
  }

  /** threat: a rifle is on him now; from: where it's pointed from (the shooter). */
  update(dt, threat, from) {
    if (this.hurt) { this.hurt.update(dt); return; }
    if (threat) { this.calm = 0; this.threatFrom.copy(from); } else this.calm += dt;
    const face = (rate) => {
      const ty = Math.atan2(this.threatFrom.x - this.pos.x, this.threatFrom.z - this.pos.z);
      this.yaw += wrapAngle(ty - this.yaw) * (1 - Math.exp(-rate * dt));
    };
    // covered while walking / standing: hands up first
    if (threat && (this.state === 'pause' || this.state === 'walk')) {
      this.path = null; this.held = 0;
      this.state = this.play('HandsUp') || this.act.GetDown ? 'handsup' : 'freeze';
      this.onGetDown?.(this);
    }
    let target = 0;
    if (this.state === 'pause') {
      this.wait -= dt;
      if (this.wait <= 0) { if (this.pickGoal()) this.state = 'walk'; else this.wait = 1.5; }
    } else if (this.state === 'walk') {
      const g = this.path && this.path[0];
      if (!g) { this.state = 'pause'; this.wait = 2 + Math.random() * 5; }
      else {
        const dx = g.x - this.pos.x, dz = g.z - this.pos.z, d = Math.hypot(dx, dz);
        if (d < 0.4) this.path.shift();
        else {
          const ty = Math.atan2(dx, dz);
          this.yaw += wrapAngle(ty - this.yaw) * (1 - Math.exp(-3.5 * dt));
          target = WALK * clamp(Math.cos(wrapAngle(ty - this.yaw)), 0.2, 1);   // slow down to turn
        }
      }
    } else if (this.state === 'handsup') {
      face(6); this.held += dt;
      if (this.calm > 1.5) { this.state = 'pause'; this.wait = 1 + Math.random() * 2; }                   // left alone
      else if (this.held > 1.3 && this.done('HandsUp') && this.play('GetDown')) this.state = 'down';     // still covered: get down
    } else if (this.state === 'down') {
      if (this.progress('GetDown') < 0.3) face(6);
      if (this.done('GetDown')) this.state = this.play('ProneHands') ? 'hands' : 'prone';               // flat first, THEN hands on the head
    } else if (this.state === 'hands') {
      if (this.done('ProneHands')) this.state = 'prone';
    } else if (this.state === 'freeze') {
      face(6);
      if (this.calm > 3) { this.state = 'pause'; this.wait = 1 + Math.random() * 2; }
    } else if (this.state === 'prone') {
      if (this.calm > 5) { this.state = this.play('GetUp') ? 'up' : 'pause'; this.wait = 1.5; }
    } else if (this.state === 'up') {
      if (this.done('GetUp')) {
        // he stands up a step or so away from where he lay down: move him there and cut straight to Idle
        // (a cross-fade would drag the standing body back across the ground to the old spot)
        this.pos.x = this.body.x; this.pos.z = this.body.z; collide(this.pos);
        this.w.GetUp = 0; this.w.Idle = 1; this.act.GetUp.setEffectiveWeight(0);
        this.state = 'pause'; this.wait = 1.5 + Math.random() * 2;
      }
    }

    this.speed = damp(this.speed, target, 6, dt);
    if (this.speed > 0.01) {
      this.pos.x += Math.sin(this.yaw) * this.speed * dt;
      this.pos.z += Math.cos(this.yaw) * this.speed * dt;
      collide(this.pos);
    }
    this.pos.y = groundHeightAt(this.pos.x, this.pos.z, this.pos.y);

    // clip weights: Idle ↔ Walk by speed; GetDown while going down / up; Prone once flat
    const want = Object.fromEntries(Object.keys(this.act).map((n) => [n, 0]));
    const CLIP = { handsup: 'HandsUp', down: 'GetDown', hands: 'ProneHands', prone: 'Prone', up: 'GetUp' };
    const c = CLIP[this.state];
    if (c && this.act[c]) want[c] = 1;
    else if (this.state === 'prone' && this.act.ProneHands) want.ProneHands = 1;
    else { const k = clamp(this.speed / (WALK * 0.6), 0, 1); want.Walk = k; want.Idle = 1 - k; }
    for (const n in want) {
      this.w[n] = damp(this.w[n], want[n], 9, dt);
      this.act[n]?.setEffectiveWeight(this.w[n]);
    }
    this.act.Walk.setEffectiveTimeScale(clamp(this.speed / WALK, 0.1, 1.6));       // = the ground speed, so the planted foot stays planted
    this.clear.undo(); this.mixer.update(dt); this.clear.mixed(dt); curlFingers(this.fingers, this.down ? 0 : 1, 0);

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    this.root.updateMatrixWorld(true);
    // the retargeted idle holds his upper arms ~30° out from his sides, like a gunslinger: a man standing about lets them hang
    const iw = (this.w.Idle ?? 0) * (1 - (this.w.HandsUp ?? 0));
    if (iw > 0.01) this.relaxArms(iw);
    if (!this.down && !this.w.HandsUp) this.clear(1, dt);
    // armed men walking up: he keeps an eye on them, turning his head (and a little the neck) up to 60° their way
    if (from && !this.down) {
      const dx = from.x - this.pos.x, dz = from.z - this.pos.z, d = Math.hypot(dx, dz);
      const want = d < 12 && (this.state === 'pause' || this.state === 'walk') ? clamp(wrapAngle(Math.atan2(dx, dz) - this.yaw), -1.05, 1.05) : 0;
      this.lookYaw = (this.lookYaw ?? 0) + (want - (this.lookYaw ?? 0)) * (1 - Math.exp(-3 * dt));
      if (Math.abs(this.lookYaw) > 0.005 && this.headBone) {
        for (const [b, k] of [[this.neckBone, 0.4], [this.headBone, 0.6]]) {
          if (!b) continue;
          b.getWorldQuaternion(_lq); _lq2.setFromAxisAngle(_up, this.lookYaw * k).multiply(_lq);
          b.parent.getWorldQuaternion(_lq3).invert(); b.quaternion.copy(_lq3.multiply(_lq2)); b.updateMatrixWorld(true);
        }
      }
    }
    this.hips.getWorldPosition(this.body);
    this.man.update(dt, { mood: this.state === 'pause' || this.state === 'walk' ? 'calm' : 'fear', look: from && Math.hypot(from.x - this.pos.x, from.z - this.pos.z) < 12 ? _look.set(from.x, from.y + 1.6, from.z) : null });
  }

  relaxArms(k) { relaxUpperArms(this.arms, k); }

  /** Keep a walker (player) out of his body: a circle standing, a capsule along the ground when lying. */
  pushOut(p, r = 0.35) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let ax = this.body.x, az = this.body.z, bx = ax, bz = az, rad = 0.32;
    if (this.down) {
      const k = this.lowness();
      ax -= fx * 1.0 * k; az -= fz * 1.0 * k; bx += fx * 0.85 * k; bz += fz * 0.85 * k; rad = 0.3;
    }
    const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez;
    const t = L2 > 1e-6 ? clamp(((p.x - ax) * ex + (p.z - az) * ez) / L2, 0, 1) : 0;
    const cx = ax + ex * t, cz = az + ez * t, dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz), m = rad + r;
    if (d < m && d > 1e-4) { p.x = cx + dx / d * m; p.z = cz + dz / d * m; }
  }
}
