// Leopoldovská vzbura — level "Kanál K-7" (level-underground.html), a separate page.
// Night yard: an armed officer with a closed-circuit breathing apparatus on his back slings the rifle and goes down the
// manhole (first person, hand under hand, the steps slick and one of them loose). Below: ~280 m of precast concrete sewer,
// eight runs meeting in round ring chambers, three barred gates, one blind branch, steps up to daylight.
// Past the first gate the rioters lower hoses through the street drains and blow acetylene in: he has to put the hood on
// down there, in first person, before it knocks him out — and must not fire any more, one spark is enough.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createPipeline, bakeSet, bakeNormal, addMirror } from './ug_render.js';
import * as TEX from './ug_tex.js';
import CK_ from './ug_crawl_clips.js';
import { buildCrawl, PATH, floorY } from './ug_crawl.js';
import { ratModel } from './ug_rat.js';
import { loadOfficers, pose, setFirstPerson, DON, donWeight, donClipT, RIFLE, LADDER, STROKE } from './ug_officer.js';
import { faceTalk } from './squad_faces.js';
import { bump } from './steps.js';
import { initAudio, sfx, tone, setUnderground, setMasked, setHiss, setWaterSpace, setLampBuzz, setSteamJet, setTensionDrone, setShaftDraft, setMasterVolume, pauseAudio, duck, toggleMute, ac, loadVoices, playVoice, loadSfx } from './ug_audio.js';
loadVoices('canal'); loadSfx('canal');
import { openEpilogue } from './epilogue.js';
import { installImprove } from './improve.js';

const $ = (s) => document.querySelector(s);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const damp = (a, b, r, dt) => lerp(a, b, 1 - Math.exp(-r * dt));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const span = (t, a, b) => smooth((t - a) / (b - a));
let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const UP = new THREE.Vector3(0, 1, 0);
const params = new URLSearchParams(location.search);

/* ───────────── Renderer ───────────── */
const isMobile = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const canvas = $('#game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const BASE_PR = Math.min(devicePixelRatio, params.has('lo') || isMobile ? 1 : 1.25);
renderer.setPixelRatio(BASE_PR);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearColor(0x000000, 1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.03, 300);
camera.layers.enable(1); camera.layers.enable(2);
scene.add(camera);
const pipe = createPipeline(renderer, scene, camera, { mobile: isMobile });
pipe.setSize(innerWidth, innerHeight);
const hemi = new THREE.HemisphereLight('#6d7f99', '#1a1712', 0.0);
scene.add(hemi);

/* ───────────── Layout ───────────── */
const NODES = [[0, 0], [0, -35], [-30, -35], [-30, -75], [-5, -100], [-5, -140], [30, -140], [30, -175], [10, -195]]
  .map(([x, z]) => new THREE.Vector2(x, z));
const HW = 1.2, WT = 1.95, CEIL = 2.2, CH = 0.4, CHD = 0.3, WL = -0.14;   // half width, wall top, ceiling, channel ½w / depth, water level
const R = 1.9, D0 = Math.sqrt(R * R - HW * HW);   // ring chamber radius; where a run meets it
const CCEIL = 2.6, CFLOOR = -0.3, SURF = 6, SR = 0.42;                // chamber ceiling / floor, the yard, shaft radius
const EYE = 1.62, PR = 0.3;
const topAt = (x) => (Math.abs(x) < 0.95 ? CEIL : CEIL - (Math.abs(x) - 0.95));
const botAt = (x) => (Math.abs(x) < CH ? -CHD * Math.sqrt(1 - (x / CH) ** 2) : 0);

const segs = [];
for (let i = 0; i < NODES.length - 1; i++) {
  const a = NODES[i], b = NODES[i + 1];
  const d = b.clone().sub(a); const L = d.length(); d.divideScalar(L);
  segs.push({ i, a, b, L, dir: new THREE.Vector3(d.x, 0, d.y), lat: new THREE.Vector3(d.y, 0, -d.x) });
}
// the blind branch: off the sixth chamber, opposite the way on; the roof is down at its end
{
  const a = NODES[5], L = 21;
  segs.push({ i: 8, a, b: new THREE.Vector2(a.x - L, a.y), L, dir: new THREE.Vector3(-1, 0, 0), lat: new THREE.Vector3(0, 0, 1), dead: true });
}
const runEnd = (s) => (s.dead ? s.L : s.L - D0);
const segPoint = (s, along, x = 0, y = 0) => new THREE.Vector3(s.a.x, y, s.a.y).addScaledVector(s.dir, along).addScaledVector(s.lat, x);
const GATES = [
  { seg: 1, at: 16, kind: 'kick', label: 'Hrdzavá mreža', act: 'vylomiť pánty', hint: 'Pánty sú zhnité od hrdze. Opri sa do nej a vylom ju.' },
  { seg: 3, at: 21, kind: 'cut', label: 'Mreža s reťazou a zámkou', act: 'prestrihnúť reťaz', hint: 'Reťaz a zámka. Kliešte máš na opasku. Rýchlo, plyn hustne.' },
  { seg: 5, at: 19, kind: 'lift', label: 'Zapadnutá mreža', act: 'vytrhnúť z bahna', hint: 'Zapadla do bahna. Chyť ju oboma rukami a ťahaj, kryjem ťa.' },
];
for (const g of GATES) Object.assign(g, { open: false, prog: 0, anim: 0, jolt: 0, seen: false });
const DRAINS = [{ seg: 0, at: 22 }, { seg: 2, at: 17, hose: true }, { seg: 2, at: 26, hose: true }, { seg: 4, at: 12, hose: true }, { seg: 6, at: 24, hose: true }];
const START_SHAFT = new THREE.Vector3(0, 0, R - SR);
const endDir = new THREE.Vector3(NODES[7].x - NODES[8].x, 0, NODES[7].y - NODES[8].y).normalize();
const END_SHAFT = new THREE.Vector3(NODES[8].x, 0, NODES[8].y).addScaledVector(endDir, -(R - SR));

/* ───────────── Materials (baked on the GPU) ───────────── */
const sets = {
  wall: bakeSet(renderer, 2048, 1024, TEX.WALL, 2.2),
  ceil: bakeSet(renderer, 2048, 1024, TEX.CEIL, 2.2),
  floor: bakeSet(renderer, 2048, 512, TEX.FLOOR, 2.0),
  chan: bakeSet(renderer, 1024, 256, TEX.CHAN, 2.0),
  ring: bakeSet(renderer, 2048, 1024, TEX.RING, 2.2),
  shaft: bakeSet(renderer, 2048, 2048, TEX.SHAFT, 2.2),
  asphalt: bakeSet(renderer, 2048, 2048, TEX.ASPHALT, 3.0),
  iron: bakeSet(renderer, 512, 512, TEX.IRON, 4.0),
  rust: bakeSet(renderer, 512, 512, TEX.RUST, 3.2),
};
const waterN = bakeNormal(renderer, 1024, 1024, TEX.WATER, 1.6);
const pbr = (set, o = {}) => new THREE.MeshStandardMaterial({ map: set.alb, normalMap: set.nrm, roughnessMap: set.orm, aoMap: set.orm, aoMapIntensity: 0.85, roughness: 1, metalness: 0, vertexColors: true, ...o });
const M = {
  wall: pbr(sets.wall), ceil: pbr(sets.ceil), floor: pbr(sets.floor), chan: pbr(sets.chan),
  ring: pbr(sets.ring, { side: THREE.BackSide }), shaft: pbr(sets.shaft, { side: THREE.BackSide }), wallD: pbr(sets.wall, { side: THREE.DoubleSide }), ceilD: pbr(sets.ceil, { side: THREE.DoubleSide }),
  asphalt: pbr(sets.asphalt, { vertexColors: false }), iron: pbr(sets.iron, { vertexColors: false, metalness: 0.6 }),
  water: new THREE.MeshStandardMaterial({ color: '#0b0b09', roughness: 0.04, metalness: 0, normalMap: waterN, normalScale: new THREE.Vector2(0.45, 0.65) }),
  steel: new THREE.MeshStandardMaterial({ color: '#3b3632', roughness: 0.55, metalness: 0.85 }),
  rusty: pbr(sets.rust, { vertexColors: false, metalness: 0.58, aoMapIntensity: 0.7 }),
  galv: new THREE.MeshStandardMaterial({ color: '#7a7d7c', roughness: 0.45, metalness: 0.9 }),
  cable: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.5 }),
};
addMirror(M.floor, pipe.mirror); addMirror(M.water, pipe.mirror, { water: true }); addMirror(M.asphalt, pipe.mirror); addMirror(M.chan, pipe.mirror, { strength: 0.6 });

/* ───────────── Geometry helpers ───────────── */
// vertex colour: big, slow variation so tiles don't repeat visibly; darker up in the haunches
const tint = (along, x, y, k = 0) => {
  const n = Math.sin(along * 0.37 + k) * 0.5 + Math.sin(along * 1.13 + x * 2 + k * 3) * 0.3 + Math.sin(along * 0.071 + 2) * 0.4;
  const v = 0.92 + n * 0.08;
  const corner = y > WT - 0.15 && Math.abs(x) > 0.9 ? 0.75 : 1;
  return [v * corner, v * corner, v * corner * 0.98];
};
// everything underground belongs to a section (a run or a chamber); only those around you are drawn
const sect = {}; let cur = null;
function section(name) { cur = name ? sect[name] || (scene.add(sect[name] = new THREE.Group()), sect[name]) : scene; }
section('');
function mesh(geo, mat, { layer = 0, cast = false, receive = true } = {}) {
  const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = receive; m.layers.set(layer); cur.add(m); return m;
}
function buildGeo(pos, nor, uv, col, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
// the box culvert's cross-section: edges with inside normals and a material
function profile() {
  const E = [];
  const ed = (p0, p1, n0, n1, m) => E.push({ p0, p1, n0, n1: n1 || n0, m });
  ed([-HW, 0], [-CH, 0], [0, 1], null, 'floor');
  const N = 12;
  for (let k = 0; k < N; k++) {
    const a0 = Math.PI + Math.PI * k / N, a1 = Math.PI + Math.PI * (k + 1) / N;
    const pt = (a) => [CH * Math.cos(a), CHD * Math.sin(a)], nn = (a) => { const v = new THREE.Vector2(-Math.cos(a) / CH, -Math.sin(a) / CHD).normalize(); return [v.x, v.y]; };
    ed(pt(a0), pt(a1), nn(a0), nn(a1), 'chan');
  }
  ed([CH, 0], [HW, 0], [0, 1], null, 'floor');
  ed([HW, 0], [HW, WT], [-1, 0], null, 'wall');
  const s2 = Math.SQRT1_2;
  ed([HW, WT], [0.95, CEIL], [-s2, -s2], null, 'ceil');
  ed([0.95, CEIL], [-0.95, CEIL], [0, -1], null, 'ceil');
  ed([-0.95, CEIL], [-HW, WT], [s2, -s2], null, 'ceil');
  ed([-HW, WT], [-HW, 0], [1, 0], null, 'wall');
  return E;
}
const PROFILE = profile();
function uvFor(m, along, x, y, u) {
  if (m === 'wall') return [along / 4, y / 2.4];
  if (m === 'ceil') return [along / 4, (x + HW) / 2.4];
  if (m === 'floor') return [along / 4, (Math.abs(x) - CH) / (HW - CH)];
  return [along / 4, u];
}

function buildRun(s) {
  section('r' + s.i);
  const s0 = D0, s1 = runEnd(s);
  const parts = {};
  let u = 0;
  for (const e of PROFILE) {
    const P = parts[e.m] || (parts[e.m] = { pos: [], nor: [], uv: [], col: [], idx: [], n: 0 });
    const len = Math.hypot(e.p1[0] - e.p0[0], e.p1[1] - e.p0[1]);
    const steps = Math.max(2, Math.round(s1 - s0));
    const base = P.n;
    for (let k = 0; k <= steps; k++) {
      const along = lerp(s0, s1, k / steps);
      for (const [p, n, uu] of [[e.p0, e.n0, u], [e.p1, e.n1, u + len]]) {
        const w = segPoint(s, along, p[0], p[1]);
        P.pos.push(w.x, w.y, w.z);
        const nn = new THREE.Vector3().addScaledVector(s.lat, n[0]).addScaledVector(UP, n[1]);
        P.nor.push(nn.x, nn.y, nn.z);
        P.uv.push(...uvFor(e.m, along, p[0], p[1], uu));
        P.col.push(...tint(along + s.i * 40, p[0], p[1], s.i));
        P.n++;
      }
    }
    const A = new THREE.Vector3(...P.pos.slice(base * 3, base * 3 + 3)), B = new THREE.Vector3(...P.pos.slice(base * 3 + 3, base * 3 + 6)), C = new THREE.Vector3(...P.pos.slice(base * 3 + 6, base * 3 + 9));
    const flip = B.clone().sub(A).cross(C.clone().sub(A)).dot(new THREE.Vector3(...P.nor.slice(base * 3, base * 3 + 3))) < 0;
    for (let k = 0; k < steps; k++) {
      const a = base + k * 2, b = a + 1, c = a + 3, d = a + 2;
      if (flip) P.idx.push(a, c, b, a, d, c); else P.idx.push(a, b, c, a, c, d);
    }
    if (e.m === 'chan') u += len;
  }
  for (const [m, P] of Object.entries(parts)) mesh(buildGeo(P.pos, P.nor, P.uv, P.col, P.idx), M[m], { layer: m === 'floor' || m === 'chan' ? 2 : 0 });
  // flowing water in the channel
  const wg = new THREE.PlaneGeometry(CH * 2 - 0.02, s1 - s0, 1, Math.round(s1 - s0)); wg.rotateX(-Math.PI / 2);
  const uvw = wg.attributes.uv; for (let k = 0; k < uvw.count; k++) uvw.setXY(k, uvw.getX(k) * 0.4, (1 - uvw.getY(k)) * (s1 - s0) / 2);
  const w = mesh(wg, M.water, { layer: 2 });
  w.position.copy(segPoint(s, (s0 + s1) / 2, 0, WL)); w.rotation.y = Math.atan2(s.dir.x, s.dir.z);
  // services: cables on the left wall feeding the lamps, a rusty water main with clamps on the right
  const run = (x, y, r, mat, every) => {
    const pg = new THREE.CylinderGeometry(r, r, s1 - s0, 12, 1, true); pg.rotateX(Math.PI / 2);
    { const uv = pg.attributes.uv, ku = Math.max(1, Math.round(2 * Math.PI * r / 0.5)), kv = (s1 - s0) / 0.5;   // ~0.5 m texture tiles: not one tile stretched over the whole run (read as a wooden rail)
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ku, uv.getY(i) * kv); }
    const p = mesh(pg, mat, { cast: true }); p.position.copy(segPoint(s, (s0 + s1) / 2, x, y)); p.rotation.y = Math.atan2(s.dir.x, s.dir.z);
    const yaw = Math.atan2(s.dir.x, s.dir.z), side = Math.sign(x), wallX = side * HW;
    if (r < 0.05) {                                           // cables: a cleat every so often
      for (let a = s0 + 0.6; a < s1; a += every) {
        const cl = mesh(new THREE.BoxGeometry(0.05, r * 2 + 0.05, 0.05), M.galv, { cast: true });
        cl.position.copy(segPoint(s, a, side * (HW - 0.03), y)); cl.rotation.y = yaw;
      }
      return;
    }
    // the water main: cast-iron lengths with a bell socket every 5 m and a lead-caulked collar, carried on wall brackets
    // (a flat bar bolted to the wall with a U strap round the pipe), not one seamless tube on little cubes
    const sockets = [], brackets = [], place = (g, a, dx, dy) => { const w = segPoint(s, a, x + dx, y + dy); g.rotateY(yaw); g.translate(w.x, w.y, w.z); return g; };
    for (let a = s0 + 2.1; a < s1 - 0.3; a += 5) {
      const bell = new THREE.CylinderGeometry(r * 1.32, r * 1.32, 0.15, 14, 1, false); bell.rotateX(Math.PI / 2);
      const lip = new THREE.CylinderGeometry(r * 1.2, r * 1.32, 0.03, 14, 1, true); lip.rotateX(Math.PI / 2); lip.translate(0, 0, 0.09);
      const lead = new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.02, 14, 1, true); lead.rotateX(Math.PI / 2); lead.translate(0, 0, 0.11);
      sockets.push(place(bell, a, 0, 0), place(lip, a, 0, 0), place(lead, a, 0, 0));
    }
    for (let a = s0 + 0.9; a < s1; a += every) {
      const dist = Math.abs(wallX - x), bar = new THREE.BoxGeometry(dist, 0.04, 0.05); bar.translate(side * dist / 2, -r - 0.02, 0);
      const plate = new THREE.BoxGeometry(0.012, 0.16, 0.08); plate.translate(side * (Math.abs(wallX - x) - 0.006), -r - 0.03, 0);
      const strap = new THREE.TorusGeometry(r + 0.006, 0.007, 5, 16);                // the ring clamp round the pipe
      const bolt = new THREE.CylinderGeometry(0.008, 0.008, 0.03, 6); bolt.rotateZ(Math.PI / 2); bolt.translate(side * (Math.abs(wallX - x) - 0.018), -r - 0.08, 0);
      brackets.push(place(bar, a, 0, 0), place(plate, a, 0, 0), place(strap, a, 0, 0), place(bolt, a, 0, 0));
    }
    const nonIdx = (gs) => gs.map((g) => (g.index ? g.toNonIndexed() : g));
    if (sockets.length) mesh(mergeGeometries(nonIdx(sockets)), mat, { cast: true });
    if (brackets.length) mesh(mergeGeometries(nonIdx(brackets).map((g) => { if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; })), M.galv, { cast: true });
  };
  run(-HW + 0.09, 2.02, 0.022, M.cable, 1.5);
  run(-HW + 0.07, 1.93, 0.012, M.cable, 1e9);
  run(HW - 0.14, 1.55, 0.1, M.rusty, 2.0);
  // bočné parné výduchy a odtoky bližšie ku kotolni (zlúčené v mergeGeometries = 0 extra draw calls)
  if (s.i >= 5 && !s.dead) {
    for (let a = s0 + 5.5; a < s1 - 4; a += 9.5) {
      if (GATES.some((g) => g.seg === s.i && Math.abs(g.at - a) < 2.2)) continue;
      const side = Math.floor(a) % 2 ? 1 : -1;
      const vp = segPoint(s, a, side * (HW - 0.1), 1.05);
      const pipeG = new THREE.CylinderGeometry(0.065, 0.065, 0.24, 10);
      pipeG.rotateZ(Math.PI / 2);
      const pm = mesh(pipeG, M.rusty, { cast: false });
      pm.position.copy(vp); pm.rotation.y = Math.atan2(s.dir.x, s.dir.z);
      const flange = mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.03, 10).rotateZ(Math.PI / 2), M.galv, { cast: false });
      flange.position.copy(segPoint(s, a, side * (HW - 0.02), 1.05)); flange.rotation.y = pm.rotation.y;
      const isJet = (s.i === 5 && a < 16) || (s.i === 6 && a < 18);
      let wheel = null, valvePos = null;
      if (isJet) {
        // červené ručné koleso uzatváracieho ventilu na stene 1.2 m pred prúdom pary
        valvePos = segPoint(s, a - 1.2, side * (HW - 0.12), 1.18);
        const vg = new THREE.Group(); vg.position.copy(valvePos); vg.rotation.y = Math.atan2(s.dir.x, s.dir.z);
        const redM = new THREE.MeshStandardMaterial({ color: '#b22218', roughness: 0.42, metalness: 0.55 });
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.015, 8, 16), redM); rim.rotation.y = Math.PI / 2; vg.add(rim);
        const sp1 = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.21, 0.018), redM); vg.add(sp1);
        const sp2 = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.21), redM); vg.add(sp2);
        cur.add(vg); wheel = vg;
      }
      steamVents.push({ pos: segPoint(s, a, side * (HW - 0.24), 1.05), center: segPoint(s, a, 0, 1.05), dir: s.lat.clone().multiplyScalar(-side), seg: s.i, jet: isJet, phase: steamVents.length * 2.1, wheel, valvePos, closed: false, prog: 0 });
    }
  }
}
const steamVents = [];

/* lamps: old caged bulbs on the left wall, fed by the cable; state = on, flicker or dead */
const lamps = [];
function buildLamp(s, along, state) {
  section('r' + s.i);
  const g = new THREE.Group();
  g.position.copy(segPoint(s, along, -HW + 0.03, 1.8));
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(s.dir.clone().negate(), UP, s.lat));   // local +z = into the tunnel
  cur.add(g);
  const add = (geo, mat, px, py, pz, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m; };
  add(new THREE.BoxGeometry(0.12, 0.16, 0.03), M.galv, 0, 0, 0.015);
  add(new THREE.CylinderGeometry(0.035, 0.04, 0.07, 14), M.steel, 0, -0.02, 0.06).rotation.x = Math.PI / 2;
  const bulb = add(new THREE.SphereGeometry(0.038, 18, 12), new THREE.MeshStandardMaterial({ color: '#2a2016', emissive: '#ffb050', emissiveIntensity: state === 'dead' ? 0 : 14, roughness: 0.2 }), 0, -0.02, 0.13, false);
  for (const r of [0, Math.PI / 2]) { const c = add(new THREE.TorusGeometry(0.058, 0.004, 6, 20, Math.PI), M.steel, 0, -0.02, 0.1, false); c.rotation.set(0, r === 0 ? -Math.PI / 2 : -Math.PI / 2, r); }
  add(new THREE.TorusGeometry(0.055, 0.004, 6, 20), M.steel, 0, -0.02, 0.1, false);
  g.updateMatrixWorld(true);
  lamps.push({ pos: g.localToWorld(new THREE.Vector3(0, -0.02, 0.22)), state, bulb, I: 4.5 + rnd() * 2, seed: rnd() * 100, cur: state === 'dead' ? 0 : 1, warm: s.i >= 5 && !s.dead, sparkT: 0 });
}

