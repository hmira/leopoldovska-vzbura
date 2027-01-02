// Kanál K-7 — the officer: third person in the yard, then the same body in first person (head folded away, the camera
// at his eyes). Clips (Idle / Walk / Run) drive the legs; on top of them both arms are two-bone IK with elbow poles,
// hands turned by finger and palm direction, fingers curled. Arm modes: rifle, climbing (hands AND feet on the steps),
// donning the closed-circuit breathing apparatus. The apparatus: oxygen unit on the back, two corrugated hoses over
// the shoulders into a blue valve block, a full rubber hood with round brass eyepieces hanging on the chest.
import { fitSling } from './rifle_sling.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { easeJumps } from './nosnap.js';
import { loadHands } from './ug_hands.js';
import { measureBody, solveLimb, setSole, shrug } from './ug_body.js';
import { measureGait, gaitClips, gaitFeet, gaitLook } from './ug_gait.js';
import { DON, donScene, donWeight, donClipT } from './ug_don.js';
import { loadFaces, wearHead } from './squad_faces.js';
import { putOnUniform, chinStrap } from './uniforms.js';
import { ownClip } from './two_men.js';
import { kitPart, EYES } from './kit.js';
import { humanize, humanizeHair, personFor, OFFICER_EYES } from './humanize.js';
export { DON, donWeight, donClipT };

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const span = (t, a, b) => smooth((t - a) / (b - a));
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _v = new THREE.Vector3();

async function loadModel(name) {
  const head = await (await fetch(`models/${name}.glb.json`)).json();
  const rest = await Promise.all((head.parts || []).map((p) => fetch(`models/${p}`).then((r) => r.json())));
  const bin = Uint8Array.from(atob(head.glb + rest.map((r) => r.glb).join('')), (c) => c.charCodeAt(0));
  return new GLTFLoader().parseAsync(bin.buffer, '');
}
const loadTex = (file, srgb) => new THREE.TextureLoader().loadAsync(`models/${file}`).then((t) => {
  t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
});

