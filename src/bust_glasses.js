// Leopoldovská vzbura — glasses built in three.js for a bust (Čarnogurský's big metal frames of 1990): two rounded lenses
// bent around the face, a double bridge (a bar over the top and one between the lenses), nose pads and temples back over
// the ears. Sizes from the photos, relative to the pupils (landmarks eye_center_l/r), in m.
import * as THREE from 'three';
const V3 = THREE.Vector3;

export function buildGlasses(root, L, o = {}) {
  if (o.acetate) return heavyGlasses(root, L, o);
  const G = { w: 0.05, h: 0.038, inner: 0.0105, top: 0.011, r: 0.009, z0: 0.0365, bend: 3.9, wire: 0.00085, bar: 0.0128, tint: '#d9e0da', metal: '#b8aa8c', opacity: 0.1, ...o };
  const ec = L.eye_center_l, yc = ec[1] + (G.dy || 0), zf = (x) => G.z0 - G.bend * x * x;
  const grp = new THREE.Group(); grp.name = 'Glasses';
  const mFrame = new THREE.MeshStandardMaterial({ color: G.metal, metalness: 1, roughness: 0.28, envMapIntensity: 1.4 });
  const mLens = new THREE.MeshPhysicalMaterial({ color: G.tint, metalness: 0, roughness: 0.04, transparent: true, opacity: G.opacity, depthWrite: false, envMapIntensity: 0.7, clearcoat: 0.35, clearcoatRoughness: 0.05, side: THREE.FrontSide });
  const mLow = G.low ? new THREE.MeshStandardMaterial({ color: G.low, metalness: 0.7, roughness: 0.45, envMapIntensity: 0.9 }) : mFrame;   // G.low: the thin lower wire reads darker than the skin on photos, only the upper rim shines
  const tube = (pts, r, closed = false, mat = mFrame) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', 0.2), closed ? 160 : 48, r, 8, closed), mat);
  for (const s of [1, -1]) {
    // the lens outline: a rounded rectangle, the lower outer corner a little drawn in (as the photos' frames)
    const x0 = G.inner, x1 = G.inner + G.w, y1 = yc + G.top, y0 = y1 - G.h, r = G.r, out = [];
    const corner = (cx, cy, a0, rr) => { for (let k = 0; k <= 6; k++) { const a = a0 + (k / 6) * Math.PI / 2; out.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); } };
    corner(x1 - r, y1 - r, 0, r); corner(x0 + r, y1 - r, Math.PI / 2, r); corner(x0 + r * 1.3, y0 + r * 1.3, Math.PI, r * 1.3); corner(x1 - r * 1.6, y0 + r * 1.6, 1.5 * Math.PI, r * 1.6);
    if (G.slant) for (const q of out) if (q[1] < yc) q[1] += G.slant * (1 - (q[0] - x0) / (x1 - x0)) * (yc - q[1]) / (yc - y0);   // aviators: the lens's lower edge rises toward the nose
    const P3 = out.map(([x, y]) => new V3(s * x, y, zf(x)));
    grp.add(tube(P3, G.wire, true, mLow));
    if (G.rim) grp.add(tube(P3.filter((p) => p.y > y1 - r * 0.75).sort((a, b) => s * (b.x - a.x)), G.rim));   // a thicker upper rim, which catches the light
    const sh = new THREE.Shape(out.map(([x, y]) => new THREE.Vector2(x, y))), lg = new THREE.ShapeGeometry(sh, 6), p = lg.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setXYZ(i, s * x, p.getY(i), zf(x) - 0.0002); }
    lg.computeVertexNormals(); const lens = new THREE.Mesh(lg, mLens); lens.renderOrder = 2; grp.add(lens);
    if (G.glare) { const gl = new THREE.Mesh(lg, glare(G.glare)); gl.renderOrder = 3; gl.name = 'LensGlare'; grp.add(gl); }
    // temple: from the outer top corner back over the ear, then down behind it
    const tg = L.tragus_l, xe = Math.abs(tg[0]) + (G.arm || 0);
    grp.add(tube([G.low ? new V3(s * (x1 - r * 0.27), y1 - r * 0.32, zf(x1 - r * 0.27)) : new V3(s * x1, y1 - 0.004, zf(x1)), new V3(s * (x1 + 0.006), y1 - 0.004, zf(x1) - 0.008), new V3(s * (xe - 0.002), tg[1] + 0.03, tg[2] + 0.03),
      new V3(s * (xe - (G.arm ? 0.006 : 0.004)), tg[1] + 0.031, tg[2] - 0.004), new V3(s * (Math.abs(tg[0]) - 0.008), tg[1] + 0.012, tg[2] - 0.016)], G.wire * 1.15, false, mLow));
    // nose pad on its arm
    const pad = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mLens); pad.scale.set(0.0022, 0.0045, 0.0012); pad.position.set(s * (G.inner - 0.002), yc - 0.006, zf(G.inner) - 0.005); pad.rotation.y = s * 0.6; grp.add(pad);
    grp.add(tube([new V3(s * x0, yc - 0.001, zf(x0)), new V3(s * (x0 - 0.0015), yc - 0.004, zf(x0) - 0.003), pad.position.clone()], G.wire * 0.6));
  }
  // the bridge between the lenses and the bar over the top (aviator)
  const xb = G.inner;
  const by = G.bridgeY || 0;   // bridge: a thicker one of its own radius, bridgeY: raised toward the rim
  grp.add(tube([new V3(-xb, yc + 0.0005 + by, zf(xb)), new V3(0, yc + 0.0025 + by, G.z0 + 0.001), new V3(xb, yc + 0.0005 + by, zf(xb))], G.bridge || G.wire));
  if (G.bar) {   // bar: 0 = none (most photos show only the bridge)
    const yb = yc + G.bar, bar = []; for (let k = 0; k <= 12; k++) { const x = -(G.inner + G.w - 0.004) + (k / 12) * 2 * (G.inner + G.w - 0.004); bar.push(new V3(x, yb - 0.001 * (Math.abs(x) > G.inner + 0.01 ? 1 : 0), zf(x) + 0.0006)); }
    grp.add(tube(bar, G.wire * 0.9));
  }
  root.add(grp); return grp;
}

