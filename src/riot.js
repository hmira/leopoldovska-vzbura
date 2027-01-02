// The night after the riot, dressed onto the Blender prison at runtime: soot plumes above the windows that burned,
// blown-out and still-smouldering cells, bedsheet banners on the bars (the real 1990 slogans), knotted sheets hanging
// down the facade, and fog lying low in the yard (it did not rain that day: the yard is only wet from the night's damp).
import { THREE, scene, camera, canvasTex, HAZE } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { burnOut } from './doors.js';
import { burntPane } from './panes.js';
import { addUpper, buildingAt, wallTopAt, groundHeightAt, terrainHeight, addCollider, lieLow } from './world.js';

let seed = 1990; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const _v = new THREE.Vector3();

/* ───────────── Windows, recovered from the glass / void quads (one quad per courtyard window) ───────────── */
function findWindows(env) {
  const out = [];
  env.traverse((o) => {
    if (!o.isMesh || !/^ENV_(glass|void|voidwin)(__DYN\d+)?(__UP_\w+)?$/.test(o.name)) return;
    const up = /__UP_(\w+)$/.exec(o.name)?.[1] ?? null;
    const g = o.geometry, P = g.attributes.position, I = g.index;
    const n = I ? I.count / 3 : P.count / 3;
    const tris = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let t = 0; t < n; t++) {
      const ia = I ? I.getX(t * 3) : t * 3, ib = I ? I.getX(t * 3 + 1) : t * 3 + 1, ic = I ? I.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(P, ia).applyMatrix4(o.matrixWorld); b.fromBufferAttribute(P, ib).applyMatrix4(o.matrixWorld); c.fromBufferAttribute(P, ic).applyMatrix4(o.matrixWorld);
      nn.subVectors(b, a).cross(c.clone().sub(a));
      if (nn.lengthSq() < 1e-8) continue;
      nn.normalize();
      if (Math.abs(nn.y) > 0.3) continue;                    // skylights, not windows
      tris.push({ pts: [a.clone(), b.clone(), c.clone()], n: nn.clone(), c: a.clone().add(b).add(c).multiplyScalar(1 / 3) });
    }
    // the two triangles of a quad share an edge: group by proximity in the same plane
    const used = new Array(tris.length).fill(false);
    for (let i = 0; i < tris.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      const grp = [tris[i]];
      for (let j = i + 1; j < tris.length; j++) {
        if (used[j] || tris[j].n.dot(tris[i].n) < 0.98 || tris[j].c.distanceTo(tris[i].c) > 1.2) continue;
        used[j] = true; grp.push(tris[j]);
      }
      const nrm = tris[i].n;
      const right = new THREE.Vector3(-nrm.z, 0, nrm.x).normalize();
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      const cen = new THREE.Vector3();
      for (const t of grp) for (const p of t.pts) { const s = p.dot(right); x0 = Math.min(x0, s); x1 = Math.max(x1, s); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); cen.add(p); }
      cen.multiplyScalar(1 / (grp.length * 3));
      const w = x1 - x0, h = y1 - y0;
      if (w < 0.6 || h < 0.7) continue;                      // door vision panels
      cen.addScaledVector(right, (x0 + x1) / 2 - cen.dot(right)); cen.y = (y0 + y1) / 2;
      out.push({ c: cen, n: nrm.clone(), right, w, h, bottom: y0, up, broken: /void/.test(o.name), dyn: /__DYN/.test(o.name) });
    }
  });
  return out;
}

