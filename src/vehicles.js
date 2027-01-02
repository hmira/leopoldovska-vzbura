// Vehicles of the riot, modelled in Blender (blender/vehicles_*.py → models/vehicles/*.glb, PBR atlas baked from the weathering
// of each model): a water-cannon truck, a VB Žiguli and an OT-64 SKOT carrier parked in the yard, and an Mi-8 and an
// Mi-2 that circle over the fortress on random loops.
import { THREE, scene, renderer, camera } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { registerMaterial, registerVehicle, registerLight } from './tuning.js';
import { addCollider, nearestFree, isFree, groundHeightAt, bulletTargets, camBlockers, refreshNav } from './world.js';

import { breakable } from './vehicle_damage.js';
import { farShapes } from './thrift.js';

let seed = 4417; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const loader = new GLTFLoader();
// the GLBs also carry the 80 m preview ground plane ('gr') of the Blender renders — drop it, or it floats under the
// helicopters as a huge dark square and blows the parked vehicles' footprint/collider up to 80 × 80 m
const load = (n) => loader.loadAsync(`models/vehicles/${n}.glb`).then((g) => {
  const junk = []; g.scene.traverse((o) => { if (/^(gr|sun|cam)(\.\d+)?$/.test(o.name)) junk.push(o); });
  for (const o of junk) o.removeFromParent();
  return g.scene;
});

// parked vehicles: preferred spot (x, z, heading), then the search widens until the whole footprint stands on free ground
const PARK = [
  { name: 'truck', x: -12.5, z: 1.5, yaw: 1.45 },
  { name: 'apc', x: -6.5, z: -10.5, yaw: 1.62 },
];
const AVOID = [[0, 6, 4.5], [-8.5, -5, 2.6], [10, 8.5, 2.6], [-12, 9, 2.6], [15.6, 10.9, 2.4]];   // player start, burning drums, a door that opens into the yard (x, z, radius)
const helis = [];
const sprays = [];
const WATER_CANNON = false;   // water-cannon spray temporarily disabled (optimisation); flip to true to bring it back

function footprintFree(x, z, yaw, hx, hz) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const [ax, az, ar] of AVOID) if (Math.hypot(x - ax, z - az) < ar + Math.hypot(hx, hz) * 0.55) return false;
  for (let u = -hx - 0.35; u <= hx + 0.36; u += 0.6) for (let v = -hz - 0.35; v <= hz + 0.36; v += 0.6) {
    const wx = x + u * c + v * s, wz = z - u * s + v * c;
    if (!isFree(wx, wz)) return false;
  }
  return true;
}
function findSpot(p, hx, hz) {
  const f = nearestFree(p.x, p.z, 18); const base = f || [p.x, p.z];
  for (let rad = 0; rad <= 16; rad += 0.75) {
    const n = rad === 0 ? 1 : Math.ceil(rad * 4);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const x = base[0] + Math.cos(a) * rad, z = base[1] + Math.sin(a) * rad;
      for (const dy of [0, 0.25, -0.25, 0.5, -0.5, 0.9, -0.9, Math.PI / 2, -Math.PI / 2]) {
        if (footprintFree(x, z, p.yaw + dy, hx, hz)) return { x, z, yaw: p.yaw + dy };
      }
    }
  }
  return { x: base[0], z: base[1], yaw: p.yaw };
}

