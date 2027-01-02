// Synthesised audio: courtyard reverb, positional one-shots relative to the camera, fog-damp yard / wind / crows ambience.
import { THREE } from './core.js';

let ctx = null, master = null, dry = null, wet = null, noiseBuf = null;
let crowdBed = null, tensionBed = null, droneBed = null, engineBed = null, tensionLevel = 0.35, engineProx = 0;
let activeVoices = 0;
const MAX_VOICES = 28;
const HARD_MAX_VOICES = 36;
const lastTime = {};
export const audio = { muted: false, volume: 0.8 };
const listener = { pos: new THREE.Vector3(), right: new THREE.Vector3(1, 0, 0) };
export const ENGINE_SPOTS = [[-6.5, -10.5], [-12.5, 1.5]];
/** The engine standing nearest to (x, z) has stopped for good. */
export function stopEngineAt(x, z, r = 7) { for (let i = ENGINE_SPOTS.length - 1; i >= 0; i--) if (Math.hypot(ENGINE_SPOTS[i][0] - x, ENGINE_SPOTS[i][1] - z) < r) ENGINE_SPOTS.splice(i, 1); }
export function setEngineProx(dist) {
  const k = THREE.MathUtils.clamp(1 - dist / 18, 0, 1);
  engineProx = k * k;
  if (!ctx || !engineBed) return;
  const t = ctx.currentTime;
  engineBed.g.gain.setTargetAtTime(audio.muted ? 0 : engineProx * 0.045, t, 0.3);
  engineBed.f.frequency.setTargetAtTime(72 + engineProx * 42, t, 0.3);
}
export function setListener(pos, right) {
  listener.pos.copy(pos); listener.right.copy(right);
  let best = 1e9;
  for (const [ex, ez] of ENGINE_SPOTS) {
    const d = Math.hypot(pos.x - ex, pos.z - ez);
    if (d < best) best = d;
  }
  setEngineProx(best);
}
export function setTension(level) {
  tensionLevel = THREE.MathUtils.clamp(level, 0, 1);
  if (!ctx || audio.muted) return;
  const t = ctx.currentTime;
  if (crowdBed) {
    crowdBed.g.gain.setTargetAtTime(0.012 + tensionLevel * 0.032, t, 0.8);
    crowdBed.f.frequency.setTargetAtTime(280 + tensionLevel * 180, t, 0.8);
  }
  if (tensionBed) tensionBed.g.gain.setTargetAtTime(0.004 + tensionLevel * 0.018, t, 1.0);
  if (droneBed) {
    droneBed.g.gain.setTargetAtTime(0.008 + tensionLevel * 0.036, t, 1.1);
    droneBed.f.frequency.setTargetAtTime(105 + tensionLevel * 165, t, 1.1);
  }
}

function impulse(seconds, decay) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      const t = i / ctx.sampleRate;
      let v = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
      // discrete slap-backs off the four-storey walls of the yard
      for (const e of [0.055, 0.09, 0.14, 0.21]) if (Math.abs(t - e - ch * 0.007) < 0.004) v += (Math.random() * 2 - 1) * 0.9 * (1 - e * 2.5);
      d[i] = v * 0.6;
    }
  }
  return b;
}

export function initAudio() {
  if (ctx) { ctx.resume?.(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = audio.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.12;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2; limiter.knee.value = 4; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.06;
    master.connect(comp).connect(limiter).connect(ctx.destination);
    dry = ctx.createGain(); dry.connect(master);
    const conv = ctx.createConvolver(); conv.buffer = impulse(2.2, 2.6);
    wet = ctx.createGain(); wet.gain.value = 0.55;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800;
    wet.connect(lp).connect(conv).connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    startAmbience();
  } catch { ctx = null; }
}
export function setMuted(m) { audio.muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : audio.volume, ctx.currentTime, 0.05); }

/** Output node for a sound at `pos` (or centred when pos is null): distance falloff, stereo pan, reverb send. */
function bus(pos, send = 0.3, ref = 6) {
  let gain = 1, pan = 0;
  if (pos) {
    const dx = pos.x - listener.pos.x, dy = pos.y - listener.pos.y, dz = pos.z - listener.pos.z;
    const d = Math.hypot(dx, dy, dz);
    gain = (ref / (ref + d)) * Math.exp(-d * 0.006);
    pan = d > 0.01 ? THREE.MathUtils.clamp((dx * listener.right.x + dz * listener.right.z) / d, -1, 1) * 0.8 : 0;
    send *= 1 + Math.min(1.1, d / 24);
  }
  const g = ctx.createGain(); g.gain.value = gain;
  const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (p) { p.pan.value = pan; g.connect(p); p.connect(dry); } else g.connect(dry);
  const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(wet);
  return g;
}
/* Spoken lines (src/voice.js): the recordings are dry, the place is put on them here.
   radio: a hand-held VHF set, narrow band and a little overdriven · cab: in the van, close and dull · room: a person
   standing there, placed by distance and direction with the courtyard's reverb. */
