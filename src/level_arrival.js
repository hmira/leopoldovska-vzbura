// Leopoldovská vzbura — level "Príjazd" (/?level=prijazd): 28. 3. 1990, ráno. Six minutes, all through the player's own eyes, without a cut:
//   ride     the VB van between the parked cars, over the causeway to the barrier; the guard at the window wants the pass [E]; the barrier goes
//            up; through the tunnel of the Leopold Gate (1665–69) and in; a tile hits the roof
//   exit     the driver climbs out, then the player [E], then Bajza and Kollár from the side door (arrival_exit.js)
//   report   to the commander → squad: a word with Štefko, Daniš and the dog handler → attack: tiles from the workshop's roof (arrival_roof.js),
//            run behind the vans → mraz: take the shield, bring the hit man in → march: in column behind the shields to the yard of block C
// Nobody carries a firearm. Runs inside the main game (main.js), the real fortress from Blender.
import { kitProp } from './kit.js';
import { THREE, $, scene, camera, renderer, sky, clamp, damp, lerp, smooth, canvasTex, wrapAngle, turnBody } from './core.js';
import { bump } from './steps.js';
import { refreshNav, groundHeightAt, addCollider, camBlockers, bulletTargets, collide, findPath, lineFree } from './world.js';
import { Officer, solveArm } from './officer.js';
import { dress, KITS, makeShield, makeBaton } from './squad_gear.js';
import { sfx, setTension, ENGINE_SPOTS } from './audio.js';
import { tileSmash } from './fx.js';
import { loadDog, DogTeam } from './dog.js';
import { prep, parkZhiguli } from './vehicles.js';
import { farShapes } from './thrift.js';
import { officerDetail } from './lod.js';
import { breakable } from './vehicle_damage.js';
import { easeJumps } from './nosnap.js';
import { GetOut } from './arrival_exit.js';
import { Roof, Yard } from './arrival_roof.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _v = V(0, 0, 0), _v2 = V(0, 0, 0), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const std = (color, roughness = 0.7, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

// The Hlohovec Gate, Hlohovská brána (blender/prison.py): x = 45, tunnel from z 111.5 (outer front) to z 88 (inner portal); the causeway
// over the ditch reaches out to z ≈ 173.5, the outer road beyond it. Inside, the road runs on north to z 36.
const GX = 45;
// the drive: (time s, z, speed m/s) — Hermite between keys. The clock of the drive stands while the guard at the barrier (GATE_T) has his say.
const KEYS = [[0, 228, 4.6], [10, 184, 4.4], [15.5, 163, 3.6], [27, 128.6, 0], [33.5, 121, 2.3], [39.5, 109.5, 1.5], [50, 88, 2.5], [61, 68, 0]];
const GATE_T = 27, RIDE = 61, BAR_Z = 123.4;
const STOP = V(GX + 1.2, 0, 68);
const SQUAD = [                       // the section waiting inside the gate (x, z, kit, facing the van)
  { name: 'Štefko', kit: 'shield', x: GX - 3.2, z: 59.5 },
  { name: 'Mráz', kit: 'shield2', x: GX + 2.5, z: 56.0 },
  { name: 'Kollár', kit: 'gas', x: GX + 3.4, z: 63.6, rides: true },
  { name: 'Daniš', kit: 'flak', x: GX + 3.9, z: 59.4 },
  { name: 'Hudák', kit: 'vestman', x: GX - 2.0, z: 57.6, rest: 'back' },
];
const PATROL = [{ x: GX - 2.65, z: 124, yaw: 0.05 }, { x: GX + 4.8, z: 52, yaw: -0.75 }];
const BEAT = [{ x: GX + 7.0, z: 71, wait: 7, yaw: -1.9 }, { x: GX + 7.0, z: 64.5, wait: 9, yaw: -1.2 }];      // the dog handler's
const UP = V(0, 1, 0), _look = V(0, 0, 0), _qh = new THREE.Quaternion();
const CMD = { name: 'Veliteľ čaty', kit: 'tunic', rest: 'back', x: GX + 0.6, z: 58.2 };

const CSS = `
body.cine .hud > :not(#radio):not(#tip), body.cine #crosshair, body.cine #marker, body.cine .compass { opacity: 0 !important; transition: opacity .6s; }
body.cine #game { cursor: none; }
body.arrival #weaponPanel, body.arrival #reticle, body.arrival .squad, body.arrival .hint, body.arrival #marker, body.arrival .corner.tr, body.arrival .obj:not(:has(.active)), body.arrival .obj li:not(.active) { display: none !important; }
body.arrival #radio { left: 50%; top: auto; bottom: calc(34px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); width: min(620px, 74vw); max-width: none; justify-items: center; pointer-events: none; }
body.arrival #radio li { background: none; border: 0; padding: 0; text-align: center; font-size: 15px; line-height: 1.4; color: #f3efe4; text-shadow: 0 1px 2px #000, 0 0 6px #000, 0 0 12px rgba(0,0,0,.7); } body.arrival #radio li:not(:last-child) { display: none; } body.arrival #radio li b { font-size: 11px; }
body.arrival.touch #radio { bottom: 128px; width: 46vw; } body.arrival.touch #radio li { font-size: 13px; } body.arrival.bigsubs #radio li { font-size: 19px; }
#goal { position: fixed; left: 0; top: 0; z-index: 4; font: 700 11px var(--display, system-ui); letter-spacing: .1em; text-transform: uppercase; color: #f0b232; text-shadow: 0 1px 3px #000; text-align: center; pointer-events: none; opacity: 0; transition: opacity .5s; } #goal.on { opacity: .95; } #goal i { display: block; font: 500 10px var(--mono, monospace); color: #ebe6da; letter-spacing: 0; text-transform: none; }
#rideBars::before, #rideBars::after { content: ""; position: fixed; left: 0; right: 0; height: 7vh; background: #000; z-index: 5; transition: transform .9s ease; pointer-events: none; }
#rideBars::before { top: 0; transform: translateY(-100%); } #rideBars::after { bottom: 0; transform: translateY(100%); }
body.cine #rideBars::before, body.cine #rideBars::after { transform: none; }
#rideCap { position: fixed; left: 50%; top: calc(7vh + 18px); transform: translateX(-50%); z-index: 6; font: 600 12px var(--display, system-ui); letter-spacing: .24em; text-transform: uppercase; color: #ebe6da; opacity: 0; transition: opacity 1s; pointer-events: none; text-align: center; }
#rideCap b { display: block; font: 800 26px var(--display, system-ui); letter-spacing: .12em; color: #f0b232; }
#rideCap.on { opacity: 1; }
#exitHint { position: fixed; left: 50%; bottom: calc(16vh + 24px); transform: translateX(-50%); z-index: 6; font: 500 12px var(--mono, monospace); padding: 6px 12px; background: rgba(13,17,20,.7); border: 1px solid rgba(235,230,218,.16); color: #ebe6da; opacity: 0; transition: opacity .4s; pointer-events: none; }
#exitHint.on { opacity: 1; }
#banner .next-btn { display: inline-block; margin: 12px 6px 0; padding: 8px 14px; border: 1px solid #f0b232; background: rgba(240, 178, 50, .18); color: #fff6dc; font: 600 12px var(--display, system-ui); letter-spacing: .12em; text-transform: uppercase; text-decoration: none; pointer-events: auto; }
`;

const OBJ = [['ride', 'Príjazd do Leopoldova'], ['out', 'Vystúp z dodávky <em>[E]</em>'], ['report', 'Hlás sa u veliteľa čaty'], ['squad', 'Obíď čatu: Štefko, Hudák, Daniš, psovod'], ['attack', 'Kry sa za dodávky'], ['mraz', 'Prines Mráza do krytu'], ['march', 'Za štítmi na dvor bloku C']];
export function prepareArrivalPage() {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  document.body.classList.add('level');
  document.title = 'Leopoldovská vzbura · Príjazd';
  const sub = $('.op .sub'); if (sub) sub.textContent = 'Hlohovská brána · 28. 3. · 06:40';
  const oh = $('.obj h2'); if (oh) oh.textContent = 'Príjazd';
  const ol = $('.obj ol');
  if (ol) ol.innerHTML = OBJ.map(([k, t]) => `<li data-obj="${k}">${t}</li>`).join('');
  document.body.classList.add('arrival');
  const st = $('.stats'); if (st) st.style.display = 'none';
  const eb = $('.eyebrow'); if (eb) eb.textContent = 'Leopoldov · Kapitola 1 · Príjazd';
  const tg = $('.tag'); if (tg) tg.textContent = 'Príjazd · Hlohovská brána';
  const bt = $('#briefText');
  if (bt) bt.textContent = '28. marca 1990, ráno. Dodávka Verejnej bezpečnosti s tvojou čatou ÚRN prichádza od Hlohovca k väznici. Strelné zbrane vám nedali, len obušky a štíty. Sedíš vpredu vedľa vodiča. Za Hlohovskou bránou čaká zvyšok čaty a veliteľ.';
  const ks = $('.keys');
  if (ks) ks.innerHTML = `<dt>Myš</dt><dd>Rozhliadanie</dd><dt><kbd>E</kbd></dt><dd>Preukaz, vystúpiť, prihovoriť sa, zdvihnúť</dd><dt>Pravé tlačidlo</dt><dd>Štít hore (keď ho máš)</dd><dt><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd></dt><dd>Chôdza · <kbd>Shift</kbd> beh</dd><dt><kbd>Esc</kbd></dt><dd>Pauza</dd>`;
  const cmds = $('.cmds'); if (cmds) cmds.innerHTML = '<kbd>E</kbd> prihovor sa / vezmi';
  const bars = document.createElement('div'); bars.id = 'rideBars'; document.body.append(bars);
  const cap = document.createElement('div'); cap.id = 'rideCap'; cap.innerHTML = '<b>Leopoldov</b>28. marec 1990 · 6:40'; document.body.append(cap);
  const ex = document.createElement('div'); ex.id = 'exitHint'; document.body.append(ex);
  const goal = document.createElement('div'); goal.id = 'goal'; document.body.append(goal);
  const nl = $('#nextLevel'); if (nl) { nl.href = './'; nl.textContent = 'Ďalšia kapitola: Dvor →'; }
  const bn = $('#banner');
  if (bn) bn.innerHTML = '<b>Čata je na mieste</b><span id="arrStats">Ďalej: výcvik na dvore, kým sa vyjednáva</span><a class="next-btn" href="./">Pokračovať: Dvor →</a><a class="next-btn alt" href="level-prolog.html">Zopakovať prológ</a>';
}

/* ───────────── The van: a VB cab-over panel van (ochre and white, blue pinstripe, "VB" on the doors), modelled in Blender
   (blender/vehicles_van.py → models/vehicles/van.glb + van.json), the cab fully furnished inside: the player rides in it.
   Local frame: +z forward, +x left (the driver's side), y up, origin on the ground under the middle. ───────────── */
