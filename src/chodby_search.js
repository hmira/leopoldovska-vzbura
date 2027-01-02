// Leopoldovská vzbura, Kapitola 7: a cuffed man on the floor is searched. The policeman does not wander about him: there are six places to kneel at,
// at his shoulders, hips and shins on either side, he is drawn to the nearest free one and works from there. A place has its parts (collar, sleeves,
// belt, pockets …), a part is a few presses: a hand lies on the cloth and closes on it, lifts by a finger's breadth, moves on with a soft start and
// a soft stop, and while it moves the other one holds. Where the cloth is comes from src/body_shell.js, so a palm is always on it.
import { clamp } from './core.js';
import { V, collide, walkable } from './chodby_build.js';
import { shellOf } from './body_shell.js';

const TAU = Math.PI * 2, lerp = (a, b, k) => a + (b - a) * k, UP = V(0, 1, 0);
export const cubic = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
/* the three places along him: metres from his hips toward the head; and how far beside him one kneels */
const ALONG = [0.46, -0.13, -0.6], ASIDE = 0.43;
export const PLACES = [0, 1, 2].flatMap((w) => [1, -1].map((s) => ({ w, s })));
/** Where such a place is now. */
export function placeAt(m, { w, s }) { const c = m.small(), a = m.across(), u = m.along(); return V(c.x + u.x * ALONG[w] + a.x * s * ASIDE, 0, c.z + u.z * ALONG[w] + a.z * s * ASIDE); }
/** The same for a colleague, who has a body: his knees beside the near leg, not on it (they lie with their legs apart). */
function besideLeg(m, q) {
  const p = placeAt(m, q); if (q.w !== 2) return p; const c = m.small(), a = m.across(), l = shellOf(m.p.root).at('leg' + (q.s > 0 ? 'R' : 'L'), 0.68, 0).p.sub(c), out = (l.x * a.x + l.z * a.z) * q.s + 0.4 - ASIDE;
  for (const k of [1, 0.6, 0.3]) { const t = p.clone().add(V(a.x * q.s * out * k, 0, a.z * q.s * out * k)); if (out > 0 && freeAt(t)) return t; } return p;
}
/** … and for the far leg he goes round the boots and kneels behind them: over the near leg no arm is long enough. */
function atFeet(m, s) { const S = shellOf(m.p.root), N = S.at('leg' + (s > 0 ? 'R' : 'L'), 1, 0).p, O = S.at('leg' + (s > 0 ? 'L' : 'R'), 1, 0).p; return N.lerp(O, 0.62).addScaledVector(m.along(), -0.4).setY(0); }
export const freeAt = (p) => { const q = p.clone(); collide(q, 0.26); return q.distanceTo(p) < 0.1; };
/** The nearest of the six he can kneel at, coming from `from`; `others` = who else is about (his place is taken). A side with more free places goes first. */
export function nearest(m, from, others = [], only = null) {
  let best = null, cost = 1e9; for (const q of PLACES) { if (only && !only.includes(q.w)) continue; const p = placeAt(m, q); if (!freeAt(p) || others.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 0.45)) continue; const open = [0, 1, 2].filter((w) => freeAt(placeAt(m, { w, s: q.s }))).length, c = Math.hypot(p.x - from.x, p.z - from.z) + (3 - open) * 0.7 + (walkable(from.x, from.z, p.x, p.z) ? 0 : 0.5); if (c < cost) { cost = c; best = q; } }
  return best || { w: 1, s: 1 };
}

/** One hand over a stretch of cloth in n presses: { x: how far along it is (0…1), up: lifted, on: how hard it presses }; the other hand has ph = 0.5. */
function presses(k, n, ph = 0) {
  const x = clamp(k, 0, 0.9999) * n + ph, i = Math.floor(x), f = x - i, mv = clamp((f - 0.45) / 0.55, 0, 1); return { x: clamp((i + cubic(mv) - ph) / n, 0, 1), up: Math.sin(mv * Math.PI) ** 2 * 0.02, on: Math.sin(clamp(f / 0.45, 0, 1) * Math.PI) };
}
/* The parts. H = the hand nearer to his head, T = nearer to his feet; near, far = the side of him the policeman kneels at and the other one.
   f(k) → [H, T], each { g: what it lies on, t: how far along, a: the angle round it (0 = his back, for an arm: from its top), c: how the fingers close, up, on } */
