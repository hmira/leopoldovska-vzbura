// One riot officer: skinned model (Blender, Mixamo skeleton), Idle/Walk/Run blending, procedural upper body
// (spine pitch, rifle placement, two-bone arm IK, finger grip), weapon state, muzzle flash, brass and smoke.
import { hairyMoustache } from './moustache.js';
import { mannerOf, ownClip } from './two_men.js';
import { THREE, scene, CFG, clamp, lerp, damp, smooth, UP, wrapAngle } from './core.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { makeFlash, ejectShell } from './fx.js';
import { bulletTargets, groundHeightAt, SOLID_LAYER, THIN_LAYER } from './world.js';
import { panesOn, entered, inSash, hooks } from './panes.js';
import { registerMaterial, registerZones } from './tuning.js';
import { fitSling } from './rifle_sling.js';
import { humanize, humanizeHair, personFor, OFFICER_EYES, facesReady, faceMix, b64 } from './humanize.js';
export { facesReady };
import { easeJumps } from './nosnap.js';
import { FreeMoves, freeReady, freeClip, sampleFree, limbMix, BONES } from './free_moves.js';
import { ladderAt, makeJump, tdPhase, passPhase, flightPhase, plantPhase, alignPhase, restPull } from './gait.js';

// Rifle frame: origin = pistol grip, +Z = barrel, +Y = up, +X = the rifle's left. Built in blender/officer.py.
export const RIFLE = {
  muzzle: new THREE.Vector3(0, 0.03, 0.665),
  stock: 0.38,
  mag: new THREE.Vector3(0.0, -0.13, 0.1),
  port: new THREE.Vector3(-0.03, 0.04, 0.07),
};
export const TOP_SHOT_H = 1.1;
const REACH = 0.44;   // shoulder joint → wrist with the elbow nearly straight (the model's arm is 0.47 m)
const KICK = { T: 0.74, hit: 0.4, hold: 0.48, tilt: 0.32, height: 1.0, speed: 1, plane: 1.04 };      // plane: how far off the door's face he stands (to the middle of his body)
// The kick's clock: seconds → seconds of the clip [u, t, slope in, slope out]. The knee comes up and gathers, the leg whips out in a tenth of a second,
// stops dead on the door, bounces off it and comes down. Played evenly the boot floated to the door at 4 m/s and lingered there.
const KCLOCK = [[0, 0.28, 1, 1], [0.36, 0.72, 0.6, 0.6], [0.47, 0.9333, 3, 0.35], [0.55, 0.97, 0.5, 0.5], [0.72, 1.2, 1.5, 1.5], [1.2, 1.7667, 0.9, 0.9]];
const KHIT = 0.47, KOFF = 0.525, KBACK = 0.67, KLAND = 0.93, KEND = 1.2;
function kickClock(u) {
  let i = 0; while (i < KCLOCK.length - 2 && u >= KCLOCK[i + 1][0]) i++;
  const [a, ya, , ma] = KCLOCK[i], [b, yb, mb] = KCLOCK[i + 1], h = b - a, x = clamp((u - a) / h, 0, 1), x2 = x * x, x3 = x2 * x;
  return (2 * x3 - 3 * x2 + 1) * ya + (x3 - 2 * x2 + x) * h * ma + (3 * x2 - 2 * x3) * yb + (x3 - x2) * h * mb;
}
const TOSS = { T: 1.567, release: 0.4255, side: -1 };      // seconds; the moment the can leaves the hand (a fraction of it): as recorded (FToss, blender/people/free_clips.py)

const BOOT = [[-1, -0.08], [-1, 0.2], [0.0, 0.2]];      // heel, toe, top of the toe: height (−1 the sole) and how far ahead of the ankle (m)
let T = null; // template
/** A man's own walk in place of the rifle walk: { clip, stride (m a cycle), offset (left touch-down) }, measured once. */
function ownWalk(m) {
  const clip = m?.clip && ownClip(m.clip); if (!clip) return null; const C = (T.own ??= {});
  return (C[m.clip] ??= { clip, stride: m.speed * clip.duration, offset: tdPhase(T.scene, clip) });
}

// faces: morph targets for the one baked head (blender/officer_faces.py) — fuller, gaunt, older, a bigger nose, a square
// jaw… each man mixes a few of them by his name (humanize.js faceMix), so a squad of clones becomes five different men
function addFaces(root, F) {
  if (!F) return null;
  root.traverse((o) => {
    const M = o.isSkinnedMesh && F.meshes[o.name];
    if (!M || o.geometry.attributes.position.count !== M.count || o.geometry.morphAttributes.position) return;
    const idx = b64(M.idx, Uint32Array);
    o.geometry.morphAttributes.position = F.targets.map((k) => {
      const off = b64(M.offsets[k], Int16Array), a = new Float32Array(M.count * 3);
      for (let j = 0; j < idx.length; j++) for (let c = 0; c < 3; c++) a[idx[j] * 3 + c] = off[j * 3 + c] / 20000;
      return new THREE.BufferAttribute(a, 3);
    });
    o.geometry.morphTargetsRelative = true;
    o.updateMorphTargets();
  });
  return F.targets;
}
export function setTemplate(gltf, tex) {
  // one baked material for the whole officer (made in blender/hires.py from the hi-res sculpt)
  const mat = new THREE.MeshStandardMaterial({
    name: 'Officer', map: tex.color, normalMap: tex.normal, aoMap: tex.orm, aoMapIntensity: 0.75,
    roughnessMap: tex.orm, metalnessMap: tex.orm, roughness: 1, metalness: 1, envMapIntensity: 0.78, side: THREE.DoubleSide,
    normalScale: new THREE.Vector2(1.05, -1.05),   // glTF UVs (flipY off) + shader-derived tangents
  });
  const vt = visorDirt();
  const visor = new THREE.MeshStandardMaterial({
    name: 'Visor', color: 0xffffff, map: vt.map, transparent: true, opacity: 1, roughness: 0.88, metalness: 0,
    roughnessMap: vt.rough, depthWrite: false, envMapIntensity: 1.35,
  });
  registerMaterial('officer', mat, 'body'); registerMaterial('officer', visor, 'visor');
  if (tex.zA && tex.zB) registerZones(mat, tex.zA, tex.zB);   // masky zón (prilba, vesta…) pre ladenie v admine   // vzhľad ladí admin (src/tuning.js)
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.name === 'Officer') o.material = mat;
    else if (o.material.name === 'Visor') { o.material = visor; o.renderOrder = 2; }
  });
  const rifleNode = gltf.scene.getObjectByName('Rifle');
  rifleNode.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) registerMaterial('officer', m, m.name === 'Rifle_Metal' ? 'r_rm' : 'r_rw'); });
  rifleNode.removeFromParent();
  rifleNode.position.set(0, 0, 0); fitSling(rifleNode);
  // Walk and Run are Mixamo's rifle walk and run (blender/officer_clips.py; made by an animator, not generated), in place.
  // Ground speeds from that script's report; the cycle rate is speed / stride, so the planted foot stays put at any speed.
  // `offsets` put the left foot's touch-down at phase 0 in both, so a cross-fade never has the legs out of step.
  const mxW = gltf.animations.find((c) => c.name === 'Walk'), mxR = gltf.animations.find((c) => c.name === 'Run');
  const MX_WALK = 1.13, MX_RUN = 4.11;
  const ladder = {
    clips: [mxW, mxR], speeds: [CFG.walk, CFG.run], strides: [MX_WALK * mxW.duration, MX_RUN * mxR.duration],
    offsets: [tdPhase(gltf.scene, mxW), tdPhase(gltf.scene, mxR)], rest: ((passPhase(gltf.scene, mxW) - tdPhase(gltf.scene, mxW)) % 0.5 + 0.5) % 0.5, flight: ((flightPhase(gltf.scene, mxR) - tdPhase(gltf.scene, mxR)) % 0.5 + 0.5) % 0.5, walkSpeed: CFG.walk, runSpeed: CFG.run, minSpeed: MX_WALK * 0.5,
  };
  // Locomotion from the Mixamo Pro Rifle Pack (blender/clips_riflepack.json, an animator's 8-way set): walk, run and
  // sprint, and the crouched walk, each in eight directions (F, FR, R, BR, B, BL, L, FL — 45° apart clockwise, right
  // positive). The game blends the two directions either side of the way he really goes (no more swinging the hips
  // round over a forward-only clip to fake a strafe), and the speed tiers by his real speed. Native speeds = the clips'
  // root speed scaled to the officer (hips 0.935 of the Y Bot's, officer_clips.py's foot-slide report agrees); the cycle
  // rate is speed / stride, so the planted foot stays planted. `offsets` put the forward clip's left touch-down at phase 0
  // (gait.js plantPhase) and every other direction in step with it (alignPhase: the same lifts and plants at the same
  // phase), so neighbours and tiers blend in step and the leaps (which count from the same 0) still fit.
  const DIRS = ['F', 'FR', 'R', 'BR', 'B', 'BL', 'L', 'FL'];
  const set = (pre, native) => {
    const clips = DIRS.map((d) => gltf.animations.find((c) => c.name === `${pre}_${d}`));
    if (clips.some((c) => !c)) return null;
    const o0 = plantPhase(gltf.scene, clips[0]);       // the forward clip: its left touch-down; the others in step with it
    const stride = native * clips[0].duration;
    return { clips, native, offsets: clips.map((c, i) => (i ? (o0 + alignPhase(gltf.scene, clips[0], c)) % 1 : o0)), stride, strides: clips.map(() => stride) };
  };
  const loco = { walk: set('W', 1.74), run: set('R', 4.34), sprint: set('S', 6.51), crouch: set('C', 2.1) };   // (crouch: 1.84 by the clip's root, but its feet push off a longer step: 2.1 slips least, measured)
  // the walk's own ground speeds, measured off the planted foot (m a cycle): with one for all, side-steps skated
  if (loco.walk) loco.walk.strides = [1.74, 1.89, 1.83, 1.95, 1.77, 1.92, 1.76, 1.93].map((m) => m * loco.walk.clips[0].duration);
  if (loco.walk && loco.run && loco.sprint && loco.crouch) {
    // The pack's run (R_*) is a crouched combat shuffle: 2.2 m a cycle, so at the game's 4.8 m/s some 265 steps a minute,
    // the feet never leaving the ground by more than a hand. Running (Shift, never aiming, so he faces the way he runs)
    // ahead is the Mixamo rifle run again — upright, the heel kicked up behind, a real flight (2.74 m a cycle, ~210 a
    // minute); any other way the pack's sprint, played slower (3.25 m a cycle, ~180 a minute: long strides, not a shuffle).
    // Each direction keeps its own stride: the cycle rate follows the blend of them, so the planted foot stays planted.
    const S = loco.sprint;
    loco.run = { clips: [mxR, ...S.clips.slice(1)], native: CFG.run, offsets: [ladder.offsets[1], ...S.offsets.slice(1)],
      strides: [ladder.strides[1], ...S.strides.slice(1)], stride: ladder.strides[1] };
    const W0 = loco.walk.clips[0], o0 = loco.walk.offsets[0], R0 = loco.run.clips[0];
    loco.rest = ((passPhase(gltf.scene, W0) - o0) % 0.5 + 0.5) % 0.5;
    loco.flight = ((flightPhase(gltf.scene, R0) - loco.run.offsets[0]) % 0.5 + 0.5) % 0.5;
    loco.minSpeed = loco.walk.native * 0.5;
    ladder.loco = loco;
  }
  // the hop: crouch, spring, tuck, reach for the ground, absorb (gait.js makeJump) in place of the Kimodo clip's stride-leap
  const jump = makeJump(gltf.scene);
  if (jump) {
    gltf.animations = gltf.animations.filter((c) => c.name !== 'Jump').concat([jump]);
    Object.assign(ONESHOT.Jump, { start: 0, takeoff: jump.userData.takeoff, land: jump.userData.land, prep: 2.2 });
  }
  // the rig's upper-arm joints are 41 cm apart, a man's are 35–37: in uniform it read as shoulder padding (the guard looked
  // puffed up). Sleeves, hands and gear hang on the bone, so they come in with it; the clips carry its place, so theirs too.
  const IN = 0.87; gltf.scene.traverse((b) => { if (b.isBone && /(Left|Right)Arm$/.test(b.name)) b.position.multiplyScalar(IN); });
  for (const clip of gltf.animations) for (const tr of clip.tracks) if (/(Left|Right)Arm\.position$/.test(tr.name)) for (let i = 0; i < tr.values.length; i++) tr.values[i] *= IN;
  const animated = new Set();
  for (const clip of gltf.animations) for (const tr of clip.tracks) animated.add(tr.name.split('.')[0]);
  const head = OFFICER_EYES;
  const faces = addFaces(gltf.scene, tex.faces);
  T = { scene: gltf.scene, animations: gltf.animations, rifle: rifleNode, animated, ladder, mat, zones: tex.zA && tex.zB ? [tex.zA, tex.zB] : null, head, faces };
}

// Kicks: four Mixamo kicks (an animator's), retargeted onto this skeleton offline (world-space deltas from each rig's T-pose)
// and played in place; `meta` says which foot, when it lands, how high and how far out (models/kicks.json).
const KICKS = [];
export function addKicks(json) {
  for (const c of Object.values(json)) {
    if (c.name !== 'Kick_kicking') continue;      // a leap, a karate kick and one that threw him 43° back with the boot at his chest: no policeman in his kit opens a door like that
    const tracks = c.tracks.map((t) => (t.type === 'quaternion' ? new THREE.QuaternionKeyframeTrack(t.name, t.times, t.values) : new THREE.VectorKeyframeTrack(t.name, t.times, t.values)));
    T.animations.push(new THREE.AnimationClip(c.name, c.duration, tracks)); KICKS.push({ name: c.name, meta: c.meta });
  }
}

// polycarbonate visor, long in service: a faint grey haze, dried water spots, greasy wipe marks, dust caked along the
// bottom edge, hairline scratches. Colour+alpha in `map` (how much of the glass is dirty), roughness in `rough`.
// Canvas is drawn as seen: top of the visor at the top. One tile spans 20 cm (visor UVs are metres / 0.1).
function visorDirt() {
  const N = 1024;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return [c, c.getContext('2d')]; };
  const [cc, g] = mk(), [rc, r] = mk();
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = 'rgba(200,204,206,0.13)'; g.fillRect(0, 0, N, N);       // haze
  r.fillStyle = 'rgb(0,22,0)'; r.fillRect(0, 0, N, N);
  const blot = (x, y, rx, ry, rot, col, a, rg) => {
    for (const [ctx, c, al] of [[g, col, a], [r, '0,255,0', rg]]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1, ry / rx);
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, `rgba(${c},${al})`); gr.addColorStop(0.6, `rgba(${c},${al * 0.6})`); gr.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = gr; ctx.fillRect(-rx, -rx, 2 * rx, 2 * rx); ctx.restore();
    }
  };
  for (let i = 0; i < 26; i++)                                                      // greasy smears and wipe marks
    blot(rnd() * N, rnd() * N, 40 + rnd() * 130, 12 + rnd() * 50, rnd() * 3.14, '176,172,160', 0.12 + rnd() * 0.16, 0.5);
  g.lineCap = r.lineCap = 'round';
  for (let i = 0; i < 9; i++) {                                                     // wiper arcs (a sleeve dragged across)
    const cx = rnd() * N, cy = N * (0.9 + rnd() * 0.6), rad = N * (0.35 + rnd() * 0.4), a0 = -2.2 + rnd() * 0.6, a1 = a0 + 0.4 + rnd() * 0.7;
    for (const [ctx, st] of [[g, `rgba(190,186,176,${0.06 + rnd() * 0.08})`], [r, 'rgba(0,150,0,0.4)']]) {
      ctx.strokeStyle = st; ctx.lineWidth = 18 + rnd() * 40; ctx.beginPath(); ctx.arc(cx, cy, rad, a0, a1); ctx.stroke();
    }
  }
  for (let i = 0; i < 520; i++) {                                                   // dried water spots: pale rims
    const x = rnd() * N, y = rnd() * N, rad = 2 + rnd() ** 2 * 13;
    g.fillStyle = `rgba(210,208,200,${0.05 + rnd() * 0.08})`; g.beginPath(); g.arc(x, y, rad, 0, 6.283); g.fill();
    g.strokeStyle = `rgba(225,222,212,${0.22 + rnd() * 0.35})`; g.lineWidth = 0.8 + rnd() * 1.4; g.beginPath(); g.arc(x, y, rad, 0, 6.283); g.stroke();
    r.fillStyle = 'rgba(0,140,0,0.6)'; r.beginPath(); r.arc(x, y, rad + 1, 0, 6.283); r.fill();
  }
  const dust = g.createLinearGradient(0, N * 0.55, 0, N);                          // dust and mud caked along the bottom
  dust.addColorStop(0, 'rgba(150,138,116,0)'); dust.addColorStop(0.7, 'rgba(150,138,116,0.22)'); dust.addColorStop(1, 'rgba(120,108,88,0.5)');
  g.fillStyle = dust; g.fillRect(0, N * 0.55, N, N * 0.45);
  const rd = r.createLinearGradient(0, N * 0.6, 0, N); rd.addColorStop(0, 'rgba(0,230,0,0)'); rd.addColorStop(1, 'rgba(0,230,0,0.9)');
  r.fillStyle = rd; r.fillRect(0, N * 0.6, N, N * 0.4);
  for (let i = 0; i < 900; i++) {                                                   // grit specks, denser low down
    const x = rnd() * N, y = N * (1 - rnd() ** 1.8), rad = 0.6 + rnd() * 1.8;
    g.fillStyle = `rgba(70,60,46,${0.35 + rnd() * 0.5})`; g.beginPath(); g.arc(x, y, rad, 0, 6.283); g.fill();
  }
  for (let i = 0; i < 260; i++) {                                                   // hairline scratches
    const x = rnd() * N, y = rnd() * N, a = (rnd() - 0.5) * 0.9 + (i % 3 ? 0 : Math.PI / 2), l = 10 + rnd() * 110;
    const al = 0.2 + rnd() * 0.45;
    for (const [ctx, st, w] of [[g, `rgba(235,235,230,${al * 0.6})`, 0.8], [r, `rgba(0,${130 + rnd() * 120 | 0},0,${al})`, 1.6]]) {
      ctx.strokeStyle = st; ctx.lineWidth = w + rnd() * 0.8;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
  }
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(0.5, 0.5); t.offset.set(0, 0.27); t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(cc, true), rough: tex(rc, false) };
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _sha = new THREE.Vector3(), _shb = new THREE.Vector3(), _shc = new THREE.Vector3(), _shd = new THREE.Vector3(), _shq = new THREE.Quaternion();          // (shieldArms: knees against the shield)
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3();
const _m = new THREE.Matrix4(), ZERO = new THREE.Vector3();

