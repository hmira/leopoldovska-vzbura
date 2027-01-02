// Kanál K-7 — all sound is synthesised: closed-circuit breathing, drips, water, steps, metal. The world goes through
// a low-pass ("muffle") once the mask is on; breath is dry, right in your ears.
/* ───────────── Audio ───────────── */
export let ac = null; let master, env, dry, verb, muffle, echoIn, noiseBuf, baseVol = 0.85, duckScale = 1;
export const sfx = {};   // filled by initAudio; silent until then
for (const n of ['crawl', 'rumble', 'rockFall', 'squeakRat', 'breathIn', 'breathOut', 'gasp', 'cough', 'o2', 'wheel', 'hoseDrop', 'shot', 'boom', 'inhale', 'exhale', 'step', 'drip', 'clank', 'thump', 'creak', 'snip', 'grind', 'splash', 'rung', 'squeak', 'rustle', 'rat', 'radio', 'strain', 'freshAir', 'riotMuffle', 'spark', 'visorDrop', 'heartbeat', 'o2Warn', 'checkpoint', 'darkSplash', 'valve', 'torchSwitch', 'don', 'gateKick', 'gateCreak', 'cutStrain', 'chainCut', 'mudPull', 'mudFree', 'rungLoose']) sfx[n] = () => false;
export function initAudio() {
  if (ac) return;
  ac = new (window.AudioContext || window.webkitAudioContext)();
  master = ac.createGain(); master.gain.value = muted ? 0 : baseVol * duckScale;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp).connect(ac.destination);
  dry = ac.createGain(); dry.connect(master);                         // inside the mask: breath
  muffle = ac.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 16000; muffle.connect(master);
  env = ac.createGain(); env.connect(muffle);                          // the world, heard through the rubber
  verb = ac.createConvolver();
  const len = ac.sampleRate * 3.2, ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / len, 3.2) * (k < 400 ? k / 400 : 1); }
  verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = 0.55; verb.connect(vg).connect(muffle);
  // betónová tunelová ozvena (1 pevný delay+feedback reťazec = 0 alokácií pri prehrávaní)
  echoIn = ac.createGain(); echoIn.gain.value = 0.55;
  const echoDelay = ac.createDelay(0.6); echoDelay.delayTime.value = 0.215;
  const echoLP = ac.createBiquadFilter(); echoLP.type = 'lowpass'; echoLP.frequency.value = 1150;
  const echoFb = ac.createGain(); echoFb.gain.value = 0.34;
  const echoOut = ac.createGain(); echoOut.gain.value = 0.42;
  echoIn.connect(echoDelay).connect(echoLP);
  echoLP.connect(echoFb).connect(echoDelay);
  echoLP.connect(echoOut).connect(muffle);
  echoLP.connect(vg);
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const nd = noiseBuf.getChannelData(0); let last = 0;
  for (let k = 0; k < nd.length; k++) nd[k] = Math.random() * 2 - 1;
  const brown = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate), bd = brown.getChannelData(0);
  for (let k = 0; k < bd.length; k++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[k] = last * 3.5; }
  // beds: flowing water, a low rumble (traffic, boilers), wind for the yard
  const loop = (buf, type, f, q, gain, dest) => {
    const s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ac.createGain(); g.gain.value = gain; s.connect(fl).connect(g).connect(dest); s.start();
    return g;
  };
  beds.waterPan = ac.createStereoPanner(); beds.waterPan.connect(env);
  beds.water = loop(brown, 'lowpass', 700, 0.5, 0, beds.waterPan);
  beds.trickle = loop(noiseBuf, 'bandpass', 2600, 1.2, 0, beds.waterPan);
  beds.rumble = loop(brown, 'lowpass', 90, 0.7, 0, env);
  beds.wind = loop(brown, 'lowpass', 380, 0.4, 0.5, env);
  beds.hissPan = ac.createStereoPanner(); beds.hissPan.connect(env); { const hv = ac.createGain(); hv.gain.value = 0.35; beds.hissPan.connect(hv).connect(verb); }
  beds.hiss = loop(noiseBuf, 'highpass', 2400, 0.8, 0, beds.hissPan);
  // tichý 100 Hz brum poruchovej žiarovky
  beds.buzzPan = ac.createStereoPanner(); beds.buzzPan.connect(env);
  beds.buzz = ac.createGain(); beds.buzz.gain.value = 0; beds.buzz.connect(beds.buzzPan);
  {
    const bo = ac.createOscillator(), bf = ac.createBiquadFilter();
    bo.type = 'sawtooth'; bo.frequency.value = 100;
    bf.type = 'bandpass'; bf.frequency.value = 260; bf.Q.value = 2.4;
    bo.connect(bf).connect(beds.buzz); bo.start();
  }
  // periodický prúd horúcej pary z bočného ventilu
  beds.steamPan = ac.createStereoPanner(); beds.steamPan.connect(env);
  { const sv = ac.createGain(); sv.gain.value = 0.45; beds.steamPan.connect(sv).connect(verb); }
  beds.steam = loop(noiseBuf, 'bandpass', 1750, 0.75, 0, beds.steamPan);
  // subtílny temný podzemný ambientný dron (46 Hz + 69 Hz kvinta cez low-pass, rešpektuje mute M)
  beds.droneFilter = ac.createBiquadFilter(); beds.droneFilter.type = 'lowpass'; beds.droneFilter.frequency.value = 150; beds.droneFilter.Q.value = 0.9;
  beds.drone = ac.createGain(); beds.drone.gain.value = 0;
  beds.droneFilter.connect(beds.drone).connect(env);
  {
    const d1 = ac.createOscillator(), d2 = ac.createOscillator();
    d1.type = 'sine'; d1.frequency.value = 46;
    d2.type = 'triangle'; d2.frequency.value = 69.4;
    const g2 = ac.createGain(); g2.gain.value = 0.42;
    d1.connect(beds.droneFilter); d2.connect(g2).connect(beds.droneFilter);
    d1.start(); d2.start();
  }
  const tv = ac.createGain(); tv.connect(verb); beds.waterPan.connect(tv); tv.gain.value = 0.42;
  const syn = makeSfx(); Object.assign(sfx, syn, recorded(syn));
  decodeVoices(); decodeBank();
}
const beds = {};
function noise(dur, dest, { type = 'bandpass', f = 1000, q = 1, gain = 0.5, a = 0.005, d = dur, pan = 0, send = 0, echo = 0, f1 } = {}) {
  const t = ac.currentTime;
  const s = ac.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
  if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + a); g.gain.exponentialRampToValueAtTime(0.0008, t + a + d);
  const p = ac.createStereoPanner(); p.pan.value = pan;
  s.connect(fl).connect(g).connect(p).connect(dest);
  if (send) { const sg = ac.createGain(); sg.gain.value = send; p.connect(sg).connect(verb); }
  if (echo && echoIn) { const eg = ac.createGain(); eg.gain.value = echo; p.connect(eg).connect(echoIn); }
  s.start(t, Math.random()); s.stop(t + a + d + 0.05);
  return g;
}
export function tone(freqs, dur, gain, { pan = 0, send = 0.6, type = 'sine', bend = 1 } = {}) {
  const t = ac.currentTime;
  const p = ac.createStereoPanner(); p.pan.value = pan; p.connect(env);
  if (send) { const sg = ac.createGain(); sg.gain.value = send; p.connect(sg).connect(verb); }
  freqs.forEach((f, k) => {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (bend !== 1) o.frequency.exponentialRampToValueAtTime(f * bend, t + dur);
    const g = ac.createGain(); const gg = gain / (1 + k * 0.6);
    g.gain.setValueAtTime(gg, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur * (1 - k * 0.12));
    o.connect(g).connect(p); o.start(t); o.stop(t + dur);
  });
}
function voice(f0, f1, dur, gain) {       // a glottal burst through two formants
  const t = ac.currentTime, o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  for (const f of [620, 1150]) { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 5; o.connect(b).connect(g); }
  g.connect(dry); o.start(t); o.stop(t + dur + 0.02);
}
// the hoses blowing: level 0..1 and where they are
export function setHiss(level, pan) {
  if (!ac) return;
  beds.hiss.gain.setTargetAtTime(0.3 * level, ac.currentTime, 0.15); beds.hissPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), ac.currentTime, 0.1);
}
export function setWaterSpace(pan, prox = 0.5) {
  if (!ac || !beds.waterPan) return;
  const t = ac.currentTime;
  beds.waterPan.pan.setTargetAtTime(Math.max(-0.7, Math.min(0.7, pan)), t, 0.18);
  const p = Math.max(0, Math.min(1, prox));
  if (isUnder) {
    beds.water.gain.setTargetAtTime(0.16 + 0.18 * p, t, 0.25);
    beds.trickle.gain.setTargetAtTime(0.018 + 0.026 * p, t, 0.25);
  }
}
export function setLampBuzz(level, pan = 0) {
  if (!ac || !beds.buzz) return;
  const t = ac.currentTime;
  beds.buzz.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.045, t, 0.08);
  beds.buzzPan.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, pan)), t, 0.08);
}
export function setSteamJet(level, pan = 0) {
  if (!ac || !beds.steam) return;
  const t = ac.currentTime;
  beds.steam.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.42, t, 0.12);
  beds.steamPan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, pan)), t, 0.1);
}
export function setTensionDrone(level) {
  if (!ac || !beds.drone) return;
  const t = ac.currentTime, lv = Math.max(0, Math.min(1, level));
  beds.drone.gain.setTargetAtTime(isUnder ? lv * 0.085 : 0, t, 0.6);
  beds.droneFilter.frequency.setTargetAtTime(135 + lv * 195, t, 0.6);
}
export function setShaftDraft(level) {
  // využíva existujúci beds.wind bez nových hlasov — jemný prievan z výstupnej šachty ku kotolni
  if (!ac || !beds.wind || !isUnder) return;
  beds.wind.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.28, ac.currentTime, 0.35);
}
export function duck(v, tc = 0.4) { duckScale = Math.max(0, Math.min(1, v / 0.9)); if (ac) master.gain.setTargetAtTime(muted ? 0 : baseVol * duckScale, ac.currentTime, tc); }
export function pauseAudio(on) {
  if (!ac) return;
  const t = ac.currentTime;
  if (on) {
    duck(0.14, 0.14);
    if (beds.buzz) beds.buzz.gain.setTargetAtTime(0, t, 0.1);
    if (beds.steam) beds.steam.gain.setTargetAtTime(0, t, 0.1);
    if (beds.hiss) beds.hiss.gain.setTargetAtTime(0, t, 0.1);
  } else {
    duck(0.9, 0.22);
  }
}
export function setMasterVolume(v) {
  baseVol = Math.max(0, Math.min(1, Number.isFinite(+v) ? +v : 0.85));
  if (ac && !muted) master.gain.setTargetAtTime(baseVol * duckScale, ac.currentTime, 0.05);
}
let stepSide = 1;
function makeSfx() {
  return {
    // lícnica a filter masky M10M: tlmený gumovo-filtrový nádych a mäkký výdych cez ventil s jemnou variáciou
    inhale(dur, depth) {
      const jit = 0.94 + Math.random() * 0.12;
      noise(0.022, dry, { type: 'bandpass', f: 980 * jit, q: 1.8, gain: 0.14 * depth, a: 0.004, d: 0.022 });
      noise(dur, dry, { type: 'bandpass', f: 390 * jit, f1: 580 * jit, q: 1.6, gain: 0.56 * depth, a: dur * 0.44, d: dur * 0.56 });
      noise(dur * 0.9, dry, { type: 'bandpass', f: 1120 * jit, f1: 1460 * jit, q: 1.3, gain: 0.08 * depth, a: dur * 0.48, d: dur * 0.48 });
    },
    exhale(dur, depth) {
      const jit = 0.94 + Math.random() * 0.12;
      noise(0.028, dry, { type: 'bandpass', f: 740 * jit, q: 1.7, gain: 0.18 * depth, a: 0.004, d: 0.028 });
      noise(dur, dry, { type: 'bandpass', f: 440 * jit, f1: 230 * jit, q: 1.4, gain: 0.72 * depth, a: dur * 0.16, d: dur * 0.84 });
      noise(dur * 0.8, dry, { type: 'bandpass', f: 860 * jit, f1: 520 * jit, q: 1.1, gain: 0.055 * depth, a: dur * 0.25, d: dur * 0.55 });
    },
    // bare breath, mouth open
    breathIn(dur, depth) { noise(dur, dry, { type: 'bandpass', f: 1500, f1: 2300, q: 0.9, gain: 0.07 * depth, a: dur * 0.5, d: dur * 0.5 }); },
    breathOut(dur, depth) { noise(dur, dry, { type: 'bandpass', f: 900, f1: 600, q: 0.8, gain: 0.1 * depth, a: dur * 0.2, d: dur * 0.8 }); },
    gasp() { noise(0.35, dry, { type: 'bandpass', f: 1200, f1: 2600, q: 1.2, gain: 0.4, a: 0.12, d: 0.22 }); },
    cough() {
      const n = 2 + (Math.random() * 3 | 0);
      for (let k = 0; k < n; k++) setTimeout(() => {
        if (!ac) return;
        noise(0.17, dry, { type: 'bandpass', f: 900 + Math.random() * 300, f1: 420, q: 1.1, gain: 1.1, a: 0.006, d: 0.16, send: 0.25 });
        voice(150 + Math.random() * 30, 85, 0.14, 0.3);
      }, k * 260 + Math.random() * 60);
      setTimeout(() => ac && noise(0.5, dry, { type: 'bandpass', f: 1300, f1: 2400, q: 1.4, gain: 0.28, a: 0.25, d: 0.25 }), n * 270 + 80);
    },
    o2() { noise(0.9, dry, { type: 'highpass', f: 3800, gain: 0.2, a: 0.02, d: 0.85 }); tone([740, 1480], 0.12, 0.05, { send: 0 }); },
    wheel() { for (let k = 0; k < 3; k++) setTimeout(() => ac && noise(0.06, env, { type: 'bandpass', f: 2300, q: 6, gain: 0.22, a: 0.01, d: 0.06 }), k * 70); },
    hoseDrop(pan) { noise(0.5, env, { type: 'bandpass', f: 480, f1: 900, q: 1.2, gain: 0.35, a: 0.1, d: 0.4, pan, send: 0.8 }); noise(0.07, env, { type: 'lowpass', f: 320, gain: 0.4, a: 0.004, d: 0.08, pan, send: 0.7 }); },
    shot() {
      noise(0.5, env, { type: 'lowpass', f: 5200, f1: 300, q: 0.4, gain: 2.2, a: 0.001, d: 0.32, send: 2.2, echo: 0.95 });
      noise(0.03, dry, { type: 'highpass', f: 1800, gain: 0.9, a: 0.0005, d: 0.04 }); tone([118], 0.22, 0.9, { bend: 0.4, send: 0.8 });
    },
    boom() {
      noise(2.6, dry, { type: 'lowpass', f: 2600, f1: 60, q: 0.5, gain: 3, a: 0.004, d: 2.4, send: 2 }); tone([58, 41], 1.8, 1.2, { bend: 0.5, send: 1 });
      setTimeout(() => ac && tone([3150], 3.5, 0.06, { send: 0 }), 350);
    },
    step(water, run, g = 1, pan0 = null, depth = 0) {
      const pan = pan0 ?? ((stepSide = -stepSide) * 0.14 + (Math.random() - 0.5) * 0.06);
      if (water) {
        const dp = 1 + Math.max(0, Math.min(1, depth)) * 0.75;
        noise(0.38 * dp, env, { type: 'bandpass', f: (1050 - depth * 280) + Math.random() * 250, f1: 620, q: 0.65, gain: (run ? 0.58 : 0.34) * g * dp, a: 0.008, d: 0.34 * dp, pan, send: 0.58 });
        noise(0.14 * dp, env, { type: 'lowpass', f: 240, gain: 0.46 * g * dp, a: 0.004, d: 0.12 * dp, pan });
        setTimeout(() => ac && noise(0.28 * dp, env, { type: 'bandpass', f: 2250 + Math.random() * 500, q: 1.4, gain: (run ? 0.14 : 0.09) * g * dp, a: 0.02, d: 0.24 * dp, pan: -pan * 0.7, send: 0.48 }), 110);
      } else {
        noise(0.085, env, { type: 'bandpass', f: 560 + Math.random() * 140, q: 0.85, gain: (run ? 0.48 : 0.32) * g, a: 0.002, d: 0.075, pan, send: 0.48 });
        noise(0.05, env, { type: 'highpass', f: 2400, gain: 0.07 * g, a: 0.001, d: 0.04, pan, send: 0.34 });
        noise(0.06, env, { type: 'lowpass', f: 180, gain: (run ? 0.28 : 0.16) * g, a: 0.002, d: 0.055, pan, send: 0.25 });
      }
    },
    // dragging yourself over wet concrete: cloth on the floor, a boot toe, the harness knocking against the rubble
    crawl(g = 1) {
      noise(0.42, env, { type: 'bandpass', f: 520, f1: 260, q: 0.9, gain: 0.5 * g, a: 0.04, d: 0.36, send: 0.35 });
      noise(0.2, env, { type: 'highpass', f: 2800, gain: 0.07 * g, a: 0.02, d: 0.18 });
      setTimeout(() => ac && noise(0.1, env, { type: 'lowpass', f: 380, gain: 0.35 * g, a: 0.004, d: 0.09, send: 0.4 }), 140);
      if (Math.random() < 0.35) setTimeout(() => ac && tone([1200 + Math.random() * 600], 0.06, 0.05, { send: 0.5, type: 'triangle' }), 220);
      noise(0.5, env, { type: 'bandpass', f: 900, q: 1.5, gain: 0.12 * g, a: 0.08, d: 0.4, send: 0.5 });
    },
    // a roof settling: a long, low groan, then grit pattering down
    rumble() {
      noise(2.8, dry, { type: 'lowpass', f: 220, f1: 50, q: 0.8, gain: 1.6, a: 0.25, d: 2.4, send: 1.6 });
      tone([46, 61], 2.2, 0.55, { bend: 0.7, send: 0.9 });
      for (let k = 0; k < 14; k++) setTimeout(() => ac && noise(0.05, env, { type: 'highpass', f: 1500 + Math.random() * 3000, gain: 0.14 * (1 - k / 18), a: 0.001, d: 0.05, pan: (Math.random() - 0.5) * 1.4, send: 0.6 }), 500 + k * 140 + Math.random() * 120);
    },
    rockFall(g = 1, pan = 0) { noise(0.12, env, { type: 'lowpass', f: 520, gain: 0.9 * g, a: 0.002, d: 0.11, pan, send: 0.7 }); tone([88], 0.3, 0.5 * g, { bend: 0.55, pan, send: 0.8 }); setTimeout(() => ac && noise(0.08, env, { type: 'highpass', f: 2000, gain: 0.3 * g, a: 0.001, d: 0.07, pan, send: 0.5 }), 90); },
    squeakRat(pan = 0) { tone([4200, 5200], 0.09, 0.06, { pan, send: 1, type: 'triangle', bend: 0.7 }); setTimeout(() => ac && tone([4600], 0.07, 0.04, { pan, send: 1, type: 'triangle', bend: 0.8 }), 110); },
    drip(pan, dist) {
      const f = 820 + Math.random() * 1450, g = 0.26 / (1 + dist * 0.24);
      tone([f], 0.075, g, { pan, send: 1.25, bend: 1.42 });
      if (Math.random() < 0.45) setTimeout(() => ac && tone([f * 1.28], 0.055, g * 0.42, { pan, send: 1.2, bend: 1.32 }), 85 + Math.random() * 75);
    },
    clank(g = 0.35, pan = 0, base = 1) { tone([180 * base, 437 * base, 811 * base, 1370 * base, 2210 * base], 1.4, g, { pan, send: 1 }); noise(0.05, env, { type: 'highpass', f: 1500, gain: g * 0.8, a: 0.001, d: 0.05, send: 0.5, echo: g > 0.4 ? 0.55 : 0 }); },
    thump(g = 0.6) { tone([70], 0.25, g, { bend: 0.5, send: 0.6 }); noise(0.1, env, { type: 'lowpass', f: 300, gain: g * 0.6, a: 0.002, d: 0.1, send: 0.5 }); },
    creak(dur = 1.2, f = 140) {
      const t = ac.currentTime;
      const o = ac.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      for (let k = 1; k <= 8; k++) o.frequency.linearRampToValueAtTime(f * (0.7 + Math.random() * 0.8), t + dur * k / 8);
      const fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 900; fl.Q.value = 6;
      const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.1); g.gain.linearRampToValueAtTime(0.12, t + dur * 0.8); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(fl).connect(g); g.connect(env); const sg = ac.createGain(); sg.gain.value = 0.7; g.connect(sg).connect(verb);
      o.start(t); o.stop(t + dur);
    },
    snip() { noise(0.04, env, { type: 'highpass', f: 3000, gain: 0.5, a: 0.001, d: 0.04, send: 0.4 }); tone([2400, 3700], 0.25, 0.12, { send: 0.8 }); },
    grind() { noise(0.6, env, { type: 'bandpass', f: 350, f1: 220, q: 1.5, gain: 0.35, a: 0.05, d: 0.5, send: 0.6 }); noise(0.5, env, { type: 'lowpass', f: 600, gain: 0.25, a: 0.1, d: 0.4 }); },
    splash() { noise(1.2, env, { type: 'bandpass', f: 900, f1: 400, q: 0.5, gain: 0.7, a: 0.01, d: 1.1, send: 0.85, echo: 0.75 }); noise(0.3, env, { type: 'lowpass', f: 200, gain: 0.7, a: 0.005, d: 0.3, echo: 0.65 }); },
    rung(hand = false, pan = 0) {
      if (hand) {
        tone([780 + Math.random() * 140, 1720 + Math.random() * 220], 0.28, 0.075, { pan, send: 0.75 });
        noise(0.035, env, { type: 'bandpass', f: 1450, q: 1.6, gain: 0.08, a: 0.002, d: 0.03, pan, send: 0.4 });
      } else {
        tone([490 + Math.random() * 60, 1260 + Math.random() * 110, 2240], 0.52, 0.14, { pan, send: 0.95 });
        noise(0.035, env, { type: 'highpass', f: 1750, gain: 0.14, a: 0.001, d: 0.032, pan, send: 0.55 });
      }
    },
    squeak() { const t = ac.currentTime; const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(900, t); o.frequency.linearRampToValueAtTime(1400, t + 0.18); o.frequency.linearRampToValueAtTime(700, t + 0.32); const g = ac.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35); o.connect(g).connect(env); o.start(t); o.stop(t + 0.36); noise(0.4, env, { type: 'bandpass', f: 1800, q: 2, gain: 0.12, a: 0.05, d: 0.35 }); },
    rustle() { noise(0.5, env, { type: 'bandpass', f: 2200, q: 0.8, gain: 0.15, a: 0.05, d: 0.45 }); },
    rat(pan) { for (let k = 0; k < 3; k++) setTimeout(() => ac && tone([3200 + Math.random() * 900], 0.07, 0.05, { pan, send: 1, type: 'triangle', bend: 1.2 }), k * 110 + Math.random() * 40); },
    radio(local = false, depth = 0) {
      // krátky VHF squelch klik v slúchadle + pod hrubým múrom (depth > 0.2) jemné zašumenie signálu cez bandpass
      const d = Math.max(0, Math.min(1, depth));
      noise(0.065, dry, { type: 'bandpass', f: local ? 1900 : 2450, q: 2.8, gain: local ? 0.08 : 0.14, a: 0.002, d: 0.06 });
      if (!local) {
        const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(1420, t); o.frequency.setValueAtTime(1180, t + 0.025);
        g.gain.setValueAtTime(0.024, t); g.gain.exponentialRampToValueAtTime(0.0006, t + 0.055);
        o.connect(g).connect(dry); o.start(t); o.stop(t + 0.06);
        if (d > 0.2) {
          noise(0.42 + d * 0.22, dry, { type: 'bandpass', f: 1950 + Math.random() * 350, f1: 1650, q: 3.4, gain: 0.048 * d, a: 0.03, d: 0.38 + d * 0.2 });
          setTimeout(() => ac && noise(0.05, dry, { type: 'bandpass', f: 2600, q: 3.2, gain: 0.065 * d, a: 0.002, d: 0.045 }), 220 + Math.random() * 160);
        }
      }
    },
    strain(masked = false) {
      voice(118 + Math.random() * 20, 82, 0.22, masked ? 0.18 : 0.12);
      noise(0.28, dry, { type: 'bandpass', f: masked ? 560 : 840, f1: 360, q: 1.5, gain: masked ? 0.45 : 0.22, a: 0.03, d: 0.24 });
    },
    freshAir() {
      noise(1.1, dry, { type: 'bandpass', f: 1200, f1: 2100, q: 0.7, gain: 0.16, a: 0.45, d: 0.65 });
      setTimeout(() => ac && noise(1.4, dry, { type: 'bandpass', f: 850, f1: 480, q: 0.6, gain: 0.18, a: 0.2, d: 1.2 }), 1150);
    },
    // tlmený ruch vzbury zhora nad stropom kanála (siréna, buchot, dunenie)
    riotMuffle(kind = 'bang', intensity = 0.5, pan = 0) {
      const t = ac.currentTime, lv = Math.max(0.08, Math.min(1.2, intensity));
      const p = ac.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 230 + lv * 220; lp.Q.value = 0.7;
      p.connect(lp).connect(env);
      const sg = ac.createGain(); sg.gain.value = 0.85; lp.connect(sg).connect(verb);
      if (kind === 'siren') {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(340, t);
        o.frequency.linearRampToValueAtTime(480, t + 1.2);
        o.frequency.linearRampToValueAtTime(320, t + 2.5);
        o.frequency.linearRampToValueAtTime(460, t + 3.6);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.065 * lv, t + 0.5);
        g.gain.setValueAtTime(0.055 * lv, t + 2.8); g.gain.exponentialRampToValueAtTime(0.0005, t + 4.1);
        o.connect(g).connect(p); o.start(t); o.stop(t + 4.2);
      } else if (kind === 'boom') {
        noise(1.1, p, { type: 'lowpass', f: 160 + lv * 90, f1: 55, q: 0.8, gain: 0.48 * lv, a: 0.02, d: 1.05, pan: 0, send: 0 });
        tone([54, 72], 0.9, 0.16 * lv, { pan, send: 0.85, bend: 0.65 });
      } else {
        const n = 2 + (Math.random() * 3 | 0);
        for (let k = 0; k < n; k++) {
          setTimeout(() => ac && noise(0.22, p, { type: 'bandpass', f: 180 + Math.random() * 140, q: 1.1, gain: (0.28 + Math.random() * 0.15) * lv, a: 0.008, d: 0.2, pan: 0, send: 0 }), k * (240 + Math.random() * 180));
        }
      }
    },
    spark(pan = 0, dist = 4) {
      const g = 0.22 / (1 + dist * 0.22);
      noise(0.055, env, { type: 'bandpass', f: 3400 + Math.random() * 1600, q: 1.8, gain: g, a: 0.001, d: 0.05, pan, send: 0.7 });
      tone([1950 + Math.random() * 900], 0.04, g * 0.22, { pan, send: 0.5, type: 'sawtooth', bend: 0.6 });
    },
    visorDrop(pan = 0) {
      noise(0.03, dry, { type: 'bandpass', f: 1600 + Math.random() * 600, q: 2.2, gain: 0.09, a: 0.001, d: 0.028, pan });
      tone([680 + Math.random() * 220], 0.045, 0.035, { pan, send: 0, bend: 1.3 });
    },
    heartbeat(intensity = 0.5) {
      const lv = Math.max(0.05, Math.min(1, intensity)) * 0.28;
      const beat = (delay, f0, g) => setTimeout(() => {
        if (!ac) return;
        const t = ac.currentTime, o = ac.createOscillator(), gn = ac.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.13);
        gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(g, t + 0.015); gn.gain.exponentialRampToValueAtTime(0.0008, t + 0.15);
        o.connect(gn).connect(dry); o.start(t); o.stop(t + 0.16);
      }, delay);
      beat(0, 68, lv);
      beat(175, 56, lv * 0.72);
    },
    o2Warn() {
      const t = ac.currentTime;
      for (const off of [0, 0.16]) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(2150, t + off);
        g.gain.setValueAtTime(0, t + off); g.gain.linearRampToValueAtTime(0.032, t + off + 0.008); g.gain.exponentialRampToValueAtTime(0.0005, t + off + 0.09);
        o.connect(g).connect(dry); o.start(t + off); o.stop(t + off + 0.1);
      }
    },
    checkpoint() {
      const t = ac.currentTime;
      [[660, 0], [880, 0.09]].forEach(([f, off]) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(f, t + off);
        g.gain.setValueAtTime(0, t + off); g.gain.linearRampToValueAtTime(0.035, t + off + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + off + 0.16);
        o.connect(g).connect(dry); o.start(t + off); o.stop(t + off + 0.17);
      });
    },
    darkSplash(pan = 0, dist = 9) {
      const att = 1 / (1 + dist * 0.14);
      noise(0.55, env, { type: 'bandpass', f: 780, f1: 380, q: 0.6, gain: 0.55 * att, a: 0.01, d: 0.5, pan, send: 0.95 });
      setTimeout(() => ac && noise(0.32, env, { type: 'bandpass', f: 1100, f1: 520, q: 0.7, gain: 0.36 * att, a: 0.008, d: 0.28, pan: pan * 0.7, send: 0.9 }), 240);
      setTimeout(() => ac && noise(0.28, env, { type: 'bandpass', f: 950, f1: 480, q: 0.8, gain: 0.22 * att, a: 0.008, d: 0.24, pan: pan * 0.4, send: 0.85 }), 470);
    },
    valve(shut = false) {
      const t = ac.currentTime, o = ac.createOscillator(), fl = ac.createBiquadFilter(), g = ac.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(shut ? 210 : 165, t);
      o.frequency.linearRampToValueAtTime(shut ? 130 : 255, t + 0.22);
      o.frequency.linearRampToValueAtTime(shut ? 95 : 190, t + 0.42);
      fl.type = 'bandpass'; fl.frequency.value = 1150; fl.Q.value = 7;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.14, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.44);
      o.connect(fl).connect(g).connect(env);
      const sg = ac.createGain(); sg.gain.value = 0.65; g.connect(sg).connect(verb);
      o.start(t); o.stop(t + 0.46);
      if (shut) {
        tone([340, 890], 0.35, 0.14, { send: 0.7 });
        noise(0.55, env, { type: 'bandpass', f: 2100, f1: 700, q: 1.1, gain: 0.22, a: 0.01, d: 0.5, send: 0.5 });
      }
    },
    torchSwitch(on = true) {
      // mechanické dvojtaktové cvaknutie prepínača taktického svetla (stlačenie + zaskočenie pružinky)
      noise(0.018, dry, { type: 'bandpass', f: on ? 3200 : 2500, q: 2.6, gain: 0.2, a: 0.001, d: 0.016 });
      setTimeout(() => {
        if (!ac) return;
        noise(0.022, dry, { type: 'highpass', f: on ? 2800 : 2100, gain: 0.18, a: 0.001, d: 0.02 });
        tone([on ? 2150 : 1620], 0.028, 0.045, { send: 0.12 });
      }, 18);
    },
  };
}
let isUnder = false;
export function setUnderground(on) {
  isUnder = on;
  if (!ac) return;
  const t = ac.currentTime;
  beds.wind.gain.setTargetAtTime(on ? 0 : 0.5, t, 0.6);
  beds.water.gain.setTargetAtTime(on ? 0.22 : 0, t, 1);
  beds.trickle.gain.setTargetAtTime(on ? 0.025 : 0, t, 1);
  beds.rumble.gain.setTargetAtTime(on ? 0.35 : 0, t, 1);
}
export function setMasked(on) { if (ac) muffle.frequency.setTargetAtTime(on ? 3800 : 16000, ac.currentTime, 0.3); }
let muted = false;
export function toggleMute() { muted = !muted; if (ac) master.gain.setTargetAtTime(muted ? 0 : baseVol * duckScale, ac.currentTime, 0.05); return muted; }


