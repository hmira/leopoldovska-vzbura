// Leopoldovská vzbura — Kapitola 7: the wall round the barricaded door, which the unit tears out of it (as in the footage).
//   · the plaster is a 2.5 cm coat drawn as a few shells; a damage map (red) eats holes into it with crumbling, stepped edges,
//     and carries the cracks (green)
//   · under it real bricks: three courses deep, each one an instance that can be knocked out and falls as a rigid body
//   · the steel frame with its leaf is one unit: levered out on the left, it turns on its right edge and in the end falls out
// Local frame: the group stands at the middle of the doorway on the floor, +Z toward the unit.
import { play } from './chodby_sound.js';
import { THREE, clamp, damp, smooth, canvasTex } from './core.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { V, M, DOOR, CEIL_H, rnd, world, metreUV, addCollider, off, navDirty } from './chodby_build.js';
import { hash, ownBrick, brokenBricks, mortarLumps } from './chodby_brick.js';
import { puff } from './fx.js';
import { sfx } from './audio.js';

const HALF = DOOR.half, HW = DOOR.w / 2, HH = DOOR.h, PL = 0.025, BD = 0.14, SHELLS = 8;
const LBR = 0.3, CBR = 0.077;                 // a brick with its joint: length, course
const wob = (t, k) => Math.sin(t * 7.3 + k) * 0.5 + Math.sin(t * 15.1 + k * 2.3) * 0.3 + Math.sin(t * 31 + k * 1.7) * 0.2;      // −1 … 1

/* ───────────── Rubble: bricks and pieces of plaster that fall, bounce, tip onto a face and pile up ───────────── */
export class Rubble {
  constructor() {
    this.kinds = {
      brick: this.kind(new RoundedBoxGeometry(0.27, 0.062, 0.128, 1, 0.006), M.brick, 150, 0.034),
      half: this.kind(new RoundedBoxGeometry(0.13, 0.06, 0.12, 1, 0.012), M.brick, 130, 0.033),
      chunk: this.kind(chunkGeo(), M.raw, 300, 0.016),
    };
    this.piles = new Map(); this.floor = () => 0;
  }
  kind(geo, mat, n, rest) {
    const mesh = new THREE.InstancedMesh(metreUV(geo, 'raw'), mat, n); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; world.add(mesh);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); return { mesh, n, rest, list: [], next: 0 };
  }
  key(x, z) { return Math.round(x / 0.16) * 1000 + Math.round(z / 0.16); }
  spawn(kind, pos, vel, scale = 1, spin = 7) {
    const K = this.kinds[kind]; let i = K.list.length; if (i >= K.n) { i = K.next; K.next = (K.next + 1) % K.n; }
    const b = K.list[i] = { p: pos.clone(), v: vel.clone(), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 0.5, kind === 'brick' ? rnd() * 0.3 : rnd() * 6, rnd() * 0.4)), w: V((rnd() - 0.5) * spin, (rnd() - 0.5) * spin * 0.6, (rnd() - 0.5) * spin),
      s: Array.isArray(scale) ? V(...scale) : V(scale, scale, scale), live: true, t: 0, n: 0, yaw: rnd() * 6.3 };
    K.mesh.count = K.list.length; K.mesh.setColorAt(i, new THREE.Color().setHSL(0.07, 0.1, 0.72 + rnd() * 0.28)); K.mesh.instanceColor.needsUpdate = true; b.i = i; return b;
  }
  update(dt) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), ax = V(), flat = new THREE.Quaternion(), e = new THREE.Euler();
    for (const K of Object.values(this.kinds)) {
      let dirty = false;
      for (const b of K.list) {
        if (!b.live) continue; dirty = true; b.t += dt;
        b.v.y -= 9.81 * dt; b.p.addScaledVector(b.v, dt);
        const k = this.key(b.p.x, b.p.z), h = (this.piles.get(k) || 0) + K.rest * b.s.y;
        if (b.p.z < DOOR.z && b.p.z > DOOR.z - 0.02 && b.wall !== false) { b.v.z = Math.abs(b.v.z); }
        if (b.p.y < h && b.v.y < 0) {
          b.p.y = h; b.n++; const hard = -b.v.y;
          if (hard > 1.4 && b.n < 3) sfx.impact(b.p, 'stone');
          b.v.y = hard * (b.n < 3 ? 0.22 : 0); b.v.x *= 0.55; b.v.z *= 0.55; b.w.multiplyScalar(0.45); if (hard < 0.6 || b.n > 3) b.down = true;
        }
        const w = b.w.length(); if (w > 1e-3 && !b.down) b.q.premultiply(q.setFromAxisAngle(ax.copy(b.w).divideScalar(w), w * dt));
        if (b.down) {               // tip onto the broad face and lie still
          b.settle = (b.settle || 0) + dt; flat.setFromEuler(e.set((hash(b.i, 3) - 0.5) * 0.3, b.yaw, (hash(b.i, 5) - 0.5) * 0.3)); b.q.slerp(flat, 1 - Math.exp(-14 * dt)); b.v.x *= Math.exp(-9 * dt); b.v.z *= Math.exp(-9 * dt); b.v.y = 0;
          if (b.settle > 0.5) { b.live = false; this.piles.set(k, Math.min(0.34, (this.piles.get(k) || 0) + K.rest * b.s.y * 0.9)); }
        }
        K.mesh.setMatrixAt(b.i, m.compose(b.p, b.q, b.s));
      }
      if (dirty) K.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
function chunkGeo() {          // an irregular flat piece of plaster
  const g = new THREE.CylinderGeometry(0.07, 0.078, 0.024, 7, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), r = Math.hypot(p.getX(i), p.getZ(i)); if (r < 0.01) continue; const k = 0.62 + 0.6 * hash(Math.round(a * 3), 1); p.setX(i, Math.cos(a) * r * k * 1.25); p.setZ(i, Math.sin(a) * r * k); }
  const f = g.toNonIndexed(); f.computeVertexNormals(); return f;
}

