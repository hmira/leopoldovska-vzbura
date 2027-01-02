// Leopoldovská vzbura — Kapitola 7: the last five are led out one by one. A mattress smoulders in the last room and the smoke comes down, so
// there is a hurry. The player takes one man by the arm, leads him down the corridor to the corner where a colleague waits, hands him over
// and runs back, because meanwhile the one who stayed with the rest cannot manage alone:
//   scuffle  one of them has pinned him to the wall · bunk  one holds on to a bed with his legs, he is pulled off on "RAZ!"
//   free     one has got his hands free              · runner one has slipped out and comes down the corridor
// The man who is led does not come for nothing either (TRAITS): he pulls aside (the opposite key), tries a head-butt (step back), sits down,
// or cannot breathe and must not be hurried. A new trouble: a start in begin(), what the man does in step(), what can be done in action().
import { clamp, damp, smooth, wrapAngle } from './core.js';
import { V, rnd, pick, walkable, findPath, collide, sees, DOOR } from './chodby_build.js';
import { Way, Track, flat, WAY_OUT } from './chodby_out.js';
import { play } from './chodby_sound.js';
import { sfx } from './audio.js';
import { grips } from './hold_man.js';
import { leadSpot } from './chodby_crew.js';

const SMOKE = 250;                                           // seconds until nobody can stay in that room
const CORNER = [{ x: 10.35, z: -26.0 }, { x: 9.3, z: -25.0 }], GUARD = { x: 12.3, z: -25.3 }, INSIDE = { x: 11.7, z: -46.2 };
export const FIRE = { x: 7.6, z: -47.4 };
/* where one who has torn himself loose runs to */
const REFUGE = [[10.5, -29.2], [8.2, -41.8], [12.9, -41.8], [8.3, -46.2], [13.4, -45.6], [2.4, -25.4], [-3, -25.4]];
/* beside a bed, and which way the bed is */
const BEDS = [{ x: 13.85, z: -50.35, bx: 14.6, bz: -50.35 }, { x: 6.9, z: -50.5, bx: 6.9, bz: -51.3 }];
/* what a man does while he is led: how often, and which of the things; walk, run = how fast he can be led */
const TRAITS = {
  mild: { every: [5, 8], does: ['side'], walk: 1.6, run: 2.9, line: 'Idem, idem. Len ma neškrť.' },
  bull: { every: [2.6, 4.4], does: ['side', 'side', 'butt'], walk: 1.55, run: 2.7, turn: 0.8, line: 'Ty si ma chytil? Počkaj vonku!' },
  mule: { every: [4, 6], does: ['side', 'sit'], walk: 1.4, run: 2.5, line: 'Ja nikam nejdem. Neponáhľam sa.' },
  sick: { every: [6, 9], does: ['cough'], walk: 1.35, run: 1.9, line: 'Nemôžem… dýchať…' },
  sly: { every: [3.4, 5.2], does: ['side', 'butt'], walk: 1.6, run: 2.9, line: 'Povoľ trochu, veď ti neujdem.' },
};
/* how far he looks aside while his hands are on a man (rad), and how far ahead of him the two of them turn about (m) */
/** The jerk itself (0 … 1), u seconds from its start: there in a tenth of a second, back in a third. */
const yank = (u) => (u <= 0 || u > 0.5 ? 0 : u < 0.1 ? 1 - (1 - u / 0.1) ** 3 : u < 0.16 ? 1 : 1 - smooth((u - 0.16) / 0.34));
export const NECK = 0.8; const PIVOT = 0.28;
const TAKE = ['Mám ho. Bež po ďalšieho!', 'Daj ho sem. Utekaj späť!', 'Je môj. Pohni, dymí sa tam!', 'Mám. Koľkí ešte?', 'Poď, hrdina, ideme na dvor.'];

