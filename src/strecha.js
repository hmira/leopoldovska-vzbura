// Leopoldovská vzbura — Kapitola 6 „Strecha Hradu“ (level-strecha.html), a separate page on the game's own renderer.
// 28. 3. 1990 popoludní. A party of rioters has barricaded itself on the flat roof over the Hrad's gate, with two hostages
// by their shelter, and throws burning bottles and rags onto the roof of the cell wing. The player is a marksman of the
// ÚRN lying behind the parapet of the next building, with a scoped rifle loaded with rubber rounds (canon f14: no live
// ammunition; storyline rule: the chapter's aim is de-escalation, not a body count). A hit stops a throw; enough hits and a
// man gives up. Rudo stands on the parapet's edge: hit him and he sways, then falls, mostly down into the yard (canon f16), sometimes back onto the roof. The paratroopers' helicopter comes at
// the end (canon f13, f15) and the rest give up.
// Assets: models/strecha/*.glb, made by ChatGPT Astra 6.3 (Blender scripts), wired here. People: models/crowd (strecha_people.js).
import { THREE, $, clamp, damp, lerp, canvas, renderer, scene, camera, render, setQuality, sun, hemi, SUN_DIR, SUN_DIST, post, canvasTex, CFG } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { initAudio, sfx, setListener, setTension } from './audio.js';
import { installImprove } from './improve.js';
import { hooks as glass, glassPanes, flatPanes, panesOn, smash, updateShards } from './panes.js';
import { loadBody, loadClips, Person, rayCapsule, sight } from './strecha_people.js';
import { planLie, strip, stripOf, toStrip, gap } from './lie_plan.js';
import { makeMinds } from './strecha_mind.js';
import { planFlight, makeRopes } from './strecha_heli.js';
import { loadHands } from './ug_hands.js';
import { setupViewmodel, updateViewmodel, renderScope, gun, startReload, shotFired, SCOPE_FOV } from './strecha_rifle.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _v = V(0, 0, 0), _v2 = V(0, 0, 0), _v3 = V(0, 0, 0);
let seed = 28031990;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const Q = new URLSearchParams(location.search);

/* ───────────── Layout (metres; the Hrad's gatehouse at the origin, its front facade facing +Z) ───────────── */
const DECK_Y = 12.4, PARA_TOP = 13.4;              // hrad_gate.glb
const WING_SY = 0.78;                               // the cell wing scaled down: its ridge (15 m × 0.78) stays under the deck
const RIDGE = 15 * WING_SY, EAVE = 10.86 * WING_SY;
const roofY = (z) => RIDGE - (Math.min(Math.abs(z), 6.3) / 6.3) * (RIDGE - EAVE);
const WING_X = -7.3;                                // the wing's right end against the gatehouse's left side
const secX = (k) => WING_X - 5 - 10 * k;            // centre of roof section k (0 nearest the gate … 3)
const PERCH = V(17, 16, 31);                        // the marksman's roof deck, the spot behind its parapet
const PERCH_YAW = Math.atan2(PERCH.x, PERCH.z);     // its -Z (where the parapet is) toward the gatehouse
const EYE = { up: 1.42, low: 0.7, back: -1.2 };    // eye above the deck lying at the parapet / ducked; local z
const BARREL = V(-2.6, DECK_Y, -0.8);
const HOMES = [[-2.0, 4.75], [0.5, 4.8], [2.7, 4.7], [4.7, 4.3], [-4.7, 2.3], [-2.4, 1.8], [1.6, 1.3], [4.4, 0.6]];
const THROW_SPOTS = [[-6.05, -1.6], [-6.05, 0.4], [-6.05, 2.4]];
const HOSTAGE_SPOTS = [[-1.5, -2.55], [1.3, -2.7]];
const RUDO_SPOT = [4.4, 5.78];                      // standing on the front parapet (z 5.55 … 6.0), right of the pediment
const RUDO_OUT = [0, 1];                            // the way off it: out over the front (+Z), down to the street
const HELI_AT = 205;                                // s: the paratroopers stand over the roof (sooner once every rioter has given up)

/* ───────────── Light & look: the grey afternoon of the riot, smoke drifting ───────────── */
const lowQ = Q.get('q') === 'low' || matchMedia('(pointer: coarse)').matches;
setQuality(lowQ ? 'low' : 'high');
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 6, far: 160 });
sun.shadow.camera.updateProjectionMatrix();
sun.target.position.set(-8, 8, 4); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, SUN_DIST + 30);
scene.fog.density = 0.0068;
post.grade.uniforms.vignette.value = 0.38;
camera.fov = 62; camera.near = 0.03; camera.far = 1000;      // (the helicopter comes from beyond the town)
 camera.updateProjectionMatrix();
camera.rotation.order = 'YXZ';
scene.add(camera);

/* ───────────── Static world: the Astra assets ───────────── */
const loader = new GLTFLoader();
const shootables = [];        // meshes a round can strike
const world = new THREE.Group(); scene.add(world);
let gate, wing, wing2, perch, kit, heli, rifleG = null, handsG = null, gloves = null;
const roofSec = [];           // { mesh, mats[], base[] } per wing roof section
const mats = {};              // reused plaster etc. for the procedural buildings

function prep(root, { shadows = true, shoot = true } = {}) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = shadows; o.receiveShadow = true;
    if (shoot) shootables.push(o);
    for (const m of [].concat(o.material)) { if (m.map) m.map.anisotropy = 8; m.envMapIntensity = 0.7; }
  });
  return root;
}
async function loadWorld(progress) {
  const L = (f) => loader.loadAsync(`models/strecha/${f}`).then((g) => { progress(); return g; });
  const [g, w, p, k, r, h, hd] = await Promise.all([...['hrad_gate.glb', 'hrad_wing.glb', 'perch_roof.glb', 'barricade_kit.glb', 'marksman_rifle.glb', 'helicopter.glb'].map(L),
    L('marksman_hands.glb').catch((e) => { console.warn('hands', e); return null; })]);
  rifleG = r; handsG = hd;
  gloves = await loadHands().catch((e) => { console.warn('gloves', e); return null; });
  gate = prep(g.scene); world.add(gate);
  gate.traverse((o) => { if (o.isMesh && o.material.name === 'Lime') mats.lime = o.material; if (o.isMesh && o.material.name === 'Bitumen') mats.bitumen = o.material; });
  { const r1 = w.scene.getObjectByName('Roof_1'); r1?.traverse((o) => { if (o.isMesh && !mats.tiles) mats.tiles = o.material; }); }
  wing2 = prep(w.scene.clone(true)); wing2.scale.y = WING_SY; wing2.rotation.y = Math.PI; wing2.position.x = -WING_X; world.add(wing2);
  wing = prep(w.scene); wing.scale.y = WING_SY; wing.position.x = WING_X; world.add(wing);
  for (let k = 0; k < 4; k++) {
    const mesh = wing.getObjectByName(`Roof_${k + 1}`);
    const list = [];
    mesh.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); list.push(o.material); } });
    roofSec.push({ mesh, mats: list, base: list.map((m) => m.color.clone()) });
  }
  perch = prep(p.scene); perch.position.copy(PERCH); perch.rotation.y = PERCH_YAW; world.add(perch);
  kit = k.scene;
  heli = h.scene; heli.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); heli.visible = false; scene.add(heli);
  placeProps();
  buildSurroundings();
  buildTrucks();
  breakables();
  setupRifle();
}

function propOf(name) { const o = kit.getObjectByName(name); return o ? o.clone(true) : new THREE.Group(); }
function place(name, x, z, yaw = 0, y = DECK_Y) {
  const o = propOf(name); o.position.set(x, y, z); o.rotation.y = yaw; prep(o); world.add(o); return o;
}
function placeProps() {
  place('Shelter', 0.0, -4.3, 0);
  place('TarpOrange', -4.4, 4.45, 0.04);
  place('Planks', 3.7, -1.6, 0.45);
  place('Mattress', 5.0, 2.5, 1.3);
  place('Bedframe', -4.7, -2.5, 1.2);
  place('Barrel', BARREL.x, BARREL.z, 0);
  place('Crate', -1.8, -1.7, 0.3);
  place('Crate', 5.6, -3.6, 0.9);
  place('Flag', 6.2, -5.2, 0.5);
  place('Mattress', -3.6, -4.6, 0.1);
}

/* the yard round the Hrad: ground, more prison blocks, the building under the marksman, trees beyond the walls. Plain boxes
   in the gatehouse's own plaster, UVs in metres so its texture keeps its size. */
function boxM(w, h, d, mat, x, y, z, yaw = 0, parent = world) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const sx = ax > 0.5 ? d : w, sy = ay > 0.5 ? d : h;
    uv.setXY(i, uv.getX(i) * sx / 5, uv.getY(i) * sy / 5);
  }
  const m = new THREE.Mesh(g, mat); m.position.set(x, y + h / 2, z); m.rotation.y = yaw;
  m.castShadow = true; m.receiveShadow = true; parent.add(m); shootables.push(m);
  return m;
}
/* a hipped roof, W along x (the long side), D deep, ridge rh above the eaves; per-face uv in metres (x along the eaves,
   y up the slope) and a slight sag so it is not a perfect solid */
