// Leopoldovská vzbura — the busts' look, done in three.js at load time instead of baked in Blender:
//  · skin: the photo texture's blotches (patches of shadow, stubble, a pale cheek) evened out per vertex, the fine
//    detail (pores, stubble dots) kept; a soft wrap-lit diffuse so the face does not read as painted plaster
//  · hair: alpha-to-coverage instead of the dithered alpha hash (the hairline fell apart into dots)
//  · Mečiar: the hair as one shell, the hairline and a likeness warp (the suit: src/bust_suit.js)
import * as THREE from 'three';

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** The texture's pixels (downsampled), for sampling at the vertices. */
function pixels(img, N = 1024) {
  const c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, N, N);
  return x.getImageData(0, 0, N, N).data;
}

/** Even out the skin: per-vertex factor f = (tone smoothed over ~2 cm) / (tone here), off at eyes, lips, hair. */
export function evenSkin(skin, lm, { radius = 0.02, strength = 0.85, rebuild = 0.85, hair = null, cavity = false, gloss = 0.72 } = {}) {
  const m = skin.material, img = m.map?.image; if (!img) return;
  const g = skin.geometry, P = g.attributes.position, UV = g.attributes.uv, n = P.count, N = 1024, px = pixels(img, N);
  // the welded vertex of each (UV seams split the mesh; without this the factor jumps at every seam)
  const key = new Map(), wid = new Int32Array(n); let nw = 0;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    let w = key.get(k); if (w === undefined) { w = nw++; key.set(k, w); } wid[i] = w;
  }
  // the colour at each welded vertex (linear), a 3×3 texel average
  const C = new Float32Array(nw * 3), cnt = new Float32Array(nw), pos = new Float32Array(nw * 3);
  for (let i = 0; i < n; i++) {
    const u = UV.getX(i), v = UV.getY(i), x0 = Math.floor(u * N), y0 = Math.floor(v * N), w = wid[i];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = Math.min(N - 1, Math.max(0, x0 + dx)), y = Math.min(N - 1, Math.max(0, y0 + dy)), o = (y * N + x) * 4;
      C[w * 3] += lin(px[o] / 255); C[w * 3 + 1] += lin(px[o + 1] / 255); C[w * 3 + 2] += lin(px[o + 2] / 255); cnt[w]++;
    }
    pos[w * 3] = P.getX(i); pos[w * 3 + 1] = P.getY(i); pos[w * 3 + 2] = P.getZ(i);
  }
  const L = new Float32Array(nw);
  for (let w = 0; w < nw; w++) { for (let c = 0; c < 3; c++) C[w * 3 + c] /= cnt[w]; L[w] = 0.2126 * C[w * 3] + 0.7152 * C[w * 3 + 1] + 0.0722 * C[w * 3 + 2]; }
  // the face's skin tone: the median over the front of the face
  const fy = lm.nose_tip[1], face = []; for (let w = 0; w < nw; w++) if (Math.abs(pos[w * 3 + 1] - fy) < 0.05 && pos[w * 3 + 2] > lm.nose_tip[2] - 0.06) face.push(L[w]);
  face.sort((a, b) => a - b); const Lmed = face[face.length >> 1] || 0.3;
  // skin-like (not hair, brows, nostrils, the dark mouth corners): only these feed the smoothing
  const ws = new Float32Array(nw); for (let w = 0; w < nw; w++) ws[w] = sm(0.4, 0.62, L[w] / Lmed);
  // the welded edge graph (CSR)
  const I = g.index.array, deg = new Int32Array(nw + 1), E = [];
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const a = wid[I[t + k]], b = wid[I[t + (k + 1) % 3]]; if (a !== b) { E.push(a, b); deg[a + 1]++; deg[b + 1]++; } }
  for (let w = 0; w < nw; w++) deg[w + 1] += deg[w];
  const adj = new Int32Array(deg[nw]), fill = deg.slice(0, nw); let el = 0;
  for (let e = 0; e < E.length; e += 2) {
    const a = E[e], b = E[e + 1]; adj[fill[a]++] = b; adj[fill[b]++] = a;
    el += Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
  }
  el /= E.length / 2;
  const iters = Math.min(600, Math.round((radius / el) ** 2));
  // the local tone (~5 mm): the albedo is rebuilt from it × the texture's fine detail, so seams of the photo
  // projection and soft patches below the 2 cm tone go too
  let B = new Float32Array(nw * 4), B2 = new Float32Array(nw * 4);
  for (let w = 0; w < nw; w++) { const s = ws[w] + 1e-3; B[w * 4] = C[w * 3] * s; B[w * 4 + 1] = C[w * 3 + 1] * s; B[w * 4 + 2] = C[w * 3 + 2] * s; B[w * 4 + 3] = s; }
  for (let it = 0, nb = Math.max(2, Math.round((0.006 / el) ** 2)); it < nb; it++) {
    for (let w = 0; w < nw; w++) {
      let r = B[w * 4], gg = B[w * 4 + 1], b = B[w * 4 + 2], s = B[w * 4 + 3]; const d0 = deg[w], d1 = deg[w + 1];
      for (let j = d0; j < d1; j++) { const o = adj[j] * 4; r += B[o]; gg += B[o + 1]; b += B[o + 2]; s += B[o + 3]; }
      const k = 1 / (1 + d1 - d0); B2[w * 4] = r * k; B2[w * 4 + 1] = gg * k; B2[w * 4 + 2] = b * k; B2[w * 4 + 3] = s * k;
    }
    [B, B2] = [B2, B];
  }
  // diffuse the weighted colour (premultiplied by the skin weight)
  let T = new Float32Array(nw * 4), T2 = new Float32Array(nw * 4);
  for (let w = 0; w < nw; w++) { const s = ws[w]; T[w * 4] = C[w * 3] * s; T[w * 4 + 1] = C[w * 3 + 1] * s; T[w * 4 + 2] = C[w * 3 + 2] * s; T[w * 4 + 3] = s; }
  for (let it = 0; it < iters; it++) {
    for (let w = 0; w < nw; w++) {
      let r = T[w * 4], gg = T[w * 4 + 1], b = T[w * 4 + 2], s = T[w * 4 + 3]; const d0 = deg[w], d1 = deg[w + 1];
      for (let j = d0; j < d1; j++) { const o = adj[j] * 4; r += T[o]; gg += T[o + 1]; b += T[o + 2]; s += T[o + 3]; }
      const k = 1 / (1 + d1 - d0); T2[w * 4] = r * k; T2[w * 4 + 1] = gg * k; T2[w * 4 + 2] = b * k; T2[w * 4 + 3] = s * k;
    }
    [T, T2] = [T2, T];
  }
  // where the factor applies: skin, away from the eyes, the lips' line and the brows
  const lips = lm.lip_line || [lm.stomion], d2 = (w, p) => Math.hypot(pos[w * 3] - p[0], pos[w * 3 + 1] - p[1], pos[w * 3 + 2] - p[2]);
  const F = new Float32Array(n * 4);
  const Fw = new Float32Array(nw * 4);
  for (let w = 0; w < nw; w++) {
    let k = ws[w] * strength;
    k *= sm(0.017, 0.028, Math.min(d2(w, lm.eye_center_l), d2(w, lm.eye_center_r)));
    let dl = 9; for (const p of lips) dl = Math.min(dl, d2(w, p)); k *= sm(0.004, 0.012, dl);
    const s = T[w * 4 + 3]; Fw[w * 4 + 3] = strength > 0 ? k / strength : 0;
    for (let c = 0; c < 3; c++) {
      const t = s > 1e-3 ? T[w * 4 + c] / s : C[w * 3 + c];
      const f = Math.min(1.45, Math.max(0.72, t / Math.max(C[w * 3 + c], 1e-4)));
      Fw[w * 4 + c] = 1 + (f - 1) * k;
    }
  }
  // cavities (the ear's folds, the nose's and the eyes' creases): the welded surface smoothed over a few mm, how
  // far a vertex lies under it along its normal → darker (the baked texture has almost no occlusion of its own)
  const AO = new Float32Array(nw).fill(1), EAR = new Float32Array(nw);
  if (cavity) {
    // the mean of every vertex within R (a spatial hash; the mesh's density varies too much for graph smoothing)
    const R = 0.006, H = new Map(), cell = (v) => Math.floor(v / R), S = new Float32Array(nw * 3);
    for (let w = 0; w < nw; w++) { const k = cell(pos[w * 3]) + ',' + cell(pos[w * 3 + 1]) + ',' + cell(pos[w * 3 + 2]); let a = H.get(k); if (!a) H.set(k, a = []); a.push(w); }
    for (let w = 0; w < nw; w++) {
      const x = pos[w * 3], y = pos[w * 3 + 1], z = pos[w * 3 + 2], cx = cell(x), cy = cell(y), cz = cell(z); let sx = 0, sy = 0, sz = 0, c = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        const a = H.get((cx + i) + ',' + (cy + j) + ',' + (cz + k)); if (!a) continue;
        for (const q of a) { const dx = pos[q * 3] - x, dy = pos[q * 3 + 1] - y, dz = pos[q * 3 + 2] - z; if (dx * dx + dy * dy + dz * dz < R * R) { sx += dx; sy += dy; sz += dz; c++; } }
      }
      S[w * 3] = x + sx / c; S[w * 3 + 1] = y + sy / c; S[w * 3 + 2] = z + sz / c;
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    const NN = g.attributes.normal, nrm = new Float32Array(nw * 3);
    for (let i = 0; i < n; i++) { const w = wid[i]; nrm[w * 3] += NN.getX(i); nrm[w * 3 + 1] += NN.getY(i); nrm[w * 3 + 2] += NN.getZ(i); }
    for (let w = 0; w < nw; w++) {
      const l = Math.hypot(nrm[w * 3], nrm[w * 3 + 1], nrm[w * 3 + 2]) || 1;
      const c = ((S[w * 3] - pos[w * 3]) * nrm[w * 3] + (S[w * 3 + 1] - pos[w * 3 + 1]) * nrm[w * 3 + 1] + (S[w * 3 + 2] - pos[w * 3 + 2]) * nrm[w * 3 + 2]) / l;
      let ear = 0;
      for (const tg of [lm.tragus_l, lm.tragus_r]) if (tg && Math.sign(pos[w * 3]) === Math.sign(tg[0]))
        ear = Math.max(ear, sm(1.25, 0.95, Math.hypot((pos[w * 3 + 1] - tg[1] - 0.009) / 0.031, (pos[w * 3 + 2] - tg[2] + 0.014) / 0.019)) * sm(Math.abs(tg[0]) - 0.022, Math.abs(tg[0]) - 0.01, Math.abs(pos[w * 3])));
      EAR[w] = ear;
      AO[w] = 1 - (0.18 + 0.57 * ear) * sm(0.0003, 0.0022, c);   // the face's creases only a touch (more went muddy round the nose)
    }
  }
  // a hairline of our own (hair: { mask(x, y, z) → 0…1, root }): under it the scalp is the hair's root colour; the
  // texture's painted hair outside it (old sideburns, a lower hairline) becomes skin, in the surrounding skin tone
  const HI = new Float32Array(n * 2), TN = new Float32Array(n * 3);
  {
    let fr = [0, 0, 0], fc = 0;
    for (let w = 0; w < nw; w++) if (ws[w] > 0.9 && Math.abs(pos[w * 3 + 1] - fy) < 0.03 && pos[w * 3 + 2] > lm.nose_tip[2] - 0.05) { for (let c = 0; c < 3; c++) fr[c] += C[w * 3 + c]; fc++; }
    fr = fr.map((v) => v / Math.max(1, fc));
    for (let i = 0; i < n; i++) {
      const w = wid[i], x = pos[w * 3], y = pos[w * 3 + 1], z = pos[w * 3 + 2];
      const dE = Math.min(Math.hypot(x - lm.eye_center_l[0], y - lm.eye_center_l[1], z - lm.eye_center_l[2]), Math.hypot(x - lm.eye_center_r[0], y - lm.eye_center_r[1], z - lm.eye_center_r[2]));
      let dL = 9; for (const p of lips) dL = Math.min(dL, Math.hypot(x - p[0], y - p[1], z - p[2]));
      const sn = lm.subnasale, dN = Math.hypot(x - sn[0], y - sn[1], z - sn[2]);
      const brow = Math.abs(y - lm.brow_mid_l[1]) < 0.016 && Math.abs(x) < (hair?.band ? 0.06 : 0.072) && z > -0.03;
      const inner = dE < 0.03 || brow || dL < 0.012 || dN < (hair?.band ? 0.016 : 0.022);   // (carved nostrils: the photo's painted ones, moved out by the warp, get covered)            // eyes, brows, lips, nostrils: never
      HI[i * 2] = hair ? hair.mask(x, y, z) : 0;
      // painted dark outside the hair: only where a new hairline is drawn, or below the mouth (chin marks)
      const sT = T[w * 4 + 3], LT = sT > 1e-3 ? (0.2126 * T[w * 4] + 0.7152 * T[w * 4 + 1] + 0.0722 * T[w * 4 + 2]) / sT : L[w];
      const chin = sm(-0.006, -0.02, y - lm.stomion[1]) * sm(0.05, 0.035, Math.abs(x)) * sm(0.92, 0.7, L[w] / Math.max(LT, 1e-4));
      // a band under the new hairline at the temples: the scan's hair roots and its edge's baked shading still show
      const band = hair?.band ? hair.mask(x, y, z, -0.05, -0.012) * sm(0.04, 0.056, Math.abs(x)) : 0;
      // where the nose's wings meet the cheek: the photo's nostril paint, pushed out there by the wider wings
      const alar = hair?.band ? sm(1, 0.6, Math.hypot((Math.abs(x) - 0.027) / 0.009, (y - sn[1] - 0.006) / 0.011, (z - sn[2] + 0.012) / 0.012)) : 0;
      HI[i * 2 + 1] = Math.max(inner ? 0 : Math.max((1 - ws[w]) * (hair ? 1 : 0), chin, band), alar);
      const s = T[w * 4 + 3], a = sm(0.01, 0.08, s);
      for (let c = 0; c < 3; c++) TN[i * 3 + c] = (s > 1e-4 ? T[w * 4 + c] / s : fr[c]) * a + fr[c] * (1 - a);
    }
  }
  g.setAttribute('hairInfo', new THREE.BufferAttribute(HI, 2)); g.setAttribute('skinTone', new THREE.BufferAttribute(TN, 3));
  const root = hair?.root || [0.01, 0.008, 0.007];
  const hairOn = hair ? 1 : 0;
  const Bv = new Float32Array(n * 3);
  const EA = new Float32Array(n * 2); for (let i = 0; i < n; i++) { EA[i * 2] = EAR[wid[i]]; EA[i * 2 + 1] = AO[wid[i]]; }
  g.setAttribute('earMask', new THREE.BufferAttribute(EA, 2));
  for (let i = 0; i < n; i++) { F.set(Fw.subarray(wid[i] * 4, wid[i] * 4 + 4), i * 4); const w = wid[i], s = B[w * 4 + 3]; for (let c = 0; c < 3; c++) Bv[i * 3 + c] = B[w * 4 + c] / s; }
  g.setAttribute('skinBase', new THREE.BufferAttribute(Bv, 3));
  // surfaces facing down (under the nose, the chin, the jaw): the photo was projected from the front, so there its
  // pixels are smeared into streaks: the smooth per-vertex colour instead, no texture detail
  { if (!g.attributes.normal) g.computeVertexNormals(); const NN = g.attributes.normal, GZ = new Float32Array(n);
    for (let i = 0; i < n; i++) GZ[i] = sm(-0.25, -0.65, NN.getY(i)) * (1 - HI[i * 2]);
    g.setAttribute('graze', new THREE.BufferAttribute(GZ, 1)); }
  g.setAttribute('skinFix', new THREE.BufferAttribute(F, 4));
  chainShader(m, 'even' + gloss.toFixed(3) + rebuild.toFixed(2) + root.map((v) => v.toFixed(4)).join(), (sh) => {   // (the root colour is written into the program: without it in the key every bust got the first one's scalp)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 skinFix; attribute vec3 skinBase; attribute vec2 hairInfo; attribute vec3 skinTone; attribute float graze; attribute vec2 earMask; varying vec4 vSkinFix; varying vec3 vSkinBase; varying vec2 vHairInfo; varying vec3 vSkinTone; varying float vGraze; varying vec2 vEar;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkinFix = skinFix; vSkinBase = skinBase; vHairInfo = hairInfo; vSkinTone = skinTone; vGraze = graze; vEar = earMask;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n#define REBUILD ' + rebuild.toFixed(2) + '\nvarying vec4 vSkinFix; varying vec3 vSkinBase; varying vec2 vHairInfo; varying vec3 vSkinTone; varying float vGraze; varying vec2 vEar;')
      // where the scan had hair, its normal map has the hair's lumps: flat skin there (the new hairline shows some of it)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize( mix( normal, nonPerturbedNormal, vHairInfo.y ) );')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = max( mix( roughnessFactor, max( roughnessFactor, 0.7 ), max( vEar.x, smoothstep( 0.0, 0.12, 1.0 - vEar.y ) ) ), ' + gloss.toFixed(3) + ' );')   // (and never glossier than `gloss`, a bust's own look.even.gloss or 0.72: the scan map had glossy lines down the nose sides, white streaks from below)   // (creases too: the one along the nose caught a light as a white line)
      .replace('#include <map_fragment>', `#include <map_fragment>
        // specks finer than a vertex (dark pores, moles, stubble dots from the photo): no darker than 84 % of the blurred skin
        vec3 blr = diffuse * texture( map, vMapUv, 3.0 ).rgb;
        vec3 det = pow( clamp( texture( map, vMapUv ).rgb / max( texture( map, vMapUv, 3.0 ).rgb, vec3( 1e-3 ) ), 0.78, 1.28 ), vec3( 0.85 ) );
        det = mix( det, vec3( 1.0 ), vGraze );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * vSkinBase * det, max( vSkinFix.w * REBUILD, vGraze ) );
        blr = mix( blr, diffuse * vSkinBase, vSkinFix.w * REBUILD );
        diffuseColor.rgb = mix( diffuseColor.rgb, clamp( diffuseColor.rgb, blr * 0.84, blr * 1.12 ), vSkinFix.w );
        diffuseColor.rgb *= vSkinFix.rgb;
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * vSkinTone * mix( vec3( 1.0 ), det, 0.5 ), vHairInfo.y * ( 1.0 - vHairInfo.x ) );
        // the ear: the photo's baked highlight in its bowl out (its tone over 2 cm), thin, a little redder; then the cavities
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * vSkinTone * mix( vec3( 1.0 ), det, 0.5 ) * vec3( 1.04, 0.94, 0.9 ), vEar.x * 0.9 );
        diffuseColor.rgb *= vEar.y;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( ${root.map((v) => v.toFixed(4)).join(', ')} ), vHairInfo.x );`);
  });
  return { iters, edge: el, Lmed };
}

