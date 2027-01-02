// Leopoldovská vzbura — the standby room of the prologue (level-prolog.html): the room itself, its furniture and the Tesla
// TV set with the evening news it shows. Builds into `room` without touching the scene, so the prologue (src/prolog.js)
// and the asset preview in the admin (tuner.html, „Ladenie“) use the very same objects.
import { THREE, canvasTex } from './core.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeShield, makeBaton } from './squad_gear.js';
import { kitProp } from './kit.js';
const dutyCap = () => kitProp('cap', { crown: '#5b5f4c', band: '#4c5040' }, { dirt: 0.15 });

const V = (x, y, z) => new THREE.Vector3(x, y, z);
let seed = 2703; export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const std = (color, roughness = 0.85, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
export const ROOM = { x0: -4, x1: 4, z0: -3, z1: 3, h: 2.9 };

/* ───────────── PBR from canvases: a colour map, a height map turned into a normal map, roughness (G) / metalness (B) ───────────── */
const cnv = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };
const ctex = (c, srgb = true, rep) => {
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
};
function normalTex(hc, k = 2, rep) {                              // Sobel over the red channel of a height canvas
  const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  return ctex(cnv(w, h, (x) => {
    const id = x.createImageData(w, h), d = id.data, H = (a, b) => src[(((b + h) % h) * w + ((a + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
      const dx = H(i + 1, y - 1) + 2 * H(i + 1, y) + H(i + 1, y + 1) - H(i - 1, y - 1) - 2 * H(i - 1, y) - H(i - 1, y + 1);
      const dy = H(i - 1, y + 1) + 2 * H(i, y + 1) + H(i + 1, y + 1) - H(i - 1, y - 1) - 2 * H(i, y - 1) - H(i + 1, y - 1);
      const nx = -dx * k, ny = dy * k, l = Math.hypot(nx, ny, 1), o = (y * w + i) * 4;
      d[o] = (nx / l * 0.5 + 0.5) * 255; d[o + 1] = (ny / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
    }
    x.putImageData(id, 0, 0);
  }), false, rep);
}
const blob = (x, cx, cy, r, rgb, a) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); };
const pbr = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, ...o });   // with an ORM map: roughness/metalness come from it