/* ───────────── Voices: the lines recorded with ElevenLabs (models/voice, improve/voice/lines.json) ─────────────
   They come in over the radio earpiece inside the hood: band-limited, a little grit, not through the mask's muffle. */
const vIdx = new Map(), vBuf = new Map(); let vIn = null;
export function loadVoices(level) {
  fetch('improve/voice/lines.json').then((r) => r.json()).then((d) => {
    for (const l of d.lines) if (l.level === level && l.file) vIdx.set(l.who + '|' + l.text, l.file);
    decodeVoices();
  }).catch(() => {});
}
function decodeVoices() {
  if (!ac) return;
  for (const f of vIdx.values()) if (!vBuf.has(f)) {
    vBuf.set(f, null);
    fetch(f).then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)).then((buf) => vBuf.set(f, buf)).catch(() => vBuf.delete(f));
  }
}
export function playVoice(who, text) {       // → its length in seconds, 0 when there is no recording (yet)
  const f = ac && ac.state === 'running' && vIdx.get(who + '|' + text), b = f && vBuf.get(f);
  if (!b) return 0;
  if (!vIn) {
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 320;
    const pk = ac.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1800; pk.gain.value = 4; pk.Q.value = 0.9;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3600;
    const ws = ac.createWaveShaper(), c = new Float32Array(1024);
    for (let k = 0; k < c.length; k++) { const x = k / 511.5 - 1; c[k] = Math.tanh(x * 1.6) / Math.tanh(1.6); }
    ws.curve = c;
    const g = ac.createGain(); g.gain.value = 1.15;
    hp.connect(pk).connect(lp).connect(ws).connect(g).connect(master);
    const sg = ac.createGain(); sg.gain.value = 0.06; g.connect(sg).connect(verb);
    vIn = hp;
  }
  const src = ac.createBufferSource(); src.buffer = b; src.connect(vIn); src.start();
  return b.duration;
}

