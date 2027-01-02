// Leopoldovská vzbura — Strecha Hradu: the marksman's rifle in first person (models/strecha/marksman_rifle.glb and
// marksman_hands.glb, made by ChatGPT Astra 6.3 from the period photo of the scope).
//  · Aiming is a movement, not a cut: the rifle comes up from the parapet to the eye, the scope's eyepiece grows until it
//    fills the view. The eyepiece glass shows a live picture: the scene drawn from the eye by a second, narrow camera
//    (8×), with the reticle and the dark ring of the exit pupil drawn on the glass itself — what is seen through the
//    scope is what is on the glass, at every moment of the movement.
//  · Reloading: the rifle tilts, the left hand pulls the magazine, brings a new one, seats it, racks the charging handle.
//  · Firing: recoil, the charging handle cycles.
// Shared frame of the two files: metres, barrel along -Z, origin at the top of the pistol grip.
import { THREE, clamp, damp, lerp, smooth, renderer, scene } from './core.js';
import { Arms } from './strecha_arms.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const VM_LAYER = 4;                 // the viewmodel: drawn by the main camera only (not by the scope's camera)
export const SCOPE_FOV = 7.2;              // the sight picture's field of view (vertical), ~8×

const vm = new THREE.Group();              // camera space
const kick = new THREE.Group();            // recoil and the reload's tilt on top of the aim pose
vm.add(kick);
const parts = {};
const RT = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, samples: 0 });
export const scopeCam = new THREE.PerspectiveCamera(SCOPE_FOV, 1, 0.1, 1000);
scopeCam.layers.enable(2); scopeCam.layers.enable(3);
scopeCam.layers.disable(VM_LAYER);