const deg = Math.PI / 180;
function parts(s, knee = false) {          // knee: he has a knee on the near thigh (a colleague): the near pocket is reached from the seat, clear of his own leg
  const n = s > 0 ? 'R' : 'L', o = s > 0 ? 'L' : 'R', A = (x) => x * s * deg, hit = (g, t, a, c, q) => ({ g, t, a, c: c + 0.22 * q.on, up: q.up, on: q.on });
  // (the bent near arm stands between them: that hand stays on it, only the one from the head side goes over the back)
  const arm = (S) => (k) => { const h = presses(k, 3), l = presses(k, 3, 0.5); return [hit('arm' + S, lerp(0.14, 0.42, h.x), 0, 0.55, h), hit('arm' + S, lerp(0.9, 0.62, l.x), 0, 0.6, l)]; };
  const leg = (S, w) => (k) => { const h = presses(k, 3), l = presses(k, 3, 0.5); return [hit('leg' + S, lerp(0.4, 0.88, h.x), A(-22 * w), lerp(0.35, 0.6, h.x), h), hit('leg' + S, lerp(0.52, 0.98, l.x), A(30 * w), lerp(0.35, 0.65, l.x), l)]; };
  const boot = (S) => (k) => { const h = presses(k, 1), r = Math.sin(k * TAU * 1.5); return [hit('leg' + S, 0.84, A(-20), 0.6, h), { g: 'leg' + S, t: 1.0 + 0.012 * r, a: A(20 + 42 * Math.sin(k * TAU)), c: 0.65 + 0.15 * r, up: 0, on: 0.6 }]; };
  // into a pocket: down along the hip, a small rummage, out again; the other hand holds him by the near flank meanwhile, clear of his bound hands
  const pocket = (S, w, mine) => (k) => { const dig = Math.sin(clamp(k * 1.15, 0, 1) * Math.PI) ** 0.7, r = Math.sin(k * TAU * 3.2) * dig, seat = mine && knee, D = { g: seat ? 'torso' : 'leg' + S, t: (seat ? lerp(0.0, -0.13, dig) : lerp(0.02, 0.15, dig)) + 0.008 * r, a: A(w * ((seat ? 27 : mine ? 46 : 34) + 5 * r)), c: 0.2 + 0.2 * Math.max(0, r), up: 0.012 * (1 - dig), on: dig }, K = { g: 'torso', t: 0.06, a: A(44), c: 0.25, up: 0, on: 0.4 }; return [K, D]; };
  return [
    [ // at the shoulders
      { id: 'golier', d: 1.2, f: (k) => { const h = presses(k, 3), l = presses(k, 3, 0.5); return [hit('torso', 0.965, A(lerp(-62, 30, h.x)), 0.4, h), hit('arm' + n, lerp(0.12, 0.34, l.x), 0, 0.5, l)]; } },
      { id: 'rukáv', d: 1.35, f: arm(n) }, { id: 'druhý rukáv', hop: 0.5, d: 1.35, f: arm(o) },
      { id: 'chrbát', d: 0.95, f: (k) => { const h = presses(k, 3), l = presses(k, 3, 0.5); return [hit('torso', lerp(0.88, 0.6, h.x), A(lerp(-4, -24, h.x)), 0.08, h), hit('arm' + n, lerp(0.34, 0.2, l.x), 0, 0.5, l)]; } },
    ], [ // at the hips
      // (his bound hands lie over the small of the back: the arm that reaches across goes round below them)
      // (a colleague, down on one knee on him, has no room before his own belly: his other hand goes over the back above the bound arms)
      { id: 'boky', d: 1.3, f: (k) => { const h = presses(k, 3), l = presses(k, 3, 0.5); return [hit('torso', knee ? lerp(0.76, 0.6, h.x) : lerp(0.2, 0.0, h.x), A(knee ? -6 : 48), 0.2, h), hit('torso', lerp(-0.02, -0.2, l.x), A(-46), 0.2, l)]; } },
      { id: 'opasok', d: 1.25, f: (k) => { const h = presses(k, 3), l = presses(k, 3, 0.5); return [hit('torso', -0.05, A(lerp(30, 58, h.x)), 0.4, h), hit('torso', -0.1, A(lerp(-4, -56, l.x)), 0.45, l)]; } },
      { id: 'vrecko', d: 1.1, f: pocket(n, 1, true) }, { id: 'druhé vrecko', d: 1.1, f: pocket(o, -1, false) },
    ], [ // at the shins
      { id: 'nohavica', d: 1.5, f: leg(n, 1) }, { id: 'členok', d: 0.75, f: boot(n) }, { id: 'druhá nohavica', far: true, hop: 0.65, d: 1.5, f: leg(o, 1) }, { id: 'druhý členok', far: true, d: 0.75, f: boot(o) },
    ],
  ];
}
const HOP = 0.36, SHIFT = 0.95, OFF = 0.5;          // from one part to the next; from one place to the next (s); before he moves off the first time his knee comes down from the man