function colorize(g, fn) {
  const p = g.attributes.position, c = [];
  for (let k = 0; k < p.count; k++) { const cc = fn(p.getX(k), p.getY(k), p.getZ(k)); c.push(cc, cc, cc); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
}
function stencil(a, b) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d');
  // sprayed through a cut stencil: the bridges of the stencil leave gaps in the letters, a soft overspray halo, paint run down the wall
  const L = document.createElement('canvas'); L.width = 512; L.height = 256;
  const q = L.getContext('2d');
  q.fillStyle = '#e6e2d4'; q.textAlign = 'center';
  const line = (txt, y, size) => {
    q.font = `bold ${size}px "Arial Narrow", Arial, sans-serif`; q.fillText(txt, 256, y);
    const tw = q.measureText(txt).width, n = [...txt].length;
    q.save(); q.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < n; k++) { const bx = 256 - tw / 2 + (k + 0.5) * tw / n; q.fillRect(bx - size * 0.025, y - size * 0.42, size * 0.05, size * 0.12); }
    q.restore();
    for (let k = 0; k < 3; k++) { const dx = 256 - tw / 2 + Math.random() * tw; q.fillRect(dx, y, 2, 10 + Math.random() * size * 0.6); }   // runs
  };
  line(a, 120, 110); line(b, 200, 54);
  g.save(); g.filter = 'blur(4px)'; g.globalAlpha = 0.3; g.drawImage(L, 0, 0); g.restore();
  g.save(); g.filter = 'blur(0.8px)'; g.globalAlpha = 0.78; g.drawImage(L, 0, 0); g.restore();
  g.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 3000; k++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.7})`; g.fillRect(Math.random() * 512, Math.random() * 256, 1 + Math.random() * 5, 1 + Math.random() * 3); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function buildChamber(n, shaft) {
  const c = new THREE.Vector3(n.x, 0, n.y);
  const i = NODES.indexOf(n);
  section('c' + i);
  const dirs = [];
  for (const j of [i - 1, i + 1]) if (NODES[j]) dirs.push(new THREE.Vector3(NODES[j].x - n.x, 0, NODES[j].y - n.y).normalize());
  for (const s of segs) if (s.dead && s.a === n) dirs.push(s.dir.clone());
  const half = Math.asin(HW / R);
  const angs = dirs.map((d) => Math.atan2(d.x, d.z)).sort((a, b) => a - b);
  const arcs = [];
  for (let k = 0; k < angs.length; k++) {
    const a0 = angs[k] + half, a1 = (k + 1 < angs.length ? angs[k + 1] : angs[0] + Math.PI * 2) - half;
    if (a1 > a0) arcs.push([a0, a1 - a0]);
  }
  const Hh = CCEIL - CFLOOR;
  for (const [t0, tl] of arcs) {
    const g = new THREE.CylinderGeometry(R, R, Hh, Math.max(6, Math.round(tl * 14)), 6, true, t0, tl);
    const uv = g.attributes.uv, p = g.attributes.position;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (t0 + uv.getX(k) * tl) / (Math.PI * 2) * 3, (p.getY(k) + Hh / 2) / 3);
    colorize(g, (x) => 0.95 - 0.08 * Math.sin(x * 3 + i));
    mesh(g, M.ring).position.set(c.x, (CCEIL + CFLOOR) / 2, c.z);
  }
  // where a run meets the ring: a flat concrete face with the run's profile cut through it
  for (const d of dirs) {
    const sh = new THREE.Shape([new THREE.Vector2(-HW, CFLOOR), new THREE.Vector2(HW, CFLOOR), new THREE.Vector2(HW, CCEIL), new THREE.Vector2(-HW, CCEIL)]);
    sh.holes.push(new THREE.Path(PROFILE.map((e) => new THREE.Vector2(e.p0[0], e.p0[1])).reverse()));
    const g = new THREE.ShapeGeometry(sh, 8);
    const uv = g.attributes.uv, ps = g.attributes.position;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, ps.getX(k) / 4 + 0.3, Math.max(0.01, ps.getY(k) / 2.4));
    colorize(g, () => 0.9);
    const lat = new THREE.Vector3(d.z, 0, -d.x);
    const m = mesh(g, M.wallD); m.matrixAutoUpdate = false;
    m.matrix.makeBasis(lat, UP, lat.clone().cross(UP)).setPosition(c.clone().addScaledVector(d, D0));
  }
  const fg = new THREE.CircleGeometry(R, 48); fg.rotateX(-Math.PI / 2);
  const uvf = fg.attributes.uv; for (let k = 0; k < uvf.count; k++) uvf.setXY(k, uvf.getX(k) * 2, uvf.getY(k) * 2);
  colorize(fg, () => 1);
  mesh(fg, M.chan, { layer: 2 }).position.set(c.x, CFLOOR, c.z);
  const wg = new THREE.CircleGeometry(R, 48); wg.rotateX(-Math.PI / 2);
  const uvw = wg.attributes.uv; for (let k = 0; k < uvw.count; k++) uvw.setXY(k, uvw.getX(k) * 1.9, uvw.getY(k) * 1.9);
  mesh(wg, M.water, { layer: 2 }).position.set(c.x, WL, c.z);
  const cs = new THREE.Shape(); cs.absarc(0, 0, R + 0.01, 0, Math.PI * 2, false);
  if (shaft) { const h = new THREE.Path(); h.absarc(shaft.x - c.x, shaft.z - c.z, SR, 0, Math.PI * 2, true); cs.holes.push(h); }
  const cg = new THREE.ShapeGeometry(cs, 40); cg.rotateX(Math.PI / 2);
  const uvc = cg.attributes.uv, pc = cg.attributes.position; for (let k = 0; k < uvc.count; k++) uvc.setXY(k, pc.getX(k) / 4, pc.getZ(k) / 2.4);
  colorize(cg, () => 0.85);
  mesh(cg, M.ceilD).position.set(c.x, CCEIL, c.z);
  // stencilled chamber number
  const lp = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), new THREE.MeshStandardMaterial({ map: stencil(`K-7/${i + 1}`, 'STOKA B'), transparent: true, roughness: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  let back = dirs.reduce((a, d) => a.sub(d), new THREE.Vector3());
  if (back.lengthSq() < 1e-3) back = new THREE.Vector3(-dirs[0].z, 0, dirs[0].x);
  back.normalize(); if (shaft) back.applyAxisAngle(UP, 1.0);
  lp.position.copy(c).addScaledVector(back, R - 0.015).setY(1.45); lp.lookAt(c.x, 1.45, c.z); cur.add(lp);
}
// shaft: precast rings up to the yard, steel steps (stupadlá) staggered left/right on the `face` side, down to the floor
function buildShaft(p, face) {
  section(p === START_SHAFT ? 'c0' : 'c8');
  const h = SURF - CCEIL;
  const g = new THREE.CylinderGeometry(SR, SR, h, 64, 4, true);
  const uv = g.attributes.uv, ps = g.attributes.position;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 0.7, (ps.getY(k) + h / 2 + CCEIL + 0.3) / 3);
  colorize(g, () => 0.9);
  mesh(g, M.shaft).position.set(p.x, CCEIL + h / 2, p.z);
  const lat = new THREE.Vector3(face.z, 0, -face.x);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.15, 0, 0), new THREE.Vector3(-0.15, 0, -0.13), new THREE.Vector3(0.15, 0, -0.13), new THREE.Vector3(0.15, 0, 0)], false, 'catmullrom', 0.1);
  const stepGeo = new THREE.TubeGeometry(curve, 48, 0.012, 12);
  let k = 0;
  for (let y = 0.25; y < SURF - 0.1; y += 0.3, k++) {
    const base = p.clone().addScaledVector(face, SR - 0.01).addScaledVector(lat, k % 2 ? 0.12 : -0.12).setY(y);
    const st = mesh(stepGeo, M.rusty, { cast: true });
    st.position.copy(base); st.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(lat, UP, face));
  }
  return { face };
}

/* street drains: a grate in the crown; the light through it casts the bars on the floor and in the haze */
function grateCookie() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128); gr.addColorStop(0, '#fff'); gr.addColorStop(0.7, '#bbb'); gr.addColorStop(1, '#000');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#000'; for (let x = 0; x < 256; x += 256 / 9) g.fillRect(x, 0, 11, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const GRATE = grateCookie();
const GRATE_LOOK = (() => {     // what you see looking up: light between dark cast-iron bars, a rim
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#d8e2f0'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#050608'; for (let x = 0; x < 128; x += 128 / 9) g.fillRect(x, 0, 7, 128);
  g.fillRect(0, 0, 128, 10); g.fillRect(0, 118, 128, 10); g.fillRect(0, 0, 10, 128); g.fillRect(118, 0, 10, 128); g.fillRect(0, 60, 128, 6);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const beams = [];
// one shadowed, cookie-projecting spot serves the nearest drain (texture units are scarce: 16 per material)
const drainLight = new THREE.SpotLight('#a9bedb', 26, 7, 0.55, 0.25, 1.6);
drainLight.map = GRATE; drainLight.castShadow = true; drainLight.shadow.mapSize.set(512, 512); drainLight.shadow.autoUpdate = false;
drainLight.shadow.camera.near = 0.1; drainLight.shadow.camera.far = 6; drainLight.shadow.bias = -0.0008;
scene.add(drainLight, drainLight.target);
let drainAt = null;
function buildDrain(s, at) {
  section('r' + s.i);
  const p = segPoint(s, at, 0, CEIL - 0.005);
  const gm = mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: GRATE_LOOK, color: new THREE.Color(3, 3.3, 4), side: THREE.DoubleSide }));
  gm.position.copy(p); gm.rotation.set(Math.PI / 2, 0, -Math.atan2(s.dir.x, s.dir.z) + Math.PI / 2);
  beams.push({ x: p.x, z: p.z, top: CEIL, r: 0.36, dir: new THREE.Vector2(s.lat.x, s.lat.z), col: new THREE.Vector3(0.55, 0.68, 0.95).multiplyScalar(6), p, floor: segPoint(s, at, 0, -1) });
}

/* gates: bars across the culvert; a hinged leaf (kick, cut) or one that falls forward into the water (lift) */
function buildGate(g) {
  const s = segs[g.seg];
  const root = new THREE.Group(); root.matrixAutoUpdate = false;
  root.matrix.makeBasis(s.lat, UP, s.dir).setPosition(segPoint(s, g.at)); section('r' + s.i); cur.add(root);
  const piv = new THREE.Group(); root.add(piv);
  piv.position.set(g.kind === 'lift' ? 0 : -HW + 0.05, g.kind === 'lift' ? -CHD : 0, 0);
  const add = (geo, x, y, z = 0) => { const m = new THREE.Mesh(geo, M.rusty); m.position.set(x - piv.position.x, y - piv.position.y, z); m.castShadow = true; m.receiveShadow = true; piv.add(m); return m; };
  for (let x = -HW + 0.08; x <= HW - 0.07; x += 0.13) {
    const y0 = botAt(x) + 0.02, y1 = topAt(x) - 0.03;
    add(new THREE.CylinderGeometry(0.014, 0.014, y1 - y0, 8), x, (y0 + y1) / 2);
  }
  for (const y of [0.3, 1.1, 1.85]) add(new THREE.BoxGeometry(HW * 2 - 0.08, 0.05, 0.012), 0, y);
  add(new THREE.BoxGeometry(0.05, CEIL, 0.03), -HW + 0.05, CEIL / 2);
  if (g.kind === 'kick') {
    // 1. mreža: uhrdzavené pánty na ľavom ráme + opadaná omietka pri stene
    for (const hy of [0.42, 1.72]) {
      add(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 10), -HW + 0.05, hy, 0.035);
      add(new THREE.BoxGeometry(0.16, 0.06, 0.02), -HW + 0.12, hy, 0.025);
    }
    for (let k = 0; k < 4; k++) {
      const ch = new THREE.DodecahedronGeometry(0.045 + k * 0.014, 0); ch.scale(1.2, 0.55, 0.9); colorize(ch, () => 0.65);
      const m = new THREE.Mesh(ch, M.wallD); m.position.set(-HW + 0.08 + k * 0.07, 0.03, (k % 2 ? 0.16 : -0.14)); m.rotation.set(k, k * 1.4, 0.4); root.add(m);
    }
  } else if (g.kind === 'cut') {
    // 2. mreža: kovová reťaz (5 článkov) a lesklý mosadzný visiaci zámok so strmeňom
    const brass = new THREE.MeshStandardMaterial({ color: '#c49f4e', metalness: 0.92, roughness: 0.24 });
    const shackleMat = new THREE.MeshStandardMaterial({ color: '#9ca0a2', metalness: 0.94, roughness: 0.28 });
    const lockG = new THREE.Group(); lockG.position.set(HW - 0.18 - piv.position.x, 1.0 - piv.position.y, 0.055); piv.add(lockG);
    lockG.add(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.09, 0.032), brass));
    const sh = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 8, 16, Math.PI), shackleMat); sh.position.y = 0.045; lockG.add(sh);
    g.lock = lockG;
    const chainG = new THREE.Group(); piv.add(chainG);
    for (let k = 0; k < 5; k++) {
      const lk = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 6, 14), M.galv);
      lk.position.set(HW - 0.14 - piv.position.x + (k - 2) * 0.032, 1.09 - piv.position.y + Math.sin(k) * 0.015, 0.035 + (k % 2) * 0.012);
      lk.rotation.set(k % 2 ? 0.4 : 1.1, k * 0.55, 0.3);
      chainG.add(lk);
    }
    g.chain = chainG;
  } else if (g.kind === 'lift') {
    // 3. mreža: nánosy tmavého bahna a zachytenej buriny pri hladine vody + teplá žiara kotolne spoza nej
    const mudMat = new THREE.MeshStandardMaterial({ color: '#1b1610', roughness: 0.42, metalness: 0.05 });
    const weedMat = new THREE.MeshStandardMaterial({ color: '#1b2615', roughness: 0.65 });
    for (let k = 0; k < 7; k++) {
      const gx = -HW + 0.25 + k * 0.32;
      const cl = new THREE.DodecahedronGeometry(0.065 + (k % 3) * 0.025, 0); cl.scale(1.4, 0.7, 0.8);
      const m = new THREE.Mesh(cl, k % 2 ? mudMat : weedMat);
      m.position.set(gx - piv.position.x, WL + 0.06 - piv.position.y, (k % 2 ? 0.02 : -0.02));
      m.rotation.set(k * 0.7, k * 1.1, 0.3); piv.add(m);
    }
    // teplá jantárová žiara kotolne presvitajúca spoza 3. mreže (cez existujúci lamp pool = 0 nových lightov)
    const glowBulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshStandardMaterial({ color: '#3b1e08', emissive: '#ff8a2b', emissiveIntensity: 16 }));
    const glowPos = segPoint(s, g.at + 3.8, 0.45, 1.35);
    glowBulb.position.copy(glowPos); cur.add(glowBulb);
    lamps.push({ pos: glowPos, state: 'on', bulb: glowBulb, I: 8.2, seed: 7.1, cur: 1, warm: true });
  }
  g.piv = piv;
}

/* ───────────── Build the sewer ───────────── */
for (const s of segs) {
  buildRun(s);
  let k = 0;
  for (let a = D0 + 4 + rnd() * 3; a < s.L - D0 - 4 && !(s.dead && k > 1); a += 8 + rnd() * 3, k++) {
    if (GATES.some((g) => g.seg === s.i && Math.abs(g.at - a) < 1.5) || (s.i === 4 && a > 15.5 && a < 30.5)) continue;
    const r = rnd();
    const isMidFault = (s.i === 1 || s.i === 3 || s.i === 5) && k === 1;
    buildLamp(s, a, isMidFault ? 'fault' : k === 0 ? (s.i === 5 ? 'dead' : 'on') : s.dead ? 'flicker' : r < 0.68 ? 'on' : r < 0.87 ? 'flicker' : 'dead');
  }
}
NODES.forEach((n, i) => buildChamber(n, i === 0 ? START_SHAFT : i === NODES.length - 1 ? END_SHAFT : null));
buildShaft(START_SHAFT, new THREE.Vector3(0, 0, 1));
const endShaft = buildShaft(END_SHAFT, endDir.clone().negate());
/* red acetylene hoses: parked above the grates until somebody up there feeds them through */
const hoses = [];
function buildHose(s, at) {
  const g = new THREE.Group(), k = hoses.length;
  const pts = [[0, 2.5, 0], [0.01, 1.9, 0.02], [-0.04, 1.3, 0.03], [0.03, 0.85, -0.02], [0.1, 0.62, -0.05]].map((q) => new THREE.Vector3(...q));
  const red = new THREE.MeshStandardMaterial({ color: '#7d1410', roughness: 0.5 });
  const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.013, 10), red); g.add(t);
  const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.015, 0.09, 14), new THREE.MeshStandardMaterial({ color: '#b08d4a', roughness: 0.3, metalness: 1 })); noz.position.set(0.118, 0.58, -0.058); noz.rotation.set(-0.15, 0, 0.4); g.add(noz);
  g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  const home = segPoint(s, at, k % 2 ? 0.12 : -0.1, 0); g.position.copy(home).y = 2.4; section('r' + s.i); cur.add(g);
  hoses.push({ g, home, drop: 0, vol: 0, s, at, seed: k * 1.7 });
}
for (const d of DRAINS) { buildDrain(segs[d.seg], d.at); if (d.hose) buildHose(segs[d.seg], d.at); }
for (const g of GATES) buildGate(g);
/* The collapse in the fifth run: a dug, propped, winding crawl through the heap (ug_crawl.js) */
section('r4'); mesh.parent = () => cur;
const CRAWL = buildCrawl({ renderer, s: segs[4], segPoint, mesh, M, pbr, rnd, quick: params.has('lo') });
const CZ0 = PATH.A, CZ1 = PATH.Z;
// daylight at the far shaft + červenkasté núdzové svetlo pri výstupnej šachte ku kotolni
{
  const sky = new THREE.Mesh(new THREE.CircleGeometry(SR, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(7.5, 8.2, 9.2) }));
  sky.rotation.x = Math.PI / 2; sky.position.copy(END_SHAFT).setY(SURF - 0.02); scene.add(sky);
  const L = new THREE.SpotLight('#e8f0f8', 95, 11, 0.22, 0.65, 1.25);
  L.map = GRATE;
  L.position.copy(END_SHAFT).setY(SURF - 0.1); L.target.position.copy(END_SHAFT).setY(-1); scene.add(L, L.target);
  beams.push({ x: END_SHAFT.x, z: END_SHAFT.z, top: SURF, r: SR * 1.12, dir: new THREE.Vector2(endDir.x, endDir.z), col: new THREE.Vector3(1.05, 1.12, 1.25).multiplyScalar(2.4) });
  // červenkasté núdzové svetlo na stene komory c8 pri šachte ku kotolni (využíva existujúci lamp pool = 0 nových lightov)
  section('c8');
  const redPos = new THREE.Vector3(NODES[8].x, 1.85, NODES[8].y).addScaledVector(endDir, -(R - 0.12));
  const redBulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), new THREE.MeshStandardMaterial({ color: '#3a0c0a', emissive: '#ff2b1c', emissiveIntensity: 18, roughness: 0.25 }));
  redBulb.position.copy(redPos); cur.add(redBulb);
  lamps.push({ pos: redPos.clone().addScaledVector(endDir, 0.14), state: 'red', bulb: redBulb, I: 6.5, seed: 3.7, cur: 1, red: true });
}
// autentické technické značenia na steny zberača (1 zdieľaný atlas + 1 zlúčený mesh = 1 draw call celkom)
{
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512;
  const g = cv.getContext('2d');
  const cell = (cx, cy, draw) => { g.save(); g.translate(cx * 512, cy * 256); draw(); g.restore(); };
  g.textAlign = 'center';
  // (0,0) KOTOLŇA →
  cell(0, 0, () => {
    g.fillStyle = 'rgba(232,226,210,0.82)'; g.font = '700 66px "Arial Narrow", Arial, sans-serif';
    g.fillText('KOTOLŇA →', 256, 118);
    g.fillStyle = 'rgba(240,178,50,0.78)'; g.font = '700 38px "Arial Narrow", Arial, sans-serif';
    g.fillText('ZBERAČ K-7 · BLOK C', 256, 178);
    g.fillRect(68, 134, 376, 5);
  });
  // (1,0) ← KOTOLŇA
  cell(1, 0, () => {
    g.fillStyle = 'rgba(232,226,210,0.82)'; g.font = '700 66px "Arial Narrow", Arial, sans-serif';
    g.fillText('← KOTOLŇA', 256, 118);
    g.fillStyle = 'rgba(240,178,50,0.78)'; g.font = '700 38px "Arial Narrow", Arial, sans-serif';
    g.fillText('ÚSEK K-7', 256, 178);
    g.fillRect(96, 134, 320, 5);
  });
  // (0,1) Výšková ryska hladiny vody
  cell(0, 1, () => {
    g.fillStyle = 'rgba(232,226,210,0.78)'; g.strokeStyle = 'rgba(232,226,210,0.78)'; g.lineWidth = 4;
    g.font = '700 34px "Arial Narrow", Arial, sans-serif'; g.fillText('MAX HLADINA +0.70m', 256, 68);
    g.beginPath(); g.moveTo(80, 108); g.lineTo(432, 108); g.stroke();
    for (let k = 0; k < 5; k++) { const y = 108 + k * 28; g.beginPath(); g.moveTo(220, y); g.lineTo(k % 2 ? 270 : 292, y); g.stroke(); }
    g.font = '600 28px "Arial Narrow", Arial, sans-serif'; g.fillText('K-7', 148, 172);
  });
  // (1,1) VÝSTUP ŠACHTA ↑
  cell(1, 1, () => {
    g.fillStyle = 'rgba(240,178,50,0.85)'; g.font = '700 62px "Arial Narrow", Arial, sans-serif';
    g.fillText('VÝSTUP ŠACHTA ↑', 256, 118);
    g.fillStyle = 'rgba(232,226,210,0.78)'; g.font = '700 38px "Arial Narrow", Arial, sans-serif';
    g.fillText('KOTOLŇA · 25 m', 256, 178);
  });
  g.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 5500; k++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.68})`; g.fillRect(rnd() * 1024, rnd() * 512, 1 + rnd() * 5, 1 + rnd() * 3); }
  const signTex = new THREE.CanvasTexture(cv); signTex.colorSpace = THREE.SRGBColorSpace;
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, transparent: true, roughness: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const signDefs = [
    [0, 10, -1, 1.35, 0, 0], [0, 26, 1, 0.72, 0, 1],
    [1, 8, -1, 1.35, 0, 0], [2, 10, 1, 0.72, 0, 1],
    [3, 12, -1, 1.35, 0, 0], [5, 7, -1, 1.35, 0, 0],
    [5, 25, 1, 0.72, 0, 1], [6, 12, -1, 1.35, 0, 0],
    [7, 9, -1, 1.4, 1, 1],
  ];
  const signGeos = [];
  for (const [si, al, side, y, cx, cy] of signDefs) {
    const s = segs[si], pl = new THREE.PlaneGeometry(0.95, 0.48);
    const uv = pl.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (cx + uv.getX(k)) * 0.5, (1 - cy - 1 + uv.getY(k) + 1) * 0.5);
    const q = new THREE.Matrix4().makeBasis(s.dir.clone().multiplyScalar(-side), UP, s.lat.clone().multiplyScalar(-side)).setPosition(segPoint(s, al, side * (HW - 0.015), y));
    pl.applyMatrix4(q);
    signGeos.push(pl);
  }
  const mergedSigns = mergeGeometries(signGeos);
  for (const sg of signGeos) sg.dispose();
  if (mergedSigns) { const sm = new THREE.Mesh(mergedSigns, signMat); sm.receiveShadow = true; scene.add(sm); }
}
// debris on the walkways: broken concrete, planks, a bucket, a tyre
// the blind end: a slab of the roof down on a heap of rubble, bent rebar, earth behind
{
  section('r8');
  const s = segs[8], W = s.L - 0.1;
  const back = mesh(new THREE.PlaneGeometry(HW * 2, CEIL + 0.4), new THREE.MeshStandardMaterial({ color: '#17120c', roughness: 1 }));
  back.position.copy(segPoint(s, W, 0, CEIL / 2 - 0.1)); back.rotation.y = Math.atan2(-s.dir.x, -s.dir.z);
  const rub = M.wallD, put = (geo, along, x, y, rx, ry, rz) => { colorize(geo, () => 0.55 + rnd() * 0.3); const m = mesh(geo, rub, { cast: true }); m.position.copy(segPoint(s, along, x, y)); m.rotation.set(rx, ry, rz); return m; };
  put(new THREE.BoxGeometry(2.6, 0.16, 1.9), W - 1.3, 0.1, 1.15, 0.12, 0.1, 0.72);
  put(new THREE.BoxGeometry(1.5, 0.15, 1.0), W - 2.2, -0.45, 0.45, 0.5, 0.7, 0.35);
  for (let k = 0; k < 190; k++) {
    const d = rnd() ** 1.6 * 3.6, h = Math.max(0, 1.95 - d * 0.62) * rnd(), r = 0.05 + rnd() ** 2 * 0.26;
    const g = new THREE.DodecahedronGeometry(r, 0); g.scale(1, 0.65 + rnd() * 0.3, 0.8 + rnd() * 0.5);
    put(g, W - d, (rnd() - 0.5) * 2.2, h, rnd() * 3, rnd() * 3, rnd() * 3);
  }
  for (let k = 0; k < 9; k++) {
    const x = (rnd() - 0.5) * 1.8, c = new THREE.CatmullRomCurve3([[0, 0, 0], [0.05, 0.25, 0.1], [(rnd() - 0.5) * 0.5, 0.45, 0.2 + rnd() * 0.3], [(rnd() - 0.5) * 0.7, 0.4 - rnd() * 0.4, 0.5 + rnd() * 0.3]].map((q) => new THREE.Vector3(...q)));
    const m = mesh(new THREE.TubeGeometry(c, 14, 0.008, 5), M.rusty, { cast: true }); m.position.copy(segPoint(s, W - 1.9 - rnd(), x, 0.9 + rnd() * 0.7)); m.rotation.y = Math.atan2(-s.dir.x, -s.dir.z) + (rnd() - 0.5);
  }
}
for (const s of segs) for (let a = D0 + 3; a < s.L - D0 - 2; a += 7 + rnd() * 9) {
  if (GATES.some((g) => g.seg === s.i && Math.abs(g.at - a) < 2) || (s.i === 4 && a > 15 && a < 31)) continue;
  const side = rnd() < 0.5 ? -1 : 1, x = side * (CH + 0.2 + rnd() * 0.5), kind = rnd();
  let geo, mat, y;
  if (kind < 0.5) { geo = new THREE.DodecahedronGeometry(0.06 + rnd() * 0.08, 0); geo.scale(1, 0.6, 1.3); mat = M.wallD; y = 0.04; }
  else if (kind < 0.75) { geo = new THREE.BoxGeometry(0.14, 0.025, 1 + rnd()); mat = new THREE.MeshStandardMaterial({ color: '#2c241b', roughness: 0.85 }); y = 0.013; }
  else if (kind < 0.9) { geo = new THREE.CylinderGeometry(0.13, 0.1, 0.26, 16, 1, true); mat = M.rusty; y = 0.13; }
  else { geo = new THREE.TorusGeometry(0.28, 0.1, 10, 24); geo.rotateX(Math.PI / 2); mat = new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.7 }); y = 0.1; }
  if (mat.vertexColors) colorize(geo, () => 0.8);
  section('r' + s.i); const m = mesh(geo, mat, { cast: true }); m.position.copy(segPoint(s, a, x, y)); m.rotation.y = rnd() * 6.28;
}

