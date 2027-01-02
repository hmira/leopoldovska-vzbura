// Level: the Leopoldov fortress from Blender — yaw-box colliders (spatially hashed), the rampart / ditch terrain,
// walk-in building volumes for the overhead cut-away, the target crate, character collision and a nav grid for the AI.
import { THREE, scene, renderer, clamp, CFG, canvasTex, rnd, sun, quality, qualityListeners } from './core.js';
import { patchSurface, surfaceClass } from './surface.js';
import { buildCorridors } from './corridors.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { inSquares } from './thrift.js';
import { glassPanes, paintedPanes } from './panes.js';

export const bulletTargets = [];
/* What stops a bullet has to be on one of these layers (or on 0), whatever layer it is drawn on: doors, grilles and barricades are drawn on 2 and 3, which no ray asked about, and
   bullets flew through them. SOLID: also what the player aims at. THIN: bars and rails, a bullet goes between them; the aim looks past them. */
export const SOLID_LAYER = 6, THIN_LAYER = 7;
export function stopsBullets(m, thin = false) { m.layers.enable(thin ? THIN_LAYER : SOLID_LAYER); if (!bulletTargets.includes(m)) bulletTargets.push(m); return m; }
const redraw = (m, l) => { const keep = m.layers.mask & 0b11100000; m.layers.set(l); m.layers.mask |= keep; };
export const glassMats = new Set();   // shared pane materials: props.js drives a faint warm interior glow through them
export const dynCol = new Map();      // dynamic part id → its collider (switched on / off by src/doors.js)
export const camBlockers = [];
// Colliders are yaw-only boxes: { c: centre, h: half size, cos, sin, maxY, mesh }. The prison's come from its COL_* nodes.
export const colliders = [];
// uniform grid over the map; each cell lists the colliders whose footprint (+1 m) overlaps it
const HASH = { x0: -400, z0: -400, cell: 8, n: 100, cells: new Map() };
function hashKey(i, j) { return j * HASH.n + i; }
function hashInsert(col) {
  const ex = Math.abs(col.h.x * col.cos) + Math.abs(col.h.z * col.sin) + 1, ez = Math.abs(col.h.x * col.sin) + Math.abs(col.h.z * col.cos) + 1;
  const i0 = Math.floor((col.c.x - ex - HASH.x0) / HASH.cell), i1 = Math.floor((col.c.x + ex - HASH.x0) / HASH.cell);
  const j0 = Math.floor((col.c.z - ez - HASH.z0) / HASH.cell), j1 = Math.floor((col.c.z + ez - HASH.z0) / HASH.cell);
  for (let j = Math.max(0, j0); j <= Math.min(HASH.n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(HASH.n - 1, i1); i++) {
    const k = hashKey(i, j); let l = HASH.cells.get(k); if (!l) HASH.cells.set(k, (l = [])); l.push(col);
  }
}
const NONE = [];
function near(x, z) {
  const i = Math.floor((x - HASH.x0) / HASH.cell), j = Math.floor((z - HASH.z0) / HASH.cell);
  if (i < 0 || j < 0 || i >= HASH.n || j >= HASH.n) return NONE;
  return HASH.cells.get(hashKey(i, j)) || NONE;
}
export const collidersNear = near;
// a level with storeys brings its own navigation (src/nav3.js); while it is set, every query below goes to it, with the height
let NAV3 = null;
export function setNav3(n) { NAV3 = n; }
export function addCollider(c, h, yaw, mesh) {
  const col = { c: c.clone(), h: h.clone(), cos: Math.cos(yaw), sin: Math.sin(yaw), maxY: c.y + h.y, minY: c.y - h.y, mesh };
  colliders.push(col); hashInsert(col);
  if (mesh) { bulletTargets.push(mesh); camBlockers.push(mesh); }
  return col;
}
export function toLocal(col, x, z) { const dx = x - col.c.x, dz = z - col.c.z; return [dx * col.cos - dz * col.sin, dx * col.sin + dz * col.cos]; }

/* ───────────── Fortress terrain: rampart slope + crest, the gate cut, dry ditch, counterscarp ─────────────
   The layout comes from the LAYOUT node Blender exports (Blender x/y; three.js z = −y). */
let LAY = null;
// the watchtowers on the six bastion points (three.js coordinates of the cabin floor)
export function towerPositions() {
  if (!LAY) return [];
  const hex = LAY.hex, cx = hex.reduce((a, p) => a + p[0], 0) / hex.length, cy = hex.reduce((a, p) => a + p[1], 0) / hex.length;
  return hex.map((p) => { const dx = p[0] - cx, dy = p[1] - cy, L = Math.hypot(dx, dy); return [p[0] + dx / L * 38, LAY.top_h + 9.8, -(p[1] + dy / L * 38)]; });
}
let HEXN = null;     // outward unit normals + a point per curtain edge
export const world = { bounds: [-60, -60, 60, 60] };      // three.js x0, z0, x1, z1
function inPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// signed distance outside the curtain hexagon in the "miter" metric (max over edge half-planes) — matches Blender's offset()
function hexF(x, y) {
  let f = -1e9;
  for (const [nx, ny, px, py] of HEXN) f = Math.max(f, nx * (x - px) + ny * (y - py));
  return f;
}
// the ground isn't level: Blender bakes a heightfield (cm, 1 m cells) of how the grass rolls; paved / built-on ground is 0
let HF = null;
function rollAt(bx, by) {
  if (!HF) return 0;
  const fx = (bx - HF.x0) / HF.res, fy = (by - HF.y0) / HF.res, i = Math.floor(fx), j = Math.floor(fy), n = HF.n;
  if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0;
  const tx = fx - i, ty = fy - j, d = HF.d, k = j * n + i;
  return ((d[k] * (1 - tx) + d[k + 1] * tx) * (1 - ty) + (d[k + n] * (1 - tx) + d[k + n + 1] * tx) * ty) * HF.unit;
}
function baseHeight(x, z, y) {
  const bx = x, by = -z;
  const fo = hexF(bx, by);
  if (fo < -LAY.pin_off) return 0;
  const g = LAY.gap;
  if (bx > g[0] && bx < g[1] && by > g[2] && by < g[3]) return y > LAY.tunnel[2] ? LAY.top_h : 0;
  const g2 = LAY.gap2;
  if (g2 && bx > g2[0] && bx < g2[1] && by > g2[2] && by < g2[3]) return y > LAY.tunnel[2] ? LAY.top_h : 0;
  if (inPoly(LAY.pout, bx, by)) return Math.min(LAY.top_h, (fo + LAY.pin_off) * LAY.top_h / (LAY.pin_off - LAY.top_off));
  if (fo < LAY.ditch) return LAY.ditch_z;
  if (fo < LAY.glacis) return LAY.ditch_z * (1 - (fo - LAY.ditch) / (LAY.glacis - LAY.ditch));
  return 0;
}
export function terrainHeight(x, z, y = 0) {
  if (!LAY) return 0;
  return baseHeight(x, z, y) + rollAt(x, -z);
}
// inside the fortress proper (inner yard, ramparts, bastion tops) — the AI stays in here
export function insideFortress(x, z) { return !LAY || inPoly(LAY.pout, x, -z); }
function setLayout(lay) {
  LAY = lay;
  HEXN = lay.hex.map((p, i) => {
    const q = lay.hex[(i + 1) % lay.hex.length], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy);
    return [dy / L, -dx / L, p[0], p[1]];
  });
  if (lay.hf) {
    const raw = atob(lay.hf.cm), d = new Int8Array(raw.length);
    for (let i = 0; i < raw.length; i++) d[i] = raw.charCodeAt(i) << 24 >> 24;
    HF = { x0: lay.hf.x0, y0: lay.hf.y0, res: lay.hf.res, n: lay.hf.n, d, unit: lay.hf.unit || 0.01 };
  }
  const b = lay.bounds;   // Blender x0, y0, x1, y1
  world.bounds = [b[0], -b[3], b[2], -b[1]];
}

export function groundHeightAt(x, z, y) {
  let h = terrainHeight(x, z, y);
  for (const c of near(x, z)) {
    if (c.maxY > y + 0.42) continue;
    const [lx, lz] = toLocal(c, x, z);
    if (Math.abs(lx) < c.h.x && Math.abs(lz) < c.h.z) h = Math.max(h, c.maxY);
  }
  return h;
}
// up: how high his feet already are, for who may step up on things (colliders with `tread`, src/chodby_step.js); everybody else goes round them
export function collide(p, r = CFG.radius, up = -1) {
  for (const c of near(p.x, p.z)) {
    if (up >= 0 && c.tread && c.tread.h - up < 0.3) continue;
    if (c.maxY <= p.y + 0.42 || c.minY > p.y + 1.9) continue;
    let [lx, lz] = toLocal(c, p.x, p.z);
    const cx = clamp(lx, -c.h.x, c.h.x), cz = clamp(lz, -c.h.z, c.h.z);
    const dx = lx - cx, dz = lz - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (r - d) / d; lx += dx * k; lz += dz * k; }
    else {
      const pen = [lx + c.h.x, c.h.x - lx, lz + c.h.z, c.h.z - lz]; const i = pen.indexOf(Math.min(...pen));
      if (i === 0) lx = -c.h.x - r; else if (i === 1) lx = c.h.x + r; else if (i === 2) lz = -c.h.z - r; else lz = c.h.z + r;
    }
    p.x = c.c.x + lx * c.cos + lz * c.sin;
    p.z = c.c.z - lx * c.sin + lz * c.cos;
  }
  const b = world.bounds; p.x = clamp(p.x, b[0], b[2]); p.z = clamp(p.z, b[1], b[3]);
}
/** Room for the swinging leg: how far (m, x and z) a man walking here would rather stand off the walls and furniture closer than r. Between two walls it comes out even. */
export function standOff(p, r, out) {
  out.x = out.z = 0;
  for (const c of near(p.x, p.z)) {
    if (c.maxY <= p.y + 0.25 || c.minY > p.y + 1.6) continue;
    const [lx, lz] = toLocal(c, p.x, p.z), dx = lx - clamp(lx, -c.h.x, c.h.x), dz = lz - clamp(lz, -c.h.z, c.h.z), d = Math.hypot(dx, dz);
    if (d >= r || d < 1e-4) continue; const k = (r - d) / d; out.x += (dx * c.cos + dz * c.sin) * k; out.z += (-dx * c.sin + dz * c.cos) * k;
  }
  return out;
}
// nothing solid between heights y0 and y1 within radius r of (x, z) — room to stand on a ledge
export function spaceFree(x, z, y0, y1, r = CFG.radius * 0.8) {
  for (const c of near(x, z)) {
    if (c.maxY <= y0 || c.minY >= y1) continue;
    const [lx, lz] = toLocal(c, x, z);
    if (Math.abs(lx) < c.h.x + r && Math.abs(lz) < c.h.z + r) return false;
  }
  return true;
}
/* A ledge to climb onto, straight ahead along (dx, dz) from p: the first point within reach whose ground stands
   0.2…1.55 m above the feet, deep enough to stand on (≥ 0.75 m) and with head room. → { edge, top, h, land } or null */
