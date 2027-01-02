// Leopoldovská vzbura — Mečiar's suit, built in three.js (no baked clothes): a three-piece pinstripe as in the 1990
// photos. Jacket shell with sloped padded shoulders, sleeve-head and centre-back seams, drape folds toward the armpits;
// wide notched lapels with a roll and the stripes running along them; the jacket's collar round the back of the neck;
// a breast-pocket welt; the button where the V closes; a waistcoat in the V with its own buttons; the shirt, its collar
// with points, a dark silk tie with a knot. Everything in the bust's space (m, y up, face toward +z).
import * as THREE from 'three';

const TAU = Math.PI * 2;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Pinstripe wool: 8 cm × 8 cm tile, chalk stripes every 1 cm, twill underneath. → { map, normalMap } */
function pinstripe({ base = [38, 41, 48], stripe = [92, 96, 104], N = 1024, every = 128 } = {}) {
  const H = new Float32Array(N * N), C = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const tw = 0.5 + 0.5 * Math.sin(((x + y) / N) * TAU * 160);                  // 2/2 twill, ~0.5 mm
    const nz = Math.random();
    const xs = ((x % every) + every) % every, d = Math.min(xs, every - xs);
    // the chalk stripe: ~0.7 mm wide, broken a little along its length (woven, not printed)
    const st = 0.8 * Math.exp(-(d * d) / 1.6) * (0.75 + 0.25 * Math.sin(y * 0.9 + Math.sin(y * 0.13) * 2.0)) * (0.85 + 0.15 * nz);
    H[y * N + x] = tw * 0.6 + nz * 0.25 + st * 0.5;
    const k = 0.9 + 0.12 * tw + 0.1 * (nz - 0.5), o = (y * N + x) * 4;
    for (let c = 0; c < 3; c++) C[o + c] = base[c] * k * (1 - st) + stripe[c] * st;
    C[o + 3] = 255;
  }
  const cm = document.createElement('canvas'); cm.width = cm.height = N; cm.getContext('2d').putImageData(new ImageData(C, N, N), 0, 0);
  const NM = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = H[y * N + (x + 1) % N] - H[y * N + (x + N - 1) % N], dy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x];
    const nx = -dx * 0.9, ny = -dy * 0.9, l = Math.hypot(nx, ny, 1), o = (y * N + x) * 4;
    NM[o] = (nx / l * 0.5 + 0.5) * 255; NM[o + 1] = (ny / l * 0.5 + 0.5) * 255; NM[o + 2] = (1 / l * 0.5 + 0.5) * 255; NM[o + 3] = 255;
  }
  const cn = document.createElement('canvas'); cn.width = cn.height = N; cn.getContext('2d').putImageData(new ImageData(NM, N, N), 0, 0);
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
  return { map: mk(cm, true), normalMap: mk(cn, false) };
}

/** Plain fabric normal (shirt weave, silk). */
function weave(N = 256, k = 64, amp = 0.25) {
  const H = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) H[y * N + x] = amp * Math.sin((x / N) * TAU * k) + amp * Math.sin((y / N) * TAU * k) + (Math.random() - 0.5) * 0.2;
  const D = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = H[y * N + (x + 1) % N] - H[y * N + (x + N - 1) % N], dy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x];
    const l = Math.hypot(dx, dy, 1), o = (y * N + x) * 4;
    D[o] = (-dx / l * 0.5 + 0.5) * 255; D[o + 1] = (-dy / l * 0.5 + 0.5) * 255; D[o + 2] = (1 / l * 0.5 + 0.5) * 255; D[o + 3] = 255;
  }
  const c = document.createElement('canvas'); c.width = c.height = N; c.getContext('2d').putImageData(new ImageData(D, N, N), 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}

