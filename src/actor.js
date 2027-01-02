// Leopoldovská vzbura — a whole man for the film scenes: the bust (src/lipsync.js) on a dressed, posable body
// (models/bodies/<id>.glb, blender/actor_body.py: MPFB man in a suit, Mixamo bones, both men 1.80 m).
//
//   const a = await loadActor(BASE, 'meciar');  scene.add(a.root);     // feet on y = 0, facing +z, metres
//   a.pose.look = new Vector3(…);  a.pose.handR = { pos, dir, palm, grip: 'point' };  a.update(dt);
//   seated: a.pose.sit = 1: the feet stay at the root, the hips go SEAT_BACK behind it → the seat's centre belongs at local z = −0.42
//   a.grip.L / R: in the palm; +y along the fingers, +z out of the palm, +x = y × z
//
// Everything is computed in the actor's own space with D = a bone's rotation away from the rest pose (model axes), then
// written to the bones: world = D · rest.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadBust } from './lipsync.js';
import { tieGLSL, tieUniforms } from './bust_suit.js';
import { dress } from './actor_tailor.js';
import { solveReach, clampHand } from './hand_rules.js';
import { makeMotion, makeManner, WAYS } from './actor_motion.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const clamp = THREE.MathUtils.clamp, sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), D2R = Math.PI / 180;
export const SEAT_BACK = 0.42;
const ZC = -0.064;                                              // the neck's axis in the bust's space (as in bust_suit.js)
const LOOKS = {
  // drop: the bust's eyes above (+) / below (−) the body's own eye line; stripe: a chalk stripe every 1.6 cm
  meciar: { dy: -0.027, dz: -0.016, level: [-0.035, 0.02], wool: [68, 70, 77], stripe: [132, 133, 138], tie: '#3a1a18', dots: '#7a4a3c' },
  langos: { dy: -0.005, dz: -0.016, wool: [98, 91, 84], tie: '#1f2026', dots: null },
  // his suit of the first months: near black, plain, the striped tie (models/busts/havel.json look.suit, one place for the bust and the body); hunch: the round back he carried (rad, hips → chest); square: his shoulders held up (rad: the clips let them droop), pad: the jacket's shoulder pads (m); hem: his famous short trousers, the hem's height above the floor (m)
  havel: { dy: -0.005, dz: -0.016, wool: [41, 40, 43], tie: '#8a8c95', dots: null, hunch: 0.08, square: 0.05, pad: 0.013, hem: 0.165 },
  carnogursky: { dy: -0.005, dz: -0.016, wool: [62, 64, 72], tie: '#2a2f44', dots: null },
  cic: { dy: -0.005, dz: -0.016, wool: [74, 72, 70], tie: '#4a2024', dots: '#8a6a50' },
  hoffman: { dy: -0.005, dz: -0.016, wool: [30, 33, 42], tie: null, open: 1 },
  lobodas: { dy: -0.005, dz: -0.016, wool: [70, 66, 62], tie: '#27352f', dots: null },
};
// finger curls (rad) per joint: index, middle, ring, little; thumb
const GRIPS = {
  relaxed: [[0.22, 0.32, 0.2], [0.3, 0.4, 0.25], [0.36, 0.45, 0.28], [0.42, 0.46, 0.3], [0.1, 0.12, 0.1]],
  flat: [[0.0, 0.05, 0.03], [0.0, 0.05, 0.03], [0.02, 0.06, 0.03], [0.05, 0.08, 0.05], [0, 0.02, 0.02]],
  fist: [[1.25, 1.55, 0.95], [1.3, 1.55, 0.95], [1.32, 1.55, 0.95], [1.35, 1.5, 0.95], [0.45, 0.6, 0.6]],
  point: [[0.05, 0.08, 0.05], [1.15, 1.5, 0.9], [1.25, 1.5, 0.9], [1.3, 1.45, 0.9], [0.4, 0.55, 0.5]],
  // (a sixth number: how far the thumb is set against the fingers, behind a guitar's neck)
  // a guitar: the picking hand (loose, the thumb and the first finger together) and the shapes of the fretting hand
  strum: [[0.62, 0.7, 0.35], [0.5, 0.6, 0.35], [0.46, 0.55, 0.32], [0.42, 0.5, 0.3], [0.32, 0.3, 0.2]],
  fret: [[0.75, 1.0, 0.75], [0.75, 1.0, 0.75], [0.6, 0.8, 0.6], [0.5, 0.7, 0.5], [0.15, 0.2, 0.25], 1],
  fretE: [[0.45, 0.6, 0.4], [0.85, 1.15, 0.8], [0.8, 1.15, 0.8], [0.45, 0.6, 0.4], [0.15, 0.2, 0.25], 1],
  fretC: [[0.7, 1.2, 0.95], [0.8, 1.1, 0.8], [0.9, 1.05, 0.65], [0.45, 0.6, 0.4], [0.15, 0.2, 0.25], 1],
  fretG: [[0.85, 1.05, 0.7], [0.95, 0.95, 0.6], [0.7, 1.25, 1.0], [0.75, 1.3, 0.95], [0.15, 0.25, 0.3], 1],
  fretD: [[0.7, 1.2, 0.95], [0.72, 1.25, 1.0], [0.75, 1.2, 0.9], [0.4, 0.55, 0.4], [0.15, 0.2, 0.25], 1],
  fretB: [[0.35, 0.35, 0.2], [0.75, 1.15, 0.85], [0.85, 1.1, 0.8], [0.9, 1.1, 0.75], [0.1, 0.15, 0.2], 1],
  hold: [[0.62, 0.8, 0.45], [0.7, 0.85, 0.5], [0.75, 0.9, 0.5], [0.8, 0.9, 0.5], [0.3, 0.3, 0.25]],
};
const HUNCH = { Spine: 0.12, Spine1: 0.4, Spine2: 0.48 };
const FING = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'];

const gltf = new GLTFLoader(), texl = new THREE.TextureLoader(), texc = {};
const tex = (url, srgb) => (texc[url] ??= texl.loadAsync(url).then((t) => { t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }));

/** Worsted cloth, plain or with a chalk stripe, 8 cm tile. */
function woolCloth(base, stripe, N = 1024) {
  const c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'), I = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const tw = 0.5 + 0.5 * Math.sin(((i + j) / N) * Math.PI * 2 * 128), k = 0.86 + 0.14 * tw + (Math.random() - 0.5) * 0.24, o = (j * N + i) * 4;
    const e = N / 5, xs = i % e, d = Math.min(xs, e - xs), st = stripe ? 0.75 * Math.exp(-d * d / 26) * (0.8 + 0.2 * Math.sin(j * 0.6)) : 0;
    for (let q = 0; q < 3; q++) I.data[o + q] = (base[q] * (1 - st) + (stripe?.[q] || 0) * st) * k; I.data[o + 3] = 255;
  }
  x.putImageData(I, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// critically damped spring for a number / a vector
const spring = (x = 0) => ({ x, v: 0 }), springV = (p) => ({ p: p.clone(), v: V() });
function go(s, to, w, dt) { const e = Math.exp(-w * dt), d = s.x - to, t = (s.v + w * d) * dt; s.v = (s.v - w * t) * e; s.x = to + (d + t) * e; return s.x; }
const _d = V(), _t = V();
function goV(s, to, w, dt) { const e = Math.exp(-w * dt); _d.subVectors(s.p, to); _t.copy(s.v).addScaledVector(_d, w).multiplyScalar(dt); s.v.addScaledVector(_t, -w).multiplyScalar(e); s.p.copy(to).addScaledVector(_d.add(_t), e); return s.p; }
/** A turn on a spring (as goV for a place). The hand's direction and its palm used to run on two springs of their own: turning it over they passed through nothing, and the hand was the other way round in one frame. */
function goQ(s, to, w, h) {
  const d = to.clone().multiply(s.q.clone().invert()); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w); const l = Math.hypot(d.x, d.y, d.z), e = V(d.x, d.y, d.z).multiplyScalar(l > 1e-7 ? 2 * Math.atan2(l, d.w) / l : 2);
  // critically damped, exact for any step: the rest of the way is x(t) = (e + (v' ) t) exp(-w t)
  const k = Math.exp(-w * h), c = s.v.clone().negate().addScaledVector(e, w), left = e.clone().addScaledVector(c, h).multiplyScalar(k); s.v.copy(left).multiplyScalar(w).addScaledVector(c, -k); const go = e.sub(left), a = go.length();
  if (a > 1e-7) s.q.premultiply(Q().setFromAxisAngle(go.divideScalar(a), a)).normalize(); return s.q;
}
/** b.D part of the way (w) toward m. Two poses half a turn apart have two ways between them, and slerp takes the shorter one anew each frame: the hand jumped from one to the other. He keeps to the way he took, until it is clearly the longer one. */
function partway(b, m, w) {
  const d = m.clone().multiply(b.D.clone().invert()), o = b.way; if (o ? d.dot(o) < 0 : d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w); if (d.w < -0.6) d.set(-d.x, -d.y, -d.z, -d.w); b.way = d.clone();
  const l = Math.hypot(d.x, d.y, d.z); if (l > 1e-6) b.D.premultiply(Q().setFromAxisAngle(V(d.x / l, d.y / l, d.z / l), 2 * Math.atan2(l, d.w) * w)); }
const axisQ = (a, r) => Q().setFromAxisAngle(a, r);
/** The rotation taking the frame (y0, z0-ish) to (y1, z1-ish). */
function frameQ(y0, z0, y1, z1) {
  const B = (y, z) => { const a = y.clone().normalize(), c = z.clone().addScaledVector(a, -z.dot(a)).normalize(), x = V().crossVectors(a, c); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, a, c)); };
  return B(y1, z1).multiply(B(y0, z0).invert());
}
/** The twist of q about the unit axis a (rad, −π…π). */
function twistAngle(q, a) { const d = q.x * a.x + q.y * a.y + q.z * a.z; let t = 2 * Math.atan2(d, q.w); if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; return t; }

