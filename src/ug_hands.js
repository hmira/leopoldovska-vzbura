// Kanál K-7 — the hands. The officer's own mesh has hands made for a man seen from across the yard; held in front of your
// eyes they are lumps. These replace them: a 25-joint hand (generic-hand from the W3C Immersive Web group's WebXR input profiles), smoothed,
// in leather gloves with a knitted cuff that goes up the sleeve.
// Holding things is not posed by eye: given a bar in the hand's frame, each finger closes joint by joint until its
// segment touches the bar; the thumb comes round the other side and is fitted on top of the fingers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const URL_ = 'https://cdn.jsdelivr.net/npm/@webxr-input-profiles/assets@1.0.20/dist/profiles/generic-hand/';
const FING = ['index', 'middle', 'ring', 'pinky'];
const SCALE = 1.04, GLOVE = 0.0011;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const lerp = THREE.MathUtils.lerp;

/* one level of Phong tessellation: new edge points pulled onto the curved surface the normals describe */
function refine(geo) {
  const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, ix = geo.index.array;
  const pos = [], nor = [], uv = [], si = [], sw = [], out = [], mid = new Map();
  for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); uv.push(U.getX(i), U.getY(i)); for (let k = 0; k < 4; k++) { si.push(SI.getComponent(i, k)); sw.push(SW.getComponent(i, k)); } }
  const at = (a, i) => V3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
  const edge = (a, b) => {
    const key = a < b ? a * 1e5 + b : b * 1e5 + a; if (mid.has(key)) return mid.get(key);
    const pa = at(pos, a), pb = at(pos, b), na = at(nor, a), nb = at(nor, b), m = pa.clone().add(pb).multiplyScalar(0.5);
    const qa = m.clone().addScaledVector(na, -m.clone().sub(pa).dot(na)), qb = m.clone().addScaledVector(nb, -m.clone().sub(pb).dot(nb));
    const q = m.lerp(qa.add(qb).multiplyScalar(0.5), 0.75), n = na.add(nb).normalize(), id = pos.length / 3;
    pos.push(q.x, q.y, q.z); nor.push(n.x, n.y, n.z); uv.push((uv[a * 2] + uv[b * 2]) / 2, (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2);
    const w = new Map(); for (const v of [a, b]) for (let k = 0; k < 4; k++) w.set(si[v * 4 + k], (w.get(si[v * 4 + k]) || 0) + sw[v * 4 + k] / 2);
    const top = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4), s = top.reduce((x, y) => x + y[1], 0) || 1; while (top.length < 4) top.push([0, 0]);
    for (const [i, x] of top) { si.push(i); sw.push(x / s); }
    mid.set(key, id); return id;
  };
  for (let t = 0; t < ix.length; t += 3) { const [a, b, c] = [ix[t], ix[t + 1], ix[t + 2]], x = edge(a, b), y = edge(b, c), z = edge(c, a); out.push(a, x, z, x, b, y, z, y, c, x, y, z); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); g.setIndex(out);
  return g;
}

