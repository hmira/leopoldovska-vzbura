// Leopoldovská vzbura — nothing in a man's pose may snap. Two causes, both cured here, for every man of the crowd's rig:
// 1. Mixing two clips turns every bone the shorter way between them; when a forearm lies half a turn apart in the two (hand at the mouth → hand
//    swinging) the shorter way changes sides in the middle of the fade, and the arm was on the other side of his body in a single frame (up to
//    156°). Whatever jump comes out of the mixer is taken up here and let go over a few tenths of a second.
// 2. The mixer doesn't write a bone whose clip stands still. The turns we add on top (a look, a sway, the planted feet) then added up frame by
//    frame: a man standing calm spun his head right round, or his hips. Every bone goes back to the mixer's own value before the next frame.
import * as THREE from 'three';

const T = 0.4, FREE = 2.2 / 180 * Math.PI, TOP = 13 / 180 * Math.PI, ONE = new THREE.Quaternion(), q = new THREE.Quaternion(), ss = (t) => t * t * t * (t * (6 * t - 15) + 10);

/** get(name): his bone. undo() before the mixer, after(dt, fast) right behind it; fast: a throw or a blow, only real jumps are caught; 'blow': a punch, that starts at full speed. */
export function noSnap(get) {
  const arms = ['Left', 'Right'].flatMap((s) => ['Shoulder', 'Arm', 'ForeArm', 'Hand'].map((n) => get(s + n))).filter(Boolean), rest = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap((s) => ['UpLeg', 'Leg', 'Foot', 'ToeBase'].map((n) => s + n))].map(get).filter(Boolean);
  const L = [...arms, ...rest].map((b, i) => ({ b, arm: i < arms.length, raw: new THREE.Quaternion(), out: new THREE.Quaternion(), off: new THREE.Quaternion(), t: 1, sp: 0 }));
  let first = true;
  return {
    undo() { if (!first) for (const o of L) o.b.quaternion.copy(o.raw); },
    after(dt, fast = false) {
      const cut = first || dt > 0.12; first = false;
      for (const o of L) {
        const c = o.b.quaternion; if (!o.arm) { o.raw.copy(c); continue; }
        if (dt > 0) {      // a jump: far quicker than he moved a moment ago, or than an arm goes at all
          const step = o.raw.angleTo(c) / (dt * 60);
          if (cut) o.t = 1; else if (step > Math.min((fast === 'blow' ? 0.3 : FREE) + 1.45 * o.sp, fast === 'blow' ? 0.62 : fast ? 9 : TOP)) { o.off.copy(o.out).multiply(q.copy(c).invert()); o.t = 0; } else o.sp = step;
        }
        o.raw.copy(c);
        if (o.t < 1) { o.t = Math.min(1, o.t + dt / T); c.premultiply(q.slerpQuaternions(ONE, o.off, 1 - ss(o.t))); }
        o.out.copy(c);
      }
    },
  };
}

/** The same for a pose that is computed anew every frame (Kanál K-7): → (dt, cut) to be called once the bones are set. What jumps is let go over T seconds.
    top: how far a joint may turn in 1/60 s before it counts as a jump whatever it did before (rad); cut: a new man or place, nothing to ease from. */
export function easeJumps(bones, { T: len = 0.3, top = TOP, free = 5 / 180 * Math.PI } = {}) {
  const L = bones.filter(Boolean).map((b) => ({ b, raw: new THREE.Quaternion(), out: new THREE.Quaternion(), off: new THREE.Quaternion(), t: 1, sp: 0 })); let first = true;
  return (dt, cut = false) => {
    if (dt <= 0) return; cut ||= first || dt > 0.12; first = false; let any = false;
    for (const o of L) {
      const c = o.b.quaternion, step = o.raw.angleTo(c) / (dt * 60);
      if (cut) { o.t = 1; o.sp = 0; } else if (step > Math.min(free + 1.6 * o.sp, top)) { o.off.copy(o.out).multiply(q.copy(c).invert()); o.t = 0; o.sp = Math.min(step, o.sp + free / 2); } else o.sp = step;
      o.raw.copy(c);
      if (o.t < 1) { o.t = Math.min(1, o.t + dt / len); c.premultiply(q.slerpQuaternions(ONE, o.off, 1 - ss(o.t))); any = true; }
      o.out.copy(c);
    }
    if (any) L[0].b.updateMatrixWorld(true); return any;
  };
}

/** An angry man's gestures (blender/people/taunt_clips.py); one of them is played wherever 'Taunt' is asked for. */
export const IDLES = ['Idle', 'IdleTense', 'IdleWary'];      // plain standing: which one a man has (the first is the old one, at attention)
export const TAUNTS = ['Taunt', 'TauntFist', 'TauntArms', 'TauntPoint', 'TauntWave', 'TauntDismiss'];
