// Leopoldovská vzbura — navigation over several storeys (level Vpád do bloku). The yard's nav grid in world.js is one flat
// layer; a building needs one per storey plus the stairs between them. Each layer holds, per 0.25 m cell, the height of the
// floor a man would stand on there (only colliders marked `floor` count: slabs and steps, never table tops) and whether he
// fits. Neighbouring cells are linked wherever the step between them is no higher than a stair, in the same layer or the one
// above / below, so the flights join the storeys by themselves. world.js hands all its queries over while this is set.
import { THREE } from './core.js';
import { collidersNear, toLocal, terrainHeight } from './world.js';

const STEP = 0.46, HEAD = 1.75, FIT = 0.33;

export class Nav3 {
  /** bases: the floor height of each storey, lowest first; box: x0, z0, x1, z1 in metres */
  constructor({ x0, z0, x1, z1, bases, top, cell = 0.25, avoid = [] }) {
    Object.assign(this, { x0, z0, cell, bases, top, avoid });
    this.w = Math.round((x1 - x0) / cell); this.h = Math.round((z1 - z0) / cell); this.L = bases.length;
    const n = this.n = this.w * this.h, N = n * this.L;
    this.y = new Float32Array(N).fill(NaN); this.free = new Uint8Array(N);
    this.g = new Float32Array(N); this.came = new Int32Array(N); this.seen = new Uint32Array(N); this.stamp = 0; this.comp = null;
    this.build(0, 0, this.w - 1, this.h - 1); if (avoid.length) this.keepWhole();
  }
  /** Things lying about (`avoid`) are walked round, but none may shut off a corner of a room: the ones that do are left out. */
  keepWhole() {
    const all = this.avoid; this.avoid = []; this.build(0, 0, this.w - 1, this.h - 1); this.component(0); const C0 = this.comp;
    for (let round = 0, use = all; round < 5; round++) {
      this.avoid = use; this.build(0, 0, this.w - 1, this.h - 1); this.component(0); const C = this.comp, main = new Map(), size = new Map();
      for (let i = 0; i < C.length; i++) if (this.free[i]) size.set(C[i], (size.get(C[i]) ?? 0) + 1);
      for (let i = 0; i < C.length; i++) if (this.free[i] && (size.get(C[i]) > (size.get(main.get(C0[i])) ?? 0))) main.set(C0[i], C[i]);
      const cut = []; for (let i = 0; i < C.length; i++) if (this.free[i] && C[i] !== main.get(C0[i])) { const c = i % this.n; cut.push([this.x0 + (c % this.w + 0.5) * this.cell, this.y[i], this.z0 + (((c / this.w) | 0) + 0.5) * this.cell]); }
      if (!cut.length) break; use = use.filter((a) => !cut.some((q) => Math.abs(q[1] - a[1]) < 0.4 && Math.hypot(q[0] - a[0], q[2] - a[2]) < 0.9));
    }
  }
  build(i0, j0, i1, j1) {
    const { cell, w, n, L } = this;
    this.comp = null;
    for (let j = Math.max(0, j0); j <= Math.min(this.h - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(w - 1, i1); i++) {
      const x = this.x0 + (i + 0.5) * cell, z = this.z0 + (j + 0.5) * cell, cols = collidersNear(x, z), near = [];
      for (const c of cols) {
        if (c.maxY < -1e8) continue;
        const [lx, lz] = toLocal(c, x, z), dx = Math.max(Math.abs(lx) - c.h.x, 0), dz = Math.max(Math.abs(lz) - c.h.z, 0);
        if (dx < 0.5 && dz < 0.5) near.push(c, Math.hypot(dx, dz));
      }
      for (let l = 0; l < L; l++) {
        const lo = this.bases[l] - 0.25, hi = (l + 1 < L ? this.bases[l + 1] : this.top) - 0.05;
        let f = NaN;
        if (l === 0) { const t = terrainHeight(x, z, 0); if (t < hi) f = t; }
        for (let k = 0; k < near.length; k += 2) { const c = near[k]; if (c.floor && near[k + 1] === 0 && c.maxY >= lo && c.maxY < hi && !(f >= c.maxY)) f = c.maxY; }
        const id = l * n + j * w + i;
        this.y[id] = f;
        let ok = f === f;
        for (let k = 0; ok && k < near.length; k += 2) {
          const c = near[k];
          if (c.maxY <= f + 0.42 || c.minY > f + HEAD || c.navPass) continue;
          if (near[k + 1] < FIT) ok = false;
        }
        for (const a of this.avoid) if (ok && Math.abs(a[1] - f) < 0.3 && Math.hypot(a[0] - x, a[2] - z) < 0.5) ok = false;
        this.free[id] = ok ? 1 : 0;
      }
    }
  }
  /** y: something was broken open here (a barricade on the floor at y): chairs lying near no longer count, the way through must be free */
  refresh(x, z, r, y) {
    if (y !== undefined) this.avoid = this.avoid.filter((a) => Math.abs(a[1] - y) > 0.5 || Math.hypot(a[0] - x, a[2] - z) > 2.6);
    const c = this.cell;
    this.build(Math.floor((x - r - this.x0) / c), Math.floor((z - r - this.z0) / c), Math.floor((x + r - this.x0) / c), Math.floor((z + r - this.z0) / c));
  }
  col(x, z) {
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }
  /** the free node under a man standing at height y (undefined: the lowest storey), or -1 */
  node(x, z, y = this.bases[0], tol = 0.75) {
    const c = this.col(x, z); if (c < 0) return -1;
    let best = -1, bd = tol;
    for (let l = 0; l < this.L; l++) { const id = l * this.n + c; if (!this.free[id]) continue; const d = Math.abs(this.y[id] - y); if (d <= bd) { bd = d; best = id; } }
    return best;
  }
  isFree(x, z, y) { return this.node(x, z, y) >= 0; }
  nearestFree(x, z, maxR = 12, y = this.bases[0]) {
    const ci = Math.floor((x - this.x0) / this.cell), cj = Math.floor((z - this.z0) / this.cell), R = maxR * 2;
    for (let r = 0; r <= R; r++) {
      let best = null, bd = 1e9;
      for (let j = cj - r; j <= cj + r; j++) {
        if (j < 0 || j >= this.h) continue;
        const edge = Math.abs(j - cj) === r;
        for (let i = ci - r; i <= ci + r; i += edge ? 1 : Math.max(1, 2 * r)) {
          if (i < 0 || i >= this.w) continue;
          for (let l = 0; l < this.L; l++) {
            const id = l * this.n + j * this.w + i; if (!this.free[id] || Math.abs(this.y[id] - y) > 1.4) continue;
            const cx = this.x0 + (i + 0.5) * this.cell, cz = this.z0 + (j + 0.5) * this.cell, d = (cx - x) ** 2 + (cz - z) ** 2;
            if (d < bd) { bd = d; best = [cx, cz, this.y[id]]; }
          }
        }
      }
      if (best) return best;
    }
    return null;
  }
  /** walk the straight line from a at height ay; returns the last point reached [x, z, y, whole?] */
  walk(ax, az, bx, bz, ay) {
    const D = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(D / 0.12));
    let id = this.node(ax, az, ay), x = ax, z = az, y = ay;
    if (id < 0) return [ax, az, ay, false];
    y = this.y[id];
    let c = id % this.n;
    for (let k = 1; k <= n; k++) {
      const nx = ax + (bx - ax) * k / n, nz = az + (bz - az) * k / n, nc = this.col(nx, nz);
      if (nc !== c) {
        const m = nc < 0 ? -1 : this.node(nx, nz, y, STEP);
        if (m < 0) return [x, z, y, false];
        y = this.y[m]; c = nc;
      }
      x = nx; z = nz;
    }
    return [x, z, y, true];
  }
  lineFree(ax, az, bx, bz, ay, by) {
    const e = this.walk(ax, az, bx, bz, ay ?? this.bases[0]);
    return e[3] && (by === undefined || Math.abs(e[2] - by) < 0.8);
  }
  neighbours(id, out) {
    const { w, h, n, L, free, y } = this, l = (id / n) | 0, c = id % n, i = c % w, j = (c / w) | 0;
    out.length = 0;
    const at = (ni, nj) => {
      if (ni < 0 || nj < 0 || ni >= w || nj >= h) return -1;
      const nc = nj * w + ni;
      for (const nl of [l, l + 1, l - 1]) { if (nl < 0 || nl >= L) continue; const m = nl * n + nc; if (free[m] && Math.abs(y[m] - y[id]) <= STEP) return m; }
      return -1;
    };
    const a = at(i - 1, j), b = at(i + 1, j), d = at(i, j - 1), e = at(i, j + 1);
    if (a >= 0) out.push(a, 1); if (b >= 0) out.push(b, 1); if (d >= 0) out.push(d, 1); if (e >= 0) out.push(e, 1);
    // no corner cutting: a diagonal only where both cells beside it can be stepped on
    for (const [p, q, di, dj] of [[a, d, -1, -1], [b, d, 1, -1], [a, e, -1, 1], [b, e, 1, 1]]) if (p >= 0 && q >= 0) { const m = at(i + di, j + dj); if (m >= 0) out.push(m, Math.SQRT2); }
    return out;
  }
  component(id) {
    if (!this.comp) {
      const N = this.n * this.L, C = this.comp = new Int32Array(N), Q = new Int32Array(N), nb = [];
      let k = 0;
      for (let s = 0; s < N; s++) {
        if (!this.free[s] || C[s]) continue;
        C[s] = ++k; Q[0] = s;
        for (let a = 0, b = 1; a < b; a++) { this.neighbours(Q[a], nb); for (let t = 0; t < nb.length; t += 2) if (!C[nb[t]]) { C[nb[t]] = k; Q[b++] = nb[t]; } }
      }
    }
    return this.comp[id];
  }
  /** can a man get from one to the other at all (doors count as open, barricades as closed)? */
  reachable(a, b) {
    const s = this.nearestFree(a.x, a.z, 3, a.y), t = this.nearestFree(b.x, b.z, 3, b.y);
    return !!(s && t) && this.component(this.node(s[0], s[1], s[2])) === this.component(this.node(t[0], t[1], t[2]));
  }
  findPath(sx, sz, tx, tz, sy = this.bases[0], ty = sy) {
    const s = this.nearestFree(sx, sz, 4, sy), t = this.nearestFree(tx, tz, 8, ty);
    if (!s || !t) return null;
    if (this.lineFree(s[0], s[1], t[0], t[1], s[2], t[2])) return [new THREE.Vector3(t[0], t[2], t[1])];
    const start = this.node(s[0], s[1], s[2]), goal = this.node(t[0], t[1], t[2]);
    if (start < 0 || goal < 0 || this.component(start) !== this.component(goal)) return null;
    this.stamp += 2; if (this.stamp > 4e9) { this.seen.fill(0); this.stamp = 2; }
    const { w, n, g, came, seen } = this, st = this.stamp, gi = (goal % n) % w, gj = ((goal % n) / w) | 0, gy = this.y[goal];
    // the climb counts too: a storey is ~11 m of stairs, so floors apart are never searched as if they were close
    const H = (id) => { const c = id % n, dx = Math.abs(c % w - gi), dz = Math.abs(((c / w) | 0) - gj); return Math.max(dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz), Math.abs(this.y[id] - gy) * 6); };
    const heap = [], push = (f, id) => { let k = heap.push([f, id]) - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; for (let k = 0; ;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    g[start] = 0; came[start] = -1; seen[start] = st; push(H(start), start);
    const nb = []; let found = false;
    while (heap.length) {
      const id = pop()[1];
      if (seen[id] === st + 1) continue;
      if (id === goal) { found = true; break; }
      seen[id] = st + 1;
      this.neighbours(id, nb);
      for (let k = 0; k < nb.length; k += 2) {
        const m = nb[k]; if (seen[m] === st + 1) continue;
        const ng = g[id] + nb[k + 1];
        if (seen[m] !== st || ng < g[m]) { g[m] = ng; came[m] = id; seen[m] = st; push(ng + H(m), m); }
      }
    }
    if (!found) return null;
    const pts = [];
    for (let c = goal; c !== -1; c = came[c]) { const q = c % n; pts.push(new THREE.Vector3(this.x0 + (q % w + 0.5) * this.cell, this.y[c], this.z0 + (((q / w) | 0) + 0.5) * this.cell)); }
    pts.reverse();
    // string-pull: keep only the points he can't walk straight past
    const out = []; let a = pts[0], k = 0;
    while (k < pts.length - 1) {
      let far = k + 1;
      for (let m = Math.min(pts.length - 1, k + 90); m > k + 1; m -= m - k > 24 ? 4 : 1) if (this.lineFree(a.x, a.z, pts[m].x, pts[m].z, a.y, pts[m].y)) { far = m; break; }
      out.push(pts[far]); a = pts[far]; k = far;
    }
    return out;
  }
}
