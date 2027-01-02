// Leopoldovská vzbura — the fire on the first floor of the block (level Vpád): it eats through a heap of furniture across the
// corridor and the room behind it. All flames are one instanced draw: upright sheets turned to the eye, torn by rising noise.
// k = 1 burning … 0 out; water knocks it down from the windows inwards, what stays is a wet black heap and soot on the walls.
import { THREE, camera, clamp, canvasTex, eyes } from './core.js';
import { addCollider, refreshNav } from './world.js';
import { flameMaterial, flameMesh } from './flame.js';
import { Smoke, embers, levelSmokes } from './props.js';
import { puff } from './fx.js';
import { VL, FY } from './vpad_light.js';
import { B, PROP } from './vpad_build.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), _v = V(), _w = V(), rr = (a, b) => a + Math.random() * (b - a);
export const FIRE = V(5, FY(1), -84);
const BOX = [3.3, -86.375, 6.7, -84.0];                          // the stretch of corridor nobody gets through

const flame = flameMaterial();

export class Blaze {
  constructor() {
    this.k = 1; this.t = 0; this.wet = 0; this.pT = 0; const y = FY(1);
    const list = [], add = (x, dy, z, h, w, last = 0) => list.push([x, y + dy, z, h, w, last]);       // last: 0 goes out first … 1 last
    for (let i = 0; i < 30; i++) { const x = 5 + rr(-1.35, 1.35), z = rr(-86.1, -84.25), m = 1 - Math.abs(x - 5) / 2.2; add(x, rr(0, 0.35) * m, z, rr(0.9, 2.1) * m + 0.25, rr(0.55, 1.0), rr(0.35, 1)); }
    for (let i = 0; i < 9; i++) add(rr(4.35, 5.65), rr(0, 0.9), rr(-84.15, -83.85), rr(1.4, 2.3), rr(0.6, 0.9), rr(0.3, 0.9));          // out of the doorway
    for (const [x, z] of [[2.75, -80.2], [2.9, -79.2], [7.25, -80.0], [7.1, -79.0], [7.5, -82.4], [4.6, -81.2], [5.6, -80.1], [3.5, -82.4]]) for (let i = 0; i < 4; i++) add(x + rr(-0.5, 0.5), rr(0, 0.8), z + rr(-0.5, 0.5), rr(1.2, 2.4), rr(0.7, 1.2), rr(0, 0.6));
    for (const x of [3.5, 6.5]) for (let i = 0; i < 4; i++) add(x + rr(-0.4, 0.4), 0.95, -78.0 + rr(-0.1, 0.25), rr(1.1, 1.7), rr(0.6, 0.9), rr(0, 0.25));             // licking out of the windows
    this.m = flameMesh(list, flame); B.storeys[1].add(this.m);
    this.heap(y); this.soot(y); this.water(y);
    this.embers = [embers(V(4.8, y + 0.3, -84.9), 26), embers(V(5, y + 1.2, -78.4), 30)];
    this.smokes = [[3.5, 0.9], [6.5, 1]].map(([x, s]) => new Smoke(V(x, y + 2.25, -76.95), { n: 26, size: 1.5 * s, grow: 1.1, life: 8.5, rise: 1.6, opacity: 1.5, color: '#151210', spread: 0.8, lit: true, soot: true })); levelSmokes.push(...this.smokes);
    this.col = addCollider(V((BOX[0] + BOX[2]) / 2, y + 1.2, (BOX[1] + BOX[3]) / 2), V((BOX[2] - BOX[0]) / 2, 1.2, (BOX[3] - BOX[1]) / 2), 0, null);
  }
  /** what burns: chairs, a table, a cupboard and mattresses thrown across the corridor, charred, glowing in the cracks */
  heap(y) {
    const map = canvasTex(256, 256, (x, w) => { x.fillStyle = '#000'; x.fillRect(0, 0, w, w); for (let i = 0; i < 90; i++) { x.strokeStyle = `rgba(255,${70 + Math.random() * 70},10,${Math.random() * 0.8})`; x.lineWidth = 0.6 + Math.random() * 2; x.beginPath(); let a = Math.random() * w, b = Math.random() * w; x.moveTo(a, b); for (let k = 0; k < 5; k++) x.lineTo(a += (Math.random() - 0.5) * 34, b += (Math.random() - 0.5) * 34); x.stroke(); } }, 1);
    this.char = new THREE.MeshStandardMaterial({ color: '#14110f', roughness: 0.85, emissive: '#ff5a14', emissiveMap: map, emissiveIntensity: 1 });
    const put = (n, x, dy, z, rx, ry, rz, s = 1) => { const P = PROP[n]; if (!P) return; const m = new THREE.Mesh(P.geometry, this.char); m.position.set(x, y + dy, z); m.rotation.set(rx, ry, rz, 'YXZ'); m.scale.setScalar(s); m.layers.set(2); m.receiveShadow = true; B.storeys[1].add(m); };
    const W2 = Math.PI / 2; put('chair_wood', 4.5, 0.24, -84.7, -W2, 0.5, 0); put('chair_wood', 5.4, 0.2, -84.5, 0, 2.1, W2); put('chair', 5.7, 0.22, -85.7, W2, 0.9, 0); put('mattress', 4.2, 0.02, -85.85, 0, W2 + 0.12, 0.04, 0.92); put('table', 5.35, 0.33, -85.73, -W2, 0.12, 0, 0.8); put('crate', 4.6, 0, -84.4, 0, 0.5, 0); put('blanket', 5, 0.02, -85, 0, 1, 0);
    const pg = new THREE.BoxGeometry(1, 0.03, 0.11); for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(pg, this.char); const l = m.scale.x = rr(0.4, 1.25), tilt = rr(-0.3, 0.3) * (i % 3 ? 0.12 : 1); m.position.set(rr(3.9, 6.1), y + 0.02 + Math.abs(Math.sin(tilt)) * l / 2, i % 2 ? rr(-86.0, -85.6) : rr(-84.8, -84.45)); m.rotation.set(0, rr(-0.75, 0.75), tilt, 'YXZ');          // one end always on the floor
      m.layers.set(2); B.storeys[1].add(m); }
  }
  soot(y) {
    const tex = (up) => canvasTex(256, 256, (x, w) => { for (let i = 0; i < 260; i++) { const a = Math.random() * 6.28, r = Math.random() ** 0.7 * 118, px = 128 + Math.cos(a) * r, py = up ? 40 + Math.abs(Math.sin(a)) * r * 1.5 : 128 + Math.sin(a) * r, R = 12 + Math.random() * 34, g = x.createRadialGradient(px, py, 0, px, py, R); g.addColorStop(0, `rgba(9,7,6,${0.2 * (1 - r / 130)})`); g.addColorStop(1, 'rgba(9,7,6,0)'); x.fillStyle = g; x.fillRect(px - R, py - R, 2 * R, 2 * R); }
      x.globalCompositeOperation = 'destination-in'; for (const v of up ? [0] : [0, 1]) { const g = x.createLinearGradient(0, 0, v ? 0 : w, v ? w : 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.2, '#000'); g.addColorStop(0.8, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, w); } x.globalCompositeOperation = 'source-over'; }, 1);          // no edge of the sheet may show
    const wall = tex(true), round = tex(false), mat = (map) => new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
    const mw = mat(wall), mr = mat(round), add = (w, h, m, p, rx, ry, rz = 0) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(...p); q.rotation.set(rx, ry, rz); q.layers.set(2); q.renderOrder = 1; q.userData.noAO = true; B.storeys[1].add(q); };
    for (const x of [3.4, 5, 6.6]) { add(4.4, 3.3, mw, [x, y + 1.6, -86.37], 0, 0); add(4.4, 3.3, mw, [x, y + 1.6 + (x === 5 ? 0.02 : 0), -84.13], 0, Math.PI); }
    for (const x of [3.5, 6.5]) for (const w of [2.9, 2.3, 1.8, 1.8]) add(w, 2.9, mw, [x, y + 3.35, -77.738], 0, 0, Math.PI);          // licked up the front above the windows
    for (const x of [2.6, 5, 7.4]) add(5.4, 2.25, mr, [x, y + 3.243, -85.25], Math.PI / 2, 0); add(3.6, 2.2, mr, [5, y + 0.006, -85.25], -Math.PI / 2, 0); add(3, 2.2, mr, [5, y + 0.007, -85.25], -Math.PI / 2, 0);
  }
  /** the hoses' water: puddles spreading over the corridor and the room as the fire goes down, drops falling from the ceiling */
  water(y) {
    const pool = (seed) => canvasTex(256, 256, (x, w) => {          // a height field of soft blobs cut at one level: a rounded, irregular shore
      const bl = []; let q = seed; const r = () => (q = (q * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 16; i++) { const a = r() * 6.28, d = r() ** 0.8 * 74; bl.push([128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 13 + r() * 25]); }
      const im = x.createImageData(w, w); for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { let f = 0; for (const [a, b, R] of bl) f += (R * R) / ((i - a) ** 2 + (j - b) ** 2 + 30); f += 0.16 * Math.sin(i * 0.13 + seed) * Math.sin(j * 0.11) + 0.09 * Math.sin(i * 0.31 + j * 0.27); const e = Math.min(1, Math.max(0, (Math.min(i, j, w - 1 - i, w - 1 - j) - 3) / 14)), k = (j * w + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = 255; im.data[k + 3] = 255 * Math.min(1, Math.max(0, (f * e - 1.25) * 7)); } x.putImageData(im, 0, 0);
    });
    // what a puddle shows is worked out per pixel: the mirrored ray runs to the wall or the ceiling and takes the baked light there
    this.uT = { value: 0 }; const look = (sh) => { sh.uniforms.wT = this.uT; sh.fragmentShader = sh.fragmentShader.replace('void main() {', `uniform float wT;
      vec2 rip(vec2 p){ vec2 g = vec2(0.0); for (int i = 0; i < 3; i++) { float f = float(i), T = wT * 0.9 + f * 0.37, n = floor(T), a = fract(T); vec2 c = floor(p * 1.4) + 0.5 + 0.35 * vec2(sin(n * 12.9 + f * 5.0 + floor(p.x * 1.4) * 7.1), cos(n * 7.3 + f * 3.0 + floor(p.y * 1.4) * 9.7)), d = p * 1.4 - c; float r = length(d), w = r - a * 0.45; g += normalize(d + 1e-4) * sin(w * 60.0) * exp(-w * w * 260.0) * (1.0 - a) * 0.05; } return g; }
      void main() {`).replace('#include <opaque_fragment>', `{
        vec3 wP = vFogWP, wV = normalize(wP - cameraPosition), wN = normalize(vec3(rip(wP.xz) + 0.006 * vec2(sin(wP.x * 9.0 + wT), cos(wP.z * 11.0 - wT)), 1.0).xzy), wR = reflect(wV, wN); wR.y = abs(wR.y) + 0.001;
        bool cor = wP.z < -84.0; vec3 lo = cor ? vec3(-13.0, ${FY(1).toFixed(2)}, -86.37) : vec3(2.1, ${FY(1).toFixed(2)}, -83.85), hi = cor ? vec3(23.0, ${(FY(1) + 3.2).toFixed(2)}, -84.13) : vec3(7.9, ${(FY(1) + 3.2).toFixed(2)}, -78.0);
        vec3 q = (mix(lo, hi, step(0.0, wR)) - wP) / (abs(wR) + 1e-4) * sign(wR); float d = min(abs(q.x), min(q.y, abs(q.z))); vec3 H = wP + wR * d; float up = H.y - lo.y;
        vec3 al = up > 3.15 ? vec3(0.36, 0.35, 0.32) : up > 1.4 ? vec3(0.36, 0.34, 0.2) : vec3(0.55, 0.53, 0.46); vec4 L = texture(vpA, vpAir(H - wR * 0.4));
        vec3 rf = al * (L.rgb + L.a * vpFireCol()) * 1.7; float F = 0.2 + 0.8 * pow(1.0 - max(dot(-wV, wN), 0.0), 2.6), A = 0.62 + 0.38 * F;
        outgoingLight = outgoingLight * 0.5 + rf * F / A; diffuseColor.a *= A; }
      #include <opaque_fragment>`); };
    const mats = [71, 1234, 9091].map((n) => { const m = new THREE.MeshStandardMaterial({ map: pool(n), color: '#0d0e0e', roughness: 0.12, metalness: 0, envMapIntensity: 0, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }); m.onBeforeCompile = look; m.customProgramCacheKey = () => 'vpadPuddle'; return m; });
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); this.pools = [];
    for (const [x, z, sx, sz, ry, m, late] of [[5, -85.25, 4.2, 2.2, 0, 0, 0], [2.3, -85.35, 3.2, 1.9, 0, 1, 0.3], [7.9, -85.15, 3.4, 2.0, Math.PI, 2, 0.3], [0.2, -85.0, 1.9, 1.3, 0, 2, 0.6], [10.3, -85.5, 1.8, 1.2, Math.PI, 1, 0.6], [4.4, -81.0, 3.0, 3.6, 0, 1, 0.05], [6.3, -79.7, 2.6, 2.4, 1.57, 0, 0.1]]) {
      const q = new THREE.Mesh(g, mats[m]); q.position.set(x, y + 0.009 + this.pools.length * 0.0004, z); q.rotation.y = ry; q.renderOrder = 2; q.layers.set(2); q.userData.noAO = true; B.storeys[1].add(q); this.pools.push({ q, sx, sz, late });
    }
    this.poolMats = mats; const n = 60, pos = new Float32Array(n * 6); this.dr = Array.from({ length: n }, () => [rr(2.2, 7.8), rr(0, 1), rr(-86.2, -84.3), rr(0.7, 2.6)]);
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); this.drops = new THREE.LineSegments(dg, new THREE.LineBasicMaterial({ color: '#aeb9bd', transparent: true, opacity: 0.4, depthWrite: false })); this.drops.frustumCulled = false; this.drops.layers.set(2); this.drops.renderOrder = 3; this.drops.userData.noAO = true; B.storeys[1].add(this.drops);
  }
  flow(dt, near) {
    if (!this.hid) { this.hid = true; for (const p of this.pools) p.q.visible = false; this.drops.visible = false; }          // seen by the loading screen only, so that they are compiled
    if (!this.wet) return; const f = this.flood = Math.min(1, (this.flood ?? 0) + dt / 20), y = FY(1); if (!near) return;
    for (const m of this.poolMats) m.opacity = 0.95 * clamp(f * 4, 0, 1); this.uT.value = this.t;
    for (const p of this.pools) { const k = clamp((f - p.late) / (1 - p.late), 0, 1), e = 0.25 + 0.75 * (1 - (1 - k) ** 2); p.q.visible = k > 0; p.q.scale.set(p.sx * e, 1, p.sz * e); }
    const wet = this.k > 0 ? 1 : clamp(1 - (this.dry = (this.dry ?? 0) + dt) / 50, 0.12, 1), a = this.drops.geometry.attributes.position, n = Math.floor(this.dr.length * wet * f); this.drops.visible = n > 0; this.drops.geometry.setDrawRange(0, n * 2);
    for (let i = 0; i < n; i++) { const d = this.dr[i], c = ((this.t / d[3] + d[1]) % 1) * d[3], h = Math.max(0, 3.2 - 4.9 * c * c), l = Math.min(0.12, 0.02 + c * 0.16); a.setXYZ(i * 2, d[0], y + h, d[2]); a.setXYZ(i * 2 + 1, d[0], y + (h > 0 ? Math.min(3.2, h + l) : 0), d[2]); }
    a.needsUpdate = true;
    if ((this.k > 0 || this.dry < 12) && (this.stT = (this.stT ?? 0) - dt) < 0) { this.stT = this.k > 0 ? 0.16 : 0.4; puff(_v.set(5 + rr(-1.2, 1.2), y + rr(0.55, 0.9), -85.25 + rr(-0.45, 0.45)), _w.set(rr(-0.3, 0.3), 0.8, 0), '#8f9494', 0.25, 1.05, 1.7, 0.2); }          // steam
  }
  out() { this.col.maxY = -1e9; this.col.minY = 1e9; refreshNav(5, -85.25, 3); for (const e of this.embers) e.visible = false; }
  update(dt, near) {
    this.t += dt; const t = this.t, k = this.k, u = flame.uniforms; u.t.value = t; u.k.value = k; u.ex.value = Math.max(1, eyes.k ?? 1); this.m.visible = k > 0.01 && near;
    VL.fire.w = k <= 0 ? 0 : 3.4 * k * (0.84 + 0.12 * Math.sin(t * 11.3) + 0.08 * Math.sin(t * 23.7 + 1) + 0.07 * Math.sin(t * 5.1));
    this.char.emissiveIntensity = (0.12 + 0.88 * k) * (0.7 + 0.3 * Math.sin(t * 4.1) * Math.sin(t * 2.3)) * (k <= 0 ? 0.25 * Math.max(0, 1 - (this.cold = (this.cold ?? 0) + dt) / 25) : 1);
    if (near && k > 0 && (this.pT -= dt) < 0) { this.pT = 0.13; const w = Math.random() < 0.65 ? -1 : 1; puff(_v.set(5 + rr(-1, 1), FY(1) + 2.0 + rr(0, 0.6), -85.25 + rr(-0.3, 0.3)), _w.set(w * rr(0.5, 1.4), 0.35, 0), '#0d0b0a', 0.6, 1.75, 1.5, 0.3 * Math.min(1, k * 2)); }
    this.flow(dt, near);
    for (const s of this.smokes) { s.opacity = 1.5 * clamp(k * 1.4, 0, 1); if (this.wet > 0 && k < 0.9) s.baseCol.set('#8d8c88'); }
  }
}
void camera;