export function findLedge(p, dx, dz) {
  const ground = (d, y) => groundHeightAt(p.x + dx * d, p.z + dz * d, y);
  const yProbe = p.y + 1.15;                       // counts anything whose top is up to 1.57 m above the feet
  let edge = -1;
  for (let d = 0.2; d <= 0.95; d += 0.05) {
    const h = ground(d, yProbe) - p.y;
    if (h >= 0.2) { edge = d; break; }
  }
  if (edge < 0) return null;
  if (near(p.x + dx * (edge + 0.02), p.z + dz * (edge + 0.02)).some((c) => { const [lx, lz] = toLocal(c, p.x + dx * (edge + 0.02), p.z + dz * (edge + 0.02)); return c.car && Math.abs(lx) < c.h.x && Math.abs(lz) < c.h.z; })) {
    // a car is round: bumper, wing, a bonnet falling forward. What counts is where he ends up standing, and that nothing before it is much higher
    for (const q of [0.35, 0.45, 0.55]) {
      const at = (d) => ground(d, yProbe), t = at(edge + q), rise = t - p.y; if (rise < 0.2 || rise > 1.55) continue;
      let e = edge, ok = true; while (e < edge + q && at(e) < t - 0.3) e += 0.05;
      for (let d = 0.05; d <= q; d += 0.05) if (at(edge + d) > t + 0.2) ok = false;
      if (!ok || Math.abs(at(edge + q + 0.2) - t) > 0.4) continue;
      const land = new THREE.Vector3(p.x + dx * (edge + q), t, p.z + dz * (edge + q));
      if (!spaceFree(land.x, land.z, t + 0.42, t + 1.85) || !spaceFree(p.x + dx * Math.max(0.1, edge - 0.15), p.z + dz * Math.max(0.1, edge - 0.15), t + 0.2, t + 1.85, 0.05)) continue;
      return { edge: e, top: t, h: rise, land, dir: new THREE.Vector3(dx, 0, dz) };
    }
    return null;
  }
  const top = ground(edge + 0.02, yProbe);
  let thin = 0;     // a thin low wall (a sill, a barrier): flat on top for a short stretch, then the ground drops away — mantle over it
  for (const d of [0.15, 0.45, 0.75]) {
    const g = ground(edge + d, top + 0.3);
    if (Math.abs(g - top) <= 0.08) continue;
    if (g < top - 0.3 && d > 0.15 && top - p.y <= 1.3) { thin = d; break; }
    return null;
  }
  const h = top - p.y;
  if (h < 0.2 || h > 1.55) return null;
  const land = new THREE.Vector3(p.x + dx * (edge + (thin ? thin + 0.12 : 0.42)), top, p.z + dz * (edge + (thin ? thin + 0.12 : 0.42)));
  if (!spaceFree(land.x, land.z, top + 0.05, top + (thin ? 1.2 : 1.85))) return null;
  // nothing in the way just in front of the edge either (a wall too tall to count as ground, a beam overhead)
  const dn = Math.max(0.1, edge - 0.15);
  if (!spaceFree(p.x + dx * dn, p.z + dz * dn, p.y + 0.42, top + (thin ? 1.2 : 1.85), 0.05)) return null;
  if (thin && !spaceFree(p.x + dx * (edge + thin * 0.5), p.z + dz * (edge + thin * 0.5), top + 0.05, top + 1.2)) return null;
  return { edge, top, h, land, dir: new THREE.Vector3(dx, 0, dz) };
}
// A window grille was torn out: cut a hole of half-width hw and height y0..y1 into the wall colliders around (x, z)
export function carveHole(x, z, hw, y0, y1, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  for (const c of near(x, z).slice()) {
    if (c.maxY < -1e8) continue;
    if (Math.abs(c.cos * cs + c.sin * sn) < 0.98) continue;     // only walls running the same way
    const [lx, lz] = toLocal(c, x, z);
    if (Math.abs(lx) > c.h.x + 0.1 || Math.abs(lz) > c.h.z + 0.3 || c.maxY < y0 || c.minY > y1) continue;
    const maxY = c.maxY, minY = c.minY, yaw2 = Math.atan2(c.sin, c.cos);
    c.maxY = -1e9; c.minY = 1e9;
    const piece = (xa, xb, ya, yb) => {
      if (xb - xa < 0.02 || yb - ya < 0.02) return;
      const px = (xa + xb) / 2, dx = px * c.cos + 0 * c.sin, dz = -px * c.sin;
      addCollider(new THREE.Vector3(c.c.x + dx, (ya + yb) / 2, c.c.z + dz), new THREE.Vector3((xb - xa) / 2, (yb - ya) / 2, c.h.z), yaw2, null);
    };
    const a = Math.max(-c.h.x, lx - hw), b = Math.min(c.h.x, lx + hw);
    piece(-c.h.x, a, minY, maxY); piece(b, c.h.x, minY, maxY);
    piece(a, b, minY, Math.max(minY, y0)); piece(a, b, Math.min(maxY, y1), maxY);
  }
}
export function refreshNav(x, z, r, y) {
  if (NAV3) { NAV3.refresh(x, z, r, y); return; }
  if (!nav.free) return;
  COMP = null;
  const { x0, z0, cell, w, h } = nav;
  for (let j = Math.max(0, Math.floor((z - r - z0) / cell)); j <= Math.min(h - 1, Math.floor((z + r - z0) / cell)); j++) {
    for (let i = Math.max(0, Math.floor((x - r - x0) / cell)); i <= Math.min(w - 1, Math.floor((x + r - x0) / cell)); i++) {
      const cx = x0 + (i + 0.5) * cell, cz = z0 + (j + 0.5) * cell;
      nav.free[j * w + i] = insideFortress(cx, cz) && clearance(cx, cz) > 0.42 ? 1 : 0;
    }
  }
}
// distance from a point to the nearest obstacle you can't step over (for the nav grid)
// lying in the yard, low enough to step over but nobody walks through them: the grille torn out of a window, the mattress (x, z, radius)
const LOW = [[3.5, 4.13, 0.75], [-6, -4, 0.9], [7, 2, 0.5]];
/** something low was put there: everybody walks round it from now on */
export function lieLow(x, z, r) { LOW.push([x, z, r]); refreshNav(x, z, r + 0.7); }
/** is something low lying there (see LOW)? */
export const lowAt = (x, z, r = 0.3) => LOW.some(([a, b, q]) => Math.hypot(x - a, z - b) < q + r);
function clearance(x, z) {
  let best = 1e9;
  for (const c of near(x, z)) {
    if (c.maxY <= 0.42 || c.minY > 1.9 || c.navPass) continue;          // (a shut, unlocked door is no obstacle for the partner: he opens it)
    const [lx, lz] = toLocal(c, x, z);
    const dx = Math.max(Math.abs(lx) - c.h.x, 0), dz = Math.max(Math.abs(lz) - c.h.z, 0);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  for (const [a, b, r] of LOW) best = Math.min(best, Math.max(0, Math.hypot(x - a, z - b) - r));
  return best;
}

/* ───────────── Walk-in buildings: overhead cut-away ─────────────
   Upper storeys + roof of building X are the ENV_*__UP_X meshes; INT_X_* boxes are its ground-floor volume. While the
   overhead camera is on and the player stands inside X, those meshes go to layer 1: the view camera skips them, the
   sun's shadow camera still renders them, so the rooms keep their shade. */
const upMeshes = new Map();
const interiors = [];
const cullMeshes = [];   // { m, r2, indoor, culled, dead } — distant DYN doors/windows/bars/rails culled to slash draw calls
const highOnlyMeshes = [];   // heavy alpha-overdraw weeds/straw (~210k tris) shown on High only
const foliageMats = [];
qualityListeners.push((high) => {
  for (const m of highOnlyMeshes) m.visible = high;
});
let cullFrame = 0;
const _cullPos = new THREE.Vector3();
let cutaway = null;
sun.shadow.camera.layers.enable(1);
export function buildingAt(x, z, y) {
  for (const v of interiors) {
    if (y < v.minY - 0.5 || y > v.maxY) continue;
    const [lx, lz] = toLocal(v, x, z);
    if (Math.abs(lx) < v.h.x && Math.abs(lz) < v.h.z) return v.bid;
  }
  return null;
}
// top of the solid wall (from the colliders) at a point just inside a facade — soot plumes stop at the eaves
export function wallTopAt(x, z, y) {
  let top = -1;
  for (const c of near(x, z)) {
    if (c.minY > y || c.maxY < y) continue;
    const [lx, lz] = toLocal(c, x, z);
    if (Math.abs(lx) < c.h.x && Math.abs(lz) < c.h.z) top = Math.max(top, c.maxY);
  }
  return top;
}
// runtime dressing that belongs to an upper storey (soot on a facade, a banner) hides with it
export function addUpper(bid, mesh) {
  if (!upMeshes.has(bid)) upMeshes.set(bid, []);
  upMeshes.get(bid).push(mesh);
  if (cutaway === bid) mesh.layers.set(1);
}
// Pooled indoor lights (2 recycled shadowless PointLights instead of 8 — slashes NUM_POINT_LIGHTS in every fragment shader)
export const hallLights = [];
const HALL_LIGHTS = [
  { x: 41, base: 0.0, c: '#dfe8d0', flk: 0 }, { x: 48, base: 1.05, c: '#f7e7a0', flk: 0 }, { x: 55, base: 0.55, c: '#f4efc8', flk: 1 },
  { x: 62, base: 0.85, c: '#f2d68a', flk: 0 }, { x: 69, base: 0.3, c: '#e6efe0', flk: 2 },
];
function addHallLights() {
  for (let k = 0; k < 2; k++) {
    const l = new THREE.PointLight('#f4e6b0', 0, 18, 1.35);
    l.castShadow = false;
    scene.add(l); hallLights.push(l);
  }
}
// the ring has two: its first floor (walked in the south wing, volume ringU) and everything over it
const over = (bid) => (bid === 'ring' ? ['ring', 'ring2'] : bid === 'ringU' ? ['ring2'] : [bid]);
export function updateCutaway(pos, overhead) {
  const here = buildingAt(pos.x, pos.z, pos.y + 0.5);
  const inHall = here === 'cb', inOther = here !== null && !inHall;
  const tt = performance.now() / 1000;
  if (inHall && hallLights.length >= 2) {
    // Assign the 2 pooled indoor lights to the 2 nearest hall strip lights
    let i0 = 1, i1 = 3, d0 = 1e9, d1 = 1e9;
    for (let k = 0; k < HALL_LIGHTS.length; k++) {
      if (HALL_LIGHTS[k].base <= 0) continue;
      const d = Math.abs(HALL_LIGHTS[k].x - pos.x);
      if (d < d0) { i1 = i0; d1 = d0; i0 = k; d0 = d; } else if (d < d1) { i1 = k; d1 = d; }
    }
    [i0, i1].forEach((idx, slot) => {
      const h = HALL_LIGHTS[idx], l = hallLights[slot];
      let f = 1;
      if (h.flk === 1) f = Math.sin(tt * 31 + idx * 1.7) * Math.sin(tt * 7.3 + idx * 5.1) > 0.45 ? 0.12 : 1;
      else if (h.flk === 2) f = (Math.sin(tt * 3.1 + idx * 1.7) > 0.8 ? 0.0 : 1) * (0.8 + 0.2 * Math.sin(tt * 53));
      l.position.set(h.x, 3.0, -100 + (idx % 2 ? 1.8 : -1.8));
      l.color.set(h.c);
      l.intensity += (9 * h.base * f - l.intensity) * (f < 0.5 ? 0.6 : 0.2);
    });
  } else if (inOther && hallLights.length >= 2) {
    const offs = [0, 5.0];
    hallLights.forEach((l, k) => {
      l.position.set(pos.x + offs[k], pos.y + 2.5, pos.z);
      l.color.set('#f4e6b0');
      const tgt = (k ? 3.8 : 5.0) * (0.85 + 0.15 * Math.sin(tt * 17 + k * 2.1) * Math.sin(tt * 4.3 + k));
      l.intensity += (tgt - l.intensity) * 0.15;
    });
  } else {
    for (const l of hallLights) if (l.intensity > 0.01) l.intensity *= 0.82; else l.intensity = 0;
  }
  // Distance-cull distant DYN sub-meshes (runs on frame 0 and every 8th frame; safely respects doors.js broken-glass hiding)
  if (cullMeshes.length && (cullFrame++ % 8 === 0)) {
    const indoors = here !== null;
    for (let i = 0; i < cullMeshes.length; i++) {
      const c = cullMeshes[i];
      if (c.dead) continue;
      if (!c.m.visible && !c.culled) { c.dead = true; continue; } // hidden by gameplay (e.g. shattered glass) — never restore
      c.m.getWorldPosition(_cullPos);
      const dx = _cullPos.x - pos.x, dz = _cullPos.z - pos.z;
      const maxR2 = (c.indoor && !indoors) ? c.outR2 : c.r2;
      const show = (dx * dx + dz * dz) < maxR2;
      if (show === c.culled) { c.m.visible = show; c.culled = !show; }
    }
  }
  const bid = overhead ? buildingAt(pos.x, pos.z, pos.y + 0.5) : null;
  if (bid === cutaway) return;
  for (const u of over(cutaway)) for (const m of upMeshes.get(u) || []) redraw(m, 0);
  for (const u of over(bid)) for (const m of upMeshes.get(u) || []) redraw(m, 1);
  cutaway = bid;
}

/* ───────────── Ground plane for bullets / aiming (the visible yard is part of the prison mesh) ───────────── */
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), new THREE.MeshBasicMaterial());
ground.rotation.x = -Math.PI / 2; ground.visible = false; ground.name = 'ground'; ground.userData.surface = 'asphalt';
scene.add(ground); bulletTargets.push(ground);