/* ───────────── Recorded effects: ElevenLabs sound-generation (improve/sfx/canal.json → models/sfx/canal) ─────────────
   Each effect has a few takes; a random one (never the same twice running), a touch of pitch spread. Until a take is
   decoded (and if it fails) the synthesised sound plays, as before. The acetylene hoses stay synthesised. */
const bank = {}, lastTake = {}; let bankList = null;
export function loadSfx(level) {
  fetch(`improve/sfx/${level}.files.json`).then((r) => r.json()).then((d) => { bankList = d; decodeBank(); }).catch(() => {});
}
function normalize(b) {          // the takes come in at all levels: bring each to the same loudness (peak-limited)
  let pk = 0, sum = 0, n = 0;
  for (let ch = 0; ch < b.numberOfChannels; ch++) { const d = b.getChannelData(ch); for (let k = 0; k < d.length; k++) { const v = Math.abs(d[k]); if (v > pk) pk = v; sum += v * v; n++; } }
  const g = Math.min(0.16 / Math.sqrt(sum / n || 1e-9), 0.9 / (pk || 1));
  for (let ch = 0; ch < b.numberOfChannels; ch++) { const d = b.getChannelData(ch); for (let k = 0; k < d.length; k++) d[k] *= g; }
}
function decodeBank() {
  if (!ac || !bankList) return;
  for (const [k, files] of Object.entries(bankList)) {
    if (bank[k]) continue;
    bank[k] = [];
    for (const f of files) fetch(f).then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)).then((buf) => {
      normalize(buf); bank[k].push(buf);
      if (k === 'waterAmb') startLoop(buf, beds.water, 0.55);      // under the synthesised flow, it follows its level
      if (k === 'steam') startLoop(buf, beds.steam, 0.35);         // the jet's gain is set by setSteamJet
    }).catch(() => {});
  }
}
function startLoop(buf, dest, gain) {
  if (!dest) return;
  const s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
  const g = ac.createGain(); g.gain.value = gain; s.connect(g).connect(dest); s.start();
}
function play(k, { dest = env, gain = 1, pan = 0, rate = 1, send = 0, echo = 0, dur = 0, delay = 0 } = {}) {
  const takes = bank[k];
  if (!ac || !takes || !takes.length) return false;
  let i = Math.floor(Math.random() * takes.length); if (takes.length > 1 && i === lastTake[k]) i = (i + 1) % takes.length; lastTake[k] = i;
  const t = ac.currentTime + delay, s = ac.createBufferSource(); s.buffer = takes[i];
  s.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
  const g = ac.createGain(); g.gain.value = gain;
  if (dur) { g.gain.setValueAtTime(gain, t + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + dur); }
  const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
  s.connect(g).connect(p).connect(dest);
  if (send) { const sg = ac.createGain(); sg.gain.value = send; p.connect(sg).connect(verb); }
  if (echo && echoIn) { const eg = ac.createGain(); eg.gain.value = echo; p.connect(eg).connect(echoIn); }
  s.start(t); if (dur) s.stop(t + dur + 0.03);
  return true;
}
function recorded(syn) {
  return {
    // closed circuit: the hood's valves, in your ears (dry); hard breathing takes their own takes
    inhale(dur, depth) { play(depth > 0.85 ? 'maskInHard' : 'maskIn', { dest: dry, gain: 0.5 * depth, dur: dur * 1.1, rate: depth > 0.85 ? 1 : Math.max(0.85, Math.min(1.25, 1.28 / dur)) }) || syn.inhale(dur, depth); },
    exhale(dur, depth) { play(depth > 0.85 ? 'maskOutHard' : 'maskOut', { dest: dry, gain: 0.55 * depth, dur: dur * 1.1, rate: depth > 0.85 ? 1 : Math.max(0.85, Math.min(1.25, 1.6 / dur)) }) || syn.exhale(dur, depth); },
    breathIn(dur, depth) { play('breathIn', { dest: dry, gain: 0.3 * depth, dur }) || syn.breathIn(dur, depth); },
    breathOut(dur, depth) { play('breathOut', { dest: dry, gain: 0.3 * depth, dur }) || syn.breathOut(dur, depth); },
    gasp() { play('gasp', { dest: dry, gain: 0.45 }) || syn.gasp(); },
    cough() { play('cough', { dest: dry, gain: 0.65, send: 0.2 }) || syn.cough(); },
    o2() { play('o2', { dest: dry, gain: 0.18 }) || syn.o2(); },
    step(water, run, g = 1, pan0 = null, depth = 0) {
      const pan = pan0 ?? (Math.random() - 0.5) * 0.3;
      play(water ? (run ? 'runWater' : 'stepWater') : 'stepConcrete', { gain: (water ? (run ? 0.55 : 0.42) : 0.32) * g * (1 + Math.max(0, Math.min(1, depth)) * 0.35), pan, send: 0.45, rate: 1 - depth * 0.08 }) || syn.step(water, run, g, pan0, depth);
    },
    crawl(g = 1) { play('crawl', { gain: 0.42 * g, send: 0.3 }) || syn.crawl(g); },
    rumble() { if (!play('rumble', { gain: 0.9, send: 0.9 })) syn.rumble(); else tone([46, 61], 2.2, 0.35, { bend: 0.7, send: 0.9 }); },
    rockFall(g = 1, pan = 0) { play('rockFall', { gain: 0.6 * g, pan, send: 0.6 }) || syn.rockFall(g, pan); },
    splash() { play('fallSplash', { gain: 0.8, send: 0.7, echo: 0.5 }) || syn.splash(); },
    rung(hand = false, pan = 0) { play(hand ? 'rungHand' : 'rungFoot', { gain: hand ? 0.22 : 0.4, pan, send: 0.6 }) || syn.rung(hand, pan); },
    drip(pan, dist) { play('drip', { gain: 0.3 / (1 + dist * 0.24), pan, send: 1.1, rate: 0.85 + Math.random() * 0.4 }) || syn.drip(pan, dist); },
    rat(pan) { play('rat', { gain: 0.14, pan, send: 1 }) || syn.rat(pan); },
    squeakRat(pan = 0) { play('rat', { gain: 0.2, pan, send: 0.8 }) || syn.squeakRat(pan); },
    darkSplash(pan = 0, dist = 9) { play('darkSplash', { gain: 0.55 / (1 + dist * 0.08), pan, send: 1, echo: 0.6 }) || syn.darkSplash(pan, dist); },
    hoseDrop(pan) { play('hoseDrop', { gain: 0.45, pan, send: 0.8 }) || syn.hoseDrop(pan); },
    shot() { play('shot', { gain: 1, send: 1, echo: 0.8 }) || syn.shot(); },
    boom() { play('boom', { dest: dry, gain: 1, send: 1 }) || syn.boom(); },
    torchSwitch(on = true) { play('torch', { dest: dry, gain: 0.25 }) || syn.torchSwitch(on); },
    rustle() { play('rustle', { gain: 0.3 }) || syn.rustle(); },
    valve(shut = false) { play(shut ? 'valveShut' : 'valveTurn', { gain: 0.55, send: 0.6 }) || syn.valve(shut); },
    // the ones the synth never had: they say whether they played, the level falls back to the old sounds if not
    don: () => play('don', { dest: dry, gain: 0.75 }),
    gateKick: () => play('gateKick', { gain: 0.8, send: 0.7, echo: 0.4 }),
    gateCreak: () => play('gateCreak', { gain: 0.5, send: 0.7 }),
    cutStrain: () => play('cutStrain', { gain: 0.45, send: 0.4 }),
    chainCut: () => play('chainCut', { gain: 0.8, send: 0.6, echo: 0.4 }),
    mudPull: () => play('mudPull', { gain: 0.55, send: 0.5 }),
    mudFree: () => play('mudFree', { gain: 0.8, send: 0.7, echo: 0.4 }),
    rungLoose: () => play('rungLoose', { gain: 0.7, send: 0.7 }),
  };
}
