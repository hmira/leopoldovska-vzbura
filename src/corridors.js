// The fenced corridors of the compound (aerial footage of the 1990 revolt): sets of parallel lanes along the inner roads.
// White precast walls with wire on top, then rows of tall concrete posts with bent heads, chain-link between them, barbed
// wire on the arms and dark precast slabs along the foot, some of them kicked out during the night.
// Built at load time over the Blender prison. A line is { a: [x, z], b: [x, z], kind, lean, gaps } in three.js metres; gaps are
// [from, to, gate?] in metres from a; `lean` is the side the heads bend to (+1 = left of a→b).
import { THREE, canvasTex } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const G = 1;      // a gap with an open gate in it
/* Kept clear: the assault on the gate of block C (x ±14, z 28…52), the van's road (x 40…50, z > 34), every building door. */
const AREAS = {
  south: [
    { a: [-45, 34.4], b: [40, 34.4], kind: 'net', lean: -1, gaps: [[3, 6.2, G], [31, 59]] },
    { a: [-45, 45.6], b: [39.4, 45.6], kind: 'slab', lean: 1, gaps: [[14, 17.2, G], [31, 59], [70, 73.2, G]] },
    { a: [-45, 50.6], b: [39.4, 50.6], kind: 'wall', lean: 1, gaps: [[31, 59]] },
    { a: [51, 34.4], b: [69, 34.4], kind: 'net', lean: -1, gaps: [[7, 10.2, G]] },
  ],
  north: [
    { a: [-45, -47.2], b: [68.6, -47.2], kind: 'net', lean: -1, gaps: [[43, 47, G], [97, 103, G]] },
    { a: [-42, -37.2], b: [53, -37.2], kind: 'slab', lean: 1, gaps: [[20, 23.2, G], [66, 69.2, G]] },
    { a: [-42, -33], b: [53, -33], kind: 'net', lean: 1, gaps: [[40, 44, G], [82, 85.2, G]] },
    { a: [-42, -37.2], b: [-42, -33], kind: 'net', lean: 1, gaps: [[0.7, 3.5, G]] },
    { a: [53, -37.2], b: [53, -33], kind: 'net', lean: -1, gaps: [[0.7, 3.5, G]] },
  ],
  block: [      // from the yard gate of the cell block down to the north road
    { a: [52, -84.6], b: [52, -47.2], kind: 'slab', lean: 1, gaps: [[17, 20.2, G]] },
    { a: [58, -84.6], b: [58, -47.2], kind: 'net', lean: -1, gaps: [[28, 31.2, G]] },
    { a: [47.4, -84.6], b: [47.4, -47.2], kind: 'wall', lean: 1, gaps: [[31, 34.4]] },
  ],
  east: [
    { a: [79.6, -35], b: [79.6, 33.6], kind: 'slab', lean: -1, gaps: [[22, 25.2, G], [51, 59]] },
  ],
  west: [
    { a: [-46.6, -32], b: [-46.6, 32], kind: 'slab', lean: -1, gaps: [[9, 12.2, G], [47, 50.2, G]] },
    { a: [-43, -32], b: [-43, 32], kind: 'net', lean: -1, gaps: [[16, 19.2, G], [54, 57.2, G]] },
    { a: [-55, -5], b: [-55, 33], kind: 'net', lean: 1, gaps: [[17, 20.2, G]] },
  ],
};
const POST_H = 3.5, ARM = 0.62, NET_H = 3.4, SLAB_H = 1.0, WALL_H = 2.7, STEP = 3.6;