const gltfLoader = new GLTFLoader();
let vanAsset = null;
const loadVanAsset = () => (vanAsset ??= Promise.all([
  gltfLoader.loadAsync('models/vehicles/van.glb').then((g) => g.scene),
  fetch('models/vehicles/van.json').then((r) => r.json()),
]));
// fallback placement until van.json is in (same numbers as the Blender script writes)
const VM = {
  size: [2.02, 2.76, 5.1], eye: [-0.48, 1.855, 1.42], driverHip: [0.47, 1.25, 1.40], wheelR: 0.36,
  steer: { center: [0.47, 1.52, 1.80], axis: [0, 0.766, -0.643], rim: 0.205 },
  collider: { cab: [0.975, 1.25, 0.76, 1.74], box: [1.01, 1.38, 1.79, -0.81] },
  gauges: { center: [0.47, 1.36, 2.07], normal: [0, 0.469, -0.883], w: 0.4, h: 0.105, y: [0.375, 0.565] },
};
const VA = (a) => V(a[0], a[1], a[2]);
const glassMat = new THREE.MeshStandardMaterial({ color: '#c3cfd2', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 });
const gaugeTex = canvasTex(512, 128, (x, w, h) => {
  x.fillStyle = '#0d0e0f'; x.fillRect(0, 0, w, h);
  const dial = (cx, r, from, to, n, big, labels, unit) => {
    x.fillStyle = '#16181a'; x.beginPath(); x.arc(cx, 64, r, 0, 7); x.fill();
    for (let i = 0; i <= n; i++) {
      const a = from + (to - from) * i / n, major = i % big === 0;
      x.strokeStyle = '#e8e4d6'; x.lineWidth = major ? 3 : 1.4;
      x.beginPath(); x.moveTo(cx + Math.cos(a) * (r - (major ? 13 : 8)), 64 + Math.sin(a) * (r - (major ? 13 : 8))); x.lineTo(cx + Math.cos(a) * (r - 3), 64 + Math.sin(a) * (r - 3)); x.stroke();
      if (major && labels) { x.fillStyle = '#e8e4d6'; x.font = 'bold 11px sans-serif'; x.textAlign = 'center'; x.fillText(labels[i / big], cx + Math.cos(a) * (r - 22), 68 + Math.sin(a) * (r - 22)); }
    }
    x.fillStyle = '#bdb8aa'; x.font = '9px sans-serif'; x.textAlign = 'center'; x.fillText(unit, cx, 92);
  };
  // left: speedometer 0–120 km/h with the odometer, right: fuel and coolant temperature
  dial(134, 52, Math.PI * 0.75, Math.PI * 2.25, 24, 4, ['0', '20', '40', '60', '80', '100', '120'], 'km/h');
  x.fillStyle = '#000'; x.fillRect(112, 98, 44, 12); x.fillStyle = '#ddd'; x.font = '10px monospace'; x.textAlign = 'left'; x.fillText('48317', 115, 108);
  dial(378, 52, Math.PI * 0.8, Math.PI * 1.2, 4, 4, null, '');
  dial(378, 52, Math.PI * 1.8, Math.PI * 2.2, 4, 4, null, '');
  x.fillStyle = '#e8e4d6'; x.font = 'bold 10px sans-serif'; x.textAlign = 'center'; x.fillText('PALIVO', 352, 96); x.fillText('°C', 402, 96);
  x.fillStyle = '#c33'; x.fillRect(334, 60, 6, 6);
  x.fillStyle = '#2b6'; x.fillRect(240, 18, 10, 6); x.fillStyle = '#d42'; x.fillRect(262, 18, 10, 6); x.fillStyle = '#36c'; x.fillRect(251, 104, 10, 6);
});
const GW = 0.40;                    // the dial face: 0.40 × 0.10 m, 1280 px/m (the bezels in the model sit at ±0.095)
const needleMat = new THREE.MeshStandardMaterial({ color: '#ff6a2a', emissive: new THREE.Color('#ff5a20'), emissiveIntensity: 0.8, roughness: 0.4 });
function fillVan(van, src, meta, live) {
  const g = src.clone(true);
  const junk = []; g.traverse((o) => { if (/^(gr|sun|cam)(\.\d+)?$/.test(o.name)) junk.push(o); });
  for (const o of junk) o.removeFromParent();
  const meshes = prep(g, true, 0);
  // the body panels stop the third-person camera (it pulls in to the player instead of looking through the van) and bullets
  van.userData.solids = meshes.filter((m) => !/glass/i.test(m.name) && m.layers.test(camRay0.layers));
  const node = (n) => g.getObjectByName(n);
  g.traverse((m) => { if (m.isMesh && /glass/i.test(m.name)) { m.material = glassMat; m.renderOrder = 3; m.castShadow = false; } });
  van.add(g); van.userData.body = g; farShapes(g, 'van');
  van.userData.wheels = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].map(node).filter(Boolean);
  van.userData.steer = node('steer');
  van.userData.steerAxis = VA(meta.steer.axis).normalize();
  const beacon = node('beacon');
  if (beacon?.isMesh) {
    beacon.material = beacon.material.clone();
    Object.assign(beacon.material, { emissive: new THREE.Color('#2a5cff'), emissiveIntensity: 0.15, transparent: true, opacity: 0.92 });
    beacon.material.color.set('#3f6fe0');
    van.userData.beacon = beacon;
  }
  const lamps = node('lamps');
  if (lamps?.isMesh && live) {
    lamps.material = lamps.material.clone();
    Object.assign(lamps.material, { emissive: new THREE.Color('#ffe2a8'), emissiveIntensity: 1.4 });
  }
  // the doors (blender/van_doors.py): a group on the hinge each, turned by van.userData.open(name, 0…1)
  van.userData.doors = Object.fromEntries([['fl', 1, 1.42], ['fr', -1, 1.42], ['side', -1, 2.9]].map(([k, s, max]) => {
    const d = node('door_' + k), gl = node(`door_${k}_glass`); if (d && gl) d.attach(gl); return [k, { d, gl, s, max, k: 0 }];
  }).filter(([, x]) => x.d));
  van.userData.open = (k, v) => { const x = van.userData.doors[k]; if (x) { x.k = v; x.d.rotation.y = -x.s * x.max * v; } };
  if (live) {          // the instruments: a dial face and the speedometer needle, where the cluster sits in the binnacle
    const gm = meta.gauges, c = VA(gm.center), n = VA(gm.normal).normalize();
    const panel = new THREE.Group(); panel.position.copy(c); panel.lookAt(c.clone().add(n)); van.add(panel);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(GW, GW / 4), new THREE.MeshStandardMaterial({ map: gaugeTex, roughness: 0.35, emissive: new THREE.Color('#fff2d8'), emissiveMap: gaugeTex, emissiveIntensity: 0.22 }));
    panel.add(face);
    const nd = new THREE.Group(); nd.position.set(-GW / 2 + GW * 134 / 512, 0, 0.002); panel.add(nd);   // the speedometer: left dial (driver's view)
    const nm = new THREE.Mesh(new THREE.BoxGeometry(0.0025, 0.038, 0.0015), needleMat); nm.position.y = 0.016; nd.add(nm);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.004, 12), std('#111', 0.5)); hub.rotation.x = Math.PI / 2; nd.add(hub);
    van.userData.needle = nd;
    addMirrors(van, meta);
  }
}
/* Mirrors: the baked atlas can only hold a mirror's colour, and a polished metal surface with the blurred sky cube in it
   read as TV static.  Each glass gets a live picture instead: a small camera on the glass looking back renders into its
   own target (one mirror per frame, round-robin), shown flipped left-right on a plane just in front of the baked glass.
   Positions from blender/vehicles_van.py (mir_glass, mglass), converted to the glTF frame (x left, y up, z forward). */
const MIRRORS = [
  { c: [0, 2.03, 2.186 - 0.0035], w: 0.225, h: 0.058, fov: 18, px: [256, 66] },        // inside, over the windscreen
  { c: [1.18, 1.73, 2.228 - 0.0035], w: 0.13, h: 0.225, fov: 30, px: [96, 166] },     // driver's side, out on its arm
  { c: [-1.18, 1.73, 2.228 - 0.0035], w: 0.13, h: 0.225, fov: 30, px: [96, 166] },    // passenger's side
];   // (van.json's "mirrors" has the current places and sizes; these are the fallback)
// the van's solid box for walking into it: one box round cab and body (van.json size: width, height, length; nose at +z)
const vanBox = (meta) => {
  const s = meta.size || VM.size, c = meta.collider || VM.collider;
  return { h: V(s[0] / 2, s[1] / 2, s[2] / 2), zc: c ? (c.cab[3] + c.cab[2] + c.box[3] - c.box[2]) / 2 : 0 };   // middle between nose and tail
};
function solidVan(van, yaw) {
  const b = vanBox(van.userData.meta);
  const c = V(0, 0, b.zc).applyAxisAngle(V(0, 1, 0), yaw).add(van.position); c.y = van.position.y + b.h.y;
  addCollider(c, b.h, yaw, null);
}
const _sky = new THREE.Vector3();
function addMirrors(van, meta) {
  const from = meta.mirrors ? meta.mirrors.map((m, i) => ({ c: m.c, w: m.w, h: m.h, fov: MIRRORS[i].fov, px: MIRRORS[i].px })) : MIRRORS;
  const list = from.map((m) => {
    const rt = new THREE.WebGLRenderTarget(m.px[0], m.px[1], { type: THREE.HalfFloatType, samples: 0 });
    const tex = rt.texture; tex.wrapS = THREE.RepeatWrapping; tex.repeat.x = -1; tex.offset.x = 1;      // a mirror swaps left and right
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(m.w, m.h), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.82, 0.84, 0.86), toneMapped: true }));
    glass.position.set(m.c[0], m.c[1], m.c[2]); glass.rotation.y = Math.PI; glass.castShadow = glass.receiveShadow = false;   // faces back (-z)
    const door = m.c[0] ? van.userData.doors?.[m.c[0] > 0 ? 'fl' : 'fr']?.d : null; van.add(glass); if (door) { van.updateMatrixWorld(true); door.attach(glass); }      // (it swings out with its door)
    const cam = new THREE.PerspectiveCamera(m.fov, m.w / m.h, 0.06, 330);   // past the sky sphere (r 300)
    cam.position.set(m.c[0], m.c[1], m.c[2] - 0.004);
    // a camera looks down its −z, which is the van's back already; the door mirrors are set a little outward (the van's side
    // a sliver at the inner edge, the road behind in the rest), the inside one a touch down onto the partition window
    cam.rotation.set(m.c[0] ? 0 : -0.04, m.c[0] > 0 ? -0.15 : m.c[0] < 0 ? 0.15 : 0, 0, 'YXZ'); van.add(cam);
    return { rt, glass, cam };
  });
  let k = 0, turn = 0; const view = new THREE.Frustum(), pv = new THREE.Matrix4();
  // each glass in the picture is redrawn 20 times a second (as it always was); the ones out of the picture are not
  van.userData.updateMirrors = () => {
    if (!van.visible) return;
    camera.updateMatrixWorld(); van.updateMatrixWorld(true); view.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const seen = list.filter((q) => view.intersectsObject(q.glass)); if (!seen.length || turn++ % 3 >= seen.length) return;
    const m = seen[k++ % seen.length];
    m.cam.updateMatrixWorld(true);
    const prevRT = renderer.getRenderTarget(), prevShadow = renderer.shadowMap.autoUpdate;
    // the sky dome rides on the main camera: centre it on the mirror's camera too, or the mirror shows black above the horizon
    const prevSky = _sky.copy(sky.position); m.cam.getWorldPosition(sky.position);
    renderer.shadowMap.autoUpdate = false; m.glass.visible = false;
    renderer.setRenderTarget(m.rt); renderer.render(scene, m.cam);
    renderer.setRenderTarget(prevRT); renderer.shadowMap.autoUpdate = prevShadow; m.glass.visible = true; sky.position.copy(prevSky);
  };
}
const camRay0 = new THREE.Raycaster();
// a parked van: its meshes block the follow camera and bullets (the moving van joins once it has stopped)
// The camera also gets two closed boxes (cab, body) of its own: the real meshes have holes where the glass is (glass stays
// out of the blockers so shots go through it), and the follow camera slipped through a door window into the cab.
const camProxyMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
export function makeSolid(van) {
  van.userData.ready.then((meta) => {
    if (!van.userData.damage) { van.userData.damage = breakable(van.userData.body, 'van'); van.userData.body.traverse((m) => { if (m.userData.kind && m.userData.kind !== 'body') bulletTargets.push(m); }); }
    for (const m of van.userData.solids || []) { if (!camBlockers.includes(m)) camBlockers.push(m); if (!bulletTargets.includes(m)) bulletTargets.push(m); }
    if (van.userData.camProxies) return;
    const c = (meta || van.userData.meta).collider || VM.collider;
    van.userData.camProxies = [c.cab, c.box].map(([hw, hz, hl, cz]) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 0.04, hz * 2 - 0.3, hl * 2 + 0.04), camProxyMat);
      b.position.set(0, hz + 0.15, cz); b.visible = false; b.name = 'van_camProxy';   // from the sills up (the camera may look under the van)
      van.add(b); b.updateMatrixWorld(true); camBlockers.push(b);
      return b;
    });
  });
}
export function buildVan(live = true) {
  const van = new THREE.Group(); van.name = 'VB_van';
  van.userData = { wheels: [], beacon: { material: new THREE.MeshStandardMaterial() }, meta: VM };
  van.userData.ready = loadVanAsset().then(([src, meta]) => { van.userData.meta = meta; fillVan(van, src, meta, live); return meta; });
  return van;
}
const EYE = VA(VM.eye);            // the passenger's eyes (right-hand seat), van frame — updated from van.json
const DRIVER = VA(VM.driverHip);   // the driver's hip point, van frame

function rotWorld(bone, axis, angle) {
  bone.parent.updateWorldMatrix(true, false);
  bone.parent.getWorldQuaternion(_q2);
  _v2.copy(axis).applyQuaternion(_q2.invert()).normalize();
  _q.setFromAxisAngle(_v2, angle);
  bone.quaternion.premultiply(_q);
  bone.updateMatrixWorld(true);
}
/* Hermite through the keys → z and speed at time t */
function drive(t) {
  t = clamp(t, 0, RIDE);
  let i = 0; while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
  const [t0, z0, v0] = KEYS[i], [t1, z1, v1] = KEYS[i + 1], T = t1 - t0, u = clamp((t - t0) / T, 0, 1);
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
  const z = h00 * z0 + h10 * T * -v0 + h01 * z1 + h11 * T * -v1;
  const d00 = 6 * u ** 2 - 6 * u, d10 = 3 * u ** 2 - 4 * u + 1, d01 = -6 * u ** 2 + 6 * u, d11 = 3 * u ** 2 - 2 * u;
  const dz = (d00 * z0 + d10 * T * -v0 + d01 * z1 + d11 * T * -v1) / T;
  // between the parked cars, over the causeway on its right half, past the patrol car at the barrier, through the middle of the tunnel, right on the inner road
  const at = [[230, -0.75], [182, -0.75], [170, 0.7], [140, 0.5], [131, 0.25], [120, 0.25], [111, 0.15], [86, 0.15], [72, STOP.x - GX], [0, STOP.x - GX]]; let k = 0; while (k < at.length - 2 && z < at[k + 1][0]) k++;
  const x = GX + lerp(at[k][1], at[k + 1][1], smooth(clamp((at[k][0] - z) / (at[k][0] - at[k + 1][0]), 0, 1)));
  return { x, z, speed: -dz };
}