export class Relay extends Way {
  constructor(A, list) {
    super(A); this.CALL = 'Pohyb! Nezastavuj!'; this.list = list; this.stage = 'start'; this.smoke = 0; this.ward = null; this.hold = null; this.trouble = null; this.due = null; this.handed = 0; this.coughT = 4; this.told = 0;
    const [k2, k3, k4, k5] = A.mates; this.inside = k2; this.corner = [k3, k4]; this.guard = k5; this.corner.forEach((k, i) => { k.home = CORNER[i]; k.charge = null; });
    const T = ['mild', ...['bull', 'mule', 'sick', 'sly'].sort(() => rnd() - 0.5)]; list.forEach((m, i) => { m.how = 'floor'; m.airT = 0; m.dare = 0; m.trait = TRAITS[T[(i + 1) % T.length]]; m.ctl = (dt) => this.step(m, dt); });
    // the first return finds something simple; one who was not searched will have his hands free sooner or later
    const K = ['bunk', 'free', 'runner'].sort(() => rnd() - 0.5); this.plan = ['scuffle', ...K];
    for (const k of A.mates) { k.work(null); if (k.kit !== 'shield') k.setTool('baton'); k.goal = null; k.hold = null; k.lift = null; k.calm = true; }
  }
  get done() { return this.list.every((m) => m.state === 'gone'); }
  get left() { return this.list.filter((m) => m.state === 'cuffed'); }
  /** Holding a man he is one body with him: a hundred kilos before him do not go round with his eyes. The two have a heading of their own that starts and stops
      slowly and turns about the point between them; the head turns on its neck only so far (NECK), further he looks only as the two of them come round.
      Called before he moves; P.body = the heading of his chest and his shoulders while he has hold of a man. */
  body(dt) {
    if (this.P.hoist) return;
    const { P, hold: H } = this; if (!H || !P.lead) { P.body = null; if (H) { H.yaw = P.yaw; H.w = 0; } return; }
    { // he stops where the man stops: against a wall the man is between him and it, he does not walk through him
      const m = H.m, x = P.pos.x - m.pos.x, z = P.pos.z - m.pos.z, d = Math.hypot(x, z) || 1e-3, g = 0.52 - d; if (g > 0) { const k = Math.min(g, 2.5 * dt); P.pos.x += x / d * k; P.pos.z += z / d * k; const i = (P.vel.x * x + P.vel.z * z) / d; if (i < 0) { P.vel.x -= x / d * i; P.vel.z -= z / d * i; } } }
    H.yaw ??= P.yaw; H.w ??= 0; const m = H.m, p = H.pull, v = Math.hypot(P.vel.x, P.vel.z), off = wrapAngle(P.yaw - H.yaw), T = m.trait.turn || 1, top = (v > 1.9 ? 1.0 : v > 0.4 ? 1.35 : 1.15) * T;
    let want = Math.abs(off) < 0.04 ? 0 : clamp(off * 2.3, -top, top); if (p?.kind === 'side' && p.y) want -= p.side * 2.4 * p.y;          // he drags him round to his side
    H.w += (want - H.w) * (1 - Math.exp(-dt / (0.34 / T)));
    const a = H.yaw + H.w * dt, b = a + Math.sign(H.w) * 0.18, tight = Math.abs(H.w) > 0.05 && !walkable(P.pos.x, P.pos.z, P.pos.x - Math.sin(b) * 0.62, P.pos.z - Math.cos(b) * 0.62); if (tight) {
      // in a narrow place they shuffle round: slowly, and only as far as the man himself can come after the hands
      const at = Math.atan2(-(m.pos.x - P.pos.x), -(m.pos.z - P.pos.z)), lag = wrapAngle(H.yaw - Math.atan2(0.2, 0.56) * -1 - at), s = Math.sign(H.w), top = 0.7 * clamp(1 - (lag * s - 0.25) / 0.3, 0, 1); if (Math.abs(H.w) > top) H.w = s * Math.max(top, Math.abs(H.w) * Math.exp(-6 * dt)); H.jam = (H.jam || 0) + dt; P.pos.x += Math.sin(b) * 0.7 * dt; P.pos.z += Math.cos(b) * 0.7 * dt; } else H.jam = 0;          // a wall in the way of the man: a step back first
    { // the man has a bed or a corner before him and he is pushed on: the two of them go round it, to the side where there is room
      const k = this.A.keys, on = k.has('KeyW') || k.has('ArrowUp') || this.A.stickY() > 0.3, F = this.ahead(), R = { x: -F.z, z: F.x }; H.stuck = on && (H.real ?? 1) < 0.35 ? (H.stuck || 0) + dt : Math.max(0, (H.stuck || 0) - 3 * dt);
      if (H.stuck > 0.15) { if (!H.round) for (const d of [0.25, 0.45, 0.7, 0.95]) { const s = [1, -1].map((q) => q * (H.w > 0 ? -1 : 1)).find((q) => walkable(m.pos.x + R.x * q * d, m.pos.z + R.z * q * d, m.pos.x + R.x * q * d + F.x * 0.4, m.pos.z + R.z * q * d + F.z * 0.4)); if (s) { H.round = s; break; } } if (H.round) for (const o of [P.pos, m.pos]) { o.x += R.x * H.round * 0.75 * dt; o.z += R.z * H.round * 0.75 * dt; } } else if (!H.stuck) H.round = 0; }
    const n = H.yaw + H.w * dt; P.pos.x += (Math.sin(n) - Math.sin(H.yaw)) * PIVOT; P.pos.z += (Math.cos(n) - Math.cos(H.yaw)) * PIVOT; H.yaw = n; P.body = n;
    P.yaw = n + clamp(wrapAngle(P.yaw - n), -NECK, NECK);
  }
  /** Where the hands lie on him once he has his pose of this frame. */
  regrip() { if (this.P.hoist) super.regrip(); else if (this.P.lead && this.hold) Object.assign(this.P.lead, grips(this.hold.m)); }
  ahead() { const a = this.P.body ?? this.P.yaw; return { x: -Math.sin(a), z: -Math.cos(a) }; }
  near(p) { return flat(p, this.P.pos); }

  update(dt) {
    this.t += dt; const { A, P } = this;
    if (this.stage === 'start' && this.t > 2) { this.stage = 'go'; A.goal('escort'); A.speak(this.inside, 'Horí tu matrac, udusíme sa! Ber ich po jednom, ja postrážim zvyšok!'); A.speak(this.corner[0], 'Čakáme na rohu chodby. Vždy mi ho odovzdaj a bež späť!'); A.tip('Podíď k ležiacemu a podrž <kbd>E</kbd>: postaviť na nohy', 6000); }
    if (this.stage === 'go') this.smoke = Math.min(1, this.smoke + dt / SMOKE); A.fire(this.done ? null : { ...FIRE, k: 0.12 + 0.88 * this.smoke });
    this.hoisting(dt); this.leading(dt); this.schedule(dt); this.troubles(dt); this.crew(dt); this.apart(dt); this.smoking(dt);
    P.leadMax = this.ward ? (this.hold?.dazed > 0 ? { walk: 0.45, run: 0.45 } : { walk: this.pace().walk, run: this.pace().run }) : null;
  }
  smoking(dt) {
    const { A } = this, s = this.smoke; if ((this.coughT -= dt) <= 0) { this.coughT = 2.2 + rnd() * 5 * (1.3 - s); const L = [...this.left, this.inside].filter((m) => m.pos.z < DOOR.z); if (L.length && s > 0.12) { const m = pick(L); play('cough', V(m.pos.x, 0.7, m.pos.z)); if (m.state) m.jerk = 0.4; } if (s > 0.55 && this.P.pos.z < DOOR.z) { play('cough', this.P.pos); this.P.shake = Math.max(this.P.shake, 0.25); } }
    const say = (n, at, fn) => { if (s > at && this.told < n && !this.done) { this.told = n; fn(); } };
    say(1, 0.3, () => this.left.length && A.yell(pick(this.left), 'Dusím sa! Zoberte ma odtiaľto!')); say(2, 0.5, () => A.speak(this.inside, 'Dym už mám po pás! Pridaj!')); say(3, 0.8, () => A.radio('VELÍN', 'Sokol, hasiči sú na schodoch. Máš necelú minútu, potom tam nikto nesmie.'));
    if (s >= 1 && !this.over && !this.done) this.giveUp();
  }
  /** Too late: men in masks carry out whoever is still there. */
  giveUp() {
    const { A, P } = this; this.over = true; A.radio('VELÍN', 'Dosť, Sokol, von! Zvyšok vynesú hasiči v maskách.');
    A.blackout('Zvyšok vyniesli hasiči v maskách', () => { let n = 0; for (const m of this.list) if (m.state !== 'gone') { m.vanish(); n++; } A.stats.missed += n; this.free(); this.trouble = this.due = null; for (const k of this.A.mates) { k.charge = null; k.struggle = false; k.crouch = false; } if (P.pos.z < -30) { P.pos.set(10.5, 0, -29); P.yaw = 0; } });
  }

