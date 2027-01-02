// Leopoldovská vzbura — the policemen's busts (models/busts/<name>.glb, tools/a2f/bust_retarget.py) talking with the
// NVIDIA Audio2Face-3D lipsync of models/lipsync/<line id>.json (tools/a2f/a2f_run.py). Shared by the game's two policemen
// (src/squad_faces.js) and the admin's Lipsync tab (lipsync.html).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { strandHair } from './hair_strands.js';
import { evenSkin, softSkin, smoothHair, hairline, buildHair, warpHead, irisColor, nostrils, smoothSkin, weldNormals, earCarve, blush, earShade } from './bust_look.js';
const sm01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
import { buildSuit } from './bust_suit.js';
import { buildGlasses } from './bust_glasses.js';

const loader = new GLTFLoader();
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const D2R = Math.PI / 180;
// busts that wear glasses (src/bust_glasses.js): sizes relative to the pupils, from the photos
const GLASSES = { cic: { w: 0.058, h: 0.05, inner: 0.011, top: 0.012, dy: -0.002, z0: 0.039, bend: 3.4, metal: '#7d5c3c', wire: 0.0011, slant: 0.018 }, carnogursky: { w: 0.064, h: 0.044, inner: 0.0105, top: 0.0115, dy: -0.002, z0: 0.038, bend: 3.6 } };
const SUITS = { cic: { collarDrop: 0.003, tie: '#3a3530' }, langos: { collarDrop: 0.004, tie: '#24262e' }, carnogursky: { collarDrop: -0.002, tie: '#1c2232' }, havel: { collarDrop: 0.012 }, hoffman: { collarDrop: 0.004, tie: '#3b2a2a' }, lobodas: { collarDrop: 0.004, tie: '#3b2a2a' }, polgari: { collarDrop: 0.004, work: '#24272b', shirt: '#565b61' }, meciar: { collarDrop: 0.003 } };
// nostrils carved into a nose that has none (src/bust_look.js nostrils); the old painted ones off for these
const NOSTRILS = { meciar: { w0: 0.0046, w1: 0.0022, len: 0.34, x0: 0.0102, depth: 0.0055 } };
const EARS = { cic: { blur: 6, cy: 0.009, ry: 0.014, back: 0.007 }, langos: { blur: 6, cy: 0.009, ry: 0.014, back: 0.007 }, carnogursky: { blur: 6, cy: 0.009, ry: 0.014, back: 0.007 }, havel: { blur: 6, cy: 0.009, ry: 0.014, back: 0.007 }, hoffman: { blur: 6, cy: 0.009, ry: 0.014, back: 0.007 }, lobodas: { blur: 6, cy: 0.009, ry: 0.014, back: 0.007 }, polgari: { blur: 6, cy: 0.009, ry: 0.014, back: 0.007 }, meciar: { blur: 6, cy: 0.009, ry: 0.014, back: 0.007 } };   // the ear's bowl pressed into the scan's shallow ear (src/bust_look.js earCarve)
const IRIS = { cic: [0.06, 0.05, 0.04], langos: [0.05, 0.058, 0.058], carnogursky: [0.05, 0.032, 0.018], havel: [0.1, 0.125, 0.135], hoffman: [0.075, 0.085, 0.085], lobodas: [0.09, 0.11, 0.125], polgari: [0.05, 0.036, 0.022], meciar: [0.055, 0.062, 0.05] };   // grey-green, as in the colour photos (linear; lighter read as a doll's)
const IRIS_LID = { cic: [0.2, 0.11, 0.085], langos: [0.2, 0.11, 0.085], carnogursky: [0.2, 0.11, 0.085], havel: [0.2, 0.11, 0.085], hoffman: [0.2, 0.11, 0.085], lobodas: [0.2, 0.11, 0.085], polgari: [0.2, 0.11, 0.085], meciar: [0.2, 0.11, 0.085] };   // the eyeball's tone when the lids close over it (the corners' gap reads as lid skin, not a hole)
const BLUSH = { meciar: { under: 0.5, tone: [0.5, 0.46, 0.45] } };   // ruddy nose and cheeks (src/bust_look.js blush); tone halved: the other half is SKIN_EMIT
const LASHES = { cic: { lower: 0.6 }, langos: { lower: 0.6 }, carnogursky: { lower: 0.6 }, havel: { lower: 0.6 }, hoffman: { lower: 0.6 }, lobodas: { lower: 0.6 }, polgari: { lower: 0.6 }, meciar: { lower: 0.7 } };   // the lower lashes cut to that share of their length (they lay on the skin like long scratches)
const TEETH = { cic: [0.78, 0.7, 0.56], langos: [0.8, 0.72, 0.58], carnogursky: [0.8, 0.72, 0.58], havel: [0.8, 0.72, 0.58], hoffman: [0.8, 0.72, 0.58], lobodas: [0.8, 0.72, 0.58], polgari: [0.8, 0.72, 0.58], meciar: [0.8, 0.72, 0.58] };   // a man of ~48 in 1990: ivory, not the scan's bright white
const BROWS = { cic: 'hide', langos: 'hide', carnogursky: 'hide', havel: 'hide', hoffman: 'hide', lobodas: 'hide', polgari: 'hide', meciar: 'hide' };   // the brow cards' tint, or 'hide': Mečiar's brows are the photo's, in the skin (the scan's cards read as someone else's)
const LEARNT = new Set(['meciar']);   // busts with a models/busts/<name>.look.json
// likeness warps (src/bust_look.js warpHead), tuned side by side with the photos
const WARPS = { meciar: { noseDown: 0.005, lipLen: 0.15, chinLen: 0.05, chinWide: 0.05 } };   // his face is fitted to 90s photos (.a2f/flame); the nose's tip 5 mm down (the photos: long, the nostrils hidden from the front), the upper lip and the chin a little longer, the chin a little wider
// busts whose hair is a shell built in three.js: the hairline as [azimuth° (0 forehead, 90 over the ear, 180 nape), height m]
const HAIRS = {
  havel: { table: [[0, 0.067], [14, 0.069], [26, 0.073], [36, 0.069], [44, 0.055], [52, 0.034], [60, 0.026], [67, 0.022], [73, 0.02], [84, 0.02], [96, 0.016], [106, -0.004], [116, -0.03], [130, -0.052], [150, -0.064], [180, -0.07]],
    color: '#43382d', grey: 0, side: 0.005, top: 0.011, quiff: 0, taperRel: 0.4, frontRise: 0.3, smooth: 90, earR: [0.028, 0.018], earF: 0.12 },
  meciar: { table: [[0, 0.051], [12, 0.0515], [22, 0.054], [32, 0.06], [42, 0.0593], [50, 0.0537], [58, 0.03], [68, 0.008], [76, -0.012], [84, -0.03], [96, -0.03], [106, -0.03], [116, -0.036], [130, -0.046], [150, -0.056], [180, -0.062]],
    color: '#241a13', grey: 0.45, side: 0.016, top: 0.012, quiff: 0.004, quiffW: 0.1, taperRel: 0.75, frontRise: 0.3, smooth: 90, earR: [0.028, 0.018], earF: 0.12 },
};   // busts whose suit is built in three.js (src/bust_look.js) instead of the baked clothes

