// Leopoldovská vzbura — the dog handler (psovod) and his German shepherd (blender/dog/dog.py → models/dog/ovciak.glb).
//   loadDog()                 → once, before the first Dog
//   new Dog({ pos, yaw })     → dog.goal (where to), dog.sit, dog.look (a point or null), dog.pant, dog.bark(n); update(dt)
//   new DogTeam({ route })    → the man, the dog at his left heel and the leash; update(dt, { look, near })
// The dog moves by its feet: each paw stands where it was put until the gait lifts it (walk → trot by speed), the legs reach
// for the paws, the trunk rides on them. The coat is a few shells over the body, drawn in one instanced call.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { scene, camera, quality, clamp, lerp, damp, wrapAngle } from './core.js';
import { groundHeightAt } from './world.js';
import { Officer, solveArm, orientHand } from './officer.js';
import { dress, KITS } from './squad_gear.js';
import { voiceCtx, voiceBus } from './audio.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), X = V(1, 0, 0), Y = V(0, 1, 0), BASE = new URL('../', import.meta.url).href;
const ss = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const rx = (a, q = new THREE.Quaternion()) => q.setFromAxisAngle(X, a), ry = (a, q = new THREE.Quaternion()) => q.setFromAxisAngle(Y, a);
const eul = (x, y, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

// VB dog handler: field cap, working blouse, no rifle; the leash's spare end and a baton on the belt
KITS.psovod = { wear: { top: 'blouse', legs: 'trousers', cloth: '#56604a', legsCloth: '#4b5340', belt: '#4a2915', gear: [['holster', -80, { c: { tan: '#4a2915' } }], ['satchel', 158, { c: { canvas: '#5f5a3f' } }], ['torch', -140]], dirt: 0.35 },
  hat: ['cap', { crown: '#56604a', band: '#454d3b', piping: '#8c2226', cord: '#b9b5a6' }], cloth: '#56604a', drop: ['helmet'], mustache: true, skin: '#ecd8ca' };

/* ───────────── The coat ───────────── */
const HAIR = 0.05, FUR_V = `
attribute vec4 aFur; uniform float uShells; varying float vH; varying float vL; varying vec3 vRoot;`;
const FUR_V2 = `
#ifdef SHELL
  vH = float(gl_InstanceID + 1) / uShells;
#else
  vH = 0.0;
#endif
  vL = aFur.x * ${HAIR}; vRoot = position;
  transformed += normalize(objectNormal) * vL * (vH * 0.78 - 0.55) + (aFur.yzw * 2.0 - 1.0) * vL * vH * vH * 0.95;`;
const FUR_F = `
varying float vH; varying float vL; varying vec3 vRoot;
vec3 h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0);
  return mix(mix(mix(h3(i).x, h3(i + e.yxx).x, f.x), mix(h3(i + e.xyx).x, h3(i + e.yyx).x, f.x), f.y), mix(mix(h3(i + e.xxy).x, h3(i + e.yxy).x, f.x), mix(h3(i + e.xyy).x, h3(i + e.yyy).x, f.x), f.y), f.z); }`;
const FUR_F2 = `
  float tuft = vn(vRoot * 55.0), fine = 0.0;
#ifdef SHELL
  if (vL < 0.0015) discard;
  vec3 c = vRoot * 520.0, ic = floor(c), r = h3(ic); float w = length(fwidth(c));
  float d = length(fract(c) - (0.3 + 0.4 * r)) / 0.62, len = mix(0.45, 1.0, r.y) * mix(0.62, 1.08, tuft);
  float hair = len * (1.0 - d * d), far = mix(0.30, 0.72, tuft) * mix(0.75, 1.2, r.z);
  if (vH > mix(hair, far, smoothstep(0.7, 1.7, w))) discard;
  fine = (r.x - 0.5) * (1.0 - smoothstep(0.7, 1.7, w));
#endif
  float deep = vL > 0.0015 ? mix(0.42, 1.12, smoothstep(0.0, 0.8, vH)) : 1.0;
  diffuseColor.rgb *= deep * (1.0 + fine * 0.35) * mix(0.86, 1.1, tuft);`;
function furMaterial(src, shell, uShells) {
  const m = new THREE.MeshStandardMaterial({ name: shell ? 'DogFur' : 'DogSkin', map: src.map, roughness: 0.92, metalness: 0, envMapIntensity: 0.6 });
  if (shell) m.defines = { ...m.defines, SHELL: 1 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uShells = uShells;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + FUR_V).replace('#include <begin_vertex>', '#include <begin_vertex>' + FUR_V2);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + FUR_F).replace('#include <map_fragment>', '#include <map_fragment>' + FUR_F2)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (vL < 0.0015 && vRoot.z > 0.585) roughnessFactor = 0.4;');      // the nose is wet
  };
  m.customProgramCacheKey = () => 'dog' + (shell ? 1 : 0);
  return m;
}

