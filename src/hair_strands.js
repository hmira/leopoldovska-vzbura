// Hair as strands: cards laid over the head along a flow field, a moustache, brows and a mole that follow the face's
// expressions. Used by busts whose hair is what one knows them by (Havel: parted, tousled, curls behind the ears).
import * as THREE from 'three';
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const V3 = THREE.Vector3;

/** the head as a radius per direction from a centre: strands ride at a height over it and never enter the skull */
function headField(P, idx, c) {
  const NA = 144, NE = 72, r = new Float32Array(NA * NE), q = new V3();
  const put = (x, y, z) => { q.set(x - c.x, y - c.y, z - c.z); const l = q.length(); const a = ((Math.atan2(q.x, q.z) / (2 * Math.PI) + 1) % 1) * NA | 0, e = Math.min(NE - 1, (Math.asin(q.y / l) / Math.PI + 0.5) * NE | 0); const k = e * NA + a; if (l > r[k]) r[k] = l; };
  for (let t = 0; t < idx.length; t += 3) { const [i, j, k] = [idx[t], idx[t + 1], idx[t + 2]];
    for (const [u, v] of [[1, 0], [0, 1], [0, 0], [0.33, 0.33], [0.5, 0.5], [0.5, 0], [0, 0.5]]) { const w = 1 - u - v; put(P.getX(i) * u + P.getX(j) * v + P.getX(k) * w, P.getY(i) * u + P.getY(j) * v + P.getY(k) * w, P.getZ(i) * u + P.getZ(j) * v + P.getZ(k) * w); } }
  for (let it = 0; it < 60; it++) { let holes = 0; const o = r.slice(); for (let e = 0; e < NE; e++) for (let a = 0; a < NA; a++) { if (r[e * NA + a]) continue; let s = 0, n = 0; for (const [de, da] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const E = e + de; if (E < 0 || E >= NE) continue; const v = r[E * NA + (a + da + NA) % NA]; if (v) { s += v; n++; } } if (n) o[e * NA + a] = s / n; else holes++; } r.set(o); if (!holes) break; }
  for (let it = 0; it < 4; it++) { const o = r.slice(); for (let e = 1; e < NE - 1; e++) for (let a = 0; a < NA; a++) o[e * NA + a] = Math.max(r[e * NA + a] * 0.985, (r[e * NA + a] * 2 + r[(e - 1) * NA + a] + r[(e + 1) * NA + a] + r[e * NA + (a + 1) % NA] + r[e * NA + (a + NA - 1) % NA]) / 6); r.set(o); }
  return (d) => { const A = ((Math.atan2(d.x, d.z) / (2 * Math.PI) + 1) % 1) * NA - 0.5, E = Math.min(NE - 1.001, Math.max(0, (Math.asin(Math.max(-1, Math.min(1, d.y))) / Math.PI + 0.5) * NE - 0.5)); const a = Math.floor(A), e = Math.floor(E), u = A - a, v = E - e, g = (i, j) => r[Math.min(NE - 1, j) * NA + ((i % NA) + NA) % NA]; return (g(a, e) * (1 - u) + g(a + 1, e) * u) * (1 - v) + (g(a, e + 1) * (1 - u) + g(a + 1, e + 1) * u) * v; };
}

/** points spread evenly over the triangles that pass */
function scatter(P, idx, pass, n, R) {
  const T = [], cum = []; let s = 0; const a = new V3(), b = new V3(), c = new V3();
  for (let t = 0; t < idx.length; t += 3) { a.fromBufferAttribute(P, idx[t]); b.fromBufferAttribute(P, idx[t + 1]); c.fromBufferAttribute(P, idx[t + 2]); const m = new V3().add(a).add(b).add(c).divideScalar(3); const w = pass(m); if (w <= 0) continue; s += w * b.clone().sub(a).cross(c.clone().sub(a)).length(); T.push(t); cum.push(s); }
  const out = []; if (!T.length) return out;
  for (let i = 0; i < n; i++) { const x = R() * s; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; } let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const t = T[lo], w = 1 - u - v, I = [idx[t], idx[t + 1], idx[t + 2]]; out.push({ I, W: [w, u, v], p: new V3().addScaledVector(a.fromBufferAttribute(P, I[0]), w).addScaledVector(b.fromBufferAttribute(P, I[1]), u).addScaledVector(c.fromBufferAttribute(P, I[2]), v) }); }
  return out;
}