  /* ── leading one by the arm */
  pace() { return this.ward?.fallen ? { walk: 0.5, run: 0.5 } : this.ward?.trait || TRAITS.mild; }
  take(m) { if (this.ward) return; this.ward = m; m.how = 'ward'; m.fallen = false; m.dazed = 0; this.hold = { m, grip: 1, next: m.trait.every[0] * (0.6 + 0.5 * rnd()), lean: 0, off: 0, pull: null }; if (!m.said) { m.said = true; this.A.yell(m, m.trait.line); } if (!this.A.flag('wardTip')) this.A.tip('Držíš ho. Veď ho chodbou na roh ku kolegovi · <kbd>Shift</kbd> popohnať (viac sa trhá)', 7000); }
  free() { if (this.ward?.bind?.by === this.P) this.ward.bind.lift = 0; this.ward = null; this.hold = null; this.P.lead = null; this.P.body = null; }
  leading(dt) {
    if (this.P.hoist) return;
    const H = this.hold, { P, A } = this; if (!H) { P.lead = null; return; } const m = H.m; if (m.state !== 'led') { this.free(); return; }
    const v = Math.hypot(P.vel.x, P.vel.z), run = v > 1.9, F = this.ahead(), R = { x: -F.z, z: F.x };
    if (this.near(m.pos) > 1.55) { H.off += dt; if (H.off > 0.5) { this.free(); m.how = 'stand'; A.tip('Pustil si ho', 1800); return; } } else H.off = 0;
    const p = H.pull; H.lean = p?.y ? p.side * 0.27 * p.y : damp(H.lean, 0, 14, dt); m.yank = p?.y ? p.side * p.y : damp(m.yank || 0, 0, 16, dt); H.dazed = Math.max(0, (H.dazed || 0) - dt);
    if (!p) {
      H.grip = Math.min(1, H.grip + 0.13 * dt); if (v > 0.5 && !m.fallen) H.next -= dt * (run ? 1.7 : 1); if (m.trait === TRAITS.sick && run) { H.rush = (H.rush || 0) + dt; if (H.rush > 1.6) { H.rush = 0; this.drop(m, 'Nevládzem… dym…'); } } else H.rush = 0;
      if (H.next <= 0 && P.pos.z > DOOR.z + 0.6) this.act(m); else if (H.next <= 0) H.next = 0.6;          // never in the hole itself
    } else {
      p.t += dt; if (p.kind === 'side') {
        // he wrenches himself: a look to the side, and then one short hard jerk of the whole body, and another. No amount of pushing back stops that, a blow does.
        this.signs(m, dt, true, -p.side); const u = p.t - p.at; p.y = yank(u);
        if (u >= 0 && !p.gone) { p.gone = true; p.n++; H.grip -= (m.trait === TRAITS.bull ? 0.36 : 0.3) * (run ? 1.2 : 1); P.vel.x += R.x * p.side * 1.5; P.vel.z += R.z * p.side * 1.5; P.shake = Math.max(P.shake, 0.4); P.roll += p.side * 0.035; play('cloth', m.pos); sfx.thud(m.pos); if (rnd() < 0.4) this.A.yell(m, pick(['Pusti!', 'Nechaj ma!', 'Daj ruky preč!'])); }
        if (u > 0.55) { if (H.grip <= 0) { this.lost(m); return; } p.gone = false; p.at = p.t + 0.25 + rnd() * 0.4; if (rnd() < 0.45) p.side = -p.side; }
      } else if (p.kind === 'butt') {
        const back = A.keys.has('KeyS') || A.keys.has('ArrowDown') || A.stickY() < -0.45; m.bow = damp(m.bow || 0, p.t < 0.75 ? -0.9 : 1.6, p.t < 0.75 ? 5 : 16, dt);
        if (p.t < 0.95 && back && p.t > 0.12) { P.shove = V(-F.x, 0, -F.z).multiplyScalar(1.6); this.calmed(m, 'Uhol si sa'); } else if (p.t >= 0.95) { sfx.thud(P.pos); A.hit(11, m.pos); H.grip -= 0.55; H.pull = null; H.next = this.pause(m); if (H.grip <= 0) this.lost(m); }
      }
    }
    if (!m.fallen && !(m.up > 0)) m.toes();
    if (!this.hold) return; if (m.bind) { m.bind.lift = 1; m.bind.by = P; } P.lead = m.fallen || m.up > 0 ? null : { ...grips(m), k: p?.kind === 'side' ? 1 : 0 };
  }
  pause(m) { const [a, b] = m.trait.every; return a + rnd() * (b - a); }
  act(m) {
    const H = this.hold, kind = pick(m.trait.does); if (kind === 'sit') { this.drop(m, pick(['Ďalej nejdem! Nes ma!', 'Nikam nejdem.'])); return; } if (kind === 'cough') { play('cough', m.pos); m.jerk = 1; H.next = this.pause(m); if (rnd() < 0.5) this.A.yell(m, 'Pomaly… prosím ťa.'); return; }
    H.pull = { kind, side: rnd() < 0.5 ? -1 : 1, t: 0, k: 0, y: 0, n: 0, at: 0.45 }; if (kind === 'side' && !this.A.flag('sideTip')) this.A.tip('Trhá sa. Udri ho obuškom: <kbd>ľavé tlačidlo</kbd>', 3200); if (kind === 'butt' && !this.A.flag('buttTip')) this.A.tip('Zakláňa hlavu: ustúp, <kbd>S</kbd>!', 2600); if (rnd() < 0.5) this.A.yell(m, pick(['Pusti!', 'Daj tie ruky preč!', 'Mňa nepotiahneš!']));
  }
  drop(m, text) { const H = this.hold; H.next = this.pause(m); H.pull = null; m.fallen = true; m.p.play('CowerDown', { once: true, fade: 0.3, speed: 1.6 }); if (text) this.A.yell(m, text); }
  calmed(m, text) { const H = this.hold; H.pull = null; H.next = this.pause(m); H.grip = Math.min(1, H.grip + 0.25); m.bow = 0.4; this.A.stats.caught++; if (text && !this.A.flag('c' + text)) this.A.tip(text, 1500); }
  /** He tears himself away and runs. */
  lost(m) { this.free(); this.A.stats.slip++; m.how = 'loose'; m.there = false; m.looseT = 0; m.ref = this.refuge(m); sfx.thud(m.pos); this.P.shake = 0.5; this.A.yell(m, pick(['Mňa nedostaneš!', 'Zbohom, fízel!'])); this.A.tip('Vytrhol sa ti! Dobehni ho a <kbd>E</kbd>', 2800); }
  refuge(m) { let best = null, bd = -1; for (const [x, z] of REFUGE) { const d = flat(m.pos, { x, z }); if (d < 2.5 || d > 13 || !findPath(m.pos.x, m.pos.z, x, z)) continue; const dx = (x - m.pos.x) / d, dz = (z - m.pos.z) / d, px = (this.P.pos.x - m.pos.x), pz = (this.P.pos.z - m.pos.z), c = 2 - (dx * px + dz * pz) / (Math.hypot(px, pz) || 1) - d * 0.05; if (c > bd) { bd = c; best = { x, z }; } } return best || { x: m.pos.x, z: m.pos.z }; }
  /** The upper arm the player's left hand is on. */
  arm(m) { const b = (n) => m.p.model.getObjectByName('mixamorigRight' + n).getWorldPosition(V()), a = b('Arm'), f = b('ForeArm'); return { p: a.clone().lerp(f, 0.55), ax: f.sub(a).normalize() }; }