function hipRoof(W, D, rh) {
  const a = W / 2, b = D / 2, ri = Math.max(0.2, a - b), pos = [], uv = [];
  const sl = Math.hypot(b, rh);
  const tri = (p, q) => { for (const v of p) pos.push(...v); for (const v of q) uv.push(...v); };
  const sag = (x, y, z) => [x, y - 0.12 * Math.sin(Math.PI * (x / W + 0.5)) * (y / rh) * (1 - Math.abs(x) / a), z];
  for (const sz of [1, -1]) {        // the two long slopes (trapezoids): eave a→-a, ridge ri→-ri
    const e1 = [-a, 0, sz * b], e2 = [a, 0, sz * b], r1 = [-ri, rh, 0], r2 = [ri, rh, 0];
    const quad = sz > 0 ? [[e1, e2, r2], [e1, r2, r1]] : [[e2, e1, r1], [e2, r1, r2]];
    for (const t of quad) tri(t.map((v) => sag(...v)), t.map((v) => [v[0], (v[1] / rh) * sl]));
  }
  for (const sx of [1, -1]) {        // the hips at the ends (triangles)
    const e1 = [sx * a, 0, b], e2 = [sx * a, 0, -b], r = [sx * ri, rh, 0];
    const t = sx > 0 ? [e2, e1, r] : [e1, e2, r];
    tri(t, t.map((v) => [v[2], (v[1] / rh) * Math.hypot(a - ri, rh)]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
function buildSurroundings() {
  const lime = mats.lime ? mats.lime.clone() : new THREE.MeshStandardMaterial({ color: '#cfc9bb', roughness: 0.9 });
  for (const t of ['map', 'normalMap', 'roughnessMap', 'aoMap', 'metalnessMap']) if (lime[t]) { lime[t] = lime[t].clone(); lime[t].wrapS = lime[t].wrapT = THREE.RepeatWrapping; lime[t].needsUpdate = true; }
  const darkLime = lime.clone(); darkLime.color.multiplyScalar(0.82);
  const roofMat = new THREE.MeshStandardMaterial({ color: '#4d5052', roughness: 0.9 });
  // ground: wet gravel and asphalt of the inner yard
  const groundTex = canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#3f4142'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 40 + Math.random() * 50; x.fillStyle = `rgb(${v},${v + 2},${v + 3})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    for (let i = 0; i < 18; i++) { x.fillStyle = 'rgba(20,24,26,.25)'; x.beginPath(); x.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 30, 6 + Math.random() * 14, Math.random() * 3, 0, 7); x.fill(); }
  }, 60);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.82, color: '#9a9c9c' }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; world.add(ground); shootables.push(ground);
  // the marksman's building: five storeys of plaster under his roof deck
  const pb = new THREE.Group(); pb.position.copy(PERCH); pb.rotation.y = PERCH_YAW; world.add(pb);
  boxM(12.2, PERCH.y - 0.02, 8.6, lime, 0, -PERCH.y, 1.8, 0, pb);
  // the blocks round the inner yard (behind the Hrad, across, the workshops)
  boxM(60, 15, 13, darkLime, -6, 0, -26);
  boxM(13, 13, 46, lime, 40, 0, -10, 0);
  boxM(13, 11, 40, darkLime, -62, 0, -4);
  boxM(24, 7, 12, lime, -30, 0, 40, 0.05);
  boxM(16, 9, 12, darkLime, 44, 0, 30, -0.1);
  // a hipped roof over each: ridge along the long side, 45° hips at the ends, eaves out over the walls, the cell wing's
  // roofing (uv in metres, so the sheets keep their size), each a little uneven, with chimneys
  const tiles = mats.tiles ? mats.tiles.clone() : roofMat;
  for (const t of ['map', 'normalMap', 'roughnessMap', 'aoMap', 'metalnessMap']) if (tiles[t]) { tiles[t] = tiles[t].clone(); tiles[t].wrapS = tiles[t].wrapT = THREE.RepeatWrapping; tiles[t].repeat.set(0.25, 0.25); tiles[t].needsUpdate = true; }
  const chim = darkLime;
  for (const [x, z, w, d, h, yaw] of [[-6, -26, 60, 13, 15, 0], [40, -10, 13, 46, 13, 0], [-62, -4, 13, 40, 11, 0], [-30, 40, 24, 12, 7, 0.05], [44, 30, 16, 12, 9, -0.1]]) {
    const long = w >= d, W = (long ? w : d) + 1.0, D = (long ? d : w) + 1.0, rh = D * 0.38;
    const r = new THREE.Mesh(hipRoof(W, D, rh), tiles);
    r.rotation.y = yaw + (long ? 0 : Math.PI / 2); r.position.set(x, h - 0.15, z);
    r.castShadow = true; r.receiveShadow = true; world.add(r); shootables.push(r);
    for (let i = 0; i < Math.round(W / 9); i++) {          // chimneys along the slopes
      const cx = (rnd() - 0.5) * (W - D * 0.9), side = rnd() < 0.5 ? -1 : 1, cz = side * D * (0.08 + rnd() * 0.12);
      const c = boxM(0.7, rh * (1 - Math.abs(cz) / (D / 2)) + 0.9, 0.9, chim, 0, 0, 0, 0, r);
      c.position.set(cx, (rh * (1 - Math.abs(cz) / (D / 2)) + 0.9) / 2 - 0.2, cz);
    }
  }
  // the town and the poplars beyond the walls, grey in the haze
  const leaf = new THREE.MeshStandardMaterial({ color: '#46553a', roughness: 1, flatShading: true });
  const crown = new THREE.IcosahedronGeometry(1, 1);
  const trees = new THREE.InstancedMesh(crown, leaf, 160); let n = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(1, 1, 1), p = V(0, 0, 0);
  for (let i = 0; i < 160; i++) {
    const a = rnd() * Math.PI * 2, r = 95 + rnd() * 90;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (z > 20 && Math.abs(x - PERCH.x) < 30) continue;
    const h = 10 + rnd() * 12; p.set(x, h * 0.55 + 1.5, z); s.set(1.6 + rnd() * 1.6, h * 0.55, 1.6 + rnd() * 1.6);      // poplars along the Váh
    trees.setMatrixAt(n++, m4.compose(p, q, s));
  }
  trees.count = n; world.add(trees);
  for (let i = 0; i < 26; i++) {     // houses of the town across the Váh
    const a = -2.4 + rnd() * 1.9, r = 150 + rnd() * 60;
    boxM(8 + rnd() * 10, 6 + rnd() * 6, 8 + rnd() * 8, rnd() < 0.5 ? lime : darkLime, Math.cos(a) * r, 0, Math.sin(a) * r, rnd() * 3);
  }
  // a church tower on the horizon (photo 5)
  boxM(5, 28, 5, lime, -120, 0, -170, 0.3);
}

/* ───────────── Fire engines in the yard: two Tatras with water monitors (photo: the jets onto the burning roof) ───────────── */
const trucks = [];
function buildTrucks() {
  const red = new THREE.MeshStandardMaterial({ color: '#8c1d17', roughness: 0.55, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: '#202224', roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: '#8a8d90', roughness: 0.4, metalness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ color: '#1c2228', roughness: 0.15, metalness: 0.6 });
  for (const [x, z, yaw, reach] of [[-15, 15.5, 0.5, [0, 1]], [-36, 15.0, -0.2, [2, 3]]]) {
    const t = new THREE.Group(); t.position.set(x, 0, z); t.rotation.y = yaw;
    const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = true; t.add(m); return m; };
    add(new THREE.BoxGeometry(2.5, 2.2, 5.2), red, 0, 1.75, -0.8);
    add(new THREE.BoxGeometry(2.5, 2.0, 2.0), red, 0, 1.6, 2.7);
    add(new THREE.BoxGeometry(2.3, 0.8, 0.05), glass, 0, 2.2, 3.71);
    for (const [wx, wz] of [[-1.15, 2.6], [1.15, 2.6], [-1.15, -1.2], [1.15, -1.2], [-1.15, -2.6], [1.15, -2.6]]) {
      const w = add(new THREE.CylinderGeometry(0.52, 0.52, 0.42, 16), dark, wx, 0.52, wz); w.rotation.z = Math.PI / 2;
    }
    const mon = add(new THREE.CylinderGeometry(0.09, 0.12, 1.1, 8), steel, 0, 3.3, -1.2); mon.rotation.x = -0.9;
    world.add(t); t.updateMatrixWorld(true);
    trucks.push({ g: t, nozzle: t.localToWorld(V(0, 3.7, -1.6)), reach, target: -1, aim: V(0, 0, 0), on: 0, retarget: 0 });
  }
}

/** Every window breaks: the cell wings, their skylights, the small ones in the gatehouse, the windscreens of the fire engines. */
function breakables() {
  Object.assign(glass, { glass: (p) => sfx.glass(p), tinkle: (p) => sfx.tinkle(p), puff: (p, v) => particle('dust', p, v, 0.25, 0.8, { grow: 2, alpha: 0.18, color: '#cfd8da' }) });
  world.updateMatrixWorld(true); const list = []; world.traverse((o) => { if (o.isMesh && ['Glass', 'Shadow'].includes(o.material.name)) list.push(o); });
  for (const o of list) glassPanes(o, { style: 'dark', only: o.material.name === 'Glass' ? null : (p) => Math.abs(p.n.y) < 0.1 && p.w > 0.35 && p.w < 1.4 && p.h > 0.6 && p.h < 2 });
  flatPanes(world, trucks.map(({ g }) => ({ c: g.localToWorld(V(0, 2.2, 3.737)), n: V(0, 0, 1).transformDirection(g.matrixWorld), w: 2.3, h: 0.8 })), 'dark');
}

/* ───────────── Particles: flames, smoke, water, plaster dust ───────────── */
const flameTex = canvasTex(64, 128, (x, w, h) => {
  const g = x.createRadialGradient(w / 2, h * 0.68, 2, w / 2, h * 0.62, h * 0.5);
  g.addColorStop(0, 'rgba(255,246,210,1)'); g.addColorStop(0.25, 'rgba(255,190,80,.9)'); g.addColorStop(0.6, 'rgba(240,90,20,.45)'); g.addColorStop(1, 'rgba(120,20,0,0)');
  x.fillStyle = g; x.beginPath(); x.ellipse(w / 2, h * 0.6, w * 0.48, h * 0.5, 0, 0, 7); x.fill();
});
const softTex = canvasTex(128, 128, (x, w, h) => {
  const img = x.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const d = Math.hypot(i - 64, j - 64) / 64, n = 0.72 + 0.28 * Math.sin(i * 0.23 + Math.sin(j * 0.17) * 2.4) * Math.cos(j * 0.21 - Math.sin(i * 0.11) * 2);
    const k = (j * w + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.max(0, 1 - d) ** 1.5 * n * 255;
  }
  x.putImageData(img, 0, 0);
});
let wash = 0;                 // how hard the helicopter blows down on the roof, 0 … 1
const pools = { flame: [], smoke: [], water: [], dust: [] };
const POOL_MAX = { flame: 320, smoke: 260, water: 260, dust: 80 };
function particle(kind, pos, vel, size, life, { color = null, grow = 1.5, alpha = 0.8, buoy = 0, drag = 0 } = {}) {
  const pool = pools[kind];
  let p = pool.find((q) => q.age >= q.life);
  if (!p) {
    if (pool.length >= POOL_MAX[kind]) return null;
    const mat = new THREE.SpriteMaterial({ map: kind === 'flame' ? flameTex : softTex, transparent: true, depthWrite: false, fog: true,
      blending: kind === 'flame' ? THREE.AdditiveBlending : THREE.NormalBlending });
    const s = new THREE.Sprite(mat); s.userData.noAO = true; s.renderOrder = kind === 'flame' ? 6 : 5; s.layers.set(2); scene.add(s);
    p = { s, vel: V(0, 0, 0), age: 0, life: 0 }; pool.push(p);
  }
  p.s.visible = true; p.s.position.copy(pos); p.vel.copy(vel); p.age = 0; p.life = life; p.size = size; p.grow = grow; p.alpha = alpha; p.buoy = buoy; p.drag = drag;
  p.s.material.color.set(color ?? (kind === 'flame' ? '#ffb46a' : kind === 'smoke' ? '#3c3936' : kind === 'water' ? '#dfe7ee' : '#cfc8b8'));
  p.s.material.rotation = rnd() * 6.28;
  return p;
}
function updateParticles(dt) {
  for (const kind in pools) for (const p of pools[kind]) {
    if (p.age >= p.life) continue;
    p.age += dt;
    if (p.age >= p.life) { p.s.visible = false; continue; }
    const k = p.age / p.life;
    p.vel.y += p.buoy * dt;
    if (p.drag) p.vel.multiplyScalar(1 - p.drag * dt);
    p.s.position.addScaledVector(p.vel, dt);
    if (kind === 'smoke') { p.s.position.x += 0.9 * dt; p.s.position.z += 0.35 * dt; }   // the afternoon wind
    if (wash > 0.02 && kind !== 'water') {          // under the rotor everything light is blown down and outwards
      const dx = p.s.position.x - heli.position.x, dz = p.s.position.z - heli.position.z, d = Math.hypot(dx, dz) || 1, w = wash * Math.max(0, 1 - Math.abs(d - 7) / 20) * (p.s.position.y < heli.position.y ? 1 : 0);
      if (w > 0) { p.s.position.x += dx / d * 9 * w * dt; p.s.position.z += dz / d * 9 * w * dt; p.s.position.y -= 2.2 * w * dt * (p.s.position.y > DECK_Y + 0.4 ? 1 : 0); }
    }
    p.s.scale.setScalar(p.size * (1 + p.grow * k));
    const fadeIn = clamp(k / 0.12, 0, 1);
    p.s.material.opacity = p.alpha * fadeIn * (1 - k) ** (kind === 'flame' ? 1.4 : 1);
  }
}
/** A fire at `pos`: flames, embers of smoke; `power` 0 … 1, `spread` m. */
const _bp = V(0, 0, 0), _bv = V(0, 0, 0), _bw = V(0, 0, 0);
function burn(pos, power, spread, dt, acc) {
  acc.f = (acc.f ?? 0) + dt * (8 + 40 * power) * power;
  const base = _bp.copy(pos), _v = _bv, _v2 = _bw;
  while (acc.f >= 1) {
    acc.f -= 1;
    _v.set(base.x + (rnd() - 0.5) * spread * 2, base.y + rnd() * 0.15, base.z + (rnd() - 0.5) * spread * 2);
    particle('flame', _v, _v2.set((rnd() - 0.5) * 0.4, 1.2 + rnd() * 1.6 * power, (rnd() - 0.5) * 0.4), 0.35 + power * 0.9 * rnd() + 0.2, 0.5 + rnd() * 0.5, { grow: 0.6, alpha: 0.95, buoy: 1.2 });
    if (rnd() < 0.35) particle('smoke', _v.setY(_v.y + 0.6 + power), _v2.set(0, 1.4 + rnd(), 0), 0.9 + power * 1.6, 4 + rnd() * 3 * power, { grow: 2.6 + power * 2, alpha: 0.32 + power * 0.25, buoy: 0.25 });
  }
}

/* ───────────── The wing's roof: four sections that catch, spread and burn out ───────────── */
const sections = [0, 1, 2, 3].map((k) => ({ k, f: 0, burnT: 0, lost: false, spots: [], acc: [{}, {}, {}, {}, {}, {}], light: null }));
for (const s of sections) {
  s.light = new THREE.PointLight('#ff8a3a', 0, 30, 1.5); s.light.position.set(secX(s.k), RIDGE + 1.2, 2.6); scene.add(s.light);
}
function ignite(k, at, amount) {
  const s = sections[k]; if (!s) return;
  s.f = clamp(s.f + amount, 0, 1);
  if (s.spots.length < 6) s.spots.push(at.clone());
  else s.spots[Math.floor(rnd() * 6)].copy(at);
}
function updateSections(dt) {
  for (const s of sections) {
    if (s.f > 0) {
      s.f = clamp(s.f + dt * (s.f > 0.3 ? 0.013 : -0.006), 0, 1);       // a small fire dies down, a big one grows
      if (s.f >= 0.95) { s.burnT += dt; if (s.burnT > 40 && !s.lost) loseSection(s); }
      if (s.f > 0.8) for (const n of [sections[s.k - 1], sections[s.k + 1]]) if (n && !n.lost) {
        if (n.f === 0 && rnd() < dt * 0.03) { n.f = 0.08; n.spots.push(V(secX(n.k) + (s.k < n.k ? 4 : -4), roofY(2.5), 2.5)); }
        else if (n.f > 0) n.f = clamp(n.f + dt * 0.006, 0, 1);
      }
    }
    if (s.lost) s.f = Math.max(s.f, 0.35);
    // fire visuals: at each spot where something landed, plus the whole section once it is big
    const pw = s.f;
    if (pw > 0.01) {
      s.spots.forEach((p, i) => burn(p, pw, 0.4 + pw * 1.6, dt, s.acc[i]));
      if (pw > 0.55) { _v3.set(secX(s.k) + (rnd() - 0.5) * 9, 0, 0.6 + rnd() * 4.8); _v3.y = roofY(_v3.z); burn(_v3, pw * 0.8, 0.8, dt, s.acc[5]); }
    }
    s.light.intensity = damp(s.light.intensity, pw * (180 + Math.sin(clock * 17 + s.k) * 30 + Math.sin(clock * 6.1) * 25), 8, dt);
    const char = s.lost ? 1 : clamp(s.burnT / 40 + pw * 0.25, 0, 1);
    roofSec[s.k]?.mats.forEach((m, i) => m.color.copy(roofSec[s.k].base[i]).multiplyScalar(1 - 0.78 * char));
  }
}
function loseSection(s) {
  s.lost = true;
  radio('HASIČI', `Úsek ${s.k + 1} krídla je stratený, strecha prepadá!`, { alarm: true });
}

