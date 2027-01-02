// Leopoldovská vzbura — the block the unit storms (level Vpád). Four storeys, twelve bays of three metres, a corridor down
// the middle, a staircase at either end; built here from a plan: walls with their openings, slabs, flights, windows with
// bars, the facade and the roof, then the furniture (models/vpad/props.glb, blender/vpad_props.py), doors and barricades.
// Every solid piece goes into the picture, into the colliders and into the light bake from one and the same box.
import { THREE, scene, camera, canvasTex } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addCollider, bulletTargets, stopsBullets, fastRays, camBlockers, refreshNav, spaceFree, groundHeightAt } from './world.js';
import { glassPanes } from './panes.js';
import { addPart, breakPart, setPartOpen } from './doors.js';
import { patchSurface } from './surface.js';
import { flakes, puff } from './fx.js';
import { sfx } from './audio.js';
import { FY, STOREY } from './vpad_light.js';
import { dress } from './vpad_dress.js';
import { dressRooms } from './vpad_rooms.js';
import { yard } from './vpad_yard.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let seed = 28031990;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), rr = (a, b) => a + rnd() * (b - a), pick = (a) => a[Math.floor(rnd() * a.length)];
export const H = 3.25, BX = (k) => -13 + 3 * k, W = 23, ZS = -78, ZN = -92, ZC0 = -86.5, ZC1 = -84;          // clear height, bays, facades, corridor walls
export const B = { solids: [], rooms: [], doors: [], barricades: [], lamps: [], storeys: [], low: [], props: null, windows: [], exterior: new THREE.Group() };

/* ───────────── Materials: the prison's own plaster, paint and concrete ───────────── */
const M = {};
function materials() {
  const src = new Map(); scene.traverse((o) => { if (o.isMesh && o.material?.name && !src.has(o.material.name)) src.set(o.material.name, o.material); });
  const make = (key, name, cls, o = {}) => {
    const s = src.get(name) ?? {}, m = new THREE.MeshStandardMaterial({ name: 'vp_' + key, map: s.map ?? null, normalMap: s.normalMap ?? null, roughnessMap: s.roughnessMap ?? null, roughness: 0.95, color: '#ffffff', ...o });
    if (m.normalMap) m.normalScale.setScalar(o.bump ?? 1.2);
    if (cls) patchSurface(m, cls); m.userData.uv = o.uv ?? 2.5; delete m.bump; return (M[key] = m);
  };
  const plain = (o) => { const { uv, bump, ...r } = o; return r; };
  const mk = (key, name, cls, o = {}) => { const m = make(key, name, cls, plain(o)); m.userData.uv = o.uv ?? 2.5; if (m.normalMap) m.normalScale.setScalar(o.bump ?? 1.2); };
  mk('dado', 'Interior_Paint', 'interior', { color: '#d9d6cb' });          // corridors: lime above, oil paint below
  mk('dado2', 'Hall_Paint', 'interior', { color: '#c7cbc4' });
  mk('dorm', 'Interior_Paint', 'interior', { color: '#d8c9b4' });
  mk('cell', 'Interior_Paint', 'interior', { color: '#b9c4b4' });
  mk('olive', 'Plaster_W', 'interior', { color: '#a8a27c', bump: 1.5 });       // the common room of the footage: bare grey-green plaster
  mk('lime', 'Plaster_W', 'interior', { color: '#d3cfc2' });
  mk('burnt', 'Plaster_W', 'interior', { color: '#4a443d', bump: 1.8 });
  mk('soot', 'Burnt', null, { color: '#8a8682', uv: 2 });
  mk('ceil', 'Plaster_W', 'interior', { color: '#c9c6bc' });
  mk('terr', 'Terrazzo', 'interior', { color: '#cfcabd', roughness: 0.5, uv: 2 });
  mk('conc', 'Concrete', 'interior', { color: '#a9a79f', uv: 3 });
  mk('fwood', 'Wood', 'interior', { color: '#c4ab8e', roughness: 0.75, uv: 1.6 });
  mk('wood', 'Wood', 'interior', { color: '#c9b595', uv: 1.1 });
  mk('facade', 'Plaster_W', 'walls', { color: '#e2d3ae', bump: 1.9 });
  mk('trim', 'Plaster_Trim', 'walls', { color: '#ffffff' });
  mk('plinth', 'Concrete', 'walls', { color: '#8d8c88', uv: 3 });
  mk('roof', 'Roof_Tiles', 'roof', { uv: 2.2 });
  mk('frame', '', null, { color: '#3b352c', roughness: 0.75 });
  mk('bars', '', null, { color: '#2a2b2a', roughness: 0.55, metalness: 0.6 });
  mk('steel', '', null, { color: '#5b665b', roughness: 0.55, metalness: 0.2 });
  mk('pipe', '', null, { color: '#c4bfae', roughness: 0.5 }); mk('riser', '', null, { color: '#7d7759', roughness: 0.7 });
  mk('casing', '', null, { color: '#8d8467', roughness: 0.55 });
  mk('brick', 'Brick', 'brick', { uv: 1.3 });
  mk('celldoor', 'Cell_Door', null, { uv: 0 }); mk('irondoor', 'Door_Inner', null, { uv: 0 });
  M.glass = new THREE.MeshStandardMaterial({ name: 'vp_glass', color: '#aebfbd', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
  const tile = canvasTex(256, 256, (x, w) => { x.fillStyle = '#8d8a7f'; x.fillRect(0, 0, w, w); for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const l = 196 + Math.random() * 26; x.fillStyle = `rgb(${l},${l},${l - 12})`; x.fillRect(i * 64 + 1.5, j * 64 + 1.5, 61, 61); } }, 1);
  M.tile = new THREE.MeshStandardMaterial({ name: 'vp_tile', map: tile, roughness: 0.32, color: '#cfcdc2' }); patchSurface(M.tile, 'interior'); M.tile.userData.uv = 0.6;
  // linoleum: brown-red squares, scuffed
  const lino = canvasTex(512, 512, (x, w) => {
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const k = (i + j) % 2; x.fillStyle = k ? '#6b4a38' : '#7d6a4f'; x.fillRect(i * 128, j * 128, 128, 128); }
    for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '30,24,20' : '200,190,170'},${Math.random() * 0.12})`; const a = Math.random() * w, b = Math.random() * w; x.fillRect(a, b, 1 + Math.random() * 26, 1 + Math.random() * 2); }
  }, 1);
  M.lino = new THREE.MeshStandardMaterial({ name: 'vp_lino', map: lino, roughness: 0.55, color: '#c2bcb0' }); patchSurface(M.lino, 'interior'); M.lino.userData.uv = 1.6;
  // the painted wooden leaf: two sunken panels, cream gloss gone yellow, chipped to the wood at the edges and round the handle
  const leaf = canvasTex(256, 512, (x, w, h) => {
    x.fillStyle = '#b9ad8a'; x.fillRect(0, 0, w, h);
    for (const [a, b, c, d] of [[34, 40, 188, 190], [34, 270, 188, 200]]) { x.fillStyle = '#a89c79'; x.fillRect(a, b, c, d); x.strokeStyle = 'rgba(50,40,25,.55)'; x.lineWidth = 4; x.strokeRect(a, b, c, d); x.strokeStyle = 'rgba(255,250,225,.35)'; x.lineWidth = 2; x.strokeRect(a + 5, b + 5, c - 10, d - 10); }
    // long scuffs, and flakes gone only along the edges and round the handle
    for (let i = 0; i < 420; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '70,58,40' : '225,215,185'},${Math.random() * 0.16})`; x.fillRect(Math.random() * w, Math.random() * h, 1, 4 + Math.random() * 60); }
    for (let i = 0; i < 150; i++) { const k = Math.random(), a = k < 0.4 ? Math.random() ** 3 * 16 : k < 0.8 ? w - Math.random() ** 3 * 16 : w - 24 + (Math.random() - 0.5) * 30, b = k < 0.8 ? Math.random() * h : h * 0.5 + (Math.random() - 0.5) * 60; x.fillStyle = `rgba(66,48,32,${0.35 + Math.random() * 0.4})`; x.beginPath(); x.moveTo(a, b); for (let q = 0; q < 5; q++) x.lineTo(a + (Math.random() - 0.5) * 7, b + (Math.random() - 0.5) * 16); x.fill(); }
    const g = x.createLinearGradient(0, h - 130, 0, h); g.addColorStop(0, 'rgba(40,34,26,0)'); g.addColorStop(1, 'rgba(40,34,26,.6)'); x.fillStyle = g; x.fillRect(0, h - 130, w, 130);
  });
  M.leaf = new THREE.MeshStandardMaterial({ name: 'vp_leaf', map: leaf, roughness: 0.5 });
  for (const m of Object.values(M)) for (const t of ['map', 'normalMap', 'roughnessMap']) if (m[t]) m[t].anisotropy = 4;
}

