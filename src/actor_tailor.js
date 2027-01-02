// Leopoldovská vzbura — the cloth of the tailored bodies (blender/people/tailor.py + tailor_sew.py): clothes cut, sewn and draped
// over the man's own body, so nothing has to be corrected at run time; here they only get their materials.
//   models/bodies/meciar.glb       the pale striped suit of the 1990 rallies, the round badge on the lapel
//   models/bodies/meciar_coat.glb  the pale trench coat over it, belted
// The meshes' uv is in metres along the cloth; COLOR_0 = r: how open the place is to the light, g: distance to the nearest seam
// or edge / 3 cm, b: 1 the face of the cloth, 0 the turned-in edge, a: 1 a piece sewn on (stitched rows), 0 the body of the garment.
// The collar of the shirt and the tie's knot stay the bust's own (they were made to his neck): they ride on the chest (neck).
import * as THREE from 'three';

const TAU = Math.PI * 2, WHITE = '#c3c7cd';
const WEARS = {
  suit: { skirt: [1.0, 0.92, 0.118], cloth: { base: [158, 150, 135], stripe: [178, 171, 156], every: 0.0125, slub: 0.2, twill: 0.05, rough: 0.92, sheen: 0.25, bump: 0.5 }, trousers: null, stitch: 0.1, folds: 0.55, button: [3.6, 3.3, 2.9], tie: { base: '#2c2f3c', ring: '#5f6068', dot: '#6a5248' } },
  coat: { skirt: [0.86, 0.74, 0.12], cloth: { base: [170, 153, 122], stripe: null, every: 0.0125, slub: 0.05, twill: 0.1, rough: 0.74, sheen: 0.12, bump: 0.3 }, trousers: { base: [84, 82, 84], stripe: null, every: 0.0125, slub: 0.12, twill: 0.12, rough: 0.94, sheen: 0.1, bump: 0.5 }, stitch: 0.3, folds: 0.6, button: [2.6, 1.7, 1.1], tie: { base: '#23252f', ring: '#55525c', dot: '#5a3a3c' } },
};

/** Woven cloth, a 10 cm tile: twill, the threads' uneven thickness (slub), a woven stripe. → { map, bump } */
function weave(C, N = 1024) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; }, c = mk(), b = mk(), x = c.getContext('2d'), y = b.getContext('2d'), I = x.createImageData(N, N), H = y.createImageData(N, N);
  const line = (n) => { const a = Float32Array.from({ length: N }, () => Math.random() - 0.5); for (let it = 0; it < n; it++) for (let i = 0; i < N; i++) a[i] = (a[(i + N - 1) % N] + a[i] * 2 + a[(i + 1) % N]) / 4; return a; };
  const warp = line(1), weft = line(1), L = Array.from({ length: 32 }, () => line(40)), n = Math.round(0.1 / C.every);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const tw = Math.sin((i + j) / N * TAU * 128), sl = warp[i] * (0.7 + 3 * L[i % 32][j]) + 0.35 * weft[j] * (0.7 + 3 * L[(j + 7) % 32][i]), nz = Math.random() - 0.5, e = N / n, xs = i % e, d = Math.min(xs, e - xs);
    const st = C.stripe ? 0.75 * Math.exp(-d * d / 9) * (0.8 + 0.4 * nz) : 0, k = 1 + C.twill * tw * 0.5 + C.slub * sl + 0.07 * nz, o = (j * N + i) * 4;
    for (let q = 0; q < 3; q++) I.data[o + q] = (C.base[q] * (1 - st) + (C.stripe?.[q] ?? 0) * st) * k; I.data[o + 3] = 255;
    H.data[o] = H.data[o + 1] = H.data[o + 2] = 128 + 45 * tw * (C.twill > 0.08 ? 1 : 0.5) + 90 * C.slub * 4 * sl * 0.5 + 25 * nz; H.data[o + 3] = 255;
  }
  x.putImageData(I, 0, 0); y.putImageData(H, 0, 0);
  const T = (k, srgb) => { const t = new THREE.CanvasTexture(k); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(10); t.anisotropy = 16; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: T(c, true), bump: T(b) };
}