/* ───────────── Water monitors ───────────── */
function updateTrucks(dt) {
  for (const t of trucks) {
    t.retarget -= dt;
    if (t.retarget <= 0) {
      t.retarget = 6;
      let best = -1, bf = 0.02;
      for (const k of t.reach) if (sections[k].f > bf) { bf = sections[k].f; best = k; }
      // the crews are slow to get the pressure up: they start only a while into the mission
      t.target = clock > 25 ? best : -1;
      if (best >= 0) t.aim.set(secX(best) + (rnd() - 0.5) * 6, roofY(2.6), 2.6);
    }
    t.on = damp(t.on, t.target >= 0 ? 1 : 0, 1.2, dt);
    if (t.on < 0.05) continue;
    // a ballistic jet: launch so it lands on the aim point in 1.2 s
    const T = 1.25, d = _v.subVectors(t.aim, t.nozzle);
    const vel = _v2.set(d.x / T, (d.y + 0.5 * 9.8 * T * T) / T, d.z / T);
    t.acc = (t.acc ?? 0) + dt * 70 * t.on;
    while (t.acc >= 1) {
      t.acc -= 1;
      const p = particle('water', t.nozzle, _v3.copy(vel).addScaledVector(V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5), 0.6), 0.22, T * (0.95 + rnd() * 0.1), { grow: 2.4, alpha: 0.55, buoy: -9.8 });
      if (!p) break;
    }
    if (rnd() < dt * 14 * t.on) particle('water', _v3.copy(t.aim).add(V((rnd() - 0.5) * 2, 0.3, (rnd() - 0.5) * 2)), V(0, 0.6, 0), 1.4, 1.6, { grow: 2, alpha: 0.25, color: '#e8edf0' });
    if (t.target >= 0) { const s = sections[t.target]; s.f = clamp(s.f - dt * 0.03 * t.on, 0, 1); if (s.f < 0.02) { s.f = 0; s.burnT = Math.max(0, s.burnT - dt * 4); if (!s.lost) s.spots.length = 0; } }
  }
}

/* ───────────── The marksman: look, scope, breath, the rifle ───────────── */
const MAG = 10;
const P = { yaw: PERCH_YAW, pitch: -0.1, x: 0, duck: 0, ducking: false, scoped: false, zoom: 0, breath: 1, holding: false, gasp: 0,
  mag: MAG, reserve: Infinity,   // spare magazines without end (the user's wish); a reload still takes its time
  cycle: 0, reload: 0, shots: 0, hits: 0, lagX: 0, lagY: 0 };
const FOV_HIP = 62;
let swayT = 0;
const keys = new Set();
const smoothAds = () => gun.ads * gun.ads * (3 - 2 * gun.ads);
function setupRifle() { setupViewmodel(camera, rifleG, handsG, gloves); }
const gunSfx = { clack: (p = 1) => sfx.clack(p, null), mech: () => sfx.mech?.(null), mag: () => sfx.reload?.(null) };
function eye(out) {
  const y = lerp(EYE.up, EYE.low, P.duck);
  return out.set(P.x, y, EYE.back).applyAxisAngle(V(0, 1, 0), PERCH_YAW).add(PERCH);
}
function updatePlayer(dt) {
  // slide along the parapet, duck behind it
  const mv = window.__touch?.vec ? window.__touch.vec.x : (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  P.x = clamp(P.x + mv * dt * 1.1 * (P.scoped ? 0.3 : 1), -4, 4.5);
  P.duck = damp(P.duck, P.ducking ? 1 : 0, 7, dt);
  // breath: Shift holds it in the scope for a few seconds, then he has to gasp
  P.holding = keys.has('ShiftLeft') || keys.has('ShiftRight');
  if (P.holding && P.scoped && P.gasp <= 0 && P.breath > 0) P.breath = Math.max(0, P.breath - dt / 4.5);
  else { if (P.breath <= 0 && P.gasp <= 0) P.gasp = 2.2; P.breath = Math.min(1, P.breath + dt / 5); }
  if (P.gasp > 0) P.gasp -= dt;
  const still = P.holding && P.scoped && P.gasp <= 0 && P.breath > 0;
  swayT += dt;
  const amp = (P.scoped ? 0.0042 : 0.006) * (still ? 0.12 : 1) * (P.gasp > 0 ? 2.4 : 1);
  const sy = amp * (Math.sin(swayT * 0.9) * 0.7 + Math.sin(swayT * 2.3 + 1) * 0.3), sp = amp * (Math.sin(swayT * 1.3 + 2) * 0.6 + Math.sin(swayT * 0.6) * 0.4);
  // the rifle: up to the eye and down again as a movement (src/strecha_rifle.js); the main view keeps its field of view,
  // the magnified picture is on the eyepiece glass
  gun.want = P.scoped; gun.duck = P.duck; gun.trigger = P.scoped && gun.ads > 0.8;
  P.lagX = damp(P.lagX, 0, 6, dt); P.lagY = damp(P.lagY, 0, 6, dt);
  gun.swayX = clamp(P.lagX, -0.02, 0.02) + sy * 0.4; gun.swayY = clamp(P.lagY, -0.02, 0.02) - sp * 0.4;
  P.zoom = gun.ads;
  sight.k = gun.ads > 0.4 ? Math.tan(camera.fov * Math.PI / 360) / Math.tan(SCOPE_FOV * Math.PI / 360) : 1; sight.half = SCOPE_FOV * Math.PI / 360 + 0.06;
  eye(camera.position);
  camera.rotation.set(P.pitch + sp, P.yaw + sy, 0);
  camera.updateMatrixWorld();
  updateViewmodel(dt, camera, gunSfx);
  document.body.classList.toggle('scoped', gun.ads > 0.85);
  $('#adsVig').style.opacity = clamp((gun.ads - 0.55) / 0.45, 0, 1).toFixed(3);
  $('#breath i').style.width = `${(P.gasp > 0 ? 0 : P.breath) * 100}%`;
  if (P.cycle > 0) P.cycle -= dt;

  _v.set(1, 0, 0).applyQuaternion(camera.quaternion);
  setListener(camera.position, _v);
}

/* ───────────── Rubber rounds: slow, they drop; zeroed for the distance to the Hrad ───────────── */
const ROUND_V = 150, ZERO = 36, rounds = [];
const ZERO_UP = Math.atan(0.5 * 9.81 * (ZERO / ROUND_V) ** 2 / ZERO);
const roundGeo = new THREE.SphereGeometry(0.035, 8, 6), roundMat = new THREE.MeshBasicMaterial({ color: '#2a2a2a' });
function fire() {
  if (!started || ended || paused) return;
  if (P.reload > 0 || P.cycle > 0) return;
  if (P.mag <= 0) { sfx.dryFire?.(); tip(P.reserve > 0 ? 'Prázdny zásobník: [R] nabiť' : 'Došli projektily', 1600); return; }
  if (P.duck > 0.5) { tip('Skrčený strieľaš do atiky: [C] sa zdvihni', 1600); return; }
  P.mag--; P.shots++; P.cycle = 0.42; shotFired();
  const dir = V(0, 0, -1).applyQuaternion(camera.quaternion);
  const right = V(1, 0, 0).applyQuaternion(camera.quaternion);
  dir.applyAxisAngle(right, ZERO_UP);
  const m = new THREE.Mesh(roundGeo, roundMat); m.position.copy(camera.position).addScaledVector(dir, 0.6); scene.add(m);
  rounds.push({ m, v: dir.multiplyScalar(ROUND_V), t: 0 });
  sfx.shot(camera.position, true);
  P.pitch += 0.012; P.yaw += (rnd() - 0.5) * 0.006;           // the kick
  hud();
}
const ray = new THREE.Raycaster(); ray.firstHitOnly = true;
const caps = [];
function updateRounds(dt) {
  for (let i = rounds.length - 1; i >= 0; i--) {
    const r = rounds[i]; r.t += dt;
    const steps = 3, h = dt / steps;
    let done = false;
    for (let s = 0; s < steps && !done; s++) {
      const o = r.m.position, v0 = r.v.clone();
      r.v.y -= 9.81 * h;
      const step = v0.length() * h, d = v0.normalize();
      // people first: the nearest capsule touched along this step
      let best = step, who = null, part = null;
      for (const man of people) {
        if (!man.p.root.visible) continue;
        if (o.distanceToSquared(man.p.pos) > (step + 3) ** 2) continue;
        for (const c of man.p.capsules(caps)) {
          const t = rayCapsule(o, d, best, c.a, c.b, c.r);
          if (t >= 0 && t < best) { best = t; who = man; part = c.part; }
        }
      }
      ray.set(o, d); ray.far = best;
      const hit = ray.intersectObjects(shootables, false)[0];
      const pane = panesOn(o, d, Math.min(best, hit ? hit.distance + 0.1 : best))[0];
      if (pane) { smash(pane.pane, d); done = true; }      // (a window broken before: the round is gone in the dark)
      else if (hit && hit.distance < best) {
        impact(hit.point, hit.face?.normal ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : V(0, 1, 0), hit.object);
        done = true;
      } else if (who) {
        o.addScaledVector(d, best);
        struck(who, part, o.clone(), d.clone());
        done = true;
      } else o.addScaledVector(d, step);
    }
    if (done || r.t > 3) { r.m.removeFromParent(); rounds.splice(i, 1); }
  }
}
function impact(p, n, obj) {
  const metal = /Iron|Steel|Flashing|Barrel/i.test(obj?.material?.name || '') || /Barrel|Bedframe/i.test(obj?.parent?.name || obj?.name || '');
  sfx.impact(p, metal ? 'metal' : 'stone'); if (p.y > DECK_Y - 0.5 && p.y < DECK_Y + 2.5) minds.notice(null, { at: p, miss: true });      // (a round that strikes beside a man makes him duck too)
  for (let i = 0; i < 6; i++) particle('dust', _v.copy(p).addScaledVector(n, 0.05), _v2.copy(n).multiplyScalar(0.6 + rnd()).add(V((rnd() - 0.5) * 0.8, rnd() * 0.5, (rnd() - 0.5) * 0.8)), 0.12 + rnd() * 0.15, 0.6 + rnd() * 0.6, { grow: 2.2, alpha: 0.45, buoy: -0.8 });
}
let hitFlash = 0;
function hitMark(warn = false) { const h = $('#hitmark'); h.classList.toggle('warn', warn); h.classList.add('on'); hitFlash = 0.12; }

/* ───────────── The people on the roof ───────────── */
const people = [];          // { p: Person, role: 'rioter' | 'hostage' | 'rudo', … }
const rioters = [];
const stats = { throwsStopped: 0, thrown: 0, rudoRoof: false, head: 0, afterSurrender: 0, hostageHit: 0, rudoFell: false, hostagesLost: 0, surrendered: 0 };
const YELLS = ['Amnestiu všetkým, alebo nikomu!', 'Poďte si po nás!', 'Nezlezieme!', 'Máme tu vašich, nestrieľajte!', 'Zapálime to celé!', 'Sme ľudia, nie zvieratá!', 'Vypadnite z Leopoldova!'];
const ROSTER = {
  rioters: [
    { id: 'viliam', boss: true }, { id: 'rasto' }, { id: 'lubo' }, { id: 'stefan' }, { id: 'dusan' }, { id: 'kamil' },
    { id: 'rasto', clone: true, name: 'Ďuro' }, { id: 'stefan', clone: true, name: 'Ferko' },
  ],
  rudo: { id: 'juraj' },
  hostages: [{ id: 'lubo', clone: true, name: 'rukojemník Karol' }, { id: 'kamil', clone: true, name: 'rukojemník Tibor' }],
};
const itemTemplates = {};
async function loadPeople(progress) {
  const roster = await (await fetch('models/crowd/roster.json')).json();
  const byId = Object.fromEntries(roster.chars.map((c) => [c.id, c]));
  await loadClips();
  const bodies = {};
  const ids = [...new Set([...ROSTER.rioters.map((r) => r.id), ROSTER.rudo.id])];
  for (const id of ids) { bodies[id] = await loadBody(byId[id]); progress(); }
  const used = new Set();
  const make = (r) => {
    const clone = r.clone || used.has(r.id); used.add(r.id);
    const p = new Person(bodies[r.id], { clone, name: r.name || byId[r.id].name });
    p.root.rotation.order = 'YXZ';
    scene.add(p.root);
    return p;
  };
  ROSTER.rioters.forEach((r, i) => {
    const p = make(r), [x, z] = HOMES[i];
    p.pos.set(x, DECK_Y, z); p.yaw = faceYaw(x, z, PERCH.x, PERCH.z) + (rnd() - 0.5) * 0.8;
    const man = { p, role: 'rioter', boss: !!r.boss, home: [x, z], state: 'idle', t: 2 + rnd() * 6, hits: 0, resolve: r.boss ? 3 : 2 + (rnd() < 0.3 ? 1 : 0),
      item: null, lit: false, surrendered: false, idleClip: pick(['Idle', 'IdleTense', 'IdleHips', 'Fists', 'IdleTalk']) };
    p.play(man.idleClip, { at: rnd() * 2 });
    people.push(man); rioters.push(man);
  });
  {
    const p = make(ROSTER.rudo); p.pos.set(RUDO_SPOT[0], PARA_TOP, RUDO_SPOT[1]); p.yaw = 0.25;
    p.play('IdleTense');
    people.push({ p, role: 'rudo', state: 'edge', t: 6, vel: V(0, 0, 0) });
  }
  ROSTER.hostages.forEach((r, i) => {
    const p = make(r), [x, z] = HOSTAGE_SPOTS[i];
    p.pos.set(x, DECK_Y, z); p.yaw = faceYaw(x, z, PERCH.x, PERCH.z) + (i ? 0.5 : -0.4);
    p.play('Cower', { at: rnd() });
    people.push({ p, role: 'hostage', i, state: 'held', burning: 0 });
  });
  for (const n of ['Bottle', 'RagBundle']) { const o = propOf(n); o.position.set(0, 0, 0); itemTemplates[n] = o; }
}
const faceYaw = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

/* thrown and carried things */
const items = [];        // { m, lit, acc, state: 'held' | 'fly' | 'deck', owner, v, target, t }
function newItem(owner) {
  const kind = rnd() < 0.6 ? 'Bottle' : 'RagBundle';
  const m = itemTemplates[kind].clone(true); scene.add(m);
  const it = { m, lit: false, acc: {}, state: 'held', owner, v: V(0, 0, 0), t: 0, kind };
  items.push(it); return it;
}
const itemLight = new THREE.PointLight('#ff9a48', 0, 9, 1.6); scene.add(itemLight);
const barrelLight = new THREE.PointLight('#ff9a48', 6, 8, 1.6); barrelLight.position.copy(BARREL).add(V(0, 1.4, 0)); scene.add(barrelLight);
const deckFires = [];    // { p, t, acc }
function updateItems(dt) {
  let lightAt = null;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.state === 'held') {
      it.owner.p.grip(it.m.position); it.m.position.y -= 0.11;      // his hand round the middle of the bottle (its origin is its foot)
      it.m.rotation.set(0.12, it.owner.p.yaw, 0.08);
    } else if (it.state === 'fly') {
      it.t += dt; it.v.y -= 9.81 * dt;
      it.m.position.addScaledVector(it.v, dt); it.m.rotation.x += dt * 8; it.m.rotation.z += dt * 5;
      if (it.t >= it.T) {             // it lands on the wing's roof
        it.m.position.copy(it.target);
        sfx.clack(0.6, it.m.position); sfx.impact(it.m.position, 'stone');
        for (let k = 0; k < 10; k++) particle('flame', it.target, V((rnd() - 0.5) * 3, 1 + rnd() * 2, (rnd() - 0.5) * 3), 0.6 + rnd() * 0.6, 0.6 + rnd() * 0.4, { grow: 1.2, alpha: 1, buoy: 0.5, drag: 2 });
        ignite(it.sec, it.target, it.kind === 'Bottle' ? 0.34 : 0.22);
        it.m.removeFromParent(); items.splice(i, 1); continue;
      }
    }
    if (it.lit) {
      _v.copy(it.m.position); _v.y += 0.12;
      burn(_v, it.kind === 'Bottle' ? 0.18 : 0.28, 0.05, dt, it.acc);
      lightAt ??= it.m.position;
    }
  }
  itemLight.intensity = lightAt ? 5 + Math.sin(clock * 23) * 1.2 : 0;
  if (lightAt) itemLight.position.copy(lightAt);
  for (let i = deckFires.length - 1; i >= 0; i--) {
    const f = deckFires[i]; f.t -= dt;
    burn(f.p, clamp(f.t / 9, 0, 1) * 0.45, 0.35, dt, f.acc);
    if (f.t <= 0) deckFires.splice(i, 1);
  }
  burn(_v3.copy(BARREL).add(V(0, 0.92, 0)), 0.22, 0.18, dt, barrelAcc);
  barrelLight.intensity = 5 + Math.sin(clock * 19) * 1.3 + Math.sin(clock * 7) * 0.8;
}
const barrelAcc = {};
function dropItem(man) {
  const it = man.item; if (!it) return;
  man.item = null;
  if (it.lit) { const p = it.m.position.clone(); p.y = DECK_Y + 0.05; deckFires.push({ p, t: 9, acc: {} }); sfx.clack(0.7, p); }
  it.m.removeFromParent(); items.splice(items.indexOf(it), 1);
}
function throwItem(man) {
  const it = man.item; if (!it) return;
  man.item = null; it.state = 'fly'; it.t = 0;
  const k = man.sec;
  it.sec = k;
  it.target = V(secX(k) + (rnd() - 0.5) * 8, 0, 0.8 + rnd() * 4.2); it.target.y = roofY(it.target.z) + 0.05;
  const d = _v.subVectors(it.target, it.m.position), T = 0.9 + Math.hypot(d.x, d.z) / 16;
  it.T = T; it.v.set(d.x / T, (d.y + 0.5 * 9.81 * T * T) / T, d.z / T);
  stats.thrown++;
  if (rnd() < 0.5) yell(man, pick(['Horí, policajti!', 'Na, chyťte!', 'Celé to zhorí!']));
}