/* ───────────── Textures ───────────── */
const wallTex = canvasTex(512, 512, (x, w, h) => {            // oil-paint dado (olive) to 1.5 m, distemper (cream) above
  const cut = h * (1 - 1.5 / ROOM.h);
  x.fillStyle = '#d9d0b6'; x.fillRect(0, 0, w, cut);
  x.fillStyle = '#5f6b4b'; x.fillRect(0, cut, w, h - cut);
  x.fillStyle = '#2e3423'; x.fillRect(0, cut - 3, w, 4);
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '60,50,30' : '255,250,235'},${rnd() * 0.06})`; x.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 5, 1 + rnd() * 5); }
  for (let i = 0; i < 14; i++) { const a = rnd() * w; const g = x.createLinearGradient(a, 0, a, cut); g.addColorStop(0, 'rgba(90,70,40,.0)'); g.addColorStop(1, 'rgba(90,70,40,.12)'); x.fillStyle = g; x.fillRect(a, cut * 0.3, 2 + rnd() * 6, cut * 0.7); }
  for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(20,22,14,${0.1 + rnd() * 0.2})`; x.fillRect(rnd() * w, cut + rnd() * (h - cut), 2 + rnd() * 12, 1 + rnd() * 3); }
});
wallTex.wrapS = THREE.RepeatWrapping;
const floorTex = canvasTex(1024, 1024, (x, w, h) => {         // marbled PVC tiles of the 80s (ox-blood and grey), each laid at 90° to its neighbour, waxed, worn into a path
  const n = 8, s = w / n;
  let fs = 91; const fr = () => ((fs = (fs * 16807) % 2147483647) - 1) / 2147483646;   // its own stream: the shared rnd() lays out the room
  for (let i = 0; i < 18000; i++) rnd();                         // (and the room must stay where it was: burn what the old texture drew)
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const red = (i + j) % 2, X = i * s, Y = j * s;
    x.save(); x.beginPath(); x.rect(X, Y, s, s); x.clip();
    x.fillStyle = red ? '#55291f' : '#4a4943'; x.fillRect(X, Y, s, s);
    x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,250,235'},${Math.random() * 0.06})`; x.fillRect(X, Y, s, s);   // each tile a slightly different batch (Math.random: fr() lays out the room)
    // the marbling: soft wandering veins, all one way within a tile, turned 90° tile to tile
    const vert = (i + j * 3) % 2;
    for (let k = 0; k < 16; k++) {
      const light = fr() < 0.55, a = 0.04 + fr() * 0.09;
      x.strokeStyle = light ? (red ? `rgba(150,85,70,${a})` : `rgba(185,182,170,${a})`) : `rgba(20,14,10,${a})`;
      x.lineWidth = 1 + fr() * 5; x.beginPath();
      let u = fr() * s, v = -10; x.moveTo(vert ? X + u : X + v, vert ? Y + v : Y + u);
      for (let t = 0; t < 8; t++) { v += s / 6; u += (fr() - 0.5) * 22; vert ? x.lineTo(X + u, Y + v) : x.lineTo(X + v, Y + u); }
      x.stroke();
    }
    for (let k = 0; k < 140; k++) { x.fillStyle = `rgba(${fr() < 0.5 ? '15,10,8' : red ? '160,95,80' : '190,186,175'},${0.1 + fr() * 0.15})`; x.fillRect(X + fr() * s, Y + fr() * s, 1 + fr() * 2, 1 + fr() * 2); }   // chips of filler
    x.restore();
    x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(X, Y, s, 2); x.fillRect(X, Y, 2, s);                       // the joints, black with old wax and dirt
    if (fr() < 0.12) { x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(X + (fr() < 0.5 ? 0 : s - 3), Y, 3, s); }   // a lifted edge collecting grime
  }
  for (let i = 0; i < 160; i++) {                                // heel scuffs: short dark curved marks
    x.strokeStyle = `rgba(10,8,6,${0.15 + fr() * 0.25})`; x.lineWidth = 1 + fr() * 2; x.beginPath();
    const cx = fr() * w, cy = fr() * h, r = 6 + fr() * 18, a0 = fr() * 6.28; x.arc(cx, cy, r, a0, a0 + 0.4 + fr() * 0.8); x.stroke();
  }
  // years of waxing and walking: dull grey-brown in the middle of the room, darker grime along the edges of the repeat
  const g = x.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, w * 0.55); g.addColorStop(0, 'rgba(120,110,95,.16)'); g.addColorStop(0.7, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.12)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
});
floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(8 / 2.4, 6 / 2.4);   // 30 × 30 cm PVC tiles (8 to a 2.4 m repeat), not 50 cm
export const woodTex = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#8a6a48'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { x.strokeStyle = `rgba(${rnd() < 0.5 ? '60,40,20' : '170,130,90'},${0.1 + rnd() * 0.2})`; x.beginPath(); const y = rnd() * h; x.moveTo(0, y); x.bezierCurveTo(w * 0.3, y + rnd() * 8 - 4, w * 0.6, y + rnd() * 8 - 4, w, y + rnd() * 6 - 3); x.stroke(); }
});
const calTex = canvasTex(128, 160, (x, w, h) => {
  x.fillStyle = '#efe9da'; x.fillRect(0, 0, w, h); x.fillStyle = '#9a2a20'; x.fillRect(0, 0, w, 30);
  x.fillStyle = '#fff'; x.font = 'bold 15px monospace'; x.textAlign = 'center'; x.fillText('MAREC 1990', w / 2, 21);
  x.fillStyle = '#222'; x.font = '10px monospace';
  for (let d = 1; d <= 31; d++) { const c = (d + 3) % 7, r = Math.floor((d + 3) / 7); x.fillStyle = d === 27 ? '#9a2a20' : c === 6 ? '#9a2a20' : '#222'; x.fillText(String(d), 12 + c * 17, 50 + r * 20); if (d < 27) { x.strokeStyle = 'rgba(30,30,30,.6)'; x.beginPath(); x.moveTo(6 + c * 17, 44 + r * 20); x.lineTo(18 + c * 17, 52 + r * 20); x.stroke(); } }
  x.strokeStyle = '#9a2a20'; x.lineWidth = 2; x.beginPath(); x.arc(12 + 3 * 17 + 1 + 17, 46 + 4 * 20, 9, 0, 7); x.stroke();
});
// a typewriter: Courier, each letter struck a little higher or lower and harder or softer, the ribbon fading (Math.random: rnd() lays out the room)
function typed(x, text, X, Y, size, bold = false) {
  x.font = `${bold ? 'bold ' : ''}${size}px "Courier New", Courier, monospace`;
  const cw = x.measureText('M').width, col = x.fillStyle;
  [...text].forEach((ch, i) => { x.globalAlpha = 0.62 + Math.random() * 0.38; x.fillText(ch, X + i * cw + (Math.random() - 0.5) * 0.5, Y + (Math.random() - 0.5) * 0.9); });
  x.globalAlpha = 1; x.fillStyle = col;
}
const boardTex = canvasTex(512, 320, (x, w, h) => {          // cork board: duty roster, a map of the prison, a memo
  x.fillStyle = '#9b7a50'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 4000; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '60,40,20' : '200,170,120'},${rnd() * 0.25})`; x.fillRect(rnd() * w, rnd() * h, 2, 2); }
  x.fillStyle = '#ece6d4'; x.fillRect(24, 22, 150, 200); x.fillStyle = '#2a2a33'; typed(x, 'ROZPIS SLUŽIEB', 34, 44, 12, true);
  for (let i = 0; i < 14; i++) typed(x, `${String(i + 13).padStart(2, '0')}.3.  ${['Kňazovič', 'Bajza', 'Štefko', 'Mráz', 'Kollár', 'Daniš', 'Hudec'][i % 7]}`, 34, 64 + i * 11, 9);
  x.fillStyle = '#d9d1bd'; x.fillRect(196, 18, 196, 170);
  x.strokeStyle = '#5b4a32'; x.lineWidth = 2; x.beginPath(); for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + k * Math.PI / 3; x.lineTo(294 + Math.cos(a) * 70, 104 + Math.sin(a) * 70); } x.closePath(); x.stroke();
  x.fillStyle = '#b8312a'; x.fillRect(278, 92, 32, 22); x.fillStyle = '#2a2116'; x.font = 'bold 10px monospace'; x.fillText('LEOPOLDOV', 262, 36); x.font = '8px monospace'; x.fillText('br. VIII', 300, 162);
  x.fillStyle = '#f3efe2'; x.fillRect(408, 30, 86, 110); x.fillStyle = '#2a2a33'; typed(x, 'POHOTOVOSŤ', 414, 46, 9, true);
  ['Odchod: 28.3.', 'nástup 5:00', 'výstroj:', 'obušok, štít,', 'plyn. maska', 'ZBRANE NIE'].forEach((t, i) => typed(x, t, 414, 62 + i * 12, 8));
  for (const [a, b] of [[98, 26], [294, 22], [450, 34]]) { x.fillStyle = '#c22'; x.beginPath(); x.arc(a, b, 4, 0, 7); x.fill(); }
});
const newsTex = canvasTex(256, 180, (x, w, h) => {
  x.fillStyle = '#e4ddc8'; x.fillRect(0, 0, w, h); x.fillStyle = '#1b1b1b'; x.font = 'bold 22px serif'; x.fillText('VEČERNÍK', 10, 26);
  x.fillRect(10, 32, w - 20, 2); x.font = 'bold 13px serif'; x.fillText('Leopoldov: rokovania', 10, 52); x.fillText('pokračujú', 10, 67);
  x.font = '8px serif'; for (let i = 0; i < 12; i++) x.fillRect(10 + (i % 2) * 124, 78 + Math.floor(i / 2) * 15, 110 - rnd() * 20, 2);
});

/* ───────────── The room ───────────── */
export const room = new THREE.Group();
const add = (geo, mat, x, y, z, ry = 0, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = cast; m.receiveShadow = true; room.add(m); return m; };
const box = (w, h, d, mat, x, y, z, ry = 0, cast = true) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, ry, cast);
export const colliders = [];                                          // axis-aligned boxes (x0, z0, x1, z1) the player can't walk into
const block = (x0, z0, x1, z1) => colliders.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]);

const floorMat = std('#b4ada2', 0.68, 0, { map: floorTex });     // waxed PVC: a soft satin sheen, not a polished checkerboard
add(new THREE.PlaneGeometry(8, 6).rotateX(-Math.PI / 2), floorMat, 0, 0, 0, 0, false);
add(new THREE.PlaneGeometry(8, 6).rotateX(Math.PI / 2), std('#cfc8b4', 0.95), 0, ROOM.h, 0, 0, false);
function wall(len, cx, cz, ry, rep) {
  const t = wallTex.clone(); t.needsUpdate = true; t.repeat.set(rep, 1);
  return add(new THREE.PlaneGeometry(len, ROOM.h), std('#ffffff', 0.8, 0, { map: t }), cx, ROOM.h / 2, cz, ry, false);
}
wall(8, 0, ROOM.z0, 0, 3);                                     // south (notice board)
wall(6, ROOM.x1, 0, -Math.PI / 2, 2);                          // east (lockers)
// skirting board all round (8 cm, brown oil paint over wood), broken at the door: the floor doesn't just stop at a hard line
{
  const sk = std('#4a3a2c', 0.5, 0), H = 0.08, T = 0.016, X0 = ROOM.x0, X1 = ROOM.x1, Z0 = ROOM.z0, Z1 = ROOM.z1;
  box(X1 - X0, H, T, sk, 0, H / 2, Z0 + T / 2, 0, false);
  box(X1 - X0, H, T, sk, 0, H / 2, Z1 - T / 2, 0, false);
  box(T, H, Z1 - Z0, sk, X1 - T / 2, H / 2, 0, 0, false);
  box(T, H, -2.32 - Z0, sk, X0 + T / 2, H / 2, (Z0 - 2.32) / 2, 0, false);
  box(T, H, Z1 + 1.28, sk, X0 + T / 2, H / 2, (Z1 - 1.28) / 2, 0, false);
}
/* ───────────── The window: a box window (kastlové okno) — a deep plastered reveal, an inner and an outer pair of painted
   casements with a fanlight, real glass that mirrors the room and lets the street through; under it a cast-iron radiator.
   Outside: a wet street, a sodium lamp, a bare March tree and the housing blocks across, their windows lit. ───────────── */
function buildWindow() {
  const X0 = -3.2, X1 = -1.6, Y0 = 0.95, Y1 = 2.25, D = 0.38, XC = (X0 + X1) / 2, Z = ROOM.z1;
  // the reveal: old distemper, greyed where hands and the rain got at it
  const revC = cnv(256, 256, (x, w, h) => { x.fillStyle = '#d4cab0'; x.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) blob(x, rnd() * w, rnd() * h, 2 + rnd() * 14, rnd() < 0.6 ? '90,80,60' : '255,250,235', 0.05); for (let i = 0; i < 6; i++) blob(x, rnd() * w, h * (0.7 + rnd() * 0.3), 30 + rnd() * 40, '70,64,50', 0.12); });
  const revH = cnv(256, 256, (x, w, h) => { x.fillStyle = '#808080'; x.fillRect(0, 0, w, h); for (let i = 0; i < 1400; i++) blob(x, rnd() * w, rnd() * h, 1 + rnd() * 6, rnd() < 0.5 ? '0,0,0' : '255,255,255', 0.25); });
  const plaster = std('#ffffff', 0.92, 0, { map: ctex(revC), normalMap: normalTex(revH, 1.2) });
  const rv = (w, h, x, y, z, rx, ry) => { const m = add(new THREE.PlaneGeometry(w, h), plaster, x, y, z, 0, false); m.rotation.set(rx, ry, 0, 'YXZ'); return m; };
  rv(D, Y1 - Y0, X0, (Y0 + Y1) / 2, Z + D / 2, 0, Math.PI / 2);
  rv(D, Y1 - Y0, X1, (Y0 + Y1) / 2, Z + D / 2, 0, -Math.PI / 2);
  rv(X1 - X0, D, XC, Y1, Z + D / 2, Math.PI / 2, 0);
  rv(X1 - X0, D, XC, Y0, Z + D / 2, -Math.PI / 2, 0);
  // oil-painted wood: yellowed white, brush marks, chips down to grey wood and old paint
  const paintC = cnv(256, 256, (x, w, h) => {
    x.fillStyle = '#e6dfcc'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '150,135,100' : '255,252,240'},${rnd() * 0.08})`; x.fillRect(0, rnd() * h, w, 1 + rnd() * 2); }
    for (let i = 0; i < 26; i++) { const cx = rnd() * w, cy = rnd() * h, r = 1 + rnd() * 4; x.fillStyle = '#8f8a7c'; x.beginPath(); x.ellipse(cx, cy, r * 1.6, r, rnd() * 3, 0, 7); x.fill(); }
    for (let i = 0; i < 30; i++) blob(x, rnd() * w, rnd() * h, 10 + rnd() * 30, '120,105,70', 0.08);
  });
  const paintH = cnv(256, 256, (x, w, h) => {
    x.fillStyle = '#808080'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 220; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rnd() * 0.18})`; x.fillRect(0, rnd() * h, w, 1 + rnd() * 2); }
  });
  const paint = std('#ffffff', 0.38, 0, { map: ctex(paintC, true, [1, 3]), normalMap: normalTex(paintH, 2.5, [1, 3]) });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#9fb0aa', metalness: 0, roughness: 0.04, transparent: true, opacity: 0.14, depthWrite: false, envMapIntensity: 2.2, clearcoat: 1, clearcoatRoughness: 0.05 });   // (no transmission pass: it would render the room twice)
  const brass = std('#8a7a4e', 0.32, 0.85);
  const W = new THREE.Group(); room.add(W);
  const bx = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; W.add(o); return o; };
  const sash = (x0, x1, y0, y1, z, p = 0.048, d = 0.042) => {    // one casement: stiles, rails (the bottom one deeper), putty, glass
    bx(p, y1 - y0, d, paint, x0 + p / 2, (y0 + y1) / 2, z); bx(p, y1 - y0, d, paint, x1 - p / 2, (y0 + y1) / 2, z);
    bx(x1 - x0 - 2 * p, p, d, paint, (x0 + x1) / 2, y1 - p / 2, z); bx(x1 - x0 - 2 * p, p * 1.45, d, paint, (x0 + x1) / 2, y0 + p * 0.725, z);
    const gw = x1 - x0 - 2 * p, gh = y1 - y0 - 2.45 * p, gy = y0 + p * 1.45 + gh / 2;
    const g = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), glass); g.position.set((x0 + x1) / 2, gy, z); g.rotation.y = Math.PI; W.add(g);
    for (const [w, h, x, y] of [[gw, 0.008, (x0 + x1) / 2, gy - gh / 2 + 0.004], [gw, 0.008, (x0 + x1) / 2, gy + gh / 2 - 0.004], [0.008, gh, x0 + p + 0.004, gy], [0.008, gh, x1 - p - 0.004, gy]]) bx(w, h, 0.012, paint, x, y, z - d / 2 + 0.004);
  };
  const casement = (z, handles) => {                               // the fixed frame, mullion and transom, two casements, the fanlight
    const f = 0.055, d = 0.06, T = 1.86;
    bx(f, Y1 - Y0, d, paint, X0 + f / 2, (Y0 + Y1) / 2, z); bx(f, Y1 - Y0, d, paint, X1 - f / 2, (Y0 + Y1) / 2, z);
    bx(X1 - X0, f, d, paint, XC, Y1 - f / 2, z); bx(X1 - X0, f, d, paint, XC, Y0 + f / 2, z);
    bx(X1 - X0 - 2 * f, 0.05, d, paint, XC, T, z); bx(0.05, T - Y0 - f, d, paint, XC, (T + Y0 + f) / 2 - 0.0, z);
    const sz = z - (handles ? 0.018 : -0.018);
    sash(X0 + f, XC - 0.025, Y0 + f, T - 0.025, sz); sash(XC + 0.025, X1 - f, Y0 + f, T - 0.025, sz);
    sash(X0 + f, X1 - f, T + 0.025, Y1 - f, sz, 0.04);
    if (handles) for (const s of [-1, 1]) {                       // the lever handles, turned down = shut
      const hx = XC + s * 0.05, hz = sz - 0.03;
      bx(0.022, 0.075, 0.006, brass, hx, 1.36, hz + 0.008);
      const lev = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.085, 10), brass); lev.position.set(hx, 1.33, hz - 0.012); lev.rotation.z = s * 0.12; lev.castShadow = true; W.add(lev);
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.022, 10).rotateX(Math.PI / 2), brass); sp.position.set(hx, 1.372, hz - 0.004); W.add(sp);
    }
  };
  casement(Z + 0.06, true);
  casement(Z + D - 0.07, false);
  // the inner sill: a painted board, a heavy glass ashtray with Bajza's ends, a box of matches
  const sillC = cnv(256, 64, (x, w, h) => { x.fillStyle = '#d6cdb6'; x.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { x.strokeStyle = `rgba(110,90,60,${0.12 + rnd() * 0.15})`; x.lineWidth = 1.5; x.beginPath(); x.arc(rnd() * w, rnd() * h, 6 + rnd() * 6, 0, 7); x.stroke(); } for (let i = 0; i < 40; i++) blob(x, rnd() * w, rnd() * h, 4 + rnd() * 10, '90,75,50', 0.08); });
  bx(X1 - X0 + 0.24, 0.035, 0.2, std('#ffffff', 0.45, 0, { map: ctex(sillC) }), XC, Y0 - 0.0175 + 0.002, Z - 0.03);
  const ash = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.055, 0.03, 24), new THREE.MeshPhysicalMaterial({ color: '#b9c8c2', roughness: 0.06, transparent: true, opacity: 0.55, clearcoat: 1 }));
  ash.position.set(-1.92, Y0 + 0.017, Z - 0.05); W.add(ash);
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.025 + rnd() * 0.012, 8), std(i % 2 ? '#e9e2d0' : '#c8a46a', 0.8)); b.position.set(-1.92 + (rnd() - 0.5) * 0.06, Y0 + 0.034, Z - 0.05 + (rnd() - 0.5) * 0.06); b.rotation.set(Math.PI / 2 + (rnd() - 0.5) * 0.4, 0, rnd() * 3); W.add(b); }
  const mt = cnv(64, 32, (x) => { x.fillStyle = '#c23a28'; x.fillRect(0, 0, 64, 32); x.fillStyle = '#f2e6c8'; x.fillRect(4, 6, 56, 20); x.fillStyle = '#1d1d1d'; x.font = 'bold 11px sans-serif'; x.fillText('ZÁPALKY', 8, 21); });
  const mb = bx(0.05, 0.012, 0.036, std('#ffffff', 0.8, 0, { map: ctex(mt) }), -2.04, Y0 + 0.008, Z - 0.07); mb.rotation.y = 0.4;
  // cast-iron sectional radiator: two columns a section, glossy cream enamel gone grubby, a valve and its pipes
  const radC = cnv(64, 256, (x, w, h) => { x.fillStyle = '#e4ddc8'; x.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) blob(x, rnd() * w, rnd() * h, 3 + rnd() * 12, '110,95,70', 0.1); const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(90,70,40,.25)'); g.addColorStop(0.2, 'rgba(90,70,40,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
  const radM = std('#ffffff', 0.3, 0.05, { map: ctex(radC) });
  const col = new THREE.CapsuleGeometry(0.021, 0.44, 4, 12), RZ = Z - 0.11, n = 11;
  for (let i = 0; i < n; i++) for (const dz of [-0.026, 0.026]) { const c = new THREE.Mesh(col, radM); c.position.set(-2.93 + i * 0.106, 0.47, RZ + dz); c.castShadow = c.receiveShadow = true; W.add(c); }
  for (const y of [0.25, 0.69]) for (const dz of [-0.026, 0.026]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, (n - 1) * 0.106 + 0.06, 14).rotateZ(Math.PI / 2), radM); c.position.set(-2.93 + (n - 1) * 0.053, y, RZ + dz); W.add(c); }
  const pipe = std('#cfc8b4', 0.4, 0.3);
  const pp = (w, h, d, x, y, z) => bx(w, h, d, pipe, x, y, z);
  pp(0.12, 0.024, 0.024, -1.79, 0.69, RZ); pp(0.024, 0.69, 0.024, -1.72, 0.345, RZ);
  pp(0.1, 0.024, 0.024, -3.04, 0.25, RZ); pp(0.024, 0.25, 0.024, -3.08, 0.125, RZ);
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 12), brass); valve.position.set(-1.79, 0.73, RZ); W.add(valve);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 6, 16), std('#2a2724', 0.5)); wheel.rotation.x = Math.PI / 2; wheel.position.set(-1.79, 0.76, RZ); W.add(wheel);
  // outside, far: the street and the blocks across it, drawn as seen from the window (horizon at eye height)
  const far = cnv(1024, 512, (x, w, h) => {
    const sky = x.createLinearGradient(0, 0, 0, h * 0.62); sky.addColorStop(0, '#05070c'); sky.addColorStop(0.6, '#141720'); sky.addColorStop(1, '#3a2a1c'); x.fillStyle = sky; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) blob(x, rnd() * w, h * (0.15 + rnd() * 0.3), 80 + rnd() * 120, '40,36,40', 0.25);   // low cloud lit from below
    const block = (bx0, bw, top, base, floors, cols, shade) => {                                   // a panel block: storeys of windows, balconies
      x.fillStyle = shade; x.fillRect(bx0, top, bw, base - top);
      const fh = (base - top) / floors, cw = bw / cols;
      for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) {
        const wx = bx0 + c * cw + cw * 0.2, wy = top + f * fh + fh * 0.28, r = rnd();
        x.fillStyle = r < 0.22 ? (rnd() < 0.8 ? `rgb(${200 + rnd() * 40},${150 + rnd() * 40},${70 + rnd() * 30})` : `rgb(${90 + rnd() * 40},${120 + rnd() * 40},${190 + rnd() * 40})`) : r < 0.3 ? '#2a2420' : '#0b0c0e';
        x.fillRect(wx, wy, cw * 0.6, fh * 0.48);
        if (r < 0.22) blob(x, wx + cw * 0.3, wy + fh * 0.24, cw * 0.7, '255,190,110', 0.08);
      }
      for (let f = 1; f < floors; f++) { x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(bx0, top + f * fh - 1, bw, 2); }
    };
    block(-20, 420, 40, 330, 12, 14, '#15161a'); block(520, 380, 70, 336, 11, 12, '#121317'); block(380, 170, 150, 340, 7, 5, '#0f1013');
    x.fillStyle = '#0a0a0b'; x.fillRect(0, 335, w, 40);                                             // the low wall and pavement across
    const st = x.createLinearGradient(0, 360, 0, h); st.addColorStop(0, '#16120e'); st.addColorStop(1, '#2a2016'); x.fillStyle = st; x.fillRect(0, 372, w, h - 372);   // wet asphalt
    for (const lx of [150, 610, 960]) {                                                           // sodium lamps along the street, their pools and streaks
      x.fillStyle = '#18181a'; x.fillRect(lx - 2, 230, 4, 140); x.fillRect(lx - 2, 230, 26, 3);
      blob(x, lx + 24, 236, 60, '255,170,80', 0.55); blob(x, lx + 24, 236, 14, '255,225,170', 0.95);
      blob(x, lx + 24, 400, 90, '255,150,60', 0.22); x.fillStyle = 'rgba(255,170,80,.18)'; x.fillRect(lx + 20, 380, 8, 130);
    }
    x.fillStyle = '#0d0e10'; x.beginPath(); x.moveTo(300, 392); x.lineTo(318, 376); x.lineTo(372, 374); x.lineTo(392, 390); x.lineTo(400, 404); x.lineTo(292, 404); x.fill();   // a parked car
    x.fillStyle = 'rgba(255,180,100,.25)'; x.fillRect(322, 379, 46, 3);
    const fog = x.createLinearGradient(0, 260, 0, 420); fog.addColorStop(0, 'rgba(70,58,44,0)'); fog.addColorStop(0.6, 'rgba(70,58,44,.28)'); fog.addColorStop(1, 'rgba(70,58,44,0)'); x.fillStyle = fog; x.fillRect(0, 260, w, 160);
  });
  const farM = new THREE.MeshBasicMaterial({ map: ctex(far), fog: false });
  add(new THREE.PlaneGeometry(26, 13), farM, XC - 1.5, 1.6 - 6.5 + 13 * 0.62, Z + 10, Math.PI, false).castShadow = false;
  // outside, near: a bare tree and the lamp post in front of the house (they slide against the blocks as you move)
  const near = cnv(512, 512, (x, w, h) => {
    x.clearRect(0, 0, w, h); x.strokeStyle = '#050505'; x.lineCap = 'round';
    const br = (a, b, ang, len, wd, d) => { if (d > 7 || len < 4) return; const c = a + Math.cos(ang) * len, e = b - Math.sin(ang) * len; x.lineWidth = wd; x.beginPath(); x.moveTo(a, b); x.lineTo(c, e); x.stroke(); for (let k = 0; k < 2 + (rnd() < 0.4); k++) br(c, e, ang + (rnd() - 0.5) * 1.3, len * (0.62 + rnd() * 0.18), wd * 0.66, d + 1); };
    br(120, 512, Math.PI / 2 + 0.12, 150, 16, 0);
    x.fillStyle = '#060606'; x.fillRect(300, 136, 7, 376); x.fillRect(250, 136, 57, 6); x.fillRect(244, 136, 14, 9);
  });
  const nearM = new THREE.MeshBasicMaterial({ map: ctex(near), transparent: true, depthWrite: false, fog: false });
  add(new THREE.PlaneGeometry(7, 7), nearM, -2.6, 1.2, Z + 3.4, Math.PI, false).castShadow = false;
  const glowT = cnv(128, 128, (x) => { blob(x, 64, 64, 64, '255,170,80', 0.9); blob(x, 64, 64, 14, '255,230,190', 1); });
  const glow = new THREE.MeshBasicMaterial({ map: ctex(glowT), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
  add(new THREE.PlaneGeometry(1.4, 1.4), glow, -2.6 + 3.5 - (251 / 512) * 7, 1.2 + 3.5 - (144 / 512) * 7, Z + 3.35, Math.PI, false).castShadow = false;
}

// north wall with the window (x −3.2 … −1.6, y 0.95 … 2.25)
{
  const t = (len, cx, rep) => wall(len, cx, ROOM.z1, Math.PI, rep);
  t(0.8, -3.6, 0.3); t(5.6, 1.2, 2.1);
  const mat = std('#d9d0b6', 0.85);
  const piece = (x0, x1, y0, y1) => {                     // a bit of the north wall with the dado where it belongs
    const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 + uv.getX(i) * (x1 - x0)) / 2.67, (y0 + uv.getY(i) * (y1 - y0)) / ROOM.h);
    const t = wallTex.clone(); t.needsUpdate = true; t.repeat.set(1, 1);
    add(g, std('#ffffff', 0.8, 0, { map: t }), (x0 + x1) / 2, (y0 + y1) / 2, ROOM.z1, Math.PI, false);
  };
  piece(-3.2, -1.6, 0, 0.95); piece(-3.2, -1.6, 2.25, ROOM.h);
  buildWindow();
  // curtains as in any office of the time: a sheer net (záclona) across the window, heavy ochre drapes drawn to the
  // sides, all on a rod above the frame — cloth with pleats that run the whole drop and flare a little at the hem
  const rodY = 2.42, rodZ = ROOM.z1 - 0.13, rodM = std('#8b7a5c', 0.45, 0.5);
  add(new THREE.CylinderGeometry(0.011, 0.011, 3.0, 10).rotateZ(Math.PI / 2), rodM, -2.4, rodY, rodZ, 0, false);
  for (const x of [-3.9, -0.9]) { add(new THREE.SphereGeometry(0.022, 12, 8), rodM, x, rodY, rodZ, 0, false); add(new THREE.BoxGeometry(0.02, 0.05, 0.13), rodM, x + (x < -2.4 ? 0.06 : -0.06), rodY + 0.01, ROOM.z1 - 0.065, 0, false); }
  const drape = (x0, x1, bot, z, folds, amp, mat, rings = true) => {
    const top = rodY - 0.02, w = x1 - x0, h = top - bot, g = new THREE.PlaneGeometry(w, h, folds * 10, 10), pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) + w / 2) / w, v = (pos.getY(i) + h / 2) / h, a = amp * (1 + (1 - v) * 0.35);
      pos.setZ(i, Math.sin(u * folds * Math.PI * 2 + Math.sin(v * 3 + u * 9) * 0.25) * a + Math.sin(u * 37) * a * 0.12);
    }
    g.computeVertexNormals();
    const m = add(g, mat, (x0 + x1) / 2, (top + bot) / 2, z, Math.PI, false);
    if (rings) for (let k = 0; k <= folds * 2; k++) add(new THREE.TorusGeometry(0.018, 0.0035, 6, 14), rodM, x0 + (k / (folds * 2)) * w, rodY, rodZ, 0, false);
    return m;
  };
  const drapeTex = canvasTex(128, 256, (x, w, h) => {                                        // faded ochre rep with a woven stripe
    x.fillStyle = '#8a6a3a'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 2) { x.fillStyle = i % 32 < 4 ? 'rgba(60,40,18,.35)' : rnd() < 0.5 ? 'rgba(40,28,12,.08)' : 'rgba(255,230,180,.06)'; x.fillRect(i, 0, 1, h); }
    for (let i = 0; i < 1600; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '30,20,8' : '255,240,200'},${rnd() * 0.06})`; x.fillRect(rnd() * w, rnd() * h, 1, 2 + rnd() * 5); }
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,240,200,.06)'); g.addColorStop(1, 'rgba(0,0,0,.12)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  drapeTex.wrapS = THREE.RepeatWrapping; drapeTex.repeat.set(2, 1);
  const drapeM = std('#ffffff', 0.97, 0, { map: drapeTex, side: THREE.DoubleSide });
  drape(-3.85, -3.02, 0.98, ROOM.z1 - 0.15, 4, 0.028, drapeM);
  drape(-1.78, -0.95, 0.98, ROOM.z1 - 0.15, 4, 0.028, drapeM);
  const netTex = canvasTex(128, 128, (x, w, h) => {                                          // the net: a lace grid with little knots
    x.fillStyle = 'rgba(255,255,255,.3)'; x.fillRect(0, 0, w, h); x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth = 1;
    for (let i = 0; i <= w; i += 8) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke(); x.beginPath(); x.moveTo(0, i); x.lineTo(w, i); x.stroke(); }
    for (let i = 4; i < w; i += 16) for (let j = 4; j < h; j += 16) { x.fillStyle = 'rgba(255,255,255,.5)'; x.beginPath(); x.arc(i, j, 2, 0, 7); x.fill(); }
  });
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping; netTex.repeat.set(14, 12);
  const netM = new THREE.MeshStandardMaterial({ color: '#e9e6dc', roughness: 1, map: netTex, alphaMap: netTex, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });
  for (const [a, b] of [[-3.3, -2.47], [-2.33, -1.5]]) { const net = drape(a, b, 0.97, ROOM.z1 - 0.1, 5, 0.012, netM, false); net.castShadow = false; net.renderOrder = 2; }   // two halves, parted a hand's breadth
}
// the coat rail by the door: the caps hang there — nobody sits indoors with his cap on
{
  const hookM = std('#a29d90', 0.35, 0.8);
  box(0.022, 0.09, 1.35, std('#ffffff', 0.6, 0, { map: woodTex }), ROOM.x0 + 0.011, 1.72, 0.6, 0, false);
  for (let i = 0; i < 5; i++) {
    const z = 0.05 + i * 0.275;
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 8).rotateZ(Math.PI / 2), hookM, ROOM.x0 + 0.055, 1.71, z, 0, false);
    add(new THREE.SphereGeometry(0.009, 8, 6), hookM, ROOM.x0 + 0.09, 1.715, z, 0, false);
    if (i === 2) continue;
    // hung on the hook by the back of the band: the cap tips forward and down, peak and badge to the room
    // (crown-out it read as a dark ball from across the room)
    const cap = dutyCap(); cap.position.set(ROOM.x0 + 0.075, 1.6, z);
    cap.rotation.set(0.95 + (rnd() - 0.5) * 0.3, Math.PI / 2 + (rnd() - 0.5) * 0.35, (rnd() - 0.5) * 0.2, 'YXZ');
    cap.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    room.add(cap);
  }
}
// west wall with the door (z −2.25 … −1.35, up to 2.05)
{
  const t = (len, cz, rep) => wall(len, ROOM.x0, cz, Math.PI / 2, rep);
  t(0.75, -2.625, 0.3); t(4.35, 0.825, 1.6);
  add(new THREE.PlaneGeometry(0.9, ROOM.h - 2.05), std('#d9d0b6', 0.85), ROOM.x0, (ROOM.h + 2.05) / 2, -1.8, Math.PI / 2, false);
  add(new THREE.PlaneGeometry(0.9, 2.05), new THREE.MeshBasicMaterial({ color: '#111312' }), ROOM.x0 - 0.3, 1.025, -1.8, Math.PI / 2, false);   // the dark corridor
  const fr = std('#3f4a36', 0.5, 0.2);
  for (const [w, h, d, y, z] of [[0.1, 2.1, 0.06, 1.05, -2.27], [0.1, 2.1, 0.06, 1.05, -1.33], [0.1, 0.06, 1.0, 2.08, -1.8]]) box(w, h, d, fr, ROOM.x0 + 0.02, y, z, 0, false);
}
export const door = new THREE.Group(); door.position.set(ROOM.x0 + 0.02, 0, -2.25); room.add(door);   // hinge at the south jamb
{
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.03, 0.9), std('#5d6a4a', 0.55, 0.1)); m.position.set(0, 1.015, 0.45); m.castShadow = true; door.add(m);
  const h = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.13), std('#c9c6bd', 0.3, 0.9)); h.position.set(0.05, 1.0, 0.8); door.add(h);
}
// fluorescent fittings
export const tubeMat = std('#ffffff', 0.4, 0, { emissive: new THREE.Color('#f2f8ee'), emissiveIntensity: 3.2 });
export const tubeMat2 = tubeMat.clone();
// the surface-mounted twin-tube fitting of every 1980s office: a pressed-steel body of trapezoid section in white
// enamel gone ivory, its end plates, four white plastic lamp holders, and two bare round T8 tubes (26 mm) with aluminium
// end caps and the grey-black electrode bands an old tube gets at its ends. Body and holders merged; the tubes stay one
// mesh per material so prolog.js can still switch the second fitting off.
{
  const body = std('#cfc8b4', 0.55, 0.15), holder = std('#e6e1d3', 0.45, 0), capM = std('#b4b6b2', 0.35, 0.85), burnt = std('#3c3b38', 0.5, 0.1);
  const prof = new THREE.Shape([V(-0.11, 0, 0), V(0.11, 0, 0), V(0.085, -0.058, 0), V(-0.085, -0.058, 0)].map((v) => new THREE.Vector2(v.x, v.y)));
  for (const [x, z, m] of [[0.2, 0.3, tubeMat], [-2.6, -1.2, tubeMat2]]) {
    const y0 = ROOM.h, L = 1.3, parts = [], tubes = [], caps = [], bands = [];
    const shell = new THREE.ExtrudeGeometry(prof, { depth: L, bevelEnabled: false }); shell.rotateY(Math.PI / 2); shell.translate(-L / 2, 0, 0); parts.push(shell.toNonIndexed());
    for (const sx of [-1, 1]) {
      parts.push(new THREE.BoxGeometry(0.004, 0.06, 0.22).translate(sx * (L / 2 + 0.002), -0.029, 0).toNonIndexed());                        // end plates
      for (const sz of [-1, 1]) parts.push(new THREE.BoxGeometry(0.03, 0.05, 0.034).translate(sx * 0.605, -0.078, sz * 0.045).toNonIndexed());   // lamp holders
    }
    for (const sz of [-1, 1]) {
      const t = new THREE.CylinderGeometry(0.013, 0.013, 1.12, 14, 1, true); t.rotateZ(Math.PI / 2); t.translate(0, -0.085, sz * 0.045); tubes.push(t);
      for (const sx of [-1, 1]) {
        const c = new THREE.CylinderGeometry(0.0135, 0.0135, 0.025, 14); c.rotateZ(Math.PI / 2); c.translate(sx * 0.577, -0.085, sz * 0.045); caps.push(c);
        const k = new THREE.CylinderGeometry(0.0132, 0.0132, 0.035 + Math.random() * 0.03, 14, 1, true); k.rotateZ(Math.PI / 2); k.translate(sx * 0.545, -0.085, sz * 0.045); bands.push(k);
      }
    }
    const put = (list, mat, cast) => { const g = mergeGeometries(list); list.forEach((q) => q.dispose()); add(g, mat, x, y0, z, 0, cast); };
    put(parts.slice(0, 1), body, false); put(parts.slice(1), holder, false);
    put(tubes, m, false); put(caps, capM, false); put(bands, burnt, false);
  }
}