function setBoneWorldQuat(bone, wq, w = 1) {
  bone.parent.getWorldQuaternion(_q3);
  _q3.invert().multiply(wq);
  if (w >= 1) bone.quaternion.copy(_q3); else bone.quaternion.slerp(_q3, w);
  bone.updateMatrixWorld(true);
}
function pointBone(bone, dir, w = 1, along = null) {     // Mixamo bones point along local +Y, but the shin's ankle lies 5.4° off it (along: the way to the next joint)
  bone.getWorldQuaternion(_q);
  if (along) _v.copy(along).normalize(); else _v.set(0, 1, 0);
  _v.applyQuaternion(_q);
  _q2.setFromUnitVectors(_v, dir).multiply(_q);
  setBoneWorldQuat(bone, _q2, w);
}
const _reachE = new THREE.Vector3(), _cw1 = new THREE.Vector3(), _cw2 = new THREE.Vector3(), _cw3 = new THREE.Vector3(), _cw4 = new THREE.Vector3(), _cw5 = new THREE.Vector3();
export function rotateBoneWorld(bone, axis, angle) {
  bone.getWorldQuaternion(_q);
  _q2.setFromAxisAngle(axis, angle).multiply(_q);
  setBoneWorldQuat(bone, _q2);
}
function boneYaw(bone) {                   // heading of a Mixamo bone's local +Z (the face, for the head), radians
  _v.set(0, 0, 1).applyQuaternion(bone.getWorldQuaternion(_q));
  return Math.atan2(_v.x, _v.z);
}
export function solveArm(upper, fore, lenA, lenB, target, pole) {
  const S = upper.getWorldPosition(_v2);
  const n = _v3.subVectors(target, S); let d = n.length(); n.divideScalar(d || 1);
  d = clamp(d, Math.abs(lenA - lenB) + 1e-3, lenA + lenB - 1e-3);
  const cosA = clamp((lenA * lenA + d * d - lenB * lenB) / (2 * lenA * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const m = _v4.subVectors(pole, S); m.addScaledVector(n, -m.dot(n)).normalize();
  const elbow = _v5.copy(S).addScaledVector(n, lenA * cosA).addScaledVector(m, lenA * sinA);
  const reach = new THREE.Vector3().copy(S).addScaledVector(n, d);
  pointBone(upper, elbow.sub(S).normalize(), 1, fore.position);
  const E = fore.getWorldPosition(new THREE.Vector3());
  const end = fore.userData.next ??= fore.children.find((c) => c.isBone && /Hand$|Foot$/.test(c.name)) ?? null;
  pointBone(fore, reach.sub(E).normalize(), 1, end?.position);
}
// Turn a hand so the fingers run along `fingerDir` and the palm faces `palmDir` (world). `palmLocal` = the hand's
// palm normal in its own frame (found from the finger curl), local +Y = toward the knuckles.
export function orientHand(bone, fingerDir, palmDir, palmLocal) {
  const a = new THREE.Vector3(0, 1, 0), b = palmLocal.clone().addScaledVector(a, -palmLocal.dot(a)).normalize(), c = new THREE.Vector3().crossVectors(a, b);
  const A = fingerDir.clone().normalize(), B = palmDir.clone().addScaledVector(A, -palmDir.dot(A)).normalize(), C = new THREE.Vector3().crossVectors(A, B);
  const Ml = new THREE.Matrix4().makeBasis(a, b, c), Mw = new THREE.Matrix4().makeBasis(A, B, C);
  setBoneWorldQuat(bone, new THREE.Quaternion().setFromRotationMatrix(Mw.multiply(Ml.transpose())));
  easeTwist(bone);
}
/* A palm turns over by the two bones of the forearm and by the shoulder, not at the wrist. Everything the hand is turned about the arm's line
   against the bind pose (palm down in the T-pose) is shared out between the sleeve and the wrist, and the upper arm rolls so that the elbow bends
   the way an elbow does (a straight arm: its quarter of the turn). It was all in the wrist (the support hand under a rifle by 124 degrees): the
   sleeve's end was wrung like a cloth. The hand, the elbow and the wrist stay exactly where they are. The sum is read from the side a hand can
   turn to (palm up through "thumb up", never the other way). userData.rest, .fwd: the bind pose, from the Officer's constructor. */
const TAU = Math.PI * 2, TWIST = { up: 0.24, wrist: 0.42, hinge: 0.6 };
const _eh = new THREE.Quaternion(), _ef = new THREE.Quaternion(), _et = new THREE.Quaternion(), _er = new THREE.Quaternion(), _ea = new THREE.Vector3(0, 1, 0), _ed = new THREE.Vector3();
const twistY = (b) => { _et.copy(b.quaternion); if (b.userData.rest) _et.premultiply(_er.copy(b.userData.rest).invert()); return 2 * Math.atan2(_et.y, _et.w); };
export function easeTwist(hand) {
  const fore = hand.parent, up = fore?.parent; if (!up?.isBone) return;
  // The same side of the half turn as a moment ago (at the border the sleeve spun right round in one frame), unless that is further than an arm goes.
  // A hand can be set twice in a frame (the rifle, then the tool that he really holds): each time has its own memory, good for the next frame only.
  const D = hand.userData, fr = D.frame ?? 0, slot = (D.twists ??= [])[D.call ?? 0] ??= {}, U = slot.fr !== undefined && slot.fr >= fr - 1 ? slot : Object.assign(slot, { tw: undefined, hg: undefined, over: 0 }); U.fr = fr; if (D.call !== undefined) D.call++;
  const mid = /Left/.test(hand.name) ? -0.85 : 0.85, sum = (old = U.tw) => {
    const t = mid + wrapAngle(twistY(hand) + twistY(fore) - mid), n = old === undefined ? t : t + TAU * Math.round((old - t) / TAU); return Math.abs(n - mid) < Math.PI + 0.7 ? n : t; };
  hand.getWorldQuaternion(_eh); fore.getWorldQuaternion(_ef);
  const all = sum(); if (U.tw !== undefined && Math.abs(all - U.tw) > Math.PI) U.over += U.tw - all > 0 ? TAU : -TAU; U.over = Math.abs(U.over) < 0.01 ? 0 : clamp(U.over, -TAU, TAU) * 0.8; U.tw = all;      // over the limit he turns back the other way, in a moment, not at once
  let roll = (all + U.over) * TWIST.up; const fwd = up.userData.fwd;
  if (fwd) {                                      // where the forearm goes, seen along the upper arm, against where an elbow lets it go
    _ed.set(0, 1, 0).applyQuaternion(fore.quaternion); const h = Math.hypot(_ed.x, _ed.z), k = smooth(clamp((h - 0.15) / 0.45, 0, 1));
    let g = wrapAngle(Math.atan2(_ed.x, _ed.z) - Math.atan2(fwd.x, fwd.z)); if (U.hg !== undefined) { const n = g + TAU * Math.round((U.hg - g) / TAU); if (Math.abs(n) < Math.PI + 0.7) g = n; } U.hg = g;
    if (k > 0) roll = lerp(roll, clamp(g, -1.7, 1.7) * TWIST.hinge, k);
  }
  up.quaternion.multiply(_et.setFromAxisAngle(_ea, roll)); up.updateMatrixWorld(true);
  setBoneWorldQuat(fore, _ef); setBoneWorldQuat(hand, _eh);
  fore.quaternion.multiply(_et.setFromAxisAngle(_ea, (sum(all) + U.over) * (1 - TWIST.wrist) - twistY(fore))); fore.updateMatrixWorld(true);
  setBoneWorldQuat(hand, _eh);
}
/** A man's two arms made ready for layHand() and softWrist(): in the bind pose. [{ side, up, fore, hand, palm (the palm's normal in the hand's own axes) }] */
export function readyArms(model) {
  model.updateMatrixWorld(true); const b = (n) => model.getObjectByName('mixamorig' + n), p = (n) => b(n).getWorldPosition(new THREE.Vector3()), out = [];
  for (const side of ['Left', 'Right']) {
    const up = b(side + 'Arm'), fore = b(side + 'ForeArm'), hand = b(side + 'Hand'); if (!up || !fore || !hand || !b(side + 'HandIndex1') || !b(side + 'HandPinky1') || !b(side + 'HandMiddle1') || !b(side + 'HandThumb2')) continue;
    for (const q of [up, fore, hand]) { q.userData.rest = q.quaternion.clone(); q.userData.fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q.getWorldQuaternion(new THREE.Quaternion()).invert()); }
    const h = p(side + 'Hand'), palm = new THREE.Vector3().crossVectors(p(side + 'HandMiddle1').sub(h), p(side + 'HandPinky1').sub(p(side + 'HandIndex1'))).normalize(); if (p(side + 'HandThumb2').sub(h).dot(palm) < 0) palm.negate();
    out.push({ side, up, fore, hand, palm: palm.applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert()) });
  }
  return out;
}
const _l0 = [0, 1, 2].map(() => new THREE.Quaternion()), _l1 = [0, 1, 2].map(() => new THREE.Quaternion());
/** The hand laid by k: the fingers mostly the way the forearm goes, bent toward `fingers`; the palm to `palm` (world). The turn is shared out over the whole arm. */
export function layHand(a, fingers, palm, k, bend = 0.45) {
  const B = [a.up, a.fore, a.hand]; B.forEach((b, i) => _l0[i].copy(b.quaternion)); a.hand.userData.call = undefined; if (k < 0.05) a.hand.userData.twists = null;
  const along = a.hand.getWorldPosition(new THREE.Vector3()).sub(a.fore.getWorldPosition(new THREE.Vector3())).normalize().multiplyScalar(1 - bend).addScaledVector(fingers, bend).normalize();
  orientHand(a.hand, along, palm, a.palm); if (k > 0.995) return;
  B.forEach((b, i) => { _l1[i].copy(b.quaternion); b.quaternion.slerpQuaternions(_l0[i], _l1[i], k); }); a.up.updateMatrixWorld(true);
}
/** What a clip turns a hand about its own arm is shared out over the whole arm (from `free` rad on, in full from 0.6 more). */
export function softTwist(a, free = 0.6) {
  const w = smooth(clamp((Math.abs(wrapAngle(twistY(a.hand))) - free) / 0.6, 0, 1)); if (w < 0.01) { a.hand.userData.twists = null; return; }
  const B = [a.up, a.fore, a.hand]; B.forEach((b, i) => _l0[i].copy(b.quaternion)); a.hand.userData.call = undefined; easeTwist(a.hand); if (w > 0.995) return;
  B.forEach((b, i) => { _l1[i].copy(b.quaternion); b.quaternion.slerpQuaternions(_l0[i], _l1[i], w); }); a.up.updateMatrixWorld(true);
}
/** A wrist gives some 50° and no more: what a clip bends it over that is taken back (`free` rad at once, the rest by a quarter). */
export function softWrist(a, free = 0.8, k = 1) {
  const y = _l0[0].copy(a.hand.userData.rest).invert().multiply(a.hand.quaternion), d = new THREE.Vector3(0, 1, 0).applyQuaternion(y), t = Math.acos(clamp(d.y, -1, 1)), over = t - free; if (over <= 0) return;
  const ax = new THREE.Vector3(d.z, 0, -d.x); if (ax.lengthSq() < 1e-8) return; ax.normalize();      // (the axis that carries y to d)
  a.hand.quaternion.copy(a.hand.userData.rest).multiply(_l1[0].setFromAxisAngle(ax, -over * 0.75 * k)).multiply(y); a.hand.updateMatrixWorld(true);
}
function lookQuat(out, dir, up = UP) { _m.lookAt(dir, ZERO, up); return out.setFromRotationMatrix(_m); }

const HOP_ARMS = [[-0.2, 0], [0, 0], [0.34, -0.62], [0.48, -0.3], [0.62, 0.85], [0.78, 0.7], [0.95, 0], [1.12, -0.32], [1.6, 0], [1.9, 0], [9, 0]];
const _eu = new THREE.Euler();
const LOOSE = { Index: [0.3, 0.46, 0.28], Middle: [0.38, 0.54, 0.32], Ring: [0.45, 0.6, 0.36], Pinky: [0.5, 0.62, 0.38], Thumb: [0.16, 0.3, 0.22] };
// hands clasped behind the back: the fingers of one round the other
const CLASP = { Index: [0.55, 0.75, 0.45], Middle: [0.7, 0.9, 0.55], Ring: [0.75, 0.95, 0.6], Pinky: [0.8, 1.0, 0.65], Thumb: [0.25, 0.35, 0.25] };
// round a handle or a baton
const BAR = { Index: [0.95, 1.2, 0.75], Middle: [1.05, 1.3, 0.8], Ring: [1.1, 1.3, 0.8], Pinky: [1.15, 1.3, 0.8], Thumb: [0, 0, 0] };
// round a bar the thumb goes along it on the other side and lies on the forefinger (found by search: it stood up beside the fist); the left hand is the right one's mirror
const ROUND = [-0.372, -0.213, -0.213];
const BAR_UNDER = { ...BAR, Thumb: [0.5, 0.7, 0.6] };      // (overhand: the thumb under the handle, not hanging below it)
// a card or a paper held between the thumb and the forefinger: those two meet, the others lie curled under it (o.pinch[side] 0…1)
const PINCH = { Index: [0.75, 0.85, 0.19], Middle: [0.9, 1.0, 0.55], Ring: [1.0, 1.1, 0.6], Pinky: [1.05, 1.15, 0.65], Thumb: [0.3, 0.35, 0.2] }, OPPOSE = new THREE.Euler(-0.32, 0.3, -0.3);      // (the thumb turned across to meet the forefinger, a card's thickness between the pads)
const GRIP = {
  Right: { Index: [0.3, 0.45, 0.35], Middle: [1.15, 1.25, 0.8], Ring: [1.15, 1.25, 0.8], Pinky: [1.1, 1.2, 0.8], Thumb: [0.35, 0.45, 0.3] },
  Left: { Index: [0.75, 0.9, 0.55], Middle: [0.85, 1.0, 0.6], Ring: [0.9, 1.0, 0.6], Pinky: [0.9, 1.0, 0.6], Thumb: [0.45, 0.25, 0.15] },
};

