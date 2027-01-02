// Leopoldovská vzbura — Kapitola 7: what makes the rooms of the Hrad lived in. Windows with panes and the last of the dusk behind
// the bars, cast-iron radiators, the tiled washroom with its stalls, a bowl and a basin in every cell, the common room's TV set.
import { THREE, renderer } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t; };
export function roomMaterials(M, rnd) {
  // 4 × 4 glazed tiles of 15 cm, some chipped, dirt in the joints
  const map = cv(512, 512, (g, w) => {
    g.fillStyle = '#5b574a'; g.fillRect(0, 0, w, w); const s = w / 4;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const l = 150 + rnd() * 26; g.fillStyle = `rgb(${l + 6},${l + 4},${l - 12})`; g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
      const d = g.createLinearGradient(0, j * s, 0, j * s + s); d.addColorStop(0, 'rgba(70,60,35,0)'); d.addColorStop(1, `rgba(70,60,35,${0.12 + rnd() * 0.3})`); g.fillStyle = d; g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
      if (rnd() < 0.3) { const x = i * s + (rnd() < 0.5 ? 6 : s - 6), y = j * s + (rnd() < 0.5 ? 6 : s - 6); g.fillStyle = '#7d6a55'; g.beginPath(); for (let k = 0; k < 7; k++) { const a = k * 0.9, r = 9 + rnd() * 20; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill(); }
    }
  });
  M.tile = new THREE.MeshStandardMaterial({ name: 'tile', map, roughness: 0.34, envMapIntensity: 0.8 });
  M.dusk = new THREE.MeshStandardMaterial({ name: 'dusk', color: '#0b0d10', roughness: 0.25, emissive: '#33434f', emissiveIntensity: 0.34 });
  M.mirror = new THREE.MeshStandardMaterial({ name: 'mirror', color: '#7d8688', roughness: 0.12, metalness: 0.9 });
  M.enamel = new THREE.MeshStandardMaterial({ name: 'enamel', color: '#a29c86', roughness: 0.42 });
}
export function furnish({ part, box, solid, tube, zc, rnd }) {
  const m = () => new THREE.Matrix4(), at = (x, y, z, ry = 0, rx = 0, rz = 0) => m().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z), HALF = Math.PI / 2;
  /* a cast-iron radiator with its back to the wall; ry turns its face from +z */
  const radiator = (x, z, ry, n = 14) => {
    const b = at(x, 0, z, ry), P = (mat, g, l) => part(mat, g, b.clone().multiply(l));
    for (let i = 0; i < n; i++) for (const d of [-0.045, 0.045]) P('enamel', new THREE.CapsuleGeometry(0.019, 0.5, 2, 6), at((i - (n - 1) / 2) * 0.062, 0.47, d));
    for (const y of [0.22, 0.72]) P('enamel', tube(0.026, n * 0.062), at(0, y, 0, 0, 0, HALF));
    P('greyPaint', tube(0.014, 0.24), at(n * 0.031 + 0.05, 0.12, 0)); P('iron', new THREE.CylinderGeometry(0.028, 0.028, 0.05, 12), at(n * 0.031 + 0.05, 0.25, 0));
    const w = n * 0.031 + 0.06, c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry)); solid(x - w * c - 0.09 * s, z - w * s - 0.09 * c, x + w * c + 0.09 * s, z + w * s + 0.09 * c, 0, 0.8);
  };
  /* sash, cross bar and sill of a big window in a wall across z (glass at y 1.3–2.6, inside is +z) */
  const sash = (x, z) => {
    for (const [a, b, c, d] of [[-0.64, -0.58, 1.26, 2.64], [0.58, 0.64, 1.26, 2.64], [-0.02, 0.02, 1.3, 2.6], [-0.64, 0.64, 1.26, 1.32], [-0.64, 0.64, 2.58, 2.64], [-0.6, 0.6, 2.13, 2.17]]) box('greyPaint', x + a, c, z, x + b, d, z + 0.03);
    box('floor', x - 0.74, 1.2, z - 0.01, x + 0.74, 1.25, z + 0.16); radiator(x, z + 0.1, 0);
  };
  for (const x of [-3, 0, 3]) sash(x, -37.0); for (const x of [8, 13]) sash(x, -52.0);
  for (const s of [-1, 1]) for (const z of zc) { box('greyPaint', s * 5.77 - 0.015, 1.9, z - 0.5, s * 5.77 + 0.015, 1.95, z + 0.5); box('greyPaint', s * 5.77 - 0.015, 2.6, z - 0.5, s * 5.77 + 0.015, 2.65, z + 0.5); for (const d of [-0.475, 0, 0.475]) box('greyPaint', s * 5.77 - 0.015, 1.95, z + d - 0.022, s * 5.77 + 0.015, 2.6, z + d + 0.022); }

  const bowl = new THREE.LatheGeometry([[0.1, 0], [0.11, 0.04], [0.085, 0.12], [0.1, 0.22], [0.17, 0.33], [0.19, 0.39], [0.175, 0.4], [0.15, 0.36], [0.08, 0.26], [0.001, 0.24]].map(([a, b]) => new THREE.Vector2(a, b)), 28);
  const basin = (x, z, ry) => {
    const b = at(x, 0, z, ry), P = (mat, g, l) => part(mat, g, b.clone().multiply(l)), g = new THREE.LatheGeometry([[0.03, 0], [0.13, 0.03], [0.2, 0.11], [0.215, 0.16], [0.2, 0.165], [0.17, 0.1], [0.1, 0.045], [0.001, 0.04]].map(([a, c]) => new THREE.Vector2(a, c)), 28);
    P('porcelain', g, at(0, 0.72, 0.2)); P('greyPaint', tube(0.02, 0.3), at(0, 0.58, 0.16)); P('iron', tube(0.01, 0.55), at(0.05, 1.15, 0.02)); P('iron', tube(0.01, 0.16), at(0.05, 0.99, 0.09, 0, HALF)); P('iron', new THREE.SphereGeometry(0.02, 10, 8), at(0.05, 1.02, 0.03));
  };
  // every cell: a bowl and a basin by the corridor wall
  for (const s of [-1, 1]) for (const z of zc) {
    part('porcelain', bowl.clone(), at(s * 2.2, 0, z + 1.5)); part('greyPaint', tube(0.022, 1.5), at(s * 1.96, 1.1, z + 1.5)); part('enamel', new THREE.BoxGeometry(0.14, 0.26, 0.34), at(s * 1.99, 1.9, z + 1.5));
    basin(s * 1.91, z + 0.98, s * HALF); solid(Math.min(s * 1.9, s * 2.4), z + 0.76, Math.max(s * 1.9, s * 2.4), z + 1.7, 0, 0.9);
  }

  // ── the washroom: tiles to 1.6 m, mirrors, water pipes, four stalls
  const Y = 1.6, t = 0.015;
  box('tile', -13, 0, -33, -13 + t, Y, -27.4); box('tile', -13, 0, -33, -7, Y, -33 + t); box('tile', -7 - t, 0, -33, -7, Y, -27.4);
  for (let i = 0; i < 5; i++) { const z = -28.6 - i * 0.8; if (i !== 1 && i !== 3) box('mirror', -12.985, 1.3, z - 0.18, -12.975, 1.72, z + 0.18); part('greyPaint', tube(0.02, 0.7), at(-12.88, 0.4, z)); part('iron', tube(0.011, 0.16), at(-12.9, 1.08, z, 0, 0, HALF)); }
  part('greyPaint', tube(0.016, 4.2), at(-12.96, 1.16, -30.2, 0, HALF)); part('greyPaint', tube(0.03, 4.4), at(-12.9, 0.09, -30.2, 0, HALF));
  for (let i = 0; i <= 4; i++) { const x = -11.2 + i; if (i < 4) { part('porcelain', bowl.clone(), at(x + 0.5, 0, -32.6)); part('greyPaint', tube(0.02, 1.4), at(x + 0.5, 1.15, -32.95)); part('enamel', new THREE.BoxGeometry(0.36, 0.28, 0.16), at(x + 0.5, 1.98, -32.9)); }
    box('greyPaint', x - 0.015, 0.16, -32.98, x + 0.015, 1.9, -31.75); part('green', tube(0.018, 1.95), at(x, 0.975, -31.75)); solid(x - 0.03, -33, x + 0.03, -31.7, 0, 1.9); }
  box('green', -11.2, 1.9, -31.77, -7.2, 1.94, -31.73);
  // two of the doors still hang, one lies on the floor
  for (const [i, a] of [[0, 0.5], [3, 1.2]]) part('greyPaint', new THREE.BoxGeometry(0.8, 1.55, 0.03).translate(0.4, 0, 0), at(-11.15 + i, 1.0, -31.7, -a));
  part('greyPaint', new THREE.BoxGeometry(0.8, 0.03, 1.55), at(-9.4, 0.03, -30.4, 0.5));
  radiator(-7.12, -29.6, -HALF, 12);

  // ── the common room: the TV set on its shelf, a notice board, a cupboard board of keys torn open
  box('iron', 4.4, 1.93, -36.75, 5.0, 1.96, -36.15); for (const z of [-36.7, -36.2]) part('iron', tube(0.012, 0.6), at(4.78, 1.74, z, 0, 0, 0.85));
  const tv = at(4.66, 2.2, -36.42, -2.35 + Math.PI); const T = (mat, g, l) => part(mat, g, tv.clone().multiply(l));
  T('wood', new THREE.BoxGeometry(0.6, 0.44, 0.34), at(0, 0, 0)); T('black', new THREE.BoxGeometry(0.4, 0.32, 0.03), at(-0.07, 0, 0.17)); T('mirror', new THREE.SphereGeometry(0.5, 20, 10, 0, 6.3, 0, 0.36), at(-0.07, 0, -0.29, 0, HALF)); T('enamel', new THREE.BoxGeometry(0.11, 0.36, 0.02), at(0.21, 0, 0.172)); for (const y of [0.11, 0.03]) T('black', new THREE.CylinderGeometry(0.022, 0.022, 0.03, 14), at(0.21, y, 0.19, 0, HALF));
  box('wood', -4.99, 1.2, -34.6, -4.965, 2.1, -33.1); for (let i = 0; i < 9; i++) part('paper', new THREE.BoxGeometry(0.003, 0.297, 0.21), at(-4.96, 1.42 + (i % 3) * 0.02 + (i % 2) * 0.34, -34.4 + i * 0.145, 0, (rnd() - 0.5) * 0.3));
  // the corridors: radiators and an empty hydrant box
  radiator(-10.6, -23.92, Math.PI); radiator(4.6, -23.92, Math.PI); box('rust', 11.86, 0.95, -36.2, 12.0, 1.6, -35.6); box('black', 11.85, 1.0, -36.15, 11.87, 1.55, -35.65);
}