/* worn black-brown leather: grain and creases from noise on the rest-pose position (no seams in the hand's uv), edges rubbed paler */
function leather(sx = 0) {          // sx: which hand, for the three sewn ridges down its back; 0 = plain
  const m = new THREE.MeshStandardMaterial({ color: '#15120f', roughness: 0.74, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vRest, vRn;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = position; vRn = normal;');
    sh.fragmentShader = `varying vec3 vRest, vRn;
      float lh(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float ln(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(mix(lh(i), lh(i + vec3(1,0,0)), f.x), mix(lh(i + vec3(0,1,0)), lh(i + vec3(1,1,0)), f.x), f.y), mix(mix(lh(i + vec3(0,0,1)), lh(i + vec3(1,0,1)), f.x), mix(lh(i + vec3(0,1,1)), lh(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float lhide(vec3 p){ vec3 q = p + .004 * vec3(ln(p * 160.), ln(p * 160. + 5.), ln(p * 160. + 9.)); float c = abs(ln(q * 620.) - .5) * 2.; float w = abs(ln(q * vec3(120., 190., 120.) + 7.) * .7 + ln(q * 340.) * .3 - .5) * 2.; return .5 * smoothstep(0., .4, c) + .6 * smoothstep(0., .12, w) + .3 * ln(p * 1100.); }
      ` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ridge = 0.;
        ${sx ? `{ float bk = smoothstep(.35, .7, vRn.x * ${sx.toFixed(1)}) * smoothstep(-.027, -.02, vRest.y) * smoothstep(.04, .028, vRest.y); float fan = (vRest.y + .03) * .16;
          for (int i = 0; i < 3; i++) { float z0 = -.0035 + float(i) * .0195, d = (vRest.z - mix(z0, .0155, fan * 3.)) / .0011; ridge += exp(-d * d) * bk * (.8 + .35 * step(.45, fract(vRest.y * 420.))); } }` : ''}
        float hide = lhide(vRest) + ridge * 3.2, wear = smoothstep(.45, .8, ln(vRest * 55.) * .6 + ln(vRest * 140.) * .5);
        diffuseColor.rgb *= mix(.6, 1.1, min(hide, 1.5) / 1.45); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.075, .056, .04), wear * .3 + ridge * .25);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + .16 * (1. - hide / 1.45) - .12 * wear, .5, 1.);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); float hx = dFdx(hide), hy = dFdy(hide); vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1);
          normal = normalize(abs(det) * normal - 0.00022 * sign(det) * (hx * r1 + hy * r2)); }`);
  };
  return m;
}

const dSeg = (p, d, a, b) => {           // distance of the segment a–b from the infinite line p + t·d
  let m = 1e9; for (let i = 0; i <= 8; i++) { const q = a.clone().lerp(b, i / 8).sub(p); m = Math.min(m, q.addScaledVector(d, -q.dot(d)).length()); } return m;
};
const X = V3(1, 0, 0), Y = V3(0, 1, 0), _q = new THREE.Quaternion();

class Hand {
  constructor(gltf, side) {
    this.side = side; this.sx = side === 'Right' ? 1 : -1;                     // the little finger is on the +x side of the right hand, −x of the left
    const root = gltf.scene; root.updateMatrixWorld(true);
    const B = this.B = {}; let mesh = null; root.traverse((o) => { if (o.isBone) B[o.name] = o; if (o.isSkinnedMesh) mesh = o; });
    // the file keeps every bone loose under the armature (headsets set each joint in space): string them into fingers
    for (const f of [...FING, 'thumb']) { const c = (f === 'thumb' ? ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'] : ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((k) => `${f}-finger-${k}`)); c.reduce((a, n) => (a.attach(B[n]), B[n]), B.wrist); }
    const g = refine(mesh.geometry), p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * GLOVE, p.getY(i) + n.getY(i) * GLOVE, p.getZ(i) + n.getZ(i) * GLOVE);
    mesh.geometry = g; mesh.material = leather(this.sx); mesh.frustumCulled = false;
    // the holder's frame = the wrist: −Z along the hand, +Y out of its back
    this.obj = new THREE.Group(); this.obj.scale.setScalar(SCALE);
    const inner = new THREE.Group(); inner.matrixAutoUpdate = false; inner.matrix.copy(B.wrist.matrixWorld).invert(); inner.add(root); this.obj.add(inner);
    this.obj.updateMatrixWorld(true);
    this.chains = Object.fromEntries(FING.map((f) => [f, ['proximal', 'intermediate', 'distal'].map((k) => B[`${f}-finger-phalanx-${k}`]).concat(B[f + '-finger-tip'])]));
    this.chains.thumb = [B['thumb-metacarpal'], B['thumb-phalanx-proximal'], B['thumb-phalanx-distal'], B['thumb-tip']];
    this.joints = Object.values(this.chains).flatMap((c) => c.slice(0, 3)); this.rest = new Map(this.joints.map((b) => [b, b.quaternion.clone()]));
    this.mcp = this.at(B['middle-finger-phalanx-proximal']);                    // in metres, holder frame
    this.len = this.mcp.length();
    // the glove's leather cuff over the wrist, flared a little, and black knit below it that goes up the sleeve
    const tube = (z0, z1, r0, r1, rip, mat) => { const prof = []; for (let i = 0; i <= 30; i++) { const t = i / 30; prof.push(new THREE.Vector2(lerp(r0, r1, t * t) + rip * Math.sin(t * 75), lerp(z0, z1, t))); } const m = new THREE.Mesh(new THREE.LatheGeometry(prof, 48).rotateX(Math.PI / 2).scale(1.06, 0.82, 1), mat); m.frustumCulled = false; this.obj.add(m); return m; };
    const cuffM = leather(); cuffM.side = THREE.DoubleSide;
    tube(-0.016, 0.034, 0.0305, 0.036, 0.0002, cuffM); this.knit = tube(0.0, 0.1, 0.0275, 0.031, 0.0007, new THREE.MeshStandardMaterial({ color: '#0c0c0b', roughness: 0.95, side: THREE.DoubleSide }));
    this.pose = { slab: this.snap(() => { for (const f of FING) this.bend(f, [0.0, 0.06, 0.05], this.beside(f)); this.thumb([-0.12, -0.02, 0.04, 0.04]); }), hug: this.snap(() => { for (const f of FING) this.bend(f, [0.62, 0.66, 0.4], this.beside(f)); this.thumb([-0.3, -0.3, 0.06, 0.06]); }), open: this.snap(() => { for (const f of FING) this.bend(f, [0.16, 0.26, 0.18]); this.thumb([0.0, 0.12, 0.1, 0.1]); }) };
  }
  at(b) { return this.obj.worldToLocal(b.getWorldPosition(V3())).multiplyScalar(SCALE); }
  reset() { for (const [b, q] of this.rest) b.quaternion.copy(q); }
  bend(f, a, spread = 0) { this.chains[f].slice(0, 3).forEach((b, i) => { b.quaternion.copy(this.rest.get(b)); if (!i && spread) b.quaternion.premultiply(_q.setFromAxisAngle(Y, spread)); b.quaternion.multiply(_q.setFromAxisAngle(X, -a[i])); }); this.chains[f][0].updateMatrixWorld(true); }
  /** How far a finger has to turn in the palm's plane to lie beside the middle one (the scan has them spread). */
  beside(f) { const a = (q) => { const c = this.chains[q], d = this.at(c[3]).sub(this.at(c[0])); return Math.atan2(d.x, -d.z); }; const m = (this.mid ??= Object.fromEntries(FING.map((q) => [q, a(q)]))); return (m[f] - m.middle) * 0.75; }
  // metacarpal: swing across the palm, flex; then the two phalanges
  thumb([sw, m, p, d]) { const c = this.chains.thumb; c.slice(0, 3).forEach((b) => b.quaternion.copy(this.rest.get(b))); c[0].quaternion.multiply(_q.setFromAxisAngle(Y, sw * this.sx)).multiply(_q.setFromAxisAngle(X, -m)); c[1].quaternion.multiply(_q.setFromAxisAngle(X, -p)); c[2].quaternion.multiply(_q.setFromAxisAngle(X, -d)); c[0].updateMatrixWorld(true); }
  snap(fn) { this.reset(); fn(); const s = new Map(this.joints.map((b) => [b, b.quaternion.clone()])); this.reset(); this.obj.updateMatrixWorld(true); return s; }

  /* Wrap the hand round a bar of radius r. The bar runs along the knuckles (they slope back toward the little finger), off
     below the base of the fingers by its radius and the flesh. Returns what the arm needs: the bar's centre and frame in the hand. */
  wrap(name, r, { fwd = 0.001, flesh = 0.018, fr = 0.0082, trigger = false, fist = false, limit = [1.45, 1.8, 1.25] } = {}) {
    this.reset(); this.obj.updateMatrixWorld(true);
    const K = (f) => this.at(this.chains[f][0]);
    const ax = K('pinky').sub(K('index')); ax.y *= 0.4; ax.normalize();                       // index → little finger
    const F = V3(0, 0, -1).addScaledVector(ax, ax.z).normalize(), D = V3().crossVectors(F, ax).multiplyScalar(this.sx).normalize(); if (D.y < 0) D.negate();
    const C = K('middle').lerp(K('ring'), 0.35).addScaledVector(F, fwd).addScaledVector(D, -(r + flesh));
    const info = { C, ax, F, D, r }, R = r + fr;
    info.angles = {};
    this.pose[name] = this.snap(() => {
      if (fist) for (const f of FING) {          // a closed fist: all three bones of a finger lie on the bar at once, the last one curls in under the palm
        const c = this.chains[f], side = this.beside(f) * 0.6, D3 = (q) => q.sub(C).addScaledVector(ax, -q.dot(ax)).length();
        const cost = (a) => { this.bend(f, a, side); const q = c.map((b) => this.at(b)); let e = 0; for (let j = 0; j < 3; j++) { const d = dSeg(C, ax, q[j], q[j + 1]), w = [0.35, 1, 1.3][j]; e += w * Math.abs(d - R) + 5 * Math.max(0, R - 0.0008 - d); } return e + 0.8 * Math.abs(D3(q[3]) - R - 0.001) + 0.0016 * Math.abs(a[2] - 0.62 * a[1]) + 0.0006 * Math.abs(a[0] - 0.95); };
        let best = [0.9, 1.3, 0.8], be = cost(best), step = 0.4;
        for (let it = 0; it < 16; it++) { let moved = false; for (let i = 0; i < 3; i++) for (const s of [-step, step]) { const t = best.slice(); t[i] = Math.min([1.5, 1.85, 1.3][i], Math.max(0.1, t[i] + s)); const e = cost(t); if (e < be) { be = e; best = t; moved = true; } } if (!moved) step *= 0.6; }
        this.bend(f, best, side); info.angles[f] = best.map((x) => +x.toFixed(2));
      } else for (const f of FING) {
        const a = [0, 0, 0], c = this.chains[f];
        for (let j = 0; j < 3; j++) {
          const lim = trigger && f === 'index' ? [0.35, 0.45, 0.2][j] : limit[j];
          let prev = 1e9; for (let t = 0; t <= lim; t += 0.02) { const was = a[j]; a[j] = t; this.bend(f, a); const d = dSeg(C, ax, this.at(c[j]).lerp(this.at(c[j + 1]), j ? 0.15 : 0.45), this.at(c[j + 1])); if (d < R && d < prev) { a[j] = was; break; } prev = d; }
          this.bend(f, a);
        }
        info.angles[f] = a.map((x) => +x.toFixed(2));
      }
      // the thumb: round the other side, its pad on the fingers' middle joints
      const want = C.clone().addScaledVector(ax, -0.006).addScaledVector(D, -(r + 0.017)).addScaledVector(F, trigger ? 0.02 : 0.004);
      if (fist) { const q = this.chains.middle.map((b) => this.at(b)), m = q[1].clone().lerp(q[2], 0.55), o = m.clone().sub(C); o.addScaledVector(ax, -o.dot(ax)).normalize(); want.copy(m).addScaledVector(o, 0.0175).addScaledVector(ax, -0.004); }
      const fs = FING.slice(0, 2).flatMap((f) => [0, 1, 2].map((j) => [this.at(this.chains[f][j]), this.at(this.chains[f][j + 1])]));
      const cost = (a) => {
        this.thumb(a); const q = this.chains.thumb.map((b) => this.at(b)); let e = q[3].distanceTo(want) * 1.0;
        for (let j = 1; j < 3; j++) { const d = dSeg(C, ax, q[j], q[j + 1]); e += 6 * Math.max(0, r + 0.0095 - d); }
        for (const [s, t] of fs) for (let i = 1; i <= 4; i++) { const x = q[2].clone().lerp(q[3], i / 4), m = s.clone().lerp(t, 0.5); e += 1.5 * Math.max(0, 0.0165 - Math.min(x.distanceTo(s), x.distanceTo(m), x.distanceTo(t))); }
        return e + 0.0012 * (Math.abs(a[0]) + a[2] * 0.5 + a[3] * 0.5);
      };
      const lo = [-0.9, -0.5, -0.1, -0.1], hi = [0.9, 0.9, 1.0, 1.2]; let best = [0, 0.3, 0.4, 0.4], be = cost(best), step = 0.5;
      for (let it = 0; it < 14; it++) { let moved = false; for (let i = 0; i < 4; i++) for (const s of [-step, step]) { const t = best.slice(); t[i] = Math.min(hi[i], Math.max(lo[i], t[i] + s)); const e = cost(t); if (e < be) { be = e; best = t; moved = true; } } if (!moved) step *= 0.55; }
      info.thumb = best.map((x) => +x.toFixed(2)); info.thumbErr = +be.toFixed(4); this.thumb(best);
    });
    return (this[name] = info);
  }
  /* fingers for this frame: mix = { pose: weight }, and how closed (0…1) with every finger a beat after the one before (or { finger: 0…1 }) */
  apply(mix, close = null) {
    const e = mix.fit ? [] : Object.entries(mix).filter(([, w]) => w > 0.001);
    if (mix.fit) {          // (bent finger by finger: conform)
      for (const [f, ch] of Object.entries(this.chains)) for (let i = 0; i < 3; i++) { const b = ch[i], c = mix.fit[f] ?? 0; b.quaternion.copy(this.pose.slab.get(b)).slerp(this.pose.hug.get(b), Math.min(1, c)); if (c > 1 && f !== 'thumb') b.quaternion.multiply(_q.setFromAxisAngle(X, (1 - c) * 1.5)); }
      return;
    }
    for (const [f, c] of Object.entries(this.chains)) {
      const lag = { index: 0, middle: 0.07, ring: 0.14, pinky: 0.2, thumb: 0.25 }[f];
      let k = 1; if (close !== null && typeof close === 'object') k = close[f] ?? 1; else if (close !== null) { k = Math.min(1, Math.max(0, (close - lag) / (1 - 0.25))); k = k * k * (3 - 2 * k); }
      for (let i = 0; i < 3; i++) { const b = c[i]; let sum = 0; for (const [n, w] of e) { const q = this.pose[n].get(b); sum += w; if (sum === w) b.quaternion.copy(q); else b.quaternion.slerp(q, w / sum); } if (k < 1) b.quaternion.slerp(this.pose.open.get(b), 1 - k); else if (k > 1) b.quaternion.multiply(_q.setFromAxisAngle(X, (1 - k) * 1.5)); }
    }
  }
  /** A hand laid on something soft-edged: dist(q) = how far a point (world) is from it, M = the holder's matrix there, n = out of it. The palm is lifted
      along n until nothing of it is under the cloth, then every finger is bent from straight (slab) to round (hug) until it meets it.
      → { up: m along n, c: { index: 0…1, … } } */
  conform(dist, M, n, { names = null, most = 1.15 } = {}) {
    if (!this.reach) {          // where the joints' undersides are in the holder's frame, for eight ways of bending
      const K = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => i / 7 * 1.15), mix = (c) => { this.reset(); for (const [f, ch] of Object.entries(this.chains)) for (let i = 0; i < 3; i++) { const b = ch[i], a = this.pose.slab.get(b), h = this.pose.hug.get(b); b.quaternion.copy(a).slerp(h, Math.min(1, c)); if (c > 1 && f !== 'thumb') b.quaternion.multiply(_q.setFromAxisAngle(X, (1 - c) * 1.5)); } this.obj.updateMatrixWorld(true); };
      this.reach = {}; for (const [f, ch] of Object.entries(this.chains)) this.reach[f] = K.map((c) => { mix(c); const P = ch.map((b) => this.at(b)); return [P[1].clone().lerp(P[2], 0.5), P[2], P[2].clone().lerp(P[3], 0.6), P[3]]; }); this.K = K;
      mix(0); const k = (f) => this.at(this.chains[f][0]), D = this.flat.D; this.palm = [k('index'), k('pinky'), k('middle').multiplyScalar(0.55).add(k('index').multiplyScalar(0.2)), k('pinky').multiplyScalar(0.45), k('index').multiplyScalar(0.4)].map((p) => p.addScaledVector(D, -0.016)); this.reset();
    }
    const q = V3(), at = (p, up) => dist(q.copy(p).applyMatrix4(M).addScaledVector(n, up)); let up = 0; for (let i = 0; i < 2; i++) { let lo = 0; for (const p of this.palm) lo = Math.min(lo, at(p, up)); up -= lo; }
    const c = {}; for (const f in this.reach) { const L = this.reach[f]; let was = null, r = Math.min(most, 1.15); for (let i = 0; i < L.length; i++) { let d = 9; for (const p of L[i]) d = Math.min(d, at(p, up) - (f === 'thumb' ? 0.011 : 0.0095)); if (d < 0) { r = i ? this.K[i - 1] + (this.K[i] - this.K[i - 1]) * was / (was - d || 1) : 0; break; } was = d; if (this.K[i] >= most) { r = most; break; } } c[f] = r; } void names;
    return { up, c };
  }
  palmWorld() { return this.obj.localToWorld(this.mcp.clone().multiplyScalar(1 / SCALE)); }
  // the knit belongs to the forearm: it runs back along it however the wrist is bent
  sleeve(dir) { this.knit.quaternion.setFromUnitVectors(V3(0, 0, 1), dir.clone().applyQuaternion(this.obj.quaternion.clone().invert()).normalize()); }
  // the hand's orientation for a bar along `ax` (his left → right), turned `th` round it: 0 = fingers level at the wall, + = pointing up
  onBar(name, ax, f, u, th) {
    const I = this[name], a = ax.clone().multiplyScalar(this.sx), F = f.clone().multiplyScalar(Math.cos(th)).addScaledVector(u, Math.sin(th)); F.addScaledVector(a, -F.dot(a)).normalize();
    // (a hand can only be turned, never mirrored: with ax and f given its back can look one way only; when u asked for the other one the hand came out twisted along the bar)
    const D = V3().crossVectors(a, F), L = new THREE.Matrix4().makeBasis(I.ax, I.F, I.D); if (L.determinant() < 0) D.negate();
    const W = new THREE.Matrix4().makeBasis(a, F, D);
    const q = new THREE.Quaternion().setFromRotationMatrix(W.multiply(L.transpose()));
    return { q, off: I.C.clone().applyQuaternion(q) };          // the wrist goes to bar − off
  }
}

export async function loadHands() {
  const L = new GLTFLoader(), [r, l] = await Promise.all(['right', 'left'].map((s) => L.loadAsync(URL_ + s + '.glb')));
  const H = { Right: new Hand(r, 'Right'), Left: new Hand(l, 'Left') };
  for (const h of Object.values(H)) {
    h.wrap('flat', 0.0005); h.wrap('bar', 0.012); h.wrap('rim', 0.05, { fwd: 0.014, limit: [0.5, 0.5, 0.35] });
    h.wrap('pistol', 0.019, { trigger: h.side === 'Right' }); h.wrap('guard', 0.027, { fwd: 0.006 });
  }
  return H;
}
