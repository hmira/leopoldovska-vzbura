// Leopoldovská vzbura — the crowd: 20 more inmates, each his own man. Bodies from MPFB (blender/crowd_build.py, baked by
// crowd_bake.py into models/crowd/<id>.glb + colour / normal / ORM maps); all of them share one set of NVIDIA Kimodo clips
// (models/crowd/Anims.glb, retargeted onto one reference body in Blender), carried over to each body here at load time
// (rest-relative bone rotations, hip travel scaled by hip height).
//
// Everyone has an idle, a walk, a pace and a way of taking a rifle pointed at him:
//   surrender  hands up → down on the ground → hands on the head (like the first inmate)
//   beg        drops to his knees and begs
//   cower      crouches, arms over the head, trembles
//   flee       flinches, turns and runs away, hides crouched if still covered
//   defiant    hands up but backs away; lies down only if you keep him covered (or shoot near him)
//   aggressive taunts, raises his fists, comes at you, waves you over; a shot near him makes him think again
//   thrower    like aggressive, but throws stones from a distance
// Shots fired near an inmate push him further (crowdShot).
import { calibrateFingers, curlFingers } from './fingers.js';
import { easeJumps, IDLES, TAUNTS } from './nosnap.js';
import { makeSteps } from './steps.js';
import { armsClear } from './arms_clear.js';
import { PRISONERS } from './people_ways.js';
import { readyArms, layHand, softTwist, softWrist, lying } from './officer.js';
import { coverHead } from './cover_head.js';
import { THREE, scene, camera, clamp, damp, wrapAngle, canvasTex } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { makeLadder, ladderAt, tdPhase, passPhase, restPull, relaxUpperArms, twoBoneIK } from './gait.js';
import { ON, gap, planLie, strip, stripOf, toStrip } from './lie_plan.js';
import { standOff, collide, groundHeightAt, findPath, nearestFree, isFree, lineFree, spaceFree, lowAt, nav } from './world.js';
const _off = { x: 0, z: 0 };

import { lowGeometry, lodReady, getLodScale } from './lod.js';
import { manParts, manSource, dressMan } from './people_look.js';
import { sfx } from './audio.js';

const _frustum = new THREE.Frustum(), _projScreen = new THREE.Matrix4(), _sphere = new THREE.Sphere();
const _bm4 = new THREE.Matrix4(), _bq = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), _bp = new THREE.Vector3(), _bs = new THREE.Vector3(1, 1, 1);
let _blobs = null;
function ensureBlobs() {
  if (_blobs) return _blobs;
  const t = canvasTex(64, 64, (x, w, h) => {
    const g = x.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.42)'); g.addColorStop(0.55, 'rgba(0,0,0,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  _blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.95, 0.95), mat, 48);
  _blobs.count = 0; _blobs.frustumCulled = false; _blobs.renderOrder = 1; _blobs.userData.noAO = true;
  scene.add(_blobs);
  return _blobs;
}

const _lodCache = new Map();
function cachedLod(hi, ratio) {
  const key = `${hi.uuid}|${ratio}`;
  let g = _lodCache.get(key);
  if (g === undefined) { g = lowGeometry(hi, ratio); _lodCache.set(key, g); }
  return g;
}

const ratioFor = (p, lvl) => (lvl === 1 ? (p.body ? 0.45 : 0.5) : lvl === 2 ? (p.body ? 0.22 : 0.28) : (p.body ? 0.1 : 0.14));
function ensureParts(m) {
  if (m.parts) return;
  m.parts = [];
  m.root.traverse((o) => {
    if (!o.isMesh || !o.userData.man) return;             // (strands of hair thin out by themselves: man.far)
    const n = o.userData.man;
    m.parts.push({
      o, hi: o.geometry, shadow: o.castShadow, vis: o.visible,
      small: n === 'Lashes' || n === 'Teeth', body: n === 'Uniform' || n === 'Skin', hair: false,
    });
  });
}

/** For the loading screen: waits for the late textures (hair, beards, eyes) and builds every level of detail of the
 *  whole crowd now instead of two men a frame in the middle of the game. Returns the reduced geometries. */
export async function prewarmCrowd() {
  const made = [];
  if (!lodReady()) return made;
  for (const m of crowd) {
    ensureParts(m);
    for (const p of m.parts) if (!p.small) for (let lvl = 1; lvl <= 3; lvl++) made.push(cachedLod(p.hi, ratioFor(p, lvl)));
    await new Promise((r) => setTimeout(r, 0));
  }
  return made;
}

// full body to 13 m, then 45 % / 22 % / 10 % (it was 15 % from 7.5 m: lumpy heads and blocky hands on men a few steps away)
const LOD_AT = [13, 24, 38], LOD_HY = [1.2, 1.8, 2.5];
function setDetail(m, far0, allowShadow, budget) {
  const cur = m.detail ?? -1, far = far0 / getLodScale(); m.man?.far(far);
  let k = cur < 0 ? (far < LOD_AT[0] ? 0 : far < LOD_AT[1] ? 1 : far < LOD_AT[2] ? 2 : 3) : cur;
  while (k < 3 && far > LOD_AT[k] + LOD_HY[k]) k++;
  while (k > 0 && far < LOD_AT[k - 1] - LOD_HY[k - 1]) k--;
  if (m.forceLod) k = Math.max(k, m.forceLod);
  const canLod = k === 0 || lodReady();
  const nextK = canLod ? k : (cur < 0 ? 0 : cur);
  if (m.detail === nextK && m._sh === allowShadow) return;
  ensureParts(m);
  const propFor = (lvl) => (lvl === 1 ? 'lo' : lvl === 2 ? 'lo2' : 'lo3');
  // defer fresh LOD simplification to avoid frame spikes (max 2 inmates simplified per frame)
  const prop = propFor(nextK);
  const needsBuild = nextK > 0 && canLod && m.parts.some((p) => !p.small && p[prop] === undefined && !_lodCache.has(`${p.hi.uuid}|${ratioFor(p, nextK)}`));
  if (needsBuild && budget && budget.left <= 0) {
    if (m._sh !== allowShadow) { m._sh = allowShadow; for (const p of m.parts) p.o.castShadow = p.shadow && allowShadow; }
    return;
  }
  if (needsBuild && budget) budget.left--;
  m.detail = nextK; m._sh = allowShadow;
  for (const p of m.parts) {
    if (nextK > 0 && canLod && !p.small && p[prop] === undefined) p[prop] = cachedLod(p.hi, ratioFor(p, nextK));
    const g = nextK === 0 ? p.hi : (p[prop] || p.lo2 || p.lo || p.hi);
    p.o.geometry = g;
    p.o.castShadow = p.shadow && allowShadow;
    p.o.visible = p.vis && !(p.small && nextK > 0) && !(p.hair && nextK >= 3);
  }
}

const PERSONA = {
  pupkac: { idle: 'IdleBelly', walk: 'WalkHeavy', profile: 'beg', pace: 0.85, lines: ['Nestrieľajte, prosím vás!', 'Mám doma deti, pane!'] },
  gejza: { idle: 'IdleTalk', walk: 'WalkSwagger', profile: 'flee', pace: 1.05, lines: ['Ja nič, šéfe!', 'Utekajte, chalani!'] },
  fuzac: { idle: 'IdleSmoke', walk: 'WalkBack', profile: 'surrender', pace: 0.9, lines: ['Dobre, dobre, už ležím.', 'Kľud, pán veliteľ.'] },
  robo: { idle: 'IdleBox', walk: 'WalkSwagger', profile: 'aggressive', pace: 1.0, lines: ['No poď, ty frajer!', 'Strieľaj, keď si taký hrdina!'] },
  dedo: { idle: 'IdleHips', walk: 'WalkOld', profile: 'cower', pace: 0.75, lines: ['Ježišmária!', 'Nechajte ma, som starý chlap!'] },
  maros: { idle: 'IdleHips', walk: 'WalkSwagger', profile: 'thrower', pace: 1.0, lines: ['Na, chyť si!', 'Bachari, choďte domov!'] },
  patrik: { idle: 'Idle', walk: 'WalkBrisk', profile: 'cower', pace: 1.0, lines: ['Nie, nie, nie!', 'Ja som nič neurobil!'] },
  marek: { idle: 'IdleStretch', walk: 'WalkBrisk', profile: 'flee', pace: 1.1, lines: ['Zdrháme!', 'Preč, preč!'] },
  lubo: { idle: 'IdleTalk', walk: 'Walk', profile: 'defiant', pace: 0.95, lines: ['Kľud, kľud…', 'Ruky mám hore, vidíš?'] },
  lajos: { idle: 'IdleTalk', walk: 'WalkHeavy', profile: 'surrender', pace: 0.85, lines: ['Ja nič neviem, pane!', 'Už si ľahám, už!'] },
  stefan: { idle: 'IdleBox', walk: 'WalkSwagger', profile: 'aggressive', pace: 0.95, lines: ['Poď bližšie!', 'Bez flinty by si bol nikto!'] },
  juraj: { idle: 'IdleStretch', walk: 'WalkBrisk', profile: 'flee', pace: 1.05, lines: ['Preč odtiaľto!', 'Strieľajú!'] },
  vlado: { idle: 'IdleHips', walk: 'Walk', profile: 'beg', pace: 0.9, lines: ['Prosím vás, nie!', 'Odpustite mi!'] },
  karol: { idle: 'IdleSmoke', walk: 'WalkBack', profile: 'surrender', pace: 0.85, lines: ['Už idem, idem…', 'Netreba strieľať.'] },
  rasto: { idle: 'IdleWary', walk: 'WalkSwagger', profile: 'defiant', pace: 1.0, lines: ['Fajn, fajn, len pomaly.', 'Nič nemám, pozri!'] },
  dusan: { idle: 'IdleBox', walk: 'WalkLimp', profile: 'thrower', pace: 0.9, lines: ['Dostaneš, bachar!', 'Na, máš!'] },
  dezo: { idle: 'IdleTalk', walk: 'WalkBrisk', profile: 'flee', pace: 1.1, lines: ['Ááá, strieľa!', 'Mama!'] },
  igor: { idle: 'IdleHips', walk: 'WalkBack', profile: 'surrender', pace: 0.9, lines: ['Spolupracujem, pán strážnik.', 'Ležím, ležím.'] },
  kamil: { idle: 'Idle', walk: 'WalkLimp', profile: 'cower', pace: 0.95, lines: ['Nestrieľaj, braček!', 'Nie, prosím!'] },
  viliam: { idle: 'IdleTense', walk: 'WalkSwagger', profile: 'aggressive', pace: 0.95, lines: ['Vieš ty, kto som ja?', 'Poď sem, ak sa nebojíš!'] },
};

// Walks are generated (gait.js) on each body's own skeleton, so the planted foot stays planted at the speed the body moves;
// the persona's walk name picks the style. Style keys: see STYLES in gait.js.
const WALK_STYLE = {
  Walk: { speed: 1.45, cadence: 118 },
  WalkBrisk: { speed: 2.0, cadence: 132, arm: 0.4, lift: 0.09, lean: 5 },
  WalkSwagger: { speed: 1.4, cadence: 112, sway: 0.032, roll: 0.055, twist: 0.2, arm: 0.36, width: 1.2, lean: 0, bob: 0.02, pelvisYaw: 0.1 },
  WalkHeavy: { speed: 1.1, cadence: 102, sway: 0.04, roll: 0.05, lean: -3, width: 1.3, drop: 0.055, arm: 0.2, lift: 0.05, hs: 10, bob: 0.03 },
  WalkOld: { speed: 0.95, cadence: 104, lean: 9, drop: 0.07, lift: 0.04, arm: 0.14, elbow: 0.4, sway: 0.02, to: 12, hs: 8, bob: 0.012 },
  WalkLimp: { speed: 1.1, cadence: 98, roll: 0.08, sway: 0.042, lean: 3, arm: 0.15, lift: 0.05 },
  WalkBack: { speed: 1.3, cadence: 112, arm: 0.08, elbow: 0.7, lean: 4, twist: 0.04 },
};

// which Mixamo walk each persona's style is built on (SadWalk: head down, shoulders in)
const MX_FOR = { Walk: 'MxWalk', WalkBrisk: 'MxWalk', WalkSwagger: 'MxWalk', WalkBack: 'MxWalk', WalkHeavy: 'MxSad', WalkOld: 'MxSad', WalkLimp: 'MxSad' };

const HIPS = 'mixamorigHips';
const pickOf = (l) => l[Math.floor(Math.random() * l.length)];
/** In these he stands on his feet (steps.js); the other clips take their steps by themselves, or he is down. */
const STANDS = new Set(['pause', 'handsup', 'freeze', 'fists', 'roofidle', 'beckon', 'taunt', 'flinch', 'cowerdown', 'cower', 'cowerup', 'walk', 'throw', 'place']), GOES = new Set(['place', 'walk', 'pause', 'run', 'advance', 'backoff', 'fists', 'taunt', 'beckon']);
const KNEELS = new Set(['begdown', 'beg', 'begup', 'cowerdown', 'cower', 'cowerup', 'down']);
const ONCE = ['HandsUp', 'GetDown', 'ProneHands', 'GetUp', 'Flinch', 'CowerDown', 'CowerUp', 'BegDown', 'BegUp', 'Taunt', 'Throw', 'Beckon'];
const GRAV = 9.8;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const smoothTo = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const UPRIGHT = { IdleBelly: 1 };   // clips whose trunk leans back past what a standing man holds: see Inmate.upright()
const _m4 = new THREE.Matrix4();
const _v3 = new THREE.Vector3(), _hohT = new THREE.Vector3(), _hohP = new THREE.Vector3();
const smoothstep = (x) => x * x * (3 - 2 * x), UP_ = new THREE.Vector3(0, 1, 0);

export const crowd = [];
export const crowdPerf = { maxShadows: 4 };
// foes: everyone a stone can hit ({ pos, hit(point) → true if he shrugged it off }); empty = only the player passed to updateCrowd
export const crowdEvents = { shout: null, rockHit: null, down: null, foes: [], rockWall: null, land: null, grab: null, toss: null };
let REF = null;                 // { clips: {name: clip}, rest: Map(bone → quaternion), hipsY }
const loader = new GLTFLoader();

function restOf(root) {
  const rest = new Map(); let hipsY = 1;
  root.traverse((o) => { if (o.isBone) { rest.set(o.name, o.quaternion.clone()); if (o.name === HIPS) hipsY = o.position.y; } });
  return { rest, hipsY };
}