/* ───────────── Quads and boxes, merged per storey and material ───────────── */
const geo = [];                          // storey 0…3, 4 = outside
for (let i = 0; i < 5; i++) geo.push(new Map());
let S = 0;
function quad(mat, p, n, uv) {            // p: 4 corners counter-clockwise seen from n
  let g = geo[S].get(mat); if (!g) geo[S].set(mat, (g = { p: [], n: [], u: [] }));
  for (const i of [0, 1, 2, 0, 2, 3]) { g.p.push(...p[i]); g.n.push(...n); g.u.push(...uv[i]); }
}
const uvs = (mat, a, b, c, d) => { const k = M[mat].userData.uv || 1; return [[a / k, c / k], [b / k, c / k], [b / k, d / k], [a / k, d / k]]; };
const DADO = new Set(['dado', 'dado2', 'dorm', 'cell']);
/** a wall face: along the x or the z axis at coordinate c, from a to b, heights y0…y1, facing `dir` (±1) */
function face(mat, axis, c, a, b, y0, y1, dir) {
  if (b - a < 1e-4 || y1 - y0 < 1e-4) return;
  const f = FY(Math.min(S, 3)), U = DADO.has(mat) ? [[a / 3.25, (y0 - f) / H], [b / 3.25, (y0 - f) / H], [b / 3.25, (y1 - f) / H], [a / 3.25, (y1 - f) / H]] : uvs(mat, a, b, y0, y1);
  const P = axis === 'x' ? [[a, y0, c], [b, y0, c], [b, y1, c], [a, y1, c]] : [[c, y0, a], [c, y0, b], [c, y1, b], [c, y1, a]];
  const flip = axis === 'x' ? dir < 0 : dir > 0, n = axis === 'x' ? [0, 0, dir] : [dir, 0, 0];
  if (flip) quad(mat, [P[1], P[0], P[3], P[2]], n, [U[1], U[0], U[3], U[2]]); else quad(mat, P, n, U);
}
function flat(mat, x0, z0, x1, z1, y, up = 1) {
  if (x1 - x0 < 1e-4 || z1 - z0 < 1e-4) return;
  const u = uvs(mat, x0, x1, -z1, -z0), P = [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]];
  if (up > 0) quad(mat, P, [0, 1, 0], u); else quad(mat, [P[3], P[2], P[1], P[0]], [0, -1, 0], [u[3], u[2], u[1], u[0]]);
}
function box(mat, x0, y0, z0, x1, y1, z1, skip = '') {
  if (!skip.includes('s')) face(mat, 'x', z1, x0, x1, y0, y1, 1); if (!skip.includes('n')) face(mat, 'x', z0, x0, x1, y0, y1, -1);
  if (!skip.includes('e')) face(mat, 'z', x1, z0, z1, y0, y1, 1); if (!skip.includes('w')) face(mat, 'z', x0, z0, z1, y0, y1, -1);
  if (!skip.includes('t')) flat(mat, x0, z0, x1, z1, y1, 1); if (!skip.includes('b')) flat(mat, x0, z0, x1, z1, y0, -1);
}
const unit = new THREE.BoxGeometry(2, 2, 2);
/** something solid: collider + (unless `soft`) a target for bullets and the camera + the light bake */
function solid(x0, y0, z0, x1, y1, z1, { a = 0.5, floor = false, soft = false, light = true, surface = 'plaster', thin = false } = {}) {
  const c = V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), h = V((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2);
  let mesh = null;
  if (!soft) { mesh = new THREE.Mesh(unit); mesh.position.copy(c); mesh.scale.copy(h); mesh.updateMatrixWorld(true); mesh.userData.surface = surface; }
  const col = addCollider(c, h, 0, mesh); col.floor = floor;
  if (light) B.solids.push({ x0, y0, z0, x1, y1, z1, a, thin });
  return col;
}

/* ───────────── Walls with openings ───────────── */
/** axis, centre-line c, from a to b, thickness, materials of the −/+ side, openings [{ at, w, y0, y1 }] (heights above the floor) */
function wall(axis, c, a, b, th, mN, mP, ops = [], o = {}) {
  const y = FY(S), t = th / 2, cuts = ops.map((q) => ({ ...q, a: q.at - q.w / 2, b: q.at + q.w / 2 })).sort((p, q) => p.a - q.a), al = o.a ?? 0.5;
  const piece = (u, v, y0, y1) => {
    if (v - u < 1e-3 || y1 - y0 < 1e-3) return;
    if (mN) face(mN, axis, c - t, u, v, y0, y1, -1); if (mP) face(mP, axis, c + t, u, v, y0, y1, 1);
    if (axis === 'x') solid(u, y0, c - t, v, y1, c + t, { a: al }); else solid(c - t, y0, u, c + t, y1, v, { a: al });
  };
  let u = a;
  for (const q of cuts) {
    piece(u, q.a, y, y + H); piece(q.a, q.b, y, y + q.y0); piece(q.a, q.b, y + q.y1, y + H);
    const r = q.rev ?? 'lime', y0 = y + q.y0, y1 = y + q.y1, X = axis === 'x';
    // the reveal: two jambs, the head, and (a window) the sill
    face(r, X ? 'z' : 'x', q.a, c - t, c + t, y0, y1, 1); face(r, X ? 'z' : 'x', q.b, c - t, c + t, y0, y1, -1);
    if (X) { flat(r, q.a, c - t, q.b, c + t, y1, -1); if (q.y0 > 0.01) flat('conc', q.a, c - t, q.b, c + t, y0, 1); } else { flat(r, c - t, q.a, c + t, q.b, y1, -1); }
    u = q.b;
  }
  piece(u, b, y, y + H);
}

/* ───────────── The plan ───────────── */
const D = (x, kind = 'door', o = {}) => ({ x, kind, ...o });
// [side, first bay, last bay, type, doors, name]
const PLAN = [
  [['S', 1, 3, 'guard', [D(-5.5, 'door', { open: 1 })], 'Strážnica'], ['S', 3, 5, 'visit', [D(0.5)], 'Návštevná miestnosť'], ['S', 5, 7, 'hall', [D(5, 'arch', { w: 3.4, h: 2.7 })], 'Vestibul'],
    ['S', 7, 9, 'store', [D(12.5, 'door', { open: 1 })], 'Sklad'], ['S', 9, 11, 'wash', [D(18.5)], 'Umyváreň'],
    ['N', 0, 4, 'canteen', [D(-10.5, 'door', { open: 1 }), D(-2.5, 'arch', { w: 1.6, h: 2.3 })], 'Jedáleň'], ['N', 4, 6, 'kitchen', [D(3.5, 'door', { open: 1 })], 'Výdajňa'], ['N', 6, 8, 'office', [D(9.5)], 'Kancelária'], ['N', 8, 10, 'lockers', [D(12.5)], 'Šatňa'], ['N', 10, 12, 'store', [D(18.5)], 'Práčovňa']],
  [['S', 1, 3, 'dorm', [D(-5.5, 'door', { open: 1 })], 'Izba 11'], ['S', 3, 5, 'office', [D(0.5, 'door', { open: 1 })], 'Vychovávateľ'], ['S', 5, 7, 'burning', [D(5, 'gap', { w: 1.5, h: 2.3 })], 'Horiaca izba'],
    ['S', 7, 10, 'pingpong', [D(9.5, 'barred', { id: 'pp' })], 'Spoločenská miestnosť'], ['S', 10, 11, 'closet', [D(18.5, 'door', { open: 1 })], 'Sklad náradia'],
    ['N', 0, 2, 'dorm', [D(-8.5)], 'Izba 12'], ['N', 2, 4, 'dorm', [D(-2.5, 'door', { open: 1 })], 'Izba 13'], ['N', 4, 7, 'culture', [D(0.5, 'door', { open: 1 })], 'Kultúrna miestnosť'], ['N', 7, 9, 'dorm', [D(12.5)], 'Izba 14'], ['N', 9, 12, 'wash', [D(18.5, 'door', { open: 1 })], 'Umyváreň']],
  [...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((k) => ['S', k, k + 1, 'cell', [D(BX(k) + 1.5, 'cell', { open: [1, 4, 6, 9].includes(k) ? 0 : 1 })], 'Cela ' + (200 + k)]),
    ...[0, 1, 2, 3, 4, 7, 8, 9, 10, 11].map((k) => ['N', k, k + 1, 'cell', [D(BX(k) + 1.5, 'cell', { open: [2, 8].includes(k) ? 0 : 1 })], 'Cela ' + (220 + k)]), ['N', 5, 7, 'wash', [D(5, 'arch', { w: 1.4, h: 2.3 })], 'Umyváreň']],
  [['S', 1, 4, 'dorm', [D(-5.5, 'door', { open: 1 })], 'Izba 31'], ['S', 4, 7, 'dorm', [D(3.5, 'door', { open: 1 })], 'Izba 32'], ['S', 7, 11, 'dorm', [D(12.5)], 'Izba 33'],
    ['N', 0, 3, 'dorm', [D(-8.5)], 'Izba 34'], ['N', 3, 6, 'dorm', [D(0.5, 'door', { open: 1 })], 'Izba 35'], ['N', 6, 8, 'office', [D(6.5)], 'Kaplánka'], ['N', 8, 12, 'last', [D(15.5, 'barred', { id: 'last' })], 'Posledná izba']],
];
const LOOK = {   // wall, floor, ceiling of each kind of room
  guard: ['dado2', 'lino', 'ceil'], visit: ['dorm', 'lino', 'ceil'], hall: ['dado', 'terr', 'ceil'], store: ['lime', 'conc', 'conc'], wash: ['tile', 'terr', 'ceil'], canteen: ['dorm', 'terr', 'ceil'], kitchen: ['tile', 'terr', 'ceil'],
  office: ['dado2', 'fwood', 'ceil'], lockers: ['lime', 'conc', 'ceil'], dorm: ['dorm', 'fwood', 'ceil'], burning: ['burnt', 'soot', 'soot'], pingpong: ['olive', 'fwood', 'olive'], closet: ['lime', 'conc', 'ceil'], culture: ['dado2', 'fwood', 'ceil'], cell: ['cell', 'conc', 'ceil'], last: ['dorm', 'fwood', 'ceil'],
};

