// Leopoldovská vzbura — Kapitola 7 „Zabarikádovaní“: the floor of the Hrad the unit runs through. Metres, y up; the way in is
// from the staircase at z = 5 and leads toward −Z:
//   staircase → corridor A with cells and barricade B1 → cross corridor B (washroom, common room) → narrow corridor C →
//   the lobby E in front of the barricaded door → the last room F.
// Walls are boxes merged per material, UVs in metres, so one baked plaster runs through the whole house with its dado level.
import { THREE, scene, clamp } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { addCollider, collide, colliders } from './world.js';
import { roomMaterials, furnish, writings } from './chodby_rooms.js';
import { flatPanes } from './panes.js';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const CEIL_H = 3.2, T = 0.4;
export const DOOR = { x: 10.5, z: -43.6, w: 1.06, h: 2.08, half: 2.2, depth: 0.445 };      // the barricaded door (front face of its wall)
let seed = 1990328;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
export const world = new THREE.Group(); scene.add(world);

/* ───────────── Materials ───────────── */
export const M = {};
function std(name, set, { color = '#ffffff', rep = 1, normal = 1, rough = 1, metal = 0, env = 1, extra = {} } = {}) {
  const c = (t) => { const x = t.clone(); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(rep, rep); return x; };
  void c;                        // (render-target textures cannot be cloned: repeats go into the UVs instead)
  const m = new THREE.MeshStandardMaterial({ name, color, roughness: rough, metalness: metal, envMapIntensity: env, ...extra });
  if (set) { m.map = set.alb; m.normalMap = set.nrm; m.normalScale.set(normal, normal); m.roughnessMap = set.orm; m.aoMap = set.orm; m.aoMapIntensity = 1; }
  return M[name] = m;
}
export function makeMaterials(S) {
  std('wall', S.plaster, { color: '#dfe3e6' }); std('raw', S.raw); std('brick', S.brick); std('mortar', S.raw, { color: '#b5aa96' }); std('floor', S.floor); std('ceil', S.ceil);
  std('doorCream', S.gloss, { color: '#cdb872', normal: 0.6 }); std('cellDoor', S.paint, { color: '#5d6350' }); std('frame', S.paint, { color: '#5a4a2e' });
  std('green', S.paint, { color: '#4c5a47' }); std('greyPaint', S.paint, { color: '#8b8d86' }); std('wood', S.wood, { color: '#ffffff' }); std('woodPale', S.wood, { color: '#ffe2b0' });
  M.woodPale.color.multiplyScalar(2.1);
  std('rust', S.rust); std('tick', S.ticking, { extra: { side: THREE.DoubleSide } }); std('iron', S.rust, { color: '#8d8f92' });
  std('blanket', S.ticking, { color: '#6a5a48', extra: { side: THREE.DoubleSide } }); M.blanket.map = null; std('black', null, { color: '#0c0b0a', rough: 0.9 });
  std('porcelain', null, { color: '#b9b6a8', rough: 0.25 }); std('paper', null, { color: '#b8b19c', rough: 0.95, extra: { side: THREE.DoubleSide } });
  std('glassOn', null, { color: '#fff3d2', rough: 0.4, extra: { emissive: new THREE.Color('#ffdf9c'), emissiveIntensity: 2.6 } });
  std('glassOff', null, { color: '#8d8b80', rough: 0.3 }); roomMaterials(M, rnd);
  return M;
}

/* ───────────── Geometry helpers: everything static is collected per material and merged at the end ───────────── */
const bag = {};
const SCALE = { wall: [1 / 6.4, 1 / 3.2], floor: [1 / 2.4, 1 / 2.4], ceil: [1 / 3, 1 / 3], raw: [1, 1], tick: [1 / 0.9, 1 / 0.9], tile: [1 / 0.6, 1 / 0.6] };
/** UVs in metres from the box's own faces (world position, so neighbours continue), scaled to the material's tile. */
export function metreUV(g, mat, at = null) {
  const [su, sv] = SCALE[mat] || [1, 1], p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + (at?.x || 0), y = p.getY(i) + (at?.y || 0), z = p.getZ(i) + (at?.z || 0), ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay > ax && ay > az) uv.setXY(i, x * su, z * (mat === 'wall' ? su : sv)); else if (ax > az) uv.setXY(i, z * su, y * sv); else uv.setXY(i, x * su, y * sv);
  }
  return g;
}
function put(g, mat) { (bag[mat] ||= []).push(g.index ? g.toNonIndexed() : g); }
export function box(mat, x0, y0, z0, x1, y1, z1) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); put(metreUV(g, mat), mat);
}
/** A free-standing part: geometry in its own frame, placed by a matrix, merged. */
function part(mat, g, m) { metreUV(g, mat); g.applyMatrix4(m); put(g, mat); }
const solid = (x0, z0, x1, z1, y0 = 0, y1 = CEIL_H) => addCollider(V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), V((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2), 0);
export const off = (c) => { if (!c) return; c.maxY = -9; c.minY = -10; c.off = true; };
export const on = (c) => { c.maxY = c.c.y + c.h.y; c.minY = c.c.y - c.h.y; c.off = false; };