// busts with hair of strands (src/hair_strands.js): lengths and volumes in m; part: where the parting is (+x = his left)
const STRANDS = { cic: { line: [[0, 0.078], [14, 0.078], [26, 0.076], [36, 0.068], [44, 0.054], [52, 0.036], [60, 0.02], [67, 0.004], [73, -0.018], [84, -0.024], [96, -0.028], [106, -0.03], [116, -0.04], [130, -0.052], [150, -0.064], [180, -0.07]],
  fringe: 0, seed: 21, cut: [-0.016, 0.004, -0.062], count: 16000, locks: 300, part: 0, roll: 0, lenL: 0.07, lenR: 0.07, lenS: 0.03, lenB: 0.045, volT: 0.014, volS: 0.009, volB: 0.014, wave: 0.12, curl: 0.002, width: 0.001,
  top: '#4a4540', tip: '#7c766e', low: '#2c2824', back: 1,
  brow: { n: 650, len: 0.007, w: 0.00016, lift: 0.0012, dy: 0.005, arch: 0.001, drop: 0, h: 0.0045, c0: '#3c3631', c1: '#7c746b' },
  burn: { y: -0.02, n: 2400, len: 0.006, w: 0.00015, lift: 0.0009, c0: '#4a4540', c1: '#8a837b' } },
  langos: { line: [[0, 0.078], [14, 0.078], [26, 0.077], [36, 0.074], [44, 0.066], [52, 0.056], [60, 0.038], [67, 0.012], [73, -0.012], [84, -0.022], [96, -0.026], [106, -0.03], [116, -0.04], [130, -0.052], [150, -0.064], [180, -0.07]],
  fringe: -0.012, lineJit: 0.007, stray: 0.6, ease: 6, seed: 31, cut: [-0.012, 0.004, -0.2], count: 22000, locks: 380, part: -0.022, roll: 0, lenL: 0.17, lenR: 0.17, lenS: 0.15, lenB: 0.17, volT: 0.012, volS: 0.008, volB: 0.014, wave: 0.18, curl: 0.002, width: 0.0011,
  top: '#3e3127', tip: '#6e5a48', low: '#2c221b',
  moust: { n: 2600, len: 0.0075, w: 0.00013, lift: 0.0011, c0: '#30261e', c1: '#6a5644' },
  burn: { y: -0.03, n: 2600, len: 0.008, w: 0.00017, lift: 0.001, c0: '#33271d', c1: '#6a5440' },
  jawBeard: { n: 15000, stubble: 10000, w0: 0.0002, band: 0.046, chin: 0.04, under: 0.014, up: 0, soul: 0.35, link: 0.6, len: 0.0075, lift: 0.0011, c0: '#3a2c20', c1: '#86664a' },
  brow: { n: 620, len: 0.0062, w: 0.00016, lift: 0.0006, dy: -0.0008, arch: 0.0015, drop: 0.002, h: 0.0031, c0: '#33271d', c1: '#5c4937' } },
  carnogursky: { line: [[0, 0.2], [54, 0.2], [62, 0.06], [70, 0.006], [76, -0.016], [86, -0.024], [96, -0.026], [106, -0.03], [116, -0.04], [130, -0.052], [150, -0.064], [180, -0.07]],
  fade: [60, 78], bald: { y: 0.045, x: 0.04, soft: 0.018, xz: 0.12, z: -0.16, thin: 0 }, noTop: true, stray: 0.3,
  fringe: 0, seed: 5, cut: [-0.018, 0.009, -0.045], count: 17000, locks: 320, part: 0.06, roll: 0, lenL: 0.035, lenR: 0.035, lenS: 0.018, lenB: 0.016, volT: 0.004, volS: 0.0045, volB: 0.005, wave: 0.05, curl: 0.001, width: 0.0009,
  top: '#2e2520', tip: '#4c4038', low: '#211b17',
  brow: { n: 480, len: 0.006, w: 0.00015, lift: 0.0009, dy: 0.0028, arch: 0.0008, drop: 0, h: 0.0036, c0: '#2b221c', c1: '#55463a' },
  burn: { y: -0.022, n: 2600, len: 0.007, w: 0.00015, lift: 0.0009, c0: '#2a221d', c1: '#4f4237' } },
  hoffman: { line: [[0, 0.06], [14, 0.061], [26, 0.066], [36, 0.066], [44, 0.052], [52, 0.032], [60, 0.01], [67, -0.008], [73, -0.018], [84, -0.022], [96, -0.026], [106, -0.03], [116, -0.04], [130, -0.052], [150, -0.064], [180, -0.07]],
    fringe: 0, seed: 11, cut: [-0.022, 0.004, -0.06], count: 90000, locks: 260, part: 0.02, roll: 0, lenL: 0.07, lenR: 0.07, lenS: 0.04, lenB: 0.045, volT: 0.012, volS: 0.006, volB: 0.01, wave: 0.2, curl: 0, width: 0.0002, top: '#2a211b', tip: '#574638', low: '#1f1814' },
  lobodas: { line: [[0, 0.06], [14, 0.061], [26, 0.066], [36, 0.066], [44, 0.052], [52, 0.032], [60, 0.01], [67, -0.008], [73, -0.018], [84, -0.022], [96, -0.026], [106, -0.03], [116, -0.04], [130, -0.052], [150, -0.064], [180, -0.07]],
    fringe: 0, seed: 11, cut: [-0.022, 0.004, -0.06], count: 90000, locks: 260, part: 0.02, roll: 0, lenL: 0.07, lenR: 0.07, lenS: 0.04, lenB: 0.045, volT: 0.012, volS: 0.006, volB: 0.01, wave: 0.2, curl: 0, width: 0.0002, top: '#2a211b', tip: '#574638', low: '#1f1814' },
  polgari: { line: [[0, 0.07], [14, 0.072], [26, 0.077], [36, 0.076], [44, 0.06], [52, 0.036], [60, 0.012], [67, -0.008], [73, -0.018], [84, -0.022], [96, -0.026], [106, -0.03], [116, -0.04], [130, -0.052], [150, -0.064], [180, -0.07]],
    fringe: 0, seed: 17, cut: [-0.02, 0.004, -0.055], count: 90000, locks: 240, part: 0.02, roll: 0, lenL: 0.05, lenR: 0.05, lenS: 0.035, lenB: 0.04, volT: 0.007, volS: 0.007, volB: 0.01, wave: 0.2, curl: 0, width: 0.0002, top: '#1d1814', tip: '#453b33', low: '#15110e' },
  meciar: { line: [[0, 0.051], [12, 0.0515], [22, 0.054], [32, 0.06], [42, 0.0593], [50, 0.0537], [58, 0.03], [68, 0.008], [76, -0.012], [84, -0.03], [96, -0.03], [106, -0.03], [116, -0.036], [130, -0.046], [150, -0.056], [180, -0.062]],
  fringe: 0, seed: 31, cut: [-0.02, 0.006, -0.06], count: 18000, locks: 300, part: 0.03, roll: 0, lenL: 0.034, lenR: 0.03, lenS: 0.016, lenB: 0.024, volT: 0.004, volS: 0.004, volB: 0.005, wave: 0.05, curl: 0.001, width: 0.0009, back: 1,
  top: '#2a211b', tip: '#55493f', low: '#1c1612' },
  havel: { line: [[0, 0.067], [14, 0.069], [26, 0.073], [36, 0.069], [44, 0.055], [52, 0.034], [60, 0.018], [67, 0.0], [73, -0.022], [84, -0.026], [96, -0.03], [106, -0.03], [116, -0.04], [130, -0.052], [150, -0.064], [180, -0.07]],
  fringe: 0.011, seed: 11, cut: [-0.016, 0.004, -0.062], count: 15000, locks: 300, part: 0.028, roll: 1, lenL: 0.08, lenR: 0.072, lenS: 0.027, lenB: 0.058, volT: 0.023, volS: 0.017, volB: 0.027, wave: 0.55, curl: 0.006, width: 0.0011,
  top: '#685646', tip: '#957f67', low: '#3d3128',
  moust: { n: 2300, len: 0.0062, w: 0.00012, lift: 0.0011, c0: '#96765c', c1: '#d2b492' },
  brow: { n: 700, len: 0.007, w: 0.00016, lift: 0.0012, dy: 0.0055, arch: 0.001, drop: -0.0005, h: 0.0045, c0: '#7d5e43', c1: '#b8956f' },
  burn: { y: -0.028, n: 3600, len: 0.009, w: 0.00016, lift: 0.001, c0: '#4a3a2d', c1: '#86705a' },
  mole: [0.0425, -0.0838, 0.0024, '#b97f68'] } };

