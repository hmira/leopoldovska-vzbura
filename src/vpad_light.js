// Leopoldovská vzbura — light inside the block (level Vpád). The yard is lit by a sky probe that knows nothing about walls, so
// indoors everything would glow evenly. Here the building is turned into a grid of solid cells once at load, 64 rays are
// walked from every half-metre of air — out of the windows to the sky, to the bulbs, or onto a wall that passes on what it
// gets — and the result is kept in two small 3D textures: how much light arrives and mostly from where. Every standard
// material reads them instead of the sky probe while it is inside the box. The fire has a channel of its own, so it can
// flicker and go out. Smoke hangs per storey, thicker under the ceiling.
import { THREE, SUN_DIR } from './core.js';

export const STOREY = 3.5, F0 = 0.15, FY = (s) => F0 + s * STOREY;
const VOX = 0.5, OCC = 0.25;
const X0 = -15.25, Y0 = -0.225, Z0 = -94.25, NX = 82, NY = 31, NZ = 38;               // voxel centres sit on the walls' centre-lines
const ox = X0 - 0.125, oy = Y0 + 0.125, oz = Z0 - 0.125, OX = NX * 2 + 1, OY = NY * 2 + 1, OZ = NZ * 2 + 1;
const N = NX * NY * NZ;
const shared = (v) => { v.clone = () => v; return v; };          // every material keeps the same object: one write reaches them all
const tex3 = () => { const t = new THREE.Data3DTexture(new Uint16Array(N * 4), NX, NY, NZ); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return shared(t); };
export const VL = {
  a: tex3(), b: tex3(),
  box: shared(new THREE.Vector4(X0, Y0, Z0, 0)),                   // w: 1 once baked
  size: shared(new THREE.Vector4(NX * VOX, NY * VOX, NZ * VOX, 0)),   // w: 1 while the camera is inside, 2 looking down with the roof off
  fire: shared(new THREE.Vector4(5, FY(1) + 0.8, -84, 0)),         // w: how strongly it burns (flickers)
  smoke: shared(new THREE.Vector4(0, 0, 0, 0)),                    // density on each storey
};

