// Leopoldovská vzbura — Prológ "Televízne noviny" (level-prolog.html), a separate page on the game's own renderer.
// 27. 3. 1990, 19:30: the standby room of the rapid-deployment unit (ÚRN) in Bratislava. First person. On a Tesla set in
// the corner the evening news: the riot in Leopoldov, then the Slovak minister of the interior Vladimír Mečiar at a press
// conference — only ever on the screen, his words paraphrased from the period reports (canon: real people only on TV,
// radio and in the epilogue). Colleagues watch from the table, Bajza by the window knows the prison from the inside.
// The commander comes in with the morning's orders; the player picks up his kit at the locker, and the chapter ends.
import { THREE, $, clamp, damp, lerp, smooth, UP, canvas, renderer, scene, camera, render, setQuality, sun, hemi, sky, post, canvasTex, CFG } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { loadFaces, faceTalk } from './squad_faces.js';
import { Officer, setTemplate, solveArm, orientHand, facesReady, readyArms, softTwist, softWrist } from './officer.js';
import { bump } from './steps.js';
import { dress, KITS } from './squad_gear.js';
import { installImprove } from './improve.js';
import { twoBoneIK } from './gait.js';
import { freeReady } from './free_moves.js';
import { ROOM, room, tv, TV, tvTex, tvx, TVW, TVH, NEWS, drawTV, speaking, chair, colliders, door, gear, GEAR, MAP, TABLE, tubeMat2, volKnob, mugs } from './prolog_room.js';

