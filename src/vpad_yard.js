// The yard side of the building in the riot (level Vpád): bedsheets with slogans hung from the windows, moving in the wind, and
// what flew out of the windows: mattresses, chairs, a table, a cupboard, broken glass.
import { THREE, canvasTex, clamp } from './core.js';
import { addCollider } from './world.js';
import { FY } from './vpad_light.js';

let seed = 23;
const rnd = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x6d2b79f5 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
const rr = (a, b) => a + rnd() * (b - a), ZF = -77.75;
const sheets = [];

function cloth(text, w, h, col) {
  return canvasTex(1024, Math.round(1024 * h / w), (x, W, H0) => {
    const H = H0 ?? Math.round(1024 * h / w); x.fillStyle = '#b9b3a3'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) { const px = rr(0, W), py = rr(0, H), R = rr(30, 190), g = x.createRadialGradient(px, py, 0, px, py, R); g.addColorStop(0, `rgba(${rnd() < 0.5 ? '88,76,54' : '205,200,188'},.13)`); g.addColorStop(1, 'rgba(120,110,90,0)'); x.fillStyle = g; x.fillRect(px - R, py - R, 2 * R, 2 * R); }
    for (let i = 0; i < 5; i++) { x.fillStyle = 'rgba(70,62,48,.16)'; x.fillRect(rr(0, W), 0, rr(2, 5), H); } x.fillStyle = 'rgba(70,62,48,.3)'; x.fillRect(0, 10, W, 2); x.fillRect(0, H - 13, W, 2);          // where it lay folded; the hem
    let fs = H * 0.62; const F = () => { x.font = `700 ${fs}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`; }; F(); while (x.measureText(text).width + text.length * 6 > W * 0.9) { fs -= 3; F(); }
    let px = (W - x.measureText(text).width - (text.length - 1) * 6) / 2; x.fillStyle = x.strokeStyle = col; x.lineJoin = 'round';
    for (const ch of text) { const q = x.measureText(ch).width; x.save(); x.translate(px + q / 2, H / 2 + fs * 0.36 + rr(-0.03, 0.03) * H); x.rotate(rr(-0.06, 0.06)); x.scale(1, rr(0.94, 1.08)); for (let k = 0; k < 3; k++) { x.globalAlpha = 0.5; x.lineWidth = rr(3, 9); x.strokeText(ch, -q / 2 + rr(-2, 2), rr(-2, 2)); x.fillText(ch, -q / 2, 0); } x.restore(); if (rnd() < 0.45) { x.globalAlpha = 0.6; x.fillRect(px + q * rr(0.2, 0.8), H / 2 + fs * 0.33, rr(3, 6), rr(0.05, 0.16) * H); x.globalAlpha = 1; } px += q + 6; }
  });
}
function sheet(B, text, x, s, w, h, col) {
  const map = cloth(text, w, h, col); map.anisotropy = 8; const g = new THREE.PlaneGeometry(w, h, 26, 9), m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, roughness: 1, side: THREE.DoubleSide }));
  m.position.set(x, FY(s) + 0.86 - h / 2, ZF + 0.1); m.receiveShadow = true; m.layers.set(2); m.userData.noAO = true; m.name = 'vp_sheet'; B.exterior.add(m);
  const p = g.attributes.position, o = { m, p, base: p.array.slice(), w, h, ph: rr(0, 9) }; sheets.push(o); hang(o, 0); g.computeBoundingSphere(); g.boundingSphere.radius += 0.5;
  const rope = new THREE.MeshStandardMaterial({ color: '#6b6250', roughness: 1 }); for (const e of [-1, 1]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 5), rope); r.position.set(x + e * (w / 2 + 0.03), FY(s) + 1.04, ZF + 0.03); r.rotation.set(-0.3, 0, e * -0.16); r.layers.set(2); B.exterior.add(r); }
}
/** held at the two upper corners: the hem sags between them, the lower part swings off the wall and falls back */
function hang(o, t) {
  const { p, base, w, h, ph } = o, a = p.array, gust = 0.5 + 0.5 * Math.sin(t * 0.37 + ph) * Math.sin(t * 0.23 + 1.7);
  for (let i = 0; i < a.length; i += 3) {
    const u = base[i] / w * 2, v = 0.5 - base[i + 1] / h, sag = (1 - u * u) * 0.09 * (1 - v * 0.4);
    a[i] = base[i] * (1 - 0.02 * v); a[i + 1] = base[i + 1] - sag;
    a[i + 2] = Math.max(-0.07, v * (0.05 + 0.2 * gust * (0.6 + 0.4 * Math.sin(t * 1.9 + u * 2.2 + ph))) + 0.035 * Math.sin(u * 9 + ph + t * 0.9) * (0.35 + v) + 0.02 * Math.sin(u * 21 + v * 5 - t * 2.3) * v);
  }
  p.needsUpdate = true;
}
export function yard(B, PROP) {
  seed = 23; sheet(B, 'AMNESTIU VŠETKÝM', -4, 2, 4.1, 0.95, '#6d1512'); sheet(B, 'CHCEME ROKOVAŤ', 11, 3, 3.9, 0.95, '#17150f'); sheet(B, 'SLOBODA', 14, 1, 3.3, 0.95, '#6d1512');
  const W2 = Math.PI / 2, put = (n, x, y, z, rx, ry, rz, hit) => { const P = PROP[n]; if (!P) return; const m = new THREE.Mesh(P.geometry, P.material); m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'YXZ'); m.castShadow = m.receiveShadow = true; B.exterior.add(m); if (hit) addCollider(new THREE.Vector3(x, hit[1] / 2, z), new THREE.Vector3(hit[0], hit[1] / 2, hit[2]), 0, null).see = true; };
  put('mattress', -4.6, 0.02, -76.1, 0, 0.5, 0); put('mattress', 11.9, 0.1, -76.5, 0.06, 2.0, 0.08); put('blanket', -2.9, 0.02, -75.3, 0, 1.1, 0);
  put('chair', -2.2, 0.24, -76.3, -W2, 0.7, 0); put('chair_wood', -6.6, 0.2, -76.4, 0, 2.2, W2); put('chair', -7.4, 0.22, -75.2, W2, 1.9, 0); put('chair', 8.1, 0.2, -76.5, 0, 0.4, -W2); put('chair_wood', 13.6, 0.24, -75.7, -W2, 2.6, 0); put('chair', 10.2, 0.12, -76.7, 0.5, 0.9, 2.7);
  put('table', 9.6, 0.42, -76.9, -W2, 0.15, 0, [0.62, 0.8, 0.4]); put('sideboard', -8.9, 0.24, -76.6, -W2, 0.35, 0, [0.85, 0.5, 0.5]); put('bucket', 6.9, 0.16, -76.4, W2, 0.8, 0);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, -0.4, 0.1, 0, 0.5, 0.5, 0, -0.2], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0.5, 1, 1, 0], 2)); g.computeVertexNormals();
  const n = 150, I = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: '#8b9698', roughness: 0.12, metalness: 0.1, side: THREE.DoubleSide }), n), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  for (let i = 0; i < n; i++) { const k = rr(0.02, 0.1); M.compose(new THREE.Vector3([-5.5, -2.5, 9.5, 12.5, 3.5, 6.5][i % 6] + rr(-0.8, 0.8) + rr(-0.5, 0.5), rr(0.012, 0.02), ZF + 0.25 + rnd() ** 1.7 * 2.2), Q.setFromEuler(E.set(rr(-0.12, 0.12), rr(0, 6.28), rr(-0.12, 0.12))), new THREE.Vector3(k, 1, k * rr(0.5, 1.4))); I.setMatrixAt(i, M); }
  I.computeBoundingSphere(); I.layers.set(2); I.receiveShadow = true; I.name = 'vp_glass'; B.exterior.add(I);
}
let time = 0;
export function updateYard(dt, on) { if (!on) return; time += clamp(dt, 0, 0.1); for (const o of sheets) hang(o, time); }
