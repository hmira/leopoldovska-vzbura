// Leopoldovská vzbura — who wears what: the five officers of the gate level. They all share the one baked officer model
// (models/Officer.glb.json); its helmet, collar, patches and pouches are separate pieces of the mesh, so a kit leaves some of
// them out, re-dyes the cloth in the shader and adds its own headgear, belt leather, bag, radio or shield.
// The look follows the period footage: units thrown together overnight — steel helmets and pale flak vests, field caps,
// berets, camouflage next to plain olive, brown leather pouches, red armbands so they know each other.
import { THREE, scene, canvasTex } from './core.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { humanize } from './humanize.js';
import { putOnUniform } from './uniforms.js';
import { kitPart, EYES } from './kit.js';
import { wearFace, faceOf } from './squad_faces.js';
import { sizeOf } from './two_men.js';
import { followBone } from './thrift.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const std = (color, roughness = 0.9, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

/* ───────────── The pieces of the body mesh ───────────── */
let PIECES = null;             // [{ tag, idx: [vertex indices] }] — tag: helmet | patch | pouch | body
function pieces(geo) {
  if (PIECES) return PIECES;
  const P = geo.attributes.position, ix = geo.index.array, N = P.count, key = new Map(), par = new Int32Array(N);
  for (let i = 0; i < N; i++) { const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`; if (!key.has(k)) key.set(k, i); par[i] = key.get(k); }
  const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  for (let i = 0; i < ix.length; i += 3) { const a = find(ix[i]); par[find(ix[i + 1])] = a; par[find(ix[i + 2])] = a; }
  const C = new Map();
  for (let i = 0; i < ix.length; i++) {
    const v = ix[i], r = find(v); let c = C.get(r);
    if (!c) C.set(r, c = { idx: [], lo: [9, 9, 9], hi: [-9, -9, -9] });
    c.idx.push(v);
    for (let q = 0; q < 3; q++) { const x = P.getComponent(v, q); c.lo[q] = Math.min(c.lo[q], x); c.hi[q] = Math.max(c.hi[q], x); }
  }
  // the model stands in a T-pose facing −Z, feet at y = 0
  for (const c of C.values()) {
    const tris = c.idx.length / 3, [x0, y0, z0] = c.lo, [x1, y1, z1] = c.hi, w = Math.max(-x0, x1);
    c.tag = 'body';
    if (y0 > 1.53 && y1 > 1.59 && w > 0.1 && w < 0.2 && tris !== 1024) c.tag = 'helmet';
    else if (y0 > 1.28 && y1 < 1.4 && w < 0.14 && (z0 > 0.14 || z1 < -0.1) && tris < 400) c.tag = 'patch';
    else if (y0 > 1.08 && y1 < 1.3 && tris <= 108 && (z1 < -0.12 || w > 0.175)) c.tag = 'pouch';
  }
  return (PIECES = [...C.values()]);
}

/* ───────────── Re-dyeing the cloth: the blue of the vest and the olive of the fatigues become the kit's colours ───────────── */
function dye(mat, kit) {
  const m = mat.clone();
  const u = {
    uVest: { value: new THREE.Color(kit.vest ?? '#323e58') }, uVestK: { value: kit.vest ? 1 : 0 },
    uCloth: { value: new THREE.Color(kit.cloth ?? '#545a42') }, uClothK: { value: kit.cloth ? 1 : 0 },
    uCamo: { value: kit.camo ? 1 : 0 }, uBand: { value: new THREE.Color(kit.band ?? '#a01b16') }, uBandK: { value: kit.band ? (kit.bandSide === 'right' ? -1 : 1) : 0 },
    uSkin: { value: new THREE.Color(kit.skin ?? '#ffffff') },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vBind;
      #define KIT_SKIN uSkin
      uniform vec3 uVest, uCloth, uBand, uSkin; uniform float uVestK, uClothK, uCamo, uBandK;
      float gH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float gN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(gH(i), gH(i + vec3(1,0,0)), f.x), mix(gH(i + vec3(0,1,0)), gH(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(gH(i + vec3(0,0,1)), gH(i + vec3(1,0,1)), f.x), mix(gH(i + vec3(0,1,1)), gH(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float gF(vec3 p) { return gN(p) * 0.6 + gN(p * 2.3 + 5.0) * 0.28 + gN(p * 5.1 + 9.0) * 0.12; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec3 c = diffuseColor.rgb; float l = dot(c, vec3(0.3, 0.55, 0.15));
        float blue = smoothstep(1.15, 1.5, c.b / max(c.r, 1e-4)) * smoothstep(1.0, 1.2, c.b / max(c.g, 1e-4));
        float olive = smoothstep(1.2, 1.5, c.g / max(c.b, 1e-4)) * smoothstep(0.96, 1.04, c.g / max(c.r, 1e-4));
        float skin = smoothstep(1.35, 1.7, c.r / max(c.g, 1e-4)) * smoothstep(0.06, 0.16, l);
        vec3 cloth = uCloth;
        if (uCamo > 0.5) {              // ČSLA vz. 60 „jehličí“ (rain pattern): short dark vertical dashes thick on light khaki
          float u = (vBind.x + vBind.z * 0.83) / 0.011, v = vBind.y / 0.034;
          float col = floor(u), fu = fract(u);
          float row = floor(v + gH(vec3(col, 3.1, 0.0)) * 7.0), fv = fract(v + gH(vec3(col, 3.1, 0.0)) * 7.0);
          float r = gH(vec3(col, row, 1.7)), len = 0.35 + 0.55 * gH(vec3(col, row, 8.3));
          float dash = step(r, 0.42) * step(abs(fu - 0.5), 0.17) * step(fv, len);
          cloth = mix(vec3(0.2, 0.19, 0.13), vec3(0.17, 0.17, 0.115), smoothstep(0.4, 0.7, gF(vBind * 6.0)));   // faded unevenly
          cloth = mix(cloth, mix(vec3(0.05, 0.056, 0.03), vec3(0.075, 0.05, 0.03), step(0.5, gH(vec3(col, row, 4.4)))), dash * 0.9);
        }
        c = mix(c, uVest * clamp(l / 0.042, 0.35, 1.7), blue * uVestK);
        c = mix(c, cloth * clamp(l / 0.085, 0.35, 1.6), olive * max(uClothK, uCamo));
        c = mix(c, c * uSkin, skin);
        float arm = vBind.x * uBandK;                        // a strip of red cloth tied round the upper arm
        float band = step(0.001, abs(uBandK)) * smoothstep(0.292, 0.296, arm) * smoothstep(0.392, 0.388, arm);
        c = mix(c, uBand * clamp(l / 0.085, 0.55, 1.35) * (0.85 + 0.3 * gN(vBind * vec3(160.0, 30.0, 30.0))), band);
        diffuseColor.rgb = c;
      }`);
  };
  m.customProgramCacheKey = () => 'officer-dye';
  return m;
}