export class Search {
  /** m: the man; place: where he kneels first; all: goes on to the other places of that side (else he does only what he reaches from this one). */
  constructor(m, place, { all = true, rate = 1, from = null, shift = SHIFT } = {}) {          // from: where he kneels already: he moves over from there first; shift: how long he takes from one place to the next
    this.shift = shift; this.from = from && from.clone().setY(0);
    this.m = m; this.s = place.s; this.rate = rate; this.t = 0; this.low = !all; const P = parts(place.s, !all), order = !all ? [place.w] : place.w === 0 ? [0, 1, 2] : place.w === 2 ? [2, 1, 0] : [1, 0, 2]; this.list = []; let t = 0, was = -1; const far = from && freeAt(atFeet(m, place.s));
    for (const w of order) { if (all && w !== place.w && !freeAt(placeAt(m, { w, s: place.s }))) continue; for (const q of P[w]) { const v = far && w === 2 && q.far ? 3 : w, gap = was < 0 ? 0 : was === v ? q.hop || HOP : v === 3 ? shift * 1.8 : shift; t += gap; this.list.push({ ...q, w: v, t0: t, t1: (t += q.d), gap }); was = v; } } this.T = t; if (from) { this.t = -(shift + OFF * rate); this.list[0].gap = shift + OFF * rate; }
  }
  get done() { return this.t >= this.T; }
  get i() { let i = 0; while (i < this.list.length - 1 && this.t > this.list[i].t1) i++; return i; }
  /** What he goes through now, and how far he is with it (−: on the way there). */
  get part() { const q = this.list[this.i]; return { id: q.id, k: (this.t - q.t0) / q.d }; }
  get label() { return this.part.id; }
  /** Where he kneels now; going to the next place he shifts there with a soft start and stop. */
  place(w) { return w === 3 ? atFeet(this.m, this.s) : (this.from ? besideLeg : placeAt)(this.m, { w, s: this.s }); }
  spot() { const i = this.i, q = this.list[i], a = this.place(q.w), soft = (k) => (this.from ? k * k * (3 - 2 * k) : cubic(k)); if (!i && this.from && this.t < q.t0) return this.from.clone().lerp(a, soft(clamp((this.t - q.t0 + this.shift) / this.shift, 0, 1))); if (this.t >= q.t0 || !i || this.list[i - 1].w === q.w) return a; const k0 = clamp((this.t - q.t0 + q.gap) / q.gap, 0, 1); if (q.w === 3) { const k = soft(k0), b = this.place(2), v = b.clone().lerp(a, 0.5).addScaledVector(this.m.along(), -0.3).addScaledVector(this.m.across(), 0.3 * this.s); return b.multiplyScalar((1 - k) ** 2).addScaledVector(v, 2 * k * (1 - k)).addScaledVector(a, k * k); } return this.place(this.list[i - 1].w).lerp(a, soft(clamp((this.t - q.t0 + q.gap) / q.gap, 0, 1))); }
  /** Where he will be in a moment: there he sets down his knee. */
  get to() { const t = this.t; this.t = t + 0.32 * this.rate; const p = this.spot(); this.t = t; return p; }
  /** Which way he looks while he kneels behind the boots: to the far leg (0 … 1 how far he has turned there). */
  get turned() { const q = this.list[this.i]; return q.w === 3 ? cubic(this.list[this.i - 1].w === 3 ? 1 : clamp((this.t - q.t0 + q.gap) / q.gap, 0, 1)) : 0; }
  get farLeg() { return shellOf(this.m.p.root).at('leg' + (this.s > 0 ? 'L' : 'R'), 0.78, 0).p; }
  step(dt) { this.t = Math.min(this.T, this.t + dt * this.rate); }
  /** The two palms now: [H, T] of { p on the cloth, n out of it, c: fingers }, c between them. */
  hands() {
    const shell = shellOf(this.m.p.root).fresh();
    const i = this.i, q = this.list[i]; let r; if (this.t >= q.t0 || !i) { r = q.f(clamp((this.t - q.t0) / q.d, 0, 1)).map((h) => this.lay(h)); if (this.t < q.t0) { const e = cubic(clamp((q.t0 - this.t) / 0.6, 0, 1)); for (const h of r) { h.p.addScaledVector(UP, 0.1 * e); h.on = 0; } } }
    else {          // over to the next part: off the cloth, across, down on it
      const k = clamp((this.t - q.t0 + q.gap) / q.gap, 0, 1), e = cubic(k), A = this.list[i - 1].f(1).map((h) => this.lay(h)), B = q.f(0).map((h) => this.lay(h)); r = A.map((a, j) => { const b = B[j], n = a.n.clone().lerp(b.n, e).addScaledVector(UP, Math.sin(e * Math.PI)).normalize(), d = a.p.distanceTo(b.p); return { p: a.p.clone().lerp(b.p, e).addScaledVector(UP, Math.sin(e * Math.PI) * clamp(0.02 + d * 0.28, 0, this.low ? 0.07 : 0.13)), n, c: lerp(a.c, b.c, e) * (1 - 0.5 * Math.sin(e * Math.PI)), on: 0, u: a.u.clone().lerp(b.u, e) }; });
    }
    // (the cloth is made of flat pieces: from one to the next the hand turns over, it does not flip)
    const N = (this.N ||= []), e = 1 - Math.exp(-11 * Math.max(0, this.t - (this.Nt ?? this.t))); this.Nt = this.t; r.forEach((h, j) => { if (N[j]) h.n = N[j].lerp(h.n, e).normalize().clone(); else N[j] = h.n.clone(); });
    for (const h of r) h.shell = shell; r.c = r[0].p.clone().lerp(r[1].p, 0.5); r.u = this.m.along(); return r;
  }
  lay(h) {
    const S = shellOf(this.m.p.root); let a = h.a; if (h.g !== 'torso') a += this.top(S, h.g, h.t); const q = S.at(h.g, h.t, a);
    // never into the floor: round to the side that is free
    if (q.p.y < 0.055) q.p.y = 0.055; return { p: q.p.addScaledVector(q.n, h.up - 0.003 * h.on), n: q.n, u: q.u, c: h.c, on: h.on };
  }
  /** Which way round an arm or a leg is up: he lies on his belly, but the arms are bound anyhow and the legs rolled out. */
  top(S, g, t) {
    const K = (this.tops ||= {}), at = (j) => { const key = g + j; if (K[key] === undefined) { let b = 0, by = -9; for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, y = S.at(g, j / 5, a).n.y; if (y > by) { by = y; b = a; } } K[key] = b; } return K[key]; };
    const x = clamp(t * 5, 0, 5), i = Math.min(4, Math.floor(x)), p = at(i), d = at(i + 1) - p; return p + Math.atan2(Math.sin(d), Math.cos(d)) * (x - i);
  }
}
