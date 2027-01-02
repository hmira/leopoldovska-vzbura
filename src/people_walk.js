// Leopoldovská vzbura — one prisoner on his own (admin → Postavy): his body, face and any of the shared clips, without the levels' code.
import { viaHang } from './actor_motion.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { calibrateFingers, curlFingers } from './fingers.js';
import { armsClear } from './arms_clear.js';
import { manParts, manSource, dressMan } from './people_look.js';

const HIPS = 'mixamorigHips', _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(); let ref = null;
const restOf = (r) => { const m = new Map(); let y = 1; r.traverse((o) => { if (o.isBone) { m.set(o.name, o.quaternion.clone()); if (o.name === HIPS) y = o.position.y; } }); return { m, y }; };
function loadRef(base) { return (ref ??= Promise.all(['Anims', 'People', 'MixamoWalks', 'Wounded'].map((n, i) => new GLTFLoader().loadAsync(`${base}models/crowd/${n}.glb`).catch((e) => { if (!i) throw e; return { animations: [] }; }))).then((G) => ({ ...restOf(G[0].scene), clips: Object.fromEntries(G.flatMap((g) => g.animations).map((c) => [c.name, c])) }))); }

/** A prisoner's body and the shared clips on his own skeleton: { scene, parts, twin, clips: names, clip(name) }. */
export async function loadBody(base, id) {
  const { src, twin } = await manSource(base, id), [R, g, parts] = await Promise.all([loadRef(base), new GLTFLoader().loadAsync(`${base}models/crowd/${src}.glb`), manParts(base, src)]), mine = restOf(g.scene);
  const make = (c) => new THREE.AnimationClip(c.name, c.duration, c.tracks.flatMap((t) => { const d = t.name.lastIndexOf('.'), b = t.name.slice(0, d), a = t.values.slice();
    if (t.name.endsWith('.quaternion')) { if (!mine.m.has(b) || !R.m.has(b)) return []; const D = mine.m.get(b).clone().multiply(_q2.copy(R.m.get(b)).invert()); for (let i = 0; i < a.length; i += 4) _q.fromArray(a, i).premultiply(D).toArray(a, i); return [new THREE.QuaternionKeyframeTrack(t.name, t.times, a)]; }
    if (b === HIPS && t.name.endsWith('.position')) { for (let i = 0; i < a.length; i++) a[i] *= mine.y / R.y; return [new THREE.VectorKeyframeTrack(t.name, t.times, a)]; } return []; }));
  return { scene: g.scene, parts, twin, clips: Object.keys(R.clips), clip: (n) => (R.clips[n] ? make(R.clips[n]) : null) };
}

export async function loadMan(base, id) {
  const g = await loadBody(base, id), man = dressMan(g.scene, id, g.parts, { twin: g.twin }), root = new THREE.Group(), v = new THREE.Group(); v.rotation.y = Math.PI; v.add(g.scene); root.add(v);
  const fingers = calibrateFingers(g.scene, id), clear = armsClear(g.scene), mixer = new THREE.AnimationMixer(g.scene), act = {}, sp = {}, has = (n) => g.clips.includes(n); let cur = null, name = '', next = null, wait = 0;
  const start = (n, fade) => { const a = (act[n] ??= mixer.clipAction(g.clip(n))); a.reset().play(); if (cur && cur !== a) a.crossFadeFrom(cur, fade, false); cur = a; };
  function speed(n) { if (sp[n] !== undefined) return sp[n]; const c = act[n].getClip(), m = new THREE.AnimationMixer(g.scene), a = m.clipAction(c).play(), N = Math.round(c.duration * 30), f = ['Left', 'Right'].map((s) => g.scene.getObjectByName(`mixamorig${s}Foot`)), F = [[], []], p = new THREE.Vector3();
    for (let i = 0; i <= N; i++) { m.setTime(c.duration * i / N); g.scene.updateMatrixWorld(true); f.forEach((o, j) => { o.getWorldPosition(p); root.worldToLocal(p); F[j].push([p.y, p.z]); }); } a.stop(); const s = []; for (let i = 1; i <= N; i++) { const j = F[0][i][0] < F[1][i][0] ? 0 : 1; s.push((F[j][i - 1][1] - F[j][i][1]) * N / c.duration); } s.sort((x, y) => x - y); return (sp[n] = Math.max(0, s[s.length >> 1])); }
  const me = { root, man, clips: g.clips, clearK: 1,   // clearK 0: the bare clip, for checks (tools/hlava/vruky.py)
    speed: () => (/Walk|Run/.test(name) ? speed(name) : 0),
    play(n) { if (!has(n)) n = /Walk/.test(n) ? 'PWalkCalm' : /Talk|Shout/.test(n) ? 'PTalkExplain' : 'PStandCalm'; if (!has(n) || n === name) return; act[n] ??= mixer.clipAction(g.clip(n)); if (/Walk/.test(n)) { root.updateMatrixWorld(true); speed(n); } next = null; if (cur && viaHang(name, n) && has('PStandCalm')) { start('PStandCalm', 0.8); wait = 0.75; next = n; } else start(n, 0.8); name = n; },
    update(dt, face) { clear.undo(); if (next && (wait -= dt) <= 0) { start(next, 0.9); next = null; } mixer.update(dt); clear.mixed(dt); curlFingers(fingers, 1, 0); if (me.clearK) clear(me.clearK, dt); man.update(dt, face); } };
  return me;
}