function windowAt(axisZ, x, side, burnt = false) {
  const y = FY(S), out = side === 'S' ? 1 : -1, z = axisZ, zo = z + out * 0.25, zf = z + out * 0.10, y0 = y + 0.95, y1 = y + 2.5, w = 0.6;
  // the frame: outer rim, the heavy dark cross of the footage, thinner glazing bars of the casements
  const f = burnt ? 'soot' : 'frame', fr = (a, b, c, d, t = 0.045) => box(f, a, c, zf - t, b, d, zf + t);
  if (!(burnt)) { fr(x - w, x - w + 0.06, y0, y1); fr(x + w - 0.06, x + w, y0, y1); fr(x - w, x + w, y0, y0 + 0.06); fr(x - w, x + w, y1 - 0.06, y1); fr(x - 0.045, x + 0.045, y0, y1, 0.055); fr(x - w, x + w, y0 + 0.98, y0 + 1.07, 0.055); }
  const broken = burnt || rnd() < 0.42;
  if (!broken) face('glass', 'x', zf, x - w, x + w, y0, y1, 1);
  else if (!burnt) face('glass', 'x', zf, x - w, x, y0 + 1.07, y1, 1);
  for (let i = 0; i < 6; i++) { const bx = x - 0.5 + i * 0.2; box('bars', bx - 0.009, y0, z + out * 0.19 - 0.009, bx + 0.009, y1, z + out * 0.19 + 0.009, 'tb'); }
  for (const h of [0.35, 1.2]) box('bars', x - w, y0 + h - 0.012, z + out * 0.19 - 0.006, x + w, y0 + h + 0.012, z + out * 0.19 + 0.006);
  solid(x - w, y0, zf - 0.06, x + w, y1, zf + 0.06, { soft: true, light: false });            // nobody climbs through, shots and light do
  // inside: a concrete ledge; outside: a sill and the white segmental hood
  const zi = z - out * 0.25, ins = [Math.min(zi, zi - out * 0.07), Math.max(zi, zi - out * 0.07)];
  box('conc', x - w - 0.06, y0 - 0.05, ins[0], x + w + 0.06, y0 + 0.005, ins[1]);
  const s0 = S; S = 4;
  const os = [Math.min(zo, zo + out * 0.09), Math.max(zo, zo + out * 0.09)]; box('trim', x - w - 0.12, y0 - 0.09, os[0], x + w + 0.12, y0 - 0.01, os[1]);
  const R = 1.55, yc = y1 + 0.42 - R, n = 9, hood = []; for (let i = 0; i <= n; i++) { const a = -0.62 + 1.24 * i / n; hood.push([Math.sin(a), Math.cos(a)]); }
  for (let i = 0; i < n; i++) {
    const [s1, c1] = hood[i], [s2, c2] = hood[i + 1], r0 = R - 0.27, zz = zo + out * 0.08, q = [[x + s1 * r0, yc + c1 * r0, zz], [x + s2 * r0, yc + c2 * r0, zz], [x + s2 * R, yc + c2 * R, zz], [x + s1 * R, yc + c1 * R, zz]], u = q.map((p) => [p[0] / 2.5, p[1] / 2.5]);
    if (out > 0) quad('trim', q, [0, 0, 1], u); else quad('trim', [q[1], q[0], q[3], q[2]], [0, 0, -1], u);
    const t = [[q[3][0], q[3][1], zz], [q[2][0], q[2][1], zz], [q[2][0], q[2][1], zo], [q[3][0], q[3][1], zo]], k = [[q[1][0], q[1][1], zz], [q[0][0], q[0][1], zz], [q[0][0], q[0][1], zo], [q[1][0], q[1][1], zo]];
    const m = [(s1 + s2) / 2, (c1 + c2) / 2, 0], um = [[0, 0], [0.1, 0], [0.1, 0.05], [0, 0.05]];
    quad('trim', out > 0 ? t : [t[1], t[0], t[3], t[2]], m, um); quad('trim', out > 0 ? k : [k[1], k[0], k[3], k[2]], [-m[0], -m[1], 0], um);
  }
  S = s0;
  B.windows.push({ s: S, x, y: (y0 + y1) / 2, z, side, broken });
}

function storey() {
  const y = FY(S), rooms = PLAN[S].map(([side, a, b, type, doors, name]) => ({ s: S, side, x0: BX(a), x1: BX(b), z0: side === 'S' ? ZC1 : ZN, z1: side === 'S' ? ZS : ZC0, type, doors, name, bays: [a, b] }));
  B.rooms.push(...rooms);
  const door = (side) => rooms.filter((r) => r.side === side).flatMap((r) => r.doors.map((d) => ({ ...d, r })));
  // slab: the ceiling below is drawn room by room, the stairwells stay open
  if (S === 0) solid(-13.25, y - 0.3, -92.25, 23.25, y, -77.75, { a: 0.28, floor: true, surface: 'concrete' });
  else { for (const [a, b, c, d] of [[-13.25, -92.25, 23.25, -82.95], [-10.125, -82.95, 20.125, -77.75]]) solid(a, y - 0.25, b, c, y, d, { a: 0.32, floor: true, surface: 'concrete' }); }
  // corridor
  flat('terr', -12.75, ZC0 - 0.125, 22.75, ZC1 + 0.125, y); flat(S === 1 ? 'ceil' : 'ceil', -12.75, ZC0 + 0.125, 22.75, ZC1 - 0.125, y + H, -1);
  for (const r of rooms) {
    const [mw, mf, mc] = LOOK[r.type], x0 = r.x0 + (r.x0 === -13 ? 0.25 : 0.125), x1 = r.x1 - (r.x1 === 23 ? 0.25 : 0.125), z0 = r.side === 'S' ? ZC1 + 0.125 : ZN + 0.25, z1 = r.side === 'S' ? ZS - 0.25 : ZC0 - 0.125;
    Object.assign(r, { ix0: x0, ix1: x1, iz0: z0, iz1: z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 });
    flat(mf, x0, z0, x1, z1, y); flat(mc, x0, z0, x1, z1, y + H, -1);
    // outer wall with a window in the middle of every bay, corridor wall with the doors
    const wins = [], burnt = r.type === 'burning', hall = r.type === 'hall';
    for (let k = r.bays[0]; k < r.bays[1]; k++) { const x = BX(k) + 1.5; if (hall && k === r.bays[0]) wins.push({ at: x, w: 1.9, y0: 0, y1: 2.45, rev: 'lime' }); else { wins.push({ at: x, w: 1.2, y0: 0.95, y1: 2.5, rev: burnt ? 'soot' : 'lime' }); windowAt(r.side === 'S' ? ZS : ZN, x, r.side, burnt); } }
    if (r.side === 'S') wall('x', ZS, r.x0, r.x1, 0.5, mw, 'facade', wins); else wall('x', ZN, r.x0, r.x1, 0.5, 'facade', mw, wins);
    const ds = r.doors.map((d) => ({ at: d.x, w: d.w ?? 0.98, y0: 0, y1: d.h ?? 2.12, rev: burnt ? 'soot' : 'lime' }));
    const cor = S === 1 && r.x0 < 9 && r.x1 > 1 ? 'dado' : 'dado';
    if (r.side === 'S') wall('x', ZC1, r.x0, r.x1, 0.25, cor, mw, ds); else wall('x', ZC0, r.x0, r.x1, 0.25, mw, cor, ds);
    // the partition toward the next room (the far one is drawn by its neighbour)
    const next = rooms.find((q) => q.side === r.side && q.x0 === r.x1), ops = [];
    if (S === 1 && r.type === 'pingpong') ops.push({ at: -80.2, w: 1.05, y0: 0, y1: 2.12 });          // the way round the blocked corridor
    if (r.x1 < 23) wall('z', r.x1, z0 - (r.side === 'S' ? 0.125 : 0.25), z1 + (r.side === 'S' ? 0.25 : 0.125), 0.25, mw, next ? LOOK[next.type][0] : 'dado', ops);
  }
  // ends of the building and the two staircases
  wall('z', -13, ZN - 0.25, ZS + 0.25, 0.5, 'facade', null); wall('z', 23, ZN - 0.25, ZS + 0.25, 0.5, null, 'facade');
  for (const [x, d] of [[-12.75, 1], [22.75, -1]]) {
    face('dado', 'z', x, ZC1 - 0.125 - 2.25, ZS - 0.25, y, y + H, d);
    const r = rooms.find((q) => q.side === 'N' && (d > 0 ? q.x0 === -13 : q.x1 === 23)); if (r) face(LOOK[r.type][0], 'z', x, r.iz0, r.iz1, y, y + H, d);
  }
  wall('z', -10, ZC1 - 0.125, ZS + 0.25, 0.25, 'dado', LOOK[rooms.find((q) => q.side === 'S' && q.x0 === -10).type][0]);
  for (const [a, b, side] of [[-12.75, -10.125, 'W'], [20.125, 22.75, 'E']]) stairs(a, b, side);
}

