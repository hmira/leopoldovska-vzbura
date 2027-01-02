// Leopoldovská vzbura — the two policemen the story follows have their own faces in every level: Pali Kňazovič (SOKOL-1) and
// Imro Bajza (SOKOL-2). Their heads (models/busts/pali.glb, imro.glb) sit on the uniformed officer's body in place of the
// baked head everybody else shares: the skin is bound to the same skeleton (the neck bends into the collar), the eyes, teeth
// and hair ride on the head bone. They blink, look about and speak their recorded lines (Audio2Face-3D, src/lipsync.js).
//   loadFaces()              → before the officers are made
//   wearFace(o, kit)         → from dress() (src/squad_gear.js); wearHead() for a body built elsewhere (src/ug_officer.js)
//   faceTalk(who, text, clock, t0, dur)   as a recording starts (a voice hook, src/voice.js)
import * as THREE from 'three';
import { loadUniforms } from './uniforms.js';
import { faceOf, loadOwnClips, groom } from './two_men.js';
import { pass } from './thrift.js';
import { loadFree } from './free_moves.js';
import { loadBust, applyBust, idleBust, poseBust } from './lipsync.js';

const BASE = new URL('../', import.meta.url).href;
const EYE = new THREE.Vector3(0, 1.69, -0.036);      // between the baked head's eyeballs, in the officer's bind pose (metres, facing −Z)
const HAT_Y = 0.03;                                   // hair above this (from the eyes, metres) is under the helmet or the cap
const NECK = 1.520;                                   // the old neck stays below this, deep in the collar, so no gap opens there

const busts = {}, anims = new Map(), talks = {};
let loading = null;

/** Both heads and the speech of their recorded lines. Never fails: without them the old faces stay. */
export function loadFaces() {
  return (loading ||= Promise.all([
    loadUniforms(), loadOwnClips(), loadFree(),
    ...['pali', 'imro'].map((n) => loadBust(BASE, n).then((b) => { busts[n] = b; }).catch((e) => console.warn('face', n, e))),
    fetch(BASE + 'models/lipsync/index.json').then((r) => r.json()).then((d) => { for (const l of d.lines) if (l.done !== false) anims.set(l.who + '|' + l.text, l.id); }).catch(() => {}),
  ]));
}
export { faceOf };

/** A recorded line starts: whoever says it moves his lips, wherever he stands. */
export function faceTalk(who, text, clock, t0, dur) {
  const n = faceOf(who); if (!n) return;
  const t = talks[n] = { clock, t0, dur, a: null }, id = anims.get(who + '|' + text);
  if (id) fetch(BASE + `models/lipsync/${id}.json`).then((r) => r.json()).then((a) => { t.a = a; t.dur = Math.max(dur, a.duration); }).catch(() => {});
}

/** The same with the speech at hand (the admin's Postavy): `a` = models/lipsync/<id>.json; a null stops him. */
export function faceSpeak(n, a, clock) { if (a) talks[n] = { clock, t0: 0, dur: a.duration, a }; else delete talks[n]; }

/** Is he saying something longer than a shout just now? (his hands go with it: officer.js) */
export function speaks(who) { const c = talks[faceOf(who)]; if (!c || c.dur < 1.6) return false; const t = c.clock() - c.t0; return t >= 0 && t < c.dur - 0.3; }

function tick(b, n) {
  const now = performance.now(), dt = Math.min(0.05, (now - (b.last ?? now)) / 1000); if (b.last === now || (pass.n && b.pic === pass.n)) return; b.last = now; b.pic = pass.n;      // (once a picture)
  const c = talks[n];
  if (c) {
    const t = c.clock() - c.t0;
    if (t >= 0 && t < c.dur) {
      if (c.a && t <= c.a.duration) return void applyBust(b, c.a, t);
      if (!c.a) {                                     // a recording without its own lipsync: syllables
        const j = Math.max(0, Math.sin(t * 17) * 0.6 + Math.sin(t * 7.3 + 1) * 0.5) * Math.min(1, (c.dur - t) * 5);
        idleBust(b, dt); poseBust(b, { jawOpen: 0.28 * j, mouthFunnel: 0.18 * Math.max(0, Math.sin(t * 5.1)), mouthLowerDownLeft: 0.2 * j, mouthLowerDownRight: 0.2 * j }); return;
      }
    } else if (t >= c.dur) delete talks[n];
  }
  idleBust(b, dt);
}