/* ───────────── Prison mattresses thrown out into the yard: striped ticking, water stains, burns (UVs are in metres) ───────────── */
// ceilings and soffits came with a brown board texture whose 256-px tile read as a woven mat overhead. A ceiling in a
// Czechoslovak prison building is lime-washed plaster: off-white gone grey-ivory, brush laps, hairline cracks along the
// slab joints, brown tide-marked water stains where the roof leaked, flakes of wash gone. One tile = 2 × 2 m (the UVs).
function limewashCeiling() {
  const t = canvasTex(1024, 1024, (x, w, h) => {                     // (Math.random: the seeded rnd() lays out the level)
    x.fillStyle = '#d6d1c3'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {                                  // brush laps: long soft strokes, a few directions
      const a = (Math.random() < 0.7 ? 0.15 : 1.7) + (Math.random() - 0.5) * 0.3, L = 60 + Math.random() * 220, cx = Math.random() * w, cy = Math.random() * h;
      x.strokeStyle = `rgba(${Math.random() < 0.5 ? '120,112,95' : '250,248,240'},${0.025 + Math.random() * 0.035})`; x.lineWidth = 8 + Math.random() * 26;
      x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L); x.stroke();
    }
    for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '70,62,50' : '255,255,248'},${Math.random() * 0.07})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    const g0 = x.createLinearGradient(0, 0, w, h); g0.addColorStop(0, 'rgba(90,80,60,.06)'); g0.addColorStop(0.5, 'rgba(0,0,0,0)'); g0.addColorStop(1, 'rgba(60,55,45,.08)'); x.fillStyle = g0; x.fillRect(0, 0, w, h);   // smoke-yellowed unevenly
    for (let i = 0; i < 3; i++) {                                    // water stains: a pale centre, a brown tide line, rings inside
      const cx = Math.random() * w, cy = Math.random() * h, r = 50 + Math.random() * 120;
      for (let k = 0; k < 3; k++) {
        const rr = r * (1 - k * 0.22), g = x.createRadialGradient(cx, cy, rr * 0.7, cx, cy, rr);
        g.addColorStop(0, 'rgba(150,120,70,.03)'); g.addColorStop(0.88, `rgba(120,88,45,${0.18 - k * 0.04})`); g.addColorStop(1, 'rgba(120,88,45,0)');
        x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, rr * 1.15, rr * 0.85, Math.random() * 3, 0, 6.283); x.fill();
      }
    }
    for (let i = 0; i < 7; i++) {                                    // hairline cracks, wandering
      x.strokeStyle = `rgba(55,48,38,${0.35 + Math.random() * 0.3})`; x.lineWidth = 1 + Math.random(); x.beginPath();
      let px = Math.random() * w, py = Math.random() * h, a = Math.random() * 6.28; x.moveTo(px, py);
      for (let k = 0; k < 14; k++) { a += (Math.random() - 0.5) * 0.9; px += Math.cos(a) * 14; py += Math.sin(a) * 14; x.lineTo(px, py); }
      x.stroke();
    }
    for (let i = 0; i < 14; i++) {                                   // flaked wash: the grey render underneath, a lighter edge
      const cx = Math.random() * w, cy = Math.random() * h, r = 4 + Math.random() * 16;
      x.fillStyle = 'rgba(150,145,132,.85)'; x.beginPath(); x.ellipse(cx, cy, r, r * (0.5 + Math.random() * 0.5), Math.random() * 3, 0, 6.283); x.fill();
      x.strokeStyle = 'rgba(245,242,232,.6)'; x.lineWidth = 1.5; x.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function mattressTicking() {
  const t = canvasTex(256, 256, (x, w, h) => {                       // (Math.random: the seeded rnd() lays out the level)
    x.fillStyle = '#c9c6bb'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { x.fillStyle = i % 4 === 0 ? 'rgba(52,66,92,.85)' : 'rgba(80,96,120,.55)'; x.fillRect(i * 16 + 2, 0, i % 4 === 0 ? 6 : 3, h); }   // 16 stripes a metre
    for (let i = 0; i < 2500; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '60,50,35' : '255,255,245'},${Math.random() * 0.06})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1); }
    for (let i = 0; i < 5; i++) {                                    // brown water-stain tide marks
      const cx = Math.random() * w, cy = Math.random() * h, r = 20 + Math.random() * 50;
      const g = x.createRadialGradient(cx, cy, r * 0.5, cx, cy, r); g.addColorStop(0, 'rgba(110,85,50,.12)'); g.addColorStop(0.85, 'rgba(95,70,40,.3)'); g.addColorStop(1, 'rgba(95,70,40,0)');
      x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    for (let i = 0; i < 2; i++) {                                    // burn holes from the night: black, a scorched brown rim
      const cx = Math.random() * w, cy = Math.random() * h, r = 6 + Math.random() * 14;
      let g = x.createRadialGradient(cx, cy, r * 0.5, cx, cy, r * 2); g.addColorStop(0, 'rgba(70,45,20,.75)'); g.addColorStop(1, 'rgba(70,45,20,0)'); x.fillStyle = g; x.fillRect(cx - r * 2, cy - r * 2, r * 4, r * 4);
      g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, 'rgba(10,8,6,1)'); g.addColorStop(0.8, 'rgba(18,14,10,.9)'); g.addColorStop(1, 'rgba(18,14,10,0)'); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* ───────────── Target crate ───────────── */
// rough-sawn pine: grain that runs round knots, boards a shade apart, dark gaps between them; the frame and the diagonal
// brace a second, paler layer of boards with nail heads and their edges knocked pale and grey where they've been dragged
// (the old layout drew 20006 rnd() here; they are still drawn, so the seeded rest of the level doesn't move)
const crateH = canvasTex(1024, 1024, () => {});                                // height for the bump: gaps, grain, raised frame
const crateTex = canvasTex(1024, 1024, (x, w, h) => {
  for (let i = 0; i < 20006; i++) rnd();
  const R = Math.random, hx = crateH.image.getContext('2d');
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, w, h);
  const boards = (x0, y0, bw, bh, base, layerH) => {           // one layer of horizontal boards inside a rect
    const n = Math.max(1, Math.round(bh / (h / 6)));
    for (let b = 0; b < n; b++) {
      const by = y0 + (b * bh) / n, bH = bh / n, tone = (R() - 0.5) * 26, c = base.map((v) => Math.max(0, Math.min(255, v + tone)));
      x.fillStyle = `rgb(${c})`; x.fillRect(x0, by, bw, bH);
      hx.fillStyle = `rgb(${layerH},${layerH},${layerH})`; hx.fillRect(x0, by, bw, bH);
      const knots = [...Array(R() < 0.6 ? 1 + Math.floor(R() * 2) : 0)].map(() => [x0 + R() * bw, by + bH * (0.25 + R() * 0.5), 6 + R() * 10]);
      for (let g = 0; g < 26; g++) {                            // grain lines, bent round the knots
        const gy = by + 2 + R() * (bH - 4), a = 0.06 + R() * 0.16, dk = R() < 0.5;
        x.strokeStyle = dk ? `rgba(70,42,18,${a})` : `rgba(255,236,200,${a * 0.7})`; x.lineWidth = 0.6 + R() * 1.6;
        hx.strokeStyle = `rgba(${dk ? 0 : 255},${dk ? 0 : 255},${dk ? 0 : 255},${a * 0.5})`; hx.lineWidth = x.lineWidth;
        const ph = R() * 6, amp = 0.6 + R() * 1.5;
        for (const ctx of [x, hx]) {
          ctx.beginPath();
          for (let gx = x0; gx <= x0 + bw; gx += 6) {
            let yy = gy + Math.sin(gx * 0.011 + ph) * amp;
            for (const [kx, ky, kr] of knots) { const d = gx - kx, f = Math.exp(-(d * d) / (kr * kr * 9)); yy += Math.sign(gy - ky || 1) * f * kr * 1.6 * Math.exp(-Math.abs(gy - ky) / (kr * 3)); }
            gx === x0 ? ctx.moveTo(gx, yy) : ctx.lineTo(gx, yy);
          }
          ctx.stroke();
        }
      }
      for (const [kx, ky, kr] of knots) {                       // the knots: dark, ringed, a check split across one
        const g = x.createRadialGradient(kx, ky, 0, kx, ky, kr); g.addColorStop(0, 'rgba(55,30,12,.95)'); g.addColorStop(0.55, 'rgba(85,50,22,.7)'); g.addColorStop(1, 'rgba(85,50,22,0)');
        x.fillStyle = g; x.beginPath(); x.ellipse(kx, ky, kr * 1.3, kr * 0.8, 0, 0, 7); x.fill();
        hx.fillStyle = 'rgba(0,0,0,.35)'; hx.beginPath(); hx.ellipse(kx, ky, kr, kr * 0.6, 0, 0, 7); hx.fill();
      }
      x.fillStyle = 'rgba(25,15,6,.85)'; x.fillRect(x0, by, bw, 3);                  // the gap between boards
      hx.fillStyle = '#202020'; hx.fillRect(x0, by, bw, 4);
      x.fillStyle = 'rgba(255,240,210,.12)'; x.fillRect(x0, by + 3, bw, 2);
    }
  };
  boards(0, 0, w, h, [118, 80, 42], 120);
  // the frame: four boards round the face and one brace corner to corner, paler, sitting proud of the face
  const F = 68, frame = (fx, fy, fw, fh) => { x.save(); x.beginPath(); x.rect(fx, fy, fw, fh); x.clip(); hx.save(); hx.beginPath(); hx.rect(fx, fy, fw, fh); hx.clip(); boards(fx, fy, fw, fh, [184, 140, 84], 200); x.restore(); hx.restore(); };
  frame(0, 0, w, F); frame(0, h - F, w, F); frame(0, 0, F, h); frame(w - F, 0, F, h);
  x.save(); x.translate(w / 2, h / 2); x.rotate(Math.atan2(h, w)); hx.save(); hx.translate(w / 2, h / 2); hx.rotate(Math.atan2(h, w));
  x.beginPath(); x.rect(-w * 0.62, -F / 2, w * 1.24, F); x.clip(); hx.beginPath(); hx.rect(-w * 0.62, -F / 2, w * 1.24, F); hx.clip();
  boards(-w * 0.62, -F / 2, w * 1.24, F, [180, 136, 80], 200);
  x.fillStyle = 'rgba(20,12,5,.7)'; x.fillRect(-w, -F / 2, w * 2, 5); x.fillRect(-w, F / 2 - 5, w * 2, 5);
  x.restore(); hx.restore();
  for (const [ex, ey, ew, eh] of [[0, F - 2, w, 8], [0, h - F - 6, w, 8], [F - 2, 0, 8, h], [w - F - 6, 0, 8, h], [0, 0, w, 3], [0, h - 3, w, 3], [0, 0, 3, h], [w - 3, 0, 3, h]]) {
    x.fillStyle = 'rgba(25,15,6,.7)'; x.fillRect(ex, ey, ew, eh); hx.fillStyle = '#303030'; hx.fillRect(ex, ey, ew, eh);   // shadow line where the frame stands proud
  }
  for (const [nx, ny] of [[F / 2, F / 2], [w - F / 2, F / 2], [F / 2, h - F / 2], [w - F / 2, h - F / 2], [w / 2, F / 2], [w / 2, h - F / 2], [F / 2, h / 2], [w - F / 2, h / 2], [w * 0.3, h * 0.3], [w * 0.7, h * 0.7]]) {
    for (const o of [-12, 12]) {                                  // pairs of nail heads, a rust bloom round each
      const px = nx + o * 0.7 + (R() - 0.5) * 4, py = ny + o * 0.7 + (R() - 0.5) * 4;
      let g = x.createRadialGradient(px, py, 0, px, py, 10); g.addColorStop(0, 'rgba(90,45,20,.45)'); g.addColorStop(1, 'rgba(90,45,20,0)'); x.fillStyle = g; x.fillRect(px - 10, py - 10, 20, 20);
      x.fillStyle = '#3a3632'; x.beginPath(); x.arc(px, py, 3.6, 0, 7); x.fill(); x.fillStyle = 'rgba(200,195,185,.5)'; x.beginPath(); x.arc(px - 0.8, py - 0.8, 1.5, 0, 7); x.fill();
      hx.fillStyle = '#e8e8e8'; hx.beginPath(); hx.arc(px, py, 3.6, 0, 7); hx.fill();
    }
  }
  // wear: edges knocked pale and grey, dirt splashed up the bottom, the whole thing gone a little silver in the weather
  for (let i = 0; i < 700; i++) {
    const side = Math.floor(R() * 4), t = R(), d = Math.pow(R(), 3) * 26, px = side < 2 ? t * w : side === 2 ? d : w - d, py = side < 2 ? (side ? h - d : d) : t * h;
    x.fillStyle = `rgba(${R() < 0.5 ? '205,195,175' : '120,112,100'},${0.1 + R() * 0.3})`; x.fillRect(px, py, 1 + R() * 6, 1 + R() * 3);
  }
  let g = x.createLinearGradient(0, h, 0, h * 0.72); g.addColorStop(0, 'rgba(60,55,48,.6)'); g.addColorStop(1, 'rgba(60,55,48,0)'); x.fillStyle = g; x.fillRect(0, h * 0.72, w, h * 0.28);
  for (let i = 0; i < 260; i++) { const py = h - Math.pow(R(), 2) * h * 0.25; x.fillStyle = `rgba(45,40,34,${R() * 0.35})`; x.beginPath(); x.arc(R() * w, py, 0.8 + R() * 3, 0, 7); x.fill(); }
    crateH.needsUpdate = true;
  // stencilled in Slovak with black spray: soft overspray round the letters, the bridges of the stencil left bare
  const stencil = (txt, y, size) => {                       // (Math.random: the seeded rnd() lays out the level)
    const L = document.createElement('canvas'); L.width = w; L.height = 240;
    const q = L.getContext('2d');
    q.font = `700 ${size}px "Arial Narrow", Arial, sans-serif`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillStyle = '#000';
    q.fillText(txt, w / 2, 120);
    q.globalCompositeOperation = 'destination-out';
    const tw = q.measureText(txt).width, n = [...txt].length;
    for (let k = 0; k < n; k++) { const bx = w / 2 - tw / 2 + (k + 0.5) * tw / n; q.fillRect(bx - 3, 0, 6, 120 - size * 0.08); q.fillRect(bx - 3, 120 + size * 0.1, 6, 120); }   // stencil bridges
    for (let k = 0; k < 900; k++) { q.globalAlpha = Math.random() * 0.5; q.fillRect(Math.random() * w, Math.random() * 240, 1 + Math.random() * 5, 1 + Math.random() * 3); }   // paint that didn't take on the grain
    q.globalAlpha = 1; q.globalCompositeOperation = 'source-over';
    x.save(); x.globalAlpha = 0.35; x.filter = 'blur(6px)'; x.drawImage(L, 0, y - 120); x.restore();                       // overspray
    x.save(); x.globalAlpha = 0.78; x.filter = 'blur(1.2px)'; x.drawImage(L, (Math.random() - 0.5) * 6, y - 120); x.restore();
  };
  stencil('BLOK C · SKLAD', h / 2 - 100, 124);
  stencil('Č. 0417 · 38 kg', h / 2 + 184, 76);
});
crateTex.anisotropy = 8; crateH.colorSpace = THREE.NoColorSpace; crateH.anisotropy = 8;
export const crateMat = new THREE.MeshStandardMaterial({ map: crateTex, bumpMap: crateH, bumpScale: 0.035, roughness: 0.9, metalness: 0.0, emissive: new THREE.Color('#ff9a40'), emissiveIntensity: 0 });
patchSurface(crateMat, 'wood');
export const crate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), crateMat);
crate.position.set(0, 0.7, 0); crate.castShadow = crate.receiveShadow = true; crate.name = 'crate'; crate.userData.surface = 'wood';
scene.add(crate);
addCollider(crate.position, new THREE.Vector3(0.7, 0.7, 0.7), 0, crate);