export function prep(o, cast = true, layer = 0) {
  const meshes = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  o.traverse((m) => {
    if (!m.isMesh) return;
    const mat = m.material;
    const matName = Array.isArray(mat) ? '' : (mat?.name || '');
    const smallPart = !!(mat && mat.transparent) || /glass|window|lamp|light|red|chrome|mirror|antenna|trim/i.test(matName + ' ' + m.name);
    m.castShadow = cast && !smallPart;
    m.receiveShadow = true;
    m.frustumCulled = true;
    if (layer) m.layers.set(layer);
    else if (smallPart) m.layers.set(2);
    if (m.geometry && !m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    m.userData.surface = 'metal';
    if (mat && !Array.isArray(mat)) {
      for (const tk of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) if (mat[tk]) mat[tk].anisotropy = maxAniso;
      const fullTag = matName + ' ' + m.name;
      if (mat.transparent || /glass|window/i.test(fullTag)) {
        if (mat.transparent) { mat.depthWrite = false; m.castShadow = false; m.renderOrder = 2; }
        mat.envMapIntensity = 1.85;
        if (typeof mat.roughness === 'number') mat.roughness = Math.min(mat.roughness, 0.1);
      } else if (/tire|tyre|rubber|wheel/i.test(fullTag)) {
        mat.envMapIntensity = 0.55;
        if (typeof mat.roughness === 'number') mat.roughness = Math.max(mat.roughness, 0.88);
      } else {
        mat.envMapIntensity = 1.15;
      }
    }
    meshes.push(m);
  });
  return meshes;
}

/* ───────────── Vehicle emergency roof beacon + warm headlights / red taillights (zero extra PointLights) ───────────── */
// a round sealed-beam lamp: chromed rim, fluted reflector rings behind the glass, a hot bulb in the middle
// (was an 8-sided overbright ball that read as a flat white disc in daylight)
const lampTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.16, '#fff3d8'); g.addColorStop(0.42, '#b9ae98'); g.addColorStop(0.8, '#7d776c'); g.addColorStop(0.86, '#d8d8d4'); g.addColorStop(0.93, '#5d5f60'); g.addColorStop(1, '#2a2b2c');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(255,255,255,.18)'; x.lineWidth = 1.5;
  for (let r = 14; r < 52; r += 6) { x.beginPath(); x.arc(64, 64, r, 0, Math.PI * 2); x.stroke(); }        // reflector rings
  x.strokeStyle = 'rgba(40,36,30,.22)'; x.lineWidth = 1;
  for (let i = -48; i <= 48; i += 8) { x.beginPath(); x.moveTo(64 + i, 16); x.lineTo(64 + i, 112); x.stroke(); }  // prism flutes of the glass
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const vHeadGeo = new THREE.CircleGeometry(0.085, 28);
const vHeadMat = new THREE.MeshBasicMaterial({ map: lampTex, color: new THREE.Color(1.25, 1.15, 0.95) });
const vTailMat = new THREE.MeshBasicMaterial({ map: lampTex, color: new THREE.Color(1.15, 0.2, 0.12) });
const lightMats = {};   // vlastné svetlá pre každé vozidlo (svietivosť ladí admin, src/tuning.js)
function lightsOf(name) {
  if (!lightMats[name]) { lightMats[name] = [vHeadMat.clone(), vTailMat.clone()]; registerLight(name, lightMats[name][0]); registerLight(name, lightMats[name][1]); }
  return lightMats[name];
}
export function addVehicleLights(g, name, lb, lc, ls) {
  // Warm front headlights and dim red rear marker lamps
  const [headMat, tailMat] = lightsOf(name);
  const hy = name === 'apc' ? 1.05 : lb.min.y + ls.y * (name === 'truck' ? 0.34 : 0.44);
  const hx = ls.x * 0.34;
  // on the plate itself: the hull of the carrier narrows towards its ends, and lamps put at the edge of its box hung in the air
  const rc = new THREE.Raycaster(), body = [], n3 = new THREE.Vector3(); g.updateMatrixWorld(true); g.traverse((m) => { if (m.isMesh && !m.material.transparent) body.push(m); });
  const seat = (m, dir) => {
    for (let x = Math.abs(m.position.x); x > 0.3; x -= 0.08) {
      const sx = Math.sign(m.position.x), from = g.localToWorld(new THREE.Vector3(sx * x, hy, lc.z + dir * (ls.z / 2 + 1))), to = new THREE.Vector3(0, 0, -dir).transformDirection(g.matrixWorld); rc.set(from, to); rc.far = 3.2;
      const h = rc.intersectObjects(body, false)[0]; if (!h) continue; n3.copy(h.face.normal); if (n3.z * dir < 0.25) continue;
      const p = g.worldToLocal(h.point.clone()); m.position.copy(p).addScaledVector(n3, 0.012); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n3); return;
    }
  };
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(vHeadGeo, headMat);
    hl.position.set(lc.x + sx * hx, hy, lb.max.z + 0.004);      // flush on the front face, facing forward
    hl.castShadow = false; hl.userData.noAO = true; hl.userData.lamp = true; hl.layers.set(2);
    g.add(hl); seat(hl, 1);
    const tl = new THREE.Mesh(vHeadGeo, tailMat);
    tl.scale.setScalar(0.6);
    tl.rotation.y = Math.PI;
    tl.position.set(lc.x + sx * hx, hy, lb.min.z - 0.004);
    tl.castShadow = false; tl.userData.noAO = true; tl.userData.lamp = true; tl.layers.set(2);
    g.add(tl); seat(tl, -1);
  }
}