export function patchLightShaders() {
  const U = THREE.ShaderLib.physical.uniforms;
  Object.assign(U, { vpA: { value: VL.a }, vpB: { value: VL.b }, vpBox: { value: VL.box }, vpSize: { value: VL.size }, vpFire: { value: VL.fire }, vpSmoke: { value: VL.smoke } });
  THREE.ShaderChunk.fog_pars_fragment += `
#if defined(USE_FOG) && defined(STANDARD)
  uniform highp sampler3D vpA; uniform highp sampler3D vpB; uniform vec4 vpBox, vpSize, vpFire, vpSmoke;
  float vpIn(vec3 p){ vec3 e = min(p - vpBox.xyz, vpBox.xyz + vpSize.xyz - p); return vpBox.w * clamp(min(min(e.x, e.z), e.y + 1.0) * 2.0 - 0.5, 0.0, 1.0); }
  // a storey reads only its own air: near the ceiling and the floor the neighbours' light must not come through the slab
  vec3 vpAir(vec3 p){ float s = floor((p.y - ${(F0 - 0.12).toFixed(2)}) / ${STOREY.toFixed(2)}), f = ${F0.toFixed(2)} + s * ${STOREY.toFixed(2)}; bool st = p.z > -82.7 && p.z < -78.2 && (p.x < -10.1 || p.x > 20.1);
    if (p.z < -78.0 && p.z > -92.0 && p.x > -13.0 && p.x < 23.0 && !st) p.y = clamp(p.y, f + 0.375, f + 2.875); return (p - vpBox.xyz) / vpSize.xyz; }
  vec3 vpFireCol(){ return vec3(1.0, 0.42, 0.12) * vpFire.w; }
#endif`;
  THREE.ShaderChunk.lights_fragment_end = `
#if defined(USE_FOG) && defined(STANDARD) && defined(RE_IndirectDiffuse)
  {
    float vpK = vpIn(vFogWP);
    if (vpK > 0.0) {
      vec3 vpN = inverseTransformDirection(normal, viewMatrix), vpG = inverseTransformDirection(geometryNormal, viewMatrix);
      vec3 vpU = vpAir(vFogWP + vpG * 0.375);
      vec4 vpL = texture(vpA, vpU); vec3 vpD = texture(vpB, vpU).xyz;
      float vpF = max(0.12, 1.0 + 1.7 * dot(vpN, vpD));
      vec3 vpT = normalize(vpFire.xyz - vFogWP + vec3(0.0, 0.001, 0.0));
      vec3 vpE = PI * (vpL.rgb * vpF + vpL.a * vpFireCol() * (0.35 + 1.3 * max(dot(vpN, vpT), 0.0)));
      irradiance = mix(irradiance, vpE, vpK);
      #if defined(USE_ENVMAP)
        iblIrradiance *= 1.0 - vpK;
        float vpS = clamp(dot(vpL.rgb, vec3(0.8)) + vpL.a * vpFire.w * 0.3, 0.0, 1.0);
        radiance *= mix(1.0, vpS, vpK);
      #endif
    }
  }
#endif
` + THREE.ShaderChunk.lights_fragment_end;
  THREE.ShaderChunk.fog_fragment = `
#if defined(USE_FOG) && defined(STANDARD)
  if (vpSize.w > 1.5) { /* the plan seen from above, roof off: no haze */ }
  else if (vpSize.w > 0.5 && vpIn(vFogWP) > 0.5) {
    float vpS = clamp((vFogWP.y - ${F0.toFixed(2)} + 0.1) / ${STOREY.toFixed(2)}, 0.0, 3.99), vpH = fract(vpS);
    float vpDn = vpS < 1.0 ? vpSmoke.x : vpS < 2.0 ? vpSmoke.y : vpS < 3.0 ? vpSmoke.z : vpSmoke.w;
    float vpR = length(vFogWP - cameraPosition);
    vec4 vpM = texture(vpA, vpAir(mix(vFogWP, cameraPosition, 0.45)));
    float vpA0 = 1.0 - exp(-vpR * vpDn * (0.35 + 1.5 * vpH * vpH));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.62, 0.60, 0.57) * (vpM.rgb * 0.9 + 0.004) + vpM.a * vpFireCol() * 0.35, vpA0);
  } else
#endif
` + THREE.ShaderChunk.fog_fragment;
}

