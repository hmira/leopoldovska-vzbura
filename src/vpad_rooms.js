// What people left in the rooms of the building (level Vpád): the menu and tin plates in the canteen, the visiting rules,
// calendars with the days crossed out, pages from magazines, a child's drawing, tallies scratched into the plaster of the cells,
// clocks and the plan of the building in the offices. One atlas and one mesh a storey, the crockery instanced; its own dice.
import { THREE, canvasTex } from './core.js';
import { FY } from './vpad_light.js';

let seed = 5;
const rnd = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a), pick = (l) => l[Math.floor(rnd() * l.length)];
const A = 1024;
// name → [x, y, w, h in the atlas, width in metres]
const D = { menu: [4, 4, 220, 300, 0.42], rules: [234, 4, 220, 300, 0.42], plan: [464, 4, 340, 230, 0.62], cal: [814, 4, 200, 270, 0.27], clock: [464, 244, 150, 150, 0.32], news: [624, 284, 180, 240, 0.29], lake: [4, 314, 210, 150, 0.27], car: [224, 314, 210, 150, 0.27], kid: [4, 474, 210, 150, 0.25], girl: [814, 284, 150, 210, 0.2],
  tally: [224, 474, 380, 150, 0.8], fero: [4, 634, 380, 120, 0.85], days: [394, 634, 380, 120, 0.8], cross: [784, 534, 130, 200, 0.24] };

