// Leopoldovská vzbura — people that don't read as dolls. One shader layer over the baked atlas of every person (the riot
// officer and his squad, the main inmate, the crowd), plus the strand cards of hair and beards.
//
//   skin   found in the atlas by its colour (warm, r > g > b, not khaki or leather); matte (no wet plastic sheen), pores and
//          fine wrinkles as a bump, blotchy colour (redder nose, cheeks and ears, bluish beard shadow on the jaw), a little
//          warmth in the shadows the way light scatters under real skin
//   cloth  everything else that isn't metal: never shinier than worn wool / cotton, a woven grain, uneven fading, sheen at
//          grazing angles instead of a specular highlight, dust caked from the boots up
//   hair   strand cards: no gloss, strands of their own brightness, grey strands with age
//
// Everything is measured in the bind pose (vRest: metres, feet at y = 0, facing −Z for both the officer and the MPFB bodies),
// so the grain stays glued to the cloth however the man moves. Each person gets his own uniforms (skin tone, flush,
// stubble, dust, fading, seed), so two men on the same mesh still look like two men.
import { THREE } from './core.js';

const COMMON = /* glsl */`
  varying vec3 vRest; varying float vHat;
  uniform vec3 huTone; uniform float huRed, huStub, huDirt, huFade, huSeed, huSkinK, huClothK;
  uniform vec3 huEye, huCloth, huHair; uniform float huNape;
  float huH(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float huN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(huH(i), huH(i + vec3(1,0,0)), f.x), mix(huH(i + vec3(0,1,0)), huH(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(huH(i + vec3(0,0,1)), huH(i + vec3(1,0,1)), f.x), mix(huH(i + vec3(0,1,1)), huH(i + vec3(1,1,1)), f.x), f.y), f.z); }
  // a bump in the bind pose: h in metres → the shading normal (three's perturbNormalArb with true slopes, so pores stay
  // pores whether the camera is 30 cm or 10 m away)
  vec3 huBump(vec3 n, float h, float faceDir) {
    vec3 sp = -vViewPosition, dpx = dFdx(sp), dpy = dFdy(sp);
    float lx = max(length(dpx), 1e-6), ly = max(length(dpy), 1e-6);
    vec2 s = vec2(dFdx(h) / lx, dFdy(h) / ly);
    vec3 sx = dpx / lx, sy = dpy / ly, r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1) * faceDir;
    return normalize(abs(det) * n - sign(det) * (s.x * r1 + s.y * r2));
  }
  // how much of a feature of frequency f (1/m) the pixel can still hold: 1 = sharp, 0 = finer than a pixel (fade it out)
  float huKeep(float f) { float px = length(fwidth(vRest)); return 1.0 - smoothstep(0.22, 0.6, px * f); }
`;