const shade = /* glsl */`
  vec3 T = normalize( vTan ), Vw = normalize( cameraPosition - vWP ), Nn = normalize( vNor );
  float tone = 0.0; vec3 spec = vec3( 0.0 );
  vec3 Ls[3]; Ls[0] = normalize( vec3( 0.5, 0.7, 1.0 ) ); Ls[1] = normalize( vec3( -0.8, 0.5, 0.5 ) ); Ls[2] = normalize( vec3( 0.0, 0.8, -1.0 ) );
  float Ks[3]; Ks[0] = 0.62; Ks[1] = 0.34; Ks[2] = 0.3;
  for ( int k = 0; k < 3; k++ ) { float tl = dot( T, Ls[k] ), nl = clamp( dot( Nn, Ls[k] ) * 0.6 + 0.4, 0.0, 1.0 ); vec3 H = normalize( Ls[k] + Vw ); float th = dot( T, H );
    tone += Ks[k] * sqrt( max( 0.0, 1.0 - tl * tl ) ) * nl; spec += Ks[k] * nl * ( pow( sqrt( max( 0.0, 1.0 - th * th ) ), 60.0 ) * 0.10 ); }
`;
/** strands lit by the scene's own lights (H.lit): Kajiya-Kay in place of the skin-like BRDF: soft along the strand, a white sheen by the root side and a coloured one behind it */
function hairLit(cards) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, alphaToCoverage: true, roughness: 1, metalness: 0 }); m.userData.uPx = { value: 1080 }; const gl = SHEEN;
  m.onBeforeCompile = (sh) => {
    if (!cards) sh.uniforms.uPx = m.userData.uPx;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 tan3; attribute vec3 nor3; attribute vec4 cd; varying vec3 vTan, vNor; varying vec4 vCd; ${cards ? '' : 'attribute float hw; uniform float uPx; varying float vThin;'}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vTan = normalMatrix * tan3; vNor = normalMatrix * nor3; vCd = cd;
      ${cards ? '' : `{ // a hair thinner than a pixel broke into dots: never drawn under 1.2 px, but as much more see-through
        float px = 2.0 * hw * length( modelViewMatrix[0].xyz ) * projectionMatrix[1][1] * 0.5 * uPx / max( 0.01, -mvPosition.z ), want = 1.2; vThin = clamp( px / want, 0.0, 1.0 );
        vec3 sd = cross( normalize( vTan ), normalize( -mvPosition.xyz ) ); float sl = length( sd ); if ( px < want && sl > 0.05 ) {
          float side = ( cd.x * 2.0 - 1.0 ) * sign( dot( sd, normalMatrix * cross( tan3, nor3 ) ) + 1e-6 ); mvPosition.xyz += sd / sl * side * ( want - px ) * 0.5 / px * 2.0 * hw * length( modelViewMatrix[0].xyz ); gl_Position = projectionMatrix * mvPosition; } }`}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      ${cards ? '' : 'varying float vThin;'} varying vec3 vTan, vNor; varying vec4 vCd; vec3 hT; float hD, hS;
      float h1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
      float n1( float x, float s ) { float i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( h1( i + s * 57.0 ), h1( i + 1.0 + s * 57.0 ), f ); }`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
      void RE_Direct_Hair( const in IncidentLight dl, const in vec3 gp, const in vec3 gn, const in vec3 gv, const in vec3 gcn, const in PhysicalMaterial material, inout ReflectedLight rl ) {
        float nl = dot( gn, dl.direction ), wrap = clamp( nl * 0.72 + 0.28, 0.0, 1.0 ), tl = dot( hT, dl.direction ), sl = sqrt( max( 0.0, 1.0 - tl * tl ) );
        vec3 H = normalize( dl.direction + gv ); float th1 = dot( normalize( hT + gn * ( 0.10 + 0.12 * hS ) ), H ), th2 = dot( normalize( hT - gn * ( 0.12 + 0.2 * hS ) ), H );
        float s1 = pow( max( 0.0, 1.0 - th1 * th1 ), 45.0 ), s2 = pow( max( 0.0, 1.0 - th2 * th2 ), 9.0 ), vis = smoothstep( -0.15, 0.45, nl ) * hD;
        rl.directDiffuse += dl.color * wrap * mix( 0.25, 1.0, hD ) * ( material.diffuseColor * ( 0.30 + 0.70 * sl ) * RECIPROCAL_PI * 1.15 + vis * ( vec3( ${(0.020 * gl).toFixed(4)} ) * s1 + sqrt( material.diffuseColor ) * material.diffuseColor * ${(0.30 * gl).toFixed(3)} * s2 ) );
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Hair`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        hS = vCd.z; hD = vCd.w;
        ${cards ? `float u = vCd.x + 0.10 * sin( vCd.y * 5.0 + vCd.z * 40.0 ) * vCd.y, st = 0.55 * n1( u * 9.0, vCd.z ) + 0.45 * n1( u * 21.0, vCd.z + 3.0 );
        float edge = smoothstep( 0.0, 0.22, vCd.x ) * smoothstep( 1.0, 0.78, vCd.x );
        diffuseColor.a = clamp( ( st * 1.25 + 0.30 - 0.85 * smoothstep( 0.45, 1.0, vCd.y ) - ( 1.0 - edge ) * 0.7 ) * 5.0, 0.0, 1.0 );
        if ( diffuseColor.a < 0.06 ) discard;
        diffuseColor.rgb *= mix( 0.62, 1.32, st );` : 'diffuseColor.a = clamp( vThin * 1.6 + 0.05 + 0.34 * ( vCd.z - 0.5 ), 0.14, 1.0 );   /* (samples covered twice do not add up) */'}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize( vNor ); hT = normalize( vTan );`)
      .replace('#include <opaque_fragment>', `outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse * mix( 0.22, 1.0, hD );
        vec3 hCap = diffuseColor.rgb * 6.0 + 0.12;   // single hairs flashed white (a window's light on a hair seen end on gives no finite value)
        if ( ! ( dot( outgoingLight, vec3( 1.0 ) ) < 1e3 ) ) outgoingLight = diffuseColor.rgb * 0.5; outgoingLight = min( outgoingLight, hCap );
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'strandsLit' + (cards ? 1 : 0) + (gl === 1 ? '' : 'g' + gl); return m;
}
let LIT = false, SHEEN = 1;   // SHEEN: H.sheen, how glossy the hair of the head is (1 = as before)
function hairMaterial(uni, cards) {
  if (LIT) return hairLit(cards);
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, alphaToCoverage: cards });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 tan3; attribute vec3 nor3; attribute vec4 cd; varying vec3 vTan, vNor, vWP; varying vec4 vCd;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vTan = mat3( modelMatrix ) * tan3; vNor = mat3( modelMatrix ) * nor3; vWP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vCd = cd;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vTan, vNor, vWP; varying vec4 vCd;   // u across, t along, seed, depth (0 buried … 1 on top)
      float h1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
      float n1( float x, float s ) { float i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f ); return mix( h1( i + s * 57.0 ), h1( i + 1.0 + s * 57.0 ), f ); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${cards ? `float u = vCd.x + 0.10 * sin( vCd.y * 5.0 + vCd.z * 40.0 ) * vCd.y, st = 0.55 * n1( u * 9.0, vCd.z ) + 0.45 * n1( u * 21.0, vCd.z + 3.0 );
        float edge = smoothstep( 0.0, 0.22, vCd.x ) * smoothstep( 1.0, 0.78, vCd.x );
        diffuseColor.a = clamp( ( st * 1.25 + 0.30 - 0.85 * smoothstep( 0.45, 1.0, vCd.y ) - ( 1.0 - edge ) * 0.7 ) * 5.0, 0.0, 1.0 );
        if ( diffuseColor.a < 0.06 ) discard;
        diffuseColor.rgb *= mix( 0.62, 1.32, st );` : ''}`)
      .replace('#include <opaque_fragment>', `${shade}
        outgoingLight = diffuseColor.rgb * ( 0.24 + 0.92 * tone ) * mix( 0.38, 1.08, vCd.w ) + spec * mix( vec3( 1.0 ), diffuseColor.rgb * 3.0, 0.6 ) * vCd.w;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'strands' + (cards ? 1 : 0); return m;
}