/* The baked head, its eyes, brows and lashes are separate pieces of the body's mesh: a copy of the geometry without them. */
const HEADS = new WeakMap();                          // position attribute → Uint8Array: the vertex belongs to the head
function headVertices(geo) {
  const P = geo.attributes.position; let H = HEADS.get(P); if (H) return H;
  const N = P.count, ix = geo.index.array, key = new Map(), par = new Int32Array(N), box = new Map();
  for (let i = 0; i < N; i++) { const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`; if (!key.has(k)) key.set(k, i); par[i] = key.get(k); }
  const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  for (let i = 0; i < ix.length; i += 3) { const a = find(ix[i]); par[find(ix[i + 1])] = a; par[find(ix[i + 2])] = a; }
  for (const v of ix) { const r = find(v), x = Math.abs(P.getX(v)), y = P.getY(v); const b = box.get(r); if (!b) box.set(r, [x, y, y]); else { b[0] = Math.max(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], y); } }
  H = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const b = box.get(find(i)); if (b && b[0] < 0.09 && b[1] > 1.49 && b[2] > 1.67) H[i] = 1; }
  HEADS.set(P, H); return H;
}
const CUT = new WeakMap();
function headless(geo) {
  if (CUT.has(geo)) return CUT.get(geo);
  const H = headVertices(geo), P = geo.attributes.position, ix = geo.index.array, idx = [];
  for (let i = 0; i < ix.length; i += 3) { if (H[ix[i]] && Math.max(P.getY(ix[i]), P.getY(ix[i + 1]), P.getY(ix[i + 2])) > NECK) continue; idx.push(ix[i], ix[i + 1], ix[i + 2]); }
  const g = new THREE.BufferGeometry();
  for (const n in geo.attributes) g.setAttribute(n, geo.attributes[n]);
  g.morphAttributes = geo.morphAttributes; g.morphTargetsRelative = geo.morphTargetsRelative; g.setIndex(idx); g.boundingBox = geo.boundingBox; g.boundingSphere = geo.boundingSphere;
  CUT.set(geo, g); CUT.set(g, g); return g;
}

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bone = (sk, n) => sk.bones.findIndex((b) => b.name.replace(/^mixamorig:?/, '') === n);

/* The hair's edge fades out in its alpha. The busts draw that by multisampling, which the game's own buffers do not have: the whole shell
   showed, a flat brown plate on the forehead and a ledge on the nape. Here it is blended over the skin. */
function softEdge(o) { for (const m of [o.material].flat()) { m.alphaToCoverage = false; m.transparent = true; m.alphaTest = 0.06; m.depthWrite = true; m.needsUpdate = true; } }

/* The busts end on the throat in a torn edge a finger above the jumper: the vertices of that edge are drawn down out of sight, into the collar. */
function lengthen(g) {
  const P = g.attributes.position, ix = g.index?.array; if (!ix) return; const id = new Int32Array(P.count), seen = new Map(), E = new Map();
  for (let i = 0; i < P.count; i++) { const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`; if (!seen.has(k)) seen.set(k, i); id[i] = seen.get(k); }
  for (let t = 0; t < ix.length; t += 3) for (let e = 0; e < 3; e++) { const a = id[ix[t + e]], b = id[ix[t + (e + 1) % 3]], k = a < b ? a * 1e6 + b : b * 1e6 + a; E.set(k, (E.get(k) || 0) + 1); }
  const rim = new Set(); for (const [k, n] of E) if (n === 1) { const a = Math.floor(k / 1e6), b = k % 1e6; if (P.getY(a) < -0.085 && P.getY(b) < -0.085) { rim.add(a); rim.add(b); } }
  const Nn = g.attributes.normal; let cz = 0, n = 0; for (const i of rim) { cz += P.getZ(i); n++; } cz /= n || 1;
  for (let i = 0; i < P.count; i++) if (rim.has(id[i]) && P.getY(i) > -0.168) {
    P.setY(i, -0.168); const x = P.getX(i), z = P.getZ(i) - cz, l = Math.hypot(x, z) || 1; Nn?.setXYZ(i, x / l, 0, z / l);      // (the torn edge's own normals looked down: a dark band in a hard light)
  }
  if (Nn) Nn.needsUpdate = true;
  P.needsUpdate = true;
}