// The reference clips onto this body: a bone keeps its pose relative to its own rest (A = Rc·Rr⁻¹·A_ref);
// the hips' travel scales with the hip height, so a longer body steps as far as its legs reach.
function retarget(clip, mine) {
  const tracks = [];
  const k = mine.hipsY / REF.hipsY;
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
      tracks.push(new THREE.VectorKeyframeTrack(t.name, t.times, v));
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

// Ground speed an in-place locomotion clip was made for, on this body: the speed at which the planted foot stands
// still. Feet are sampled in the root's frame (forward +Z); for each candidate speed the lower foot's ground slip is
// summed over the cycle, and the speed with the least slip wins.
function strideSpeed(root, model, clip, fallback) {
  if (!clip) return fallback;
  const mixer = new THREE.AnimationMixer(model), act = mixer.clipAction(clip).play();
  const feet = ['mixamorigLeftFoot', 'mixamorigRightFoot'].map((n) => model.getObjectByName(n));
  const n = Math.max(30, Math.round(clip.duration * 30)), dt = clip.duration / n;
  const F = feet.map(() => []);
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
  for (let k = 0; k <= n; k++) {
    mixer.setTime(dt * k); root.updateMatrixWorld(true);
    feet.forEach((f, i) => { f.getWorldPosition(_v); F[i].push([_v.x, _v.y, _v.z]); });
  }
  act.stop(); mixer.uncacheRoot(model);
  let best = fallback, bestCost = Infinity;
  for (let v = -7; v <= 7; v += 0.02) {             // (backing away: the foot slides forward)
    let cost = 0;
    for (let k = 1; k <= n; k++) {
      const i = F[0][k][1] < F[1][k][1] ? 0 : 1, a = F[i][k], p = F[i][k - 1];
      cost += Math.hypot(a[0] - p[0], a[2] + v * dt - p[2]);
    }
    if (cost < bestCost) { bestCost = cost; best = v; }
  }
  return clamp(Math.abs(best), 0.2, 7);
}


// The run with empty hands (blender/people/run.py: upright, the arms swinging against the legs), under the name his mixer knows it by.
const emptyRun = (run) => new THREE.AnimationClip('MxRunH', run.duration, run.tracks);

/** Load the roster and the shared clips, then each inmate one by one (spawn(c) places him); doesn't block the game. */
let refP = null;
function loadRef() {               // the shared clips: loaded once (the admin's asset preview loads one inmate after another)
  return (refP ||= (async () => {
    const anims = await loader.loadAsync('models/crowd/Anims.glb');
    const speeds = await fetch('models/crowd/speeds.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    // the animator-made Mixamo walks (blender/crowd_mixamo.sh), merged into the same clip set
    const mx = await loader.loadAsync('models/crowd/MixamoWalks.glb').catch(() => null);
    if (mx) anims.animations.push(...mx.animations);
    // the men's own ways of standing, talking and walking (blender/people_anim.sh, src/people_ways.js)
    const own = await loader.loadAsync('models/crowd/People.glb').catch(() => null);
    if (own) anims.animations.push(...own.animations);
    // shot: falls and wounded men (blender/crowd_wounded.sh, src/wounded.js)
    const shot = await loader.loadAsync('models/crowd/Wounded.glb').catch(() => null);
    if (shot) anims.animations.push(...shot.animations);
    const r = restOf(anims.scene);
    REF = { clips: Object.fromEntries(anims.animations.map((a) => [a.name, a])), rest: r.rest, hipsY: r.hipsY, scene: anims.scene, speeds };
  })());
}
/** `only`: load just this one inmate (by roster id) — the admin's asset preview. */
export async function loadCrowd(spawn, { doubles = [], only = null } = {}) {
  const roster = await (await fetch('models/crowd/roster.json')).json();
  await loadRef();
  const order = roster.chars.filter((c) => !only || c.id === only);
  // files of the next men come in while this one is being dressed
  const get = async (c) => { const { src, twin } = await manSource('', c.id), [gltf, parts] = await Promise.all([loader.loadAsync(`models/crowd/${src}.glb`), manParts('', src)]); return { gltf, parts, other: twin }; };
  const ahead = new Map(), fetchTo = (n) => { for (const c of order.slice(0, n)) if (!ahead.has(c.id)) { const p = get(c); p.catch(() => 0); ahead.set(c.id, p); } };
  for (const [i, c] of order.entries()) {
    try {
      fetchTo(i + 5); const { gltf, parts, other } = await ahead.get(c.id); ahead.set(c.id, null);
      const twin = doubles.length ? cloneSkinned(gltf.scene) : null;         // (before anything has posed the skeleton)
      const man = dressMan(gltf.scene, c.id, parts, { twin: other }), inm = new CrowdInmate(c, gltf.scene, restOf(gltf.scene), spawn(c)); inm.man = man;
      crowd.push(inm);
      await new Promise((r) => setTimeout(r, 0));     // yield to keep frames smooth while streaming the crowd
      // a bigger crowd than there are bodies: a second man on the same build, other name, other clothes' wear, other hair, other temper
      const d = doubles.shift();
      if (d) { crowd.push(double(c, d, twin, spawn, parts)); await new Promise((r) => setTimeout(r, 0)); }
    } catch (e) { console.warn('crowd: failed to load', c.id, e); }
  }
  return crowd;
}

/** A second man on the same build: another face (people_look.js bends the whole head), hair, wash of the uniform. */
function double(c, d, model, spawn, parts) {
  const c2 = { ...c, ...d }, scale = d.scale ?? 0.97, man = dressMan(model, c.id, parts, { twin: { seed: d.nick || d.name || '2', hair: d.hair ?? '#2a2018', shaved: d.shaved } });
  const inm = new CrowdInmate(c2, model, restOf(model), spawn(c2), scale); inm.man = man;
  inm.visual.scale.setScalar(scale);
  return inm;
}

/* ───────────── fingers ───────────── */
// src/fingers.js

/* ───────────── stones ───────────── */
const rocks = [];
const rockGeo = new THREE.DodecahedronGeometry(0.06, 0);
const rockMat = new THREE.MeshStandardMaterial({ color: '#8b857b', roughness: 0.95 });
function newRock() {
  const m = new THREE.Mesh(rockGeo, rockMat); m.castShadow = false;
  m.scale.set(1, 0.8, 1.15);
  return m;
}

/** Facts about a generated walk several cycles long: v = ground speed per leg-length unit where the planted foot stands still, n = cycles, off = a left touch-down, rest = feet passing. */
function walkFacts(root, model, clip, legs) {
  const m = new THREE.AnimationMixer(model), a = m.clipAction(clip).play(), N = Math.round(clip.duration * 30), f = ['Left', 'Right'].map((s) => model.getObjectByName(`mixamorig${s}Foot`)), F = [[], []], p = new THREE.Vector3();
  for (let i = 0; i <= N; i++) { m.setTime(clip.duration * i / N * 0.99999); root.updateMatrixWorld(true); f.forEach((o, j) => { o.getWorldPosition(p); root.worldToLocal(p); F[j].push([p.y, p.z]); }); }
  a.stop(); m.uncacheClip(clip); const s = [], up = [], d = F[0].map((q, i) => q[1] - F[1][i][1]);
  for (let i = 1; i <= N; i++) { const j = F[0][i][0] < F[1][i][0] ? 0 : 1; s.push((F[j][i - 1][1] - F[j][i][1]) * N / clip.duration); if (d[i - 1] <= 0 && d[i] > 0) up.push(i); }
  s.sort((x, y) => x - y); const n = Math.max(1, up.length), i0 = up[0] ?? 0; let k = i0, best = -1e9; for (let i = i0; i < i0 + N / n / 2; i++) if (d[i % N] > best) { best = d[i % N]; k = i; }      // the left foot furthest ahead ≈ touch-down
  return { v: Math.max(0.3, s[s.length >> 1]) / legs, n, off: (k % N) / N, rest: (((i0 - k) / N * n) % 0.5 + 0.5) % 0.5 };
}

export class CrowdInmate {
  constructor(c, model, mine, at, scale = 1) {
    this.id = c.id; this.name = c.name; this.nick = c.nick;
    this.p = { idle: 'Idle', walk: 'Walk', profile: 'surrender', pace: 1, lines: [], ...PERSONA[c.id], ...c.persona }; this.ways = PRISONERS[c.id] || PRISONERS.lubo;
    this.model = model;
    this.scale = scale;
    this.visual = new THREE.Group(); this.visual.rotation.y = Math.PI;      // the asset faces -Z; the game uses +Z
    this.visual.scale.setScalar(scale);
    this.visual.add(model);
    this.root = new THREE.Group(); this.root.add(this.visual); scene.add(this.root);
    // the shared clips, carried over to this body the first time he needs each one
    const made = {};
    // his own walk and run, generated on his skeleton (bind pose: nothing has played yet)
    const own = {};
    const ws = WALK_STYLE[this.p.walk] ? this.p.walk : 'Walk';
    this.p.walk = ws;
    const gen = makeLadder(model, WALK_STYLE[ws], {});         // generated: slow walk … run, each planted at its own speed
    for (const cl of gen.clips) own[cl.name] = cl;
    this.ladder = gen;
    this.own = own;
    this.clips = new Proxy(REF.clips, { get: (t, n) => own[n] ?? (t[n] ? (made[n] ??= retarget(t[n], mine)) : undefined) });
    // missing clips fall back to the ones every inmate has
    const has = (n) => !!REF.clips[n];
    if (!has(this.p.idle)) this.p.idle = 'Idle';
    if (this.p.idle === 'IdleBox') this.p.idle = this.ways.stand.find(has) ?? 'Idle';      // (nobody shadow-boxes while he waits in the yard; the guard comes with 'fists')
    this.mixer = new THREE.AnimationMixer(model);
    this.lay = readyArms(model); this.fingers = calibrateFingers(model, c.id + (c.nick || '')); this.clear = armsClear(model);
    this.act = {};            // created lazily
    this.w = {};
    // clip speeds measured once on the reference skeleton, scaled by leg length (hip height) and visual scale:
    // moving the root at exactly that keeps the planted foot planted
    const legs = (mine.hipsY / REF.hipsY) * scale;
    REF._measured ??= {};
    const speed = (n, fb) => {
      if (REF.speeds[n]) return REF.speeds[n] * legs;
      if (REF._measured[n] === undefined) REF._measured[n] = strideSpeed(this.root, model, this.clips[n], fb) / legs;
      return REF._measured[n] * legs;
    };
    // the walk itself is Mixamo's (an animator's, not generated): its rung replaces the generated walk; the jog and the run
    // above it stay generated. Its speed is where the planted foot stands still; its touch-down is put at phase 0.
    const mxName = MX_FOR[ws] || 'MxWalk';
    if (REF.clips[this.ways.walk] && REF.clips.MxRun) {       // his own walk: several cycles long, so no two steps are alike
      const mc = this.clips[this.ways.walk], rc0 = this.clips.MxRun, offR = tdPhase(model, rc0), hy = emptyRun(rc0); own.MxRunH = hy;
      const W = ((REF._walks ??= {})[mc.name] ??= walkFacts(this.root, model, mc, legs)), v = W.v * legs, vr = (REF.speeds.MxRun ?? 4.11) * legs;
      this.ladder = { clips: [mc, hy], speeds: [v, vr], strides: [v * mc.duration / W.n, vr * hy.duration], cycles: [W.n, 1], offsets: [W.off, offR], rest: W.rest, walkSpeed: v, runSpeed: vr, minSpeed: v * 0.4 };
    } else if (REF.clips[mxName] && REF.clips.MxRun) {
      const mc = this.clips[mxName], rc0 = this.clips.MxRun, offR = tdPhase(model, rc0);
      const hy = emptyRun(rc0);
      own.MxRunH = hy;
      const v = speed(mxName, 1.3), vr = (REF.speeds.MxRun ?? 4.11) * legs;      // ground speed scaled to his legs
      this.ladder = {
        clips: [mc, hy], speeds: [v, vr], strides: [v * mc.duration, vr * hy.duration],
        offsets: [tdPhase(model, mc), offR], rest: ((passPhase(model, mc) - tdPhase(model, mc)) % 0.5 + 0.5) % 0.5, walkSpeed: v, runSpeed: vr, minSpeed: v * 0.4,
      };
    } else if (REF.clips[ws] && REF.speeds[ws]) {
      const wc = this.clips[ws], rc = REF.clips.Run ? this.clips.Run : gen.clips[gen.clips.length - 1];
      const v = speed(ws, 1.2), vr = REF.clips.Run ? speed('Run', 2.8) : gen.runSpeed * scale;
      const offW = tdPhase(model, wc), offR = REF.clips.Run ? tdPhase(model, rc) : 0;
      this.ladder = {
        clips: [wc, rc], speeds: [v, vr], strides: [v * wc.duration, vr * rc.duration],
        offsets: [offW, offR], rest: ((passPhase(model, wc) - offW) % 0.5 + 0.5) % 0.5, walkSpeed: v, runSpeed: vr, minSpeed: v * 0.4,
      };
    } else {
      this.ladder.speeds = gen.speeds.map((s) => s * scale);
      this.ladder.strides = gen.strides.map((s) => s * scale);
      this.ladder.walkSpeed = gen.walkSpeed * scale;
      this.ladder.runSpeed = gen.runSpeed * scale;
      this.ladder.rest = 0.3; this.ladder.offsets = gen.clips.map(() => 0); this.ladder.minSpeed = this.ladder.speeds[0] * 0.8;
    }
    this.walkSpeed = this.ladder.walkSpeed;
    this.runSpeed = this.ladder.runSpeed;
    this.gaitPhase = Math.random();
    // backing away with his hands up: his own walk played backwards (the 'BackOff' clip walked him 60 cm forward and back again while
    // the game slid him back at 1.6 m/s: the body surged about and the feet skated)
    this.backSpeed = Math.min(0.8, this.walkSpeed * 0.6);
    this.paceJitter = 0.93 + Math.random() * 0.14;
    this.animRate = 0.88 + Math.random() * 0.24;
    this.reactJitter = 0.82 + Math.random() * 0.36;
    this.realSpeed = 0; this.realBackSpeed = 0; this.backVel = 0; this.kMove = 0;
    this.hips = model.getObjectByName(HIPS);
    this.spineBones = ['Spine', 'Spine1', 'Spine2'].map((n) => model.getObjectByName('mixamorig' + n));
    this.neck = model.getObjectByName('mixamorigNeck');
    this.head = model.getObjectByName('mixamorigHead');
    this.hand = model.getObjectByName('mixamorigRightHand');

    this.pos = new THREE.Vector3(at.x, 0, at.z); this.pos.y = groundHeightAt(at.x, at.z, at.y ?? 0);
    this.home = this.pos.clone(); this.roam = 6 + Math.random() * 8;
    this.yaw = Math.random() * Math.PI * 2; this.speed = 0; this.moveYaw = 0;
    this.state = 'pause'; this.wait = Math.random() * 4; this.path = null;
    this.calm = 99; this.covered = 0; this.scared = 0; this.held = 0;
    this.threatFrom = new THREE.Vector3();
    this.body = this.pos.clone();
    this.look = 0; this.lookAt = new THREE.Vector3();
    this.cool = { throw: 2 + Math.random() * 2, shout: 0, beckon: 4 };
    this.rock = null;
    this.idleScale = 0.85 + Math.random() * 0.3;
    this.idlePhase = Math.random() * Math.PI * 2;
    this.mixer.update(0);
    this.root.position.copy(this.pos); this.root.rotation.y = this.yaw;
    const a = this.action(this.p.idle); a.time = Math.random() * a.getClip().duration; this.w[this.p.idle] = 1; a.setEffectiveWeight(1);
  }

  action(n) {
    let a = this.act[n];
    if (!a && this.clips[n]) {
      if (n === 'Idle') (this.variant ??= {}).Idle ??= pickOf(IDLES.slice(1).filter((k) => this.clips[k])) ?? n;
      const clip = this.clips[this.variant?.[n]] ?? this.clips[n], busy = Object.values(this.act).some((x) => x.getClip() === clip); a = this.mixer.clipAction(busy ? clip.clone() : clip);
      if (ONCE.includes(n)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      else if (/^(Idle|Cower|Beg|Fists|Prone)$/.test(n) || n.startsWith('Idle')) a.time = Math.random() * a.getClip().duration;
      a.enabled = true; a.setEffectiveWeight(0); a.play();
      this.act[n] = a; this.w[n] = 0;
    }
    return a;
  }
  hurtClip(n) { return this.clips[n]; }      // for src/wounded.js, which moves him from the moment he is hit (this.hurt)
  play(n) {
    if (this.hurt) return false;
    if (TAUNTS[0] === n) {      // not the same gesture from every man, nor twice from one; the last one fades out under its own name
      const V = this.variant ??= {}, was = V[n]; V[n] = pickOf(TAUNTS.filter((k) => this.clips[k] && k !== was)) ?? n;
    }
    // asked for again while he is still at it: what brings him to the floor or his hands up goes on; a gesture or a blow starts anew and the old one fades out beside it (starting over in one frame snapped a thigh by 36°)
    if (this.act[n] && this.w[n] > 0.5 && /^(HandsUp|GetDown|CowerDown|BegDown)$/.test(n)) return true;
    if (this.act[n] && this.w[n] > 0.03 && ONCE.includes(n)) { const o = n + '~' + (this.ghosts = ((this.ghosts ?? 0) + 1) % 8); if (!this.act[o]) { this.act[o] = this.act[n]; this.w[o] = this.w[n]; if (this.wV) this.wV[o] = 0; delete this.act[n]; } }
    const a = this.action(n); if (!a) return false; a.reset(); a.paused = false; a.play(); return true;
  }
  done(n) { const a = this.act[n]; return !a || a.time >= a.getClip().duration - 1e-3; }
  progress(n) { const a = this.act[n]; return a ? clamp(a.time / a.getClip().duration, 0, 1) : 1; }

  get down() { return ['down', 'hands', 'prone', 'up'].includes(this.state); }
  /** 0 standing … 1 flat on the ground (for the aim point and the player's collision) */
  lowness() {
    if (this.hurt) return this.hurt.low;
    const s = this.state;
    if (s === 'down') return smoothstep(this.progress('GetDown'));
    if (s === 'hands' || s === 'prone') return 1;
    if (s === 'up') return 1 - smoothstep(this.progress('GetUp'));
    if (s === 'cowerdown') return 0.45 * this.progress('CowerDown');
    if (s === 'cower') return 0.45;
    if (s === 'cowerup') return 0.45 * (1 - this.progress('CowerUp'));
    if (s === 'begdown') return 0.35 * this.progress('BegDown');
    if (s === 'beg') return 0.35;
    if (s === 'begup') return 0.35 * (1 - this.progress('BegUp'));
    return 0;
  }
  chest(out) { return out.set(this.body.x, this.pos.y + (1.25 - 0.95 * this.lowness()), this.body.z); }

  shout(force = false) {
    if (this.hurt || !this.p.lines.length || (!force && this.cool.shout > 0)) return;
    this.cool.shout = 8 + Math.random() * 6; this.talkT = 1.7;
    crowdEvents.shout?.(this, this.p.lines[Math.floor(Math.random() * this.p.lines.length)]);
  }

  /** What his face shows: what he is doing, whom he is watching, whether he is talking. */
  faceAlive(dt, player) {
    if (!this.man) return; const s = this.state, pr = this.p.profile, hard = ['fists', 'taunt', 'advance', 'throw', 'beckon', 'brace'].includes(s), soft = ['flinch', 'flee', 'cower', 'cowerdown', 'beg', 'begdown', 'handsup', 'freeze', 'place', 'down', 'hands', 'prone', 'backoff'].includes(s);
    this.talkT = Math.max(0, (this.talkT ?? 0) - dt); const chat = (this.w.IdleTalk ?? 0) > 0.5 && Math.sin(this.idlePhase + performance.now() / 1900) > -0.2;
    const who = this.foe ?? player; let look = null; if (who && this.calm < 8) { look = (this.eyeAt ??= new THREE.Vector3()); look.copy(who.pos); look.y += 1.6; } else if (this.buddy) { look = (this.eyeAt ??= new THREE.Vector3()); look.copy(this.buddy.pos); look.y += 1.6; }
    this.man.update(dt, { mood: hard ? 'angry' : soft ? (pr === 'aggressive' || pr === 'defiant' ? 'angry' : 'fear') : this.buddy && Math.sin(this.idlePhase + performance.now() / 5200) > 0.6 ? 'smile' : 'calm', talk: this.talkT > 0 ? 1 : chat ? 0.7 : 0, look });
  }

  setState(s, clip) {
    if (this.hurt) return;
    if (this.state === 'backoff' && s !== 'backoff') this.turnCool = 0.55;
    this.state = s; this.t = 0; if (clip) this.play(clip);
  }

  pickGoal() {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * this.roam;
      const f = nearestFree(this.home.x + Math.cos(a) * r, this.home.z + Math.sin(a) * r, 6, this.pos.y);
      if (!f || Math.hypot(f[0] - this.pos.x, f[1] - this.pos.z) < 2.5) continue;
      const path = findPath(this.pos.x, this.pos.z, f[0], f[1], this.pos.y, f[2]);
      if (path && path.length) { this.path = path; return true; }
    }
    return false;
  }

  /** run somewhere 14–26 m away from the shooter */
  pickEscape() {
    const ax = this.pos.x - this.threatFrom.x, az = this.pos.z - this.threatFrom.z, base = Math.atan2(ax, az);
    for (let i = 0; i < 10; i++) {
      const a = base + (Math.random() - 0.5) * 2.2, r = 14 + Math.random() * 12;
      const f = nearestFree(this.pos.x + Math.sin(a) * r, this.pos.z + Math.cos(a) * r, 8, this.pos.y);
      if (!f) continue;
      if (Math.hypot(f[0] - this.threatFrom.x, f[1] - this.threatFrom.z) < Math.hypot(ax, az) + 6) continue;
      const path = findPath(this.pos.x, this.pos.z, f[0], f[1], this.pos.y, f[2]);
      if (path && path.length) { this.path = path; this.home.set(f[0], f[2] ?? 0, f[1]); return true; }
    }
    return false;
  }

  /** A shot passed `d` metres from him. */
  shotNear(d, from) {
    if (this.hurt) return;
    this.threatFrom.copy(from); this.calm = 0;
    this.flinchJolt = Math.max(this.flinchJolt || 0, d < 1.6 ? 1 : 0.65);
    this.scared = Math.min(3, this.scared + (d < 1.5 ? 2 : 1));
    if (d < 2.8) sfx.crowdGasp(this.pos);
    const s = this.state, pr = this.p.profile;
    if (this.down || ['place', 'cowerdown', 'cower', 'begdown', 'beg'].includes(s)) return;
    if (!this.perch && d < 2.6) this.backVel = Math.max(this.backVel || 0, d < 1.5 ? 0.95 : 0.55);
    if (Math.random() < 0.45) this.shout();
    if (pr === 'flee' || pr === 'thrower' && this.scared >= 2) { if (s !== 'run' && this.play('Flinch')) this.setState('flinch'); else if (s !== 'run') this.flee(); return; }
    if (pr === 'cower' || pr === 'beg') { this.react(); return; }
    if (pr === 'aggressive' && this.scared < 2 && Math.random() < 0.5) { if (this.play('Flinch')) this.setState('flinch'); return; }
    // surrender / defiant / scared tough guys: straight down
    this.path = null; this.goDown();
  }

  /** The floor he lies on, or has picked to lie on (lie_plan.js); null when he is on his feet for anything else. */
  get floorStrip() {
    if (this.hurt || (this.down && !this.lie)) { const h = this.model.getObjectByName('mixamorigHead')?.getWorldPosition(new THREE.Vector3()); if (!h) return null; const b = this.body, l = Math.hypot(h.x - b.x, h.z - b.z); return l < 0.25 ? strip(b.x, b.z, this.yaw, 0.1) : stripOf({ x: b.x - (h.x - b.x) * 0.9 / l, z: b.z - (h.z - b.z) * 0.9 / l }, h); }
    if (this.down || this.state === 'place') return this.lie; if (['cowerdown', 'cower', 'begdown', 'beg'].includes(this.state)) return strip(this.pos.x, this.pos.z, this.yaw, 0.35); return null;
  }
  /** Where he lies down: toward the one he gives himself up to if there is floor for his whole length, otherwise turned, or a few steps aside, next to those who lie there or are just
      going down, along them rather than across (they used to lie down over one another, into an armoured car, through a wall). */
  lieSpot(yaw, step = true) {
    const p = this.pos, by = crowd.filter((m) => m !== this && m.root.visible && Math.abs(m.pos.y - p.y) < 0.9 && m.pos.distanceToSquared(p) < 64), taken = by.map((m) => m.floorStrip).filter(Boolean), stands = by.filter((m) => !m.floorStrip && !m.path).map((m) => m.pos);
    // how much of him would lie in something, 0 = clear: with no clear place he takes the freest one
    const floor = (x0, z0, a) => { let n = 0; for (const d of [0.4, 0.8, 1.2, 1.6, 1.95]) { const x = x0 + Math.sin(a) * d - 0.12 * Math.cos(a), z = z0 + Math.cos(a) * d + 0.12 * Math.sin(a); if (!spaceFree(x, z, p.y + 0.12, p.y + 0.9, 0.3)) n += spaceFree(x, z, p.y + 0.12, p.y + 0.9, 0.08) ? 3 : 8; else if (!spaceFree(x, z, p.y + 0.12, p.y + 0.9, 0.42)) n++; if (lowAt(x, z) || Math.abs(groundHeightAt(x, z, p.y + 0.4) - p.y) > 0.13) n++; } return n; };
    return planLie({ x: p.x, z: p.z, yaw, facing: this.yaw }, { taken, stands, floor, reach: (x, z) => isFree(x, z, p.y) && lineFree(p.x, p.z, x, z, p.y) && Math.abs(groundHeightAt(x, z, p.y + 0.4) - p.y) < 0.13, steps: step && !this.perch ? undefined : [0] });
  }
  // (upWait: each lies there as long as he dares: eight of them got up in the same moment, like at drill)
  goDown() {
    if (this.hurt || this.state === 'place' || (this.down && this.state !== 'up')) return;
    if (!REF.clips.GetDown) { if (this.play('HandsUp')) this.setState('handsup'); return; }
    const low = { cowerdown: 'CowerUp', cower: 'CowerUp', begdown: 'BegUp', beg: 'BegUp' }[this.state], T = this.threatFrom, p = this.pos, had = this.state === 'up' && this.lie;
    const q = had ? { x: p.x, z: p.z, yaw: this.yaw, r: 0 } : this.lieSpot(T.lengthSq() > 0 ? Math.atan2(T.x - p.x, T.z - p.z) : this.yaw);
    if (low && q.r && this.play(low)) { this.setState(low === 'CowerUp' ? 'cowerup' : 'begup'); this.lieNext = true; return; }          // (he gets up from his knees first, then picks his place)
    this.path = null; this.lie = strip(q.x, q.z, q.yaw); this.lieYaw = q.yaw; this.lieThere = !q.r; this.lieT = this.lieTry = 0; this.lieNext = false; crowdEvents.down?.(this);
    if (!had && (q.r || Math.abs(wrapAngle(q.yaw - this.yaw)) > 1 || this.inMyPlace())) this.setState('place'); else this.dropDown();
  }
  dropDown() { this.lie = strip(this.pos.x, this.pos.z, this.lieYaw); this.play('GetDown'); this.setState('down'); }
  /** Somebody still on his feet where he is about to lie. */
  inMyPlace() { const L = this.lie; return crowd.some((m) => m !== this && !m.down && !m.hurt && m.root.visible && Math.abs(m.pos.y - this.pos.y) < 0.9 && m.pos.distanceToSquared(this.pos) < 9 && toStrip(L, m.pos.x, m.pos.z) < 0.4); }
  flee() { if (this.hurt) return; if (this.pickEscape()) { this.setState('run'); this.shout(); } else this.react('cower'); }

  /** first reaction to being covered, by character */
  react(kind = this.p.profile) {
    if (this.hurt) return;
    this.path = null; this.held = 0;
    switch (kind) {
      case 'beg': if (this.play('BegDown')) { this.setState('begdown'); this.shout(); return; } break;
      case 'cower': if (this.play('Flinch')) { this.setState('flinch'); return; } if (this.play('CowerDown')) { this.setState('cowerdown'); this.shout(); return; } break;
      case 'flee': if (this.play('Flinch')) { this.setState('flinch'); return; } this.flee(); return;
      case 'aggressive': case 'thrower':
        if (this.play('Taunt')) { this.setState('taunt'); this.shout(); return; }
        this.setState('fists'); return;
      case 'defiant': break;
    }
    if (this.play('HandsUp')) { this.setState('handsup'); crowdEvents.down?.(this); } else this.setState('freeze');
  }

  update(dt, threat, from, player) {
    if (this.hurt) { this.late = null; this.hurt.update(dt); return; }
    if (this.debugThreat) { threat = true; from = this.debugThreat; }      // tests: a rifle on him from that point
    if (threat) { this.calm = 0; this.covered += dt; this.threatFrom.copy(from); } else { this.calm += dt; this.covered = Math.max(0, this.covered - dt * 0.5); }
    for (const k in this.cool) this.cool[k] -= dt;
    this.scared = Math.max(0, this.scared - dt * 0.05);
    this.t = (this.t || 0) + dt;
    const dx = this.threatFrom.x - this.pos.x, dz = this.threatFrom.z - this.pos.z, dist = Math.hypot(dx, dz);
    const face = (rate, away = false) => {
      const ty = Math.atan2(dx, dz) + (away ? Math.PI : 0);
      const maxStep = (this.turnCool > 0 ? 2.6 : 5.2) * dt;
      this.yaw += clamp(wrapAngle(ty - this.yaw) * (1 - Math.exp(-rate * dt)), -maxStep, maxStep);
    };
    this.turnCool = Math.max(0, (this.turnCool || 0) - dt);
    if (threat && (this.state === 'pause' || this.state === 'walk')) this.react();

    let target = 0, run = false, back = 0;
    const s = this.state, pr = this.p.profile;
    if (s === 'pause') {
      this.wait -= dt;
      const b = this.buddy;                                   // someone else standing around nearby: face him and chat
      if (b) { const ty = Math.atan2(b.pos.x - this.pos.x, b.pos.z - this.pos.z); this.yaw += wrapAngle(ty - this.yaw) * (1 - Math.exp(-2 * dt)); if (this.wait <= 0 && Math.random() < 0.6) this.wait = 3 + Math.random() * 6; }
      if (this.wait <= 0) { if (this.pickGoal()) this.state = 'walk'; else this.wait = 1.5; }
    } else if (s === 'walk' || s === 'run' || s === 'advance') {
      if (s === 'advance') {                                  // a tough guy walks up to the shooter
        this.path = [this.threatFrom.clone()];
        if (dist < 5.5 || !lineFree(this.pos.x, this.pos.z, this.threatFrom.x, this.threatFrom.z, this.pos.y)) { this.setState('fists'); this.path = null; }
        if (this.calm > 6) { this.setState('pause'); this.wait = 2; }
      }
      const g = this.path && this.path[0];
      if (!g) {
        if (s === 'run') { if (this.calm < 2) { if (this.play('CowerDown')) this.setState('cowerdown'); else this.setState('freeze'); } else { this.setState('pause'); this.wait = 3 + Math.random() * 4; } }
        else if (s === 'walk') { this.state = 'pause'; this.wait = 2 + Math.random() * 6; }
      } else {
        const gx = g.x - this.pos.x, gz = g.z - this.pos.z, d = Math.hypot(gx, gz);
        if (d < (s === 'run' ? 0.8 : 0.4)) this.path.shift();
        else {
          const ty = Math.atan2(gx, gz);
          const turnRate = this.turnCool > 0 ? 2.6 : (s === 'run' ? 5.2 : 3.5);
          const maxTurn = (this.turnCool > 0 ? 2.8 : (s === 'run' ? 4.8 : 3.4)) * dt;
          this.yaw += clamp(wrapAngle(ty - this.yaw) * (1 - Math.exp(-turnRate * dt)), -maxTurn, maxTurn);
          run = s === 'run';
          target = (run ? this.runSpeed * (0.95 + 0.1 * (this.paceJitter - 0.93) / 0.14) : this.walkSpeed * this.p.pace * this.paceJitter) * clamp(Math.cos(wrapAngle(ty - this.yaw)), 0.2, 1);
        }
      }
    } else if (s === 'handsup') {
      face(6); this.held += dt;
      if (this.calm > 1.8 * this.reactJitter) { this.setState('pause'); this.wait = 1 + Math.random() * 2; }
      else if (this.held > 1.3 * this.reactJitter && this.done('HandsUp')) {
        if (pr === 'defiant' && this.covered < 6 && this.scared < 1) this.setState('backoff');
        else this.goDown();
      }
    } else if (s === 'place') {                               // hands up, he goes to the free floor he has picked beside the others, turns along it and waits until nobody stands there
      const L = this.lie, gx = L.x - this.pos.x, gz = L.z - this.pos.z, d = Math.hypot(gx, gz), turn = (to, v) => { const a = wrapAngle(to - this.yaw); this.yaw += clamp(a * (1 - Math.exp(-5 * dt)), -v * dt, v * dt); return a; }; this.lieT += dt;
      if (!this.lieThere) {
        const a = turn(Math.atan2(gx, gz), 3.4); target = Math.min((this.scared >= 1 ? 1.5 : 1.15), 0.3 + d * 1.6) * clamp(Math.cos(a), 0, 1);
        if (d < 0.12 || (d < 0.35 && Math.cos(a) < 0.4) || this.lieT > 8) { this.lieThere = true; if (d > 0.4) { const q = this.lieSpot(this.lieYaw, false); this.lieYaw = q.yaw; } this.lie = strip(this.pos.x, this.pos.z, this.lieYaw); this.lieT = 0; }
      } else if (Math.abs(turn(this.lieYaw, 3)) < 0.3 && this.speed < 0.25 && (this.lieT > 3 || !this.inMyPlace())) {          // (pushed aside on the way, or somebody fell there meanwhile: he looks once more)
        const st = strip(this.pos.x, this.pos.z, this.lieYaw); if ((this.lieTry = (this.lieTry || 0) + 1) < 4 && crowd.some((m) => { const t = m !== this && m.root.visible && Math.abs(m.pos.y - this.pos.y) < 0.9 && m.pos.distanceToSquared(this.pos) < 25 && m.floorStrip; return t && gap(st, t) < ON; })) { const q = this.lieSpot(this.lieYaw); this.lie = strip(q.x, q.z, q.yaw); this.lieYaw = q.yaw; this.lieThere = !q.r; this.lieT = 0; if (!q.r) this.dropDown(); } else this.dropDown();
      }
    } else if (s === 'backoff') {                             // hands up, stepping back
      face(5); back = this.backSpeed;
      if (this.covered >= 6 || this.scared >= 1) this.goDown();
      else if (this.calm > 1.5) { this.setState('pause'); this.wait = 1 + Math.random() * 2; }
    } else if (s === 'down') {
      if (this.progress('GetDown') < 0.3) { this.lieYaw ??= this.yaw; this.yaw += wrapAngle(this.lieYaw - this.yaw) * (1 - Math.exp(-6 * dt)); }
      if (this.done('GetDown')) this.setState(this.play('ProneHands') ? 'hands' : 'prone');
    } else if (s === 'hands') {
      if (this.done('ProneHands')) this.setState('prone');
    } else if (s === 'prone') {
      if (this.calm > 6 + this.scared * 2 + (this.upWait ??= 5 * Math.random())) { if (this.play('GetUp')) this.setState('up'); else { this.setState('pause'); this.wait = 2; } }
    } else if (s === 'up') {
      if (this.done('GetUp')) {      // he stands a step away from where he lay down: his place moves there and the clip, fading out, is held back by as much (he used to slide a metre back)
        const h = this.hips.getWorldPosition(new THREE.Vector3()), was = this.pos.clone(); this.pos.x = h.x; this.pos.z = h.z; collide(this.pos); this.upOff = new THREE.Vector3(was.x - h.x, 0, was.z - h.z);
        this.setState('pause'); this.wait = 1.5 + Math.random() * 2; }
    } else if (s === 'flinch') {
      face(4, pr === 'flee' || pr === 'thrower');
      if (this.done('Flinch')) {
        if (pr === 'flee' || (pr === 'thrower' && this.scared >= 2)) this.flee();
        else if (pr === 'cower') { if (this.play('CowerDown')) { this.setState('cowerdown'); this.shout(); } else this.setState('freeze'); }
        else if (pr === 'aggressive' || pr === 'thrower') this.setState('fists');
        else this.setState('freeze');
      }
    } else if (s === 'cowerdown') {
      if (this.done('CowerDown')) this.setState('cower');
    } else if (s === 'cower') {
      if (this.calm > 4 + this.scared * 2 + (this.upWait ??= 5 * Math.random())) { if (this.play('CowerUp')) this.setState('cowerup'); else { this.setState('pause'); this.wait = 2; } }
    } else if (s === 'cowerup') {
      if (this.done('CowerUp')) { if (this.lieNext) { this.state = 'pause'; this.goDown(); } else { this.setState('pause'); this.wait = 2 + Math.random() * 3; } }
    } else if (s === 'begdown') {
      face(5);
      if (this.done('BegDown')) this.setState('beg');
    } else if (s === 'beg') {
      face(2);
      if (threat && this.cool.shout <= 0) this.shout();
      if (this.calm > 4 + (this.upWait ??= 5 * Math.random())) { if (this.play('BegUp')) this.setState('begup'); else { this.setState('pause'); this.wait = 2; } }
    } else if (s === 'begup') {
      if (this.done('BegUp')) { if (this.lieNext) { this.state = 'pause'; this.goDown(); } else { this.setState('pause'); this.wait = 2 + Math.random() * 3; } }
    } else if (s === 'taunt') {
      face(5);
      if (this.done('Taunt')) this.setState('fists');
    } else if (s === 'fists') {                               // squared up to the shooter
      face(5);
      if (this.calm > 5) { this.setState('pause'); this.wait = 2 + Math.random() * 2; }
      else if (this.covered > 10 && dist < 8) { this.goDown(); }                       // held at gunpoint long enough
      else if (pr === 'thrower' && dist > (crowdEvents.stepOver ? 2.8 : 7) && dist < 26 && this.cool.throw <= 0 && this.play('Throw')) { this.setState('throw'); this.thrown = false; this.cool.throw = 4 + Math.random() * 3; }
      else if (pr === 'aggressive' && dist > 9 && this.t > 1.5 && lineFree(this.pos.x, this.pos.z, this.threatFrom.x, this.threatFrom.z, this.pos.y)) this.setState('advance');
      else if (this.cool.beckon <= 0 && this.t > 1 && this.play('Beckon')) { this.setState('beckon'); this.cool.beckon = 6 + Math.random() * 5; this.shout(); }
    } else if (s === 'beckon') {
      face(5);
      if (this.done('Beckon')) this.setState('fists');
    } else if (s === 'throw') {
      face(7);
      const k = this.progress('Throw'), ta = this.act.Throw;
      if (ta) ta.setEffectiveTimeScale((this.perch ? 1.35 : 1.15) * (1 + 0.9 * clamp((k - 0.6) / 0.06, 0, 1) * clamp((0.88 - k) / 0.06, 0, 1))); // (the clip holds the follow-through for half a second: he stood there like a statue)             // up on the roof: brisk, they are many and in a hurry
      // the stone (a roof tile, up on the roof) is picked up where the clip stoops for it, and leaves the hand as the arm
      // comes forward over the top, not while it is still drawn back
      const grab = 0.3, rel = 0.575;
      if (!this.rock && !this.thrown && k >= grab && k < rel) { this.rock = (this.missile ?? newRock)(); this.hand.add(this.rock); this.rock.position.set(0, 0.08, 0.02); if (this.perch) { this.rock.rotation.set(0.4, 0, 1.2); crowdEvents.grab?.(this.hand.getWorldPosition(new THREE.Vector3())); } }
      if (!this.thrown && k >= rel) { this.thrown = true; this.release(this.foe ?? player); }
      if (this.done('Throw')) this.setState('fists');
    } else if (s === 'roofidle') {                            // up on the roof between throws: the level drives him, he only keeps an eye on the yard
      face(2.5);
    } else if (s === 'brace') {                               // holding the barricade: the level gives the direction
      this.yaw += wrapAngle((this.braceYaw ?? 0) - this.yaw) * (1 - Math.exp(-7 * dt));
    } else if (s === 'freeze') {
      face(6);
      if (this.calm > 3) { this.setState('pause'); this.wait = 1 + Math.random() * 2; }
    }

    // a man gets up to speed over a second or so (not in a heartbeat): that is what keeps the legs and the ground in step
    const prevX = this.pos.x, prevZ = this.pos.z;
    this.accel = clamp((target - this.speed) / Math.max(dt, 1e-3), -7, run ? 4.5 : 2.6);
    this.speed += this.accel * dt;
    this.backVel = damp(this.backVel, back, 10, dt);
    if (this.speed > 0.01) {
      this.pos.x += Math.sin(this.yaw) * this.speed * dt;
      this.pos.z += Math.cos(this.yaw) * this.speed * dt;
    }
    if (this.backVel > 0.01) { this.pos.x -= Math.sin(this.yaw) * this.backVel * dt; this.pos.z -= Math.cos(this.yaw) * this.backVel * dt; }
    if (this.perch) {                                         // up on a roof (the gate level): he stays where he was put
      this.speed = 0; this.backVel = 0; this.pos.copy(this.perch);
    } else if (this.speed > 0.01 || this.backVel > 0.01) {
      const ox = this.pos.x, oz = this.pos.z;
      if (this.speed > 0.3) { const q = standOff(this.pos, 0.52, _off), d = Math.hypot(q.x, q.z); if (d > 0.005) { const k = Math.min(d * 3.5, 0.3 * this.speed + 0.05) * dt / d, x = this.pos.x + q.x * k, z = this.pos.z + q.z * k; if (isFree(x, z, this.pos.y) || !isFree(this.pos.x, this.pos.z, this.pos.y)) { this.pos.x = x; this.pos.z = z; } } }      // (he went round a table's corner with the leg through it)
      collide(this.pos);
      if (back > 0 && (Math.abs(ox - this.pos.x) + Math.abs(oz - this.pos.z) > 1e-3 || !isFree(this.pos.x, this.pos.z, this.pos.y))) this.goDown();   // backed into a wall
    }
    if (!this.perch) this.pos.y = groundHeightAt(this.pos.x, this.pos.z, this.pos.y);
    const moved = Math.hypot(this.pos.x - prevX, this.pos.z - prevZ);
    const rawSp = this.perch ? 0 : Math.min(moved / Math.max(dt, 1e-4), this.runSpeed * 1.15);
    const realSp = rawSp < 0.04 && target < 0.05 ? 0 : rawSp;
    this.realSpeed = damp(this.realSpeed, back > 0 ? 0 : realSp, 18, dt);
    this.realBackSpeed = damp(this.realBackSpeed, back > 0 ? rawSp : 0, 14, dt);

    // clip weights: the state's clip, or idle ↔ walk / run by real ground speed
    const CLIP = { handsup: 'HandsUp', down: 'GetDown', hands: 'ProneHands', prone: 'Prone', up: 'GetUp', flinch: 'Flinch',
      cowerdown: 'CowerDown', cower: 'Cower', cowerup: 'CowerUp', begdown: 'BegDown', beg: 'Beg', begup: 'BegUp',
      taunt: 'Taunt', fists: 'IdleBox', beckon: 'Beckon', throw: 'Throw', freeze: 'HandsUp' };
    const want = {};
    let c = CLIP[this.state];
    if (this.state === 'prone' && !REF.clips.Prone) c = 'ProneHands';
    if (this.state === 'freeze' && !this.act.HandsUp) c = this.p.idle;
    if (this.state === 'fists' && !REF.clips.IdleBox) c = this.p.idle;      // (squared up he bounces and shifts his weight; the clip 'Fists' stood stock still)
    if (this.state === 'roofidle') {      // between throws he shouts down at the yard; a boxer's guard held for seconds, 20 m from anyone, made no sense
      const roof = this.roofClip === 'Fists' ? (this.idleScale > 1 ? 'PShoutCrowd' : 'PTalkAngry') : this.roofClip;
      c = REF.clips[roof] ? roof : this.p.idle;
    }
    if (c && REF.clips[c]) {
      want[c] = 1;
      const ca = this.action(c);
      if (ca && c !== 'Throw') ca.setEffectiveTimeScale(this.animRate);
      if (this.state === 'fists' && REF.clips.Fists) { want.IdleBox = 0.65; want.Fists = 0.35; this.action('Fists')?.setEffectiveTimeScale(this.animRate); }      // (the boxing clip alone sits down to its knees: a third of the upright guard)
      this.kMove = damp(this.kMove, 0, 10, dt);
    } else {
      // standing → walking → running by the speed he actually has over the ground (not by what he's been told): the rung
      // of his gait ladder that matches it, two cross-faded, all sharing one phase (left foot down = 0). The cycle rate
      // is speed / stride, which keeps the planted foot planted even against walls or crowds.
      const retreat = this.state === 'backoff', sp = retreat ? this.realBackSpeed : this.realSpeed, ld = this.ladder, at = ladderAt(ld, sp);
      const kMove = this.kMove = damp(this.kMove, clamp(sp / ld.minSpeed, 0, 1), 10, dt);
      const ph0 = this.gaitPhase;
      this.gaitPhase = (this.gaitPhase + (retreat ? -1 : 1) * dt * sp / at.stride + 1) % 1;
      if (kMove < 0.98) this.gaitPhase = restPull(this.gaitPhase, ld.rest, 14 * (1 - kMove) + 2, dt);   // standing, or about to: feet together
      if (this.gaitPhase - ph0 < -0.5) this.gaitN = (this.gaitN || 0) + 1; else if (this.gaitPhase - ph0 > 0.5) this.gaitN = (this.gaitN || 0) - 1;
      // standing: he changes what he does every several seconds (and talks with his hands while he is saying something)
      if (kMove < 0.5 && this.state !== 'roofidle' && (this.idleLeft = (this.idleLeft ?? Math.random() * 6) - dt) < 0 || (this.talkT > 0) !== !!this.wasTalk) {
        this.wasTalk = this.talkT > 0; const l = (this.wasTalk ? this.ways.talk : this.ways.stand).filter((n) => REF.clips[n] && n !== this.p.idle);
        if (l.length) this.p.idle = l[Math.floor(Math.random() * l.length)]; this.idleLeft = 6 + Math.random() * 8;
      }
      if (kMove * (1 - at.t) > 0.001) want[ld.clips[at.a].name] = kMove * (1 - at.t);
      if (at.b !== at.a && kMove * at.t > 0.001) want[ld.clips[at.b].name] = kMove * at.t;
      want[this.p.idle] = (want[this.p.idle] || 0) + 1 - kMove;
      ld.clips.forEach((cl, i) => {
        const n = cl.name, a = this.act[n] ?? (want[n] ? this.action(n) : null);
        if (a) { a.setEffectiveTimeScale(0); const N = ld.cycles?.[i] ?? 1; a.time = (((((this.gaitN || 0) % N + N) % N + this.gaitPhase) / N + ld.offsets[i]) % 1) * cl.duration; }
      });
      const ia = this.action(this.p.idle); if (ia) ia.setEffectiveTimeScale(this.idleScale);
    }
    const drop = ['down', 'cowerdown', 'begdown'].includes(this.state), fadeRate = ['flinch', 'throw'].includes(this.state) ? 16 : drop ? 8 : this.kMove < 0.3 && !c ? 3.5 : 9;
    for (const n in want) this.action(n);
    let sumW = 0;
    for (const n in this.act) {
      // eased in and out (a spring, not a plain approach: that one starts at full speed, and an arm folded at the mouth was flung down)
      const om = fadeRate * 1.9, V = this.wV ??= {};
      if ((c && !drop) || this.state === 'roofidle') { this.w[n] = damp(this.w[n], want[n] || 0, fadeRate, dt); V[n] = 0; }      // (a throw or a taunt answers at once)
      else { V[n] = ((V[n] || 0) + om * om * dt * ((want[n] || 0) - this.w[n])) / ((1 + om * dt) ** 2); this.w[n] = clamp(this.w[n] + V[n] * dt, 0, 1); }
      const a = this.act[n];
      if (this.w[n] < 0.002 && !want[n]) { a.stop(); delete this.act[n]; delete this.w[n]; delete V[n]; continue; }
      sumW += this.w[n];
    }
    const invW = sumW > 1e-3 ? 1 / sumW : 1;
    for (const n in this.act) this.act[n].setEffectiveWeight(this.w[n] * invW);
    this.root.position.copy(this.pos);
    if (this.upOff) { if (this.w.GetUp > 0.002 && this.state !== 'up') this.root.position.addScaledVector(this.upOff, this.w.GetUp * invW); else this.upOff = null; }
    if (this.perch) this.root.position.y -= (this.roofK ?? 0) * 0.13;           // crouched on the roof (roofStance bends the knees to it)
    this.root.rotation.y = this.yaw;
    if (this.perch) {      // down on his knees on a slope: he leans with it by a half and sits on it, not in it (kneelUp: what roofKneel found missing)
      const kn = this.state === 'cower' || (this.state === 'cowerdown' && this.progress('CowerDown') > 0.45) || (this.state === 'cowerup' && this.progress('CowerUp') < 0.4) ? 1 : 0; this.kneelK = damp(this.kneelK ?? 0, kn, 6, dt);
      this.root.rotation.order = 'YXZ'; this.root.rotation.x = 0.5 * Math.atan(this.perchSlope ?? 0.6) * Math.max(0, Math.cos(this.yaw)) * this.kneelK; this.root.position.y += this.kneelUp ?? 0;
    }
    this.mixAcc = Math.min(0.25, (this.mixAcc || 0) + dt); this.frame = (this.frame || 0) + 1;
    this.late = null;
    if (this.inView === false) {
      this.mixed = false; this.unseen = true; this.late = [dt, threat, player];      // (if the camera swings onto him this very frame: freshen())
      this.body.set(this.pos.x, this.pos.y + 0.9, this.pos.z);
      return;
    }
    const far = this.far ?? 0;
    // > 30 m: 20 Hz animation update; 18-30 m: every 2nd frame; <= 18 m: every frame (15 Hz from 15 m read as stop-motion)
    const fast = far < 40 && ['throw', 'flinch', 'cowerdown', 'cowerup'].includes(this.state);      // a throw or a drop at 15 Hz is a slide show (the men on the roofs, 25 m off)
    this.mixed = this.unseen || fast || (far > 30 ? (this.mixAcc >= 1 / 20) : (this.frame % (this.lod || 1) === 0)); if (this.unseen) this.stepper = null; this.unseen = false;      // (coming into sight he is posed at once, not a frame or two later)
    if (!this.mixed) {
      this.body.set(this.pos.x, this.pos.y + 0.9, this.pos.z);
      return;
    }
    this.invW = invW; this.pose(dt, threat, player);
  }

  /** The bones for this frame: the clips, then what is laid over them (lean, feet, head, hands). `fresh`: he was not on the screen a moment ago, there is nothing to ease from. */
  pose(dt, threat, player, fresh = false) {
    const far = this.far ?? 0, invW = this.invW ?? 1;
    if (fresh) this.stepper = null;      // off screen he turned and walked without it: the feet are taken where they are now
    if (this.hipMoved) { this.hips.position.copy(this.hipAt); this.hipMoved = false; }
    this.clear.undo(); this.mixer.update(this.mixAcc); this.clear.mixed(this.mixAcc, (this.w.Throw ?? 0) > 0.3); this.mixAcc = 0;
    this.root.updateMatrixWorld(true);
    this.upright();
    // what turns him by a state of its own (lean, planted feet, a look, his steps below) runs at any distance: switched off beyond 16 m
    // it came back stale when he crossed that line, and the whole man turned round on his feet in one frame (hips by 96°)
    this.leanIn(dt);
    this.pinFeet(dt);
    this.lookAround(dt, this.foe ?? player, threat);
    if (far <= 16) {          // (too small to see farther off: face and fingers)
      // fingers: the clips hold them flat and stiff (a doll's hands); relaxed they curl a little, more toward the little
      // finger; squared up to the shooter they close into real fists
      this.fistK = damp(this.fistK || 0, (this.w.Fists ?? 0) + (this.w.IdleBox ?? 0) + (this.variant?.Taunt === 'TauntFist' ? this.w.Taunt ?? 0 : 0) > 0.4 ? 1 : 0, 7, dt);
      this.faceAlive(dt, player);
      curlFingers(this.fingers, 1 - clamp((this.upK || 0) + (this.headK || 0), 0, 1), this.fistK);
    }
    // the plain Mixamo idle (retargeted) holds the upper arms ~30° out from the sides: let them hang
    const iw = (this.variant?.Idle && this.variant.Idle !== 'Idle' ? 0 : this.w.Idle ?? 0) * invW * (this.state === 'brace' ? 0 : 1 - clamp(this.braceK ?? 0, 0, 1));   // (not while bracing against the gate: braceArms puts them on it)
    if (iw > 0.05) relaxUpperArms(this.arms ??= ['Left', 'Right'].map((k) => [this.model.getObjectByName(`mixamorig${k}Arm`), this.model.getObjectByName(`mixamorig${k}ForeArm`)]).filter(([a, b]) => a && b), iw);
    // giving up: not every man holds the same arms-straight-up of the one clip; about half lace their fingers behind the head,
    // elbows out, the way they are told to ("ruky za hlavu")
    this.surr ??= Math.random() < 0.5 ? 'head' : 'up';
    const kneelUp = this.state === 'down' && this.progress('GetDown') < 0.34;        // GetDown kneels with the hands up before he lies flat
    this.headK = damp(this.headK || 0, this.surr === 'head' && (kneelUp || ['beg', 'handsup', 'freeze', 'backoff', 'place'].includes(this.state)) ? 1 : 0, kneelUp || this.headK < 0.5 ? 5 : 3.5, dt);
    if (this.headK > 0.02) this.handsOnHead(this.headK);
    { const s = this.state, on = s === 'cower' || (s === 'cowerdown' && this.progress('CowerDown') > 0.12) || (s === 'cowerup' && this.progress('CowerUp') < 0.4); this.coverK = fresh ? +on : damp(this.coverK || 0, on ? 1 : 0, on ? 7 : 4.5, dt); if (this.coverK > 0.02) coverHead(this, this.coverK); }
    // the other half keep the clip's hands-up, but not its arms locked straight overhead like a referee signalling a
    // goal: a man giving up shows his open hands at about head height, elbows bent and a little out, each a bit differently
    this.upK = damp(this.upK || 0, this.surr === 'up' && (kneelUp || ['handsup', 'freeze', 'backoff', 'place'].includes(this.state)) ? 1 : 0, 4, dt);      // (backing away too: the clip holds the arms out before him like a sleepwalker's)
    if (this.upK > 0.02) this.handsShown(this.upK);
    this.plead(dt);
    { (this.armsE ??= easeJumps(['Left', 'Right'].flatMap((q) => ['Arm', 'ForeArm', 'Hand'].map((n) => this.model.getObjectByName('mixamorig' + q + n))), { T: 0.35, top: 0.17, free: 0.07 }))(dt, fresh || (this.w.Throw ?? 0) > 0.3 || !this.easeOn); this.easeOn = true; }      // (at any distance: dropped beyond 13 m in the middle of easing, a hand flipped by 170° in one frame)      // up from his sides or down on the ground in a hurry: an elbow had two ways to go
    for (const a of this.lay) { softTwist(a, 0.9); softWrist(a); }
    if (this.perch) this.roofStance(dt);
    if (this.perch) this.roofKneel();
    if (far <= 40) this.squared(dt);
    if (far <= 40) {
      const L = this.legB ??= ['Left', 'Right'].map((q) => ['UpLeg', 'Leg', 'Foot'].map((n) => this.model.getObjectByName('mixamorig' + q + n))), still = (this.speed ?? 0) < 0.3 && this.backVel < 0.15, on = this.braceK > 0.01 || (this.perch && this.state === 'throw') ? false : STANDS.has(this.state) && still && !(this.state === 'cower' || (this.state === 'cowerdown' && this.progress('CowerDown') > 0.5) || (this.state === 'cowerup' && this.progress('CowerUp') < 0.5)) ? true : !still && GOES.has(this.state) ? 'go' : false;
      if (L.flat().every(Boolean)) (this.stepper ??= makeSteps(L))(dt, on, this.pos, this.yaw);
    } else this.stepper = null;          // (far off, and when he comes back the feet are taken where they are then)
    if (far <= 40) this.kneelFeet(dt);
    if (this.state === 'brace' || this.braceK > 0.01) this.braceArms(dt);
    if (this.gassed || this.coughK > 0.02) this.coughArms(dt);
    // hands and forearms rest against his jacket, never inside it
    this.clearK = damp(this.clearK ?? 1, ['down', 'dead', 'brace'].includes(this.state) ? 0 : 1 - clamp((this.upK || 0) + (this.headK || 0) + (this.braceK || 0) + (this.coughK || 0) + (this.pleadK || 0) + (this.coverK || 0), 0, 1), 6, dt);
    if (far <= 13 && this.clearK > 0.02) this.clear(this.clearK * clamp((13 - far) / 1.5, 0, 1), dt);
    this.hips.getWorldPosition(this.body);
  }

  // up on a steep tiled roof no man stands bolt upright on straight legs as on the paving: he crouches, knees bent, one
  // foot a step lower down the slope, both soles on the tiles and tipped with them, his body bent forward over his knees
  /** Crouched down on the slope with his face to the yard, the shins lie up the roof behind him: the clip was made on a flat floor and put them into the tiles. */
  roofKneel() {
    if (!this.mixed) return; const sl = this.perchSlope ?? 0.6, g = (n) => this.model.getObjectByName('mixamorig' + n), y = (p) => this.perch.y + 0.02 - sl * (p.z - this.perch.z);
    const B = this.rk ??= ['Left', 'Right'].map((s) => ['UpLeg', 'Leg', 'Foot', 'ToeBase'].map((n) => g(s + n))); if (B.flat().some((b) => !b)) return;
    {      // the seat and the knees above the tiles
      const h = this.hips.getWorldPosition(new THREE.Vector3()), a = B[0][1].getWorldPosition(new THREE.Vector3()), b = B[1][1].getWorldPosition(new THREE.Vector3()), up = this.kneelUp ?? 0;
      const need = Math.max(0, y(h) + 0.13 - h.y, y(a) + 0.05 - a.y, y(b) + 0.05 - b.y); this.kneelUp = clamp(up + clamp((need > 0 ? up + need : up - Math.min(h.y - y(h) - 0.13, a.y - y(a) - 0.05, b.y - y(b) - 0.05)) - up, -0.02, 0.025), 0, 0.5);
    }
    for (const [up, knee, foot, toe] of B) {
      const f = foot.getWorldPosition(new THREE.Vector3()), t = toe.getWorldPosition(new THREE.Vector3()), d = Math.max(y(f) + 0.07 - f.y, y(t) + 0.03 - t.y); if (d < 0.003) continue;
      const kn = knee.getWorldPosition(new THREE.Vector3()), low = Math.max(0, y(kn) + 0.06 - kn.y); f.y += d; kn.y += low; kn.x += 0.4 * Math.sin(this.yaw); kn.z += 0.4 * Math.cos(this.yaw); twoBoneIK(up, knee, foot, f, kn, 1);
    }
  }
  roofStance(dt) {
    const want = ['roofidle', 'throw', 'taunt', 'fists'].includes(this.state) ? 1 : 0;
    this.roofK = damp(this.roofK || 0, want, 4, dt);
    if (this.roofK < 0.02 || !this.mixed) return;
    const g = (n) => this.model.getObjectByName('mixamorig' + n);
    this.rs ??= { legs: ['Left', 'Right'].map((s) => [s, g(s + 'UpLeg'), g(s + 'Leg'), g(s + 'Foot')]).filter((q) => q[1] && q[2] && q[3]), stag: Math.random() < 0.5 ? 1 : -1, w: 0.13 + Math.random() * 0.06 };
    const k = this.roofK, sl = this.perchSlope ?? 0.6, drop = k * 0.13;
    const fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), left = _v2.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    for (const b of this.spineBones) if (b) this.turnBone(b, left, 0.07 * k);
    for (const [s, up, knee, foot] of this.rs.legs) {
      const side = s === 'Left' ? 1 : -1;
      const ankle = clamp(foot.getWorldPosition(_hohT).y - (this.pos.y - drop), 0.05, 0.14);   // the clip's own ankle height
      const along = side * this.rs.stag * 0.13;
      const tx = this.perch.x + left.x * side * this.rs.w + fwd.x * along, tz = this.perch.z + left.z * side * this.rs.w + fwd.z * along;
      _hohT.set(tx, this.perch.y + 0.02 - sl * (tz - this.perch.z) + ankle, tz);      // the roof falls toward the eaves (+z)
      const pole = knee.getWorldPosition(_hohP).addScaledVector(fwd, 0.7 * k).addScaledVector(left, side * 0.12 * k); pole.y += 0.1 * k;
      twoBoneIK(up, knee, foot, _hohT, pole, k);
      this.turnBone(foot, left, Math.atan(sl * Math.max(0, fwd.z)) * 0.6 * k);           // the sole tipped down the slope with the tiles
    }
  }

  handsShown(k) {
    const g = (n) => this.model.getObjectByName('mixamorig' + n);
    this.hoh ??= { head: g('Head'), sides: ['Left', 'Right'].map((s) => [s, g(s + 'Arm'), g(s + 'ForeArm'), g(s + 'Hand')]).filter((q) => q[1] && q[2] && q[3]) };
    const H = this.hoh; if (!H.head) return;
    this.upV ??= { h: Math.random(), w: Math.random(), a: (Math.random() - 0.5) * 0.08 };   // how high, how wide, a little lopsided
    const fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), left = _v2.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const hp = H.head.getWorldPosition(_v3);
    for (const [s, up, fore, hand] of H.sides) {
      const side = s === 'Left' ? 1 : -1;
      const sh = up.getWorldPosition(_hohP);
      const tgt = _hohT.copy(sh).addScaledVector(left, side * (0.12 + this.upV.w * 0.1)).addScaledVector(fwd, 0.14);
      tgt.y = hp.y + 0.02 + this.upV.h * 0.16 + side * this.upV.a;                      // hands about level with the face or a bit above
      const pole = sh.clone().addScaledVector(left, side * 0.7).addScaledVector(fwd, -0.1); pole.y -= 0.45;   // elbows down and out
      twoBoneIK(up, fore, hand, tgt, pole, k);
      const a = this.lay.find((q) => q.side === s); if (a) layHand(a, new THREE.Vector3(0, 1, 0).addScaledVector(fwd, 0.1).addScaledVector(left, side * 0.12), fwd.clone().addScaledVector(left, -side * 0.3), k);      // (open palms to the officer, turned by the whole arm, not at the wrist)
    }
  }

  // on his knees begging: the hands clasped before his chest, held out to the officer and drawn back, his face up to him (the clip
  // alone buries the face in the hands and stays so: a man crying, not one asking for anything)
  plead(dt) {
    this.pleadK = damp(this.pleadK || 0, this.state === 'beg' && this.surr === 'up' ? 1 : 0, 3, dt);
    if (this.pleadK < 0.02 || !this.mixed) return;
    const k = this.pleadK, F = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), L = new THREE.Vector3(F.z, 0, -F.x), g = (n) => this.model.getObjectByName('mixamorig' + n);
    const t = (this.pleadT = (this.pleadT ?? this.idlePhase) + dt * (2.3 + this.idleScale)), out = (0.5 - 0.5 * Math.cos(t)) * (0.75 + 0.25 * Math.sin(t * 0.37));
    for (const b of this.spineBones) if (b) this.turnBone(b, L, (0.055 * out - 0.02) * k);
    for (const b of [this.neck, this.head]) if (b) this.turnBone(b, L, (-0.21 - 0.08 * out) * k);
    const at = this.spineBones[2].getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.36 + 0.13 * out).addScaledVector(UP_, -0.19 + 0.12 * out);      // (he is bowed: his chin is well ahead of his chest)
    for (const [s, side] of [['Left', 1], ['Right', -1]]) {
      const up = g(s + 'Arm'), fore = g(s + 'ForeArm'), hand = g(s + 'Hand'); if (!up || !fore || !hand) continue;
      const pole = up.getWorldPosition(new THREE.Vector3()).addScaledVector(L, side * 0.3).addScaledVector(F, 0.05); pole.y -= 0.7;
      twoBoneIK(up, fore, hand, at.clone().addScaledVector(L, side * 0.032), pole, k);
      this.aimBone(hand, _v.copy(F).multiplyScalar(0.45).addScaledVector(UP_, 0.85).addScaledVector(L, -side * 0.22).normalize(), 0.85 * k);
    }
  }

  handsOnHead(k) {
    const g = (n) => this.model.getObjectByName('mixamorig' + n);
    this.hoh ??= { head: g('Head'), sides: ['Left', 'Right'].map((s) => [s, g(s + 'Arm'), g(s + 'ForeArm'), g(s + 'Hand')]).filter((q) => q[1] && q[2] && q[3]) };
    const H = this.hoh; if (!H.head) return;
    const fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), left = _v2.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const hp = H.head.getWorldPosition(_v3);
    for (const [s, up, fore, hand] of H.sides) {
      const side = s === 'Left' ? 1 : -1;
      const tgt = _hohT.copy(hp).addScaledVector(fwd, -0.08).addScaledVector(left, side * 0.06); tgt.y += 0.09;   // palms on the back of the skull
      const sh = up.getWorldPosition(_hohP);
      const pole = sh.addScaledVector(left, side * 0.9).addScaledVector(fwd, -0.15); pole.y += 0.12;                // elbows wide out to the sides, not over the face
      twoBoneIK(up, fore, hand, tgt, pole, k);
      const a = this.lay.find((q) => q.side === s); if (a) layHand(a, new THREE.Vector3(0, 0.45, 0).addScaledVector(left, -side), H.head.getWorldPosition(new THREE.Vector3()).addScaledVector(UP_, 0.09).addScaledVector(fwd, 0.03).sub(hand.getWorldPosition(new THREE.Vector3())), k, 0.35);
    }
  }

  // the body leans into an acceleration (forward when picking up speed, back when braking), as a man must to stay on his feet
  leanIn(dt) {
    const ground = ['walk', 'run', 'advance', 'backoff', 'place'].includes(this.state);
    this.flinchJolt = Math.max(0, (this.flinchJolt || 0) - dt * 4.5);
    const wantLean = (ground ? clamp((this.accel || 0) * 0.05, -0.15, 0.24) : 0) - (this.down ? 0 : this.flinchJolt * 0.24);
    this.lean = damp(this.lean || 0, wantLean, this.flinchJolt > 0.1 ? 16 : 7, dt);
    if (!this.mixed || Math.abs(this.lean) < 0.004) return;
    const left = _v.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    for (const [bone, k] of [[this.spineBones[0], 0.35], [this.spineBones[1], 0.3], [this.spineBones[2], 0.35]]) {
      if (!bone) continue;
      bone.parent.getWorldQuaternion(_q).invert();
      const d = _q2.setFromAxisAngle(left, this.lean * k);                 // + = forward (nose toward the way he faces)
      bone.quaternion.premultiply(_q3.copy(_q).multiply(d).multiply(_q.invert()));
      bone.updateMatrixWorld(true);
    }
  }

  // squared up with his fists the clip barely breathes: he shifts from foot to foot on soft knees, turns his shoulders and jerks his fists at you now and then, everyone in his own time
  squared(dt) {
    this.sqK = damp(this.sqK || 0, this.state === 'fists' && !this.perch ? 1 : 0, 4, dt); if (this.sqK < 0.02 || this.hipMoved) return;
    this.sq ??= { r: 1.7 + Math.random() * 0.9, a: Math.random() * 9, w: 0.7 + Math.random() * 0.5, j: 0, next: Math.random() * 3, t: 0 };
    const Q = this.sq, k = this.sqK; Q.t += dt; Q.a += dt * Q.r * (1 + 0.35 * Math.sin(Q.t * 0.7 + Q.w * 9)); Q.next -= dt; if (Q.next < 0) { Q.next = 1.4 + Math.random() * 3; Q.j = 1; } Q.j = Math.max(0, Q.j - dt * 2.2);
    const g = (n) => this.model.getObjectByName('mixamorig' + n), x = Math.sin(Q.a) * Q.w, jab = Math.sin((1 - Q.j) * Math.PI * 2) * Q.j;
    Q.legs ??= ['Left', 'Right'].map((q) => [g(q + 'UpLeg'), g(q + 'Leg'), g(q + 'Foot')]).filter((q) => q[0] && q[1] && q[2]);
    const F = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), L = new THREE.Vector3(F.z, 0, -F.x);
    const feet = Q.legs.map(([, kn, f]) => [f.getWorldPosition(new THREE.Vector3()), f.getWorldQuaternion(new THREE.Quaternion()), kn.getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.6 * k)]);
    this.hipAt = (this.hipAt || new THREE.Vector3()).copy(this.hips.position); this.hipMoved = true;
    const hp = this.hips.getWorldPosition(new THREE.Vector3()).addScaledVector(L, x * 0.035 * k).addScaledVector(F, (0.02 * Math.sin(Q.a * 0.5) + 0.05 * jab) * k); hp.y -= (0.022 + 0.018 * Math.cos(Q.a * 2)) * k;
    this.hips.position.copy(this.hips.parent.worldToLocal(hp)); this.hips.updateMatrixWorld(true);
    for (const b of this.spineBones) if (b) { this.turnBone(b, UP_, (-0.035 * x + 0.07 * jab) * k); this.turnBone(b, L, 0.04 * jab * k); this.turnBone(b, F, 0.012 * x * k); }
    if (this.neck) this.turnBone(this.neck, UP_, (0.1 * x - 0.2 * jab) * k);                                       // the eyes stay on you
    Q.legs.forEach(([up, kn, f], i) => { twoBoneIK(up, kn, f, feet[i][0], feet[i][2], 1); f.quaternion.copy(f.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(feet[i][1])); f.updateMatrixWorld(true); });
  }

  // state 'brace' (the gate level): both arms against the barricade, the weight behind them; `jolt` = it just took a blow
  braceArms(dt) {
    this.braceT = clamp((this.braceT || 0) + (this.state === 'brace' ? dt : -dt) / 0.75, 0, 1); this.braceK = this.braceT * this.braceT * (3 - 2 * this.braceT);
    if (this.joltDelay > 0) {
      this.joltDelay -= dt;
      if (this.joltDelay <= 0) { this.jolt = Math.max(this.jolt || 0, this.pendingJolt || 0.7); this.pendingJolt = 0; }
    }
    this.jolt = Math.max(0, (this.jolt || 0) - dt * 2.5);
    if (this.braceK < 0.01 || !this.mixed) return;
    const k = this.braceK, F = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), L = new THREE.Vector3(F.z, 0, -F.x);
    const g = (n) => this.model.getObjectByName('mixamorig' + n), my = this.idleScale * 40, W = (x) => x - Math.floor(x);
    this.br ??= { legs: ['Left', 'Right'].map((q) => [q, g(q + 'UpLeg'), g(q + 'Leg'), g(q + 'Foot')]).filter((q) => q[1] && q[2] && q[3]), arms: ['Left', 'Right'].map((q) => [q, g(q + 'Arm'), g(q + 'ForeArm'), g(q + 'Hand')]).filter((q) => q[1] && q[2] && q[3]),
      back: W(my * 1.7) < 0.5 ? 'Left' : 'Right', far: 0.42 + 0.14 * W(my * 3.1), low: 0.1 + 0.05 * W(my * 5.3), rate: 1.5 + 0.7 * W(my * 2.3), hands: [W(my * 7.7), W(my * 9.1)] };
    // where the things of the barricade are in front of him (crowdEvents.braceHit, asked now and then: pieces of it get pulled out): he steps up to it and each palm
    // lies on what is there (they pushed against the air half a metre short of the table)
    const hit = crowdEvents.braceHit; if (hit && !((this.br.askT = (this.br.askT ?? 0) - dt) > 0)) {
      this.br.askT = 0.5 + 0.4 * Math.random(); // (from behind the first row he pushes into the back of the man in front)
      const mate = crowd.filter((m) => m !== this && m.state === 'brace' && m.spineBones?.[1]).map((m) => { const q = m.spineBones[1].getWorldPosition(new THREE.Vector3()).sub(this.pos); return { f: q.dot(F) - 0.17, l: q.dot(L) }; }).filter((q) => q.f > 0.35 && q.f < 1.5 && Math.abs(q.l) < 0.5).sort((p, q) => p.f - q.f)[0];
      const at = (h, l) => { const d = hit(this.pos.x + L.x * l, this.pos.y + h, this.pos.z + L.z * l, F) ?? 9; return mate && Math.abs(l - mate.l) < 0.42 ? Math.min(d, mate.f + 0.5 * (l - mate.l) ** 2) : d; };
      let chest = 9, legs = 9; for (const l of [-0.22, 0, 0.22]) { for (const h of [0.75, 0.95, 1.15]) chest = Math.min(chest, at(h, l)); for (const h of [0.2, 0.45]) legs = Math.min(legs, at(h, l)); }
      const raw = [0, 1].map((i) => {      // the nearest solid place for this palm: about the height of the chest, a bit to the side if there is a gap right in front of it
        const sd = this.br.arms[i][0] === 'Left' ? 1 : -1, l0 = 0.17 + 0.07 * this.br.hands[1 - i]; let b = null;
        for (const dl of [0, 0.1, -0.08, 0.2, -0.16, -0.26]) for (const h of [1.2, 1.1, 1.0, 0.9, 0.8, 0.7]) { const y = h + 0.06 * this.br.hands[i], l = sd * (l0 + dl), d = Math.max(at(y, l), at(y - 0.05, l) - 0.03), c = d + Math.abs(dl) * 0.5 + Math.max(0, 1.05 - h) * 0.4; if (d < 1.3 && (!b || c < b.c)) b = { h: y, d, c, l }; }
        return b; });
      const far = Math.max(...raw.map((b) => b?.d ?? 0)); this.br.inTo = clamp(Math.min(far - 0.4, chest - 0.3, legs - 0.2), 0, 0.6);
      this.br.on = raw.map((b) => b && b.d - this.br.inTo < 0.74 ? { h: b.h - 0.085, d: b.d - this.br.inTo, l: b.l } : null);        // (the wrist: the palm lies a hand's breadth above it)
    }
    const B = this.br, heave = 0.5 + 0.5 * Math.sin((this.t || 0) * B.rate + my), jolt = this.jolt, base = new THREE.Vector3(this.pos.x, 0, this.pos.z).addScaledVector(F, B.in = damp(B.in ?? 0, B.inTo ?? 0, 3, dt));
    // the weight goes into it from the back foot: one leg stretched out behind, the other bent under him, hips low and a bit back, the trunk leaning in; a blow drives him back
    const soles = B.legs.map(([, , , f]) => f.getWorldPosition(new THREE.Vector3()).y);
    if (!this.hipMoved) this.hipAt = (this.hipAt || new THREE.Vector3()).copy(this.hips.position); this.hipMoved = true;
    const hp = this.hips.getWorldPosition(new THREE.Vector3()).addScaledVector(F, (B.in - 0.1 + 0.06 * heave - 0.1 * jolt) * k); hp.y -= (B.low + 0.03 * heave - 0.03 * jolt) * k;
    this.hips.position.copy(this.hips.parent.worldToLocal(hp)); this.hips.updateMatrixWorld(true);
    for (const b of this.spineBones) if (b) this.turnBone(b, L, (0.15 + 0.03 * heave - 0.13 * jolt) * k);
    for (const b of [this.neck, this.head]) if (b) this.turnBone(b, L, (-0.13 + 0.05 * heave) * k);                  // he looks at the gate, not at his boots
    B.legs.forEach(([q, up, knee, foot], i) => {
      const s = q === 'Left' ? 1 : -1, back = q === B.back, at = new THREE.Vector3(base.x, soles[i] + (back ? 0.035 * k : 0), base.z).addScaledVector(F, back ? -B.far : 0.06).addScaledVector(L, s * 0.13);
      const now = foot.getWorldPosition(new THREE.Vector3()); at.lerpVectors(now.setY(soles[i]), at, k);
      const pole = knee.getWorldPosition(new THREE.Vector3()).lerp(up.getWorldPosition(new THREE.Vector3()).addScaledVector(F, 1).addScaledVector(L, s * 0.16), k);
      const was = foot.getWorldQuaternion(new THREE.Quaternion()); twoBoneIK(up, knee, foot, at, pole, 1);
      foot.quaternion.copy(foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(was)); foot.updateMatrixWorld(true);
      if (back) this.turnBone(foot, L, 0.3 * k);                                                                      // up on the ball of the back foot
    });
    B.arms.forEach(([q, up, fore, hand], i) => {
      // palms on the pile at the height of the chest, elbows bent and a little out; they stay on it while the body works behind them
      const s = q === 'Left' ? 1 : -1, on = B.on?.[i], h = (B.hh ??= [])[i] = damp(B.hh[i] ?? (on?.h ?? 1.16 + 0.2 * B.hands[i]), on?.h ?? 1.16 + 0.2 * B.hands[i], 5, dt), d = (B.dd ??= [])[i] = damp(B.dd[i] ?? 0.52, on ? on.d - 0.035 : 0.52, 5, dt), at = new THREE.Vector3(base.x, this.pos.y + h, base.z).addScaledVector(F, d - (on ? 0 : 0.05 * jolt)).addScaledVector(L, (B.ll ??= [])[i] = damp(B.ll[i] ?? (on?.l ?? s * (0.17 + 0.07 * B.hands[1 - i])), on?.l ?? s * (0.17 + 0.07 * B.hands[1 - i]), 5, dt));
      const pole = up.getWorldPosition(new THREE.Vector3()).addScaledVector(L, s * 0.22).addScaledVector(F, 0.02); pole.y -= 0.9;      // (the elbows low by the ribs: the forearm comes up to the palm and the wrist stays nearly straight)
      twoBoneIK(up, fore, hand, at, pole, k);
      this.aimBone(hand, _v.copy(F).multiplyScalar(0.35).addScaledVector(UP_, 0.95).addScaledVector(L, s * 0.2).normalize(), k * 0.75);
    });
    const cut = B.last === undefined || (this.t || 0) - B.last > 0.2; B.last = this.t || 0; (B.ease ??= easeJumps(B.arms.flatMap((q) => [q[1], q[2], q[3]]), { top: 0.2, free: 0.07 }))(dt, cut); for (const a of this.lay) softWrist(a, 0.62);      // (boxing a moment ago, his arm had two ways to the pile and changed over)
  }
  // tear gas: hunched, coughing in fits into his fist, then knuckling his eyes, over and over — not one pose held (he stood with a hand
  // shading his eyes, like a lookout)
  coughArms(dt) {
    const active = !!this.gassed && !this.down && this.state !== 'brace';
    this.coughK = damp(this.coughK || 0, active ? 1 : 0, active ? 4 : 2.5, dt);
    if (this.coughK < 0.02 || !this.mixed) return;
    const k = this.coughK, F = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), L = new THREE.Vector3(F.z, 0, -F.x), g = (n) => this.model.getObjectByName('mixamorig' + n);
    const Q = (this.cg ??= { t: Math.random() * 2, T: 1.9 + Math.random() * 0.9 }); Q.t = (Q.t + dt) % Q.T;
    let hack = 0; for (const c of [0.05, 0.36, 0.7]) { const u = (Q.t - c) / 0.26; if (u > 0 && u < 1) hack = Math.sin(Math.PI * u) ** 2; }
    const fit = smoothTo(0, 0.25, Q.t) * (1 - smoothTo(1.0, 1.45, Q.t));
    for (const b of this.spineBones) if (b) this.turnBone(b, L, (0.07 + 0.05 * fit + 0.07 * hack) * k);
    for (const b of [this.neck, this.head]) if (b) this.turnBone(b, L, (0.03 + 0.09 * hack) * k);
    this.cgLegs ??= ['Left', 'Right'].map((q) => [g(q + 'UpLeg'), g(q + 'Leg'), g(q + 'Foot')]).filter((q) => q.every(Boolean));
    if (this.speed < 0.3) {      // the knees give with every cough; the feet stay where they are
      const feet = this.cgLegs.map(([, kn, f]) => [f.getWorldPosition(new THREE.Vector3()), f.getWorldQuaternion(new THREE.Quaternion()), kn.getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.6)]);
      if (!this.hipMoved) { this.hipAt = (this.hipAt || new THREE.Vector3()).copy(this.hips.position); this.hipMoved = true; }
      const hp = this.hips.getWorldPosition(new THREE.Vector3()).addScaledVector(F, -0.03 * k); hp.y -= (0.025 + 0.02 * fit + 0.02 * hack) * k;
      this.hips.position.copy(this.hips.parent.worldToLocal(hp)); this.hips.updateMatrixWorld(true);
      this.cgLegs.forEach(([up, kn, f], i) => { twoBoneIK(up, kn, f, feet[i][0], feet[i][2], 1); f.quaternion.copy(f.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(feet[i][1])); f.updateMatrixWorld(true); });
    }
    const arm = (s, tgt, out, w) => {
      const up = g(s + 'Arm'), fore = g(s + 'ForeArm'), hand = g(s + 'Hand'); if (!up || !fore || !hand || w < 0.01) return null;
      const pole = up.getWorldPosition(new THREE.Vector3()).addScaledVector(L, out).addScaledVector(F, 0.1); pole.y -= 0.6;
      twoBoneIK(up, fore, hand, tgt, pole, w); return hand;
    };
    const along = new THREE.Vector3().copy(L).multiplyScalar(0.75).addScaledVector(UP_, 0.65).normalize();      // the hand lies across the face; the wrist is below and beside the mouth
    const wrist = this.head.getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.13).addScaledVector(UP_, -0.06 + 0.08 * (1 - fit) - 0.02 * hack).addScaledVector(along, -0.085);
    const fist = arm('Right', wrist, -0.45, k); if (fist) this.aimBone(fist, along, 0.85 * k);
    arm('Left', this.spineBones[2].getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.17).addScaledVector(L, 0.03), 0.6, k * fit);      // the other hand on his chest while the fit lasts
  }
  // some Kimodo idles stand in a swayback the body cannot hold: IdleBelly (Jožo "Pupkáč", the Kuchár at the gate) leans the
  // trunk ~22° back from the hips, so on the fat body his hands sink into the belly. Bring the head back over the hips,
  // bending the three spine bones forward, in proportion to the clip's weight (the rest of each clip's motion stays)
  upright() {
    let k = 0;
    for (const n in UPRIGHT) { const a = this.act[n]; if (a) k += a.getEffectiveWeight() * UPRIGHT[n]; }
    if (k < 0.02 || !this.head || !this.spineBones[0]) return;
    const fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), side = _hohT.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let bent = 0;
    for (let pass = 0; pass < 2; pass++) {                    // (the spine bends above the hips, so one pass falls short)
      const d = this.head.getWorldPosition(_v3).sub(this.hips.getWorldPosition(_v2));
      const fix = clamp(0.03 - Math.atan2(d.dot(fwd), d.y), 0, 0.6) * k;   // lean: + forward, − back
      if (fix < 0.005) break;
      for (const [b, f] of [[this.spineBones[0], 0.4], [this.spineBones[1], 0.35], [this.spineBones[2], 0.25]]) if (b) this.turnBone(b, side, fix * f);
      bent += fix;
    }
    if (this.neck && bent > 0.01) this.turnBone(this.neck, side, -bent * 0.6);   // the clip already looks down at the belly: don't bow the head with the trunk
    this.bellyHands(k);
  }
  // the clip's hands rest on a thin man's belly; on a fat body they would sit 2–7 cm inside it: lift each hand out onto
  // the surface (arm IK, the hand keeping its turn). The belly's front is read once from the mesh, in the spine's frame
  bellyHands(k) {
    const sp = this.spineBones[0];
    if (!this.belly) {
      this.belly = new Map();
      sp.getWorldQuaternion(_q).invert();
      const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).applyQuaternion(_q), u = new THREE.Vector3(0, 1, 0).applyQuaternion(_q), sd = new THREE.Vector3().crossVectors(u, f);
      this.bellyAx = [f, u, sd];
      const inv = new THREE.Matrix4().copy(sp.matrixWorld).invert(), v = new THREE.Vector3();
      this.model.traverse((m) => {
        if (!m.isSkinnedMesh) return;
        const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, pos = m.geometry.attributes.position, bones = m.skeleton.bones;
        for (let i = 0; i < pos.count; i++) {
          let best = 0, bi = 0;
          for (let c = 0; c < 4; c++) if (sw.getComponent(i, c) > best) { best = sw.getComponent(i, c); bi = si.getComponent(i, c); }
          if (!/mixamorig(Hips|Spine\d?)$/.test(bones[bi]?.name)) continue;          // the trunk only, not the sleeves
          m.getVertexPosition(i, v); m.localToWorld(v).applyMatrix4(inv);
          const fv = v.dot(f); if (fv <= 0) continue;
          const key = Math.round(v.dot(u) / 0.025) * 1000 + Math.round(v.dot(sd) / 0.025);
          if (!(this.belly.get(key) >= fv)) this.belly.set(key, fv);
        }
      });
    }
    const [f, u, sd] = this.bellyAx, inv = _m4.copy(sp.matrixWorld).invert(), fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.bellyPush ??= [0, 0];
    ['Left', 'Right'].forEach((side, j) => {
      const g = (n) => this.model.getObjectByName('mixamorig' + side + n);
      const up = g('Arm'), fore = g('ForeArm'), hand = g('Hand');
      if (!up || !fore || !hand) return;
      let push = 0;
      for (const n of ['HandMiddle1', 'HandMiddle3', 'HandIndex2']) {          // the palm and fingers lie on it (the wrist sinks in a little, as into a soft belly)
        const b = g(n); if (!b) continue;
        b.getWorldPosition(_v2).applyMatrix4(inv);
        const surf = this.belly.get(Math.round(_v2.dot(u) / 0.025) * 1000 + Math.round(_v2.dot(sd) / 0.025));
        if (surf > 0) push = Math.max(push, surf + 0.012 - _v2.dot(f));
      }
      this.bellyPush[j] += (clamp(push, 0, 0.12) - this.bellyPush[j]) * 0.5;   // (a little smoothing: the bins are coarse)
      const p = this.bellyPush[j] * k;
      if (p < 0.003) return;
      hand.getWorldQuaternion(_q2);
      const tgt = hand.getWorldPosition(_v3).addScaledVector(fwd, p);
      const pole = fore.getWorldPosition(_hohP).addScaledVector(fwd, -0.1);
      twoBoneIK(up, fore, hand, tgt, pole, 1);
      hand.parent.getWorldQuaternion(_q).invert(); hand.quaternion.copy(_q.multiply(_q2)); hand.updateMatrixWorld(true);
    });
  }
  // on his knees the shins lie on the ground: the clips of begging, cowering and going down held the feet 15–25 cm up in the air
  kneelFeet(dt) {
    const on = !this.perch && KNEELS.has(this.state), W = this.kneelW ??= [0, 0]; if (!on && !W[0] && !W[1]) return;
    const g = (n) => this.model.getObjectByName('mixamorig' + n), B = this.kf ??= ['Left', 'Right'].map((s) => ['Leg', 'Foot', 'ToeBase'].map((n) => g(s + n)));
    if (B.flat().some((b) => !b)) return;
    B.forEach(([shin, foot, toe], i) => {
      const K = shin.getWorldPosition(new THREE.Vector3()), d = foot.getWorldPosition(new THREE.Vector3()).sub(K), L = d.length(), ky = K.y - this.pos.y;
      const to = on ? clamp((0.45 - ky) / 0.3, 0, 1) * clamp((d.y + 0.15) / 0.2, 0, 1) : 0, w = W[i] = clamp(to, W[i] - 4 * dt, W[i] + 4 * dt);      // the knee low, the ankle not under it; he drops in a few frames, the feet follow over a quarter of a second
      const lies = w * clamp((-(d.x * Math.sin(this.yaw) + d.z * Math.cos(this.yaw)) - 0.08) / 0.17, 0, 1);      // a shin standing up (getting to his feet) has no "behind" to lay the foot to: it flipped
      if (lies < 0.01 || L < 0.1) return;
      const down = Math.asin(clamp(d.y / L, -1, 1)) - Math.asin(clamp((0.085 - ky) / L, -1, 1)), ax = new THREE.Vector3().crossVectors(UP_, d);
      if (down > 0 && ax.lengthSq() > 1e-6) this.turnBone(shin, ax.normalize(), down * lies);
      const A = foot.getWorldPosition(new THREE.Vector3()), f = toe.getWorldPosition(new THREE.Vector3()).sub(A), l = f.length(), up = Math.asin(clamp((0.025 - (A.y - this.pos.y)) / l, -1, 1));
      // the instep on the ground, toes away from the knee: along the shin (in the clip the foot hangs almost straight down, and which side of straight it was flipped it)
      this.aimBone(foot, f.set(d.x, 0, d.z).normalize().multiplyScalar(Math.cos(up)).setY(Math.sin(up)), lies);
    });
  }
  turnBone(bone, axis, a) {
    bone.parent.getWorldQuaternion(_q);
    _q2.setFromAxisAngle(axis, a);
    bone.quaternion.premultiply(_q3.copy(_q).invert().multiply(_q2).multiply(_q)); bone.updateMatrixWorld(true);
  }
  aimBone(bone, dir, k) {                                     // (bones run along their own +Y)
    bone.getWorldQuaternion(_q);
    _q2.setFromUnitVectors(_v2.set(0, 1, 0).applyQuaternion(_q), dir).multiply(_q);
    bone.parent.getWorldQuaternion(_q3).invert().multiply(_q2);
    bone.quaternion.slerp(_q3, k); bone.updateMatrixWorld(true);
  }

  // standing and turning (to face the officer, to talk): the feet stay put and the body twists above them; past ~40° he steps
  pinFeet(dt) {
    const stands = ['pause', 'handsup', 'freeze', 'fists', 'roofidle', 'beckon', 'taunt', 'throw'].includes(this.state) && this.speed < 0.3;
    if (this.feetYaw === undefined) this.feetYaw = this.yaw;
    if (!stands) { this.feetYaw = this.yaw; this.pin = damp(this.pin || 0, 0, 9, dt); }
    else {
      const d = wrapAngle(this.yaw - this.feetYaw);
      if (Math.abs(d) > 0.7) this.stepping = true;
      if (this.stepping) { this.feetYaw += d * (1 - Math.exp(-10 * dt)); if (Math.abs(d) < 0.1) this.stepping = false; }
      this.pin = wrapAngle(this.feetYaw - this.yaw);
    }
    if (!this.mixed || Math.abs(this.pin) < 0.01) return;
    const up = _v.set(0, 1, 0);
    for (const [bone, a] of [[this.hips, this.pin], ...this.spineBones.map((b) => [b, -this.pin / 3])]) {
      if (!bone) continue;
      bone.parent.getWorldQuaternion(_q).invert();
      const d = _q2.setFromAxisAngle(up, a);
      bone.quaternion.premultiply(_q3.copy(_q).multiply(d).multiply(_q.invert()));
      bone.updateMatrixWorld(true);
    }
  }

  // turn the head toward the officer when he's near (or aiming), up toward a passing helicopter, or gentle idle drift
  lookAround(dt, player, threat) {
    const near = player && this.pos.distanceTo(player.pos) < 14;
    const skyWatch = _skyActive && this.state === 'pause' && !threat && this.idleScale > 0.96 && (!player || this.pos.distanceTo(player.pos) > 8);
    const free = ['pause', 'walk', 'place', 'handsup', 'fists', 'roofidle', 'backoff', 'beg', 'freeze'].includes(this.state);
    this.look = damp(this.look, free && (near || threat || skyWatch) ? 1 : 0, 3, dt);
    if (!this.neck || !this.head || !this.mixed) return;   // (the mixer must have just set the bones)
    // subtle individual idle micro-movements when standing calm (breaks mannequin stillness)
    this.calmK = damp(this.calmK ?? 0, this.state === 'pause' && !threat && this.speed < 0.08 ? 1 : 0, 5, dt);      // eased: setting off, his head used to jerk back from it
    if (this.calmK > 0.01) {
      const tt = (this.t || 0) * this.idleScale + this.idlePhase;
      const sway = (Math.sin(tt * 0.95) * 0.016 + Math.sin(tt * 0.43) * 0.01) * this.calmK;
      if (this.spineBones[1]) {
        const fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        this.turnBone(this.spineBones[1], fwd, sway);
      }
      const own = this.calmK * (1 - clamp(this.look * 2.5, 0, 1));      // his own small looks fade as he takes notice of somebody (they used to stop dead: a 12° jerk)
      if (own > 0) {
        const iy = (Math.sin(tt * 0.62) * 0.14 + Math.sin(tt * 0.27) * 0.08) * own;
        const ip = Math.sin(tt * 0.48 + 1.1) * 0.05 * own;
        this.turnBone(this.head, UP_, iy);
        this.turnBone(this.head, _v2.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), ip);
      }
    }
    if (this.look < 0.01 || (!player && !skyWatch)) { this.lookY = this.lookP = 0; return; }
    this.head.getWorldPosition(_v);
    if (skyWatch) _v2.copy(_skyPos).sub(_v);
    else _v2.set(player.pos.x, player.pos.y + 1.6, player.pos.z).sub(_v);
    // whoever goes round behind him leaves his sight: the head comes back ahead (held at its limit it whipped from one shoulder to the other, 126° in a frame)
    const to = wrapAngle(Math.atan2(_v2.x, _v2.z) - this.yaw), see = 1 - smoothTo(1.75, 2.45, Math.abs(to));
    this.lookY = damp(this.lookY || 0, clamp(to, -1.1, 1.1) * see, 7, dt);
    this.lookP = damp(this.lookP || 0, clamp(Math.atan2(_v2.y, Math.hypot(_v2.x, _v2.z)), -0.3, skyWatch ? 0.52 : 0.3) * see, 7, dt);
    const yaw = this.lookY * this.look, pitch = this.lookP * this.look;
    for (const [bone, k] of [[this.neck, 0.4], [this.head, 0.6]]) {
      bone.parent.getWorldQuaternion(_q);
      // world-space yaw about up, pitch about the body's own left (a turn about it bows him: up is minus), brought into the bone's parent space
      _q2.setFromAxisAngle(_v.set(0, 1, 0), yaw * k);
      const right = _v2.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      _q2.multiply(new THREE.Quaternion().setFromAxisAngle(right, -pitch * k));
      const local = _q.clone().invert().multiply(_q2).multiply(_q);
      bone.quaternion.premultiply(local);
      bone.updateMatrixWorld(true);
    }
  }

  release(player) {
    if (!this.rock) return;
    const r = this.rock; this.rock = null;
    r.getWorldPosition(_v); r.removeFromParent(); r.position.copy(_v); scene.add(r);
    // aim at the officer's chest, a flat-ish arc, a little off
    const sp = this.perch && player.vel && Math.hypot(player.vel.x, player.vel.z) < 0.4 ? 0.7 : 1.2;      // a still target is easier to hit
    const tx = player.pos.x + (Math.random() - 0.5) * sp, ty = player.pos.y + 1.3, tz = player.pos.z + (Math.random() - 0.5) * sp;
    const hx = tx - _v.x, hz = tz - _v.z, hd = Math.hypot(hx, hz);
    // from a roof: tossed out and let fall (about a second in the air, longer the farther); otherwise a flat-ish arc
    const t = this.perch ? 0.75 + hd * 0.03 : hd / (this.flat ? clamp(hd / 0.72, 11, 23) : clamp(hd / 1.1, 9, 17)), vh = hd / t;
    const vy = (ty - _v.y + 0.5 * GRAV * t * t) / t;
    if (this.perch && crowdEvents.toss) {
      const gy = groundHeightAt(tx, tz, player.pos.y);
      crowdEvents.toss(r.position, new THREE.Vector3(tx, gy, tz), t, player);
    }
    rocks.push({ m: r, v: new THREE.Vector3(hx / hd * vh, vy, hz / hd * vh), spin: this.perch ? new THREE.Vector3(1 + Math.random() * 2, 7 + Math.random() * 6, 0) : new THREE.Vector3(Math.random() * 9, Math.random() * 9, 0), life: 5, hit: false });   // a tile skims flat, spinning
  }

  /** keep a walker out of his body: a circle standing, a capsule along the ground when lying */
  pushOut(p, r = 0.35, stay = false) {        // stay: he is not passing, he wants to stand there
    if (Math.abs(p.y - this.pos.y) > 1.9) return;             // a storey above or below him
    if (!stay && crowdEvents.stepOver && this.down && this.lowness() > 0.6) return;      // indoors a man on the floor must not wall off a door: step over him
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

// for the boots of whoever steps over the men on the ground (officer.js): a soft hump along each of them, the trunk higher than the legs
lying.at = (x, z, y) => {
  let h = -1e9;
  for (const m of crowd) {
    if (!m.down || Math.abs(m.pos.y - y) > 0.6) continue; const dx = x - m.body.x, dz = z - m.body.z; if (dx * dx + dz * dz > 2) continue;
    const k = m.lowness(); if (k < 0.6) continue; const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw), s = clamp(dx * fx + dz * fz, -k, 0.85 * k), d = Math.hypot(dx - fx * s, dz - fz * s) / 0.34;
    if (d < 1) h = Math.max(h, m.pos.y + (s > -0.15 ? 0.25 : 0.17) * (1 - d * d) * clamp((k - 0.6) * 4, 0, 1));
  }
  return h;
};