// world.js (pulled in by officer.js) puts the yard's ground and the training crate into the shared scene: not here
for (const o of [...scene.children]) if (o.isMesh && o !== sky) scene.remove(o);

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _v = V(0, 0, 0), _v2 = V(0, 0, 0), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const std = (color, roughness = 0.85, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

/* ───────────── Light: a closed room at night — fluorescent tubes, the TV's blue flicker, a street lamp outside ───────────── */
sky.visible = false;
scene.background = new THREE.Color('#050608');
scene.fog.color.set('#0e1012'); scene.fog.density = 0.004;
scene.environmentIntensity = 0.22;
hemi.intensity = 0.06;
sun.intensity = 0; sun.castShadow = false;
setQuality('low');
post.grade.uniforms.vignette.value = 0.46;
post.grade.uniforms.grain.value = 0.03;
camera.fov = 68; camera.near = 0.04; camera.updateProjectionMatrix();

const tube = new THREE.SpotLight('#e8f0e6', 26, 13, 1.25, 0.85, 1.6);
tube.position.set(0.2, ROOM.h - 0.05, 0.3); tube.target.position.set(0.2, 0, 0.4);
tube.castShadow = true; tube.shadow.mapSize.set(1024, 1024); tube.shadow.bias = -0.0004; tube.shadow.normalBias = 0.02;
scene.add(tube, tube.target);
// the open batten throws part of its light up: the whitewashed ceiling round the fitting is lit, not a navy void
const tubeUp = new THREE.SpotLight('#e8f0e6', 9, 10, 1.45, 1.0, 1.1);
tubeUp.position.set(0.2, ROOM.h - 1.3, 0.3); tubeUp.target.position.set(0.2, ROOM.h + 1, 0.3); scene.add(tubeUp, tubeUp.target);
const tube2 = new THREE.PointLight('#dfe8dc', 5, 9, 1.6); tube2.position.set(-2.6, ROOM.h - 0.2, -1.2); scene.add(tube2);
const tvLight = new THREE.PointLight('#8fb4ff', 2.5, 7, 1.7); scene.add(tvLight);
const street = new THREE.PointLight('#ff9a48', 1.6, 6, 2); street.position.set(-2.3, 2.4, 3.6); scene.add(street);

/* ───────────── The room, its furniture and the TV set: src/prolog_room.js ───────────── */
scene.add(room);
tvLight.position.copy(tv.localToWorld(V(-0.07, 0.86, 0.7)));
let newsT = -1;      // seconds into the broadcast (−1 = not yet on)


/* ───────────── Audio: fluorescent hum, the TV's voice (filtered babble) and hiss, the door ───────────── */
let ac = null, tvGain = null, voiceGain = null, master = null;
function initAudio() {
  if (ac) { ac.resume?.(); return; }
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  master = ac.createGain(); master.gain.value = 0.7; master.connect(ac.destination);
  const hum = ac.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 100;
  const hf = ac.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 240; const hg = ac.createGain(); hg.gain.value = 0.012;
  hum.connect(hf).connect(hg).connect(master); hum.start();
  const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const noise = () => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
  tvGain = ac.createGain(); tvGain.gain.value = 0; tvGain.connect(master);
  const hiss = noise(), hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000; const hsg = ac.createGain(); hsg.gain.value = 0.05;
  hiss.connect(hp).connect(hsg).connect(tvGain);
  // a voice through a small speaker: band-passed noise with a moving formant, gated syllable by syllable
  const vsrc = noise(), bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 3.5;
  const bp2 = ac.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 2200; bp2.Q.value = 5;
  voiceGain = ac.createGain(); voiceGain.gain.value = 0;
  vsrc.connect(bp).connect(voiceGain); vsrc.connect(bp2).connect(voiceGain); voiceGain.connect(tvGain);
  const buzz = ac.createOscillator(); buzz.type = 'square'; buzz.frequency.value = 118; const bzg = ac.createGain(); bzg.gain.value = 0.05; buzz.connect(bzg).connect(bp); buzz.start();
  voiceGain.bp = bp; voiceGain.buzz = buzz;
}
function audioTick(nt, dist) {
  if (!ac || !tvGain) return;
  const t = ac.currentTime;
  tvGain.gain.setTargetAtTime(newsT >= 0 ? clamp(1.4 / Math.max(1, dist), 0.12, 0.6) : 0, t, 0.1);
  const talk = newsT >= 0 ? speaking(nt) : 0;
  voiceGain.gain.setTargetAtTime(talk > 0.05 ? 0.45 * (0.4 + talk) : 0, t, 0.025);
  voiceGain.bp.frequency.setTargetAtTime(700 + Math.sin(nt * 9.1) * 300 + Math.sin(nt * 3.7) * 200, t, 0.03);
  const seg = NEWS.findLast((s) => nt >= s.t);
  voiceGain.buzz.frequency.setTargetAtTime(seg?.who === 'MEČIAR' ? 104 : 128, t, 0.2);
}
function click() {                                          // a knob's detent / the mains switch
  if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = 1900;
  g.gain.setValueAtTime(0.1, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.03); o.connect(g).connect(master); o.start(); o.stop(ac.currentTime + 0.04);
}
function thunk(f = 90, d = 0.25, v = 0.4) {
  if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(f, ac.currentTime); o.frequency.exponentialRampToValueAtTime(f * 0.5, ac.currentTime + d);
  g.gain.setValueAtTime(v, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + d); o.connect(g).connect(master); o.start(); o.stop(ac.currentTime + d);
}

/* ───────────── Subtitles ───────────── */
const subsEl = $('#subs');
function say(who, text, { tv = false, note = '', dur } = {}) {
  if (!tv) { const c = [...people, commander].find((q) => q && q.name.toUpperCase() === who); const d = dur ?? Math.min(6.5, 1.6 + text.length * 0.05); if (c?.act) speak(c, d); faceTalk(who, text, () => performance.now() / 1000, performance.now() / 1000, d * 0.85); }
  const p = document.createElement('p'); if (tv) p.className = 'tv';
  p.innerHTML = `<b>${who}${tv ? ' (TV)' : ''}</b>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}${note ? `<small>${note}</small>` : ''}`;
  subsEl.append(p);
  while (subsEl.children.length > 2) subsEl.firstChild.remove();
  setTimeout(() => p.remove(), (dur ?? Math.min(7.5, 2.2 + text.length * 0.055)) * 1000);
}
const queue = [];        // timed dialogue: [time, who, text]
function talk(lines, gap = 0) { let t = clock + gap; for (const [who, text, pause = 0] of lines) { t += pause; queue.push([t, who, text]); t += Math.min(6.5, 1.6 + text.length * 0.05); } return t - clock; }

/* ───────────── People ───────────── */
const loader = new GLTFLoader();
loader.setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'));
async function loadModel(name) {
  const head = await (await fetch(`models/${name}.glb.json`)).json();
  const rest = await Promise.all((head.parts || []).map((p) => fetch(`models/${p}`).then((r) => r.json())));
  const bin = Uint8Array.from(atob(head.glb + rest.map((r) => r.glb).join('')), (c) => c.charCodeAt(0));
  return loader.parseAsync(bin.buffer, '');
}
const tl = new THREE.TextureLoader();
const tex = (f, srgb) => tl.loadAsync(`models/${f}`).then((t) => { t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
const zone = (f) => tl.loadAsync(`models/${f}`).then((t) => { t.flipY = false; return t; }).catch(() => null);

const people = [];
// how each sits or stands: chair position and facing, or a standing spot
const CAST = [
  { id: 'stefko', name: 'Štefko', kit: 'offStefko', variant: 'lead', cap: false, seat: true, table: 'Left', x: TABLE.x + 0.45, z: TABLE.z + 0.75, yaw: null,
    idle: ['SitThighs', 'SitBreath', 'SitImpatient'], talk: ['SitTalk', 'SitTalk2'] },
  { id: 'mraz', name: 'Mráz', kit: 'offMraz', variant: 'partner', cap: false, seat: true, table: 'Left', x: TABLE.x - 0.45, z: TABLE.z + 0.75, yaw: null,
    idle: ['SitDrink', 'SitDrink', 'SitBreath'], talk: ['SitDisapprove'], mug: true },
  { id: 'kollar', name: 'Kollár', kit: 'offKollar', variant: 'partner', cap: false, seat: true, x: TABLE.x + 1.25, z: TABLE.z - 0.05, yaw: null,
    idle: ['SitImpatient', 'SitBreath', 'SitThighs'], talk: ['SitTalk2', 'SitCheerNeighbor'] },
  { id: 'bajza', name: 'Bajza', kit: 'offBajza', variant: 'lead', cap: false, seat: false, pose: 'sill', x: -2.25, z: 2.45, yaw: 2.75,
    idle: ['StandSmoke'], talk: ['StandSmoke'], smoke: true },
];
const COMMANDER = { id: 'velitel', name: 'Veliteľ čaty', kit: 'tunic', variant: 'lead', idle: ['StandTalk'], talk: ['StandTalk'] };
function lookYaw(x, z, tx, tz) { return Math.atan2(tx - x, tz - z); }
function rotWorld(bone, axis, angle) {                      // rotate a bone about a world axis (after its parents are posed)
  bone.parent.updateWorldMatrix(true, false);
  bone.parent.getWorldQuaternion(_q2);
  _v2.copy(axis).applyQuaternion(_q2.invert()).normalize();
  _q.setFromAxisAngle(_v2, angle);
  bone.quaternion.premultiply(_q);
  bone.updateMatrixWorld(true);
}
function sitPose(o, f) {
  const r = o.rig, side = _v.set(-Math.cos(o.yaw), 0, Math.sin(o.yaw));   // the axis that swings a leg from down to forward
  o.root.updateMatrixWorld(true);
  for (const l of o.legs) { rotWorld(l.up, side, 1.5 * f); rotWorld(l.knee, side, -1.55 * f); }
  rotWorld(r.spine[0], side, 0.12 * f);                     // a slouch back into the chair
  rotWorld(r.spine[2], side, -0.08 * f);
}
function headTo(o, tx, ty, tz, w = 1) {                    // turn the neck / head toward a point, limited
  const hp = o.rig.head.getWorldPosition(_v);
  let d = Math.atan2(tx - hp.x, tz - hp.z) - o.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
  d = clamp(d, -1.1, 1.1) * w;
  rotWorld(o.rig.neck, UP, d * 0.45); rotWorld(o.rig.head, UP, d * 0.55);
  const pitch = clamp(Math.atan2(ty - hp.y, Math.hypot(tx - hp.x, tz - hp.z)), -0.5, 0.4) * w;
  rotWorld(o.rig.head, _v2.set(Math.cos(o.yaw + d), 0, -Math.sin(o.yaw + d)), -pitch);
}
function placeOfficer(o) {
  o.root.position.set(o.pos.x, o.pos.y, o.pos.z); o.root.rotation.y = o.yaw;
}
function personTick(c, dt) {
  const o = c.o;
  if (c.act && !c.walk) {                                   // a clip drives him
    actTick(c, dt);
    placeOfficer(o);
    if (c.seat) seatTo(c);
    o.root.updateMatrixWorld(true); softArms(c);
    c.lookK = damp(c.lookK ?? 0, c.look || (newsT >= 0 && newsT < 64) ? 1 : 0.35, 2.5, dt);
    const tgt = c.look || tvLight.position;
    headTo(o, tgt.x, tgt.y, tgt.z, (c.lookW ?? 1) * c.lookK * (c.speaking > clock && !c.look ? 0.4 : 0.85));
    props(c, dt);
    o.rifle.visible = false; o.flash && (o.flash.visible = false);
    return;
  }
  o.vel.set(c.walk ? Math.sin(o.yaw) * c.walk : 0, 0, c.walk ? Math.cos(o.yaw) * c.walk : 0);
  const own = !c.seat && freeReady(); if (own) { o.carry = 'empty'; o.onGround = true; }      // on his feet: the walk and the arms of a man without a weapon (free_moves.js)
  o.animate(dt);
  if (own) o.pose(dt); else placeOfficer(o);
  if (c.seat) { o.root.position.y = -0.5; sitPose(o, 1); }
  o.root.updateMatrixWorld(true);
  const tgt = c.look || (newsT >= 0 && newsT < 64 ? tvLight.position : null);
  if (tgt) headTo(o, tgt.x, tgt.y, tgt.z, c.lookW ?? 1);
  if (!own) arms(c);
  o.rifle.visible = false; o.flash && (o.flash.visible = false);
}
// The officer rig poses its arms round a rifle; here nobody has one. Seated: a hand on the thigh above the knee, or the
// forearm on the table; Bajza: both hands behind him on the sill; standing: arms loose at the sides, swinging as he walks.
const RELAX = { Index: [0.22, 0.3, 0.2], Middle: [0.28, 0.38, 0.25], Ring: [0.34, 0.42, 0.28], Pinky: [0.4, 0.45, 0.3], Thumb: [0.12, 0.1, 0.05] };
function arms(c) {
  const o = c.o, r = o.rig;
  o.root.updateMatrixWorld(true);
  const F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw));
  const lS = r.lArm.getWorldPosition(V(0, 0, 0)), rS = r.rArm.getWorldPosition(V(0, 0, 0));
  const toLeft = V(0, 0, 0).subVectors(lS, rS).setY(0).normalize();
  for (const side of ['Left', 'Right']) {
    const left = side === 'Left', S = left ? lS : rS, out = toLeft.clone().multiplyScalar(left ? 1 : -1);
    let T, fd, pd = V(0, -1, 0), pole;                          // T = where the palm rests, fd = the way the fingers run
    if (c.seat) {
      const leg = o.legs[left ? 0 : 1], hip = leg.up.getWorldPosition(V(0, 0, 0)), knee = leg.knee.getWorldPosition(V(0, 0, 0));
      const th = knee.clone().sub(hip).normalize();
      if (c.table === side) {
        T = V(S.x + F.x * 0.1, TABLE.h + 0.05, TABLE.z + TABLE.d / 2 - 0.12);
        fd = V(TABLE.x - T.x, 0, TABLE.z - T.z).normalize().lerp(F, 0.4).normalize();
      } else {
        T = knee.clone().addScaledVector(th, -0.13).addScaledVector(UP, 0.1).addScaledVector(out, -0.015);
        fd = th.clone().addScaledVector(out, -0.3).addScaledVector(UP, -0.25).normalize();
      }
      pole = S.clone().addScaledVector(UP, -0.5).addScaledVector(out, 0.45).addScaledVector(F, -0.35);
    } else if (c.pose === 'sill') {
      T = V(S.x + out.x * 0.05, 0.965, ROOM.z1 - 0.16);
      fd = V(0, -0.5, 1).normalize();
      pole = S.clone().addScaledVector(F, -0.6).addScaledVector(out, 0.3).addScaledVector(UP, -0.2);
    } else {
      const sw = (c.walk ? Math.sin(o.gaitPhase * Math.PI * 2) * 0.14 : 0) * (left ? 1 : -1);
      T = S.clone().addScaledVector(UP, -0.56).addScaledVector(F, 0.05 + sw).addScaledVector(out, 0.06);
      fd = V(0, -1, 0).addScaledVector(F, 0.2).normalize(); pd = out.clone().negate();
      pole = S.clone().addScaledVector(F, -0.5).addScaledVector(UP, -0.3).addScaledVector(out, 0.15);
    }
    const wrist = T.clone().addScaledVector(fd, -o.handLen[side] * 0.6).addScaledVector(pd, -0.025);
    if (left) solveArm(r.lArm, r.lFore, r.lA, r.lB, wrist, pole); else solveArm(r.rArm, r.rFore, r.rA, r.rB, wrist, pole);
    orientHand(left ? r.lHand : r.rHand, fd, pd, o.palm[side]);
  }
  for (const ch of o.fingers) { const k = RELAX[ch.f]; if (k) ch.bones.forEach((bn, i) => bn.quaternion.copy(ch.rest[i]).multiply(_q.setFromAxisAngle(ch.axis, k[i] ?? 0))); }
}

/* ───────────── Body language: Mixamo clips retargeted onto the officer (blender/prolog_clips.sh → models/prolog_clips.json)
   Each man plays his own clips, sampled straight from the tracks and written to every bone each frame (so the head
   turned toward the set on top never accumulates); a change of clip fades from the pose he was in. ───────────── */
const CLIPS = {};
async function loadClips() {
  const j = await (await fetch('models/prolog_clips.json')).json();
  for (const c of Object.values(j)) {
    const [a, b] = TRIM[c.name] || [0, c.duration];
    const tracks = c.tracks.map((t) => {
      const n = t.type === 'quaternion' ? 4 : 3, keep = t.times.map((x, i) => i).filter((i) => t.times[i] >= a - 1e-4 && t.times[i] <= b + 1e-4);
      const times = keep.map((i) => t.times[i] - a), values = keep.flatMap((i) => t.values.slice(i * n, i * n + n));
      return t.type === 'quaternion' ? new THREE.QuaternionKeyframeTrack(t.name, times, values) : new THREE.VectorKeyframeTrack(t.name, times, values);
    });
    CLIPS[c.name] = new THREE.AnimationClip(c.name, b - a, tracks);
  }
}
const TRIM = { SitDrink: [4.2, 14.6] };                     // (its first seconds face the other way, sitting higher)
const _qa = new THREE.Quaternion();
const TURN = { SitDrink: Math.PI };                         // clips whose source character faces the other way (what's left of it)
// the acted reactions throw the head back to the ceiling or hang it on the chest: how much of each move is kept (the trunk, the neck and head), the rest stays as he sits breathing
const CALM = { SitLaugh: [0.65, 0.4], SitDisapprove: [0.75, 0.5], SitAnnoyed: [0.7, 0.7], SitCheerNeighbor: [0.7, 0.7] };
class Acting {
  constructor(o) {
    this.o = o; this.hips = o.rig.hips; this.bones = []; this.index = new Map(); this.bound = {};
    o.root.updateMatrixWorld(true);
    const up = V(0, 1, 0).applyQuaternion(this.hips.parent.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
    this.turnQ = (a) => new THREE.Quaternion().setFromAxisAngle(up, a);
    this.arms = readyArms(o.model);
    for (const n of Object.keys(CLIPS)) this.bind(n);
    this.last = this.bones.map((b) => b.quaternion.clone()); this.lastP = this.hips.position.clone();
    this.from = null; this.w = 0; this.fade = 0.6; this.cur = null; this.t = 0; this.once = false; this.speed = 1; this.fresh = true;
  }
  bind(name) {
    const clip = CLIPS[name], b = { clip, q: [], p: null, turn: TURN[name] ? this.turnQ(TURN[name]) : null, calm: new Map() };
    for (const tr of clip.tracks) {
      const m = CALM[name] && /(Spine\d?|Neck|Head)\.quaternion$/.exec(tr.name), ref = m && CLIPS.SitBreath?.tracks.find((r) => r.name === tr.name), at = m && this.o.model.getObjectByName(tr.name.split('.')[0]);
      if (ref && at) b.calm.set(at, [new THREE.Quaternion().fromArray(ref.values, 0), CALM[name][m[1].startsWith('Spine') ? 0 : 1]]);
      const [node, prop] = tr.name.split('.'), bone = this.o.model.getObjectByName(node); if (!bone) continue;
      let i = this.index.get(bone); if (i === undefined) { i = this.bones.length; this.bones.push(bone); this.index.set(bone, i); }
      if (prop === 'quaternion') b.q.push([i, tr.createInterpolant()]); else if (bone === this.hips) b.p = tr.createInterpolant();
    }
    this.bound[name] = b;
  }
  get name() { return this.cur?.clip.name; }
  play(name, { fade = 0.7, once = false, speed = 1, at } = {}) {
    if (!this.bound[name]) return;
    if (this.name === name && !once && !this.once) return;
    // fade from where he is now: the last pose written (or, the first time, whatever the bones hold)
    this.from = this.fresh ? { q: this.bones.map((b) => b.quaternion.clone()), p: this.hips.position.clone() } : { q: this.last.map((q) => q.clone()), p: this.lastP.clone() };
    if (this.fresh) { this.from.q.forEach((q, i) => this.last[i].copy(q)); this.lastP.copy(this.from.p); }      // (a second play in the same frame starts from here too, not from the T-pose)
    this.fresh = false; this.w = 1; this.fade = fade;
    this.cur = this.bound[name]; this.once = once; this.speed = speed; this.done = false;
    const D = this.cur.clip.duration; this.t = at ?? (once ? 0 : Math.random() * D);
  }
  update(dt) {
    const c = this.cur; if (!c) return;
    const D = Math.max(c.clip.duration, 1e-3);
    this.t += dt * this.speed;
    if (this.once) { if (this.t >= D) { this.t = D; this.done = true; } } else this.t %= D;
    this.w = Math.max(0, this.w - dt / this.fade);
    const w = this.w * this.w * (3 - 2 * this.w);
    for (const [i, it] of c.q) {
      _qa.fromArray(it.evaluate(this.t)); if (c.turn && this.bones[i] === this.hips) _qa.premultiply(c.turn);
      const k = c.calm.get(this.bones[i]); if (k) _qa.slerp(k[0], 1 - k[1]);
      if (w > 0) _qa.slerp(this.from.q[i], w);
      this.bones[i].quaternion.copy(_qa); this.last[i].copy(_qa);
    }
    if (c.p) { this.hips.position.fromArray(c.p.evaluate(this.t)); if (w > 0) this.hips.position.lerp(this.from.p, w); this.lastP.copy(this.hips.position); }
  }
}
// what he does next: back to one of his idles (a different one now and then), or talk while he has a line
function actTick(c, dt) {
  const a = c.act;
  if (c.speaking > clock) { if (!c.talkClip) { c.talkClip = c.talk[Math.floor(Math.random() * c.talk.length)]; if (a.name !== c.talkClip) { a.play(c.talkClip, { fade: 0.5 }); a.idle = false; } } }
  else {
    if (c.talkClip) { c.talkClip = null; c.idleT = 0; }
    c.idleT = (c.idleT ?? 0) - dt;
    if (c.react && (!a.once || a.idle)) { a.play(c.react, { once: true, fade: 0.45 }); a.idle = false; c.react = null; }
    else if (!a.once || a.done) {                          // an idle clip plays through once; then the next (the same, mostly)
      const pool = c.idleT > 0 && a.idle ? [a.name] : c.idle;
      a.play(pool[Math.floor(Math.random() * pool.length)], { once: true, fade: 0.9, at: 0 }); a.idle = true;
      if (c.idleT <= 0) c.idleT = 12 + Math.random() * 14;
    }
  }
  a.update(dt); if (!c.seat) upright(c, dt);
}
/** The clips of a man standing about push his belly out and his shoulders back: over 2° back of upright the trunk comes forward from the waist, the face stays where it looks. */
function upright(c, dt) {
  const o = c.o, r = o.rig, F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), L = V(F.z, 0, -F.x); o.root.updateMatrixWorld(true);
  const d = (r.neck ?? r.head).getWorldPosition(V(0, 0, 0)).sub(r.hips.getWorldPosition(V(0, 0, 0))), back = Math.max(0, Math.atan2(-d.dot(F), d.y) + 0.035);
  c.fwd = damp(c.fwd ?? back, Math.min(back, 0.35), 8, dt); if (c.fwd < 0.004) return;
  rotWorld(r.spine[0], L, c.fwd * 0.75); rotWorld(r.spine[1], L, c.fwd * 0.35); rotWorld(r.neck ?? r.head, L, -c.fwd * 0.6); o.root.updateMatrixWorld(true);
}
/** What the clips leave to the wrist alone goes over the whole arm. Seated, the hand that the clip rests on a thinner man's knee lies on his: it hung a hand's breadth over the thigh, or was in it. */
function softArms(c) {
  const o = c.o, K = o.rig.head.getWorldPosition(V(0, 0, 0));
  c.act.arms.forEach((a) => {
    softTwist(a, 0.9); softWrist(a, 0.75); if (!c.seat) return;
    const P = (b) => b.getWorldPosition(V(0, 0, 0)), W = P(a.hand); if (W.distanceTo(K) < 0.3) return;
    const mid = a.mid ??= a.hand.children.find((b) => /Middle1$/.test(b.name)), M = W.clone().lerp(P(mid), 0.8), n = a.palm.clone().applyQuaternion(a.hand.getWorldQuaternion(new THREE.Quaternion())); let best = null;
    for (const l of o.legs) {
      const H = P(l.up), N = P(l.knee), d = N.clone().sub(H), t = clamp(M.clone().sub(H).dot(d) / d.lengthSq(), 0.25, 1), q = M.clone().sub(H.addScaledVector(d, t)), r = lerp(0.092, 0.07, t) + 0.02, g = q.length() - r;
      if (!best || g < best.g) best = { g, q: q.normalize() };
    }
    const g = best.g, up = smooth(clamp((best.q.y - 0.35) / 0.4, 0, 1)), down = smooth(clamp((-n.y - 0.2) / 0.4, 0, 1)), k = g > 0 ? -g * (1 - smooth(clamp((g - 0.1) / 0.1, 0, 1))) * up * down : Math.min(-g, 0.09); if (Math.abs(k) < 0.002) return;
    const wq = a.hand.getWorldQuaternion(new THREE.Quaternion()), pole = P(a.fore); twoBoneIK(a.up, a.fore, a.hand, W.addScaledVector(best.q, k), pole, 1);
    a.hand.quaternion.copy(a.fore.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq)); a.hand.updateMatrixWorld(true);
  });
}
function speak(c, dur) { c.speaking = Math.max(c.speaking ?? 0, clock + dur + 1.2); }   // (and a moment after, not back to idle between two lines)
// seated: put the hips on the chair whatever height the clip sits at (the in-place clips keep the hips over the root)
const SEAT_Y = 0.465 + 0.085;
function seatTo(c) {
  const o = c.o; o.root.updateMatrixWorld(true);
  const hp = o.rig.hips.getWorldPosition(_v);
  o.root.position.y += SEAT_Y - hp.y;
}
// props: Mráz's mug comes off the table into his hand while he drinks; Bajza's cigarette, its ember and the smoke
const smokeTex = canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(220,220,215,.55)'); g.addColorStop(1, 'rgba(220,220,215,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
const puffs = [];
function puff(p, v, size, life, a) {
  let s = puffs.find((q) => q.life <= 0);
  if (!s) { s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, fog: false })); s.renderOrder = 3; scene.add(s); puffs.push(s); s.vel = V(0, 0, 0); }
  s.position.copy(p); s.vel.copy(v); s.size = size; s.life = s.max = life; s.alpha = a; s.visible = true;
}
function puffTick(dt) {
  for (const s of puffs) {
    if (s.life <= 0) continue;
    s.life -= dt; const k = 1 - s.life / s.max;
    s.position.addScaledVector(s.vel, dt); s.vel.multiplyScalar(1 - dt * 0.9); s.vel.y += dt * 0.05;
    s.position.x += Math.sin(clock * 1.3 + s.max * 9) * dt * 0.03;
    s.scale.setScalar(s.size * (0.4 + k * 1.8)); s.material.opacity = s.alpha * Math.sin(Math.PI * Math.min(1, k * 1.4)) * (1 - k * 0.5);
    s.material.rotation += dt * 0.3;
    if (s.life <= 0) s.visible = false;
  }
}
function handNearHead(o, hand) { return hand.getWorldPosition(_v).distanceTo(o.rig.head.getWorldPosition(_v2)); }
function props(c, dt) {
  const o = c.o;
  if (c.mugP) {                                            // in his hand only while the clip holds one
    const inHand = c.act.name === 'SitDrink' && c.act.w < 0.5;
    c.mugP.visible = inHand; if (c.mugT) c.mugT.visible = !inHand;
    if (inHand) {                                          // upright beside the fingers, the handle toward them; tipped to the lips when drinking
      const head = o.rig.head.getWorldPosition(V(0, 0, 0)), g = c.mugP;
      {      // the clip drinks from a bottle, the hand up at his brow: with a mug the hand comes down until the rim is at the lips
        const f0 = c.palm(), hd = o.rig.head, B = (n) => o.model.getObjectByName('mixamorig' + c.mugSide + n), up = B('Arm'), fore = B('ForeArm'), hand = B('Hand');
        const c0 = f0.m1.clone().addScaledVector(f0.n, 0.042).addScaledVector(f0.fd, 0.012), F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), u = clamp((c0.y - head.y + 0.2) / 0.2, 0, 1), k = u * u * (3 - 2 * u);
        if (k > 0) {
          const e = o.rig.spine[2].getWorldPosition(V(0, 0, 0)), tilt = head.clone().sub(e).normalize(), lips = head.clone().addScaledVector(F, 0.12).addScaledVector(tilt, 0.075), to = hand.getWorldPosition(V(0, 0, 0)).addScaledVector(lips.addScaledVector(F, 0.03).sub(c0), k);
          const wq = hand.getWorldQuaternion(new THREE.Quaternion()), pole = fore.getWorldPosition(V(0, 0, 0)).addScaledVector(UP, -0.25 * k); twoBoneIK(up, fore, hand, to, pole, 1);
          hand.quaternion.copy(fore.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq)); hand.updateMatrixWorld(true);
        }
      }
      const f = c.palm();
      const ctr = f.m1.clone().addScaledVector(f.n, 0.042).addScaledVector(f.fd, 0.012);
      g.position.copy(ctr);
      const out = f.m1.clone().sub(ctr).setY(0); if (out.lengthSq() < 1e-6) out.set(1, 0, 0); out.normalize();
      g.quaternion.setFromUnitVectors(V(1, 0, 0), out);
      const k = clamp((0.3 - ctr.distanceTo(head)) / 0.16, 0, 1);
      g.position.y -= k * 0.035; g.position.addScaledVector(head.clone().sub(ctr).setY(0).normalize(), -k * 0.02);   // the rim at the lips, not over the nose
      if (k > 0) { const toF = head.clone().sub(ctr).setY(0).normalize(), ax = V(0, 0, 0).crossVectors(UP, toF).normalize(); g.quaternion.premultiply(_q.setFromAxisAngle(ax, k * 1.15)); }
    }
  }
  if (c.cig) {
    const near = handNearHead(o, c.cigHand) < c.nearD;
    c.drag = near ? (c.drag ?? 0) + dt : Math.max(0, (c.drag ?? 0) - dt * 0.6);
    c.ember.material.emissiveIntensity = 2 + (near ? 9 : 0) * Math.min(1, c.drag * 2) + Math.sin(clock * 9) * 0.4;
    c.emberLight.intensity = 0.05 + (near ? 0.35 : 0) * Math.min(1, c.drag * 2);
    c.wisp = (c.wisp ?? 0) - dt;
    if (c.wisp < 0) { c.wisp = 0.18; puff(c.ember.getWorldPosition(V(0, 0, 0)), V((Math.random() - 0.5) * 0.02, 0.09, (Math.random() - 0.5) * 0.02), 0.05, 3.2, 0.22); }
    if (near) c.inhaled = true;
    if (c.inhaled && !near && c.drag < 0.6) {           // the drag taken, a slow breath out toward the window
      c.inhaled = false;
      const m = o.rig.head.getWorldPosition(V(0, 0, 0)).addScaledVector(V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), 0.12).add(V(0, -0.06, 0));
      for (let i = 0; i < 6; i++) setTimeout(() => puff(m.clone(), V(Math.sin(o.yaw) * 0.25 + (Math.random() - 0.5) * 0.08, 0.05, Math.cos(o.yaw) * 0.25 + (Math.random() - 0.5) * 0.08), 0.12, 3.5, 0.3), 500 + i * 140);
    }
  }
}
function fitProps(c) {
  const o = c.o, a = c.act;
  const clip = c.mug ? 'SitDrink' : c.smoke ? 'StandSmoke' : null; if (!clip) return;
  // sample the clip: the hand that comes to the face is the one holding it; note when it is nearest and farthest
  a.play(clip, { fade: 0.01, at: 0 });
  const s = { Left: { near: 9, far: 0 }, Right: { near: 9, far: 0 } };
  for (let t = 0; t < CLIPS[clip].duration; t += 0.2) {
    a.t = t; a.w = 0; a.update(0); placeOfficer(o); o.root.updateMatrixWorld(true);
    for (const side of ['Left', 'Right']) { const d = handNearHead(o, side === 'Left' ? o.rig.lHand : o.rig.rHand), e = s[side]; if (d < e.near) { e.near = d; e.tn = t; } if (d > e.far) { e.far = d; e.tf = t; } }
  }
  const side = s.Left.near < s.Right.near ? 'Left' : 'Right', h = side === 'Left' ? o.rig.lHand : o.rig.rHand;
  const B = (n) => o.model.getObjectByName(`mixamorig${side}Hand${n}`) || h;
  const at = (t) => { a.t = t; a.w = 0; a.update(0); o.root.updateMatrixWorld(true); };
  const W = (b) => b.getWorldPosition(V(0, 0, 0));
  const frame = () => {                                          // palm normal (toward the palm), finger direction
    const hw = W(h), m1 = W(B('Middle1')), m3 = W(B('Middle3')), i1 = W(B('Index1')), p1 = W(B('Pinky1'));
    const fd = m1.clone().sub(hw).normalize(), lat = i1.clone().sub(p1).normalize();
    let n = V(0, 0, 0).crossVectors(fd, lat).normalize();
    const curl = m3.clone().sub(m1); if (curl.dot(n) < 0) n.negate();
    return { hw, m1, fd, n };
  };
  const attach = (g, worldPos, worldQ) => {                      // keep a world placement as the hand's child
    h.add(g); const sc = h.getWorldScale(V(0, 0, 0)).x;
    g.position.copy(h.worldToLocal(worldPos.clone())); g.quaternion.copy(h.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldQ)); g.scale.setScalar(1 / sc);
  };
  if (c.mug) {                                                   // fingers through the handle: placed each frame (props)
    const m = mugs[1].clone(true); c.mugT = mugs[1];
    const g = new THREE.Group(); m.position.set(0, -0.045, 0); m.rotation.set(0, 0, 0); g.add(m); scene.add(g);
    c.mugP = g; c.palm = frame; c.mugSide = side;
  }
  if (c.smoke) {                                                 // between the index and middle fingers, the lit end away from the face
    at(s[side].tn); const f = frame();
    const mid = W(B('Index2')).add(W(B('Middle2'))).multiplyScalar(0.5);
    let dir = f.n.clone().negate(); if (dir.dot(W(o.rig.head).sub(mid)) > 0) dir.negate();
    const g = new THREE.Group();
    const cig = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.065, 8).rotateZ(Math.PI / 2), std('#eeeae0', 0.8)); cig.position.x = 0.025; g.add(cig);
    const filt = new THREE.Mesh(new THREE.CylinderGeometry(0.0039, 0.0039, 0.022, 8).rotateZ(Math.PI / 2), std('#c9934e', 0.8)); filt.position.x = -0.018; g.add(filt);
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.0041, 8, 6), std('#3a2a20', 0.9, 0, { emissive: new THREE.Color('#ff5a1a'), emissiveIntensity: 2 })); ember.position.x = 0.058; g.add(ember);
    const L = new THREE.PointLight('#ff6a2a', 0.05, 0.8, 2); L.position.x = 0.066; g.add(L);
    attach(g, mid, new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), dir));
    c.cig = g; c.ember = ember; c.emberLight = L; c.cigHand = h; c.nearD = s[side].near + 0.045;   // (a drag: the hand about as close as the clip ever brings it)
  }
}