/** A window's faint reflection on the lens (opt-in, G.glare = its strength): a slanted soft patch that slides as the head turns, a cool rim of
    light at the glancing edge. Added over the eye, never hiding it. */
function glare(k) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uK: { value: k } },
    vertexShader: 'varying vec3 vN; varying vec3 vP; varying vec3 vO; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vP = p.xyz; vO = position; vN = normalMatrix * normal; gl_Position = projectionMatrix * p; }',
    fragmentShader: `uniform float uK; varying vec3 vN; varying vec3 vP; varying vec3 vO;
      void main() { vec3 v = normalize(vP), n = normalize(vN); if (dot(n, v) > 0.0) n = -n; vec3 r = reflect(v, n);
        float a = r.x * 1.5 + vO.x * 16.0 + vO.y * 14.0, w = fract(a) - 0.5;
        float band = smoothstep(0.24, 0.12, abs(w)) * (1.0 - 0.75 * smoothstep(0.012, 0.0, abs(w - 0.05)));
        float f = pow(1.0 - abs(dot(n, v)), 3.0);
        gl_FragColor = vec4(vec3(0.80, 0.88, 1.0) * uK * (band * 0.5 + f * 1.5 + 0.08), 1.0); }` });
}

// ── Havel's of 1989/90: heavy brown acetate, big rounded lenses cut away at the nose, strong plus lenses ──
/** One lens' outline, inner → outer (0…1) by lower → upper (0…1), from the colour photos of the New Year speech. */
const OUTLINE = [[0, 0.7], [0.03, 0.88], [0.15, 0.98], [0.5, 1], [0.82, 0.965], [0.965, 0.84], [1, 0.6], [0.975, 0.3], [0.87, 0.08], [0.67, 0], [0.45, 0.02], [0.27, 0.13], [0.11, 0.4]];
/** A bar of rounded-rectangle section swept along pts: D(i) its depth direction, a(i) / b(i) its half width (across) / half depth, col(i) its colour. */
function bar(pts, D, a, b, col, closed) {
  const n = pts.length, K = 16, pos = [], c3 = [], ix = [], T = new V3(), N = new V3(), d = new V3(), p = new V3();
  for (let i = 0; i < n; i++) {
    T.subVectors(pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)]).normalize(); d.copy(D(i)); d.addScaledVector(T, -d.dot(T)).normalize(); N.crossVectors(T, d);
    const C = col(i); for (let k = 0; k < K; k++) { const t = (k + 0.5) / K * Math.PI * 2, x = Math.cos(t), y = Math.sin(t), sq = (v) => Math.sign(v) * Math.abs(v) ** 0.55; p.copy(pts[i]).addScaledVector(N, sq(x) * a(i)).addScaledVector(d, sq(y) * b(i)); pos.push(p.x, p.y, p.z); c3.push(C.r, C.g, C.b); }
    if (closed || i < n - 1) for (let k = 0; k < K; k++) { const j = ((i + 1) % n) * K, u = i * K + k, v = i * K + (k + 1) % K; ix.push(u, j + k, v, v, j + k, j + (k + 1) % K); }
  }
  if (!closed) for (const [o, f] of [[0, 1], [(n - 1) * K, -1]]) for (let k = 1; k < K - 1; k++) ix.push(o, ...(f > 0 ? [o + k, o + k + 1] : [o + k + 1, o + k]));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c3, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