const FRAG = /* glsl */`
  float huSkin = 0.0, huClo = 0.0;
  {
    vec3 c = diffuseColor.rgb;                                   // linear albedo from the atlas
    // the officers' painted hair: its edge on the nape was a staircase of texels. A clipped neck instead: the hair thins out
    // down to a line that rises toward the ears, in the man's own colour, strand by strand
    if (huNape > 0.5 && vHat < 0.5) {                            // the riot helmet is in the same mesh: not a hair on it
      vec3 e = vRest - huEye; float a0 = abs(e.x), l0 = dot(c, vec3(0.3, 0.59, 0.11));
      float head = smoothstep(-0.135, -0.125, e.y) * smoothstep(0.17, 0.15, e.y) * smoothstep(0.13, 0.11, a0), back = head * smoothstep(0.066, 0.080, e.z) * smoothstep(0.079, 0.075, a0);
      float st = huN(vec3(e.x * 900.0, e.y * 90.0, e.z * 900.0) + huSeed), line = mix(-0.074, -0.044, smoothstep(0.02, 0.07, a0)) + 0.006 * (huN(vec3(e.x * 60.0, 1.0, huSeed)) - 0.5);
      float on = smoothstep(-0.017, 0.013, e.y - line + 0.016 * (st - 0.5)), top = head * max(smoothstep(0.004, 0.018, e.z), smoothstep(0.045, 0.06, e.y));
      vec3 hairC = huHair * (0.55 + 0.7 * st), skinC = vec3(0.275, 0.125, 0.080);
      float isHair = 1.0 - smoothstep(0.03, 0.10, l0);
      float earZ = smoothstep(0.0665, 0.0690, a0) * smoothstep(-0.052, -0.044, e.y) * smoothstep(0.014, 0.009, e.y) * smoothstep(0.056, 0.061, e.z) * smoothstep(0.094, 0.088, e.z);
      earZ = max(earZ, smoothstep(0.052, 0.056, a0) * (1.0 - smoothstep(0.8, 1.05, length(vec2((e.z - 0.076) / 0.0135, (e.y + 0.018) / 0.024)))));
      back *= 1.0 - earZ;
      c = mix(c, hairC, top * isHair * (1.0 - back) * (1.0 - earZ)); c = mix(c, skinC * 0.62, earZ * isHair * (1.0 - back));           // the hollow of the ear is skin in shadow, not hair
      // the painted moustache goes: whoever has one has it of hairs (src/moustache.js), the rest are shaved
      float mz = smoothstep(0.0, 0.006, e.y - mix(-0.0625, -0.0740, smoothstep(0.022, 0.031, a0))) * smoothstep(-0.039, -0.045, e.y) * smoothstep(0.052, 0.040, a0) * smoothstep(0.004, -0.003, e.z);
      vec3 lipSk = vec3(0.345, 0.160, 0.102) * (0.94 + 0.12 * huN(vec3(e.x * 700.0, e.y * 700.0, huSeed)));
      #ifdef KIT_SKIN
        lipSk *= KIT_SKIN;                                     // (a weathered kit: squad_gear.js)
      #endif
      c = mix(c, max(c, lipSk), mz * 0.92);
      // between the lips: dark, not a white thread
      c = mix(c, vec3(0.075, 0.024, 0.020), smoothstep(0.27, 0.32, c.g / max(c.r, 1e-4)) * smoothstep(0.0225, 0.0195, a0) * smoothstep(-0.0710, -0.0695, e.y) * smoothstep(-0.0622, -0.0640, e.y) * smoothstep(0.0, -0.006, e.z));
      // the brows: hairs over the skin along the ridge, thick by the nose, thinning out to the temple
      float bt = clamp((a0 - 0.011) / 0.040, 0.0, 1.0), by = 0.0112 + 0.0065 * sin(min(bt * 1.5, 1.0) * 1.5708) - 0.0075 * smoothstep(0.62, 1.0, bt), bw = mix(0.0052, 0.0020, bt) * (0.85 + 0.3 * fract(huSeed));
      float bn = huN(vec3(a0 * 700.0 - e.y * 900.0, e.y * 420.0 + a0 * 260.0, huSeed)), bz = 1.0 - smoothstep(0.55, 1.15, abs(e.y - by) / bw + 0.7 * (bn - 0.5));
      c = mix(c, huHair * (0.45 + 0.5 * bn), 0.88 * bz * smoothstep(0.0095, 0.0135, a0) * smoothstep(0.053, 0.048, a0) * smoothstep(0.016, 0.004, e.z));
      c = mix(c, mix(mix(c, skinC, 1.0 - smoothstep(0.14, 0.24, l0)), hairC, on), back);
    }
    float mx = max(c.r, 1e-4);
    // skin: warm (r > g > b), green well under red (khaki and olive have g ≈ r), bright enough not to be leather
    float warm = smoothstep(0.0, 0.03, c.r - c.g) * smoothstep(-0.005, 0.02, c.g - c.b);
    float gr = c.g / mx, br = c.b / mx;
    huSkin = warm * (1.0 - smoothstep(0.66, 0.78, gr)) * smoothstep(0.24, 0.34, gr) * (1.0 - smoothstep(0.62, 0.74, br))
           * smoothstep(0.1, 0.2, c.r) * huSkinK;
    float metal = metalnessFactor;
    huClo = (1.0 - huSkin) * (1.0 - smoothstep(0.25, 0.6, metal)) * huClothK;

    vec3 p = vRest + huSeed;
    bool ball = vHat < -0.5; if (ball) { huSkin = 0.0; huClo = 0.0; }                 // the officers' eyeballs (uniforms.js marks them): painted below
    vec3 q = vRest - huEye;                                      // from the middle between the eyeballs: +y up, −z the face
    float ax = abs(q.x);
    float lum0 = dot(c, vec3(0.3, 0.59, 0.11));
    float face = smoothstep(0.1, 0.07, ax) * smoothstep(-0.16, -0.12, q.y) * smoothstep(0.12, 0.08, q.y) * smoothstep(0.06, 0.0, q.z);
    // ── the painted brows and the black rims round the eyes: real brows are hairs over skin in the man's own hair colour,
    //    lashes a soft shadow, not eyeliner ──
    float dark = (1.0 - smoothstep(0.025, 0.09, lum0)) * (1.0 - huSkin) * face;
    float browZ = smoothstep(0.004, 0.012, q.y) * smoothstep(0.045, 0.03, q.y) * smoothstep(0.065, 0.05, ax) * smoothstep(0.0, -0.01, q.z);
    float lashZ = smoothstep(-0.02, -0.01, q.y) * smoothstep(0.016, 0.006, q.y) * smoothstep(0.008, 0.016, ax) * smoothstep(0.058, 0.045, ax) * smoothstep(0.0, -0.008, q.z);
    float bh = huN(vec3(q.x * 1500.0, q.y * 300.0, huSeed));
    c = mix(c, mix(huTone * vec3(0.42, 0.3, 0.24), huHair * (0.75 + 0.5 * bh), 0.55 + 0.35 * bh), dark * browZ * 0.85);
    c = mix(c, huTone * mix(vec3(0.26, 0.17, 0.14), vec3(0.30, 0.145, 0.095), smoothstep(-0.003, -0.0055, q.y)), dark * lashZ * mix(0.6, 0.92, smoothstep(-0.003, -0.0055, q.y)));          // (the lower rim is lid, not a grey crescent)
    // the whites of the eyes: never paper-white (veined, wet, in the shadow of the brow), the iris a little darker
    float eyeZ = smoothstep(0.014, 0.019, ax) * smoothstep(0.05, 0.044, ax) * smoothstep(0.014, 0.009, abs(q.y)) * smoothstep(0.012, 0.0, q.z);
    float white = smoothstep(0.35, 0.6, lum0) * eyeZ * (1.0 - huSkin);
    c = mix(c, c * vec3(0.5, 0.44, 0.4), white);
    diffuseColor.rgb = c;
    // ── skin ──
    float hgt = 0.0;
    {
      float n1 = huN(p * 38.0), n2 = huN(p * 140.0 + 7.0), n3 = huN(p * 9.0 + 3.0);
      vec3 sk = c * huTone;
      sk = mix(sk, vec3(dot(sk, vec3(0.3, 0.59, 0.11))) * vec3(1.1, 1.0, 0.93), 0.22) * 1.06;   // less salmon, more of a real complexion
      // blotches: uneven, some redder some sallower; never a flat airbrushed colour
      sk *= 1.0 + 0.16 * (n1 - 0.5) + 0.07 * (n2 - 0.5);
      sk = mix(sk, sk * vec3(1.08, 0.9, 0.88), smoothstep(0.45, 0.85, n3) * 0.4);
      // the face: flush on the nose, the cheeks and the ears (the cold of a March dawn, a night without sleep)
      float cheek = face * smoothstep(0.022, 0.035, ax) * smoothstep(0.065, 0.05, ax) * smoothstep(-0.07, -0.045, q.y) * smoothstep(-0.005, -0.02, q.y);
      float nose = smoothstep(0.02, 0.01, ax) * smoothstep(-0.06, -0.04, q.y) * smoothstep(0.0, -0.02, q.y) * smoothstep(-0.015, -0.03, q.z);
      float ear = smoothstep(0.06, 0.068, ax) * smoothstep(-0.05, -0.03, q.y) * smoothstep(0.03, 0.015, q.y) * smoothstep(0.0, 0.02, q.z);
      float flush = clamp(cheek * 0.5 + nose * 0.6 + ear * 0.5, 0.0, 1.0) * (0.15 + 0.7 * huRed) * (0.7 + 0.6 * n1);
      sk = mix(sk, sk * vec3(1.1, 0.82, 0.8), flush);
      // under the eyes: a little darker and bluish after a sleepless night
      float bags = face * smoothstep(0.012, 0.02, ax) * smoothstep(0.05, 0.035, ax) * smoothstep(-0.03, -0.018, q.y) * smoothstep(-0.006, -0.014, q.y);
      sk = mix(sk, sk * vec3(0.86, 0.82, 0.86), bags * 0.6);
      // beard shadow: shaved this morning or not at all — dark roots under the skin of the jaw, chin, upper lip and neck
      float lips = smoothstep(0.03, 0.022, ax) * smoothstep(-0.095, -0.088, q.y) * smoothstep(-0.06, -0.068, q.y);
      float below = smoothstep(-0.045, -0.06, q.y + 0.4 * max(ax - 0.035, 0.0));            // under the nose, rising toward the ears
      float stub = below * smoothstep(-0.2, -0.15, q.y) * smoothstep(0.075, 0.06, ax) * smoothstep(0.07, 0.03, q.z) * (1.0 - lips) * huStub;
      float roots = mix(1.0, 0.55 + 0.9 * huN(p * 1400.0), huKeep(1400.0));
      sk = mix(sk, sk * mix(vec3(0.62, 0.62, 0.68), huHair * 2.2 + 0.25, 0.25) * roots, stub * 0.8);
      diffuseColor.rgb = mix(c, sk, huSkin);
      // matte: oil only on the nose and forehead, the rest the dull sheen of skin, never lacquer
      float oily = nose + face * smoothstep(0.035, 0.06, q.y) * 0.5;
      float rs = mix(0.62, 0.5, oily) + 0.14 * (n2 - 0.5) + stub * 0.12;
      roughnessFactor = mix(roughnessFactor, max(roughnessFactor, rs), huSkin);
      roughnessFactor = mix(roughnessFactor, 0.85, dark * max(browZ, lashZ));
      roughnessFactor = mix(roughnessFactor, 0.4, white);
      metalnessFactor *= 1.0 - huSkin;
      // pores (≈1 mm), fine wrinkles across the forehead and at the eyes, coarser skin on the hands
      float pores = (huN(p * 900.0) - 0.5) * 0.00011 * huKeep(900.0);
      float fine = (huN(p * vec3(60.0, 420.0, 60.0)) - 0.5) * 0.00018 * huKeep(420.0);
      float lumps = (n2 - 0.5) * 0.00035 * huKeep(140.0);
      hgt += huSkin * (pores + fine + lumps + stub * (huN(p * 600.0) - 0.5) * 0.00012 * huKeep(600.0));
    }
    // ── cloth ──
    {
      float n1 = huN(p * 7.0), n2 = huN(p * 31.0 + 5.0);
      vec3 cl = c;
      // uneven fading and wear: sun-bleached shoulders, washed-out patches, darker where it's been handled
      float lum = dot(cl, vec3(0.3, 0.59, 0.11));
      cl = mix(cl, vec3(lum), huFade * (0.25 + 0.35 * n1));
      cl *= 1.0 + 0.14 * (n1 - 0.5) + 0.07 * (n2 - 0.5);
      cl *= huCloth;
      cl *= mix(1.0, 1.08, smoothstep(1.2, 1.5, vRest.y) * huFade);
      // dust and mud from the yard, caked from the boots up the trouser legs, patchy
      float dust = smoothstep(0.62, 0.0, vRest.y + 0.18 * (n1 - 0.5)) * huDirt * smoothstep(0.25, 0.7, huN(p * 12.0 + 11.0) + 0.25);
      cl = mix(cl, vec3(0.2, 0.17, 0.13) * (0.8 + 0.4 * n2), dust * 0.75);
      diffuseColor.rgb = mix(diffuseColor.rgb, cl, huClo);
      // never shinier than wool and cotton (leather, rubber and the helmet's paint keep a little more)
      float glossy = 1.0 - smoothstep(0.35, 0.6, roughnessFactor);           // what the atlas already made glossy: leather, rubber
      float rc = mix(0.88 + 0.1 * n2, max(roughnessFactor, 0.5), glossy);
      roughnessFactor = mix(roughnessFactor, max(roughnessFactor, rc), huClo);
      roughnessFactor = mix(roughnessFactor, 1.0, dust * huClo);
      // the weave: a twill grain (≈1.5 mm) and slubs in the yarn, plus the soft rumple of worn cloth
      float tw = sin((vRest.x + vRest.z + vRest.y * 1.7) * 4200.0) * 0.5 + 0.5;
      float weave = (tw - 0.5) * 0.00006 * huKeep(700.0);
      float slub = (huN(p * vec3(500.0, 80.0, 500.0)) - 0.5) * 0.00008 * huKeep(500.0);
      float rumple = (huN(p * 22.0 + 2.0) - 0.5) * 0.0012 * huKeep(22.0);
      hgt += huClo * ((weave + slub) * (1.0 - glossy) + rumple * (1.0 - glossy * 0.7));
    }
    // the eyeball: a veined, shaded white, the iris with its dark ring and fibres, the pupil; wet
    if (ball) {
      vec2 g = vec2(ax - 0.0273, q.y - 0.0003); float ro = length(g), an = atan(g.y, g.x), aa = fwidth(ro) + 0.00015, pick = fract(huSeed * 7.31);
      vec3 ir = pick < 0.40 ? vec3(0.105, 0.052, 0.024) : pick < 0.65 ? vec3(0.110, 0.092, 0.045) : pick < 0.85 ? vec3(0.090, 0.135, 0.175) : vec3(0.125, 0.140, 0.140);
      float fib = huN(vec3(cos(an) * 14.0, sin(an) * 14.0, ro * 500.0 + huSeed));
      ir *= 0.65 + 0.7 * fib; ir = mix(ir * 1.35, ir, smoothstep(0.0024, 0.0042, ro)); ir *= mix(1.0, 0.28, smoothstep(0.0046, 0.0060, ro));
      vec3 wh = vec3(0.50, 0.44, 0.40) * mix(vec3(1.0), vec3(0.80, 0.52, 0.46), smoothstep(0.007, 0.0135, ro) * (0.55 + 0.45 * huN(p * vec3(500.0, 1500.0, 500.0))));
      vec3 ey = mix(ir, wh, smoothstep(0.0060 - aa, 0.0060 + aa, ro)); ey = mix(vec3(0.004), ey, smoothstep(0.0023 - aa, 0.0023 + aa, ro));
      diffuseColor.rgb = ey * mix(1.0, 0.35, smoothstep(-0.001, 0.0075, q.y)) * mix(1.0, 0.7, smoothstep(-0.0035, -0.0075, q.y));      // the shadow of the lids
      roughnessFactor = 0.12; metalnessFactor = 0.0; hgt = 0.0;
    }
    normal = huBump(normal, hgt, faceDirection);     // (outside any branch: the derivatives need the whole pixel quad)
    normal = normalize(mix(nonPerturbedNormal, normal, smoothstep(0.45, 0.72, dot(normal, nonPerturbedNormal))));     // seen edge-on the baked normals turn right over: white slivers under the chin
  }
`;

