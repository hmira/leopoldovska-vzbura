// What a week of riot and forty years of prison left on the corridor walls of the building (vpad_build.js): slogans painted
// with a brush, enamel plates by the doors, notice boards, signs, damp and plaster knocked off down to the brick.
// Two atlases, two meshes a storey. Its own dice, so that the furniture (and with it the baked light) stays where it is.
import { THREE, canvasTex } from './core.js';
import { FY } from './vpad_light.js';

let seed = 11;
const rnd = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a);
const SLOGANS = [['AMNESTIU VŠETKÝM!', '#6d1512'], ['SLOBODA', '#15130f'], ['DOSŤ BOLO BITIA', '#6d1512'], ['CHCEME PRAVDU', '#15130f'], ['NEUSTÚPIME', '#d8d2c2']];
const ROW = 150, A = 1024;

/** letters pulled with a wide brush: each a little off, thinner where the paint ran out, with a few runs down the wall */
function slogan(x, text, col, y) {
  x.save(); x.lineCap = x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = col; const F = (n) => `700 ${n}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`; let fs = 104; x.font = F(fs); while (x.measureText(text).width + text.length * 7 > 950) x.font = F(--fs);
  let px = 26;
  for (const ch of text) {
    const w = x.measureText(ch).width; x.save(); x.translate(px + w / 2, y + 112 + rr(-6, 6)); x.rotate(rr(-0.07, 0.07)); x.scale(1, rr(0.92, 1.06));
    for (let k = 0; k < 5; k++) { x.globalAlpha = 0.34; x.lineWidth = rr(3, 8); x.strokeText(ch, -w / 2 + rr(-2, 2), rr(-2, 2)); x.fillText(ch, -w / 2, 0); } x.restore();
    if (rnd() < 0.4) { const dx = px + w * rr(0.2, 0.8), l = rr(8, 30); x.globalAlpha = 0.7; x.lineWidth = rr(2, 4); x.beginPath(); x.moveTo(dx, y + 108); x.lineTo(dx, y + 108 + l); x.stroke(); }
    px += w + 7;
  }
  x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 900; i++) { x.globalAlpha = rr(0.2, 0.8); x.fillRect(rr(0, px), y + rr(0, ROW), rr(1, 9), rr(0.6, 1.8)); }          // dry bristles
  x.restore(); return px + 20;
}
function board(x, X, Y, w, h) {
  x.fillStyle = '#4c3521'; x.fillRect(X, Y, w, h); x.fillStyle = '#3c4a38'; x.fillRect(X + 9, Y + 9, w - 18, h - 18); x.fillStyle = '#c9b98a'; x.font = '700 17px Arial'; x.fillText('NÁSTENKA', X + 18, Y + 31);
  for (let i = 0; i < 7; i++) { x.save(); x.translate(X + 34 + (i % 4) * 58 + rr(-4, 4), Y + 66 + (i > 3 ? 58 : 0)); x.rotate(rr(-0.16, 0.16)); x.fillStyle = ['#cfc8b2', '#d8d3c4', '#bfb48f'][i % 3]; const ph = rr(40, 54); x.fillRect(-20, -22, 42, ph); x.fillStyle = 'rgba(40,40,50,.6)'; for (let k = 0; k < 6; k++) x.fillRect(-15, -15 + k * 6, rr(14, 32), 1.6); x.restore(); }
}
function sign(x, X, Y, w, h, bg, fg, lines, px) {
  x.fillStyle = bg; x.fillRect(X, Y, w, h); x.strokeStyle = fg; x.lineWidth = 3; x.strokeRect(X + 5, Y + 5, w - 10, h - 10); x.fillStyle = fg; x.textAlign = 'center'; x.font = `700 ${px}px Arial`;
  lines.forEach((t, i) => x.fillText(t, X + w / 2, Y + h / 2 + px * 0.36 + (i - (lines.length - 1) / 2) * px * 1.15)); x.textAlign = 'left'; x.fillStyle = 'rgba(70,45,20,.35)'; for (let i = 0; i < 26; i++) x.fillRect(X + rr(0, w), Y + rr(0, h), rr(1, 6), rr(1, 5));
}
/** plaster gone: a ragged hole with the brick courses in it and a paler broken rim */
function brick(x, X, Y, n) {
  const ph = Array.from({ length: 7 }, () => rr(0, 6.28)), rim = (k, j) => { x.beginPath(); for (let i = 0; i <= 90; i++) { const a = i / 90 * 6.2832; let r = 0.33; [[2, 0.05], [3, 0.045], [5, 0.025], [9, 0.014], [17, 0.009], [29, 0.006]].forEach(([f, m], q) => { r += Math.sin(a * f + ph[q]) * m; }); r = n * (r * k + (j ? rr(-0.006, 0.006) : 0)); const px = X + n / 2 + Math.cos(a) * r * 1.12, py = Y + n / 2 + Math.sin(a) * r * 0.8; if (i) x.lineTo(px, py); else x.moveTo(px, py); } x.closePath(); };
  x.save(); x.beginPath(); x.rect(X, Y, n, n); x.clip();
  for (let i = 0; i < 6; i++) { rim(1.16 - i * 0.02, true); x.fillStyle = 'rgba(96,84,62,.13)'; x.fill(); }          // the paint around it cracked and grubby
  rim(1.07, true); x.fillStyle = '#7d7463'; x.fill(); rim(1.0, true); x.save(); x.clip(); x.fillStyle = '#5f574b'; x.fillRect(X, Y, n, n);
  for (let r = 0; r * 19 < n; r++) for (let c = -1; c * 60 < n; c++) { const q = rr(0.55, 1); x.fillStyle = rnd() < 0.16 ? '#6b6253' : `rgb(${104 * q | 0},${64 * q | 0},${50 * q | 0})`; x.fillRect(X + c * 60 + (r % 2) * 30 + rr(1, 3), Y + r * 19 + rr(1, 3), rr(53, 57), rr(14, 16)); }
  for (let i = 0; i < 700; i++) { x.fillStyle = rnd() < 0.6 ? 'rgba(24,18,13,.22)' : 'rgba(170,160,140,.2)'; x.fillRect(X + rr(0, n), Y + rr(0, n), rr(1, 7), rr(1, 4)); }
  const g = x.createLinearGradient(0, Y + n * 0.2, 0, Y + n * 0.5); g.addColorStop(0, 'rgba(10,7,4,.75)'); g.addColorStop(1, 'rgba(10,7,4,0)'); x.fillStyle = g; x.fillRect(X, Y, n, n); rim(1.0, false); x.lineWidth = 7; x.strokeStyle = 'rgba(12,9,6,.45)'; x.stroke(); x.restore(); x.restore();
}
function damp(x, X, Y, n) { for (let i = 0; i < 70; i++) { const px = X + n / 2 + rr(-0.3, 0.3) * n, py = Y + rr(0.12, 0.72) * n, R = rr(10, 34), g = x.createRadialGradient(px, py, 0, px, py, R); g.addColorStop(0, 'rgba(58,46,26,.1)'); g.addColorStop(0.85, 'rgba(58,46,26,.05)'); g.addColorStop(1, 'rgba(58,46,26,0)'); x.fillStyle = g; x.fillRect(px - R, py - R, 2 * R, 2 * R); } }