  /* ── what goes on in the room meanwhile */
  schedule(dt) {
    void dt; const D = this.due; if (!D || this.trouble || this.over) return; const m = D.m && D.m.state === 'cuffed' ? D.m : this.left[0]; if (!m) { this.due = null; return; } if (this.t < D.at || (this.P.pos.z < DOOR.z + 1 && this.t < D.at + 7)) return; this.due = null; this.begin(D.kind, m);
  }
  begin(kind, m) {
    const { A } = this, k = this.inside, T = this.trouble = { kind, m, k, t: 0, n: 0, bar: 0 }; m.dare = 0;
    if (kind === 'free') {
      m.bind?.hide(); m.bind = null; m.p.bound = false; const it = m.item && !m.searched; if (it) { m.found = m.item; m.item = null; A.tip(`Neprehľadaný: mal pri sebe ${m.found}`, 4200); A.stats.missed++; } m.searched = true; m.hp = it ? 5 : 3.4; m.role = 'brawler'; m.fought = 0; m.taken = null; m.how = 'floor'; if (it) m.arm(); m.springUp('rush'); A.speak(k, 'Má voľné ruky! Sokol, sem!'); return;
    }
    m.how = kind; m.springUp('led');
    A.speak(k, { scuffle: 'Sokol! Pritlačil ma k stene! Pomôž!', bunk: 'Zaprel sa nohami o posteľ, sám ho neodtrhnem!', runner: 'Prešmykol sa mi! Beží rovno na teba!' }[kind]); if (kind === 'bunk') { T.bed = BEDS.slice().sort((a, b) => flat(a, m.pos) - flat(b, m.pos))[0]; }
  }
  end() { const T = this.trouble; this.trouble = null; if (T) { T.k.struggle = false; T.k.hold = null; } this.A.beat(''); }
  troubles(dt) {
    const T = this.trouble; if (!T) return; const { m, k } = T, { A } = this; T.t += dt; if (m.state === 'gone') { this.end(); return; }
    if (T.kind === 'free') { if (m.state === 'cuffed') { m.how = 'floor'; this.end(); return; } if (m.active) { T.by = k; T.fight = T.fight || this.t; this.wade(T, 0); } return; }
    if (m.state !== 'led') return;
    if (T.kind === 'scuffle') { T.bar = Math.max(0, T.bar - 0.2 * dt); T.late = (T.late || 0) + dt; if (T.late > 24 && this.near(m.pos) > 2.5) { this.slipped('Kolegu zrazil k stene'); k.struggle = false; k.o.vel.z -= 1; this.end(); this.trouble = { kind: 'runner', m, k, t: 0, n: 0, bar: 0 }; m.how = 'runner'; A.speak(k, 'Au… Beží k tebe, chyť ho!'); } }
    if (T.kind === 'bunk' && T.set) {
      T.beat = (T.beat || 0) + dt; const b = T.beat % 1.9, here = this.near(m.pos) < 2; if (b < dt) { T.said = T.hit = false; if (here) A.beat('Áááá –', 'on'); } if (b > 1.05 && !T.said) { T.said = true; if (here) { A.beat('RAZ!', 'on go'); sfx.creak(m.pos, true); } m.jerk = 0.6; } if (b > 1.65 || !here) A.beat('');
      if (!here) { T.alone = (T.alone || 0) + dt; if (T.alone > 14) { T.alone = 0; this.tug(T); } }
    }
  }
  /** One pull at the man who holds on to the bed. */
  tug(T) { const { m } = T; T.n++; m.jerk = 1; sfx.creak(m.pos, true); sfx.thud(m.pos); const d = Math.hypot(m.pos.x - T.bed.bx, m.pos.z - T.bed.bz) || 1; const dir = V((m.pos.x - T.bed.bx) / d, 0, (m.pos.z - T.bed.bz) / d), H = this.P.hoist?.m === m && this.P.hoist; m.push = dir.clone().multiplyScalar(1.6); H?.pull(dir); if (T.n >= 3 && H) { m.fallen = false; m.up = 1e9; m.how = 'stand'; H.wait = false; H.pal = T.k; this.A.yell(m, 'Dobre! Dobre, pustím sa!'); this.end(); } else if (T.n >= 3) { m.fallen = false; m.up = m.p.play('CowerUp', { once: true, fade: 0.3, speed: 1.4 }) * 0.95; m.how = 'stand'; this.A.yell(m, 'Dobre! Dobre, pustím sa!'); this.end(); } }

