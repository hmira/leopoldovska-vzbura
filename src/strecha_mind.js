// Leopoldovská vzbura — Strecha Hradu: the men on the roof know about each other. When one is hit, whoever has him in sight turns his eyes to him, each
// in his own time; whoever is near but looks elsewhere hears it and turns round after him; those further off notice late or not at all. Then they do what
// frightened people do: duck where they stand, throw themselves flat, run or scramble on all fours to the parapet, hide behind somebody, run about until
// they trip, stand rooted with fear, or (one in many) shout and throw a brick. Fear adds up with every hit and wears off slowly.
// strecha.js owns the men and their states; here are their heads (gaze, notice) and the state 'scare' (what they do about it).
import { THREE, clamp } from './core.js';

const R = Math.random, V = () => new THREE.Vector3(), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const pickBy = (w) => { let s = 0; for (const k in w) s += w[k]; let x = R() * s; for (const k in w) { x -= w[k]; if (x <= 0) return k; } return Object.keys(w)[0]; };
const SIGHT = 1.15;            // rad: how far to the side of where he looks he still sees somebody fall
const NEAR = 5.5, MID = 9;       // m: right beside him; on the same part of the roof
const _a = V(), _b = V();

/** game: { people, perch {x, z}, heli(), clock(), onDeck(x, z, m), things: [[x, z, r]], covers: [[x, z]], yell, calm(man) drops what he holds and his errand, back(man), surrender(man), place(man, steps), strip(x, z, yaw), keep(p), brick(man) } */
export function makeMinds(game) {
  const { people } = game, rioters = () => people.filter((m) => m.role === 'rioter'), pos = (m) => m.p.pos;
  const of = (m) => m.mind ??= { fear: 0, nerve: m.boss ? 0.45 : 0.7 + R() * 0.65, slow: 0.8 + R() * 0.7, queue: [], look: null, face: null, next: R() * 4, at: V(), heliAt: 0 };
  const alive = (m) => m.state !== 'dead' && !/^(fall|air|ground)$/.test(m.state), idleNow = (m) => m.role === 'rioter' && !m.surrendered && /^(idle|return|fetch|light|carry|aim|cower)$/.test(m.state);
  let last = null;             // what the others did at the last hit: nobody wants to see six men do the same

  /** Something happened: `man` was hit (or a round struck at `at`, nobody hurt: miss). Everybody gets to know about it in his own time. */
  function notice(man, { at = null, miss = false, loud = 1 } = {}) {
    const P = (at ?? pos(man)).clone(), t = game.clock(); last = { t, did: {} };
    for (const m of people) {
      if (m === man || !alive(m)) continue; const M = of(m), dx = P.x - pos(m).x, dz = P.z - pos(m).z, d = Math.hypot(dx, dz); if (miss && d > 3.2) continue;
      const off = Math.abs(wrap(Math.atan2(dx, dz) - m.p.yaw - (m.p.gz?.y ?? 0))), seen = off < SIGHT, near = d < NEAR;
      // seen: a fifth of a second to a second; heard behind his back: later; far off and not seen: some notice only when the others stare, some never
      const delay = M.slow * (seen ? 0.2 + R() ** 1.6 * 0.95 + d * 0.025 : near ? 0.4 + R() * 1.0 : 1.1 + R() * 1.8);
      if (!seen && !near && R() > 0.5 * loud) continue;
      M.queue.push({ t: t + delay, man: miss ? null : man, at: P, seen, near, d, miss });
    }
  }
  function see(m, e) {
    const M = of(m), t = game.clock(), sub = e.miss ? 0.35 : 1;
    M.look = { man: e.man, at: e.at, until: t + 0.9 + R() * 1.9 + (e.near ? 0.5 : 0), again: R() < 0.55 ? 1 : 0 };
    if (!e.seen) M.face = { man: e.man, at: e.at, from: t + 0.08 + R() * 0.2, until: t + 1.8 + R() * 2.2 };      // (the head goes first, the body after it)
    M.fear += (e.near ? 0.5 : e.d < MID ? 0.34 : 0.18) * M.nerve * sub; if (m.role === 'hostage') { if (e.near) m.p.jolt(_a.set(R() - 0.5, 0, R() - 0.5).normalize(), 0.45); return; }
    if (m.surrendered) { if (m.sub === 'prone' && e.near) m.p.jolt(_a.set(R() - 0.5, 0, R() - 0.5).normalize(), 0.4); return; }
    if (m.state === 'scare') { if (m.act.hold) m.act.hold += 1 + R() * 2; if (/^(terrified|defy)$/.test(m.act.kind) && m.act.step === 1 && R() < 0.6) m.act.t = Math.min(m.act.t, 0.4); return; }
    if (m.role !== 'rioter') return;
    // what to do about it, a moment after he has understood
    const p = e.miss ? 0.75 : e.near ? 0.95 : e.d < MID ? 0.65 + M.fear * 0.3 : 0.12 + M.fear * 0.25, busy = m.mission === 'arson' ? 0.25 : 1;
    if (R() < p * busy) M.plan = { t: t + M.slow * (0.15 + R() * (e.near ? 0.65 : 1.2)), e };
  }
  function decide(m, e) {
    const M = of(m), brave = m.boss || M.nerve < 0.85, others = rioters().filter((o) => o !== m && o !== e.man && !o.surrendered && o.state === 'idle' && pos(o).distanceTo(pos(m)) < 5);
    const w = { duck: 2.4, flat: 3, cover: 3, crawl: 1.7, panic: 1.1, terrified: 1.0, behind: others.length ? 1.2 : 0, help: e.man && !e.miss && e.near && e.man.role !== 'hostage' ? 0.9 : 0, defy: brave ? 0.7 : 0.1, brick: brave ? 0.7 : 0.15 };
    if (e.near || e.miss) { w.defy *= 0.4; w.brick *= 0.5; } if (e.miss) { w.help = 0; w.duck *= 2; w.panic *= 0.4; } if (last) for (const k in last.did) w[k] /= 1 + 2.5 * last.did[k];
    const kind = pickBy(w); if (last) last.did[kind] = (last.did[kind] || 0) + 1; begin(m, kind, e);
  }
  /** He starts to do it. kinds: duck flat cover crawl behind panic terrified help defy brick; also lie (he is down already and stays there) */
  function begin(m, kind, e = {}) {
    const M = of(m); game.calm(m); M.plan = null; m.state = 'scare'; m.lie = null; m.act = { kind, step: 0, t: 0, e, hold: 2.6 + M.fear * 2.2 + R() * 3.2 }; if (kind === 'lie') { m.act.kind = 'flat'; m.act.step = 3; m.act.t = m.act.hold; m.act.hold = 0; m.lie = game.strip(pos(m).x - Math.sin(m.p.yaw), pos(m).z - Math.cos(m.p.yaw), m.p.yaw); m.p.play('Prone', { fade: 0.45 }); }
  }
  /** Struck himself, and on his feet again: he looks for shelter. */
  const hide = (m) => begin(m, pickBy({ duck: 3, flat: 2.2, cover: 2.6, crawl: 1.8 }));

  /** Is there room to go down at (x, z): nobody lies there, nobody crouches there. */
  const room = (m, x, z) => people.every((o) => { if (o === m || !alive(o)) return true; const q = game.floorOf(o); return q ? game.toStrip(q, x, z) > 0.72 : Math.hypot(pos(o).x - x, pos(o).z - z) > 0.62; });
  /** A place out of the marksman's sight that nobody else has: behind the parapet toward him, or behind something. */
  function shelter(m) {
    let best = null, bc = 1e9; for (const c of game.covers) { if (rioters().some((o) => o !== m && ((o.act?.spot && o.state === 'scare' && Math.hypot(o.act.spot[0] - c[0], o.act.spot[1] - c[1]) < 0.8) || Math.hypot(pos(o).x - c[0], pos(o).z - c[1]) < 0.7)) || !room(m, c[0], c[1])) continue; const d = Math.hypot(c[0] - pos(m).x, c[1] - pos(m).z) + R() * 1.6; if (d < bc) { bc = d; best = c; } } return best;
  }
  const turn = (p, x, z, dt, max = 5.5) => { const d = wrap(Math.atan2(x - p.pos.x, z - p.pos.z) - p.yaw); p.yaw += clamp(d * (1 - Math.exp(-7 * dt)), -max * dt, max * dt); return Math.abs(d); };
  const crouch = (m, A, step) => { A.step = step; A.t = m.p.play('CowerDown', { once: true, fade: 0.25, speed: 1.55 + R() * 0.75 }) * 0.93; };

  /** The state 'scare', every frame. */
  function act(m, dt) {
    const A = m.act, p = m.p, M = of(m), E = game.perch; A.t -= dt; A.age = (A.age || 0) + dt;
    // down behind his own arms, a while, up again: the end of most of these
    if (A.step === 'down') { if (A.spot) turn(p, E.x, E.z, dt, 3); if (A.t <= 0) { A.step = 'low'; A.t = A.hold; p.play('Cower', { fade: 0.4, at: R() * 3 }); } return; }
    if (A.step === 'low') { if (A.t <= 0) { if (M.fear > 1.7 && !m.boss && R() < 0.22) { game.surrender(m); return; } A.step = 'up'; A.t = p.play('CowerUp', { once: true, fade: 0.35, speed: 0.95 + R() * 0.35 }) * 0.94; } return; }
    if (A.step === 'up') { if (A.t <= 0) game.back(m); return; }
    switch (A.kind) {
      case 'duck': {          // (on the spot, or a step or two aside where nobody is)
        if (A.step === 0) { A.step = 1; A.t = 2; A.go = null; if (!room(m, pos(m).x, pos(m).z)) for (let r = 0.5; r < 2.6 && !A.go; r += 0.35) for (let i = 0, a = R() * 6.283; i < 10 && !A.go; i++, a += 0.628) { const x = pos(m).x + Math.sin(a) * r, z = pos(m).z + Math.cos(a) * r; if (game.onDeck(x, z, -0.2) && room(m, x, z) && game.things.every(([u, v, q]) => Math.hypot(x - u, z - v) > q + 0.3)) A.go = [x, z]; } }
        if (!A.go || A.t <= 0 || p.walkTo(A.go[0], A.go[1], dt, 2)) crouch(m, A, 'down'); break;
      }
      case 'flat': {
        if (A.step === 0) { const q = game.place(m, [0]); if (q.cost > 3.2) { A.kind = R() < 0.5 ? 'cover' : 'duck'; return; } m.lie = game.strip(pos(m).x, pos(m).z, q.yaw); A.yaw = q.yaw; A.step = 1; A.t = 0.55; }
        if (A.step === 1) { const d = wrap(A.yaw - p.yaw); p.yaw += clamp(d * (1 - Math.exp(-9 * dt)), -7 * dt, 7 * dt); if (Math.abs(d) < 0.5 || A.t <= 0) { A.step = 2; A.t = p.play('StandFall', { once: true, fade: 0.14, speed: 1.1 + R() * 0.3 }) * 0.97; } }
        else if (A.step === 2) { const d = wrap(A.yaw - p.yaw); p.yaw += clamp(d * (1 - Math.exp(-4 * dt)), -2 * dt, 2 * dt); game.keep(p, dt); if (A.t <= 0) { A.step = 3; A.t = A.hold; p.play('Prone', { fade: 0.4 }); } }
        else if (A.step === 3) { if (A.t <= 0) { if (M.fear > 1.7 && !m.boss && R() < 0.3) { game.surrender(m); return; } A.step = 4; A.t = p.play('GetUp', { once: true, fade: 0.35, speed: 1.05 + R() * 0.35 }) * 0.96; } }
        else if (A.step === 4) { if (A.t <= 0) { m.lie = null; game.back(m); } }
        break;
      }
      case 'cover': case 'behind': case 'help': case 'aside': {
        if (A.step === 0) {
          if (A.kind === 'behind') { const o = rioters().filter((o) => o !== m && !o.surrendered && o.state === 'idle').sort((x, y) => pos(x).distanceTo(pos(m)) - pos(y).distanceTo(pos(m)))[0]; if (o) { const a = Math.atan2(pos(o).x - E.x, pos(o).z - E.z) + (R() - 0.5) * 0.5; A.spot = [pos(o).x + Math.sin(a) * 0.75, pos(o).z + Math.cos(a) * 0.75]; A.mate = o; if (R() < 0.6) of(o).look = { man: m, until: game.clock() + 1.5 + R() * 1.5 }; } }
          else if (A.kind === 'help') { const o = A.e.man, a = Math.atan2(pos(m).x - pos(o).x, pos(m).z - pos(o).z); A.spot = [pos(o).x + Math.sin(a) * 0.95, pos(o).z + Math.cos(a) * 0.95]; A.mate = o; }
          else A.spot ??= shelter(m);
          if (!A.spot || !game.onDeck(A.spot[0], A.spot[1], 0.05)) { A.spot = null; crouch(m, A, 'down'); return; } A.step = 1; A.t = 5; A.v = A.kind === 'help' ? 2.3 + R() * 0.6 : 2.7 + R() * 0.9;
        }
        if (A.step === 1 && (A.t <= 0 || p.walkTo(A.spot[0], A.spot[1], dt, A.v))) {
          if (A.kind === 'help' && A.mate) { A.step = 2; A.t = p.play('Beckon', { once: true, fade: 0.3, speed: 1.15 }) * 0.8; of(m).look = { man: A.mate, until: game.clock() + 2.5 }; if (R() < 0.8) game.yell(m, ['Vstávaj! Poď, k zemi!', 'Kde ťa trafili? Ukáž!', 'Drž sa, kryjem ťa!'][Math.floor(R() * 3)]); } else if (A.kind === 'aside') { game.back(m); } else { A.kind = 'duck'; A.step = 0; }
        } else if (A.step === 2) { turn(p, pos(A.mate).x, pos(A.mate).z, dt); if (A.t <= 0) { A.spot = null; A.kind = 'duck'; A.step = 0; } }
        break;
      }
      case 'crawl': {
        if (A.step === 0) { A.spot = shelter(m); if (!A.spot || Math.hypot(A.spot[0] - pos(m).x, A.spot[1] - pos(m).z) < 0.9) { A.spot = null; crouch(m, A, 'down'); return; } A.step = 1; A.t = Math.min(1.05, p.play('CowerDown', { once: true, fade: 0.2, speed: 2.3 })); }
        if (A.step === 1) { turn(p, A.spot[0], A.spot[1], dt); if (A.t <= 0) { A.step = 2; A.t = 6; } }
        else if (A.step === 2 && (A.t <= 0 || p.walkTo(A.spot[0], A.spot[1], dt, 1.7, 'RRunCrawl'))) { A.step = 'down'; A.t = 0.01; }
        break;
      }
      case 'panic': {
        if (A.step === 0) { A.left = 2 + Math.floor(R() * 2); A.step = 1; A.spot = null; }
        if (A.step === 1) {
          if (!A.spot) { for (let i = 0; i < 12 && !A.spot; i++) { const a = R() * 6.283, r = 1.8 + R() * 2.4, x = pos(m).x + Math.sin(a) * r, z = pos(m).z + Math.cos(a) * r; if (game.onDeck(x, z, -0.3) && game.things.every(([u, v, q]) => Math.hypot(x - u, z - v) > q + 0.4)) A.spot = [x, z]; } A.t = 2.4; if (!A.spot) { crouch(m, A, 'down'); return; } }
          if (A.t <= 0 || p.walkTo(A.spot[0], A.spot[1], dt, 3.1 + M.slow * 0.3)) {
            A.spot = null; A.left--; const f = [Math.sin(p.yaw), Math.cos(p.yaw)];
            if (A.left <= 0) { const clear = game.clearAhead(m) && [1, 1.9, 2.7].every((d) => game.onDeck(pos(m).x + f[0] * d, pos(m).z + f[1] * d, 0)); if (clear && R() < 0.65) { A.step = 2; A.t = p.play('RTrip', { once: true, fade: 0.15, speed: 1.2 }) * 0.97; } else { A.kind = R() < 0.5 ? 'flat' : 'duck'; A.step = 0; } }
          }
        } else if (A.step === 2) { game.keep(p, dt); if (A.t <= 0) { A.kind = 'flat'; A.step = 3; A.t = A.hold; m.lie = game.strip(pos(m).x - Math.sin(p.yaw), pos(m).z - Math.cos(p.yaw), p.yaw); p.play('Prone', { fade: 0.45 }); } }
        break;
      }
      case 'terrified': if (A.step === 0) { A.step = 1; A.t = 2.2 + R() * 2.6; p.play('RScared', { fade: 0.35, at: 1 + R() * 5 }); } else if (A.t <= 0) { A.kind = 'duck'; A.step = 0; } break;
      case 'defy': if (A.step === 0) { A.step = 1; A.t = p.play('Taunt', { once: true, fade: 0.3 }); M.look = { at: new THREE.Vector3(E.x, E.y + 1, E.z), until: game.clock() + 3 }; game.yell(m, ['Strieľaš do neozbrojených, ty hrdina!', 'Poď sem dole, keď si taký chlap!', 'Nás nezastrašíš!'][Math.floor(R() * 3)]); } else { turn(p, E.x, E.z, dt, 3); if (A.t <= 0) game.back(m); } break;
      case 'brick': {
        if (A.step === 0) { A.step = 1; A.t = p.play('CowerDown', { once: true, fade: 0.22, speed: 1.9 }) * 0.72; }
        else if (A.step === 1) { turn(p, E.x, E.z, dt, 4); if (A.t <= 0) { A.brick = game.brick(m); A.step = 2; A.t = p.play('CowerUp', { once: true, fade: 0.3, speed: 1.5 }) * 0.85; } }
        else if (A.step === 2) { turn(p, E.x, E.z, dt, 5); if (A.t <= 0) { A.step = 3; A.t = p.play('Throw', { once: true, fade: 0.2 }); } }
        else { if (A.brick && p.clipT > 0.42) { A.brick.go(); A.brick = null; } if (A.t <= 0) { A.kind = 'duck'; A.step = 0; } }
        break;
      }
      default: game.back(m);
    }
  }
  /** Something takes him out of it (a hit, giving up). */
  function drop(m) { if (m.act?.brick) m.act.brick.fall(); m.act = null; if (m.mind) m.mind.plan = null; }

  const head = (o, out) => o.p.bones.head.getWorldPosition(out);
  /** Where he looks, what he has just understood, what he makes up his mind to do. */
  function update(m, dt) {
    const M = of(m), p = m.p, t = game.clock(); M.fear = Math.max(0, M.fear - dt * 0.045); if (!alive(m)) { p.gaze = null; return; }
    for (let i = M.queue.length - 1; i >= 0; i--) if (t >= M.queue[i].t) see(m, M.queue.splice(i, 1)[0]);
    if (M.plan && t >= M.plan.t) { if (idleNow(m)) decide(m, M.plan.e); else if (m.state !== 'throw') M.plan = null; }
    if (M.face && t > M.face.until) M.face = null;
    let L = M.look; if (L && t > L.until) { M.look = null; if (L.again) M.glance = { t: t + 0.9 + R() * 2.4, L }; L = null; M.next = t + 0.5 + R() * 2; }      // (he looks back once more)
    if (M.glance && t > M.glance.t) { const g = M.glance.L; M.glance = null; M.look = L = { ...g, until: t + 0.5 + R() * 1.1, again: 0 }; }
    // nothing going on: the eyes wander. To the next man, the one who carries fire, the burning roof, the marksman, and to the helicopter as soon as they hear it
    const H = game.heli(), fly = H?.visible && H.position.distanceTo(p.pos) < 430; if (fly && !M.heliAt) M.heliAt = t + 0.5 + R() * 5;
    if (!L && t > M.next) {
      const hear = fly && t > M.heliAt, near = people.filter((o) => o !== m && pos(o).distanceTo(pos(m)) < 7), fire = people.find((o) => o !== m && o.item?.lit), len = 1.1 + R() * 2.8;
      const k = pickBy({ none: hear ? 0.5 : 2.2, mate: near.length ? 2.2 : 0, fire: fire ? 2 : 0, gun: 1.2, roof: 1, heli: hear ? 9 : 0 });
      M.look = L = k === 'none' ? null : k === 'mate' ? { man: near[Math.floor(R() * near.length)], until: t + len } : k === 'fire' ? { man: fire, until: t + len } : k === 'gun' ? { at: new THREE.Vector3(game.perch.x, game.perch.y + 1.2, game.perch.z), until: t + len } : k === 'heli' ? { heli: H, until: t + 2.5 + R() * 6 } : { at: new THREE.Vector3(-20 - R() * 20, 12, 2), until: t + len }; M.next = t + (L ? len : 1 + R() * 3);
    }
    if (L) { if (L.heli) _b.copy(L.heli.position).setY(L.heli.position.y + 2); else if (L.man) head(L.man, _b); else _b.copy(L.at); if (!p.gaze) p.gaze = V().copy(_b); else p.gaze.copy(_b); } else p.gaze = null;
  }
  /** Standing about, which way he turns his body: after the man he heard behind his back, otherwise → false. */
  function facing(m, dt) { const F = of(m).face; if (!F || game.clock() < F.from) return !!F; const q = F.man ? pos(F.man) : F.at; if (q.distanceTo(pos(m)) > 0.4) turn(m.p, q.x, q.z, dt, 3.6 - of(m).slow); return true; }
  return { notice, update, act, begin, hide, drop, facing, of };
}
