// Procedural locomotion for any Mixamo-named rig, built by inverse kinematics instead of recorded.
//   makeGait(root, 'walk' | 'run', opts)  → a looping cycle (30 fps) whose stance foot is a fixed point on the ground by
//                                           construction: a body moved at clip.userData.speed while it plays at time scale 1
//                                           never skates (at another speed play it at speed / userData.speed — or better, use
//                                           makeLadder / ladderAt, which keeps every speed on a gait made for it)
//   makeLadder(root, walkOpts, runOpts)   → four gaits from a walk to a run
//   makeJump(root, opts)                  → crouch, spring, tuck, reach, absorb (one-shot)
// Posture is a parameter, not an accident of some source motion: upright, chest up, the stride firm.
// `root` is the rig as loaded (T-pose or A-pose rest, any bone orientation); the bones are put back as they were.
// Everything is solved in the rig's own frame: up = +Y, forward = the way the feet point, right = forward × up.
import * as THREE from 'three';

const P = 'mixamorig';
const LEG = ['UpLeg', 'Leg', 'Foot', 'ToeBase'];
const SPINE = ['Spine', 'Spine1', 'Spine2'];
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const rad = Math.PI / 180;

// The looks. `lean` forward lean of the chest, `drop` how far the hips sit below a straight-legged stance, `bob` the
// hips' up-down per step, `duty` the part of the cycle a foot is on the ground, `lift` how high the swing foot goes,
// `arm` swing of the arms (rad), `elbow` their bend (rad), `sway` side-to-side of the hips, `twist` shoulders against
// hips, `width` the feet's distance from the middle (1 = as standing), `hs`/`to` heel-strike / toe-off foot angle (deg).
export const STYLES = {
  walk: { speed: 1.5, cadence: 118, duty: 0.6, lean: 3, drop: 0.04, bob: 0.008, lift: 0.095, arm: 0.36, elbow: 0.42, maxDip: 0.03, abd: 0.10, sway: 0.016, twist: 0.10, pelvisYaw: 0.07, roll: 0.035, width: 0.95, hs: 14, to: 24, shift: 0.02, chin: 0.0 },
  run: { speed: 4.4, cadence: 172, duty: 0.33, lean: 11, drop: 0.06, bob: -0.05, maxDip: 0.09, lift: 0.34, arm: 0.5, elbow: 1.3, abd: 0.12, sway: 0.008, twist: 0.20, pelvisYaw: 0.10, roll: 0.03, width: 0.7, hs: 6, to: 30, shift: 0.10, chin: 0.0 },
};

