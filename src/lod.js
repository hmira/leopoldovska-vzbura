// Leopoldovská vzbura — level of detail for the skinned characters. A body is tens of thousands of triangles and is drawn
// three times a frame (colour, shadow, AO). Past a dozen metres a copy with a fraction of the triangles (meshoptimizer:
// the same vertices and skin weights, only a new index buffer) looks the same.
import { THREE } from './core.js';

let simplifier = null;
const prewarmQueue = [];
function drainPrewarm() {
  if (!simplifier || !prewarmQueue.length) return;
  const { geo, ratio } = prewarmQueue.shift();
  lowGeometry(geo, ratio);
  if (prewarmQueue.length) requestAnimationFrame(drainPrewarm);
}
/** Settles when the simplifier is there (or has failed to come). */
export const lodLoaded = import('https://cdn.jsdelivr.net/npm/meshoptimizer@0.22.0/meshopt_simplifier.module.js')
  .then(async (m) => { await m.MeshoptSimplifier.ready; simplifier = m.MeshoptSimplifier; if (prewarmQueue.length) requestAnimationFrame(drainPrewarm); }).catch(() => {});
export const lodReady = () => !!simplifier;

let lodScale = 1;
/** Škáluje prahy LOD vzdialeností (< 1 = skoršie zníženie detailov na slabších GPU/mobiloch). */
export const setLodScale = (s) => { lodScale = Math.max(0.45, Math.min(1.5, s)); };
export const getLodScale = () => lodScale;

/** The geometry if it is made; if not, it goes into the queue (one a frame, no hitch in the middle of the game) and the answer is undefined. */
function ready(geo, ratio) {
  const c = cache.get(geo), key = effective(ratio).toFixed(2); if (c?.has(key)) return c.get(key);
  if (!prewarmQueue.some((q) => q.geo === geo && q.ratio === ratio)) { prewarmQueue.push({ geo, ratio }); if (prewarmQueue.length === 1) requestAnimationFrame(drainPrewarm); }
  return undefined;
}
const effective = (ratio) => (lodScale < 0.85 ? Math.max(0.08, ratio * 0.82) : ratio);

const cache = new WeakMap();
const prepCache = new WeakMap();
function prepBuffers(geo) {
  let b = prepCache.get(geo);
  if (b) return b;
  const P = geo.attributes.position, pos = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) { pos[i * 3] = P.getX(i); pos[i * 3 + 1] = P.getY(i); pos[i * 3 + 2] = P.getZ(i); }
  b = { pos, idx: new Uint32Array(geo.index.array), count: P.count };
  prepCache.set(geo, b);
  return b;
}

/** A copy of `geo` keeping about `ratio` of its triangles (null if it is small or the simplifier isn't there). */
export function lowGeometry(geo, ratio) {
  if (!geo) return null;
  const effRatio = effective(ratio);
  const key = effRatio.toFixed(2);
  let c0 = cache.get(geo);
  if (!c0) { c0 = new Map(); cache.set(geo, c0); }
  if (c0.has(key)) return c0.get(key);
  let lo = null;
  if (simplifier && geo.index && geo.index.count > 1500 && geo.groups.length <= 1) {
    const { pos, idx: srcIdx, count } = prepBuffers(geo);
    const targetIdx = Math.max(240, Math.floor(geo.index.count * effRatio / 3) * 3);
    const err = effRatio <= 0.2 ? 0.05 : effRatio < 0.3 ? 0.035 : 0.016;
    const [idx] = simplifier.simplify(srcIdx, pos, 3, targetIdx, err, ['LockBorder']);
    if (idx && idx.length >= 3 && idx.length < geo.index.count) {
      lo = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(geo.attributes)) lo.setAttribute(k, a);
      lo.morphAttributes = geo.morphAttributes; lo.morphTargetsRelative = geo.morphTargetsRelative;   // (the officers' faces)
      const compact = count < 65536 ? new Uint16Array(idx) : idx;
      lo.setIndex(new THREE.BufferAttribute(compact, 1));
      lo.boundingSphere = geo.boundingSphere; lo.boundingBox = geo.boundingBox;
    }
  }
  if (simplifier) c0.set(key, lo);
  return lo;
}