export async function loadActor(BASE, id, opts = {}) {
  const K = { ...LOOKS[id], ...opts };                          // opts.wear: other clothes than his usual ones (Mečiar's 'coat')
  const [bust, g, hands, shoes, shade, tieMask] = await Promise.all([loadBust(BASE, id), gltf.loadAsync(BASE + `models/bodies/${id}${opts.wear ? '_' + opts.wear : ''}.glb`),
    tex(BASE + 'models/bodies/hands.jpg', true), tex(BASE + 'models/bodies/shoes.jpg', true), tex(BASE + 'models/bodies/cloth_shade.jpg', false), tex(BASE + 'models/bodies/tie_mask.jpg', false)]);
  const root = new THREE.Group(); root.name = 'Actor_' + id; root.add(g.scene); root.updateMatrixWorld(true);

  // ── the bones' rest pose
  const B = {}, order = []; let eye = V(0, 1.69, 0.13), made = '', but0 = null;
  g.scene.traverse((o) => { const u = o.userData; if (u.eye) eye = V(u.eye[0], u.eye[2], -u.eye[1]); if (u.tailored) { made = u.tailored; but0 = V(u.button[0], u.button[2], -u.button[1]); }   // made: clothes sewn for him (actor_tailor.js)
    if (!o.isBone) return; const n = o.name.replace(/^mixamorig:?/, ''), par = o.parent.isBone ? o.parent.name.replace(/^mixamorig:?/, '') : null;
    const b = { n, o, par, q0: o.getWorldQuaternion(Q()), p0: o.getWorldPosition(V()), D: Q(), p: V(), pq: o.parent.getWorldQuaternion(Q()) };
    b.lp = o.position.clone(); B[n] = b; order.push(b); });
  for (const b of order) b.P = b.par ? B[b.par] : null;
  B.Hips.pm = B.Hips.o.parent.matrixWorld.clone().invert();

  // ── the bust on the neck
  const old = bust.root.getObjectByName('Suit'); bust.root.remove(old);
  const E0 = eye.clone().add(V(0, K.dy, K.dz)), off = E0.clone().sub(V(0, bust.eyes.y, bust.eyes.z));   // bust space + off = body rest space
  off.x = 0; root.add(bust.root);
  const NP = V(0, -0.118, ZC).add(off);                          // the neck's pivot (rest)
  const uNeck = { value: new THREE.Matrix4(), ext: { value: 0 } };   // ext: the head tipped back against the chest (rad): the throat hollows
  neckSkin(bust, old, uNeck);

  // ── cloth, linen, leather, skin
  const suit = {}; old.traverse((o) => { if (o.isMesh && o.name) suit[o.name] ??= o.material; });
  const meshes = {}; g.scene.traverse((o) => { if (o.isMesh) { meshes[o.material.name] = o; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; } });
  shade.channel = 1;
  const two = (f) => ['Left', 'Right'].map(f), P0 = (n) => B[n].p0.clone(), but = V(0, 1.12, 0.2);
  { const A = meshes.Buttons.geometry.attributes.position, b = V(); let n = 0; for (let i = 0; i < A.count; i++) if (Math.abs(A.getX(i)) < 0.05 && A.getY(i) > 1.06) { b.x += A.getX(i); b.y += A.getY(i); b.z += A.getZ(i); n++; } if (n) but.copy(b.divideScalar(n)); if (but0) but.copy(but0); }
  const rig = { E: two((S) => P0(S + 'ForeArm')), Ea: two((S) => P0(S + 'Hand').sub(P0(S + 'ForeArm')).normalize()), K: two((S) => P0(S + 'Leg')), Ka: two((S) => P0(S + 'Foot').sub(P0(S + 'Leg')).normalize()),
    A: two((S) => P0(S + 'Arm').add(V(-Math.sign(P0(S + 'Arm').x) * 0.012, -0.105, 0))), but };
  const sewn = made ? dress(made, meshes, old, folds(rig)) : null, wool = sewn?.wool ?? woolMat(suit.Jacket, K, shade, rig); if (sewn) root.add(sewn.neck);
  if (!made) meshes.Jacket.material = meshes.Trousers.material = wool;
  if (!made) meshes.Shirt.material = linen(suit.NeckBand, suit.Tie, K.tie, tieMask, K.dots, bust.info.look?.suit?.stripes, K.open);
  meshes.Buttons.geometry = roundButtons(meshes.Buttons.geometry); meshes.Buttons.material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.5 }); if (sewn) meshes.Buttons.material.color.copy(sewn.button);
  meshes.Shoes.material = new THREE.MeshPhysicalMaterial({ map: shoes, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.35 });
  if (K.hem) { shortTrousers(meshes.Trousers, B, K.hem); wool.userData.U.uBreak.value = 0.12; socks(meshes.Shoes, B, K.hem); }
  const handMat = meshes.Hands.material = handSkin(bust.skin, bust.info.landmarks, hands);
  if (!made) { fitCollar(old, meshes, off); padShoulders(meshes.Jacket, B, K.pad); liftLapels(meshes.Jacket.geometry, but.y); seatStill(meshes.Jacket); for (const m of [meshes.Jacket, meshes.Shirt]) evenChest(m); }

  // ── what the solver needs of the rest pose
  const arm = {}, leg = {}, grip = {}, fingers = [];
  for (const S of ['Left', 'Right']) {
    const s = S[0], sg = s === 'L' ? 1 : -1, sh = B[S + 'Shoulder'], up = B[S + 'Arm'], fo = B[S + 'ForeArm'], ha = B[S + 'Hand'];
    const mid = B[S + 'HandMiddle1'].p0, ix = B[S + 'HandIndex1'].p0, pk = B[S + 'HandPinky1'].p0;
    const dir = mid.clone().sub(ha.p0).normalize(), palm = V().crossVectors(ix.clone().sub(ha.p0), pk.clone().sub(ha.p0)).multiplyScalar(-sg); palm.addScaledVector(dir, -palm.dot(dir)).normalize();
    const u0 = fo.p0.clone().sub(up.p0), f0 = ha.p0.clone().sub(fo.p0), hinge = V().crossVectors(u0, f0).normalize();
    arm[s] = { S, sg, sh, up, fo, ha, La: u0.length(), Lb: f0.length(), u0: u0.normalize(), f0: f0.normalize(), hinge, dir, palm,
      c: mid.clone().sub(ha.p0).multiplyScalar(0.72).addScaledVector(palm, 0.014),   // the palm's centre, from the wrist
      pos: springV(V(sg * 0.25, 0.8, 0.05)), d: springV(V(0, -1, 0)), n: springV(V(-sg, 0, 0)), curl: GRIPS.relaxed.map((a) => a.map((v) => spring(v))), raise: spring(), fwd: spring(), opp: spring() };
    grip[s] = new THREE.Object3D(); grip[s].name = 'grip' + s; root.add(grip[s]);
    FING.forEach((F, k) => { for (let j = 1; j <= 3; j++) { const b = B[S + 'Hand' + F + j]; if (!b) continue;
      const nx = B[S + 'Hand' + F + (j + 1)], fd = (nx ? nx.p0.clone().sub(b.p0) : b.p0.clone().sub(b.P.p0)).normalize();
      const into = k === 4 ? palm.clone().multiplyScalar(0.55).add(pk.clone().sub(ix).normalize()) : palm;   // the thumb closes across the palm
      const ad = k === 4 && j === 1 ? V().crossVectors(fd, dir).normalize() : null;
      fingers.push({ b, ad, s, th: k === 4, op: ad ? Q().setFromUnitVectors(fd, dir.clone().multiplyScalar(-0.19).addScaledVector(palm, 0.8).addScaledVector(ix.clone().sub(pk).normalize(), 0.47).normalize()) : null, opp: arm[s].opp, ax: V().crossVectors(fd, into).normalize(), c: arm[s].curl[k][j - 1] }); } });
    const ul = B[S + 'UpLeg'], kn = B[S + 'Leg'], ft = B[S + 'Foot'];
    leg[s] = { sg, ul, kn, ft, La: kn.p0.distanceTo(ul.p0), Lb: ft.p0.distanceTo(kn.p0), u0: kn.p0.clone().sub(ul.p0).normalize(), f0: ft.p0.clone().sub(kn.p0).normalize() };
  }
  // ── how big he is in his clothes, by height (2 cm steps): the arms keep out of it. Superellipse: half width a, half depth b round the middle c
  const GY0 = 0.8, GN = 34, girth = meshes.Jacket ? (() => { const g = meshes.Jacket.geometry, P = g.attributes.position, I = g.attributes.skinIndex, W = g.attributes.skinWeight, armB = meshes.Jacket.skeleton.bones.map((o) => /Arm|Hand/.test(o.name)), G = Array.from({ length: GN }, () => [0, -9, 9]);
    for (let i = 0; i < P.count; i++) { let w = 0; for (let k = 0; k < 4; k++) if (armB[I.getComponent(i, k)]) w += W.getComponent(i, k); const j = Math.round((P.getY(i) - GY0) / 0.02); if (w > 0.12 || j < 0 || j >= GN) continue; const q = G[j]; q[0] = Math.max(q[0], Math.abs(P.getX(i))); q[1] = Math.max(q[1], P.getZ(i)); q[2] = Math.min(q[2], P.getZ(i)); }
    const first = G.findIndex((q) => q[0] > 0.1); for (let j = first - 1; j >= 0; j--) G[j] = G[j + 1]; for (let j = 1; j < GN; j++) if (G[j][0] < 0.1) G[j] = G[j - 1]; return G.map(([a, f, b]) => [a, (f - b) / 2, (f + b) / 2]); })() : null;
  // (rest: hands clasped behind him lie on the cloth of his back, they aren't held off it)
  /** The way out of the clothed body for a round thing of radius r at p (his space) → out; its length is 0 when it is clear */
  const _ph = V(), _pc = V(), _gq = Q(); function clearOf(p, r, out) {
    const H = B.Hips; _ph.copy(p).sub(H.p).applyQuaternion(_gq.copy(H.D).invert()).add(H.p0); _pc.copy(p).sub(chest.p).applyQuaternion(_gq.copy(chest.D).invert()).add(T0.p0); const w = sm(1.0, 1.3, _pc.y); _ph.lerp(_pc, w); out.set(0, 0, 0);
    const y = clamp((_ph.y - GY0) / 0.02, 0, GN - 1.001), j = Math.floor(y), t = y - j, m = (k) => girth[j][k] * (1 - t) + girth[j + 1][k] * t, z = _ph.z - m(2), rest = made ? 0 : 0.036 * sm(0.04, 0.12, -z) * (1 - sm(0.12, 0.2, Math.abs(_ph.x))), a = m(0) + r, b = m(1) + r - rest, f = Math.pow(Math.pow(Math.abs(_ph.x) / a, 2.5) + Math.pow(Math.abs(z) / b, 2.5), 0.4), low = sm(GY0 - 0.06, GY0 + 0.02, _ph.y); if (f >= 1 || low <= 0) return out;
    const e = Math.min(1 / Math.max(f, 0.3) - 1, 1.2) * low; return out.set(_ph.x * e, 0, z * e).applyQuaternion(_gq.copy(H.D).slerp(chest.D, w)); }
  const _o = V(), _c = V(), _best = V(), _arm = V(), _rq = Q(), FAT = made === 'coat' ? 0.012 : 0;
  /** The arm out of the body: the elbow by the shoulder, the forearm and the hand more by the elbow. k: how much of it */
  function armOut(A, k) {
    const turn = (list, from, d, w) => { _arm.copy(_c).sub(from); const l2 = Math.max(_arm.lengthSq(), 0.01); _arm.cross(d).multiplyScalar(w / l2); const an = _arm.length(); if (an < 1e-5) return; _rq.setFromAxisAngle(_arm.multiplyScalar(1 / an), Math.min(an, 0.5)); for (const b of list) b.D.premultiply(_rq); };
    for (let it = 0; it < 6; it++) { fk(A.fo); fk(A.ha); let hit = false;
      if (clearOf(A.fo.p, 0.048 + FAT, _o).lengthSq() > 1e-6) { _c.copy(A.fo.p); turn([A.up, A.fo, A.ha], A.up.p, _o, 0.9 * k); fk(A.fo); fk(A.ha); hit = true; }
      let deep = 0; for (const [t, r] of [[0.55, 0.05 + FAT], [0.95, 0.046 + FAT], [1.35, 0.03], [1.65, 0.02]]) { if (t <= 1) _ph2.copy(A.fo.p).lerp(A.ha.p, t); else _ph2.copy(A.dir).applyQuaternion(A.ha.D).multiplyScalar((t - 1) * 0.27).add(A.ha.p); clearOf(_ph2, r, _o); if (_o.lengthSq() > deep) { deep = _o.lengthSq(); _best.copy(_o); _at.copy(_ph2); } }
      if (deep > 1e-6) { hit = true; _c.copy(_at); turn([A.fo, A.ha], A.fo.p, _best, 0.6 * k); turn([A.up, A.fo, A.ha], A.up.p, _best, 0.35 * k); }
      if (!hit) break; }
    fk(A.fo); fk(A.ha);
  }
  // the push comes and goes over a few frames: a hand on its way behind his back passes his flank, where the way out flips from front to back
  const _dq = Q(), _hq = Q(); function easeOut(A, k, dt) {
    const L = [A.up, A.fo, A.ha]; A.was ??= L.map(() => Q()); A.off ??= L.map(() => Q()); L.forEach((b, i) => A.was[i].copy(b.D)); armOut(A, k); const e = first ? 1 : 1 - Math.exp(-14 * dt);
    L.forEach((b, i) => { _dq.copy(b.D).multiply(_hq.copy(A.was[i]).invert()); A.off[i].slerp(_dq, e); b.D.copy(A.was[i]).premultiply(A.off[i]); }); fk(A.fo); fk(A.ha); }
  const _ph2 = V(), _at = V();
  const skipFinger = new Set(fingers.map((f) => f.b.n));

  const pose = { sit: 0, seatH: 0.46, lean: 0, twist: 0, sway: 0, shrug: 0, headYaw: 0, headPitch: 0, headRoll: 0, look: null, lookW: 1, handL: null, handR: null, breath: 1, live: 0 };
  // generated motion under the solver (a.live()): how much of it the hips, legs and trunk take, the arms where no hand is told where to be, and the head
  let motion = null, manner = null; const mw = { w: spring(), L: spring(), R: spring(), look: spring(1) }, mD = (n) => motion?.D[n];
  const sp = {}; for (const k of ['sit', 'lean', 'twist', 'sway', 'shrug', 'hy', 'hp', 'hr', 'reach', 'turn']) sp[k] = spring();
  const bendA = { L: 0, R: 0 }, bendL = { L: 0, R: 0 }, short = { L: -1, R: -1 }, chest = { D: Q(), p: V() }, T0 = B.Spine2; let time = Math.random() * 20, first = true;
  const Mh = new THREE.Matrix4(), Mc = new THREE.Matrix4(), one = V(1, 1, 1);

  const fk = (b) => { const P = b.P; b.p.copy(b.p0).sub(P.p0).applyQuaternion(P.D).add(P.p); };
  /** Two bones from S toward T, bending to the pole; D for both. up0/fo0 = rest directions. → the end's reached point */
  function limb(A, B2, La, Lb, u0, f0, T, pole, base) {
    const S = A.p, n = T.clone().sub(S); let d = n.length(); n.divideScalar(d || 1); d = clamp(d, Math.abs(La - Lb) + 0.02, (La + Lb) * 0.998);
    const ca = clamp((La * La + d * d - Lb * Lb) / (2 * La * d), -1, 1), sa = Math.sqrt(1 - ca * ca), m = pole.clone().addScaledVector(n, -pole.dot(n)).normalize();
    const el = S.clone().addScaledVector(n, La * ca).addScaledVector(m, La * sa), end = S.clone().addScaledVector(n, d);
    const ud = el.clone().sub(S).normalize(), fd = end.clone().sub(el).normalize();
    A.D.copy(Q().setFromUnitVectors(u0.clone().applyQuaternion(base), ud).multiply(base));
    return { ud, fd, m };
  }

  function update(dt) {
    dt = Math.min(dt, 0.1); time += dt; const snap = first; first = false; const W = snap ? 1e3 : 1, h = snap ? 0.1 : dt;
    root.updateWorldMatrix(true, false);
    const P = pose, sit = go(sp.sit, P.sit, 3.2 * W, h), br = Math.sin(time * 1.5) * P.breath, idle = Math.sin(time * 0.43) * 0.6 + Math.sin(time * 0.71 + 2) * 0.4;
    if (motion) { manner?.update(dt); motion.update(dt); } const mk = motion ? go(mw.w, clamp(P.live, 0, 1) * (1 - sit), 3 * W, h) : 0, blend = (b, w) => { const m = mD(b.n); if (w > 1e-3 && m) partway(b, m, w); else b.way = null; };
    // where to look: yaw / pitch from the eyes, in the actor's space
    let ly = 0, lp = 0;
    if (P.look && P.lookW > 0) { const t = root.worldToLocal(_t.copy(P.look)).sub(bust.root.position.lengthSq() ? _d.set(0, bust.eyes.y, bust.eyes.z).applyMatrix4(bust.root.matrix) : E0); ly = Math.atan2(t.x, t.z) * P.lookW; lp = -Math.atan2(t.y, Math.hypot(t.x, t.z)) * P.lookW; }
    ly = clamp(ly, -1.5, 1.5); const share = ly * 0.28;
    const lack = Math.max(short.L, short.R), solo = short.L > -0.5 && short.R > -0.5 ? 0 : short.L > short.R ? -1 : 1;   // a hand that can't get there: the torso helps
    const rl = go(sp.reach, lack > -0.5 ? clamp(sp.reach.x + lack / 0.5, 0, 0.2 + 0.32 * (1 - sp.sit.x)) : 0, 5 * (snap ? 3 : 1), h), rt = go(sp.turn, lack > -0.5 ? clamp(rl * 0.7, 0, 0.3) * solo : 0, 5 * (snap ? 3 : 1), h);
    const lean = go(sp.lean, P.lean, 4 * W, h) + rl + br * 0.004 + idle * 0.004, twist = go(sp.twist, P.twist + share, 3.5 * W, h) + rt + idle * 0.008, sway = go(sp.sway, P.sway, 4 * W, h) + idle * 0.006;
    const shr = go(sp.shrug, P.shrug, 7 * W, h);
    // ── hips and spine
    const H = B.Hips, st = 1 - sit;
    H.D.copy(axisQ(Y, twist * 0.2 * st)).multiply(axisQ(X, lean * (0.66 - 0.2 * sit) - 0.1 * sit)).multiply(axisQ(Z, -sway * 0.3));
    const hj = 0.095, uy = B.LeftUpLeg.p0.y;                      // the hip joint above the seat
    H.p.copy(H.p0); H.p.y += (P.seatH + hj - uy) * sit - 0.012 * st; H.p.x += idle * 0.006 * st;
    H.p.z += -SEAT_BACK * sit - Math.sin(clamp(lean, -0.5, 1)) * 0.24 * st - 0.02 * st + (0.05 * Math.sin(Math.PI * sit));
    if (mk > 1e-3) { blend(H, mk); H.p.lerp(_mv.copy(H.p0).add(motion.hips), mk); H.p.x += idle * 0.004 * mk; }
    // the clips bend the middle of the back one way and the chest the other: the coat's front folded up by 4 cm into a step. The back is one even bow from the hips to the chest
    // hunch: most of it between the shoulder blades (HUNCH: each joint's share); hc: what has gathered up to this one
    let hc = 0; const hun = (K.hunch || 0) * (1 - 0.35 * sit);
    const seg = (n, l, t, s) => { const b = B[n], hb = hun * HUNCH[n]; hc += hb; fk(b); b.D.copy(b.P.D).multiply(axisQ(Y, t)).multiply(axisQ(X, l + hb)).multiply(axisQ(Z, -s)); if (mk > 1e-3) { const m = mD(n); if (m) b.D.slerp((n !== 'Spine2' && mD('Hips') && mD('Spine2') ? _mq.copy(mD('Hips')).slerp(mD('Spine2'), n === 'Spine' ? 0.33 : 0.67) : _mq.copy(m)).multiply(axisQ(X, (manner?.ways.lean ?? 0) + l * 0.5 - br * 0.004 + hc)).multiply(axisQ(Y, share * 0.25)), mk); } };
    seg('Spine', lean * 0.16 + 0.06 * sit, twist * 0.25, sway * 0.25); seg('Spine1', lean * 0.08 + 0.03 * sit, twist * 0.3, sway * 0.25); seg('Spine2', lean * -0.02 - br * 0.006, twist * 0.25, sway * 0.2);
    chest.D.copy(T0.D); chest.p.copy(T0.p);
    // ── the head: level in the room, carried a little by the torso; the bust's neck bends into the collar
    const hy = go(sp.hy, clamp(ly + P.headYaw, twist - 0.95, twist + 0.95), 6 * W, h), hp = go(sp.hp, clamp(lp + P.headPitch, -0.5, 0.6), 6 * W, h), hr = go(sp.hr, P.headRoll, 5 * W, h);
    const hD = axisQ(Y, hy + idle * 0.01).multiply(axisQ(X, hp + lean * 0.2)).multiply(axisQ(Z, -hr - sway * 0.3)), mh = mk > 1e-3 && mD('Head'); if (mh) hD.slerp(_mq.copy(mh), mk * go(mw.look, P.look && P.lookW > 0 ? 0.22 : 0.85, 4 * W, h)); const rel = chest.D.clone().invert().multiply(hD);
    const an = 2 * Math.acos(clamp(Math.abs(rel.w), 0, 1)), lim = 0.98; if (an > lim) { hD.copy(chest.D).multiply(Q().slerp(rel, lim / an)); }
    const np = NP.clone().sub(T0.p0).applyQuaternion(chest.D).add(chest.p);
    Mc.compose(off.clone().sub(T0.p0).applyQuaternion(chest.D).add(chest.p), chest.D, one);
    if (sewn) { sewn.neck.matrix.copy(Mc); sewn.neck.matrixWorldNeedsUpdate = true; }
    const hpv = off.clone().sub(NP).applyQuaternion(hD).add(np); Mh.compose(hpv, hD, one);
    bust.root.position.copy(hpv); bust.root.quaternion.copy(hD); bust.root.updateMatrix();
    uNeck.ext.value = clamp(-2 * Math.asin(clamp(rel.x * Math.sign(rel.w || 1), -1, 1)), 0, 0.9);
    uNeck.value.copy(Mh).invert().multiply(Mc);
    // ── legs: the soles stay where they are
    for (const s of ['L', 'R']) { const L = leg[s]; fk(L.ul);
      const T = V(L.sg * (0.105 + 0.03 * sit), L.ft.p0.y, 0.012 + (s === 'L' ? 0.03 : -0.03) * (1 - 0.3 * sit)), toe = L.sg * (0.16 - 0.04 * sit);
      const max = (L.La + L.Lb) * 0.997; if (st > 0.5 && L.ul.p.distanceTo(T) > max) { /* the hip can't reach: the heel comes up a touch */ T.lerp(L.ul.p, 1 - max / L.ul.p.distanceTo(T)); }
      const r = limb(L.ul, L.kn, L.La, L.Lb, L.u0, L.f0, T, V(L.sg * (0.12 + 0.16 * sit), 0.1, 1), axisQ(Y, toe * 0.8 * st + twist * 0.05));
      L.kn.D.copy(Q().setFromUnitVectors(L.f0.clone().applyQuaternion(L.ul.D), r.fd)).multiply(L.ul.D); L.ft.D.copy(axisQ(Y, toe)); if (mk > 1e-3) { blend(L.ul, mk); blend(L.kn, mk); blend(L.ft, mk); r.ud.copy(L.u0).applyQuaternion(L.ul.D); r.fd.copy(L.f0).applyQuaternion(L.kn.D); }
      bendL[s] = clamp((1 - r.ud.dot(r.fd)) * 0.95, 0, 1); fk(L.kn); fk(L.ft);
      const tb = L.ft.o.children.find((c) => c.isBone); if (tb) { const b = B[tb.name.replace(/^mixamorig:?/, '')]; fk(b); b.D.copy(L.ft.D); blend(b, mk); } }
    if (sewn?.legs) [leg.L, leg.R].forEach((L, i) => [L.ul, L.kn, L.ft].forEach((b, j) => sewn.legs.value[i * 3 + j].copy(b.p)));
    // ── arms
    for (const s of ['L', 'R']) { const A = arm[s], hnd = P['hand' + s], ot = V(A.sg, 0, 0).applyQuaternion(chest.D), fw = V(0, 0, 1).applyQuaternion(chest.D);
      fk(A.sh); const sh0 = A.up.p0.clone().sub(T0.p0).applyQuaternion(chest.D).add(chest.p);
      let T, D, N, gr = hnd?.grip || 'relaxed', w = 7 * (hnd?.speed || 1) * (hnd?.ear && hnd.grip === 'hold' && hnd.elbow ? 1.4 : 1);
      if (hnd) { T = root.worldToLocal(hnd.pos.clone()); const iq = root.getWorldQuaternion(Q()).invert(); D = hnd.dir.clone().applyQuaternion(iq).normalize(); N = hnd.palm.clone().applyQuaternion(iq).normalize(); }
      else {
        const T1 = sh0.clone().addScaledVector(ot, 0.075).add(V(0, -0.635, 0.045 + (s === 'L' ? 0.02 : 0))).addScaledVector(fw, 0.02), D1 = V(-A.sg * 0.06, -1, 0.16), N1 = V(-A.sg, -0.05, -0.25);
        const L = leg[s], kn = L.kn.p, th = kn.clone().sub(L.ul.p).normalize(), T2 = kn.clone().addScaledVector(th, -0.12).add(V(-A.sg * 0.012, 0.088, 0)), D2 = th.clone().add(V(-A.sg * 0.3, -0.12, 0)), N2 = V(0, -1, -0.05);
        T = T1.lerp(T2, sm(0.3, 0.9, sit)); D = D1.lerp(D2, sm(0.3, 0.9, sit)); N = N1.lerp(N2, sm(0.3, 0.9, sit)); w = 6;
      }
      goV(A.pos, T, w * W, h); goQ(A.q ??= { q: frameQ(A.dir, A.palm, D, N), v: V() }, frameQ(A.dir, A.palm, D, N), w * 1.15 * W, h);
      // the shoulder goes with a raised or reaching arm
      const to = A.pos.p.clone().sub(sh0), reach = sm(0.42, 0.68, to.length()), hi = sm(-0.25, 0.25, to.y), fwd = sm(0.15, 0.55, to.dot(fw));
      const ra = go(A.raise, (0.34 * hi + 0.1 * reach * hi) * (K.level ? 0.4 : 1), 8 * W, h) + shr * 0.35 + br * 0.006, ff = go(A.fwd, 0.42 * fwd * (0.3 + 0.7 * reach), 8 * W, h);
      A.sh.D.copy(chest.D).multiply(axisQ(Y, -A.sg * (ff + hun * 0.4))).multiply(axisQ(Z, A.sg * (ra + (K.square || 0))));
      fk(A.up); A.up.p.addScaledVector(ot, -0.012).y += 0.004;   // the A-pose's sleeve head stands out when the arm hangs
      // the hand's frame, then the wrist it needs
      const hq = A.q.q.clone(), near = sm(0.05, 0.3, to.y), pole = hnd?.elbow ? hnd.elbow.clone().applyQuaternion(root.getWorldQuaternion(Q()).invert()) : ot.clone().multiplyScalar(0.42 + 0.25 * near).add(V(0, -0.8, 0)).addScaledVector(fw, -0.75 * (1 - near));
      // the rule for arms (hand_rules.js): within a man's joints, round whatever he holds; an arm that is right as it is stays as it is
      if (hnd) { const R = A.rule = solveReach({ S: A.up.p, La: A.La, Lb: A.Lb, sg: A.sg, P: A.pos.p, along: A.c.dot(A.dir), out: A.c.dot(A.palm), h: A.dir.clone().applyQuaternion(hq), n: A.palm.clone().applyQuaternion(hq), pole, prev: snap ? null : A.rule, solids: P.solids || [], space: root.matrixWorld, hand: B[A.S + 'HandMiddle1'].p0.distanceTo(A.ha.p0), body: girth && P.solids ? (p, r) => clearOf(p, r, _o).length() : null, lazy: true }); pole.copy(R.pole); hq.copy(frameQ(A.dir, A.palm, R.h, R.n)); } else A.rule = null;
      const wr = A.pos.p.clone().sub(A.c.clone().applyQuaternion(hq));
      // which way the elbow points, kept from frame to frame: with the hand straight toward the pole it has no side of its own, and the elbow flew over to the other one
      { const n = wr.clone().sub(A.up.p).normalize(), flat = (v) => v.addScaledVector(n, -v.dot(n)), m = flat(pole.clone()), sure = sm(0.08, 0.4, m.length() / (pole.length() || 1)); m.normalize();
        if (A.el && !snap) { const e = flat(A.el.clone()); if (e.lengthSq() > 1e-4) { e.normalize(); const a = Math.atan2(V().crossVectors(e, m).dot(n), clamp(e.dot(m), -1, 1)); pole.copy(e.applyAxisAngle(n, clamp(a * (1 - Math.exp(-22 * h * sure)), -5 * h, 5 * h))); } } A.el = flat(pole.clone()).normalize(); }
      const r = limb(A.up, A.fo, A.La, A.Lb, A.u0, A.f0, wr, pole, chest.D);
      if (hnd) { const h1 = A.dir.clone().applyQuaternion(hq), n1 = A.palm.clone().applyQuaternion(hq); if (clampHand(r.fd, h1, n1, A.sg) > 1e-3) hq.copy(frameQ(A.dir, A.palm, h1, n1)); }      // (while the elbow is still on its way)
      bendA[s] = clamp((1 - r.ud.dot(r.fd)) * 0.9, 0, 1); short[s] = hnd?.touch ? T.clone().sub(A.c.clone().applyQuaternion(frameQ(A.dir, A.palm, D, N))).distanceTo(A.up.p) - (A.La + A.Lb) * 0.985 : -1;
      // the upper arm's roll: its elbow hinge toward the plane it bends in
      const want = V().crossVectors(r.ud, r.fd); if (want.lengthSq() > 1e-4) { want.normalize(); const cur = A.hinge.clone().applyQuaternion(A.up.D); cur.addScaledVector(r.ud, -cur.dot(r.ud)).normalize();
        const a = Math.atan2(V().crossVectors(cur, want).dot(r.ud), cur.dot(want)); // (at half a turn the angle changes its sign: it reads on from the last one, and rolls no faster than an arm can)
        let b = a + 2 * Math.PI * Math.round(((A.roll ?? a) - a) / (2 * Math.PI)); if (Math.abs(b) > 4) b = a; b = clamp(b, -1.6, 1.6); A.roll = snap || A.roll === undefined ? b : A.roll + clamp(b - A.roll, -8 * h, 8 * h); }
      if (A.roll) A.up.D.premultiply(axisQ(r.ud, A.roll * 0.75));
      fk(A.fo); A.fo.D.copy(Q().setFromUnitVectors(A.f0.clone().applyQuaternion(A.up.D), r.fd)).multiply(A.up.D);
      // half of the hand's roll already in the sleeve
      let tw = twistAngle(hq.clone().multiply(A.fo.D.clone().invert()), r.fd); tw += 2 * Math.PI * Math.round(((A.tw ?? tw) - tw) / (2 * Math.PI)); if (Math.abs(tw) > 3.9) tw -= 2 * Math.PI * Math.sign(tw);      // read on from the last frame: past half a turn it used to jump to the other side, and the sleeve with it
      A.tw = snap || A.tw === undefined ? tw : A.tw + clamp(tw - A.tw, -11 * h, 11 * h); tw = A.tw; A.fo.D.premultiply(axisQ(r.fd, tw * 0.5));
      A.ha.D.copy(hq); const ma = motion ? mk * (1 - go(mw[s], hnd ? 1 : 0, 6 * W, h)) : 0;
      if (ma > 1e-3) { blend(A.sh, ma); if (hun) A.sh.D.premultiply(axisQ(X, hc * 0.8 * ma)).multiply(axisQ(Y, -A.sg * hun * 0.4 * ma)); if (K.square) A.sh.D.multiply(axisQ(Z, A.sg * K.square * ma));
        // level: while the arm hangs, the shoulders keep near the line they were cut to (rad, down and up): some clips drop them into a corner, others hold them by the ears
        if (K.level) { const l0 = _mv.copy(A.up.p0).sub(A.sh.p0), a0 = Math.atan2(l0.y, l0.x * A.sg); l0.applyQuaternion(_mq.copy(chest.D).invert().multiply(A.sh.D)); const a = Math.atan2(l0.y, l0.x * A.sg) - a0, q = mD(s === 'L' ? 'LeftArm' : 'RightArm'), down = q ? sm(0.35, 0.8, -_mw.copy(A.u0).applyQuaternion(q).y) : 1;
          A.sh.D.premultiply(_mq.copy(chest.D).multiply(axisQ(Z, A.sg * (clamp(a, K.level[0], K.level[1]) - a) * down * ma)).multiply(chest.D.clone().invert())); }
        fk(A.up); const big = manner?.ways.hands ?? 1; blend(A.up, ma * (0.6 + 0.4 * big)); blend(A.fo, ma * (0.6 + 0.4 * big)); fk(A.fo); blend(A.ha, ma); if (girth) easeOut(A, ma, h); hq.copy(A.ha.D); bendA[s] = clamp((1 - _mv.copy(A.u0).applyQuaternion(A.up.D).dot(_mw.copy(A.f0).applyQuaternion(A.fo.D))) * 0.9, 0, 1); }
      fk(A.ha);
      grip[s].position.copy(A.ha.p).add(A.c.clone().applyQuaternion(hq));
      const yy = A.dir.clone().applyQuaternion(hq), zz = A.palm.clone().applyQuaternion(hq); grip[s].quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(yy, zz), yy, zz));
      const G = GRIPS[gr] || GRIPS.relaxed; for (let k = 0; k < 5; k++) for (let j = 0; j < 3; j++) go(A.curl[k][j], G[k][j], 9 * W * (hnd?.speed || 1), h); go(A.opp, G[5] || 0, 9 * W, h);
    }
    const bend = (f, k) => { fk(f.b); f.b.D.copy(f.b.P.D); if (f.op && f.opp.x > 1e-3) f.b.D.multiply(_mq.identity().slerp(f.op, f.opp.x)); f.b.D.multiply(axisQ(f.ax, f.c.x * k * (f.th ? 1 - f.opp.x : 1))); if (f.ad) f.b.D.multiply(axisQ(f.ad, 0.38 * (1 - f.opp.x))); };
    for (const f of fingers) bend(f, 1);
    // no finger goes into what he holds: it opens until it only touches (a chain of three joints at a time)
    if (P.solids) { const iM = P.solids.map((o) => { o.o.updateWorldMatrix(true, false); return new THREE.Matrix4().copy(o.o.matrixWorld).invert().multiply(root.matrixWorld); }), sd = (p) => { let d = 1; P.solids.forEach((o, i) => { d = Math.min(d, o.sd(_mv.copy(p).applyMatrix4(iM[i]))); }); return d; };
      for (let i = 0; i < fingers.length; i += 3) { const F = fingers.slice(i, i + 3); if (!P['hand' + F[0].s] || (F[0].op && F[0].opp.x > 0.5)) continue; const last = F[2].b, tip = V(), l3 = last.p0.distanceTo(F[1].b.p0) * 0.85, along = last.p0.clone().sub(F[1].b.p0).normalize();
        const clear = () => { tip.copy(along).applyQuaternion(last.D).multiplyScalar(l3).add(last.p); return Math.min(sd(F[1].b.p), sd(last.p), sd(tip), sd(_mw.copy(last.p).lerp(tip, 0.5)), sd(_mw.copy(F[1].b.p).lerp(last.p, 0.5))) > 0.006; };
        let k = 1; while (!clear() && k > -0.3) { k -= 0.06; for (const f of F) bend(f, k); } } }
    { const u = wool.userData.U; u.uBend.value.set(bendA.L, bendA.R, bendL.L, bendL.R); u.uLift.value.set(clamp(arm.L.raise.x * 4, 0, 1), clamp(arm.R.raise.x * 4, 0, 1)); u.uSit.value = sit; handMat.userData.sync(); }
    // ── write the bones
    for (const b of order) {
      if (!b.P) { b.o.position.copy(b.p).applyMatrix4(B.Hips.pm); b.o.quaternion.copy(b.pq).invert().multiply(b.D).multiply(b.q0); continue; }
      if (b.n === 'Neck' || b.n === 'Head' || /_end|HeadTop|4$|Toe_End/.test(b.n)) { b.D.copy(b.P.D); }
      b.o.quaternion.copy(b.P.D).multiply(b.P.q0).invert().multiply(_q.copy(b.D).multiply(b.q0));
    }
  }
  const _q = Q(), _mq = Q(), _mv = V(), _mw = V();
  update(0.016);
  return { id, root, bust, handMat, wool, body: g.scene, meshes, pose, update, grip,
    /** Generated motion from here on: mode 'stand' | 'talk' | 'walk' (null: only the solver, as in a posed shot). His own manner: actor_motion.js WAYS. */
    async live(mode = 'stand') { if (!mode) { pose.live = 0; return; } if (!motion) { motion = await makeMotion(BASE, B, B.Hips.p0.y, WAYS[id]?.arms ?? 0); this.motion = motion; manner = this.manner = makeManner(this, id); } manner.set(mode); pose.live = 1; },
    /** how fast the root has to go right now (m/s) */
    speed: () => (motion && manner?.mode === 'walk' ? motion.speed() * mw.w.x : 0),
    height: 1.8, eye: E0, bones: B, seatBack: SEAT_BACK,
    /** the eyes in the world (for cameras and the other man's look) */
    eyes: (v = V()) => { bust.root.updateWorldMatrix(true, false); return v.set(0, bust.eyes.y, bust.eyes.z).applyMatrix4(bust.root.matrixWorld); },
    /** A hand pose holding a telephone receiver to the ear ('L' | 'R'); follows the head when set again every frame.
        The receiver runs along the grip's x axis (R: +x toward the ear, −x toward the mouth; L: the other way),
        itself turned in the hand: receiver.rotation.z = side === 'R' ? 0.62 : -0.62. */
    receiver(side = 'R', speed = 1) {
      const sg = side === 'L' ? 1 : -1, tg = bust.info.landmarks['tragus_' + side.toLowerCase()], M = bust.root.matrixWorld; bust.root.updateWorldMatrix(true, false);
      return { pos: V(sg * (Math.abs(tg[0]) + 0.052), tg[1] - 0.038, tg[2] + 0.03).applyMatrix4(M), dir: V(-sg * 0.12, 0.93, 0.2).transformDirection(M), palm: V(-sg, 0, 0.12).transformDirection(M),
        grip: 'hold', speed, ear: true, elbow: V(sg * 0.38, -0.85, 0.4).transformDirection(root.matrixWorld) };
    },
    snap: () => { for (let i = 0; i < 12; i++) { first = true; update(0.016); } } };
}