/* ───────────────────────── the rig kit: pose a body from a few numbers ───────────────────────── */
function rigKit(root) {
  const bone = (n) => root.getObjectByName(P + n);
  const names = ['Hips', ...['Left', 'Right'].flatMap((s) => [...LEG.map((n) => s + n), s + 'Shoulder', s + 'Arm', s + 'ForeArm', s + 'Hand']), ...SPINE, 'Neck', 'Head'];
  const B = Object.fromEntries(names.map((n) => [n, bone(n)]));
  if (names.some((n) => !B[n])) return null;
  const saved = [];
  root.traverse((o) => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  root.updateMatrixWorld(true);
  const restW = {}, restP = {};
  for (const n of names) { restW[n] = B[n].getWorldQuaternion(new THREE.Quaternion()); restP[n] = B[n].getWorldPosition(new THREE.Vector3()); }

  const UP = new THREE.Vector3(0, 1, 0);
  const F = restP.LeftToeBase.clone().sub(restP.LeftFoot).setY(0).normalize();           // where the feet point
  const R = new THREE.Vector3().crossVectors(F, UP).normalize();
  const sideSign = Math.sign(restP.RightUpLeg.clone().sub(restP.LeftUpLeg).dot(R)) || 1;   // +1 when the right leg is on +R
  const ax = (a, ang) => new THREE.Quaternion().setFromAxisAngle(a, ang);
  const lean = (a) => ax(R, -a);                  // forward (positive) lean of chest / head
  const toesUp = (a) => ax(R, a);

  const toeY = Math.min(restP.LeftToeBase.y, restP.RightToeBase.y);
  const ankleH = restP.LeftFoot.y;
  const ell = restP.LeftToeBase.clone().sub(restP.LeftFoot).dot(F);       // ankle → toes along the foot
  const hl = 0.075;                                                         // ankle → heel
  const haToe = ankleH - toeY;                                              // ankle above the ground (toe contact)
  const L1 = restP.LeftLeg.distanceTo(restP.LeftUpLeg), L2 = restP.LeftFoot.distanceTo(restP.LeftLeg);
  const reach = (L1 + L2) * 0.996;
  const hipsRestY = restP.Hips.y;
  // the T-pose's chest sits a little BEHIND the hips: standing 'straight' means leaning forward by that much
  const rv = restP.Spine2.clone().sub(restP.Hips);
  const comp = -Math.atan2(rv.dot(F), rv.dot(UP));

  const setWQ = (b, q) => {
    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(_q).invert();
    b.quaternion.copy(_q.multiply(q));
    b.updateMatrixWorld(true);
  };
  const aim = (n, childN, dir) => {                  // the bone's rest direction to its child turned onto `dir`
    const d0 = restP[childN].clone().sub(restP[n]).normalize();
    setWQ(B[n], new THREE.Quaternion().setFromUnitVectors(d0, dir).multiply(restW[n]));
  };
  const spineFrac = [0.33, 0.7, 1.0];

  // A foot flat on the ground rolls about its heel (toes up, θ > 0) or its toes (heel up, θ < 0) without the contact
  // point moving: where the ankle goes for that roll, as an offset from the flat position { x (forward), y (up) }.
  const roll = (th) => {
    if (th >= 0) { const c = Math.cos(th), s = Math.sin(th); return { x: hl * c - haToe * s - hl, y: hl * s + haToe * c - haToe }; }
    const t = -th, c = Math.cos(t), s = Math.sin(t);
    return { x: -ell * c + haToe * s + ell, y: ell * s + haToe * c - haToe };
  };

  /** Pose the body.
   *  p = { hipY (absolute), sway, yaw, roll, hipLean, chest: { yaw, roll, lean }, head: { lean, yaw }, width, abd,
   *        legs: { Left|Right: { x, y, width?, pitch, toe, plant } }  (ankle: forward offset from the hips, height above standing;
   *                                                                   plant → the hips come down far enough to reach it),
   *        arms: { Left|Right: { sw, el } } (swing about the lateral axis, elbow bend; rad) } */
  const apply = (p) => {
    const hipQ = ax(UP, p.yaw * sideSign).multiply(ax(F, p.roll * sideSign)).multiply(lean(p.hipLean));
    const place = (y) => {
      const q = hipQ.clone().multiply(restW.Hips);
      const pos = restP.Hips.clone().addScaledVector(UP, y - hipsRestY).addScaledVector(R, p.sway);
      B.Hips.parent.updateWorldMatrix(true, false);
      _m.copy(B.Hips.parent.matrixWorld).invert();
      B.Hips.position.copy(pos).applyMatrix4(_m);
      setWQ(B.Hips, q);
    };
    const ankleTarget = (s, lg) => {
      const lat = restP[s + 'Foot'].clone().sub(restP.Hips).dot(R) * (lg.width ?? p.width);
      const t = new THREE.Vector3().copy(restP.Hips).addScaledVector(F, lg.x).addScaledVector(R, lat);
      t.y = ankleH + lg.y;
      return t;
    };
    const need = (y) => {                 // how far the planted legs fall short of reaching
      place(y);
      let worst = 0;
      for (const s of ['Left', 'Right']) {
        const lg = p.legs[s]; if (!lg.plant) continue;
        worst = Math.max(worst, ankleTarget(s, lg).sub(B[s + 'UpLeg'].getWorldPosition(new THREE.Vector3())).length() - reach);
      }
      return worst;
    };
    let hy = p.hipY;
    for (let i = 0; i < 4; i++) { const d = need(hy); if (d > 1e-4) hy -= d * 1.1; else break; }
    // a walking man's hips dip a few cm at most (the foot rolls, the pelvis turns): never the whole compass-gait drop
    if (p.maxDip != null) hy = Math.max(hy, p.hipY - p.maxDip);
    place(hy);

    // chest: twist against the pelvis, forward lean, a little roll; the spine bones share it
    const chestQ = ax(UP, p.chest.yaw * sideSign).multiply(ax(F, p.chest.roll * sideSign)).multiply(lean(p.chest.lean + comp));
    SPINE.forEach((n, i) => setWQ(B[n], new THREE.Quaternion().slerp(chestQ, spineFrac[i]).multiply(restW[n])));
    const headQ = ax(UP, p.head.yaw * sideSign).multiply(lean(p.head.lean));
    setWQ(B.Neck, headQ.clone().multiply(restW.Neck));
    setWQ(B.Head, headQ.clone().multiply(restW.Head));

    // legs: two-bone IK, knee forward
    for (const s of ['Left', 'Right']) {
      const lg = p.legs[s];
      const p0 = B[s + 'UpLeg'].getWorldPosition(new THREE.Vector3());
      const d = ankleTarget(s, lg).sub(p0), dist = clamp(d.length(), Math.abs(L1 - L2) + 1e-3, reach);
      const u = d.clone().normalize();
      const aa = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), hh = Math.sqrt(Math.max(L1 * L1 - aa * aa, 0));
      const pole = F.clone().addScaledVector(u, -F.dot(u)).normalize();
      const knee = p0.clone().addScaledVector(u, aa).addScaledVector(pole, hh);
      const ank = p0.clone().addScaledVector(u, dist);
      aim(s + 'UpLeg', s + 'Leg', knee.clone().sub(p0).normalize());
      aim(s + 'Leg', s + 'Foot', ank.clone().sub(knee).normalize());
      setWQ(B[s + 'Foot'], toesUp(lg.pitch).multiply(restW[s + 'Foot']));
      setWQ(B[s + 'ToeBase'], toesUp(lg.pitch + (lg.toe || 0)).multiply(restW[s + 'ToeBase']));
    }

    // arms: hang, swing about the lateral axis, bend at the elbow
    for (const s of ['Left', 'Right']) {
      const out = R.clone().multiplyScalar(s === 'Left' ? -sideSign : sideSign);        // away from the body
      const { sw, el } = p.arms[s];
      const dir = (ang) => {
        const d = UP.clone().multiplyScalar(-1).applyAxisAngle(R, ang);
        return d.applyAxisAngle(new THREE.Vector3().crossVectors(d, out).normalize(), p.abd).normalize();
      };
      aim(s + 'Arm', s + 'ForeArm', dir(sw));
      aim(s + 'ForeArm', s + 'Hand', dir(sw + el));
      setWQ(B[s + 'Hand'], restW[s + 'Hand'].clone().premultiply(new THREE.Quaternion().setFromUnitVectors(restP[s + 'Hand'].clone().sub(restP[s + 'ForeArm']).normalize(), dir(sw + el))));
    }
    root.updateMatrixWorld(true);
  };

  const bake = (name, T, fps, frameAt, userData) => {
    const n = Math.max(12, Math.round(T * fps)), times = [], vals = {}, hipsPos = [];
    for (const k of Object.keys(B)) vals[k] = [];
    for (let i = 0; i <= n; i++) {
      apply(frameAt(i, n));
      times.push((i / n) * T);
      for (const k of Object.keys(B)) vals[k].push(...B[k].quaternion.toArray());
      hipsPos.push(...B.Hips.position.toArray());
    }
    const tracks = Object.keys(B).map((k) => new THREE.QuaternionKeyframeTrack(`${B[k].name}.quaternion`, times, vals[k]));
    tracks.push(new THREE.VectorKeyframeTrack(`${B.Hips.name}.position`, times, hipsPos));
    const clip = new THREE.AnimationClip(name, T, tracks);
    clip.userData = userData;
    for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
    root.updateMatrixWorld(true);
    return clip;
  };
  return { B, apply, bake, roll, hipsRestY, ankleH, reach, restP, F, R, UP, sideSign, ell, hl, haToe };
}