// lamps modelled into the body (materials lamp_head / lamp_tail / lamp_red): the lens glows in place, nothing is added in
// front of the bumper. Returns false for models without them (they get the disc lamps above).
const LAMP_TINT = { lamp_head: [1.25, 1.15, 0.95], lamp_tail: [1.15, 0.2, 0.12], lamp_red: [1.3, 0.16, 0.1] };
export function modelLights(g, name) {
  let found = false; const made = new Map();
  g.traverse((m) => {
    if (!m.isMesh || Array.isArray(m.material)) return;
    const key = Object.keys(LAMP_TINT).find((k) => (m.material.name || '').startsWith(k));
    if (!key) return;
    if (!made.has(m.material)) {
      const lm = new THREE.MeshBasicMaterial({ map: m.material.map || null, color: new THREE.Color(...LAMP_TINT[key]), name: m.material.name });
      registerLight(name, lm); made.set(m.material, lm);
    }
    m.material = made.get(m.material); m.castShadow = false; m.userData.noAO = true; found = true;
  });
  return found;
}

/* ───────────── The VB patrol car (VAZ 2107, blender/vehicles_zhiguli.py): parked in the yard and at the Hlohovec Gate ─────────────
   One download, every parked car is a clone of it; the beacon turns (a reflector sweeping round behind the blue dome). */
let zhiguliAsset = null;
const beacons = [];            // { mat, ph } of the cars whose beacon is on
/** Materials after loading: paint and glass share one atlas with the wheels, so prep()'s per-part guesses are put right here. */
export function zhiguliLook(g) {
  let beacon = null;
  g.traverse((m) => {
    if (!m.isMesh) return;
    if (m.material.transparent) { m.layers.set(2); return; }
    m.material.envMapIntensity = 1.2; m.layers.set(0); m.castShadow = true;
    if (m.name === 'beacon') beacon = m;
  });
  if (beacon) {
    beacon.material = beacon.material.clone();
    Object.assign(beacon.material, { emissive: new THREE.Color('#0d3cff'), emissiveIntensity: 0.12 });
  }
  return beacon;
}
// under an overcast sky nothing casts a shadow that would hold the car to the ground: a soft dark patch, darkest at the tyres
let underMat = null;
function underShadow() {
  if (!underMat) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d');       // 2.6 × 5.2 m, 49 px/m
    x.filter = 'blur(11px)'; x.fillStyle = 'rgba(0,0,0,.92)'; x.fillRect(22, 26, 84, 206);
    x.filter = 'blur(3px)'; x.fillStyle = 'rgba(0,0,0,.75)';
    for (const sx of [-1, 1]) for (const wz of [1.43, -0.994]) x.fillRect(64 + sx * 0.68 * 49 - 6, 128 - wz * 49 - 9, 12, 18);
    underMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: '#000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, name: 'under_shadow' });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 5.3), underMat);
  m.rotation.set(-Math.PI / 2, 0, Math.PI); m.position.y = 0.036; m.renderOrder = 1; m.userData.noAO = true; m.layers.set(2);
  return m;
}
/* ───────────── What a parked vehicle is to a man: its own shape, not one box ─────────────
   The mesh is looked at from above on a 10 cm grid (the highest point of every square), thin things on top (aerials) are left out, and squares of about the same
   height are joined into boxes: bonnet, windscreen in steps, roof, boot. One box over the whole car let you stand on air two metres above the bonnet. */