/** Put `n`'s head on a body: { body: its SkinnedMesh, head: the head bone, hat: something covers the hair }. → the bust */
export function wearHead(n, { body, head, hat = false }) {
  const b = busts[n]; if (!b || !body) return null;
  body.geometry = headless(body.geometry);
  if (!b.worn) {
    b.rest = { ...b.rest, mouthSmileLeft: 0, mouthSmileRight: 0, browDownLeft: 0.18, browDownRight: 0.18, mouthPressLeft: 0.12, mouthPressRight: 0.12, eyeSquintLeft: 0.3, eyeSquintRight: 0.3 };      // a night of riot: nobody smiles
    b.mier = [['mouthSmile', 0.25], ['eyeWide', 0.3], ...(b.mier || [])];
    b.root.traverse((o) => o.morphTargetInfluences?.fill(0));      // (they start at 1: the mouth stood open till the first second had eased it shut)
    groom(b.root, n); b.root.traverse((o) => { if (o.isMesh && /Hair/.test(o.name)) softEdge(o); });
    const M = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(EYE.x, EYE.y - b.eyes.y, EYE.z + b.eyes.z), sk = body.skeleton;
    const drop = []; b.root.traverse((o) => { if (o.isMesh && /^Clothes|^Suit/.test(o.name + '|' + (o.parent?.name || ''))) drop.push(o); else if (o.isMesh && /Clothes/.test(o.material?.name || '')) drop.push(o); });
    for (const o of drop) o.removeFromParent();
    b.root.updateMatrixWorld(true);
    // the skin: head bone above the jaw's angle, neck and chest bones under it
    const s0 = b.skin, P = s0.geometry.attributes.position, si = new Uint16Array(P.count * 4), sw = new Float32Array(P.count * 4), iH = bone(sk, 'Head'), iN = bone(sk, 'Neck'), iC = bone(sk, 'Spine2');
    lengthen(s0.geometry);
    for (let i = 0; i < P.count; i++) {
      const y = P.getY(i), z = P.getZ(i), up = sm(-0.135, -0.07, y + Math.max(0, z + 0.02) * 0.9), low = sm(-0.12, -0.165, y);   // (the chin hangs lower than the nape and stays the head's)
      si.set([iH, iN, iC, 0], i * 4); sw.set([up, (1 - up) * (1 - low), (1 - up) * low, 0], i * 4);
    }
    s0.geometry.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); s0.geometry.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    const s = new THREE.SkinnedMesh(s0.geometry, s0.material); s.name = 'FaceSkin'; s.frustumCulled = false;
    s.morphTargetDictionary = s0.morphTargetDictionary; s.morphTargetInfluences = s0.morphTargetInfluences;      // the same weights: the jaw and lids read them
    const upd = s0.onBeforeRender; s.onBeforeRender = (...a) => { upd.apply(s0, a); tick(b, n); };
    s.userData.local = new THREE.Matrix4().copy(b.root.matrixWorld).invert().multiply(s0.matrixWorld);
    s0.removeFromParent(); b.worn = { s, M, hair: [] };
    b.root.traverse((o) => { if (!o.isMesh) return; o.castShadow = false; o.receiveShadow = true;
      if (/Hair/.test(o.name)) { o.userData.noAO = true; b.worn.hair.push({ o, full: o.geometry, under: null }); } });
    s.castShadow = s.receiveShadow = true;
  }
  const { s, M, hair } = b.worn, sk = body.skeleton, iH = sk.bones.indexOf(head);
  for (const h of hair) {                             // only the temples, the nape and the moustache show under a hat
    if (hat && h.under?.hat !== hat) { const g = h.full, q = g.attributes.position, ix = g.index.array, k = []; for (let i = 0; i < ix.length; i += 3) { const t = [ix[i], ix[i + 1], ix[i + 2]], y = Math.max(...t.map((v) => q.getY(v))), z = Math.max(...t.map((v) => q.getZ(v))); if (y < (hat === 'riot' && z > -0.085 - 0.9 * Math.max(0, -0.005 - y) ? -9 : z > -0.045 ? -0.012 : HAT_Y)) k.push(...t); }      // (no fringe: cut through, it was a dark bar across the forehead)
      h.under = new THREE.BufferGeometry(); for (const a in g.attributes) h.under.setAttribute(a, g.attributes[a]); h.under.setIndex(k); h.under.boundingSphere = g.boundingSphere; h.under.groups = []; h.under.hat = hat; }
    h.o.geometry = hat ? h.under : h.full;
  }
  const at = body.bindMatrix.clone().multiply(M);
  body.parent.add(s); s.position.copy(body.position); s.quaternion.copy(body.quaternion); s.scale.copy(body.scale); s.updateMatrixWorld(true); s.bind(sk, at.clone().multiply(s.userData.local));
  head.add(b.root); new THREE.Matrix4().copy(sk.boneInverses[iH]).multiply(at).decompose(b.root.position, b.root.quaternion, b.root.scale);
  b.root.updateMatrixWorld(true);
  return b;
}

/** An officer who has just been dressed (src/squad_gear.js): the face that belongs to his name. */
export function wearFace(o, kit = {}) {
  const n = faceOf(o.name); if (!n || !busts[n]) return;
  let body = null; o.model.traverse((m) => { if (m.isSkinnedMesh && m.name === 'Officer') body = m; if (m.name === 'Mustache') m.visible = false; });
  const b = wearHead(n, { body, head: o.rig.head, hat: kit.helmet ? 'riot' : !!(kit.keep || kit.head || kit.hat) }); if (!b) return;
  o.bust = b; o.lodParts = null; o.detail = undefined;
  o.talkNow = () => speaks(o.name);
  if (o.headScale) { o.headScale.set(1, 1, 1); o.rig.head.scale.set(1, 1, 1); o.neckScale?.set(1, 1, 1); o.neck?.scale.set(1, 1, 1); }   // his own proportions, not drawn from his name
}