function setBoneWorldQuat(bone, wq, w = 1) {
  bone.parent.getWorldQuaternion(_q3); _q3.invert().multiply(wq);
  if (w >= 1) bone.quaternion.copy(_q3); else bone.quaternion.slerp(_q3, w);
  bone.updateMatrixWorld(true);
}
function pointBone(bone, dir, w = 1, along = null) {     // Mixamo bones point along local +Y, but the shin's ankle lies 5.4° off it (along: the way to the next joint)
  bone.getWorldQuaternion(_q); if (along) _v.copy(along).normalize(); else _v.set(0, 1, 0); _v.applyQuaternion(_q);
  _q2.setFromUnitVectors(_v, dir).multiply(_q); setBoneWorldQuat(bone, _q2, w);
}
function solveArm(upper, fore, lenA, lenB, target, pole, w) {
  if (w <= 0.001) return;
  const S = upper.getWorldPosition(new THREE.Vector3());
  const n = target.clone().sub(S); let d = n.length(); n.divideScalar(d || 1);
  d = clamp(d, Math.abs(lenA - lenB) + 1e-3, lenA + lenB - 1e-3);
  const cosA = clamp((lenA * lenA + d * d - lenB * lenB) / (2 * lenA * d), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  const m = pole.clone().sub(S); m.addScaledVector(n, -m.dot(n)).normalize();
  const elbow = S.clone().addScaledVector(n, lenA * cosA).addScaledVector(m, lenA * sinA);
  const reach = S.clone().addScaledVector(n, d);
  pointBone(upper, elbow.sub(S).normalize(), w, fore.position);
  const end = fore.userData.next ??= fore.children.find((c) => c.isBone && /Hand$|Foot$/.test(c.name)) ?? null;
  pointBone(fore, reach.sub(fore.getWorldPosition(new THREE.Vector3())).normalize(), w, end?.position);
}
function orientHand(bone, fingerDir, palmDir, palmLocal, w) {
  if (w <= 0.001) return;
  const a = new THREE.Vector3(0, 1, 0), b = palmLocal.clone().addScaledVector(a, -palmLocal.dot(a)).normalize(), c = new THREE.Vector3().crossVectors(a, b);
  const A = fingerDir.clone().normalize(), B = palmDir.clone().addScaledVector(A, -palmDir.dot(A)).normalize(), C = new THREE.Vector3().crossVectors(A, B);
  const Ml = new THREE.Matrix4().makeBasis(a, b, c), Mw = new THREE.Matrix4().makeBasis(A, B, C);
  setBoneWorldQuat(bone, new THREE.Quaternion().setFromRotationMatrix(Mw.multiply(Ml.transpose())), w);
}


// Holding an iron: the hand may turn freely round the bar, so it turns until the wrist is in line with the forearm (bent
// back by `ext`, as a fist that carries weight is), between `lo` and `hi` radians above level.
export const LADDER = { ext: 0.3, lo: -0.15, hi: 1.3, pole: [0.3, -1, -0.12] };

const V = (...t) => { const o = new THREE.Vector3(); for (let i = 0; i < t.length; i += 2) o.addScaledVector(t[i], t[i + 1]); return o; };
const fadeOut = (w) => { const x = clamp(w / 0.2, 0, 1); return x * x * (3 - 2 * x); };       // the IK's own weight dies away over the last fifth: no step at the hand-over to the animation
const PW = (o) => o.getWorldPosition(new THREE.Vector3());
function rotWorld(bone, axis, ang) { bone.getWorldQuaternion(_q); _q2.setFromAxisAngle(axis, ang).multiply(_q); setBoneWorldQuat(bone, _q2); }
const basisQ = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
// orientation with +Z along dir and +Y as close to up as possible
function aimQ(dir, up) { const z = dir.clone().normalize(), x = new THREE.Vector3().crossVectors(up, z).normalize(); return basisQ(x, new THREE.Vector3().crossVectors(z, x), z); }

/* ───────────── The apparatus ───────────── */
const std = (color, roughness, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
export const EYE_R = 0.041, EYE_X = 0.043;     // hood eyepieces: radius, half spacing
// old rubber: talc in the creases, rubbed shiny spots, fine wrinkles
function rubberTex(bump) {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  let q = 5; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  g.fillStyle = bump ? '#808080' : '#c9c4b4'; g.fillRect(0, 0, N, N);
  for (let k = 0; k < 260; k++) {
    const x = rnd() * N, y = rnd() * N, r = 12 + rnd() * 60, v = rnd() < 0.5, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, bump ? `rgba(${v ? '255,255,255' : '0,0,0'},0.1)` : `rgba(${v ? '238,234,220' : '84,76,58'},0.16)`); gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let k = 0; k < 150; k++) {
    let x = rnd() * N, y = rnd() * N, a = rnd() * 6.3; g.beginPath(); g.moveTo(x, y);
    for (let j = 0; j < 7; j++) { a += (rnd() - 0.5) * 0.7; x += Math.cos(a) * 13; y += Math.sin(a) * 13; g.lineTo(x, y); }
    g.lineWidth = 1 + rnd() * 2.2; g.strokeStyle = bump ? 'rgba(0,0,0,0.16)' : `rgba(${rnd() < 0.5 ? '70,62,46' : '240,238,228'},0.09)`; g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); t.anisotropy = 8; if (!bump) t.colorSpace = THREE.SRGBColorSpace; return t;
}
// painted steel: chipped paint, rust bleeding from the chips, handling polish, scratches (bump = the same marks)
function paintTex(bump, base = '#6b7262') {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  let q = bump ? 11 : 11; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  g.fillStyle = bump ? '#909090' : base; g.fillRect(0, 0, N, N);
  for (let k = 0; k < 220; k++) { const x = rnd() * N, y = rnd() * N, r = 6 + rnd() * 46, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, bump ? 'rgba(150,150,150,0.12)' : `rgba(${rnd() < 0.5 ? '210,214,200' : '40,46,34'},0.1)`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  for (let k = 0; k < 260; k++) {        // chips along the edges and in clusters
    const x = rnd() < 0.5 ? rnd() * N : (rnd() < 0.5 ? rnd() * 24 : N - rnd() * 24), y = rnd() * N, w = 1 + rnd() * 5, h = 1 + rnd() * 4;
    g.fillStyle = bump ? '#303030' : (rnd() < 0.65 ? '#4a2e1c' : '#a6a79f'); g.fillRect(x, y, w, h);
    if (!bump && rnd() < 0.5) { const gr = g.createLinearGradient(x, y, x, y + 26 + rnd() * 30); gr.addColorStop(0, 'rgba(110,52,24,0.38)'); gr.addColorStop(1, 'rgba(110,52,24,0)'); g.fillStyle = gr; g.fillRect(x - 1, y, w + 2, 60); }
  }
  g.lineCap = 'round'; for (let k = 0; k < 90; k++) { let x = rnd() * N, y = rnd() * N, a = rnd() * 6.3; g.beginPath(); g.moveTo(x, y); a += (rnd() - 0.5) * 0.3; g.lineTo(x + Math.cos(a) * (14 + rnd() * 60), y + Math.sin(a) * (14 + rnd() * 60)); g.lineWidth = 0.8 + rnd(); g.strokeStyle = bump ? 'rgba(30,30,30,0.5)' : 'rgba(190,196,186,0.35)'; g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (!bump) t.colorSpace = THREE.SRGBColorSpace; return t;
}
// cotton webbing: a herringbone weave, dirt worked into the fibres
function webTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#566134'; g.fillRect(0, 0, 64, 128);
  for (let y = 0; y < 128; y += 4) for (let x = 0; x < 64; x += 4) { const up = ((x + y) >> 2) % 2; g.fillStyle = up ? 'rgba(20,24,10,0.28)' : 'rgba(150,160,100,0.2)'; g.beginPath(); g.moveTo(x, y + (up ? 4 : 0)); g.lineTo(x + 4, y + (up ? 0 : 4)); g.lineTo(x + 4, y + (up ? 1.4 : 5.4)); g.lineTo(x, y + (up ? 5.4 : 1.4)); g.fill(); }
  for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(${rnd0() < 0.5 ? '40,34,22' : '170,170,140'},${0.05 + rnd0() * 0.12})`; g.fillRect(rnd0() * 64, rnd0() * 128, 1 + rnd0() * 6, 1 + rnd0() * 3); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
let _r0 = 17; const rnd0 = () => ((_r0 = (_r0 * 16807) % 2147483647) / 2147483647);
// a pressure gauge's face: 0–250 bar, a red band under 40, white on black
function dialTex() {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  g.fillStyle = '#0f1010'; g.fillRect(0, 0, N, N);
  g.translate(N / 2, N / 2); g.strokeStyle = '#e8e4d4'; g.fillStyle = '#e8e4d4'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const ang = (v) => (-225 + v / 250 * 270) * Math.PI / 180;
  g.strokeStyle = '#a92b22'; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, 96, ang(0), ang(40)); g.stroke();
  g.strokeStyle = '#e8e4d4';
  for (let v = 0; v <= 250; v += 10) { const a = ang(v), big = v % 50 === 0; g.lineWidth = big ? 5 : 2; g.beginPath(); g.moveTo(Math.cos(a) * (big ? 84 : 94), Math.sin(a) * (big ? 84 : 94)); g.lineTo(Math.cos(a) * 108, Math.sin(a) * 108); g.stroke(); if (big) { g.font = 'bold 24px Arial'; g.fillText(String(v), Math.cos(a) * 64, Math.sin(a) * 64); } }
  g.font = 'bold 20px Arial'; g.fillText('bar', 0, 46); g.font = '16px Arial'; g.fillText('O\u2082', 0, -34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// a flat strap along a curve: webbing between two buckles. mesh.userData.lay(points) re-lays it (the sling moves)
const RN = 70;
function makeRibbon(w, mat) {
  const g = new THREE.BufferGeometry(), idx = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RN + 1) * 2 * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((RN + 1) * 2 * 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((RN + 1) * 2 * 2), 2));
  for (let i = 0; i < RN; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false;
  const t = new THREE.Vector3(), n = new THREE.Vector3(), sd = new THREE.Vector3(), q = new THREE.Vector3(), ref = new THREE.Vector3();
  m.userData.lay = (pts, ref0 = V3z) => {
    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, len = c.getLength(); ref.copy(ref0);
    for (let i = 0; i <= RN; i++) {
      const u = i / RN; c.getPoint(u, q); c.getTangent(u, t); sd.crossVectors(t, ref); if (sd.lengthSq() < 1e-5) sd.crossVectors(t, new THREE.Vector3(1, 0, 0)); sd.normalize(); n.crossVectors(sd, t).normalize(); ref.copy(n);
      for (let k = 0; k < 2; k++) { const e = k ? 1 : -1, id = i * 2 + k; P.setXYZ(id, q.x + sd.x * w * 0.5 * e, q.y + sd.y * w * 0.5 * e, q.z + sd.z * w * 0.5 * e); N.setXYZ(id, n.x, n.y, n.z); U.setXY(id, k, u * len / (w * 1.5)); }
    }
    P.needsUpdate = N.needsUpdate = U.needsUpdate = true;
  };
  return m;
}
const V3z = new THREE.Vector3(0, 0, 1);
// hood, local frame: +Z out of the face, +Y up, +X = the wearer's left, origin between the eyes.
// A full rubber hood as on the rescue sets: a tall crown, wide cheeks, and the long nose-snout running down to the valve block.
function hoodPoint(x, y, z) {            // a point of the unit sphere → the hood's surface, metres
  const low = Math.max(0, -y), front = Math.max(0, z);
  const rx = 0.094 * (1 - 0.3 * low * low), rz = z > 0 ? 0.072 : 0.135;
  let X = x * rx, Y = y * (y > 0 ? 0.138 : 0.152), Z = z * rz;
  Z += 0.054 * Math.exp(-((Y + 0.078) ** 2) / 0.0017) * front * Math.exp(-(X * X) / 0.00085);          // the snout
  X *= 1 + 0.08 * Math.exp(-((Y + 0.04) ** 2) / 0.002) * front;                                         // fuller cheeks
  Z -= 0.012 * Math.exp(-((Y - 0.075) ** 2) / 0.003) * Math.exp(-((Math.abs(X) - 0.055) ** 2) / 0.0006) * front;      // the temples fall away
  return new THREE.Vector3(X, Y, Z - 0.012);
}
function makeHood() {
  const g = new THREE.Group();
  const rubber = std('#45432f', 0.66, 0, { side: THREE.DoubleSide, map: rubberTex(false), bumpMap: rubberTex(true), bumpScale: 1.6 });
  const flare = { value: 0 }; g.userData.flare = flare;       // the collar, pulled open
  // real openings at the eyepieces, so from inside you look out through them
  rubber.onBeforeCompile = (sh) => {
    sh.uniforms.flare = flare; sh.vertexShader = 'uniform float flare; varying vec3 vObj;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vObj = position; { float k = flare * smoothstep(.03, -.13, position.y); transformed.xz = (transformed.xz - vec2(0., -.03)) * (1. + .38 * k) + vec2(0., -.03); }');
    sh.fragmentShader = 'varying vec3 vObj;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (vObj.z > 0.0 && length(vec2(abs(vObj.x) - ${EYE_X}, vObj.y)) < ${EYE_R}) discard;`);
  };
  // a mask, not a hood: the face part of the shape only (from just above the eyes, down over the chin, back to the ears); the helmet sits above it
  const TOP = 0.55, PH0 = -0.3, PH1 = Math.PI + 0.3, TH0 = Math.acos(TOP);
  const geo = new THREE.SphereGeometry(1, 80, 56, PH0, PH1 - PH0, TH0, Math.PI - TH0), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const q = hoodPoint(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, q.x, q.y, q.z); }
  geo.computeVertexNormals();
  const shell = new THREE.Mesh(geo, rubber); g.add(shell);
  const seamM = std('#2c2b1b', 0.8), brass = std('#b49a5c', 0.3, 0.95), steel = std('#b9bcbd', 0.25, 1);
  const seam = (pts, r = 0.0022) => { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 90, r, 6), seamM); g.add(m); return m; };
  const sph = (th, ph) => hoodPoint(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th)).multiplyScalar(1.004);
  const mer = []; for (let t = -1.15; t <= 0.58; t += 0.06) mer.push(hoodPoint(0, Math.sin(t), Math.cos(t)).multiplyScalar(1.004));          // down the middle: nose, forehead
  seam(mer, 0.0026);
  for (const sx of [-1, 1]) { const ear = []; for (let t = 0; t <= 0.62; t += 0.08) ear.push(hoodPoint(sx * (0.98 - 0.3 * t), -0.02 - 0.5 * t, 0.12 - 0.5 * t).multiplyScalar(1.004)); seam(ear, 0.0018); }
  { // the rubber bead round the edge of the mask: along the top, down one side to the chin and up the other
    const top = [], dn = [], up = []; for (let k = 0; k <= 30; k++) top.push(sph(TH0, PH0 + (PH1 - PH0) * k / 30));
    for (let k = 1; k <= 20; k++) dn.push(sph(TH0 + (Math.PI * 0.985 - TH0) * k / 20, PH1)); for (let k = 20; k >= 0; k--) up.push(sph(TH0 + (Math.PI * 0.985 - TH0) * k / 20, PH0));
    seam(top, 0.0042); seam(dn, 0.0042); seam(up, 0.0042);
  }
  const glass = new THREE.MeshStandardMaterial({ color: '#39423f', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.4, depthWrite: false });
  for (const sx of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(sx * EYE_X, 0, 0.052); e.rotation.y = sx * 0.3; g.add(e);
    e.add(new THREE.Mesh(new THREE.TorusGeometry(EYE_R + 0.004, 0.0058, 14, 48), brass));
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(EYE_R - 0.005, 0.0028, 10, 48), brass); r2.position.z = 0.006; e.add(r2);
    const fl = new THREE.Mesh(new THREE.TorusGeometry(EYE_R + 0.011, 0.0072, 10, 48), rubber); fl.position.z = -0.003; e.add(fl);                   // the rubber lip the ring is crimped into
    for (let k = 0; k < 8; k++) { const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.003, 8).rotateX(Math.PI / 2), steel); const a = k / 8 * Math.PI * 2; sc.position.set(Math.cos(a) * (EYE_R + 0.004), Math.sin(a) * (EYE_R + 0.004), 0.0052); e.add(sc); }
    const col = new THREE.Mesh(new THREE.CylinderGeometry(EYE_R, EYE_R + 0.003, 0.016, 40, 1, true), std('#857d69', 0.5, 0, { side: THREE.DoubleSide })); col.rotation.x = Math.PI / 2; col.position.z = -0.007; e.add(col);
    const gl = new THREE.Mesh(new THREE.CircleGeometry(EYE_R - 0.006, 36), glass); gl.position.z = 0.004; e.add(gl);
  }
  // the neck collar the valve block screws into
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.027, 0.05, 28), std('#9ea1a1', 0.3, 0.95)); col.position.set(0, -0.14, 0.078); col.rotation.x = -0.3; g.add(col);
  for (const y of [-0.12, -0.16]) { const c2 = new THREE.Mesh(new THREE.TorusGeometry(0.0262, 0.0034, 8, 28), steel); c2.rotation.x = Math.PI / 2 - 0.3; c2.position.set(0, y, 0.0805 + (y + 0.14) * -0.3); g.add(c2); }
  // the head harness: two elastic bands from the edge of the mask round the back of the head, under the helmet
  const web = std('#2a2c22', 0.85, 0, { side: THREE.DoubleSide }), harness = new THREE.Group(); g.add(harness);
  for (const [y, w] of [[0.03, 0.02], [-0.06, 0.016]]) {
    const st = makeRibbon(w, web);
    const pts = []; for (let a = -Math.PI * 0.5; a <= Math.PI * 0.5 + 1e-6; a += Math.PI / 12) { const x = Math.sin(a) * 0.096, z = -0.02 - (1 - Math.cos(a)) * 0.15; pts.push(new THREE.Vector3(x, y, z)); }
    st.userData.lay(pts, new THREE.Vector3(-1, 0, 0)); harness.add(st);
  }
  g.userData.harness = harness;
  g.userData.shell = shell;
  return g;
}
// the blue valve block: hood spigot on top, a hose port each side, the purge knob below. Origin = hose axis.
function makeBlock() {
  const g = new THREE.Group(), blue = std('#1458a8', 0.35, 0.4), steel = std('#c3c7c9', 0.25, 1);
  const add = (geo, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); g.add(o); };
  add(new THREE.CylinderGeometry(0.021, 0.021, 0.07, 28), blue, 0, 0.004, 0);
  add(new THREE.CylinderGeometry(0.026, 0.026, 0.012, 32), steel, 0, 0.04, 0);
  add(new THREE.CylinderGeometry(0.019, 0.019, 0.085, 24), blue, 0, 0, 0, 0, Math.PI / 2);
  for (const x of [-0.044, 0.044]) add(new THREE.CylinderGeometry(0.023, 0.023, 0.01, 28), std('#5a4636', 0.6), x, 0, 0, 0, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.027, 0.024, 0.026, 32), blue, 0, -0.042, 0);
  add(new THREE.CylinderGeometry(0.009, 0.009, 0.016, 18), steel, 0, -0.052, 0.024, Math.PI / 2);
  return g;
}
// a corrugated hose: rebuilt each frame along a spline
const HN = 460, HM = 16;
function makeHose() {
  const g = new THREE.BufferGeometry(), idx = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((HN + 1) * (HM + 1) * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((HN + 1) * (HM + 1) * 3), 3));
  for (let i = 0; i < HN; i++) for (let j = 0; j < HM; j++) { const a = i * (HM + 1) + j, b = a + HM + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  g.setIndex(idx);
  const m = new THREE.Mesh(g, std('#4d4a2c', 0.7, 0, { side: THREE.DoubleSide })); m.frustumCulled = false; return m;
}
function layHose(m, pts) {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const P = m.geometry.attributes.position, N = m.geometry.attributes.normal;
  const t = new THREE.Vector3(), n = new THREE.Vector3(0.3, 0.2, 1), b = new THREE.Vector3(), q = new THREE.Vector3();
  const len = c.getLength();
  for (let i = 0; i <= HN; i++) {
    const u = i / HN; c.getPoint(u, q); c.getTangent(u, t);
    n.addScaledVector(t, -n.dot(t)).normalize(); b.crossVectors(t, n);
    const ph = u * len / 0.0125 * Math.PI * 2, r = 0.0188 + 0.0017 * Math.sin(ph), dr = 0.55 * Math.cos(ph);
    for (let j = 0; j <= HM; j++) {
      const a = j / HM * Math.PI * 2, cx = Math.cos(a), sx = Math.sin(a), k = i * (HM + 1) + j;
      const x = n.x * cx + b.x * sx, y = n.y * cx + b.y * sx, z = n.z * cx + b.z * sx;
      P.setXYZ(k, q.x + x * r, q.y + y * r, q.z + z * r);
      const nx = x - t.x * dr, ny = y - t.y * dr, nz = z - t.z * dr, l = Math.hypot(nx, ny, nz);
      N.setXYZ(k, nx / l, ny / l, nz / l);
    }
  }
  P.needsUpdate = N.needsUpdate = true;
}
function makeBackUnit(base = '#6b7262') {      // faces backwards along -Z; origin = centre of the case (his left is +X)
  const g = new THREE.Group();
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
  const pt = paintTex(false, base), pb = paintTex(true); pt.repeat.set(1.4, 1.8); pb.repeat.copy(pt.repeat);
  const paint = std('#ffffff', 0.58, 0.4, { map: pt, bumpMap: pb, bumpScale: 1.8 }), steel = std('#b9bcbd', 0.28, 1), brass = std('#b49a5c', 0.32, 0.95), black = std('#141412', 0.8), rubber = std('#1b1b18', 0.55);
  // the case: a rounded steel box, a lid with a rubber gasket, latches, a handle
  add(new RoundedBoxGeometry(0.33, 0.42, 0.13, 6, 0.034), paint, 0, 0.03, 0);
  add(new RoundedBoxGeometry(0.338, 0.014, 0.138, 3, 0.006), black, 0, 0.115, 0);
  for (const x of [-0.11, 0.11]) { add(new RoundedBoxGeometry(0.034, 0.05, 0.012, 3, 0.004), steel, x, 0.115, -0.07); add(new THREE.CylinderGeometry(0.0045, 0.0045, 0.04, 8).rotateZ(Math.PI / 2), brass, x, 0.131, -0.074); }
  const handle = add(new THREE.TorusGeometry(0.048, 0.0065, 8, 22, Math.PI), steel, 0, 0.245, 0); handle.rotation.z = 0;
  for (const x of [-0.07, 0.07]) add(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 10), steel, x, 0.247, 0);
  for (const x of [-0.095, 0.095]) { add(new THREE.CylinderGeometry(0.0215, 0.0215, 0.028, 22), steel, x, 0.252, -0.015); add(new THREE.CylinderGeometry(0.0265, 0.0265, 0.011, 6), brass, x, 0.243, -0.015); }      // hose ports
  // a stencilled plate on the back
  const plate = document.createElement('canvas'); plate.width = 256; plate.height = 112; { const c = plate.getContext('2d'); c.fillStyle = '#c5c2b0'; c.fillRect(0, 0, 256, 112); c.fillStyle = '#1a1b18'; c.font = 'bold 38px Arial Narrow, Arial'; c.textAlign = 'center'; c.fillText('KP-1  O\u2082', 128, 46); c.font = '22px Arial'; c.fillText('\u010cSSR 1984  \u00b7  Nr. 0417', 128, 84); c.strokeStyle = '#555'; c.lineWidth = 4; c.strokeRect(5, 5, 246, 102); for (let k = 0; k < 500; k++) { c.fillStyle = `rgba(90,80,60,${Math.random() * 0.25})`; c.fillRect(Math.random() * 256, Math.random() * 112, 2, 2); } }
  const pl = add(new THREE.PlaneGeometry(0.15, 0.065), std('#ffffff', 0.7, 0.2, { map: Object.assign(new THREE.CanvasTexture(plate), { colorSpace: THREE.SRGBColorSpace }) }), 0, -0.02, -0.0668); pl.rotation.y = Math.PI;
  // rubber breathing bag hung on his left side
  const bag = add(new THREE.SphereGeometry(1, 28, 20).scale(0.045, 0.125, 0.052), rubber, 0.2, 0.0, -0.008);
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 12).rotateZ(Math.PI / 2), steel, 0.17, 0.11, -0.01);
  // oxygen cylinder underneath, blue, a white band, valve with its gauge
  const blue = std('#2b5788', 0.38, 0.5, { map: pt, bumpMap: pb, bumpScale: 1 });
  add(new THREE.CapsuleGeometry(0.052, 0.25, 8, 28).rotateZ(Math.PI / 2), blue, 0, -0.215, 0);
  add(new THREE.CylinderGeometry(0.0535, 0.0535, 0.03, 28).rotateZ(Math.PI / 2), std('#d5d6cc', 0.5), 0.045, -0.215, 0);
  add(new THREE.CylinderGeometry(0.02, 0.026, 0.05, 16).rotateZ(Math.PI / 2), steel, -0.18, -0.215, 0);
  add(new THREE.CylinderGeometry(0.014, 0.014, 0.034, 14), brass, -0.185, -0.185, 0);
  const gg = new THREE.Group(); gg.position.set(-0.185, -0.2, -0.04); g.add(gg);
  const bz = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.013, 28), brass); bz.rotation.x = -Math.PI / 2; gg.add(bz);
  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.022, 32), new THREE.MeshBasicMaterial({ map: dialTex() })); dial.rotation.y = Math.PI; dial.position.z = -0.0071; gg.add(dial);
  { const a = (-225 + 0.82 * 270) * Math.PI / 180, nd = new THREE.Group(); nd.position.z = -0.0078; nd.rotation.z = Math.atan2(-Math.sin(a), -Math.cos(a));
    const nb = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.0014, 0.0007), std('#e8e4d0', 0.5)); nb.position.x = 0.0065; nd.add(nb); gg.add(nd); }
  // webbing: two straps down the back and one round the cylinder, with buckles
  const webM = std('#ffffff', 0.9, 0, { map: webTex(), side: THREE.DoubleSide });
  for (const x of [-0.1, 0.1]) add(new THREE.BoxGeometry(0.04, 0.46, 0.006), webM, x, -0.0, -0.0665);
  const wr = add(new THREE.BoxGeometry(0.036, 0.1, 0.006), webM, 0, -0.21, -0.0545); wr.rotation.x = 0; wr.scale.set(8, 0.55, 1);
  add(new RoundedBoxGeometry(0.03, 0.022, 0.008, 3, 0.003), steel, 0.1, -0.1, -0.07);
  add(new RoundedBoxGeometry(0.03, 0.022, 0.008, 3, 0.003), steel, -0.1, -0.1, -0.07);
  g.userData.strapMat = webM;
  g.userData.o2dial = gg;
  return g;
}
const NEEDLE0 = Math.PI / 2, NEEDLE_DIR = -1;           // set against the dial's drawing
export const RIFLE = { scale: 0.9, stock: 0.38, muzzle: new THREE.Vector3(0, 0.03, 0.68), torch: new THREE.Vector3(0.0, -0.055, 0.47) };