/* the eyepiece glass: the sight picture, the reticle and the pupil's shadow, in the lens's own view-space disc */
const lensMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: RT.texture }, center: { value: V(0, 0, 0) }, radius: { value: 0.015 }, live: { value: 0 }, shift: { value: new THREE.Vector2() }, dark: { value: 0 } },
  // the disc's own coordinates (the glass lies in its local XY plane): the picture stays on the glass while the rifle moves
  vertexShader: `uniform vec3 center; uniform float radius; varying vec2 vP;
    void main(){
      vP = (position.xy - center.xy) / radius;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `uniform sampler2D map; uniform float live, dark; uniform vec2 shift; varying vec2 vP;
    float line(float d, float w){ float f = fwidth(d) * 0.75; return 1.0 - smoothstep(w - f, w + f, abs(d)); }
    void main(){
      vec2 p = vP; float r = length(p);
      // the glass's coating when nothing is seen through it: deep, a red-purple sheen (as in the photo)
      vec3 coat = mix(vec3(0.05, 0.012, 0.035), vec3(0.42, 0.03, 0.07), smoothstep(1.0, 0.15, length(p - vec2(-0.3, -0.35)))) ;
      coat += vec3(0.5, 0.45, 0.45) * smoothstep(0.16, 0.0, length(p - vec2(-0.42, 0.38)));
      vec3 c = texture2D(map, clamp(p * 0.5 + 0.5, 0.0, 1.0)).rgb;
      // the reticle: a thin cross, heavy posts from the edge, holdover ticks below the centre
      float ret = max(line(p.x, 0.004) * step(0.06, abs(p.y)), line(p.y, 0.004) * step(0.06, abs(p.x)));
      ret = max(ret, line(p.x, 0.022) * step(0.36, abs(p.y)) * step(p.y, 0.0));
      ret = max(ret, max(line(p.x, 0.022), line(p.y, 0.022)) * step(0.36, max(abs(p.x) * step(abs(p.y), 0.03), abs(p.y) * step(abs(p.x), 0.03))));
      for (int i = 1; i <= 4; i++) ret = max(ret, line(p.y + 0.09 * float(i), 0.0035) * step(abs(p.x), 0.025 + 0.012 * float(i - (i / 2) * 2)));
      c = mix(c, vec3(0.008), ret * 0.95);
      // exit pupil: the picture is a disc that slides off as the eye leaves the axis; the tube's edge is dark
      float pupil = smoothstep(1.0, 0.86, length(p - shift)) * smoothstep(1.0, 0.94, r);
      c *= pupil;
      c = mix(coat, c, live);
      c *= 1.0 - dark;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
lensMat.extensions = { derivatives: true };

let hip = { pos: V(0.16, -0.2, -0.27), rot: new THREE.Euler(0.05, 0.04, 0.03) };
let ads = { pos: V(0, -0.072, -0.2), rot: new THREE.Euler(0, 0, 0) };
const EYE_GAP = 0.022;                     // eye to the eyepiece glass at full aim: the glass fills most of the view
let ready = false, hands = null, arms = null, R0 = null;
const HOLD = {};                        // where the hands hold, in the rifle's frame
const leftW = { support: 1, mag: 0, handle: 0, dip: 0 };

export function setupViewmodel(camera, rifleGltf, handsGltf, gloves) {
  const R = R0 = rifleGltf.scene;
  for (const n of ['Rifle', 'Magazine', 'ChargingHandle', 'Scope', 'EyeLens', 'ObjectiveLens']) parts[n] = R.getObjectByName(n);
  kick.add(R);
  R.traverse((o) => {
    o.layers.set(VM_LAYER);
    if (!o.isMesh) return;
    o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
    for (const m of [].concat(o.material)) { if (m.map) m.map.anisotropy = 8; m.envMapIntensity = 1.0; }
  });
  if (parts.EyeLens) {
    parts.EyeLens.traverse((o) => { if (o.isMesh) o.material = lensMat; });
    parts.EyeLens.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(parts.EyeLens), sz = box.getSize(V(0, 0, 0));
    let lm = null; parts.EyeLens.traverse((o) => { if (o.isMesh && !lm) lm = o; });
    lm.geometry.computeBoundingBox();
    const gb = lm.geometry.boundingBox, gs = gb.getSize(V(0, 0, 0));
    gb.getCenter(lensMat.uniforms.center.value);              // the glass in its own coordinates
    lensMat.uniforms.radius.value = Math.max(gs.x, gs.y) / 2;
    const c = box.getCenter(V(0, 0, 0));                     // (the rifle is at the origin of `kick` here)
    ads.pos.set(-c.x, -c.y, -(c.z + EYE_GAP));
  }
  // the magazine and the handle are moved by the animations: keep their rest
  for (const n of ['Magazine', 'ChargingHandle']) if (parts[n]) parts[n].userData.rest = parts[n].position.clone();
  // the hands: jointed gloves (src/ug_hands.js) on arms solved from the shoulders (src/strecha_arms.js); Astra's hand file
  // lends only its smock cloth for the sleeves
  if (gloves) {
    let cloth = null;
    handsGltf?.scene.traverse((o) => { if (o.isMesh && /twill|camo|smock|sleeve/i.test(o.material.name) && !cloth) cloth = o.material; });
    arms = new Arms(gloves, cloth); arms.setLayer(VM_LAYER); camera.add(arms.root);
    const box = (o) => { const b = new THREE.Box3(); o.updateMatrixWorld(true); const inv = o.matrixWorld.clone().invert(); o.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox.clone().applyMatrix4(inv.clone().multiply(m.matrixWorld))); } }); return b; };
    const mb = box(parts.Magazine), mc = mb.getCenter(V(0, 0, 0));
    HOLD.magOff = V(mc.x, lerp(mb.min.y, mb.max.y, 0.45), mb.min.z + 0.02);       // the magazine's front edge, below the well
    const hb = box(parts.ChargingHandle);
    HOLD.handleOff = V(hb.max.x - 0.008, (hb.min.y + hb.max.y) / 2, (hb.min.z + hb.max.z) / 2);
    HOLD.right = arms.hold('Right', { p: V(0, -0.069, 0.028), ax: V(0, -0.86, 0.51), f: V(0, 0, -1), u: V(1, 0, 0), grip: 'pistol' });
    HOLD.left = arms.hold('Left', { p: V(0, -0.004, -0.4), ax: V(0, 0, -1), f: V(1, 0.25, 0), u: V(-0.3, -1, 0), grip: 'guard' });
  }
  camera.add(vm);
  camera.layers.enable(VM_LAYER);
  ready = true;
}

/* ───────────── State, driven by src/strecha.js ───────────── */
export const gun = { ads: 0, want: false, reloadT: -1, onReloadDone: null, recoil: 0, cycleT: 1, duck: 0, swayX: 0, swayY: 0, trigger: false };
const RELOAD = 3.2;
export function startReload(done) { if (gun.reloadT >= 0) return false; gun.reloadT = 0; gun.onReloadDone = done; gun.clicks = {}; return true; }
export function shotFired() { gun.recoil = 1; gun.cycleT = 0; }

const _p = V(0, 0, 0), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const ease = (t) => smooth(clamp(t, 0, 1));
const seg = (t, a, b) => ease((t - a) / (b - a));

