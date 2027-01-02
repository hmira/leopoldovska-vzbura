// Leopoldovská vzbura, Kapitola 7: what lies about in the rooms can be walked over. Mattresses, benches, tables, a locker on its back and the men on the
// floor used to be walls the player had to go round. Now he steps up on them, slower and less steady; what is higher than a step he first climbs, as long
// as he keeps pushing against it. The others still go round (their paths: chodby_build.js), and so does he with a man in his hands.
//   A thing to tread on: collider.tread = { h: how high his feet get, k: 'soft' | 'wood' | 'metal' } (place() in chodby_build.js).
import { V, collide, colliders, stools } from './chodby_build.js';
import { men } from './chodby_men.js';
import { clamp, damp } from './core.js';

const STEP = 0.3, REACH = 0.44, SLOW = { soft: 0.62, man: 0.42, wood: 0.78, metal: 0.78, stool: 0.6 };
/** How far (m) a point of the floor is from a box, and which way it is to it (x, z). */
function toBox(c, x, z) {
  const dx = x - c.c.x, dz = z - c.c.z, lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos, ox = clamp(lx, -c.h.x, c.h.x) - lx, oz = clamp(lz, -c.h.z, c.h.z) - lz;
  return { d: Math.hypot(ox, oz), x: ox * c.cos + oz * c.sin, z: -ox * c.sin + oz * c.cos };
}
/** What is under his feet at (x, z) → { h, k, m }; want = where he pushes: something high right in front of him counts too, he is climbing it. */
export function underfoot(x, z, want = null) {
  const r = { h: 0, k: null, m: null }, w = want ? Math.hypot(want.x, want.z) : 0, up = (h, k, m = null) => { if (h > r.h) { r.h = h; r.k = k; r.m = m; } };
  for (const c of colliders) {
    if (!c.tread || c.off) continue; const { h, k } = c.tread, b = toBox(c, x, z);
    if (b.d < 0.08) up(k === 'soft' ? h + 0.014 * Math.sin(x * 6) * Math.sin(z * 7 + 1) : h, k);
    else if (h > STEP && b.d < REACH && w > 0.3 && (b.x * want.x + b.z * want.z) / (b.d * w) > 0.6) up(h, k);
  }
  for (const s of stools) if (!s.g.userData.gone && Math.hypot(s.g.position.x - s.x, s.g.position.z - s.z) < 0.05 && Math.hypot(x - s.x, z - s.z) < 0.27) up(0.2, 'stool');
  for (const m of men) {
    const g = m.seg; if (!g) continue; const [a, b] = g, dx = b.x - a.x, dz = b.z - a.z, k = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1), d = Math.hypot(a.x + dx * k - x, a.z + dz * k - z) / 0.34;
    if (d < 1) up((k < 0.55 ? 0.23 : 0.14) * Math.min(1, 1.6 * (1 - d * d)) + (r.k === 'soft' ? 0.1 : 0), 'man', m);
  }
  return r;
}
/** Walls stop him; of the things to tread on only those still too high for his step. free: his hands and legs are his own (not kneeling, nobody led). */
export function pass(P, free, dt) {
  collide(P.pos, 0.3, free ? P.up || 0 : 9); if (free) return;
  const q = V(P.pos.x, 0, P.pos.z); collide(q, 0.3); const x = q.x - P.pos.x, z = q.z - P.pos.z, d = Math.hypot(x, z); if (d > 1e-5) { const s = Math.min(d, 3 * dt) / d; P.pos.x += x * s; P.pos.z += z * s; }          // (he stood on it when he took hold of the man: off it, not thrown off)
}
/** The height of his feet: P.up. Up at the pace of a man in kit, down by falling. trod(man | null, kind): a foot has come down on something new. */
export function lift(P, free, want, dt, { trod, land }) {
  const u = free ? underfoot(P.pos.x, P.pos.z, want) : { h: 0, k: null, m: null }; P.up ||= 0; P.upV ||= 0; let t = dt; const fell = P.up;
  if (P.upV > 0 || P.up > u.h + 1e-3) {
    while (t > 1e-5) { const s = Math.min(t, 1 / 120); P.upV -= 9.81 * s; P.up += P.upV * s; t -= s; }
    if (P.upV < 0 && P.up <= u.h) { land(-P.upV); P.up = Math.max(u.h, Math.min(fell, u.h)); P.upV = 0; }
  } else { P.upV = 0; const d = u.h - P.up; P.up += Math.min(d, Math.max(0.25, Math.min(1.15, d * 9)) * dt); }
  const climbing = u.h - P.up > 0.12, k = !u.k ? 1 : climbing && u.h > STEP ? 0.45 : SLOW[u.k]; P.footK = damp(P.footK ?? 1, k, k < (P.footK ?? 1) ? 12 : 6, dt); P.wob = damp(P.wob || 0, u.k === 'man' ? 1 : u.k === 'soft' ? 0.7 : climbing ? 0.8 : u.k === 'stool' ? 0.5 : 0, 7, dt);
  const on = u.m || u.k; if (on !== P.on) { P.on = on; if (on) trod(u.m, u.k); } P.onK = u.k;
}
/** A jump in full kit: about 35 cm, from whatever he stands on. */
export function hop(P) { const u = underfoot(P.pos.x, P.pos.z); if (P.upV > 0 || (P.up || 0) > u.h + 0.04) return false; P.upV = 2.65; return true; }
