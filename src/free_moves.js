// Leopoldovská vzbura — how a policeman without a firearm moves (Officer.carry 'empty', 'shield', 'tool'): recorded and generated motion of a man
// with free hands (blender/people/free_clips.py → models/free_clips.json) instead of the rifle clips with two arms worked out by a formula.
// Walks of three men at three speeds, a run, and stands he changes between. Sampled straight onto his bones after the mixer, one phase with the
// officer's own gait (0 = left foot down), so his steps still sound where they fall and the planted foot stays put.
import * as THREE from 'three';
import { b64 } from './humanize.js';

export const BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap((s) => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map((n) => s + n))];
const N = BONES.length, ARM = BONES.map((n) => /Shoulder|Arm|Hand/.test(n)), CH = N * 4 + 3, QUIET = BONES.map((n, j) => /^Left(Arm|ForeArm|Hand)$/.test(n) ? j : -1).filter((j) => j >= 0);
let LIB = null, loading = null;
/** Never fails: without the file they move as before. */
export const loadFree = () => (loading ||= fetch(new URL('../models/free_clips.json', import.meta.url)).then((r) => r.json()).then((d) => {
  const L = {};
  for (const [name, c] of Object.entries(d)) {
    const a = new Float32Array(c.n * CH); BONES.forEach((b, j) => { const q = b64(c.q[b], Int16Array); for (let i = 0; i < c.n; i++) for (let k = 0; k < 4; k++) a[i * CH + j * 4 + k] = q[i * 4 + k] / 32767; }); for (let i = 0; i < c.n; i++) for (let k = 0; k < 3; k++) a[i * CH + N * 4 + k] = c.hips[i * 3 + k];
    L[name] = { ...c, name, a, dur: (c.n - 1) / c.fps, q: null, hips: null };
  }
  LIB = L;
}).catch((e) => console.warn('free clips', e)));
export const freeClip = (n) => LIB?.[n] ?? null;

/** The pose of clip c at time t (s) into out (22 turns, the hips' place). */
export function sampleFree(c, t, out) {
  let f = t * c.fps; const last = c.n - 1; f = c.loop ? ((f % last) + last) % last : Math.min(last, Math.max(0, f)); const i = Math.min(last - 1, Math.floor(f)), k = f - i, A = i * CH, B = A + CH, a = c.a;
  for (let j = 0; j < CH; j++) out[j] = a[A + j] + (a[B + j] - a[A + j]) * k; return out;
}
// arms: the bend and the roll about the bone's own line are mixed apart. Straight from one turn to the other an elbow between folded and hanging arms closed to 170° on the way, the hand through the face
const LIMB = BONES.map((n) => /(Arm|Hand)$/.test(n)), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), ta = new THREE.Quaternion();
function bendTurn(out, b, w, o) {
  qa.set(out[o], out[o + 1], out[o + 2], out[o + 3]).normalize(); qb.set(b[o], b[o + 1], b[o + 2], b[o + 3]).normalize(); const A = 2 * Math.atan2(qa.y, qa.w), B = 2 * Math.atan2(qb.y, qb.w);
  qa.multiply(ta.set(0, -Math.sin(A / 2), 0, Math.cos(A / 2))); qb.multiply(ta.set(0, -Math.sin(B / 2), 0, Math.cos(B / 2))); let d = B - A; d = Math.atan2(Math.sin(d), Math.cos(d));
  qa.slerp(qb, w).multiply(ta.set(0, Math.sin((A + d * w) / 2), 0, Math.cos((A + d * w) / 2))); out[o] = qa.x; out[o + 1] = qa.y; out[o + 2] = qa.z; out[o + 3] = qa.w;
}
const _m8 = new Float32Array(8);
/** An arm's bone turned from q toward (P[j·4]…) by w, bend and roll apart. */
export function limbMix(q, P, j, w) { q.toArray(_m8, 0); const o = j * 4; for (let k = 0; k < 4; k++) _m8[4 + k] = P[o + k]; const b = _m8.subarray(4); bendTurn(_m8, b, w, 0); q.set(_m8[0], _m8[1], _m8[2], _m8[3]).normalize(); }
/** out ← out · (1 − w) + b · w (turns the short way round). */
export function mixFree(out, b, w) {
  for (let j = 0; j < N; j++) { if (LIMB[j]) { bendTurn(out, b, w, j * 4); continue; } const o = j * 4, s = out[o] * b[o] + out[o + 1] * b[o + 1] + out[o + 2] * b[o + 2] + out[o + 3] * b[o + 3] < 0 ? -w : w; for (let k = 0; k < 4; k++) out[o + k] = out[o + k] * (1 - w) + b[o + k] * s; }
  for (let k = N * 4; k < CH; k++) out[k] += (b[k] - out[k]) * w; return out;
}
const hash = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }, _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _ax = new THREE.Vector3();
const WHO = { 'SOKOL-1': 'A', 'SOKOL-2': 'C' }, STANDS = [['FStandCalm', 'FStandEase'], ['FStandEase', 'FStandWary'], ['FStandCalm', 'FStandWary']];

