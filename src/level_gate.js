// Leopoldovská vzbura — level "Brána bloku C" (/?level=brana): thirty inmates have barricaded themselves in the gateway of
// block C, five officers have to get through. Runs inside the main game (main.js calls in here): same prison, same controls.
//   1 approach   the five cross the yard under a hail of stones
//   2 breach     the barred leaf is rammed down and the barricade pulled apart; men holding it from behind slow that down,
//                until tear gas, rifles on them or shots past their heads make them let go (others come and take their place)
//   3 yard       the way is open: in, and get the inmates on the ground
import { manInLine } from './wounded.js';
import { allSafe } from './casualty.js';
import { THREE, $, scene, camera, reflection, shadowCache, clamp, damp, canvasTex, CFG } from './core.js';
import { officerDetail } from './lod.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addCollider, refreshNav, findPath, nearestFree, isFree, lineFree, groundHeightAt, spaceFree, bulletTargets, camBlockers, colliders } from './world.js';
import { Officer } from './officer.js';
import { PartnerAI } from './partner.js';
import { dress, KITS } from './squad_gear.js';
import { crowd, crowdEvents, crowdPerf, loadCrowd } from './crowd.js';
import * as fx from './fx.js';
import { canFlies, windowAt, lobTo } from './panes.js';
import { paintSlogan } from './riot.js';
const { puff, flakes } = fx;
import { sfx, setTension } from './audio.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _v = V(0, 0, 0), _v2 = V(0, 0, 0);
let seed = 1990; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const std = (color, roughness = 0.9, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

// the gateway: x ±2.6, z 19.5 … 27.5 (outside is +z); floor 0.17 m up; the barred leaves hang at z = 27.6
const FLOOR = 0.17, FRONT = 26.5, BACKZ = 24.95, LEAF_L = 19, LEAF_R = 20, OUTER_DOORS = [0, 41, 60, 103];
const TOTAL = 30, NEED = 22;

/* ───────────── The barricade: what there is in a prison, piled up. Each piece can be pulled out on its own ───────────── */
const planksTex = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#7a5f42'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++) { x.fillStyle = `rgba(${i % 2 ? '40,26,14' : '190,160,120'},.14)`; x.fillRect(0, i * 64, w, 64); x.fillStyle = 'rgba(20,12,6,.8)'; x.fillRect(0, i * 64, w, 3); }
  for (let i = 0; i < 1600; i++) { x.fillStyle = `rgba(35,22,12,${Math.random() * 0.22})`; x.fillRect(Math.random() * w, Math.random() * h, 8 + Math.random() * 60, 1); }
  for (let i = 0; i < 50; i++) { x.fillStyle = `rgba(20,16,12,${Math.random() * 0.2})`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 3 + Math.random() * 18, 0, 7); x.fill(); }
});
const paintTex = (base) => canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${70 + Math.random() * 50 | 0},${38 + Math.random() * 20 | 0},20,${Math.random() * 0.5})`; const s = 1 + Math.random() * 7; x.fillRect(Math.random() * w, Math.random() * h, s, s * (0.5 + Math.random() * 2)); }
  for (let i = 0; i < 200; i++) { x.strokeStyle = `rgba(20,20,18,${Math.random() * 0.4})`; x.beginPath(); const a = Math.random() * w, b = Math.random() * h; x.moveTo(a, b); x.lineTo(a + (Math.random() - 0.5) * 50, b + (Math.random() - 0.5) * 50); x.stroke(); }
});
const mattressTex = canvasTex(256, 128, (x, w, h) => {
  x.fillStyle = '#8f949a'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i += 16) { x.fillStyle = 'rgba(44,60,92,.5)'; x.fillRect(i, 0, 5, h); }
  for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(84,66,34,${Math.random() * 0.22})`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 4 + Math.random() * 26, 0, 7); x.fill(); }
  for (const [a, b] of [[60, 40], [190, 84]]) { const g = x.createRadialGradient(a, b, 3, a, b, 26); g.addColorStop(0, '#0b0907'); g.addColorStop(0.6, 'rgba(30,20,12,.9)'); g.addColorStop(1, 'rgba(60,40,20,0)'); x.fillStyle = g; x.fillRect(a - 26, b - 26, 52, 52); }
});
const M = {
  wood: std('#b7a58e', 0.85, 0, { map: planksTex }), steel: std('#5b6266', 0.55, 0.5, { map: paintTex('#c5c9c6') }),
  green: std('#8b9884', 0.6, 0.25, { map: paintTex('#9fae98') }), grey: std('#a5a8a4', 0.6, 0.25, { map: paintTex('#b3b7b6') }),
  matt: std('#c9c9c4', 1, 0, { map: mattressTex }), rubber: std('#1c1c1c', 0.95), blanket: std('#4d4a42', 1),
};
const box = (g, m, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
const tube = (g, a, b, r = 0.02, m = M.steel) => { const d = _v.subVectors(b, a), L = d.length(), o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8), m); o.position.copy(a).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); g.add(o); return o; };
// a piece built from dozens of tubes and boards: one mesh per material (a bed frame is 30 draw calls otherwise)
export function mergeKids(g) {
  const by = new Map();
  for (const m of [...g.children]) {
    if (!m.isMesh) continue;
    m.updateMatrix(); const q = m.geometry.clone().applyMatrix4(m.matrix);
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    if (!q.index) q.setIndex([...Array(q.attributes.position.count).keys()]);
    if (!by.has(m.material)) by.set(m.material, []); by.get(m.material).push(q); g.remove(m);
  }
  for (const [mat, list] of by) { g.add(new THREE.Mesh(mergeGeometries(list), mat)); for (const q of list) q.dispose(); }
  return g;
}
export const MAKE = {
  bed(g) {                      // a steel bunk frame, 1.9 × 0.8, lying in its own xy plane
    const W = 0.95, H = 0.4;
    for (const y of [-H, H]) tube(g, V(-W, y, 0), V(W, y, 0), 0.022);
    for (const x of [-W, W]) { tube(g, V(x, -H, -0.3), V(x, -H, 0.45), 0.024); tube(g, V(x, H, -0.3), V(x, H, 0.45), 0.024); tube(g, V(x, -H, 0.4), V(x, H, 0.4), 0.018); tube(g, V(x, -H, 0.2), V(x, H, 0.2), 0.014); }
    for (let x = -0.8; x < 0.85; x += 0.16) tube(g, V(x, -H, 0), V(x, H, 0), 0.007);
    for (let y = -0.24; y < 0.3; y += 0.16) tube(g, V(-W, y, 0), V(W, y, 0), 0.006);
  },
  mattress(g) { const o = box(g, M.matt, 1.85, 0.78, 0.13, 0, 0, 0); const p = new THREE.BoxGeometry(1.85, 0.78, 0.13, 14, 6, 1), P = p.attributes.position; for (let i = 0; i < P.count; i++) P.setZ(i, P.getZ(i) + Math.sin(P.getX(i) * 2.1) * 0.06 + Math.cos(P.getY(i) * 5) * 0.015); p.computeVertexNormals(); o.geometry = p; },
  table(g) { box(g, M.wood, 1.7, 0.8, 0.04, 0, 0, 0); for (const x of [-0.75, 0.75]) for (const y of [-0.33, 0.33]) tube(g, V(x, y, -0.02), V(x, y, -0.7), 0.018); tube(g, V(-0.75, -0.33, -0.1), V(0.75, -0.33, -0.1), 0.014); tube(g, V(-0.75, 0.33, -0.1), V(0.75, 0.33, -0.1), 0.014); },
  locker(g, m = M.green) { box(g, m, 0.62, 1.75, 0.46, 0, 0, 0); for (const x of [-0.153, 0.153]) { box(g, m, 0.29, 1.66, 0.02, x, 0, 0.238); for (let k = 0; k < 4; k++) box(g, M.rubber, 0.16, 0.008, 0.005, x, 0.62 - k * 0.035, 0.25); box(g, M.steel, 0.02, 0.09, 0.02, x * 0.35, 0, 0.256); } },
  locker2(g) { MAKE.locker(g, M.grey); },
  door(g) { box(g, M.green, 0.9, 1.95, 0.055, 0, 0, 0); for (const y of [-0.8, 0, 0.8]) box(g, M.steel, 0.9, 0.05, 0.07, 0, y, 0); box(g, M.rubber, 0.24, 0.12, 0.062, 0, 0.45, 0); box(g, M.steel, 0.1, 0.16, 0.09, 0.36, -0.06, 0); },
  bench(g) { box(g, M.wood, 2.1, 0.05, 0.3, 0, 0, 0); for (const x of [-0.8, 0.8]) { box(g, M.wood, 0.06, 0.42, 0.28, x, -0.22, 0); } box(g, M.wood, 1.6, 0.1, 0.04, 0, -0.2, 0); },
  planks(g) { for (let i = 0; i < 5; i++) box(g, M.wood, 2.2 + rnd() * 0.5, 0.15, 0.03, (rnd() - 0.5) * 0.3, (i - 2) * 0.14, (rnd() - 0.5) * 0.16, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.12, (rnd() - 0.5) * 0.35); },
  tyres(g) { for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.095, 12, 26), M.rubber); t.rotation.x = Math.PI / 2 + (rnd() - 0.5) * 0.12; t.position.set((rnd() - 0.5) * 0.1, -0.28 + i * 0.185, (rnd() - 0.5) * 0.1); g.add(t); } },
};
// kind, x, y, z, rx, ry, rz — pulled out in this order (from the top and the front down)
const PIECES = [
  ['mattress', 1.2, 1.02, 26.5, -0.5, 0.05, 0.09],
  ['bed', 0.95, 0.78, 26.42, -0.3, -0.04, 0.13],
  ['planks', -1.0, 1.0, 26.5, -0.12, 0.05, -0.25],
  ['table', 1.25, 0.62, 26.1, -0.1, 0.06, -0.06],
  ['bench', 0.1, 1.22, 25.85, 0.4, 0.15, 0.12],
  ['mattress', -1.35, 1.12, 26.02, -0.2, -0.08, -0.12],
  ['bed', -1.3, 0.78, 26.22, 0.12, 0.06, -0.1],
  ['door', 0.3, 0.72, 25.75, -0.16, 0.1, 1.35],
  ['tyres', 2.05, 0.62, 25.65, 0, 0.4, 0],
  ['locker', -2.2, 1.06, 25.55, -0.04, 0.2, 0.05],
  ['table', -0.55, 0.66, 25.45, 0.05, -0.1, 0.04],
  ['locker2', 0.75, 0.46, 25.35, 0.1, 0.08, Math.PI / 2 - 0.06],
];

/* ───────────── Small pieces of the level, also shown one by one in the admin's asset preview (tuner.html) ───────────── */
/** Planks nailed across a broken-in doorway (1.7 × 2.2 m, in the group's xy plane). */
export function boards(grp = new THREE.Group()) {
  for (let i = 0; i < 9; i++) box(grp, M.wood, 1.7 + rnd() * 0.3, 0.19, 0.035, (rnd() - 0.5) * 0.08, -0.98 + i * 0.245, (i % 2) * 0.03, 0, 0, (rnd() - 0.5) * 0.12);
  mergeKids(grp); shadows(grp); return grp;
}
export const concMat = () => std('#8d8b84', 0.95, 0, { map: paintTex('#d6d3ca') });
/** A precast concrete barrier, w long (along x), standing on y = 0. */
// Not one smooth extrusion: a real precast piece has drainage slots through its foot (water and snow-melt run under it),
// two cast-in rebar loops on top for the crane hook, steel connector loops at both ends (to pin it to the next one),
// and its arrises knocked about by years of being dragged around with a loader.
const rustMat = std('#4e3424', 0.85, 0.45);
export function barrier(w, mat = concMat()) {
  const prof = [[-0.3, 0.1], [0.3, 0.1], [0.3, 0.12], [0.13, 0.38], [0.09, 0.95], [-0.09, 0.95], [-0.13, 0.38], [-0.3, 0.12]];
  const ext = (pts, z0, z1) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), { depth: z1 - z0, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 }); g.translate(0, 0, z0); return g; };
  const parts = [ext(prof, -w / 2, w / 2)];
  // the foot under the upper profile, with a 22 × 10 cm drainage slot through it every metre or so
  const n = Math.max(1, Math.round(w / 1.1)), slot = 0.22, foot = [[-0.3, 0], [0.3, 0], [0.3, 0.1], [-0.3, 0.1]];
  let z = -w / 2;
  for (let k = 1; k <= n; k++) { const c = -w / 2 + (w * (k - 0.5)) / n; parts.push(ext(foot, z, c - slot / 2)); z = c + slot / 2; }
  parts.push(ext(foot, z, w / 2));
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed())); parts.forEach((g) => g.dispose());
  geo.rotateY(Math.PI / 2);
  // knocked arrises: the top corners at the ends chipped back a few centimetres, a different bite on each
  const P = geo.attributes.position, chip = [Math.random(), Math.random(), Math.random(), Math.random()];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), zz = P.getZ(i);
    if (Math.abs(x) > w / 2 - 0.02 && y > 0.8) {
      const k = chip[(x > 0 ? 2 : 0) + (zz > 0 ? 1 : 0)] * (y - 0.8) / 0.15;
      P.setX(i, x - Math.sign(x) * 0.035 * k); P.setY(i, y - 0.03 * k);
    }
  }
  geo.computeVertexNormals();
  // mud splashed up the foot and dirt settled on the sloping face, a little different on every block (vertex colours)
  const c = new Float32Array(P.count * 3), tint = 0.9 + Math.random() * 0.12;
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i), k = (y < 0.13 ? 0.52 + y * 2.2 : y < 0.4 ? 0.82 + (y - 0.13) * 0.45 : 0.94 + (y - 0.4) * 0.1) * tint * (Math.abs(P.getX(i)) > w / 2 - 0.03 ? 0.9 : 1);
    c[i * 3] = k; c[i * 3 + 1] = k * 0.98; c[i * 3 + 2] = k * 0.93;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  mat.vertexColors = true;
  const body = new THREE.Mesh(geo, mat);
  // steel: two lifting loops standing out of the crown, a pair of connector loops out of each end, rust run down under them
  const st = [];
  for (const sx of [-1, 1]) {
    const g = new THREE.TorusGeometry(0.055, 0.009, 5, 10, Math.PI); g.translate(sx * w * 0.27, 0.95, 0); st.push(g);
    for (const y of [0.3, 0.68]) { const e = new THREE.TorusGeometry(0.045, 0.011, 5, 10, Math.PI); e.rotateX(Math.PI / 2); e.rotateY(sx * Math.PI / 2); e.translate(sx * (w / 2 + 0.005), y, 0); st.push(e); }
  }
  const steel = new THREE.Mesh(mergeGeometries(st), rustMat); steel.castShadow = true; body.add(steel);
  return body;
}
/** A length of broken board: its ends splintered into a few long teeth (centred, w long along x, h thick, d wide). */
function brokenBoard(w, h, d) {
  const pts = [], teeth = (x0, sgn) => { const n = 2 + Math.floor(Math.random() * 3); for (let k = 0; k <= n; k++) { const zz = -d / 2 + (d * k) / n; pts.push(new THREE.Vector2(x0 - sgn * (k % 2 ? Math.random() * Math.min(0.08, w * 0.25) : 0), sgn > 0 ? zz : -zz)); } };
  teeth(w / 2, 1); teeth(-w / 2, -1);
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: h, bevelEnabled: false });
  g.translate(0, 0, -h / 2); g.rotateX(-Math.PI / 2); return g;
}
/** A bent length of angle iron off a bed frame (w long, legs a little under d). */
function angleIron(w, d) {
  const a = Math.min(0.045, d * 0.6), t = 0.004;
  const g = new THREE.ExtrudeGeometry(new THREE.Shape([[0, 0], [a, 0], [a, t], [t, t], [t, a], [0, a]].map(([u, v]) => new THREE.Vector2(u - a / 2, v))), { depth: w, bevelEnabled: false, steps: 4 });
  g.translate(0, 0, -w / 2);
  const P = g.attributes.position, bend = (Math.random() - 0.5) * 0.6;                   // kinked where it was wrenched off
  for (let i = 0; i < P.count; i++) { const zz = P.getZ(i) / (w / 2); P.setY(i, P.getY(i) + Math.abs(zz) * bend * w * 0.25); }
  g.rotateY(Math.PI / 2); g.computeVertexNormals(); return g;
}
/** The one bare bulb on its flex still hanging in the gateway; the bulb is at y = −0.38. */
export function bulbLamp() {
  const lamp = new THREE.Group();
  tube(lamp, V(0, 0, 0), V(0, -0.34, 0), 0.006, M.rubber);
  { const b = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.3, 1.3) })); b.position.y = -0.38; lamp.add(b); }
  return lamp;
}
export const gasCan = () => new THREE.Mesh(canGeo, canMat);