/* ───────────── Soot plume texture: char round the opening, smoke licking up and spreading ───────────── */
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const h = (i, j) => { let k = (i * 374761393 + j * 668265263 + s * 1442695041) | 0; k = Math.imul(k ^ (k >>> 13), 1274126177); return ((k ^ (k >>> 16)) >>> 0) / 4294967296; };
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
}
const fbm = (x, y, s) => vnoise(x, y, s) * 0.5 + vnoise(x * 2.1, y * 2.1, s + 1) * 0.25 + vnoise(x * 4.3, y * 4.3, s + 2) * 0.15 + vnoise(x * 9, y * 9, s + 3) * 0.1;
// decal = 2.4 window widths × 3.2 window heights, the opening at u ∈ 0.5 ± 0.208, v ∈ [0.0375, 0.35] (v up)
const HOLE = { u: 1 / 4.8, v0: 0.0375, v1: 0.35 };
function sootTex(variant) {
  const W = 192, H = 384;
  return canvasTex(W, H, (x) => {
    const img = x.createImageData(W, H), s = variant * 11 + 3;
    const lean = (variant - 1) * 0.06;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const u = i / (W - 1), v = 1 - j / (H - 1);
      const du = Math.abs(u - 0.5), inHole = du < HOLE.u && v > HOLE.v0 && v < HOLE.v1;
      // distance to the opening's outline, for the charred rim
      const ex = Math.max(du - HOLE.u, 0), ey = Math.max(HOLE.v0 - v, v - HOLE.v1, 0) * 0.75;
      const dRim = Math.hypot(ex, ey);
      const turb = fbm(u * 5 + v * 1.5, v * 7 - u, s);
      // plume above the top of the opening: widens with height, wavers, thins out
      const above = Math.max(0, v - HOLE.v1 + 0.04);
      const cx = 0.5 + lean * above * 3 + (turb - 0.5) * 0.25 * above * 2;
      const width = HOLE.u * 1.0 + above * 0.34;
      let plume = Math.exp(-(((u - cx) / width) ** 2) * 1.4) * Math.min(1, above * 10) * Math.exp(-above * 2.1);
      plume *= 0.55 + turb * 0.9;
      const rim = Math.exp(-dRim * 22) * (0.65 + fbm(u * 18, v * 18, s + 7) * 0.5);
      const drip = v < HOLE.v0 ? Math.exp(-(HOLE.v0 - v) * 30) * Math.exp(-((du / HOLE.u) ** 6)) * 0.5 : 0;
      let a = Math.min(1, plume * 1.7 + rim * 1.2 + drip);
      a *= smoothEdge(u) * Math.min(1, v * 12) * Math.min(1, (1 - v) * 3.2);      // gone well before the decal's own edge: no straight-cut dark blocks
      if (inHole) a = 0;
      const k = (j * W + i) * 4, tone = 14 + turb * 16;
      img.data[k] = tone + 4; img.data[k + 1] = tone + 2; img.data[k + 2] = tone; img.data[k + 3] = Math.min(245, a * 255);
    }
    x.putImageData(img, 0, 0);
  });
}
const smoothEdge = (t) => { const k = Math.min(1, t * 4.5, (1 - t) * 4.5); return k * k * (3 - 2 * k); };

/** Hand-painted capitals: brushed letter by letter with a broad flat brush, never quite level, never quite even — the letters
  crowd together at the end of a line where the painter ran out of sheet. `r` is the random source (0…1). */
export function paintSlogan(x, w, h, lines, r, { color = '#000', fill = 0.8, maxSize = 76 } = {}) {
  // (painted on a layer of its own, opaque, then laid onto the sheet once: the stroke and the fill are one coat of paint)
  const L = document.createElement('canvas'); L.width = w; L.height = h;
  const q = L.getContext('2d');
  q.textAlign = 'left'; q.textBaseline = 'middle'; q.lineJoin = q.lineCap = 'round'; q.fillStyle = q.strokeStyle = color;
  const lh = (h * fill) / lines.length, FONT = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  const slope = (r() - 0.5) * 0.05;                                // the whole slogan drifts up or down a little
  const runs = [];
  lines.forEach((ln, li) => {
    let size = Math.min(lh * 0.86, maxSize);
    q.font = `bold ${size}px ${FONT}`;
    while (q.measureText(ln).width * 1.12 > w * 0.9 && size > 12) { size -= 2; q.font = `bold ${size}px ${FONT}`; }
    const total = q.measureText(ln).width * 1.12;
    let cx = (w - total) / 2 + (r() - 0.5) * 14;
    const y0 = h * (1 - fill) / 2 + lh * (li + 0.5);
    const chars = [...ln];
    chars.forEach((ch, ci) => {
      const t = ci / Math.max(1, chars.length - 1), crowd = t > 0.7 ? 1 - (t - 0.7) * 0.35 : 1;   // squeezed toward the end
      const s2 = size * (0.92 + r() * 0.16) * crowd;
      q.font = `bold ${s2}px ${FONT}`;
      const cw = q.measureText(ch).width;
      if (ch !== ' ') {
        const y = y0 + (cx - w / 2) * slope + (r() - 0.5) * size * 0.07 + Math.sin(ci * 0.9 + li) * size * 0.025;
        q.save(); q.translate(cx + cw / 2, y); q.rotate((r() - 0.5) * 0.09); q.scale(1 + (r() - 0.5) * 0.1, 1);
        q.lineWidth = s2 * (0.05 + r() * 0.05); q.strokeText(ch, -cw / 2, 0); q.fillText(ch, -cw / 2, 0);   // a broad brush: rounder, fatter strokes
        q.restore();
        if (r() < 0.12) runs.push([cx + cw * (0.2 + r() * 0.6), y + s2 * 0.3, 7 + r() * 20]);
      }
      cx += cw * (1.04 + r() * 0.12) * (ch === ' ' ? 1.3 : 1);
    });
  });
  for (const [rx, ry, len] of runs) {             // a few runs of paint, thick where they leave the letter, tapering to a bead
    q.beginPath(); q.moveTo(rx - 1.6, ry); q.lineTo(rx + 1.6, ry); q.lineTo(rx + 0.6, ry + len); q.lineTo(rx - 0.6, ry + len); q.fill();
    q.beginPath(); q.arc(rx, ry + len, 1.4, 0, 6.29); q.fill();
  }
  // the brush running dry: streaks scraped out along the strokes, a mottled coat soaked unevenly into the cotton
  q.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) { q.globalAlpha = 0.15 + r() * 0.4; q.fillRect(r() * w, r() * h, 6 + r() * 26, 0.6 + r() * 1.4); }
  q.globalAlpha = 1; q.globalCompositeOperation = 'source-over';
  x.save(); x.filter = 'blur(0.6px)'; x.globalAlpha = 0.86; x.drawImage(L, 0, 0); x.restore();
  x.save(); x.globalAlpha = 0.25; x.drawImage(L, 0, 0); x.restore();                // a darker core where the paint pooled
}