const shapes = {};
function shapeOf(g) {
  const Q = 0.1, top = new Map(), v = new THREE.Vector3(), w = new THREE.Vector3(), inv = g.matrixWorld.clone().invert(), mw = new THREE.Matrix4(), P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const put = (x, y, z) => { const k = Math.floor(x / Q) * 4096 + Math.floor(z / Q), o = top.get(k); if (o === undefined || y > o) top.set(k, y); };
  g.traverse((m) => {
    if (!m.isMesh || m.userData.air || m.userData.lamp || m.name === 'under' || m.material?.name === 'under_shadow') return;
    const p = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : p.count; mw.multiplyMatrices(inv, m.matrixWorld);
    for (let i = 0; i + 2 < n; i += 3) {
      for (let j = 0; j < 3; j++) P[j].fromBufferAttribute(p, ix ? ix.getX(i + j) : i + j).applyMatrix4(mw);
      const e = Math.max(P[0].distanceTo(P[1]), P[1].distanceTo(P[2]), P[2].distanceTo(P[0])), N = Math.min(80, Math.ceil(e / (Q * 0.7)));
      if (N <= 1) { for (const q of P) put(q.x, q.y, q.z); continue; }
      for (let a = 0; a <= N; a++) for (let b = 0; a + b <= N; b++) { v.copy(P[0]).addScaledVector(w.subVectors(P[1], P[0]), a / N).addScaledVector(w.subVectors(P[2], P[0]), b / N); put(v.x, v.y, v.z); }
    }
  });
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const cells = [...top].map(([k, y]) => { const i = Math.round(k / 4096), j = k - i * 4096; return [i, j, y]; });
  for (const [i, j] of cells) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); z0 = Math.min(z0, j); z1 = Math.max(z1, j); }
  const W = x1 - x0 + 1, H = z1 - z0 + 1, raw = new Float32Array(W * H), h = new Float32Array(W * H);
  for (const [i, j, y] of cells) raw[(j - z0) * W + i - x0] = y;
  // the middle one of nine: an aerial or a mirror's stalk goes, edges stay where they are
  const nine = []; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { nine.length = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const x = i + a, z = j + b; nine.push(x < 0 || z < 0 || x >= W || z >= H ? 0 : raw[z * W + x]); } nine.sort((a, b) => a - b); h[j * W + i] = nine[4] > 0.25 ? Math.min(Math.max(raw[j * W + i], nine[3]), nine[6]) : 0; }
  // what nothing was seen of inside the outline (a slit between the cab and the bed) is filled from beside it: he would have dropped through to the ground
  const open = new Uint8Array(W * H), todo = []; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if ((!i || !j || i === W - 1 || j === H - 1) && !h[j * W + i]) { open[j * W + i] = 1; todo.push(j * W + i); }
  while (todo.length) { const k = todo.pop(), i = k % W; for (const n of [i ? k - 1 : -1, i < W - 1 ? k + 1 : -1, k - W, k + W]) if (n >= 0 && n < W * H && !h[n] && !open[n]) { open[n] = 1; todo.push(n); } }
  for (let again = true; again;) { again = false; for (let k = 0; k < W * H; k++) { if (h[k] || open[k]) continue; const q = [k - 1, k + 1, k - W, k + W].map((n) => h[n]).filter((y) => y > 0); if (q.length) { h[k] = Math.min(...q); again = true; } } }
  // boxes: from the highest free square grown while what it takes in is within 9 cm of it, the biggest first
  const out = [], used = new Uint8Array(W * H), T = 0.09, order = [...h.keys()].filter((k) => h[k] > 0.25).sort((a, b) => h[b] - h[a]);
  const fits = (i0, i1, j0, j1, y) => { for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * W + i; if (i < 0 || j < 0 || i >= W || j >= H || (used[k] ? h[k] < y - T : Math.abs(h[k] - y) > T)) return false; } return true; };      // (a low box may run on under a higher one)
  for (const k of order) {
    if (used[k]) continue;
    let i0 = k % W, i1 = i0, j0 = (k - i0) / W, j1 = j0; const y = h[k] - T * 0.6;
    for (let more = true; more;) { more = false; if (fits(i0 - 1, i0 - 1, j0, j1, y)) { i0--; more = true; } if (fits(i1 + 1, i1 + 1, j0, j1, y)) { i1++; more = true; } if (fits(i0, i1, j0 - 1, j0 - 1, y)) { j0--; more = true; } if (fits(i0, i1, j1 + 1, j1 + 1, y)) { j1++; more = true; } }
    let sum = 0, n = 0; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { if (used[j * W + i]) continue; used[j * W + i] = 1; sum += h[j * W + i]; n++; }
    out.push([(x0 + (i0 + i1 + 1) / 2) * Q, (z0 + (j0 + j1 + 1) / 2) * Q, (i1 - i0 + 1) * Q / 2, (j1 - j0 + 1) * Q / 2, sum / n]);
  }
  return out;
}
/** Colliders of a vehicle that stands (g: placed in the scene, upright). */
export function solidVehicle(g, name) {
  g.updateMatrixWorld(true); const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y), y = g.position.y;
  return (shapes[name] ??= shapeOf(g)).map(([x, z, hx, hz, top]) => Object.assign(addCollider(new THREE.Vector3(g.position.x + x * c + z * s, y + top / 2, g.position.z - x * s + z * c), new THREE.Vector3(hx, top / 2, hz), g.rotation.y, null), { car: true }));
}
export async function parkZhiguli(x, z, yaw, { beacon = true, y = groundHeightAt(x, z, 2) } = {}) {
  const src = await (zhiguliAsset ??= load('zhiguli').then((s) => { prep(s, true, 0); return s; }));
  const g = src.clone(true); g.name = 'VB_zhiguli';
  const lamp = zhiguliLook(g);
  g.position.set(x, y, z); g.rotation.y = yaw; scene.add(g); g.updateMatrixWorld(true);
  for (const n of ['wheel_fl', 'wheel_fr']) { const w = g.getObjectByName(n); if (w) w.rotation.y = 0.16; }        // front wheels left a little turned
  g.traverse((m) => { if (m.isMesh) { bulletTargets.push(m); if (!m.material.transparent) camBlockers.push(m); } });
  solidVehicle(g, 'zhiguli');
  refreshNav(x, z, 3.2);
  registerVehicle('zhiguli', g);
  g.add(underShadow());          // after the loops above: not a target, not tuned
  const blue = beacon && lamp ? { mat: lamp.material, ph: beacons.length * 0.37 } : null; if (blue) beacons.push(blue);
  farShapes(g, 'zhiguli');
  breakable(g, 'zhiguli', { beacon: () => { const i = beacons.indexOf(blue); if (i >= 0) beacons.splice(i, 1); } });
  return g;
}
function tickBeacons(t) {
  for (const b of beacons) { const c = Math.max(0, Math.cos((t * 1.6 + b.ph) * Math.PI * 2)); b.mat.emissiveIntensity = 0.12 + 3.2 * c ** 6; }
}

