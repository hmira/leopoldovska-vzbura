// Kanál K-7 — limbs that bend the way limbs bend. A knee and an elbow are hinges: when a hand or a boot is put somewhere, the
// upper bone is turned so that the hinge lies across the plane of the limb, the lower bone only folds about it, the hand's
// turning over is shared out along the forearm, and the collar bone goes with a raised arm. Where there is a choice (the
// elbow may swing on its circle) the one that leaves the wrist and the shoulder most comfortable is taken.
import * as THREE from 'three';
const clamp = THREE.MathUtils.clamp;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q4 = () => new THREE.Quaternion();
const PW = (o) => o.getWorldPosition(V3());
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// the rotation that has `a` as its first axis and `b` as close as it can be as its second
const frame = (a, b) => { const x = a.clone().normalize(), y = b.clone().addScaledVector(x, -b.dot(x)).normalize(); return Q4().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, V3().crossVectors(x, y))); };
const setWorld = (bone, q) => { bone.quaternion.copy(bone.parent.getWorldQuaternion(Q4()).invert().multiply(q)); bone.updateMatrixWorld(true); };

/* Measured once, in the T-pose, facing +Z. */
export function measureBody(rig, bone) {
  const L = {};
  for (const [k, S, sx] of [['r', 'Right', -1], ['l', 'Left', 1]]) {
    for (const [name, up, lo, end, bendTo] of [['arm', k + 'Arm', k + 'Fore', k + 'Hand', V3(0, 0, 1)], ['leg', k + 'Up', k + 'Leg', k + 'Foot', V3(0, 0, -1)]]) {
      const U = rig[up], F = rig[lo], E = rig[end], d = PW(F).sub(PW(U)), d2 = PW(E).sub(PW(F)), h = V3().crossVectors(d.clone().normalize(), bendTo).normalize();
      const qU = U.getWorldQuaternion(Q4()).invert(), qF = F.getWorldQuaternion(Q4()).invert();
      L[k + name] = { U, F, E, a: d.length(), b: d2.length(), fU: frame(d.applyQuaternion(qU), h.clone().applyQuaternion(qU)).invert(), fF: frame(d2.clone().applyQuaternion(qF), h.clone().applyQuaternion(qF)).invert(),
        axF: d2.clone().applyQuaternion(qF).normalize(), rest: E.quaternion.clone(), sx };
    }
    const fb = rig[k + 'Foot'], q = fb.getWorldQuaternion(Q4()); L[k + 'sole'] = { q, h: PW(fb).y };
    const cl = bone(`${S}Shoulder`); L[k + 'clav'] = { b: cl, dir: PW(rig[k + 'Arm']).sub(PW(cl)).normalize() }; rig[k + 'Clav'] = cl;
  }
  return L;
}

/* the twist of q about axis (a unit vector), and what is left as a swing */
export function twistOf(q, ax) { const t = 2 * Math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w), w = wrap(t); const s = q.clone().multiply(Q4().setFromAxisAngle(ax, -w)); return [w, 2 * Math.acos(Math.min(1, Math.abs(s.w))), s]; }

// the collar bone goes a part of the way with the arm: up with a raised hand, forward with a reach across
export function shrug(L, k, T, u, f, w = 1) {
  const c = L[k + 'clav'], S = PW(c.b), A = PW(L[k + 'arm'].U), d0 = A.clone().sub(S).normalize(), to = T.clone().sub(A), far = clamp(to.length() / (L[k + 'arm'].a + L[k + 'arm'].b), 0, 1); to.normalize();
  const up = clamp(to.dot(u) * 0.75 + 0.25, 0, 1) * far, fw = clamp(to.dot(f), -0.2, 1) * far;
  const q0 = c.b.quaternion.clone(), ax = V3().crossVectors(d0, u).normalize(), ay = V3().crossVectors(d0, f).normalize();
  const q = c.b.getWorldQuaternion(Q4()); q.premultiply(Q4().setFromAxisAngle(ax, 0.42 * up * w)).premultiply(Q4().setFromAxisAngle(ay, 0.24 * fw * w)); setWorld(c.b, q); return q0;
}