/* ───────────── Banner texture: a grey bedsheet, slogan daubed in black (and a red stripe on some) ───────────── */
function bannerTex(lines, red) {
  return canvasTex(512, 256, (x, w, h) => {
    x.fillStyle = '#cfcbc0'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { x.fillStyle = `rgba(${90 + r() * 40},${85 + r() * 30},${60 + r() * 30},${r() * 0.08})`; x.fillRect(r() * w, r() * h, 2 + r() * 30, 1 + r() * 12); }
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(60,55,45,0)'); g.addColorStop(1, 'rgba(60,55,45,.28)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) { x.strokeStyle = `rgba(80,74,64,${0.08 + r() * 0.1})`; x.lineWidth = 1 + r() * 3; x.beginPath(); const y = r() * h; x.moveTo(0, y); x.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 40, w * 0.6, y + (r() - 0.5) * 40, w, y + (r() - 0.5) * 30); x.stroke(); }
    if (red) {                                           // a red stripe brushed across in short overlapping strokes, ragged edges
      for (let sx = -10; sx < w; sx += 14 + r() * 10) {
        x.fillStyle = `rgba(${140 + r() * 25},${24 + r() * 10},${20 + r() * 8},${0.55 + r() * 0.3})`;
        x.fillRect(sx, h * 0.82 + (r() - 0.5) * 4, 22 + r() * 16, h * 0.07 + (r() - 0.5) * 5);
      }
    }
    // fold creases: the sheet was folded in a cupboard (a cross of soft dark/light lines)
    for (const [fx, fy] of [[w / 2, null], [w / 4, null], [w * 3 / 4, null], [null, h / 2]]) {
      const g2 = fx !== null ? x.createLinearGradient(fx - 6, 0, fx + 6, 0) : x.createLinearGradient(0, fy - 5, 0, fy + 5);
      g2.addColorStop(0, 'rgba(60,55,45,0)'); g2.addColorStop(0.45, 'rgba(60,55,45,.16)'); g2.addColorStop(0.55, 'rgba(255,252,240,.12)'); g2.addColorStop(1, 'rgba(255,252,240,0)');
      x.fillStyle = g2; if (fx !== null) x.fillRect(fx - 6, 0, 12, h); else x.fillRect(0, fy - 5, w, 10);
    }
    paintSlogan(x, w, h, lines, r);
    // paint splashes from the brush
    for (let i = 0; i < 10; i++) { x.fillStyle = `rgba(18,16,14,${0.25 + r() * 0.35})`; x.beginPath(); x.arc(r() * w, h * 0.12 + r() * h * 0.76, 0.6 + r() * 2.2, 0, 6.29); x.fill(); }
  });
}
const SLOGANS = [
  ['SKONČUJTE', 'UŽ RAZ A NAVŽDY', 'S TOTALITNÝM', 'REŽIMOM'],
  ['AMNESTIU', 'PRE VŠETKÝCH!'],
  ['NIE SME', 'ZVIERATÁ'],
  ['CHCEME', 'SPRAVODLIVOSŤ'],
  ['HAVEL', 'POMÔŽ NÁM!'],
  ['ĽUDSKÉ PRÁVA', 'AJ ZA MREŽAMI'],
];

/* ───────────── Cloth that moves: a grid whose vertices sway with the wind (CPU, a handful of them) ───────────── */
const cloths = [];
// pinned along its top edge; `amp` = sway at the free bottom edge, `belly` = how far the bottom hangs out from the wall
function cloth(geo, mesh, amp, belly) {
  const base = geo.attributes.position.array.slice();
  let top = -1e9, bot = 1e9;
  for (let i = 1; i < base.length; i += 3) { top = Math.max(top, base[i]); bot = Math.min(bot, base[i]); }
  cloths.push({ geo, mesh, base, amp, belly, ph: r() * 10, top, span: top - bot });
}