/* ───────────── Building officers: one set of assets, two men (you and the buddy) ───────────── */
let assetsP = null;
function assets() {
  return (assetsP ||= Promise.all([loadModel('Officer'), loadTex('officer_color.jpg', true), loadTex('officer_normal.jpg'), loadTex('officer_orm.jpg'), Promise.all(['ug_crawl', 'ug_don'].map((n) => new GLTFLoader().loadAsync(`models/${n}.glb`).then((g) => g.animations))).then((a) => a.flat()), loadFaces()]).then(([gltf, color, normal, orm, crawl]) => ({ crawl, gltf, color, normal, orm })));
}
/* His helmet is a piece of the body's mesh, but a piece on its own: take it out (shell, rim, neck flap, bolts, chin straps), so that
   it can come off his head. → geometry in the T-pose, the body without it */
function splitHelmet(mesh) {
  const g = mesh.geometry, P = g.attributes.position, ix = g.index.array, N = P.count, key = new Map(), par = new Int32Array(N);
  for (let i = 0; i < N; i++) { const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`; if (!key.has(k)) key.set(k, i); par[i] = key.get(k); }
  const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  for (let i = 0; i < ix.length; i += 3) { const a = find(ix[i]); par[find(ix[i + 1])] = a; par[find(ix[i + 2])] = a; }
  const C = new Map(); for (let i = 0; i < ix.length; i += 3) { const r = find(ix[i]); let c = C.get(r); if (!c) C.set(r, c = { t: [], lo: 9, hi: -9, x: 0 }); c.t.push(ix[i], ix[i + 1], ix[i + 2]); for (let q = 0; q < 3; q++) { const y = P.getY(ix[i + q]); c.lo = Math.min(c.lo, y); c.hi = Math.max(c.hi, y); c.x = Math.max(c.x, Math.abs(P.getX(ix[i + q]))); } }
  const body = [], hat = []; for (const c of C.values()) (c.hi > 1.715 && c.lo > 1.6 && c.x > 0.11 || c.t.length === 276 && c.lo > 1.55 && c.hi < 1.67 && c.x > 0.1 ? hat : body).push(...c.t);
  const b = g.clone(); b.setIndex(body);
  const used = [...new Set(hat)], to = new Map(used.map((v, i) => [v, i])), h = new THREE.BufferGeometry();
  for (const n of ['position', 'normal', 'uv', 'tangent', 'color']) if (g.attributes[n]) { const a = g.attributes[n], o = new Float32Array(used.length * a.itemSize); used.forEach((v, i) => { for (let q = 0; q < a.itemSize; q++) o[i * a.itemSize + q] = a.getComponent(v, q); }); h.setAttribute(n, new THREE.BufferAttribute(o, a.itemSize)); }
  for (const c of C.values()) if (c.t.length === 276 && c.lo > 1.55 && c.hi < 1.67 && c.x > 0.1) for (const v of new Set(c.t)) chinStrap(h.attributes.position.array, to.get(v));
  h.setAttribute('aHat', new THREE.BufferAttribute(new Float32Array(used.length).fill(1), 1));       // humanize.js: no hair on it
  h.setIndex(hat.map((v) => to.get(v))); return { body: b, hat: h };
}
function bodyMaterial(A) {
  const mat = new THREE.MeshStandardMaterial({ map: A.color, normalMap: A.normal, aoMap: A.orm, aoMapIntensity: 0.6, roughnessMap: A.orm, metalnessMap: A.orm, roughness: 1, metalness: 1, side: THREE.DoubleSide, normalScale: new THREE.Vector2(1, -1) });
  // the baked normal map is wrong on parts of the right sleeve (normals pointing away from the viewer: black mosaic up
  // close) — where it bends the surface further than cloth can, trust the mesh
  mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    normal = normalize(mix(nonPerturbedNormal, normal, smoothstep(0.66, 0.86, dot(normal, nonPerturbedNormal))));`); };
  return mat;
}
export async function loadOfficer(variant = 'lead') { const A = await assets(); return createOfficer(A, variant, await loadHands()); }
export async function loadOfficers() {
  const A = await assets(), [h1, h2] = await Promise.all([loadHands(), loadHands()]);
  return [createOfficer(A, 'lead', h1), createOfficer(A, 'partner', h2)];
}
const WEAR = {
  knazovic: { top: 'blouse', legs: 'trousers', straps: true, cloth: '#575c43', vest: '#3c4a60', belt: '#4a2915', dirt: 0.8, gear: [['holster', -104], ['mags', 74], ['pouch', 150]] },
  bajza: { top: 'blouse', legs: 'slacks', straps: true, cloth: '#4e5a55', legsCloth: '#454f4c', vest: '#616c76', belt: '#26201b', dirt: 0.8, gear: [['holster', -104, { c: { tan: '#4a2915' } }], ['pouch', 80], ['baton', 128], ['canteen', 172]] },
};
function createOfficer(A, variant, hands) {
  const partner = variant === 'partner';
  // the same realism layer as up top (src/humanize.js): matte skin with pores and flush, worn cloth; the lead's
  // moustache in his own hair colour, matte strands
  const person = personFor(partner ? 'SOKOL-2' : 'SOKOL-1', 'officer');
  const scene = cloneSkinned(A.gltf.scene), mat = humanize(bodyMaterial(A), person, OFFICER_EYES);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.name === 'Officer') o.material = mat; else if (o.material.name === 'Visor') o.visible = false;
    if (o.name === 'Mustache') {
      o.visible = !partner;
      o.material = humanizeHair(new THREE.MeshStandardMaterial({ name: 'Mustache', color: new THREE.Color().setRGB(...person.hair), roughness: 0.9, metalness: 0 }), { seed: person.seed });
    }
  });
  let bodyMesh = null; scene.traverse((o) => { if (o.isSkinnedMesh && o.name === 'Officer') bodyMesh = o; });
  const cut = (A.cut ||= splitHelmet(bodyMesh)); bodyMesh.geometry = cut.body;
  const visual = new THREE.Group(); visual.rotation.y = Math.PI; visual.add(scene);       // the asset faces -Z
  const root = new THREE.Group(); root.add(visual);
  { const bone = (n) => scene.getObjectByName('mixamorig' + n) || scene.getObjectByName('mixamorig:' + n);         // the same clothes as up top (src/squad_gear.js KITS riot and bajza), without what would be in the way of the apparatus
    root.updateMatrixWorld(true); putOnUniform({ name: partner ? 'SOKOL-2' : 'SOKOL-1', root, rig: { hips: bone('Hips'), spine: [bone('Spine'), bone('Spine1'), bone('Spine2')] } }, bodyMesh, partner ? WEAR.bajza : WEAR.knazovic); }
  // his own face: Kňazovič and Bajza (src/squad_faces.js), a knitted cap over the hair
  const face = wearHead(partner ? 'imro' : 'pali', { body: bodyMesh, head: scene.getObjectByName('mixamorigHead') || scene.getObjectByName('mixamorig:Head'), hat: true });
  if (face) scene.traverse((o) => { if (o.name === 'Mustache') o.visible = false; });
  const gun = scene.getObjectByName('Rifle'); gun.removeFromParent(); gun.position.set(0, 0, 0); fitSling(gun);
  const rifle = new THREE.Group(); rifle.add(gun); rifle.scale.setScalar(RIFLE.scale);
  const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.013, 0.12, 18).rotateX(Math.PI / 2), std('#111312', 0.45, 0.6)); lampBody.position.copy(RIFLE.torch).z -= 0.07; rifle.add(lampBody);
  const lampLens = new THREE.Mesh(new THREE.CircleGeometry(0.014, 18), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.6, 7.6) })); lampLens.position.copy(RIFLE.torch); rifle.add(lampLens);
  const group = new THREE.Group(); group.add(root, rifle);
  const mixer = new THREE.AnimationMixer(scene), act = {};
  const ownW = partner ? ownClip('WalkBajza') : null, walkV = ownW ? 1.02 : 1.13;      // Bajza walks his own walk here too (its ground speed, m/s)
  for (const n of ['Idle', 'Walk', 'Run']) { const a = act[n] = mixer.clipAction((n === 'Walk' && ownW) || A.gltf.animations.find((c) => c.name === n)); a.play(); a.setEffectiveWeight(n === 'Idle' ? 1 : 0); }
  for (const c of A.crawl) { const a = act[c.name] = mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); a.timeScale = 0; }
  const b = (n) => scene.getObjectByName('mixamorig' + n) || scene.getObjectByName('mixamorig:' + n);
  const animated = new Set(); for (const a of Object.values(act)) for (const tr of a.getClip().tracks) animated.add(tr.name.split('.')[0]);
  const rig = { head: b('Head'), neck: b('Neck'), hips: b('Hips'), spine0: b('Spine'), spine: b('Spine1'), chest: b('Spine2') };
  for (const [k, S] of [['r', 'Right'], ['l', 'Left']]) Object.assign(rig, { [k + 'Arm']: b(S + 'Arm'), [k + 'Fore']: b(S + 'ForeArm'), [k + 'Hand']: b(S + 'Hand'), [k + 'Up']: b(S + 'UpLeg'), [k + 'Leg']: b(S + 'Leg'), [k + 'Foot']: b(S + 'Foot') });
  root.updateMatrixWorld(true);
  const chestRest = rig.chest.getWorldQuaternion(new THREE.Quaternion()).invert(), headRest = rig.head.getWorldQuaternion(new THREE.Quaternion()).invert();       // T-pose, root upright
  const limbs = measureBody(rig, b);
  const D = (x, y) => PW(x).distanceTo(PW(y));
  for (const k of ['r', 'l']) { rig[k + 'A'] = D(rig[k + 'Arm'], rig[k + 'Fore']); rig[k + 'B'] = D(rig[k + 'Fore'], rig[k + 'Hand']); rig[k + 'U'] = D(rig[k + 'Up'], rig[k + 'Leg']); rig[k + 'L'] = D(rig[k + 'Leg'], rig[k + 'Foot']); }
  const handLen = { Right: hands.Right.len, Left: hands.Left.len };
  // fingers: which local axis curls each chain toward the palm; the palm normal per hand (T-pose palms face down)
  const palm = {}, X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  for (const side of ['Right', 'Left']) for (const f of ['Middle']) {
    const bones = [1, 2, 3].map((i) => b(`${side}Hand${f}${i}`)).filter(Boolean); if (bones.length < 2) continue;
    const tip = bones[bones.length - 1], q0 = bones[0].quaternion.clone(), before = PW(tip);
    const bend = (ax, a) => { bones[0].quaternion.multiply(_q.setFromAxisAngle(ax, a)); bones[0].updateMatrixWorld(true); const d = PW(tip).sub(before); bones[0].quaternion.copy(q0); bones[0].updateMatrixWorld(true); return d; };
    const axis = [X, X.clone().negate(), Z, Z.clone().negate()].sort((m, n) => bend(m, 0.5).y - bend(n, 0.5).y)[0];
    if (f === 'Middle') palm[side] = bend(axis, 0.6).applyQuaternion(b(`${side}Hand`).getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
  }
  const touched = [rig.neck, rig.head, rig.spine, rig.spine0, rig.chest, rig.hips, ...['r', 'l'].flatMap((k) => ['Clav', 'Arm', 'Fore', 'Hand', 'Up', 'Leg', 'Foot'].map((n) => rig[k + n]))];
  const own = touched.map((bn) => [bn, bn.quaternion.clone()]);
  const restHand = { Right: rig.rHand.quaternion.clone(), Left: rig.lHand.quaternion.clone() };
  // gear on the chest bone; he stands at the origin facing +Z
  const C = PW(rig.chest);
  const unit = makeBackUnit(partner ? '#59644f' : '#6b7262'); unit.position.set(0, C.y - 0.055, -0.222); unit.rotation.x = 0.04; root.add(unit); root.updateMatrixWorld(true); rig.spine.attach(unit);
  // (the harness: the straps cut with the uniform, WEAR.*.straps)
  const hood = makeHood(), block = makeBlock(), hoses = [makeHose(), makeHose()], helmet = new THREE.Group(); helmet.visible = false;
  const E0 = PW(rig.head).add(new THREE.Vector3(0, 0.085, 0.095)), shell = new THREE.Mesh(cut.hat, mat); shell.applyMatrix4(new THREE.Matrix4().makeTranslation(-E0.x, -E0.y, -E0.z).multiply(new THREE.Matrix4().makeRotationY(Math.PI))); helmet.add(shell); helmet.updateMatrixWorld(true);
  if (partner) { const st = kitPart('helmet', { steel: '#565b47' }, { seed: 2 }); if (st) { st.position.set(EYES[0] - E0.x, EYES[1] + 0.016 - E0.y, EYES[2] - 0.004 - E0.z); st.rotation.x = -0.1; helmet.add(st); shell.visible = false; } }          // Bajza: the steel one
  const hb = new THREE.Box3().setFromObject(shell), helmGrip = { x: hb.max.x - 0.004, y: 1.742 - E0.y };
  const inside = new THREE.Mesh(new THREE.SphereGeometry(0.118, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.86, 0.70, 1.0), std('#0e0e0c', 0.95, 0, { side: THREE.DoubleSide })); inside.position.set(0, 1.742 - E0.y, (hb.max.z + hb.min.z) / 2); if (!partner) helmet.add(inside);   // the steel helmet has its own lining
  // under it a knitted cap
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(face ? 0.0925 : 0.0845, face ? 0.0885 : 0.082, face ? 0.119 : 0.109), std('#15161a', 0.96, 0, { side: THREE.DoubleSide })); cap.position.set(0, 1.715, -0.026); root.add(cap); root.updateMatrixWorld(true); rig.head.attach(cap);
  group.add(hood, block, ...hoses, helmet, hands.Right.obj, hands.Left.obj);
  // the oxygen dosing valve on the right of the belt: a hand wheel on a brass stem, and the manometer beside it
  const wheel = new THREE.Group(), hw = new THREE.Group(); wheel.add(hw);
  { const bl = std('#1d4f8c', 0.5), brs = std('#b49a5c', 0.32, 0.95);
    hw.add(new THREE.Mesh(new THREE.TorusGeometry(0.023, 0.0068, 12, 30).rotateX(Math.PI / 2), bl));
    for (let k = 0; k < 3; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.005, 0.006), bl); sp.rotation.y = k * Math.PI / 3; hw.add(sp); }
    { const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 14), brs); nut.position.y = 0.004; hw.add(nut); }
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.05, 14), brs); st.position.y = -0.025; wheel.add(st);
    const bd = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.04, 18), brs); bd.position.y = -0.065; wheel.add(bd);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.06, 10).rotateZ(Math.PI / 2), brs); pipe.position.set(0.03, -0.065, 0); wheel.add(pipe);
    const gg = new THREE.Group(); gg.position.set(0.068, -0.05, 0); gg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.05, 0.78, -0.62).normalize()); wheel.add(gg);
    gg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0285, 0.0285, 0.016, 32), brs));
    const dl = new THREE.Mesh(new THREE.CircleGeometry(0.024, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: dialTex() })); dl.position.y = 0.0085; dl.rotation.y = Math.PI; gg.add(dl);
    const nd = new THREE.Group(); nd.position.y = 0.0095; const nb = new THREE.Mesh(new THREE.BoxGeometry(0.0016, 0.0008, 0.021), std('#e8e4d0', 0.5)); nb.position.z = -0.0075; nd.add(nb); gg.add(nd);
    const crystal = new THREE.Mesh(new THREE.CircleGeometry(0.0245, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#cfe0e0', roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.16, depthWrite: false })); crystal.position.y = 0.0105; gg.add(crystal);
    wheel.userData.needle = nd; wheel.userData.spin = hw; }
  group.add(wheel);
  // the rifle sling: a flat leather strap from the front swivel over the shoulder to the butt
  const sling = makeRibbon(0.028, std('#3a2c1c', 0.75, 0, { side: THREE.DoubleSide })); group.add(sling);
  group.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
  const rest0 = Object.fromEntries(['rArm', 'rFore', 'rHand', 'lArm', 'lFore', 'lHand', 'rUp', 'rLeg', 'rFoot', 'lUp', 'lLeg', 'lFoot'].map((k) => [k, rig[k].quaternion.clone()]));
  const made = { variant, walkV, strideW: walkV * act.Walk.getClip().duration * (ownW ? 1.12 : 1), face, helmGrip, cap, limbs, rest0, chestRest, headRest, bodyMat: mat, group, root, mixer, act, rig, hands, restHand, palm, own, handLen, unit, hood, block, hoses, helmet, wheel, sling, rifle, lampLens, o2: 200, fpv: false, events: new Set(), walkW: 0, runW: 0, crawlP: 0 };
  measureGait(made);
  made.ease = { hips: easeJumps([rig.hips]), trunk: easeJumps([rig.spine0, rig.spine, rig.chest, rig.neck, rig.head]), r: easeJumps(['Clav', 'Arm', 'Fore', 'Hand'].map((n) => rig['r' + n])), l: easeJumps(['Clav', 'Arm', 'Fore', 'Hand'].map((n) => rig['l' + n])), rl: easeJumps(['Up', 'Leg', 'Foot'].map((n) => rig['r' + n]), { T: 0.22 }), ll: easeJumps(['Up', 'Leg', 'Foot'].map((n) => rig['l' + n]), { T: 0.22 }) };
  return made;
}