// table, chairs, things on the table
export const wood = std('#ffffff', 0.6, 0, { map: woodTex });
const steel = std('#3a3d3c', 0.5, 0.6);
export const TABLE = { x: 0.3, z: 0.7, w: 1.9, d: 0.9, h: 0.74 };
// a canteen table of the 1980s: a thin laminate (umakart) top with an aluminium edge strip, on a welded frame of painted
// square tube with black plastic foot caps, not a board on four sticks
const woodBoth = wood.clone(); woodBoth.side = THREE.DoubleSide;
const frameMat = std('#4a5247', 0.55, 0.35), alu = std('#b9bcb8', 0.32, 0.85), capMat = std('#141414', 0.7);
const tube = (a, b, r, mat, parent = room) => {                // a round tube from a to b
  const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), mat);
  m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.castShadow = m.receiveShadow = true; parent.add(m); return m;
};
{
  const T = TABLE, tTop = 0.022, y0 = T.h - tTop / 2;
  box(T.w, tTop, T.d, wood, T.x, y0 + 0.001, T.z);
  for (const sz of [-1, 1]) box(T.w + 0.006, 0.026, 0.004, alu, T.x, y0, T.z + sz * (T.d / 2 + 0.002), 0, false);
  for (const sx of [-1, 1]) box(0.004, 0.026, T.d + 0.006, alu, T.x + sx * (T.w / 2 + 0.002), y0, T.z, 0, false);
  const lx = T.w / 2 - 0.06, lz = T.d / 2 - 0.06, ay = T.h - tTop - 0.03;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(0.035, T.h - tTop - 0.02, 0.035, frameMat, T.x + sx * lx, (T.h - tTop - 0.02) / 2 + 0.02, T.z + sz * lz);
    box(0.04, 0.02, 0.04, capMat, T.x + sx * lx, 0.01, T.z + sz * lz, 0, false);
  }
  for (const sz of [-1, 1]) box(lx * 2, 0.05, 0.02, frameMat, T.x, ay, T.z + sz * lz);          // apron rails under the top
  for (const sx of [-1, 1]) box(0.02, 0.05, lz * 2, frameMat, T.x + sx * lx, ay, T.z);
}
block(TABLE.x - TABLE.w / 2 - 0.05, TABLE.z - TABLE.d / 2 - 0.05, TABLE.x + TABLE.w / 2 + 0.05, TABLE.z + TABLE.d / 2 + 0.05);
export function chair(x, z, ry) {
  // the bent-tube chair of every Czechoslovak office and canteen: two side frames of chromed-then-painted tube (front leg,
  // seat rail, back leg running on up into the backrest post), moulded plywood seat and a curved plywood back
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; room.add(g);
  const V = (a, b, c) => new THREE.Vector3(a, b, c), r = 0.011;
  for (const sx of [-0.2, 0.2]) {
    const fl = V(sx, 0.01, 0.2), fs = V(sx, 0.43, 0.19), bs = V(sx, 0.43, -0.18), bl = V(sx * 1.03, 0.01, -0.22), top = V(sx, 0.9, -0.25);
    tube(fl, fs, r, frameMat, g); tube(fs, bs, r, frameMat, g); tube(bl, bs, r, frameMat, g); tube(bs, top, r, frameMat, g);
    for (const f of [fl, bl]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 8), capMat); c.position.copy(f); g.add(c); }
  }
  tube(V(-0.2, 0.2, 0.19), V(0.2, 0.2, 0.19), r * 0.8, frameMat, g);                              // stretchers
  tube(V(-0.2, 0.2, -0.2), V(0.2, 0.2, -0.2), r * 0.8, frameMat, g);
  const p = (geo, a, b, c, rx = 0) => { const o = new THREE.Mesh(geo, wood); o.position.set(a, b, c); o.rotation.x = rx; o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  // seat: a thin moulded panel with a rolled front edge
  p(new THREE.BoxGeometry(0.42, 0.014, 0.38), 0, 0.447, 0.005);
  p(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 10).rotateZ(Math.PI / 2), 0, 0.44, 0.19);
  // back: a band of plywood curved around the sitter, leaning back with the posts
  const back = new THREE.CylinderGeometry(0.5, 0.5, 0.17, 16, 1, true, -0.44, 0.88);   // arc centred on +z …
  back.rotateY(Math.PI); back.translate(0, 0, 0.26);                                      // … turned to the back, its hollow toward the seat
  p(back, 0, 0.8, 0, -0.1).material = woodBoth;
  block(x - 0.25, z - 0.25, x + 0.25, z + 0.25);
}
const ashMat = std('#6c7c84', 0.2, 0.6), cupMat = std('#ece8de', 0.3);
add(new THREE.CylinderGeometry(0.07, 0.06, 0.03, 16), ashMat, TABLE.x - 0.2, TABLE.h + 0.035, TABLE.z + 0.05);
for (let i = 0; i < 5; i++) box(0.05, 0.008, 0.008, std('#e8e4d8', 0.9), TABLE.x - 0.2 + (rnd() - 0.5) * 0.06, TABLE.h + 0.055, TABLE.z + 0.05 + (rnd() - 0.5) * 0.06, rnd() * 3, false);
const mugGeo = new THREE.LatheGeometry([[0, 0], [0.034, 0], [0.038, 0.004], [0.04, 0.088], [0.0365, 0.09], [0.034, 0.012], [0, 0.012]].map(([a, b]) => new THREE.Vector2(a, b)), 20);
const coffee = std('#24130a', 0.15);
export const mugs = [];
for (const [a, b, r] of [[0.45, -0.2, 0.4], [-0.55, 0.25, 2.2], [0.7, 0.3, -1.1]]) {           // enamel-white mugs of black coffee
  const m = add(mugGeo, cupMat, TABLE.x + a, TABLE.h + 0.02, TABLE.z + b, r); mugs.push(m);
  const c = new THREE.Mesh(new THREE.CircleGeometry(0.034, 18).rotateX(-Math.PI / 2), coffee); c.position.y = 0.062; m.add(c);
  const hd = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0055, 6, 12, Math.PI), cupMat); hd.position.set(0.039, 0.047, 0); hd.rotation.z = -Math.PI / 2; m.add(hd);
}
{                                                                                              // a brown glass bottle, half drunk
  const prof = [[0, 0], [0.031, 0], [0.033, 0.01], [0.033, 0.15], [0.03, 0.175], [0.02, 0.205], [0.0135, 0.235], [0.0135, 0.255], [0.016, 0.262], [0.0145, 0.27], [0, 0.27]];
  const b = add(new THREE.LatheGeometry(prof.map(([a, c]) => new THREE.Vector2(a, c)), 20), std('#3a1c0a', 0.06, 0, { transparent: true, opacity: 0.82 }), TABLE.x + 0.15, TABLE.h + 0.02, TABLE.z + 0.3);
  const lab = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.06, 20, 1, true), std('#d8cfb4', 0.8)); lab.position.y = 0.075; b.add(lab);
}
{ const cap = dutyCap(); cap.position.set(TABLE.x + 0.85, TABLE.h + 0.012, TABLE.z - 0.22); cap.rotation.y = 2.5; cap.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); room.add(cap); }
{ const n = add(new THREE.PlaneGeometry(0.4, 0.28).rotateX(-Math.PI / 2), std('#ffffff', 0.95, 0, { map: newsTex }), TABLE.x - 0.5, TABLE.h + 0.022, TABLE.z - 0.1, 0.25, false); n.castShadow = false; }
for (let i = 0; i < 18; i++) box(0.06, 0.002, 0.09, std(i % 4 ? '#f2efe6' : '#a0281e', 0.6), TABLE.x + 0.2 + (rnd() - 0.5) * 0.35, TABLE.h + 0.022 + i * 0.0006, TABLE.z - 0.15 + (rnd() - 0.5) * 0.2, rnd() * 3, false);   // cards

