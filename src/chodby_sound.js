// Leopoldovská vzbura — Kapitola 7: what the inside of the house sounds like. All of it is made here, no recordings:
// inmates beating on the pipes, shouts through walls, water, a buzzing lamp, plaster trickling, the tape of the camera.
// Every sound is a plain function (ctx, out, t) so it can be rendered and measured offline (window.__chodby.sounds).
import { voiceCtx, voiceBus, audio } from './audio.js';
import { V, DOOR, lamps, rnd, pick } from './chodby_build.js';

const env = (c, g, t, a, peak, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
const buffers = new WeakMap();
function noiseBuf(c) { let b = buffers.get(c); if (!b) { b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; buffers.set(c, b); } return b; }
function noise(c, out, t, dur, type, f, q, peak, a = 0.004) { const s = c.createBufferSource(), k = c.createBiquadFilter(), g = c.createGain(); s.buffer = noiseBuf(c); k.type = type; k.frequency.value = f; k.Q.value = q; env(c, g, t, a, peak, dur); s.connect(k).connect(g).connect(out); s.start(t, Math.random() * 1.2, dur + a + 0.05); }
function tone(c, out, t, dur, f0, f1, peak, type = 'sine', a = 0.003) { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); env(c, g, t, a, peak, dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + a + 0.05); }
const amp = (c, out, k) => { const g = c.createGain(); g.gain.value = k; g.connect(out); return g; };
const low = (c, out, f) => { const k = c.createBiquadFilter(); k.type = 'lowpass'; k.frequency.value = f; k.connect(out); return k; };