// first person: everything on layer 2 (not in the water's mirror, he would have no head), no shadows from the weapon lamp
export function setFirstPerson(off, on) {
  off.fpv = on;
  off.bodyMat.color.setScalar(on ? 0.6 : 1);
  off.bodyMat.side = on ? THREE.FrontSide : THREE.DoubleSide; off.bodyMat.needsUpdate = true;       // the camera is inside his clothes when he looks down: show only the outside          // the torch is a metre from the sleeves: they would glow a lime green
  off.group.traverse((o) => { if (/^Uniform_|^holster_|^mags_|^pouch_|^canteen_|^baton_/.test(o.name)) { let m = o.material; if (!m.userData.fp) { m.userData.fp = m.color.clone(); } m.color.copy(m.userData.fp).multiplyScalar(on ? 0.6 : 1); if (o.name.startsWith('Uniform_')) { m.side = on ? THREE.FrontSide : THREE.DoubleSide; m.needsUpdate = true; } } });
  off.group.traverse((o) => { if (o.isMesh) { o.castShadow = !on; o.layers.set(on ? 2 : 0); } });
}


function blendSide(a, b, k) {
  const n = (x, y) => { const v = x.clone().normalize().lerp(y.clone().normalize(), k); return v.lengthSq() < 1e-4 ? y.clone().normalize() : v.normalize(); };
  return { K: a.K.clone().lerp(b.K, k), pole: a.pole.clone().lerp(b.pole, k), fing: n(a.fing, b.fing), palm: n(a.palm, b.palm), mix: Object.fromEntries([...new Set([...Object.keys(mixOf(a)), ...Object.keys(mixOf(b))])].map((n) => [n, lerp(mixOf(a)[n] || 0, mixOf(b)[n] || 0, k)])) };
}
const mixOf = (A) => A.mix || { open: 1 - A.grip, bar: A.grip };

