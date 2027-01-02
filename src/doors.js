// Dynamic parts of the prison — doors, cell doors, gates, window panes + bars and gallery railings. Blender exports every one
// of them as its own DYN<id> object (blender/prison.py: dyn_begin / dyn_end) with a JSON record: pivot (hinge), axis, how far it
// opens, hit points. Here they get a pivot group, collider state, hand-operated swing animation, kicks / bullets that
// break them, tumbling debris, glass shards and sounds.
import { THREE, scene, canvasTex } from './core.js';
import { addCollider, groundHeightAt, bulletTargets, stopsBullets, camBlockers, dynCol, refreshNav, carveHole } from './world.js';
import { sfx } from './audio.js';
import { puff } from './fx.js';
import { hooks, throwShard, restShard, updateShards, teethMat } from './panes.js';

export const parts = [];
const byId = new Map();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _b = new THREE.Box3(), _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const THIN = /^(bars|rail|window)$/;      // (of a window only the frame: its glass is panes.js's business)
const toThree = (p) => new THREE.Vector3(p[0], p[2], -p[1]);
const ease = (t) => t * t * (3 - 2 * t);

/* ───────────── Setup: group the DYN meshes of each part under a pivot ───────────── */
export function setupDoors(env) {
  const groups = new Map();
  env.traverse((o) => {
    if (!o.isMesh) return;
    const m = /__DYN(\d+)/.exec(o.name);
    if (!m) return;
    const id = +m[1];
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(o);
  });
  for (const [id, meshes] of groups) {
    const meta = JSON.parse(meshes[0].userData.dyn);
    const pivot = toThree(meta.pivot);
    const root = new THREE.Group();
    root.position.copy(pivot);
    env.add(root);
    for (const m of meshes) {
      m.parent?.remove(m);
      m.geometry.translate(-pivot.x, -pivot.y, -pivot.z);
      m.position.set(0, 0, 0);
      root.add(m);
    }
    const p = {
      id, meta, kind: meta.kind, root, meshes, pivot,
      ctr: meta.ctr ? toThree(meta.ctr).sub(pivot) : new THREE.Vector3(),      // closed-leaf centre relative to the pivot
      f: meta.kind === 'window' ? 0 : meta.start ?? 0, t: meta.kind === 'window' ? 0 : meta.start ?? 0,     // how open (0..1) now / wanted (sashes stay shut until finishDoors, so the riot dressing finds the glass in its closed pose)
      hp: meta.hp ?? 10, state: 'idle', jolt: 0, locked: !!meta.locked,
      col: dynCol.get(id) ?? null, colOn: false, speed: meta.kind === 'gate' ? 0.7 : 1.9,
      v: new THREE.Vector3(), spin: 0, spinAxis: new THREE.Vector3(), spinLeft: 0, rest: false,
    };
    p.hinged = meta.kind === 'door' || meta.kind === 'gate' || meta.kind === 'celldoor' || meta.kind === 'window';
    p.glass = meshes.filter((m) => /glass/.test(m.name));
    for (const m of meshes) {
      m.userData.part = p;
      if (!/void|net/.test(m.name)) { if (/glass/.test(m.name)) bulletTargets.push(m); else { stopsBullets(m, THIN.test(p.kind)); camBlockers.push(m); } }
      m.userData.surface = m.userData.surface || (/glass/.test(m.name) ? 'glass' : /wood/.test(m.name) ? 'wood' : 'metal');
    }
    if (p.col) { p.col.mesh = null; p.colMax = p.col.maxY; p.colMin = p.col.minY; p.colOn = true; }     // starts switched on, so setCol below really applies the state
    apply(p);
    setCol(p, p.hinged ? Math.abs(p.f) < 0.12 : true);
    if (p.col && (p.kind === 'door' || p.kind === 'celldoor') && !p.locked) { p.col.navPass = true; refreshNav(p.col.c.x, p.col.c.z, 1.6); }
    parts.push(p); byId.set(id, p);
  }
  env.updateMatrixWorld(true);
  const t0 = performance.now(), cut = clampSwings(env, parts);
  for (const p of parts) if (p.hinged) apply(p);
  env.updateMatrixWorld(true);
  console.info(`[doors] ${cut} swings stopped short of the wall (${(performance.now() - t0).toFixed(0)} ms)`);
  for (const p of parts) { p.wide = ['door', 'celldoor', 'gate'].includes(p.kind) && Math.abs(p.meta.open) > 1.2 && Math.hypot(p.pivot.x + 62.5, p.pivot.z + 15) > 1.6; setLeaf(p, true); }
  riotDamage();      // (the leaf at -62.5, -15 would shut a man in behind it)
  window.__dyn = { parts, byId, interact, kick, nearest, breakPart };
  return parts.length;
}