/* ───────────── The yard (intro) ───────────── */
section('');
// merge what never moves and shares a material: a run has some sixty clamps and brackets
for (const [name, g] of Object.entries(sect)) {
  const by = new Map(); g.updateMatrixWorld(true);
  for (const m of [...g.children]) if (m.isMesh && !m.isInstancedMesh && !m.material.transparent && !m.material.isMeshBasicMaterial) {
    const k = m.material.uuid + m.layers.mask + m.castShadow + m.receiveShadow + Object.keys(m.geometry.attributes).sort().join() + !!m.geometry.index; (by.get(k) || by.set(k, []).get(k)).push(m);
  }
  for (const list of by.values()) if (list.length > 1) {
    const geo = mergeGeometries(list.map((m) => m.geometry.clone().applyMatrix4(m.matrixWorld))); if (!geo) { console.warn('merge', name); continue; }
    const a = list[0], m = new THREE.Mesh(geo, a.material); m.layers.mask = a.layers.mask; m.castShadow = a.castShadow; m.receiveShadow = a.receiveShadow;
    for (const o of list) g.remove(o); g.add(m);
  }
}
const yard = new THREE.Group(); scene.add(yard);
const yardLights = [];
const fire = { pos: new THREE.Vector3(START_SHAFT.x - 6.5, SURF + 0.95, START_SHAFT.z - 5) };
function flameTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 96, 2, 32, 80, 60); gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.3, 'rgba(255,150,40,0.8)'); gr.addColorStop(1, 'rgba(120,20,0,0)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(32, 80, 26, 48, 0, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
{
  const add = (m, cast = true) => { m.castShadow = cast; m.receiveShadow = true; yard.add(m); return m; };
  const S = 70;
  const sh = new THREE.Shape([new THREE.Vector2(-S, -S), new THREE.Vector2(S, -S), new THREE.Vector2(S, S), new THREE.Vector2(-S, S)]);
  const h = new THREE.Path(); h.absarc(START_SHAFT.x, -START_SHAFT.z, SR, 0, Math.PI * 2, true); sh.holes.push(h);
  const g = new THREE.ShapeGeometry(sh, 32); g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, g.attributes.position.getX(k) / 8, g.attributes.position.getZ(k) / 8);
  const ground = add(new THREE.Mesh(g, M.asphalt), false); ground.position.y = SURF; ground.layers.set(2);
  const ring = add(new THREE.Mesh(new THREE.TorusGeometry(SR + 0.04, 0.05, 8, 40), M.iron)); ring.rotation.x = Math.PI / 2; ring.position.copy(START_SHAFT).setY(SURF + 0.005);
  const cover = add(new THREE.Mesh(new THREE.CylinderGeometry(SR + 0.06, SR + 0.06, 0.05, 40), M.iron));
  cover.position.set(START_SHAFT.x + 0.95, SURF + 0.025, START_SHAFT.z + 0.85); cover.rotation.y = 0.4;
  // perimeter wall with razor wire, the cell block behind
  const wallG = new THREE.BoxGeometry(70, 6, 0.6);
  const wuv = wallG.attributes.uv; for (let k = 0; k < wuv.count; k++) wuv.setXY(k, wuv.getX(k) * 17, wuv.getY(k) * 2.5);
  colorize(wallG, () => 1);
  add(new THREE.Mesh(wallG, M.wallD), false).position.set(0, SURF + 3, 10);
  const coil = [];
  for (let k = 0; k <= 900; k++) { const a = k * 0.25; coil.push(new THREE.Vector3(-35 + k * 70 / 900, SURF + 6.25 + Math.sin(a) * 0.22, 10 + Math.cos(a) * 0.22)); }
  add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 1800, 0.006, 4), M.galv), false);
  const blockG = new THREE.BoxGeometry(24, 12, 12);
  const buv = blockG.attributes.uv; for (let k = 0; k < buv.count; k++) buv.setXY(k, buv.getX(k) * 6, buv.getY(k) * 5);
  colorize(blockG, () => 0.7);
  add(new THREE.Mesh(blockG, M.wallD), false).position.set(-6, SURF + 6, -16);
  // cell windows: dark glass behind a steel frame and a grille of iron bars, a concrete sill under each (not flat black holes)
  const barG = [], sillG = [];
  const box = (w, h, d, x, y, z) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); return b; };
  for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) {
    const lit = (r * 9 + c) % 7 === 3, x = -16 + c * 2.5, y = SURF + 3 + r * 3.2;
    const wnd = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.2), new THREE.MeshBasicMaterial({ color: lit ? new THREE.Color(1.6, 0.9, 0.35) : new THREE.Color(0.004, 0.004, 0.005) }));
    wnd.position.set(x, y, -9.98); yard.add(wnd);
    for (const [w, h, dx, dy] of [[1.0, 0.06, 0, 0.63], [1.0, 0.06, 0, -0.63], [0.06, 1.32, -0.48, 0], [0.06, 1.32, 0.48, 0], [0.9, 0.04, 0, 0.18]]) barG.push(box(w, h, 0.05, x + dx, y + dy, -9.95));   // frame + transom
    for (let k = 1; k <= 5; k++) { const b = new THREE.CylinderGeometry(0.011, 0.011, 1.24, 6); b.translate(x - 0.45 + k * 0.15, y, -9.88); barG.push(b); }          // bars
    for (const dy of [-0.32, 0.32]) barG.push(box(0.94, 0.03, 0.012, x, y + dy, -9.88));                                                                     // flat cross-straps
    sillG.push(box(1.12, 0.07, 0.2, x, y - 0.68, -9.92));
  }
  add(new THREE.Mesh(mergeGeometries(barG.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { g.deleteAttribute('uv'); return g; })), M.steel), false);
  const sills = mergeGeometries(sillG); colorize(sills, () => 0.8);
  add(new THREE.Mesh(sills, M.wallD), false);
  // sodium lamp on a pole: the key light, shadows on the wet asphalt
  const P0 = new THREE.Vector3(START_SHAFT.x + 3.2, SURF, START_SHAFT.z + 3.5);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 7.5, 10), M.steel)).position.copy(P0).y += 3.75;
  add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.06), M.steel)).position.set(P0.x - 0.55, SURF + 7.45, P0.z);
  add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.25), M.steel)).position.set(P0.x - 1.1, SURF + 7.4, P0.z);
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(40, 18, 5) })); lens.rotation.x = Math.PI / 2; lens.position.set(P0.x - 1.1, SURF + 7.33, P0.z); yard.add(lens);
  const sodium = new THREE.SpotLight('#ff9d45', 380, 30, 0.95, 0.6, 1.7);
  sodium.position.set(P0.x - 1.1, SURF + 7.3, P0.z); sodium.target.position.set(START_SHAFT.x + 0.4, SURF, START_SHAFT.z);
  sodium.castShadow = true; sodium.shadow.mapSize.set(1024, 1024); sodium.shadow.bias = -0.0002; sodium.shadow.normalBias = 0.05; sodium.shadow.camera.near = 1; sodium.shadow.camera.far = 20;
  yard.add(sodium, sodium.target); yardLights.push(sodium);
  const moon = new THREE.DirectionalLight('#7f93b5', 0.25); moon.position.set(-20, 30, -10); yard.add(moon);
  // cool fills so the equipment reads against the sodium light: a soft one from the camera side, a rim from behind
  const fillL = new THREE.PointLight('#d0d2d6', 6, 9, 1.8); fillL.position.set(START_SHAFT.x + 1.9, SURF + 1.7, START_SHAFT.z + 2.4); yard.add(fillL);
  const rimL = new THREE.PointLight('#c4ccd8', 8, 8, 1.8); rimL.position.set(START_SHAFT.x - 1.3, SURF + 2.2, START_SHAFT.z - 3.0); yard.add(rimL);
  // a burning barrel left from the night
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 20, 1, true), M.rusty)).position.copy(fire.pos).setY(SURF + 0.44);
  fire.light = new THREE.PointLight('#ff7a2a', 30, 18, 1.8); fire.light.position.copy(fire.pos).y += 0.5; yard.add(fire.light);
  fire.flames = [];
  const ft = flameTex();
  for (let k = 0; k < 5; k++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, color: new THREE.Color(5, 2.4, 0.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    yard.add(sp); fire.flames.push(sp);
  }
}

/* ───────────── The officer ───────────── */
let off = null;
const YARD_POS = new THREE.Vector3(START_SHAFT.x - 0.25, SURF, START_SHAFT.z - 0.95), YARD_YAW = 0.15;
let bud = null;       // the buddy, SOKOL-2
loadOfficers().then(([a, b]) => {
  off = a; bud = b; scene.add(a.group, b.group);
  a.root.position.copy(YARD_POS);
  // compile every shader now: yard, sewer, first person, the buddy — not at the moment they are needed
  const was = off.fpv; pose(off, 0, { yaw: YARD_YAW, pos: YARD_POS, mode: 'rifle', hood: 'chest' });
  pose(bud, 0, { yaw: 0, pos: new THREE.Vector3(1, SURF, 1), mode: 'rifle', hood: 'on', helmetOn: true });
  camera.position.set(0, 1.5, -2); setWorld(true); setFirstPerson(off, true); updateLights(0, 0.01); pipe.render(0);
  setFirstPerson(off, was); setWorld(false); pipe.render(0);
  bud.group.visible = false;
  ready();
}).catch((e) => { console.error(e); $('#go').textContent = 'Chyba načítania'; });

/* ───────────── Flashlight, lamp pool, particles ───────────── */
function torchCookie() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.16, '#f4efe4'); gr.addColorStop(0.28, '#b5aea2'); gr.addColorStop(0.36, '#8d867a');
  gr.addColorStop(0.44, '#8a8378'); gr.addColorStop(0.62, '#5e5850'); gr.addColorStop(0.85, '#2c2926'); gr.addColorStop(1, '#000');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.beginPath(); g.arc(128 + (Math.random() - 0.5) * 120, 128 + (Math.random() - 0.5) * 120, 4 + Math.random() * 20, 0, 6.3); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const torchRig = new THREE.Object3D(); scene.add(torchRig);
const torch = new THREE.SpotLight('#fff2dc', 0, 40, 0.78, 0.5, 1.6);
torch.map = torchCookie(); torch.castShadow = true; torch.shadow.mapSize.set(1024, 1024); torch.shadow.camera.near = 0.08; torch.shadow.camera.far = 40;
torch.shadow.bias = -0.0004; torch.shadow.normalBias = 0.015;
torch.position.set(0, 0, 0); torch.target.position.set(0, 0, -6); torchRig.add(torch, torch.target);
const fill = new THREE.PointLight('#ffe9cf', 0, 4, 2); scene.add(fill);       // what bounces back onto his hands; the muzzle flash
// light the walls throw back from where the beam lands: one soft virtual source, the whole section reads by it
const bounce = new THREE.PointLight('#e8dcc4', 0, 11, 1.6); scene.add(bounce);
let torchOn = true;
const pool = Array.from({ length: 4 }, () => { const l = new THREE.PointLight('#ffb35c', 0, 13, 2); scene.add(l); return l; });

const flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex(), color: new THREE.Color(30, 19, 8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); flashSprite.visible = false; scene.add(flashSprite);
// drops falling from the joints in the ceiling + subtle expanding water ripples on impact
const DROPS = 70;
const dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.006, 6, 4).scale(1, 4, 1), new THREE.MeshStandardMaterial({ color: '#cfd6d8', roughness: 0.05, transparent: true, opacity: 0.8 }), DROPS);
dropMesh.frustumCulled = false; scene.add(dropMesh);
const drops = Array.from({ length: DROPS }, () => ({ p: new THREE.Vector3(0, -99, 0), v: 0, wait: Math.random() * 3 }));
const RIPPLES = 24;
const rippleGeo = new THREE.RingGeometry(0.018, 0.028, 18); rippleGeo.rotateX(-Math.PI / 2);
const rippleMat = new THREE.MeshBasicMaterial({ color: '#9ab0bf', transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending });
const rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, RIPPLES);
rippleMesh.frustumCulled = false; scene.add(rippleMesh);
const ripples = Array.from({ length: RIPPLES }, () => ({ x: 0, z: 0, t: 9, dur: 0.8, maxR: 1 }));
let rippleAt = 0;
function spawnRipple(x, z, maxR = 1, dur = 0.85) {
  const r = ripples[rippleAt = (rippleAt + 1) % RIPPLES];
  r.x = x; r.z = z; r.t = 0; r.dur = dur; r.maxR = maxR;
}
// dust and vapour motes, visible where either flashlight catches them
const MOTES = 2500;
const moteGeo = new THREE.BufferGeometry();
const motePos = new Float32Array(MOTES * 3); for (let i = 0; i < MOTES * 3; i++) motePos[i] = Math.random();
moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
const moteMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: {
    center: { value: new THREE.Vector3() }, time: { value: 0 },
    tPos: { value: new THREE.Vector3() }, tDir: { value: new THREE.Vector3() }, tOn: { value: 1 },
    bPos: { value: new THREE.Vector3() }, bDir: { value: new THREE.Vector3() }, bOn: { value: 0 },
    scale: { value: innerHeight },
  },
  vertexShader: `uniform vec3 center, tPos, tDir, bPos, bDir; uniform float time, tOn, bOn, scale; varying float vB;
    void main(){
      vec3 p = position * 9. - 4.5;
      p += vec3(sin(time * 0.32 + position.y * 40.) * 0.22, time * 0.055 * (0.45 + position.x), cos(time * 0.22 + position.z * 30.) * 0.22);
      p = mod(p - center + 4.5, 9.) - 4.5 + center;
      vec3 l = p - tPos; float d = length(l); float s = smoothstep(0.78, 0.97, dot(l / max(d, 1e-3), tDir));
      float b1 = s * tOn * 2.4 / (1. + d * d * 0.24) * smoothstep(0.18, 0.75, d);
      vec3 lb = p - bPos; float db = length(lb); float sb = smoothstep(0.82, 0.97, dot(lb / max(db, 1e-3), bDir));
      float b2 = sb * bOn * 1.4 / (1. + db * db * 0.28) * smoothstep(0.2, 0.8, db);
      float glint = 0.72 + 0.28 * sin(time * 2.7 + position.x * 73. + position.z * 41.);
      vB = (b1 + b2) * glint;
      vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
      float sz = 0.0048 + 0.0034 * fract(position.x * 19.3 + position.y * 7.1);
      gl_PointSize = scale * sz / max(-mv.z, 0.15);
    }`,
  fragmentShader: 'varying float vB; void main(){ vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.08, length(c)); gl_FragColor = vec4(vec3(1., 0.94, 0.84) * vB * a, 1.); }',
});
const motes = new THREE.Points(moteGeo, moteMat); motes.frustumCulled = false; scene.add(motes);

/* ───────────── Movement & collision ───────────── */
function regions() {
  const out = [];
  for (const n of NODES) out.push({ c: n, r: R - PR });
  for (const s of segs) {
    const parts = [[0, s.dead ? s.L - 3.9 : s.L]];
    for (const g of GATES) if (g.seg === s.i && !g.open) { const p = parts.pop(); parts.push([p[0], g.at - 0.3], [g.at + 0.3, p[1]]); }
    for (const [a, b] of parts) out.push({ s, a, b });
  }
  return out;
}
const _p2 = new THREE.Vector2();
function localOf(s, x, z) { const dx = x - s.a.x, dz = z - s.a.y; return [dx * s.dir.x + dz * s.dir.z, dx * s.lat.x + dz * s.lat.z]; }
const C_IN = 1.4;                // how far in front of a mouth he stands when he starts to lie down
function crawlClamp(p) {      // the heaps slope out in front of both mouths; nobody walks into them
  const s = segs[4], [al, la] = localOf(s, p.x, p.z);
  if (al < CZ0 - 2.2 || al > CZ1 + 2.2) return p;
  const low = al < (CZ0 + CZ1) / 2, d = Math.abs(la - PATH.x(low ? CZ0 : CZ1)), keep = lerp(1.2, 1.6, smooth((d - 0.2) / 0.35)), a2 = low ? Math.min(al, CZ0 - keep) : Math.max(al, CZ1 + keep);
  return a2 === al ? p : p.copy(segPoint(s, a2, la).setY(p.y));
}
function constrain(p) { return crawlClamp(constrain0(p)); }
function constrain0(p) {
  let best = null, bd = 1e9;
  for (const r of regions()) {
    let q;
    if (r.c) {
      _p2.set(p.x - r.c.x, p.z - r.c.y); const l = _p2.length();
      if (l <= r.r) return p;
      q = new THREE.Vector3(r.c.x + _p2.x / l * r.r, p.y, r.c.y + _p2.y / l * r.r);
    } else {
      const [al, la] = localOf(r.s, p.x, p.z), lim = HW - PR;
      if (al >= r.a && al <= r.b && Math.abs(la) <= lim) return p;
      q = segPoint(r.s, clamp(al, r.a, r.b), clamp(la, -lim, lim)); q.y = p.y;
    }
    const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; }
  }
  return p.copy(best);
}
function floorAt(x, z) {
  for (const s of segs) {
    const [al, la] = localOf(s, x, z);
    if (al >= D0 && al <= runEnd(s) && Math.abs(la) <= HW + 0.01) return Math.abs(la) < CH ? Math.max(botAt(la), -0.22) : 0;
  }
  return CFLOOR + 0.04;
}
function where(p) {
  let best = null, bd = 1e9;
  for (const s of segs) { const [al, la] = localOf(s, p.x, p.z); const c = clamp(al, 0, s.L); const d = Math.abs(al - c) + Math.abs(la); if (d < bd) { bd = d; best = { s, al, la }; } }
  return best;
}

/* ───────────── State ───────────── */
const S = {
  phase: 'title', t: 0, clock: 0, yaw: Math.PI, pitch: 0, pos: new THREE.Vector3(), lookX: 0, lookY: 0,
  breath: { t: 0, P: 4.2, stage: 0, fog: 0, effort: 0.15, drops: 0, rate: 14, depth: 0.5 },
  bob: 0, stepDist: 0, speed: 0, fwdSpeed: 0, vel: new THREE.Vector3(), eyeY: EYE, holdE: false, gatesDone: 0, nextDrip: 1, nextRat: 25, shake: 0,
  crawlK: 0, cr: null, masked: false, gas: 0, attack: -1, tox: 0, nextCough: 2, o2: 200, lowered: 0, recoil: 0, cool: 0, flash: 0, fail: null, under: false, shots: 0, visorDrops: 0, nextRiot: 13, nextSteam: 0,
  swayX: 0, swayY: 0, kickPitch: 0, kickRoll: 0, nextBeat: 0, nextO2Warn: 0, o2Warn45: false, o2Warn20: false, cp: null, paused: false, helpOpen: false,
  evShadow: 0, evSteamWarn: false, evRedSeen: false,
};
const keys = new Set();
let locked = false;

// the spoken lines queue up: a recorded one holds the next until it has been said; without a recording (not loaded
// yet, sound off) it is only the subtitle, as before
const vq = []; let vBusy = 0;
function radio(who, text, ms = 4600) { vq.push({ who, text, ms }); }
function pumpRadio() {
  if (!vq.length || ac && ac.state === 'running' && ac.currentTime < vBusy) return;
  const l = vq.shift(), d = S.phase !== 'title' ? playVoice(l.who, l.text) : 0;
  showRadio(l.who, l.text, d ? Math.max(l.ms, d * 1000 + 900) : l.ms);
  if (d) faceTalk(l.who, l.text, () => ac.currentTime, ac.currentTime, d);   // his bust talks (Audio2Face-3D)
  vBusy = d ? ac.currentTime + d + 0.25 : 0;
}
function showRadio(who, text, ms) {
  const el = $('#radio'); el.innerHTML = `<b>${who}</b>${text}`; el.classList.add('on');
  if (ac && S.phase !== 'title') {
    const w = S.under ? where(S.pos) : null;
    const depth = w ? (w.s.dead ? 0.95 : clamp(1 - Math.abs(w.s.i - 3.5) / 3.8, 0.1, 1)) : 0;
    sfx.radio(who === 'SOKOL-1', depth);
  }
  clearTimeout(radio.t); radio.t = setTimeout(() => el.classList.remove('on'), ms);
}
function showCheckpointToast(text) {
  const el = $('#cpToast'); if (!el) return;
  el.textContent = text; el.classList.add('on');
  clearTimeout(showCheckpointToast.t);
  showCheckpointToast.t = setTimeout(() => el.classList.remove('on'), 3200);
}
function saveCheckpoint(g) {
  const s = segs[g.seg];
  S.cp = {
    gate: S.gatesDone, seg: g.seg, at: g.at + 1.1,
    yaw: Math.atan2(-s.dir.x, -s.dir.z),
    o2: Math.max(S.o2, 80), masked: S.masked, attack: S.attack, gas: S.gas,
    gates: GATES.map((x) => x.open),
  };
  if (ac) sfx.checkpoint();
  showCheckpointToast(`Záchytný bod · mreža ${S.gatesDone}/3`);
  const pm = $('#pauseMeta'), pb = $('#pCheckpoint');
  if (pm) pm.textContent = `Uložený záchytný bod: Mreža ${S.cp.gate}/3`;
  if (pb) pb.disabled = false;
}
function restoreCheckpoint() {
  if (!S.cp) return false;
  const cp = S.cp;
  S.fail = null; S.tox = 0; S.phase = 'play'; S.cr.st = null; S.crawlK = 0; S.look = null; S.vel.set(0, 0, 0);
  S.holdE = false; S.working = false; keys.clear();
  S.pos.copy(segPoint(segs[cp.seg], cp.at, -0.55));
  S.yaw = cp.yaw; S.pitch = 0; S.o2 = cp.o2; S.masked = cp.masked; S.attack = cp.attack; S.gas = cp.gas;
  S.o2Warn45 = S.o2 < 45; S.o2Warn20 = S.o2 < 20;
  S.breath.effort = 0.2; S.breath.fog = 0; S.breath.drops = 0; S.breath.t = 0; S.breath.stage = 0;
  S.visorDrops = 0; S.swayX = 0; S.swayY = 0; S.kickPitch = 0; S.kickRoll = 0; S.recoil = 0; S.shake = 0; S.flash = 0;
  setMasked(S.masked); $('#oxy').hidden = !S.masked;
  GATES.forEach((g, i) => { g.open = !!cp.gates[i]; g.prog = g.open ? 1 : 0; g.anim = g.open ? 1 : 0; g.jolt = 0; if (g.open && g.lock) { g.lock.visible = false; g.chain.visible = false; } });
  S.gatesDone = GATES.filter((g) => g.open).length;
  $('#gatesN').textContent = `${S.gatesDone}/3`;
  later.length = 0; vq.length = 0; buddyReset(); B.donned = S.masked; B.hood = S.masked; B.helmet = S.masked;
  pipe.lens.flash.value = 0; pipe.lens.stress.value = 0; pipe.lens.fog.value = 0; pipe.lens.drops.value = 0; pipe.lens.tox.value = 0; pipe.lens.heat.value = 0;
  pipe.vol.boilerHeat.value = 0; pipe.mirror.uniforms.boilerHeat.value = 0;
  setLampBuzz(0, 0); setSteamJet(0, 0); setShaftDraft(0);
  S.fadeIn = 0.8;
  showCheckpointToast(`Obnovený záchytný bod · mreža ${cp.gate}/3`);
  return true;
}
function setPaused(on) {
  if (on === S.paused) return;
  if (on && (S.phase === 'title' || S.phase === 'end')) return;
  S.paused = on;
  const p = $('#pause'); if (p) p.hidden = !on;
  if (on) {
    keys.clear(); S.holdE = false;
    const ps = $('#pauseStat');
    if (ps) {
      const distTxt = typeof S.lastDist === 'number' ? (S.lastDist > 3 ? `~${S.lastDist} m` : 'cieľ') : '~280 m';
      ps.textContent = `Mreže ${S.gatesDone}/3 · Kyslík ${Math.round(S.o2)} bar · Zostáva ${distTxt}`;
    }
    if (document.pointerLockElement) document.exitPointerLock?.();
    pauseAudio(true);
  } else {
    clock.getDelta();
    if (!S.helpOpen) pauseAudio(false);
    if (!document.body.classList.contains('touch') && !S.helpOpen) lock();
  }
}
// lines said at a moment of the game, not of the wall clock (a paused tab must not skip them)
const later = [];
const say = (delay, who, text, ms) => later.push({ t: delay, who, text, ms });

/* breathing → sound, condensation on the glass (hood on), a little chest motion in the view */
function updateBreath(dt) {
  const B = S.breath, m = S.masked;
  const target = clamp(0.12 + (S.running ? 0.75 : S.speed > 0.3 ? 0.18 : 0) + (S.holdE && S.phase === 'play' ? 0.5 : 0) + (S.phase === 'descend' ? 0.25 : 0) + (S.gas > 0.05 && !m ? 0.45 : 0), 0, 1);
  B.effort += (target - B.effort) * (1 - Math.exp(-(target > B.effort ? 0.22 : 0.07) * dt));
  B.P = lerp(4.6, 1.7, B.effort); B.depth = 0.45 + 0.6 * B.effort;
  B.t += dt;
  const inh = 0.4 * B.P, gap = 0.06 * B.P, exh = 0.46 * B.P, quiet = S.phase === 'intro' || S.phase === 'don' && !m || !!S.fail;
  if (B.stage === 0) { B.stage = 1; if (!quiet) (m ? sfx.inhale : sfx.breathIn)(inh, B.depth); }
  if (B.stage === 1 && B.t >= inh + gap) { B.stage = 2; if (!quiet) (m ? sfx.exhale : sfx.breathOut)(exh, B.depth); }
  if (B.t >= B.P) { B.t -= B.P; B.stage = 0; B.rate = Math.round(60 / B.P); }
  const o2Stress = m ? clamp((45 - S.o2) / 35, 0, 1) : 0;
  const bpmStress = clamp((B.rate - 25) / 15, 0, 1);
  const stress = S.phase === 'play' && !S.fail ? Math.max(o2Stress, bpmStress * 0.72) : 0;
  if (m) {
    const rush = smooth((B.effort - 0.32) / 0.55);
    if (B.stage === 2 && B.t < inh + gap + exh) B.fog += dt / exh * (0.28 + 0.62 * B.effort + 0.18 * rush + 0.24 * o2Stress) * B.depth;
    B.fog = clamp(B.fog - B.fog * (B.stage === 1 ? 1.15 : 0.22) * dt, 0, 0.88);
    B.drops = clamp(B.drops + dt * (0.0015 + 0.009 * B.effort) - (B.stage === 1 ? dt * 0.0018 : 0), 0, 0.45);
    S.o2 = Math.max(0, S.o2 - dt * (0.06 + 0.3 * B.effort));
    if (S.o2 < 45 && !S.o2Warn45 && S.phase === 'play') { S.o2Warn45 = true; say(0.2, 'SOKOL-2', 'Pali, máš pod štyridsaťpäť barov. Nebež, dýchaj pomaly.', 4400); }
    if (S.o2 < 20 && !S.o2Warn20 && S.phase === 'play') { S.o2Warn20 = true; say(0.2, 'SOKOL-2', 'Dochádza ti kyslík! Pomaly, ale k šachte, hneď!', 4600); }
    if (S.o2 < 22 && S.phase === 'play' && !S.fail) { S.nextO2Warn -= dt; if (S.nextO2Warn <= 0) { S.nextO2Warn = 5.5; sfx.o2Warn(); } }
    if (S.o2 <= 0 && S.phase === 'play' && !S.fail) fail('o2');
    S.nextO2 = (S.nextO2 ?? 9) - dt * (0.6 + B.effort); if (S.nextO2 < 0) { S.nextO2 = 11; sfx.o2(); }       // the dosing valve tops the circuit up
  }
  if (stress > 0.22 && !quiet) {
    S.nextBeat -= dt;
    if (S.nextBeat <= 0) { S.nextBeat = clamp(0.95 - stress * 0.42, 0.48, 0.95); sfx.heartbeat(stress); }
  }
  pipe.lens.stress.value = damp(pipe.lens.stress.value, stress, 4, dt);
  S.visorDrops = Math.max(0, S.visorDrops - dt * 0.032);
  pipe.lens.fog.value = m ? B.fog : 0; pipe.lens.drops.value = m ? clamp(B.drops + S.visorDrops, 0, 0.85) : 0;
  const ph = B.stage === 1 ? Math.sin(Math.PI * 0.5 * clamp(B.t / inh, 0, 1)) : B.stage === 2 ? Math.cos(Math.PI * 0.5 * clamp((B.t - inh - gap) / exh, 0, 1)) : 1;
  return ph * 0.012 * B.depth;
}

/* ───────────── Going down (and up) the steps ───────────── */
/* One step of the climb: the upper foot leaves its iron, feels for the one two below, the hand follows, then
   the weight drops onto it in one jerk and settles. Every step has its own length and rest; one iron gives way.
   Irons are staggered: even ones on the climber's right, odd ones on the left. */