/* ───────────── Textures and materials ───────────── */
function concrete(base, dirt, seams) {
  return canvasTex(512, 512, (x, w, h) => {
    const R = Math.random;                                       // (Math.random: the seeded rnd() lays out the level)
    x.fillStyle = base; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${R() < 0.55 ? '40,38,34' : '255,252,244'},${R() * 0.09})`; x.fillRect(R() * w, R() * h, 1 + R() * 2.5, 1 + R() * 2.5); }
    for (let i = 0; i < 46; i++) {                               // rain streaks from the top edge
      const cx = R() * w, L = h * (0.2 + R() * 0.7), g = x.createLinearGradient(0, 0, 0, L);
      g.addColorStop(0, `rgba(48,44,38,${0.1 + R() * 0.16})`); g.addColorStop(1, 'rgba(48,44,38,0)'); x.fillStyle = g; x.fillRect(cx, 0, 3 + R() * 14, L);
    }
    const g = x.createLinearGradient(0, h, 0, h * 0.6); g.addColorStop(0, dirt); g.addColorStop(1, 'rgba(60,52,40,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);   // splashed earth
    for (let i = 0; i < 12; i++) { const cx = R() * w, cy = R() * h, r = 4 + R() * 15; x.fillStyle = 'rgba(105,101,93,.7)'; x.beginPath(); x.ellipse(cx, cy, r, r * (0.4 + R() * 0.6), R() * 3, 0, 6.283); x.fill(); }
    for (let k = 1; k <= seams; k++) { const y = (h * k) / (seams + 1); x.fillStyle = 'rgba(25,23,20,.75)'; x.fillRect(0, y - 2, w, 4); x.fillStyle = 'rgba(255,255,250,.18)'; x.fillRect(0, y + 2, w, 2); }
  }, 1);
}
function materials() {
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, ...o });
  const mesh = canvasTex(256, 256, (x) => {                      // chain-link: 4 × 4 diamonds in a tile of 0.4 m
    x.clearRect(0, 0, 256, 256); x.lineWidth = 5; x.strokeStyle = '#8b8e8a';
    for (let k = -4; k <= 8; k++) { x.beginPath(); x.moveTo(k * 64, 0); x.lineTo(k * 64 + 256, 256); x.moveTo(k * 64, 0); x.lineTo(k * 64 - 256, 256); x.stroke(); }
  }, 1);
  const wire = canvasTex(256, 32, (x) => {                       // a strand with four-point barbs every 12 cm (tile 0.5 m × 6 cm)
    x.clearRect(0, 0, 256, 32); x.strokeStyle = '#6d675e'; x.lineWidth = 5; x.beginPath(); x.moveTo(0, 16); x.lineTo(256, 16); x.stroke();
    x.lineWidth = 3; for (let k = 0; k < 4; k++) { const c = 32 + k * 64; x.beginPath(); x.moveTo(c - 7, 3); x.lineTo(c + 7, 29); x.moveTo(c + 7, 3); x.lineTo(c - 7, 29); x.stroke(); }
  }, 1);
  for (const t of [mesh, wire]) t.anisotropy = 8;
  const thin = { transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 };
  return {
    post: std({ map: concrete('#b3b0a6', 'rgba(70,60,45,.45)', 0) }),
    slab: std({ map: concrete('#77756e', 'rgba(50,42,30,.6)', 1) }),
    wall: std({ map: concrete('#c9c6bb', 'rgba(74,62,44,.55)', 2) }),
    steel: std({ color: '#5d6a5c', roughness: 0.65, metalness: 0.35 }),
    net: std({ map: mesh, ...thin }),
    wire: std({ map: wire, ...thin }),
  };
}

/* ───────────── Geometry ───────────── */
const tint = (g, k) => { const n = g.attributes.position.count, c = new Float32Array(n * 3).fill(k); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
// a box whose UVs are in tiles: u along the length, v up the height
function box(L, h, t, uu, vv, k = 1) {
  const g = new THREE.BoxGeometry(L, h, t), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uu, uv.getY(i) * vv);
  return tint(g, k);
}
// a vertical sheet between two ground points; UVs in tiles
function sheet(p, q, y0, y1, tu, tv, s0) {
  const g = new THREE.BufferGeometry(), L = Math.hypot(q.x - p.x, q.z - p.z), nx = -(q.z - p.z) / L, nz = (q.x - p.x) / L;
  g.setAttribute('position', new THREE.Float32BufferAttribute([p.x, p.y + y0, p.z, q.x, q.y + y0, q.z, q.x, q.y + y1, q.z, p.x, p.y + y1, p.z], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([s0 / tu, y0 / tv, (s0 + L) / tu, y0 / tv, (s0 + L) / tu, y1 / tv, s0 / tu, y1 / tv], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return tint(g, 1);
}
// precast post: square, tapering, its head bent over to the lane
function post(k) {
  const g = new THREE.BoxGeometry(0.15, 1, 0.17, 1, 9, 1), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5, f = 1 - 0.3 * t, s = t * (POST_H + ARM + 0.3) - 0.3;          // 0.3 m of it in the ground
    const u = Math.max(0, s - POST_H + 0.35), R = 0.75, a = Math.min(u / R, 0.95), over = Math.max(0, u - 0.95 * R);
    const cy = Math.min(s, POST_H - 0.35) + R * Math.sin(a) + over * Math.cos(a), cz = R * (1 - Math.cos(a)) + over * Math.sin(a), z = p.getZ(i) * f;
    p.setXYZ(i, p.getX(i) * f, cy - z * Math.sin(a), cz + z * Math.cos(a));
    uv.setXY(i, uv.getX(i) * 0.12, uv.getY(i));
  }
  g.computeVertexNormals();
  return tint(g, k);
}

/** build(env, { addCollider, groundAt }) — called by setupPrison before the nav grid is made */
export function buildCorridors(env, { addCollider, groundAt }) {
  let seed = 1990328;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const M = materials(), hidden = new THREE.MeshBasicMaterial(), root = new THREE.Group(); root.name = 'corridors';
  env.add(root);
  for (const [area, lines] of Object.entries(AREAS)) {
    const geo = { post: [], slab: [], wall: [], steel: [], net: [], wire: [] };
    for (const ln of lines) {
      const [ax, az] = ln.a, L = Math.hypot(ln.b[0] - ax, ln.b[1] - az), dx = (ln.b[0] - ax) / L, dz = (ln.b[1] - az) / L;
      const yaw = Math.atan2(-dz, dx), side = -ln.lean;                                          // local +z of a yawed box = right of a→b
      const at = (s, off = 0) => { const x = ax + dx * s - dz * off, z = az + dz * s + dx * off; return V(x, groundAt(x, z), z); };
      const put = (list, g, p, ry = yaw, y = 0) => { g.rotateY(ry); g.translate(p.x, p.y + y, p.z); list.push(g); };
      // solid part: a hidden box stops bullets and the camera; the chain-link stops only people
      const solid = (s0, s1, h, th, blocks) => {
        const p = at((s0 + s1) / 2), lo = Math.min(at(s0).y, p.y, at(s1).y) - 0.2, hi = Math.max(at(s0).y, p.y, at(s1).y) + h;
        const c = V(p.x, (lo + hi) / 2, p.z), half = V((s1 - s0) / 2, (hi - lo) / 2, th / 2);
        let m = null;
        if (blocks) {
          m = new THREE.Mesh(new THREE.BoxGeometry(half.x * 2, half.y * 2, th), hidden);
          m.position.copy(c); m.rotation.y = yaw; m.visible = false; m.name = 'COL_corridor'; m.userData.surface = 'concrete'; root.add(m); m.updateMatrixWorld(true);
        }
        addCollider(c, half, yaw, m);
      };
      const cuts = [[0, 0], ...ln.gaps, [L, L]];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const s0 = cuts[i][1], s1 = cuts[i + 1][0];
        if (s1 - s0 < 0.3) continue;
        const n = Math.max(1, Math.round((s1 - s0) / STEP)), st = (s1 - s0) / n;
        for (let k = 0; k <= n; k++) {
          const p = at(s0 + st * k), shade = 0.82 + rnd() * 0.22;
          if (ln.kind === 'wall') { put(geo.wall, box(0.24, WALL_H + 0.4, 0.26, 0.1, 1, shade), p, yaw, WALL_H / 2 - 0.1); put(geo.steel, box(0.035, 0.6, 0.035, 1, 1), p, yaw, WALL_H + 0.38); }
          else { const g = post(shade); if (side < 0) g.rotateY(Math.PI); g.rotateZ((rnd() - 0.5) * 0.035); put(geo.post, g, p); }
          if (k === n) break;
          const a = at(s0 + st * k), b = at(s0 + st * (k + 1)), m = a.clone().lerp(b, 0.5), slope = Math.atan2(b.y - a.y, st), len = Math.hypot(st, b.y - a.y);
          const tilted = (g) => { g.rotateZ(slope); return g; };
          if (ln.kind === 'wall') {
            put(geo.wall, tilted(box(len, WALL_H + 0.25, 0.12, 1, 1, 0.86 + rnd() * 0.16)), m, yaw, WALL_H / 2 - 0.125);
            solid(s0 + st * k, s0 + st * (k + 1), WALL_H, 0.24, true);
            for (const y of [0.3, 0.58]) geo.wire.push(sheet(a, b, WALL_H + y, WALL_H + y + 0.06, 0.5, 0.06, 0));
          } else {
            const gone = ln.kind === 'slab' && rnd() < 0.1, low = ln.kind === 'slab' && !gone ? SLAB_H : 0.06;
            geo.net.push(sheet(a, b, low, NET_H, 0.4, 0.4, st * k));
            for (const y of [low + 0.02, NET_H - 0.02]) put(geo.steel, tilted(box(len, 0.03, 0.03, 1, 1, 0.9)), m, yaw, y);
            for (let w = 0; w < 4; w++) {                                                     // strands up the bent head
              const u = 0.12 + w * 0.2, off = side * u * 0.75, y = POST_H - 0.05 + u * 0.72;
              geo.wire.push(sheet(at(s0 + st * k, off).setY(a.y), at(s0 + st * (k + 1), off).setY(b.y), y, y + 0.06, 0.5, 0.06, 0));
            }
            solid(s0 + st * k, s0 + st * (k + 1), POST_H, 0.16, false);
            if (ln.kind === 'slab') {
              if (!gone) { put(geo.slab, tilted(box(len, SLAB_H + 0.2, 0.07, 1.4, 1, 0.72 + rnd() * 0.4)), m, yaw, SLAB_H / 2 - 0.1); solid(s0 + st * k, s0 + st * (k + 1), SLAB_H, 0.1, true); }
              else {                                                                          // kicked out, lying flat beside its bay
                const g = box(st * 0.92, SLAB_H * 0.9, 0.07, 1.4, 1, 0.8); g.rotateX(-Math.PI / 2 + 0.03); g.rotateY((rnd() - 0.5) * 0.4);
                put(geo.slab, g, at(s0 + st * (k + 0.5), side * 0.85), yaw, 0.06);
              }
            }
          }
        }
      }
      for (const [g0, g1, gate] of ln.gaps) {                                                  // gates: tube frame and mesh, both leaves standing open
        if (gate !== G) continue;
        const w = (g1 - g0) / 2 - 0.12, H = 2.3;
        for (const [s, dir] of [[g0 + 0.12, 1], [g1 - 0.12, -1]]) {
          const open = 1.45 + rnd() * 0.3, h = at(s), a = yaw + (dir > 0 ? 0 : Math.PI) + open * (side > 0 ? -dir : dir);
          const ex = Math.cos(a), ez = -Math.sin(a), e = V(h.x + ex * w, h.y, h.z + ez * w), c = h.clone().lerp(e, 0.5);
          for (const y of [0.12, 1.15, H]) put(geo.steel, box(w, 0.045, 0.045, 1, 1), c, a, y);
          for (const q of [h, e]) put(geo.steel, box(0.05, H - 0.08, 0.05, 1, 1), q, a, H / 2 + 0.06);
          geo.net.push(sheet(h, e, 0.12, H, 0.4, 0.4, 0));
          addCollider(V(c.x, c.y + H / 2, c.z), V(w / 2, H / 2, 0.04), a, null);
        }
      }
    }
    for (const [k, list] of Object.entries(geo)) {
      if (!list.length) continue;
      const m = new THREE.Mesh(mergeGeometries(list), M[k]); for (const g of list) g.dispose();
      const thin = k === 'net' || k === 'wire';
      m.name = `corridor_${area}_${k}`; m.receiveShadow = !thin; m.castShadow = !thin && k !== 'steel';
      m.layers.set(thin || k === 'steel' ? 2 : 3);
      root.add(m);
    }
  }
  return root;
}