/** A door or barricade a level builds itself (level_vpad.js): `meshes` are in the pivot's frame, `ctr` is the closed leaf's
 *  centre from the pivot. `onHit(damage, dir)` takes over what kicks and bullets do; `prompt()` its text. */
export function addPart({ kind, pivot, ctr, w, h, nrm, open = 1.6, hp = 10, locked = false, start = 0, meshes = [], col = null, onHit = null, prompt = null, onBreak = null, reach }) {
  const root = new THREE.Group(); root.position.copy(pivot); scene.add(root);
  const p = { id: 100000 + parts.length, meta: { kind, w, h, nrm: [nrm.x, -nrm.z], open, hp, along: [-nrm.z, -nrm.x] }, kind, root, meshes, pivot: pivot.clone(), ctr: ctr.clone(), f: start, t: start, hp, state: 'idle', jolt: 0,
    locked, col, colOn: true, speed: 1.9, v: new THREE.Vector3(), spin: 0, spinAxis: new THREE.Vector3(), spinLeft: 0, rest: false, hinged: ['door', 'celldoor', 'gate'].includes(kind), glass: [], onHit, prompt, onBreak, reach };
  for (const m of meshes) { root.add(m); m.userData.part = p; m.userData.surface ??= 'wood'; stopsBullets(m, THIN.test(kind)); camBlockers.push(m); }
  if (col) { p.colMax = col.maxY; p.colMin = col.minY; col.navPass = p.hinged && !locked; }
  apply(p); root.updateMatrixWorld(true);
  if (col && p.hinged) setCol(p, Math.abs(p.f) < 0.12);
  parts.push(p); byId.set(p.id, p);
  return p;
}
export function setPartOpen(p, t) { p.t = t; p.moving = true; p.startF = p.f; if (t > 0) setCol(p, false); }

/** The riot burnt this window out: its glass is gone (called by riot.js). */
export function burnOut(c) {
  for (const p of parts) {
    if (p.kind !== 'window' || p.state === 'broken') continue;
    centre(p, _v);
    if (Math.hypot(_v.x - c.x, _v.z - c.z) < 0.5 && Math.abs(_v.y - c.y) < 0.6) { shatterGlass(p, null, true); return; }
  }
}
/** After setupRiot has looked at the closed glass: open the sashes that start ajar. */
export function finishDoors() {
  for (const p of parts) if (p.kind === 'window' && p.state !== 'broken') { p.f = p.t = p.meta.start ?? 0; apply(p); }
  scene.updateMatrixWorld(true);
}
function apply(p) {
  // a rattle / kick jolt always nudges the leaf away from whatever it rests against (the frame when shut, the wall when open)
  if (p.hinged) p.root.rotation.y = p.f * p.meta.open + p.jolt * Math.sign(p.meta.open) * (p.f > 0.5 ? -1 : 1);
}

/* ───────────── Swing limits: an open leaf stops against the wall instead of sinking into it ─────────────
   Blender hangs most leaves inside the reveal and swings them 92–100°, so past 90° they cut into the jamb or the wall beside the
   opening. Once at load, every hinged part's swing is swept against the static level triangles near it (rays from the hinge along
   both faces of the leaf at three heights) and its opening angle is cut to the last clear degree. */