/* ───────────── Loading ───────────── */
let T = null, loading = null; const takes = {};
export function loadDog() {
  return (loading ||= new GLTFLoader().loadAsync(BASE + 'models/dog/ovciak.glb').then((g) => {
    g.scene.traverse((o) => { if (!o.isMesh) return; const G = o.geometry;
      if (G.attributes.color) { if (o.material.name === 'Dog') G.setAttribute('aFur', G.attributes.color); G.deleteAttribute('color'); }
      o.material.vertexColors = false; });
    T = g.scene; return T;
  }));
}
function loadSounds() {
  if (takes.on || !voiceCtx()) return; takes.on = true;
  for (const [k, n] of [['bark', 4], ['growl', 1], ['pant', 1]]) { takes[k] = [];
    for (let i = 0; i < n; i++) fetch(`${BASE}models/sfx/dog/${k}-${i}.mp3`).then((r) => r.arrayBuffer()).then((b) => voiceCtx()?.decodeAudioData(b)).then((b) => {
      if (!b) return; const d = b.getChannelData(0); let a = 0, pk = 0; for (let j = 0; j < d.length; j++) pk = Math.max(pk, Math.abs(d[j]));
      while (a < d.length && Math.abs(d[a]) < pk * 0.12) a++;                  // the silence before the bark
      takes[k].push({ b, at: Math.max(0, a / b.sampleRate - 0.008), g: 0.8 / (pk || 1) }); }).catch(() => {}); }
}
function sound(k, pos, gain, rate = 1) {
  loadSounds(); const c = voiceCtx(), L = takes[k]; if (!c || !L?.length) return null;
  const t = L[Math.floor(Math.random() * L.length)], bus = voiceBus('room', pos); if (!bus) return null;
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = t.b; s.playbackRate.value = rate; g.gain.value = gain * t.g; s.connect(g).connect(bus); s.start(0, t.at); return s;
}

/* ───────────── The dog ───────────── */
const LEGS = [      // walk: left hind, left fore, right hind, right fore; trot: the diagonals together
  { n: 'L', fore: false, walk: 0, trot: 0 }, { n: 'L', fore: true, walk: 0.25, trot: 0.5 }, { n: 'R', fore: false, walk: 0.5, trot: 0.5 }, { n: 'R', fore: true, walk: 0.75, trot: 1 }];
