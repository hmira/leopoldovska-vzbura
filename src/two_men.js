// Leopoldovská vzbura — Pali Kňazovič (SOKOL-1) and Imro Bajza (SOKOL-2) as two different men: who they are by name, the build of
// their trunks (uniforms.js cuts the clothes to it), their height, and how they stand, walk and carry the rifle (officer.js).
// Kňazovič, 30: slim, upright, quick shorter steps, the rifle at the ready. Bajza, 42: taller and heavier, a belly over the belt,
// a recorded walk of his own (blender/bajza_clips.sh): long, slow, rolling, toes out, the muzzle at the ground.
import * as THREE from 'three';

const WHO = { 'SOKOL-1': 'pali', 'Kňazovič': 'pali', 'KŇAZOVIČ': 'pali', 'SOKOL-2': 'imro', 'Bajza': 'imro', 'BAJZA': 'imro' };
export const faceOf = (name) => WHO[name] || null;

const MEN = {
  // build, metres in the bind pose: belly forward, waist = share added to the breadth. size: height against the shared body (1.80 m)
  pali: { size: 0.985, build: { belly: -0.008, waist: -0.055 },
    manner: { stride: 0.9, lean: -0.015, sway: 0, wide: 0, toes: 0, swing: 0.45, down: 0, inn: 0, out: 0, stand: 0 } },
  // speed: the clip's ground speed (m/s, measured off the planted foot by tools/hlava/vdvaja.py); stride: longer or shorter steps than the clip's; drop: the hips lower
  // so that the legs reach them (m); lean: trunk forward; sway: trunk over the standing leg; wide: each foot outward (m);
  // toes: feet turned out; swing: how much of the shoulders' swing the rifle stops; down, inn: the muzzle lower, further across; out: the rifle held further off (over the belly, m); stand: feet apart (m)
  imro: { size: 1.03, build: { belly: 0.042, waist: 0.075 },
    manner: { clip: 'WalkBajza', speed: 0.93, stride: 1.24, drop: 0.012, lean: 0.05, sway: 0.05, wide: 0.025, toes: 0.17, swing: 0.1, down: 0.24, inn: 0.1, out: 0.075, stand: 0.045 } },
};
const man = (name) => MEN[WHO[name]] ?? null;
export const mannerOf = (name) => man(name)?.manner ?? null;
export const sizeOf = (name) => man(name)?.size ?? 1;
export const buildOf = (name) => man(name)?.build ?? null;

/* ───────────── Their own clips ───────────── */
const clips = {}; let loading = null;
export const ownClip = (n) => clips[n] ?? null;
/** Never fails: without the file he walks like the rest. */
export const loadOwnClips = () => (loading ||= fetch(new URL('../models/bajza_clips.json', import.meta.url)).then((r) => r.json()).then((d) => {
  for (const c of Object.values(d)) clips[c.name] = new THREE.AnimationClip(c.name, c.duration, c.tracks.map((t) => new (t.type === 'quaternion' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack)(t.name, t.times, t.values)));
}).catch((e) => console.warn('own clips', e)));

/* ───────────── The trunk ───────────── */
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A point of the bind pose (metres, facing −Z) moved to his build: one smooth field, so vest, cloth, belt and buttons keep their order. */
export function shape(b, p, flat = false) {       // flat: a vest's plate, which leans over a belly and does not take its round
  const [x, y, z] = p, trunk = 1 - sm(0.2, 0.27, Math.abs(x)) * sm(1.24, 1.32, y);           // (the sleeves stay)
  const g = (flat ? Math.min(1, Math.max(0, (1.46 - y) / 0.36)) : Math.exp(-(((y - 1.1) / 0.13) ** 2))) * trunk, w = Math.exp(-(((y - 1.08) / 0.17) ** 2)) * trunk;
  p[0] = x * (1 + b.waist * w); p[2] = z + (z + 0.02) * b.waist * 0.5 * w - b.belly * g * sm(0.03, -0.12, z); return p;
}
const SHAPED = new WeakMap();
/** A garment's geometry cut to his build (one copy per garment and man). flat: hard plates, which lean over a belly and do not take its round. */
export function shaped(geo, name, flat = false) {
  const who = WHO[name], b = MEN[who]?.build; if (!b) return geo;
  let c = SHAPED.get(geo); if (!c) SHAPED.set(geo, c = {}); if (c[who]) return c[who];
  const g = new THREE.BufferGeometry(); for (const n in geo.attributes) g.setAttribute(n, geo.attributes[n]);
  g.setIndex(geo.index); g.morphAttributes = geo.morphAttributes; g.morphTargetsRelative = geo.morphTargetsRelative; g.userData = geo.userData;
  const P = geo.attributes.position, N = geo.attributes.normal, n = P.count, Q = new Float32Array(n * 3), M = new Float32Array(n * 3), e = 1e-3;
  const J = new THREE.Matrix3(), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), o = shape(b, [x, y, z], flat); Q.set(o, i * 3); if (!N) continue;
    const X = shape(b, [x + e, y, z], flat), Y = shape(b, [x, y + e, z], flat), Z = shape(b, [x, y, z + e], flat), d = (A, k) => (A[k] - o[k]) / e;
    J.set(d(X, 0), d(Y, 0), d(Z, 0), d(X, 1), d(Y, 1), d(Z, 1), d(X, 2), d(Y, 2), d(Z, 2)).invert().transpose();
    v.set(N.getX(i), N.getY(i), N.getZ(i)).applyMatrix3(J).normalize(); M.set([v.x, v.y, v.z], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(Q, 3)); if (N) g.setAttribute('normal', new THREE.BufferAttribute(M, 3));
  g.computeBoundingBox(); g.computeBoundingSphere(); return (c[who] = g);
}

/* ───────────── The heads (models/busts/pali.glb, imro.glb): the same hair on the body and in the admin's lab ───────────── */
/* Bajza's hair stood 3 cm off the skull all round, a wig in the game's light: cut to a serviceman's length. */
const HAIR = { pali: 1.55, imro: 0.95 };              // light brown and dark, as in their descriptions
function trim(o) {
  const P = o.geometry.attributes.position, R = [0.0835, 0.104, 0.112], C = [0, 0.0, -0.062];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) - C[0], y = P.getY(i) - C[1], z = P.getZ(i) - C[2], r = Math.hypot(x / R[0], y / R[1], z / R[2]), k = sm(-0.03, 0.012, P.getY(i) + (z < 0 ? 0.05 : 0));
    if (r <= 1.03 || k <= 0) continue;
    const f = 1 + ((1.03 + (r - 1.03) * 0.3) / r - 1) * k; P.setXYZ(i, C[0] + x * f, C[1] + y * f, C[2] + z * f);
  }
  P.needsUpdate = true; o.geometry.computeVertexNormals();
}
const CLOTH = { pali: '#575c43', imro: '#4e5a55' };      // the blouse of their kits (squad_gear.js riot, bajza)
/** A loaded bust groomed as he is in the game: the cut and colour of his hair, the bust's own collar in his uniform's cloth. */
export function groom(root, n) {
  root.traverse((o) => { if (!o.isMesh) return; const M = [o.material].flat();
    if (/Hair/.test(o.name)) { if (n === 'imro') trim(o); for (const m of M) m.color.multiplyScalar(HAIR[n] ?? 1); }
    for (const m of M) if (/^Clothes/.test(m.name) && CLOTH[n]) { const k = +(m.name.split('.')[1] ?? 0) % 4; if (k < 3) m.color.set(k === 1 ? '#3b4136' : CLOTH[n]).multiplyScalar(k === 2 ? 0.8 : 1); } });
}