/** Load a bust. base: URL of the site root (ends with /). → { name, root, morphs, parts, info, S, Si, mouth, eyes, idle } */
export async function loadBust(base, name, { bust = '' , glb = '', json = '', raw = false } = {}) {
  // glb / json: another build of the bust (the bust pipeline's intermediate stages); raw: none of the runtime look below
  const q = bust ? '?v=' + bust : '';
  const [g, info, look] = await Promise.all([
    loader.loadAsync(glb ? glb + q : base + `models/busts/${name}.glb${q}`),
    fetch(json ? json + q : base + `models/busts/${name}.json${q}`).then((r) => r.json()),
    // the look learnt by the bust optimizer (tools/bust_optimize.py): runtime values over the tables below
    raw || !LEARNT.has(name) ? null : fetch(base + `models/busts/${name}.look.json${q}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  const root = new THREE.Group(); root.add(g.scene);
  const morphs = [], parts = {};
  g.scene.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false; if (o.morphTargetDictionary) morphs.push(o);
      const m = o.material; if (m) { m.envMapIntensity = 0.9; if (m.transparent || m.alphaTest) m.depthWrite = !m.transparent; }
      // the hair shell's soft edge: hashed alpha (writes depth, no sorting against the skin under it)
      if (m && (o.name === 'HairShell' || o.name === 'HairCards')) smoothHair(o);
    }
    if (['Teeth_Lower', 'Tongue', 'Eye_L', 'Eye_R'].includes(o.name)) parts[o.name] = o;
  });
  // info.look (in the bust's json): what the bust pipeline set for this bust alone: glasses, hair (the shell), tint, emit, lit
  // gen 2 (.a2f/ict): a head fitted to all the photos at once, on a clean scan topology: none of the old scans' repairs below
  const G = info.gen === 2 ? '' : raw ? '' : name;
  const K = raw ? '' : name;   // (raw: no table has an entry for '')
  const tweak = { ...(look?.tweak || {}), ...(info.look || {}), ...(globalThis.__bustTweak?.[name] || {}) };   // the admin page tries values without a rebuild
  if (WARPS[G] || tweak.warp) warpHead(root, info, { ...WARPS[G], ...tweak.warp });
  if (info.gen === 2) root.traverse((o) => { for (const m of [o.material].flat()) if (m?.name === 'Lashes') { m.alphaToCoverage = true; m.opacity = 0.5; m.roughness = 1; m.envMapIntensity = 0; m.needsUpdate = true; } });   // (no shine: against the light they stood white over the iris) lashes under a pixel wide broke into dots: twice as wide, half as dense
  if (IRIS[K]) irisColor(root, tweak.iris ?? IRIS[K], { sclera: tweak.sclera ?? 0.75, lidSign: tweak.lidSign ?? '-', r1: tweak.irisR ?? 0.205, r0: tweak.pupilR ?? 0.085, real: tweak.eyeReal ?? 0, soft: tweak.irisSoft ?? 0, lidShade: tweak.lidShade ?? 0.35, glint: tweak.glint ?? 1, oko: tweak.oko ?? null });
  // the wet edge between lid and eyeball: nothing but its shine is added to what lies under it
  if (info.gen === 2) root.traverse((o) => { if (!o.isMesh || o.material?.name !== 'Slza') return; const m = o.material, w = tweak.slza ?? 1; o.castShadow = o.receiveShadow = false; o.renderOrder = 1; o.visible = w > 0;
    m.color.setRGB(0, 0, 0); m.roughness = 0.12; m.envMapIntensity = 0.6; m.transparent = true; m.opacity = 0.38 * w; m.depthWrite = false; m.blending = THREE.AdditiveBlending; m.needsUpdate = true; });
  if (LASHES[G]) root.traverse((o) => { if (!o.isMesh || o.name !== 'Lashes') return;
    const P = o.geometry.attributes.position, k = tweak.lashes ?? LASHES[G].lower, L0 = info.landmarks;
    for (const [c, lo] of [[L0.eye_center_l, L0.lower_lid_mid_l], [L0.eye_center_r, L0.lower_lid_mid_r]]) {
      const idx = []; let rmin = 1;
      for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        if (Math.sign(x) !== Math.sign(c[0]) || y > lo[1] + 0.0015) continue;
        const r = Math.hypot(x - c[0], y - c[1], z - c[2]); idx.push([i, r]); rmin = Math.min(rmin, r); }
      for (const [i, r] of idx) { const f = (rmin + (r - rmin) * k) / r;
        P.setXYZ(i, c[0] + (P.getX(i) - c[0]) * f, c[1] + (P.getY(i) - c[1]) * f, c[2] + (P.getZ(i) - c[2]) * f); }
    }
    P.needsUpdate = true; o.geometry.computeBoundingSphere(); });
  if (BROWS[K]) root.traverse((o) => { if (o.isMesh && o.name === 'Brows') { const b = tweak.brows || BROWS[K]; if (b === 'hide') o.visible = false; else o.material.color.setRGB(...b); } });
  if (TEETH[K]) root.traverse((o) => { if (o.isMesh && /^Teeth_/.test(o.name)) o.material.color.setRGB(...(tweak.teeth || TEETH[K])); });
  mouthShade(g.scene, info.landmarks, root, tweak.nostrils ?? (NOSTRILS[G] ? 0 : 1), tweak.lowTeeth ?? 0.72);
  if (MOUTH_IN[K] && tweak.mouthIn !== false) root.traverse((o) => { if (o.isMesh && o.name === 'Skin') mouthInside(o, info.landmarks, info.gen === 2); });
  const sk = morphs.find((o) => o.name === 'Skin'), H = HAIRS[G] && { ...HAIRS[G], ...tweak.hair }, L = info.landmarks;
  // the shell under the strands follows their hairline when the photos moved it (else a dark cap stays where the hair no longer is)
  const shellTable = (line) => (line ? HAIRS[G].table.map(([a, h], i) => [a, +(h + line[i][1] - STRANDS[K].line[i][1]).toFixed(5)]) : HAIRS[G].table);
  if (H && STRANDS[K]) H.table = shellTable(tweak.strands?.line || info.strands?.line);
  // closed, the scan's lids leave the eyeball's outer corner bare (a white wedge in every blink): the ball darkens
  // to a lid's shadow as the blink closes
  if (IRIS[K] && sk) { const D = sk.morphTargetDictionary, W = sk.morphTargetInfluences, tone = new THREE.Color(...(IRIS_LID[K] || [0.05, 0.03, 0.022]));   // (linear: 0.32 showed as a mid brown, shiny, in the closed lids' gap)
    root.traverse((o) => { const side = o.name === 'Eye_L_1' ? 'Left' : o.name === 'Eye_R_1' ? 'Right' : null; if (!o.isMesh || !side) return;
      const bi = D['eyeBlink' + side], c0 = o.material.color.clone(), r0 = o.material.roughness;
      o.onBeforeRender = () => { const k = sm01(0.7, 0.95, W[bi] || 0); o.material.color.copy(c0).lerp(tone, k); o.material.roughness = r0 + (0.85 - r0) * k; }; }); }
  // the nose's wings meet the cheek in a fold that read as a loose flap from below: rounded off first
  if (sk && NOSTRILS[G]) { const sn = L.subnasale;
    smoothSkin(sk, (x, y, z, nx, ny, nz) => sm01(1, 0.5, Math.hypot((Math.abs(x) - 0.0205) / 0.0065, (y - sn[1] - 0.011) / 0.012, (z - sn[2] + 0.006) / 0.009)) * sm01(0.0, 0.35, nx * Math.sign(x) + nz), tweak.alaSmooth ?? 200); }
  if (sk && NOSTRILS[G]) nostrils(sk, L, { ...NOSTRILS[G], ...tweak.nos });
  if (sk && EARS[G]) earCarve(sk, L, { ...EARS[G], ...tweak.ear });
  // behind the ear the scan filled the space to the skull (the ear a fin on a wall from behind): a groove pressed in
  if (sk && EARS[G] && (tweak.earBack ?? EARS[G].back)) { const g = sk.geometry, P = g.attributes.position, tg = L.tragus_l, ax0 = Math.abs(tg[0]), k = tweak.earBack ?? EARS[G].back;
    weldNormals(g); const N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), ax = Math.abs(x);
      const w = sm01(1.0, 0.55, Math.hypot((y - tg[1] - 0.008) / 0.026, (z - tg[2] + 0.024) / 0.013)) * sm01(-0.15, -0.55, N.getZ(i)) * sm01(ax0 - 0.006, ax0 + 0.002, ax) * sm01(ax0 + 0.022, ax0 + 0.014, ax);
      if (w > 0) P.setX(i, x - Math.sign(x) * k * w); }
    P.needsUpdate = true; weldNormals(g); }
  // the helix's outer edge: a thin sheet with a sharp rim (a tin plate from behind): rounded off
  if (sk && EARS[G] && (tweak.earRim ?? 40)) { const tg = L.tragus_l;
    smoothSkin(sk, (x, y, z) => sm01(Math.abs(tg[0]) + 0.012, Math.abs(tg[0]) + 0.018, Math.abs(x)) * sm01(1.15, 0.9, Math.hypot((y - tg[1] - 0.009) / 0.03, (z - tg[2] + 0.014) / 0.02)), tweak.earRim ?? 40); }
  // the scan's inner shell (its own UV island, facing in) lies 2 mm under the crease beside the nose's wings: the
  // mouth's poses pushed the skin through it, red lines in the crease. Moved 3 mm deeper there.
  if (sk && NOSTRILS[G]) { const g = sk.geometry, P = g.attributes.position, U = g.attributes.uv, N = g.attributes.normal, sn = L.subnasale;
    for (let i = 0; i < P.count; i++) { if (U.getY(i) < 0.9) continue;
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = sm01(1, 0.6, Math.hypot((Math.abs(x) - 0.024) / 0.014, (y - sn[1] - 0.008) / 0.02, (z - sn[2] + 0.014) / 0.018)) * 0.003;
      if (k > 0) P.setXYZ(i, x + N.getX(i) * k, y + N.getY(i) * k, z + N.getZ(i) * k); }
    P.needsUpdate = true; }
  const shellMask = () => hairline({ table: H.table, zH: L.tragus_l[2] + 0.014, ears: [L.tragus_l, L.tragus_r], ...(H.earR && { earR: H.earR, earF: H.earF }) }), hmask = H && shellMask();
  // iron: [[|x|, y, rx, ry, rounds]]: dents the photos' glasses left in the scan, filled on both sides
  if (sk && tweak.iron) for (const [ix, iy, rx, ry, n] of tweak.iron) smoothSkin(sk, (x, y, z) => sm01(1, 0.6, Math.hypot((Math.abs(x) - ix) / rx, (y - iy) / ry)) * (z > info.landmarks.tragus_l[2] + 0.005 ? 1 : 0), n ?? 60, true);
  if (sk && H?.smooth) smoothSkin(sk, (x, y, z) => Math.max(hmask(x, y, z, -0.04, -0.008) * sm01(0.03, 0.05, Math.abs(x)),
    // the temple: the scan's ridge from the brow's end up to the hairline
    sm01(1, 0.6, Math.hypot((Math.abs(x) - 0.062) / 0.022, (y - 0.03) / 0.034, (z + 0.012) / 0.03)) * sm01(0.042, 0.052, Math.abs(x)))
    // never the ear (just under the hairline: smoothing melted its helix and folds)
    * sm01(0.9, 1.25, Math.hypot((y - L.tragus_l[1] - 0.004) / 0.042, (z - L.tragus_l[2] + 0.018) / 0.034, Math.max(0, 0.074 - Math.abs(x)) / 0.012)), H.smooth);
  if (sk && H) weldNormals(sk.geometry);
  // strands without a shell: the scalp's painted hair follows the strands' own line and colour (look.scalp), else the old paint shows when the line moves
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const scalpMask = (line) => {
    const h = hairline({ table: line, zH: L.tragus_l[2] + 0.014, ears: [L.tragus_l, L.tragus_r], soft: tweak.strands?.scalpSoft || [0.001, 0.012], pravy: tweak.strands?.pravy?.line || 0, kolmo: tweak.strands?.kolmo || 0 }), B = tweak.strands?.lit && tweak.strands.bald;
    if (!B) return h;   // a bald crown: the paint leaves the same place free as the strands do (it stayed as a dark cap, pointed at the top)
    const zH = L.tragus_l[2] + 0.014, [dx, q] = B.paint || [0, Math.max(B.soft || 0, 0.012)];   // paint: the scalp's dark paint starts further in under the hair, over a shorter way (on bare skin it read as a red band)
    return (x, y, z) => h(x, y, z) * (1 - ss(B.y - 0.014, B.y + 0.01, y) * (1 - ss(B.x + dx - q, B.x + dx + q, Math.abs(x) - B.xz * (z - zH))) * ss(B.z - 0.03, B.z + 0.01, z));
  };
  const scalp = !H && tweak.scalp && STRANDS[K] ? { ...STRANDS[K], ...info.strands, ...tweak.strands } : null;
  if (sk) { evenSkin(sk, L, { hair: hmask ? { mask: hmask, band: !!H.smooth } : scalp && { mask: scalpMask(scalp.line), root: new THREE.Color(scalp.root || scalp.low).multiplyScalar(scalp.root ? 1 : 0.8).toArray() }, cavity: !!H, ...EVEN[K], ...tweak.even }); softSkin(sk.material, info.gen === 2 ? (tweak.plocho ? [1, 0.93, 0.9].map((v) => v * tweak.plocho) : [0.2, 0.15, 0.13]) : undefined); }   // (a red band at the shadow's edge in the film)
  if (sk && BLUSH[G]) blush(sk, L, { ...BLUSH[G], ...tweak.blush });
  if (sk && SKIN_EMIT[G]) { const m = sk.material, E = SKIN_EMIT[G]; m.emissiveMap = m.map; m.emissive.setRGB(...(tweak.tint || E.tint || [1, 1, 1])); m.emissiveIntensity = tweak.emit ?? E.emit; m.color.multiplyScalar(tweak.lit ?? E.lit); if (tweak.tint) { const t = E.tint || [1, 1, 1]; m.color.multiply(new THREE.Color(...tweak.tint.map((v, i) => v / t[i]))); } m.needsUpdate = true; }
  if (sk && info.gen === 2 && tweak.plocho) sk.material.color.multiplyScalar(tweak.lit ?? 0.8);   // plocho: skin lit evenly by the scene's lights (its own photo shading carries the likeness; an emissive share glowed in dark scenes)
  if (sk && EARS[G] && tweak.earShade !== false) earShade(sk, L, { ...EARS[G].shade, ...tweak.earShade });   // the ears' hollows darker (lit flat in the scan)
  if (sk && STRANDS[K] && !HAIRS[G]) root.traverse((o) => { if (o.isMesh && /^Hair(Cards|Shell)$/.test(o.name)) o.visible = false; });   // strands only (a bald crown): no shell
  if (sk && STRANDS[K]) { const ST = { ...STRANDS[K], ...info.strands }; strandHair(sk, L, { ...ST, ...tweak.strands });   // info.strands: hair and beard measured from the photos by the bust pipeline (make.py), in the bust's json
    globalThis.__retune = (t) => { if (H && t.hair) Object.assign(H, t.hair);
      if (scalp && t.strands?.line) { const A = sk.geometry.attributes.hairInfo, P = sk.geometry.attributes.position, f = scalpMask(t.strands.line); for (let i = 0; i < P.count; i++) A.setX(i, f(P.getX(i), P.getY(i), P.getZ(i))); A.needsUpdate = true; }
      const G = { hair: ['HairStrands'], beard: ['Moustache', 'Sideburns', 'Beard', 'JawBeard', 'Stubble'], brow: ['BrowHairs', 'Mole'] };   // (Beard was missing here: every try laid another beard over the last)
      for (const n of t.only ? G[t.only] : Object.values(G).flat()) for (let o; (o = sk.parent.getObjectByName(n));) { o.parent.remove(o); o.geometry.dispose(); o.material.dispose(); } strandHair(sk, L, { ...ST, ...t.strands, only: t.only });
      if (H && (!t.only || t.only === 'hair') && t.strands?.line) { H.table = shellTable(t.strands.line); const o = root.getObjectByName('HairNew'); if (o) { o.parent.remove(o); o.geometry.dispose(); o.material.dispose(); } buildHair({ root }, shellMask(), H); weldNormals(sk.geometry); } }; globalThis.__strands = ST; }
  if (H) { buildHair({ root }, hmask, H); if (sk) weldNormals(sk.geometry); }
  const bustObj = { root };
  if (SUITS[K]) buildSuit(bustObj, { ...SUITS[K], ...tweak.suit, rest: info.rest });
  if ((GLASSES[G] || (info.gen === 2 && tweak.glasses?.w)) && tweak.glasses !== false) buildGlasses(root, info.landmarks, { ...GLASSES[G], ...tweak.glasses });
  for (const n of ['Teeth_Lower', 'Tongue']) { const o = parts[n]; if (!o) continue; o.updateMatrix(); o.userData.m0 = o.matrix.clone(); o.matrixAutoUpdate = false; }
  const skin = morphs.find((o) => o.name === 'Skin');
  if (skin && tweak.skin) await photoSkin(skin, root, base + `models/busts/${tweak.skin.map}${q}`, tweak.skin);
  const gum = skin && tweak.gum && gumRig(skin, root, info.landmarks, tweak.gum);
  const jaw = skin && parts.Teeth_Lower ? jawRig(skin, parts.Teeth_Lower, info.landmarks) : null;
  for (const n of ['Eye_L', 'Eye_R']) { const o = parts[n]; if (o) o.userData.q0 = o.quaternion.clone(); }
  // Mark (cm) = s·R·bust + t  →  S (bust → Mark) and its inverse
  const s = info.sim.s, R = info.sim.R, t = info.sim.t;
  const S = new THREE.Matrix4().set(s * R[0][0], s * R[0][1], s * R[0][2], t[0], s * R[1][0], s * R[1][1], s * R[1][2], t[1], s * R[2][0], s * R[2][1], s * R[2][2], t[2], 0, 0, 0, 1);
  return {
    name, root, morphs, parts, info, S, Si: S.clone().invert(), skin, jaw, gum,
    mouth: new THREE.Vector3(...info.landmarks.stomion), eyes: new THREE.Vector3(0, info.eye_center_l[1], info.eye_center_l[2]),
    idle: { next: 1 + Math.random() * 2, blink: -1, sac: [0, 0], sacT: 0 },
    mier: tweak.mier || null,        // expressions this face makes smaller: [[pattern, share]] (look.mier), e.g. a quiet smile
    rest: info.rest || {},          // the face at rest (e.g. heavier lids as in the photo), added to every pose
  };
}

/* look.skin, set by the likeness loop (.a2f/nemotron/hd/podoba.py, prines.py): { map: the skin corrected against the photos,
   color, emissive: the material's colours measured with it, eyes: the eyes' brightness, hide: parts not shown (HairNew: the hair
   shell under the strands) }. After everything else: the loop measured the bust in this order. */
async function photoSkin(skin, root, url, { color, emissive, eyes, hide = [] }) {
  const m = skin.material, o = m.map, t = await new THREE.TextureLoader().loadAsync(url);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = o.wrapS; t.wrapT = o.wrapT; t.channel = o.channel; t.anisotropy = 16;
  m.map = t; if (m.emissiveMap) m.emissiveMap = t; o.dispose();
  if (color) m.color.setRGB(...color); if (emissive) m.emissive.setRGB(...emissive);
  root.traverse((x) => { if (!x.isMesh) return;
    if (eyes && /^Eye_/.test(x.name) && x.material?.color) x.material.color.setRGB(eyes, eyes * 0.98, eyes * 0.95);
    if (hide.some((h) => x.name.startsWith(h))) x.visible = false; });
}

/* Inside the mouth no light gets in: whatever lies behind the lips' front (a curve through the stomion and both corners)
   darkens with depth — the cavity, the far teeth, the tongue (baked AO does not follow the opening jaw). */
const EVEN = { cic: { strength: 0, rebuild: 0 }, langos: { strength: 0, rebuild: 0 }, carnogursky: { strength: 0, rebuild: 0 }, havel: { strength: 0, rebuild: 0 }, hoffman: { strength: 0, rebuild: 0 }, lobodas: { strength: 0, rebuild: 0 }, polgari: { strength: 0, rebuild: 0 }, meciar: { strength: 0, rebuild: 0 } };   // per bust evenSkin options (strength / rebuild: how much of the texture's own tone it replaces);
// Mečiar's skin carries a 90s photo's shading (wrinkles, the eyes' surroundings, cheeks): evening it out erased his likeness
const SKIN_EMIT = { cic: { emit: 0.6, lit: 0.4, tint: [1, 0.93, 0.86] }, langos: { emit: 0.35, lit: 0.65, tint: [0.9, 0.8, 0.72] }, carnogursky: { emit: 0.5, lit: 0.5, tint: [1, 0.93, 0.86] }, havel: { emit: 0.8, lit: 0.2, tint: [1, 0.93, 0.86] }, hoffman: { emit: 0.35, lit: 0.65, tint: [0.9, 0.8, 0.72] }, lobodas: { emit: 0.35, lit: 0.65, tint: [0.9, 0.8, 0.72] }, polgari: { emit: 0.35, lit: 0.65, tint: [0.9, 0.8, 0.72] }, meciar: { emit: 0.95, lit: 0.2 } };   // the skin mostly in the photo's own light (emit), a little lit by the scene (lit): ArcFace 0.40 → 0.46
const MOUTH_IN = { cic: true, langos: true, carnogursky: true, havel: true, hoffman: true, lobodas: true, polgari: true, meciar: true };   // busts whose mouth's inner walls are marked by mouthInside (lit pink by the corners)

/**
 * Mark the skin's mouth cavity (attribute inMouth): a vertex the face covers in front of it (a ray forward from it meets the
 * skin round the mouth again) is inside. By the corners the cheeks' inner walls lie as shallow as the lips, so the depth
 * test in mouthShade left them lit pink when the mouth opened; their normals point either way (no help).
 */
function mouthInside(skin, lm, lone = false) {
  const g = skin.geometry, P = g.attributes.position, n = P.count, I = g.index; if (!I) return;
  const st = lm.stomion, half = (lm.mouth_corner_l[0] - lm.mouth_corner_r[0]) / 2;
  const inR = (x, y, z) => Math.abs(x - st[0]) < half * 1.8 && Math.abs(y - st[1]) < 0.04 && z < st[2] + 0.015 && z > st[2] - 0.07;
  // the triangles round the mouth binned in a grid over (x, y); a ray along +z then tests only its own cell's
  const C = 0.002, grid = new Map(), X = (v) => P.getX(v), Y = (v) => P.getY(v), Z = (v) => P.getZ(v);
  for (let j = 0; j < I.count; j += 3) {
    const a = I.getX(j), b = I.getX(j + 1), c = I.getX(j + 2); if (!inR(X(a), Y(a), Z(a))) continue;
    const x0 = Math.floor(Math.min(X(a), X(b), X(c)) / C), x1 = Math.floor(Math.max(X(a), X(b), X(c)) / C), y0 = Math.floor(Math.min(Y(a), Y(b), Y(c)) / C), y1 = Math.floor(Math.max(Y(a), Y(b), Y(c)) / C);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) { const k = gx * 100003 + gy; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(j); }
  }
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = X(i), y = Y(i), z = Z(i); if (!inR(x, y, z) || y < st[1] - 0.022) continue;   // (lower down it is the skin under the jaw, covered by the chin)
    const l = grid.get(Math.floor(x / C) * 100003 + Math.floor(y / C)); if (!l) continue;
    for (const j of l) {
      const a = I.getX(j), b = I.getX(j + 1), c = I.getX(j + 2); if (a === i || b === i || c === i) continue;
      const ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c), d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(d) < 1e-14) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, t = 1 - u - v;
      if (u < 0 || v < 0 || t < 0) continue;
      const zh = u * Z(a) + v * Z(b) + t * Z(c);
      if (zh > z + 0.0006 && zh < z + 0.08) { w[i] = 1; break; }
    }
  }
  const T = g.attributes.uv; if (lone && T) for (let i = 0; i < n; i++) if (T.getY(i) > 0.9) w[i] = 1;   // the mouth's bag has its own corner of the picture
  if (lone) for (let r = 0; r < 2; r++) {   // a mark with hardly a marked neighbour is a point of the outer skin in the chin's lee (a black star on the jaw)
    const s = new Float32Array(n), c = new Float32Array(n); for (let j = 0; j < I.count; j += 3) for (let e = 0; e < 3; e++) { const a = I.getX(j + e), b = I.getX(j + (e + 1) % 3); s[a] += w[b]; c[a]++; s[b] += w[a]; c[b]++; }
    for (let i = 0; i < n; i++) if (w[i] && s[i] < 0.45 * c[i]) w[i] = 0;
  }
  g.setAttribute('inMouth', new THREE.BufferAttribute(w, 1));
  skin.material.userData.inMouth = lone ? 2 : 1;
}

function mouthShade(sc, lm, root, nos = 1, lowT = 0.72) {
  const st = lm.stomion, cl = lm.mouth_corner_l, cr = lm.mouth_corner_r;
  const half = (cl[0] - cr[0]) / 2, cz = (cl[2] + cr[2]) / 2, cy = (cl[1] + cr[1]) / 2;
  const nt = lm.nose_tip, sn = lm.subnasale || [0, nt[1] - 0.01, nt[2] - 0.016];
  const U = { uSt: { value: new THREE.Vector3(...st) }, uMouth: { value: new THREE.Vector3(half, cz, cy) },
    // the nostrils: shallow, lit inside (a glint under the nose); centre between the subnasale and the tip, off the midline
    uNos: { value: new THREE.Vector3(0.0085, sn[1] + 0.3 * (nt[1] - sn[1]), sn[2] + 0.35 * (nt[2] - sn[2])) } };
  const inv = new THREE.Matrix4();
  sc.traverse((o) => {
    if (!o.isMesh || !/Skin|Teeth|Tongue/.test(o.name)) return;
    const m = o.material; if (m.userData.mouth) return; m.userData.mouth = true; const inner = /Teeth|Tongue/.test(o.name), low = o.name === 'Teeth_Lower';
    m.customProgramCacheKey = () => 'mouthShade4' + (inner ? 1 : 0) + (low ? 'l' + lowT : '') + nos + (m.userData.inMouth ? 'i' + m.userData.inMouth : '');   // same onBeforeCompile text → else one shared program
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, { uRootInv: { value: inv } });
      const mi = !inner && m.userData.inMouth;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uRootInv; varying vec3 vMP; varying vec3 vMN; varying float vIn;' + (mi ? ' attribute float inMouth;' : ''))
        .replace('#include <project_vertex>', '#include <project_vertex>\nvMP = (uRootInv * modelMatrix * vec4(transformed, 1.0)).xyz; vMN = normalize(mat3(uRootInv * modelMatrix) * objectNormal); vIn = ' + (mi ? 'inMouth' : '0.0') + ';');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSt; uniform vec3 uMouth; uniform vec3 uNos; varying vec3 vMP; varying vec3 vMN; varying float vIn;')
        .replace('#include <opaque_fragment>', `${!inner && !nos ? '{ float hole = 1.0 - smoothstep( 0.012, 0.045, dot( diffuseColor.rgb, vec3( 0.333 ) ) ); outgoingLight -= totalSpecular * hole; }   // a hole (nostril, the mouth\'s inside) has no shine' : ''}
        {
          float xn = (vMP.x - uSt.x) / max(uMouth.x, 1e-3);
          float zf = mix(uSt.z, uMouth.y, clamp(xn * xn, 0.0, 1.0));            // the lips' front at this x
          float d = zf - vMP.z;                                                   // how deep behind it
          float side = 1.0 - smoothstep(${inner ? '1.2, 1.8' : '0.85, 1.25'}, abs(xn));   // teeth, tongue: the molars sit behind the cheeks
          float vert = 1.0 - smoothstep(${inner ? '0.04, 0.07' : '0.022, 0.04'}, abs(vMP.y - mix(uSt.y, uMouth.z, 0.5)));   // the lower teeth drop with the jaw
          // only the mouth cavity (a few cm behind the lips): without the far limit the back of the neck at
          // mouth height went dark too (a square on the nape)
          float k = smoothstep(0.003, 0.03, d) * (1.0 - smoothstep(${inner ? '0.09, 0.11' : '0.05, 0.065'}, d)) * side * vert;
          ${mi && m.userData.inMouth === 2 ? 'k *= smoothstep(0.3, 0.9, vIn);   // only the marked inside: a chin behind the lips went dark when the jaw dropped' : ''}
          k = max(k, vIn * smoothstep(0.003, 0.014, d) * (1.0 - smoothstep(0.05, 0.065, d)));   // the walls mouthInside marked
          ${inner ? 'k = max(k, 0.8 * smoothstep(0.42, 0.95, abs(xn)));   // the side teeth in the shade of the cheeks: lit, they read as a gap-toothed row' : ''}
          ${low ? (lowT === 0.72 ? 'k = max(k, 0.72);' : 'k = max(k * ' + (lowT < 0.3 ? '0.45' : '0.8') + ', ' + lowT.toFixed(2) + ');') + '   // the lower ones in the shade of the lip' : ''}
          outgoingLight *= mix(vec3(1.0), ${inner ? 'vec3(0.022, 0.016, 0.015)' : 'vec3(0.07)'}, k);   // white molars at 7 % still read grey
          ${inner ? '' : `// the cheek seen from inside through the open mouth: it was skin-coloured, a pale hole beside the teeth
          if (!gl_FrontFacing) outgoingLight *= mix(vec3(1.0), vec3(0.07, 0.022, 0.02), smoothstep(0.0, -0.12, dot(normalize(vNormal), normalize(vViewPosition))) * (1.0 - smoothstep(1.9, 2.2, abs(xn))) * smoothstep(0.0, 0.004, d) * (1.0 - smoothstep(0.058, 0.068, d)) * (1.0 - smoothstep(0.014, 0.02, abs(vMP.y - uSt.y))));`}
          vec3 dn = (vec3(abs(vMP.x), vMP.y, vMP.z) - uNos) / vec3(0.0055, 0.004, 0.0065);
          float kn = (1.0 - smoothstep(0.6, 1.0, length(dn))) * smoothstep(-0.05, -0.45, vMN.y);   // facing down: inside
          outgoingLight *= mix(vec3(1.0), vec3(0.16, 0.08, 0.07), kn * ${inner ? '0.0' : nos.toFixed(2)});
        }
        #include <opaque_fragment>`);
    };
    m.needsUpdate = true;
  });
  // the shader works in the bust's own space wherever the bust stands
  const upd = () => { root.updateWorldMatrix(true, false); inv.copy(root.matrixWorld).invert(); };
  sc.traverse((o) => { if (o.isMesh && /Skin|Teeth|Tongue/.test(o.name)) o.onBeforeRender = upd; });
}