const SIT = 0.80;                    // rad: how far the trunk is raised when he sits
const BARK = 0.34;
export class Dog {
  constructor({ pos = V(), yaw = 0 } = {}) {
    this.root = new THREE.Group(); this.model = cloneSkinned(T); this.root.add(this.model); scene.add(this.root);
    this.uShells = { value: 14 }; this.shells = [];
    const skins = []; this.inside = []; this.model.traverse((o) => { if (o.isMesh) skins.push(o); });
    for (const o of skins) { if (/^(Tooth|Tongue)$/.test(o.material.name)) this.inside.push(o); o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
      if (o.material.name !== 'Dog') { if (o.material.name !== 'Leather') o.castShadow = false; if (o.material.name === 'Eye') o.material.envMapIntensity = 1.6; continue; }
      const src = o.material; o.material = furMaterial(src, false, this.uShells);
      const G = new THREE.InstancedBufferGeometry(); for (const k in o.geometry.attributes) G.setAttribute(k, o.geometry.attributes[k]); G.setIndex(o.geometry.index); G.instanceCount = 14;
      const s = new THREE.SkinnedMesh(G, furMaterial(src, true, this.uShells)); s.name = 'DogFur'; s.frustumCulled = false; s.receiveShadow = true; s.castShadow = false;
      o.parent.add(s); s.position.copy(o.position); s.quaternion.copy(o.quaternion); s.scale.copy(o.scale); s.bind(o.skeleton, o.bindMatrix); this.shells.push(s); }
    this.root.updateMatrixWorld(true);
    this.B = {}; this.model.traverse((b) => { if (b.isBone) this.B[b.name] = b; });
    this.R = {}; for (const [n, b] of Object.entries(this.B)) this.R[n] = { q: b.quaternion.clone(), w: b.getWorldQuaternion(new THREE.Quaternion()), pw: b.parent.getWorldQuaternion(new THREE.Quaternion()), p: b.getWorldPosition(V()), l: b.position.clone() };
    const P = (n) => this.R[n].p, dist = (a, b) => P(a).distanceTo(P(b));
    this.legs = LEGS.map((l) => { const [top, mid, end, low, paw] = (l.fore ? ['Humerus', 'Fore', 'Meta', 'Paw', 'Scapula'] : ['Thigh', 'Shank', 'HMeta', 'HPaw', null]).map((k) => k && k + l.n);
      return { ...l, top, mid, end, paw: low, scap: paw, a: dist(top, mid), b: dist(mid, end), home: P(low).clone(), shin: P(end).clone().sub(P(low)), knee: P(mid).clone().sub(P(top)), at: V(), from: V(), sw: -1, dur: 0.3, lift: 0, bend: 0 }; });
    this.pos = pos.clone(); this.yaw = yaw; this.vel = V(); this.goal = null; this.phase = Math.random(); this.t = Math.random() * 9; this.sit = false; this.sitK = 0; this.look = null; this.pant = 0; this.pantK = 0;
    this.speed = 0; this.barks = 0; this.barkT = -1; this.jaw = 0; this.lookY = 0; this.lookX = 0; this.wag = 0; this.ear = [0, 0]; this.earT = 1; this.alert = 0; this.turn = 0; this.maxSpeed = 3.2;
    this.place();
  }
  /** Straight to where pos and yaw say, all four paws down. */
  place() { this.vel.set(0, 0, 0); this.gy = this.pos.y; for (const l of this.legs) { l.sw = -1; this.home(l, l.at); } }
  home(l, out, ahead = 0) { out.copy(l.home); if (l.fore === false && this.sitK > 0) out.lerp(_h.set(l.home.x * 1.25, l.home.y, 0.045), ss(this.sitK)); out.applyAxisAngle(Y, this.yaw + this.turn * ahead).add(this.pos).addScaledVector(this.vel, ahead); out.y = this.ground(out) + l.home.y; return out; }
  ground(p) { return groundHeightAt(p.x, p.z, this.pos.y + 0.1); }
  /** All four paws under him: only then does he sit. */
  settled() { return this.legs.every((l) => l.sw < 0 && this.home(l, _b).sub(l.at).setY(0).length() < 0.07); }
  bark(n = 1) { this.barks = Math.max(this.barks, n); this.alert = 1; }
  growl() { sound('growl', this.pos, 0.5); }
  dispose() { scene.remove(this.root); this.breath?.stop?.(); }