/* the director: who goes for a bottle and when */
let nextThrow = 8, arsonAt = [55, 128], arson = null;
function director(dt) {
  if (heli.state === 'hover' || (heli.state === 'in' && flight.left < 22)) return;
  const able = rioters.filter((m) => m.state === 'idle' && !m.surrendered);
  if (clock >= nextThrow && able.length) {
    const m = pick(able.filter((x) => !x.boss).length ? able.filter((x) => !x.boss) : able);
    m.state = 'fetch'; m.mission = 'throw';
    // the sections still standing, the nearest ones more often
    const open = sections.filter((s) => !s.lost).map((s) => s.k);
    m.sec = open.length ? open[Math.min(open.length - 1, Math.floor(rnd() * rnd() * open.length * 1.6))] : 0;
    m.spot = pick(THROW_SPOTS);
    nextThrow = clock + lerp(11, 5.5, clamp(clock / 160, 0, 1)) * (0.7 + rnd() * 0.6);
  }
  if (arsonAt.length && clock >= arsonAt[0] && !arson) {
    const cands = rioters.filter((m) => !m.surrendered && m.state === 'idle');
    const m = cands.find((x) => x.boss) || cands[0];
    const held = people.filter((h) => h.role === 'hostage' && h.state === 'held');
    if (!held.length) arsonAt.shift();
    else if (m) {
      arsonAt.shift(); arson = m;
      m.state = 'fetch'; m.mission = 'arson';
      m.victim = held[Math.floor(rnd() * held.length)];
    }
  }
}