/** The weights of frame time t (s), interpolated. muls(name, w) may rescale a weight (the lab's live preview). */
export function weightsAt(a, t, muls = null) {
  const f = Math.max(0, Math.min(a.frames - 1.001, t * a.fps)), i = Math.floor(f), u = f - i;
  const n = a.skin[i + 1] || a.skin[i];
  const byName = {};
  a.skin_names.forEach((nm, k) => { const w = a.skin[i][k] + (n[k] - a.skin[i][k]) * u; byName[nm] = muls ? muls(nm, w) : w; });
  const tn = a.tongue[i + 1] || a.tongue[i];
  a.tongue_names.forEach((nm, k) => { byName[nm] = a.tongue[i][k] + (tn[k] - a.tongue[i][k]) * u; });
  return { byName, i, u };
}

/** Pose bust b at time t of lipsync a. → the weights by name. */
export function applyBust(b, a, t, muls = null) {
  const { byName, i, u } = weightsAt(a, t, muls);
  setMorphs(b, byName);
  lowerJaw(b);
  const e0 = a.eyes[i], e1 = a.eyes[i + 1] || e0, E = e0.map((v, k) => v + (e1[k] - v) * u);
  eyes(b, E[0], E[1], E[2], E[3]);
  return byName;
}

/* The lower teeth (and the tongue on them) ride on the bust's own chin, not on Mark's jaw: A2F's jaw transform is
   Mark's anatomy, and on a bust whose lips and chin were retargeted it pushed the teeth and gums up to 13 mm out
   through the skin under the lower lip. Each frame: the chin skin as the jaw shapes pose it → the best rotation about
   the left-right axis + shift (closed-form fit in the side plane) → the teeth. Then a guard: wherever the front of the
   teeth/gums would come closer to the skin in front of it than at rest (less a little), the teeth move back. */
