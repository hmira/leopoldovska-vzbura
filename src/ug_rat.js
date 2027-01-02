// The Kanál K-7 rat (also shown on its own in the tuner).
import * as THREE from 'three';

const std = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });

export function ratModel() {
  const g = new THREE.Group(), fur = new THREE.MeshStandardMaterial({ color: '#2b241d', roughness: 0.85 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10).scale(0.04, 0.035, 0.1), fur); body.position.y = 0.04; g.add(body);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.08, 10).rotateX(-Math.PI / 2), fur); head.position.set(0, 0.045, 0.12); g.add(head);
  for (const x of [-0.016, 0.016]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6).scale(1, 1, 0.4), std('#6b4a42')); e.position.set(x, 0.07, 0.085); g.add(e); const ey = new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.4, 0.3) })); ey.position.set(x * 0.9, 0.056, 0.135); g.add(ey); }
  const tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0.04, -0.1], [0, 0.035, -0.2], [0.03, 0.02, -0.3], [-0.02, 0.025, -0.4]].map((q) => new THREE.Vector3(...q))), 12, 0.004, 5), std('#8a6e66')); g.add(tail);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