// after the lights: scattering in the skin, sheen of the cloth instead of a mirror, dull reflections on wool
const LIGHT = /* glsl */`
  {
    float hNV = saturate(dot(normal, normalize(vViewPosition)));
    float rim = pow(1.0 - hNV, 3.0);
    reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.12, 0.97, 0.9), huSkin);
    reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, reflectedLight.directDiffuse * vec3(1.06, 0.98, 0.95), huSkin);
    reflectedLight.indirectDiffuse *= 1.0 + huClo * 0.45 * rim;
    reflectedLight.directDiffuse *= 1.0 + huClo * 0.25 * rim;
    reflectedLight.indirectSpecular *= mix(1.0, 0.35, huClo) * mix(1.0, 0.7, huSkin);
    reflectedLight.directSpecular *= mix(1.0, 0.6, huClo);
  }
`;

/** Every material with the layer (the admin's sliders and debugging reach them through window.__huMats). */
export const HU_MATS = new Set();
if (typeof window !== 'undefined') window.__huMats = HU_MATS;

export function rnd(seed) {          // mulberry32, warmed up (names differing in one letter must not start alike)
  let s = (seed >>> 0) || 1;
  const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < 4; i++) r();
  return r;
}
export function hashName(name = '') { let h = 2166136261; for (const ch of String(name)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; }

/** A man's own look, fixed by his name: skin tone, flush, stubble, dust, fading, a slight shift in the cloth's dye.
 *  kind: 'officer' (shaved this morning or not, red from the cold) | 'inmate' (two days unshaven, sallow, filthy). */
export function personFor(name, kind = 'officer') {
  const r = rnd(hashName(name + kind));
  // pale, ruddy, sallow, weathered, olive… (multipliers on the baked skin); the last, darker one only among the inmates
  const tones = [[1.06, 1.02, 1.01], [1.02, 0.97, 0.95], [1.04, 0.96, 0.92], [0.99, 0.96, 0.9], [0.95, 0.91, 0.85], [1.08, 1.05, 1.05], [1.0, 0.98, 0.96], [0.84, 0.77, 0.7]];
  const inm = kind === 'inmate';
  const t = tones[Math.floor(r() * (inm ? tones.length : tones.length - 1))];
  const k = 0.94 + r() * 0.1;
  return {
    nape: inm ? 0 : 1,
    tone: t.map((x) => x * k),
    red: inm ? r() * 0.5 : 0.2 + r() * 0.7,
    stubble: inm ? 0.3 + r() * 0.5 : 0.25 + r() * 0.6,
    dirt: inm ? 0.45 + r() * 0.5 : 0.2 + r() * 0.45,
    fade: inm ? 0.3 + r() * 0.6 : 0.1 + r() * 0.45,
    cloth: [0.95 + r() * 0.1, 0.95 + r() * 0.1, 0.95 + r() * 0.1],
    seed: r() * 50,
    hair: HAIRS[Math.floor(r() * HAIRS.length)],      // linear: brows, moustache, stubble
    mustache: r() < 0.55,                              // (1990: about every other one)
  };
}

// hair colours (linear RGB): black-brown, dark brown, mid brown, light brown, dark blond, ash, greying, ginger-brown
const HAIRS = [[0.018, 0.013, 0.01], [0.03, 0.02, 0.014], [0.035, 0.022, 0.015], [0.05, 0.032, 0.02], [0.06, 0.038, 0.024],
  [0.085, 0.056, 0.036], [0.12, 0.08, 0.05], [0.07, 0.062, 0.055], [0.12, 0.115, 0.11], [0.09, 0.04, 0.02]];
const huUniforms = (p, head) => ({
  huTone: { value: new THREE.Vector3(...p.tone) }, huNape: { value: p.nape ?? 0 }, huRed: { value: p.red }, huStub: { value: p.stubble },
  huDirt: { value: p.dirt }, huFade: { value: p.fade }, huSeed: { value: p.seed }, huCloth: { value: new THREE.Vector3(...p.cloth) },
  huEye: { value: head ? head.clone() : new THREE.Vector3(0, 1.69, -0.036) }, huHair: { value: new THREE.Vector3(...p.hair) }, huSkinK: { value: p.skinK ?? 1 }, huClothK: { value: p.clothK ?? 1 },
});

/** Middle between the eyeballs in the bind pose, from the eye mesh's bounds (the face features are placed around it). */
export function eyeRest(mesh) {
  if (!mesh?.geometry) return null;
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
}
// the officer's eyes: where blender/mpfb_body.py puts them (0, 1.69, −0.036 in its Z-up frame)
export const OFFICER_EYES = new THREE.Vector3(0, 1.69, -0.036);
/** Head joint in the bind pose of a skinned mesh. */
export function headRest(mesh) {
  const sk = mesh?.skeleton; if (!sk) return null;
  const i = sk.bones.findIndex((b) => /Head$/.test(b.name) && !/Top|End/.test(b.name));
  if (i < 0) return null;
  // bone space = boneInverse · bindMatrix · p  →  the joint in the geometry's own space
  const m = new THREE.Matrix4().copy(mesh.bindMatrix).invert().multiply(new THREE.Matrix4().copy(sk.boneInverses[i]).invert());
  return new THREE.Vector3().setFromMatrixPosition(m);
}

/** Put the layer on an atlas material (in place). Chains whatever onBeforeCompile the material already has (zone tint,
 *  the squad's dye). Call again after every material.clone(): three doesn't copy onBeforeCompile. */
const OFF = typeof location !== 'undefined' && /[?&]nohu\b/.test(location.search);     // ?nohu: without the layer (A/B)
export function humanize(mat, person, head = null) {
  if (OFF) return mat;
  if (!mat || mat.userData.huOn === mat.uuid) { if (mat?.userData.hu) setPerson(mat, person); return mat; }
  const prev = Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile') ? mat.onBeforeCompile : null;
  const prevKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey.call(mat) : (prev ? prev.toString() : '');
  const u = huUniforms(person, head);
  mat.userData.huOn = mat.uuid;
  Object.defineProperty(mat.userData, 'hu', { value: u, enumerable: false, configurable: true, writable: true });   // (not into JSON clones)
  mat.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vHat; attribute float aHat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vHat = aHat;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + COMMON)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + LIGHT);
  };
  mat.customProgramCacheKey = () => prevKey + '|hu18';
  HU_MATS.add(mat);
  mat.needsUpdate = true;
  return mat;
}
export function setPerson(mat, p) {
  const u = mat?.userData?.hu; if (!u || !p) return;
  u.huTone.value.set(...p.tone); u.huNape.value = p.nape ?? 0; u.huRed.value = p.red; u.huStub.value = p.stubble; u.huDirt.value = p.dirt;
  u.huFade.value = p.fade; u.huSeed.value = p.seed; u.huCloth.value.set(...p.cloth); u.huHair.value.set(...p.hair);
}

