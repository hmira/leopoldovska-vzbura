// Leopoldovská vzbura — Kapitola 7: who goes for whom. The inmates are no swarm that runs at one point: each has a nature of his own, a
// place he likes and one opponent, and nobody joins a fight that is already one against one. The same table pairs off the unit when a room is
// stormed: everybody takes a man, one is left to the player.
//   thrower  keeps away, throws and changes his place · brawler  goes at his man · flanker  comes from the side
//   guard    fights whoever comes to his corner · waverer  keeps to the back and gives up when those around him lie
import { V, rnd, walkable, sees } from './chodby_build.js';

export const SPOTS = {
  b1: [[-1.0, -15.0], [0.1, -15.1], [1.2, -15.6], [-1.2, -16.4], [0.2, -17.4], [-2.5, -15.6], [2.5, -15.6], [1.2, -18.3], [-1.1, -19.2]],
  day: [[-2.7, -32.6], [2.2, -33.7], [-4.0, -34.0], [4.2, -33.2], [2.7, -30.9], [0.2, -34.9], [-3.4, -36.3], [3.1, -36.3], [-3.6, -29.6], [0.4, -31.2]],
  lobby: [[8.2, -41.4], [12.9, -41.6], [9.7, -40.8], [11.4, -41.1], [10.5, -42.7], [8.0, -43.0], [13.0, -43.0]],
  last: [[9.0, -50.4], [12.2, -50.3], [6.4, -48.3], [14.3, -47.5], [10.6, -48.5], [10.7, -51.3], [8.1, -51.3], [13.4, -51.5], [12.7, -46.6], [8.3, -46.4]],
};
SPOTS.run = SPOTS.b1;
const NATURE = { b1: ['thrower', 'brawler', 'waverer'], run: ['waverer', 'flanker'], day: ['brawler', 'thrower', 'waverer', 'flanker'], lobby: ['guard', 'waverer'], last: ['thrower', 'brawler', 'flanker', 'waverer', 'guard'] };
/** Everybody's nature, pace and habits; once, when the level is loaded. */
export function characters(men) {
  const n = {}; for (const m of men) { const L = NATURE[m.group]; if (!L) continue; const i = n[m.group] = (n[m.group] ?? -1) + 1; m.role = L[i % L.length]; m.pace = 0.86 + rnd() * 0.3; m.hand = rnd() < 0.5 ? -1 : 1; m.lane = (rnd() - 0.5) * 0.9; m.patience = 1 + rnd() * 4; if (m.role === 'waverer') m.nerve *= 0.55; if (m.role === 'brawler') m.nerve *= 1.25; }
}
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), standing = (m) => m.active && m.state !== 'wait' && m.state !== 'gone' && m.state !== 'spring';
/** A free place of his room: far enough from the unit, near enough to go to, nobody's yet. `side` = come round to the flank of somebody. */
export function place(m, men, cops, { far = 3.2, flank = null } = {}) {
  let best = null, bs = -1e9; for (const [x, z] of SPOTS[m.group] || []) {
    const p = { x, z }; if (!walkable(x, z, x, z) || flat(p, m.pos) < 0.9 || men.some((o) => o !== m && o.active && flat(o.spot || o.pos, p) < 1.2)) continue;
    let near = 99, s = -flat(p, m.pos) * 0.35 + rnd() * 1.2; for (const c of cops) near = Math.min(near, flat(c.pos, p)); s += Math.min(0, near - far) * 2.5;
    for (const c of cops) { const d = flat(c.pos, m.pos), q = flat(c.pos, p); if (d > 0.5 && q > 0.5 && ((c.pos.x - m.pos.x) * (x - m.pos.x) + (c.pos.z - m.pos.z) * (z - m.pos.z)) / (d * Math.max(0.3, flat(p, m.pos))) > 0.85 && q < flat(p, m.pos)) s -= 4; }      // not through a man of the unit
    if (flank) { const f = Math.abs(((x - flank.pos.x) * Math.sin(flank.face) + (z - flank.pos.z) * Math.cos(flank.face)) / Math.max(0.3, flat(p, flank.pos))); s += 2.2 * (1 - f); }
    if (m.role === 'thrower' || m.role === 'waverer') s += Math.min(near, 7) * 0.35; if (s > bs) { bs = s; best = p; }
  }
  return best;
}
let nextT = 0;
/** Now and then: who is whose opponent (m.mark), who has the turn to attack (m.turn), who looks for a better place. cops: the player first, each { pos, face, busy }. */
export function think(dt, men, cops, seeAll) {
  if ((nextT -= dt) > 0) return; nextT = 0.4; const up = men.filter(standing); if (!up.length) return;
  for (const m of up) if (m.mark && !cops.includes(m.mark)) m.mark = null;
  // opponents: the nearest pairs first, one attacker to a man; whoever is bent over a prisoner invites a blow
  const pairs = [], taken = new Map(); for (const m of up) for (const c of cops) { if (c.duel && c.duel !== m) continue; if (m.duel && c.duel !== m) continue; const d = flat(m.pos, c.pos); if (d > 13) continue; pairs.push([d - (m.mark === c ? 1.6 : 0) - (c.busy ? 1.5 : 0) + (m.role === 'flanker' && c === cops[0] ? -0.6 : 0) - (c.foe === m ? 3 : 0), m, c]); }
  pairs.sort((a, b) => a[0] - b[0]); const has = new Set();
  for (const [, m, c] of pairs) { if (has.has(m) || taken.has(c)) continue; has.add(m); taken.set(c, m); m.mark = c; m.turn = true; }
  for (const m of up) if (!has.has(m)) { m.turn = false; let n = null, nd = 1e9; for (const c of cops) { const d = flat(m.pos, c.pos); if (d < nd) { nd = d; n = c; } } m.mark = n; }
  for (const m of up) {
    if (m.state !== 'hold' || m.throwT > 0 || m.jolt > 0 || !m.role) continue; m.patience -= 0.4; const d = m.mark ? flat(m.mark.pos, m.pos) : 99, seen = m.mark && (seeAll || sees(V(m.pos.x, 1.6, m.pos.z), V(m.mark.pos.x, 1.6, m.mark.pos.z)));
    const go = (o, speed) => { const p = place(m, men, cops, o); m.patience = 3 + rnd() * 5; if (!p) return false; m.spot = p; m.runTo(p.x, p.z, 'hold', speed * m.pace); return true; };
    if (m.duel) { if (m.patience <= 0 && d < 9 && m.reach(m.mark.pos)) { m.to('rush'); m.patience = 3; } continue; }          // the player's man looks for him himself
    const fallen = men.filter((o) => o.group === m.group && !o.active && flat(o.pos, m.pos) < 6).length;
    if (m.role === 'waverer') { if (d < 3.4 && fallen && rnd() < 0.12 * fallen) { m.give(); continue; } if (d < 3.6 && m.patience < 2 && go({ far: 4.5 }, 3.4)) continue; }
    if (m.role === 'thrower' && (d < 3.4 || m.patience <= 0) && go({ far: 4 }, d < 3.4 ? 3.9 : 2.9)) continue;
    if (!seen || m.held) continue;
    if (m.role === 'flanker' && m.turn && m.patience <= 0) { if (!m.flanked && go({ far: 1.8, flank: m.mark }, 3.6)) { m.flanked = true; m.patience = 0.6; continue; } m.flanked = false; if (d < 6) m.to('rush'); m.patience = 4; continue; }
    if (m.role === 'brawler' && m.turn && m.patience <= 0 && d < 7 && m.reach?.(m.mark.pos)) { m.to('rush'); m.patience = 4; continue; }
    if (!m.turn && d < 2.6 && go({ far: 3 }, 3.2)) continue;
  }
}
/** A room is stormed: one man for each of the unit. The player gets the one most in front of him; the others go to whoever has the shortest way that does
    not cross his. Returns the player's man. */
