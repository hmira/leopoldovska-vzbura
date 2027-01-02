// Kanál K-7 — putting the breathing mask on. One body performance (the hood part of the clip Don, see blender/clips_don.json),
// the same for you and for the buddy; you see it out of its eyes. The helmet stays on his head the whole time. On top of the
// clip: what is in the hands. The mask is on its place (the chest), then where the hands carry it, then on his face; the hands
// are brought exactly onto it, their own way otherwise.
import * as THREE from 'three';
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, span = (t, a, b) => smooth((t - a) / (b - a)), win = (t, w) => span(t, w[0], w[1]) * (1 - span(t, w[2], w[3]));
const PW = (o) => o.getWorldPosition(V3());
const basisQ = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));

// the clip is cut to its hood part: clip time c0 … c1; DON.lead is the time before it (the rifle goes on its sling)
export const DON = { lead: 0.55, c0: 3.0, c1: 6.0, T: 3.0, end: 0.55 + 3.0 + 0.75, hoodOn: 0.55 + 3.84 - 3.0, T0: 0.35 };       // the rifle goes on its sling before the clip and comes off it after
const tc = (t) => t - DON.lead + DON.c0;
export const donClipT = (t) => clamp(tc(t), DON.c0, DON.c1);
export const donWeight = (t) => span(tc(t), DON.c0 - 0.5, DON.c0 + 0.2) * (1 - span(tc(t), DON.c1 - 0.45, DON.c1 + 0.1));

// a path through keyed places: [time, place], each place a function of the body now; smooth in time, no stops in between
function path(keys, t) {
  const still = (o) => ({ p: o.p.clone(), q: o.q.clone(), flare: o.flare || 0, full: o.full ?? 1 }); if (t <= keys[0][0]) return still(keys[0][1]); if (t >= keys[keys.length - 1][0]) return still(keys[keys.length - 1][1]);
  let i = 0; while (t >= keys[i + 1][0]) i++;
  const k = (j) => keys[clamp(j, 0, keys.length - 1)], [t1, b] = k(i), [t2, c] = k(i + 1), [t0, a] = k(i - 1), [t3, d] = k(i + 2), h = t2 - t1, x = (t - t1) / h;
  const tan = (p0, p1, ta, tb) => (j) => (tb - ta > 1e-5 ? (p1.p.getComponent(j) - p0.p.getComponent(j)) / (tb - ta) : 0) * h, hold = (p, q) => p === q || p.rest && q.rest;
  const m1 = b.rest || hold(a, b) ? () => 0 : tan(a, c, t0, t2), m2 = c.rest || hold(c, d) ? () => 0 : tan(b, d, t1, t3), x2 = x * x, x3 = x2 * x, p = V3();
  for (let j = 0; j < 3; j++) p.setComponent(j, (2 * x3 - 3 * x2 + 1) * b.p.getComponent(j) + (x3 - 2 * x2 + x) * m1(j) + (-2 * x3 + 3 * x2) * c.p.getComponent(j) + (x3 - x2) * m2(j));
  return { p, q: b.q.clone().slerp(c.q, smooth(x)), flare: lerp(b.flare || 0, c.flare || 0, smooth(x)), full: lerp(b.full ?? 1, c.full ?? 1, smooth(x)) };
}

/* off: the man. B: the body now: { C, hips, f, s, u (chest axes; s = his right), E, hf, hu, hs (head axes) }.
   → places of helmet and hood, what each hand does, where the eyes go */