/* ───────────── Headgear (built round the head of the bind pose: centre (0, 1.7, −0.025), facing +Z) ───────────── */
const HEAD = V(0, 1.7, -0.025);
function lathe(points, sx, sz, mat) {
  const m = new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 48), mat);
  m.scale.set(sx, 1, sz); return m;
}
const weave = canvasTex(128, 128, (x, w, h) => {
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 5200; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.16})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 4, 1); }
  for (let i = 0; i < 14; i++) { x.fillStyle = `rgba(60,48,30,${Math.random() * 0.12})`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 4 + Math.random() * 18, 0, 7); x.fill(); }
}, 2);
const scuffs = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 500; i++) { x.strokeStyle = `rgba(30,28,24,${Math.random() * 0.3})`; x.lineWidth = 0.5 + Math.random() * 1.6; const a = Math.random() * w, b = Math.random() * h; x.beginPath(); x.moveTo(a, b); x.lineTo(a + (Math.random() - 0.5) * 26, b + (Math.random() - 0.5) * 14); x.stroke(); }
  for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(70,56,38,${Math.random() * 0.16})`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 3 + Math.random() * 20, 0, 7); x.fill(); }
});
const cloth = (c) => std(c, 0.95, 0, { map: weave, side: THREE.DoubleSide });
const leather = () => std('#6b3f22', 0.55, 0, { map: scuffs });
const badge = () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.004, 12), std('#b59a4c', 0.35, 0.9)); m.rotation.x = Math.PI / 2; return m; };


/* ───────────── Belt leather, bag, radio, shield ───────────── */
function pouch(w = 0.075, h = 0.115, d = 0.045) {
  const g = new THREE.Group(), m = leather();
  g.add(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.008), m));
  const flap = new THREE.Mesh(new RoundedBoxGeometry(w + 0.007, h * 0.46, d + 0.01, 3, 0.008), m); flap.position.y = h * 0.29; g.add(flap);
  const st = new THREE.Mesh(new THREE.BoxGeometry(0.014, h * 0.5, 0.003), std('#4a2a15', 0.6)); st.position.set(0, 0, d / 2 + 0.006); g.add(st);
  const bk = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.013, 0.004), std('#a89a6a', 0.4, 0.8)); bk.position.set(0, -h * 0.02, d / 2 + 0.008); g.add(bk);
  return g;
}
export function maskBag() {                                     // the canvas gas-mask bag every man in the footage has on his hip
  const g = new THREE.Group(), m = cloth('#85805f');
  g.add(new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.23, 0.09, 4, 0.025), m));
  const flap = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.13, 0.1, 4, 0.02), m); flap.position.y = 0.058; g.add(flap);
  for (const x of [-0.06, 0.06]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.1, 0.004), cloth('#5d5840')); s.position.set(x, -0.01, 0.052); g.add(s); }
  return g;
}
function backRadio() {
  const g = new THREE.Group(), m = std('#4c5340', 0.6, 0.2, { map: scuffs });
  g.add(new THREE.Mesh(new RoundedBoxGeometry(0.27, 0.33, 0.095, 3, 0.012), m));
  const top = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.05, 0.085, 3, 0.01), std('#2a2c28', 0.6)); top.position.y = 0.175; g.add(top);
  for (const x of [-0.07, -0.02]) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.022, 12), std('#15150f', 0.5)); k.position.set(x, 0.21, 0); g.add(k); }
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.006, 1.25, 6), std('#1c1d1a', 0.5, 0.4)); ant.position.set(0.1, 0.81, 0); g.add(ant); g.userData.ant = ant;
  for (const x of [-0.09, 0.09]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.34, 0.004), cloth('#5d5840')); s.position.set(x, 0, -0.051); g.add(s); }
  return g;
}
const shieldTex = canvasTex(256, 512, (x, w, h) => {
  x.fillStyle = '#b9bec2'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) { x.strokeStyle = `rgba(${Math.random() < 0.5 ? '30,32,36' : '240,242,245'},${Math.random() * 0.28})`; x.lineWidth = 0.6 + Math.random() * 1.5; const a = Math.random() * w, b = Math.random() * h; x.beginPath(); x.moveTo(a, b); x.lineTo(a + (Math.random() - 0.5) * 60, b + (Math.random() - 0.5) * 60); x.stroke(); }
  for (let i = 0; i < 26; i++) { const a = Math.random() * w, b = Math.random() * h, r = 4 + Math.random() * 9; const g = x.createRadialGradient(a, b, 0, a, b, r); g.addColorStop(0, 'rgba(25,26,28,.55)'); g.addColorStop(1, 'rgba(25,26,28,0)'); x.fillStyle = g; x.fillRect(a - r, b - r, 2 * r, 2 * r); }
  const g = x.createLinearGradient(0, h * 0.6, 0, h); g.addColorStop(0, 'rgba(90,78,58,0)'); g.addColorStop(1, 'rgba(90,78,58,.5)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
});
/** A curved duralumin shield with a sight window; origin = the hand on its handle, +Z = outward. */
export function makeShield() {
  const g = new THREE.Group();
  const metal = std('#c4c9cc', 0.42, 0.75, { map: shieldTex, side: THREE.DoubleSide });
  const R = 0.62, half = 0.46;                        // radius of the curve, half the arc (rad) → 0.57 m wide
  const bent = (y0, y1, a0, a1, mat, r = R) => {
    const c = new THREE.CylinderGeometry(r, r, y1 - y0, 20, 1, true, a0, a1 - a0);
    const m = new THREE.Mesh(c, mat); m.position.set(0, (y0 + y1) / 2, -R + 0.07); return m;
  };
  g.add(bent(-0.62, 0.22, -half, half, metal), bent(0.36, 0.46, -half, half, metal), bent(0.22, 0.36, -half, -0.28, metal), bent(0.22, 0.36, 0.28, half, metal));
  g.add(bent(0.22, 0.36, -0.28, 0.28, std('#a9bcc4', 0.08, 0.1, { transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }), R - 0.004));
  const rim = std('#3a3d40', 0.5, 0.6);
  for (const y of [-0.62, 0.46]) { const t = new THREE.Mesh(new THREE.TorusGeometry(R, 0.008, 8, 24, half * 2), rim); t.rotation.set(Math.PI / 2, 0, Math.PI / 2 - half); t.position.set(0, y, -R + 0.07); g.add(t); }
  for (const s of [-1, 1]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.08, 8), rim); t.position.set(Math.sin(s * half) * R, -0.08, Math.cos(half) * R - R + 0.07); g.add(t); }
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 10), leather()); h.rotation.z = Math.PI / 2; h.position.z = 0.0; g.add(h);
  for (const k of [-1, 1]) {                          // the handle stands on two riveted brackets
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.060), rim); b.position.set(k * 0.079, 0, 0.028); g.add(b);
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.06, 0.004), rim); f.rotation.y = k * 0.127; f.position.set(k * 0.079, 0, 0.0585); g.add(f);
  }
  return g;
}
export function makeBaton() {
  const g = new THREE.Group(), m = std('#17181a', 0.5);
  const a = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.0165, 0.62, 14), m); a.position.y = 0.2; g.add(a);
  const r = new THREE.Mesh(new THREE.TorusGeometry(0.0185, 0.0045, 8, 16), m); r.rotation.x = Math.PI / 2; r.position.y = 0.05; g.add(r);
  return g;
}
// a flat strap laid over the torso: points in the officer's frame, `out` = from the body's axis outward
function strap(points, width, mat) {
  const c = new THREE.CatmullRomCurve3(points), n = 40, pos = [], idx = [], uv = [];
  for (let i = 0; i <= n; i++) {
    const p = c.getPoint(i / n), t = c.getTangent(i / n), out = V(p.x * 0.6, 0.0, p.z + 0.02).normalize(), s = t.clone().cross(out).normalize().multiplyScalar(width / 2);
    for (const k of [-1, 1]) { pos.push(p.x + s.x * k, p.y + s.y * k, p.z + s.z * k); uv.push(k * 0.5 + 0.5, i / 4); }
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

/* ───────────── The kits ───────────── */
/* No two men alike: the units were thrown together overnight from the VB, the emergency regiment and the prison guard (ZVJS). wear = src/uniforms.js; hat: a part of src/kit.js with its colours. */
const cap = (crown, band = crown, piping = '#8c2226', cord = '#b9b5a6') => ['cap', { crown, band, piping, cord }];
const TAN = '#a35f2c', BROWN = '#4a2915', DARK = '#26201b';
export const KITS = {
  // Kňazovič, the player: olive working uniform, dark blue flak vest, the riot helmet with its visor, tan holster
  riot: { who: 'SOKOL-1', wear: { top: 'blouse', legs: 'trousers', cloth: '#575c43', vest: '#3c4a60', belt: BROWN, gear: [['holster', -78, { c: { tan: TAN } }], ['mags', 40], ['pouch', 74], ['torch', 172], ['pouch', 140]] }, helmet: true, cloth: '#575c43', drop: ['patch'] },
  // Bajza: grey-green uniform, pale vest, steel helmet, the canvas bag on his hip
  bajza: { who: 'SOKOL-2', wear: { top: 'blouse', legs: 'slacks', cloth: '#4e5a55', legsCloth: '#454f4c', vest: '#616c76', belt: DARK, gear: [['holster', -74, { c: { tan: BROWN } }], ['satchel', 88], ['canteen', 176], ['baton', 128]] }, hat: ['helmet', { steel: '#565b47' }], cloth: '#4e5a55', drop: ['helmet'], mustache: true },
  // the signaller: olive, pale flak vest, steel helmet, the section's radio on his back
  flak: { wear: { top: 'blouse', legs: 'trousers', cloth: '#5a5d42', vest: '#5f6b78', belt: BROWN, gear: [['holster', -78], ['mags', 38], ['satchel', 96], ['pouch', -140], ['radio']] }, hat: ['helmet', { steel: '#4c533c' }], cloth: '#5a5d42', drop: ['helmet'], mustache: false },
  // a district policeman: the peaked cap, a red armband
  field: { wear: { top: 'blouse', legs: 'trousers', cloth: '#5b5f4c', belt: BROWN, gear: [['holster', -76], ['mags', 42], ['torch', 80], ['pouch', 168]], band: '#a8201a', bandSide: 'left' }, hat: cap('#5b5f4c', '#4c5040'), cloth: '#5b5f4c', drop: ['helmet'], mustache: true, skin: '#f3e2d6' },
  // camouflage, maroon beret, armband on the other sleeve, a rucksack
  para: { wear: { top: 'blouse', legs: 'trousers', cloth: '#6c6549', camo: true, belt: '#3f3a28', beltKind: 'canvas', canvas: '#66633f', gear: [['pack'], ['mags', 40], ['mags', -42], ['canteen', -104], ['pouch', 100]], band: '#b3231c', bandSide: 'right' }, hat: ['beret', { crown: '#5a161c', sweat: '#17130f' }], cloth: '#555', drop: ['helmet'], mustache: false, skin: '#e2c6b4' },
  // the man with the mask (photo): grey-green jacket, deep steel helmet, gas mask, light bag in front, the big tan holster
  gas: { wear: { top: 'blouse', legs: 'trousers', cloth: '#5e655c', legsCloth: '#4c5244', belt: BROWN, canvas: '#a39c80', gear: [['holster', -72, { c: { tan: '#b0672f', brown: '#a35f2c' } }], ['satchel', 48, { c: { canvas: '#a39c80' } }], ['canteen', 165]] }, hat: ['helmet', { steel: '#494d42' }], mask: true, cloth: '#5e655c', drop: ['helmet'], mustache: false },
  // from the back (photo): olive jacket, smooth grey-blue vest, a light strap across, the bag low on the belt, a baton
  vestman: { wear: { top: 'blouse', legs: 'trousers', cloth: '#5f5d40', legsCloth: '#54543c', vest: '#6a7889', belt: '#6b3a1a', canvas: '#b0a88a', gear: [['holster', -84, { c: { tan: '#b0672f' } }], ['satchel', 150, { c: { canvas: '#9d9576' } }], ['pouch', -150, { c: { brown: '#b0672f' } }], ['baton', 110]] }, hat: ['helmet', { steel: '#53563f' }], cloth: '#5f5d40', drop: ['helmet'], mustache: true, skin: '#f0dccf' },
  // a second man of the emergency regiment: dark overalls, dark helmet
  shield2: { wear: { top: 'blouse', legs: 'trousers', cloth: '#3d434b', legsCloth: '#363b42', vest: '#566070', belt: '#8a8674', beltKind: 'canvas', gear: [['slung'], ['holster', -96, { c: { tan: BROWN } }], ['mags', 52], ['canteen', 170]] }, hat: ['helmet', { steel: '#3d4350', strap: DARK }], cloth: '#3d434b', drop: ['helmet'], shield: true, mustache: false, skin: '#f0dccf' },
  // the driver: an old wool jacket, cap pushed up, nothing on the belt but the holster
  driver: { wear: { top: 'tunic', legs: 'slacks', cloth: '#66674f', legsCloth: '#4f523f', kind: 'wool', belt: BROWN, board: '#66674f', tab: '#8c1f24', shirt: '#a9ab93', tie: '#3a3c2c', brass: true, dirt: 0.4, gear: [['holster', -84]] }, hat: cap('#66674f', '#55583f'), cloth: '#66674f', drop: ['helmet'], mustache: false },
  // the prologue's day room: the same men without the gear
  offStefko: { wear: { top: 'tunic', legs: 'slacks', cloth: '#5a5e48', kind: 'wool', belt: false, board: '#5a5e48', tab: '#8c1f24', shirt: '#a9ab93', tie: '#3a3c2c', brass: true, dirt: 0.1 }, cloth: '#5a5e48', drop: ['helmet'], mustache: true, skin: '#f3e2d6' },
  offMraz: { wear: { top: 'blouse', legs: 'trousers', cloth: '#4d5966', legsCloth: '#434d59', belt: DARK, dirt: 0.15 }, cloth: '#4d5966', drop: ['helmet'], mustache: false },
  offKollar: { wear: { top: 'blouse', legs: 'trousers', cloth: '#6c6549', camo: true, belt: '#3f3a28', beltKind: 'canvas', dirt: 0.2 }, cloth: '#6c6549', drop: ['helmet'], mustache: true, skin: '#e8d3c4' },
  offBajza: { who: 'Bajza', wear: { top: 'blouse', legs: 'slacks', cloth: '#4e5a55', legsCloth: '#454f4c', belt: DARK, dirt: 0.15, gear: [['holster', -76, { c: { tan: BROWN } }]] }, cloth: '#4e5a55', drop: ['helmet'], mustache: true },
  // Kapitola 7: the section that breaks into the corridors (SOKOL-2 with the pick is Bajza)
  crewPick: { who: 'SOKOL-2', wear: { top: 'blouse', legs: 'slacks', cloth: '#4e5a55', legsCloth: '#454f4c', belt: DARK, gear: [['satchel', 92], ['pouch', -60], ['canteen', -120]], dirt: 0.8 }, hat: ['helmet', { steel: '#565b47' }], cloth: '#4e5a55', drop: ['helmet'], mustache: false, skin: '#f1ddd0' },
  crewCap: { wear: { top: 'coat', legs: 'slacks', cloth: '#51563f', legsCloth: '#474b39', kind: 'wool', belt: BROWN, board: '#51563f', brass: true, dirt: 0.6, gear: [['holster', -80, { c: { tan: BROWN } }], ['mags', 40]] }, hat: cap('#565b45', '#484c39'), cloth: '#51563f', drop: ['helmet'], mustache: true, skin: '#eed8c9' },
  crewBeam: { wear: { top: 'blouse', legs: 'trousers', cloth: '#33383f', legsCloth: '#2d3137', belt: DARK, gear: [['holster', -78, { c: { tan: DARK } }], ['pouch', 70], ['torch', 130]], dirt: 0.8 }, hat: ['helmet', { steel: '#3f432d' }], cloth: '#33383f', drop: ['helmet'], mustache: false, skin: '#e8d0c0' },
  // the firemen: dark canvas suits, broad webbing belts, white helmets
  fire: { wear: { top: 'blouse', legs: 'trousers', cloth: '#2c3038', kind: 'canvas', belt: '#a39570', beltKind: 'canvas', gear: [['torch', 60], ['pouch', -70, { c: { brown: '#2a1d14' } }]], dirt: 0.7 }, hat: ['helmet', { steel: '#d5d2c6', strap: DARK }], cloth: '#2c3038', drop: ['helmet'], mustache: true },
  // the commander of the section: service jacket, shirt and tie, gilt buttons, belt with the holster
  tunic: { wear: { top: 'tunic', legs: 'slacks', cloth: '#5c5f49', kind: 'wool', belt: BROWN, board: '#5c5f49', tab: '#8c1f24', shirt: '#a9ab93', tie: '#3a3c2c', brass: true, dirt: 0.2, gear: [['holster', -78, { c: { tan: BROWN } }], ['satchel', 100, { c: { canvas: '#4a2915', web: '#4a2915' } }]] }, hat: cap('#5c5f49', '#4c5040', '#8c2226', '#c9a24a'), cloth: '#5c5f49', drop: ['helmet'], mustache: true, skin: '#f0dccf' },
  // the guard at the wall: greatcoat, belt over it
  coat: { wear: { top: 'coat', legs: 'slacks', cloth: '#555a48', legsCloth: '#4a4e3e', kind: 'wool', belt: BROWN, board: '#555a48', brass: true, dirt: 0.3, gear: [['holster', -80], ['mags', 40], ['torch', 82]] }, hat: cap('#5a5e4a', '#4c5040'), cloth: '#555a48', drop: ['helmet'], mustache: false },
  // the emergency regiment: grey-blue, white helmet, duralumin shield and baton; the rifle slung on his back
  shield: { wear: { top: 'blouse', legs: 'trousers', cloth: '#4d5966', legsCloth: '#434d59', vest: '#2f3742', belt: DARK, gear: [['slung'], ['holster', -100, { c: { tan: DARK } }], ['pouch', 60], ['torch', 150]] }, hat: ['helmet', { steel: '#c9c8bf', strap: DARK }], cloth: '#4a5567', drop: ['helmet'], shield: true, mustache: true, skin: '#fff0e6' },
};

KITS.spojar = { ...KITS.bajza, wear: { ...KITS.bajza.wear, gear: [...KITS.bajza.wear.gear, ['radio']] } };          // Bajza with the section's radio
// both without the helmet: the bust in the admin (postavy.html) is this man, close up
KITS.riotBare = { ...KITS.riot, helmet: false, drop: ['patch', 'helmet'] };
KITS.bajzaBare = { ...KITS.bajza, hat: null };

/** The body mesh without the dropped pieces; one shared copy per source mesh and kit (the LOD simplifies it only once). */
const KEPT = new WeakMap();
function keptGeometry(src, drop) {
  let c = KEPT.get(src);
  if (!c) KEPT.set(src, c = new Map());
  const key = drop.join(',');
  if (c.has(key)) return c.get(key);
  const idx = [];
  for (const p of pieces(src)) if (!drop.includes(p.tag)) for (const v of p.idx) idx.push(v);
  const g = new THREE.BufferGeometry();
  for (const n in src.attributes) g.setAttribute(n, src.attributes[n]);
  g.morphAttributes = src.morphAttributes; g.morphTargetsRelative = src.morphTargetsRelative;
  g.setIndex(idx); g.boundingBox = src.boundingBox; g.boundingSphere = src.boundingSphere;
  c.set(key, g);
  return g;
}

/** Put a kit on a freshly made officer (still in the bind pose, at the origin). */
/** Everyone shares the one baked officer head; give each man his own proportions (wider or narrower skull, longer face,
 *  thicker neck), fixed by his name, so a squad or a table of them doesn't read as clones. Headgear hung on the head bone
 *  follows the skull it sits on. */
function individualHead(o) {
  if (!o.name || o.headVaried) return;
  o.headVaried = true;
  let h = 0; for (const ch of o.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const rr = (k) => ((Math.sin(h * 0.0137 + k * 12.9898) * 43758.5453) % 1 + 1) % 1;
  const head = o.rig.head, neck = o.model.getObjectByName('mixamorigNeck'), t = 0.94 + rr(4) * 0.16;
  head.scale.set(0.93 + rr(1) * 0.13, 0.96 + rr(2) * 0.09, 0.95 + rr(3) * 0.09);
  if (neck) { neck.scale.set(t, 1, t); head.scale.x /= t; head.scale.z /= t; }   // (the head inherits the neck's scale: keep its own)
  o.headScale = head.scale.clone(); o.neck = neck; o.neckScale = neck ? neck.scale.clone() : null;   // re-applied after every clip update
}

function headgear(part, colours) {
  const g = new THREE.Group(), q = kitPart(part, colours, { seed: 2, dirt: 0.25 }); if (q) { q.position.set(0, part === 'cap' ? 0.012 : 0.010, -0.004); q.rotation.x = part === 'cap' ? -0.09 : -0.10; g.add(q); } return g;
}
export function dress(o, kit) { o.setSize?.(1); putOn(o, kit); wearFace(o, kit); o.setSize?.(sizeOf(o.name)); inPicture(o); }      // (SOKOL-1 and SOKOL-2 have faces of their own)
/** Out of the picture he is not drawn, and his cloth and face are not worked out (they were, all of them, every frame, behind the camera too). */
function inPicture(o) {
  let hips = null; o.model.traverse((b) => { if (b.isBone && !hips && /Hips$/.test(b.name)) hips = b; }); const own = new Set(), head = o.rig?.head; if (!hips) return;
  if (o.bust && head) o.bust.root.traverse((m) => { if (m.isMesh) { own.add(m); followBone(m, head, 0.5); } });
  o.model.traverse((m) => { if (m.isMesh && !own.has(m) && !m.isInstancedMesh) m.isSkinnedMesh ? followBone(m, hips) : followBone(m, hips, 2.2); });      // (gear in his hands: a rifle, a shield, a pole reach further)
}
function putOn(o, kit) {
  individualHead(o);
  let body = null;
  const meshes = [];
  o.model.traverse((m) => { if (m.isSkinnedMesh) { meshes.push(m); if (m.material.name === 'Officer' && (!body || m.geometry.attributes.position.count > body.geometry.attributes.position.count)) body = m; } });
  if (kit.wear && putOnUniform(o, body, kit.wear, kit.helmet ? pieces(o.sewn?.geometry ?? body.geometry).filter((p) => p.tag === 'helmet').flatMap((p) => p.idx) : [])) kit = { ...kit, sewn: true };
  if (kit.keep) { body.geometry = keptGeometry(body.geometry, kit.drop); return; }
  const mat = humanize(dye(body.material, kit), o.person, o.headRest);
  for (const m of meshes) {
    if (m.material.name === 'Visor' && kit.drop.includes('helmet')) m.visible = false;
    if (m.material.name === 'Officer' && m !== body) m.material = mat;
    if (m.name === 'Mustache') m.visible = o.person ? o.person.mustache : !!kit.mustache;     // (his own, src/humanize.js)
  }
  if (kit.sewn) body.material = mat;
  else {
  const idx = [];
  for (const p of pieces(body.geometry)) if (!kit.drop.includes(p.tag)) for (const v of p.idx) idx.push(v);
  const g = new THREE.BufferGeometry();
  for (const n in body.geometry.attributes) g.setAttribute(n, body.geometry.attributes[n]);
  g.morphAttributes = body.geometry.morphAttributes; g.morphTargetsRelative = body.geometry.morphTargetsRelative;
  g.setIndex(idx); g.boundingBox = body.geometry.boundingBox; g.boundingSphere = body.geometry.boundingSphere;
  body.geometry = g; body.material = mat; }

  o.root.position.set(0, 0, 0); o.root.rotation.set(0, 0, 0); o.root.updateMatrixWorld(true);
  const hang = (obj, x, y, z, ry, bone) => {
    obj.position.set(x, y, z); if (ry) obj.rotation.y = ry;
    obj.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } });
    o.sewn?.meshes.push(obj); o.root.add(obj); o.root.updateMatrixWorld(true); bone.attach(obj);
  };
  const { head, hips, spine } = o.rig, chest = spine[2];
  if (kit.head || kit.hat) { const hat = kit.head ? kit.head() : headgear(...kit.hat), own = faceOf(o.name); if (kit.mask) hat.traverse((m) => { if (/strap/.test(m.name) || /strap/.test(m.material?.name ?? '')) m.visible = false; });     // the strap over the rubber is part of the mask
    if (own && kit.head) { hat.scale.setScalar(1.03); hat.rotation.x = -0.1; } kit.head ? hang(hat, HEAD.x, HEAD.y + (own ? 0.012 : 0), HEAD.z, 0, head) : hang(hat, EYES[0], EYES[1] + (own ? 0.008 : 0), EYES[2], 0, head); }      // (their own faces: the brim off the eyes)
  if (kit.mask) hang(kitPart('mask', {}, { seed: 1 }) ?? new THREE.Group(), EYES[0], EYES[1], EYES[2], 0, head);
  if (kit.leather && !kit.sewn) {                                    // pouches on the belt: two at the front left, two at the back right, a holster
    for (const [x, z, a] of [[0.085, 0.143, 0.35], [0.155, 0.105, 0.95], [-0.085, -0.15, Math.PI + 0.3], [-0.16, -0.11, Math.PI + 0.95]]) hang(pouch(), x, 0.965, z, a, hips);
    hang(pouch(0.06, 0.17, 0.05), -0.205, 0.9, 0.02, -Math.PI / 2, hips);
  }
  if (kit.bag && !kit.sewn) {
    hang(maskBag(), 0.235, 0.9, -0.03, Math.PI / 2, hips);
    hang(strap([V(0.23, 1.02, -0.02), V(0.15, 1.12, 0.165), V(0.0, 1.29, 0.186), V(-0.115, 1.46, 0.135), V(-0.135, 1.588, 0.02), V(-0.1, 1.48, -0.175), V(0.04, 1.28, -0.205), V(0.17, 1.1, -0.17), V(0.232, 1.02, -0.03)], 0.034, cloth('#85805f')), 0, 0, 0, 0, chest);
  }
  if (kit.radio) { const r = backRadio(); hang(r, 0, 1.3, -0.235, Math.PI, chest); }
  if (kit.shield) {
    o.carry = 'shield'; const loose = o.rifle.getObjectByName('Sling'); if (loose) loose.visible = false;          // the sling goes round his chest (gear 'slung')
    o.shield = makeShield(); o.baton = makeBaton();
    for (const k of [o.shield, o.baton]) { k.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); scene.add(k); }
  }
}
