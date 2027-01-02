// Shared helpers, tuning and the renderer / scene / post-processing stack.
import * as THREE from 'three';
import { pass } from './thrift.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { lawful } from './hand_rules.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export { THREE };
export const $ = (s) => document.querySelector(s);
export const clamp = THREE.MathUtils.clamp;
export const lerp = THREE.MathUtils.lerp;
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
/** A man turning his body to `to`: at most `max` rad/s, gathering and losing speed (straight damping spun him 16° in one frame as he set off). */
export function turnBody(o, to, rate, dt, max = 5.5, acc = 32) {
  if (!(dt > 0)) return; const d = wrapAngle(to - o.yaw), v0 = o.yawV ?? 0, t = clamp(d * rate, -max, max), brake = Math.abs(t) < Math.abs(v0) || t * v0 < 0;
  o.yawV = v0 + clamp(t - v0, -acc * (brake ? 3 : 1) * dt, acc * (brake ? 3 : 1) * dt); const s = o.yawV * dt; if (Math.abs(s) >= Math.abs(d) && s * d >= 0) { o.yaw += d; o.yawV *= 0.5; } else o.yaw += s;
}
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const smooth = (t) => t * t * (3 - 2 * t);
export const UP = new THREE.Vector3(0, 1, 0);
let seed = 7;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

export const CFG = {
  walk: 1.6, run: 4.8,   // walk by default, Shift runs
  crouch: 1.2,           // C: the crouched walk (the Pro Rifle Pack's, native 1.84 m/s, played slower: a careful creep)
  accel: 12, accelGround: 9, brakeGround: 13, jumpV: 4.2, gravity: 18, radius: 0.35,
  sens: 0.0022, aimSens: 0.6,
  tpsDist: 3.4, tpsAimDist: 2.0, tpsShoulder: 0.55, tpsAimShoulder: 0.7, tpsHeight: 1.6,
  tpsFov: 70, tpsAimFov: 50, topFov: 50, topHeight: 21, topMin: 18, topMax: 34,
  fireRate: 11, mag: 30, reloadTime: 1.6, range: 160,
  walkNative: 1.36, runNative: 3.89,   // m/s the Kimodo walk / run cycles travel at (officer_clips.py 'cycle' report)
};

export function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

/* ───────────── Renderer, scene, camera ───────────── */
export const canvas = $('#game');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.12;

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(CFG.tpsFov, innerWidth / innerHeight, 0.05, 340);
camera.position.set(0, 3, 10);
// Layer 0: main silhouettes (rendered in main, shadow, and planar reflection)
// Layer 1: cutaway upper storeys (hidden from overhead camera, kept in shadows)
// Layer 2: small details, foliage/debris/particles/decals (main camera only — skipped by shadows, GTAO and reflection)
// Layer 3: medium detail casting shadows (main + shadow camera — skipped by planar reflection)
camera.layers.enable(2);
camera.layers.enable(3);

// Overcast dawn after the night's riot: a low sun hidden in a thick, cold stratus deck. Little direct light (soft
// shadows, long), a blue-grey sky above a dark wet ground — so the relief of the walls reads from the sky dome itself.
export const SUN_DIR = new THREE.Vector3(-0.72, 0.3, 0.62).normalize();
export const HAZE = new THREE.Color('#7d8894');
scene.fog = new THREE.FogExp2(HAZE, 0.0125);

/* Height fog for every material (three's fog chunks, replaced before anything compiles): exponential in distance,
   thickest at the ground and thinning with height (mist hangs in the yard, the roofs float above it), a floor of haze
   so the town and the far ramparts go grey, and a warmer glow toward the hidden sun. fogDensity scales all of it. */