// Rays against one huge mesh (the rampart: 87 000 triangles, several rays a frame) only look at the 16 m squares they cross.
function chunkRaycast(mesh, cell = 16) {
  let chunks = null;
  const inv = new THREE.Matrix4(), ray = new THREE.Ray(), at = new THREE.Vector3(), v = new THREE.Vector3(), found = [];
  const build = () => {
    const g = mesh.geometry, P = g.attributes.position, ix = g.index, n = (ix ? ix.count : P.count) / 3, map = new Map();
    for (let t = 0; t < n; t++) {
      const a = [0, 1, 2].map((k) => (ix ? ix.getX(t * 3 + k) : t * 3 + k));
      v.fromBufferAttribute(P, a[0]).applyMatrix4(mesh.matrixWorld);
      const key = `${Math.floor(v.x / cell)},${Math.floor(v.z / cell)}` + (cell < 4 ? `,${Math.floor(v.y / cell)}` : '');
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(...a);
    }
    // a crowded square (bars, tyres: thousands of thin triangles) is halved again and again, until a few hundred are left
    const X = P.isInterleavedBufferAttribute ? P.data.array : P.array, st = P.isInterleavedBufferAttribute ? P.data.stride : P.itemSize, of = P.offset ?? 0, lo = [0, 0, 0], hi = [0, 0, 0];
    const halves = (idx, out = []) => {
      const n = idx.length; if (n <= 1200) { out.push(idx); return out; } lo.fill(Infinity); hi.fill(-Infinity);
      for (let t = 0; t < n; t += 3) { const a = idx[t] * st + of; for (let k = 0; k < 3; k++) { const q = X[a + k]; if (q < lo[k]) lo[k] = q; if (q > hi[k]) hi[k] = q; } }      // (by each triangle's first corner)
      const d = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], k = d[0] >= d[1] && d[0] >= d[2] ? 0 : d[1] >= d[2] ? 1 : 2, m = (lo[k] + hi[k]) / 2, A = [], B = [];
      for (let t = 0; t < n; t += 3) (X[idx[t] * st + of + k] < m ? A : B).push(idx[t], idx[t + 1], idx[t + 2]);
      if (!A.length || !B.length) { out.push(idx); return out; } halves(A, out); return halves(B, out);
    };
    const squares = [...map.values()].map((idx) => ({ box: null, parts: halves(idx) }));
    const part = (idx) => {
      const c = new THREE.BufferGeometry(); for (const k in g.attributes) c.setAttribute(k, g.attributes[k]);
      c.setIndex(idx); c.boundingBox = new THREE.Box3();
      for (const i of idx) c.boundingBox.expandByPoint(v.fromBufferAttribute(P, i));
      c.boundingSphere = c.boundingBox.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(c, mesh.material); m.matrixAutoUpdate = false; m.matrixWorld = mesh.matrixWorld; return m;
    };
    chunks = squares.map(({ parts }) => { const list = parts.map(part), box = new THREE.Box3(); for (const m of list) box.union(m.geometry.boundingBox); return { box, list }; });
  };
  mesh.raycast = (rc, out) => {
    if (mesh.layers && !mesh.layers.test(rc.layers)) return;
    if (!chunks) build();
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    ray.copy(rc.ray).applyMatrix4(inv.copy(mesh.matrixWorld).invert());        // boxes are tested in the mesh's own space
    const hit = (b) => b.containsPoint(ray.origin) || (ray.intersectBox(b, at) && at.applyMatrix4(mesh.matrixWorld).distanceTo(rc.ray.origin) <= rc.far);
    if (!hit(mesh.geometry.boundingBox)) return;
    for (const q of chunks) {
      if (!hit(q.box)) continue;
      for (const c of q.list) {
        if (q.list.length > 1 && !hit(c.geometry.boundingBox)) continue;
        found.length = 0; c.raycast(rc, found);
        for (const h of found) { h.object = mesh; out.push(h); if (rc.first && h.distance < rc.far) rc.far = h.distance; }
      }
    }
  };
}

