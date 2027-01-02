// World-space surface detail for the level's PBR materials, patched into three's MeshStandardMaterial shader:
//  · a triplanar detail normal map (two frequencies) so plaster, stone, asphalt and grass read up close, without UVs
//  · macro albedo variation that breaks up texture tiling over tens of metres
//  · grime at the foot of walls and old weathering streaks running down them
//  · wet patches on the ground: darker, glossy, reflecting the sky (the night's damp and the morning fog; no rain)
//  · turf on the lawns and ramparts: matted, flattened late-autumn grass, mud where it's trodden, dew catching the light
import { THREE, reflection, surfTime, quality, qualityListeners } from './core.js';

/* ───────────── Tileable noise, generated once ───────────── */
function hash2(i, j, s) { let h = (i * 374761393 + j * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
// periodic value noise: `cells` lattice cells across the tile
function vnoise(x, y, cells, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const i0 = ((xi % cells) + cells) % cells, j0 = ((yi % cells) + cells) % cells, i1 = (i0 + 1) % cells, j1 = (j0 + 1) % cells;
  const a = hash2(i0, j0, s), b = hash2(i1, j0, s), c = hash2(i0, j1, s), d = hash2(i1, j1, s);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
function fbm(S, base, oct, s, gain = 0.5) {
  const out = new Float32Array(S * S);
  let amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    const cells = base << o, k = cells / S;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) out[j * S + i] += vnoise(i * k, j * k, cells, s + o * 17) * amp;
    norm += amp; amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}
function heightToNormal(h, S, strength) {
  const nx = new Float32Array(S * S), ny = new Float32Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const l = h[j * S + ((i + S - 1) % S)], r = h[j * S + ((i + 1) % S)], d = h[((j + S - 1) % S) * S + i], u = h[((j + 1) % S) * S + i];
    let x = (l - r) * strength, y = (d - u) * strength; const L = Math.hypot(x, y, 1);
    nx[j * S + i] = x / L; ny[j * S + i] = y / L;
  }
  return [nx, ny];
}
function dataTex(data, S) {
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
// R, G, B: low / mid / high frequency fbm, A: sparse blotches (stains, wet patches)
export const noiseTex = (() => {
  const S = 256, a = fbm(S, 4, 4, 1), b = fbm(S, 16, 3, 2), c = fbm(S, 48, 2, 3), d = fbm(S, 6, 5, 4, 0.6);
  const px = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { px[i * 4] = a[i] * 255; px[i * 4 + 1] = b[i] * 255; px[i * 4 + 2] = c[i] * 255; px[i * 4 + 3] = d[i] * 255; }
  return dataTex(px, S);
})();
// RG: fine grain normal (pores, grit, ~0.6 m tile), BA: medium undulation normal (dents, trowel marks, ~4 m tile)
export const detailTex = (() => {
  const S = 512;
  const fine = fbm(S, 32, 4, 11, 0.55);
  // pits: a few hundred small sharp dents
  for (let k = 0; k < 900; k++) {
    const cx = hash2(k, 1, 91) * S, cy = hash2(k, 2, 91) * S, r = 1 + hash2(k, 3, 91) * 2.5;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const q = Math.hypot(dx, dy) / r; if (q >= 1) continue;
      const i = ((Math.floor(cx) + dx + S) % S), j = ((Math.floor(cy) + dy + S) % S);
      fine[j * S + i] -= (1 - q * q) * 0.35;
    }
  }
  const med = fbm(S, 4, 4, 23, 0.5);
  const [fx, fy] = heightToNormal(fine, S, 9), [mx, my] = heightToNormal(med, S, 40);
  const px = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { px[i * 4] = (fx[i] * 0.5 + 0.5) * 255; px[i * 4 + 1] = (fy[i] * 0.5 + 0.5) * 255; px[i * 4 + 2] = (mx[i] * 0.5 + 0.5) * 255; px[i * 4 + 3] = (my[i] * 0.5 + 0.5) * 255; }
  return dataTex(px, S);
})();

/* Turf: ~11 000 flattened blades thrown down in layers over a 2.1 m tile, each a tapered ridge lying in its own
   direction (grass after frost and trampling lies flat, it doesn't stand). RG: normal, B: blade tint (0.5 = average),
   A: how much bare soil shows between the blades. */
export const turfTex = (() => {
  const S = 512, h = new Float32Array(S * S), tint = new Float32Array(S * S).fill(0.5), cover = new Float32Array(S * S);
  let sd = 5; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  const N = 11000;
  for (let k = 0; k < N; k++) {
    const x0 = r() * S, y0 = r() * S, L = 7 + r() * 16, w = 0.9 + r() * 0.9;
    const a = r() * Math.PI * 2, cx = Math.cos(a), cy = Math.sin(a), bend = (r() - 0.5) * 0.06;
    const layer = k / N * 0.6, tv = 0.25 + r() * 0.75;
    let px = x0, py = y0, dx = cx, dy = cy;
    for (let t = 0; t < L; t += 0.5) {
      const ww = w * (1 - t / L * 0.75);
      const nx = -dy, ny = dx;
      for (let o = -2; o <= 2; o++) {
        const q = Math.abs(o) / (ww + 0.5); if (q >= 1) continue;
        const i = ((Math.round(px + nx * o) % S) + S) % S, j = ((Math.round(py + ny * o) % S) + S) % S, id = j * S + i;
        const z = layer + Math.sqrt(1 - q * q) * 0.35;
        if (z > h[id]) { h[id] = z; tint[id] = tv * (0.7 + 0.3 * t / L); }
        cover[id] = Math.min(1, cover[id] + 0.5);
      }
      px += dx * 0.5; py += dy * 0.5;
      const c = Math.cos(bend), sn = Math.sin(bend); [dx, dy] = [dx * c - dy * sn, dx * sn + dy * c];
    }
  }
  const [nx, ny] = heightToNormal(h, S, 7);
  const px = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { px[i * 4] = (nx[i] * 0.5 + 0.5) * 255; px[i * 4 + 1] = (ny[i] * 0.5 + 0.5) * 255; px[i * 4 + 2] = tint[i] * 255; px[i * 4 + 3] = (1 - cover[i]) * 255; }
  return dataTex(px, S);
})();

/* ───────────── Shader patch ───────────── */
const VERT_HEAD = 'varying vec3 vSWP;\nvarying vec3 vSWN;\n';
const FRAG_HEAD = `varying vec3 vSWP;
varying vec3 vSWN;
uniform sampler2D sNoise, sDetail;
#ifdef S_TURF
uniform sampler2D sTurf;
#endif
uniform vec4 sDet;     // fine detail strength, medium strength, fine scale (1/m), medium scale
uniform vec4 sLook;    // macro variation, wall grime, ground wetness, weathering streaks
uniform vec4 sGrade;
#ifdef S_REFL
uniform sampler2D tRefl;
uniform mat4 mRefl;
uniform float sReflOn;
uniform float sTime;
#endif   // saturation, brightness, soot (dark blotches), dampness (overall gloss from the fog)
vec2 domUV(vec3 p, vec3 n) { vec3 a = abs(n); return a.y > 0.5 ? p.xz : (a.x > a.z ? p.zy : p.xy); }
#ifdef S_LOW
vec4 triN(vec3 p, vec3 w) { return texture2D(sNoise, domUV(p, vSWN)); }
#else
vec4 triN(vec3 p, vec3 w) { return texture2D(sNoise, p.zy) * w.x + texture2D(sNoise, p.xz) * w.y + texture2D(sNoise, p.xy) * w.z; }
#endif
`;
const FRAG_ALBEDO = `
  vec3 sN = normalize(vSWN);
  vec3 sBW = pow(abs(sN), vec3(4.0)); sBW /= dot(sBW, vec3(1.0));
  vec4 sMac = triN(vSWP / 37.0, sBW);
  vec4 sMac2 = triN(vSWP / 7.3, sBW);
  // macro variation: big soft blotches plus a mid-scale mottling
  // grade toward the grey, tired look of the real place: paint faded to grey, everything a shade darker
  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), diffuseColor.rgb, sGrade.x) * sGrade.y;
  // (kept broad: the mid-scale mottling read as grime smeared over every wall — dark, but not dirty)
  float sVar = (sMac.r - 0.5) * 0.55 + (sMac2.g - 0.5) * 0.16 + (sMac.a - 0.5) * 0.25;
  diffuseColor.rgb *= 1.0 + sVar * sLook.x;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.04, 1.0, 0.92), clamp(sMac2.a - 0.4, 0.0, 1.0) * sLook.x);
  float sWall = 1.0 - smoothstep(0.35, 0.75, abs(sN.y));
  // grime, rising capillary damp and faint moss at the foot of walls (splash-back, soot), wavy upper edge
  float sFoot = 1.0 - smoothstep(0.0, 0.72 + sMac2.b * 1.15, max(vSWP.y, 0.0));
  float sRiseDamp = (1.0 - smoothstep(0.0, 0.55 + sMac2.g * 0.55, max(vSWP.y, 0.0))) * sWall * sLook.y;
  float sMoss = smoothstep(0.54, 0.82, sMac.b * 0.62 + sMac2.a * 0.52) * sRiseDamp;
  // weathering streaks: noise stretched vertically (single domUV fetch on High, reuses sMac2 on Low)
#ifdef S_LOW
  vec4 sStr = sMac2;
#else
  vec4 sStr = texture2D(sNoise, domUV(vSWP * vec3(0.55, 0.045, 0.55), sN));
#endif
  float sStreak = smoothstep(0.52, 0.78, sStr.b * 0.6 + sStr.g * 0.6) * sWall;
#ifdef S_REFL
  // poured concrete walls (the perimeter, retaining walls): an expansion joint every 5 m with a dirty run-off streak
  // under it, so a long wall shows its scale instead of reading as one flat grey plane
  if (sWall > 0.5 && vSWP.y > 0.05) {
    float sJu = domUV(vSWP, sN).x / 5.0, sJd = min(fract(sJu), 1.0 - fract(sJu)) * 5.0, sJw = fwidth(sJu) * 5.0;
    float sJoint = 1.0 - smoothstep(0.012, 0.012 + sJw, sJd);
    float sJrun = (1.0 - smoothstep(0.0, 0.18 + 0.12 * sStr.r, sJd)) * 0.35;
    diffuseColor.rgb *= 1.0 - sWall * max(sJoint * 0.55, sJrun);
  }
#endif
  vec3 sDirt = diffuseColor.rgb * vec3(0.52, 0.50, 0.45);
  diffuseColor.rgb = mix(diffuseColor.rgb, sDirt, clamp(sFoot * sWall * sLook.y * 0.7 + sStreak * sLook.w * 0.3, 0.0, 0.6));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.17, 0.10), sMoss * 0.25);
  diffuseColor.rgb *= 1.0 - sRiseDamp * 0.18;
  // dirty run-off under every string course / sill line (storeys are 3.1 m): dark at the ledge, streaking down
  float sSy = fract(vSWP.y / 3.1);
  float sDrip = smoothstep(0.55, 0.98, sSy) * (1.0 - smoothstep(0.98, 1.0, sSy)) * smoothstep(0.35, 0.75, sStr.g * 0.7 + sStr.r * 0.5) * step(1.0, vSWP.y);
  diffuseColor.rgb *= 1.0 - sDrip * sWall * sLook.w * 0.18;
  // soot and smoke staining: big irregular dark clouds, heavier higher up the walls (smoke rose out of the windows)
  // only the big 37 m noise, so it is broad soft shading rather than blotchy smears
  float sSoot = smoothstep(0.55, 0.9, sMac.a * 0.9 + sMac.g * 0.35) * sGrade.z * (0.4 + 0.6 * smoothstep(2.0, 9.0, vSWP.y));
  diffuseColor.rgb *= 1.0 - sSoot * 0.35;
  // ground wetness: wide damp rim soaked into asphalt/concrete + mirror-like standing puddles + faint oil/grime spots
  float sUp = smoothstep(0.75, 0.95, sN.y);
  float sWetRaw = sMac.a * 0.68 + sMac2.r * 0.42 + (sMac2.b - 0.5) * 0.14;
  float sWetRim = smoothstep(0.42, 0.58, sWetRaw) * sUp * sLook.z;
  float sWet = smoothstep(0.57, 0.67, sWetRaw) * sUp * sLook.z;
  float sOil = smoothstep(0.72, 0.86, sMac2.a * 0.7 + sMac.b * 0.45) * sUp * sLook.z;
  // the whole yard is damp from the fog; the pooled patches are proper puddles
  float sDamp = sGrade.w * (sUp * 0.7 + sWall * (0.25 + sStreak * 0.6 + sFoot * 0.5));
  diffuseColor.rgb *= (1.0 - sWetRim * 0.22 - sWet * 0.24) * (1.0 - sDamp * 0.12) * (1.0 - sOil * 0.1);
  float sRust = 0.0;
#ifdef S_METAL
  sRust = smoothstep(0.46, 0.76, sMac2.a * 0.62 + sStr.b * 0.48 + sFoot * 0.35) * sLook.y;
  vec3 sRustCol = mix(vec3(0.24, 0.10, 0.05), vec3(0.42, 0.19, 0.08), sMac2.b);
  diffuseColor.rgb = mix(diffuseColor.rgb, sRustCol, sRust * 0.78);
#endif
  float sMud = 0.0, sMudWet = 0.0;
#ifdef S_TURF
  {
    // two scales of the blade tile, rotated against each other so the repeat never lines up
    vec2 tp = vSWP.xz / 2.1, tq = mat2(0.8, -0.6, 0.6, 0.8) * vSWP.xz / 0.83 + 0.31;
    vec4 tA = texture2D(sTurf, tp), tB = texture2D(sTurf, tq);
    float tFade = 1.0 - smoothstep(6.0, 30.0, length(vSWP - cameraPosition));
    float blade = mix(0.5, tA.b * 0.65 + tB.b * 0.35, 0.5 + 0.5 * tFade);
    // three grasses over the lawn: dull green, olive, frost-killed straw, in drifts metres across
    float dead = smoothstep(0.35, 0.75, sMac.g * 0.8 + sMac2.b * 0.5 - 0.15);
    vec3 green = diffuseColor.rgb * vec3(1.0, 1.25, 0.8) * 1.35;
    vec3 straw = vec3(0.30, 0.27, 0.18) * (0.6 + 0.6 * dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) / 0.2);
    vec3 turf = mix(green, mix(green, straw, 0.5), smoothstep(0.35, 0.75, sMac2.r));
    turf = mix(turf, straw, dead * 0.9);
    // tawny, over-wintered tussock drifts and bare scuffed earth at a third scale, so a long slope has bands and blotches rather than one green
    float tawny = smoothstep(0.45, 0.8, sMac.b * 0.7 + sMac2.a * 0.5);
    turf = mix(turf, vec3(0.38, 0.30, 0.17) * (0.7 + blade), tawny * 0.55);
    turf *= 0.3 + blade * 1.4;
    // soil between the blades, and trodden mud where people crossed (worn patches, darker and shiny)
    vec3 soil = vec3(0.10, 0.085, 0.07);
    turf = mix(turf, soil, (tA.a * 0.5 + tB.a * 0.3) * tFade * 0.35);
    sMud = smoothstep(0.62, 0.78, sMac.a * 0.75 + sMac2.g * 0.4 + sMac2.b * 0.15) * smoothstep(0.7, 0.95, sN.y);
    // trodden mud is brown clay, not black: lighter where it has dried on the crests, dark and wet in the hollows, with
    // tufts of flattened grass surviving in it and boot prints / wheel ruts churned in (the blade tile's soil channel, small)
    vec4 tM = texture2D(sTurf, vSWP.xz / 0.37 + 0.71);
    float mWet = smoothstep(0.3, 0.6, tM.a * 0.5 + sMac2.r * 0.5 + (sMac.g - 0.5) * 0.4);
    vec3 clay = mix(vec3(0.135, 0.105, 0.072), vec3(0.06, 0.047, 0.034), mWet);
    clay *= 0.6 + 0.8 * tM.b;
    float tuft = smoothstep(0.55, 0.78, tA.b * 0.7 + tB.b * 0.5) * (1.0 - mWet * 0.7);
    turf = mix(turf, mix(clay, turf * 0.7, tuft * 0.6), sMud);
    sMudWet = mWet;
    // dew: at grazing angles the matted blades go silvery-grey in the fog
    float sGraze = pow(1.0 - clamp(dot(normalize(cameraPosition - vSWP), sN), 0.0, 1.0), 3.0);
    turf = mix(turf, vec3(0.40, 0.43, 0.42), sGraze * 0.2 * (1.0 - sMud));
    diffuseColor.rgb = turf;
  }
#endif
`;
const FRAG_ROUGH = `
  roughnessFactor = roughnessFactor * (0.84 + sMac2.b * 0.32) * (1.0 - sDamp * 0.42) * (1.0 - sWetRim * 0.38 - sOil * 0.2) * (1.0 - sRiseDamp * 0.32);
  roughnessFactor = clamp(mix(roughnessFactor, 0.055, sWet * 0.96), 0.05, 1.0);
#ifdef S_METAL
  roughnessFactor = clamp(mix(roughnessFactor, 0.92, sRust * 0.85), 0.15, 1.0);
#endif
#ifdef S_TURF
  roughnessFactor = mix(0.82, mix(0.78, 0.3, sMudWet), sMud);   // dried crests matt, only the wet hollows shine
#endif
`;
const FRAG_METAL = `
#ifdef S_METAL
  metalnessFactor *= (1.0 - sRust * 0.85);
#endif
`;
const FRAG_NORMAL = `
  {
    float kf = sDet.x * (1.0 - sWet * 0.94), km = sDet.y * (1.0 - sWet * 0.88);
#ifdef S_LOW
    // Fast single-plane detail normal on Low (1 texture lookup instead of 9)
    vec2 duv = domUV(vSWP * sDet.z, sN);
    vec2 dt = (texture2D(sDetail, duv).xy * 2.0 - 1.0) * kf;
    vec3 aN = abs(sN);
    vec3 nW = aN.y > 0.5 ? vec3(dt.x, 0.0, dt.y) : (aN.x > aN.z ? vec3(0.0, dt.y, dt.x) : vec3(dt.x, dt.y, 0.0));
    normal = normalize(normal + (viewMatrix * vec4(nW, 0.0)).xyz);
#else
    // High quality: 2-frequency detail normal (fine + medium + close grit) via dominant plane (2-3 fetches instead of 9)
    vec2 duvF = domUV(vSWP * sDet.z, sN);
    vec2 duvM = domUV(vSWP * sDet.w, sN);
    vec4 df = texture2D(sDetail, duvF) * 2.0 - 1.0;
    vec4 dm = texture2D(sDetail, duvM) * 2.0 - 1.0;
    vec2 dn = df.xy * kf + dm.zw * km;
    float camD = length(vSWP - cameraPosition);
    if (camD < 12.0) {
      float kg = kf * 0.65 * (1.0 - smoothstep(4.0, 12.0, camD));
      dn += (texture2D(sDetail, duvF * 3.7 + 0.37).yx * 2.0 - 1.0) * kg;
    }
    vec3 aN = abs(sN);
    vec3 nW = aN.y > 0.5 ? vec3(dn.x, 0.0, dn.y) : (aN.x > aN.z ? vec3(0.0, dn.y, dn.x) : vec3(dn.x, dn.y, 0.0));
    normal = normalize(normal + (viewMatrix * vec4(nW, 0.0)).xyz);
#endif
#ifdef S_TURF
    // the blades, on the up-facing turf: tangent-space XY of the tile lies along world X / Z
    vec2 tp = vSWP.xz / 2.1;
    vec2 bA = texture2D(sTurf, tp).xy * 2.0 - 1.0;
#ifdef S_LOW
    float kb = 1.25 * (1.0 - sMud * 0.8) * smoothstep(0.5, 0.9, sN.y) * (1.0 - smoothstep(8.0, 28.0, length(vSWP - cameraPosition)));
    vec2 bn = bA * kb;
#else
    vec2 tq = mat2(0.8, -0.6, 0.6, 0.8) * vSWP.xz / 0.83 + 0.31;
    vec2 bB = texture2D(sTurf, tq).xy * 2.0 - 1.0;
    bB = mat2(0.8, 0.6, -0.6, 0.8) * bB;
    float kb = 1.4 * (1.0 - sMud * 0.8) * smoothstep(0.5, 0.9, sN.y) * (1.0 - smoothstep(8.0, 35.0, length(vSWP - cameraPosition)));
    vec2 bn = (bA * 0.6 + bB * 0.5) * kb;
#endif
    normal = normalize(normal + (viewMatrix * vec4(bn.x, 0.0, bn.y, 0.0)).xyz);
#endif
  }
`;

// wet ground: planar reflection on High; on Low, boosted Fresnel PMREM IBL keeps puddles glossy and watery at 0 extra pass cost
const FRAG_REFL = `
#ifdef S_REFL
  float rFres = mix(0.35, 1.0, pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0));
  if (sReflOn > 0.5) {
    vec3 wN = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float rRipX = (sin(vSWP.x * 7.2 + vSWP.z * 3.1 + sTime * 2.1) * 0.015 + sin(vSWP.x * 14.5 - vSWP.z * 8.8 + sTime * 3.3) * 0.008) * sWet;
    float rRipZ = (cos(vSWP.z * 6.6 - vSWP.x * 4.2 + sTime * 1.85) * 0.015 + cos(vSWP.z * 13.2 + vSWP.x * 8.1 - sTime * 3.0) * 0.008) * sWet;
    vec4 rp = mRefl * vec4(vSWP.x + wN.x * 0.25 + rRipX, 0.0, vSWP.z + wN.z * 0.25 + rRipZ, 1.0);
    vec2 ruv = rp.xy / rp.w;
    float rIn = smoothstep(0.0, 0.03, ruv.x) * smoothstep(1.0, 0.97, ruv.x) * smoothstep(0.0, 0.03, ruv.y) * smoothstep(1.0, 0.97, ruv.y);
    float rK = rIn * (1.0 - smoothstep(0.15, 0.6, abs(vSWP.y))) * smoothstep(0.85, 0.97, sN.y);
    vec3 rc = textureLod(tRefl, ruv, clamp(roughnessFactor * 8.5 - 0.25, 0.0, 6.0)).rgb;
    rc *= mix(vec3(0.94, 0.98, 1.06), vec3(1.0), smoothstep(0.0, 1.0, rc.r - rc.b + 0.5));   // keep cold blue sky cool, let fire/warm lights read warm in the puddles
    radiance = mix(radiance, rc, clamp(0.86 * rK * rFres * (1.0 - smoothstep(0.08, 0.46, roughnessFactor)), 0.0, 0.92));   // Fresnel puddles mirror sharply; damp asphalt catches grazing sheen
  } else if (sWet > 0.05) {
    float rRipple = 1.0 + sin(vSWP.x * 8.0 + vSWP.z * 3.5 + sTime * 2.2) * 0.06 * sWet;
    radiance *= mix(1.0, 1.42 * rRipple, sWet * rFres);
  }
#endif
`;

// per-class settings: [fine detail, medium, fine scale, medium scale], [macro, grime, wet, streaks],
// [saturation, brightness, soot, dampness]
export const SURF = {
  // dark, but clean: grime / streaks / soot dialled well down; brightness a touch lower so the scene stays as dark
  ground:   [[0.125, 0.095, 1.75, 0.24], [0.4, 0.5, 1.0, 0.4], [0.55, 0.9, 0.12, 0.8]],
  // walls: the warm yellow render of the real blocks (photos), still tired and a little dull; the relief is a trowelled coat, not crumpled paper
  walls:    [[0.2, 0.06, 1.45, 0.25], [0.3, 0.55, 0.0, 0.55], [0.68, 0.74, 0.3, 0.7]],
  stone:    [[0.44, 0.15, 1.25, 0.2], [0.4, 0.55, 0.0, 0.5], [0.4, 0.6, 0.25, 0.8]],
  roof:     [[0.2, 0.1, 1.4, 0.2], [0.55, 0.0, 0.0, 0.0], [0.8, 0.68, 0.3, 0.7]],
  grass:    [[0.2, 0.42, 1.0, 0.12], [0.9, 0.0, 0.0, 0.0], [0.75, 0.75, 0.0, 0.4]],
  metal:    [[0.16, 0.1, 2.5, 0.4], [0.3, 0.4, 0.0, 0.4], [0.6, 0.78, 0.2, 1.0]],
  wood:     [[0.25, 0.12, 2.0, 0.3], [0.35, 0.25, 0.0, 0.2], [0.6, 0.7, 0.2, 0.8]],
  brick:    [[0.34, 0.11, 1.45, 0.25], [0.35, 0.45, 0.0, 0.5], [0.72, 0.92, 0.3, 0.6]],
  field:    [[0.14, 0.35, 0.9, 0.1], [0.9, 0.0, 0.0, 0.0], [0.8, 0.8, 0.0, 0.6]],
  interior: [[0.045, 0.02, 1.6, 0.3], [0.2, 0.25, 0.0, 0.0], [0.85, 0.95, 0.15, 0.0]],
};
const patchedMats = [];
qualityListeners.push(() => { for (const m of patchedMats) m.needsUpdate = true; });
export function patchSurface(m, cls) {
  const [det, look, grade] = SURF[cls];
  m.userData.surf = { det: new THREE.Vector4(...det), look: new THREE.Vector4(...look), grade: new THREE.Vector4(...grade) };
  patchedMats.push(m);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.sNoise = { value: noiseTex };
    sh.uniforms.sDetail = { value: detailTex };
    sh.uniforms.sDet = { value: m.userData.surf.det };
    sh.uniforms.sLook = { value: m.userData.surf.look };
    sh.uniforms.sGrade = { value: m.userData.surf.grade };
    if (quality.level !== 'high') {
      sh.defines = { ...(sh.defines || {}), S_LOW: '' };
    }
    if (cls === 'grass') {
      sh.defines = { ...(sh.defines || {}), S_TURF: '' };
      sh.uniforms.sTurf = { value: turfTex };
    }
    if (cls === 'metal') {
      sh.defines = { ...(sh.defines || {}), S_METAL: '' };
    }
    if (cls === 'ground') {
      sh.defines = { ...(sh.defines || {}), S_REFL: '' };
      sh.uniforms.tRefl = reflection.tex;
      sh.uniforms.mRefl = { value: reflection.matrix };
      sh.uniforms.sReflOn = reflection.on;
      sh.uniforms.sTime = surfTime;
    }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vSWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vSWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + FRAG_ALBEDO)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAG_ROUGH)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + FRAG_METAL)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NORMAL)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + FRAG_REFL);
  };
  m.customProgramCacheKey = () => 'surf20_' + cls + (quality.level === 'high' ? '_hi' : '_lo');
  m.needsUpdate = true;
}
// which class a level mesh belongs to, from its ENV_<material> name
export function surfaceClass(name) {
  const n = name.replace(/^ENV_/, '').replace(/__UP_\w+$/, '').replace(/__DYN\d+/, '').replace(/\.\d+$/, '');
  if (/^(asphalt|slabs|concrete|kerb|terrazzo|clay|coal|burnt|manhole|water)/.test(n)) return /terrazzo/.test(n) ? 'interior' : 'ground';
  if (/^(hallfloor|ffloor)/.test(n)) return 'ground';        // wet patches and real reflections on the hall floor
  if (/^hallwall/.test(n)) return 'interior';
  if (/^brick/.test(n)) return 'brick';
  if (/^(plaster|damp|trim|reveal|facade|soffit)/.test(n)) return 'walls';
  if (/^stone/.test(n)) return 'stone';
  if (/^(roof|saw|tin)/.test(n)) return 'roof';
  if (/^(grass|rampart|pitch)/.test(n)) return 'grass';
  if (/^(fcrop|fplow|fstub|ftrack|dmud|dpath|dstraw|dburn|dleaf|dgravel|doil|dcrack|dpatch|dtire|ddust|dblood|wstreak|wrust|wpatch|wdamp|wsoot)/.test(n)) return 'field';
  if (/^(doorA|doorB|gateA|celldoorB)$/.test(n)) return 'brick';        // painted leaves: lit like plaster, not like bare steel
  if (/^green/.test(n)) return 'brick';                                  // painted green steel (dumpsters): lit like paint, not rusty bare metal (read as camouflage)
  if (/^(metal|door|celldoor|steel|rust|bars|rim)/.test(n)) return 'metal';
  if (/^(wood|bark|board)/.test(n)) return 'wood';
  if (/^(intwall|ceiling)/.test(n)) return 'interior';
  return null;
}