/* ───────── hair and beard cards ───────── */
const HAIR_FRAG = /* glsl */`
  {
    // strands of their own brightness along the card (u across, v along), grey strands with age
    float s1 = huN(vec3(huUv.x * 520.0, huUv.y * 9.0, huSeed));
    float s2 = huN(vec3(huUv.x * 1600.0, huUv.y * 30.0, huSeed + 3.0));
    // real black hair is not black: its albedo stays above ~#2a221c (a darker card reads as a flat cutout, a helmet)
    float L = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb *= clamp(0.03 / max(L, 1e-4), 1.0, 5.0);
    float k = mix(1.0, 0.55 + 0.62 * s1 + 0.25 * (s2 - 0.5), huKeepUv(huUv, 520.0));
    diffuseColor.rgb *= k;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.05, 1.0, 0.95), huGrey * smoothstep(0.35, 0.75, s1));
    // coverage: hashed (stochastic) instead of a hard cut, so an edge thins out hair by hair. Beard shells: the strands
    // texture covers almost all of the card, so thin it into separate hairs — denser near the skin, sparse outward
    if (huShell >= 0.0) {
      float hairs = huN(vec3(vRest.x * 2600.0, vRest.y * 380.0, vRest.z * 2600.0) + huSeed);
      float keep = mix(0.9, 0.35, huShell);
      diffuseColor.a = smoothstep(0.1, 0.5, diffuseColor.a) * keep * mix(0.75, smoothstep(0.35, 0.55, hairs) * 1.4, huKeep(2600.0));
      diffuseColor.rgb *= mix(0.8, 1.05, huShell);
    } else {
      diffuseColor.a = smoothstep(huCut - 0.25, huCut + 0.2, diffuseColor.a);
    }
  }
`;
const HAIR_COMMON = /* glsl */`
  varying vec3 vRest;
  uniform float huSeed, huGrey, huShell, huCut;
  float huH(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float huN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(huH(i), huH(i + vec3(1,0,0)), f.x), mix(huH(i + vec3(0,1,0)), huH(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(huH(i + vec3(0,0,1)), huH(i + vec3(1,0,1)), f.x), mix(huH(i + vec3(0,1,1)), huH(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float huKeepUv(vec2 uv, float f) { float px = length(fwidth(uv)); return 1.0 - smoothstep(0.25, 0.7, px * f); }
  float huKeep(float f) { float px = length(fwidth(vRest)); return 1.0 - smoothstep(0.22, 0.6, px * f); }
`;
/** Strand cards (hair, beard shells, brows): matte, strand by strand, hashed coverage (an edge thins out hair by hair).
 *  grey: 0..1 grey strands mixed in; shell: 0 (on the skin) … 1 (outermost) for a beard shell, null for a card. */