function updateRioter(man, dt) {
  const p = man.p;
  man.t -= dt;
  if (man.giveUpAt && clock >= man.giveUpAt && !man.surrendered) surrender(man, true);
  switch (man.state) {
    case 'idle': {
      if (!minds.facing(man, dt)) p.face(PERCH.x, PERCH.z, dt, 1.5);      // (he turns round after a man hit behind his back)
      if (man.tauntT > 0) { man.tauntT -= dt; if (man.tauntT <= 0) p.play(man.idleClip, { fade: 0.5 }); }
      else if (p.actName !== man.idleClip) p.play(man.idleClip, { fade: 0.5 });
      if (man.t <= 0) {
        man.t = 4 + rnd() * 7;
        if (rnd() < 0.35) { p.play('Taunt', { once: true, fade: 0.3 }); man.idleClip = pick(['Idle', 'IdleTense', 'Fists', 'IdleHips', 'IdleTalk']); man.tauntT = 2.4; if (rnd() < 0.6) yell(man, pick(YELLS)); }
      }
      break;
    }
    case 'fetch':
      if (p.walkTo(BARREL.x, BARREL.z + 0.75, dt, man.mission === 'arson' ? 1.5 : 1.3)) {
        p.face(BARREL.x, BARREL.z, dt, 10); p.play('Idle', { fade: 0.3 });
        man.item = newItem(man); man.state = 'light'; man.t = 1.4;
      }
      break;
    case 'light':
      p.face(BARREL.x, BARREL.z, dt, 10);
      if (man.t < 0.8 && man.item && !man.item.lit) { man.item.lit = true; sfx.clack(0.5, p.pos); }
      if (man.t <= 0) {
        man.state = 'carry';
        if (man.mission === 'arson' && man.victim) radio('VELÍN', 'Pozor! Jeden ide s horiacou fľašou k rukojemníkom! Zastav ho!', { alarm: true });
      }
      break;
    case 'carry': {
      if (man.mission === 'arson' && man.victim?.state !== 'held') { man.mission = 'throw'; man.sec = 0; man.spot = THROW_SPOTS[0]; if (arson === man) arson = null; }
      const [tx, tz] = man.mission === 'arson' ? [man.victim.p.pos.x + 0.2, man.victim.p.pos.z + 1.05] : man.spot;
      if (p.walkTo(tx, tz, dt, man.mission === 'arson' ? 1.15 : 1.35)) {
        man.state = 'aim'; man.t = man.mission === 'arson' ? 4.5 : 0.9;
        p.play(man.mission === 'arson' ? 'Taunt' : 'Idle', { fade: 0.3 });
        if (man.mission === 'arson') yell(man, 'Ešte krok a zapálim ho!');
      }
      break;
    }
    case 'aim':
      if (man.mission === 'arson') p.face(man.victim.p.pos.x, man.victim.p.pos.z, dt, 6);
      else p.face(secX(man.sec), 3, dt, 8);
      if (man.t <= 0) { man.state = 'throw'; man.released = false; man.t = p.play('Throw', { once: true, fade: 0.15 }); }
      break;
    case 'throw':
      if (!man.released && p.clipT > 0.42) {
        man.released = true;
        if (man.mission === 'arson') { setHostageAfire(man.victim); dropItem(man); }
        else throwItem(man);
      }
      if (man.t <= 0) back(man);
      break;
    case 'dead': keepOnDeck(p); break;
    case 'flinch':
      if (/Fall/.test(p.actName) || p.jolted) keepBody(p, dt); else keepOnDeck(p);          // the stagger may not carry him over the parapet
      if (man.t <= 0) {
        const how = p.posture;
        if (man.hits >= man.resolve) surrender(man);
        else if (how === 'lie') minds.begin(man, 'lie');
        else if (how === 'kneel') { man.state = 'cower'; man.t = 2.5 + rnd() * 2; if (p.actName !== 'Cower') p.play('Cower', { fade: 0.65 }); }
        else minds.hide(man);
      }
      break;
    case 'cower':
      if (man.t <= 0) { man.state = 'scare'; man.act = { kind: 'duck', step: 'low', t: 0, hold: 0 }; }      // (he gets up from his knees, as the others do)
      break;
    case 'scare': minds.act(man, dt); break;
    case 'return':
      if (p.walkTo(man.home[0], man.home[1], dt, 1.3)) { man.state = 'idle'; man.t = 3 + rnd() * 6; p.play(man.idleClip, { fade: 0.5 }); }
      break;
    case 'surrender':
      if (man.sub === 'down') keepBody(p, dt); else if (man.sub === 'hurt') keepOnDeck(p);
      if (man.sub === 'hurt' && man.t <= 0) { man.sub = 'hands'; man.t = 0.5 + rnd() * 0.8; p.play('HandsUp', { once: true, fade: 0.4 }); }          // hit again with his hands up: he staggers, then up with them once more
      if (man.sub === 'rise' && man.t <= 0) { man.sub = 'hands'; man.t = p.play('HandsUp', { once: true, fade: 0.35 }) * 0.7; }
      if (man.sub === 'down' && man.turnTo != null) { const d = wrapPi(man.turnTo - p.yaw); p.yaw += clamp(d * (1 - Math.exp(-3 * dt)), -1.2 * dt, 1.2 * dt); }
      if (man.sub === 'hands' && man.t <= 0) { const q = lieOnDeck(man); man.lie = strip(q.x, q.z, q.yaw); man.sub = 'place'; man.there = !q.r; man.t = 8; }
      if (man.sub === 'place') {          // hands up he goes to the free piece of the roof he has picked beside the others, turns along it, and only then lies down
        const L = man.lie, turn = (to) => { const d = wrapPi(to - p.yaw); p.yaw += clamp(d * (1 - Math.exp(-5 * dt)), -2.8 * dt, 2.8 * dt); return Math.abs(d); };
        if (!man.there) { if (!/Walk/.test(p.actName) && turn(Math.atan2(L.x - p.pos.x, L.z - p.pos.z)) > 0.3) man.t += dt; else if (p.walkTo(L.x, L.z, dt, 1.05) || man.t < 2) { man.there = true; man.t = 3; } }          // (he turns to it first, then walks)
        if (man.there) { if (p.actName !== 'HandsUp') p.play('HandsUp', { once: true, fade: 0.3 }); if (turn(L.yaw) < 0.12 && (man.t <= 0 || !rioters.some((o) => o !== man && o.sub !== 'down' && o.sub !== 'prone' && !(o.state === 'scare' && o.lie) && toStrip(L, o.p.pos.x, o.p.pos.z) < 0.4))) {
          const own = strip(p.pos.x, p.pos.z, L.yaw);          // (something has kept him from his place, or somebody is lying there now: he looks for another)
          if ((man.tries = (man.tries || 0) + 1) < 4 && people.some((o) => { const q = o !== man && o.role !== 'hostage' ? floorOf(o) : null; return q && gap(own, q) < 0.5; })) { const q = lieOnDeck(man); man.lie = strip(q.x, q.z, q.yaw); man.there = !q.r; man.t = 8; }
          else { man.lie = own; man.sub = 'laying'; }
        } }
      }
      if (man.sub === 'laying') { man.sub = 'down'; man.t = p.play('GetDown', { once: true, fade: 0.3, speed: 0.88 + rnd() * 0.3 }); }
      else if (man.sub === 'down' && man.t <= 0) { man.sub = 'prone'; p.play(p.clips.ProneHands ? 'ProneHands' : 'Prone', { once: true, fade: 0.4 }); }
      break;
  }
  holdBottle(man); apart(man, dt);
}
/** Men on the move go round each other and round the things on the roof, not through them. */
function apart(man, dt) {
  const p = man.p; if (!/Walk|Run|Crawl/.test(p.actName)) return; const push = (x, z, r) => { const dx = p.pos.x - x, dz = p.pos.z - z, d = Math.hypot(dx, dz); if (d > r || d < 1e-3) return; const k = Math.min(r - d, 2.2 * dt) / d, side = Math.sign(Math.sin(p.yaw) * dz - Math.cos(p.yaw) * dx) || 1; p.pos.x += dx * k + Math.cos(p.yaw) * side * k * 0.5 * d; p.pos.z += dz * k - Math.sin(p.yaw) * side * k * 0.5 * d; };
  for (const o of people) if (o !== man && o !== man.victim && o.act !== man.act && Math.abs(o.p.pos.y - p.pos.y) < 0.5 && o !== man.act?.mate) push(o.p.pos.x, o.p.pos.z, 0.55);
  for (const o of people) { const q = o !== man && o !== man.victim && (man.state !== 'surrender' || o.p.posture === 'lie') ? floorOf(o) : null; if (!q || o === man.act?.mate || man.state === 'surrender' && man.lie && toStrip(q, man.lie.x, man.lie.z) < 0.6) continue; const dx = q.bx - q.ax, dz = q.bz - q.az, k = clamp(((p.pos.x - q.ax) * dx + (p.pos.z - q.az) * dz) / (dx * dx + dz * dz || 1), 0, 1); push(q.ax + dx * k, q.az + dz * k, 0.5); }      // (nor over those who lie there)
  if (man.state === 'scare' || man.state === 'return') for (const [x, z, r] of ON_DECK) push(x, z, r + 0.22); keepOnDeck(p);
}
/** What his right hand does with the bottle: into the barrel's flames to light it, then carried out in front of him. */
function holdBottle(man) {
  const p = man.p;
  if (!man.item || !/^(light|carry|aim)$/.test(man.state)) { p.hold = null; return; }
  const toFire = man.state === 'light' && man.t > 0.3;
  p.hold = { to: toFire ? BARREL.clone().add(V(0, 1.08, 0)).addScaledVector(V(p.pos.x - BARREL.x, 0, p.pos.z - BARREL.z).normalize(), 0.24) : null };
}
function back(man) {
  if (arson === man) arson = null;
  man.mission = null; man.state = 'return';
}
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Things lying about on the roof: x, z, how far round. */
const ON_DECK = [[BARREL.x, BARREL.z, 0.35], [3.7, -1.6, 0.8], [5.0, 2.5, 0.8], [-4.7, -2.5, 0.9], [-1.8, -1.7, 0.4]];
/** Is there floor for him to fall on the way he faces: nobody lying or standing there, no wall, no things. */
function clearAhead(man, yaw = man.p.yaw) {
  const p = man.p.pos, s = strip(p.x, p.z, yaw); for (const o of people) { if (o === man || o.role === 'rudo' && o.state !== 'onroof') continue; const q = floorOf(o); if (q ? gap(s, q) < 0.55 : toStrip(s, o.p.pos.x, o.p.pos.z) < 0.5) return false; }
  for (const d of [0.5, 1, 1.5, 1.85]) { const x = p.x + Math.sin(yaw) * d, z = p.z + Math.cos(yaw) * d; if (!ON_ROOF(x, z, 0.1) || ON_DECK.some(([u, v, r]) => Math.hypot(x - u, z - v) < r + 0.15)) return false; } return true;
}
/** Where on the roof he lies down: beside those who lie or are going down, not over them, the hostages or the things there (lie_plan.js). */
function lieOnDeck(man, steps) {
  const p = man.p, stuff = [...ON_DECK, ...people.filter((h) => h.role === 'hostage').map((h) => [h.p.pos.x, h.p.pos.z, 0.5])], on = (x, z, m = 0) => x > DECK_MIN_X - m && x < DECK_MAX_X + m && z > DECK_MIN_Z - m && z < DECK_MAX_Z + m;
  const taken = people.filter((o) => o !== man && o.role !== 'hostage').map(floorOf).filter(Boolean), stands = rioters.filter((o) => o !== man && !/^(fetch|carry|return)$/.test(o.state) && (!o.surrendered || o.sub === 'hands')).map((o) => o.p.pos);
  const floor = (x, z, a) => { let n = 0; for (const d of [0.3, 0.7, 1.1, 1.5, 1.85]) { const X = x + Math.sin(a) * d, Z = z + Math.cos(a) * d; if (!on(X, Z, 0.1)) n += 3; for (const [u, v, r] of stuff) if (Math.hypot(X - u, Z - v) < r + 0.3) n += 2; } return n; };
  return planLie({ x: p.pos.x, z: p.pos.z, yaw: p.yaw }, { taken, stands, floor, ...(steps ? { steps } : {}), reach: (x, z) => on(x, z) && stuff.every(([u, v, r]) => toStrip({ ax: p.pos.x, az: p.pos.z, bx: x, bz: z }, u, v) > r + 0.2 || Math.hypot(p.pos.x - u, p.pos.z - v) < r + 0.25) });
}
function surrender(man, quiet = false) {
  if (man.surrendered) return;
  dropItem(man);
  if (arson === man) arson = null;
  const p = man.p, how = p.posture; minds.drop(man);
  man.surrendered = true; man.state = 'surrender'; man.sub = 'hands'; man.lie = null; man.turnTo = null; man.tries = 0; p.givesUp = true;
  if (how === 'lie') { man.sub = 'prone'; man.lie = strip(p.pos.x - Math.sin(p.yaw), p.pos.z - Math.cos(p.yaw), p.yaw); if (p.actName !== 'Prone') p.play('Prone', { fade: 0.5 }); }          // he lies there already: he stays down, hands on his head
  else if (how === 'kneel') {          // from his knees he goes straight down if there is room for him, otherwise he has to get up first
    const q = lieOnDeck(man, [0]);
    if (p.clips.GetDown && q.cost < 4.5 && Math.abs(wrapPi(q.yaw - p.yaw)) < 0.9) { man.sub = 'down'; man.turnTo = q.yaw; man.lie = strip(p.pos.x, p.pos.z, q.yaw); const v = 0.9 + rnd() * 0.25; man.t = (p.clips.GetDown.duration - 0.95) / v; p.play('GetDown', { once: true, fade: 0.6, speed: v, at: 0.95 }); }
    else { man.sub = 'rise'; man.t = p.play('CowerUp', { once: true, fade: 0.4 }) * 0.9; }
  } else man.t = Math.max(1.6, p.play('HandsUp', { once: true, fade: 0.3 }) + rnd() * 1.4 - 0.4);
  stats.surrendered++;
  if (!quiet) { yell(man, pick(['Dosť! Dosť, vzdávam sa!', 'Nestrieľaj, už idem dole!', 'Dobre, dobre… mám dosť.'])); if (stats.surrendered === 1) radio('VELÍN', 'Jeden si ľahol. Výborne, takto ďalej.'); }
  hud();
}
function setHostageAfire(h) {
  if (!h || h.state !== 'held') return;
  h.state = 'burning'; h.burning = 1; stats.hostagesLost++;
  radio('VELÍN', 'Zapálili rukojemníka! Hasiť, hasiť!', { alarm: true });
  hud();
  failAt = clock + 4.2;
}

/* Hit reactions (models/crowd/HitReacts.glb): Mixamo reactions (small, large, from the side, from behind, a stumble;
   some mirrored) that NVIDIA MotionBricks carries back into the rioters' idle stance (kimodo/flows/hits.json). The one
   played follows where the round came from in his own frame, how hard (a trunk hit, a second hit close after the
   first: the large staggers), and is never the one he just played, so two hits in a row are two different reactions,
   the second cutting the first short at once. Speed and the first frames vary a little every time. */
const HIT_SET = {
  front: { small: ['HitSmallFront', 'HitSmallFrontM', 'HitGeneric', 'HitGenericM', 'HitPunchBody', 'HitPunchBodyM'],
           large: ['HitLargeFront', 'HitLargeFrontM', 'HitStumbleBack', 'HitStumbleBackM', 'HitPunchBody', 'HitPunchBodyM'] },
  back:  { small: ['HitSmallBack', 'HitSmallBackM', 'HitGeneric', 'HitGenericM'], large: ['HitLargeBack', 'HitLargeBackM', 'HitSmallBack', 'HitSmallBackM'] },
  left:  { small: ['HitSmallL', 'HitSideL', 'HitGeneric'], large: ['HitLargeL', 'HitSideL', 'HitSmallL'] },
  right: { small: ['HitSmallR', 'HitSideR', 'HitGenericM'], large: ['HitLargeR', 'HitSideR', 'HitSmallR'] },
};
function hitReaction(man, part, dir) {
  const p = man.p;
  // where the round came from, in his frame (yaw 0 faces +Z, his left is +X): dir is the round's flight
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  const fwd = dir.x * s + dir.z * c, left = dir.x * c - dir.z * s;
  const from = Math.abs(fwd) >= Math.abs(left) * 0.8 ? (fwd < 0 ? 'front' : 'back') : (left > 0 ? 'right' : 'left');
  const again = clock - (man.lastHitAt ?? -9) < 1.2;
  man.lastHitAt = clock;
  const large = again || (part === 'trunk' && rnd() < 0.4) || part === 'head';
  let pool = HIT_SET[from][large ? 'large' : 'small'].filter((n) => p.clips[n] && n !== man.lastHit && n !== man.lastHit2);
  if (!pool.length) pool = Object.values(HIT_SET).flatMap((x) => x.small).filter((n) => p.clips[n] && n !== man.lastHit);
  // a leg gives way under him: he hops on the other one (Mixamo, models/crowd/Wounded.glb); a round in the stomach folds him up
  const own = part === 'leg' ? pick(['WHurtLegIdle', 'WHurtLegIdleM']) : part === 'trunk' && from === 'front' && rnd() < 0.5 ? 'WStomachHit' : null;
  if (own && p.clips[own] && own !== man.lastHit) { man.lastHit2 = man.lastHit; man.lastHit = own; const d = p.play(own, { once: true, fade: 0.16, speed: 1.15, at: part === 'leg' ? 0.4 : 0.05 }); return part === 'leg' ? 1.7 + rnd() * 0.5 : d * 0.9; }
  if (!pool.length) return Math.max(0.7, p.play('Flinch', { once: true, fade: 0.08 }) * 0.9);
  const name = pick(pool);
  man.lastHit2 = man.lastHit; man.lastHit = name;
  const speed = 0.92 + rnd() * 0.2;
  const d = p.play(name, { once: true, fade: again ? 0.05 : 0.08, speed, at: rnd() * 0.05 });
  return Math.max(0.6, d * 0.8);
}
const DECK_MIN_X = -6.1, DECK_MAX_X = 5.4, DECK_MIN_Z = -3.2, DECK_MAX_Z = 5.25;
function keepOnDeck(p) {
  p.pos.x = clamp(p.pos.x, DECK_MIN_X, DECK_MAX_X); p.pos.z = clamp(p.pos.z, DECK_MIN_Z, DECK_MAX_Z);
}
/** The same for a man who falls or lies: his head and his boots stay out of the parapets too, his trunk out of the barrel and the crate. */
function keepBody(p, dt) {
  keepOnDeck(p); let x = 0, z = 0; const m = 0.16; p.root.updateMatrixWorld(true);
  for (const b of [p.bones.head, p.bones.lFoot, p.bones.rFoot, p.bones.hips]) { const q = b.getWorldPosition(_kb); x += clamp(q.x, DECK_MIN_X - m, DECK_MAX_X + m) - q.x; z += clamp(q.z, DECK_MIN_Z - m, DECK_MAX_Z + m) - q.z; if (b === p.bones.lFoot || b === p.bones.rFoot) continue; for (const [u, v, r] of ON_DECK) if (r < 0.5) { const dx = q.x - u, dz = q.z - v, d = Math.hypot(dx, dz) || 1e-3, o = r + 0.2 - d; if (o > 0) { x += dx / d * o; z += dz / d * o; } } }
  const l = Math.hypot(x, z); if (l > 1e-4) { const k = Math.min(l, 1.5 * dt) / l; p.pos.x += x * k; p.pos.z += z * k; }
}
const _kb = V(0, 0, 0);
/** The floor a man takes who lies or is on the way down (null: he does not). */
function floorOf(o) {
  if (o.surrendered && o.lie && /^(place|laying|down)$/.test(o.sub)) return o.lie;      // (still going down: the place he has picked, his bones are not there yet)
  if (o.p.posture === 'lie' && o.state !== 'air' && o.state !== 'ground') { const f = o.p.bones.lFoot.getWorldPosition(V()).lerp(o.p.bones.rFoot.getWorldPosition(_kb), 0.5), h = o.p.bones.head.getWorldPosition(V()), d = V().subVectors(h, f).setY(0).normalize(); return stripOf(f.addScaledVector(d, -0.2), h.addScaledVector(d, 0.2)); }      // (from the soles to the crown, not from joint to joint)
  return o.state === 'scare' || (o.surrendered && o.sub !== 'hands') ? o.lie : null;
}

