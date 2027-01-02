// Leopoldovská vzbura — the prisoners (blender/people, .a2f/ict/vazen.py): invented heads drawn the way the busts are (the same
// skin light, the same strands of hair), on bodies in the blue Leopoldov uniform. One man = <id>.glb + <id>_head(.n).jpg + <id>_hair.bin.
import * as THREE from 'three';
import { packedStrands } from './hair_strands.js';
import { softSkin } from './bust_look.js';
import { bloodable } from './blood_mat.js';

const tl = new THREE.TextureLoader(), cache = new Map();
export function manTex(url, srgb, wrap = false) {
  if (!cache.has(url)) cache.set(url, tl.loadAsync(url).then((t) => { t.flipY = false; t.anisotropy = 8; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }));
  return cache.get(url);
}
const EX = ['Blink', 'Jaw', 'Angry', 'Fear', 'Smile'];
export const FACES = EX;

/** Worn work cotton: the sheet's dye, seams and creases, the twill's own relief close by, the occlusion baked per vertex, a dull nap at grazing angles. tone: this man's washing. */
export function uniformMat(map, normalMap, weave, { tone = 1, tint = [1, 1, 1] } = {}) {
  const m = new THREE.MeshStandardMaterial({ name: 'Uniform', map, normalMap, normalScale: new THREE.Vector2(1.15, 1.15), roughness: 0.96, metalness: 0, vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 0.55 });
  m.color.setRGB(tone * tint[0], tone * tint[1], tone * tint[2]); m.userData.weave = weave;
  m.onBeforeCompile = (s) => { s.uniforms.uWeave = { value: weave };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uWeave;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float far = smoothstep( 4.5, 1.2, length( vViewPosition ) ) * smoothstep( 0.10, 0.04, max( length( dFdx( vNormalMapUv ) ), length( dFdy( vNormalMapUv ) ) ) * 31.0 * 8.0 ); if ( far > 0.0 ) { vec3 wv = texture2D( uWeave, vNormalMapUv * 31.0 ).xyz * 2.0 - 1.0; normal = normalize( normal + tbn * vec3( wv.xy * 0.42 * far, 0.0 ) ); } }`)
      .replace('#include <opaque_fragment>', `{ float gz = 1.0 - abs( dot( normal, normalize( vViewPosition ) ) ); outgoingLight += diffuseColor.rgb * pow( gz, 3.0 ) * 0.35 * dot( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3( 0.6 ) ); }
      #include <opaque_fragment>`); };
  m.customProgramCacheKey = () => 'leopoldov'; return m;
}

/** The eye's picture: a white that is not white, veins at its rim, an iris with fibres, its dark edge, the lid's shadow on top. */
function eyePic(iris, seed) {
  const n = 160, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), I = g.createImageData(n, n), s = (v) => Math.max(0, Math.min(255, 255 * Math.max(0, v) ** (1 / 2.2))), ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x + 0.5) / n - 0.5, v = (y + 0.5) / n - 0.5, r = Math.hypot(u, v), a = Math.atan2(v, u), fib = 0.78 + 0.22 * Math.sin(a * 23 + seed + 3 * Math.sin(a * 7)) * Math.sin(a * 41 + r * 90), k = ss(0.131, 0.122, r), rim = 1 - 0.7 * ss(0.098, 0.128, r), pu = ss(0.041, 0.047, r), lid = 0.42 + 0.58 * ss(-0.115, 0.005, v), red = ss(0.12, 0.3, r) * (0.5 + 0.5 * Math.sin(a * 13 + 40 * r + seed));
    const w = [0.44 - 0.02 * red, 0.385 - 0.10 * red, 0.35 - 0.10 * red], inn = 1 + 0.9 * ss(0.085, 0.05, r);
    for (let j = 0; j < 3; j++) I.data[(y * n + x) * 4 + j] = s((w[j] * (1 - k) + iris[j] * 1.5 * fib * rim * inn * pu * k + 0.002) * lid); I.data[(y * n + x) * 4 + 3] = 255; }
  g.putImageData(I, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; return t;
}

