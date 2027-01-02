// Kanál K-7 — how a man gets about on his two feet, for the one you can see. The walk and the run clips share one phase that
// advances with the ground he actually covers (so a jog is a stride between the two, not two men on top of each other); a boot
// that is down stays where it is put until its turn comes; standing still he turns by stepping round, head first.
import * as THREE from 'three';
import { solveLimb, setSole, twistOf } from './ug_body.js';
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V3(0, 1, 0);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const PW = (o) => o.getWorldPosition(V3());
const STRIDE = { Run: 4.11 * 0.6667 };        // metres per cycle of the clips (the walk's: off.strideW, each man has his own)

// where in each clip the right boot comes down in front: the phases are lined up on that; and how high the ankles stand
export function measureGait(off) {
  const { act, mixer, rig, root } = off, G = off.gait = { ph: 0, v: 0, run: 0, w: 0, at: {}, yawV: 0, head: 0, headP: 0, feet: { r: {}, l: {} }, lift: 0, sway: 0, rise: 0, shift: 0, t: 0 };
  const W = Object.fromEntries(Object.keys(act).map((n) => [n, act[n].getEffectiveWeight()]));
  for (const n of ['Walk', 'Run']) {
    for (const m in act) act[m].setEffectiveWeight(m === n ? 1 : 0); const D = act[n].getClip().duration; let best = -9; G.at[n] = 0;
    for (let i = 0; i < 48; i++) { act[n].time = D * i / 48; const ts = act[n].timeScale; act[n].timeScale = 0; mixer.update(0); act[n].timeScale = ts; root.updateMatrixWorld(true); const d = PW(rig.rFoot).z - PW(rig.lFoot).z; if (d > best) { best = d; G.at[n] = i / 48; } }
  }
  for (const m in act) act[m].setEffectiveWeight(m === 'Idle' ? 1 : 0); act.Idle.time = 0; mixer.update(0); root.updateMatrixWorld(true);
  for (const k of ['r', 'l']) { const p = PW(rig[k + 'Foot']); G.feet[k] = { rest: p.clone(), h: p.y, lock: null, off: V3(), yaw: 0, yOff: 0, step: 0 }; }
  for (const m in act) act[m].setEffectiveWeight(W[m]);
}

/* before the mixer: weights and times of Idle / Walk / Run for the speed he really has */
export function gaitClips(off, dt, v, fwd = 1, scale = 1) {
  const G = off.gait, a = off.act; G.v += (v - G.v) * (1 - Math.exp(-9 * dt));
  // with the breathing set and a rifle nobody sprints: the run stops short of the clip's full kick, a heavy jog
  const run = 0.7 * smooth((G.v - 1.6) / 0.95), w = smooth(G.v / 0.75); G.run = run; G.w = w;
  const stride = lerp(off.strideW * lerp(0.72, 1.06, smooth(G.v / 1.7)), STRIDE.Run, run); G.ph = (G.ph + fwd * v * dt / stride + 10) % 1;
  off.walkW = w * (1 - run); off.runW = w * run;
  for (const n of ['Walk', 'Run']) { a[n].timeScale = 0; a[n].time = ((G.ph + G.at[n]) % 1) * a[n].getClip().duration; }
  a.Walk.setEffectiveWeight(off.walkW * scale); a.Run.setEffectiveWeight(off.runW * scale); a.Idle.setEffectiveWeight((1 - w) * scale); a.Idle.setEffectiveTimeScale(0.8);
}