/* ───────────── Ground mist: big soft sprites drifting low over the yard ───────────── */
const mistTex = canvasTex(128, 128, (x, w, h) => {
  const img = x.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (i - w / 2) / (w / 2), dy = (j - h / 2) / (h / 2), d = Math.hypot(dx, dy * 1.6);
    const a = Math.max(0, 1 - d) ** 2 * (0.6 + 0.4 * fbm(i / 24, j / 24, 77));
    const k = (j * w + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = a * 255;
  }
  x.putImageData(img, 0, 0);
});
const mists = [];
function mist(cx, cz, rad, n) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, color: HAZE.clone().multiplyScalar(1.05), transparent: true, depthWrite: false, opacity: 0.1 + r() * 0.1, fog: true }));
    const a = r() * 6.28, d = Math.sqrt(r()) * rad;
    m.position.set(cx + Math.cos(a) * d, 0.6 + r() * 1.4, cz + Math.sin(a) * d);
    const s = 9 + r() * 10; m.scale.set(s, s * 0.32, 1);
    m.userData.noAO = true; m.layers.set(2); m.renderOrder = 6;
    scene.add(m); mists.push({ m, v: 0.15 + r() * 0.2, ph: r() * 6, o: m.material.opacity, x0: m.position.x, z0: m.position.z });
  }
}