/** Whose files a man is made of: his own, or (his body not built yet: blender/people/run_all.py) one of the finished men's, with another face. */
const DONE = ['maros', 'pupkac', 'dedo', 'gejza', 'fuzac', 'robo'];
export async function manSource(base, id) {
  const ok = await fetch(base + 'models/crowd/' + id + '_hair.bin', { method: 'HEAD' }).then((r) => r.ok).catch(() => false); if (ok) return { src: id, twin: null };
  let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973; return { src: DONE[h % DONE.length], twin: { seed: id, hair: ['#2a1c12', '#4a3423', '#8d8a86', '#6b4526', '#17120e'][h % 5], shaved: h % 4 === 1 } };
}

/** Everything a man's look needs from the disk (his glb is loaded by the caller). */
export async function manParts(base, id) {
  const M = base + 'models/crowd/', [head, headn, bin, uc, un, uw, hands, shoes] = await Promise.all([manTex(M + id + '_head.jpg', true), manTex(M + id + '_headn.jpg'), fetch(M + id + '_hair.bin').then((r) => { if (!r.ok) throw new Error(id + ' hair ' + r.status); return r.arrayBuffer(); }),
    manTex(M + 'uniform_color.jpg', true), manTex(M + 'uniform_normal.jpg'), manTex(M + 'uniform_weave.png', false, true), manTex(base + 'models/bodies/hands.jpg', true), manTex(base + 'models/bodies/shoes.jpg', true)]);
  return { head, headn, bin, uc, un, uw, hands, shoes };
}
const rnd = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 99991; return (k) => { const x = Math.sin(h * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); }; };

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** A second man out of one head: the whole head (skin, lashes, hair, all of it) bent by one smooth field, so nothing comes apart. E: between the eyes. */
function faceField(r, E) {
  const q = (k) => 2 * r(k) - 1, jaw = q(11) * 0.075, len = q(12) * 0.075, nz = q(13) * 0.0045, nw = q(14) * 0.24, br = q(15) * 0.0028, ch = q(16) * 0.006, ck = q(17) * 0.004, top = q(18) * 0.05, nl = q(19) * 0.005;
  return (v) => { const x = v.x - E.x, y = v.y - E.y, z = v.z - E.z, f = 1 - sm(-0.115, -0.165, y), lo = sm(-0.02, -0.085, y) * f, g = (a, b, c, s) => Math.exp(-(((x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2) / (s * s))), n = g(0, -0.034, 0.02, 0.022), sd = Math.sign(x) || 1;
    v.x += x * jaw * lo + x * nw * n + sd * ck * g(sd * 0.05, -0.045, -0.02, 0.03); v.y += (y < 0 ? Math.min(0, y + 0.02) * len * f : Math.max(0, y - 0.02) * top) - nl * n; v.z += nz * n + br * g(0, 0.024, 0.005, 0.03) + ch * g(0, -0.108, 0.005, 0.028); return v; };
}
function bend(geo, fn, back = false) {
  const g = geo.clone(), P = g.attributes.position, a = new Float32Array(P.count * 3), v = new THREE.Vector3(), s = back ? -1 : 1;
  for (let i = 0; i < P.count; i++) { v.set(P.getX(i) * s, P.getY(i), P.getZ(i) * s); fn(v); a[i * 3] = v.x * s; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z * s; }
  g.setAttribute('position', new THREE.BufferAttribute(a, 3)); return g;
}
const _w = new THREE.Vector3(), HAIRC = new THREE.Color();

/** The inside of the mouth (its strip of the head's picture, v > 0.9) takes no shine: the dark throat reflected the room as a grey pane. */
function matMouth(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m); m.onBeforeCompile = (s, r) => { was.call(m, s, r); s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'if (vMapUv.y > 0.9) outgoingLight = reflectedLight.directDiffuse * 0.6 + reflectedLight.indirectDiffuse;\n#include <opaque_fragment>'); };
  const k = key(); m.customProgramCacheKey = () => k + 'mouth';
}

/** The jacket and its collar win over the shirt's collar wherever the two lie within a centimetre of each other: in turned poses the white came
 *  through the blue in splinters. Only the outer side (attribute aOut, m) and only in depth, nothing moves. */
