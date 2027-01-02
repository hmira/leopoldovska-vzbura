// Leopoldovská vzbura — woven cloth, canvas, nylon, leather and painted steel for the clothes and the kit of the policemen (src/uniforms.js, src/kit.js).
import * as THREE from 'three';

/* ───────────── Cloth ───────────── */
const TAU = Math.PI * 2, KIND = {       // every tile is 6 cm of cloth
  cotton: { fold: 0.0026, twill: 0.16, slub: 0.09, rough: 0.94, bump: 0.45, threads: 60 },
  wool: { fold: 0.0014, twill: 0.10, slub: 0.16, rough: 0.98, bump: 0.6, threads: 40 },
  nylon: { twill: 0.05, slub: 0.02, rough: 0.72, bump: 0.25, threads: 84 },
  canvas: { twill: 0.02, slub: 0.22, rough: 0.97, bump: 0.8, threads: 34 },
  leather: { grain: true, rough: 0.6, bump: 0.5 },
  steel: { paint: true, rough: 0.58, bump: 0.35 },
};
const tiles = {};
function tile(kind, N = 512) {
  if (tiles[kind]) return tiles[kind]; const K = KIND[kind], c = document.createElement('canvas'), b = document.createElement('canvas'); c.width = c.height = b.width = b.height = N; const x = c.getContext('2d'), y = b.getContext('2d'), I = x.createImageData(N, N), H = y.createImageData(N, N);
  const line = (n) => { const a = Float32Array.from({ length: N }, () => Math.random() - 0.5); for (let t = 0; t < n; t++) for (let i = 0; i < N; i++) a[i] = (a[(i + N - 1) % N] + a[i] * 2 + a[(i + 1) % N]) / 4; return a; };
  const warp = line(2), weft = line(2), L = Array.from({ length: 16 }, () => line(40)); let cells = null;
  if (K.grain) { const n = 900, P = Array.from({ length: n }, () => [Math.random() * N, Math.random() * N]), G = 32, grid = Array.from({ length: G * G }, () => []); P.forEach((p, i) => grid[((p[1] / N * G) | 0) * G + ((p[0] / N * G) | 0)].push(i));
    cells = (i, j) => { let a = 1e9, d = 1e9; const gx = (i / N * G) | 0, gy = (j / N * G) | 0; for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const k of grid[((gy + v + G) % G) * G + (gx + u + G) % G]) { let dx = Math.abs(P[k][0] - i), dy = Math.abs(P[k][1] - j); dx = Math.min(dx, N - dx); dy = Math.min(dy, N - dy); const q = dx * dx + dy * dy; if (q < a) { d = a; a = q; } else if (q < d) d = q; } return Math.min(1, (Math.sqrt(d) - Math.sqrt(a)) / 5); }; }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (j * N + i) * 4, nz = Math.random() - 0.5; let k, h;
    if (K.paint) { k = 0.97 + 0.05 * nz + 0.05 * (warp[i] + weft[j]); h = 128 + 60 * nz; }
    else if (cells) { const q = cells(i, j); k = 0.86 + 0.14 * q + 0.05 * nz; h = 70 + 110 * q + 14 * nz; }
    else { const tw = Math.sin((i + j) / N * TAU * K.threads), th = Math.sin(i / N * TAU * K.threads * 1.5) * Math.sin(j / N * TAU * K.threads * 1.5), sl = warp[i] * (0.6 + 3 * L[i % 16][j]) + 0.6 * weft[j] * (0.6 + 3 * L[(j + 7) % 16][i]); k = 1 + K.twill * tw * 0.5 + 0.06 * th + K.slub * sl + 0.09 * nz; h = 128 + 45 * tw * (K.twill > 0.08 ? 1 : 0.3) + 35 * th + 160 * K.slub * sl + 26 * nz; }
    I.data[o] = I.data[o + 1] = I.data[o + 2] = 222 * k; H.data[o] = H.data[o + 1] = H.data[o + 2] = h; I.data[o + 3] = H.data[o + 3] = 255; }
  x.putImageData(I, 0, 0); y.putImageData(H, 0, 0);
  const T = (q) => { const t = new THREE.CanvasTexture(q); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(1 / 0.06); t.anisotropy = 8; return t; }; return (tiles[kind] = { map: T(c), bump: T(b) });
}
const NOISE = `float gH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float gN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(gH(i), gH(i + vec3(1,0,0)), f.x), mix(gH(i + vec3(0,1,0)), gH(i + vec3(1,1,0)), f.x), f.y), mix(mix(gH(i + vec3(0,0,1)), gH(i + vec3(1,0,1)), f.x), mix(gH(i + vec3(0,1,1)), gH(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
/** sew: the geometry has aSew. dirt 0…1: the yard's dust and mud up the legs, handling, fading. seed: every man his own wear. */
export function clothMaterial(color, { kind = 'cotton', camo = false, dirt = 0.5, seed = 1, sew = true, band = null, bandSide = 1, metal = 0, fold, side = 0 } = {}) {
  const K = KIND[kind], t = tile(kind), m = new THREE.MeshStandardMaterial({ name: 'Uniform', color, map: t.map, bumpMap: t.bump, bumpScale: K.bump, roughness: K.rough, metalness: metal, envMapIntensity: kind === 'leather' ? 0.9 : 0.45, side: THREE.DoubleSide });
  const U = { uDirt: { value: dirt }, uSeed: { value: seed }, uSide: { value: side }, uFold: { value: fold ?? K.fold ?? 0 }, uCamo: { value: camo ? 1 : 0 }, uBand: { value: new THREE.Color(band ?? '#a8201a') }, uBandK: { value: band ? bandSide : 0 }, uLea: { value: kind === 'leather' || kind === 'steel' ? 1 : 0 } };
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${sew ? 'attribute vec4 aSew;' : ''} varying vec4 vSew; varying vec3 vRest; varying vec2 vCloth;`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvRest = position; vSew = ${sew ? 'aSew' : 'vec4(1.0)'}; vCloth = uv;`)
      .replace('#include <shadowmap_vertex>', '#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS + NUM_SPOT_LIGHT_COORDS + NUM_POINT_LIGHT_SHADOWS > 0\nworldPosition.xyz += inverseTransformDirection(transformedNormal, viewMatrix) * 0.006;\n#endif\n#include <shadowmap_vertex>');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vSew; varying vec3 vRest; varying vec2 vCloth; uniform float uDirt, uSeed, uCamo, uBandK, uLea; uniform vec3 uBand;\n${NOISE}\nfloat uDust, uSD, uRow; uniform float uFold, uSide;
  float ridge(vec3 p) { float n = gN(p) * 0.72 + gN(p * 1.9 + 4.0) * 0.28; n = n * 2.0 - 1.0; return exp(-n * n * 5.0); }      // rounded, no kink on the crest (it read as contour lines)
  float folds(vec3 p) {        // creases where the limbs bend, slack above the cuffs and the boots, drag lines at the armpit and the crotch
    float ax = abs(p.x), arm = smoothstep(0.20, 0.27, ax) * step(1.2, p.y), e = exp(-pow((ax - 0.47) / 0.085, 2.0)), c = smoothstep(0.52, 0.68, ax);
    vec3 a = vec3(p.x * 34.0 + 5.0 * gN(p * 9.0), p.y * 9.0, p.z * 9.0) + uSeed; float s = arm * (0.35 + 0.9 * e + 0.55 * c) * ridge(a);
    float leg = smoothstep(0.86, 0.76, p.y) , k = exp(-pow((p.y - 0.50) / 0.09, 2.0)), b = smoothstep(0.42, 0.30, p.y); vec3 l = vec3(p.x * 8.0, p.y * 30.0 + 6.0 * gN(p * 8.0), p.z * 8.0) + uSeed * 1.3; s += leg * (0.30 + 0.8 * k + 0.9 * b) * ridge(l);
    float tr = (1.0 - arm) * smoothstep(0.80, 0.90, p.y); vec3 t = vec3(p.x * 9.0 + p.y * 7.0 * sign(p.x), p.y * 16.0 + 4.0 * gN(p * 7.0), p.z * 9.0) + uSeed * 0.7; s += tr * (0.25 + 0.8 * exp(-pow((p.y - 1.10) / 0.07, 2.0))) * ridge(t);
    return s * s * 0.5 + s * 0.5; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 p = vRest + uSeed * 3.7; vec3 c = diffuseColor.rgb; float n1 = gN(p * 6.0), n2 = gN(p * 27.0), n3 = gN(p * 90.0);
          if (uCamo > 0.5) {              // ČSLA vz. 60 „jehličí“ (rain pattern): short dark dashes thick on khaki
            vec2 q = vCloth / vec2(0.009, 0.030); float col = floor(q.x), fu = fract(q.x), sh = gH(vec3(col, 3.1, 0.0)) * 7.0, row = floor(q.y + sh), fv = fract(q.y + sh), r = gH(vec3(col, row, 1.7)), len = 0.35 + 0.55 * gH(vec3(col, row, 8.3)), aa = fwidth(q.x);
            float dash = step(r, 0.5) * (1.0 - smoothstep(0.17, 0.17 + aa, abs(fu - 0.5))) * step(fv, len); c *= mix(vec3(1.0), mix(vec3(0.33, 0.37, 0.27), vec3(0.45, 0.3, 0.22), step(0.62, gH(vec3(col, row, 4.4)))), dash * 0.9 * (1.0 - smoothstep(0.6, 2.0, aa) * 0.4)); }
          float arm = vRest.x * uBandK, bd = step(0.001, abs(uBandK)) * smoothstep(0.286, 0.289, arm) * smoothstep(0.392, 0.389, arm) * step(vSew.b, 0.5); c = mix(c, uBand * (0.8 + 0.3 * n2), bd);
          float lum = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(c, vec3(lum), (1.0 - uLea) * 0.16 * n1 * (1.0 - bd)); c *= 1.0 + 0.20 * (n1 - 0.5) + 0.10 * (n2 - 0.5) + 0.05 * (n3 - 0.5);
          uSD = vSew.g * 0.03; if (uSide > 0.0 && vSew.b < 0.5) uSD = min(uSD, abs(abs(vCloth.x) - uSide)); float w = fwidth(uSD), f = 1.0 - smoothstep(0.0012, 0.0045, w);
          c *= mix(0.80, 1.0, smoothstep(0.0, 0.0045, uSD)); c *= 1.0 + 0.13 * vSew.b * (smoothstep(0.004, 0.0015, uSD) * 0.0 + (1.0 - smoothstep(0.002, 0.009, uSD)) * smoothstep(0.0005, 0.002, uSD)) * (0.5 + n2);     // edges rubbed pale
          float dash2 = smoothstep(0.25, 0.42, abs(fract((vCloth.x + vCloth.y) * 230.0) - 0.5) * 2.0); uRow = (1.0 - smoothstep(0.0004, 0.0010, abs(uSD - 0.0058))) * dash2 * f; c *= 1.0 - 0.30 * uRow;
          c *= mix(0.42, 1.0, smoothstep(0.0, 1.0, vSew.r));
          uDust = clamp(smoothstep(0.62, 0.12, vRest.y + 0.22 * (n1 - 0.5)) * smoothstep(0.15, 0.95, n2 * 0.5 + n1 * 0.45 + n3 * 0.25) + 0.22 * smoothstep(0.55, 0.9, gN(p * 11.0 + 9.0) * 0.75 + n3 * 0.3) * smoothstep(1.35, 0.8, vRest.y), 0.0, 1.0) * uDirt; c = mix(c, mix(c, vec3(0.19, 0.165, 0.13), 0.62) * (0.8 + 0.4 * n2), uDust * 0.75);
          diffuseColor.rgb = c; }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 1.0, uDust); if (uLea > 0.5) roughnessFactor *= 0.8 + 0.5 * gN(vRest * 34.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 q = vRest + uSeed; float sw = fwidth(uSD), sF = 1.0 - smoothstep(0.0012, 0.0045, sw), hh = (-0.0006 * (1.0 - smoothstep(0.0, 0.0035, uSD)) - 0.00035 * uRow) * sF + (1.0 - uLea) * 0.0011 * (gN(q * vec3(38.0, 22.0, 38.0)) - 0.5) * (1.0 - smoothstep(0.004, 0.02, length(fwidth(vRest)))) + uFold * folds(vRest);
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), R1 = cross(sy, normal), R2 = cross(normal, sx); float det = dot(sx, R1) * faceDirection; normal = normalize(abs(det) * normal - sign(det) * (dFdx(hh) * R1 + dFdy(hh) * R2)); }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        { float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0); reflectedLight.indirectDiffuse *= mix(0.42, 1.0, vSew.r) * (1.0 + 0.5 * rim * (1.0 - uLea)); reflectedLight.directDiffuse *= 1.0 + 0.25 * rim * (1.0 - uLea); reflectedLight.indirectSpecular *= uLea > 0.5 ? 1.0 : 0.35; reflectedLight.directSpecular *= uLea > 0.5 ? 1.0 : 0.5; }`); };
  m.customProgramCacheKey = () => 'uniform' + (sew ? 'S' : ''); return m;
}