/* ───────────── The bake ───────────── */
const half = THREE.DataUtils.toHalfFloat;
/** solids: { x0,y0,z0,x1,y1,z1, a: albedo 0..1 }; lamps: { p, c:[r,g,b] }; fire: [Vector3…] points it burns at */
const RAYS = 200;
/** the finished light of exactly this building (tools/vpad_light.py wrote it); null when the plan has changed since */
export function lightKey(solids, lamps, fire) {
  let h = 2166136261 ^ RAYS; const add = (v) => { h = Math.imul(h ^ (Math.round(v * 100) | 0), 16777619); };
  for (const b of solids) for (const v of [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, b.a ?? 0.5]) add(v);
  for (const l of lamps) for (const v of [l.p.x, l.p.y, l.p.z, ...l.c]) add(v); for (const f of fire) for (const v of [f.x, f.y, f.z]) add(v);
  return h >>> 0;
}
const useLight = () => { VL.a.needsUpdate = VL.b.needsUpdate = true; VL.box.w = 1; const A = VL.a.image.data, un = THREE.DataUtils.fromHalfFloat; VL.sample = (x, y, z) => { const i = Math.floor((x - X0) / VOX), j = Math.floor((y - Y0) / VOX), k = Math.floor((z - Z0) / VOX); return i < 0 || j < 0 || k < 0 || i >= NX || j >= NY || k >= NZ ? 0.5 : un(A[((k * NY + j) * NX + i) * 4 + 1]) + un(A[((k * NY + j) * NX + i) * 4 + 3]) * VL.fire.w * 0.6; }; };
export async function loadLight(key) {
  try {
    const r = await fetch('models/vpad/light.bin.gz'); if (!r.ok) return false;
    const u = new Uint16Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    if (u.length !== N * 8 + 2 || (u[0] | (u[1] << 16)) >>> 0 !== key) { console.warn('vpad: light.bin.gz is out of date, baking (tools/vpad_light.py)'); return false; }
    VL.a.image.data.set(u.subarray(2, 2 + N * 4)); VL.b.image.data.set(u.subarray(2 + N * 4)); useLight(); return true;
  } catch (e) { console.warn('vpad: light', e); return false; }
}
export const dumpLight = (key) => { const u = new Uint16Array(N * 8 + 2); u[0] = key & 65535; u[1] = key >>> 16; u.set(VL.a.image.data, 2); u.set(VL.b.image.data, 2 + N * 4); return u; };
export async function bakeLight(solids, lamps, fire, tick, rays = 64) {
  const occ = new Uint8Array(OX * OY * OZ);
  const cell = (v, o) => Math.ceil((v - o) / OCC - 0.5 - 1e-4);              // first cell whose centre is ≥ v
  for (const b of solids) {
    const i0 = Math.max(0, cell(b.x0, ox)), i1 = Math.min(OX, Math.max(cell(b.x1, ox), i0 + (b.thin ? 1 : 0))), j0 = Math.max(0, cell(b.y0, oy)), j1 = Math.min(OY, cell(b.y1, oy)), k0 = Math.max(0, cell(b.z0, oz)), k1 = Math.min(OZ, Math.max(cell(b.z1, oz), k0 + (b.thin ? 1 : 0)));
    const a = Math.max(1, Math.round((b.a ?? 0.5) * 255));
    for (let j = j0; j < j1; j++) for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) occ[(j * OZ + k) * OX + i] = a;
  }
  const at = (x, y, z) => { const i = Math.floor((x - ox) / OCC), j = Math.floor((y - oy) / OCC), k = Math.floor((z - oz) / OCC); return i < 0 || j < 0 || k < 0 || i >= OX || j >= OY || k >= OZ ? 0 : occ[(j * OZ + k) * OX + i]; };
  const R = rays, dirs = [];
  for (let i = 0; i < R; i++) { const y = 1 - 2 * (i + 0.5) / R, r = Math.sqrt(1 - y * y), f = i * 2.39996323; dirs.push([Math.cos(f) * r || 1e-6, y || 1e-6, Math.sin(f) * r || 1e-6]); }
  // what a ray that leaves through a window meets: the overcast sky, the block across the yard, the wet ground
  const SKY = [2.1, 2.25, 2.45], FAC = [0.95, 0.91, 0.82], GND = [0.3, 0.31, 0.3];      // brighter than the yard is drawn: indoors the eye has only this
  const escape = (x, y, z, d) => {
    if (d[2] > 0) { const t = (-62 - z) / d[2], hy = y + d[1] * t, hx = x + d[0] * t; if (hy > 0 && hy < 14.5 && Math.abs(hx) < 32) return FAC; }
    if (d[1] < 0) return GND;
    return SKY;
  };
  const E = new Float32Array(N * 3), D = new Float32Array(N * 3), hit = new Int32Array(N * R).fill(-1), alb = new Uint8Array(N * R), ok = new Uint8Array(N);
  /** walks from a point along d; returns the distance to the first solid (≤ max) or -1; leaves the last free cell in `lx…` */
  let lx = 0, ly = 0, lz = 0, la = 0;
  const cast = (x, y, z, d, max) => {
    let i = Math.floor((x - ox) / OCC), j = Math.floor((y - oy) / OCC), k = Math.floor((z - oz) / OCC);
    const si = d[0] > 0 ? 1 : -1, sj = d[1] > 0 ? 1 : -1, sk = d[2] > 0 ? 1 : -1, di = OCC / Math.abs(d[0]), dj = OCC / Math.abs(d[1]), dk = OCC / Math.abs(d[2]);
    let ti = ((d[0] > 0 ? i + 1 : i) * OCC + ox - x) / d[0], tj = ((d[1] > 0 ? j + 1 : j) * OCC + oy - y) / d[1], tk = ((d[2] > 0 ? k + 1 : k) * OCC + oz - z) / d[2], t = 0;
    for (;;) {
      lx = i; ly = j; lz = k;
      if (ti < tj && ti < tk) { t = ti; ti += di; i += si; } else if (tj < tk) { t = tj; tj += dj; j += sj; } else { t = tk; tk += dk; k += sk; }
      if (t > max || i < 0 || j < 0 || k < 0 || i >= OX || j >= OY || k >= OZ) return -1;
      const a = occ[(j * OZ + k) * OX + i]; if (a) { la = a; return t; }
    }
  };
  const vox = (i, j, k) => { const a = Math.min(NX - 1, (i * OCC + 0.125 + ox - X0) / VOX | 0), b = Math.min(NY - 1, (j * OCC + 0.125 + oy - Y0) / VOX | 0), c = Math.min(NZ - 1, (k * OCC + 0.125 + oz - Z0) / VOX | 0); return (c * NY + b) * NX + a; };
  const Fd = new Float32Array(N), sunD = [SUN_DIR.x, SUN_DIR.y, SUN_DIR.z];
  let t0 = performance.now();
  for (let k = 0; k < NZ; k++) {
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const v = (k * NY + j) * NX + i, x = X0 + (i + 0.5) * VOX, y = Y0 + (j + 0.5) * VOX, z = Z0 + (k + 0.5) * VOX;
      if (at(x, y, z)) continue;
      ok[v] = 1;
      let r = 0, g = 0, b = 0, dx = 0, dy = 0, dz = 0;
      for (let q = 0; q < R; q++) {
        const d = dirs[q];
        if (cast(x, y, z, d, 60) < 0) { const inn = x > -13 && x < 23 && z > -92 && z < -78, c = escape(x, y, z, d).map((q) => (inn ? q : q * 0.2)), l = c[1]; r += c[0]; g += c[1]; b += c[2]; dx += d[0] * l; dy += d[1] * l; dz += d[2] * l; }
        else { hit[v * R + q] = vox(lx, ly, lz); alb[v * R + q] = la; }
      }
      r /= R; g /= R; b /= R; dx /= R; dy /= R; dz /= R;
      for (const L of lamps) {
        const ex = L.p.x - x, ey = L.p.y - y, ez = L.p.z - z, m = Math.hypot(ex, ey, ez) || 1e-3;
        if (m > 14) continue;
        const d = [ex / m || 1e-6, ey / m || 1e-6, ez / m || 1e-6];
        if (m > 0.4 && cast(x, y, z, d, m - 0.15) >= 0) continue;
        const w = 0.6 / (m * m + 0.5); r += L.c[0] * w; g += L.c[1] * w; b += L.c[2] * w; const l = L.c[1] * w; dx += d[0] * l; dy += d[1] * l; dz += d[2] * l;
      }
      let f = 0;
      for (const p of fire) {
        const ex = p.x - x, ey = p.y - y, ez = p.z - z, m = Math.hypot(ex, ey, ez) || 1e-3;
        if (m > 22) continue;
        if (m > 0.6 && cast(x, y, z, [ex / m || 1e-6, ey / m || 1e-6, ez / m || 1e-6], m - 0.3) >= 0) continue;
        f += 1 / (m * m + 0.6) / fire.length;
      }
      Fd[v] = f;
      E[v * 3] = r; E[v * 3 + 1] = g; E[v * 3 + 2] = b; D[v * 3] = dx; D[v * 3 + 1] = dy; D[v * 3 + 2] = dz;
    }
    if (performance.now() - t0 > 40) { tick?.(k / NZ); await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); }
  }
  // a patch of sun on the floor throws light back up: the cells the low sun reaches start as weak sources of their own
  const S = new Float32Array(N);
  for (let v = 0; v < N; v++) if (ok[v]) {
    const i = v % NX, j = ((v / NX) | 0) % NY, k = (v / NX / NY) | 0, x = X0 + (i + 0.5) * VOX, y = Y0 + (j + 0.5) * VOX, z = Z0 + (k + 0.5) * VOX;
    if (cast(x, y, z, sunD, 60) < 0 && escape(x, y, z, sunD) === SKY) S[v] = 0.10;
  }
  const E0 = E.slice(); let P = E.slice(), Q = new Float32Array(N * 3), Fp = Fd.slice(), Fq = new Float32Array(N);
  for (let v = 0; v < N; v++) { P[v * 3] += S[v] * 1.1; P[v * 3 + 1] += S[v]; P[v * 3 + 2] += S[v] * 0.85; }
  for (let pass = 0; pass < 4; pass++) {
    for (let v = 0; v < N; v++) {
      if (!ok[v]) continue;
      let r = E0[v * 3], g = E0[v * 3 + 1], b = E0[v * 3 + 2], f = Fd[v], dx = 0, dy = 0, dz = 0;
      for (let q = 0, o = v * R; q < R; q++, o++) {
        const h = hit[o]; if (h < 0) continue;
        const a = alb[o] / 255 / R, l = P[h * 3 + 1] * a;
        r += P[h * 3] * a * 1.03; g += l; b += P[h * 3 + 2] * a * 0.95; f += Fp[h] * a;
        if (pass === 3) { const d = dirs[q]; dx += d[0] * l; dy += d[1] * l; dz += d[2] * l; }
      }
      Q[v * 3] = r; Q[v * 3 + 1] = g; Q[v * 3 + 2] = b; Fq[v] = f;
      if (pass === 3) { D[v * 3] += dx; D[v * 3 + 1] += dy; D[v * 3 + 2] += dz; }
    }
    if (pass < 3) for (let v = 0; v < N; v++) { P[v * 3] = Q[v * 3] + S[v]; P[v * 3 + 1] = Q[v * 3 + 1] + S[v]; P[v * 3 + 2] = Q[v * 3 + 2] + S[v]; }
    else P = Q.slice();
    [Fp, Fq] = [Fq, Fp];
    tick?.(1); await new Promise((r) => setTimeout(r, 0));
  }
  // 64 rays leave blotches: smooth over the free cells, never across a wall
  const nb6 = [1, -1, NX, -NX, NX * NY, -NX * NY];
  for (let pass = 0; pass < 3; pass++) for (const [A3, w] of [[P, 3], [D, 3], [Fp, 1]]) {
    const src = A3.slice();
    for (let v = 0; v < N; v++) if (ok[v]) for (let c = 0; c < w; c++) { let q = src[v * w + c] * 2, n = 2; for (const o of nb6) { const u = v + o; if (u >= 0 && u < N && ok[u]) { q += src[u * w + c]; n++; } } A3[v * w + c] = q / n; }
  }
  // cells inside the walls take the darkest of the air next to them: corners darken a little, and nothing shines through a wall
  const nb = [1, -1, NX, -NX, NX * NY, -NX * NY]; let live = ok;
  for (let pass = 0; pass < 2; pass++) {
    const next = live.slice();
    for (let v = 0; v < N; v++) {
      if (live[v]) continue; let m = -1, f = 1e9;
      for (const o of nb) { const u = v + o; if (u < 0 || u >= N || !live[u]) continue; if (m < 0 || P[u * 3 + 1] < P[m * 3 + 1]) m = u; f = Math.min(f, Fp[u]); }
      if (m < 0) continue; next[v] = 1; Fp[v] = f; for (let c = 0; c < 3; c++) { P[v * 3 + c] = P[m * 3 + c]; D[v * 3 + c] = D[m * 3 + c]; }
    }
    live = next;
  }
  const A = VL.a.image.data, B = VL.b.image.data;
  for (let v = 0; v < N; v++) {
    const l = Math.max(1e-4, P[v * 3 + 1]); P[v * 3] += 0.03; P[v * 3 + 1] += 0.029; P[v * 3 + 2] += 0.029;       // never pitch black
    A[v * 4] = half(Math.min(8, P[v * 3])); A[v * 4 + 1] = half(Math.min(8, P[v * 3 + 1])); A[v * 4 + 2] = half(Math.min(8, P[v * 3 + 2])); A[v * 4 + 3] = half(Math.min(8, Fp[v]));
    B[v * 4] = half(D[v * 3] / l); B[v * 4 + 1] = half(D[v * 3 + 1] / l); B[v * 4 + 2] = half(D[v * 3 + 2] / l); B[v * 4 + 3] = half(1);
  }
  useLight();
}
