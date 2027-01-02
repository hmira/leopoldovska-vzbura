// Leopoldovská vzbura — fingers that rest a little curled (the clips hold them flat and stiff, a doll's hands) or close into fists.
import * as THREE from 'three';

// how far each joint bends when a relaxed hand curls (rad)
const FIST = { Index: [1.2, 1.5, 0.9], Middle: [1.3, 1.6, 0.9], Ring: [1.35, 1.6, 0.9], Pinky: [1.4, 1.5, 0.9], Thumb: [0.55, 0.4, 0.5] };
// a closed fist, from the hand held flat (not on top of the clip's own bend: that made claws): per joint, and the thumb laid over the fingers
export const CLENCH = { Index: [1.2, 1.45, 0.5], Middle: [1.2, 1.45, 0.5], Ring: [1.2, 1.45, 0.5], Pinky: [1.2, 1.4, 0.5], Thumb: [-0.38, 0.4, 0.5], thumbIn: 1.7 };
// (the clips already bend the fingers by some 45° in all: more on top of it made claws of them)
const RELAX = { Index: 0, Middle: 0.03, Ring: 0.06, Pinky: 0.08, Thumb: 0.12 }, THUMB_IN = 0.5;      // THUMB_IN: a resting thumb lies along the index finger, not across the palm (rad)
const _fq = new THREE.Quaternion(), _fc = new THREE.Quaternion(), _fa = new THREE.Vector3(), _fb = new THREE.Vector3();
/** Per finger bone, the local axis that curls it toward the palm, from the hand itself (bind pose): fingers bend about
 *  the knuckle line (index root → little finger root), toward the palm side (where the thumb sits); the thumb folds
 *  across the palm about the axis square to it and to the palm normal. */
export function calibrateFingers(model, seed) {
  model.updateMatrixWorld(true);
  const out = [], r = rndOf(seed), P = (n) => model.getObjectByName(n)?.getWorldPosition(new THREE.Vector3());
  const wq = new THREE.Quaternion(), tip0 = new THREE.Vector3(), tip1 = new THREE.Vector3();
  for (const side of ['Left', 'Right']) {
    const h = P(`mixamorig${side}Hand`), i1 = P(`mixamorig${side}HandIndex1`), p1 = P(`mixamorig${side}HandPinky1`), m1 = P(`mixamorig${side}HandMiddle1`), t2 = P(`mixamorig${side}HandThumb2`);
    if (!h || !i1 || !p1 || !m1 || !t2) continue;
    const knuck = p1.clone().sub(i1).normalize(), along = m1.clone().sub(h).normalize();
    const palm = new THREE.Vector3().crossVectors(along, knuck).normalize();
    if (t2.clone().sub(h).dot(palm) < 0) palm.negate();
    for (const f of Object.keys(FIST)) {
      const bones = [1, 2, 3].map((i) => model.getObjectByName(`mixamorig${side}Hand${f}${i}`)).filter(Boolean);
      if (bones.length < 2) continue;
      const tip = bones[bones.length - 1];
      let sign = 1;
      const axes = bones.map((bn, bi) => {
        const next = bones[bi + 1] ?? null;
        const dir = next ? next.getWorldPosition(new THREE.Vector3()).sub(bn.getWorldPosition(new THREE.Vector3())).normalize() : null;
        const w = f === 'Thumb' && dir ? new THREE.Vector3().crossVectors(dir, palm).normalize() : f === 'Thumb' ? null : knuck.clone();
        if (!w) return axesPrev(bn, bones[bi - 1], sign);
        const ax = w.applyQuaternion(bn.getWorldQuaternion(wq).invert()).normalize();
        if (next) {        // sign: the tip must go toward the palm (the last joint keeps the one before's)
          const q0 = bn.quaternion.clone();
          tip.getWorldPosition(tip0); bn.quaternion.multiply(_fq.setFromAxisAngle(ax, 0.3)); bn.updateMatrixWorld(true);
          tip.getWorldPosition(tip1); bn.quaternion.copy(q0); bn.updateMatrixWorld(true);
          sign = tip1.sub(tip0).dot(palm) < 0 ? -1 : 1;
        }
        bn.userData.curlW = w.clone().multiplyScalar(sign);
        return ax.multiplyScalar(sign);
      });
      // (a fist: each finger folds in its own plane, square to the palm; about the knuckle line the splayed index came out beside the hand)
      const dirF = bones[1].getWorldPosition(new THREE.Vector3()).sub(bones[0].getWorldPosition(new THREE.Vector3())), own = new THREE.Vector3().crossVectors(dirF, palm).normalize(); if (own.dot(bones[0].userData.curlW) < 0) own.negate();
      const fold = f === 'Thumb' ? axes : bones.map((bn) => own.clone().applyQuaternion(bn.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize());
      let ad = null; if (f === 'Thumb' && bones[1]) { const d = bones[1].getWorldPosition(new THREE.Vector3()).sub(bones[0].getWorldPosition(new THREE.Vector3())); ad = palm.clone().multiplyScalar(new THREE.Vector3().crossVectors(palm, d).dot(along) < 0 ? -1 : 1).applyQuaternion(bones[0].getWorldQuaternion(wq).invert()).normalize(); }
      out.push({ f, right: side === 'Right', bones, axes, fold, ad, flat: bones.map((b) => b.quaternion.clone()), k: 0.8 + r() * 0.4 });
    }
  }
  return out;
}
// the thumb's last joint: the world hinge of the joint before it, in its own frame
function axesPrev(bn, prev, sign) {
  const w = (prev?.userData.curlW ?? new THREE.Vector3(1, 0, 0)).clone();
  return w.applyQuaternion(bn.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
}
function rndOf(s) { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }
/** fistR: the right hand's own fist (one hand round a club, the other as it is). */
export function curlFingers(chains, relaxK, fistL, fistR = fistL) {
  if (!chains?.length) return;
  for (const ch of chains) {
    const t = RELAX[ch.f] * ch.k * relaxK, A = FIST[ch.f], C = CLENCH[ch.f], fk = (ch.right ? fistR : fistL) * relaxK;
    // The mixer writes a bone only when its clip's value changed; where the clip holds the fingers still it would leave our own curl
    // of the last frame there, and curl upon curl wound the thumbs right round. So: still our own → back to the clip's pose first.
    ch.was ??= ch.bones.map(() => [new THREE.Quaternion(), new THREE.Quaternion(0, 0, 0, 0)]);
    ch.bones.forEach((bn, i) => { const [clip, ours] = ch.was[i]; if (bn.quaternion.equals(ours)) bn.quaternion.copy(clip); else clip.copy(bn.quaternion);
      if (ch.ad && !i) bn.quaternion.multiply(_fq.setFromAxisAngle(ch.ad, THUMB_IN * ch.k * relaxK));
      bn.quaternion.multiply(_fq.setFromAxisAngle(ch.axes[i], A[i] * t));
      if (fk > 0.001) { _fc.copy(ch.flat[i]); if (ch.ad && !i) _fc.multiply(_fq.setFromAxisAngle(ch.ad, CLENCH.thumbIn)); bn.quaternion.slerp(_fc.multiply(_fq.setFromAxisAngle(ch.fold[i], C[i])), fk); }
      ours.copy(bn.quaternion); });
  }
}