/* ───────────────────────── walk / run cycle ───────────────────────── */
export function makeGait(root, kind, opts = {}) {
  const S = { ...STYLES[kind], ...opts };
  const shape = opts.shape || kind;
  const k = rigKit(root);
  if (!k) return null;
  const T = 120 / S.cadence;                                  // a cycle = two steps
  const v = S.speed, beta = S.duty;
  const SL = v * beta * T;                                    // how far the planted foot slides back under the body
  const stride = v * T;
  const xTD = SL / 2 + S.shift, xTO = -SL / 2 + S.shift;      // ankle's forward offset from the hips at touch-down / toe-off
  const swingT = (1 - beta) * T;
  const mid = beta / 2;

  // ankle path relative to the hips for one leg at cycle fraction u (0 = touch-down)
  const foot = (u) => {
    if (u < beta) {
      const s = u / beta;
      let x = lerp(xTD, xTO, s), y = 0, pitch = 0;
      // heel strike: the foot comes down on the heel and rolls flat; before toe-off the heel lifts about the toes
      const hs = S.hs * rad * (1 - smooth(s / 0.2)), to = S.to * rad * smooth((s - 0.6) / 0.4);
      if (hs > 1e-4) { const r = k.roll(hs); x += r.x; y += r.y; pitch = hs; }
      if (to > 1e-4) { const r = k.roll(-to); x += r.x; y += r.y; pitch = -to; }
      return { x, y, pitch, toe: to * 0.9, plant: true };
    }
    const w = (u - beta) / (1 - beta);
    // Hermite in x with the body's own speed at both ends (the foot leaves and lands moving back at v relative to the hips)
    const m = -v * swingT;
    const h00 = 2 * w ** 3 - 3 * w * w + 1, h10 = w ** 3 - 2 * w * w + w, h01 = -2 * w ** 3 + 3 * w * w, h11 = w ** 3 - w * w;
    const x = h00 * xTO + h10 * m + h01 * xTD + h11 * m;
    // lift: the heel recovers early in a run (knee up and back first), a flat arc in a walk
    const peak = shape === 'run' ? 0.38 : 0.5;
    const t = w < peak ? 0.5 * w / peak : 0.5 + 0.5 * (w - peak) / (1 - peak);
    const y = S.lift * Math.pow(Math.sin(Math.PI * t), shape === 'run' ? 1.1 : 1.4);
    const pTO = -S.to * rad, pHS = S.hs * rad, mid2 = shape === 'run' ? -0.5 : 0.0;
    const pitch = w < 0.5 ? lerp(pTO, mid2, smooth(w / 0.5)) : lerp(mid2, pHS, smooth((w - 0.5) / 0.5));
    return { x, y, pitch, toe: Math.max(0, S.to * rad * 0.9 * (1 - smooth(w / 0.3))), plant: false };
  };

  const frameAt = (i, n) => {
    const phase = (i % n) / n, a = phase * 2 * Math.PI;
    const legs = { Left: foot(phase % 1), Right: foot((phase + 0.5) % 1) };
    const swayX = -k.sideSign * S.sway * Math.cos(a - 2 * Math.PI * mid);                     // over the stance foot
    const yawP = -S.pelvisYaw * Math.cos(a);                                                    // the hip of the leg that is forward comes round
    const rollP = S.roll * Math.cos(a - 2 * Math.PI * mid);                                     // the swing-side hip drops
    const bob = S.bob * Math.cos(2 * Math.PI * 2 * (phase - mid));
    const sw = (s) => -(legs[s].x - S.shift) / Math.max(SL / 2, 0.2) * S.arm;                   // arms against the same-side leg
    const el = (s) => S.elbow + (shape === 'run' ? 0.15 : 0.35) * Math.max(0, sw(s));
    return {
      maxDip: S.maxDip, hipY: k.hipsRestY - S.drop + bob, sway: swayX, yaw: yawP, roll: rollP, hipLean: S.lean * rad * 0.35,
      chest: { yaw: -yawP * (1 + S.twist / Math.max(S.pelvisYaw, 1e-3) * 0.8), roll: -rollP * 0.6, lean: S.lean * rad },
      head: { lean: S.chin * rad, yaw: yawP * 0.2 }, width: S.width, abd: S.abd,
      legs, arms: { Left: { sw: sw('Left'), el: el('Left') }, Right: { sw: sw('Right'), el: el('Right') } },
    };
  };
  return k.bake(opts.name || kind[0].toUpperCase() + kind.slice(1), T, 30, frameAt, { speed: v, stride, steps: 2, cadence: S.cadence, duty: beta });
}