/* ───────────── Where the men stand ───────────── */
const BRACE = [-1.95, -1.3, -0.65, 0, 0.65, 1.3, 1.95].map((x, i) => ({ kind: 'brace', x, z: 24.72 - (i % 2) * 0.05 })).concat([{ kind: 'brace', x: 0.3, z: 23.6 }]);
// the second row in the gateway shouts and shakes fists at the bars (no room under the vault to throw over the pile)
const SHOUT = [[0.35, 22.6], [1.55, 22.3], [-0.9, 22.0], [0.95, 21.3]].map(([x, z]) => ({ kind: 'shout', x, z }));
// and up on the roof over the gate, the way it really was in 1990: men at the eaves tearing up roofing and throwing it down
// (clear of the raised tin patches at x = ±6.2, up which they back off)
// not a row of evenly spaced chess pieces: two and two by the chimneys where the tiles come loose, one alone higher up the slope
const ROOF = [[-8.1, 0], [-4.6, 0.5], [-2.2, 0.15], [-1.3, 0.75], [3.1, 0.3], [8.2, 0.05]].map(([x, up], i) => ({ kind: 'roof', x, z: 27.7 - up, y: 0, clip: ['Fists', 'IdleHips', 'IdleTense', 'Fists', 'IdleHips', 'Fists'][i] }));
const POSTS = [BRACE[3], ROOF[2], BRACE[4], BRACE[2], ROOF[3], SHOUT[0], BRACE[5], BRACE[1], ROOF[1], ROOF[4], SHOUT[1], BRACE[6], BRACE[0], ROOF[0], ROOF[5], SHOUT[2], BRACE[7], SHOUT[3]];
const DOUBLES = [
  ['Kocúr', 'aggressive', 'IdleBox', 'WalkSwagger', '#b9c6dd', '#1b1512', false, 0.98], ['Špagát', 'flee', 'IdleHips', 'WalkBrisk', '#d9d0c0', '#6d4a2a', false, 0.96],
  ['Vrana', 'thrower', 'IdleTense', 'WalkBack', '#a9aeb8', '#0e0c0b', true, 1.01], ['Turbo', 'defiant', 'IdleStretch', 'WalkBrisk', '#cbd6c6', '#7a5a34', false, 0.94],
  ['Mlynár', 'surrender', 'IdleTalk', 'WalkHeavy', '#e0ddd6', '#8a867e', false, 1.02], ['Kuchár', 'beg', 'IdleBelly', 'WalkHeavy', '#c2b8a8', '#2c2019', true, 0.97],
  ['Malina', 'cower', 'Idle', 'Walk', '#aebccf', '#8f3f1c', false, 0.98], ['Šofér', 'surrender', 'IdleSmoke', 'WalkLimp', '#bfb9b0', '#3f352c', true, 1.0],
  ['Tichý', 'defiant', 'IdleWary', 'WalkBack', '#9fa7b4', '#5c5750', false, 1.03], ['Čert', 'aggressive', 'IdleBox', 'WalkSwagger', '#c9b3a8', '#150f0c', true, 0.96],
].map(([nick, profile, idle, walk, tint, hair, shaved, scale]) => ({ nick, tint, hair, shaved, scale, persona: { profile, idle, walk, lines: ['Nepustíme vás!', 'Choďte preč!', 'Amnestiu!'] } }));
const YELLS = ['Držte to! Držte!', 'Amnestiu pre všetkých!', 'Nepustíme vás dnu!', 'Kamene! Podávajte kamene!', 'Sem sa nedostanete!', 'Zatlačte, chlapi!'];

/* ───────────── What comes down off the roof ───────────── */
// a clay roof tile (the roof is red-brown pantiles): curved, a lip at one end
const roofGeo = (() => { const g = new THREE.BoxGeometry(0.22, 0.016, 0.3, 6, 1, 2), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i); P.setY(i, P.getY(i) + Math.cos(x / 0.11 * Math.PI) * 0.025); } g.computeVertexNormals(); return g; })();
const roofMat = std('#8a4b36', 0.85);
export const roofing = () => { const m = new THREE.Mesh(roofGeo, roofMat); m.castShadow = false; m.scale.set(0.9 + rnd() * 0.3, 1, 0.6 + rnd() * 0.5); return m; };   // whole or broken

/* ───────────── Tear gas ───────────── */
const gasTex = canvasTex(128, 128, (x, w, h) => {
  const img = x.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const d = Math.hypot(i - 64, j - 64) / 64, n = 0.7 + 0.3 * Math.sin(i * 0.21 + Math.sin(j * 0.17) * 2.4) * Math.cos(j * 0.19 - Math.sin(i * 0.13) * 2), k = (j * w + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.max(0, 1 - d) ** 1.4 * n * 255;
  }
  x.putImageData(img, 0, 0);
});
const cans = [];
const canGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.13, 14), canMat = std('#7d8478', 0.45, 0.6);
const GAS_R = 3.4, GAS_T = 16;
/** v: the speed itself, when it is thrown into a window (panes.js) */
function throwCan(from, dir, speed, m = null, v = null) {
  m ??= new THREE.Mesh(canGeo, canMat); m.castShadow = false; m.visible = true; m.position.copy(from); if (!m.parent) scene.add(m);
  const c = { m, v: v ?? dir.clone().multiplyScalar(speed).add(V(0, 2.4, 0)), t: 0, lit: false, puffs: [], gone: false };
  cans.push(c);
}
const airAt = (x, z, y) => spaceFree(x, z, y - 0.03, y + 0.03, 0.02);
function updateCans(dt) {
  for (let i = cans.length - 1; i >= 0; i--) {
    const c = cans[i]; c.t += dt;
    if (!c.rest) {
      c.trail = (c.trail ?? 0) - dt;                       // the pin is out: it smokes thinly all the way, so the arc reads
      if (c.trail <= 0) { c.trail = 0.035; puff(c.m.position, _v2.set(0, 0.12, 0), '#d6d8d2', 0.07, 0.7, 1.3, 0.2); }
      c.v.y -= 9.8 * dt;
      const p = c.m.position, ox = p.x, oz = p.z, from = _v.copy(p);
      p.addScaledVector(c.v, dt); const inWindow = canFlies(c, from, airAt); c.m.rotation.x += dt * 9; c.m.rotation.z += dt * 5;
      if (p.y > 2.95 && p.z < 28.1 && p.z > 16 && Math.abs(p.x) < 2.6 && oz < 28.1) { p.y = 2.95; c.v.y = -Math.abs(c.v.y) * 0.3; }            // the ceiling of the gateway
      else if (!inWindow && !airAt(p.x, p.z, p.y) && p.y > groundHeightAt(ox, oz, p.y) + 0.12) { p.x = ox; p.z = oz; c.v.x *= -0.3; c.v.z *= -0.3; sfx.clack(0.7, p); }      // walls, the shut leaf
      if (c.stop && p.z < c.stop) { c.v.z *= 0.05; c.v.x *= 0.3; c.stop = 0; }                              // into somebody's chest
      const g = groundHeightAt(p.x, p.z, p.y) + 0.035;
      if (p.y < g) { p.y = g; if (Math.abs(c.v.y) > 1) sfx.clack(0.9, p); c.v.y = Math.abs(c.v.y) * 0.35; c.v.x *= 0.6; c.v.z *= 0.6; if (c.v.lengthSq() < 0.35) { c.rest = true; c.m.rotation.set(Math.PI / 2, 0, rnd() * 6); } }
    }
    if (!c.lit && c.t > 1.0) { c.lit = true; c.t0 = c.t; sfx.hiss(c.m.position, GAS_T); }
    if (c.lit) {
      const age = c.t - c.t0;
      if (age < GAS_T && c.puffs.length < 26 && age > c.puffs.length * 0.16) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gasTex, color: '#c9ccc4', transparent: true, depthWrite: false, opacity: 0 }));
        s.userData = { noAO: true, a: rnd() * 6.28, r: Math.sqrt(rnd()) * GAS_R * 0.85, h: 0.3 + rnd() * 1.7, b: age, k: rnd() }; s.renderOrder = 5; scene.add(s); c.puffs.push(s);
      }
      c.r = GAS_R * clamp(age / 3.5, 0, 1) * (age > GAS_T ? 0 : 1);
      for (const s of c.puffs) {
        const u = s.userData, q = clamp((age - u.b) / 3, 0, 1), fade = clamp((GAS_T + 4 - age) / 5, 0, 1), a = u.a + age * 0.07 * (u.k - 0.5);
        s.position.set(c.m.position.x + Math.cos(a) * u.r * q, c.m.position.y + 0.1 + u.h * q, c.m.position.z + Math.sin(a) * u.r * q);
        if (s.position.z < 27.4 && s.position.z > 19.6) s.position.x = clamp(s.position.x, -2.2, 2.2);
        s.scale.setScalar(0.5 + 2.3 * q + u.k * 0.6); s.material.rotation = u.a + age * 0.12 * (u.k - 0.5);
        s.material.opacity = 0.2 * q * fade * (0.7 + 0.3 * Math.sin(age * 0.9 + u.a));
      }
      if (age > GAS_T + 4) { for (const s of c.puffs) { s.removeFromParent(); s.material.dispose(); } cans.splice(i, 1); }
    }
  }
}
const inGas = (p, pad = 0) => cans.some((c) => c.r > 0.3 && Math.hypot(p.x - c.m.position.x, p.z - c.m.position.z) < c.r + pad);