function jawRig(skin, teeth, lm) {
  const g = skin.geometry, P = g.attributes.position.array, MA = g.morphAttributes.position || [];
  const llb = lm.lower_lip_bottom, me = lm.menton, po = lm.pogonion, st = lm.stomion;
  const chin = [], region = [];
  for (let v = 0; v < P.length / 3; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (y < llb[1] - 0.004 && y > me[1] + 0.004 && Math.abs(x) < 0.025 && z > po[2] - 0.02) chin.push(v);
    if (y < st[1] + 0.004 && y > me[1] - 0.01 && Math.abs(x) < 0.04 && z > -0.01) region.push(v);
  }
  // the teeth's front (teeth and gums), thinned; for each, the skin vertices that may come to lie in front of it
  const T = teeth.geometry.attributes.position.array; let zmax = -1e9;
  for (let v = 0; v < T.length / 3; v++) zmax = Math.max(zmax, T[v * 3 + 2]);
  const probes = [], near = new Set(), R2 = 0.0015 ** 2;
  for (let v = 0; v < T.length / 3; v += 4) {
    const x = T[v * 3], y = T[v * 3 + 1], z = T[v * 3 + 2]; if (z < zmax - 0.012) continue;
    const cand = []; let z0 = -1e9;
    for (const s of region) {
      const dx = P[s * 3] - x, dy = P[s * 3 + 1] - y, d2 = dx * dx + dy * dy;
      if (d2 < 0.007 ** 2 && P[s * 3 + 2] > z - 0.004) { cand.push(s); if (d2 < R2) z0 = Math.max(z0, P[s * 3 + 2]); }
    }
    if (!cand.length) continue;
    cand.forEach((s) => near.add(s));
    probes.push({ p: [x, y, z], cand, gap: z0 > z ? Math.min(0.0015, Math.max(0.0003, (z0 - z) * 0.5)) : 0.0005 });
  }
  // per morph: the offsets of just these vertices
  const ids = [...chin, ...near], at = new Map(ids.map((v, k) => [v, k]));
  const base = new Float32Array(ids.length * 3); ids.forEach((v, k) => { for (let c = 0; c < 3; c++) base[k * 3 + c] = P[v * 3 + c]; });
  // the chin follows only the jaw's own shapes: mouthShrugLower, mouthPress… move the soft chin, not the bone
  const names = Object.keys(skin.morphTargetDictionary), JAW = /^jaw(Open|Forward|Left|Right)$/;
  const deltas = [];
  MA.forEach((attr, m) => {
    const d = new Float32Array(ids.length * 3), from = JAW.test(names.find((nm) => skin.morphTargetDictionary[nm] === m) || '') ? 0 : chin.length * 3;
    let any = false;
    ids.forEach((v, k) => { for (let c = 0; c < 3; c++) { const x = attr.array[v * 3 + c]; d[k * 3 + c] = x; if (k * 3 >= from && Math.abs(x) > 1.5e-5) any = true; } });
    if (any) deltas.push({ m, d, from });
  });
  for (const q of probes) q.cand = Int32Array.from(q.cand, (s) => at.get(s));
  return { n: chin.length, probes, base, deltas, cur: new Float32Array(ids.length * 3), mat: new THREE.Matrix4() };
}

