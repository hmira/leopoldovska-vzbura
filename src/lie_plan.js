// Leopoldovská vzbura: where a man who gives himself up lies down, so that prisoners lie beside each other and never across or on one another.
// Whoever goes down first takes a strip of floor for himself (from his boots two metres ahead) already when he makes up his mind, not when he
// lies: the next one sees the floor as taken and looks for a place beside it, if he can with his body along his neighbour's. Used by the crowd
// (crowd.js), the corridors (chodby_lie.js) and the roof (strecha.js); walls and furniture are each level's own, given as `floor`.

const TAU = Math.PI * 2, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** How long he is lying with his arms and boots; how far from the next man's middle line he wants his own (the elbows stick out, hands on the head); nearer than ON they lie on each other. */
export const LONG = 1.85, APART = 0.9, ON = 0.5;

/** The floor one man takes who kneels down with his boots at (x, z): a → b is the middle of him lying, from the boots to the top of the head. Going down he shifts a little to his
    right (measured, tools/lie_check.py); two men head to feet would otherwise come nearer by a quarter of a metre than they meant to. */
export function strip(x, z, yaw, long = LONG) { const s = Math.sin(yaw), c = Math.cos(yaw), k = long > 1 ? 1 : 0, f = 0.17 * k, h = 0.06 * k; return { x, z, ax: x - c * f, az: z + s * f, bx: x + s * long - c * h, bz: z + c * long + s * h, yaw }; }
/** …of a man who lies there already, from his boots and his head. */
export const stripOf = (feet, head) => ({ ax: feet.x, az: feet.z, bx: head.x, bz: head.z, yaw: Math.atan2(head.x - feet.x, head.z - feet.z) });
/** How far a point is from a strip's middle line. */
export function toStrip(s, x, z) { const dx = s.bx - s.ax, dz = s.bz - s.az, k = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(s.ax + dx * k - x, s.az + dz * k - z); }
/** How far two strips are from each other, 0 = they cross. */
export function gap(s, t) {
  const o = (ax, az, bx, bz, cx, cz) => (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  if (o(s.ax, s.az, s.bx, s.bz, t.ax, t.az) * o(s.ax, s.az, s.bx, s.bz, t.bx, t.bz) < 0 && o(t.ax, t.az, t.bx, t.bz, s.ax, s.az) * o(t.ax, t.az, t.bx, t.bz, s.bx, s.bz) < 0) return 0;
  return Math.min(toStrip(s, t.ax, t.az), toStrip(s, t.bx, t.bz), toStrip(t, s.ax, s.az), toStrip(t, s.bx, s.bz));
}
/** What it costs to lie on strip s among those who have theirs: on somebody nearly never, close to him dearly, beside him but askew a little. */
export function beside(s, taken) {
  let c = 0;
  for (const t of taken) { const g = gap(s, t); if (g > 1.7) continue; c += g < ON ? 14 + (ON - g) * 20 : g < APART ? (APART - g) * 9 : 0; c += 1.8 * Math.sin(s.yaw - t.yaw) ** 2 * (1 - g / 1.7); }
  return c;
}
/** The best place for a man at (x, z) who would lie along `yaw` by himself: { x, z, yaw, r (how far he walks), cost }.
    taken: strips of the others; stands: [{ x, z }] who stand about; floor(x, z, yaw): what of him would lie in walls and things; reach(x, z): can he get there straight; steps: how far he may go. */
export function planLie({ x, z, yaw, facing = yaw }, { taken = [], stands = [], floor = () => 0, reach = () => true, steps = [0, 0.5, 0.9, 1.3, 1.8, 2.4, 3, 3.8, 4.6], turn = 0.3, walk = 0.9 } = {}) {
  const all = [], near = taken.filter((t) => toStrip(t, x, z) < 7.5), dirs = []; for (let i = 0; i < 16; i++) dirs.push(yaw + i / 16 * TAU);
  for (const t of near) dirs.push(t.yaw, t.yaw + Math.PI);          // along a neighbour, head by head or head to feet
  for (const r of steps) for (let j = 0, n = r ? 12 : 1; j < n; j++) {
    const a = j / n * TAU, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; let way = r * walk + (r ? 0.25 : 0);
    if (r) { const w = { ax: x, az: z, bx: px, bz: pz }; for (const t of near) if (gap(w, t) < 0.4 && toStrip(t, x, z) > 0.4) way += 3; }          // (not over those who lie there)
    for (const d of dirs) { const s = strip(px, pz, d); let c = way + Math.abs(wrap(d - yaw)) * turn + Math.abs(wrap(d - facing)) * 0.06 + beside(s, near); for (const q of stands) { const g = toStrip(s, q.x, q.z); if (g < 0.6) c += 1 + (0.6 - g) * 4; } all.push({ x: px, z: pz, yaw: d, r, cost: c }); }
  }
  // the walls are the dear part to ask about: only for those that can still win
  all.sort((p, q) => p.cost - q.cost); let best = null; const ok = new Map();
  for (const q of all) {
    if (best && q.cost >= best.cost) break; if (q.r) { const k = q.x + ':' + q.z; if (!ok.has(k)) ok.set(k, reach(q.x, q.z)); if (!ok.get(k)) continue; }
    q.cost += floor(q.x, q.z, q.yaw); if (!best || q.cost < best.cost) best = q;
  }
  return best;
}
