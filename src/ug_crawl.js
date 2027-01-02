// Kanál K-7 — the crawl: thirteen metres through the collapse in the fifth run. The roof has come down; somebody dug a
// way through the heap, winding round the big pieces, and propped it with bed boards. One tunnel skin swept along a curved
// centre line (packed earth with lumps in it, wet clay underfoot), roof slabs lying across it, timber frames, loose chunks.
// Everything else (who may go where, how he lies down, the body's bend) asks the centre line: PATH.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { bakeSet } from './ug_render.js';
import * as TEX from './ug_tex.js';

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const HW = 1.2, TOP = 2.2;

/* ───────────── The centre line ───────────── (al = metres along the run, x = across it) */
const A = 17.2, Z = 30.2, AMP = 0.58, K = Math.PI * 3 / 10.6;
export const PATH = {
  A, Z, L: Z - A,
  x(al) { const t = clamp(al - A - 1.2, 0, 10.6); return AMP * Math.cos(K * t); },
  slope(al) { const t = al - A - 1.2; return t < 0 || t > 10.6 ? 0 : -AMP * K * Math.sin(K * t); },
  w(al) { const t = al - A; return 0.43 + 0.07 * Math.sin(t * 1.3 + 1) - 0.05 * bump(t, 8.6, 0.9) + 0.1 * bump(t, 5.2, 1.0) + 0.06 * (bump(t, 0, 0.5) + bump(t, Z - A, 0.5)); },       // half width
  h(al) { const t = al - A; return 0.75 + 0.05 * Math.sin(t * 0.9) + 0.2 * bump(t, 5.2, 1.1) - 0.13 * bump(t, 8.7, 1.0) + 0.06 * (bump(t, 0, 0.5) + bump(t, Z - A, 0.5)); },        // height
};
function bump(t, c, w) { const d = (t - c) / w; return Math.exp(-d * d); }

/* ───────────── Noise on the CPU ───────────── */
const h3 = (x, y, z) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); n = Math.imul(n ^ (n >>> 13), 1103515245); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
function n3(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = (t) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k);
  const c = (a, b, d) => h3(i + a, j + b, k + d);
  return lerp(lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v), lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
const fbm = (x, y, z, o = 4) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { s += a * n3(x, y, z); t += a; x = x * 2.03 + 7.1; y = y * 2.03 + 3.7; z = z * 2.03 + 1.3; a *= 0.5; } return s / t; };
function cell(x, y, z) {       // [distance to the border between the two nearest lumps, the lump's id]
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let a = 9, b = 9, id = 0;
  for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (let r = -1; r <= 1; r++) {
    const X = i + p, Y = j + q, W = k + r, d = Math.hypot(X + h3(X, Y, W) - x, Y + h3(X + 91, Y, W) - y, W + h3(X, Y + 57, W) - z);
    if (d < a) { b = a; a = d; id = h3(X, Y, W + 33); } else if (d < b) b = d;
  }
  return [b - a, id];
}

/* ───────────── The skin's cross-section ───────────── a = 0: right, π/2: up, −π/2: down */
function section(al, a) {
  const w = PATH.w(al), h = PATH.h(al), c = h * 0.45, co = Math.cos(a), si = Math.sin(a), hy = si > 0 ? h - c : c, n = si > 0 ? 2.7 : 5;
  const r = 1 / Math.pow(Math.pow(Math.abs(co) / w, n) + Math.pow(Math.abs(si) / hy, n), 1 / n);
  return [co * r, c + si * r];
}
function skin(al, a, smoothEnd = 0) {       // → [x, y, how much floor]
  const [dx, y0] = section(al, a), cx = PATH.x(al), x = cx + dx, floor = smooth((0.16 - y0) / 0.14), co = Math.cos(a), si = Math.sin(a);
  let d = (fbm(al * 1.5, x * 1.5, y0 * 1.5 + 9, 4) - 0.5) * 0.26;                         // hollows and bulges
  const [e, id] = cell(al * 3.6, x * 3.6 + 5, y0 * 3.6); if (id > 0.42) d -= smooth(e / 0.4) * (0.035 + 0.05 * id);         // lumps standing out of the earth
  const [e2, id2] = cell(al * 8, x * 8, y0 * 8 + 5); if (id2 > 0.5) d -= smooth(e2 / 0.45) * 0.022;
  d = clamp(d, -0.085, 0.16) * (1 - floor) * (1 - smoothEnd * 0.5);
  const fy = floor * (0.022 + (fbm(al * 1.2, x * 2.2, 3, 4) - 0.5) * 0.07 + (fbm(al * 7, x * 7, 8, 3) - 0.5) * 0.022);
  return [x + co * d, Math.max(0.004, y0 + si * d * 0.8 + fy), floor];
}
export function floorY(al, x) { return skin(al, Math.atan2(-0.35, x - PATH.x(al)))[1]; }