/* ───────────── Stairs: two flights with a landing at the window ───────────── */
const TR = 0.29, RI = STOREY / 20, ZA = -82.9, ZL = ZA + 9 * TR;                 // first riser, edge of the landing
function stairs(x0, x1, side) {
  const y = FY(S), xm = (x0 + x1) / 2, bay = side === 'W' ? BX(0) : BX(11), xw = bay + 1.5;
  wall('x', ZC1, bay, bay + 3, 0.25, 'dado', 'dado', [{ at: xm, w: 2.3, y0: 0, y1: 2.6 }]);
  // the window sits at the landing, half a storey up
  const wy = S < 3 ? 1.05 : 0.95; wall('x', ZS, bay, bay + 3, 0.5, 'dado', 'facade', [{ at: xw, w: 1.2, y0: 0.95, y1: 2.5 }]); windowAt(ZS, xw, 'S'); void wy;
  if (S === 0) flat('terr', x0, ZC1 + 0.12, x1, ZS - 0.25, y); else flat('terr', x0, ZC1 + 0.12, x1, -82.95, y);
  if (S === 3) flat('ceil', x0, ZC1 + 0.12, x1, ZS - 0.25, y + H, -1);
  else flat('ceil', x0, ZC1 + 0.12, x1, -82.95, y + H, -1);
  if (S > 0) face('conc', 'x', -82.95, x0, x1, y - 0.25, y, 1);
  if (S === 3) return;
  // the strip of wall beside the open stairwell, where the slab would be
  const yt = y + H, yu = y + STOREY, [xo, xi, dO] = side === 'W' ? [x0, x1, 1] : [x1, x0, -1];
  face('dado', 'z', xo, -82.95, ZS - 0.25, yt, yu, dO); face('dado', 'z', xi, -82.95, ZS - 0.25, yt, yu, -dO); face('dado', 'x', ZS - 0.25, x0, x1, yt, yu, -1);
  solid(Math.min(xo, xo - dO * 0.5), yt, -82.95, Math.max(xo, xo - dO * 0.5), yu, ZS + 0.25); solid(x0, yt, ZS - 0.25, x1, yu, ZS + 0.25);
  const up = side === 'W' ? [x0, xm - 0.05] : [xm + 0.05, x1], dn = side === 'W' ? [xm + 0.05, x1] : [x0, xm - 0.05];       // up along the outer wall, back beside the rooms
  for (let i = 0; i < 9; i++) {
    const y1 = y + RI * (i + 1), z0 = ZA + i * TR, yb = Math.max(y, y1 - 0.34);
    box('terr', up[0], yb, z0, up[1], y1, z0 + TR + 0.02); solid(up[0], yb, z0, up[1], y1, z0 + TR, { a: 0.3, floor: true, surface: 'concrete' });
    const y2 = y + STOREY / 2 + RI * (i + 1), zz = ZL - (i + 1) * TR;
    box('terr', dn[0], y2 - 0.34, zz - 0.02, dn[1], y2, zz + TR); solid(dn[0], y2 - 0.34, zz, dn[1], y2, zz + TR, { a: 0.3, floor: true, surface: 'concrete' });
  }
  const yl = y + STOREY / 2; box('terr', x0, yl - 0.2, ZL, x1, yl, ZS - 0.25, 'swe'); solid(x0, yl - 0.2, ZL, x1, yl, ZS - 0.25, { a: 0.3, floor: true, surface: 'concrete' });
  box('conc', dn[0], y + STOREY - 0.34, -82.95, dn[1], y + STOREY - 0.002, ZA, 'tn'); solid(dn[0], y + STOREY - 0.25, -82.95, dn[1], y + STOREY, ZA + 0.001, { floor: true, light: false, surface: 'concrete' });
  // railing between the flights and at the edge of the storey above
  const post = (x, z, a, b) => box('steel', x - 0.012, a, z - 0.012, x + 0.012, b, z + 0.012, 'tb');
  const rail = (x, za, ya, zb, yb) => { const n = 12; for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n, a = ya + (yb - ya) * t0, b = ya + (yb - ya) * t1, z0 = za + (zb - za) * t0, z1 = za + (zb - za) * t1; const lo = Math.min(a, b), hi = Math.max(a, b); void hi;
    const P = (dx, dy) => [[x + dx, a + dy, z0], [x + dx, b + dy, z1]]; const [p, q] = P(-0.025, 0), [p2, q2] = P(0.025, 0), [r, s] = P(-0.025, 0.05), [r2, s2] = P(0.025, 0.05), u = [[0, 0], [1, 0], [1, 1], [0, 1]], f = zb > za ? 1 : -1; void lo;
    const Q = (A, n2) => quad('wood', f > 0 ? A : [A[3], A[2], A[1], A[0]], n2, u); Q([r, r2, s2, s].reverse(), [0, 1, 0]); Q([p, q, s, r], [-1, 0, 0]); Q([p2, r2, s2, q2], [1, 0, 0]); } };
  for (const [x, z0, y0, z1, y1] of [[side === 'W' ? up[1] : up[0], ZA, y + RI + 0.88, ZL, yl + 0.9], [side === 'W' ? dn[0] : dn[1], ZL, yl + 0.95, ZA, y + STOREY + 0.9]]) {
    rail(x, z0, y0, z1, y1); for (let i = 0; i <= 18; i++) { const t = i / 18; post(x, z0 + (z1 - z0) * t, y0 + (y1 - y0) * t - 0.92, y0 + (y1 - y0) * t); }
  }
  for (let i = 0; i < 9; i += 3) { const za = ZA + i * TR, yc = y + RI * (i + 1); solid(xm - 0.04, yc, za, xm + 0.04, yc + 1.2, za + 3 * TR, { soft: true, light: false }); const yd = y + STOREY / 2 + RI * (9 - i - 2); solid(xm - 0.04, yd, za, xm + 0.04, yd + 1.4, za + 3 * TR, { soft: true, light: false }); }
}
/** the guard rail on the top storey, where no flight goes on up */
function topRails() {
  S = 3; const y = FY(3);
  for (const [x0, x1, side] of [[-12.75, -10.125, 'W'], [20.125, 22.75, 'E']]) {
    const xm = (x0 + x1) / 2, a = side === 'W' ? x0 : xm, b = side === 'W' ? xm : x1;
    box('wood', a, y + 0.95, -82.98, b, y + 1.0, -82.92); for (let i = 0; i <= 10; i++) { const x = a + (b - a) * i / 10; box('steel', x - 0.012, y, -82.962, x + 0.012, y + 0.95, -82.938, 'tb'); }
    solid(a, y, -83.0, b, y + 1.1, -82.9, { soft: true, light: false });
  }
}