const EYE_SAG = 0.08;           // the eye sits lower over the irons than a straight-legged stance: the knees are bent, the boots really reach their irons
const LADDER_CLOSE = 0.02;      // the eye's offset from the shaft's axis towards the irons: close to the ladder, arms bent, not hanging off straight arms
function makeClimb(p, face, fromB, slipB, hb = 0) {      // hb: how many irons higher the hands hold (going up they reach above the head)
  const lat = new THREE.Vector3(face.z, 0, -face.x), odd = (k) => ((k % 2) + 2) % 2;
  const bar = (k) => {
    const y = 0.25 + 0.3 * k, q = p.clone().addScaledVector(lat, odd(k) ? 0.12 : -0.12);
    if (y > SURF - 0.2) return q.copy(p).addScaledVector(face, (SR + 0.04) * Math.cos(0.4)).addScaledVector(lat, (odd(k) ? 1 : -1) * (SR + 0.04) * Math.sin(0.4)).setY(SURF + 0.005);   // the rim of the manhole
    if (y < CFLOOR + 0.05) return q.addScaledVector(face, 0.05).setY(CFLOOR + 0.04);
    return q.addScaledVector(face, 0.28).setY(y);
  };
  const isRim = (k) => 0.25 + 0.3 * k > SURF - 0.2, rimAt = (k) => (isRim(k) ? 1 : 0);
  // which way the bar runs under that hand, left to right: the irons straight across, the rim along its curve
  const axAt = (k) => { const R0 = lat.clone().negate(); if (!isRim(k)) return R0; const sd = odd(k) ? 1 : -1; return R0.addScaledVector(face, sd * 0.42).normalize(); };
  // The rhythm is never the same twice: a pace that drifts (sure-footed, then careful), now and then a pause with a glance down;
  // the first rungs below the rim are taken slowly. Every move is eased (no step of the body in one frame: a man's weight
  // goes down over a third of a second), so it flows instead of jerking.
  const steps = []; let t = 1.0, pace = 0.95, sinceGlance = 0;
  for (let b = fromB; b > 0; b--) {
    const slip = b === slipB, n = fromB - b;
    pace = clamp(pace + (rnd() - 0.5) * 0.3, 0.8, 1.2);
    const careful = n < 3 ? 1.35 - 0.12 * n : 1;
    const d = slip ? 2.6 : 0.68 / pace * careful;
    sinceGlance++;
    const pause = !slip && (sinceGlance >= 3 && rnd() < 0.55 || n === 1);
    const rest = slip ? 0.45 : pause ? 0.35 + rnd() * 0.35 : 0.02 + rnd() * 0.08;
    if (pause) sinceGlance = 0;
    steps.push({ b, t, d, rest, slip, glance: pause });
    t += d + rest;
  }
  const eyeY = (b) => 0.25 + 0.3 * b + 1.64 - EYE_SAG, lift = (q, k, out) => q.addScaledVector(face, -out * Math.sin(Math.PI * k));
  const ease = (x) => { x = clamp(x, 0, 1); return x * x * x * (x * (6 * x - 15) + 10); };       // smoother than smoothstep: no jerk at either end
  return { steps, T: t,
    // how far he is looking down between the irons (0 … 1): out over a pause, held, back
    glance(time) {
      let g = 0;
      for (const st of steps) if (st.glance) g = Math.max(g, ease((time - (st.t + st.d * 0.45)) / 0.75) * (1 - ease((time - (st.t + st.d + st.rest - 0.1)) / 0.85)));
      return g;
    },
    at(time) {
    let i = 0; while (i < steps.length - 1 && time >= steps[i + 1].t) i++;
    const st = steps[i], b = st.b, x = clamp((time - st.t) / st.d, 0, 1), slow = st.slip ? 0.22 : 1;     // the slip plays the drop early, then the recovery
    const u = st.slip ? clamp(x / slow, 0, 1) : x;
    const K = { f0: 0.3, fw: 0.6, d0: 0.2, dw: 0.5 }; const kf = ease((u - K.f0) / K.fw), kh = ease((u - 0.15) / 0.6);
    let tap = u > 0.9 && u < 0.98 ? 0.015 * Math.sin((u - 0.9) / 0.08 * Math.PI) : 0;                      // he tests it before trusting it
    const w = clamp((u - K.d0) / K.dw, 0, 1), drop = ease(w);
    let extra = 0, fall = 0;
    if (st.slip && x > slow) {                          // the iron turns under the boot: he hangs on his hands, then climbs back onto it
      const y = (x - slow) / (1 - slow); fall = smooth(y / 0.1) * (1 - smooth((y - 0.5) / 0.4)); extra = 0.2 * fall + 0.02 * Math.sin(y * 34) * Math.exp(-5 * y);
    }
    const foot = lift(bar(b + 1).lerp(bar(b - 1), kf), clamp((u - K.f0) / K.fw, 0, 1), 0.13); foot.y += tap; foot.y -= fall * 0.34; foot.addScaledVector(face, -0.12 * fall);
    const air = Math.sin(Math.PI * clamp((u - K.f0) / K.fw, 0, 1)) ** 0.8 + fall;
    /* the moving hand: the fingers open and the palm comes up off the iron, back and down past the next one's height, over it,
       down onto it, and the fingers close one after another; only then does it take weight */
    const a = b + 5 + hb, z = b + 3 + hb, h = clamp(u / 0.94, 0, 1), go = ease((h - 0.14) / 0.66), off_ = smooth((h - 0.06) / 0.16) * (1 - smooth((h - 0.74) / 0.16));
    const grab = (p0, k, extra) => ({ p: p0, rim: rimAt(k), ax: axAt(k), close: 1, ...extra });
    const hand = grab(bar(a).lerp(bar(z), go), a, { rim: lerp(rimAt(a), rimAt(z), go), ax: axAt(a).lerp(axAt(z), go).normalize(), close: h <= 0 || h >= 1 ? 1 : Math.max(1 - h / 0.15, (h - 0.82) / 0.18, 0) });
    hand.p.addScaledVector(face, -0.055 * off_ - 0.03 * Math.sin(Math.PI * go)).addScaledVector(UP, 0.032 * off_);
    const other = bar(b), otherH = grab(bar(b + 4 + hb), b + 4 + hb), evenFoot = !odd(b + 1), hs = hb % 2 ? !evenFoot : evenFoot;       // (one iron up flips which side the moving hand is on)
    const side = evenFoot ? -1 : 1, sway = Math.sin(Math.PI * clamp(u / 0.95, 0, 1));
    const eye = p.clone().addScaledVector(face, LADDER_CLOSE - 0.05 * fall).addScaledVector(lat, -side * 0.035 * sway + 0.04 * fall * Math.sin(time * 9)).setY(lerp(eyeY(b), eyeY(b - 1), drop) - extra);
    return { i, st, u, w, fall, drop, eye, roll: side * 0.02 * sway + 0.07 * fall, jolt: w > 0.1 && w < 0.6 && u < 1 ? Math.sin((w - 0.1) / 0.5 * Math.PI) : 0,
      aR: evenFoot ? air : 0, aL: evenFoot ? 0 : air, fR: evenFoot ? foot : other, fL: evenFoot ? other : foot, hR: hs ? hand : otherH, hL: hs ? otherH : hand };
  } };
}
const DOWN = makeClimb(START_SHAFT, new THREE.Vector3(0, 0, 1), 15, 7), UPW = makeClimb(END_SHAFT, endShaft.face, 13, -1, 1);
function climbSounds(c, key) {
  const step = c.u > 0.95 ? 3 : c.u > 0.89 ? 2 : c.u > 0.78 ? 1 : 0;   // ruka na priečku → topánka → prenesenie váhy
  const n = c.i * 4 + step;
  if (n !== S[key]) {
    if (S[key] !== undefined && step > 0) {
      const side = (c.i % 2 ? 0.16 : -0.16);
      if (step === 1) sfx.rung(true, -side);
      else if (step === 2) sfx.rung(false, side);
      else if (step === 3) { sfx.thump(0.12 + Math.random() * 0.08); sfx.rustle(); }
    }
    S[key] = n;
  }
  if (c.fall > 0.2 && !S.slipped) { S.slipped = true; if (!sfx.rungLoose()) sfx.clank(0.5, 0.1, 1.3); sfx.gasp(); S.shake = 0.9; setTimeout(() => sfx.splash(), 650); }
}

/* ───────────── Phases ───────────── */
// title → intro (yard) → descend → play ⇄ don → climb → end
const fadeTo = (v, col) => { pipe.lens.fade.value = v; if (col) pipe.lens.fadeCol.value.set(col); };
function lock() { try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* not now */ } }
function start() {
  initAudio(); lock();
  document.body.classList.remove('title'); document.body.classList.add('cine');
  S.phase = 'intro'; S.t = 0;
  setUnderground(false); setMasked(false);
  say(1.2, 'SOKOL-1', 'Poklop dole. Svetlo mám, prístroj mám. Aj tú flintu, čo nám vraj nedajú.', 4600);
}
function setWorld(under) {
  S.under = under;
  yard.visible = !under;
  for (const l of pool) l.visible = under;
  drainLight.visible = under;
  pipe.mirror.height = under ? WL : SURF + 0.002;
  const V = pipe.vol;
  V.density.value = under ? 0.055 : 0.035; V.mist.value = under ? 0.35 : 0.0; V.mistY.value = WL;
  V.maxDist.value = under ? 26 : 40;
  renderer.setClearColor(under ? new THREE.Color(0, 0, 0) : new THREE.Color(0.006, 0.008, 0.013), 1);
  hemi.intensity = under ? 0.035 : 0.05;
}
function beginDescent() {
  B.state = 'ladder'; B.t = 0; B.tr.length = 0; B.ps = 0; B.climb = makeClimb(START_SHAFT, new THREE.Vector3(0, 0, 1), 15, -1); B.donned = false; B.hood = false; B.helmet = false; B.crawlK = 0; B.speed = 0; B.saidHi = false; B.pos.set(START_SHAFT.x, 0, START_SHAFT.z - 0.7);
  S.phase = 'descend'; S.t = 0; S.lookX = S.lookY = 0; S.swayX = S.swayY = 0;
  document.body.classList.remove('cine');
  setFirstPerson(off, true); camera.fov = 64; camera.updateProjectionMatrix();
}
function beginPlay() {
  S.phase = 'play'; S.t = 0; S.pos.y = 0; S.swayX = S.swayY = 0; S.kickPitch = S.kickRoll = 0; S.lookX = S.lookY = 0;
  if (!S.under) { setWorld(true); setUnderground(true); }
  document.body.classList.add('control');
  say(0.3, 'SOKOL-2', 'Počujem ťa. Zberač ide pod múrom až ku kotolni. Po ceste sú mreže.');
}
function beginDon() {
  S.phase = 'don'; S.t = 0; S.lookX = S.lookY = 0; S.swayX = S.swayY = 0; S.kickPitch = S.kickRoll = 0; S.donPitch = S.pitch; S.don = {}; S.vel.set(0, 0, 0); S.speed = S.fwdSpeed = 0; S.running = false;
  $('#prompt').classList.remove('on'); sfx.rustle();
}
function finish() {
  S.phase = 'climb'; S.t = 0; S.lookX = S.lookY = 0; S.climbFrom = camera.position.clone(); S.climbYaw = S.yaw; S.climbPitch = S.pitch;
  document.body.classList.remove('control'); $('#prompt').classList.remove('on');
}
function readProgress() {
  try { return JSON.parse(localStorage.getItem('leopoldov_progress') || '{}') || {}; } catch { return {}; }
}
function markCanalDone() {
  try {
    const p = readProgress();
    p.canal = true;
    localStorage.setItem('leopoldov_progress', JSON.stringify({ ...p, canal: true }));
  } catch { /* storage blocked */ }
}
function renderProgressRow() {
  const row = $('#progRow'); if (!row) return;
  const p = readProgress();
  if (!p.yard && !p.gate && !p.canal && !p.boiler) { row.hidden = true; return; }
  row.hidden = false;
  row.innerHTML = [['Dvor', p.yard], ['Kanál K-7', p.canal], ['Brána', p.gate], ['Kotolňa', p.boiler]]
    .map(([l, ok]) => `<span class="${ok ? 'done' : ''}">${l}${ok ? ' ✓' : ''}</span>`).join('');
}
renderProgressRow();
function showEnd() {
  S.phase = 'end'; document.exitPointerLock?.();
  markCanalDone(); renderProgressRow();
  setUnderground(false); setMasked(false); sfx.freshAir();
  const timeStr = `${Math.floor(S.clock / 60)}:${String(Math.floor(S.clock % 60)).padStart(2, '0')}`;
  const jets = steamVents.filter((sv) => sv.jet), closed = jets.filter((sv) => sv.closed).length;
  const clean = S.shots === 0 && S.o2 >= 65 && (closed > 0 || S.clock <= 340);
  const tactical = !clean && (S.shots === 0 || S.o2 >= 40);
  const evalEl = $('#endEval');
  if (evalEl) {
    evalEl.className = 'eval' + (clean ? '' : ' warn');
    evalEl.innerHTML = clean
      ? '<b>Hodnotenie: Čistý tichý prienik</b><span>Bez výstrelu, rozvážna spotreba kyslíka a čistý taktický postup pod múrom.</span>'
      : tactical
        ? '<b>Hodnotenie: Taktický prienik</b><span>Úloha splnená v náročných podmienkach kanála; rezerva v práci s dychom alebo ventilmi pary.</span>'
        : '<b>Hodnotenie: Ťažký priechod</b><span>Vysoká záťaž kyslíka alebo zbytočná streľba v uzavretom priestore zberača.</span>';
  }
  $('#endText').textContent = 'Vyliezol si šachtou pri kotolni, za múrom bloku C. Kukla dole, konečne studený marcový vzduch. Cesta pod múrom je priechodná: velín o nej vie a vy sa ticho vrátite k čate čakať na rozkaz.';
  $('#endStats').innerHTML = [
    ['Čas v kanáli', timeStr],
    ['Prekonané mreže', `${S.gatesDone}/3`],
    ['Zostatok kyslíka', `${Math.round(S.o2)} bar`],
    ['Disciplína paľby', S.shots === 0 ? 'Bez výstrelu' : `${S.shots}× výstrel`],
    ['Ventily pary', `${closed}/${jets.length} zavreté`],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  document.body.classList.add('ended'); duck(0.32, 1.2);
}

/* yard: two shots — the whole picture with the rifle trained down the hole, then close on the gear as he slings it */
function introCamera(t) {
  const o = YARD_POS, shot = t < 2.5 ? 0 : 1, k = shot ? span(t, 2.5, 5.2) : span(t, 0, 2.6);
  const P = shot ? [[1.35, 1.0, 1.75], [1.05, 1.25, 1.35], 1.18, 1.3] : [[3.3, 0.55, 4.0], [2.8, 0.7, 3.3], 0.95, 1.0];
  camera.position.set(o.x + lerp(P[0][0], P[1][0], k) + Math.sin(t * 0.9) * 0.012, o.y + lerp(P[0][1], P[1][1], k) + Math.sin(t * 1.3) * 0.008, o.z + lerp(P[0][2], P[1][2], k));
  camera.lookAt(o.x + 0.02, o.y + lerp(P[2], P[3], k), o.z + 0.1);
  camera.fov = shot ? 40 : 38; camera.updateProjectionMatrix();
}

/* ───────────── The attack ───────────── */
function updateAttack(dt) {
  const w = where(S.pos);
  if (S.attack < 0 && S.phase === 'play' && !S.fail && w.s.i === 2 && w.al > 6.5) {
    S.attack = 0;
    say(0.2, 'SOKOL-2', 'Stoj! Hore pri vpustiach niekto je. Niečo spúšťajú dole…', 3400);
    say(4.6, 'VELÍN', 'Sokol, väzni púšťajú do kanála acetylén! Okamžite prístroj! A nestrieľajte, stačí jedna iskra!', 6500);
    setTimeout(() => sfx.thump(0.3), 300);
  }
  if (S.attack >= 0) {
    S.attack += dt;
    S.gas = clamp(S.gas + (S.attack > 4.8 ? dt / 13 : 0), 0, 1);
  }
  let hiss = 0, pan = 0, n = 0;
  hoses.forEach((h, i) => {
    const t0 = 1.6 + i * 0.9, far = i > 1;           // the first two he watches come down; the others are waiting further on
    if (S.attack > t0) {
      const pull = Math.floor((S.attack - t0) / 0.42), k = smooth(((S.attack - t0) / 0.42 - pull) / 0.6), goal = far ? 1 : clamp((pull + k) / 6, 0, 1);      // fed down an arm's length at a time
      if (!far && pull !== h.pull && pull < 6) { h.pull = pull; sfx.hoseDrop(0); }
      h.drop = goal; h.vol = clamp((S.attack - 4.6 - (far ? 2 : 0)) / 0.8, 0, 1);
    } else h.drop = h.vol = 0;
    h.g.visible = h.drop > 0;
    h.g.position.copy(h.home).y = lerp(2.4, 0, h.drop);
    const sw = 0.05 * Math.sin(gt * 1.3 + h.seed) + h.vol * 0.025 * Math.sin(gt * 23 + h.seed);
    h.g.rotation.set(sw, h.seed, sw * 0.7);
    pipe.vol.jet.value[i].set(h.home.x + 0.12 * Math.cos(h.seed), 0.55 + lerp(2.4, 0, h.drop), h.home.z - 0.12 * Math.sin(h.seed), h.vol);
    const d = camera.position.distanceTo(h.home); if (h.vol && d < 22) { const g = h.vol / (1 + d * d * 0.06); hiss += g; n += g; pan += g * _v.subVectors(h.home, camera.position).normalize().dot(new THREE.Vector3(Math.cos(S.yaw), 0, -Math.sin(S.yaw))); }
  });
  setHiss(Math.min(1.4, hiss), n ? pan / n * 0.8 : 0);
  pipe.vol.gas.value = S.gas;
  // without the hood it goes to his head
  const breathing = S.gas > 0.12 && !S.masked && !S.fail;
  S.tox = clamp(S.tox + (breathing ? dt / 24 * (0.5 + S.gas) * (S.running ? 1.5 : 1) : -dt / 5), 0, 1);
  if (breathing) {
    S.nextCough -= dt;
    if (S.nextCough < 0) { S.nextCough = lerp(4, 2, S.tox) + Math.random(); sfx.cough(); S.shake = 0.5 + S.tox * 0.5; }
    if (S.tox >= 1) fail('gas');
  }
  pipe.lens.tox.value = S.fail?.kind === 'gas' ? 1 : S.tox;
}
function fail(kind) {
  S.fail = { kind, t: 0 }; S.holdE = false; $('#prompt').classList.remove('on');
  if (kind === 'boom') { sfx.boom(); S.shake = 2; } else sfx.gasp();
}
function updateFail(dt) {
  const F = S.fail; F.t += dt;
  if (F.kind === 'boom') { pipe.lens.flash.value = 14 * Math.exp(-F.t * 2.2); fadeTo(F.t < 0.12 ? F.t / 0.12 : 1, F.t < 0.9 ? '#ffe2b0' : '#000000'); if (F.t > 0.12) pipe.lens.fadeCol.value.setRGB(1, 0.85, 0.62).multiplyScalar(Math.exp(-(F.t - 0.12) * 2.4)); }
  else fadeTo(smooth(F.t / 1.6), '#000000');
  const el = $('#fail'); el.classList.toggle('on', F.t > 1.2 && F.t < 4.2);
  el.textContent = F.kind === 'boom' ? 'Acetylén vybuchol. V plyne sa nestrieľa.' : F.kind === 'o2' ? 'Došiel ti kyslík. Fľaša je prázdna.' : 'Plyn ťa omámil. Prístroj si nasadil neskoro.';
  if (F.t > 4.6) {
    el.classList.remove('on'); S.fail = null; pipe.lens.flash.value = 0; S.tox = 0; S.phase = 'play';
    if (F.kind === 'o2' || (S.masked && S.cp)) {
      if (!restoreCheckpoint()) { S.o2 = 120; S.o2Warn45 = S.o2Warn20 = false; S.fadeIn = 1; }
    } else if (!S.masked) { S.gas = 0; S.attack = -1; S.pos.copy(segPoint(segs[2], 3.5, -0.6)); S.yaw = Math.atan2(-segs[2].dir.x, -segs[2].dir.z); S.pitch = 0; later.length = 0; vq.length = 0; hoses.forEach((h) => { h.pull = undefined; }); buddyReset(); B.donned = false; B.hood = false; B.helmet = false; S.fadeIn = 1; }
    else S.fadeIn = 1;
  }
}
function shoot() {
  if (S.phase !== 'play' || S.fail || S.cr.st || S.cool > 0 || S.lowered > 0.3 || S.holdE) return;
  S.cool = 0.14; S.recoil = 1; S.flash = 1; S.shots++; S.shake = Math.max(S.shake, 0.38);
  S.kickPitch = clamp(S.kickPitch + 0.038, -0.08, 0.08);
  S.kickRoll = clamp(S.kickRoll + (Math.random() - 0.5) * 0.04, -0.06, 0.06);
  S.pitch = clamp(S.pitch + 0.012, -1.35, 1.35); S.yaw += (Math.random() - 0.5) * 0.01;
  if (S.gas > 0.1) fail('boom'); else sfx.shot();
}

/* ───────────── Dust, falling rock, a rat: the crawl's small events ───────────── */
const DUST_N = 320, dustPos = new Float32Array(DUST_N * 3).fill(-99), dustVel = new Float32Array(DUST_N * 3), dustA = new Float32Array(DUST_N), dustLife = new Float32Array(DUST_N);
const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3)); dustGeo.setAttribute('aA', new THREE.BufferAttribute(dustA, 1));
const dustMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { tPos: moteMat.uniforms.tPos, tDir: moteMat.uniforms.tDir, tOn: moteMat.uniforms.tOn, scale: moteMat.uniforms.scale },
  vertexShader: `attribute float aA; uniform vec3 tPos, tDir; uniform float tOn, scale; varying float vA, vB, vN;
    void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = scale * 0.07 / max(-mv.z, 0.25); vA = aA; vN = smoothstep(0.25, 1.1, -mv.z);
      vec3 l = position - tPos; float d = length(l); float s = smoothstep(0.6, 0.96, dot(l / max(d, 1e-3), tDir)); vB = 0.14 + s * tOn * 1.6 / (1. + d * d * 0.35); }`,
  fragmentShader: 'varying float vA, vB, vN; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.02, d) * vA * vN; gl_FragColor = vec4(vec3(0.66, 0.6, 0.5) * vB, a); }',
});
const dust = new THREE.Points(dustGeo, dustMat); dust.frustumCulled = false; dust.renderOrder = 5; scene.add(dust);
let dustAt = 0;
function puffDust(center, n, spread, vy = 0) {
  for (let k = 0; k < n; k++) {
    const i = dustAt = (dustAt + 1) % DUST_N;
    dustPos[i * 3] = center.x + (Math.random() - 0.5) * spread; dustPos[i * 3 + 1] = center.y + (Math.random() - 0.3) * spread * 0.6; dustPos[i * 3 + 2] = center.z + (Math.random() - 0.5) * spread;
    dustVel[i * 3] = (Math.random() - 0.5) * 0.15; dustVel[i * 3 + 1] = vy - Math.random() * 0.12; dustVel[i * 3 + 2] = (Math.random() - 0.5) * 0.15;
    dustLife[i] = 2.5 + Math.random() * 3.5; dustA[i] = 0.1 + Math.random() * 0.3;
  }
}
// drobné žeravé iskry pri prestrihávaní reťaze na 2. mreži (1 InstancedMesh, skrytý keď nie sú aktívne)
const SPARKS = 14;
const sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.008, 0.008, 0.032), new THREE.MeshBasicMaterial({ color: new THREE.Color(12, 7.5, 2.2) }), SPARKS);
sparkMesh.frustumCulled = false; sparkMesh.visible = false; scene.add(sparkMesh);
const sparks = Array.from({ length: SPARKS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
let sparkAt = 0;
function emitSparks(origin, n = 7) {
  for (let k = 0; k < n; k++) {
    const sp = sparks[sparkAt = (sparkAt + 1) % SPARKS];
    sp.p.copy(origin);
    sp.v.set((Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 1.8, (Math.random() - 0.5) * 2.4);
    sp.life = 0.22 + Math.random() * 0.24;
  }
  sparkMesh.visible = true;
}
// falling chunks of the roof
const rocks = Array.from({ length: 7 }, () => {
  const g = new THREE.DodecahedronGeometry(0.07 + rnd() * 0.06, 0); g.scale(1, 0.7, 1.2); colorize(g, () => 0.6);
  const m = new THREE.Mesh(g, M.wallD); m.visible = false; m.castShadow = true; scene.add(m); return { m, v: 0, live: 0, wait: 0 };
});
function dropRock(pos, delay = 0) { const r_ = rocks.find((q) => !q.live) || rocks[0]; r_.m.position.copy(pos); r_.v = 0; r_.live = 1; r_.wait = delay; r_.m.visible = false; r_.m.rotation.set(rnd() * 3, rnd() * 3, 0); r_.t = 0; }
// a rat: dark, quick, in front of the light
const rat = (() => {
  const g = ratModel(); g.visible = false; scene.add(g); return { g, on: false, al: 0, x: 0, t: 0 };
})();
// mikroudálosť 1: temný prchavý tieň v tme pred 1. mrežou (1 mesh, viditeľný len 1.5 s)
const shadowFig = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.95, 4, 8), new THREE.MeshBasicMaterial({ color: '#060708', transparent: true, opacity: 0.85 }));
shadowFig.visible = false; scene.add(shadowFig);
function spawnRat() { const s_ = segs[4]; rat.on = true; rat.t = 0; rat.al = where(S.pos).al + 2.4; rat.g.visible = true; rat.s = s_; sfx.squeakRat(0); }
function tremor() {
  S.shake = Math.max(S.shake, 1.6); sfx.rumble();
  const f = new THREE.Vector3(-Math.sin(S.yaw), 0, -Math.cos(S.yaw));
  puffDust(camera.position.clone().addScaledVector(f, 0.9), 150, 1.4, -0.02); puffDust(camera.position, 60, 0.8);
  for (let k = 0; k < 4; k++) dropRock(camera.position.clone().addScaledVector(f, 0.9 + k * 0.7).setY(0.6), 0.5 + k * 0.45);
  say(0.8, 'SOKOL-2', 'Praská to! Nezastavuj, plaz sa!', 4200);
  say(5.5, 'SOKOL-1', 'Idem… ešte pár metrov.', 3000);
}
function updateFx(dt) {
  for (let i = 0; i < DUST_N; i++) {
    if (dustA[i] <= 0) continue;
    dustLife[i] -= dt; if (dustLife[i] <= 0) { dustA[i] = 0; dustPos[i * 3 + 1] = -99; continue; }
    dustPos[i * 3] += dustVel[i * 3] * dt; dustPos[i * 3 + 1] += dustVel[i * 3 + 1] * dt; dustPos[i * 3 + 2] += dustVel[i * 3 + 2] * dt;
    dustVel[i * 3 + 1] -= 0.03 * dt; dustVel[i * 3] *= 1 - 0.5 * dt; dustVel[i * 3 + 2] *= 1 - 0.5 * dt;
    if (dustLife[i] < 1) dustA[i] *= 1 - 1.5 * dt;
  }
  dustGeo.attributes.position.needsUpdate = dustGeo.attributes.aA.needsUpdate = true;
  for (const q of rocks) {
    if (!q.live) continue;
    if (q.wait > 0) { q.wait -= dt; if (q.wait <= 0) q.m.visible = true; continue; }
    q.t += dt;
    if (q.v !== null) { q.v += 9.8 * dt; q.m.position.y -= q.v * dt; q.m.rotation.x += dt * 4; q.m.rotation.z += dt * 3; if (q.m.position.y < 0.07) { q.m.position.y = 0.06; q.v = null; q.landT = 0; sfx.rockFall(0.8, 0); puffDust(q.m.position, 14, 0.3, 0.05); } }
    else { q.landT += dt; if (q.landT > 14) { q.m.visible = false; q.live = 0; } }
  }
  if (rat.on) {
    rat.t += dt; rat.al += 2.4 * dt; const s_ = rat.s;
    const rx = PATH.x(rat.al) + PATH.w(rat.al) * 0.45 + Math.sin(rat.t * 9) * 0.03; rat.g.position.copy(segPoint(s_, rat.al, rx, Math.max(0, floorY(rat.al, rx)) + 0.005)); rat.g.rotation.set(0, Math.atan2(s_.dir.x, s_.dir.z) + Math.atan(PATH.slope(rat.al)), 0);
    rat.g.position.y += Math.abs(Math.sin(rat.t * 18)) * 0.012;
    if (rat.al > CZ1 + 0.6 || rat.t > 9) { rat.on = false; rat.g.visible = false; }
  }
  // mikroudálosť 1: pohyb tieňa v tme pred 1. mrežou
  if (S.evShadow > 0 && S.evShadow < 1.55) {
    S.evShadow += dt;
    const k = clamp(S.evShadow / 1.45, 0, 1);
    const s1 = segs[1];
    shadowFig.visible = k < 1;
    shadowFig.position.copy(segPoint(s1, 18.2 + k * 4.2, lerp(-0.65, 0.88, k), 0.72 + Math.abs(Math.sin(k * 12)) * 0.05));
    shadowFig.material.opacity = 0.85 * (1 - k * k);
  } else if (shadowFig.visible) shadowFig.visible = false;
  // iskry pri prestrihávaní reťaze na 2. mreži
  if (sparkMesh.visible) {
    let alive = false;
    for (let i = 0; i < SPARKS; i++) {
      const sp = sparks[i];
      if (sp.life <= 0) { _m4.makeTranslation(0, -99, 0); sparkMesh.setMatrixAt(i, _m4); continue; }
      alive = true;
      sp.life -= dt; sp.v.y -= 7.5 * dt; sp.p.addScaledVector(sp.v, dt);
      _m4.makeScale(1, 1, clamp(sp.life * 4, 0.2, 1.2)); _m4.setPosition(sp.p);
      sparkMesh.setMatrixAt(i, _m4);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    if (!alive) sparkMesh.visible = false;
  }
}

/* ───────────── Crawling ─────────────
   One crawler = one body on the centre line. He lies down in front of the mouth (clip CrawlIn), crawls on (clip Crawl: every
   pull of an elbow moves him exactly as far as the clip does, so the hands and knees stay where they are put), gets up behind
   it (CrawlOut). `s` is where his hips are, along the run; the spine bends to the line ahead of them. */
const segYaw = Math.atan2(segs[4].dir.x, segs[4].dir.z);
const headingAt = (al, dir) => { const t = Math.atan(PATH.slope(al)); return (dir > 0 ? segYaw : segYaw + Math.PI) + t * CRAWL_SIGN; };
const CRAWL_SIGN = (() => { const s = segs[4], d = s.dir.clone().addScaledVector(s.lat, 0.5); return Math.sign(wrapA(Math.atan2(d.x, d.z) - segYaw)); })();
const newCrawler = () => ({ st: null, s: 0, dir: 1, t: 0, ph: 0, rate: 0, mix: 1, yaw: 0, bend: 0, k: 0, from: new THREE.Vector3(), fromYaw: 0, anchor: new THREE.Vector3(), ev: 0 });
function crawlBegin(c, pos, yaw) {
  const al = localOf(segs[4], pos.x, pos.z)[0];
  Object.assign(c, { st: 'in', dir: al < (CZ0 + CZ1) / 2 ? 1 : -1, t: 0, ph: 0, rate: 0, mix: 1, bend: 0, k: 0, ev: 0 });
  c.from.copy(pos).setY(0); c.fromYaw = yaw;
  const a = c.dir > 0 ? CZ0 - C_IN : CZ1 + C_IN; c.anchor.copy(segPoint(segs[4], a, PATH.x(a))); c.yaw = headingAt(a, c.dir);
}
// want −1 … 1. → { pos, yaw, bend, clip: { a, ta, b, tb, k } } for pose(); null when he is on his feet again
function crawlStep(c, dt, want, K) {
  const s = segs[4], ease = (x) => smooth(x);
  if (c.st === 'in') {
    c.t += dt; const q = ease(c.t / 0.6), yaw = c.fromYaw + wrapA(c.yaw - c.fromYaw) * q, pos = c.from.clone().lerp(c.anchor, q);
    c.k = smooth((c.t - 0.3) / (K.inT - 0.9));
    if (c.t >= K.inT) { c.st = 'on'; c.s = localOf(s, c.anchor.x, c.anchor.z)[0] + c.dir * K.inZ; c.mix = 0; c.ph = 0.36; }
    return { pos, yaw, bend: 0, clip: { a: 'CrawlIn', ta: Math.min(c.t, K.inT), w: ease(c.t / 0.4) } };
  }
  if (c.st === 'on') {
    c.k = 1; c.mix = Math.min(1, c.mix + dt / 0.5);
    c.rate = damp(c.rate, want, want ? 3.5 : 6, dt); if (Math.abs(c.rate) < 0.01 && !want) c.rate = 0;
    const p0 = STROKE.adv(c.ph); c.ph += c.rate * dt / K.T; c.s += c.dir * (STROKE.adv(c.ph) - p0) * STROKE.D;
    const y0 = headingAt(c.s - c.dir * 0.15, c.dir), y1 = headingAt(c.s + c.dir * 0.65, c.dir); c.yaw = y0; c.bend = wrapA(y1 - y0);
    const pos = segPoint(s, c.s, PATH.x(c.s)), f = new THREE.Vector3(Math.sin(y0), 0, Math.cos(y0)); pos.addScaledVector(f, -(1 - c.mix) * K.inZ);
    const out = (c.s - (c.dir > 0 ? CZ1 : CZ0)) * c.dir, back = ((c.dir > 0 ? CZ0 : CZ1) - c.s) * c.dir;      // past the far mouth / back out of the near one
    if (out > 1.95 || (back > 0.62 && c.rate < 0 && c.mix >= 1)) { c.st = 'out'; c.t = 0; c.rate = 0; c.anchor.copy(pos); c.mix = 0; }
    return { pos, yaw: y0, bend: c.bend * ease(c.mix), clip: { a: 'Crawl', ta: ((gt * 0.5) % 1) * 2, b: c.mix < 1 ? 'CrawlIn' : null, tb: K.inT, k: 1 - ease(c.mix), w: 1 }, stroke: crawlStroke(c, ease(c.mix)) };
  }
  if (c.st === 'out') {
    c.t += dt; c.mix = Math.min(1, c.mix + dt / 0.5); c.k = 1 - smooth((c.t - 0.5) / (K.outT - 0.8));
    const done = c.t >= K.outT + 0.3;
    const o = { pos: c.anchor.clone(), yaw: c.yaw, bend: c.bend * (1 - ease(c.t / 0.8)), clip: { a: 'CrawlOut', ta: Math.min(c.t, K.outT), b: c.mix < 1 ? 'Crawl' : null, tb: 0, k: 1 - ease(c.mix), w: 1 - ease((c.t - K.outT) / 0.3) }, stroke: c.mix < 1 ? crawlStroke(c, 1 - ease(c.mix)) : null };
    { const h = 1 - o.clip.w; o.pos.addScaledVector(_v.set(Math.sin(c.yaw), 0, Math.cos(c.yaw)), K.outZ * h).addScaledVector(_v.set(-Math.cos(c.yaw), 0, Math.sin(c.yaw)), -K.outX * h); }        // as the clip lets go of the hips, the feet stay
    if (done) { c.st = null; c.k = 0; c.end = c.anchor.clone().add(new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw)).multiplyScalar(K.outZ)); o.done = true; }
    return o;
  }
  return null;
}
// a spot of the floor `dz` ahead of his hips along the hole and `dx` to his right
function crawlStroke(c, w) {
  const s = segs[4];
  return { ph: c.ph, w, at: (dz, dx) => { const al = c.s + c.dir * dz, x = PATH.x(al), t = Math.atan(PATH.slope(al)), k = dx * c.dir * CRAWL_SIDE, a2 = al - k * Math.sin(t), x2 = x + k * Math.cos(t); return segPoint(s, a2, x2, crawlGround2(a2, x2)); } };
}
const crawlGround2 = (al, x) => (al > CZ0 && al < CZ1 ? floorY(al, x) : Math.abs(x) < CH ? -0.02 : 0);
const CRAWL_SIDE = (() => { const f = segs[4].dir, r = new THREE.Vector3().crossVectors(f, UP); return Math.sign(r.dot(segs[4].lat)); })();
const crawlSfx = (c, g) => { const n = Math.floor(c.ph * 2); if (n !== c.ev) { c.ev = n; sfx.crawl(g); } };
// the mouth he stands at, if he does: dir to go, or 0
function mouthAt(pos) {
  const [al, la] = localOf(segs[4], pos.x, pos.z); if (where(pos).s.i !== 4) return 0;
  for (const [m, d] of [[CZ0, 1], [CZ1, -1]]) { const o = (m - al) * d; if (o > 0.9 && o < 1.9 && Math.abs(la - PATH.x(m)) < 0.42) return d; }
  return 0;
}
function updateCrawl(dt, w0) {
  const inSeg = w0.s.i === 4;
  if (inSeg && w0.al > CZ0 - 7 && !S.cHint) { S.cHint = true; say(0.1, 'SOKOL-2', 'Strop spadol. Ale pozri dole, niekto tu vyhrabal dieru a podoprel ju doskami.', 5200); }
  if (inSeg && w0.al > CZ0 + 2.2 && S.crawlK > 0.9 && !S.cRat) { S.cRat = true; spawnRat(); }
  if (inSeg && w0.al > CZ0 + 4.4 && S.crawlK > 0.9 && !S.cMug) { S.cMug = true; say(0.2, 'SOKOL-1', 'Hrnček, sviečka… Toto nekopali včera. Kopali to mesiace.', 3800); }
  if (inSeg && w0.al > CZ0 + 7.2 && S.crawlK > 0.9 && !S.cTremor) { S.cTremor = true; tremor(); }
  if (inSeg && w0.al > CZ1 + 1.2 && S.cTremor && !S.cOut && S.crawlK < 0.2) { S.cOut = true; say(0.5, 'SOKOL-2', 'Prešiel si. Idem za tebou.', 3600); }
}

