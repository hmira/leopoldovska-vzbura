// Leopoldovská vzbura — Príjazd: the men on the roof of the burnt workshop and what comes down from there. Three prisoners by the ridge, against the
// sky; the tiles fly on a real arc (~1.2 s, so one can be seen coming and stepped away from or caught on the shield) and break on what they hit.
import { THREE, scene, clamp } from './core.js';
import { loadBody, Person } from './strecha_people.js';
import { groundHeightAt } from './world.js';
import { tileSmash, puff } from './fx.js';
import { sfx } from './audio.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), G = 9.8, RIDGE = 52, roofY = (z) => 7.62 - Math.abs(z - RIDGE) * 0.49;
const SPOTS = [{ id: 'robo', x: 52.6 }, { id: 'maros', x: 56.4 }, { id: 'vlado', x: 60.2 }];
const _v = V();
export class Roof {
  /** hit(point, target, vel) → true when somebody (a shield, a man) stopped it. */
  constructor({ aim, hit }) {
    this.men = []; this.tiles = []; this.aim = aim; this.hit = hit; this.on = false; this.t = 0; this.gasT = -1;
    const g = new THREE.BoxGeometry(0.2, 0.022, 0.34), m = new THREE.MeshStandardMaterial({ color: '#a2553c', roughness: 0.9 });
    this.pool = Array.from({ length: 14 }, () => { const q = new THREE.Mesh(g, m); q.castShadow = true; q.visible = false; scene.add(q); return q; });
    this.ready = fetch('models/crowd/roster.json').then((r) => r.json()).then((d) => Promise.all(SPOTS.map(async (s, i) => {
      const p = new Person(await loadBody(d.chars.find((c) => c.id === s.id))); p.pos.set(s.x, roofY(RIDGE - 0.35), RIDGE - 0.35); p.yaw = -0.5; p.root.visible = false; scene.add(p.root);
      this.men.push({ p, s, i, state: 'hidden', wait: 0.4 + i * 0.9, k: 0, thrown: false, tile: null });
    }))).catch((e) => console.warn('roof', e));
  }
  /** They come up over the ridge. `n` of them, throwing every `pace` seconds each. */
  start(n = 3, pace = 3) { this.on = true; this.pace = pace; for (const m of this.men) if (m.i < n) { m.state = 'up'; m.k = 0; m.wait = 0.2 + m.i * 0.7; m.p.root.visible = true; m.p.pos.x = m.s.x; } }
  stop() { this.on = false; for (const m of this.men) if (m.state !== 'hidden') m.state = 'down'; }
  /** A gas can on the roof: they cough and go back over the ridge. */
  gas(at) { this.gasT = 0; this.gasAt = at.clone(); sfx.hiss?.(at, 1.8); }
  throwFrom(from, to, T = 1.15) {
    const q = this.pool.find((x) => !x.visible); if (!q) return; const v = to.clone().sub(from).divideScalar(T); v.y += 0.5 * G * T; q.visible = true; q.position.copy(from);
    this.tiles.push({ q, v, p: from.clone(), t: 0, r: V(4 + Math.random() * 5, 3 + Math.random() * 6, Math.random() * 4) }); sfx.whistle?.(from);
  }
  update(dt) {
    this.t += dt;
    for (const m of this.men) {
      const p = m.p; if (m.state === 'hidden') continue;
      const up = m.state !== 'down'; m.k = clamp(m.k + (up ? dt / 0.9 : -dt / 1.6), 0, 1); const z = RIDGE - 2.6 + 2.25 * m.k * (2 - m.k) + (m.state === 'throw' ? 0 : 0); p.pos.z = z; p.pos.y = roofY(z);
      if (m.state === 'down' && m.k === 0) { m.state = 'hidden'; p.root.visible = false; if (m.tile) m.tile.visible = false; m.tile = null; continue; }
      const T = this.aim(m.i); if (T) p.face(T.x, T.z, dt, 5);
      if (m.state === 'up' && m.k === 1) { m.state = 'idle'; p.play(m.i === 1 ? 'Taunt' : 'Fists', { fade: 0.3 }); }
      if (m.state === 'idle') { m.wait -= dt; if (m.wait <= 0 && this.on && T) { m.state = 'throw'; m.thrown = false; p.play('Throw', { once: true, fade: 0.2, speed: 1.05 }); m.tile = this.pool.find((x) => !x.visible) ?? null; if (m.tile) m.tile.visible = true; } }
      p.update(dt); p.root.updateMatrixWorld(true);
      if (m.state === 'throw') {
        const hand = p.bones.rHand.getWorldPosition(_v); if (m.tile) { m.tile.position.copy(hand); m.tile.quaternion.copy(p.bones.rHand.getWorldQuaternion(new THREE.Quaternion())); }
        if (!m.thrown && p.clipT > 0.525) { m.thrown = true; if (m.tile) m.tile.visible = false; m.tile = null; if (T) this.throwFrom(hand.clone(), T); }
        if (p.clipT > 0.96) { m.state = 'idle'; m.wait = (this.pace ?? 3) * (0.7 + Math.random() * 0.6); p.play(Math.random() < 0.5 ? 'Taunt' : 'Fists', { fade: 0.35 }); }
      }
    }
    for (const o of this.tiles) {
      o.t += dt; o.v.y -= G * dt; o.p.addScaledVector(o.v, dt); o.q.position.copy(o.p); o.q.rotation.x += o.r.x * dt; o.q.rotation.y += o.r.y * dt; o.q.rotation.z += o.r.z * dt;
      const g = groundHeightAt(o.p.x, o.p.z, o.p.y), hit = o.v.y < 0 && this.hit(o.p, o.v);
      if (hit || o.p.y <= g + 0.03 || o.t > 5) { o.dead = true; o.q.visible = false; tileSmash(o.p); if (!hit) sfx.tileConcrete?.(o.p); }
    }
    this.tiles = this.tiles.filter((o) => !o.dead);
    if (this.gasT >= 0 && this.gasT < 26) {
      const was = this.gasT; this.gasT += dt; if (Math.floor(was * 9) !== Math.floor(this.gasT * 9) && this.gasT < 20) { const k = Math.min(1, this.gasT / 5); puff(_v.copy(this.gasAt).add(V((Math.random() - 0.5) * 7 * k, 0.2, (Math.random() - 0.5) * 2 * k)), V(0.3, 0.55, 0.15), '#d9dcd8', 0.6 + k * 0.9, 3.6, 2.6, 0.42); }
      if (this.gasT > 1.6 && this.on) { this.stop(); sfx.cough?.(this.gasAt); } if (Math.floor(was / 0.8) !== Math.floor(this.gasT / 0.8) && this.gasT < 5) sfx.cough?.(this.gasAt);
    }
  }
  get flying() { return this.tiles.length; }
}

