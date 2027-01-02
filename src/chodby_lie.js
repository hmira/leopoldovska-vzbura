// Leopoldovská vzbura, Kapitola 7: where a man who gives himself up lies down. From where he stands he kneels and stretches out forward, two metres of
// him in all: he may not do it through a wall, into furniture, across a doorway or over somebody who lies there already. He looks round for the
// nearest direction with room for the whole of him, turns that way with his hands up and, where it is tight, takes a step or two first.
import { strip, stripOf, beside, gap, toStrip } from './lie_plan.js';
import { V, collide, walkable, doors, DOOR } from './chodby_build.js';

const TAU = Math.PI * 2, HALF = 0.4, LONG = 1.9, _p = V();
/** Is a point of the floor (r around it) free of walls and furniture? */
const free = (x, z, r = 0.07) => { _p.set(x, 0, z); collide(_p, r); return Math.abs(_p.x - x) + Math.abs(_p.z - z) < 1e-4; };
/** How much of a lying man would be in something: from his feet at (x, z) forward along yaw. 0 = he fits. */
export function crowdedAt(x, z, yaw, long = LONG) {
  const F = [Math.sin(yaw), Math.cos(yaw)], L = [F[1], -F[0]]; let bad = 0;
  for (const s of [0, -HALF, HALF]) for (let d = s ? 0 : -0.1, cut = false; d <= long + 1e-6; d += 0.1) { const f = !cut && free(x + F[0] * d + L[0] * s, z + F[1] * d + L[1] * s); if (!f) { bad += s ? 0.5 : 1; if (!s) cut = true; } }          // (whatever is behind a wall is no room for him either)
  return bad;
}
/** Doorways: how much of him would lie where people go through (0 … 1 and more). */
export function inDoorway(x, z, yaw, long = LONG) {
  let n = 0; for (const d of Object.values(doors)) for (let k = 0; k <= long; k += 0.25) { const q = Math.hypot(x + Math.sin(yaw) * k - d.c.x, z + Math.cos(yaw) * k - d.c.z); if (q < d.w / 2 + 0.45) n += 0.25; } return n;
}
const segDist = (ax, az, bx, bz, px, pz) => { const dx = bx - ax, dz = bz - az, k = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(ax + dx * k - px, az + dz * k - pz); };
/** The place and direction for him: { x, z, yaw, cost }. lying: [[head, feet] …] of the others, of those too who are only going down to a place they have picked; people: who stands about. */
export function lieSpot(m, { lying = [], people = [], step = true } = {}) {          // step: he may walk a little for it
  let best = null; const all = [], taken = lying.map(([h, f]) => stripOf(f, h)).filter((t) => toStrip(t, m.pos.x, m.pos.z) < 7.5), along = taken.flatMap((t) => [t.yaw, t.yaw + Math.PI]); for (const r of step ? [0, 0.35, 0.7, 1.05, 1.5, 2, 2.6, 3.2, 4, 4.8] : [0]) {
    for (let j = 0; j < (r ? 10 : 1); j++) {
      const a = j / 10 * TAU, x = m.pos.x + Math.cos(a) * r, z = m.pos.z + Math.sin(a) * r; if (r && (!free(x, z, 0.26) || !walkable(m.pos.x, m.pos.z, x, z))) continue; const w = { ax: m.pos.x, az: m.pos.z, bx: x, bz: z }, over = r ? 3 * taken.filter((t) => toStrip(t, w.ax, w.az) > 0.4 && gap(w, t) < 0.4).length : 0;          // (not over those who lie there)
      for (let i = 0; i < 24 + along.length; i++) {
        const yaw = i < 24 ? m.p.yaw + i / 24 * TAU : along[i - 24], turn = Math.abs(Math.atan2(Math.sin(yaw - m.p.yaw), Math.cos(yaw - m.p.yaw))); let c = r * 1.1 + turn * 0.35 + over; if (best && c >= best.cost + 2.5) continue; c += beside(strip(x, z, yaw), taken); if (best && c >= best.cost + 2.5) continue;
        c += crowdedAt(x, z, yaw) * 1.5 + inDoorway(x, z, yaw) * 2.2; const hx = x + Math.sin(yaw) * LONG, hz = z + Math.cos(yaw) * LONG;
        for (const q of people) { const d = segDist(x, z, hx, hz, q.x, q.z); if (d < 0.5) c += (0.5 - d) * 3; } const q = { x, z, yaw, cost: c }; all.push(q); if (!best || c < best.cost) best = q;
      }
    }
    if (best && best.cost < r * 1.1 + 1) break;          // (good enough: no need to look farther off)
  }
  // …and nobody shuts the others in: the best place that leaves a way through the room (the dearer it is, the less it is looked for)
  const was = best && lying.length ? wayThrough(m.pos, lying) : null; if (was) { all.sort((a, b) => a.cost - b.cost); let n = 0, last = null; for (const q of all) {
    if (q.cost > best.cost + 2.5 || n > 14) break; if (last && Math.hypot(q.x - last.x, q.z - last.z) < 0.2 && Math.abs(q.yaw - last.yaw) < 0.3) continue; last = q; n++;
    const own = [{ x: q.x + Math.sin(q.yaw) * LONG, z: q.z + Math.cos(q.yaw) * LONG }, { x: q.x, z: q.z }], left = was.filter(([x, z]) => segDist(own[0].x, own[0].z, own[1].x, own[1].z, x, z) >= 0.4).length;          // (the floor he does not cover himself)
    if ((wayThrough(m.pos, [...lying, own])?.length || 0) > left - 7) { best = q; break; }
  } }
  return best;
}
/** How much floor round a place one man leading another can still get to from the nearest door, past those who lie there (the middles of squares of 25 cm). */
function wayThrough(at, lying) {
  const S = 0.25, N = 14, ok = new Map(), id = (i, j) => (i + 60) * 200 + j + 60, pass = (i, j) => { const k = id(i, j); if (!ok.has(k)) { const x = at.x + i * S, z = at.z + j * S; ok.set(k, free(x, z, 0.27) && !lying.some(([h, f]) => segDist(h.x, h.z, f.x, f.z, x, z) < 0.4)); } return ok.get(k); };
  const D = [...Object.values(doors), { c: DOOR }].map((d) => ({ d, l: Math.hypot(d.c.x - at.x, d.c.z - at.z) })).sort((a, b) => a.l - b.l)[0]; if (!D || D.l > N * S) return null;
  const q = [], out = [], seen = new Set(), i0 = Math.round((D.d.c.x - at.x) / S), j0 = Math.round((D.d.c.z - at.z) / S); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (pass(i0 + i, j0 + j) && !seen.has(id(i0 + i, j0 + j))) { q.push([i0 + i, j0 + j]); seen.add(id(i0 + i, j0 + j)); }
  while (q.length) { const [i, j] = q.pop(); out.push([at.x + i * S, at.z + j * S]); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const I = i + a, J = j + b; if (Math.abs(I) > N || Math.abs(J) > N || seen.has(id(I, J)) || !pass(I, J)) continue; seen.add(id(I, J)); q.push([I, J]); } }
  return out;
}