export class FreeMoves {
  constructor(o) {
    this.o = o; const h = hash(o.name); this.man = WHO[o.name] ?? 'ABC'[h % 3]; this.W = [0, 1, 2].map((i) => LIB[`FWalk${this.man}${i}`]); this.R = LIB.FRun; this.S = LIB.FSprint; this.set = STANDS[(h >>> 3) % 3];
    const G = this.G = [...this.W, this.R, ...(this.S ? [this.S] : [])]; this.speeds = G.map((c) => c.speed); this.strides = G.map((c) => c.speed * c.dur / c.cyc); this.rest = 0.3; this.cyc = h % 3; this.last = 0;
    this.i = h % 2; this.st = null; this.old = null; this.fade = 1; this.left = 0; this.t = (h % 97) / 10; this.oldT = 0; this.P = new Float32Array(CH); this.A = new Float32Array(CH); this.B = new Float32Array(CH); this.bones = BONES.map((n) => o.b(n)); this.rel = [];
  }
  /** Crouched: the sneaking walk, kneeling when he stops. */
  crouched(dt, k, ph, out) { this.kt = (this.kt ?? 0) + dt; sampleFree(LIB.FKneel, this.kt, out); if (k > 0.001) { sampleFree(LIB.FCrouch, (ph + LIB.FCrouch.td) * LIB.FCrouch.dur, this.B); mixFree(out, this.B, k); } return out; }
  /** Between which two of slow, walk, brisk, run a speed falls; the stride (m a cycle, two steps); short: how much of the slow walk's step he takes when he goes slower still. */
  at(s, cK = 0, st = 0) {
    if (st > 0 && LIB.FStoopStep) { const u = this.at(s, cK), c = LIB.FStoopStep; return { ...u, short: u.short + (1 - u.short) * st, stride: u.stride + (c.speed * c.dur - u.stride) * st }; }
    if (cK > 0 && LIB.FCrouch) { const u = this.at(s), c = LIB.FCrouch, sh = Math.min(1.12, Math.max(0.4, (s / c.speed) ** 0.55)); return { ...u, short: u.short + (sh - u.short) * cK, stride: u.stride + (c.speed * c.dur * sh - u.stride) * cK }; }
    const S = this.speeds; if (s <= S[0]) { const short = Math.max(0.35, (s / S[0]) ** 0.6); return { a: 0, b: 0, t: 0, short, stride: this.strides[0] * short }; } const Z = S.length - 1; if (s >= S[Z]) return { a: Z, b: Z, t: 0, short: 1, stride: this.strides[Z] };
    let a = 0; while (s > S[a + 1]) a++; let t = (s - S[a]) / (S[a + 1] - S[a]); if (a === 2) t = Math.min(1, t * 1.7); return { a, b: a + 1, t, short: 1, stride: this.strides[a] + (this.strides[a + 1] - this.strides[a]) * t };
  }
  gait(i, ph, out) { const c = this.G[i], k = c.cyc > 1 ? this.cyc % c.cyc : 0; return sampleFree(c, (ph + c.td + k) / c.cyc * c.dur, out); }
  stand(n, fade = 0.9) { if (this.st?.name === n) return; this.old = this.st; this.oldT = this.t; this.st = LIB[n]; this.fade = this.old ? 0 : 1; this.fadeT = fade; if (this.old) this.t = 0; }
  /** A standing clip at time t. The talking ones move both forearms together before the belly, as if he held a box: a man talks with one hand, so the left stays mostly down. */
  standing(c, t, out) {
    sampleFree(c, t, out); if (!/^FTalk/.test(c.name)) return out; const calm = (this.calm ||= new Float32Array(CH)), low = (this.low ||= new Float32Array(CH));
    low.set(out); mixFree(low, sampleFree(LIB.FStandCalm, t, calm), 0.78); for (const j of QUIET) for (let k = 0; k < 4; k++) out[j * 4 + k] = low[j * 4 + k]; return out;
  }
  /** The man's pose for this moment: k: 0 stands … 1 goes. */
  pose(dt, k, s, ph, rest, cK = 0, kn = 0, up = false, st = 0) {
    s = this.s = this.s === undefined ? s : this.s + (s - this.s) * (1 - Math.exp(-14 * dt));      // (leaving the ground his speed drops for one frame)
    if (Math.abs(ph - this.last) > 0.5) this.cyc += ph < this.last ? 1 : 2; this.last = ph;
    // what he does standing: changes every several seconds; the hands go behind the back and out again through hanging arms
    this.left -= dt; const back = rest === 'back' && !this.loose && !this.talk, isB = this.st?.name === 'FStandBack'; let want = null;
    if (back !== isB && this.fade >= 1) want = back && this.st && this.st.name !== 'FStandCalm' ? 'FStandCalm' : back ? 'FStandBack' : 'FStandCalm'; else if (this.left <= 0 && back) { this.loose = true; } else if (!back && (!this.st || (this.left <= 0 && k < 0.2))) { want = this.set[this.i++ % 2]; if (rest === 'back' && this.loose === true) this.loose = 1; else this.loose = false; }
    // `talk`: he is speaking: his hands speak too
    const says = /^FTalk/.test(this.st?.name ?? ''); if (this.talk && !says && !isB && LIB.FTalk && this.fade >= 1) want = hash(this.o.name) % 2 ? 'FTalk' : 'FTalkLead'; else if (says && !this.talk && this.fade >= 1) want = this.set[this.i++ % 2]; else if (says && this.talk) want = null;
    if (want) { this.stand(want, says || this.talk ? 0.6 : 0.9); this.left = 9 + (hash(this.o.name + this.i) % 90) / 10; }
    this.t += dt; this.oldT += dt; this.fade = Math.min(1, this.fade + dt / (this.fadeT || 1)); const P = this.P; this.standing(this.st, this.t, P); if (this.fade < 1) { const e = this.fade, u = e * e * (3 - 2 * e); this.standing(this.old, this.oldT, this.B); mixFree(P, this.B, 1 - u); }
    if (k > 0.001) { const g = this.at(s); this.gait(g.a, ph, this.A); if (g.t > 0) { this.gait(g.b, ph, this.B); mixFree(this.A, this.B, g.t); } if (g.short < 1 && !isB) { const w = Math.min(0.75, (1 - g.short) * 1.35); for (let j = 0; j < N; j++) if (LIMB[j]) bendTurn(this.A, P, w, j * 4); } mixFree(P, this.A, k); }          // (short steps, a short swing: slower than his slow walk the arms hardly move)
    if (cK > 0 && LIB.FKneel) mixFree(P, this.crouched(dt, k, ph, this.A), cK);
    if (kn > 0 && LIB.FKneelDown) {      // down on both knees beside a man (kn 0…1, the same way back up)
      const d = LIB.FKneelDown, u = up && LIB.FKneelUp, A = this.A; if (u) { sampleFree(u, (1 - kn) * u.dur, A); if (kn > 0.75) mixFree(A, sampleFree(d, kn * d.dur, this.B), (kn - 0.75) * 4); } else sampleFree(d, kn * d.dur, A);
      if (!u && kn > 0.9) { this.kb = (this.kb ?? 0) + dt; mixFree(A, sampleFree(LIB.FKneelBoth, this.kb, this.B), (kn - 0.9) * 10); } mixFree(P, A, Math.min(1, kn * 6));
    }
    if (st > 0 && LIB.FStoopDown) {      // bent over a man on the floor (st 0…1), in small steps when he drags him
      const A = this.A, d = LIB.FStoopDown; sampleFree(d, st * d.dur, A); if (st > 0.8) { this.st2 = (this.st2 ?? 0) + dt; mixFree(A, sampleFree(LIB.FStoop, this.st2, this.B), (st - 0.8) * 5); } if (k > 0.001) mixFree(A, sampleFree(LIB.FStoopStep, ph * LIB.FStoopStep.dur, this.B), k); mixFree(P, A, Math.min(1, st * 5));
    }
    return P;
  }
  /** Onto the bones: arms by wa, the rest by wb. */
  put(P, wa, wb) {
    this.bones.forEach((b, j) => { const w = ARM[j] ? wa : wb; if (w <= 0) return; _q.set(P[j * 4], P[j * 4 + 1], P[j * 4 + 2], P[j * 4 + 3]).normalize(); if (w >= 1) { b.quaternion.copy(_q); this.rel[j] = null; return; } if (!ARM[j]) return void b.quaternion.slerp(_q, w);
      // the arms of a jump can be half a turn away from these: the shorter way between them changes sides from one frame to the next and the arm jumped. The same way round as the frame before
      const r = _r.copy(_q).invert().multiply(b.quaternion), p = this.rel[j]; if (p ? p.dot(r) < 0 : r.w < 0) r.set(-r.x, -r.y, -r.z, -r.w); (this.rel[j] ??= new THREE.Quaternion()).copy(r); const v = Math.hypot(r.x, r.y, r.z); if (v < 1e-6) return void b.quaternion.copy(_q);
      _ax.set(r.x / v, r.y / v, r.z / v); b.quaternion.copy(_q).multiply(_r.setFromAxisAngle(_ax, 2 * Math.atan2(v, r.w) * (1 - w))); });
    if (wb > 0) { const h = this.bones[0].position, o = N * 4; h.x += (P[o] - h.x) * wb; h.y += (P[o + 1] - h.y) * wb; h.z += (P[o + 2] - h.z) * wb; }
  }
}
export const freeReady = () => !!LIB;