/* ───────────── Where things are ───────────── */
const win = (t, w) => span(t, w[0], w[1]) * (1 - span(t, w[2], w[3]));
const wheelAt = (L) => V(L.hips, 1, L.s, 0.21, L.u, 0.2, L.f, 0.17);       // oxygen hand wheel, on its tube at the right of the belt

/* ───────────── The pose ─────────────
   o: { yaw, pos (feet) | eye (the camera: first person, or a prone body), speed, pitch, crawl: { a, ta, b, tb, k, w, bend, look, ground }
        (the crawl clips, see CrawlIn / Crawl / CrawlOut), mode: 'rifle' | 'climb' | 'don', t, plan, climb, sling, recoil, lowered, hood: 'chest' | 'on', viewQ, helmetOn } */
/* One stroke cycle (ph 0 … 1) of the elbow crawl, as a function of the phase alone, so it runs backwards as well as forwards.
   Right hand with left knee, then the other two. A limb on the ground stays on ONE spot of the floor while the body goes over
   it (its place ahead of the hips shrinks by exactly what the body advances); in the air it is thrown forward to the next.
   Distances are along the hole's centre line from the hips: in a bend the planted hand stays where it is and he turns round it. */
export const STROKE = {
  D: 0.38, adv: (p) => p - 0.052 * Math.sin(4 * Math.PI * (p - 0.2)),          // where the body is after p cycles, in D: it surges with each pull and rests between
  air: 0.36,
  arm: { from: 0.0, dz: 0.84, dx: 0.17, lift: 0.075 }, leg: { from: 0.03, dz: -0.55, dx: 0.15, lift: 0.035 },
};
const strokeAdv0 = STROKE.adv(0);
function limbAt(ph, L, off) {       // → { z: ahead of the hips, air: 0 … 1 … 0 in flight, k: 0 just put down … 1 about to leave }
  const A = STROKE, a = L.from + off, q = (((ph - a) % 1) + 1) % 1, adv = (x) => (A.adv(x) - strokeAdv0) * A.D, p0 = ph - q;       // p0: when this limb last left the ground
  const down = adv(p0 + A.air), up = adv(p0 + 1), now = adv(ph);
  if (q >= A.air) return { z: L.dz - (now - down), air: 0, k: (q - A.air) / (1 - A.air) };
  const t = q / A.air, e = t * t * t * (t * (6 * t - 15) + 10), w0 = L.dz - (adv(p0) - adv(p0 - 1 + A.air)) + adv(p0), w1 = L.dz + down;      // both spots on the floor, measured from where the cycle began
  void up; return { z: lerp(w0, w1, e) - now, air: Math.sin(Math.PI * t), k: 1 - e, t };
}
// two bones from S to T, the middle joint at height h if the circle it can lie on reaches that, on the side `out` points to
function midJoint(S, T, a, b, out, h) {
  const n = T.clone().sub(S); const d = clamp(n.length(), Math.abs(a - b) + 1e-3, a + b - 1e-3); n.normalize();
  const c = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), rho = a * Math.sqrt(1 - c * c), C = S.clone().addScaledVector(n, a * c);
  const m1 = out.clone().addScaledVector(n, -out.dot(n)).normalize(), m2 = new THREE.Vector3().crossVectors(n, m1);
  const A = rho * m1.y, B = rho * m2.y, R = Math.hypot(A, B); if (R < 1e-5) return C.addScaledVector(m1, rho);
  const ph = Math.atan2(B, A), q = Math.acos(clamp((h - C.y) / R, -1, 1)), t1 = ph + q, t2 = ph - q, w = (x) => Math.abs(Math.atan2(Math.sin(x), Math.cos(x))), t = w(t1) < w(t2) ? t1 : t2;
  return C.addScaledVector(m1, rho * Math.cos(t)).addScaledVector(m2, rho * Math.sin(t));
}
const CRAWL_CLIPS = ['CrawlIn', 'Crawl', 'CrawlOut', 'Don'];
export function pose(off, dt, o) {
  const r = off.rig, W = new THREE.Vector3(0, 1, 0), fW = new THREE.Vector3(Math.sin(o.yaw), 0, Math.cos(o.yaw)), sW = new THREE.Vector3().crossVectors(fW, W);
  const cw = o.crawl, ck = 0;
  // body axes: f = the way the face looks, u = the way the head points, s = his right. On his belly they are the chest's.
  const f = fW.clone(), u = W.clone(), s = sW.clone();
  r.neck.scale.setScalar(1); r.rHand.scale.setScalar(1); r.lHand.scale.setScalar(1);
  for (const [bn, q] of off.own) bn.quaternion.copy(q);      // whatever the clips do not drive would accumulate our edits
  const v = Math.abs(o.speed || 0), dir = (o.speed || 0) < 0 ? -1 : 1, k = 1 - Math.exp(-8 * dt);
  const climbing = o.mode === 'climb', still = climbing || !!cw;
  off.walkW += ((still ? 0 : clamp(v / 1.2, 0, 1) * (1 - clamp((v - 1.9) / 1.0, 0, 1))) - off.walkW) * k;
  off.runW += ((still ? 0 : clamp((v - 1.9) / 1.0, 0, 1)) - off.runW) * k;
  off.act.Walk.setEffectiveWeight(off.walkW); off.act.Run.setEffectiveWeight(off.runW); const cwW = cw ? cw.w : 0, lo = (!cw || cw.don) && !climbing ? o.loco : null;
  off.act.Idle.setEffectiveWeight(Math.max(0, 1 - off.walkW - off.runW) * (1 - cwW));
  if (lo && !off.wasLo && off.gait) { off.gait.v = v || off.lastV || 0; off.gait.ph = (off.act.Walk.time / off.act.Walk.getClip().duration - off.gait.at.Walk + 2) % 1; }       // his feet were going: they come to rest, they are not at rest at once
  off.wasLo = !!lo; off.lastV = lo ? lo.v : v;
  if (lo) gaitClips(off, dt, lo.v, lo.fwd ?? 1, 1 - cwW); else if (off.gait) for (const k2 of ['r', 'l']) off.gait.feet[k2].lock = null;
  if (cw) { off.act.Walk.setEffectiveWeight(off.walkW * (1 - cwW)); off.act.Run.setEffectiveWeight(off.runW * (1 - cwW)); }
  for (const n of CRAWL_CLIPS) { const a = off.act[n]; if (!a) continue; const w = !cw ? 0 : (cw.a === n ? 1 - (cw.b ? cw.k : 0) : cw.b === n ? cw.k : 0) * cwW; a.enabled = true; a.setEffectiveWeight(w); if (w > 0) a.time = cw.a === n ? cw.ta : cw.tb; }
  off.act.Walk.setEffectiveTimeScale(dir * Math.max(0.5, v / off.walkV)); off.act.Run.setEffectiveTimeScale(dir * Math.max(0.5, v / 4.11));      // the Mixamo walk / run's ground speeds
  off.mixer.update(dt);
  const cut = off.eFpv !== off.fpv || !!off.ePos && Math.hypot(off.ePos.x - (o.pos || o.eye || off.ePos).x, off.ePos.z - (o.pos || o.eye || off.ePos).z) > 1.2; off.eFpv = off.fpv; off.ePos = (off.ePos || new THREE.Vector3()).copy(o.pos || o.eye || off.ePos);       // put elsewhere: nothing to ease
  if (!o.crawl) off.ease.hips(dt, cut);
  off.root.quaternion.copy(basisQ(s.clone().negate(), u, f));
  if (o.pos) off.root.position.copy(o.pos);
  off.root.updateMatrixWorld(true);
  if (lo) { gaitFeet(off, dt, o.yaw, lo.ground); if (!cw && lo.look !== undefined) gaitLook(off, dt, o.yaw, lo.look, (lo.pitch || 0) + 0.17, rotWorld); off.root.updateMatrixWorld(true); }
  else if (!cw && !climbing && !o.viewQ && o.pos && off.gait) { off.gait.v = 0; gaitFeet(off, dt, o.yaw, () => o.pos.y); off.root.updateMatrixWorld(true); }      // standing in the yard
  const don = !!cw?.don, rifleW = (o.mode === 'rifle' ? 1 - (o.sling || 0) : 0) * (cw && !don ? 1 - cwW : 1);
  if (rifleW > 0) rotWorld(r.spine, W, -0.4 * rifleW * (1 - cwW));       // bladed: the support shoulder comes forward
  if (!cw) { off.ease.trunk(dt, cut); off.root.updateMatrixWorld(true); }
  const eyeW = { p: null, hf: null, hs: null, hu: null };
  const headAxes = () => { const hq = r.head.getWorldQuaternion(new THREE.Quaternion()).multiply(off.headRest), hf = new THREE.Vector3(0, 0, 1).applyQuaternion(hq), hu = new THREE.Vector3(0, 1, 0).applyQuaternion(hq); return { hf, hu, hs: new THREE.Vector3().crossVectors(hf, hu), p: PW(r.head).addScaledVector(hf, 0.095).addScaledVector(hu, 0.085) }; };
  if (cw) {
    // the spine bends to the hole ahead, and the chest goes a little with the head
    const bend = (cw.bend || 0) + 0.3 * clamp(cw.look || 0, -0.9, 0.9);
    if (Math.abs(bend) > 1e-3) for (const [bn, q] of [[r.spine0, 0.3], [r.spine, 0.35], [r.chest, 0.35]]) if (bn) rotWorld(bn, W, bend * q);
    off.root.updateMatrixWorld(true);
    if (cw.stroke) {       // the trunk works with the limbs: the pelvis rolls off the knee that is coming up, the shoulders go the other way, the head stays level
      const st = cw.stroke, w = st.w, c1 = Math.cos(2 * Math.PI * (st.ph - 0.21)), s1 = Math.sin(2 * Math.PI * (st.ph - 0.12)), pull = 0.5 - 0.5 * Math.cos(4 * Math.PI * (st.ph - 0.2));
      off.root.position.y += (0.012 + 0.018 * pull) * w; off.root.position.addScaledVector(sW, 0.018 * s1 * w); off.root.updateMatrixWorld(true);
{        // the clip lies aiming a rifle, one shoulder forward: square him up first
        for (let it = 0; it < 4; it++) {       // … shoulders level and square, and the trunk straight behind the head: both at once, the one moves the other
          const ax = PW(r.rArm).add(PW(r.lArm)).multiplyScalar(0.5).sub(PW(r.hips)); rotWorld(r.hips, W, Math.atan2(ax.dot(sW), ax.dot(fW)) * w);
          const a = PW(r.rArm).sub(PW(r.lArm)), y = Math.atan2(a.dot(fW), a.dot(sW)), rl = Math.atan2(a.y, Math.hypot(a.x, a.z)); rotWorld(r.spine0, W, -y * 0.4 * w); rotWorld(r.chest, W, -y * 0.6 * w); rotWorld(r.chest, fW, rl * w); rotWorld(r.neck, W, y * 0.8 * w);
        }
      }
      const c2 = Math.cos(2 * Math.PI * (st.ph - 0.3));        // c1: the left knee is up; c2: the right arm is out, its shoulder with it
      rotWorld(r.hips, fW, 0.1 * c1 * w); rotWorld(r.hips, W, -0.11 * c1 * w);
      rotWorld(r.spine0, fW, -0.06 * c1 * w); rotWorld(r.spine0, W, 0.1 * c2 * w); rotWorld(r.chest, fW, -0.11 * c2 * w); rotWorld(r.chest, W, 0.18 * c2 * w); rotWorld(r.chest, sW, 0.04 * pull * w);
      rotWorld(r.neck, fW, 0.07 * c2 * w); rotWorld(r.neck, W, -0.18 * c2 * w); off.root.updateMatrixWorld(true);
    }
    off.ease.hips(dt, cut); off.ease.trunk(dt, cut); off.root.updateMatrixWorld(true);
    const dq = r.chest.getWorldQuaternion(new THREE.Quaternion()).multiply(off.chestRest);
    f.set(0, 0, 1).applyQuaternion(dq); u.set(0, 1, 0).applyQuaternion(dq); s.crossVectors(f, u);
    Object.assign(eyeW, headAxes());
  }
  if (!o.viewQ && !climbing) {
    // the set is on his back: upright on his feet he is a little forward into it (with the rifle up more so) and never leans back with his belly out —
    // the walk, the standing and the end of getting up from a crawl all leaned him back a few degrees
    off.root.updateMatrixWorld(true);
    const v = PW(r.neck).sub(PW(r.hips)), upright = smooth((v.y / v.length() - 0.5) / 0.2), ax = sW.clone().negate();      // (only lying or bent double is left alone: leaning back far is the worst case, not an exception)
    const need = Math.max(0, 0.06 + 0.07 * rifleW - Math.atan2(v.dot(fW), v.y)) * upright;
    if (need > 0.001) { rotWorld(r.spine0, ax, need * 0.55); rotWorld(r.spine, ax, need * 0.45); rotWorld(r.neck, ax, -need * 0.75); off.root.updateMatrixWorld(true); }
  }
  const eyeOf = () => PW(r.head).addScaledVector(f, 0.095).addScaledVector(u, 0.085);
  const lean = o.lean || 0;        // the body leans into the view: looking down you see your own chest and belt, not the floor behind them
  if (o.eye) { const e0 = eyeOf(); off.root.position.add(o.eye).sub(e0).addScaledVector(fW, lean); off.root.updateMatrixWorld(true); }
  const L = { f, s, u, W, H: PW(r.head), E: o.eye ? o.eye.clone() : eyeW.p || eyeOf(), hf: eyeW.hf, hs: eyeW.hs, C: PW(r.chest), hips: PW(r.hips), rS: PW(r.rArm), lS: PW(r.lArm) };
  // the view frame (the camera's, or for the buddy the one he would have)
  if (o.viewQ) { L.vf = new THREE.Vector3(0, 0, -1).applyQuaternion(o.viewQ); L.vu = new THREE.Vector3(0, 1, 0).applyQuaternion(o.viewQ); L.vr = new THREE.Vector3(1, 0, 0).applyQuaternion(o.viewQ); }
  else { const p = o.viewPitch || 0; L.vf = fW.clone().multiplyScalar(Math.cos(p)).addScaledVector(W, Math.sin(p)); L.vr = sW.clone(); L.vu = new THREE.Vector3().crossVectors(L.vr, L.vf); }

  // the hood and the helmet first: the hands hold them
  const on = o.hood === 'on', HX = !off.fpv || cw ? headAxes() : null, sc = don ? donScene(off, o.t, { C: L.C, hips: L.hips, f, s, u, E: HX.p, hf: HX.hf, hu: HX.hu, hs: HX.hs }) : null; L.scene = sc;
  let hoodP = V(L.C, 1, f, 0.17, u, -0.17), hoodQ = basisQ(s.clone().negate(), u, f).premultiply(_q.setFromAxisAngle(s, -0.22)).clone(), full = 0.72, flare = 0;
  if (sc) { hoodP = sc.hood.p; hoodQ = sc.hood.q; full = sc.hood.full; flare = 0; }
  else if (on) { full = 1; if (HX) { hoodP = HX.p.clone(); hoodQ = basisQ(HX.hs.clone().negate(), HX.hu, HX.hf); } else { hoodP = L.E.clone(); hoodQ = basisQ(s.clone().negate(), u, f).premultiply(_q.setFromAxisAngle(s, (o.pitch || 0) * 0.6)).clone(); } }
  off.hood.position.copy(hoodP); off.hood.quaternion.copy(hoodQ); off.hood.userData.shell.scale.set(1, 1, full); off.hood.userData.flare.value = flare;
  off.hood.visible = off.fpv ? !on : true; off.hood.userData.harness.visible = on || !!HX && hoodP.distanceTo(HX.p) < 0.22; off.hood.updateMatrixWorld(true);
  off.block.position.copy(off.hood.localToWorld(new THREE.Vector3(0, -0.182, 0.087))); off.block.quaternion.copy(off.hood.quaternion); off.block.updateMatrixWorld(true); off.block.visible = !(off.fpv && on && sc);      // under his chin it would fill the glass
  const hm = off.helmet;       // on his head, or where the hands have it
  if (sc) { hm.position.copy(sc.helmet.p); hm.quaternion.copy(sc.helmet.q); hm.visible = !off.fpv; }
  else { hm.visible = !off.fpv; if (hm.visible) { hm.position.copy(HX.p); hm.quaternion.copy(basisQ(HX.hs.clone().negate(), HX.hu, HX.hf)); } }
  hm.updateMatrixWorld(true);

  /* the rifle */
  const G = off.rifle; let gp, gq;
  const slingP = V(L.hips, 1, s, 0.27, u, 0.3, f, -0.12), slingQ = aimQ(V(u, -1, f, -0.12, s, 0.05), V(s, 1));
  if (o.viewQ && o.mode === 'rifle') {            // first person: hangs off the view
    const lw = o.lowered || 0, bob = o.bob || 0;
    gp = V(L.E, 1, L.vf, 0.2 - 0.05 * (o.recoil || 0), L.vr, 0.105 + 0.006 * Math.cos(bob), L.vu, -0.165 - 0.14 * lw - 0.006 * Math.abs(Math.sin(bob)));
    gq = aimQ(V(L.vf, 1, L.vr, -0.07 - 0.35 * lw, L.vu, 0.03 - 0.5 * lw + 0.08 * (o.recoil || 0)), L.vu);
  } else if (o.viewQ) {     // in the hands of the don: low in front of the right hip
    const lw = o.lowered || 0;
    gp = V(L.E, 1, L.vf, 0.2, L.vr, 0.105, L.vu, -0.165 - 0.14 * lw); gq = aimQ(V(L.vf, 1, L.vr, -0.07 - 0.35 * lw, L.vu, 0.03 - 0.5 * lw), L.vu);
  } else {                  // low ready; at a run the rifle comes up across the chest. It hangs on the shoulders, so it goes with them, a little late
    const run = lo ? off.gait.run * off.gait.w : 0, cq = r.chest.getWorldQuaternion(new THREE.Quaternion()).multiply(off.chestRest), cf = new THREE.Vector3(0, 0, 1).applyQuaternion(cq), cu = new THREE.Vector3(0, 1, 0).applyQuaternion(cq), cs = new THREE.Vector3().crossVectors(cf, cu);
    const F_ = f.clone().lerp(cf, lo ? 0.55 : 0).normalize(), U_ = u.clone().lerp(cu, lo ? 0.55 : 0).normalize(), S_ = s.clone().lerp(cs, lo ? 0.55 : 0).normalize();
    const d = V(F_, lerp(0.8, 0.5, run), S_, lerp(-0.34, -0.72, run), U_, lerp(-0.5, 0.42, run)).normalize();
    gp = V(L.rS, 1, S_, lerp(-0.05, 0.0, run), U_, lerp(-0.05, -0.27, run), F_, lerp(0.025, 0.12, run)).addScaledVector(d, RIFLE.stock * RIFLE.scale * lerp(1, 0.85, run)); gq = aimQ(d, U_);
  }
  const sl = 1 - rifleW;
  G.position.copy(gp).lerp(slingP, sl).addScaledVector(s, 0.22 * Math.sin(Math.PI * sl)); G.quaternion.copy(gq).slerp(slingQ, sl); G.updateMatrixWorld(true);
  G.visible = !(off.fpv && cw && cwW > 0.85 && sl > 0.9);
  const gF = new THREE.Vector3(0, 0, 1).applyQuaternion(G.quaternion), gU = new THREE.Vector3(0, 1, 0).applyQuaternion(G.quaternion), gL = new THREE.Vector3(1, 0, 0).applyQuaternion(G.quaternion);
  const lDir = V(gF, 0.55, gL, -0.65, gU, 0.3).normalize();
  // third person the support elbow stays bent: the hand slides back towards the magazine rather than reaching out with a straight arm
  let lz = o.viewQ ? 0.36 : 0.34; const lMin = o.viewQ ? 0.2 : 0.17, lReach = o.viewQ ? r.lA + r.lB - 0.02 : (r.lA + r.lB) * 0.91;
  for (; lz > lMin; lz -= 0.01) if (G.localToWorld(new THREE.Vector3(-0.028, -0.03, lz)).addScaledVector(lDir, -off.handLen.Left).distanceTo(L.lS) < lReach) break;
  const rifleR = { K: G.localToWorld(new THREE.Vector3(-0.026, -0.06, 0.015)), pole: V(L.rS, 1, u, -0.8, s, 0.3, f, -0.12), fing: V(gF, 0.9, gU, o.viewQ ? -0.35 : -0.08, gL, 0.25), palm: gL.clone(), mix: { pistol: 1 } };
  const rifleL = { K: G.localToWorld(new THREE.Vector3(-0.028, -0.03, lz)), pole: V(L.lS, 1, u, -0.8, s, -0.16, f, 0.05), fing: lDir, palm: V(gU, 1, gL, -0.3), mix: { guard: 1 } };

  /* arms */
  let R = rifleR, Lf = rifleL, wR = 1, wL = 1, spin = 0;
  if (climbing) {
    const A = LADDER, side = (S, k2, c, Sh, kx) => {
      const H = off.hands[S], pole = V(Sh, 1, s, A.pole[0] * kx, u, A.pole[1], f, A.pole[2]), on_ = (n, th_) => H.onBar(n, c.ax, f, u, th_);
      const bar = c.p, la = r[k2 + 'A'], lb = r[k2 + 'B']; let th_ = 0.5, g = null;
      const Wf = (x) => { const a = on_('bar', x), b = on_('rim', x * 0.4); return { q: a.q.slerp(b.q, c.rim), T: bar.clone().sub(a.off.lerp(b.off, c.rim)) }; };
      for (let it = 0; it < 7; it++) {                 // where would the elbow be, and how does the forearm come in from there?
        g = Wf(th_);
        const n = g.T.clone().sub(Sh), d = clamp(n.length(), 0.08, la + lb - 1e-3); n.normalize();
        const ca = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1), m = pole.clone().sub(Sh); m.addScaledVector(n, -m.dot(n)).normalize();
        const arm = g.T.clone().sub(V(Sh, 1, n, la * ca, m, la * Math.sqrt(1 - ca * ca)));
        th_ = lerp(th_, clamp(Math.atan2(arm.dot(u), Math.max(arm.dot(f), 0.02)) + A.ext, A.lo, A.hi), 0.6);
      }
      g = Wf(th_);
      return { K: bar, T: g.T, pole, fing: new THREE.Vector3(0, 0, -1).applyQuaternion(g.q), palm: new THREE.Vector3(0, -1, 0).applyQuaternion(g.q), mix: { bar: 1 - c.rim, rim: c.rim }, close: c.close };
    };
    R = side('Right', 'r', o.climb.hR, L.rS, 1); Lf = side('Left', 'l', o.climb.hL, L.lS, -1);
    wR = wL = o.climbW ?? 1;                       // letting go at the bottom: the arms and legs ease from the irons back to the body's own pose
  } else if (don) {
    spin = sc.spin; const slW = rifleW;       // from the rifle into the clip's own arms, and back
    R = blendSide(rifleR, sc.R, 1 - slW); Lf = blendSide(rifleL, sc.L, 1 - slW); wR = lerp(sc.R.w, 1, slW); wL = lerp(sc.L.w, 1, slW);
  } else if (o.sling) {       // to or from his back the right hand only carries the rifle: the wrist stays in line with the forearm, and lets go before the arm would have to reach behind
    wL = 1 - span(o.sling, 0, 0.35); wR = 1 - span(o.sling, 0.6, 0.92);
    const el = V(L.rS, 1, rifleR.pole.clone().sub(L.rS).normalize(), r.rA);
    R = { ...rifleR, fing: rifleR.fing.clone().normalize().lerp(rifleR.K.clone().sub(el).normalize(), 0.85 * smooth(o.sling / 0.25)).normalize() };
  }
  if (cw && !don) {       // the clip has the arms; only what would go into the ground is lifted out of it
    const g = cw.ground || (() => 0), e = o.mode === 'rifle' ? 1 - cwW : 0; wR = R === rifleR ? e * wR : 0; wL = e * wL;
    for (const [k2, kx] of [['r', 1], ['l', -1]]) {
      const el = PW(r[k2 + 'Fore']), wr = PW(r[k2 + 'Hand']), ge = g(el.x, el.z) + 0.045, gw = g(wr.x, wr.z) + 0.04; void kx;
      if (cwW > 0.5 && (el.y < ge || wr.y < gw)) { const T = wr.clone(), P2 = el.clone(); T.y = Math.max(T.y, gw); P2.y = Math.max(P2.y, ge) + 0.02; const hq = r[k2 + 'Hand'].getWorldQuaternion(new THREE.Quaternion()); solveLimb(off.limbs, k2 + 'arm', T, P2, { hq }); }
    }
    const stroke = cw.stroke, at = stroke?.at;
    const limb = (k2, kx) => {
      const q = limbAt(stroke.ph, STROKE.arm, kx > 0 ? 0 : 0.5), T = at(q.z, kx * (STROKE.arm.dx + 0.05 * q.air)), gy = T.y, S0 = PW(r[k2 + 'Arm']), fl = at(q.z + 0.12, 0).sub(at(q.z, 0)).setY(0).normalize(), out = new THREE.Vector3().crossVectors(fl, W).multiplyScalar(kx);
      T.y = gy + 0.052 + STROKE.arm.lift * q.air; const d = T.clone().sub(S0), m = r[k2 + 'A'] + r[k2 + 'B'] - 0.015; if (d.length() > m) { const h = Math.sqrt(Math.max(0.01, m * m - d.y * d.y)); d.y = 0; d.setLength(h); T.x = S0.x + d.x; T.z = S0.z + d.z; }      // as far as the arm goes, no farther
      const el = midJoint(S0, T, r[k2 + 'A'], r[k2 + 'B'], V(out, 1, W, -0.25, fl, -0.8), gy + 0.06 + 0.09 * q.air);
      const fing = V(fl, 1, out, -0.35 + 0.5 * q.k, W, 0.22 * q.air - 0.1 * (1 - q.air));
      return { K: T, T, pole: el, fing, palm: V(W, -1, out, -0.25 * (1 - q.air)), mix: { open: 0.55 + 0.25 * q.air, bar: 0.45 - 0.25 * q.air }, close: null };
    };
    if (stroke && stroke.w > 0.001) { R = limb('r', 1); Lf = limb('l', -1); wR = wL = stroke.w; }
    else { R = { ...R, mix: { open: 0.7, bar: 0.3 } }; Lf = { ...Lf, mix: { open: 0.7, bar: 0.3 } }; }
  }
  for (const [S, k2, A, w] of [['Right', 'r', R, wR], ['Left', 'l', Lf, wL]]) {
    const H = off.hands[S], hand = r[k2 + 'Hand'], fore = r[k2 + 'Fore'];
    const hq = (fg, pl_) => { const z = fg.clone().normalize().negate(), y = pl_.clone().negate().addScaledVector(z, pl_.dot(z)).normalize(); return basisQ(new THREE.Vector3().crossVectors(y, z), y, z); };
    let T = A.T ? A.T.clone() : A.K.clone().sub(H.mcp.clone().applyQuaternion(hq(A.fing, A.palm))), pole_ = A.pole, sw = w;
    if (climbing && w < 1) {          // letting go: the wrist travels in a straight eased line from the iron to where the body's own pose has it
      if (w > 0.001) { T = PW(r[k2 + 'Hand']).lerp(T, w); pole_ = PW(r[k2 + 'Fore']).lerp(A.pole, w); sw = fadeOut(w); }
    }
    const pm = off.palm[S], wantQ = (() => { const a_ = new THREE.Vector3(0, 1, 0), b_ = pm.clone().addScaledVector(a_, -pm.dot(a_)).normalize(), A_ = A.fing.clone().normalize(), B_ = A.palm.clone().addScaledVector(A_, -A.palm.dot(A_)).normalize(); return basisQ(A_, B_, new THREE.Vector3().crossVectors(A_, B_)).multiply(basisQ(a_, b_, new THREE.Vector3().crossVectors(a_, b_)).invert()); })();
    if (w > 0.001 && !cw) shrug(off.limbs, k2, T, u, f, w);
    solveLimb(off.limbs, k2 + 'arm', T, pole_, { w: climbing ? sw : w, hq: wantQ, free: climbing ? 0.35 : don ? 0.5 : cw ? 0.25 : 0.8, down: V(u, -1) });
    off.ease[k2](dt, cut);
    const wq = hand.getWorldQuaternion(new THREE.Quaternion());
    // the gloved hand on the wrist, oriented as the bone is
    H.obj.position.copy(PW(hand)); H.obj.quaternion.copy(hq(new THREE.Vector3(0, 1, 0).applyQuaternion(wq), off.palm[S].clone().applyQuaternion(wq)));
    H.sleeve(PW(fore).sub(H.obj.position));
    const m = mixOf(A), mx = {}; for (const n in m) mx[n] = m[n] * w; mx.open = (mx.open || 0) + (1 - w) * (cw ? 0.6 : 1); if (cw) mx.bar = (mx.bar || 0) + (1 - w) * 0.4;
    H.apply(mx, A.close ?? null); H.obj.updateMatrixWorld(true);
    hand.scale.setScalar(0.001);                // his own hand folds away into the cuff
  }
  if (climbing) for (const [k2, T, kx, air] of [['r', o.climb.fR, 1, o.climb.aR || 0], ['l', o.climb.fL, -1, o.climb.aL || 0]]) {
    const hip = PW(r[k2 + 'Up']), lw = o.legW ?? o.climbW ?? 1;
    // the arch on the iron, the heel just behind it, the sole level (a little heel-down under the weight); on its way down the toe feels for the next one
    const pt = 0.07 - 0.42 * air, toe = V(f, Math.cos(pt), u, Math.sin(pt), s, 0.12 * kx).normalize(), top = V(u, Math.cos(pt), f, -Math.sin(pt));
    let tgt = V(T, 1, u, 0.012, top, off.limbs[k2 + 'sole'].h, toe, -0.062), pole_ = V(hip, 1, f, 0.4, s, 0.3 * kx, u, -0.1), sw = lw;
    if (lw < 1 && lw > 0.001) {        // the same for the boots: a straight eased line down onto the floor, a small arc while the foot is off the iron
      const arc = 0.05 * Math.sin(Math.PI * lw);
      tgt = PW(r[k2 + 'Foot']).lerp(tgt, lw).addScaledVector(u, arc); pole_ = PW(r[k2 + 'Leg']).lerp(pole_, lw); sw = fadeOut(lw);
    }
    if (lw > 0.001) {
      solveLimb(off.limbs, k2 + 'leg', tgt, pole_, { w: sw });
    }
    setSole(off.limbs, k2, toe, top, lw, 1.0);
  }
  if (cw?.stroke && cw.stroke.w > 0.001) for (const [k2, kx] of [['r', 1], ['l', -1]]) {        // the knees: drawn up flat along the floor beside him, then pushing him off the edge of the boot
    const st = cw.stroke, q = limbAt(st.ph, STROKE.leg, kx > 0 ? 0.5 : 0), S0 = PW(r[k2 + 'Up']), drawn = clamp((q.z + 0.85) / 0.32, 0, 1), T = st.at(q.z, kx * (STROKE.leg.dx + 0.04 * q.air)), gy = T.y;
    const fl = st.at(q.z + 0.12, 0).sub(st.at(q.z, 0)).setY(0).normalize(), out = new THREE.Vector3().crossVectors(fl, W).multiplyScalar(kx);
    T.y = gy + 0.085 + STROKE.leg.lift * q.air; const d = T.clone().sub(S0), m = r[k2 + 'U'] + r[k2 + 'L'] - 0.012; if (d.length() > m) T.copy(S0).addScaledVector(d.normalize(), m);
    const kn = midJoint(S0, T, r[k2 + 'U'], r[k2 + 'L'], V(out, 1, W, -0.2, fl, 0.4), gy + 0.075 + 0.02 * q.air);
    solveLimb(off.limbs, k2 + 'leg', T, kn, { w: st.w });
    pointBone(r[k2 + 'Foot'], V(fl, -0.75 + 0.35 * drawn, out, 0.25 + 0.6 * drawn, W, -0.42 + 0.2 * drawn).normalize(), st.w);
  }
  off.ease.rl(dt, cut); off.ease.ll(dt, cut);
  off.root.updateMatrixWorld(true);

  /* valve block, hoses, the dosing valve, the sling */
  off.unit.updateWorldMatrix(true, false);
  const uP = PW(off.unit);
  off.hoses.forEach((hs, i) => {
    hs.visible = !(off.fpv && cw && cwW > 0.6);          // lying down they would hang a hand in front of the eyes
    const k3 = i ? 1 : -1, S = i ? L.rS : L.lS;               // 0 = his left
    const a = off.block.localToWorld(new THREE.Vector3(-0.048 * k3, 0, 0)), a1 = off.block.localToWorld(new THREE.Vector3(-0.11 * k3, -0.012, 0.0));
    const over = V(S, 1, s, -0.055 * k3, u, 0.125, f, 0.02), front = V(L.C, 1, s, 0.15 * k3, u, 0.05, f, 0.19), slack = clamp((a.y - front.y) / 0.25, -1, 1);
    layHose(hs, [a, a1, front.addScaledVector(s, 0.03 * k3 * (1 - slack)), over, off.unit.localToWorld(new THREE.Vector3(-0.095 * k3, 0.315, 0.012)), off.unit.localToWorld(new THREE.Vector3(-0.095 * k3, 0.258, -0.015))]);
  });
  off.wheel.position.copy(wheelAt(L)); off.wheel.quaternion.copy(basisQ(s.clone().negate(), u, f)); off.wheel.userData.spin.rotation.y = spin;
  off.wheel.userData.needle.rotation.y = NEEDLE0 + (-225 + clamp(off.o2, 0, 250) / 250 * 270) * Math.PI / 180 * NEEDLE_DIR;
  // the sling: front swivel → over the right shoulder → butt (only the outside camera sees it)
  off.sling.visible = !off.fpv;
  if (off.sling.visible) {
    const fr = G.localToWorld(new THREE.Vector3(0, -0.05, 0.4)), re = G.localToWorld(new THREE.Vector3(0, -0.035, -0.36)), sh = V(L.rS, 1, u, 0.085, s, -0.03, f, -0.015);
    off.sling.userData.lay([fr, V(fr.clone().lerp(sh, 0.5), 1, s, -0.03, f, 0.04), sh, V(re.clone().lerp(sh, 0.5), 1, s, -0.03, f, -0.07), re]);
  }
  // first person: fold head and neck away (after everything that measured them); the buddy under his hood has no head of his own
  off.cap.visible = !off.fpv; if (off.face) off.face.worn.s.visible = !off.fpv && !o.headOff;
  if (off.fpv || o.headOff) { r.neck.scale.setScalar(0.001); r.neck.updateMatrixWorld(true); }
  return L;
}