/* ───────────── HUD ───────────── */
const CSS = `
#siege { position: absolute; top: calc(52px + env(safe-area-inset-top, 0px)); right: calc(16px + env(safe-area-inset-right, 0px)); width: min(260px, 44vw); display: grid; gap: 6px; padding: 8px 12px; }
#siege .row { display: grid; grid-template-columns: 1fr auto; gap: 3px 10px; font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--fog); }
#siege .row b { color: var(--paper); font-weight: 500; font-variant-numeric: tabular-nums; }
#siege .row i { grid-column: 1 / -1; height: 5px; background: var(--line); } #siege .row u { display: block; height: 100%; width: 0; background: var(--hazard); transition: width .15s, background .2s; }
#siege .br_.hit u { background: #fff3c4; transition: none; }
#siege .br_.sync u { background: #ffda66; box-shadow: 0 0 8px rgba(255, 210, 80, .85); transition: none; }
#siege .br_.held #sgLabel { color: #f0b232; }
#siege .hp i { height: 3px; } #siege .hp u { background: var(--ok); transition: width .2s; } #siege .hp.low u { background: var(--rust); }
#siege .meta { display: flex; justify-content: space-between; gap: 6px; font-size: 9px; letter-spacing: .12em; text-transform: uppercase; color: var(--fog); }
#siege .meta .on { color: #a8e6a3; } #siege .meta .gas { color: #d8e6b0; }
#banner .next-btn { display: inline-block; margin-top: 12px; padding: 8px 16px; border: 1px solid #f0b232; background: rgba(240, 178, 50, .18); color: #fff6dc; font: 600 12px var(--display, system-ui); letter-spacing: .12em; text-transform: uppercase; text-decoration: none; pointer-events: auto; transition: background .15s; }
#banner .next-btn:hover { background: rgba(240, 178, 50, .35); }
#banner .geval { display: block; margin-top: 10px; font: 600 12px var(--display, system-ui); letter-spacing: .14em; text-transform: uppercase; color: #f0b232; }
#banner .gstats { display: block; margin-top: 6px; font: 500 11px var(--mono, monospace); letter-spacing: .08em; color: #cfc9bc; text-transform: uppercase; }

body.level .squad .sq { padding: 5px 10px; } body.level .squad .sq .bar { display: none; } body.level .squad { gap: 4px; }
body.level #radio { top: calc(194px + env(safe-area-inset-top, 0px)); transform: none; }
@media (max-width: 1250px) { body.level .hint { display: none; } }
body.level .squad .sq { border-left: 2px solid var(--mate); }
#hitDir { position: fixed; left: 50%; top: 50%; width: 0; height: 0; pointer-events: none; }
#hitDir i { position: absolute; left: -90px; top: -230px; width: 180px; height: 60px; border-top: 6px solid rgba(200, 30, 20, .85); border-radius: 50% 50% 0 0 / 100% 100% 0 0; filter: blur(1px); opacity: 0; transition: opacity .6s; }
#hitDir i.on { opacity: 1; transition: none; }
#hurt { position: fixed; inset: 0; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, rgba(120, 10, 5, 0) 45%, rgba(120, 10, 5, .75) 100%); }
#dark { position: fixed; inset: 0; pointer-events: none; opacity: 0; background: #050607; display: grid; place-items: center; text-align: center; padding: 24px; font: 700 clamp(20px, 3vw, 34px) var(--display); letter-spacing: .08em; text-transform: uppercase; transition: opacity .5s; }
#dark.on { opacity: .94; }
#objMark { position: fixed; left: 0; top: 0; pointer-events: none; display: grid; justify-items: center; gap: 2px; font: 600 11px var(--display, system-ui); letter-spacing: .14em; text-transform: uppercase; color: #f0b232; text-shadow: 0 1px 2px #000; transition: opacity .3s; }
#objMark i { width: 12px; height: 12px; border: 2px solid #f0b232; transform: rotate(45deg); box-shadow: 0 0 6px rgba(0,0,0,.6); }
#objMark b { font-weight: 500; color: #ebe6da; font-variant-numeric: tabular-nums; }
@media (max-height: 620px) { body.level .squad { display: none; } }
@media (max-width: 640px) { #siege { top: calc(48px + env(safe-area-inset-top, 0px)); padding: 5px 8px; gap: 3px; } }
`;
export function prepareGatePage() {            // before anything loads: the title card and the HUD say what this level is
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  document.body.classList.add('level');
  document.title = 'Leopoldovská vzbura · Brána bloku C';
  $('.op .sub').textContent = 'Brána bloku C · 17:00';
  const nl = $('#nextLevel'); if (nl) { nl.href = './?level=kotolna'; nl.textContent = 'Ďalšia kapitola: Kotolňa →'; }
  $('.obj h2').textContent = 'Zásah';
  $('.obj ol').innerHTML = `<li data-obj="approach">Doveď päticu k bráne <em></em></li><li data-obj="breach">Prelom barikádu <kbd>X</kbd> <em id="oBreach"></em></li>
    <li data-obj="enter">Vstúp na nádvorie <em></em></li><li data-obj="pacify">Dostaň väzňov k zemi <em id="oPac">0/${NEED}</em></li>`;
  $('.stats').style.display = 'none';
  $('.eyebrow').textContent = 'Leopoldov · Kapitola 4 · Brána';
  $('.tag').textContent = 'Brána bloku C · 5 proti 30';
  $('#briefText').textContent = '28. marca 1990, päť hodín popoludní. Rokovania zlyhali a prišiel rozkaz „Pohyb“. Tridsať väzňov sa zabarikádovalo v bráne bloku C, ďalší sú hore na streche a strhávajú krytinu. Vedieš päticu pozbieranú z rôznych útvarov: každý má na sebe, čo nafasoval, spája ich červená páska a rozkaz dostať sa dnu. Čata postupuje od krytu ku krytu, keď postupuješ ty, a tých na streche zaháňa varovnými dávkami. Pri bráne kopni do mreže a trhaj barikádu; kým ju chlapi zvnútra držia, nepohneš s ňou: vyžeň ich plynom, mier na nich alebo vystreľ ponad hlavy.';
  $('.keys').innerHTML = `<dt><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd></dt><dd>Chôdza · <kbd>Shift</kbd> beh · <kbd>Medzerník</kbd> skok</dd>
    <dt><kbd>X</kbd></dt><dd>Pri bráne: kopnúť do mreže, rozbíjať barikádu (čata kope na povel; kopni s nimi na „teraz!“ a ide to rýchlejšie)</dd>
    <dt><kbd>T</kbd></dt><dd>Hodiť slzný granát, kam mieriš</dd>
    <dt><kbd>ĽTM</kbd> <kbd>PTM</kbd></dt><dd>Varovná streľba · mierenie (namierená zbraň láme odvahu, tí na streche zaľahnú)</dd>
    <dt><kbd>F</kbd> <kbd>G</kbd></dt><dd>Čata: stoj / pokračujte · choďte, kam mierim (inak postupuje sama s tebou)</dd>
    <dt><kbd>V</kbd> <kbd>K</kbd></dt><dd>Pohľad zhora · hrudná kamera</dd>
    <dt><kbd>C</kbd></dt><dd>Podrep zap / vyp</dd>
    <dt><kbd>R</kbd> <kbd>Q</kbd> <kbd>M</kbd> <kbd>Esc</kbd></dt><dd>Prebitie · druhé rameno · zvuk · pauza</dd>`;
  const s = document.createElement('div'); s.id = 'siege'; s.className = 'panel';
  s.innerHTML = `<div class="row br_" id="sgBr"><span id="sgLabel">Barikáda</span><b id="sgPct">100 %</b><i><u id="sgBar"></u></i></div><div class="row hp" id="sgHp"><span>Ty</span><b id="sgGas"></b><i><u></u></i></div><div class="meta"><span id="sgCov"></span><span id="sgEff"></span></div>`;
  $('.hud').append(s);
  const mark = document.createElement('div'); mark.id = 'objMark'; mark.innerHTML = '<i></i><span></span><b></b>'; $('.hud').append(mark);
  const hd = document.createElement('div'); hd.id = 'hitDir'; hd.innerHTML = '<i></i>'; document.body.append(hd);
  const hurt = document.createElement('div'); hurt.id = 'hurt'; const dark = document.createElement('div'); dark.id = 'dark'; document.body.append(hurt, dark);
  $('#banner').innerHTML = '<b>Brána je vaša</b><span>Cesta na nádvorie je voľná · Ďalej kanálom ku kotolni</span><a class="next-btn" href="./?level=kotolna">Pokračovať: Kotolňa →</a>';
  $('.cmds').innerHTML = '<kbd>F</kbd> stoj / pokračujte <kbd>G</kbd> choďte <kbd>T</kbd> plyn <kbd>X</kbd> kop';
}

/* ───────────── The level ───────────── */
const SQUAD = [
  { name: 'SOKOL-2', kit: 'spojar', role: 'Spojár', back: 1.6, lat: 1.7, side: -1, spot: [-0.55, 28.35] },
  { name: 'SOKOL-3', kit: 'field', role: 'Okrskár', back: 2.9, lat: 0.9, side: -1, spot: [-1.6, 28.4] },
  { name: 'SOKOL-4', kit: 'para', role: 'Výsadkár', back: 3.1, lat: 1.1, side: 1, spot: [2.0, 28.45] },
  { name: 'SOKOL-5', kit: 'shield', role: 'Štít', back: 1.5, lat: 1.9, side: 1, spot: [2.9, 29.5] },
];