S.cr = newCrawler();
const CK = CK_;

/* ───────────── The buddy (SOKOL-2) ─────────────
   He climbs down after you, then walks your own trail two and a half metres behind, hugging the right walkway; he waits
   when you stop, puts his apparatus on when the gas comes, crawls through the gap behind you. His rifle light is a real light. */
const B = { state: 'hidden', t: 0, pos: new THREE.Vector3(), yaw: 0, speed: 0, ps: 0, tr: [], climb: null, donT: 0, donned: false, hood: false, helmet: false, crawlK: 0, cr: newCrawler(), stepD: 0, landed: 0, saidHi: false, wait: 0 };
const BUD_DELAY = 10.5, GAP = 2.6;
const bLamp = new THREE.SpotLight('#ffe6c4', 0, 24, 0.55, 0.7, 1.6); scene.add(bLamp, bLamp.target);
function trailPush(p) {
  const T = B.tr, l = T[T.length - 1];
  if (!l) { T.push({ x: p.x, z: p.z, s: 0 }); return; }
  const d = Math.hypot(p.x - l.x, p.z - l.z);
  if (d < 0.1) return;
  T.push({ x: p.x, z: p.z, s: l.s + d });
  if (T.length > 1200) T.splice(0, 200);
}
function trailAt(sv) {
  const T = B.tr; if (!T.length) return null; if (T.length < 2) return { x: T[0].x, z: T[0].z, dx: 0, dz: -1 };
  let lo = 0, hi = T.length - 1; sv = clamp(sv, T[0].s, T[hi].s);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m].s <= sv) lo = m; else hi = m; }
  const a = T[lo], b = T[hi], k = (sv - a.s) / Math.max(1e-6, b.s - a.s), dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
  return { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k), dx: dx / l, dz: dz / l };
}
function buddyReset(behind = GAP) {      // after a restart: he is where you were a moment ago
  B.tr.length = 0; trailPush(S.pos); B.ps = 0; B.speed = 0; B.crawlK = 0; B.cr.st = null; B.aim = null; B.go = false;
  const f = new THREE.Vector3(Math.sin(S.yaw + Math.PI), 0, Math.cos(S.yaw + Math.PI)); f.multiplyScalar(behind);
  B.pos.set(S.pos.x + f.x, 0, S.pos.z + f.z); constrain(B.pos); B.yaw = S.yaw + Math.PI;
  if (B.state === 'hidden' || B.state === 'ladder' || B.state === 'land') B.state = 'follow';
  B.hood = S.masked && B.donned; B.helmet = B.hood;
}
const crawlGround = (x, z) => { const [al, la] = localOf(segs[4], x, z); return al > CZ0 && al < CZ1 ? floorY(al, la) : floorAt(x, z); };
const donSling = (t) => span(t, 0, 0.6) * (1 - span(t, DON.end - 0.7, DON.end));
function buddyPose(dt, extra = {}) {
  const pos = new THREE.Vector3(B.pos.x, floorAt(B.pos.x, B.pos.z), B.pos.z);
  return pose(bud, dt, { yaw: B.yaw, pos, mode: 'rifle', speed: B.speed, loco: { v: B.mv || 0, fwd: B.fwd || 1, ground: floorAt, look: B.lookTo, pitch: B.lookP }, hood: B.hood ? 'on' : 'chest', helmetOn: B.hood && B.helmet, sling: B.sling || 0, ...extra });
}
const clearLine = (a, b) => { for (let i = 1; i < 8; i++) { _v2.copy(a).lerp(b, i / 8).setY(1); if (!open(_v2)) return false; const [al, la] = localOf(segs[4], _v2.x, _v2.z); if (Math.abs(la) < HW && al > CZ0 - 1.1 && al < CZ1 + 1.1) return false; } return true; };
function turnBuddy(to, moving, dt) {       // a sprung turn: no snapping round, no drifting on
  const G = bud.gait, e = wrapA(to - B.yaw), w0 = moving ? 6.5 : 4.2, m = moving ? 3.4 : 1.9; G.yawV = clamp(G.yawV + (w0 * w0 * e - 2 * w0 * G.yawV) * Math.min(dt, 0.04), -m, m); B.yaw += G.yawV * dt;
}
function updateBuddy(dt) {
  if (!bud) return;
  bud.o2 = S.o2;
  const gr = bud.group;
  if (B.state === 'hidden') { gr.visible = false; return; }
  const play = S.phase === 'play' || S.phase === 'don';
  if (play && !S.fail && B.state !== 'don') trailPush(S.pos);
  if (B.state === 'debug') { gr.visible = true; buddyPose(dt, B.dbg); return; }
  if (B.state === 'ladder') {
    B.t += dt; const t = B.t - BUD_DELAY;
    gr.visible = t > 0 && S.phase === 'descend' || (t > 0 && S.phase === 'play');
    if (t <= 0) return;
    const c = B.climb.at(Math.min(t, B.climb.T));
    pose(bud, dt, { yaw: 0, eye: c.eye, mode: 'climb', climb: c, hood: 'chest' });
    if (t > 1.0 && t < 1.1 && !B.saidHi) { B.saidHi = true; }
    if (t >= B.climb.T) { B.state = 'land'; B.landT = 0; B.eye0 = c.eye.clone(); B.cl0 = c; }
    return;
  }
  if (B.state === 'land') {
    B.landT += dt; gr.visible = true;
    // down onto the floor right under the irons, boots first; the hands let go when the weight is off them; then he turns round on his feet like anybody
    const q5 = (x) => { x = clamp(x, 0, 1); return x * x * x * (x * (6 * x - 15) + 10); }, t = B.landT, fl = CFLOOR + 0.04;
    const eye = B.eye0.clone(); eye.y = lerp(B.eye0.y, fl + EYE, q5(t / 0.6)) - 0.07 * Math.sin(Math.PI * clamp((t - 0.35) / 0.5, 0, 1)); eye.z -= 0.16 * q5((t - 0.35) / 0.7);
    pose(bud, dt, { yaw: 0, eye, mode: 'climb', climb: B.cl0, climbW: 1 - q5((t - 0.4) / 0.6), legW: 1 - q5(t / 0.5), hood: 'chest' });
    if (t > 1.05 && play && B.tr.length) {
      B.state = 'follow'; B.pos.set(bud.root.position.x, 0, bud.root.position.z); B.aim = B.pos.clone(); B.side = 0; B.ps = Math.max(B.ps, B.tr[0].s); B.yaw = B.face = 0; B.mv = B.vx = B.vz = 0; B.sling = 1; B.go = false; bud.gait.yawV = 0; B.restT = 1.3;
      say(0.4, 'SOKOL-2', 'Som dole. Choď prvý, som za tebou.', 3600);
    }
    return;
  }
  gr.visible = true;
  // the gas: he puts his apparatus on a little after the dispatcher's call
  if (B.state === 'follow' && S.attack > 6.5 && !B.donned && !S.fail) { B.state = 'don'; B.donT = 0; B.speed = 0; }
  const prevX = B.pos.x, prevZ = B.pos.z;
  if (B.state === 'don') {
    B.donT += dt; const t = B.donT;
    if (t >= DON.hoodOn && !B.hood) B.hood = true;
    B.mv = damp(B.mv || 0, 0, 8, dt); B.vx = B.vz = 0; B.lookTo = undefined; turnBuddy(t < 1 ? Math.atan2(S.pos.x - B.pos.x, S.pos.z - B.pos.z) : (B.face ??= B.yaw), false, dt); if (t < 1) B.face = B.yaw;
    buddyPose(dt, { t, sling: donSling(t), crawl: { don: true, a: 'Don', ta: donClipT(t), w: donWeight(t) }, hood: t >= DON.hoodOn ? 'on' : 'chest' });
    if (t > DON.end) { B.state = 'follow'; B.donned = true; B.helmet = true; say(0.2, 'SOKOL-2', 'Aj ja mám kuklu. Choď, kryjem ťa.', 3200); }
    return;
  }
  if (B.cr.st) {       // on his belly, behind your boots
    const c = B.cr, me = S.cr.st ? (S.cr.st === 'in' ? -9 : S.cr.s * c.dir) : (localOf(segs[4], S.pos.x, S.pos.z)[0] * c.dir + (where(S.pos).s.i === 4 ? 0 : 9e3)), far = (c.dir > 0 ? CZ1 : -CZ0);
    const gap = (S.cr.st ? me : Math.max(me, far + (me > far ? 9 : -9))) - 2.35 - c.s * c.dir, want = c.st !== 'on' ? 0 : gap < -0.12 && S.cr.st ? clamp((gap + 0.1) * 2, -1, 0) : clamp(gap * 1.5, 0, 1.12);       // you back up: so does he
    const o = crawlStep(c, dt, (Math.abs(want) < 0.12 ? 0 : want) * CK.rate, CK);
    B.eyes = buddyPose(dt, { yaw: o.yaw, pos: o.pos.setY(0), sling: B.sling = c.st === 'in' ? Math.max(B.sling || 0, span(c.t, 0, 0.55)) : 1, crawl: { ...o.clip, stroke: o.stroke, bend: o.bend, look: 0, ground: crawlGround } });
    B.yaw = o.yaw; B.pos.copy(o.pos); B.crawlK = c.k; B.speed = 0;
    const d2 = B.pos.distanceTo(camera.position); if (c.st === 'on' && d2 < 16) crawlSfx(c, 0.5 / (1 + d2 * 0.25));
    if (o.done) { B.pos.copy(c.end).setY(0); B.crawlK = 0; let bi = B.tr.length - 1, bd = 9; B.tr.forEach((q, i) => { const d = Math.hypot(q.x - B.pos.x, q.z - B.pos.z); if (d < bd) { bd = d; bi = i; } }); B.ps = B.tr[bi].s; B.side = 0; B.aim = B.pos.clone(); }
    return;
  }
  B.sling = Math.max(0, (B.sling || 0) - dt / 1.1); B.restT = Math.max(0, (B.restT || 0) - dt);
  // follow the trail
  const pS = B.tr.length ? B.tr[B.tr.length - 1].s : 0, finale = S.phase === 'climb' || S.phase === 'end' || S.fail;
  {       // you are close and he can see you: never mind the loops you walked, the way to you is straight
    const dx = S.pos.x - B.pos.x, dz = S.pos.z - B.pos.z, dl = Math.hypot(dx, dz);
    if (!S.cr.st && dl < 3.6 && pS - B.ps > dl + 0.9 && clearLine(B.pos, S.pos)) {
      const n = Math.max(1, Math.ceil(dl / 0.15)), sd = B.side ?? 0.46, ox = dz / (dl || 1) * sd, oz = -dx / (dl || 1) * sd; B.tr.length = 0;
      for (let i = 0; i <= n; i++) { const k = i / n, q = 1 - smooth(k); trailPush(_v.set(B.pos.x + dx * k + ox * q, 0, B.pos.z + dz * k + oz * q)); } B.ps = 0;
    }
  }
  const pS2 = B.tr.length ? B.tr[B.tr.length - 1].s : 0, target = Math.max(B.tr.length ? B.tr[0].s : 0, pS2 - GAP), d = target - B.ps;
  // he sets off when you have got ahead, goes at your pace plus what it takes to close up, and comes to a stop the way a man does
  B.pv = damp(B.pv || 0, S.phase === 'play' && !S.cr.st ? S.speed : 0, 3, dt); if (!B.go && d > 0.55 && !B.restT) B.go = true; if (B.go && d < 0.06 && B.pv < 0.2) B.go = false;
  const want = finale || !B.go ? 0 : Math.min(d > 6 ? 4.4 : d > 2 ? 3.3 : 2.4, Math.sqrt(2 * 1.5 * Math.max(0, d)), Math.max(0.6, B.pv + (d - 0.5) * 0.9));
  B.speed += clamp(want - B.speed, -3.2 * dt, 2.6 * dt);
  B.ps = Math.min(target, B.ps + B.speed * dt);
  { const dep = (v) => { const q = trailAt(v); if (!q || where(_v2.set(q.x, 0, q.z)).s.i !== 4) return -1; const [al] = localOf(segs[4], q.x, q.z); return Math.min(al - CZ0, CZ1 - al) + 1.25; }, d1 = dep(B.ps);
    if (d1 > 0 && d1 > dep(B.ps - B.speed * dt)) { B.ps -= B.speed * dt; B.speed = 0; } }       // the trail goes on into the hole: he does not walk in, he lies down first
  const tp = trailAt(B.ps);
  if (tp) {
    // coming up to the crawl he steps into your line, waits until your boots are in, and goes down after you
    const bl = localOf(segs[4], B.pos.x, B.pos.z)[0], near4 = where(B.pos).s.i === 4 ? smooth(1 - (Math.min(Math.abs(bl - CZ0), Math.abs(bl - CZ1)) - 1.6) / 1.5) : 0;
    B.side = damp(B.side ?? 0.46, 0.46 * (1 - near4), 3, dt); const side = B.side ;
    const ah = trailAt(B.ps + 0.35), bh = trailAt(B.ps - 0.35), ax = ah.x - bh.x, az = ah.z - bh.z, al_ = Math.hypot(ax, az) || 1, hx = al_ > 0.2 ? ax / al_ : tp.dx, hz = al_ > 0.2 ? az / al_ : tp.dz;       // the line of your trail, its corners rounded
    let gx = (tp.x + ah.x + bh.x) / 3 - hz * side, gz = (tp.z + ah.z + bh.z) / 3 + hx * side;
    { const sg = where(_v2.set(gx, 0, gz)).s, la = localOf(sg, gx, gz)[1];      // not astride the edge of the channel (one boot 30 cm below the other): all on the walk or all in it
      if (sg.i !== 4 && !near4) { B.lane = Math.abs(la) > CH + 0.02 ? 1 : Math.abs(la) < CH - 0.1 ? 0 : B.lane ?? 1; const d_ = Math.sign(la) * (B.lane ? Math.max(Math.abs(la), CH + 0.2) : Math.min(Math.abs(la), CH - 0.2)) - la; gx += sg.lat.x * d_; gz += sg.lat.z * d_; } }
    B.aim = B.aim || new THREE.Vector3(B.pos.x, 0, B.pos.z); if (Math.hypot(B.aim.x - gx, B.aim.z - gz) > 6) B.aim.set(gx, 0, gz);
    if (B.go || B.speed > 0.05) { let mx = (gx - B.aim.x) * (1 - Math.exp(-7 * dt)), mz = (gz - B.aim.z) * (1 - Math.exp(-7 * dt)); const ml = Math.hypot(mx, mz), mm = (B.speed * 1.35 + 0.15) * dt; if (ml > mm) { mx *= mm / ml; mz *= mm / ml; } B.aim.x += mx; B.aim.z += mz; }       // standing he stands
    B.pos.copy(B.aim);
    if (S.cr.st && S.cr.st !== 'in') {       // your boots are coming out of the hole: he makes room behind them
      const c = S.cr, f = new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw)), h0 = segPoint(segs[4], c.s, PATH.x(c.s)), o = (B.pos.x - h0.x) * f.x + (B.pos.z - h0.z) * f.z;
      if (o < 0 && o > -2.1 && (c.rate < -0.05 || c.st === 'out')) { B.yield = B.yield || new THREE.Vector3(); B.yield.addScaledVector(f, -1.5 * dt); B.yieldT = 1.5; }
    }
    if (B.yield) { B.yieldT -= dt; if (B.yieldT < 0) B.yield.multiplyScalar(Math.exp(-1.2 * dt)); const l = B.yield.length(); if (l > 2.6) B.yield.multiplyScalar(2.6 / l); B.pos.add(B.yield); }
    constrain(B.pos);
    const mvx = (B.pos.x - prevX) / dt, mvz = (B.pos.z - prevZ) / dt; B.vx = damp(B.vx || 0, mvx, 10, dt); B.vz = damp(B.vz || 0, mvz, 10, dt); const mv = Math.hypot(B.vx, B.vz);
    // which way he faces: the way he goes; standing, towards you once you are well round to the side — and then he steps round
    const dx = S.pos.x - B.pos.x, dz = S.pos.z - B.pos.z, dist = Math.hypot(dx, dz), me = Math.atan2(dx, dz); let to = B.face ?? B.yaw;
    if (mv > 0.45) to = Math.atan2(B.vx, B.vz); else if (dist > 0.8 && S.phase === 'play') { if (B.restT > 0) B.look = true; B.look = (B.look ?? false) ? Math.abs(wrapA(me - B.yaw)) > 0.25 : Math.abs(wrapA(me - B.yaw)) > 1.0; if (B.look) to = me; }
    B.face = to; turnBuddy(to, mv > 0.45, dt); B.mv = mv; B.fwd = B.vx * Math.sin(B.yaw) + B.vz * Math.cos(B.yaw) < -0.1 ? -1 : 1;
    B.lookTo = mv > 0.45 ? B.yaw + clamp(wrapA(to - B.yaw) * 1.6 + 0.35 * Math.sin(gt * 0.37) * Math.sin(gt * 0.23 + 1), -0.9, 0.9) : dist < 7 && dist > 0.4 ? me : B.yaw;      // on the move he looks where he is about to turn, and about him; standing he looks at you
    B.lookP = dist < 7 && mv <= 0.45 ? Math.atan2(S.eyeY - 1.62, dist) : -0.1;
  }
  const bm = mouthAt(B.pos);
  if (bm && !finale) {
    const mine = S.cr.st === 'on' && S.cr.dir === bm ? (S.cr.s - (bm > 0 ? CZ0 : CZ1)) * bm > 1.3 : !S.cr.st && where(S.pos).s.i >= 4 && (localOf(segs[4], S.pos.x, S.pos.z)[0] - (CZ0 + CZ1) / 2) * bm > 0;
    if (mine && !(S.cr.st && S.cr.rate < 0.1)) { crawlBegin(B.cr, B.pos, B.yaw); B.speed = 0; }
  }
  const moved = Math.hypot(B.pos.x - prevX, B.pos.z - prevZ);
  { B.stepD += moved; const stride = B.speed > 2.2 ? 0.95 : 0.74; if (B.stepD > stride) { B.stepD -= stride; const d2 = B.pos.distanceTo(camera.position); if (d2 < 22) { const rt = _v.set(Math.cos(S.yaw), 0, -Math.sin(S.yaw)); const pan = clamp(_v2.set(B.pos.x - camera.position.x, 0, B.pos.z - camera.position.z).normalize().dot(rt) * 0.8, -1, 1); sfx.step(floorAt(B.pos.x, B.pos.z) < WL, B.speed > 2.2, 0.55 / (1 + d2 * 0.28), pan); } } }
  buddyPose(dt);
}
function wrapA(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
const _v2 = new THREE.Vector3();

/* ───────────── Interaction ───────────── */
function nearbyAction() {
  if (S.phase !== 'play' || S.fail) return null;
  if (S.attack > 4.6 && !S.masked) return { don: true };
  for (const g of GATES) {
    if (g.open) continue;
    const [al, la] = localOf(segs[g.seg], S.pos.x, S.pos.z);
    if (al > g.at - 1.9 && al < g.at - 0.1 && Math.abs(la) < HW) return { g };
  }
  for (const sv of steamVents) {
    if (!sv.jet || sv.closed || !sv.valvePos) continue;
    if (Math.hypot(S.pos.x - sv.valvePos.x, S.pos.z - sv.valvePos.z) < 1.65) return { valve: sv };
  }
  if (Math.hypot(S.pos.x - END_SHAFT.x, S.pos.z - END_SHAFT.z) < 1.35) return { exit: true };
  return null;
}
const LINES = [['SOKOL-1', 'Je dole. Ten rachot museli počuť až hore.'], ['SOKOL-2', 'Dobre. Na ďalšej križovatke pozor, jedna vetva je zavalená. Pamätám si ju ešte zo služby.'], ['SOKOL-2', 'Posledná. Šachta je kúsok, nad ňou je kotolňa.']];
function prompt(html, p = 0, working = false, interact = false) {
  const pr = $('#prompt');
  pr.classList.toggle('on', !!html || pr.classList.contains('doneFlash'));
  pr.classList.toggle('working', !!working);
  pr.classList.toggle('interact', !!interact);
  if (html) {
    if (pr._h !== html) pr.querySelector('.t').innerHTML = pr._h = html;
    pr.querySelector('.bar').style.visibility = p > 0 ? 'visible' : 'hidden';
    pr.querySelector('.bar i').style.width = (p * 100).toFixed(1) + '%';
  }
}
function flashPromptDone(label) {
  const pr = $('#prompt'); if (!pr) return;
  pr.querySelector('.t').innerHTML = pr._h = label;
  pr.querySelector('.bar').style.visibility = 'visible';
  pr.querySelector('.bar i').style.width = '100%';
  pr.classList.remove('working', 'interact');
  pr.classList.add('on', 'doneFlash');
  clearTimeout(flashPromptDone.t);
  flashPromptDone.t = setTimeout(() => { pr.classList.remove('doneFlash'); }, 420);
}
function updateGates(dt) {
  for (const g of GATES) {
    g.jolt = Math.max(0, (g.jolt || 0) - dt * 4.5);
    if (!g.open) {
      // pružná vizuálna odozva mreže počas páčenia, prestrihávania a vytrhávania
      if (g.kind === 'kick') {
        const give = g.prog * 0.16 + g.jolt * 0.14 * Math.sin(gt * 38);
        g.piv.rotation.y = -give;
      } else if (g.kind === 'cut') {
        const rattle = g.jolt * 0.045 * Math.sin(gt * 46);
        g.piv.rotation.y = -g.prog * 0.04 + rattle;
        if (g.lock) g.lock.rotation.z = g.jolt * 0.32 * Math.sin(gt * 52);
      } else if (g.kind === 'lift') {
        g.piv.rotation.x = g.prog * 0.22 + g.jolt * 0.05 * Math.sin(gt * 30);
      }
      continue;
    }
    if (g.anim >= 1) continue;
    g.anim = Math.min(1, g.anim + dt / (g.kind === 'lift' ? 1.1 : 1.6));
    const k = g.kind === 'lift' ? g.anim * g.anim : 1 - (1 - g.anim) ** 3;
    if (g.kind === 'lift') {
      g.piv.rotation.x = lerp(0.22, 1.5, k);
      if (g.anim >= 1 && !g.landed) {
        g.landed = true; if (!g.smp) { sfx.splash(); sfx.clank(0.5, 0, 0.7); } S.shake = 0.65;
        const gp = segPoint(segs[g.seg], g.at + 0.9, 0, WL);
        for (let r = 0; r < 3; r++) spawnRipple(gp.x + (Math.random() - 0.5) * 0.4, gp.z + (Math.random() - 0.5) * 0.4, 2.4 + r * 0.5, 1.2 + r * 0.2);
      }
    } else g.piv.rotation.y = -lerp(g.kind === 'kick' ? 0.16 : 0.04, g.kind === 'kick' ? 1.75 : 1.5, k);
  }
  const act = nearbyAction(); S.working = !!(act?.g || act?.valve) && S.holdE;
  if (act?.don) { prompt('<kbd>E</kbd> — nasadiť dýchací prístroj', 0, false, true); if (S.holdE) { S.holdE = false; beginDon(); } return; }
  if (act?.valve) {
    const sv = act.valve;
    if (S.holdE) {
      const before = sv.prog;
      sv.prog = Math.min(1, sv.prog + dt / 2.2);
      if (sv.wheel) sv.wheel.rotation.x += dt * 4.8;
      if (Math.floor(sv.prog * 3) > Math.floor(before * 3) && sv.prog < 1) { sfx.valve(false); S.shake = Math.max(S.shake, 0.16); }
      if (sv.prog >= 1) {
        sv.closed = true; sfx.valve(true);
        flashPromptDone('Ventil pary · zavretý ✓');
        puffDust(sv.pos, 10, 0.35, 0.16);
        say(0.35, 'SOKOL-2', 'Ventil je zavretý. Môžeš ísť.', 3800);
        return;
      }
    } else sv.prog = Math.max(0, sv.prog - dt * 0.2);
    const pct = sv.prog > 0.02 ? ` (${Math.round(sv.prog * 100)}%)` : '';
    prompt(`Ventil pary · drž <kbd>E</kbd> — zavrieť ventil${pct}`, sv.prog, S.holdE, true);
    return;
  }
  if (act?.g) {
    const g = act.g;
    if (!g.seen) { g.seen = true; say(0.25, 'SOKOL-2', g.hint, 4200); }
    const gp = segPoint(segs[g.seg], g.at, 0, 1.05);
    if (S.holdE) {
      const before = g.prog;
      g.prog = Math.min(1, g.prog + dt / (g.kind === 'kick' ? 3.2 : g.kind === 'cut' ? 3.8 : 4.4));
      if (g.kind === 'kick') {
        if (Math.floor(g.prog * 4) > Math.floor(before * 4)) {
          g.jolt = 1; if (!sfx.gateKick()) { sfx.thump(0.7); sfx.clank(0.45, 0, 0.9 + Math.random() * 0.2); } sfx.strain(S.masked);
          S.shake = Math.max(S.shake, 0.58); S.recoil = Math.max(S.recoil, 0.65);
          S.kickPitch = -0.045; S.kickRoll = 0.036;
          puffDust(gp, 18, 0.7, 0.08);
        }
      } else if (g.kind === 'cut') {
        if (Math.floor(g.prog * 6) > Math.floor(before * 6)) {
          g.jolt = 0.85; if (!sfx.cutStrain()) sfx.creak(0.32, 310 + Math.random() * 110); S.shake = Math.max(S.shake, 0.22);
          const lp = segPoint(segs[g.seg], g.at, HW - 0.18, 1.05);
          puffDust(lp, 8, 0.25, 0.05);
          emitSparks(lp, 6);
        }
        if (g.prog >= 1) {
          const lp = segPoint(segs[g.seg], g.at, HW - 0.18, 1.05);
          emitSparks(lp, 12);
          if (!sfx.chainCut()) { sfx.snip(); sfx.clank(0.32, 0.3, 1.6); } g.lock.visible = false; g.chain.visible = false;
        }
      } else {
        if (Math.floor(g.prog * 3) > Math.floor(before * 3)) {
          g.jolt = 0.9; if (!sfx.mudPull()) sfx.grind(); sfx.strain(S.masked); S.shake = Math.max(S.shake, 0.42);
          spawnRipple(gp.x, gp.z, 1.5, 0.9); puffDust(segPoint(segs[g.seg], g.at, 0, 0.25), 14, 0.6, 0.06);
        }
      }
      if (g.prog >= 1) {
        g.open = true; S.gatesDone++;
        $('#gatesN').textContent = `${S.gatesDone}/3`; if (S.gatesDone === 3) $('#o2').classList.add('done');
        if (g.kind !== 'lift') { if (!sfx.gateCreak()) sfx.creak(1.5, 120); setTimeout(() => sfx.clank(0.45, -0.4, 0.8), 1300); } else g.smp = sfx.mudFree();
        flashPromptDone(`${g.label} · prekonaná ✓`);
        saveCheckpoint(g);
        say(0.9, ...LINES[S.gatesDone - 1]);
        return;
      }
    } else g.prog = Math.max(0, g.prog - dt * 0.15);
    const pct = g.prog > 0.02 ? ` (${Math.round(g.prog * 100)}%)` : '';
    prompt(`${g.label} · drž <kbd>E</kbd> — ${g.act}${pct}`, g.prog, S.holdE, true);
  } else if (act?.exit) { prompt('Stupadlá von · <kbd>E</kbd> — vyliezť', 0, false, true); if (S.holdE) finish(); }
  else prompt(!locked && !document.body.classList.contains('touch') ? 'Klikni — ovládanie myšou' : '');
}

/* ───────────── Lights each frame ───────────── */
const _v = new THREE.Vector3(), _right = new THREE.Vector3(), _q = new THREE.Quaternion(), _m4 = new THREE.Matrix4(), viewQ = new THREE.Quaternion();
function updateLights(t, dt) {
  // the weapon light: in the hands it goes where he looks, on the sling it hangs and points at the ground
  const slung = off ? S.sling ?? 0 : 1;
  if (off) off.rifle.localToWorld(torchRig.position.copy(RIFLE.torch));
  else torchRig.position.copy(camera.position);
  const gunQ = off ? off.rifle.quaternion.clone().multiply(_q.setFromAxisAngle(UP, Math.PI)) : camera.quaternion;      // the rifle looks along +Z, a light rig along -Z
  const lamp = S.phase === 'don' || !!S.cr.st || (S.phase === 'play' && S.sling > 0.25);          // a lamp on the helmet while both hands are busy
  const first = lamp || (off?.fpv && slung < 0.02 && S.lowered < 0.02);
  if (lamp) torchRig.position.copy(camera.position).addScaledVector(_v.set(1, 0, 0).applyQuaternion(camera.quaternion), 0.08).addScaledVector(_v.set(0, 1, 0).applyQuaternion(camera.quaternion), 0.07);
  torchRig.quaternion.slerp(first ? viewQ : gunQ, 1 - Math.exp(-(first ? 22 : 15) * dt));
  torch.decay = lerp(1.6, 1.0, S.crawlK);       // a wide head lamp a hand from the wall: the eye evens it out
  const want = torchOn && S.phase !== 'title' && S.phase !== 'end' ? (S.under ? 1 : 0.55) : 0;
  // how far the beam reaches before it meets concrete; the eye stops down when that is close
  const td = new THREE.Vector3(0, 0, -1).applyQuaternion(torchRig.quaternion);
  let reach = 0.5; if (S.under && !S.cr.st) for (; reach < 12; reach += 0.5) { _v.copy(torchRig.position).addScaledVector(td, reach); if (_v.y > CEIL || _v.y < WL || !open(_v)) break; const [a4, l4] = localOf(segs[4], _v.x, _v.z); if (Math.abs(l4) < HW && a4 > CZ0 - 0.6 && a4 < CZ1 + 0.6) break; }       // the heap stops it too else reach = 6;
  if (S.cr.st) {       // how far the hole goes on in the direction he looks: the eye stops down in front of a wall
    let w = 0.15; for (; w < 3; w += 0.12) { _v.copy(torchRig.position).addScaledVector(td, w); const [al, la] = localOf(segs[4], _v.x, _v.z); if (_v.y < 0.02 || (al > CZ0 && al < CZ1 ? Math.abs(la - PATH.x(al)) > PATH.w(al) || _v.y > PATH.h(al) : Math.abs(la) > HW || _v.y > CEIL || (al > CZ0 - 1 && al < CZ1 + 1 && (_v.y > 0.8 + (al < CZ0 ? CZ0 - al : al - CZ1))))) break; }
    S.wall = damp(S.wall ?? w, w, 9, dt);
  } else S.wall = undefined;
  if (S.under && !S.cr.st && bud?.group.visible) {       // … and so does the buddy: the beam on him from two steps away must not bleach him
    _v.set(B.pos.x, B.cr.st ? 0.3 : 1.25, B.pos.z).sub(torchRig.position); const d = _v.length(), k = smooth((_v.normalize().dot(td) - 0.86) / 0.1); reach = lerp(reach, Math.min(reach, Math.max(0.7, d * 0.8)), k);
  }
  S.reach = damp(S.reach ?? 6, reach, 7, dt);
  torch.intensity = damp(torch.intensity, want * (S.phase === 'don' ? 6 : S.cr.st ? (38 + 17 * (1 - S.crawlK)) * clamp((S.wall / 2.1) ** 1.05, 0.08, 1) : 150 * clamp((S.reach / 7) ** 1.25, 0.05, 1)), 12, dt);
  bounce.position.copy(torchRig.position).addScaledVector(td, Math.min(S.reach * 0.6, 3.2));
  bounce.intensity = S.under ? damp(bounce.intensity, S.phase === 'don' ? 0 : S.crawlK > 0.3 ? 0.1 * want : want * 0.95 * clamp(S.reach / 3, 0.25, 1), 10, dt) : 0;
  const hands = S.phase === 'descend' || S.phase === 'climb' || S.phase === 'don' || S.crawlK > 0.3;
  S.flash = Math.max(0, S.flash - dt * 16);
  fill.position.copy(camera.position).addScaledVector(camera.getWorldDirection(_v), S.flash > 0 ? 0.8 : 0.02).y -= 0.03;
  fill.intensity = (off?.fpv ? (S.phase === 'don' ? 0.1 * (1 - 0.93 * span(S.t, 2.9, 3.2) * (1 - span(S.t, 3.5, 4.0))) : hands ? 0.1 : 0.05) : 0) * (torchOn ? 1 : 0.2) + S.flash * 11;
  if (off) {
    off.lampLens.visible = torchOn;
    flashSprite.visible = S.flash > 0.05 && off.fpv; if (flashSprite.visible) { off.rifle.localToWorld(flashSprite.position.copy(RIFLE.muzzle)); flashSprite.scale.setScalar(0.22 + Math.random() * 0.12); flashSprite.material.rotation = Math.random() * 6; }
  }
  const V = pipe.vol;
  torch.getWorldPosition(V.spotPos.value[0]);
  torch.target.getWorldPosition(_v); V.spotDir.value[0].copy(_v).sub(V.spotPos.value[0]).normalize();
  V.spotCos.value[0].set(Math.cos(0.6), Math.cos(0.16));
  V.spotCol.value[0].set(1, 0.95, 0.86).multiplyScalar(torch.intensity * 0.014 * (S.crawlK > 0.3 ? 0.3 : 1));
  moteMat.uniforms.tPos.value.copy(V.spotPos.value[0]); moteMat.uniforms.tDir.value.copy(V.spotDir.value[0]); moteMat.uniforms.tOn.value = torch.intensity / (S.phase === 'don' ? 25 : S.crawlK > 0.3 ? 30 : 150);
  moteMat.uniforms.center.value.copy(camera.position); moteMat.uniforms.time.value = t;
  // lamps: flicker / fault / red emergency, then the nearest lit ones get the real lights
  const cam = camera.position, under = S.under;
  _right.set(Math.cos(S.yaw), 0, -Math.sin(S.yaw));
  let buzzLv = 0, buzzPan = 0;
  for (const l of lamps) {
    if (l.state === 'dead') continue;
    const prevCur = l.cur;
    if (l.state === 'red') {
      l.cur = 0.55 + 0.45 * Math.sin(t * 3.4 + l.seed);
      l.bulb.material.emissiveIntensity = 18 * l.cur;
      continue;
    }
    if (l.state === 'flicker' || l.state === 'fault') {
      const rate = l.state === 'fault' ? 20 : 14;
      const k = Math.floor(t * rate + l.seed), h = Math.abs((Math.sin(k * 91.7 + l.seed) * 43758.5453) % 1);
      const burst = Math.sin(t * (l.state === 'fault' ? 1.15 : 0.7) + l.seed) > (l.state === 'fault' ? -0.15 : 0.2);
      l.cur = burst ? (h > (l.state === 'fault' ? 0.45 : 0.35) ? (l.state === 'fault' ? 1.25 : 1) : 0.04) : 1;
      if (under && S.phase === 'play') {
        const d = l.pos.distanceTo(cam);
        if (d < 13) {
          const lv = (l.state === 'fault' ? 1 : 0.55) / (1 + d * d * 0.12);
          if (lv > buzzLv) {
            buzzLv = lv;
            buzzPan = _v.subVectors(l.pos, cam).normalize().dot(_right);
          }
          l.sparkT = Math.max(0, (l.sparkT || 0) - dt);
          if (l.state === 'fault' && prevCur < 0.2 && l.cur > 0.9 && l.sparkT <= 0 && Math.random() < 0.45) {
            l.sparkT = 0.55 + Math.random() * 0.9;
            sfx.spark(buzzPan * 0.85, d);
          }
        }
      }
    }
    l.bulb.material.emissiveIntensity = 14 * l.cur;
  }
  setLampBuzz(under && S.phase === 'play' ? buzzLv : 0, buzzPan * 0.85);
  let steamLv = 0, steamPan = 0;
  if (under) {        // a run, its two chambers and the runs beyond them; every bend hides the rest
    const w = where(cam), near = new Set(), a = w.s.dead ? 5 : w.s.i, b = w.s.dead ? 5 : w.s.i + 1;
    for (const c of [a, b]) { near.add('c' + c).add('r' + (c - 1)).add('r' + c).add('c' + (c - 1)).add('c' + (c + 1)); if (c === 5) near.add('r8'); }
    for (const n in sect) sect[n].visible = near.has(n) && (n !== 'r8' || a === 5 || b === 5);
    // teplejšia para a žiara kotolne od 3. mreže (seg 5..7) smerom k výstupnej šachte
    const targetHeat = w.s.dead ? 0 : w.s.i >= 6 ? 0.88 : w.s.i === 5 ? smooth((w.al - 6) / 18) * 0.68 : 0;
    V.boilerHeat.value = damp(V.boilerHeat.value, targetHeat, 2.2, dt);
    pipe.mirror.uniforms.boilerHeat.value = V.boilerHeat.value;
    pipe.lens.heat.value = V.boilerHeat.value;
    S.nextSteam -= dt;
    const doPuff = S.nextSteam <= 0;
    if (doPuff) S.nextSteam = 0.14;
    if (w.s.i >= 5 && !w.s.dead) {
      for (const sv of steamVents) {
        const d2 = sv.pos.distanceToSquared(cam);
        if (d2 > 18 * 18) continue;
        if (sv.jet) {
          if (sv.closed) continue;
          // periodický ventil horúcej pary: 3.2 s pokoj → 0.8 s varovné syčanie → 2.6 s plný prúd
          const cyc = (t + sv.phase) % 6.6;
          const active = cyc > 4.0 ? 1 : cyc > 3.2 ? (cyc - 3.2) / 0.8 * 0.35 : 0;
          if (active > 0.05) {
            const d = Math.sqrt(d2), lv = active / (1 + d * d * 0.08);
            if (lv > steamLv) { steamLv = lv; steamPan = _v.subVectors(sv.pos, cam).normalize().dot(_right); }
            if (doPuff) {
              _v.copy(sv.pos).addScaledVector(sv.dir, active > 0.5 ? 0.55 : 0.15);
              puffDust(_v, active > 0.5 ? 6 : 2, active > 0.5 ? 0.55 : 0.22, active > 0.5 ? 0.12 : 0.22);
            }
            // priamy prechod cez aktívny prúd pary: krátke zahmlenie priezoru + zrýchlený tep
            if (active > 0.6 && S.phase === 'play' && !S.fail && sv.center.distanceTo(cam) < 1.35) {
              if (S.masked) { S.breath.fog = Math.min(0.9, S.breath.fog + dt * 1.45); S.visorDrops = Math.min(0.75, S.visorDrops + dt * 0.35); }
              S.breath.effort = Math.min(1, S.breath.effort + dt * 0.75);
              S.shake = Math.max(S.shake, 0.25);
              if (!S.evSteamWarn) { S.evSteamWarn = true; say(0.15, 'SOKOL-2', 'Para z kotolne! Počkaj, kým to povolí, potom prebehni.', 4400); }
            }
          }
        } else if (doPuff && d2 < 16 * 16) puffDust(sv.pos, 2, 0.22, 0.26);
      }
    }
    // padajúci popol / prach v rannom lúči svetla pod výstupnou šachtou pri kotolni (0 extra draw calls)
    if (doPuff && !w.s.dead && w.s.i === 7 && END_SHAFT.distanceToSquared(cam) < 18 * 18) {
      _v.set(END_SHAFT.x, 2.35, END_SHAFT.z);
      puffDust(_v, 3, 0.65, -0.18);
    }
  } else { for (const n in sect) sect[n].visible = n === 'c0'; V.boilerHeat.value = 0; pipe.mirror.uniforms.boilerHeat.value = 0; pipe.lens.heat.value = 0; }
  setSteamJet(under && S.phase === 'play' ? steamLv : 0, steamPan * 0.85);
  const hal = localOf(segs[4], cam.x, cam.z)[0], inHole = S.cr.st && under ? 1 - smooth((Math.min(hal - CZ0, CZ1 - hal) + 1.2) / 3.2) : 1;       // the heap stands between him and the lamps
  const near = under ? lamps.filter((l) => l.state !== 'dead').map((l) => ({ l, d: l.pos.distanceToSquared(cam) })).filter((o) => o.d < 22 * 22).sort((a, b) => a.d - b.d).slice(0, 4) : [];
  for (let k = 0; k < 4; k++) {
    const o = near[k], L = pool[k];
    if (!o) { L.intensity = 0; V.lampPos.value[k].set(0, -99, 0); V.lampCol.value[k].set(0, 0, 0); continue; }
    L.position.copy(o.l.pos); L.intensity = o.l.I * o.l.cur * smooth((22 - Math.sqrt(o.d)) / 5) * inHole;
    L.color.set(o.l.red ? '#ff2f1f' : o.l.warm ? '#ff9f48' : '#ffb35c');
    V.lampPos.value[k].copy(o.l.pos); V.lampCol.value[k].set(1, o.l.red ? 0.16 : o.l.warm ? 0.54 : 0.62, o.l.red ? 0.12 : o.l.warm ? 0.22 : 0.3).multiplyScalar(L.intensity * (o.l.red ? 0.022 : 0.012));
  }
  for (let k = 4; k < 6; k++) { V.lampPos.value[k].set(0, -99, 0); V.lampCol.value[k].set(0, 0, 0); }
  // street light through the drains: beams for the nearest four (the exit's daylight is one of them), the real spot for the nearest grate
  const bs = beams.map((b) => ({ b, d: (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2 })).sort((a, b) => a.d - b.d);
  const nb = bs.find((o) => o.b.p)?.b;
  if (nb && nb !== drainAt) { drainAt = nb; drainLight.position.copy(nb.p).y += 0.25; drainLight.target.position.copy(nb.floor); drainLight.target.updateMatrixWorld(); }
  drainLight.shadow.needsUpdate = true;                // hoses move through it
  for (let k = 0; k < 4; k++) {
    if (!under) { V.beam.value[k].set(0, 0, -99, 0.01); continue; }
    const b = bs[k].b; V.beam.value[k].set(b.x, b.z, b.top, b.r); V.beamCol.value[k].copy(b.col); V.beamDir.value[k].copy(b.dir);
  }
  // the buddy's rifle light (a head lamp when he is crawling)
  const bOn = bud && bud.group.visible && under && B.state !== 'ladder';
  if (bOn) {
    const cr = !!B.cr.st && !!B.eyes;
    if (cr) { const y = B.yaw + B.cr.bend; _v.set(Math.sin(y), -0.12, Math.cos(y)); bLamp.position.copy(B.eyes.E).addScaledVector(_v, 0.16).y += 0.1; bLamp.target.position.copy(bLamp.position).addScaledVector(_v, 4); }
    else { bud.rifle.localToWorld(bLamp.position.copy(RIFLE.torch)); _v.set(0, 0, 1).transformDirection(bud.rifle.matrixWorld); bLamp.target.position.copy(bLamp.position).addScaledVector(_v, 4); }
    bLamp.intensity = damp(bLamp.intensity, cr ? 5 : 46, 6, dt);
    bLamp.position.addScaledVector(_v, 0.02);
    V.spotPos.value[1].copy(bLamp.position); V.spotDir.value[1].copy(_v);
    V.spotCos.value[1].set(Math.cos(0.5), Math.cos(0.2)); V.spotCol.value[1].set(1, 0.9, 0.75).multiplyScalar(bLamp.intensity * (B.crawlK > 0.4 ? 0.004 : 0.012));
    moteMat.uniforms.bPos.value.copy(bLamp.position); moteMat.uniforms.bDir.value.copy(_v); moteMat.uniforms.bOn.value = clamp(bLamp.intensity / 46, 0, 1);
  } else { bLamp.intensity = 0; moteMat.uniforms.bOn.value = 0; }
  if (!under) {
    const sod = yardLights[0];
    V.spotPos.value[1].copy(sod.position); V.spotDir.value[1].copy(sod.target.position).sub(sod.position).normalize();
    V.spotCos.value[1].set(Math.cos(0.95), Math.cos(0.95 * 0.4)); V.spotCol.value[1].set(1, 0.55, 0.22).multiplyScalar(5.5);
    const fl = 0.75 + 0.25 * Math.sin(t * 17) * Math.sin(t * 7.3 + 1) + 0.1 * Math.sin(t * 31);
    fire.light.intensity = 30 * fl;
    V.lampPos.value[0].copy(fire.light.position); V.lampCol.value[0].set(1, 0.45, 0.15).multiplyScalar(0.35 * fl);
    fire.flames.forEach((sp, k) => {
      const ph = (t * 1.6 + k / fire.flames.length) % 1;
      sp.position.copy(fire.pos).add(new THREE.Vector3(Math.sin(k * 2.1 + t * 3) * 0.08, 0.1 + ph * 0.7, Math.cos(k * 1.7 + t * 2.5) * 0.08));
      sp.scale.set(0.55 * (1 - ph * 0.6), 0.8 * (1 - ph * 0.3), 1); sp.material.opacity = Math.sin(ph * Math.PI);
    });
  } else if (!bOn) V.spotCol.value[1].set(0, 0, 0);
}
function updateDrops(dt) {
  const cam = camera.position, w = where(cam);
  for (let i = 0; i < DROPS; i++) {
    const d = drops[i];
    if (d.p.y < -50) {
      d.wait -= dt;
      if (d.wait < 0 && w) {
        const al = Math.round((w.al + (Math.random() - 0.3) * 16) / 2) * 2 + (Math.random() - 0.5) * 0.1;   // under a joint
        if (al > D0 && al < runEnd(w.s) - 3 && !(w.s.i === 4 && al > CZ0 - 1 && al < CZ1 + 1)) { d.p.copy(segPoint(w.s, al, (Math.random() - 0.5) * 1.8, CEIL - 0.02)); d.v = 0; }
        d.wait = 0.2 + Math.random() * 1.5;
      }
    } else {
      d.v += 9.8 * dt; d.p.y -= d.v * dt;
      if (d.p.y < Math.max(floorAt(d.p.x, d.p.z), WL)) {
        const dist = d.p.distanceTo(cam);
        if (floorAt(d.p.x, d.p.z) < WL) spawnRipple(d.p.x, d.p.z, 0.9 + Math.random() * 0.4, 0.75);
        const pan = _v.subVectors(d.p, cam).normalize().dot(_right) * 0.8;
        if (S.masked && Math.hypot(d.p.x - cam.x, d.p.z - cam.z) < 1.15 && Math.random() < 0.65) {
          S.visorDrops = Math.min(0.6, S.visorDrops + 0.14);
          sfx.visorDrop(pan);
        }
        if (dist < 9 && Math.random() < 0.5) sfx.drip(pan, dist);
        d.p.y = -99;
      }
    }
    _m4.makeTranslation(d.p.x, d.p.y, d.p.z); dropMesh.setMatrixAt(i, _m4);
  }
  dropMesh.instanceMatrix.needsUpdate = true;
  for (let i = 0; i < RIPPLES; i++) {
    const r = ripples[i];
    if (r.t >= r.dur) { _m4.makeTranslation(0, -99, 0); rippleMesh.setMatrixAt(i, _m4); continue; }
    r.t += dt;
    const k = clamp(r.t / r.dur, 0, 1), sc = (0.35 + 4.8 * k) * r.maxR * (1 - k * 0.15);
    _m4.makeScale(sc, 1, sc); _m4.setPosition(r.x, WL + 0.004, r.z);
    rippleMesh.setMatrixAt(i, _m4);
  }
  rippleMesh.instanceMatrix.needsUpdate = true;
}
// is there air at p (a hand's breadth from the concrete)? — the muzzle must not go through walls or shut gates
function open(p) {
  for (const n of NODES) if (Math.hypot(p.x - n.x, p.z - n.y) < R - 0.05) return true;
  for (const s of segs) {
    const [al, la] = localOf(s, p.x, p.z);
    if (Math.abs(la) < HW - 0.06 && al > 0 && al < (s.dead ? s.L - 3.2 : s.L)) return !GATES.some((g) => g.seg === s.i && !g.open && Math.abs(al - g.at) < 0.06);
  }
  return false;
}

/* ───────────── First person on his belly ─────────────
   The body is where the clip puts it, the camera is where its eyes are. The head turns on its own, only so far; the body
   turns with the hole and no other way — nobody spins round in eighty centimetres. */
const K_LOOK = { yaw: 1.15, up: 0.42, down: -0.62 };
function crawlPlay(dt) {
  const c = S.cr, w0 = where(S.pos), L = S.look, st0 = c.st;
  const want = S.fail ? 0 : (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 0.75 : 0);
  const bg = B.cr.st === 'on' && B.cr.dir === c.dir ? (c.s - B.cr.s) * c.dir - 1.95 : 9, held = want < 0 ? clamp(bg * 4, 0, 1) : 1;       // backing into him: not through him
  const tight = 1 - 0.28 * Math.exp(-(((S.cr.s - CZ0 - 8.7) / 1.1) ** 2)), o = crawlStep(c, dt, want * held * CK.rate * tight * (1 - 0.5 * S.tox), CK);
  const P = pose(off, dt, { yaw: o.yaw, pos: o.pos.setY(0), mode: 'rifle', sling: S.sling = Math.min(1, st0 === 'in' ? Math.max(S.sling || 0, span(c.t, 0, 0.55)) : 1), viewQ: S.sling < 0.98 ? viewQ : undefined, crawl: { ...o.clip, stroke: o.stroke, bend: o.bend, look: L.y, ground: crawlGround }, hood: S.masked ? 'on' : 'chest' });
  S.crawlK = c.k; S.speed = Math.abs(c.rate) > 0.05 || c.st !== 'on' ? 0.8 : 0; S.fwdSpeed = 0; S.stepDist = 0; S.running = false;
  const lift = updateBreath(dt);
  // the eyes: the clip's, its quick shaking taken out
  if (!L.eye) { L.eye = camera.position.clone(); L.off = L.eye.clone().sub(P.E); L.t = 0; }
  P.E.addScaledVector(_v.set(Math.sin(o.yaw + o.bend), 0, Math.cos(o.yaw + o.bend)), -0.1 * c.k).y += 0.03 * c.k;      // a hand's breadth behind his eyes: his own hands come into the picture
  L.t += dt; const eye = P.E.clone().addScaledVector(L.off, 1 - smooth(L.t / 0.6));
  L.eye.x = damp(L.eye.x, eye.x, 22, dt); L.eye.z = damp(L.eye.z, eye.z, 22, dt); L.eye.y = damp(L.eye.y, eye.y, 13, dt);
  // looking about: in the hole the neck goes so far and no farther, harder the closer to the end; left alone while moving, it comes back
  const lim = lerp(2.2, K_LOOK.yaw, c.k); L.idle += dt; L.y0 = damp(L.y0, 0, 5, dt);
  if (Math.abs(L.y) > lim) L.y = damp(L.y, Math.sign(L.y) * lim, 10, dt);
  if (L.idle > 0.8 && Math.abs(c.rate) > 0.3) { L.y = damp(L.y, 0, 0.9, dt); L.p = damp(L.p, 0, 0.6, dt); }
  L.p = clamp(L.p, lerp(-1.3, K_LOOK.down, c.k), lerp(1.3, K_LOOK.up, c.k));
  const tr = c.st === 'on' ? 0 : 1, hp = Math.asin(clamp(P.hf.y, -1, 1)), hl = Math.asin(clamp(P.hs.y, -1, 1));
  L.hp = damp(L.hp ?? 0, clamp(hp, -1.1, 0.5) * (c.st === 'in' ? 0.75 : tr ? 0.5 : 0.12), tr ? 7 : 4, dt); L.hr = damp(L.hr ?? 0, clamp(-hl, -0.3, 0.3) * (tr ? 0.5 : 0.35), 6, dt);
  L.by = damp(L.by ?? 0, o.bend, 6, dt);
  const yaw = o.yaw + Math.PI + L.by + L.y + L.y0; S.yaw = yaw; S.pitch = L.p;
  const e = L.eye.clone(); e.y += lift * 0.5;
  setCam(e, clamp(L.p + L.hp - 0.33 * c.k, -1.35, 1.35), yaw, L.hr - 0.12 * L.y * c.k + S.tox * 0.06 * Math.sin(gt * 0.9));
  viewQ.copy(camera.quaternion); S.pos.set(L.eye.x, 0, L.eye.z); S.eyeY = L.eye.y; S.lowered = 0;
  pipe.lens.maskAmt.value = damp(pipe.lens.maskAmt.value, S.masked ? 1 : 0, 6, dt);
  camera.fov = damp(camera.fov, 74, 3, dt); camera.updateProjectionMatrix();
  if (c.st === 'on') { crawlSfx(c, 1); if (c.k > 0.9 && c.s * c.dir < (c.dir > 0 ? CZ0 : -CZ1) + 1.5 && !S.hintCr) { S.hintCr = true; } }
  if (st0 !== c.st) sfx.rustle();
  if (o.done && B.state === 'follow' && !B.cr.st && (c.end.z - B.pos.z) ** 2 + (c.end.x - B.pos.x) ** 2 < 25) {      // out again on the side you came from: his trail starts over, from him to you
    B.tr.length = 0; const n = Math.max(1, Math.round(B.pos.distanceTo(c.end) / 0.2)); for (let i = 0; i <= n; i++) trailPush(_v.copy(B.pos).lerp(c.end, i / n)); B.ps = 0; B.side = 0; if (B.yield) B.yield.set(0, 0, 0);
  }
  if (o.done) { S.pos.copy(c.end).setY(0); S.yaw = c.yaw + Math.PI + L.y; S.pitch = L.p; S.look = null; S.crawlK = 0; S.vel.set(0, 0, 0); S.sling = 1; viewQ.copy(camera.quaternion); }
  prompt(c.st === 'on' && !want && !S.fail && L.idle > 0.5 ? (document.body.classList.contains('touch') ? 'Posuň páčku vpred / vzad' : '<kbd>W</kbd> vpred · <kbd>S</kbd> vzad') : '');
  if (!S.fail) updateCrawl(dt, w0);
  playTail(dt);
}
/* Putting the apparatus on, out of the body's own eyes: the head is where the performance has it, the look goes to what the hands do. */
function donPlay(dt) {
  const t = S.t, D = S.don, ev = (k, at, fn) => { if (t > at && !D[k]) { D[k] = true; fn(); } }, a = DON.lead, L = D.L ||= { eye: camera.position.clone(), t: 0, g: new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), yaw0: S.yaw };
  ev('r0', 0.1, () => sfx.rustle()); ev('g', a + 0.2, () => { D.smp = sfx.don(); if (!D.smp) sfx.rustle(); }); ev('s', a + 0.7, () => D.smp || sfx.squeak()); ev('s2', a + 1.25, () => D.smp || sfx.squeak());
  ev('on', DON.hoodOn - 0.12, () => { S.masked = true; S.breath.fog = 0.28; S.breath.t = 0; S.breath.stage = 0; setMasked(true); $('#oxy').hidden = false; $('#o0').classList.add('done'); });
  ev('seal', a + 1.8, () => D.smp || sfx.squeak()); ev('blow', a + 2.0, () => D.smp || sfx.exhale(0.9, 1.2)); ev('r', a + 2.9, () => sfx.rustle());
  ev('say', DON.end - 0.8, () => radio('SOKOL-1', 'Kuklu mám. Dýcham z prístroja. Idem.'));
  S.sling = donSling(t); S.lowered = 0; S.speed = S.fwdSpeed = 0; const fl = floorAt(S.pos.x, S.pos.z), w = donWeight(t), lift = updateBreath(dt);
  const eye0 = new THREE.Vector3(S.pos.x, fl + EYE, S.pos.z), f0 = new THREE.Vector3(-Math.sin(S.yaw), 0, -Math.cos(S.yaw)), root = eye0.clone().addScaledVector(f0, -0.09).setY(fl);
  const P = pose(off, dt, { yaw: S.yaw + Math.PI, pos: root, t, mode: 'rifle', sling: S.sling, viewQ: S.sling < 0.98 ? viewQ : undefined, loco: { v: 0, ground: floorAt }, crawl: { don: true, a: 'Don', ta: donClipT(t), w }, hood: S.masked ? 'on' : 'chest' });
  const want = eye0.lerp(P.E, w), k = (r) => 1 - Math.exp(-r * dt); L.t += dt; L.eye.lerp(want, L.t < 0.5 ? k(8) : k(16)); S.eyeY = L.eye.y;
  // the look: a little behind the work, as eyes are; the mouse may lead it off a way
  const g = P.scene.gaze.clone(); if (w < 1) g.lerp(f0, 1 - w).normalize(); L.g.lerp(g, k(8.5)).normalize();
  const yaw = L.yaw0 + clamp(wrapA(Math.atan2(-L.g.x, -L.g.z) - L.yaw0), -0.65, 0.65) + S.lookX * 0.5, pitch = clamp(Math.asin(clamp(L.g.y, -1, 1)) + S.lookY * 0.4, -1.15, 1.0), hr = Math.asin(clamp(P.hs.y, -1, 1)); L.roll = damp(L.roll || 0, clamp(-hr, -0.25, 0.25) * 0.4 * w, 6, dt);
  const e = L.eye.clone(); e.y += lift; setCam(e, pitch, yaw, L.roll + S.tox * 0.06 * Math.sin(gt * 0.9)); viewQ.slerp(camera.quaternion, k(24));
  pipe.lens.maskAmt.value = damp(pipe.lens.maskAmt.value, S.masked ? 1 : 0, 9, dt); camera.fov = damp(camera.fov, 72, 4, dt); camera.updateProjectionMatrix();
  if (t > DON.end) { S.phase = 'play'; S.t = 0; S.sling = 0; S.pitch = pitch; S.yaw = yaw; S.eyeY = L.eye.y; S.swayX = S.swayY = 0; S.lookX = S.lookY = 0; }
  playTail(dt);
}
function playTail(dt) {
  updateDrops(dt);
  if (S.fail) updateFail(dt); else if (S.fadeIn > 0) { S.fadeIn -= dt; fadeTo(Math.max(0, S.fadeIn), '#000000'); } else fadeTo(0, '#000000');
    S.nextDrip -= dt; if (S.nextDrip < 0) { S.nextDrip = 0.5 + Math.random() * 2.5; sfx.drip((Math.random() - 0.5) * 1.6, 4 + Math.random() * 14); }
    S.nextRat -= dt; if (S.nextRat < 0) { S.nextRat = 30 + Math.random() * 40; if (S.gas < 0.1) sfx.rat((Math.random() - 0.5) * 1.8); }
    const w = where(S.pos);
    // mikroudálosť 1: vzdialené špliechnutie a tieň v tme pred 1. mrežou
    if (S.under && S.phase === 'play' && !S.evShadow && w && w.s.i === 1 && w.al > 4.5 && w.al < 13) {
      S.evShadow = 0.001;
      const sp = segPoint(segs[1], 18.2, 0, WL);
      spawnRipple(sp.x, sp.z, 1.8, 1.1);
      spawnRipple(sp.x + 0.3, sp.z - 0.2, 1.4, 1.0);
      sfx.darkSplash(0.25, 9);
      say(0.55, 'SOKOL-1', 'Imro… za mrežou niečo špliechlo.', 3800);
      say(4.5, 'SOKOL-2', 'Potkany. Sú tu veľké ako mačky. Svieť pred seba a choď.', 4200);
    }
    // mikroudálosť 3: príchod k červenému núdzovému svetlu pri výstupnej šachte ku kotolni
    if (S.under && S.phase === 'play' && !S.evRedSeen && w && w.s.i === 7 && w.al > 14) {
      S.evRedSeen = true;
      say(0.3, 'SOKOL-2', 'To červené svetlo vpredu, to je šachta ku kotolni. Hore je peklo, priprav sa.', 4800);
    }
    // tlmený ruch vzbury zhora (siréna, buchot, dunenie) — výrazne stúpa pri 3. mreži a šachte ku kotolni
    S.nextRiot -= dt;
    if (S.under && S.nextRiot < 0) {
      const nearEnd = w && !w.s.dead && w.s.i >= 6;
      S.nextRiot = nearEnd ? 6.5 + Math.random() * 5.5 : 13 + Math.random() * 14;
      let nearBoost = nearEnd ? 0.78 : 0.35;
      for (const b of beams) { const d = Math.hypot(b.x - S.pos.x, b.z - S.pos.z); if (d < 10) nearBoost = Math.max(nearBoost, 1 - d / 12); }
      for (const g of GATES) { const gp = segPoint(segs[g.seg], g.at); const d = Math.hypot(gp.x - S.pos.x, gp.z - S.pos.z); if (d < 8) nearBoost = Math.max(nearBoost, 0.85 - d / 14); }
      if (Math.hypot(S.pos.x - START_SHAFT.x, S.pos.z - START_SHAFT.z) < 8 || Math.hypot(S.pos.x - END_SHAFT.x, S.pos.z - END_SHAFT.z) < 10) nearBoost = Math.max(nearBoost, 1.1);
      const r = Math.random();
      sfx.riotMuffle(r < 0.36 ? 'siren' : r < 0.72 ? 'bang' : 'boom', nearBoost, (Math.random() - 0.5) * 1.1);
    }
    // temný podzemný ambientný dron + prúdiaci prievan vzduchu v blízkosti výstupnej šachty ku kotolni (seg 7–8)
    if (S.under && w) {
      const depthProg = w.s.dead ? 0.65 : clamp((w.s.i + w.al / Math.max(1, w.s.L)) / 8, 0, 1);
      const droneLv = clamp(0.18 + depthProg * 0.42 + pipe.lens.stress.value * 0.45 + S.gas * 0.18, 0, 1);
      setTensionDrone(droneLv);
      const endDist = Math.hypot(S.pos.x - END_SHAFT.x, S.pos.z - END_SHAFT.z);
      const draftLv = !w.s.dead && w.s.i >= 7 ? clamp(1 - endDist / 26, 0.15, 1) : endDist < 18 ? clamp(1 - endDist / 18, 0, 0.7) : 0;
      setShaftDraft(draftLv);
    } else { setTensionDrone(0); setShaftDraft(0); }
    // jemná spŕška kvapiek na priezor pri prechode priamo pod pouličným vpustom
    if (S.masked && S.under && !S.cr.st) {
      for (const b of beams) if (b.p && Math.hypot(b.x - S.pos.x, b.z - S.pos.z) < 0.9 && Math.random() < dt * 2.2) {
        S.visorDrops = Math.min(0.65, S.visorDrops + 0.12); sfx.visorDrop((Math.random() - 0.5) * 0.4);
      }
    }
    if (S.under && w) {
      const fl = floorAt(S.pos.x, S.pos.z), prox = fl < WL ? 1 : clamp(1 - Math.abs(w.la) / HW, 0.15, 0.85);
      const rightX = Math.cos(S.yaw), rightZ = -Math.sin(S.yaw);
      const toChanX = -w.s.lat.x * w.la, toChanZ = -w.s.lat.z * w.la;
      const pan = clamp((toChanX * rightX + toChanZ * rightZ) * 0.55, -0.65, 0.65);
      setWaterSpace(pan, prox);
    }
    if (w.s.dead && w.al > 8 && !S.saidDead) { S.saidDead = true; radio('SOKOL-1', 'Tu je zavalené. Nejde to. Vraciam sa.'); }
    if (w.s.i === 7 && w.al > 10 && !S.saidEnd) { S.saidEnd = true; $('#o1').classList.add('done'); }
    // orientačná trasová vzdialenosť ku kotolni (aktualizácia DOM len pri zmene o celý meter)
    if (w) {
      let rem = 0;
      if (w.s.dead) {
        rem = w.al;
        for (let i = 5; i < 8; i++) rem += segs[i].L;
      } else {
        rem = Math.max(0, w.s.L - w.al);
        for (let i = w.s.i + 1; i < 8; i++) rem += segs[i].L;
      }
      const m = Math.max(0, Math.round(rem));
      if (S.lastDist !== m) {
        S.lastDist = m;
        const dEl = $('#distEnd');
        if (dEl) dEl.textContent = m > 3 ? `~${m} m` : '';
      }
    }
    $('#o0').hidden = S.attack < 4.6 && !S.masked;
    $('#clock').textContent = `${Math.floor(S.clock / 60)}:${String(Math.floor(S.clock % 60)).padStart(2, '0')}`;
    const bpmEl = $('#bpm'), barEl = $('#bar');
    bpmEl.textContent = S.breath.rate; bpmEl.className = S.breath.rate >= 28 ? 'warn' : '';
    barEl.textContent = Math.round(S.o2); barEl.className = S.o2 < 20 ? 'crit' : S.o2 < 45 ? 'warn' : '';
}

/* ───────────── Loop ───────────── */
const clock = new THREE.Clock();
let shakeT = 0, gt = 0;
const R_ = { scale: 1.0, basePr: BASE_PR, pr: BASE_PR, sum: 0, n: 0, cool: 0, upStreak: 0 };
function applyRenderScale(sc) {
  const next = clamp(Math.round(sc * 10) / 10, 0.7, 1.0);
  if (next === R_.scale) return;
  R_.scale = next;
  R_.pr = +(R_.basePr * R_.scale).toFixed(3);
  renderer.setPixelRatio(R_.pr);
  pipe.setSize(innerWidth, innerHeight);
}
const PERF = { on: false, el: $('#perf'), ema: 16.7, max: 0, t: 0 };
function togglePerf() { PERF.on = !PERF.on; PERF.el.hidden = !PERF.on; PERF.t = 1; }
function updatePerf(raw) {
  if (!PERF.on) return;
  const ms = raw * 1000;
  PERF.ema = lerp(PERF.ema, ms, 0.12);
  PERF.max = Math.max(PERF.max, ms);
  PERF.t += raw;
  if (PERF.t < 0.2) return;
  PERF.t = 0;
  const fps = Math.round(1000 / Math.max(PERF.ema, 0.1));
  const fEl = $('#pfFps'); fEl.textContent = `${fps} FPS`; fEl.className = fps >= 55 ? 'ok' : fps >= 35 ? 'warn' : 'bad';
  $('#pfMs').textContent = `${PERF.ema.toFixed(1)} ms (max ${PERF.max.toFixed(0)})`;
  PERF.max = 0;
  const st = pipe.stats;
  const gEl = $('#pfGpu');
  if (gEl) {
    if (st.gpuMs != null) { gEl.textContent = `${st.gpuMs.toFixed(1)} ms`; gEl.className = st.gpuMs <= 12 ? 'ok' : st.gpuMs <= 18 ? 'warn' : 'bad'; }
    else { gEl.textContent = 'n/a'; gEl.className = ''; }
  }
  const dEl = $('#pfDev');
  if (dEl && !dEl._set) { dEl._set = true; dEl.textContent = st.gpuName; dEl.title = st.gpuName; }
  $('#pfCalls').textContent = `${st.totalCalls} (scéna ${st.sceneCalls})`;
  $('#pfTris').textContent = st.totalTris >= 1000 ? `${(st.totalTris / 1000).toFixed(1)}k` : `${st.totalTris}`;
  const scEl = $('#pfScale');
  if (scEl) { scEl.textContent = `${Math.round(R_.scale * 100)} %${isMobile ? ' (mob)' : ''}`; scEl.className = R_.scale >= 0.95 ? 'ok' : 'warn'; }
  $('#pfRes').textContent = `${Math.round(innerWidth * R_.pr)}×${Math.round(innerHeight * R_.pr)} (${R_.pr.toFixed(2)}×)`;
}
function setCam(pos, pitch, yaw, roll = 0) {
  const sh = S.shake * 0.02, dn = Math.max(0, -pitch);           // looking down, the head goes forward over the chest
  camera.position.copy(pos).add(_v.set(-Math.sin(yaw) * 0.07 * Math.sin(dn), Math.sin(shakeT * 47) * sh - 0.02 * dn, -Math.cos(yaw) * 0.07 * Math.sin(dn)));
  camera.rotation.set(pitch + Math.sin(shakeT * 39) * sh, yaw, roll + Math.sin(shakeT * 31) * sh * 0.6, 'YXZ'); camera.updateMatrixWorld();
}
function tick() {
  requestAnimationFrame(tick);
  if (S.hold || S.paused || S.helpOpen) return;
  const raw = clock.getDelta();
  step(Math.min(raw, 0.05));
  pipe.render(gt);
  updatePerf(raw);
  // dynamické rozlíšenie 0.7–1.0 podľa avg FPS s hysterézou (bez blikania)
  if (raw < 0.2 && S.phase !== 'title') {
    R_.cool = Math.max(0, R_.cool - raw);
    R_.sum += raw; R_.n++;
  }
  if (R_.sum >= 1.6 && R_.n >= 10) {
    const avgFps = R_.n / R_.sum;
    R_.sum = R_.n = 0;
    if (R_.cool <= 0) {
      if (avgFps < 50 && R_.scale > 0.7) {
        R_.upStreak = 0;
        applyRenderScale(R_.scale - 0.1);
        R_.cool = 2.0;
      } else if (avgFps > 58 && R_.scale < 1.0) {
        if (++R_.upStreak >= 2) { R_.upStreak = 0; applyRenderScale(R_.scale + 0.1); R_.cool = 3.0; }
      } else R_.upStreak = 0;
    }
  }
}
function step(dt) {
  gt += dt; S.t += dt; if (off) off.o2 = S.o2;
  waterN.offset.y -= dt * 0.16;
  waterN.offset.x = Math.sin(gt * 0.35) * 0.018;
  S.shake = Math.max(0, S.shake - dt * 1.8); shakeT += dt; S.cool -= dt; S.recoil = damp(S.recoil, 0, 11, dt);
  S.swayX = damp(S.swayX, 0, 9, dt); S.swayY = damp(S.swayY, 0, 9, dt);
  S.kickPitch = damp(S.kickPitch, 0, 14, dt); S.kickRoll = damp(S.kickRoll, 0, 13, dt);
  for (const l of later) l.t -= dt;
  for (let i = later.length - 1; i >= 0; i--) if (later[i].t <= 0) { const l = later.splice(i, 1)[0]; radio(l.who, l.text, l.ms); }
  pumpRadio();

  if (S.phase === 'title') {
    const a = gt * 0.04 + 0.6;
    camera.position.set(YARD_POS.x + Math.sin(a) * 5, SURF + 1.0, YARD_POS.z + Math.cos(a) * 5);
    camera.lookAt(YARD_POS.x - 0.9, SURF + 1.1, YARD_POS.z); camera.fov = 40; camera.updateProjectionMatrix();
    S.sling = 0; if (off) pose(off, dt, { yaw: YARD_YAW, pos: YARD_POS, mode: 'rifle', hood: 'chest' });
    fadeTo(damp(pipe.lens.fade.value, 0, 1.5, dt));
  } else if (S.phase === 'intro') {
    const T = 5.0;
    fadeTo(S.t < 0.6 ? 1 - S.t / 0.6 : clamp((S.t - T + 0.25) / 0.25, 0, 1));
    S.sling = span(S.t, 2.9, 4.3);
    if (S.t > 2.95 && !S.slungSnd) { S.slungSnd = true; sfx.rustle(); sfx.rung(); }
    pose(off, dt, { yaw: YARD_YAW, pos: YARD_POS, mode: 'rifle', sling: S.sling, hood: 'chest' });
    introCamera(S.t); updateBreath(dt);
    if (S.t > T) beginDescent();
  } else if (S.phase === 'descend') {
    const T = DOWN.T, c = DOWN.at(S.t), lift = updateBreath(dt);
    const back = smooth((S.t - T - 0.5) / 1.9), land = smooth((S.t - T) / 0.85);
    climbSounds(c, 'cn');
    if (!S.under && c.eye.y < SURF - 0.45) { setWorld(true); setUnderground(true); }
    if (S.t > T + 0.35 && !S.landed) { S.landed = true; sfx.step(true, true); sfx.step(true, false); }
    fadeTo(clamp(1 - S.t / 0.4, 0, 1), '#000000');
    // the irons first, a look down between the boots now and then, longer after the slip
    const look = -0.28 - 0.58 * Math.max(DOWN.glance(S.t), span(S.t, T - 1.8, T - 1.3) * (1 - span(S.t, T - 0.6, T))) - 0.5 * c.fall - 0.55 * (1 - span(S.t, 0.5, 2.3)) + 0.012 * Math.sin(S.t * 1.7);     // a look down between the boots at the pauses, the floor before landing
    const body = Math.PI * (1 - back);
    const eye = c.eye.clone().lerp(new THREE.Vector3(START_SHAFT.x, CFLOOR + 0.04 + EYE, START_SHAFT.z - 0.13 - 0.95 * back), land); eye.y += lift;
    S.eyeY = eye.y; S.pos.set(eye.x, 0, eye.z);
    S.yaw = body + 1e-4; S.pitch = lerp(clamp(look + S.lookY - 0.05 * c.jolt, -1.35, 1.2), 0, back);
    const vy = S.yaw + S.lookX * (1 - back);
    camera.fov = damp(camera.fov, 72, 3.5, dt); camera.updateProjectionMatrix();
    setCam(eye, S.pitch, vy, c.roll * (1 - back));
    viewQ.copy(camera.quaternion);
    S.sling = 1 - span(S.t, T + 1.2, T + 2.6);
    const q5 = (x) => { x = clamp(x, 0, 1); return x * x * x * (x * (6 * x - 15) + 10); };
    const armW = 1 - q5((S.t - T - 0.1) / 1.4), legW = 1 - q5((S.t - T - 0.05) / 1.35);          // hands let go first, the boots find the floor after
    pose(off, dt, legW > 0.0005 ? { yaw: S.yaw + Math.PI, eye, mode: 'climb', climb: c, climbW: armW, legW, hood: 'chest' } : { yaw: S.yaw + Math.PI, eye, mode: 'rifle', sling: S.sling, viewQ, speed: -0.5 * Math.sin(Math.PI * back), hood: 'chest' });
    if (S.t > T + 2.75) { S.eyeY = eye.y; S.pitch = S.pitch * 0.2; S.yaw = vy; beginPlay(); }
  } else if (S.phase === 'don') {
    S.clock += dt; donPlay(dt);
  } else if (S.phase === 'play' && S.cr.st) {
    S.clock += dt; crawlPlay(dt);
  } else if (S.phase === 'play') {
    S.clock += dt;
    const fwd = new THREE.Vector3(-Math.sin(S.yaw), 0, -Math.cos(S.yaw)), right = new THREE.Vector3(Math.cos(S.yaw), 0, -Math.sin(S.yaw)), wish = new THREE.Vector3();
    if (S.phase === 'play' && !S.fail) {
      const stick = window.__touch?.vec;
      if (stick) wish.addScaledVector(fwd, stick.y).addScaledVector(right, stick.x);
      else {
      if (keys.has('KeyW') || keys.has('ArrowUp')) wish.add(fwd);
      if (keys.has('KeyS') || keys.has('ArrowDown')) wish.sub(fwd);
      if (keys.has('KeyD') || keys.has('ArrowRight')) wish.add(right);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) wish.sub(right);
      }
    }
    const floor = floorAt(S.pos.x, S.pos.z), inWater = floor < WL, waterDepth = clamp((WL - floor) / 0.16, 0, 1);
    S.running = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && wish.lengthSq() > 0 && !S.holdE;
    const w0 = where(S.pos);
    S.crawlK = 0;
    const waterDrag = inWater ? lerp(0.86, S.running ? 0.62 : 0.72, waterDepth) : 1;
    const vmax = (S.running ? 3.1 : 1.55) * waterDrag * (S.working ? 0 : 1) * (1 - 0.5 * S.tox);
    if (wish.lengthSq()) wish.multiplyScalar(vmax / Math.max(1, wish.length()));
    S.vel.lerp(wish, 1 - Math.exp(-9 * dt));
    const prev = S.pos.clone();
    S.pos.addScaledVector(S.vel, dt); { const goX = S.pos.x, goZ = S.pos.z; constrain(S.pos); bump(S.vel, goX, goZ, S.pos, dt); }
    if (bud && bud.group.visible && (B.state === 'follow' || B.state === 'don') && !B.cr.st) {   // the buddy is solid: slide around him
      const R = 0.5, dx = S.pos.x - B.pos.x, dz = S.pos.z - B.pos.z, dd = Math.hypot(dx, dz);
if (dd < R) {
        const nx = dd > 1e-4 ? dx / dd : Math.sin(S.yaw), nz = dd > 1e-4 ? dz / dd : Math.cos(S.yaw), over = R - dd;
        // leaned on, he gives way: back and to the side you are not passing on; what is left of the overlap stops you
        const sd = Math.sign(fwd.x * nz - fwd.z * nx) || 1, go = Math.min(over, 1.3 * dt); B.yield = B.yield || new THREE.Vector3();
        B.yield.x += (-nx * 0.5 + sd * fwd.z * 0.85) * go * 1.6; B.yield.z += (-nz * 0.5 - sd * fwd.x * 0.85) * go * 1.6; B.yieldT = 1.2;
        S.pos.x += nx * over; S.pos.z += nz * over; constrain(S.pos); const vn = S.vel.x * nx + S.vel.z * nz; if (vn < 0) { S.vel.x -= vn * nx; S.vel.z -= vn * nz; }
      }
    }
    const moved = Math.hypot(S.pos.x - prev.x, S.pos.z - prev.z);
    S.speed = moved / Math.max(dt, 1e-4); S.fwdSpeed = S.speed * (S.vel.dot(fwd) < -0.2 ? -1 : 1); S.stepDist += moved;
    const stride = S.running ? 0.95 : 0.72;
    if (S.stepDist > stride) {
      S.stepDist -= stride;
      sfx.step(inWater, S.running, 1, null, waterDepth);
      if (inWater) {
        spawnRipple(S.pos.x + (Math.random() - 0.5) * 0.16, S.pos.z + (Math.random() - 0.5) * 0.16, S.running ? 1.55 : 1.05, 0.85);
        if (S.running && waterDepth > 0.45 && S.masked && Math.random() < 0.35) S.visorDrops = Math.min(0.65, S.visorDrops + 0.08);
      }
    }
    S.bob += moved / stride * Math.PI;
    S.eyeY = damp(S.eyeY, floor + EYE, 9, dt);
    const lift = updateBreath(dt), bobA = clamp(S.speed / 1.5, 0, 1.6);
    const eye = new THREE.Vector3(S.pos.x + Math.cos(S.bob) * 0.02 * bobA * Math.cos(S.yaw), S.eyeY + lift + Math.abs(Math.sin(S.bob)) * 0.035 * bobA, S.pos.z - Math.cos(S.bob) * 0.02 * bobA * Math.sin(S.yaw));
    if (S.fail?.kind === 'gas') eye.y -= 1.0 * smooth(S.fail.t / 1.5);
    let pitch = S.pitch + S.kickPitch, yaw = S.yaw, roll = Math.sin(S.bob) * 0.004 * bobA + S.kickRoll + S.tox * 0.06 * Math.sin(gt * 0.9) + (S.fail?.kind === 'gas' ? 0.5 * smooth(S.fail.t / 1.5) : 0);
    S.sling = S.sling < 0.004 ? 0 : S.sling - Math.min(S.sling, dt / 1.1);       // after the crawl the rifle comes round off the back
    pipe.lens.maskAmt.value = damp(pipe.lens.maskAmt.value, S.masked ? 1 : 0, 6, dt);
    setCam(eye, clamp(pitch, -1.35, 1.35), yaw, roll);
    const nose = new THREE.Vector3(eye.x - Math.sin(yaw) * 0.85, 0, eye.z - Math.cos(yaw) * 0.85);
    S.lowered = damp(S.lowered, S.working || S.running || !open(nose) && Math.abs(S.pitch) < 0.9 ? 1 : 0, 9, dt);
    _q.setFromEuler(new THREE.Euler(S.swayY * 0.9, S.swayX * 1.1, -S.swayX * 0.65, 'YXZ'));
    viewQ.slerp(camera.quaternion.clone().multiply(_q), 1 - Math.exp(-16 * dt));
    pose(off, dt, { yaw: S.yaw + Math.PI, eye, speed: S.fwdSpeed, pitch: S.pitch, mode: 'rifle', viewQ, sling: S.sling, recoil: S.recoil, lowered: S.lowered, bob: S.bob * Math.min(1, bobA), hood: S.masked ? 'on' : 'chest' });
    camera.fov = damp(camera.fov, S.running ? 76 : 72, 4, dt); camera.updateProjectionMatrix();
    if (S.phase === 'play' && !S.fail) {
      updateGates(dt); updateCrawl(dt, w0);
      const m = mouthAt(S.pos), into = m && wish.dot(segs[4].dir) * m > 0.3;       // pushing on against the heap where the hole is: down he goes
      S.mouthT = into ? (S.mouthT || 0) + dt : 0;
      if (m && !nearbyAction()) prompt('<kbd>W</kbd> — zaľahnúť a plaziť sa');
      if (S.mouthT > 0.25) { S.mouthT = 0; crawlBegin(S.cr, S.pos, S.yaw + Math.PI); S.look = { y: 0, p: S.pitch, y0: wrapA(S.yaw + Math.PI - S.cr.yaw), idle: 0 }; S.vel.set(0, 0, 0); S.speed = S.fwdSpeed = 0; S.running = false; prompt(''); sfx.rustle(); sfx.breathOut?.(0.8, 0.8); }
    }
    playTail(dt);
  } else if (S.phase === 'climb') {
    // the same climb, run backwards and a little faster
    const t0 = 0.8, tt = UPW.T - Math.max(0, S.t - t0) * 1.35, c = UPW.at(tt), f = endShaft.face, k = smooth(S.t / t0), lift = updateBreath(dt);
    climbSounds(c, 'un');
    const eye = S.climbFrom.clone().lerp(c.eye, k); eye.y += lift;
    const wantYaw = Math.atan2(-f.x, -f.z), dy = Math.atan2(Math.sin(wantYaw - S.climbYaw), Math.cos(wantYaw - S.climbYaw));
    S.yaw = S.climbYaw + dy * k; S.pitch = clamp(lerp(S.climbPitch, 0.02 + 0.45 * span(S.t, 4.5, 7), k) + S.lookY, -1.2, 1.35);
    setCam(eye, S.pitch, S.yaw + S.lookX, c.roll); viewQ.copy(camera.quaternion); S.sling = k;
    camera.fov = damp(camera.fov, 72, 4, dt); camera.updateProjectionMatrix();
    pose(off, dt, k < 0.6 ? { yaw: S.yaw + Math.PI, eye, mode: 'rifle', sling: S.sling, viewQ, hood: 'on' } : { yaw: S.yaw + Math.PI, eye, pitch: S.pitch, mode: 'climb', climb: c, hood: 'on' });
    const last = UPW.T / 1.35 + t0 - 1.6;
    pipe.lens.flash.value = smooth((S.t - last + 1.2) / 1.6) * 3; fadeTo(clamp((S.t - last) / 1.1, 0, 1), '#eef2f5');
    if (S.t > last + 1.3) showEnd();
  } else if (S.phase === 'end') fadeTo(damp(pipe.lens.fade.value, 0.9, 1, dt));
  if (S.phase !== 'title' && S.phase !== 'intro' && S.phase !== 'end') updateAttack(dt);
  updateBuddy(dt); updateFx(dt); updateLights(gt, dt);
}