function paper(x, X, Y, w, h, col) { x.fillStyle = col; x.fillRect(X, Y, w, h); for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(110,85,45,${rr(0.02, 0.09)})`; const r = rr(10, 60); x.beginPath(); x.arc(X + rr(0, w), Y + rr(0, h), r, 0, 7); x.save(); x.clip(); x.fillRect(X, Y, w, h); x.restore(); } }
function draw(x) {
  const text = (t, X, Y, px, col = '#24211c', f = '700', al = 'left') => { x.fillStyle = col; x.font = `${f} ${px}px Arial`; x.textAlign = al; x.fillText(t, X, Y); x.textAlign = 'left'; };
  const at = (n, fn) => { const [X, Y, w, h] = D[n]; x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip(); x.translate(X, Y); fn(w, h); x.restore(); };
  const lines = (X, Y, w, n, st, col = 'rgba(40,38,34,.62)') => { x.fillStyle = col; for (let i = 0; i < n; i++) x.fillRect(X, Y + i * st, w * rr(0.6, 1), 1.8); };
  at('menu', (w, h) => { paper(x, 0, 0, w, h, '#cfc7ad'); text('JEDÁLNY LÍSTOK', w / 2, 32, 21, '#7a1a14', '700', 'center'); text('26. 3. – 1. 4. 1990', w / 2, 50, 12, '#24211c', '400', 'center');
    [['Po', 'šošovicová, chlieb'], ['Ut', 'zemiaky na kyslo'], ['St', 'fazuľová, knedľa'], ['Št', 'halušky s kapustou'], ['Pi', 'krupicová kaša'], ['So', 'guláš, chlieb'], ['Ne', 'polievka, ryža']].forEach(([d, t], i) => { const Y = 82 + i * 29; text(d, 14, Y, 15); text(t, 46, Y, 14, '#2d3550', '400'); x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(12, Y + 8, w - 24, 1); }); });
  at('rules', (w, h) => { paper(x, 0, 0, w, h, '#d2ccb8'); text('NÁVŠTEVNÝ', w / 2, 32, 22, '#24211c', '700', 'center'); text('PORIADOK', w / 2, 56, 22, '#24211c', '700', 'center'); for (let i = 0; i < 6; i++) { text(i + 1 + '.', 14, 88 + i * 33, 14); lines(34, 78 + i * 33, w - 50, 3, 8); } });
  at('plan', (w, h) => { paper(x, 0, 0, w, h, '#c6ccc9'); text('PLÁN BUDOVY – 1. POSCHODIE', 14, 26, 16); x.strokeStyle = '#22303c'; x.lineWidth = 3; x.strokeRect(16, 52, w - 32, 128); x.lineWidth = 2; x.strokeRect(16, 100, w - 32, 26); for (let i = 1; i < 12; i++) { const X = 16 + i * (w - 32) / 12; if (i % 2) { x.beginPath(); x.moveTo(X, 52); x.lineTo(X, 100); x.stroke(); } if (i % 3) { x.beginPath(); x.moveTo(X, 126); x.lineTo(X, 180); x.stroke(); } } x.strokeStyle = x.fillStyle = '#2f7a42'; x.lineWidth = 4; x.beginPath(); x.moveTo(w - 60, 113); x.lineTo(46, 113); x.stroke(); x.beginPath(); x.moveTo(30, 113); x.lineTo(50, 104); x.lineTo(50, 122); x.fill(); text('úniková cesta', 18, 206, 14, '#2f7a42'); });
  at('cal', (w, h) => { paper(x, 0, 0, w, h, '#d8d3c3'); x.fillStyle = '#7a1a14'; x.fillRect(0, 0, w, 62); text('MAREC', w / 2, 32, 27, '#e2dccb', '700', 'center'); text('1990', w / 2, 54, 18, '#e2dccb', '400', 'center'); ['P', 'U', 'S', 'Š', 'P', 'S', 'N'].forEach((d, i) => text(d, 22 + i * 26, 84, 14, i > 4 ? '#7a1a14' : '#24211c', '700', 'center'));
    for (let d = 1; d <= 31; d++) { const c = (d + 2) % 7, r = Math.floor((d + 2) / 7), X = 22 + c * 26, Y = 114 + r * 32; text(String(d), X, Y, 16, c > 4 ? '#7a1a14' : '#24211c', '400', 'center'); if (d < 28) { x.strokeStyle = 'rgba(30,45,110,.8)'; x.lineWidth = 2.2; x.beginPath(); x.moveTo(X - 10 + rr(-2, 2), Y + 3); x.lineTo(X + 10 + rr(-2, 2), Y - 15); x.stroke(); } } });          // 1 March 1990 was a Thursday
  at('clock', (w) => { const c = w / 2; x.fillStyle = '#3a3b3a'; x.beginPath(); x.arc(c, c, c - 1, 0, 7); x.fill(); x.fillStyle = '#d6d1c0'; x.beginPath(); x.arc(c, c, c - 9, 0, 7); x.fill(); x.strokeStyle = '#1d1c1a'; for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; x.lineWidth = i % 3 ? 3 : 6; x.beginPath(); x.moveTo(c + Math.sin(a) * (c - 15), c - Math.cos(a) * (c - 15)); x.lineTo(c + Math.sin(a) * (c - 25), c - Math.cos(a) * (c - 25)); x.stroke(); } for (const [a, l, q] of [[(5 + 40 / 60) * Math.PI / 6, 30, 6], [40 * Math.PI / 30, 46, 4]]) { x.lineWidth = q; x.lineCap = 'round'; x.beginPath(); x.moveTo(c, c); x.lineTo(c + Math.sin(a) * l, c - Math.cos(a) * l); x.stroke(); } });
  at('news', (w, h) => { paper(x, 0, 0, w, h, '#c4bda6'); text('DENNÍK', 12, 28, 26); x.fillStyle = '#24211c'; x.fillRect(10, 36, w - 20, 3); text('AMNESTIA:', 12, 64, 23); text('KOHO SA TÝKA?', 12, 86, 18); x.fillStyle = '#77736a'; x.fillRect(12, 98, 74, 56); x.fillStyle = '#565248'; x.fillRect(20, 122, 58, 32); lines(94, 100, 74, 10, 6); lines(12, 164, 72, 11, 6); lines(94, 164, 74, 11, 6); });
  at('lake', (w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#6f93ad'); g.addColorStop(0.55, '#c3ccc4'); x.fillStyle = g; x.fillRect(0, 0, w, h); for (const [c, b, a] of [['#7c8d99', 78, 34], ['#56695f', 92, 20]]) { x.fillStyle = c; x.beginPath(); x.moveTo(0, h); for (let i = 0; i <= 14; i++) x.lineTo(i * w / 14, b - (i % 2 ? rr(0.4, 1) : rr(0, 0.4)) * a); x.lineTo(w, h); x.fill(); } x.fillStyle = '#4f7487'; x.fillRect(0, 98, w, h); x.fillStyle = 'rgba(220,230,230,.3)'; for (let i = 0; i < 30; i++) x.fillRect(rr(0, w), rr(100, h), rr(6, 30), 1.2); x.strokeStyle = '#ddd8c8'; x.lineWidth = 8; x.strokeRect(0, 0, w, h); });
  at('car', (w, h) => { x.fillStyle = '#a9a48f'; x.fillRect(0, 0, w, h); x.fillStyle = '#6d6a62'; x.fillRect(0, 104, w, h); x.fillStyle = '#96281e'; x.beginPath(); x.moveTo(24, 104); x.lineTo(26, 80); x.lineTo(62, 74); x.lineTo(84, 50); x.lineTo(138, 50); x.lineTo(156, 74); x.lineTo(186, 80); x.lineTo(188, 104); x.fill(); x.fillStyle = '#2c3a42'; x.beginPath(); x.moveTo(70, 74); x.lineTo(88, 55); x.lineTo(108, 55); x.lineTo(108, 74); x.fill(); x.beginPath(); x.moveTo(113, 74); x.lineTo(113, 55); x.lineTo(135, 55); x.lineTo(148, 74); x.fill(); for (const X of [58, 154]) { x.fillStyle = '#191919'; x.beginPath(); x.arc(X, 104, 16, 0, 7); x.fill(); x.fillStyle = '#b9b7b0'; x.beginPath(); x.arc(X, 104, 7, 0, 7); x.fill(); } text('AUTO MOTO 90', 12, 26, 18, '#e8e2d0'); });
  at('kid', (w, h) => { paper(x, 0, 0, w, h, '#dcd8ca'); x.lineWidth = 3.5; x.lineCap = 'round'; const L = (c, ...p) => { x.strokeStyle = c; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(p[i] + rr(-1.5, 1.5), p[i + 1] + rr(-1.5, 1.5)); x.stroke(); }; L('#a33a22', 30, 118, 30, 72, 86, 72, 86, 118, 30, 118); L('#a33a22', 24, 72, 58, 40, 92, 72); L('#3a5a9a', 40, 118, 40, 94, 54, 94, 54, 118); for (let i = 0; i < 26; i++) L('#4d8a3c', i * 8.4, 124, i * 8.4 + 3, 114); x.strokeStyle = '#d2a01c'; x.beginPath(); x.arc(180, 30, 14, 0, 7); x.stroke(); for (let i = 0; i < 8; i++) { const a = i * 0.785; L('#d2a01c', 180 + Math.cos(a) * 19, 30 + Math.sin(a) * 19, 180 + Math.cos(a) * 28, 30 + Math.sin(a) * 28); } for (const [X, H, c] of [[118, 34, '#3a5a9a'], [146, 30, '#a33a6a'], [168, 20, '#4d8a3c']]) { x.strokeStyle = c; x.beginPath(); x.arc(X, 118 - H, 6, 0, 7); x.stroke(); L(c, X, 124 - H, X, 108); L(c, X - 7, 118, X, 107, X + 7, 118); L(c, X - 10, 130 - H, X, 128 - H, X + 10, 130 - H); } text('OCKO VRÁŤ SA', 62, 20, 13, '#3a5a9a', '400'); });
  at('girl', (w, h) => { paper(x, 0, 0, w, h, '#b9a68a'); text('VARIETÉ', w / 2, 34, 26, '#7a1a14', '700', 'center'); text('90', w / 2, 118, 78, '#2d3550', '700', 'center'); x.fillStyle = '#7a1a14'; for (let i = 0; i < 5; i++) x.fillRect(18 + i * 24, 140, 14, 34); text('PROGRAM', w / 2, 196, 15, '#24211c', '700', 'center'); });
  const scratch = (fn) => { for (const [o, c, l] of [[1.4, 'rgba(225,218,196,.6)', 4.5], [0, 'rgba(34,28,21,.9)', 4]]) { x.save(); x.translate(o, o); x.strokeStyle = c; x.lineWidth = l; x.lineCap = 'round'; fn(); x.restore(); } };
  const marks = []; for (let r = 0; r < 3; r++) for (let g = 0; g < 7 - r; g++) for (let i = 0; i < 5; i++) { const X = 14 + g * 52, Y = 12 + r * 46; marks.push(i < 4 ? [X + i * 8 + rr(-1.5, 1.5), Y + rr(-2, 2), X + i * 8 + rr(-1.5, 1.5), Y + 32 + rr(-3, 3)] : [X - 5, Y + 26, X + 31, Y + 6]); }
  at('tally', () => scratch(() => { for (const [a, b, c, d] of marks) { x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); } }));
  const cut = (n, t, px) => at(n, (w, h) => { x.font = `400 ${px}px "Bradley Hand", "Marker Felt", "Segoe Print", cursive`; scratch(() => x.strokeText(t, 12, h * 0.66)); });
  cut('fero', 'FERO  1987', 58); cut('days', 'ešte 412 dní', 56);
  at('cross', (w, h) => { x.fillStyle = '#3d2817'; x.fillRect(w / 2 - 11, 8, 22, h - 16); x.fillRect(18, 54, w - 36, 21); x.fillStyle = 'rgba(200,170,120,.25)'; x.fillRect(w / 2 - 11, 8, 4, h - 16); x.fillRect(18, 54, w - 36, 4); });
}
const WALL = { canteen: ['menu', 'clock', 'news'], kitchen: ['menu', 'clock'], visit: ['rules', 'clock', 'plan'], guard: ['plan', 'cal', 'clock', 'rules'], lockers: ['cal', 'girl'], office: ['plan', 'cal', 'clock', 'news'], culture: ['girl', 'lake', 'news', 'cal'], dorm: ['cal', 'lake', 'car', 'girl', 'news', 'kid'], last: ['cal', 'car', 'kid', 'news', 'lake'] };
const CELL = ['cal', 'lake', 'car', 'kid', 'news', 'tally', 'tally', 'fero', 'days', 'girl'];

export function dressRooms(B, placed) {
  seed = 5; const tex = canvasTex(A, A, draw); tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 });
  const lathe = (p) => new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), 18), tin = new THREE.MeshStandardMaterial({ color: '#aaa89c', roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide }), enamel = new THREE.MeshStandardMaterial({ color: '#8f9aa0', roughness: 0.35, side: THREE.DoubleSide });
  const plate = lathe([[0, 0.004], [0.068, 0.004], [0.082, 0.022], [0.112, 0.028], [0.115, 0.026]]), mug = lathe([[0, 0.003], [0.036, 0.003], [0.038, 0.01], [0.04, 0.078], [0.042, 0.08]]);
  for (let s = 0; s < 4; s++) {
    const o = { p: [], n: [], u: [], i: [] }, high = ['wardrobe', 'locker', 'bunk'].flatMap((k) => (placed[s].get(k) ?? []).map((m) => [m.elements[12], m.elements[14]]));
    for (const r of B.rooms) {
      const list = r.type === 'cell' ? CELL : WALL[r.type]; if (r.s !== s || !list) continue;
      const n = r.type === 'cell' ? 4 + Math.floor(rnd() * 3) : Math.min(list.length, r.type === 'dorm' ? 4 : 3), left = [...list], used = [[], []];
      const names = r.name === 'Kaplánka' ? ['cross', 'cal'] : Array.from({ length: n }, () => left.splice(r.type === 'cell' || r.type === 'dorm' ? Math.floor(rnd() * left.length) : 0, 1)[0]);
      for (const name of names) {
        const [X, Y, w, h, W] = D[name], H = W * h / w, big = /tally|fero|days/.test(name);
        for (let t = 0; t < 24; t++) {
          const e = rnd() < 0.5 ? 0 : 1, z = rr(r.iz0 + 0.35 + W / 2, r.iz1 - 0.35 - W / 2), x = e ? r.ix1 - 0.004 : r.ix0 + 0.004, f = e ? -1 : 1;
          if (used[e].some(([a, b]) => Math.abs(z - a) < (W + b) / 2 + 0.06)) continue;
          const over = high.some(([a, b]) => Math.abs(a - x) < 0.75 && Math.abs(b - z) < 0.45 + W / 2); if (over && t < 18) continue;
          used[e].push([z, W]); const y = FY(s) + (name === 'clock' || name === 'cross' ? 2.25 : big ? rr(1.0, 1.35) : rr(1.5, 1.75)) + (over ? 0.4 : 0), a = name === 'clock' ? 0 : rr(-0.05, 0.05), k = o.p.length / 3;
          for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const U = u * W / 2, Vv = v * H / 2; o.p.push(x, y + Vv * Math.cos(a) + U * Math.sin(a), z - f * (U * Math.cos(a) - Vv * Math.sin(a))); o.n.push(f, 0, 0); o.u.push((X + (u + 1) / 2 * w) / A, 1 - (Y + (1 - v) / 2 * h) / A); } o.i.push(k, k + 1, k + 2, k, k + 2, k + 3); break;
        }
      }
    }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2)); G.setIndex(o.i); G.computeBoundingSphere();
    const m = new THREE.Mesh(G, mat); m.name = 'vp_rooms_' + s; m.layers.set(2); m.renderOrder = 1; m.receiveShadow = true; m.userData.noAO = true; B.storeys[s].add(m);
    // the crockery stands on the tables still on their legs; a few pieces were swept off
    const pl = [], mu = [], v = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    for (const T of placed[s].get('table') ?? []) {
      if (T.elements[5] < 0.98 || Math.abs(T.elements[13] - FY(s)) > 0.02) continue; const r = B.rooms.find((q) => q.s === s && T.elements[12] > q.x0 && T.elements[12] < q.x1 && T.elements[14] > q.iz0 && T.elements[14] < q.iz1); if (!r || !/canteen|cell|dorm|last|kitchen|guard|visit/.test(r.type)) continue;
      const lots = r.type === 'canteen' || r.type === 'kitchen' ? 4 : 1; for (let i = 0; i < lots; i++) { const lx = r.type === 'canteen' || r.type === 'kitchen' ? (i % 2 ? 0.3 : -0.3) + rr(-0.07, 0.07) : rr(-0.35, 0.35), lz = (i > 1 ? 0.2 : -0.2) + rr(-0.05, 0.05), off = rnd() < 0.18; v.set(lx, 0.752, lz).applyMatrix4(T); if (off) { v.x += rr(-0.7, 0.7); v.z += 0.75; v.y = FY(s) + 0.008; if (v.z > r.iz1 - 0.2) continue; }
        if (rnd() < 0.75) pl.push(new THREE.Matrix4().compose(v, Q.setFromEuler(E.set(0, rr(0, 6), 0)), one)); v.x += rr(0.13, 0.17) * (lx > 0 ? -1 : 1); if (rnd() < 0.7) { const lie = off || rnd() < 0.2; mu.push(new THREE.Matrix4().compose(lie ? v.clone().setY(v.y + 0.041) : v, Q.setFromEuler(E.set(lie ? Math.PI / 2 : 0, rr(0, 6), 0, 'YXZ')), one)); } }
    }
    for (const [g, l, mt] of [[plate, pl, tin], [mug, mu, enamel]]) if (l.length) { const I = new THREE.InstancedMesh(g, mt, l.length); l.forEach((q, i) => I.setMatrixAt(i, q)); I.computeBoundingSphere(); I.layers.set(2); I.receiveShadow = true; B.storeys[s].add(I); }
  }
}