// One-shot clips (Kimodo, retargeted by blender/officer_clips.py — numbers from its report). Step*/Climb* were
// generated ending with both feet on top of a step (end-effector constraint), Hop on level ground: rise = where the
// soles end up, fwd = how far forward the hips go; the game stretches the nearest one to the real ledge.
// hand = [in, on, off, out] fractions of the clip: the left hand reaches for the ledge, rests on it, lets go.
// Jump: only its airborne pose (take-off … landing, seconds), held while he falls off an edge.
export const ONESHOT = {
  Step25: { rise: 0.26, fwd: 0.6 },
  // edge: how far ahead of his start the clip's step lands on the top (its leading ankle comes down 5 cm past the
  // edge; measured in the game). Without it the hips were stretched to the real ledge but the foot was not: at a
  // ledge further off than the clip's own, the foot "stood" in the air in front of the face the whole climb.
  Step45: { rise: 0.52, fwd: 0.65, edge: 0.45, hand: [0.05, 0.22, 0.5, 0.7] },
  Step70: { rise: 0.72, fwd: 0.67, edge: 0.24, hand: [0.05, 0.22, 0.55, 0.75] },
  Climb100: { rise: 1.07, fwd: 0.78, edge: 0.22, hand: [0.04, 0.2, 0.6, 0.78] },
  // NVIDIA ARDY with keyframes (kimodo/ardy_climb.py): the edge `edge` m ahead of his start; he plants the left hand,
  // jumps, puts the knee on the top and stands up (the old Kimodo clip put a foot through the box and floated up)
  // (rise/fwd/edge as the retargeted clip has them: the officer is ~8 % bigger than the SOMA body, the BVH's 1.4 m box is
  // 1.51 m for him — with 1.4 here the game never stretched it down and he ended standing 11 cm above the top)
  // swing: the legs' own way onto the top. The right: The clip pulls that ankle right through the hip joint (1–4 cm from it, k 0.37–0.58),
  // where the leg IK has no direction to go by: the knee turned over by 110° in one frame. Here the boot trails behind the
  // face with the knee out to the side, comes over the edge and is set down where the clip then stands on it. The left (its
  // knee went through the edge of the box, the shin hanging outside) is drawn up behind the face and over after it.
  // [k, ankle: ahead of the edge, above the top, to his left; knee from the hip: ahead, up, to his left] (m)
  Climb140: { rise: 1.51, fwd: 0.92, edge: 0.43, hand: [0.06, 0.18, 0.43, 0.6], swing: [{ leg: 0, in: [0.45, 0.51], out: [0.61, 0.68], keys: [
    [0.45, -0.1, -0.74, 0.06, 0.06, -0.42, 0.04],
    [0.48, -0.14, -0.56, 0.08, 0.1, -0.34, 0.2],
    [0.51, -0.21, -0.3, 0.11, 0.16, -0.18, 0.33],
    [0.54, -0.22, -0.02, 0.15, 0.24, -0.02, 0.36],
    [0.57, -0.1, 0.19, 0.19, 0.31, 0.08, 0.29],
    [0.6, 0.1, 0.27, 0.21, 0.36, 0.08, 0.2],
    [0.64, 0.33, 0.28, 0.2, 0.36, 0.1, 0.12],
    [0.7, 0.48, 0.27, 0.26, 0.35, 0.05, 0.12],
  ] }, { leg: 1, in: [0.29, 0.36], out: [0.62, 0.69], keys: [
    [0.29, -0.36, -0.89, -0.31, 0.1, -0.36, -0.22],
    [0.34, -0.34, -0.55, -0.29, 0.2, -0.22, -0.34],
    [0.39, -0.31, -0.22, -0.28, 0.24, -0.05, -0.42],
    [0.43, -0.24, 0.02, -0.27, 0.26, 0.08, -0.42],
    [0.47, -0.11, 0.2, -0.25, 0.3, 0.14, -0.37],
    [0.51, 0.04, 0.235, -0.2, 0.36, 0.12, -0.28],
    [0.55, 0.12, 0.16, -0.14, 0.4, 0.06, -0.2],
    [0.58, 0.14, 0.133, -0.1, 0.41, 0, -0.16],
    [0.7, 0.14, 0.133, -0.09, 0.3, -0.3, -0.13],
  ] }] },
  Hop: { rise: 0, fwd: 1.82, speed: 1.25 },        // NVIDIA ARDY: crouch, leap, landing (kimodo/out/ardy_jump_01.bvh)
  Jump: { start: 0.27, takeoff: 0.6, land: 1.0, prep: 1.6 },
  // The running leap, one clip per quarter of the stride Space is pressed in (kimodo/flows/run_leap.json → kimodo/mb_flow.py,
  // tools/motionlab.html): each starts in the Mixamo run's own pose at that gait `phase` (0.1 s in), NVIDIA MotionBricks
  // runs on into the take-off of the NVIDIA ARDY leap off whichever foot comes down next in time (A, B: the left; C, D:
  // the leap mirrored, off the right), ARDY's flight and landing, then MotionBricks back into the run, which takes over
  // at `ltd` in step (gait phase `ltdPhase`). Before: one ARDY clip faded in over 0.08 s at any phase — the feet out of
  // step (two left plants in a row). Seconds from the flow's report; speed = the run's 4.11 m/s.
  LeapA: { start: 0.1, takeoff: 0.9, land: 1.333, ltd: 2.05, speed: 4.11, phase: 0, ltdPhase: 0.775 },
  LeapB: { start: 0.1, takeoff: 0.767, land: 1.2, ltd: 1.917, speed: 4.11, phase: 0.25, ltdPhase: 0.775 },
  LeapC: { start: 0.1, takeoff: 0.9, land: 1.333, ltd: 2.05, speed: 4.11, phase: 0.5, ltdPhase: 0.275 },
  LeapD: { start: 0.1, takeoff: 0.767, land: 1.2, ltd: 1.917, speed: 4.11, phase: 0.75, ltdPhase: 0.275 },
  // The same from a walk (kimodo/flows/walk_leap.json): the Mixamo walk, MotionBricks steps onto the take-off foot,
  // NVIDIA ARDY's standing jump (kimodo/out/ardy_jump_01.bvh) from the moment he stands on it (A, D: off the left, the
  // jump mirrored; B, C: off the right), MotionBricks walks on out of the landing; the walk takes over at `ltd` (the
  // clip's walk frames). Before: the walk stopped dead and a jump from standing faded in. A lower hop than the run's.
  WLeapA: { start: 0.1, takeoff: 0.833, land: 1.167, ltd: 2.0, speed: 1.13, phase: 0, ltdPhase: 0.436, gait: 0, jumpV: 3 },
  WLeapB: { start: 0.1, takeoff: 0.833, land: 1.167, ltd: 2.0, speed: 1.13, phase: 0.25, ltdPhase: 0.936, gait: 0, jumpV: 3 },
  WLeapC: { start: 0.1, takeoff: 0.833, land: 1.167, ltd: 2.0, speed: 1.13, phase: 0.5, ltdPhase: 0.936, gait: 0, jumpV: 3 },
  WLeapD: { start: 0.1, takeoff: 0.833, land: 1.167, ltd: 2.0, speed: 1.13, phase: 0.75, ltdPhase: 0.436, gait: 0, jumpV: 3 },
};
// a smooth curve through rows of [k, v1, v2…] at k (cubic, tangents from the neighbours)
export function keysAt(keys, k, out) {
  const n = keys.length - 1;
  let i = 0; while (i < n - 1 && k > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], p = keys[Math.max(0, i - 1)], q = keys[Math.min(n, i + 2)], h = b[0] - a[0];
  const t = clamp((k - a[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
  for (let j = 1; j < a.length; j++) {
    const ma = (b[j] - p[j]) / (b[0] - p[0]) * h, mb = (q[j] - a[j]) / (q[0] - a[0]) * h;
    out[j - 1] = (2 * t3 - 3 * t2 + 1) * a[j] + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * b[j] + (t3 - t2) * mb;
  }
  return out;
}
const _sw = [];
const _m3 = new THREE.Matrix3(), _m3i = new THREE.Matrix3();
const SMALL_GEAR = /Visor|Mustache|Eyes|Teeth|Patch|Stripe|Tape|Badge|Goggles|Lens|Pouch|Holster|Buckle|_knit$|_button$|_brass$/i;

const SIG_T = 1.75;      // how long a hand signal takes (s): up in 0.4, held, down (0.76 whipped the arm up at 1800 degrees a second)
/** A blow with the baton, t = 0…1: [how far it is wound up, how far it is through]. It lands at `hit`: a good third of a second to wind up, a tenth of a second down, and back slowly. */
export const BLOW = { T: 0.95, hit: 0.5 };
export function blow(t) {
  if (!(t > 0) || t >= 1) return [0, 0]; const e = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); }, d = clamp((t - 0.36) / 0.18, 0, 1), go = d * d * (2 - d);
  return [e(t / 0.36) * (1 - go), go * (1 - e((t - 0.58) / 0.42))];
}
/** crowd.js: how high the man lying at x, z is there (−1e9: nobody) */
export const lying = { at: null };
/** Where a bullet ends (the hit of a raycast, or null) and the glass it goes through on the way, which does not stop it: car windows (`through`) and the windows
 *  of buildings (`panes`: [{ pane, distance, point }], panes.js). stop: how far it flies when it disappears in a window with no room built behind it. */
export function bulletPath(from, dir, far = CFG.range) {
  const ray = new THREE.Raycaster(from, dir, 0.02, far), through = [], sashes = hooks.sashes(); let hit = null, stop = far; for (const l of [5, SOLID_LAYER, THIN_LAYER]) ray.layers.enable(l);      // (5: the glass and lamps of vehicles, vehicle_damage.js HIT_LAYER)
  const hits = ray.intersectObjects(bulletTargets, false);
  for (const h of hits) {
    const { part, veh } = h.object.userData, g = veh?.glassAt(h);
    if (g) { if (!through.some((q) => q.pane === g)) { h.pane = g; h.object = g.mesh; through.push(h); } continue; }
    if (part?.glass.includes(h.object) || (!part && !veh && inSash(sashes, h.point, dir))) continue;      // (the wall's collider covers the openings of the windows)
    hit = h; break;
  }
  // the glass of upper storeys sits back in a wall whose collider is a plain box: what struck the box inside the opening went in through the window
  const panes = panesOn(from, dir, hit ? hit.distance : far, sashes.filter((q) => !q.gone));
  for (const w of panesOn(from, dir, hit ? hit.distance + 1.6 : far)) {
    const box = hit && w.distance > hit.distance - 0.05; if (box && (hit.object.userData.veh || hit.object.userData.part || !entered(w.pane, hit.point))) continue;
    // (the bars of that window sit in the opening too, behind the face of the plain box)
    const bar = box && hits.find((h) => h.distance > hit.distance && h.distance < w.distance + 0.5 && h.object.layers.mask >> THIN_LAYER & 1);
    if (bar) { if (!w.pane.gone && w.distance < bar.distance) panes.push(w); hit = bar; stop = bar.distance; break; }
    if (!w.pane.gone) panes.push(w); if (box || w.pane.flat) { stop = w.distance + 0.2; hit = null; break; }
  }
  return { hit, through, panes: panes.filter((w) => w.distance < stop), stop };
}
export class Officer {
  constructor({ name, variant = 'lead', pos = new THREE.Vector3(), yaw = Math.PI }) {
    this.name = name;
    this.model = cloneSkinned(T.scene);
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.isSkinnedMesh && !SMALL_GEAR.test(o.name) && !SMALL_GEAR.test(o.material?.name || '');
      o.receiveShadow = true;
      o.frustumCulled = false;
    });
    if (variant === 'partner') {
      const st = this.model.getObjectByName('Mustache'); if (st) st.visible = false;
    }
    // his own skin, stubble, flush, dust and wear (src/humanize.js) on his own copy of the baked material
    this.person = personFor(name, 'officer'); this.headRest = T.head;
    const own = T.mat.clone();
    if (T.zones) registerZones(own, T.zones[0], T.zones[1]);
    registerMaterial('officer', own, 'body');
    humanize(own, this.person, T.head);
    this.model.traverse((o) => { if (o.isMesh && o.material === T.mat) o.material = own; });
    this.mat = own;
    // the moustache: his own hair colour, matte strands; about every other man has one (the player keeps his)
    const st = this.model.getObjectByName('Mustache');
    if (st) {
      st.material = humanizeHair(new THREE.MeshStandardMaterial({ name: 'Mustache', color: new THREE.Color().setRGB(...this.person.hair), roughness: 0.9, metalness: 0, vertexColors: true, side: THREE.DoubleSide }), { seed: this.person.seed });
      st.geometry = hairyMoustache(st.geometry);
      if (variant !== 'partner' && name !== 'SOKOL-1') st.visible = this.person.mustache;
    }
    this.face = faceMix(name, T.faces);
    if (this.face) this.model.traverse((o) => { if (o.morphTargetInfluences) o.morphTargetInfluences.splice(0, this.face.length, ...this.face); });
    this.visual = new THREE.Group(); this.visual.rotation.y = Math.PI; // the asset faces -Z; the game uses +Z as forward
    this.visual.add(this.model);
    this.root = new THREE.Group(); this.root.add(this.visual); scene.add(this.root);

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const clip of T.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    this.ladder = T.ladder;
    this.gaits = T.ladder.clips.map((c) => this.actions[c.name]);
    for (const n of ['Idle', ...this.gaits.map((a) => a.getClip().name)]) { const a = this.actions[n]; a.enabled = true; a.setEffectiveTimeScale(1); a.setEffectiveWeight(n === 'Idle' ? 1 : 0); a.play(); a.time = Math.random() * a.getClip().duration; }
    this.gaitPhase = Math.random();
    this.manner = mannerOf(name); this.size = 1;      // the two men the story follows move like themselves (two_men.js)
    const ow = ownWalk(this.manner); if (ow) { const a = this.mixer.clipAction(ow.clip); a.enabled = true; a.setEffectiveTimeScale(0); a.setEffectiveWeight(0); a.play(); this.walkOwn = { ...ow, a }; }
    // the Pro Rifle Pack's 8-way walk / run / sprint / crouched walk and the crouched idles: all running, weighted in animate()
    this.loco = null; this.crouch = false; this.crouchK = 0;
    if (T.ladder.loco) {
      const L = T.ladder.loco;
      this.loco = ['walk', 'run', 'sprint', 'crouch'].map((k) => ({ ...L[k], acts: L[k].clips.map((c) => this.actions[c.name]) }));
      for (const g of this.loco) for (const a of g.acts) { a.enabled = true; a.setEffectiveTimeScale(0); a.setEffectiveWeight(0); a.play(); }
      for (const n of ['CIdle', 'CIdleAim']) { const a = this.actions[n]; if (a) { a.enabled = true; a.setEffectiveTimeScale(1); a.setEffectiveWeight(0); a.play(); a.time = Math.random() * a.getClip().duration; } }
      for (const a of this.gaits) a.setEffectiveWeight(0);
    }
    this.locoF = 1; this.locoR = 0;
    // hips translation of each one-shot clip, read straight from its track (the mixer's output is the blend)
    this.hipsTrack = {};
    for (const n of Object.keys(ONESHOT)) {
      const a = this.actions[n]; if (!a) continue;
      a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true;
      const tr = a.getClip().tracks.find((t) => /Hips\.position$/.test(t.name));
      if (tr) this.hipsTrack[n] = { it: tr.createInterpolant(), v0: tr.values.slice(0, 3) };
    }
    this.move = null; this.airT = 0;
    for (const k of KICKS) { const a = this.actions[k.name]; if (a) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; a.enabled = true; a.setEffectiveWeight(0); a.setEffectiveTimeScale(0); } }

    const b = (n) => this.model.getObjectByName('mixamorig' + n) || this.model.getObjectByName('mixamorig:' + n);
    this.b = b;
    this.rig = {
      hips: b('Hips'), spine: [b('Spine'), b('Spine1'), b('Spine2')], neck: b('Neck'), head: b('Head'),
      rArm: b('RightArm'), rFore: b('RightForeArm'), rHand: b('RightHand'),
      lArm: b('LeftArm'), lFore: b('LeftForeArm'), lHand: b('LeftHand'),
    };
    this.root.updateMatrixWorld(true);
    for (const n of ['LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand']) { const bn = b(n); bn.userData.rest = bn.quaternion.clone(); bn.userData.fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(bn.getWorldQuaternion(new THREE.Quaternion()).invert()); }      // for easeTwist
    for (const n of ['LeftFoot', 'RightFoot']) b(n).userData.flat = b(n).getWorldQuaternion(new THREE.Quaternion());      // flat on the ground, facing the way he does (arrival_exit.js)
    this.measure();
    this.calibrateFingers();
    this.visY = pos.y;

    this.rifle = new THREE.Group();
    const gun = T.rifle.clone();
    gun.traverse((o) => { if (o.isMesh) { o.castShadow = !/Sight|Strap|Sling|Bolt|Pin/i.test(o.name); o.receiveShadow = true; } });
    this.rifle.add(gun);
    this.rifle.scale.setScalar(0.9);     // ≈ 0.94 m overall, a real vz. 58 is 0.85 m (at 1.12 the arms could not reach)
    scene.add(this.rifle);
    this.flash = makeFlash().flash;

    this.pos = pos.clone(); this.vel = new THREE.Vector3(); this.yaw = yaw; this.onGround = true;
    this.hipsDrop = 0; this.aim = 0; this.aimPoint = new THREE.Vector3(0, 1.3, 0); this.aimDir = new THREE.Vector3(0, 0, -1);
    this.recoil = 0; this.reload = 0; this.ammo = CFG.mag; this.cooldown = 0; this.lastShot = -9;
    this.sprinting = false; this.stepPhase = 0; this.onStep = null; this.lookYaw = 0;
  }

  /** How far his back is bent between the pelvis and the neck (rad, + forward, − the chest out), along the axis to his left. */
  backBend(axis) {
    const S = this.rig.spine, p = (b) => b.getWorldPosition(new THREE.Vector3()), a = p(S[1]).sub(p(this.rig.hips)), b = p(this.rig.neck ?? this.rig.head).sub(p(S[2])); a.addScaledVector(axis, -a.dot(axis)).normalize(); b.addScaledVector(axis, -b.dot(axis)).normalize();
    return Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(axis), a.dot(b));
  }
  /** The clips with a rifle round his back like an old man's: what is over a natural bend goes out of the chest, a third of it into the hips (he leans in rather
      than hunches), and the head looks where it did. Not down on a knee, in a jump, a kick or a throw. */
  straighten(axis, dt) {
    if (this.bend0 === undefined || this.hopping || this.kicking() || this.tossPose()) { this.unbend = damp(this.unbend || 0, 0, 10, dt); if (this.unbend < 0.005) return; }
    else { const over = Math.max(0, this.backBend(axis) - this.bend0 - 0.2) * 0.75 * (1 - clamp(this.kneelK || 0, 0, 1)); this.unbend = damp(this.unbend ?? over, Math.min(over, 0.45), 9, dt); }
    const x = this.unbend; if (x < 0.005) return; const S = this.rig.spine, neck = this.rig.neck ?? this.rig.head; rotateBoneWorld(S[0], axis, x * 0.3); rotateBoneWorld(S[1], axis, -x * 0.45); rotateBoneWorld(S[2], axis, -x * 0.55); rotateBoneWorld(neck, axis, x * 0.7); this.root.updateMatrixWorld(true);
  }
  /** Bone lengths, the ankle over the sole, the hips' height: in the bind pose, again after his size changes. */
  measure() {
    this.root.updateMatrixWorld(true); this.bend0 = this.backBend(new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion())));
    const b = this.b, p = (o) => o.getWorldPosition(new THREE.Vector3()), r = this.rig;
    r.rA = p(r.rArm).distanceTo(p(r.rFore)); r.rB = p(r.rFore).distanceTo(p(r.rHand));
    r.lA = p(r.lArm).distanceTo(p(r.lFore)); r.lB = p(r.lFore).distanceTo(p(r.lHand));
    this.handLen = { Right: p(r.rHand).distanceTo(p(b('RightHandMiddle1'))), Left: p(r.lHand).distanceTo(p(b('LeftHandMiddle1'))) };
    // legs for the foot IK: bone lengths and the ankle's height above the sole (bind pose = standing on y = 0)
    this.legs = ['Left', 'Right'].map((side) => {
      const up = b(side + 'UpLeg'), knee = b(side + 'Leg'), foot = b(side + 'Foot'), toe = b(side + 'ToeBase');
      return { up, knee, foot, toe, A: p(up).distanceTo(p(knee)), B: p(knee).distanceTo(p(foot)), lift: 0, q0: this.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(foot.getWorldQuaternion(new THREE.Quaternion())) };      // (q0: the foot flat on the ground, against his heading)
    });
    this.ankleH = Math.min(...this.legs.map((l) => p(l.foot).y)) - this.root.position.y;
    this.hipsH = p(r.hips).y - this.root.position.y;     // standing hips height: how far a crouch has lowered him
  }

  /** His height against the shared body (squad_gear.js dress(), still in the bind pose). */
  setSize(k) { if (k === this.size) return; this.size = k; this.visual.scale.setScalar(k); this.root.updateMatrixWorld(true); this.measure(); }

  /** Toggle shadow casting for AI officers: only the LOD body silhouette (and opaque shield) casts shadows; small gear/rifle/baton stay off. */
  setShadow(on) {
    const want = !!on;
    const det = this.detail ?? -1;
    if (this._shOn === want && this._shDet === det) return;
    this._shOn = want; this._shDet = det;
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = want && o.isSkinnedMesh && !SMALL_GEAR.test(o.name) && !SMALL_GEAR.test(o.material?.name || '');
    });
    if (this.rifle) this.rifle.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    if (this.shield) this.shield.traverse((o) => { if (o.isMesh) o.castShadow = want && !o.material?.transparent; });
    if (this.baton) this.baton.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  }

  // Find, per finger chain, which local axis curls the finger toward the palm (T-pose palms face down).
  calibrateFingers() {
    this.fingers = [];
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
    for (const side of ['Right', 'Left']) for (const f of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) {
      const bones = [1, 2, 3].map((i) => this.b(`${side}Hand${f}${i}`)).filter(Boolean);
      if (bones.length < 2) continue;
      const tip = bones[bones.length - 1];
      let best = null, bestScore = -1e9;
      for (const ax of [X, X.clone().negate(), Z, Z.clone().negate()]) {
        const q0 = bones[0].quaternion.clone();
        const before = tip.getWorldPosition(new THREE.Vector3());
        bones[0].quaternion.multiply(_q.setFromAxisAngle(ax, 0.5)); bones[0].updateMatrixWorld(true);
        const after = tip.getWorldPosition(new THREE.Vector3());
        bones[0].quaternion.copy(q0); bones[0].updateMatrixWorld(true);
        const score = -(after.y - before.y);
        if (score > bestScore) { bestScore = score; best = ax.clone(); }
      }
      if (f === 'Middle') {        // palm normal in the hand's frame = the way the middle finger curls
        const q0 = bones[0].quaternion.clone(), before = tip.getWorldPosition(new THREE.Vector3());
        bones[0].quaternion.multiply(_q.setFromAxisAngle(best, 0.6)); bones[0].updateMatrixWorld(true);
        const d = tip.getWorldPosition(new THREE.Vector3()).sub(before);
        bones[0].quaternion.copy(q0); bones[0].updateMatrixWorld(true);
        const hand = this.b(`${side}Hand`);
        this.palm = this.palm || {};
        this.palm[side] = d.applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
      }
      this.fingers.push({ side, f, bones, axis: best, rest: bones.map((bn) => bn.quaternion.clone()), animated: bones.map((bn) => T.animated.has(bn.name)) });
    }
  }
  grip(leftAmount = 1, rightAmount = 1) {
    for (const ch of this.fingers) {
      const amt = ch.side === 'Right' ? rightAmount : leftAmount;
      const curls = GRIP[ch.side][ch.f];
      ch.bones.forEach((bn, i) => {
        if (!ch.animated[i]) bn.quaternion.copy(ch.rest[i]);
        bn.quaternion.multiply(_q.setFromAxisAngle(ch.axis, curls[i] * amt));
      });
    }
  }

  headPosition(out) { return this.rig.head.getWorldPosition(out); }

  /* ───────────── locomotion blend ───────────── */
  /* ───────────── one-shot moves: climb onto a ledge, hop ───────────── */
  // a ledge from world.findLedge: turn to it, put the left hand on the edge, step up. The body follows the clip; the
  // root glides from the feet's start to the landing point so the camera rises with him.
  startClimb(L, only) {
    // the clip made for the nearest height (Kimodo, feet constrained onto a step of that height), stretched the rest
    let name = only, best = 1e9;
    if (!name) for (const [n, M] of Object.entries(ONESHOT)) {
      if (!(M.rise > 0) || !this.actions[n] || !this.hipsTrack[n]) continue;
      const e = Math.abs(Math.log(L.h / M.rise));
      if (e < best) { best = e; name = n; }
    }
    const a = name && this.actions[name]; if (!a || !this.hipsTrack[name]) return false;
    const M = ONESHOT[name];
    this.yaw = Math.atan2(L.dir.x, L.dir.z);
    // he ends where the clip ends (stretching it forward would slide the planted foot): as far as the clip carries
    // him, at least a foot's length past the edge
    // (a clip made for an edge at a known distance ends that far past the real edge)
    const from = this.pos.clone(), dist = M.edge ? L.edge + M.fwd - M.edge : Math.max(M.fwd, (L.edge || 0) + 0.3);
    const to = from.clone().addScaledVector(L.dir, dist); to.y = L.land.y;
    const D = Math.hypot(to.x - from.x, to.z - from.z);
    // coming in at a run the clip's opening (standing square in front of the ledge, then reaching) is skipped: he
    // carries on into the reach — up to 0.22 s of it at a full run — and the whole climb goes a little quicker
    const hs = Math.hypot(this.vel.x, this.vel.z), runIn = M.rise > 0.2 ? clamp((hs - 1) / 3.5, 0, 1) : 0;
    const dur = a.getClip().duration / (M.speed || 1) / (1 + 0.1 * runIn);
    this.stopMoves();
    this.move = { name, M, t: 0.22 * runIn, dur, from, to, H: to.y - from.y, D, F: L.dir.clone(), L, w: 0, inS: hs, done: false, rootOff: new THREE.Vector3(), lock: true, v0: Math.max(0, this.vel.x * L.dir.x + this.vel.z * L.dir.z), dv: this.vel.clone().setY(0), run: new THREE.Vector3(), at: 0 };
    a.reset(); a.enabled = true; a.setEffectiveTimeScale(0); a.setEffectiveWeight(0); a.play();
    this.vel.set(0, 0, 0);
    return true;
  }
  // a hop: crouch, take off (main.js gives the velocity when `jumpNow` is set), hold the airborne pose while the
  // physics flies, absorb the landing. Also used, from the air phase, when he steps off an edge.
  startJump(fromAir = false) {
    const a = this.actions.Jump; if (!a || !this.hipsTrack.Jump) return false;
    const M = ONESHOT.Jump;
    this.stopMoves();
    this.move = { name: 'Jump', M, t: fromAir ? M.takeoff : M.start, phase: fromAir ? 'air' : 'prep', w: fromAir ? 0 : 0.0, done: false, jump: true, rootOff: new THREE.Vector3(), F: new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)) };
    a.reset(); a.enabled = true; a.setEffectiveTimeScale(0); a.setEffectiveWeight(0); a.play();
    return true;
  }
  // a leap from a run (Space at speed): he doesn't stop — the clip for this quarter of his stride starts in the pose his
  // run is in (the rest of the quarter skipped), runs on into the take-off, the physics flies (main.js gives the velocity
  // when `jumpNow` is set), the clip's landing runs back into the gait in step.
  startLeap(walk = false) {
    const ph = ((this.gaitPhase % 1) + 1) % 1;
    const name = (walk ? 'WLeap' : 'Leap') + 'ABCD'[Math.floor(ph * 4) % 4];
    const a = this.actions[name]; if (!a || !this.hipsTrack[name]) return false;
    const M = ONESHOT[name], hs = Math.hypot(this.vel.x, this.vel.z);
    const runDur = T.ladder ? T.ladder.clips[M.gait ?? 1].duration : 0.667;
    this.stopMoves();
    this.move = { name, M, t: M.start + (((ph - M.phase) % 1) + 1) % 1 * runDur, phase: 'prep', w: 0, done: false, jump: true, leap: true, ts: clamp(hs / M.speed, 0.9, 1.5), rootOff: new THREE.Vector3(), F: new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)) };
    a.reset(); a.enabled = true; a.setEffectiveTimeScale(0); a.setEffectiveWeight(0); a.play();
    return true;
  }
  stopMoves() {                // never two one-shot clips blending (a move cut short leaves its weight behind)
    for (const l of this.legs || []) l.lockP = null;
    for (const n of Object.keys(ONESHOT)) this.actions[n]?.stop();
  }
  tickMove(dt) {
    const m = this.move; if (!m) return 0;
    const a = this.actions[m.name], len = a.getClip().duration;
    if (m.jump) {
      const M = m.M;
      if (m.phase === 'prep') {
        m.t += dt * (m.leap ? m.ts : M.prep);
        if (m.leap && !this.onGround) { m.phase = 'air'; this.leaping = true; }       // ran off an edge meanwhile
        else if (m.t >= M.takeoff) { m.t = M.takeoff; m.phase = 'air'; this.jumpNow = true; if (m.leap) this.leaping = true; }
      } else if (m.phase === 'air') {
        if (this.onGround && !this.jumpNow) { m.phase = 'land'; m.t += dt * (m.leap ? m.ts : 1.5); }      // (straight on: he hung in the air pose one frame and then skipped the rest of it)
        else { const v0 = M.jumpV ?? CFG.jumpV; m.t = M.takeoff + (M.land - M.takeoff) * clamp((v0 - this.vel.y) / (2 * v0), 0, 0.97); }
      } else {
        m.t += dt * (m.leap ? m.ts : 1.5) + Math.max(0, M.land - m.t - 0.03) * (1 - Math.exp(-14 * dt));      // (landing early, on something higher, the clip hurries to its landing)
        if (m.t >= (m.leap ? M.ltd : len - 0.02) && !m.done) {
          m.done = true;
          // hand over to the run in step: the clip is at gait phase ltdPhase there (0 = left touch-down)
          if (m.leap && T.ladder) this.gaitPhase = (((M.ltdPhase ?? 0) + (m.t - M.ltd) / m.ts * Math.max(Math.hypot(this.vel.x, this.vel.z), 1) / T.ladder.strides[M.gait ?? 1]) % 1 + 1) % 1;
        }
      }
      a.time = Math.min(m.t, len - 1e-3);
      m.w = m.done ? m.w - dt / (m.leap ? 0.14 : 0.18) : Math.min(1, m.w + dt / (m.leap ? 0.08 : 0.1));
    } else {
      m.t += dt;
      const k = clamp(m.t / m.dur, 0, 1);
      a.time = k * (len - 1e-3);
      if (!m.done) {
        // the root (camera, physics) glides up and over in step with the body
        m.rootOff.set(m.to.x - m.from.x, 0, m.to.z - m.from.z).multiplyScalar(smooth(clamp((k - 0.15) / 0.75, 0, 1)));
        m.rootOff.y = m.H * smooth(clamp((k - 0.1) / 0.6, 0, 1));
        if (m.v0 > 0.3) {      // his speed runs out over the first tenths of a second (from a full run he stood still in one frame), as far as there is room before the edge
          m.at += dt; const T0 = clamp(((m.L.edge ?? 0.6) - 0.3) * Math.E / m.v0, 0.04, 0.12); m.run.copy(m.dv).multiplyScalar(m.at * Math.exp(-m.at / T0)); m.rootOff.add(m.run);
        }
        this.pos.copy(m.from).add(m.rootOff);
        if (k >= 1) { m.done = true; m.lock = false; this.pos.copy(m.to); m.rootOff.subVectors(m.to, m.from); this.onGround = true; this.vel.set(0, 0, 0); }
      }
      m.w = m.done ? m.w - dt / 0.22 : Math.min(1, m.w + dt / 0.12);
    }
    if (m.done && m.w <= 0) { a.stop(); this.move = null; return 0; }
    a.setEffectiveWeight(m.w);
    return m.w;
  }
  // after the mixer: put the one-shot clip's hips where the real ledge needs them. The clip's travel is stretched to the
  // ledge's height and depth (only the rise and the advance, not the crouch), minus where the root has already gone.
  moveHips(dt = 1 / 60) {
    const m = this.move; if (!m || m.w <= 0) return;
    const ht = this.hipsTrack[m.name], a = this.actions[m.name], hips = this.rig.hips;
    const v = ht.it.evaluate(a.time);
    const dl = _v.set(v[0] - ht.v0[0], v[1] - ht.v0[1], v[2] - ht.v0[2]);
    hips.parent.updateWorldMatrix(true, false);
    _m3.setFromMatrix4(hips.parent.matrixWorld); _m3i.copy(_m3).invert();
    const dw = dl.applyMatrix3(_m3);
    const f = dw.dot(m.F), u = dw.y;
    let df, du;
    if (m.leap) {           // in place: the physics carries him (and flies the arc); the clip keeps only its dips
      const corr = _v2.set(-dw.x, Math.min(u, 0) - u, -dw.z).multiplyScalar(m.w * (1 - (this.freeL ?? 0)));
      hips.position.add(corr.applyMatrix3(_m3i)); hips.updateMatrixWorld(true); return;
    }
    if (m.jump) { df = -f; du = Math.min(u, 0) - u; }
    else {
      // a clip made for an edge distance: he makes up the difference stepping in, before the hand goes on the top
      df = m.M.edge ? (m.D - m.M.fwd) * smooth(clamp(m.t / m.dur / m.M.hand[1], 0, 1)) : (m.D - m.M.fwd) * clamp(f / m.M.fwd, 0, 1);
      du = m.M.rise > 0 ? (m.H - m.M.rise) * clamp(u / m.M.rise, 0, 1) : m.H * clamp(f / m.M.fwd, 0, 1);
    }
    const corr = _v2.copy(m.F).multiplyScalar(df).addScaledVector(UP, du).add(m.run ?? ZERO).sub(m.rootOff).multiplyScalar(m.w * (1 - (this.freeL ?? 0)));
    hips.position.add(corr.applyMatrix3(_m3i));
    hips.updateMatrixWorld(true);
    // On the top. The climbs (NVIDIA ARDY keyframes are held only loosely) let a foot that has stepped onto the top float
    // up with the body (0.3 m over it as he pushes up on that leg), and leave him hovering over the top for most of a
    // second, sinking onto it. So: a foot that comes down on the top stays planted there (plantFeet holds it) until the
    // clip carries it more than 22 cm away; while no foot is planted, the body comes down until the lowest knee, heel or
    // toes rests on the top; while one is, only as far as the leg needs to reach it.
    if (m.jump || !m.to || !(m.M.rise > 0.2)) return;       // (only climbs and steps: a hop flies, the falling pose has no top)
    const top = m.to.y, k = m.t / m.dur, prev = (m.drop ?? 0) * m.w;
    let gap = 1e9, reach = 0, planted = false;
    for (const l of this.legs) {
      const A = l.foot.getWorldPosition(_v3), sole = A.y - prev - this.ankleH;
      const over = groundHeightAt(A.x, A.z, top + 0.3) >= top - 0.05;
      if (!over && sole - m.from.y < 0.08) planted = true;      // still standing on the ground below: no falling onto the top
      if (l.lockP && (k > 0.93 || Math.hypot(A.x - l.lockP.x, A.z - l.lockP.z) > 0.22)) l.lockP = null;
      else if (!l.lockP && this.swingW(m, this.legs.indexOf(l)) < 0.5 && over && sole - top < 0.1 && k > 0.05 && k < 0.85) l.lockP = new THREE.Vector3(A.x, top, A.z);
      if (l.lockP) {
        planted = true;
        const U = l.up.getWorldPosition(_v4), tgt = _v5.copy(l.lockP).setY(top + this.ankleH);
        const need = U.y - tgt.y - Math.sqrt(Math.max(0, (l.A + l.B) ** 2 * 0.96 - (U.x - tgt.x) ** 2 - (U.z - tgt.z) ** 2));
        reach = Math.max(reach, need);
      }
      for (const [bone, r] of [[l.foot, this.ankleH], [l.toe, 0.035], [l.knee, 0.075]]) {
        const P = bone.getWorldPosition(_v3);
        if (P.y - r < top - 0.25 || groundHeightAt(P.x, P.z, top + 0.3) < top - 0.05) continue;   // below the edge / not over the top
        gap = Math.min(gap, P.y - r - top);
      }
    }
    if (this.swingW(m, 1) > 0) planted = true;        // the legs on their own way up (swing): he is held by the hand and the boots
    const want = planted ? Math.max(0, reach) : gap < 1e8 ? Math.max(0, gap) : 0;
    m.drop ??= 0;
    {      // in fast (he falls onto the top), out slow; as a spring, or his hips twitched when a foot let go for a single frame
      const W = want > m.drop ? 22 : 9, x = m.drop - want, n = (m.dropV ??= 0) + W * x, e = Math.exp(-W * dt); m.dropV = (m.dropV - W * n * dt) * e; m.drop = Math.max(0, want + (x + n * dt) * e);
    }
    if (m.drop > 0.002) {
      hips.position.add(_v2.set(0, -m.drop * m.w, 0).applyMatrix3(_m3i));
      hips.updateMatrixWorld(true);
    }
  }
  // how much leg i goes its own way instead of the clip's (ONESHOT.swing)
  swingW(m, i) {
    const s = m?.L && m.M.swing?.find((x) => x.leg === i); if (!s) return 0;
    const k = m.t / m.dur;
    return smooth(clamp((k - s.in[0]) / (s.in[1] - s.in[0]), 0, 1)) * (1 - smooth(clamp((k - s.out[0]) / (s.out[1] - s.out[0]), 0, 1))) * m.w;
  }
  // Foot IK: no sole goes below the real surface under it (a step, the crate top, a slope). A foot the clip puts
  // lower is lifted onto it by bending the knee (two-bone IK, knee forward), the foot keeping its own angle.
  plantFeet(dt) {
    this.liveDt = dt;
    const bodyF = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const leftA = new THREE.Vector3(bodyF.z, 0, -bodyF.x);
    // standing: the Idle clip puts the feet 60 cm apart fore and aft but only 9 cm apart sideways — on a tightrope. A man
    // standing with a rifle stands on a wide base: feet about shoulder width, the support foot a short step ahead.
    const fr = this.freeL ?? 0, stand = (this.onGround && !this.move && !this.kicking() ? this.actions.Idle.getEffectiveWeight() : 0) * (1 - fr);      // (a free man's clips stand and walk upright by themselves)
    if (this.carry === 'shield') this.aim = 0;            // covering, he holds the shield up; the rifle is on his back (his trunk and head used to turn in to sights that weren't there)
    this.standW = damp(this.standW ?? 0, stand, 8, dt);
    // …and the clip stands him in a deep combat crouch (knees bent ~55°), as if about to spring, even while he waits in
    // the yard: standing, the body comes up 6 cm and the feet stay on the ground — knees ~25°, alert but not squatting
    // …and once he has waited a second with the rifle down he stops crouching altogether: he stands on straight legs, the feet under his
    // shoulders (the whole squad, the commander and the gate guard used to wait with bent knees, a step apart, like before a fight)
    const calm = stand > 0.9 && this.aim < 0.1 && !(this.crouchK > 0.05) && !this.guard && !(this.reload > 0) && Math.hypot(this.vel.x, this.vel.z) < 0.05;
    this.calmT = calm ? (this.calmT ?? 0) + dt : 0;
    const eT = this.calmT > (this.carry === 'empty' ? 0.2 : 1) ? 1 : 0; this.easeT = clamp((this.easeT ?? 0) + clamp(eT - (this.easeT ?? 0), -2.6 * dt, 1.3 * dt), 0, 1);
    const eM = this.carry === 'shield' ? 0.6 : 1, sm = (x) => { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); }, ez = this.easeW = sm(this.easeT) * eM;
    const rise = this.kickOff ? 0 : -(this.manner?.drop ?? 0) * (this.mannerW ?? 0) + (0.06 + 0.032 * ez) * this.standW + (0.1 * (this.tallW ?? 0) + lerp(0.05, 0.015, fr) * ((this.shortW ?? 0) - (this.tallW ?? 0))) * (1 - (this.shortK ?? 1)) / 0.33;
    const sw = this.onGround && !this.move && !this.kicking() ? (this.shortW ?? 0) * (1 - (this.shortK ?? 1)) : 0, ln = Math.hypot(this.locoF, this.locoR) || 1, go = new THREE.Vector3().addScaledVector(bodyF, this.locoF / ln).addScaledVector(leftA, -this.locoR / ln);
    // waiting he shifts his weight from leg to leg every few seconds (he stood like a statue)
    this.shiftT = (this.shiftT ?? this.name.charCodeAt(this.name.length - 1) * 1.7) + dt; const idle = this.idleW = damp(this.idleW ?? 0, this.onGround && !this.move && !this.kicking() ? Math.max(ez, fr * (1 - (this.kGo ?? 0)) * (1 - this.crouchK)) : 0, 5, dt), sT = this.kickOff ? 0 : Math.tanh(2.6 * Math.sin(this.shiftT * 0.52) + 1.1 * Math.sin(this.shiftT * 0.23 + 1)) * idle, sX = 0.032 * (1 + 0.25 * fr) * sT, sR = 0.075 * sT * (this.crouchK > 0.05 ? 0 : 1);
    let feet0 = null;
    if (!this.kickOff) { this.visual.position.y = rise; this.visual.position.x = sX; if (Math.abs(sX) > 1e-4) { this.root.updateMatrixWorld(true); this.rig.spine.forEach((b, i) => rotateBoneWorld(b, bodyF, sX * [1.1, 0.5, 0.3][i])); }
      // he breathes, and his trunk is never quite still
      const hk = this.hurtW = damp(this.hurtW ?? 0, this.rest === 'hurt' ? 1 : 0, 4, dt);
      if (hk > 0.01) { const S = this.rig.spine, st = Math.sin((this.gaitPhase ?? 0) * 2 * Math.PI) * (this.kGo ?? 0); S.forEach((b, i) => { rotateBoneWorld(b, leftA, [0.07, 0.09, 0.07][i] * hk); rotateBoneWorld(b, bodyF, (0.035 + 0.012 * st) * hk); }); if (this.rig.neck) { rotateBoneWorld(this.rig.neck, leftA, 0.05 * hk); rotateBoneWorld(this.rig.neck, bodyF, 0.10 * hk); } }      // bent over the hurt shoulder
      if (idle > 0.01) { const t = this.shiftT, br = Math.sin(t * 1.55 + 0.35 * Math.sin(t * 0.31)), S = this.rig.spine; rotateBoneWorld(S[S.length - 1], leftA, -0.013 * br * idle); rotateBoneWorld(S[0], leftA, 0.012 * Math.sin(t * 0.47 + 2) * idle); rotateBoneWorld(S[1], UP, 0.03 * Math.sin(t * 0.29) * idle); if (this.rig.neck) rotateBoneWorld(this.rig.neck, leftA, 0.011 * br * idle); } }
    if (Math.abs(sR) > 0.002) {      // the weight on one leg: the pelvis drops over the other, its knee gives; the feet stay, the trunk stands up straight again above it
      this.root.updateMatrixWorld(true); feet0 = this.legs.map((l) => l.foot.getWorldPosition(new THREE.Vector3()));
      rotateBoneWorld(this.rig.hips, bodyF, sR); rotateBoneWorld(this.rig.spine[0], bodyF, -sR * 1.25); this.root.updateMatrixWorld(true);
    }
    if (this.hopping && dt > 0) {      // coming down, the hips don't stop with the feet: they sink on with the speed of the fall and the knees take it up
      const h = this.rig.hips.getWorldPosition(_v5).y, S = this.landS ??= { y: h, v: 0 };
      if (this.move.phase !== 'land') { S.v = clamp((h - S.y) / dt, -5, 5); S.y = h; }
      else { const W = 21, x = S.y - h, n = S.v + W * x, e = Math.exp(-W * dt), y = (x + n * dt) * e, off = y * this.move.w; S.v = (S.v - W * n * dt) * e; S.y = h + y; if (Math.abs(off) > 5e-4) { this.root.updateMatrixWorld(true); feet0 ??= this.legs.map((l) => l.foot.getWorldPosition(new THREE.Vector3())); this.visual.position.y += off; this.root.updateMatrixWorld(true); } }
    } else this.landS = null;
    const tp = this.tossPose(); if (tp) {      // the throw goes through the whole body: the pelvis winds up and whips round over the standing feet, the trunk after it, the head stays on the target
      this.root.updateMatrixWorld(true); this.tossHead = boneYaw(this.rig.head); feet0 ??= this.legs.map((l) => l.foot.getWorldPosition(new THREE.Vector3())); const k = tp.b * (1 - (this.kMoveS ?? 0)) * (1 - this.crouchK * 0.7), o = BONES.length * 4, h = this.rig.hips;
      this.tossTurn(h, 'Hips', tp, k * 0.85); h.position.x += (tp.P[o] - tp.P0[o]) * k; h.position.y += (tp.P[o + 1] - tp.P0[o + 1]) * k; h.position.z += (tp.P[o + 2] - tp.P0[o + 2]) * k; ['Spine', 'Spine1', 'Spine2'].forEach((n, i) => this.tossTurn(this.rig.spine[i], n, tp, tp.b)); this.root.updateMatrixWorld(true);
    }
    this.stance(dt); const wk = this.work;
    if (wk && Math.abs(wk.twist ?? 0) + Math.abs(wk.lean ?? 0) > 0.003) { this.root.updateMatrixWorld(true); feet0 ??= this.legs.map((l) => l.foot.getWorldPosition(new THREE.Vector3())); this.rig.spine.forEach((b) => { rotateBoneWorld(b, UP, (wk.twist ?? 0) / 3); rotateBoneWorld(b, leftA, (wk.lean ?? 0) / 3); }); const n = this.rig.neck ?? this.rig.head; rotateBoneWorld(n, UP, -(wk.twist ?? 0) * 0.8); rotateBoneWorld(n, leftA, -(wk.lean ?? 0) * 0.6); }      // (his eyes stay on the man in front of him)
    if (wk && wk.k > 0.004 && this.onGround && !this.move && !this.kicking()) {      // working with a heavy tool (this.work, set by whoever gives him the job): one foot ahead, the hips low, and the blow or the pull comes from them, not from the arms alone
      const k = wk.k * (1 - (this.kMoveS ?? 0)) * (1 - this.crouchK); this.root.updateMatrixWorld(true); feet0 ??= this.legs.map((l) => l.foot.getWorldPosition(new THREE.Vector3()));
      feet0.forEach((f, i) => { const s = i ? -1 : 1, r = _v.subVectors(f, this.pos), x = r.dot(leftA), z = r.dot(bodyF); f.addScaledVector(leftA, (s * 0.17 - x) * k).addScaledVector(bodyF, (s * wk.stag - z) * k); });
      const h = this.rig.hips; rotateBoneWorld(h, UP, (wk.turn ?? 0) * k); rotateBoneWorld(this.rig.spine[0], UP, -(wk.turn ?? 0) * 0.5 * k); const hp = h.getWorldPosition(_v5).addScaledVector(bodyF, wk.fwd * k); hp.y -= wk.drop * k; this.root.updateMatrixWorld(true); h.position.copy(h.parent.worldToLocal(hp)); this.root.updateMatrixWorld(true);
    }
    const locoLock = this.onGround && !this.move && !this.kicking() && !this.leaping && Math.hypot(this.vel.x, this.vel.z) > 0.4;
    this.moveEase = this.move && !this.move.jump ? 0.5 : Math.max(0, (this.moveEase ?? 0) - dt);
    for (const l of this.legs) {
      const F = feet0 ? feet0[this.legs.indexOf(l)] : l.foot.getWorldPosition(new THREE.Vector3());
      let widen = !!feet0, swK = null, lower = 0;
      const li = this.legs.indexOf(l), swW = this.swingW(this.move, li);
      if (swW > 0) {
        const m = this.move, v = keysAt(m.M.swing.find((x) => x.leg === li).keys, m.t / m.dur, _sw);
        F.lerp(_v.copy(m.from).setY(m.to.y).addScaledVector(m.F, m.L.edge + v[0]).addScaledVector(UP, v[1]).addScaledVector(leftA, v[2]), swW);
        swK = l.up.getWorldPosition(new THREE.Vector3()).addScaledVector(bodyF, v[3]).addScaledVector(UP, v[4]).addScaledVector(leftA, v[5]);
        widen = true;
      }
      if (Math.abs(rise) > 0.0005) { F.y -= rise; widen = true; }
      if (sw > 0.004) {      // the shorter step: along the way he goes, and lower; side-stepping, the feet still pass clear of each other
        const along = _v.subVectors(F, this.pos).dot(go); F.addScaledVector(go, -along * sw).addScaledVector(leftA, (li ? -1 : 1) * 0.12 * sw * Math.abs(this.locoR / ln));
        lower = Math.max(0, F.y - this.root.position.y - this.ankleH) * sw * 0.6; F.y -= lower; widen = true;
      }
      if (this.mannerW > 0.004 || Math.abs(this.stepW ?? 0) > 0.002) {      // his own walk: longer or shorter steps, the feet wider apart
        F.addScaledVector(go, _v.subVectors(F, this.pos).dot(go) * this.stepW).addScaledVector(leftA, (li ? -1 : 1) * this.manner.wide * this.mannerW); widen = true;
      }
      if (this.hopping && this.move.w > 0.01) {      // the jumps came with the legs wide apart, on landing most: the feet come in under him
        const x = _v.subVectors(F, this.rig.hips.getWorldPosition(_v5)).dot(leftA), lim = li ? -0.13 : 0.13; F.addScaledVector(leftA, (lim - x) * 0.6 * this.move.w); widen = true;
      }
      if (sX) { F.addScaledVector(leftA, -sX); widen = true; }
      if (this.standW > 0.01) {
        const left = l === this.legs[0], rel = _v.subVectors(F, this.pos);
        const side = rel.dot(leftA), fwd = rel.dot(bodyF);
        const ef = sm(left ? this.easeT * 2 : this.easeT * 2 - 1), el = ef * eM;      // one foot after the other, each lifted over
        const k = this.standW * lerp(0.85, 1, el), fa = lerp(0.19, 0.075, el), ba = lerp(-0.17, -0.055, el), sd = lerp(0.14, 0.125, el) + (this.manner?.stand ?? 0);
        const lift = 0.12 * ef * (1 - ef) * this.standW; if (lift > 0.0005) { F.y += lift; widen = true; }
        const dS = ((left ? sd : -sd) - side) * k, dF = ((left ? fa : ba) - fwd) * k;
        if (Math.abs(dS) + Math.abs(dF) > 0.004) { F.addScaledVector(leftA, dS).addScaledVector(bodyF, dF); widen = true; }
      }
      if (fr > 0 && Math.abs(this.goRest ?? 0) > 0.004) {      // side-stepping: the pelvis turns half the way he goes, the legs the other half in the hips (turned the whole way he carried his belt sideways)
        const h = this.rig.hips.getWorldPosition(_v5), c = Math.cos(this.goRest * fr), n = Math.sin(this.goRest * fr), x = F.x - h.x, z = F.z - h.z; F.x = h.x + x * c + z * n; F.z = h.z - x * n + z * c; widen = true;
      }
      this.standFeet(l, li, F, dt); widen = true;
      // stance lock: the clips' planted foot doesn't move back quite evenly (the rifle run slides ~0.5 m/s on the ground,
      // more at the touch-down and the push-off). A foot that comes down stays where it came down (at most 25 cm off the
      // clip) until it lifts, then hands back to the clip at once.
      if (locoLock && fr < 0.5) {      // (a free man's walks put the foot down and carry it back evenly by themselves)
        const down = F.y + lower - this.ankleH - this.root.position.y < 0.05;
        if (!down) { l.stance = null; l.stanceGone = false; }
        else if (l.stance && Math.hypot(l.stance.x - F.x, l.stance.z - F.z) > 0.25) { l.stance = null; l.stanceGone = true; }   // (not again before it lifts)
        else if (!l.stance && !l.stanceGone) l.stance = new THREE.Vector3(F.x, 0, F.z);
      } else l.stance = null;
      l.stanceW = damp(l.stanceW ?? 0, l.stance ? 1 : 0, l.stance ? 40 : 22, dt);
      if (l.stance) l.stanceAt = (l.stanceAt ?? new THREE.Vector3()).copy(l.stance);
      if (l.stanceW > 0.01 && l.stanceAt) { F.x += (l.stanceAt.x - F.x) * l.stanceW; F.z += (l.stanceAt.z - F.z) * l.stanceW; widen = true; }
      let sole = F.y - this.ankleH;
      // climbing: a foot the clip puts inside the box (the ARDY and Kimodo climbs do, by 0.2–0.6 m) goes onto the top if
      // it is within 30 cm of it, else back out in front of the face, hanging there till the clip lifts it
      const cm = this.move && !this.move.jump && this.move.L && this.move.M.rise > 0.2 ? this.move : null;
      let back = 0;
      if (cm) {
        const top = cm.to.y, d = (F.x - cm.from.x) * cm.F.x + (F.z - cm.from.z) * cm.F.z, face = cm.L.edge - 0.1;
        if (d > face && sole < top - 0.3 && groundHeightAt(F.x, F.z, top + 0.3) >= top - 0.05) back = d - face;
      }
      l.back = damp(l.back ?? 0, back, 20, dt);
      if (l.back > 0.003 && cm) { F.addScaledVector(cm.F, -l.back); widen = true; }
      // …and one that cuts into the ledge's face goes onto its top (up to 0.3 m higher)
      let g = groundHeightAt(F.x, F.z, sole + (cm ? 0.3 : this.move && !this.move.jump ? 0.2 : 0.02));
      if (lying.at && !this.move) g = Math.max(g, lying.at(F.x, F.z, this.pos.y));      // a man lying in the way: the boot goes over him, not through
      if (this.kneelK > 0.05) g = Math.min(g, this.pos.y + 0.1);      // down on his knees, the boots behind him stay on the floor: with a bed behind him they were put up on it
      const want = Math.max(0, g - sole);
      // up at once, down smoothly; climbing, up in a few frames too: put up onto the top (0.3 m) at once the leg jerked 90° at the knee
      l.lift = want > l.lift && !cm ? (this.hopping || (this.hop?.t ?? 1) < 0.25 ? damp(l.lift, want, this.move?.phase === 'land' ? 60 : 20, dt) : want) : damp(l.lift, want, 14, dt);
      // climbing: a foot over the top steps onto it, not marching high-knee above it (the ARDY clips swing the free leg
      // 0.5–0.9 m over the top). Past 0.1 m above the top the sole is held down, 15 % of the excess kept.
      let cap = 0;
      const mv = this.move;
      if (mv && !mv.jump && mv.to && mv.M.rise > 0.2 && mv.w > 0) {
        const top = mv.to.y, over = sole - top - 0.1;
        // over the top, or stepping up to it (the last 30 cm before the edge: it only has to clear the edge)
        const d = mv.L ? (F.x - mv.from.x) * mv.F.x + (F.z - mv.from.z) * mv.F.z : -1e9;
        if (over > 0 && (groundHeightAt(F.x, F.z, top + 0.3) >= top - 0.05 || (mv.L && d > mv.L.edge - 0.3))) cap = over * 0.85 * mv.w;
      }
      l.cap = damp(l.cap ?? 0, l.lockP ? 0 : cap, 18, dt);
      // a foot planted on the top (moveHips) stays there: eased in and out
      l.lockW = damp(l.lockW ?? 0, l.lockP && mv && !mv.done ? 1 : 0, l.lockP ? 16 : 8, dt);
      if (l.lockP) l.lockAt = (l.lockAt ?? new THREE.Vector3()).copy(l.lockP).setY(l.lockP.y + this.ankleH);
      if (l.lockW > 0.004 && l.lockAt) { F.lerp(l.lockAt, l.lockW); l.lift *= 1 - l.lockW; }
      const ik = l.lift >= 0.004 || l.cap >= 0.004 || l.lockW >= 0.004 || widen;
      // in and just after a climb the knee's own direction (below) eases in and out with the correction: switched at once
      // it turned the knee by up to 15° in the frame the foot left or found the ground
      l.poleW = this.moveEase > 0 ? damp(l.poleW ?? 0, ik ? 1 : 0, 12, dt) : ik ? 1 : 0;
      if (!ik && l.poleW < 0.02) continue;
      const fq = l.foot.getWorldQuaternion(new THREE.Quaternion()), fy = (l.fs ? l.fs.dy : l.fyaw ?? 0) + (this.goRest ?? 0) * fr * 0.55; if (Math.abs(fy) > 0.003) fq.premultiply(_q.setFromAxisAngle(UP, fy));
      const K = l.knee.getWorldPosition(new THREE.Vector3());
      const pw = l.poleW * l.poleW, pole = K.addScaledVector(bodyF, 0.5 * pw).addScaledVector(leftA, (l === this.legs[0] ? 0.12 : -0.12) * this.standW * pw);   // knees track over the toes, a little out
      if (cm) pole.addScaledVector(UP, 0.6 * pw * cm.w);          // climbing, a foot up on the top: the knee goes up over it, not down into the face
      if (swK) pole.lerp(swK, swW);
      solveArm(l.up, l.knee, l.A, l.B, F.clone().addScaledVector(UP, l.lift - l.cap), pole);
      setBoneWorldQuat(l.foot, fq);
      const toes = (this.manner?.toes ?? 0) * Math.max(this.mannerW ?? 0, this.standW); if (toes > 0.004) rotateBoneWorld(l.foot, UP, li ? -toes : toes);
    }
  }
  /** The physics takes him off the ground, and stops him on it, within one frame. His weight does not: leaving the ground the body lags a little, landing it sinks on
      over the feet (plantFeet keeps them on the ground, so the knees give). */
  get hopping() { return !!this.move && (this.move.jump || this.move.name === 'Hop'); }
  hopLag(dt) {
    const g = this.onGround, vy = this.vel.y, H = this.hop ??= { v: 0, t: 1, T: 0.06, g, vy: 0, y0: 0 };
    if (H.g && !g && vy > 1) { H.y0 = this.hopY ?? 0; H.v = -(vy - 0.5); H.t = 0; H.T = 0.05; } else if (!H.g && g && H.vy < -1.2) { H.y0 = this.hopY ?? 0; H.v = Math.max(-3.2, H.vy) * 0.55; H.t = 0; H.T = 0.075; }
    H.g = g; H.vy = vy; H.t += dt; const e = Math.exp(-H.t / H.T); return (this.hopY = H.t > 0.8 ? 0 : (H.y0 + H.v * H.t) * e);
  }
  /** The baton: his weight goes back and the trunk winds up, then hips, trunk and arm go through the blow one after the other (this.swing 0…1). Behind the shield he stands braced. */
  stance(dt) {
    const sw = this.swing ?? 0, sh = this.carry === 'shield'; if (!sh && !(sw > 0) && !this.blowOn) return;
    const [a, b] = blow(sw), wk = this.work ??= { k: 0, stag: 0.16, drop: 0.05, fwd: 0, turn: 0 }, g = sh ? Math.max(clamp(this.roofGuard ?? 0, 0, 1) * 0.9, (this.guardK ?? 0) * 0.8) : 0; this.blowOn = sw > 0;
    wk.k = damp(wk.k, sw > 0 ? 1 : g, sw > 0 ? 14 : 6, dt); wk.stag = 0.16; wk.drop = 0.05 + 0.04 * b + 0.02 * g; wk.fwd = 0.02 * g - 0.06 * a + 0.12 * b; wk.turn = -0.22 * a + 0.24 * b; wk.twist = -0.42 * a + 0.4 * b; wk.lean = -0.08 * a + 0.22 * b;
  }
  /** A free man standing: each foot stays where it stands, however he turns or shifts, and when it is no longer under him he steps: one foot at a time, lifted over.
      F: where the clip has the ankle, moved to where it really is. */
  standFeet(l, i, F, dt) {
    const still = Math.hypot(this.vel.x, this.vel.z) < 0.3 && (this.kGo ?? 0) < 0.75 && this.onGround && !this.move && !this.kicking(), y = this.yaw;
    if (!still) {      // off he goes: what the foot was off by is let go
      if (l.fs) { l.foff = l.fs.at.clone().sub(F).setY(l.fs.up ?? 0); l.fyaw = l.fs.dy; l.fs = null; }
      if (l.foff) { const k = Math.exp(-9 * dt); l.foff.multiplyScalar(k); l.fyaw *= k; F.add(l.foff); if (l.foff.lengthSq() < 1e-6 && Math.abs(l.fyaw) < 0.003) l.foff = null; } else l.fyaw = 0;
      l.fshown = (l.fshown ?? new THREE.Vector3()).copy(F); return;
    }
    if (!l.fs) { const p = l.fshown ?? F; l.fs = { at: p.clone(), from: p.clone(), yaw: y + (l.fyaw ?? 0), yaw0: y, t: 1, T: 0.3, dy: 0 }; l.foff = null; }
    const f = l.fs, o = this.legs[1 - i].fs, off = Math.hypot(F.x - f.at.x, F.z - f.at.z), turn = Math.abs(wrapAngle(y - f.yaw)); this.stillT = (this.stillT ?? 0) + dt / 2; if (off > 0.3) this.stillT = 0;
    if (off > 1.2) { f.at.copy(F); f.yaw = y; f.t = 1; }      // (put elsewhere)
    if (f.t >= 1 && (!o || o.t >= 0.92) && (off > 0.075 || turn > 0.3) && !(o && o.t >= 1 && Math.hypot(o.want ?? 0) > Math.max(off, turn * 0.25) + 0.02)) { f.t = 0; f.from.copy(f.at); f.yaw0 = f.yaw; f.T = 0.3 + Math.min(0.14, off * 0.3); f.h = 0.035 + Math.min(0.06, off * 0.18 + turn * 0.03); }
    f.want = Math.max(off, turn * 0.25);
    if (f.t < 1) { f.t = Math.min(1, f.t + dt / f.T); const k = smooth(f.t); f.at.lerpVectors(f.from, F, k); f.yaw = f.yaw0 + wrapAngle(y - f.yaw0) * k; f.up = f.h * Math.sin(Math.PI * f.t); F.y += f.up; } else f.up = 0;
    F.x = f.at.x; F.z = f.at.z; f.dy = wrapAngle(f.yaw - y); (l.fshown ??= new THREE.Vector3()).copy(F);
  }
  /* ───────────── a front kick (doors, the barred leaf, a barricade): chamber, stamp, recoil, foot back down ───────────── */
  // `which`: a kick's name, or one picked at random (never the same twice running). Returns its meta (reach etc.) or false.
  // `wall`: a point on the face he kicks and its normal towards him { x, z, nx, nz }: the sole lands on it and never goes through.
  kick(onHit, yaw, which, maxH, wall) {
    if (this.kicking()) return false;
    this.kickWall = wall ?? null; this.kickTo = null; this.kickFeet = null; this.kickTop = maxH;
    this.kickT = 0; this.kickHit = onHit; this.kickDone = false; this.kickYaw = yaw;
    let pool = KICKS.filter((k) => this.actions[k.name]); const low1 = pool.find((k) => k.name === 'Kick_kicking'); if (low1 && (this.kickLast !== low1.name || Math.random() < 0.6)) pool = [low1];      // the plain kick with the sole at the height of the belt, the harder one now and then
    // `maxH`: how high the target reaches: kicks whose boot lands above it are left out (the lowest one if none is low enough)
    if (maxH !== undefined) { const low = pool.filter((k) => k.meta.height <= maxH); pool = low.length ? low : [pool.reduce((a, b) => (b.meta.height < a.meta.height ? b : a))]; }
    const kc = which ? KICKS.find((k) => k.name === which) : pool[Math.floor(Math.random() * pool.length)];
    this.kickClip = null;
    if (kc) {
      const m = kc.meta, a = this.actions[kc.name];
      const v = KICK.speed * (0.94 + Math.random() * 0.14); this.kickClip = { a, m, speed: v, dur: KEND / v }; this.kickLast = kc.name;
      for (const k of KICKS) this.actions[k.name]?.stop();
      a.reset(); a.enabled = true; a.setEffectiveTimeScale(0); a.setEffectiveWeight(0); a.play(); a.time = m.start;
    }
    this.kickDir = kc ? kc.meta.dir : 0;
    return kc ? { ...kc.meta, reach: KICK.plane } : { reach: 0.9, height: 1, dir: 0 };
  }
  // the clip's weight over the gait, its time, the moment the foot lands (called from animate, before the mixer)
  tickKick(dt) {
    const c = this.kickClip; if (!c) return 0;
    if (!this.kicking()) { c.a.setEffectiveWeight(0); c.a.stop(); this.kickClip = null; return 0; }
    const u = this.kickT * c.speed;
    this.kickT += dt;
    c.a.time = Math.min(kickClock(u), c.a.getClip().duration - 1e-3); c.u = u;
    if (!this.kickDone && u >= KHIT) { this.kickDone = true; this.kickHit?.(); }
    const w = smooth(clamp(Math.min(this.kickT / 0.2, (c.dur - this.kickT) / 0.3), 0, 1));
    c.a.setEffectiveWeight(w);
    return Math.min(0.999, w);
  }
  // the tear gas lob: `onRelease` when the can leaves the hand; `can` (a mesh) rides in the hand until then
  toss(can, onRelease) {
    if (this.throwT !== undefined && this.throwT < TOSS.T) return false;
    this.throwT = 0; this.tossDone = false; this.tossCb = onRelease; this.can = can; if (can) { can.visible = !freeClip('FToss'); if (!can.parent) scene.add(can); }
    return true;
  }
  // the throwing side of the body: the left shoulder goes back and the trunk rocks back in the wind-up, then the whole
  // trunk whips round and over into the throw (twist about the vertical, lean +back / −forward, radians)
  /** The thrown pose of this moment (a recorded throw, FToss), or null: { P, P0, w }. */
  tossPose() {
    const c = freeClip('FToss'); if (!c || this.throwT === undefined || this.throwT >= TOSS.T) return null;
    const k = this.throwT / TOSS.T, sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }; this.tossP ??= new Float32Array(BONES.length * 4 + 3); if (!this.tossP0) sampleFree(c, 0, this.tossP0 = new Float32Array(BONES.length * 4 + 3));
    sampleFree(c, k * c.dur, this.tossP); return { P: this.tossP, P0: this.tossP0, w: sm(k / 0.14) * (1 - sm((k - 0.66) / 0.34)), b: 1 - sm((k - 0.66) / 0.34) };
  }
  /** b turned by as much as the throw's bone n has turned since the throw began. */
  tossTurn(b, n, tp, w) { const o = BONES.indexOf(n) * 4; _q.fromArray(tp.P0, o).invert(); _q3.fromArray(tp.P, o).multiply(_q).normalize(); if (_q3.w < 0) _q3.set(-_q3.x, -_q3.y, -_q3.z, -_q3.w); _q.identity().slerp(_q3, w); b.quaternion.premultiply(_q); }
  tossBody() {
    if (freeClip('FToss') || this.throwT === undefined || this.throwT >= TOSS.T) return { twist: 0, lean: 0 };
    const k = this.throwT / TOSS.T, s = (a, b) => smooth(clamp((k - a) / (b - a), 0, 1));
    const twist = 0.5 * s(0.15, 0.5) - 0.9 * s(0.5, 0.66) + 0.4 * s(0.7, 1);
    const lean = 0.16 * s(0.2, 0.5) - 0.38 * s(0.5, 0.66) + 0.22 * s(0.7, 1);
    return { twist: twist * TOSS.side, lean };
  }
  tickToss(dt) {
    if (this.throwT === undefined || this.throwT >= TOSS.T) return;
    this.throwT += dt;
    if (!this.tossDone && this.throwT / TOSS.T >= TOSS.release) { this.tossDone = true; const c = this.can; this.can = null; if (c) c.visible = true; this.tossCb?.(c ? c.position.clone() : null); }
  }
  kicking() { return this.kickT !== undefined && this.kickT < (this.kickClip ? this.kickClip.dur : KICK.T); }
  // Kick keys (fraction of KICK.T): knee up into the chamber, the heel driven out, held a beat on the impact, back to the
  // chamber, foot down. The hips go in behind the heel and the trunk leans back over the standing leg.
  kickPhase() {
    if (!this.kicking()) return null;
    if (this.kickClip) { const c = this.kickClip, t = kickClock(this.kickT * c.speed), w = Math.min(1, this.kickT / 0.12, (c.dur - this.kickT) / 0.25); return { k: this.kickT / c.dur, up: Math.max(0, w), ext: clamp(1 - Math.abs(t - c.m.hit) / 0.15, 0, 1), clip: true }; }
    const k = Math.min(1, this.kickT / KICK.T), s = (a, b) => smooth(clamp((k - a) / (b - a), 0, 1));
    const up = k < 0.3 ? s(0, 0.3) : k < 0.68 ? 1 : 1 - s(0.68, 1);                     // knee raised
    const ext = k < 0.3 ? 0 : k < KICK.hit ? clamp((k - 0.3) / (KICK.hit - 0.3), 0, 1) ** 2 : k < KICK.hold ? 1 : 1 - s(KICK.hold, 0.66);
    return { k, up, ext };
  }
  // the whole man: hips forward behind the heel (a little back while chambering), sitting a touch lower on the standing leg
  kickBody() {
    const ph = this.kickPhase();
    if (!ph || ph.clip) { if (this.kickOff) { this.visual.position.set(0, 0, 0); this.kickOff = false; } return; }
    this.kickOff = true; this.visual.position.set(0.06 * ph.up, -0.03 * ph.up, 0.14 * ph.ext - 0.015 * ph.up * (1 - ph.ext));   // (x: the weight over the standing, left leg)
  }
  /** A kick's legs and hips. The clip gives the man his wind-up; the standing foot stays where it stands (stepping in to the door first, if it is far), the
      boot is whipped onto the door's face, sole flat, held there a beat, thrown back and stamped down. Returns how far the trunk leans back (rad). */
  kickPose() {
    const c = this.kickClip, u = c.u ?? 0, yaw = this.yaw, sm = (a, b) => smooth(clamp((u - a) / (b - a), 0, 1)), bump = (a, b) => (u > a && u < b ? Math.sin(Math.PI * (u - a) / (b - a)) : 0);
    const F = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), yq = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const [st, l] = this.legs, aH = this.ankleH, K = this.kickFeet ??= { s: (st.fshown ?? st.foot.getWorldPosition(new THREE.Vector3())).clone(), k: (l.fshown ?? l.foot.getWorldPosition(new THREE.Vector3())).clone(), g: this.pos.y };
    const floor = (v) => groundHeightAt(v.x, v.z, this.pos.y + 0.05) + aH;
    const to = this.kickTo ?? this.pos, e = u < KHIT ? clamp((u - 0.33) / (KHIT - 0.33), 0, 1) ** 2.2 : 1 - sm(KOFF, KBACK + 0.1);
    // the hips: over the standing leg, in behind the heel, jarred by the door, giving as the boot comes down
    const after = Math.max(0, u - KHIT), ring = u > KHIT ? Math.exp(-after * 9) * Math.sin(after * 24) : 0;
    const h = this.rig.hips, hp = h.getWorldPosition(new THREE.Vector3()).addScaledVector(left, 0.05 * sm(0.04, 0.24) * (1 - sm(KBACK, KLAND))).addScaledVector(F, 0.1 * e - 0.05 * bump(0.1, 0.42) - 0.035 * ring);
    hp.y -= 0.025 * bump(0.12, 0.4) + 0.06 * bump(KLAND - 0.03, KEND - 0.02);
    h.position.copy(h.parent.worldToLocal(hp)); this.root.updateMatrixWorld(true);
    // the standing foot
    const S = new THREE.Vector3(to.x, 0, to.z).addScaledVector(left, 0.1).addScaledVector(F, 0.07), go = Math.hypot(S.x - K.s.x, S.z - K.s.z), ks = go > 0.05 ? sm(0.01, 0.25) : 0;
    S.lerpVectors(K.s, S, ks); S.y = floor(S) + Math.min(0.16, 0.03 + go * 0.18) * Math.sin(Math.PI * ks);
    solveArm(st.up, st.knee, st.A, st.B, S, st.knee.getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.6).addScaledVector(left, 0.14));
    setBoneWorldQuat(st.foot, _q.setFromAxisAngle(UP, yaw + 0.3 * ks).multiply(st.q0)); (st.fshown ??= new THREE.Vector3()).copy(S);
    // the boot. D: the door's face in front of him
    const w = this.kickWall, D = w ? (this.pos.x - w.x) * w.nx + (this.pos.z - w.z) * w.nz : KICK.plane, at = (f, y, x, o = new THREE.Vector3()) => o.set(this.pos.x, this.pos.y + y, this.pos.z).addScaledVector(F, f).addScaledVector(left, x);
    const own = l.foot.getWorldQuaternion(new THREE.Quaternion()), flat = (tilt) => new THREE.Quaternion().copy(yq).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), tilt)).multiply(l.q0);
    const C = at(Math.min(D, KICK.plane + 0.1) - aH, clamp((this.kickTop ?? 9) - 0.06, 0.7, 0.96), -0.05);      // (from too far he kicks the air, not a leg longer than he has)
    const P = l.foot.getWorldPosition(new THREE.Vector3()), R = at(0.3, 0.6, -0.1), L = at(-0.1, 0, -0.14), Q = new THREE.Quaternion(); L.y = floor(L);
    if (u < KHIT) {
      P.lerp(K.k, 1 - sm(0, 0.18)); P.y = Math.max(P.y, floor(P)); P.lerp(C, e); Q.copy(own).slerp(flat(-1.58), sm(0.3, KHIT - 0.01)); if (u < 0.12) Q.slerp(flat(0), 1 - sm(0, 0.12));
    } else if (u < KBACK) { const x = clamp((u - KOFF) / (KBACK - KOFF), 0, 1), k = 1 - (1 - x) ** 2.4; P.lerpVectors(C, R, k); P.y += 0.05 * Math.sin(Math.PI * k); Q.copy(flat(lerp(-1.58, 0.3, smooth(x)))); }
    else { const x = clamp((u - KBACK) / (KLAND - KBACK), 0, 1); P.lerpVectors(R, L, smooth(x)); P.y = lerp(R.y, L.y, x * x); Q.copy(flat(0.3 * (1 - x ** 3))); }
    {      // no point of the boot beyond the door's face
      let far = -1e9; const qb = _q3.copy(Q).multiply(_q.copy(l.q0).invert()); for (const [y, z] of BOOT) far = Math.max(far, _v.set(0, y < 0 ? -aH : y, z).applyQuaternion(qb).dot(F));
      const over = (P.x - this.pos.x) * F.x + (P.z - this.pos.z) * F.z + far - D + 0.004; if (w && over > 0) P.addScaledVector(F, -over);
    }
    solveArm(l.up, l.knee, l.A, l.B, P, l.knee.getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.5).addScaledVector(UP, 0.5 * (1 - sm(KBACK, KLAND))).addScaledVector(left, -0.1));
    setBoneWorldQuat(l.foot, Q); (l.fshown ??= new THREE.Vector3()).copy(P);
    return 0.07 * e + 0.05 * bump(0.1, 0.4) - 0.13 * ring - 0.07 * bump(KLAND - 0.02, KEND);
  }
  kickLeg(dt) {
    const ph = this.kickPhase(); if (!ph) return 0;
    if (ph.clip) return this.kickPose();
    const { k, up, ext } = ph;
    if (!this.kickDone && k >= KICK.hit) { this.kickDone = true; this.kickHit?.(); }
    // (advance after reading: the impact frame shows the heel in the target)
    this.kickT += dt * (k >= KICK.hit && k < KICK.hold ? 0.55 : 1);                  // a short hang on the impact
    const F = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), R = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw)), left = R.clone().negate();
    // the standing leg keeps its foot where it was before the hips moved
    const st = this.legs[0], drive = this.visual.position.z, drop = -this.visual.position.y;
    const sFoot = st.foot.getWorldPosition(new THREE.Vector3()).addScaledVector(F, -drive).addScaledVector(UP, drop).addScaledVector(left, -this.visual.position.x);
    const sq = st.foot.getWorldQuaternion(new THREE.Quaternion());
    solveArm(st.up, st.knee, st.A, st.B, sFoot, st.knee.getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.6));
    setBoneWorldQuat(st.foot, sq);
    // the kicking leg: the pelvis rolls back under him (that is where a high kick's reach comes from), the knee comes up
    // above the hip, and the boot goes out at belt height
    const l = this.legs[1];
    const foot0 = l.foot.getWorldPosition(new THREE.Vector3());
    rotateBoneWorld(this.rig.hips, left, -(KICK.tilt * up + 0.08 * ext));
    this.root.updateMatrixWorld(true);
    solveArm(st.up, st.knee, st.A, st.B, sFoot, st.knee.getWorldPosition(new THREE.Vector3()).addScaledVector(F, 0.6));   // (the standing leg again, after the roll)
    setBoneWorldQuat(st.foot, sq);
    const hip = l.up.getWorldPosition(new THREE.Vector3()), reach = l.A + l.B - 0.03;
    const chamber = hip.clone().addScaledVector(F, 0.5).addScaledVector(UP, -0.32).addScaledVector(R, 0.06);
    const belt = this.pos.y + KICK.height, dy = belt - hip.y, fwd = Math.sqrt(Math.max(0.04, reach * reach - dy * dy));
    const strike = hip.clone().addScaledVector(F, fwd).addScaledVector(R, 0.08); strike.y = belt;
    let target;
    if (ext > 0) target = chamber.clone().lerp(strike, ext);
    else {                                                  // up off the ground and into the chamber on a curve (the foot hangs under the knee)
      const ctrl = foot0.clone().addScaledVector(UP, 0.32).addScaledVector(F, 0.3), t = up;
      target = foot0.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(ctrl, 2 * t * (1 - t)).addScaledVector(chamber, t * t);
    }
    const fq = l.foot.getWorldQuaternion(new THREE.Quaternion());
    solveArm(l.up, l.knee, l.A, l.B, target, hip.clone().addScaledVector(F, 1).addScaledVector(UP, 1.0).addScaledVector(R, 0.25));
    setBoneWorldQuat(l.foot, fq);
    rotateBoneWorld(l.foot, left, -1.0 * ext + 0.35 * up * (1 - ext));       // toes hang in the chamber, the sole flat forward on the stamp
    return 0.12 * up + 0.1 * ext;
  }
  handOnLedge() {
    const m = this.move; if (!m || m.jump || !m.M.hand) return 0;
    const [a, b, c, d] = m.M.hand, k = m.t / m.dur;
    return (k < b ? smooth(clamp((k - a) / (b - a), 0, 1)) : 1 - smooth(clamp((k - c) / (d - c), 0, 1))) * m.w;
  }

  animate(dt) {
    const wM = Math.max(this.tickMove(dt), this.tickKick(dt));
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const bodyF = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const fwdSpeed = this.vel.x * bodyF.x + this.vel.z * bodyF.z;
    const dir = hs > 0.3 && fwdSpeed < -0.35 * hs ? -1 : 1;
    if (this.onGround) this.leaping = false;
    const leap = !this.onGround && this.leaping;                       // a leap from a run keeps the run's flight pose
    // (climbing out of a run: his velocity is 0 at once, but the legs run on at the speed he came in with while the climb
    // fades in — otherwise the run turned into a standing walk in one frame, 30° at the hips and knees)
    const s = this.move?.inS && !this.move.done && this.move.w < 1 ? this.move.inS : this.onGround || leap ? hs : hs * 0.4;
    // standing → walking → running by his real speed: the rung of the gait ladder that matches it (two, cross-faded). All
    // rungs share one phase (left foot down = 0) and the cycle rate is speed / stride, so the planted foot stays planted;
    // the footsteps fall on the touch-downs.
    const ld = T.ladder, sp0 = ld.walkSpeed;
    // crouched (C, or an order): the crouched set fades in over ~0.3 s, standing up the same
    {      // down and up like a body with weight: a spring without overshoot, half a second (it used to drop at once)
      const to = this.crouch && this.onGround && !this.move && !this.kicking() ? 1 : 0, w = 10.5, n = Math.max(1, Math.ceil(dt / 0.017)), h = dt / n; this.crouchV ??= 0;
      for (let i = 0; i < n; i++) { this.crouchV += (w * w * (to - this.crouchK) - 2 * w * this.crouchV) * h; this.crouchK = clamp(this.crouchK + this.crouchV * h, 0, 1); }
      if (Math.abs(to - this.crouchK) < 0.001 && Math.abs(this.crouchV) < 0.01) { this.crouchK = to; this.crouchV = 0; }
    }
    if (this.loco) return this.animateLoco(dt, s, hs, wM, leap);
    // idle ↔ stepping fades over ~0.2 s (not in the few frames the speed takes to build up): the legs never snap into a stride
    const kMove = this.kMoveS = damp(this.kMoveS ?? 0, clamp(s / ld.minSpeed, 0, 1), 11, dt);
    const at = ladderAt(ld, s);
    const wI = 1 - kMove;
    const locW = Math.max(0, 1 - wM);
    this.actions.Idle.setEffectiveWeight(wI * locW);
    const prevPh = this.gaitPhase;
    this.gaitPhase = (((prevPh + dir * dt * s / at.stride) % 1) + 1) % 1;
    if (leap) this.gaitPhase = restPull(prevPh, ld.flight, 9, dt);
    // standing, or about to: feet together. Only below a full stride (kMove is damped toward 1 and only gets there after
    // ~3 s: `< 1` kept pulling the phase back the whole time, the stance foot skating forward at ~0.5 m/s on every start)
    else if (kMove < 0.98) this.gaitPhase = restPull(this.gaitPhase, ld.rest, 16 * (1 - kMove), dt);
    this.stepPhase = (this.gaitPhase * 2) % 1;
    this.gaits.forEach((a, i) => {
      a.setEffectiveWeight(((i === at.a ? kMove * (1 - at.t) : 0) + (i === at.b && at.b !== at.a ? kMove * at.t : 0)) * locW);
      a.setEffectiveTimeScale(0); a.time = ((this.gaitPhase + ld.offsets[i]) % 1) * a.getClip().duration;
    });
    this.runW = kMove * clamp((s - sp0 * 1.3) / (ld.runSpeed * 0.78 - sp0 * 1.3), 0, 1) * locW;
    // three.js only writes a track's value to its bone when the value changes, so a bone the clip holds still
    // (the rifle clips' collarbones) would keep last frame's procedural twist and pose() would add another on top —
    // 17° a frame, the shoulder spun. Put back the clip pose first, then let the mixer move what moves.
    if (!this.clipPose) {
      this.poseBones = []; this.model.traverse((o) => { if (o.isBone) this.poseBones.push(o); });
      this.clipPose = this.poseBones.map((b) => b.quaternion.clone());
      this.clipHips = this.rig.hips.position.clone();
    } else {
      this.poseBones.forEach((b, i) => b.quaternion.copy(this.clipPose[i]));
      this.rig.hips.position.copy(this.clipHips);     // likewise moveHips() shifts the hips: never let that pile up
    }
    this.mixer.update(dt);
    if (this.headScale) { this.rig.head.scale.copy(this.headScale); this.neck?.scale.copy(this.neckScale); }   // his own head (squad_gear.js), over the clip's scale keys
    this.poseBones.forEach((b, i) => this.clipPose[i].copy(b.quaternion));
    this.clipHips.copy(this.rig.hips.position);
    if (this.onGround && hs > 1 && !this.kicking() && !this.move && Math.floor(this.gaitPhase * 2) !== Math.floor(prevPh * 2)) this.onStep?.(this, hs);
    return hs;
  }

  // The Pro Rifle Pack's locomotion: which way he goes relative to where his body faces picks the two neighbouring
  // directions of eight, his speed the tiers (walk → run → sprint; the crouched walk by crouchK), every clip at the one
  // shared phase (left touch-down = 0, the clip's own offset added) — so a strafe is a real side-step, backing a real
  // backward walk, and any mix of them keeps the feet in step.
  animateLoco(dt, s, hs, wM, leap) {
    const L = T.ladder.loco, ld = T.ladder, [gW, gR, gS, gC] = this.loco;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const vF = this.vel.x * fx + this.vel.z * fz, vR = this.vel.z * fx - this.vel.x * fz;     // body frame: forward, right
    // the direction is smoothed (a joystick flick or a braking frame doesn't flip the legs) and kept while he stands
    if (hs > 0.25) { const k = 1 - Math.exp(-12 * dt); this.locoF += (vF / hs - this.locoF) * k; this.locoR += (vR / hs - this.locoR) * k; }
    else if (hs < 0.05) { const k = 1 - Math.exp(-3 * dt); this.locoF += (1 - this.locoF) * k; this.locoR += (0 - this.locoR) * k; }
    const ang = Math.atan2(this.locoR, this.locoF);
    const u = ((ang / (Math.PI / 4)) % 8 + 8) % 8, d0 = Math.floor(u) % 8, d1 = (d0 + 1) % 8, dt1 = u - Math.floor(u);
    const dirW = (i) => (i === d0 ? 1 - dt1 : 0) + (i === d1 ? dt1 : 0);
    // speed tiers: full walk at the game's walking pace (or the clip's, if slower), full run at the clip's run, sprint above
    const pW = Math.max(CFG.walk, gW.native * 0.9), pR = Math.max(gR.native, pW + 1), pS = Math.max(gS.native, pR + 1);
    const tW = s <= pW ? 1 : s >= pR ? 0 : 1 - (s - pW) / (pR - pW);
    const tS = s <= pR ? 0 : Math.min(1, (s - pR) / (pS - pR));
    const tR = 1 - tW - tS;
    const cK = this.crouchK, sK = 1 - cK;
    this.stoopK = clamp((this.stoopK || 0) + (this.stoop && this.onGround && !this.move ? dt / 1.0 : -dt / 0.85), 0, 1);          // bent over a man on the floor, to drag him
    // down on both knees (this.kneel: cuffing, searching) takes a second and a half, getting up a little less; walking off he is up at once
    { const down = this.kneel && this.crouch && this.onGround && !this.move;          // up from both knees is its own movement, chosen only at the ends of the way
      if (down && !(this.kneelK > 0.02)) this.kneelUp = false; else if (!down && this.kneelK > 0.98) this.kneelUp = true;
      this.kneelK = clamp((this.kneelK || 0) + (down ? dt / 1.3 : -dt / (s > 0.3 ? 0.4 : this.kneelUp ? 1.6 : 1.1)), 0, 1); }
    const kMove = this.kMoveS = damp(this.kMoveS ?? 0, clamp(s / L.minSpeed, 0, 1), 11, dt);
    const locW = Math.max(0, 1 - wM), wI = 1 - kMove;
    // no firearm in his hands: a free man's own motion (free_moves.js) over the clips; sideways the same walk, the pelvis turned the way he goes (pose)
    const isFree = freeReady() && (this.carry === 'empty' || this.carry === 'shield' || this.carry === 'tool'); if (isFree) this.free ??= new FreeMoves(this);
    this.freeK = this.freeK === undefined ? (isFree ? 1 : 0) : clamp(this.freeK + (isFree ? 4 : -4) * dt, 0, 1); this.freeW = this.free ? smooth(this.freeK) : 0; const fk = this.freeW * locW, ahead = 1, kGo = this.kGo = fk ? damp(this.kGo ?? kMove, clamp(s / 0.35, 0, 1), 11, dt) : kMove, fg = fk ? this.free.at(s, cK, this.stoopK) : null, fl = this.freeL = fk * lerp(1, ahead, kGo);
    // the pack walks in a low combat crouch, rifle at the eye: right for aiming, side-stepping and backing, not for a man
    // walking the yard. Going ahead with the rifle down he walks the upright Mixamo rifle walk (the ladder's Walk, in step
    // at the same left touch-down); aiming (or any way but ahead) fades it into the pack's.
    const aimK = clamp(this.aim, 0, 1), relax = (1 - aimK) * dirW(0), own = this.walkOwn, oW = own?.a ?? this.gaits[0], mn = this.manner;
    const gs = (g) => g.strides.reduce((acc, x, i) => acc + x * dirW(i), 0);      // the stride of the directions blended
    const stepK = mn ? lerp(1, mn.stride, relax) : 1;      // his own length of step (plantFeet moves the feet to it)
    const strideW = lerp(gs(gW), own?.stride ?? ld.strides[0], relax) * stepK * this.size;
    // …and that walk is one of long lunges (0.95 m a step, knees bent 65°), made for 1.8 m/s: slower, he takes shorter steps, not the
    // same lunges in slow motion. plantFeet() draws the feet in under him by the same share, and lets him stand taller
    const short = this.shortK = clamp(0.36 + 0.24 * s, 0.55, 1), packW = sK * tW * (1 - relax); this.shortW = kMove * locW * (packW + cK); this.tallW = kMove * locW * packW;
    if (fl > 0) { this.shortK = lerp(short, fg.short, fl); this.shortW = lerp(this.shortW, kGo, fl); this.tallW *= 1 - fl; }
    this.mannerW = mn ? kMove * locW * sK * tW * relax * (1 - fk) : 0; this.stepW = this.mannerW * (stepK - 1);
    let stride = sK * (tW * lerp(strideW, strideW * short, 1 - relax) + tR * gs(gR) + tS * gs(gS)) + cK * gs(gC) * short; if (fl > 0) stride = lerp(stride, fg.stride * this.size, fl);
    const prevPh = this.gaitPhase;
    this.gaitPhase = (((prevPh + dt * s / stride * (fl > 0.5 && this.locoF < -0.35 ? -1 : 1)) % 1) + 1) % 1;
    if (leap) this.gaitPhase = restPull(prevPh, L.flight, 9, dt);
    else if (fl > 0.5) { if (kGo < 0.98) this.gaitPhase = restPull(this.gaitPhase, this.free.rest, 16 * (1 - kGo), dt); }
    else if (kMove < 0.98) this.gaitPhase = restPull(this.gaitPhase, L.rest, 16 * (1 - kMove), dt);   // standing, or about to: feet together (see animate)
    this.stepPhase = (this.gaitPhase * 2) % 1;
    const tiers = [[gW, sK * tW], [gR, sK * tR], [gS, sK * tS], [gC, cK]];
    for (const [g, tw] of tiers) g.acts.forEach((a, i) => {
      a.setEffectiveWeight(kMove * tw * dirW(i) * (g === gW && i === 0 ? 1 - relax / Math.max(dirW(0), 1e-6) : 1) * locW);
      a.time = ((this.gaitPhase + g.offsets[i]) % 1) * a.getClip().duration;
    });
    oW.setEffectiveWeight(kMove * sK * tW * relax * locW);
    oW.time = ((this.gaitPhase + (own?.offset ?? ld.offsets[0])) % 1) * oW.getClip().duration;
    this.actions.Idle.setEffectiveWeight(wI * sK * locW);
    const ci = this.actions.CIdle, ca = this.actions.CIdleAim;
    if (ci) ci.setEffectiveWeight(wI * cK * (ca ? 1 - aimK : 1) * locW);
    if (ca) ca.setEffectiveWeight(wI * cK * aimK * locW);
    // the rifle's running carry: by how far past a walk he goes, standing only, and only going forward-ish
    const sp0 = T.ladder.walkSpeed;
    this.runW = kMove * sK * clamp((s - sp0 * 1.3) / (T.ladder.runSpeed * 0.78 - sp0 * 1.3), 0, 1) * locW * clamp(this.locoF * 2, 0, 1);
    if (!this.clipPose) {
      this.poseBones = []; this.model.traverse((o) => { if (o.isBone) this.poseBones.push(o); });
      this.clipPose = this.poseBones.map((b) => b.quaternion.clone());
      this.clipHips = this.rig.hips.position.clone();
    } else {
      this.poseBones.forEach((b, i) => b.quaternion.copy(this.clipPose[i]));
      this.rig.hips.position.copy(this.clipHips);
    }
    this.mixer.update(dt);
    if (this.headScale) { this.rig.head.scale.copy(this.headScale); this.neck?.scale.copy(this.neckScale); }
    this.poseBones.forEach((b, i) => this.clipPose[i].copy(b.quaternion));
    this.clipHips.copy(this.rig.hips.position);
    this.says = this.talk ?? (!this.firstPerson && !!this.talkNow?.()); if (this.freeW > 0) this.free.talk = this.says;
    if (this.freeW > 0) this.free.put(this.free.pose(dt, kGo, s, this.gaitPhase, this.rest, this.kneelK ? cK * (1 - Math.min(1, this.kneelK * 6)) : cK, this.kneelK, this.kneelUp, this.stoopK), Math.max(fk, this.hopping ? this.freeW * 0.94 : 0), fl);      // (the leaps throw the arms about far too wide: his own arms, and the swing of a jump on them in emptyArms)
    if (this.onGround && hs > 1 && !this.kicking() && !this.move && Math.floor(this.gaitPhase * 2) !== Math.floor(prevPh * 2)) this.onStep?.(this, hs);
    return hs;
  }

  /* ───────────── spine pitch, rifle placement, arm IK, grip ───────────── */
  pose(dt) {
    if (dt > 0) for (const h of [this.rig.lHand, this.rig.rHand]) { h.userData.frame = (h.userData.frame ?? 0) + 1; h.userData.call = 0; }
    const rig = this.rig;
    this.root.position.copy(this.pos);
    // walking up a step the physics snaps the feet's height at once: let the body follow it over a few frames
    // (the leading foot is put on the step by plantFeet), unless a one-shot move is carrying him
    this.visY = this.move || !this.onGround || Math.abs(this.pos.y - this.visY) > 0.6 ? this.pos.y : damp(this.visY, this.pos.y, 9, dt);
    this.root.position.y = this.visY + this.hopLag(dt);
    this.root.rotation.y = this.yaw;
    this.kickBody();
    this.root.updateMatrixWorld(true);
    // strafing / backing while aiming: the legs go the way he is going, the chest stays on the target (the clip only walks
    // forward, so a sidestep would otherwise be a skate). Backwards is the same gait run in reverse (see animate).
    {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), hsp = Math.hypot(this.vel.x, this.vel.z);
      const fwdS = this.vel.x * fx + this.vel.z * fz, latS = this.vel.x * fz - this.vel.z * fx;
      let a = Math.atan2(latS, fwdS);
      if (fwdS < -0.35 * hsp) a -= Math.sign(a || 1) * Math.PI;                  // backing: reversed gait, legs fold to ±90°
      if (this.kicking()) { this.feetYaw = this.yaw; this.stepping = false; }      // a kick: the clip's own hips, no standing twist on top
      const going = this.onGround && hsp > 0.5 && !this.move;
      if (going) this.feetYaw = this.yaw;
      if (this.feetYaw === undefined) this.feetYaw = this.yaw;
      if (going) {
        // the 8-way clips go the way he goes by themselves: the hips stay square to the body
        this.legYaw = damp(this.legYaw ?? 0, this.loco ? 0 : clamp(a * 0.9, -1.2, 1.2), 9, dt);
      } else if (this.onGround && !this.move) {
        // standing and turning: the feet stay where they are and the body twists above them; past ~40° he steps round
        const d = wrapAngle(this.yaw - this.feetYaw);
        if (Math.abs(d) > 0.7) this.stepping = true;
        if (this.stepping) { this.feetYaw += d * (1 - Math.exp(-10 * dt)); if (Math.abs(d) < 0.1) this.stepping = false; }
        this.legYaw = wrapAngle(this.feetYaw - this.yaw);
      } else { this.legYaw = damp(this.legYaw ?? 0, 0, 9, dt); this.feetYaw = this.yaw; }
      if ((this.freeL ?? 0) > 0.5) { const f = this.legs.map((l) => l.fs?.dy ?? 0); this.feetYaw = this.yaw; this.stepping = false; this.freeYaw = damp(this.freeYaw ?? 0, clamp((f[0] + f[1]) * 0.3, -0.5, 0.5), 12, dt); this.goYaw = damp(this.goYaw ?? 0, hsp > 0.3 && going ? clamp(a, -1.571, 1.571) : 0, 8, dt); this.legYaw = this.freeYaw * (1 - (this.kGo ?? 0)) + this.goYaw * 0.52; this.goRest = this.goYaw * 0.48; } else { this.goYaw = 0; this.goRest = damp(this.goRest ?? 0, 0, 12, dt); }      // (standFeet turns them; the pelvis goes half way with the feet)
      if (Math.abs(this.legYaw) > 0.01) {
        rotateBoneWorld(rig.hips, UP, this.legYaw);
        for (const s of rig.spine) rotateBoneWorld(s, UP, -this.legYaw / 3);       // the chest keeps facing the aim
        this.root.updateMatrixWorld(true);
      }
    }
    this.moveHips(dt);
    this.plantFeet(dt);
    this.hipsDrop = this.crouchK * Math.max(0, this.hipsH - (rig.hips.getWorldPosition(_v).y - this.root.position.y));   // (crouched only)
    const kickLean = this.kickLeg(dt);

    const by = this.yaw;
    const bodyF = new THREE.Vector3(Math.sin(by), 0, Math.cos(by));
    const bodyR = new THREE.Vector3(-Math.cos(by), 0, Math.sin(by));
    const leftAxis = new THREE.Vector3(Math.cos(by), 0, -Math.sin(by));
    const w = this.aim;

    // lean into the acceleration (forward when picking up speed, back when braking), a little more at a run
    const dvF = ((this.vel.x - (this.prevVel?.x ?? this.vel.x)) * bodyF.x + (this.vel.z - (this.prevVel?.z ?? this.vel.z)) * bodyF.z) / Math.max(dt, 1e-3);
    (this.prevVel ??= new THREE.Vector3()).copy(this.vel);
    this.leanAcc = damp(this.leanAcc ?? 0, this.onGround ? clamp(dvF * 0.011, -0.16, 0.2) : 0, 5, dt);
    // subtle idle breathing in chest & low-ready rifle (fades out when aiming or running)
    this.breathT = (this.breathT ?? Math.random() * 6.28) + dt;
    const idleK = (1 - w) * (1 - clamp(this.runW || 0, 0, 1));
    const breath = Math.sin(this.breathT * 1.55) * idleK;
    // aiming up at a roof he raises the rifle and his head; the back takes only a part of it (with all of it he stood bent backwards, chest out)
    const aimP = Math.asin(clamp(this.aimDir.y, -1, 1)) * w, spineP = aimP > 0 ? Math.min(aimP * 0.45, 0.2) : aimP;
    const pitch = spineP - this.leanAcc * (1 - 0.6 * w) - breath * 0.014;
    const tb = this.tossBody();
    // the pack's run is bent 27° forward, as if under fire: up by 13°, the head still looking where it did
    const tall = 0.23 * clamp(this.runW || 0, 0, 1) * (1 - w) * (1 - (this.freeW ?? 0));
    if (tall > 0.002) rotateBoneWorld(this.neck ?? rig.head, leftAxis, tall);
    // his own bearing: the trunk's lean, and its roll over the leg he stands on; the head stays level
    const mn = this.manner, easy = mn ? (1 - w) * (1 - clamp(this.runW || 0, 0, 1)) * (1 - this.crouchK) * (this.move || this.kicking() ? 0 : 1) : 0;
    const fw = this.freeW ?? 0, own = this.ownW = damp(this.ownW ?? 0, easy * (1 - fw), 8, dt), fast = this.fastW = damp(this.fastW ?? 0, this.onGround && !this.move ? smooth(clamp((Math.hypot(this.vel.x, this.vel.z) - 2.5) / 1.9, 0, 1)) * fw * (1 - w) : 0, 5, dt), lean = (mn ? mn.lean * own : 0) + 0.14 * fast;      // (running without a rifle he leans into it, not bolt upright like a man on a stair)
    if (fast > 0.01) rotateBoneWorld(this.neck ?? rig.head, leftAxis, -0.1 * fast);
    if (mn && own > 0.002) {
      const roll = mn.sway * (this.mannerW ?? 0) * own * Math.sin((this.gaitPhase + 0.02) * Math.PI * 2);      // (left foot down at 0: over it till 0.5)
      for (const s of rig.spine) rotateBoneWorld(s, bodyF, -roll / 3);
      rotateBoneWorld(this.neck ?? rig.head, bodyF, roll * 0.7); rotateBoneWorld(this.neck ?? rig.head, leftAxis, -lean * 0.7);
    }
    for (const s of rig.spine) { rotateBoneWorld(s, leftAxis, -(pitch + tall + kickLean + tb.lean - lean) / 3); if (tb.twist) rotateBoneWorld(s, UP, tb.twist / 3); }
    this.straighten(leftAxis, dt);
    // bladed stance: the support shoulder comes forward (more when aiming), and its collarbone reaches forward too —
    // with the butt in the right shoulder the left hand could not otherwise reach the handguard
    // where the clip points the head (its neck already steadies the head against the stride); restored at the end
    if (this.hopping) {      // the jumps fold him over the knees on landing: not past 22°
      const h = rig.hips.getWorldPosition(new THREE.Vector3()), n = (this.neck ?? rig.head).getWorldPosition(new THREE.Vector3()).sub(h), a = Math.atan2(n.dot(bodyF), n.y), over = Math.max(0, a - 0.38) * 0.75 * this.move.w;
      if (over > 0.004) { for (const b of rig.spine) rotateBoneWorld(b, leftAxis, -over / 3); this.root.updateMatrixWorld(true); }
    }
    if (this.kickClip && this.kicking()) {      // kicking he leans back, but not till he falls over
      const h = rig.hips.getWorldPosition(new THREE.Vector3()), n = (this.neck ?? rig.head).getWorldPosition(new THREE.Vector3()).sub(h), over = Math.max(0, -Math.atan2(n.dot(bodyF), n.y) - 0.1 - 0.13 * (this.kickPhase()?.ext ?? 0)) * 0.9;
      if (over > 0.004) { for (const b of rig.spine) rotateBoneWorld(b, leftAxis, over / 3); this.root.updateMatrixWorld(true); }
      {      // and he looks at what he kicks, not at the sky
        const hf = _cw1.set(0, 0, 1).applyQuaternion(rig.head.getWorldQuaternion(_q3)), up = Math.asin(clamp(hf.y, -1, 1)) + 0.12;
        if (up > 0.01) { const k = up * smooth(clamp(Math.min(this.kickT, this.kickClip.dur - this.kickT) / 0.3, 0, 1)); rotateBoneWorld(this.neck ?? rig.head, leftAxis, k * 0.6); rotateBoneWorld(rig.head, leftAxis, k * 0.4); }
      }
    }
    const headYaw0 = this.tossPose() && this.tossHead !== undefined ? this.tossHead : boneYaw(rig.head), leapW = this.hopping ? this.move.w * (1 - fw) : 0;
    // a rifle held in both hands stops the shoulders swinging: cancel most of the walk/run cycle's chest yaw first
    {
      // the chest's own left axis, not the line between the shoulder joints: in the rifle clips the collarbones
      // move with the rifle, and cancelling that as chest yaw twisted the torso and head ±25° every step
      const sl = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.spine[2].getWorldQuaternion(new THREE.Quaternion()));
      sl.y = 0; sl.normalize();
      const swing = Math.atan2(new THREE.Vector3().crossVectors(leftAxis, sl).y, leftAxis.dot(sl));
      // only part of it: a man carrying a rifle still turns his shoulders a little with each step (a fully held chest
      // reads as a mannequin); aiming steadies it
      rotateBoneWorld(rig.spine[2], UP, -lerp(lerp(mn ? lerp(0.45, mn.swing, own) : 0.45, 0.85, w), 0.95, leapW) * swing * (this.carry === 'shield' ? 1 : 1 - fw));
      // the leaps were made with free arms: their collarbones go with the arms, a man with a rifle keeps them on it (his left hand came off the handguard)
      const sho = [rig.lArm.parent, rig.rArm.parent]; if (!this.move) this.shoKeep = sho.map((b, i) => (this.shoKeep?.[i] ?? new THREE.Quaternion()).copy(b.quaternion)); else if (leapW > 0 && this.shoKeep) sho.forEach((b, i) => { b.quaternion.slerp(this.shoKeep[i], leapW); b.updateMatrixWorld(true); });
    }
    const tw = [0.16, 0.2, 0.3].map((x) => x * (1 - fw));        // spine1 / spine2 twist at low ready, left collarbone forward
    const wt = w * (1 - fw); rotateBoneWorld(rig.spine[1], UP, -lerp(tw[0], 0.22, wt));
    rotateBoneWorld(rig.spine[2], UP, -lerp(tw[1], 0.26, wt));
    rotateBoneWorld(rig.lArm.parent, UP, -tw[2]);
    const chest = rig.spine[2].getWorldPosition(new THREE.Vector3());
    if (fw > 0.01) {      // the free clips let the collarbones sag 35–50° below level (bind: 13°): bottle shoulders, and the sleeve heads stood out like pads
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.spine[2].getWorldQuaternion(new THREE.Quaternion()));      // the chest's own up: a bent man keeps his shoulders where they are on him
      for (const arm of [rig.lArm, rig.rArm]) {
        const sho = arm.parent, q = arm.getWorldQuaternion(new THREE.Quaternion()), d = arm.getWorldPosition(new THREE.Vector3()).sub(sho.getWorldPosition(new THREE.Vector3())).normalize();
        const down = Math.asin(clamp(-d.dot(up), -1, 1));
        if (down > 0.3) rotateBoneWorld(sho, new THREE.Vector3().crossVectors(d, up).normalize(), (down - 0.3) * fw);      // at most 17° below level
        setBoneWorldQuat(arm, q);
      }
    }
    if (fw > 0) this.freeArm = [rig.rArm, rig.rFore, rig.rHand, rig.lArm, rig.lFore, rig.lHand].map((b, i) => (this.freeArm?.[i] ?? new THREE.Quaternion()).copy(b.quaternion));      // his arms as the clip has them

    const lowQ = new THREE.Quaternion(), hiQ = new THREE.Quaternion(), gunQ = new THREE.Quaternion();
    // low ready: the butt stays in the right shoulder pocket, the muzzle drops forward-down and a little across the
    // body. Running pulls it in tighter; kick/toss weights are smoothly damped so the rifle never snaps in the hands.
    const run = this.runRifleW = damp(this.runRifleW ?? 0, this.runW || 0, 10, dt);
    const stockLen = RIFLE.stock * this.rifle.scale.x;
    const rSh = rig.rArm.getWorldPosition(new THREE.Vector3());
    const lSh = rig.lArm.getWorldPosition(new THREE.Vector3());
    const pocket = new THREE.Vector3().copy(rSh).addScaledVector(bodyR, -0.04).addScaledVector(UP, -0.05).addScaledVector(bodyF, lerp(0.09, 0.07, run) + (mn?.out ?? 0) * own);
    // muzzle forward and down (not at the boots), angled a little in toward the support side
    const lp = [0.4, 0.5, 0.25, 0.4];   // down angle stand→run, inward angle stand→run (rad)
    // kicking: the rifle comes up across the chest, muzzle high (out of the bars, out of the knee's way)
    const kw = this.kickRifleW = damp(this.kickRifleW ?? 0, this.kickPhase()?.up ?? 0, 14, dt);
    let dn = lerp(lerp(lp[0], lp[1], run) + (mn?.down ?? 0) * own, -0.1, kw), inn = lerp(lerp(lp[2], lp[3], run) + (mn?.inn ?? 0) * own, 0.5, kw);
    // a fireman's nozzle (vpad_crew.js): held at the ribs and pointed where the water goes, not down like a rifle at rest; he looks after it
    const hz = this.hose, zw = hz ? hz.w : 0; if (zw > 0.01) { dn = lerp(dn, -hz.up, zw); inn = lerp(inn, 0.1, zw); pocket.addScaledVector(UP, -0.2 * zw).addScaledVector(bodyF, 0.03 * zw); rotateBoneWorld(this.neck ?? rig.head, leftAxis, -0.25 * hz.look * zw); rotateBoneWorld(rig.head, leftAxis, -0.35 * hz.look * zw); }
    // waiting longer, the rifle sinks (its weight), and comes up again as soon as he goes, aims or turns
    const wl = this.waitLow = damp(this.waitLow ?? 0, (this.calmT ?? 0) > 3.5 && !zw && !(this.reload > 0) ? 1 : 0, (this.calmT ?? 0) > 3.5 ? 1.1 : 6, dt) * (1 - w); dn += 0.2 * wl * (1 - kw); pocket.addScaledVector(UP, -0.035 * wl);
    const lowDir = new THREE.Vector3().addScaledVector(bodyF, Math.cos(dn) * Math.cos(inn)).addScaledVector(leftAxis, Math.cos(dn) * Math.sin(inn)).addScaledVector(UP, -Math.sin(dn)).normalize();
    if (kw > 0.004) {      // a kick leans the chest back and turns it: the rifle goes with the chest, across it, or the left hand could not reach it and flew up beside his head
      const cq = rig.spine[2].getWorldQuaternion(_q3), cF = new THREE.Vector3(0, 0, 1).applyQuaternion(cq), cL = new THREE.Vector3(1, 0, 0).applyQuaternion(cq), cU = new THREE.Vector3(0, 1, 0).applyQuaternion(cq), k = smooth(clamp(kw * 1.15, 0, 1));
      lowDir.lerp(_v.copy(cF).multiplyScalar(0.5).addScaledVector(cU, 0.12).addScaledVector(cL, 0.86).normalize(), k).normalize(); pocket.lerp(_v.copy(rSh).addScaledVector(cL, 0.02).addScaledVector(cU, -0.22).addScaledVector(cF, 0.17), k);
    }
    const lowPos = new THREE.Vector3().copy(pocket).addScaledVector(lowDir, stockLen);
    lowPos.addScaledVector(UP, 0.018 * run * Math.sin(this.stepPhase * Math.PI * 2) + 0.004 * breath);
    // the rifle has weight and he goes: it swings a little with every step, and waiting it never lies quite still
    const gp = (this.gaitPhase ?? 0) * Math.PI * 2, gk = (this.kMoveS ?? 0) * lerp(0.35, 1, run) * (this.onGround ? 1 : 0.3), lt = this.shiftT ?? 0, dr = (f, a) => Math.sin(lt * f + a) * 0.6 + Math.sin(lt * f * 1.63 + a * 1.9) * 0.4;
    lowPos.addScaledVector(leftAxis, 0.022 * gk * Math.sin(gp) + 0.006 * dr(0.7, 1)).addScaledVector(bodyF, 0.018 * gk * Math.sin(gp * 2 + 0.8)).addScaledVector(UP, 0.007 * dr(1.1, 3) - 0.008 * gk * Math.cos(gp * 2));
    lowDir.addScaledVector(leftAxis, 0.075 * gk * Math.sin(gp + 0.4) + 0.03 * dr(0.45, 2)).addScaledVector(UP, 0.05 * gk * Math.sin(gp * 2 + 1.2) + 0.028 * dr(0.37, 5)).normalize();
    lookQuat(lowQ, lowDir);
    lowQ.multiply(_q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.18 * run));     // slight cant toward the chest when running
    // the butt sits in the pocket just in front of and inside the REAL right shoulder joint (after the torso twist),
    // never at a point fixed to the unturned body (the twist swings the shoulder back and the stock went through it)
    const shoulder = new THREE.Vector3().copy(rSh).addScaledVector(bodyF, 0.07).addScaledVector(UP, 0.0).addScaledVector(bodyR, -0.03);   // butt up in the pocket, the sights near eye level
    const hiDir = _v.subVectors(this.aimPoint, shoulder).normalize();
    if (hiDir.dot(bodyF) < 0.2) hiDir.copy(this.aimDir);
    // looked round faster than the body turns, the rifle stays before his chest: not past 60° to the left of it, 40° to the right (it pointed back behind him, the arm with it)
    { const h = Math.hypot(hiDir.x, hiDir.z), a = Math.atan2(hiDir.dot(leftAxis), hiDir.dot(bodyF)), to = clamp(a, -0.7, 1.05); this.gunYaw = damp(this.gunYaw ?? to, to, 16, dt); const g = Math.abs(a - to) > 1e-3 || Math.abs(this.gunYaw - to) > 0.25 ? this.gunYaw : to;
      if (g !== a && h > 0.01) { const y = hiDir.y; hiDir.copy(bodyF).multiplyScalar(Math.cos(g)).addScaledVector(leftAxis, Math.sin(g)).setY(0).normalize().multiplyScalar(h); hiDir.y = y; hiDir.normalize(); } else this.gunYaw = to; }
    const hiPos = new THREE.Vector3().copy(shoulder).addScaledVector(hiDir, RIFLE.stock * this.rifle.scale.x).addScaledVector(UP, this.aimLift ?? 0);      // (up to the eye by what the cheek weld was short of, below)
    lookQuat(hiQ, hiDir);

    const aimEff = w * (1 - kw * 0.85);
    const gunPos = new THREE.Vector3().lerpVectors(lowPos, hiPos, aimEff);
    gunQ.slerpQuaternions(lowQ, hiQ, aimEff);
    const fwdNow = new THREE.Vector3(0, 0, 1).applyQuaternion(gunQ);
    gunPos.addScaledVector(fwdNow, -0.06 * this.recoil);
    gunQ.multiply(_q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.12 * this.recoil));

    const reloadT = this.reload > 0 ? 1 - this.reload / CFG.reloadTime : -1;
    if (reloadT >= 0) {
      gunQ.multiply(_q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.5 * Math.sin(Math.PI * reloadT)));
      gunPos.addScaledVector(UP, 0.05 * Math.sin(Math.PI * reloadT));
    }
    if (this.gunPull) gunPos.add(this.gunPull);
    this.rifle.position.copy(gunPos);
    this.rifle.quaternion.copy(gunQ);
    this.rifle.updateMatrixWorld(true);

    const gF = new THREE.Vector3(0, 0, 1).applyQuaternion(gunQ);
    const gU = new THREE.Vector3(0, 1, 0).applyQuaternion(gunQ);
    const gL = new THREE.Vector3(1, 0, 0).applyQuaternion(gunQ);
    const R = (x, y, z) => this.rifle.localToWorld(new THREE.Vector3(x, y, z));
    // Hands are placed by where the KNUCKLES go on the rifle (measured from the rifle mesh, rifle-local units), the
    // wrist is then the knuckles minus the hand's own length along the hand axis, and the palm turns to face the part
    // it holds. Pistol grip: z −0.06…+0.03, down to y −0.12. Handguard: z 0.2…0.45, y −0.023…0.087, x ±0.026.
    // right hand: like holding a pistol — the hand axis continues the forearm (forward, a little down, wrist out to
    // the right of the stock), the middle knuckle at the front-right of the grip half way down, palm on its right side
    const rDir = new THREE.Vector3().addScaledVector(gF, 0.9).addScaledVector(gU, -0.35).addScaledVector(gL, 0.25).normalize();
    const rK = R(-0.026, -0.06, 0.015);
    const rT = rK.clone().addScaledVector(rDir, -this.handLen.Right);
    const rPalm = gL;                                                                    // palm on the grip's right side
    // support hand: palm up under the handguard, fingers across to its right side; as far forward as the arm reaches
    const lDir = new THREE.Vector3().addScaledVector(gF, 0.55).addScaledVector(gL, -0.65).addScaledVector(gU, 0.3).normalize();
    const lS0 = rig.lArm.getWorldPosition(new THREE.Vector3());
    const lT = new THREE.Vector3();
    for (let z = lerp(0.36, 0.3, w); ; z -= 0.01) {
      lT.copy(R(-0.028, -0.03, z)).addScaledVector(lDir, -this.handLen.Left);
      if (z <= 0.2 || lT.distanceTo(lS0) <= REACH) break;
    }
    {      // still out of reach: he draws the rifle in to him
      const P = this.gunPull ??= new THREE.Vector3(), d = lT.distanceTo(lS0) + P.length() * 0.9 - REACH; if (d > 0.002 || P.lengthSq() > 1e-7) { _v.subVectors(lS0, lT).normalize().multiplyScalar(clamp(d, 0, 0.14)); P.lerp(_v, 1 - Math.exp(-16 * dt)); }
    }
    const lPalm = new THREE.Vector3().addScaledVector(gU, 1).addScaledVector(gL, -0.3);   // palm up against the handguard
    if (reloadT >= 0) {
      // round the magazine from below, down to the pouch with the fingers in it, back up with the full one, the bolt side, the handguard
      const mDir = new THREE.Vector3().addScaledVector(gU, 0.62).addScaledVector(gL, -0.42).addScaledVector(gF, 0.5).normalize(), mPalm = gL.clone().negate().addScaledVector(gF, -0.25), pDir = new THREE.Vector3(0, -1, 0).addScaledVector(bodyF, 0.25).normalize(), pPalm = leftAxis.clone().negate();
      const mag = this.rifle.localToWorld(RIFLE.mag.clone().add(new THREE.Vector3(0.012, -0.04, -0.01))).addScaledVector(mDir, -this.handLen.Left * 0.85);
      const pouch = new THREE.Vector3().copy(this.pos).addScaledVector(UP, 1.0 - this.hipsDrop).addScaledVector(leftAxis, 0.2).addScaledVector(bodyF, 0.1);
      const k = reloadT, l0 = lT.clone(), d0 = lDir.clone(), p0 = lPalm.clone(), S = (a, b) => smooth(clamp((k - a) / (b - a), 0, 1)), m = S(0, 0.2) * (1 - S(0.85, 1)), u = S(0.23, 0.44) * (1 - S(0.5, 0.72));      // m: at the magazine, u: down at the pouch
      const q = u * m; lT.lerp(mag, m).lerp(pouch, q).addScaledVector(leftAxis, 0.05 * Math.sin(Math.PI * q)); lDir.lerp(mDir, m).lerp(pDir, q).normalize(); lPalm.lerp(mPalm, m).lerp(pPalm, q).normalize();
      if (k > 0.7 && k < 0.8) lT.addScaledVector(gU, 0.018 * Math.sin((k - 0.7) / 0.1 * Math.PI));      // driven home
    }
    // a lob with the left hand (tear gas): off the handguard, back past the ear, over and forward; the rifle stays in the right
    if (this.throwT !== undefined && this.throwT < TOSS.T && !freeClip('FToss')) {
      // off the handguard to the pouch on the left hip, the can back behind the shoulder, over the top and out in front of
      // the face (released there), the hand on across the body, back to the rifle
      const k = this.throwT / TOSS.T, sh = rig.lArm.getWorldPosition(new THREE.Vector3()), s = (a, b) => smooth(clamp((k - a) / (b - a), 0, 1));
      const pouch = new THREE.Vector3().copy(this.pos).addScaledVector(UP, 0.98 - this.hipsDrop).addScaledVector(leftAxis, 0.17).addScaledVector(bodyF, 0.1);
      const back = sh.clone().addScaledVector(bodyF, -0.3).addScaledVector(UP, 0.14).addScaledVector(leftAxis, 0.14);
      const top = sh.clone().addScaledVector(bodyF, 0.08).addScaledVector(UP, 0.42).addScaledVector(leftAxis, 0.02);
      // (on the chest camera the arm goes by wide of the lens instead of through it)
      const wide = this.firstPerson ? 0.22 : 0;
      const out = sh.clone().addScaledVector(bodyF, 0.42).addScaledVector(UP, 0.28).addScaledVector(leftAxis, wide);
      const fol = sh.clone().addScaledVector(bodyF, 0.3).addScaledVector(UP, -0.36).addScaledVector(bodyR, 0.24 - wide * 1.6);
      const l0 = lT.clone();
      if (k < 0.2) lT.copy(l0).lerp(pouch, s(0, 0.2));
      else if (k < 0.48) lT.copy(pouch).lerp(back, s(0.2, 0.48));
      else if (k < 0.6) { const t = (k - 0.48) / 0.12; lT.copy(back).multiplyScalar((1 - t) * (1 - t)).addScaledVector(top, 2 * t * (1 - t)).addScaledVector(out, t * t); }
      else if (k < 0.78) lT.copy(out).lerp(fol, s(0.6, 0.78));
      else lT.copy(fol).lerp(l0, s(0.78, 1));
      if (k < 0.2) { lDir.lerp(UP.clone().negate(), s(0, 0.2)).normalize(); }
      else if (k < 0.6) { lDir.copy(bodyF).multiplyScalar(-0.3).addScaledVector(UP, 1).normalize(); lPalm.copy(bodyF); }
      else if (k < 0.78) { lDir.copy(bodyF).addScaledVector(UP, -0.4).normalize(); lPalm.copy(UP).negate(); }
      if (this.can && k < TOSS.release) this.can.position.copy(lT).addScaledVector(lDir, this.handLen.Left * 1.05);
    }
    // climbing: the support hand leaves the handguard for the ledge, palm down on the top just past the edge
    const hw = this.handOnLedge();
    if (hw > 0) {
      const m = this.move, F = m.F;
      const onTop = new THREE.Vector3().copy(m.from).addScaledVector(F, m.L.edge + 0.1).addScaledVector(leftAxis, 0.2);
      onTop.y = m.from.y + m.H + 0.045;
      onTop.addScaledVector(F, -this.handLen.Left * 0.85);
      lT.lerp(onTop, hw);
      lDir.lerp(F, hw).normalize();
      const side = leftAxis.clone().negate().addScaledVector(UP, 0.15); if (hw < 0.5) lPalm.lerp(side, hw * 2).normalize(); else lPalm.copy(side).lerp(_v.set(0, -1, 0), hw * 2 - 1).normalize();      // the palm turns over through "thumb up" (straight from up to down it had no way to go and flipped in one frame)
    }
    // tactical hand signal with the left hand (halt = raised fist, move = forward wave); rifle stays steady in right hand
    const sigT = this.sigT;
    const sigOn = sigT !== undefined && sigT < SIG_T && reloadT < 0 && !(this.throwT !== undefined && this.throwT < TOSS.T) && hw <= 0;
    if (sigOn) {
      const k = sigT / SIG_T, sw = this.carry === 'empty' ? 1 : smooth(clamp(k / 0.3, 0, 1)) * (1 - smooth(clamp((k - 0.66) / 0.34, 0, 1)));
      const sh = rig.lArm.getWorldPosition(new THREE.Vector3()), wide = this.firstPerson ? 0.14 : 0;
      const wave = this.sigKind === 'move' ? smooth(clamp((k - 0.28) / 0.4, 0, 1)) : 0;
      const sigPos = sh.clone()
        .addScaledVector(bodyF, lerp(0.16, 0.36, wave))
        .addScaledVector(UP, this.sigKind === 'halt' ? 0.28 : lerp(0.24, 0.06, wave))
        .addScaledVector(leftAxis, 0.16 + wide);
      lT.lerp(sigPos, sw);
      lDir.lerp(this.sigKind === 'halt' ? UP : _v.copy(bodyF).addScaledVector(UP, lerp(0.6, -0.2, wave)).normalize(), sw).normalize();
      { const f = lDir.dot(bodyF), u = lDir.dot(UP); lPalm.lerp(_v.copy(bodyF).multiplyScalar(Math.max(u, 0)).addScaledVector(UP, -Math.max(f, 0)).addScaledVector(leftAxis, -0.15), sw).normalize(); }      // (the palm forward while the hand is up, down as it goes forward: both along him it had no way to face, and spun)
    }
    const rS = rig.rArm.getWorldPosition(new THREE.Vector3());
    const lS = rig.lArm.getWorldPosition(new THREE.Vector3());
    // elbows hang down and close to the body (no chicken wing); aiming lifts the right elbow a little, running tucks both
    const tuck = run * (1 - w);
    const rPole = new THREE.Vector3().copy(rS).addScaledVector(UP, -0.8).addScaledVector(bodyR, lerp(0.25, 0.13, tuck) + 0.22 * w + (mn?.out ?? 0) * own * 5).addScaledVector(bodyF, -0.12);
    const lPole = new THREE.Vector3().copy(lS).addScaledVector(UP, -0.8).addScaledVector(leftAxis, lerp(0.23, 0.11, tuck)).addScaledVector(bodyF, 0.05);
    solveArm(rig.rArm, rig.rFore, rig.rA, rig.rB, rT, rPole);
    // a wrist bends some 40 degrees, no more: past that the hand turns after the forearm, its knuckles staying on the grip
    for (let i = 0; i < 3; i++) {
      const fd = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.rFore.getWorldQuaternion(new THREE.Quaternion())), over = Math.acos(clamp(fd.dot(rDir), -1, 1)) - 0.7;
      if (over < 0.02) break;
      rDir.applyQuaternion(_q.setFromAxisAngle(_v.crossVectors(rDir, fd).normalize(), over)); rT.copy(rK).addScaledVector(rDir, -this.handLen.Right);
      solveArm(rig.rArm, rig.rFore, rig.rA, rig.rB, rT, rPole);
    }
    if (this.throwT !== undefined && this.throwT < TOSS.T && !freeClip('FToss')) {                          // the elbow: up and out for the wind-up and the throw, down after
      const k = this.throwT / TOSS.T, upW = smooth(clamp((k - 0.18) / 0.2, 0, 1)) * (1 - smooth(clamp((k - 0.6) / 0.12, 0, 1)));
      lPole.lerp(lS.clone().addScaledVector(UP, 0.55).addScaledVector(leftAxis, 0.5).addScaledVector(bodyF, -0.25), upW);
    } else if (sigOn) {
      const k = sigT / SIG_T, sw = this.carry === 'empty' ? 1 : smooth(clamp(k / 0.3, 0, 1)) * (1 - smooth(clamp((k - 0.66) / 0.34, 0, 1)));
      lPole.lerp(lS.clone().addScaledVector(UP, -0.25).addScaledVector(leftAxis, 0.45).addScaledVector(bodyF, 0.1), sw);
    }
    if (hw > 0) lPole.lerp(lS.clone().addScaledVector(bodyF, -0.7).addScaledVector(leftAxis, 0.45).addScaledVector(UP, -0.15), smooth(clamp(hw * 1.6, 0, 1)));      // leaning on the ledge the elbow points back and out (straight below him it had no side to go to and swung round)
    solveArm(rig.lArm, rig.lFore, rig.lA, rig.lB, lT, lPole);

    orientHand(rig.rHand, rDir, rPalm, this.palm.Right);
    orientHand(rig.lHand, lDir, lPalm, this.palm.Left);
    const tpA = this.tossPose(); if (tpA) {      // the arm as it was recorded
      for (const [n, b] of [['LeftShoulder', rig.lArm.parent], ['LeftArm', rig.lArm], ['LeftForeArm', rig.lFore], ['LeftHand', rig.lHand]]) limbMix(b.quaternion, tpA.P, BONES.indexOf(n), tpA.w);
      rig.lArm.parent.updateMatrixWorld(true); if (this.can && this.throwT / TOSS.T < TOSS.release) {      // the can across the palm, in the fist (it stood on his fingertips); he has it from the pouch at his side
        const q = rig.lHand.getWorldQuaternion(new THREE.Quaternion()), f = new THREE.Vector3(0, 1, 0).applyQuaternion(q), n = this.palm.Left.clone().applyQuaternion(q); n.addScaledVector(f, -n.dot(f)).normalize(); const y = new THREE.Vector3().crossVectors(n, f);
        this.can.position.copy(rig.lHand.getWorldPosition(_v)).addScaledVector(f, this.handLen.Left * 0.88).addScaledVector(n, 0.042); this.can.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, y, new THREE.Vector3().crossVectors(f, y))); this.can.visible = this.root.visible && this.throwT > 0.1; }
    }
    const tossing = this.throwT !== undefined && this.throwT < TOSS.T;
    this.grip(reloadT >= 0 ? lerp(1, 0.62, clamp(Math.sin(Math.PI * reloadT) * 3, 0, 1)) : tossing ? (this.tossDone ? Math.max(0.15, 0.85 - (this.throwT - TOSS.T * TOSS.release) * 9) : 0.85) : sigOn ? (this.sigKind === 'halt' ? 1 : 0.15) : 1 - 0.8 * hw, 1);
    if (this.carry === 'shield') { this.guardK = (this.guardK ?? 0) + ((this.guard ?? 0) - (this.guardK ?? 0)) * (1 - Math.exp(-16 * dt)); this.shieldArms(bodyF, bodyR, leftAxis, chest); }      // quick, but not in one frame (a stone on the shield jerked his arm by 44°)
    if (this.carry === 'empty' || this.carry === 'tool') this.emptyArms(bodyF, bodyR, leftAxis, (sigOn && sigT < SIG_T * 0.68) || tossing, dt);      // (with nothing in his hands the arm goes from its rest straight into the sign and back, not by way of holding a rifle)

    // the chest twists above (swing cancel, bladed stance) carry the head with them: at low ready turn it back to
    // where the clip had it, so it faces the way he walks instead of wagging with every step; aiming keeps it on the sights
    let dh = headYaw0 - boneYaw(rig.head);
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    if (w < 0.99) rotateBoneWorld(rig.neck, UP, dh * (1 - w));
    const fo = this.focusK = damp(this.focusK ?? 0, this.swing > 0 || (this.guardK ?? 0) > 0.2 || (this.work?.k ?? 0) > 0.3 ? 1 : 0, 8, dt); if (fo > 0.01) { const d = wrapAngle(this.yaw - boneYaw(rig.head)) * fo; rotateBoneWorld(rig.neck, UP, d * 0.55); rotateBoneWorld(rig.head, UP, d * 0.45); }      // hitting, covering himself or at work he keeps his eyes on it (the clip looked about)
    // …and up: the Pro Rifle Pack's clips bow the head to a rifle at the eye; with the rifle low he looks where he goes
    // (a little below level), not at his boots. Only ever raises a lowered head; aiming leaves it to the cheek weld below.
    if (w < 0.99) {
      const hf = _cw1.set(0, 0, 1).applyQuaternion(rig.head.getWorldQuaternion(_q3));
      const lift = Math.min(0.7, Math.max(0, -0.1 - Math.asin(clamp(hf.y, -1, 1)))) * 0.9 * (1 - w);
      if (lift > 0.005) { rotateBoneWorld(rig.neck, leftAxis, -lift * 0.6); rotateBoneWorld(rig.head, leftAxis, -lift * 0.4); }
    }
    if (w > 0.01) rotateBoneWorld(rig.neck, leftAxis, -pitch * 0.25 - (aimP - spineP) * 0.8);
    if (Math.abs(this.lookYaw) > 0.001) rotateBoneWorld(rig.neck, UP, this.lookYaw);
    if (this.lookUp !== undefined) {      // the height he looks at (radians above level), whatever the clip does with the head: a man spoke to the ground in front of him
      this.lookU = damp(this.lookU ?? 0, this.lookUp ?? 0, 5, dt); this.lookUK = damp(this.lookUK ?? 0, this.lookUp === null ? 0 : 1, 4, dt); const hf = _cw1.set(0, 0, 1).applyQuaternion(rig.head.getWorldQuaternion(_q3)), d = clamp(this.lookU - Math.asin(clamp(hf.y, -1, 1)), -0.7, 0.7) * this.lookUK * (1 - w), ax = _cw2.set(hf.z, 0, -hf.x).normalize();
      rotateBoneWorld(rig.neck, ax, -d * 0.5); rotateBoneWorld(rig.head, ax, -d * 0.5);
    }
    {      // and with nobody telling him where to look he looks about now and then: the eyes' way first with the head, then the neck
      this.glT = (this.glT ?? 1.5 + Math.random() * 3) - dt; const on = !this.carry && this.idleW > 0.5 && w < 0.05 && Math.abs(this.lookYaw) < 0.05 && !(this.reload > 0);
      if (this.glT <= 0) { this.glT = this.glA ? 2.5 + Math.random() * 4.5 : 1.1 + Math.random() * 1.8; this.glA = this.glA ? 0 : (Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.38); }
      const t = on ? this.glA ?? 0 : 0; this.glV = (this.glV ?? 0) + ((t - (this.glY ?? 0)) * 42 - (this.glV ?? 0) * 13) * dt; this.glY = (this.glY ?? 0) + this.glV * dt; this.glN = damp(this.glN ?? 0, this.glY, 5, dt);
      if (Math.abs(this.glY) + Math.abs(this.glN) > 0.003) { rotateBoneWorld(rig.neck, UP, this.glN * 0.5); rotateBoneWorld(rig.head, UP, this.glY - this.glN * 0.5); }
    }
    // aiming: a cheek weld, not a head held upright above a rifle at chest height. The neck bows and tilts so the
    // right eye comes down behind the rear sight (just above the comb of the stock); capped so it never folds the neck
    if (w > 0.01 && this.carry !== 'shield' && reloadT < 0) {
      const hq = rig.head.getWorldQuaternion(_q3);
      const eye = rig.head.getWorldPosition(_cw1).addScaledVector(_cw2.set(0, 1, 0).applyQuaternion(hq), 0.09).addScaledVector(_cw3.set(0, 0, 1).applyQuaternion(hq), 0.08);
      const want = this.rifle.localToWorld(_cw4.set(0, 0.1, -0.06));
      const piv = rig.neck.getWorldPosition(_cw5);
      const a1 = eye.sub(piv).normalize(), a2 = want.sub(piv).normalize();
      const ang = Math.min(Math.acos(clamp(a1.dot(a2), -1, 1)), 0.34);
      if (ang > 1e-3) {
        const ax = _cw2.crossVectors(a1, a2).normalize();
        rotateBoneWorld(rig.neck, ax, ang * 0.6 * w);
        rotateBoneWorld(rig.head, ax, ang * 0.35 * w);
      }
      // …but he looks along the barrel: the face a hand's breadth below the line of the sights at most (it hung down by 40°, his eyes on the ground
      // in front of him), and what is still missing between the eye and the sight the rifle comes up for
      const gf = _cw2.set(0, 0, 1).applyQuaternion(this.rifle.getWorldQuaternion(_q3)), gp = Math.asin(clamp(gf.y, -1, 1)), hf = _cw1.set(0, 0, 1).applyQuaternion(rig.head.getWorldQuaternion(_q3)), d = clamp(Math.min(gp, gp * 0.68) - 0.12 - Math.asin(clamp(hf.y, -1, 1)), 0, 0.8) * w;
      if (d > 0.002) { const ax = _cw4.set(hf.z, 0, -hf.x).normalize(); rotateBoneWorld(rig.neck, ax, -d * 0.35); rotateBoneWorld(rig.head, ax, -d * 0.65); }
      const h2 = rig.head.getWorldQuaternion(_q3), e2 = rig.head.getWorldPosition(_cw1).addScaledVector(_cw2.set(0, 1, 0).applyQuaternion(h2), 0.09).addScaledVector(_cw3.set(0, 0, 1).applyQuaternion(h2), 0.08), gap = e2.y - this.rifle.localToWorld(_cw4.set(0, 0.1, -0.06)).y;
      if (w > 0.6) this.aimLift = damp(this.aimLift ?? 0, clamp((this.aimLift ?? 0) + gap, 0, 0.085), 6, dt);
    }
    // whatever still jumps in one frame (a hand let go of a ledge, a knee turning over in a climb) is let go over a few tenths of a second (nosnap.js)
    this.easeA ??= easeJumps([rig.lArm.parent, rig.lArm, rig.lFore, rig.lHand, ...(this.carry === 'empty' || this.carry === 'tool' ? [rig.rArm, rig.rFore, rig.rHand] : [])], { top: 0.3, free: 0.12 }); this.easeA(dt);
    this.easeL ??= easeJumps(this.legs.flatMap((l) => [l.up, l.knee, l.foot]), { top: 0.37, free: 0.14, T: 0.2 }); this.easeL(dt);
  }

  /** No weapon (the commander, the guard, the driver): the arms hang beside the body and swing against the legs. `rest`: how he stands when he stands:
      'back' the hands behind him, 'hurt' the left hand holds the right shoulder. */
  emptyArms(bodyF, bodyR, leftAxis, busy, dt) {
    // a sign or a throw with the left hand starts from the hanging arm and comes back to it (the sign was made for a man with a rifle: the arm jumped to it by 53°)
    this.busyK = clamp((this.busyK ?? 0) + (busy ? 1 : -1) * (this.sigT < SIG_T ? 2 : 2.9) * dt, 0, 1); const bk = this.busyK * this.busyK * (3 - 2 * this.busyK), L3 = [this.rig.lArm, this.rig.lFore, this.rig.lHand], made = bk > 0 ? L3.map((b) => b.quaternion.clone()) : null;
    const still = this.rest === 'hurt' ? 1 : this.rest && !busy && !this.says && !(this.reachTo?.flat > 0) && Math.hypot(this.vel.x, this.vel.z) < 0.15 ? 1 : 0; this.restK = clamp((this.restK ?? still) + (still ? 1.1 : -1.8) * dt, 0, 1); const rk = this.restK * this.restK * (3 - 2 * this.restK); if (this.rest) this.restWas = this.rest; const rest = this.restWas;
    const rig = this.rig, foot = (b) => b.getWorldPosition(new THREE.Vector3()), st = this.legs?.length ? clamp(foot(this.legs[0].foot).sub(foot(this.legs[1].foot)).dot(bodyF), -0.7, 0.7) : 0;
    for (const [arm, fore, hand, a, b, side, out, k] of [[rig.rArm, rig.rFore, rig.rHand, rig.rA, rig.rB, 'Right', bodyR, 1], [rig.lArm, rig.lFore, rig.lHand, rig.lA, rig.lB, 'Left', leftAxis, -1]]) {
      const fw = this.freeW ?? 0, tri = [arm, fore, hand], C = fw > 0 ? this.freeArm.slice(side === 'Right' ? 0 : 3, side === 'Right' ? 3 : 6) : null;
      const s = arm.getWorldPosition(new THREE.Vector3()), sw = st * 0.42 * k, L = (a + b) * 0.965;
      const dir = new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(out, 0.20).addScaledVector(bodyF, 0.10 + sw).normalize(), T = s.clone().addScaledVector(dir, L);
      const pole = s.clone().addScaledVector(UP, -0.4).addScaledVector(bodyF, -0.5).addScaledVector(out, 0.25), f = new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(bodyF, 0.18 + sw * 0.6).addScaledVector(out, 0.04).normalize(), p = out.clone().negate().addScaledVector(bodyF, -0.25).normalize();
      const held = rk > 0.001 && rest && (rest !== 'hurt' || side === 'Left');
      if (C) {      // from where the clip has the arm
        const g = tri.map((b) => b.quaternion.clone()); tri.forEach((b, i) => { b.quaternion.copy(g[i]).slerp(C[i], fw); b.updateMatrixWorld(true); }); 
        const vs = Math.hypot(this.vel.x, this.vel.z), ahead = this.hopping ? 0 : fw * smooth(clamp(vs / 1.2, 0, 1)) * lerp(0.13, 0.4, smooth(clamp((vs - 2.4) / 2, 0, 1))) * (held ? 1 - rk : 1);      // (walking, his arms trailed behind him; running they never came past his back)
        if (ahead > 0.002) { rotateBoneWorld(arm, leftAxis, -ahead); hand.updateMatrixWorld(true); }
        rotateBoneWorld(arm, bodyF, -k * 0.045 * fw * (held ? 1 - rk : 1)); hand.updateMatrixWorld(true);      // (the narrower shoulders: a hanging hand stays off the hip)
        const runs = this.hopping ? 0 : fw * smooth(clamp((vs - 2.4) / 2, 0, 1)) * (held ? 1 - rk : 1); if (runs > 0.002) { rotateBoneWorld(fore, UP, -k * 0.32 * runs); hand.updateMatrixWorld(true); }      // (running, his hands crossed in front of his stomach)
        if (this.hopping && !this.move.name.startsWith('Leap')) {      // jumping: the arms go back as he sinks, up and forward as he takes off, down again as he lands
          const m = this.move, t = m.name === 'Hop' ? m.t : m.t < 0.833 ? m.t * 0.62 / 0.833 : 0.62 + (m.t - 0.833) * 0.6, v = keysAt(HOP_ARMS, t, _sw)[0] * m.w * fw * (k > 0 ? 1 : 0.85);
          const cl = freeClip('FStandCalm'); if (cl) { const cp = sampleFree(cl, 0, this.calmP ??= new Float32Array(BONES.length * 4 + 3)), cw = m.w * fw * (1 - 0.6 * clamp(this.kGo ?? 0, 0, 1)); tri.forEach((b, i) => limbMix(b.quaternion, cp, BONES.indexOf(side + ['Arm', 'ForeArm', 'Hand'][i]), cw)); hand.updateMatrixWorld(true); }      // (hands folded in front of him went up before his face)
          rotateBoneWorld(arm, leftAxis, -v); rotateBoneWorld(arm, bodyF, (k > 0 ? -1 : 1) * 0.22 * Math.abs(v)); rotateBoneWorld(fore, leftAxis, -0.55 * Math.max(0, v) - 0.2 * Math.abs(v)); hand.updateMatrixWorld(true);
        }
        if (!held && !(this.reachTo?.w > 0.001 && this.reachTo.side === side)) continue;
        T.copy(hand.getWorldPosition(new THREE.Vector3())); const e = fore.getWorldPosition(new THREE.Vector3()); pole.copy(e).addScaledVector(e.clone().sub(s.clone().add(T).multiplyScalar(0.5)), 2); const hq = hand.getWorldQuaternion(new THREE.Quaternion()); f.set(0, 1, 0).applyQuaternion(hq); p.copy(this.palm[side]).applyQuaternion(hq);
      }
      if (held) {
        const H = rig.hips.getWorldPosition(new THREE.Vector3()), P = new THREE.Vector3(), rf = new THREE.Vector3(), rp = new THREE.Vector3(), first = k > 0 ? 0 : 1;      // (one hand lies on the other)
        if (rest === 'back') {      // the left hand lies with its back on the small of his back, the right one holds it by the wrist from outside
          if (first) { P.copy(H).addScaledVector(bodyF, -0.165).addScaledVector(UP, -0.005).addScaledVector(out, 0.04); rf.copy(out).multiplyScalar(-0.6).addScaledVector(UP, -0.8); rp.copy(bodyF).negate(); }
          else { P.copy(H).addScaledVector(bodyF, -0.21).addScaledVector(UP, 0.015).addScaledVector(out, 0.075); rf.copy(out).multiplyScalar(-0.93).addScaledVector(UP, -0.36); rp.copy(bodyF); }
        }
        else { P.copy(rig.rArm.getWorldPosition(rf)).addScaledVector(bodyF, 0.165).addScaledVector(leftAxis, 0.12).addScaledVector(UP, -0.10); rf.copy(leftAxis).negate().addScaledVector(UP, 0.55).addScaledVector(bodyF, -0.55); rp.copy(bodyF).negate().addScaledVector(leftAxis, -0.25); }      // (the palm on the front of the shoulder, the fingers over it)
        const wide = s.clone().addScaledVector(UP, -0.35).addScaledVector(out, rest === 'hurt' ? 0.12 : 0.55).addScaledVector(bodyF, rest === 'back' ? -0.45 : rest === 'hurt' ? 0.42 : -0.15);
        // on the way the hand goes round his side, not through him
        T.lerp(P, rk).addScaledVector(out, 0.16 * Math.sin(Math.PI * rk)); if (!(C && rest === 'back')) pole.lerp(wide, rk); f.lerp(rf.normalize(), rk).normalize(); p.lerp(rp.normalize(), rk).normalize();      // (the hands behind his back: the clip already has his elbows where a man has them)
      }
      const G = this.reachTo; if (G?.w > 0.001 && G.side === side) {      // he holds the hand out to something, takes it, reads it, salutes: { side, w 0…1, at, fingers, palm, elbow } (world)
        T.lerp(G.at, G.w).addScaledVector(bodyF, 0.24 * Math.sin(Math.PI * G.w)).addScaledVector(out, 0.05 * Math.sin(Math.PI * G.w)); pole.lerp(_reachE.copy(s).addScaledVector(UP, -0.5).addScaledVector(out, G.elbow ?? 0.35).addScaledVector(bodyF, -0.1), G.w); { const dx = T.clone().sub(s), m = (a + b) * 0.62 * (1 - G.w ** 4), d2 = m * m - dx.lengthSq(); if (d2 > 0) { const cf = dx.dot(bodyF); T.addScaledVector(bodyF, Math.sqrt(cf * cf + d2) - cf); } }      // (round in front of him: past the shoulder the elbow folded and whirled)
        f.lerp(G.fingers, G.w).normalize(); p.lerp(G.palm, G.w).normalize();
      }
      solveArm(arm, fore, a, b, T, pole);
      orientHand(hand, f, p, this.palm[side]);
    }
    if (made) L3.forEach((b, i) => { b.quaternion.slerp(made[i], bk); b.updateMatrixWorld(true); });
    // loose fingers, a little more bent toward the little one (the right hand used to be a fist round a rifle that isn't there)
    const sig = busy ? (this.sigKind === 'halt' ? 0 : 0.25) : 1;
    const fist = 1 + 0.9 * (this.freeW ?? 0) * smooth(clamp((Math.hypot(this.vel.x, this.vel.z) - 2.4) / 2, 0, 1));      // (running, the hands close half)
    for (const ch of this.fingers) { let c = LOOSE[ch.f]; const bkc = (this.restWas === 'back' ? this.restK ?? 0 : 0), pk = this.pinch?.[ch.side] ?? 0; if (bkc > 0) c = c.map((v, i) => lerp(v, CLASP[ch.f][i], bkc)); const m = (ch.side === 'Left' ? sig : 1) * (this.reachTo?.flat && this.reachTo.side === ch.side ? 1 - this.reachTo.flat * this.reachTo.w : 1); ch.bones.forEach((bn, i) => { bn.quaternion.copy(ch.rest[i]).multiply(_q.setFromAxisAngle(ch.axis, pk ? lerp(c[i] * m, PINCH[ch.f][i], pk) : c[i] * m * fist)); if (pk && !i && ch.f === 'Thumb') bn.quaternion.multiply(_q.setFromEuler(_eu.set(OPPOSE.x * pk, (ch.side === 'Left' ? -1 : 1) * OPPOSE.y * pk, (ch.side === 'Left' ? -1 : 1) * OPPOSE.z * pk))); if (!i && ch.f !== 'Thumb') bn.quaternion.premultiply(this.closed(ch)); }); }
  }
  /** The end of a finger (world), a little past its last joint. */
  fingerTip(side, f, out) {
    const c = this.fingers.find((q) => q.side === side && q.f === f), n = c.bones.length, a = c.bones[n - 1].getWorldPosition(out), b = c.bones[n - 2].getWorldPosition(new THREE.Vector3()), L = a.distanceTo(b) * 0.85;
    return a.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(c.bones[n - 1].getWorldQuaternion(new THREE.Quaternion())), L);
  }
  /** The rest pose spreads the fingers; in a loose hand they lie side by side: how far this one turns in the palm's plane toward the middle one. */
  closed(ch) {
    if (ch.together) return ch.together; const mid = this.fingers.find((c) => c.side === ch.side && c.f === 'Middle') ?? ch, n = this.palm[ch.side], dir = (c) => { const d = new THREE.Vector3(0, 1, 0).applyQuaternion(c.rest[0]); return d.addScaledVector(n, -d.dot(n)).normalize(); }, a = dir(ch), b = dir(mid);
    return (ch.together = new THREE.Quaternion().setFromAxisAngle(n, Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(n), a.dot(b)) * 0.75));
  }

  // a hand wrapped round a bar (the shield's handle, the baton's grip): the fingers together and closed, the thumb over them
  wrap(side, curls, opp) {
    const s = side === 'Left' ? -1 : 1;
    for (const ch of this.fingers) if (ch.side === side) ch.bones.forEach((bn, i) => { bn.quaternion.copy(ch.rest[i]).multiply(_q.setFromAxisAngle(ch.axis, curls[ch.f][i])); if (!i && ch.f === 'Thumb') bn.quaternion.multiply(_q.setFromEuler(curls === BAR ? _eu.set(s * ROUND[0], s * ROUND[1], ROUND[2]) : _eu.set(OPPOSE.x * opp, s * OPPOSE.y * opp, s * OPPOSE.z * opp))); if (!i && ch.f !== 'Thumb') bn.quaternion.premultiply(this.closed(ch)); });
  }

  /** His fingers round a tool's handle, a baton's grip (chodby_crew.js poses the arms after pose()). */
  holdBar(side) { this.wrap(side, BAR, 1); }
  /** The fingers closed by k (0 as they are … 1 a fist round a bar). */
  fold(side, k) { const L = this.fingers.filter((ch) => ch.side === side).flatMap((ch) => ch.bones), was = L.map((b) => b.quaternion.clone()); this.wrap(side, BAR, 1); L.forEach((b, i) => b.quaternion.copy(was[i].slerp(b.quaternion, k))); }
  /** An empty hand of his left as it hangs. */
  restHand(side) { this.wrap(side, LOOSE, 0); }

  // the shield man (squad_gear.js): shield on the left arm, baton in the right hand, the rifle slung across his back.
  // `guard` 0…1 lifts the shield in front of his face; `swing` 0…1 brings the baton down.
  shieldArms(bodyF, bodyR, leftAxis, chest) {
    const rig = this.rig, up = this.guardK ?? 0, [wd, sw] = blow(this.swing ?? 0);
    const lS = rig.lArm.getWorldPosition(new THREE.Vector3()), rS = rig.rArm.getWorldPosition(new THREE.Vector3());
    // the rifle lies along his back, bent forward with it: held upright it hung in the air behind a crouching man
    const bU = lS.clone().add(rS).multiplyScalar(0.5).sub(rig.hips.getWorldPosition(new THREE.Vector3())).normalize(), bF = bodyF.clone().addScaledVector(bU, -bodyF.dot(bU)).normalize();
    const bar = new THREE.Vector3().addScaledVector(bU, 0.85).addScaledVector(leftAxis, 0.5).normalize();
    this.rifle.position.copy(chest).addScaledVector(bF, -0.15).addScaledVector(bU, -0.12).addScaledVector(bodyR, 0.06);
    lookQuat(this.rifle.quaternion, bar, new THREE.Vector3().copy(bodyR));
    this.rifle.updateMatrixWorld(true);
    const roof = clamp(this.roofGuard ?? 0, 0, 1);      // shield held flat over the heads (stones from above)
    // the arms live with the walk: the baton hand swings against the legs, the heavy shield lags behind and dips at each step; standing he breathes and shifts his grip
    const ph = (this.gaitPhase ?? 0) * Math.PI * 2, go = this.kGo ?? 0, hs = Math.hypot(this.vel.x, this.vel.z), big = go * lerp(0.5, 1, clamp((hs - 1.2) / 2.6, 0, 1)) * (this.freeW ?? 0), tm = (this.liveT = (this.liveT ?? (this.name.charCodeAt(0) * 7 % 31)) + (this.liveDt ?? 0)), sway = (f, a) => Math.sin(tm * f + a) * 0.6 + Math.sin(tm * f * 1.7 + a * 2.3) * 0.4;
    const liveL = new THREE.Vector3().addScaledVector(UP, -0.022 * big * Math.cos(ph * 2 + 0.6) + 0.008 * sway(1.3, 0)).addScaledVector(bodyF, -0.035 * big * Math.cos(ph) + 0.006 * sway(0.7, 2)).addScaledVector(leftAxis, 0.02 * big * Math.sin(ph) + 0.008 * sway(0.5, 1)).multiplyScalar(this.firstPerson ? 0.35 : 1);
    const lT = lS.clone().add(liveL).addScaledVector(bodyF, lerp(0.33, 0.12, roof)).addScaledVector(UP, lerp(lerp(-0.2, -0.04, up), 0.42, roof)).addScaledVector(bodyR, lerp(lerp(0.05, 0.1, up), 0.16, roof));
    // seen through his own eyes (Príjazd): higher and further out, the elbow to the side, so he looks out under the edge and not into his own sleeve
    const eye = this.firstPerson ? roof : 0; if (this.firstPerson) lT.addScaledVector(UP, lerp(-0.2, 0.0, roof)).addScaledVector(bodyF, 0.12 * roof).addScaledVector(leftAxis, 0.06 * roof);      // (held low he sees over the top edge)
    solveArm(rig.lArm, rig.lFore, rig.lA, rig.lB, lT, lS.clone().addScaledVector(UP, -0.6 + 0.5 * eye).addScaledVector(leftAxis, 0.5 + 0.6 * eye));
    // overhand on the handle: the knuckles over it, the fingers round it (the hand lay open across the bar, a claw beside it)
    const across = new THREE.Vector3().addScaledVector(bodyR, 0.22).addScaledVector(bodyF, 0.96).addScaledVector(UP, 0.05).normalize(), under = new THREE.Vector3().addScaledVector(UP, -1).addScaledVector(bodyF, 0.12).normalize();
    orientHand(rig.lHand, across, under, this.palm.Left); this.wrap('Left', BAR_UNDER, -0.6);
    rig.lHand.getWorldPosition(this.shield.position).addScaledVector(across, this.handLen.Left * 0.85).addScaledVector(under, 0.028);      // (where the wrist came to: the arm may stop short of lT)
    this.shield.rotation.set(0, this.yaw + 0.05 * big * Math.sin(ph) + 0.02 * sway(0.5, 1), 0.025 * big * Math.sin(ph + 0.5) + 0.012 * sway(0.4, 3));
    this.shield.rotateX(lerp(lerp(0.06, -0.1, up), -1.25, roof));
    // a knee that comes up behind it pushes its lower half away (the legs went through the metal); it falls back by its own weight
    if (roof < 0.5) {
      const inv = _shq.copy(this.shield.quaternion).invert(); let need = 0;
      for (const L of this.legs) { const hip = L.up.getWorldPosition(_sha), kn = L.knee.getWorldPosition(_shb), an = L.foot.getWorldPosition(_shc);
        for (const [a, b, k, r] of [[kn, hip, 0.3, 0.115], [kn, hip, 0, 0.11], [kn, an, 0.35, 0.1], [kn, an, 0.7, 0.09]]) { const q = _shd.copy(a).lerp(b, k).sub(this.shield.position).applyQuaternion(inv); if (q.y > -0.16 || q.y < -0.7 || Math.abs(q.x) > 0.34) continue; const x = Math.abs(q.x) + 0.05, z = -0.55 + Math.sqrt(0.3844 - x * x); need = Math.max(need, (q.z + r - z) / -q.y); } }
      this.shieldPush = Math.max(Math.min(need, 0.6), (this.shieldPush ?? 0) * Math.exp(-6 * (this.liveDt ?? 0.016))); this.shield.rotateX(-this.shieldPush);
    }
    const rT = rS.clone().addScaledVector(bodyF, lerp(0.2, 0.38, sw)).addScaledVector(UP, lerp(-0.26, 0.12, sw) + up * 0.06).addScaledVector(bodyR, 0.12);
    rT.addScaledVector(bodyF, (0.13 * big * Math.cos(ph) + 0.01 * sway(0.6, 4)) * (1 - sw)).addScaledVector(UP, (0.05 * big * Math.cos(ph) - 0.05 * go + 0.012 * sway(0.9, 5)) * (1 - sw) * (1 - up));
    if (wd + sw > 0) { rT.lerp(rS.clone().addScaledVector(bodyF, -0.06).addScaledVector(UP, 0.26).addScaledVector(bodyR, 0.2), wd); rT.lerp(rS.clone().addScaledVector(bodyF, 0.46).addScaledVector(UP, -0.02).addScaledVector(leftAxis, 0.1), sw); }
    // standing about with nothing to hit he lets the baton down beside his thigh (`ready`: he keeps it up; in the player's eyes it stood across the face of whoever he talked to)
    const rk = smooth(this.restK = damp(this.restK ?? 0, hs < 0.3 && up < 0.1 && roof < 0.1 && wd + sw === 0 && !this.ready ? 1 : 0, wd + sw > 0 || this.ready ? 14 : hs < 0.3 ? 2.6 : 5, this.liveDt ?? 0.016));
    if (rk > 0.002) rT.lerp(rS.clone().addScaledVector(UP, -0.5 + 0.006 * sway(0.9, 5)).addScaledVector(bodyR, 0.1).addScaledVector(bodyF, 0.07 + 0.012 * sway(0.6, 4)), rk);
    solveArm(rig.rArm, rig.rFore, rig.rA, rig.rB, rT, rS.clone().addScaledVector(UP, -0.6 + 0.4 * wd).addScaledVector(bodyR, 0.4 + 0.3 * wd).addScaledVector(bodyF, -0.2 + 0.4 * wd));
    const fist = new THREE.Vector3().addScaledVector(bodyF, 0.85).addScaledVector(UP, 0.35).normalize(); if (rk > 0.002) fist.lerp(_v.copy(bodyF).multiplyScalar(0.28).addScaledVector(UP, -0.96), rk).normalize();
    orientHand(rig.rHand, fist, leftAxis, this.palm.Right); this.wrap('Right', BAR, 1);
    rig.rHand.getWorldPosition(this.baton.position).addScaledVector(fist, this.handLen.Right * 0.85).addScaledVector(leftAxis, 0.026);
    const stick = new THREE.Vector3().addScaledVector(UP, lerp(0.85, 0.25, sw)).addScaledVector(bodyF, lerp(0.4, 0.95, sw) + (0.3 * big * Math.cos(ph + 0.5) + 0.12 * sway(0.8, 6)) * (1 - sw)); if (wd + sw > 0) stick.lerp(new THREE.Vector3().addScaledVector(bodyF, -0.62).addScaledVector(UP, 0.76).addScaledVector(bodyR, 0.1), wd).lerp(new THREE.Vector3().addScaledVector(bodyF, 0.97).addScaledVector(UP, 0.02).addScaledVector(leftAxis, 0.25), sw); stick.normalize();
    if (rk > 0.002) stick.normalize().lerp(_v.copy(bodyF).multiplyScalar(0.8 + 0.04 * sway(0.8, 6)).addScaledVector(UP, -0.55).addScaledVector(bodyR, 0.22), rk).normalize();
    this.baton.quaternion.setFromUnitVectors(UP, stick);
  }

  /* ───────────── weapon ───────────── */
  signal(kind = 'move') {
    if (this.reload > 0 || (this.throwT !== undefined && this.throwT < TOSS.T)) return false;
    this.sigT = -0.4 * (this.restK ?? 0); this.sigKind = kind;      // (first the hands come from behind the back)
    return true;
  }
  tickWeapon(dt) {
    this.tickToss(dt);
    if (this.sigT !== undefined && this.sigT < SIG_T) this.sigT += dt;
    this.cooldown -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 6);
    let reloaded = false;
    if (this.reload > 0) {
      this.reload -= dt;
      if (this.reload <= 0) { this.reload = 0; this.ammo = CFG.mag; reloaded = true; }
    }
    if (this.flash.visible) { this.flash.userData.t -= dt; if (this.flash.userData.t <= 0) this.flash.visible = false; }
    return reloaded;
  }
  startReload() {
    if (this.reload > 0 || this.ammo === CFG.mag) return false;
    this.reload = CFG.reloadTime;
    return true;
  }
  /** Fire one round toward aimPoint with a cone of `spread` radians. Returns { muzzle, dir, hit }. */
  fire(now, spread, level = false) {
    const muzzle = this.rifle.localToWorld(RIFLE.muzzle.clone());
    if (level) muzzle.y = this.pos.y + TOP_SHOT_H;
    const dir = new THREE.Vector3().subVectors(this.aimPoint, muzzle);
    if (level) dir.y = 0;
    if (dir.lengthSq() < 0.01 || dir.dot(this.aimDir) < 0) dir.copy(this.aimDir);
    dir.normalize();
    const t1 = new THREE.Vector3().crossVectors(dir, UP).normalize(), t2 = new THREE.Vector3().crossVectors(t1, dir);
    const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * spread;
    dir.addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr).normalize();
    let { hit, through, panes, stop } = bulletPath(muzzle, dir);
    // right up against a door the barrel is already through it: that round goes into the door as well
    const body = new THREE.Vector3(this.pos.x, muzzle.y, this.pos.z), axis = new THREE.Vector3().subVectors(muzzle, body), ray = new THREE.Raycaster(body, axis.clone().normalize(), 0, axis.length() + 0.06); ray.layers.set(SOLID_LAYER);
    const door = level ? null : ray.intersectObjects(bulletTargets, false)[0]; if (door) { hit = door; hit.distance = 0.02; through = []; panes = []; stop = 0.02; }

    this.ammo--; this.lastShot = now;
    this.recoil = Math.min(1.5, this.recoil + 0.55);
    this.flash.position.copy(this.rifle.localToWorld(RIFLE.muzzle.clone()));
    this.flash.quaternion.copy(this.rifle.quaternion); this.flash.rotateZ(Math.random() * Math.PI);
    this.flash.scale.set(0.8 + Math.random() * 0.5, 0.8 + Math.random() * 0.5, 0.55 + Math.random() * 0.8); this.flash.visible = Math.random() < 0.7; this.flash.userData.t = 0.02;      // (a dull flame for a frame or two, and not with every round)
    // brass out of the right side (the smoke and the light: fx.js fireRound)
    const q = this.rifle.quaternion;
    const port = this.rifle.localToWorld(RIFLE.port.clone());
    const v = new THREE.Vector3(-2.2 - Math.random() * 0.8, 1.4 + Math.random() * 0.8, -0.3).applyQuaternion(q).add(this.vel);
    ejectShell(port, v);
    return { muzzle, dir, hit, through, panes, stop };
  }
}