  /** The man in his hands: he goes where the hands have him, faces the way the two of them face, and his feet step as fast as he is moved, to the side too. */
  carry(m, q, dt, stop) {
    if (dt <= 0) return; const { P, hold: H } = this, p = m.p, g = V(q.x - m.pos.x, 0, q.z - m.pos.z), far = g.length(), was = H.was, real = was ? Math.hypot(m.pos.x - was.x, m.pos.z - was.z) / dt : 9, s = Math.min(far * (1 - Math.exp(-(H.pull?.y ? 34 : 14) * dt)), (H.pull?.y ? 6 : 3.6) * dt); H.was = { x: m.pos.x, z: m.pos.z };          // (how far he really got last time: feet do not run on against a wall)
    if (far > 1e-4) { m.pos.x += g.x / far * s; m.pos.z += g.z / far * s; } p.yaw += wrapAngle(P.body + Math.PI - p.yaw) * (1 - Math.exp(-(far > 0.3 ? 6 : 16) * dt));
    H.real = real; m.v = damp(m.v || 0, Math.min(s / dt, real) + Math.abs(H.w || 0) * 0.16, 8, dt); if (stop || m.v < (/Walk|Run/.test(p.actName) ? 0.16 : 0.26)) { p.play('Idle', { fade: 0.3 }); return; }
    const run = m.v > 2.2, name = run ? (p.clips.MxRun ? 'MxRun' : 'Run') : (p.clips.MxWalk ? 'MxWalk' : 'Walk'); p.play(name, { fade: 0.25 }); const F = this.ahead(), back = (g.x * F.x + g.z * F.z) < -0.4 * far && P.vel.x * F.x + P.vel.z * F.z < -0.2; if (p.act) p.act.timeScale = clamp(m.v / (p.gait[name] || 1.3), 0.35, 2) * (back ? -1 : 1);
  }
  /* ── every man on his feet, once per frame */
  step(m, dt) {
    const p = m.p, { P, A } = this; if (m.dazed > 0) { m.dazed -= dt; return; } if (m.up > 0) { m.up -= dt; return; }
    const T = this.trouble?.m === m ? this.trouble : null; if (m.how !== 'ward' || !this.hold?.pull) this.air(m, dt); const idle = (x, z, r = 3) => { p.play('Idle', { fade: 0.3 }); p.face(x, z, dt, r); };
    if (m.fallen) { if (p.actName === 'CowerDown' && p.clipT > 0.95) p.play('Cower', { fade: 0.3 }); return; }
    switch (m.how) {
      case 'floor': m.how = 'stand'; break;          // (just raised)
      case 'stand': if (!this.ward && this.near(m.pos) < 1.35 && m.mineUp) { m.mineUp = false; this.take(m); break; } idle(P.pos.x, P.pos.z); break;
      case 'ward': {
        const H = this.hold, F = this.ahead(), R = { x: -F.z, z: F.x }; let q = null; for (const s of [-0.2 + H.lean, (-0.2 + H.lean) * 0.4, 0]) { q = { x: P.pos.x + F.x * 0.56 + R.x * s, z: P.pos.z + F.z * 0.56 + R.z * s }; if (walkable(P.pos.x, P.pos.z, q.x, q.z)) break; }
        if (P.body != null && P.lead) { this.carry(m, q, dt, H.pull?.kind === 'butt'); break; }
        const v = P.vel.x * F.x + P.vel.z * F.z, dx = q.x - m.pos.x, dz = q.z - m.pos.z, along = dx * F.x + dz * F.z, d = Math.hypot(dx, dz), stop = H.pull?.kind === 'butt'; m.v = damp(m.v || 0, stop ? 0 : clamp(Math.max(0, v) + along * 3, 0, 3.2), 9, dt);
        if (m.v > 0.28) p.walkTo(q.x + F.x * (0.5 + 0.3 * m.v), q.z + F.z * (0.5 + 0.3 * m.v), dt, m.v); else if (d > 0.3 && !stop) p.walkTo(q.x, q.z, dt, clamp(d * 2.2, 0.5, 1.6)); else idle(m.pos.x + F.x + (stop ? (P.pos.x - m.pos.x) * 1.5 : 0), m.pos.z + F.z + (stop ? (P.pos.z - m.pos.z) * 1.5 : 0), 6); break; }
      case 'loose': m.looseT += dt; if (!m.there) m.there = m.move(m.ref.x, m.ref.z, dt, 2.7) || m.looseT > 7; else idle(P.pos.x, P.pos.z, 6); break;
      case 'scuffle': {
        const k = T?.k; if (!k) { m.how = 'stand'; break; } const d = flat(k.pos, m.pos); p.face(k.pos.x, k.pos.z, dt, 10); if (!T.at) { if (d > 0.62) m.move(k.pos.x, k.pos.z, dt, 2.6); else { T.at = this.t; sfx.thud(k.pos); k.struggle = true; } break; }
        // shoulder to chest: he leans in with his whole weight, both of them sway, a little at a time toward the wall
        p.play('IdleTalk'); m.bow = 1.3; const w = Math.sin(this.t * 5.1), ux = (k.pos.x - m.pos.x) / (d || 1), uz = (k.pos.z - m.pos.z) / (d || 1), s = (w > 0 ? 0.22 : -0.06) * dt; for (const o of [m.pos, k.o.pos]) { o.x += ux * s - uz * w * 0.16 * dt; o.z += uz * s + ux * w * 0.16 * dt; collide(o, 0.27); } const g = 0.6 - flat(k.pos, m.pos); m.pos.x -= ux * g * 0.5; m.pos.z -= uz * g * 0.5; if (!(m.jerk > 0.05) && rnd() < 0.02) { m.jerk = 0.5; sfx.thud(k.pos); }
        break; }
      case 'bunk': if (!T) { m.how = 'stand'; break; } if (!T.set) { if (m.move(T.bed.x, T.bed.z, dt, 2.6) || T.t > 9) { T.set = true; m.fallen = true; p.yaw = Math.atan2(T.bed.bx - m.pos.x, T.bed.bz - m.pos.z); p.play('CowerDown', { once: true, fade: 0.25, speed: 1.8 }); A.yell(m, 'Odtiaľto ma nedostanete!'); } } break;
      case 'runner': {
        if (m.pos.z < -39 && P.pos.z > -29 && this.trouble?.t < 14) { if (m.move(10.6, -41.3, dt, 2.4)) idle(P.pos.x, P.pos.z, 6); break; }          // he waits in the lobby until there is somebody to run past
        const inC = m.pos.z > -38.5, before = m.pos.z < P.pos.z - 0.2 && P.pos.z - m.pos.z < 4.5; if (inC && before) { const s = P.pos.x > 10.5 ? -1 : 1; m.move(clamp(P.pos.x + s * 1.15, 9.4, 11.6), Math.min(-27.6, m.pos.z + 1.6), dt, 3); } else m.move(10.5, -27, dt, 3.2);
        if (this.near(m.pos) < 0.78) { this.catchHim(m, 'Vbehol ti rovno do rúk'); break; } if (m.pos.z > -28.2) { const k = this.ready(m.pos) || this.corner[0]; this.slipped('Zastavili ho až na rohu'); this.end(); if (!k.charge) this.pass(m, k); else m.how = 'stand'; } break; }
      case 'friend': this.follow(m, dt); break;
      default: idle(P.pos.x, P.pos.z);
    }
  }
  catchHim(m, text) { this.A.stats.caught++; if (this.trouble?.m === m) this.end(); this.A.grasp(V(m.pos.x, 1.25, m.pos.z)); this.P.shake = 0.5; sfx.thud(m.pos); m.how = 'stand'; if (!this.ward) this.take(m); if (text) this.A.tip(text, 1800); }