const LEAF_HALF = 0.036;          // half the leaf thickness incl. the bars / stiffeners that stand proud of it
function clampSwings(env, list) {
  const hinged = list.filter((p) => p.kind === 'door' || p.kind === 'celldoor' || p.kind === 'gate');
  if (!hinged.length) return;
  const CELL = 2, grid = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const p of hinged) {
    p._len = Math.hypot(p.ctr.x, p.ctr.z) * 2;
    p._tris = [];
    const r = p._len + 0.1;
    for (let i = Math.floor((p.pivot.x - r) / CELL); i <= Math.floor((p.pivot.x + r) / CELL); i++)
      for (let j = Math.floor((p.pivot.z - r) / CELL); j <= Math.floor((p.pivot.z + r) / CELL); j++) {
        const k = key(i, j); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(p);
      }
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), seen = new Set();
  env.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.geometry?.attributes.position) return;
    if (/__DYN\d+|^COL_|^INT_|void|glass|^ENV_(d(mud|path|straw|burn|leaf|gravel|oil|crack|patch|tire|dust|blood)|w(streak|rust|patch|damp|soot))/.test(o.name)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.every((m) => m.transparent && !m.depthWrite)) return;
    const g = o.geometry, pos = g.attributes.position, idx = g.index, n = idx ? idx.count : pos.count, mw = o.matrixWorld;
    if (!g.boundingBox) g.computeBoundingBox();
    _b.copy(g.boundingBox).applyMatrix4(mw);
    let any = false;
    for (let i = Math.floor(_b.min.x / CELL); i <= Math.floor(_b.max.x / CELL) && !any; i++)
      for (let j = Math.floor(_b.min.z / CELL); j <= Math.floor(_b.max.z / CELL) && !any; j++) if (grid.has(key(i, j))) any = true;
    if (!any) return;
    for (let t = 0; t < n; t += 3) {
      const i0 = idx ? idx.getX(t) : t, i1 = idx ? idx.getX(t + 1) : t + 1, i2 = idx ? idx.getX(t + 2) : t + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(mw); b.fromBufferAttribute(pos, i1).applyMatrix4(mw); c.fromBufferAttribute(pos, i2).applyMatrix4(mw);
      const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
      const y0 = Math.min(a.y, b.y, c.y), y1 = Math.max(a.y, b.y, c.y);
      seen.clear();
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const l = grid.get(key(i, j)); if (!l) continue;
          for (const p of l) {
            if (seen.has(p)) continue; seen.add(p);
            const r = p._len + 0.1, hh = (p.meta.h ?? 2) * 0.5;
            if (x1 < p.pivot.x - r || x0 > p.pivot.x + r || z1 < p.pivot.z - r || z0 > p.pivot.z + r || y1 < p.pivot.y - hh || y0 > p.pivot.y + hh) continue;
            p._tris.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
          }
        }
    }
  });
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), d = new THREE.Vector3(), side = new THREE.Vector3();
  const blocked = (p, ang) => {
    const base = Math.atan2(p.ctr.x, p.ctr.z) + ang, hh = (p.meta.h ?? 2) * 0.5, T = p._tris;
    d.set(Math.sin(base), 0, Math.cos(base)); side.set(d.z, 0, -d.x);
    for (const off of [-LEAF_HALF, 0, LEAF_HALF]) for (const dy of [-hh + 0.18, 0, hh - 0.18]) {
      // the face rays start a little out along the leaf, so near the hinge they don't begin inside the jamb the knuckles sit against
      const s0 = off ? 0.2 : 0.03;
      ray.origin.copy(p.pivot).addScaledVector(side, off).addScaledVector(d, s0); ray.origin.y += dy; ray.direction.copy(d);
      for (let t = 0; t < T.length; t += 9) {
        a.set(T[t], T[t + 1], T[t + 2]); b.set(T[t + 3], T[t + 4], T[t + 5]); c.set(T[t + 6], T[t + 7], T[t + 8]);
        if (ray.intersectTriangle(a, b, c, false, hit) && hit.distanceTo(ray.origin) < p._len - s0 + 0.005) return true;
      }
    }
    return false;
  };
  const STEP = THREE.MathUtils.degToRad(1), FROM = THREE.MathUtils.degToRad(55);
  let cut = 0;
  for (const p of hinged) {
    const full = Math.abs(p.meta.open), sg = Math.sign(p.meta.open);
    p._swing = !p._tris.length ? 'none' : 'early';
    if (p._tris.length && !blocked(p, sg * FROM)) {
      p._swing = 'clear';
      let ok = FROM;
      for (let ang = FROM + STEP; ang <= full + 1e-6; ang += STEP) { if (blocked(p, sg * ang)) break; ok = ang; }
      const lim = ok >= full - 1e-6 ? full : Math.max(FROM, ok - STEP * 0.5);
      if (lim < full) { p.meta.open = sg * lim; cut++; p._swing = 'cut'; }
    }
    delete p._tris;
  }
  return cut;
}
/** A leaf at rest is as solid open as it is shut, wide open or ajar (men walked through the open gate leaves of the passages). Off the moment it moves. */
function setLeaf(p, on) {
  on &&= p.wide && p.f > 0.1;
  if (!on) { if (p.leaf) { p.leaf.maxY = -1e9; p.leaf.minY = 1e9; p.leaf = null; refreshNav(p.pivot.x, p.pivot.z, 3.2); } return; }
  const key = Math.round(p.f * 100); if (p.leaf && p.leafKey === key) return;
  if (p.leaf) setLeaf(p, false);
  const L = ((p.leafs ??= {})[key] ??= (() => {
    const a = p.f * p.meta.open, c = Math.cos(a), s = Math.sin(a), x = p.ctr.x * c + p.ctr.z * s, z = p.ctr.z * c - p.ctr.x * s, l = Math.hypot(x, z), k = 0.12 / l;      // (it begins a hand from the hinge: the jamb is there)
    const col = addCollider(new THREE.Vector3(p.pivot.x + x * (1 + k), p.pivot.y + p.ctr.y, p.pivot.z + z * (1 + k)), new THREE.Vector3(l * (1 - k), (p.meta.h ?? 2) / 2, 0.045), Math.atan2(-z, x));
    col.thin = true; col.navPass = p.f < 0.5; return { col, max: col.maxY, min: col.minY };      // (ajar it stands in the doorway: the partner pushes it open, see autoOpen)
  })());
  p.leaf = L.col; p.leafKey = key; L.col.maxY = L.max; L.col.minY = L.min; refreshNav(p.pivot.x, p.pivot.z, 3.2);
}
function setCol(p, on) {
  if (!p.col || p.colOn === on) return;
  p.colOn = on;
  p.col.maxY = on ? p.colMax : -1e9; p.col.minY = on ? p.colMin : 1e9;
  refreshNav(p.col.c.x, p.col.c.z, 3.2);
}
const centre = (p, out) => out.copy(p.ctr).applyMatrix4(p.root.matrixWorld);