/** The same for every other big mesh rays are shot at (an APC has tens of thousands of triangles, the aim asks every frame: the boiler level ran at 5 fps). */
export function fastRays(list = [...bulletTargets, ...camBlockers]) {
  const b = new THREE.Box3(), s = new THREE.Vector3();
  for (const m of new Set(list)) {
    const g = m.geometry; if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || Array.isArray(m.material) || Object.hasOwn(m, 'raycast') || !g?.attributes.position || (g.index ? g.index.count : g.attributes.position.count) < 6000) continue;
    b.setFromObject(m).getSize(s); chunkRaycast(m, Math.min(16, Math.max(0.25, Math.max(s.x, s.y, s.z) / 10)));
  }
}

/* Road and court markings painted years ago: worn through where feet and wheels go, chipped down to the asphalt, grimy,
   never a crisp white stripe. World-space noise, so the long strips of ENV_line need no UVs of their own. */
// hairline crack networks for the asphalt decals: straight-ish runs that fork and taper (the baked ones curled into loops)
function crackDecal() {
  let sd = 4242; const rr = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
  x.lineCap = 'round'; x.lineJoin = 'round';
  const run = (px, py, a, w, len, depth) => {
    x.beginPath(); x.moveTo(px, py);
    for (let s = 0; s < len; s++) {
      a += (rr() - 0.5) * 0.55; px += Math.cos(a) * 6; py += Math.sin(a) * 6;
      const dc = Math.hypot(px - 256, py - 256); if (dc > 236) break;
      x.lineTo(px, py);
      if (depth < 3 && rr() < 0.07) { x.lineWidth = w; x.stroke(); run(px, py, a + (rr() < 0.5 ? 1 : -1) * (0.5 + rr() * 0.7), w * 0.6, len * 0.5, depth + 1); x.beginPath(); x.moveTo(px, py); }
      w *= 0.985;
    }
    x.lineWidth = w; x.stroke();
  };
  for (let k = 0; k < 3; k++) {
    const a = rr() * 6.28, px = 256 + Math.cos(a) * 60 * rr(), py = 256 + Math.sin(a) * 60 * rr();
    x.strokeStyle = 'rgba(120,120,118,.16)'; run(px + 1, py + 1, a, 2.6, 46, 1);      // chipped lighter edge
    sd -= 9; x.strokeStyle = 'rgba(8,8,8,.62)'; run(px, py, a, 1.7, 46, 0); run(px, py, a + Math.PI + (rr() - 0.5), 1.3, 34, 1);   // hairlines: thin and soft (round 2's read as black roots up close)
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// Weathered paint / steel on vertical props (basketball backboards, hoop posts, gate steel): grime ground in, rain streaks
// running down from the top edges and rust blooming through, all in world space (the Blender boxes have no usable UVs)
function weathered(m, kind) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
  const steel = kind === 'steel';
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWpW; varying vec3 vNwW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWpW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNwW = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWpW; varying vec3 vNwW;
float wwH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wwN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(wwH(i), wwH(i + vec2(1, 0)), f.x), mix(wwH(i + vec2(0, 1)), wwH(i + vec2(1, 1)), f.x), f.y); }
float wwF(vec2 p){ return wwN(p) * .5 + wwN(p * 2.07) * .25 + wwN(p * 4.13) * .125 + wwN(p * 8.31) * .0625; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 an = abs(vNwW);
  vec2 q = an.y > 0.7 ? vWpW.xz : (an.x > an.z ? vWpW.zy : vWpW.xy);
  float grime = wwF(q * 2.6 + 4.3);
  diffuseColor.rgb *= mix(${steel ? '0.7' : '0.6'}, 1.0, smoothstep(0.25, 0.7, grime));
  float streak = wwN(vec2(q.x * 11.0, q.y * 0.45)) * wwN(vec2(q.x * 3.1 + 7.0, q.y * 1.3));
  diffuseColor.rgb *= 1.0 - ${steel ? '0.35' : '0.42'} * smoothstep(0.18, 0.42, streak) * (an.y > 0.7 ? 0.0 : 1.0);
  float rustN = wwF(q * ${steel ? '5.5' : '7.5'} + 1.7) * 0.7 + wwN(q * 31.0) * 0.3;
  float rust = smoothstep(${steel ? '0.5, 0.66' : '0.6, 0.72'}, rustN);
  vec3 rustC = mix(vec3(0.26, 0.12, 0.05), vec3(0.42, 0.21, 0.09), wwN(q * 17.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, rustC, rust * ${steel ? '0.85' : '0.75'});
  // rust bleeding down under each bloom
  float bleed = smoothstep(0.55, 0.7, wwF(vec2(q.x * 7.5 + 1.7, q.y * 0.9 + 3.0))) * smoothstep(0.2, 0.5, streak);
  diffuseColor.rgb = mix(diffuseColor.rgb, rustC * 0.9, bleed * 0.35 * (an.y > 0.7 ? 0.0 : 1.0));
  vWwRust = rust;
}`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, vWwRust);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - vWwRust;')
      .replace('varying vec3 vWpW; varying vec3 vNwW;\nfloat wwH', 'varying vec3 vWpW; varying vec3 vNwW;\nfloat vWwRust = 0.0;\nfloat wwH');
  };
  m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|weathered_' + kind;
  m.needsUpdate = true;
}

function wornPaint(m) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWpPaint;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWpPaint = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWpPaint;
float wpH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wpN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(wpH(i), wpH(i + vec2(1, 0)), f.x), mix(wpH(i + vec2(0, 1)), wpH(i + vec2(1, 1)), f.x), f.y); }
float wpF(vec2 p){ return wpN(p) * .5 + wpN(p * 2.03) * .25 + wpN(p * 4.1) * .125 + wpN(p * 8.3) * .0625; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 q = vWpPaint.xz;
  float wear = wpF(q * 0.9);                                   // broad worn-through stretches
  float chip = wpF(q * 14.0 + 3.1);                            // flakes down to the asphalt
  float gone = smoothstep(0.74, 0.84, chip * 0.75 + (1. - wear) * 0.55);   // ~1/5 of it gone, the line still reads
  if (gone > 0.5) discard;
  float grime = wpF(q * 3.3 + 9.7);
  diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.3, 0.75, grime));          // dirt ground into the paint
  float thin = smoothstep(0.6, 0.78, chip * 0.75 + (1. - wear) * 0.55);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.2, 0.19), thin * 0.6);  // worn thin before it flakes: the asphalt shows through
  diffuseColor.rgb *= 1. - 0.25 * smoothstep(0.55, 0.8, wpN(q * vec2(0.4, 6.0)));   // faint tyre and boot tracks across it
}`);
  };
  m.customProgramCacheKey = () => 'wornPaint';
  m.roughness = Math.max(m.roughness ?? 0.8, 0.85);
  m.needsUpdate = true;
}

/* Pollarded linden inside the octagonal ring bench (blender/prison.py: TX, TY = -15, 7 → x -15, z -7). The leafy trees are
   dropped above (alpha-tested leaf cards cost too much), and in late March a Slovak yard linden is bare anyway: a stocky trunk
   with a flared foot, a few thick limbs cut back to knobbly heads, and a crown of thin straight shoots from the last pruning. */
