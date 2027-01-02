// Leopoldovská vzbura — Strecha Hradu: the marksman's arms in first person.
// The hands are the jointed gloved hands of Kanál K-7 (src/ug_hands.js: a 25-joint hand whose fingers close joint by joint
// until they touch what they hold, the thumb fitted round the other side): the right one round the pistol grip with the
// index finger by the trigger, the left one under the handguard; for the reload the left one goes to the magazine and to
// the charging handle. The arms are solved from the shoulders every frame (two bones: upper arm, forearm, the elbow
// toward a pole), so the forearm always continues from the wrist and runs out of the picture to the shoulder, in the
// camouflage smock's sleeve (the cloth texture of Astra's marksman_hands.glb).
import * as THREE from 'three';
import { lawHand } from './hand_rules.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
export const UPPER = 0.33, FORE = 0.3;                     // a little long: the rifle is held close to the eye for the 62° view
// camera space: the shoulders, and where each elbow goes
const SHOULDER = { Right: V(0.15, -0.2, 0.1), Left: V(-0.19, -0.22, -0.06) };
const POLE = { Right: V(0.9, -0.7, 0.25), Left: V(-0.35, -1, 0.1) };

/* a cloth tube along +Y from 0 to 1 (scaled to the bone's length): wrinkles round it, folds bunched toward its ends */
function sleeveGeo(r0, r1, seed) {
  const g = new THREE.CylinderGeometry(1, 1, 1, 36, 40, true).translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    // long folds running slantwise, none like the next one; a few tighter ones where the cloth gathers at both ends
    const n = Math.sin(a * 2 + y * 4.1 + seed) * Math.sin(y * 7.3 - a + seed * 1.7) + 0.6 * Math.sin(a * 3 - y * 11.7 + seed * 2.3) * Math.sin(a + y * 5.2 + seed) + 0.35 * Math.sin(a * 5 + y * 17.9 + seed * 3.1);
    const end = Math.exp(-((y - 0.06) ** 2) / 0.006) + Math.exp(-((y - 0.95) ** 2) / 0.006), fold = 1 + 0.045 * n + 0.035 * end * Math.sin(y * 62 + Math.sin(a * 2 + seed) * 1.6);
    const r = lerp(r0, r1, y) * fold;
    p.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
  }
  g.computeVertexNormals();
  return g;
}