export function dress(B, { z0, z1, h }) {
  seed = 11; const width = [], rooms = B.rooms, names = [...new Set(rooms.map((r) => r.name))].slice(0, 64);
  const texA = canvasTex(A, A, (x) => { SLOGANS.forEach(([t, c], i) => { width[i] = slogan(x, t, c, i * ROW); }); board(x, 4, 760, 256, 200); sign(x, 270, 760, 170, 110, '#b9b29c', '#7a1a14', ['ZÁKAZ', 'FAJČENIA'], 27); sign(x, 450, 760, 220, 80, '#3d6b45', '#dcd8c6', ['VÝCHOD'], 40); sign(x, 680, 760, 200, 70, '#8c1f17', '#e2dccb', ['HYDRANT'], 32); });
  const texB = canvasTex(A, A, (x) => {
    names.forEach((n, i) => { const X = (i % 8) * 128, Y = (i >> 3) * 64, t = /^Cela/.test(n) ? n.slice(5) : n.toUpperCase(); x.fillStyle = '#c9c4b0'; x.fillRect(X + 2, Y + 2, 124, 60); x.strokeStyle = '#2b2a26'; x.lineWidth = 2; x.strokeRect(X + 6, Y + 6, 116, 52); x.fillStyle = '#23221f'; x.textAlign = 'center'; const L = t.length > 11 && t.includes(' ') ? t.split(/ (.+)/).slice(0, 2) : [t]; let px = t.length < 5 ? 38 : 22; x.font = `700 ${px}px Arial`; while (Math.max(...L.map((l) => x.measureText(l).width)) > 108 && px > 8) x.font = `700 ${--px}px Arial`; L.forEach((l, k) => x.fillText(l, X + 64, Y + 32 + px * 0.36 + (k - (L.length - 1) / 2) * px * 1.15)); });
    for (let i = 0; i < 4; i++) { brick(x, i * 256, 512, 256); damp(x, i * 256, 768, 256); }
  });
  for (const t of [texA, texB]) t.anisotropy = 8;
  const mat = (map) => new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }), mats = [mat(texA), mat(texB)];
  const red = new THREE.MeshStandardMaterial({ color: '#7d1f18', roughness: 0.5, metalness: 0.2 });
  for (let s = 0; s < 4; s++) {
    const g = [0, 1].map(() => ({ p: [], n: [], u: [], i: [] })), taken = { N: [], S: [] };
    for (const r of rooms) if (r.s === s) for (const d of r.doors) taken[r.side].push([d.x - (d.w ?? 1.1) / 2 - 0.12, d.x + (d.w ?? 1.1) / 2 + 0.12]);
    if (s === 1) for (const q of ['N', 'S']) taken[q].push([1.6, 8.3]);          // the fire has blackened these
    const quad = (k, side, x, y, w, hh, [a, b, c, d]) => {
      const o = g[k], n = o.p.length / 3, f = side === 'N' ? 1 : -1, z = side === 'N' ? z0 + 0.004 : z1 - 0.004, Y = FY(s) + y;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { o.p.push(x + f * u * w / 2, Y + v * hh / 2, z); o.n.push(0, 0, f); o.u.push((a + (u + 1) / 2 * (c - a)) / A, 1 - (v > 0 ? b : d) / A); } o.i.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    const spot = (w, side = rnd() < 0.5 ? 'N' : 'S', keep = true) => { for (let t = 0; t < 60; t++) { if (t === 30) side = side === 'N' ? 'S' : 'N'; const x = side === 'N' ? rr(-12.2 + w / 2, 22.2 - w / 2) : rr(-9.6 + w / 2, 19.6 - w / 2); if (taken[side].some(([a, b]) => x + w / 2 > a && x - w / 2 < b)) continue; if (keep) taken[side].push([x - w / 2 - 0.1, x + w / 2 + 0.1]); return [side, x]; } return null; };
    for (const r of rooms) if (r.s === s) for (const d of r.doors) if (['door', 'cell', 'barred'].includes(d.kind)) { const f = r.side === 'N' ? 1 : -1, x = d.x + f * 0.78, i = names.indexOf(r.name); if (s === 1 && x > 1.6 && x < 8.3) continue; quad(1, r.side, x, 1.62, 0.29, 0.145, [(i % 8) * 128, (i >> 3) * 64, (i % 8) * 128 + 128, (i >> 3) * 64 + 64]); taken[r.side].push([x - 0.2, x + 0.2]); }
    const put = (w, fn, side) => { const q = spot(w, side); if (q) fn(...q); };
    for (const i of [s % 5, (s + 2) % 5, (s + 3) % 5]) { const cells = s === 2, w = Math.min(cells ? 1.45 : 2.9, width[i] / 330), hh = w * ROW / width[i]; put(w, (side, x) => quad(0, side, x, rr(1.75, 2.05), w, hh, [0, i * ROW, width[i], (i + 1) * ROW])); }
    put(0.95, (side, x) => quad(0, side, x, 1.62, 0.94, 0.73, [4, 760, 260, 960]));
    put(0.4, (side, x) => quad(0, side, x, 1.95, 0.36, 0.233, [270, 760, 440, 870]));
    put(0.62, (side, x) => { quad(0, side, x, 1.62, 0.36, 0.126, [680, 760, 880, 830]); const b = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.15), red); b.position.set(x, FY(s) + 1.18, side === 'N' ? z0 + 0.075 : z1 - 0.075); b.layers.set(2); b.receiveShadow = true; B.storeys[s].add(b); });
    for (let k = 0; k < 4; k++) { const n = rr(0.6, 1.3), q = spot(n * 0.8), i = k % 4; if (q) quad(1, q[0], q[1], rr(0.45, 2.3), n, n * rr(0.7, 1), [i * 256, 512, i * 256 + 256, 768]); }
    for (let k = 0; k < 9; k++) { const n = rr(1.1, 2.1), q = spot(n, undefined, false), i = k % 4; if (q) quad(1, q[0], q[1], h - n * 0.42, n, n, [i * 256, 768, i * 256 + 256, 1024]); }
    g.forEach((o, k) => {
      const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2)); G.setIndex(o.i); G.computeBoundingSphere();
      const m = new THREE.Mesh(G, mats[k]); m.name = `vp_dress_${s}_${k}`; m.layers.set(2); m.renderOrder = 1; m.receiveShadow = true; m.userData.noAO = true; B.storeys[s].add(m);
    });
  }
}