function gridGeo(pts, rows, cols, uvs, flip = false) {
  const g = new THREE.BufferGeometry(), idx = [];
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
    if (flip) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

const polyline = (L) => {
  const seg = []; let tot = 0; for (let k = 1; k < L.length; k++) { const d = Math.hypot(L[k][0] - L[k - 1][0], L[k][1] - L[k - 1][1]); seg.push(d); tot += d; }
  const f = (t) => {
    let d = t * tot; for (let k = 0; k < seg.length; k++) { if (d <= seg[k] || k === seg.length - 1) { const u = Math.min(1, d / seg[k]); return [L[k][0] + (L[k + 1][0] - L[k][0]) * u, L[k][1] + (L[k + 1][1] - L[k][1]) * u]; } d -= seg[k]; }
    return L[L.length - 1];
  };
  f.len = tot; return f;
};

/** A regimental tie: GLSL for the silk's colour at a place p (m, the rest pose): thin dark bands with a pale line under each, rising to the wearer's left.
    S = { base, band, line, every (m) } */
export const tieGLSL = `uniform vec3 uSilk[3]; uniform float uEvery;
  vec3 tieSilk(vec3 p) { float s = fract((p.y - p.x * 0.85) / uEvery), w = fwidth((p.y - p.x * 0.85) / uEvery) * 0.7 + 0.012;
    float band = smoothstep(0.30 - w, 0.30 + w, s) * (1.0 - smoothstep(0.55 - w, 0.55 + w, s)), line = smoothstep(0.19 - w, 0.19 + w, s) * (1.0 - smoothstep(0.26 - w, 0.26 + w, s)) + 0.6 * smoothstep(0.62 - w, 0.62 + w, s) * (1.0 - smoothstep(0.66 - w, 0.66 + w, s));
    return mix(mix(uSilk[0], uSilk[2], line), uSilk[1], band); }`;
export const tieUniforms = (S) => ({ uSilk: { value: [S.base, S.band, S.line].map((c) => new THREE.Color(c)) }, uEvery: { value: S.every ?? 0.03 } });

export function buildSuit(bust, o = {}) {
  const P = { zc: -0.064, nrx: 0.077, nrz: 0.087, W: 0.222, Df: 0.13, Db: 0.13, yb: -0.36, tile: 0.08,
    shirt: '#c4c7cc', tie: '#17181e', slope: 19, pad: 0.2, nape: 0.009, front: 0.2, ...o };
  const ynAt = (c) => -0.1325 - 0.0175 * c - 0.014 * Math.max(0, c) ** 3 + P.nape * sm(0.95, 0.05, c);   // the jacket's neckline per azimuth (nape: higher at the sides and behind: a finger of shirt shows, not three)
  bust.root.traverse((m) => { if (m.isMesh && /^Clothes/.test(m.name)) m.visible = false; });
  const grp = new THREE.Group(); grp.name = 'Suit';
  const wool = pinstripe(P.cloth ? { base: P.cloth, stripe: P.cloth } : {}), shirtN = weave(256, 64, 0.25), silkN = weave(128, 24, 0.12);
  const mJ = new THREE.MeshPhysicalMaterial({ map: wool.map, normalMap: wool.normalMap, normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.86, specularIntensity: 0.3, sheen: 0.55, sheenColor: '#7b818c', sheenRoughness: 0.6, side: THREE.DoubleSide });
  const mS = new THREE.MeshPhysicalMaterial({ color: P.shirt, roughness: 0.62, sheen: 0.3, sheenColor: '#ffffff', normalMap: shirtN, normalScale: new THREE.Vector2(0.15, 0.15), side: THREE.DoubleSide });
  if (P.work) { mJ.map = null; mJ.color = new THREE.Color(P.work); mJ.normalMap = weave(256, 48, 0.5); mJ.normalMap.repeat?.set(3, 3); mJ.normalScale.set(0.5, 0.5); mJ.sheen = 0.25; mJ.roughness = 0.95; P.jacketEdge = P.jacketEdge || P.work; }   // work: a prisoner's plain jacket (its colour), the shirt buttoned up, no tie, waistcoat or pocket
  const mSh = mS.clone(), mC = mS.clone(); mSh.vertexColors = mC.vertexColors = true;   // the shirt's front with the collar's shadow, the collar with its stitched edge
  const mT = new THREE.MeshPhysicalMaterial({ color: P.tie, roughness: 0.55, specularIntensity: 0.5, sheen: 0.5, sheenColor: '#4a505c', sheenRoughness: 0.5,
    normalMap: silkN, normalScale: new THREE.Vector2(0.1, 0.1), side: THREE.DoubleSide });
  if (P.stripes) { mT.color.set('#ffffff'); mT.onBeforeCompile = (s) => { Object.assign(s.uniforms, tieUniforms(P.stripes));
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSilk;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSilk = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSilk;\n' + tieGLSL).replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= tieSilk(vSilk);'); }; mT.customProgramCacheKey = () => 'tieStripes'; }
  const mB = new THREE.MeshPhysicalMaterial({ color: '#141210', roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const mIn = new THREE.MeshBasicMaterial({ color: '#0b0c0f', side: THREE.DoubleSide });

  // the neck's own outline per azimuth and height (the skin's farthest point in each slice), continued below the
  // skin's lower edge: the collar hugs it everywhere (before: one radius per azimuth, set by the chin → a gap all
  // round the front, the jacket's dark inside showing between the neck and the collar)
  const NB2 = 72, YS = [], Y0 = -0.08, DY = 0.004; for (let y = Y0; y >= -0.2; y -= DY) YS.push(y);
  const NR = YS.map(() => new Float32Array(NB2)), bin = (th) => ((Math.round(th / TAU * NB2) % NB2) + NB2) % NB2;
  let skinMesh = null, yLow = 0;
  bust.root.traverse((m) => {
    if (!m.isMesh || m.name !== 'Skin') return; skinMesh = m; const A = m.geometry.attributes.position;
    for (let i = 0; i < A.count; i++) {
      const y = A.getY(i); if (y > Y0 + DY || y < -0.21) continue; yLow = Math.min(yLow, y);
      const x = A.getX(i), z = A.getZ(i) - P.zc, b = bin(Math.atan2(x, z)), e = Math.hypot(x / P.nrx, z / P.nrz);
      for (let k = 0; k < YS.length; k++) if (Math.abs(y - YS[k]) < DY * 0.75 && e > NR[k][b]) NR[k][b] = e;
    }
  });
  for (const R of NR) {   // empty bins from their neighbours, then smoothed
    for (let it = 0; it < NB2; it++) for (let b = 0; b < NB2; b++) if (!R[b]) { const l = R[(b + NB2 - 1) % NB2], r = R[(b + 1) % NB2]; if (l || r) R[b] = l && r ? (l + r) / 2 : l || r; }
    // a wide circular blur that keeps the outline's outer envelope (max of the blurred and 97 % of the raw value)
    const c = R.slice(), wk = [1, 4, 9, 14, 17, 14, 9, 4, 1];
    for (let b = 0; b < NB2; b++) { let a = 0, ws = 0; for (let j = -4; j <= 4; j++) { a += c[(b + j + NB2) % NB2] * wk[j + 4]; ws += wk[j + 4]; } R[b] = Math.max(a / ws, c[b] * 0.97); }
    const d = R.slice(); for (let b = 0; b < NB2; b++) R[b] = (d[(b + NB2 - 1) % NB2] + 2 * d[b] + d[(b + 1) % NB2]) / 4;
  }
  for (let it = 0; it < 2; it++) { const C = NR.map((r) => r.slice()); for (let k = 1; k < NR.length - 1; k++) for (let b = 0; b < NB2; b++) NR[k][b] = (C[k - 1][b] + 2 * C[k][b] + C[k + 1][b]) / 4; }
  // the last slices hold the skin's ragged edge: below yLow + 4 mm the neck goes on as that slice, flaring a little
  let kLow = 1; while (kLow + 1 < YS.length && YS[kLow + 1] >= yLow + 0.006) kLow++;
  const neckE = (th, y) => {   // bilinear: azimuth and height (a step per bin made the collar's edge a staircase)
    const fb = ((th / TAU * NB2) % NB2 + NB2) % NB2, b0 = Math.floor(fb) % NB2, b1 = (b0 + 1) % NB2, ub = fb - Math.floor(fb);
    const at = (k) => NR[k][b0] * (1 - ub) + NR[k][b1] * ub;
    if (y <= YS[kLow]) return at(kLow) * (1 + 0.6 * (YS[kLow] - y));
    const f = (Y0 - y) / DY, k = Math.max(0, Math.min(kLow - 1, Math.floor(f))), u = Math.min(1, Math.max(0, f - k));
    return at(k) * (1 - u) + at(k + 1) * u;
  };
  const nk = (th, y) => neckE(th, y) + 0.0025 / P.nrx;   // 2.5 mm off the skin
  // the collar's own outline: the neck where the collar's top runs, without the scan's bumps (cloth spans them)
  const ytop = (c) => -0.106 - (0.023 + (P.collarDrop || 0)) * Math.max(0, c) ** 2 - 0.004 * c;   // collarDrop: lower in front (a long chin)
  const CR = new Float32Array(NB2); { const raw = CR.map((_, b) => neckE(b / NB2 * TAU, ytop(Math.cos(b / NB2 * TAU)))); let a = raw.map((v, b) => (v + raw[(NB2 - b) % NB2]) / 2), m = 0;
    for (let it = 0; it < 24; it++) a = a.map((v, b) => (a[(b + NB2 - 1) % NB2] + 2 * v + a[(b + 1) % NB2]) / 4);
    for (let b = 0; b < NB2; b++) m += Math.max(0, raw[b] - a[b]) / NB2; CR.set(a.map((v) => v + m)); }
  const colE = (th) => { const fb = ((th / TAU * NB2) % NB2 + NB2) % NB2, b = Math.floor(fb), u = fb - b; return CR[b % NB2] * (1 - u) + CR[(b + 1) % NB2] * u; };
  // (only the front: at the sides and behind the scan has its own neck)
  // throat: the scan's neck ends in rags under the chin: a smooth neck of the same skin inside it, down into the collar ([u, v]: where on the skin's picture it takes its colour)
  if (P.throat && skinMesh) {
    const rows = 14, pp = [], uu = [];
    for (let r = 0; r < rows; r++) for (let i = 0; i <= NB2; i++) { const th = i / NB2 * TAU, v = r / (rows - 1), y = -0.1 - 0.075 * v, f = Math.min(neckE(th, y), neckE(th, P.throatY ?? -0.128)) * (0.93 - 0.2 * sm(0.75, 0.2, Math.cos(th)) + 0.045 * sm(0.6, 0.2, Math.abs(Math.sin(th))) * sm(0, 0.4, v)); pp.push(P.nrx * f * Math.sin(th), y, P.zc + P.nrz * f * Math.cos(th)); uu.push(P.throat[0] + 0.03 * Math.cos(th), P.throat[1] + 0.03 * (v - 0.5)); }
    // the rags themselves are pressed flat, level with the chin
    const A = skinMesh.geometry.attributes.position; let yc = 0; for (let i = 0; i < A.count; i++) if (A.getZ(i) > 0) yc = Math.min(yc, A.getY(i));
    for (let i = 0; i < A.count; i++) { const y = A.getY(i); if (y < yc) A.setY(i, y + (yc - y) * sm(-0.06, -0.04, A.getZ(i))); }
    A.needsUpdate = true;
    const nm = new THREE.Mesh(gridGeo(pp, rows, NB2 + 1, uu, true), skinMesh.material); nm.name = 'Throat'; grp.add(nm);
  }
  // ── the jacket shell: per azimuth θ (0 = front) a profile from the neckline over the shoulder down to the hem
  const NT = 360, NC = 64, NS = 40, NP = NC + NS, TS = 0.86;               // TS: where on the shoulder curve the sleeve seam runs
  const se = (v, e) => Math.sign(v) * Math.abs(v) ** (2 / e);
  const G = new Float32Array(NP * (NT + 1) * 3), TH = new Float32Array(NT + 1);
  for (let i = 0; i <= NT; i++) {
    const th = (i / NT) * TAU, s = Math.sin(th), c = Math.cos(th), side = s * s; TH[i] = th;
    // the neckline: the ellipse, or wider where the neck (and the shirt collar round it) needs room
    const yn0 = ynAt(c), eN = colE(th) + (0.0098 - 0.0058 * Math.max(0, c)) / P.nrx, eW = Math.max(1 - P.front * Math.max(0, c) ** 4, eN), ej = eW + (eN - eW) * sm(0.92, 0.2, c);   // the V's top (lapels, shirt) needs the ellipse at the sides
    const nx = P.nrx * ej * s, nz = P.zc + P.nrz * ej * c;
    const tx = P.W * se(s, 2.6), tz = P.zc + (c > 0 ? P.Df : P.Db) * se(c, 2.4);
    const yn = yn0,   // low at the front: under the shirt and the collar
       Hs = 0.1 + 0.035 * side - 0.03 * c * c + (yn0 + 0.1325 + 0.0175 * c + 0.014 * Math.max(0, c) ** 3);   // (the shoulder's widest point stays where it was)
    const al = (P.slope + (70 - P.slope) * (1 - side)) * Math.PI / 180, dh = Math.hypot(tx - nx, tz - nz), ux = (tx - nx) / dh, uz = (tz - nz) / dh;
    const ys = yn - Hs, L1 = dh * (0.55 + P.pad * side), L2 = Hs * (0.55 + 0.6 * P.pad * side);   // pad: 1990 shoulder pads, the line runs out before it falls
    const B = [[nx, yn, nz], [nx + ux * L1 * Math.cos(al), yn - L1 * Math.sin(al), nz + uz * L1 * Math.cos(al)], [tx, ys + L2, tz], [tx, ys, tz]];
    for (let j = 0; j < NP; j++) {
      let x = 0, y = 0, z = 0;
      if (j < NC) { const t = j / (NC - 1), q = 1 - t, w = [q * q * q, 3 * q * q * t, 3 * q * t * t, t * t * t]; for (let k = 0; k < 4; k++) { x += B[k][0] * w[k]; y += B[k][1] * w[k]; z += B[k][2] * w[k]; } }
      else { const u = (j - NC + 1) / NS; x = tx * (1 - 0.03 * u * (1 - side)); z = tz; y = ys + (P.yb - ys) * u;
        // below the shoulders the arms part from the chest and the back: a soft hollow along each armhole
        const a = Math.abs(Math.atan2(s, c)) * 180 / Math.PI, hol = Math.exp(-(((a - 57) / 9) ** 2)) + 0.7 * Math.exp(-(((a - 123) / 9) ** 2));
        const k = 1 - 0.045 * hol * sm(0, 0.35, u); x = x * k; z = P.zc + (z - P.zc) * k; }
      const o = (j * (NT + 1) + i) * 3; G[o] = x; G[o + 1] = y; G[o + 2] = z;
    }
  }
  const at = (j, i) => { const o = (j * (NT + 1) + i) * 3; return [G[o], G[o + 1], G[o + 2]]; };
  // seams: the sleeve heads (over the shoulder at TS, then down the front and back of the armhole), the centre back,
  // and the front edge below the button
  const seam = [], jS = Math.round(TS * (NC - 1)), push = (p, q, n) => { for (let k = 0; k <= n; k++) { const u = k / n; seam.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u]); } };
  const deg = (d) => Math.round((((d % 360) + 360) % 360) / 360 * NT);
  for (const [f, b] of [[56, 124], [304, 236]]) {
    const i0 = deg(f), i1 = deg(b), st = i1 > i0 ? 1 : -1;
    for (let i = i0; i !== i1; i += st) push(at(jS, i), at(jS, i + st), 4);
    for (const i of [i0, i1]) { for (let j = jS; j < NP - 1; j++) push(at(j, i), at(j + 1, i), 4); }
  }
  for (let j = 2; j < NP - 1; j++) push(at(j, deg(180)), at(j + 1, deg(180)), 4);
  // displacement along the shell's normal: grooves at the seams, a slightly full sleeve head, drape folds
  const base = gridGeo(Array.from(G), NP, NT + 1, new Array(NP * (NT + 1) * 2).fill(0), true), BN = base.attributes.normal;
  const armF = [at(NP - 1, deg(56)), at(NP - 1, deg(304))];
  for (let j = 0; j < NP; j++) for (let i = 0; i <= NT; i++) {
    const v = j * (NT + 1) + i, p = [G[v * 3], G[v * 3 + 1], G[v * 3 + 2]];
    let d = 1; for (const q of seam) { const dd = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (dd < d) d = dd; } d = Math.sqrt(d);
    const thd = TH[i] * 180 / Math.PI, onSleeve = ((thd > 56 && thd < 124) || (thd > 236 && thd < 304)) && j > jS;
    let disp = -0.0013 * Math.exp(-((d / 0.0025) ** 2));
    if (onSleeve) disp += 0.0016 * sm(0.002, 0.012, d) * (1 - sm(0.03, 0.09, d));
    // folds fanning from the front of each armpit over the chest
    for (const A of armF) {
      if (Math.sign(p[0]) !== Math.sign(A[0]) || p[2] < P.zc) continue;
      const dx = p[0] - A[0], dy = p[1] - A[1], r = Math.hypot(dx, dy, p[2] - A[2]), a = Math.atan2(dy, Math.abs(dx));
      disp += 0.0011 * Math.sin(a * 7 + r * 40) * Math.exp(-r / 0.06) * sm(0.012, 0.035, r);
    }
    for (let c = 0; c < 3; c++) G[v * 3 + c] += BN.array[v * 3 + c] * disp;
  }
  // uv: arc length from the front centre along each row (u), height (v), in tiles: the stripes run down the body
  const UVJ = new Float32Array(NP * (NT + 1) * 2);
  for (let j = 0; j < NP; j++) {
    let a = 0; const iF = 0;
    for (let i = 0; i <= NT; i++) {
      if (i > iF) { const p = at(j, i), q = at(j, i - 1); a += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
      const v = j * (NT + 1) + i; UVJ[v * 2] = (i <= NT / 2 ? a : a - 1e3) / P.tile; UVJ[v * 2 + 1] = G[v * 3 + 1] / P.tile;
    }
    // the back half counted from the front the other way round (the stripes meet at the centre-back seam)
    let b = 0; for (let i = NT; i > NT / 2; i--) { const p = at(j, i), q = at(j, (i + 1) % (NT + 1) === 0 ? 0 : i + 1); if (i < NT) b += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); UVJ[(j * (NT + 1) + i) * 2] = -b / P.tile; }
  }
  const jg = gridGeo(Array.from(G), NP, NT + 1, Array.from(UVJ), true);
  const jacket = new THREE.Mesh(jg, mJ); jacket.name = 'Jacket'; grp.add(jacket);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(1, 64), mIn);
  cap.rotation.x = Math.PI / 2; cap.scale.set(P.W, (P.Df + P.Db) / 2, 1); cap.position.set(0, P.yb + 0.001, P.zc + (P.Df - P.Db) / 2); grp.add(cap);

  // ── projection onto the jacket's front: the front half rasterised once into a height field (z and normal per
  // 0.75 mm cell, the nearest surface seen from the front); a lookup instead of thousands of raycasts
  const HX0 = -0.26, HX1 = 0.26, HY0 = P.yb - 0.005, HY1 = -0.09, HR = 0.00075;
  const HW = Math.ceil((HX1 - HX0) / HR), HH = Math.ceil((HY1 - HY0) / HR), HZ = new Float32Array(HW * HH).fill(-1), HN = new Float32Array(HW * HH * 3);
  {
    const Pp = jg.attributes.position.array, Nn = jg.attributes.normal.array, Ix = jg.index.array;
    for (let t = 0; t < Ix.length; t += 3) {
      const a = Ix[t], b = Ix[t + 1], c = Ix[t + 2];
      if (Pp[a * 3 + 2] < P.zc && Pp[b * 3 + 2] < P.zc && Pp[c * 3 + 2] < P.zc) continue;
      const ax = (Pp[a * 3] - HX0) / HR, ay = (Pp[a * 3 + 1] - HY0) / HR, bx = (Pp[b * 3] - HX0) / HR, by = (Pp[b * 3 + 1] - HY0) / HR, cx = (Pp[c * 3] - HX0) / HR, cy = (Pp[c * 3 + 1] - HY0) / HR;
      const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(HW - 1, Math.ceil(Math.max(ax, bx, cx)));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(HH - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
        const l1 = ((by - cy) * (xx - cx) + (cx - bx) * (yy - cy)) / den, l2 = ((cy - ay) * (xx - cx) + (ax - cx) * (yy - cy)) / den, l3 = 1 - l1 - l2;
        if (l1 < -1e-3 || l2 < -1e-3 || l3 < -1e-3) continue;
        const z = l1 * Pp[a * 3 + 2] + l2 * Pp[b * 3 + 2] + l3 * Pp[c * 3 + 2], k = yy * HW + xx;
        if (z > HZ[k]) { HZ[k] = z; for (let q = 0; q < 3; q++) HN[k * 3 + q] = l1 * Nn[a * 3 + q] + l2 * Nn[b * 3 + q] + l3 * Nn[c * 3 + q]; }
      }
    }
  }
  const onFront = (x, y, off) => {
    let gx = (x - HX0) / HR, gy = (y - HY0) / HR;
    gx = Math.min(HW - 1.001, Math.max(0, gx)); gy = Math.min(HH - 1.001, Math.max(0, gy));
    // above the neckline (no surface): the nearest cell below that has one
    let i = Math.floor(gx), j = Math.floor(gy); while (j > 0 && HZ[j * HW + i] < -0.5) j--;
    const fx = gx - i, fy = Math.min(1, Math.max(0, gy - j)), j1 = HZ[(j + 1) * HW + i] < -0.5 ? j : j + 1;
    const cells = [[j * HW + i, (1 - fx) * (1 - fy)], [j * HW + i + 1, fx * (1 - fy)], [j1 * HW + i, (1 - fx) * fy], [j1 * HW + i + 1, fx * fy]];
    let z = 0, n = [0, 0, 0], ws = 0;
    for (const [k, w] of cells) { if (HZ[k] < -0.5) continue; z += HZ[k] * w; for (let q = 0; q < 3; q++) n[q] += HN[k * 3 + q] * w; ws += w; }
    if (!ws) return [x, y, P.zc + P.Df];
    z /= ws; let l = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map((v) => v / l); if (n[2] < 0) n = n.map((v) => -v);
    const yS = HY0 + j * HR + Math.min(fy, 1) * HR;
    return [x + n[0] * off, Math.min(y, yS + 0.0) + n[1] * off, z + n[2] * off];
  };
  /** A strip between two curves (t → [x, y]) on the front, off(t, s) above the jacket. uv 'along': u across (m), v along. */
  const strip = (inner, outer, rows, cols, off, mat, name, uvMode = 'xy', tile = P.tile) => {
    const p = [], uv = []; let along = 0, prev = null;
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1), a = inner(t), b = outer(t), w = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (prev) along += Math.hypot(mid[0] - prev[0], mid[1] - prev[1]); prev = mid;
      for (let c = 0; c < cols; c++) {
        const s = c / (cols - 1), x = a[0] + (b[0] - a[0]) * s, y = a[1] + (b[1] - a[1]) * s; p.push(...onFront(x, y, off(t, s)));
        if (uvMode === 'along') uv.push((s * w) / tile, along / tile); else uv.push(x / tile, y / tile);
      }
    }
    const m = new THREE.Mesh(gridGeo(p, rows, cols, uv), mat); m.name = name; grp.add(m); return m;
  };
  const wall = (curve, rows, offHi, offLo, mat, name) => {
    const p = [], uv = [];
    for (let r = 0; r < rows; r++) { const t = r / (rows - 1), [x, y] = curve(t); p.push(...onFront(x, y, offHi(t)), ...onFront(x, y, offLo)); uv.push(t * 3, 0, t * 3, 0.02); }
    const m = new THREE.Mesh(gridGeo(p, rows, 2, uv), mat); m.name = name; grp.add(m); return m;
  };

  // the lapels' cut edges: the cloth without its weave (a strip's degenerate uv gave the normal map no tangents: black)
  const mJe = mJ.clone(); mJe.normalMap = null; mJe.map = null; mJe.color = new THREE.Color(P.jacketEdge || '#3a3f4a');
  // ── lapels (wide, notched, rolled at the inner edge; stripes along them)
  const yB = -0.33;
  const Vin = [[0.0, yB], [0.03, -0.272], [0.052, -0.2], [0.0575, -0.172], [0.053, -0.146]];
  const Vout = [[0.002, yB - 0.004], [0.062, -0.28], [0.11, -0.226], [0.13, -0.203], [0.105, -0.194], [0.113, -0.182], [0.099, -0.16], [0.085, -0.149]];
  const lapOff = (t, s) => 0.0056 + 0.0035 * (1 - s) ** 1.6 * sm(0.15, 0.75, t) + 0.0012 * Math.sin(Math.PI * s);
  for (const sg of [1, -1]) {
    const inner = polyline(Vin.map(([x, y]) => [sg * x, y])), outer = polyline(Vout.map(([x, y]) => [sg * x, y]));
    strip(inner, outer, 90, 14, lapOff, mJ, 'Lapel', 'along');
    wall(outer, 90, (t) => lapOff(t, 1), 0.0006, mJe, 'LapelEdge');
    wall(inner, 90, (t) => lapOff(t, 0), 0.0015, mJe, 'LapelRoll');
  }
  // ── the jacket's collar round the back of the neck: a band lying on the shell, standing a little at the top
  {
    const jc = 9, i0 = deg(40), i1 = deg(320), cols = NT - (i1 - i0), p = [], uv = [], rows = 8, NB = jg.attributes.normal;
    const idxs = []; for (let i = i0; i <= i1; i++) idxs.push(i);   // θ = 0 is the front: 46° → 180° → 314° is round the back
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1), j = Math.round(v * jc);
      idxs.forEach((i, k) => {
        const q = at(j, i), n = [NB.array[(j * (NT + 1) + i) * 3], NB.array[(j * (NT + 1) + i) * 3 + 1], NB.array[(j * (NT + 1) + i) * 3 + 2]];
        const e = sm(0, 0.12, Math.min(k, idxs.length - 1 - k) / idxs.length);   // its ends run out flat into the lapels' tops
        const off = (0.0035 + 0.0012 * Math.sin(Math.PI * v)) * (0.3 + 0.7 * e), lift = 0.006 * (1 - v) ** 2 * e;
        p.push(q[0] + n[0] * off, q[1] + n[1] * off + lift, q[2] + n[2] * off); uv.push(k * 0.004 / P.tile, v * 0.04 / P.tile);
      });
    }
    const m = new THREE.Mesh(gridGeo(p, rows, idxs.length, uv, true), mJ); m.name = 'JacketCollar'; grp.add(m);
  }
  // ── breast-pocket welt (his left), slightly rising outward
  {
    const a = polyline([[0.098, -0.272], [0.152, -0.266]]), b = polyline([[0.098, -0.252], [0.152, -0.246]]);
    const off = (t, s) => 0.0026 + 0.0008 * Math.sin(Math.PI * s);
    strip(a, b, 12, 6, off, mJ, 'Pocket'); wall(a, 12, () => 0.0026, 0.0004, mJ, 'PocketEdge'); wall(b, 12, () => 0.0026, 0.0004, mJ, 'PocketEdge');
  }

  // ── the waistcoat in the V (above the tie, under the lapels)
  const vestOff = () => 0.0042;
  if (P.vest !== false) for (const sg of [1, -1]) {
    const edge = polyline([[0, -0.335], [0, -0.292], [0.02, -0.255], [0.036, -0.212], [0.047, -0.175], [0.052, -0.15]].map(([x, y]) => [sg * x, y]));
    const out = polyline([[0.04, -0.335], [0.062, -0.285], [0.074, -0.22], [0.08, -0.175], [0.08, -0.15]].map(([x, y]) => [sg * x, y]));
    strip(edge, out, 50, 10, vestOff, mJ, 'Vest', 'xy');
    wall(edge, 50, vestOff, 0.0016, mJ, 'VestEdge');
  }
  // ── the shirt in the V, the tie, the knot, the collar
  const vin = polyline(Vin.filter(([, y]) => y < -0.15).concat([[0.054, -0.152]]));   // the shirt ends under the collar, not above the lapels' tops
  strip((t) => { const [x, y] = vin(t); return [-x - 0.006, y]; }, (t) => { const [x, y] = vin(t); return [x + 0.006, y]; }, 140, 60, () => 0.0016, mSh, 'Shirt', 'xy', 0.025);
  const tE = P.vest === false ? -0.332 : -0.3, tT = -0.147 - (P.collarDrop || 0), tieW0 = (y) => Math.min(P.vest === false ? 0.005 + Math.max(0, y + 0.332) * 0.48 : 1, 0.0072 + Math.max(0, (tT + 0.006 - y) / 0.15) ** 1.3 * 0.026);   // (no waistcoat: inside the V down to the button)   // narrow where it leaves the knot, then wider   // the tie's top under the knot
  strip((t) => { const y = tT + (tE - tT) * t; return [-tieW0(y), y]; }, (t) => { const y = tT + (tE - tT) * t; return [tieW0(y), y]; },
    40, 9, (t, s) => 0.0026 + 0.001 * Math.sin(Math.PI * s), mT, 'Tie', 'xy', 0.02);

  // below the skin's edge: the shirt's body round the neck, down into the jacket (never the jacket's dark inside)
  if (skinMesh) {
    const rows = 14, cols = NB2, pp = [], uu = [];
    for (let r = 0; r < rows; r++) for (let i = 0; i <= cols; i++) {
      const th = i / cols * TAU, y = YS[kLow] + 0.004 - 0.11 * r / (rows - 1), f = neckE(th, y) * 0.985;
      pp.push(P.nrx * f * Math.sin(th), y, P.zc + P.nrz * f * Math.cos(th)); uu.push(i / cols, r / rows);
    }
    const nm = new THREE.Mesh(gridGeo(pp, rows, cols + 1, uu, true), mS);   // inside the collar: the shirt's body
    nm.name = 'NeckLow'; grp.add(nm);
  }
  const ring = (th, y, k) => { const f = k * nk(th, y); return [P.nrx * f * Math.sin(th), y, P.zc + P.nrz * f * Math.cos(th)]; };
  /** The jacket's height at azimuth th where it is r (ellipse-normalised, as ring()) away from the neck's axis. */
  const jacketY = (th, f) => {
    const i = Math.round((((th % TAU) + TAU) % TAU) / TAU * NT);
    for (let j = 0; j < NP - 1; j++) {
      const p = at(j, i), q = at(j + 1, i), ep = Math.hypot(p[0] / P.nrx, (p[2] - P.zc) / P.nrz), eq = Math.hypot(q[0] / P.nrx, (q[2] - P.zc) / P.nrz);
      if (ep <= f && eq >= f) { const u = (f - ep) / Math.max(1e-6, eq - ep); return p[1] + (q[1] - p[1]) * u; }
    }
    return -1;
  };
  const ringOnJacket = (th, y, k) => { const r = ring(th, y, k), f = k * nk(th, y), yj = jacketY(th, f) + 0.003; if (yj > r[1]) r[1] = yj; return r; };
  {
    // a turned-down collar: the top ring on the neck (row 0; src/actor.js reads it), a rounded fold, then the leaf falling
    // over the stand. Its first column is the front's cut edge, from the knot down to the point; its lower edge runs from the
    // point up to the side and goes under the jacket.
    const thG = 0.13, N = 96, rows = 16, p = [], uv = [], yf = ytop(1), Pt = [P.tipX ?? 0.036, Math.max(-0.196, yf - (P.tipY ?? 0.056))];
    const vX = (y) => { for (let k = 1; k < Vin.length; k++) if (y <= Vin[k][1]) { const u = (y - Vin[k - 1][1]) / (Vin[k][1] - Vin[k - 1][1]); return Vin[k - 1][0] + (Vin[k][0] - Vin[k - 1][0]) * u; } return Vin[Vin.length - 1][0]; };
    const cring = (th, y) => { const f = colE(th) + 0.0022 / P.nrx; return [P.nrx * f * Math.sin(th), y, P.zc + P.nrz * f * Math.cos(th)]; };
    const out = (q, th, r, dy) => [q[0] + r * Math.sin(th), q[1] + dy, q[2] + r * Math.cos(th)];
    for (let r = 0; r < rows; r++) for (let i = 0; i <= N; i++) {
      const th0 = thG + (TAU - 2 * thG) * (i / N), sg = th0 < Math.PI ? 1 : -1, th = sg > 0 ? th0 : TAU - th0, S = cring(th0, ytop(Math.cos(th)));
      let q;
      if (r < 5) { const a = r / 4 * Math.PI * 0.62, R = 0.0021; q = out(S, th0, R * (1 - Math.cos(a)), R * Math.sin(a) * 1.1); }   // the fold: a small roll, 4 mm thick
      else {
        const v = (r - 4) / (rows - 5), F = out(S, th0, 0.0021 * (1 - Math.cos(Math.PI * 0.62)), 0.0021 * Math.sin(Math.PI * 0.62) * 1.1);
        const L = out(cring(th0, ytop(Math.cos(th)) - 0.036), th0, 0.0045, 0), w = sm(thG, 0.95, th), A = onFront(sg * Pt[0], Pt[1], 0.0052);
        const E = [A[0] + (L[0] - A[0]) * w, A[1] + (L[1] - A[1]) * sm(thG + 0.12, 1.5, th), A[2] + (L[2] - A[2]) * sm(thG, 1.45, th)];
        q = [F[0] + (E[0] - F[0]) * v, F[1] + (E[1] - F[1]) * v, F[2] + (E[2] - F[2]) * v];
        const fr = 1 - sm(0.5, 1.2, th), b = 0.0035 * Math.sin(Math.PI * v) * (0.4 + 0.6 * fr); q = out(q, th0, b, 0);   // the leaf is full, not a flat sheet
        if (fr > 0 && q[1] < -0.125) { const z = onFront(q[0], q[1], 0.0046)[2]; q[2] = Math.max(q[2], q[2] + (z - q[2]) * fr * sm(-0.125, -0.165, q[1])); }   // never inside the shirt or the knot's tails
        // over the jacket's front the leaf goes under the lapel (its edge lay on top of it, a step beside the V)
        if (q[1] < -0.12) { const o3 = onFront(q[0], q[1], 0), yT = onFront(q[0], 0, 0)[1], xv = vX(q[1]), k = sm(xv - 0.004, xv + 0.005, Math.abs(q[0])) * sm(-0.002, 0.018, yT - q[1]) * sm(1.7, 1.3, th); if (k > 0) q[2] += Math.min(0, o3[2] - 0.003 - q[2]) * k; }
      }
      p.push(...q); uv.push(th0 * 2.5, r / rows);
    }
    const col = new THREE.Mesh(gridGeo(p, rows, N + 1, uv, true), mC); col.name = 'Collar'; grp.add(col);
    // the collar's edge a shade darker (the seam 3 mm in), and its shadow on the shirt's front
    const cc = new Float32Array(p.length).fill(1), dark = (o, k) => { cc[o] = k; cc[o + 1] = k; cc[o + 2] = k * 1.01; };
    for (let r = 5; r < rows; r++) for (let i = 0; i <= N; i++) { const o = (r * (N + 1) + i) * 3, e = Math.min(i, N - i), v = (r - 4) / (rows - 5); dark(o, (r === rows - 2 || e === 1 ? 0.86 : 1) * (1 - 0.1 * v * v)); }
    col.geometry.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    const edge = []; for (let i = 0; i <= N; i++) edge.push([p[((rows - 1) * (N + 1) + i) * 3], p[((rows - 1) * (N + 1) + i) * 3 + 1]]);
    for (const i of [0, N]) for (let r = 4; r < rows; r++) edge.push([p[(r * (N + 1) + i) * 3], p[(r * (N + 1) + i) * 3 + 1]]);
    const sh = grp.getObjectByName('Shirt').geometry, A = sh.attributes.position, sc = new Float32Array(A.count * 3);
    for (let i = 0; i < A.count; i++) { let d = 1; for (const [x, y] of edge) d = Math.min(d, Math.hypot(A.getX(i) - x, A.getY(i) - y + 0.002)); const k = 1 - 0.42 * Math.exp(-((d / 0.0075) ** 2)); sc.set([k, k, k * 1.02], i * 3); }
    sh.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  }
  // the shirt's neckband under the collar at the sides of the V: the gap between the collar's slanted lower edge and
  // the jacket showed the neck's skin there (a skin-coloured notch from 3/4)
  {
    const p = [], uv = [], cols = 20, rows = 8;
    for (const sg of [1, -1]) {
      const base = p.length / 3;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const th = sg * (0.35 + 1.3 * c / (cols - 1)), v = r / (rows - 1), y = ytop(Math.cos(th)) - 0.004 - 0.09 * v, q = ring(th, y, 0.995);   // (down to 9 cm: at 6 the skin showed in a sliver above the jacket)
        p.push(...q); uv.push(c / cols, v);
      }
    }
    const g = new THREE.BufferGeometry(), idx = [];
    for (let s2 = 0; s2 < 2; s2++) for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = s2 * rows * cols + r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      if (s2 === 0) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mS); m.name = 'NeckBand'; grp.add(m);
  }
  // the collar's stand in the front gap, behind the knot (the neck's lower edge must never show there)
  {
    const p = [], uv = [], cols = 25, rows = 6;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const th = -0.42 + 0.84 * c / (cols - 1), v = r / (rows - 1), y = ytop(Math.cos(th)) - 0.003 - 0.032 * v, q = ring(th, y, 0.985 + 0.064 * v);   // (ends above the knot's lower edge: below, it crossed the tie as a white band)
      p.push(...q); uv.push(c / cols, v);
    }
    const m = new THREE.Mesh(gridGeo(p, rows, cols, uv, true), mS); m.name = 'CollarStand'; grp.add(m);
  }
  {
    const yf = ytop(1), rows = 14, cols = 12, p = [], uv = [];
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1), y = yf - 0.005 + (P.knotUp || 0) - 0.036 * t, hw = (0.0158 - 0.0068 * t) * (0.9 + 0.1 * Math.sin(Math.PI * Math.min(1, t * 2.2 + 0.25)));   // a four-in-hand: wide top, ~3 cm, narrowing to the blade
      for (let c = 0; c < cols; c++) {
        // on the collar's stand (the jacket's front lies lower than the knot now)
        // a lens in front of the collar's stand: flat at the back (on the stand's front, not wrapped round the neck:
        // its sides bent back into flaps), rounded in front, fuller at the top
        const sx = c / (cols - 1) * 2 - 1, vv = Math.min(1, Math.max(0, (ytop(1) - 0.003 - y) / 0.04));
        const f = ring(sx * hw / P.nrx, y, 0.985 + 0.08 * vv);   // its back follows the stand's curve (no gap at its sides from 3/4)
        const bulge = (0.0105 - 0.004 * t) * Math.sqrt(Math.max(0, 1 - sx * sx)) * Math.sin(Math.PI * Math.min(0.86, 0.12 + 1.1 * t)) ** 0.5;   // its lower end stays proud: the tie comes out of it
        const zb = Math.max(f[2], onFront(sx * hw, y, 0.0036)[2]);   // never behind the tie's blade (it lies on the shirt, in front of the stand lower down)
        p.push(sx * hw, f[1] + 0.0025 * (1 - sx * sx) * (1 - t), zb + 0.0012 + bulge); uv.push(sx * 0.8 + t * 0.4, t * 1.5);   // a softly rounded top
      }
    }
    const k = new THREE.Mesh(gridGeo(p, rows, cols, uv), mT); k.name = 'TieKnot'; grp.add(k);
  }

  // ── buttons: the jacket's at the V, the waistcoat's two in its opening
  const button = (x, y, r, off) => {
    const g = new THREE.SphereGeometry(r, 24, 8, 0, TAU, 0, Math.PI * 0.32); g.scale(1, 1, 0.55);
    const b = new THREE.Mesh(g, mB); const p0 = onFront(x, y, off), n = new THREE.Vector3(...onFront(x, y, off + 0.01)).sub(new THREE.Vector3(...p0)).normalize();
    b.position.set(...p0).addScaledVector(n, -r * Math.cos(Math.PI * 0.32) * 0.55); b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n); b.name = 'Button'; grp.add(b);
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {   // four holes
      const h = new THREE.Mesh(new THREE.CircleGeometry(r * 0.12, 10), mIn); const q = onFront(x + dx * r * 0.28, y + dy * r * 0.28, off + r * 0.6);
      h.position.set(...q); h.lookAt(q[0] + n.x, q[1] + n.y, q[2] + n.z); grp.add(h);
    }
  };
  button(0.002, -0.344, 0.0095, 0.0008);
  if (P.vest !== false) for (const y of [-0.302, -0.326]) button(0.0, y, 0.0055, 0.0042);

  if (P.work) {
    for (const m of grp.children) if (/^(Tie|TieKnot|Vest|VestEdge|Pocket|PocketEdge|Button)$/.test(m.name) || m.material === mIn && m !== cap) m.visible = false;
  }
  bust.root.add(grp); bust.suit = grp;
  // skin that still pokes out through the collar (the band runs straight from its top ring to its lower edge, a
  // rounder neck bulges past it; the resting face's morphs, o.rest, push the jaw out too: a skin-coloured patch on
  // the collar from 3/4): pulled in 2.5 mm under the collar, along the ray from the neck's axis
  if (skinMesh) {
    bust.root.updateMatrixWorld(true);
    const g = skinMesh.geometry, A = g.attributes.position, D = skinMesh.morphTargetDictionary || {}, MA = g.morphAttributes.position || [];
    const rest = Object.entries(o.rest || {}).filter(([k]) => D[k] !== undefined && MA[D[k]]).map(([k, w]) => [MA[D[k]], w]);
    const hit = ['Collar', 'NeckBand'].map((n) => grp.getObjectByName(n)).filter(Boolean), Mw = grp.matrixWorld;
    const rc = new THREE.Raycaster(), o3 = new THREE.Vector3(), p3 = new THREE.Vector3(), d3 = new THREE.Vector3();
    let moved = 0;
    for (let i = 0; i < A.count; i++) {
      let dx = 0, dy = 0, dz = 0; for (const [M, w] of rest) { dx += M.getX(i) * w; dy += M.getY(i) * w; dz += M.getZ(i) * w; }
      const x = A.getX(i) + dx, y = A.getY(i) + dy, z = A.getZ(i) + dz, th = Math.atan2(x, z - P.zc);
      if (y > ytop(Math.cos(th)) + 0.008 || y < -0.21 || Math.hypot(x / P.nrx, (z - P.zc) / P.nrz) < 0.8 * nk(th, y)) continue;
      o3.set(0, y, P.zc).applyMatrix4(Mw); p3.set(x, y, z).applyMatrix4(Mw); d3.subVectors(p3, o3);
      const L = d3.length(); d3.normalize(); rc.set(o3, d3); rc.far = L + 0.001;
      const h = rc.intersectObjects(hit, false)[0];
      // (1 cm under the collar's top nothing of the neck shows: there it goes well inside, past the jacket's gaps too)
      const e = Math.hypot(x / P.nrx, (z - P.zc) / P.nrz), deep = y < ytop(Math.cos(th)) - 0.01 ? 0.9 * nk(th, y) / e : 1;
      if (!h && deep >= 1) continue;
      const k = Math.min(deep, h ? Math.max(0, h.distance - 0.0025 * Mw.getMaxScaleOnAxis()) / L : 1);
      A.setX(i, x * k - dx); A.setZ(i, P.zc + (z - P.zc) * k - dz); moved++;
    }
    if (moved) { A.needsUpdate = true; g.computeBoundingSphere(); }
  }
  return grp;
}