  move(dt) {
    const g = this.goal, d = g ? _a.set(g.x - this.pos.x, 0, g.z - this.pos.z) : _a.set(0, 0, 0), D = d.length();
    let want = 0; const stay = this.sit || this.sitK > 0.05;
    if (!stay && D > (this.speed > 0.1 ? 0.04 : 0.22)) want = Math.min(this.maxSpeed, D * 1.9 + (g.speed ?? 0));
    const dir = D > 0.05 ? Math.atan2(d.x, d.z) : this.yaw, face = want > 0.25 ? dir : (g?.yaw ?? this.yaw), off = wrapAngle(face - this.yaw);
    const rate = clamp(off * 4, -3.4, 3.4) * (stay ? 0 : 1); this.turn = damp(this.turn, rate, 9, dt); this.yaw += this.turn * dt;
    want *= clamp(1.25 - Math.abs(wrapAngle(dir - this.yaw)) * 0.8, 0.12, 1);                       // first round, then on
    this.speed += clamp(want - this.speed, -4.5 * dt, 3 * dt); if (this.speed < 0.02 && want === 0) this.speed = 0;
    this.vel.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(this.speed); this.pos.addScaledVector(this.vel, dt); this.pos.y = groundHeightAt(this.pos.x, this.pos.z, this.pos.y + 0.1);
    this.gy = damp(this.gy, this.pos.y, 10, dt);
  }
  step(dt) {
    const v = this.speed, tr = this.trot = ss((v - 1.55) / 0.7), f = lerp(0.95 + 0.62 * v, 1.55 + 0.36 * v, tr), duty = lerp(0.63, 0.43, tr), go = v > 0.12;
    if (go) this.phase = (this.phase + f * dt) % 1;
    for (const l of this.legs) {
      const ph = (this.phase + lerp(l.walk, l.trot, tr)) % 1;
      if (l.sw < 0) {
        const off = this.home(l, _b).sub(l.at).setY(0).length(), late = go && ph >= duty && ph < duty + 0.2;
        const still = !go && off > 0.05 && !this.legs.some((q) => q.sw >= 0);
        if (late || still || off > 0.36 || (l.miss > 0.025 && this.legs.filter((q) => q.sw >= 0).length < 2))      /* a leg stretched to its end steps early */ { l.sw = 0; l.from.copy(l.at); l.dur = go ? (1 - duty) / f : 0.24; l.high = go ? lerp(0.055, 0.075, tr) : 0.04; }
      }
      if (l.sw >= 0) {
        l.sw += dt / l.dur; const u = Math.min(1, l.sw), left = (1 - u) * l.dur;
        this.home(l, _b, go ? left + duty / f * 0.5 : 0); const e = ss(u); l.at.x = lerp(l.from.x, _b.x, e); l.at.z = lerp(l.from.z, _b.z, e);
        l.lift = Math.sin(Math.PI * Math.pow(u, 0.8)) * l.high; l.at.y = lerp(l.from.y, _b.y, e);
        l.bend = Math.sin(Math.PI * Math.min(1, u * 1.15)) * (go ? 1 : 0.5); if (l.sw >= 1) { l.sw = -1; l.lift = 0; l.bend = 0; }
      } else {                                              // the heel comes up before the paw leaves the ground
        const back = clamp(-_b.copy(l.at).sub(this.pos).applyAxisAngle(Y, -this.yaw).z + l.home.z, 0, 0.4); l.push = damp(l.push ?? 0, go ? back * 2.4 : 0, 20, dt);
      }
      if (this.sitK > 0 && !l.fore) { this.home(l, _b); l.at.lerp(_b, 1 - Math.exp(-9 * dt)); l.lift = Math.max(l.lift, Math.sin(Math.PI * this.sitK) * 0.02); }
    }
  }
  set(n, q) { const r = this.R[n]; this.B[n].quaternion.copy(r.pw).invert().multiply(q).multiply(r.pw).multiply(r.q); }
  /** A bone turned, in the world, to the bind pose moved by q (k: how much of it). */
  turnTo(n, q, k = 1) { const b = this.B[n]; b.parent.getWorldQuaternion(_q).invert().multiply(_q2.copy(q).multiply(this.R[n].w)); b.quaternion.slerp(_q, k); b.updateMatrixWorld(true); }
  aim(n, child, to) {
    const b = this.B[n], a = b.getWorldPosition(_c), f = this.B[child].getWorldPosition(_d).sub(a).normalize(), t = _e.copy(to).sub(a).normalize();
    _q.setFromUnitVectors(f, t).multiply(b.getWorldQuaternion(_q2)); b.quaternion.copy(b.parent.getWorldQuaternion(_q2).invert().multiply(_q)); b.updateMatrixWorld(true);
  }
  update(dt) {
    dt = Math.min(dt, 0.05); this.t += dt; const t = this.t;
    this.sitK = clamp(this.sitK + (this.sit && this.speed < 0.05 && (this.sitK > 0 || this.settled()) ? dt / 0.75 : -dt / 0.6), 0, 1);
    this.move(dt); this.step(dt);
    const k = ss(this.sitK), v = this.speed, go = clamp(v / 0.6, 0, 1), tr = this.trot, w = this.phase * Math.PI * 2;
    /* barking: the jaw, the head thrown forward, the sound */
    if (this.barkT < 0 && this.barks > 0) { this.barks--; this.barkT = 0; this.gap = 0.12 + Math.random() * 0.22; sound('bark', this.pos, 1.1, 0.92 + Math.random() * 0.1); }
    let bk = 0; if (this.barkT >= 0) { this.barkT += dt; bk = this.barkT < BARK ? Math.sin(Math.PI * Math.pow(this.barkT / BARK, 0.6)) : 0; if (this.barkT > BARK + this.gap) this.barkT = -1; }
    this.alert = damp(this.alert, this.look && !this.pant ? 0.7 : 0, 1.2, dt);
    this.pantK = damp(this.pantK, this.pant && bk === 0 ? 1 : 0, 3, dt); const pt = Math.sin(t * 2 * Math.PI * 3.1) * this.pantK;
    if (this.pantK > 0.5 && !this.breath && camera.position.distanceTo(this.pos) < 9) { this.breath = sound('pant', this.pos, 0.16); if (this.breath) this.breath.onended = () => { this.breath = null; }; }
    if (this.pantK < 0.3 && this.breath) { try { this.breath.stop(); } catch { /* ended */ } this.breath = null; }
    /* the trunk */
    this.root.position.copy(this.pos); this.root.position.y = 0; this.root.rotation.y = this.yaw;
    const Hr = this.R.Hips, br = Math.sin(t * 1.9) * (1 - this.pantK), bob = go * (lerp(0.007, 0.014, tr) * Math.cos(2 * w + lerp(0.6, 0, tr))) - go * lerp(0.016, 0.026, tr);
    const gF = (this.legs[1].at.y - this.legs[1].home.y + this.legs[3].at.y - this.legs[3].home.y) / 2, gH = (this.legs[0].at.y - this.legs[0].home.y + this.legs[2].at.y - this.legs[2].home.y) / 2, slope = -Math.atan2(gF - gH, 0.5) * (1 - k);
    const pitch = slope - SIT * k - bk * 0.05 * (1 - k), chestZ = this.R.Chest.p.z - Hr.p.z, chestY = this.R.Chest.p.y - Hr.p.y;
    const hy = lerp(Hr.p.y, 0.186, k), hz = lerp(Hr.p.z, this.R.Chest.p.z - 0.035 - chestZ * Math.cos(SIT) + chestY * Math.sin(SIT), k);
    this.B.Hips.position.copy(Hr.l).add(_a.set(-Math.sin(w) * 0.010 * go * (1 - tr) + this.turn * 0.004, hy - Hr.p.y + bob + lerp((gF + gH) / 2, gH, 0.6), hz - Hr.p.z).applyQuaternion(_q.copy(Hr.pw).invert()));
    const sway = Math.sin(w) * go * lerp(0.055, 0.02, tr), bendY = clamp(this.turn * 0.09, -0.22, 0.22);
    this.set('Hips', eul(pitch - 0.14 * k, sway - bendY, Math.sin(w) * 0.035 * go));
    this.set('Spine1', eul(0.03 * k + br * 0.004, -sway * 0.7 + bendY * 0.7)); this.set('Spine2', eul(0.05 * k, -sway * 0.7 + bendY * 0.7)); this.set('Chest', eul(0.34 * k + br * 0.008 + pt * 0.006, -sway * 0.3 + bendY * 0.6, -Math.sin(w) * 0.03 * go));
    this.root.updateMatrixWorld(true);
    /* the head: where he looks, carried level by the neck */
    this.B.Head.getWorldPosition(_c); let ly = Math.sin(t * 0.31) * 0.35 * (1 - go) + this.turn * 0.25, lx = lerp(0.04, 0.16, go) + Math.sin(t * 0.47) * 0.05;
    if (this.look) { _a.copy(this.look).sub(_c); const y = wrapAngle(Math.atan2(_a.x, _a.z) - this.yaw); if (Math.abs(y) < 2.2) { ly = clamp(y, -1.25, 1.25); lx = clamp(-Math.atan2(_a.y, Math.hypot(_a.x, _a.z)), -0.55, 0.45); } }
    this.lookY = damp(this.lookY, ly, 4.5, dt); this.lookX = damp(this.lookX, lx - bk * 0.22 + pt * 0.012, bk ? 26 : 5, dt);
    const nod = go * Math.cos(2 * w + 0.8) * 0.03, low = go * 0.20 * (1 - this.alert * 0.5) - bk * 0.05;                      // walking, the neck comes down
    this.set('Neck', eul(low * 0.8 + 0.10 * k + bk * 0.16, this.lookY * 0.18)); this.set('Neck2', eul(low * 0.5 + 0.16 * k + bk * 0.10, this.lookY * 0.22)); this.B.Neck.updateMatrixWorld(true);
    this.turnTo('Head', eul(this.lookX + nod, this.yaw + this.lookY, Math.sin(t * 0.23) * 0.04 * (1 - go)));
    const open = Math.max(bk * 0.42, this.pantK * (0.19 + 0.035 * Math.sin(t * 2 * Math.PI * 3.1))); this.jaw = damp(this.jaw, open, 40, dt); this.set('Jaw', rx(this.jaw)); for (const m of this.inside) m.visible = this.jaw > 0.05;
    this.earT -= dt; if (this.earT < 0) { this.earT = 0.8 + Math.random() * 3.5; const i = Math.random() < 0.5 ? 0 : 1; this.ear[i] = (Math.random() - 0.5) * 0.7; this.earOff = 0.3; }
    for (const [i, n] of ['EarL', 'EarR'].entries()) { this.ear[i] = damp(this.ear[i], 0, 3, dt); this.set(n, eul(-go * 0.12 - this.pantK * 0.16 + this.alert * 0.05, this.ear[i], (i ? 1 : -1) * -0.05 * this.pantK)); }
    /* the tail: hangs, swings with the hips, lies on the ground when he sits; wags when he is pleased */
    this.wag = damp(this.wag, this.happy ? 1 : 0, 2, dt); const up = -0.18 * go - this.alert * 0.22 * (1 - k);
    [0.40, 0.98, 0.95, 0.66].forEach((a, i) => { const s = Math.sin(t * 9 - i * 0.7) * this.wag * (0.10 + i * 0.09) + Math.sin(w - i * 0.8) * go * 0.05 * (i + 1) + Math.sin(t * 0.7 - i * 0.5) * 0.03 * i * (1 - go) - this.turn * 0.05 * i;
      this.turnTo('Tail' + (i + 1), eul(lerp(-up * (1 + i * 0.25), a, k), this.yaw + s)); });
    /* the legs */
    for (const l of this.legs) {
      const F = _f.copy(l.at); F.y += l.lift; const loc = _b.copy(F).sub(this.root.position).applyAxisAngle(Y, -this.yaw), ahead = loc.z - l.home.z;
      const fold = l.fore ? l.bend * 1.05 + (l.push ?? 0) * 0.9 * (l.sw < 0 ? 1 : 0.4) : lerp(l.bend * 0.55 + (l.push ?? 0) * (l.sw < 0 ? 1.1 : 0.5), -1.02, k), yaw = this.yaw + (l.fore ? 0 : (l.n === 'L' ? 1 : -1) * 0.14 * k);
      const Q = eul(fold, yaw); if (l.scap) { this.set(l.scap, rx(clamp(-ahead * 1.7, -0.42, 0.42) + SIT * 0.8 * k)); const sr = this.R[l.scap];      // a dog's shoulder blade slides on the ribs: a third of his reach
        this.B[l.scap].position.copy(sr.l).add(_a.set(0, -Math.abs(ahead) * 0.09, clamp(ahead * 0.32, -0.06, 0.06)).multiplyScalar(1 - k).applyQuaternion(_q.copy(sr.pw).invert())); this.B[l.scap].updateMatrixWorld(true); }
      const E = _g.copy(l.shin).applyQuaternion(Q).add(F), top = this.B[l.top].getWorldPosition(V());
      const pole = l.knee.clone().applyAxisAngle(X, l.fore ? 0 : -0.5 * k); if (!l.fore) pole.x += (l.n === 'L' ? 1 : -1) * 0.03 * k; pole.applyAxisAngle(Y, this.yaw).multiplyScalar(2).add(top);
      const n = E.clone().sub(top), D = clamp(n.length(), Math.abs(l.a - l.b) + 0.004, l.a + l.b - 0.002); n.normalize();
      const c = clamp((l.a * l.a + D * D - l.b * l.b) / (2 * l.a * D), -1, 1), m = pole.sub(top); m.addScaledVector(n, -m.dot(n)).normalize();
      this.aim(l.top, l.mid, top.clone().addScaledVector(n, l.a * c).addScaledVector(m, l.a * Math.sqrt(1 - c * c))); this.aim(l.mid, l.end, top.addScaledVector(n, D)); l.miss = Math.max(0, E.distanceTo(top));
      this.turnTo(l.end, Q); this.turnTo(l.paw, eul(l.bend * (l.fore ? 0.9 : 0.7), yaw));
    }
    this.coat();
  }
  coat() {                                                      // fewer shells far away
    const d = camera.position.distanceTo(this.root.position) * camera.fov / 60, hi = quality.level === 'high' ? 1 : 0.7, n = d > 40 ? 0 : Math.round(clamp(26 - d * 1.6, 5, 22) * hi);
    this.uShells.value = Math.max(1, n); for (const s of this.shells) { s.visible = n > 0; s.geometry.instanceCount = n; }
  }
  ring(out) { return this.B.Neck.localToWorld(out.copy(this.ringAt ??= this.B.Neck.worldToLocal(this.findRing()))); }
  findRing() {                                                  // (where the steel ring is in the bind pose)
    let c = null; this.model.traverse((o) => { if (o.isMesh && o.material.name === 'Steel') { const i = o.geometry.attributes.position, p = V(); let y = -1; for (let j = 0; j < i.count; j++) { o.getVertexPosition(j, p); o.localToWorld(p); if (p.y > y) { y = p.y; c = p.clone(); } } } });
    return c;
  }
}
const _h = V(), _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _f = V(), _g = V(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/* ───────────── The leash: a flat leather strap hanging between the hand and the collar ───────────── */
class Leash {
  constructor(len = 1.25, n = 22) {
    this.len = len; this.n = n; const G = new THREE.BufferGeometry(), idx = []; this.P = new Float32Array((n + 1) * 4 * 3); G.setAttribute('position', new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; idx.push(a, a + 4, b, b, a + 4, b + 4); }
    G.setIndex(idx); this.mesh = new THREE.Mesh(G, new THREE.MeshStandardMaterial({ color: '#2f1a0c', roughness: 0.6, flatShading: true, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.mesh.castShadow = true; scene.add(this.mesh);
    this.C = Array.from({ length: n + 1 }, () => V());
  }
  update(a, b, floor) {
    const d = a.distanceTo(b), L = Math.max(this.len, d * 1.005), sag = Math.sqrt(Math.max(0, 3 / 8 * d * (L - d))) || 0, t = V(), s = V(), u = V();
    this.C.forEach((p, i) => { const k = i / this.n; p.lerpVectors(a, b, k); p.y = Math.max(p.y - 4 * sag * k * (1 - k), floor + 0.012); });
    this.C.forEach((p, i) => { t.subVectors(this.C[Math.min(this.n, i + 1)], this.C[Math.max(0, i - 1)]).normalize(); s.crossVectors(t, Y); if (s.lengthSq() < 1e-4) s.set(1, 0, 0); s.normalize().multiplyScalar(0.0025); u.crossVectors(s, t).normalize().multiplyScalar(0.0095);
      [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([x, y], k) => { const o = (i * 4 + k) * 3; this.P[o] = p.x + s.x * x + u.x * y; this.P[o + 1] = p.y + s.y * x + u.y * y; this.P[o + 2] = p.z + s.z * x + u.z * y; }); });
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
}

/* ───────────── The handler and his dog ───────────── */
const HEEL = [0.52, 0.12];           // the dog walks at the man's left: metres to the left, ahead
export class DogTeam {
  /** route: [{ x, z, wait (s), yaw? }, …] walked there and back; one point = he stands there. */
  constructor({ route, name = 'Psovod', kit = 'psovod' }) {
    const a = route[0], yaw = a.yaw ?? 0; this.route = route; this.i = 0; this.dirn = 1; this.wait = a.wait ?? 6; this.speed = 0; this.t = 0; this.still = 9; this.shot = 0;
    const o = this.o = new Officer({ name, variant: 'partner', pos: V(), yaw }); dress(o, KITS[kit]); o.carry = 'empty'; o.rifle.visible = false; o.setShadow(true);
    o.pos.set(a.x, groundHeightAt(a.x, a.z, 0.5), a.z); o.visY = o.pos.y; o.yaw = yaw;
    this.dog = new Dog({ pos: this.heel(V()), yaw }); this.dog.sit = true; this.dog.sitK = 1; this.dog.place(); this.leash = new Leash(); this.hold = V();
  }
  heel(out, y = this.o.yaw) { const p = this.o.pos; out.set(p.x + Math.cos(y) * HEEL[0] + Math.sin(y) * HEEL[1], 0, p.z - Math.sin(y) * HEEL[0] + Math.cos(y) * HEEL[1]); out.y = groundHeightAt(out.x, out.z, p.y + 0.3); return out; }
  bark(n) { this.dog.bark(n); }
  /** look: what both turn to (a point) or null; hold: he stops where he is and faces it. */
  update(dt, { look = null, hold = false, walk = null, stand = false } = {}) {
    const { o, dog } = this; this.t += dt; let v = 0, face = o.yaw;
    if (walk != null) { v = walk; }                                                     // (the admin: straight on, shift() brings them back)
    else if (hold && look) face = Math.atan2(look.x - o.pos.x, look.z - o.pos.z);
    else if (this.wait > 0) { this.wait -= dt; const r = this.route[this.i]; if (r.yaw != null) face = r.yaw;
      if (this.wait <= 0 && this.route.length > 1) { if (this.i + this.dirn < 0 || this.i + this.dirn >= this.route.length) this.dirn *= -1; this.i += this.dirn; } }
    else if (this.route.length > 1) { const r = this.route[this.i], dx = r.x - o.pos.x, dz = r.z - o.pos.z, D = Math.hypot(dx, dz); face = Math.atan2(dx, dz); v = dog.sitK > 0.3 ? 0 : Math.min(1.25, D * 1.4 + 0.15) * clamp(1.3 - Math.abs(wrapAngle(face - o.yaw)), 0, 1); if (D < 0.12) { this.wait = r.wait ?? 6; v = 0; } dog.sit = false; }
    o.yaw += clamp(wrapAngle(face - o.yaw) * 2.6, -1.9, 1.9) * dt; this.speed += clamp(v - this.speed, -2.4 * dt, 1.6 * dt);
    o.vel.set(Math.sin(o.yaw), 0, Math.cos(o.yaw)).multiplyScalar(this.speed);
    o.pos.addScaledVector(o.vel, dt); o.pos.y = groundHeightAt(o.pos.x, o.pos.z, o.pos.y + 0.1);
    o.aimPoint.set(o.pos.x + Math.sin(o.yaw) * 6, 1.2, o.pos.z + Math.cos(o.yaw) * 6); o.aimDir.set(Math.sin(o.yaw), -0.05, Math.cos(o.yaw)).normalize();
    /* the dog: keeps to the heel, sits when the man has stood a while, pants now and then */
    const h = this.heel(V()); dog.goal = { x: h.x, z: h.z, yaw: o.yaw, speed: this.speed * 0.98 }; this.still = this.speed < 0.05 && Math.abs(wrapAngle(face - o.yaw)) < 0.2 ? this.still + dt : 0;
    const off = Math.hypot(h.x - dog.pos.x, h.z - dog.pos.z); const round = Math.abs(wrapAngle(dog.yaw - o.yaw));
    if (this.still > 1.1 && off < 0.35 && round < 0.3) dog.sit = true; else if (off > 0.45 || round > 0.8 || this.speed > 0.3) dog.sit = false;
    if (stand) dog.sit = false;
    dog.look = look && dog.pos.distanceTo(look) < 26 ? look : null; dog.pant = !dog.look && this.t % 19 > 8 && dog.barks === 0;
    o.animate(dt); o.pose(dt); o.tickWeapon(dt); o.rifle.visible = false; dog.update(dt); this.grip();
  }
  /** Everything moved by d, the planted paws too. */
  shift(d) { this.o.pos.add(d); this.o.root.position.add(d); for (const l of this.o.legs) l.lockP?.add?.(d); this.dog.pos.add(d); this.dog.root.position.add(d); this.dog.root.updateMatrixWorld(true); for (const l of this.dog.legs) { l.at.add(d); l.from.add(d); } }
  /** His left hand holds the leash at the belt, the elbow bent; the strap runs to the ring on the collar. */
  grip() {
    const { o, dog } = this, r = o.rig, F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), Lf = V(Math.cos(o.yaw), 0, -Math.sin(o.yaw)), s = r.lArm.getWorldPosition(V()), sw = Math.sin((o.gaitPhase ?? 0) * Math.PI * 2) * 0.03 * clamp(this.speed, 0, 1);
    const T = s.clone().addScaledVector(Y, -0.43).addScaledVector(F, 0.20 + sw).addScaledVector(Lf, 0.075);
    solveArm(r.lArm, r.lFore, r.lA, r.lB, T, s.clone().addScaledVector(Y, -0.5).addScaledVector(F, -0.5).addScaledVector(Lf, 0.3));
    const along = V().addScaledVector(F, 0.75).addScaledVector(Y, -0.62).addScaledVector(Lf, 0.05).normalize(); orientHand(r.lHand, along, Lf.clone().negate(), o.palm.Left);
    for (const ch of o.fingers) if (ch.side === 'Left') ch.bones.forEach((b, i) => b.quaternion.copy(ch.rest[i]).multiply(_q.setFromAxisAngle(ch.axis, ch.f === 'Thumb' ? 0 : [1.05, 1.35, 0.9][i])));
    r.lHand.updateMatrixWorld(true);
    const th = o.fingers.find((c) => c.side === 'Left' && c.f === 'Thumb'), ix = o.b('LeftHandIndex2'), t0 = th?.bones[0];      // the thumb laid over the closed forefinger
    if (t0 && ix) { const a = t0.getWorldPosition(V()), tip = th.bones.at(-1).getWorldPosition(V()).sub(a).normalize(), to = ix.getWorldPosition(V()).addScaledVector(o.palm.Left.clone().applyQuaternion(r.lHand.getWorldQuaternion(_q)), 0.018).sub(a).normalize();
      _q.setFromUnitVectors(tip, to).multiply(t0.getWorldQuaternion(_q2)); t0.quaternion.copy(t0.parent.getWorldQuaternion(_q2).invert().multiply(_q)); t0.updateMatrixWorld(true); }
    const palm = o.palm.Left.clone().applyQuaternion(r.lHand.getWorldQuaternion(_q)), hand = r.lHand.getWorldPosition(this.hold).addScaledVector(along, o.handLen.Left * 0.95).addScaledVector(palm, 0.03);
    this.leash.update(hand, dog.ring(V()), o.pos.y);
  }
  dispose() { scene.remove(this.o.root); scene.remove(this.o.rifle); scene.remove(this.leash.mesh); this.dog.dispose(); }
}