/** A wall along x or z at `at` (centre line), from a to b, with openings [{ c: centre, w, h, sill }]. */
function wall(axis, at, a, b, holes = [], t = T) {
  const hs = holes.slice().sort((p, q) => p.c - q.c);
  const B = (p, q, y0, y1) => { if (q - p < 0.01) return; if (axis === 'x') box('wall', p, y0, at - t / 2, q, y1, at + t / 2); else box('wall', at - t / 2, y0, p, at + t / 2, y1, q); };
  const C = (p, q) => { if (q - p < 0.01) return; if (axis === 'x') solid(p, at - t / 2, q, at + t / 2); else solid(at - t / 2, p, at + t / 2, q); };
  let from = a;
  for (const h of hs) {
    const l = h.c - h.w / 2, r = h.c + h.w / 2;
    B(from, l, 0, CEIL_H); C(from, l); B(l, r, h.h, CEIL_H); if (h.sill) B(l, r, 0, h.sill);
    from = r;
  }
  B(from, b, 0, CEIL_H); C(from, b);
}
/* the steel lining of a doorway; dir = axis the wall runs along */
function lining(axis, at, h, t = T, mat = 'frame') {
  const l = h.c - h.w / 2, r = h.c + h.w / 2, k = 0.055, d = t / 2 + 0.025;
  const B = (p, q, y0, y1) => (axis === 'x' ? box(mat, p, y0, at - d, q, y1, at + d) : box(mat, at - d, y0, p, at + d, y1, q));
  B(l - 0.02, l + k, 0, h.h + 0.02); B(r - k, r + 0.02, 0, h.h + 0.02); B(l - 0.02, r + 0.02, h.h - k, h.h + 0.02);
}
const slab = (x0, z0, x1, z1) => { box('floor', x0, -0.1, z0, x1, 0, z1); box('ceil', x0, CEIL_H, z0, x1, CEIL_H + 0.1, z1); };