/* after the body has been put down (root at pos, yaw): the boots. ground(x, z) → floor height */
export function gaitFeet(off, dt, yaw, ground, w = 1) {
  const G = off.gait, r = off.rig, L = off.limbs, moving = G.v > 0.22, f = V3(Math.sin(yaw), 0, Math.cos(yaw)), s = V3().crossVectors(f, UP), out = {};
  const other = { r: 'l', l: 'r' }; let want = null;
  // the Idle clip stands him in a fencer's deep stride, one heel off the ground: standing, he stands — boots under the hips,
  // a little apart, the left one a half step forward as a man holds a rifle, flat on the ground, the knees nearly straight
  const still = 1 - smooth((G.v - 0.15) / 0.6), hips = PW(r.hips), stance = (k, d) => hips.clone().addScaledVector(s, (k === 'r' ? 0.12 : -0.12) + d).addScaledVector(f, k === 'r' ? -0.05 : 0.07);
  if (still > 0.001) {       // not one boot down in the gutter and the other knee bent: a step aside, to where both stand level
    const level = (d) => { const a = stance('r', d), b = stance('l', d); return Math.abs(ground(a.x, a.z) - ground(b.x, b.z)) < 0.025; };
    G.shift += (([0, 0.07, -0.07, 0.14, -0.14, 0.2, -0.2].find(level) ?? 0) - G.shift) * (1 - Math.exp(-5 * dt));
  }
  for (const k of ['r', 'l']) {
    const F = G.feet[k], A = PW(r[k + 'Foot']); let g = ground(A.x, A.z);
    if (still > 0.001) {
      const D = stance(k, G.shift); D.y = ground(D.x, D.z) + F.h;
      A.lerp(D, still); g = ground(A.x, A.z);
    }
    out[k] = { A, g };
    // the boot he stands on: low and hardly moving over the floor (the clip's swinging one goes at twice his pace). By height alone it was
    // seen standing only a third of the time, a planted ankle sits a few cm higher than standing still, and he skated
    const vA = F.pa && dt > 0 ? Math.hypot(A.x - F.pa.x, A.z - F.pa.z) / dt : 0; (F.pa ??= A.clone()).copy(A);
    const low = A.y - g < F.h + (G.run > 0.5 ? 0.04 : 0.055) && vA < 0.6 * Math.max(G.v, 0.6);
    if (!F.lock) { F.lock = A.clone(); F.lyaw = yaw; }
    if (F.step > 0) continue;
    if (moving) {
      if (low && !F.down) { F.down = true; F.lock.copy(A).add(F.off); F.lyaw = yaw + F.yOff; }
      if (!low) F.down = false;
      if (F.down) { F.off.set(F.lock.x - A.x, 0, F.lock.z - A.z); F.yOff = wrap(F.lyaw - yaw); if (F.off.length() > 0.2 || Math.abs(F.yOff) > 0.7) F.down = false; }
      if (!F.down) { const d = Math.exp(-11 * dt); F.off.multiplyScalar(d); F.yOff *= d; }
    } else {          // standing: the boot stays, until the body has gone too far from over it
      if (!F.down) { F.down = true; F.lock.copy(A).add(F.off); F.lyaw = yaw + F.yOff; }
      F.off.set(F.lock.x - A.x, 0, F.lock.z - A.z); F.yOff = wrap(F.lyaw - yaw);
      const e = F.off.length() / 0.13 + Math.abs(F.yOff) / 0.42; if (e > 1 && G.feet[other[k]].step <= 0 && (!want || e > want.e)) want = { k, e };
    }
  }
  if (want) { const F = G.feet[want.k]; F.step = 1e-4; F.from = F.off.clone(); F.fy = F.yOff; F.T = 0.36; F.lead = clamp(G.yawV * 0.16, -0.35, 0.35); }
  let up = 0, sway = 0;
  for (const k of ['r', 'l']) {
    const F = G.feet[k], o = out[k]; let lift = 0;
    if (F.step > 0) {
      F.step = Math.min(1, F.step + dt / F.T); const e = smooth(F.step); F.off.copy(F.from).multiplyScalar(1 - e); F.yOff = lerp(F.fy, F.lead, e); lift = 0.065 * Math.sin(Math.PI * F.step) ** 1.2; up += Math.sin(Math.PI * F.step); sway += (k === 'r' ? -1 : 1) * Math.sin(Math.PI * F.step);
      if (F.step >= 1 || moving) { F.step = 0; F.down = !moving; F.lock.copy(o.A).add(F.off); F.lyaw = yaw + F.yOff; }
    }
    o.T = o.A.clone().add(F.off); o.T.y = Math.max(o.A.y, o.g + F.h) + lift;
    if (!moving || F.down) { const gg = ground(o.T.x, o.T.z); o.T.y = Math.max(o.T.y, gg + F.h + lift); if (!moving) o.T.y = gg + F.h + lift; }
  }
  // the weight goes over the standing leg while the other one steps
  const kS = 1 - Math.exp(-10 * dt); G.sway += (sway * 0.028 - G.sway) * kS; G.lift += (up * 0.012 - G.lift) * kS;
  off.root.position.addScaledVector(s, G.sway * w); off.root.position.y -= G.lift * w; off.root.updateMatrixWorld(true);
  if (still > 0.001) {       // up from the clip's crouch: as high as the shorter leg lets him, never through it
    let rise = 0.12; for (const k of ['r', 'l']) { const H = PW(r[k + 'Up']), T = out[k].T, len = (L[k + 'leg'].a + L[k + 'leg'].b) * 0.998, h = Math.hypot(T.x - H.x, T.z - H.z); rise = Math.min(rise, T.y + Math.sqrt(Math.max(0, len * len - h * h)) - H.y); }
    G.rise += (Math.max(0, rise) * still - G.rise) * (1 - Math.exp(-6 * dt));
  } else G.rise *= Math.exp(-6 * dt);
  off.root.position.y += G.rise * w; off.root.position.addScaledVector(s, G.shift * 0.6 * still * w); off.root.updateMatrixWorld(true);
  for (const k of ['r', 'l']) {
    const F = G.feet[k], o = out[k], H = PW(r[k + 'Up']), K = PW(r[k + 'Leg']), q = r[k + 'Foot'].getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(UP, F.yOff));
    const reach = L[k + 'leg'].a + L[k + 'leg'].b - 0.004, d = o.T.clone().sub(H);
    if (moving && F.down && d.length() > reach) {      // the leg is straight out behind him: the heel comes off, the boot stays where it stands
      const h = Math.hypot(d.x, d.z); o.T.y = Math.min(o.T.y + 0.08, Math.max(o.T.y, H.y - Math.sqrt(Math.max(0, reach * reach - h * h)))); d.copy(o.T).sub(H); }
    if (d.length() > reach) { const dy = d.y; d.y = 0; d.setLength(Math.sqrt(Math.max(1e-4, reach * reach - dy * dy))); o.T.x = H.x + d.x; o.T.z = H.z + d.z; }
    const kd = K.clone().sub(H).addScaledVector(f, 0.06), pole = H.clone().add(kd.applyAxisAngle(UP, F.yOff * 0.5));
    if (still > 0.001) pole.lerp(H.clone().addScaledVector(f, 0.6).addScaledVector(s, k === 'r' ? 0.09 : -0.02), still);       // standing, a knee points where its toes do, not out as in the clip
    solveLimb(L, k + 'leg', o.T, pole, { w, hq: w > 0.99 ? q : null, roll: 0.0 });
    if (still > 0.001 && F.step <= 0) setSole(L, k, f.clone().applyAxisAngle(UP, F.yOff + (k === 'r' ? -0.32 : 0.1)), UP, still * w, 1.2);
  }
}
/* the head goes where he is looking, the chest a little of the way; `to` = world yaw, pitch up. Returns nothing, keeps its own time */
export function gaitLook(off, dt, yaw, to, pitch, rot, w = 1) {
  const G = off.gait, e = clamp(wrap(to - yaw), -1.15, 1.15), k = 1 - Math.exp(-5.5 * dt); G.head += (e - G.head) * k; G.headP += (clamp(pitch, -0.6, 0.5) - G.headP) * k;
  const s = V3(Math.cos(yaw + G.head), 0, -Math.sin(yaw + G.head)).negate(), r = off.rig;
  rot(r.chest, UP, 0.22 * G.head * w); rot(r.neck, UP, 0.34 * G.head * w); rot(r.head, UP, 0.44 * G.head * w); rot(r.neck, s, 0.4 * G.headP * w); rot(r.head, s, 0.6 * G.headP * w);
}
void twistOf;