const SMALL_PART = /Eyes|Eyelashes|Eyebrows|Teeth|Beard/i;
// (it used to drop to 38 % at 4.5 m and 16 % at 11.5 m: faces went lumpy and the uniforms lost their folds while the man was
//  still close enough to read; now full detail to 10 m, then 55 %, 30 %, and 16 % only past 40 m)
const THRESH = [10, 22, 40];
const HYST = [0.8, 1.5, 2.5];
const RATIOS = [0, 0.55, 0.3, 0.16];

/** Predpočíta LOD geometrie pre postavu počas načítania (alebo po 1 meshi za snímku po dočítaní WASM), bez zásekov. */
export function prewarmLod(root) {
  const made = [];
  if (!root) return made;
  const seen = new Set();
  root.traverse((m) => {
    if (!m.isSkinnedMesh || !m.geometry || seen.has(m.geometry)) return;
    seen.add(m.geometry);
    for (let k = 1; k < RATIOS.length; k++) {
      if (simplifier) made.push(lowGeometry(m.geometry, RATIOS[k]));
      else prewarmQueue.push({ geo: m.geometry, ratio: RATIOS[k] });
    }
  });
  return made;
}

/** An officer (or anything skinned): full detail to 10 m, then 55 %, then 30 %, then 16 % of the triangles; no shadow far off.
 *  (The baked normal map carries the folds and seams, so the reduced body still reads as the same man.) */
export function officerDetail(o, dist) {
  if (!simplifier || !o?.root) return;
  const cur = o.detail ?? 0;
  const d = dist / lodScale;
  // hysteréza zabraňuje kmitaniu LOD na hranici vzdialeností
  let k = cur;
  while (k < 3 && d > THRESH[k] + HYST[k]) k++;
  while (k > 0 && d < THRESH[k - 1] - HYST[k - 1]) k--;
  if (o.detail === k) return;
  if (!o.lodParts) {
    o.lodParts = [];
    o.root.traverse((m) => {
      if (m.isSkinnedMesh) o.lodParts.push({ m, hi: m.geometry, shadow: m.castShadow, vis: m.visible, small: SMALL_PART.test(m.name), lo: Object.create(null) });
    });
  }
  const r = RATIOS[k];
  if (k > 0) { let all = true; for (const p of o.lodParts) if (p.lo[k] === undefined && (p.lo[k] = ready(p.hi, r)) === undefined) all = false; if (!all) return; }      // (till they are ready he stays as he is)
  o.detail = k;
  for (const p of o.lodParts) {
    p.m.geometry = (k > 0 && p.lo[k]) || p.hi;
    p.m.castShadow = p.shadow && k < 3 && !p.small;
    p.m.visible = p.vis && !(p.small && k > 0);
  }
}

/* The men of the roof and the corridors (strecha_people.js): the same bodies as the yard's crowd, thinned at the same distances. */
const MAN_AT = [13, 24, 38], MAN_HY = [1.2, 1.8, 2.5], MAN = [0, 0.45, 0.22, 0.1], MAN_SMALL = [0, 0.5, 0.28, 0.14];
/** d: how far he is, or how far he looks through a telescope. */
export function manDetail(o, d) {
  if (!simplifier) return; d /= lodScale; let k = o.shape ?? 0;
  while (k < 3 && d > MAN_AT[k] + MAN_HY[k]) k++; while (k > 0 && d < MAN_AT[k - 1] - MAN_HY[k - 1]) k--;
  if (o.shape === k) return;
  if (!o.shapeParts) { o.shapeParts = []; o.root.traverse((m) => { const n = m.userData.man; if (m.isMesh && n) o.shapeParts.push({ m, hi: m.geometry, vis: m.visible, tiny: n === 'Lashes' || n === 'Teeth', R: n === 'Uniform' || n === 'Skin' ? MAN : MAN_SMALL, lo: [] }); }); }
  if (k > 0) { let all = true; for (const p of o.shapeParts) if (!p.tiny && p.lo[k] === undefined && (p.lo[k] = ready(p.hi, p.R[k])) === undefined) all = false; if (!all) return; }
  o.shape = k; for (const p of o.shapeParts) { p.m.geometry = (k > 0 && p.lo[k]) || p.hi; if (p.tiny) p.m.visible = p.vis && k === 0; }
}