/** The coat's skirt hung mostly from the thighs (3/4 at the hem), each half of the seat from its own leg: walking, his backside
    swung from side to side. The back now hangs from the hips; the front gives way to the legs, as it must when he steps or sits. */
function seatStill(o) {
  const P = o.geometry.attributes.position, I = o.geometry.attributes.skinIndex, W = o.geometry.attributes.skinWeight, nm = o.skeleton.bones.map((b) => b.name.replace(/^mixamorig:?/, '')), hips = nm.indexOf('Hips');
  for (let i = 0; i < P.count; i++) { const keep = 0.12 + 0.68 * sm(-0.05, 0.09, P.getZ(i)); let moved = 0, at = -1, free = -1;
    for (let k = 0; k < 4; k++) { const b = I.getComponent(i, k), w = W.getComponent(i, k); if (b === hips && w > 0) at = k; else if (!w) free = k; else if (/UpLeg$/.test(nm[b])) { W.setComponent(i, k, w * keep); moved += w * (1 - keep); } }
    if (!moved) continue; P.setZ(i, P.getZ(i) - 0.011 * sm(0, -0.07, P.getZ(i)) * sm(1.08, 1.0, P.getY(i))); if (at < 0) { at = free; if (at < 0) continue; I.setComponent(i, at, hips); } W.setComponent(i, at, W.getComponent(i, at) + moved); }
  P.needsUpdate = I.needsUpdate = W.needsUpdate = true;
}

