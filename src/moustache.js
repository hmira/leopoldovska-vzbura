// Leopoldovská vzbura — the officers' moustache as hair. The model has it as one smooth roll, plasticine under the nose; here the
// roll is drawn in under the skin's shade and some 900 short tapering hairs grow out of it, down and out to the corners of the mouth.
import * as THREE from 'three';

const DONE = new WeakMap();
/** the hairy geometry of the moustache mesh (one for all the men who share the model) */
export function hairyMoustache(src) {
  if (DONE.has(src)) return DONE.get(src);
  const g = src.index ? src.toNonIndexed() : src.clone(), P = g.attributes.position, n = P.count, box = new THREE.Box3().setFromBufferAttribute(P), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), E = new THREE.Vector3(), tris = []; let sum = 0;
  for (let i = 0; i < n; i += 3) { A.fromBufferAttribute(P, i); B.fromBufferAttribute(P, i + 1); C.fromBufferAttribute(P, i + 2); N.crossVectors(B.clone().sub(A), E.copy(C).sub(A)); const a = N.length(); if (a < 1e-12) continue; N.divideScalar(a); if (N.z > -0.15) continue; sum += a; tris.push([i, sum, N.x, N.y, N.z]); }     // the face looks to −z
  const pos = [], nor = [], from = [], tint = [];
  for (let i = 0; i < n; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); pos.push(c.x + (x - c.x) * 0.93, c.y + (y - c.y) * 0.72, z + 0.0016); nor.push(0, 0, -1); from.push(i); tint.push(0.42); }
  const side = new THREE.Vector3(), dir = new THREE.Vector3(), out = new THREE.Vector3(), q = new THREE.Vector3();
  for (let k = 0; k < 900; k++) {
    const r = rnd() * sum; let lo = 0, hi = tris.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (tris[m][1] < r) lo = m + 1; else hi = m; }
    const t = tris[lo], i = t[0]; let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    A.fromBufferAttribute(P, i); B.fromBufferAttribute(P, i + 1); C.fromBufferAttribute(P, i + 2); q.copy(A).multiplyScalar(1 - u - v).addScaledVector(B, u).addScaledVector(C, v); out.set(t[2], t[3], t[4]);
    const x = (q.x - c.x) / (size.x / 2), up = (q.y - box.min.y) / size.y, len = (0.0055 + 0.0035 * rnd()) * (0.75 + 0.45 * up), w = 0.00028 + 0.00016 * rnd();
    dir.set(x * 1.25 + (rnd() - 0.5) * 0.35, -1, 0).normalize(); dir.addScaledVector(out, -dir.dot(out)).normalize(); side.crossVectors(dir, out).normalize();
    const lift = 0.0004 + 0.0009 * rnd(), col = 0.62 + 0.75 * rnd(), pt = (f, sd) => { const h = Math.sin(f * 2.2) * lift; pos.push(q.x + dir.x * len * f + side.x * w * sd + out.x * h, q.y + dir.y * len * f + side.y * w * sd + out.y * h, q.z + dir.z * len * f + side.z * w * sd + out.z * h); nor.push(out.x + side.x * sd * 0.5, out.y + side.y * sd * 0.5 + 0.25, out.z + side.z * sd * 0.5); from.push(i); tint.push(col * (0.7 + 0.5 * f)); };
    q.addScaledVector(out, -0.0006); pt(0, -1); pt(0, 1); pt(0.55, 0.85); pt(0, -1); pt(0.55, 0.85); pt(0.55, -0.85); pt(0.55, -0.85); pt(0.55, 0.85); pt(1, 0);
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  o.setAttribute('color', new THREE.Float32BufferAttribute(tint.flatMap((t) => [t, t, t]), 3));
  const take = (a) => { const z = a.itemSize, d = new a.array.constructor(from.length * z); for (let i = 0; i < from.length; i++) for (let j = 0; j < z; j++) d[i * z + j] = a.array[from[i] * z + j]; return new THREE.BufferAttribute(d, z, a.normalized); };
  for (const k in g.attributes) if (!o.attributes[k]) o.setAttribute(k, take(g.attributes[k]));
  for (const k in g.morphAttributes) o.morphAttributes[k] = g.morphAttributes[k].map(take); o.morphTargetsRelative = g.morphTargetsRelative;          // his own face's shape
  o.normalizeNormals(); o.boundingSphere = src.boundingSphere; o.boundingBox = src.boundingBox; DONE.set(src, o); DONE.set(o, o); return o;
}