function heavyGlasses(root, L, o) {
  const G = { w: 0.054, h: 0.046, inner: 0.0105, top: 0.0145, dy: 0, z0: 0.0405, bend: 3.4, rim: 0.0026, low: 0.0019, depth: 0.0024, acetate: ['#23110a', '#6b3a1e'], power: 12, arm: 0.009, caustic: 0.9, ...o };
  const grp = new THREE.Group(); grp.name = 'Glasses'; const yc = L.eye_center_l[1] + G.dy, zf = (x) => G.z0 - G.bend * x * x, y1 = yc + G.top, y0 = y1 - G.h, FW = new V3(0, 0, 1);
  const dark = new THREE.Color(G.acetate[0]), pale = new THREE.Color(G.acetate[1]), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const horn = new THREE.MeshPhysicalMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.24, specularIntensity: 1, clearcoat: 0.8, clearcoatRoughness: 0.08, envMapIntensity: 1.1, side: THREE.DoubleSide });
  const gold = new THREE.MeshStandardMaterial({ color: '#d9b56c', metalness: 1, roughness: 0.22, envMapIntensity: 1.6 }), lens = lensMat(G);
  const add = (g, m, n) => { const q = new THREE.Mesh(g, m); q.name = n; grp.add(q); return q; }, tint = (y, i) => dark.clone().lerp(pale, (0.75 * (1 - sm(0.1, 0.75, (y - y0) / G.h)) + 0.12 * Math.sin(i * 0.9) * Math.sin(i * 0.37 + 1)));   // (tortoise: dark on top, amber below, a little cloudy)
  for (const s of [1, -1]) {
    const C = new THREE.CatmullRomCurve3(OUTLINE.map(([u, v]) => new V3(G.inner + u * G.w, y0 + v * G.h, 0)), true, 'centripetal'), N = 120, E = C.getSpacedPoints(N).slice(0, N), cx = G.inner + G.w * 0.5, cy = y0 + G.h * 0.53;
    const P = E.map((p) => new V3(s * p.x, p.y, zf(p.x))), hv = P.map((p) => sm(0.25, 0.8, (p.y - y0) / G.h)), nose = E.map((p) => sm(G.inner + G.w * 0.35, G.inner, p.x));
    add(bar(P, () => FW, (i) => G.low + (G.rim - G.low) * Math.max(hv[i], nose[i] * 0.8), () => G.depth, (i) => tint(P[i].y, i), true), horn, 'GlassesRim');
    // the lens: rings from its optical centre out; bulged (a plus lens), aLens: the offset from the centre and how near the edge
    const R = 12, pos = [], nor = [], al = [], ix = [], put = (x, y, e) => { const dx = x - cx, dy = y - cy, r2 = dx * dx + dy * dy; pos.push(s * x, y, zf(x) + 0.0022 * (1 - Math.min(1, r2 / 0.0009))); const n = new V3(s * (dx * 20 + G.bend * x), dy * 20, 1).normalize(); nor.push(n.x, n.y, n.z); al.push(s * dx, dy, e); };
    put(cx, cy, 0); for (let r = 1; r <= R; r++) for (const p of E) put(cx + (p.x - cx) * r / R, cy + (p.y - cy) * r / R, r / R);
    const tri = (a, b, c) => ix.push(...(s > 0 ? [a, b, c] : [a, c, b])), ccw = E.reduce((q, p, i) => q + p.x * E[(i + 1) % N].y - E[(i + 1) % N].x * p.y, 0) > 0, T3 = (a, b, c) => (ccw ? tri(a, b, c) : tri(a, c, b));
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; T3(0, 1 + i, 1 + j); for (let r = 0; r < R - 1; r++) { const a = 1 + r * N; T3(a + i, a + N + i, a + N + j); T3(a + i, a + N + j, a + j); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aLens', new THREE.Float32BufferAttribute(al, 3)); g.setIndex(ix); add(g, lens, 'Lens').renderOrder = 2;
    // the end piece out of the rim's upper corner, its gold rivet, the broad temple back over the ear and down behind it
    const tg = L.tragus_l, xe = Math.abs(tg[0]) + G.arm, xo = G.inner + G.w, yh = y0 + G.h * 0.78;
    const A = new THREE.CatmullRomCurve3([new V3(s * (xo - 0.002), yh, zf(xo) + 0.0002), new V3(s * (xo + 0.0045), yh, zf(xo) - 0.0025), new V3(s * (xo + 0.0065), yh, zf(xo) - 0.012), new V3(s * (xe - 0.001), (yh + tg[1] + 0.021) / 2, (zf(xo) + tg[2]) / 2 + 0.01), new V3(s * (xe - 0.002), tg[1] + 0.021, tg[2] + 0.004), new V3(s * (Math.abs(tg[0]) - 0.004), tg[1] + 0.004, tg[2] - 0.016)], false, 'centripetal').getSpacedPoints(70);
    const D = new V3(); add(bar(A, (i) => { const q = A[Math.min(70, i + 1)], p = A[Math.max(0, i - 1)]; return D.set(q.z - p.z, 0, p.x - q.x); }, (i) => 0.0026 + 0.0011 * (1 - sm(4, 22, i)), () => 0.0018, (i) => tint(y1 - 0.004, i)), horn, 'GlassesTemple');
    for (const dy of [0.0013, -0.0013]) { const b = add(new THREE.SphereGeometry(0.0008, 10, 8), gold, 'GlassesRivet'); b.position.set(s * (xo + 0.0035), yh + dy, zf(xo) + 0.0003); }
  }
  const xb = G.inner - 0.0002, yb = y0 + G.h * 0.8, B = new THREE.CatmullRomCurve3([new V3(-xb - 0.0012, yb - 0.0015, zf(xb)), new V3(-xb * 0.5, yb + 0.0008, zf(0) + 0.0008), new V3(xb * 0.5, yb + 0.0008, zf(0) + 0.0008), new V3(xb + 0.0012, yb - 0.0015, zf(xb))]).getSpacedPoints(24);
  add(bar(B, () => FW, (i) => 0.0026 + 0.0012 * Math.abs(i / 12 - 1) ** 2, () => G.depth * 0.95, (i) => tint(y1 - 0.004, i)), horn, 'GlassesBridge');
  root.add(grp); return grp;
}
/** A strong plus lens: what is behind it comes refracted (three's transmission buffer), each ray turned toward the lens' axis by its distance
    from it (G.power, dioptres), red less than blue; toward the lower edge the light it gathers lies as a bright band; real lights glint on the bulge. */