/* ───────────── Input ───────────── */
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space' && S.phase === 'intro') { e.preventDefault(); S.t = Math.max(S.t, 4.75); }
  if (e.code === 'KeyE') S.holdE = true;
  if (e.code === 'KeyF' && S.phase !== 'title') {
    torchOn = !torchOn;
    if (ac) sfx.torchSwitch(torchOn);
    const ls = $('#lampSt'); if (ls) { ls.textContent = torchOn ? 'ZAP' : 'VYP'; ls.classList.toggle('off', !torchOn); }
  }
  if (e.code === 'KeyM') {
    const isMuted = toggleMute();
    showCheckpointToast(isMuted ? 'Zvuk vypnutý (M)' : 'Zvuk zapnutý (M)');
  }
  if (e.code === 'KeyH' && S.phase !== 'title' && S.phase !== 'end' && !S.paused) {
    const offHud = document.body.classList.toggle('nohud');
    showCheckpointToast(offHud ? 'HUD skrytý · H pre obnovenie' : 'HUD obnovený');
  }
  if (e.code === 'F1') { e.preventDefault(); toggleHelp(); }
  if (e.code === 'F3') { e.preventDefault(); togglePerf(); }
  if (e.code === 'Escape') {
    const h = $('#help');
    if (h && !h.hidden) { e.preventDefault(); toggleHelp(false); return; }
    if (S.phase !== 'title' && S.phase !== 'end') { e.preventDefault(); setPaused(!S.paused); }
  }
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'KeyE') S.holdE = false; });
addEventListener('blur', () => { keys.clear(); S.holdE = false; if (S.phase !== 'title' && S.phase !== 'end') pauseAudio(true); });
addEventListener('focus', () => { if (!S.paused && !S.helpOpen && S.phase !== 'title' && S.phase !== 'end') { clock.getDelta(); pauseAudio(false); } });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { keys.clear(); S.holdE = false; if (S.phase !== 'title' && S.phase !== 'end') pauseAudio(true); }
  else if (!S.paused && !S.helpOpen && S.phase !== 'title' && S.phase !== 'end') { clock.getDelta(); pauseAudio(false); }
});
canvas.addEventListener('mousedown', (e) => { if (e.button) return; if (!locked) { if (S.phase !== 'title' && S.phase !== 'end') lock(); } else shoot(); });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; });
// zdieľané nastavenia s hlavnou hrou (localStorage['vzbura.settings'])
const ugSet = { sens: 1, volume: 0.8, bigSubs: false };
function syncSubsBtn() {
  document.body.classList.toggle('bigsubs', !!ugSet.bigSubs);
  const b = $('#pSubs'); if (b) { b.textContent = ugSet.bigSubs ? 'Väčšie' : 'Bežné'; b.classList.toggle('on', !!ugSet.bigSubs); }
}
function loadUgSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem('vzbura.settings') || '{}') || {};
    ugSet.sens = clamp(Number(raw.sens) || 1, 0.3, 2.5);
    ugSet.volume = clamp(Number.isFinite(+raw.volume) ? +raw.volume : 0.8, 0, 1);
    ugSet.bigSubs = !!raw.bigSubs;
  } catch { /* ignore */ }
  setMasterVolume(ugSet.volume);
  syncSubsBtn();
  const sEl = $('#pSens'), vEl = $('#pVol');
  if (sEl) { sEl.value = ugSet.sens; $('#pSensOut').textContent = `${ugSet.sens.toFixed(2).replace(/\.00$/, '.0')}×`; }
  if (vEl) { vEl.value = ugSet.volume; $('#pVolOut').textContent = `${Math.round(ugSet.volume * 100)} %`; }
}
function saveUgSettings() {
  try {
    const cur = JSON.parse(localStorage.getItem('vzbura.settings') || '{}') || {};
    cur.sens = ugSet.sens; cur.volume = ugSet.volume; cur.bigSubs = !!ugSet.bigSubs;
    localStorage.setItem('vzbura.settings', JSON.stringify(cur));
  } catch { /* ignore */ }
}
loadUgSettings();
$('#pSens')?.addEventListener('input', (e) => {
  ugSet.sens = clamp(Number(e.target.value) || 1, 0.3, 2.5);
  $('#pSensOut').textContent = `${ugSet.sens.toFixed(2).replace(/\.00$/, '.0')}×`;
  saveUgSettings();
});
$('#pVol')?.addEventListener('input', (e) => {
  ugSet.volume = clamp(Number(e.target.value), 0, 1);
  $('#pVolOut').textContent = `${Math.round(ugSet.volume * 100)} %`;
  setMasterVolume(ugSet.volume);
  saveUgSettings();
});
$('#pSubs')?.addEventListener('click', () => {
  ugSet.bigSubs = !ugSet.bigSubs;
  syncSubsBtn();
  saveUgSettings();
});