const _d = new THREE.Vector3();
export class Arms {
  constructor(gloves, cloth) {
    this.H = gloves; this.root = new THREE.Group();
    const mat = cloth ? cloth.clone() : new THREE.MeshStandardMaterial({ color: '#4a5038', roughness: 0.9 });
    mat.side = THREE.DoubleSide;
    if (mat.map) { mat.map = mat.map.clone(); mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping; mat.map.repeat.set(1.5, 1); mat.map.needsUpdate = true; }
    this.side = {};
    for (const [S, k] of [['Right', 1], ['Left', 2]]) {
      const up = new THREE.Mesh(sleeveGeo(0.049, 0.058, k), mat), fo = new THREE.Mesh(sleeveGeo(0.038, 0.047, k + 5), mat);
      const el = new THREE.Mesh(new THREE.SphereGeometry(0.0485, 20, 14), mat), sh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 14), mat);          // (the shoulder closes the sleeve: looking down one saw into it)
      for (const m of [up, fo, el, sh]) { m.frustumCulled = false; this.root.add(m); }
      this.root.add(gloves[S].obj);
      this.side[S] = { up, fo, el, sh, pos: null, q: null };
    }
    this.root.traverse((o) => { o.frustumCulled = false; if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  }
  setLayer(l) { this.root.traverse((o) => o.layers.set(l)); }

  /* Where a hand holds: a bar (point, axis = index → little finger, finger direction, back of the hand), in rifle space,
     with the grip's name. Returns the hand's position and orientation in rifle space. */
  hold(S, { p, ax, f, u, th = 0, grip }) {
    const H = this.H[S], o = H.onBar(grip, ax.clone().normalize(), f.clone().normalize(), u.clone().normalize(), th);
    return { pos: p.clone().sub(o.off), q: o.q, grip };
  }

  /* Per frame. rifleToCam: the rifle's matrix in camera space. holds: per side a list of [weight, hold]. */
  update(rifleToCam, holds, close = {}) {
    const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = V();
    for (const S of ['Right', 'Left']) {
      const H = this.H[S], list = holds[S].filter(([w]) => w > 0.001);
      // blend the holds (position, orientation, fingers)
      let pos = V(), q = null, sum = 0; const mix = {};
      for (const [w, h] of list) {
        sum += w; pos.addScaledVector(h.pos, w);
        q = q ? q.slerp(h.q, w / sum) : h.q.clone();
        if (h.fit) mix.fit = h.fit; else if (h.mixG) for (const g in h.mixG) mix[g] = (mix[g] || 0) + w * h.mixG[g]; else mix[h.grip] = (mix[h.grip] || 0) + w;
      }
      pos.multiplyScalar(1 / sum);
      // into camera space
      _m.compose(pos, q, V(1, 1, 1)).premultiply(rifleToCam).decompose(pos, _q, _s);
      if (holds[S + 'Off']) pos.add(holds[S + 'Off']);
      H.obj.position.copy(pos); H.obj.quaternion.copy(_q);
      H.apply(mix, close[S] ?? null);
      H.obj.updateMatrixWorld(true);
      // the arm: from the shoulder to the wrist, the elbow toward its pole and behind the hand's own line
      const W = pos.clone(), back = V(0, 0, 1).applyQuaternion(_q), given = holds[S + 'Arm'], Sh = SHOULDER[S].clone(); if (given) Sh.lerp(given.S, given.k);
      let E = this.elbow(S, W, back, Sh, holds[S + 'Pole']); if (given) E.lerp(given.E, given.k);          // (an elbow worked out by whoever holds something fixed: src/hold_man.js)
      // the rule for hands (src/hand_rules.js) has the last word: what no wrist does is given back, and the hand turns about what it holds, so it stays on it
      const g = list.length ? list[list.length - 1][1].grip : null, C = H[g]?.C; for (let i = 0; i < 2; i++) {
        const f = W.clone().sub(E).normalize(), h = V(0, 0, -1).applyQuaternion(_q), n = V(0, -1, 0).applyQuaternion(_q), x = V().crossVectors(h, n), m = new THREE.Matrix4().makeBasis(x, h, n).transpose(); if (lawHand(E.clone().sub(Sh).normalize(), f, h, n, S === 'Left' ? 1 : -1) < 0.004) break;
        const t = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x.crossVectors(h, n), h, n).multiply(m)); if (C) { const c = C.clone().applyQuaternion(_q); W.add(c).sub(c.applyQuaternion(t)); } _q.premultiply(t); H.obj.position.copy(W); H.obj.quaternion.copy(_q); H.obj.updateMatrixWorld(true); back.set(0, 0, 1).applyQuaternion(_q); if (!given) E = this.elbow(S, W, back, Sh, holds[S + 'Pole']);
      }
      const A = this.side[S]; A.bend = back.angleTo(_d.copy(E).sub(W));
      // the forearm starts inside the glove's knit cuff, a little up the arm from the wrist
      const fw = W.clone().addScaledVector(E.clone().sub(W).normalize(), 0.045);
      this.bone(A.fo, fw, E); this.bone(A.up, E, Sh.clone().addScaledVector(Sh.clone().sub(E).normalize(), 0.09)); A.sh.position.copy(Sh).addScaledVector(Sh.clone().sub(E).normalize(), 0.085);
      A.el.position.copy(E);
      H.sleeve(E.clone().sub(W).normalize());
    }
  }
  /** Where the elbow comes for a wrist at W whose hand points away from `back`. */
  elbow(S, W, back, Sh = SHOULDER[S], pole = null) {
    const n = W.clone().sub(Sh), d = clamp(n.length(), 0.05, UPPER + FORE - 0.002); n.normalize();
    const ca = clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1), m = (pole || POLE[S]).clone().addScaledVector(back, 0.6); m.addScaledVector(n, -m.dot(n)).normalize();
    return Sh.clone().addScaledVector(n, UPPER * ca).addScaledVector(m, UPPER * Math.sqrt(1 - ca * ca));
  }
  bone(mesh, a, b) {
    const d = b.clone().sub(a), L = d.length();
    mesh.position.copy(a); mesh.quaternion.setFromUnitVectors(V(0, 1, 0), d.multiplyScalar(1 / L)); mesh.scale.set(1, L, 1);
  }
}