const NUM = ['maxDip', 'cadence', 'duty', 'lean', 'drop', 'bob', 'lift', 'arm', 'elbow', 'abd', 'sway', 'twist', 'pelvisYaw', 'roll', 'width', 'hs', 'to', 'shift', 'chin'];

/** A ladder of gaits from a walk to a run, each foot-planted at its own speed (the style eases from `walk` to `run`
 *  options in between), so any speed is a cross-fade of two neighbours that nearly agree about where the feet are.
 *  Returns { clips, speeds, strides } — clip i is named G<i>. */
export function makeLadder(root, walk = {}, run = {}, rungs = 4) {
  const W = { ...STYLES.walk, ...walk }, R = { ...STYLES.run, ...run };
  const clips = [], speeds = [], strides = [];
  const add = (st) => {
    const clip = makeGait(root, st.shape, st);
    if (!clip) return false;
    clips.push(clip); speeds.push(st.speed); strides.push(clip.userData.stride); return true;
  };
  // slower than his walk a man takes shorter steps, not the same long ones slowly (step ∝ √speed)
  for (const f of [0.45, 0.72]) {
    const st = { ...W, speed: W.speed * f, shape: 'walk', name: 'G' + clips.length };
    st.cadence = W.cadence * Math.sqrt(f); st.lift = W.lift * (0.6 + 0.4 * f); st.arm = W.arm * (0.5 + 0.5 * f); st.sway = W.sway * (0.6 + 0.4 * f);
    if (!add(st)) return null;
  }
  for (let i = 0; i < rungs; i++) {
    const u = i / (rungs - 1), st = { speed: lerp(W.speed, R.speed, u), shape: u > 0.5 ? 'run' : 'walk', name: 'G' + clips.length };
    for (const key of NUM) st[key] = lerp(W[key], R[key], u);
    if (!add(st)) return null;
  }
  return { clips, speeds, strides, walkSpeed: W.speed, runSpeed: R.speed };
}