function overShirt(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m); m.onBeforeCompile = (s, r) => { was.call(m, s, r); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aOut;')
    .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 nr = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - aOut / max( 0.2, length( mvPosition.xyz ) ) ), 1.0 ); gl_Position.z = nr.z / nr.w * gl_Position.w; }'); };
  const k = key(); m.customProgramCacheKey = () => k + 'over';
}
function outside(o) {
  const g = o.geometry; if (g.attributes.aOut) return; const P = g.attributes.position, N = g.attributes.normal, a = new Float32Array(P.count), jacket = o.name === 'Jacket'; let top = -9, cx = 0, cz = 0, n = 0; for (let i = 0; i < P.count; i++) top = Math.max(top, P.getY(i));
  for (let i = 0; i < P.count; i++) if (P.getY(i) > top - 0.05) { cx += P.getX(i); cz += P.getZ(i); n++; } cx /= n; cz /= n;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i) - cx, z = P.getZ(i) - cz, d = Math.hypot(x, z) || 1, out = (N.getX(i) * x + N.getZ(i) * z) / d + 0.5 * Math.max(0, N.getY(i)); a[i] = clamp((out - 0.05) / 0.25, 0, 1) * (jacket ? 0.007 * clamp((top - 0.02 + 0.10 - P.getY(i)) / 0.02, 0, 1) * clamp((0.24 - d) / 0.06, 0, 1) * clamp((P.getY(i) - top + 0.16) / 0.04, 0, 1) : 0.011); }
  g.setAttribute('aOut', new THREE.BufferAttribute(a, 1));
}

/** A beard's hair is a quarter of a millimetre: from two metres on it was see-through under what the card can draw, and the man stood there shaven. It never thins below a third. */
const BEARDS = /^(JawBeard|Beard|Moustache)$/;
function thick(m) {
  if (m.userData.thick) return; m.userData.thick = true; const was = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m); m.onBeforeCompile = (s, r) => { was.call(m, s, r); s.vertexShader = s.vertexShader.replace('vThin = clamp( px / want, 0.0, 1.0 );', 'vThin = clamp( px / want, 0.36, 1.0 );'); };
  const k = key(); m.customProgramCacheKey = () => k + 'thick';
}
/** Dress a loaded man: materials on his parts, hair and eyes on his head. twin: another man on the same build ({ seed, hair colour, shaved }).
 *  → { set(expression, 0…1), far(metres), update(dt, { mood, talk, look }) } */