/* ───────────── Build ───────────── */
export function buildCrawl({ renderer, s, segPoint, mesh, M, pbr, rnd, quick = false }) {
  const N = quick ? 1024 : 2048;
  const sets = { rub: bakeSet(renderer, N, N, TEX.RUBBLE, 3.6), mud: bakeSet(renderer, N, N, TEX.MUD, 3.2), brk: bakeSet(renderer, 1024, 1024, TEX.BROKEN, 3.2), wood: bakeSet(renderer, 1024, 512, TEX.WOOD, 3.0) };
  const rock = pbr(sets.brk, { side: THREE.DoubleSide }), wood = pbr(sets.wood);
  // the skin: earth on the walls, clay on the floor, the border eaten by the relief
  const earth = pbr(sets.rub, { side: THREE.DoubleSide, aoMap: null });
  earth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { mA: { value: sets.mud.alb }, mN: { value: sets.mud.nrm }, mO: { value: sets.mud.orm }, rO: { value: sets.rub.orm } });
    sh.vertexShader = 'attribute float aFloor; varying float vFl; varying vec3 vWp, vWn;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFl = aFloor; vWp = (modelMatrix * vec4(position, 1.)).xyz / 1.4; vWn = mat3(modelMatrix) * normal;');
    // projected along the three axes by the normal: the relief is far too folded for any unwrapping; the clay comes from above
    sh.fragmentShader = `varying float vFl; varying vec3 vWp, vWn; uniform sampler2D mA, mN, mO, rO; float kF; vec3 tB, tX;
      vec3 tri(sampler2D t){ return texture2D(t, vWp.zy).rgb * tB.x + texture2D(t, vWp.xz + .37).rgb * tB.y + texture2D(t, vWp.xy + .71).rgb * tB.z; }\n` + sh.fragmentShader
      .replace('#include <map_fragment>', `vec3 wN = normalize(vWn); tB = pow(abs(wN), vec3(5.)); tB /= tB.x + tB.y + tB.z;
        vec3 cA = tri(map), cO = tri(rO); vec3 cM = texture2D(mA, vWp.zx).rgb;
        kF = smoothstep(.40, .60, vFl + (dot(cM, vec3(2.)) - dot(cA, vec3(1.2))) * .6); diffuseColor.rgb *= mix(cA * cO.r, cM, kF);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(cO.g, texture2D(mO, vWp.zx).g, kF);')
      .replace('#include <normal_fragment_maps>', `{ vec3 nx = texture2D(normalMap, vWp.zy).xyz * 2. - 1., ny = texture2D(normalMap, vWp.xz + .37).xyz * 2. - 1., nz = texture2D(normalMap, vWp.xy + .71).xyz * 2. - 1., nm = texture2D(mN, vWp.zx).xyz * 2. - 1.;
        vec3 a = vec3(nx.xy + wN.zy, abs(nx.z) * wN.x).zyx, b = vec3(ny.xy + wN.xz, abs(ny.z) * wN.y).xzy, c = vec3(nz.xy + wN.xy, abs(nz.z) * wN.z), m = vec3(nm.y, 0., nm.x) + wN;
        normal = normalize((viewMatrix * vec4(normalize(mix(a * tB.x + b * tB.y + c * tB.z, m, kF)), 0.)).xyz); }`);
  };
  earth.customProgramCacheKey = () => 'crawl-skin';

  const pos = [], uv = [], col = [], fl = [], idx = [];
  const NA = 84, DA = 0.045, NL = Math.round(PATH.L / DA), a0 = -Math.PI / 2;
  const push = (al, x, y, u, v, f, shade) => { const p = segPoint(s, al, x, y); pos.push(p.x, p.y, p.z); uv.push(u, v); fl.push(f); col.push(shade, shade, shade * 0.97); };
  for (let i = 0; i <= NL; i++) {
    const al = A + i / NL * PATH.L;
    for (let j = 0; j <= NA; j++) {
      const a = a0 + j / NA * Math.PI * 2, [x, y, f] = skin(al, j === NA ? a0 : a);
      push(al, x, y, al / 1.4, j / NA * 2, f, 0.8 + 0.4 * fbm(al * 0.9, x, y, 3));
    }
  }
  const W1 = NA + 1;
  for (let i = 0; i < NL; i++) for (let j = 0; j < NA; j++) { const a = i * W1 + j; idx.push(a, a + W1, a + 1, a + 1, a + W1, a + W1 + 1); }
  // the faces: from the mouth's rim out to the culvert's walls, the heap sloping toward you
  const box = (x, y, co, si) => {       // out from (x, y) to the culvert's walls
    let t = 9; if (co > 1e-5) t = Math.min(t, (HW + 0.03 - x) / co); if (co < -1e-5) t = Math.min(t, (-HW - 0.03 - x) / co);
    if (si > 1e-5) t = Math.min(t, (TOP + 0.03 - y) / si); if (si < -1e-5) t = Math.min(t, (y + 0.03) / -si); return t;
  };
  const faceAt = (face, x, y) => {      // how far the heap stands out in front of the mouth at (x, y)
    const al = face ? Z : A, mx = PATH.x(al), w = PATH.w(al), h = PATH.h(al), d = Math.max(Math.abs(x - mx) - w, y - h), r = smooth(d / 0.5);
    const slope = 1.15 * (1 - y / 2.4) + 0.12 + 0.28 * (fbm(x * 1.6 + face * 9, y * 1.6, 4, 4) - 0.5) * 2;
    const [e, id] = cell(x * 3.2 + face * 7, y * 3.2, 2), lump = id > 0.4 ? smooth(e / 0.4) * 0.07 * id : 0;
    return r * Math.max(0.05, slope) + lump * smooth(d / 0.15);
  };
  for (const face of [0, 1]) {
    const al = face ? Z : A, base = pos.length / 3, NR = 34, sg = face ? 1 : -1;
    for (let k = 0; k <= NR; k++) for (let j = 0; j <= NA; j++) {
      const a = a0 + (j === NA ? 0 : j) / NA * Math.PI * 2, [x0, y0, f] = skin(al, a), co = Math.cos(a), si = Math.sin(a), q = Math.pow(k / NR, 1.25);
      const T = Math.max(0, box(x0, y0, co, si)), x = x0 + co * T * q, y = y0 + si * T * q;
      push(al + sg * faceAt(face, x, y) * (k ? 1 : 0), x, Math.max(y, si < -0.3 ? 0.004 : -0.2), x / 1.4 + 0.3, y / 1.4 + (j / NA) * 0.0, f * (1 - q) * 0.9, 0.75 + 0.45 * fbm(x * 2, y * 2, face * 5, 3));
    }
    for (let k = 0; k < NR; k++) for (let j = 0; j < NA; j++) { const a = base + k * W1 + j; if (face) idx.push(a, a + W1, a + 1, a + 1, a + W1, a + W1 + 1); else idx.push(a, a + 1, a + W1, a + 1, a + W1 + 1, a + W1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aFloor', new THREE.Float32BufferAttribute(fl, 1)); g.setIndex(idx);
  g.computeVertexNormals();
  {       // the normals must look into the hollow; close the seam under the belly
    const P = g.attributes.position, Nn = g.attributes.normal; let sum = 0; const c = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 10; i < NL; i += 25) { const al = A + i / NL * PATH.L; c.copy(segPoint(s, al, PATH.x(al), 0.35)); for (let j = 0; j < NA; j += 7) { v.fromBufferAttribute(P, i * W1 + j); sum += c.clone().sub(v).normalize().dot(new THREE.Vector3().fromBufferAttribute(Nn, i * W1 + j)); } }
    if (sum < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); for (let i = 0; i < Nn.count; i++) Nn.setXYZ(i, -Nn.getX(i), -Nn.getY(i), -Nn.getZ(i)); }
    for (let i = 0; i < Nn.count / W1; i++) { const a = i * W1, b = a + NA, n = new THREE.Vector3().fromBufferAttribute(Nn, a).add(new THREE.Vector3().fromBufferAttribute(Nn, b)).normalize(); Nn.setXYZ(a, n.x, n.y, n.z); Nn.setXYZ(b, n.x, n.y, n.z); }
  }
  const hide = [mesh(g, earth, { cast: true })];

  /* loose chunks: a ball cut by a dozen planes, the edges worn */
  const uvBox = (g_, k) => {
    g_ = g_.toNonIndexed(); const p = g_.attributes.position, u = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); const n = b.clone().sub(a).cross(c.clone().sub(a)), ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      [a, b, c].forEach((v, q) => { const [m, n_] = ax > ay && ax > az ? [v.z, v.y] : ay > az ? [v.x, v.z] : [v.x, v.y]; u[(i + q) * 2] = m / k; u[(i + q) * 2 + 1] = n_ / k; }); }
    g_.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g_.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3)); return g_;
  };
  const chunk = (seed, det = 5) => {
    let q = new THREE.IcosahedronGeometry(1, det); q.deleteAttribute('uv'); q.deleteAttribute('normal'); q = mergeVertices(q, 1e-4);
    const P = q.attributes.position, v = new THREE.Vector3(), pl = [];
    for (let i = 0; i < 11; i++) { const z = h3(seed, i, 1) * 2 - 1, t = h3(seed, i, 2) * 6.283, r = Math.sqrt(1 - z * z); pl.push([new THREE.Vector3(r * Math.cos(t), z, r * Math.sin(t)), 0.5 + 0.28 * h3(seed, i, 3)]); }
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i);
      for (let it = 0; it < 2; it++) for (const [n, d] of pl) { const e = v.dot(n) - d; if (e > 0) v.addScaledVector(n, -e * 0.97); }
      v.multiplyScalar(1 + (fbm(v.x * 3 + seed, v.y * 3, v.z * 3, 4) - 0.5) * 0.16 + (fbm(v.x * 11, v.y * 11 + seed, v.z * 11, 3) - 0.5) * 0.05); P.setXYZ(i, v.x, v.y * 0.85, v.z);
    }
    q.computeVertexNormals(); return uvBox(q, 3.2);
  };
  const brick = (() => { const b = new THREE.BoxGeometry(0.29, 0.065, 0.14, 12, 4, 7), P = b.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const e = fbm(v.x * 18, v.y * 18 + 4, v.z * 18, 3), k = 1 - 0.05 * e - (v.x > 0.06 && v.z > 0.0 ? 0.25 * e * (v.x - 0.06) * 8 : 0); P.setXYZ(i, v.x * k, v.y * (1 - 0.06 * e), v.z * k); } let q = b.clone(); q.deleteAttribute('uv'); q.deleteAttribute('normal'); q = mergeVertices(q, 1e-4); q.computeVertexNormals(); return uvBox(q, 0.5); })();
  const kinds = [chunk(3), chunk(14), chunk(29), chunk(41), brick, chunk(5, 2), chunk(8, 2)], lists = kinds.map(() => []);
  const E = new THREE.Euler(), Q = new THREE.Quaternion();
  const drop = (k, al, x, y, r, tint = null) => { E.set(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3); const f = k === 4 ? r : r * (0.8 + 0.4 * rnd()); lists[k].push([new THREE.Matrix4().compose(segPoint(s, al, x, y), Q.setFromEuler(E).clone(), new THREE.Vector3(f, r * (k === 4 ? 1 : 0.65 + 0.4 * rnd()), k === 4 ? r : r * (0.8 + 0.4 * rnd()))), tint || new THREE.Color(1.0, 0.9, 0.78).multiplyScalar((r < 0.03 ? 0.22 : 0.42) + 0.3 * rnd())]); };
  const RED = () => new THREE.Color(0.78, 0.34, 0.23).multiplyScalar(0.6 + 0.4 * rnd());
  const any = (r = 1) => (r < 0.03 ? 5 + Math.floor(rnd() * 2) : Math.floor(rnd() * 4));
  for (const face of [0, 1]) {
    const al = face ? Z : A, sg = face ? 1 : -1, mx = PATH.x(al), w = PATH.w(al), h = PATH.h(al);
    for (let i = 0; i < 260; i++) {
      const r = 0.035 + 0.2 * rnd() ** 2.6, x = (rnd() * 2 - 1) * (HW - 0.05), y = rnd() ** 1.15 * 2.1;
      if (Math.abs(x - mx) < w + r * 0.9 && y < h + r * 0.9) continue;                      // the mouth stays clear
      const bk = rnd() < 0.16; drop(bk ? 4 : any(), al + sg * (faceAt(face, x, y) + r * 0.15), x, Math.max(y, 0.02), bk ? 1 : r, bk ? RED() : null);
    }
    for (let i = 0; i < 70; i++) {      // rolled out onto the floor; nothing big where he lies down
      const r = 0.015 + 0.07 * rnd() ** 2, x = (rnd() * 2 - 1) * 1.1, o = 1.0 + rnd() ** 1.5 * 1.7;
      if (Math.abs(x) < 0.42 || (Math.abs(x - mx) < 0.42 && r > 0.03)) continue;
      drop(any(r), al + sg * o, x, r * 0.35, r);
    }
  }
  for (let i = 0; i < 420; i++) {       // along the foot of the walls inside, and gravel on the way
    const al = A + 0.2 + rnd() * (PATH.L - 0.4), side = rnd() < 0.5 ? -1 : 1, big = rnd() < 0.3, w = PATH.w(al);
    const r = big ? 0.03 + 0.075 * rnd() ** 1.6 : 0.006 + 0.014 * rnd(), x = PATH.x(al) + (big ? side * (w - r * 0.25 - 0.02) : (rnd() * 2 - 1) * (w - 0.1));
    const bk = big && rnd() < 0.2; drop(bk ? 4 : any(r), al, x, floorY(al, x) + r * 0.3, bk ? 0.85 : r, bk ? RED() : null);
  }
  for (let k = 0; k < kinds.length; k++) {
    const im = new THREE.InstancedMesh(kinds[k], rock, lists[k].length); lists[k].forEach(([m, c], i) => { im.setMatrixAt(i, m); im.setColorAt(i, c); });
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false; mesh.parent().add(im);
  }

  /* roof slabs: precast panels broken across, bars sticking out of the break */
  const rot0 = Math.atan2(s.dir.x, s.dir.z), bar = (pts, r, mat = M.rusty) => { const m = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, r, 7), mat, { cast: true }); return m; };
  const slab = (al, x, y, L, w, t, rx, ry, rz) => {
    let q = new THREE.BoxGeometry(w, t, L, 26, 5, 34); q.deleteAttribute('uv'); q.deleteAttribute('normal'); q = mergeVertices(q, 1e-4); const P = q.attributes.position, v = new THREE.Vector3(), sd = al * 3.1;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); const ez = Math.abs(v.z) / (L / 2), ex = Math.abs(v.x) / (w / 2), n = fbm(v.x * 5 + sd, v.y * 9, v.z * 3, 4), m = fbm(v.x * 16 + sd, v.y * 16, v.z * 16, 3);
      v.z *= 1 - smooth((ez - 0.6) / 0.4) * (0.22 * n + 0.07 * m); v.x *= 1 - smooth((ex - 0.8) / 0.2) * 0.07 * m; v.y += (m - 0.5) * 0.012; P.setXYZ(i, v.x, v.y, v.z);
    }
    q.computeVertexNormals(); const m = mesh(uvBox(q, 1.0), rock, { cast: true }); m.position.copy(segPoint(s, al, x, y)); m.rotation.set(rx, rot0 + ry, rz, 'YXZ'); m.updateMatrixWorld(true);
    for (const e of [-1, 1]) for (let i = 0; i < 4; i++) { const bx = (i / 3 - 0.5) * w * 0.8, l = 0.1 + rnd() * 0.22, b = m.localToWorld(new THREE.Vector3(bx, -t * 0.22, e * L * 0.4)), c = m.localToWorld(new THREE.Vector3(bx + (rnd() - 0.5) * 0.04, -t * 0.24, e * (L * 0.5 + l * 0.4))), d = m.localToWorld(new THREE.Vector3(bx + (rnd() - 0.5) * 0.14, -t * 0.3 - rnd() * 0.05, e * (L * 0.5 + l))); bar([b, c, d], 0.006); }
    return m;
  };
  const roof = (al, L, w, rx, ry, rz, dy = 0) => slab(al, PATH.x(al), PATH.h(al) + 0.045 + dy, L, w, 0.14, rx, ry, rz);
  roof(A + 0.55, 1.5, 1.25, 0.05, 0.1, -0.05); roof(A + 2.35, 1.7, 1.1, -0.05, -0.5, 0.06); roof(A + 8.75, 1.5, 1.05, 0.03, 0.45, -0.07); roof(A + 11.9, 1.8, 1.2, -0.04, 0.12, 0.04);
  slab(A - 0.35, -0.5, 0.95, 1.5, 0.95, 0.14, 0.9, 0.5, 0.2); slab(A - 0.2, 0.55, 1.45, 1.3, 1.1, 0.14, 0.75, -0.2, -0.1); slab(Z + 0.35, 0.45, 1.0, 1.5, 0.9, 0.14, -0.95, 0.4, -0.2); slab(Z + 0.15, -0.5, 1.5, 1.2, 1.0, 0.14, -0.7, -0.1, 0.1);

  /* timber: sleepers and bed boards, propped in a hurry */
  const beam = (a, b, w, t, roll = 0) => {
    const L = a.distanceTo(b); let q = new THREE.BoxGeometry(t, w, L, 4, 5, Math.round(L / 0.03)); const P = q.attributes.position, v = new THREE.Vector3(), sd = a.x * 7 + a.z;
    const u = q.attributes.uv, Nn = q.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); const nx = Nn.getX(i), ny = Nn.getY(i), nz = Nn.getZ(i);
      if (Math.abs(nz) > 0.5) u.setXY(i, v.x / 0.9, v.y / 0.45); else u.setXY(i, v.z / 1.1 + sd, (Math.abs(nx) > 0.5 ? v.y : v.x + 0.21) / 0.42 + sd * 0.3);
      const c = Math.hypot(v.x / (t / 2), v.y / (w / 2)) > 1.2 ? 0.1 + 0.1 * fbm(v.z * 12 + sd, v.x * 20, v.y * 20, 3) : 0, e = (fbm(v.z * 5 + sd, v.x * 9, v.y * 9, 3) - 0.5) * 0.012; P.setXYZ(i, v.x * (1 - c) + e, v.y * (1 - c) + e, v.z + (Math.abs(nz) > 0.5 || Math.abs(Math.abs(v.z) - L / 2) < 1e-3 ? (fbm(v.x * 40, v.y * 40, sd, 2) - 0.5) * 0.02 : 0));
    }
    q.computeVertexNormals(); q.setAttribute('color', new THREE.BufferAttribute(new Float32Array(P.count * 3).fill(0.85 + 0.3 * rnd()), 3));
    const m = mesh(q, wood, { cast: true }); m.position.copy(a).lerp(b, 0.5); m.up.set(Math.sin(roll), Math.cos(roll), 0); m.lookAt(m.position.clone().add(b).sub(a)); return m;
  };
  const frame = (al, lean = 0) => {
    const w = PATH.w(al) - 0.03, h = PATH.h(al) - 0.035, t = Math.atan(PATH.slope(al)), at = (o, y, d = 0) => { const a = al - o * Math.sin(t) + d * Math.cos(t), x = PATH.x(al) + o * Math.cos(t) + d * Math.sin(t); return segPoint(s, a, x, y); };
    beam(at(-w, -0.02), at(-w + 0.02 + lean, h - 0.07), 0.1, 0.085, 0.1); beam(at(w, -0.02), at(w - 0.03 + lean, h - 0.07), 0.095, 0.09, -0.1);
    beam(at(-w - 0.1, h - 0.03 + lean * 0.4), at(w + 0.1, h - 0.025 - lean * 0.4), 0.085, 0.13);
    return at;
  };
  frame(A + 0.12, 0.02); frame(A + 3.6, -0.03); frame(A + 4.75, 0.02); frame(A + 6.3, 0.035); frame(A + 10.1, -0.02);
  // boards laid on the headers over the dug part
  for (let i = 0; i < 5; i++) { const o = (i - 2) * 0.17 + (rnd() - 0.5) * 0.03, p = (al) => segPoint(s, al, PATH.x(al) + o, PATH.h(al) + 0.02 + 0.012 * (i % 2)); beam(p(A + 3.5 + rnd() * 0.1), p(A + 4.95 + rnd() * 0.25), 0.02, 0.15); }
  // a cable and some bars hanging out of the roof
  for (let k = 0; k < 13; k++) {
    const al = A + 0.8 + rnd() * (PATH.L - 1.6), x = PATH.x(al) + (rnd() - 0.5) * PATH.w(al) * 1.3, h = PATH.h(al), sg = Math.sign(x - PATH.x(al)) || 1, l = 0.1 + rnd() * 0.13;
    bar([segPoint(s, al, x, h + 0.06), segPoint(s, al + 0.02, x + 0.01 * sg, h - l * 0.4), segPoint(s, al + 0.05 + rnd() * 0.06, x + 0.05 * sg, h - l * 0.8), segPoint(s, al + 0.1 + rnd() * 0.1, x + 0.12 * sg, h - l)], k % 4 ? 0.0055 : 0.009, k % 4 ? M.rusty : M.cable);
  }
  // somebody lived on this job: a tin mug, a spoon ground down to a trowel, a candle end (out — there is gas about)
  {
    const al = A + 5.35, x = PATH.x(al) + PATH.w(al) - 0.1, y = floorY(al, x), enamel = new THREE.MeshStandardMaterial({ color: '#8d9a93', roughness: 0.35, side: THREE.DoubleSide }), at = (da, dx, dy) => segPoint(s, al + da, x + dx, y + dy);
    const mug = mesh(new THREE.LatheGeometry([[0, 0], [0.036, 0], [0.039, 0.004], [0.04, 0.076], [0.0425, 0.079], [0.0385, 0.077], [0.037, 0.006], [0, 0.005]].map((q) => new THREE.Vector2(...q)), 36), enamel, { cast: true }); mug.position.copy(at(0, 0, 0));
    const han = mesh(new THREE.TorusGeometry(0.022, 0.0035, 8, 20, Math.PI * 1.1), enamel, { cast: true }); han.position.copy(at(-0.042, 0, 0.04)); han.rotation.set(0, rot0 + Math.PI / 2, Math.PI / 2);
    const can = mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.035, 16), new THREE.MeshStandardMaterial({ color: '#cbbf9c', roughness: 0.5 }), { cast: true }); can.position.copy(at(0.14, 0.02, 0.016));
    const wax = mesh(new THREE.SphereGeometry(0.024, 16, 8), can.material, {}); wax.scale.set(1, 0.18, 1.2); wax.position.copy(at(0.14, 0.02, 0.001));
    const bowl = mesh(new THREE.SphereGeometry(0.02, 18, 10, 0, 6.3, Math.PI / 2, Math.PI / 2), M.galv, { cast: true }); bowl.scale.set(0.8, 0.35, 1.3); bowl.position.copy(at(-0.17, -0.05, 0.012));
    bar([at(-0.19, -0.05, 0.01), at(-0.25, -0.04, 0.014), at(-0.32, -0.02, 0.008)], 0.0035, M.galv);
  }
  return { hide, PATH, skin, floorY, earth, rock, wood };
}