export function pairOff(list, player, mates, F) {
  const up = list.filter((m) => m.active); if (!up.length) return null; const had = !!player.duel?.active; let mine = had ? player.duel : null, bs = 1e9;
  if (!had) for (const m of up) { const dx = m.pos.x - player.pos.x, dz = m.pos.z - player.pos.z, d = Math.hypot(dx, dz) || 1, a = Math.acos(Math.max(-1, Math.min(1, (dx * F.x + dz * F.z) / d))), s = a * 3 + Math.abs(d - 4) * 0.4 + (m.role === 'waverer' ? 2.5 : 0) + (m.role === 'thrower' ? 1 : 0); if (s < bs) { bs = s; mine = m; } }
  mine.duel = true; player.duel = mine; if (!had) mine.hp += 1.6; mine.patience = 0.8 + rnd() * 0.8; const rest = up.filter((m) => m !== mine), R = { x: -F.z, z: F.x }, side = (p) => Math.sign((p.x - player.pos.x) * R.x + (p.z - player.pos.z) * R.z), pairs = [];
  for (const m of rest) for (const k of mates) pairs.push([flat(m.pos, k.pos) + (side(m.pos) !== side(k.pos) ? 2 : 0), m, k]); pairs.sort((a, b) => a[0] - b[0]);
  for (const [, m, k] of pairs) { if (k.pair || m.with) continue; k.pair = m; m.with = k; m.mark = k; } return mine;
}