const LINDEN = { x: -15, z: -7 };
// the yard guardhouse's hipped tin roof came as four smooth planes: give it what a tinsmith leaves on one — standing
// seams every 60 cm (clipped at the hips), rolled ridge and hip caps, half-round gutters on brackets, four downpipes with
// shoes (the chimney is the model's own). Built from the roof mesh's own extents; two merged meshes.
function tinRoofDetail(roof, tinMat) {
  let top = roof; while (top.parent) top = top.parent; top.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(roof), P = roof.geometry.attributes.position, v = new THREE.Vector3();
  const x0 = b.min.x, x1 = b.max.x, z0 = b.min.z, z1 = b.max.z, y0 = b.min.y, y1 = b.max.y;
  let rx0 = Infinity, rx1 = -Infinity;                       // the ridge: the roof's top vertices
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(roof.matrixWorld); if (v.y > y1 - 0.02) { rx0 = Math.min(rx0, v.x); rx1 = Math.max(rx1, v.x); } }
  const zc = (z0 + z1) / 2, run = (z1 - z0) / 2, rise = y1 - y0;
  if (!(rx1 > rx0) || run < 1 || run > 6) return null;
  const tin = [], galv = [];
  const box = (L, w, h, mid, dir, upv, arr) => {             // a bar of length L centred at mid, along dir, its height along upv
    const g = new THREE.BoxGeometry(w, h, L), m = new THREE.Matrix4(), side = new THREE.Vector3().crossVectors(upv, dir).normalize();
    m.makeBasis(side, upv, dir).setPosition(mid); arr.push(g.applyMatrix4(m));
  };
  const rod = (a, c, r, arr, seg = 6) => {
    const d = new THREE.Vector3().subVectors(c, a), L = d.length(), g = new THREE.CylinderGeometry(r, r, L, seg, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2); arr.push(g);
  };
  const lift = 0.018;                                        // seams stand on the sheet
  const seamsOn = (along, n0, n1, eave, inward, extentAt) => {   // along: 'x' or 'z' = axis the eave runs along
    for (let u = n0 + 0.3; u < n1 - 0.15; u += 0.6) {
      const tmax = Math.min(1, extentAt(u)); if (tmax < 0.05) continue;
      const a = new THREE.Vector3(), c = new THREE.Vector3();
      const at = (t, o) => { const w = eave + inward * run * t; along === 'x' ? o.set(u, y0 + rise * t + lift, w) : o.set(w, y0 + rise * t + lift, u); return o; };
      at(0, a); at(tmax, c);
      const dir = new THREE.Vector3().subVectors(c, a), L = dir.length(); dir.normalize();
      const nrm = along === 'x' ? new THREE.Vector3(0, run, -inward * rise).normalize() : new THREE.Vector3(-inward * rise, run, 0).normalize();
      box(L, 0.022, 0.032, a.clone().add(c).multiplyScalar(0.5), dir, nrm, tin);
    }
  };
  const hipRun = rx0 - x0;
  seamsOn('x', x0, x1, z1, -1, (u) => Math.min((u - x0) / hipRun, (x1 - u) / (x1 - rx1)));     // front slope
  seamsOn('x', x0, x1, z0, 1, (u) => Math.min((u - x0) / hipRun, (x1 - u) / (x1 - rx1)));      // back slope
  seamsOn('z', z0, z1, x0, 1, (u) => Math.min((u - z0) / run, (z1 - u) / run) * run / hipRun);  // the two hip ends
  seamsOn('z', z0, z1, x1, -1, (u) => Math.min((u - z0) / run, (z1 - u) / run) * run / (x1 - rx1));
  const up = 0.03;
  rod(new THREE.Vector3(rx0 - 0.05, y1 + up, zc), new THREE.Vector3(rx1 + 0.05, y1 + up, zc), 0.045, tin, 8);   // ridge roll
  for (const [ex, ez, rx] of [[x0, z0, rx0], [x0, z1, rx0], [x1, z0, rx1], [x1, z1, rx1]]) rod(new THREE.Vector3(ex, y0 + up, ez), new THREE.Vector3(rx, y1 + up, zc), 0.04, tin, 8);
  // gutters: a half-round trough just outside and under the eave, with a bead; brackets every 80 cm
  const gr = 0.065, gy = y0 - 0.05;
  const gutter = (a, c, out) => {
    const d = new THREE.Vector3().subVectors(c, a), L = d.length(); d.normalize();
    const g = new THREE.CylinderGeometry(gr, gr, L, 8, 1, true, 0, Math.PI);
    g.rotateZ(-Math.PI / 2);                                   // axis along x, the half-round below, open side up
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d);
    g.applyQuaternion(q); const mid = a.clone().add(c).multiplyScalar(0.5).addScaledVector(out, gr * 0.6); g.translate(mid.x, gy, mid.z); galv.push(g);
    rod(a.clone().addScaledVector(out, gr * 1.6).setY(gy + 0.005), c.clone().addScaledVector(out, gr * 1.6).setY(gy + 0.005), 0.008, galv, 4);   // the rolled bead
    for (let t = 0.4; t < L; t += 0.8) { const p = a.clone().addScaledVector(d, t); box(0.012, 0.03, 0.14, p.addScaledVector(out, 0.03).setY(gy), out, new THREE.Vector3(0, 1, 0), galv); }
  };
  gutter(new THREE.Vector3(x0, 0, z1), new THREE.Vector3(x1, 0, z1), new THREE.Vector3(0, 0, 1));
  gutter(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, 0, z0), new THREE.Vector3(0, 0, -1));
  gutter(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x0, 0, z1), new THREE.Vector3(-1, 0, 0));
  gutter(new THREE.Vector3(x1, 0, z0), new THREE.Vector3(x1, 0, z1), new THREE.Vector3(1, 0, 0));
  // downpipes at the four corners: an outlet from the gutter, a swan-neck back to the wall, down the wall, a shoe at the foot
  const wallIn = 0.5 - 0.06;                                   // the eave oversails the walls by ~0.5 m; pipes stand 6 cm off them
  for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const ex = sx < 0 ? x0 + 0.35 : x1 - 0.35, ez = sz < 0 ? z0 - gr * 0.6 : z1 + gr * 0.6;
    const wz = sz < 0 ? z0 + wallIn : z1 - wallIn;
    const top = new THREE.Vector3(ex, gy - 0.05, ez), bend = new THREE.Vector3(ex, gy - 0.35, wz), foot = new THREE.Vector3(ex, 0.22, wz);
    rod(new THREE.Vector3(ex, gy, ez), top, 0.05, galv); rod(top, bend, 0.045, galv); rod(bend, foot, 0.045, galv);
    rod(foot, new THREE.Vector3(ex, 0.08, wz + sz * 0.16), 0.045, galv);                                  // the shoe throws water off the wall
    for (const y of [0.9, 1.9, gy - 0.6]) box(0.025, 0.11, 0.03, new THREE.Vector3(ex, y, wz - sz * 0.03), new THREE.Vector3(0, 0, sz), new THREE.Vector3(0, 1, 0), galv);   // pipe clips
  }
  const grp = new THREE.Group(); grp.name = 'ENV_guardhouse_roof_detail';
  const tinM = new THREE.Mesh(mergeGeometries(tin), tinMat); tinM.castShadow = tinM.receiveShadow = true; grp.add(tinM);
  const gm = tinMat.clone(); gm.color.set('#7c8184'); gm.roughness = 0.6; gm.metalness = 0.55; gm.side = THREE.DoubleSide;
  const galvM = new THREE.Mesh(mergeGeometries(galv), gm); galvM.castShadow = true; grp.add(galvM);
  return grp;
}