// lockers along the east wall: a row of four and two older ones, all pressed sheet steel in army green, enamel worn
// through to the metal round the handles, kicked in at the bottom, rust at the seams; names on card in the holders,
// padlocks on some, junk on top, Hudec's door left ajar
{
  const LW = 0.6, LD = 0.5;
  const steel = (paint, k) => {                              // sheet for the carcass: paint, mottle, a few scrapes
    const c = cnv(128, 256, (x, w, h) => { x.fillStyle = paint; x.fillRect(0, 0, w, h); for (let i = 0; i < 120; i++) blob(x, rnd() * w, rnd() * h, 4 + rnd() * 18, rnd() < 0.6 ? '30,30,20' : '255,255,240', 0.05); for (let i = 0; i < 10; i++) { x.strokeStyle = 'rgba(170,170,160,.5)'; x.lineWidth = 0.7; x.beginPath(); const a = rnd() * w, b = rnd() * h; x.moveTo(a, b); x.lineTo(a + (rnd() - 0.5) * 30, b + (rnd() - 0.5) * 8); x.stroke(); } const g = x.createLinearGradient(0, h * 0.85, 0, h); g.addColorStop(0, 'rgba(90,50,20,0)'); g.addColorStop(1, 'rgba(90,50,20,.45)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
    const hgt = cnv(128, 256, (x, w, h) => { x.fillStyle = '#808080'; x.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) blob(x, rnd() * w, rnd() * h, 1 + rnd() * 3, rnd() < 0.5 ? '0,0,0' : '255,255,255', 0.12); for (let i = 0; i < 3; i++) blob(x, rnd() * w, rnd() * h, 10 + rnd() * 16, '0,0,0', 0.3 * k); });
    return std('#ffffff', 0.5, 0.25, { map: ctex(c), normalMap: normalTex(hgt, 1.5) });
  };
  function doorMat(paint, name, wear) {                      // the door: louvres, pressed panel, name holder, worn handle area
    const W = 192, H = 576, hx = W - 30, hy = H * 0.48;      // (the handle sits near the right edge, half way up)
    const slots = (fn) => { for (const y0 of [46, H - 100]) for (let k = 0; k < 6; k++) fn(W / 2 - 52, y0 + k * 9, 104); };
    const dents = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => [20 + rnd() * (W - 40), H * (0.55 + rnd() * 0.4), 8 + rnd() * 22]);
    const scr = Array.from({ length: 14 + Math.floor(wear * 30) }, () => { const a = rnd() * W, b = H * (0.3 + rnd() * 0.65); return [a, b, a + (rnd() - 0.5) * 60, b + (rnd() - 0.5) * 14]; });
    const col = cnv(W, H, (x) => {
      x.fillStyle = paint; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 220; i++) blob(x, rnd() * W, rnd() * H, 5 + rnd() * 26, rnd() < 0.6 ? '30,32,20' : '250,250,235', 0.045);
      for (let i = 0; i < 12; i++) { const a = rnd() * W, g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(50,40,20,0)'); g.addColorStop(1, 'rgba(50,40,20,.18)'); x.fillStyle = g; x.fillRect(a, H * 0.3, 1 + rnd() * 3, H * 0.7); }   // grime run down
      x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 2; x.strokeRect(12, 14, W - 24, H - 28);                                 // the pressed panel's crease
      slots((sx, sy, sw) => { x.fillStyle = '#0c0d0a'; x.fillRect(sx, sy + 4, sw, 3); x.fillStyle = 'rgba(255,255,240,.12)'; x.fillRect(sx, sy, sw, 3); });
      x.fillStyle = '#9a9a92'; x.fillRect(W / 2 - 40, 118, 80, 26); x.fillStyle = '#e4dcc4'; x.fillRect(W / 2 - 36, 121, 72, 20);  // name holder and its card
      x.fillStyle = '#23324a'; x.font = 'italic bold 13px "Courier New", monospace'; x.textAlign = 'center'; x.fillText(name, W / 2 + (rnd() - 0.5) * 4, 136);
      blob(x, hx, hy, 46, '25,22,15', 0.35 * wear + 0.15);                                                                    // hands
      for (let i = 0; i < 18 * wear; i++) { x.fillStyle = `rgba(128,128,118,${0.25 + rnd() * 0.35})`; x.beginPath(); x.ellipse(hx + (rnd() - 0.5) * 46, hy + (rnd() - 0.5) * 60, 0.6 + rnd() * 2.6, 0.5 + rnd() * 1.6, rnd() * 3, 0, 7); x.fill(); }   // chipped to steel
      x.lineCap = 'round'; for (const [a, b, c, d] of scr) { x.strokeStyle = `rgba(165,165,155,${0.3 + rnd() * 0.4})`; x.lineWidth = 0.6 + rnd(); x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); }
      for (const [a, b, r] of dents) blob(x, a, b, r, '20,20,10', 0.18);
      for (let i = 0; i < 18; i++) blob(x, rnd() * W, H - rnd() * 40, 6 + rnd() * 20, `${110 + rnd() * 40},${55 + rnd() * 20},20`, 0.35 * wear + 0.1);   // rust from the floor mop
      for (let i = 0; i < 4; i++) blob(x, rnd() < 0.5 ? 6 : W - 6, rnd() * H, 8 + rnd() * 14, '110,60,25', 0.3 * wear);
      if (rnd() < 0.6) { x.save(); x.translate(30 + rnd() * 40, H * (0.62 + rnd() * 0.1)); x.rotate((rnd() - 0.5) * 0.3); x.fillStyle = 'rgba(225,215,190,.7)'; x.fillRect(0, 0, 44, 30); x.fillStyle = 'rgba(160,40,30,.6)'; x.fillRect(4, 4, 36, 8); x.restore(); }   // a sticker's remains
    });
    const hgt = cnv(W, H, (x) => {
      x.fillStyle = '#7a7a7a'; x.fillRect(0, 0, W, H);
      x.filter = 'blur(3px)'; x.fillStyle = '#949494'; x.fillRect(16, 18, W - 32, H - 36); x.filter = 'none';                   // the raised panel
      slots((sx, sy, sw) => { x.fillStyle = '#d0d0d0'; x.fillRect(sx, sy, sw, 4); x.fillStyle = '#202020'; x.fillRect(sx, sy + 4, sw, 3); });
      x.fillStyle = '#b0b0b0'; x.fillRect(W / 2 - 40, 118, 80, 26); x.fillStyle = '#8a8a8a'; x.fillRect(W / 2 - 36, 121, 72, 20);
      for (const [a, b, r] of dents) blob(x, a, b, r, '0,0,0', 0.55);
      x.lineCap = 'round'; for (const [a, b, c, d] of scr) { x.strokeStyle = 'rgba(0,0,0,.5)'; x.lineWidth = 0.8; x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); }
      for (let i = 0; i < 1600; i++) blob(x, rnd() * W, rnd() * H, 1 + rnd() * 2, rnd() < 0.5 ? '0,0,0' : '255,255,255', 0.1);   // orange-peel enamel
    });
    const orm = cnv(W, H, (x) => {                                                                                            // R ao, G roughness, B metal
      x.fillStyle = 'rgb(255,120,0)'; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 60; i++) blob(x, rnd() * W, rnd() * H, 10 + rnd() * 30, '255,170,0', 0.3);
      blob(x, hx, hy, 46, '255,70,0', 0.6);                                                                                   // polished by hands
      slots((sx, sy, sw) => { x.fillStyle = 'rgb(120,200,0)'; x.fillRect(sx, sy + 4, sw, 3); });
      x.lineCap = 'round'; for (const [a, b, c, d] of scr) { x.strokeStyle = 'rgb(255,70,200)'; x.lineWidth = 1; x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); }
      for (let i = 0; i < 18 * wear; i++) { x.fillStyle = 'rgb(255,80,210)'; x.beginPath(); x.arc(hx + (rnd() - 0.5) * 46, hy + (rnd() - 0.5) * 60, 0.6 + rnd() * 2, 0, 7); x.fill(); }
      x.fillStyle = 'rgb(255,235,0)'; x.fillRect(W / 2 - 36, 121, 72, 20); x.fillRect(0, H - 34, W, 34);                       // card, rusty foot
    });
    return pbr({ map: ctex(col), normalMap: normalTex(hgt, 3), roughnessMap: ctex(orm, false), metalnessMap: ctex(orm, false) });
  }
  const chrome = std('#c4c4bc', 0.28, 0.95), brassL = std('#a88d4a', 0.35, 0.9), innerM = std('#3e4636', 0.7, 0.2), plinth = std('#1c1d19', 0.8, 0.3);
  const NAMES = ['ŠTEFKO', 'MRÁZ', 'KOLLÁR', 'BAJZA', 'DANIŠ', 'HUDEC'];
  const ROW = [   // z, height, x jitter, yaw jitter, paint, wear, padlock, door open
    [-2.42, 1.8, 0.004, 0.006, '#56634a', 0.6, true, 0], [-1.815, 1.8, 0.0, -0.004, '#58654b', 0.9, false, 0],
    [-1.21, 1.8, 0.007, 0.003, '#55624a', 0.5, true, 0], [-0.605, 1.8, 0.002, 0.0, '#57644c', 0.7, false, 0],
    [0.035, 1.86, -0.012, 0.018, '#5f6655', 1.0, true, 0], [0.655, 1.86, -0.006, -0.012, '#5d6453', 0.8, false, -0.62],
  ];
  const carcA = steel('#56634a', 0.6), carcB = steel('#5f6655', 1);
  ROW.forEach(([z, H, dx, ry, paint, wear, lock, open], i) => {
    const g = new THREE.Group(); g.position.set(ROOM.x1 - LD / 2 - 0.02 + dx, 0, z); g.rotation.y = ry; room.add(g);
    const carc = i < 4 ? carcA : carcB;
    const p = (w, h, d, m, x, y, zz, parent = g) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, zz); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };
    p(0.012, H - 0.1, LW, innerM, LD / 2 - 0.006, 0.1 + (H - 0.1) / 2, 0);                                // back
    for (const sz of [-1, 1]) p(LD, H - 0.1, 0.012, carc, 0, 0.1 + (H - 0.1) / 2, sz * (LW / 2 - 0.006)); // sides
    p(LD, 0.014, LW, carc, 0, H - 0.007, 0); p(LD, 0.014, LW - 0.024, innerM, 0, 0.107, 0);               // top, floor
    p(LD - 0.06, 0.1, LW - 0.04, plinth, 0.02, 0.05, 0);                                                    // recessed plinth
    p(LD - 0.03, 0.01, LW - 0.026, innerM, 0.01, H - 0.34, 0);                                              // hat shelf
    p(0.012, 0.03, LW, carc, -LD / 2 + 0.006, H - 0.03, 0);                                                 // the frame strip over the door
    p(0.006, 0.02, LW - 0.06, innerM, LD / 2 - 0.05, H - 0.44, 0).rotation.x = 0;                           // coat rail
    // the door on its hinge (the hinge on the −z side, the handle on the +z side)
    const dw = LW - 0.026, dh = H - 0.17, hinge = new THREE.Group(); hinge.position.set(-LD / 2 - 0.007, 0, -LW / 2 + 0.013); hinge.rotation.y = open; g.add(hinge);
    const dm = doorMat(paint, NAMES[i], wear);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.014, dh, dw), [innerM, dm, carc, carc, carc, carc]); door.position.set(0, 0.12 + dh / 2, dw / 2); door.castShadow = door.receiveShadow = true; hinge.add(door);
    for (const hy of [0.32, H - 0.36]) p(0.016, 0.06, 0.012, chrome, -0.004, hy, -0.002, hinge);           // hinge knuckles
    const hzz = dw - 0.032, hyy = 0.12 + dh * 0.52;
    p(0.006, 0.12, 0.034, chrome, -0.01, hyy, hzz, hinge);                                                  // escutcheon
    const lever = p(0.02, 0.1, 0.016, chrome, -0.022, hyy - 0.02, hzz, hinge); lever.rotation.x = 0.06;     // the turn handle
    p(0.012, 0.03, 0.03, chrome, -0.014, hyy + 0.075, hzz, hinge);                                          // hasp
    if (lock) {                                                                                             // a padlock hanging on it
      const lk = new THREE.Group(); lk.position.set(-0.028, hyy + 0.04, hzz); lk.rotation.set(0.15, 0, (rnd() - 0.5) * 0.3); hinge.add(lk);
      p(0.018, 0.04, 0.034, brassL, 0, -0.02, 0, lk);
      const sh = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0028, 8, 14, Math.PI), chrome); sh.rotation.y = Math.PI / 2; sh.position.y = 0.0; lk.add(sh);
    }
    if (open) {                                                                                             // what shows through the open door
      const towel = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.55, 6, 10), std('#b9a37a', 0.95, 0, { side: THREE.DoubleSide }));
      const pa = towel.geometry.attributes.position; for (let k = 0; k < pa.count; k++) pa.setZ(k, Math.sin(pa.getX(k) * 30) * 0.012);
      towel.geometry.computeVertexNormals(); towel.position.set(LD / 2 - 0.06, H - 0.75, 0.08); towel.rotation.y = Math.PI / 2; g.add(towel);
      const cap = dutyCap(); cap.scale.setScalar(0.95); cap.position.set(0.02, H - 0.335 + 0.005, -0.05); cap.rotation.y = 0.6; g.add(cap);
      const soap = p(0.09, 0.035, 0.06, std('#c9b98f', 0.6), 0.1, 0.13, 0.12); soap.rotation.y = 0.3;
      const ph = cnv(64, 90, (x) => { x.fillStyle = '#e9e2cf'; x.fillRect(0, 0, 64, 90); x.fillStyle = '#577a43'; x.fillRect(4, 4, 56, 60); for (let k = 0; k < 9; k++) { x.fillStyle = k % 2 ? '#b02a24' : '#eee'; x.fillRect(8 + (k % 5) * 10, 18 + Math.floor(k / 5) * 18, 6, 14); } x.fillStyle = '#333'; x.font = '8px monospace'; x.fillText('SLOVAN 1990', 6, 78); });
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.155), std('#ffffff', 0.6, 0, { map: ctex(ph) })); pic.position.set(0.0075, 0.12 + dh * 0.72, dw * 0.5); pic.rotation.set(0, Math.PI / 2, 0.04); hinge.add(pic);
    }
  });
  // on top: a cardboard box, a suitcase, a rolled blanket
  const cb = cnv(128, 64, (x) => { x.fillStyle = '#9c7b4f'; x.fillRect(0, 0, 128, 64); x.fillStyle = 'rgba(210,190,140,.8)'; x.fillRect(56, 0, 16, 64); x.fillStyle = '#3a2a1a'; x.font = 'bold 12px monospace'; x.fillText('ZIMNÉ', 8, 40); });
  const top = (o, x, y, z, ry) => { o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; room.add(o); };
  top(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.26, 0.48), std('#ffffff', 0.9, 0, { map: ctex(cb) })), ROOM.x1 - 0.26, 1.8 + 0.13, -1.95, 0.1);
  const suit = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.14, 0.62, 3, 0.02), std('#4a3424', 0.55));
  top(suit, ROOM.x1 - 0.27, 1.86 + 0.07, 0.3, -0.05);
  top(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 16).rotateX(Math.PI / 2), std('#5b5a48', 1)), ROOM.x1 - 0.3, 1.8 + 0.09, -0.8, 0.0);
}
block(ROOM.x1 - 0.55, -2.75, ROOM.x1, 1.0);
export const GEAR = V(ROOM.x1 - 0.7, 0, -0.7);                         // where the kit lies: a bench in front of the lockers
box(0.32, 0.04, 1.6, wood, ROOM.x1 - 0.85, 0.44, -0.9); for (const z of [-1.55, -0.25]) box(0.3, 0.44, 0.04, wood, ROOM.x1 - 0.85, 0.22, z);
block(ROOM.x1 - 1.02, -1.72, ROOM.x1 - 0.68, -0.08);
export const gear = new THREE.Group(); room.add(gear);
{
  const sp = new THREE.Group(); sp.position.set(ROOM.x1 - 0.66, 0, -2.12); sp.rotation.y = -Math.PI / 2;   // face to the room,
  const sh = makeShield(); sh.position.y = 0.63; sp.add(sh); sp.rotateX(-0.13); gear.add(sp);                   // top against the locker
  block(ROOM.x1 - 0.82, -2.42, ROOM.x1 - 0.5, -1.82);
  const hel = kitProp('helmet', { steel: '#c9c8bf', strap: '#26201b' }); hel.position.set(ROOM.x1 - 0.85, 0.497, -0.45); hel.rotation.y = 2.1; gear.add(hel);
  const bat = makeBaton(); bat.rotation.set(Math.PI / 2, 0, 0.08); bat.position.set(ROOM.x1 - 0.83, 0.483, -1.2); gear.add(bat);
  const bag = kitProp('satchel'); bag.rotation.set(-Math.PI / 2, 0, 0.15); bag.position.set(ROOM.x1 - 0.86, 0.468, -1.68); gear.add(bag);
  gear.traverse((o) => { if (o.isMesh) o.castShadow = true; });
}