/* ───────────── Finding what the player is facing ───────────── */
const HINGED_REACH = 2.1;
export function nearest(pos, yaw, reach = HINGED_REACH, filter = null) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  let best = null, bs = 1e9;
  for (const p of parts) {
    if (p.state === 'broken' || (filter && !filter(p))) continue;
    centre(p, _v);
    const dx = _v.x - pos.x, dz = _v.z - pos.z, d = Math.hypot(dx, dz);
    const hh = p.meta.h ?? 2, c0 = _v.y - pos.y;
    if (d > reach + (p.meta.w ?? 1) * 0.5 || Math.abs(c0) > hh * 0.5 + 1.2) continue;
    const dot = (dx * fx + dz * fz) / Math.max(d, 1e-3);
    if (dot < 0.25 && d > 0.9) continue;
    const sc = d - dot * 0.6;
    if (sc < bs) { bs = sc; best = p; }
  }
  return best;
}
export function promptFor(pos, yaw) {
  let p = nearest(pos, yaw, 2.1, (q) => q.hinged || q.prompt || q.kind === 'bars' || q.kind === 'rail' || q.kind === 'boards');
  if (!p) return null;
  if (p.prompt) { const text = p.prompt(p); return text ? { text, part: p } : null; }
  if (p.kind === 'rail') return { text: 'X vylomiť zábradlie', part: p };
  if (p.kind === 'boards') return { text: 'X odtrhnúť dosky', part: p };
  if (p.kind === 'bars') {
    centre(p, _v);
    const sash = parts.find((q) => q.kind === 'window' && q.state !== 'broken' && centre(q, _v2).distanceTo(_v) < 0.6);
    if (!sash) return { text: 'X vylomiť mreže', part: p };
    p = sash;
  }
  if (p.kind === 'gate') return { text: p.t > 0.5 ? 'E zavrieť bránu · X rozbiť' : 'E otvoriť bránu', part: p };
  if (p.kind === 'window') return { text: (p.t > 0.5 ? 'E zavrieť okno' : 'E otvoriť okno') + (p.glass.some((m) => !m.userData.gone) ? ' · X rozbiť sklo' : parts.some((q) => q.kind === 'bars' && q.state !== 'broken' && centre(q, _v2).distanceTo(centre(p, _v)) < 0.6) ? ' · X vylomiť mreže' : ''), part: p };
  if (p.locked && p.t < 0.5) return { text: 'Zamknuté · X vykopnúť', part: p };
  return { text: (p.t > 0.5 ? 'E zavrieť · ' : 'E otvoriť · ') + 'X vykopnúť', part: p };
}

