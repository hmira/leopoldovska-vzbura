// Leopoldovská vzbura — the policemen's clothes of March 1990 (blender/people/uniforms.py → models/uniforms.glb): cut and draped on
// the officer's own body, skinned to his skeleton. Of the old baked body only the head, the hands and the boots stay.
//   loadUniforms()            → before the officers are made (squad_faces.js loadFaces() waits for it)
//   putOnUniform(o, wear)     → from dress() (src/squad_gear.js), o still in the bind pose; false: the clothes are not there, the old body stays
// wear = { top: 'blouse' | 'tunic' | 'coat', legs: 'trousers' | 'slacks', cloth, legsCloth, kind, vest, belt, board, button, camo, dirt }
// The meshes' uv is in metres along the cloth; COLOR_0 = r: how open to the light, g: metres to the nearest edge or seam / 3 cm, b: 1 a sewn-on piece.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { loadKit, kitPart } from './kit.js';
import { clothMaterial } from './cloth.js';
import { shaped, shape, buildOf } from './two_men.js';
import { hangSkirt } from './coat_skirt.js';

const BASE = new URL('../', import.meta.url).href;
let parts = null, loading = null, belts = {};       // name → { geometry, bones: [names], inverses }
export function loadUniforms() {
  return (loading ||= Promise.all([new GLTFLoader().loadAsync(BASE + 'models/uniforms.glb'), loadKit(), fetch(BASE + 'models/uniforms.json').then((r) => r.json())]).then(([g, , b]) => { belts = b;
    parts = {}; g.scene.updateMatrixWorld(true);
    g.scene.traverse((m) => { if (!m.isSkinnedMesh) return; const k = m.geometry; if (k.attributes.color) { k.setAttribute('aSew', k.attributes.color); k.deleteAttribute('color'); }
      parts[m.name] = { geometry: k, bones: m.skeleton.bones.map((b) => b.name.replace(/^mixamorig:?/, '')) }; });
  }).catch((e) => console.warn('uniforms', e)));
}
export const haveUniforms = () => !!parts;

const metalM = (c, r = 0.42) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0.85 });

