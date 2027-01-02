// Leopoldovská vzbura — Strecha Hradu: the people on the roof. The crowd's MPFB bodies (models/crowd, the same men as in the
// yard) with the crowd's shared clips (Anims.glb) retargeted onto each body, but none of the yard's walking AI: on a flat
// roof deck a man walks in straight lines between a few spots, and src/strecha.js decides where.
// (The loading part follows src/crowd.js; that module pulls in the yard's world, which this page does not have.)
import { THREE, camera, clamp, damp } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { manParts, manSource, dressMan } from './people_look.js';
import { twoBoneIK } from './gait.js';
import { armsClear } from './arms_clear.js';
import { IDLES, TAUNTS, noSnap } from './nosnap.js';
import { makeSteps } from './steps.js';
import { manDetail } from './lod.js';
import { readyArms, softTwist, softWrist } from './officer.js';
import { coverHead } from './cover_head.js';
import { calibrateFingers, curlFingers } from './fingers.js';

const HIPS = 'mixamorigHips';
const loader = new GLTFLoader();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
function restOf(root) {
  const rest = new Map(); let hipsY = 1;
  root.traverse((o) => { if (o.isBone) { rest.set(o.name, o.quaternion.clone()); if (o.name === HIPS) hipsY = o.position.y; } });
  return { rest, hipsY };
}
// Clips whose hips' travel is the body's own movement (a hit reaction staggers him, a fall carries him off the
// parapet): the travel comes out of the hips track and is kept as root motion (clip.userData.root), which Person moves
// the root by, so a reaction cut short by the next hit leaves him where it took him (no slide back in the cross-fade).
// Fall*: the vertical travel too (Mixamo's Falling Into Pool starts on a 3 m board; the game's root is the parapet).
// GetDown: he kneels where he stands and lies down ahead of his knees (kept in place, the legs slid back under him by a metre).
const ROOTED = /^(Hit|Fall(Start|Balance)|GetDown|KneelFall|StandFall|W(?=[A-Z])|R(?=[A-Z]))/, CRAWL = /^R(Run)?Crawl$/;      // (on all fours: the root is moved from the code, as in a walk, at the speed the clip travels)
// a bone keeps its pose relative to its own rest; the hips' travel scales with the hip height
function retarget(clip, mine, REF) {
  const tracks = [], k = mine.hipsY / REF.hipsY;
  const rooted = ROOTED.test(clip.name), vertical = clip.name.startsWith('Fall');
  let root = null;
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf('.'), bone = t.name.slice(0, dot), prop = t.name.slice(dot + 1);
    if (prop === 'quaternion') {
      const Rc = mine.rest.get(bone), Rr = REF.rest.get(bone);
      if (!Rc || !Rr) continue;
      const D = _q.copy(Rc).multiply(_q2.copy(Rr).invert()).clone();
      const v = t.values.slice(), q = new THREE.Quaternion();
      for (let i = 0; i < v.length; i += 4) { q.fromArray(v, i).premultiply(D); q.toArray(v, i); }
      tracks.push(new THREE.QuaternionKeyframeTrack(t.name, t.times, v));
    } else if (prop === 'position' && bone === HIPS) {
      const v = t.values.slice();
      for (let i = 0; i < v.length; i++) v[i] *= k;
      if (rooted) {          // travel relative to the first frame, in the hips' parent space (made model space in loadBody)
        const r = new Float32Array(v.length);
        for (let i = 0; i < v.length; i += 3) { r[i] = v[i] - v[0]; r[i + 1] = vertical ? v[i + 1] - v[1] : 0; r[i + 2] = v[i + 2] - v[2]; }
        root = { times: Float32Array.from(t.times), local: r };
        if (vertical) for (let i = 1; i < v.length; i += 3) v[i] = mine.hipsY;      // the body stands where the root is
      }
      // in place: the deck walk is driven from code, the clip only bobs (x/z of the hips' travel dropped)
      for (let i = 0; i < v.length; i += 3) { v[i] = 0; v[i + 2] = 0; }
      tracks.push(new THREE.VectorKeyframeTrack(t.name, t.times, v));
    }
  }
  const out = new THREE.AnimationClip(clip.name, clip.duration, tracks);
  if (root) out.userData = { root };
  return out;
}