/** The shirt front with the tie on it: one mesh, the silk drawn through a mask in the atlas' uv (uv1). */
function linen(shirt, silk, tint, mask, dots, stripes, open) {
  const m = shirt.clone(); m.color.set('#eef0f2'); const tie = new THREE.Color(tint || silk.color); m.normalMap = null; m.sheen = 0; m.specularIntensity = 0.3; m.roughness = 0.85; m.side = THREE.DoubleSide; m.aoMap = mask; mask.channel = 1; m.aoMapIntensity = 0;
  m.onBeforeCompile = (s) => { s.uniforms.uTie = { value: tie }; s.uniforms.uDot = { value: new THREE.Color(dots || tie) };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTie; uniform vec3 uDot; float vTie;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec2 q = vec2((vAoMapUv.x - 0.33) / 0.18, 1.0 - (1.0 - vAoMapUv.y - 0.8) / 0.2); vTie = 0.0;   // (the atlas' v runs down in glTF)
          if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) vTie = smoothstep(0.42, 0.58, texture2D(aoMap, q).r);
          float rib = 0.9 + 0.1 * sin((vAoMapUv.x + vAoMapUv.y) * 2600.0);
          vec2 dq = fract(mat2(0.7, 0.7, -0.7, 0.7) * vAoMapUv * 190.0) - 0.5; float dt = 1.0 - smoothstep(0.16, 0.24, length(dq));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(uTie, uDot, dt) * rib, vTie); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.78, vTie);'); };
  if (stripes) { const was = m.onBeforeCompile; m.onBeforeCompile = (s) => { was(s); Object.assign(s.uniforms, tieUniforms(stripes));
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSilk;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSilk = position;');
    s.fragmentShader = s.fragmentShader.replace('uniform vec3 uTie;', 'varying vec3 vSilk;\n' + tieGLSL + '\nuniform vec3 uTie;').replace('mix(uTie, uDot, dt) * rib', 'tieSilk(vSilk) * rib'); }; }
  if (open) { m.color.set('#d9dee6'); const was = m.onBeforeCompile; m.onBeforeCompile = (s) => { was(s);      // no tie: the shirt's button band in its place
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSilk;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSilk = position;');
    s.fragmentShader = s.fragmentShader.replace('uniform vec3 uTie;', 'varying vec3 vSilk;\nuniform vec3 uTie;').replace('diffuseColor.rgb = mix(diffuseColor.rgb, mix(uTie, uDot, dt) * rib, vTie);', `vTie = 0.0; if (vSilk.z > 0.0) { float bx = vSilk.x - 0.002, by = fract(vSilk.y / 0.088) - 0.5;
            diffuseColor.rgb *= 1.0 - 0.34 * smoothstep(0.0012, 0.0004, abs(abs(bx) - 0.0165)) - 0.12 * smoothstep(0.0009, 0.0003, abs(abs(bx) - 0.0125)); float rb = length(vec2(bx, by * 0.088));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.79, 0.76) * (0.8 + 0.2 * smoothstep(0.001, 0.0016, rb)), smoothstep(0.0058, 0.0052, rb)); diffuseColor.rgb *= 1.0 - 0.4 * smoothstep(0.0009, 0.0, abs(rb - 0.006)); }`); }; }
  m.customProgramCacheKey = () => 'actorLinen' + (stripes ? 'S' : '') + (open ? 'O' : ''); return m;
}