// The game poses the crowd before it moves the camera, so who is on the screen is known one frame late: a man the camera has just swung
// onto stood there in the pose he had when last seen and jumped into the right one a frame later (an arm by 90°). Right before the
// picture is drawn, with the camera where it now is, he is posed after all.
let _hooked = false;
function freshen() {
  let f = null;
  for (const m of crowd) {
    if (!m.late || !m.root.visible) continue;
    f ??= _frustum.setFromProjectionMatrix(_projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    _sphere.center.set(m.pos.x, m.pos.y + 0.9, m.pos.z); _sphere.radius = 1.6;
    if (!f.intersectsSphere(_sphere)) continue;
    const [dt, threat, player] = m.late; m.late = null; m.inView = true; m.unseen = false; m.mixed = true;
    m.pose(dt, threat, player, true); m.root.updateMatrixWorld(true);
  }
}
function hookRender() {
  if (_hooked) return; _hooked = true;
  const before = scene.onBeforeRender;
  scene.onBeforeRender = function (...a) { before.apply(this, a); if (a[2] === camera) freshen(); };
}

/** Per frame: every inmate (threatFn(inmate) → is a rifle on him), the stones in the air, inmates not walking into each other. */
const _shCand = [];
let _skyT = 18, _skyActive = false;
const _skyPos = new THREE.Vector3();
export function updateCrowd(dt, threatFn, from, player, eye) {
  if (eye && camera) hookRender();
  _skyT = (_skyT + dt) % 36;
  _skyActive = _skyT < 11;
  if (_skyActive) {
    const u = _skyT / 11;
    _skyPos.set(-48 + u * 96, 28, -18 + Math.sin(u * Math.PI) * 26);
  }
  let hasFrustum = false;
  if (eye && camera) {
    _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreen);
    hasFrustum = true;
  }
  _shCand.length = 0;
  for (const m of crowd) {
    const far = eye ? m.pos.distanceTo(eye) : 0;
    m.far = far;
    if (hasFrustum) {
      _sphere.center.set(m.pos.x, m.pos.y + 0.9, m.pos.z); _sphere.radius = 2.4;
      m.inView = m.root.visible && _frustum.intersectsSphere(_sphere);
    } else m.inView = m.root.visible;
    m.allowShadow = false;
    if (m.inView && !m.perch && far <= 18) _shCand.push(m);
  }
  // distance-based shadow culling: only the closest visible ground inmates within 18 m cast real shadow-map shadows (body silhouette only)
  const maxSh = Math.max(0, crowdPerf.maxShadows | 0);
  if (_shCand.length > maxSh) _shCand.sort((a, b) => a.far - b.far);
  for (let i = 0; i < Math.min(maxSh, _shCand.length); i++) _shCand[i].allowShadow = true;

  const blobs = crowd.length ? ensureBlobs() : null;
  const lodBudget = { left: 2 };
  let bn = 0;
  for (const m of crowd) {
    const far = m.far;
    m.lod = !m.inView ? 0 : far > 18 ? 2 : 1;
    if (eye) setDetail(m, far, m.allowShadow, lodBudget);
    m.update(dt, threatFn ? threatFn(m) : false, from, player);
    if (blobs && bn < 48 && m.inView && !m.allowShadow && !m.perch && far < 55) {
      _bp.set(m.pos.x, m.pos.y + 0.025, m.pos.z);
      const sc = m.down ? 1.45 : 1.0; _bs.set(sc, sc, 1);
      _bm4.compose(_bp, _bq, _bs);
      blobs.setMatrixAt(bn++, _bm4);
    }
  }
  if (blobs) { blobs.count = bn; if (bn > 0) blobs.instanceMatrix.needsUpdate = true; }
  for (const m of crowd) m.buddy = null;
  for (let i = 0; i < crowd.length; i++) for (let j = i + 1; j < crowd.length; j++) {
    const a = crowd[i], b = crowd[j];
    if (Math.abs(a.pos.y - b.pos.y) > 1.2) continue;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
    if (d < 4.5 && a.state === 'pause' && b.state === 'pause') { a.buddy = b; b.buddy = a; }
    if (d < 0.5 && d > 1e-4 && (a.state === 'place' && b.state === 'down' && b.lowness() < 0.5 || b.state === 'place' && a.state === 'down' && a.lowness() < 0.5)) { const k = Math.min(0.5 - d, 1.2 * dt) / d, w = a.state === 'place' ? a : b, g = w === a ? -1 : 1; w.pos.x += g * dx * k; w.pos.z += g * dz * k; }      // (on his way to his place he goes round the one who is just kneeling down)
    if (d < 0.6 && d > 1e-4 && !a.down && !b.down && !a.hurt && !b.hurt && !a.perch && !b.perch) {
      const k = (0.6 - d) / d * 0.5;
      a.pos.x -= dx * k; a.pos.z -= dz * k; b.pos.x += dx * k; b.pos.z += dz * k;
    }
  }
  for (let i = rocks.length - 1; i >= 0; i--) {
    const r = rocks[i];
    r.life -= dt;
    r.v.y -= GRAV * dt;
    r.m.position.addScaledVector(r.v, dt);
    r.m.rotation.x += r.spin.x * dt; r.m.rotation.y += r.spin.y * dt;
    const g = groundHeightAt(r.m.position.x, r.m.position.z, r.m.position.y);
    if (r.m.position.y < g + 0.05 && !r.landed && crowdEvents.land?.(r.m, r.v)) { r.m.removeFromParent(); rocks.splice(i, 1); continue; }
    if (r.m.position.y < g + 0.05) { r.landed = true; r.m.position.y = g + 0.05; r.v.multiplyScalar(0.35); r.v.y = Math.abs(r.v.y) * 0.4; r.spin.multiplyScalar(0.5); }
    if (crowdEvents.rockWall && !r.hit && r.life < 4.82 && r.m.position.y > g + 0.1 && !spaceFree(r.m.position.x, r.m.position.z, r.m.position.y - 0.04, r.m.position.y + 0.04, 0.03)) {
      r.hit = true; r.m.position.addScaledVector(r.v, -dt); r.v.multiplyScalar(-0.25); crowdEvents.rockWall(r.m.position);
    }
    if (!r.hit && crowdEvents.foes.length) {
      for (const f of crowdEvents.foes) {
        const p = f.pos, y = r.m.position.y - p.y, R = f.reach ?? 0.35;
        if (y < 0.2 || y > 1.95 || Math.hypot(r.m.position.x - p.x, r.m.position.z - p.z) > R) continue;
        r.hit = true; f.hit(r.m.position, r.v.clone()); r.v.multiplyScalar(-0.25); break;
      }
    } else if (!r.hit && player) {
      _v.set(player.pos.x, player.pos.y + 1.2, player.pos.z);
      if (Math.abs(r.m.position.x - _v.x) < 0.35 && Math.abs(r.m.position.z - _v.z) < 0.35 && r.m.position.y > player.pos.y + 0.2 && r.m.position.y < player.pos.y + 1.9) {
        r.hit = true; r.v.multiplyScalar(-0.2); crowdEvents.rockHit?.(r.m.position);
      }
    }
    if (r.life <= 0) { r.m.removeFromParent(); rocks.splice(i, 1); }
  }
}