/** folds: { U, F } of actor.js (the creases that deepen with the joints' bend); the drape itself is in the mesh. */
function cloth(C, W, folds, legs, skirt = null) {
  const w = weave(C), m = new THREE.MeshPhysicalMaterial({ map: w.map, bumpMap: w.bump, bumpScale: C.bump, roughness: C.rough, specularIntensity: 0.3, sheen: C.sheen, sheenColor: new THREE.Color(...C.base.map((v) => v / 255)), sheenRoughness: 0.7, side: THREE.DoubleSide });
  const F0 = folds.F.replace('if (p.y > 0.95) h +=', 'if (false) h +='), F = legs ? F0 : F0.replace('if (p.y < 0.98) {', 'if (false) {');
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, folds.U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSew; varying vec4 vSew; varying vec3 vRest; varying vec2 vCloth;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vSew = aSew; vCloth = uv;');
    const K = W.skirt; if (skirt) { s.uniforms.uLegs = skirt; s.vertexShader = s.vertexShader.replace('varying vec4 vSew;', `varying vec4 vSew; uniform vec3 uLegs[6];
        // the coat's skirt lies on the trouser leg that swings into it: out of the leg along the cloth's own normal
        float outOf(vec3 p, vec3 n, vec3 a, vec3 b, float ra, float rb) { vec3 ax = b - a; float l = length(ax); ax /= l; vec3 q = p - a; float u = dot(q, ax) / l; if (u < -0.15 || u > 1.1) return 0.0;
          float r = mix(ra, rb, clamp(u, 0.0, 1.0)); q -= ax * dot(q, ax); vec3 m = n - ax * dot(n, ax); float A = max(dot(m, m), 0.25), B = dot(q, m), C = dot(q, q) - r * r; return C >= 0.0 ? 0.0 : clamp((-B + sqrt(B * B - A * C)) / A, 0.0, 0.16) * smoothstep(-0.15, 0.1, u); }`)
      .replace('#include <project_vertex>', `if (position.y < ${K[0].toFixed(3)}) { vec3 n = vec3(transformed.xz - 0.5 * (uLegs[0].xz + uLegs[3].xz), 0.0).xzy; n = normalize(n + 1e-5); float d = 0.0; for (int i = 0; i < 6; i += 3) { d = max(d, outOf(transformed, n, uLegs[i], uLegs[i + 1], ${K[2].toFixed(3)}, 0.108)); d = max(d, outOf(transformed, n, uLegs[i + 1], uLegs[i + 2], 0.108, 0.115)); } transformed += n * d * smoothstep(${K[0].toFixed(3)}, ${K[1].toFixed(3)}, position.y); }
        #include <project_vertex>`); }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vSew; varying vec2 vCloth;\n${F}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(map, vMapUv, 8.0).rgb, 0.85 * (1.0 - smoothstep(0.05, 0.13, min(distance(vRest, uA[0]), distance(vRest, uA[1])))));   // under the arm the weave is squeezed into noise
        float fH = foldH(vRest) * ${W.folds.toFixed(2)}, sD = vSew.g * 0.03, sW = fwidth(sD), sF = 1.0 - smoothstep(0.0012, 0.004, sW);
        float dash = smoothstep(0.25, 0.4, abs(fract((vCloth.x + vCloth.y) * 210.0) - 0.5) * 2.0), row = (1.0 - smoothstep(0.0004, 0.0011, abs(sD - 0.0062))) * dash * sF * vSew.a * smoothstep(0.35, 0.6, sW / max(length(fwidth(vRest)), 1e-6));
        diffuseColor.rgb *= clamp(1.0 + fH * 34.0, 0.7, 1.1) * mix(0.5, 1.0, vSew.r) * mix(0.95, 1.0, smoothstep(0.0, mix(0.007, 0.003, vSew.a), sD)) * (1.0 - ${W.stitch.toFixed(2)} * row) * mix(0.88, 1.0, vSew.b);`)
      // a turned-in edge has the normal of its cloth, whichever way its thin faces are wound
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ?', '( gl_FrontFacing || vSew.b < 0.99 ) ?') + `
        // under a raised arm the joint pulls the cloth far from its cut: its woven relief, its sheen and the carried normals are all wrong: there it is lit by its true surface
        float pit = 1.0 - smoothstep(0.05, 0.13, min(distance(vRest, uA[0]), distance(vRest, uA[1]))), strW = pit; { vec3 gN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); gN *= sign(dot(gN, vViewPosition)); normal = normalize(mix(normal, gN, 0.55 * strW)); }
        vec3 plainN = normal;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); float hh = fH * 1.3 + (-0.0005 * (1.0 - vSew.a) * (1.0 - smoothstep(0.0, 0.009, sD)) - ${(0.0008 * W.stitch).toFixed(6)} * row) * sF; vec3 R1 = cross(sy, normal), R2 = cross(normal, sx); float det = dot(sx, R1) * faceDirection;
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(hh) * R1 + dFdy(hh) * R2)); normal = vSew.b < 0.995 ? plainN : normalize(mix(plainN, normal, (1.0 - strW) * smoothstep(0.08, 0.35, abs(dot(plainN, normalize(vViewPosition)))))); }`)   // (seen edge-on, a relief there is nothing but noise)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor *= 1.0 - strW; material.specularColor *= 1.0 - 0.9 * strW;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(0.45, 1.0, vSew.r);'); };
  { const was = m.onBeforeCompile; m.onBeforeCompile = (s) => { was(s);      // the shadow is looked up 6 mm off the cloth: thin turned-in edges shaded themselves in specks
      s.vertexShader = s.vertexShader.replace('#include <shadowmap_vertex>', '#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS + NUM_SPOT_LIGHT_COORDS + NUM_POINT_LIGHT_SHADOWS > 0\nworldPosition.xyz += inverseTransformDirection(transformedNormal, viewMatrix) * 0.006;\n#endif\n#include <shadowmap_vertex>'); }; }
  m.customProgramCacheKey = () => 'tailor' + (skirt ? 'S' : '') + (legs ? 'L' : 'J') + W.stitch; m.userData.U = folds.U; return m;
}

/** Dark silk with woven medallions in staggered rows; at: where its pattern lies ('uv' on the blade, 'position.xy' on the bust's knot). */
function silk(T, at) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5, specularIntensity: 0.5, sheen: 0.4, sheenColor: '#59606e', sheenRoughness: 0.5, side: THREE.DoubleSide }), sew = at === 'uv';
  m.onBeforeCompile = (s) => { for (const k of ['base', 'ring', 'dot']) s.uniforms['uT' + k] = { value: new THREE.Color(T[k]) };
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec2 vSilk; varying float vOpen; attribute vec4 aSew; `).replace('#include <begin_vertex>', `#include <begin_vertex>\nvSilk = ${at}; vOpen = ${sew ? 'aSew.r' : '1.0'};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSilk; varying float vOpen; uniform vec3 uTbase, uTring, uTdot;').replace('#include <color_fragment>', `#include <color_fragment>
      { vec2 g = vSilk / vec2(0.025, 0.034); g.x += 0.5 * mod(floor(g.y), 2.0); vec2 q = (fract(g) - 0.5) * vec2(0.025, 0.034); float r = length(q / vec2(0.0068, 0.0098)), w = fwidth(r) + 0.05;
        float ring = smoothstep(0.78 - w, 0.78, r) * (1.0 - smoothstep(1.0, 1.0 + w, r)) + 0.7 * smoothstep(0.38 - w, 0.38, r) * (1.0 - smoothstep(0.52, 0.52 + w, r)), eye = 1.0 - smoothstep(0.2, 0.2 + w, r), rib = 0.93 + 0.07 * sin((vSilk.x + vSilk.y) * 5200.0);
        diffuseColor.rgb *= mix(mix(uTbase, uTring, 0.75 * ring), uTdot, eye) * rib * mix(0.45, 1.0, vOpen); }`); };
  m.customProgramCacheKey = () => 'tailorSilk' + at; return m;
}

/** The white badge of the Public against Violence (VPN): the V of two strokes of a brush, the left arm blue, the right one red. */
function badge() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#f1f0ea'; x.fillRect(0, 0, 512, 512);
  for (const [s, col] of [[-1, '#1c4c9c'], [1, '#c8202b']]) { const X = (v) => 256 + s * v; x.fillStyle = col; x.beginPath(); x.moveTo(X(-6), 396);      // up from the foot, the brush opening on the way
    x.bezierCurveTo(X(16), 300, X(48), 210, X(80), 134); x.quadraticCurveTo(X(112), 108, X(140), 118); x.quadraticCurveTo(X(170), 128, X(158), 160); x.bezierCurveTo(X(128), 240, X(88), 320, X(52), 388); x.quadraticCurveTo(X(24), 420, X(-6), 396); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
}

/** The points of the shirt's collar: the bust's own curl in on themselves. Below the fold (row 4 of 16) the leaf's front runs flat from the fold to a straight lower edge that ends in one clean point. */
function collarPoints(g) {
  const G = g.clone(), P = G.attributes.position, W = 97, R = 16, F = 4, N = 13, at = (r, c) => new THREE.Vector3().fromBufferAttribute(P, r * W + c); if (P.count !== W * R) return G;
  for (const [c0, d] of [[0, 1], [W - 1, -1]]) { const tip = at(R - 1, c0), end = at(R - 1, c0 + d * N), top = Array.from({ length: N }, (_, i) => at(F, c0 + d * i)); tip.z -= 0.004;
    for (let i = 0; i < N; i++) { const s = i / N, low = tip.clone().lerp(end, s); low.z += 0.007 * Math.sin(Math.PI * s);
      for (let r = F + 1; r < R; r++) { const v = (r - F) / (R - 1 - F), q = top[i].clone().lerp(low, v); q.z += 0.0035 * Math.sin(Math.PI * v); P.setXYZ(r * W + c0 + d * i, q.x, q.y, q.z); } } }
  P.needsUpdate = true; G.computeVertexNormals(); return G;
}

/** The tie's knot: a full, smooth wedge where the bust's own sits. */
function knot(g) {
  const P = g.attributes.position; g.computeBoundingBox(); const { min, max } = g.boundingBox, R = 14, C = 18, p = [], ix = [], y1 = max.y, y0 = min.y - 0.003;
  const face = (y) => { let z = -9; for (let i = 0; i < P.count; i++) if (Math.abs(P.getY(i) - y) < 0.006) z = Math.max(z, P.getZ(i)); return z > -9 ? z : max.z; }, zt = face(y1 - 0.003), zb = face(min.y + 0.002);
  for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) { const v = r / R, a = (c / C - 0.5) * Math.PI, half = 0.0128 + 0.0068 * Math.pow(1 - v, 0.8) - 0.0022 * Math.exp(-v * 14), roll = 0.006 * Math.exp(-v * 9) + 0.003 * Math.exp(-(1 - v) * 12);
    p.push(Math.sin(a) * half, y1 + (y0 - y1) * v - 0.0018 * Math.cos(a) * (1 - v), zt + (zb - zt) * v - 0.009 + Math.cos(a) * 0.0105 - roll); if (r < R && c < C) { const q = r * (C + 1) + c; ix.push(q, q + C + 1, q + 1, q + 1, q + C + 1, q + C + 2); } }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setIndex(ix); G.computeVertexNormals(); return G;
}

/** Dresses the body's meshes. old: the bust's own suit (its collar and knot are taken over). → { wool, neck, button, legs }; legs: the skirt of the jacket or the coat needs both legs' hip, knee, ankle in body space (uniform, 6 points); neck: a group to be set to the chest's matrix (bust space → body space) */
export function dress(wear, meshes, old, folds) {
  const W = WEARS[wear], legs = { value: Array.from({ length: 6 }, () => new THREE.Vector3()) }, T = wear === 'coat' ? cloth(W.trousers, { ...W, stitch: 0 }, folds, true) : null;
  for (const m of Object.values(meshes)) { const g = m.geometry; if (g.attributes.color && m !== meshes.Buttons) { g.setAttribute('aSew', g.attributes.color); g.deleteAttribute('color'); } }
  meshes.Jacket.material = cloth(W.cloth, W, folds, false, legs); meshes.Trousers.material = T ?? cloth(W.cloth, W, folds, true);
  const linen = new THREE.MeshPhysicalMaterial({ color: WHITE, roughness: 0.95, specularIntensity: 0.12, side: THREE.DoubleSide });
  linen.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSew; varying float vOpen;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpen = aSew.r;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOpen;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.5, 1.0, vOpen);'); };
  linen.customProgramCacheKey = () => 'tailorLinen'; meshes.Shirt.material = linen; meshes.Tie.material = silk(W.tie, 'uv'); if (meshes.Badge) meshes.Badge.material = badge();
  // the shirt's band behind the knot, between the points of the collar: up to the collar's top edge (its first row of 97)
  const C = old.getObjectByName('Collar').geometry.attributes.position, p = [], ix = [], M = 40, ZC = -0.064; let H = 6;
  for (let j = 0; j <= H; j++) for (let i = 0; i <= M; i++) { const a = (i / M - 0.5) * 3.6; let y = 0, r = 0, best = 9; for (let k = 0; k < 97; k++) { const x = C.getX(k), z = C.getZ(k) - ZC, d = Math.abs(Math.atan2(x, z) - a); if (d < best) { best = d; y = C.getY(k); r = Math.hypot(x, z); } }
    const v = j / H; r += 0.0005 + 0.012 * v * v * Math.max(0, Math.cos(a)) ** 2; p.push(Math.sin(a) * r, y - 0.002 - 0.05 * v, ZC + Math.cos(a) * r); if (j < H && i < M) { const q = j * (M + 1) + i; ix.push(q, q + M + 1, q + 1, q + 1, q + M + 1, q + M + 2); } }
  const band = new THREE.BufferGeometry(); band.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); band.setAttribute('aSew', new THREE.Float32BufferAttribute(new Float32Array(p.length / 3 * 4).fill(0.8), 4)); band.setIndex(ix); band.computeVertexNormals();
  const bandM = new THREE.Mesh(band, linen); bandM.name = 'ShirtBand'; bandM.receiveShadow = true;
  const neck = new THREE.Group(); neck.name = 'NeckLinen'; neck.matrixAutoUpdate = false; neck.add(bandM);
  for (const n of ['Collar', 'NeckBand', 'CollarStand', 'TieKnot']) { const o = old.getObjectByName(n); if (!o) continue; neck.add(o); o.castShadow = o.receiveShadow = true;
    if (n === 'TieKnot') o.geometry = knot(o.geometry); if (n === 'Collar') o.geometry = collarPoints(o.geometry);
    if (n === 'TieKnot') o.material = silk(W.tie, 'position.xy'); else { o.material = o.material.clone(); o.material.color.set(WHITE); } }
  return { wool: meshes.Trousers.material, legs, neck, button: new THREE.Color(...W.button) };
}