/* ───────────── The wall ───────────── */
const RES = 256;              // damage map pixels per metre
export class BreachWall {
  constructor(rubble) {
    this.rubble = rubble; this.g = new THREE.Group(); this.g.position.set(DOOR.x, 0, DOOR.z); world.add(this.g);
    this.theta = 0; this.thetaV = 0; this.want = 0; this.fall = -1; this.jolt = 0; this.queue = []; this.out = false;
    this.buildPlaster(); this.buildBricks(); this.buildFrame(); this.buildBack();
    this.col = addCollider(V(DOOR.x, 1.05, DOOR.z - DOOR.depth / 2), V(HW, 1.05, DOOR.depth / 2), 0);
    this.g.updateMatrixWorld(true);
    // where the unit strikes: down the left side, over the top, down the right
    this.zones = [[-0.7, 1.86], [-0.7, 1.4], [-0.72, 0.92], [-0.7, 0.42], [-0.34, 2.3], [0.18, 2.32], [0.64, 2.2], [0.7, 1.5], [0.7, 0.85]].map(([x, y], i) => ({ x, y, i, hp: 3, done: false }));
    this.chalk();
  }
  get progress() { return this.zones.reduce((a, z) => a + (z.done ? 1 : (3 - z.hp) / 3), 0) / this.zones.length; }
  world(x, y, z = 0) { return V(DOOR.x + x, y, DOOR.z + z); }