/** Trousers that end above the ankle: below the knee the cloth is drawn up along the shin until its hem is `hem` above the floor; off the shoe it hangs from the shin alone. */
function shortTrousers(m, B, hem) {
  const P = m.geometry.attributes.position, I = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight, nm = m.skeleton.bones.map((b) => b.name.replace(/^mixamorig:?/, '')); let y0 = 9; for (let i = 0; i < P.count; i++) y0 = Math.min(y0, P.getY(i));
  for (let i = 0; i < P.count; i++) { const S = P.getX(i) > 0 ? 'Left' : 'Right', k = B[S + 'Leg'].p0, f = B[S + 'Foot'].p0, y = P.getY(i), yk = k.y - 0.02; if (y >= yk) continue;
    const y1 = hem + (y - y0) * (yk - hem) / (yk - y0), t = (y1 - y) / (k.y - f.y); P.setXYZ(i, P.getX(i) + (k.x - f.x) * t, y1, P.getZ(i) + (k.z - f.z) * t);
    const leg = nm.indexOf(S + 'Leg'), foot = nm.indexOf(S + 'Foot'), toe = nm.indexOf(S + 'ToeBase'); for (let j = 0; j < 4; j++) { const b = I.getComponent(i, j); if (W.getComponent(i, j) > 0 && (b === foot || b === toe)) I.setComponent(i, j, leg); } }
  P.needsUpdate = I.needsUpdate = true; m.geometry.computeVertexNormals(); weld(m.geometry);
}
/** The socks are in the shoes' mesh and atlas (its top strip): knitted, so no polish on them. */
function socks(o, B, hem) {
  const m = o.material, P = o.geometry.attributes.position;      // inside the trouser leg they narrow: a bent knee pushed them through the cloth
  for (let i = 0; i < P.count; i++) { const y = P.getY(i), q = 0.4 * sm(hem - 0.01, hem + 0.035, y); if (q <= 0) continue; const S = P.getX(i) > 0 ? 'Left' : 'Right', k = B[S + 'Leg'].p0, f = B[S + 'Foot'].p0, t = (y - f.y) / (k.y - f.y);
    P.setX(i, P.getX(i) + (f.x + (k.x - f.x) * t - P.getX(i)) * q); P.setZ(i, P.getZ(i) + (f.z + (k.z - f.z) * t - P.getZ(i)) * q); } P.needsUpdate = true;
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nfloat sock = 1.0 - step(0.205, vMapUv.y); diffuseColor.rgb *= 1.0 + 0.9 * sock;')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, sock);')
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1.0 - sock;'); };
  m.customProgramCacheKey = () => 'actorShoes';
}