/* ───────────── Doors that move ───────────── */
export const doors = {};
/** A steel leaf hung in an opening: hinge at `hx, hz`, closed it runs toward `ang`; opens by `swing` rad. */
function leaf(id, { hx, hz, w, h, ang, swing, open = 0, mat = 'cellDoor', hatch = true, bolts = true }) {
  const g = new THREE.Group(); g.position.set(hx, 0, hz); world.add(g);
  const add = (m, geo, x, y, z) => { const o = new THREE.Mesh(metreUV(geo, m), M[m]); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  add(mat, new RoundedBoxGeometry(w - 0.02, h - 0.03, 0.05, 2, 0.006), w / 2, h / 2, 0);
  for (const s of [-1, 1]) {
    add(mat, new THREE.BoxGeometry(w - 0.06, 0.05, 0.012), w / 2, 0.12, s * 0.03); add(mat, new THREE.BoxGeometry(w - 0.06, 0.05, 0.012), w / 2, h - 0.12, s * 0.03);
    for (const x of [0.05, w - 0.07]) add(mat, new THREE.BoxGeometry(0.05, h - 0.2, 0.012), x, h / 2, s * 0.03);
  }
  if (hatch) { add(mat, new THREE.BoxGeometry(0.3, 0.17, 0.03), w / 2, 1.12, 0.035); add('iron', new THREE.CylinderGeometry(0.03, 0.03, 0.07, 16).rotateX(Math.PI / 2), w / 2, 1.55, 0); }
  if (bolts) for (const y of [0.75, 1.35]) add('iron', new THREE.BoxGeometry(0.2, 0.035, 0.03), w - 0.13, y, 0.045);
  add('iron', new THREE.CylinderGeometry(0.011, 0.011, 0.12, 10).rotateZ(Math.PI / 2), w - 0.1, 1.02, 0.07);
  const c = V(hx + Math.cos(ang) * w / 2, h / 2, hz - Math.sin(ang) * w / 2);
  const col = addCollider(c, V(w / 2, h / 2, 0.05), ang);
  const d = doors[id] = { id, g, ang, swing, k: open, want: open, col, w, c, speed: 3.2, set(v, speed) { this.want = v; if (speed) this.speed = speed; }, isOpen() { return this.k > 0.5; } };
  if (open > 0.5) off(col);
  weld(g); g.rotation.y = ang + swing * open;
  return d;
}
export function updateDoors(dt) {
  for (const d of Object.values(doors)) {
    if (d.k === d.want) continue;
    d.k = d.want > d.k ? Math.min(d.want, d.k + d.speed * dt) : Math.max(d.want, d.k - d.speed * dt);
    d.g.rotation.y = d.ang + d.swing * d.k * (2 - d.k);
    const o = d.k > 0.35; if (o !== !!d.col.off) { (o ? off : on)(d.col); navDirty(d.c.x, d.c.z, 1.6); }
  }
}

/* ───────────── Furniture (each returns a group: pieces of a barricade move) ───────────── */
const MESH = (g, mat, geo, x = 0, y = 0, z = 0, r = null) => { const m = new THREE.Mesh(metreUV(geo, mat), M[mat]); m.position.set(x, y, z); if (r) m.rotation.set(...r); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
const tube = (r, l) => new THREE.CylinderGeometry(r, r, l, 8);
export const make = {
  bunk() {                       // a two-tier prison bed: tube frame, wire bases
    const g = new THREE.Group();
    for (const x of [-0.97, 0.97]) { for (const z of [-0.38, 0.38]) MESH(g, 'green', tube(0.021, 1.62), x, 0.81, z); for (const y of [0.45, 0.72, 1.28, 1.58]) MESH(g, 'green', tube(0.015, 0.76), x, y, 0, [Math.PI / 2, 0, 0]); for (const z of [-0.13, 0.13]) MESH(g, 'green', tube(0.009, 0.3), x, 1.43, z); }
    for (const y of [0.4, 1.2]) {
      for (const z of [-0.38, 0.38]) MESH(g, 'green', new THREE.BoxGeometry(1.94, 0.045, 0.028), 0, y, z);
      for (let i = 0; i < 12; i++) MESH(g, 'iron', new THREE.BoxGeometry(0.03, 0.004, 0.76), -0.88 + i * 0.16, y, 0);
      for (let i = 0; i < 4; i++) MESH(g, 'iron', new THREE.BoxGeometry(1.94, 0.004, 0.025), 0, y + 0.004, -0.24 + i * 0.16);
    }
    return g;
  },
  mattress() {
    const g = new THREE.Group(), b = new RoundedBoxGeometry(1.86, 0.13, 0.76, 6, 0.05), p = b.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, p.getY(i) * (0.85 + 0.3 * Math.sin(x * 5.1) * Math.sin(z * 7 + 1)) + 0.03 * Math.sin(x * 2.2 + 0.6)); }
    b.computeVertexNormals(); MESH(g, 'tick', b); return g;
  },
  locker(mat = 'greyPaint') {
    const g = new THREE.Group(); MESH(g, mat, new RoundedBoxGeometry(0.62, 1.78, 0.48, 2, 0.008), 0, 0.89, 0);
    for (const s of [-1, 1]) { MESH(g, mat, new THREE.BoxGeometry(0.285, 1.64, 0.014), s * 0.149, 0.9, 0.245); for (let i = 0; i < 4; i++) MESH(g, 'black', new THREE.BoxGeometry(0.13, 0.008, 0.004), s * 0.149, 1.5 + i * 0.03, 0.254); MESH(g, 'iron', new THREE.BoxGeometry(0.014, 0.08, 0.02), s * 0.03, 0.95, 0.262); }
    return g;
  },
  table() { const g = new THREE.Group(); MESH(g, 'wood', new RoundedBoxGeometry(1.4, 0.035, 0.74, 2, 0.006), 0, 0.76, 0); for (const x of [-0.62, 0.62]) for (const z of [-0.3, 0.3]) MESH(g, 'green', tube(0.018, 0.75), x, 0.375, z); for (const z of [-0.3, 0.3]) MESH(g, 'green', new THREE.BoxGeometry(1.24, 0.04, 0.02), 0, 0.71, z); return g; },
  stool() { const g = new THREE.Group(); MESH(g, 'wood', new THREE.CylinderGeometry(0.17, 0.17, 0.03, 20), 0, 0.45, 0); for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.78; MESH(g, 'green', tube(0.012, 0.45), Math.cos(a) * 0.13, 0.22, Math.sin(a) * 0.13, [Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12]); } return g; },
  bench() { const g = new THREE.Group(); MESH(g, 'wood', new RoundedBoxGeometry(1.9, 0.04, 0.3, 2, 0.006), 0, 0.45, 0); for (const x of [-0.75, 0.75]) MESH(g, 'wood', new THREE.BoxGeometry(0.05, 0.43, 0.26), x, 0.215, 0); return g; },
  plank(l = 1.6) { const g = new THREE.Group(); MESH(g, 'wood', new THREE.BoxGeometry(l, 0.028, 0.15)); return g; },
  shield() { return null; },
};
/** One mesh per material instead of one per rail and leg: a bunk is 30 draw calls otherwise, and every one again for the shadow. */
function weld(g) {
  if (g.userData.welded) return g; g.userData.welded = true;
  g.updateMatrixWorld(true); const inv = g.matrixWorld.clone().invert(), by = new Map();
  g.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material)) { const k = o.material.uuid + o.castShadow + o.receiveShadow; (by.get(k) || by.set(k, []).get(k)).push(o); } });
  for (const list of by.values()) {
    if (list.length < 2) continue;
    const geo = mergeGeometries(list.map((o) => { const q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(n)) q.deleteAttribute(n); return q.applyMatrix4(inv.clone().multiply(o.matrixWorld)); }));
    if (!geo) continue;
    const m = new THREE.Mesh(geo, list[0].material); m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; list.forEach((o) => o.removeFromParent()); g.add(m);
  }
  return g;
}
/** Which part of the house a point is in, and which parts can be seen from there (the rest is not drawn). */
const zone = (x, z) => (z > -24.2 ? 'A' : z < -43.5 ? 'L' : z > -27.3 ? 'B' : x > 8.3 ? 'C' : x < -7 ? 'W' : 'D');
const SEES = { A: 'ABD', B: 'ABCDWL', C: 'BCL', D: 'ABD', W: 'BW', L: 'BCL' };
export function cullHouse(eye, lastOpen, people) {
  const here = zone(eye.x, eye.z), seen = SEES[here], shut = (k) => k !== here && ((k === 'D' && doors.dayL.k < 0.02 && doors.dayR.k < 0.02) || (k === 'W' && doors.wash.k < 0.02)), ok = (x, z) => { const k = zone(x, z); return seen.includes(k) && !shut(k) && (k !== 'L' || lastOpen || zone(eye.x, eye.z) === 'L'); };
  for (const g of world.children) if (g.isGroup && g.userData.welded && (g.position.x || g.position.z)) g.visible = !g.userData.gone && ok(g.position.x, g.position.z);
  for (const m of people) if (m.state !== 'gone') { m.p.root.visible = ok(m.pos.x, m.pos.z); if (m.club) m.club.visible = m.p.root.visible; }
}
/** Stools have no collider: whoever walks the paths may brush past them; the player steps over (src/chodby_step.js). */
export const stools = [];
/** How high one gets who treads on a piece `top` metres high; null: too high to climb. A table on its side is a leg swung over the edge, not a stand on it. */
const tread = (kind, top, tipped) => (kind === 'mattress' ? { h: 0.13, k: 'soft' } : top > 0.85 ? null : { h: tipped && kind === 'table' ? top * 0.6 : top, k: kind === 'locker' ? 'metal' : 'wood' });
/** Put a piece somewhere; `col` = [w, h, d] of its collider in its own frame (none when omitted). */
export function place(kind, x, y, z, ry = 0, { rx = 0, rz = 0, col = null, arg } = {}) {
  const g = make[kind](arg); g.position.set(x, y, z); g.rotation.set(rx, ry, rz, 'YXZ'); world.add(g); weld(g);
  if (col && (rx || rz)) {          // turned over: the box of what really lies there (legs and all), not of the piece as it stood
    g.rotation.y = 0; g.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(g), c = b.getCenter(V()), h = b.getSize(V()).multiplyScalar(0.5), dx = c.x - x, dz = c.z - z; g.rotation.y = ry; g.updateMatrixWorld(true); const top = b.max.y;
    h.y = Math.max(h.y, 0.24);          // (a bench on its side is 30 cm high: that counted as a step, and everybody walked through it, one boot in the air)
    g.userData.col = addCollider(V(x + dx * Math.cos(ry) + dz * Math.sin(ry), h.y, z - dx * Math.sin(ry) + dz * Math.cos(ry)), h, ry); g.userData.col.tread = tread(kind, top, true);
  } else if (col) { g.userData.col = addCollider(V(x, col[1] / 2, z), V(col[0] / 2, col[1] / 2, col[2] / 2), ry); g.userData.col.tread = tread(kind, col[1], false); }
  if (kind === 'stool' && y < 0.3) stools.push({ g, x, z });
  return g;
}
/** A mattress on the floor: people go round it (the collider is higher than it looks, whatever is lower than a step does not count). */
const PAD = { col: [1.86, 0.5, 0.76] };
/** Taken out of the picture for good (cullHouse would show it again). */
export const hideAway = (g) => { g.userData.gone = true; g.visible = false; };