// notice board, calendar, clock on the south wall
add(new THREE.PlaneGeometry(1.7, 1.06), std('#ffffff', 0.9, 0, { map: boardTex }), -0.6, 1.6, ROOM.z0 + 0.012, 0, false);
export const MAP = V(-0.6, 0, ROOM.z0 + 0.6);
add(new THREE.PlaneGeometry(0.32, 0.4), std('#ffffff', 0.85, 0, { map: calTex }), 1.6, 1.65, ROOM.z0 + 0.012, 0, false);
const clockTex = canvasTex(128, 128, (x, w, h) => {
  x.fillStyle = '#f1eee4'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill(); x.lineWidth = 6; x.strokeStyle = '#222'; x.stroke();
  x.lineWidth = 3; for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; x.beginPath(); x.moveTo(64 + Math.sin(a) * 46, 64 - Math.cos(a) * 46); x.lineTo(64 + Math.sin(a) * 54, 64 - Math.cos(a) * 54); x.stroke(); }
  const hand = (a, l, wd) => { x.lineWidth = wd; x.beginPath(); x.moveTo(64, 64); x.lineTo(64 + Math.sin(a) * l, 64 - Math.cos(a) * l); x.stroke(); };
  hand((7.5 / 12) * Math.PI * 2 + (31 / 60) * Math.PI / 6, 30, 5); hand((31 / 60) * Math.PI * 2, 44, 3);
});
add(new THREE.CircleGeometry(0.16, 32), std('#ffffff', 0.5, 0, { map: clockTex }), 2.6, 2.25, ROOM.z0 + 0.015, 0, false);