function lookBy(mx, my) {
  const s = ugSet.sens, e = { movementX: mx * s, movementY: my * s };
  if (S.phase === 'play' && S.cr.st && S.look) { const L = S.look; L.idle = 0; L.y = clamp(L.y - e.movementX * 0.0016 * (1 - 0.6 * smooth((Math.abs(L.y) - 0.7) / 0.5) * (Math.sign(-e.movementX) === Math.sign(L.y) ? 1 : 0)), -2.2, 2.2); L.p = clamp(L.p - e.movementY * 0.0016, -1.3, 1.3); }
  else if (S.phase === 'play' && !S.fail) {
    S.yaw -= e.movementX * 0.0022; S.pitch = clamp(S.pitch - e.movementY * 0.0022, -1.35, 1.35);
    S.swayX = clamp(S.swayX + e.movementX * 0.00055, -0.065, 0.065);
    S.swayY = clamp(S.swayY + e.movementY * 0.00045, -0.05, 0.05);
  }
  else if (S.phase === 'descend' || S.phase === 'climb' || S.phase === 'don') { S.lookX = clamp(S.lookX - e.movementX * 0.0016, -1, 1); S.lookY = clamp(S.lookY - e.movementY * 0.0016, -0.7, 0.9); }
}
addEventListener('mousemove', (e) => { if (locked) lookBy(e.movementX, e.movementY); });
window.__touch = { kind: 'ug', live: () => S.phase !== 'title' && S.phase !== 'end', look: (x, y) => lookBy(x / ugSet.sens, y / ugSet.sens), fire: (d) => { if (d) shoot(); }, pause: () => setPaused(true) };
import('./touch.js');
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); pipe.setSize(innerWidth, innerHeight); moteMat.uniforms.scale.value = innerHeight; });
function toggleHelp(force) {
  const h = $('#help'); if (!h) return;
  const open = force !== undefined ? force : h.hidden;
  if (open === S.helpOpen) return;
  S.helpOpen = open;
  h.hidden = !open;
  if (open) {
    keys.clear(); S.holdE = false;
    if (document.pointerLockElement) document.exitPointerLock?.();
    if (S.phase !== 'title' && S.phase !== 'end') pauseAudio(true);
  } else {
    clock.getDelta();
    if (!S.paused && S.phase !== 'title' && S.phase !== 'end') {
      pauseAudio(false);
      if (!document.body.classList.contains('touch')) lock();
    }
  }
}
$('#go').addEventListener('click', start);
$('#again').addEventListener('click', () => location.reload());
$('#pResume')?.addEventListener('click', () => setPaused(false));
$('#pCheckpoint')?.addEventListener('click', () => { setPaused(false); restoreCheckpoint(); });
$('#pHelp')?.addEventListener('click', () => toggleHelp(true));
$('#pEpilogue')?.addEventListener('click', openEpilogue);
$('#helpClose')?.addEventListener('click', () => toggleHelp(false));
$('#help')?.addEventListener('click', (e) => { if (e.target === $('#help')) toggleHelp(false); });
$('#pRestart')?.addEventListener('click', () => location.reload());
$('#epBtn')?.addEventListener('click', openEpilogue);
$('#epIntroBtn')?.addEventListener('click', openEpilogue);
$('#skip')?.addEventListener('click', () => { if (S.phase === 'intro') S.t = Math.max(S.t, 4.75); });
const mainBase = './';
function fadeNavigate(href) {
  const c = $('#fadeCurtain');
  if (c) { c.classList.remove('off'); setTimeout(() => { location.href = href; }, 320); }
  else location.href = href;
}
document.querySelectorAll('[data-main-link]').forEach((a) => {
  const href = mainBase + (a.dataset.query || '');
  a.setAttribute('href', href);
  a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    fadeNavigate(href);
  });
});
if (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) { const sk = $('#skip'); if (sk) sk.textContent = 'Ťukni — preskočiť'; }
function ready() {
  const b = $('#go'); b.disabled = false; b.textContent = 'Zostúpiť do kanála';
  requestAnimationFrame(() => $('#fadeCurtain')?.classList.add('off'));
}