export function voiceCtx() { return ok() ? ctx : null; }
let radioCurve = null;
export function voiceBus(how = 'room', pos = null) {
  if (!ok()) return null;
  const inp = ctx.createGain();
  if (how === 'radio') {
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 340; hp.Q.value = 0.9;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3100; lp.Q.value = 1.1;
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1700; pk.gain.value = 5; pk.Q.value = 1.2;
    if (!radioCurve) { radioCurve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; radioCurve[i] = Math.tanh(x * 2.4) / Math.tanh(2.4); } }
    const sh = ctx.createWaveShaper(); sh.curve = radioCurve; sh.oversample = '2x';
    const out = ctx.createGain(); out.gain.value = 0.85;
    inp.connect(hp).connect(pk).connect(lp).connect(sh).connect(out).connect(dry);
    const s = ctx.createGain(); s.gain.value = 0.04; out.connect(s).connect(wet);
  } else if (how === 'cab') {
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6200;
    const out = ctx.createGain(); out.gain.value = 1.05;
    inp.connect(lp).connect(out).connect(dry);
    const s = ctx.createGain(); s.gain.value = 0.05; out.connect(s).connect(wet);
  } else {
    inp.gain.value = 1.25; inp.connect(bus(pos, 0.22, 7));
  }
  return inp;
}
function throttle(key, gap) {
  const t = ctx.currentTime;
  if (t - (lastTime[key] ?? -9) < gap) return false;
  lastTime[key] = t;
  return true;
}
function noise(out, t, dur, type, f0, f1, vol, q = 0.8, priority = false) {
  if (activeVoices >= (priority ? HARD_MAX_VOICES : MAX_VOICES)) return;
  activeVoices++;
  let freed = false, s = null, f = null, g = null;
  const release = () => {
    if (freed) return;
    freed = true;
    activeVoices = Math.max(0, activeVoices - 1);
    try { s?.disconnect(); f?.disconnect(); g?.disconnect(); } catch {}
  };
  try {
    s = ctx.createBufferSource(); s.buffer = noiseBuf;
    f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(Math.max(20, f0), t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g = ctx.createGain(); const atk = Math.min(0.003, dur * 0.15);
    g.gain.setValueAtTime(0.0008, t); g.gain.linearRampToValueAtTime(Math.max(0.001, vol), t + atk); g.gain.exponentialRampToValueAtTime(0.0008, t + Math.max(atk + 0.004, dur));
    s.connect(f).connect(g).connect(out);
    s.onended = release;
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  } catch { release(); }
}
function tone(out, t, dur, type, f0, f1, vol, priority = false) {
  if (activeVoices >= (priority ? HARD_MAX_VOICES : MAX_VOICES)) return;
  activeVoices++;
  let freed = false, o = null, g = null;
  const release = () => {
    if (freed) return;
    freed = true;
    activeVoices = Math.max(0, activeVoices - 1);
    try { o?.disconnect(); g?.disconnect(); } catch {}
  };
  try {
    o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(Math.max(20, f0), t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g = ctx.createGain(); const atk = Math.min(0.003, dur * 0.15);
    g.gain.setValueAtTime(0.0008, t); g.gain.linearRampToValueAtTime(Math.max(0.001, vol), t + atk); g.gain.exponentialRampToValueAtTime(0.0008, t + Math.max(atk + 0.004, dur));
    o.connect(g).connect(out);
    o.onended = release;
    o.start(t); o.stop(t + dur + 0.05);
  } catch { release(); }
}
function stepSurface(pos) {
  if (!pos) return 'concrete';
  const { x, y, z } = pos;
  if (z > 24.5 && z < 30.2 && Math.abs(x) < 4.5) return 'rubble';
  if ((Math.abs(x) < 3.1 && z > 19.2 && z < 28.0) || (y > 0.12 && y < 0.35)) return 'stone';
  if (y > 0.45 || Math.hypot(x, z) > 75) return 'grass';
  const h = Math.sin(Math.floor(x * 0.45) * 12.9898 + Math.floor(z * 0.45) * 78.233);
  if (y < 0.12 && h > 0.72) return 'puddle';
  return 'concrete';
}
const ok = () => ctx && ctx.state === 'running' && !audio.muted;

export const sfx = {
  shot(pos, own = true) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.55, own ? 4 : 6);
    noise(o, t, 0.22, 'lowpass', 9000, 380, 1.0, 0.8, true);
    tone(o, t, 0.14, 'sine', 160, 38, 1.1, true);
    noise(o, t + 0.004, 0.06, 'highpass', 5000, 2500, 0.35, 0.8, true);
    noise(o, t + 0.03, 0.45, 'bandpass', 800, 220, 0.12);
    // subtle fortress courtyard wall slapback reflection (~165 ms, lowpass 950 Hz, throttled against burst crackle)
    if (activeVoices < MAX_VOICES - 4 && throttle('echo', 0.11)) {
      noise(o, t + 0.165, 0.24, 'lowpass', 950, 260, own ? 0.11 : 0.065, 0.9);
    }
    // delayed brass shell casing clink on concrete/paving (~280-380 ms after player shot, two tiny bounces)
    if (own && activeVoices < MAX_VOICES - 4 && throttle('brass', 0.095)) {
      const tb = t + 0.28 + Math.random() * 0.1, fb = 3850 + Math.random() * 1450;
      const bo = bus(pos, 0.12, 2.2);
      tone(bo, tb, 0.048, 'triangle', fb, fb * 0.92, 0.026);
      tone(bo, tb + 0.075 + Math.random() * 0.035, 0.036, 'triangle', fb * 1.06, fb * 0.96, 0.015);
    }
  },
  mech(pos) { if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.05, 2); noise(o, t + 0.035, 0.03, 'highpass', 4200, 3000, 0.12); },
  dry() { if (!ok()) return; const t = ctx.currentTime, o = bus(null, 0.05); tone(o, t, 0.03, 'square', 1800, 900, 0.12); noise(o, t, 0.03, 'highpass', 3000, 2000, 0.15); },
  dryFire(pos = null) {
    if (!ok() || !throttle('dryFire', 0.14)) return;
    const t = ctx.currentTime, o = bus(pos, 0.06, 2);
    tone(o, t, 0.028, 'square', 2150, 1120, 0.13, true);
    noise(o, t, 0.024, 'highpass', 3600, 2200, 0.16, 1.0, true);
  },
  fireMode() {
    if (!ok() || !throttle('fireMode', 0.08)) return;
    const t = ctx.currentTime, o = bus(null, 0.03);
    tone(o, t, 0.022, 'triangle', 1650, 980, 0.085, true);
    noise(o, t, 0.018, 'highpass', 4200, 2800, 0.075, 1.2, true);
  },
  // authentic 3-phase VZ. 58 reload: mag out (0 ms) -> mag lock (620 ms) -> bolt rack (1180 ms)
  reload(pos = null) {
    if (!ok() || !throttle('reload', 1.1)) return;
    const play = (fn) => { if (ok()) fn(ctx.currentTime, bus(pos, 0.08, 3)); };
    // phase 1: mag release & slide out
    play((t, o) => {
      noise(o, t, 0.065, 'highpass', 2800, 1700, 0.24, 1.1, true);
      tone(o, t + 0.01, 0.05, 'triangle', 680, 410, 0.06, true);
    });
    // phase 2: fresh mag rock & lock
    setTimeout(() => play((t, o) => {
      noise(o, t, 0.055, 'bandpass', 1950, 1100, 0.3, 1.6, true);
      tone(o, t, 0.045, 'square', 880, 520, 0.055, true);
      tone(o, t + 0.01, 0.07, 'sine', 190, 92, 0.14, true);
    }), 620);
    // phase 3: steel bolt carrier pull & snap forward
    setTimeout(() => play((t, o) => {
      noise(o, t, 0.06, 'highpass', 3400, 2100, 0.26, 1.2, true);
      tone(o, t, 0.04, 'triangle', 1150, 820, 0.055, true);
      noise(o, t + 0.095, 0.05, 'highpass', 3800, 2400, 0.3, 1.4, true);
      tone(o, t + 0.095, 0.045, 'square', 1480, 960, 0.05, true);
    }), 1180);
  },
  clack(p = 1, pos = null) { if (!ok() || !throttle('clack', 0.035)) return; const t = ctx.currentTime, o = bus(pos, 0.1, 3); noise(o, t, 0.05, 'highpass', 2500 * p, 1800 * p, 0.35); tone(o, t, 0.04, 'square', 700 * p, 400 * p, 0.05); },
  ping(pos) { if (!ok() || !throttle('ping', 0.04)) return; const t = ctx.currentTime, o = bus(pos, 0.25, 8); tone(o, t, 0.16, 'triangle', 900 + Math.random() * 300, 620, 0.1); noise(o, t, 0.05, 'bandpass', 1200, 700, 0.3, 2); },
  impact(pos, surface) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.3, 5);
    if (surface === 'metal') { tone(o, t, 0.25, 'triangle', 2400 + Math.random() * 600, 1700, 0.08); noise(o, t, 0.05, 'highpass', 5000, 3000, 0.2); }
    else noise(o, t, 0.07, 'bandpass', 1800 + Math.random() * 800, 600, 0.35, 1.2);
  },
  shell(pos, n = 0) { if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.08, 1.2); tone(o, t, 0.07, 'triangle', 4200 - n * 500 + Math.random() * 600, 3600, 0.035 / (n + 1)); },
  step(pos, own = true, hard = 1, surface = null) {
    if (!ok() || (!own && !throttle('step_other', 0.055))) return;
    const t = ctx.currentTime, surf = surface || stepSurface(pos), jit = 0.9 + Math.random() * 0.2;
    const o = bus(pos, surf === 'stone' ? 0.16 : 0.08, own ? 2.2 : 3);
    if (surf === 'puddle') {
      noise(o, t, 0.07, 'lowpass', 900 * hard * jit, 180, 0.1);
      noise(o, t + 0.008, 0.09, 'bandpass', 3200 * jit, 1100, 0.075 * hard, 1.2);
    } else if (surf === 'rubble') {
      noise(o, t, 0.06, 'lowpass', 1200 * hard * jit, 200, 0.11);
      noise(o, t + 0.014, 0.055, 'bandpass', 2200 * jit, 1200, 0.07 * hard, 1.8);
    } else if (surf === 'stone') {
      noise(o, t, 0.05, 'lowpass', 1450 * hard * jit, 240, 0.12);
      tone(o, t, 0.035, 'triangle', 420 * jit, 190, 0.045 * hard);
    } else if (surf === 'grass') {
      noise(o, t, 0.075, 'lowpass', 620 * hard * jit, 140, 0.095);
    } else {
      noise(o, t, 0.06, 'lowpass', 1100 * hard * jit, 180, 0.11);
      noise(o, t, 0.025, 'highpass', 3300 * jit, 1900, 0.026 * hard);
    }
  },
  thud(pos) { if (!ok() || !throttle('thud', 0.04)) return; const t = ctx.currentTime, o = bus(pos, 0.1, 2); noise(o, t, 0.1, 'lowpass', 1400, 200, 0.3); },
  creak(pos, heavy = false) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.35, 6), L = heavy ? 1.8 : 0.9, f = heavy ? 90 : 160 + Math.random() * 60;
    tone(o, t, L, 'sawtooth', f, f * (1.5 + Math.random() * 0.5), 0.035); tone(o, t + 0.05, L * 0.8, 'square', f * 1.5, f * 2.4, 0.012);
    noise(o, t, L, 'bandpass', 700, 1500, 0.05, 4);
  },
  slam(pos, heavy = false) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.45, 8);
    noise(o, t, 0.12, 'lowpass', 1800, 150, heavy ? 0.9 : 0.6); tone(o, t, 0.2, 'sine', heavy ? 70 : 110, 40, 0.8); tone(o, t + 0.01, 0.18, 'triangle', 420, 260, 0.1);
  },
  rattle(pos) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.2, 5);
    for (let i = 0; i < 3; i++) { noise(o, t + i * 0.07, 0.05, 'bandpass', 2400, 1400, 0.35, 3); tone(o, t + i * 0.07, 0.06, 'square', 900, 600, 0.04); }
  },
  kick(pos) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.3, 6);
    noise(o, t, 0.14, 'lowpass', 1500, 120, 0.9, 0.8, true); tone(o, t, 0.16, 'sine', 120, 45, 0.8, true); tone(o, t + 0.01, 0.3, 'triangle', 500, 300, 0.06);
  },
  // a boot into a barred steel leaf: the thump, the whole frame ringing (inharmonic partials), the bolts rattling in the hinges
  clang(pos) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.45, 8);
    noise(o, t, 0.12, 'lowpass', 1200, 100, 1.0, 0.8, true); tone(o, t, 0.22, 'sine', 95, 40, 0.9, true);
    for (const [f, v, d] of [[187, 0.09, 0.9], [413, 0.07, 0.75], [689, 0.05, 0.6], [1131, 0.035, 0.45], [1597, 0.02, 0.35]]) tone(o, t + 0.005, d, 'triangle', f, f * 0.985, v, true);
    for (let i = 0; i < 4; i++) noise(o, t + 0.05 + i * 0.06 + Math.random() * 0.03, 0.04, 'bandpass', 2600, 1600, 0.22, 3);
  },
  crash(pos, kind) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.5, 9);
    noise(o, t, 0.5, 'lowpass', 3500, 200, 1.0); tone(o, t, 0.35, 'sine', 90, 35, 1.0);
    for (let i = 0; i < 4; i++) { tone(o, t + 0.04 + i * 0.07, 0.4, 'triangle', 700 + Math.random() * 500, 400, 0.07); noise(o, t + 0.04 + i * 0.07, 0.08, 'highpass', 3000, 2000, 0.2); }
  },
  glass(pos) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.5, 10);
    noise(o, t, 0.25, 'highpass', 5000, 3000, 0.7);
    for (let i = 0; i < 10; i++) tone(o, t + Math.random() * 0.4, 0.14, 'triangle', 2600 + Math.random() * 3500, 2000, 0.05);
  },
  // a tyre shot through: the bang of the air let go, then it hisses itself empty
  tyre(pos) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.35, 7);
    noise(o, t, 0.13, 'lowpass', 2600, 160, 1.0, 0.8, true); tone(o, t, 0.12, 'sine', 140, 46, 0.8, true); noise(o, t + 0.05, 1.5, 'bandpass', 2900, 900, 0.3, 0.9, true); noise(o, t + 0.9, 1.3, 'bandpass', 1500, 500, 0.09, 1.2);
  },
  // petrol catching: a deep breath of fire (k: how big)
  whoosh(pos, k = 1) {
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.5, 11);
    noise(o, t, 0.5 + 0.5 * k, 'lowpass', 900, 90, 0.9 * k, 0.7, true); tone(o, t + 0.02, 0.5, 'sine', 62, 27, 0.9 * k, true); noise(o, t + 0.05, 1.1, 'bandpass', 420, 180, 0.35 * k, 0.6);
  },
  tinkle(pos) { if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.2, 4); tone(o, t, 0.08, 'triangle', 3000 + Math.random() * 3000, 2500, 0.025); },
  radio() {
    if (!ok()) return; const t = ctx.currentTime, o = bus(null, 0.0);
    noise(o, t, 0.09, 'bandpass', 2400, 1800, 0.12, 3); tone(o, t + 0.02, 0.06, 'square', 1250, 1250, 0.025); noise(o, t + 0.35, 0.12, 'bandpass', 2000, 1500, 0.08, 3);
  },
  // authentic 1990 police VHF roger-beep + squelch tail for sector/breach confirmation (no arcade gong)
  sectorClear() {
    if (!ok()) return; const t = ctx.currentTime, o = bus(null, 0.0);
    noise(o, t, 0.06, 'bandpass', 2500, 1900, 0.11, 3.2, true);
    tone(o, t + 0.045, 0.075, 'sine', 1320, 1320, 0.055, true);
    tone(o, t + 0.135, 0.095, 'sine', 1580, 1580, 0.055, true);
    noise(o, t + 0.24, 0.09, 'bandpass', 2100, 1400, 0.08, 3.0, true);
  },
  // level Vpád: a fire near by, the engine's two-tone horn and diesel, the jet of water
  crackle(pos, k = 1) { if (!ok() || k < 0.02) return; const t = ctx.currentTime, o = bus(pos, 0.25, 5); noise(o, t, 0.4, 'lowpass', 420, 260, 0.16 * k); for (let i = 0; i < 2; i++) if (Math.random() < 0.6) noise(o, t + Math.random() * 0.25, 0.02, 'highpass', 2600 + Math.random() * 2500, 1800, 0.22 * k, 1.5); },
  fireSiren(pos) { if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.5, 14); tone(o, t, 0.55, 'sawtooth', 435, 435, 0.07); tone(o, t + 0.57, 0.55, 'sawtooth', 580, 580, 0.07); },
  engine(pos) { if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.15, 9); tone(o, t, 1.2, 'sawtooth', 62, 58, 0.12); noise(o, t, 1.2, 'lowpass', 260, 220, 0.16); },
  water(pos) { if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.3, 9); noise(o, t, 0.5, 'bandpass', 1500, 1200, 0.2, 0.5); noise(o, t, 0.5, 'highpass', 4200, 3600, 0.06); },
  hiss(pos, dur) {            // a gas canister emptying itself
    if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.25, 5);
    noise(o, t, 0.2, 'lowpass', 2500, 400, 0.5); noise(o, t, Math.min(1.9, dur), 'highpass', 4200, 2600, 0.2); noise(o, t + 1.2, 1.9, 'highpass', 3600, 2400, 0.07);
  },
  // barricade stress/splintering by damage state: metallic groan while grille holds (>0.5), wood cracks as pile gives way
  barricade(pos, hpFrac = 0.5) {
    if (!ok() || !throttle('barricade', 0.08)) return;
    const t = ctx.currentTime, o = bus(pos, 0.35, 7), dmg = 1 - THREE.MathUtils.clamp(hpFrac, 0, 1);
    if (hpFrac > 0.5) {
      const f = 140 + Math.random() * 60 + dmg * 80;
      tone(o, t + 0.02, 0.38, 'sawtooth', f, f * 1.28, 0.028 + dmg * 0.02);
      noise(o, t + 0.03, 0.14, 'bandpass', 1800, 950, 0.12 + dmg * 0.08, 3.2);
    } else {
      const cracks = 2 + (dmg > 0.75 ? 2 : 1);
      for (let i = 0; i < cracks; i++) {
        const dt = 0.015 + i * (0.045 + Math.random() * 0.035), f = 1200 + Math.random() * 1400;
        noise(o, t + dt, 0.045 + Math.random() * 0.025, 'bandpass', f, f * 0.45, 0.24 + dmg * 0.12, 2.4);
      }
      tone(o, t + 0.02, 0.26, 'triangle', 110 + Math.random() * 40, 58, 0.12 + dmg * 0.08);
    }
  },
  cough(pos) {
    if (!ok() || !throttle('cough', 0.16)) return;
    const t = ctx.currentTime, o = bus(pos, 0.3, 4.5), f = 310 + Math.random() * 280, n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const dt = i * (0.19 + Math.random() * 0.09);
      noise(o, t + dt, 0.11 + Math.random() * 0.05, 'bandpass', f * 2.1, f * 0.9, 0.26 + Math.random() * 0.08, 1.8);
      tone(o, t + dt, 0.08, 'sawtooth', f * 0.42, f * 0.26, 0.042);
    }
    if (Math.random() < 0.45) noise(o, t + n * 0.22 + 0.05, 0.18, 'bandpass', f * 1.3, f * 1.8, 0.08, 2.2);
  },
  // dramatic barricade collapse: deep sub-bass thump, splintering timber, ringing steel, echoing rubble
  breachBoom(pos) {
    if (!ok()) return;
    const t = ctx.currentTime, o = bus(pos, 0.55, 12);
    tone(o, t, 0.55, 'sine', 88, 26, 1.0, true);
    noise(o, t, 0.65, 'lowpass', 2400, 140, 0.95, 0.9, true);
    for (let i = 0; i < 4; i++) {
      const dt = 0.02 + i * 0.065;
      noise(o, t + dt, 0.08, 'bandpass', 1500 + Math.random() * 1400, 500, 0.34, 2.2, true);
      tone(o, t + dt, 0.35, 'triangle', 260 + i * 145, 190 + i * 110, 0.06, true);
    }
  },
  // a bullet into a body: a dull wet slap, no more
  bodyHit(pos) { if (!ok()) return; const t = ctx.currentTime, o = bus(pos, 0.12, 7); noise(o, t, 0.07, 'lowpass', 900, 160, 0.5, 0.9, true); noise(o, t + 0.004, 0.03, 'bandpass', 2100, 900, 0.14, 1.4); tone(o, t, 0.09, 'sine', 120, 62, 0.3); },
  // a man in pain: a voice through the mouth's own resonances (k 1: the cry when he is hit, lower: moaning through clenched teeth); `who` keeps each man's pitch
  pain(pos, k = 0.6, who = 0) {
    if (!ok() || !throttle('pain', 0.25)) return; const t = ctx.currentTime, o = bus(pos, 0.3, 8), cry = k > 0.8, D = cry ? 0.62 + Math.random() * 0.25 : 0.55 + Math.random() * 0.5, f = (cry ? 185 : 112) * (0.86 + 0.28 * ((who * 0.37) % 1));
    const src = ctx.createOscillator(), src2 = ctx.createOscillator(), g = ctx.createGain(), mix = ctx.createGain(), vib = ctx.createOscillator(), vg = ctx.createGain(); src.type = src2.type = 'sawtooth'; src2.detune.value = 14; vib.frequency.value = 6.5 + Math.random() * 3; vg.gain.value = f * (cry ? 0.05 : 0.03); vib.connect(vg);
    for (const s of [src, src2]) { vg.connect(s.frequency); s.frequency.setValueAtTime(f * (cry ? 1.25 : 1), t); s.frequency.linearRampToValueAtTime(f * (cry ? 1.5 : 1.12), t + D * 0.22); s.frequency.exponentialRampToValueAtTime(f * 0.72, t + D); s.connect(mix); }
    const F = cry ? [[760, 7, 1], [1180, 8, 0.55], [2600, 9, 0.2]] : [[430, 6, 1], [900, 8, 0.3], [2300, 9, 0.07]]; for (const [q, Q, v] of F) { const b = ctx.createBiquadFilter(), a = ctx.createGain(); b.type = 'bandpass'; b.frequency.setValueAtTime(q, t); b.frequency.linearRampToValueAtTime(q * 0.82, t + D); b.Q.value = Q; a.gain.value = v; mix.connect(b); b.connect(a); a.connect(g); }
    const v = (cry ? 0.5 : 0.34) * k; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.045); g.gain.setValueAtTime(v, t + D * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + D); g.connect(o);
    for (const s of [src, src2, vib]) { s.start(t); s.stop(t + D + 0.05); } src.onended = () => { try { g.disconnect(); mix.disconnect(); } catch { /* gone */ } };
    noise(o, t, D * 0.8, 'bandpass', cry ? 1500 : 800, 600, 0.05 * k, 1.1);
  },
  // subtle muffled crowd gasp/commotion when a warning shot cracks nearby
  crowdGasp(pos) {
    if (!ok() || !throttle('gasp', 0.45)) return;
    const t = ctx.currentTime, o = bus(pos, 0.35, 8), f = 260 + Math.random() * 150;
    noise(o, t, 0.32, 'bandpass', f * 2.2, f * 1.1, 0.16, 2.4);
    tone(o, t + 0.02, 0.22, 'sawtooth', f, f * 0.78, 0.024);
  },
  whistle(pos) {
    if (!ok() || !throttle('whistle', 0.22)) return;
    const t = ctx.currentTime, o = bus(pos, 0.2, 8);
    noise(o, t, 0.28, 'bandpass', 1650 + Math.random() * 250, 680, 0.14, 3.5);
    tone(o, t, 0.24, 'sine', 920 + Math.random() * 140, 480, 0.025);
  },
  // clay roof tile shattering on concrete paving
  tileConcrete(pos) {
    if (!ok() || !throttle('tileC', 0.05)) return;
    const t = ctx.currentTime, o = bus(pos, 0.28, 7);
    noise(o, t, 0.09, 'highpass', 2600, 1400, 0.42);
    noise(o, t, 0.07, 'lowpass', 1200, 220, 0.28);
    for (let i = 0; i < 3; i++) {
      const f = 1900 + Math.random() * 1700;
      tone(o, t + i * 0.028, 0.09, 'triangle', f, f * 0.85, 0.045);
    }
  },
  // roof tile glancing off SOKOL-5's polycarbonate riot shield: heavy hollow thump + rattle
  tileShield(pos) {
    if (!ok() || !throttle('tileS', 0.05)) return;
    const t = ctx.currentTime, o = bus(pos, 0.22, 8);
    tone(o, t, 0.14, 'sine', 155, 68, 0.55, true);
    noise(o, t, 0.08, 'bandpass', 920, 460, 0.45, 2.2, true);
    tone(o, t + 0.01, 0.16, 'triangle', 540 + Math.random() * 120, 340, 0.09);
  },
  ui() { if (!ok()) return; const t = ctx.currentTime, o = bus(null, 0); tone(o, t, 0.05, 'sine', 880, 1200, 0.05); },
  done() { if (!ok()) return; const t = ctx.currentTime, o = bus(null, 0.2); tone(o, t, 0.18, 'triangle', 660, 660, 0.06); tone(o, t + 0.12, 0.3, 'triangle', 990, 990, 0.06); },
};

