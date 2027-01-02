// Leopoldovská vzbura — Kapitola 7: broken masonry. Bricks snapped off at an uneven length, lumps of old mortar on them, a coat of
// plaster with a crumbled edge: for the wall round the barricaded door (chodby_wall.js) and the hole between two cells.
import { THREE } from './core.js';
import { V, M, world } from './chodby_build.js';

export const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const like = (m, extra) => { const c = m.clone(); Object.assign(c, { map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, aoMap: m.aoMap }, extra); return c; };
/** Every brick takes its own patch of the brick texture, and dust of mortar over it. */
export function ownBrick(mat) { mat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      { vec3 ip = vec3(instanceMatrix[3]); vec3 bp = (instanceMatrix * vec4(position, 0.)).xyz; vec2 u0 = abs(normal.z) > .5 ? bp.xy : abs(normal.y) > .5 ? bp.xz : bp.zy; vec2 o = u0 * 1.6 + fract(vec2(ip.x * 3.71 + ip.y * 7.13, ip.y * 5.37 + ip.z * 9.1));
        vMapUv = o; vNormalMapUv = o; vRoughnessMapUv = o; vAoMapUv = o; vBr = ip + bp; }`).replace('#include <common>', '#include <common>\n varying vec3 vBr;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vBr; float bh(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float bn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y), mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        { float d = bn(vBr * 9.) * .55 + bn(vBr * 27.) * .3 + bn(vBr * 80.) * .15; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.4, .355, .275) * (.75 + .5 * bn(vBr * 120.)), .3 + .62 * smoothstep(.38, .6, d)); }`); }; mat.customProgramCacheKey = () => 'ownbrick'; return mat; }
const noise = `float vh(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(vh(i), vh(i + vec3(1,0,0)), f.x), mix(vh(i + vec3(0,1,0)), vh(i + vec3(1,1,0)), f.x), f.y), mix(mix(vh(i + vec3(0,0,1)), vh(i + vec3(1,0,1)), f.x), mix(vh(i + vec3(0,1,1)), vh(i + vec3(1,1,1)), f.x), f.y), f.z); }\n`;
const bent = `{ vec3 wp = vec3(instanceMatrix[3]) + (instanceMatrix * vec4(position, 0.)).xyz; float e = smoothstep(.3, .5, abs(position.x));
      vec3 d = vec3(vn(wp * 19.), vn(wp * 19. + 7.3), vn(wp * 19. + 13.1)) * .7 + vec3(vn(wp * 47. + 3.1), vn(wp * 47. + 17.7), vn(wp * 47. + 23.9)) * .3 - .5; d *= vec3(mix(.012, .075, e), mix(.012, .03, e), mix(.014, .05, e)); transformed += d / vec3(length(vec3(instanceMatrix[0])), 1., 1.); }`;
const bend = (s) => { s.vertexShader = noise + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + bent); };
const inst = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m; };
/** Bricks of unit length along x (scale them), `depth` thick, crumbled by noise, most at their ends. */
export function brokenBricks(n, depth) {
  const m = ownBrick(like(M.brick, { flatShading: true })), base = m.onBeforeCompile; m.onBeforeCompile = (s) => { base(s); bend(s); }; m.customProgramCacheKey = () => 'brokenbrick';
  const mesh = inst(new THREE.BoxGeometry(1, 0.066, depth - 0.004, 9, 3, 5), m, n), d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); d.onBeforeCompile = bend; d.customProgramCacheKey = () => 'brokendepth'; mesh.customDepthMaterial = d; return mesh;
}
/** Lumps of old mortar and plaster that stay stuck in the broken edge. */
export function mortarLumps(n) {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = V(p.getX(i), p.getY(i), p.getZ(i)), k = 0.72 + 0.4 * hash(Math.round(v.x * 40), Math.round(v.y * 40) + 3 * Math.round(v.z * 40)); p.setXYZ(i, v.x * k, v.y * k, v.z * k); } g.computeVertexNormals();
  return inst(g, like(M.raw, { flatShading: true }), n);
}