  /* ── the colleague at the corner takes him over and walks him out of sight */
  ready(p) { return this.corner.filter((k) => !k.charge && flat(k.pos, k.home) < 1.3).sort((a, b) => flat(a.pos, p) - flat(b.pos, p))[0]; }
  pass(m, k) {
    k.charge = m; k.s = 0; m.how = 'friend'; m.fallen = false; m.bow = 0.5; k.way = new Track([[m.pos.x, m.pos.z], [8.2, -25.5], [1, -25.4], [0, -23.6], ...WAY_OUT]); k.wait = 0.5; k.late = 0; this.handed++; this.A.speak(k, TAKE[(this.handed - 1) % TAKE.length]);
    const left = this.left; if (left.length) { let kind = this.plan.shift() || 'scuffle'; const armed = left.find((q) => q.item && !q.searched); if (armed && kind !== 'free' && this.plan.includes('free')) { this.plan[this.plan.indexOf('free')] = kind; kind = 'free'; } this.due = { kind, m: kind === 'free' ? armed || pick(left) : pick(left), at: this.t + 1.2 }; if (!this.A.flag('backTip')) this.A.tip('Späť do poslednej miestnosti, je tam na nich sám!', 4000); } else if (!this.A.flag('lastOut')) this.A.speak(this.inside, 'Posledný je vonku. Idem za vami, tu sa už nedá dýchať!');
  }
  follow(m, dt) {
    const k = this.corner.find((q) => q.charge === m); if (!k) { m.how = 'stand'; return; } if (k.wait > 0 || (!k.held && (k.late = (k.late || 0) + dt) < 3.5)) { k.wait -= dt; m.p.play('Idle', { fade: 0.3 }); m.p.face(k.way.p[1][0], k.way.p[1][1], dt, 4); return; }
    k.s = Math.max(k.s, k.way.near(m.pos, k.s - 0.3, k.s + 1.5)); const q = k.way.at(k.s + 0.8); m.move(q.x, q.z, dt, clamp(1.7 - Math.max(0, flat(k.pos, m.pos) - 0.8), 0.4, 1.6));
    const P = this.P, eye = V(P.pos.x, 1.7, P.pos.z), unseen = !sees(eye, V(m.pos.x, 1.6, m.pos.z)) && !sees(eye, V(k.pos.x, 1.6, k.pos.z)); if ((k.s > 5.5 && unseen) || k.s > k.way.len - 0.4) { m.vanish(); k.charge = null; k.escort = null; this.A.stats.out++; this.A.hud(); }
  }
  beside(m) { const a = m.p.yaw, F = { x: Math.sin(a), z: Math.cos(a) }, g = (r, b) => ({ x: m.pos.x + F.x * (0.45 - b) - F.z * r, z: m.pos.z + F.z * (0.45 - b) + F.x * r }), q = g(0.6, 0.42); return walkable(q.x, q.z, q.x, q.z) ? q : g(0.14, 0.9); }
  crew(dt) {
    void dt; const { P } = this, T = this.trouble, go = (k, x, z, look, run) => { k.goal = { x, z }; const d = flat(k.pos, k.goal); if (d > 0.35) k.arrived = false; k.run = run ?? d > 2.5; k.look = look; };
    for (const k of this.corner) {
      k.with = null; k.hold = null; k.calm = true; k.wantRaise = 0; if (k.busyWith || k.foe || k.aid) continue; const m = k.charge;
k.escort = null; if (m && m.state === 'led') { k.escort = m; k.with = m.pos; if (!k.held) { const q = leadSpot(m), a = m.p.yaw; go(k, q.x, q.z, { x: k.pos.x + Math.sin(a) * 3, z: k.pos.z + Math.cos(a) * 3 }, flat(k.pos, q) > 2); } } else { if (m) k.charge = null; go(k, k.home.x, k.home.z, flat(k.pos, k.home) < 1 ? (this.near(k.pos) < 9 ? P.pos : { x: 10.5, z: -36 }) : null); }
    }
    const g = this.guard; if (!g.busyWith && !g.foe) { g.calm = true; go(g, GUARD.x, GUARD.z, { x: 10.5, z: -30 }); }
    const k = this.inside; k.hold = null; k.haul = null; k.with = null; if (k.busyWith || k.foe || k.aid) return; k.calm = !T; k.wantRaise = 0;
    const H = P.hoist; if (H?.pal === k && H.t < H.S[4] - 0.1) { k.with = k.look = H.m.pos; k.crouch = H.t < H.S[3] + 0.85; k.haul = H.m; return; }          // (the colleague has him till he stands)
    if (T?.kind === 'scuffle' && T.m.state === 'led') { k.look = T.m.pos; k.with = T.m.pos; k.wantRaise = 0.7 + 0.25 * Math.sin(this.t * 9); k.goal = null; }
    else if (T?.kind === 'bunk' && T.set) { const m = T.m, ux = T.bed.bx - m.pos.x, uz = T.bed.bz - m.pos.z, l = Math.hypot(ux, uz) || 1, s = T.sd ||= [-1, 1].find((q) => walkable(m.pos.x - uz / l * 0.62 * q, m.pos.z + ux / l * 0.62 * q, m.pos.x - uz / l * 0.62 * q, m.pos.z + ux / l * 0.62 * q)) || 1; go(k, m.pos.x - uz / l * 0.62 * s - ux / l * 0.25, m.pos.z + ux / l * 0.62 * s - uz / l * 0.25, m.pos, false); k.with = m.pos; k.crouch = flat(k.pos, k.goal) < 0.5; if (k.crouch && m.bind) k.haul = m; }
    else if (T?.kind === 'free' && T.m.active) { /* (wade leads him) */ } else { k.crouch = false; if (T?.kind === 'runner') go(k, 10.6, -45.3, { x: 10.5, z: -40 }, true); else if (!this.left.length && this.stage === 'go' && !this.list.some((m) => m.pos.z < DOOR.z && m.state === 'led')) go(k, 11.5, -29, { x: 10.5, z: -25 }, true); else { const near = this.left[0]; const q = this.clearOf(k, INSIDE); go(k, q.x, q.z, near ? near.pos : P.pos); } }
  }
  /** His post, or a step aside from it while a man is led by (he sees him coming a metre off). */
  clearOf(k, q) {
    const m = this.ward, P = this.P; if (!m || m.fallen) return (k.aside = null) || q; const two = [m.pos, P.pos], near = (x, z) => Math.min(...two.map((o) => Math.hypot(o.x - x, o.z - z)));
    const past = (x, z) => Math.min(...two.map((o) => { const dx = x - k.pos.x, dz = z - k.pos.z, u = clamp(((o.x - k.pos.x) * dx + (o.z - k.pos.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(k.pos.x + dx * u - o.x, k.pos.z + dz * u - o.z); }));          // (how near the way there goes to them)
    const good = (x, z) => near(x, z) > 1 && past(x, z) > 0.62; if (good(q.x, q.z) && near(q.x, q.z) > 1.15) return (k.aside = null) || q; if (k.aside && good(k.aside.x, k.aside.z)) return k.aside;
    let best = { x: k.pos.x, z: k.pos.z }, w = Math.min(near(k.pos.x, k.pos.z), 1.2); for (let i = 0; i < 16; i++) for (const r of [0.35, 0.7, 1.1]) { const x = k.pos.x + Math.cos(i * Math.PI / 8) * r, z = k.pos.z + Math.sin(i * Math.PI / 8) * r; if (!walkable(k.pos.x, k.pos.z, x, z)) continue; const n = Math.min(near(x, z), 1.2) - Math.max(0, 0.62 - past(x, z)) * 2 - r * 0.15 - Math.hypot(x - q.x, z - q.z) * 0.1; if (n > w + 0.08) { w = n; best = { x, z }; } } return (k.aside = best);
  }
  /** Nobody walks through anybody. */
  apart(dt) {
    for (const k of this.corner) {          // the one who takes a man over goes round him, not through him
      const m = k.charge; if (!m || m.fallen || k.held) continue; const dx = k.pos.x - m.pos.x, dz = k.pos.z - m.pos.z, d = Math.hypot(dx, dz) || 1e-3, g = 0.47 - d; if (g <= 0) continue; const a = m.p.yaw, w = Math.sign(-dx * Math.cos(a) + dz * Math.sin(a)) >= 0 ? 0 : 1.4 * dt, x = dx / d, z = dz / d, back = Math.sign(x * Math.cos(a) - z * Math.sin(a)) || 1;
      k.pos.x += x * g - Math.sin(a) * w * back; k.pos.z += z * g - Math.cos(a) * w * back; collide(k.pos, 0.28);
    }
    const T = this.trouble, L = this.list.filter((m) => m.state === 'led' && !m.fallen), all = [...L.map((m) => [m.pos, m]), ...this.A.mates.map((k) => [k.pos, k])];
    for (const m of L) for (const [o, w] of all) { if (w === m || (T?.kind === 'scuffle' && T.m === m && w === T.k)) continue; const dx = m.pos.x - o.x, dz = m.pos.z - o.z, d = Math.hypot(dx, dz), r = w.held && w.escort === m ? 0 : w.charge === m ? 0.5 : 0.6; if (d < r && d > 1e-3) { const k = (r - d) * Math.min(1, 7 * dt); m.pos.x += dx / d * k; m.pos.z += dz / d * k; } }
  }
  /** How he carries himself: one hangs his head, another looks round; it changes every few seconds. */
  air(m, dt) { if ((m.airT -= dt) <= 0) { m.airT = 2 + rnd() * 4; m.bowTo = pick([0, 0.15, 0.3, 0.6, 0.95]); m.lookTo = rnd() < 0.45 ? (rnd() - 0.5) * 0.9 : 0; m.tiltTo = (rnd() - 0.5) * 0.2; } m.glance = damp(m.glance || 0, m.lookTo || 0, 3, dt); m.bow = damp(m.bow || 0, m.bowTo || 0, 2.5, dt); m.tilt = damp(m.tilt || 0, m.tiltTo || 0, 2, dt); }

  /* ── what the player can do */
  /** Shown in place of the E line while he is dragged about: { key, text, bar }. */
  prompt() {
    const H = this.hold, p = H?.pull; if (!p) return null; if (p.kind === 'butt') return p.t > 0.12 ? { key: 'S', text: 'Hlavička! Ustúp', bar: 1 - p.t / 0.95, bad: true } : null; return { key: 'ĽTM', text: 'Trhá sa! Udri ho obuškom', bar: H.grip, bad: true };
  }
  action() {
    const { P, A } = this, m = this.ward, T = this.trouble; if (P.hoist && !(P.hoist.wait && T?.kind === 'bunk')) return null; if (m) {
      if (m.fallen) return { key: 'up', text: m.trait === TRAITS.sick ? 'Zodvihnúť ho' : 'Vytiahnuť na nohy', hold: m.trait === TRAITS.sick ? 0.45 : 0.9, run: () => { this.hoistUp(m, 'CowerUp', () => { if (this.hold) { this.hold.yaw = P.body; this.hold.w = 0; this.hold.was = null; } }); A.stats.helped += m.trait === TRAITS.sick ? 1 : 0; } };
      const k = this.ready(P.pos); if (k && Math.min(this.near(k.pos), flat(k.pos, m.pos)) < 1.9) return { key: 'pass', text: `Odovzdať ho kolegovi (${k.name})`, hold: 0.12, run: () => { this.free(); this.pass(m, k); } }; return null;
    }
    if (T && T.m.state === 'led' && this.near(T.m.pos) < 1.75) {
      if (T.kind === 'scuffle' && T.at) return { key: 'scuffle', text: 'Stláčaj E: strhni ho z kolegu', hold: 0, bar: T.bar, run: () => { T.bar += 0.17; T.m.jerk = 0.7; P.shake = Math.max(P.shake, 0.15); A.grasp(V(T.m.pos.x, 1.3, T.m.pos.z)); if (T.bar >= 1) { const { m: w, k } = T; A.speak(k, 'Uf… vďaka. Tohto zober ako prvého!'); this.catchHim(w); } } };
      if (T.kind === 'bunk' && T.set && !P.hoist) return { key: 'bunkhold', text: 'Chytiť ho spolu s kolegom', hold: 0, run: () => this.hoistUp(T.m, 'CowerUp', (w) => { w.how = 'stand'; w.mineUp = false; this.take(w); if (this.hold) { this.hold.yaw = P.body; this.hold.w = 0; } }, true) };
      if (T.kind === 'bunk' && T.set) return { key: 'bunk', text: `Ťahajte naraz: E na „RAZ!“ (${T.n} / 3)`, hold: 0, bar: T.n / 3, run: () => { const b = (T.beat || 0) % 1.9; if (T.hit) return; T.hit = true; if (b < 0.98 || b > 1.65) { A.tip('Mimo rytmu, počkaj na „RAZ!“', 1400); return; } this.tug(T); if (!this.trouble) A.stats.caught++; } };
      if (T.kind === 'runner') return { key: 'runner', text: 'Chytiť ho!', hold: 0, run: () => this.catchHim(T.m) };
    }
    const w = this.list.find((q) => q.state === 'led' && ['stand', 'loose'].includes(q.how) && this.near(q.pos) < 1.7); if (w) return { key: 'take' + w.name, text: w.how === 'loose' ? 'Chytiť ho!' : 'Chytiť pod pazuchu a viesť', hold: w.how === 'loose' ? 0 : 0.15, run: () => { A.grasp(V(w.pos.x, 1.25, w.pos.z)); this.take(w); } };
    if (T && T.kind !== 'free' || this.stage === 'start' || this.list.some((q) => q.state === 'rise')) return null; const c = this.left.find((q) => (!q.bind || q.bind.home) && Math.min(this.near(q.pos), this.near(q.small())) < 1.6 && T?.m !== q); return c && { key: 'lift' + c.name, text: 'Postaviť na nohy', hold: 0.6, run: () => this.hoistUp(c, 'GetUp', (m) => { m.how = 'stand'; m.mineUp = false; this.take(m); if (this.hold) { this.hold.yaw = P.body; this.hold.w = 0; } }) };
  }
  heard(near) { const p = this.hold?.pull; if (p?.kind === 'side') p.at = Math.max(p.at, p.t + 0.7); else if (this.hold && !p) this.hold.next += 2.5; const T = this.trouble; if (T?.kind === 'scuffle' && near(T.m)) T.bar += 0.12; }
  struck(m) {
    if (!this.list.includes(m) || m.state !== 'led') return false;
    if (m === this.ward && this.hold?.pull?.kind === 'side') {          // the blow he asked for: over the shoulder, the knees give, and he goes on quietly
      const H = this.hold; sfx.thud(m.pos); this.calmed(m); m.jerk = 1; m.bow = 1.1; m.bowTo = 0.95; m.airT = 4; m.sag = 1; H.dazed = 0.9; H.next *= 1.4; this.A.yell(m, pick(['Au! Dobre, dobre!', 'Aáá… už idem!', 'Nebi! Idem!'])); return true;
    } const T = this.trouble; if (m.how === 'scuffle' && T?.at) { T.bar += 0.34; m.jerk = 1; sfx.thud(m.pos); if (T.bar >= 1) this.catchHim(m); return true; }
    if (['loose', 'runner'].includes(m.how)) { sfx.thud(m.pos); m.p.play('HitSmallFront', { once: true, fade: 0.08 }); m.dazed = 0.9; return true; } this.wrong(m); return true;
  }
  hud() { return { title: `Dym v miestnosti ${Math.round(this.smoke * 100)} %`, pips: this.list.map((m) => (m.state === 'gone' || m.how === 'friend' ? 'out' : m === this.ward ? 'held' : this.trouble?.m === m || m.how === 'loose' ? 'bad' : '')) }; }
}