/** Which two rungs a speed falls between: { a, b, t (0 = all a), stride } — the stride is the one the blended legs take. */
export function ladderAt(ld, s) {
  const sp = ld.speeds, n = sp.length;
  if (s <= sp[0]) return { a: 0, b: 0, t: 0, stride: ld.strides[0] };
  if (s >= sp[n - 1]) return { a: n - 1, b: n - 1, t: 0, stride: ld.strides[n - 1] };
  let i = 0; while (s > sp[i + 1]) i++;
  const t = (s - sp[i]) / (sp[i + 1] - sp[i]);
  return { a: i, b: i + 1, t, stride: lerp(ld.strides[i], ld.strides[i + 1], t) };
}

/* ───────────────────────── jump ─────────────────────────
 * One clip in three parts, which the game plays at its own pace (the times are in clip.userData):
 *   0 … takeoff     wind-up: stand → crouch, arms back → spring (heels up, arms up and forward)
 *   takeoff … land  airborne: the tuck at the top of the arc, the legs reaching down ahead for the landing
 *   land … end      absorb: the knees give, the chest drops forward, then he straightens up
 * The hips stay at standing height in the air (the root carries them); only the dips are in the track. */
export function makeJump(root, opts = {}) {
  const k = rigKit(root);
  if (!k) return null;
  const J = { crouch: 0.30, ...opts };
  const tAnt = 0.22, tTake = 0.34, tTuck = 0.58, tLand = 0.82, tAbs = 0.97, tEnd = 1.4;
  // keyframes: hip drop, hip lean, chest lean, arm swing, elbow, feet { x, y, pitch, toe, w }
  const K = [
    { t: 0.0, drop: 0.035, hl: 0.05, cl: 0.08, sw: 0.0, el: 0.25, f: { x: 0.0, y: 0, pitch: 0, toe: 0, w: 1.0 } },
    { t: tAnt, drop: J.crouch, hl: 0.35, cl: 0.38, sw: -0.9, el: 0.35, f: { x: 0.02, y: 0, pitch: 0, toe: 0, w: 1.1 } },
    { t: tTake, drop: 0.0, hl: 0.05, cl: 0.12, sw: 1.7, el: 0.5, f: { x: -0.06, y: 0.0, pitch: -0.62, toe: 0.5, w: 1.0 } },
    { t: tTuck, drop: 0.05, hl: 0.18, cl: 0.22, sw: 1.0, el: 0.9, f: { x: 0.18, y: 0.30, pitch: -0.15, toe: 0.2, w: 1.0 } },
    { t: tLand, drop: 0.02, hl: 0.12, cl: 0.18, sw: 0.45, el: 0.5, f: { x: 0.16, y: 0.02, pitch: 0.25, toe: 0, w: 1.05 } },
    { t: tAbs, drop: J.crouch * 0.85, hl: 0.4, cl: 0.45, sw: 0.5, el: 0.5, f: { x: 0.05, y: 0, pitch: 0.05, toe: 0, w: 1.12 } },
    { t: tEnd, drop: 0.035, hl: 0.05, cl: 0.08, sw: 0.0, el: 0.25, f: { x: 0.0, y: 0, pitch: 0, toe: 0, w: 1.0 } },
  ];
  const at = (t) => {
    let i = 0; while (i < K.length - 2 && t > K[i + 1].t) i++;
    const a = K[i], b = K[i + 1], u = smooth((t - a.t) / (b.t - a.t));
    return { L: (key) => lerp(a[key], b[key], u), F: (key) => lerp(a.f[key], b.f[key], u) };
  };
  const frameAt = (i, n) => {
    const t = (i / n) * tEnd, e = at(t);
    const planted = t <= tTake - 0.001 || t >= tAbs - 0.001 || (t > tLand && t < tAbs);
    const foot = () => {
      const f = { x: e.F('x'), y: e.F('y'), pitch: e.F('pitch'), toe: e.F('toe'), plant: planted, width: e.F('w') };
      // at the spring the heels rise about the toes; at touch-down the feet come down on the heels
      if (t > tAnt && t <= tTake) { const r = k.roll(f.pitch); f.x += r.x; f.y += r.y; }
      if (t > tLand && t < tAbs) { const r = k.roll(Math.max(0, f.pitch)); f.x += r.x; f.y += r.y; }
      return f;
    };
    const tuck = smooth((t - tTake) / (tTuck - tTake)) * (1 - smooth((t - tTuck) / (tLand - tTuck)));
    const lf = foot(), rf = foot();
    // one knee a little higher than the other in the air: a hero's leap, not a two-footed hop
    if (t > tTake && t < tLand) { lf.y += 0.04 * tuck; rf.y -= 0.03 * tuck; rf.x -= 0.05 * tuck; }
    return {
      hipY: k.hipsRestY - e.L('drop'), sway: 0, yaw: 0, roll: 0, hipLean: e.L('hl'),
      chest: { yaw: 0, roll: 0, lean: e.L('cl') }, head: { lean: -0.15 * e.L('cl'), yaw: 0 }, width: 1, abd: 0.12,
      legs: { Left: lf, Right: rf }, arms: { Left: { sw: e.L('sw'), el: e.L('el') }, Right: { sw: e.L('sw') * 0.92, el: e.L('el') } },
    };
  };
  return k.bake('Jump', tEnd, 30, frameAt, { start: 0, takeoff: tTake, land: tLand, absorb: tAbs, duration: tEnd });
}