/** Per frame. `sfx` = audio cues { clack(p), mech(p), mag() }. */
export function updateViewmodel(dt, camera, sfx) {
  if (!ready) return;
  // aim: up to the eye along an arc (the rifle rises from below and turns square), back down the same way
  const target = gun.want && gun.reloadT < 0 && gun.duck < 0.3 ? 1 : 0;
  const rate = target ? 1 / 0.38 : 1 / 0.3;
  gun.ads = clamp(gun.ads + Math.sign(target - gun.ads) * rate * dt, 0, 1);
  if (Math.abs(target - gun.ads) < rate * dt) gun.ads = target;
  const a = smooth(gun.ads);
  _p.lerpVectors(hip.pos, ads.pos, a);
  const arc = Math.sin(a * Math.PI) * (1 - a) * 2;          // the arc: it dips as it swings in, and settles square on the axis
  _p.y -= arc * 0.03;
  _p.z += arc * 0.03;
  _p.y -= gun.duck * 0.1;
  vm.position.copy(_p);
  vm.rotation.set(lerp(hip.rot.x, ads.rot.x, a) + arc * 0.06, lerp(hip.rot.y, ads.rot.y, a), lerp(hip.rot.z, ads.rot.z, a) - arc * 0.05);
  // the rifle lags the look a little (weight), less when shouldered
  vm.position.x += gun.swayX * (1 - a * 0.85); vm.position.y += gun.swayY * (1 - a * 0.85);

  // recoil: back into the shoulder, muzzle up, settles
  gun.recoil = Math.max(0, gun.recoil - dt * 5.5);
  const r = gun.recoil ** 1.6;
  kick.position.set(0, r * 0.012, r * 0.045 * (1 - a * 0.5));
  kick.rotation.set(r * 0.07, 0, r * 0.02);
  // the charging handle cycles with the shot
  gun.cycleT += dt;
  const ch = parts.ChargingHandle;
  if (ch?.userData.rest) {
    const c = gun.cycleT < 0.05 ? gun.cycleT / 0.05 : gun.cycleT < 0.11 ? 1 - (gun.cycleT - 0.05) / 0.06 : 0;
    ch.position.copy(ch.userData.rest); ch.position.z += 0.085 * c;
  }
  if (hands?.HandR_Trigger && hands.HandR_Grip) { hands.HandR_Trigger.visible = gun.trigger && gun.reloadT < 0; hands.HandR_Grip.visible = !hands.HandR_Trigger.visible; }

  if (gun.reloadT >= 0) reloadPose(dt, sfx);
  else Object.assign(leftW, { support: 1, mag: 0, handle: 0, dip: 0, rHandle: 0, rDip: 0 });
  if (arms) updateArms(camera);

  // the glass: live only while it is near the eye (the second camera costs a frame); the eye's offset shifts the pupil
  lensMat.uniforms.live.value = clamp((gun.ads - 0.15) / 0.3, 0, 1);
  lensMat.uniforms.shift.value.set(-gun.swayX * 9, -gun.swayY * 9);
  camera.near = lerp(0.03, 0.006, a); camera.updateProjectionMatrix();
}

function updateArms(camera) {
  vm.updateMatrixWorld(true);
  const toCam = camera.matrixWorld.clone().invert().multiply(R0.matrixWorld);
  const L = [[leftW.support, HOLD.left]];
  if (leftW.mag > 0.001) L.push([leftW.mag, arms.hold('Left', { p: parts.Magazine.position.clone().add(HOLD.magOff), ax: V(0, 0.92, 0.4), f: V(0, -0.35, -1), u: V(-1, 0, 0), grip: 'pistol' })]);
  const R = [[1 - (leftW.rHandle || 0), HOLD.right]];
  if (leftW.rHandle > 0.001) R.push([leftW.rHandle, arms.hold('Right', { p: parts.ChargingHandle.userData.rest.clone().add(HOLD.handleOff).add(V(0.016, -0.004, leftW.hz || 0)), ax: V(0, -1, 0.15), f: V(0, -0.15, -1), u: V(1, 0, 0), grip: 'bar' })]);
  arms.update(toCam, { Right: R, Left: L, LeftOff: V(-0.03, -0.09, 0.04).multiplyScalar(leftW.dip), RightOff: V(0.05, 0.02, 0.05).multiplyScalar(leftW.rDip || 0) });
}