let REF = null;
export async function loadClips() {
  if (REF) return REF;
  const anims = await loader.loadAsync('models/crowd/Anims.glb');
  // the animator-made Mixamo walk and run (as the crowd walks in the yard), merged into the same clip set
  const mx = await loader.loadAsync('models/crowd/MixamoWalks.glb').catch(() => null);
  if (mx) anims.animations.push(...mx.animations);
  // Strecha: hit reactions (Mixamo, MotionBricks back into Idle: kimodo/flows/hits.json) and Rudo's fall (blender/crowd_hits.sh)
  const hits = await loader.loadAsync('models/crowd/HitReacts.glb').catch(() => null);
  if (hits) anims.animations.push(...hits.animations);
  // men hit for real: falls, writhing on the ground (blender/crowd_wounded.sh), as in the yard
  const shot = await loader.loadAsync('models/crowd/Wounded.glb').catch(() => null);
  if (shot) anims.animations.push(...shot.animations);
  // men scared by a hit beside them, and the one on the parapet losing his balance (blender/crowd_roof.sh)
  const roof = await loader.loadAsync('models/crowd/Roof.glb').catch(() => null);
  if (roof) anims.animations.push(...roof.animations);
  const r = restOf(anims.scene);
  REF = { clips: Object.fromEntries(anims.animations.map((a) => [a.name, a])), rest: r.rest, hipsY: r.hipsY };
  return REF;
}

/** One body of the roster, its materials made; `clips` retargeted onto it. */
export async function loadBody(c) {
  const ref = await loadClips();
  const { src, twin } = await manSource('', c.id), [gltf, parts] = await Promise.all([loader.loadAsync(`models/crowd/${src}.glb`), manParts('', src)]);
  const man = dressMan(gltf.scene, c.id, parts, { twin });
  const mine = restOf(gltf.scene);
  const clips = {};
  for (const [name, clip] of Object.entries(ref.clips)) clips[name] = retarget(clip, mine, ref);
  // root motion from the hips' parent space into the model's: the armature's scale and turn at rest
  gltf.scene.updateMatrixWorld(true);
  const hp = gltf.scene.getObjectByName(HIPS)?.parent, M = new THREE.Matrix4();
  if (hp) M.copy(gltf.scene.matrixWorld).invert().multiply(hp.matrixWorld);
  const M3 = new THREE.Matrix3().setFromMatrix4(M), e = new THREE.Vector3();
  for (const c of Object.values(clips)) {
    const r = c.userData?.root; if (!r) continue;
    r.v = new Float32Array(r.local.length);
    for (let i = 0; i < r.local.length; i += 3) e.fromArray(r.local, i).applyMatrix3(M3).toArray(r.v, i);
  }
  // the ground speed each locomotion clip was made for, on this body: the root is moved at the speed the feet set
  const gait = {};
  for (const n in clips) if (CRAWL.test(n) && clips[n].userData?.root) { const r = clips[n].userData.root, e = r.v.length - 3; gait[n] = Math.hypot(r.v[e], r.v[e + 2]) / clips[n].duration; delete clips[n].userData.root; }
  for (const n of ['MxWalk', 'MxRun', 'Walk', 'Run']) if (clips[n]) gait[n] = strideSpeed(gltf.scene, clips[n]);
  return { c, scene: gltf.scene, clips, gait, man, parts };
}

// Ground speed an in-place walk was made for, on this body: the speed at which the planted foot stands still (feet
// sampled through one cycle; for each candidate speed the lower foot's slip summed; the least slip wins), as in crowd.js.
const _fv = new THREE.Vector3();
const _gl = new THREE.Vector3(), _tq = new THREE.Quaternion();
const _r0 = new THREE.Vector3(), _r1 = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
export function strideSpeed(model, clip) {
  const mixer = new THREE.AnimationMixer(model), act = mixer.clipAction(clip).play();
  const feet = ['mixamorigLeftFoot', 'mixamorigRightFoot'].map((n) => model.getObjectByName(n));
  const top = model.parent; const keep = [model.position.clone(), model.quaternion.clone()];
  const n = Math.max(30, Math.round(clip.duration * 30)), dt = clip.duration / n, F = [[], []];
  for (let k = 0; k <= n; k++) {
    mixer.setTime(dt * k); model.updateMatrixWorld(true);
    const inv = model.matrixWorld.clone().invert();
    feet.forEach((f, i) => { f.getWorldPosition(_fv).applyMatrix4(inv).applyMatrix4(model.matrix); F[i].push([_fv.x, _fv.y, _fv.z]); });
  }
  act.stop(); mixer.uncacheRoot(model); void top; void keep;
  let best = 1, bestCost = Infinity;
  for (let v = -7; v <= 7; v += 0.01) {
    let cost = 0;
    for (let k = 1; k <= n; k++) { const i = F[0][k][1] < F[1][k][1] ? 0 : 1, a = F[i][k], p = F[i][k - 1]; cost += Math.hypot(a[0] - p[0], a[2] + v * dt - p[2]); }
    if (cost < bestCost) { bestCost = cost; best = v; }
  }
  return Math.abs(best);
}