/* Hit on his knees or lying down. Kneeling men are bowled over (KneelFall…: the same falls as in the corridors) or only jerk; a man on his belly arches and
   kicks, or rolls up on his side round the sore place and then back (the lying part of the falls). → how long it takes */
function hitLow(man, dir, how) {
  const p = man.p, left = dir.x * Math.cos(p.yaw) - dir.z * Math.sin(p.yaw), once = (n, at, speed, fade) => { man.lastHit = n; return (p.play(n, { once: true, fade, speed, at }) * speed - at) / speed; };
  if (how === 'kneel') {
    p.jolt(dir, 1.25, 'kneel'); const over = Math.random() < (man.surrendered ? 0.75 : 0.45), n = left > 0.5 ? 'KneelFallSideM' : left < -0.5 ? 'KneelFallSide' : pick(['KneelFall', 'KneelFallSide', 'KneelFallSideM']);
    return over && p.clips[n] && clearAhead(man) ? once(n, 0.06, 0.95 + rnd() * 0.2, 0.18) : 0.75;
  }
  p.jolt(dir, 1, 'lie'); const roll = [['KneelFallSide', 0.55], ['KneelFallSideM', 0.55], ['StandFall', 1.0]].filter(([n]) => p.clips[n] && n !== man.lastHit);
  if (Math.random() < 0.55 && roll.length) { const [n, at] = pick(roll); return once(n, at, 0.75 + rnd() * 0.2, 0.32); }
  man.lastHit = 'jolt'; return 1.3;
}

/** A rubber round to the head at this range kills: he drops where he is, and with him the operation is over. */
let dead = null;
function killed(man, dir, who) {
  const p = man.p; if (dead) return; dead = { man, who }; minds.drop(man); if (arson === man) arson = null; if (man.item) dropItem(man);
  const back = dir.x * Math.sin(p.yaw) + dir.z * Math.cos(p.yaw) > 0, low = p.bones.hips.getWorldPosition(V()).y - p.pos.y, lying = low < 0.35, n = lying ? 'WProneDeath' : back ? 'WHeadBack' : pick(['WHeadFront', 'WDeathBack']), clip = p.clips[n];
  man.state = 'dead'; man.mission = null; p.hold = null;
  if (clip) {      // from the moment the clip's hips are as low as his are now (standing: just before they start to drop, no staggering about)
    const h = clip.tracks.find((t) => t.name.endsWith('Hips.position')), lim = Math.min(0.95, low / (h?.values[1] || 1)); let at = 0; if (h && !lying) { while (at < h.times.length - 1 && h.values[at * 3 + 1] > lim * h.values[1]) at++; at = Math.max(0, h.times[at] - 0.12); }
    p.play(n, { once: true, fade: 0.16, speed: lying ? 1.2 : 1.35, at });
  }
  setTimeout(() => radio('VELÍN', 'Zastaviť paľbu! Zásah do hlavy… nehýbe sa. Zastaviť paľbu!', { alarm: true }), 900);
  failAt = clock + 5.2;
}

/** A round reached someone. */
function struck(man, part, at, dir) {
  if (dead) return;
  P.hits++;
  sfx.thud?.(at); sfx.impact(at, 'flesh');
  const p = man.p; minds.notice(man);      // the others see it, or hear it
  if (man.role === 'hostage') {
    stats.hostageHit++; hitMark(true);
    if (part === 'head') { stats.head++; killed(man, dir, 'hostage'); return; }
    radio('VELÍN', 'Trafil si rukojemníka! Pozor, kam mieriš!', { alarm: true });
    p.jolt(dir);                      // bound and on his knees: he does not spring to his feet
    return;
  }
  if (man.role === 'rudo') {
    if (man.state === 'teeter') { man.t = Math.min(man.t, 0.3); p.jolt(dir, 1.3, 'kneel'); return; }      // one more: he cannot hold himself any longer
    if (man.state === 'onroof') { stats.afterSurrender++; hitMark(true); p.jolt(dir, 1.1, 'back'); return; }
    if (man.state !== 'edge') return;
    // He fights for his balance, arms flying (Mixamo: a slip on an edge, teetering), for two or three seconds. Then seven times in ten over the edge into the yard, three
    // times backwards onto the roof.
    hitMark(true); man.state = 'teeter'; man.t = 1.9 + Math.random() * 1.7; man.over = Math.random() < 0.7; man.slip = false; man.yaw1 = Math.atan2(RUDO_OUT[0], RUDO_OUT[1]) + (rnd() - 0.5) * 0.3;
    p.jolt(dir, 1.3, 'kneel'); const n = pick(['REdgeSlip', 'RTeeter', 'RTeeterShort'].filter((q) => p.clips[q])); if (n) p.play(n, { once: n === 'REdgeSlip', fade: 0.16, at: n === 'REdgeSlip' ? 0.1 : Math.random() * 1.5 }); else man.t = 0;
    yell(man, pick(['Aaa! Držte ma!', 'Dočerta, padám!', 'Nie, nie, nie!']), 'RUDO'); radio('VELÍN', 'Trafil si toho na rímse! Potáca sa…', { alarm: true });
    return;
  }
  // a rioter
  if (part === 'head') { stats.head++; hitMark(true); killed(man, dir, 'rioter'); return; }
  const how = p.posture;
  if (man.surrendered) {          // his hands are up, he kneels or lies there: it hurts him all the same
    stats.afterSurrender++; hitMark(true);
    if (how === 'stand') { man.sub = 'hurt'; man.lie = null; man.t = hitReaction(man, part, dir); }
    else { man.t = hitLow(man, dir, how); man.turnTo = null; if (/Fall/.test(p.actName)) { man.sub = 'down'; man.lie = strip(p.pos.x - (how === 'lie' ? Math.sin(p.yaw) : 0), p.pos.z - (how === 'lie' ? Math.cos(p.yaw) : 0), p.yaw); } else if (man.sub === 'down') man.t = Math.max(0.1, (p.act.getClip().duration - p.act.time) / p.act.timeScale); }
    if (rnd() < 0.8) yell(man, pick(how === 'stand' ? ['Veď mám ruky hore!', 'Vzdávam sa, počujete?!'] : ['Au! Veď už ležím!', 'Nestrieľajte, ja už nič!', 'Dosť, prosím, dosť!']));
    radio('VELÍN', 'Ten sa už vzdal! Nestrieľaj doňho!', { alarm: true });
    return;
  }
  hitMark();
  man.hits++;
  if (man.item) { if (man.item.lit) stats.throwsStopped++; dropItem(man); }
  if (arson === man) { arson = null; radio('VELÍN', 'Dobrý zásah! Fľašu pustil, rukojemník je v poriadku.'); }
  man.mission = null;
  // every hit gets its own reaction, at once, even in the middle of the last one (see hitReaction)
  minds.drop(man); man.state = 'flinch'; man.lie = null;
  man.t = how === 'stand' ? hitReaction(man, part, dir) : hitLow(man, dir, how);
  if (rnd() < 0.5) yell(man, pick(['Au! Sviňa!', 'Strieľajú! K zemi!', 'Kryte sa!']));
  hud();
}

function updateRudo(man, dt) {
  const p = man.p;
  man.t -= dt;
  if (man.state === 'edge') {
    if (man.calmAt && clock >= man.calmAt) { man.calmAt = 0; p.play('IdleTense', { fade: 0.6 }); }
    if (!minds.facing(man, dt)) p.yaw += clamp(wrapPi(0.25 - p.yaw) * (1 - Math.exp(-2 * dt)), -1.5 * dt, 1.5 * dt);
    if (man.t <= 0) {
      man.t = 5 + rnd() * 6;
      if (rnd() < 0.4) { p.play('Taunt', { once: true }); man.calmAt = clock + 2.6; }
      if (rnd() < 0.3) yell(man, pick(['Skočím! Počujete? Skočím!', 'Nepribližujte sa!', 'Mne amnestiu nedali, čo mám stratiť?']), 'RUDO');
    }
  } else if (man.state === 'teeter') {
    const d = wrapPi(man.yaw1 - p.yaw); p.yaw += clamp(d * (1 - Math.exp(-4 * dt)), -2 * dt, 2 * dt);
    if (p.act && p.actName === 'REdgeSlip' && p.clipT > 0.8 && p.clips.RTeeter) p.play('RTeeter', { fade: 0.35, at: 0.6 });
    p.pos.x = damp(p.pos.x, RUDO_SPOT[0], 6, dt); p.pos.z = damp(p.pos.z, RUDO_SPOT[1] + (man.over ? 0.07 : -0.07) * clamp(2 - man.t, 0, 1), 6, dt);
    if (!man.over && man.t < 1) for (const m of rioters) if (!m.cleared && m.state !== 'dead' && !m.surrendered && m.state !== 'flinch' && Math.abs(m.p.pos.x - RUDO_SPOT[0]) < 0.9 && m.p.pos.z > 2.2) { m.cleared = true; minds.begin(m, 'aside'); m.act.spot = [RUDO_SPOT[0] - 1.9, clamp(m.p.pos.z - 0.6, 1.6, 4.6)]; }      // (who stands where he is going to land gets out of the way)
    if (man.t <= 0) {
      if (!man.over && p.clips.RSlipBack) { man.state = 'backfall'; man.vy = 0; man.t = p.play('RSlipBack', { once: true, fade: 0.22, speed: 1.05 }); yell(man, 'Aaaa!', 'RUDO'); }
      else {
        // Mixamo: he goes over the edge (Falling Into Pool, its own travel off the parapet), then the air (Falling, arms and legs flailing) until the ground
        stats.rudoFell = true; minds.notice(man);
        if (!p.clips.FallStart) { man.state = 'air'; man.vel.set(Math.sin(p.yaw) * 1.6, 1.2, Math.cos(p.yaw) * 1.6); p.play('Flinch', { once: true, fade: 0.05 }); }
        else { man.state = 'fall'; man.t = p.play(rnd() < 0.7 || !p.clips.FallStartSide ? 'FallStart' : 'FallStartSide', { once: true, fade: 0.2 }); man.y0 = p.pos.y; }
        radio('VELÍN', 'Spadol z rímsy! Do kelu… zdravotníkov k bráne, hneď!', { alarm: true });
      }
    }
  } else if (man.state === 'backfall') {          // backwards off the parapet, a metre down onto the roof
    p.pos.x = clamp(p.pos.x, DECK_MIN_X, DECK_MAX_X); if (p.pos.y > DECK_Y && p.pos.z < RUDO_SPOT[1] - 0.3) { man.vy -= 9.81 * dt; p.pos.y += man.vy * dt; if (p.pos.y <= DECK_Y) { p.pos.y = DECK_Y; stats.rudoRoof = true; sfx.thud?.(p.pos); minds.notice(man); for (let i = 0; i < 7; i++) particle('dust', _v.copy(p.pos).add(V((rnd() - 0.5) * 1.2, 0.1, (rnd() - 0.5) * 1.2)), V((rnd() - 0.5) * 1.4, 0.4, (rnd() - 0.5) * 1.4), 0.3, 1.1, { grow: 2.4, alpha: 0.35, drag: 1.5 }); } }
    if (man.t <= 0) { p.pos.y = DECK_Y; stats.rudoRoof = true; man.state = 'onroof'; man.t = 3; p.play('WWrithing', { fade: 0.6 }); radio('VELÍN', 'Spadol dozadu, na strechu! Hýbe sa, žije. Na rímsu už nestrieľaj!'); }
  } else if (man.state === 'onroof') {
    if (man.t <= 0) { man.t = 7 + rnd() * 6; yell(man, pick(['Au… môj chrbát…', 'Kašlem na to, ja končím!', 'Pomôžte mi niekto!']), 'RUDO'); }
  } else if (man.state === 'fall') {
    // the clip carries him: tipping over the edge, then off it; once he has dropped a little (or the clip is out)
    // gravity takes over at the speed the clip was moving, and the air clip fades in
    if (man.y0 - p.pos.y > 0.35 || man.t <= 0) {
      p.rootVel(man.vel); man.vel.y = Math.min(man.vel.y, -0.5);
      // clear of the cornice below the parapet: at least 1.4 m/s out over the street
      const out = man.vel.x * RUDO_OUT[0] + man.vel.z * RUDO_OUT[1];
      if (out < 1.4) { man.vel.x += (1.4 - out) * RUDO_OUT[0]; man.vel.z += (1.4 - out) * RUDO_OUT[1]; }
      man.state = 'air'; p.play(p.clips.FallAir ? 'FallAir' : 'Flinch', { fade: 0.45 });
    }
  } else if (man.state === 'air') {
    man.vel.y -= 9.81 * dt;
    man.vel.x *= Math.exp(-0.3 * dt); man.vel.z *= Math.exp(-0.3 * dt);
    p.pos.addScaledVector(man.vel, dt);
    if (p.pos.y <= 0.02) {
      p.pos.y = 0; man.state = 'ground';
      p.play('Prone', { once: true, fade: 0.12 }); sfx.thud?.(p.pos); if (!dead) { dead = { man, who: 'rudo' }; failAt = clock + 4.5; }
    }
  } else if (man.state === 'stepdown') {
    if (p.walkTo(RUDO_SPOT[0] - 0.2, 4.6, dt, 0.8)) { p.pos.y = DECK_Y; man.state = 'down'; p.play('HandsUp', { once: true }); }
    else p.pos.y = damp(p.pos.y, DECK_Y, 5, dt);
  }
}
function updateHostage(h, dt) {
  if (h.state === 'burning') {
    h.burning -= dt * 0.15;
    if (clock >= (h.writheAt || 0)) { const a = rnd() * 6.283; h.p.jolt(V(Math.sin(a), 0, Math.cos(a)), 2 + rnd() * 0.9); h.writheAt = clock + 0.36 + rnd() * 0.26; }      // on fire he does not kneel still
    burn(_v.copy(h.p.pos).add(V(0, 0.6, 0)), 0.7, 0.35, dt, h.acc ??= {});
  }
}