export function bareLinden(barkMat) {
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const V = (x, y, z) => new THREE.Vector3(x, y, z), up = V(0, 1, 0);
  const geos = [];
  const limb = (a, b, r0, r1, seg = 8) => {                     // tapered cylinder from a to b
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1, true);
    g.translate(0, d.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.normalize()));
    g.translate(a.x, a.y, a.z); geos.push(g);
  };
  const knob = (c, rad) => { const g = new THREE.SphereGeometry(rad, 8, 6); g.scale(1, 0.8, 1); g.translate(c.x, c.y, c.z); geos.push(g); };
  // trunk: flared foot, slight lean, a few bulges
  const trunk = [[0, 0.34], [0.25, 0.24], [0.8, 0.2], [1.8, 0.18], [2.7, 0.17], [3.1, 0.19]];
  let prev = V(0, -0.05, 0);
  for (let i = 1; i < trunk.length; i++) {
    const p = V(0.03 * trunk[i][0], trunk[i][0], 0.015 * trunk[i][0]);
    limb(prev, p, trunk[i - 1][1], trunk[i][1], 12); prev = p;
  }
  for (let k = 0; k < 5; k++) {                                // root buttresses spreading into the soil
    const a = k * 1.26 + r() * 0.4;
    limb(V(0, 0.32, 0), V(Math.cos(a) * 0.48, -0.04, Math.sin(a) * 0.48), 0.1, 0.04, 6);
  }
  knob(prev, 0.2);   // the crown boss where the limbs leave the trunk
  const n = 6;
  for (let k = 0; k < n; k++) {                                // scaffold limbs, cut back to pollard heads
    const a = k / n * Math.PI * 2 + r() * 0.5, out = 0.9 + r() * 0.7, h = 1.0 + r() * 0.9;
    // limbs leave the trunk flat, then turn upward; three segments with a kink each, not straight candelabra arms
    const from = prev.clone().add(V(Math.cos(a) * 0.08, -0.12 - r() * 0.15, Math.sin(a) * 0.08));
    const p1 = from.clone().add(V(Math.cos(a) * out * 0.42, h * 0.22, Math.sin(a) * out * 0.42));
    const a2 = a + (r() - 0.5) * 0.6;
    const p2 = p1.clone().add(V(Math.cos(a2) * out * 0.33, h * 0.38, Math.sin(a2) * out * 0.33));
    const head = p2.clone().add(V(Math.cos(a2) * out * 0.25 + (r() - 0.5) * 0.15, h * 0.4, Math.sin(a2) * out * 0.25 + (r() - 0.5) * 0.15));
    const t0 = 0.1 + r() * 0.03;
    limb(from, p1, t0, t0 * 0.85, 8); knob(p1, t0 * 0.85); limb(p1, p2, t0 * 0.85, t0 * 0.72, 8); knob(p2, t0 * 0.72); limb(p2, head, t0 * 0.72, t0 * 0.62, 8);
    knob(head, t0 * 1.05 + r() * 0.03);
    const shoots = 14 + Math.floor(r() * 10);
    for (let j = 0; j < shoots; j++) {                         // one-year whips: thin, straight, mostly upward
      const sa = r() * Math.PI * 2, tilt = 0.15 + r() * 0.55, L = 0.7 + r() * 1.4;
      const dir = V(Math.cos(sa) * Math.sin(tilt) + Math.cos(a) * 0.25, Math.cos(tilt), Math.sin(sa) * Math.sin(tilt) + Math.sin(a) * 0.25).normalize();
      const s0 = head.clone().add(V((r() - 0.5) * 0.12, 0.04, (r() - 0.5) * 0.12));
      const s1 = s0.clone().addScaledVector(dir, L * 0.55);
      const s2 = s1.clone().addScaledVector(dir.clone().add(V((r() - 0.5) * 0.3, 0.1, (r() - 0.5) * 0.3)).normalize(), L * 0.45);
      limb(s0, s1, 0.016, 0.01, 4); limb(s1, s2, 0.01, 0.004, 3);
    }
  }
  const g = new THREE.Group(); g.name = 'ENV_linden_bare';
  const mat = barkMat ?? new THREE.MeshStandardMaterial({ color: '#4a3f36', roughness: 0.95 });
  const tree = new THREE.Mesh(mergeGeometries(geos), mat);
  for (const q of geos) q.dispose();
  tree.castShadow = true; tree.receiveShadow = true;
  g.add(tree);
  // tree pit: trodden soil inside the bench ring, a darker damp ring at the trunk, last autumn's leaves blown into it
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const grd = x.createRadialGradient(128, 128, 10, 128, 128, 128);
  grd.addColorStop(0, '#2e241b'); grd.addColorStop(0.55, '#3d3125'); grd.addColorStop(0.9, '#463a2d'); grd.addColorStop(0.97, 'rgba(70,58,45,0.6)'); grd.addColorStop(1, 'rgba(70,58,45,0)');
  x.fillStyle = grd; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) { const rr = Math.sqrt(r()) * 118, a = r() * 6.283; x.fillStyle = `rgba(${20 + r() * 50},${15 + r() * 35},${10 + r() * 25},${0.25 + r() * 0.4})`; x.fillRect(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr, 1 + r() * 2, 1 + r() * 2); }
  for (let i = 0; i < 90; i++) { const rr = 40 + r() * 80, a = r() * 6.283; x.fillStyle = `rgba(${95 + r() * 40},${70 + r() * 25},${35 + r() * 15},${0.5 + r() * 0.4})`; x.save(); x.translate(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr); x.rotate(r() * 6.28); x.beginPath(); x.ellipse(0, 0, 3 + r() * 3, 2 + r() * 2, 0, 0, 6.283); x.fill(); x.restore(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const pit = new THREE.Mesh(new THREE.CircleGeometry(1.0, 40), new THREE.MeshStandardMaterial({ map: tex, roughness: 1, alphaTest: 0.5, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }));
  pit.rotation.x = -Math.PI / 2; pit.position.y = 0.012; pit.receiveShadow = true; pit.name = 'ENV_linden_pit';
  g.add(pit);
  g.position.set(LINDEN.x, 0, LINDEN.z);
  return g;
}

/* Every window of the prison that does not open (doors.js has those that do) breaks too: the glass of the upper storeys, dormers, towers, the sentry box and the
   workshops, and the windows painted on the walls seen from afar (where they are in the texture: facade_tex in blender/prison.py). */
const PAINTED = [[172 / 512, 140 / 1024, 340 / 512, 380 / 1024], [184 / 512, 600 / 1024, 328 / 512, 784 / 1024]];
function breakable(o) {
  const up = /__UP_(\w+)$/.exec(o.name)?.[1]; if (!o.isMesh || /__DYN/.test(o.name)) return;
  const lay = /^ENV_glassD?(__UP_\w+)?$/.test(o.name) ? glassPanes(o) : /^ENV_facadeW?(__UP_\w+)?$/.test(o.name) ? paintedPanes(o, PAINTED, 'bars', (p) => Math.hypot(p.x, p.z) < 260) : null;
  if (lay && up) addUpper(up, lay);
}

/* ───────────── Prison (models/Prison.glb, built in blender/prison.py) ───────────── */
export function setupPrison(gltf) {
  const env = gltf.scene;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const cols = [];
  const vols = [];
  const lay = env.getObjectByName('LAYOUT');
  if (lay && lay.userData.layout) setLayout(JSON.parse(lay.userData.layout));
  let barkMat = null, tinRoof = null;
  const greenery = [];       // no trees and no 3D weeds anywhere: tens of thousands of alpha-tested leaves for nothing
  env.traverse((o) => {
    if (!o.isMesh) return;
    if (/^COL_(tree|trunk)/.test(o.name) && Math.hypot(o.position.x - LINDEN.x, o.position.z - LINDEN.z) < 0.5) { cols.push(o); return; }   // the ring bench and the bare linden stay solid
    if (o.material?.name === 'Bark' && !barkMat) barkMat = o.material;
    if (o.name === 'ENV_tin__UP_ws') tinRoof = o;
    if (/^(ENV_(bark|leaves|weeds)|COL_(tree|trunk))/.test(o.name) || /^ENV_(bark|leaves|weeds)$/.test(o.parent?.name ?? '')) { greenery.push(o); return; }
    if (o.name.startsWith('COL_')) { cols.push(o); return; }
    if (o.name.startsWith('INT_')) { vols.push(o); return; }
    if (/^ENV_voidwin/.test(o.name)) { o.visible = false; return; }          // marker quads of smashed panes: you look straight through the hole
    const up = /__UP_(\w+)$/.exec(o.name);
    if (up) { if (!upMeshes.has(up[1])) upMeshes.set(up[1], []); upMeshes.get(up[1]).push(o); }
    if (o.name.startsWith('ENV_rampart')) { o.userData.surface = 'grass'; bulletTargets.push(o); camBlockers.push(o); chunkRaycast(o); }
    if (!/^ENV_(d|w)[a-z]/.test(o.name)) inSquares(o);      // (stains lie over one another: their order stays)
    o.frustumCulled = true;
    if (o.geometry && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const isDyn = /__DYN\d+/.test(o.name);
    const flat = /asphalt|slabs|grass|kerb|rag|water|line|paint|manhole|void|terrazzo|hallfloor|ffloor|pitch|clay|fcrop|fplow|fstub|ftrack|dmud|dpath|dstraw|dburn|dleaf|dgravel|doil|dcrack|dpatch|dtire|ddust|dblood|wstreak|wrust|wpatch|wdamp|wsoot/.test(o.name);
    const foliage = /leaves|weeds|net/.test(o.name);
    const isDecalOrWeed = /weeds|rag|line|paint|manhole|pitch|clay|fcrop|fplow|fstub|ftrack|dmud|dpath|dstraw|dburn|dleaf|dgravel|doil|dcrack|dpatch|dtire|ddust|dblood|wstreak|wrust|wpatch|wdamp|wsoot/.test(o.name);
    const isInterior = /intwall|hallwall|ceiling|terrazzo|hallfloor|ffloor|mattress/.test(o.name);
    const isSmallProp = /trim|reveal|soffit|pipe|gutter|bin|bench|hoop|pallets|sign|wire/.test(o.name);
    const m = o.material;
    const isSmallDyn = isDyn && (/celldoor|glass|frame|rail|board|bars/.test(o.name) || /Window_Frame|Window_Glass|Cell_Door/.test(m.name));
    // Only major silhouettes cast shadows: skip flat surfaces, decals, weeds, interiors, small props, lamps, window frames/glass, cell doors
    o.castShadow = !flat && !isDecalOrWeed && !isInterior && !isSmallDyn && !isSmallProp && !/lamp|weeds/.test(o.name);
    o.receiveShadow = true;
    if (o.castShadow && m) m.shadowSide = THREE.FrontSide;
    // Heavy alpha-tested/blended weeds (116k tris) and scattered straw (94k tris) are hidden on Low to slash fragment overdraw
    if (/^ENV_(weeds|dstraw)/.test(o.name)) { highOnlyMeshes.push(o); o.visible = quality.level === 'high'; }
    // Layer assignment (skip __UP_ cutaway meshes which toggle between layers 0 and 1):
    //   layer 2: main camera only (skipped by shadow pass, GTAO and planar reflection)
    //   layer 3: main + shadow camera (skipped by planar reflection)
    if (!up) {
      if (isDecalOrWeed || isInterior || isSmallDyn || isSmallProp || /lamp/.test(o.name)) o.layers.set(2);
      else if (isDyn && !/gate/.test(o.name)) o.layers.set(3);
      else if (/leaves|net/.test(o.name)) o.layers.set(3);
    }
    // Register distant DYN parts for safe distance culling (gates always stay visible)
    if (isDyn && !/gate/i.test(o.name) && !/Gate_Leaf/.test(m.name)) {
      if (/celldoor/i.test(o.name) || /Cell_Door|Door_Inner/.test(m.name)) {
        cullMeshes.push({ m: o, r2: 28 * 28, outR2: 8 * 8, indoor: true, culled: false, dead: false });
      } else if (/rail/i.test(o.name)) {
        cullMeshes.push({ m: o, r2: 28 * 28, outR2: 10 * 10, indoor: true, culled: false, dead: false });
      } else if (/Window_Glass/.test(m.name) || /glass/i.test(o.name)) {
        cullMeshes.push({ m: o, r2: 24 * 24, outR2: 18 * 18, indoor: true, culled: false, dead: false });
      } else if (/bars/i.test(o.name) || /Bars/.test(m.name)) {
        cullMeshes.push({ m: o, r2: 28 * 28, outR2: 22 * 22, indoor: true, culled: false, dead: false });
      } else if (/Window_Frame/.test(m.name)) {
        cullMeshes.push({ m: o, r2: 32 * 32, outR2: 25 * 25, indoor: true, culled: false, dead: false });
      } else if (/door/i.test(o.name) || /Door_Outer/.test(m.name)) {
        cullMeshes.push({ m: o, r2: 32 * 32, outR2: 20 * 20, indoor: true, culled: false, dead: false });
      }
    }
    for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) m[k].anisotropy = maxAniso;
    if (foliage) { m.alphaToCoverage = false; m.side = THREE.DoubleSide; m.alphaTest = 0.5; foliageMats.push(m); }
    if (/glass/.test(o.name)) { m.envMapIntensity = 1.9; }
    if (/water/.test(o.name)) { m.color.set('#2b3236'); m.envMapIntensity = 1.8; m.roughness = 0.02; m.transparent = true; m.opacity = 0.9; m.polygonOffset = true; m.polygonOffsetFactor = -2; }
    if (/line|paint|manhole|void|asphalt|pitch|clay|terrazzo|hallfloor|ffloor/.test(o.name)) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1; }
    if (/^ENV_(d(mud|path|straw|burn|leaf|gravel|oil|crack|patch|tire|dust|blood)|w(streak|rust|patch|damp))/.test(o.name)) {
      m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; o.castShadow = false;
      // grime decals (streaks, stains, oil, damp patches) at a little over half strength: the yard reads dark, not filthy
      if (!m.userData.faded && /^ENV_(d(mud|oil|patch|tire|dust)|w(streak|rust|patch|damp))/.test(o.name)) { m.userData.faded = true; m.opacity *= 0.55; }
    }
    if (/lamp/.test(o.name)) { m.emissiveIntensity = 2.2; m.toneMapped = true; }
    if (/^ENV_(leaves|weeds)/.test(o.name)) { m.emissive = new THREE.Color('#3b4a2a'); m.emissiveIntensity = 0.45; }   // thin leaves pass light: never pitch black
    if (/^ENV_ceiling/.test(o.name)) { m.emissive = new THREE.Color('#4a463c'); m.emissiveIntensity = 0.55; }
    if (/^ENV_(intwall|hallwall|terrazzo|hallfloor|ffloor)/.test(o.name) && m.map && !m.userData.lit) {      // rooms and cells never go pitch black: a soft self-glow of the paint and the floor, so they read even from outside
      m.userData.lit = true; m.emissiveMap = m.map; m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = /wall/.test(o.name) ? 0.34 : 0.22;
    }   // light bounced off the floor: a ceiling at a grazing angle to the lamps isn't pitch black
    const cls = surfaceClass(o.name);
    if (cls && m.isMeshStandardMaterial && !m.userData.surf) {
      patchSurface(m, cls);
      if (cls === 'metal') m.envMapIntensity = Math.max(m.envMapIntensity ?? 1, 1.25);
      // the baked height → normal maps are fairly shallow; under the flat dawn light they need more bite
      if (m.normalMap) m.normalScale.multiplyScalar({ walls: 0.95, brick: 1.65, stone: 1.65, roof: 1.5, ground: 1.45, metal: 1.35, wood: 1.4 }[cls] ?? 1.2);
    }
    if (!m.userData.graded) {      // flat-coloured bits: faded, greyed, grimy (window frames were fresh white)
      m.userData.graded = true;
      const dull = { Window_Frame: '#8f8d84', Paint_White: '#9e9c95', Paint_Yellow: '#8c7a45', Backboard: '#a4a29a', Rim_Orange: '#7a3f22',
        Clay_Court: '#6e4535', Pitch_Grass: '#45553a', Ceiling: '#9d9a90', Mattress: '#59616a', Rags: '#8d887c', Dumpster_Green: '#2a3a2e', Leaves: '#a4b48c', Weeds: '#b4b09a' }[m.name];
      if (dull) m.color.set(dull);
      if (m.name === 'Window_Glass') { glassMats.add(m); m.emissive = new THREE.Color('#ff9a4a'); m.emissiveIntensity = 0.05; m.color.set('#a8bec8'); m.roughness = 0.05; m.metalness = 0.12; m.envMapIntensity = 2.2; m.transparent = true; m.opacity = 0.28; m.depthWrite = false; }     // dawn sky & fire reflections on block C panes
      if (m.name === 'Window_Frame') m.roughness = 0.75;
      if (m.name === 'Soffit') { m.map = limewashCeiling(); m.normalMap = null; m.color.set('#e2ddd0'); m.roughness = 0.95; m.needsUpdate = true; }   // not a woven brown mat overhead
      if (m.name === 'Mattress' && !m.map) { m.map = mattressTicking(); m.color.set('#7c7f84'); m.roughness = 1; }   // not a flat grey slab
      if (/^Paint_(White|Yellow)$/.test(m.name)) wornPaint(m);
      if (m.name === 'Backboard') { weathered(m, 'paint'); m.roughness = 0.8; }       // a bare grey slab → painted board, grimy, streaked, rusting at the bolts
      if (m.name === 'Steel_Dark') weathered(m, 'steel');
      if (m.name === 'Dumpster_Green') { weathered(m, 'paint'); m.color.set('#4f6a55'); m.roughness = 0.7; m.metalness = 0.15; }   // green enamel, grimy, rust streaks from the lid
      if (m.name === 'Decal_Crack') { m.map = crackDecal(); m.normalMap = null; m.color.set('#ffffff'); m.alphaTest = 0; m.needsUpdate = true; }
    }
  });
  for (const o of greenery) { o.parent?.remove(o); o.geometry.dispose(); }
  env.add(bareLinden(barkMat));
  if (tinRoof) { const d = tinRoofDetail(tinRoof, tinRoof.material); if (d) env.add(d); }     // the ring bench in the yard is built around a tree: a pollarded linden, bare in March
  scene.add(env);
  env.updateMatrixWorld(true);
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
  for (const o of cols) {
    o.visible = false;
    o.geometry.computeBoundingBox();
    o.matrixWorld.decompose(pos, q, sc);
    const half = o.geometry.boundingBox.getSize(new THREE.Vector3()).multiply(sc).multiplyScalar(0.5);
    const dm = /^COL_dyn(\d+)_/.exec(o.name);
    if (dm) { dynCol.set(+dm[1], addCollider(pos, half, e.setFromQuaternion(q, 'YXZ').y, null)); continue; }
    if (o.name.startsWith('COL_pane')) { addCollider(pos, half, e.setFromQuaternion(q, 'YXZ').y, null); continue; }      // a window or a mesh: nobody gets through, a bullet and a look do
    o.userData.surface = /wall|step|workshop/.test(o.name) ? 'plaster' : /lamp|pipe|hoop|bin|dumpster|bench|fence/.test(o.name) ? 'metal' : /tree|trunk|pallets/.test(o.name) ? 'wood' : 'concrete';
    addCollider(pos, half, e.setFromQuaternion(q, 'YXZ').y, o);
    if (o.parent === env && !o.children.length) env.remove(o);      // (never drawn: two thousand boxes every picture had to walk past; rays ask for them by the list)
  }
  for (const o of vols) {
    o.visible = false;
    o.geometry.computeBoundingBox();
    o.matrixWorld.decompose(pos, q, sc);
    const h = o.geometry.boundingBox.getSize(new THREE.Vector3()).multiply(sc).multiplyScalar(0.5);
    const yaw = e.setFromQuaternion(q, 'YXZ').y;
    interiors.push({ bid: o.name.slice(4).replace(/_\d+$/, ''), c: pos.clone(), h, cos: Math.cos(yaw), sin: Math.sin(yaw), minY: pos.y - h.y, maxY: pos.y + h.y });
    o.parent?.remove(o); o.geometry.dispose();
  }
  for (const o of [...env.children]) breakable(o);
  for (const o of [...env.children]) if (o.isMesh && /^ENV_(bars|steel|door[AB]?)(__UP_\w+)?$/.test(o.name)) { o.userData.surface = 'metal'; stopsBullets(o, !/door/.test(o.name)); }
  addHallLights();
  buildCorridors(env, { addCollider, groundAt: terrainHeight }).traverse((o) => { if (/^corridor_\w+_steel$/.test(o.name)) { o.userData.surface = 'metal'; stopsBullets(o, true); } });
  buildNav();
  return env;
}