function reloadPose(dt, sfx) {
  const t = (gun.reloadT += dt);
  const M = parts.Magazine, H = hands || {};
  const mr = M?.userData.rest;
  const once = (k, fn) => { if (!gun.clicks[k]) { gun.clicks[k] = 1; fn(); } };
  // the rifle tilts toward the left hand and comes back (on top of the hip pose)
  const tilt = seg(t, 0, 0.35) * (1 - seg(t, 2.75, 3.15));
  // for the magazine it lies on its right side (the well toward the left hand), for the handle it rolls a little onto its
  // left, the handle's side up to the right hand
  kick.rotation.z += tilt * lerp(-0.8, 0.3, seg(t, 1.9, 2.15)); kick.rotation.x += tilt * 0.12; kick.position.x -= tilt * 0.06; kick.position.y += tilt * 0.07; kick.position.z -= tilt * 0.1;      // canted onto its right side: the magazine well turns toward the left hand
  // left hand: support → (to the magazine) → magazine out, away, a new one up and in → the handle → support
  const show = (n, v) => { if (H[n]) H[n].visible = v; };
  if (M && mr) {
    let dy = 0, dx = 0, dz = 0;
    if (t < 0.4) dy = 0;
    else if (t < 0.75) { const k = seg(t, 0.4, 0.75); dy = -0.06 * k - 0.24 * k * k; dx = -0.08 * k * k; once('out', () => sfx.mag?.()); }
    else if (t < 1.35) { dy = -0.5; dx = -0.2; }
    else if (t < 1.75) { const k = seg(t, 1.35, 1.75); dy = lerp(-0.4, -0.03, k); dx = lerp(-0.18, 0, k); dz = lerp(0.04, 0, k); }
    else if (t < 1.9) { dy = lerp(-0.03, 0, seg(t, 1.75, 1.85)); if (t > 1.82) once('in', () => { sfx.clack?.(0.9); gun.recoil = Math.max(gun.recoil, 0.35); }); }
    M.position.set(mr.x + dx, mr.y + dy, mr.z + dz);
    M.visible = !(t > 0.8 && t < 1.25);                     // the empty one is gone below the parapet, the full one comes up
  }
  // the left hand: support → magazine (out, away, a new one in) → charging handle → support; between holds it dips
  // under the rifle rather than going through it
  // the left hand: support → magazine (out, away, a new one in) → support; the right hand leaves the grip to rack the
  // charging handle (as on the SVD) and comes back
  const toMag = seg(t, 0.12, 0.38), magBack = seg(t, 1.88, 2.2), toHandle = seg(t, 1.95, 2.17), back = seg(t, 2.55, 2.9);
  leftW.mag = toMag * (1 - magBack); leftW.support = 1 - leftW.mag; leftW.handle = 0;
  leftW.dip = Math.sin(Math.PI * toMag) + Math.sin(Math.PI * magBack);
  leftW.rHandle = toHandle * (1 - back); leftW.rDip = Math.sin(Math.PI * toHandle) * 0.5 + Math.sin(Math.PI * back) * 0.5;
  // rack the handle: the hand comes over the top, pulls, lets it fly
  const ch = parts.ChargingHandle;
  if (ch?.userData.rest) {
    let pull = 0;
    if (t >= 2.1 && t < 2.42) pull = seg(t, 2.22, 2.42);
    else if (t >= 2.42 && t < 2.5) { pull = 1 - (t - 2.42) / 0.08; once('rack', () => sfx.mech?.()); }
    if (t >= 2.5) once('home', () => { sfx.clack?.(1.1); gun.recoil = Math.max(gun.recoil, 0.45); });
    ch.position.copy(ch.userData.rest); ch.position.z += 0.085 * pull;
    leftW.hz = 0.085 * (t < 2.42 ? pull : 1);              // the hand lets go at full pull; the handle flies home without it
    if (H.HandL_Handle) {
      const come = seg(t, 2.1, 2.22), go = seg(t, 2.5, 2.78);
      H.HandL_Handle.position.set(-0.04 * (1 - come) - 0.04 * go, -0.14 * (1 - come) - 0.16 * go, 0.05 * (1 - come));   // in from below, away downward
    }
  }
  if (t >= RELOAD) { gun.reloadT = -1; gun.onReloadDone?.(); }
}

/** Draw the sight picture into the eyepiece's texture (before the main render), only while the glass is live. */
export function renderScope(camera) {
  if (!ready || lensMat.uniforms.live.value <= 0) return;
  scopeCam.position.copy(camera.position);
  scopeCam.quaternion.copy(camera.quaternion);
  scopeCam.updateMatrixWorld();
  const prevT = renderer.getRenderTarget(), prevAuto = renderer.shadowMap.autoUpdate, prevExp = renderer.toneMappingExposure;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(RT); renderer.clear(); renderer.render(scene, scopeCam);
  renderer.setRenderTarget(prevT); renderer.shadowMap.autoUpdate = prevAuto; renderer.toneMappingExposure = prevExp;
}
export function setHipPose(pos, rot) { hip.pos.copy(pos); hip.rot.copy(rot); }
export const viewmodel = vm;