/* ── what the days of the revolt left on the walls: words painted with a wide brush or scratched with charcoal, strokes for the days,
   soot over a burnt mattress, and the enamel numbers above the cells. One atlas, one mesh. */
export function writings(world, zc, rnd) {
  const S = 1024, list = [], quads = [], hand = '"Chalkboard SE","Chalkboard","Comic Sans MS","Segoe Print",cursive';
  // [text, cells of the atlas x y w h (of 16), ink]
  const word = (key, t, x, y, w, h, ink, size) => list.push({ key, t, x, y, w, h, ink, size });
  word('amn', 'AMNESTIU VŠETKÝM', 0, 0, 16, 2, 'paint', 92); word('ludia', 'SME ĽUDIA', 0, 2, 9, 2, 'paint', 100); word('zhora', 'DO CIEL NEJDEME', 0, 4, 11, 2, 'coal', 78); word('domov', 'chcem domov', 9, 2, 7, 2, 'coal', 64); word('mama', 'mama, som živý', 0, 6, 8, 2, 'coal', 58);
  const tex = cv(S, S, (g) => {
    const u = S / 16;
    for (const q of list) {
      g.save(); g.beginPath(); g.rect(q.x * u, q.y * u, q.w * u, q.h * u); g.clip(); g.translate(q.x * u + 14, (q.y + q.h * 0.72) * u); g.font = `bold ${q.size}px ${hand}`; const col = q.ink === 'paint' ? '58,17,12' : '26,24,22'; let x = 0; const fit = Math.min(1, (q.w * u - 30) / g.measureText(q.t).width);
      for (const ch of q.t) { g.save(); g.translate(x * fit, (rnd() - 0.5) * 10); g.rotate((rnd() - 0.5) * 0.09); g.scale(fit * (0.95 + rnd() * 0.1), 0.94 + rnd() * 0.12); g.fillStyle = `rgba(${col},${0.74 + rnd() * 0.18})`; g.fillText(ch, 0, 0); if (q.ink === 'paint' && ch !== ' ' && rnd() < 0.4) { const dx = 8 + rnd() * 26; g.fillRect(dx, -6, 3 + rnd() * 3, 12 + rnd() * 34); } g.restore(); x += g.measureText(ch).width; }
      // a dry brush and rough plaster: the stroke breaks up
      g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 420; i++) { g.fillStyle = `rgba(0,0,0,${0.2 + rnd() * 0.6})`; g.fillRect(rnd() * q.w * u, -q.h * u * 0.7 + rnd() * q.h * u, 1 + rnd() * (q.ink === 'paint' ? 12 : 4), 1 + rnd() * 2); } g.restore();
    }
    // strokes for the days, crossed by fives
    g.strokeStyle = 'rgba(28,26,24,.85)'; g.lineCap = 'round'; for (let i = 0; i < 13; i++) { const x = 8 * u + 20 + i * 22 + Math.floor(i / 5) * 22, y = 6 * u + 26; g.lineWidth = 4 + rnd() * 2; g.beginPath(); if (i % 5 === 4) { g.moveTo(x - 100, y + 62 + rnd() * 8); g.lineTo(x - 6, y + 6); } else { g.moveTo(x + rnd() * 5, y + rnd() * 8); g.lineTo(x + rnd() * 6 - 3, y + 68 + rnd() * 10); } g.stroke(); }
    // soot
    for (let i = 0; i < 260; i++) { const t = rnd(), x = 4 * u + (rnd() - 0.5) * (3 + 4 * t) * u, y = 15.6 * u - t * 6.6 * u, r = (0.5 + rnd() * 0.8) * u, d = g.createRadialGradient(x, y, 0, x, y, r), a = 0.27 * (1 - t * 0.7); d.addColorStop(0, `rgba(9,8,7,${a})`); d.addColorStop(1, 'rgba(9,8,7,0)'); g.fillStyle = d; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    g.clearRect(8 * u, 8 * u, 8 * u, 8 * u);
    // cell numbers
    for (let i = 0; i < 10; i++) { const x = (8 + (i % 4) * 2) * u + 6, y = (9 + Math.floor(i / 4) * 2) * u + 6; g.fillStyle = '#b9b39c'; g.fillRect(x, y, 2 * u - 12, 1.2 * u); g.strokeStyle = '#3a3a34'; g.lineWidth = 4; g.strokeRect(x + 5, y + 5, 2 * u - 22, 1.2 * u - 10); g.fillStyle = '#23231f'; g.font = 'bold 54px "Helvetica Neue",Arial,sans-serif'; g.textAlign = 'center'; g.fillText(String(41 + i), x + u - 6, y + 57); g.textAlign = 'left'; g.fillStyle = 'rgba(96,52,24,.7)'; g.fillRect(x + 8, y + 8, 5, 26 + rnd() * 20); }
  });
  /* a quad on a wall: centre, width, height, ry (its face from +z), tilt; uv in cells of the atlas */
  const quad = (cell, x, y, z, w, h, ry, tilt = 0) => { const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv, [cx, cy, cw, ch] = cell; for (let i = 0; i < 4; i++) uv.setXY(i, (cx + uv.getX(i) * cw) / 16, 1 - (cy + (1 - uv.getY(i)) * ch) / 16); g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, ry, tilt, 'YXZ')).setPosition(x, y, z)); quads.push(g); };
  const at = (key) => { const q = list.find((w) => w.key === key); return [q.x, q.y, q.w, q.h]; }, H = Math.PI / 2, days = [8, 6, 6, 1.7];
  quad(at('amn'), -6.6, 1.85, -26.992, 4.0, 0.52, 0, 0.012); quad(at('zhora'), 4.6, 1.75, -26.992, 2.3, 0.42, 0, -0.02); quad(at('ludia'), 10.5, 2.0, -51.985, 3.1, 0.69, 0, 0.015); quad(at('zhora'), 1.492, 1.75, -21.7, 1.75, 0.32, -H, 0.02);
  quad(at('domov'), -5.792, 1.35, -8.7, 0.85, 0.24, H, 0.05); quad(at('mama'), 5.792, 1.5, -14.3, 0.8, 0.2, -H, -0.04); quad(days, -5.25, 1.35, -13.388, 0.9, 0.26, 0, 0.02); quad(days, 3.2, 1.45, -9.392, 0.8, 0.24, 0, -0.03); quad(at('amn'), 4.992, 1.95, -31.6, 3.2, 0.42, -H, -0.01);
  quad([0, 8.4, 8, 7.6], -9.9, 1.25, -24.007, 2.1, 2.5, Math.PI); quad([0, 8.4, 8, 7.6], 4.0, 1.2, -13.612, 1.7, 2.35, Math.PI);
  zc.forEach((z, i) => { for (const s of [-1, 1]) { const n = i * 2 + (s > 0 ? 1 : 0); quad([8 + (n % 4) * 2, 9 + Math.floor(n / 4) * 2, 2, 1.36], s * 1.488, 2.24, z, 0.21, 0.143, -s * H); } });
  const geo = mergeGeometries(quads), mat = new THREE.MeshStandardMaterial({ name: 'writing', map: tex, transparent: true, depthWrite: false, roughness: 0.92, envMapIntensity: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.renderOrder = 1; m.name = 'writings'; world.add(m);
}