/* ── a man who lies in a doorway: a policeman takes him by the ankles and drags him out of the way, walking backwards */
/** How far his ankles are behind his hips while he is dragged, how far behind them the policeman stands, how high he holds them. */
export const DRAG = { feet: 0.72, stand: 0.4, up: 0.4 };
/** Does he lie where people go through? The line of his body against the opening itself. */
export function blocks(m, room = 0.12) { const g = m.seg; if (!g) return false; return Object.values(doors).some((d) => segDist(g[0].x, g[0].z, g[1].x, g[1].z, d.c.x, d.c.z) < d.w / 2 + room); }
/** One step of the drag: the ankles are at (ax, az); his hips come after them, the way a trailer does. → the hips and which way he lies. */
export function trail(hx, hz, ax, az) { const dx = hx - ax, dz = hz - az, l = Math.hypot(dx, dz) || 1; return { x: ax + dx / l * DRAG.feet, z: az + dz / l * DRAG.feet, yaw: Math.atan2(dx, dz) }; }
/** Which way to drag him and how far, until he blocks nothing: { dx, dz, far, x, z (where the policeman starts) } or null. */
export function dragPlan(m, { lying = [] } = {}) {
  const u = [Math.sin(m.p.yaw), Math.cos(m.p.yaw)], A = [m.pos.x - u[0] * DRAG.feet, m.pos.z - u[1] * DRAG.feet], S = [A[0] - u[0] * DRAG.stand, A[1] - u[1] * DRAG.stand]; let best = null;
  for (let i = 0; i < 36; i++) {
    const a = i / 36 * TAU, D = [Math.sin(a), Math.cos(a)]; if (D[0] * u[0] + D[1] * u[1] > 0.35) continue;          // (never over himself)
    let hx = m.pos.x, hz = m.pos.z; for (let far = 0.1; far < 4.2; far += 0.1) {
      const ax = A[0] + D[0] * far, az = A[1] + D[1] * far, t = trail(hx, hz, ax, az), F = [Math.sin(t.yaw), Math.cos(t.yaw)]; hx = t.x; hz = t.z; if (!free(ax - F[0] * DRAG.stand, az - F[1] * DRAG.stand, 0.26) || !free(hx, hz, 0.16) || !free(hx + F[0] * 0.6, hz + F[1] * 0.6, 0.14)) break;
      if (far < 0.4) continue; const g = [{ x: hx + F[0] * 0.8, z: hz + F[1] * 0.8 }, { x: ax, z: az }]; if (Object.values(doors).some((d) => segDist(g[0].x, g[0].z, g[1].x, g[1].z, d.c.x, d.c.z) < d.w / 2 + 0.3)) continue;
      let c = far + crowdedAt(ax - F[0] * 0.2, az - F[1] * 0.2, t.yaw, 1.8) * 0.6; for (const [h, f] of lying) for (const q of [g[0], g[1], { x: hx, z: hz }]) { const d = segDist(h.x, h.z, f.x, f.z, q.x, q.z); if (d < 0.6) c += (0.6 - d) * 4; }
      if (!best || c < best.cost) best = { dx: D[0], dz: D[1], far, cost: c, x: S[0], z: S[1] };
    }
  }
  return best;
}
