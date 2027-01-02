// Kanál K-7 — the render pipeline and the texture baker.
//   1. a planar mirror (y = water level) rendered from the reflected camera; wet floors and the water sample it with
//      vertically smeared taps → the long streaky reflections of lamps on wet concrete
//   2. the scene into a HDR multisampled target with a depth texture
//   3. volumetric in-scatter, ray-marched at half resolution against that depth (flashlight cone, caged lamps,
//      light falling through the street drains with the grate's bars, a low mist over the water)
//   4. composite → bloom → the lens: the gas mask's soft dark rim, condensation that blurs and glows, droplets,
//      chromatic fringe, barrel distortion, ACES grade, grain
// Textures are baked on the GPU from tileable noise (GLSL) into mip-mapped render targets: albedo, normal, ORM.
import * as THREE from 'three';
import { lawful } from './hand_rules.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  float a = hash12(mod(i, per)), b = hash12(mod(i + vec2(1., 0.), per)), c = hash12(mod(i + vec2(0., 1.), per)), d = hash12(mod(i + vec2(1., 1.), per));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p, vec2 per, int oct){ float s = 0., a = .5, n = 0.; for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * vnoise(p, per); n += a; p *= 2.; per *= 2.; a *= .5; } return s / n; }
float cells(vec2 p, vec2 per){   // distance to the nearest jittered point (aggregate, pits)
  vec2 i = floor(p), f = fract(p); float d = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 o = vec2(hash12(mod(i + g, per)), hash12(mod(i + g, per) + 17.3));
    d = min(d, length(g + o - f));
  }
  return d;
}
`;

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

// One material set (albedo, normal, ORM) from GLSL defining H(uv) height, ALB(uv) linear albedo, ROUGH(uv), AO(uv).
export function bakeSet(renderer, w, h, glsl, normalStrength = 3) {
  const mk = (type) => {
    const rt = new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    rt.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return rt;
  };
  const run = (rt, main) => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `varying vec2 vUv; uniform vec2 res;\n${NOISE}\n${glsl}\n${main}`, uniforms: { res: { value: new THREE.Vector2(w, h) } } });
    const q = new FullScreenQuad(m);
    renderer.setRenderTarget(rt); q.render(renderer); renderer.setRenderTarget(null);
    m.dispose(); q.dispose();
    return rt.texture;
  };
  const alb = run(mk(THREE.HalfFloatType), 'void main(){ gl_FragColor = vec4(ALB(vUv), 1.); }');
  const nrm = run(mk(THREE.UnsignedByteType), `void main(){
    vec2 e = 1. / res;
    float l = H(vUv - vec2(e.x, 0.)), r = H(vUv + vec2(e.x, 0.)), d = H(vUv - vec2(0., e.y)), u = H(vUv + vec2(0., e.y));
    vec3 n = normalize(vec3((l - r) * ${normalStrength.toFixed(3)} * res.x / 1024., (d - u) * ${normalStrength.toFixed(3)} * res.y / 1024., 1.));
    gl_FragColor = vec4(n * .5 + .5, 1.); }`);
  const orm = run(mk(THREE.UnsignedByteType), 'void main(){ gl_FragColor = vec4(AO(vUv), ROUGH(vUv), 0., 1.); }');
  return { alb, nrm, orm };
}
export function bakeNormal(renderer, w, h, glsl, normalStrength = 3) {
  return bakeSet(renderer, w, h, glsl + '\nvec3 ALB(vec2 uv){ return vec3(0.); } float ROUGH(vec2 uv){ return 0.; } float AO(vec2 uv){ return 1.; }', normalStrength).nrm;
}

/* ───────────── Mirror ───────────── */
export function createMirror(renderer, mobile = false) {
  const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
  const cam = new THREE.PerspectiveCamera();
  const uniforms = { tMirror: { value: rt.texture }, mirrorMatrix: { value: new THREE.Matrix4() }, boilerHeat: { value: 0 } };
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  const N = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), cp = new THREE.Vector3(), view = new THREE.Vector3(), look = new THREE.Vector3(), tgt = new THREE.Vector3(), rot = new THREE.Matrix4();
  return {
    rt, cam, uniforms, height: 0,
    setSize(w, h) {
      const k = mobile ? 0.25 : 0.35;
      rt.setSize(Math.max(1, Math.floor(w * k)), Math.max(1, Math.floor(h * k)));
    },
    render(scene, camera, updateNow = true) {
      P.set(0, this.height, 0);
      cp.setFromMatrixPosition(camera.matrixWorld);
      view.subVectors(P, cp); view.x = 0; view.z = 0;
      if (cp.y < this.height) return;
      view.set(cp.x, 2 * this.height - cp.y, cp.z);
      rot.extractRotation(camera.matrixWorld);
      look.set(0, 0, -1).applyMatrix4(rot).add(cp);
      tgt.set(look.x, 2 * this.height - look.y, look.z);
      cam.position.copy(view);
      cam.up.set(0, 1, 0).applyMatrix4(rot).reflect(N);
      cam.lookAt(tgt);
      cam.far = camera.far; cam.near = camera.near;
      cam.updateMatrixWorld();
      cam.projectionMatrix.copy(camera.projectionMatrix);
      uniforms.mirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
      if (!updateNow) return;
      plane.setFromNormalAndCoplanarPoint(N, P).applyMatrix4(cam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const pm = cam.projectionMatrix.elements;
      q.x = (Math.sign(clip.x) + pm[8]) / pm[0]; q.y = (Math.sign(clip.y) + pm[9]) / pm[5]; q.z = -1; q.w = (1 + pm[10]) / pm[14];
      clip.multiplyScalar(2 / clip.dot(q));
      pm[2] = clip.x; pm[6] = clip.y; pm[10] = clip.z + 1 - 0.003; pm[14] = clip.w;
      cam.layers.set(0); cam.layers.enable(1);     // layer 2 = the floors and the water themselves
      const prev = renderer.getRenderTarget();
      const prevShadow = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;       // nikdy neprekresľuj shadow mapy počas zrkadlového passu
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
      renderer.shadowMap.autoUpdate = prevShadow;
      renderer.setRenderTarget(prev);
    },
  };
}
// Make a standard material sample the mirror: water (always mirror-like) or wet floor (where roughness is low).
export function addMirror(mat, mirror, { water = false, strength = 1 } = {}) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tMirror = mirror.uniforms.tMirror; sh.uniforms.mirrorMatrix = mirror.uniforms.mirrorMatrix;
    sh.uniforms.boilerHeat = mirror.uniforms.boilerHeat;
    sh.uniforms.mirrorStrength = { value: strength };
    sh.vertexShader = 'uniform mat4 mirrorMatrix;\nvarying vec4 vMirror;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvMirror = mirrorMatrix * (modelMatrix * vec4(transformed, 1.0));');
    sh.fragmentShader = 'uniform sampler2D tMirror;\nuniform float mirrorStrength, boilerHeat;\nvarying vec4 vMirror;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
    {
      float wet = ${water ? '1.0' : '1.0 - smoothstep(0.04, 0.42, roughnessFactor)'};
      vec2 pert = (normal - nonPerturbedNormal).xy;
      float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      float graz = 1.0 - ndv;
      vec2 muv = vMirror.xy / vMirror.w + pert * ${water ? 'mix(0.038, 0.068, graz)' : '0.03'};
      float st = ${water ? 'mix(0.0028, 0.0092, graz * graz)' : 'mix(0.0024, 0.021, clamp(roughnessFactor * 2.4, 0., 1.))'};
      vec3 refl = vec3(0.); float ws = 0.;
      for (int i = -4; i <= 4; i++) { float w = exp(-float(i * i) / ${water ? '9.0' : '7.5'}); refl += texture2D(tMirror, muv + vec2(pert.x * ${water ? '0.008' : '0.005'} * float(i), float(i) * st)).rgb * w; ws += w; }
      refl = min(refl / ws, vec3(32.));
      ${water ? 'float specBoost = 1.0 + 0.28 * smoothstep(0.9, 4.5, dot(refl, vec3(0.33))); refl = refl * specBoost + vec3(0.11, 0.048, 0.016) * boilerHeat * (0.35 + 0.65 * graz);' : ''}
      float fres = ${water ? '0.03 + 0.95 * pow(graz, 4.5)' : '0.04 + 0.95 * pow(graz, 4.0)'};
      outgoingLight = mix(outgoingLight, refl * ${water ? '0.94' : '0.85'}, clamp(fres * wet * mirrorStrength, 0.0, 1.0));
    }
    #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => (water ? 'mirror-water' : 'mirror-wet');
  mat.needsUpdate = true;
}

/* ───────────── Volumetrics, composite, lens ───────────── */
const VOL_FRAG = /* glsl */`
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 projInv, camWorld;
uniform vec3 camPos;
uniform float time, density, mist, mistY, maxDist, boilerHeat;
uniform vec3 spotPos[2], spotDir[2], spotCol[2]; uniform vec2 spotCos[2];
uniform vec3 lampPos[6], lampCol[6];
uniform vec4 beam[4]; uniform vec3 beamCol[4]; uniform vec2 beamDir[4];
uniform float gas; uniform vec4 jet[4];
uniform highp sampler3D tN;
float n3(vec3 p){ return texture(tN, p / 32.).r; }          // smooth value noise, a 32³ lattice baked once
float hg(float c, float g){ float g2 = g * g; return (1. - g2) / (12.566 * pow(1. + g2 - 2. * g * c, 1.5)); }
void main(){
  float z = texture2D(tDepth, vUv).x;
  vec4 v = projInv * vec4(vUv * 2. - 1., z * 2. - 1., 1.); v /= v.w;
  vec3 wp = (camWorld * vec4(v.xyz, 1.)).xyz;
  vec3 rd = wp - camPos; float L = length(rd); rd /= L; L = min(L, maxDist);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  const int N = VOL_STEPS; float dt = L / float(N);
  vec3 acc = vec3(0.); float T = 1.;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + jit) * dt; vec3 p = camPos + rd * t;
    float swirl = n3(p * 0.72 + vec3(time * 0.04, time * 0.06, -time * 0.09)) * n3(p * 2.25 - vec3(time * 0.03, time * 0.14, 0.));
    float steam = (mist * 0.42 + boilerHeat * 0.24) * exp(-max(p.y - mistY, 0.) * mix(2.1, 1.35, boilerHeat)) * smoothstep(0.38, 0.85, n3(p * vec3(1.1, 0.85, 1.1) + vec3(time * 0.06, -time * (0.16 + 0.14 * boilerHeat), -time * 0.05)));
    float d = density * (0.35 + 1.4 * swirl)
            + mist * exp(-max(p.y - mistY, 0.) * 4.8) * (0.4 + 0.92 * n3(p * vec3(1.2, 3., 1.2) + vec3(time * 0.15, 0., time * 0.05)))
            + steam;
    if (gas > 0.001) {       // cold vapour: banks rolling along the crown and the floor, thicker where a hose blows
      float n = n3(p * vec3(0.9, 1.6, 0.9) + vec3(time * 0.22, -time * 0.06, time * 0.17));
      d += gas * 0.22 * smoothstep(0.25, 0.85, n);
      for (int k = 0; k < 4; k++) {
        if (abs(p.x - jet[k].x) + abs(p.z - jet[k].z) > 1.2) continue;
        vec3 q = p - jet[k].xyz; float down = max(-q.y, 0.);
        float w = 0.05 + down * 0.35; float r2 = dot(q.xz, q.xz) / (w * w);
        d += jet[k].w * 7. * exp(-r2) * step(q.y, 0.02) * exp(-down * 1.2) * (0.35 + 1.1 * n3(vec3(q.x * 9., q.y * 5. + time * 9., q.z * 9.)));
      }
    }
    vec3 li = vec3(1.0, 0.56, 0.24) * boilerHeat * (0.018 + 0.075 * steam);
    for (int k = 0; k < 2; k++) {
      vec3 l = p - spotPos[k]; float dl = length(l); vec3 ld = l / max(dl, 1e-3);
      float cone = dot(ld, spotDir[k]);
      float s = smoothstep(spotCos[k].x, spotCos[k].y, cone);
      float core = smoothstep(spotCos[k].y * 0.985, 0.996, cone);
      float ph = mix(hg(dot(rd, ld), 0.66), hg(dot(rd, ld), 0.2), 0.28);
      vec3 tint = mix(vec3(0.92, 0.97, 1.04), vec3(1.06, 0.98, 0.88), core);
      li += spotCol[k] * tint * s / (dl * dl + 1.15) * ph * smoothstep(0.22, 1.15, dl);
    }
    for (int k = 0; k < 6; k++) {
      vec3 l = p - lampPos[k]; float d2 = dot(l, l);
      li += lampCol[k] / (d2 + 0.08) * hg(dot(rd, l * inversesqrt(d2 + 1e-4)), 0.35) * smoothstep(196., 64., d2);
    }
    for (int k = 0; k < 4; k++) {   // light through a drain grate, straight down, slats along beamDir
      vec2 q = p.xz - beam[k].xy; float r = length(q);
      float bars = smoothstep(0.25, 0.6, abs(fract(dot(q, beamDir[k]) * 9.) - 0.5) * 2.);
      bars = mix(bars, 0.55, smoothstep(2.5, 8.0, t) * smoothstep(0.03, 0.12, dt));   // far off the 11 cm slats are finer than the march step: a dotted grid, so let them blur into an even shaft
      float s = smoothstep(beam[k].w, beam[k].w * 0.55, r) * step(p.y, beam[k].z) * bars;
      li += beamCol[k] * s * (0.25 + 0.75 * smoothstep(-0.3, beam[k].z, p.y));
    }
    acc += T * d * li * dt;
    T *= exp(-d * dt * 0.6);
  }
  gl_FragColor = vec4(acc, 1.);
}`;

const COMP_FRAG = /* glsl */`
varying vec2 vUv;
uniform sampler2D tScene, tVol; uniform vec2 volTexel;
void main(){
  vec3 c = texture2D(tScene, vUv).rgb;
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.);
  c = min(c, vec3(48.));                 // a mirror-smooth texel under a strong light overflows half float
  vec3 v = vec3(0.); float ws = 0.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { float w = exp(-float(x * x + y * y) / 3.2); v += texture2D(tVol, vUv + vec2(x, y) * volTexel).rgb * w; ws += w; }   // 5×5: the 3×3 left the march's dither as a dotted grid in the light shafts
  v /= ws; if (any(isnan(v))) v = vec3(0.);
  gl_FragColor = vec4(c + min(v, vec3(20.)), 1.);
}`;

const LENS_FRAG = /* glsl */`
varying vec2 vUv;
uniform sampler2D tHDR, tDrops; uniform vec2 texel;
uniform float tox, stress, heat, aspect, time, exposure, maskAmt, fog, drops, flash, fade, distort;
uniform vec3 fadeCol;
${NOISE}
vec3 ACES(vec3 x){
  // ACES Fitted (Stephen Hill / BakingLab RRT+ODT approximation) — filmic highlight roll-off without harsh clipping
  mat3 m1 = mat3(
    0.59719, 0.07600, 0.02840,
    0.35458, 0.90834, 0.13383,
    0.04823, 0.01566, 0.83777
  );
  mat3 m2 = mat3(
     1.60475, -0.10208, -0.00327,
    -0.53108,  1.10813, -0.07276,
    -0.07367, -0.00605,  1.07602
  );
  vec3 v = m1 * x;
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(m2 * (a / b), 0., 1.);
}
vec3 blurAt(vec2 uv, float lod){
  vec2 o = texel * exp2(lod) * 0.9; vec3 s = vec3(0.);
  s += textureLod(tHDR, uv, lod).rgb * 0.24;
  s += textureLod(tHDR, uv + vec2( o.x, 0.), lod).rgb * 0.12; s += textureLod(tHDR, uv + vec2(-o.x, 0.), lod).rgb * 0.12;
  s += textureLod(tHDR, uv + vec2(0.,  o.y), lod).rgb * 0.12; s += textureLod(tHDR, uv + vec2(0., -o.y), lod).rgb * 0.12;
  s += textureLod(tHDR, uv + o * 0.7, lod).rgb * 0.07; s += textureLod(tHDR, uv - o * 0.7, lod).rgb * 0.07;
  s += textureLod(tHDR, uv + vec2(o.x, -o.y) * 0.7, lod).rgb * 0.07; s += textureLod(tHDR, uv + vec2(-o.x, o.y) * 0.7, lod).rgb * 0.07;
  return s;
}
float smax(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0., 1.); return mix(a, b, h) + k * h * (1. - h); }
// the mask's window as seen from inside: a wide soft oval, the nose cup's dome at the bottom centre, the brow between
// the eyepieces at the top; > 0 = rubber
float maskSDF(vec2 p){
  float d = length(p / vec2(0.9, 0.55)) - 1.;
  d = smax(d, -(length((p - vec2(0., -0.66)) / vec2(1.15, 1.)) - 0.3), 0.14);    // nose cup / valve
  d = smax(d, -(length((p - vec2(0., 0.64)) / vec2(1.7, 1.)) - 0.17), 0.14);     // brow between the eyepieces
  d = smax(d, (abs(p.x) - 0.86) * 1.4 + abs(p.y) * 0.5, 0.12);
  return d * 0.8;
}
void main(){
  vec2 c = vUv - 0.5;
  vec2 p = c * vec2(aspect, 1.);
  float r = length(p), r2 = dot(p, p);
  float edgeLens = smoothstep(0.32, 0.92, r) * maskAmt;
  float glassBend = 0.06 * r2 - 0.012 + edgeLens * (0.028 + 0.016 * stress + 0.012 * fog);
  vec2 uv = 0.5 + c * (1. - distort * glassBend);
  if (heat > 0.02) {
    float sh1 = sin(vUv.y * 44. - time * 5.4 + vUv.x * 13.);
    float sh2 = cos(vUv.x * 31. + time * 3.3 - vUv.y * 19.);
    uv += vec2(sh1 * 0.65, sh2 * 0.45) * 0.0017 * heat * (0.45 + 0.55 * smoothstep(0.0, 0.85, vUv.y));
  }
  float md = maskSDF(p) * maskAmt + (1. - maskAmt) * -1.;
  float rim = smoothstep(-0.3, 0.05, md);                       // near the rubber: out of focus
  // condensation: forms low and at the edges first, a patchy film
  float fn = maskAmt > 0.01 ? fbm(vUv * vec2(aspect, 1.) * 4. + vec2(0., time * 0.01), vec2(999.), 4) : 0.5;
  float where = 0.55 + 0.6 * smoothstep(0.1, -0.5, p.y) + 0.5 * rim - 0.25 * smoothstep(0.5, 0.0, length(p - vec2(0., 0.08)));
  float fm = clamp((fog * 1.45 * where - 0.18 + (fn - 0.5) * 0.7) * 1.6, 0., 1.) * maskAmt;
  // droplets refract
  // choking: the picture swims, doubles and closes in with the pulse
  float pulse = 0.5 + 0.5 * sin(time * 7.5);
  uv += tox * 0.012 * vec2(sin(time * 1.7 + p.y * 3.), cos(time * 1.3 + p.x * 2.5));
  vec4 dr = texture2D(tDrops, vUv * vec2(aspect, 1.) * 0.9);
  float dm = dr.b * smoothstep(0.0, 0.4, drops * (0.6 + where * 0.5)) * maskAmt;
  uv += (dr.xy - 0.5) * 0.045 * dm;
  float lod = max(max(rim * 4.2, fm * 5.2), tox * (2.2 + 1.2 * pulse) * smoothstep(0.1, 0.6, length(p) + tox * 0.4));
  vec3 col;
  float ca = (0.0008 + 0.0065 * edgeLens + 0.011 * rim + edgeLens * (0.0045 * stress + 0.0035 * fm)) * maskAmt + 0.0008;
  float soft = smoothstep(0.2, 0.7, lod);          // in focus: three taps with the fringe; out of focus: one wide blur
  col = vec3(0.);
  if (soft < 1.) { float l = min(lod, 0.7); col = vec3(textureLod(tHDR, uv + c * ca, l).r, textureLod(tHDR, uv, l).g, textureLod(tHDR, uv - c * ca, l).b); }
  if (soft > 0.) {
    vec3 bcol = blurAt(uv, lod);
    if (edgeLens > 0.05) {
      bcol.r = mix(bcol.r, textureLod(tHDR, uv + c * ca * 1.15, lod).r, edgeLens * 0.45);
      bcol.b = mix(bcol.b, textureLod(tHDR, uv - c * ca * 1.15, lod).b, edgeLens * 0.45);
    }
    col = mix(col, bcol, soft);
  }
  if (tox > 0.01) col = mix(col, blurAt(uv + vec2(0.03 * tox, 0.006), lod + 0.5), 0.45 * tox);
  // the film scatters light: a milky veil that glows where it is bright + faint visor micro-smudge under strong glare
  vec3 glow = textureLod(tHDR, uv, 6.5).rgb + textureLod(tHDR, uv, 5.).rgb * 0.5;
  float smudge = maskAmt > 0.01 ? smoothstep(0.45, 0.88, fbm(vUv * vec2(aspect, 1.) * 7.5 + 2.3, vec2(999.), 3)) : 0.;
  col = mix(col, col * 0.58 + glow * 0.78 + vec3(0.0045, 0.005, 0.0058), fm * 0.82);
  col += glow * (dm * 0.14 + smudge * 0.045 * maskAmt);
  // the rubber: almost black, a faint sheen of whatever light is in front
  float m = smoothstep(-0.1, 0.12, md) * maskAmt;
  float edgeSheen = smoothstep(-0.16, -0.02, md) * (1. - smoothstep(-0.02, 0.08, md)) * maskAmt;
  col = mix(col, glow * vec3(0.055, 0.06, 0.055) + vec3(0.0018), m * 0.985);
  col += glow * vec3(0.08, 0.09, 0.095) * edgeSheen * 0.35;
  col *= 1. - smoothstep(0.75 - 0.6 * tox, 1.05 - 0.45 * tox, length(p * vec2(0.8, 1.2)) + 0.06 * pulse * tox) * step(0.01, tox);
  if (stress > 0.01) {
    float hp = 0.5 + 0.5 * sin(time * (6.2 + 4.0 * stress));
    float edge = smoothstep(0.38, 1.05, length(p * vec2(0.85, 1.15))) * stress * (0.45 + 0.55 * hp);
    col = mix(col, col * vec3(0.78, 0.42, 0.38) + vec3(0.06, 0.008, 0.006), clamp(edge * 0.72, 0., 0.65));
  }
  if (heat > 0.02) col += vec3(0.014, 0.0055, 0.0015) * heat * smoothstep(0.22, 1.05, r);
  // 1-pass multi-mip HDR bloom (nahrádza 17-passový UnrealBloomPass bez straty filmovej žiary)
  vec2 bo = texel * 6.0;
  vec3 b1 = (textureLod(tHDR, uv + vec2(bo.x, 0.), 2.6).rgb + textureLod(tHDR, uv - vec2(bo.x, 0.), 2.6).rgb
           + textureLod(tHDR, uv + vec2(0., bo.y), 2.6).rgb + textureLod(tHDR, uv - vec2(0., bo.y), 2.6).rgb) * 0.25;
  vec3 b2 = textureLod(tHDR, uv, 4.4).rgb;
  vec3 b3 = textureLod(tHDR, uv, 6.2).rgb;
  vec3 hdrBloom = max(b1 - vec3(1.0), 0.0) * 0.16 + max(b2 - vec3(0.85), 0.0) * 0.14 + max(b3 - vec3(0.75), 0.0) * 0.1;
  col += min(hdrBloom, vec3(4.0));
  // grade
  col *= exposure * (1. + flash);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col * vec3(0.9, 0.99, 1.1), smoothstep(0.22, 0.0, lum) * 0.55);     // cool steel shadows
  col = mix(col, col * vec3(1.07, 1.0, 0.91), smoothstep(0.28, 1.6, lum) * 0.42);    // warm tungsten/sodium highlights
  col = ACES(col);
  col *= 1. - 0.26 * smoothstep(0.28, 1.18, length(p * vec2(0.8, 1.05)));            // optical vignette
  col = pow(col, vec3(1. / 2.2));
  float g1 = hash12(gl_FragCoord.xy + fract(time * 13.37) * 197.3);
  float g2 = hash12(gl_FragCoord.xy * 1.37 + fract(time * 17.91) * 311.7 + 41.2);
  float grain = (g1 + g2 - 1.0);                  // TPDF mikro-grain proti 8-bit bandingu v tme a kuželi baterky
  col += grain * 0.0145 * (1. - col * 0.72);
  col = mix(col, fadeCol, fade);
  gl_FragColor = vec4(col, 1.);
}`;

export function createPipeline(renderer, scene, camera, { mobile = false } = {}) {
  const S = { w: 1, h: 1, mobile, volSteps: mobile ? 10 : 14, frame: 0 };
  const rtScene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: mobile ? 0 : 2 });
  rtScene.depthTexture = new THREE.DepthTexture(1, 1); rtScene.depthTexture.type = THREE.UnsignedIntType;
  const rtVol = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const rtHDR = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const mirror = createMirror(renderer, mobile);
  const arr = (n, f) => Array.from({ length: n }, f);
  const nd = new Uint8Array(64 * 64 * 64), lat = new Float32Array(32768).map(() => Math.random());      // two samples per cell with a smooth ramp in between
  { const L = (x, y, z) => lat[(x & 31) + ((y & 31) << 5) + ((z & 31) << 10)]; let n = 0;
    for (let z = 0; z < 64; z++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const i = x >> 1, j = y >> 1, k = z >> 1, a = (x & 1) / 2, b = (y & 1) / 2, c = (z & 1) / 2; let v = 0;
      for (let q = 0; q < 8; q++) { const u = q & 1, w = (q >> 1) & 1, t = q >> 2; v += L(i + u, j + w, k + t) * (u ? a : 1 - a) * (w ? b : 1 - b) * (t ? c : 1 - c); } nd[n++] = v * 255; } }
  const tN = new THREE.Data3DTexture(nd, 64, 64, 64); tN.format = THREE.RedFormat; tN.minFilter = tN.magFilter = THREE.LinearFilter; tN.wrapS = tN.wrapT = tN.wrapR = THREE.RepeatWrapping; tN.unpackAlignment = 1; tN.needsUpdate = true;
  const volU = {
    tN: { value: tN },
    tDepth: { value: rtScene.depthTexture }, projInv: { value: new THREE.Matrix4() }, camWorld: { value: new THREE.Matrix4() }, camPos: { value: new THREE.Vector3() },
    time: { value: 0 }, density: { value: 0.05 }, mist: { value: 0.0 }, mistY: { value: 0 }, maxDist: { value: 28 }, boilerHeat: { value: 0 },
    spotPos: { value: arr(2, () => new THREE.Vector3()) }, spotDir: { value: arr(2, () => new THREE.Vector3(0, -1, 0)) }, spotCol: { value: arr(2, () => new THREE.Vector3()) }, spotCos: { value: arr(2, () => new THREE.Vector2(0.9, 0.95)) },
    lampPos: { value: arr(6, () => new THREE.Vector3(0, -99, 0)) }, lampCol: { value: arr(6, () => new THREE.Vector3()) },
    gas: { value: 0 }, jet: { value: arr(4, () => new THREE.Vector4(0, -99, 0, 0)) },
    beam: { value: arr(4, () => new THREE.Vector4(0, 0, -99, 0.01)) }, beamCol: { value: arr(4, () => new THREE.Vector3()) }, beamDir: { value: arr(4, () => new THREE.Vector2(1, 0)) },
  };
  const volQ = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `#define VOL_STEPS ${S.volSteps}\n` + VOL_FRAG, uniforms: volU }));
  const compU = { tScene: { value: rtScene.texture }, tVol: { value: rtVol.texture }, volTexel: { value: new THREE.Vector2() } };
  const compQ = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: COMP_FRAG, uniforms: compU }));
  const lensU = {
    tHDR: { value: rtHDR.texture }, tDrops: { value: dropsTexture() }, texel: { value: new THREE.Vector2() }, aspect: { value: 1 }, time: { value: 0 },
    exposure: { value: 1.2 }, maskAmt: { value: 0 }, tox: { value: 0 }, stress: { value: 0 }, heat: { value: 0 }, fog: { value: 0 }, drops: { value: 0 }, flash: { value: 0 }, fade: { value: 1 }, fadeCol: { value: new THREE.Color(0, 0, 0) }, distort: { value: 1 },
  };
  const lensQ = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: LENS_FRAG, uniforms: lensU }));
  const bloom = { strength: 0.4, radius: 0.6, threshold: 1.0 };
  function setSize(w, h) {
    const pr = renderer.getPixelRatio(); const W = Math.max(1, Math.floor(w * pr)), H = Math.max(1, Math.floor(h * pr));
    const vDiv = mobile ? 4 : 3;
    S.w = W; S.h = H;
    rtScene.setSize(W, H); rtHDR.setSize(W, H); rtVol.setSize(Math.ceil(W / vDiv), Math.ceil(H / vDiv)); mirror.setSize(W, H);
    compU.volTexel.value.set(vDiv / W, vDiv / H); lensU.texel.value.set(1 / W, 1 / H); lensU.aspect.value = W / H;
  }
  renderer.info.autoReset = false;
  const gl = renderer.getContext();
  const timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const dbgExt = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = String((dbgExt ? gl.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || 'WebGL');
  const gpuQ = [];
  const stats = { sceneCalls: 0, sceneTris: 0, totalCalls: 0, totalTris: 0, gpuMs: null, gpuName };
  function pollGpu() {
    if (!timerExt || !gpuQ.length) return;
    const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT);
    while (gpuQ.length) {
      const q = gpuQ[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      gpuQ.shift();
      if (!disjoint) {
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
        if (ns > 0) stats.gpuMs = stats.gpuMs == null ? ns / 1e6 : stats.gpuMs * 0.8 + (ns / 1e6) * 0.2;
      }
      gl.deleteQuery(q);
    }
  }
  function render(t) {
    pollGpu();
    let q = null;
    if (timerExt && gpuQ.length < 4) { q = gl.createQuery(); gl.beginQuery(timerExt.TIME_ELAPSED_EXT, q); }
    renderer.info.reset();
    const doMirror = (S.frame % (mobile ? 3 : 2)) === 0;
    S.frame++;
    const back = lawful(scene, camera);      // no wrist is ever drawn bent further than a man's goes
    mirror.render(scene, camera, doMirror);
    const c0 = renderer.info.render.calls, t0 = renderer.info.render.triangles;
    renderer.setRenderTarget(rtScene); renderer.clear(); renderer.render(scene, camera); back();
    stats.sceneCalls = renderer.info.render.calls - c0;
    stats.sceneTris = renderer.info.render.triangles - t0;
    volU.projInv.value.copy(camera.projectionMatrixInverse); volU.camWorld.value.copy(camera.matrixWorld);
    volU.camPos.value.setFromMatrixPosition(camera.matrixWorld); volU.time.value = t;
    renderer.setRenderTarget(rtVol); volQ.render(renderer);
    renderer.setRenderTarget(rtHDR); compQ.render(renderer);
    lensU.time.value = t;
    renderer.setRenderTarget(null); lensQ.render(renderer);
    if (q) { gl.endQuery(timerExt.TIME_ELAPSED_EXT); gpuQ.push(q); }
    stats.totalCalls = renderer.info.render.calls;
    stats.totalTris = renderer.info.render.triangles;
  }
  return { setSize, render, quads: { volQ, compQ, lensQ }, mirror, vol: volU, lens: lensU, bloom, stats };
}

// condensate beads: RG = refraction offset (a little lens per drop), B = coverage
function dropsTexture() {
  const N = 1024, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(128,128,0)'; g.fillRect(0, 0, N, N);
  let s = 3; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 700; k++) {
    const x = r() * N, y = r() * N, rad = 1.5 + r() ** 3 * 14;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    // offset points away from the centre: red = +x, green = +y
    for (let i = 0; i <= 8; i++) {
      const t = i / 8; gr.addColorStop(t, `rgb(${128 | 0},${128 | 0},${t < 0.95 ? 255 : 0})`);
    }
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    // lens shape: a horizontal and a vertical gradient across the bead
    const gx = g.createLinearGradient(x - rad, y, x + rad, y); gx.addColorStop(0, 'rgba(40,128,255,1)'); gx.addColorStop(1, 'rgba(216,128,255,1)');
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.0; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.save(); g.beginPath(); g.arc(x, y, rad * 0.92, 0, Math.PI * 2); g.clip();
    const img = g.createLinearGradient(x - rad, y - rad, x + rad, y + rad);
    img.addColorStop(0, 'rgb(60,60,255)'); img.addColorStop(1, 'rgb(196,196,255)');
    g.fillStyle = img; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  return t;
}