/* ───────────── What they know about each other (strecha_mind.js), and the bricks they throw at the marksman ───────────── */
const COVERS = [[-5.2, 4.95], [-3.7, 3.55], [-2.9, 5.05], [-1.7, 5.05], [-0.5, 5.05], [0.8, 5.05], [2.0, 5.05], [3.3, 5.05], [5.1, 4.9], [5.15, 3.6], [5.15, 1.2], [5.15, -0.4], [3.0, -2.5], [-3.1, -1.65], [-2.5, -2.2], [5.0, -2.6]];      // behind the parapets toward him, the tarpaulin, the planks, the barrel, the crate
const bricks = [], brickGeo = new THREE.BoxGeometry(0.21, 0.075, 0.11), brickMat = new THREE.MeshStandardMaterial({ color: '#7d3f2c', roughness: 0.95 });
function takeBrick(man) {
  const m = new THREE.Mesh(brickGeo, brickMat); m.castShadow = true; scene.add(m); const b = { m, man, v: null, t: 0 }; bricks.push(b);
  b.go = () => { const to = V(PERCH.x + (rnd() - 0.5) * 7, PERCH.y + (rnd() - 0.6) * 3.4, PERCH.z - 3), d = to.sub(m.position), T = 1.75 + rnd() * 0.3; b.man = null; b.v = V(d.x / T, d.y / T + 0.5 * 9.81 * T, d.z / T); if (!b.told && !takeBrick.told) { takeBrick.told = true; tip('Hádžu po tebe tehly', 2200); } };
  b.fall = () => { b.man = null; b.v = V(0, 0, 0); };
  return b;
}
function updateBricks(dt) {
  for (let i = bricks.length - 1; i >= 0; i--) {
    const b = bricks[i], o = b.m.position; if (b.man) { b.man.p.grip(o); b.m.rotation.set(0.3, b.man.p.yaw, 0.2); continue; }
    if (!b.v) continue; b.t += dt; b.v.y -= 9.81 * dt; const d = _v.copy(b.v), l = d.length() * dt; b.m.rotation.x += dt * 9; b.m.rotation.z += dt * 6;
    ray.set(o, d.normalize()); ray.far = l + 0.05; const hit = l > 0 && b.t > 0.15 ? ray.intersectObjects(shootables, false)[0] : null;
    if (hit || b.t > 6 || (b.t <= 0.15 && o.y < DECK_Y)) { if (hit) { sfx.impact(hit.point, 'stone'); for (let k = 0; k < 7; k++) particle('dust', hit.point, V((rnd() - 0.5) * 2, 0.6 + rnd(), (rnd() - 0.5) * 2), 0.14 + rnd() * 0.15, 0.7, { grow: 2.2, alpha: 0.5, buoy: -1.2, color: '#9a6a54' }); } b.m.removeFromParent(); bricks.splice(i, 1); } else o.addScaledVector(b.v, dt);
  }
}
const ON_ROOF = (x, z, m = 0) => x > DECK_MIN_X - m && x < DECK_MAX_X + m && z > DECK_MIN_Z - m && z < DECK_MAX_Z + m;
const minds = makeMinds({ people, perch: PERCH, heli: () => heli, clock: () => clock, onDeck: ON_ROOF, things: ON_DECK, covers: COVERS, yell, back, surrender: (m) => surrender(m), keep: keepBody, strip, floorOf, toStrip, clearAhead, brick: takeBrick,
  place: (m, steps) => lieOnDeck(m, steps), calm: (m) => { minds.drop(m); if (m.item) { if (m.item.lit) stats.throwsStopped++; dropItem(m); } if (arson === m) { arson = null; radio('VELÍN', 'Zľakol sa a fľašu pustil. Rukojemník je v poriadku.'); } m.mission = null; } });

/* ───────────── Speech: the radio and the shouts across the gap ───────────── */
const subs = $('#subs');
function line(who, text, cls = '', dur = 5200) {
  const el = document.createElement('p'); if (cls) el.className = cls;
  el.innerHTML = `<b>${who}</b>${text}`;
  subs.appendChild(el);
  while (subs.children.length > 3) subs.firstChild.remove();
  setTimeout(() => el.remove(), dur);
}
function radio(who, text, { alarm = false } = {}) { line(who, text, alarm ? 'alarm' : '', alarm ? 6000 : 5200); if (alarm) sfx.ping?.(null); }
let lastYell = 0;
function yell(man, text, who = null) {
  if (clock - lastYell < 2.2) return; lastYell = clock;
  line(who || 'Zo strechy', `„${text}“`, 'yell', 3800);
}
const tipEl = $('#tip');
let tipT = 0;
function tip(text, ms = 2500) { tipEl.textContent = text; tipEl.classList.add('on'); tipT = ms / 1000; }

/* the timeline of the radio */
const SCRIPT = [
  [1.0, 'VELÍN', 'Strelec dva, tu Velín. Na streche nad bránou je osem vzbúrencov, dvaja rukojemníci pri prístrešku vzadu.'],
  [6.5, 'VELÍN', 'Máš gumené projektily. Mier na telo a na nohy, nikdy nie do hlavy. Kto sa vzdá, ten je mimo hry. Ak niekto zomrie, zásah sa končí.'],
  [12.5, 'VELÍN', 'Hádžu oheň na strechu krídla vľavo. Hasiči nastavujú delá, kým pustia vodu, kry strechu ty.'],
  [19, 'VELÍN', 'Ten na rímse vpravo vpredu, nestrieľať! Keď ho trafíš, spadne dolu.'],
  [26, 'HASIČI', 'Voda ide! Berieme krídlo od brány.'],
];
let scriptI = 0;
function script() { while (scriptI < SCRIPT.length && clock >= SCRIPT[scriptI][0]) { const [, w, t] = SCRIPT[scriptI++]; radio(w, t); } }

/* ───────────── The paratroopers' helicopter ───────────── */
const HOVER = V(2.2, DECK_Y + 10.5, -2.0), HELI_LEAD = 6;      // s between the call and its coming into sight range
let flight = null, ropes = null;
function heliInit() { flight = planFlight(HOVER); heli.state = 'none'; heli.callAt = HELI_AT - HELI_LEAD - flight.total; }
let rotorAudio = null, rotorF = null, heliD = 0;
/** level; d: how far it is (far off only the low thump comes through), toward: m/s it comes nearer (the pitch) */
function rotorSound(level, d = 60, toward = 0) {
  try {
    if (!rotorAudio) {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
      const am = ac.createGain(); am.gain.value = 0.5;
      const lfo = ac.createOscillator(); lfo.frequency.value = 17; const lg = ac.createGain(); lg.gain.value = 0.5; lfo.connect(lg).connect(am.gain); rotorF = { f, lfo, src };
      const g = ac.createGain(); g.gain.value = 0;
      src.connect(f).connect(am).connect(g).connect(ac.destination); src.start(); lfo.start();
      rotorAudio = { ac, g };
    }
    const now = rotorAudio.ac.currentTime, k = 1 / (1 - clamp(toward, -60, 60) / 340); rotorAudio.g.gain.setTargetAtTime(level, now, 0.3);
    rotorF.f.frequency.setTargetAtTime(130 + 900 * Math.exp(-d / 90), now, 0.3); rotorF.lfo.frequency.setTargetAtTime(17 * k, now, 0.2); rotorF.src.playbackRate.setTargetAtTime(k, now, 0.2);
  } catch { /* no audio */ }
}
function updateHeli(dt) {
  const st = heli.state;
  const everyoneDown = rioters.every((m) => m.surrendered);
  if (st === 'none') {
    if (everyoneDown && heli.callAt > clock + 12) heli.callAt = clock + 2;
    if (clock >= heli.callAt) { heli.state = 'call'; heli.t = 0; radio('SOKOL-1', 'Strelec, tu SOKOL-1, letíme k vám od Váhu. Sme tam do minúty, drž ich pri zemi.'); }
  } else if (st === 'call') {
    heli.t += dt;
    if (heli.t > HELI_LEAD) { heli.state = 'in'; heli.t = 0; heli.visible = true; heli.rotation.order = 'YXZ'; }
  } else if (st === 'in') {
    heli.t += dt; flight.step(dt, heli);
    if (!heli.seen && flight.left < flight.total - 9) { heli.seen = true; radio('SOKOL-1', 'Vidím strechu. Raz ju obletíme a ideme dolu.'); }
    if (flight.there) { heli.state = 'hover'; heli.t = 0; radio('SOKOL-1', 'Visíme nad strechou, laná von! Strelec, prestaň páliť!'); }
  } else if (st === 'hover') {
    heli.t += dt; flight.step(dt, heli); ropes?.(dt, heli);
    if (heli.t > 1.5 && !heli.ropes) { heli.ropes = true; ropes = makeRopes(scene, DECK_Y); }
    if (heli.t > 5 && !heli.all) {
      heli.all = true;
      rioters.forEach((m, i) => { m.giveUpAt = clock + i * 0.35; });
      const rudo = people.find((m) => m.role === 'rudo');
      if (rudo.state === 'edge') { rudo.p.gaze = null; rudo.state = 'stepdown'; yell(rudo, 'Dobre… dobre, zliezam.', 'RUDO'); }
      radio('SOKOL-1', 'Na zem! Všetci na zem! … Strecha je naša, rukojemníci žijú.');
    }
    if (heli.t > 12) finish(true);
  }
  const main = heli.getObjectByName('MainRotor'), tail = heli.getObjectByName('TailRotor');
  if (heli.visible) { if (main) main.rotation.y += dt * 24; if (tail) tail.rotation.x += dt * 40; }
  const d = heli.visible ? heli.position.distanceTo(camera.position) : 999;
  // its wind on the roof: dust off the boards, the smoke torn apart
  const over = heli.visible ? Math.hypot(heli.position.x, heli.position.z - 1) : 999; wash = heli.visible ? clamp(1 - over / 26, 0, 1) * clamp(1 - (heli.position.y - DECK_Y - 9) / 26, 0, 1) : 0;
  heli.dust = (heli.dust || 0) + dt * 75 * wash * wash; while (heli.dust >= 1) { heli.dust -= 1; const a = rnd() * 6.283, q = 1.5 + rnd() * 6; particle('dust', _v.set(clamp(heli.position.x + Math.cos(a) * q, -6, 5.6), DECK_Y + 0.15, clamp(heli.position.z + Math.sin(a) * q, -5, 5.3)), V(Math.cos(a) * 5, 0.5, Math.sin(a) * 5), 0.8, 1.2, { grow: 3, alpha: 0.24, drag: 1.5 }); }
  if (started) rotorSound(heli.visible ? clamp(26 / (d + 12), 0, 0.5) : 0, d, dt > 0 && heliD ? (heliD - d) / dt : 0); heliD = heli.visible ? d : 0;
}