/** The cycle fraction at which the LEFT foot is furthest ahead of the hips (its touch-down) in a recorded in-place clip,
 *  so it can share a phase with the generated gaits (left touch-down = 0). `root` must be at rest (nothing played yet). */
export function tdPhase(root, clip) {
  const get = (n) => root.getObjectByName(P + n);
  const hips = get('Hips'), lf = get('LeftFoot'), lt = get('LeftToeBase');
  if (!hips || !lf || !lt) return 0;
  const saved = [];
  root.traverse((o) => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  root.updateMatrixWorld(true);
  const F = lt.getWorldPosition(new THREE.Vector3()).sub(lf.getWorldPosition(new THREE.Vector3())).setY(0).normalize();
  const mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip).play();
  const n = 60; let best = -1e9, at = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    mixer.setTime(clip.duration * i / n); root.updateMatrixWorld(true);
    const z = lf.getWorldPosition(a).sub(hips.getWorldPosition(b)).dot(F);
    if (z > best) { best = z; at = i / n; }
  }
  act.stop(); mixer.uncacheRoot(root);
  for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  root.updateMatrixWorld(true);
  return at;
}

/** The cycle fraction at which the LEFT sole comes down onto the ground in a recorded in-place clip, whichever way the
 *  clip travels (forward, a strafe, backing: furthest-ahead only means touch-down going forward). The sole's height is the
 *  lower of the ankle's and the toes' above their rest; touch-down = where it drops into the lowest third of its range
 *  (the start of the longest stretch down there, so a scuffing toe mid-swing doesn't count; a sixth caught the toes
 *  pressing down at heel-off instead, half a stride late). `root` must be at rest. */
export function plantPhase(root, clip) {
  const get = (n) => root.getObjectByName(P + n);
  const lf = get('LeftFoot'), lt = get('LeftToeBase');
  if (!lf || !lt) return 0;
  const saved = [];
  root.traverse((o) => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  root.updateMatrixWorld(true);
  const a = new THREE.Vector3(), rF = lf.getWorldPosition(a).y, rT = lt.getWorldPosition(a).y;
  const mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip).play();
  const n = 120, h = [];
  for (let i = 0; i < n; i++) {
    mixer.setTime(clip.duration * i / n); root.updateMatrixWorld(true);
    h.push(Math.min(lf.getWorldPosition(a).y - rF, lt.getWorldPosition(a).y - rT));
  }
  act.stop(); mixer.uncacheRoot(root);
  for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  root.updateMatrixWorld(true);
  const lo = Math.min(...h), hi = Math.max(...h), thr = lo + (hi - lo) / 3;
  let best = 0, bestLen = -1;
  for (let i = 0; i < n; i++) {
    if (!(h[i] <= thr && h[(i + n - 1) % n] > thr)) continue;
    let len = 0; while (len < n && h[(i + len) % n] <= thr) len++;
    if (len > bestLen) { bestLen = len; best = i; }
  }
  return best / n;
}