export function setupGate(g) {        // g: { state, player, radio, makePartner(officer, ai), dyn, time() }
  const { state, player, radio } = g;
  const isHard = () => state.difficulty === 'hard';
  const L = { phase: 'approach', hp: 100, health: 100, sinceHit: 99, gas: 4, gasUsed: 0, tileHits: 0, gasT: 0, t: 0, out: 0, done: new Set(), extras: [], pac: 0, kicks: 0, recruit: 4, yell: 3, tip: 0 };
  const parts = g.dyn.byId;
  reflection.every = 3; shadowCache.every = 2;
  crowdPerf.maxShadows = 3;
  CFG.walk = 2.7; CFG.run = 5.3;           // a brisk tactical pace by default (the training yard's 1.6 m/s stroll felt like slow motion here)
  stripGreenery();

  /* the gateway */
  const left = parts.get(LEAF_L), right = parts.get(LEAF_R);
  left.locked = true; left.t = left.f = 0; left.hp = 1e9;
  left.col.maxY = left.colMax; left.col.minY = left.colMin; left.colOn = true;
  g.dyn.breakPart(right, V(-0.15, 0, 1), 2.2);                              // the other one was torn off in the night and lies in the yard
  for (const id of OUTER_DOORS) {                                          // every other way into the block is shut for good
    const p = parts.get(id); if (!p) continue;
    if (p.state !== 'broken') { p.locked = true; p.t = p.f = 0; p.hp = 1e9; p.col.maxY = p.colMax; p.col.minY = p.colMin; p.colOn = true; p.col.navPass = false; refreshNav(p.col.c.x, p.col.c.z, 2); continue; }
    const n = V(p.meta.nrm[0], 0, -p.meta.nrm[1]).normalize(), c = V(p.meta.ctr[0], 1.15, -p.meta.ctr[1]), grp = new THREE.Group();
    grp.position.copy(c); grp.rotation.y = Math.atan2(n.x, n.z);
    boards(grp); scene.add(grp);
    const solid = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.3, 0.2)); solid.position.copy(c); solid.rotation.y = grp.rotation.y; solid.visible = false; solid.userData.surface = 'wood'; scene.add(solid); solid.updateMatrixWorld(true);
    addCollider(c, V(0.85, 1.15, 0.1), grp.rotation.y, solid); refreshNav(c.x, c.z, 2);
  }
  for (const p of g.dyn.parts) if ((p.kind === 'bars' || p.kind === 'window') && p.state !== 'broken' && Math.abs(p.pivot.x) < 36 && Math.abs(p.pivot.z) < 32 && p.kind === 'bars') p.hp = 1e9;

  /* the barricade */
  const pile = PIECES.map(([kind, x, y, z, rx, ry, rz]) => {
    const o = new THREE.Group(); MAKE[kind](o); mergeKids(o); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); shadows(o); scene.add(o); o.updateMatrixWorld(true);
    const surface = kind === 'mattress' ? 'plaster' : /table|planks|bench/.test(kind) ? 'wood' : 'metal';
    o.traverse((m) => { if (m.isMesh) { m.userData.surface = surface; bulletTargets.push(m); } });
    return { o, kind, p0: o.position.clone(), r0: o.rotation.clone(), v: null };
  });
  // the men holding it from behind ask where it is: distance from (x, y, z) along `f` to the nearest thing still in the pile
  { const rc = new THREE.Raycaster(), o = V(0, 0, 0); rc.layers.enableAll(); rc.far = 1.4;
    crowdEvents.braceHit = (x, y, z, f) => { const l = pile.filter((q) => !q.v).map((q) => q.o); if (!l.length) return null; rc.set(o.set(x, y, z), f); return rc.intersectObjects(l, true)[0]?.distance ?? null; }; }
  const rubble = new THREE.Group();                                         // what stays on the floor whatever happens
  // splintered board ends, nails still in them, and bent angle iron off the bed frames — not 26 neat bricks on the floor
  // (the same nine rnd() draws per piece as before, so the seeded layout of the rest of the level doesn't move)
  for (let i = 0; i < 26; i++) {
    const w = 0.15 + rnd() * 0.6, h = 0.02 + rnd() * 0.03, d = 0.05 + rnd() * 0.12, x = (rnd() - 0.5) * 4.6, y = FLOOR + 0.03 + rnd() * 0.05, z = 24.9 + rnd() * 4.4, rx = (rnd() - 0.5) * 0.2, ry = rnd() * 6.3, rz = (rnd() - 0.5) * 0.2;
    const o = new THREE.Mesh(i % 3 ? brokenBoard(w, h, d) : angleIron(w, d), i % 3 ? M.wood : M.steel); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); rubble.add(o);
    if (i % 3 && Math.random() < 0.45) {                                                  // a nail driven through, its point bent over
      const n = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.055, 5), M.steel); n.position.set(x, y + h / 2 + 0.02, z);
      n.rotation.set(rx + (Math.random() - 0.5) * 0.8, ry, rz + (Math.random() - 0.5) * 0.8); n.translateX((Math.random() - 0.5) * w * 0.8); rubble.add(n);
    }
  }
  for (let i = 0; i < rubble.children.length; i++) { const c = rubble.children[i]; if (c.position.z > 27.9) c.position.y = groundHeightAt(c.position.x, c.position.z, 0.4) + 0.03; }
  mergeKids(rubble); rubble.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; } }); scene.add(rubble);
  const wall = addCollider(V(0, FLOOR + 0.95, (FRONT + BACKZ) / 2), V(2.6, 0.95, (FRONT - BACKZ) / 2), 0, null);
  wall.maxY = FLOOR + 1.6;
  refreshNav(0, 26, 4);

  /* cover in the yard: concrete panels and an overturned table */
  const conc = concMat();
  for (const [x, z, w, yaw] of [[-3.6, 37.4, 2.2, 0.12], [3.9, 35.6, 2.2, -0.2], [0.6, 41.6, 2.4, 0.05], [8.2, 38.5, 2, 0.5], [-5.2, 42.75, 2.0, -0.15], [5.6, 42.45, 2.0, 0.22]]) {
    const y = groundHeightAt(x, z, 0.5), m = barrier(w, conc);
    m.position.set(x, y - 0.02, z); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; m.userData.surface = 'concrete'; scene.add(m); m.updateMatrixWorld(true);
    addCollider(V(x, y + 0.47, z), V(w / 2, 0.48, 0.2), yaw, m); refreshNav(x, z, 3);
  }
  const glow = new THREE.PointLight('#ffc27a', 9, 11, 1.4); scene.add(glow);              // one bare bulb still hangs in the gateway
  const lamp = bulbLamp(); lamp.position.set(0.55, 3.1, 24.0);
  scene.add(lamp);
  const hung = banner(); let lampT = 0;

  /* the squad */
  for (const [i, q] of SQUAD.entries()) {
    const o = i === 0 ? g.partner : new Officer({ name: q.name, pos: V(0, 0, 0), yaw: Math.PI });
    dress(o, KITS[q.kit]);
    o.setShadow(i < 2);
    const ai = i === 0 ? g.ai : new PartnerAI(o, player);
    Object.assign(ai, { back: q.back, lat: q.lat, side: q.side, mayShoot: i === 0 });
    ai.say = (t) => { if (i === 0) radio(q.name, t); };
    L.extras.push({ o, ai, q, i, stun: 0, ram: 0.4 * i, target: null });
    o.pos.set(q.lat * q.side * 1.25, 0, 47.5 + q.back); o.pos.y = groundHeightAt(o.pos.x, o.pos.z, 0); o.visY = o.pos.y; o.yaw = Math.PI;
    o.onStep ??= (w, hs) => sfx.step(w.pos, false, hs > 3 ? 1.3 : 1);
  }
  const START = V(0, 0, 47.5); player.pos.copy(START); player.pos.y = groundHeightAt(0, 47.5, 0); player.yaw = Math.PI; player.visY = player.pos.y;
  { $('#sq2').remove(); $('#sq1').insertAdjacentHTML('afterend', L.extras.map((e) => `<div class="sq panel" id="sg${e.i}"><b>${e.q.name}</b><span>${e.q.role}</span><em></em></div>`).join('')); }
  const status = L.extras.map((e) => $(`#sg${e.i} em`));

  /* the roof: where the eaves are, and what the men up there throw (clay tiles torn off the roof) */
  {
    const rc = new THREE.Raycaster(), roofs = [];
    scene.traverse((o) => { if (o.isMesh && /^ENV_roof/.test(o.name)) roofs.push(o); });
    for (const P of ROOF) {
      rc.set(V(P.x, 40, P.z), V(0, -1, 0)); const h = rc.intersectObjects(roofs, false)[0]; P.y = h ? h.point.y - 0.02 : 12.7;
      rc.set(V(P.x, 40, P.z - 0.6), V(0, -1, 0)); const h2 = rc.intersectObjects(roofs, false)[0];
      P.slope = h && h2 ? clamp((h2.point.y - h.point.y) / 0.6, 0, 1.4) : 0.6;              // how steeply the tiles fall toward the eaves
    }
    L.roofMesh = roofs.find((o) => o.name === 'ENV_roof__UP_ring') ?? roofs[0];
  }
  /* the inmates */
  const yardSpot = () => {
    for (let k = 0; k < 60; k++) { const x = (Math.random() - 0.5) * 25, z = -4 + Math.random() * 17.5; if (isFree(x, z) && Math.hypot(x, z) > 2 && !crowd.some((m) => Math.hypot(m.pos.x - x, m.pos.z - z) < 1.6)) return { x, z }; }
    return { x: (Math.random() - 0.5) * 10, z: 8 };
  };
  let n = 0;
  const enlist = (m, post) => {
    m.post = post; post.who = m; m.nerve = (isHard() ? 1.0 : 0.8) + Math.random() * 0.5; m.keep ??= m.p.profile;
    m.p.profile = post.kind === 'brace' ? 'surrender' : 'defiant';
    if (post.kind === 'roof') { m.perch = V(post.x, post.y, post.z); m.missile = roofing; m.hideT = 0; m.hideK = 0; m.cool.throw = 2 + Math.random() * 5; m.yaw = (Math.random() - 0.5) * 0.8; m.roofClip = post.clip; m.perchSlope = post.slope; m.shiftT = 6 + Math.random() * 10; }
  };
  const spawn = () => { const post = POSTS[n++]; return post ? { x: post.x, z: post.z } : yardSpot(); };
  L.ready = new Promise((res) => {
    const check = setInterval(() => { if (crowd.length >= POSTS.length) { clearInterval(check); res(); } }, 200);
    loadCrowd(spawn, { doubles: DOUBLES.slice() }).catch((e) => { console.warn('crowd failed to load', e); clearInterval(check); res(); });
    setTimeout(res, 60000);
  });
  function adopt(m) {                     // the level's own rules for a man: where he may go, what a shot past him does to him
    m.sieged = true;
    const i = crowd.indexOf(m);
    const near = m.shotNear.bind(m);
    m.shotNear = (d, from) => {
      if (m.pacified) return;
      if (m.post?.kind === 'roof') { if (d > 1.8) return; m.hideT = Math.max(m.hideT, 2.5 + Math.random() * 2 + (d < 0.8 ? 1.5 : 0)); if (Math.random() < 0.3) crowdEvents.shout(m, ['Strieľajú!', 'Dole hlavy!', 'Bachari strieľajú!'][Math.floor(Math.random() * 3)]); return; }
      if (m.post) { if (L.t - (m.shotT ?? -9) > 0.4) { m.shotT = L.t; m.nerve -= d < 1.2 ? 0.2 : 0.11; } m.jolt = Math.max(m.jolt || 0, 0.5); m.threatFrom.copy(from); return; }
      if (L.phase === 'yard' || Math.hypot(from.x - m.pos.x, from.z - m.pos.z) < 9) near(d, from);
    };
    m.pickGoal = () => { const s = yardSpot(), path = findPath(m.pos.x, m.pos.z, s.x, s.z); if (path?.length) { m.path = path; return true; } return false; };
    m.pickEscape = () => { let best = null, bd = -1; for (let k = 0; k < 8; k++) { const s = yardSpot(), d = Math.hypot(s.x - m.threatFrom.x, s.z - m.threatFrom.z); if (d > bd) { bd = d; best = s; } } const path = findPath(m.pos.x, m.pos.z, best.x, best.z); if (path?.length) { m.path = path; m.fled = (m.fled || 0) + 1; return true; } return false; };
    if (i < POSTS.length && L.phase !== 'yard') { enlist(m, POSTS[i]); m.yaw = 0; }
    else m.home.set(m.pos.x, 0, m.pos.z);
  }
  function letGo(m, why) {                // his nerve is gone: he drops what he is doing and runs for the yard
    const wasPost = m.post?.kind;
    if (m.post) m.post.who = null;
    m.post = null; m.foe = null; m.flat = false; m.rest = 16 + Math.random() * 12; m.p.profile = m.keep;
    if (m.rock) { m.rock.removeFromParent(); m.rock = null; }
    m.path = null; m.calm = why === 'gas' ? 0 : 1;
    if (why === 'gas') {
      m.threatFrom.set(0, 0, 27);                     // push retreating inmates deep into the rear yard, clear of gas
      if (wasPost === 'brace' && L.t - (L.lastGasCall ?? -99) > 10) {
        L.lastGasCall = L.t;
        radio('SOKOL-2', 'Plyn zabral, ustupujú od barikády! Teraz kopaj!');
      }
    }
    if (m.pickEscape()) m.setState('run'); else if (m.play('CowerDown')) m.setState('cowerdown');
  }

  /* who gets hit by stones */
  const shieldMan = () => L.extras.find((e) => e.o.carry)?.o;
  const underShield = (pos) => { const s = shieldMan(); return s && (s.roofGuard ?? 0) > 0.6 && Math.hypot(s.pos.x - pos.x, s.pos.z - pos.z) < 1.4; };
  const hitFrom = (v) => {                 // a red arc at the edge of the screen on the side the stone came from
    if (!v) return;
    const a = Math.atan2(-v.x, -v.z) - (state.camYaw + Math.PI), el = $('#hitDir'), i = el.firstChild;
    el.style.transform = `rotate(${(-a).toFixed(2)}rad)`; i.classList.add('on'); clearTimeout(L.hitT); L.hitT = setTimeout(() => i.classList.remove('on'), 120);
  };
  const PLAYER_HIT_SHIELD = ['Veliteľ, kry sa pod štít!', 'Poď ku mne pod štít, padajú škridle!', 'Drž sa pri štíte, kryjem ťa zhora!'];
  const PLAYER_HIT_MATE = ['Pozor zhora, drž sa pri mne!', 'Veliteľ, zasiahol ťa kus krytiny — kry sa!', 'Vystreľ nad strechu, nech zaľahnú!'];
  let playerWarnIdx = 0;
  const hurtPlayer = (p, v) => {
    if (!state.running || L.out > 0 || L.sinceHit < 0.35) return;
    if (underShield(player.pos)) { sfx.tileShield(p); puff(p, _v2.set(0, 0.4, 0), '#9a7b6c', 0.2, 0.6, 1.8, 0.35); return; }
    hitFrom(v); puff(p, _v2.set(0, 0.3, 0), '#9a7b6c', 0.22, 0.7, 1.8, 0.35);
    L.tileHits++; L.health = Math.max(0, L.health - (isHard() ? 14 : 10)); L.sinceHit = 0; L.flash = 1; state.shake = Math.min(1, state.shake + 0.7); sfx.thud(p);
    if (L.health <= 0) { knockedOut(); return; }
    if (L.t - (L.lastPlayerWarn ?? -99) > 12) {
      L.lastPlayerWarn = L.t;
      const sh = shieldMan(), useShield = sh && L.phase !== 'yard' && sh.pos.distanceTo(player.pos) < 12;
      const lines = useShield ? PLAYER_HIT_SHIELD : PLAYER_HIT_MATE;
      radio(useShield ? 'SOKOL-5' : 'SOKOL-2', lines[playerWarnIdx++ % lines.length]);
    }
  };
  crowdEvents.foes = [{ pos: player.pos, hit: hurtPlayer }, ...L.extras.map((e) => ({ pos: e.o.pos, reach: e.o.carry ? 0.55 : 0.34, hit: (p) => {
    puff(p, _v2.set(0, 0.35, 0), '#9a7b6c', 0.2, 0.6, 1.8, 0.35);                     // the tile bursts on him (or on the shield)
    if (e.o.carry || underShield(e.o.pos)) { if (e.o.carry) e.o.guard = 1.4; sfx.tileShield(p); return; }
    sfx.thud(p); e.stun = 1.6 + Math.random(); e.stagger = 0.25; if (L.t - (L.lastOuch ?? -99) > 9) { L.lastOuch = L.t; radio(e.q.name, ['Au! Dostal som kameňom!', 'Hádžu po nás dlažobné kocky!', 'Kryte sa!'][Math.floor(Math.random() * 3)]); } } }))];
  crowdEvents.rockWall = (p) => { if (Math.abs(p.x) < 2.3 && p.z > 27) { sfx.ping(p); left.jolt = 0.01; } else sfx.thud(p); };
  crowdEvents.rockHit = null;
  // a sheet of roofing hitting the paving bursts into pieces (a few shards stay lying about)
  const bits = [];
  crowdEvents.land = (m, v) => {
    if (m.geometry !== roofGeo) return false;
    sfx.tileConcrete(m.position);
    if (!L.saidRoof && state.running && L.phase !== 'yard') {
      L.saidRoof = true;
      radio('SOKOL-4', 'Pozor, strecha! Hádžu po nás škridle — kryte sa za panely alebo vystreľte nad nich!');
    }
    if (fx.tileSmash) fx.tileSmash(m.position);
    else {
      puff(_v.copy(m.position), _v2.set(0, 0.25, 0), '#9a7b6c', 0.28, 0.9, 1.8, 0.3);
      flakes(_v.copy(m.position), _v2.set(0, 1, 0), 10, [0.54, 0.29, 0.21]);
    }
    for (let k = 0; k < 4; k++) {
      const b = new THREE.Mesh(roofGeo, roofMat); b.scale.set(0.25 + rnd() * 0.3, 1, 0.2 + rnd() * 0.3);
      b.position.copy(m.position); b.rotation.set(0, rnd() * 6, 0); b.userData.noAO = true; b.layers.set(2); scene.add(b);
      bits.push({ b, v: V((rnd() - 0.5) * 3 + v.x * 0.15, 1 + rnd() * 1.5, (rnd() - 0.5) * 3 + v.z * 0.15), life: 0 });
    }
    while (bits.length > 48) bits.shift().b.removeFromParent();
    return true;
  };
  L.bits = bits;
  // incoming roof-tile warning: short audio whistle + subtle pooled shadow/ring at predicted landing spot
  const dropTex = canvasTex(64, 64, (x, w, h) => {
    const g = x.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(12,10,8,0.52)'); g.addColorStop(0.68, 'rgba(12,10,8,0.18)');
    g.addColorStop(0.84, 'rgba(235,145,60,0.48)'); g.addColorStop(1, 'rgba(235,145,60,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  const dropGeo = new THREE.PlaneGeometry(1.15, 1.15);
  const dropCues = Array.from({ length: 4 }, () => {
    const m = new THREE.Mesh(dropGeo, new THREE.MeshBasicMaterial({ map: dropTex, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 4; m.userData.noAO = true; scene.add(m);
    return { m, t: 0, dur: 1 };
  });
  let dropIdx = 0;
  crowdEvents.toss = (from, land, flightT, foe) => {
    if (!state.running || L.phase === 'yard') return;
    if (foe === player || Math.hypot(land.x - player.pos.x, land.z - player.pos.z) < 4.5) {
      sfx.whistle(from);
      const q = dropCues[dropIdx++ % dropCues.length];
      q.m.position.set(land.x, land.y + 0.035, land.z);
      q.t = 0; q.dur = clamp(flightT, 0.45, 1.8); q.m.visible = true; q.m.scale.setScalar(1.3); q.m.material.opacity = 0.01;
    }
  };
  function updateDropCues(dt) {
    for (const q of dropCues) {
      if (!q.m.visible) continue;
      q.t += dt;
      const k = q.t / q.dur;
      if (k >= 1.15) { q.m.visible = false; continue; }
      const p = clamp(k, 0, 1);
      q.m.scale.setScalar(1.35 - 0.65 * p);
      q.m.material.opacity = k < 1 ? 0.15 + 0.65 * p : 0.8 * (1 - (k - 1) / 0.15);
    }
  }
  crowdEvents.grab = (at) => { puff(at, _v2.set(0, 0.3, 0.2), '#8a6a5a', 0.18, 0.7, 1.8, 0.35); if (Math.random() < 0.5) sfx.clack(0.6, at); };   // a sheet torn off the roof
  crowdEvents.shout = (m, line) => { if (state.running && L.t - (L.lastYell ?? -99) > 4.5) { L.lastYell = L.t; radio(m.nick.toUpperCase(), line); } };
  const DOWN = ['K zemi! Ruky za hlavu!', 'Ľahni si! Tvárou k zemi!', 'Ruky, aby som ich videl!', 'Nehýb sa! Ležať!', 'Dole, dole! Ruky na chrbát!'];
  crowdEvents.down = (m) => {                  // whoever of the five is nearest shouts it
    if (!state.running || L.t - (L.lastDown ?? -99) < 6) return;
    L.lastDown = L.t;
    const who = m ? [{ n: 'SOKOL-1', p: player.pos }, ...L.extras.map((e) => ({ n: e.q.name, p: e.o.pos }))].sort((a, b) => a.p.distanceTo(m.pos) - b.p.distanceTo(m.pos))[0].n : 'SOKOL-1';
    radio(who, DOWN[Math.floor(Math.random() * DOWN.length)]);
  };

  function knockedOut() { L.out = 3.2; $('#dark').textContent = 'Kameň ťa zložil. Chlapi ťa odtiahli do krytu.'; $('#dark').classList.add('on'); }
  function comeRound(dt) {
    const was = L.out; L.out = Math.max(0, L.out - dt);
    if (was > 1.7 && L.out <= 1.7) {
      const back = L.phase === 'yard' ? V(0, 0, 30) : V(0.6, 0, 43.4);
      player.pos.copy(back); player.pos.y = groundHeightAt(back.x, back.z, 1); player.vel.set(0, 0, 0); if (player.move) { player.stopMoves(); player.move = null; }
      for (const e of L.extras) if (e.ai.mode !== 'hold') { e.o.pos.set(back.x + e.q.lat * e.q.side, 0, back.z + e.q.back * 0.8); e.o.pos.y = groundHeightAt(e.o.pos.x, e.o.pos.z, 1); e.o.vel.set(0, 0, 0); e.ai.path = null; e.ai.mode = 'follow'; e.target = null; }
      L.health = 100; L.gas = Math.max(L.gas, 2); radio('SOKOL-2', 'Si celý? Ideme znova, spolu!');
    }
    if (was > 0.6 && L.out <= 0.6) $('#dark').classList.remove('on');
  }

  function done(k) {
    if (L.done.has(k)) return; L.done.add(k);
    document.querySelector(`[data-obj="${k}"]`)?.classList.add('done'); sfx.done();
  }

  /* ───── breaking in ───── */
  const holders = () => BRACE.reduce((a, p) => a + (p.who && p.who.state === 'brace' ? 1 : 0), 0);
  // how high the pile reaches in front of x right now (the kicks that would land above it are not chosen)
  const _bb = new THREE.Box3();
  const pileTop = (x) => { let top = FLOOR + 0.9; for (const q of pile) if (!q.v) { _bb.setFromObject(q.o); if (_bb.min.x - 0.6 < x && _bb.max.x + 0.6 > x) top = Math.max(top, _bb.max.y); } return top - 0.05; };
  const atGate = (p) => Math.abs(p.x) < 3.3 && p.z > 26.3 && p.z < 29.9;
  function blow(force, who, synced = false) {
    if (L.phase === 'yard' || L.hp <= 0) return;
    const gasBoost = (L.gasWindow || 0) > 0;
    const effForce = gasBoost ? force * 1.45 : force;
    const h = holders(), dmg = effForce / (1 + (isHard() ? 1.05 : 0.9) * h);
    L.hp = Math.max(0, L.hp - dmg); L.lastBlow = L.t;
    L.barFlash = (synced || gasBoost) ? 0.36 : 0.18; L.barSync = synced || gasBoost;
    if (L.hp > 50) {                                       // the barred leaf bangs in its frame, rust and dust shaken off the bars
      left.jolt = Math.min(0.14, left.jolt + (gasBoost ? 0.105 : 0.075)); sfx.clang(_v.set(clamp(who.x, -2.3, -0.1), 0.9, 27.6));
      puff(_v.set(clamp(who.x, -2.3, -0.1), 0.65, 27.75), _v2.set(0, 0.15, 0.6), '#9a8f80', 0.3, 0.9, 1.8, 0.3);
      flakes(_v.set(clamp(who.x, -2.3, -0.1), 0.75, 27.7), _v2.set(0, 0, 1), gasBoost ? 20 : 12, [0.2, 0.11, 0.05]);          // rust off the bars
      for (let i = 0; i < 2; i++) puff(_v.set(-2.4 + Math.random() * 2.3, 2.6, 27.6), _v2.set(0, -0.5, 0.15), '#a39a8c', 0.25, 1.3, 2.2, 0.28);   // dust shaken off the frame
    } else {
      sfx.kick(_v.set(who.x, 0.8, 26.4));
      if (gasBoost) flakes(_v.set(who.x, 0.85, 26.75), _v2.set(0, 0.25, 1), 14, [0.34, 0.23, 0.13]);
    }
    sfx.barricade(_v.set(who.x, 0.9, 26.8), gasBoost ? Math.max(0, L.hp / 100 - 0.18) : L.hp / 100);
    for (const p of BRACE) if (p.who && Math.abs(p.who.pos.x - who.x) < 2.2) {
      const k = clamp(1.1 - Math.abs(p.who.pos.x - who.x) * 0.42, 0.35, 1);
      p.who.joltDelay = Math.random() * 0.09; p.who.pendingJolt = k;
    }
    for (const q of pile) if (!q.v && Math.abs(q.p0.x - who.x) < 1.8) q.shake = 1;
    puff(_v.set(who.x + (Math.random() - 0.5), 0.5 + Math.random(), 26.8), _v2.set(0, 0.2, 0.4), '#a8a496', 0.3, 1, 2, 0.28);
    if (L.hp <= 50 && left.state !== 'broken') {
      g.dyn.breakPart(left, V(0.1, 0, 1), 1.6); state.shake = 1; state.hitstop = Math.max(state.hitstop || 0, 0.085);          // (out into the yard: inwards it would come to rest on the pile and hang there once the pile is gone)
      radio('SOKOL-3', 'Mreža je dole! Trhajte barikádu!');
    }
    if (L.hp <= 15 && L.hp > 0 && !L.said90) {
      L.said90 = true;
      radio('SOKOL-3', 'Barikáda už povolila! Ešte jeden-dva kopy a sme dnu!');
    }
    const want = Math.floor((1 - L.hp / 100) * pile.length + 1e-6);
    while (L.pulled === undefined || L.pulled < want) { if (L.pulled === undefined) L.pulled = 0; if (L.pulled >= want) break; pull(pile[L.pulled++]); }
    if (L.hp <= 0) breach();
  }
  function pull(q) {
    if (q.v) return;
    q.o.traverse((m) => { const i = bulletTargets.indexOf(m); if (i >= 0) bulletTargets.splice(i, 1); });
    // kicked in: it goes over backwards into the gateway and is shoved off to the side, against the wall
    const side = Math.abs(q.p0.x) > 0.3 ? Math.sign(q.p0.x) : rnd() < 0.5 ? -1 : 1;
    q.v = V(side * (1.0 + rnd() * 1.0), 1.2 + rnd() * 0.6, -(1.6 + rnd() * 1.4)); q.w = V(-(1.5 + rnd() * 2.5), (rnd() - 0.5) * 2, (rnd() - 0.5) * 2);
    q.flat = { locker: 0.25, locker2: 0.25, tyres: 0.42, bench: 0.3 }[q.kind] ?? 0.1;
    sfx.crash(q.p0, 'lock'); for (let i = 0; i < 3; i++) puff(_v.copy(q.p0), _v2.set((rnd() - 0.5), 0.5, 1), '#a8a496', 0.4, 1.2, 2.2, 0.32);
  }
  function breach() {
    L.phase = 'yard'; L.breachDoneT = L.t; done('breach');
    state.shake = 1; state.punch = 1.25; state.hitstop = 0.11;
    sfx.breachBoom(V(0, 1.1, 26.2)); sfx.barricade(V(0, 0.9, 26.4), 0);
    setTimeout(() => sfx.sectorClear(), 550);
    // rolling dust & splinter shockwave bursting out of the gateway
    for (let i = 0; i < 8; i++) {
      const x = -2.0 + i * 0.57;
      puff(_v.set(x, 0.5 + rnd() * 1.1, 26.8), _v2.set((rnd() - 0.5) * 1.4, 0.35 + rnd() * 0.5, 1.6 + rnd() * 1.1), '#b3ab9c', 0.55, 1.8, 3.0, 0.36);
    }
    flakes(_v.set(0, 1.0, 26.7), _v2.set(0, 0.3, 1.2), 18, [0.35, 0.24, 0.14]);
    if (left.state !== 'broken') g.dyn.breakPart(left, V(0.1, 0, 1), 1.6);
    for (const q of pile) pull(q);
    wall.maxY = -1e9; wall.minY = 1e9; refreshNav(0, 26, 5);
    sq.anchor = V(0, 0, 17); sq.anchorYaw = Math.PI;     // squad immediately surges forward through the open gate
    for (const m of crowd) { if (m.post && m.post.kind !== 'roof') { m.threatFrom.copy(player.pos); letGo(m, 'run'); } }
    setTimeout(() => {                    // the ones on the roof come down the stairs into the yard
      for (const m of crowd) if (m.post?.kind === 'roof') {
        let sp = yardSpot();                // somewhere the player isn't looking (no one pops up in front of him)
        for (let k = 0; k < 12; k++) { const c = yardSpot(), v = _v.set(c.x, 1, c.z).project(camera); if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { sp = c; break; } }
        m.perch = null; m.post.who = null; m.post = null; m.missile = null; m.foe = null; m.p.profile = m.keep;
        m.pos.set(sp.x, groundHeightAt(sp.x, sp.z, 0), sp.z); m.home.set(sp.x, 0, sp.z); m.setState('pause'); m.wait = 2;
      }
    }, 5000);
    radio('SOKOL-2', 'Barikáda padla! Vpred, všetci dnu!'); setTimeout(() => radio('VELÍN', 'Všetkých k zemi. Nikoho nenechajte za chrbtom.'), 2400);
  }
  function updatePile(dt) {
    for (const q of pile) {
      if (!q.v) {
        q.shake = Math.max(0, (q.shake || 0) - dt * 3.2);
        const s = q.shake * 0.035; q.o.position.set(q.p0.x + (Math.random() - 0.5) * s, q.p0.y + Math.random() * s * 0.6, q.p0.z - s * 1.4); continue;
      }
      if (q.rest) continue;
      q.v.y -= 9.8 * dt; q.o.position.addScaledVector(q.v, dt);
      q.o.rotation.x += q.w.x * dt; q.o.rotation.y += q.w.y * dt; q.o.rotation.z += q.w.z * dt;
      if (q.o.position.z < 27.6) q.o.position.x = clamp(q.o.position.x, -2.1, 2.1);      // the gateway's walls
      const p = q.o.position, gy = groundHeightAt(p.x, p.z, 0.4) + q.flat;
      if (p.y < gy) {
        p.y = gy;
        if (p.z > 19.8 && p.z < 29.3 && Math.abs(p.x) < 1.25) { q.v.set(Math.sign(p.x || 1) * 2.2, 0.9, -0.3); continue; }   // not left lying in the way: shoved to the side
        if (p.z < 27.6) q.o.rotation.y = damp(q.o.rotation.y, Math.PI / 2, 6, dt);          // along the wall
        if (q.v.y < -1.5) { sfx.thud(p); puff(_v.copy(p), _v2.set(0, 0.3, 0), '#a8a496', 0.5, 1.1, 2, 0.3); }
        q.v.set(q.v.x * 0.4, -q.v.y * 0.2, q.v.z * 0.4); q.w.multiplyScalar(0.3);
        // settle: the flat side to the ground
        const want = q.kind === 'tyres' ? 0 : q.kind === 'bench' ? 0 : Math.PI / 2; q.o.rotation.x = damp(q.o.rotation.x, want, 9, dt); q.o.rotation.z = damp(q.o.rotation.z, 0, 9, dt);
        q.still = (q.still || 0) + dt; if (q.still > 0.9) q.rest = true;
      }
    }
  }

  /* ───── the inmates ───── */
  const squadAll = [player, ...L.extras.map((e) => e.o)];
  L.onHurt = (m, was) => { if (m.post) { m.post.who = null; m.post = null; } m.hideT = 1e9; if (!was) L.pac++; };
  function updateInmates(dt) {
    for (const m of crowd) if (!m.sieged) adopt(m);
    const near = squadAll.reduce((a, o) => Math.min(a, Math.hypot(o.pos.x, o.pos.z - 27)), 1e9);
    for (const m of crowd) {
      m.forceLod = m.perch ? 3 : (L.phase !== 'yard' && m.post ? 2 : 0);
      if (m.pacified) { m.calm = 0; continue; }
      const gassed = inGas(m.pos);
      m.gassed = gassed;
      if (gassed && Math.random() < dt * 0.65) sfx.cough(m.pos);
      if (m.post) {
        const P = m.post;
        if (P.kind === 'roof') { m.nerve = 1; if (aimedAt(m, 30)) m.hideT = Math.max(m.hideT, 1.2); }
        m.nerve = Math.min(1.25, m.nerve + dt * 0.04) - (gassed ? dt * 0.92 : 0) - (aimedAt(m) ? dt * 0.2 : 0);
        m.covered = 0; m.scared = 0;
        if (m.nerve <= 0) {
          if (gassed && P.kind === 'brace' && L.phase !== 'yard' && L.t - (L.lastGasWindow ?? -99) > 10) {
            L.gasWindow = 6.2; L.lastGasWindow = L.t;
            radio('SOKOL-2', 'Plyn zabral, ustupujú! Teraz do barikády!');
          }
          letGo(m, gassed ? 'gas' : 'run'); continue;
        }
        const d = Math.hypot(P.x - m.pos.x, P.z - m.pos.z), s = m.state;
        if (P.kind === 'brace') {
          m.braceYaw = 0;
          if (s === 'brace') { if (d > 0.7) m.setState('pause'); else { m.pos.x = damp(m.pos.x, P.x, 4, dt); m.pos.z = damp(m.pos.z, P.z, 4, dt); } } else if (s === 'pause' || s === 'walk') go(m, P, d, () => m.setState('brace'));
        } else if (P.kind === 'roof') roofMan(m, P, dt, near);
        else {                                                  // the second row: fists and shouting at the bars
          m.cool.throw = 9; m.calm = 0;
          if (['fists', 'taunt', 'beckon'].includes(s)) { m.calm = 0; m.threatFrom.set(m.pos.x * 0.5, 0, 30); if (d > 1.2 && s === 'fists') { m.setState('pause'); m.toPost = null; } else if (s === 'fists' && Math.random() < dt * 0.12 && m.play('Taunt')) m.setState('taunt'); }
          else if (s === 'pause' || s === 'walk') go(m, P, d, () => m.setState('fists'));
        }
        continue;
      }
      if (gassed && ['pause', 'walk', 'fists', 'taunt', 'beckon', 'advance', 'handsup'].includes(m.state)) {
        m.gasReactT = (m.gasReactT ?? 0.15 + Math.random() * 0.65) - dt;
        if (m.gasReactT <= 0) {
          m.gasReactT = 1.2 + Math.random() * 0.8;
          m.calm = 0; if (cans[0]) m.threatFrom.copy(cans[0].m.position);
          if (L.phase === 'yard' && m.play('CowerDown')) m.setState('cowerdown');
          else if (Math.random() < 0.3 && m.play('Flinch')) m.setState('flinch');
          else m.flee();
        }
      } else if (!gassed) m.gasReactT = undefined;
      if (L.phase !== 'yard') {
        m.rest = (m.rest ?? 6 + Math.random() * 10) - dt;
        // the ones in the yard egg the others on
        if (m.state === 'pause' && m.pos.z > 2 && Math.random() < dt * 0.06 && m.play('Taunt')) { m.threatFrom.set(0, 0, 30); m.calm = 3; m.setState('taunt'); }
      } else {
        const who = squadAll.reduce((a, o) => (o.pos.distanceToSquared(m.pos) < a.pos.distanceToSquared(m.pos) ? o : a)), dw = who.pos.distanceTo(m.pos);
        if ((m.state === 'pause' || m.state === 'walk') && dw < 17 && who.pos.z < 20) {           // they have seen the officers come in: some square up, some give up at once
          m.threatFrom.copy(who.pos);
          if (Math.random() < dt * (/aggr|throw|flee/.test(m.p.profile) ? 0.5 : 0.06)) { m.calm = 0; m.foe = who; m.react(); }
        } else if (['fists', 'taunt', 'beckon', 'throw'].includes(m.state) && dw < 17) { m.calm = 0; m.foe = who; m.threatFrom.copy(who.pos); }
        const low = ['prone', 'hands', 'cower', 'beg'].includes(m.state);
        if (low && squadAll.some((o) => Math.hypot(o.pos.x - m.pos.x, o.pos.z - m.pos.z) < 13)) { m.pacified = true; m.debugThreat = null; L.pac++; continue; }
        if (m.covered > 2.6 && ['fists', 'taunt', 'beckon', 'backoff', 'freeze', 'throw'].includes(m.state)) m.goDown();
        if ((m.fled || 0) >= 2) m.p.profile = 'surrender';
        if (m.state === 'run') m.runT = (m.runT || 0) + dt; if (m.runT > 14) { m.runT = 0; m.p.profile = 'surrender'; m.goDown(); }
      }
    }
    if (L.phase !== 'yard') {                                              // empty places fill up again from the yard
      L.recruit -= dt;
      if (L.recruit <= 0) {
        L.recruit = (isHard() ? 2.8 : 3.5) + Math.random() * (isHard() ? 2.4 : 3);
        const post = POSTS.find((p) => !p.who && p.kind !== 'roof' && !inGas(p, 0.8)), m = post && crowd.filter((q) => !q.post && q.sieged && q.state === 'pause' && q.rest < 0).sort((a, b) => b.pos.z - a.pos.z)[0];
        if (m) { enlist(m, post); m.path = null; }
      }
      L.yell -= dt;
      if (L.yell <= 0 && near < 24) { L.yell = 9 + Math.random() * 8; const m = POSTS.map((p) => p.who).filter(Boolean)[Math.floor(Math.random() * 10)]; if (m) crowdEvents.shout(m, YELLS[Math.floor(Math.random() * YELLS.length)]); }
    }
  }
  // a man at the eaves: up, picks a target among the five, throws a piece of roofing every few seconds; a rifle on him or
  // a burst past him and he drops flat behind the ridge for a while
  function roofMan(m, P, dt, near) {
    const s = m.state; m.calm = 0; m.covered = 0;
    m.hideT = Math.max(0, m.hideT - dt);
    { const h = damp(m.hideK, m.hideT > 0 ? 1 : 0, m.hideT > 0 ? 6 : 1.5, dt), c = (m.hideT > 0 ? 1.7 : 0.9) * dt; m.hideK += clamp(h - m.hideK, -c, c); }      // (as fast as a man scrambles back, about 2.5 m/s; he shot off like on wheels)
    m.perch.set(P.x, P.y + m.hideK * 0.95, P.z - m.hideK * 1.45);          // back up the slope, out of sight from below
    if (m.hideT > 0) {
      if (s !== 'cowerdown' && s !== 'cower' && !(s === 'cowerup' && m.progress('CowerUp') < 0.85) && m.play('CowerDown')) m.setState('cowerdown');      // (caught half way up he gets up first: the change from knees to feet and back in a moment threw his legs about)
      return;
    }
    if (s === 'cowerdown' || s === 'cower') { if (m.hideK < 0.3) { if (m.play('CowerUp')) m.setState('cowerup'); else m.setState('fists'); } return; }
    if (s === 'cowerup' || s === 'throw' || s === 'taunt' || s === 'beckon') { if (m.foe) m.threatFrom.copy(m.foe.pos); return; }
    // between throws each stands his own way (squared up, hands on hips, arms folded) and now and then shifts into another
    if ((m.shiftT -= dt) < 0) { m.shiftT = 7 + Math.random() * 12; m.roofClip = ['Fists', 'IdleHips', 'IdleTense'][Math.floor(Math.random() * 3)]; }
    if (s !== 'roofidle') m.setState('roofidle');
    if (!m.foe || (m.foeT -= dt) < 0) { m.foe = L.still > 3 && Math.random() < 0.6 ? player : pickFoe(); m.foeT = 4 + Math.random() * 6; }   // a man standing still in the open draws the stones
    m.threatFrom.copy(m.foe.pos);
    const hd = Math.hypot(m.foe.pos.x - m.pos.x, m.foe.pos.z - m.pos.z);
    if (m.cool.throw <= 0 && hd < 24 && near < 26 && m.play('Throw')) { m.setState('throw'); m.thrown = false; m.cool.throw = (isHard() ? 2.4 : 3.2) + Math.random() * (isHard() ? 2.6 : 3.5); }
    else if (Math.random() < dt * 0.05 && m.play('Taunt')) m.setState('taunt');
  }
  function go(m, P, d, there) {
    m.wait = Math.max(m.wait, 1);                                    // (no strolling off while he has a place to be)
    if (d < 0.6) { m.path = null; m.postStuck = 0; there(); return; }
    if (m.state === 'walk' && m.path?.length && m.toPost === P) {
      if (m.realSpeed < 0.15) m.postStuck = (m.postStuck || 0) + 0.016; else m.postStuck = 0;
      if (m.postStuck < 2.0) return;
      m.postStuck = 0;
    }
    m.toPost = P; m.path = findPath(m.pos.x, m.pos.z, P.x, P.z);
    if (m.path) { m.path.push(V(P.x, 0, P.z)); m.setState('walk'); } else m.wait = 1.5;
  }
  const pickFoe = () => { const r = Math.random(); return r < 0.34 ? player : L.extras[Math.floor(Math.random() * L.extras.length)].o; };
  function aimedAt(m, range = 14) {
    if (g.rifleOn(m) && Math.hypot(player.pos.x - m.pos.x, player.pos.z - m.pos.z) < range) return true;
    return L.extras.some((e) => e.ai.coverAt && e.aimM === m && e.o.aim > 0.6);
  }

  /* ───── the squad ─────
     Not a tail behind the player: the five go up the yard as a team, from one line of cover to the next. The pair on the
     right (with the shield) moves while the pair on the left covers, then the other way round; whoever stands puts warning
     bursts over the heads of the men on the roof, and they duck. They advance when the player does; if he falls far behind
     they come back to the line nearest him. At the gate they kick at the leaf; in the yard they spread out abreast. */
  const LINES = [
    { z: 47.5, spots: [[-2.4, 48.7], [-1.0, 49.8], [1.3, 49.6], [2.7, 48.5]] },
    { z: 42.4, spots: [[-5.0, 43.5], [-0.3, 42.4], [1.6, 42.4], [5.4, 43.2]] },
    { z: 37.0, spots: [[-4.4, 38.1], [-2.9, 38.15], [3.2, 36.35], [4.7, 36.4]] },
  ];
  const sq = { stage: 0, moveT: 0, anchor: null, calls: 0 };
  const roofTargets = () => crowd.filter((m) => m.perch && m.post?.kind === 'roof' && m.hideT <= 0 && m.root.visible);
  function stageFor() {
    const z = player.pos.z;
    let st = sq.stage;
    while (st < LINES.length - 1 && z < LINES[st].z - 1.2) st++;                // he has gone on ahead: up to the next line
    while (st > 0 && z > LINES[st].z + 9) st--;                                  // he went back: back to the line nearest him
    return st;
  }
  function suppress(e, dt, now) {        // warning bursts over the roof men's heads
    const { o } = e;
    if (e.burst > 0) {
      if (!e.mark?.perch || e.mark.hideT > 0) { e.burst = 0; return; }
      e.mark.chest(e.supAim ??= V(0, 0, 0)); e.supAim.y += 1.6; e.ai.coverAt = e.supAim;
      if (o.aim > 0.85 && o.cooldown <= 0 && o.reload <= 0 && o.ammo > 0) {
        if (manInLine(o.rifle.position, _v.subVectors(e.supAim, o.rifle.position).normalize(), 60, 0.5)) { e.burst = 0; return; }
        const shot = o.fire(now, 0.025); g.shoot(o, shot); e.burst--; o.cooldown = e.burst > 0 ? 0.1 : 0.4;
      }
      return;
    }
    e.supT -= dt;
    if (e.supT > 0 || o.reload > 0) return;
    const t = roofTargets(); if (!t.length) { e.supT = 1; return; }
    e.mark = t[Math.floor(Math.random() * t.length)]; e.burst = 2 + Math.floor(Math.random() * 3); e.supT = 6 + Math.random() * 6;
    if (L.t - (L.lastSup ?? -99) > 14) { L.lastSup = L.t; radio(e.q.name, ['Strecha! Kryjem!', 'Varovné nad hlavy!', 'Zlez dole! Strieľam!'][Math.floor(Math.random() * 3)]); }
  }
  function updateSquad(dt, ctx) {
    const pd = Math.hypot(player.pos.x, player.pos.z - 28), gateTime = L.phase !== 'yard' && pd < 8.5 && player.pos.z > 26;
    // cover lines (before the gate): advance in bounds, right pair first
    if (L.phase !== 'yard' && !gateTime) {
      const st = stageFor();
      if (st !== sq.stage) {
        const fwd = st > sq.stage; sq.stage = st; sq.moveT = L.t;
        if (fwd) { radio('SOKOL-4', ['Pohyb! Ideme!', 'Postupujeme!', 'Druhá dvojica, za mnou!'][sq.calls++ % 3]); setTimeout(() => radio('SOKOL-2', 'Kryjem! Choďte!'), 900); }
      }
    }
    if (L.phase === 'approach' && sq.stage === 0 && state.running) {                  // he dawdles at the start: they nudge him
      sq.idle = (sq.idle ?? 0) + dt;
      if (sq.idle > 18 && !sq.nag1) { sq.nag1 = true; radio('SOKOL-5', 'Veliteľ, na tvoj pohyb. Ideme k tým panelom.'); }
      if (sq.idle > 40 && !sq.nag2) { sq.nag2 = true; radio('VELÍN', 'SOKOL, postupujte k bráne. Kým stojíte, hádžu po vás.'); }
    }
    // the yard: a line abreast that moves up when he has moved on (not every step he takes)
    if (L.phase === 'yard' && (!sq.anchor || sq.anchor.distanceTo(player.pos) > 5)) {
      sq.anchor = (sq.anchor ?? V(0, 0, 0)).copy(player.pos); sq.anchorYaw = player.yaw;
    }
    for (const e of L.extras) {
      const { o, ai, q } = e;
      e.stun = Math.max(0, e.stun - dt);
      e.supT ??= 2 + e.i * 1.3; e.burst ??= 0;
      if (o.carry && o.roofGuard > 0.8 && !L.saidShield) { L.saidShield = true; radio(q.name, 'Mám ťa pod štítom, kopaj!'); }
      if (o.carry) o.roofGuard = damp(o.roofGuard ?? 0, gateTime && Math.hypot(o.pos.x - player.pos.x, o.pos.z - player.pos.z) < 1.6 ? 1 : 0, 5, dt);
      o.guard = o.carry ? clamp((o.guard ?? 0) + ((L.phase !== 'yard' && player.pos.z < 44 ? 0.75 : 0) - (o.guard ?? 0)) * Math.min(1, dt * 3), 0, 1.4) : 0;
      const manual = ai.mode === 'hold' || ai.mode === 'goto';
      let holding = false;
      if (!manual) {
        ai.faceAt = null; ai.coverAt = null; ai.mode = 'task'; ai.task ??= V(0, 0, 0); ai.runFrom = L.phase === 'yard' ? 5 : 1.6;
        if (gateTime && o.carry) {                   // the shield goes up over the player's head, right beside him (kept clear of gate jambs)
          const cs = Math.sign(state.shoulder || 1), sx = clamp(player.pos.x - 0.85 * cs, -2.15, 2.15);   // on the side away from the camera, so he never stands in its way
          const tx = Math.abs(sx - player.pos.x) < 0.5 ? clamp(player.pos.x + 0.85 * cs, -2.15, 2.15) : sx;
          const tz = Math.max(player.pos.z + 0.08, 27.95);
          const f = nearestFree(tx, tz, 3); if (f) ai.task.set(f[0], 0, f[1]); ai.faceAt = GATE_AT;
        } else if (gateTime) {
          const sp = gateSpot(e); ai.task.set(sp[0], 0, sp[1]); ai.faceAt = GATE_AT;
        } else if (L.phase !== 'yard') {
          const right = e.i >= 2, wait = !right && L.t - sq.moveT < 2.2 && sq.stage > 0;      // the left pair covers first
          const line = LINES[wait ? sq.stage - 1 : sq.stage], sp = line.spots[e.i];
          ai.task.set(sp[0], 0, sp[1]); ai.faceAt = GATE_AT;
          holding = Math.hypot(o.pos.x - sp[0], o.pos.z - sp[1]) < 0.8;
        } else {
          if (!e.target || e.target.pacified || e.target.state === 'run' || (e.hold = (e.hold || 0) + dt) > 9) {
            e.hold = 0;
            e.target = crowd.filter((m) => !m.pacified && !m.perch && m.state !== 'run' && !L.extras.some((x) => x !== e && x.target === m) && Math.hypot(m.pos.x - sq.anchor.x, m.pos.z - sq.anchor.z) < 20)
              .sort((a, b) => a.pos.distanceToSquared(o.pos) - b.pos.distanceToSquared(o.pos))[0] ?? null;
          }
          if (e.target) {
            const m = e.target, dx = o.pos.x - m.pos.x, dz = o.pos.z - m.pos.z, d = Math.hypot(dx, dz) || 1, keep = o.carry ? 2.4 : 4.6;
            if (d > keep + 1.4 || !lineFree(o.pos.x, o.pos.z, m.pos.x, m.pos.z)) { const f = nearestFree(m.pos.x + dx / d * keep, m.pos.z + dz / d * keep, 4); if (f) ai.task.set(f[0], 0, f[1]); } else ai.task.copy(o.pos);
            ai.faceAt = m.pos;
            e.cover = d < keep + 3.5 && lineFree(o.pos.x, o.pos.z, m.pos.x, m.pos.z);
            if (e.cover && !o.carry) ai.coverAt = m.chest(e.chestV ??= V(0, 0, 0));
            if (e.cover) m.debugThreat = o.pos; else if (m.debugThreat === o.pos) m.debugThreat = null;
          } else {                                    // abreast of the player, a few metres to either side, a little ahead
            const y = sq.anchorYaw, fx = Math.sin(y), fz = Math.cos(y), lat = [-2.6, -5.2, 2.6, 5.2][e.i], fw = [0.6, -0.8, 0.6, -0.8][e.i];
            const f = nearestFree(sq.anchor.x + fz * lat + fx * fw, sq.anchor.z - fx * lat + fz * fw, 4);
            if (f) ai.task.set(f[0], 0, f[1]);
            ai.faceAt = _v.set(sq.anchor.x + fx * 20, 0, sq.anchor.z + fz * 20).clone();
          }
        }
        if (!e.target || L.phase !== 'yard') for (const m of crowd) if (m.debugThreat === o.pos && m !== e.target) m.debugThreat = null;
      }
      // standing in cover: warning bursts over the roof
      if (holding && !o.carry && e.stun <= 0) {
        suppress(e, dt, ctx.now);
        if (e.burst <= 0) {                 // in between: rifle up, watching a man on the roof or the gate, switching now and then
          if (!e.watchT || (e.watchT -= dt) <= 0) { e.watchT = 2.5 + Math.random() * 3; const t = roofTargets(); e.watchM = Math.random() < 0.65 && t.length ? t[Math.floor(Math.random() * t.length)] : null; }
          e.watch ??= V(0, 0, 0);
          if (e.watchM?.perch) e.watchM.chest(e.watch); else e.watch.set(0.4, 1.4, 26);
          ai.coverAt = e.watch;
        }
      } else e.burst = 0;
      const gs = gateSpot(e), there = gateTime && ai.mode === 'task' && atGate(o.pos) && e.stun <= 0 && Math.hypot(o.pos.x - gs[0], o.pos.z - gs[1]) < 0.9;
      e.working = there && !o.carry;
      if (e.working && L.phase === 'breach' && o.vel.lengthSq() < 0.3 && sq.volley) e.kickIn = e.i * 0.06 + Math.random() * 0.06;   // kicking together, on the count
      if (e.kickIn !== undefined && (e.kickIn -= dt) <= 0) { e.kickIn = undefined; if (e.working) o.kick(() => blow(5.6, o.pos), Math.PI, undefined, undefined, face(o.pos.x)); }
      shove(e, dt);
      e.state = e.stun > 0 ? 'Dostal kameňom' : e.working ? 'Vyráža bránu' : e.burst > 0 ? 'Varovná paľba' : o.carry && L.phase === 'breach' && gateTime ? 'Kryje štítom' : e.cover && L.phase === 'yard' ? 'Pacifikuje' : manual ? ai.status : Math.hypot(o.vel.x, o.vel.z) > 1.5 ? 'Presun' : L.phase === 'yard' ? 'Kryje sektor' : 'V kryte';
      if (e.i > 0) ai.update(dt, ctx.now, { ...ctx.ai, playerFiring: false });         // (SOKOL-2 is updated by main.js)
    }
    // at the gate the three kick together on a count, a heave every two seconds or so, and the count is called out
    sq.volley = false;
    if (L.phase === 'breach' && gateTime && L.extras.filter((e) => e.working).length >= 2) {
      sq.beat = (sq.beat ?? 1.2) - dt;
      if (sq.beat <= 0) {
        sq.beat = 2.1 + Math.random() * 0.5; sq.volley = true; L.volleyT = L.t;
        if (L.t - (L.lastCount ?? -99) > 9) { L.lastCount = L.t; radio('SOKOL-3', ['Raz, dva… teraz!', 'Spolu! Teraz!', 'Ešte raz! Teraz!', 'Do toho! Teraz!'][sq.counts = ((sq.counts ?? -1) + 1) % 4]); }
      }
    }
    // nobody stands inside anybody else
    for (let i = 0; i < L.extras.length; i++) {
      const a = L.extras[i].o.pos;
      for (const b of [...L.extras.slice(i + 1).map((x) => x.o.pos), player.pos]) {
        const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
        if (d < 0.66 && d > 1e-4) { const k = (0.66 - d) / d * (b === player.pos ? 1 : 0.5); a.x += dx * k; a.z += dz * k; if (b !== player.pos) { b.x -= dx * k; b.z -= dz * k; } }
      }
      for (const m of crowd) m.pushOut(a);
    }
  }
  const GATE_AT = V(0, 0, 24);
  // where each of them kicks from: an arm's length off the barred leaf (heel on the bars, not through them), or in the
  // open half against the pile; once the leaf is down, all of them in the opening against the pile
  // what the boot lands on: the barred leaf, or the pile behind the open half and once the leaf is down
  const face = (x) => ({ x, z: L.hp > 50 && x < 0.1 ? 27.64 : 26.85, nx: 0, nz: 1 });
  function gateSpot(e) {
    const x = e.q.spot[0];
    if (L.hp > 50) return x < 0 ? [x, 28.66] : [1.1, 27.88];
    return [[-1.15, 0.05, 1.2][Math.min(e.i, 2)], 27.88];
  }
  function shove(e, dt) {      // a man hit by a stone staggers back, once: the push lasts a quarter of a second and he comes up again (added every frame of the daze, it bent him back 30° for seconds)
    const o = e.o; o.visual.position.z = 0; if (o.carry) o.swing = 0;
    if (e.stagger > 0) { e.stagger -= dt; o.leanAcc = (o.leanAcc ?? 0) - 1.4 * dt; }
  }


  L.start = () => {
    state.camYaw = player.yaw - Math.PI; state.camPitch = -0.08;
    radio('VELÍN', 'SOKOL, zabarikádovali sa v bráne bloku C. Je ich asi tridsať, niektorí sú na streche.');
    setTimeout(() => radio('SOKOL-5', 'Idem so štítom vpredu. Postupujeme od krytu ku krytu, na tvoj pohyb.'), 2800);
    setTimeout(() => radio('SOKOL-2', 'Tí na streche zaľahnú, keď na nich namieriš alebo vystrelíš nad nich.'), 7000);
  };
  L.key = (code) => {
    if (code === 'KeyT') {
      if (L.gas <= 0 || L.out > 0) {
        sfx.dry();
        if (L.gas <= 0 && L.out <= 0 && L.t - (L.lastNoGas ?? -99) > 6) { L.lastNoGas = L.t; radio('SOKOL-1', 'Nemám granát, počkám na doplnenie.'); }
        return true;
      }
      if (player.kicking() || player.move || player.reload > 0 || (player.throwT !== undefined && player.throwT < 0.95)) return true;          // (one action at a time: never waste a can mid-kick/reload/throw)
      const aim = player.aimPoint.clone(), atIt = Math.abs(aim.x) < 3 && aim.z < 28.4 && player.pos.z > 27 && L.phase !== 'yard', win = windowAt(aim);
      const can = new THREE.Mesh(canGeo, canMat); can.castShadow = false;
      if (!player.toss(can, (hand) => {             // the lob leaves the hand at the top of the swing
        state.punch = Math.max(state.punch || 0, 0.35);
        const from = hand ?? V(player.pos.x, player.pos.y + 1.65, player.pos.z), d = _v.subVectors(aim, from), dist = Math.hypot(d.x, d.z);
        const dir = V(d.x, 0, d.z).normalize();
        // into the gateway it has to go over the pile: thrown at the bars or the barricade it is lobbed over, through the open half
        if (atIt) lobIn(from, aim.x, can);
        else throwCan(from, dir, clamp(dist / 0.95, 3, 13), can, win && lobTo(from, win));
      })) { can.removeFromParent(); return true; }
      L.gas--; L.gasUsed++;
      radio('SOKOL-1', 'Plyn!'); sfx.clack(1.2);
      return true;
    }
    if (code === 'KeyX' && L.phase !== 'yard' && atGate(player.pos)) {
      if (L.out > 0 || player.kicking() || player.move || (player.throwT !== undefined && player.throwT < 0.9)) return true;
      if (L.phase === 'approach') toBreach();
      // the leaf hangs at z 27.6 (the barricade behind it once it is down): step to arm's length of it, square to it
      const together = Math.abs(L.t - (L.volleyT ?? -99)) < 0.65;          // in time with the squad's count: it all lands at once
      const gasWin = (L.gasWindow || 0) > 0;
      const km = player.kick(() => { state.shake = Math.min(1, state.shake + (together || gasWin ? 0.52 : 0.3)); state.punch = gasWin ? 1.15 : 1; state.hitstop = Math.min(0.095, Math.max(state.hitstop || 0, together || gasWin ? 0.085 : 0.06)); blow(together ? 10.5 : 6, player.pos, together); if (together && L.t - (L.lastTogether ?? -99) > 12) { L.lastTogether = L.t; radio('SOKOL-2', 'Tak! Spolu to ide!'); } }, Math.PI, undefined, pileTop(player.pos.x), face(player.pos.x));
      // the step in: to the length of this kick off the bars (or off the pile once the leaf is down)
      if (km) player.kickTo = V(clamp(player.pos.x, -2.2, 2.2), 0, Math.min(player.pos.z, face(player.pos.x).z + km.reach));      // (main.js takes him there)
      return true;
    }
    if (code === 'KeyF' || code === 'KeyG') {
      if (code === 'KeyF') {
        const hold = g.ai.mode !== 'hold' && g.ai.mode !== 'goto';
        for (const e of L.extras) { e.ai.mode = hold ? 'hold' : 'follow'; e.ai.path = null; e.ai.coverAt = null; e.ai.faceAt = null; e.ai.goal.copy(e.o.pos); }
        player.signal?.(hold ? 'halt' : 'move');
        radio('SOKOL-2', hold ? 'Rozumiem, držíme pozíciu.' : 'Rozumiem, pokračujeme.');
      } else {
        const f = nearestFree(player.aimPoint.x, player.aimPoint.z, 10);
        if (f) { for (const e of L.extras) { const s = nearestFree(f[0] + (e.i - 1.5) * 1.2, f[1] + (e.i % 2) * 1.1, 6) ?? f; e.ai.mode = 'goto'; e.ai.goal.set(s[0], 0, s[1]); e.ai.path = null; e.ai.repath = 0; e.ai.coverAt = null; e.ai.faceAt = null; } player.signal?.('move'); radio('SOKOL-2', 'Rozumiem, presúvame sa.'); g.ping(g.ai.goal); }
      }
      return true;
    }
    return false;
  };
  L.prompt = () => {
    if (L.phase === 'yard' || !atGate(player.pos)) return null;
    const gasWin = (L.gasWindow || 0) > 0;
    if (L.t - (L.volleyT ?? -99) < 0.65) return gasWin ? 'X — TERAZ! Plyn zabral, spolu s nimi!' : 'X — TERAZ! spolu s nimi!';
    if (gasWin) return 'X — TERAZ! Plyn zabral, rozbi barikádu!';
    const working = L.extras.filter((e) => e.working).length;
    if (L.phase === 'breach' && working >= 2 && (sq.beat ?? 9) < 0.65) return 'X — priprav sa na povel…';
    if (holders() > 3) return 'X kopnúť · držia to zvnútra, vyžeň ich (T plyn)';
    return L.hp > 50 ? 'X kopnúť do mreže' : 'X rozbíjať barikádu';
  };
  // into the gateway a can has to go over the pile: through (x, 2.25 m, over the back of the pile), under the arch, down among the men
  function lobIn(from, x, can) {
    const dz = from.z - 25.2, f = clamp((from.z - 27.6) / dz, 0.05, 0.9);
    // aimed so that it passes the gate line inside the opening (|x| < 1.1), wherever along the gate it is thrown from
    const tx = clamp(clamp(x, 0.5, 1.4), from.x + (-1.1 - from.x) / f, from.x + (1.1 - from.x) / f), dx = tx - from.x, u = clamp(dz / 0.62, 5, 20), t = dz / u;
    throwCan(from, V(dx / t, 0, -u), 1, can); const c = cans[cans.length - 1]; c.v.y = (2.25 - from.y + 4.9 * t * t) / t; c.stop = 22.9;
  }
  // when they hold it long enough and nobody gasses them, one of the squad does
  function squadGas() {
    if (L.phase !== 'breach' || holders() < 5 || cans.length || L.t - (L.lastBlow ?? -99) > 3 || L.t - (L.breachT ?? L.t) < 16 || L.t - (L.squadGas ?? -99) < 28) return;
    const e = L.extras.filter((x) => x.working).sort((a, b) => b.o.pos.x - a.o.pos.x)[0];      // the one in front of the open half
    if (!e) return;
    L.squadGas = L.t; radio(e.q.name, 'Držia to! Hádžem plyn!');
    const can = new THREE.Mesh(canGeo, canMat); can.castShadow = false;
    e.o.toss(can, (hand) => lobIn(hand ?? V(e.o.pos.x, 1.8, e.o.pos.z), 0.9, can));
  }
  function toBreach() { if (L.phase === 'approach') { L.phase = 'breach'; L.breachT = L.t; done('approach'); radio('SOKOL-3', 'Sme pri bráne! Poďme, všetci naraz!'); } }

  L.update = (dt, now, aiCtx) => {
    dt = Math.min(dt, 0.05);
    L.t += dt; L.sinceHit += dt;
    L.gasWindow = Math.max(0, (L.gasWindow || 0) - dt);
    L.still = Math.hypot(player.vel.x, player.vel.z) < 0.4 && !underShield(player.pos) ? (L.still ?? 0) + dt : 0; if (L.out > 0) comeRound(dt);
    const regDelay = isHard() ? 4.2 : 3.5;
    if (L.sinceHit > regDelay && L.out <= 0) {
      const ramp = clamp((L.sinceHit - regDelay) / 1.5, 0, 1);
      const rate = (isHard() ? 8 : 11) * (underShield(player.pos) ? 1.25 : 1);
      L.health = Math.min(100, L.health + dt * rate * ramp);
    }
    const playerGassed = inGas(player.pos);
    state.gasExposure = damp(state.gasExposure || 0, playerGassed ? 1 : 0, playerGassed ? 4 : 2.2, dt);
    if (playerGassed && L.health > 12) { L.health = Math.max(12, L.health - dt * 7); L.sinceHit = Math.max(1, L.sinceHit - dt); if (Math.random() < dt * 0.8) sfx.cough(player.pos); state.camYaw += Math.sin(L.t * 13) * 0.14 * dt; L.flash = Math.max(L.flash || 0, 0.25); }
    if (L.phase !== 'yard') { L.gasT += dt; if (L.gas < 4 && L.gasT > 26) { L.gasT = 0; L.gas++; } if (L.gas >= 4) L.gasT = 0; }
    if (L.phase === 'approach' && player.pos.z < 32.5 && Math.abs(player.pos.x) < 7) toBreach();
    if (L.phase === 'breach') {
      const h = holders();                               // left alone, they shove it back together — but not what was already pulled out
      const floor = 100 * (1 - (L.pulled || 0) / pile.length);
      if (L.t - (L.lastBlow ?? 0) > 1.2) L.hp = Math.min(floor, L.hp + h * 0.4 * dt);
      if (h > 4 && !L.tip && L.t - (L.lastBlow ?? 1e9) < 1 && (L.kicks += dt) > 5) { L.tip = 1; radio('SOKOL-4', 'Držia to zvnútra! Hoď tam plyn!'); }
      if (!L.tip2 && L.hp > 60 && L.t - (L.breachT ?? L.t) > 22 && L.gas > 0) { L.tip2 = 1; radio('SOKOL-2', 'Stlač T a hoď im slzný granát za barikádu, inak ju nepustia!'); }
    }
    updateSquad(dt, { now, ai: aiCtx }); squadGas();
    updateInmates(dt);
    if (L.phase === 'yard') {
      if (player.pos.z < 16.5) done('enter');
      const needNow = crowd.length ? Math.min(NEED, Math.max(1, crowd.length - 4)) : NEED;
      $('#oPac').textContent = `${Math.min(L.pac, needNow)}/${needNow}`;
      if (L.pac >= needNow && !L.won && allSafe()) {
        L.won = true; done('enter'); done('pacify');
        try {
          const prog = JSON.parse(localStorage.getItem('leopoldov_progress') || '{}');
          localStorage.setItem('leopoldov_progress', JSON.stringify({ ...prog, gate: true }));
        } catch { /* private mode */ }
        for (const m of crowd) if (!m.pacified) { m.p.profile = 'surrender'; m.path = null; m.threatFrom.copy(player.pos); m.debugThreat = player.pos; m.goDown(); }
        const bt = Math.round(L.breachDoneT ?? L.t), mm = Math.floor(bt / 60), ss = String(bt % 60).padStart(2, '0');
        const verdict = L.tileHits === 0 && bt <= 95 ? 'Bleskové prelomenie'
          : L.tileHits <= 2 && bt <= 165 ? 'Koordinovaný zásah'
          : 'Tvrdé dobýjanie';
        $('#banner').innerHTML = `<b>Brána je vaša</b><span>Cesta na nádvorie je voľná · Ďalej kanálom ku kotolni</span><em class="geval">Hodnotenie: ${verdict}</em><em class="gstats">Prelomenie ${mm}:${ss} · Plyn ${L.gasUsed}× · Zásahy škridlou ${L.tileHits}</em><a class="next-btn" href="./?level=kotolna">Pokračovať: Kotolňa →</a>`;
        radio('VELÍN', 'Brána je naša. Dobrá práca, SOKOL.');
        setTimeout(() => radio('VELÍN', 'Vzbúrenci držia kotolňu. SOKOL-1, choďte kanálom, ktorý ste dopoludnia preskúmali, a vyjdite im za chrbtom.'), 3400);
        setTimeout(() => { $('#banner').hidden = false; if (document.pointerLockElement) document.exitPointerLock?.(); }, 1800);
      }
    }
    const tens = L.won ? 0.15 : L.phase === 'breach' ? 0.85 : L.phase === 'yard' ? clamp(0.7 - L.pac / NEED * 0.45, 0.2, 0.7) : 0.55;
    setTension(tens);
    hudTick(dt);
  };
  const _shOrd = [];
  L.late = (dt) => {
    _shOrd.length = 0;
    for (const e of L.extras) {
      e._d = e.o.pos.distanceTo(camera.position);
      officerDetail(e.o, Math.max(e._d, 5.5));
      if (e.o.root.visible) _shOrd.push(e);
      if (e.i > 0) { e.o.animate(dt); e.o.pose(dt); e.o.tickWeapon(dt); }
    }
    if (_shOrd.length > 2) _shOrd.sort((a, b) => a._d - b._d);
    const s0 = _shOrd[0], s1 = _shOrd[1];
    for (const e of L.extras) e.o.setShadow(e === s0 || e === s1);
  };
  // the fortress is a thousand separate sashes, grilles and doors; from the gate most of them are behind walls, and so is the yard
  const partC = g.dyn.parts.map((p) => ({ p, c: p.ctr.clone().applyMatrix4(p.root.matrixWorld) }));
  let cullT = 0;
  function cull(dt) {
    cullT -= dt; if (cullT > 0) return; cullT = 0.25;
    const P = player.pos, out = P.z > 27.9, top = state.mode === 'top' || state.blend > 0.01;
    for (const { p, c } of partC) p.root.visible = out && !top ? c.z > 17 && (c.z > 25 || Math.abs(c.x) < 4) && Math.hypot(c.x - P.x, c.z - P.z) < 60 : Math.hypot(c.x - P.x, c.z - P.z) < 38;
    const roofOn = L.roofMesh ? L.roofMesh.layers.test(camera.layers) : true;
    for (const m of crowd) m.root.visible = m.perch ? roofOn : !out || top || m.pos.z > 16 || Math.abs(m.pos.x) < 2.5 + (16 - m.pos.z) * 0.35;
  }
  function updateBits(dt) {
    for (const q of bits) {
      if (q.v === null) continue;
      q.v.y -= 9.8 * dt; q.b.position.addScaledVector(q.v, dt); q.b.rotation.x += dt * 8;
      const gy = groundHeightAt(q.b.position.x, q.b.position.z, q.b.position.y + 0.3) + 0.01;
      if (q.b.position.y < gy) { q.b.position.y = gy; q.b.rotation.x = 0; q.v = null; }
    }
  }
  // a mate who walks into the lens is not drawn (as in any shooter): no helmet or shield filling the screen
  const _cam = V(0, 0, 0), _chest = V(0, 0, 0);
  function lensClear() {
    _cam.copy(camera.position);
    for (const e of L.extras) {
      const o = e.o; _chest.copy(o.pos); _chest.y += 1.2;
      const d = Math.min(_chest.distanceTo(_cam), _chest.setY(o.pos.y + 1.65).distanceTo(_cam), _chest.setY(o.pos.y + 0.6).distanceTo(_cam));
      // and while the player kicks, nobody standing in the line between the camera and him (the kick is what you watch)
      let blocks = false;
      if (player.kicking()) {
        const px = player.pos.x - _cam.x, py = player.pos.y + 1.0 - _cam.y, pz = player.pos.z - _cam.z, L2 = px * px + py * py + pz * pz;
        const ox = o.pos.x - _cam.x, oy = o.pos.y + 1.0 - _cam.y, oz = o.pos.z - _cam.z, t = (ox * px + oy * py + oz * pz) / L2;
        if (t > 0 && t < 0.92) blocks = Math.hypot(ox - px * t, oy - py * t, oz - pz * t) < (o.carry ? 0.6 : 0.42);
      }
      const show = (d > (o.carry ? 0.95 : 0.7) && !blocks) || state.mode === 'top';
      if (o.root.visible !== show) { o.root.visible = show; o.rifle.visible = show; if (o.shield) o.shield.visible = show; if (o.baton) o.baton.visible = show; }
    }
  }
  L.ambient = (dt) => { cull(dt); updateBits(dt); updateDropCues(dt); lensClear(); updateCans(dt); updatePile(dt); lampT += dt; lamp.rotation.z = Math.sin(lampT * 1.9) * 0.09; lamp.rotation.x = Math.sin(lampT * 1.3) * 0.06; glow.position.set(0.55 + lamp.rotation.z * 0.5, 2.6, 24.0); glow.intensity = 9 * (Math.sin(lampT * 3.1) * Math.sin(lampT * 13) > 0.82 ? 0.35 : 1); hung(dt); };
  L.idle = (dt) => { for (const m of crowd) if (!m.sieged) adopt(m); updateInmates(dt); for (const e of L.extras) if (e.i > 0) { const o = e.o; o.aimPoint.set(o.pos.x + Math.sin(o.yaw) * 10, 1.3, o.pos.z + Math.cos(o.yaw) * 10); o.aimDir.set(Math.sin(o.yaw), 0, Math.cos(o.yaw)); } L.late(dt); };
  const el = { br: $('#sgBr'), label: $('#sgLabel'), pct: $('#sgPct'), bar: $('#sgBar'), hp: $('#sgHp'), hpBar: $('#sgHp u'), gas: $('#sgGas'), cov: $('#sgCov'), eff: $('#sgEff'), hurt: $('#hurt'), oB: $('#oBreach') };
  const mk = { el: $('#objMark'), label: $('#objMark span'), dist: $('#objMark b'), p: V(0, 0, 0) };
  function marker() {
    let label = null;
    if (L.phase !== 'yard') { mk.p.set(0.3, 1.6, 28.4); label = L.phase === 'breach' && atGate(player.pos) ? null : 'Brána'; }
    else if (!L.done.has('enter')) { mk.p.set(0, 1.4, 14); label = 'Nádvorie'; }
    else if (!L.won) {
      const m = crowd.filter((q) => !q.pacified && !q.perch && q.state !== 'run').sort((a, b) => a.pos.distanceToSquared(player.pos) - b.pos.distanceToSquared(player.pos))[0];
      if (m && m.pos.distanceTo(player.pos) > 9) { mk.p.set(m.pos.x, 2.1, m.pos.z); label = 'Väzeň'; }
    }
    const v = _v.copy(mk.p).project(camera), show = label && Math.hypot(mk.p.x - player.pos.x, mk.p.z - player.pos.z) > 6 && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 && state.running;
    mk.el.style.opacity = show ? 1 : 0;
    if (!show) return;
    mk.el.style.transform = `translate(calc(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(0)}px - 50%), ${((-v.y * 0.5 + 0.5) * innerHeight - 30).toFixed(0)}px)`;
    mk.label.textContent = label; mk.dist.textContent = Math.round(Math.hypot(mk.p.x - player.pos.x, mk.p.z - player.pos.z)) + ' m';
  }
  function hudTick(dt) {
    marker();
    L.flash = damp(L.flash || 0, 0, 3.2, dt); if (L.flash < 0.005) L.flash = 0;
    el.hurt.style.opacity = clamp(L.flash * 0.8 + (1 - L.health / 100) * 0.55, 0, 1).toFixed(2);
    L.barFlash = Math.max(0, (L.barFlash || 0) - dt);
    el.br.classList.toggle('hit', L.barFlash > 0 && !L.barSync);
    el.br.classList.toggle('sync', L.barFlash > 0 && !!L.barSync);
    el.hpBar.style.width = Math.max(0, L.health).toFixed(0) + '%'; el.hp.classList.toggle('low', L.health < 35);
    el.gas.textContent = `Plyn [T] ${L.gas}`;
    const shielded = underShield(player.pos), gasOn = cans.some((c) => c.lit && c.r > 0.5), gasWin = (L.gasWindow || 0) > 0 && L.phase !== 'yard';
    el.cov.textContent = shielded ? 'Pod štítom' : ''; el.cov.className = shielded ? 'on' : '';
    el.eff.textContent = gasWin ? `Okno po plyne · ${Math.ceil(L.gasWindow)} s` : (gasOn ? 'Plyn pôsobí' : ''); el.eff.className = (gasWin || gasOn) ? 'gas' : '';
    if (L.phase === 'yard') { el.br.classList.remove('held'); el.label.textContent = 'Väzni pri zemi'; el.pct.textContent = `${L.pac} / ${TOTAL}`; el.bar.style.width = L.pac / TOTAL * 100 + '%'; } else {
      const h = holders(); el.br.classList.toggle('held', h > 3); el.label.textContent = h > 3 ? `Barikáda · drží ju ${h} (T plyn)` : `Barikáda · drží ju ${h}`; el.pct.textContent = Math.ceil(L.hp) + ' %'; el.bar.style.width = L.hp + '%'; }
    L.extras.forEach((e, i) => { status[i].textContent = e.state ?? e.ai.status; });
  }
  L.debug = { pileTop, holders, blow, breach, pile, POSTS, cans, inGas, lobIn };
  return L;
}

// no straw or fields in this level (trees and weeds are gone everywhere, see setupPrison)
function stripGreenery() {
  scene.traverse((o) => { if (o.isMesh && /^ENV_(dstraw|fcrop|fplow|fstub|ftrack)$/.test(o.name)) o.visible = false; });
}

function shadows(g) { g.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } }); }

/* a bedsheet over the arch */
export function banner(parent = scene, at = V(0, 4.35, 28.34)) {
  const t = canvasTex(1024, 200, (x, w, h) => {
    x.fillStyle = '#cdc9bd'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(90,80,58,${Math.random() * 0.08})`; x.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 40, 1 + Math.random() * 14); }
    for (const fx_ of [w / 4, w / 2, w * 3 / 4]) {      // fold creases
      const g = x.createLinearGradient(fx_ - 7, 0, fx_ + 7, 0); g.addColorStop(0, 'rgba(60,55,45,0)'); g.addColorStop(0.45, 'rgba(60,55,45,.15)'); g.addColorStop(0.55, 'rgba(255,252,240,.1)'); g.addColorStop(1, 'rgba(255,252,240,0)');
      x.fillStyle = g; x.fillRect(fx_ - 7, 0, 14, h);
    }
    // the sheet's edge: a stitched hem, rolled and grubby, gathered where the cords are tied to its corners
    x.strokeStyle = 'rgba(60,54,42,.55)'; x.lineWidth = 7; x.strokeRect(2, 2, w - 4, h - 4);
    x.strokeStyle = 'rgba(70,64,52,.5)'; x.lineWidth = 2; x.setLineDash([9, 6]); x.strokeRect(15, 15, w - 30, h - 30); x.setLineDash([]);
    for (const cx of [0, w]) for (let i = 0; i < 9; i++) { x.strokeStyle = `rgba(50,45,36,${0.1 + Math.random() * 0.22})`; x.lineWidth = 2 + Math.random() * 5; x.beginPath(); x.moveTo(cx, 6); x.lineTo(cx + (cx ? -1 : 1) * (60 + Math.random() * 170), 20 + i * 22 + Math.random() * 14); x.stroke(); }
    paintSlogan(x, w, h, ['NEPUSTÍME VÁS'], Math.random, { color: '#8a1712', fill: 0.84, maxSize: 150 });   // daubed in red by hand, like the others
  });
  const geo = new THREE.PlaneGeometry(4.6, 0.9, 30, 6), P = geo.attributes.position, base = P.array.slice();
  const m = new THREE.Mesh(geo, std('#f4f1e8', 0.95, 0, { map: t, side: THREE.DoubleSide })); m.position.copy(at); m.castShadow = false; m.receiveShadow = true; m.userData.noAO = true; m.layers.set(2); parent.add(m);
  // cords from the corners up to the entablature, and the sheet's soft shadow on the wall behind it
  const cord = std('#6d6553', 1);
  for (const s of [-1, 1]) {
    const a = V(at.x + s * 2.28, at.y + 0.42, at.z), b = V(at.x + s * 2.62, at.y + 0.72, at.z - 0.06), c = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, a.distanceTo(b), 5), cord);
    c.position.lerpVectors(a, b, 0.5); c.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); c.layers.set(2); parent.add(c);
  }
  const shade = canvasTex(128, 32, (x, w, h) => { x.filter = 'blur(3px)'; x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(6, 5, w - 12, h - 10); });
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(4.86, 1.12), new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  sh.position.set(at.x + 0.05, at.y - 0.14, at.z - 0.325); sh.layers.set(2); sh.userData.noAO = true; sh.renderOrder = 1; parent.add(sh);
  let time = 0;
  return (dt) => {
    time += dt;
    for (let i = 0; i < P.count; i++) { const x = base[i * 3], y = base[i * 3 + 1], hang = (0.45 - y) / 0.9; P.setZ(i, hang * (0.03 + 0.05 * Math.sin(time * 1.6 + x * 2.2) + 0.02 * Math.sin(time * 3.7 + x * 5))); P.setY(i, y - 0.1 * (1 - (x / 2.3) ** 2)); }
    P.needsUpdate = true; geo.computeVertexNormals();
  };
}