export function setupArrival(g) {
  const { state, player, partner, ai, radio, mouse } = g;
  // a spoken line: the recording if there is one (radio, in the cab, or a person standing there), the subtitle as it starts
  const HOW = { 'VELÍN': 'radio', HUDEC: 'cab', BAJZA: 'cab' };
  const speak = (who, txt, { how = HOW[who] || 'room', pos = null, then = null } = {}) => {
    if (!g.voice || window.__vzburaMute) { radio(who, txt); then?.(Math.min(6.5, 1.4 + txt.length * 0.055)); return; }
    g.voice.say(who, txt, { level: 'arrival', how, pos, onStart: (d) => { radio(who, txt, { click: how === 'radio', dur: d }); then?.(d); } });
  };
  const L = { phase: 'ride', t: 0, cine: true, noCrowd: true, lookYaw: 0, lookPitch: -0.04, extras: [], done: new Set(), ready: Promise.resolve() };
  const van = buildVan(true); scene.add(van);
  const parked = buildVan(false); scene.add(parked);                             // the section's van, here before us
  const dashCap = kitProp('cap', { crown: '#5b5f4c', band: '#4c5040' }, { dirt: 0.3 }); dashCap.position.set(-0.25, 1.411, 2.2); dashCap.rotation.set(-0.14, 0.45 + Math.PI, 0, 'YXZ'); van.add(dashCap);          // his service cap on the dash
  L.ready = van.userData.ready.then((m) => { EYE.copy(VA(m.eye)); DRIVER.copy(VA(m.driverHip)); return parked.userData.ready; }).catch((e) => console.error('van', e));
  parked.position.set(GX - 3.6, groundHeightAt(GX - 3.6, 70, 0), 70.5); parked.rotation.y = Math.PI + 0.12;
  parked.updateMatrixWorld(true);
  solidVan(parked, parked.rotation.y);
  makeSolid(parked);
  // two patrol cars: one on the causeway before the gate, close to the left parapet with its nose to us, one inside behind the section, across the road
  for (const c of PATROL) parkZhiguli(c.x, c.z, c.yaw, { y: groundHeightAt(c.x, c.z, 0.5) }).catch((e) => console.warn('zhiguli', e));
  const vanBody = { pos: V(GX + 1, 0, KEYS[0][1]), yaw: Math.PI, dist: 0, prevZ: KEYS[0][1], bounce: 0, bv: 0 };

  // people: the driver in his seat, the section and the commander inside the gate, a guard at the gate
  const mk = (q, yaw, variant = 'partner') => { const o = new Officer({ name: q.name, variant, pos: V(q.x ?? 0, 0, q.z ?? 0), yaw }); dress(o, KITS[q.kit]); o.setShadow(true); return o; };
  const driver = mk({ name: 'Hudec', kit: 'driver' }, Math.PI, 'lead'); driver.rifle.visible = false;
  const face = (x, z) => Math.atan2(STOP.x - x, STOP.z + 1.5 - z);
  for (const q of SQUAD) { const o = mk(q, face(q.x, q.z)); o.pos.y = groundHeightAt(q.x, q.z, 0); L.extras.push({ o, q }); }
  // the dog handler with his German shepherd walks his beat to the right of where the van stops (src/dog.js)
  loadDog().then(() => { L.team = new DogTeam({ name: 'Psovod Rusnák', route: BEAT }); L.debug.team = L.team; }).catch((e) => console.warn('dog', e));
  for (const e of L.extras) { if (e.q.rest || ['gas', 'flak'].includes(e.q.kit)) { e.o.carry = 'empty'; e.o.rest = e.q.rest ?? null; } e.dest = null; }
  const cmd = mk(CMD, face(CMD.x, CMD.z), 'lead'); cmd.pos.y = groundHeightAt(CMD.x, CMD.z, 0); cmd.rifle.visible = false; cmd.carry = 'empty'; cmd.rest = CMD.rest; L.extras.push({ o: cmd, q: CMD, cmd: true });
  const guard = mk({ name: 'Stráž', kit: 'coat', x: 47.1, z: 125.2 }, 0, 'lead'); guard.carry = 'empty'; guard.pos.y = groundHeightAt(guard.pos.x, guard.pos.z, 0); const byGuard = { o: guard, q: { name: 'Stráž' }, guard: true, dest: { x: 47.1, z: 125.2, face: 0 } }; L.extras.push(byGuard);
  const bm = mk({ name: 'Závorár', kit: 'field', x: 47.35, z: 122.3 }, 0); bm.carry = 'empty'; bm.rest = 'back'; const barMan = { o: bm, q: { name: 'Závorár' }, dest: { x: 47.35, z: 122.3, face: 0 } }; L.extras.push(barMan);
  const everyone = [driver, ...L.extras.map((e) => e.o)];

  // player and partner ride along, seated and standing in the van
  player.rifle.visible = partner.rifle.visible = false;          // (the rifles hung in the air behind the seats)
  state.freezeCam = true;
  document.body.classList.add('cine');
  const sq2 = $('#sq2 b'); if (sq2) sq2.textContent = 'SOKOL-2 · Bajza';

  /* ───────────── The people of the story and what they say ───────────── */
  const byName = (n) => L.extras.find((e) => e.q.name === n), man = (n) => byName(n).o;
  const VOICE = { 'HUDÁK': man('Hudák'), 'STRÁŽ': guard, 'VELITEĽ': cmd, 'ŠTEFKO': man('Štefko'), 'MRÁZ': man('Mráz'), 'DANIŠ': man('Daniš'), HUDEC: driver, BAJZA: partner };
  const RIDE_TALK = [
    ['VELÍN', 'Sokol, tu Velín. Kde ste? Ostatné posádky už stoja.'],
    ['HUDEC', 'Velín, Sokol. Sme pred Hlohovskou bránou, o dve minúty sme na mieste.'],
    ['VELÍN', 'Rozumiem. Za bránou zastavte pri čate. A pozor na strechy, zhadzujú z nich škridle.'],
    ['BAJZA', 'Pozri na tie autá. Pol okresu tu stojí a nikto nevie, čo ďalej.'],
    ['HUDEC', 'Za múrom je ich vyše dvetisíc. A my sme štyria v jednej dodávke.'],
  ];
  const GATE_TALK = [
    ['STRÁŽ', 'Stáť! Kto ste a kam idete?'],
    ['HUDEC', 'Posádka Sokol z Hlohovca. Veliteľ čaty nás čaká.'],
    ['STRÁŽ', 'To dnes hovorí každý. Vy vpredu, preukaz.'],
  ];
  const PASS_TALK = [
    ['STRÁŽ', 'Kňazovič. Dobre. V noci nám odtiaľto odviezli dvoch chlapcov do nemocnice.'],
    ['SOKOL-1', 'Čo sa im stalo?'],
    ['STRÁŽ', 'Škridla. Zo striech vidia na celú cestu. Prilby na hlavu a pri budovách nestojte.'],
  ];
  const TUNNEL_TALK = [
    ['STRÁŽ', 'Choďte, choďte! Nestojte v bráne!'],
    ['HUDEC', 'Tak a sme v tom. Bez flinty, s obuškom. Ako na futbal.'],
    ['BAJZA', 'Na futbale ti nikto nepríde s nabrúsenou lyžicou.'],
    ['HUDEC', 'Imro, ty si tam slúžil. Je pravda, čo sa hovorí? Že tam jedného ubili vlastní?'],
    ['BAJZA', 'Neviem. Ale dnu neveríš nikomu. Ani nám.'],
  ];
  const TILE_TALK = [['HUDEC', 'Počuli ste to? Už nás vítajú.']];
  const OUT_TALK = [['HUDEC', 'Sme tu. Vystupovať. A držte sa spolu.']];
  const REPORT_TALK = [
    ['SOKOL-1', 'Kňazovič a Bajza, posádka Sokol. Hlásime príchod.'],
    ['VELITEĽ', 'Termín vypršal, ale hore ešte rokujú. Rozkaz na zásah zatiaľ nemáme.'],
    ['VELITEĽ', 'Kým čakáme, obíďte čatu. Sú tu od polnoci a potrebujú vidieť niekoho čerstvého.'],
    ['SOKOL-1', 'Rozumiem.'],
  ];
  const STEFKO_TALK = [
    ['ŠTEFKO', 'Od polnoci tu stojím s tým plechom. Ruky si už ani necítim.'],
    ['SOKOL-1', 'Vydrž. Keď sa to pohne, pôjdeme vedľa seba.'],
    ['ŠTEFKO', 'Len aby som sa nemusel pozerať hore. Vždy keď sa pozriem, niečo letí.'],
  ];
  const HUDAK_TALK = [
    ['HUDÁK', 'Brat mi robí v kotolni za tým múrom. Od rána sa neozval.'],
    ['SOKOL-1', 'Nájdeme ho.'],
    ['HUDÁK', 'Nemusíš nič sľubovať. Len keby si ho stretol, volá sa Jano.'],
  ];
  const DANIS_TALK = [
    ['DANIŠ', 'Na všetkých kanáloch je ticho. To sa mi nepáči.'],
    ['SOKOL-1', 'Čo hovorí veliteľstvo?'],
    ['DANIŠ', 'Že rokujú. To hovoria od včera.'],
  ];
  const DOG_TALK = [
    ['RUSNÁK', 'Nehladkajte ho. Od rána vetrí smerom k tej vyhorenej dielni.'],
    ['SOKOL-1', 'Je tam niekto?'],
    ['RUSNÁK', 'On sa ešte nikdy nemýlil.'],
  ];
  const SQUAD_TALK = [['Štefko', STEFKO_TALK], ['Hudák', HUDAK_TALK], ['Daniš', DANIS_TALK], ['Psovod', DOG_TALK]];
  const ATTACK_TALK = [['VELITEĽ', 'Na streche dielne! Všetci za dodávky, kryte sa!'], ['BAJZA', 'Bež, Pali! Za auto!']];
  const COVER_TALK = [
    ['BAJZA', 'Si celý? Mráz tam ostal. Dostal to do ramena.'],
    ['VELITEĽ', 'Kňazovič, vezmite štít a priveďte ho. Kollár, pripravte plyn!'],
  ];
  const MRAZ_TALK = [['MRÁZ', 'Rameno. Nemôžem ním pohnúť.'], ['SOKOL-1', 'Drž sa pri mne. Pod štít a ideme.']];
  const GAS_TALK = [['BAJZA', 'Máš ho. Sadni si, chlape, už je po tom.'], ['VELITEĽ', 'Kollár, teraz! Plyn na strechu!']];
  const ORDER_TALK = [
    ['VELITEĽ', 'Sťahujú sa! Rozkaz na zásah stále nemáme.'],
    ['VELITEĽ', 'Dovtedy dvor bloku C. Štíty, rad, zatlačiť. Zadržať, nie zbiť. Jasné?'],
    ['VELITEĽ', 'Kňazovič, vy máte štít, idete vpredu vedľa Štefka. Krokom vpred!'],
  ];
  const MARCH_TALK = [
    ['BAJZA', 'Vieš, čo je na tom najhoršie? Polovicu z nich poznám po mene.'],
    ['SOKOL-1', 'A oni teba?'],
    ['BAJZA', 'Oni mňa tiež.'],
  ];
  const SALVO_TALK = [['VELITEĽ', 'Štíty hore! Neutekať, držať rad!']];
  const YARD_TALK = [['BAJZA', 'Tam sú. Stoja pred céčkom.'], ['VELITEĽ', 'Pomaly. Štíty pred seba a nikto nebeží.']];
  const STAND_TALK = [['VELITEĽ', 'Ustupujú. Stáť! Ďalej nejdeme, nechajte ich odísť.']];
  const END_TALK = [
    ['VELÍN', 'Sokol, tu Velín. Rokovania sa predlžujú. Držte dvor a čakajte na rozkaz.'],
    ['VELITEĽ', 'Počuli ste. Dvor držíme my. Nikto sám a nikto dopredu.'],
  ];
  const HINT_TALK = [['BAJZA', 'Štít hore, Pali!']];

  /* The talk runs on the level's clock: a line starts when the one before has been said, and what comes after waits for the last word. */
  const line = []; let sayEnd = 0, waiting = 0;
  const talk = (lines, then) => { for (const [who, txt] of lines) line.push({ who, txt }); if (then) line.push({ then }); };
  function tickTalk(dt) {
    if (waiting > 0) { waiting -= dt; if (waiting > 0) return; }
    while (line.length && L.t >= sayEnd) {
      const x = line.shift(); if (x.then) { x.then(); continue; }
      waiting = 6; L.speaking = x.who; const at = x.who === 'RUSNÁK' ? L.team?.o : VOICE[x.who], inVan = L.phase === 'ride' && x.who !== 'STRÁŽ';
      speak(x.who, x.txt, { how: x.who === 'VELÍN' ? 'radio' : inVan || x.who === 'SOKOL-1' ? 'cab' : 'room', pos: inVan ? null : at?.pos ?? null, then: (d) => { waiting = 0; sayEnd = L.t + d + 0.4; } });
      if (waiting > 0) return;
    }
    if (L.t >= sayEnd) L.speaking = null;
  }
  const cap = $('#rideCap'), hint = $('#exitHint'), goalEl = $('#goal');
  const li = (k) => document.querySelector(`.obj li[data-obj="${k}"]`);
  const active = () => { const next = OBJ.find(([k]) => !L.done.has(k)); for (const [k] of OBJ) li(k)?.classList.toggle('active', k === next?.[0]); };
  const done = (k) => { if (L.done.has(k)) return; L.done.add(k); li(k)?.classList.add('done'); active(); if (k !== 'ride') sfx.done?.(); };
  const say1 = (html) => { if (hint.dataset.h !== html) { hint.dataset.h = html; if (html) hint.innerHTML = html; hint.classList.toggle('on', !!html); } };

  function placeVan(dt) {
    const d = drive(L.td);
    const x = d.x, z = d.z;
    const dx = x - vanBody.pos.x, dz = z - vanBody.pos.z;
    if (Math.hypot(dx, dz) > 0.002) vanBody.yaw = Math.atan2(dx, dz);
    vanBody.pos.set(x, 0, z);
    const yF = groundHeightAt(x + Math.sin(vanBody.yaw) * 1.6, z + Math.cos(vanBody.yaw) * 1.6, 0.5), yB = groundHeightAt(x - Math.sin(vanBody.yaw) * 1.6, z - Math.cos(vanBody.yaw) * 1.6, 0.5);
    // a soft suspension: road bumps (worse on the old setts in the tunnel), and the nose dips when braking
    const rough = z < 112 && z > 87 ? 1.8 : 0.7;
    const acc = (d.speed - (vanBody.lastSpeed ?? d.speed)) / Math.max(dt, 1e-3); vanBody.lastSpeed = d.speed;
    vanBody.bv += (-vanBody.bounce * 60 - vanBody.bv * 7 + (Math.random() - 0.5) * d.speed * rough * 9) * dt; vanBody.bounce += vanBody.bv * dt;
    vanBody.pitch = damp(vanBody.pitch ?? 0, clamp(-acc * 0.006, -0.03, 0.03), 4, dt);
    van.position.set(x, (yF + yB) / 2 + vanBody.bounce * 0.02, z);
    van.rotation.set(Math.atan2(yB - yF, 3.2) + vanBody.pitch, vanBody.yaw, Math.sin(L.t * 1.7) * 0.004 * d.speed / 6 + vanBody.bounce * 0.004, 'YXZ');
    van.updateMatrixWorld(true);
    vanBody.dist += Math.abs(d.speed) * dt;
    const ud = van.userData;
    for (const w of ud.wheels) w.rotation.x = vanBody.dist / (ud.meta.wheelR || 0.34);
    // the steering wheel: small corrections, and a turn to the right for the bend behind the gate
    ud.steerAngle = (Math.sin(L.t * 0.6) * 0.15 + Math.sin(L.t * 1.9) * 0.03) * clamp(d.speed / 1.5, 0, 1) + (z < 88 ? -1.1 * smooth(clamp((88 - z) / 8, 0, 1)) * (1 - smooth(clamp((78 - z) / 8, 0, 1))) : 0);
    ud.steer?.quaternion.setFromAxisAngle(ud.steerAxis, ud.steerAngle);
    if (ud.needle) ud.needle.rotation.z = -(Math.PI * 0.75 + clamp(d.speed * 3.6 / 120, 0, 1) * Math.PI * 1.5 + Math.PI / 2) + (Math.random() - 0.5) * 0.01 * d.speed;
    ud.beacon.material.emissiveIntensity = 0.15 + (Math.sin(L.t * 9) > 0.3 ? 2.6 : 0);
    // the driver sits in his seat
    van.localToWorld(_v.copy(DRIVER));
    driver.pos.copy(_v); driver.yaw = vanBody.yaw;
    return d;
  }
  /* The driver: a seated Mixamo clip (SitBreath, the same the men in the prologue's guardroom sit with; SitTalk2 while he
     speaks) gives the body its weight in the seat: spine, shoulders, head.  Then the hips go onto the seat's hip point,
     the feet onto the pedals, and both hands round the rim at about ten and two (they follow the wheel), palms on the
     rim, fingers closed round it, elbows hanging down and out. */
  const _h = V(0, 0, 0), _t = V(0, 0, 0), _p = V(0, 0, 0), _sq = new THREE.Quaternion(), _qc = new THREE.Quaternion();
  const sit = { clips: null, cur: 'SitBreath', t: Math.random() * 3, w: 0, talk: 0 };
  fetch('models/driver_clips.json').then((r) => r.json()).then((j) => {
    sit.clips = {};
    for (const c of Object.values(j)) {
      const tr = [];
      for (const t of c.tracks) {
        const [node, prop] = t.name.split('.'), bone = driver.model.getObjectByName(node);
        if (!bone || (prop !== 'quaternion' && !(prop === 'position' && bone === driver.rig.hips))) continue;
        const K = prop === 'quaternion' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
        tr.push({ bone, prop, it: new K(t.name, t.times, t.values).createInterpolant() });
      }
      sit.clips[c.name] = { tr, d: c.duration };
    }
  }).catch((e) => console.warn('driver clips', e));
  /* The hand measured from its own bones in the bind pose (as the crowd does): the fingers bend about the knuckle line
     (index root → little finger root) toward the palm; the thumb about the line square to its bone and the palm normal.
     Officer.calibrateFingers only tries ±x/±z by how the tip drops in the T-pose, and on the rim that bent the fingers
     sideways into a pinch beside it. Also gives the palm's own frame (along = wrist → middle finger root) for orienting
     the hand. Everything is taken relative to the hand, so the pose the hand is in when this runs does not matter. */
  let HAND = null;
  function measureHands() {
    HAND = {};
    const q = new THREE.Quaternion(), t0 = V(0, 0, 0), t1 = V(0, 0, 0), P = (bn) => bn.getWorldPosition(V(0, 0, 0));
    for (const side of ['Left', 'Right']) {
      const chains = driver.fingers.filter((c) => c.side === side);
      for (const ch of chains) ch.bones.forEach((bn, i) => bn.quaternion.copy(ch.rest[i]));
      const hand = driver.b(side + 'Hand'); hand.updateMatrixWorld(true);
      const bone = (f, i) => driver.b(`${side}Hand${f}${i}`);
      const h = P(hand), knuck = P(bone('Pinky', 1)).sub(P(bone('Index', 1))).normalize(), along = P(bone('Middle', 1)).sub(h).normalize();
      const palm = V(0, 0, 0).crossVectors(along, knuck).normalize();
      if (P(bone('Thumb', 2)).sub(h).dot(palm) < 0) palm.negate();
      const hq = hand.getWorldQuaternion(q).clone().invert();
      HAND[side] = { along: along.clone().applyQuaternion(hq), palm: palm.clone().applyQuaternion(hq), knuck: knuck.clone().applyQuaternion(hq) };
      // the spot the rim's core takes in the closed hand (hand frame): across the palm just short of the knuckles, a
      // rim's radius plus the palm's flesh in front of the palm
      const mcp = ['Index', 'Middle', 'Ring', 'Pinky'].reduce((a, f) => a.add(P(bone(f, 1))), V(0, 0, 0)).multiplyScalar(0.25);
      HAND[side].grip = hand.worldToLocal(h.clone().lerp(mcp, GRIP_AT.along).addScaledVector(palm, GRIP_AT.off));
      for (const ch of chains) {
        const tip = ch.bones[ch.bones.length - 1];
        let sign = 1, wPrev = null;
        ch.axes = ch.bones.map((bn, i) => {
          const next = ch.bones[i + 1];
          const dir = next ? P(next).sub(P(bn)).normalize() : null;
          const w = ch.f !== 'Thumb' ? knuck.clone() : dir ? V(0, 0, 0).crossVectors(dir, palm).normalize() : wPrev.clone();
          const ax = w.clone().applyQuaternion(bn.getWorldQuaternion(q).invert()).normalize();
          if (next) {          // the tip has to go toward the palm (the last joint keeps the sign of the one before)
            const q0 = bn.quaternion.clone();
            tip.getWorldPosition(t0); bn.quaternion.multiply(_qc.setFromAxisAngle(ax, 0.3)); bn.updateMatrixWorld(true);
            tip.getWorldPosition(t1); bn.quaternion.copy(q0); bn.updateMatrixWorld(true);
            sign = t1.sub(t0).dot(palm) < 0 ? -1 : 1;
          }
          wPrev = w.multiplyScalar(sign);
          return ax.multiplyScalar(sign);
        });
      }
    }
  }
  /* The thumb's root turned so its tip lands on the rim's driver side (its own curl alone sent it out toward the hub).
     In the rim's cross-section at the grip (a = toward the driver, r = out from the hub): the spot on a circle just round
     the rim's tube that the thumb, from its root, reaches with its own length. */
  function aimThumb(ch, rim) {
    const b0 = ch.bones[0], nb = ch.bones.length;
    b0.updateMatrixWorld(true);
    const P = ch.bones.map((bn) => bn.getWorldPosition(V(0, 0, 0)));
    const tip = P[nb - 1].clone().addScaledVector(P[nb - 1].clone().sub(P[nb - 2]), nb === 2 ? 1.2 : 0.8);
    const b = P[0].clone().sub(rim.G), a = b.dot(rim.n), r = b.dot(rim.u), t = b.clone().addScaledVector(rim.n, -a).addScaledVector(rim.u, -r);
    const len = Math.sqrt(Math.max(1e-6, tip.distanceToSquared(P[0]) - t.lengthSq())), rho = 0.028, d = Math.hypot(a, r);
    // a thumb longer than the tangent from its root cannot land on the circle: it lies over the rim along that tangent
    // instead, on toward the hub
    const tan = len * len >= d * d - rho * rho;
    const x = tan ? rho * rho / d : clamp((d * d + rho * rho - len * len) / (2 * d), -rho, rho), y = Math.sqrt(rho * rho - x * x);
    const ea = a / d, er = r / d;                                  // unit toward the root, and the one square to it
    const c1 = [ea * x - er * y, er * x + ea * y], c2 = [ea * x + er * y, er * x - ea * y];
    const c = c1[1] < c2[1] ? c1 : c2;                              // of the two, the one toward the hub
    const at = rim.G.clone().addScaledVector(rim.n, c[0]).addScaledVector(rim.u, c[1]).add(t);
    const now = tip.sub(P[0]).normalize(), want = at.sub(P[0]).normalize();
    const wq = new THREE.Quaternion().setFromUnitVectors(now, want).multiply(b0.getWorldQuaternion(_qc));
    b0.quaternion.copy(b0.parent.getWorldQuaternion(_qc).invert().multiply(wq)); b0.updateMatrixWorld(true);
  }
  /* where the hands hold: a = round the rim from its top (rad); the rim's core in the closed hand: along = from the wrist
     toward the knuckles (fraction), off = in front of the palm (m: the rim's 1.65 cm tube and the palm's flesh) */
  const GRIP_AT = { a: 1.0, along: 0.8, off: 0.03 };
  const WRIST_DEV = 0.4;                // rad: how far the hand may tip sideways at the wrist (toward the thumb/little finger)
  /* The hand on the rim, wrist straight: the hand keeps the forearm's line (its bind pose to the forearm is straight)
     and only rolls about it, so far that the palm faces the rim and the rim lies in the palm's plane; then it tips
     sideways at the wrist (by WRIST_DEV at most) to bring the knuckle line along the rim. Returns, in world, where the
     hand's grip spot is from the wrist. */
  const _hq = new THREE.Quaternion(), _fq = new THREE.Quaternion(), _ha = V(0, 0, 0), _n0 = V(0, 0, 0), _pp = V(0, 0, 0), _cr = V(0, 0, 0), _kw = V(0, 0, 0), _nw = V(0, 0, 0);
  function holdRim(fore, hand, H, rim, tg) {
    fore.updateMatrixWorld(true); fore.getWorldQuaternion(_fq);
    const axL = hand.position.clone().normalize();                 // the forearm's line in its own frame (= the hand bone's)
    _ha.copy(axL).applyQuaternion(_fq);
    _n0.copy(H.palm).applyQuaternion(_fq);                         // the palm's normal with the hand straight and unrolled
    const par = _ha.dot(_n0);
    _pp.copy(_n0).addScaledVector(_ha, -par); _cr.crossVectors(_ha, _pp);
    // roll psi: n(psi) = par a + cos psi pp + sin psi cr; the rim in the palm's plane: n(psi).tg = 0
    const c = par * _ha.dot(tg), A = _pp.dot(tg), B = _cr.dot(tg), R = Math.hypot(A, B) || 1e-6;
    const base = Math.atan2(B, A), w = Math.acos(clamp(-c / R, -1, 1));
    const toRim = rim.G.clone().sub(hand.getWorldPosition(V(0, 0, 0))).normalize();
    let best = 0, bd = -2;
    for (const psi of [base + w, base - w]) {
      _nw.copy(_ha).multiplyScalar(par).addScaledVector(_pp, Math.cos(psi)).addScaledVector(_cr, Math.sin(psi));
      const d = _nw.dot(toRim) - 0.5 * _nw.dot(rim.u);             // the palm toward the rim, from outside it
      if (d > bd) { bd = d; best = psi; }
    }
    hand.quaternion.setFromAxisAngle(axL, best);
    hand.updateMatrixWorld(true);
    // tip sideways about the palm's normal so the knuckle line comes along the rim
    hand.getWorldQuaternion(_hq);
    _kw.copy(H.knuck).applyQuaternion(_hq); _nw.copy(H.palm).applyQuaternion(_hq);
    const t2 = _kw.dot(tg) < 0 ? tg.clone().negate() : tg;
    const dev = clamp(Math.atan2(_nw.dot(_cr.crossVectors(_kw, t2)), _kw.dot(t2)), -WRIST_DEV, WRIST_DEV);
    hand.quaternion.multiply(_tq.setFromAxisAngle(H.palm.clone().normalize(), dev));
    hand.updateMatrixWorld(true);
    return hand.localToWorld(H.grip.clone()).sub(hand.getWorldPosition(V(0, 0, 0)));
  }
  /* A finger closed round the rim: all its joints bend together, as a hand closes (root : middle : tip as CURL), a
     little further each step, until some part of the finger would touch the rim (its core to the finger's middle:
     tube + flesh). Bending the root alone to the rim first left the rest of the finger lying straight along it. */
  const TOUCH = 0.024, CURL = { Index: [1.0, 1.45, 0.8], Middle: [1.0, 1.5, 0.85], Ring: [1.05, 1.5, 0.85], Pinky: [1.1, 1.45, 0.85], Thumb: [1.1, 1.0, 0.9] };
  function closeFinger(ch, rimDist) {
    const nb = ch.bones.length, k = CURL[ch.f], P = [];
    const set = (t) => {
      ch.bones.forEach((bn, i) => bn.quaternion.copy(ch.rest[i]).multiply(_qc.setFromAxisAngle(ch.axes[i], t * (k[i] ?? 0.8))));
      ch.bones[0].updateMatrixWorld(true);
    };
    const near = () => {                                           // the finger beyond its root: joints, half-way points, tip
      for (let i = 0; i < nb; i++) P[i] = ch.bones[i].getWorldPosition(P[i] || V(0, 0, 0));
      const tip = P[nb - 1].clone().addScaledVector(P[nb - 1].clone().sub(P[nb - 2]), 0.75);
      let m = Infinity;
      for (let j = 1; j <= nb; j++) {
        const q = j < nb ? P[j] : tip;
        m = Math.min(m, rimDist(q), rimDist(_pp.copy(q).add(P[j - 1]).multiplyScalar(0.5)));
      }
      return m;
    };
    let best = 0;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      set(t); const m = near();
      if (m >= TOUCH) best = t;                                    // closed as far as it goes without touching
      else if (best > 0) break;
    }
    set(best);
  }
  /* The roll of the hand about the forearm is done by the forearm (its two bones turn over each other), not at the
     wrist: hand's twist about the forearm's line (relative to the bind pose, where the hand's local turn is none) is
     moved, k of it, onto the forearm bone, which turns about the line from elbow to wrist, so the wrist stays put. */
  const _ax = V(0, 0, 0), _tq = new THREE.Quaternion();
  function shareTwist(fore, hand, k) {
    const q = hand.quaternion;
    _ax.copy(hand.position).normalize();                           // the forearm's line, in its own frame
    const p = _ax.x * q.x + _ax.y * q.y + _ax.z * q.z;
    let ang = 2 * Math.atan2(p, q.w);                              // the twist part of the hand's turn
    if (ang > Math.PI) ang -= 2 * Math.PI; else if (ang < -Math.PI) ang += 2 * Math.PI;
    _tq.setFromAxisAngle(_ax, ang * k);
    fore.quaternion.multiply(_tq);
    hand.quaternion.premultiply(_tq.invert());
    fore.updateMatrixWorld(true);
  }
  function sitClip(dt) {
    if (!sit.clips) return false;
    const talking = L.speaking === 'HUDEC';
    sit.talk = damp(sit.talk, talking ? 1 : 0, 3, dt);
    sit.t += dt;
    const a = sit.clips.SitBreath, b = sit.clips.SitTalk2;
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    for (const k of a.tr) {
      const va = k.it.evaluate(sit.t % a.d);
      const m = b && sit.talk > 0.01 ? b.tr.find((x) => x.bone === k.bone && x.prop === k.prop) : null;
      if (k.prop === 'quaternion') {
        qa.fromArray(va);
        if (m) qa.slerp(qb.fromArray(m.it.evaluate(sit.t % b.d)), sit.talk * 0.7);
        k.bone.quaternion.copy(qa);
      } else {
        k.bone.position.fromArray(va);
      }
    }
    return true;
  }
  function rimGrip(side, out, fd, pd, core) {                            // a grip on the rim, van frame: palm centre, finger and palm directions
    const ud = van.userData, m = ud.meta.steer, n = ud.steerAxis || VA(m.axis).normalize(), R = m.rim || 0.205;
    const top = _p.set(1, 0, 0).cross(n).normalize();              // the top of the rim (the plane holds the van's x axis)
    const a = GRIP_AT.a, rot = _sq.setFromAxisAngle(n, ud.steerAngle || 0);
    const u = V(0, 0, 0).addScaledVector(top, Math.cos(a)).add(_t.set(side * Math.sin(a), 0, 0)).applyQuaternion(rot);   // out from the hub
    const G = VA(m.center).addScaledVector(u, R);                  // the rim's core at the grip
    // the hand sits on the outside of the rim, palm toward the hub; the fingers run on away from the driver over the rim
    // and close round its far side, the thumb round the near side
    if (core) { core.G = G.clone(); core.n = n.clone(); core.u = u.clone(); }    // the rim's cross-section at the grip (for the thumb)
    pd.copy(u).negate().addScaledVector(n, -0.2).normalize();
    fd.copy(n).negate().addScaledVector(pd, n.dot(pd)).normalize();
    // palm centre: back from the rim so the first finger bones lie on it (knuckles ~0.4 hand length ahead of the palm centre)
    return out.copy(G).addScaledVector(fd, -0.045).addScaledVector(pd, -0.012);
  }
  function seatDriver(dt) {
    driver.vel.set(0, 0, 0);
    if (!HAND) measureHands();
    const clip = sitClip(dt);
    if (!clip) driver.animate(dt);
    driver.root.position.copy(driver.pos); driver.root.rotation.y = driver.yaw;
    driver.root.rotation.x = van.rotation.x;
    driver.root.updateMatrixWorld(true);
    driver.rig.hips.getWorldPosition(_h);                          // shift the body so the hip joint sits on the seat's hip point
    driver.root.position.add(_t.copy(driver.pos).sub(_h));
    driver.root.position.y += (vanBody.bounce ?? 0) * 0.012;       // the seat's springs
    driver.root.updateMatrixWorld(true);
    const up = _v2.set(0, 1, 0).applyQuaternion(van.quaternion).clone(), fwd = V(0, 0, 1).applyQuaternion(van.quaternion);
    const pedals = van.userData.meta.pedals;
    const FOOT = pedals ? [VA(pedals[2]).add(V(0.01, -0.01, -0.115)), VA(pedals[0]).add(V(0, 0.0, -0.07))] : [V(0.60, 0.86, 2.10), V(0.31, 0.88, 2.16)];   // left foot by the clutch, right on the throttle
    driver.legs.forEach((l, k) => {
      const foot = van.localToWorld(FOOT[k].clone());
      const hip = l.up.getWorldPosition(V(0, 0, 0));
      solveArm(l.up, l.knee, l.A, l.B, foot, hip.addScaledVector(fwd, 1).addScaledVector(up, 0.9));
    });
    if (!clip) rotWorld(driver.rig.spine[0], _v.set(-Math.cos(driver.yaw), 0, Math.sin(driver.yaw)), 0.06);
    else {      // he rides the van: leans into the braking (the hands stay on the rim)
      const right = V(1, 0, 0).applyQuaternion(van.quaternion);
      rotWorld(driver.rig.spine[1], right, clamp(-(vanBody.pitch ?? 0) * 3.2, -0.12, 0.12));
    }
    driver.root.updateMatrixWorld(true);
    const r = driver.rig, vq = van.quaternion;
    for (const [arm, fore, A, B, hand, side, nm] of [[r.lArm, r.lFore, r.lA, r.lB, r.lHand, 1, 'Left'], [r.rArm, r.rFore, r.rA, r.rB, r.rHand, -1, 'Right']]) {
      const fd = V(0, 0, 0), pd = V(0, 0, 0), th = {};
      rimGrip(side, V(0, 0, 0), fd, pd, th);
      const rim = HAND[nm].rim = { G: van.localToWorld(th.G), n: th.n.applyQuaternion(vq), u: th.u.applyQuaternion(vq) };
      const tg = V(0, 0, 0).crossVectors(rim.n, rim.u).normalize();          // the rim's direction at the grip
      const sh = arm.getWorldPosition(V(0, 0, 0));
      const out = V(side, 0, 0).applyQuaternion(vq);
      const pole = sh.clone().addScaledVector(up, -0.8).addScaledVector(out, 0.45).addScaledVector(fwd, -0.15);
      /* The wrist goes where the hand, held straight on the forearm and rolled onto the rim (holdRim), has its grip spot
         on the rim's core; the hand's turn follows the forearm, which follows the wrist, so a few rounds (from last
         frame's). Aiming the hand by the rim alone instead bent the wrist 70–100° off the forearm and rolled it over. */
      const wrist = HAND[nm].wrist ? van.localToWorld(HAND[nm].wrist.clone()) : rim.G.clone().addScaledVector(fd.applyQuaternion(vq), -0.1);
      for (let it = 0; it < 5; it++) {
        solveArm(arm, fore, A, B, wrist, pole);
        const off = holdRim(fore, hand, HAND[nm], rim, tg);
        wrist.lerp(rim.G.clone().sub(off), 0.7);
      }
      solveArm(arm, fore, A, B, wrist, pole);
      holdRim(fore, hand, HAND[nm], rim, tg);
      HAND[nm].wrist = van.worldToLocal(wrist.clone());
      shareTwist(fore, hand, 0.5);
    }
    const ud = van.userData, sm = ud.meta.steer, C = van.localToWorld(VA(sm.center)), nW = (ud.steerAxis || VA(sm.axis)).clone().normalize().applyQuaternion(vq), Rr = sm.rim || 0.205;
    const rimDist = (p) => { const d = _t.copy(p).sub(C), a = d.dot(nW); return Math.hypot(a, d.addScaledVector(nW, -a).length() - Rr); };
    for (const ch of driver.fingers) {                             // fingers closed round the rim
      closeFinger(ch, rimDist);
      if (ch.f === 'Thumb') aimThumb(ch, HAND[ch.side].rim);         // then onto the rim's driver side, toward the hub
    }
    if (L.phase === 'ride') {                                     // glances: the road, the left mirror before the gate, at us while talking
      const want = L.g2 && !L.gateOpen ? 0.75 : L.td > 18 && L.td < 19.6 ? -0.95 : L.td > 44.5 && L.td < 47.5 ? 0.6 : Math.sin(L.t * 0.4) * 0.15;
      L.drvLook = damp(L.drvLook ?? want, want, 5, dt);
      const up = _v2.set(0, 1, 0).applyQuaternion(van.quaternion);
      rotWorld(driver.rig.neck, up, -L.drvLook * 0.3);
      rotWorld(driver.rig.head, up, -L.drvLook * 0.55);
    }
  }
  /* ───────────── The player's own eyes ───────────── */
  const _eye = V(0, 0, 0), _hb = V(0, 0, 0), eul = new THREE.Euler(0, 0, 0, 'YXZ');
  const noHead = (off) => {      // his own head would fill the picture
    if (player.bust) player.bust.worn.s.visible = player.bust.root.visible = !off;
    if (off) { player.rig.head.scale.setScalar(0.001); player.rig.head.updateMatrixWorld(true); }
  };
  const sens = () => 0.0022 * (g.sens?.() ?? 1);
  function lens(f) { if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); } }
  function shakeCam(dt) { if (state.shake > 0) { camera.position.x += (Math.random() - 0.5) * state.shake * 0.05; camera.position.y += (Math.random() - 0.5) * state.shake * 0.05; camera.rotateZ((Math.random() - 0.5) * state.shake * 0.02); state.shake = Math.max(0, state.shake - dt * 3); } }
  /** In the seat and climbing out: the seat's place at first, then the head on his own neck, the view turning with the body. */
  function cabCamera(dt) {
    const m = L.me, out = m && !m.hold, moved = Math.abs(mouse.dx) + Math.abs(mouse.dy) > 0; if (moved) L.lastLook = L.t;
    L.lookYaw = clamp(L.lookYaw - mouse.dx * sens(), out ? -1.5 : -1.9, out ? 1.5 : 1.9); L.lookPitch = clamp(L.lookPitch - mouse.dy * sens(), -0.95, 0.6); mouse.dx = mouse.dy = 0;
    if (L.glance && L.t - (L.lastLook ?? -9) > 1.2) { L.lookV = damp(L.lookV ?? 0, clamp((L.glance[0] - L.lookYaw) * 2.6, -2, 2), 6, dt); L.lookYaw += L.lookV * dt; L.lookPitch = damp(L.lookPitch, L.glance[1], 2.4, dt); } else L.lookV = 0;
    const head = _v.copy(EYE); head.y += vanBody.bounce * 0.012; head.z += (vanBody.pitch ?? 0) * 0.8; head.x += Math.sin(L.lookYaw) * 0.06; van.localToWorld(head);
    L.bodyYaw = damp(L.bodyYaw ?? 0, out ? wrapAngle(m.yaw - vanBody.yaw) : 0, 7, dt); L.outK = damp(L.outK ?? 0, out ? 1 : 0, 3, dt); const y = vanBody.yaw + Math.PI + L.bodyYaw + L.lookYaw;
    if (L.outK > 0.002) { headAt(_eye, y); L.eyeS = L.eyeS ? L.eyeS.lerp(_eye, 1 - Math.exp(-14 * dt)) : _eye.clone(); head.lerp(L.eyeS, smooth(clamp(L.outK, 0, 1))); }
    camera.position.copy(head); const nod = out ? -0.62 * Math.sin(Math.PI * clamp((m.t - 1.2) / 2.6, 0, 1)) : 0;        // (he looks where he puts his feet)
    camera.quaternion.setFromEuler(eul.set((van.rotation.x) * (1 - L.outK) + L.lookPitch + nod, y, van.rotation.z * (1 - L.outK) + (out ? 0.03 * Math.sin(m.t * 2.2) * (1 - m.t / 6) : 0))); lens(72); shakeCam(dt);
    L.camPitchNow = L.lookPitch + nod; L.camYawNow = y;
  }
  const headAt = (o, y) => { player.rig.neck.getWorldPosition(o); o.y += 0.165; o.x -= Math.sin(y) * 0.10; o.z -= Math.cos(y) * 0.10; return o; };
  /** On his feet. */
  function eyeCamera(dt) {
    if (Math.abs(mouse.dx) + Math.abs(mouse.dy) > 0) L.turnTo = null;
    state.camYaw -= mouse.dx * sens(); state.camPitch = clamp(state.camPitch - mouse.dy * sens(), -1.2, 1.1); mouse.dx = mouse.dy = 0;
    if (L.turnTo) { L.turnTo.t -= dt; const a = Math.atan2(camera.position.x - L.turnTo.x, camera.position.z - L.turnTo.z); L.turnV = damp(L.turnV ?? 0, clamp(wrapAngle(a - state.camYaw) * 2.6, -1.9, 1.9), 5, dt); state.camYaw += L.turnV * dt; state.camPitch = damp(state.camPitch, L.turnTo.p ?? -0.08, 2.6, dt); if (L.turnTo.t <= 0) L.turnTo = null; } else L.turnV = 0;
    headAt(_eye, state.camYaw); const hs = Math.hypot(player.vel.x, player.vel.z), p = player.pos;
    // his head goes with the steps, a good half of what the bone does: the whole of it makes one seasick
    _hb.set(p.x - Math.sin(state.camYaw) * 0.12, p.y + 1.64, p.z - Math.cos(state.camYaw) * 0.12); const low = clamp(_hb.y - _eye.y, -0.1, 0.9); _hb.y -= low > 0.12 ? low - 0.06 : low * 0.55; _hb.x += (_eye.x - _hb.x) * 0.4; _hb.z += (_eye.z - _hb.z) * 0.4;
    L.eyeS ??= _hb.clone(); const k = 1 - Math.exp(-(hs > 0.4 ? 24 : 12) * dt); L.eyeS.lerp(_hb, k); if (L.eyeS.distanceTo(_hb) > 0.35) L.eyeS.sub(_hb).setLength(0.35).add(_hb); camera.position.copy(L.eyeS); const duck = L.raise ?? 0; if (duck > 0.01) { camera.position.y -= 0.15 * duck; camera.position.x -= Math.sin(state.camYaw) * 0.17 * duck; camera.position.z -= Math.cos(state.camYaw) * 0.17 * duck; }      // he ducks in under the shield
    L.roll = damp(L.roll ?? 0, clamp((player.vel.x * Math.cos(state.camYaw) - player.vel.z * Math.sin(state.camYaw)) / 5, -1, 1) * -0.018, 8, dt);
    camera.quaternion.setFromEuler(eul.set(state.camPitch, state.camYaw, L.roll)); lens(damp(camera.fov, player.sprinting ? 80 : 74, 6, dt)); shakeCam(dt);
  }

  /* ───────────── Men on foot ───────────── */
  /** e.dest = { x, z, run, face (yaw or a point) }: he goes there round what is in the way and turns to `face`. */
  function moveMan(e, dt) {
    const o = e.o, d = e.dest; let vx = 0, vz = 0, want = o.yaw;
    if (d) {
      const D = Math.hypot(d.x - o.pos.x, d.z - o.pos.z);
      if (D > (e.going ? 0.12 : 0.45)) {
        e.going = true; e.repath = (e.repath ?? 0) - dt;
        if (e.repath <= 0) { e.repath = 0.5; const free = lineFree(o.pos.x, o.pos.z, d.x, d.z, o.pos.y, 0); const way = free ? null : findPath(o.pos.x, o.pos.z, d.x, d.z, o.pos.y, 0); e.path = way?.length ? way : [d]; }
        let w = e.path[0]; while (e.path.length > 1 && Math.hypot(w.x - o.pos.x, w.z - o.pos.z) < 0.6) { e.path.shift(); w = e.path[0]; }
        const dx = w.x - o.pos.x, dz = w.z - o.pos.z, l = Math.hypot(dx, dz) || 1, v = Math.min(d.run ? 4.4 : d.v ?? 1.5, D * 2.2 + 0.25); want = Math.atan2(dx, dz); const turn = clamp(1.35 - Math.abs(wrapAngle(want - o.yaw)), 0.05, 1); vx = dx / l * v * turn; vz = dz / l * v * turn;
      } else { e.going = false; }
    }
    // nobody walks through anybody
    for (const q of [player, partner, ...L.extras.map((x) => x.o)]) { if (q === o || !q.root.visible || q.riding) continue; const dx = o.pos.x - q.pos.x, dz = o.pos.z - q.pos.z, l = Math.hypot(dx, dz); if (l < 0.75 && l > 0.01 && (e.going || q === player)) { const k = (0.75 - l) * 3; vx += dx / l * k; vz += dz / l * k; } }
    const a = Math.min(1, (d?.run ? 7 : 4) * dt / (Math.hypot(vx - o.vel.x, vz - o.vel.z) || 1)); o.vel.x += (vx - o.vel.x) * a; o.vel.z += (vz - o.vel.z) * a; o.vel.y = 0;
    if (Math.hypot(o.vel.x, o.vel.z) < 0.02) o.vel.set(0, 0, 0);
    o.pos.addScaledVector(o.vel, dt); if (o.vel.lengthSq() > 0) { const goX = o.pos.x, goZ = o.pos.z; collide(o.pos); bump(o.vel, goX, goZ, o.pos, dt); } o.pos.y = groundHeightAt(o.pos.x, o.pos.z, o.pos.y); o.sprinting = !!d?.run && e.going;
    if (!e.going) { const f = d?.face ?? null; want = f == null ? Math.atan2(L.eyesOn.x - o.pos.x, L.eyesOn.z - o.pos.z) : typeof f === 'number' ? f : Math.atan2(f.x - o.pos.x, f.z - o.pos.z); }
    const dy = wrapAngle(want - o.yaw), look = !e.going && !d?.face ? clamp(dy, -0.9, 0.9) : 0;
    if (e.going || d?.face != null || Math.abs(dy) > 0.75) e.turn = true; if (e.turn) { turnBody(o, o.yaw + dy, e.going ? 7 : 3.5, dt, e.going ? 5 : 3.2, 24); if (Math.abs(dy) < 0.12 && !e.going) e.turn = false; }      // standing, the head follows first, the body when it is too far
    o.lookYaw = damp(o.lookYaw ?? 0, e.turn ? look * 0.4 : look * 0.75, 4, dt);
  }
  L.eyesOn = V(0, 0, 0);
  // an arm that comes out half a turn elsewhere from one frame to the next (a shield dropped, a hand let go) is led there over a third of a second
  const eased = new Map(), calm = (o, dt) => { let f = eased.get(o); if (!f) eased.set(o, f = easeJumps(['Left', 'Right'].flatMap((s) => ['Arm', 'ForeArm', 'Hand'].map((n) => o.b(s + n))), { T: 0.35 })); f(dt); };
  function tickExtras(dt) {
    L.eyesOn.copy(L.phase === 'ride' || L.phase === 'exit' ? van.position : player.pos);
    for (const e of L.extras) {
      const o = e.o; if (e.exit && !e.exit.done) { e.exit.place(); } else moveMan(e, dt);
      o.aimPoint.set(o.pos.x + Math.sin(o.yaw) * 6, 0.6, o.pos.z + Math.cos(o.yaw) * 6); o.aimDir.set(Math.sin(o.yaw), -0.15, Math.cos(o.yaw)).normalize();
      if (o.carry === 'shield') { o.roofGuard = damp(o.roofGuard ?? 0, e.cover ? 0.85 : 0, 5, dt); o.guard = e.cover ? 0.6 : 0; }
      o.talk = !!L.speaking && VOICE[L.speaking] === o && !e.going && !(o.reachTo?.w > 0.01);      // his hands speak with him
      { const hy = o.pos.y + 1.66, D = Math.hypot(L.eyesOn.x - o.pos.x, L.eyesOn.z - o.pos.z), ey = L.phase === 'ride' || L.phase === 'exit' ? EYE.y + van.position.y : player.pos.y + 1.66; o.lookUp = o.reachTo?.read ? -0.6 : e.going ? -0.05 : D < 9 ? clamp(Math.atan2(ey - hy, Math.max(D - (L.phase === 'ride' ? 0.9 : 0), 0.6)), -0.35, 0.4) : 0; }
      o.animate(dt); o.pose(dt); o.tickWeapon(dt); o.rifle.visible = false;      // (nobody here was given a firearm)
      if (e.exit && !e.exit.done) { e.exit.update(dt); if (e.exit.done) e.onOut?.(); }
      if (o !== driver || L.phase !== 'ride') calm(o, dt);
      officerDetail(o, o.pos.distanceTo(camera.position));
    }
  }
  // he walks up and down; the dog barks at the van as it rolls in; when the player comes to them they stop, the dog looks at him
  function tickTeam(dt) {
    const m = L.team; if (!m) return; const ride = L.phase === 'ride' || L.phase === 'exit', at = ride ? van.position : player.pos, d = m.dog.pos.distanceTo(at), near = !ride && L.step !== 'attack' && d < (m.near ? 6 : 4.5), roofs = L.step === 'attack' || L.roofLook > 0;
    if (ride && L.td > 52 && L.t > (m.nextBark ?? 0) && L.phase === 'ride' && d < 17 && m.dog.barks === 0) { m.bark(2 + Math.floor(Math.random() * 2)); m.nextBark = L.t + 2.6 + Math.random() * 1.2; }
    if (roofs && m.dog.barks === 0 && L.t > (m.nextBark ?? 0)) { m.bark(3); m.nextBark = L.t + 2.2; }
    if (near && !m.near && !m.greeted) { m.greeted = true; m.bark(2); }
    if (near) for (const [q, r] of [[m.dog.pos, 0.5], [m.o.pos, 0.55]]) { const x = player.pos.x - q.x, z = player.pos.z - q.z, D = Math.hypot(x, z) || 1; if (D < r) { player.pos.x += x / D * (r - D); player.pos.z += z / D * (r - D); } }      // nobody walks through them
    m.near = near; if (L.roofLook > 0) L.roofLook -= dt;
    m.o.talk = L.speaking === 'RUSNÁK'; m.o.lookUp = near ? clamp(player.pos.y - m.o.pos.y, -0.3, 0.3) : undefined;
    m.update(dt, { look: roofs ? _look.set(56, 7.5, 52) : near || (ride && d < 17) ? _look.set(at.x, at.y + 1.45, at.z) : null, hold: (near && !m.leave) || (ride && L.td > 52) || L.roofLook > 0 });
  }

  /* ───────────── Barrier, pass, doors ───────────── */
  const bar = new THREE.Group(); {
    const stripes = canvasTex(512, 16, (x, w, h) => { for (let i = 0; i < 12; i++) { x.fillStyle = i % 2 ? '#a8261d' : '#dcd8cc'; x.fillRect(i * w / 12, 0, w / 12 + 1, h); } x.fillStyle = 'rgba(60,50,38,.22)'; for (let i = 0; i < 60; i++) x.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 14, 1 + Math.random() * 2); });
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 0.16), std('#3c4044', 0.6, 0.5)); post.position.set(47.75, 0.52, BAR_Z); post.castShadow = true; scene.add(post);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 4.3, 14), std('#ffffff', 0.55, 0.1, { map: stripes })); stripes.rotation = Math.PI / 2; stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping; pole.rotation.z = Math.PI / 2; pole.position.x = -2.05; pole.castShadow = true;
    const weight = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.2), std('#4a4d50', 0.7, 0.4)); weight.position.x = 0.42; weight.castShadow = true; bar.add(pole, weight); bar.position.set(47.75, 1.02, BAR_Z - 0.13); scene.add(bar);
  }
  const pass = new THREE.Group(); { const c = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.105, 0.006), std('#7a1f1c', 0.6)), i = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.03), std('#c9a64a', 0.4, 0.6)); i.position.set(0, 0.02, 0.0036); pass.add(c, i); pass.visible = false; scene.add(pass); }
  const reachPass = { side: 'Right', w: 0, h: [0, 0, -0.98, 1.50, 1.62, -0.95, 0.1, 0.25, 0, -0.35, 1] };
  // the guard takes the pass out of the player's hand, reads it, looks up at him, gives it back; when they may go he salutes.
  // The card is one thing that goes from a pinch to a pinch. The pads of thumb and forefinger meet 8 cm before the palm, not on the line of the
  // fingers, so each wrist is worked out backwards from the point where his own pads have to be (aimed by the wrists, the two pinches stood
  // 14 cm apart and the card jumped across). At the handover the card lies nearly flat, readable to the guard, with both thumbs on top: he only
  // has to tilt it up to his eyes.
  const up01 = (t, a, d) => smooth(clamp((t - a) / d, 0, 1)), GH = guard.reachTo = { side: 'Right', w: 0, at: V(0, 0, 0), fingers: V(0, 0, 0), palm: V(0, 0, 0), elbow: 0.3 }, _gf = V(0, 0, 0), _gr = V(0, 0, 0), _gp = V(0, 0, 0);
  const PADS = V(-0.078, 0.155, 0.029);      // where the closed pads are, from the wrist, in the hand's own axes (the same hand on both men)
  const CARD_AT = { K: V(0, 0, 0), fp: V(0, 0, 0), n: V(0, 0, 0), ready: false, p: null, g: null };
  const HOLD = 1.35, BACK = 5.85;          // passT when the card goes over: to the guard, back to the player
  const withGuard = () => L.passT != null && L.passT > HOLD + 0.12 && L.passT < BACK + 0.12;
  /** The turn of a hand that sends its fingers along f and its palm to p (as orientHand does), and the palm's axis within the hand. */
  const palmAxis = (o) => o.palm.Right.clone().addScaledVector(UP, -o.palm.Right.y).normalize();
  const handQ = (o, f, p) => { const b = palmAxis(o), A = f.clone().normalize(), B = p.clone().addScaledVector(A, -p.dot(A)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(A, B, A.clone().cross(B)).multiply(new THREE.Matrix4().makeBasis(UP, b, UP.clone().cross(b)).transpose())); };
  /** The card with its long side to `top` and its face to `face`; and how such a card, its middle `off` from the pads, sits in a hand turned by q. */
  const cardQ = (top, face) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(top.clone().cross(face), top, face));
  const inHand = (q, card, off) => { const inv = q.clone().invert(); return { q: inv.clone().multiply(card), o: off.clone().applyQuaternion(inv) }; };
  /** Where the two pinches meet: between their right shoulders, outside the window; worked out once when the handover starts. */
  function meet() {
    const a = player.rig.rArm.getWorldPosition(V(0, 0, 0)), b = guard.rig.rArm.getWorldPosition(V(0, 0, 0)), { K, fp, n } = CARD_AT;
    K.lerpVectors(a, b, 0.47); K.y = lerp(a.y, b.y, 0.55) - 0.02; fp.copy(b).sub(a); fp.y *= 0.35; fp.normalize(); CARD_AT.ready = true;
    n.copy(player.rig.head.getWorldPosition(V(0, 0, 0))).sub(K).normalize().multiplyScalar(0.5).add(UP); n.addScaledVector(fp, -n.dot(fp)).normalize();      // the card's face: up, a little to the player
    // the player: palm up under his thumb, fingers out of the window toward the guard (van frame for GetOut, which takes the wrist back from its point)
    const q = handQ(player, fp, n), T = K.clone().sub(PADS.clone().applyQuaternion(q)).addScaledVector(fp, player.handLen.Right * 0.8).addScaledVector(n, 0.03);
    CARD_AT.p = inHand(q, cardQ(fp.clone().negate(), n), fp.clone().multiplyScalar(0.03));
    van.updateMatrixWorld(true); van.worldToLocal(T); const v = van.quaternion.clone().invert(), f = fp.clone().applyQuaternion(v), pp = n.clone().applyQuaternion(v);
    reachPass.h = [0, 0, T.x, T.y, T.z, f.x, f.y, f.z, pp.x, pp.y, pp.z];
  }
  function guardHand(dt) {
    const T = L.passT; _gf.set(Math.sin(guard.yaw), 0, Math.cos(guard.yaw)); _gr.set(-_gf.z, 0, _gf.x);      // (his front, his right)
    if (T != null && T < 8.2) {
      if (!CARD_AT.ready) meet();
      const r = up01(T, HOLD + 0.35, 0.85) - up01(T, BACK - 1.05, 0.9), { K, fp, n } = CARD_AT;
      GH.w = up01(T, 0.35, 0.95) - up01(T, BACK + 0.35, 1); GH.elbow = 0.3;
      // taking it and giving it back: his fingers toward the player's, palm up under his thumb, his pads on the far end of the card
      const q = handQ(guard, fp.clone().negate(), n), at = _gp.copy(K).addScaledVector(fp, 0.056), card = cardQ(fp.clone().negate(), n), off = fp.clone().multiplyScalar(-0.026);
      // reading: the card upright before his chest, square to his eyes, held by its lower right corner, the thumb toward him
      const mid = guard.pos.clone().addScaledVector(_gf, 0.3).addScaledVector(UP, 1.38), face = guard.rig.head.getWorldPosition(V(0, 0, 0)).addScaledVector(_gf, 0.09).sub(mid).normalize();
      const top = UP.clone().addScaledVector(face, -face.y).normalize(), side = top.clone().cross(face), pinch = mid.clone().addScaledVector(side, 0.022).addScaledVector(top, -0.035);
      q.slerp(handQ(guard, side.clone().multiplyScalar(-0.85).addScaledVector(top, 0.5), face), r); at.lerp(pinch, r); card.slerp(cardQ(top, face), r); off.lerp(mid.clone().sub(pinch), r);
      CARD_AT.g = inHand(q, card, off);
      GH.fingers.copy(UP).applyQuaternion(q); GH.palm.copy(palmAxis(guard)).applyQuaternion(q); GH.at.copy(at).sub(PADS.clone().applyQuaternion(q));
      GH.read = r > 0.55 && T < 4.1;
    } else if (L.saluteT != null) {
      const t = (L.saluteT += dt), h = guard.rig.head.getWorldPosition(_gp); GH.w = up01(t, 0, 0.6) - up01(t, 1.35, 0.75); GH.elbow = 0.9;
      GH.fingers.copy(_gr).multiplyScalar(-0.62).addScaledVector(UP, 0.62).addScaledVector(_gf, 0.3).normalize(); GH.palm.copy(UP).multiplyScalar(-0.6).addScaledVector(_gf, 0.45).addScaledVector(_gr, -0.45).normalize();
      GH.at.copy(h).addScaledVector(_gr, 0.112).addScaledVector(UP, 0.128).addScaledVector(_gf, 0.09).addScaledVector(GH.fingers, -0.185); GH.read = false; GH.flat = t < 2.1 ? 0.95 : 0;
      // a reach swings the hand out in front on its way (officer.js, so an elbow held out does not fold up): a salute goes up beside him, not out like a handshake
      GH.at.addScaledVector(_gf, -0.18 * Math.sin(Math.PI * GH.w) / Math.max(GH.w, 0.2));
      if (t > 1.25 && !L.gateOpen) { L.gateOpen = true; barMan.o.signal?.('move'); sfx.creak?.(bar.position, true); talk(TUNNEL_TALK); }      // (first the salute, the player still looks at him)
      if (t > 1.5 && !L.gone) { L.gone = true; byGuard.dest = { x: 47.55, z: 126.4, face: -Math.PI / 2 }; }
    } else GH.w = 0;
  }
  /* The card at the pads of the man who holds it, turned with his hand. */
  const _cp = [V(0, 0, 0), V(0, 0, 0)], _cq = [new THREE.Quaternion(), new THREE.Quaternion()], _cx = V(0, 0, 0), _cy = V(0, 0, 0), _cz = V(0, 0, 0), _ch = new THREE.Quaternion();
  function cardAt(who, i) {
    const R = i ? CARD_AT.g : CARD_AT.p, a = who.fingerTip('Right', 'Thumb', _cx), b = who.fingerTip('Right', 'Index', _cz); who.rig.rHand.getWorldQuaternion(_ch);
    _cp[i].addVectors(a, b).multiplyScalar(0.5).add(_cy.copy(R.o).applyQuaternion(_ch)); _cq[i].copy(_ch).multiply(R.q);
  }
  function placePass() {
    const T = L.passT; pass.visible = T != null && T > 0.1 && T < BACK + 1.35 && !!CARD_AT.g; if (!pass.visible) return;
    const k = up01(T, HOLD - 0.05, 0.25) - up01(T, BACK - 0.05, 0.25); if (k < 1) cardAt(player, 0); if (k > 0) cardAt(guard, 1);
    if (k <= 0) { pass.position.copy(_cp[0]); pass.quaternion.copy(_cq[0]); } else if (k >= 1) { pass.position.copy(_cp[1]); pass.quaternion.copy(_cq[1]); } else { pass.position.lerpVectors(_cp[0], _cp[1], k); pass.quaternion.copy(_cq[0]).slerp(_cq[1], k); }
  }
  function tickGate(dt) {
    const near = L.td > 21 && L.phase === 'ride', D = van.userData.doors?.fr; L.winK = damp(L.winK ?? 0, near && L.td < 40 ? 1 : 0, 1.6, dt); if (D?.gl) D.gl.position.y = -0.6 * L.winK + (D.gl0 ??= 0);
    if (L.passT != null) { L.passT += dt; const T = L.passT; if (!CARD_AT.ready) meet(); reachPass.w = Math.max(up01(T, 0, 0.9) - up01(T, HOLD + 0.3, 0.85), up01(T, BACK - 1.0, 0.85) - up01(T, BACK + 0.45, 0.95)); }
    guardHand(dt);
    const inPass = L.passT != null && L.passT < 8.2; (player.pinch ??= {}).Right = inPass ? clamp(reachPass.w * 2.5, 0, 1) : 0; (guard.pinch ??= {}).Right = inPass ? up01(L.passT, 0.6, 0.6) - up01(L.passT, BACK + 0.3, 0.5) : 0;
    L.barK = damp(L.barK ?? 0, L.gateOpen ? 1 : 0, 1.5, dt); bar.rotation.z = -1.32 * L.barK;
  }

  /* ───────────── From the van to the ground ───────────── */
  L.me = new GetOut(player, van, 'right', { hold: true }); L.me.reach = reachPass; player.riding = true;
  L.mate = new GetOut(partner, van, 'side', { hold: true }); partner.riding = true;
  const kol = byName('Kollár'); kol.exit = new GetOut(kol.o, van, 'side', { hold: true, shift: -0.6 }); kol.o.riding = true;
  const hud = { o: driver, q: { name: 'Hudec' } }; driver.carry = 'empty';
  kol.onOut = () => { kol.o.riding = false; kol.dest = { x: GX + 4.0, z: 63.4 }; };
  function startExit() {
    L.phase = 'exit'; L.exitT = 0; done('ride'); L.engine = false; sfx.clack?.(0.6, van.position); setTension(0.5);
    talk(OUT_TALK); L.glance = [0.95, -0.02];
  }
  function driverOut() {
    driver.rest = null; hud.exit = new GetOut(driver, van, 'left'); hud.exit.keep(); hud.exit.go(); L.extras.push(hud); hud.onOut = () => { hud.dest = { x: GX - 0.4, z: 73.6, face: Math.PI - 0.3 }; };
  }
  function playerOut() { if (!L.me.hold) return; say1(''); L.glance = [0, -0.05]; L.me.keep(); L.me.go(); L.me.fresh = true; sfx.clack?.(0.9, van.position); }
  function onFeet() {      // the same picture, now his own
    L.phase = 'foot'; L.cine = false; player.riding = false; done('out'); document.body.classList.remove('cine');
    solidVan(van, vanBody.yaw); for (const sx of [-1, 1]) { const c = van.localToWorld(V(sx * 1.5, 0.95, 2.24)); addCollider(c, V(0.52, 0.55, 0.05), vanBody.yaw - sx * 0.15, null); } /* the open doors */ makeSolid(van); refreshNav(van.position.x, van.position.z, 4); refreshNav(parked.position.x, parked.position.z, 4);
    player.visY = player.pos.y = groundHeightAt(player.pos.x, player.pos.z, 0.5); player.vel.set(0, 0, 0); state.camYaw = L.camYawNow; state.camPitch = L.camPitchNow; state.mode = 'tps'; state.chest = state.freezeCam = true; player.firstPerson = true;
    const at = van.localToWorld(V(-1.1, 0, -0.1)); L.turnTo = { x: at.x, z: at.z, t: 5, p: -0.12 }; L.step = 'report';
  }
  ai.mode = 'task'; ai.mayShoot = false; ai.task = V(GX + 2.6, 0, 63.6);
  const mateTo = (x, z, face = null) => { ai.task = V(x, 0, z); ai.faceAt = face; ai.arrived = false; };
  function tickExit(dt) {
    L.exitT += dt; const D = van.userData.open; if (!D) return;
    if (!hud.exit && L.exitT > 1.2 && !line.length && L.t >= sayEnd - 0.6) driverOut();
    if (hud.exit && !hud.exit.done && !hud.s1 && hud.exit.t > 0.4) { hud.s1 = true; sfx.creak?.(van.position); }
    D('fl', hud.exit ? hud.exit.door : 0);
    if (L.me.hold && hud.exit && hud.exit.t > 2.6) { say1('<kbd>E</kbd> Vystúpiť'); L.canOut = true; if (hud.exit.t > 5) L.glance = [-0.5, -0.12]; if (hud.exit.t > 10.5) playerOut(); }
    if (!L.me.hold && L.me.t > 0.4 && !L.s2) { L.s2 = true; sfx.creak?.(van.position); } if (!L.me.hold && L.me.t > L.me.land && !L.s3) { L.s3 = true; sfx.thud?.(player.pos); }
    D('fr', L.me.door); if (L.me.s.shut && L.me.t > 6.35 && !L.s6) { L.s6 = true; sfx.slam?.(van.position); } if (hud.exit?.s.shut && hud.exit.t > 6.35 && !L.s7) { L.s7 = true; sfx.slam?.(van.position); }
    if (L.me.done && L.phase === 'exit') onFeet();
  }
  function tickSideDoor(dt) {      // Bajza first, Kollár behind him: when the player already stands and can see them
    if (L.phase !== 'foot' || L.sideDone) return; L.footT = (L.footT ?? 0) + dt;
    if (L.mate.hold && L.footT > 0.7) { L.mate.keep(); L.mate.go(); sfx.creak?.(van.position); }
    if (!L.mate.hold) van.userData.open?.('side', L.mate.door);
    if (L.mate.t > L.mate.land && !L.s4) { L.s4 = true; sfx.thud?.(partner.pos); }
    if (L.mate.done && partner.riding) { partner.riding = false; mateTo(GX + 2.4, 63.2); talk([['BAJZA', 'Poď, Pali. Veliteľ nás už hľadá.']]); }
    if (kol.exit.hold && L.mate.t > 2.9) { kol.exit.keep(); kol.exit.go(); } if (!kol.exit.hold) kol.exit.shift = -0.6 * (1 - smooth(clamp(kol.exit.t / 1.1, 0, 1)));
    if (kol.exit.t > kol.exit.land && !L.s5) { L.s5 = true; sfx.thud?.(kol.o.pos); } if (kol.exit.done && L.mate.done) L.sideDone = true;
  }

  /* ───────────── On foot: the steps of the story ───────────── */
  const SHELTER = { x: 43.9, z: 70 }, inShelter = (p) => p.x > 42.2 && p.x < 45.5 && p.z > 66 && p.z < 76, mraz = byName('Mráz'), dist = (a) => Math.hypot(player.pos.x - a.x, player.pos.z - a.z);
  const shieldProp = makeShield(), batonProp = makeBaton(); shieldProp.position.set(45.02, 0.66, 69.3); shieldProp.rotation.set(-0.16, -Math.PI / 2, 0, 'YXZ'); scene.add(shieldProp); batonProp.visible = false; scene.add(batonProp);
  L.roofLook = 0; L.hits = 0; L.blocked = 0; L.salvo = 0;
  const jit = (i, k) => Math.sin(Math.floor(L.t / 2.3) * 12.9898 * (i + 1) + k * 78.233) * 0.9;
  const roof = L.roof = new Roof({
    aim: (i) => {
      if (L.step !== 'march' && inShelter(player.pos) && !(L.markMraz && i === 0)) return V(46.2 + jit(i, 1) * 0.7, 2.5, 68 + jit(i, 2) * 2);      // (in the lee of the van: it takes them)
      if (L.step === 'attack' || L.step === 'mraz' || L.step === 'shield' || L.step === 'back') {
        if (L.markMraz && i === 0) return V(mraz.o.pos.x, 1.35, mraz.o.pos.z);
        if (i === 2 && L.step !== 'attack') return V(46 + jit(1, 3), 0.1, 60 + jit(2, 4) * 3);
        const w = L.step === 'attack' ? 1.5 : 0.75; return V(player.pos.x + player.vel.x * 0.55 + jit(i, 1) * w, 1.45, player.pos.z + player.vel.z * 0.55 + jit(i, 2) * w);
      }
      const q = i % 2 ? man('Štefko') : player; return V(q.pos.x + jit(i, 1) * 0.5, 1.75, q.pos.z + jit(i, 2) * 0.5);
    },
    hit: (p, v) => {
      if (L.t - (L.hurtT ?? -9) < 1.2 && Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 0.5) return true;      // not two in one breath
      for (const b of [van, parked]) { _v.copy(p); b.worldToLocal(_v); if (Math.abs(_v.x) < 1.02 && Math.abs(_v.z) < 2.58 && _v.y < 2.74) { sfx.tileShield?.(p); return true; } }
      const on = (o, r, h) => Math.hypot(p.x - o.pos.x, p.z - o.pos.z) < r && p.y < o.pos.y + h;
      if (player.carry === 'shield' && L.raise > 0.45 ? on(player, 0.72, 2.15) : on(player, 0.4, 1.85)) {
        // it bursts a step out from his eyes, over the shield: breaking at his face, the shards flew past the camera as squares half a screen wide
        const d = Math.hypot(v.x, v.z) || 1; p.set(player.pos.x - v.x / d * 1.1, player.pos.y + 2.3, player.pos.z - v.z / d * 1.1);
        if (player.carry === 'shield' && L.raise > 0.45) { L.blocked++; sfx.tileShield?.(p); state.shake = Math.min(1, state.shake + 0.45); }
        else { L.hits++; sfx.thud?.(p); state.flashHit?.(p); state.shake = 1; L.hurtT = L.t; player.vel.multiplyScalar(0.25); if (!L.m6 && L.t - (L.warned ?? -20) > 14 && player.carry === 'shield') { L.warned = L.t; talk(HINT_TALK); } }
        return true;
      }
      for (const e of L.extras) if (e.o.carry === 'shield' && on(e.o, 0.6, 2.05)) { sfx.tileShield?.(p); return true; }
      if (L.markMraz && on(mraz.o, 0.8, 1.7)) { L.markMraz = false; mrazDown(); return true; }
      return false;
    },
  });
  const yard = L.yard = new Yard(roof);
  /** Struck on the shoulder: the shield falls, he goes down on one knee and holds the arm. */
  function mrazDown() {
    const o = mraz.o; if (mraz.down) return; mraz.down = true; mraz.dest = null; mraz.cover = false; o.carry = 'empty'; o.rest = 'hurt'; o.crouch = true; o.guard = 0; o.roofGuard = 0; if (o.baton) o.baton.visible = false; sfx.thud?.(o.pos); sfx.tileShield?.(o.pos); mraz.fall = 0;
  }
  function tickMraz(dt) {
    const o = mraz.o; if (mraz.fall != null && mraz.fall < 1 && o.shield) { mraz.fall = Math.min(1, mraz.fall + dt / 0.55); const k = mraz.fall * mraz.fall, x = o.pos.x - 0.75, z = o.pos.z + 0.35; o.shield.position.set(lerp(o.pos.x, x, k), lerp(1.15, 0.06, k), lerp(o.pos.z + 0.3, z, k)); o.shield.rotation.set(-Math.PI / 2 * k, 0.7, 0, 'YXZ'); if (mraz.fall >= 1) sfx.clang?.(o.shield.position); }
    if (mraz.follow) { const F = V(-Math.sin(state.camYaw), 0, -Math.cos(state.camYaw)); mraz.dest = inShelter(player.pos) ? { x: 43.2, z: 71.2, v: 1.8 } : { x: player.pos.x - F.x * 0.95 - F.z * 0.25, z: player.pos.z - F.z * 0.95 + F.x * 0.25, v: 2.4 }; }
  }
  const spots = { 'Štefko': [44.4, 64.7, true], 'Hudák': [43.2, 71.9], 'Daniš': [43.4, 73.2], 'Kollár': [44.7, 72.6], 'Veliteľ čaty': [43.2, 70.4] };
  function attack() {
    L.step = 'attack'; done('squad'); setTension(0.95); roof.start(3, 2.6); L.markMraz = true; L.turnTo = { x: 56, z: 52, t: 1.6, p: 0.24 }; line.length = 0; talk(ATTACK_TALK); L.attackT = 0; const m = L.team; if (m) { m.leave = true; m.route = [{ x: 50.5, z: 81, wait: 999, yaw: Math.PI }]; m.i = 0; m.wait = 0; }
    for (const [n, [x, z, c]] of Object.entries(spots)) { const e = byName(n); e.o.rest = null; e.dest = { x, z, run: true, face: V(54, 0, 53) }; e.cover = !!c; }
    mateTo(44.5, 70.2, V(54, 0, 53));
  }
  function gasUp() {
    const o = kol.o, can = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.15, 14), std('#5b6156', 0.5, 0.5)), to = V(56, 7.5, 52.6); can.castShadow = true; o.yaw = Math.atan2(to.x - o.pos.x, to.z - o.pos.z);
    o.toss(can, (p) => { const from = p ?? V(o.pos.x, 1.9, o.pos.z), T = 1.7, v = to.clone().sub(from).divideScalar(T); v.y += 4.9 * T; L.can = { can, p: from.clone(), v, t: 0, T }; });
  }
  function tickCan(dt) { const c = L.can; if (!c) return; c.t += dt; c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); c.can.position.copy(c.p); c.can.rotation.x += 9 * dt; if (c.t >= c.T) { L.can = null; c.can.position.set(56, 7.6, 52.5); roof.gas(c.can.position); talk(ORDER_TALK, startMarch); } }
  // the column: shields in front (Štefko and the player), the commander behind them, then the rest two by two
  const COL = [['Štefko', -0.75, 0], ['Veliteľ čaty', 0.0, 1.9], ['Hudák', -0.8, 3.3], ['Daniš', 0.7, 3.4], ['Kollár', -0.6, 4.8]], LANE = 45.2, colAt = () => LANE + 0.8;
  function startMarch() { L.step = 'march'; L.head = 63.2; L.marchT = 0; setTension(0.6); for (const [n] of COL) { const e = byName(n); e.cover = false; e.o.rest = null; } }
  const END_Z = 15.5;
  function tickMarch(dt) {
    L.marchT += dt; const by = Math.abs(player.pos.z - L.head) < 3.2 && Math.abs(player.pos.x - colAt()) < 3.5, v = L.salvo > 0 ? 0.5 : 1.05;
    L.headV = damp(L.headV ?? 0, L.marchT > 5 && by && L.head > END_Z && !L.stand ? v : 0, 2.5, dt); L.head -= L.headV * dt;
    for (const [n, x, b] of COL) { const e = byName(n), late = L.head < 24 ? smooth(clamp((24 - L.head) / 6, 0, 1)) : 0, wall = { 'Hudák': [-2.1, 0.7], 'Daniš': [2.2, 0.8], 'Kollár': [-3.2, 1.8] }[n], X = LANE + (wall ? lerp(x, wall[0], late) : x), z = L.head + (wall ? lerp(b, wall[1], late) : b); e.dest = { x: X, z, v: Math.hypot(e.o.pos.x - X, e.o.pos.z - z) > 1.6 ? 2.6 : L.headV + 0.25, face: Math.PI }; e.cover = L.salvo > 0; }      // before block C the column opens into a line
    ai.task.set(LANE + 1.75, 0, L.head + 1.9); ai.faceAt = _look2.set(LANE, 0, L.head - 30); ai.runFrom = 6;
    if (L.head < 50.5 && !L.m2) { L.m2 = true; L.salvo = 10; roof.gasT = -1; roof.start(2, 1.7); setTension(0.95); talk(SALVO_TALK); }
    if (L.salvo > 0 && (L.salvo -= dt) <= 0) { roof.stop(); yard.throwing = false; setTension(0.6); }
    if (L.head < 38 && !L.m1) { L.m1 = true; yard.start(); }
    if (L.head < 33 && !L.m4) { L.m4 = true; talk(YARD_TALK); setTension(0.8); }
    if (L.head < 23.5 && !L.m5) { L.m5 = true; yard.throwing = true; L.salvo = 11; talk(HINT_TALK); setTension(1); }
    if (L.m5 && L.salvo <= 0 && !L.m6) { L.m6 = true; yard.leave(); talk(STAND_TALK); L.stand = L.head <= END_Z + 1.5; }
    if (L.m6 && L.head <= END_Z + 1.5 && !L.m3) { L.m3 = L.stand = true; done('march'); talk(MARCH_TALK); talk(END_TALK, win); }
  }
  const _look2 = V(0, 0, 0);
  const stop = (e) => { e.dest = { x: e.o.pos.x, z: e.o.pos.z, face: player.pos }; };
  /** What is to be done now, where, and what [E] does there. */
  function goal() {
    if (L.phase !== 'foot') return null; const s = L.step;
    if (s === 'report') return { at: cmd.pos, t: 'Veliteľ', r: 2.7, auto: true, go: () => { L.step = 'listen'; talk(REPORT_TALK, () => { done('report'); L.step = 'squad'; L.k = 0; }); } };
    if (s === 'squad') { const [n, t] = SQUAD_TALK[L.k], o = n === 'Psovod' ? L.team?.o : man(n); if (!o) { attack(); return null; } return { at: o.pos, t: n, r: 2.5, e: 'Prihovoriť sa [E]', go: () => { L.step = 'listen'; L.k++; talk(t, () => { if (L.k < SQUAD_TALK.length) L.step = 'squad'; else { L.roofLook = 2.2; L.step = 'pause'; L.pauseT = 1.5; } }); } }; }
    if (s === 'attack') return { at: V(SHELTER.x, 0, SHELTER.z), t: 'Do krytu', r: 0, ok: inShelter(player.pos) && mraz.down, go: () => { done('attack'); L.step = 'listen'; talk(COVER_TALK, () => { L.step = 'shield'; kol.dest = { x: 43.5, z: 64.4, face: V(54, 0, 53) }; }); } };
    if (s === 'shield') return { at: shieldProp.position, t: 'Štít', r: 1.9, e: 'Vziať štít [E]', go: takeShield };
    if (s === 'mraz') return { at: mraz.o.pos, t: 'Mráz', r: 1.9, e: 'Zdvihnúť Mráza [E]', go: () => { L.step = 'back'; player.signal?.('move'); talk(MRAZ_TALK); mraz.o.crouch = false; mraz.follow = true; } };
    if (s === 'back') return { at: V(SHELTER.x, 0, SHELTER.z), t: 'Do krytu', r: 0, ok: inShelter(player.pos) && inShelter(mraz.o.pos), go: () => { done('mraz'); L.step = 'listen'; mraz.follow = false; mraz.o.crouch = true; mraz.dest = { x: 43.2, z: 71.2, face: -Math.PI / 2 }; talk(GAS_TALK, gasUp); } };
    if (s === 'march') return { at: V(colAt(), 0, L.head - 0.2), t: 'Do radu', r: 0, near: 1.6 };
    return null;
  }
  function takeShield() { shieldProp.visible = false; player.shield = shieldProp; shieldProp.visible = true; player.baton = batonProp; batonProp.visible = true; player.carry = 'shield'; sfx.clack?.(0.5, player.pos); L.step = 'mraz'; L.tipT = 7; say1('Drž <b>pravé tlačidlo</b>: štít nad hlavu'); }
  function win() {
    if (L.won) return; L.won = true; state.finished = true; setTension(0.4);
    try { const p = JSON.parse(localStorage.getItem('leopoldov_progress') || '{}') || {}; p.arrival = true; localStorage.setItem('leopoldov_progress', JSON.stringify(p)); } catch { /* private mode */ }
    const st = $('#arrStats'); if (st) st.textContent = `Čas ${Math.floor(L.t / 60)}:${String(Math.floor(L.t % 60)).padStart(2, '0')} · Škridle na štíte ${L.blocked} · Zásahy ${L.hits}`;
    setTimeout(() => { $('#banner').hidden = false; if (document.pointerLockElement) document.exitPointerLock?.(); }, 600);
  }
  const _g = V(0, 0, 0);
  function drawGoal(G) {
    const show = G && L.fpv !== undefined && !(G.near && dist(G.at) < G.near) && dist(G.at) > 1.2; goalEl.classList.toggle('on', !!show); if (!show) return;
    _g.copy(G.at); _g.y += G.at === shieldProp.position ? 0.75 : 2.15; const behind = _g.clone().sub(camera.position).dot(camera.getWorldDirection(_look2.clone())) < 0; _g.project(camera); let x = (_g.x * 0.5 + 0.5) * innerWidth, y = (-_g.y * 0.5 + 0.5) * innerHeight; if (behind) { x = innerWidth - x; y = innerHeight - 90; }
    x = clamp(x, 60, innerWidth - 60); y = clamp(y, 90, innerHeight - 90); goalEl.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -100%)`; const h = `${G.t}<i>${Math.round(dist(G.at))} m</i>`; if (goalEl.dataset.h !== h) { goalEl.dataset.h = h; goalEl.innerHTML = h; }
  }

  L.start = () => {
    L.t = L.td = 0; g.voice?.preload('arrival'); cap.classList.add('on'); setTimeout(() => cap.classList.remove('on'), 5200); active(); setTension(0.3);
    L.engine = true; ENGINE_SPOTS.push(L.motor = [van.position.x, van.position.z]); talk(RIDE_TALK);
  };
  L.unarmed = true; L.fpv = true;
  L.key = (code) => {
    if (code === 'KeyE') {
      if (L.ask) { L.ask = false; showPass(); return true; }
      if (L.phase === 'exit' && L.canOut && L.me.hold) { playerOut(); return true; }
      const G = goal(); if (G?.e && dist(G.at) < G.r) { G.go(); return true; } return L.phase !== 'foot';
    }
    if (L.phase === 'foot' && code === 'KeyV') { L.fpv = !L.fpv; state.freezeCam = L.fpv; state.chest = player.firstPerson = L.fpv; L.eyeS = null; if (!L.fpv) noHead(false); return true; }
    return /^Key[KRFGTBX]$/.test(code) || (L.phase !== 'foot' && /^(Key[VC]|Space)$/.test(code));      // nothing to do with those here
  };
  L.prompt = () => { const G = goal(); return G?.e && dist(G.at) < G.r ? G.e : null; };
  L.objectivePos = () => (L.phase !== 'foot' ? STOP : goal()?.at ?? cmd.pos);
  function showPass() { say1(''); L.passT = 0; talk(PASS_TALK, () => { L.saluteT = 0; }); }
  L.update = (dt) => {
    L.t += dt; tickTalk(dt); tickGate(dt);
    if (L.motor) { L.motor[0] = van.position.x; L.motor[1] = van.position.z + (L.engine ? 3 : 400); }
    if (L.phase === 'ride') {
      const before = L.td; L.td = L.gateOpen ? L.td + dt : Math.min(GATE_T, L.td + dt); placeVan(dt);
      if (L.td > 20 && !L.g1) { L.g1 = true; byGuard.dest = { x: 46.9, z: 127.05, face: -Math.PI / 2, v: 1.3 }; guard.signal?.('halt'); }
      if (L.td >= GATE_T - 0.6 && !L.g2) { L.g2 = true; talk(GATE_TALK, () => { L.ask = true; L.askT = 0; say1('<kbd>E</kbd> Ukázať preukaz'); }); }
      if (L.g2 && !L.gateOpen) L.glance = [L.speaking === 'HUDEC' ? -0.2 : -1.12, -0.06]; else L.glance = L.gateOpen && L.td < 31 ? [0, -0.04] : null;
      if (L.ask && (L.askT += dt) > 9) { L.ask = false; showPass(); }
      if (before < 53 && L.td >= 53) { van.localToWorld(_v.set(-0.2, 2.62, 1.9)); tileSmash(_v); sfx.tileShield?.(_v); sfx.crash?.(_v); state.shake = 1; vanBody.bv -= 7; line.length = 0; talk(TILE_TALK); setTension(0.7); }
      if (L.td >= RIDE) startExit();
    } else if (L.phase === 'exit') tickExit(dt);
    else {
      tickSideDoor(dt); if (hud.exit && !hud.exit.done) van.userData.open?.('fl', hud.exit.door);
      const G = goal(); if (G && (G.auto ? dist(G.at) < G.r : G.ok)) G.go(); drawGoal(goal());
      if (L.step === 'pause' && (L.pauseT -= dt) <= 0) attack();
      if (L.step === 'attack' && (L.attackT += dt) > 5 && !mraz.down) { L.markMraz = false; mrazDown(); }
      if (L.tipT > 0 && ((L.tipT -= dt) <= 0 || L.blocked)) { L.tipT = 0; say1(''); }
      if (L.step === 'march') tickMarch(dt); tickMraz(dt); tickCan(dt);
      const up = player.carry === 'shield' && (mouse.rmb || L.botRaise); L.raise = damp(L.raise ?? 0, up ? 1 : 0, 9, dt); if (player.carry === 'shield') { player.guard = up ? 1 : 0; player.roofGuard = L.raise; }
    }
    roof.update(dt); yard.update(dt, player.pos);
    if (player.riding) L.me.place(); if (partner.riding) L.mate.place();
    player.aimPoint.y = Math.max(player.aimPoint.y, -5); tickExtras(dt); tickTeam(dt); L.mirrors = L.phase !== 'foot';
  };
  // after everyone's animation: the men in the van in their places, then the camera
  L.late = (dt) => {
    if (L.phase === 'ride') { placeVan(0); seatDriver(dt); }
    else if (!hud.exit) seatDriver(dt);
    player.rifle.visible = false; partner.rifle.visible = false; partner.carry = 'empty';
    if (partner.riding || !L.mate.done) { L.mate.update(L.phase === 'foot' && !L.mate.hold ? dt : 0); }
    calm(partner, dt);
    if (player.riding) { L.me.update(L.me.hold ? 0 : dt); calm(player, dt); placePass(); noHead(true); cabCamera(dt); }
    else if (L.fpv) { calm(player, dt); noHead(true); eyeCamera(dt); }
    if (L.mirrors) { L.mirrors = false; van.userData.updateMirrors?.(); }      // everybody sits where the picture will show him
  };
  L.idle = (dt) => { if (player.riding) { L.me.place(); player.root.updateMatrixWorld(true); } if (partner.riding) L.mate.place(); tickExtras(dt); tickTeam(dt); if (L.phase === 'ride') L.late(dt); };
  L.ambient = () => {};
  L.debug = { van, drive, everyone, cmd, driver, get step() { return L.step; }, goal, talk, line, roof, hud, man, attack, pass, guard };
  L.td = 0; player.carry = 'empty'; partner.carry = 'empty';
  // first frame: van at the start, camera in the cab (the title screen shows the road ahead)
  placeVan(0); L.me.place(); L.mate.place(); seatDriver(0); L.me.update(0); L.mate.update(0); cabCamera(0);
  return L;
}