/** The partner opens a closed (unlocked) door he walks into, so a door the player shut behind him never strands him. */
export function autoOpen(actor, dt) {
  actor.autoT = (actor.autoT ?? 0) - dt;
  if (actor.autoT > 0) return;
  actor.autoT = 0.35;
  const sp = Math.hypot(actor.vel.x, actor.vel.z);
  if (sp < 0.4) return;
  const yaw = Math.atan2(actor.vel.x, actor.vel.z);
  const p = nearest(actor.pos, yaw, 1.15, (q) => (q.kind === 'door' || q.kind === 'celldoor') && q.t < 0.5 && !q.locked && q.state !== 'broken');
  if (p) { centre(p, _v); p.t = 1; p.moving = true; p.startF = p.f; setCol(p, false); sfx.creak(_v, false); }
}

/* ───────────── Actions ───────────── */
export function interact(pos, yaw, actors = []) {
  const p = nearest(pos, yaw, 2.1, (q) => q.hinged);
  if (!p) return false;
  centre(p, _v);
  if (p.locked && p.t < 0.5) { p.jolt = 0.035; sfx.rattle(_v); return true; }
  const to = p.t > 0.5 ? 0 : 1;
  if (to === 0) {               // never close a door on somebody standing in it
    for (const a of actors) if (a && Math.hypot(a.x - _v.x, a.z - _v.z) < (p.meta.w ?? 1) * 0.55 + 0.3 && p.kind !== 'gate') return true;
  }
  const group = p.kind === 'gate' ? parts.filter((q) => q.kind === 'gate' && q.state !== 'broken' && centre(q, _v2).distanceTo(_v) < 6) : [p];
  for (const q of group) { q.t = to; q.moving = true; q.startF = q.f; }
  if (to === 1) { setCol(p, false); for (const q of group) setCol(q, false); }
  sfx.creak(_v, p.kind === 'gate');
  return true;
}
const WINDOWISH = new Set(['window', 'bars', 'boards']);
/** Where to stand to kick what `kick(pos, yaw)` would hit: a leg's length off its face on our side, facing it. */
export function kickStance(pos, yaw) {
  const p = nearest(pos, yaw, 2.0); if (!p) return null;
  centre(p, _v); const nx = p.meta.nrm[0], nz = -p.meta.nrm[1], s = (pos.x - _v.x) * nx + (pos.z - _v.z) * nz >= 0 ? 1 : -1;
  const t = p.kind === 'gate' ? 0.05 : 0.03;      // half the leaf: cx, cz is its face
  return { x: _v.x + nx * s * 0.88, z: _v.z + nz * s * 0.88, cx: _v.x + nx * s * t, cz: _v.z + nz * s * t, nx: nx * s, nz: nz * s, yaw: Math.atan2(-nx * s, -nz * s) };
}
export function kick(pos, yaw) {
  let p = nearest(pos, yaw, 2.0);
  if (!p) return false;
  centre(p, _v);
  if (WINDOWISH.has(p.kind)) {      // a window is boards, the sash and the grille: boards first, then glass, then the bars
    const pair = parts.filter((q) => q.state !== 'broken' && WINDOWISH.has(q.kind) && centre(q, _v2).distanceTo(_v) < 0.6);
    p = pair.find((q) => q.kind === 'boards') || pair.find((q) => q.kind === 'window' && q.glass.some((m) => !m.userData.gone)) || pair.find((q) => q.kind === 'bars') || p;
  }
  centre(p, _v);
  sfx.kick(_v);
  _v3.set(Math.sin(yaw), 0, Math.cos(yaw));
  if (p.kind === 'window' && !p.glass.some((m) => !m.userData.gone)) return true;
  hurt(p, p.kind === 'window' ? 99 : p.kind === 'bars' || p.kind === 'boards' ? 2.5 : p.kind === 'rail' ? 3 : p.kind === 'gate' ? 1.5 : 3.4, _v3, 4.5);
  return true;
}
/** A bullet hit on one of the part's meshes. */
export function shotHit(h) {
  const p = h.obj?.userData?.part;
  if (!p || p.state === 'broken') return false;
  hurt(p, h.obj.userData.surface === 'wood' ? 0.5 : 0.1, h.dir ?? null, 3, h.point);      // (a round makes a hole: twenty of them bring down a board, steel takes a hundred)
  return true;
}
function hurt(p, dmg, dir, power, at) {
  if (p.onHit?.(dmg, dir, at)) return;
  if (p.kind === 'window') { shatterGlass(p, dir); return; }
  p.hp -= dmg;
  p.jolt = (p.jolt || 0) + (dmg > 1 ? 0.03 : 0.012);
  if (p.hp > 0) {
    if (p.hinged && p.locked && p.hp <= p.meta.hp * 0.4) {            // the lock gives long before the leaf: it bursts open
      p.locked = false; p.t = 1; p.moving = true; p.startF = p.f; setCol(p, false);
      if (p.col) p.col.navPass = true;
      centre(p, _v2); sfx.crash(_v2, 'lock');
    }
    return;
  }
  breakPart(p, dir ?? _v3.set(0, 0, 0), power, at);
}