/* ───────────── Ambience: a still, foggy morning — low town hum, gusts, the odd drip off the eaves, crows, a distant siren ───────────── */
function loopNoise(type, freq, q, vol) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.loopStart = Math.random();
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(f).connect(g).connect(master); s.start(0, Math.random() * 1.5);
  return { f, g };
}
function startAmbience() {
  // no rain that day: only the low hum of the town through the fog, slowly breathing
  const hum = loopNoise('lowpass', 220, 0.7, 0.028);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.04;
  const lg = ctx.createGain(); lg.gain.value = 0.01; lfo.connect(lg).connect(hum.g.gain); lfo.start();
  // wind gusting round the cell block
  const wind = loopNoise('bandpass', 380, 0.6, 0.022);
  const wl = ctx.createOscillator(); wl.frequency.value = 0.07;
  const wg = ctx.createGain(); wg.gain.value = 180; wl.connect(wg).connect(wind.f.frequency); wl.start();
  // distant muffled crowd murmur & subtle low tension bed (scales with tensionLevel)
  crowdBed = loopNoise('bandpass', 320, 1.4, 0.018);
  const cl = ctx.createOscillator(); cl.frequency.value = 0.11;
  const cg = ctx.createGain(); cg.gain.value = 70; cl.connect(cg).connect(crowdBed.f.frequency); cl.start();
  tensionBed = loopNoise('lowpass', 95, 1.1, 0.008);
  // adaptive dark cinematic drone (detuned D1 + A1 through resonant lowpass, driven by setTension)
  const dFilt = ctx.createBiquadFilter(); dFilt.type = 'lowpass'; dFilt.frequency.value = 140; dFilt.Q.value = 1.4;
  const dGain = ctx.createGain(); dGain.gain.value = 0.015;
  const d1 = ctx.createOscillator(); d1.type = 'sawtooth'; d1.frequency.value = 36.71;
  const d2 = ctx.createOscillator(); d2.type = 'triangle'; d2.frequency.value = 55.15;
  const dLfo = ctx.createOscillator(); dLfo.frequency.value = 0.08;
  const dLfoG = ctx.createGain(); dLfoG.gain.value = 18; dLfo.connect(dLfoG).connect(dFilt.frequency);
  d1.connect(dFilt); d2.connect(dFilt); dFilt.connect(dGain).connect(master);
  d1.start(); d2.start(); dLfo.start();
  droneBed = { f: dFilt, g: dGain };
  // quiet spatial diesel idle (audible only within ~18 m of OT-64 / water cannon truck, 0 gain beyond)
  const eFilt = ctx.createBiquadFilter(); eFilt.type = 'lowpass'; eFilt.frequency.value = 95; eFilt.Q.value = 1.6;
  const eGain = ctx.createGain(); eGain.gain.value = 0;
  const eOsc1 = ctx.createOscillator(); eOsc1.type = 'sawtooth'; eOsc1.frequency.value = 28.5;
  const eOsc2 = ctx.createOscillator(); eOsc2.type = 'triangle'; eOsc2.frequency.value = 57.0;
  const eChug = ctx.createOscillator(); eChug.frequency.value = 7.2;
  const eChugG = ctx.createGain(); eChugG.gain.value = 14; eChug.connect(eChugG).connect(eFilt.frequency);
  eOsc1.connect(eFilt); eOsc2.connect(eFilt); eFilt.connect(eGain).connect(master);
  eOsc1.start(); eOsc2.start(); eChug.start();
  engineBed = { f: eFilt, g: eGain };
  setTension(tensionLevel);
  // muffled rhythmic sub-pulse at high escalation (tension > 0.48)
  const pulse = () => {
    const tNow = tensionLevel;
    if (ok() && tNow > 0.48 && activeVoices < 22) {
      const t = ctx.currentTime, k = (tNow - 0.48) / 0.52;
      activeVoices++;
      let freed = false, o = null, g = null;
      const release = () => { if (freed) return; freed = true; activeVoices = Math.max(0, activeVoices - 1); try { o?.disconnect(); g?.disconnect(); } catch {} };
      try {
        o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(58 + k * 8, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.22);
        g = ctx.createGain();
        g.gain.setValueAtTime(0.0008, t); g.gain.linearRampToValueAtTime(0.025 + k * 0.045, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.28);
        o.connect(g).connect(master); o.onended = release; o.start(t); o.stop(t + 0.32);
      } catch { release(); }
    }
    const ms = Math.round(960 - THREE.MathUtils.clamp((tNow - 0.48) / 0.52, 0, 1) * 380);
    setTimeout(pulse, ms);
  };
  setTimeout(pulse, 1200);
  // occasional distant muffled shouts or metallic banging on cell bars
  const riotCall = () => {
    if (ok() && activeVoices < 18) {
      const t = ctx.currentTime, side = (Math.random() - 0.5) * 70, dist = 18 + Math.random() * 30;
      const o = bus(new THREE.Vector3(side, 6 + Math.random() * 6, -dist), 0.65, 18);
      if (Math.random() < 0.5) {
        // metallic banging on bars inside a wing
        const beats = 2 + Math.floor(Math.random() * 3), baseF = 340 + Math.random() * 180;
        for (let i = 0; i < beats; i++) {
          const t0 = t + i * (0.22 + Math.random() * 0.08);
          tone(o, t0, 0.22, 'triangle', baseF, baseF * 0.96, 0.04 + tensionLevel * 0.03);
          noise(o, t0, 0.05, 'bandpass', 1800, 1200, 0.05 + tensionLevel * 0.04, 2.5);
        }
      } else {
        // distant muffled shout echoing off the courtyard walls
        const f = 220 + Math.random() * 160;
        noise(o, t, 0.55 + Math.random() * 0.35, 'bandpass', f * 2.1, f * 1.4, 0.07 + tensionLevel * 0.05, 3.2);
        tone(o, t, 0.45, 'sawtooth', f, f * 0.86, 0.016 + tensionLevel * 0.014);
      }
    }
    setTimeout(riotCall, 7000 + Math.random() * 11000);
  };
  setTimeout(riotCall, 4500);
  // distant patrol helicopter passing high over the fortress (temporary nodes, cleaned up after pass)
  const heli = () => {
    if (ok() && activeVoices < 20) {
      const t = ctx.currentTime, dur = 14, dir = Math.random() < 0.5 ? 1 : -1;
      activeVoices++;
      let freed = false, src = null, lp = null, chop = null, rotor = null, rAmp = null, env = null, pan = null;
      const release = () => {
        if (freed) return;
        freed = true; activeVoices = Math.max(0, activeVoices - 1);
        try { src?.disconnect(); lp?.disconnect(); chop?.disconnect(); rotor?.disconnect(); rAmp?.disconnect(); env?.disconnect(); pan?.disconnect(); } catch {}
      };
      try {
        src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
        lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(140, t); lp.frequency.linearRampToValueAtTime(260, t + dur * 0.5); lp.frequency.linearRampToValueAtTime(120, t + dur);
        chop = ctx.createGain(); chop.gain.value = 0.5;
        rotor = ctx.createOscillator(); rotor.frequency.setValueAtTime(11.5, t); rotor.frequency.linearRampToValueAtTime(10.2, t + dur);
        rAmp = ctx.createGain(); rAmp.gain.value = 0.45;
        rotor.connect(rAmp).connect(chop.gain);
        env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.055, t + dur * 0.45); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        if (pan) { pan.pan.setValueAtTime(-0.75 * dir, t); pan.pan.linearRampToValueAtTime(0.75 * dir, t + dur); src.connect(lp).connect(chop).connect(env).connect(pan).connect(master); }
        else src.connect(lp).connect(chop).connect(env).connect(master);
        src.onended = release;
        src.start(t); rotor.start(t); src.stop(t + dur + 0.2); rotor.stop(t + dur + 0.2);
      } catch { release(); }
    }
    setTimeout(heli, 55000 + Math.random() * 45000);
  };
  setTimeout(heli, 26000);
  // condensed fog dripping off eaves and broken downpipes into the puddles, now and then
  const drip = () => {
    if (ok()) {
      const t = ctx.currentTime;
      const pos = listener.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 24, 0, (Math.random() - 0.5) * 24));
      const o = bus(pos, 0.18, 3), f = 900 + Math.random() * 1400;
      tone(o, t, 0.06, 'sine', f, f * 1.9, 0.05);
      noise(o, t, 0.03, 'bandpass', 3000, 2000, 0.04, 2);
    }
    setTimeout(drip, 900 + Math.random() * 3500);
  };
  setTimeout(drip, 600);
  // crows on the roofs
  const crow = () => {
    if (ok()) {
      const t = ctx.currentTime;
      const o = bus(new THREE.Vector3((Math.random() - 0.5) * 80, 16, (Math.random() - 0.5) * 80), 0.5, 14);
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const t0 = t + i * (0.42 + Math.random() * 0.15), f = 520 + Math.random() * 120;
        tone(o, t0, 0.3, 'sawtooth', f, f * 0.72, 0.035);
        noise(o, t0, 0.28, 'bandpass', 1300, 900, 0.07, 3);
      }
    }
    setTimeout(crow, 9000 + Math.random() * 20000);
  };
  setTimeout(crow, 5000);
  // a siren wailing somewhere out in the town
  const siren = () => {
    if (ok() && activeVoices < 22) {
      const t = ctx.currentTime, o = bus(new THREE.Vector3(260, 5, -180), 0.7, 40);
      activeVoices++;
      let freed = false, osc = null, g = null, lp = null;
      const release = () => { if (freed) return; freed = true; activeVoices = Math.max(0, activeVoices - 1); try { osc?.disconnect(); lp?.disconnect(); g?.disconnect(); } catch {} };
      try {
        osc = ctx.createOscillator(); osc.type = 'triangle';
        g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 2); g.gain.setValueAtTime(0.06, t + 9); g.gain.exponentialRampToValueAtTime(0.0001, t + 13);
        for (let k = 0; k < 6; k++) { osc.frequency.setValueAtTime(560, t + k * 2.2); osc.frequency.linearRampToValueAtTime(860, t + k * 2.2 + 1.1); osc.frequency.linearRampToValueAtTime(560, t + k * 2.2 + 2.2); }
        lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
        osc.connect(lp).connect(g).connect(o); osc.onended = release; osc.start(t); osc.stop(t + 13.5);
      } catch { release(); }
    }
    setTimeout(siren, 45000 + Math.random() * 60000);
  };
  setTimeout(siren, 20000);
  // distant muffled prison PA / megaphone murmur echoing across the courtyard
  const pa = () => {
    if (ok() && activeVoices < 18) {
      const t = ctx.currentTime, o = bus(new THREE.Vector3(-35 + Math.random() * 70, 14, -45), 0.72, 26);
      tone(o, t, 0.08, 'sine', 1650, 1620, 0.012);     // faint PA carrier click
      const syl = 3 + Math.floor(Math.random() * 3);
      let cur = t + 0.16;
      for (let i = 0; i < syl; i++) {
        const dur = 0.22 + Math.random() * 0.22, f = 1050 + Math.random() * 380;
        noise(o, cur, dur, 'bandpass', f, f * (0.85 + Math.random() * 0.25), 0.065, 4.5);
        tone(o, cur, dur * 0.9, 'sawtooth', 165 + Math.random() * 55, 145 + Math.random() * 45, 0.01);
        cur += dur + 0.08 + Math.random() * 0.12;
      }
    }
    setTimeout(pa, 45000 + Math.random() * 38000);
  };
  setTimeout(pa, 34000);
}