/* ── the hole the inmates broke from cell to cell: the partition is open W × H there and filled again along an uneven outline */
const HOLE = { w: 1.9, h: 2.35 };
const half = (y) => 0.47 + 0.05 * Math.sin(y * 5.1 + 1) + 0.03 * Math.sin(y * 13.7 + 2) + 0.12 * Math.exp(-(((y - 0.15) / 0.2) ** 2)), mid = (y) => 0.05 * Math.sin(y * 3.3), top = (x) => 1.74 + 0.07 * Math.sin(x * 6 + 0.5) + 0.035 * Math.sin(x * 17);
const outline = (x, y) => Math.max(Math.abs(x - mid(y)) - half(y), y - top(x));      // < 0 inside the hole
export function crawlHole(x0, z0, t = 0.2) {
  const g = new THREE.Group(); g.position.set(x0, 0, z0); g.userData.welded = true; world.add(g); const bricks = brokenBricks(260, t - 0.05), lumps = mortarLumps(320), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color(); let n = 0, l = 0;
  for (let r = 0; (r + 0.5) * 0.077 < HOLE.h; r++) for (let k = -5; k <= 5; k++) {
    const y = (r + 0.5) * 0.077, a = Math.max(-HOLE.w / 2, k * 0.3 + (r % 2) * 0.15), b = Math.min(HOLE.w / 2, k * 0.3 + (r % 2) * 0.15 + 0.3); if (b - a < 0.02) continue; let p = null, s = 0, cut = 0;
    for (let i = 0; i <= 14; i++) { const x = a + (b - a) * i / 14; if (outline(x, y) + (hash(r, k) - 0.5) * 0.07 > 0) { if (p === null) p = x; s = x; } else cut = p === null ? -1 : 1; } if (p === null || s - p < 0.035 || n >= 260) continue;
    const near = outline((p + s) / 2, y) < 0.3, h = (i) => hash(r * 13.1 + k, i); q.setFromEuler(e.set((h(1) - 0.5) * 0.05, near ? (h(2) - 0.5) * 0.1 : 0, near ? (h(3) - 0.5) * 0.05 : 0));
    bricks.setMatrixAt(n, m.compose(V((p + s) / 2, y, (h(4) - 0.5) * 0.012), q, V(s - p - 0.008, 1, 1))); bricks.setColorAt(n++, col.setHSL(0.06 + h(5) * 0.02, 0.05 + h(6) * 0.2, 0.62 + h(7) * 0.38));
    if (cut || near) for (let i = 0; i < 4 && l < 320; i++) if (h(20 + i) < 0.6) { const c = 0.012 + 0.03 * h(30 + i) ** 2; q.setFromEuler(e.set(h(40 + i) * 6, h(50 + i) * 6, 0)); lumps.setMatrixAt(l, m.compose(V(cut < 0 ? p : cut > 0 ? s : p + (s - p) * h(60 + i), y + (h(70 + i) < 0.5 ? -1 : 1) * 0.034, (h(80 + i) - 0.5) * t * 0.7), q, V(c * 1.5, c * 0.8, c * 1.2))); lumps.setColorAt(l++, col.setHSL(0.09, 0.08, 0.5 + 0.4 * h(90 + i))); }
  }
  bricks.count = n; lumps.count = l; g.add(bricks, lumps);
  // mortar behind the joints, then the coat on both sides in three steps
  const coat = (mat, z, side, margin, raw) => {
    const geo = new THREE.PlaneGeometry(HOLE.w, HOLE.h); geo.translate(0, HOLE.h / 2, 0); if (side < 0) geo.rotateY(Math.PI); const P = geo.attributes.position, U = geo.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, (P.getX(i) + x0) * (raw ? 1 : 1 / 6.4), P.getY(i) * (raw ? 1 : 1 / 3.2));
    const k = like(mat, {}); k.onBeforeCompile = (s) => {
      s.vertexShader = 'varying vec2 vO;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vO = position.xy;');
      s.fragmentShader = `varying vec2 vO; float ph(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float pn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(ph(i), ph(i + vec2(1, 0)), f.x), mix(ph(i + vec2(0, 1)), ph(i + vec2(1, 1)), f.x), f.y); }
        float outl(vec2 p){ return max(abs(p.x - .05 * sin(p.y * 3.3)) - (.47 + .05 * sin(p.y * 5.1 + 1.) + .03 * sin(p.y * 13.7 + 2.) + .12 * exp(-pow((p.y - .15) / .2, 2.))), p.y - (1.74 + .07 * sin(p.x * 6. + .5) + .035 * sin(p.x * 17.))); }\n` + s.fragmentShader.replace('#include <map_fragment>', `float od = outl(vO) + (pn(vO * 9.) - .5) * .16 + (pn(vO * 31.) - .5) * .05; if (od < ${margin.toFixed(3)}) discard;\n#include <map_fragment>\n${raw ? 'diffuseColor.rgb *= .8;' : 'diffuseColor.rgb = mix(diffuseColor.rgb * .9, diffuseColor.rgb, smoothstep(' + margin.toFixed(3) + ', ' + (margin + 0.03).toFixed(3) + ', od));'}`); };
    k.customProgramCacheKey = () => 'hole' + margin + raw; const o = new THREE.Mesh(geo, k); o.position.z = z * side; o.receiveShadow = true; g.add(o);
  };
  for (const s of [-1, 1]) { coat(M.wall, t / 2, s, 0.12, false); coat(M.raw, t / 2 - 0.008, s, 0.1, true); coat(M.raw, t / 2 - 0.016, s, 0.075, true); }
  const core = new THREE.Mesh(new THREE.PlaneGeometry(HOLE.w, HOLE.h).translate(0, HOLE.h / 2, 0), (() => { const k = like(M.mortar, { side: THREE.DoubleSide }); k.onBeforeCompile = (s) => { s.vertexShader = 'varying vec2 vO;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vO = position.xy;'); s.fragmentShader = 'varying vec2 vO;\n' + s.fragmentShader.replace('#include <map_fragment>', 'if (max(abs(vO.x - .05 * sin(vO.y * 3.3)) - (.47 + .05 * sin(vO.y * 5.1 + 1.) + .03 * sin(vO.y * 13.7 + 2.) + .12 * exp(-pow((vO.y - .15) / .2, 2.))), vO.y - (1.74 + .07 * sin(vO.x * 6. + .5) + .035 * sin(vO.x * 17.))) < .06) discard;\n#include <map_fragment>'); }; k.customProgramCacheKey = () => 'holecore'; return k; })()); g.add(core);
}