/** Wrap lighting with a warm terminator: light bleeds a little past the shadow edge, reddened (cheap subsurface). */
export function softSkin(m, w = [0.34, 0.2, 0.15]) {
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
    'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
    `{ float d = dot( geometryNormal, directLight.direction ); vec3 w = vec3( ${w.map((v) => v.toFixed(3)).join(', ')} );
       vec3 wrap = clamp( ( vec3( d ) + w ) / ( 1.0 + w ), 0.0, 1.0 );
       reflectedLight.directDiffuse += wrap * directLight.color * BRDF_Lambert( material.diffuseColor ); }`);
  chainShader(m, 'soft' + w.join(), (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', chunk)
    // skin is no mirror at grazing angles: the Fresnel reflection of the room lit a side of the nose seen edge-on (from
    // below) as a white streak
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { float gz = smoothstep( 0.05, 0.5, abs( dot( normal, geometryViewDir ) ) );
        reflectedLight.indirectSpecular *= mix( 0.08, 1.0, gz ); reflectedLight.directSpecular *= mix( 0.25, 1.0, gz ); }`); });
}

/** Several onBeforeCompile patches on one material, each with its own part of the program cache key. */
function chainShader(m, tag, fn) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey?.bind(m);
  m.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); fn(sh); };
  m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '+' + tag;
  m.needsUpdate = true;
}

/** Hair cards: alpha to coverage (MSAA) — soft strands without the dithered alpha hash. */
export function smoothHair(o) {
  const m = o.material; m.alphaHash = false; m.transparent = false; m.alphaToCoverage = true; m.alphaTest = 0.0; m.depthWrite = true;
  m.side = THREE.DoubleSide; m.needsUpdate = true;
}

// ───────────── hair (short, combed back) ─────────────
/**
 * A hairline from a table of [azimuth°, height]: azimuth round the head's vertical axis (0 = forehead, 90 = over the
 * ear, 180 = nape), height in m. → mask(x, y, z): 1 above the line (fading over a few mm), 0 below and on the ears.
 */
export function hairline({ table, zH = -0.06, soft = [-0.002, 0.006], ears = [], earC = [0.009, -0.014], earR = [0.031, 0.018], earF = 0.28, pravy = 0, kolmo = 0 }) {
  const T = [...table].sort((a, b) => a[0] - b[0]);
  const h = (deg) => {
    for (let k = 1; k < T.length; k++) if (deg <= T[k][0]) { const u = (deg - T[k - 1][0]) / (T[k][0] - T[k - 1][0]), q = u * u * (3 - 2 * u); return T[k - 1][1] + (T[k][1] - T[k - 1][1]) * q; }
    return T[T.length - 1][1];
  };
  const f = (x, y, z, lo = soft[0], hi = soft[1], e0 = 0) => {   // e0: the ear's cut as a hard ellipse of that size instead
    const deg = Math.abs(Math.atan2(x, z - zH)) * 180 / Math.PI;
    let dy = y - h(deg) - (pravy && x < 0 ? pravy * sm(18, 36, deg) * sm(74, 60, deg) : 0);
    if (kolmo) dy /= Math.hypot(1, kolmo * (h(deg + 3) - h(Math.max(0, deg - 3))) / 0.0079);   // the edge's softness across the hairline, not in height: on the steep temple the band shrank to a ruled line (6° there is 7.9 mm)
    let m = sm(lo, hi, dy);
    // the ear itself and a few mm round its top and back (the barber's curve): an ellipse a little above and
    // behind the tragus, the size of the ear (a 4 cm circle left a bald disc round it)
    for (const e of ears) if (Math.sign(x) === Math.sign(e[0]) && Math.abs(x) > Math.abs(e[0]) - 0.02) {
      const d = Math.hypot((y - (e[1] + earC[0])) / earR[0], (z - (e[2] + earC[1])) / earR[1]);
      m *= e0 ? (d > e0 ? 1 : 0) : sm(1.0, 1.0 + earF, d);
    }
    return m;
  };
  f.height = h; f.zH = zH;
  f.ear = (x, y, z, F) => {   // the ears' cut alone, with its own (wider) falloff: the shell's thickness near the ear
    let m = 1;
    for (const e of ears) if (Math.sign(x) === Math.sign(e[0]) && Math.abs(x) > Math.abs(e[0]) - 0.02)
      m *= sm(1.0, 1.0 + F, Math.hypot((y - (e[1] + earC[0])) / earR[0], (z - (e[2] + earC[1])) / earR[1]));
    return m;
  };
  // the same mask (default band) per fragment: interpolated between the vertices of the scan's large triangles behind
  // the ear, the hairline's edge was a row of teeth
  const F = (v) => v.toFixed(5);
  let hs = ''; for (let k = 1; k < T.length; k++) hs += `if ( d <= ${F(T[k][0])} ) { float u = ( d - ${F(T[k - 1][0])} ) / ${F(T[k][0] - T[k - 1][0])}; return mix( ${F(T[k - 1][1])}, ${F(T[k][1])}, u * u * ( 3.0 - 2.0 * u ) ); }\n`;
  let es = ''; for (const e of ears) es += `if ( sign( p.x ) == ${F(Math.sign(e[0]))} && abs( p.x ) > ${F(Math.abs(e[0]) - 0.02)} ) m *= smoothstep( 1.0, ${F(1 + earF)}, length( vec2( ( p.y - ${F(e[1] + earC[0])} ) / ${F(earR[0])}, ( p.z - ${F(e[2] + earC[1])} ) / ${F(earR[1])} ) ) );\n`;
  f.glsl = `float hlH( float d ) {\n${hs} return ${F(T[T.length - 1][1])}; }
    float hlMask( vec3 p ) { float d = degrees( abs( atan( p.x, p.z - ${F(zH)} ) ) ); float m = smoothstep( ${F(soft[0])}, ${F(soft[1])}, p.y - hlH( d ) );\n${es} return m; }`;
  return f;
}

/**
 * The hair as one shell over the scalp: the skin's hair region pushed out by the hair's thickness (full on top, thin
 * at the sides, tapering to nothing at the hairline), shaded with strands running back from the forehead and down
 * the back of the head, matte with a soft anisotropic sheen (Kajiya–Kay), the hairline frayed into strands.
 */
export function buildHair(bust, mask, { color = '#17120f', top = 0.015, side = 0.004, back = 0.007, grey = 0.0, quiff = 0, taper = 0.04, taperRel = 0, frontRise = 0, quiffW = 0.075 } = {}) {
  let skin; bust.root.traverse((o) => { if (o.isMesh && o.name === 'Skin') skin = o; if (o.isMesh && /^Hair(Cards|Shell)$/.test(o.name)) o.visible = false; });
  if (!skin) return null;
  const g = skin.geometry, P = g.attributes.position, n = P.count, I = g.index.array;
  // welded normals (the shell must not crack along the skin's UV seams)
  const key = new Map(), wid = new Int32Array(n), wn = []; let nw = 0;
  g.computeVertexNormals();
  const N = g.attributes.normal;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    let w = key.get(k); if (w === undefined) { w = nw++; key.set(k, w); wn.push(0, 0, 0); } wid[i] = w;
    wn[w * 3] += N.getX(i); wn[w * 3 + 1] += N.getY(i); wn[w * 3 + 2] += N.getZ(i);
  }
  const zH = mask.zH; let yTop = -1; for (let i = 0; i < n; i++) yTop = Math.max(yTop, P.getY(i));
  const pos = new Float32Array(n * 3), base = new Float32Array(n * 3), hm = new Float32Array(n), keep = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const w = wid[i]; let nx = wn[w * 3], ny = wn[w * 3 + 1], nz = wn[w * 3 + 2];
    let x = P.getX(i); const y = P.getY(i), z = P.getZ(i);
    // the scalp's two halves are not joined along the midline (a crack under the hair): both sides of it pushed
    // out alike, straight up the middle, so the shell closes over it
    if (Math.abs(x) < 0.0008) { x = 0; nx = 0; }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const ext = mask(x, y, z, -0.016, 0.004, 0.8);   // (wide: the edge is the per-fragment alpha's smooth curve, not the scan's triangles: those made it a row of teeth)   // (the ear's cut smaller than the per-fragment alpha's: else, behind the ear, the kept triangles' edge showed as steps)
    // taperRel: the thickness grows over that share of the way from the hairline up to the crown (a fixed height
    // left the middle of the top thinner than its sides, where the hairline is lower: a groove along the midline)
    let full;
    if (taperRel) { const dg = Math.abs(Math.atan2(x, z - zH)) * 180 / Math.PI, hh = mask.height(dg);
      // over the forehead it rises fast (combed up and back off the hairline: a front with volume, not a painted edge)
      const tr = taperRel * (1 - frontRise * sm(55, 15, dg));
      full = sm(-0.02, tr, (y - hh) / Math.max(0.01, yTop - hh)) * Math.min(1, mask(x, y, z, -0.002, 0.012 + 0.014 * sm(50, 85, dg)) * 1.5); }   // (wider at the sides and back: a thick side made the edge behind the ear a stepped wall)
    else full = mask(x, y, z, -0.002, taper);
    if (mask.ear) full *= mask.ear(x, y, z, 0.7);   // thin over the ear's cut (a wall there: a row of teeth from behind)
    keep[i] = ext > 0.002 ? 1 : 0; hm[i] = mask(x, y, z);
    const backness = sm(zH - 0.01, zH - 0.08, z);
    const th = (side + (top - side) * Math.max(0, ny) ** 1.5) * (1 - backness) + back * backness
      + quiff * sm(0.2, 0.7, ny) * sm(zH + 0.02, zH + 0.07, z) * sm(quiffW, quiffW * 0.45, Math.abs(x));   // combed up and back over the forehead
    const t = th * full + 0.0004;
    pos[i * 3] = x + nx * t; pos[i * 3 + 1] = y + ny * t; pos[i * 3 + 2] = z + nz * t;
    base[i * 3] = x; base[i * 3 + 1] = y; base[i * 3 + 2] = z;
  }
  const idx = []; for (let t = 0; t < I.length; t += 3) if (keep[I[t]] && keep[I[t + 1]] && keep[I[t + 2]]) idx.push(I[t], I[t + 1], I[t + 2]);
  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); hg.setAttribute('hp', new THREE.BufferAttribute(base, 3)); hg.setAttribute('hm', new THREE.BufferAttribute(hm, 1));
  hg.setIndex(idx); hg.computeVertexNormals();
  // the normals again, welded (computeVertexNormals splits at the seams' duplicated vertices)
  { const A = hg.attributes.normal, acc = new Float32Array(nw * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) acc[wid[i] * 3 + c] += A.array[i * 3 + c];
    for (let i = 0; i < n; i++) { const w = wid[i], l = Math.hypot(acc[w * 3], acc[w * 3 + 1], acc[w * 3 + 2]) || 1; for (let c = 0; c < 3; c++) A.array[i * 3 + c] = acc[w * 3 + c] / l; } }
  // drawn over the skin even where the shell is a fraction of a mm thin (at the hairline): else the skin under it, with
  // the photos' hair painted on, flickered through in streaks
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, envMapIntensity: 0.15, alphaToCoverage: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 hp; attribute float hm; varying vec3 vHp; varying float vHm; varying vec3 vWP; varying vec3 vWN; varying vec3 vWD;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vHp = hp; vHm = hm; vWP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vWN = normalize( mat3( modelMatrix ) * objectNormal );
      // combed back over the top and sides, down at the back of the head
      vec3 dir = normalize( mix( vec3( 0.0, -0.18, -1.0 ), vec3( 0.0, -1.0, 0.25 ), smoothstep( ${(zH - 0.02).toFixed(3)}, ${(zH - 0.09).toFixed(3)}, hp.z ) ) );
      vWD = normalize( mat3( modelMatrix ) * dir );`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vHp; varying float vHm; varying vec3 vWP; varying vec3 vWN; varying vec3 vWD;
      float hh( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
      float vn( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( mix( hh( i ), hh( i + vec3( 1, 0, 0 ) ), f.x ), mix( hh( i + vec3( 0, 1, 0 ) ), hh( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                    mix( mix( hh( i + vec3( 0, 0, 1 ) ), hh( i + vec3( 1, 0, 1 ) ), f.x ), mix( hh( i + vec3( 0, 1, 1 ) ), hh( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
      vec3 dirAt( vec3 hp ) { return normalize( mix( vec3( 0.0, -0.18, -1.0 ), vec3( 0.0, -1.0, 0.25 ), smoothstep( ${(zH - 0.02).toFixed(3)}, ${(zH - 0.09).toFixed(3)}, hp.z ) ) ); }
      float strands( vec3 p ) {   // fine across the strands, long along them
        vec3 d = dirAt( p ); float a = dot( p, d ); vec3 c = p - d * a;
        return 0.3 * vn( c * 900.0 + d * a * 6.0 ) + 0.4 * vn( c * 420.0 + d * a * 3.0 ) + 0.3 * vn( c * 170.0 + d * a * 1.5 );
      }
      float clumps( vec3 p ) { vec3 d = dirAt( p ); float a = dot( p, d ); vec3 c = p - d * a; return vn( c * 110.0 + d * a * 1.0 ); }
      ${mask.glsl || 'float hlMask( vec3 p ) { return 1.0; }'}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float st = strands( vHp ), cl = clumps( vHp );
        st = clamp( st * 0.85 + cl * 0.3 - 0.08, 0.0, 1.0 );
        diffuseColor.rgb *= mix( 0.55, 1.5, st * st * ( 3.0 - 2.0 * st ) ) * mix( 1.0, 1.6, ${grey.toFixed(2)} * smoothstep( 0.55, 0.8, vn( vHp * 900.0 ) ) );
        // the hairline frays into strands; the alpha drives MSAA coverage
        diffuseColor.a = clamp( ( ${mask.glsl ? 'hlMask( vHp )' : 'vHm'} - ( 1.0 - st ) * 0.55 ) * 4.0, 0.0, 1.0 );`)
      .replace('#include <opaque_fragment>', `{
        vec3 V = normalize( cameraPosition - vWP ), Nw = normalize( vWN ), Tg = normalize( vWD - Nw * dot( Nw, vWD ) );
        vec3 Bt = normalize( cross( Nw, Tg ) ), Bo = normalize( cross( vec3( 0.0, 1.0, 0.0 ), dirAt( vHp ) ) + vec3( 1e-4 ) );
        float g1 = clumps( vHp + Bo * 0.0008 ) - clumps( vHp - Bo * 0.0008 ), g2 = strands( vHp + Bo * 0.00025 ) - strands( vHp - Bo * 0.00025 );
        Nw = normalize( Nw + Bt * ( g1 * 0.6 + g2 * 0.5 ) );
        float st2 = strands( vHp * 1.7 + 0.3 );
        vec3 Ls[3]; Ls[0] = normalize( vec3( 0.6, 0.5, 1.0 ) ); Ls[1] = normalize( vec3( -0.3, 0.6, -1.0 ) ); Ls[2] = normalize( vec3( -0.8, 0.1, 0.6 ) );
        float Ks[3]; Ks[0] = 2.2; Ks[1] = 1.1; Ks[2] = 0.6;
        vec3 spec = vec3( 0.0 );
        for ( int k = 0; k < 3; k++ ) {
          vec3 H = normalize( Ls[k] + V ); float nl = max( dot( Nw, Ls[k] ), 0.0 );
          float t1 = dot( Tg + Nw * 0.08, H ), t2 = dot( Tg - Nw * 0.12, H );
          spec += Ks[k] * nl * ( 0.016 * pow( sqrt( max( 0.0, 1.0 - t1 * t1 ) ), 140.0 ) * smoothstep( 0.35, 0.8, st2 )
                              + 0.02 * pow( sqrt( max( 0.0, 1.0 - t2 * t2 ) ), 30.0 ) * vec3( 0.9, 0.7, 0.55 ) * diffuseColor.rgb * 20.0 );
        }
        outgoingLight += spec * diffuseColor.a * 0.3;   // (at full strength the side, combed down, read as smeared vertical streaks)
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'hairShell' + zH.toFixed(3) + grey + (mask.glsl || '');   // the hairline is written into the shader: one key for all gave the second bust the first one's hairline
  const mesh = new THREE.Mesh(hg, m); mesh.name = 'HairNew'; mesh.frustumCulled = false;
  skin.parent.add(mesh); mesh.position.copy(skin.position); mesh.quaternion.copy(skin.quaternion); mesh.scale.copy(skin.scale);
  return mesh;
}

/** Vertex normals, the same on every copy of a vertex (computeVertexNormals alone splits them at the UV seams: hard
 *  lines across the face, the nose's wings, the temples). */
export function weldNormals(g) {
  g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal, n = P.count, key = new Map(), wid = new Int32Array(n), acc = []; let nw = 0;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    let w = key.get(k); if (w === undefined) { w = nw++; key.set(k, w); acc.push(0, 0, 0); } wid[i] = w;
    acc[w * 3] += N.getX(i); acc[w * 3 + 1] += N.getY(i); acc[w * 3 + 2] += N.getZ(i);
  }
  for (let i = 0; i < n; i++) { const w = wid[i], l = Math.hypot(acc[w * 3], acc[w * 3 + 1], acc[w * 3 + 2]) || 1; N.setXYZ(i, acc[w * 3] / l, acc[w * 3 + 1] / l, acc[w * 3 + 2] / l); }
  N.needsUpdate = true;
}

/**
 * Smooth the skin's shape (Laplacian, on welded vertices) where wf(x, y, z) > 0, by that weight: lumps the scan left
 * where its hair was (the temples) that the new hairline now shows.
 */
export function smoothSkin(skin, wf, iters = 8, flat = false) {   // flat: plain Laplacian, a dent is filled and not kept
  const g = skin.geometry, P = g.attributes.position, n = P.count, I = g.index.array;
  const key = new Map(), wid = new Int32Array(n), rep = []; let nw = 0;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    let w = key.get(k); if (w === undefined) { w = nw++; key.set(k, w); rep.push(i); } wid[i] = w;
  }
  weldNormals(g); const N = g.attributes.normal;   // wf also gets the normal (the mouth's lining lies just behind the skin)
  const p = new Float64Array(nw * 3), wt = new Float32Array(nw);
  for (let w = 0; w < nw; w++) { const i = rep[w]; p[w * 3] = P.getX(i); p[w * 3 + 1] = P.getY(i); p[w * 3 + 2] = P.getZ(i); wt[w] = Math.min(1, Math.max(0, wf(p[w * 3], p[w * 3 + 1], p[w * 3 + 2], N.getX(i), N.getY(i), N.getZ(i)))); }
  const nb = Array.from({ length: nw }, () => new Set());
  for (let t = 0; t < I.length; t += 3) { const a = wid[I[t]], b = wid[I[t + 1]], c = wid[I[t + 2]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  const q = new Float64Array(nw * 3);
  for (let it = 0; it < iters; it++) {
    q.set(p);
    for (let w = 0; w < nw; w++) { if (!wt[w] || nb[w].size < 3) continue;
      let sx = 0, sy = 0, sz = 0; for (const v of nb[w]) { sx += q[v * 3]; sy += q[v * 3 + 1]; sz += q[v * 3 + 2]; } const k = nb[w].size, a = (it & 1 && !flat ? -0.53 : 0.5) * wt[w];   // Taubin: no shrinking
      p[w * 3] += a * (sx / k - q[w * 3]); p[w * 3 + 1] += a * (sy / k - q[w * 3 + 1]); p[w * 3 + 2] += a * (sz / k - q[w * 3 + 2]); }
  }
  for (let i = 0; i < n; i++) { const w = wid[i]; P.setXYZ(i, p[w * 3], p[w * 3 + 1], p[w * 3 + 2]); }
  P.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
}

// ───────────── likeness: a smooth warp of the head (all its meshes and landmarks) ─────────────
/**
 * Reshape the bust toward the photos with smooth local warps in the bust's space (m): w = { lowerWide, chinWide,
 * noseDown, noseFwd, neck }. Morph targets are relative, so they ride along. Landmarks in info are warped too.
 */
export function warpHead(root, info, w = {}) {
  const L = info.landmarks, nt = L.nose_tip, tz = L.tragus_l[2], mn = L.menton, st = L.stomion, st0 = [...L.stomion], mn0 = [...L.menton], mc0 = [[...L.mouth_corner_l], [...L.mouth_corner_r]];
  const na0 = [...L.nasion], sn0 = [...L.subnasale], nt0 = [...L.nose_tip], ec0 = [...L.eye_center_l], bw0 = L.brow_mid_l ? [...L.brow_mid_l] : null;
  const f = (p) => {
    let [x, y, z] = p;
    // proportions: what one knows a face by. All smooth fields, the eyes stay where they are
    if (w.midLen || w.lowLen) y -= ((w.midLen || 0) * sm(na0[1] - 0.012, sn0[1], y) + (w.lowLen || 0) * sm(sn0[1], mn0[1], y)) * sm(mn0[1] - 0.075, mn0[1] - 0.01, y) * sm(tz - 0.02, tz + 0.05, z);   // the middle (eyes to nose) and the lower face longer (m)
    if (w.mouthWide) { const g = Math.exp(-(((y - st0[1]) / 0.016) ** 2)) * sm(0.05, 0.026, Math.abs(x)) * sm(mc0[0][2] - 0.03, mc0[0][2] - 0.008, z); x *= 1 + w.mouthWide * g; }
    if (w.cheekWide) x *= 1 + w.cheekWide * Math.exp(-(((y - (ec0[1] - 0.022)) / 0.022) ** 2)) * sm(0.038, 0.058, Math.abs(x)) * sm(tz + 0.005, tz + 0.045, z);
    if (w.foreWide) x *= 1 + w.foreWide * sm(ec0[1] + 0.012, ec0[1] + 0.045, y) * sm(tz + 0.02, tz + 0.07, z);
    if (w.noseWide) x *= 1 + w.noseWide * sm(0.03, 0.012, Math.abs(x)) * sm(na0[1] + 0.012, na0[1] - 0.008, y) * sm(sn0[1] - 0.006, sn0[1] + 0.006, y) * sm(nt0[2] - 0.045, nt0[2] - 0.03, z);
    if (w.browUp && bw0) y += w.browUp * Math.exp(-(((y - bw0[1] - 0.004) / 0.009) ** 2)) * sm(0.062, 0.045, Math.abs(x)) * sm(bw0[2] - 0.03, bw0[2] - 0.015, z);
    // the brows' inner ends lower (m): raised they look worried
    if (w.browIn && bw0) y -= w.browIn * Math.exp(-(((y - bw0[1] - 0.003) / 0.0095) ** 2)) * sm(0.030, 0.012, Math.abs(x)) * sm(bw0[2] - 0.03, bw0[2] - 0.015, z);
    // prof: [[y, k], …] the head's width at each height (share of its own), smooth between: a round skull over a narrow chin (Čarnogurský)
    if (w.prof) { const T = w.prof; let i = 0; while (i < T.length - 2 && y > T[i + 1][0]) i++; const u = sm(T[i][0], T[i + 1][0], y); x *= 1 + (T[i][1] + (T[i + 1][1] - T[i][1]) * u - 1) * (1 - sm(0.06, 0.046, Math.abs(x)) * sm(0.026, 0.013, Math.abs(y - ec0[1])) * sm(tz + 0.03, tz + 0.055, z)); }   // (not the eyelids: they would slide off the eyeballs)
    // ball: the top rounded sideways: its middle raised, its corners lowered (m), over the forehead
    if (w.ball) y += w.ball * (1 - 1.7 * Math.min(1.4, (x / 0.06) ** 2)) * sm(0.05, 0.1, y);
    // the crown lower (m)
    if (w.crown) y -= w.crown * sm(0.045, 0.115, y);
    // the skull wider over the ears (share): less at the forehead
    if (w.skullWide) x *= 1 + w.skullWide * sm(0.0, 0.05, y) * (0.35 + 0.65 * sm(tz + 0.085, tz + 0.03, z));
    // the mouth's corners down (the scan's sit 3 mm above the lips' middle: a smile; the photos: level or down)
    if (w.cornerDown) for (const c of mc0) {
      const d2 = ((x - c[0]) / 0.011) ** 2 + ((y - c[1]) / 0.009) ** 2;
      if (d2 < 9 && z > c[2] - 0.014) y -= w.cornerDown * Math.exp(-d2 / 2) * sm(c[2] - 0.014, c[2] - 0.006, z);
    }
    // the lower face (below the nose, in front of the ears) wider: cheeks, jaw, chin
    const lw = sm(nt[1] + 0.005, nt[1] - 0.035, y) * sm(tz - 0.01, tz + 0.035, z) * sm(mn[1] - 0.03, mn[1] + 0.005, y);
    const cw = Math.exp(-((y - (mn[1] + 0.012)) ** 2) / (2 * 0.018 ** 2)) * sm(tz + 0.02, tz + 0.07, z);
    x *= 1 + (w.lowerWide || 0) * lw + (w.chinWide || 0) * cw;
    // fuller cheeks (photo 10, ¾: round cheeks under the eyes' outer half): forward and a little out
    if (w.cheeks) {
      const el = L.eye_center_l, dc = Math.hypot((Math.abs(x) - Math.abs(el[0]) - 0.01) / 0.026, (y - el[1] + 0.04) / 0.022), wc = Math.exp(-dc * dc) * sm(tz - 0.005, tz + 0.04, z);
      z += w.cheeks * wc; x += Math.sign(x) * w.cheeks * 0.5 * wc;
    }
    // the brow ridge forward (the side photo: a heavy brow over the eyes, the forehead above it sloping back)
    if (w.brow) {
      const ec = L.eye_center_l, by = ec[1] + 0.017, wb = Math.exp(-(((y - by) / 0.009) ** 2)) * sm(0.058, 0.035, Math.abs(x)) * sm(ec[2] - 0.005, ec[2] + 0.01, z);
      z += w.brow * wb;
    }
    // the nose's root deeper (the side photo: a clear dip between the brow and the bridge)
    if (w.nasion) {
      const na = L.nasion, dn = Math.hypot(x / 0.014, (y - na[1]) / 0.009), wn = Math.exp(-dn * dn) * sm(na[2] - 0.015, na[2] - 0.004, z);
      z -= w.nasion * wn;
    }
    // the forehead above the brows sloping back (the side photo; the scan's rose upright): more toward the hairline
    if (w.foreheadBack) {
      const by = L.eye_center_l[1] + 0.02, wf = sm(by, by + 0.06, y) * sm(tz + 0.03, tz + 0.08, z);
      z -= w.foreheadBack * wf;
    }
    // the forehead a high dome instead of a slope with a kink (Čarnogurský's profile): forward round its upper half (m)
    if (w.dome) { const g = w.dome * Math.exp(-(((y - ec0[1] - (w.domeY ?? 0.09)) / (w.domeW ?? 0.034)) ** 2)) * sm(tz - 0.02, tz + 0.055, z); z += g; y += 0.55 * g * sm(ec0[1] + 0.05, ec0[1] + 0.09, y); }
    // the whole nose less far out of the face (m at the tip, nothing at its root), the chin forward (m)
    if (w.noseIn) z -= w.noseIn * sm(na0[1] + 0.004, nt0[1] + 0.006, y) * sm(sn0[1] - 0.007, sn0[1] + 0.001, y) * sm(0.026, 0.01, Math.abs(x)) * sm(nt0[2] - 0.034, nt0[2] - 0.012, z);
    if (w.chinFwd) z += w.chinFwd * Math.exp(-(((y - mn0[1] - 0.008) / 0.017) ** 2)) * sm(tz + 0.03, tz + 0.085, z);
    // the nose: the tip and the columella a little down and out (longer, not upturned)
    const dn = Math.hypot(x - nt[0], (y - nt[1]) * 1.2, z - nt[2]), wn = Math.exp(-(dn * dn) / (2 * 0.011 ** 2)) * sm(nt[2] - 0.03, nt[2] - 0.012, z);
    y -= (w.noseDown || 0) * wn; z += (w.noseFwd || 0) * wn;
    // the whole nose longer (scaled down from the nasion): bridge to the base, not just the tip
    const na = L.nasion, sn = L.subnasale;
    if (w.noseLen) {
      const wl = sm(0.024, 0.014, Math.abs(x)) * sm(sn[1] - 0.012, sn[1] - 0.002, y) * sm(na[1] + 0.01, na[1], y) * sm(nt[2] - 0.035, nt[2] - 0.022, z);
      y = y + (y - na[1]) * w.noseLen * wl;
    }
    // the nose's wings wider (the photos' broad base of the nose): round the subnasale, the lower third of the nose
    if (w.alae) {
      const wa = sm(0.03, 0.012, Math.abs(x)) * sm(sn[1] - 0.008, sn[1] + 0.002, y) * sm(nt[1] + 0.012, nt[1], y) * sm(sn[2] - 0.02, sn[2] - 0.008, z);
      x *= 1 + w.alae * wa;
    }
    // the ears bigger, round their own middle (a little above and behind the tragus)
    if (w.ears) for (const tg of [L.tragus_l, L.tragus_r]) {
      const c = [tg[0] * 1.08, tg[1] + 0.012, tg[2] - 0.012], d = Math.hypot(x - c[0], y - c[1], z - c[2]);
      if (Math.sign(x) === Math.sign(tg[0]) && Math.abs(x) > Math.abs(tg[0]) - 0.008) {
        const we = sm(0.045, 0.028, d); x = c[0] + (x - c[0]) * (1 + w.ears * we) + Math.sign(x) * (w.earsOut || 0) * sm(0.04, 0.02, d); y = c[1] + (y - c[1]) * (1 + w.ears * we); z = c[2] + (z - c[2]) * (1 + w.ears * we);
      }
    }
    // the ears stand out more (as in the photos, seen from the front beside the cheeks): the ear's back part swung
    // outward round its root (a vertical line just behind the tragus), the head under it hardly moved
    if (w.earFlare) for (const tg of [L.tragus_l, L.tragus_r]) {
      const ax = Math.abs(x), tx = Math.abs(tg[0]);
      if (Math.sign(x) !== Math.sign(tg[0]) || ax < tx - 0.008) continue;
      const d = Math.hypot((y - (tg[1] + 0.011)) / 0.031, (z - (tg[2] - 0.014)) / 0.024);
      const we = sm(1.0, 0.8, d) * sm(tx - 0.0015, tx + 0.004, ax), back = Math.max(0, tg[2] - 0.004 - z);
      x += Math.sign(x) * w.earFlare * back * we;
    }
    // the upper lip longer (the photos: nose to mouth almost as long as the chin below it): between the nose's base
    // and the mouth stretched, everything below moved down with it (teeth, chin, neck)
    if (w.lipLen) { const D = sn[1] - st0[1], d = sn[1] + 0.002 - y;
      if (d > 0) y -= w.lipLen * Math.min(d, D) * sm(mn0[1] - 0.05, mn0[1] - 0.008, y); }   // fading out down the neck (the collar stays)
    // the lower face longer (the photos' long chin): everything below the mouth stretched down from it
    if (w.chinLen && y < st[1]) y -= w.chinLen * (st[1] - y);
    // the neck thicker (round its own axis), from under the chin down
    const wk = sm(mn[1] - 0.004, mn[1] - 0.035, y), zc = -0.063;
    if (wk > 0) { const k = 1 + (w.neck || 0) * wk; x *= k; z = zc + (z - zc) * k; }
    // the whole head wider (share), eyes, nose and mouth alike: beside the photos at one scale (eyes to mouth) the busts were 6–10 % too narrow, somebody else's face
    if (w.wide) x *= 1 + w.wide * (1 - wk) * sm(0.19, 0.12, Math.abs(x));
    return [x, y, z];
  };
  root.updateMatrixWorld(true);
  const M = new THREE.Matrix4(), Mi = new THREE.Matrix4(), v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || /^Eye_/.test(o.name) || /^Eye_/.test(o.parent?.name || '')) return;
    M.copy(o.matrixWorld); Mi.copy(M).invert();
    const P = o.geometry.attributes.position;
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M); const q = f([v.x, v.y, v.z]); v.set(q[0], q[1], q[2]).applyMatrix4(Mi); P.setXYZ(i, v.x, v.y, v.z); }
    P.needsUpdate = true; o.geometry.computeVertexNormals(); o.geometry.computeBoundingSphere();
  });
  // the eyeballs go with their lids: moved out, half as much bigger, their fronts where they were
  if (w.wide) root.traverse((o) => { if (!/^Eye_[LR]$/.test(o.name)) return; const k = 1 + w.wide * 0.5; o.position.x *= 1 + w.wide; o.position.z -= 0.0125 * (k - 1); o.scale.multiplyScalar(k); });
  for (const k of Object.keys(L)) if (Array.isArray(L[k]) && typeof L[k][0] === 'number' && L[k].length === 3) L[k] = f(L[k]);
  if (L.lip_line) L.lip_line = L.lip_line.map(f);
  for (const k of ['jaw_pivot']) if (info[k]) info[k] = f(info[k]);
  return f;
}

/** A ruddy tint over the nose and the cheeks (the scan's skin is one even peach; his is red there in the colour photos). */
export function blush(skin, lm, { nose = 0.6, cheeks = 0.8, tint = [1.0, 0.84, 0.82], under = 0, tone = [1, 1, 1] } = {}) {
  const g = skin.geometry, P = g.attributes.position, n = P.count, w = new Float32Array(n), nt = lm.nose_tip, el = lm.eye_center_l;
  const cx = Math.abs(el[0]) + 0.006, cy = el[1] - 0.034, cz = el[2] + 0.02;   // on the cheekbones, under the eyes' outer half
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const dn = Math.hypot(x / 0.014, (y - nt[1] - 0.004) / 0.018, (z - nt[2] + 0.006) / 0.016);
    const dc = Math.hypot((Math.abs(x) - cx) / 0.022, (y - cy) / 0.018, (z - cz) / 0.035);
    w[i] = Math.min(1, nose * Math.exp(-dn * dn) + cheeks * Math.exp(-dc * dc));
    // and lighter under the eyes (the scan's dark brown bags; the photo's are faint): a negative weight
    if (under) { const du = Math.hypot((Math.abs(x) - Math.abs(el[0]) - 0.002) / 0.016, (y - el[1] + 0.017) / 0.007, (z - el[2] - 0.012) / 0.02); w[i] -= under * Math.exp(-du * du); }
  }
  g.setAttribute('blush', new THREE.BufferAttribute(w, 1));
  const T = tint.map((v) => v.toFixed(3)).join(', '), G = tone.map((v) => v.toFixed(3)).join(', ');   // tone: the whole skin's
  chainShader(skin.material, 'blush' + nose + cheeks + T + under + G, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float blush; varying float vBlush;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlush = blush;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBlush;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n  diffuseColor.rgb *= vBlush >= 0.0 ? mix( vec3( 1.0 ), vec3( ${T} ), vBlush ) : vec3( 1.0 - 0.5 * vBlush, 1.0 - 0.55 * vBlush, 1.0 - 0.6 * vBlush );
  diffuseColor.rgb *= vec3( ${G} );`);   // (after the map's own chains: evenSkin rebuilds the colour there)
  });
}

/** Recolour the iris (the eye texture has it centred, radius ~0.2 of the uv square): keep its luminance and fibres. */
export function irisColor(root, rgb, { r0 = 0.085, r1 = 0.205, sclera = 1, lidSign = '', glint = 1, lidShade = 0.35, real = 0, soft = 0, oko = null } = {}) {   // oko: { up, side: where the window's reflection stands, svetlo: light gathered low in the iris, kutik: pink corners, vlakna: fibres, okraj: the dark rim }
    // soft: a painted iris without the picture's black rays: low-contrast uneven fibres, a wide soft limbus, pink corners. real: a softer iris edge, fibres, pink corners, a small round glint (0 … 1)
  root.traverse((o) => {
    if (!o.isMesh || !/^Eye_[LR]/.test(o.name)) return;
    const m = o.material; if (real) m.roughness = /_2$/.test(o.name) ? 0.04 : Math.max(m.roughness, 0.6), m.envMapIntensity = 0.45;   // (a wide milky shine lay over the iris)
    // the wet cornea: a window's reflection up on the iris and a faint second light low on the other side. The cornea's opacity
    // (.009) had swallowed its highlights, so the eyes were matt balls. Painted, not lit: every bust gets it in any light
    if (/_2$/.test(o.name)) { if (!glint) return; m.onBeforeCompile = (sh) => { if (oko) { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGaze;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGaze = normalMatrix * vec3( 0.0, 0.0, 1.0 );'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGaze;'); }
      // oko: the cornea bulges out of the ball, so its reflection stays by the pupil from any side and never slides onto the white
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
        { vec3 V = normalize( vViewPosition ), Nc = normalize( normal ); ${oko ? `vec3 Gz = normalize( vGaze ); float cg = dot( Nc, Gz ); vec3 off = Nc - Gz * cg; float onC = cg > 0.0 ? 1.0 - smoothstep( 0.42, 0.52, length( off ) ) : 0.0; Nc = normalize( Nc + ${(oko.rohovka ?? 1.1).toFixed(2)} * off );` : 'const float onC = 1.0;'} vec3 Q = reflect( -V, Nc ); vec3 A = normalize( vec3( ${(oko?.side ?? 0.34).toFixed(3)}, ${(oko?.up ?? 0.08).toFixed(3)}, 1.0 ) );
          vec3 U = normalize( cross( vec3( 0.0, 1.0, 0.0 ), A ) ), W = cross( A, U ); vec2 q = vec2( dot( Q, U ), dot( Q, W ) ) / ${((0.2 - 0.07 * real) * (oko?.velkost ?? 1)).toFixed(3)};
          float win = dot( Q, A ) > 0.0 ? ${real ? '1.0 - smoothstep( 0.55, 1.05, length( q ) )' : ''}${real ? ' : 0.0; float win0 = dot( Q, A ) > 0.0 ? ' : ''}( 1.0 - smoothstep( 0.62, 1.0, abs( q.x ) ) ) * ( 1.0 - smoothstep( 0.75, 1.15, abs( q.y ) ) ) : 0.0;
          float fill = ${(0.16 - 0.11 * real).toFixed(3)} * smoothstep( 0.93, 1.0, dot( Q, normalize( vec3( -0.55, -0.25, 1.0 ) ) ) );
          float g = clamp( ${(+glint).toFixed(2)} * onC * ( 0.85 * win + fill ), 0.0, 1.0 ); gl_FragColor = vec4( mix( gl_FragColor.rgb, vec3( 1.0, 0.985, 0.96 ), g ), max( gl_FragColor.a, g ) ); }`); };
      m.customProgramCacheKey = () => 'glint' + glint + real + (oko ? 'o' + oko.up + oko.side + (oko.rohovka ?? '') + (oko.velkost ?? '') : ''); m.needsUpdate = true; return; }
    if (!m.map) return;
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 d = vMapUv - 0.5; float r = length( d );
          ${real ? `{ float s = r < ${r1.toFixed(4)} ? ${(0.205 / r1).toFixed(4)} : r < 0.3 ? ( 0.205 + ( r - ${r1.toFixed(4)} ) * ${((0.3 - 0.205) / (0.3 - r1)).toFixed(4)} ) / r : 1.0;     // the picture's own iris drawn in to the new size
            diffuseColor.rgb = diffuse * texture2D( map, 0.5 + d * s ).rgb; }` : ''}
          float k = smoothstep( ${r0.toFixed(3)} - 0.01, ${r0.toFixed(3)} + 0.01, r ) * ( 1.0 - smoothstep( ${r1.toFixed(3)} - ${(0.012 + 0.016 * real).toFixed(3)}, ${r1.toFixed(3)} + ${(0.004 * real).toFixed(4)}, r ) );
          float L = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          float ring = 1.0 - 0.45 * smoothstep( ${(r1 - 0.04).toFixed(3)}, ${r1.toFixed(3)}, r );            // a darker limbal ring
          float collar = 1.0 + 0.5 * ( 1.0 - smoothstep( ${r0.toFixed(3)}, ${(r0 + 0.04).toFixed(3)}, r ) );   // warmer, lighter round the pupil
          vec3 c = vec3( ${rgb.map((v) => v.toFixed(3)).join(', ')} ) * clamp( L / 0.06, 0.5, 1.6 ) * ring * collar;
          ${real ? `{ float an = atan( d.y, d.x ), q = ( r - ${r0.toFixed(3)} ) / ${(r1 - r0).toFixed(3)};     // the fibres: fine rays, uneven round the pupil
            float fb = 0.5 * sin( an * 47.0 + 3.0 * sin( an * 5.0 ) ) + 0.3 * sin( an * 83.0 + 1.7 + 4.0 * q ) + 0.35 * sin( an * 19.0 + 2.0 * sin( an * 3.0 + 1.0 ) );
            c *= 1.0 + ${(0.34 * real).toFixed(3)} * fb * smoothstep( 0.0, 0.15, q ) * smoothstep( 1.05, 0.6, q ); }` : ''}
          c = mix( c, c * vec3( 1.25, 1.05, 0.7 ), 1.0 - smoothstep( ${r0.toFixed(3)}, ${(r0 + 0.035).toFixed(3)}, r ) );
          ${soft ? `{ float an = atan( d.y, d.x ), q = clamp( ( r - ${r0.toFixed(3)} ) / ${(r1 - r0).toFixed(3)}, 0.0, 1.2 );
            float w = an + 0.05 * sin( q * 9.0 + an * 7.0 ), f = 0.34 * sin( w * 31.0 + 2.6 * sin( w * 4.0 ) ) + 0.3 * sin( w * 57.0 + 1.3 + 3.1 * sin( w * 3.0 + q * 2.0 ) ) + 0.36 * sin( w * 13.0 + 2.0 * sin( w * 5.0 + 1.0 ) );
            c = vec3( ${rgb.map((v) => v.toFixed(3)).join(', ')} ) * ( 1.12 + 0.2 * f * smoothstep( 0.0, 0.25, q ) * smoothstep( 1.1, 0.5, q ) );
            c *= mix( vec3( 1.0 ), vec3( 1.12, 0.98, 0.76 ), 1.0 - smoothstep( 0.05, 0.42 + 0.08 * f, q ) ); c *= 1.0 - 0.58 * smoothstep( 0.62, 1.02, q );
            k = 1.0 - smoothstep( ${(r1 - 0.012).toFixed(3)}, ${(r1 + 0.016).toFixed(3)}, r ); c = mix( vec3( 0.006 ), c, smoothstep( ${(r0 - 0.008).toFixed(3)}, ${(r0 + 0.010).toFixed(3)}, r ) );
            vec3 w0 = mix( vec3( 0.50, 0.46, 0.43 ), vec3( 0.46, 0.27, 0.22 ), smoothstep( 0.27, 0.42, abs( d.x ) ) ); diffuseColor.rgb = r < ${(r1 + 0.05).toFixed(3)} ? w0 : mix( w0, diffuseColor.rgb, 0.45 ); }` : ''}
          ${oko ? `{ float an = atan( d.y, d.x ), q = clamp( ( r - ${r0.toFixed(3)} ) / ${(r1 - r0).toFixed(3)}, 0.0, 1.2 ), up = ${lidSign} d.y / ${r1.toFixed(3)};
            float w = an + 0.03 * sin( q * 11.0 + an * 9.0 ), f = 0.4 * sin( w * 71.0 + 2.2 * sin( w * 6.0 ) ) + 0.35 * sin( w * 113.0 + 1.3 + 2.0 * sin( w * 5.0 + q * 3.0 ) ) + 0.35 * sin( w * 29.0 + 2.0 * sin( w * 4.0 + 1.0 ) );
            c = vec3( ${rgb.map((v) => v.toFixed(3)).join(', ')} ) * ( 1.0 + ${(oko.vlakna ?? 0.3).toFixed(3)} * f * smoothstep( 0.0, 0.2, q ) * smoothstep( 1.1, 0.6, q ) );
            c *= 1.0 + 0.35 * exp( -pow( ( q - 0.28 ) / 0.16, 2.0 ) ) - ${(oko.okraj ?? 0.7).toFixed(3)} * smoothstep( 0.6, 1.0, q );      // the lighter frill round the pupil, the dark rim
            c *= 1.0 + ${(oko.svetlo ?? 0.5).toFixed(3)} * smoothstep( 0.25, -0.9, up ) - 0.35 * smoothstep( 0.0, 0.9, up );      // light from above gathers low in the iris
            c = mix( vec3( 0.005 ), c, smoothstep( ${(r0 - 0.006).toFixed(3)}, ${(r0 + 0.012).toFixed(3)}, r ) );
            k = 1.0 - smoothstep( ${(r1 - 0.016).toFixed(3)}, ${(r1 + 0.018).toFixed(3)}, r );
            float kt = smoothstep( ${(oko.kutikOd ?? 0.24).toFixed(3)}, ${((oko.kutikOd ?? 0.24) + 0.16 - (oko.kutikOd ? 0.05 : 0)).toFixed(3)}, abs( d.x ) ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.42, 0.17, 0.13 ), kt * ${(oko.kutik ?? 0.6).toFixed(3)} ); }` : ''}
          diffuseColor.rgb = mix( diffuseColor.rgb, c, k );
          // the white: not paper white, in the upper lid's shadow at the top and greyer toward the corners (a doll's eye)
          float wh = smoothstep( ${(r1 - 0.02 * real).toFixed(4)}, ${(r1 + 0.02 - 0.022 * real).toFixed(4)}, r );
          ${real ? `diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 0.70, 0.655, 0.62 ), vec3( 0.58, 0.40, 0.35 ), smoothstep( 0.24, 0.40, abs( d.x ) ) ), wh * ${(+real).toFixed(2)} );` : ''}
          diffuseColor.rgb *= mix( 1.0, ${sclera.toFixed(2)} * ( 1.0 - 0.45 * smoothstep( -0.02, 0.12, ${lidSign} d.y ) ) * ( 1.0 - 0.3 * smoothstep( 0.22, 0.42, abs( d.x ) ) ), wh );
          diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.0, 0.93, 0.88 ), wh ) * ( 1.0 - ${lidShade.toFixed(2)} * smoothstep( 0.0, 0.17, ${lidSign} d.y ) ); }`);   // warm, and the whole ball in the upper lid's shadow
      if (real) sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
        { float q = 0.9 * ( 1.0 - smoothstep( ${r1.toFixed(3)}, ${(r1 + 0.03).toFixed(3)}, length( vMapUv - 0.5 ) ) ); reflectedLight.indirectSpecular *= 1.0 - q; reflectedLight.directSpecular *= 1.0 - q; }`);   // the room's sheen greyed dark irises
    };
    m.customProgramCacheKey = () => 'iris' + rgb.join(',') + r0 + '_' + r1 + sclera + lidSign + lidShade + real + '_' + soft + JSON.stringify(oko);
    m.needsUpdate = true;
  });
}