/* ───────────── Water cannon: two ballistic particle streams with soft ground-impact mist ───────────── */
const LIFE = 1.9;   // seconds a droplet lives (≈ flight time to the ground)
const dropTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.32, 'rgba(225,236,248,0.58)');
  g.addColorStop(0.68, 'rgba(205,220,238,0.18)');
  g.addColorStop(1, 'rgba(200,215,235,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})();
function addSpray(parent, origin, dir) {
  const N = 420;
  const pos = new Float32Array(N * 3), t0 = new Float32Array(N), sp = [];
  for (let i = 0; i < N; i++) { t0[i] = (i / N) * LIFE; sp.push([(r() - 0.5) * 1.15, (r() - 0.5) * 0.95, (r() - 0.5) * 0.75]); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 400);
  const mat = new THREE.PointsMaterial({ map: dropTex, size: 0.36, sizeAttenuation: true, transparent: true, opacity: 0.3, depthWrite: false, color: '#dfeaf5', fog: true });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 3; pts.userData.noAO = true; pts.layers.set(2);
  scene.add(pts);
  sprays.push({ pts, pos, t0, sp, origin: origin.clone(), dir: dir.clone(), parent, mat });
}
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
function updateSpray(s, dt, on, gy) {
  s.parent.updateWorldMatrix(true, false);
  _o.copy(s.origin).applyMatrix4(s.parent.matrixWorld);
  _d.copy(s.dir).transformDirection(s.parent.matrixWorld);
  const V = 14, G = 9.8;   // ~15 m reach, a low arc that falls in the yard (not 60 m across the sky)
  s.mat.opacity += ((on ? 0.3 : 0) - s.mat.opacity) * Math.min(1, dt * 3);
  s.pts.visible = s.mat.opacity > 0.01;
  if (!s.pts.visible) return;
  for (let i = 0; i < s.t0.length; i++) {
    s.t0[i] += dt;
    if (s.t0[i] > LIFE) s.t0[i] -= LIFE;
    const t = s.t0[i], k = t * (1 - 0.12 * t);   // air drag slows the jet
    const sx = s.sp[i][0] * t * 0.85, sy = s.sp[i][1] * t * 0.45, sz = s.sp[i][2] * t * 0.85;
    let x = _o.x + _d.x * V * k + sx, y = _o.y + _d.y * V * k - 0.5 * G * t * t + sy, z = _o.z + _d.z * V * k + sz;
    if (y < gy + 0.12) {
      // Soft mist bloom when droplets hit the wet yard instead of clamping flat
      const pen = (gy + 0.12) - y;
      x += s.sp[i][0] * pen * 1.4;
      z += s.sp[i][2] * pen * 1.4;
      y = gy + 0.08 + Math.min(0.65, pen * 0.28 + Math.abs(s.sp[i][1]) * 0.22);
    }
    s.pos[i * 3] = x; s.pos[i * 3 + 1] = y; s.pos[i * 3 + 2] = z;
  }
  s.pts.geometry.attributes.position.needsUpdate = true;
}

/* ───────────── Helicopter navigation & anti-collision strobe lights (emissive layer-2 spheres, 0 PointLights) ───────────── */
const hNavGeo = new THREE.SphereGeometry(0.11, 6, 6);
const hPortMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.25, 0.15) });     // port (left) red
const hStbdMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 2.2, 0.45) });      // starboard (right) green
const hStrobeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.2, 0.1) });     // tail anti-collision beacon
function addHeliLights(model) {
  model.updateMatrixWorld(true);
  const hb = new THREE.Box3().setFromObject(model, true);
  const hs = hb.getSize(new THREE.Vector3()), hc = hb.getCenter(new THREE.Vector3());
  const addDot = (mat, x, y, z, sc = 1) => {
    const m = new THREE.Mesh(hNavGeo, mat);
    m.position.set(x, y, z); m.scale.setScalar(sc);
    m.castShadow = false; m.userData.noAO = true; m.layers.set(2);
    model.add(m);
  };
  const wingX = Math.min(hs.x * 0.22, 1.85), bodyY = hb.min.y + hs.y * 0.42;
  addDot(hPortMat, hc.x - wingX, bodyY, hc.z + hs.z * 0.06, 0.9);
  addDot(hStbdMat, hc.x + wingX, bodyY, hc.z + hs.z * 0.06, 0.9);
  addDot(hStrobeMat, hc.x, hb.max.y - hs.y * 0.18, hb.min.z + hs.z * 0.08, 1.25);
}