export const sounds = {
  /** Somebody beats on the heating pipe: it carries through the whole house. */
  pipes(c, out, t) { const o = low(c, out, 1900), f = 410 + rnd() * 160, step = 0.34 + rnd() * 0.16; for (let i = 0, n = 3 + Math.floor(rnd() * 5); i < n; i++) { const at = t + i * step + rnd() * 0.03, k = 0.7 + rnd() * 0.3; for (const [m, g, d] of [[1, 0.11, 0.55], [2.76, 0.06, 0.32], [5.4, 0.03, 0.16]]) tone(c, o, at, d, f * m, f * m * 0.995, g * k); noise(c, o, at, 0.03, 'bandpass', 1500, 1, 0.12 * k); } },
  /** Fists or a bench on a steel door, one or two floors away. */
  doorBangs(c, out, t) { const o = low(c, out, 520); for (let i = 0, n = 2 + Math.floor(rnd() * 4); i < n; i++) { const at = t + i * (0.26 + rnd() * 0.12), k = 0.6 + rnd() * 0.4; tone(c, o, at, 0.22, 92, 58, 0.34 * k); noise(c, o, at, 0.12, 'lowpass', 420, 0.8, 0.4 * k); tone(c, o, at, 0.4, 233, 229, 0.05 * k); } },
  /** A man's shout through a wall: a buzzing source through two moving formants, no words left of it. */
  shout(c, out, t) {
    const o = low(c, out, 760), src = c.createGain(); src.gain.value = 1; const syl = 2 + Math.floor(rnd() * 3), base = 135 + rnd() * 70; let at = t;
    const f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter(); f1.type = f2.type = 'bandpass'; f1.Q.value = 5; f2.Q.value = 7; src.connect(f1).connect(o); src.connect(f2).connect(o);
    for (let i = 0; i < syl; i++) { const d = 0.16 + rnd() * 0.2 + (i === syl - 1 ? 0.18 : 0), s = c.createOscillator(), g = c.createGain(); s.type = 'sawtooth'; const p = base * (1 + rnd() * 0.25); s.frequency.setValueAtTime(p, at); s.frequency.linearRampToValueAtTime(p * 1.12, at + d * 0.4); s.frequency.linearRampToValueAtTime(p * 0.8, at + d); f1.frequency.setTargetAtTime(420 + rnd() * 380, at, 0.03); f2.frequency.setTargetAtTime(900 + rnd() * 700, at, 0.03); env(c, g, at, 0.03, 0.5, d); s.connect(g).connect(src); s.start(at); s.stop(at + d + 0.1); at += d + 0.03 + rnd() * 0.05; }
  },
  /** A policeman's order from near by: short, hard, from a full chest. */
  bark(c, out, t) {
    const o = low(c, amp(c, out, 0.55), 2700), src = c.createGain(), base = 125 + rnd() * 55; let at = t; const F = [[620, 1150], [480, 1750], [430, 850]].map(([a, b]) => [a * (0.92 + rnd() * 0.16), b * (0.92 + rnd() * 0.16)]), f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter(); f1.type = f2.type = 'bandpass'; f1.Q.value = 4; f2.Q.value = 6; src.connect(f1).connect(o); src.connect(f2).connect(o);
    for (let i = 0, n = 1 + Math.floor(rnd() * 3); i < n; i++) { const d = 0.11 + rnd() * 0.1 + (i === n - 1 ? 0.12 : 0), s = c.createOscillator(), g = c.createGain(), [a, b] = pick(F), p = base * (1.25 + rnd() * 0.35); s.type = 'sawtooth'; s.frequency.setValueAtTime(p, at); s.frequency.linearRampToValueAtTime(p * 1.18, at + d * 0.3); s.frequency.linearRampToValueAtTime(p * 0.72, at + d); f1.frequency.setTargetAtTime(a, at, 0.015); f2.frequency.setTargetAtTime(b, at, 0.015); env(c, g, at, 0.012, 0.75, d); s.connect(g).connect(src); s.start(at); s.stop(at + d + 0.1); noise(c, o, at, 0.05, 'bandpass', 1900, 1.2, 0.16); at += d + 0.035; }
  },
  /** Hands over a jacket: cloth. */
  cloth(c, out, t) { const o = amp(c, out, 0.5), j = 0.8 + rnd() * 0.5; noise(c, o, t, 0.13, 'bandpass', 1500 * j, 0.8, 0.5, 0.03); noise(c, o, t + 0.04, 0.09, 'lowpass', 420 * j, 0.7, 0.7, 0.008); },
  /** A man coughing in smoke: a few hard bursts, each with a little voice in it. */
  cough(c, out, t) { const o = low(c, amp(c, out, 0.6), 2400), f = 150 + rnd() * 60; let at = t; for (let i = 0, n = 2 + Math.floor(rnd() * 3); i < n; i++) { const k = 1 - i * 0.17; noise(c, o, at, 0.05, 'bandpass', 1500, 0.8, 0.9 * k, 0.003); noise(c, o, at + 0.02, 0.17, 'bandpass', 760, 1.1, 0.7 * k, 0.01); tone(c, o, at + 0.02, 0.13, f * 1.3, f * 0.8, 0.13 * k, 'sawtooth', 0.01); at += 0.24 + rnd() * 0.12; } noise(c, o, at + 0.08, 0.4, 'bandpass', 1100, 0.9, 0.12, 0.2); },
  drip(c, out, t) { const f = 900 + rnd() * 700; tone(c, out, t, 0.05, f, f * 1.7, 0.05); tone(c, out, t + 0.035, 0.09, f * 1.35, f * 1.9, 0.03); },
  /** A pick into a brick wall: the point cracks in, the wall answers low, chips fall. */
  pickHit(c, to, t) { const out = amp(c, to, 0.42), j = 0.9 + rnd() * 0.25; noise(c, out, t, 0.05, 'bandpass', 2600 * j, 0.9, 1.5, 0.001); noise(c, out, t, 0.11, 'lowpass', 900 * j, 0.7, 1.6, 0.001); tone(c, out, t, 0.14, 150 * j, 58, 0.8); tone(c, out, t, 0.09, 1850 * j, 1500, 0.12, 'triangle'); for (let i = 0; i < 6; i++) noise(c, out, t + 0.12 + rnd() * 0.45, 0.025, 'bandpass', 1500 + rnd() * 2600, 2, 0.28, 0.001); },
  /** A rubber baton on a padded jacket. */
  baton(c, to, t) { const out = amp(c, to, 0.5), j = 0.9 + rnd() * 0.2; noise(c, out, t, 0.08, 'lowpass', 1100 * j, 0.7, 1.5, 0.001); tone(c, out, t, 0.12, 170 * j, 70, 0.7); noise(c, out, t, 0.02, 'bandpass', 2300, 1, 0.5, 0.001); },
  /** The door frame gives a little: a long groan of the timber and nails, cracks in it. */
  groan(c, out, t) { const o = low(c, out, 1300), f = 74 + rnd() * 18; tone(c, o, t, 1.1, f, f * 1.7, 0.34, 'sawtooth', 0.12); tone(c, o, t + 0.05, 0.9, f * 2.98, f * 4.3, 0.12, 'sawtooth', 0.1); noise(c, o, t, 0.9, 'bandpass', 520, 3, 0.7, 0.1); for (let i = 0; i < 5; i++) noise(c, out, t + 0.1 + rnd() * 0.8, 0.03, 'bandpass', 1300 + rnd() * 1300, 1.4, 0.8, 0.001); },
  /** Something heavy dragged across a floor above. */
  drag(c, out, t) { const o = low(c, out, 600); for (let i = 0; i < 9; i++) noise(c, o, t + i * 0.11 + rnd() * 0.04, 0.12, 'bandpass', 170 + rnd() * 160, 2.2, 0.3, 0.02); },
  /** Loose plaster running down the wall. */
  trickle(c, out, t) { for (let i = 0; i < 16; i++) noise(c, out, t + rnd() ** 1.6 * 1.3, 0.02 + rnd() * 0.03, 'bandpass', 1700 + rnd() * 3200, 2, 0.05 + rnd() * 0.05, 0.001); },
  tubeBuzz(c, out, t) { const o = low(c, out, 1400); tone(c, o, t, 0.35, 100, 100, 0.05, 'sawtooth', 0.02); noise(c, o, t, 0.04, 'highpass', 2500, 0.7, 0.05); },
};
export const play = (name, pos) => { const c = voiceCtx(); if (!c) return; const out = voiceBus('room', pos); if (out) sounds[name](c, out, c.currentTime + 0.02); };

