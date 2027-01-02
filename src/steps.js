// Leopoldovská vzbura — a standing man's feet stay where they are on the ground. The clips of standing, boxing or cowering, their fades and a man
// turning on the spot all dragged both feet over the floor as if on ice. Here each foot is held in its place (two-bone IK) and is lifted over, one
// at a time, once the body has moved off it. Measured by tools/hlava/vsmyk.py.
import * as THREE from 'three';
import { twoBoneIK } from './gait.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (t) => t * t * (3 - 2 * t), TURN = 1.0, UP = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3(), N = new THREE.Vector3(), QA = new THREE.Quaternion(), QB = new THREE.Quaternion();

/** legs: [[thigh, shin, foot], [the right one]]. → step(dt, how, pos, yaw), to be called when the pose is done; true when the legs were set. how: true — he stands;
    'go' — he walks: the foot he stands on is held where it came down (in a bend it slid round with the body); false — neither, what was held is let go. `reach`: how far off (m) a foot may be before it steps. */
export function makeSteps(legs, { reach = 0.09 } = {}) {
  const at = new THREE.Vector3(), v = new THREE.Vector3(), D = new THREE.Vector3(), f = legs.map(() => ({ at: new THREE.Vector3(), from: new THREE.Vector3(), o: new THREE.Vector3(), t: 1, yaw: 0, h: 0.03, lock: false, base: 0.12, u: 0 }));
  let k = 0, was = false, set = false;
  return (dt, how, pos, yaw) => {
    if (dt <= 0) return false;
    const on = how === true, go = how === 'go'; let jump = !set;
    if (set) { A.copy(pos).sub(at).divideScalar(dt).setY(0); if (A.length() * dt > 0.35) jump = true; } if (jump) { A.set(0, 0, 0); k = 0; was = false; for (const q of f) { q.o.set(0, 0, 0); q.u = 0; q.lock = false; q.yaw = yaw; } }
    at.copy(pos); set = true; v.lerp(A, 1 - Math.exp(-10 * dt)); k += ((on ? 1 : 0) - k) * (1 - Math.exp(-9 * dt)); if (k < 0.01) k = 0;
    if (!on && !go && !k && f.every((q) => q.o.lengthSq() < 1e-6 && !q.u)) { was = false; for (const q of f) q.yaw = yaw; return false; }      // (nothing held: an old heading kept from here turned his foot right round when he walked off)
    const F = legs.map((q) => q[2].getWorldPosition(new THREE.Vector3())), Q = legs.map((q) => q[2].getWorldQuaternion(new THREE.Quaternion()));
    if (on && !was) f.forEach((q, i) => { q.at.copy(q.lock ? q.at : N.copy(F[i]).add(q.o)); q.from.copy(q.at); q.t = 1; if (!k) q.yaw = yaw; }); was = on;      // (he starts from where his feet are)
    const off = f.map((q, i) => Math.hypot(F[i].x - q.at.x, F[i].z - q.at.z) + Math.abs(wrap(yaw - q.yaw)) * 0.2), T = Math.min(0.32, Math.max(0.17, 0.32 - 0.09 * v.length()));
    if (on && f.every((q) => q.t >= 0.95)) { const i = off[0] > off[1] ? 0 : 1; if (off[i] > reach) { const q = f[i]; q.t = 0; q.from.copy(q.at); q.h = 0.03 + Math.min(0.06, off[i] * 0.25); } }
    D.set(Math.sin(yaw), 0, Math.cos(yaw)); let any = false;
    f.forEach((q, i) => {
      const p = F[i], h = p.y - pos.y;
      if (on) {
        if (q.t < 1) { const s0 = ease(q.t); q.t = Math.min(1, q.t + dt / T); const s = ease(q.t); q.at.lerpVectors(q.from, N.copy(p).addScaledVector(v, T * (1 - q.t) + 0.09), s); q.yaw += wrap(yaw - q.yaw) * Math.min(1, (s - s0) / Math.max(1e-4, 1 - s0)); q.u = q.t >= 1 ? 0 : q.h * Math.sin(Math.PI * q.t); }
        if (off[i] > 0.8) { q.at.copy(p); q.yaw = yaw; }
        q.o.subVectors(q.at, p).setY(0); q.lock = q.t >= 1;
      } else {
        q.base = Math.min(q.base + 0.01 * dt, Math.max(0.05, h)); const low = go && h < q.base + 0.03; q.yaw += wrap(yaw - q.yaw) * (1 - Math.exp(-12 * dt)); q.t = 1;
        if (low && !q.lock && q.u < 0.01) q.at.copy(p).add(q.o);
        if (low && q.u < 0.01 && Math.hypot(q.at.x - p.x, q.at.z - p.z) < 0.2) { q.lock = true; q.o.subVectors(q.at, p).setY(0); } else { q.lock = false; q.o.multiplyScalar(Math.exp(-11 * dt)); }
        q.u = q.u < 0.002 ? 0 : q.u * Math.exp(-11 * dt);      // (he set off in the middle of a step: the foot is not dropped)
      }
      // the foot never lags more than TURN behind him: a man spinning fast drags it round. Near half a turn "the shorter way" changed sides and the foot flipped in one frame.
      const lag = wrap(yaw - q.yaw); if (Math.abs(lag) > TURN) q.yaw = yaw - Math.sign(lag) * TURN;
      const tw = wrap(q.yaw - yaw); if (!on && q.o.lengthSq() < 4e-6 && Math.abs(tw) < 0.01 && !k && !q.u) return; any = true;
      p.add(q.o); p.y += q.u; const [a, b, c] = legs[i], knee = b.getWorldPosition(new THREE.Vector3()).addScaledVector(D, Math.max(0.6 * k, 0.45 * Math.min(1, q.o.length() / 0.08)));      // (almost straight, a knee has to be told which way to bend)
      twoBoneIK(a, b, c, p, knee, 1);
      c.quaternion.copy(c.parent.getWorldQuaternion(QA).invert().multiply(QB.setFromAxisAngle(UP, tw).multiply(Q[i]))); c.updateMatrixWorld(true);
    });
    return any;
  };
}

/** He has walked into something and it put him back: p is where he ended, (x, z) where his speed alone would have taken him. The part of his speed that goes into it is gone; along it he keeps going. (He kept the whole of it, and his legs ran on the spot at every wall.) */
export function bump(vel, x, z, p, dt = 1 / 60) {
  const nx = p.x - x, nz = p.z - z, d = Math.hypot(nx, nz); if (d < 1e-5) return; const v = (vel.x * nx + vel.z * nz) / d;
  if (v < 0) { const k = Math.min(-v, Math.max(-v * (1 - Math.exp(-11 * dt)), 18 * dt)); vel.x += k * nx / d; vel.z += k * nz / d; }      // over a couple of tenths: from a sprint the legs stopped dead in one frame
}