/**
 * Nostrils: the photo-fitted mesh has none (the nose's underside is a smooth dome). Two teardrop cavities pressed up
 * into it, the columella between them, darkening with depth. Frame: t along the underside from the subnasale (0) to
 * the tip (1), the lateral offset |x|. Run after warpHead (it uses the warped landmarks) and after mouthShade.
 */
/** The ear's bowl (concha) pressed in: the scan's ears are shallow lumps (no bowl inside the rim). Lateral faces only. */
export function earCarve(skin, lm, { depth = 0.006, helix = 0.0022, groove = 0.003, cy = 0.004, cz = -0.013, ry = 0.017, rz = 0.0095, minX = 0.086, blur = 4 } = {}) {
  const g = skin.geometry, P = g.attributes.position, n = P.count, I = g.index.array;
  weldNormals(g); const N = g.attributes.normal;
  // the push (in x) gathered per welded vertex, then blurred over the mesh: per vertex, its hard filters on the
  // normal cut slits into the bowl and left the rim a flat plate
  const key = new Map(), wid = new Int32Array(n); let nw = 0;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    let w = key.get(k); if (w === undefined) { w = nw++; key.set(k, w); } wid[i] = w;
  }
  const D = new Float64Array(nw), cnt = new Uint8Array(nw), add = (i, d) => { D[wid[i]] += d; cnt[wid[i]]++; };
  const Dv = new Float64Array(n);
  for (const tg of [lm.tragus_l, lm.tragus_r]) {
    const sg = Math.sign(tg[0]);
    for (let i = 0; i < n; i++) {
      const x = P.getX(i); if (x * sg < minX - 0.004 || N.getX(i) * sg < 0.2) continue;
      const y = P.getY(i), z = P.getZ(i), r = Math.hypot((y - tg[1] - cy) / ry, (z - tg[2] - cz) / rz);
      if (r >= 1) continue;
      Dv[i] -= sg * depth * sm(1, 0.2, r) * sm(minX - 0.004, minX + 0.004, x * sg) * sm(0.2, 0.5, N.getX(i) * sg);
    }
    // the scapha: a channel just inside the rim along the back and top, so the helix reads as a rolled rim
    const ey = tg[1] + 0.009, ez = tg[2] - 0.014;
    for (let i = 0; i < n; i++) {
      const x = P.getX(i); if (x * sg < 0.088 || N.getX(i) * sg < 0.45) continue;
      const y = P.getY(i), z = P.getZ(i), r = Math.hypot((y - ey) / 0.026, (z - ez) / 0.0155);
      const ring = sm(0.52, 0.7, r) * sm(0.97, 0.8, r), side = Math.max(sm(0.002, -0.004, z - ez), sm(-0.004, 0.006, y - ey));
      if (ring * side > 0) Dv[i] -= sg * helix * ring * side * sm(0.45, 0.7, N.getX(i) * sg) * sm(-0.012, -0.002, y - ey);   // not the lobe, not the rim's back-turning edge
    }
    // behind the ear: a groove where its back meets the head (it looked fused to the scalp from behind)
    for (let i = 0; i < n; i++) {
      const x = P.getX(i) * sg; if (x < 0.07 || x > 0.088) continue;
      const y = P.getY(i), z = P.getZ(i);
      const w = sm(0.007, 0.0, Math.abs(z - (ez - 0.0135))) * sm(0.022, 0.01, Math.abs(y - ey + 0.016)) * sm(0.088, 0.08, x);   // the lower half: above, the hair
      if (w > 0) Dv[i] -= sg * groove * w;
    }
  }
  for (let i = 0; i < n; i++) add(i, Dv[i]);
  for (let w = 0; w < nw; w++) if (cnt[w]) D[w] /= cnt[w];
  const nb = Array.from({ length: nw }, () => []);
  for (let t = 0; t < I.length; t += 3) { const a = wid[I[t]], b = wid[I[t + 1]], c = wid[I[t + 2]]; nb[a].push(b, c); nb[b].push(a, c); nb[c].push(a, b); }
  const live = new Uint8Array(nw); for (let w = 0; w < nw; w++) if (D[w]) { live[w] = 1; for (const v of nb[w]) live[v] = 1; }
  const E = new Float64Array(nw);
  for (let it = 0; it < blur; it++) {
    E.set(D);
    for (let w = 0; w < nw; w++) { if (!live[w]) continue; let s = 0; for (const v of nb[w]) s += E[v]; D[w] = 0.5 * E[w] + 0.5 * s / nb[w].length; live[w] = 1; for (const v of nb[w]) live[v] = 1; }
  }
  for (let i = 0; i < n; i++) P.setX(i, P.getX(i) + D[wid[i]]);
  P.needsUpdate = true; weldNormals(g);
}

