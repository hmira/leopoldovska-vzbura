// Riot aftermath, built at runtime: burning oil drums (animated flames, flickering light, embers, smoke),
// a smoke column off the burnt-out workshop roof, and litter — paper, broken glass — across the yards.
import { THREE, scene, canvasTex, camera, WIND } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addCollider, nearestFree, groundHeightAt, buildingAt, terrainHeight, towerPositions, glassMats } from './world.js';


const _v = new THREE.Vector3();
let seed = 91; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/* ───────────── Flames: camera-facing quad, procedural fire shader ───────────── */
const flameMat = new THREE.ShaderMaterial({
  uniforms: { t: { value: 0 } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  vertexShader: 'varying vec2 vUv; attribute float seed; varying float vSeed; void main(){ vUv = uv; vSeed = seed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform float t; varying vec2 vUv; varying float vSeed;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
    float fbm(vec2 p){ float a = 0.5, r = 0.0; for (int i = 0; i < 5; i++){ r += a * n(p); p *= 2.1; a *= 0.5; } return r; }
    void main(){
      vec2 uv = vUv; float tt = t + vSeed * 13.0;
      float n1 = fbm(vec2(uv.x * 3.0 + vSeed * 7.0, uv.y * 2.4 - tt * 2.0));
      float n2 = fbm(vec2(uv.x * 7.0 + 3.1, uv.y * 5.0 - tt * 3.6));
      float x = (uv.x - 0.5) * 2.0 + (n1 - 0.5) * 0.9 * uv.y;
      float body = 1.0 - abs(x) / max(0.05, 0.8 - uv.y * 0.6);
      float f = body * (1.0 - uv.y) * 1.9 * (0.35 + n2 * 1.1) - uv.y * 0.25;
      f = smoothstep(0.12, 0.65, f) * smoothstep(0.0, 0.08, uv.y);
      float temp = f * (1.3 - uv.y);
      vec3 col = mix(vec3(0.78, 0.11, 0.0), vec3(1.0, 0.50, 0.09), smoothstep(0.14, 0.52, temp));
      col = mix(col, vec3(1.0, 0.94, 0.68), smoothstep(0.56, 0.96, temp));
      gl_FragColor = vec4(col * 1.32, f * 0.92);
    }`,
});

/* ───────────── Smoke: all plumes batched into ONE billboarded InstancedMesh (1 draw call total!) ───────────── */
const smokeTex = canvasTex(128, 128, (x, w, h) => {
  const img = x.createImageData(w, h);
  const h2 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (u, v) => {
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
    return (h2(i, j) * (1 - su) + h2(i + 1, j) * su) * (1 - sv) + (h2(i, j + 1) * (1 - su) + h2(i + 1, j + 1) * su) * sv;
  };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (i - w / 2) / (w / 2), dy = (j - h / 2) / (h / 2), d = Math.hypot(dx, dy);
    const n = vn(i * 0.055, j * 0.055) * 0.55 + vn(i * 0.12 + 5, j * 0.12 + 9) * 0.3 + vn(i * 0.25 + 17, j * 0.25 + 13) * 0.15;
    const edge = Math.max(0, 1 - d * (0.82 + (1 - n) * 0.36));
    const a = edge ** 1.65 * (0.45 + n * 0.7);
    const k = (j * w + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.min(255, a * 240);
  }
  x.putImageData(img, 0, 0);
});
const SMOKE_MAX = 230;      // (the yard's own plumes take 138, burning vehicles come on top)
const smokePosArr = new Float32Array(SMOKE_MAX * 3);
const smokeParamArr = new Float32Array(SMOKE_MAX * 3); // size, rot, opacity
const smokeColArr = new Float32Array(SMOKE_MAX * 3);
const smokeGeo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
smokeGeo.setAttribute('aPos', new THREE.InstancedBufferAttribute(smokePosArr, 3));
smokeGeo.setAttribute('aParam', new THREE.InstancedBufferAttribute(smokeParamArr, 3));
smokeGeo.setAttribute('aCol', new THREE.InstancedBufferAttribute(smokeColArr, 3));
const smokeMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: smokeTex } },
  transparent: true, depthWrite: false, fog: false,
  vertexShader: `attribute vec3 aPos, aParam, aCol; varying vec2 vUv; varying vec3 vCol; varying float vOp;
    void main(){
      vUv = uv; vCol = aCol; vOp = aParam.z;
      float s = aParam.x, c = cos(aParam.y), sn = sin(aParam.y);
      vec2 p = vec2(position.x * c - position.y * sn, position.x * sn + position.y * c) * s;
      vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
      mv.xy += p;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vCol; varying float vOp;
    void main(){
      vec4 t = texture2D(map, vUv);
      float a = t.a * vOp;
      if (a < 0.005) discard;
      gl_FragColor = vec4(vCol * t.rgb, a);
    }`,
});
const smokeMesh = new THREE.Mesh(smokeGeo, smokeMat);
smokeMesh.frustumCulled = false; smokeMesh.renderOrder = 3; smokeMesh.userData.noAO = true; smokeMesh.layers.set(2);
scene.add(smokeMesh);
let smokeCursor = 0;
export const levelSmokes = [];          // plumes a level brings along: moved here, between the reset and the upload

const _smokeLit = new THREE.Color('#d97228'), _smokeSoot = new THREE.Color('#1a1816'), _smokeSky = new THREE.Color('#6c7680'), _smokeTmp = new THREE.Color();
export class Smoke {
  constructor(pos, { n = 12, rate = 0.35, rise = 1.2, size = 1.2, grow = 1.6, life = 7, color = '#3a3836', opacity = 0.5, spread = 0.3, lit = false, soot = false } = {}) {
    Object.assign(this, { pos: pos.clone(), rate, rise, size, grow, life, opacity, spread, lit, soot, baseCol: new THREE.Color(color), acc: 0 });
    this.parts = Array.from({ length: n }, () => ({
      p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, live: false, rot: 0, ang: 0, ph: r() * 6.28, s: size, op: 0, col: new THREE.Color(color),
    }));
  }
  update(dt) {
    // Distance cull smoke plumes far from the camera
    if (this.pos.distanceToSquared(camera.position) > 95 * 95) {
      for (const p of this.parts) p.live = false;
      return;
    }
    this.acc += dt;
    const every = this.life / this.parts.length;
    while (this.acc > every) {
      this.acc -= every;
      const p = this.parts.find((q) => !q.live); if (!p) break;
      p.live = true; p.t = 0;
      p.p.copy(this.pos).add(_v.set((r() - 0.5) * this.spread, 0, (r() - 0.5) * this.spread));
      p.v.set((r() - 0.5) * 0.22, this.rise * (0.8 + r() * 0.4), (r() - 0.5) * 0.22);
      p.ang = r() * 6.28; p.rot = (r() - 0.5) * 0.45;
    }
    const wx = WIND.x * WIND.gust, wz = WIND.z * WIND.gust;
    for (const p of this.parts) {
      if (!p.live) continue;
      p.t += dt; const k = p.t / this.life;
      if (k >= 1) { p.live = false; continue; }
      const turb = Math.sin(time * 0.8 + p.ph + k * 4) * 0.14;
      p.p.x += (p.v.x + wx * (1.1 + k * 0.9) + turb) * dt;
      p.p.y += p.v.y * dt;
      p.p.z += (p.v.z + wz * (1.1 + k * 0.9) + turb * 0.4) * dt;
      p.v.y *= 1 - dt * 0.08;
      p.s = this.size * (1 + k * this.grow * 3);
      p.ang += p.rot * dt;
      // 3-stage fire smoke color gradient: warm ember glow near flame -> thick oily soot mid-column -> soft dissolve into morning sky
      _smokeTmp.copy(this.baseCol);
      if (this.soot) {
        const midSoot = Math.sin(Math.min(1, k * 1.35) * Math.PI) * 0.55;
        _smokeTmp.lerp(_smokeSoot, midSoot);
      }
      if (this.lit) {
        const warm = Math.max(0, 1 - k * 3.6);
        _smokeTmp.lerp(_smokeLit, warm * warm * 0.62);
      }
      const skyFade = Math.max(0, (k - 0.52) / 0.48);
      _smokeTmp.lerp(_smokeSky, skyFade * skyFade * 0.65);
      p.op = this.opacity * Math.min(1, k * 5.5) * (1 - k) ** 1.55;
      if (smokeCursor < SMOKE_MAX) {
        const i3 = smokeCursor++ * 3;
        smokePosArr[i3] = p.p.x; smokePosArr[i3 + 1] = p.p.y; smokePosArr[i3 + 2] = p.p.z;
        smokeParamArr[i3] = p.s; smokeParamArr[i3 + 1] = p.ang; smokeParamArr[i3 + 2] = p.op;
        smokeColArr[i3] = _smokeTmp.r; smokeColArr[i3 + 1] = _smokeTmp.g; smokeColArr[i3 + 2] = _smokeTmp.b;
      }
    }
  }
}

/* ───────────── Embers: small additive points drifting up and cooling as they rise ───────────── */
export function embers(pos, n = 40) {
  const g = new THREE.BufferGeometry();
  const P = new Float32Array(n * 3), seedA = new Float32Array(n);
  for (let i = 0; i < n; i++) seedA[i] = r();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seedA, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { t: flameMat.uniforms.t, o: { value: pos.clone() } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float t; uniform vec3 o; attribute float seed; varying float vA; varying float vK;
      void main(){ float k = fract(t * (0.24 + seed * 0.22) + seed * 7.0);
        vec3 p = o + vec3(sin(seed * 40.0 + t * 1.4) * 0.38 * k + k * 0.95, k * 4.8, cos(seed * 31.0 + t * 1.1) * 0.38 * k + k * 0.38);
        vK = k;
        vA = (1.0 - k) * smoothstep(0.0, 0.08, k) * (0.55 + 0.45 * sin(seed * 90.0 + t * 11.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = clamp((10.0 + seed * 8.0) / max(0.5, -mv.z), 1.2, 6.5); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; varying float vK;
      void main(){ float d = length(gl_PointCoord - 0.5);
        vec3 col = mix(vec3(1.0, 0.85, 0.42), vec3(1.0, 0.28, 0.05), smoothstep(0.05, 0.85, vK));
        gl_FragColor = vec4(col * 2.8, vA * smoothstep(0.5, 0.0, d)); }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.userData.noAO = true; pts.layers.set(2);
  scene.add(pts);
  return pts;
}

/* ───────────── Subtle airborne dust / ash motes + drifting glowing embers in the wind (1 GPU draw call, zero CPU cost) ───────────── */
const dustUniforms = { t: flameMat.uniforms.t, cam: { value: new THREE.Vector3() } };
function setupAmbientDust(n = 150) {
  const g = new THREE.BufferGeometry();
  const P = new Float32Array(n * 3), seedA = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    P[i * 3] = r() * 26; P[i * 3 + 1] = r() * 9; P[i * 3 + 2] = r() * 26;
    seedA[i] = r();
  }
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seedA, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: dustUniforms, transparent: true, depthWrite: false, fog: false,
    vertexShader: `uniform float t; uniform vec3 cam; attribute float seed; varying float vA; varying float vEmber;
      void main(){
        float isEmber = step(0.82, seed);
        vEmber = isEmber;
        vec3 span = vec3(26.0, 9.0, 26.0);
        float windMul = mix(1.0, 2.6, isEmber);
        vec3 drift = vec3(t * (0.30 + seed * 0.18) * windMul, sin(t * (0.45 + isEmber * 1.1) + seed * 12.0) * (0.35 + isEmber * 0.25) + t * (0.06 + isEmber * 0.22), t * (0.12 + seed * 0.08) * windMul);
        vec3 rel = mod(position + drift - cam + span * 0.5, span) - span * 0.5;
        vec3 wp = cam + rel;
        wp.y = max(0.25, wp.y);
        float dist = length(rel);
        float pulse = isEmber > 0.5 ? (0.45 + 0.55 * sin(t * 7.5 + seed * 47.0)) : (0.2 + 0.16 * sin(t * 1.7 + seed * 31.0));
        vA = smoothstep(13.0, 3.2, dist) * smoothstep(0.6, 2.0, dist) * pulse;
        vec4 mv = modelViewMatrix * vec4(wp, 1.0);
        gl_PointSize = clamp((7.0 + seed * 6.0 + isEmber * 4.5) / max(1.0, -mv.z), 1.0, 4.2);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float vA; varying float vEmber;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float s = smoothstep(0.5, 0.05, d);
        vec3 ash = vec3(0.76, 0.78, 0.80);
        vec3 ember = vec3(1.0, 0.48, 0.14) * 2.3;
        gl_FragColor = vec4(mix(ash, ember, vEmber), vA * s);
      }`,
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.userData.noAO = true; pts.layers.set(2);
  scene.add(pts);
  return pts;
}

/* ───────────── Blue vehicle roof beacons (1 shared recycled shadowless PointLight; vehicles register theirs) ───────────── */
const beaconLight = new THREE.PointLight('#2a7cff', 0, 22, 1.5);
beaconLight.castShadow = false;
scene.add(beaconLight);
export const beaconDomeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#2a7cff') });
const beacons = [];
export function registerBeacon(pos, ph = 0) {
  beacons.push({ pos: pos.clone(), ph });
}

/* ───────────── Burning drum ───────────── */
const rustTex = canvasTex(256, 256, (x, w, h) => {
  x.fillStyle = '#8a5a3a'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 3000; i++) { x.fillStyle = `rgba(${rnd8(60, 140)},${rnd8(30, 70)},${rnd8(10, 40)},${0.25 + r() * 0.4})`; x.fillRect(r() * w, r() * h, 1 + r() * 8, 1 + r() * 4); }
  for (const y of [0.18, 0.5, 0.82]) { x.fillStyle = 'rgba(30,20,12,.6)'; x.fillRect(0, y * h - 3, w, 6); }
  // blistered, charred top half
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(15,12,10,.95)'); g.addColorStop(0.45, 'rgba(15,12,10,.2)'); g.addColorStop(1, 'rgba(15,12,10,0)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
});
function rnd8(a, b) { return Math.round(a + r() * (b - a)); }
const drumMat = new THREE.MeshStandardMaterial({ map: rustTex, bumpMap: rustTex, bumpScale: 0.035, color: '#d8c8b8', roughness: 0.72, metalness: 0.35 });

// a 200-litre steel drum, not a plain tube: rolled chimes top and bottom, two rolling hoops pressed out round the
// middle, the lid cut out so the top is an open lip with the wall's thickness, and dents from a hard life
const drumGeo = (() => {
  const P = [[0.268, 0], [0.288, 0.003], [0.297, 0.014], [0.293, 0.028], [0.285, 0.036], [0.285, 0.27], [0.292, 0.282], [0.295, 0.294], [0.292, 0.306], [0.285, 0.318],
    [0.285, 0.56], [0.292, 0.572], [0.295, 0.584], [0.292, 0.596], [0.285, 0.608], [0.285, 0.846], [0.29, 0.858], [0.297, 0.868], [0.294, 0.879], [0.284, 0.884], [0.277, 0.878], [0.276, 0.79]];
  const g = new THREE.LatheGeometry(P.map(([x, y]) => new THREE.Vector2(x, y)), 28);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), rr = Math.hypot(x, z), a = Math.atan2(z, x);
    let d = 0;
    if (rr > 0.282 && y > 0.05 && y < 0.83) d = 0.016 * Math.pow(Math.max(0, Math.sin(a * 2 + 1.7) * Math.sin(y * 7.5 + 0.4)), 3) + 0.009 * Math.pow(Math.max(0, Math.cos(a * 3 - 0.6) * Math.sin(y * 11)), 4);
    if (d) { pos.setX(i, x * (1 - d / rr)); pos.setZ(i, z * (1 - d / rr)); }
    uv.setY(i, y / 0.884);
  }
  g.computeVertexNormals(); return g;
})();
// lit: a ring of holes punched round the foot for draught, glowing; always: charred ends of boards poking over the lip
const drumHoleGeo = mergeGeometries([0, 1, 2, 3, 4, 5, 6].map((k) => {
  const a = (k / 7) * Math.PI * 2 + 0.3, c = new THREE.CircleGeometry(0.02 + (k % 3) * 0.004, 8);
  c.rotateY(Math.PI / 2 - a); c.translate(Math.cos(a) * 0.2875, 0.1 + (k % 2) * 0.03, Math.sin(a) * 0.2875); return c;
}));
const drumWoodGeo = mergeGeometries([[0.07, 0.03, 0.95, 0.35, 0.3], [-0.09, 0.05, 0.85, -0.4, 1.9], [0.02, -0.1, 0.8, 0.25, 3.6], [-0.05, 0.08, 0.7, -0.15, 5.0]].map(([x, z, L, tilt, yaw]) => {
  const b = new THREE.BoxGeometry(0.06 + Math.abs(tilt) * 0.05, 0.035, L * 0.45); b.rotateX(Math.PI / 2 - Math.abs(tilt) * 0.9); b.rotateY(yaw); b.translate(x, 0.72 + L * 0.08, z); return b;
}));
const drumWoodMat = new THREE.MeshStandardMaterial({ color: '#1c1612', roughness: 0.95, emissive: new THREE.Color('#ff5a10'), emissiveIntensity: 0 });
const drumWoodLit = drumWoodMat.clone(); drumWoodLit.emissiveIntensity = 0.35;
const innerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.7, 0.15) });

/* ───────────── Pooled fire lights (2 recycled shadowless PointLights shared by all drums & fires) ───────────── */
const fireLightPool = [0, 1].map(() => {
  const l = new THREE.PointLight('#ff8430', 0, 18, 1.45);
  l.castShadow = false; scene.add(l); return l;
});
const fires = [];
/** A fire a level brings along ({ smoke, lit, basePos, range, baseInt, ph, jitter, jitterTarget, jitterT }): it smokes, and lights its surroundings while it is one of the two nearest. */
export function addFire(f) { fires.push(f); return f; }
const scorchSpots = [];
/** One oil drum (burning or burnt out) at the origin: body, glowing embers inside and a billboard flame (fl). */
export function drumModel(lit = true) {
  const g = new THREE.Group(); g.rotation.y = r() * 6;
  const body = new THREE.Mesh(drumGeo, drumMat); body.castShadow = lit; body.receiveShadow = true; body.userData.surface = 'metal';
  if (!lit) body.layers.set(2);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.274, 20), innerMat); glow.userData.noAO = true; glow.layers.set(2); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.8;
  g.add(body, glow);
  const wood = new THREE.Mesh(drumWoodGeo, lit ? drumWoodLit : drumWoodMat); wood.userData.noAO = true; g.add(wood);
  if (lit) { const holes = new THREE.Mesh(drumHoleGeo, innerMat); holes.userData.noAO = true; holes.layers.set(2); g.add(holes); }
  const fl = [];
  // Single fuller billboarded flame quad per drum (saves 14 draw calls vs 3 stacked planes)
  const pg = new THREE.PlaneGeometry(0.96, 1.55); pg.translate(0, 0.775, 0);
  pg.setAttribute('seed', new THREE.Float32BufferAttribute(new Array(4).fill(r()), 1));
  const fm = new THREE.Mesh(pg, flameMat); fm.position.y = 0.72; fm.renderOrder = 5; fm.userData.noAO = true;
  g.add(fm); fl.push(fm);
  return { g, body, fl };
}
function drum(x, z, lit = true) {
  const f = nearestFree(x, z, 10); if (!f) return;
  [x, z] = f;
  const y = groundHeightAt(x, z, 2);
  scorchSpots.push([x, y, z, lit ? 1.6 : 1.15]);
  const { g, body, fl } = drumModel(lit); g.position.set(x, y, z);
  scene.add(g);
  addCollider(new THREE.Vector3(x, y + 0.45, z), new THREE.Vector3(0.3, 0.45, 0.3), 0, body);
  const smoke = new Smoke(new THREE.Vector3(x, y + 1.85, z), { n: 12, size: 0.95, grow: 1.45, life: 7, rise: 1.1, opacity: 0.6, color: '#4d4842', lit: true });
  const emb = embers(new THREE.Vector3(x, y + 1.0, z), 30);
  fires.push({ g, fl, lit, basePos: new THREE.Vector3(x, y + 1.45, z), smoke, emb, ph: r() * 10, jitter: 0, jitterTarget: 0, jitterT: 0, range: 16, baseInt: 10.5 });
}

/* ───────────── Litter: instanced paper sheets and glass shards ───────────── */
function litter(cx, cz, radius, nPaper, nGlass) {
  let ps = 31; const pr = () => ((ps = (ps * 16807) % 2147483647) / 2147483647);   // own PRNG: the seeded litter layout stays put
  // three kinds of sheet, soaked and trodden: newsprint columns, a lined exercise-book page, a typed form with a stamp;
  // each crumpled (a creased 4×4 plane), not a flat card
  const sheet = (draw) => canvasTex(128, 160, (x, w, h) => {
    draw(x, w, h);
    for (let i = 0; i < 4; i++) { const g = x.createLinearGradient(pr() * w, 0, pr() * w, h); g.addColorStop(0, 'rgba(60,50,30,0)'); g.addColorStop(0.5, `rgba(60,50,30,${0.08 + pr() * 0.12})`); g.addColorStop(1, 'rgba(60,50,30,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }   // creases
    for (let i = 0; i < 3; i++) { const cx = pr() * w, cy = pr() * h, rr = 12 + pr() * 30, g = x.createRadialGradient(cx, cy, 0, cx, cy, rr); g.addColorStop(0, 'rgba(70,60,40,.35)'); g.addColorStop(1, 'rgba(70,60,40,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }  // wet / mud
    x.fillStyle = 'rgba(40,36,30,.5)'; for (let i = 0; i < 2; i++) { const cx = pr() * w, cy = pr() * h; x.beginPath(); x.ellipse(cx, cy, 14, 22, pr(), 0, 7); x.fill(); }    // a boot print's smear
  });
  const papers = [
    sheet((x, w, h) => { x.fillStyle = '#b4ae9e'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(30,30,30,.55)'; x.fillRect(8, 8, w - 16, 14); for (let c = 0; c < 3; c++) for (let j = 28; j < h - 8; j += 4) x.fillRect(8 + c * 38, j, 34 - (j % 7), 2); }),
    sheet((x, w, h) => { x.fillStyle = '#c2bdb0'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(70,90,140,.45)'; for (let j = 14; j < h; j += 9) x.fillRect(0, j, w, 1); x.fillStyle = 'rgba(160,60,60,.5)'; x.fillRect(18, 0, 1, h); x.fillStyle = 'rgba(30,40,90,.55)'; for (let j = 14; j < h - 20; j += 9) x.fillRect(22, j - 4, 40 + pr() * 60, 2); }),
    sheet((x, w, h) => { x.fillStyle = '#aaa595'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(20,20,20,.6)'; for (let j = 16; j < h - 30; j += 7) x.fillRect(12, j, 60 + pr() * 40, 2); x.strokeStyle = 'rgba(130,40,60,.6)'; x.lineWidth = 3; x.beginPath(); x.arc(w - 34, h - 30, 16, 0, 7); x.stroke(); }),
  ];
  const crumple = (() => {
    const g = new THREE.PlaneGeometry(0.21, 0.29, 4, 4).rotateX(-Math.PI / 2), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) + (pr() - 0.5) * 0.022 + (Math.abs(P.getX(i)) > 0.09 ? 0.008 : 0));
    g.computeVertexNormals(); return g;
  })();
  const paperParts = papers.map((t) => new THREE.InstancedMesh(crumple, new THREE.MeshStandardMaterial({ map: t, color: '#9c968a', roughness: 0.92, side: THREE.DoubleSide }), Math.ceil(nPaper / 3)));
  // broken window glass: irregular slivers with a green edge tint, not glowing white equilateral triangles
  const shard = (() => {
    const pts = [[0, 0.055], [0.022, 0.012], [0.034, -0.03], [0.004, -0.05], [-0.026, -0.018], [-0.018, 0.02]];
    const v = [], c = [0, 0];
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; v.push(c[0], 0, c[1], b[0], 0, b[1], a[0], 0, a[1]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g;
  })();
  const glass = new THREE.InstancedMesh(shard, new THREE.MeshStandardMaterial({ color: '#56625e', roughness: 0.12, metalness: 0.0, envMapIntensity: 1.1, transparent: true, opacity: 0.78, depthWrite: false }), nGlass);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const hubs = Array.from({ length: 7 }, () => [cx + (r() - 0.5) * radius * 1.6, cz + (r() - 0.5) * radius * 1.6]);
  const place = (im, n, sMin, sMax, tilt) => {
    let k = 0;
    for (let tries = 0; k < n && tries < n * 6; tries++) {
      // clustered: drifts of litter against walls and around a few spots, not an even sprinkle
      const clustered = r() < 0.75, o = clustered ? hubs[Math.floor(r() * hubs.length)] : [cx, cz];
      const a = r() * 6.28, d = Math.sqrt(r()) * (clustered ? 2.5 : radius);
      const x = o[0] + Math.cos(a) * d, z = o[1] + Math.sin(a) * d;
      const y = groundHeightAt(x, z, 0.3);
      if (Math.abs(y - terrainHeight(x, z)) > 0.05 || buildingAt(x, z, y + 0.5)) continue;
      e.set((r() - 0.5) * tilt, r() * 6.28, (r() - 0.5) * tilt); q.setFromEuler(e);
      const sc = sMin + r() * (sMax - sMin); s.set(sc, 1, sc * (0.7 + r() * 0.6));
      p.set(x, y + 0.012 + r() * 0.01, z); m4.compose(p, q, s); im.setMatrixAt(k++, m4);
    }
    im.count = k; im.castShadow = false; im.receiveShadow = true; im.frustumCulled = true; im.layers.set(2); im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); scene.add(im);
  };
  for (const pp of paperParts) place(pp, Math.ceil(nPaper / 3), 0.7, 1.2, 0.25);
  place(glass, nGlass, 0.35, 1.25, 0.12);
}

/* ───────────── Scorch / soot decals under burning drums (1 InstancedMesh draw call) ───────────── */
function setupScorches() {
  if (!scorchSpots.length) return;
  const scorchTex = canvasTex(128, 128, (x, w, h) => {
    const img = x.createImageData(w, h);
    const h2 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (u, v) => {
      const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
      const su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
      return (h2(i, j) * (1 - su) + h2(i + 1, j) * su) * (1 - sv) + (h2(i, j + 1) * (1 - su) + h2(i + 1, j + 1) * su) * sv;
    };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const dx = (i - w / 2) / (w / 2), dy = (j - h / 2) / (h / 2), d = Math.hypot(dx, dy);
      const n = vn(i * 0.08, j * 0.08) * 0.6 + vn(i * 0.18 + 5, j * 0.18 + 9) * 0.4;
      const mask = Math.max(0, 1 - d * (0.85 + (1 - n) * 0.35));
      const ash = Math.exp(-((d - 0.42) ** 2) * 18) * n;
      const lum = Math.round(14 + ash * 46 + n * 10);
      const k = (j * w + i) * 4;
      img.data[k] = lum + 3; img.data[k + 1] = lum + 1; img.data[k + 2] = lum;
      img.data[k + 3] = Math.min(230, (mask ** 1.45) * 235);
    }
    x.putImageData(img, 0, 0);
  });
  const mat = new THREE.MeshStandardMaterial({ map: scorchTex, transparent: true, depthWrite: false, roughness: 0.96, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const im = new THREE.InstancedMesh(geo, mat, scorchSpots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  scorchSpots.forEach(([x, y, z, rad], i) => {
    e.set(0, r() * 6.28, 0); q.setFromEuler(e);
    p.set(x, y + 0.014, z); s.set(rad * 2, 1, rad * (1.8 + r() * 0.4));
    m4.compose(p, q, s); im.setMatrixAt(i, m4);
  });
  im.castShadow = false; im.receiveShadow = true; im.userData.noAO = true; im.layers.set(2);
  im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
  scene.add(im);
}

export function setupProps() {
  searchlights();
  setupAmbientDust();
  // the cell-block courtyard and its approaches
  drum(-8.5, -5); drum(10, 8.5); drum(-12, 9);
  // the cell hall: two drums still burning behind the barricade, smoke rolling along the ceiling
  drum(46.5, -103.2); drum(64, -96.8);
  // by the kitchen and in front of the burnt workshop
  drum(52, -12, false); drum(60, 44, false);
  setupScorches();
  litter(0, 2, 22, 150, 300);
  litter(62, 44, 18, 70, 120);
  litter(45, -20, 40, 110, 100);
  // smouldering carpentry workshop + north yard boiler fire (share the 2-light fireLightPool — zero extra PointLights in shaders)
  fires.push({ smoke: new Smoke(new THREE.Vector3(70, 5, 52), { n: 20, size: 3.8, grow: 2.2, life: 16, rise: 1.8, opacity: 0.62, spread: 5, color: '#262320', lit: true, soot: true }), lit: true, basePos: new THREE.Vector3(66, 7.5, 51), range: 44, baseInt: 28, ph: 1.3, jitter: 0, jitterTarget: 0, jitterT: 0 });
  // boiler house, north yard (chapter 4): heavy fire-lit column rolling over the roofs + lower sooty haze
  fires.push({ smoke: new Smoke(new THREE.Vector3(-14, 3.5, -14), { n: 14, size: 2.6, grow: 2.0, life: 13, rise: 1.7, opacity: 0.56, spread: 3.5, color: '#292623', lit: true, soot: true }), lit: true, basePos: new THREE.Vector3(-13, 4.5, -13), range: 34, baseInt: 20, ph: 4.1, jitter: 0, jitterTarget: 0, jitterT: 0 });
  fires.push({ smoke: new Smoke(new THREE.Vector3(-10, 1.2, -16), { n: 8, size: 1.8, grow: 1.6, life: 9, rise: 1.0, opacity: 0.36, spread: 2.5, color: '#46413c', lit: true, soot: true }) });
  fires.push({ smoke: new Smoke(new THREE.Vector3(62, 4, 50), { n: 12, size: 2.6, grow: 1.8, life: 12, rise: 1.4, opacity: 0.46, spread: 3, color: '#35312d', lit: true, soot: true }) });
}
/* ───────────── Searchlights: slow volumetric beams sweeping from the watchtowers, soft Fresnel falloff in morning haze ───────────── */
const beamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  uniforms: { t: { value: 0 } },
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vViewDir;
    void main(){
      vUv = uv; vN = normalize(normalMatrix * normal);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vViewDir = -mv.xyz;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `uniform float t; varying vec2 vUv; varying vec3 vN; varying vec3 vViewDir;
    void main(){
      float along = vUv.y;                                                    // 0 at the lamp, 1 at the far end
      float fres = pow(abs(dot(normalize(vN), normalize(vViewDir))), 2.2);   // smooth volumetric silhouette with no hard cone edges
      float mist = 0.84 + 0.16 * sin(along * 15.0 - t * 0.85) * cos(vUv.x * 12.56 + t * 0.3);
      float a = pow(1.0 - along, 1.85) * smoothstep(0.0, 0.08, along) * 0.085 * fres * mist;
      vec3 col = mix(vec3(1.0, 0.94, 0.80), vec3(0.82, 0.88, 0.95), along * 0.45);
      gl_FragColor = vec4(col * 1.25, a);
    }`,
});
/** The searchlight beam (apex at the lamp, opening along +z). */
export function beamMesh(len = 90) {
  const g = new THREE.ConeGeometry(7.5, len, 20, 1, true); g.translate(0, -len / 2, 0); g.rotateX(Math.PI / 2);
  return new THREE.Mesh(g, beamMat);
}
/** Drive the flame and beam shaders from outside (the asset preview, which has no fires of its own). */
export function propsTime(t) { flameMat.uniforms.t.value = t; beamMat.uniforms.t.value = t; }
const beams = [];
function searchlights() {
  for (const [x, y, z] of towerPositions()) {
    const m = beamMesh(90); m.position.set(x, y - 0.3, z); m.renderOrder = 4; m.frustumCulled = true; m.geometry.computeBoundingSphere(); m.userData.noAO = true; m.layers.set(2);
    scene.add(m); beams.push({ m, a0: r() * 6.28, sp: (r() < 0.5 ? -1 : 1) * (0.12 + r() * 0.1), pitch: 0.2 + r() * 0.1 });
  }
}

const _fireLow = new THREE.Color('#df5016'), _fireHigh = new THREE.Color('#ffae4c');
let time = 0;
export function updateProps(dt) {
  time += dt; flameMat.uniforms.t.value = time; beamMat.uniforms.t.value = time;
  dustUniforms.cam.value.copy(camera.position);
  for (const b of beams) { b.m.rotation.set(b.pitch, b.a0 + time * b.sp, 0, 'YXZ'); }
  smokeCursor = 0;
  for (const s of levelSmokes) s.update(dt);
  let best0 = null, best1 = null, bd0 = 46 * 46, bd1 = 46 * 46;
  for (const f of fires) {
    f.smoke.update(dt);
    if (f.basePos) {
      const d2 = f.basePos.distanceToSquared(camera.position);
      if (f.g) {
        const close = d2 < 46 * 46;
        if (f.emb) f.emb.visible = close;
        for (const m of f.fl) {
          m.visible = d2 < 65 * 65;
          if (m.visible) m.lookAt(camera.position.x, m.getWorldPosition(_v).y, camera.position.z);
        }
      }
      if (f.lit && d2 < bd1) {
        if (d2 < bd0) { best1 = best0; bd1 = bd0; best0 = f; bd0 = d2; }
        else { best1 = f; bd1 = d2; }
      }
    }
  }
  const topFires = [best0, best1];
  for (let i = 0; i < fireLightPool.length; i++) {
    const l = fireLightPool[i], f = topFires[i];
    if (!f) { l.intensity = 0; continue; }
    f.jitterT -= dt;
    if (f.jitterT <= 0) { f.jitterT = 0.04 + r() * 0.075; f.jitterTarget = (r() - 0.5) * 0.34; }
    f.jitter += (f.jitterTarget - f.jitter) * Math.min(1, dt * 24);
    const wave = Math.sin(time * 11.7 + f.ph) * 0.16 + Math.sin(time * 27.3 + f.ph * 2.13) * 0.11;
    const amp = Math.max(0.55, 1 + wave + f.jitter);
    l.distance = f.range || 16;
    l.intensity = (f.baseInt || 10.5) * amp;
    l.color.copy(_fireLow).lerp(_fireHigh, Math.min(1, Math.max(0, (amp - 0.65) * 1.45)));
    l.position.set(
      f.basePos.x + Math.sin(time * 9.3 + f.ph) * 0.07,
      f.basePos.y + Math.sin(time * 14.1 + f.ph * 1.7) * 0.05,
      f.basePos.z + Math.cos(time * 8.1 + f.ph) * 0.07,
    );
  }
  if (beacons.length) {
    let best = null, bd2 = 55 * 55;
    for (const b of beacons) {
      const d2 = b.pos.distanceToSquared(camera.position);
      if (d2 < bd2) { bd2 = d2; best = b; }
    }
    const cyc = (time * 1.35) % 1;
    const flash = (cyc < 0.11 || (cyc > 0.19 && cyc < 0.30)) ? 1 : 0.08;
    beaconDomeMat.color.setRGB(0.18 + flash * 0.45, 0.45 + flash * 0.95, 0.95 + flash * 1.85);
    if (best) {
      beaconLight.position.copy(best.pos);
      beaconLight.intensity = flash * 12.5;
    } else {
      beaconLight.intensity = 0;
    }
  }
  // faint, restless warm light behind the panes (candles, lamps, fires inside the cell blocks)
  const gl = 0.055 + 0.03 * Math.sin(time * 1.9) * Math.sin(time * 0.7 + 1.3) + 0.015 * Math.sin(time * 7.1);
  for (const gm of glassMats) gm.emissiveIntensity = gl;
  smokeGeo.instanceCount = smokeCursor;
  if (smokeCursor > 0) {
    smokeGeo.attributes.aPos.needsUpdate = true;
    smokeGeo.attributes.aParam.needsUpdate = true;
    smokeGeo.attributes.aCol.needsUpdate = true;
  }
}