/* ───────────── The house ───────────── */
export const EXIT = { c: 3.55, w: 1.35, h: 2.3 };         // the side door of the staircase hall: a passage round the corner, down to the yard
export const lamps = [];
function lamp(x, z, lit = true, flicker = 0) {
  const m = new THREE.Matrix4();
  part('iron', new THREE.CylinderGeometry(0.075, 0.09, 0.05, 20), m.makeTranslation(x, CEIL_H - 0.025, z));
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 12, 0, 7, 0.5, 2.7), lit ? M.glassOn.clone() : M.glassOff); glass.position.set(x, CEIL_H - 0.13, z); world.add(glass);
  if (lit) lamps.push({ x, z, y: CEIL_H - 0.35, flicker, glass, k: 1, on: true, ph: rnd() * 9 });
}
export const papers = [];
const windows = [];               // where the panes are: a charge near by, or one thrown into them, breaks them (panes.js)
export const pieces = {};         // the barricades' movable furniture
export function buildHouse() {
  windows.length = 0;
  for (const c of colliders) off(c); colliders.length = 0;          // (world.js puts the yard's crate in the middle)
  // floors and ceilings
  slab(-2.6, 0, 2.6, 5.2); slab(-1.9, -24, 1.9, 0); slab(-6.2, -21.6, -1.9, -1.4); slab(1.9, -21.6, 6.2, -1.4); slab(-13.4, -27.4, 13.4, -23.6);
  slab(-5.4, -37.4, 5.4, -27.4); slab(-13.4, -33.4, -6.6, -27.4); slab(8.6, -38, 12.4, -27.4); slab(7, -44.05, 14, -38); slab(5.2, -52.4, 15.8, -44.05);
  // staircase hall S
  wall('z', -2.4, 0, 5.2); wall('z', 2.4, 0, 5.2, [EXIT]); lining('z', 2.4, EXIT); wall('x', 5.0, -2.6, 2.6);
  const gate = { c: 0, w: 1.7, h: 2.4 }; wall('x', 0, -2.6, 2.6, [gate]); lining('x', 0, gate);
  { const m = new THREE.Matrix4(); for (let i = 0; i < 9; i++) part('floor', new THREE.BoxGeometry(1.5, 0.17, 0.3), m.makeTranslation(-1.45, 0.085 + i * 0.17, 2.2 + i * 0.3)); solid(-2.2, 2.05, -0.7, 5, 0, 1.6);
    for (let i = 0; i < 9; i += 2) part('green', tube(0.014, 0.95), m.makeTranslation(-0.72, 0.6 + i * 0.17, 2.2 + i * 0.3)); }
  // the barred gate of the corridor, torn open
  for (const s of [-1, 1]) { const g = new THREE.Group(); for (let i = 0; i < 7; i++) MESH(g, 'green', tube(0.011, 2.25), s * -(0.06 + i * 0.12), 1.2, 0); for (const y of [0.1, 0.85, 1.5, 2.3]) MESH(g, 'green', new THREE.BoxGeometry(0.8, 0.045, 0.02), s * -0.42, y, 0); g.position.set(s * 0.82, 0, -0.18); g.rotation.y = s * -(Math.PI / 2 + (s > 0 ? 0.12 : 0.34)) * -1; world.add(g); }
  // corridor A and its cells: 5 a side, 4 m each
  const zc = [-3.5, -7.5, -11.5, -15.5, -19.5], cellDoor = (c) => ({ c, w: 0.88, h: 2.02 });
  const west = zc.map(cellDoor), east = zc.map(cellDoor);
  wall('z', -1.7, -24, 0, west); wall('z', 1.7, -24, 0, east);
  for (const h of west) lining('z', -1.7, h); for (const h of east) lining('z', 1.7, h);
  const openW = [0, 0, 1, 1, 1], openE = [0, 1, 0, 1, 0];
  zc.forEach((z, i) => {
    leaf('w' + i, { hx: -1.45, hz: z + 0.42, w: 0.84, h: 2.0, ang: Math.PI / 2, swing: -2.92 + rnd() * 0.5, open: openW[i] });
    leaf('e' + i, { hx: 1.45, hz: z + 0.42, w: 0.84, h: 2.0, ang: Math.PI / 2, swing: 2.92 - rnd() * 0.5, open: openE[i] });
  });
  const crawl = { c: -3.7, w: 1.9, h: 2.35 };        // the hole the inmates broke from cell to cell
  for (const [x0, x1, s] of [[-6.2, -1.9, -1], [1.9, 6.2, 1]]) {
    for (let i = 0; i <= 5; i++) wall('x', -1.5 - i * 4, x0, x1, s < 0 && i === 3 ? [crawl] : [], 0.2);
    wall('z', s * 6.0, -21.6, -1.4);
    zc.forEach((z) => { windows.push({ c: V(s * 5.778, 2.275, z), n: V(-s, 0, 0), w: 0.9, h: 0.65 }); box('dusk', s * 5.79 - 0.012, 1.95, z - 0.45, s * 5.79 + 0.012, 2.6, z + 0.45); const m = new THREE.Matrix4(); for (let i = 0; i < 6; i++) part('green', tube(0.012, 0.7), m.makeTranslation(s * 5.76, 2.27, z - 0.375 + i * 0.15)); });
  }
  raggedHole(crawl.c, -13.5); solid(crawl.c - 0.95, -13.6, crawl.c - 0.5, -13.4); solid(crawl.c + 0.5, -13.6, crawl.c + 0.95, -13.4);      // (the edge itself: chodby_brick.js)
  // cross corridor B
  wall('x', -23.8, -13.4, -1.9); wall('x', -23.8, 1.9, 13.4); wall('z', -13.2, -33.4, -23.6); wall('z', 13.2, -27.4, -23.6);
  const dDay = { c: 0, w: 1.7, h: 2.15 }, dWash = { c: -10, w: 0.95, h: 2.05 };
  wall('x', -27.2, -13.4, 13.4, [dWash, dDay, { c: 10.5, w: 3.0, h: 2.95 }]); lining('x', -27.2, dDay); lining('x', -27.2, dWash);
  leaf('dayL', { hx: -0.8, hz: -27.1, w: 0.79, h: 2.09, ang: 0, swing: 1.65, mat: 'greyPaint', hatch: false }); leaf('dayR', { hx: 0.8, hz: -27.1, w: 0.79, h: 2.09, ang: Math.PI, swing: -1.6, mat: 'greyPaint', hatch: false });
  leaf('wash', { hx: -10.42, hz: -27.1, w: 0.85, h: 1.99, ang: 0, swing: 1.5, mat: 'greyPaint', hatch: false });
  // the common room and the washroom
  wall('z', -5.2, -37.4, -27.4); wall('z', 5.2, -37.4, -27.4); wall('x', -37.2, -5.4, 5.4); wall('z', -6.8, -33.4, -27.4); wall('x', -33.2, -13.4, -6.6);
  for (const x of [-3, 0, 3]) { windows.push({ c: V(x, 1.95, -36.98), n: V(0, 0, 1), w: 1.2, h: 1.3 }); box('dusk', x - 0.6, 1.3, -37.0, x + 0.6, 2.6, -36.98); const m = new THREE.Matrix4(); for (let i = 0; i < 8; i++) part('green', tube(0.012, 1.35), m.makeTranslation(x - 0.52 + i * 0.15, 1.95, -36.95)); }
  { const m = new THREE.Matrix4(); for (let i = 0; i < 5; i++) { part('porcelain', new RoundedBoxGeometry(0.5, 0.16, 0.38, 3, 0.05), m.makeTranslation(-12.8, 0.82, -28.6 - i * 0.8)); part('iron', tube(0.014, 0.16), m.makeTranslation(-12.95, 1.1, -28.6 - i * 0.8)); } solid(-13, -32.2, -12.5, -28.2, 0, 0.9); }
  // corridor C and the lobby E
  wall('z', 8.8, -38, -27.4); wall('z', 12.2, -38, -27.4); wall('x', -37.8, 7, 8.6); wall('x', -37.8, 12.4, 14); wall('z', 7.2, -44.05, -37.6); wall('z', 13.8, -44.05, -37.6);
  // the wall with the barricaded door: only its ends are plain; the middle is src/chodby_wall.js
  const mid = DOOR.z - DOOR.depth / 2; wall('x', mid, 7, DOOR.x - DOOR.half, [], DOOR.depth); wall('x', mid, DOOR.x + DOOR.half, 14, [], DOOR.depth); wall('x', mid, 5.2, 7, [], DOOR.depth); wall('x', mid, 14, 15.8, [], DOOR.depth);
  // the last room F
  wall('z', 5.4, -52.4, -44.05); wall('z', 15.6, -52.4, -44.05); wall('x', -52.2, 5.2, 15.8);
  for (const x of [8, 13]) { windows.push({ c: V(x, 1.95, -51.98), n: V(0, 0, 1), w: 1.2, h: 1.3 }); box('dusk', x - 0.6, 1.3, -52.0, x + 0.6, 2.6, -51.98); const m = new THREE.Matrix4(); for (let i = 0; i < 8; i++) part('green', tube(0.012, 1.35), m.makeTranslation(x - 0.52 + i * 0.15, 1.95, -51.95)); }
  // conduits and a heating pipe under the ceiling
  { const m = new THREE.Matrix4(), rx = new THREE.Matrix4().makeRotationX(Math.PI / 2), rz = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
    for (const [x, y, z0, z1, r] of [[-1.4, 2.95, -23.6, 0, 0.032], [-1.42, 2.82, -23.6, 0, 0.018], [1.45, 2.75, -23.6, 0, 0.012], [9.08, 2.9, -38, -27.4, 0.032], [11.95, 2.7, -38, -27.4, 0.012]]) part('greyPaint', tube(r, z1 - z0), m.makeTranslation(x, y, (z0 + z1) / 2).multiply(rx));
    for (const [z, y, x0, x1, r] of [[-24.1, 2.95, -13, 13, 0.032], [-26.92, 2.75, -13, 9, 0.012]]) part('greyPaint', tube(r, x1 - x0), m.makeTranslation((x0 + x1) / 2, y, z).multiply(rz)); }

  // lamps: half of them dead, as everywhere that evening
  lamp(0, 2.8); lamp(0, -3.5, true, 1); lamp(0, -9.5, false); lamp(0, -15.5, true, 0); lamp(0, -21.5, false); lamp(-9, -25.5, true, 1); lamp(-3, -25.5, false); lamp(3.5, -25.5, true, 0); lamp(10.5, -25.5, false);
  lamp(-2, -31, true, 0); lamp(2.4, -34.5, false); lamp(-10, -30, false); lamp(10.5, -30.5, true, 2); lamp(10.5, -35.2, false); lamp(10.9, -41, true, 1); lamp(10.5, -48.5, true, 1);

  // ── barricade B1 across corridor A between the 3rd and the 4th cells
  const b1 = pieces.b1 = [];
  b1.push(place('bunk', -0.52, 0, -13.1, 0.04), place('bunk', 0.62, 0.02, -13.75, -0.1), place('mattress', -0.62, 0.95, -12.62, 0.05, { rx: 1.42 }), place('mattress', 0.62, 0.62, -12.72, -0.08, { rx: 1.25, rz: 0.12 }),
    place('locker', 0.95, 0, -14.35, 3.2), place('table', -0.55, 1.62, -13.2, 0.12, { rx: 3.02 }), place('stool', 0.7, 1.66, -13.6, 0.4, { rx: 1.2 }), place('bench', 0.1, 1.4, -13.35, 0.3, { rz: 0.16 }));
  pieces.b1col = addCollider(V(0, 0.95, -13.45), V(1.5, 0.95, 0.72), 0);
  // ── common room: tables behind the doors, overturned ones as cover
  pieces.day = [place('table', 0.1, 0.36, -28.1, 0.05, { rx: 1.5 }), place('locker', -0.55, 0, -28.05, 0.1)];
  pieces.dayCol = addCollider(V(0, 0.8, -28.05), V(0.95, 0.8, 0.3), 0);
  place('table', -2.6, 0.37, -31.6, 0.3, { rx: 1.55, col: [1.4, 0.8, 0.3] }); place('table', 2.3, 0.37, -32.8, -0.25, { rx: 1.55, col: [1.4, 0.8, 0.3] }); place('bench', 3.6, 0, -29.6, 1.4, { col: [1.9, 0.45, 0.3] }); place('bench', -3.9, 0.15, -34.6, 0.5, { rx: 1.57, col: [1.9, 0.45, 0.3] });
  place('locker', -4.7, 0, -30, 1.57, { col: [0.6, 1.78, 0.5], arg: 'green' }); place('locker', -4.7, 0, -30.7, 1.57, { col: [0.6, 1.78, 0.5], arg: 'green' }); place('stool', 0.8, 0.16, -34.2, 0, { rx: 1.4 }); place('stool', -1.2, 0, -33.4);
  // they slept and ate here for days: mattresses along the walls, a table still standing, the rest thrown about
  place('table', -0.6, 0, -36.2, 0.08, { col: [1.4, 0.78, 0.74] }); place('stool', -1.7, 0, -36.0, 0.6); place('stool', 0.5, 0, -36.5, 0.2); place('stool', -1.5, 0.16, -30.3, 0.9, { rx: 1.45 }); place('stool', 1.5, 0.16, -30.6, -0.7, { rx: 1.4 });
  place('mattress', 4.4, 0.08, -34.6, 0.06, PAD); place('mattress', 4.5, 0.08, -36.4, -0.12, PAD); place('mattress', -4.5, 0.08, -32.6, 0.1, PAD); place('mattress', 0.7, 0.08, -32.2, 0.8, PAD); place('bench', 1.6, 0.15, -35.1, -0.5, { rx: 1.57, col: [1.9, 0.45, 0.3] }); place('plank', -0.7, 0.03, -31.9, 0.7);
  // cells
  for (const [s, i] of [[-1, 2], [-1, 3], [-1, 4], [1, 1], [1, 3]]) {
    const z = zc[i], x = s * 5.35; place('bunk', x, 0, z - (i % 2 ? 0.6 : -0.7), Math.PI / 2, { col: [2, 1.6, 0.8] }); place('mattress', x, 0.5, z - (i % 2 ? 0.6 : -0.7), Math.PI / 2 + 0.05);
    if (i !== 2 || s > 0) place('locker', s * 2.3, 0, z - 1.55, s > 0 ? -1.57 : 1.57, { col: [0.62, 1.78, 0.48], arg: i % 2 ? 'green' : 'greyPaint' });
  }
  place('mattress', -4.2, 0.07, -10.4, 0.7, PAD); place('mattress', 3.6, 0.07, -8.4, 1.1, PAD); place('stool', -2.9, 0.16, -16.9, 0.3, { rx: 1.5 });
  // litter of the corridors
  place('stool', -0.9, 0.17, -5.4, 0.8, { rx: 1.45 }); place('mattress', 0.85, 0.08, -9.3, 1.35, PAD); place('bench', -7.4, 0.15, -24.4, 0.2, { rx: 1.57, col: [1.9, 0.45, 0.3] }); place('locker', 5.8, 0.24, -26.5, 0.12, { rx: -1.57 }); place('table', -5.0, 0, -26.4, 0.1, { col: [1.4, 0.78, 0.74] });
  addCollider(V(5.8, 0.24, -26.5), V(0.31, 0.24, 0.9), 0.12).tread = { h: 0.48, k: 'metal' };
  // ── lobby E: what stood in front of the door until the flash (planks, a table) and the last room's own barricade
  pieces.lobby = [place('table', 9.3, 0.36, -39.5, 0.15, { rx: 1.5 }), place('bench', 11.6, 0.3, -39.3, -0.3, { rx: 1.2 }), place('plank', 10.4, 0.5, -39.4, 0.2, { rz: 0.9 }), place('plank', 10.8, 0.4, -39.5, -0.5, { rz: -0.7 }), place('stool', 10.2, 0, -39.9), place('stool', 11.3, 0.2, -40.2, 0, { rx: 1.4 })];
  pieces.lobbyCol = addCollider(V(10.5, 0.45, -39.5), V(1.5, 0.45, 0.35), 0);
  place('locker', 13.25, 0, -40.0, -1.57, { col: [0.62, 1.78, 0.48] }); place('locker', 7.75, 0, -39.2, 1.57, { col: [0.62, 1.78, 0.48], arg: 'green' });
  place('table', 9.0, 0.37, -49.5, 0.12, { rx: 1.55, col: [1.4, 0.8, 0.3] }); place('table', 12.2, 0.37, -49.4, -0.16, { rx: 1.55, col: [1.4, 0.8, 0.3] }); place('bunk', 14.7, 0, -50.6, 1.57, { col: [2, 1.6, 0.8] }); place('bunk', 6.4, 0, -51.4, 0, { col: [2, 1.6, 0.8] }); place('mattress', 7.6, 0.08, -47.4, 0.4, PAD); place('mattress', 13.2, 0.08, -46.9, -1.2, PAD); place('stool', 13.9, 0, -48.6, 0.4); place('stool', 7.3, 0, -50, 1.1); place('bench', 6.2, 0, -46.6, 1.57, { col: [1.9, 0.47, 0.3] });
  scatterPaper(); furnish({ part, box, solid, tube, zc, rnd }); writings(world, zc, rnd);
  // behind the side door: a short passage that turns off to the yard; whoever is led out goes round its corner
  slab(2.6, 0.2, 4.9, 4.8); wall('x', 0.2, 2.6, 4.9); wall('x', 4.7, 2.6, 4.9); wall('z', 4.7, 0.2, 4.8); lamp(3.6, 1.6);
  // merge
  for (const [mat, list] of Object.entries(bag)) {
    const m = new THREE.Mesh(mergeGeometries(list), M[mat]); m.receiveShadow = true; m.castShadow = mat !== 'ceil' && mat !== 'floor'; m.name = 'S_' + mat; world.add(m); list.length = 0;
  }
  flatPanes(world, windows);
}
/* what fell out of the hole in the partition */
function raggedHole(x, z) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < 42; i++) { q.setFromEuler(e.set(rnd() * 0.6, rnd() * 6, rnd() * 0.6)); part(rnd() < 0.6 ? 'brick' : 'raw', new THREE.BoxGeometry(0.08 + rnd() * 0.2, 0.05, 0.06 + rnd() * 0.08), m.compose(V(x + (rnd() - 0.5) * 1.5, 0.03 + rnd() * 0.05, z + (rnd() - 0.5) * 1.8), q, V(1, 1, 1))); }
}
function scatterPaper() {
  const spots = [[0, -4, 1.3, 9], [0, -18, 1.3, 5], [0, -25.5, 11, 1.2], [0, -32, 4.5, 4], [10.5, -33, 1.3, 5], [10.5, -41, 2.6, 2]], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.21, 0.297).rotateX(-Math.PI / 2), M.paper, 150); let n = 0;
  for (const [x, z, a, b] of spots) for (let i = 0; i < 25; i++) { q.setFromEuler(e.set((rnd() - 0.5) * 0.1, rnd() * 6.3, (rnd() - 0.5) * 0.1)); mesh.setMatrixAt(n, m.compose(V(x + (rnd() - 0.5) * 2 * a, 0.008 + rnd() * 0.006, z + (rnd() - 0.5) * 2 * b), q, V(0.6 + rnd() * 0.6, 1, 0.6 + rnd() * 0.5))); mesh.setColorAt(n++, new THREE.Color().setHSL(0.11, 0.12, 0.35 + rnd() * 0.5)); }
  mesh.receiveShadow = true; mesh.layers.set(2); world.add(mesh);
}