/* A wide smile lifts the upper lip off the teeth and past them: the bust showed a row of gums. The upper teeth go up with
   the lip, only as far as hides the gums (look.gum: { line: the gums' edge above the teeth's tips, max } in m). */
function gumRig(skin, root, L, { line = 0.0085, max = 0.008 } = {}) {
  let o = null; root.traverse((m) => { if (m.isMesh && m.name === 'Teeth_Upper') o = m; }); if (!o) return null;
  const P = skin.geometry.attributes.position, M = skin.geometry.morphAttributes.position || [], D = skin.morphTargetDictionary, up = ['Left', 'Right'].map((e) => M[D['mouthUpperUp' + e]]), st = L.stomion, ids = [];
  if (!up[0] || !up[1]) return null;
  for (let v = 0; v < P.count; v++) { const x = P.getX(v), y = P.getY(v) - st[1]; if (Math.abs(x - st[0]) < 0.016 && y > -0.001 && y < 0.003 && P.getZ(v) > st[2] - 0.006 && up[0].getY(v) + up[1].getY(v) > 0.002) ids.push(v); }
  if (!ids.length) return null;
  const T = o.geometry.attributes.position; let tip = 1e9, zm = -1e9; o.updateMatrix(); const q = new THREE.Vector3(), pts = [];
  for (let v = 0; v < T.count; v++) { q.fromBufferAttribute(T, v).applyMatrix4(o.matrix); pts.push([q.x, q.y, q.z]); zm = Math.max(zm, q.z); }
  for (const [x, y, z] of pts) if (z > zm - 0.008 && Math.abs(x - st[0]) < 0.012) tip = Math.min(tip, y);
  const by = ids.map((v) => P.getY(v)), dy = M.map((A) => ids.map((v) => A.getY(v)));
  return { o, y0: o.position.y, edge: tip + line, by, dy, max };
}
function upperTeeth(b) {
  const g = b.gum; if (!g) return; const W = b.skin.morphTargetInfluences; let top = 0;
  g.by.use ??= g.dy.map((d, m) => (d.some((v) => Math.abs(v) > 1e-5) ? m : -1)).filter((m) => m >= 0); if (still(g.by, W, g.by.use)) return;
  for (let k = 0; k < g.by.length; k++) { let y = g.by[k]; for (let m = 0; m < g.dy.length; m++) if (W[m]) y += W[m] * g.dy[m][k]; top += y / g.by.length; }
  g.o.position.y = g.y0 + Math.min(g.max, Math.max(0, top - g.edge));
}