/* ───────────── Outside: plinth, string courses, cornice, roof, the porch ───────────── */
function exterior() {
  S = 4; const y0 = -0.1, top = FY(3) + H + 0.25;
  const ring = (mat, a, b, d, skip = '') => { for (const [x0, z0, x1, z1] of [[-13.25 - d, -77.75, 23.25 + d, -77.75 + d], [-13.25 - d, -92.25 - d, 23.25 + d, -92.25], [-13.25 - d, -92.25, -13.25, -77.75], [23.25, -92.25, 23.25 + d, -77.75]]) box(mat, x0, a, z0, x1, b, z1, skip); };
  // plinth, open at the entrance (x 2.55…4.45)
  for (const [x0, z0, x1, z1] of [[-13.32, -77.75, 2.5, -77.68], [4.5, -77.75, 23.32, -77.68], [-13.32, -92.32, 23.32, -92.25], [-13.32, -92.25, -13.25, -77.75], [23.25, -92.25, 23.32, -77.75]]) box('plinth', x0, y0, z0, x1, 0.78, z1);
  for (let s = 1; s < 4; s++) { ring('trim', FY(s) - 0.22, FY(s) - 0.06, 0.06); }
  for (let s = 0; s < 4; s++) for (const [z, d] of [[-77.75, 1], [-92.25, -1]]) face('facade', 'x', z, -13.25, 23.25, FY(s) + H, FY(s) + H + 0.25, d);
  for (let s = 0; s < 4; s++) for (const [x, d] of [[-13.25, -1], [23.25, 1]]) face('facade', 'z', x, -92.25, -77.75, FY(s) + H, FY(s) + H + 0.25, d);
  face('facade', 'x', -77.75, -13.25, 23.25, y0, FY(0), 1); face('facade', 'x', -92.25, -13.25, 23.25, y0, FY(0), -1); face('facade', 'z', -13.25, -92.25, -77.75, y0, FY(0), -1); face('facade', 'z', 23.25, -92.25, -77.75, y0, FY(0), 1);
  ring('trim', top - 0.05, top + 0.16, 0.32); ring('trim', top - 0.22, top - 0.05, 0.16);
  solid(-13.25, top - 0.25, -92.25, 23.25, top, -77.75, { a: 0.5, surface: 'concrete' });
  const sh = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); sh.shadowSide = THREE.DoubleSide;
  for (let s = 1; s < 5; s++) for (const [a, b, c, d] of s < 4 ? [[-13.15, -92.15, 23.15, -82.97], [-10, -82.97, 20, -77.85], [-13.15, -78.24, -10, -77.85], [20, -78.24, 23.15, -77.85]] : [[-13.15, -92.15, 23.15, -77.85]]) { const y = FY(s), m = new THREE.Mesh(new THREE.BoxGeometry(c - a, 0.22, d - b), sh); m.position.set((a + c) / 2, y - 0.125, (b + d) / 2); m.castShadow = true; m.userData.noAO = true; m.name = 'vp_shade'; B.shade ??= new THREE.Group(); B.shade.add(m); }
  scene.add(B.shade);
  // hipped roof
  const e = 0.55, x0 = -13.25 - e, x1 = 23.25 + e, z0 = -92.25 - e, z1 = -77.75 + e, yr = top + 0.14, hy = yr + 4.2, zc = (z0 + z1) / 2, hx = 7.6, k = 2.2, sl = Math.hypot(4.2, zc - z0) / (zc - z0), nz = (zc - z0) / Math.hypot(4.2, zc - z0), ny = nz, nh = 4.2 / Math.hypot(4.2, zc - z0);
  quad('roof', [[x0, yr, z1], [x1, yr, z1], [x1 - hx, hy, zc], [x0 + hx, hy, zc]], [0, ny, nh], [[x0 / k, 0], [x1 / k, 0], [(x1 - hx) / k, (z1 - zc) * sl / k], [(x0 + hx) / k, (z1 - zc) * sl / k]]);
  quad('roof', [[x1, yr, z0], [x0, yr, z0], [x0 + hx, hy, zc], [x1 - hx, hy, zc]], [0, ny, -nh], [[-x1 / k, 0], [-x0 / k, 0], [-(x0 + hx) / k, (z1 - zc) * sl / k], [-(x1 - hx) / k, (z1 - zc) * sl / k]]);
  for (const [xe, xi, d] of [[x0, x0 + hx, -1], [x1, x1 - hx, 1]]) { const a = [xe, yr, d > 0 ? z1 : z0], b = [xe, yr, d > 0 ? z0 : z1], c = [xi, hy, zc]; quad('roof', [a, b, c, c], [d * 0.48, 0.87, 0], [[-a[2] / k, 0], [-b[2] / k, 0], [-zc / k, 4], [-zc / k, 4]].map((q) => [q[0] * d, q[1]])); }
  flat('trim', x0, z0, x1, z1, yr - 0.004, -1);
  for (const [cx, cz] of [[-4, -86], [6.5, -84.4], [15, -86]]) { box('brick', cx - 0.35, hy - 2.6, cz - 0.3, cx + 0.35, hy + 0.9, cz + 0.3); box('trim', cx - 0.42, hy + 0.9, cz - 0.37, cx + 0.42, hy + 1.0, cz + 0.37); }
  for (const x of [-13.1, 8, 23.1]) { box('steel', x - 0.05, 0.1, -77.72, x + 0.05, top - 0.2, -77.62); }           // downpipes
  // the way in: a step, a flat canopy on brackets, white surround, the sign
  box('conc', 2.2, -0.1, -77.75, 4.8, 0.13, -76.85); solid(2.2, -0.3, -77.75, 4.8, 0.13, -76.85, { floor: true, surface: 'concrete', light: false });
  for (const x of [2.42, 4.45]) box('trim', x, 0.1, -77.75, x + 0.13, 2.72, -77.66); box('trim', 2.42, 2.6, -77.75, 4.58, 2.8, -77.62); box('conc', 2.1, 2.95, -77.75, 4.9, 3.07, -76.7);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.3), new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTex(600, 120, (x) => { x.fillStyle = '#d9d4c3'; x.fillRect(0, 0, 600, 120); x.strokeStyle = '#2b3a55'; x.lineWidth = 5; x.strokeRect(9, 9, 582, 102); x.fillStyle = '#23304a'; x.font = '700 60px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('II. ODDELENIE', 300, 64); }) }));
  sign.position.set(3.5, 3.27, -77.72); B.exterior.add(sign);
}

/* ───────────── Furniture ───────────── */
const PROP = {};                       // name → { geometry, material, size }
const placed = [new Map(), new Map(), new Map(), new Map()];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = V(1, 1, 1);
const SOLIDP = { pingpong: [1.37, 0.76, 0.76], sideboard: [0.24, 0.85, 0.8], wardrobe: [0.3, 1.9, 0.55], locker: [0.26, 1.8, 0.3], table: [0.4, 0.75, 0.6], bunk: [0.41, 1.66, 0.97], tv: [0.2, 1.03, 0.34], bench: [0.16, 0.45, 1.0], stove: [0.22, 1.0, 0.25], toilet: [0.3, 0.9, 0.2], chair: [0.18, 0.8, 0.18], chair_wood: [0.18, 0.88, 0.18], crate: [0.29, 0.42, 0.39] };
/** glTF front of a prop = +Z; yaw 0 looks south. `ry…rz` tip it over; tipped things are not colliders unless `box` says so */
function put(name, x, z, yaw = 0, { y = null, rx = 0, rz = 0, solid: so = !rx && !rz, scale = 1 } = {}) {
  const s = Math.min(S, 3), fy = y ?? FY(s);
  _q.setFromEuler(_e.set(rx, yaw, rz, 'YXZ')); _m.compose(V(x, fy, z), _q, _s.setScalar(scale));
  let l = placed[s].get(name); if (!l) placed[s].set(name, (l = [])); l.push(_m.clone());
  const c = SOLIDP[name];
  if (so && c && y === null) {
    const [hz, h, hx] = c, cy = Math.abs(Math.cos(yaw)), sy = Math.abs(Math.sin(yaw)), ex = hx * cy + hz * sy, ez = hz * cy + hx * sy, big = h > 1.2 || name === 'pingpong' || name === 'table';
    const col = solid(x - ex, fy, z - ez, x + ex, fy + h, z + ez, { soft: !big, light: ['wardrobe', 'locker', 'sideboard', 'pingpong'].includes(name), a: 0.25, surface: /locker|bunk/.test(name) ? 'metal' : 'wood' }); col.see = !/wardrobe|locker/.test(name);          // one looks over and between the furniture
  }
}
/** a chair lying about: nobody bumps into it, but the men walk round it (B.low → Nav3 `avoid`; they went through it to the knees) */
const fallen = (name, x, z) => { const k = rnd(); B.low.push([x, FY(S), z]); if (k < 0.45) put(name, x, z, rr(0, 6.28), { rx: -Math.PI / 2, y: FY(S) + 0.24 }); else if (k < 0.8) put(name, x, z, rr(0, 6.28), { rz: Math.PI / 2 * (rnd() < 0.5 ? 1 : -1), y: FY(S) + 0.2 }); else put(name, x, z, rr(0, 6.28), { rx: Math.PI / 2, y: FY(S) + 0.25 }); };
const papers = [[], [], [], [], []], rubble = [[], [], [], [], []], blobs = [[], [], [], []];
function litter(x0, z0, x1, z1, n, r = 0) { const y = S === 4 ? null : FY(S); for (let i = 0; i < n; i++) papers[S].push([rr(x0, x1), y, rr(z0, z1)]); for (let i = 0; i < r; i++) rubble[S].push([rr(x0, x1), y, rr(z0, z1)]); }
function furnish(r) {
  const { ix0: a, ix1: b, iz0: c, iz1: d, side } = r, out = side === 'S' ? d : c, inn = side === 'S' ? c : d, sg = side === 'S' ? 1 : -1, W2 = Math.PI / 2, len = b - a, dz = (k) => inn + sg * k, y = FY(S);
  // a radiator under every window
  for (let k = r.bays[0]; k < r.bays[1]; k++) { const x = BX(k) + 1.5; if (r.type === 'hall' && k === r.bays[0]) continue; if (!/burning|store|closet/.test(r.type)) put('radiator', x, out - sg * 0.13, side === 'S' ? Math.PI : 0, { solid: false }); }
  const door = r.doors.map((q) => q.x), clear = (x, m = 1) => door.every((q) => Math.abs(q - x) > m);
  litter(a + 0.3, c + 0.3, b - 0.3, d - 0.3, Math.round(len * 2.2), Math.round(len * 1.6));
  switch (r.type) {
    case 'dorm': case 'last': {
      for (let x = a + 1.05; x < b - 0.6; x += 2.1) { if (rnd() < 0.86) put('bunk', x, out - sg * 1.35, rr(-0.04, 0.04)); else { put('mattress', x, out - sg * 1.4, rr(0, 3)); put('blanket', x + 0.4, out - sg * 2.2, 0); } }
      for (let x = a + 0.7; x < b - 0.5; x += 1.25) if (clear(x, 1.15) && rnd() < 0.75) put('locker', x, dz(0.3), side === 'S' ? 0 : Math.PI);
      put('table', (a + b) / 2 + rr(-0.6, 0.6), dz(2.45), W2 + rr(-0.2, 0.2)); for (let i = 0; i < 3; i++) (rnd() < 0.5 ? fallen : (n, x, z) => put(n, x, z, rr(0, 6)))('chair', rr(a + 0.8, b - 0.8), dz(rr(2, 2.9)));
      put('blanket', rr(a + 1, b - 1), dz(1.6), rr(0, 6)); put('mattress', rr(a + 1.2, b - 1.2), dz(1.75), rr(0, 6)); break;
    }
    case 'cell': put('bunk', a + 0.47, out - sg * 1.15, 0); put('toilet', b - 0.42, dz(0.62), -W2); put('sink', b - 0.2, dz(1.5), -W2, { solid: false }); put('table', b - 0.68, out - sg * 0.95, 0, {}); if (rnd() < 0.6) fallen('chair_wood', b - 0.8, dz(2.7)); else put('chair_wood', b - 1.3, out - sg * 1.9, rr(0, 6)); if (rnd() < 0.5) put('mattress', (a + b) / 2 + 0.2, dz(2.1), rr(0, 6)); else put('blanket', (a + b) / 2 + 0.3, dz(2.2), 0); break;
    case 'guard': put('table', b - 1.2, out - sg * 1.0, W2); put('chair', b - 1.2, out - sg * 1.75, 0); put('wardrobe', a + 0.42, out - sg * 1.6, W2); put('locker', a + 0.38, dz(1.0), W2); put('locker', a + 0.38, dz(1.65), W2); put('stove', b - 0.4, dz(1.1), -W2); put('bench', (a + b) / 2 - 0.6, dz(0.25), 0); fallen('chair', a + 2.4, dz(3)); fallen('chair_wood', a + 3.3, dz(4)); break;
    case 'visit': for (let i = 0; i < 3; i++) { const x = a + 1.2 + i * 1.75; put('table', x, r.cz + 0.6, 0); if (rnd() < 0.7) put('chair', x - 0.75, r.cz + 0.6 + rr(-0.2, 0.2), W2 + rr(-0.4, 0.4)); fallen('chair', x + 0.4, r.cz - 1 + rr(-0.6, 0.6)); } put('bench', a + 1.4, dz(0.25), 0); break;
    case 'canteen': for (let i = 0; i < 5; i++) for (const o of [1.7, 3.8]) { const x = a + 1.5 + i * 2.25; if (rnd() < 0.82) put('table', x, dz(o), W2 * (i % 2 ? 1 : 1) + rr(-0.08, 0.08)); else { const z = dz(o); put('table', x, z, W2, { rx: -W2, y: y + 0.42, solid: false }); solid(x - 0.78, y, z - 0.6, x + 0.02, y + 0.82, z + 0.6, { soft: true, light: false, a: 0.25, surface: 'wood' }); } /* on its side: nobody walks through it */  for (let k = 0; k < 3; k++) (rnd() < 0.45 ? fallen : (n, X, Z) => put(n, X, Z, rr(0, 6)))('chair', x + rr(-0.5, 0.5), dz(o + (k % 2 ? 0.85 : -0.85))); } break;
    case 'kitchen': put('stove', b - 0.4, out - sg * 1.2, -W2); put('stove', b - 0.4, out - sg * 1.9, -W2); put('table', a + 0.75, out - sg * 1.4, 0); put('table', a + 0.75, out - sg * 2.65, 0); put('sink', a + 0.2, dz(1.2), W2, { solid: false }); put('sideboard', b - 0.36, dz(1.6), -W2); put('bucket', a + 1.9, dz(2.2), 0); put('crate', a + 2.6, out - sg * 0.8, 0.4); break;
    case 'office': put('table', r.cx, out - sg * 1.5, W2); put('chair_wood', r.cx, out - sg * 0.8, side === 'S' ? Math.PI : 0); put('wardrobe', b - 0.42, dz(2.1), -W2); put('sideboard', a + 0.36, out - sg * 1.9, W2); fallen('chair_wood', r.cx + 0.8, dz(2.2)); litter(a + 0.5, c + 0.5, b - 0.5, d - 0.5, 40); break;
    case 'store': put('crate', a + 0.7, out - sg * 0.7, 0.2); put('crate', a + 1.6, out - sg * 0.6, 1.4); put('crate', a + 0.8, out - sg * 0.7, 0.7, { y: y + 0.42 }); put('wardrobe', b - 0.42, r.cz, -W2); put('mattress', r.cx, out - sg * 1.1, 0.2); put('mattress', r.cx + 0.1, out - sg * 1.05, 0.26, { y: y + 0.11 }); put('mattress', r.cx - 0.05, out - sg * 1.12, 0.16, { y: y + 0.22 }); put('bucket', a + 0.6, dz(1.4), 0); put('bench', r.cx - 1, dz(1.7), rr(-0.4, 0.4)); break;
    case 'closet': put('crate', a + 0.6, out - sg * 0.65, 0.1); put('bucket', b - 0.5, out - sg * 0.6, 0); put('locker', b - 0.36, r.cz - 0.6, -W2); break;
    case 'lockers': for (let x = a + 0.45; x < b - 0.3; x += 0.62) { if (rnd() < 0.9) put('locker', x, out - sg * 1.15, side === 'S' ? Math.PI : 0); if (clear(x, 1.1)) put('locker', x, dz(0.3), side === 'S' ? 0 : Math.PI); } put('bench', r.cx - 1.2, r.cz, W2 * 0); put('bench', r.cx + 1.2, r.cz + 0.1, 0.05); break;
    case 'wash': for (let x = a + 0.7; x < b - 0.4; x += 0.85) if (clear(x, 0.95)) put('sink', x, dz(0.2), side === 'S' ? 0 : Math.PI, { solid: false }); for (let x = a + 0.8; x < b - 0.5; x += 1.5) { put('toilet', x, out - sg * 0.4 - 0, side === 'S' ? Math.PI : 0); box('tile', x + 0.72, y, Math.min(out, out - sg * 1.3), x + 0.78, y + 1.9, Math.max(out, out - sg * 1.3)); solid(x + 0.72, y, Math.min(out, out - sg * 1.3), x + 0.78, y + 1.9, Math.max(out, out - sg * 1.3), { thin: true }); } put('bucket', b - 0.6, r.cz, 0); put('bench', r.cx, r.cz, 0); break;
    case 'hall': put('bench', b - 0.3, r.cz + 0.8, W2); put('chair', a + 0.6, dz(1.2), W2); fallen('chair', b - 1.4, dz(1.6)); put('locker', b - 0.4, dz(0.9), -W2); break;
    case 'culture': put('tv', a + 0.5, out - sg * 0.6, side === 'S' ? 2.4 : 0.8); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) { const x = a + 2.6 + i * 1.15, z = dz(1.6 + j * 0.8); if (rnd() < 0.5) put(rnd() < 0.5 ? 'chair' : 'chair_wood', x + rr(-0.2, 0.2), z, -W2 + rr(-0.6, 0.6)); else fallen(pick(['chair', 'chair_wood']), x, z); } put('sideboard', b - 0.36, r.cz, -W2); put('table', b - 1.3, out - sg * 1.0, W2); put('bench', b - 2.4, dz(0.28), 0); break;
    case 'burning': put('bunk', a + 0.6, out - sg * 1.4, 0.05); put('bunk', b - 0.7, out - sg * 1.5, -0.1); fallen('chair', a + 2.4, dz(3)); put('wardrobe', b - 0.42, dz(1.3), -W2); break;
    case 'pingpong': commonRoom(r); break;
  }
}
/** The common room of the footage: dark plaster, a heating pipe up the wall, a beam under the ceiling, a slanted timber, the
 *  green table with a paper box and rags on it, and behind it a row of old cabinets and heaps of wood-and-steel chairs. */