/* ───────────── Breaking: leaf / pane / bars / rail comes off and tumbles to the floor ───────────── */
const _v3b = new THREE.Vector3(), _v3c = new THREE.Vector3();
function spawnShards(box, dir, n) {
  for (let i = 0; i < n; i++) {
    throwShard(_v3b.set(box.min.x + Math.random() * (box.max.x - box.min.x), box.min.y + Math.random() * (box.max.y - box.min.y), box.min.z + Math.random() * (box.max.z - box.min.z)),
      _v3c.set((Math.random() - 0.5) * 2, Math.random() * 1.6, (Math.random() - 0.5) * 2).addScaledVector(dir, 1.5 + Math.random() * 2), 0.5 + Math.random() * 1.6);
  }
}
// what is left of a smashed pane: jagged teeth round the frame (the glass material cut down to them, UVs rebuilt 0..1 across the pane)
let remnantMat = null;
function remnant(p) {
  const nx = p.meta.nrm[0], nz = -p.meta.nrm[1], rx = -nz, rz = nx;
  for (const m of p.glass) {
    const g = m.geometry, P = g.attributes.position, uv = new Float32Array(P.count * 2);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (let i = 0; i < P.count; i++) { const u = P.getX(i) * rx + P.getZ(i) * rz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, P.getY(i)); v1 = Math.max(v1, P.getY(i)); }
    for (let i = 0; i < P.count; i++) { uv[i * 2] = (P.getX(i) * rx + P.getZ(i) * rz - u0) / Math.max(1e-3, u1 - u0); uv[i * 2 + 1] = (P.getY(i) - v0) / Math.max(1e-3, v1 - v0); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    m.material = remnantMat ??= teethMat(m.material);
    m.castShadow = false;
  }
}
function floorShards(p, n) {
  const nx = p.meta.nrm[0], nz = -p.meta.nrm[1];
  centre(p, _v);
  for (let i = 0; i < n; i++) {
    const side = (Math.random() < 0.55 ? -1 : 1) * (0.2 + Math.random() * 1.1), lat = (Math.random() - 0.5) * (p.meta.w ?? 1);
    const x = _v.x + nx * side - nz * lat, z = _v.z + nz * side + nx * lat;
    restShard(_v2.set(x, groundHeightAt(x, z, _v.y) + 0.012, z), 0.6 + Math.random() * 1.8, Math.random() * 6);
  }
}
function shatterGlass(p, dir, quiet = false, n = 34) {
  const vis = p.glass.filter((m) => !m.userData.gone);
  if (!vis.length) return;
  p.root.updateMatrixWorld(true);
  _b.makeEmpty(); for (const m of vis) _b.expandByObject(m);
  const d = _v2.copy(dir ?? _v3.set(0, 0, 0)).setY(0);
  if (d.lengthSq() < 1e-4) d.set(Math.random() - 0.5, 0, Math.random() - 0.5);
  d.normalize();
  if (!quiet) spawnShards(_b, d, n); else floorShards(p, 14);
  remnant(p);
  for (const m of vis) { const i = bulletTargets.indexOf(m); if (i >= 0) bulletTargets.splice(i, 1); m.userData.gone = true; }
  _b.getCenter(_v);
  if (quiet) return;
  sfx.glass(_v);
  for (let i = 0; i < 3; i++) puff(_v, _v3.set(d.x * 0.5, 0.2, d.z * 0.5), '#cfd8da', 0.22, 0.8, 1.6, 0.22);
}
/* the sashes take part in blasts and in what is thrown at them (panes.js): where each of them is right now */
Object.assign(hooks, { floor: groundHeightAt, glass: (p) => sfx.glass(p), tinkle: (p) => sfx.tinkle(p), puff: (p, v) => puff(p, v, '#cfd8da', 0.22, 0.8, 1.6, 0.22),
  sashes: () => (sashes ??= parts.filter((p) => p.kind === 'window').map((p) => ({ part: p, c: new THREE.Vector3(), n: new THREE.Vector3(), r: new THREE.Vector3(), u: UP, w: p.meta.w ?? 1, h: p.meta.h ?? 1, gone: false, smash: (dir, n) => shatterGlass(p, dir, false, n) })))
    .map((q) => { const p = q.part; q.gone ||= p.state === 'broken' || !p.glass.some((m) => !m.userData.gone); if (p.state !== 'broken') centre(p, q.c); q.n.set(p.meta.nrm[0], 0, -p.meta.nrm[1]).applyAxisAngle(UP, p.root.rotation.y); q.r.crossVectors(UP, q.n); return q; }) });