/* ───────────── HUD ───────────── */
function hud() {
  const alive = people.filter((h) => h.role === 'hostage' && h.state !== 'burning').length;
  $('#oHost').textContent = `${alive} / 2`;
  $('#oThrow').textContent = `${stats.throwsStopped}`;
  $('#oSurr').textContent = `${stats.surrendered} / ${rioters.length || 8}`;
  const li = (o) => document.querySelector(`#objs [data-o="${o}"]`);
  li('hostages').className = alive < 2 ? 'bad' : '';
  li('surr').className = stats.surrendered >= (rioters.length || 8) ? 'ok' : '';
  li('rudo').className = stats.rudoFell ? 'bad' : (heli.all ? 'ok' : '');
  li('throws').className = stats.throwsStopped >= 3 ? 'ok' : '';
  $('#ammoN').innerHTML = `${P.mag} <small>/ ${P.reserve === Infinity ? "∞" : P.reserve}</small>`;
  const st = $('#ammoSt');
  st.textContent = P.reload > 0 ? 'Nabíjam…' : P.cycle > 0 ? 'Záver…' : P.mag === 0 ? (P.reserve ? 'Prázdny · [R]' : 'Bez projektilov') : 'Gumené projektily';
  st.classList.toggle('warn', P.mag === 0 || P.reload > 0);
}
function hudTick() {
  const bars = document.querySelectorAll('#roofbar i');
  let held = 0;
  sections.forEach((s, i) => { bars[i].classList.toggle('lost', s.lost); bars[i].firstChild.style.width = `${Math.round(s.f * 100)}%`; if (!s.lost) held++; });
  $('#oRoof').textContent = `${held} / 4 drží`;
  const left = heli.state === 'none' ? Math.max(0, heli.callAt + HELI_LEAD + flight.total - clock) : heli.state === 'call' ? Math.max(0, HELI_LEAD - heli.t) + flight.total : flight.left;
  $('#heliT').textContent = heli.state === 'hover' ? 'nad strechou' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  hud();
}

/* ───────────── Flow: start, pause, end ───────────── */
let started = false, paused = false, ended = false, clock = 0, failAt = 0;
function finish(win) {
  if (ended || (win && dead)) return; ended = true;
  document.exitPointerLock?.();
  const held = sections.filter((s) => !s.lost).length;
  const hostages = people.filter((h) => h.role === 'hostage' && !/burning|dead/.test(h.state)).length;
  if (win) { try { const p = JSON.parse(localStorage.getItem('leopoldov_progress') || '{}') || {}; p.roof = true; localStorage.setItem('leopoldov_progress', JSON.stringify(p)); } catch { /* private mode */ } }
  $('#endH').innerHTML = win ? (stats.rudoFell ? 'Strecha je naša, <span>ale…</span>' : 'Strecha je <span>naša</span>') : dead ? (dead.who === 'hostage' ? 'Zomrel <span>rukojemník</span>' : 'Zomrel <span>väzeň</span>') : 'Rukojemník <span>horí</span>';
  $('#endTxt').textContent = !win && dead
    ? (dead.who === 'rudo' ? 'Muž na rímse po tvojom zásahu spadol pred bránu a zdravotníci k nemu nestihli prísť včas. Podľa archívu TASR jeden väzeň po páde z horiacej strechy vykrvácal. Na rímsu nestrieľaj, Rudo zlezie sám.' : `Gumený projektil do hlavy z tejto vzdialenosti zabíja. Zásah sa mal skončiť bez mŕtvych: mier na telo a na nohy${dead.who === 'hostage' ? ' a nikdy nie k rukojemníkom' : ''}.`)
    : !win ? 'Výsadkári boli ešte vo vzduchu, keď na streche vzbĺkol človek. Skús to znova: keď ide niekto s fľašou k prístrešku, musíš ho zastaviť skôr, ako dôjde.'
    : stats.rudoFell
      ? 'Výsadkári zaistili strechu a rukojemníkov. Muž z rímsy ležal dole pred bránou a zdravotníci k nemu nestihli prísť včas. Podľa archívu TASR jeden väzeň po páde z horiacej strechy vykrvácal.'
      : `Výsadkári zaistili strechu, rukojemníci žijú. Vzbúrencov spútali a odviedli dole. ${stats.rudoRoof ? 'Rudo spadol z rímsy dozadu na strechu, odniesol si to len narazeným chrbtom.' : 'Rudo zliezol z rímsy sám.'} ${held < 4 ? 'Krídlo Hradu horelo ešte do noci.' : 'Krídlo sa hasičom podarilo udržať.'}`;
  const row = (k, v, cls = '') => `<dt>${k}</dt><dd class="${cls}">${v}</dd>`;
  $('#endStats').innerHTML = [
    row('Rukojemníci', `${hostages} / 2 nažive`, hostages < 2 ? 'bad' : 'ok'),
    row('Muž na rímse', stats.rudoFell ? 'spadol' : stats.rudoRoof ? 'spadol na strechu, žije' : win ? 'zliezol sám' : 'ostal na rímse', stats.rudoFell ? 'bad' : win || stats.rudoRoof ? 'ok' : ''),
    row('Strecha krídla', `${held} / 4 úsekov zachránených`, held >= 3 ? 'ok' : held <= 1 ? 'bad' : ''),
    row('Zastavené hody', `${stats.throwsStopped} (hodili ${stats.thrown})`),
    row('Vzdali sa pod paľbou', `${rioters.filter((m) => m.hits >= m.resolve).length} / ${rioters.length}`),
    row('Zásahy do hlavy', stats.head, stats.head ? 'bad' : 'ok'),
    row('Do vzdaných a rukojemníkov', stats.afterSurrender + stats.hostageHit, stats.afterSurrender + stats.hostageHit ? 'bad' : 'ok'),
    row('Výstrely · zásahy', `${P.shots} · ${P.hits}`),
  ].join('');
  $('#next').hidden = !win; $('#again').className = win ? 'ghost' : 'go'; $('#again').textContent = win ? 'Zopakovať' : 'Skúsiť znova';
  $('#endEye').textContent = win ? '28. marec 1990 · podvečer · Hrad' : '28. marec 1990 · Hrad';
  setTimeout(() => { const e = $('#end'); e.hidden = false; requestAnimationFrame(() => e.classList.add('on')); document.body.classList.remove('playing'); rotorSound(0); }, win ? 1800 : 600);
}
$('#again').addEventListener('click', () => location.reload());
$('#restart').addEventListener('click', () => location.reload());
$('#resume').addEventListener('click', () => { $('#pause').hidden = true; paused = false; canvas.requestPointerLock?.(); });

canvas.addEventListener('mousedown', (e) => {
  if (!started || ended) return;
  if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
  if (e.button === 0) fire();
  if (e.button === 2) P.scoped = true;
});
addEventListener('mouseup', (e) => { if (e.button === 2) P.scoped = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && started && !ended) { paused = true; $('#pause').hidden = false; P.scoped = false; }
});
addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas) lookBy(e); });
function lookBy(e) {
  if (paused) return;
  const k = CFG.sens * lerp(1, (SCOPE_FOV / FOV_HIP) * 1.25, smoothAds());
  P.lagX -= e.movementX * 0.00006; P.lagY += e.movementY * 0.00006;
  P.yaw = clamp(P.yaw - e.movementX * k, PERCH_YAW - 1.15, PERCH_YAW + 0.9);
  P.pitch = clamp(P.pitch - e.movementY * k, -0.75, 0.8);      // (up far enough to follow the helicopter round)
}
// phones (src/touch.js): no mouse to lock, the pause comes from its button
const _tc = V(), _td = V();
window.__touch = { kind: 'strecha', look: (x, y) => lookBy({ movementX: x * 0.0022 / CFG.sens, movementY: y * 0.0022 / CFG.sens }), fire: (d) => { if (d) fire(); },
  aim: (d) => { P.scoped = d && started && !ended && !paused; }, isAim: () => P.scoped, isCrouch: () => P.ducking,
  pause: () => { if (started && !ended) { paused = true; $('#pause').hidden = false; P.scoped = false; } },
  onTarget: () => { camera.getWorldDirection(_td); return rioters.some((m) => { if (m.surrendered) return false; m.p.bones.spine.getWorldPosition(_tc).sub(camera.position); const d = _tc.length(); return _tc.angleTo(_td) < 0.6 / d + 0.004; }); } };
import('./touch.js');
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (!started || ended) return;
  if (e.code === 'KeyQ') P.scoped = !P.scoped;
  if (e.code === 'KeyF') fire();
  if (e.code === 'KeyC') P.ducking = !P.ducking;
  if (e.code === 'KeyR' && P.reload <= 0 && P.mag < MAG && P.reserve > 0) {
    P.reload = 1; P.scoped = false;
    startReload(() => { const n = Math.min(MAG - P.mag, P.reserve); P.mag += n; P.reserve -= n; P.reload = 0; hud(); });
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

$('#start').addEventListener('click', () => {
  started = true; initAudio(); setTension?.(0.6);
  $('#intro').hidden = true; document.body.classList.add('playing');
  canvas.focus(); canvas.requestPointerLock?.();
  hud();
});

/* ───────────── Loop ───────────── */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!window.__freeze) tick(dt, now);      // (__freeze: tests step the game themselves)
  renderScope(camera);
  render(clock);
  requestAnimationFrame(frame);
}
let hudAcc = 0;
function tick(dt, now = performance.now()) {
  if (!loaded) return;
  const live = started && !paused && !(ended && $('#end').classList.contains('on'));
  if (live) {
    clock += dt;
    script();
    updatePlayer(dt);
    director(dt);
    for (const m of people) {
      minds.update(m, dt);
      if (m.role === 'rioter') updateRioter(m, dt);
      else if (m.role === 'rudo') updateRudo(m, dt);
      else updateHostage(m, dt);
    }
    updateItems(dt); updateBricks(dt);
    updateRounds(dt); updateShards(dt);
    updateSections(dt);
    updateTrucks(dt);
    updateHeli(dt);
    if (failAt && clock >= failAt) finish(false);
    hudAcc -= dt; if (hudAcc <= 0) { hudAcc = 0.2; hudTick(); }
    if (hitFlash > 0) { hitFlash -= dt; if (hitFlash <= 0) $('#hitmark').classList.remove('on'); }
    if (tipT > 0) { tipT -= dt; if (tipT <= 0) tipEl.classList.remove('on'); }
  } else if (!started) {                         // the title: a slow look across the gap at the Hrad's roof
    const a = now / 1000 * 0.06;
    P.yaw = PERCH_YAW + Math.sin(a) * 0.18; P.pitch = -0.08;
    updatePlayer(0.016);
    updateSections(dt); updateItems(dt);
  }
  for (const m of people) m.p.update(live || !started ? dt : 0);
  updateParticles(live || !started ? dt : 0);
}

/* ───────────── Load ───────────── */
let loaded = false;
const startBtn = $('#start'), loadTxt = $('#loadTxt');
let got = 0; const need = 6 + 7;
const progress = () => { got++; loadTxt.textContent = `Načítavam… ${Math.round(100 * got / need)} %`; };
loadTxt.textContent = 'Načítavam strechu…';
requestAnimationFrame(frame);
loadWorld(progress)
  .then(() => { heliInit(); return loadPeople(progress); })
  .then(() => {
    // the title shot: the wing already smoking from the morning
    ignite(2, V(secX(2) + 2, roofY(2.5), 2.5), 0.3); sections[2].f = 0.3;
    loaded = true;
    renderer.compile(scene, camera);
    startBtn.disabled = false; startBtn.textContent = 'Začať'; loadTxt.textContent = '';
    $('#fade').classList.add('clear');
    hudTick();
  })
  .catch((e) => { console.error(e); loadTxt.textContent = `Nepodarilo sa načítať (${e.message}). Obnov stránku.`; });

installImprove({ level: 'strecha', canvas, renderer, scene, camera, redraw: () => render(clock), isActive: () => started && !paused,
  getPose: () => ({ x: P.x, yaw: Math.round(P.yaw * 1000) / 1000, pitch: Math.round(P.pitch * 1000) / 1000 }),
  setPose: (p) => { P.x = p.x ?? 0; P.yaw = p.yaw; P.pitch = p.pitch; },
  meta: () => ({ level: { yaw: Math.round(P.yaw * 100) / 100, pitch: Math.round(P.pitch * 100) / 100, t: Math.round(clock) } }) });
window.__strecha = { P, people, sections, stats, camera, scene, heli: () => heli, step: (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) tick(dt); render(clock); }, sim: (sec, dt = 1 / 30) => { for (let t = 0; t < sec; t += dt) tick(dt); render(clock); }, fire, finish, items, rounds, gun, struck, tick, minds, rioters, flight: () => flight, get clock() { return clock; }, set clock(v) { clock = v; } };