function commonRoom(r) {
  const y = FY(S), W2 = Math.PI / 2, { ix0: a, ix1: b, iz0: c, iz1: d } = r;
  put('pingpong', 12.2, -80.95, 0.05); const t = V(12.2, 0, -80.95), ty = y + 0.762;
  put('pingpong_net', 12.2, -80.95, 0.05, { y: y + 0.0, solid: false });
  B.paper = [[11.35, ty, -80.6, 0.3], [13.2, ty, -81.4, 1.1], [10.95, ty, -81.3, 2]]; void t;
  // the cabinets along the corridor wall, one more overturned (the pale box of the picture)
  put('sideboard', 11.55, c + 0.27, 0); put('sideboard', 13.2, c + 0.27, 0.03); put('wardrobe', 14.55, c + 0.33, 0); put('sideboard', 15.9, c + 0.3, -0.06);
  put('crate', 10.5, c + 0.5, 0.25, { rx: -W2, y: y + 0.4 }); put('tv', 13.2, c + 0.3, 0.1, { y: y + 0.85 - 0.54, solid: false });
  for (const [x, z, yaw] of [[11.35, c + 0.86, 0.2], [12.0, c + 0.9, -0.3], [12.6, c + 0.84, 0.15], [13.35, c + 0.95, 0.5], [14.4, c + 1.0, -0.4], [15.4, c + 0.9, 0.1], [16.1, c + 0.95, -0.7]]) put(rnd() < 0.55 ? 'chair_wood' : 'chair', x, z, yaw + rr(-0.2, 0.2));
  for (const [x, z, h] of [[11.6, c + 0.3, 0.85], [13.95, c + 0.4, 0.86], [15.75, c + 0.3, 0.86], [16.1, c + 0.35, 0.86]]) put('chair', x, z, rr(0, 6), { y: y + h, solid: false });
  for (const [n, x, z] of [['chair', 9.0, -79.0], ['chair_wood', 9.3, -79.9], ['chair', 15.7, -79.2], ['chair_wood', 15.1, -78.9], ['chair', 14.6, -82.1], ['chair', 10.1, -82.0]]) fallen(n, x, z);
  for (const [x, z] of [[8.6, -78.75], [9.1, -78.7]]) { put('chair', x, z, rr(-0.2, 0.2)); put('chair', x, z, rr(-0.2, 0.2), { y: y + 0.42, solid: false }); put('chair', x + 0.03, z, rr(-0.3, 0.3), { y: y + 0.84, solid: false }); }
  put('blanket', 10.0, c + 0.9, 1); put('blanket', 14.0, c + 0.85, 2); put('blanket', 9.0, -82.3, 0.4);
  // pipe, beam, the slanted timber that props it
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, H, 14), M.riser); pipe.position.set(b - 0.09, y + H / 2, -81.6); B.storeys[1].add(pipe); const p2 = pipe.clone(); p2.position.set(b - 0.09, y + H / 2, -81.45); p2.scale.set(0.6, 1, 0.6); B.storeys[1].add(p2);
  box('olive', a, y + H - 0.34, -81.28, b, y + H, -80.92); B.solids.push({ x0: a, x1: b, y0: y + H - 0.34, y1: y + H, z0: -81.28, z1: -80.92, a: 0.4 });
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.17, 3.12, 0.15), M.wood); post.position.set(9.15, y + 1.47, -81.1); post.rotation.z = 0.2; B.storeys[1].add(post); solid(9.0, y, -81.2, 9.45, y + 1.4, -81.0, { soft: true, light: false });
  litter(a + 0.4, c + 0.4, b - 0.4, d - 0.3, 40, 26);
}

/* ───────────── Doors ───────────── */
function leaf(mat, w, h, t = 0.045) {
  const g = new THREE.BoxGeometry(w, h, t), u = g.attributes.uv; g.translate(w / 2, h / 2, 0);
  for (let i = 0; i < 16; i++) u.setXY(i, 0.02, u.getY(i)); const m = new THREE.Mesh(g, M[mat]); m.castShadow = false; m.receiveShadow = true; return m;
}
function handle(w, h) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.085), M.steel); m.position.set(w - 0.07, h * 0.49, 0); return m; }
function hang(r, d) {
  const y = FY(r.s), w = 0.94, h = 2.08, z = r.side === 'S' ? ZC1 : ZC0, into = r.side === 'S' ? 1 : -1;
  const steel = d.kind === 'cell', left = (d.x - r.ix0) > (r.ix1 - d.x) ? -1 : 1;       // hung on the jamb away from the nearer wall… opens against it
  const hx = d.x - left * w / 2 * -1, dirX = -left;                                   // hinge side, leaf runs along dirX
  const m = leaf(steel ? 'celldoor' : 'leaf', w, h), hd = handle(w, h), g = new THREE.Group(); g.add(m, hd); if (dirX < 0) g.rotation.y = Math.PI; m.userData.surface = steel ? 'metal' : 'wood';
  const pivot = V(hx, y, z + into * 0.06), ctr = V(dirX * w / 2, h / 2, 0), col = solid(d.x - w / 2, y, z - 0.03, d.x + w / 2, y + h, z + 0.03, { soft: true, light: false });
  // the box sits in a turned group, so the leaf's own meshes hang off it: hand doors.js the meshes flattened into the pivot's frame
  g.updateMatrixWorld(true); for (const q of [m, hd]) { q.geometry.applyMatrix4(q.matrixWorld); q.position.set(0, 0, 0); q.rotation.set(0, 0, 0); q.layers.set(2); }
  const fm = steel ? 'steel' : 'casing', S0 = S; S = r.s;
  for (const q of [z - 0.135, z + 0.125]) { box(fm, d.x - 0.57, y, q, d.x - 0.47, y + 2.2, q + 0.02); box(fm, d.x + 0.47, y, q, d.x + 0.57, y + 2.2, q + 0.02); box(fm, d.x - 0.47, y + 2.1, q, d.x + 0.47, y + 2.2, q + 0.02); }
  S = S0;
  const jam = d.kind === 'barred';
  const p = addPart({ kind: steel ? 'celldoor' : 'door', pivot, ctr, w, h, nrm: V(0, 0, into), open: (into > 0 ? -1 : 1) * dirX * 1.75, hp: jam ? 13 : steel ? 12 : 8, locked: jam || !!d.locked, start: d.open ? 1 : 0, meshes: [m, hd], col,
    onHit: jam ? (dmg, dir) => { p.hp -= dmg > 1.5 ? 3.4 : 0.3; p.jolt = (p.jolt || 0) + 0.04; if (p.hp <= 0) breakPart(p, dir ?? V(0, 0, into), 3); return true; } : null });   // barred from inside: the leaf itself has to go
  p.s = r.s; p.room = r; p.leafId = d.id; p.at = V(d.x, y, z); B.doors.push(p); d.part = p; return p;
}