export function nostrils(skin, lm, { depth = 0.0045, t0 = 0.42, len = 0.31, x0 = 0.0108, x1 = 0.0056, w0 = 0.0036, w1 = 0.0017, dark = 0.9 } = {}) {
  const g = skin.geometry, P = g.attributes.position, n = P.count, sn = lm.subnasale, nt = lm.nose_tip;
  g.computeVertexNormals(); const N = g.attributes.normal;
  // (u, across, height over the base) per vertex: the darkness worked out per fragment from them (per vertex, over the
  // scan's large triangles, its edge was ragged)
  const NS = new Float32Array(n * 3).fill(9), dz = nt[2] - sn[2], dy = nt[1] - sn[1];
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (Math.abs(x) > 0.025) continue;
    const t = (z - sn[2]) / dz; if (t < -0.2 || t > 1.15) continue;
    const yu = y - (sn[1] + dy * t), up = (N.getY(i) > 0.15 && yu > 0.004) || yu > 0.0088;   // (the nose's top: never dark; a fade, not a cut)
    const u = (t - t0) / len, xc = x0 + (x1 - x0) * Math.min(1, Math.max(0, (t - (t0 - len)) / (2 * len)));
    const hw = w0 + (w1 - w0) * Math.min(1, Math.max(0, (u + 1) / 2));   // a teardrop: wide at the back, narrow at the front
    const ax = (Math.abs(x) - xc) / hw, r = Math.hypot(u, ax);
    NS[i * 3] = u; NS[i * 3 + 1] = ax; NS[i * 3 + 2] = up ? Math.max( yu, 0.009 ) : yu;
    if (up || yu > 0.006 || r >= 1) continue;                          // only the underside, not the nose's top or the lip
    P.setY(i, y + depth * sm(1, 0.12, r));                       // up into the nose: a soft bowl (a steep wall made a sharp rim)
  }
  P.needsUpdate = true; g.computeVertexNormals();
  g.setAttribute('nostril', new THREE.BufferAttribute(NS, 3));
  chainShader(skin.material, 'nostril', (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 nostril; varying vec3 vNostril;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNostril = nostril;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vNostril;')
      .replace('#include <opaque_fragment>', `{ float r = length( vNostril.xy );
        // dark also just round it and up inside: the scan's own shallow pocket there, lit, read as white specks
        float cav = smoothstep( 1.12, 0.7, r ) * smoothstep( 0.0066, 0.0045, vNostril.z );
        vec3 deep = mix( vec3( 0.12, 0.06, 0.05 ), vec3( 0.025, 0.015, 0.013 ), smoothstep( 0.75, 0.25, r ) );   // darkest deep in
        // seen edge-on (from the side) the hole is a thin sliver: a black slit there read as a cut, so it fades
        float faceOn = smoothstep( 0.05, 0.35, abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ) );
        outgoingLight *= mix( vec3( 1.0 ), deep, ${dark.toFixed(2)} * cav * mix( 0.35, 1.0, faceOn ) ); }
      #include <opaque_fragment>`);
  });
}