/** How far (a cycle fraction d) `clip` runs ahead of `ref` in step: `clip` at phase t + d lifts and plants its feet as
 *  `ref` does at t. Both soles' heights over a cycle (each normalised to its own range) are compared at every shift —
 *  the timing of the lifts and plants is what a blend of the two has to share, whichever way each clip travels.
 *  For an 8-way set made to be blended: a strafe aligned this way to the forward clip never crosses the legs. */
export function alignPhase(root, ref, clip) {
  const a = soleCurves(root, ref), b = soleCurves(root, clip), n = a[0].length;
  let best = 0, bestE = Infinity;
  for (let d = 0; d < n; d++) {
    let e = 0;
    for (let i = 0; i < n; i++) for (let f = 0; f < 2; f++) { const x = b[f][(i + d) % n] - a[f][i]; e += x * x; }
    if (e < bestE) { bestE = e; best = d; }
  }
  return best / n;
}
function soleCurves(root, clip, n = 60) {
  const get = (nm) => root.getObjectByName(P + nm);
  const bones = ['Left', 'Right'].map((s) => [get(s + 'Foot'), get(s + 'ToeBase')]);
  const saved = [];
  root.traverse((o) => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3(), rest = bones.map(([f, t]) => [f.getWorldPosition(v).y, t.getWorldPosition(v).y]);
  const mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip).play();
  const out = [[], []];
  for (let i = 0; i < n; i++) {
    mixer.setTime(clip.duration * i / n); root.updateMatrixWorld(true);
    bones.forEach(([f, t], k) => out[k].push(Math.min(f.getWorldPosition(v).y - rest[k][0], t.getWorldPosition(v).y - rest[k][1])));
  }
  act.stop(); mixer.uncacheRoot(root);
  for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  root.updateMatrixWorld(true);
  return out.map((c) => { const lo = Math.min(...c), r = Math.max(...c) - lo || 1; return c.map((x) => (x - lo) / r); });
}

/** The cycle fraction (0 … 0.5) at which the feet pass each other (nearest together along the walking direction) in an
 *  in-place walking clip — the pose a man stands up from and comes to rest in. `root` must be at rest. */
export function passPhase(root, clip) {
  const get = (n) => root.getObjectByName(P + n);
  const lf = get('LeftFoot'), rf = get('RightFoot'), lt = get('LeftToeBase');
  if (!lf || !rf || !lt) return 0;
  const saved = [];
  root.traverse((o) => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  root.updateMatrixWorld(true);
  const F = lt.getWorldPosition(new THREE.Vector3()).sub(lf.getWorldPosition(new THREE.Vector3())).setY(0).normalize();
  const mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip).play();
  const n = 60, a = new THREE.Vector3(), b = new THREE.Vector3(), sep = [];
  for (let i = 0; i < n; i++) {
    mixer.setTime(clip.duration * i / n); root.updateMatrixWorld(true);
    sep.push(Math.abs(lf.getWorldPosition(a).sub(rf.getWorldPosition(b)).dot(F)));
  }
  act.stop(); mixer.uncacheRoot(root);
  for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  root.updateMatrixWorld(true);
  let best = 0; for (let i = 1; i < n; i++) if (sep[i] < sep[best]) best = i;
  return (best / n) % 0.5;
}

/** Pull a shared gait phase toward the nearest of its two rest (feet-passing) phases — `k` per second, 0 … 1 — so a man
 *  who is standing (or about to) has his feet together, ready to step off, and a man who stops comes to rest on them. */
export function restPull(phase, rest, k, dt) {
  const c = [rest % 1, (rest + 0.5) % 1];
  let best = c[0], bd = 1;
  for (const r of c) { let d = ((r - phase + 1.5) % 1) - 0.5; if (Math.abs(d) < Math.abs(bd)) { bd = d; best = r; } }
  return (phase + bd * (1 - Math.exp(-k * dt)) + 1) % 1;
}

/** The cycle fraction (0 … 0.5) at which both feet are highest off the ground in an in-place running clip — the flight pose,
 *  which a man leaping from a run holds in the air. `root` must be at rest. */