/* Put the end of a limb at T. pole: a point on the side the joint should go to. hq: the hand's world rotation, if it matters.
   free: how far (rad) the elbow may leave the pole for comfort. w blends from the pose the limb already has. */
export function solveLimb(L, key, T, pole, { w = 1, hq = null, free = 0, down = null, roll = 0.55 } = {}) {
  const l = L[key]; if (w <= 0.001) return null;
  const { U, F, E, a, b } = l, S = PW(U), was = [U.quaternion.clone(), F.quaternion.clone(), E.quaternion.clone()];
  const n = T.clone().sub(S); let d = n.length(); n.divideScalar(d || 1); d = clamp(d, Math.abs(a - b) + 0.02, (a + b) * 0.9985);
  const c = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), s = Math.sqrt(1 - c * c), m0 = pole.clone().sub(S); m0.addScaledVector(n, -m0.dot(n)).normalize();
  const m1 = V3().crossVectors(n, m0);
  const at = (th) => {
    const m = m0.clone().multiplyScalar(Math.cos(th)).addScaledVector(m1, Math.sin(th)), J = S.clone().addScaledVector(n, a * c).addScaledVector(m, a * s), h = V3().crossVectors(m, n);       // the joint is out on m: the hinge is across
    const R = S.clone().addScaledVector(n, d), qU = frame(J.clone().sub(S), h).multiply(l.fU), qF = frame(R.sub(J), h).multiply(l.fF); return { m, J, qU, qF };
  };
  let th = 0;
  if (free && hq) {
    const cost = (x) => {
      const p = at(x), rel = p.qF.clone().multiply(l.rest).invert().multiply(hq), [tw, sw] = twistOf(rel, V3(0, 1, 0)); let e = 0.35 * x * x;
      e += 1.6 * Math.max(0, sw - 0.75) ** 2 + 0.25 * sw * sw + 1.1 * Math.max(0, Math.abs(tw) - 0.9) ** 2 + 0.12 * tw * tw; if (down) e += 0.3 * Math.max(0, -p.m.dot(down) + 0.1) ** 2; return e;
    };
    let best = 1e9; for (let i = -5; i <= 5; i++) { const x = free * i / 5, e = cost(x); if (e < best) { best = e; th = x; } }
    const g = free / 5, e0 = cost(th - g), e1 = cost(th), e2 = cost(th + g), den = e0 - 2 * e1 + e2; if (den > 1e-6) th = clamp(th + clamp(0.5 * g * (e0 - e2) / den, -g / 2, g / 2), -free, free);
  }
  const p = at(th); setWorld(U, p.qU); setWorld(F, p.qF);
  if (hq) {
    const rel = F.getWorldQuaternion(Q4()).multiply(l.rest).invert().multiply(hq), [tw] = twistOf(rel, V3(0, 1, 0));
    F.quaternion.multiply(Q4().setFromAxisAngle(l.axF, clamp(tw, -1.9, 1.9) * roll)); F.updateMatrixWorld(true); setWorld(E, hq);
  }
  if (w < 0.999) { [U, F, E].forEach((x, i) => { if (i < 2 || hq) x.quaternion.copy(was[i].slerp(x.quaternion, w)); }); U.updateMatrixWorld(true); }
  return p;
}
// the boot: toes along fwd, the sole facing away from up; the ankle gives way only as far as an ankle does
export function setSole(L, k, fwd, up, w = 1, lim = 0.75) {
  const l = L[k + 'leg'], E = l.E, x = V3().crossVectors(up, fwd).normalize(), q = Q4().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, V3().crossVectors(fwd, x).normalize(), fwd.clone().normalize())).multiply(L[k + 'sole'].q);
  const n = l.F.getWorldQuaternion(Q4()).multiply(l.rest), ang = n.angleTo(q); if (ang > lim) q.copy(n.slerp(q, lim / ang));
  const q0 = E.quaternion.clone(); setWorld(E, q); if (w < 0.999) { E.quaternion.copy(q0.slerp(E.quaternion, w)); E.updateMatrixWorld(true); }
  return q;
}