/* ───────────── Navigation: a 25 cm grid, A* and a line of sight ───────────── */
const G = { x0: -14, z0: -53, c: 0.25, w: 124, h: 236 };
let free = null; const _p = V();
const cellFree = (i, j) => { _p.set(G.x0 + (i + 0.5) * G.c, 0, G.z0 + (j + 0.5) * G.c); const x = _p.x, z = _p.z; collide(_p, 0.3); return Math.abs(_p.x - x) + Math.abs(_p.z - z) < 1e-4 ? 1 : 0; };
export function buildNav() { free = new Uint8Array(G.w * G.h); for (let j = 0; j < G.h; j++) for (let i = 0; i < G.w; i++) free[j * G.w + i] = cellFree(i, j); }
export function navDirty(x, z, r) {
  if (!free) return; const a = (v, o) => Math.floor((v - o) / G.c);
  for (let j = Math.max(0, a(z - r, G.z0)); j <= Math.min(G.h - 1, a(z + r, G.z0)); j++) for (let i = Math.max(0, a(x - r, G.x0)); i <= Math.min(G.w - 1, a(x + r, G.x0)); i++) free[j * G.w + i] = cellFree(i, j);
}
const idx = (x, z) => [clamp(Math.floor((x - G.x0) / G.c), 0, G.w - 1), clamp(Math.floor((z - G.z0) / G.c), 0, G.h - 1)];
function nearFree(i, j) { if (free[j * G.w + i]) return [i, j]; for (let r = 1; r < 14; r++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue; const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < G.w && y < G.h && free[y * G.w + x]) return [x, y]; } return null; }
export function walkable(ax, az, bx, bz) { const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.12); for (let k = 0; k <= n; k++) { const [i, j] = idx(ax + (bx - ax) * k / Math.max(1, n), az + (bz - az) * k / Math.max(1, n)); if (!free[j * G.w + i]) return false; } return true; }
export function findPath(ax, az, bx, bz) {
  const s = nearFree(...idx(ax, az)), t = nearFree(...idx(bx, bz)); if (!s || !t) return null;
  const N = G.w * G.h, g = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), done = new Uint8Array(N), heap = [], S = s[1] * G.w + s[0], E = t[1] * G.w + t[0];
  const push = (k, f) => { let i = heap.length; heap.push([k, f]); while (i) { const p = (i - 1) >> 1; if (heap[p][1] <= heap[i][1]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][1] < heap[c][1]) c++; if (heap[c][1] >= heap[i][1]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return r[0]; };
  const hx = (k) => Math.hypot((k % G.w) - t[0], Math.floor(k / G.w) - t[1]); g[S] = 0; push(S, hx(S));
  while (heap.length) {
    const k = pop(); if (k === E) break; if (done[k]) continue; done[k] = 1; const i = k % G.w, j = (k / G.w) | 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if (!a && !b) continue; const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= G.w || y >= G.h) continue; const q = y * G.w + x; if (!free[q] || done[q]) continue;
      if (a && b && (!free[j * G.w + x] || !free[y * G.w + i])) continue; const c = g[k] + (a && b ? 1.414 : 1); if (c < g[q]) { g[q] = c; from[q] = k; push(q, c + hx(q)); }
    }
  }
  if (E !== S && from[E] < 0) return null;
  const raw = []; for (let k = E; k >= 0; k = from[k]) raw.push([G.x0 + ((k % G.w) + 0.5) * G.c, G.z0 + (((k / G.w) | 0) + 0.5) * G.c]); raw.reverse();
  const out = []; let i = 0; while (i < raw.length - 1) { let j = Math.min(raw.length - 1, i + 60); while (j > i + 1 && !walkable(raw[i][0], raw[i][1], raw[j][0], raw[j][1])) j--; out.push(raw[j]); i = j; }
  return out.length ? out : [raw[raw.length - 1]];
}
/** Is the straight line a → b clear of walls and furniture? */
export function sees(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  for (const c of colliders) {
    if (c.off) continue;
    const ox = a.x - c.c.x, oz = a.z - c.c.z, lx = ox * c.cos - oz * c.sin, lz = ox * c.sin + oz * c.cos, ex = dx * c.cos - dz * c.sin, ez = dx * c.sin + dz * c.cos;
    let t0 = 0, t1 = 1, hit = true;
    for (const [o, d, h] of [[lx, ex, c.h.x], [a.y - c.c.y, dy, c.h.y], [lz, ez, c.h.z]]) {
      if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) { hit = false; break; } continue; }
      let p = (-h - o) / d, q = (h - o) / d; if (p > q) [p, q] = [q, p]; t0 = Math.max(t0, p); t1 = Math.min(t1, q); if (t0 > t1) { hit = false; break; }
    }
    if (hit) return false;
  }
  return true;
}
export { collide, colliders, addCollider };