/** The bust's neck. Its skin was drawn in under the old suit's collar: here it runs down inside the shirt as a plain neck, a
    tube behind it closes what the scan leaves open, and it bends: at the collar it stays with the torso, at the jaw with the
    head (attribute aNeck; uNeck: head space → torso, both in the bust's space). */
function neckSkin(bust, old, uNeck) {
  const N = 96, TAU = Math.PI * 2, C = old.getObjectByName('Collar').geometry.attributes.position, tY = new Float32Array(N).fill(-9), tR = new Float32Array(N);
  for (let i = 0; i < 97; i++) { const x = C.getX(i), z = C.getZ(i) - ZC, b = ((Math.round(Math.atan2(x, z) / TAU * N) % N) + N) % N; tY[b] = C.getY(i); tR[b] = Math.hypot(x, z); }
  for (let it = 0; it < N; it++) for (let b = 0; b < N; b++) if (tY[b] === -9) { const l = (b + N - 1) % N, r = (b + 1) % N, q = tY[l] !== -9 ? l : tY[r] !== -9 ? r : -1; if (q >= 0) { tY[b] = tY[q]; tR[b] = tR[q]; } }
  const at = (a, x, z) => { const f = ((Math.atan2(x, z) / TAU * N) % N + N) % N, b = Math.floor(f), u = f - b; return a[b % N] * (1 - u) + a[(b + 1) % N] * u; };
  const weight = (x, y, z) => { const zz = z - ZC, r = Math.hypot(x, zz), c = Math.cos(Math.atan2(x, zz)), yc = at(tY, x, zz), R0 = at(tR, x, zz);
    const jaw = c > 0 ? -0.072 + (me[1] + 0.072) * c ** 0.8 : 9;       // the jaw's edge: the bone and the chin belong to the head
    return (1 - sm(0.002, 0.052, y - yc)) * (1 - sm(0.004, 0.024, r - R0)) * (1 - sm(jaw - 0.014, jaw + 0.002, y)); };
  const me = bust.info.landmarks.menton;
  const attr = (g, f) => { const P = g.attributes.position, w = new Float32Array(P.count); for (let i = 0; i < P.count; i++) w[i] = f(P.getX(i), P.getY(i), P.getZ(i), i); g.setAttribute('aNeck', new THREE.BufferAttribute(w, 1)); };
  const g = bust.skin.geometry, P = g.attributes.position, U = g.attributes.uv, L = bust.info.landmarks, ys = L.stomion[1];
  const inner = (i) => U.getY(i) >= 0.9 || (U.getY(i) > 0.88 && U.getX(i) > 0.8 && U.getX(i) < 0.88);   // its patch in the atlas starts a little under 0.9
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (inner(i)) {                                       // the inner shell (mouth, throat) below the mouth: well inside
      const k = (1 - sm(ys - 0.034, ys - 0.012, y)) * 0.92; if (k > 0) P.setXYZ(i, x * (1 - k), y + (ys - 0.012 - y) * k, z + (-0.03 - z) * k); continue; }
    const zz = z - ZC, yc = at(tY, x, zz), k = sm(yc + 0.006, yc - 0.004, y); if (k <= 0) continue;
    const r = Math.hypot(x, zz) || 1e-3, q = 1 + ((at(tR, x, zz) - 0.0045) / r - 1) * k; P.setX(i, x * q); P.setZ(i, ZC + zz * q); }
  P.needsUpdate = true; g.computeVertexNormals(); weld(g);
  attr(g, (x, y, z, i) => (inner(i) ? 0 : weight(x, y, z)));
  // the tube
  const p = [], uv = [], w = [], ix = [], M = 48, H = 9; let nu = [0.5, 0.5], best = 9;
  for (let i = 0; i < P.count; i++) { if (inner(i)) continue; const d = Math.hypot(P.getX(i) - 0.05, P.getY(i) + 0.09, P.getZ(i) + 0.05); if (d < best) { best = d; nu = [U.getX(i), U.getY(i)]; } }
  // never wider than the neck itself: on a slim one it showed through under the jaw. slim[ring 3 mm][direction]: the skin's least radius
  const y0 = -0.2, nY = 90, slim = new Float32Array(nY * (M + 1)).fill(9), under = (y, i) => { let r = 9; const k = Math.round((y - y0) / 0.003); for (let q = k - 2; q <= k + 2; q++) for (let e = -1; e <= 1; e++) if (q >= 0 && q < nY) r = Math.min(r, slim[q * (M + 1) + (i + e + M) % M]); return r; };
  for (let i = 0; i < P.count; i++) { const k = Math.round((P.getY(i) - y0) / 0.003); if (k < 0 || k >= nY || inner(i)) continue; const x = P.getX(i), z = P.getZ(i) - ZC, b = ((Math.round(Math.atan2(x, z) / TAU * M) % M) + M) % M, q = k * (M + 1) + b; slim[q] = Math.min(slim[q], Math.hypot(x, z)); }
  for (let j = 0; j < H; j++) for (let i = 0; i <= M; i++) { const th = i / M * TAU, x = Math.sin(th), z = Math.cos(th), v = j / (H - 1), y = at(tY, x, z) + 0.022 - 0.11 * v, r = Math.min(at(tR, x, z) - 0.007 - 0.012 * (1 - Math.min(1, v * 3.5)), Math.max(0.03, under(y, i) - 0.012));
    p.push(x * r, y, ZC + z * r); uv.push(...nu); w.push(1 - 0.75 * (1 - Math.min(1, v * 3.5))); if (j < H - 1 && i < M) { const a = j * (M + 1) + i, b = a + 1, d = a + M + 1, e = d + 1; ix.push(a, d, b, b, d, e); } }
  const t = new THREE.BufferGeometry(); t.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); t.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); t.setAttribute('aNeck', new THREE.Float32BufferAttribute(w, 1)); t.setIndex(ix); t.computeVertexNormals();
  const s = bust.skin.material, tm = new THREE.MeshPhysicalMaterial({ map: s.map, emissiveMap: s.emissiveMap, roughness: 0.7, side: THREE.DoubleSide }), tube = new THREE.Mesh(t, tm); tube.name = 'NeckIn'; tube.receiveShadow = true;
  tube.onBeforeRender = () => { tm.color.copy(s.color).multiplyScalar(0.8); tm.emissive.copy(s.emissive); tm.emissiveIntensity = s.emissiveIntensity * 0.6; };
  bust.skin.parent.add(tube);
  bend(s, uNeck); bend(tm, uNeck);
  bust.root.traverse((o) => { if (o.isMesh && /Beard|Stubble/.test(o.name)) { attr(o.geometry, weight); bend(o.material, uNeck); } });
}
/** The suit's own buttons are eight-sided nuggets: each becomes a round horn button, a rim round a dish with four holes, in the same place on the same bone. */
function roundButtons(g) {
  const P = g.attributes.position, up = Array.from({ length: P.count }, (_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, at = new Map(), I = g.index;
  for (let i = 0; i < P.count; i++) { const k = [P.getX(i), P.getY(i), P.getZ(i)].map((v) => Math.round(v * 2e4)).join(); if (at.has(k)) up[find(i)] = find(at.get(k)); else at.set(k, i); }
  for (let i = 0; i < I.count; i += 3) { up[find(I.getX(i))] = find(I.getX(i + 1)); up[find(I.getX(i + 1))] = find(I.getX(i + 2)); }
  const parts = new Map(); for (let i = 0; i < P.count; i++) { const r = find(i); parts.has(r) ? parts.get(r).push(i) : parts.set(r, [i]); }
  const pos = [], nor = [], col = [], si = [], sw = [], idx = [], p = V(), RING = [[0, 0.1, 0], [0.62, 0.1, 0], [0.76, 0.26, -0.5], [0.9, 0.28, 0.35], [1, 0.12, 0.95], [1, -0.3, 1]], N = 28;
  for (const L of parts.values()) {
    const c = V(), C = new THREE.Matrix3(), m = [0, 0, 0, 0, 0, 0]; for (const i of L) c.add(p.fromBufferAttribute(P, i)); c.divideScalar(L.length);
    for (const i of L) { p.fromBufferAttribute(P, i).sub(c); m[0] += p.x * p.x; m[1] += p.x * p.y; m[2] += p.x * p.z; m[3] += p.y * p.y; m[4] += p.y * p.z; m[5] += p.z * p.z; }
    const tr = m[0] + m[3] + m[5]; C.set(tr - m[0], -m[1], -m[2], -m[1], tr - m[3], -m[4], -m[2], -m[4], tr - m[5]); const n = V(c.x * 0.3, 0.1, c.z || 1).normalize(), n0 = n.clone(); for (let k = 0; k < 40; k++) n.applyMatrix3(C).normalize(); if (n.dot(n0) < 0) n.negate();      // the thin way through it
    let r = 0; for (const i of L) { p.fromBufferAttribute(P, i).sub(c); r = Math.max(r, p.addScaledVector(n, -p.dot(n)).length()); } r = Math.min(r, 0.0125); const q = Q().setFromUnitVectors(V(0, 0, 1), n), near = L[0], put = (x, y, z, nx, ny, nz, s) => { p.set(x, y, z).multiplyScalar(r).applyQuaternion(q).add(c); pos.push(p.x, p.y, p.z); p.set(nx, ny, nz).normalize().applyQuaternion(q); nor.push(p.x, p.y, p.z); col.push(0.030 * s, 0.024 * s, 0.019 * s); for (let k = 0; k < 4; k++) { si.push(g.attributes.skinIndex.getComponent(near, k)); sw.push(g.attributes.skinWeight.getComponent(near, k)); } return pos.length / 3 - 1; };
    const o = pos.length / 3; RING.forEach(([a, h, t]) => { for (let k = 0; k < N; k++) { const f = k / N * 2 * Math.PI, x = Math.cos(f), y = Math.sin(f); put(a * x, a * y, h, t * x, t * y, 1 - Math.abs(t) * 0.9, a > 0.7 ? 1.25 : 1); } });
    for (let j = 0; j + 1 < RING.length; j++) for (let k = 0; k < N; k++) { const a = o + j * N + k, b = o + j * N + (k + 1) % N; idx.push(a, a + N, b, b, a + N, b + N); }
    for (const [hx, hy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const m0 = put(hx * 0.2, hy * 0.2, 0.125, 0, 0, 1, 0.12), e = []; for (let k = 0; k < 8; k++) e.push(put(hx * 0.2 + 0.095 * Math.cos(k * Math.PI / 4), hy * 0.2 + 0.095 * Math.sin(k * Math.PI / 4), 0.125, 0, 0, 1, 0.12)); e.forEach((a, k) => idx.push(m0, a, e[(k + 1) % 8])); }
  }
  const G = new THREE.BufferGeometry(), F = (a, n) => new THREE.Float32BufferAttribute(a, n); G.setAttribute('position', F(pos, 3)); G.setAttribute('normal', F(nor, 3)); G.setAttribute('color', F(col, 3)); G.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); G.setAttribute('skinWeight', F(sw, 4)); G.setIndex(idx); return G;
}

/** On the chest the cloth went over from one spine bone to the next, and let the shoulder go, within two centimetres: a kink across the lapels in every pose. It goes over evenly. */
function evenChest(m) {
  const P = m.geometry.attributes.position, I = m.geometry.attributes.skinIndex, W = m.geometry.attributes.skinWeight, nm = m.skeleton.bones.map((b) => b.name.replace(/^mixamorig:?/, '')), s1 = nm.indexOf('Spine1'), s2 = nm.indexOf('Spine2'); if (s1 < 0 || s2 < 0) return;
  for (let i = 0; i < P.count; i++) { const x = Math.abs(P.getX(i)), y = P.getY(i), k = sm(-0.01, 0.05, P.getZ(i)) * (1 - sm(0.13, 0.2, x)) * sm(1.18, 1.24, y); if (k <= 0) continue;
    const w = new Map(); let sum = 0; for (let j = 0; j < 4; j++) { const b = I.getComponent(i, j), v = W.getComponent(i, j); sum += v; w.set(b, (w.get(b) || 0) + v); }
    let free = 0; for (const [b, v] of w) { if (b === s1 || b === s2) { free += v; w.set(b, 0); } else if (/Shoulder|Arm/.test(nm[b])) { const q = v * (1 - sm(0.05, 0.16, x)); free += q; w.set(b, v - q); } }
    const u = sm(1.22, 1.46, y), old1 = [s1, s2].map((b) => { let v = 0; for (let j = 0; j < 4; j++) if (I.getComponent(i, j) === b) v += W.getComponent(i, j); return v; }), to = new Map(w); to.set(s1, free * (1 - u)); to.set(s2, free * u);
    const mix = new Map(); for (const [b, v] of to) { let o = b === s1 ? old1[0] : b === s2 ? old1[1] : 0; if (b !== s1 && b !== s2) for (let j = 0; j < 4; j++) if (I.getComponent(i, j) === b) o += W.getComponent(i, j); mix.set(b, o * (1 - k) + v * k); }
    const top = [...mix].sort((a, b) => b[1] - a[1]).slice(0, 4), t = top.reduce((a, b) => a + b[1], 0) || 1; for (let j = 0; j < 4; j++) { I.setComponent(i, j, top[j]?.[0] ?? 0); W.setComponent(i, j, (top[j]?.[1] ?? 0) / t * (sum || 1)); } }
  I.needsUpdate = W.needsUpdate = true;
}

/** The lapels lay in the shirt, which cut through their edge in white steps: along the loose edge above the button they lift a few millimetres off it. */
function liftLapels(g, y0) {
  const P = g.attributes.position, I = g.index, id = new Int32Array(P.count), at = new Map(), pts = [], E = new Map(), S = [];
  for (let i = 0; i < P.count; i++) { const k = [P.getX(i), P.getY(i), P.getZ(i)].map((v) => Math.round(v * 2e4)).join(); if (!at.has(k)) { at.set(k, pts.length); pts.push([P.getX(i), P.getY(i), P.getZ(i)]); } id[i] = at.get(k); }
  for (let i = 0; i < I.count; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const u = id[I.getX(i + a)], v = id[I.getX(i + b)]; if (u !== v) { const k = Math.min(u, v) * 1e6 + Math.max(u, v); E.set(k, (E.get(k) || 0) + 1); } }
  const near = ([x, y, z], m) => z > 0.02 && Math.abs(x) < 0.09 + m && y > y0 - m && y < y0 + 0.4 + m;
  for (const [k, c] of E) if (c === 1) { const p = pts[Math.floor(k / 1e6)]; if (near(p, 0)) S.push(p); }
  for (let i = 0; i < P.count; i++) { const p = pts[id[i]]; if (!near(p, 0.04)) continue; let d = 1; for (const q of S) d = Math.min(d, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
    const k = (1 - sm(0.006, 0.036, Math.sqrt(d))) * sm(y0, y0 + 0.07, p[1]) * (1 - sm(y0 + 0.28, y0 + 0.36, p[1])); P.setZ(i, p[2] + LIFT * k); }
  P.needsUpdate = true;
}
const LIFT = 0.007;

/** One normal per place (the mesh is cut along its uv seams). */
function weld(g) { const P = g.attributes.position, n = g.attributes.normal, m = new Map(); const key = (i) => Math.round(P.getX(i) * 2e4) + ',' + Math.round(P.getY(i) * 2e4) + ',' + Math.round(P.getZ(i) * 2e4);
  for (let i = 0; i < P.count; i++) { const k = key(i), a = m.get(k) || [0, 0, 0]; a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); m.set(k, a); }
  for (let i = 0; i < P.count; i++) { const a = m.get(key(i)), l = Math.hypot(...a) || 1; n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); } n.needsUpdate = true; }
function bend(m, uNeck) {
  if (m.userData.neck) return; m.userData.neck = true; const was = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (s, r) => { was?.call(m, s, r); s.uniforms.uNeck = uNeck; s.uniforms.uExt = uNeck.ext;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uNeck; uniform float uExt; attribute float aNeck; varying float vNeck;')
      .replace('#include <defaultnormal_vertex>', 'objectNormal = normalize(mix(objectNormal, mat3(uNeck) * objectNormal, aNeck));\n#include <defaultnormal_vertex>')
      .replace('#include <project_vertex>', 'vNeck = aNeck; transformed = mix(transformed, (uNeck * vec4(transformed, 1.0)).xyz, aNeck);\n{ float nf = 4.0 * aNeck * (1.0 - aNeck) * smoothstep(-0.06, 0.0, position.z) * uExt; transformed.z -= nf * 0.075; transformed.x *= 1.0 - nf * 0.25; }\n#include <project_vertex>');
    // a turned head folds a facet of the neck over: seen from behind it was a dark speck, so it is lit like the skin round it
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vNeck;')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ?', '( gl_FrontFacing || vNeck > 0.02 ) ?')); };
  m.customProgramCacheKey = () => 'neck' + (key ? key() : ''); m.needsUpdate = true;
}

