// Leopoldovská vzbura: a man who curls up under fire or water covers his head: the palms on the crown, the fingers over to the back of it, the forearms
// before the face. The clip of cowering held both hands open in the air in front of him.
import { THREE } from './core.js';
import { twoBoneIK } from './gait.js';
import { layHand } from './officer.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = new THREE.Quaternion();
/** o: { model, lay: readyArms(model) }, k: 0 as the clip has them … 1 on his head. */
export function coverHead(o, k) {
  const g = (n) => o.model.getObjectByName('mixamorig' + n), H = (o.cover ??= { head: g('Head'), chest: g('Spine2') }); if (!H.head || !H.chest) return;
  H.head.getWorldQuaternion(Q); const up = V(0, 1, 0).applyQuaternion(Q), fw = V(0, 0, 1).applyQuaternion(Q), lf = V(1, 0, 0).applyQuaternion(Q), hp = H.head.getWorldPosition(V()), mid = hp.clone().addScaledVector(up, 0.09);
  H.chest.getWorldQuaternion(Q); const cu = V(0, 1, 0).applyQuaternion(Q), cf = V(0, 0, 1).applyQuaternion(Q);
  for (const a of o.lay) {
    const s = a.side === 'Left' ? 1 : -1, w = hp.clone().addScaledVector(up, 0.155).addScaledVector(lf, s * 0.088).addScaledVector(fw, 0.055), sh = a.up.getWorldPosition(V());
    const pole = sh.addScaledVector(cf, 0.8).addScaledVector(cu, -0.35).addScaledVector(lf, s * 0.3); twoBoneIK(a.up, a.fore, a.hand, w, pole, k);
    const p = a.hand.getWorldPosition(V()), f = fw.clone().multiplyScalar(-0.85).addScaledVector(lf, -s * 0.5).addScaledVector(up, 0.12).normalize(), n = mid.clone().sub(p.addScaledVector(f, 0.08)); layHand(a, f, n, k, 0.6);
  }
}