/** Have the shapes this is worked out from stayed as they were? (a face at rest: the teeth are where they were) */
function still(o, W, use) {
  const K = (o.was ??= new Float32Array(use.length).fill(9)); let same = true;
  for (let i = 0; i < use.length; i++) if (Math.abs(W[use[i]] - K[i]) > 2e-4) { same = false; break; }
  if (!same) for (let i = 0; i < use.length; i++) K[i] = W[use[i]];
  return same;
}
function lowerJaw(b) {
  upperTeeth(b);
  const J = b.jaw; if (!J) return;
  const W = b.skin.morphTargetInfluences, C = J.cur; if (still(J, W, (J.use ??= J.deltas.map((q) => q.m)))) return; C.set(J.base);
  for (const { m, d, from } of J.deltas) { const w = W[m]; if (w) for (let i = from; i < d.length; i++) C[i] += w * d[i]; }
  const B = J.base, n = J.n;
  let a0y = 0, a0z = 0, a1x = 0, a1y = 0, a1z = 0, a0x = 0;
  for (let k = 0; k < n; k++) { a0x += B[k * 3]; a0y += B[k * 3 + 1]; a0z += B[k * 3 + 2]; a1x += C[k * 3]; a1y += C[k * 3 + 1]; a1z += C[k * 3 + 2]; }
  a0x /= n; a0y /= n; a0z /= n; a1x /= n; a1y /= n; a1z /= n;
  let cr = 0, dt = 0;
  for (let k = 0; k < n; k++) {
    const py = B[k * 3 + 1] - a0y, pz = B[k * 3 + 2] - a0z, qy = C[k * 3 + 1] - a1y, qz = C[k * 3 + 2] - a1z;
    cr += py * qz - pz * qy; dt += py * qy + pz * qz;
  }
  const th = Math.atan2(cr, dt), c = Math.cos(th), s = Math.sin(th);
  // p' = R (p − c0) + c1, R about x
  let tx = a1x - a0x, ty = a1y - (c * a0y - s * a0z), tz = a1z - (s * a0y + c * a0z);
  // guard: no tooth or gum ahead of the skin in front of it
  let back = 0;
  for (const q of J.probes) {
    const X = q.p[0] + tx, Y = c * q.p[1] - s * q.p[2] + ty, Z = s * q.p[1] + c * q.p[2] + tz;
    let zf = -1e9;
    for (const k of q.cand) { const dx = C[k * 3] - X, dy = C[k * 3 + 1] - Y; if (dx * dx + dy * dy < 2.25e-6 && C[k * 3 + 2] > zf) zf = C[k * 3 + 2]; }
    if (zf > -1e9) back = Math.max(back, Z - (zf - q.gap));
  }
  tz -= Math.min(back, 0.008);
  J.mat.set(1, 0, 0, tx, 0, c, -s, ty, 0, s, c, tz, 0, 0, 0, 1);
  for (const nm of ['Teeth_Lower', 'Tongue']) { const o = b.parts[nm]; if (o) { o.matrix.copy(J.mat).multiply(o.userData.m0); o.matrixWorldNeedsUpdate = true; } }
}