/* ───────────── The television: a Tesla set on a stand in the north-east corner, turned to the table ───────────── */
export const TVW = 320, TVH = 240;
const tvCanvas = document.createElement('canvas'); tvCanvas.width = TVW; tvCanvas.height = TVH;
export const tvx = tvCanvas.getContext('2d');
export const tvTex = new THREE.CanvasTexture(tvCanvas); tvTex.colorSpace = THREE.SRGBColorSpace;
export const TV = { pos: V(3.15, 0, 2.2), yaw: -2.42 };
export let volKnob = null;                                      // the volume knob (prolog.js turns it)
const walnut = (() => {                                            // lacquered walnut veneer: long fibres, a flame figure, pores
  const W = 512, H = 256, lines = [];
  for (let i = 0; i < 150; i++) { const y = rnd() * H, a = 3 + rnd() * 10, f = 0.5 + rnd() * 1.5, ph = rnd() * 6; lines.push([y, a, f, ph, rnd()]); }
  const fibres = (x, dark, lite) => { for (const [y, a, f, ph, r] of lines) { x.strokeStyle = r < 0.55 ? dark : lite; x.lineWidth = 0.6 + r * 2.2; x.beginPath(); for (let i = 0; i <= W; i += 8) { const yy = y + Math.sin(i / W * 6.28 * f + ph) * a + Math.sin(i / 37 + ph) * 1.2; i ? x.lineTo(i, yy) : x.moveTo(i, yy); } x.stroke(); } };
  const col = cnv(W, H, (x) => {
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#4b2f1d'); g.addColorStop(0.5, '#5a3a24'); g.addColorStop(1, '#46291a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    for (let k = 0; k < 9; k++) { x.strokeStyle = `rgba(30,16,8,${0.18 + k * 0.02})`; x.lineWidth = 2 + rnd() * 2; x.beginPath(); for (let i = 0; i <= W; i += 6) { const t = (i - W * 0.55) / (W * (0.18 + k * 0.06)); x.lineTo(i, H * 0.5 + (k - 4) * 12 + 60 * Math.exp(-t * t) * (k < 4 ? -1 : 1) * (1 - Math.abs(k - 4) / 6)); } x.stroke(); }   // the cathedral figure
    fibres(x, 'rgba(28,14,6,.32)', 'rgba(150,100,60,.14)');
    for (let i = 0; i < 2500; i++) { x.fillStyle = 'rgba(15,8,4,.35)'; x.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1); }
  });
  const hgt = cnv(W, H, (x) => { x.fillStyle = '#808080'; x.fillRect(0, 0, W, H); fibres(x, 'rgba(0,0,0,.25)', 'rgba(255,255,255,.12)'); for (let i = 0; i < 2500; i++) { x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1); } });
  const rough = cnv(128, 128, (x, w, h) => { x.fillStyle = 'rgb(255,110,0)'; x.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) blob(x, rnd() * w, rnd() * h, 6 + rnd() * 24, '255,200,0', 0.35); });
  return new THREE.MeshPhysicalMaterial({ map: ctex(col), normalMap: normalTex(hgt, 0.8), normalScale: new THREE.Vector2(0.5, 0.5), roughness: 1, roughnessMap: ctex(rough, false), clearcoat: 0.6, clearcoatRoughness: 0.22 });
})();
export const tv = new THREE.Group(); tv.position.copy(TV.pos); tv.rotation.y = TV.yaw; room.add(tv);
{
  const p = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; tv.add(o); return o; };
  // the stand: a low veneered TV table on splayed legs, a shelf of old papers
  const legM = std('#2a1d14', 0.45), ferrule = std('#9c844c', 0.3, 0.9);
  const top = p(new RoundedBoxGeometry(0.8, 0.03, 0.52, 2, 0.008), walnut, 0, 0.6, -0.04); top.receiveShadow = true;
  for (const [w, d, x, z] of [[0.72, 0.016, 0, 0.19], [0.72, 0.016, 0, -0.27], [0.016, 0.44, 0.35, -0.04], [0.016, 0.44, -0.35, -0.04]]) p(new THREE.BoxGeometry(w, 0.06, d), walnut, x, 0.555, z);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(sx * 0.34, 0.585, -0.04 + sz * 0.21); leg.rotation.set(sz * 0.09, 0, -sx * 0.09); tv.add(leg);
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.009, 0.56, 12), legM); l.position.y = -0.28; l.castShadow = true; leg.add(l);
    const f = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.008, 0.04, 12), ferrule); f.position.y = -0.56; leg.add(f);
  }
  p(new THREE.BoxGeometry(0.7, 0.018, 0.42), walnut, 0, 0.2, -0.04);
  for (let i = 0; i < 6; i++) { const n = p(new THREE.BoxGeometry(0.3, 0.006, 0.22), std(i % 2 ? '#d9d2bf' : '#cfc7b0', 0.95), -0.12 + (rnd() - 0.5) * 0.04, 0.214 + i * 0.006, -0.04 + (rnd() - 0.5) * 0.04); n.rotation.y = (rnd() - 0.5) * 0.3; }
  // the set: walnut-veneer cabinet, the tube's hump in black plastic behind
  const Y = 0.855;
  p(new RoundedBoxGeometry(0.68, 0.48, 0.38, 4, 0.024), walnut, 0, Y, 0);
  // the back cover: moulded brown-black plastic over the tube's neck, ventilation slots, the maker's sticker
  const backC = cnv(256, 256, (x, w, h) => { x.fillStyle = '#211d19'; x.fillRect(0, 0, w, h); for (let r = 0; r < 9; r++) for (let c = 0; c < 6; c++) { x.fillStyle = '#060504'; x.fillRect(30 + c * 34, 40 + r * 18, 24, 6); } x.fillStyle = '#d8d0b8'; x.fillRect(80, 210, 96, 34); x.fillStyle = '#333'; x.font = '9px sans-serif'; x.fillText('TESLA Orava n.p.', 86, 224); x.fillText('220 V ~ 50 Hz  95 W', 86, 237); });
  p(new RoundedBoxGeometry(0.5, 0.4, 0.26, 3, 0.06), std('#ffffff', 0.6, 0, { map: ctex(backC) }), 0, Y - 0.01, -0.27);
  const plastic = std('#ffffff', 0.5, 0.25, { map: ctex(cnv(128, 128, (x, w, h) => { x.fillStyle = '#2a2826'; x.fillRect(0, 0, w, h); for (let i = 0; i < 400; i++) blob(x, rnd() * w, rnd() * h, 1 + rnd() * 3, rnd() < 0.5 ? '0,0,0' : '120,118,110', 0.12); })) });
  const trim = std('#b9b6ae', 0.28, 0.9);
  p(new THREE.BoxGeometry(0.645, 0.445, 0.01), plastic, 0, Y, 0.188);
  p(new THREE.BoxGeometry(0.645, 0.006, 0.004), trim, 0, Y - 0.2225, 0.1935).castShadow = false;   // a bright strip along the foot of the front
  // the mask: a rounded window in front of the tube
  const rr = (s, w, h, r) => { s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); return s; };
  const mask = rr(new THREE.Shape(), 0.47, 0.375, 0.02); mask.holes.push(rr(new THREE.Path(), 0.418, 0.316, 0.034));
  p(new THREE.ShapeGeometry(mask, 6), std('#262320', 0.38), -0.075, Y, 0.1935).castShadow = false;
  const rim = rr(new THREE.Shape(), 0.424, 0.322, 0.036); rim.holes.push(rr(new THREE.Path(), 0.418, 0.316, 0.034));
  p(new THREE.ShapeGeometry(rim, 6), trim, -0.075, Y, 0.1945).castShadow = false;
  // the tube: its face bulges out through the mask
  const tubeGeo = new THREE.PlaneGeometry(0.43, 0.326, 24, 18), tp = tubeGeo.attributes.position;
  for (let i = 0; i < tp.count; i++) { const u = tp.getX(i) / 0.215, v = tp.getY(i) / 0.163; tp.setZ(i, 0.02 * (1 - 0.55 * u * u - 0.45 * v * v)); }
  tubeGeo.computeVertexNormals();
  p(tubeGeo, new THREE.MeshBasicMaterial({ map: tvTex, toneMapped: false }), -0.075, Y, 0.184).castShadow = false;
  const glare = cnv(256, 192, (x, w, h) => {                       // what the glass mirrors faintly: the room's lights, a window, smudges
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, 'rgba(120,125,130,.5)'); g.addColorStop(0.35, 'rgba(60,62,66,.15)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(200,210,220,.35)'; x.fillRect(30, 8, 90, 5);                                  // the fluorescent tube overhead
    for (let i = 0; i < 14; i++) blob(x, rnd() * w, rnd() * h, 8 + rnd() * 20, '160,160,150', 0.1);   // fingerprints, dust
  });
  const smudge = cnv(128, 96, (x, w, h) => { x.fillStyle = 'rgb(255,30,0)'; x.fillRect(0, 0, w, h); for (let i = 0; i < 30; i++) blob(x, rnd() * w, rnd() * h, 4 + rnd() * 14, '255,180,0', 0.35); });
  const glass = p(tubeGeo.clone(), new THREE.MeshPhysicalMaterial({ color: '#000000', roughness: 1, roughnessMap: ctex(smudge, false), metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.6,
    emissive: new THREE.Color('#ffffff'), emissiveMap: ctex(glare), emissiveIntensity: 0.12, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), -0.075, Y, 0.1875);   // only its sheen shows
  glass.castShadow = false;
  // the control strip on the right: speaker grille, the brand plate, six channel buttons, two knobs, the pilot light
  {
    const S = 4, w = 125 * S, h = 430 * S, X = (x) => (x - 0.1825) * 1000 * S, Yc = (y) => (Y + 0.215 - y) * 1000 * S;   // 1 px = ¼ mm
    const pc = cnv(w, h, (x) => {
      x.fillStyle = '#2b2927'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#121110'; x.fillRect(12 * S, 20 * S, 100 * S, 160 * S);                          // the speaker cloth: a coarse weave
      for (let yy = 20 * S; yy < 180 * S; yy += 6) for (let xx = 12 * S; xx < 112 * S; xx += 6) { x.fillStyle = `rgba(${70 + rnd() * 20},${66 + rnd() * 20},${60 + rnd() * 16},.9)`; x.fillRect(xx, yy, 4, 4); }
      x.strokeStyle = '#8f8b82'; x.lineWidth = 3; x.strokeRect(12 * S, 20 * S, 100 * S, 160 * S);
      x.fillStyle = '#c9c6bd'; x.fillRect(X(0.2075), Yc(Y + 0.021), 75 * S, 18 * S);                    // the badge
      x.fillStyle = '#161616'; x.font = `bold ${15 * S}px Arial, sans-serif`; x.textAlign = 'center'; x.fillText('TESLA', X(0.245), Yc(Y + 0.006));
      x.fillStyle = '#bdb8ac'; x.font = `${6 * S}px Arial, sans-serif`;
      for (let i = 0; i < 6; i++) x.fillText(String(i + 1), X(0.225 + (i % 2) * 0.042) - 21 * S, Yc(Y - 0.03 - Math.floor(i / 2) * 0.022) + 2 * S);
      x.font = `${5.5 * S}px Arial, sans-serif`; x.fillText('HLASITOSŤ', X(0.222), Yc(Y - 0.177)); x.fillText('JAS', X(0.272), Yc(Y - 0.177));
      x.fillText('SIEŤ', X(0.29) - 18 * S, Yc(Y - 0.193));
      x.font = `italic ${7 * S}px Arial, sans-serif`; x.fillStyle = '#d9d4c8'; x.fillText('COLOR', X(0.245), Yc(Y - 0.098));
    });
    p(new THREE.PlaneGeometry(0.125, 0.43), std('#ffffff', 0.55, 0.15, { map: ctex(pc) }), 0.245, Y, 0.1935).castShadow = false;
  }
  const btnM = std('#ddd6c4', 0.4);
  for (let i = 0; i < 6; i++) p(new THREE.BoxGeometry(0.032, 0.014, 0.012), btnM, 0.225 + (i % 2) * 0.042, Y - 0.03 - Math.floor(i / 2) * 0.022, i === 0 ? 0.191 : 0.197);
  const knob = (x, y) => {
    const k = new THREE.Group(); k.position.set(x, y, 0.2); tv.add(k);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 0.022, 20).rotateX(Math.PI / 2), std('#2a2724', 0.4)); c.castShadow = true; k.add(c);
    const f = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.024, 16).rotateX(Math.PI / 2), trim); k.add(f);
    const mk = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.012, 0.004), std('#e9e4d6', 0.4)); mk.position.set(0, 0.012, 0.012); k.add(mk);
    return k;
  };
  volKnob = knob(0.222, Y - 0.15); volKnob.rotation.z = 0.6;
  knob(0.272, Y - 0.15).rotation.z = -0.4;
  p(new THREE.SphereGeometry(0.004, 8, 6), std('#ff3322', 0.4, 0, { emissive: new THREE.Color('#ff2010'), emissiveIntensity: 2.5 }), 0.29, Y - 0.195, 0.193);
  const lace = cnv(256, 256, (x, w, h) => {
    x.translate(128, 128); x.fillStyle = '#fff'; x.strokeStyle = '#fff';
    for (let r = 20; r < 124; r += 13) { x.lineWidth = 2.5; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); }
    for (let k = 0; k < 36; k++) { x.rotate(Math.PI / 18); x.lineWidth = 2; x.beginPath(); x.moveTo(0, 18); x.lineTo(0, 124); x.stroke(); x.beginPath(); x.arc(0, 118, 7, 0, 7); x.stroke(); }
    x.beginPath(); x.arc(0, 0, 16, 0, 7); x.fill();
  });
  const doily = p(new THREE.CircleGeometry(0.15, 48).rotateX(-Math.PI / 2), std('#efe9dc', 0.95, 0, { alphaMap: ctex(lace, false), transparent: true, alphaTest: 0.3 }), 0.03, Y + 0.2405, -0.06);
  doily.castShadow = false; doily.scale.set(1.25, 1, 0.9);
  // rabbit ears on a round foot: two telescopic rods splayed into a V, leaning back
  p(new THREE.CylinderGeometry(0.04, 0.045, 0.026, 20), plastic, 0.04, Y + 0.253, -0.1);
  const ant = std('#c8c8c4', 0.25, 0.95);
  for (const s of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(0.04 + s * 0.012, Y + 0.266, -0.1); piv.rotation.set(-0.22, 0, -s * (0.42 + (s > 0 ? 0.08 : 0))); tv.add(piv);
    let y = 0;
    for (const [r, l] of [[0.0042, 0.17], [0.0033, 0.17], [0.0025, 0.16]]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 8), ant); m.position.y = y + l / 2; m.castShadow = true; piv.add(m); y += l - 0.008; }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), ant); tip.position.y = y + 0.004; piv.add(tip);
  }
  // the flex down the back to the socket
  const cord = new THREE.CatmullRomCurve3([V(0.15, Y - 0.1, -0.35), V(0.2, 0.62, -0.32), V(0.26, 0.3, -0.26), V(0.3, 0.02, -0.2), V(0.45, 0.01, -0.15)]);
  p(new THREE.TubeGeometry(cord, 24, 0.0035, 6), std('#1c1b19', 0.6), 0, 0, 0);
}
tv.updateMatrixWorld(true);
block(TV.pos.x - 0.5, TV.pos.z - 0.5, ROOM.x1, ROOM.z1);