class Ribbons {
  constructor() { this.p = []; this.t = []; this.n = []; this.c = []; this.d = []; this.h = []; this.i = []; this.src = []; }
  // pts: centre line, nor: up vectors per point, w(t): half width, col(t), depth(t)
  add(pts, nor, w, col, depth, seed, src) {
    const n = pts.length, b0 = this.p.length / 3, T = new V3(), B = new V3();
    for (let k = 0; k < n; k++) { const t = k / (n - 1); T.subVectors(pts[Math.min(n - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize(); B.crossVectors(T, nor[k]).normalize().multiplyScalar(w(t)); const c = col(t), d = depth(t);
      for (const s of [-1, 1]) { this.p.push(pts[k].x + B.x * s, pts[k].y + B.y * s, pts[k].z + B.z * s); this.t.push(T.x, T.y, T.z); this.n.push(nor[k].x, nor[k].y, nor[k].z); this.c.push(c.r, c.g, c.b); this.d.push((s + 1) / 2, t, seed, d); this.h.push(Math.max(1e-6, w(t))); if (src) this.src.push(src); }
      if (k) { const a = b0 + k * 2; this.i.push(a - 2, a - 1, a, a, a - 1, a + 1); } }
  }
  mesh(name, cards, skin) {
    const g = new THREE.BufferGeometry(), F = (a, k) => new THREE.Float32BufferAttribute(a, k);
    g.setAttribute('position', F(this.p, 3)); g.setAttribute('tan3', F(this.t, 3)); g.setAttribute('nor3', F(this.n, 3)); g.setAttribute('color', F(this.c, 3)); g.setAttribute('cd', F(this.d, 4)); g.setIndex(this.i); if (LIT) g.setAttribute('normal', F(this.n, 3)); if (LIT && !cards) g.setAttribute('hw', F(this.h, 1));
    const m = new THREE.Mesh(g, hairMaterial({}, cards)); m.name = name; m.frustumCulled = false; if (LIT) { m.receiveShadow = true; m.castShadow = name === 'HairStrands'; }
    if (LIT && !cards) { const u = m.material.userData.uPx, z = new THREE.Vector2(); m.onBeforeRender = (r) => { const t = r.getRenderTarget(); u.value = t ? t.height : r.getDrawingBufferSize(z).y; }; }
    if (this.src.length) { const M = skin.geometry.morphAttributes.position; g.morphAttributes.position = M.map((A) => { const o = new Float32Array(this.src.length * 3); this.src.forEach((s, v) => { for (let j = 0; j < 3; j++) { const i = s.I[j], w = s.W[j]; o[v * 3] += A.getX(i) * w; o[v * 3 + 1] += A.getY(i) * w; o[v * 3 + 2] += A.getZ(i) * w; } }); return new THREE.BufferAttribute(o, 3); }); g.morphTargetsRelative = true; m.updateMorphTargets(); m.morphTargetInfluences = skin.morphTargetInfluences; m.morphTargetDictionary = skin.morphTargetDictionary; }
    skin.parent.add(m); m.position.copy(skin.position); m.quaternion.copy(skin.quaternion); m.scale.copy(skin.scale); return m;
  }
}

/** H.only (tuning): rebuild just 'hair' | 'beard' | 'brow'; the others stay as they are on the skin */
export function strandHair(skin, L, H) {
  const on = (g) => !H.only || H.only === g; LIT = !!H.lit;
  const R = rng(H.seed || 7), G = skin.geometry, P = G.attributes.position, idx = G.index.array, N = G.attributes.normal, U = G.attributes.uv;
  const zH = L.tragus_l[2] + 0.014, c = new V3(0, 0.02, zH - 0.012), col = (h) => new THREE.Color(h), top = col(H.top), low = col(H.low), tip = col(H.tip), HW = [];
  const HT = H.line, kut = (a) => (H.pravy ? H.pravy.line * sm(18, 36, -a) * sm(74, 60, -a) : 0) + (H.lavy ? H.lavy.line * sm(H.lavy.a0 ?? 14, H.lavy.a1 ?? 36, a) * sm(H.lavy.b1 ?? 66, H.lavy.b0 ?? 50, a) : 0), line = (a) => { const up = kut(a); a = Math.abs(a); let k = 0; while (k < HT.length - 2 && HT[k + 1][0] < a) k++; const u = Math.min(1, Math.max(0, (a - HT[k][0]) / (HT[k + 1][0] - HT[k][0]))); return HT[k][1] * (1 - u) + HT[k + 1][1] * u + up; };   // H.pravy { line, sweep }: his right temple alone, the hairline up by line, its hair combed back by sweep (Langoš: a bare corner on one side); H.lavy { line, a0, a1, b0, b1 }: the same on his left (Havel)
  const az = (p) => Math.atan2(p.x, p.z - zH) * 180 / Math.PI, ear = (p) => Math.hypot((p.y - L.tragus_l[1] - 0.002) / 0.034, (p.z - L.tragus_l[2] + 0.016) / 0.026) < 1 && Math.abs(p.x) > 0.06 || !!H.earX && Math.abs(p.x) > H.earX && p.y < 0.03 && p.z < L.tragus_l[2] + 0.006;
  const rad = headField(P, idx, c), xp = H.part, fs = H.fringe < 0 ? 1 : -1;   // fringe > 0 falls over the right corner of his forehead, < 0 over the left
  // a bald crown (Čarnogurský): a thin share of the roots (B.thin) over B.y, within |x| < B.x, in front of B.z
  const B0 = H.bald, bald = (m) => (B0 ? 1 - (1 - B0.thin) * sm(B0.y - 0.008, B0.y + 0.006, m.y) * (1 - sm(B0.x - (B0.soft || 0.007), B0.x + (B0.soft || 0.007), Math.abs(m.x) - B0.xz * (m.z - zH))) * sm(B0.z - 0.03, B0.z + 0.01, m.z) : 1);   // a horseshoe: bald within |x| < x (wider to the front by xz), over y
  const roots = !on('hair') ? [] : scatter(P, idx, (m) => (m.y > line(az(m)) - Math.abs(H.fringe || 0) * sm(8, 25, az(m) * fs) * sm(56, 42, az(m) * fs) && !ear(m) && !(H.hrdlo && m.y < -0.03 && m.z > H.hrdlo && Math.abs(m.x) < 0.045) && !(Math.abs(az(m)) > 58 && Math.abs(az(m)) < 84 && m.y < 0.014) ? (1 + 0.6 * sm(0.03, -0.02, m.y)) * bald(m) : 0), H.count, R);
  // the hairline thins out hair by hair (else its edge is the skin's triangles, a saw)
  if (H.lineJit && roots.length) { const R2 = rng(77), keep = roots.filter((r) => { const a = az(r.p), y = line(a) - Math.abs(H.fringe || 0) * sm(8, 25, a * fs) * sm(56, 42, a * fs); return Math.abs(a) > 75 || r.p.y > y + H.lineJit * R2() ** 1.5; }).filter((r) => { if (!H.azJit) return true; const a = Math.abs(az(r.p)); return a > 82 || r.p.y > line(a - H.azJit * R2() ** 1.4); }); roots.length = 0; for (const r of keep) roots.push(r); }
  // clumps: neighbours share a lock's wave and lean
  // H.stabil (a number: which lay of the hair): the locks stand at fixed directions from the head's middle, not at the first random roots, so a small change of the face does not comb the hair anew
  let locks = roots.slice(0, H.locks).map((r) => ({ p: r.p, a: R() * 6.28, b: R(), k: R() * 2 - 1, k2: R() * 2 - 1 }));
  if (H.stabil && roots.length) { const R3 = rng(H.stabil), L3 = []; for (let i = 0; i < 4000 && L3.length < H.locks; i++) { const y = R3() * 2 - 1, f = R3() * 6.2832, r = Math.sqrt(1 - y * y), l = { p: new V3(r * Math.cos(f), y, r * Math.sin(f)), a: R3() * 6.28, b: R3(), k: R3() * 2 - 1, k2: R3() * 2 - 1 }; l.p.multiplyScalar(rad(l.p)).add(c); const az_ = Math.abs(az(l.p)); if (l.p.y > (az_ < 75 ? line(az(l.p)) - 0.012 : -0.075) && !(H.bald && bald(l.p) < 0.5)) L3.push(l); } locks = L3; }
  const near = (p) => { let b = null, d = 1e9; for (const l of locks) { const q = l.p.distanceToSquared(p); if (q < d) { d = q; b = l; } } return b; };
  const tmpC = new THREE.Color();
  const batch = [], out = new Ribbons(), S = 11, dir = new V3(), d = new V3(), q = new V3(), tmp = new V3();
  for (const rt of roots) {
    const lk = near(rt.p), r0 = rt.p, crown = sm(-0.075, -0.125, r0.z) * sm(0.05, 0.08, r0.y), right = r0.x > xp + 0.005 * lk.k + (R() - 0.5) * 0.045 + crown * (R() - 0.5) * 0.09, sd = right ? 1 : -1, A = Math.abs(az(r0));
    const topness = (H.noTop ? 0 : 1) * sm(0.045, 0.085, r0.y) * sm(-0.16, -0.10, r0.z), back = sm(95, 130, A) * (1 - topness), side = 1 - Math.max(topness, back);
    const Ls = (topness * (right ? H.lenR : H.lenL) + side * H.lenS + back * H.lenB) * (0.72 + 0.4 * R()) * (0.85 + 0.3 * lk.b) * (1 - side) + side * Math.min(H.lenS * (0.72 + 0.4 * R()) * (0.85 + 0.3 * lk.b), Math.max(0.013 + 0.008 * R(), (r0.y - (A < 74 ? H.cut[0] : A < 102 ? H.cut[1] : H.cut[2])) * (0.9 + 0.3 * R()))) * (B0 ? 0.45 + 0.55 * Math.sqrt(bald(r0)) : 1) * (H.fade ? 0.4 + 0.6 * sm(H.fade[0], H.fade[1], Math.abs(az(r0))) : 1);
    const eB = (B0 ? 0.3 + 0.7 * Math.sqrt(bald(r0)) : 1) * (H.fade ? 0.25 + 0.75 * sm(H.fade[0], H.fade[1], Math.abs(az(r0))) : 1);   // at a bald crown's edge: short and flat, so it fades out
    const lay = Math.pow(R(), 0.7) * eB * (H.front && A < 76 ? 1 - H.front * (1 - sm(0.0, 0.026, r0.y - line(az(r0)))) : 1), Hh = (topness * H.volT * (0.75 + 0.25 * sm(-0.12, -0.02, r0.z)) + side * H.volS + back * H.volB) * (0.25 + 0.75 * lay) * Math.min(1, 0.12 + Ls / 0.03) * (0.88 + 0.24 * lk.b);
    const pts = [], nor = [], jit = (R() - 0.35) * 0.016 + 0.006 * lk.k; let end0 = -1; q.copy(r0); const step = Ls / (S - 1), calm = (1 - 0.75 * sm(0.035, 0.0, r0.y)) * (H.tidy && A < 80 ? 1 - H.tidy * (1 - sm(0.004, 0.02, r0.y - line(az(r0)))) : 1), stray = (calm * (R() - 0.5) * 0.35 + (R() < 0.09 ? (R() - 0.5) * (1.4 - topness) * (H.tidy ? 1 - H.tidy * sm(95, 60, A) : 1) : 0) * 1 + crown * (R() - 0.5) * 1.6) * (H.stray ?? 1);
    for (let k = 0; k < S; k++) {
      const t = k / (S - 1); d.subVectors(q, c).normalize();
      const sideP = H.noTop ? 1 : sm(0.05, 0.082, Math.abs(q.x)) * sm(0.085, 0.045, q.y), bk = sm(-0.09, -0.15, q.z);
      // the top: away from the parting over the forehead, forward first, then back; the sides: down and back; behind: down
      dir.set(sd * (right ? 0.75 : 1), -0.05, (right ? -0.75 : 0.45 - 1.2 * t) + 0.25 * lk.k2);
      if (H.back) { tmp.set(sd * 0.12 + 0.1 * lk.k2, -0.15, -1); dir.lerp(tmp, H.back * (1 - sideP)); }   // combed straight back (Čič): the top runs to the nape
      tmp.set(sd * 0.05, -1, -0.55 + 0.35 * lk.k); dir.lerp(tmp, sideP);
      const sw = H.pravy && r0.x < 0.004 ? H.pravy.sweep : H.sweep; if (sw) { tmp.set(0, -0.3 - 1.1 * sm(0.02, -0.02, q.y), -1); dir.normalize().lerp(tmp, sw * (1 - bk) * sm(-0.03, 0.0, q.y)); }   // the sides combed back from the hairline (its edge is then roots, not a row of falling hairs)
      const qa = Math.abs(az(q)), over = sm(66, 78, qa) * sm(120, 104, qa) * sm(0.06, 0.03, q.y); tmp.set(0, -0.5, -1); dir.lerp(tmp, over * 0.85);   // swept back over the ear
      const end = sm(0.55, 1, t) * sm(-0.01, -0.045, q.y); tmp.set(q.x * 3 + 1.1 * lk.k2 * end, -1 + 1.9 * end * (0.4 + lk.b), -0.05 + 0.3 * lk.k); dir.lerp(tmp, bk * (1 - over * 0.6));
      const wv = Math.sin(lk.a + t * (4.5 + 3 * lk.b)) * H.wave * (0.3 + t); tmp.crossVectors(d, dir).normalize(); dir.normalize().addScaledVector(tmp, wv + stray);
      dir.addScaledVector(d, -dir.dot(d)).normalize();
      const low_ = sm(0.02, -0.04, q.y) * sm(60, 100, A), curl = low_ * sm(0.45, 1, t) * H.curl * (0.3 + 1.4 * lk.b) + low_ * bk * 0.006, hgt = 0.0008 + Hh * (0.6 * topness + (1 - 0.6 * topness) * (1 - Math.pow(1 - Math.min(1, t * 3.4), 2))) * (1 - 0.35 * sm(0.6, 1, t) * (1 - low_)) + curl + (0.0025 * Math.sin(lk.a * 3 + t * 7) * t) + (H.quiff ? H.quiff * topness * sm(-0.07, -0.02, r0.z) * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (0.5 + 0.8 * lk.b) * lay : 0);
      const flat = 1 - 0.8 * sm(0.035, -0.008, q.y) * sm(100, 84, Math.abs(az(q))); const rr = rad(d) + hgt * flat; pts.push(new V3().copy(c).addScaledVector(d, Math.max(rr, 0.02))); nor.push(d.clone()); // cut to a line: over the ear's top, the sideburn before it, curls down the nape behind it
      const aq = Math.abs(az(q)), yMin = aq < 72 ? H.cut[0] : aq < 100 ? H.cut[0] + (H.cut[1] - H.cut[0]) * sm(72, 78, aq) : H.cut[1] + (H.cut[2] - H.cut[1]) * sm(100, 122, aq);
      if (end0 < 0 && k && q.y < yMin + jit) end0 = k; q.addScaledVector(dir, step);
      d.subVectors(q, c).normalize(); q.copy(c).addScaledVector(d, rad(d) + hgt * flat);
    }
    // a lone hair across the bare forehead reads as a scratch (H.bare: how far below the hairline a hair may lie, m)
    if (H.bare && (A < 76 || H.bareA) && pts.some((v, k) => { const a = az(v), b = Math.abs(a); return (end0 < 0 || k <= end0) && b < (H.bareA || 58) && v.z > 0 && v.y < line(a) - Math.abs(H.fringe || 0) * sm(8, 25, a * fs) * sm(56, 42, a * fs) - H.bare; })) continue;
    if (end0 > 0 && end0 < 4 && A < 104) continue;   // a stub: only crumbs before the ear
    // cut where the line passes, not squeezed against it: the ends stay thin and uneven
    if (end0 > 0 && end0 < S - 1) { const P0 = pts.map((v) => v.clone()), N0 = nor.map((v) => v.clone()), e = Math.max(1.5, end0); for (let k = 0; k < S; k++) { const x = k / (S - 1) * e, i = Math.min(S - 2, x | 0); pts[k].lerpVectors(P0[i], P0[i + 1], x - i); nor[k].lerpVectors(N0[i], N0[i + 1], x - i).normalize(); } }
    // long hair behind the ears falls straight beside the neck, it does not lie on it (hang 0..1: how much of its width it keeps)
    if (H.hang && A > 80) for (let k = 1; k < S; k++) { const u = sm(0.0, -0.035, pts[k].y) * H.hang, X = Math.abs(pts[k - 1].x) * (0.985 + 0.02 * lk.k2), sx = Math.sign(pts[k].x) || 1, x = Math.abs(pts[k].x); if (X > 0.02 && X > x) { pts[k].x = sx * (x + (X - x) * u); pts[k].z += 0.006 * u * lk.b; } }
    // long hair hangs in an easy line, it does not trace every step of the ear and the jaw's corner
    if (H.ease) for (let it = 0; it < H.ease; it++) for (let k = 1; k < S - 1; k++) { tmp.copy(pts[k - 1]).add(pts[k + 1]).multiplyScalar(0.5); if (tmp.distanceToSquared(c) >= pts[k].distanceToSquared(c) * 0.94) pts[k].lerp(tmp, 0.5); }
    // behind the ears and down the nape: each lock rolls into a loose curl, all its strands together
    { const cu = sm(0.03, -0.02, r0.y) * sm(100, 116, A) * (H.roll || 0) + (H.rollSide || 0) * sm(0.055, 0.03, r0.y) * sm(74, 84, A) * sm(118, 104, A); if (cu > 0.01) { const r = (0.0045 + 0.0055 * lk.b) * cu, tu = (lk.k > 0 ? 1 : -1) * (3.4 + 2.2 * Math.abs(lk.k2)); for (let k = 3; k < S; k++) { const t = (k / (S - 1) - 0.27) / 0.73, ph = tu * t; tmp.subVectors(pts[k], pts[k - 1]).normalize().cross(nor[k]).normalize(); pts[k].addScaledVector(tmp, r * Math.sin(ph) * Math.min(1, t * 2)).addScaledVector(nor[k], r * (1 - Math.cos(ph))); } } }
    // the front edge: finer, lighter, shorter hairs in the last centimetre, so the hairline is a transition and not a border (soft 0..1)
    const fr = Math.max(H.soft && A < 82 ? H.soft * (1 - sm(0.002, H.softW || 0.012, r0.y - line(az(r0)))) : 0, B0 && LIT ? 0.85 * (1 - sm(0.35, 0.98, bald(r0))) : 0);
    const dark = sm(0.075, -0.01, r0.y) * (0.75 + 0.25 * back) * (1 - 0.35 * sm(82, 66, A)), v = (0.82 + 0.36 * R() * (0.6 + 0.8 * lk.b)) * (H.pramen ? 1 + H.pramen * lk.k2 : 1),   // H.pramen 0..1: whole locks lighter and darker than their neighbours
      cc = top.clone().lerp(low, dark).multiplyScalar(v), ct = tip.clone().lerp(low, dark * 0.85).multiplyScalar(v);
    if (H.sides) { const Y = H.sidesY || [0.066, 0.044], g = sm(38, 58, A) * sm(Y[0], Y[1], r0.y + 0.008 * lk.k) * (H.sidesY ? 0.35 + 0.65 * R() : 0.75 + 0.25 * R()); cc.lerp(tmpC.set(H.sides[0]).multiplyScalar(v), g); ct.lerp(tmpC.set(H.sides[1]).multiplyScalar(v), g); }   // grey temples and sides under a darker top (Čič): [root, tip]
    let w0 = Math.min(H.width * (0.7 + 0.6 * R()), Ls * 0.075) * (1 - 0.45 * sm(0.05, 0.01, r0.y));
    // the cards turned a little off the head's surface: locks with an edge, not tiles
    const tw = (R() - 0.5) * 1.1; for (let k = 0; k < S; k++) { const T = tmp.subVectors(pts[Math.min(S - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize(); nor[k].applyAxisAngle(T, tw); }
    if (fr) { cc.lerp(ct, (B0 && LIT ? 0.15 : 0.6) * fr); w0 *= 1 - 0.6 * fr; }
    const sd1 = R();
    const dk = { k: 1 }; batch.push([lk, pts, dk, () => out.add(pts, nor, (t) => w0 * (H.lineJit ? 0.12 + 0.88 * sm(0, 0.3, t) : 0.55 + 0.45 * sm(0, 0.2, t)) * (1 - 0.72 * t * t), (t) => cc.clone().lerp(ct, t), (t) => (H.lit ? 0.5 + 0.25 * topness + (0.5 - 0.25 * topness) * sm(0, 0.35, t) : 0.18 + 0.42 * topness + (0.82 - 0.42 * topness) * sm(0, 0.35, t)) * (0.45 + 0.55 * lay) * dk.k, sd1, null)]);
  }
  // locks: each strand leans towards its lock's middle, most at the tip; the hairs between two locks lie darker (clump 0..1)
  if (H.clump) { const by = new Map(); for (const b of batch) { let g = by.get(b[0]); if (!g) by.set(b[0], g = []); g.push(b); }
    for (const g of by.values()) { let gd = g[0], bd = 1e9; for (const b of g) { const q2 = b[1][0].distanceToSquared(b[0].p); if (q2 < bd) { bd = q2; gd = b; } }
      const G0 = gd[1].map((v) => v.clone()); let rm = 1e-4; for (const b of g) rm = Math.max(rm, b[1][0].distanceTo(G0[0]));
      for (const b of g) { const o = new V3().subVectors(b[1][0], G0[0]), e = Math.min(1, o.length() / rm); b[2].k = 1 - (0.55 + (H.medzi || 0)) * H.clump * e * e;   /* H.medzi: deeper shade between two locks */
        if (b !== gd) for (let k = 1; k < S; k++) { const t = k / (S - 1), r0_ = b[1][k].distanceTo(c); tmp.copy(G0[k]).addScaledVector(o, 0.45); if (tmp.distanceTo(b[1][k]) > 0.03) continue; b[1][k].lerp(tmp, H.clump * 0.8 * Math.pow(t, 1.2)); d.subVectors(b[1][k], c); const l = d.length(); if (l < r0_) b[1][k].copy(c).addScaledVector(d, (0.4 * l + 0.6 * r0_) / l); } } } }
  // curls that stand off the head behind and over the ears (Havel): each a loose spiral lock, out from the skull, then hanging
  if (H.tufts && on('hair')) { const F = H.tufts, rs = scatter(P, idx, (m) => { const a = Math.abs(az(m)); return a > (F.a0 || 93) && a < (F.a1 || 150) && m.y > (F.y0 ?? -0.055) && m.y < (F.y1 ?? 0.03) && !ear(m) ? 1 : 0; }, F.n, R), e1 = new V3(), e2 = new V3(), ax = new V3(), p0 = new V3();
    for (const r of rs) { const l = F.len * (0.65 + 0.7 * R()), rad0 = F.r * (0.6 + 0.8 * R()), tn = (R() < 0.5 ? 1 : -1) * F.turns * (0.7 + 0.6 * R()), ph = R() * 6.28, tone = (0.75 + 0.5 * R()) * (F.jas ?? 1), hang = 0.4 + 0.5 * R(), fw = (R() - 0.35) * 0.7, sg = Math.sign(r.p.x);
      for (let j = 0; j < F.per; j++) { const oa = R() * 6.28, or = Math.sqrt(R()) * F.w, pts = [], nor = [], lj = l * (0.7 + 0.4 * R()), wob = (R() - 0.5) * 0.6; p0.copy(r.p);
        for (let k = 0; k < S; k++) { const t = k / (S - 1); ax.subVectors(r.p, c); ax.y *= 0.3; ax.normalize(); ax.x += sg * F.out * (1 - t); ax.z += fw * t; ax.y -= hang * 2.2 * t * t + 0.25; if (t > 0.65) ax.y += (t - 0.65) * 3 * F.flick; ax.normalize();
          if (k) p0.addScaledVector(ax, lj / (S - 1)); e1.set(0, 1, 0).cross(ax).normalize(); e2.crossVectors(ax, e1); const a = ph + tn * 6.28 * t + wob * t, rr = rad0 * sm(0, 0.35, t), q2 = p0.clone().addScaledVector(e1, Math.cos(a) * rr + Math.cos(oa) * or * (1 - 0.6 * t)).addScaledVector(e2, Math.sin(a) * rr + Math.sin(oa) * or * (1 - 0.6 * t)); pts.push(q2); nor.push(e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)).lerp(ax.clone().set(sg, 0.4, 0.3), 0.5).normalize()); }
        const cc = col((H.sides || [H.low])[0]).lerp(top, 0.25).multiplyScalar(tone * (0.8 + 0.4 * R())), ct = col((H.sides || [0, H.tip])[1]).lerp(tip, 0.3).multiplyScalar(tone * (0.8 + 0.4 * R())), dp = 0.45 + 0.55 * R();
        out.add(pts, nor, (t) => H.width * (1 - 0.7 * t * t), (t) => cc.clone().lerp(ct, t), (t) => (0.35 + 0.65 * sm(0, 0.4, t)) * dp, R(), null); } } }
  for (const b of batch) b[3]();
  SHEEN = H.sheen ?? 1; const hair = on('hair') ? out.mesh('HairStrands', true, skin) : null; SHEEN = 1;

  // short hairs in the skin: moustache, brows (brow.x0, x1: where they begin and end, m from the middle; brow.mono 0..1: how dense they are over the nose, brows that meet: Polgári)
  const face = (reg, n, fdir, len, wid, lift, c0, c1, K = 5, stay = 0) => {   // K: points per hair (each costs 52 expressions of memory); stay: no root where a blink moves the skin by more than this (a brow hair must not ride down on the lid)
    const dic = skin.morphTargetDictionary || {}, bl = stay ? ['eyeBlinkLeft', 'eyeBlinkRight'].map((k) => skin.geometry.morphAttributes.position?.[dic[k]]).filter(Boolean) : [];
    const o = new Ribbons(), rs = scatter(P, idx, reg, n, R), nn = new V3();
    for (const r of rs) {
      if (bl.some((A) => { let y = 0; for (let j = 0; j < 3; j++) y += A.getY(r.I[j]) * r.W[j]; return Math.abs(y) > stay; })) continue;
      nn.set(0, 0, 0); for (let j = 0; j < 3; j++) nn.addScaledVector(tmp.fromBufferAttribute(N, r.I[j]), r.W[j]); nn.normalize(); if (nn.z < -0.2 && Math.abs(r.p.x) < 0.05) continue;
      const D = fdir(r.p, new V3()); D.x += (R() - 0.5) * 0.45; D.y += (R() - 0.5) * 0.3; D.addScaledVector(nn, -D.dot(nn)).normalize();
      const l = len(r.p) * (0.65 + 0.6 * R()), h = lift * (0.45 + 0.8 * R()), pts = [], nor = [], bend = (R() - 0.5) * 0.5; tmp.crossVectors(nn, D);
      for (let k = 0; k < K; k++) { const t = k / (K - 1); pts.push(new V3().copy(r.p).addScaledVector(D, l * t).addScaledVector(tmp, l * bend * t * t).addScaledVector(nn, 0.0002 + h * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62)).add(new V3(0, 0, -l * 0.10 * t * t))); nor.push(nn.clone().applyAxisAngle(D, (R() - 0.5) * 0.8)); }
      const cc = col(c0).lerp(col(c1), R()).multiplyScalar(0.7 + 0.5 * R()), dl = 0.35 + 0.65 * R(); o.add(pts, nor, (t) => wid * (1 - 0.8 * t), () => cc, (t) => (0.35 + 0.65 * t) * (0.5 + 0.5 * dl), R(), r);
    }
    return o;
  };
  const sn = L.subnasale, ul = L.upper_lip_top, mc = L.mouth_corner_l, mw = Math.abs(mc[0]);
  if (H.moust && on('beard')) { const M = H.moust, wx = mw + (M.wide ?? 0.009), yT = (x) => sn[1] - 0.001 + (M.top || 0) - (M.fall ?? 0.010) * sm(0.006, mw + 0.004, x), yB = (x) => ul[1] + 0.0014 - (M.over || 0) - (ul[1] - mc[1] + (M.low ?? 0.0035)) * sm(0.004, mw, x) - (M.droop ?? 0.011) * sm(mw - 0.003, mw + 0.004, x);   // wide: past the mouth's corner, droop: how far its ends hang, over: down over the lip
    face((p) => { const x = Math.abs(p.x); if (p.z < mc[2] - 0.016 || x > wx || U.count === 0) return 0; return p.y < yT(x) && p.y > yB(x) ? (1 - (M.medzera ?? 0.8) * sm(0.0045, 0.0005, x)) * (M.thin ? 1 - M.thin * sm(mw - 0.004, wx, x) : 1) * (0.35 + 0.65 * sm(yB(x), yB(x) + 0.004, p.y)) * (0.3 + 0.7 * sm(yT(x), yT(x) - 0.005, p.y)) * (1 - 0.5 * sm(mw * 0.7, wx, x)) : 0; }, M.n, (p, v) => v.set(Math.sign(p.x) * (M.out ?? 1) * (0.35 + 1.0 * sm(0, mw * 0.7, Math.abs(p.x)) - 0.7 * sm(mw * 0.8, mw + 0.004, Math.abs(p.x))), -1, 0), () => M.len, M.w, M.lift, M.c0, M.c1).mesh('Moustache', false, skin); }
  if (H.brow && on('brow')) { const B = H.brow, bi = L.brow_mid_l, x0 = B.x0 ?? 0.012, x1 = B.x1 ?? 0.052, yc = (x) => bi[1] + B.dy + B.arch * Math.sin(Math.PI * Math.min(1, Math.max(0, (x - x0) / (x1 - x0))) ** 0.9) - B.drop * sm(0.03, x1, x) - (B.inn || 0) * sm(0.030, x0, x);
    face((p) => { const x = Math.abs(p.x); if (x < x0 || x > x1 || p.z < bi[2] - 0.034) return 0; const hw = B.h * (0.75 + 0.35 * sm(x0, 0.02, x)) * (1 - 0.55 * sm(0.035, x1, x)); return Math.abs(p.y - yc(x)) < hw ? (B.mono ? B.mono + (1 - B.mono) * sm(0.005, 0.013, x) : 1) : 0; }, B.n, (p, v) => v.set(Math.sign(p.x), (B.rise ?? 0.75) - 1.1 * sm(B.mono ? 0.012 : x0, 0.03, Math.abs(p.x)) + (B.mono ? 0.5 * sm(0.013, 0.004, Math.abs(p.x)) : 0), 0), () => B.len, B.w, B.lift, B.c0, B.c1, 5, B.stay || 0).mesh('BrowHairs', false, skin); }
  if (H.burn && on('beard')) { const B = H.burn; face((p) => { const a = Math.abs(az(p)); const e = 2.2 * Math.sin(p.y * 900) + 1.6 * Math.sin(p.y * 2100 + 1) + 17 * sm(0.012, B.y, p.y); return a > 54 && a < 97 && !ear(p) && p.y < 0.022 && p.y > B.y ? sm(55 + (B.a0 || 0), 66 + (B.a0 || 0), a - e) * sm(B.y, B.y + 0.016, p.y) : 0; }, B.n, (p, v) => v.set(0, -1, -0.35), () => B.len, B.w, B.lift, B.c0, B.c1).mesh('Sideburns', false, skin); }
  // a chin beard (Langoš 1990): from under the lower lip over the chin, a little under it; C.w its half width at the chin, C.jaw how far it reaches up the jaw (0..1)
  if (H.chin && on('beard')) { const C = H.chin, lb = L.lower_lip_bottom, me = L.menton, po = L.pogonion, go = L.gonion_l;
    face((p) => { const x = Math.abs(p.x); if (p.z < go[2] - 0.004 || U.count === 0) return 0; const yTop = lb[1] - 0.003 - 0.006 * sm(0, mw, x), w = C.w + (C.jaw || 0) * 0.04 * sm(me[1] + 0.01, lb[1], p.y);
      const side = (C.jaw || 0) * sm(mw, mw + 0.03, x) * sm(go[1] - 0.01, go[1] + 0.012, p.y + 0.6 * (x - mw)) * (1 - sm(lb[1] - 0.004, lb[1] + 0.01, p.y));
      const core = p.y < yTop && p.y > me[1] - (C.under || 0.008) && x < w ? (0.4 + 0.6 * sm(yTop, yTop - 0.006, p.y)) * (1 - sm(w - 0.008, w, x)) : 0;
      const mcy = L.mouth_corner_l[1], link = C.link ? C.link * sm(mw - 0.007, mw - 0.003, x) * (1 - sm(mw + 0.004, mw + 0.008, x)) * sm(yTop - 0.006, yTop, p.y) * (1 - sm(mcy + 0.002, mcy + 0.006, p.y)) : 0;   // moustache's ends down to the beard
      return Math.max(core, side * 0.7, link); }, C.n, (p, v) => v.set(Math.sign(p.x) * 0.25, -1, p.y < me[1] + 0.006 ? -0.8 : 0.15), () => C.len, C.w0 || 0.00014, C.lift, C.c0, C.c1).mesh('Beard', false, skin); }
  // a full short beard along the jaw (Langoš): from the chin up the jaw's edge to the ear, where the hair begins. band: its height over the
  // jaw's edge at the side, chin: over the chin (to under the lip), under: below the edge, up: how high before the ear it starts
  if (H.jawBeard && on('beard')) { const C = H.jawBeard, lb = L.lower_lip_bottom, me = L.menton, go = L.gonion_l, tg = L.tragus_l, aG = Math.abs(az(new V3(go[0], 0, go[2]))), aT = Math.abs(az(new V3(tg[0], 0, tg[2]))) - 8, soul = C.soul ?? 0.5;
    const edge = (a) => (a < aG ? me[1] + (go[1] - me[1]) * Math.pow(a / aG, 1.6) : go[1] + (tg[1] + (C.up || 0) - go[1]) * Math.min(1, (a - aG) / (aT - aG)));
    const reg = (p, ex = 0) => { const a = Math.abs(az(p)), x = Math.abs(p.x); if (a > aT + 3 || ear(p) || p.y > tg[1] + (C.up || 0) + 0.01) return 0; const y0 = edge(a), wob = 0.0012 * Math.sin(p.x * 700) + 0.0009 * Math.sin(p.z * 1300 + p.y * 500);
      const mid = sm(mw + 0.016, mw - 0.004, x), top = C.band + (C.chin - C.band) * mid + wob * (1 + (C.soft || 0) * 3) + ex, h = p.y - y0; if (h < -C.under || h > top || p.y > lb[1] - 0.002 - 0.004 * sm(0, mw, x) + 0.2 * sm(mw - 0.002, mw + 0.006, x)) return 0;
      const bare = 1 - (1 - soul) * sm(0.004, 0.007, x) * sm(mw - 0.002, mw - 0.007, x) * sm(lb[1] - 0.012, lb[1] - 0.005, p.y);   // the bare patches beside the tuft under the lip
      return (C.soft ? sm(top, top * 0.35 * (1 - C.soft), h) ** (1 + C.soft) * (1 - (C.sideThin || 0) * sm(12, aG, a)) : sm(top, top * 0.35, h)) * sm(-C.under, -C.under * 0.4, h) * (0.75 + 0.25 * sm(aT, aG, a)) * bare; };
    face(reg, C.n, (p, v) => v.set(Math.sign(p.x) * 0.15, -1, sm(20, 60, Math.abs(az(p))) * -0.45 + (p.y < me[1] + 0.004 ? -0.7 : 0.1)), (p) => C.len * (0.6 + 0.4 * sm(aG, 10, Math.abs(az(p)))), C.w0 || 0.00014, C.lift, C.c0, C.c1, 3).mesh('JawBeard', false, skin);
    if (C.stubble) face((p) => reg(p, C.cheek || 0) ** 1.6, C.stubble, (p, v) => v.set(0, -1, -0.2), () => C.sl || 0.0028, C.sw || 0.00028, 0.0004, C.c0, C.c0, 2).mesh('Stubble', false, skin);   // short dark hairs under it: no bare skin between the long ones
    if (C.tuft) face((p) => { const x = Math.abs(p.x), d = lb[1] - p.y; return p.z < mc[2] ? 0 : sm(0.0085, 0.002, x + 0.15 * d) * sm(-0.004, 0.0005, d) * sm(0.017, 0.007, d); }, C.tuft, (p, v) => v.set(Math.sign(p.x) * -0.12, -1, 0.1), () => C.len * 0.85, C.w0 || 0.00014, C.lift, C.c0, C.c1).mesh('Beard', false, skin);   // the tuft under the lip
    if (C.link) face((p) => { const x = Math.abs(p.x), mcy = mc[1]; return p.z < mc[2] - 0.02 ? 0 : sm(mw - 0.003, mw + 0.001, x) * (1 - sm(mw + 0.005, mw + 0.009, x)) * sm(lb[1] - 0.014, lb[1] - 0.008, p.y) * (1 - sm(mcy + 0.001, mcy + 0.005, p.y)); }, Math.round(C.n * 0.07 * C.link), (p, v) => v.set(Math.sign(p.x) * 0.1, -1, 0), () => C.len * 0.8, C.w0 || 0.00014, C.lift, C.c0, C.c1).mesh('Beard', false, skin); }
  if (H.mole && on('brow')) { const [mx, my, mr, mcol, mem = 0.6, mdeep = 0.35] = H.mole; let bi = -1, bd = 1e9; for (let i = 0; i < P.count; i++) { if (P.getZ(i) < -0.02) continue; const q2 = (P.getX(i) - mx) ** 2 + (P.getY(i) - my) ** 2 - P.getZ(i) * 1e-5; if (q2 < bd) { bd = q2; bi = i; } }
    const g = new THREE.SphereGeometry(mr, 14, 10), n = new V3().fromBufferAttribute(N, bi), p = new V3().fromBufferAttribute(P, bi).addScaledVector(n, -mr * mdeep), M = skin.geometry.morphAttributes.position; g.translate(p.x, p.y, p.z);
    g.morphAttributes.position = M.map((A) => { const o = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < o.length; i += 3) { o[i] = A.getX(bi); o[i + 1] = A.getY(bi); o[i + 2] = A.getZ(bi); } return new THREE.BufferAttribute(o, 3); }); g.morphTargetsRelative = true;
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: mcol, roughness: 0.8, emissive: mcol, emissiveIntensity: mem })); m.name = 'Mole'; m.frustumCulled = false; m.updateMorphTargets(); m.morphTargetInfluences = skin.morphTargetInfluences; m.morphTargetDictionary = skin.morphTargetDictionary; skin.parent.add(m); m.position.copy(skin.position); m.quaternion.copy(skin.quaternion); m.scale.copy(skin.scale); }
  return hair;
}