const ANGRY = /^(Fists|Punch|Club|Taunt|Throw|Beckon|Shout|Pry|Hold)/, AFRAID = /^(Cower|Beg|Flinch|HandsUp|Get|Prone|BackOff|Hit|Fall|R[A-Z]|W[A-Z]|StandFall|KneelFall)/, TWIN_HAIR = ['#2a1c12', '#4a3423', '#8d8a86', '#6b4526', '#17120e']; let twins = 0;
const _cam = new THREE.Vector3();
// What IK writes on top of a clip may not flip a joint from one frame to the next (the elbow or knee had two ways to go): at most `max` rad per 1/60 s.
function limitTurn(memo, bones, dt, max) {
  const step = max * Math.max(1, dt * 60);
  for (const b of bones) {
    const p = memo.get(b);
    if (!p) { memo.set(b, b.quaternion.clone()); continue; }
    if (p.angleTo(b.quaternion) > step) b.quaternion.copy(p.rotateTowards(b.quaternion, step)); else p.copy(b.quaternion);
  }
}
/** A man on the roof: a root (position + yaw about Y), an AnimationMixer, crossfades between the crowd's clips. */
/** The telescopic sight: k = how much nearer it brings a man, half = its half angle (rad). Men in it get their hair and a living face as if they stood that near (at 33 m they had neither). */
export const sight = { k: 1, half: 0 }, _dir = new THREE.Vector3();