/* ───────────── Debris thrown out of the burnt cells: drifts at the foot of the wall ───────────── */
const mattressTex = canvasTex(256, 128, (x, w, h) => {
  x.fillStyle = '#7d8590'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < w; i += 10) { x.fillStyle = i % 20 ? 'rgba(40,52,70,.35)' : 'rgba(220,220,210,.15)'; x.fillRect(i, 0, 4, h); }
  for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(60,50,35,${r() * 0.12})`; x.fillRect(r() * w, r() * h, 2 + r() * 20, 2 + r() * 12); }
  for (let i = 0; i < 4; i++) {        // burn holes: black, a brown scorched rim
    const cx = r() * w, cy = r() * h, rad = 10 + r() * 30;
    let g = x.createRadialGradient(cx, cy, rad * 0.4, cx, cy, rad * 1.6); g.addColorStop(0, 'rgba(70,45,20,.8)'); g.addColorStop(1, 'rgba(70,45,20,0)');
    x.fillStyle = g; x.fillRect(cx - rad * 2, cy - rad * 2, rad * 4, rad * 4);
    g = x.createRadialGradient(cx, cy, 0, cx, cy, rad); g.addColorStop(0, 'rgba(8,7,6,1)'); g.addColorStop(0.8, 'rgba(15,12,10,.95)'); g.addColorStop(1, 'rgba(15,12,10,0)');
    x.fillStyle = g; x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
});
// textures for the debris (own PRNG so the seeded layout of the piles stays the same)
let tseed = 77; const tr = () => ((tseed = (tseed * 16807) % 2147483647) / 2147483647);
const charTex = canvasTex(256, 64, (x, w, h) => {              // a charred plank: brown grain at the ends, alligatored black char over most of it
  x.fillStyle = '#4a3624'; x.fillRect(0, 0, w, h);
  for (let j = 0; j < h; j += 2) { x.fillStyle = `rgba(${30 + tr() * 30},${20 + tr() * 18},${10 + tr() * 10},${0.25 + tr() * 0.35})`; x.fillRect(0, j + Math.sin(j) * 0.5, w, 1 + tr()); }
  const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(14,11,9,.25)'); g.addColorStop(0.25, 'rgba(14,11,9,.8)'); g.addColorStop(0.7, 'rgba(14,11,9,.72)'); g.addColorStop(1, 'rgba(14,11,9,.2)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.strokeStyle = 'rgba(70,58,46,.55)'; x.lineWidth = 1;
  for (let i = 0; i < 70; i++) { const cx = tr() * w, cy = tr() * h; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + (tr() - 0.5) * 6, cy + 4 + tr() * 8); x.stroke(); }   // cross-checks of the char
  for (let i = 0; i < 40; i++) { x.beginPath(); const y0 = tr() * h; x.moveTo(tr() * w, y0); x.lineTo(tr() * w, y0 + (tr() - 0.5) * 3); x.stroke(); }
  for (let i = 0; i < 25; i++) { x.fillStyle = `rgba(150,140,128,${0.1 + tr() * 0.15})`; x.fillRect(tr() * w, tr() * h, 2 + tr() * 6, 1 + tr() * 2); }   // pale ash
});
const boardTex = canvasTex(256, 128, (x, w, h) => {             // broken cell furniture: painted chipboard, the paint scuffed through, chip edges
  x.fillStyle = '#7b7362'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 1600; i++) { const v = tr(); x.fillStyle = v < 0.5 ? `rgba(60,48,32,${tr() * 0.35})` : `rgba(170,150,110,${tr() * 0.3})`; x.fillRect(tr() * w, tr() * h, 1 + tr() * 3, 1 + tr() * 2); }   // chips of the board
  x.fillStyle = 'rgba(126,134,118,.85)'; x.fillRect(4, 4, w - 8, h - 8);                                                 // the paint (cell-grey green)
  for (let i = 0; i < 26; i++) { x.fillStyle = 'rgba(123,115,98,.95)'; x.beginPath(); x.ellipse(tr() * w, tr() * h, 3 + tr() * 16, 2 + tr() * 7, tr() * 3, 0, 7); x.fill(); }   // worn through
  for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(30,28,24,${tr() * 0.2})`; x.fillRect(tr() * w, tr() * h, 1 + tr() * 10, 1); }   // scratches, soot
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(20,16,12,.0)'); g.addColorStop(1, 'rgba(20,16,12,.45)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
});
const tubeTex = canvasTex(64, 128, (x, w, h) => {               // bed-frame tube: grey-green enamel, rusty where it chipped
  x.fillStyle = '#596256'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(${90 + tr() * 40},${45 + tr() * 20},${20},${0.4 + tr() * 0.5})`; x.beginPath(); x.ellipse(tr() * w, tr() * h, 1 + tr() * 4, 1 + tr() * 6, 0, 0, 7); x.fill(); }
  for (let j = 0; j < h; j += 3) { x.fillStyle = `rgba(255,255,255,${tr() * 0.05})`; x.fillRect(0, j, w, 1); }
});
function debris(wins, burnt) {
  const kinds = [
    { geo: new THREE.BoxGeometry(1, 1, 1), mat: new THREE.MeshStandardMaterial({ map: charTex, color: '#d8cfc4', roughness: 0.95 }), n: 0, max: 900 },                 // charred planks
    { geo: new THREE.BoxGeometry(1, 1, 1), mat: new THREE.MeshStandardMaterial({ map: boardTex, color: '#cfc8bc', roughness: 0.85 }), n: 0, max: 500 },                  // broken furniture
    { geo: new THREE.DodecahedronGeometry(0.5, 0), mat: new THREE.MeshStandardMaterial({ color: '#8a8378', roughness: 0.95 }), n: 0, max: 1200 },        // plaster / brick chunks
    { geo: new THREE.BoxGeometry(1, 1, 1), mat: new THREE.MeshStandardMaterial({ map: mattressTex, color: '#9a9a96', roughness: 1 }), n: 0, max: 80 },   // mattresses
    { geo: new THREE.CylinderGeometry(0.5, 0.5, 1, 10), mat: new THREE.MeshStandardMaterial({ map: tubeTex, color: '#d6d6d0', roughness: 0.6, metalness: 0.35 }), n: 0, max: 600 }, // bed-frame tubes
  ];
  for (let idx = 0; idx < kinds.length; idx++) {
    const k = kinds[idx];
    k.im = new THREE.InstancedMesh(k.geo, k.mat, k.max);
    k.im.castShadow = idx === 3; k.im.receiveShadow = true; k.im.userData.surface = 'wood';
    if (idx !== 3) { k.im.userData.noAO = true; k.im.layers.set(2); }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  const put = (k, x, y, z, sx, sy, sz, rx, ry, rz) => {
    const K = kinds[k]; if (K.n >= K.max) return;
    e.set(rx, ry, rz); q.setFromEuler(e); pos.set(x, y, z); sc.set(sx, sy, sz);
    m4.compose(pos, q, sc); K.im.setMatrixAt(K.n++, m4);
  };
  const ok = (x, z) => { const y = groundHeightAt(x, z, 0.3); return y - terrainHeight(x, z) < 0.3 && !buildingAt(x, z, y + 0.5) ? y : null; };   // kerbs and sidewalks are fine
  wins.forEach((wn, i) => {
    if (!burnt.has(i) || wn.bottom > 14 || r() < 0.2) return;
    const yaw = Math.atan2(wn.n.x, wn.n.z);
    // the pile: centred 1–2 m out from the wall below the window, spread along it
    const out = 0.9 + r() * 1.2;
    const cx = wn.c.x + wn.n.x * out, cz = wn.c.z + wn.n.z * out;
    if (ok(cx, cz) === null) return;
    const n = 10 + Math.floor(r() * 14);
    for (let j = 0; j < n; j++) {
      const a = (r() - 0.5) * 3.2, b = (r() - 0.5) * 1.8 * (0.4 + r());
      const x = cx + wn.right.x * a + wn.n.x * b, z = cz + wn.right.z * a + wn.n.z * b;
      const y = ok(x, z); if (y === null) continue;
      const t = r();
      if (t < 0.35) put(0, x, y + 0.03 + r() * 0.12, z, 0.6 + r() * 1.2, 0.025 + r() * 0.02, 0.08 + r() * 0.12, (r() - 0.5) * 0.5, r() * 6.3, (r() - 0.5) * 0.4);
      else if (t < 0.55) put(1, x, y + 0.04 + r() * 0.1, z, 0.3 + r() * 0.6, 0.03 + r() * 0.03, 0.2 + r() * 0.35, (r() - 0.5) * 0.6, r() * 6.3, (r() - 0.5) * 0.6);
      else put(2, x, y + 0.02, z, 0.06 + r() * 0.16, 0.04 + r() * 0.08, 0.06 + r() * 0.14, r() * 3, r() * 6.3, r() * 3);
    }
    if (r() < 0.45) {            // a mattress, half on the pile
      const y = ok(cx, cz);
      const mx = cx + (r() - 0.5), mz = cz + (r() - 0.5), rx = (r() - 0.5) * 0.25, my = yaw + (r() - 0.5) * 1.2; put(3, mx, y + 0.08, mz, 1.9, 0.12, 0.8, rx, my, (r() - 0.5) * 0.2);
      for (const u of [-0.55, 0, 0.55]) lieLow(mx + Math.cos(my) * u, mz - Math.sin(my) * u, 0.4);      // (they stood in it to the ankles)
    }
    if (r() < 0.25) {            // a steel bed frame thrown down after it, lying skewed
      const fy = yaw + (r() - 0.5) * 1.5, c = Math.cos(fy), s_ = Math.sin(fy), y = ok(cx, cz) + 0.18, tilt = (r() - 0.5) * 0.3;
      for (const u of [-0.5, 0.5]) lieLow(cx + c * u, cz - s_ * u, 0.45);
      const P = (u, v) => [cx + c * u + s_ * v, cz - s_ * u + c * v];
      for (const v of [-0.42, 0.42]) { const [x, z] = P(0, v); put(4, x, y + v * tilt, z, 0.045, 1.95, 0.045, 0, fy, Math.PI / 2 + tilt * 0.2); }
      for (let u = -0.8; u <= 0.81; u += 0.32) { const [x, z] = P(u, 0); put(4, x, y, z, 0.03, 0.84, 0.03, Math.PI / 2, fy, tilt); }
      for (const [u, v] of [[-0.95, -0.42], [0.95, -0.42], [-0.95, 0.42], [0.95, 0.42]]) { const [x, z] = P(u, v); put(4, x, y + 0.22, z, 0.045, 0.45, 0.045, r() * 0.3, 0, r() * 0.3); }
    }
  });
  for (const K of kinds) { K.im.count = K.n; K.im.instanceMatrix.needsUpdate = true; K.im.computeBoundingSphere(); scene.add(K.im); }
  return kinds.reduce((a, K) => a + K.n, 0);
}

/* ───────────── Setup ───────────── */
const embers = [];
export function setupRiot(env) {
  const wins = findWindows(env);
  // fire spread in a few wings: pick seed windows, burn their neighbours with a falling chance; upper floors more
  const sootMats = [0, 1, 2].map((v) => new THREE.MeshStandardMaterial({
    map: sootTex(v), transparent: true, depthWrite: false, roughness: 0.97, metalness: 0, color: '#ffffff',
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }));
  const blackMat = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 1 });
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1), transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
  // hundreds of static soot plumes and blacked-out panes: one merged mesh per material and building (the cutaway still
  // hides a building's upper storeys as a whole) instead of one draw call each
  const groups = new Map();
  const batch = (m, up) => { const k = m.material.uuid + '|' + (up ?? ''); if (!groups.has(k)) groups.set(k, { mat: m.material, up, list: [], m }); groups.get(k).list.push(m); };
  const flush = () => {
    for (const g of groups.values()) {
      const geos = g.list.map((m) => { m.updateMatrixWorld(true); const q = m.geometry.clone().applyMatrix4(m.matrixWorld); for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; });
      const mesh = new THREE.Mesh(mergeGeometries(geos), g.mat);
      mesh.receiveShadow = g.m.receiveShadow; mesh.renderOrder = g.m.renderOrder; mesh.userData.noAO = g.m.userData.noAO;
      scene.add(mesh); if (g.up) addUpper(g.up, mesh);
      for (const q of geos) q.dispose();
    }
    groups.clear();
  };
  const centres = [];
  for (let k = 0; k < 7; k++) centres.push(wins[Math.floor(r() * wins.length)]?.c);
  const burnt = new Set();
  wins.forEach((wn, i) => {
    let p = 0.06 + Math.min(0.25, wn.bottom * 0.02);
    for (const c of centres) if (c) p += 0.55 * Math.exp(-((wn.c.distanceTo(c) / 7) ** 2));
    if (wn.broken) p += 0.3;
    if (r() < p) burnt.add(i);
  });
  const H = 3.2, Wf = 2.4;
  const geo = new THREE.PlaneGeometry(1, 1);
  const emberTex = canvasTex(64, 64, (x, w, h) => {
    const g = x.createLinearGradient(0, h, 0, 0); g.addColorStop(0, 'rgba(255,150,60,1)'); g.addColorStop(0.35, 'rgba(200,70,20,.55)'); g.addColorStop(1, 'rgba(120,30,10,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(0,0,0,${r() * 0.5})`; x.fillRect(r() * w, r() * h, 2 + r() * 10, 2 + r() * 8); }
  });
  wins.forEach((wn, i) => {
    if (!burnt.has(i)) return;
    // decal on the wall face (the glass sits 0.25 m in), covering the surround and the plume above
    // cropped at the eaves: the plume's plane (and its v range) stops where the wall does
    const y0 = wn.bottom - wn.h * HOLE.v0 * H - 0.02, fullH = wn.h * H;
    const top = wallTopAt(wn.c.x - wn.n.x * 0.1, wn.c.z - wn.n.z * 0.1, wn.c.y);
    const hh = top > wn.c.y ? Math.min(fullH, top - y0 - 0.05) : fullH;
    const pg = new THREE.PlaneGeometry(1, 1); pg.translate(0, 0.5, 0);
    const uv = pg.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) * hh / fullH);
    const d = new THREE.Mesh(pg, sootMats[i % 3]);
    d.scale.set(wn.w * Wf * (0.9 + r() * 0.3), hh, 1);
    d.position.copy(wn.c).addScaledVector(wn.n, 0.29);
    d.position.y = y0;
    d.lookAt(_v.copy(d.position).add(wn.n));
    d.receiveShadow = true; d.renderOrder = 2; d.userData.noAO = true;
    batch(d, wn.up);
    // the cell behind: glass gone, charred black; one in five still glowing
    if (wn.dyn) burnOut(wn.c);          // a real sash: the glass is simply gone, you see the charred room through it
    else {
      const v = new THREE.Mesh(geo, blackMat);
      v.scale.set(wn.w, wn.h, 1); v.position.copy(wn.c).addScaledVector(wn.n, 0.012); v.lookAt(_v.copy(v.position).add(wn.n));
      batch(v, wn.up); burntPane(wn.c);
    }
    if (r() < 0.12) {
      const em = emberMat.clone(); em.map = emberTex;
      const e = new THREE.Mesh(geo, em);
      e.scale.set(wn.w * 0.95, wn.h * 0.7, 1); e.position.copy(wn.c).addScaledVector(wn.n, 0.02); e.position.y = wn.bottom + wn.h * 0.35;
      e.lookAt(_v.copy(e.position).add(wn.n)); e.userData.noAO = true; e.layers.set(2); e.renderOrder = 3;
      scene.add(e); if (wn.up) addUpper(wn.up, e);
      embers.push({ m: e, ph: r() * 10, k: 0.3 + r() * 0.3 });
    }
  });

  flush();

  // banners on the bars of windows the player sees from the yard (low storeys, not burnt), the first one facing the spawn
  const cands = wins.filter((wn, i) => !burnt.has(i) && wn.bottom < 8 && wn.bottom > 0.3)
    .sort((a, b) => (a.c.x ** 2 + (a.c.z + 12) ** 2) - (b.c.x ** 2 + (b.c.z + 12) ** 2));
  const taken = [];
  for (const wn of cands) {
    if (taken.length >= SLOGANS.length) break;
    if (taken.some((t) => t.c.distanceTo(wn.c) < 9)) continue;
    const k = taken.length; taken.push(wn);
    const bw = wn.w + 0.8, bh = wn.h * 0.95;
    const g = new THREE.PlaneGeometry(bw, bh, 14, 8);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: bannerTex(SLOGANS[k], k % 2 === 1), color: '#b3b0a7', roughness: 0.95, side: THREE.DoubleSide }));
    m.position.copy(wn.c).addScaledVector(wn.n, 0.3); m.position.y = wn.bottom + wn.h - bh / 2 + 0.05;
    m.lookAt(_v.copy(m.position).add(wn.n));
    m.castShadow = false; m.receiveShadow = true; m.userData.noAO = true; m.layers.set(2);
    scene.add(m); if (wn.up) addUpper(wn.up, m);
    cloth(g, m, 0.05, 0.05);
  }
  // knotted bedsheets hanging from a few upper windows (the escape ropes of the night)
  const high = wins.filter((wn) => wn.bottom > 6).sort(() => r() - 0.5).slice(0, 5);
  const sheetTex = canvasTex(64, 512, (x, w, h) => {
    x.fillStyle = '#e8e3d6'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(70,64,52,${r() * 0.12})`; x.fillRect(r() * w, r() * h, 1 + r() * 10, 2 + r() * 20); }
    for (let y = 90; y < h; y += 110 + r() * 40) { x.fillStyle = 'rgba(60,56,48,.22)'; x.fillRect(0, y, w, 8); }   // creases
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(40,36,30,0)'); g.addColorStop(1, 'rgba(40,36,30,.45)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  for (const wn of high) {
    const L = Math.min(wn.bottom - 0.3, 5 + r() * 6);
    // twisted into a rope: gathered thin at every knot, slack in between
    const g = new THREE.CylinderGeometry(1, 1, L, 7, Math.ceil(L * 9), true); g.translate(0, -L / 2, 0);
    const gp = g.attributes.position, ph = r() * 6;
    for (let i = 0; i < gp.count; i++) {
      const y = gp.getY(i), f = ((-y / 1.15 + ph) % 1 + 1) % 1, k = Math.min(f, 1 - f) * 1.15;      // k: metres from the nearest knot
      const rad = k < 0.07 ? 0.105 : 0.05 + 0.075 * Math.sin(Math.min(1, (k - 0.06) / 0.5) * Math.PI / 2) * (0.85 + 0.15 * Math.sin(y * 21));
      const a = Math.atan2(gp.getZ(i), gp.getX(i)) + y * 2.6, fold = 1 + 0.18 * Math.sin(a * 3 + y * 5);
      gp.setX(i, Math.cos(a) * rad * fold); gp.setZ(i, Math.sin(a) * rad * fold * 0.75);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: sheetTex, color: '#ffffff', roughness: 1, side: THREE.DoubleSide }));
    m.position.copy(wn.c).addScaledVector(wn.n, 0.42).addScaledVector(wn.right, (r() - 0.5) * wn.w * 0.6); m.position.y = wn.bottom + 0.1;
    m.lookAt(_v.copy(m.position).add(wn.n));
    m.castShadow = false; m.receiveShadow = true; m.userData.noAO = true; m.layers.set(2);
    scene.add(m); if (wn.up) addUpper(wn.up, m);
    cloth(g, m, 0.14, 0.12);
  }

  const pieces = debris(wins, burnt);
  mist(0, -2, 26, 34);
  mist(50, 20, 40, 24);
  return { windows: wins.length, burnt: burnt.size, banners: taken.length, debris: pieces };
}

let time = 0, clothFrame = 0;
export function updateRiot(dt) {
  if (dt < 1e-4) return;
  time += dt;
  clothFrame++;
  const camPos = camera?.position;
  for (const c of cloths) {
    if (c.mesh && !c.mesh.visible) continue;
    const d2 = camPos && c.mesh ? camPos.distanceToSquared(c.mesh.position) : 0;
    if (d2 > 2304) continue;                          // > 48 m: too far for cloth ripple
    const step = d2 > 576 ? 4 : 2;                    // > 24 m: every 4th frame; near: every 2nd
    if (clothFrame % step !== 0) continue;
    const P = c.geo.attributes.position, b = c.base;
    for (let i = 0; i < P.count; i++) {
      const x = b[i * 3], y = b[i * 3 + 1], hang = (c.top - y) / c.span;
      const w = Math.sin(time * 1.7 + c.ph + y * 1.3 + x * 2.0) * 0.6 + Math.sin(time * 3.1 + c.ph * 2 + x * 5.0 + y * 3.0) * 0.4;
      P.setZ(i, b[i * 3 + 2] + (w * c.amp + c.belly) * hang);
    }
    P.needsUpdate = true;
    if (d2 <= 576 && (clothFrame & 3) === 0) c.geo.computeVertexNormals();
  }
  for (const e of embers) {
    const f = 0.6 + Math.sin(time * 2.3 + e.ph) * 0.2 + Math.sin(time * 7.1 + e.ph * 3) * 0.12 + Math.sin(time * 0.6 + e.ph) * 0.15;
    e.m.material.opacity = e.k * f;
  }
  for (const m of mists) {
    m.m.position.x = m.x0 + Math.sin(time * 0.05 * m.v + m.ph) * 6;
    m.m.position.z = m.z0 + Math.cos(time * 0.04 * m.v + m.ph) * 4;
    m.m.material.opacity = m.o * (0.75 + 0.25 * Math.sin(time * 0.2 + m.ph));
  }
}
