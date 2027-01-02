// Leopoldovská vzbura — generated human motion (Kimodo: models/crowd/People.glb, kimodo/people_jobs.json) for the named men of
// src/actor.js: each has his own walk, his own way of standing and of talking with his hands (WAYS). The clips play on a
// skeleton of their own (T-pose rest); per bone the turn away from that rest is carried to the actor's body (A-pose rest).
import * as THREE from 'three';
import { noSnap } from './nosnap.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
/** Who moves how. stand / talk: the clips he changes between; walk, pace: his gait and its tempo; hands: how big his gestures are (0…1); lean: carriage (rad, + forward) */
export const WAYS = {
  meciar: { stand: ['PStandEase', 'PIdleWait'], talk: ['PTalkLeader', 'PTalkAngry'], walk: 'PWalkHeavy', pace: 1.02, hands: 1, arms: 6, lean: -0.01 },
  havel: { stand: ['PStandCalm', 'PIdleWait'], talk: ['PTalkShy'], walk: 'PWalkShort', pace: 1.0, hands: 0.9, arms: 4, lean: 0 },
  langos: { stand: ['PStandCalm', 'PIdleWait'], talk: ['PIdleListen', 'PTalkExplain', 'PTalkShy'], walk: 'PWalkYoung', pace: 1.0, hands: 0.95, arms: 4, lean: 0.02 },
  carnogursky: { stand: ['PStandBack', 'PStandCalm'], talk: ['PTalkFormal', 'PTalkExplain'], walk: 'PWalkNormal', pace: 1.0, hands: 0.7, arms: 4, lean: -0.01 },
  cic: { stand: ['PStandBack', 'PIdleWait'], talk: ['PTalkOld', 'PTalkFormal'], walk: 'PWalkCalm', pace: 0.9, hands: 0.85, arms: 4, lean: 0.03 },
  hoffman: { stand: ['PStandCalm', 'PStandEase'], talk: ['PIdleListen'], walk: 'PWalkYoung', pace: 0.97, hands: 0.8, arms: 4, lean: 0.03 },
  lobodas: { stand: ['PIdleWait', 'PStandEase'], talk: ['PIdleListen', 'PTalkExplain', 'PTalkAngry'], walk: 'PWalkCalm', pace: 1.04, hands: 0.9, arms: 5, lean: 0 },
};
/** Hands behind the back and hands before the body: a plain cross-fade between the two snaps the forearms through the trunk (up to 44° in a frame). Such a change goes through hanging arms. */
export const viaHang = (a, b) => (a === 'PStandBack') !== (b === 'PStandBack') && !!a && !!b && !/PStandCalm|PStandEase|Walk|Run/.test(a === 'PStandBack' ? b : a);
let lib = null;
export function loadPeople(BASE = '') {
  return (lib ??= (async () => {
    const g = await new GLTFLoader().loadAsync(BASE + 'models/crowd/People.glb'), top = new THREE.Group(); top.rotation.y = Math.PI; top.add(g.scene); top.updateMatrixWorld(true);      // the asset faces −z
    const rest = {}; g.scene.traverse((o) => { if (o.isBone) rest[o.name.replace(/^mixamorig:?/, '')] = { q: o.getWorldQuaternion(Q()), p: o.getWorldPosition(V()), par: o.parent?.isBone ? o.parent.name.replace(/^mixamorig:?/, '') : null }; });
    return { scene: g.scene, rest, clips: Object.fromEntries(g.animations.map((a) => [a.name, a])), speeds: {} };
  })());
}
const KID = { LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', LeftHand: 'LeftHandMiddle1', RightArm: 'RightForeArm', RightForeArm: 'RightHand', RightHand: 'RightHandMiddle1', LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot' };