export class Person {
  constructor(body, { clone = false, name = '' } = {}) {
    this.name = name || body.c.name;
    this.model = clone ? cloneSkinned(body.scene) : body.scene;
    this.man = clone ? dressMan(this.model, body.c.id, body.parts, { twin: { seed: name || String(++twins), hair: TWIN_HAIR[twins++ % TWIN_HAIR.length], shaved: twins % 4 === 3 } }) : body.man;      // the double: the same build, another face
    this.mood = null; this.talk = 0; this.eyes = null;       // (set by the level; the mood otherwise follows from the clip)
    this.clips = body.clips; this.gait = body.gait || {};
    this.root = new THREE.Group();
    const visual = this.visual = new THREE.Group(); visual.rotation.y = Math.PI; visual.add(this.model); this.root.add(visual);      // the asset faces -Z; yaw 0 = +Z
    this.lay = readyArms(this.model);          // (still in the bind pose)
    this.mixer = new THREE.AnimationMixer(this.model); this.clear = armsClear(this.model); this.clearK = 1; this.fingers = calibrateFingers(this.model, this.name); this.fistK = 0;      // as in the yard: his hands stay out of his jacket, his fingers rest a little curled or close into fists
    this.act = null; this.actName = '';
    this.snap = noSnap((n) => this.model.getObjectByName('mixamorig' + n)); this.legMemo = new Map(); this.giveMemo = new Map(); this.holdMemo = new Map();      // nothing in his pose snaps (nosnap.js, as in the yard)
    this.yaw = 0; this.pos = this.root.position;
    const b = (n) => this.model.getObjectByName('mixamorig' + n);
    this.bones = { head: b('Head'), neck: b('Neck'), spine: b('Spine2') || b('Spine1'), hips: b('Hips'), rHand: b('RightHand'), lHand: b('LeftHand'),
      lFoot: b('LeftFoot'), rFoot: b('RightFoot'), lKnee: b('LeftLeg'), rKnee: b('RightLeg') };
    this.play('Idle');
  }
  play(name, { once = false, fade = 0.3, speed = 1, at = 0 } = {}) {
    if (this.actName === name && !once && this.act?.isRunning() && this.clips[name]) return this.act.getClip().duration;
    let clip = this.clips[name]; if (!clip) return 0;
    if (name === 'Taunt') { const l = TAUNTS.filter((n) => this.clips[n] && this.clips[n] !== this.act?.getClip()); clip = this.clips[l[Math.floor(Math.random() * l.length)]] ?? clip; }      // another gesture every time
    if (name === 'Idle') clip = this.clips[this.plain ??= IDLES[1 + Math.floor(Math.random() * (IDLES.length - 1))]] ?? clip;
    const a = this.mixer.clipAction(clip), mix = this.mix ??= new Map();
    if (!this.act) { for (const x of mix.keys()) if (x !== a) x.stop(); mix.clear(); }
    const had = mix.get(a) || 0;
    if (once || had < 0.01) { a.reset(); a.time = at; }      // (a clip still fading out goes on from where it is)
    a.timeScale = speed; a.paused = false;
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    a.enabled = true; const w = this.act ? had : 1; a.setEffectiveWeight(w); mix.set(a, w);
    // our own crossfade, from whatever each clip weighs NOW: three.js's crossFadeFrom put a clip still fading in back to full weight, and the man jumped
    this.fading = w < 1 ? { to: a, w, T: Math.max(fade, 1e-3), k: 0, from: [...mix].filter(([x]) => x !== a) } : null;
    a.play();
    this.act = a; this.actName = name;
    // root motion: from here on the root follows the clip's own travel (see ROOTED)
    const r = clip.userData?.root;
    this.rm = r ? { a, r, t: at } : null;
    return clip.duration / speed;
  }
  /** The root's travel in a rooted clip between clip times t0 and t1, in the model's space. */
  rootAt(r, t, out) {
    const T = r.times, n = T.length;
    if (t <= T[0]) return out.fromArray(r.v, 0);
    if (t >= T[n - 1]) return out.fromArray(r.v, (n - 1) * 3);
    let i = 1; while (T[i] < t) i++;
    const u = (t - T[i - 1]) / (T[i] - T[i - 1]);
    return out.set(r.v[i * 3 - 3] + (r.v[i * 3] - r.v[i * 3 - 3]) * u, r.v[i * 3 - 2] + (r.v[i * 3 + 1] - r.v[i * 3 - 2]) * u,
      r.v[i * 3 - 1] + (r.v[i * 3 + 2] - r.v[i * 3 - 1]) * u);
  }
  /** Velocity (world, m/s) of the root motion right now, for a hand-over to physics. */
  rootVel(out) {
    out.set(0, 0, 0);
    const m = this.rm; if (!m) return out;
    const t = m.a.time, h = 1 / 30;
    this.rootAt(m.r, t, _r1); this.rootAt(m.r, Math.max(0, t - h), _r0);
    return out.subVectors(_r1, _r0).divideScalar(h).applyAxisAngle(_up, Math.PI + this.yaw);
  }
  get clipT() { return this.act ? this.act.time / (this.act.getClip().duration || 1) : 0; }
  /** Between kneeling and standing the blend of two clips took his feet down through the roof: he is raised so they stay on it. */
  grounded(dt) {
    let up = 0;
    if (this.fading && !this.rm) {
      this.toes ??= ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].map((n) => this.model.getObjectByName('mixamorig' + n)).filter(Boolean);
      this.root.updateMatrixWorld(true);
      let low = Infinity; for (const b of this.toes) low = Math.min(low, b.getWorldPosition(_r0).y);
      up = clamp(-0.01 - (low - this.pos.y - this.visual.position.y), 0, 0.3);
    }
    this.visual.position.y = up > this.visual.position.y ? up : damp(this.visual.position.y, up, 8, dt);
  }
  blend(dt) {
    const F = this.fading; if (!F) return;
    F.k = Math.min(1, F.k + dt / F.T);
    const to = F.w + (1 - F.w) * F.k; F.to.setEffectiveWeight(to); this.mix.set(F.to, to);
    for (const [x, w] of F.from) { if (F.k >= 1) { x.stop(); this.mix.delete(x); continue; } const v = w * (1 - F.k); x.setEffectiveWeight(v); this.mix.set(x, v); }
    if (F.k >= 1) this.fading = null;
  }
  update(dt) {
    this.root.rotation.y = this.yaw; this.blend(dt);
    this.giveUndo(); this.clear.undo(); this.snap.undo(); this.mixer.update(dt); this.snap.after(dt, /^(Punch|Club)/.test(this.actName) ? 'blow' : /^(Throw|Hit|Fall|KneelFall|StandFall|R(Slip|Trip|Edge|Teeter))/.test(this.actName)); this.clear.mixed(dt, /^(Punch|Club)/.test(this.actName) ? 'blow' : /^(Throw|Hit|Fall|KneelFall|StandFall|R(Slip|Trip|Edge|Teeter))/.test(this.actName)); this.grounded(dt); this.giveUp(dt); this.holding(dt); this.footwork(dt); this.gazing(dt); this.jolting(dt); let near = Infinity;
    this.fistK += ((/^(Fists|IdleBox|Punch)/.test(this.actName) ? 1 : 0) - this.fistK) * (1 - Math.exp(-7 * dt)); curlFingers(this.fingers, 1, Math.max(this.fistK * (this.fists ? 0 : 1), this.fists?.[0] ?? 0), Math.max(this.fistK * (this.fists ? 0 : 1), this.fists?.[1] ?? 0));
    if (this.man && camera) { let d = camera.getWorldPosition(_cam).distanceTo(this.pos); if (sight.k > 1) { camera.getWorldDirection(_dir); _r0.copy(this.pos).sub(_cam); _r0.y += 1.2; if (_r0.angleTo(_dir) < sight.half + 1.3 / d) d /= sight.k; } near = d; this.man.far(d); manDetail(this, d); if (d < 14) this.man.update(dt, { mood: this.mood ?? (ANGRY.test(this.actName) ? 'angry' : AFRAID.test(this.actName) ? 'fear' : 'calm'), talk: this.talk, look: this.eyes ?? this.gaze }); }
    // not lying down or holding his head: there the hands belong on him or on the floor
    const free = near < 12 && !this.bound && !/^(Prone|Get|Cower|Beg|Flinch|Hit|Fall|KneelFall|StandFall|Punch|Club|R[A-Z]|W[A-Z])/.test(this.actName); this.clearK += ((free ? 1 : 0) - this.clearK) * (1 - Math.exp(-8 * dt)); if (this.clearK > 0.02 && near < 14) this.clear(this.clearK, dt);
    if (near < 45 && this.lay.length) { this.gave = [...this.lay.flatMap((a) => [a.up, a.fore, a.hand].map((b) => [b, b.quaternion.clone()])), ...(this.gave || [])]; this.coverK = (this.coverK || 0) + ((!this.bound && this.actName === 'Cower' ? 1 : 0) - (this.coverK || 0)) * (1 - Math.exp(-6 * dt)); if (this.coverK > 0.02) coverHead(this, this.coverK); for (const a of this.lay) { softTwist(a); softWrist(a); } }
    const m = this.rm;
    if (m && m.a === this.act) {
      const t = m.a.time;
      if (t !== m.t) {      // the model is turned half round inside the root (the asset faces -Z), then the yaw
        this.rootAt(m.r, t, _r1); this.rootAt(m.r, m.t, _r0);
        this.pos.add(_r1.sub(_r0).applyAxisAngle(_up, Math.PI + this.yaw));
        m.t = t;
      }
    }
  }
  /** Standing, his feet stay where they are on the floor and step over one at a time (steps.js); `steps`: also while he circles round his man. */
  footwork(dt) {
    const g = (n) => this.model.getObjectByName('mixamorig' + n), B = this.legB ??= ['Left', 'Right'].map((s) => [g(s + 'UpLeg'), g(s + 'Leg'), g(s + 'Foot')]), keep = B.flat().map((b) => [b, b.quaternion.clone()]); this.root.updateMatrixWorld(true);
    const stands = !this.rm && /^(Idle|Fists|Taunt|Beckon|HandsUp|Cower)/.test(this.actName) && !(this.actName === 'Cower' && this.still);
    if ((this.stepper ??= makeSteps(B))(dt, !!this.steps || stands || (!this.rm && /^(P?Walk|WalkBack|Run|Mx|BackOff)/.test(this.actName) ? 'go' : false), this.pos, this.yaw)) { this.gave = [...(this.gave || []), ...keep]; limitTurn(this.legMemo, B.flat(), dt, 0.28); }
    else this.legMemo.clear();
  }
  /** Standing, on his knees (crouching) or lying: what a round does to him depends on it. */
  get posture() { const h = this.bones.hips.getWorldPosition(_r0).y - this.pos.y, n = this.bones.neck.getWorldPosition(_r1).y - this.pos.y; return h < 0.42 && n - h < 0.2 ? 'lie' : n < 1.12 ? 'kneel' : 'stand'; }
  /** Turn a bone by `a` rad about a world axis, over what the clip has put there. */
  twist(b, ax, a) { b.quaternion.copy(b.parent.getWorldQuaternion(_q2).invert().multiply(_tq.setFromAxisAngle(ax, a).multiply(b.getWorldQuaternion(_q)))); b.updateMatrixWorld(true); }
  /** He looks at a place (this.gaze, world; null: where the clip looks): the head leads, the neck and the chest follow, as far as a neck goes; the rest is for his feet. */
  gazing(dt) {
    const G = this.gz ??= { y: 0, p: 0, vy: 0, vp: 0, w: 1, om: 6 + Math.random() * 3.5 }, n = this.actName, can = /^(Prone|Get|Fall|W[A-Z]|KneelFall|StandFall|Hit|Throw|RSlip|RTrip|RTeeter|REdge|RWobble|RRunCrawl)/.test(n) ? 0 : /^Cower/.test(n) ? 0.35 : 1;
    G.w += (can - G.w) * (1 - Math.exp(-5 * dt)); let y = 0, p = 0;
    if (this.gaze) { const h = this.bones.head.getWorldPosition(_r0), dx = this.gaze.x - h.x, dz = this.gaze.z - h.z; let a = Math.atan2(dx, dz) - this.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(a) > 2.3 && a * G.y < 0) a = -a; y = clamp(a, -1.25, 1.25); p = clamp(Math.atan2(this.gaze.y - h.y, Math.hypot(dx, dz)), -0.75, 0.7); }
    for (let k = 0, m = dt > 0.02 ? 2 : 1, h = dt / m; k < m; k++) { G.vy += (G.om * G.om * (y - G.y) - 2 * G.om * G.vy) * h; G.y += G.vy * h; G.vp += (G.om * G.om * (p - G.p) - 2 * G.om * G.vp) * h; G.p += G.vp * h; }
    if (G.w < 0.02 || Math.abs(G.y) + Math.abs(G.p) < 0.01) return; const B = this.gazeB ??= ['Spine2', 'Neck', 'Head'].map((q) => this.model.getObjectByName('mixamorig' + q)); if (B.some((b) => !b)) return;
    this.root.updateMatrixWorld(true); this.gave = [...B.map((b) => [b, b.quaternion.clone()]), ...(this.gave || [])]; const a = this.yaw + G.y, L = _gl.set(Math.cos(a), 0, -Math.sin(a));
    [[0.2, 0], [0.33, 0.35], [0.47, 0.65]].forEach(([ky, kp], i) => { this.twist(B[i], _up, G.y * ky * G.w); if (kp) this.twist(B[i], L, -G.p * kp * G.w); });
  }
  /** A round reaches him while he is down (jolt(dir, power, how)): on his knees he stays there, the trunk jerks away from it and curls, the head ducks; lying on his
      belly ('lie') his back arches, a leg kicks, he shudders; on his back ('back') he curls up. */
  jolt(dir, power = 1, how = this.posture === 'lie' ? 'lie' : 'kneel') { this.jolted = { t: 0, power, how, leg: Math.random() < 0.5, ax: new THREE.Vector3(dir.z, 0, -dir.x).normalize() }; }
  jolting(dt) {
    const J = this.jolted; if (!J) return; J.t += dt; const end = J.how === 'kneel' ? 0.7 : 1.5; if (J.t > end) { this.jolted = null; return; }
    const g = (n) => this.model.getObjectByName('mixamorig' + n), B = this.joltB ??= [g('Spine'), g('Spine2'), g('Neck'), g('LeftLeg'), g('RightLeg'), g('LeftUpLeg'), g('RightUpLeg')], L = _gl.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), bump = (t, up, down) => (t < 0 ? 0 : t < up ? Math.sin(t / up * Math.PI / 2) : Math.max(0, 1 - (t - up) / down) ** 2);
    this.root.updateMatrixWorld(true); this.gave = [...B.map((b) => [b, b.quaternion.clone()]), ...(this.gave || [])];
    if (J.how === 'kneel') { const m = bump(J.t, 0.08, 0.62) * J.power; this.twist(B[0], J.ax, 0.17 * m); this.twist(B[1], J.ax, 0.15 * m); this.twist(B[1], L, 0.08 * m * Math.sin(J.t * 34)); this.twist(B[2], L, 0.3 * m); return; }
    const s = J.how === 'back' ? 1 : -1, m = bump(J.t, 0.09, 0.75) * J.power, k = bump(J.t - 0.05, 0.16, 0.8) * J.power, o = bump(J.t - 0.42, 0.2, 0.7) * J.power, sh = m * Math.sin(J.t * 31) * 0.05, [a, b] = J.leg ? [3, 4] : [4, 3];
    this.twist(B[0], L, s * 0.16 * m); this.twist(B[1], L, s * 0.2 * m + sh); this.twist(B[1], J.ax, 0.1 * m); this.twist(B[2], L, s * 0.24 * m - sh);
    if (s < 0) { this.twist(B[a], L, 1.05 * k); this.twist(B[b], L, 0.6 * o); } else { this.twist(B[a + 2], L, -0.45 * k); this.twist(B[a], L, 0.75 * k); }
  }
  giveUndo() { const S = this.gave; if (S) for (const [b, q] of S) b.quaternion.copy(q); this.gave = null; }
  /** Giving himself up: not every man with the same arms straight over the head. Some show open hands at the height of the face, some lace them behind the head,
      each a little differently, until he goes down on his hands. */
  giveUp(dt) {
    const on = this.actName === 'HandsUp' || (this.givesUp && /Walk/.test(this.actName)) || (this.actName === 'GetDown' && this.clipT < 0.3); this.giveK = (this.giveK || 0) + ((on ? 1 : 0) - (this.giveK || 0)) * (1 - Math.exp(-(on ? 5 : 4) * dt)); if (this.giveK < 0.01) { this.giveMemo.clear(); return; }
    const V = this.giveV ??= { head: Math.random() < 0.4, h: Math.random(), w: Math.random(), a: (Math.random() - 0.5) * 0.09, t: Math.random() * 9 }, g = (n) => this.model.getObjectByName('mixamorig' + n), B = this.giveB ??= ['Left', 'Right'].map((s) => [s === 'Left' ? 1 : -1, g(s + 'Arm'), g(s + 'ForeArm'), g(s + 'Hand')]);
    this.root.updateMatrixWorld(true); this.gave = B.flatMap((q) => q.slice(1).map((b) => [b, b.quaternion.clone()])); V.t += dt;
    const F = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), L = new THREE.Vector3(F.z, 0, -F.x), hp = this.bones.head.getWorldPosition(new THREE.Vector3());
    for (const [s, up, fore, hand] of B) {
      const sh = up.getWorldPosition(new THREE.Vector3()), to = (V.head ? hp : sh).clone(), pole = sh.clone();
      if (V.head) { to.addScaledVector(F, -0.08).addScaledVector(L, s * 0.06); to.y += 0.09; pole.addScaledVector(L, s * 0.9).addScaledVector(F, -0.15); pole.y += 0.12; }
      else { to.addScaledVector(L, s * (0.12 + V.w * 0.12)).addScaledVector(F, 0.15 + 0.01 * Math.sin(V.t * 1.7 + s)); to.y = hp.y + V.h * 0.18 + s * V.a + 0.008 * Math.sin(V.t * 2.3 + s); pole.addScaledVector(L, s * 0.7).addScaledVector(F, -0.1); pole.y -= 0.45; }
      twoBoneIK(up, fore, hand, to, pole, this.giveK);
    }
    limitTurn(this.giveMemo, B.flatMap((q) => q.slice(1)), dt, 0.17);
  }
  /** A bottle with a burning rag in his right hand (this.hold): the forearm forward, away from his clothes; hold.to (world): he leans and reaches there (the fire in the barrel). */
  holding(dt) {
    const H = this.hold; this.holdK = damp(this.holdK || 0, H ? 1 : 0, H ? 5 : 11, dt); if (this.holdK < 0.02) { this.holdMemo.clear(); this.holdBend = 0; return; }
    const g = (n) => this.model.getObjectByName('mixamorig' + n), B = this.holdB ??= [g('RightArm'), g('RightForeArm'), g('RightHand'), g('Spine')];
    this.root.updateMatrixWorld(true); this.gave = [...(this.gave || []), ...B.map((b) => [b, b.quaternion.clone()])];
    const F = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), L = new THREE.Vector3(F.z, 0, -F.x);
    this.holdBend = damp(this.holdBend || 0, H?.to ? 0.3 : 0, 4, dt);
    if (this.holdBend > 0.005) { const s = B[3], q = s.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(L, this.holdBend * this.holdK)); s.quaternion.copy(s.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q)); s.updateMatrixWorld(true); }
    const sh = B[0].getWorldPosition(new THREE.Vector3()), to = H?.to ? H.to.clone() : sh.clone().addScaledVector(F, 0.3).addScaledVector(L, -0.05).add(new THREE.Vector3(0, -0.28, 0));
    const pole = sh.clone().addScaledVector(L, -0.3).addScaledVector(F, -0.25); pole.y -= 0.45;
    twoBoneIK(B[0], B[1], B[2], to, pole, this.holdK);
    limitTurn(this.holdMemo, B.slice(0, 3), dt, 0.2);
    this.root.updateMatrixWorld(true);
  }
  /** Where his right hand grips a thing: in the palm. */
  grip(out) {
    const h = this.bones.rHand, k = this.knuckle ??= this.model.getObjectByName('mixamorigRightHandMiddle1') ?? this.model.getObjectByName('mixamorigRightHandIndex1') ?? h;
    return h.getWorldPosition(out).lerp(k.getWorldPosition(_r1), 0.75);
  }
  /** Turn toward (x, z) at `rate`. */
  face(x, z, dt, rate = 6) {
    const want = Math.atan2(x - this.pos.x, z - this.pos.z);
    let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-rate * dt));
    return Math.abs(d);
  }
  /** Walk (or go by the clip `how`) toward (x, z) at `speed` m/s; true once there. */
  walkTo(x, z, dt, speed = 1.25, how = null) {
    const dx = x - this.pos.x, dz = z - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.08 || d < 0.3 && !/Walk|Run|Crawl/.test(this.actName)) return true;      // (there already: no single step of a walk)
    const turn = this.face(x, z, dt, 8);
    const s = Math.min(d, speed * dt * clamp(1.4 - turn, 0.2, 1));
    this.pos.x += (dx / d) * s; this.pos.z += (dz / d) * s;
    // the feet set the pace: the clip plays at the rate whose planted foot keeps still at the speed the body moves
    // (a turn on the spot slows both together)
    const run = speed > 2.2, name = how && this.clips[how] ? how : run ? (this.clips.MxRun ? 'MxRun' : 'Run') : (this.clips.MxWalk ? 'MxWalk' : 'Walk');
    this.play(name, { fade: how ? 0.4 : 0.25 });
    const v = dt > 0 ? s / dt : 0, v0 = this.gait[name] || 1.3;
    if (this.act) this.act.timeScale = clamp(v / v0, 0.25, 2);
    return false;
  }
  /** Capsules (world) for the shot test: head sphere, trunk segment, legs. */
  capsules(out = []) {
    out.length = 0;
    const p = (bone, v) => bone.getWorldPosition(v);
    const B = this.bones;
    if (!this._v) this._v = Array.from({ length: 12 }, () => new THREE.Vector3());
    const [h, n, s, hp, lk, rk] = this._v;
    p(B.head, h); h.y += 0.08; p(B.neck, n); p(B.spine, s); p(B.hips, hp); p(B.lKnee, lk); p(B.rKnee, rk);
    out.push({ a: h, b: h, r: 0.14, part: 'head' }, { a: n, b: hp, r: 0.2, part: 'trunk' }, { a: hp, b: lk, r: 0.1, part: 'leg' }, { a: hp, b: rk, r: 0.1, part: 'leg' });
    const A = this.arms ??= ['LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'].map((n) => this.model.getObjectByName('mixamorig' + n)), w = A.map((b, i) => b && p(b, this._v[6 + i]));
    for (const i of [0, 1, 3, 4]) if (w[i] && w[i + 1]) out.push({ a: w[i], b: w[i + 1], r: 0.055, part: 'arm' });
    return out;
  }
}

/** Distance along the ray (o + t·d, |d| = 1, 0 ≤ t ≤ max) to the first touch of a capsule a–b of radius r, or -1. */
const _ab = new THREE.Vector3(), _ao = new THREE.Vector3(), _c1 = new THREE.Vector3(), _c2 = new THREE.Vector3();
export function rayCapsule(o, d, max, a, b, r) {
  // closest points between the ray segment and the capsule's axis
  _ab.subVectors(b, a); _ao.subVectors(o, a);
  const A = _ab.dot(_ab), B = _ab.dot(d), E = d.dot(_ao), F = _ab.dot(_ao);
  let t, s;
  const den = A - B * B;
  if (A < 1e-8) { s = 0; t = clamp(-E, 0, max); }
  else {
    t = den > 1e-8 ? clamp((B * F - A * E) / den, 0, max) : 0;
    s = clamp((F + B * t) / A, 0, 1);
    t = clamp(B * s - E, 0, max);
  }
  _c1.copy(o).addScaledVector(d, t); _c2.copy(a).addScaledVector(_ab, s);
  const dist = _c1.distanceTo(_c2);
  if (dist > r) return -1;
  return Math.max(0, t - Math.sqrt(Math.max(0, r * r - dist * dist)));
}
export { damp };
