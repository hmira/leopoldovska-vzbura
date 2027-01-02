// Leopoldovská vzbura — Kapitola 7: the player's section. The game's officer (src/officer.js) in the dress of the footage: olive
// steel helmets and overcoats, a field cap, a pale-handled sledge slung across a back; in the hands a pick, a crowbar, a
// length of timber, a shield and baton. Each man walks on the house's own nav grid and does one job at a time.
import { THREE, scene, CFG, clamp, damp, lerp, smooth, UP, wrapAngle, turnBody } from './core.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { loadFaces, faceTalk } from './squad_faces.js';
import { voiceHooks } from './voice.js';
import { Officer, setTemplate, addKicks, solveArm, orientHand, facesReady, blow, BLOW } from './officer.js';
import { dress, KITS } from './squad_gear.js';
import { officerDetail } from './lod.js';
import { bump } from './steps.js';
import { V, M, metreUV, findPath, walkable, collide, rnd } from './chodby_build.js';
import { sfx } from './audio.js';
import { easeJumps } from './nosnap.js';
import { shellOf } from './body_shell.js';
import { reachRod } from './hand_rules.js';
import * as PICK from './pick_swing.js';
import { gripArm, grips, ankleGrips, straightArm, easeHand, elbowOf, fitFingers, palmUp, turnOf, elbowTurn } from './hold_man.js';

/* the fingers over the top of a shoulder: nearly flat, the thumb laid behind it */
const BARS = { Index: [0.95, 1.2, 0.75], Middle: [1.05, 1.3, 0.8], Ring: [1.1, 1.3, 0.8], Pinky: [1.15, 1.3, 0.8], Thumb: [0.35, 0.5, 0.4] };
const OVER = { Index: [0.4, 0.42, 0.25], Middle: [0.45, 0.45, 0.25], Ring: [0.45, 0.45, 0.25], Pinky: [0.42, 0.42, 0.25], Thumb: [0.02, 0.05, 0.05] };
/** Where whoever leads him walks: behind him, half a step to his right, so that both hands reach without a stretch. */
export const leadSpot = (m, back = 0.53, right = 0.19) => { const a = m.p.yaw, x = Math.sin(a), z = Math.cos(a); return { x: m.pos.x - x * back - z * right, z: m.pos.z - z * back + x * right }; };

export async function loadOfficerTemplate(progress) {
  const L = new GLTFLoader(); L.setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'));
  const tl = new THREE.TextureLoader(), tex = (f, srgb) => tl.loadAsync('models/' + f).then((t) => { t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
  const model = (async () => {
    const head = await (await fetch('models/Officer.glb.json')).json(), rest = await Promise.all((head.parts || []).map(async (p) => (await (await fetch('models/' + p)).json()).glb));
    return L.parseAsync(Uint8Array.from(atob(head.glb + rest.join('')), (c) => c.charCodeAt(0)).buffer, '');
  })();
  const [gltf, color, normal, orm, faces, kicks] = await Promise.all([model, tex('officer_color.jpg', true), tex('officer_normal.jpg'), tex('officer_orm.jpg'), facesReady, fetch('models/kicks.json').then((r) => r.json()).catch(() => null), loadFaces()]);
  setTemplate(gltf, { color, normal, orm, zA: null, zB: null, faces }); if (kicks) addKicks(kicks); progress?.();
}

/* ───────────── The tools ───────────── */
const mesh = (g, mat, geo, x = 0, y = 0, z = 0, r) => { const m = new THREE.Mesh(metreUV(geo, mat), M[mat]); m.position.set(x, y, z); if (r) m.rotation.set(...r); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
/* every tool lies along +Y: y = 0 the end held, the working end up; +Z the way the blow goes */
export const TOOLS = {
  pick() {
    const g = new THREE.Group(); mesh(g, 'woodPale', new THREE.CylinderGeometry(0.0185, 0.0165, 0.92, 12), 0, 0.46, 0);
    const c = new THREE.CatmullRomCurve3([V(0, 0.8, 0.29), V(0, 0.885, 0.13), V(0, 0.905, 0), V(0, 0.885, -0.13), V(0, 0.81, -0.26)]), h = new THREE.TubeGeometry(c, 28, 0.019, 8), p = h.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i), k = clamp(1.25 - Math.abs(z) * 3.7, 0.2, 1); const cy = 0.905 - 1.35 * z * z; p.setX(i, p.getX(i) * k * (z < -0.12 ? 1.9 : 1)); p.setY(i, cy + (p.getY(i) - cy) * k); } h.computeVertexNormals(); mesh(g, 'iron', h);
    mesh(g, 'iron', new THREE.BoxGeometry(0.05, 0.07, 0.06), 0, 0.9, 0); return g;
  },
  bar() {
    const g = new THREE.Group(); mesh(g, 'iron', new THREE.CylinderGeometry(0.0135, 0.0135, 1.18, 8), 0, 0.59, 0); mesh(g, 'iron', new THREE.BoxGeometry(0.036, 0.13, 0.011), 0, 1.23, 0.012, [0.28, 0, 0]);
    const hook = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0.01, 0), V(0, -0.05, 0.01), V(0, -0.08, 0.05), V(0, -0.055, 0.1)]), 14, 0.013, 8); mesh(g, 'iron', hook); return g;
  },
  beam() { const g = new THREE.Group(); mesh(g, 'wood', new THREE.BoxGeometry(0.075, 1.75, 0.1), 0, 0.875, 0); return g; },
  baton() { const g = new THREE.Group(); mesh(g, 'black', new THREE.CapsuleGeometry(0.0165, 0.56, 6, 14), 0, 0.29, 0); mesh(g, 'black', new THREE.TorusGeometry(0.019, 0.004, 8, 16), 0, 0.11, 0, [Math.PI / 2, 0, 0]); return g; },
  sledge() { const g = new THREE.Group(); mesh(g, 'woodPale', new THREE.CylinderGeometry(0.017, 0.021, 0.86, 12), 0, 0.43, 0); mesh(g, 'woodPale', new THREE.SphereGeometry(0.037, 14, 10).scale(1, 1.35, 0.8), 0, 0.88, 0); mesh(g, 'iron', new THREE.BoxGeometry(0.06, 0.06, 0.17), 0, 0.02, 0); return g; },
};

const KIT = { pick: KITS.crewPick, cap: KITS.crewCap, beam: KITS.crewBeam, shield: KITS.shield, shield2: KITS.shield2, riot: KITS.riot };       // src/squad_gear.js

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
function turn(bone, axis, a) { bone.getWorldQuaternion(_q); _q2.setFromAxisAngle(axis, a).multiply(_q); bone.parent.getWorldQuaternion(_q3); bone.quaternion.copy(_q3.invert().multiply(_q2)); bone.updateMatrixWorld(true); }

voiceHooks.add(faceTalk);