/* ───────────── Player: first person ───────────── */
const P = { pos: V(-3.2, 0, -1.2), yaw: -2.1, pitch: -0.05, eye: 1.68, bob: 0, vel: V(0, 0, 0) };
const keys = new Set();
let running = false, started = false, clock = 0, locked = false, overlay = null;
const state = { done: new Set(), stage: 'news', cmdT: -1, endT: -1, talking: null };

canvas.addEventListener('click', () => { if (started && !overlay) canvas.requestPointerLock?.(); });
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  if (!locked && started && !overlay && state.stage !== 'end') pause(true);
});
addEventListener('mousemove', (e) => { if (locked) lookBy(e); });
function lookBy(e) {
  if (!running) return;
  P.yaw -= e.movementX * CFG.sens; P.pitch = clamp(P.pitch - e.movementY * CFG.sens, -1.2, 1.1);
}
// phones (src/touch.js): no mouse to lock, the pause comes from its button
window.__touch = { kind: 'prolog', look: (x, y) => lookBy({ movementX: x * 0.0022 / CFG.sens, movementY: y * 0.0022 / CFG.sens }), pause: () => { if (started && !overlay && state.stage !== 'end') pause(true); } };
import('./touch.js');
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (overlay === 'map' && (e.code === 'KeyE' || e.code === 'Escape')) { closeMap(); return; }
  keys.add(e.code);
  if (e.code === 'KeyE' && running) interact();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function pause(on) {
  running = !on;
  const intro = $('#intro');
  if (on) { intro.hidden = false; $('#start').textContent = 'Pokračovať'; document.body.classList.remove('playing'); ac?.suspend?.(); }
  else { intro.hidden = true; document.body.classList.add('playing'); ac?.resume?.(); }
}
$('#start').addEventListener('click', () => {
  initAudio();
  if (!started) { started = true; newsT = 0; $('#fade').classList.add('clear'); }
  pause(false);
  canvas.focus(); canvas.requestPointerLock?.();
});