/** The men before block C at the end of the level: they stand across the yard, shout and throw a few times, and when the shields keep coming they back off into the fog. */
const YARD = [['gejza', 42.6, -5.5], ['marek', 45.2, -7.2], ['lajos', 47.6, -5.2], ['dezo', 50.3, -7.6], ['karol', 40.2, -8.2], ['juraj', 53.0, -6.0]];
export class Yard {
  constructor(roof) {
    this.men = []; this.on = false; this.roof = roof; this.throwing = false;
    this.ready = fetch('models/crowd/roster.json').then((r) => r.json()).then((d) => Promise.all(YARD.map(async ([id, x, z], i) => {
      const p = new Person(await loadBody(d.chars.find((c) => c.id === id))); p.pos.set(x, groundHeightAt(x, z, 0), z); p.root.visible = false; scene.add(p.root); this.men.push({ p, i, x, z, wait: 1 + i * 0.8, act: '' });
    }))).catch((e) => console.warn('yard', e));
  }
  start() { this.on = true; for (const m of this.men) { m.p.root.visible = true; m.p.play(['Idle', 'Fists', 'Taunt'][m.i % 3], { at: m.i * 0.13 }); } }
  leave() { this.gone = 0; this.throwing = false; }
  update(dt, at) {
    if (!this.on) return; if (this.gone != null) this.gone += dt;
    for (const m of this.men) {
      const p = m.p; if (!p.root.visible) continue;
      if (this.gone != null && this.gone > m.i * 0.7) {
        const bx = m.x + (47 - m.x) * 0.25;
        if (this.gone < m.i * 0.7 + 2.4) { p.face(at.x, at.z, dt, 5); if (m.act !== 'back') { m.act = 'back'; p.play('BackOff', { fade: 0.35 }); } }
        else if (p.walkTo(bx, -46 - m.i * 1.3, dt, m.i % 2 ? 3.2 : 1.5) || p.pos.z < -44) { p.root.visible = false; continue; }
      } else {
        p.face(at.x, at.z, dt, 5); m.wait -= dt;
        if (m.act === 'throw') { if (!m.let && p.clipT > 0.525) { m.let = true; const to = V(at.x + (m.i - 2.5) * 0.45, 1.5, at.z); this.roof.throwFrom(p.bones.rHand.getWorldPosition(V()), to, 1.35); } if (p.clipT > 0.96) { m.act = ''; m.wait = 2 + Math.random() * 2.5; p.play('Taunt', { fade: 0.35 }); } }
        else if (m.wait <= 0) { if (this.throwing) { m.act = 'throw'; m.let = false; p.play('Throw', { once: true, fade: 0.2 }); } else { m.wait = 2.5 + Math.random() * 3; p.play(['Taunt', 'Fists', 'Idle'][Math.floor(Math.random() * 3)], { fade: 0.4 }); } if (Math.random() < 0.7) sfx.crowdGasp?.(p.pos); }
      }
      p.pos.y = groundHeightAt(p.pos.x, p.pos.z, p.pos.y); p.update(dt);
    }
  }
}