  /* the coat of plaster */
  buildPlaster() {
    const c = this.cv = document.createElement('canvas'); c.width = Math.round(HALF * 2 * RES); c.height = Math.round(CEIL_H * RES);
    this.cx = c.getContext('2d'); this.cx.fillStyle = '#000'; this.cx.fillRect(0, 0, c.width, c.height);
    this.dam = new THREE.CanvasTexture(c); this.dam.generateMipmaps = false; this.dam.minFilter = THREE.LinearFilter;
    const pos = [], nor = [], uv = [], uvd = [], sh = [];
    const quad = (x0, y0, x1, y1, z, k) => { for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]]) { pos.push(x, y, z); nor.push(0, 0, 1); uv.push((x + DOOR.x) / 6.4, y / 3.2); uvd.push((x + HALF) / (2 * HALF), y / CEIL_H); sh.push(k); } };
    for (let i = 0; i < SHELLS; i++) { const z = -PL * i / (SHELLS - 1) * 0.94, k = i / (SHELLS - 1); quad(-HALF, 0, -HW, CEIL_H, z, k); quad(HW, 0, HALF, CEIL_H, z, k); quad(-HW, HH, HW, CEIL_H, z, k); }
    const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['aUvD', uvd, 2], ['aShell', sh, 1]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    const m = M.wall.clone(); m.name = 'plasterShells'; m.map = M.wall.map; m.normalMap = M.wall.normalMap; m.roughnessMap = m.aoMap = M.wall.roughnessMap;
    m.onBeforeCompile = (s) => {
      s.uniforms.uDam = { value: this.dam }; s.uniforms.uRaw = { value: M.raw.map };
      s.vertexShader = 'attribute vec2 aUvD; attribute float aShell; varying vec2 vD; varying float vS;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vD = aUvD; vS = aShell;');
      s.fragmentShader = `uniform sampler2D uDam, uRaw; varying vec2 vD; varying float vS; float gDam, gCrack;
        float ph(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float pn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(ph(i), ph(i + vec2(1, 0)), f.x), mix(ph(i + vec2(0, 1)), ph(i + vec2(1, 1)), f.x), f.y); }
        float damage(vec2 uv){ float r = texture2D(uDam, uv).r; if (r < .012) return 0.; vec2 q = uv * vec2(${(2 * HALF).toFixed(2)}, ${CEIL_H.toFixed(2)});
          return r + ((pn(q * 13.) - .5) * .5 + (pn(q * 34.) - .5) * .28 + (pn(q * 90.) - .5) * .16) * smoothstep(.012, .3, r); }
        ` + s.fragmentShader.replace('#include <map_fragment>', `
        gDam = damage(vD); gCrack = texture2D(uDam, vD).g;
        if (gDam > .34 + .36 * vS || (vS < .4 && gCrack > .62)) discard;
        #include <map_fragment>
        { vec2 q = vD * vec2(${(2 * HALF).toFixed(2)}, ${CEIL_H.toFixed(2)}); vec3 raw = texture2D(uRaw, q * 1.7).rgb;
          float under = smoothstep(.03, .1, vS); diffuseColor.rgb = mix(diffuseColor.rgb, raw * mix(1.12, .62, vS), under);
          float lip = damage(vD + vec2(.0035, .005)) - (.34 + .36 * vS); diffuseColor.rgb *= 1. - .3 * under * smoothstep(-.02, .2, lip);     // the edge above shades the step below
          diffuseColor.rgb *= 1. - .82 * smoothstep(.15, .6, gCrack) * (1. - under * .3);
          diffuseColor.rgb = mix(diffuseColor.rgb, raw, (1. - under) * smoothstep(.05, .3, gDam) * .55); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, .95, max(step(.05, vS), smoothstep(.05, .3, gDam)));');
    };
    const mesh = this.plaster = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.castShadow = false; this.g.add(mesh);
    this.grid = new Float32Array(90 * 66);
  }
  px(x, y) { return [(x + HALF) * RES, (CEIL_H - y) * RES]; }
  /** Knock plaster off round (x, y): an uneven patch of about radius r, `a` how deep (1 = down to the bricks). */
  spall(x, y, r, a = 1) {
    const c = this.cx; c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const t = rnd() * 6.28, d = i ? Math.sqrt(rnd()) * r * 0.75 : 0, q = r * (i ? 0.3 + rnd() * 0.45 : 0.75), [u, v] = this.px(x + Math.cos(t) * d, y + Math.sin(t) * d), R = q * RES;
      const g = c.createRadialGradient(u, v, R * 0.25, u, v, R), k = Math.round(255 * clamp(a * (i ? 0.45 : 0.9), 0, 1)); g.addColorStop(0, `rgb(${k},0,0)`); g.addColorStop(0.72, `rgb(${Math.round(k * 0.6)},0,0)`); g.addColorStop(1, 'rgb(0,0,0)');
      c.fillStyle = g; c.fillRect(u - R, v - R, 2 * R, 2 * R);
    }
    c.globalCompositeOperation = 'source-over'; this.dam.needsUpdate = true;
    for (let j = 0; j < 66; j++) for (let i = 0; i < 90; i++) { const dx = i / 90 * 2 * HALF - HALF - x, dy = j / 66 * CEIL_H - y, d = Math.hypot(dx, dy); if (d < r) this.grid[j * 90 + i] += a * (1 - (d / r) ** 2); }
  }
  bareAt(x, y) { const i = clamp(Math.round((x + HALF) / (2 * HALF) * 90), 0, 89), j = clamp(Math.round(y / CEIL_H * 66), 0, 65); return this.grid[j * 90 + i]; }
  /** A crack running from (x, y) in direction `a` for `l` metres, forking as it goes. */
  crack(x, y, a, l, w = 2.6, depth = 0) {
    const c = this.cx; c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; let [u, v] = this.px(x, y), t = 0, dir = a;
    while (t < l) {
      const s = 0.02 + rnd() * 0.05; t += s; dir += (rnd() - 0.5) * 0.95; dir += (a - dir) * 0.35; const nu = u + Math.cos(dir) * s * RES, nv = v - Math.sin(dir) * s * RES, k = 1 - t / l;
      c.strokeStyle = `rgb(0,${Math.round(255 * (0.45 + 0.55 * k))},0)`; c.lineWidth = Math.max(0.8, w * (0.35 + k) * (0.6 + rnd() * 0.8)); c.beginPath(); c.moveTo(u, v); c.lineTo(nu, nv); c.stroke();
      if (depth < 2 && rnd() < 0.1) this.crack(nu / RES - HALF, CEIL_H - nv / RES, dir + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.6), (l - t) * 0.55, w * 0.6, depth + 1);
      u = nu; v = nv;
    }
    c.globalCompositeOperation = 'source-over'; this.dam.needsUpdate = true;
  }

  /* the bricks */
  buildBricks() {
    const list = this.bricks = [];
    for (let L = 0; L < 3; L++) {
      const z = -(PL + BD * (L + 0.5)), reach = L ? 0.75 : HALF;
      for (let r = 0; r * CBR < CEIL_H; r++) {
        const y = (r + 0.5) * CBR, sh = ((r + L) % 2) * 0.5 * LBR;
        for (let x = -HALF - LBR; x < HALF + LBR; x += LBR) {
          let a = x + sh, b = a + LBR; a = Math.max(a, -HALF); b = Math.min(b, HALF); if (b - a < 0.03) continue;
          const spans = y < HH + 0.02 ? [[a, Math.min(b, -HW)], [Math.max(a, HW), b]] : [[a, b]];
          for (const [p, q] of spans) if (q - p > 0.03 && (L === 0 || (Math.abs((p + q) / 2) < HW + reach && y < HH + 0.85))) list.push({ x: (p + q) / 2, y, z, w: q - p, L, r, on: true, hp: 1 + (L ? 0 : 0) });
        }
      }
    }
    const n = list.length, gb = new RoundedBoxGeometry(1, 0.066, BD - 0.004, 1, 0.005), gm = new THREE.BoxGeometry(1, CBR + 0.001, BD - 0.018);
    const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.g.add(m); return m; };
    // every brick takes its own patch of the brick texture
    const brickMat = M.brick.clone(); Object.assign(brickMat, { map: M.brick.map, normalMap: M.brick.normalMap, roughnessMap: M.brick.roughnessMap, aoMap: M.brick.aoMap });
    this.mBrick = mk(gb, ownBrick(brickMat)); const mort = M.mortar.clone(); Object.assign(mort, { map: M.mortar.map, normalMap: M.mortar.normalMap, roughnessMap: M.mortar.roughnessMap, aoMap: M.mortar.aoMap }); this.mMortar = mk(gm, ownBrick(mort));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    list.forEach((b, i) => {
      b.i = i; q.setFromEuler(e.set((rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.012));
      this.mBrick.setMatrixAt(i, m.compose(V(b.x, b.y, b.z + (rnd() - 0.5) * 0.007), q, V(b.w - 0.011, 1, 1))); this.mMortar.setMatrixAt(i, m.compose(V(b.x, b.y, b.z - 0.006), new THREE.Quaternion(), V(b.w + 0.001, 1, 1)));
      this.mBrick.setColorAt(i, new THREE.Color().setHSL(0.06 + rnd() * 0.02, 0.05 + rnd() * 0.2, 0.62 + rnd() * 0.38));
    });
    // the bricks along the hole: broken off at an uneven length, their faces crumbled (a finer mesh, bent by noise)
    this.nBroken = 420; this.mBroken = brokenBricks(420, BD); this.mLump = mortarLumps(1100); this.g.add(this.mBroken, this.mLump);
    this.rows = new Map(); for (const b of list) { const k = b.L * 100 + b.r; (this.rows.get(k) || this.rows.set(k, []).get(k)).push(b); }
    // the lintel: two old steel sections over the doorway, a slot between them (the dark strip of the footage)
    const lin = this.lintel = new THREE.Group(); for (const z of [-0.09, -0.3]) { const o = new THREE.Mesh(metreUV(new THREE.BoxGeometry(DOOR.w + 0.42, 0.1, 0.07), 'rust'), M.rust); o.position.set(0, HH + 0.075, z); o.castShadow = o.receiveShadow = true; lin.add(o); } this.g.add(lin);
    for (const b of list) if (Math.abs(b.x) < HW + 0.2 && b.y > HH + 0.02 && b.y < HH + 0.13) { this.hide(b); b.lintel = true; }
  }
  hide(b) { b.on = false; const z = new THREE.Matrix4().makeScale(0, 0, 0); this.mBrick.setMatrixAt(b.i, z); this.mMortar.setMatrixAt(b.i, z); this.mBrick.instanceMatrix.needsUpdate = this.mMortar.instanceMatrix.needsUpdate = true; }
  /** Was there a brick at (x) in this course which is gone now? */
  goneAt(L, r, x) { if (this.fall >= 0 && Math.abs(x) < HW + 0.01 && (r + 0.5) * CBR < HH) return true; const b = this.rows.get(L * 100 + r)?.find((q) => x > q.x - q.w / 2 - 0.006 && x < q.x + q.w / 2 + 0.006); return !!b && !b.on && !b.lintel; }
  /** The edge of the hole after bricks fell: those next to a gap are broken off, with lumps of mortar on them. */
  ragged() {
    this.edge = false; let n = 0, l = 0; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const b of this.bricks) {
      if (!b.on) continue; const h = (k) => hash(b.i * 1.37, k), gl = this.goneAt(b.L, b.r, b.x - b.w / 2 - 0.05), gr = this.goneAt(b.L, b.r, b.x + b.w / 2 + 0.05), up = Math.abs(b.x) > HW && this.goneAt(b.L, b.r + 1, b.x), dn = this.goneAt(b.L, b.r - 1, b.x), fr = b.L > 0 && this.goneAt(b.L - 1, b.r, b.x);
      if (!gl && !gr && !up && !dn && !fr) continue; if (n >= this.nBroken) break;
      const cut = (k) => (h(k) < 0.3 ? h(k + 1) * 0.03 : 0.04 + h(k + 1) * 0.5 * b.w), a = b.x - b.w / 2 + 0.005 + (gl ? cut(1) : 0), c = Math.max(a + 0.05, b.x + b.w / 2 - 0.005 - (gr ? cut(4) : 0)), w = c - a, x = (a + c) / 2, z = b.z - (fr ? h(7) * 0.03 : 0) + (h(8) - 0.5) * 0.012;
      q.setFromEuler(e.set((h(9) - 0.5) * 0.09, (h(10) - 0.5) * 0.12, (h(11) - 0.5) * (up || dn ? 0.07 : 0.03)));
      this.mBrick.setMatrixAt(b.i, zero); this.mMortar.setMatrixAt(b.i, m.compose(V(x, b.y, z - 0.008), new THREE.Quaternion(), V(Math.max(0.03, w - (gl || gr ? 0.03 : 0)), 1, 1)));
      this.mBroken.setMatrixAt(n, m.compose(V(x, b.y, z), q, V(w, 1, 1))); this.mBroken.setColorAt(n++, col.setHSL(0.06 + h(12) * 0.02, 0.05 + h(13) * 0.2, 0.62 + h(14) * 0.38));
      for (let i = 0; i < 4 && l < 1100; i++) { if (h(20 + i) > 0.62) continue; const s = 0.01 + 0.03 * h(30 + i) ** 2, side = gl && (!gr || i % 2) ? -1 : 1, end = gl || gr;
        const px = end ? (side < 0 ? a : c) + (h(40 + i) - 0.5) * 0.05 - side * 0.01 : x + (h(40 + i) - 0.5) * w, py = b.y + (up ? 1 : dn ? -1 : h(50 + i) < 0.5 ? 1 : -1) * 0.034 + (h(60 + i) - 0.5) * 0.02, pz = z + (h(70 + i) - 0.5) * BD * 0.95;
        q.setFromEuler(e.set(h(80 + i) * 6, h(90 + i) * 6, 0)); this.mLump.setMatrixAt(l, m.compose(V(px, py, pz), q, V(s * 1.5, s * 0.8, s * 1.2))); this.mLump.setColorAt(l++, col.setHSL(0.09, 0.08, 0.5 + 0.4 * h(100 + i))); }
    }
    this.mBroken.count = n; this.mLump.count = l; for (const k of [this.mBrick, this.mMortar, this.mBroken, this.mLump]) k.instanceMatrix.needsUpdate = true; for (const k of [this.mBroken, this.mLump]) if (k.instanceColor) k.instanceColor.needsUpdate = true;
  }
  /** One brick comes out of the wall and falls. */
  pop(b, push = 1) {
    if (!b.on) return; this.hide(b); this.edge = true;
    const front = b.L === 0 || rnd() < 0.7, v = V((rnd() - 0.5) * 1.1, rnd() * 0.7, (front ? 1 : -1) * (0.5 + rnd() * 1.3) * push), p = this.world(b.x, b.y, front ? Math.max(b.z + 0.12 * (b.L + 1), 0.07) : b.z);
    const k = this.rubble.spawn(b.w > 0.2 && rnd() < 0.7 ? 'brick' : 'half', p, v); k.wall = front;
    if (rnd() < 0.5) this.rubble.spawn('chunk', p, V(v.x + rnd() - 0.5, 0.4, v.z * 0.8), 0.5 + rnd() * 0.4);
  }
  dust(x, y, n = 3, size = 0.3) { for (let i = 0; i < n; i++) puff(this.world(x + (rnd() - 0.5) * 0.3, y + (rnd() - 0.5) * 0.3, 0.08), V((rnd() - 0.5) * 0.5, -0.05 + rnd() * 0.25, 0.35 + rnd() * 0.6), '#b7ad98', size, 1.3 + rnd() * 1.2, 2.6, 0.34); }

  /** A blow with a pick, sledge or bar at (x, y) in the wall's plane. Returns what it met. */
  hit(x, y, power = 1) {
    if (Math.abs(x) < HW - 0.02 && y < HH - 0.02 && !this.out) { this.jolt = 0.6; sfx.clang(this.world(x, y)); this.dust(x, y, 1, 0.14); return 'door'; }
    if (Math.abs(x) > HALF - 0.05 || y > CEIL_H || y < 0) return null;
    const bare = this.bareAt(x, y), p = this.world(x, y, 0.03);
    this.jolt = Math.max(this.jolt, 0.25 * power);
    if (bare < 0.75) {
      this.spall(x, y, (0.13 + rnd() * 0.07) * (0.7 + 0.4 * power), 0.75);
      for (let i = 0; i < 2 + rnd() * 2; i++) this.crack(x, y, rnd() * 6.28, 0.12 + rnd() * 0.34, 2);
      for (let i = 0; i < 4 + rnd() * 5; i++) this.rubble.spawn('chunk', this.world(x + (rnd() - 0.5) * 0.2, y + (rnd() - 0.5) * 0.2, 0.05), V((rnd() - 0.5) * 1.3, rnd() * 1.1, 0.4 + rnd() * 1.5), 0.45 + rnd() * 0.75);
      sfx.tileConcrete(p); play('pickHit', p); this.dust(x, y, 3, 0.26);
    } else {
      this.spall(x, y, 0.12, 0.4);
      // the brick under the point, then its neighbours; the outer course first
      const near = this.bricks.filter((b) => b.on && Math.abs(b.x - x) < b.w / 2 + 0.07 && Math.abs(b.y - y) < 0.085).sort((a, b) => a.L - b.L || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
      const L = near[0]?.L; near.filter((b) => b.L === L).slice(0, power > 0.8 ? 3 : 2).forEach((b) => this.pop(b)); sfx.impact(p, 'stone'); play('pickHit', p); sfx.barricade(p, 0.3); this.dust(x, y, 2, 0.22);
    }
    let best = null, bd = 0.42; for (const z of this.zones) { const d = Math.hypot(z.x - x, z.y - y); if (!z.done && d < bd) { bd = d; best = z; } }
    if (best) { best.hp -= power; if (best.hp <= 0) { best.done = true; best.mark.visible = false; } else if (best.hp < 2.2) best.mark.visible = false; }
    return bare < 0.75 ? 'plaster' : 'brick';
  }

  /* the steel frame with its leaf */
  buildFrame() {
    const u = this.unit = new THREE.Group(), piv = this.piv = new THREE.Group(); u.position.set(HW, 0, 0); u.rotation.order = 'YXZ'; piv.position.x = -HW; u.add(piv); this.g.add(u);
    const add = (mat, geo, x, y, z) => { const o = new THREE.Mesh(metreUV(geo, mat), M[mat]); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; piv.add(o); return o; };
    for (const s of [-1, 1]) { add('frame', new THREE.BoxGeometry(0.05, HH, 0.17), s * (HW - 0.025), HH / 2, -0.075); add('frame', new THREE.BoxGeometry(0.075, HH + 0.02, 0.012), s * (HW - 0.012), HH / 2, 0.012); add('frame', new THREE.BoxGeometry(0.028, HH - 0.05, 0.03), s * (HW - 0.062), HH / 2, -0.1); for (const y of [0.4, 1.7]) { const c = add('iron', new THREE.BoxGeometry(0.16, 0.03, 0.006), s * (HW + 0.06), y, -0.1); c.rotation.z = s * 0.25; } }
    add('frame', new THREE.BoxGeometry(DOOR.w, 0.05, 0.17), 0, HH - 0.025, -0.075); add('frame', new THREE.BoxGeometry(DOOR.w + 0.02, 0.075, 0.012), 0, HH - 0.012, 0.012);
    const lw = DOOR.w - 0.115; add('doorCream', new RoundedBoxGeometry(lw, HH - 0.075, 0.048, 2, 0.004), 0, (HH - 0.075) / 2 + 0.01, -0.05);
    // what makes it a cell-house door: riveted edge strips, a peephole with its cover, the lock plate, two bolts
    for (const x of [-lw / 2 + 0.03, lw / 2 - 0.03]) { add('doorCream', new THREE.BoxGeometry(0.045, HH - 0.12, 0.007), x, HH / 2 - 0.02, -0.024); for (let i = 0; i < 12; i++) add('doorCream', new THREE.SphereGeometry(0.0065, 8, 6), x, 0.14 + i * 0.16, -0.02); }
    add('iron', new THREE.CylinderGeometry(0.032, 0.032, 0.012, 20).rotateX(Math.PI / 2), 0, 1.52, -0.02); add('iron', new THREE.BoxGeometry(0.1, 0.2, 0.012), -lw / 2 + 0.085, 1.03, -0.02); add('iron', new THREE.CylinderGeometry(0.0095, 0.0095, 0.11, 10).rotateZ(Math.PI / 2), -lw / 2 + 0.115, 1.07, 0.026); add('iron', new THREE.CylinderGeometry(0.0095, 0.0095, 0.05, 10).rotateX(Math.PI / 2), -lw / 2 + 0.07, 1.07, 0.004);
    // welded across the inside: the reason it does not open
    for (const y of [0.55, 1.5]) add('rust', new THREE.BoxGeometry(DOOR.w - 0.02, 0.06, 0.03), 0, y, -0.15);
  }
  buildBack() {          // the inside coat of the wall, a ragged sheet that goes with the bricks
    const g = new THREE.BufferGeometry(), pos = [], uv = [], uvd = [], nor = [];
    const quad = (x0, y0, x1, y1) => { for (const [x, y] of [[x1, y0], [x0, y0], [x0, y1], [x1, y0], [x0, y1], [x1, y1]]) { pos.push(x, y, -DOOR.depth); nor.push(0, 0, -1); uv.push((x + DOOR.x) / 6.4, y / 3.2); uvd.push((x + HALF) / (2 * HALF), y / CEIL_H); } };
    quad(-HALF, 0, -HW, CEIL_H); quad(HW, 0, HALF, CEIL_H); quad(-HW, HH, HW, CEIL_H);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aUvD', new THREE.Float32BufferAttribute(uvd, 2));
    const m = M.wall.clone(); m.map = M.wall.map; m.normalMap = M.wall.normalMap; m.roughnessMap = m.aoMap = M.wall.roughnessMap; m.side = THREE.DoubleSide;
    m.onBeforeCompile = (s) => { s.uniforms.uDam = { value: this.dam }; s.vertexShader = 'attribute vec2 aUvD; varying vec2 vD;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vD = aUvD;'); s.fragmentShader = 'uniform sampler2D uDam; varying vec2 vD;\n' + s.fragmentShader.replace('#include <map_fragment>', 'if (texture2D(uDam, vD).b > .3) discard;\n#include <map_fragment>'); };
    m.customProgramCacheKey = () => 'backcoat'; const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; this.g.add(mesh);
  }
  chalk() {              // the crosses the unit chalked where to strike
    const tex = canvasTex(128, 128, (x) => { x.lineCap = 'round'; for (let k = 0; k < 5; k++) { x.strokeStyle = `rgba(238,236,226,${0.25 + 0.12 * k})`; x.lineWidth = 9 - k * 1.4; const o = () => (Math.random() - 0.5) * 7; x.beginPath(); x.moveTo(24 + o(), 26 + o()); x.lineTo(104 + o(), 102 + o()); x.moveTo(100 + o(), 24 + o()); x.lineTo(26 + o(), 106 + o()); x.stroke(); } });
    const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 1, opacity: 0.85 });
    for (const z of this.zones) { const o = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), m); o.position.set(z.x, z.y, 0.004); o.rotation.z = (rnd() - 0.5) * 0.5; o.layers.set(2); o.visible = false; this.g.add(o); z.mark = o; }
  }
  showMarks() { for (const z of this.zones) if (!z.done) z.mark.visible = true; }

  /* The outline the masonry breaks along (footage: a lobe at the head of the door on the left, a flat arch above it, a
     narrow ragged strip on the right). `k` 0…1 how far it has come, `m` a margin outward (the plaster goes further). */
  inside(x, y, k, m = 0) {
    if (y < 0) return false;
    if (x < 0 && y < HH + 0.1) { const lobe = 0.2 * Math.exp(-(((y - 1.93) / 0.2) ** 2)) + 0.1 * Math.exp(-(((y - 0.3) / 0.3) ** 2)); return -x < HW + (0.17 + lobe + 0.055 * wob(y, 1)) * k + m; }
    if (y <= HH + 0.1) return x < HW + (0.1 + 0.05 * wob(y, 4)) * Math.max(0, k * 1.6 - 0.6) + m;
    const t = clamp((x + 0.95) / 1.75, 0, 1), top = HH + 0.12 + (0.44 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.13)) ** 0.7 - 0.12 * t + 0.045 * wob(x * 1.4, 2)) * k;
    return x > -(HW + 0.27 * k) - m && x < HW + 0.2 * k + m && y < top + m;
  }
  /** Bring down everything inside the outline at `k`, top bricks last; layers up to `deep`. */
  collapse(k, { deep = 2, time = 0.9, side = 0 } = {}) {
    const g = this.cx, id = [];
    // plaster and the inner coat: painted along the outline
    g.globalCompositeOperation = 'lighter';
    for (let y = 0.02; y < CEIL_H; y += 0.045) for (let x = -1.5; x < 1.5; x += 0.045) {
      if (side < 0 && x > -0.2 && y < HH + 0.1) continue;
      const a = this.inside(x, y, k, 0.075), b = this.inside(x, y, k, -0.03); if (!a) continue;
      const [u, v] = this.px(x, y), R = 0.062 * RES; const gr = g.createRadialGradient(u, v, 0, u, v, R); gr.addColorStop(0, `rgb(150,0,${b && deep > 1 ? 160 : 0})`); gr.addColorStop(1, 'rgb(0,0,0)'); g.fillStyle = gr; g.fillRect(u - R, v - R, 2 * R, 2 * R);
      const i = clamp(Math.round((x + HALF) / (2 * HALF) * 90), 0, 89), j = clamp(Math.round(y / CEIL_H * 66), 0, 65); this.grid[j * 90 + i] = 1; if (rnd() < 0.07) id.push([x, y]);
    }
    g.globalCompositeOperation = 'source-over'; this.dam.needsUpdate = true;
    for (const [x, y] of id) this.queue.push({ t: rnd() * time * 0.6, fn: () => this.rubble.spawn('chunk', this.world(x, y, 0.05), V((rnd() - 0.5) * 0.9, 0.2, 0.3 + rnd() * 0.9), 0.7 + rnd() * 1.1) });
    for (const b of this.bricks) { if (!b.on || b.L > deep || (side < 0 && b.x > 0 && b.y < HH + 0.1)) continue; if (this.inside(b.x + Math.sign(b.x) * b.w * 0.2, b.y, k, b.L ? -0.05 * b.L : 0)) this.queue.push({ t: (0.1 + 0.9 * rnd()) * time * (0.35 + 0.65 * b.y / 2.6), fn: () => this.pop(b, 0.8) }); }
    for (let i = 0; i < 10; i++) this.queue.push({ t: i * time / 10, fn: () => this.dust((rnd() - 0.6) * 1.5, 0.5 + rnd() * 2, 2, 0.5) });
  }
  /** The two long cracks that ran off to the right of the door's head. */
  longCracks() { if (this.cracked) return; this.cracked = true; this.crack(0.62, HH + 0.42, 0.06, 1.0, 4.5); this.crack(0.55, HH + 0.24, -0.2, 1.25, 4); this.crack(-0.75, HH - 0.02, 2.7, 0.55, 3); this.crack(0.3, HH + 0.62, 1.2, 0.35, 2.4); this.spall(1.15, HH + 0.38, 0.09, 0.8); this.spall(1.3, HH + 0.1, 0.07, 0.8); }

  /** One heave on the bars: the left side comes out by `d` rad. */
  heave(d) { this.want = Math.min(0.46, this.want + d); this.thetaV += d * 5 + 0.12; this.jolt = 1; sfx.barricade(this.world(-0.5, 1.5), 0.6); sfx.creak(this.world(0, 1), true); play('groan', this.world(0, 1.2)); this.dust(-0.7, 1.2 + rnd(), 3, 0.32); }
  tear() { if (this.fall >= 0) return; this.fall = 0; this.collapse(1, { deep: 2, time: 1.0 }); this.longCracks(); sfx.breachBoom(this.world(0, 1.2)); this.lintelDown = true; }
  update(dt) {
    for (let i = this.queue.length - 1; i >= 0; i--) { const q = this.queue[i]; q.t -= dt; if (q.t <= 0) { this.queue.splice(i, 1); q.fn(); } }
    this.edgeT = (this.edgeT || 0) - dt; if (this.edge && this.edgeT <= 0) { this.edgeT = 0.12; this.ragged(); }
    this.jolt = damp(this.jolt, 0, 9, dt); const u = this.unit, sh = this.jolt * 0.006 * Math.sin(performance.now() * 0.09);
    if (this.fall < 0) {
      this.thetaV += ((this.want - this.theta) * 60 - this.thetaV * 9) * dt; this.theta += this.thetaV * dt;
      u.rotation.set(0.05 * this.theta, this.theta, -0.03 * this.theta); u.position.set(HW + 0.05 * this.theta + sh, 0, 0.12 * this.theta + sh * 0.5);
    } else if (!this.out) {      // it lets go: slides out of the wall, tips toward the unit and slams down flat
      this.fall += dt; const f = this.fall, a = clamp((f - 0.25) / 1.15, 0, 1); this.tilt = Math.PI / 2 * 0.985 * a * a * a;
      u.rotation.set(this.tilt, damp(u.rotation.y, 0.1, 2.5, dt), 0); u.position.set(HW + 0.03, 0.02, 0.1 + 0.32 * smooth(clamp(f / 0.7, 0, 1)));
      if (a >= 1) { this.out = true; this.onDown?.(); sfx.crash(this.world(0, 0.1, 1.2)); sfx.breachBoom(this.world(0, 0.1, 1)); for (let i = 0; i < 26; i++) { const s = rnd() < 0.5 ? -1 : 1; puff(this.world(s * (0.3 + rnd() * 0.5), 0.1, 0.4 + rnd() * 2), V(s * (0.6 + rnd()), 0.25 + rnd() * 0.5, (rnd() - 0.3) * 0.8), '#aba18c', 0.5, 2.6 + rnd() * 2, 2.8, 0.36); } off(this.col); navDirty(DOOR.x, DOOR.z, 1.4); this.bounce = 0.5; }
    } else if (this.bounce > 0) { this.bounce -= dt; u.rotation.x = Math.PI / 2 * 0.985 - 0.05 * Math.abs(Math.sin(this.bounce * 11)) * this.bounce; }
    if (this.lintelDown && this.lintel.rotation.z > -0.09) { this.lintel.rotation.z = Math.max(-0.09, this.lintel.rotation.z - dt * 0.12); this.lintel.position.y -= dt * 0.02; }
  }
}