export function dressMan(root, id, parts, { twin = null } = {}) {
  const r = rnd(twin ? id + '/' + twin.seed : id), P = packedStrands(parts.bin), info = P.info;
  const cloth = uniformMat(parts.uc, parts.un, parts.uw, { tone: 0.88 + 0.3 * r(1), tint: [0.97 + 0.1 * r(2), 1, 1.02 - 0.08 * r(3)] });
  const skin = new THREE.MeshPhysicalMaterial({ name: 'Skin', map: parts.head, normalMap: parts.headn, normalScale: new THREE.Vector2(1, 1), roughness: 0.62, specularIntensity: 0.55, envMapIntensity: 0.8 }); const tan = twin ? 0.9 + 0.2 * r(5) : 1; skin.color.setRGB(0.62 * tan, 0.62 * tan ** 1.3, 0.62 * tan ** 1.5); softSkin(skin, [1.5, 1.4, 1.35]); matMouth(skin);
  const t = info.skin, hm = [0.55, 0.29, 0.185], hs = new THREE.MeshPhysicalMaterial({ name: 'Hands', map: parts.hands, roughness: 0.66, specularIntensity: 0.45, envMapIntensity: 0.7 }); hs.color.setRGB(...t.map((v, j) => Math.min(1.7, v / hm[j]) * 0.6 * tan)); softSkin(hs, [1.2, 1.0, 0.9]);
  const shoes = new THREE.MeshStandardMaterial({ name: 'Shoes', map: parts.shoes, roughness: 0.62, envMapIntensity: 0.5 }); shoes.color.setScalar(0.8);
  const eyes = new THREE.MeshPhysicalMaterial({ name: 'Eyes', map: eyePic(twin ? [[0.05, 0.03, 0.02], [0.06, 0.08, 0.1], [0.05, 0.06, 0.03]][Math.floor(r(6) * 3)] : info.iris, r(4) * 9), roughness: 0.09, specularIntensity: 0.6, envMapIntensity: 0.55 }), lashes = new THREE.MeshStandardMaterial({ name: 'Lashes', color: '#17110d', roughness: 1, alphaToCoverage: true, opacity: 0.55, envMapIntensity: 0 }), teeth = new THREE.MeshPhysicalMaterial({ name: 'Teeth', color: new THREE.Color(0.34, 0.27, 0.2), roughness: 0.55, specularIntensity: 0.22, envMapIntensity: 0.12, side: THREE.DoubleSide, vertexColors: true });
  const outer = uniformMat(parts.uc, parts.un, parts.uw, { tone: 0.88 + 0.3 * r(1), tint: [0.97 + 0.1 * r(2), 1, 1.02 - 0.08 * r(3)] }); overShirt(outer);
  const M = { Uniform: cloth, Skin: skin, Hands: hs, Shoes: shoes, Eyes: eyes, Lashes: lashes, Teeth: teeth }; let hd = null; const face = [], eye = [], old = [];
  root.traverse((o) => { if (o.name === 'HeadSpace') hd = o; if (!o.isMesh) return; if (o.userData.strand) { old.push(o); return; } const n = o.material.name.replace(/\.\d+$/, ''); if (M[n]) o.material = M[n]; if (n === 'Uniform' && /^(Collar|Jacket)$/.test(o.name)) { outside(o); o.material = outer; } o.userData.man = n; o.receiveShadow = true; o.castShadow = n === 'Uniform' || n === 'Skin' || n === 'Shoes' || n === 'Hands';
    if (o.isSkinnedMesh) o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 2.5); if (n === 'Eyes') eye.push(o); });
  for (const o of old) o.removeFromParent();
  const E = new THREE.Vector3((info.eyes[0][0] + info.eyes[1][0]) / 2, info.eyes[0][1], info.eyes[0][2]), fn = twin ? faceField(r, E) : null, off = new THREE.Vector3().fromArray(info.off);
  root.traverse((o) => { if (!o.isMesh || !/^Teeth/.test(o.userData.man || '') || o.geometry.attributes.color) return;       // the back teeth stand in the dark of the mouth
    const g = o.geometry, q = g.attributes.position, c = new Float32Array(q.count * 3); let hi = -1e9; for (let i = 0; i < q.count; i++) hi = Math.max(hi, q.getZ(i)); for (let i = 0; i < q.count; i++) { const t = clamp((q.getZ(i) - hi + 0.03) / 0.024, 0, 1), v = 0.05 + 0.95 * t * t * (3 - 2 * t); c[i * 3] = v; c[i * 3 + 1] = v * (0.4 + 0.6 * t); c[i * 3 + 2] = v * (0.4 + 0.6 * t); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); });
  if (fn) root.traverse((o) => { const n = o.isMesh && o.userData.man; if (n === 'Skin') o.geometry = bend(o.geometry, fn, true); else if (n === 'Lashes' || n === 'Teeth') o.geometry = bend(o.geometry, fn); else if (n === 'Eyes') fn(o.position); });
  for (const m of P.meshes) { m.position.copy(off); if (fn) m.geometry = bend(m.geometry, (v) => fn(v.add(off)).sub(off)); hd.add(m); if (twin?.hair && m.name !== 'JawBeard') { HAIRC.set(twin.hair); const c = m.geometry.attributes.color, a = c.array; let q = 0, n = 0; for (let k = 0; k < a.length; k += 40) { q += a[k] + a[k + 1] + a[k + 2]; n += 3; } const mean = q / n / 255 + 0.01, L = (HAIRC.r + HAIRC.g + HAIRC.b) / 3 + 0.01, b = new Uint8Array(a.length); for (let k = 0; k < a.length; k += 4) { const l = (a[k] + a[k + 1] + a[k + 2]) / 765 / mean; b[k] = clamp(HAIRC.r * l * 255, 0, 255); b[k + 1] = clamp(HAIRC.g * l * 255, 0, 255); b[k + 2] = clamp(HAIRC.b * l * 255, 0, 255); b[k + 3] = 255; } void L; m.geometry.setAttribute('color', new THREE.BufferAttribute(b, 4, true)); }
    if (twin?.shaved && m.name === 'HairStrands') m.userData.off = true; if (twin?.shaved) m.visible = !m.userData.off; }
  root.traverse((o) => { if (o.isMesh && o.morphTargetInfluences?.length === 5) { o.updateMorphTargets(); face.push(o); } });
  for (const m of P.meshes) if (BEARDS.test(m.name)) thick(m.material);
  const S = { blink: 1 + 3 * r(7), b: 0, w: [0, 0, 0, 0, 0], ex: 0, ey: 0, tx: 0, ty: 0, sac: 0, t: r(8) * 99, k: -1 };
  root.traverse((o) => { if (o.isSkinnedMesh && o.userData.man) o.userData.hi = o.geometry; });      // the full mesh, whatever level of detail is drawn: a bullet meets this one (wounded.js)
  const man = { id, info, face, eye, hair: P.meshes, head: hd, mats: M, blood: bloodable([cloth, outer, skin, hs, shoes]), set(name, v) { const k = EX.indexOf(name); S.w[k] = v; for (const o of face) o.morphTargetInfluences[k] = v; },
    /** fewer hairs the further he is: past a few metres they are thinner than a pixel, and the scalp is painted in their colour underneath */
    far(d) { const k = d < 3 ? 1 : d > 30 ? 0 : clamp(3.2 / d, 0.12, 1), q = Math.ceil(k * 12), z = d < 16 ? 0 : d < 44 ? 1 : 2, key = q * 4 + z; if (key === S.k) return; S.k = key;
      // a beard and a moustache are the man's face as far as he can be told from another (past 16 m they went out all at once: shaven from afar, bearded a step nearer), and they are thick
      for (const m of P.meshes) { const b = BEARDS.test(m.name), n = b ? Math.max(q, 6) : q; m.visible = !m.userData.off && (b ? z < 2 : q > 0 && (m.name === 'HairStrands' || z === 0)); m.geometry.setDrawRange(0, Math.max(1, Math.ceil(m.userData.strands * n / 12)) * m.userData.strand); } },
    /** the face alive: blinks (now and then two), small jumps of the eyes, an expression that comes and goes. mood: calm | angry | fear | smile; look: a world point */
    update(dt, { mood = 'calm', talk = 0, look = null } = {}) {
      S.t += dt; S.blink -= dt; if (S.blink < 0) { S.b = 1; S.blink = Math.random() < 0.15 ? 0.28 : (mood === 'fear' ? 1.2 : 2.2) + Math.random() * 4; } S.b = Math.max(0, S.b - dt / 0.17); const lid = S.b > 0 ? Math.sin(Math.min(1, (1 - S.b) * 1.25) * Math.PI) : 0;
      const wave = 0.75 + 0.25 * Math.sin(S.t * 0.7 + 2 * Math.sin(S.t * 0.31)), syl = talk > 0 ? clamp(0.42 + 0.5 * Math.sin(S.t * 17 + 2.2 * Math.sin(S.t * 5.3)) + 0.25 * Math.sin(S.t * 29), 0.02, 1) * talk : 0, W = [lid, syl, mood === 'angry' ? 0.85 * wave : 0, mood === 'fear' ? 0.9 * wave : 0, mood === 'smile' ? 0.6 * wave : 0];
      for (let k = 0; k < 5; k++) { S.w[k] += (W[k] - S.w[k]) * (k === 0 ? 1 : 1 - Math.exp(-(k === 1 ? 26 : 5) * dt)); for (const o of face) o.morphTargetInfluences[k] = S.w[k]; }
      S.sac -= dt; if (S.sac < 0) { S.sac = 0.35 + Math.random() * (look ? 1.6 : 2.6); const a = look ? 0.035 : 0.22; S.tx = (Math.random() - 0.5) * 2 * a; S.ty = (Math.random() - 0.6) * a * 0.8; }
      let gx = S.tx, gy = S.ty; if (look) { hd.worldToLocal(_w.copy(look)); const dx = _w.x - E.x, dy = _w.y - E.y, dz = _w.z - E.z; if (dz > 0.1) { gx += clamp(Math.atan2(dx, dz), -0.5, 0.5); gy += clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.32, 0.28); } }
      const e = 1 - Math.exp(-38 * dt); S.ex += (gx - S.ex) * e; S.ey += (gy - S.ey) * e; for (const o of eye) o.rotation.set(-S.ey, S.ex, 0, 'YXZ');
    } };
  return man;
}