/* ───────────── Barricades: furniture jammed together; kicks shake it, then it comes apart ───────────── */
const flying = [], loose = [];
/** items: [name, x, y, z, yaw, rx, rz] (y above the floor); box: the space it closes; hp: kicks × 2.5 */
export function barricade({ id, s, items, box: q, nrm, hp = 7.5, text = 'X rozobrať barikádu', fixed = false, keep, onHit, onOpen }) {
  const y = FY(s), c = V((q[0] + q[3]) / 2, y, (q[2] + q[5]) / 2), G = new THREE.Group(), meshes = [];
  for (const [name, x, dy, z, yaw = 0, rx = 0, rz = 0] of items) {
    const P = PROP[name], m = new THREE.Mesh(P.geometry, P.material); m.position.set(x - c.x, dy, z - c.z); m.rotation.set(rx, yaw, rz, 'YXZ'); m.castShadow = false; m.receiveShadow = true; m.layers.set(2); m.userData.name = name; m.userData.surface = /locker|bunk/.test(name) ? 'metal' : 'wood'; m.userData.o = m.position.clone(); m.userData.r = m.rotation.clone(); meshes.push(m);
  }
  // the space it really takes: a table on its edge stood out of the box by 70 cm and a man walked through it
  const e = new THREE.Box3(); for (const m of meshes) { m.updateMatrixWorld(true); e.expandByObject(m, true); } e.translate(c); const k = Math.abs(nrm.x) > 0.5 ? 'x' : 'z', i = k === 'x' ? 0 : 2, lim = THREE.MathUtils.clamp, lo = lim(e.min[k] + 0.04, q[i] - 0.75, q[i]), hi = lim(e.max[k] - 0.04, q[i + 3], q[i + 3] + 0.75);
  const Q = [...q]; Q[i] = lo; Q[i + 3] = hi; const col = solid(Q[0], y + q[1], Q[2], Q[3], y + q[4], Q[5], { soft: true, light: false });
  void G;
  const b = { id, s, c, nrm: nrm.clone(), hp, max: hp, fixed, shake: 0, open: false, meshes, col, need: 0, keep };
  b.part = addPart({ kind: 'barricade', pivot: c, ctr: V(0, 1, 0), w: Math.max(q[3] - q[0], q[5] - q[2]), h: 1.8, nrm, hp, meshes, col, prompt: () => (fixed ? null : text),
    onHit: (dmg, dir, at) => {
      b.shake = Math.min(1, b.shake + (dmg > 1.5 ? 1 : 0.15));
      const p = at ?? _hit.set(c.x + (Math.random() - 0.5), y + 0.6 + Math.random() * 0.7, c.z);
      if (dmg > 1.5) { sfx.barricade?.(p, b.hp / b.max); flakes(p, _n.copy(dir ?? nrm).multiplyScalar(-1), 12, [0.5, 0.34, 0.2]); }
      if (fixed) { onHit?.(b, dmg); return true; }
      b.hp -= dmg > 1.5 ? 2.5 : 0.12;
      for (const m of meshes) { m.userData.o.addScaledVector(_n.copy(dir ?? nrm), 0.02 + Math.random() * 0.05).y -= Math.random() * 0.015; m.userData.r.y += (Math.random() - 0.5) * 0.12; m.userData.r.z += (Math.random() - 0.5) * 0.06; }
      onHit?.(b, dmg); if (b.hp <= 0) burst(b, dir ?? nrm); return true;
    } });
  b.onOpen = onOpen; B.barricades.push(b); return b;
}
const _hit = V(), _n = V();
/** Where the pieces end up: each looks for the nearest free spot beside the way through (against the wall, tipped over, on top of
 *  what already lies there), so that a lane through the barricade always stays open. shift moves the lane off the middle. */
const TILT = { bunk: [[0, 0, 0]], mattress: [[0, 0, 0.6], [Math.PI / 2, 0, 0]], chair: [[Math.PI / 2, 0, 0], [0, Math.PI / 2, 0], [0, 0, 0.5]], chair_wood: [[-Math.PI / 2, 0, 0], [0, -Math.PI / 2, 0], [0, 0, 0.5]], any: [[0, Math.PI / 2, 0], [Math.PI / 2, 0, 0], [0, 0, 0.9]] };
const _bx = new THREE.Box3(), _mx = new THREE.Matrix4(), _eu = new THREE.Euler(), _qq = new THREE.Quaternion();
function plan(b, d, shift) {
  const y = FY(b.s), ax = Math.abs(d.x) > Math.abs(d.z), sg = Math.sign(ax ? d.x : d.z) || 1, done = [], out = []; let total = 0;
  const K = b.keep, lane = (x0, z0, x1, z1) => { if (K && x0 < K[2] && x1 > K[0] && z0 < K[3] && z1 > K[1]) return true; const u0 = ((ax ? x0 : z0) - (ax ? b.c.x : b.c.z)) * sg, u1 = ((ax ? x1 : z1) - (ax ? b.c.x : b.c.z)) * sg, w0 = (ax ? z0 - b.c.z : x0 - b.c.x) - shift, w1 = (ax ? z1 - b.c.z : x1 - b.c.x) - shift; return w0 < 0.56 && w1 > -0.56 && Math.max(u0, u1) > -2.6 && Math.min(u0, u1) < (ax ? 5 : 2.6); };
  const open = (x0, z0, x1, z1, h) => { for (let x = x0; ; x = Math.min(x1, x + 0.2)) { for (let z = z0; ; z = Math.min(z1, z + 0.2)) { if (!spaceFree(x, z, y + 0.1, y + Math.max(0.2, h), 0.01)) return false; if (z >= z1) break; } if (x >= x1) break; } return true; };
  const order = b.meshes.map((m) => { m.geometry.computeBoundingBox(); const s = m.geometry.boundingBox.getSize(V()); return { m, v: s.x * s.y * s.z }; }).sort((p, q) => q.v - p.v);
  for (const { m } of order) {
    let best = null; const n = m.userData.name, o = m.userData.o.clone().add(b.c);
    for (const [rx, rz, pen] of TILT[n] ?? TILT.any) for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      _eu.set(rx, yaw, rz, 'YXZ'); _bx.copy(m.geometry.boundingBox).applyMatrix4(_mx.makeRotationFromEuler(_eu)); const { min, max } = _bx, h = max.y - min.y, cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2, hx = (max.x - min.x) / 2, hz = (max.z - min.z) / 2;
      for (let u = ax ? -2.4 : -0.3; u <= 4.4; u += 0.2) for (let w = ax ? -0.96 : -2.2; w <= (ax ? 0.97 : 2.21); w += ax ? 0.03 : 0.08) {
        const x = b.c.x + (ax ? u * sg : w), z = b.c.z + (ax ? w : u * sg), x0 = x - hx, x1 = x + hx, z0 = z - hz, z1 = z + hz;
        let cost = Math.hypot(x - o.x, z - o.z) + pen + (u < 0 ? 0.5 : 0) - 1.1 * Math.min(1.5, Math.abs(w - shift)); if (best && cost >= best.cost) continue;
        if (lane(x0, z0, x1, z1) || done.some((q) => x0 < q.x1 && x1 > q.x0 && z0 < q.z1 && z1 > q.z0)) continue;
        for (const q of B.doors) if (q.s === b.s && q.state !== 'broken' && Math.abs(q.at.x - x) < hx + 0.5 && Math.abs(q.at.z - z) < hz + 0.7) cost += 2.2;
        if ((best && cost >= best.cost) || !open(x0, z0, x1, z1, h)) continue;
        best = { cost, x0, x1, z0, z1, h, y1: y + h, p: V(x - cx, y - min.y + 0.004, z - cz), r: [rx, yaw + rr(-0.05, 0.05), rz], n: 0 };
      }
    }
    if (!best && /chair|crate|bench|mattress/.test(n)) {          // no room on the floor: it lands on the heap
      const q = done.filter((k) => k.n < 1 && k.h < 1.25).sort((k, l) => Math.hypot((k.x0 + k.x1) / 2 - o.x, (k.z0 + k.z1) / 2 - o.z) - Math.hypot((l.x0 + l.x1) / 2 - o.x, (l.z0 + l.z1) / 2 - o.z))[0];
      if (q) { q.n++; const r = TILT[n]?.[0] ?? TILT.any[1]; _eu.set(r[0], rr(0, 6), r[1], 'YXZ'); _bx.copy(m.geometry.boundingBox).applyMatrix4(_mx.makeRotationFromEuler(_eu)); best = { cost: 2, top: true, p: V((q.x0 + q.x1) / 2 - (_bx.min.x + _bx.max.x) / 2, q.y1 - _bx.min.y, (q.z0 + q.z1) / 2 - (_bx.min.z + _bx.max.z) / 2), r: [_eu.x, _eu.y, _eu.z] }; }
    }
    if (best) { if (!best.top) done.push(best); total += best.cost; } else total += 6;
    out.push({ m, to: best });
  }
  return { out, total };
}
/** worked out while loading (it takes a tenth of a second each); dir: the way the player will come through */
function settle(b, d) {
  const { minY, maxY } = b.col; b.col.maxY = -1e9; b.col.minY = 1e9;
  const P = (Math.abs(d.x) > Math.abs(d.z) ? [-0.33, 0.33] : [0]).map((k) => plan(b, d, k)).sort((p, q) => p.total - q.total)[0]; b.col.minY = minY; b.col.maxY = maxY; return P;
}
export function planBarricades() { for (const b of B.barricades) if (!b.fixed) { b.way = b.nrm.clone().negate(); b.plan = settle(b, b.way); } }
export function burst(b, dir) {
  if (b.open) return; b.open = true; const d = _n.copy(dir).setY(0).normalize().clone(), y = FY(b.s);
  sfx.crash(b.c, 'boards'); b.part.state = 'broken'; b.col.maxY = -1e9; b.col.minY = 1e9;
  const cut = (l, m) => { const i = l.indexOf(m); if (i >= 0) l.splice(i, 1); };
  for (const m of b.meshes) { cut(bulletTargets, m); cut(camBlockers, m); scene.attach(m); }
  const P = b.plan && b.way.dot(d) > -0.2 ? b.plan : settle(b, d);
  for (const { m, to } of P.out) {
    if (!to) { m.visible = false; flakes(m.position.clone().setY(y + 0.7), _n.copy(d), 26, [0.5, 0.34, 0.2]); continue; }          // smashed to bits
    const far = Math.hypot(to.p.x - m.position.x, to.p.z - m.position.z), T = 0.5 + far * 0.16 + rr(0, 0.12);
    flying.push({ m, t: -rr(0, 0.1), T, p0: m.position.clone(), q0: m.quaternion.clone(), p1: to.p, q1: new THREE.Quaternion().setFromEuler(new THREE.Euler(to.r[0], to.r[1], to.r[2], 'YXZ')), hop: /bunk|wardrobe|locker|sideboard/.test(m.userData.name) ? 0.08 : rr(0.2, 0.45), to }); loose.push(m); m.userData.fly = true;
    if (!to.top && to.h > 0.25) { const c = solid(to.x0, y, to.z0, to.x1, y + to.h, to.z1, { soft: true, light: false, surface: m.userData.surface }); c.see = true; }
  }
  for (let i = 0; i < 6; i++) puff(_hit.set(b.c.x + rr(-0.8, 0.8), y + rr(0.2, 1.4), b.c.z + rr(-0.6, 0.6)), V(d.x * 0.7, 0.3, d.z * 0.7), '#5d564c', 0.6, 1.8, 2.2, 0.35);
  b.left = P; refreshNav(b.c.x, b.c.z, 6, FY(b.s)); b.onOpen?.(b);
}
export function updateBuild(dt) {
  for (const b of B.barricades) if (!b.open && b.shake > 0.002) { b.shake *= Math.exp(-dt * 9); for (const m of b.meshes) { const k = b.shake * 0.035; m.position.copy(m.userData.o).add(_hit.set((Math.random() - 0.5) * k, 0, (Math.random() - 0.5) * k)); m.rotation.copy(m.userData.r); } }
  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i]; f.t += dt; const t = Math.min(1, Math.max(0, f.t / f.T)), e = 1 - (1 - t) * (1 - t), fall = t * t;
    f.m.position.set(f.p0.x + (f.p1.x - f.p0.x) * e, f.p0.y + (f.p1.y - f.p0.y) * fall + f.hop * 4 * t * (1 - t), f.p0.z + (f.p1.z - f.p0.z) * e);
    f.m.quaternion.copy(f.q0).slerp(f.q1, Math.min(1, t * 1.15) ** 1.6);
    if (t >= 1) {                       // down: a knock, dust, and a last rock on its edge
      if (!f.down) { f.down = true; sfx.thud(f.p1); puff(_hit.copy(f.p1).setY(f.to.p.y + 0.05), V(0, 0.2, 0), '#6d665a', 0.4, 1.1, 1.6, 0.25); f.ax = V(rr(-1, 1), 0, rr(-1, 1)).normalize(); }
      const k = f.t - f.T; if (k < 0.45) f.m.quaternion.premultiply(_qq.setFromAxisAngle(f.ax, Math.abs(Math.sin(k * 14)) * 0.05 * (1 - k / 0.45)));
      else { f.m.userData.fly = false; f.m.updateMatrixWorld(true); bulletTargets.push(f.m); flying.splice(i, 1); }
    }
  }
}
/** what came off a barricade never lies across the lens: hidden while it stands between the camera and the player's head */
const _ray = new THREE.Ray(), _box = new THREE.Box3();
export function clearLoose(head) {
  const d = _hit.subVectors(head, camera.position), l = d.length(); _ray.set(camera.position, d.divideScalar(l || 1));
  for (const m of loose) { if (m.userData.fly) _box.setFromObject(m); else _box.copy(m.userData.bb ??= new THREE.Box3().setFromObject(m)); _box.expandByScalar(0.12); const h = _box.containsPoint(camera.position) ? _n.copy(camera.position) : _ray.intersectBox(_box, _n); m.visible = !(h && h.distanceTo(camera.position) < l - 0.25); }
}
let blocked = () => false; export const setBlocked = (fn) => { blocked = fn; };