/** 1990 pads: the shoulder runs out level and ends in an edge, the sleeve's head falls from it instead of ballooning. */
function padShoulders(J, B, H = 0.013) {
  const A = J.geometry.attributes.position, d = V(), q = V();
  for (const S of ['Left', 'Right']) { const c = B[S + 'Arm'].p0, ax = B[S + 'ForeArm'].p0.clone().sub(c).normalize(), sg = Math.sign(c.x);
    for (let i = 0; i < A.count; i++) { d.set(A.getX(i), A.getY(i), A.getZ(i)).sub(c); if (d.length() > 0.24 || Math.sign(A.getX(i)) !== sg) continue;
      const u = d.dot(ax), out = d.x * sg; q.copy(d).addScaledVector(ax, -u); const r = q.length();
      // the sleeve head: slimmer over the first 14 cm, most on its outer upper side
      const up = q.y / Math.max(r, 1e-3), k = 0.13 * sm(-0.03, 0.03, u) * (1 - sm(0.09, 0.2, u)) * sm(-0.2, 0.7, up);
      // the pad: lifts the top just inside the seam
      const pad = H * Math.exp(-(((out + 0.012) / 0.045) ** 2)) * sm(0.02, 0.06, d.y) * (1 - sm(0.05, 0.1, Math.abs(d.z)));
      A.setXYZ(i, A.getX(i) - q.x * k, A.getY(i) - q.y * k + pad, A.getZ(i) - q.z * k * 0.6); } }
  A.needsUpdate = true; J.geometry.computeVertexNormals(); weld(J.geometry);
}

