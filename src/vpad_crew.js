// The two firemen of the level Vpád: dark uniforms and white helmets (squad_gear.js), one on the nozzle, one behind him on the
// hose, which runs over the ground to the pump panel of the engine. They throw the second jet, into the other window.
import { THREE, scene, camera, damp } from './core.js';
import { Officer } from './officer.js';
import { dress, KITS } from './squad_gear.js';
import { groundHeightAt } from './world.js';
import { officerDetail } from './lod.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), _a = V(), _b = V();
const KIT = KITS.fire;
const POST = [[4.3, -73.3], [4.85, -72.15]];          // between the engine and the wall, off the way to the entrance
export class FireCrew {
  constructor(jet) {
    this.jet = jet; this.on = false; this.k = 0;
    this.men = POST.map(([x, z], i) => { const o = new Officer({ name: 'HASIČ-' + (i + 1), variant: 'partner', pos: V(x, 0, z), yaw: Math.PI }); dress(o, KIT); o.pos.y = groundHeightAt(x, z, 0.3); o.visY = o.pos.y; o.vel.set(0, 0, 0); for (const c of o.rifle.children) c.visible = false; return o; });
    const brass = new THREE.MeshStandardMaterial({ color: '#8d7438', roughness: 0.35, metalness: 0.85 }), black = new THREE.MeshStandardMaterial({ color: '#24221f', roughness: 0.8 });
    this.canvas = new THREE.MeshStandardMaterial({ color: '#9a9078', roughness: 0.95 });
    const tube = (r0, r1, l, z, m) => { const q = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, l, 14).rotateX(Math.PI / 2), m); q.position.set(0, 0, z); q.castShadow = true; return q; };
    const nozzle = new THREE.Group(); nozzle.add(tube(0.014, 0.03, 0.34, 0.42, brass), tube(0.036, 0.036, 0.05, 0.24, brass), tube(0.031, 0.031, 0.3, 0.08, black), tube(0.036, 0.036, 0.04, -0.08, brass)); this.men[0].rifle.add(nozzle); this.nozzle = nozzle;
    this.hose = new THREE.Mesh(new THREE.BufferGeometry(), this.canvas); this.hose.castShadow = this.hose.receiveShadow = true; this.hose.frustumCulled = false; this.hose.visible = false; scene.add(this.hose);
  }
  // (left visible here so that the loading screen compiles them; the first update hides them)
  /** they jump down once the engine stands; truck = { x, z } of its side */
  arrive(x, z) { this.src = V(x, 0.85, z); this.here = true; this.out = 0; }
  layHose() {
    const [p, q] = this.men, back = p.rifle.localToWorld(V(0, 0, -0.1)), grip = q.rifle.localToWorld(V(0, 0, 0.12)), gy = (x, z) => groundHeightAt(x, z, 0.3) + 0.035, f = _a.set(Math.sin(q.yaw), 0, Math.cos(q.yaw));
    const pts = [back, back.clone().lerp(grip, 0.5).add(V(0, -0.12, 0)), grip, V(grip.x - f.x * 0.55, grip.y - 0.5, grip.z - f.z * 0.55)]; let x = grip.x - f.x * 1.1, z = grip.z - f.z * 1.1; pts.push(V(x, gy(x, z), z));
    for (const [u, w] of [[1.5, 0.5], [3.0, -0.35], [4.1, 0.35]]) { const X = q.pos.x + u, Zz = q.pos.z + 0.55 + w; pts.push(V(X, gy(X, Zz), Zz)); } pts.push(V(this.src.x - 0.25, gy(this.src.x, this.src.z - 0.5), this.src.z - 0.45), this.src.clone());
    this.hose.geometry.dispose(); this.hose.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 70, 0.034, 8);
  }
  update(dt, target, spray) {
    const seen = this.here && camera.position.distanceTo(this.men[0].pos) < 60; this.hose.visible = seen;
    if (seen) this.out += dt; this.men.forEach((o, i) => { o.root.visible = o.rifle.visible = seen && this.out > i * 0.6; }); this.hose.visible = seen && this.out > 0.9;          // one after the other: each costs a frame the first time
    if (!this.here) return; this.k = damp(this.k, spray ? 1 : 0, 2.5, dt);
    if (seen) for (const [i, o] of this.men.entries()) {
      if (!o.root.visible) continue;
      const p = _b.copy(target); if (!spray) p.y = o.pos.y + 0.7; o.yaw = Math.atan2(p.x - o.pos.x, p.z - o.pos.z); o.vel.set(0, 0, 0);
      o.aimPoint.copy(p); if (spray) o.aimPoint.y -= i ? 2.6 : 0.6; o.aimDir.subVectors(o.aimPoint, _a.set(o.pos.x, o.pos.y + 1.35, o.pos.z)).normalize();
      const up = Math.asin(Math.max(-0.2, Math.min(0.9, o.aimDir.y))), H = o.hose ??= { w: 0, up: 0, look: 0 }; H.w = damp(H.w, spray ? 1 : 0, 4, dt); H.up = damp(H.up, i ? 0.05 : up, 4, dt); H.look = damp(H.look, i ? up * 0.6 : up, 4, dt);
      officerDetail(o, Math.max(5.5, o.pos.distanceTo(camera.position))); o.animate(dt); o.pose(dt); o.flash && (o.flash.visible = false);
    }
    if (seen && ((this.hT = (this.hT ?? 0) - dt) < 0)) { this.hT = 0.5; this.men.forEach((o) => o.rifle.updateMatrixWorld(true)); this.layHose(); }
    this.jet.update(dt, this.nozzle.localToWorld(_a.set(0, 0, 0.6)).clone(), target, spray && this.k > 0.7);
  }
}