export function humanizeHair(mat, { seed = 0, grey = 0, shell = null } = {}) {
  if (OFF) return mat;
  if (!mat || mat.userData.huHair === mat.uuid) return mat;
  mat.userData.huHair = mat.uuid;
  const u = { huSeed: { value: seed }, huGrey: { value: grey }, huShell: { value: shell ?? -1 }, huCut: { value: mat.alphaTest || 0.45 } };
  Object.defineProperty(mat.userData, 'huH', { value: u, enumerable: false, configurable: true, writable: true });
  mat.roughness = Math.max(mat.roughness, 0.86); mat.metalness = 0; mat.envMapIntensity = Math.min(mat.envMapIntensity ?? 1, 0.18);
  mat.alphaTest = 0; mat.alphaHash = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HAIR_COMMON)
      .replace('#include <color_fragment>', '#include <color_fragment>\n#ifdef USE_MAP\n vec2 huUv = vMapUv;\n#else\n vec2 huUv = vRest.xy * 4.0;\n#endif\n' + HAIR_FRAG)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectSpecular *= 0.35; reflectedLight.directSpecular *= 0.55;');
  };
  mat.customProgramCacheKey = () => 'hu-hair2' + (mat.vertexColors ? 'v' : '');
  HU_MATS.add(mat);
  mat.needsUpdate = true;
  return mat;
}

/* ───────── faces (morph targets, blender/officer_faces.py and crowd_faces.py) ───────── */
export const facesReady = fetch('models/officer_faces.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
export const b64 = (s, Ty) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Ty(u.buffer); };
// which features go together badly (a face can't be fuller and gaunt at once)
const FACE_CLASH = [['fuller', 'gaunt'], ['older', 'younger'], ['bignose', 'snub'], ['long', 'round'], ['square', 'round']];
export function faceMix(name, targets) {
  if (!targets) return null;
  const r = rnd(hashName(name + '/face'));
  const w = new Array(targets.length).fill(0), on = new Set();
  const n = 2 + Math.floor(r() * 3);
  for (let k = 0; k < 20 && on.size < n; k++) {
    const t = targets[Math.floor(r() * targets.length)];
    if (on.has(t) || FACE_CLASH.some(([a, b]) => (t === a && on.has(b)) || (t === b && on.has(a)))) continue;
    on.add(t); w[targets.indexOf(t)] = 0.35 + r() * 0.65;
  }
  return w;
}