export function flightPhase(root, clip) {
  const get = (n) => root.getObjectByName(P + n);
  const lf = get('LeftFoot'), rf = get('RightFoot');
  if (!lf || !rf) return 0;
  const saved = [];
  root.traverse((o) => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  const mixer = new THREE.AnimationMixer(root), act = mixer.clipAction(clip).play();
  const n = 60, a = new THREE.Vector3(), b = new THREE.Vector3(); let best = -1e9, at = 0;
  for (let i = 0; i < n; i++) {
    mixer.setTime(clip.duration * i / n); root.updateMatrixWorld(true);
    const h = Math.min(lf.getWorldPosition(a).y, rf.getWorldPosition(b).y);
    if (h > best) { best = h; at = i; }
  }
  act.stop(); mixer.uncacheRoot(root);
  for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  root.updateMatrixWorld(true);
  return (at / n) % 0.5;
}

const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _rd = new THREE.Vector3(), _rax = new THREE.Vector3(), _rdown = new THREE.Vector3(0, -1, 0);
const _rq = new THREE.Quaternion(), _rq2 = new THREE.Quaternion(), _rq3 = new THREE.Quaternion();
/** Swing each upper arm ([upper, fore] bone pairs) down toward its side until it hangs ~10° off vertical (k = how much of that,
 *  by the Idle weight): the retargeted Mixamo idle holds them ~30° out, like a gunslinger. */
export function relaxUpperArms(arms, k) {
  for (const [up, fore] of arms) {
    up.getWorldPosition(_ra); fore.getWorldPosition(_rb);
    _rd.subVectors(_rb, _ra).normalize();
    const extra = Math.acos(Math.min(1, Math.max(-1, -_rd.y))) - 0.17;
    if (extra <= 0) continue;
    _rax.crossVectors(_rd, _rdown);
    if (_rax.lengthSq() < 1e-8) continue;
    _rax.normalize();
    up.getWorldQuaternion(_rq); _rq2.setFromAxisAngle(_rax, extra * 0.85 * k).multiply(_rq);
    up.parent.getWorldQuaternion(_rq3).invert();
    up.quaternion.copy(_rq3.multiply(_rq2));
    up.updateMatrixWorld(true);
  }
}

const _ia = new THREE.Vector3(), _ib = new THREE.Vector3(), _ic = new THREE.Vector3(), _id = new THREE.Vector3(), _ie = new THREE.Vector3(), _ip = new THREE.Vector3(), _it = new THREE.Vector3();
const _iq = new THREE.Quaternion(), _iq2 = new THREE.Quaternion(), _iq3 = new THREE.Quaternion(), _iqI = new THREE.Quaternion();
function swingToward(bone, cur, want, k) {          // rotate a bone in world space so that `cur` turns (k of the way) into `want`
  _iq2.setFromUnitVectors(cur.normalize(), want.normalize());
  if (k < 1) _iq2.copy(_iqI.identity().slerp(_iq2, k));
  bone.getWorldQuaternion(_iq); _iq.premultiply(_iq2);
  bone.parent.getWorldQuaternion(_iq3).invert();
  bone.quaternion.copy(_iq3.multiply(_iq));
  bone.updateMatrixWorld(true);
}
/** Two-bone IK on top of the animated pose: puts the hand at `target` with the elbow bending toward `pole`, blended by k. */
export function twoBoneIK(up, fore, hand, target, pole, k) {
  up.getWorldPosition(_ia); fore.getWorldPosition(_ib); hand.getWorldPosition(_ic);
  const a = _ia.distanceTo(_ib), b = _ib.distanceTo(_ic);
  _id.subVectors(target, _ia); const d = Math.min(Math.max(_id.length(), Math.abs(a - b) + 1e-3), a + b - 1e-3); _id.normalize();
  const cosA = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))), sinA = Math.sqrt(1 - cosA * cosA);
  _ip.subVectors(pole, _ia); _ip.addScaledVector(_id, -_ip.dot(_id)).normalize();
  _ie.copy(_ia).addScaledVector(_id, cosA * a).addScaledVector(_ip, sinA * a);              // where the elbow should be
  swingToward(up, _it.subVectors(_ib, _ia), _ic.subVectors(_ie, _ia), k);
  fore.getWorldPosition(_ib); hand.getWorldPosition(_ic);
  _ie.copy(_ia).addScaledVector(_id, d);                                                    // the reachable target
  swingToward(fore, _it.subVectors(_ic, _ib), _ip.subVectors(_ie, _ib), k);
}