/** The folds' height over the rest pose (GLSL foldH) and its uniforms. */
function folds(rig) {
  const U = { uE: { value: rig.E }, uEa: { value: rig.Ea }, uK: { value: rig.K }, uKa: { value: rig.Ka }, uA: { value: rig.A }, uBend: { value: new THREE.Vector4() }, uLift: { value: new THREE.Vector2() }, uSit: { value: 0 }, uBreak: { value: 1 }, uBut: { value: rig.but } };
  const F = `uniform vec3 uE[2]; uniform vec3 uEa[2]; uniform vec3 uK[2]; uniform vec3 uKa[2]; uniform vec3 uA[2]; uniform vec4 uBend; uniform vec2 uLift; uniform float uSit; uniform float uBreak; uniform vec3 uBut; varying vec3 vRest;
    float fwave(float x) { float s = 0.5 + 0.5 * sin(x); return s * s * (3.0 - 2.0 * s) - 0.5; }
    float hsh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float vn(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hsh(i), hsh(i + vec3(1, 0, 0)), f.x), mix(hsh(i + vec3(0, 1, 0)), hsh(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hsh(i + vec3(0, 0, 1)), hsh(i + vec3(1, 0, 1)), f.x), mix(hsh(i + vec3(0, 1, 1)), hsh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
    // folds across a limb: they start and end somewhere round it, run aslant and fork — never a whole ring
    float ring(vec3 p, vec3 c, vec3 ax, float len, float freq, float rad) { vec3 d = p - c; float u = dot(d, ax); vec3 q = d - ax * u; float r = length(q); if (r > rad || abs(u) > len * 2.2) return 0.0;
      vec3 w = q * 21.0 + ax * u * 9.0 + c * 7.0; float n1 = vn(w), n2 = vn(w * 1.9 + 5.3), ph = u * freq * 0.72 + n1 * 7.5 + q.x * 19.0 - q.z * 12.0;
      return (fwave(ph) * smoothstep(0.3, 0.68, n2) + 0.5 * fwave(ph * 0.47 + n2 * 4.0) * smoothstep(0.35, 0.7, n1)) * exp(-u * u / (len * len)) * (1.0 - smoothstep(rad * 0.7, rad, r)); }
    float foldH(vec3 p) { float h = 0.0; int i = p.x > 0.0 ? 0 : 1; float el = i == 0 ? uBend.x : uBend.y, kn = i == 0 ? uBend.z : uBend.w, li = i == 0 ? uLift.x : uLift.y;
      if (abs(p.x) > 0.2) { h += ring(p, uE[i], uEa[i], 0.075, 105.0, 0.12) * (0.0022 + 0.0045 * el);                                   // the elbow
        h += ring(p, uE[i] + uEa[i] * 0.19, uEa[i], 0.05, 120.0, 0.1) * 0.0018; h += ring(p, uE[i] - uEa[i] * 0.17, uEa[i], 0.07, 70.0, 0.14) * (0.0016 + 0.0016 * li); }
      vec3 a = p - uA[i]; float r = length(a), an = atan(a.y, abs(a.x) + 0.001);                                                          // out of the armpit
      if (p.y > 0.95) h += smoothstep(0.95, 1.05, p.y) * fwave(an * 8.0 + r * 34.0 + p.z * 9.0) * exp(-r / 0.075) * smoothstep(0.02, 0.05, r) * (0.0042 + 0.003 * li);
      vec3 b = p - uBut; float ba = atan(b.y, abs(b.x) + 0.012);                                                                          // pulled to the button
      if (p.z > 0.02 && p.y > 0.9) h += fwave(ba * 9.0 + sign(b.x) * 0.8) * exp(-abs(b.x) / 0.075) * smoothstep(0.008, 0.035, abs(b.x)) * exp(-b.y * b.y / 0.012) * 0.0034;
      if (p.y > 0.98 && p.z < 0.02) h += fwave(p.y * 78.0 + sin(p.x * 17.0) * 1.6) * exp(-(p.y - 1.12) * (p.y - 1.12) / 0.0049) * (1.0 - smoothstep(0.1, 0.24, abs(p.x))) * (0.0022 + 0.002 * uSit);   // the small of the back
      if (p.y < 0.98) { h += ring(p, uK[i], uKa[i], 0.09, 82.0, 0.16) * (0.0022 + 0.0062 * kn) * mix(1.3, 0.4, smoothstep(-0.03, 0.05, p.z - uK[i].z)); h += ring(p, vec3(uK[i].x * 1.18, 0.15, uK[i].z + 0.01), vec3(0.0, 1.0, 0.0), 0.055, 88.0, 0.16) * 0.0048 * uBreak;   // the knee, the break over the shoe
        vec3 l = p - vec3(0.085 * sign(p.x), 0.9, 0.08); float la = atan(l.y, l.x * sign(p.x) + 0.001); h += fwave(la * 7.0 + length(l) * 30.0) * exp(-length(l) / 0.09) * smoothstep(0.03, 0.075, length(l)) * 0.0068 * uSit * (1.0 - smoothstep(0.92, 0.98, p.y));
        h += (vn(vec3(p.x * 27.0, p.y * 4.2, p.z * 27.0)) - 0.5) * 0.0055 * (1.0 - smoothstep(0.84, 0.95, p.y)); }                                      // long soft drapes down the leg
      h += (vn(vec3(p.x * 15.0 + p.y * 3.0, p.y * 5.0, p.z * 15.0)) - 0.5) * 0.0032 * smoothstep(0.9, 1.02, p.y);
      return h; }`;
  return { U, F };
}
/** Wool with the folds of a worn suit: at the elbows, armpits, the button, the knees, the lap and over the shoes. A height in the
    bind pose moves the vertices, bends the normals and shades the valleys; the joints' bend (uBend) deepens it. */
function woolMat(base, K, shade, rig) {
  const m = new THREE.MeshPhysicalMaterial({ map: woolCloth(K.wool, K.stripe), normalMap: base.normalMap.clone(), normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.94, specularIntensity: 0.18, side: THREE.DoubleSide, aoMap: shade });
  m.map.repeat.setScalar(12.5); m.normalMap.repeat.setScalar(12.5);
  const { U, F } = folds(rig);
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + F).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; transformed += normal * foldH(position);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + F)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat fH = foldH(vRest), fS = texture2D(aoMap, vAoMapUv).r; diffuseColor.rgb *= clamp(1.0 + fH * 60.0, 0.55, 1.2) * mix(0.35, 1.0, smoothstep(0.3, 0.95, fS));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); float hh = fH * 1.5 + (smoothstep(0.35, 0.9, fS) - 1.0) * 0.0012; vec3 R1 = cross(sy, normal), R2 = cross(normal, sx); float det = dot(sx, R1) * faceDirection;
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(hh) * R1 + dFdy(hh) * R2)); }`); };
  m.customProgramCacheKey = () => 'actorWool5'; m.userData.U = U; return m;
}

/** Hands in the face's tone and the face's light (the busts' skin is mostly emissive, see SKIN_EMIT in lipsync.js). */
function handSkin(skin, L, map) {
  const s = skin.material, mean = (img, uvs) => { const c = document.createElement('canvas'), N = 256; c.width = c.height = N; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, N, N);
    const d = x.getImageData(0, 0, N, N).data, a = [0, 0, 0]; for (const [u, v] of uvs) { const o = (clamp(Math.floor(v * N), 0, N - 1) * N + clamp(Math.floor(u * N), 0, N - 1)) * 4; for (let k = 0; k < 3; k++) a[k] += (d[o + k] / 255) ** 2.2 / uvs.length; } return a; };
  const P = skin.geometry.attributes.position, U = skin.geometry.attributes.uv, face = [];   // forehead, cheeks, the side of the neck
  for (let i = 0; i < P.count; i += 3) { const x = Math.abs(P.getX(i)), y = P.getY(i), z = P.getZ(i); if (U.getY(i) < 0.9 && ((x > 0.03 && x < 0.06 && y < -0.02 && y > -0.055 && z > -0.03) || (x < 0.045 && y > 0.03 && y < 0.05 && z > -0.02) || (y < -0.075 && y > -0.1 && z < -0.03 && z > -0.08))) face.push([U.getX(i), U.getY(i)]); }
  const f = mean(s.map.image, face), hd = mean(map.image, [[0.2, 0.4], [0.25, 0.5], [0.8, 0.5], [0.75, 0.4], [0.3, 0.35], [0.7, 0.35]]), k = f.map((v, i) => clamp(v / Math.max(hd[i], 0.01), 0.2, 3));
  const m = new THREE.MeshPhysicalMaterial({ map, roughness: 0.66, specularIntensity: 0.35, emissiveMap: map, bumpMap: map, bumpScale: 3 }), lum = (k[0] + k[1] + k[2]) / 3;
  // follows the face's material (the film dims it); tint / gain are for tuning
  m.userData.tint = new THREE.Color(...k.map((v) => v * 0.9 + lum * 0.1)); m.userData.gain = 1;
  m.userData.sync = () => { const g = m.userData.gain; m.color.copy(m.userData.tint).multiply(s.color).multiplyScalar(g); m.emissive.copy(m.userData.tint).multiply(s.emissive).multiplyScalar(g); m.emissiveIntensity = s.emissiveIntensity; }; m.userData.sync();
  return m;
}

/** The shirt's collar drawn to this neck: per azimuth its top edge goes where the bust's own collar had it (bust_suit.js measured
    the neck for it), height and radius, fading out over the chest and the shoulders. */
function fitCollar(old, M, off) {
  const N = 48, sh = M.Shirt.geometry.attributes.position, cz = ZC + off.z, TAU = Math.PI * 2;
  const bin = (x, z) => ((Math.round(Math.atan2(x, z) / TAU * N) % N) + N) % N;
  const top = new Float32Array(N).fill(-9), Rc = new Float32Array(N).fill(9), tY = new Float32Array(N).fill(-9), tR = new Float32Array(N);
  const isC = (x, y, z) => y > off.y - 0.21 && Math.hypot(x, z - cz) < 0.12;
  const fill = (a, bad) => { for (let it = 0; it < N; it++) for (let b = 0; b < N; b++) if (a[b] === bad) { const l = a[(b + N - 1) % N], r = a[(b + 1) % N]; if (l !== bad) a[b] = l; else if (r !== bad) a[b] = r; } };
  for (let i = 0; i < sh.count; i++) { const x = sh.getX(i), y = sh.getY(i), z = sh.getZ(i); if (isC(x, y, z)) { const b = bin(x, z - cz); top[b] = Math.max(top[b], y); } }
  fill(top, -9);
  for (let i = 0; i < sh.count; i++) { const x = sh.getX(i), y = sh.getY(i), z = sh.getZ(i); if (!isC(x, y, z)) continue; const b = bin(x, z - cz); if (y > top[b] - 0.012) Rc[b] = Math.min(Rc[b], Math.hypot(x, z - cz)); }
  fill(Rc, 9);
  const C = old.getObjectByName('Collar').geometry.attributes.position;
  for (let i = 0; i < 97; i++) { const x = C.getX(i), y = C.getY(i), z = C.getZ(i) - ZC, b = bin(x, z); tY[b] = y + off.y; tR[b] = Math.hypot(x, z); }   // its first row: the top ring
  fill(tY, -9); fill(tR, 0);
  const soft = (d, n) => { for (let it = 0; it < n; it++) d = d.map((v, b) => (d[(b + N - 1) % N] + 2 * v + d[(b + 1) % N]) / 4); return d; };
  const dr = soft(Array.from(tR, (r, b) => clamp(r + 0.001 - Rc[b], -0.045, 0.045)), 3), dy = soft(Array.from(tY, (y, b) => y - top[b]), 3);
  for (const m of [M.Shirt, M.Jacket]) { const g = m.geometry, A = g.attributes.position, J = m === M.Jacket;
    for (let i = 0; i < A.count; i++) { const x = A.getX(i), y = A.getY(i), z = A.getZ(i), r = Math.hypot(x, z - cz); if (r > 0.2 || y < off.y - 0.34) continue;
      const a = ((Math.atan2(x, z - cz) / TAU * N) % N + N) % N, b = Math.floor(a), u = a - b, at = (d) => d[b % N] * (1 - u) + d[(b + 1) % N] * u;
      const h = sm(off.y - 0.33, off.y - 0.17, y), rr = sm(0.2, 0.09, r), k = 1 + at(dr) * h * rr / Math.max(r, 0.02);
      A.setXYZ(i, x * k, y + at(dy) * h * rr * (J ? 0.85 : 1), cz + (z - cz) * k); }
    A.needsUpdate = true; g.computeBoundingSphere(); }
  return { dr, dy };
}