export const FOG = { base: 0.0, falloff: 0.09, min: 0.0045 };
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogWP;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogWP = (vec4(mvPosition.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;\n#endif';      // (a camera only turns and moves: no 4×4 inverse for every vertex)
// A light that gives a pixel exactly nothing (put out, out of reach, the sun in shadow) is not worked out for it. three does the whole sum and adds zero: in the yard five of six lamps, on every pixel of every wall.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(/^(\s*)RE_Direct\( directLight,/gm, '$1if ( directLight.color != vec3( 0.0 ) ) RE_Direct( directLight,');
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vFogWP;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
const f3 = (v) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  {
    vec3 fRay = vFogWP - cameraPosition;
    float fDist = length(fRay);
    #ifdef FOG_EXP2
      float fD = fogDensity;
    #else
      float fD = 2.0 / max(fogFar, 1.0);
    #endif
    float fK = ${FOG.falloff.toFixed(4)};
    float fRy = fRay.y * fK;
    float fLine = abs(fRy) > 1e-3 ? (1.0 - exp(-fRy)) / fRy : 1.0;
    float fInt = fD * exp(-(cameraPosition.y - ${FOG.base.toFixed(2)}) * fK) * fDist * fLine;
    // Low cold ground mist hugging the yard floor and wall bases (stays clear close to the player/barricade)
    float fGroundMist = exp(-max(vFogWP.y, 0.0) * 0.44) * smoothstep(10.0, 60.0, fDist) * 0.14;
    float fogFactor = clamp(1.0 - exp(-fInt - fDist * ${FOG.min.toFixed(4)} * fD / 0.016) + fGroundMist, 0.0, 0.96);
    vec3 fDir = fRay / max(fDist, 1e-3);
    float fSun = max(dot(fDir, ${f3(SUN_DIR)}), 0.0);
    vec3 fCol = mix(fogColor * vec3(0.93, 0.97, 1.03), fogColor * vec3(1.28, 1.16, 1.0), (pow(fSun, 5.0) * 0.45 + pow(fSun, 24.0) * 0.25));
    fCol = mix(fCol * 0.91, fCol * 1.04, smoothstep(0.0, 14.0, vFogWP.y));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fCol, fogFactor);
  }
#endif`;

const skyUniforms = {
  sunDir: { value: SUN_DIR },
  zenith: { value: new THREE.Color('#4e5d6e') }, horizon: { value: HAZE.clone() }, ground: { value: new THREE.Color('#3b3e40') },
  sunCol: { value: new THREE.Color('#d9c4a8') }, sunGain: { value: 0.35 }, skyTime: { value: 0 },
};
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
  vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 sunDir, zenith, horizon, ground, sunCol; uniform float sunGain, skyTime; varying vec3 vP;
    float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
    float fbm(vec2 p){ float a = 0.5, r = 0.0; for (int i = 0; i < 6; i++) { r += a * n2(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return r; }
    void main(){
      float h = vP.y;
      vec3 c = mix(horizon, zenith, pow(smoothstep(-0.02, 0.8, h), 0.8));
      c = mix(c, ground, smoothstep(0.0, -0.12, h));
      float s = max(dot(normalize(vP), sunDir), 0.0);
      c += sunCol * (pow(s, 4.0) * 0.22 + pow(s, 40.0) * 0.25) * sunGain;   // the sun only as a pale smear in the cloud
      // a low, heavy stratus deck: dark undersides, slow drift, ragged scud lower down
      if (h > -0.02) {
        vec2 uv = vP.xz / (max(h, 0.0) + 0.05) * 0.35 + vec2(skyTime * 0.004, skyTime * 0.0016);
        float d0 = fbm(uv), d1 = fbm(uv * 2.3 + 4.0 + vec2(skyTime * 0.009, 0.0));
        float dens = smoothstep(0.25, 0.75, d0 * 0.75 + d1 * 0.35);
        vec3 under = mix(vec3(0.30, 0.34, 0.39), vec3(0.52, 0.56, 0.61), 1.0 - dens);
        under += sunCol * pow(s, 3.0) * 0.18 * sunGain * (1.0 - dens);
        c = mix(c, under, smoothstep(0.0, 0.25, h) * 0.85);
      }
      c = mix(c, horizon, exp(-max(h, 0.0) * 7.0) * 0.8);                    // fog band melts into the yard's haze
      gl_FragColor = vec4(c, 1.0);
    }`,
});
export const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 40, 20), skyMat);
sky.renderOrder = -1; sky.frustumCulled = false;
scene.add(sky);

// Image-based lighting from the same sky + dark fortress horizon ring so PBR metals, glass, vehicles and puddles pick up believable reflections.
{
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const skyGeo = new THREE.SphereGeometry(100, 32, 16);
  const m2 = skyMat.clone(); m2.uniforms = THREE.UniformsUtils.clone(skyUniforms); m2.uniforms.sunGain.value = 0.32;
  envScene.add(new THREE.Mesh(skyGeo, m2));
  const groundGeo = new THREE.CircleGeometry(90, 32);
  const groundMat = new THREE.MeshBasicMaterial({ color: '#26282a' });
  const groundDisk = new THREE.Mesh(groundGeo, groundMat);
  groundDisk.rotation.x = -Math.PI / 2; groundDisk.position.y = -2; envScene.add(groundDisk);
  // dark perimeter walls around the horizon so specular reflections on wet asphalt, glass and vehicles show realistic contrast
  const wallGeo = new THREE.CylinderGeometry(58, 58, 15, 24, 1, true);
  const wallMat = new THREE.MeshBasicMaterial({ color: '#2b2e31', side: THREE.BackSide });
  const wallRing = new THREE.Mesh(wallGeo, wallMat);
  wallRing.position.y = 5.5; envScene.add(wallRing);
  // subtle warm bounce accent in the lower hemisphere hinting at burning drums in the yard
  const glowGeo = new THREE.PlaneGeometry(14, 7);
  const glowMat = new THREE.MeshBasicMaterial({ color: '#8a4c22' });
  const glowCard = new THREE.Mesh(glowGeo, glowMat);
  glowCard.position.set(-22, 2.5, -24); glowCard.lookAt(0, 2, 0); envScene.add(glowCard);
  const rt = pm.fromScene(envScene, 0.025);
  scene.environment = rt.texture;
  scene.environmentIntensity = 0.95;
  for (const g of [skyGeo, groundGeo, wallGeo, glowGeo]) g.dispose();
  for (const m of [m2, groundMat, wallMat, glowMat]) m.dispose();
  pm.dispose();
}

export const hemi = new THREE.HemisphereLight('#a4b6cc', '#2c2926', 0.63);
scene.add(hemi);
export const sun = new THREE.DirectionalLight('#e8d6c0', 1.42);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 4, far: 135 });
sun.shadow.camera.layers.enable(3);
sun.shadow.bias = -0.00016;
sun.shadow.normalBias = 0.028;
scene.add(sun, sun.target);
export const SUN_DIST = 60;

/* ───────────── Post-processing ───────────── */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, vignette: { value: 0.34 }, grain: { value: 0.016 }, aberration: { value: 0.001 }, pulse: { value: 0 }, chest: { value: 0 },
    uLinearIn: { value: 1 }, uExposure: { value: 1.12 }, uBloomGain: { value: 0.095 }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, vignette, grain, aberration, pulse, chest, uLinearIn, uExposure, uBloomGain; uniform vec2 uTexel; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    // Fast AgX-like filmic tone mapping (used on Low when OutputPass is bypassed so Output+Bloom+Grade run in 1 single pass)
    vec3 agxApprox(vec3 x){
      mat3 agxMat = mat3(0.842479, 0.042328, 0.042376, 0.078434, 0.878469, 0.078434, 0.079224, 0.079166, 0.879143);
      mat3 agxInv = mat3(1.196879, -0.052897, -0.052972, -0.098021, 1.151903, -0.098043, -0.099030, -0.098961, 1.151074);
      x = max(x, vec3(1e-5));
      x = agxMat * x;
      x = clamp((log2(x) + 12.47393) / 16.5, 0.0, 1.0);
      vec3 x2 = x * x, x4 = x2 * x2;
      x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
      return clamp(agxInv * x, 0.0, 1.0);
    }
    void main(){
      vec2 d = vUv - 0.5;
      // chest camera: a wide body-cam lens, barrel-distorted (scaled so the corners stay on screen)
      float bk = chest * 0.32;
      vec2 uv = 0.5 + d * (1.0 + bk * dot(d, d) * 2.0) / (1.0 + bk);
      d = uv - 0.5;
      float ab = aberration * (1.0 + chest * 2.5) * (1.0 + dot(d, d) * 4.0);
      vec3 c = vec3(texture2D(tDiffuse, uv + d * ab).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - d * ab).b);
      if (uLinearIn > 0.5) {
        // Cheap 0-extra-pass HDR bloom glow for bright fire/beacons/headlights before tone mapping
        vec2 o = uTexel * 3.5;
        vec3 g0 = max(vec3(0.0), texture2D(tDiffuse, uv + vec2(o.x, o.y)).rgb - 0.92);
        vec3 g1 = max(vec3(0.0), texture2D(tDiffuse, uv + vec2(-o.x, o.y)).rgb - 0.92);
        vec3 g2 = max(vec3(0.0), texture2D(tDiffuse, uv + vec2(o.x, -o.y)).rgb - 0.92);
        vec3 g3 = max(vec3(0.0), texture2D(tDiffuse, uv + vec2(-o.x, -o.y)).rgb - 0.92);
        c += (g0 + g1 + g2 + g3) * uBloomGain;
        // agxApprox polynomial already outputs sRGB-encoded values — no extra pow(1/2.2) (matches Three.js AgX + OutputPass)
        c = agxApprox(c * uExposure);
      }
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      // filmic early-90s split-toning: cool steel shadows, neutral mids, softly warm highlights (fires/dawn)
      c = mix(c, c * vec3(0.91, 0.97, 1.07), (1.0 - smoothstep(0.0, 0.55, l)) * 0.45);
      c = mix(c, c * vec3(1.04, 1.01, 0.95), smoothstep(0.45, 0.95, l) * 0.32);
      c = mix(vec3(l), c, 0.78);
      // subtle S-curve contrast without crushing detail or washing out blacks
      vec3 sCurve = c * c * (3.0 - 2.0 * c);
      c = mix(c, sCurve, 0.28);
      c = c * 0.98 + vec3(0.006, 0.008, 0.011);
      float v = smoothstep(0.92, 0.22, length(d * vec2(1.0, 0.82)));
      c *= mix(1.0 - vignette - pulse * 0.25 - chest * 0.18, 1.0, v);
      // small-sensor look: crushed blacks, highlights clipping a touch early, gain noise mostly in the shadows
      c = mix(c, clamp((c - 0.035) * 1.1, 0.0, 1.0), chest);
      float nl = dot(c, vec3(0.333));
      // TPDF luma-weighted micro-grain (~1.2-1.6% in darks/mist, gentler in bright highlights) to eliminate 8-bit sky/fog banding
      float ft = fract(time * 24.0);
      float tpdf = hash(gl_FragCoord.xy + vec2(ft * 97.0, ft * 53.0)) - hash(gl_FragCoord.yx + vec2(ft * 41.0, ft * 113.0));
      float darkWeight = mix(0.55, 1.25, 1.0 - smoothstep(0.12, 0.78, nl));
      c += tpdf * grain * darkWeight * (1.0 + chest * (1.1 + 1.8 * (1.0 - nl)));
      c += (vec3(hash(vUv * 517.0 + fract(time * 1.3) * 11.0), hash(vUv * 433.0 + fract(time * 0.7) * 23.0), hash(vUv * 389.0 + fract(time * 1.9) * 5.0)) - 0.5) * 0.03 * chest * (1.0 - nl);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export const post = {};
export const quality = { level: 'low' };
export const qualityListeners = [];
// the sun's shadow map can be redrawn every n-th frame (half/third the shadow pass; soft shadows hide it cleanly)
export const shadowCache = { every: 3, frame: 0 };
function buildComposer() {
  const pr = renderer.getPixelRatio();
  const rt = new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, Math.max(128, Math.round(innerWidth * 0.45)), Math.max(128, Math.round(innerHeight * 0.45)));
  const setGtaoSize = gtao.setSize.bind(gtao);
  gtao.setSize = (w, h) => setGtaoSize(Math.max(128, Math.round(w * 0.45)), Math.max(128, Math.round(h * 0.45)));
  gtao.output = GTAOPass.OUTPUT.Default;
  gtao.blendIntensity = 0.8;
  gtao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.6, thickness: 1.2, scale: 1.0, samples: 5, distanceFallOff: 1.0, screenSpaceRadius: false });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 2, samples: 5 });
  // Exclude layer 2 (decals/particles/small details), layer 3 (foliage/small DYN doors), alpha-tested & transparent meshes from GTAO normal/depth pass
  const _skipAO = new THREE.Layers(); _skipAO.set(2); _skipAO.enable(3);
  gtao.overrideVisibility = function () {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      if (o.isPoints || o.isLine || o.isSprite || o.userData.noAO || o.layers.test(_skipAO) || (o.material && (o.material.alphaTest > 0 || o.material.transparent))) o.visible = false;
    });
  };
  // the same picture a moment later: nobody has moved since, so nothing is worked out twice
  const drawAO = gtao.render.bind(gtao);
  gtao.render = (...a) => { const was = scene.matrixWorldAutoUpdate; scene.matrixWorldAutoUpdate = pass.poses = false; try { drawAO(...a); } finally { scene.matrixWorldAutoUpdate = was; pass.poses = true; } };
  composer.addPass(gtao);
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 3, innerHeight / 3), 0.26, 0.5, 0.94);
  const setBloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => {
    const div = quality.level === 'high' ? 3 : 5;
    setBloomSize(Math.max(48, Math.round(w / div)), Math.max(48, Math.round(h / div)));
  };
  composer.addPass(bloom);
  const output = new OutputPass();
  composer.addPass(output);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  Object.assign(post, { composer, gtao, bloom, output, grade });
}
buildComposer();

export function setQuality(level) {
  quality.level = level;
  const high = level === 'high';
  // High caps DPR at 1.0 when viewport >= 1200px (1.15 on smaller screens) and avoids expensive RGBA16F MSAA resolve with GTAO
  const highDpr = innerWidth >= 1200 ? 1.0 : 1.15;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, high ? highDpr : 1));
  renderer.setSize(innerWidth, innerHeight);
  // Both Low and High use the fast 1-pass GradeShader (AgX + 4-tap HDR glow + grading), avoiding 17-pass UnrealBloomPass + OutputPass overhead
  post.gtao.enabled = high && !quality.noAO;
  post.bloom.enabled = false;
  post.output.enabled = false;
  post.grade.uniforms.uLinearIn.value = 1;
  post.grade.uniforms.uBloomGain.value = high ? 0.13 : 0.095;
  const wantSh = high ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  if (renderer.shadowMap.type !== wantSh) {
    renderer.shadowMap.type = wantSh;
    scene.traverse((o) => { if (o.isMesh && o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) m.needsUpdate = true; } });
  }
  reflection.enabled = high;
  if (!high) reflection.on.value = 0;
  reflection.scale = high ? 0.25 : 0.2;
  reflection.every = high ? 3 : 4;
  shadowCache.every = high ? 3 : 5;
  // Tighter shadow frustum around the player: sharper texels per metre & fewer shadow-caster triangles
  const sSpan = high ? 22 : 17;
  Object.assign(sun.shadow.camera, { left: -sSpan, right: sSpan, top: sSpan, bottom: -sSpan, near: 6, far: 120 });
  sun.shadow.camera.updateProjectionMatrix();
  const targetSamples = 0;
  for (const rt of [post.composer.renderTarget1, post.composer.renderTarget2]) if (rt.samples !== targetSamples) { rt.samples = targetSamples; rt.dispose(); }
  const size = high ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  for (const fn of qualityListeners) fn(high);
  onResize();
}
export function onResize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  const pr = renderer.getPixelRatio();
  post.composer.setPixelRatio(pr);
  post.composer.setSize(innerWidth, innerHeight);
  post.grade.uniforms.uTexel.value.set(1 / Math.max(1, innerWidth * pr), 1 / Math.max(1, innerHeight * pr));
}
addEventListener('resize', onResize);

/* ───────────── Planar reflection of the wet yard ─────────────
   The scene seen from the camera mirrored in the ground plane (y = 0), at a quarter of the screen, mip-mapped so rough
   asphalt can take a blurred copy and puddles a sharp one. The ground shader (surface.js) projects into it with
   `reflection.matrix` and swaps it in for the sky probe's radiance where the surface is wet. */
export const reflection = {
  enabled: true, every: 1, frame: 0, scale: 0.25, on: { value: 1 }, tex: { value: null }, blank: new THREE.DataTexture(new Uint8Array([90, 96, 104, 255]), 1, 1),
  rt: new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }),
  matrix: new THREE.Matrix4(), cam: new THREE.PerspectiveCamera(),
};
reflection.tex.value = reflection.rt.texture; reflection.blank.needsUpdate = true;
{
  const rv = new THREE.Vector3(), cw = new THREE.Vector3(), la = new THREE.Vector3(), tg = new THREE.Vector3(), N = new THREE.Vector3(0, 1, 0);
  const rot = new THREE.Matrix4(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4();
  reflection.update = function (allow = true) {
    if (!this.enabled) { this.on.value = 0; return; }
    if (!allow && this.on.value) return;        // staggered away from shadow-map frames to avoid frame-time spikes
    const vc = this.cam;
    cw.setFromMatrixPosition(camera.matrixWorld);
    this.on.value = this.enabled && cw.y >= 0.05 ? 1 : 0;
    if (!this.on.value) return;
    const pr = renderer.getPixelRatio(), w = Math.max(64, Math.round(innerWidth * pr * this.scale)), h = Math.max(32, Math.round(innerHeight * pr * this.scale));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    rv.set(cw.x, 0, cw.z);                                          // a point of the mirror right under the camera
    rot.extractRotation(camera.matrixWorld);
    la.set(0, 0, -1).applyMatrix4(rot).add(cw);
    tg.subVectors(rv, la).reflect(N).negate().add(rv);
    vc.position.set(cw.x, -cw.y, cw.z); vc.up.set(0, 1, 0).applyMatrix4(rot).reflect(N); vc.lookAt(tg);
    vc.far = Math.min(camera.far, 200); vc.near = camera.near; vc.updateMatrixWorld(); vc.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // oblique near plane = the ground, so nothing under it leaks into the reflection
    plane.setFromNormalAndCoplanarPoint(N, rv).applyMatrix4(vc.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const P = vc.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + P[8]) / P[0], (Math.sign(clip.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    P[2] = clip.x; P[6] = clip.y; P[10] = clip.z + 1 - 0.003; P[14] = clip.w;
    // Only reflect layer 0 (sky, main buildings, walls, roofs, parked vehicles) — skips small details, DYN windows, foliage, decals
    vc.layers.set(0);
    const prevT = renderer.getRenderTarget(), prevAuto = renderer.shadowMap.autoUpdate, prevSky = sky.position.clone();
    renderer.shadowMap.autoUpdate = false;
    sky.position.copy(vc.position);
    this.tex.value = this.blank; this.on.value = 0;               // never sample the target being drawn into
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(scene, vc);
    this.tex.value = this.rt.texture; this.on.value = 1;
    renderer.setRenderTarget(prevT); renderer.shadowMap.autoUpdate = prevAuto; sky.position.copy(prevSky);
  };
}

// Snap the directional shadow frustum to texel increments in light space to eliminate shadow edge shimmering / crawling
const _sunRight = new THREE.Vector3().crossVectors(UP, SUN_DIR).normalize();
const _sunUp = new THREE.Vector3().crossVectors(SUN_DIR, _sunRight).normalize();
function snapSunShadow() {
  const sc = sun.shadow.camera;
  const span = sc.right - sc.left;
  const texel = span / Math.max(1, sun.shadow.mapSize.x);
  const t = sun.target.position;
  const rx = t.dot(_sunRight), ry = t.dot(_sunUp);
  const dx = Math.round(rx / texel) * texel - rx;
  const dy = Math.round(ry / texel) * texel - ry;
  t.addScaledVector(_sunRight, dx).addScaledVector(_sunUp, dy);
  sun.position.addScaledVector(_sunRight, dx).addScaledVector(_sunUp, dy);
  sun.target.updateMatrixWorld();
}
export const surfTime = { value: 0 };
export const eyes = { k: null };      // a level may set how far the eyes open (exposure), e.g. in a dark building
// Unified morning wind vector across all yard smoke, embers, dust, gunsmoke and tear gas
export const WIND = { x: 0.3, z: 0.12, gust: 1.0 };
let renderFrame = 0, lastRenderT = 0, exposureAdapt = 1.06;
export function render(time) {
  const rdt = Math.min(0.1, Math.max(0.001, time - lastRenderT));
  lastRenderT = time;
  surfTime.value = time;
  WIND.gust = 1 + 0.28 * Math.sin(time * 0.42) + 0.14 * Math.sin(time * 1.13);
  const f = renderFrame++;
  const sEvery = Math.max(1, shadowCache.every);
  const rEvery = Math.max(1, reflection.every);
  renderer.shadowMap.autoUpdate = sEvery <= 1;
  // Stagger shadow map (f % sEvery === 0) and planar reflection (half-phase offset) so they never run on the same frame
  const doShadow = renderer.shadowMap.autoUpdate || (f % sEvery === 0);
  const rOffset = Math.max(1, Math.floor(rEvery / 2));
  const doRefl = !doShadow && ((f + rOffset) % rEvery === 0);
  if (doShadow) {
    snapSunShadow();
    if (!renderer.shadowMap.autoUpdate) renderer.shadowMap.needsUpdate = true;
  }
  // Gentle exposure adaptation: lift shadow detail slightly (+10%) inside the shaded Block C gateway vault or interior cell hall
  const cp = camera.position;
  const inShade = (Math.abs(cp.x) < 3.6 && cp.z > 18.5 && cp.z < 28.2 && cp.y < 3.5) || (cp.z < -78 && cp.y < 4.5);
  exposureAdapt = damp(exposureAdapt, eyes.k ?? (inShade ? 1.16 : 1.06), 1.8, rdt);
  const baseExp = renderer.toneMappingExposure;
  renderer.toneMappingExposure = baseExp * exposureAdapt;
  post.grade.uniforms.uExposure.value = renderer.toneMappingExposure;
  post.grade.uniforms.time.value = time;
  skyUniforms.skyTime.value = time;
  sky.position.copy(cp);
  reflection.update(doRefl);
  const back = lawful(scene, camera);      // no wrist is ever drawn bent further than a man's goes
  post.composer.render(); back();
  renderer.toneMappingExposure = baseExp; pass.n++;
}
