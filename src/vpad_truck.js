// Leopoldovská vzbura — the fire engine of the level Vpád (models/vehicles/firetruck.glb, blender/vehicles_firetruck.py): drives into
// the yard under the burning windows, the monitor on its roof turns to the building and throws a jet of water inside.
import { THREE, scene, clamp, canvasTex } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { addCollider, bulletTargets, camBlockers, fastRays, groundHeightAt, refreshNav } from './world.js';
import { breakable } from './vehicle_damage.js';
import { farShapes } from './thrift.js';
import { prep, modelLights } from './vehicles.js';
import { registerBeacon } from './props.js';
import { puff } from './fx.js';
import { sfx } from './audio.js';
import { FY } from './vpad_light.js';
import { FireCrew } from './vpad_crew.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), _v = V(), _w = V();
export async function loadFireTruck() {
  const [gltf, meta] = await Promise.all([new GLTFLoader().loadAsync('models/vehicles/firetruck.glb'), fetch('models/vehicles/firetruck.json').then((r) => r.json())]);
  return { model: gltf.scene, meta };
}
const Z = -69.4, STOP = 9.2, FROM = 46;                         // it comes in from the east along the yard, facing west
const TARGETS = [V(3.5, FY(1) + 1.9, -78), V(6.5, FY(1) + 1.9, -78)];

