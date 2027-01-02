// Leopoldovská vzbura — hands and forearms stay outside the jacket. The clips were made on one thin body; on a stout man in a loose
// jacket the same hands went into his belly and crossed arms sank into his chest. The jacket's outline (rings of its outermost points)
// is posed with the body every frame, so it is where the cloth really is: a walk swings the skirt, a bow brings the belly forward. Every
// part of the hand and sleeve found inside pushes the arm out, all of them together and by their depth: picking only the deepest one
// made the push jump from finger to wrist, and the hands shook.
import * as THREE from 'three';
import { noSnap } from './nosnap.js';

const NY = 18, NA = 28, TAU = Math.PI * 2, V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const CACHE = new WeakMap();
// the hand's joints with the flesh around them (m), then places along the forearm (0 the elbow … 1 the wrist) with the sleeve's
const HAND = [['Hand', 0.034], ['HandIndex1', 0.024], ['HandMiddle1', 0.026], ['HandPinky1', 0.024], ['HandThumb2', 0.02], ['HandThumb3', 0.022], ['HandIndex3', 0.02], ['HandMiddle3', 0.02], ['HandPinky3', 0.02]], SLEEVE = [[0.06, 0.066], [0.3, 0.076], [0.6, 0.078], [0.8, 0.076], [0.98, 0.07]];
const TIP = 0.028;                                              // a fingertip is this far past its last joint

/** The jacket's outermost points, NA round each of NY rings from under the hem to the armpits: bind-space places and bone weights. */
function outline(mesh) {
  if (CACHE.has(mesh.geometry)) return CACHE.get(mesh.geometry);
  const sk = mesh.skeleton, g = mesh.geometry.attributes, at = (n) => V().setFromMatrixPosition(sk.boneInverses[sk.bones.findIndex((b) => b.name === 'mixamorig' + n)].clone().invert());
  const arm = sk.bones.map((b) => /Arm|Hand/.test(b.name)), low = sk.bones.map((b) => /(Left|Right)(Leg|Foot|Toe)/.test(b.name)), y0 = at('Hips').y - 0.24, y1 = at('LeftArm').y - 0.05, dy = (y1 - y0) / (NY - 1), rows = Array.from({ length: NY }, () => []), p = V();
  for (let i = 0; i < g.position.count; i++) {
    let a = 0; for (let k = 0; k < 4; k++) { const b = g.skinIndex.getComponent(i, k); if (arm[b] || low[b]) a += g.skinWeight.getComponent(i, k); } if (a > 0.2) continue;
    p.fromBufferAttribute(g.position, i).applyMatrix4(mesh.bindMatrix); const r = Math.round((p.y - y0) / dy); if (r >= 0 && r < NY) rows[r].push([p.x, p.y, p.z, i]);
  }
  const pick = new Int32Array(NY * NA).fill(-1);
  rows.forEach((R, r) => { let cx = 0, cz = 0; for (const q of R) { cx += q[0] / R.length; cz += q[2] / R.length; } const far = new Float32Array(NA);
    for (const [x, , z, i] of R) { const a = Math.floor((Math.atan2(x - cx, z - cz) / TAU + 1) * NA) % NA, l = Math.hypot(x - cx, z - cz); if (l > far[a]) { far[a] = l; pick[r * NA + a] = i; } } });
  const pts = [], used = []; for (let r = 0; r < NY; r++) { const row = []; for (let a = 0; a < NA; a++) { const i = pick[r * NA + a]; if (i < 0) continue; p.fromBufferAttribute(g.position, i).applyMatrix4(mesh.bindMatrix); const w = []; for (let k = 0; k < 4; k++) { const b = g.skinIndex.getComponent(i, k), x = g.skinWeight.getComponent(i, k); if (x > 0.01) { let u = used.indexOf(b); if (u < 0) u = used.push(b) - 1; w.push(u, x); } } row.push({ x: p.x, y: p.y, z: p.z, w }); } if (row.length > 6) pts.push(row); }
  const o = { pts, used }; CACHE.set(mesh.geometry, o); return o;
}