export async function setupVehicles() {
  const [parkedModels, mi8, mi2, meta] = await Promise.all([
    Promise.all(PARK.map((p) => load(p.name))), load('mi8'), load('mi2'),
    fetch('models/vehicles/truck.json').then((x) => (x.ok ? x.json() : null)).catch(() => null)]);
  PARK.forEach((p, i) => {
    const g = parkedModels[i];
    g.rotation.y = 0; g.position.set(0, 0, 0); g.updateMatrixWorld(true);
    const lb = new THREE.Box3().setFromObject(g, true), ls = lb.getSize(new THREE.Vector3()), lc = lb.getCenter(new THREE.Vector3());
    const spot = findSpot(p, ls.x / 2, ls.z / 2);
    const y = groundHeightAt(spot.x, spot.z, 2);
    g.position.set(spot.x, y, spot.z); g.rotation.y = spot.yaw; scene.add(g); g.updateMatrixWorld(true);
    const meshes = prep(g, true, 0);
    const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw);
    const cx = spot.x + lc.x * c + lc.z * s, cz = spot.z - lc.x * s + lc.z * c;
    solidVehicle(g, p.name);
    refreshNav(cx, cz, Math.hypot(ls.x, ls.z) / 2 + 1);
    for (const m of meshes) { bulletTargets.push(m); camBlockers.push(m); }
    if ((p.name === 'truck' || p.name === 'apc') && !modelLights(g, p.name)) addVehicleLights(g, p.name, lb, lc, ls);
    registerVehicle(p.name, g);
    farShapes(g, p.name); breakable(g, p.name); g.traverse((m) => { if (m.userData.lamp) bulletTargets.push(m); });
    if (p.name === 'truck' && WATER_CANNON) {
      // water cannons: nozzle positions come from the Blender script (x forward, y left, z up → game z, x, y)
      const N = (meta && meta.nozzles) || [[1.796, 0.529, 4.066], [1.796, -0.529, 4.066]];
      for (const [bx, by, bz] of N) {
        const yawN = Math.sign(by) * 8 * Math.PI / 180, pit = 20 * Math.PI / 180;
        addSpray(g, new THREE.Vector3(by, bz, bx), new THREE.Vector3(Math.sin(yawN) * Math.cos(pit), Math.sin(pit), Math.cos(pit) * Math.cos(yawN)));
      }
      g.userData.truck = true; truckRef = g;
    }
  });
  {                                                    // the patrol car, on the player's side of the yard
    const spot = findSpot({ x: 3.4, z: -0.5, yaw: 0.6 }, 0.83, 2.09);
    await parkZhiguli(spot.x, spot.z, spot.yaw);
  }
  for (const [model, rotorR, big] of [[mi8, 10.65, true], [mi2, 7.28, false]]) {
    prep(model, false, 2);
    addHeliLights(model);
    registerVehicle(model === mi8 ? 'mi8' : 'mi2', model);
    const g = new THREE.Group(); g.add(model); scene.add(g);
    const rotor = model.getObjectByName('rotor'), tail = model.getObjectByName('tail_rotor');
    if (rotor) {   // soft motion-blur disc
      const disc = new THREE.Mesh(new THREE.CircleGeometry(rotorR, 40), new THREE.MeshBasicMaterial({ color: '#15171a', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
      disc.rotation.x = -Math.PI / 2; disc.userData.noAO = disc.userData.air = true; disc.layers.set(2); rotor.add(disc);
    }
    const s = { g, body: model, rotor, tail, c: { x: 0, z: 0 }, ang: r() * 6.28, rad: 0, alt: 0, spd: 0, dir: 1, tgt: null, t: 0, ph: r() * 10, big, bank: 0 };
    newLoop(s, true); helis.push(s);
    farShapes(model, big ? 'mi8' : 'mi2');
    breakable(model, big ? 'mi8' : 'mi2', { leave: () => { const a = Math.atan2(g.position.z, g.position.x); s.leave = { x: Math.cos(a) * 15, z: Math.sin(a) * 15 }; s.tgt = null; } });
    model.traverse((m) => { if (m.isMesh && m.userData.veh) bulletTargets.push(m); });
  }
}
let truckRef = null;
// a fresh random circuit: centre somewhere over the fortress, radius, altitude and speed
function newLoop(s, first) {
  const k = s.big ? 1 : 0.8;
  const nc = { x: (r() - 0.5) * 60, z: (r() - 0.5) * 50 }, nr = 38 + r() * 40, na = (s.big ? 46 : 38) + r() * 26, ns = (17 + r() * 8) * k;
  if (first) { s.c = nc; s.rad = nr; s.alt = na; s.spd = ns; } else s.tgt = { c: nc, rad: nr, alt: na, spd: ns };
  s.dir = first ? (r() < 0.5 ? -1 : 1) : (r() < 0.35 ? -s.dir : s.dir); s.t = 25 + r() * 40;
}
let sprayT = 0, heliTime = 0;
export function updateVehicles(dt) {
  heliTime += dt; tickBeacons(heliTime);
  const strobe = ((heliTime * 1.15) % 1) < 0.12 ? 3.2 : 0.25;
  hStrobeMat.color.setRGB(strobe, strobe * 0.08, strobe * 0.05);
  for (const s of helis) {
    if (s.leave) { if (s.away) continue; s.c.x += s.leave.x * dt; s.c.z += s.leave.z * dt; if (Math.hypot(s.c.x, s.c.z) > 420) { s.away = true; s.g.visible = false; continue; } }      // shot up too much: it turns for home, trailing smoke
    s.t -= dt; if (s.t <= 0 && !s.tgt && !s.leave) newLoop(s, false);
    if (s.tgt) {      // glide into the next circuit
      const k = Math.min(1, dt * 0.25), T = s.tgt;
      s.c.x += (T.c.x - s.c.x) * k; s.c.z += (T.c.z - s.c.z) * k; s.rad += (T.rad - s.rad) * k; s.alt += (T.alt - s.alt) * k; s.spd += (T.spd - s.spd) * k;
      if (Math.abs(T.rad - s.rad) < 0.5 && Math.abs(T.c.x - s.c.x) < 0.5) s.tgt = null;
    }
    s.ang += s.dir * s.spd / s.rad * dt;
    const x = s.c.x + Math.cos(s.ang) * s.rad, z = s.c.z + Math.sin(s.ang) * s.rad;
    s.g.position.set(x, s.alt + Math.sin(heliTime * 0.7 + s.ph) * 0.8, z);
    const dx = x - camera.position.x, dz = z - camera.position.z;
    const vis = (dx * dx + dz * dz) < 145 * 145;
    s.g.visible = vis;
    if (!vis) continue;
    // heading along the tangent; lean into the turn, nose slightly down
    const tx = -Math.sin(s.ang) * s.dir, tz = Math.cos(s.ang) * s.dir;
    s.g.rotation.set(0, Math.atan2(tx, tz), 0, 'YXZ');
    const bankT = s.dir * Math.min(0.32, s.spd * s.spd / (9.8 * s.rad)) * (s.tgt ? 1.2 : 1);   // centripetal bank (rotation about the nose axis)
    s.bank += (bankT - s.bank) * Math.min(1, dt * 1.5);
    s.body.rotation.set(0.06, 0, s.bank, 'YXZ');
    if (s.rotor) s.rotor.rotation.y += dt * (s.big ? 22 : 30);
    if (s.tail) s.tail.rotation.x += dt * 45;
  }
  if (truckRef) {
    sprayT += dt;
    const nearTruck = truckRef.position.distanceToSquared(camera.position) < 55 * 55;
    const on = nearTruck && (sprayT % 14) < 8;           // bursts only when within visible yard range
    const gy = truckRef.position.y;
    for (const sp of sprays) updateSpray(sp, dt, on, gy);
  }
}