function collide(p) {
  const r = 0.28;
  p.x = clamp(p.x, ROOM.x0 + r, ROOM.x1 - r); p.z = clamp(p.z, ROOM.z0 + r, ROOM.z1 - r);
  for (const [x0, z0, x1, z1] of colliders) {
    const cx = clamp(p.x, x0, x1), cz = clamp(p.z, z0, z1), dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
    if (d < r) { if (d < 1e-4) { p.x = x0 - r; continue; } p.x = cx + dx / d * r; p.z = cz + dz / d * r; }
  }
  for (const c of people) {
    if (!c.o.root.visible) continue;
    const dx = p.x - c.o.pos.x, dz = p.z - c.o.pos.z, d = Math.hypot(dx, dz), rr = c.seat ? 0.5 : 0.45;
    if (d < rr && d > 1e-4) { p.x = c.o.pos.x + dx / d * rr; p.z = c.o.pos.z + dz / d * rr; }
  }
}
function movePlayer(dt) {
  const stick = window.__touch?.vec, f = stick ? stick.y : (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const s = stick ? stick.x : (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  let wx = fx * f + -fz * s, wz = fz * f + fx * s; const L = Math.hypot(wx, wz); if (L > 1) { wx /= L; wz /= L; }
  const sp = keys.has('ShiftLeft') ? 2.4 : 1.45;
  P.vel.x = damp(P.vel.x, wx * sp, 10, dt); P.vel.z = damp(P.vel.z, wz * sp, 10, dt);
  P.pos.x += P.vel.x * dt; P.pos.z += P.vel.z * dt; const goX = P.pos.x, goZ = P.pos.z;
  collide(P.pos); bump(P.vel, goX, goZ, P.pos, dt);
  const hs = Math.hypot(P.vel.x, P.vel.z);
  const prev = P.bob; P.bob += dt * hs * 5.2;
  if (Math.floor(prev / Math.PI) !== Math.floor(P.bob / Math.PI) && hs > 0.5) thunk(70 + Math.random() * 20, 0.09, 0.07);
  camera.position.set(P.pos.x, P.eye + Math.sin(P.bob * 2) * 0.018 * Math.min(1, hs), P.pos.z);
  camera.rotation.set(P.pitch, P.yaw, Math.sin(P.bob) * 0.004 * hs, 'YXZ');
}

/* ───────────── Interactions ───────────── */
const promptEl = $('#prompt');
function targets() {
  const T = [];
  if (!state.done.has('map')) T.push({ id: 'map', p: V(MAP.x, 1.6, ROOM.z0), r: 1.7, label: 'Prezrieť si mapu väznice' });
  else T.push({ id: 'map', p: V(MAP.x, 1.6, ROOM.z0), r: 1.7, label: 'Znova si pozrieť mapu' });
  const b = people.find((c) => c.id === 'bajza'), s = people.find((c) => c.id === 'stefko');
  if (b && !state.talking) T.push({ id: 'bajza', p: V(b.o.pos.x, 1.6, b.o.pos.z), r: 1.6, label: state.done.has('bajza') ? 'Bajza' : 'Prihovoriť sa Bajzovi' });
  if (s && !state.talking) T.push({ id: 'stefko', p: V(s.o.pos.x, 1.1, s.o.pos.z), r: 1.6, label: state.done.has('stefko') ? 'Štefko' : 'Prihovoriť sa Štefkovi' });
  if (newsT >= 0 && newsT < 1000) T.push({ id: 'tv', p: volKnob.getWorldPosition(new THREE.Vector3()), r: 0.9, label: state.cmdSaid ? 'Vypnúť televízor' : tvBoost ? 'Stíšiť televízor' : 'Zosilniť televízor' });
  if (state.stage === 'gear') T.push({ id: 'gear', p: V(GEAR.x - 0.15, 0.6, -0.9), r: 1.6, label: 'Vziať si výstroj' });
  return T;
}
let aimed = null;
function updatePrompt() {
  const fwd = _v.set(0, 0, -1).applyQuaternion(camera.quaternion);
  aimed = null; let best = 0.92;
  for (const t of targets()) {
    const d = _v2.subVectors(t.p, camera.position), L = d.length();
    if (L > t.r + 0.6) continue;
    const c = d.normalize().dot(fwd);
    if (c > best) { best = c; aimed = t; }
  }
  promptEl.classList.toggle('on', !!aimed && running && !overlay);
  if (aimed) promptEl.innerHTML = `<kbd>E</kbd> ${aimed.label}`;
}
function interact() {
  if (!aimed) return;
  const id = aimed.id;
  if (id === 'map') { openMap(); return; }
  if (id === 'tv') {
    click();
    if (state.cmdSaid) { newsT = 1000; return; }
    tvBoost = tvBoost ? 0 : 1;
    if (tvBoost && !state.tvSaid) { state.tvSaid = true; talk([['MRÁZ', 'No vidíš. Aspoň niekto.']], 0.5); }
    return;
  }
  if (id === 'gear') { takeGear(); return; }
  if (state.talking) return;
  const c = people.find((p) => p.id === id);
  c.look = camera.position; c.lookW = 1;
  const lines = id === 'bajza'
    ? (state.done.has('bajza') ? [['BAJZA', 'Choď sa vyspať, Pali. Zajtra to bude dlhý deň.']] : [
      ['KŇAZOVIČ', 'Imro, ty si tam vraj slúžil.'],
      ['BAJZA', 'Šesť rokov. Hrad má steny meter hrubé. Kto tam vlezie prvý, ten vylezie posledný.'],
      ['BAJZA', 'Pod múrom ide starý odvodňovací kanál, K-7. Za Husáka tade chodili smetiari.', 0.4],
      ['BAJZA', 'Ak o ňom vieme my, vedia aj oni.', 0.3],
      ['KŇAZOVIČ', 'A tí chlapi vnútri?'],
      ['BAJZA', 'Väčšina je tam, lebo sa bojí tých druhých. Na to zajtra nezabudni.'],
    ])
    : (state.done.has('stefko') ? [['ŠTEFKO', 'Hráš, alebo sa len pozeráš?']] : [
      ['KŇAZOVIČ', 'Čo hovoríš, Jano, pustia nás tam?'],
      ['ŠTEFKO', 'Pustia. Však počuješ – termín platí. Ráno sadneme do dodávok a hotovo.'],
      ['ŠTEFKO', 'Akurát bez flinty. Nové pravidlá. Obušok a štít, ako na futbale.', 0.4],
      ['KŇAZOVIČ', 'Možno je to tak lepšie.'],
      ['ŠTEFKO', 'Povedz to tým s bodcami.'],
    ]);
  state.talking = { id, until: clock + talk(lines) };
}
const mapEl = $('#mapView');
function openMap() { overlay = 'map'; mapEl.hidden = false; promptEl.classList.remove('on'); markDone('map'); }
function closeMap() { overlay = null; mapEl.hidden = true; }
let tvBoost = 0;
function markDone(id) {
  if (state.done.has(id)) return; state.done.add(id);
  document.querySelector(`#objs [data-o="${id}"]`)?.classList.add('done');
}
function takeGear() {
  markDone('gear'); gear.visible = false; thunk(140, 0.18, 0.3); setTimeout(() => thunk(90, 0.25, 0.3), 220);
  say('KŇAZOVIČ', 'Obušok, štít, maska. Hotovo.', { dur: 3 });
  state.stage = 'end'; state.endT = clock + 3.2;
}
function finish() {
  try { const p = JSON.parse(localStorage.getItem('leopoldov_progress') || '{}') || {}; p.prolog = true; localStorage.setItem('leopoldov_progress', JSON.stringify(p)); } catch { /* private mode */ }
  document.exitPointerLock?.(); running = false; document.body.classList.remove('playing');
  const end = $('#end'); end.hidden = false; requestAnimationFrame(() => end.classList.add('on'));
  if (ac) master.gain.setTargetAtTime(0, ac.currentTime, 0.8);
}

/* ───────────── The evening's script ───────────── */
let commander = null, flick = 0, tvLevel = 0.8;
function story(dt) {
  // the colleagues react to the minister
  const fire = (key, at, lines) => { if (!state[key] && newsT >= at) { state[key] = true; talk(lines); } };
  const react = (id, clip) => { const c = people.find((q) => q.id === id); if (c?.act) c.react = clip; };
  if (!state.r0 && newsT >= 31) { state.r0 = true; react('kollar', 'SitAnnoyed'); }
  if (!state.r4 && newsT >= 40) { state.r4 = true; react('stefko', 'SitDisapprove'); }
  fire('r1', 20, [['MRÁZ', 'Zase tá strecha.']]);
  fire('r2', 46.2, [['ŠTEFKO', 'Tak to je jasné. Zajtra ideme my.']]);
  fire('r3', 50, [['BAJZA', 'Hm.'], ['KOLLÁR', 'Konečne niekto povedal, ako to je.', 0.6]]);
  if (!state.r5 && newsT >= 55) { state.r5 = true; react('stefko', 'SitLaugh'); }
  if (newsT >= 59 && !state.done.has('tv')) markDone('tv');
  // after the news: the door, the commander, the orders
  if (state.stage === 'news' && newsT >= 66 && !state.talking) {
    state.stage = 'cmd'; state.cmdT = clock;
    commander.o.root.visible = true; thunk(60, 0.4, 0.5);
  }
  if (state.stage === 'cmd') {
    const k = clock - state.cmdT;
    door.rotation.y = -Math.min(1, k / 0.9) * 1.6 * (k < 9 ? 1 : Math.max(0, 1 - (k - 9) / 1.2));
    const c = commander;
    if (k < 2.6) { const v = c.walk = 0.15 + 1.05 * Math.min(1, k / 0.35, (2.6 - k) / 0.45); if (c.act) c.act.fresh = true; c.o.yaw = lookYaw(c.o.pos.x, c.o.pos.z, -1.6, -0.6); c.o.pos.x += Math.sin(c.o.yaw) * v * dt; c.o.pos.z += Math.cos(c.o.yaw) * v * dt; }
    else { if (c.walk && c.act) c.act.play('StandTalk', { fade: 0.5 }); c.walk = 0; c.o.yaw = damp(c.o.yaw, lookYaw(c.o.pos.x, c.o.pos.z, TABLE.x, TABLE.z), 4, dt); c.look = camera.position; c.lookW = 0.6; }
    if (k > 1.2 && !state.cmdSaid) {
      state.cmdSaid = true;
      for (const p of people) { p.look = c.o.rig.head.getWorldPosition(new THREE.Vector3()); p.lookW = 0.8; }
      talk([
        ['VELITEĽ', 'Vypnite to. Počúvajte.'],
        ['VELITEĽ', 'Zajtra o piatej nástup na dvore. O šiestej odchod do Leopoldova, štyri dodávky.', 0.3],
        ['VELITEĽ', 'Výstroj: obušok, štít, plynová maska. Strelné zbrane zostávajú v sklade – to je rozkaz z ministerstva.', 0.3],
        ['ŠTEFKO', 'A keď oni budú mať nože?'],
        ['VELITEĽ', 'Tak budete rozmýšľať skôr, ako ich budú mať v ruke. Kňazovič, výstroj si vyzdvihni hneď. Ostatní spať.', 0.4],
      ]);
      state.cmdEnd = clock + 21;
    }
    if (state.cmdSaid && clock > state.cmdEnd - 12 && newsT < 1000) { newsT = 1000; click(); }     // or somebody else gets up and does it
    if (state.cmdEnd && clock > state.cmdEnd) { state.stage = 'gear'; const li = document.querySelector('#objs [data-o="gear"]'); li.hidden = false; say('', 'Výstroj leží na lavici pri skrinkách.', { dur: 4 }); }
  }
  if (state.stage === 'end' && clock > state.endT && !state.ended) { state.ended = true; finish(); }
  if (state.talking && clock > state.talking.until) { const c = people.find((p) => p.id === state.talking.id); c.look = null; markDone(state.talking.id); state.talking = null; }
  // dialogue queue
  while (queue.length && queue[0][0] <= clock) { const [, who, text] = queue.shift(); say(who, text); }
  queue.sort((a, b) => a[0] - b[0]);
}

/* ───────────── Loop ───────────── */
let last = performance.now(), lastSub = -1;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  tick(dt, now);
  render(clock);
  requestAnimationFrame(frame);
}
function tick(dt, now = performance.now()) {
  if (running) {
    clock += dt;
    if (newsT >= 0) newsT += dt;
    movePlayer(dt);
    story(dt);
    // the TV's own lines as subtitles
    for (const seg of NEWS) for (const [t, text] of seg.lines || []) if (newsT >= t && lastSub < t && newsT < 1000) say(seg.who, text, { tv: true, note: seg.note || '' });
    if (newsT < 1000) lastSub = newsT;
    updatePrompt();
  }
  if (people.length) for (const c of [...people, commander]) if (c.o.root.visible) personTick(c, dt);
  puffTick(dt);
  // the set: the picture, its light; off = a dot that fades
  if (newsT >= 1000) { tvLevel = damp(tvLevel, 0, 5, dt); if (tvLevel > 0.02) { tvx.fillStyle = '#000'; tvx.fillRect(0, 0, TVW, TVH); tvx.fillStyle = `rgba(255,255,255,${tvLevel})`; tvx.beginPath(); tvx.arc(TVW / 2, TVH / 2, 6 + tvLevel * 20, 0, 7); tvx.fill(); tvTex.needsUpdate = true; } }
  else if (newsT >= 0) tvLevel = drawTV(newsT, clock);
  else { tvx.fillStyle = '#05070a'; tvx.fillRect(0, 0, TVW, TVH); tvTex.needsUpdate = true; tvLevel = 0.1; }
  if (volKnob) volKnob.rotation.z = damp(volKnob.rotation.z, tvBoost ? -1.6 : 0.6, 12, dt);
  tvLight.intensity = (2.4 + Math.sin(clock * 23) * 0.25 + Math.sin(clock * 7.3) * 0.3) * tvLevel;
  // one tube that won't settle
  flick -= dt; if (flick < 0) { flick = 0.05 + Math.random() * (Math.random() < 0.2 ? 0.1 : 3); }
  const on = flick > 0.08 || Math.random() < 0.5;
  tubeMat2.emissiveIntensity = on ? 3.2 : 0.4; tube2.intensity = on ? 5 : 0.8;
  audioTick(newsT, camera.position.distanceTo(tvLight.position) / (1 + tvBoost));
  if (!started) {                                            // title: a slow drift across the room toward the set
    const a = now / 1000 * 0.05;
    camera.position.set(-2.6 + Math.sin(a) * 0.3, 1.7, -2.0);
    camera.lookAt(TV.pos.x - 0.6, 1.05, TV.pos.z - 0.4);
  }
}

/* ───────────── Load ───────────── */
const startBtn = $('#start'), loadTxt = $('#loadTxt');
loadTxt.textContent = 'Načítavam kolegov…';
requestAnimationFrame(frame);
Promise.all([loadModel('Officer'), Promise.all([tex('officer_color.jpg', true), tex('officer_normal.jpg'), tex('officer_orm.jpg'), zone('officer_zones1.png'), zone('officer_zones2.png'), facesReady, loadFaces()]), loadClips().catch((e) => console.warn('prolog clips', e))])
  .then(([gltf, [color, normal, orm, zA, zB, faces]]) => {
    setTemplate(gltf, { color, normal, orm, zA, zB, faces });
    const mk = (c) => {
      const o = new Officer({ name: c.name, variant: c.variant, pos: V(c.x ?? 0, 0, c.z ?? 0), yaw: c.yaw ?? 0 });
      dress(o, c.cap === false ? { ...KITS[c.kit], head: null, hat: null } : KITS[c.kit]);
      o.root.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      o.rifle.visible = false;
      const r = { ...c, o };
      if (CLIPS.SitBreath && c.idle) { r.act = new Acting(o); fitProps(r); r.act.play(c.idle[0], { once: true, fade: 0.01, at: Math.random() * CLIPS[c.idle[0]].duration * 0.8 }); r.act.idle = true; r.idleT = 4 + Math.random() * 10; }
      return r;
    };
    for (const c of CAST) {
      if (c.seat) {
        c.yaw = lookYaw(c.x, c.z, TV.pos.x, TV.pos.z);
        if (CLIPS.SitBreath) { chair(c.x, c.z, c.yaw); c.x -= Math.sin(c.yaw) * 0.05; c.z -= Math.cos(c.yaw) * 0.05; }   // the hips a little behind the seat's middle
        else chair(c.x + Math.sin(c.yaw) * 0.12, c.z + Math.cos(c.yaw) * 0.12, c.yaw);
      }
      people.push(mk(c));
    }
    chair(TABLE.x - 1.25, TABLE.z - 0.1, Math.PI / 2);    // the empty one — his
    commander = mk({ ...COMMANDER, x: ROOM.x0 - 0.5, z: -1.75, yaw: Math.PI / 2 });
    commander.o.root.visible = false;
    renderer.compile(scene, camera);
    startBtn.disabled = false; startBtn.textContent = 'Začať'; loadTxt.textContent = '';
    $('#fade').classList.add('clear');
  })
  .catch((e) => { console.error(e); loadTxt.textContent = `Nepodarilo sa načítať (${e.message}). Obnov stránku.`; });

installImprove({ level: 'prolog', canvas, renderer, scene, camera, redraw: () => render(clock), isActive: () => running,
  getPose: () => ({ pos: [P.pos.x, P.pos.y, P.pos.z].map((v) => Math.round(v * 100) / 100), yaw: Math.round(P.yaw * 1000) / 1000, pitch: Math.round(P.pitch * 1000) / 1000, newsT: Math.round(newsT * 10) / 10 }),
  setPose: (p) => { P.pos.set(...p.pos); P.yaw = p.yaw; P.pitch = p.pitch; },
  meta: () => ({ level: { pos: [P.pos.x, P.pos.y, P.pos.z].map((v) => Math.round(v * 100) / 100), yaw: Math.round(P.yaw * 100) / 100, pitch: Math.round(P.pitch * 100) / 100, newsT: Math.round(newsT) } }) });
window.__prolog = { P, people, state, camera, scene, CLIPS, get commander() { return commander; }, newsT: () => newsT, setNews: (t) => { newsT = t; lastSub = t; }, step: (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) tick(dt); render(clock); } };