/**
 * Shade the ears' hollows (the concha, the scapha, the fossa): the scan's ears were lit flat, a pale melted shape. A cheap
 * occlusion: how far each vertex lies under its neighbourhood's smoothed surface (Laplacian, `iters` rings), along its normal.
 */
export function earShade(skin, lm, { strength = 1, iters = 40, c0 = 0.0001, c1 = 0.001, tint = [0.36, 0.21, 0.18] } = {}) {
  const g = skin.geometry, P = g.attributes.position, N = g.attributes.normal, n = P.count, w = new Float32Array(n);
  const inEar = (x, y, z) => { for (const t of [lm.tragus_l, lm.tragus_r]) if (Math.sign(x) === Math.sign(t[0]) && Math.abs(x) > Math.abs(t[0]) - 0.006 && Math.abs(y - t[1] - 0.006) < 0.042 && z < t[2] + 0.01 && z > t[2] - 0.055) return Math.min(1, (Math.abs(x) - Math.abs(t[0]) + 0.006) / 0.008); return 0; };
  // welded vertices of the region (UV seams split the mesh)
  const key = new Map(), wid = new Int32Array(n).fill(-1), rep = [];
  for (let i = 0; i < n; i++) {
    if (!inEar(P.getX(i), P.getY(i), P.getZ(i))) continue;
    const k = `${Math.round(P.getX(i) * 2e4)},${Math.round(P.getY(i) * 2e4)},${Math.round(P.getZ(i) * 2e4)}`;
    let v = key.get(k); if (v === undefined) { v = rep.length; key.set(k, v); rep.push(i); } wid[i] = v;
  }
  const m = rep.length, nb = Array.from({ length: m }, () => new Set()), I = g.index;
  const tri = I ? (j) => I.getX(j) : (j) => j, tc = I ? I.count : n;
  for (let j = 0; j < tc; j += 3) { const a = wid[tri(j)], b = wid[tri(j + 1)], c = wid[tri(j + 2)]; if (a < 0 || b < 0 || c < 0) continue; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  let q = new Float32Array(m * 3); const p0 = new Float32Array(m * 3);
  for (let v = 0; v < m; v++) { p0[v * 3] = P.getX(rep[v]); p0[v * 3 + 1] = P.getY(rep[v]); p0[v * 3 + 2] = P.getZ(rep[v]); }
  q.set(p0);
  for (let it = 0; it < iters; it++) {
    const r = new Float32Array(q);
    for (let v = 0; v < m; v++) { const s = nb[v]; if (!s.size) continue; let sx = 0, sy = 0, sz = 0; for (const u of s) { sx += q[u * 3]; sy += q[u * 3 + 1]; sz += q[u * 3 + 2]; } r[v * 3] = sx / s.size; r[v * 3 + 1] = sy / s.size; r[v * 3 + 2] = sz / s.size; }
    q = r;
  }
  for (let i = 0; i < n; i++) {
    const v = wid[i]; if (v < 0) continue;
    const c = (q[v * 3] - p0[v * 3]) * N.getX(i) + (q[v * 3 + 1] - p0[v * 3 + 1]) * N.getY(i) + (q[v * 3 + 2] - p0[v * 3 + 2]) * N.getZ(i);
    const s = Math.min(1, Math.max(0, (c - c0) / (c1 - c0)));
    w[i] = strength * s * s * (3 - 2 * s) * inEar(P.getX(i), P.getY(i), P.getZ(i));
  }
  g.setAttribute('earAO', new THREE.BufferAttribute(w, 1));
  const T = tint.map((v) => v.toFixed(3)).join(', ');
  chainShader(skin.material, 'earAO' + strength + iters + c0 + c1 + T, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float earAO; varying float vEarAO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEarAO = earAO;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vEarAO;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( ${T} ), vEarAO );`);
  });
}