/** A round went from `from` along `dir` for `dist` m: inmates it passed close to react. */
export function crowdShot(from, dir, dist) {
  for (const m of crowd) {
    if (crowdEvents.deaf?.(m, from)) continue;                // (indoors: walls and floors between him and the shot)
    m.chest(_v).sub(from);
    const t = clamp(_v.dot(dir), 0, dist);
    const d = _v.addScaledVector(dir, -t).length();
    if (d < 3) m.shotNear(d, from);
  }
}

/** Random spots over the fortress yard for `n` inmates: free nav cells in the open, apart from each other and from
 *  `avoid`; the first `near.count` of them within `near.r` m of `near` (so the officer meets some soon); `pairs` of
 *  them stand with a mate. */
export function scatter(n, avoid, near = null, pairs = 4, minGap = 7) {
  const out = [];
  if (!nav.free) return out;
  for (let tries = 0; out.length < n && tries < 30000; tries++) {
    const close = near && out.length < near.count;
    let x, z;
    if (close) { const a = Math.random() * Math.PI * 2, r = near.r[0] + Math.random() * (near.r[1] - near.r[0]); x = near.x + Math.sin(a) * r; z = near.z + Math.cos(a) * r; }
    else { x = nav.x0 + Math.random() * nav.w * nav.cell; z = nav.z0 + Math.random() * nav.h * nav.cell; }
    if (!isFree(x, z)) continue;
    let open = 0;                                   // open ground around him: not wedged in a corridor or a cell
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; if (isFree(x + Math.cos(a) * 1.5, z + Math.sin(a) * 1.5)) open++; }
    if (open < 7) continue;
    if (avoid.some((p) => Math.hypot(p.x - x, p.z - z) < (p.r ?? 10))) continue;
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < minGap * (tries > 15000 ? 0.5 : 1))) continue;
    out.push({ x, z });
    if (pairs > 0 && out.length < n && !close) {          // a mate standing with him, a couple of metres off
      for (let k = 0; k < 12; k++) {
        const a = Math.random() * Math.PI * 2, px = x + Math.sin(a) * 2.4, pz = z + Math.cos(a) * 2.4;
        if (isFree(px, pz) && lineFree(x, z, px, pz)) { out.push({ x: px, z: pz }); pairs--; break; }
      }
    }
  }
  return out;
}