/* The broadcast. Everything drawn as it would come through a 1990 PAL set: low resolution, soft, rolling lines. The
   figures are generic silhouettes (no likeness of anyone): who is speaking is said by the caption, as on the news. */
export const NEWS = [
  { t: 0, d: 4, scene: 'ident' },
  { t: 4, d: 13, scene: 'anchor', who: 'MODERÁTOR', lines: [[4.5, 'Dobrý večer. Už takmer mesiac pokračuje vzbura vo väznici v Leopoldove.'], [10.5, 'Väzni, na ktorých sa nevzťahuje januárová amnestia prezidenta republiky, sa zabarikádovali v budove zvanej Hrad.']] },
  { t: 17, d: 9, scene: 'archive', who: 'MODERÁTOR', lines: [[17.5, 'Na strechách visia transparenty. Vzbúrenci žiadajú amnestiu pre všetkých a zrušenie paragrafu 41.']] },
  { t: 26, d: 20, scene: 'minister', who: 'MEČIAR', note: 'parafráza podľa dobových správ', lines: [[27, 'Rokovali sme dlho a s dobrou vôľou. Vyšli sme v ústrety, kde sa dalo.'], [33.5, 'Štát však nemôže ustúpiť vydieraniu. Termín, ktorý sme stanovili, platí.'], [39.5, 'Ak sa situácia do 28. marca nevyrieši, poriadok vo väznici sa obnoví.']] },
  { t: 46, d: 8, scene: 'anchor', who: 'MODERÁTOR', lines: [[46.5, 'Federálny minister vnútra Richard Sacher potvrdil, že rokovania s väzňami sa zatiaľ nepodarilo uzavrieť.']] },
  { t: 54, d: 10, scene: 'weather', who: 'MODERÁTOR', lines: [[54.5, 'A teraz počasie. Zajtra ráno na západe Slovenska zamračené, ráno hmla, okolo päť stupňov.']] },
  { t: 64, d: 1e9, scene: 'end' },
];
const LOWER = { ident: '', anchor: 'Televízne noviny', archive: 'Leopoldov · archívny záber', minister: 'Vladimír Mečiar · minister vnútra SR', weather: 'Počasie · 28. 3. 1990', end: '' };
const LO = 0.6, loCanvas = document.createElement('canvas'); loCanvas.width = TVW * LO; loCanvas.height = TVH * LO;
const lx = loCanvas.getContext('2d');                           // the picture is drawn small, then blown up soft
export function drawTV(nt, time) {
  const x = lx, W = TVW, H = TVH;
  const seg = NEWS.findLast((s) => nt >= s.t) || NEWS[0], k = nt - seg.t;
  x.setTransform(LO, 0, 0, LO, 0, 0);
  x.save();
  switch (seg.scene) {
    case 'ident': {
      const g = x.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 200); g.addColorStop(0, '#2a4f8e'); g.addColorStop(1, '#07122a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.strokeStyle = 'rgba(200,220,255,.7)'; x.lineWidth = 2; x.beginPath(); x.arc(W / 2, H / 2 - 18, 46, 0, 7); x.stroke();
      for (let i = 0; i < 5; i++) { x.beginPath(); x.ellipse(W / 2, H / 2 - 18, Math.abs(Math.cos(k * 1.4 + i * 0.63)) * 46, 46, 0, 0, 7); x.stroke(); }
      x.fillStyle = '#eef2ff'; x.font = 'bold 26px sans-serif'; x.textAlign = 'center'; x.fillText('TELEVÍZNE NOVINY', W / 2, H / 2 + 62);
      x.font = '12px sans-serif'; x.fillText('utorok 27. marca 1990', W / 2, H / 2 + 82);
      break;
    }
    case 'anchor': {
      let bg = x.createRadialGradient(W * 0.35, H * 0.4, 20, W * 0.5, H * 0.5, W * 0.7); bg.addColorStop(0, '#2a4a80'); bg.addColorStop(1, '#0f1f40'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
      x.fillStyle = '#28487f'; x.fillRect(W * 0.58, 24, W * 0.36, H * 0.42);                       // the inset behind him
      x.strokeStyle = 'rgba(200,215,240,.5)'; x.lineWidth = 1; x.strokeRect(W * 0.58, 24, W * 0.36, H * 0.42);
      x.fillStyle = '#c3ccd8'; x.font = 'bold 13px sans-serif'; x.textAlign = 'center'; x.fillText('LEOPOLDOV', W * 0.76, 60);
      x.strokeStyle = '#c3ccd8'; x.lineWidth = 2; x.beginPath(); for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * Math.PI / 3; x.lineTo(W * 0.76 + Math.cos(a) * 22, 96 + Math.sin(a) * 22); } x.closePath(); x.stroke();
      person(x, W * 0.33, H * 0.98, 1.0, '#2d2b2a', '#a7744f', speaking(nt));
      bg = x.createLinearGradient(0, H * 0.8, 0, H); bg.addColorStop(0, '#a89272'); bg.addColorStop(0.08, '#7f6c50'); bg.addColorStop(1, '#4a3d2c'); x.fillStyle = bg; x.fillRect(0, H * 0.8, W, H * 0.2);   // desk
      x.fillStyle = '#efece4'; x.save(); x.translate(W * 0.42, H * 0.83); x.rotate(-0.08); x.fillRect(-16, -3, 32, 6); x.restore();   // his papers
      break;
    }
    case 'archive': {                                                                          // grainy film: wall, smoke, banner
      x.fillStyle = '#8f9295'; x.fillRect(0, 0, W, H);
      x.fillStyle = '#5f5a52'; x.fillRect(0, H * 0.45, W, H * 0.55);
      x.fillStyle = '#4a4741'; for (let i = 0; i < 9; i++) x.fillRect(i * 38 - (k * 4) % 38, H * 0.38, 26, 14);
      x.fillStyle = '#6d6a66'; x.fillRect(W * 0.3, H * 0.2, W * 0.5, H * 0.25);                    // the Hrad behind the wall
      x.fillStyle = '#3d3b38'; x.beginPath(); x.moveTo(W * 0.28, H * 0.2); x.lineTo(W * 0.55, H * 0.06); x.lineTo(W * 0.82, H * 0.2); x.fill();
      x.fillStyle = '#efece4'; x.save(); x.translate(W * 0.55, H * 0.3); x.rotate(-0.03 + Math.sin(k * 2) * 0.01); x.fillRect(-90, -11, 180, 22);
      x.fillStyle = '#1a1a1a'; x.font = 'bold 11px sans-serif'; x.textAlign = 'center'; x.fillText('AMNESTIU VŠETKÝM, ALEBO NIKOMU!', 0, 4); x.restore();
      for (let i = 0; i < 7; i++) { const sx = W * 0.4 + Math.sin(i * 7.1) * 60, sy = H * 0.15 - ((k * 8 + i * 13) % 60); const g = x.createRadialGradient(sx, sy, 2, sx, sy, 40); g.addColorStop(0, 'rgba(40,40,40,.55)'); g.addColorStop(1, 'rgba(40,40,40,0)'); x.fillStyle = g; x.fillRect(sx - 40, sy - 40, 80, 80); }
      x.globalAlpha = 0.35; for (let i = 0; i < 40; i++) { x.fillStyle = Math.random() < 0.5 ? '#000' : '#fff'; x.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 1 + Math.random() * 2); }
      x.globalAlpha = 1; x.fillStyle = 'rgba(0,0,0,.4)'; x.fillRect(Math.floor((k * 61) % W), 0, 1, H);
      const gray = x.getImageData(0, 0, loCanvas.width, loCanvas.height), d = gray.data;                                    // black and white archive
      for (let i = 0; i < d.length; i += 4) { const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; d[i] = d[i + 1] = d[i + 2] = l; }
      x.putImageData(gray, 0, 0);
      break;
    }
    case 'minister': {                                // press conference, a wider shot: curtain, the state flag, a long table, microphones
      const zoom = 1.0 + Math.min(k, 20) * 0.006;                                                  // the camera creeps in
      x.translate(W / 2, H * 0.62); x.scale(zoom, zoom); x.translate(-W / 2, -H * 0.62);
      for (let i = 0; i < 24; i++) { const g = x.createLinearGradient(i * W / 24, 0, (i + 1) * W / 24, 0); g.addColorStop(0, '#3b3d44'); g.addColorStop(0.5, '#4f525b'); g.addColorStop(1, '#33353b'); x.fillStyle = g; x.fillRect(i * W / 24 - 1, -20, W / 24 + 2, H * 0.9); }
      // the flag of Czechoslovakia on a staff: white over red, the blue wedge from the hoist, hanging in folds
      const fx = W * 0.1, fy = 16, fw = W * 0.2, fh = H * 0.42;
      x.fillStyle = '#9a8a5a'; x.fillRect(fx - 3, fy - 8, 3, H * 0.75); x.beginPath(); x.arc(fx - 1.5, fy - 9, 3, 0, 7); x.fill();
      x.fillStyle = '#ecebe6'; x.fillRect(fx, fy, fw, fh / 2); x.fillStyle = '#b3242a'; x.fillRect(fx, fy + fh / 2, fw, fh / 2);
      x.fillStyle = '#1d3e8c'; x.beginPath(); x.moveTo(fx, fy); x.lineTo(fx + fw * 0.5, fy + fh / 2); x.lineTo(fx, fy + fh); x.fill();
      for (let i = 0; i < 5; i++) { const a = fx + (i + 0.5) * fw / 5, g = x.createLinearGradient(a - fw / 10, 0, a + fw / 10, 0); g.addColorStop(0, 'rgba(0,0,0,.22)'); g.addColorStop(0.45, 'rgba(255,255,255,.1)'); g.addColorStop(1, 'rgba(0,0,0,.22)'); x.fillStyle = g; x.fillRect(a - fw / 10, fy, fw / 5, fh); }
      person(x, W * 0.8, H * 0.8, 0.72, '#3a3a3c', '#b08a6c', 0, false, -1, '#77726a');            // the ministry's spokesman, listening
      person(x, W * 0.47, H * 0.84, 0.86, '#2b2d33', '#b98a67', speaking(nt), true, 0.3);
      // the table: green baize to the floor, a carafe and glasses, the name card, microphones of the agencies
      let g = x.createLinearGradient(0, H * 0.7, 0, H); g.addColorStop(0, '#3d5a3c'); g.addColorStop(0.04, '#2b4630'); g.addColorStop(1, '#16251a'); x.fillStyle = g; x.fillRect(-20, H * 0.7, W + 40, H * 0.4);
      x.fillStyle = 'rgba(210,230,240,.55)'; x.fillRect(W * 0.66, H * 0.6, 7, 16); x.fillRect(W * 0.7, H * 0.64, 5, 9); x.fillRect(W * 0.3, H * 0.64, 5, 9);
      x.fillStyle = '#efece4'; x.fillRect(W * 0.41, H * 0.66, 34, 9);
      for (const [mx, c, lab] of [[-40, '#222', ''], [-20, '#d8d8d8', 'STV'], [2, '#222', ''], [20, '#9b1d1d', 'ČTK'], [38, '#222', '']]) {
        x.strokeStyle = '#1a1a1a'; x.lineWidth = 2; x.beginPath(); x.moveTo(W * 0.47 + mx, H * 0.7); x.lineTo(W * 0.47 + mx * 0.55, H * 0.56); x.stroke();
        x.fillStyle = '#151515'; x.beginPath(); x.ellipse(W * 0.47 + mx * 0.55, H * 0.555, 4, 5, 0, 0, 7); x.fill();
        if (lab) { x.fillStyle = c; x.fillRect(W * 0.47 + mx * 0.55 - 9, H * 0.575, 18, 8); x.fillStyle = c === '#d8d8d8' ? '#1a1a1a' : '#fff'; x.font = 'bold 6px sans-serif'; x.textAlign = 'center'; x.fillText(lab, W * 0.47 + mx * 0.55, H * 0.575 + 6.5); }
      }
      x.setTransform(LO, 0, 0, LO, 0, 0);
      break;
    }
    case 'weather': {
      x.fillStyle = '#183a6e'; x.fillRect(0, 0, W, H);
      x.fillStyle = '#4c8a4a'; x.beginPath(); [[30, 110], [80, 70], [150, 62], [210, 80], [290, 95], [292, 130], [230, 150], [160, 160], [90, 150], [40, 140]].forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.fill();
      x.fillStyle = '#fff'; x.font = 'bold 16px sans-serif'; x.textAlign = 'center'; x.fillText('POČASIE', W / 2, 34);
      x.font = 'bold 14px sans-serif'; for (const [a, b, t] of [[70, 100, '4°'], [150, 110, '5°'], [240, 115, '6°']]) { x.fillStyle = '#d8dde6'; x.beginPath(); x.ellipse(a, b - 16, 18, 9, 0, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillText(t, a, b + 10); }
      x.font = '11px sans-serif'; x.fillText('ráno hmla · zamračené', W / 2, 200);
      break;
    }
    default: {                                                                                // after the news: the test card
      const bars = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
      bars.forEach((c, i) => { x.fillStyle = c; x.fillRect(i * W / 7, 0, W / 7 + 1, H * 0.7); });
      x.fillStyle = '#111'; x.fillRect(0, H * 0.7, W, H * 0.3); x.fillStyle = '#ddd'; x.font = 'bold 14px sans-serif'; x.textAlign = 'center'; x.fillText('SLOVENSKÁ TELEVÍZIA', W / 2, H * 0.86);
    }
  }
  x.restore();
  const lower = LOWER[seg.scene];
  if (lower && k > 1) { x.fillStyle = 'rgba(10,20,45,.82)'; x.fillRect(14, H - 44, W * 0.82, 24); x.fillStyle = '#f0b232'; x.fillRect(14, H - 44, 4, 24); x.fillStyle = '#fff'; x.font = 'bold 12px sans-serif'; x.textAlign = 'left'; x.fillText(lower, 24, H - 28); }
  // onto the tube: blown up soft, with the ghost a little to the right that every roof aerial gave
  {
    const o = tvx; o.imageSmoothingEnabled = true; o.globalAlpha = 1; o.drawImage(loCanvas, 0, 0, W, H);
    o.globalAlpha = 0.18; o.drawImage(loCanvas, 3, 0, W, H); o.globalAlpha = 1;
  }
  { const x = tvx;
  x.globalAlpha = 1;
  // the set itself: a rolling bright band, scanlines, a little snow and a dark rim
  const band = ((time * 0.17) % 1.4 - 0.2) * H;
  x.fillStyle = 'rgba(255,255,255,.05)'; x.fillRect(0, band, W, 18);
  x.fillStyle = 'rgba(0,0,0,.22)'; for (let y = 0; y < H; y += 2) x.fillRect(0, y, W, 1);
  x.globalAlpha = 0.06; for (let i = 0; i < 120; i++) { x.fillStyle = Math.random() < 0.5 ? '#000' : '#fff'; x.fillRect(Math.random() * W, Math.random() * H, 2, 1); } x.globalAlpha = 1;
  const v = x.createRadialGradient(W / 2, H / 2, H * 0.5, W / 2, H / 2, W * 0.72); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.4)'); x.fillStyle = v; x.fillRect(0, 0, W, H);
  }
  tvTex.needsUpdate = true;
  // how bright the picture is → the blue light it throws into the room
  return seg.scene === 'archive' ? 0.75 : seg.scene === 'end' ? 1.2 : seg.scene === 'ident' ? 0.6 : 0.9;
}
// a news-studio figure from the waist up; `talk` 0..1 opens the mouth, `turn` −1..1 turns the head. Generic on purpose
// (no one's likeness): shaded as under studio lamps from the upper left, so at the set's resolution it reads as video.
const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16), c = (v) => Math.min(255, Math.round(v * k)); return `rgb(${c((n >> 16) & 255)},${c((n >> 8) & 255)},${c(n & 255)})`; };
function person(x, cx, by, s, suit, skin, talk, glasses = false, turn = 0, hair = '#2a211b') {
  x.save(); x.translate(cx, by); x.scale(s, s);
  const t = turn * 6;
  let g = x.createLinearGradient(-80, -100, 70, 0); g.addColorStop(0, shade(suit, 1.5)); g.addColorStop(0.55, suit); g.addColorStop(1, shade(suit, 0.55));
  x.fillStyle = g; x.beginPath(); x.moveTo(-84, 0); x.bezierCurveTo(-82, -52, -70, -82, -34, -92); x.lineTo(34, -92); x.bezierCurveTo(70, -82, 82, -52, 84, 0); x.fill();
  x.fillStyle = '#e4e2dc'; x.beginPath(); x.moveTo(-15, -95); x.lineTo(0, -56); x.lineTo(15, -95); x.fill();                    // shirt
  x.fillStyle = '#5a2422'; x.beginPath(); x.moveTo(-5, -91); x.lineTo(5, -91); x.lineTo(7, -58); x.lineTo(0, -48); x.lineTo(-7, -58); x.fill();   // tie
  x.fillStyle = shade(suit, 0.75); for (const sg of [-1, 1]) { x.beginPath(); x.moveTo(sg * 15, -95); x.lineTo(sg * 30, -84); x.lineTo(sg * 12, -40); x.lineTo(sg * 2, -50); x.fill(); }   // lapels
  x.strokeStyle = shade(suit, 0.45); x.lineWidth = 1.2; for (const sg of [-1, 1]) { x.beginPath(); x.moveTo(sg * 30, -84); x.lineTo(sg * 12, -40); x.stroke(); }
  g = x.createLinearGradient(0, -116, 0, -92); g.addColorStop(0, shade(skin, 0.6)); g.addColorStop(1, shade(skin, 0.85)); x.fillStyle = g; x.fillRect(-12, -116, 24, 22);   // neck, in the chin's shadow
  for (const sg of [-1, 1]) { x.fillStyle = shade(skin, sg < 0 ? 0.95 : 0.7); x.beginPath(); x.ellipse(sg * 27 + t * 0.4, -136, 4.5, 8, 0, 0, 7); x.fill(); }   // ears
  g = x.createRadialGradient(-9 + t, -148, 4, 0, -138, 36); g.addColorStop(0, shade(skin, 1.18)); g.addColorStop(0.6, skin); g.addColorStop(1, shade(skin, 0.62));
  x.fillStyle = g; x.beginPath(); x.ellipse(0, -138, 26, 32, 0, 0, 7); x.fill();
  g = x.createLinearGradient(-26, -170, 26, -140); g.addColorStop(0, shade(hair, 1.6)); g.addColorStop(1, shade(hair, 0.7)); x.fillStyle = g;
  x.beginPath(); x.moveTo(-27, -136); x.bezierCurveTo(-30, -168, -12, -174, 2, -172); x.bezierCurveTo(22, -172, 31, -160, 27, -136); x.bezierCurveTo(24, -150, 14, -158, -2 + t, -158); x.bezierCurveTo(-14, -158, -24, -150, -27, -136); x.fill();
  x.strokeStyle = shade(hair, 0.8); x.lineWidth = 2.6; x.lineCap = 'round';
  for (const sg of [-1, 1]) { x.beginPath(); x.moveTo(t + sg * 5, -148); x.lineTo(t + sg * 16, -149.5); x.stroke(); }                                         // brows
  x.fillStyle = shade(skin, 0.7); for (const sg of [-1, 1]) { x.beginPath(); x.ellipse(t + sg * 10.5, -141, 6, 3.4, 0, 0, 7); x.fill(); }                    // eye sockets
  x.fillStyle = '#1d1612'; for (const sg of [-1, 1]) { x.beginPath(); x.ellipse(t + sg * 10.5, -141, 2.4, 1.7, 0, 0, 7); x.fill(); }
  g = x.createLinearGradient(t - 6, 0, t + 6, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.7, 'rgba(60,30,15,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(t - 6, -142, 12, 15); x.fillStyle = shade(skin, 0.62); x.beginPath(); x.ellipse(t + 1, -126, 6, 1.8, 0, 0, 7); x.fill();      // nose
  x.fillStyle = '#4a221b'; x.beginPath(); x.ellipse(t, -116, 8.5, 1.4 + talk * 4, 0, 0, 7); x.fill();                                                      // mouth
  x.fillStyle = shade(skin, 0.8); x.beginPath(); x.ellipse(t, -110.5, 7, 1.6, 0, 0, Math.PI); x.fill();
  if (glasses) { x.strokeStyle = '#2a2420'; x.lineWidth = 1.4; for (const sg of [-1, 1]) { x.beginPath(); x.ellipse(t + sg * 10.5, -141, 7.5, 5.5, 0, 0, 7); x.stroke(); } x.beginPath(); x.moveTo(t - 3, -142); x.lineTo(t + 3, -142); x.stroke(); }
  x.restore();
}
export function speaking(nt) {
  const line = NEWS.flatMap((s) => (s.lines || []).map(([t, txt]) => ({ t, end: t + Math.min(6, 1.2 + txt.length * 0.06) }))).find((l) => nt >= l.t && nt < l.end);
  return line ? Math.abs(Math.sin(nt * 11) * Math.sin(nt * 4.3)) : 0;
}