/* ───────────── Nav grid + A* for the partner ───────────── */
export const nav = { x0: -27, z0: -17, cell: 0.5, w: 108, h: 68, free: null };
let G = null, CAME = null, SEEN = null, stamp = 0;     // A* scratch, reused between searches
// which walled-off part of the grid a free cell is in (labelled on demand, dropped when the grid changes). A search for a
// place in another part can never succeed, yet would first walk the whole grid: ~80 ms, repeated every frame by whoever
// was following — the game crawled for as long as the player stood there.
let COMP = null;
function component(cell) {
  if (!COMP) {
    const { w, h, free } = nav, queue = new Int32Array(w * h);
    COMP = new Int32Array(w * h);
    let id = 0;
    for (let c0 = 0; c0 < w * h; c0++) {
      if (!free[c0] || COMP[c0]) continue;
      COMP[c0] = ++id; queue[0] = c0;
      // four neighbours are enough: a diagonal step is only allowed where both cells beside it are free
      for (let head = 0, tail = 1; head < tail; head++) {
        const c = queue[head], i = c % w;
        for (const n of [i > 0 ? c - 1 : -1, i < w - 1 ? c + 1 : -1, c - w, c + w]) {
          if (n >= 0 && n < w * h && free[n] && !COMP[n]) { COMP[n] = id; queue[tail++] = n; }
        }
      }
    }
  }
  return COMP[cell];
}
function buildNav() {
  if (LAY) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const [x, y] of LAY.pout) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, -y); z1 = Math.max(z1, -y); }
    Object.assign(nav, { x0: Math.floor(x0) - 1, z0: Math.floor(z0) - 1, w: Math.ceil((x1 - x0 + 2) / nav.cell), h: Math.ceil((z1 - z0 + 2) / nav.cell) });
  }
  const { x0, z0, cell, w, h } = nav;
  nav.free = new Uint8Array(w * h); COMP = null;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
    nav.free[j * w + i] = insideFortress(x, z) && clearance(x, z) > 0.42 ? 1 : 0;
  }
  G = new Float32Array(w * h); CAME = new Int32Array(w * h); SEEN = new Uint32Array(w * h);
}
const cellOf = (x, z) => [Math.floor((x - nav.x0) / nav.cell), Math.floor((z - nav.z0) / nav.cell)];
const centre = (i, j) => [nav.x0 + (i + 0.5) * nav.cell, nav.z0 + (j + 0.5) * nav.cell];
/** Is the map of free places a flat one (levels with storeys bring their own)? */
export const oneFloor = () => !NAV3;
export function isFree(x, z, y) {
  if (NAV3) return NAV3.isFree(x, z, y);
  const [i, j] = cellOf(x, z);
  return i >= 0 && j >= 0 && i < nav.w && j < nav.h && nav.free[j * nav.w + i] === 1;
}
export function nearestFree(x, z, maxR = 12, y = undefined) {
  if (NAV3) return NAV3.nearestFree(x, z, maxR, y);
  const [ci, cj] = cellOf(x, z);
  for (let r = 0; r <= maxR; r++) {
    let best = null, bd = 1e9;
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
      if (i < 0 || j < 0 || i >= nav.w || j >= nav.h || !nav.free[j * nav.w + i]) continue;
      const [cx, cz] = centre(i, j); const d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < bd) { bd = d; best = [cx, cz]; }
    }
    if (best) return best;
  }
  return null;
}
export function lineFree(ax, az, bx, bz, ay, by) {
  if (NAV3) return NAV3.lineFree(ax, az, bx, bz, ay, by);
  const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.2);
  for (let k = 0; k <= n; k++) { const t = k / Math.max(1, n); if (!isFree(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
  return true;
}
/** the farthest free point from a toward b in a straight walk (storeyed levels only, else null) */
export function walkToward(ax, az, bx, bz, ay) { return NAV3 ? NAV3.walk(ax, az, bx, bz, ay) : null; }
export function findPath(sx, sz, tx, tz, sy, ty) {
  if (NAV3) return NAV3.findPath(sx, sz, tx, tz, sy, ty);
  if (!nav.free) return null;
  const s = nearestFree(sx, sz, 4), t = nearestFree(tx, tz, 14);
  if (!s || !t) return null;
  if (lineFree(sx, sz, t[0], t[1])) return [new THREE.Vector3(t[0], 0, t[1])];
  const { w, h } = nav;
  const [si, sj] = cellOf(...s), [ti, tj] = cellOf(...t);
  const start = sj * w + si, goal = tj * w + ti;
  if (component(start) !== component(goal)) return null;
  // SEEN[i] === stamp → g/came valid this search; === stamp + 1 → closed
  stamp += 2; if (stamp > 4e9) { SEEN.fill(0); stamp = 2; }
  const g = G, came = CAME, st = stamp;
  const gv = (i) => (SEEN[i] >= st ? g[i] : Infinity);
  const heap = []; // binary heap of [f, idx]
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const hfn = (i, j) => { const dx = Math.abs(i - ti), dy = Math.abs(j - tj); return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy); };
  g[start] = 0; came[start] = -1; SEEN[start] = st; push(hfn(si, sj), start);
  let found = false, iter = 0;
  while (heap.length && iter++ < 150000) {
    const [, cur] = pop();
    if (SEEN[cur] === st + 1) continue;
    if (cur === goal) { found = true; break; }
    SEEN[cur] = st + 1;
    const ci = cur % w, cj = (cur / w) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
      const n = nj * w + ni;
      if (!nav.free[n] || SEEN[n] === st + 1) continue;
      if (di && dj && (!nav.free[cj * w + ni] || !nav.free[nj * w + ci])) continue; // no corner cutting
      const ng = g[cur] + (di && dj ? Math.SQRT2 : 1);
      if (ng < gv(n)) { g[n] = ng; came[n] = cur; SEEN[n] = st; push(ng + hfn(ni, nj), n); }
    }
  }
  if (!found) return null;
  const cells = [];
  for (let c = goal; c !== -1; c = came[c]) cells.push(c);
  cells.reverse();
  const pts = cells.map((c) => centre(c % w, (c / w) | 0));
  pts[pts.length - 1] = t;
  // string-pull: keep only the points we can't see past
  const out = [];
  let a = [sx, sz], k = 0;
  while (k < pts.length - 1) {
    let far = k + 1;
    for (let m = pts.length - 1; m > k; m--) if (lineFree(a[0], a[1], pts[m][0], pts[m][1])) { far = m; break; }
    out.push(new THREE.Vector3(pts[far][0], 0, pts[far][1]));
    a = pts[far]; k = far;
  }
  return out;
}
