// Leopoldovská vzbura — spoken lines: the ElevenLabs recordings of improve/voice/lines.json (tools/voice_gen.py).
// say() puts a line in a queue: lines never talk over each other, and the subtitle comes when the voice starts.
// A line without a recording (or with the sound off) is only a subtitle, at once, as before.
import { voiceCtx, voiceBus, audio } from './audio.js';

let index = null, loading = null;
const buffers = new Map();                 // file → AudioBuffer | Promise
const queue = [];
let busyUntil = 0, timer = 0;

function load() {
  if (!loading) loading = fetch('improve/voice/lines.json').then((r) => r.json()).then((d) => {
    index = new Map();
    for (const l of d.lines) if (l.file) { index.set(`${l.level}|${l.who}|${l.text}`, l.file); if (!index.has(`${l.who}|${l.text}`)) index.set(`${l.who}|${l.text}`, l.file); }
  }).catch(() => { index = new Map(); });
  return loading;
}
const fileOf = (level, who, text) => index && (index.get(`${level}|${who}|${text}`) || index.get(`${who}|${text}`));

function buffer(file) {
  const b = buffers.get(file);
  if (b) return b;
  const ctx = voiceCtx(); if (!ctx) return null;
  const p = fetch(file).then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a)).then((ab) => (buffers.set(file, ab), ab)).catch(() => (buffers.delete(file), null));
  buffers.set(file, p);
  return p;
}

/** Fetch and decode a level's recordings ahead (call when the level starts and the sound is on). */
export async function preloadVoices(level) {
  await load();
  for (const [k, f] of index) if (k.startsWith(level + '|')) buffer(f);
}

/** Called as a recording starts: (who, text, clock() → audio seconds, startedAt, duration, opts) — SOKOL-1 and SOKOL-2 move their lips (src/squad_faces.js). */
export const voiceHooks = new Set();

const guess = (text) => Math.min(6.5, 1.4 + text.length * 0.055);

/** who/text as in lines.json; opts: { level, how: 'radio' | 'cab' | 'room', pos, onStart(durationSeconds) } */
export function say(who, text, opts = {}) {
  load();
  queue.push({ who, text, opts, at: performance.now() });
  if (!timer) timer = setInterval(pump, 40);
  pump();
}

function pump() {
  const ctx = voiceCtx(), now = ctx ? ctx.currentTime : performance.now() / 1000;
  while (queue.length) {
    const it = queue[0], { opts } = it;
    const file = !audio.muted && ctx && index ? fileOf(opts.level, it.who, it.text) : null;
    if (!file || !ctx) {                                   // no voice: the subtitle alone, right away
      if (!index && !audio.muted && performance.now() - it.at < 1500) return;   // the list is still on its way
      queue.shift(); opts.onStart?.(guess(it.text)); continue;
    }
    if (now < busyUntil) return;
    const b = buffers.get(file);
    if (!b || b instanceof Promise) {                     // still decoding: wait a moment, then give up on the voice
      if (!b) buffer(file);
      if (performance.now() - it.at < 2500) return;
      queue.shift(); opts.onStart?.(guess(it.text)); continue;
    }
    queue.shift();
    const src = ctx.createBufferSource(); src.buffer = b;
    const out = voiceBus(opts.how || 'radio', opts.pos);
    if (out) { src.connect(out); src.start(); }
    for (const h of voiceHooks) h(it.who, it.text, () => ctx.currentTime, now, b.duration, opts);
    busyUntil = now + b.duration + 0.3;
    opts.onStart?.(b.duration);
  }
  if (!queue.length) { clearInterval(timer); timer = 0; }
}