/* ───────────── The old body: head, hands, boots ───────────── */
const BARE = new WeakMap(), BOOT = new Map();
/** The riot helmet's chin strap ended inside the throat, a finger short of the middle: vertex v of positions Q forward under the chin, so the halves meet. */
export function chinStrap(Q, v) {
  const st = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, x = Math.abs(Q[v * 3]), k = st(0.09, 0.03, x);
  Q[v * 3] *= 1 - st(0.05, 0.011, x); Q[v * 3 + 1] -= 0.004 * k; Q[v * 3 + 2] -= 0.026 * k;
}
function bare(geo, helmet) {
  const P = geo.attributes.position, W = helmet.length ? 1 : 0, C = BARE.get(P) ?? []; BARE.set(P, C); if (C[W]) return C[W];
  const N = P.count, ix = geo.index.array, key = new Map(), par = new Int32Array(N), box = new Map();
  for (let i = 0; i < N; i++) { const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`; if (!key.has(k)) key.set(k, i); par[i] = key.get(k); }
  const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  for (let i = 0; i < ix.length; i += 3) { const a = find(ix[i]); par[find(ix[i + 1])] = a; par[find(ix[i + 2])] = a; }
  for (const v of ix) { const r = find(v), x = Math.abs(P.getX(v)), y = P.getY(v), b = box.get(r); if (!b) box.set(r, [x, x, y, y]); else { b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y); } }
  const idx = [], boots = [];
  for (let i = 0; i < ix.length; i += 3) { const b = box.get(find(ix[i])); if (b[1] < 0.05 && b[2] > 1.70 && b[3] < 1.72) continue; if (b[1] < 0.047 && b[2] > 1.679 && b[3] < 1.6875) continue;     // the lower lashes were a pale strip across the eye
    const nk = b[1] < 0.09 && b[2] > 1.49 && b[3] > 1.62; if (nk && Math.max(P.getY(ix[i]), P.getY(ix[i + 1]), P.getY(ix[i + 2])) < 1.522) continue;     // the skin's last ring showed in the gap over the top button
    if (nk || b[1] > 0.75) idx.push(ix[i], ix[i + 1], ix[i + 2]); else if (b[3] < 0.31) boots.push(ix[i], ix[i + 1], ix[i + 2]); }
  idx.push(...helmet); const g = new THREE.BufferGeometry(); for (const n in geo.attributes) g.setAttribute(n, geo.attributes[n]);
  { const h = new Float32Array(N); for (const v of ix) { const b = box.get(find(v)); if (b[0] > 0.012 && b[1] < 0.0415 && b[2] > 1.675 && b[3] < 1.7035) h[v] = -1; } for (const v of helmet) h[v] = 1; g.setAttribute('aHat', new THREE.BufferAttribute(h, 1)); }     // humanize.js: no hair on the helmet (1), the eyeballs (−1)
  if (W) {
    const Q = new Float32Array(N * 3); for (let i = 0; i < N; i++) { Q[i * 3] = P.getX(i); Q[i * 3 + 1] = P.getY(i); Q[i * 3 + 2] = P.getZ(i); }
    for (const v of new Set(helmet)) { const b = box.get(find(v)); if (b[0] < 0.005 || b[1] > 0.115 || b[2] < 1.55 || b[3] > 1.67) continue; chinStrap(Q, v); }
    g.setAttribute('position', new THREE.BufferAttribute(Q, 3));
  }
  g.morphAttributes = geo.morphAttributes; g.morphTargetsRelative = geo.morphTargetsRelative; g.setIndex(idx); g.boundingBox = geo.boundingBox; g.boundingSphere = geo.boundingSphere; C[W] = g;
  g.userData.boots = new THREE.BufferGeometry(); for (const n in geo.attributes) g.userData.boots.setAttribute(n, geo.attributes[n]); g.userData.boots.setIndex(boots);
  { const Q = new Float32Array(N * 3); for (let i = 0; i < N; i++) { Q[i * 3] = P.getX(i); Q[i * 3 + 1] = P.getY(i); Q[i * 3 + 2] = P.getZ(i); }          // the upper hung a few millimetres over the sole at the toe, light came through: its bottom sinks into it
    for (const v of new Set(boots)) { const b = box.get(find(v)), y = P.getY(v); if (b[3] > 0.25 && b[2] < 0.05 && y < 0.065) { const t = Math.min(1, (0.065 - y) / 0.03); Q[v * 3 + 1] = y - 0.014 * t * t * (3 - 2 * t); } } g.userData.boots.setAttribute('position', new THREE.BufferAttribute(Q, 3)); }
  return g;
}

/** under straight trousers only the shoe: the shaft would come through */
function low(b) {
  if (b.userData.low) return b.userData.low; const g = b.userData.low = new THREE.BufferGeometry(), P = b.attributes.position, ix = b.index.array, out = []; for (const n in b.attributes) g.setAttribute(n, b.attributes[n]);
  for (let i = 0; i < ix.length; i += 3) if (Math.max(P.getY(ix[i]), P.getY(ix[i + 1]), P.getY(ix[i + 2])) < 0.135) out.push(ix[i], ix[i + 1], ix[i + 2]); g.setIndex(out); return g;
}
/* ───────────── Dressing ───────────── */
const mapped = new Map();        // geometry with the joints renumbered to the officer's skeleton
function fitted(name, sk) {
  if (mapped.has(name)) return mapped.get(name); const q = parts[name]; if (!q) return null;
  const at = new Map(sk.bones.map((b, i) => [b.name.replace(/^mixamorig:?/, ''), i])), to = q.bones.map((n) => at.get(n) ?? 0), J = q.geometry.attributes.skinIndex, a = new Uint16Array(J.count * 4); for (let i = 0; i < J.count; i++) for (let k = 0; k < 4; k++) a[i * 4 + k] = to[J.getComponent(i, k)];
  q.geometry.setAttribute('skinIndex', new THREE.BufferAttribute(a, 4)); mapped.set(name, q.geometry); return q.geometry;
}
// The bag's strap turned over left to right: the sling of a rifle carried across the back, from the left shoulder to the right hip.
const MIRROR = new Map();
function mirrored(name, skeleton) {
  if (MIRROR.has(name)) return MIRROR.get(name);
  const g = fitted(name, skeleton).clone(), P = g.attributes.position, N = g.attributes.normal, J = g.attributes.skinIndex, names = skeleton.bones.map((b) => b.name);
  const other = names.map((n, i) => { const m = names.indexOf(n.includes('Left') ? n.replace('Left', 'Right') : n.replace('Right', 'Left')); return m < 0 ? i : m; });
  for (let i = 0; i < P.count; i++) { P.setX(i, -P.getX(i)); if (N) N.setX(i, -N.getX(i)); for (let k = 0; k < 4; k++) J.setComponent(i, k, other[J.getComponent(i, k)]); }
  if (g.index) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } }
  MIRROR.set(name, g); return g;
}

export function putOnUniform(o, body, wear, helmet = []) {
  if (!parts || !body) return false;
  if (o.sewn) { for (const m of o.sewn.meshes) m.removeFromParent(); body.geometry = o.sewn.geometry; }       // dressed anew
  o.sewn = { geometry: body.geometry, meshes: [] }; const worn = o.sewn.meshes;
  let seed = 0; for (const ch of o.name || '') seed = (seed * 31 + ch.charCodeAt(0)) % 997; seed /= 97;
  body.geometry = bare(body.geometry, helmet); const kind = wear.kind ?? 'cotton', dirt = wear.dirt ?? 0.5, S = { seed, dirt };
  const top = clothMaterial(wear.cloth, { ...S, kind, side: 0.2875, camo: wear.camo, band: wear.band, bandSide: wear.bandSide === 'right' ? -1 : 1 }), legs = clothMaterial(wear.legsCloth ?? wear.cloth, { ...S, kind, side: 0.157, camo: wear.camo });
  const gear = wear.gear ?? [], has = (n) => gear.some((g) => g[0] === n), web = clothMaterial(gear.find((g) => g[0] === 'satchel')?.[2]?.c?.canvas ?? wear.canvas ?? '#7d7859', { ...S, kind: 'canvas' }), brown = clothMaterial(wear.belt || '#4a2915', { ...S, kind: 'leather' });
  const M = { sling: web, slingv: web, packstrap: brown, packstrapv: brown, cloth: top, button: new THREE.MeshStandardMaterial({ color: wear.button ?? '#2c2a20', roughness: 0.5, metalness: wear.brass ? 0.8 : 0 }), brass: metalM('#a08a4a'), buckle: metalM('#9a8a58'), board: clothMaterial(wear.board ?? wear.cloth, { ...S, kind: 'wool' }), tab: clothMaterial(wear.tab ?? '#7b2229', { ...S, kind: 'wool' }),
    belt: clothMaterial(wear.belt ?? '#5a3319', { ...S, kind: wear.beltKind ?? 'leather' }), vest: wear.vest && clothMaterial(wear.vest, { ...S, kind: 'nylon' }), webbing: clothMaterial(wear.webbing ?? '#4a4b38', { ...S, kind: 'canvas' }), knit: clothMaterial(wear.knit ?? '#3b4136', { ...S, kind: 'wool', dirt: 0 }), shirt: clothMaterial(wear.shirt ?? '#8f9a86', { ...S, dirt: 0 }), tie: clothMaterial(wear.tie ?? '#23261f', { ...S, dirt: 0, kind: 'wool' }) };
  const tops = [];
  const skip = new Set([...(wear.vest ? [] : ['vest', 'webbing']), ...(wear.belt === false ? ['belt', 'buckle'] : []), wear.vest ? 'sling' : 'slingv', wear.vest ? 'packstrap' : 'packstrapv', ...(has('satchel') || has('slung') ? [] : ['sling', 'slingv']), ...(has('pack') || has('radio') || wear.straps ? [] : ['packstrap', 'packstrapv'])]);
  for (const g of [wear.top, wear.legs]) for (const name in parts) {
    if (!name.startsWith(g + '_')) continue; const k = name.slice(g.length + 1); if (skip.has(k) || !M[k]) continue;
    const s = new THREE.SkinnedMesh(shaped(k.startsWith('sling') && !has('satchel') ? mirrored(name, body.skeleton) : fitted(name, body.skeleton), o.name, /^(vest|webbing|slingv|packstrapv)$/.test(k)), g === wear.legs && k === 'cloth' ? legs : M[k]); s.name = 'Uniform_' + name; s.frustumCulled = false; s.castShadow = !/button|brass|buckle/.test(k); if (k === 'knit') s.castShadow = false; s.receiveShadow = true;
    worn.push(s); if (g === wear.top && /_(cloth|button|brass)$/.test(name)) tops.push(s); body.parent.add(s); s.position.copy(body.position); s.quaternion.copy(body.quaternion); s.scale.copy(body.scale); s.updateMatrixWorld(true); s.bind(body.skeleton, body.bindMatrix);
  }
  if (belts[wear.top]) hangSkirt(o, body, tops, belts[wear.top].z);       // the skirt below the belt hangs by itself (coat_skirt.js)
  { let m = BOOT.get(body.material.map ?? body.material); const c = wear.boots ?? '#4c4744'; if (!m || m.userData.c !== c) { m = new THREE.MeshStandardMaterial({ map: body.material.map, normalMap: body.material.normalMap, roughness: 0.46, color: c, envMapIntensity: 0.8 }); m.userData.c = c; BOOT.set(body.material.map ?? body.material, m); }
    const s = new THREE.SkinnedMesh(wear.legs === 'slacks' ? low(body.geometry.userData.boots) : body.geometry.userData.boots, m); s.name = 'Uniform_boots'; s.frustumCulled = false; s.castShadow = s.receiveShadow = true; worn.push(s); body.parent.add(s); s.position.copy(body.position); s.quaternion.copy(body.quaternion); s.scale.copy(body.scale); s.updateMatrixWorld(true); s.bind(body.skeleton, body.bindMatrix); }
  // what hangs on the belt or the back: [part, degrees round the body (0 front, + his left), { colours, y: up }]
  const B = belts[wear.top]; o.root.position.set(0, 0, 0); o.root.rotation.set(0, 0, 0); o.root.updateMatrixWorld(true);
  for (const [part, deg = 0, q = {}] of gear) {
    if (part === 'slung') continue;
    const g = kitPart(part, { canvas: wear.canvas, brown: wear.belt || undefined, ...q.c }, S); if (!g || !B) continue; let bone = o.rig.hips;
    if (part === 'pack' || part === 'radio') { g.position.set(0, q.y ?? 1.30, -(wear.vest ? B.backv ?? B.back : B.back)[1] - 0.004); g.rotation.y = Math.PI; bone = o.rig.spine[2]; }
    else if (q.chest) { g.position.set(...q.chest); g.rotation.set(q.tilt ?? 0, THREE.MathUtils.degToRad(deg), 0); bone = o.rig.spine[2]; }
    else { const a = THREE.MathUtils.degToRad(deg), n = B.r.length, k = ((-a / (2 * Math.PI)) * n % n + n) % n, i = Math.floor(k), r = B.r[i] * (1 - k + i) + B.r[(i + 1) % n] * (k - i) + 0.005 + (q.out ?? (part === 'mags' ? 0.012 : 0)); g.position.set(Math.sin(a) * r, B.z + (q.y ?? 0), B.cy + Math.cos(a) * r); g.rotation.set(0, a, 0); if (q.tilt) g.rotateX(q.tilt);
      const own = buildOf(o.name); if (own) { const p = shape(own, [-g.position.x, B.z, -g.position.z]); g.position.x = -p[0]; g.position.z = -p[2]; } }      // (the root faces +Z, the bind pose −Z)
    g.name = 'Kit_' + part; worn.push(g); o.root.add(g); g.updateMatrixWorld(true); bone.attach(g);
  }
  return true;
}