function lensMat(G) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#fbfaf4', metalness: 0, roughness: 0.07, transmission: 1, thickness: 0.02, ior: 1.52, dispersion: 4, specularIntensity: 1, envMapIntensity: 1.1, depthWrite: false });
  m.onBeforeCompile = (s) => { s.uniforms.uPower = { value: G.power }; s.uniforms.uCaustic = { value: G.caustic };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLens; varying vec3 vLens; varying vec3 vBend; varying vec3 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLens = aLens; vBend = mat3(modelMatrix) * vec3(aLens.xy, 0.0); vFace = mat3(modelMatrix) * vec3(0.0, 0.0, 1.0);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLens; varying vec3 vBend; varying vec3 vFace; uniform float uPower; uniform float uCaustic;')
      .replace('#include <transmission_pars_fragment>', THREE.ShaderChunk.transmission_pars_fragment.replace('return normalize( refractionVector ) * thickness * modelScale;', 'return ( - v - vBend * uPower * ( ior - 1.0 ) / 0.52 ) * thickness;'))
      .replace('#include <transmission_fragment>', THREE.ShaderChunk.transmission_fragment.replace('n, v, material.roughness,', 'normalize( mix( v, normalize( vFace ), 0.6 ) ), v, 0.0,') + `
        { float lo = smoothstep(0.004, 0.017, -vLens.y), e = vLens.z; totalDiffuse *= 1.0 + uCaustic * lo * smoothstep(0.62, 0.86, e) * (1.0 - 0.6 * smoothstep(0.93, 1.0, e)) - 0.22 * smoothstep(0.9, 1.0, e); }`); };
  m.customProgramCacheKey = () => 'plusLens'; return m;
}
