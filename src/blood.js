// Blood on the wall behind a man who was hit, in drops and in a slowly spreading pool on the ground (on his clothes: blood_mat.js).
// Sober: dark, wet, no fountains.
import { THREE, scene, canvasTex } from './core.js';
import { groundHeightAt } from './world.js';
import { puff, droplets } from './fx.js';

const _v = new THREE.Vector3(), _d = new THREE.Vector3();
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (u, v) => { const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b); return (hash(i, j) * (1 - p) + hash(i + 1, j) * p) * (1 - q) + (hash(i, j + 1) * (1 - p) + hash(i + 1, j + 1) * p) * q; };
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const pic = (n, fn) => canvasTex(n, n, (x) => { const I = x.createImageData(n, n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 4; I.data[k] = I.data[k + 1] = I.data[k + 2] = 255; I.data[k + 3] = 255 * Math.max(0, Math.min(1, fn((i / n - 0.5) * 2, (j / n - 0.5) * 2))); } x.putImageData(I, 0, 0); });
const edge = (u, v, s) => { const a = Math.atan2(v, u), c = Math.cos(a), d = Math.sin(a); return 0.55 * noise(c * 1.1 + s, d * 1.1 + s) + 0.3 * noise(c * 2.6 - s, d * 2.6 + s) + 0.15 * noise(c * 6 + s, d * 6); };
let POOL = null, SPLAT = null;
const make = (map, rough) => new THREE.MeshPhysicalMaterial({ map, color: new THREE.Color(0.042, 0.0018, 0.0016), roughness: rough, metalness: 0, specularIntensity: 0.6, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
function mats() {
  POOL ??= [3, 19, 37].map((s) => make(pic(192, (u, v) => ss(0, 0.05, 0.42 + 0.55 * edge(u, v, s) - Math.hypot(u, v))), 0.13));
  SPLAT ??= [5, 31].map((s) => { const D = Array.from({ length: 34 }, (_, k) => { const a = hash(k, s) * 6.283, r = 0.12 + 0.8 * hash(k, s + 1) ** 0.8; return [Math.cos(a) * r, Math.sin(a) * r, 0.018 + 0.05 * hash(k, s + 2) * (1.1 - r)]; });
    return make(pic(192, (u, v) => { let a = ss(0, 0.05, 0.13 + 0.16 * edge(u, v, s) - Math.hypot(u, v)); for (const [x, y, r] of D) a = Math.max(a, ss(r, r * 0.7, Math.hypot(u - x, v - y))); return a * 0.92; }), 0.3); });
}
const geo = new THREE.PlaneGeometry(1, 1), used = [];
function decal(m, size) {
  let d = used.length > 70 ? used.shift() : null;
  if (!d) { d = new THREE.Mesh(geo, m); d.castShadow = false; d.receiveShadow = true; d.userData.noAO = true; d.layers.set(2); }
  used.push(d); d.material = m; d.scale.setScalar(size); scene.add(d); return d;
}
/** Everything it needs, ready before the first shot: one speck of each under the ground, drawn once with the rest while loading. */
export function prepareBlood() { mats(); const G = [...POOL, ...SPLAT].map((m) => { const d = decal(m, 0.001); d.position.set(0, -40, 0); return d; }); used.length = 0; return () => G.forEach((d) => d.removeFromParent()); }
const pick = (l) => l[Math.floor(Math.random() * l.length)];

/** A pool spreading from under him: `radius` m is reached after `time` s; call grow(dt). On a slope or a step it stays small. */
export function pool(at, floorY, radius, time) {
  mats(); const h = [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].map(([x, z]) => Math.abs(groundHeightAt(at.x + x, at.z + z, floorY + 0.2) - floorY)), flat = Math.max(...h) < 0.03;
  const d = decal(pick(POOL), 0.02), R = flat ? radius : Math.min(radius, 0.12); d.position.set(at.x, floorY + 0.006 + 0.002 * Math.random(), at.z); d.rotation.set(-Math.PI / 2, 0, Math.random() * 6.28);
  let t = 0; return { mesh: d, stop: false, grow(dt) { if (this.stop) return; t = Math.min(1, t + dt / time); d.scale.setScalar(Math.max(0.02, 2 * R * Math.sqrt(t) * 1.25)); } };
}
/** Spatter on whatever stands behind him. */
export function splat(point, normal, size) {
  mats(); const d = decal(pick(SPLAT), size); d.position.copy(point).addScaledVector(normal, 0.005); d.up.set(0, Math.abs(normal.y) > 0.9 ? 0 : 1, Math.abs(normal.y) > 0.9 ? 1 : 0); d.lookAt(_v.copy(point).add(normal)); d.rotateZ(Math.random() * 6.28);
}
export function drip(x, z, y) { mats(); const g = groundHeightAt(x, z, y); const d = decal(pick(POOL), 0.02 + 0.03 * Math.random()); d.position.set(x, g + 0.005, z); d.rotation.set(-Math.PI / 2, 0, Math.random() * 6.28); }
/** What is seen at the moment of the hit: cloth dust and a short dark mist, more of it where the bullet comes out. */
export function burst(entry, exit, dir, k = 1) {
  puff(_v.copy(entry).addScaledVector(dir, -0.03), _d.copy(dir).multiplyScalar(-0.5), '#6b6660', 0.05, 0.35, 3.5, 0.22);
  if (!exit) return;
  puff(_v.copy(exit).addScaledVector(dir, 0.04), _d.copy(dir).multiplyScalar(1.7), '#4b0d0a', 0.06, 0.34, 5, 0.42 * k); droplets(exit, dir, Math.round(9 * k), [0.12, 0.006, 0.005]);
}