let tape = null; const T = { far: 4, drip: 1.5, buzz: 2, door: 6, fall: 1 };
function startTape() {          // the camcorder at the ear: hiss and its little motor, very low
  const c = voiceCtx(); if (!c || tape) return; const g = c.createGain(); g.gain.value = 0.0; g.connect(c.destination); const s = c.createBufferSource(); s.buffer = noiseBuf(c); s.loop = true; const h = c.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = 5200; const hg = c.createGain(); hg.gain.value = 0.5; s.connect(h).connect(hg).connect(g); s.start();
  const m = c.createOscillator(), mg = c.createGain(); m.type = 'triangle'; m.frequency.value = 312; mg.gain.value = 0.10; m.connect(mg).connect(g); m.start(); tape = g;
}
/** Once per frame. `phase` of the director, `eye` the camera, `vhs` whether the picture of the tape is on. */
export function updateSound(dt, phase, eye, vhs, alive) {
  const c = voiceCtx(); if (!c) return; startTape(); if (tape) tape.gain.setTargetAtTime(alive && vhs && !audio.muted ? 0.006 * audio.volume : 0, c.currentTime, 0.2); if (!alive) return;
  for (const k in T) T[k] -= dt;
  const away = (r, y = 1.5) => { const a = rnd() * 6.28; return V(eye.x + Math.cos(a) * r, y, eye.z + Math.sin(a) * r); };
  if (T.far <= 0) { T.far = (phase === 'last' ? 9 : 4.5) + rnd() * 7; play(pick(['pipes', 'pipes', 'shout', 'shout', 'doorBangs', 'drag']), away(9 + rnd() * 6, rnd() < 0.4 ? 5 : 1.5)); }
  if (T.drip <= 0) { T.drip = 1.6 + rnd() * 3.5; play('drip', V(-10 + rnd(), 0.4, -30.5)); }
  if (T.buzz <= 0) { T.buzz = 0.6 + rnd() * 2.4; const l = lamps.filter((q) => q.on && q.flicker).sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z))[0]; if (l && Math.hypot(l.x - eye.x, l.z - eye.z) < 9) play('tubeBuzz', V(l.x, l.y, l.z)); }
  // the men behind the last door: they lean on it, drag things against it, shout
  if (['wall', 'pry'].includes(phase)) {
    if (T.door <= 0) { T.door = 2.2 + rnd() * 3.4; play(pick(['shout', 'doorBangs', 'drag', 'shout']), V(DOOR.x + rnd() - 0.5, 1.4, DOOR.z - 1.4)); }
    if (T.fall <= 0) { T.fall = 1.4 + rnd() * 2.6; play('trickle', V(DOOR.x + (rnd() - 0.5) * 1.6, 0.6, DOOR.z + 0.2)); }
  }
}