/** model: a man of models/crowd (any pose). → clear(k, dt): call with the bones posed for this frame; k 0…1; clear.undo() before the mixer. */
export function armsClear(model) {
  let mesh = null; model.traverse((o) => { if (o.isSkinnedMesh && /^Uniform/.test(o.material?.name || '') && (!mesh || o.geometry.attributes.position.count > mesh.geometry.attributes.position.count)) mesh = o; });
  const B = (n) => model.getObjectByName('mixamorig' + n), snap = noSnap(B); if (!mesh || !B('Spine2')) return Object.assign(() => 0, { undo: snap.undo, mixed: snap.after });
  const O = outline(mesh), N = O.pts.length, sk = mesh.skeleton, bones = O.used.map((i) => sk.bones[i]), invs = O.used.map((i) => sk.boneInverses[i]), mats = bones.map(() => new THREE.Matrix4()), hips = B('Hips'), chest = B('Spine2'), inv = (b) => new THREE.Matrix4().copy(sk.boneInverses[sk.bones.indexOf(b)]), hi = inv(hips), ci = inv(chest);
  const R = new Float32Array(N * NA), C = Array.from({ length: N }, V), X = Array.from({ length: N }, V), Y = Array.from({ length: N }, V), Z = Array.from({ length: N }, V), px = new Float32Array(NA * 3);
  const arms = ['Left', 'Right'].map((s) => ({ side: Math.sign(V().setFromMatrixPosition(inv(B(s + 'Arm')).invert()).x), arm: B(s + 'Arm'), fore: B(s + 'ForeArm'), hand: B(s + 'Hand'), bones: HAND.map(([n, m]) => [B(s + n), m]).filter((b) => b[0]), P: [], turnA: V(), turnF: V(), keep: ['arm', 'fore'].map((k) => ({ k, clip: Q(), ours: new THREE.Quaternion(0, 0, 0, 0) })) }));
  for (const A of arms) A.P = [...A.bones.flatMap(([b, m]) => [{ b, m, p: V() }, ...(/3$/.test(b.name) ? [{ b, m: m - 0.004, p: V(), up: b.parent }] : [])]), ...SLEEVE.map(([t, m]) => ({ t, m, p: V() }))];
  const m4 = new THREE.Matrix4(), qh = Q(), qc = Q(), q = Q(), q2 = Q(), A_ = Q(), F_ = Q(), pw = Q(), aw = Q(), fw = Q(), d = V(), push = V(), lever = V(), sh = V(), el = V(), wr = V(), ax = V(), dq = Q();
  const toe = V().setFromMatrixPosition(inv(B('LeftToeBase')).invert()).z - V().setFromMatrixPosition(inv(B('LeftFoot')).invert()).z, fwd = toe < 0 ? -1 : 1;

  /** the rings where the cloth is now: a centre, axes and the radius by direction */
  function pose() {
    bones.forEach((b, i) => mats[i].multiplyMatrices(b.matrixWorld, invs[i])); qh.setFromRotationMatrix(m4.multiplyMatrices(hips.matrixWorld, hi).extractRotation(m4)); qc.setFromRotationMatrix(m4.multiplyMatrices(chest.matrixWorld, ci).extractRotation(m4));
    for (let r = 0; r < N; r++) {
      const row = O.pts[r], n = row.length, c = C[r].set(0, 0, 0);
      for (let i = 0; i < n; i++) { const v = row[i], w = v.w; let x = 0, y = 0, z = 0, s = 0; for (let k = 0; k < w.length; k += 2) { const e = mats[w[k]].elements, f = w[k + 1]; s += f; x += f * (e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12]); y += f * (e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13]); z += f * (e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14]); } px[i * 3] = x /= s; px[i * 3 + 1] = y /= s; px[i * 3 + 2] = z /= s; c.x += x / n; c.y += y / n; c.z += z / n; }
      q.copy(qh).slerp(qc, r / (N - 1)); X[r].set(1, 0, 0).applyQuaternion(q); Y[r].set(0, 1, 0).applyQuaternion(q); Z[r].set(0, 0, 1).applyQuaternion(q);
      R.fill(0, r * NA, r * NA + NA); let x0 = 0, z0 = 0, a0 = 0;
      for (let i = 0; i <= n; i++) {      // the closed line through the points, read off at NA even directions
        const j = (i % n) * 3, ux = px[j] - c.x, uy = px[j + 1] - c.y, uz = px[j + 2] - c.z, x = ux * X[r].x + uy * X[r].y + uz * X[r].z, z = ux * Z[r].x + uy * Z[r].y + uz * Z[r].z; let a = Math.atan2(x, z) / TAU * NA;
        if (i) { let b0 = a0, b1 = a; if (b1 - b0 > NA / 2) b1 -= NA; else if (b0 - b1 > NA / 2) b1 += NA; if (b1 < b0) [b0, b1] = [b1, b0]; const ex = x - x0, ez = z - z0, cr = x0 * ez - z0 * ex;
          for (let k = Math.ceil(b0); k <= b1; k++) { const t = k / NA * TAU, den = Math.sin(t) * ez - Math.cos(t) * ex, l = Math.abs(den) > 1e-6 ? cr / den : 0, h = r * NA + ((k % NA) + NA) % NA; if (l > R[h] && l < 0.6) R[h] = l; } }
        x0 = x; z0 = z; a0 = a;
      }
    }
  }
  const h = (p, r) => (p.x - C[r].x) * Y[r].x + (p.y - C[r].y) * Y[r].y + (p.z - C[r].z) * Y[r].z;
  /** how far inside the jacket p is (m, with m of flesh around it); d: the way out. By his flank it leads to the arm's own side (side ±1): a swinging
   *  hand passes beside him, it isn't thrown from his belly round to his back;
   *  hands before the middle of him (folded, rubbed) are led straight forward, or they came apart */
  function depth(p, m, side) {
    let r = 0, a = h(p, 0), b; if (a < -0.05) return 0; for (; r < N - 2 && (b = h(p, r + 1)) >= 0; r++) a = b; b = h(p, r + 1); const top = 1 - sm(-0.02, 0.06, h(p, N - 1)); if (top <= 0) return 0;
    const t = Math.min(1, Math.max(0, a / (a - b || 1e-6))), u = 1 - t, dx = p.x - C[r].x * u - C[r + 1].x * t, dy = p.y - C[r].y * u - C[r + 1].y * t, dz = p.z - C[r].z * u - C[r + 1].z * t, x = dx * X[r].x + dy * X[r].y + dz * X[r].z, z = dx * Z[r].x + dy * Z[r].y + dz * Z[r].z, l = Math.hypot(x, z) || 1e-4;
    const g = (Math.atan2(x, z) / TAU + 1) * NA, g0 = Math.floor(g), f = g - g0, i0 = g0 % NA, i1 = (g0 + 1) % NA, rad = (R[r * NA + i0] * (1 - f) + R[r * NA + i1] * f) * u + (R[(r + 1) * NA + i0] * (1 - f) + R[(r + 1) * NA + i1] * f) * t;
    const bx = x + side * 0.16 * (z > 0 ? (1 - sm(0.03, 0.13, z)) * sm(0.03, 0.11, x * side) : 1 - sm(0.08, 0.18, -z)), bl = Math.hypot(bx, z) || 1e-4; d.copy(X[r]).multiplyScalar(bx / bl).addScaledVector(Z[r], z / bl); const e = rad + m - l; return e > 0 ? e * e / (e + 0.006) * top * sm(-0.05, 0.01, a) : 0;
  }
  const turn = (P, from, o, dq) => { for (let i = from; i < P.length; i++) P[i].p.sub(o).applyQuaternion(dq).add(o); };
  const toVec = (q, v) => { if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w); const s = Math.hypot(q.x, q.y, q.z); return v.set(q.x, q.y, q.z).multiplyScalar(s > 1e-7 ? 2 * Math.atan2(s, q.w) / s : 2); }, fromVec = (v, q, k) => { const a = v.length() * k; return a > 1e-7 ? q.setFromAxisAngle(ax.copy(v).normalize(), a) : q.identity(); };

  // no faster than 5° a frame: an arm crossing the body between two stands was thrown out of it at once
  const ease = (v, to, e, dt) => { to.sub(v).multiplyScalar(e); const l = to.length(), top = 5.2 * dt; if (l > top) to.multiplyScalar(top / l); v.add(to); };
  const clear = (k, dt) => {
    model.updateMatrixWorld(true); pose(); let moved = 0;
    for (const A of arms) {
      sh.setFromMatrixPosition(A.arm.matrixWorld); el.setFromMatrixPosition(A.fore.matrixWorld); wr.setFromMatrixPosition(A.hand.matrixWorld); for (const o of A.P) if (o.b) { o.p.setFromMatrixPosition(o.b.matrixWorld); if (o.up) { d.setFromMatrixPosition(o.up.matrixWorld); o.p.addScaledVector(push.subVectors(o.p, d).normalize(), TIP); } } else o.p.copy(el).lerp(wr, o.t);
      // hands laid on the small of his back rest on the cloth: half the room for the sleeve, or both arms stood off behind him
      d.subVectors(wr, C[2]); const slim = 1 - 0.5 * sm(0.02, 0.1, -d.dot(Z[2]) * fwd) * (1 - sm(0.12, 0.2, Math.abs(d.dot(X[2]))));
      A_.identity(); F_.identity();
      for (let it = 0; it < 10; it++) {
        let W = 0; push.set(0, 0, 0); lever.set(0, 0, 0); for (const o of A.P) { const e = depth(o.p, o.m * slim, A.side); if (!e) continue; const w = e * e; W += w; push.addScaledVector(d, w * e); lever.addScaledVector(o.p, w); } if (W < 1e-9) break;
        push.divideScalar(W); lever.divideScalar(W);
        // the forearm gives a little about the elbow, the upper arm does the rest
        d.subVectors(lever, el); let l2 = d.lengthSq(); ax.crossVectors(d, push).multiplyScalar(0.3 / Math.max(l2, 0.02)); let a = Math.min(0.12, ax.length()) * (1 - sm(0.2, 0.4, 2 * Math.acos(Math.min(1, Math.abs(q.copy(A_).invert().multiply(F_).w)))));
        if (a > 1e-6) { dq.setFromAxisAngle(ax.normalize(), a); turn(A.P, 0, el, dq); F_.premultiply(dq); }
        d.subVectors(lever, sh); l2 = d.lengthSq(); ax.crossVectors(d, push).multiplyScalar(0.9 / Math.max(l2, 0.04)); a = Math.min(0.3, ax.length());
        if (a > 1e-6) { dq.setFromAxisAngle(ax.normalize(), a); turn(A.P, 0, sh, dq); el.sub(sh).applyQuaternion(dq).add(sh); A_.premultiply(dq); F_.premultiply(dq); }
      }
      // the turns in the body's own frame, eased over a frame or two
      A.arm.parent.getWorldQuaternion(pw); A.arm.getWorldQuaternion(aw); A.fore.getWorldQuaternion(fw); const e = 1 - Math.exp(-40 * dt);
      ease(A.turnA, toVec(q.copy(pw).invert().multiply(A_).multiply(pw), push), e, dt); q2.copy(A_).multiply(aw); ease(A.turnF, toVec(q.copy(A_).invert().multiply(F_).premultiply(dq.copy(aw).invert()).multiply(aw), push), e, dt);
      A.keep[0].clip.copy(A.arm.quaternion); A.keep[1].clip.copy(A.fore.quaternion); const size = A.turnA.length() + A.turnF.length(); if (size * k < 1e-4) { A.keep[0].ours.set(0, 0, 0, 0); A.keep[1].ours.set(0, 0, 0, 0); continue; }
      A.arm.quaternion.premultiply(fromVec(A.turnA, q, k)); A.fore.quaternion.premultiply(fromVec(A.turnF, q, k)); A.keep[0].ours.copy(A.arm.quaternion); A.keep[1].ours.copy(A.fore.quaternion); A.arm.updateMatrixWorld(true); moved = Math.max(moved, size * k);
    }
    return moved;
  };
  /** before the mixer of the next frame: it leaves a still bone alone, and our turn would add up (see fingers.js) */
  clear.undo = () => { for (const A of arms) for (const K of A.keep) if (A[K.k].quaternion.equals(K.ours)) A[K.k].quaternion.copy(K.clip); snap.undo(); };
  /** right behind the mixer: no arm jumps in the middle of a fade (nosnap.js) */
  clear.mixed = snap.after;
  return clear;
}