/* ───────────── Assembly ───────────── */
const paperTex = () => canvasTex(128, 128, (x, w) => { x.fillStyle = '#b9b5a8'; x.fillRect(0, 0, w, w); x.fillStyle = 'rgba(40,40,60,.5)'; for (let i = 0; i < 11; i++) x.fillRect(14, 14 + i * 9, 40 + Math.random() * 60, 1.6); });
export async function build(progress) {
  materials();
  const gltf = await new GLTFLoader().loadAsync('models/vpad/props.glb');
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (!o.isMesh) return; const g = o.geometry.clone(); g.computeBoundingSphere(); PROP[o.name.replace(/^N_/, '')] = { geometry: g, material: o.material }; });
  for (let s = 0; s < 4; s++) { const g = new THREE.Group(); g.name = 'vp_storey' + s; B.storeys.push(g); scene.add(g); }
  scene.add(B.exterior);
  for (S = 0; S < 4; S++) storey();
  topRails(); exterior();
  for (S = 0; S < 4; S++) for (const r of B.rooms) if (r.s === S) furnish(r);
  S = 0; for (const r of B.rooms) for (const d of r.doors) if (['door', 'cell', 'barred'].includes(d.kind)) hang(r, d);
  // corridor: pipes along the ceiling, bulbs in wire cages, a bench here and there
  for (S = 0; S < 4; S++) {
    const y = FY(S); for (const o of [0.12, 0.24]) box('pipe', -12.7, y + H - 0.2, ZC0 + 0.125 + o, 22.7, y + H - 0.14, ZC0 + 0.185 + o);
    for (const x of [-7, 2, 11, 18]) { const lit = !(S === 1 && x === 2) && (x * 7 + S * 3) % 5 !== 0; const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshStandardMaterial({ color: '#8a8578', roughness: 0.3, emissive: lit ? '#ffc27a' : '#000', emissiveIntensity: 2.4 })); m.position.set(x, y + H - 0.12, -85.1); m.layers.set(2); m.userData.noAO = true; B.storeys[S].add(m); if (lit) B.lamps.push({ p: V(x, y + H - 0.25, -85.1), c: [0.62, 0.43, 0.24] }); }
    for (const x of [-11.5, 21.5]) if ((S + (x > 0 ? 1 : 0)) % 2 === 0) B.lamps.push({ p: V(x, y + H - 0.4, -83.4), c: [0.4, 0.29, 0.17] });
    litter(-12.5, ZC0 + 0.3, 22.5, ZC1 - 0.3, 60, 60);
  }
  S = 4; litter(-19, -76, 29, -63.5, 170, 0);
  // meshes
  for (let s = 0; s < 5; s++) for (const [k, g] of geo[s]) {
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(g.u, 2)); G.computeBoundingSphere();
    const m = new THREE.Mesh(G, M[k]); m.name = `vp_${s}_${k}`; m.receiveShadow = true; const shell = ['facade', 'roof', 'conc', 'terr', 'ceil', 'dado', 'dorm', 'cell', 'olive', 'burnt', 'tile', 'lime', 'dado2', 'fwood', 'lino', 'soot'].includes(k); m.castShadow = shell; if (!shell) m.layers.set(2); else if (s < 4) m.layers.set(3); if (k === 'glass') { m.castShadow = false; m.renderOrder = 2; glassPanes(m); }
    if (shell) M[k].shadowSide = THREE.DoubleSide;
    (s < 4 ? B.storeys[s] : B.exterior).add(m);
    if (k === 'bars' || k === 'steel') { m.userData.surface = 'metal'; stopsBullets(m, true); fastRays([m]); }
  }
  B.inst = [];
  for (let s = 0; s < 4; s++) for (const [n, l] of placed[s]) {
    const P = PROP[n]; if (!P) { console.warn('vpad: no prop', n); continue; }
    const im = new THREE.InstancedMesh(P.geometry, P.material, l.length); l.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); im.layers.set(2); im.receiveShadow = true; im.castShadow = false; im.name = `vp_${s}_${n}`; B.storeys[s].add(im); B.inst.push(im);
  }
  const pg = new THREE.PlaneGeometry(0.21, 0.297, 3, 3); pg.rotateX(-Math.PI / 2); { const p = pg.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, Math.abs(Math.sin(i * 12.9)) * 0.035); pg.computeVertexNormals(); }
  const pm = new THREE.MeshStandardMaterial({ map: paperTex(), roughness: 0.95, side: THREE.DoubleSide }), rg = new THREE.DodecahedronGeometry(0.035, 0), rm = new THREE.MeshStandardMaterial({ color: '#6f6a60', roughness: 1 });
  for (let s = 0; s < 5; s++) for (const [l, g, mat, flatY] of [[papers[s], pg, pm, 1], [rubble[s], rg, rm, 0]]) {
    if (!l.length) continue; const im = new THREE.InstancedMesh(g, mat, l.length + (s === 1 && flatY ? 3 : 0));
    l.forEach(([x, y, z], i) => { const h = y ?? groundHeightAt(x, z, 1), k = flatY ? rr(0.7, 1.15) : rr(0.4, 1.7); _m.compose(V(x, h + (flatY ? 0.006 : 0.01), z), _q.setFromEuler(_e.set(flatY ? 0 : rr(0, 3), rr(0, 6.28), 0)), _s.set(k, flatY ? rr(0.2, 1.2) : k * 0.7, k)); im.setMatrixAt(i, _m); });
    if (s === 1 && flatY) B.paper.forEach(([x, y, z, a], i) => { _m.compose(V(x, y, z), _q.setFromEuler(_e.set(0, a, 0)), _s.set(1.2, 1.5, 1.1)); im.setMatrixAt(l.length + i, _m); });
    im.computeBoundingSphere(); im.receiveShadow = true; im.layers.set(2); (s < 4 ? B.storeys[s] : B.exterior).add(im);
  }
  dress(B, { z0: ZC0 + 0.125, z1: ZC1 - 0.125, h: H });
  dressRooms(B, placed); yard(B, PROP);
  S = 0; progress?.(); return B;
}
export { PROP, M as MAT, setPartOpen, breakPart };