let sashes = null;
const tumbling = [];
export function breakPart(p, dir, power, at) {
  p.state = 'broken';
  p.onBreak?.(p, dir); setLeaf(p, false);
  setCol(p, false);
  for (const m of p.meshes) { const i = bulletTargets.indexOf(m); if (i >= 0) bulletTargets.splice(i, 1); const j = camBlockers.indexOf(m); if (j >= 0) camBlockers.splice(j, 1); }
  p.root.updateMatrixWorld(true);
  _b.setFromObject(p.root);
  const c = _b.getCenter(new THREE.Vector3());
  const d = _v2.copy(dir).setY(0);
  if (d.lengthSq() < 1e-4) d.set(Math.random() - 0.5, 0, Math.random() - 0.5);
  d.normalize();
  if (p.kind === 'glass') {
    spawnShards(_b, d, 38);
    for (const m of p.meshes) m.visible = false;
    sfx.glass(c);
    for (let i = 0; i < 4; i++) puff(_v.copy(c).add(_v3.set((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, 0)), _v3.set(d.x * 0.6, 0.2, d.z * 0.6), '#cfd8da', 0.25, 0.8, 1.6, 0.25);
    return;
  }
  sfx.crash(c, p.kind);
  if (p.meta.hole) { const h = p.meta.hole; carveHole(h[0], -h[1], h[2] / 2 + 0.02, h[3], h[4], h[5]); refreshNav(h[0], -h[1], 2.5); }
  puff(c, _v3.set(0, 0.3, 0), '#a8a496', 0.6, 1.4, 2.4, 0.4);
  // tumble about its own centre: the group `O` sits at the centre, the part's pivot group hangs off it
  const O = new THREE.Group();
  O.position.copy(c); scene.add(O); O.updateMatrixWorld(true);
  O.attach(p.root);
  // fall flat: rotate about the leaf's own horizontal axis so its top moves along `d`
  const along = new THREE.Vector3();
  if (p.hinged) along.copy(c).sub(p.root.getWorldPosition(_v3)).setY(0);                 // hinge → leaf centre runs along the leaf
  else along.set(p.meta.along?.[0] ?? 1, 0, -(p.meta.along?.[1] ?? 0));
  if (along.lengthSq() < 1e-6) along.set(1, 0, 0);
  along.normalize();
  const sgn = Math.sign((-along.z) * d.x + along.x * d.z) || 1;
  const o = { O, p, d: d.clone(), v: d.clone().multiplyScalar(2.2 + power * 0.5).setY(1.6 + Math.random()), axis: along.clone(), angle: 0, target: sgn * (Math.PI / 2 + (Math.random() - 0.5) * 0.12), t: 0, bounced: 0, h: Math.min(_b.max.y - _b.min.y, 2.6), done: false, q0: O.quaternion.clone(), sgn, base: new THREE.Vector3(c.x, _b.min.y, c.z) };
  if (p.kind === 'door' || p.kind === 'celldoor' || p.kind === 'gate') { o.v.multiplyScalar(0.9); }
  tumbling.push(o); p.fallen = o;
}
/** what a kicked-in leaf came to rest on is gone: it falls the rest of the way */
export function dropPart(p) { const o = p?.fallen; if (o) { o.done = false; o.t = 0; o.bounced = 1; if (o.lean) { o.lean = false; o.free = true; o.target = o.sgn * Math.PI / 2; o.v.copy(o.d).multiplyScalar(1.3); } } }

/* ───────────── The night's damage: leaves kicked in, panes smashed, grilles ripped out, railing panels gone (fixed per part, so every run looks the same) ───────────── */
const hash01 = (n) => { let h = Math.imul(n + 1, 2654435761) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 15), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const DAMAGE = { door: 0.2, celldoor: 0.1, window: 0.4, bars: 0.14, rail: 0.07, boards: 0.3 };
function riotDamage() {
  for (const p of parts) {
    const r = hash01(p.id * 7 + 3), rate = DAMAGE[p.kind] ?? 0;
    if (r >= rate) continue;
    const dir = _v3.set(hash01(p.id) - 0.5, 0, hash01(p.id + 91) - 0.5).add(_v2.set(p.meta.nrm[0], 0, -p.meta.nrm[1]).multiplyScalar(-0.8));
    if (p.kind === 'window') shatterGlass(p, dir, true);
    else if (p.kind === 'bars') { if (hash01(p.id + 5) < 0.9) { breakPart(p, dir, 1.5); } }
    else breakPart(p, dir, 1.2);
  }
  for (let i = 0; i < 160; i++) updateDoors(1 / 30);
}

/* ───────────── Per-frame ───────────── */
export function updateDoors(dt) {
  for (const p of parts) {
    if (p.state === 'broken') continue;
    if (p.jolt) { p.jolt *= Math.exp(-dt * 7); if (Math.abs(p.jolt) < 0.0008) p.jolt = 0; }
    if (p.hinged) {
      if (p.f !== p.t) {
        const dir = Math.sign(p.t - p.f); setLeaf(p, false);
        const rate = p.speed / Math.abs(p.meta.open) * (0.3 + 0.7 * Math.min(1, Math.abs(p.f - p.t) * 3, Math.abs(p.f - (p.startF ?? 0)) * 3 + 0.3));
        const nf = p.f + dir * rate * dt;
        p.f = dir > 0 ? Math.min(p.t, nf) : Math.max(p.t, nf);
        if (p.f === p.t) {
          if (p.t === 0) { centre(p, _v); sfx.slam(_v, p.kind === 'gate'); p.jolt = 0.012; setCol(p, true); }
          p.moving = false; setLeaf(p, true);
        }
      }
      apply(p);
    } else if (p.jolt) p.root.rotation.z = p.jolt;
  }
  // tumbling leaves / panels
  for (let i = tumbling.length - 1; i >= 0; i--) {
    const o = tumbling[i];
    o.t += dt;
    if (o.done) continue;
    // something as high as a man stands right behind the doorway (a barricade): the leaf only leans on it, its foot where it stood.
    // (it came to rest flat on top of the heap, half of it out in the corridor in the air at the height of one's head)
    if (o.lean == null && !o.free && o.h > 1.5) { const far = o.h * 0.3; o.lean = groundHeightAt(o.base.x + o.d.x * far, o.base.z + o.d.z * far, o.base.y + 2.4) > o.base.y + 0.9; if (o.lean) o.target = o.sgn * 0.27; }
    if (o.lean) {
      const w = o.target - o.angle; o.w = (o.w || o.sgn * 1.6) + (w * 60 - (o.w || 0) * 7) * dt; o.angle += o.w * dt; if (Math.abs(o.angle) > 0.3 && o.w * o.sgn > 0) { if (o.bounced++ < 2) sfx.thud(o.O.position); o.w *= -0.35; }
      o.O.quaternion.copy(o.q0).premultiply(_q.setFromAxisAngle(o.axis, o.angle)); o.O.position.copy(o.base).addScaledVector(o.d, Math.sin(Math.abs(o.angle)) * o.h / 2); o.O.position.y += Math.cos(o.angle) * o.h / 2;
      if (o.t > 2.5) o.done = true; continue;
    }
    o.v.y -= 9.8 * dt;
    o.O.position.addScaledVector(o.v, dt);
    const gh = groundHeightAt(o.O.position.x, o.O.position.z, o.O.position.y + 0.5);
    const rest = gh + 0.05;
    const stepA = (o.target - o.angle) * Math.min(1, dt * 5.5);
    o.angle += stepA;
    o.O.quaternion.copy(o.q0).premultiply(_q.setFromAxisAngle(o.axis, o.angle));
    if (o.O.position.y <= rest + (Math.abs(o.angle) < 1.0 ? o.h * 0.5 * Math.cos(o.angle) : 0.0)) {
      o.O.position.y = Math.max(o.O.position.y, rest);
      if (o.bounced < 2 && o.v.y < -1.2) { o.v.y *= -0.28; o.v.x *= 0.6; o.v.z *= 0.6; o.bounced++; _v.copy(o.O.position); sfx.thud(_v); puff(_v, _v2.set(0, 0.2, 0), '#a8a496', 0.4, 1.0, 2.0, 0.3); }
      else { o.v.set(0, 0, 0); if (Math.abs(o.target - o.angle) < 0.03) { o.done = true; o.O.position.y = rest + 0.03; } }
    }
    if (o.t > 4) { o.done = true; }
  }
  updateShards(dt);
}