/** the jet: drops on ballistic arcs through a window, breaking up inside; mist where it meets the wall */
class Jet {
  constructor(n = 900) {
    this.n = n; this.on = 0; this.t = 0; this.pos = new Float32Array(n * 3); this.ph = new Float32Array(n); this.r = [];
    for (let i = 0; i < n; i++) { this.ph[i] = i / n; this.r.push([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const map = canvasTex(64, 64, (x) => { const q = x.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, 'rgba(255,255,255,.95)'); q.addColorStop(0.4, 'rgba(225,235,245,.5)'); q.addColorStop(1, 'rgba(205,220,235,0)'); x.fillStyle = q; x.fillRect(0, 0, 64, 64); });
    this.m = new THREE.Points(g, new THREE.PointsMaterial({ map, size: 0.24, transparent: true, opacity: 0.42, depthWrite: false, color: '#ccd6de' })); this.m.frustumCulled = false; this.m.visible = false; this.m.layers.set(2); this.m.renderOrder = 3; this.m.userData.noAO = true; scene.add(this.m);
  }
  update(dt, from, to, on) {
    this.on = clamp(this.on + (on ? dt * 1.6 : -dt * 1.2), 0, 1); this.m.visible = this.on > 0.01; if (!this.m.visible) return;
    this.t += dt; const T = 0.85, G = 9.8, dx = (to.x - from.x) / T, dy = (to.y - from.y) / T + G * T / 2, dz = (to.z - from.z) / T, L = 1.25;       // passes the window at T, dies inside at L
    for (let i = 0; i < this.n; i++) {
      const t = ((this.ph[i] + this.t / L) % 1) * L, r = this.r[i], i3 = i * 3; if (t > this.on * L * 1.05) { this.pos[i3 + 1] = -50; continue; }
      const s = 0.05 + t * 0.28 + (t > T ? (t - T) * 4.5 : 0);
      this.pos[i3] = from.x + dx * t + r[0] * s; this.pos[i3 + 1] = Math.min(FY(1) + 3.2, from.y + dy * t - G * t * t / 2 + r[1] * s); this.pos[i3 + 2] = from.z + dz * t + r[2] * s;
    }
    this.m.geometry.attributes.position.needsUpdate = true;
    if (on && Math.random() < dt * 9) puff(_v.set(to.x + (Math.random() - 0.5), to.y + 0.3 + Math.random() * 0.4, to.z + 0.45), _w.set((Math.random() - 0.5) * 0.7, 0.55, 0.7), '#a9b0b3', 0.7, 1.9, 2.0, 0.26);
  }
}

export class FireTruck {
  constructor(a) {
    this.arrived = false; this.state = 'away'; this.x = FROM; this.v = 0; this.total = 13; this.eta = this.total; this.aim = 0; this.t = 0; this.jet = new Jet(); this.want = false; this.k = 0; this.to = TARGETS[0].clone();
    if (!a) return;
    this.g = a.model; this.meta = a.meta; this.meshes = prep(this.g, true, 0); modelLights(this.g, 'firetruck'); farShapes(this.g, 'firetruck'); breakable(this.g, 'firetruck'); this.g.rotation.set(0, -Math.PI / 2, 0, 'YXZ'); this.g.visible = false; scene.add(this.g);
    this.monitor = this.g.getObjectByName('N_monitor') ?? this.g.getObjectByName('monitor'); this.wheels = ['fl', 'fr', 'rl', 'rr'].map((w) => this.g.getObjectByName('wheel_' + w) ?? this.g.getObjectByName('N_wheel_' + w)).filter(Boolean);
    this.crew = new FireCrew(new Jet(900)); this.beacon = V(0, 1000, 0); registerBeacon(this.beacon, 0.3);
  }
  go() { this.state = 'drive'; if (this.g) this.g.visible = true; }
  spray(on) { this.want = on; }
  update(dt) {
    this.t += dt;
    if (this.state === 'drive') {
      const left = this.x - STOP, vmax = 4.6; this.v = Math.min(this.v + dt * 1.4, vmax, Math.sqrt(2 * 1.1 * Math.max(0, left)) + 0.05); this.x -= this.v * dt; this.eta = left / 3.6 + 2.5;
      if (left < 0.04) { this.state = 'stand'; this.v = 0; this.st = 0; this.solid(); }
    } else if (this.state === 'stand') { this.st += dt; if (this.st > 0.7 && !this.crew.here) this.crew.arrive(this.x - 1.2, Z - 1.25); this.eta = Math.max(0, 2.5 - this.st); this.aim = clamp(this.st / 2.2, 0, 1); if (this.st > 2.6) this.arrived = true; }
    if (this.g && this.state === 'away') this.crew.update(dt, this.to, false);       // hides them: they stood with their arms spread in the middle of the yard until the engine came
    if (!this.g || this.state === 'away') return;
    if (this.state === 'drive' || !this.lie) this.stand(dt);
    this.g.position.set(this.x, this.lie[0] + 0.004 * Math.sin(this.t * 31) * (this.v > 0.2 ? 1 : 0.4), Z);
    for (const w of this.wheels) w.rotation.x += this.v * dt / this.meta.wheelR;
    this.g.updateMatrixWorld(); this.beacon.set(...this.meta.beacon).applyMatrix4(this.g.matrixWorld);
    if ((this.sirT = (this.sirT ?? 0) - dt) < 0 && this.state === 'drive') { this.sirT = 1.15; sfx.fireSiren(this.g.position); sfx.engine(this.g.position); }
    // the jet moves slowly between the two windows
    const w = 0.5 + 0.5 * Math.sin(this.t * 0.55); this.to.lerpVectors(TARGETS[0], TARGETS[1], w < 0.4 ? 0 : w > 0.6 ? 1 : (w - 0.4) * 5);
    if (this.monitor) {
      const p = this.monitor.getWorldPosition(_v), yaw = Math.atan2(this.to.x - p.x, this.to.z - p.z) - this.g.rotation.y, d = Math.hypot(this.to.x - p.x, this.to.z - p.z), e = this.aim * this.aim * (3 - 2 * this.aim);
      this.monitor.rotation.set(-Math.atan2(this.to.y - p.y + 3.4, d) * e, Math.atan2(Math.sin(yaw), Math.cos(yaw)) * e, 0, 'YXZ'); this.monitor.updateMatrixWorld();
      const n = this.meta.nozzle, m = this.meta.monitor; _w.set(n[0] - m[0], n[1] - m[1], n[2] - m[2]).applyMatrix4(this.monitor.matrixWorld);
    } else _w.set(this.x, 3.1, Z - 1);
    this.jet.update(dt, _w.clone(), this.to, this.want); if (this.want && (this.watT = (this.watT ?? 0) - dt) < 0) { this.watT = 0.4; sfx.water(this.to); }
    this.crew.update(dt, this.to2 ??= TARGETS[0].clone().setY(TARGETS[0].y - 0.35), this.want);
  }
  /** It stands on all four wheels on the ground as it is: height, pitch and roll of the plane through the four places (the lawn is up to 0.35 m high). */
  stand(dt) {
    let y = 0, mz = 0, rx = 0, xx = 0, pz = 0, zz = 0; const W = this.wheels.map((w) => { const { x, z } = w.position; mz += z / 4; return [x, z, clamp(groundHeightAt(this.x - z, Z + x, 0.5), 0, 0.45)]; });
    for (const [x, z, h] of W) { y += h / 4; rx += h * x; xx += x * x; pz += h * (z - mz); zz += (z - mz) ** 2; }
    const roll = rx / xx, pitch = -pz / zz, to = [y + pitch * mz, pitch, roll], k = 1 - Math.exp(-dt * 7); this.lie = this.lie ? this.lie.map((v, i) => v + (to[i] - v) * k) : to; this.g.rotation.x = this.lie[1]; this.g.rotation.z = this.lie[2];
  }
  solid() {
    const c = V(this.x, 1.3, Z); addCollider(c, V(3.8, 1.4, 1.25), 0, null); for (const m of this.meshes ?? []) { bulletTargets.push(m); camBlockers.push(m); } fastRays(this.meshes ?? []); refreshNav(this.x, Z, 5);
  }
}