/** The motion of one man. B: his bones' rest ({ p0 }, model space, facing +z). */
export async function makeMotion(BASE, B, hipsY, wide = 0) {      // wide: degrees his arms stand off a big body
  const L = await loadPeople(BASE), scene = cloneSkinned(L.scene), top = new THREE.Group(); top.rotation.y = Math.PI; top.add(scene); top.updateMatrixWorld(true); const bones = {}; scene.traverse((o) => { if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o; }); scene.traverse((o) => { if (o.isMesh) o.visible = false; }); const snap = noSnap((n) => bones[n]);
  const R = {}, at = (n) => { if (R[n]) return R[n]; const r = Q(), par = B[n]?.par; if (/Arm|Hand|UpLeg|Leg$/.test(n) && !/Shoulder/.test(n)) { if (par && /Arm|Hand|Leg/.test(par)) r.copy(at(par)); const k = KID[n]; if (k && B[k] && L.rest[k]) { const a = B[k].p0.clone().sub(B[n].p0).normalize().applyQuaternion(r), b = L.rest[k].p.clone().sub(L.rest[n].p).normalize(); r.premultiply(Q().setFromUnitVectors(a, b)); } } return (R[n] = r); };
  const inv = {}; for (const n in L.rest) { inv[n] = L.rest[n].q.clone().invert(); if (B[n]) at(n); }
  const k = hipsY / L.rest.Hips.p.y, mixer = new THREE.AnimationMixer(scene), act = {}, D = {}, hips = V(), _q = Q(); let cur = null, name = '', wait = 0, next = null;
  const start = (n, fade, rate, t) => { const a = (act[n] ??= mixer.clipAction(L.clips[n])); a.reset(); a.enabled = true; a.setEffectiveWeight(1); a.timeScale = rate; a.time = t ?? Math.random() * L.clips[n].duration * 0.6; a.play(); if (cur && cur !== a) a.crossFadeFrom(cur, fade, false); cur = a; };
  const speedOf = (n) => { if (L.speeds[n] !== undefined) return L.speeds[n]; const c = L.clips[n]; if (!c) return 0; const m = new THREE.AnimationMixer(scene), a = m.clipAction(c).play(), N = Math.round(c.duration * 30), dt = c.duration / N, F = [[], []], f = [bones.LeftFoot, bones.RightFoot], v = V();
    for (let i = 0; i <= N; i++) { m.setTime(dt * i); top.updateMatrixWorld(true); f.forEach((o, j) => { o.getWorldPosition(v); F[j].push([v.y, v.z]); }); } a.stop(); m.uncacheRoot(scene);
    const s = []; for (let i = 1; i <= N; i++) { const j = F[0][i][0] < F[1][i][0] ? 0 : 1; s.push(-(F[j][i][1] - F[j][i - 1][1]) / dt); } s.sort((a, b) => a - b); return (L.speeds[n] = Math.max(0, s[s.length >> 1])); };
  for (const n of ['PWalkNormal', 'PWalkHeavy', 'PWalkShort', 'PWalkYoung', 'PWalkFormal', 'PWalkCalm', 'PWalkOld', 'PWalkTired']) speedOf(n);
  // hanging arms: off a big body by `wide`, but never further than he needs — the clips' own wide arms on top of it made him stand like a gunman
  const SIDES = [['Left', 1], ['Right', -1]], u0 = Object.fromEntries(SIDES.map(([s]) => [s, [['Arm', 'ForeArm'], ['ForeArm', 'Hand']].map(([a, b]) => B[s + b].p0.clone().sub(B[s + a].p0).normalize())])), _u = V(), _f = V(), _z = V(0, 0, 1), _w = Q(), ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, far = 11 + wide * 0.6;
  const hang = (s, sg) => { if (!D[s + 'Arm']) return; _u.copy(u0[s][0]).applyQuaternion(D[s + 'Arm']); _f.copy(u0[s][1]).applyQuaternion(D[s + 'ForeArm']); const out = Math.atan2(_u.x * sg, -_u.y) * 180 / Math.PI, down = ss(0.6, 0.85, -_u.y) * ss(0.72, 0.9, -_f.y), t = out + wide, lim = t > far - 3 ? far - 3 + 3 * (1 - Math.exp(-(t - far + 3) / 3)) : t, add = wide * (1 - down) + (lim - out) * down;
    _w.setFromAxisAngle(_z, sg * add * Math.PI / 180); for (const n of ['Arm', 'ForeArm', 'Hand']) D[s + n]?.premultiply(_w); };
  return { D, hips, has: (n) => !!L.clips[n], get name() { return name; }, clips: L.clips,
    /** metres a second the root has to go for the planted foot to stand still */
    speed: (n = name) => speedOf(n) * k * (cur?.timeScale ?? 1),
    play(n, { fade = 0.6, rate = 1, at: t = null } = {}) { if (!L.clips[n]) return false; if (n === name) { if (!next) cur.timeScale = rate; return true; } next = null; if (cur && viaHang(name, n)) { start('PStandCalm', 0.8, 1, 0); wait = 0.75; next = [n, 0.9, rate, t]; } else start(n, fade, rate, t); name = n; return true; },
    update(dt) { if (next && (wait -= dt) <= 0) { const x = next; next = null; start(...x); } snap.undo(); mixer.update(dt); snap.after(dt); top.updateMatrixWorld(true); for (const n in bones) { if (!B[n]) continue; bones[n].getWorldQuaternion(_q); (D[n] ??= Q()).copy(_q).multiply(inv[n]).multiply(R[n]); } for (const [sd, sg] of SIDES) hang(sd, sg); bones.Hips.getWorldPosition(hips).sub(L.rest.Hips.p).multiplyScalar(k); } };
}

/** What he does by himself: 'stand' | 'talk' | 'walk'. Clips change every several seconds, so no loop is ever seen twice in a row. */
export function makeManner(actor, id) {
  const W = WAYS[id] ?? WAYS.meciar, M = actor.motion; let mode = '', left = 0, i = Math.floor(Math.random() * 7); const pick = (l) => l.filter((n) => M.has(n));
  return { get mode() { return mode; }, ways: W, set(m) { if (m !== mode) { mode = m; left = 0; } },
    update(dt) { left -= dt; if (left > 0) return; const l = pick(mode === 'talk' ? W.talk : W.stand); if (mode === 'walk') { M.play(M.has(W.walk) ? W.walk : 'PWalkCalm', { rate: W.pace, fade: 0.45, at: 0 }); left = 1e9; } else if (l.length) { const n = l[i++ % l.length]; M.play(n, { rate: 0.94 + Math.random() * 0.1, fade: 0.9 }); left = 6 + Math.random() * 7; } } };
}