export class Mate {
  constructor(name, kit, tool, x, z) {
    const o = this.o = new Officer({ name, variant: 'mate', pos: V(0, 0, 0), yaw: 0 }); this.name = name; this.kit = kit; this.spare = [];
    dress(o, KIT[kit]);
    if (kit === 'pick' || kit === 'cap' || tool === 'bar') {
      // what hangs across his back touches him in two places, wherever he bends: by a shoulder blade and at the belt on the other side (hung on the chest alone it stood 20 cm off his back when he knelt over a man)
      o.root.updateMatrixWorld(true); const back = (x, y) => { let z = 0; const v = V(); o.root.traverse((m) => { if (!m.isSkinnedMesh || !m.visible) return; const P = m.geometry.attributes.position; for (let i = 0; i < P.count; i += 2) { m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld); if (Math.abs(v.x - x) < 0.06 && Math.abs(v.y - y) < 0.06) z = Math.min(z, v.z); } }); return V(x, y, z - 0.022); };
      const across = (k) => ({ up: o.rig.spine[2], low: o.rig.hips, a: o.rig.spine[2].worldToLocal(back(0.09 * k * o.size, 1.4 * o.size)), b: o.rig.hips.worldToLocal(back(-0.13 * k * o.size, 1.02 * o.size)) });
      this.straps = across(-1); if (kit === 'pick') { const s = TOOLS.sledge(); o.root.add(s); this.slung = { s, ...across(1) }; }        // the sledge, its pale handle up over the shoulder (footage)
    }
    o.rifle.visible = false; o.flash.visible = false;
    this.setTool(kit.startsWith('shield') ? null : tool); if (kit.startsWith('shield')) this.kit = 'shield';
    o.pos.set(x, 0, z); o.yaw = Math.PI; this.goal = null; this.path = null; this.repath = 0; this.look = null; this.job = null; this.jobT = 0; this.raise = 0; this.raiseV = 0; this.wantRaise = 0; this.speed = 1; this.phase = rnd() * 2;
    o.onStep = (m, hs) => sfx.step(m.pos, false, hs > 3 ? 1.2 : 0.9, 'stone');
  }
  get pos() { return this.o.pos; }
  /** What he holds goes on from where it is now, whatever he is to do with it next. */
  keepTool() { if (this.tool?.visible) { this.o.root.updateMatrixWorld(true); this.swap = { t: 0, p: this.o.root.worldToLocal(this.tool.position.clone()), q: this.o.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(this.tool.quaternion) }; } }
  setTool(kind) {
    if (kind) this.keepTool();          // (the new one starts where the old one was)
    this.spare = this.spare.filter((S) => S.kind !== kind || void S.s.removeFromParent()); if (this.tool) scene.remove(this.tool); this.kind = kind; this.tool = kind ? TOOLS[kind]() : null; if (this.tool) { scene.add(this.tool); this.o.carry = 'tool'; } }
  /** He puts the thing he has away (never drops it) and takes the other: a long tool goes across his back and stays there, the baton to his belt, a prop
      is laid on the floor. What he has put away before he takes from where it hangs. */
  change(kind) {
    if (this.kind === kind) return; const old = this.tool, was = this.kind; this.tool = null; let from = this.place(kind);
    const i = this.spare.findIndex((S) => S.kind === kind); if (i >= 0) { const [S] = this.spare.splice(i, 1); from = { p: S.s.position.clone(), q: S.s.quaternion.clone() }; S.s.removeFromParent(); }
    if (old) this.putAway(old, was);
    this.setTool(kind); this.easeT = 0.7; this.swap = { t: 0, T: kind === 'beam' ? 0.6 : 0.4, ...from };
  }
  putAway(g, kind) {
    if (!this.o.root.visible) { scene.remove(g); return; } g.visible = true; this.o.root.updateMatrixWorld(true);
    if (kind === 'beam') { const e = new THREE.Euler(Math.PI / 2, 0, -this.o.yaw, 'XYZ'); this.laid = { g, t: 0, p: g.position.clone(), q: g.quaternion.clone(), to: this.o.root.localToWorld(V(-0.42, 0, -0.5)).setY(0.055), tq: new THREE.Quaternion().setFromEuler(e) }; return; }
    this.o.root.attach(g); this.spare.push({ s: g, kind, t: 0, p: g.position.clone(), q: g.quaternion.clone() });
  }
  /** What he has along from the start but not in his hands: across his back. */
  pack(kind) { const g = TOOLS[kind](); g.visible = true; this.o.root.add(g); const p = this.place(kind); g.position.copy(p.p); g.quaternion.copy(p.q); this.spare.push({ s: g, kind, t: 1, p: p.p, q: p.q }); return this; }
  /** Where what he does not hold is, in his own frame: the baton hangs from the belt, a long tool is over his shoulder, a prop lies on the floor. */
  place(kind) { const a = { baton: [-0.24, 0.86, 0.02, -2.9], beam: [-0.25, 0.12, 0.45, -1.4] }[kind] || [-0.16, 1.05, -0.2, 0.15]; return { p: V(a[0], a[1], a[2]), q: new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), a[3]) }; }
  /** He needs both hands: what he held goes to its place first (it was gone from one picture to the next), and comes back from there. */
  stow(dt) {
    const T = this.tool; if (!T) return; const root = this.o.root, rq = root.getWorldQuaternion(new THREE.Quaternion());
    if (!this.away) this.away = { t: T.visible ? 0 : 1, p: root.worldToLocal(T.position.clone()), q: rq.clone().invert().multiply(T.quaternion) };
    const A = this.away, to = this.place(this.kind); A.t = Math.min(1, A.t + dt / 0.38); if (A.t >= 1) { T.visible = false; return; }
    const k = smooth(A.t); T.position.copy(root.localToWorld(A.p.clone().lerp(to.p, k))); T.quaternion.copy(rq.multiply(A.q.clone().slerp(to.q, k))); T.visible = root.visible;
  }
  /** Throw something with the free hand: the tool hangs from the wrist meanwhile. */
  toss(can, fn, yaw) { this.o.yaw = yaw; this.tossing = 1.0; return this.o.toss(can, fn); }
  /** Walk (or run) to a spot, then face `look`. */
  go(x, z, look = null, run = false) { if (this.job && this.kind !== 'baton') this.keepTool(); this.goal = { x, z }; this.look = look; this.run = run; this.path = null; this.repath = 0; this.job = null; this.next = null; }
  /** Walk there and only then start to work: nobody swings from the other end of the corridor. */
  goWork(x, z, look, job, run = true) { this.go(x, z, look, run); this.next = job; this.nextT = 0; }
  get there() { return !this.goal || Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z) < 0.35; }
  /** Work: { kind: 'pick' | 'pry' | 'pull', at: world point, every, hit() } */
  work(j) { this.aim = null; if (this.job && !j && this.kind !== 'baton') this.keepTool(); this.job = j; this.jobT = j?.offset || 0; this.jobHit = false; }
  /** Done with the man's clothes (or called away): what he was just holding is put away. */
  endFrisk() { this.frisk = this.kneeTo = null; if (this.find) { this.find.g.removeFromParent(); this.find = null; } }
  update(dt, others, cam, live = true) {
    const o = this.o, wish = V(); if (this.frisk && (!this.busyWith || !this.hands)) this.endFrisk();
    if (this.next && this.goal && live) { const d = Math.hypot(this.goal.x - o.pos.x, this.goal.z - o.pos.z); if (d < 1) this.nextT += dt; if (d < clamp(0.12 + (this.nextT - 1.2) * 0.2, 0.12, 0.75)) {          // (only the time he is held up right there counts: whoever ran from afar began half a metre short of the door)
      const j = this.next; this.next = null; this.goal = null; this.work(j); } }
    if (this.goal && live) {
      const d = Math.hypot(this.goal.x - o.pos.x, this.goal.z - o.pos.z);
      if (d > (this.arrived ? 0.4 : 0.12)) {
        this.arrived = false; this.repath -= dt;
        if (walkable(o.pos.x, o.pos.z, this.goal.x, this.goal.z)) this.path = [[this.goal.x, this.goal.z]]; else if (!this.path || this.repath <= 0) { this.path = findPath(o.pos.x, o.pos.z, this.goal.x, this.goal.z); this.repath = 0.8 + rnd() * 0.3; }
        if (this.path?.length) { while (this.path.length > 1 && Math.hypot(this.path[0][0] - o.pos.x, this.path[0][1] - o.pos.z) < 0.45) this.path.shift(); let [x, z] = this.path[0]; const by = Mate.skirt?.(o.pos, x, z, this.lift); if (by) { x = by.x; z = by.z; } wish.set(x - o.pos.x, 0, z - o.pos.z); const l = wish.length(); if (l > 1e-3) wish.multiplyScalar(Math.min(1, l / 0.7) / l); }
      } else this.arrived = true;
      this.runs = this.run ? d > 1.4 : d > 6;
    }
    // at the wall he steps to where the next blow reaches from, while the pick is up (from the wrong place the pick would have had to fly out of his hands)
    const dig = live && !this.goal && this.job?.kind === 'pick' && this.job.into ? this.job : null; if (dig) { const q = PICK.stand(this.aim || dig.at, dig.into), T = dig.every || 1.7, k = this.busy > 0.5 ? PICK.raised((this.jobT % T) / T) : 1, dx = q.x - o.pos.x, dz = q.z - o.pos.z, d = Math.hypot(dx, dz); this.stepping = d > (this.stepping ? 0.025 : 0.07) && k > 0.25; if (this.stepping) wish.set(dx, 0, dz).multiplyScalar(Math.min(0.5, d * 3.5) / d); }
    if (live && !this.arrived) for (const p of others) { if (p === o.pos || p === this.with) continue; const dx = o.pos.x - p.x, dz = o.pos.z - p.z, d = Math.hypot(dx, dz); if (d < 0.75 && d > 0.01) wish.add(V(dx / d - dz / d * 0.4, 0, dz / d + dx / d * 0.4).multiplyScalar((0.75 - d) * 2)); }
    if (wish.length() > 1) wish.normalize();
    // from his knees he gets up first and only then goes (he glided off kneeling)
    this.rising = live && !this.pull && !this.held && (o.kneelK || 0) > 0.28 && (!this.crouch || !!this.goal && Math.hypot(this.goal.x - o.pos.x, this.goal.z - o.pos.z) > (this.rising ? 0.5 : 0.8) || !!this.pressM && this.pressM !== this.busyWith); if (this.rising) wish.set(0, 0, 0);
    const sp = (this.runs ? CFG.run * 0.98 : CFG.walk * 1.25) * this.speed, k = Math.min(1, 10 * dt); o.vel.x += (wish.x * sp - o.vel.x) * k; o.vel.z += (wish.z * sp - o.vel.z) * k; o.vel.y = 0;
    // leading a man: once he has hold of him the two walk as one, he does not follow him with a goal of his own
    const E = live && this.escort; if (E) { const q = leadSpot(E), d = Math.hypot(q.x - o.pos.x, q.z - o.pos.z), v = (this.escV ||= V()); if (this.escAt && dt > 0) v.lerp(V((E.pos.x - this.escAt.x) / dt, 0, (E.pos.z - this.escAt.z) / dt), Math.min(1, 12 * dt)); (this.escAt ||= V()).copy(E.pos); this.held = d < (this.held ? 0.6 : 0.3); if (this.held) { this.arrived = true; this.runs = false; o.vel.x = v.x + (q.x - o.pos.x) * 7; o.vel.z = v.z + (q.z - o.pos.z) * 7; this.look = { x: o.pos.x + Math.sin(E.p.yaw) * 3, z: o.pos.z + Math.cos(E.p.yaw) * 3 }; } } else { this.held = false; this.escAt = null; }
    if (live && this.pull) { o.vel.x = this.pull.x; o.vel.z = this.pull.z; this.runs = false; }          // dragging a man: the two move as one
    o.pos.x += o.vel.x * dt; o.pos.z += o.vel.z * dt; const goX = o.pos.x, goZ = o.pos.z; collide(o.pos, 0.3); bump(o.vel, goX, goZ, o.pos, dt); o.pos.y = 0; o.onGround = true; o.sprinting = this.runs && wish.length() > 0.5;
    const moving = !dig && Math.hypot(o.vel.x, o.vel.z) > 0.5, t = (this.job?.kind === 'pick' && this.aim) || this.job?.at || this.look;
    const want = moving && !this.held && !this.pull && !(this.kit === 'shield' && t) ? Math.atan2(o.vel.x, o.vel.z) : dig ? Math.atan2(dig.into.x, dig.into.z) + 0.12 : t ? Math.atan2(t.x - o.pos.x, t.z - o.pos.z) : o.yaw;
    turnBody(o, this.rising ? o.yaw : want, 9, dt, 6.5, 40);
    o.crouch = !!this.crouch && !this.rising; o.kneel = !!(o.crouch && (this.busyWith || this.aid)); o.stoop = !!this.stoop; { const to = this.swingIn > 0 || (this.swingT >= 0 && this.swingT < BLOW.hit) ? Math.max(1, this.wantRaise) : this.wantRaise, W = 9.5, x = this.raise - to, n = (this.raiseV || 0) + W * x, e = Math.exp(-W * dt); this.raiseV = ((this.raiseV || 0) - W * n * dt) * e; this.raise = clamp(to + (x + n * dt) * e, 0, 1); } o.guard = damp(o.guard ?? 0, this.guard ? 1 : 0, 6, dt);
    if (this.swingIn > 0 && (this.swingIn -= dt) <= 0) this.swingT = 0;
    if (this.swingT >= 0) { this.swingT += dt / BLOW.T; o.swing = clamp(this.swingT, 0, 1); if (this.swingT > 1) this.swingT = -1; } else o.swing = 0;
    const dist = cam ? cam.distanceTo(o.pos) : 5; officerDetail(o, dist); o.setShadow(dist < 9);
    o.tickToss(dt); o.animate(dt); o.pose(dt); o.rifle.visible = false; if (o.kneelK > 0.02 || this.pressK > 0.01) this.kneeHold(dt); this.kneeWalk(dt);
    if (this.kit === 'shield') this.o.ready = !this.calm;
    if (this.tossing > 0) this.tossing -= dt; const post = () => this.kit !== 'shield' && !(this.gripK > 0.02 || this.held || this.haul) && this.smoothArms(dt); if (this.hands && this.kit !== 'shield') { this.stow(dt); this.cuffHands(dt); post(); this.showFind(); } else if (this.easeUp(dt), this.tool) { if (this.away && !(this.outK > 0.5)) { this.away = null; this.swap = { t: 0, T: 0.4, ...this.place(this.kind) }; } this.tool.visible = this.o.root.visible && !(this.outK > 0.5) && !(this.tossing > 0 && this.kind === 'beam'); const rh = this.o.rig.rHand; if (!(this.tossing > 0)) { this.gripDt = dt; this.arms(dt, live); this.leadHand(dt); this.takeHand(dt); post(); this.seat(); rh.updateWorldMatrix(true, false); const q = rh.getWorldQuaternion(new THREE.Quaternion()).invert(); this.inHand = { p: this.tool.position.clone().sub(rh.getWorldPosition(V())).applyQuaternion(q), q: q.multiply(this.tool.quaternion) }; }
      else if (this.inHand) { this.o.holdBar('Right'); rh.updateWorldMatrix(true, false); const q = rh.getWorldQuaternion(new THREE.Quaternion()), w = new THREE.Quaternion(); this.tool.position.copy(this.inHand.p).applyQuaternion(q).add(rh.getWorldPosition(V())); this.tool.quaternion.copy(w.copy(q).multiply(this.inHand.q)); this.keepTool(); }          // (he throws with the left hand: what he has in the right one stays there)
      // a handle across the lens hides the whole picture: such a tool is not drawn
      if (cam && this.tool.visible) { const q = V(0, 1, 0).applyQuaternion(this.tool.quaternion), r = cam.clone().sub(this.tool.position), l = clamp(r.dot(q), -0.2, 1.8); this.nearLens = r.addScaledVector(q, -l).lengthSq() < (this.nearLens ? 0.26 : 0.16); if (this.nearLens) this.tool.visible = false; }/* (under 40 cm only: from 87 cm on it blinked in and out in plain view) */ }
    this.hang(dt);
  }
  /** What hangs across his back (the sledge, the tool he has put away) lies on it as he stands now. */
  hang(dt = 0) {
    const root = this.o.root, inv = root.getWorldQuaternion(_q).invert().clone();
    /* off: how far the end of the tool is below the belt, out: how far off the back, side: its head lies flat across the back, end: upside down */
    const lay = (S, g, off, out0 = 0, flat = false) => {
      const a = S.up.localToWorld(S.a.clone()), b = S.low.localToWorld(S.b.clone()), y = a.sub(b).normalize(), out = V(-Math.sin(this.o.yaw), 0, -Math.cos(this.o.yaw)); out.addScaledVector(y, -out.dot(y)).normalize(); b.addScaledVector(out, out0);
      const p = root.worldToLocal(b.addScaledVector(y, off)); if (flat) y.negate(); const z = flat ? V().crossVectors(out, y) : out, x = V().crossVectors(y, z); g.p = p; g.q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).premultiply(inv);
    };
    if (this.slung) { const g = {}; lay(this.slung, g, -0.1); this.slung.s.position.copy(g.p); this.slung.s.quaternion.copy(g.q); this.slung.s.updateMatrixWorld(true); }
    for (const S of this.spare) {
      const g = {}; if (S.kind !== 'baton' && this.straps) { const pick = S.kind === 'pick'; lay(this.straps, g, pick ? 0.78 : -0.36, this.slung ? 0.045 : 0.01, pick); } else Object.assign(g, this.place(S.kind));          // (the pick head down, flat across the small of his back, the handle up)
      S.t = Math.min(1, S.t + dt / 0.45); const k = smooth(S.t); S.s.position.lerpVectors(S.p, g.p, k); if (k < 1) S.s.position.z -= 0.18 * Math.sin(Math.PI * k); S.s.quaternion.copy(S.q).slerp(g.q, k); S.s.updateMatrixWorld(true);
    }
    const L = this.laid; if (L) { L.t = Math.min(1, L.t + dt / 0.7); const k = smooth(L.t); L.g.position.lerpVectors(L.p, L.to, k); L.g.quaternion.copy(L.q).slerp(L.tq, k); if (L.t >= 1) { this.laid = null; sfx.barricade?.(L.to, 0.25); } }
  }
  /** Both hands on the man he leads (this.held) or drags (this.haul): the right one on his shoulder, the left one on the cuffs. Called when the man has
      taken his pose of this frame. The hands do not move on him; he leans to him as much as the arms are short. */
  holdMan(dt) {
    const m = this.held ? this.escort : this.haul; this.gripK = damp(this.gripK || 0, m ? 1 : 0, m ? 6 : 8, dt); if (m) { if (this.gripM !== m || this.gripK < 0.05) { const a = m.p.yaw; this.gripL = !this.held && !this.drag && (this.o.pos.x - m.pos.x) * -Math.cos(a) + (this.o.pos.z - m.pos.z) * Math.sin(a) < -0.15; } this.gripM = m; } if (this.gripK < 0.02 || !this.gripM) { if (this.gripM?.bind && this.gripM.bind.by === this) this.gripM.bind.lift = 0; this.gripM = null; this.gripLean = this.gripTurn = 0; return; }
    const o = this.o, rig = o.rig, ank = (this.gripAnk = m ? !!this.drag : this.gripAnk), g = ank ? ankleGrips(this.gripM) : grips(this.gripM, this.gripL), w = smooth(this.gripK), F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), L = V(F.z, 0, -F.x); if (this.gripM.bind && !ank) { const b = this.gripM.bind; if (m) b.by = this; if (b.by === this) b.lift = m ? 1 : 0; } if (this.tool && w > 0.25) this.tool.visible = false;
    const lean = (this.gripLean || 0) * w, tw = (this.gripTurn || 0) * w; for (const sp of rig.spine) { turn(sp, L, lean / 3); turn(sp, UP, tw / 3); } if (rig.head) { turn(rig.head, UP, -tw); turn(rig.head, L, -lean * 0.8); } o.root.updateMatrixWorld(true); const far = {};
    const lf = !ank && this.gripL; for (const [S, h] of lf ? [['Left', g.S], ['Right', g.C]] : [['Right', g.S], ['Left', g.C]]) {          // (from his left side the left hand has the shoulder, the right one the cuffs: the arms do not cross)
      const arm = S === 'Right' ? [rig.rArm, rig.rFore, rig.rHand, rig.rA, rig.rB] : [rig.lArm, rig.lFore, rig.lHand, rig.lA, rig.lB], fist = ank || S === (lf ? 'Right' : 'Left'), palm = h.n.clone().negate(), sh = arm[0].getWorldPosition(V());
      const to = h.p.clone().addScaledVector(h.f, -o.handLen[S] * (fist ? 0.94 : 0.85)).addScaledVector(h.n, fist ? 0.032 : 0.027); far[S] = sh.distanceTo(to) - (arm[3] + arm[4]) * 0.94;
      const A = straightArm(to, h.f.clone().negate(), sh, arm[3], arm[4], 0.35, UP.clone().negate()), was = arm[2].getWorldPosition(V()), q0 = arm[2].getWorldQuaternion(new THREE.Quaternion()); this['bend' + S] = A.bend; void was; void q0;
      const e = gripArm(o, S, { p: h.p, f: h.f, palm, h: o.handLen[S] * (fist ? 0.94 : 0.85), off: fist ? 0.032 : 0.027, hint: ank ? A.E.clone().sub(sh) : (S === 'Right') !== lf ? L.clone().multiplyScalar(lf ? 0.4 : -0.4).addScaledVector(UP, -1) : L.clone().multiplyScalar(lf ? -0.5 : 0.5).addScaledVector(UP, -1), k: w, lim: 0.42 }); if (e > 0.02) o.wrap(S, fist ? BARS : OVER, 1);
    }
    this.gripLean = clamp((this.gripLean || 0) + clamp(Math.max(far.Right, far.Left), ank ? -0.12 : -0.03, 0.2) * 14 * dt, ank ? -0.35 : 0, ank ? 0.3 : 0.4); this.gripTurn = clamp((this.gripTurn || 0) + clamp(far.Right - far.Left, -0.1, 0.1) * 6 * dt, -0.15, 0.3); this.gripFar = far; this.smoothArms(dt); this.hang();          // the shoulder that is short comes forward first, then the whole back
  }
  /** The hand does not turn on the wrist: half of its turn belongs to the forearm (or the cuff is pinched like a sweet's wrapper). */
  shareTwist() {
    const r = this.o.rig; for (const [F, H] of [[r.lFore, r.lHand], [r.rFore, r.rHand]]) { if (H.userData.rest) continue; /* (orientHand has already shared it out) */ const q = H.quaternion, w = 2 * Math.atan2(q.y, q.w), a = Math.atan2(Math.sin(w), Math.cos(w)) * 0.55; if (Math.abs(a) < 0.03) continue; _q.setFromAxisAngle(UP, a); F.quaternion.multiply(_q); H.quaternion.premultiply(_q.invert()); F.updateMatrixWorld(true); }
  }
  /** His arms go over from one thing to the next (a man's wrists, a man's arm, the baton) without a jump. */
  smoothArms(dt) { this.shareTwist(); const r = this.o.rig, on = !!(this.hands || this.holdK > 0.02 || this.takeK > 0.02 || this.gripK > 0.02 || this.lift || this.easeT > 0); this.easeT = this.hands || this.hold || this.lift ? 0.6 : Math.max(0, (this.easeT || 0) - dt); (this.ease ||= easeJumps([r.lArm, r.lFore, r.lHand, r.rArm, r.rFore, r.rHand], { T: 0.4 }))(dt, !on);
    // with a tool in the hands (a blow too) only what no arm can do is taken up: over 35 degrees in a sixtieth (a blow has 15–25), a two-handed tool at work over 14–22
    (this.ease2 ||= easeJumps([r.lArm, r.lFore, r.lHand, r.rArm, r.rFore, r.rHand], { T: 0.22, top: 35 / 57.3, free: 35 / 57.3 }))(dt, on || !this.tool || this.o.swing > 0 || this.kind !== 'baton'); (this.ease3 ||= easeJumps([r.lArm, r.lFore, r.lHand, r.rArm, r.rFore, r.rHand], { T: 0.3, top: 22 / 57.3, free: 14 / 57.3 }))(dt, on || !this.tool || this.o.swing > 0 || this.kind === 'baton' || (this.kind === 'pick' && !!this.job && this.actK > 0.97)); }          // (not in the strokes of the pick: the hand would leave the handle)
  /** How far his right foot is ahead of the left one (m): the left arm swings with it. */
  footLead(F) {
    if (!this.feet) { this.feet = {}; this.o.root.traverse((b) => { const m = b.isBone && /(Left|Right)Foot$/.exec(b.name); if (m) this.feet[m[1]] ??= b; }); }
    const { Left, Right } = this.feet; return Left && Right ? clamp(Right.getWorldPosition(V()).sub(Left.getWorldPosition(V())).dot(F), -0.6, 0.6) * clamp(Math.hypot(this.o.vel.x, this.o.vel.z) / 1.2, 0, 1) : 0;
  }
  /** Down beside a man he puts his weight on him: the knee nearer to the man's feet lies on the back of his thigh, below the seat (off the cuffs, the belt and
      the pockets), the other one on the floor by his side. kneeA: which way round the thigh, as near to
      himself as it holds: over the middle of the leg he was drawn onto the man and his forearms into his own belly. The knee comes down on him from above; the pelvis goes where both knees let it. */
  kneeHold(dt) {
    const o = this.o, m = this.busyWith && !this.drag && !this.rising && !this.frisk && (!this.pressM || this.pressM === this.busyWith) ? this.busyWith : null, F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), L = V(F.z, 0, -F.x); /* (the knee stays with the man it is on until it is off him: given the next one, three metres away, his leg and pelvis were drawn there) */ let want = m && o.kneel ? smooth(clamp(((o.kneelK || 0) - 0.42) / 0.5, 0, 1)) : 0;
    if (want > 0 && !this.pressOk) {          // not before he is square to the man and the thigh lies where a knee gets to: turned away, his leg was drawn out behind him
      const a = m.along(), c = m.across(), side = (o.pos.x - m.pos.x) * c.x + (o.pos.z - m.pos.z) * c.z > 0 ? 'R' : 'L', d = shellOf(m.p.root).fresh().at('leg' + side, 0.31, 0).p.sub(o.pos), f = d.dot(F), l = Math.abs(d.dot(L));
      if (Math.abs(a.dot(L)) > 0.93 && f > 0.06 && f < 0.5 && l < 0.6) this.pressOk = true; else want = 0;
    } else if (!(want > 0)) this.pressOk = false;
    if (want > (this.pressK || 0)) this.pressK = Math.min(want, (this.pressK || 0) + dt / 0.35); else if (this.frisk && this.pressK > 0) { const X = (this.offX ||= { k: this.pressK, t: 0 }); X.t += dt / 0.5; this.pressK = X.k * (1 - smooth(clamp(X.t, 0, 1))); } else this.pressK = damp(this.pressK || 0, want, 7, dt); if (!this.frisk) this.offX = null; if (m) this.pressM = m; if (this.pressK < 0.01 || !this.pressM) { this.pressM = this.pressAt = this.kneeA = this.pressSide = null; this.pressed = false; return; }
    const k = this.pressK, M = this.pressM, a = M.along(), c = M.across(), side = (this.pressSide ??= [(o.pos.x - M.pos.x) * c.x + (o.pos.z - M.pos.z) * c.z > 0 ? 'R' : 'L', a.dot(L) > 0 ? 1 : 0])[0], sh = shellOf(M.p.root).fresh(), q = (this.kneeA ??= [0.31, 0.27].flatMap((t) => [0, 0.3, -0.3, 0.6, -0.6].map((r) => { const h = sh.at('leg' + side, t, r), d = h.p.clone().sub(o.pos); return [t, r, h.n.y > 0.55 ? Math.max(0, d.dot(F) - 0.2) + Math.max(0, Math.abs(d.dot(L)) - 0.47) + 0.12 * (1 - h.n.y) + (0.31 - t) * 0.5 : 9]; })).sort((x, y) => x[2] - y[2])[0], sh.at('leg' + side, this.kneeA[0], this.kneeA[1])), feet = this.pressSide[1];          // (0 his left knee, 1 his right one)
    const at = q.p.clone().addScaledVector(UP, 0.062); (this.pressAt ||= at.clone()).lerp(at, 1 - Math.exp(-18 * dt)); if (k > 0.93 && !this.pressed) { this.pressed = true; M.jerk = Math.max(M.jerk || 0, 0.55); sfx.thud?.(this.pressAt); }
    o.root.updateMatrixWorld(true); const g = o.legs.map((l) => ({ l, H: l.up.getWorldPosition(V()), K: l.knee.getWorldPosition(V()), A: l.foot.getWorldPosition(V()), f: l.foot.getWorldQuaternion(new THREE.Quaternion()) }));
    const on = g[feet], off = g[1 - feet], K1 = on.K.clone().lerp(this.pressAt, k).addScaledVector(UP, 0.1 * Math.sin(Math.PI * k)), K2 = off.K.clone().addScaledVector(L, (feet ? 1 : -1) * 0.04 * k);
    const move = V(); for (let i = 0; i < 12; i++) for (const [H, K, l, w] of [[on.H, K1, on.l.A, 0.6], [off.H, K2, off.l.A, 0.5]]) { const d = K.clone().sub(H).sub(move), e = d.length() - l; move.addScaledVector(d.normalize(), e * w); }
    const hips = o.rig.hips, pp = hips.parent.getWorldQuaternion(new THREE.Quaternion()).invert(), sc = hips.parent.getWorldScale(V()); hips.position.add(move.clone().multiplyScalar(k).applyQuaternion(pp).divide(sc)); hips.updateMatrixWorld(true);
    const aim = (b, child, to) => { const p0 = b.getWorldPosition(V()), d0 = child.getWorldPosition(V()).sub(p0).normalize(), d1 = to.clone().sub(p0).normalize(); _q3.setFromUnitVectors(d0, d1); b.getWorldQuaternion(_q).premultiply(_q3); b.quaternion.copy(b.parent.getWorldQuaternion(_q2).invert().multiply(_q)); b.updateMatrixWorld(true); };
    for (const [x, K] of [[on, K1], [off, K2]]) {
      aim(x.l.up, x.l.knee, K); const kn = x.l.knee.getWorldPosition(V()), back = x.A.clone().sub(x.K); back.y = 0; back.normalize(); const y = Math.min(0.13, x.A.y + (x === on ? 0.02 : 0)) + (o.pos.y || 0) * 0, dy = kn.y - y, r = x.l.B, to = kn.clone().addScaledVector(back, Math.sqrt(Math.max(0.01, r * r - dy * dy))); to.y = y;
      aim(x.l.knee, x.l.foot, x.A.clone().lerp(to, k)); x.l.foot.quaternion.copy(x.l.foot.parent.getWorldQuaternion(_q2).invert().multiply(x.f)); x.l.foot.updateMatrixWorld(true);
    }
  }
  /** While he searches his knees stand where he put them: when he moves along the man they go one after the other, a hand's breadth or two at a time. */
  kneeWalk(dt) {
    const o = this.o, on = this.frisk && !(this.pressK > 0.03) && (o.kneelK || 0) > 0.95; this.plantK = damp(this.plantK || 0, on ? 1 : 0, 12, dt); if (!on && this.plantK < 0.02) { this.plant = this.sway = null; return; }
    o.root.updateMatrixWorld(true); const g = o.legs.map((l) => ({ l, K: l.knee.getWorldPosition(V()), A: l.foot.getWorldPosition(V()), f: l.foot.getWorldQuaternion(new THREE.Quaternion()) })), P = (this.plant ||= g.map((q) => ({ K: q.K.clone(), A: q.A.clone(), t: 1 })));
    const go = V(); if (this.kneeTo) go.subVectors(this.kneeTo, o.pos).setY(0); const left = go.length(); if (left > 0.2) go.multiplyScalar(0.2 / left); const off = P.map((p, i) => Math.hypot(p.K.x - g[i].K.x - go.x, p.K.z - g[i].K.z - go.z));          // (from where the knee should be next, or the one just set down went again)
    if (P.every((p) => p.t >= 1)) { const i = off[0] > off[1] + 0.01 ? 0 : off[1] > off[0] + 0.01 ? 1 : go.dot(g[0].K.clone().sub(g[1].K)) > 0 ? 0 : 1; if (off[i] > (left > 0.1 ? 0.12 : 0.06)) { const p = P[i]; p.t = 0; p.K0 = p.K.clone(); p.A0 = p.A.clone(); } }
    P.forEach((p, i) => { if (p.t < 1) { p.t = Math.min(1, p.t + dt / 0.24); const k = smooth(p.t), h = Math.sin(Math.PI * p.t); p.K.lerpVectors(p.K0, g[i].K.clone().add(go), k); p.A.lerpVectors(p.A0, g[i].A.clone().add(go), k); p.K.y = lerp(p.K0.y, g[i].K.y, k) + 0.05 * h; p.A.y = lerp(p.A0.y, g[i].A.y, k) + 0.025 * h; if (p.t >= 1 && Math.hypot(p.K.x - p.K0.x, p.K.z - p.K0.z) > 0.08) sfx.step?.(o.pos, false, 0.35, 'stone'); } });
    const w = smooth(this.plantK), T = g.map((q, i) => ({ ...q, K: q.K.clone().lerp(P[i].K, w), A: q.A.clone().lerp(P[i].A, w), H: q.l.up.getWorldPosition(V()) })), move = V();
    for (let n = 0; n < 12; n++) for (const q of T) { const d = q.K.clone().sub(q.H).sub(move), e = d.length() - q.l.A; move.addScaledVector(d.normalize(), e * 0.5); }
    (this.sway ||= V()).lerp(move, 1 - Math.exp(-7 * dt)); move.copy(this.sway).multiplyScalar(w);          // (the pelvis is heavy: it follows the knees, it does not jump after them)
    const hips = o.rig.hips, pp = hips.parent.getWorldQuaternion(new THREE.Quaternion()).invert(), sc = hips.parent.getWorldScale(V()); hips.position.add(move.applyQuaternion(pp).divide(sc)); hips.updateMatrixWorld(true);
    const aim = (b, child, to) => { const p0 = b.getWorldPosition(V()), d0 = child.getWorldPosition(V()).sub(p0).normalize(), d1 = to.clone().sub(p0).normalize(); _q3.setFromUnitVectors(d0, d1); b.getWorldQuaternion(_q).premultiply(_q3); b.quaternion.copy(b.parent.getWorldQuaternion(_q2).invert().multiply(_q)); b.updateMatrixWorld(true); };
    for (const q of T) { aim(q.l.up, q.l.knee, q.K); aim(q.l.knee, q.l.foot, q.A); q.l.foot.quaternion.copy(q.l.foot.parent.getWorldQuaternion(_q2).invert().multiply(q.f)); q.l.foot.updateMatrixWorld(true); }
  }
  /** What he has found: his right hand digs it out with small tugs, holds it up before his eyes, turns it, and puts it into his own pocket. */
  findHand(L, F) {
    const X = this.find; if (!X) return; const o = this.o, rig = o.rig, q = X.t, R = L.clone().negate(), st = (a, b) => smooth(clamp((q - a) / (b - a), 0, 1)), up = st(0.5, 1.05), away = st(1.75, 2.2), k = up * (1 - st(2.3, 2.75)); if (k < 0.004) return;
    const turn = 0.5 * Math.sin(Math.max(0, q - 1) * 3.6) * (1 - away), eye = (rig.head || rig.spine[2]).getWorldPosition(V()), hip = rig.hips.getWorldPosition(V());
    const p = eye.addScaledVector(F, 0.4).addScaledVector(UP, -0.2).addScaledVector(R, 0.05).lerp(hip.addScaledVector(R, 0.21).addScaledVector(F, 0.1).addScaledVector(UP, 0.02), away);
    const f = L.clone().multiplyScalar(Math.cos(turn)).addScaledVector(F, 0.45 + Math.sin(turn)).addScaledVector(UP, 0.15).normalize().lerp(UP.clone().multiplyScalar(-0.8).addScaledVector(F, 0.5), away).normalize(), palm = F.clone().negate().addScaledVector(L, 0.3).lerp(L, away); palm.addScaledVector(f, -palm.dot(f)).normalize();
    gripArm(o, 'Right', { p, f, palm, h: o.handLen.Right * 0.8, off: 0.03, hint: UP.clone().multiplyScalar(-0.8).addScaledVector(R, 0.45), k, lim: 0.5 }); if (k > 0.25) o.wrap('Right', BARS, 1);
  }
  /** The thing itself, in the fist (once the arm is where it ends up in this picture). */
  showFind() {
    const X = this.find; if (!X) return; X.g.visible = this.o.root.visible && X.t > 0.45 && X.t < 2.15; if (!X.g.visible) return; const o = this.o, H = o.rig.rHand; H.updateWorldMatrix(true, false); const q = H.getWorldQuaternion(new THREE.Quaternion()), f = V(0, 1, 0).applyQuaternion(q), n = o.palm.Right.clone().applyQuaternion(q); n.addScaledVector(f, -n.dot(f)).normalize();
    const y = V().crossVectors(f, n).normalize(); X.g.position.copy(H.getWorldPosition(V())).addScaledVector(f, o.handLen.Right * 0.8).addScaledVector(n, 0.03); X.g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, y, V().crossVectors(f, y)));
  }
  /** He lets go of the man on the floor: the back comes up while the arms go home, not in one frame. */
  easeUp(dt) {
    if (!(this.outK > 0)) return; this.outK = Math.max(0, this.outK - dt / 0.6); const o = this.o, F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), k = (this.bendK || 0) * smooth(this.outK); if (k > 1e-3) this.bendTo(k, F, V(F.z, 0, -F.x));
  }
  bendTo(kk, F, L) {
    const o = this.o, rig = o.rig;
    // from the pelvis (the thighs stay where they kneel), the back rounding a little on top of it; the head turns up again to what he does
    const lean = (0.45 + (this.leanX || 0)) * kk, legs = o.thighs ??= [o.b('LeftUpLeg'), o.b('RightUpLeg')];
    turn(rig.hips, L, lean * 0.65); for (const t of legs) turn(t, L, -lean * 0.65); for (const sp of rig.spine) turn(sp, L, lean * 0.6 / 3); if (rig.head) turn(rig.head, L, -lean * 0.4);
    // the shoulder of the hand that has farther to go comes forward: first the shoulder itself, then the chest turns after it
    const tw = (this.turnX || 0) * kk; if (Math.abs(tw) > 1e-3) { for (const sp of rig.spine) turn(sp, UP, -tw / 3); if (rig.head) turn(rig.head, UP, tw * 0.6); }
    for (const [i, n] of ['Left', 'Right'].entries()) { const c = (this.collar ||= {})[n] ??= o.b(n + 'Shoulder'), e = (this.fwdX?.[i] || 0) * kk; if (c && e > 1e-3) turn(c, UP, i ? e : -e); } o.root.updateMatrixWorld(true);
  }
  /** Kneeling over a man: bent down to him, a hand on each of his wrists (or both palms flat on him while he goes through the clothes). He bends
      only as far as his arms need: the bend comes from how far the wrists are from his shoulders. */
  cuffHands(dt) {
    const o = this.o, rig = o.rig, { W, out } = this.hands, F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), L = V(F.z, 0, -F.x), flat = this.hands.flat;
    // (not for what is behind him: still turning to the man, his arms went back round his sides for the wrists)
    const [w0, w1] = flat || W, k = this.hands.k * smooth(clamp(((w0.p.x + w1.p.x) / 2 - o.pos.x) * F.x * 3 + ((w0.p.z + w1.p.z) / 2 - o.pos.z) * F.z * 3 + (flat ? 0.6 : 0), 0, 1)), kk = k * smooth(clamp((o.kneelK ?? 1) * 1.6 - 0.5, 0, 1));
    this.outK = 1; this.bendK = kk; this.bendTo(kk, F, L);
    const pair = (flat || W).slice(); if (flat ? flat.u.dot(L) < 0 : pair[0].p.dot(L) < pair[1].p.dot(L)) pair.reverse();          // his left hand takes the one on his left (searching: the hand nearer to the man's head stays the same one all along)
    let far = -1; const miss = [];
    for (const [S, w] of [['Left', pair[0]], ['Right', pair[1]]]) {
      const arm = S === 'Right' ? [rig.rArm, rig.rFore, rig.rHand, rig.rA, rig.rB] : [rig.lArm, rig.lFore, rig.lHand, rig.lA, rig.lB], sg = S === 'Left' ? 1 : -1, sh = arm[0].getWorldPosition(V()), was = arm[2].getWorldPosition(V()); let f, palm, to, pole = null;
      if (flat) {          // the search (src/chodby_search.js): the palm on the cloth, no more bend in the wrist than a wrist has
        const n = w.n.clone(); let hint = L.clone().multiplyScalar(0.55 * sg).addScaledVector(UP, -0.7).addScaledVector(F, -0.25); const hl = o.handLen[S], at = () => w.p.clone().addScaledVector(f, -hl * 0.8).addScaledVector(n, 0.027), P0 = w.p.clone().addScaledVector(n, 0.05), way = (el) => { const f = w.p.clone().sub(el).normalize(); f.addScaledVector(n, -f.dot(n)); const e = Math.max(0.3 + 0.5 * smooth(clamp((-n.dot(F) - 0.1) / 0.5, 0, 1)), 0.6 - f.length()); return f.addScaledVector(F, e).addScaledVector(n, -F.dot(n) * e).normalize(); }, down = n.clone().negate();
        hint = hint.applyAxisAngle(P0.clone().sub(sh).normalize(), elbowTurn(o, S, sh, arm[3], arm[4], P0, hint, (e) => [way(e), down], 0.14, 7, 5, 4)); const el = elbowOf(P0, sh, arm[3], arm[4], hint); f = way(el);          // (the elbow goes out as far as the palm needs it)
        { // the forearm turns the palm over through "thumb up", never the long way round; what neither it nor the elbow gives he strokes with the edge of the hand
          const wr = P0.clone().addScaledVector(f, -hl * 0.8), T = (this.flatT ||= {}), X = (T.x ||= {}), t0 = turnOf(S, sh, elbowOf(wr, sh, arm[3], arm[4], hint), wr, f, down) + (X[S] || 0), t = Math.atan2(Math.sin(t0), Math.cos(t0)), B = (T.b ||= {}), r = S === 'Right' ? 1 : -1, past = Math.abs(t) > 2.15 && B[S] !== undefined && t * B[S] < 0, x = clamp((past ? Math.sign(B[S]) * Math.PI : t) * r, -1.7, 1.9) * r;
          if (!past) B[S] = t; T[S] ??= clamp(t * r, -1.7, 1.9) * r; T[S] += clamp((damp(T[S], x, 11, dt) - T[S]), -7 * dt, 7 * dt); const d = Math.atan2(Math.sin(T[S] - t), Math.cos(T[S] - t)); if (Math.abs(d) > 0.01) n.applyAxisAngle(f, d); (T.up ||= {})[S] = 0.075 * smooth(clamp((Math.abs(d) - 0.5) / 0.9, 0, 1)); }
        const G = (this.flatF ||= {}); if (G[S]) f.lerp(G[S], Math.exp(-12 * dt)).addScaledVector(n, -f.dot(n)).normalize(); G[S] = f.clone(); easeHand(f, n, at(), el, 0.7); const sd = (q) => w.shell.dist(q); to = at(); palmUp(sd, to, f, n, hl, 0.35); to = at(); palm = n.clone().negate(); const full = (arm[3] + arm[4]) * 0.985; for (let i = 0; i < 2; i++) { const far = sh.distanceTo(to) - full; if (far > 0) to.addScaledVector(V(sh.x - to.x, 0, sh.z - to.z).normalize(), Math.min(0.3, far * 1.15)); }          // (farther than his arm: as far as he gets, still on top of the cloth)
        const up = palmUp(sd, to, f, n, hl), U = (this.flatU ||= {}); U[S] = damp(U[S] ?? up, up, 20, dt); to.addScaledVector(n, Math.max(U[S], up - 0.006)).addScaledVector(down, -this.flatT.up[S]);          // (while the palm turns over it is off the cloth)
         pole = elbowOf(to, sh, arm[3], arm[4], hint);
        { const T = this.flatT, now = turnOf(S, sh, pole, to, f, palm), d = Math.atan2(Math.sin(T[S] - now), Math.cos(T[S] - now)); T.x[S] = clamp((T.x[S] || 0) - d * 0.35, -1.2, 1.2); palm.applyAxisAngle(f, Math.sign(d) * Math.max(0, Math.abs(d) - 0.35)); }
        // what he feels lies close under him: the heel of the hand comes up and the fingers do the feeling (flat on the cloth the wrist was folded to 80°)
        for (let i = 0; i < 6; i++) { const d = to.clone().sub(pole).normalize(), a = f.angleTo(d), ax = V().crossVectors(f, d); if (a < 0.62 || ax.lengthSq() < 1e-6) break; ax.normalize(); const g = f.clone(); f.applyAxisAngle(ax, a - 0.6); palm.applyAxisAngle(ax, a - 0.6); to.addScaledVector(g.sub(f), hl * 0.85); pole = elbowOf(to, sh, arm[3], arm[4], hint); } }          // (the arm as it came out in the end, against what was reckoned with)
      else { const c = w.p.clone().addScaledVector(w.up, 0.08); f = F.clone(); f.addScaledVector(w.up, -f.dot(w.up)).normalize(); palm = out.clone().multiplyScalar(-0.55).addScaledVector(L, -0.85 * sg); palm.addScaledVector(f, -palm.dot(f)).normalize();          // from the outside and above, the thumbs up: flat from above both forearms were wrung to their end
        to = c.addScaledVector(f, -o.handLen[S] * 0.75).addScaledVector(palm, -0.03); }
      miss.push(sh.distanceTo(to) - (arm[3] + arm[4]) * 0.93);
      far = Math.max(far, sh.distanceTo(to) - (arm[3] + arm[4]) * 0.95);
      // going down the hands come from hanging by his sides, not from whatever the walk or the kneel had them in (his arms crossed before him)
      if (!flat) { const hang = sh.clone().addScaledVector(UP, -(arm[3] + arm[4]) * 0.86).addScaledVector(F, 0.16).addScaledVector(L, 0.11 * sg); was.lerp(hang, smooth(clamp((o.kneelK ?? 1) * 3, 0, 1))); }
      if (flat) { solveArm(arm[0], arm[1], arm[3], arm[4], k > 0.99 ? to : was.lerp(to, k), pole); orientHand(arm[2], f, palm, o.palm[S]); } else gripArm(o, S, { p: to.clone().addScaledVector(f, o.handLen[S] * 0.75).addScaledVector(palm, 0.03), f, palm, h: o.handLen[S] * 0.75, off: 0.03, hint: L.clone().multiplyScalar(0.55 * sg).addScaledVector(UP, -0.3).addScaledVector(F, -0.1), k, was }); if (flat) fitFingers(o, S, (q) => w.shell.dist(q), dt); else if (k < 0.7) o.restHand(S);
    }
    if (flat) this.findHand(L, F);
    if (kk > 0.9) this.leanX = clamp((this.leanX || 0) + clamp(far, -0.12, 0.2) * 9 * dt, -0.2, 0.7); if (kk > 0.9) { const [a, b] = miss, X = (this.fwdX ||= [0, 0]); X[0] = clamp(X[0] + clamp(a, -0.1, 0.15) * 8 * dt, 0, 0.3); X[1] = clamp(X[1] + clamp(b, -0.1, 0.15) * 8 * dt, 0, 0.3); this.turnX = damp(this.turnX || 0, clamp((Math.max(a, 0) - Math.max(b, 0)) * 3.5 + (a - b) * 0.5, -0.55, 0.55), 5, dt); } if (!flat) this.flatF = this.flatU = this.flatT = null;
  }
  /** His left hand round the upper arm of the man beside him (this.hold: a point in the world). */
  leadHand(dt) {
    const o = this.o, rig = o.rig, F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), L = V(F.z, 0, -F.x);
    // only a man on his left (the right hand has the baton): reaching across his own chest the arm would go through it
    const on = this.hold && (this.hold.x - o.pos.x) * L.x + (this.hold.z - o.pos.z) * L.z > 0.1;
    this.holdK = damp(this.holdK || 0, on ? 1 : 0, 7, dt); if (on) (this.holdAt ||= V()).copy(this.hold); if (this.holdK < 0.02 || !this.holdAt || this.kind !== 'baton') return;
    const sh = rig.lArm.getWorldPosition(V()), f = this.holdAt.clone().sub(sh).normalize().multiplyScalar(0.35).addScaledVector(L, 0.75).addScaledVector(F, 0.25).addScaledVector(UP, 0.12).normalize(), palm = F.clone(); palm.addScaledVector(f, -palm.dot(f)).normalize();          // from behind: the palm on the back of the arm, the thumb up on the outside, the fingers round the inside (the palm turned outward would wring his forearm)
    gripArm(o, 'Left', { p: this.holdAt, f, palm, h: o.handLen.Left * 0.7, off: 0.07, hint: UP.clone().multiplyScalar(-0.7).addScaledVector(F, -0.45).addScaledVector(L, 0.12), k: smooth(this.holdK) }); void sh;
  }
  /** His left hand held out, palm up, for a thing he is given: this.take = { p: where, dir: the way the handle comes to him }. this.took = where a thing in that hand
      lies: { p, y: along it, away from him }. */
  takeHand(dt) {          // (an arm sets off slowly and settles slowly: takeV)
    this.takeK = damp(this.takeK || 0, this.take ? 1 : 0, 6.5, dt); if (this.take) { this.takeAt ||= V(this.take.p.x, this.take.p.y, this.take.p.z); const v = (this.takeV ||= V()), h = Math.min(dt, 0.05) / 2, w = 9; for (let i = 0; i < 2; i++) { v.addScaledVector(V().subVectors(this.take.p, this.takeAt), w * w * h).multiplyScalar(1 / (1 + 2 * w * h)); this.takeAt.addScaledVector(v, h); } } if (this.takeK < 0.02) { this.takeAt = this.takeRod = this.takeV = this.takePalm = null; this.shut = 0; return; } if (!this.takeAt) return;
    const o = this.o, rig = o.rig, F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), L = V(F.z, 0, -F.x), sh = rig.lArm.getWorldPosition(V()), k = smooth(this.takeK); for (const sp of rig.spine) turn(sp, L, 0.13 * k); o.root.updateMatrixWorld(true);
    const flat = V().addScaledVector(L, -0.6).addScaledVector(F, -0.8).normalize(), rod = (this.takeRod ||= (this.take?.y || flat).clone()).lerp(this.take?.y || flat, 1 - Math.exp(-5 * dt)).normalize();          // the way the thing lies in the hand, its far end towards whoever gives it
    const f = V().addScaledVector(L, -0.8).addScaledVector(F, 0.6).addScaledVector(UP, 0.05); f.addScaledVector(rod, -f.dot(rod)).normalize(); let palm = V().crossVectors(f, rod).normalize(); if (palm.dot(UP) < 0) palm.negate(); { const o0 = this.takePalm; if (o0) { palm.lerp(o0, Math.exp(-7 * dt)).addScaledVector(f, -palm.dot(f)); if (palm.lengthSq() < 1e-3) palm.copy(o0); palm.normalize(); } this.takePalm = palm.clone(); }
    gripArm(o, 'Left', { p: this.takeAt, f, palm, h: o.handLen.Left * 0.8, off: 0.03, hint: UP.clone().multiplyScalar(-0.6).addScaledVector(L, 0.35), k }); void sh;
    { const q = rig.lHand.getWorldQuaternion(new THREE.Quaternion()); this.took = { p: rig.lHand.getWorldPosition(V()).addScaledVector(V(0, 1, 0).applyQuaternion(q), o.handLen.Left * 0.8).addScaledVector(o.palm.Left.clone().applyQuaternion(q), 0.03), y: rod.clone() }; }
    this.shut = damp(this.shut || 0, this.take?.shut ? 1 : 0, 14, dt); for (const ch of o.fingers) if (ch.side === 'Left' && ch.f !== 'Thumb') ch.bones.forEach((b, i) => b.quaternion.slerp(_q.copy(ch.rest[i]).multiply(_q2.setFromAxisAngle(ch.axis, lerp(0.22, [1.15, 1.3, 0.6][i] ?? 0.5, this.shut))), k));
  }
  /** → how much later the blow falls: a tool for two hands is first taken in both of them, then swung (the free hand flew to it in a tenth of a second);
      a baton hanging by his side is brought up first (it was over his shoulder in three frames). */
  strike() { const late = this.kind === 'baton' ? 0.36 * clamp(0.85 - this.raise, 0, 0.85) : 0.42 * clamp(0.85 - (this.actK || 0), 0, 0.85); if (late > 0.03) { this.swingIn = late; return late; } this.swingT = 0; return 0; }
  kick(fn, yaw) { this.o.yaw = yaw; this.o.kick(fn, yaw, undefined, 1.2); }

  /* both hands on a tool: where it lies follows from what he does */
  arms(dt, live) {
    const o = this.o, rig = o.rig, F = V(Math.sin(o.yaw), 0, Math.cos(o.yaw)), L = V(F.z, 0, -F.x), R = L.clone().negate(); if (this.job && live && (this.kind !== 'pick' || (this.actK ?? 0) > 0.96)) this.jobT += dt;          // (the first stroke waits until he has it in both hands)
    const j = this.arrived || !this.goal ? this.job : null; this.busy = damp(this.busy ?? 0, j ? 1 : 0, j ? 3.2 : 5, dt); let lean = 0, tw = 0, a, b, tip;     // a = the lower hand, b = the upper one, tip = direction of the tool
    const run = clamp(Math.hypot(o.vel.x, o.vel.z) / 4, 0, 1), bob = Math.sin(o.gaitPhase * 12.566) * 0.02 * run;
    const at = (f, l, u, base) => base.clone().addScaledVector(F, f).addScaledVector(L, l).addScaledVector(UP, u);
    let s = 0;
    let St = null, Bd = null; if (j?.kind === 'pick') {     // the whole stroke: src/pick_swing.js
      const T = j.every || 1.7, t = (this.jobT % T) / T; if (!this.aim) this.aim = j.at.clone(); else if (PICK.raised(t) > 0.3 && t < 0.55) this.aim.lerp(j.at, 1 - Math.exp(-7 * dt));          // (he looks for the next place while the pick is up)
      St = { t, T }; Bd = PICK.body(t, T, this.aim); if (t < 0.4) this.jobHit = false; if (t >= PICK.HIT && !this.jobHit) { this.jobHit = true; j.hit?.(this); } lean = Bd.lean; tw = Bd.twist;
    } else if (j?.kind === 'pry' || j?.kind === 'pull') { s = j.pull ?? 0; lean = 0.13 - 0.22 * s; tw = -0.42 * smooth(clamp(this.busy, 0, 1)); }          // (side on to it, the left shoulder towards the door: the front hand reaches)
    const wk = o.work ??= { k: 0, stag: 0.16, drop: 0.05, fwd: 0, turn: 0 }; if (this.kind !== 'baton') wk.k = smooth(clamp(Math.max(this.busy, this.kind === 'baton' ? 0 : this.raise * 0.55), 0, 1)) * (j || this.raise > 0.02 || this.busy > 0.02 ? 1 : 0);
    if (this.kind === 'baton') { if (!(o.swing > 0)) wk.k = damp(wk.k, 0, 6, dt); }
    else if (Bd) { lean *= this.busy; tw *= this.busy; for (const k of ['stag', 'drop', 'fwd', 'turn']) wk[k] = Bd[k]; }
    else if (j) { lean *= this.busy; wk.stag = 0.2; wk.drop = 0.07 + 0.09 * s; wk.fwd = 0.05 - 0.12 * s; wk.turn = -0.25 * this.busy; } else { wk.drop = damp(wk.drop, 0.05, 6, dt); wk.fwd = damp(wk.fwd, 0, 6, dt); wk.turn = damp(wk.turn, 0, 6, dt); }
    if (Math.abs(lean) + Math.abs(tw) > 0.003) for (const sp of rig.spine) { turn(sp, L, lean / 3); turn(sp, UP, tw / 3); }
    const c = rig.spine[2].getWorldPosition(V()), rS = rig.rArm.getWorldPosition(V()), lS = rig.lArm.getWorldPosition(V());
    // Going somewhere he carries it in the one hand, the arms as a man's arms go (src/free_moves.js: the swing comes with his speed, the wrists are straight); only
    // for work, or to hit somebody, does he take it the way the work wants it (e: 0 carried … 1 at work)
    const act = !!(j || this.busy > 0.05 || this.wantRaise > 0.05 || this.raise > 0.06 || o.swing > 0 || this.kind === 'beam'), LONG = { bar: 0.6, pick: 0.62, sledge: 0.34 }[this.kind]; this.actK = o.swing > 0 ? Math.max(this.actK || 0, Math.min(1, (this.actK || 0) + dt * 5)) : clamp((this.actK ?? 0) + (act ? dt / (this.kind === 'baton' ? 0.2 : j ? 0.75 : 0.45) : -dt / 0.6), 0, 1); const e = this.kind === 'beam' ? 1 : smooth(this.actK);
    if (this.kind === 'baton') {
      const r = this.raise; void 0; b = at(lerp(0.24, 0.16, r), -lerp(0.22, 0.34, r), lerp(-0.38, 0.42, r) + bob, c); tip = V().addScaledVector(F, lerp(0.78, -0.55, r)).addScaledVector(UP, lerp(0.55, 0.72, r)).addScaledVector(L, lerp(0.18, 0.5, r)).normalize(); a = null;      // (never in line with the forearm: a baton lies across the palm, or the hand does not know which way to turn)
           // at the waist, the elbow by his side (it stood out like a wing, the hand up at the chest)
      const [wd, hit] = blow(o.swing); this.fistA = lerp(lerp(lerp(-1.15, 1.2, r), 1.45, wd), -0.12, hit); if (wd + hit > 0) { b.lerp(rS.clone().addScaledVector(F, -0.06).addScaledVector(UP, 0.26).addScaledVector(R, 0.2), wd).lerp(rS.clone().addScaledVector(F, 0.46).addScaledVector(UP, -0.02).addScaledVector(L, 0.1), hit); tip.lerp(V().addScaledVector(F, -0.8).addScaledVector(UP, 0.5).addScaledVector(L, 0.3), wd).lerp(V().addScaledVector(F, 0.84).addScaledVector(UP, 0.48).addScaledVector(L, 0.24), hit).normalize(); }
    } else {
      const r = this.raise; const m = this.kind === 'pick' ? -1 : 1;      // the pick's upper hand is the right one: it lies the other way across, and is lifted over the other shoulder, or his arms crossed
      a = at(lerp(0.25, 0.27, r), lerp(-0.18 * m, -0.03 * m, r), lerp(-0.36, -0.2, r) + bob, c); b = at(lerp(0.37, 0.33, r), lerp(0.2 * m, 0.17 * m, r), lerp(-0.19, 0.13, r) + bob, c);          // (ready to hit: the upper hand before the shoulder, not at the ear, where the elbow shuts and the sleeve is wrung)
      tip = b.clone().sub(a).normalize();
      const [wd, hit] = blow(o.swing); if (wd + hit > 0) { a.lerp(m > 0 ? at(0.24, 0.05, -0.12, c) : at(0.27, 0.02, -0.07, c), wd).lerp(at(0.17, 0, -0.16, c), hit); b.lerp(m > 0 ? at(0.3, 0.3, 0.16, c) : at(0.25, -0.2, 0.27, c), wd).lerp(at(0.6, -0.04 * m, 0.02, c), hit); tip = b.clone().sub(a).normalize(); b = a.clone().addScaledVector(tip, 0.36); }      // struck with both hands: from over the shoulder, through the man in front
    }
    if (j && this.busy > 0.01) {
      let a2, b2, t2; const W = (j.kind === 'pick' && this.aim) || j.at;
      if (St) { const into = j.into || F; St.g = PICK.pick(St.t, St.T, W, into, c, F, R); a2 = St.g.a; t2 = St.g.tip; b2 = a2.clone().addScaledVector(t2, St.g.apart);
      } else {             // the bar's end is behind the frame; he hangs on it with both hands
        const len = this.kind === 'beam' ? 1.75 : 1.27, sw = (j.swing ?? 0) * s; a2 = at(0.3 - 0.02 * s, (j.side ?? 0) * 0.3 + sw - 0.14, Math.min(0.02, j.rise ?? -0.1) - 0.08 * s, c); t2 = W.clone().sub(a2).normalize(); a2 = W.clone().addScaledVector(t2, -Math.min(len - 0.05 - (this.kind === 'beam' ? 0.3 : 0.12), W.distanceTo(a2)));          // (standing closer he takes it further up, and its end goes by his hip)
        b2 = a2.clone().addScaledVector(t2, 0.24);          // (the hands are on the bar, which is stuck in the joint: it is his back and his hips that go back, the arms get straight)
        j.base = W.clone().addScaledVector(t2, 0.05 - len);
      }
      const w = smooth(clamp(this.busy, 0, 1)); if (St) a.lerp(a2, w), tip.lerp(t2, w).normalize(), b.copy(a).addScaledVector(tip, lerp(0.36, St.g.apart, w)); else { if (a) a.lerp(a2, w); else a = a2; b.lerp(b2, w); tip.lerp(t2, w).normalize(); }
    }
    // nothing is held farther than the arms go: what is too far comes to him, the whole tool, not the hand off it
    if (this.kind === 'pick' && a && e > 0.02) for (let i = 0; i < 4; i++) for (const [S, p, sh, l] of [['Right', b, rS, rig.rA + rig.rB], ['Left', a, lS, rig.lA + rig.lB]]) { const d = p.distanceTo(sh) - (l * 0.985 + o.handLen[S] * 0.72); if (d > 0) { const m = sh.clone().sub(p).normalize().multiplyScalar(d); a.add(m); b.add(m); } }
    const fist = (S, p, sh) => {          // a hand on the handle by the rule for arms (hand_rules.js): the forearm decides how it lies round it, the wrist stays a man's
      const A = S === 'Right' ? [rig.rA, rig.rB] : [rig.lA, rig.lB], out = S === 'Right' ? R : L, M = (this.rods ||= {}), pole = UP.clone().multiplyScalar(-0.75).addScaledVector(out, 0.7).addScaledVector(F, -0.15);
      // (the pick is struck with both thumbs toward its head; on a bar or a beam, hanging back on it, they look toward him: the other way round the right forearm was wrung)
      const r = reachRod({ S: sh, La: A[0], Lb: A[1], sg: S === 'Left' ? 1 : -1, P: p, rod: tip.clone().multiplyScalar(this.kind === 'pick' ? 1 : -1), along: o.handLen[S] * 0.92, pole, prev: M[S] ? { pole: V().addScaledVector(L, M[S].x).addScaledVector(UP, M[S].y).addScaledVector(F, M[S].z) } : null }); M[S] = V(r.pole.dot(L), r.pole.dot(UP), r.pole.dot(F));
      const l = gripArm(o, S, { p, f: r.h, palm: r.n, h: o.handLen[S] * 0.92, off: 0.028, hint: r.pole, k: e, lim: 1.1, free: false }); if (S === 'Right' || l > 0.3) o.holdBar(S);
    };
    const hold = (S, p, sh) => {
      if (this.kind === 'pick' || j && this.kind !== 'baton') return fist(S, p, sh);
      const arm = S === 'Right' ? [rig.rArm, rig.rFore, rig.rHand, rig.rA, rig.rB] : [rig.lArm, rig.lFore, rig.lHand, rig.lA, rig.lB], out = S === 'Right' ? R : L;
      // the fingers keep going the way they went (in his own frame), only turned off the tool's axis and drawn a little to where the arm would have them: worked out anew each frame, the hand flipped over in a blow
      const want = p.clone().sub(sh); want.addScaledVector(tip, -want.dot(tip)); const G = (this.grips ||= {}), g = G[S]?.kind === this.kind ? G[S] : (G[S] = { kind: this.kind, at: null, side: 0 });
      const f = g.at ? V().addScaledVector(L, g.at.x).addScaledVector(UP, g.at.y).addScaledVector(F, g.at.z) : (want.lengthSq() > 0.008 ? want.clone() : F.clone());
      f.addScaledVector(tip, -f.dot(tip)); if (f.lengthSq() < 1e-4) f.copy(F).addScaledVector(tip, -F.dot(tip)); f.normalize();
      f.addScaledVector(want, Math.min(1, (this.gripDt || 0.033) * 8) * Math.min(1, want.length() / 0.2) / Math.max(want.length(), 1e-3)).normalize(); g.at = { x: f.dot(L), y: f.dot(UP), z: f.dot(F) };
      if (this.kind === 'baton') {          // fistA: the fist goes round the elbow, from hanging down over forward to up, and through forward again in the blow; the handle may lie aslant in it (up to 35 degrees), the wrist stays straight
        f.copy(F).multiplyScalar(Math.cos(this.fistA)).addScaledVector(UP, Math.sin(this.fistA)); const d = f.dot(tip), m = clamp(d, -0.57, 0.57); if (d !== m) { f.addScaledVector(tip, -d).normalize().multiplyScalar(Math.sqrt(1 - m * m)).addScaledVector(tip, m); } f.normalize();
      }
      const palm = V().crossVectors(f, tip).normalize(); const hint = UP.clone().multiplyScalar(-0.7).addScaledVector(out, this.kind === 'baton' ? 0.3 : 0.45).addScaledVector(F, this.kind === 'baton' ? lerp(-0.25, 0.2, smooth(clamp(this.raise * 2 - 1, 0, 1))) : 0);          // (a raised baton: the elbow comes forward under it, or the forearm has to be wrung round to lay it back)
      // a round handle can be taken from either side: from the one the forearm can turn to (chosen while the hand is still on its way)
      if (this.kind === 'baton') g.side = S === 'Left' ? 1 : -1;          // the thumb always towards the end he strikes with: taken the other way round, his wrist was wrung when he raised it
      else if (!j && (this.wantRaise > 0.05 || this.raise > 0.06 || o.swing > 0)) g.side = S === 'Left' ? 1 : -1;          // to strike: like a bat, the palms towards each other (as he carried it, across, either side did; upright one of them was wrung round before his face)
      else if (!g.side || e < 0.6) { const n = palm.clone(), W = p.clone().addScaledVector(f, -o.handLen[S] * 0.92), E = elbowOf(W, sh, arm[3], arm[4], hint), t = Math.abs(turnOf(S, sh, E, W, f, n)), t2 = Math.abs(turnOf(S, sh, E, W, f, n.negate())); if (!g.side || Math.abs(t - t2) > 0.4) g.side = t2 < t ? -1 : 1; } if (g.side < 0) palm.negate();
      const l = gripArm(o, S, { p, f, palm, h: o.handLen[S] * 0.92, off: 0.028, hint, k: e, lim: o.swing > 0 && this.kind !== 'baton' ? 0.75 : 0.55 }); if (S === 'Right' || l > 0.3) o.holdBar(S);          // (the elbow out, clear of his flank)
    };
    const low = LONG && e < 1 ? smooth(clamp((Math.hypot(o.vel.x, o.vel.z) - 2) / 1.5, 0, 1)) * (1 - e) : 0;
    if (low > 0.01) {          // running with a long tool: that arm hangs, the tool level beside the thigh
      const T = rS.clone().addScaledVector(UP, -(rig.rA + rig.rB) * 0.95).addScaledVector(F, 0.05 - this.footLead(F) * 0.16).addScaledVector(R, 0.09), q = rig.rHand.getWorldQuaternion(new THREE.Quaternion()), n0 = o.palm.Right.clone().applyQuaternion(q), W = rig.rHand.getWorldPosition(V()).lerp(T, low); solveArm(rig.rArm, rig.rFore, rig.rA, rig.rB, W, rS.clone().addScaledVector(UP, -0.4).addScaledVector(F, -0.6).addScaledVector(R, 0.15));
      const d = rig.rHand.getWorldPosition(V()).sub(rig.rFore.getWorldPosition(V())).normalize(); n0.lerp(L, low); n0.addScaledVector(d, -n0.dot(d)).normalize(); orientHand(rig.rHand, d, n0, o.palm.Right);
    }
    if (e > 0.001) hold('Right', this.kind === 'baton' || this.kind === 'pick' ? b : a, rS); else { o.holdBar('Right'); this.grips = this.rods = null; } if (this.kind !== 'baton' && e > 0.001) hold('Left', this.kind === 'pick' ? a : b, lS);
    if (this.kind === 'baton' && this.raise > 0.01) {      // the other hand is empty: it swings with the step, and comes up open before the chest with the baton
      const r = smooth(clamp(this.raise, 0, 1)); gripArm(o, 'Left', { p: at(0.4, 0.13, 0.06 + bob, c), f: V().addScaledVector(F, 0.62).addScaledVector(UP, 0.7).addScaledVector(L, -0.3).normalize(), palm: V().addScaledVector(R, 0.45).addScaledVector(F, 0.75).addScaledVector(UP, -0.4).normalize(), h: o.handLen.Left * 0.9, off: 0, hint: UP.clone().multiplyScalar(-0.6).addScaledVector(L, 0.5).addScaledVector(F, -0.3), k: r, lim: 0.45 });
    }
    if (this.kind === 'baton' || e < 0.5) o.restHand('Left');
    // the tool in the hands: its lower grip 12 cm from the end (the pick is measured from the upper hand all the time: changing over to the lower one it fell 25–43 cm through his hands in one picture)
    const g0 = lerp(LONG ?? 0.07, this.kind === 'baton' ? 0.07 : this.kind === 'beam' ? 0.3 : this.kind === 'pick' ? 0.12 + a.distanceTo(b) : 0.12, e), own = this.kind === 'baton' ? 0 : e, q0 = rig.rHand.getWorldQuaternion(new THREE.Quaternion()), hf = V(0, 1, 0).applyQuaternion(q0), hp = o.palm.Right.clone().applyQuaternion(q0); hp.addScaledVector(hf, -hp.dot(hf)).normalize();
    // it goes where the fist goes that holds it; held with both hands it lies between them
    { const pt = rig.rHand.getWorldPosition(V()).addScaledVector(hf, o.handLen.Right * 0.92).addScaledVector(hp, 0.028), ht = V().crossVectors(hf, hp).multiplyScalar(this.grips?.Right?.side > 0 ? -1 : 1);
      if (LONG && own < 1) {          // an iron bar has its weight: as the arm swings it turns a little in the loose fist and stays nearly level (it went up and down with the wrist like a stick)
        const r = Math.hypot(ht.y, hf.y), w = Math.atan2(hf.y, ht.y), q = Math.acos(clamp(0.16 / Math.max(r, 0.17), -1, 1)), [t1, t2] = [w - q, w + q].map((t) => Math.atan2(Math.sin(t), Math.cos(t))), t = clamp(Math.abs(t1) < Math.abs(t2) ? t1 : t2, -0.5, 0.5); this.level = damp(this.level ?? t, t, 14, dt); ht.multiplyScalar(Math.cos(this.level)).addScaledVector(hf, Math.sin(this.level)).normalize();
      }
      if (own < 1) { tip = ht.lerp(tip, own).normalize(); (this.kind === 'baton' || this.kind === 'pick' ? b : a).lerp(pt, 1 - own); } }
    const base = (this.kind === 'baton' || this.kind === 'pick' ? b : a).clone().addScaledVector(tip, -g0);
    const z = (St?.g ? F.clone().lerp(St.g.z, smooth(clamp(this.busy, 0, 1))) : F.clone()).addScaledVector(UP, !St && this.raise > 0.5 ? 0.3 : 0).addScaledVector(tip, 0); z.addScaledVector(tip, -z.dot(tip)).normalize(); if (z.lengthSq() < 0.5) z.copy(UP);
    const x = V().crossVectors(tip, z).normalize(); this.tool.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, tip, z)); this.tool.position.copy(j?.base ? base.lerp(j.base, smooth(clamp(this.busy, 0, 1))) : base);
    if (this.swap) { const S = this.swap, w = smooth(clamp((S.t += dt) / (S.T || 0.35), 0, 1)); if (w >= 1) this.swap = null; else { this.tool.position.lerpVectors(o.root.localToWorld(S.p.clone()), V().copy(this.tool.position), w); this.tool.quaternion.copy(o.root.getWorldQuaternion(new THREE.Quaternion()).multiply(S.q).slerp(this.tool.quaternion.clone(), w)); } }
  }
  /** The last word about a tool for two hands, when the arms are where they end up in this picture: it lies in the fists. The right one always has it, the left one as soon as it is on it. */
  seat() {
    if (!this.tool || this.kind === 'baton' || this.swap || !this.grips && !this.rods || !(this.actK > 0)) return; const o = this.o, T = this.tool, at = (S) => { const H = S === 'Right' ? o.rig.rHand : o.rig.lHand; H.updateWorldMatrix(true, false); const q = H.getWorldQuaternion(new THREE.Quaternion()), f = V(0, 1, 0).applyQuaternion(q), n = o.palm[S].clone().applyQuaternion(q); n.addScaledVector(f, -n.dot(f)).normalize(); return H.getWorldPosition(V()).addScaledVector(f, o.handLen[S] * 0.92).addScaledVector(n, 0.028); };
    const y = V(0, 1, 0).applyQuaternion(T.quaternion), r = at('Right'), l = at('Left'), s = Math.sign(l.clone().sub(r).dot(y)) || 1, w = smooth(clamp((this.actK - 0.7) / 0.3, 0, 1)), d = l.sub(r).multiplyScalar(s).normalize(), k = r.clone().sub(T.position).dot(y);
    if (w > 0 && y.angleTo(d) < 0.7) T.quaternion.premultiply(_q.identity().slerp(_q2.setFromUnitVectors(y, d), w)); y.set(0, 1, 0).applyQuaternion(T.quaternion); T.position.copy(r).addScaledVector(y, -k); T.updateMatrixWorld(true);
  }
  show(v) { this.o.root.visible = v; if (this.tool) this.tool.visible = v; if (this.o.shield) { this.o.shield.visible = this.o.baton.visible = v; } }
}