setWorld(false);
// for tests: jump around, advance the game without frames, hold it still for a picture
let studioL = null;
window.__ug = {
  S, B, GATES, segs, sect, CRAWL, PATH, NODES, END_SHAFT, DOWN, UPW, LADDER, hoses, get bud() { return bud; }, constrain, floorAt, camera, pipe, lamps, keys, shoot, renderer, scene, res: R_, get off() { return off; },
  vis() { return ['Right', 'Left'].map((k) => { const p = off.hands[k].palmWorld().project(camera); return [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(3)]; }); },
  tp(seg, along, x = 0, turn = 0) { S.pos.copy(segPoint(segs[seg], along, x)); S.yaw = Math.atan2(-segs[seg].dir.x, -segs[seg].dir.z) + turn; S.pitch = 0; },
  sim(sec, draw = true, hz = 30) { S.hold = true; for (let k = 0; k < Math.max(1, Math.round(sec * hz)); k++) step(1 / hz); if (draw) pipe.render(gt); },
  shot(sec) { this.sim(sec); for (const q of ['#radio', '.hud', '#prompt']) $(q).style.visibility = 'hidden'; return renderer.domElement.toDataURL('image/jpeg', 0.6).length; },
  play() { if (S.phase === 'title') start(); later.length = 0; vq.length = 0; beginDescent(); S.t = DOWN.T + 3; this.sim(0.1); },
  don() { beginDon(); }, go() { S.hold = false; clock.getDelta(); },
  // the descent from t, held; and a free camera for looking at the climber from outside
  descend(t = 0) { later.length = 0; vq.length = 0; S.landed = false; S.slipped = false; delete S.cn; S.hold = true; beginDescent(); S.t = t; },
  ascend(t = 0) { later.length = 0; vq.length = 0; S.hold = true; S.phase = 'climb'; S.t = t; S.lookX = S.lookY = 0; S.climbFrom = camera.position.clone(); S.climbYaw = S.yaw; S.climbPitch = S.pitch; delete S.un; setFirstPerson(off, true); },
  studio() { studioL = new THREE.PointLight('#fff2e0', 8, 14, 1.4); scene.add(studioL); },
  look(pos, target, fov = 50) { if (studioL) studioL.position.set(pos[0], pos[1] + 0.2, pos[2]); camera.position.set(...pos); camera.lookAt(...target); camera.fov = fov; camera.updateProjectionMatrix(); pipe.render(gt); },
};
const r2_ = (v) => Math.round(v * 100) / 100;
installImprove({ level: 'kanal', canvas: renderer.domElement, renderer, scene, camera, redraw: () => pipe.render(gt), isActive: () => S.phase !== 'title',
  getPose: () => ({ pos: [S.pos.x, S.pos.y, S.pos.z].map(r2_), yaw: r2_(S.yaw), pitch: r2_(S.pitch) }),
  setPose: (p) => { S.pos.set(...p.pos); S.yaw = p.yaw; S.pitch = p.pitch; },
  meta: () => ({ level: { phase: S.phase, pos: [S.pos.x, S.pos.y, S.pos.z].map(r2_), yaw: r2_(S.yaw), masked: S.masked, o2: Math.round(S.o2), gatesDone: S.gatesDone } }) });
tick();