/** Strands kept as a few numbers each (blender/people/pack_man.py: centre line, half width, colour at both ends, depth) drawn as the busts' are: for the prisoners, twenty heads at once. */
export function packedStrands(buf, { castShadow = true, share = 1 } = {}) {
  const n0 = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n0))); let o = 4 + n0; const take = (T, n) => { const a = new T(buf, o, n); o += a.byteLength; o += o % 2; return a; }, out = [];
  for (const g of H.groups) { const n = g.c, K = g.k, S = H.scale, P = take(Int16Array, n * K * 3), N = take(Int8Array, n * K * 3), W = take(Uint8Array, n * K), A = take(Uint8Array, n * 3), Z = take(Uint8Array, n * 3), sd = take(Uint8Array, n), dp = take(Uint8Array, n * K), M = g.m ? take(Int16Array, n * 15) : null;
    const V = n * K * 2, pos = new Float32Array(V * 3), tan = new Int8Array(V * 4), nor = new Int8Array(V * 4), col = new Uint8Array(V * 4), cd = new Uint8Array(V * 4), hw = g.n === 'HairStrands' ? null : new Float32Array(V), I = new Uint32Array(n * (K - 1) * 6), T = new V3(), B = new V3(), U = new V3(), mor = M ? [0, 1, 2, 3, 4].map(() => new Float32Array(V * 3)) : null; let q = 0;
    for (let s = 0; s < n; s++) for (let k = 0; k < K; k++) { const c = (s * K + k) * 3, a = (s * K + Math.max(0, k - 1)) * 3, b = (s * K + Math.min(K - 1, k + 1)) * 3, t = k / (K - 1), w = Math.max(1e-6, W[s * K + k] / 255 * g.hw);
      T.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]).normalize(); U.set(N[c], N[c + 1], N[c + 2]).normalize(); B.crossVectors(T, U).normalize().multiplyScalar(w);
      for (const e of [-1, 1]) { const v = (s * K + k) * 2 + (e + 1) / 2, v3 = v * 3, v4 = v * 4; pos[v3] = P[c] * S + B.x * e; pos[v3 + 1] = P[c + 1] * S + B.y * e; pos[v3 + 2] = P[c + 2] * S + B.z * e;
        tan[v4] = T.x * 127; tan[v4 + 1] = T.y * 127; tan[v4 + 2] = T.z * 127; nor[v4] = U.x * 127; nor[v4 + 1] = U.y * 127; nor[v4 + 2] = U.z * 127;
        for (let j = 0; j < 3; j++) { const x = A[s * 3 + j] / 255, y = Z[s * 3 + j] / 255; col[v4 + j] = Math.min(255, (x * x * (1 - t) + y * y * t) * g.cs * 255 + 0.5); } col[v4 + 3] = 255; cd[v4] = (e + 1) / 2 * 255; cd[v4 + 1] = t * 255; cd[v4 + 2] = sd[s]; cd[v4 + 3] = dp[s * K + k]; if (hw) hw[v] = w;
        if (mor) for (let m = 0; m < 5; m++) for (let j = 0; j < 3; j++) mor[m][v3 + j] = M[(s * 5 + m) * 3 + j] * S; }
      if (k) { const v = (s * K + k) * 2; I[q++] = v - 2; I[q++] = v - 1; I[q++] = v; I[q++] = v; I[q++] = v - 1; I[q++] = v + 1; } }
    const G = new THREE.BufferGeometry(), F = (a, k, nz) => new THREE.BufferAttribute(a, k, nz); G.setAttribute('position', F(pos, 3)); G.setAttribute('tan3', F(tan, 4, true)); G.setAttribute('nor3', F(nor, 4, true)); G.setAttribute('normal', F(nor, 4, true)); G.setAttribute('color', F(col, 4, true)); G.setAttribute('cd', F(cd, 4, true)); if (hw) G.setAttribute('hw', F(hw, 1)); G.setIndex(F(I, 1));
    if (mor) { G.morphAttributes.position = mor.map((a) => F(a, 3)); G.morphTargetsRelative = true; }
    SHEEN = g.n === 'HairStrands' ? H.sheen : 1; LIT = true; const cards = !hw, mt = hairLit(cards), m = new THREE.Mesh(G, mt); SHEEN = 1; m.name = g.n; m.receiveShadow = true; m.castShadow = castShadow && cards; m.userData.strand = (K - 1) * 6; m.userData.strands = n;
    if (!cards) { const u = mt.userData.uPx, z = new THREE.Vector2(); m.onBeforeRender = (r) => { const t = r.getRenderTarget(); u.value = t ? t.height : r.getDrawingBufferSize(z).y; }; }
    if (mor) m.updateMorphTargets(); out.push(m); }
  return { meshes: out, info: H.info };
}
