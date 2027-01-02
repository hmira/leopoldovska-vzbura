// Leopoldovská vzbura — the webbing sling of the rifles. It lies tight along the gun: from the loop under the front sight, under the
// handguard, along the left side of the receiver to the butt. The model's two sling loops hung 1–2 cm off the metal; here they sit on it. The magazine is rebuilt too.
// Rifle frame (blender/officer.py): +Z the barrel, +Y up, +X the rifle's left.
import * as THREE from 'three';
import { clothMaterial } from './cloth.js';

let geo = null, mat = null;
function strap() {
  // centre line: x, y, z, and how far the strap is turned from flat under the gun (0) to flat on its left side (1)
  const K = [[0, 0.004, 0.500, 0], [0, -0.014, 0.462, 0], [0.002, -0.0262, 0.425, 0], [0.004, -0.0262, 0.340, 0], [0.012, -0.0255, 0.262, 0.15], [0.0265, -0.012, 0.215, 0.8], [0.0275, 0.000, 0.160, 1], [0.0275, 0.006, 0.060, 1], [0.0275, 0.008, -0.050, 1], [0.0262, 0.004, -0.130, 1], [0.0240, -0.012, -0.220, 1], [0.0238, -0.026, -0.300, 1]];
  const c = new THREE.CatmullRomCurve3(K.map((k) => new THREE.Vector3(k[0], k[1], k[2])), false, 'centripetal'), N = 60, w = 0.0125, h = 0.0011, P = [], U = [], I = []; let run = 0, last = null;
  for (let i = 0; i <= N; i++) {
    const p = c.getPoint(i / N), t = c.getTangent(i / N); let k = 0; while (k < K.length - 2 && p.z < K[k + 1][2]) k++;
    const f = THREE.MathUtils.clamp((K[k][2] - p.z) / (K[k][2] - K[k + 1][2]), 0, 1), a = (K[k][3] + (K[k + 1][3] - K[k][3]) * f) * Math.PI / 2;
    const out = new THREE.Vector3(Math.sin(a), -Math.cos(a), 0); out.addScaledVector(t, -out.dot(t)).normalize(); const s = new THREE.Vector3().crossVectors(t, out); if (last) run += p.distanceTo(last); last = p;
    for (const [q, o] of [[-w, 0], [-w, h * 2], [w, h * 2], [w, 0]]) { const v = p.clone().addScaledVector(s, q).addScaledVector(out, o); P.push(v.x, v.y, v.z); U.push(q + (o ? 0 : 0.03), run); }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < 4; j++) { const a = i * 4 + j, b = i * 4 + (j + 1) % 4; I.push(a, b, a + 4, b, b + 4, a + 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  const flat = g.toNonIndexed(); flat.computeVertexNormals(); return flat;
}

/** the magazine: it was a staircase of boxes. One curved box, rounded edges, two pressed ribs along the sides, a floor plate */
function magazine() {
  const K = [[-0.018, 0.114, 0.02], [-0.06, 0.121, 0.10], [-0.105, 0.130, 0.20], [-0.150, 0.143, 0.32], [-0.196, 0.161, 0.44]], c = new THREE.CatmullRomCurve3(K.map((k) => new THREE.Vector3(0, k[0], k[1]))), N = 22, P = [], U = [], I = [];
  const O = []; for (let q = 0; q < 4; q++) for (let k = 0; k <= 3; k++) { const a = (q + k / 3) * Math.PI / 2, sx = q === 0 || q === 3 ? 1 : -1, sz = q < 2 ? 1 : -1; O.push([sx * 0.0095 + Math.cos(a) * 0.004, sz * 0.0290 + Math.sin(a) * 0.004]);
    if (k === 3 && (q === 1 || q === 3)) for (const z of [0.021, 0.018, 0.010, 0.007, -0.007, -0.010, -0.018, -0.021]) O.push([(q === 1 ? -1 : 1) * (0.0135 + (Math.abs(Math.abs(z) - 0.014) < 0.005 ? 0.0016 : 0)), q === 1 ? z : -z]); }
  const M = O.length, ring = (t, g) => { const p = c.getPoint(t), d = c.getTangent(t), n = new THREE.Vector3(0, -d.z, d.y).multiplyScalar(d.y < 0 ? -1 : 1), b = P.length / 3; for (const [x, z] of O) { P.push(x * g, p.y + n.y * z * g, p.z + n.z * z * g); U.push((x + z) / 0.08, p.y / 0.08); } return b; };
  const rows = []; for (let i = 0; i <= N; i++) rows.push(ring(i / N, 1)); rows.push(ring(0.955, 1.13), ring(1, 1.13)); { const b = ring(1, 0.01); rows.push(b); }
  for (let r = 0; r + 1 < rows.length; r++) { if (r === N) continue; for (let j = 0; j < M; j++) { const a = rows[r] + j, b = rows[r] + (j + 1) % M, d = rows[r + 1] + j, e = rows[r + 1] + (j + 1) % M; I.push(a, b, d, b, e, d); } }
  { const a = rows[N + 1], b = ring(0.955, 0.98); for (let j = 0; j < M; j++) { const k = (j + 1) % M; I.push(b + j, b + k, a + j, b + k, a + k, a + j); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(P.length).fill(1), 3)); return g;
}

/** once on the loaded rifle: seats the loops, hangs the sling (clones of the rifle share both) */
export function fitSling(rifle) {
  if (rifle.getObjectByName('Sling')) return; const add = [];
  rifle.traverse((o) => { if (!o.isMesh || o.material.name !== 'Rifle_Metal' || o.geometry.userData.loops) return; const p = o.geometry.attributes.position; o.geometry.userData.loops = true;
    for (let i = 0; i < p.count; i++) if (p.getX(i) < -0.0272 && Math.abs(p.getY(i)) < 0.0135) { if (p.getZ(i) > 0.49 && p.getZ(i) < 0.51) p.setXYZ(i, p.getX(i) + 0.03, p.getY(i) + 0.012, p.getZ(i)); else if (p.getZ(i) < -0.29) p.setXYZ(i, -p.getX(i) - 0.007, p.getY(i) - 0.024, p.getZ(i)); }
    p.needsUpdate = true;
    const ix = o.geometry.index.array, keep = []; let col = null; for (let i = 0; i < ix.length; i += 3) { let m = true; for (let k = 0; k < 3; k++) { const v = ix[i + k]; m = m && p.getY(v) < -0.0215 && p.getZ(v) > 0.0835 && p.getZ(v) < 0.2 && Math.abs(p.getX(v)) > -1; } if (m) col ??= ix[i]; else keep.push(ix[i], ix[i + 1], ix[i + 2]); }
    if (col === null) return; o.geometry.setIndex(keep); const g = magazine(), C = o.geometry.attributes.color, a = g.attributes.color; if (C) for (let i = 0; i < a.count; i++) a.setXYZ(i, C.getX(col), C.getY(col), C.getZ(col));
    const mag = new THREE.Mesh(g, o.material); mag.name = 'Magazine'; mag.castShadow = o.castShadow; mag.receiveShadow = true; add.push([o, mag]); });
  for (const [o, m] of add) o.add(m);
  geo ||= strap(); mat ||= clothMaterial('#6f6a4c', { kind: 'canvas', sew: false, dirt: 0.4, seed: 3.1, fold: 0 });
  const m = new THREE.Mesh(geo, mat); m.name = 'Sling'; m.receiveShadow = true; rifle.add(m);
}