/** Hold a fixed pose (shape name → weight), the lower teeth following the chin. */
export function poseBust(b, byName) { setMorphs(b, byName); lowerJaw(b); }

export function setMorphs(b, byName, ease = 1) {      // ease < 1: glide toward the target
  if (b.mier) { const q = {}; for (const n in byName) { q[n] = byName[n]; for (const [p, k] of b.mier) if (n.startsWith(p)) q[n] *= k; } byName = q; }
  const R = b.rest || {}, open = 1 - sm01(0.02, 0.18, byName.jawOpen ?? 0);   // a resting face's pressed, rolled-in lips let go as the mouth opens (else they kept it half shut while talking)
  for (const m of b.morphs) for (const [n, k] of Object.entries(m.morphTargetDictionary)) {
    const r = (R[n] ?? 0) * (/^mouth(Press|Roll)/.test(n) ? open : /^mouthFrown/.test(n) ? 1 - sm01(0.05, 0.35, byName[n.replace('Frown', 'Smile')] ?? 0) : 1);   // (a resting frown fought a smile)
    const I = m.morphTargetInfluences, v = Math.min(1, (byName[n] ?? 0) + r * (1 - (byName[n] ?? 0)));
    I[k] += (v - I[k]) * ease;
  }
}

function eyes(b, rx, ry, lx, ly) {
  for (const [n, x, y] of [['Eye_R', rx, ry], ['Eye_L', lx, ly]]) {
    const o = b.parts[n]; if (!o) continue;
    o.quaternion.copy(o.userData.q0).multiply(_q.setFromEuler(_e.set(x * D2R, y * D2R, 0)));
  }
}

/** Not talking: blinks, small saccades, the mouth glides shut. */
export function idleBust(b, dt) {
  const I = b.idle; I.next -= dt; I.sacT -= dt;
  if (I.next <= 0) { I.blink = 0; I.next = 2.2 + Math.random() * 3.2; }
  let bl = 0; if (I.blink >= 0) { I.blink += dt; const u = I.blink / 0.24; bl = u < 1 ? Math.sin(Math.PI * u) ** 0.7 : 0; if (u >= 1) I.blink = -1; }
  if (I.sacT <= 0) { I.sac = [(Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6]; I.sacT = 0.4 + Math.random() * 1.8; }
  setMorphs(b, { eyeBlinkLeft: bl, eyeBlinkRight: bl }, 1 - Math.exp(-dt / 0.06));
  eyes(b, I.sac[0], I.sac[1] - 2, I.sac[0], I.sac[1] + 2);
  lowerJaw(b);
}

/** The studio light both pages use. */
export function bustLights(scene, renderer) {
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const key = new THREE.DirectionalLight('#fff4e8', 2.2); key.position.set(0.6, 0.5, 1.0); scene.add(key);
  const fill = new THREE.DirectionalLight('#dde6ff', 0.6); fill.position.set(-0.8, 0.1, 0.6); scene.add(fill);
  const rim = new THREE.DirectionalLight('#ffffff', 1.1); rim.position.set(-0.3, 0.6, -1); scene.add(rim);
}