export function donScene(off, t0, B) {
  const t = tc(t0), { C, hips, f, s, u, E, hf, hu, hs } = B, at = (o, ...a) => { const p = o.clone(); for (let i = 0; i < a.length; i += 2) p.addScaledVector(a[i], a[i + 1]); return p; };
  const cq = basisQ(s.clone().negate(), u, f), Hq = basisQ(hs.clone().negate(), hu, hf), tilt = (q, a, ax = s) => new THREE.Quaternion().setFromAxisAngle(ax, a).multiply(q);      // + = the front goes up
  const UPW = V3(0, 1, 0), fw = V3().crossVectors(UPW, s).normalize(); if (fw.dot(f) < 0) fw.negate(); const rt = V3().crossVectors(fw, UPW), hq0 = basisQ(rt.clone().negate(), UPW, fw);        // level axes at the hips
  // the helmet stays where it is: on his head
  const helmet = { p: at(E, hu, 0.0), q: Hq, flare: 0, full: 1 };
  // the mask: on the chest, taken by its cheeks, up in front of the face, pressed on, seated
  const D = {
    chest: { p: at(C, f, 0.17, u, -0.17), q: tilt(cq, -0.22), full: 0.72, rest: 1 }, take: { p: at(C, f, 0.24, u, -0.02), q: tilt(cq, 0.15), full: 0.9 },
    face: { p: at(E, hf, 0.17, hu, -0.045), q: tilt(Hq, 0.18, hs) }, on: { p: E.clone(), q: Hq, rest: 1 },
  };
  const hood = path([[3.02, D.chest], [3.2, D.take], [3.5, D.face], [3.84, D.on]], t);
  const tug = 0.005 * Math.sin((t - 3.84) * 12) * span(t, 3.84, 3.95) * (1 - span(t, 4.1, 4.4)); hood.p.addScaledVector(hf, tug);

  /* the hands: their own clip pose, brought onto the thing while they have hold of it */
  const M4 = (o) => new THREE.Matrix4().compose(o.p, o.q, V3(1, 1, 1)), md = M4(hood), dir = (o, v) => v.applyQuaternion(o.q);
  const own = (k2, S) => { const q = off.rig[k2 + 'Hand'].getWorldQuaternion(new THREE.Quaternion()); return { fing: V3(0, 1, 0).applyQuaternion(q), palm: off.palm[S].clone().applyQuaternion(q), K: PW(off.rig[k2 + 'Hand']).addScaledVector(V3(0, 1, 0).applyQuaternion(q), off.handLen[S]), el: PW(off.rig[k2 + 'Fore']) }; };
  const spin = 0;
  const side = (kx) => {
    const k2 = kx > 0 ? 'r' : 'l', S = kx > 0 ? 'Right' : 'Left', me = own(k2, S), out = s.clone().multiplyScalar(kx), G = [];
    // by the cheeks of the mask: the palms on its sides, the fingers up along them
    const rim = () => { const K = V3(-0.09 * kx, -0.07, 0.03).applyMatrix4(md), n = dir(hood, V3(kx, 0, -0.1)), fg = me.fing.clone().multiplyScalar(0.45).add(dir(hood, V3(0.15 * kx, 0.75, 0.25))); return { K, palm: n, fing: fg, mix: { open: 0.35, bar: 0.65 } }; };
    // the head straps: both hands behind the ears, down under the helmet, smoothing them over the back of the head
    const strap = () => { const K = V3(-0.112 * kx, -0.035, -0.095).applyMatrix4(md), n = dir(hood, V3(kx, 0, 0.55)), fg = me.fing.clone().multiplyScalar(0.3).add(dir(hood, V3(0.05 * kx, -0.55, -0.8))); return { K, palm: n, fing: fg, mix: { open: 0.8, bar: 0.2 } }; };
    G.push([win(t, [2.9, 3.12, 3.58, 3.84]), rim], [win(t, [3.7, 3.98, 4.3, 4.55]), strap]);
    // the cheeks of the hood pressed home with both palms, fingers along the rings
    const pr = 0.005 * Math.sin(t * 10); G.push([win(t, kx > 0 ? [4.5, 4.78, 5.4, 5.72] : [4.55, 4.85, 5.34, 5.66]), () => ({ K: (off.fpv ? V3(-(0.105 - pr) * kx, -0.03, 0.155) : V3(-(0.098 - pr) * kx, -0.055, 0.082)).applyMatrix4(md), palm: dir(hood, V3(kx, 0, -0.45)), fing: dir(hood, off.fpv ? V3(0.5 * kx, 0.85, 0.1) : V3(0.25 * kx, 0.8, 0.62)), mix: { open: 0.75, bar: 0.25 } })]);
    let w = 0, R = { K: me.K.clone(), fing: me.fing.clone(), palm: me.palm.clone(), mix: { open: 0.8, bar: 0.2 } };
    for (const [x, fn] of G) if (x > 0.002) {
      const a = fn(), k = x / Math.max(w + x, 1e-5) * 1, nm = {}; a.palm.normalize(); a.fing.normalize().multiplyScalar(0.45).add(a.K.clone().sub(me.el).normalize()); a.fing.addScaledVector(a.palm, -a.fing.dot(a.palm) * 0.9).normalize();      // the fingers go on where the forearm points: nobody's wrist is broken over it
      w = Math.max(w, x);
      const kk = w === x ? x : k * x; R.K.lerp(a.K, kk); R.fing.lerp(a.fing, kk).normalize(); R.palm.lerp(a.palm, kk).normalize(); for (const n of ['open', 'bar']) nm[n] = lerp(R.mix[n] || 0, a.mix[n] || 0, kk); R.mix = nm;
    }
    R.pole = me.el.clone().addScaledVector(out, 0.06).addScaledVector(u, -0.05); R.w = w; R.busy = w; return R;
  };
  const R = side(1), L = side(-1);

  /* where he looks: at the work */
  const gz = [[1, at(E, fw, 2)]], add = (w, p) => { if (w > 0.001) gz.push([w, p]); };
  const hands = R.K.clone().lerp(L.K, 0.5);
  add(7 * win(t, [2.3, 2.75, 3.2, 3.45]), at(C, fw, 0.17, UPW, -0.17)); add(12 * win(t, [3.1, 3.3, 3.5, 3.75]), hands);
  add(10 * win(t, [4.1, 4.4, 5.4, 5.75]), at(E, hf, 0.5, hu, -0.04)); add(1.5 * win(t, [5.7, 5.9, 6.1, 6.4]), at(C, fw, 0.5, UPW, -0.05));
  let W = 0; const g = V3(); for (const [w, p] of gz) { g.addScaledVector(p.clone().sub(E).normalize(), w); W += w; } g.divideScalar(W).normalize();
  return { helmet, hood, R, L, spin, gaze: g, on: t >= 3.84, t };
}
