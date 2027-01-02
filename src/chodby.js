// Leopoldovská vzbura — Kapitola 7 „Zabarikádovaní“ (level-chodby.html), a separate page on the game's own renderer.
// 28. 3. 1990, evening: the unit is inside the Hrad. The player is SOKOL-1 (Kňazovič), first person, with four men. They chase
// inmates through the corridors, break a barricade, throw stun charges, and at the end tear a barricaded steel door out of the
// wall together with its frame, down to the bricks (the TV footage this chapter is built after). Nobody is to be killed.
//   src/chodby_build.js the house · chodby_wall.js the wall that comes apart · chodby_crew.js the unit · chodby_men.js the inmates ·
//   chodby_view.js the player's hands
import { Search, nearest, cubic, placeAt, freeAt } from './chodby_search.js';
import { THREE, $, clamp, damp, lerp, smooth, wrapAngle, canvas, renderer, scene, camera, render, setQuality, sun, hemi, sky, post, CFG, reflection, shadowCache, onResize } from './core.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { initAudio, sfx, setListener, setTension, voiceCtx, audio, setMuted } from './audio.js';
import { puff, updateFx } from './fx.js';
import { hooks as glass, blast, canFlies, updateShards } from './panes.js';
import { say } from './voice.js';
import { installImprove } from './improve.js';
import { crate } from './world.js';
import { loadBody } from './strecha_people.js';
import { bakeTextures } from './chodby_tex.js';
import { V, M, DOOR, CEIL_H, rnd, pick, world, makeMaterials, buildHouse, buildNav, navDirty, doors, updateDoors, pieces, lamps, place, cullHouse, off, collide, addCollider, sees, walkable, findPath, hideAway, metreUV } from './chodby_build.js';
import { crawlHole } from './chodby_brick.js';
import { BreachWall, Rubble } from './chodby_wall.js';
import { Mate, loadOfficerTemplate } from './chodby_crew.js';
import { BLOW } from './officer.js';
import { blocks, dragPlan, trail, DRAG, lieSpot } from './chodby_lie.js';
import { Con, men, hooks, updateMissiles, besideLying, skirt, RUN_LINES } from './chodby_men.js';
import { pass, lift, hop } from './chodby_step.js';
import { characters, think, pairOff } from './chodby_tactics.js';
import { Lane, POSTS, POOL, RUNNERS } from './chodby_out.js';
import { Relay, NECK } from './chodby_relay.js';
import { updateSound, sounds, play as playSound } from './chodby_sound.js';
import { view, setupView, updateView, setTool, swing, startThrow, releaseThrow, chargeMesh, kickLeg, bash, gripPoint, thrownFrom, CUFF } from './chodby_view.js';

const Q = new URLSearchParams(location.search), lowQ = Q.get('q') === 'low' || matchMedia('(pointer: coarse)').matches;

/* ───────────── Light: a dead house at night, the lamp of the camera and a few bulbs ───────────── */
setQuality(lowQ ? 'low' : 'high'); reflection.enabled = false; reflection.on.value = 0; shadowCache.every = 1; crate.visible = false; sky.visible = false;
sun.visible = false; sun.castShadow = false; hemi.color.set('#6f6a52'); hemi.groundColor.set('#1a160c'); hemi.intensity = 0.11; scene.environmentIntensity = 0.045; scene.background = new THREE.Color('#050402');
scene.fog.color.set('#14110a'); scene.fog.density = 0.004; post.grade.uniforms.vignette.value = 0.5; post.grade.uniforms.grain.value = 0.012; post.gtao.updateGtaoMaterial({ radius: 0.35 });
camera.fov = 66; camera.near = 0.03; camera.far = 90; camera.rotation.order = 'YXZ'; camera.updateProjectionMatrix(); scene.add(camera);
const LAMP = 15; const lampC = new THREE.SpotLight('#fff0d2', LAMP, 26, 0.78, 1, 1.35); lampC.position.set(0.3, 0.34, 0.28); lampC.castShadow = true; lampC.shadow.mapSize.set(lowQ ? 768 : 1536, lowQ ? 768 : 1536); lampC.shadow.camera.near = 0.55; lampC.shadow.camera.far = 22; lampC.shadow.bias = -0.0004; lampC.shadow.normalBias = 0.02; lampC.shadow.radius = 3; lampC.shadow.camera.layers.enable(3);
lampC.target.position.set(0.05, -0.1, -4); camera.add(lampC, lampC.target);
const bulbs = Array.from({ length: 4 }, () => { const l = new THREE.PointLight('#ffcf86', 0, 11, 1.8); scene.add(l); return l; });
const bangL = new THREE.PointLight('#ffd9a0', 0, 30, 1.6); scene.add(bangL);
const blazeL = new THREE.SpotLight('#ff9d3c', 0, 40, 1.1, 0.7, 2.4); blazeL.position.set(DOOR.x, 1.75, -41.6); blazeL.target.position.set(DOOR.x, 1.35, -30); blazeL.castShadow = true; blazeL.shadow.mapSize.set(1024, 1024); blazeL.shadow.camera.near = 1.5; blazeL.shadow.camera.far = 20; blazeL.shadow.bias = -0.0006; blazeL.shadow.radius = 5; blazeL.shadow.autoUpdate = false; blazeL.shadow.camera.layers.enable(3); scene.add(blazeL, blazeL.target);
/* the white-hot end of the corridor */
const coreMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 } }, vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'uniform float k; varying vec2 vU; void main(){ vec2 d = abs(vU - .5) * 2.; float e = smoothstep(1., .55, d.x) * smoothstep(1., .6, d.y); gl_FragColor = vec4(vec3(1., .86, .55) * k * (.35 + 1.1 * e), 1.); }' });
const coreP = new THREE.Mesh(new THREE.PlaneGeometry(6, CEIL_H), coreMat); coreP.position.set(DOOR.x, CEIL_H / 2, -40.9); coreP.userData.noAO = true; coreP.visible = false; scene.add(coreP);

/* the camera of 1990: olive cast, smeared colour, soft picture, noise; the flash's white-out; the glow of the blaze */
const vhs = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uK: { value: 1 }, uFlash: { value: 0 }, uBlaze: { value: 0 }, uHurt: { value: 0 }, uPx: { value: new THREE.Vector2(1 / 1280, 1 / 720) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uT, uK, uFlash, uBlaze, uHurt; uniform vec2 uPx; varying vec2 vUv;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    const vec3 W = vec3(.299, .587, .114);
    void main(){
      float ln = floor(vUv.y * 288.), jit = (h(vec2(ln, floor(uT * 25.))) - .5) * .0009 * uK; vec2 uv = vUv + vec2(jit, 0.);
      vec3 s = texture2D(tDiffuse, uv).rgb; float y = dot(s, W);
      // the picture a tube camera gives: half a line soft, its edges a little overdriven
      float yl = dot(texture2D(tDiffuse, uv - vec2(.0021, 0.)).rgb, W), yr = dot(texture2D(tDiffuse, uv + vec2(.0021, 0.)).rgb, W), yu = dot(texture2D(tDiffuse, uv + vec2(0., .0016)).rgb, W);
      float ys = y * .28 + (yl + yr) * .25 + yu * .22; ys += (ys - (yl + yr) * .5) * .45;
      vec3 c = vec3(0.); for (int i = 0; i < 7; i++) c += texture2D(tDiffuse, uv + vec2((float(i) - 3.6) * .0032, 0.)).rgb; c /= 7.; vec3 ch = c - dot(c, W);
      vec3 v = vec3(ys) + ch * .82;
      float n = h(gl_FragCoord.xy * .5 + fract(uT * 7.3) * 91.) - .5, n2 = h(floor(vUv * vec2(240., 288.)) + floor(uT * 25.) * 3.1) - .5;
      v += (n * .018 + n2 * .042) * (1. - .55 * ys); v += vec3(n2, -n2 * .4, n * .8) * .012;
      v = v * vec3(1.0, .992, .93) * .86 + vec3(.022, .021, .01); v = mix(v, v * vec3(1.0, .985, .84), 1. - smoothstep(.0, .4, ys));
      v *= .993 + .007 * sin(vUv.y * 288. * 6.2832);
      vec3 o = mix(s, v, uK);
      if (uBlaze > .001) {        // the tube overloads: brightness alone decides, black → brown → orange → yellow → white
        float b = clamp(dot(o, vec3(.36, .5, .14)) * 1.12, 0., 1.); vec3 r = mix(vec3(.018, .008, .003), vec3(.27, .12, .03), smoothstep(.02, .2, b)); r = mix(r, vec3(.78, .4, .07), smoothstep(.16, .45, b)); r = mix(r, vec3(.99, .8, .34), smoothstep(.42, .7, b)); r = mix(r, vec3(1., .985, .9), smoothstep(.68, .93, b));
        r += (n2 * .05 + n * .03); o = mix(o, r, uBlaze); }
      o = mix(o, vec3(.62, .05, .02) * (.3 + o), uHurt * smoothstep(.25, .85, length(vUv - .5)));
      o = mix(o, vec3(1., .985, .93), clamp(uFlash, 0., 1.));
      gl_FragColor = vec4(o, 1.);
    }` });
post.composer.addPass(vhs);

/* ───────────── Speech, tips, HUD ───────────── */
const subs = $('#subs');
function line(who, text, cls = '', dur = 5200) { const el = document.createElement('p'); if (cls) el.className = cls; el.innerHTML = `<b>${who}</b>${text}`; subs.appendChild(el); while (subs.children.length > 3) subs.firstChild.remove(); setTimeout(() => el.remove(), dur); }
const radio = (who, text) => say(who, text, { level: 'chodby', how: 'radio', onStart: (d) => line(who, text, '', Math.max(3600, d * 1000 + 1200)) });
const speak = (m, text) => say(m.name, text, { level: 'chodby', how: 'room', pos: m.pos, onStart: (d) => line(m.name, text, '', Math.max(3000, d * 1000 + 900)) });
let lastYell = -9; const yell = (who, text) => { if (clock - lastYell < 2.4) return; lastYell = clock; line(who.name || 'Väzeň', `„${text}“`, 'yell', 3400); };
const tipEl = $('#tip'); let tipT = 0; function tip(t, ms = 3000) { tipEl.innerHTML = t; tipEl.classList.add('on'); tipT = ms / 1000; }
const GOALS = { gate: 'Vojdi do chodby', b1: 'Dostaň sa cez barikádu', day: 'Obsaď spoločenskú miestnosť', c: 'Postup k chodbe C', lobby: 'Zaisti predsieň', wall: 'Vysekaj múr okolo zárubne', pry: 'Vypáčte dvere zo steny', inner: 'Odstráň zátaras za dverami', last: 'Zaisti poslednú miestnosť', escort: 'Po jednom ich odveď kolegovi na roh', lane: 'Ulička: nikto nezastaví, nikto neujde' };
const goalState = {}; function goal(id) { for (const k in goalState) goalState[k] = true; goalState[id] = false; $('#objs').innerHTML = Object.keys(goalState).slice(-4).map((k) => `<li class="${goalState[k] ? 'ok' : ''}">${GOALS[k]}<b></b></li>`).join(''); }
const stats = { cuffed: 0, thrown: 0, falls: 0, hitsTaken: 0, civil: 0, stunned: 0, beaten: 0, lost: 0, found: 0, broke: 0, rose: 0, out: 0, ran: 0, cowed: 0, caught: 0, missed: 0, wrong: 0, helped: 0, slip: 0 };
function hudTick() {
  $('#hp i').style.width = `${Math.round(P.hp)}%`; $('#hp').classList.toggle('low', P.hp < 35); $('#nades').innerHTML = `${P.nades}<small> / 5</small>`; $('#caught').textContent = `${stats.cuffed}`; $('#lostRow').hidden = !stats.lost; $('#lost').textContent = `${Math.floor(stats.lost / 60)}:${String(Math.round(stats.lost) % 60).padStart(2, '0')}`;
  const li = $('#objs').lastElementChild?.querySelector('b'); if (li) li.textContent = phase === 'wall' ? `${Math.round(wall.progress * 100)} %` : phase === 'pry' ? `${pulls} / ${PULLS}` : phase === 'escort' ? `${stats.out} / ${way?.list?.length ?? 5}` : phase === 'lane' ? `${stats.ran} / ${RUNNERS}` : '';
  const w = $('#watch'), h = way?.hud(); w.hidden = !h; if (h) { $('#watchT').textContent = h.title; $('#pips').innerHTML = h.pips.map((c) => `<i class="${c}"></i>`).join(''); }
}

/* ───────────── The player ───────────── */
const P = { pos: V(0.5, 0, 3.6), vel: V(), yaw: 0.05, pitch: 0, eye: 1.68, hp: 100, calm: 9, nades: 5, crouch: false, shake: 0, bob: 0, stepAt: 0, dead: 0, kick: 0, roll: 0, down: 0, hold: 0, holdKey: null };
const keys = new Set(); let lmb = false;
hooks.player = P; hooks.yell = yell; hooks.cops = () => [P.pos, ...mates.map((m) => m.pos)];
hooks.gave = () => { };
hooks.hitPlayer = (n, from, thrown) => {
  const a = wrapAngle(Math.atan2(-(from.x - P.pos.x), -(from.z - P.pos.z)) - P.yaw);
  if (P.dead) return; if (view.guard > 0.6 && Math.abs(a) < 1.1) { sfx.tileShield(P.pos); P.shake = Math.max(P.shake, 0.35); view.lagY -= 0.03; return; }
  P.hp -= n; P.calm = 0; P.shake = 0.8; P.roll = clamp(a, -1, 1) * 0.09; stats.hitsTaken++; vhs.uniforms.uHurt.value = 0.8; sfx.thud(P.pos); void thrown;
  if (P.hp <= 0) { P.dead = 0.01; stats.falls++; sfx.crash(P.pos); $('#fade').classList.remove('clear'); }
};
function revive() {
  P.dead = 0; P.hp = 100; const c = check; P.pos.set(c[0], 0, c[1]); P.up = P.upV = 0; P.yaw = c[2] ?? 0; P.pitch = 0; P.vel.set(0, 0, 0); P.nades = Math.max(P.nades, 2); $('#fade').classList.add('clear'); vhs.uniforms.uHurt.value = 0;
  for (const m of men) if (m.state === 'rush') { m.pos.set(m.home.x, 0, m.home.z); m.to('hold'); } radio('VELÍN', 'Jeden zranený, vymenený. Skúste to znova, chlapi.');
}
/** How far a point of the floor is from a man who lies there (his whole length). */
const offBody = ([a, b], q) => { const dx = b.x - a.x, dz = b.z - a.z, k = clamp(((q.x - a.x) * dx + (q.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(a.x + dx * k - q.x, a.z + dz * k - q.z); };
/** A boot comes down on something other than the floor; the man under it lets him know. */
let lastOuch = -9;
function trod(m, k) {
  if (!m) { if (k === 'wood' || k === 'metal') sfx.impact(P.pos, k); return; }
  sfx.thud(P.pos); m.jerk = Math.max(m.jerk || 0, 0.45); if (clock - lastOuch > 7) { lastOuch = clock; yell(m, pick(['Au! Stojíš na mne!', 'Moje rebrá! Zlez zo mňa!', 'Pozor, kam šliapeš!', 'Au! Veď ležím!'])); }
}
function land(v) { if (v < 0.9) return; P.eyeV = (P.eyeV || 0) - v * 0.45; P.shake = Math.max(P.shake, Math.min(0.3, v * 0.07)); sfx.step(P.pos, true, 1.4, P.onK === 'soft' || P.onK === 'man' ? 'grass' : 'stone'); }
const fwd = () => V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)), dir = () => camera.getWorldDirection(V());
function updatePlayer(dt) {
  way?.body?.(dt); const lead = P.lead && P.body != null;          // (with a man in his hands: chodby_relay.js)
  const stick = window.__touch?.vec, f = stick ? stick.y : (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0), s = stick ? stick.x : (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  if (P.held > 0) P.held -= dt; const free = !P.dead && !locked && !P.hoist && !(P.held > 0), l = Math.max(1, Math.hypot(f, s)), run = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && f > 0 && !view.wantGuard && !P.crouch && view.mode === 'baton', sp = Math.min(P.crouch ? CFG.crouch : run ? CFG.run : view.wantGuard ? 1.5 : 2.3, P.onK ? 2.3 : 9) * (P.footK ?? 1), ownFeet = !lead && !grab && !P.hoist && !way?.ward;
  const F = lead ? V(-Math.sin(P.body), 0, -Math.cos(P.body)) : fwd(), R = V(-F.z, 0, F.x), want = free ? V().addScaledVector(F, f / l * (lead && f < 0 ? 0.6 : 1)).addScaledVector(R, s / l * (lead ? 0.45 : 1)).multiplyScalar(f || s ? Math.min(sp, P.leadMax ? (run ? P.leadMax.run : P.leadMax.walk) : 9) : 0) : V(), k = 1 - Math.exp(-(f || s ? CFG.accelGround : CFG.brakeGround) * (lead ? 0.4 : 1) * dt); P.vel.x += (want.x - P.vel.x) * k; P.vel.z += (want.z - P.vel.z) * k;
  if (P.shove) { P.vel.add(P.shove); P.shove = null; }
  // wedged between a man on the floor, a colleague and a wall: whoever pushes on for a moment gets by (they let him through, he steps over the legs)
  const x0 = P.pos.x, z0 = P.pos.z, ease = 1 - smooth(clamp(((P.wedge || 0) - 0.35) / 0.4, 0, 1)), gap = 0.12 + 0.43 * ease;
  P.pos.x += P.vel.x * dt; P.pos.z += P.vel.z * dt; const goX = P.pos.x, goZ = P.pos.z;
  if (!P.hoist) for (const m of mates) { const dx = P.pos.x - m.pos.x, dz = P.pos.z - m.pos.z, d = Math.hypot(dx, dz); if (d < gap && d > 0.01) { P.pos.x += dx / d * (gap - d); P.pos.z += dz / d * (gap - d); } }
  for (const m of men) if (!m.down && m.p.root.visible && m !== way?.ward && m !== P.hoist?.m) { const dx = P.pos.x - m.pos.x, dz = P.pos.z - m.pos.z, d = Math.hypot(dx, dz); if (d < 0.6 && d > 0.01) { P.pos.x += dx / d * (0.6 - d); P.pos.z += dz / d * (0.6 - d); } }
  if (way?.ward && !grab && !P.dead && !P.hoist) besideLying(P.pos, 0.34 * ease, 1.5 * dt);          // (alone he treads on them: chodby_step.js)
  if (way?.ward) way.ward.wedged = ease; if (keepOut) keepOut(P.pos); pass(P, ownFeet, dt); bump(P.vel, goX, goZ, P.pos, dt); lift(P, ownFeet, want, dt, { trod, land });
  { const w = Math.hypot(want.x, want.z), got = w > 0.3 ? ((P.pos.x - x0) * want.x + (P.pos.z - z0) * want.z) / w : 0, by = way?.ward ? [P.pos, way.ward.pos] : [P.pos], tight = w > 0.3 && (mates.some((m) => Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z) < 1.5) || men.some((m) => m.seg && m.p.root.visible && by.some((q) => offBody(m.seg, q) < 0.75))); P.wedge = tight && got < 0.25 * w * dt ? (P.wedge || 0) + dt : Math.max(0, (P.wedge || 0) - (tight ? 0.7 : 2) * dt); if (P.wedge > 1.2) P.wedge = 1.2; }
  // nobody runs ahead of the section into corridor C before the charge has gone off
  if (['b1', 'day', 'c', 'blaze'].includes(phase) && P.pos.x > 8.4 && P.pos.z < -28.1) { P.pos.z = -28.1; if (phase !== 'blaze' && !flag('holdC')) { tip('Počkaj, kým jednotka hodí výbušku', 3500); at(6, () => { F.holdC = 0; }); } }
  P.pos.y = 0;
  const v = Math.hypot(P.vel.x, P.vel.z); P.bob += v * dt * (run ? 0.62 : 0.78); const st = Math.floor(P.bob * 2); if (st !== P.stepAt) { P.stepAt = st; if (v > 0.35 && !(P.upV > 0)) { if (P.onK === 'soft' || P.onK === 'man') { sfx.step(P.pos, true, 0.8, 'grass'); playSound('cloth', P.pos); } else sfx.step(P.pos, true, run ? 1.3 : 0.9, P.onK ? 'wood' : 'stone'); } }
  { const to = P.dead ? 0.35 : grab ? 0.8 : P.hoist ? P.hoist.eye : P.crouch ? 1.05 : 1.68, w = P.dead ? 8 : grab ? 8.5 : 15, h = Math.min(dt, 0.05) / 2; for (let i = 0; i < 2; i++) { P.eyeV = ((P.eyeV || 0) + w * w * (to - P.eye) * h) / (1 + 2 * w * h); P.eye += P.eyeV * h; } }          // (down on a knee and up again: off slowly, settling slowly)
  P.shake = damp(P.shake, 0, 4.5, dt); P.roll = damp(P.roll, P.dead ? 0.5 : 0, 4, dt); P.kick = damp(P.kick, 0, 7, dt);
  const amp = clamp(v / 4.8, 0, 1), ph = P.bob * Math.PI * 2, sh = P.shake, t = clock * 37;
  view.bobX = Math.sin(ph) * amp; view.bobY = -Math.abs(Math.sin(ph)) * amp * 1.4; view.down = damp(view.down, P.dead || phase === 'blaze' ? 1 : 0, 6, dt); const fv = damp(camera.fov, phase === 'blaze' ? 47 : run ? 70 : 66, 3.5, dt); if (Math.abs(fv - camera.fov) > 0.01) { camera.fov = fv; camera.updateProjectionMatrix(); }
  // a man's walk, and a camera carried on a shoulder: it never stands quite still
  if (view.mode === 'pick') {          // he leans into the blow as far as the wall is, and back from one too near; the point goes in where he looks
    const F = dir(), t = F.z < -0.2 ? (DOOR.z + 0.02 - camera.position.z) / F.z + (P.pickLean || 0) : 9, far = t > 0 && t < 2.4, s = view.swing, w = s < 0 ? 0 : s < 0.45 ? 0 : s < 0.58 ? ((s - 0.45) / 0.13) ** 2 : s < 0.72 ? 1 : 1 - smooth((s - 0.72) / 0.28);
    const l = far ? clamp(t - 1, -0.3, 0.55) * w : 0; P.pickLean = l; if (s >= 0) (P.lean ||= V()).copy(F).multiplyScalar(l); view.pickD = far ? clamp(t - clamp(t - 1, -0.3, 0.55), 0.84, 1.06) : 1;
  } else P.pickLean = 0;
  if (P.lean && !grab?.S && !P.hoist && !(view.mode === 'pick' && view.swing >= 0)) { P.lean.multiplyScalar(Math.exp(-6 * dt)); if (P.lean.lengthSq() < 1e-5) P.lean = null; } const ln = P.lean || V();          // (kneeling over a man he bends after his hands)
  camera.position.set(P.pos.x + ln.x + F.z * -Math.sin(ph) * 0.02 * amp, P.eye + (P.up || 0) + ln.y + Math.abs(Math.sin(ph)) * -0.035 * amp + Math.sin(t) * 0.012 * sh, P.pos.z + ln.z + F.x * Math.sin(ph) * 0.02 * amp);
  camera.rotation.set(P.pitch + Math.sin(clock * 0.9) * 0.004 + Math.sin(t * 1.3) * 0.018 * sh + P.kick * 0.09, P.yaw + Math.sin(clock * 0.63 + 1) * 0.004 + Math.cos(t * 1.1) * 0.014 * sh, P.roll + Math.sin(ph) * 0.006 * amp + Math.sin(ph * 0.5 + 0.6) * 0.03 * (P.wob || 0) * clamp(v, 0, 1) + Math.sin(clock * 0.5) * 0.003);
  P.calm += dt; if (P.calm > 4 && !P.dead) P.hp = Math.min(100, P.hp + 11 * dt); vhs.uniforms.uHurt.value = damp(vhs.uniforms.uHurt.value, P.hp < 30 ? 0.35 : 0, 2.2, dt);
  if (P.dead) { P.dead += dt; if (P.dead > 2.2) revive(); }
  camera.updateMatrixWorld(); setListener(camera.position, V(1, 0, 0).applyQuaternion(camera.quaternion));
}
/* what the baton, the pick and the shield meet */
function strikeBaton() {
  const F = dir(), h = Math.hypot(F.x, F.z) || 1, ahead = (q, reach, cone) => { const dx = q.x - P.pos.x, dz = q.z - P.pos.z, d = Math.hypot(dx, dz); return d < reach && (dx * F.x + dz * F.z) / ((d || 1) * h) > cone ? d : 0; };
  let best = null, bd = 9; for (const m of men) { if (!m.active || m.state === 'gone') continue; const d = ahead(m.pos, 1.95, 0.6); if (d && d < bd) { bd = d; best = m; } }
  if (best) { const r = best.hurt(best.state === 'stun' ? 1.5 : 1, P.pos); if (r !== 'cover') sfx.thud(best.pos), playSound('baton', V(best.pos.x, 1.2, best.pos.z)); P.shake = 0.25; return; }
  // one who is just giving himself up, on his feet or on his knees: he drops, and from there puts his hands on his head
  { let g = null, gd = 9; for (const m of men) { if (m.state !== 'give' || m.phase >= 4 || m.fell) continue; const d = ahead(m.pos, 1.8, 0.55); if (d && d < gd) { gd = d; g = m; } } if (g && g.knock(P.pos)) { sfx.thud(g.pos), playSound('baton', V(g.pos.x, 0.9, g.pos.z)); P.shake = 0.25; beaten(g, true); return; } }
  if (way) { let led = null, ld = 9; for (const m of men) { if (!['led', 'lane'].includes(m.state)) continue; const d = ahead(m.pos, 1.8, 0.75); if (d && d < ld) { ld = d; led = m; } } if (led && way.struck(led)) { playSound('baton', V(led.pos.x, 1.2, led.pos.z)); P.shake = 0.2; hudTick(); return; } }
  // nobody on his feet in front of him and he looks down: the blow lands on the one who lies there
  if (P.pitch < -0.3) for (const m of men) if (m.down && m.state !== 'gone' && m.p.root.visible) { const d = Math.min(ahead(m.small(), 1.7, 0.45) || 9, ahead(m.pos, 1.5, 0.45) || 9); if (d < bd) { bd = d; best = m; } }
  if (best?.phase === 5) { lieAgain(best); sfx.thud(best.pos); return; }          // (he was getting up: that blow was needed)
  if (best) { best.beat(P.pos); sfx.thud(best.pos), playSound('baton', V(best.pos.x, 0.3, best.pos.z)); P.shake = 0.2; beaten(best); return; }
  const p = camera.position.clone().addScaledVector(F, 1.0), q = p.clone(); collide(q, 0.05); if (q.distanceToSquared(p) > 1e-5) { sfx.impact(p, 'wood'); P.shake = 0.15; }
}
/* A blow at a man on the floor wins nothing and costs time: his hands are not to be had, somebody must hold the player back, and the others
   behind their doors use every such moment. */
let blows = [], fortT = 0, forts = 0;
function lose(sec) { stats.lost += sec; fortT += sec; const e = $('#lostRow'); e.classList.remove('hit'); void e.offsetWidth; e.classList.add('hit'); hudTick(); if (fortT >= 15) { fortT -= 15; fortify(); } }
function beaten(m, gave = false) {
  stats.beaten++; lose(5); blows = blows.filter((t) => clock - t < 9); blows.push(clock); if (stats.beaten === 1) tip(gave ? 'Vzdával sa. Údery len zdržujú' : 'Leží. Údery len zdržujú: kryje si hlavu a ruky nedá', 4500);
  const near = mates.filter((k) => !k.foe).sort((a, b) => a.pos.distanceTo(P.pos) - b.pos.distanceTo(P.pos))[0];
  if (blows.length === 2 && near) speak(near, pick(['Nechaj ho, veď leží!', 'Už má dosť! Putá a ďalej!']));
  if (blows.length >= 4 && !(P.held > 0)) { blows = []; P.held = 3; lose(5); if (near) { if (!near.busyWith) near.go(P.pos.x + (near.pos.x > P.pos.x ? 0.7 : -0.7), P.pos.z + 0.2, P.pos.clone(), true); speak(near, 'Dosť! Spamätaj sa! Tamtí sa nám zatiaľ opevňujú!'); } tip('Kolega ťa drží', 2600); if (!flag('scold')) at(3.5, () => radio('VELÍN', 'Sokol, čo sa tam deje? Ležiacich nebiť, spútať a von. Pôjde to do hlásenia.')); }
}
/* What the time they were given is good for: the next room is better prepared. */
const NEXT = { gate: 'b1', b1: 'day', day: 'lobby', c: 'lobby', lobby: 'last', wall: 'last', pry: 'last', inner: 'last' };
function fortify() {
  const g = NEXT[phase], L = g ? group(g).filter((m) => m.active) : []; if (!L.length) return; forts++; for (const m of L) { m.hp += 0.4; m.nerve += 0.15; } const bare = L.find((m) => !m.club); if (bare) bare.arm();
  yell({ name: g === 'last' ? 'Spoza dverí' : 'Z chodby' }, pick(['Mláťa ležiacich! Nedajte sa, nič nám neodpustia!', 'Ešte tú skriňu sem! Rýchlo, kým sa zdržali!', 'Berte, čo máte po ruke! Máme čas!'])); sfx.barricade(P.pos.clone().add(V(0, 1, -7)), 0.8);
}
/* The shield as a weapon: it breaks a man's cover and throws him back, but does not bring him down. */
function strikeShield() {
  const F = dir(), h = Math.hypot(F.x, F.z) || 1; let hit = false; for (const m of men) { if (!m.active || m.state === 'gone') continue; const dx = m.pos.x - P.pos.x, dz = m.pos.z - P.pos.z, d = Math.hypot(dx, dz); if (d < 1.7 && (dx * F.x + dz * F.z) / ((d || 1) * h) > 0.5) { m.cover = 0; m.strikeT = -1; m.hurt(0.35, P.pos, 0.85); m.cool = 1.6; hit = true; } }
  if (hit) { sfx.tileShield(P.pos); P.shake = 0.4; } P.vel.addScaledVector(fwd(), 1.4);
}
/* "Na zem!": whoever is dazed, alone or has lost his nerve lies down; the others only answer back. */
let shoutT = 0;
function shout() {
  if (way) { if (!P.dead && !locked) way.shout(); return; }
  for (const m of men) if (m.state === 'give' && m.phase === 5 && m.pos.distanceTo(P.pos) < 8) { lieAgain(m); rnd() < 0.7 && yell(m, 'Dobre, ležím!'); }
  if (clock < shoutT || P.dead || locked) return; shoutT = clock + 5; say('SOKOL-1', 'Na zem! Ruky za hlavu!', { level: 'chodby', how: 'room', pos: P.pos }); line('SOKOL-1', 'Na zem! Ruky za hlavu!', '', 2600); const F = fwd(); let brave = null, down = 0;
  const L = men.filter((m) => m.active && m.state !== 'wait' && m.state !== 'gone' && m.pos.distanceTo(P.pos) < 6.5 && ((m.pos.x - P.pos.x) * F.x + (m.pos.z - P.pos.z) * F.z) / (m.pos.distanceTo(P.pos) || 1) > 0.35 && sees(V(P.pos.x, 1.7, P.pos.z), V(m.pos.x, 1.7, m.pos.z)));
  for (const m of L) { const fallen = men.filter((o) => o.group === m.group && !o.active).length, k = (m.state === 'stun' ? 0.75 : m.state === 'back' ? 0.45 : 0.12) + 0.1 * fallen + (m.hp < 1.6 ? 0.25 : 0) - 0.18 * m.nerve - 0.15 * Math.min(2, stats.beaten / 3); if (m.heard !== phase + m.state && rnd() < k && down < 2) { down++; at(0.4 + rnd() * 0.5, () => { m.tenacious = false; m.give(); }); } else brave = m; m.heard = phase + m.state; }
  if (!down && brave) at(0.9, () => yell(brave, pick(['Choď do čerta!', 'Tak si po mňa poď!', 'Ty si ľahni!'])));
}
function strikePick() {
  const F = dir(), o = camera.position, t = (DOOR.z - o.z) / F.z; if (t < 0 || F.z > -0.2) return; const x = o.x + F.x * t - DOOR.x, y = o.y + F.y * t;
  if (t > 1.35) { tip('Podíď bližšie k múru'); return; } const r = wall.hit(x, y, 2); if (r) { P.shake = r === 'door' ? 0.5 : 0.35; P.kick = -0.25; }
}
/* the stun charge */
const nades = [];
Object.assign(glass, { glass: (p) => sfx.glass(p), tinkle: (p) => sfx.tinkle(p), puff: (p, v) => puff(p, v, '#b9c0bd', 0.2, 0.8, 1.6, 0.2) });
/* What is left of a charge: the burst can, blackened, and a burn on the tiles under it. */
const burnt = [], sootMat = new THREE.MeshStandardMaterial({ color: '#1b1917', roughness: 0.85, metalness: 0.25 }), burnMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, map: (() => {
  const v = document.createElement('canvas'); v.width = v.height = 256; const g = v.getContext('2d'), d = g.createRadialGradient(128, 128, 4, 128, 128, 104); d.addColorStop(0, 'rgba(9,7,5,.95)'); d.addColorStop(0.35, 'rgba(12,9,6,.74)'); d.addColorStop(1, 'rgba(16,15,14,0)'); g.fillStyle = d; g.fillRect(0, 0, 256, 256);
  g.lineCap = 'round'; for (let i = 0; i < 46; i++) { const a = Math.random() * 6.283, r = 34 + Math.random() * 30, l = 14 + Math.random() * 48; g.strokeStyle = `rgba(13,12,11,${0.05 + Math.random() * 0.14})`; g.lineWidth = 3 + Math.random() * 15; g.beginPath(); g.moveTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); g.lineTo(128 + Math.cos(a) * (r + l), 128 + Math.sin(a) * (r + l)); g.stroke(); }
  const t = new THREE.CanvasTexture(v); t.colorSpace = THREE.SRGBColorSpace; return t; })() });
function spent(can) {
  const p = can.position; if (p.y > 0.4) { const q = V(p.x, 0.03, p.z); can.position.copy(q); } const m = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), burnMat); m.rotation.set(-Math.PI / 2, 0, rnd() * 6.28); m.position.set(p.x, 0.004, p.z); scene.add(m);
  can.traverse((o) => { if (o.isMesh) { o.material = sootMat; o.castShadow = o.receiveShadow = true; } }); if (can.userData.ring) can.userData.ring.visible = false; can.position.y = 0.028; can.rotation.set(Math.PI / 2, 0, rnd() * 6.28); can.scale.set(1.08, 0.94, 0.9); burnt.push([can, m]); if (burnt.length > 8) for (const o of burnt.shift()) scene.remove(o);
}
function throwNade() {
  if (P.nades <= 0) { tip('Výbušky došli'); return; } if (view.mode !== 'baton') return; if (!startThrow()) return; view.wantGuard = false; sfx.clack(1.8, null);
}
function letGo() {
  if (view.throwT < 0 || view.onRelease) return;
  releaseThrow(() => { P.nades--; stats.thrown++; const F = dir(), p = thrownFrom(); lob(p, arc(p, F) || F.multiplyScalar(9.6).add(V(P.vel.x * 0.5, 2.1, P.vel.z * 0.5)), 1.55); hudTick(); });
}
/** A trained throw: looking roughly at a group, the can goes over their barricade and under the ceiling, and drops among them. */
function arc(p, F) {
  if (P.pitch < -0.25 || P.pitch > 0.5) return null; const h = Math.hypot(F.x, F.z) || 1; let near = null, nd = 12.5;
  for (const m of men) { if (!m.active || !['hold', 'back', 'rush', 'hit'].includes(m.state)) continue; const x = m.pos.x - p.x, z = m.pos.z - p.z, d = Math.hypot(x, z); if (d > 3.2 && d < nd && (x * F.x + z * F.z) / (d * h) > 0.94 && sees(V(p.x, 2.2, p.z), V(m.pos.x, 2.2, m.pos.z))) { near = m; nd = d; } }
  if (!near) return null; const L = men.filter((m) => m.active && m.pos.distanceTo(near.pos) < 3), t = V(); for (const m of L) t.addScaledVector(m.pos, 1 / L.length);
  // the same flight as updateNades, tried beforehand: the arc that really ends where the most of them stand
  let best = null, bs = 0.5; const D = V(t.x - p.x, 0, t.z - p.z), dist = D.length(); D.normalize(); const q = V(), w = V(), dt = 1 / 60;
  for (let up = 0; up <= 5.2; up += 0.65) for (let sp = 5; sp <= 13; sp += 1) for (let sd = -1; sd <= 1; sd++) {
    const s = sd * 0.07, v0 = V((D.x - D.z * s) * sp, up, (D.z + D.x * s) * sp), v = v0.clone(); q.copy(p); let hit = 0;
    for (let k = 0; k < 93 && hit < 2; k++) {
      v.y -= 9.8 * dt; w.copy(q); q.addScaledVector(v, dt); if (q.y < 0.03) { q.y = 0.03; v.y *= -0.32; v.x *= 0.62; v.z *= 0.62; } if (q.y > CEIL_H - 0.05) { q.y = CEIL_H - 0.05; v.y = -Math.abs(v.y) * 0.4; hit++; }
      if (hitsBox(V(q.x, Math.max(0, q.y - 0.02), q.z))) { if (Math.hypot(w.x - p.x, w.z - p.z) < dist - 2.2) { hit = 9; break; } q.x = w.x; q.z = w.z; v.x *= -0.4; v.z *= -0.4; }
    }
    if (hit > 1) continue; let c = -hit * 0.3; for (const m of L) { const r = m.pos.distanceTo(q); if (r < 1.6 || (r < 5 && sees(V(m.pos.x, 1.5, m.pos.z), V(q.x, Math.max(0.9, q.y + 0.6), q.z)))) c += 1.4 - r / 5; } if (c > bs) { bs = c; best = v0; }
  }
  return best;
}
function lob(p, v, fuse, opt = {}) { const m = opt.can || chargeMesh(); m.position.copy(p); if (!m.parent) scene.add(m); m.visible = true; m.traverse((o) => { o.frustumCulled = false; }); nades.push({ m, v, fuse, w: V(rnd() * 12 - 6, rnd() * 4, rnd() * 12 - 6), ...opt }); }
function updateNades(dt) {
  for (let i = nades.length - 1; i >= 0; i--) {
    const n = nades[i]; n.fuse -= dt; n.v.y -= 9.8 * dt; const a = n.m.position.clone(); n.m.position.addScaledVector(n.v, dt); n.m.rotation.x += n.w.x * dt; n.m.rotation.z += n.w.z * dt;
    const p = n.m.position; if (p.y < 0.03) { p.y = 0.03; if (n.v.y < -0.8) sfx.clang(p); n.v.y *= -0.32; n.v.x *= 0.62; n.v.z *= 0.62; n.w.multiplyScalar(0.5); } if (p.y > CEIL_H - 0.05) { p.y = CEIL_H - 0.05; n.v.y = -Math.abs(n.v.y) * 0.4; }
    if (!n.free) { canFlies(n, a, (x, z, y) => !hitsBox(V(x, y, z))); const q = p.clone(); q.y = Math.max(0, p.y - 0.02); const saved = q.clone(); if (hitsBox(q)) { p.x = a.x; p.z = a.z; const ax = p.clone(); ax.x = saved.x; if (hitsBox(ax)) n.v.x *= -0.4; ax.x = p.x; ax.z = saved.z; if (hitsBox(ax)) n.v.z *= -0.4; sfx.clang(p); } }
    if (n.fuse <= 0) { nades.splice(i, 1); if (n.boom) { scene.remove(n.m); n.boom(p); } else { bang(p); spent(n.m); } }
  }
}
import { colliders } from './world.js';
import { bump } from './steps.js';
function hitsBox(p) { for (const c of colliders) { if (c.off || p.y > c.c.y + c.h.y || p.y < c.c.y - c.h.y) continue; const dx = p.x - c.c.x, dz = p.z - c.c.z, lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos; if (Math.abs(lx) < c.h.x && Math.abs(lz) < c.h.z) return true; } return false; }
let bangT = 9, duck = 0;
/* people are most of the triangles, and each is drawn three times (picture, shadow, contact shadow): the last two only near by, the
   strands of the hair never */
let thinT = 0;
function thin(dt) {
  if ((thinT -= dt) > 0) return; thinT = 0.25;
  for (const [root, pos, own] of [...men.map((m) => [m.p.root, m.pos, true]), ...mates.map((m) => [m.o.root, m.pos, false])]) {
    if (!root.visible) continue; const d = Math.hypot(pos.x - camera.position.x, pos.z - camera.position.z), was = root.userData.near, near = d < (was ? 5.5 : 5); if (was === near) continue; root.userData.near = near;
    root.traverse((o) => { if (!o.isMesh) return; const hair = o.name === 'HairStrands'; o.userData.noAO = hair || !near; if (own) o.castShadow = !hair && near; });
  }
}
/* what a charge or a falling wall leaves in the air: it hangs in the corridor, thins out and spreads over some twenty seconds */
const haze = [], CLEAR = new THREE.Color('#14110a'), SMOKE = new THREE.Color('#5d5846'); let hazeK = 0;
function smoke(x, z, k, r = 7) { haze.push({ x, z, k, r, t: 0 }); if (haze.length > 8) haze.shift(); for (let i = 0; i < 7; i++) puff(V(x + (rnd() - 0.5) * r * 0.5, 0.5 + rnd() * 1.6, z + (rnd() - 0.5) * r * 0.7), V((rnd() - 0.5) * 0.25, 0.05 + rnd() * 0.08, (rnd() - 0.5) * 0.35), '#a8a290', 1.1, 9 + rnd() * 9, 0.28, 0.2 * Math.min(1.4, k)); }
function updateHaze(dt) {
  updateFire(dt); let k = fire ? 0.8 * fire.k * Math.exp(-((Math.max(0, Math.hypot(camera.position.x - 10, camera.position.z + 48) - 4) / (5 + 9 * fire.k)) ** 2)) : 0; for (let i = haze.length - 1; i >= 0; i--) { const h = haze[i]; h.t += dt; const a = h.k * Math.min(1, h.t / 0.8) * Math.exp(-h.t / 13), r = h.r + h.t * 0.25; if (h.t > 50) { haze.splice(i, 1); continue; } k += a * Math.exp(-((Math.hypot(camera.position.x - h.x, camera.position.z - h.z) / r) ** 2)); }
  hazeK = damp(hazeK, 0.62 * (1 - Math.exp(-k * 1.3)), 2.5, dt); scene.fog.density = 0.004 + 0.15 * hazeK; scene.fog.color.copy(CLEAR).lerp(SMOKE, Math.min(1, hazeK * 1.3));
}
function bang(p, big = false) {
  smoke(p.x, p.z, big ? 1.2 : 0.75); blast(p, 6.5, (q, w) => sees(V(q.x, 1.9, q.z), w.c.clone().addScaledVector(w.n, 0.3)));      // (over the furniture, never through a wall)
  const e = camera.position, d = e.distanceTo(p), see = sees(V(e.x, e.y, e.z), V(p.x, Math.max(0.5, p.y + 0.4), p.z)), look = dir().dot(p.clone().sub(e).normalize());
  bangL.position.set(p.x, Math.max(0.9, p.y + 0.8), p.z); bangT = 0; sfx.breachBoom(p); sfx.shot(p, d < 8); P.shake = Math.max(P.shake, clamp(1.7 - d / 9, 0.3, 1.5));
  if (see) { const k = clamp(1.25 - d / 11, 0, 1) * (look > 0.2 ? 1 : 0.3) * (view.guard > 0.6 ? 0.45 : 1); vhs.uniforms.uFlash.value = Math.max(vhs.uniforms.uFlash.value, k * 1.5); ring(k); if (d < 2.2) hooks.hitPlayer(14, p); }
  else { const k = clamp(0.62 - d / 26, 0, 0.5); vhs.uniforms.uFlash.value = Math.max(vhs.uniforms.uFlash.value, k); ring(k * 0.5); }      // round a corner or behind a barricade: the walls throw it back
  for (const m of men) { if (!m.active) continue; const r = m.pos.distanceTo(p); if (r < 5.4 && (r < 1.6 || sees(V(m.pos.x, 1.5, m.pos.z), V(p.x, Math.max(0.9, p.y + 0.6), p.z)))) { m.stun(clamp(1.3 - r / 5, 0.2, 1)); stats.stunned++; } else if (r < 7.5) m.rattle(1 - r / 7.5); }
  for (let i = 0; i < (big ? 26 : 16); i++) { const a = rnd() * 6.28; puff(p.clone().add(V(0, 0.2, 0)), V(Math.cos(a) * (0.6 + rnd() * 1.4), 0.3 + rnd() * 0.9, Math.sin(a) * (0.6 + rnd() * 1.4)), '#bdb8a6', 0.4, 3 + rnd() * 3, 3.2, 0.3); }
}
/* ears after a bang: a high tone, the world dull and quiet behind it */
function ring(k) {
  const c = voiceCtx(); if (!c || k < 0.12) return; const t = c.currentTime; for (const [f, g] of [[3950, 0.05], [5870, 0.022]]) { const o = c.createOscillator(), a = c.createGain(); o.frequency.value = f; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g * k, t + 0.05); a.gain.exponentialRampToValueAtTime(0.0004, t + 1.5 + 3 * k); o.connect(a).connect(c.destination); o.start(t); o.stop(t + 1.6 + 3 * k); } duck = Math.max(duck, k);
}

/* ───────────── The door's wall, the section, the inmates ───────────── */
let wall = null, rubble = null; const mates = []; hooks.mates = mates; let sk2, sk3, sk4, sk5;
let phase = 'load', phT = 0, clock = 0, check = [0.5, 3.6, 0], locked = false, keepOut = null, slow = 1, slowWant = 1;
const PULLS = 6; let pulls = 0, beat = 0, beatHit = false, stunnedInside = false; const at = (t, fn) => plan.push({ t: clock + t, fn }); const plan = [];
function setPhase(p) { phase = p; phT = 0; hudTick(); }
const group = (g) => men.filter((m) => m.group === g), left = (g) => group(g).filter((m) => m.active).length;
/** The men walk behind the player in two files; nobody blocks his way. */
function follow(d = 1.5) { const F = fwd(), R = V(-F.z, 0, F.x); mates.forEach((m, i) => { if (m.busyWith || m.foe || m.aid) return; const t = P.pos.clone().addScaledVector(F, -d - Math.floor(i / 2) * 1.1).addScaledVector(R, i % 2 ? 0.72 : -0.72); if (Math.hypot(t.x - m.pos.x, t.z - m.pos.z) > 1.3) m.go(t.x, t.z, P.pos.clone().addScaledVector(F, 6), Math.hypot(P.vel.x, P.vel.z) > 3); }); }
/* hands on the man on the floor */
function arrest(dt) {
  for (const c of men) {
    if (c.state !== 'give' || c.phase < 4 || c.taken || (c.fromDuel && c.t < 9 && c.pos.distanceTo(P.pos) < 3)) continue; let best = null, bd = 12; const inWay = blocks(c); for (const m of mates) { if (m.busyWith || m.job || m.aid || (m.foe && m.foe !== c)) continue; const d = m.pos.distanceTo(c.pos) + (m === sk5 ? 5 : 0) + (m.kit === 'shield' && inWay ? 8 : 0); if (d < bd) { bd = d; best = m; } }
    if (best) { if (c.phase === 5) lieAgain(c); c.taken = best; best.busyWith = c; if (dragOff(c, best)) continue; const p = best.knee = kneelAt(c, best.pos); best.go(p.x, p.z, c.small(), true); best.cuffT = best.cuffK = 0; }
  }
  for (const c of men) if (c.state === 'cuffed' && !c.taken && blocks(c)) { const k = mates.filter((m) => !m.busyWith && !m.job && !m.aid && !m.foe && !m.escort && m.kit !== 'shield').sort((a, b) => a.pos.distanceTo(c.pos) - b.pos.distanceTo(c.pos))[0]; if (k && k.pos.distanceTo(c.pos) < 9 && dragOff(c, k)) { c.taken = k; k.busyWith = c; } }
  // the cuffs come before the search: while somebody lies there loose and nobody has a hand free, one breaks off, and goes back to it later
  const loose = men.some((c) => c.state === 'give' && c.phase >= 4 && !c.taken && !(c.fromDuel && c.t < 9 && c.pos.distanceTo(P.pos) < 3)); let hurry = loose && mates.find((m) => m.frisk && !m.find);
  if (!loose) for (const c of men) if (c.owed && !c.searched && !c.mine && c.state === 'cuffed' && c.bind?.home && !mates.some((m) => m.busyWith === c)) {
    const m = mates.filter((k) => !k.busyWith && !k.job && !k.aid && !k.foe && !k.pair && !k.escort && k.kit !== 'shield' && k.pos.distanceTo(c.pos) < 10).sort((a, b) => a.pos.distanceTo(c.pos) - b.pos.distanceTo(c.pos))[0]; if (!m || P.pos.distanceTo(c.pos) > 10) continue;
    c.owed = false; c.taken = m; m.busyWith = m.again = c; const p = m.knee = kneelAt(c, m.pos); m.go(p.x, p.z, c.small(), true); m.cuffT = m.cuffK = 0;
  }
  for (const m of mates) {
    if (m.drag) { dragging(m, dt); continue; }
    const c = m.busyWith; if (!c) continue; const end = () => { m.busyWith = m.again = null; m.crouch = false; m.hands = null; m.cuffK = 0; m.endFrisk(); }; m.cuffT += dt; if (c.state !== 'give' && !(c.state === 'cuffed' && (m.crouch || m.again === c) && (!c.searched || m.frisk) && !c.mine)) { end(); continue; }
    // first quite up to the place at his side, only then down on a knee; if something is in the way, as near as he gets
    if (!m.crouch) roundTo(m, c);
    if (!m.crouch) { const d = Math.hypot(m.pos.x - m.knee.x, m.pos.z - m.knee.z); m.nearT = d < 0.9 ? (m.nearT || 0) + dt : 0; if (d > 0.14 && !(m.nearT > 1.6)) { if (m.cuffT > 12) { end(); c.taken = null; } continue; } m.nearT = 0; }
    // beside him: the wrists as they come, then the two clicks
    m.crouch = true; if (c.balk > 0) continue; c.offer(); const b = c.bind, ax = c.across(), sm = c.small(), sd = Math.sign((m.pos.x - sm.x) * ax.x + (m.pos.z - sm.z) * ax.z) || 1; m.look = V(m.pos.x - ax.x * sd * 2, 0.3, m.pos.z - ax.z * sd * 2);          // square to him
    if (!m.frisk) { const k = m.knWay?.c === c && m.knWay.k, to = k ? V(sm.x + ax.x * k * 0.46, 0, sm.z + ax.z * k * 0.46) : kneelAt(c, m.pos), g = 1 - Math.exp(-5 * dt); m.pos.x += (to.x - m.pos.x) * g; m.pos.z += (to.z - m.pos.z) * g; }          // going down he settles exactly there, the wrists straight ahead of him
    m.goal = null; m.cuffK += dt; m.hands = { W: [b.wrist(0), b.wrist(1)], out: c.back(), k: smooth(clamp((m.cuffK - 0.3) / 0.6, 0, 1)) };
    if (b.t > 1.7) b.click(1); if (b.t > 2.3) { b.click(0); cuffed(c); } if (b.t > 2.75 && m.cuffK > 0.5) { if (hurry === m) { c.owed = !c.searched; hurry = null; end(); } else frisking(m, c, sd, dt, end); }
  }
}
/** A colleague goes through a man's clothes just as the player does: off his thigh, on his knees up to his shoulders, and from there down along him: collar,
    sleeves, back, hips, belt, pockets, trouser legs, ankles. What he feels under his hand he pulls out, looks at and puts away. */
function frisking(m, c, sd, dt, end) {
  if (P.pos.distanceTo(c.pos) > 12) { search(c, m); end(); return; }          // (the player is long gone: he does not stay behind for it)
  const S = m.frisk ||= new Search(c, { w: freeAt(placeAt(c, { w: 0, s: sd })) ? 0 : 1, s: sd }, { rate: RATE, from: m.pos, shift: 1.9 }), X = m.find;
  if (X) { X.t += dt; if (X.t > 2.75) m.find = null; } else { S.step(dt); if (S.t > 0) patting(c, S.t); const w = WHERE[c.item], q = S.part; if (w && !c.searched && q.id === w[1] && q.k >= w[2]) { m.find = { t: 0, g: thingMesh(c.item) }; m.find.g.visible = false; scene.add(m.find.g); search(c, m); if (rnd() < 0.5) at(0.9, () => yell(c, pick(['To nie je moje!', 'To mi tam niekto dal!', 'Hovno si našiel.']))); } }
  const p = S.spot(), F2 = S.hands(), u = c.along(), a = c.across(), l = clamp((F2.c.x - p.x) * u.x + (F2.c.z - p.z) * u.z, -0.5, 0.5) * 0.9; m.pos.x = p.x; m.pos.z = p.z; m.kneeTo = S.to; m.hands.flat = F2; m.hands.k = 1;
  m.look = V(p.x - a.x * sd * 1.2 + u.x * l, 0.3, p.z - a.z * sd * 1.2 + u.z * l);          // (his chest goes after the hands)
  if (S.turned > 0) m.look.lerp(S.farLeg.sub(p).setY(0).setLength(1.2).add(p).setY(0.3), S.turned);
  if (S.done && !m.find) { search(c, m); end(); }
}
/** To the side of him that can be got to, round his legs or his head and past the others who lie there (never to and fro over him: the nearer side was behind a bed). */
function roundTo(m, c) {
  if (m.pos.distanceTo(c.pos) > 3.2) return; const W = m.knWay; if (W && W.c === c && clock - W.t < 0.25 && clock >= W.t) return;
  const s = c.small(), a = c.across(), L = [1, -1].map((k) => { const p = V(s.x + a.x * k * 0.46, 0, s.z + a.z * k * 0.46), q = p.clone(); collide(q, 0.28); if (q.distanceTo(p) > 0.12) return null; const w = aroundWay(m.pos, p, c); return w && { k, p, q: w.q, len: w.len + (W?.c === c && W.k === k ? 0 : 0.4) }; }).filter(Boolean).sort((x, y) => x.len - y.len)[0];
  m.knWay = { c, t: clock, k: L?.k }; if (!L) return; m.knee = L.p; m.goal = { x: L.q.x, z: L.q.z }; m.arrived = false; m.path = null;
}
/** A man lies in a doorway: k goes to his feet, takes him by the ankles and drags him out of the way (chodby_lie.js); only there is he cuffed. */
function dragOff(c, k) {
  if (k.kit === 'shield' || c.dragged > 1 || !blocks(c)) return false; const p = dragPlan(c, { lying: men.filter((o) => o !== c).map((o) => o.seg).filter(Boolean) }); if (!p) return false; c.dragged = (c.dragged || 0) + 1;
  k.drag = { c, p, t: 0, st: 0, s: 0, near: 0 }; k.go(p.x, p.z, c.pos, true); k.lift = c; speak(k, pick(['Leží vo dverách, odtiahnem ho!', 'Preč s ním od dverí!', 'Zavadzia vo dverách. Beriem ho za nohy!'])); return true;
}
function dragging(m, dt) {
  const D = m.drag, c = D.c, p = D.p, u = V(Math.sin(c.p.yaw), 0, Math.cos(c.p.yaw)), next = (st) => { D.st = st; D.t = 0; }; D.t += dt; c.balk = 0;
  const over = (ok) => { m.drag = m.pull = m.haul = null; m.stoop = false; c.liftTo = 0; m.lift = null; m.arrived = true; if (ok && c.state === 'give') { const q = m.knee = kneelAt(c, m.pos); m.go(q.x, q.z, c.small(), true); m.cuffT = m.cuffK = m.nearT = 0; } else { m.busyWith = null; c.taken = null; } };
  if (!['give', 'cuffed'].includes(c.state)) return over(false);
  if (D.st === 0) { const d = Math.hypot(m.pos.x - p.x, m.pos.z - p.z); D.near = d < 0.7 ? D.near + dt : 0; if (d < 0.16 || D.near > 1.4) { m.goal = null; D.off = V(m.pos.x - p.x, 0, m.pos.z - p.z); next(1); } else if (D.t > 9) over(true); return; }
  // where he stands: behind the ankles, square to the man; what he was off when he came evens out as he bends down
  m.stoop = D.st < 4; m.look = c.pos.clone().addScaledVector(u, 1.5); D.off.multiplyScalar(Math.exp(-5 * dt));
  if (D.st === 1) { if (D.t > 0.55) m.haul = c; if (D.t > 0.9) { c.liftTo = 1; next(2); } }          // down on bent knees, the hands to the ankles, then up with them
  else if (D.st === 2) { if (D.t > 0.65) { D.a = V(c.pos.x - u.x * DRAG.feet, 0, c.pos.z - u.z * DRAG.feet); next(3); } }
  else if (D.st === 3) {          // heave by heave: he throws his weight back, the body gives, a breath
    const T = 1.05, L = 0.5, v = L / T * (1 - Math.cos(D.t / T * Math.PI * 2)) * smooth(clamp((p.far - D.s) / 0.12 + 0.25, 0, 1)), n = Math.floor(D.t / T); D.s = Math.min(p.far, D.s + v * dt); if (n !== D.n) { D.n = n; playSound('cloth', c.small()); }
    const t = trail(c.pos.x, c.pos.z, D.a.x + p.dx * D.s, D.a.z + p.dz * D.s); c.pos.x = t.x; c.pos.z = t.z; c.p.yaw = t.yaw; if (p.far - D.s < 0.015 || D.t > 14) { c.liftTo = 0; next(4); }
  } else if (D.t > 0.25) m.haul = null; if (D.st === 4 && D.t > 0.6) return over(true);
  const F = V(Math.sin(c.p.yaw), 0, Math.cos(c.p.yaw)), k = DRAG.feet + DRAG.stand, x = c.pos.x - F.x * k + D.off.x, z = c.pos.z - F.z * k + D.off.z, g = V((x - m.pos.x) / Math.max(dt, 1e-3), 0, (z - m.pos.z) / Math.max(dt, 1e-3)); if (g.length() > 1.6) g.setLength(1.6); m.pull = dt > 0 ? g : V();
}
/** Beside a lying man's hips, on the side nearer to `from` where there is room: where he stands before going down on both knees, facing him. */
function kneelAt(c, from) { const s = c.small(), a = c.across(), u = c.along(), at = (k) => V(s.x + a.x * k * 0.46, 0, s.z + a.z * k * 0.46), free = (p) => { const q = p.clone(); collide(q, 0.28); return q.distanceTo(p) < 0.12; }, [p, q] = [at(1), at(-1)].sort((x, y) => x.distanceTo(from) - y.distanceTo(from)), legs = (p) => { const d = V(p.x - s.x, 0, p.z - s.z).normalize(); d.multiplyScalar(0.4).add(p).setY(0); const q = d.clone(); collide(q, 0.12); return q.distanceTo(d) < 0.05; };          // (and room behind him for his shins)
  if (free(p) && free(q) && !legs(p) && legs(q)) return q; return free(p) || !free(q) ? p : q; }
function cuffed(c) { if (c.state === 'cuffed') return; c.cuff(); if (!c.counted) stats.cuffed++; c.counted = true; hudTick(); }
/* What he has on him is found once somebody goes through his clothes: after the cuffs, two more seconds on one's knees. */
const THINGS = ['nabrúsenú lyžicu', 'črep v handre', 'skrutkovač', 'kus drôtu na zámok'];
/* where each of them is found: what is said, the part of the search and how far into it (src/chodby_search.js) */
const WHERE = { 'nabrúsenú lyžicu': ['Pri členku', 'členok', 0.6], 'črep v handre': ['Vo vrecku', 'vrecko', 0.6], 'skrutkovač': ['Za opaskom', 'opasok', 0.7], 'kus drôtu na zámok': ['V záhybe nohavíc', 'druhá nohavica', 0.75] };
/** What it sounds and looks like when hands go over a man: cloth, and he twitches under them. */
function patting(m, t) { const n = Math.floor(t * 2.7); if (n === m.patN) return; m.patN = n; playSound('cloth', m.small()); if (rnd() < 0.35) m.jerk = Math.max(m.jerk || 0, 0.22); }
/** The thing itself, small enough for a palm: its long side along +Y. */
function thingMesh(kind) {
  const g = new THREE.Group(), add = (geo, mat, y = 0, x = 0, r) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, 0); if (r) m.rotation.set(...r); m.castShadow = true; g.add(m); return m; }, steel = M.mirror;
  if (kind === 'skrutkovač') { add(new THREE.CylinderGeometry(0.0135, 0.0165, 0.105, 12), M.wood, -0.055); add(new THREE.CylinderGeometry(0.0145, 0.0145, 0.012, 12), steel, 0.002); add(new THREE.CylinderGeometry(0.0038, 0.0038, 0.15, 8), steel, 0.075); add(new THREE.BoxGeometry(0.011, 0.018, 0.0026), steel, 0.155); }
  else if (kind === 'nabrúsenú lyžicu') { add(new THREE.BoxGeometry(0.009, 0.12, 0.002), steel, -0.03); add(new THREE.SphereGeometry(0.02, 14, 8).scale(0.95, 1.5, 0.22), steel, 0.055); }
  else if (kind === 'črep v handre') { add(new THREE.CylinderGeometry(0.014, 0.017, 0.07, 9), M.mattress || M.wood, -0.03); add(new THREE.ConeGeometry(0.019, 0.1, 3).scale(1, 1, 0.2), steel, 0.05); }
  else { add(new THREE.TorusGeometry(0.022, 0.0016, 6, 20), steel, -0.04); add(new THREE.CylinderGeometry(0.0016, 0.0016, 0.12, 6), steel, 0.04); add(new THREE.TorusGeometry(0.007, 0.0016, 6, 10, 4), steel, 0.104, 0.006); }
  return g;
}
function search(c, by) {
  if (c.searched) return; c.searched = true; if (!c.item) { if (by === P) tip('Nič nemá', 1500); return; } stats.found++; if (by === P) tip(`${WHERE[c.item]?.[0] || 'V rukáve'} mal ${c.item}`, 3200); else if (rnd() < 0.6) speak(by, `Tento mal pri sebe ${c.item}!`); sfx.clang(c.small()); c.item = null;
}
/* A man on the floor whom nobody minds and nobody has cuffed yet takes heart after a while and gets up. */
const lieAgain = (m) => { m.phase = 4; m.alone = 0; m.p.play('Prone', { fade: 0.35 }); };
function mind(dt) {
  if (!['b1', 'day', 'lobby', 'last'].includes(phase) || F.end || (phase === 'lobby' && F.door)) return; const Fd = fwd();
  for (const m of men) {
    if (m.state !== 'give' || m.phase < 4 || m.taken || m.rose || m.role === 'waverer' || m.balk > 0) { if (m.phase === 5 && m.taken) lieAgain(m); continue; }
    const dx = m.pos.x - P.pos.x, dz = m.pos.z - P.pos.z, d = Math.hypot(dx, dz) || 1, eyed = d < 1.9 || (d < 7 && (dx * Fd.x + dz * Fd.z) / d > 0.82) || mates.some((k) => k.pos.distanceTo(m.pos) < 1.8);
    if (m.phase === 5) { if (d < 1.9) { m.rose = true; lieAgain(m); tip('Ostal ležať, keď si k nemu prišiel', 2200); } continue; }
    m.alone = eyed ? 0 : (m.alone || 0) + dt; if (m.alone > 6 + (m.patience || 2) && !men.some((o) => o.state === 'give' && o.phase === 5)) { m.phase = 5; m.wait = m.t + m.p.play('GetUp', { once: true, fade: 0.4, speed: 0.8 }) * 0.92; if (!flag('roseTip')) { speak(sk5, 'Pozor, jeden vstáva! Kto ho stráži?!'); tip('Nespútaný sa zdvíha: <kbd>R</kbd> okríkni ho alebo choď k nemu', 4500); } }
    if (m.phase === 5) stats.rose++;
  }
}
/* the unit's own blows at whoever comes too near */
/* the mates do not queue behind him: at most two at a time go for a man each, never for the one he is dealing with */
/* seconds since this was first asked: the player who stays outside does not hold up the men for ever */
const since = (k) => clock - (F[k] = F[k] || clock);
const FRONT = { b1: () => pieces.b1col.off && (P.pos.z < -13.4 || since('b1Open') > 14) && ['b1', 'run'], day: () => dayKicks >= 3 && (P.pos.z < -27.6 || since('dayOpen') > 14) && ['day'], lobby: () => phT > 2.6 && ['lobby'], last: () => (F.inAt && clock - F.inAt > 0.7 || phT > 6) && ['last'] };
let frontT = 0; const cops = () => { P.face = P.yaw + Math.PI; P.busy = !!grab; for (const m of mates) { m.face = m.o.yaw; m.busy = !!m.busyWith; } return [P, ...mates]; };
/* A stormed room: everybody has his man, one is left to the player, and nobody of the unit meddles in that. Whoever is done first cuffs, then watches. */
const ROOMS = ['day', 'lobby', 'last'];
function storm(G) {
  const k = 'storm' + phase; if (!ROOMS.includes(phase)) return; const up = men.filter((m) => m.active && G.includes(m.group)); if (!F[k]) { if (!up.length) return; F[k] = clock; for (const m of mates) if (m.busyWith && !G.includes(m.busyWith.group)) { m.busyWith.taken = null; m.busyWith = null; m.crouch = false; m.hands = null; }          // who lies outside is left to those behind
    for (const m of up) if (m.state === 'wait') m.to('hold'); const mine = pairOff(up, P, mates, fwd()); if (up.length > 1) at(0.7, () => mine.active && speak(mates.find((m) => m.pair) || sk4, pick(['Každý jedného! Ten pred tebou je tvoj!', 'Rozdeliť! Toho v strede máš ty!']))); }
  if (P.duel && !P.duel.active) P.duel = null;
  for (const m of mates) if (m.pair && !m.pair.active) m.pair = null;
  // a man left over (more of them than of the unit, or his opponent was knocked back) goes to whoever is free
  for (const c of up) if (!c.duel && !mates.some((m) => m.pair === c)) { const m = mates.filter((q) => !q.pair && !q.busyWith).sort((a, b) => a.pos.distanceTo(c.pos) - b.pos.distanceTo(c.pos))[0]; if (m) { m.pair = c; m.foeT = 0; } }
  if (P.duel && clock - F[k] > 45 && !up.some((c) => !c.duel)) { P.duel.duel = false; P.duel = null; }          // he cannot manage: one of them helps
}
function engage(dt) {
  const G = FRONT[phase]?.(), drop = (m) => { m.foe = null; m.look = null; m.goal = null; m.run = false; m.foeT = 0; }; if (G) storm(G); if (!G) for (const m of mates) m.pair = null;
  for (const m of mates) if (m.foe && (!G || !m.foe.active || m.foe.duel || (m.foeT > 9 && m.pair !== m.foe) || m.busyWith)) drop(m); if (!G || P.dead) return; frontT -= dt;
  for (const m of mates) if (m.pair && !m.foe && !m.busyWith && !m.job) { m.foe = m.pair; m.foeT = 0; m.path = null; m.arrived = false; }
  for (const m of mates) if (m.foe) {          // up to his man on his own side of him, then round him: not all from the door
    const c = m.foe, d = m.pos.distanceTo(c.pos); m.foeT += dt; m.look = c.pos; const s = m.sideOf = m.sideOf || (rnd() < 0.5 ? -1 : 1), a = Math.atan2(m.pos.x - c.pos.x, m.pos.z - c.pos.z) + s * clamp(d / 5, 0.12, 0.7), r = d > 2.6 ? 1.6 : 0.98; let x = c.pos.x + Math.sin(a) * r, z = c.pos.z + Math.cos(a) * r; if (!walkable(x, z, x, z)) { m.sideOf = -s; x = c.pos.x + (m.pos.x - c.pos.x) * 0.95 / (d || 1); z = c.pos.z + (m.pos.z - c.pos.z) * 0.95 / (d || 1); }
    m.goal = d > 1.2 || m.foeT % 2.4 < 0.9 ? { x, z } : null; m.run = d > 2.5; m.arrived = false;
  }
  if (P.duel?.active && ROOMS.includes(phase)) return;
  if (frontT > 0 || mates.filter((m) => m.foe).length > 1) return; frontT = 0.9 + rnd() * 0.8; const Fd = fwd(); let best = null, bd = 9, who = null;
  for (const c of men) { if (!c.active || c.duel || c.state === 'wait' || !G.includes(c.group) || mates.some((m) => m.foe === c)) continue; const dx = c.pos.x - P.pos.x, dz = c.pos.z - P.pos.z, pd = Math.hypot(dx, dz); if (pd < 2.4 && (dx * Fd.x + dz * Fd.z) / pd > 0.4) continue;
    for (const m of mates) { if (m.busyWith || m.job || m.foe || m.aid) continue; const d = m.pos.distanceTo(c.pos) + (m === sk5 ? 0 : 0.8); if (d < bd) { bd = d; best = c; who = m; } } }
  if (best) { who.foe = best; who.foeT = 0; who.path = null; who.arrived = false; if (rnd() < 0.4) speak(who, pick(['Toho mám ja!', 'Na zem! Ruky za hlavu!', 'Idem zľava, kry ma!', 'Pusti to! Na zem!'])); }
}
function matesFight(dt) {
  engage(dt); for (const m of mates) { m.cool = (m.cool || 0) - dt; if (m.cool > 0 || m.busyWith) continue; for (const c of men) if (!c.duel && ((c.state === 'rush' && (!c.mark || c.mark === m || way?.deed?.by === m)) || c.state === 'back' || (m.foe === c && c.active)) && !(m.foe && m.foe !== c)) { const d = m.pos.distanceTo(c.pos); if (d < 1.7) { m.cool = 1.4 + rnd() * 0.9; m.look = c.pos; const late = m.strike(); m.wantRaise = 1; at(BLOW.hit * BLOW.T + late, () => { m.wantRaise = 0; if (c.active && m.pos.distanceTo(c.pos) < 1.9) { if (c.hurt(0.7, m.pos) !== 'cover') sfx.thud(c.pos), playSound('baton', V(c.pos.x, 1.2, c.pos.z)); } }); break; } } }
}

/* furniture that gives way: pieces fly or are dragged aside */
const flying = [];
function shoveAway(list, dirV, speed = 2.4) { for (const g of list) flying.push({ g, v: dirV.clone().multiplyScalar(speed * (0.6 + rnd() * 0.8)).add(V((rnd() - 0.5) * 1.6, 1 + rnd() * 1.6, 0)), w: V((rnd() - 0.5) * 3, (rnd() - 0.5) * 3, (rnd() - 0.5) * 3), t: 0 }); }
/* heavy furniture dragged aside: to a place along the wall, where it stays in the way */
const slides = [];
function slideTo(g, x, z, ry, col, dur = 0.9, y = 0) { slides.push({ g, a: [g.position.x, g.position.y, g.position.z, g.rotation.y, g.rotation.x, g.rotation.z], b: [x, y, z, ry, 0, 0], t: 0, dur, col }); }
function updateFlying(dt) {
  for (let i = slides.length - 1; i >= 0; i--) { const s = slides[i]; s.t += dt / s.dur; const k = smooth(clamp(s.t, 0, 1)), v = s.a.map((q, j) => lerp(q, s.b[j], k)); s.g.position.set(v[0], v[1] + Math.sin(k * Math.PI) * 0.06, v[2]); s.g.rotation.set(v[4], v[3], v[5], 'YXZ'); if (s.t >= 1) { slides.splice(i, 1); if (s.col) { s.g.userData.slid = addCollider(V(v[0], s.col[1] / 2, v[2]), V(s.col[0] / 2, s.col[1] / 2, s.col[2] / 2), v[3]); if (s.col[1] < 0.85) s.g.userData.slid.tread = { h: s.col[1], k: 'wood' }; navDirty(v[0], v[2], 1.6); } } }
  for (let i = flying.length - 1; i >= 0; i--) { const f = flying[i], o = f.g; f.t += dt; f.v.y -= 9.8 * dt; o.position.addScaledVector(f.v, dt); o.rotation.x += f.w.x * dt; o.rotation.y += f.w.y * dt; o.rotation.z += f.w.z * dt;
    // once it has hit the floor it falls onto its nearest face, nothing stays balanced on an edge
    if (f.n >= 2) { const u = V(0, 1, 0).applyQuaternion(o.quaternion.clone().invert()), ax = [Math.abs(u.x), Math.abs(u.y), Math.abs(u.z)], k = ax.indexOf(Math.max(...ax)), t = V().setComponent(k, Math.sign(u.getComponent(k)) || 1).applyQuaternion(o.quaternion), q = new THREE.Quaternion().setFromUnitVectors(t, V(0, 1, 0)), a = 2 * Math.acos(Math.min(1, Math.abs(q.w))); f.w.set(0, 0, 0); f.tip = Math.min(6, (f.tip || 0.6) + 9 * dt); if (a > 0.004) { o.quaternion.premultiply(new THREE.Quaternion().slerp(q, Math.min(1, f.tip * dt / a))); f.n = Math.min(f.n, 6); } }
    if (!f.box) { f.box = new THREE.Box3(); } o.updateMatrixWorld(true); f.box.setFromObject(o); if (f.box.min.y < 0) { o.position.y -= f.box.min.y; if (f.v.y < -1) sfx.barricade(o.position, 0.7); f.v.y *= -0.15; f.v.x *= 0.7; f.v.z *= 0.7; f.w.multiplyScalar(0.55); f.n = (f.n || 0) + 1; } if (f.lim) f.lim(o); if (f.n > 8 || f.t > 7) flying.splice(i, 1); }
}

/* ───────────── E: what can be done here ───────────── */
let act = null;
const ACTIONS = [
  { id: 'cuff', near: () => men.find((m) => m.state === 'give' && m.phase >= 4 && (!m.taken || m.taken === 'P') && !grab && Math.min(m.pos.distanceTo(P.pos), m.small().distanceTo(P.pos)) < 1.7) || men.find((m) => m.state === 'stun' && m.pos.distanceTo(P.pos) < 1.4), text: (m) => (m.state === 'stun' ? 'Zložiť na zem' : m.balk > 0 ? 'Kryje si hlavu, počkaj' : 'Spútať'), hold: 0.45, run: (m) => { if (m.state === 'stun') m.give(); else if (m.balk > 0) lose(1); else { m.offer(); grab = { m, t: Math.max(0, m.bind.t - 0.1), up: P.pitch, yaw: P.yaw }; m.taken = 'P'; rise = null; } } },
  { id: 'search', near: () => !grab && men.find((m) => m.state === 'cuffed' && m.mine && !m.searched && m.bind?.home && m.small().distanceTo(P.pos) < 1.7), text: () => 'Prehľadať', hold: 0.3, run: (m) => { grab = { m, t: CUFF.end, up: P.pitch, yaw: P.yaw }; rise = null; } },
  { id: 'out', near: () => (!grab && way?.action()) || null, text: (w) => w.text, hold: 0.5, run: (w) => { w.run(); hudTick(); } },
  { id: 'b1', near: () => !pieces.b1col.off && phase === 'b1' && Math.abs(P.pos.x) < 1.6 && P.pos.z < -11.2 && P.pos.z > -12.8, text: () => 'Rozobrať barikádu', hold: 3.4, tick: (k) => { if (Math.floor(k * 9) !== act.beat) { act.beat = Math.floor(k * 9); sfx.barricade(V(0, 1, -13), 1 - k); const g = pick(pieces.b1); g.position.x += (rnd() - 0.5) * 0.05; g.rotation.z += (rnd() - 0.5) * 0.06; P.shake = 0.2; } }, run: openB1 },
  { id: 'day', near: () => phase === 'day' && dayKicks < 3 && Math.abs(P.pos.x) < 1.2 && P.pos.z < -25.6 && P.pos.z > -27, text: () => 'Vykopnúť dvere', hold: 0, run: kickDay },
  { id: 'wash', near: () => !doors.wash.isOpen() && Math.hypot(P.pos.x + 10, P.pos.z + 26.6) < 1.3, text: () => 'Otvoriť umyváreň', hold: 0.4, run: () => { doors.wash.set(1, 5); sfx.slam(V(-10, 1, -27.1)); at(0.9, () => yell({ name: 'Väzeň' }, 'Ja nič! Ja som sa len skryl, zavreli ma sem!')); } },
  { id: 'civil', near: () => men.find((m) => m.state === 'civil' && !m.freed && m.pos.distanceTo(P.pos) < 1.8), text: () => 'Poslať ho von', hold: 0.6, run: (m) => { m.freed = true; stats.civil++; line('SOKOL-1', 'Pokojne. Pôjdeš po chodbe k schodom, ruky maj hore. Tam ťa prevezmú.'); m.runTo(0, 3.5, 'gone', 1.4); } },
  { id: 'pick', near: () => phase === 'wall' && view.mode === 'baton' && Math.hypot(P.pos.x - DOOR.x, P.pos.z - DOOR.z) < 3.6, text: () => 'Vziať čakan', hold: 0, run: () => { setTool('pick'); wall.showMarks(); tip('<kbd>ľavé tlačidlo</kbd> sekaj do krížikov okolo zárubne', 6000); } },
  { id: 'inner', near: () => phase === 'inner' && Math.abs(P.pos.x - DOOR.x) < 1.3 && P.pos.z < DOOR.z + 1.3, text: () => 'Odtlačiť skrine a postele', hold: 2.2, tick: (k) => { if (Math.floor(k * 7) !== act.beat) { act.beat = Math.floor(k * 7); sfx.barricade(V(DOOR.x, 1, DOOR.z - 0.8), 1 - k); P.shake = 0.25; for (const g of inner) g.position.z -= 0.03; } }, run: openInner },
];
/* He goes down on one knee beside the man, catches the wrists as they come behind his back and closes the cuffs on them, one and then the other.
   Any step, blow or throw ends it; before the first click the man is then still to be cuffed. */
const LEAD = 0.55, RATE = 1.3;          // how fast he goes through the parts of the search (src/chodby_search.js)
/** When the search is over (s of grab.t). */
const searchEnd = (g) => CUFF.end + (g.S ? LEAD + g.S.T / RATE : 0.05);
let grab = null, rise = null;          // rise: the look he had before, given back unless he moves the mouse himself
function updateGrab(dt) {
  if (grab) {
    const m = grab.m, c = m.small(), b = m.bind; if (grab.fight != null) struggle(dt); else if (grab.found != null) finding(dt); else grab.t += dt; if (!grab) return; m.mine = true; const dx = c.x - P.pos.x, dz = c.z - P.pos.z, d = Math.hypot(dx, dz) || 1, t = grab.t;
    if (t > CUFF.end && !grab.S && !(m.searched && !grab.got) && !P.dead) grab.S = new Search(m, nearest(m, P.pos, mates.map((k) => k.pos)));
    if (t >= (m.searched && !grab.got ? CUFF.end : searchEnd(grab)) || P.dead || locked || d > 2.3 || view.swing >= 0 || view.throwT >= 0 || view.mode !== 'baton' || view.wantGuard || ['KeyW', 'KeyS', 'KeyA', 'KeyD'].some((k) => keys.has(k)) || Math.hypot(window.__touch?.vec?.x || 0, window.__touch?.vec?.y || 0) > 0.4) {
      if (grab.fight != null) { broke(m); return; } if (grab.S && t >= searchEnd(grab)) { if (grab.got) m.searched = true; else search(m, P); } else if (grab.got) m.searched = true; stash(); dismiss(grab.aide); if (b.side.some((o) => o.clicked)) { cuffed(m); if (!m.searched && !flag('patTip')) tip('Spútaný, ale neprehľadaný. Pri vyvádzaní sa to môže vypomstiť', 4200); } else m.taken = null; rise = { to: Math.max(-0.12, grab.up), yaw: grab.yaw, t: 0.9 }; grab = null;
    } else {
      // by his shoulder, on the side he came from: from there both wrists lie open in front of him
      const side = m.across(), S = grab.S, s = grab.s = S ? S.s : grab.s || Math.sign(-dx * side.x - dz * side.z) || 1, u = m.along(), pt = Math.max(0, (t - CUFF.end - LEAD) * RATE); if (S) S.t = clamp(pt, 0, S.T);
      const F2 = S ? (grab.fr = S.hands()) : null, k = 1 - Math.exp(-5 * dt);
      // for the search he is drawn to one of the six places round him and stays kneeling there; only his shoulders go after the hands
      if (S) {
        const q = S.spot(); grab.in ||= { p: P.pos.clone(), t: 0 }; grab.in.t += dt; const e = cubic(clamp(grab.in.t / 0.95, 0, 1)); P.pos.x = lerp(grab.in.p.x, q.x, e); P.pos.z = lerp(grab.in.p.z, q.z, e); const l = V(F2.c.x - q.x, 0, F2.c.z - q.z), L = l.length() || 1; l.multiplyScalar(clamp((L - 0.42) * 0.8, -0.14, 0.3) * e / L); (P.lean ||= V()).lerp(l.setY(L > 0.42 ? -0.45 * l.length() : 0), 1 - Math.exp(-6 * dt));
      } else { const tx = c.x + side.x * s * 0.2 + u.x * 0.46, tz = c.z + side.z * s * 0.2 + u.z * 0.46; P.pos.x += (tx - P.pos.x) * k; P.pos.z += (tz - P.pos.z) * k; collide(P.pos, 0.22); }
      const W = [b.wrist(0), b.wrist(1)], mid = W[0].p.clone().lerp(W[1].p, 0.5), look = grab.offer != null && grab.aide ? givePoint(grab.aide).lerp(grab.aide.pos.clone().setY(0.62), 0.3) : F2 ? (grab.eyeAt = (grab.eyeAt || F2.c.clone()).lerp(F2.c, 1 - Math.exp(-3.5 * dt))).clone() : c.clone().lerp(mid, b.home ? 0.7 : 0.2), lx = look.x - P.pos.x, lz = look.z - P.pos.z, ld = Math.hypot(lx, lz) || 1;
      const ty = Math.atan2(-lx, -lz); P.yaw += wrapAngle(ty - P.yaw) * k; P.pitch += (-Math.atan2(P.eye - look.y, ld) + 0.1 - P.pitch) * k;
      // which wrist is for which hand is settled by where he will kneel, not by where he happens to look while he turns there
      if (!grab.set && (P.eye < 1.2 || t > 0.5)) { const q = side.clone().multiplyScalar(s * 0.2).addScaledVector(u, 0.46); grab.l = q.z * side.x - q.x * side.z > 0 ? 0 : 1; grab.set = {}; }
      if (F2 && !m.searched && grab.aide === undefined) grab.aide = findAide(m, F2, u, side); if (F2 && grab.aide) aideFollows(grab.aide, F2, u, side);
      if (F2 && grab.found == null) { patting(m, pt); const w = WHERE[m.item], q = S.part; if (w && !m.searched && q.id === w[1] && q.k >= w[2] && !grab.got) { grab.got = true; grab.found = 0; grab.thing = thingMesh(m.item); scene.add(grab.thing); grab.thing.visible = false; search(m, P); if (rnd() < 0.8) yell(m, pick(['To nie je moje!', 'To mi tam niekto dal!', 'Hovno si našiel.'])); } }
      if (grab.set) { const L = grab.l, R = 1 - L; if (t > CUFF.first) b.click(R); if (t > 1.8 && t < CUFF.second && !grab.tried) { grab.tried = true; if (canFight() && rnd() < m.temper) { grab.fight = 0.5; yell(m, pick(['Pusti! Pusti ma!', 'Mňa nespútaš!'])); m.fought = (m.fought || 0) + 1; } } if (t > CUFF.second) { b.click(L); cuffed(m); }
        view.cuffing = Object.assign(grab.set, { t, W: [W[L], W[R]], al: 1 - smooth(clamp((Math.abs(wrapAngle(ty - P.yaw)) - 0.15) / 0.45, 0, 1)), out: m.back(), on: b.side[R].clicked, lock: b.lock(R) }); }
    }
  }
  if (!grab) view.cuffing = null; else if (grab.t > CUFF.end && grab.set) view.cuffing = null;
  if (rise) { P.pitch = damp(P.pitch, rise.to, 7, dt); P.yaw += wrapAngle(rise.yaw - P.yaw) * (1 - Math.exp(-6 * dt)); if ((rise.t -= dt) <= 0) rise = null; }
  view.heave = null; view.frisk = null; graspT -= dt; if (grab && !view.cuffing && grab.set && grab.fr) {          // a palm on either side of him; what he feels under the right one he pulls out and holds up to the lamp
    const [a, c] = grab.fr, r = V(Math.cos(P.yaw), 0, -Math.sin(P.yaw)), X = grab.S.m.across().multiplyScalar(-grab.S.s), aR = grab.S.m.along().dot(V(-X.z, 0, X.x)) > 0, R = { ...(aR ? a : c) }, L = { ...(aR ? c : a) }; view.cuff = null;
    if (grab.found != null) {          // digs it out with small tugs, holds it up to the lamp and turns it, then the handle to the colleague
      const q = grab.found, up = smooth(clamp((q - 0.55) / 0.5, 0, 1)), o = grab.offer != null ? smooth(clamp(grab.offer / 0.6, 0, 1)) : 0, away = grab.offer != null ? smooth(clamp((grab.offer - 1.2) / 0.35, 0, 1)) : 0, tuck = smooth(clamp((grab.tuck || 0) / 0.6, 0, 1)), F = fwd(), dn = V(0, -1, 0), show = V(P.pos.x, P.eye - 0.17, P.pos.z).addScaledVector(F, 0.4).addScaledVector(r, 0.07);
      if (up <= 0) { R.p = R.p.clone().addScaledVector(R.n, -0.014 + 0.012 * Math.sin(q * 26)); R.c = 0.35 + 0.65 * clamp(q / 0.4, 0, 1); }
      else {
        const turn = 0.55 * Math.sin(Math.max(0, q - 0.95) * 3.2) * (1 - o), f = r.clone().multiplyScalar(-Math.cos(turn)).addScaledVector(F, 0.35 + Math.sin(turn)).normalize().lerp(F.clone().addScaledVector(r, -0.2).addScaledVector(dn, -0.3), o), ax = dn.clone().addScaledVector(F, 0.18).normalize().lerp(giveDir().negate(), o).normalize(); f.addScaledVector(ax, -ax.dot(f)).normalize();
        const to = R.p.clone().lerp(show, up); if (grab.aide && o) to.lerp(givePoint(grab.aide).addScaledVector(giveDir(), -0.055), o); if (away) to.addScaledVector(F, -0.12 * away).addScaledVector(dn, 0.06 * away); if (tuck) to.addScaledVector(dn, 0.5 * tuck).addScaledVector(F, -0.3 * tuck).addScaledVector(r, 0.15 * tuck); R.p = to; R.f = f; R.n = V().crossVectors(ax, f); R.exact = true; R.up = 0; R.c = 1 - 0.85 * away - 0.45 * Math.sin(Math.PI * o);
      }
    }
    view.frisk = { R: { k: 1, ...R }, L: { k: 1, ...L } };
  } else if (!grab && graspT > 0) { view.cuff = graspAt; view.heave = { w: 0.09, push: -0.02, tip: -0.2, grip: 'grip' }; } else if (!grab) { view.cuff = null; const id = act?.a.id;          // both hands on the furniture he pulls apart or pushes away
    if ((id === 'b1' || id === 'inner') && keys.has('KeyE') && !act.done && !P.dead) { const F = fwd(); view.heave = id === 'b1' ? { w: 0.2, push: 0.1, tip: -0.2 } : { w: 0.17, push: -0.08, tip: 1.05, grip: 'open' }; const r = id === 'b1' ? 0.67 : 0.56; view.cuff = V(P.pos.x + F.x * r, id === 'b1' ? 1.43 : 1.42, P.pos.z + F.z * r); } }
}
/* What he has pulled out he looks at, and then it goes from hand to hand: the colleague kneels down opposite, takes it by the handle and puts it away.
   With nobody near he puts it into his own pocket. */
const LOOK = 2.1, takers = [];
function findAide(m, F2, u, side) {
  const k = mates.filter((q) => q.kit !== 'shield' && q.o.root.visible && !q.busyWith && !q.foe && !q.charge && !q.struggle && !q.lift && !q.take && q.pos.distanceTo(m.pos) < 9 && findPath(q.pos.x, q.pos.z, m.pos.x, m.pos.z)).sort((a, b) => a.pos.distanceTo(m.pos) - b.pos.distanceTo(m.pos)).find((q) => { q.spot = null; return aideSpot(q, F2, u, side); }); if (k) k.aid = m; return k || null;
}
function dismiss(k) { if (!k || takers.some((q) => q.k === k)) return; k.aid = null; k.spot = k.plan = null; k.o.lookUp = null; k.crouch = false; k.take = null; k.goal = null; }
/* The next step of a colleague who comes to help: round the player (never through his eyes), round the man on the floor and whatever stands there.
   A small search over squares of 12 cm; null = there is no such way. */
function aroundWay(from, to, m) {
  const C = 0.12, sm = m.small(), u = m.along(), x0 = Math.min(from.x, to.x) - 1.8, z0 = Math.min(from.z, to.z) - 1.8, NX = Math.ceil((Math.abs(to.x - from.x) + 3.6) / C), NZ = Math.ceil((Math.abs(to.z - from.z) + 3.6) / C);
  if (NX * NZ > 9000) return null; const others = men.filter((o) => o !== m && o.seg && o.p.root.visible && o.pos.distanceTo(m.pos) < 5).map((o) => o.seg);
  const bad = (x, z) => {
    if (Math.hypot(x - to.x, z - to.z) < 0.2) return false;
    const near = Math.hypot(x - from.x, z - from.z) < 0.3, t = clamp((x - sm.x) * u.x + (z - sm.z) * u.z, -1, 0.9);
    if (!near && others.some((g) => offBody(g, { x, z }) < 0.3)) return true;
    if (!near && (Math.hypot(x - P.pos.x, z - P.pos.z) < 0.66 || Math.hypot(x - sm.x - u.x * t, z - sm.z - u.z * t) < 0.3)) return true;
    const q = V(x, 0, z); collide(q, 0.28); return Math.hypot(q.x - x, q.z - z) > 0.06;
  };
  const open = (a, b) => { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.07); for (let i = 1; i <= n; i++) if (bad(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false; return true; };
  const near = (b) => { const d = Math.hypot(b.x - from.x, b.z - from.z); return d > 0.45 ? V(from.x + (b.x - from.x) * 0.45 / d, 0, from.z + (b.z - from.z) * 0.45 / d) : b; };          // short steps: his own path finding would take him elsewhere
  if (open(from, to)) return { q: near(to), len: Math.hypot(to.x - from.x, to.z - from.z) };
  const at = (i) => V(x0 + (i % NX + 0.5) * C, 0, z0 + (Math.floor(i / NX) + 0.5) * C), cell = (q) => clamp(Math.floor((q.x - x0) / C), 0, NX - 1) + NX * clamp(Math.floor((q.z - z0) / C), 0, NZ - 1);
  const start = cell(from), end = cell(to), cost = new Map([[start, 0]]), back = new Map(), todo = new Map([[start, 0]]), shut = new Set();
  while (todo.size) {
    let c = -1, f = Infinity; for (const [i, v] of todo) if (v < f) { f = v; c = i; } todo.delete(c); shut.add(c); if (c === end) break;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const x = c % NX + dx, z = Math.floor(c / NX) + dz, i = x + NX * z; if ((!dx && !dz) || x < 0 || z < 0 || x >= NX || z >= NZ || shut.has(i)) continue;
      const q = at(i), g = cost.get(c) + Math.hypot(dx, dz) * C; if (g >= (cost.get(i) ?? Infinity) || bad(q.x, q.z)) continue;
      cost.set(i, g); back.set(i, c); todo.set(i, g + Math.hypot(q.x - to.x, q.z - to.z));
    }
  }
  if (!back.has(end)) return null;
  const way = [to]; for (let i = back.get(end); i !== start && i != null; i = back.get(i)) way.unshift(at(i));
  let n = 0; while (n + 1 < way.length && open(from, way[n + 1])) n++;
  return { q: near(way[n]), len: cost.get(end) };
}
/* Where the colleague kneels to take it: across the man from me; if there is no clean way there, at his head or feet, or beside me. */
function aideSpot(k, F2, u, side) {
  const at = (q, w) => V(F2.c.x + u.x * w - side.x * grab.s * q, 0, F2.c.z + u.z * w - side.z * grab.s * q), free = (p) => { const q = p.clone(); collide(q, 0.28); return q.distanceTo(p) < 0.06; };
  const spots = [at(0.56, 0.34), at(0.56, 0.05), at(0.5, 0.7), at(0.2, 1.2), at(0.25, -0.85), at(-0.62, 0.82), at(-0.62, -0.7)];
  const way = (i) => { const p = spots[i], d = Math.hypot(p.x - P.pos.x, p.z - P.pos.z); return d > 0.64 && d < 1.42 && free(p) ? aroundWay(k.pos, p, grab.m) : null; };
  let w = k.spot != null ? way(k.spot) : null;
  if (!w) { let best = Infinity; k.spot = null; for (let i = 0; i < spots.length; i++) { const v = way(i); if (!v) continue; const c = v.len + (i < 3 ? 0 : i < 5 ? 0.5 : 1); if (c < best) { best = c; w = v; k.spot = i; } } }
  return w ? [spots[k.spot], w.q] : null;
}
function aideFollows(k, F2, u, side) {          // there he goes, moving along with me
  if (!k.plan || clock - k.plan.t > 0.2 || clock < k.plan.t) k.plan = { t: clock, r: aideSpot(k, F2, u, side) };          // the search is not worth doing every frame
  let r = k.plan.r; if (r && grab.found == null) {          // until there is something to hand over he stands a step off, not over the man (his legs were all that I saw)
    const [p] = r, w = (p.x - F2.c.x) * u.x + (p.z - F2.c.z) * u.z, o = V(p.x - F2.c.x - u.x * w, 0, p.z - F2.c.z - u.z * w), l = o.length() || 1, b = [0.85, 0.65, 0.45, 0.25].map((g) => V(p.x + o.x / l * g + u.x * 0.25, 0, p.z + o.z / l * g + u.z * 0.25)).find((q) => { const c = q.clone(); collide(c, 0.28); return c.distanceTo(q) < 0.06 && walkable(p.x, p.z, q.x, q.z) && !men.some((m) => m !== grab.m && m.seg && offBody(m.seg, q) < 0.4); });
    if (b) r = [b, Math.hypot(k.pos.x - b.x, k.pos.z - b.z) < 1.2 && walkable(k.pos.x, k.pos.z, b.x, b.z) ? b : r[1]]; }
  const p = r ? r[0] : k.pos, q = r ? r[1] : k.pos, d = Math.hypot(p.x - k.pos.x, p.z - k.pos.z);
  k.goal = { x: q.x, z: q.z }; if (d > 0.18) k.arrived = false; k.run = d > 3; k.look = P.pos; k.calm = true; k.hold = null; k.crouch = grab.found != null && !!r && d < 0.7; k.wantRaise = 0; k.o.lookUp = grab.found != null ? -0.45 : null;          // he looks at what is being handed to him, not at me
}
function finding(dt) {
  const g = grab, k = g.aide, d = k ? Math.hypot(k.pos.x - P.pos.x, k.pos.z - P.pos.z) : 9; g.found += dt;
  if (g.offer == null) { if (k && g.found > 0.9 && !g.asked) { g.asked = true; speak(k, pick(['Ukáž. Daj to sem.', 'Podaj mi to, zapíšem to.', 'No pozrime sa. Daj sem.'])); } if (k && d < 1.45 && k.crouch && g.found > LOOK) { g.offer = 0; k.take = { p: handleAt(k), y: giveDir().negate() }; } else if (g.found > LOOK + (k ? 2.5 : 0)) { g.tuck = (g.tuck || 0) + dt; if (g.tuck > 0.75) { stash(); g.found = null; } } return; }
  g.offer += dt; if (k.take) { k.take.p.copy(handleAt(k)); k.take.y = giveDir().negate(); k.take.shut = g.offer > 0.8; } if (g.offer > 1.05 && !g.given) { g.given = true; playSound('cloth', k.pos); takers.push({ k, g: g.thing, t: 0, p: g.thing.position.clone(), q: g.thing.quaternion.clone() }); g.thing = null; } if (g.offer > 1.55) { g.found = null; g.aide = null; }
}
/** Half way between the two of them, a little lower than their chests. */
const givePoint = (k) => { const x = k.pos.x - P.pos.x, z = k.pos.z - P.pos.z, d = Math.hypot(x, z) || 1, r = Math.min(0.5, d * 0.5); return V(P.pos.x + x / d * r, 0.68, P.pos.z + z / d * r); };
/** The way the handle points to him: up and forward, a little across, so that both hands and the thing between them are seen. */
const giveDir = () => fwd().multiplyScalar(0.12).add(V(-Math.cos(P.yaw) * 0.74, 0.5, Math.sin(P.yaw) * 0.74)).normalize(), handleAt = (k) => givePoint(k).addScaledVector(giveDir(), 0.085);
function stash() { if (grab?.thing) { scene.remove(grab.thing); grab.thing = null; } }
/** The thing lies in the hand that holds it, wherever the hand has just got to (called when both of them are posed). */
const _Y = V(0, 1, 0), _tq = new THREE.Quaternion();
function updateThing(dt) {
  const g = grab?.thing; if (g) { g.visible = grab.found > 0.5; const h = gripPoint('Right'), o = smooth(clamp((grab.offer ?? 0) / 0.55, 0, 1)), F = fwd(), y = h.y.clone().applyAxisAngle(F.addScaledVector(h.y, -F.dot(h.y)).normalize(), Math.PI * o); g.quaternion.setFromUnitVectors(_Y, y); g.position.copy(h.p).addScaledVector(y, lerp(0.05, -0.085, o));          /* turned round in the fingers: he holds it by the point and the handle goes to the other one */ }
  for (let i = takers.length - 1; i >= 0; i--) {
    const T = takers[i], { k } = T; T.t += dt; if (k.took) { const w = smooth(clamp(T.t / 0.22, 0, 1)); T.g.position.copy(T.p).lerp(k.took.p.clone().addScaledVector(k.took.y, 0.055), w); T.g.quaternion.copy(T.q).slerp(_tq.setFromUnitVectors(_Y, k.took.y), w); }
    if (T.t > 0.45 && k.take) { k.take.y = null; const a = k.o.yaw, L = V(Math.cos(a), 0, -Math.sin(a)); k.take.p.copy(k.pos).addScaledVector(L, 0.25).add(V(Math.sin(a) * 0.12, 0.6, Math.cos(a) * 0.12)); } if (T.t > 1.35) { T.g.visible = false; if (k.take) { k.take = null; playSound('cloth', k.pos); } }
    if (T.t > 1.7) { scene.remove(T.g); takers.splice(i, 1); k.aid = null; k.spot = k.plan = null; k.o.lookUp = null; k.crouch = false; k.goal = null; }
  }
}
/* He wrenches himself about when the second ring is to be closed: E again and again, or he is loose. A mate close by holds him down too. */
const canFight = () => !!way || (['b1', 'day', 'lobby', 'last'].includes(phase) && !F.end && !(phase === 'lobby' && F.door));
function struggle(dt) {
  const m = grab.m, help = mates.some((k) => !k.foe && k.pos.distanceTo(m.pos) < 2.2); m.bind.shake = 1; if (!(m.jerk > 0.2)) { m.jerk = 1; P.shake = Math.max(P.shake, 0.3); sfx.thud(m.pos); }
  grab.fight -= dt * (help ? 0.2 : 0.32) * (1 + 0.2 * Math.min(3, m.beaten || 0)); if (grab.fight >= 1) { grab.fight = null; if (rnd() < 0.6) yell(m, 'Dobre… dobre, už nič.'); } else if (grab.fight <= 0) broke(m);
}
function press() { if (grab?.fight != null) { grab.fight += 0.15; P.shake = Math.max(P.shake, 0.12); return true; } return false; }
function broke(m) { dismiss(grab.aide); rise = { to: -0.1, yaw: grab.yaw, t: 0.7 }; grab = null; view.cuffing = null; stats.broke++; m.breakFree(); hooks.hitPlayer(7, m.pos); P.shove = fwd().multiplyScalar(-2.6); tip('Vytrhol sa ti! Ešte raz na zem', 2600); }
/* a hand laid on somebody for a moment */
let graspT = 0, graspAt = null; const grasp = (p) => { graspAt = p; graspT = 0.55; P.shake = Math.max(P.shake, 0.2); };
let actKey = null;          // what stands in #actK now: written only when it changes (on a phone touch.js then draws the button's picture over the letter)
function updateAct(dt) {
  const el = $('#act'); let got = null, what = null; if (!P.dead && !locked) for (const a of ACTIONS) { const n = a.near(); if (n) { got = a; what = n; break; } }
  if (grab) { const f = grab.fight != null, s = !f && grab.t > CUFF.end; act = null; el.classList.toggle('on', f || (s && grab.offer == null)); if (grab.offer != null) tipEl.classList.remove('on'); el.classList.toggle('fight', f); if (f || s) { $('#actT').textContent = f ? 'Trhá sa! Stláčaj rýchlo E' : grab.offer != null ? 'Podávaš to kolegovi' : grab.found != null ? 'Niečo tu má…' : `Prehľadávaš ho: ${grab.S?.label || 'golier'}`; $('#act i').style.width = `${Math.round(100 * (f ? grab.fight : (grab.t - CUFF.end) / Math.max(0.1, searchEnd(grab) - CUFF.end)))}%`; } return; }
  const pr = way?.prompt?.(); const key = pr ? (document.body.classList.contains('touch') || matchMedia('(pointer: coarse)').matches ? { A: '◀', D: '▶', S: '▼' }[pr.key] ?? pr.key : pr.key) : 'E'; if (key !== actKey) $('#actK').textContent = actKey = key; if (pr) { act = null; el.classList.add('on', 'fight'); $('#actT').textContent = pr.text; $('#act i').style.width = `${Math.round(100 * clamp(pr.bar, 0, 1))}%`; return; }
  el.classList.remove('fight'); if (got !== act?.a || what?.key !== act?.key) act = got ? { a: got, key: what.key, k: 0, beat: 0, done: !!act?.done && keys.has('KeyE') } : null;
  if (!act) { el.classList.remove('on'); return; }
  el.classList.add('on'); $('#actT').textContent = got.text(what); const down = keys.has('KeyE');
  if (down && !act.done) { const hold = what.hold ?? got.hold; if (!hold) { act.done = true; got.run(what); } else { act.k += dt / hold; got.tick?.(act.k); if (act.k >= 1) { act.done = true; act.k = 0; got.run(what); } } } else if (!down) { act.k = got.tick ? act.k : Math.max(0, act.k - dt * 2); act.done = false; }
  $('#act i').style.width = `${Math.round(100 * clamp(what.bar ?? act.k, 0, 1))}%`;
}
function openB1() {
  off(pieces.b1col); navDirty(0, -13.4, 2.5); const [bA, bB, , , lk, ...rest] = pieces.b1, soft = [pieces.b1[2], pieces.b1[3], ...rest]; slideTo(bA, -1.06, -13.3, 1.5, [2, 1.6, 0.8]); slideTo(bB, 1.06, -15.4, 1.62, [2, 1.6, 0.8]); slideTo(lk, 1.2, -13.2, -1.5, [0.62, 1.78, 0.48]); shoveAway(soft, V(0, 0, 0.5), 1.6); for (const f of flying) f.lim = (o) => { o.position.x = clamp(o.position.x, -1.25, 1.25); };
  soft.forEach((g, i) => { const f = flying.find((q) => q.g === g); if (f) f.v.x = (i % 2 ? 1 : -1) * (1.2 + rnd()); }); sfx.crash(V(0, 1, -13.4)); for (let i = 0; i < 10; i++) puff(V((rnd() - 0.5) * 2, 0.4 + rnd(), -13.2), V((rnd() - 0.5), 0.4, 0.4), '#a59c86', 0.4, 2, 2.4, 0.3); if (phase === 'b1') speak(sk5, 'Je dolu! Dnu, dnu!');
}
let dayKicks = 0; const inner = []; let innerCol = null;
function kickDay() { kickLeg(kickLands); }
function kickLands() {
  dayKicks++; P.kick = 1; P.shake = 0.7; sfx.kick(V(0, 1, -27.1)); at(0.05, () => sfx.slam(V(0, 1, -27.1), true));
  if (dayKicks === 1) { doors.dayL.set(0.1, 3); doors.dayR.set(0.12, 3); speak(sk3, 'Majú za tým stôl! Ešte raz!'); }
  if (dayKicks === 2) { doors.dayL.set(0.3, 3); doors.dayR.set(0.32, 3); shoveAway([], V()); for (const g of pieces.day) g.position.z -= 0.35; tip('Škára je dosť široká na výbušku: <kbd>G</kbd>', 5000); }
  if (dayKicks === 3) { doors.dayL.set(1, 5); doors.dayR.set(1, 5); off(pieces.dayCol); navDirty(0, -28, 2); slideTo(pieces.day[1], -1.85, -28.05, 0.12, [0.62, 1.78, 0.48], 0.75); slideTo(pieces.day[0], 2.35, -28.35, 0.35, [1.4, 0.78, 0.74], 0.9); sfx.crash(V(0, 1, -28)); for (const m of group('day')) if (m.state === 'wait') m.to('hold'); }
}

/* ───────────── The course of the action ───────────── */
function director(dt) {
  phT += dt; for (let i = plan.length - 1; i >= 0; i--) if (clock >= plan[i].t) { const f = plan[i].fn; plan.splice(i, 1); f(); }
  switch (phase) {
    case 'gate':
      if (phT > 1 && !flag('hello')) { radio('VELÍN', 'Sokol, tu Velín. Strecha je naša. V Hrade ostalo niekoľko desiatok zabarikádovaných, prejdite chodby a dostaňte ich von.'); radio('VELÍN', 'Žiadne ostré. Obušky, štíty a zásahové výbušky. Kto si ľahne, toho spútať a von.'); }
      if (phT > 12 && !flag('hello2')) speak(sk5, 'Štít ide prvý. Za rohom hádžu, kryte si hlavu.');
      if (P.pos.z < 0.6 || phT > 60) { goal('b1'); setPhase('b1'); check = [0, -1.2, 0]; yell({ name: 'Väzeň' }, RUN_LINES[0]); group('run').forEach((m, i) => at(i * 0.35, () => m.state === 'wait' && m.runTo(-2.9 + i * 0.5, -15.2 - i * 0.7, 'run2', 4.3 - i * 0.5))); }
      else follow(1.3); break;
    case 'b1': {
      for (const m of group('run')) if (m.state === 'run2') m.runTo(0.6, -20.5 - rnd(), 'wait2', 3.9);
      if (P.pos.z < -6 && !flag('flashTip')) { speak(sk2, 'Barikáda! Postele a stoly, hádžu spoza nej!'); tip('<kbd>G</kbd> podrž a pusti: výbuška ponad barikádu · <kbd>pravé tlačidlo</kbd> štít', 7000); check = [0, -6, 0]; }
      if (P.pos.z < -9 && !flag('flank')) speak(sk4, 'Vľavo je otvorená cela. V stene je diera, dá sa tadiaľ obísť!');
      if (!pieces.b1col.off) { sk5.go(0.75, -11.5, V(0.4, 1, -16)); if (P.pos.z > -10.5 && P.pos.z < -4) { sk2.go(-0.9, P.pos.z + 1.1, V(0, 1, -16)); sk3.go(0.9, P.pos.z + 1.6, V(0, 1, -16)); sk4.go(-0.6, P.pos.z + 2.4, V(0, 1, -16)); } else follow(1.4); } else follow(1.4);
      if (P.pos.z < -15.8) for (const m of [...group('b1'), ...group('run')]) if (m.active && !m.fled && m.state !== 'stun' && m.state !== 'rush') { m.fled = true; if (rnd() < 0.55 || m.group === 'run') { const go = () => m.active && m.state !== 'rush' && m.state !== 'stun' && m.runTo((rnd() - 0.5) * 2.4, -25.2 - rnd() * 0.8, 'gone', 3.7 + rnd() * 0.9); if (m.role === 'waverer') go(); else at(0.3 + rnd() * 2.2, go); } }
      if (P.pos.z < -22 && left('b1') === group('b1').filter((m) => m.active && m.state === 'gone').length || P.pos.z < -23.8) { goal('day'); setPhase('day'); check = [0, -21.5, 0]; speak(sk3, 'Zavreli sa v spoločenskej! Dvojkrídlové dvere, rovno pred nami.'); P.nades = Math.min(5, P.nades + 2); } break; }
    case 'day': {
      if (dayKicks < 3) { if (P.pos.z < -23) { sk5.go(-1.1, -25.6, V(0, 1, -28)); sk2.go(1.2, -25.4, V(0, 1, -28)); sk4.go(-2.0, -25.0, V(0, 1, -28)); sk3.go(1.9, -24.9, V(0, 1, -28)); } else follow(1.4); }
      else { if (!flag('in')) { sk5.go(-2.2, -29.4, V(-2, 1, -34), true); sk2.go(2.6, -29.0, V(3, 1, -34), true); sk4.go(-3.4, -28.6, V(-4, 1, -34), true); sk3.go(1.5, -28.5, V(2, 1, -34), true); at(5, () => { F.dayFree = true; }); } if (F.dayFree && (P.pos.z < -27.8 || !left('day'))) follow(1.5); }
      if (dayKicks >= 3 && !left('day')) F.dayLeft = F.dayLeft || clock; if (F.dayLeft && (clock - F.dayLeft > 14 || group('day').every((m) => m.state === 'cuffed'))) { if (!F.dayDone) { F.dayDone = clock; radio('VELÍN', 'Rozumiem, spoločenská čistá. Zvyšok utiekol do chodby C, vpravo na konci. Je tam slepá predsieň.'); goal('c'); check = [3, -25.5, -1.5]; P.nades = Math.min(5, P.nades + 2); setPhase('c'); } } break; }
    case 'c':       // ── the mates go first; the corridor, and the charge at its end
      if (!flag('toC')) { sk2.go(10.1, -30.2, V(10.5, 1, -40), true); sk3.go(10.62, -31.6, V(10.5, 1, -40), true); sk4.go(11.4, -30.9, V(10.5, 1, -40), true); sk5.go(9.42, -31.7, V(10.5, 1, -40), true); for (const m of mates) { m.busyWith = null; m.crouch = false; m.hands = null; } }
      if (P.pos.x > 8.6 && P.pos.z < -26.2 && !F.cIn) { F.cIn = clock; check = [10.5, -26, 0]; speak(sk4, 'Stoj! Sú na konci, za stolmi. Drž sa za nami!'); group('lobby').forEach((m) => m.to('hold')); }
      if (F.cIn && mates.every((m) => m.there || clock - F.cIn > 6) && clock - F.cIn > 2.2 && P.pos.z < -27.2 && !F.toss) { F.toss = clock; blazeScene(); }
      break;
    case 'blaze': break;
    case 'lobby':
      if (phT > 1.2 && !flag('push')) { sk5.go(9.4, -40.4, V(10.5, 1, -43)); sk4.go(12.2, -40.2, V(10.5, 1, -43)); sk3.go(11.6, -39.2, V(10.5, 1, -43)); sk2.go(9.6, -39.0, V(10.5, 1, -43)); }
      if (!left('lobby') && P.pos.z < -37 && !F.door && !grab && (group('lobby').every((m) => m.state === 'cuffed') || since('lobbyLay') > 12)) { F.door = clock; check = [10.5, -38.6, 0]; speak(sk3, 'Dvere. Zvnútra zavarené, za nimi skrine. Neotvoríme.'); at(1, () => { sk3.kick(() => { sfx.kick(V(DOOR.x, 1, DOOR.z)); sfx.clang(V(DOOR.x, 1, DOOR.z)); wall.jolt = 1; wall.dust(0, 2.1, 3, 0.25); }, Math.PI); }); at(4.6, () => speak(sk2, 'Tak ich vylomíme aj so zárubňou. Čakany sem! Sekať okolo, až na tehlu.')); at(6.5, () => { goal('wall'); setPhase('wall'); wall.showMarks(); startWall(); }); }
      break;
    case 'wall': {
      if (view.mode === 'baton' && phT > 6 && !flag('w1')) speak(sk4, 'Tu máš čakan, pridaj sa! Dvaja to budú sekať do rána!'); if (view.mode === 'baton' && phT > 24 && !flag('w2')) { speak(sk2, 'Zober ten čakan, nestoj!'); tip('Podíď k dverám a stlač <kbd>E</kbd>: vziať čakan', 6000); }
      if (!F.coll && wall.zones.every((z) => z.done)) { F.coll = clock; for (const m of mates) m.work(null); wall.collapse(0.5, { deep: 1, time: 1.6 }); at(0.6, () => { wall.longCracks(); sfx.crash(V(DOOR.x, 2, DOOR.z)); }); P.shake = 0.6; speak(sk2, 'Padá to! Uhni!'); at(2.6, startPry); }
      const pg = wall.progress; if (pg > 0.35 && !flag('h1')) yell({ name: 'Spoza dverí' }, 'Čo to robíte?! Veď nám to spadne na hlavu!'); if (pg > 0.7 && !flag('h2')) yell({ name: 'Spoza dverí' }, 'Držte to! Oprite sa do toho!'); break; }
    case 'pry': pry(dt); break;
    case 'inner': if (phT > 1.5 && !flag('inn')) { speak(sk5, 'Diera je. Ešte ten bordel za tým.'); } break;
    case 'last': {
      if (!F.inAt && P.pos.z < DOOR.z - 0.9) F.inAt = clock;
      if (phT > 1 && !flag('go')) { sk5.go(8.6, -46.0, V(8, 1, -50), true); sk4.go(12.6, -45.7, V(13, 1, -50), true); sk3.go(13.6, -45.2, V(14, 1, -50), true); sk2.go(7.4, -45.3, V(7, 1, -50), true); at(6, () => { F.lastFree = true; }); }
      if (!left('last') && !F.end && !grab && (group('last').every((m) => m.state === 'cuffed') || since('lastLay') > 14)) { F.end = clock; radio('SOKOL-1', 'Velín, tu Sokol. Posledná miestnosť je naša. Všetci ležia, nikto nie je mŕtvy.'); at(6.5, () => startEscort()); } if (phT > 100) for (const m of group('last')) if (m.active) m.give(); break; }
    case 'escort': case 'lane': way?.update(dt); if (way?.done && !F['done' + phase]) { F['done' + phase] = clock; if (phase === 'escort') { radio('VELÍN', way.over ? 'Hasiči ich vyniesli, dýchajú všetci. Nabudúce rýchlejšie, Sokol.' : 'Máme ich na dvore, všetci sedia pri múre. Dobrá práca.'); at(4.5, startLane); } else { radio('VELÍN', 'To boli poslední. Hrad je prázdny. Sokol, stiahnite sa.'); at(6, finish); } }
      if (men.some((m) => m.active && m.state !== 'gone' || m.state === 'give') || mates.some((m) => m.busyWith)) { think(dt, men, cops(), false); arrest(dt); matesFight(dt); } break;
  }
  mind(dt); if (['gate', 'b1', 'day', 'c', 'lobby', 'last'].includes(phase) && !P.dead) think(dt, men, cops(), false);
  if (['gate', 'b1', 'day', 'lobby', 'last'].includes(phase)) { arrest(dt); matesFight(dt); }
  if (F.end && !way) arrest(dt);
  // whoever lies behind the section is taken over by the men who follow
  for (const m of men) if (m.state === 'give' && m.phase >= 4 && m.t > 12 && !m.taken && m.pos.distanceTo(P.pos) > 8) { cuffed(m); m.searched = true; }
}
const F = {}; const flag = (k) => { if (F[k]) return true; F[k] = clock || 0.001; return false; };

/* ── the charge at the end of corridor C (the footage: a white rectangle, the walls from yellow through orange to black) */
function blazeScene() {
  setPhase('blaze'); locked = true; sk4.wantRaise = 1; speak(sk2, 'Výbuška! Hlavy dolu!'); const can = chargeMesh();
  at(0.35, () => sk2.toss(can, (p) => { const from = p || sk2.pos.clone().add(V(0, 1.7, 0)), to = V(10.6, 0.6, -40.4), t = 0.95, v = to.clone().sub(from).divideScalar(t); v.y += 0.5 * 9.8 * t; lob(from, v, 1.05, { can, free: true, boom: blaze }); }, Math.PI));
  at(4.5, () => { locked = false; });
}
let blazeT = -1;
function blaze(p) {
  document.body.classList.add('blaze'); at(2.4, () => document.body.classList.remove('blaze'));
  blazeT = 0; at(2.6, () => smoke(10.5, -36.5, 1.5, 11)); coreP.visible = true; slowWant = 0.28; P.shake = 1.4; sfx.breachBoom(p); sfx.shot(p, true); sfx.crash(p); ring(0.8); off(pieces.lobbyCol); navDirty(10.5, -39.5, 2.2);
  for (const [i, g] of pieces.lobby.entries()) { flying.push({ g, v: V((rnd() - 0.5) * 3, 2.6 + rnd() * 2.6, 1.6 + rnd() * 3.4), w: V((rnd() - 0.5) * 8, (rnd() - 0.5) * 6, (rnd() - 0.5) * 8), t: 0, lim: (o) => { o.position.x = clamp(o.position.x, 9.5, 11.5); if (o.position.z > -34) o.position.z = -34; } }); void i; }
  for (let i = 0; i < 6; i++) { const g = place('plank', 10.5 + (rnd() - 0.5) * 1.8, 0.9 + rnd() * 1.2, -39 + rnd(), rnd() * 6, { arg: 0.5 + rnd() * 0.9 }); flying.push({ g, v: V((rnd() - 0.5) * 2.4, 1.6 + rnd() * 2.6, 1.8 + rnd() * 3.6), w: V((rnd() - 0.5) * 10, (rnd() - 0.5) * 8, (rnd() - 0.5) * 10), t: 0, lim: (o) => { o.position.x = clamp(o.position.x, 9.4, 11.6); if (o.position.z > -33.4) o.position.z = -33.4; } }); }
  for (const m of group('lobby')) m.stun(1); at(0.9, () => { slowWant = 1; }); at(4.2, () => { sk4.wantRaise = 0; goal('lobby'); setPhase('lobby'); speak(sk4, 'Ideme! Na zem, všetci na zem!'); });
  for (let i = 0; i < 18; i++) puff(V(10.5 + (rnd() - 0.5) * 2, 0.4 + rnd() * 2, -39.5), V((rnd() - 0.5) * 0.8, 0.2 + rnd() * 0.4, 0.6 + rnd() * 1.4), '#a9966c', 0.7, 4 + rnd() * 3, 2.6, 0.22);
}
function updateBlaze(dt) {
  updateHaze(dt); if (blazeT < 0) return; blazeT += dt; const t = blazeT, k = t < 0.05 ? t / 0.05 : Math.exp(-Math.max(0, t - 0.75) * 1.5) * (0.92 + 0.08 * Math.sin(t * 60)); coreMat.uniforms.k.value = 5 * k; blazeL.intensity = 1150 * k; vhs.uniforms.uBlaze.value = smooth(clamp(k * 1.5, 0, 1)); blazeL.shadow.needsUpdate = k > 0.02;
  if (t < 0.12) vhs.uniforms.uFlash.value = Math.max(vhs.uniforms.uFlash.value, 0.9 * (1 - t / 0.12)); if (k < 0.004 && t > 1) { blazeT = -1; coreP.visible = false; blazeL.intensity = 0; vhs.uniforms.uBlaze.value = 0; }
}

/* ── the wall */
function startWall() {
  for (const m of men) if (m.state === 'give') cuffed(m); for (const m of mates) { m.busyWith = null; m.crouch = false; m.hands = null; }
  const into = V(0, 0, -1), hitZone = (ids) => (m) => { const z = ids.map((i) => wall.zones[i]).find((q) => !q.done) || wall.zones.find((q) => !q.done); if (!z) { m.work(null); return; } wall.hit(z.x + (rnd() - 0.5) * 0.16, z.y + (rnd() - 0.5) * 0.18, 0.36); P.shake = Math.max(P.shake, 0.12); m.job && (m.job.at = V(DOOR.x + z.x, Math.max(0.75, z.y), DOOR.z)); };
  sk4.go(12.6, -40.6, V(DOOR.x, 1, DOOR.z)); sk5.go(8.5, -40.4, V(DOOR.x, 1, DOOR.z)); sk2.change('pick'); sk3.change('pick');
  sk2.goWork(DOOR.x - 1.0, DOOR.z + 0.86, V(DOOR.x - 0.7, 1.4, DOOR.z), { kind: 'pick', at: V(DOOR.x - 0.7, 1.4, DOOR.z), every: 1.75, into, hit: hitZone([0, 1, 2, 3]) }); sk3.goWork(DOOR.x + 1.12, DOOR.z + 0.86, V(DOOR.x + 0.7, 1.4, DOOR.z), { kind: 'pick', at: V(DOOR.x + 0.7, 1.5, DOOR.z), every: 1.95, into, offset: 0.8, hit: hitZone([7, 8, 6]) });
}
function startPry() {
  goal('pry'); setPhase('pry'); setTool('bar'); pulls = 0; beat = 0; wall.want = 0.05; sk3.change('bar'); sk4.change('beam'); sk2.change('bar');
  sk2.goWork(DOOR.x - 1.63, DOOR.z + 0.78, V(DOOR.x - 0.55, 1.2, DOOR.z), { kind: 'pry', at: V(DOOR.x - 0.56, 1.05, DOOR.z + 0.02), side: 0, swing: 0.12, rise: -0.22 }); sk3.goWork(DOOR.x + 1.63, DOOR.z + 0.81, V(DOOR.x + 0.55, 1.5, DOOR.z), { kind: 'pry', at: V(DOOR.x + 0.56, 1.5, DOOR.z + 0.03), side: 0, swing: -0.12, rise: -0.24 }); sk4.goWork(DOOR.x - 1.05, DOOR.z + 1.46, V(DOOR.x - 0.55, 1.8, DOOR.z), { kind: 'pull', at: V(DOOR.x - 0.56, 1.85, DOOR.z + 0.03), side: 0.2, swing: 0.1, rise: -0.02 });
  const go = () => { if ([sk2, sk3, sk4].some((m) => !m.job) && clock - F.pry0 < 9) return at(0.3, go); F.pryGo = clock; speak(sk2, 'Všetci naraz! Na moje „raz“!'); tip('Podíď k dverám a potiahni <kbd>ľavým tlačidlom</kbd> presne na „RAZ!“', 6000); }; F.pry0 = clock; at(1.6, go);
}
const BEAT = 2.5;
function pry(dt) {
  if (!F.pryGo) return; beat += dt; const t = beat % BEAT, pull = t > 1.45 ? Math.sin(clamp((t - 1.45) / 0.8, 0, 1) * Math.PI) : 0;
  if (beat - t !== F.beat0) { F.beat0 = beat - t; beatHit = false; F.said = false; $('#beat').textContent = 'Áááá –'; $('#beat').className = 'on'; } if (t > 1.4 && !F.said) { F.said = true; $('#beat').textContent = 'RAZ!'; $('#beat').className = 'on go'; sfx.creak(V(DOOR.x, 1, DOOR.z), true); } if (t > 2.25) $('#beat').className = '';
  for (const m of [sk2, sk3, sk4]) if (m.job) m.job.pull = damp(m.job.pull ?? 0, pull, 14, dt);
  const near = Math.hypot(P.pos.x - DOOR.x, P.pos.z - DOOR.z) < 2.6; view.pull = damp(view.pull, view.pullOn > 0 ? 1 : 0, 12, dt); view.pullOn = (view.pullOn || 0) - dt; brace(dt);
  if (t > 2.24 && !F['p' + F.beat0]) { F['p' + F.beat0] = true; if (!beatHit) wall.heave(0); }
  // the men behind hold the door until a charge goes in through the gap
  if (pulls >= 3 && !F.gap) { F.gap = clock; wall.collapse(0.78, { deep: 2, time: 1.2 }); P.shake = 0.8; speak(sk5, 'Je tam škára! Držia to zvnútra. Hodím im tam výbušku!'); at(1.6, () => { sk5.go(DOOR.x - 1.7, DOOR.z + 1.3, V(DOOR.x - 0.8, 1.6, DOOR.z)); }); at(2.8, () => { const p = V(DOOR.x - 0.74, 1.95, DOOR.z + 0.25); lob(p, V(0.5, 0.6, -4.4), 0.8, { free: true, boom: insideBang }); }); }
  void near;
}
function insideBang(p) { smoke(DOOR.x, DOOR.z + 0.6, 0.25, 5); p.set(DOOR.x + 0.2, 0.6, DOOR.z - 2.6); bangL.position.set(DOOR.x - 0.1, 1.3, DOOR.z - 1.5); bangT = 0; sfx.breachBoom(p); sfx.shot(p, false); ring(0.35); P.shake = 1; vhs.uniforms.uFlash.value = 0.55; stunnedInside = true; for (let i = 0; i < 14; i++) puff(V(DOOR.x - 0.7, 0.5 + rnd() * 1.5, DOOR.z + 0.1), V((rnd() - 0.6), 0.2, 0.9 + rnd()), '#c4bda8', 0.35, 3, 3, 0.35); for (const m of group('last')) { m.tenacious = true; m.stun(0.5 + rnd() * 0.5); } at(0.8, () => yell({ name: 'Spoza dverí' }, 'Oči! Moje oči!')); }
/* The player's own bar: near the door he steps up to the right jamb and sets the claw in the joint, under the other man's. */
const JOINT = V(DOOR.x + 0.56, 1.24, DOOR.z + 0.02), STAND = { x: DOOR.x + 0.3, z: DOOR.z + 1.42 };
function brace(dt) {
  const walk = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => keys.has(k)), d = Math.hypot(P.pos.x - STAND.x, P.pos.z - STAND.z);
  if (view.pullOn > 0) F.braced = true; if (walk && d > 0.7) F.braced = false;
  if (F.braced && !walk) { P.pos.x = damp(P.pos.x, STAND.x, 4, dt); P.pos.z = damp(P.pos.z, STAND.z, 4, dt); }
  view.wedge = F.pryGo && d < 0.75 && view.mode === 'bar' ? JOINT : null;
}
function pullBar() {
  if (phase !== 'pry' || !F.pryGo || P.dead) return; if (Math.hypot(P.pos.x - DOOR.x, P.pos.z - DOOR.z) > 2.9) { tip('Podíď bližšie k dverám'); return; }
  view.pullOn = 0.45; const t = beat % BEAT; if (beatHit) return; beatHit = true; if (t < 1.28 || t > 2.05) { tip('Mimo rytmu. Počkaj na „RAZ!“'); wall.heave(0); return; }
  if (pulls === 3 && !stunnedInside) { wall.heave(0); tip('Zvnútra to držia, počkaj na výbušku'); return; } pulls++; hudTick(); wall.heave(0.07); P.shake = 0.7; P.kick = 0.35; if (pulls >= PULLS) tear();
}
function tear() {
  view.wedge = null; $('#beat').className = ''; setPhase('tear'); speak(sk2, 'Ide to! Preč od dverí!'); for (const m of mates) m.work(null); sk2.go(DOOR.x - 2.3, DOOR.z + 2.2, V(DOOR.x, 1, DOOR.z), true); sk3.go(DOOR.x + 2.5, DOOR.z + 1.9, V(DOOR.x, 1, DOOR.z), true); sk4.go(DOOR.x - 1.7, DOOR.z + 3.3, V(DOOR.x, 1, DOOR.z), true); sk5.go(DOOR.x - 2.7, DOOR.z + 4.1, V(DOOR.x, 1, DOOR.z), true);
  keepOut = (p) => { const z = DOOR.z + 2.9; if (p.z < z && Math.abs(p.x - DOOR.x) < 2.6) p.z = damp(p.z, z + 0.05, 7, 1 / 60); }; wall.tear();
  wall.onDown = () => { smoke(DOOR.x, DOOR.z + 1, 0.42, 6); P.shake = 1.5; setTool('baton'); keepOut = null; sk4.change('baton'); at(0.5, () => { sk2.change('baton'); sk3.change('baton'); }); at(1.6, () => { goal('inner'); setPhase('inner'); check = [DOOR.x, DOOR.z + 3, 0]; P.nades = Math.min(5, P.nades + 2); }); };
}
/** The mattress that stopped the hole goes over with the bed and ends on its lower wires (it used to stay hanging in the hole). */
const padOnBed = () => slideTo(inner[2], DOOR.x + 2.6, DOOR.z - 1.6, 0.38, null, 1, 0.485);
function openInner() { off(innerCol); navDirty(DOOR.x, DOOR.z - 0.9, 2); slideTo(inner[0], DOOR.x - 2.1, DOOR.z - 1.5, 0.5, [0.62, 1.78, 0.48]); slideTo(inner[1], DOOR.x + 2.6, DOOR.z - 1.6, 0.35, [2, 1.6, 0.8]); padOnBed(); sfx.crash(V(DOOR.x, 1, DOOR.z - 1)); goal('last'); setPhase('last'); group('last').forEach((m, i) => { m.tenacious = false; if (m.state === 'wait') m.to(i === 2 ? 'rush' : 'hold'); if (i === 2 && m.active) { m.duel = true; m.mark = P; P.duel = m; m.hp += 1; }          // one meets him right at the hole, that one is his
     m.throwIn = 4.5 + i * 1.4; }); }

/* ── the way out (src/chodby_out.js): first the last five in cuffs, then those from the cells between two rows of the unit */
let way = null; const wayApi = { keys, stickX: () => window.__touch?.vec?.x || 0, stickY: () => window.__touch?.vec?.y || 0, beat: (t, c = '') => { $('#beat').textContent = t; $('#beat').className = t ? c : ''; }, hit: (n, from) => hooks.hitPlayer(n, from), fire: (f) => { fire = f; }, blackout, P, men, mates, stats, speak, radio, yell, tip, flag, grasp, hud: () => hudTick(), goal: (id) => goal(id), beside: (c, from) => kneelAt(c, from), blame: (s) => lose(s), keepOut: (f) => { keepOut = f; }, shoutLine: (t) => { say('SOKOL-1', t, { level: 'chodby', how: 'room', pos: P.pos }); line('SOKOL-1', t, '', 1900); } };
async function blackout(text, fn) { locked = true; curtain(text, true); await new Promise((r) => setTimeout(r, 1500)); fn(); await new Promise((r) => setTimeout(r, 900)); curtain('', false); locked = false; }
/* The mattress that smoulders in the last room since the charge: a glow, sparks in the ticking, a column of smoke that spreads under the ceiling. */
let fire = null, fireT = 0, fireG = null;
function updateFire(dt) {
  if (!fire) { if (fireG) fireG.visible = false; return; }
  if (!fireG) { fireG = new THREE.Group(); const b = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.7), burnMat); b.rotation.set(-Math.PI / 2, 0, 0.4); b.position.y = 0.19; fireG.add(b); const g = new THREE.PlaneGeometry(0.024, 0.012).rotateX(-Math.PI / 2); for (let i = 0; i < 46; i++) { const a = rnd() * 6.28, r = 0.1 + 0.2 * Math.sqrt(rnd()), e = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ff6a1c', transparent: true })); e.position.set(Math.cos(a) * r * 1.3, 0.193, Math.sin(a) * r); e.rotation.y = rnd() * 3; e.userData.ph = rnd() * 9; fireG.add(e); } fireG.position.set(fire.x, 0, fire.z); scene.add(fireG); }
  fireG.visible = true; for (const e of fireG.children) if (e.userData.ph) e.material.opacity = 0.35 + 0.65 * Math.abs(Math.sin(clock * 1.7 + e.userData.ph));
  if ((fireT -= dt) <= 0) { fireT = 0.34; const k = fire.k; puff(V(fire.x + (rnd() - 0.5) * 0.4, 0.3, fire.z + (rnd() - 0.5) * 0.3), V((rnd() - 0.5) * 0.12, 0.75, (rnd() - 0.5) * 0.12), '#57534a', 0.22, 3.4, 1.9, 0.2 + 0.2 * k); const w = rnd() * (3 + 6 * k); puff(V(fire.x + w, 2.95 - rnd() * 1.1 * k, fire.z + (rnd() - 0.5) * 4), V(0.2, -0.02, 0.12), '#6a655a', 0.9, 5, 0.5, 0.08 + 0.2 * k); }
}
function startEscort() {
  if (phase === 'escort') return; const L = group('last'); for (const m of L) { if (m.state !== 'cuffed') { if (!m.bind) m.offer(); cuffed(m); } if (m.taken !== 'P' && !m.mine) m.searched = true; }
  F.held = [stats.cuffed, men.filter((m) => m.group !== 'civil' && m.state !== 'gone').length]; for (const k of mates) { k.busyWith = null; k.foe = null; k.crouch = false; k.hands = null; }
  if (L.some((m) => !m.searched)) at(5.5, () => L.some((m) => !m.searched && m.state === 'cuffed') && tip('Jeden nie je prehľadaný: <kbd>E</kbd> prehľadaj ho skôr, než vstane', 5000)); goal('escort'); setPhase('escort'); way = new Relay(wayApi, L); hudTick(); check = [DOOR.x, DOOR.z + 3, 0]; radio('VELÍN', 'Sokol, z vašej poslednej miestnosti ide dym. Dostaňte ich odtiaľ, po jednom a rýchlo!');
}
const LANE_KITS = ['shield2', 'cap', 'beam', 'shield', 'cap', 'riot'], pool = [];
const curtain = (t, on) => { $('#card').textContent = t; $('#card').classList.toggle('on', on); $('#fade').classList.toggle('clear', !on); };
/** Behind a dark picture: the corridor is cleared, six more men come, and the inmates who will run are made ready. */
async function startLane() {
  if (phase === 'lane' || F.lane) return; F.lane = clock; locked = true; P.leadMax = P.lead = null; curtain('O pol hodiny neskôr · chodba prvého poschodia', true); await new Promise((r) => setTimeout(r, 1500));
  for (const m of men) if (m.state !== 'gone') m.vanish(); for (const g of [...pieces.b1, ...(pieces.day || [])]) { hideAway(g); if (g.userData.slid) { off(g.userData.slid); navDirty(g.userData.slid.c.x, g.userData.slid.c.z, 1.8); } } off(pieces.b1col); navDirty(0, -13.4, 2.5);
  for (const [i, kit] of LANE_KITS.entries()) { mates.push(newMate(`SOKOL-${i + 6}`, kit, 'baton', ...POSTS[i + 4])); await new Promise((r) => setTimeout(r, 0)); }
  const ids = Object.keys(B); for (let i = 0; i < POOL; i++) { const c = new Con(B[ids[i % ids.length]], { clone: true, name: ['Ďuri', 'Karči', 'Ivan', 'Tóno', 'Berci', 'Šaňo', 'Vilo'][i], x: 3, z: -25.4, group: 'lane' }); c.vanish(); pool.push(c); await new Promise((r) => setTimeout(r, 0)); }
  P.pos.set(-0.95, 0, -9.7); P.vel.set(0, 0, 0); P.yaw = 0; P.pitch = 0; P.hp = 100; check = [-0.95, -9.7, 0]; way = new Lane(wayApi, pool); for (const m of pool) m.p.root.visible = true; await renderer.compileAsync(scene, camera).catch(() => {}); for (const m of pool) m.p.root.visible = false;
  goal('lane'); setPhase('lane'); locked = false; curtain('', false);
  radio('VELÍN', 'Zo zadných ciel vychádzajú ďalší, čo sa vzdali. Putá došli. Postavte uličku a nech bežia rovno na dvor.'); at(1.5, () => tip('Dvere ciel ostali otvorené. Sleduj, kto pozerá nabok a spomaľuje · <kbd>R</kbd> okríknuť · <kbd>E</kbd> chytiť · dvere sa dajú aj zastať telom', 9000));
}
/** Straight to the way out (the buttons of the first screen, ?cast=vyvod / ?cast=ulicka): the house as the fight has left it. */
async function skipTo(part) {
  begin(); $('#fade').classList.remove('clear'); for (const k of ['hello', 'hello2', 'end']) F[k] = 1; setPhase('skip'); plan.length = 0; for (const k in goalState) delete goalState[k]; for (const m of men) if (m.group !== 'last') m.vanish();
  off(pieces.b1col); openB1(); subs.innerHTML = ''; dayKicks = 3; doors.dayL.set(1, 9); doors.dayR.set(1, 9); off(pieces.dayCol); off(pieces.lobbyCol); for (const g of pieces.lobby) hideAway(g); wall.tear(); off(innerCol); slideTo(inner[0], DOOR.x - 2.1, DOOR.z - 1.5, 0.5, [0.62, 1.78, 0.48]); slideTo(inner[1], DOOR.x + 2.6, DOOR.z - 1.6, 0.35, [2, 1.6, 0.8]); padOnBed();
  for (let i = 0; i < 260; i++) { updateFlying(1 / 30); updateDoors(1 / 30); wall.update(1 / 30); rubble.update(1 / 30); } buildNav(); P.shake = 0; F.coll = 1; plan.length = 0;
  if (part === 'ulicka') { await startLane(); return; }
  mates.forEach((k, i) => { k.pos.set([9.3, 11.9, 12.9, 8.0][i], 0, [-45.2, -45.0, -47.4, -46.4][i]); k.goal = null; });
  const lying = [], MID = 0.95, people = [...mates.map((k) => k.pos), V(10.5, 0, -44.9)], floor = []; for (let x = 9; x < 12.5; x += 0.45) for (let z = -48.8; z < -44.6; z += 0.45) { const p = V(x, 0, z), q = p.clone(); collide(q, 0.2); if (q.distanceTo(p) < 0.01) floor.push(p); }
  group('last').forEach((m, i) => { const q = floor.map((pos) => lieSpot({ pos, p: { yaw: i * 1.3 } }, { lying, people, step: false })).sort((a, b) => a.cost - b.cost)[0], at = (d) => V(q.x + Math.sin(q.yaw) * d, 0, q.z + Math.cos(q.yaw) * d); lying.push([at(1.9), at(0)]);          // (the way they lie down by themselves: nobody over another's legs)
    m.pos.copy(at(MID)); m.p.yaw = q.yaw; m.dropClub(); m.ammo && m.dropAmmo(); m.to('give'); m.phase = 4; m.p.play('Prone', { fade: 0 }); m.offer(); for (let q = 0; q < 50; q++) m.update(1 / 25); cuffed(m); m.counted = true; for (let q = 0; q < 10; q++) m.update(1 / 25); m.searched = i !== 2; m.item = null; if (i === 2) { m.item = THINGS[2]; m.mine = true; } });
  P.pos.set(10.5, 0, -44.9); P.yaw = 0.1; P.pitch = -0.25; startEscort(); $('#fade').classList.add('clear');
}

/* ───────────── Flow ───────────── */
let started = false, paused = false, ended = false, loaded = false;
let endShot = 0;
/* One frame behind the loading screen with everything that first appears in the middle of the action (the blaze and its shadow, smoke, bricks,
   tools), so that the graphics card prepares its programs now and the picture does not stop later. */
function warmUp() {
  const back = [], keep = (o, k, v) => { back.push([o, k, o[k]]); o[k] = v; }; puff(V(0, 1, -9), V(), '#888', 0.3, 0.1, 1, 0.1);
  const burn = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), burnMat); burn.position.set(0, 1, -9); burn.frustumCulled = false; scene.add(burn);
  scene.traverse((o) => { if (!(o.isSprite || o.isInstancedMesh || o.material?.isShaderMaterial)) return; keep(o, 'frustumCulled', false); if (o.isInstancedMesh && !o.count) keep(o, 'count', 1); for (let q = o; q && q !== scene; q = q.parent) if (!q.visible) keep(q, 'visible', true); });
  camera.traverse((o) => { if (!o.visible) keep(o, 'visible', true); if (o.isMesh) keep(o, 'frustumCulled', false); });
  keep(blazeL, 'intensity', 0.01); keep(blazeL.shadow, 'autoUpdate', true); render(0); scene.remove(burn); for (const [o, k, v] of back.reverse()) o[k] = v; blazeL.shadow.needsUpdate = true;
}
function finish() {
  if (ended) return; ended = true; const { held = [stats.cuffed, stats.cuffed] } = F; document.exitPointerLock?.(); try { const p = JSON.parse(localStorage.getItem('leopoldov_progress') || '{}') || {}; p.chodby = true; localStorage.setItem('leopoldov_progress', JSON.stringify(p)); } catch { /* private mode */ }
  const row = (k, v, c = '') => `<dt>${k}</dt><dd class="${c}">${v}</dd>`; const t = Math.round(clock);
  $('#endStats').innerHTML = (F.held ? row('Zadržaní', `${held[0]} / ${held[1]}`, 'ok') : '') + row('Mŕtvi', '0', 'ok') + row('Nezúčastnený v umyvárni', stats.civil ? 'poslaný von' : 'nenašli ste ho', stats.civil ? 'ok' : '') + row('Nájdené pri prehliadke', stats.found, stats.found ? 'ok' : '') + (stats.broke ? row('Vytrhli sa ti z pút', stats.broke, 'bad') : '') + row('Vyvedení z dymu', stats.out, 'ok') + (stats.slip ? row('Vytrhli sa ti cestou', stats.slip, 'bad') : '') + row('Vybehli uličkou', stats.ran, 'ok') + row('Podchytené včas', stats.cowed + stats.caught, 'ok') + row('Vyriešili za teba kolegovia', stats.missed, stats.missed > 3 ? 'bad' : '') + (stats.helped ? row('Pomohol si vstať', stats.helped, 'ok') : '') + row('Údery na poslušných', stats.wrong, stats.wrong ? 'bad' : 'ok') + row('Zásahové výbušky', stats.thrown) + row('Zásahy do teba', stats.hitsTaken, stats.hitsTaken > 8 ? 'bad' : '') + row('Údery na ležiacich', stats.beaten, stats.beaten ? 'bad' : 'ok') + (stats.lost ? row('Premárnený čas', `${Math.floor(stats.lost / 60)}:${String(Math.round(stats.lost) % 60).padStart(2, '0')}`, 'bad') : '') + row('Pády na zem', stats.falls, stats.falls ? 'bad' : 'ok') + row('Čas', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
  setTimeout(() => { endShot = performance.now(); for (const m of men) m.vanish(); mates.forEach((m, i) => { if (i > 3) { m.show(false); m.pos.set(0, 0, 3); return; } m.hold = null; m.pos.set(DOOR.x + (i % 2 ? 3.4 : -3.8), 0, DOOR.z - 4 - i * 0.7); m.goal = null; m.o.root.position.copy(m.pos); }); vhs.uniforms.uHurt.value = 0; vhs.uniforms.uFlash.value = 0; const e = $('#end'); e.hidden = false; requestAnimationFrame(() => e.classList.add('on')); document.body.classList.remove('playing'); }, 900);
}
$('#again').addEventListener('click', () => location.reload()); $('#restart').addEventListener('click', () => location.reload());
$('#resume').addEventListener('click', () => { $('#pause').hidden = true; paused = false; canvas.requestPointerLock?.(); });
canvas.addEventListener('mousedown', (e) => {
  if (!started || ended) return; if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
  if (e.button === 0) { lmb = true; hitButton(); } if (e.button === 2) view.wantGuard = true;
});
function hitButton() { if (P.dead || locked || press()) return; if (view.mode === 'bar') pullBar(); else if (view.mode === 'pick') { if (swing(strikePick)) sfx.whistle(P.pos); } else if (P.held > 0) return; else if (view.guard > 0.6) { if (bash(strikeShield)) sfx.whistle(P.pos); } else if (P.hoist) return; else if (swing(strikeBaton, P.lead ? 0.62 : 0)) sfx.whistle(P.pos); }
addEventListener('mouseup', (e) => { if (e.button === 0) lmb = false; if (e.button === 2) view.wantGuard = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas && started && !ended) { paused = true; $('#pause').hidden = false; view.wantGuard = false; } });
addEventListener('mousemove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 1) rise = null; if (document.pointerLockElement === canvas) lookBy(e); });
function lookBy(e) { if (paused || P.dead || P.hoist) return; const k = CFG.sens * (view.guard > 0.5 ? 0.7 : 1); view.lagX -= e.movementX * 0.00012; view.lagY += e.movementY * 0.00012; let ky = k; if (P.lead && P.body != null) { const off = wrapAngle(P.yaw - P.body), d = -e.movementX; if (d * off > 0) ky *= clamp(1 - (Math.abs(off) - 0.2) / (NECK - 0.2), 0.05, 1); } P.yaw -= e.movementX * ky; P.pitch = clamp(P.pitch - e.movementY * k, -1.35, 1.2); }
// phones (src/touch.js): no mouse to lock, the pause comes from its button
window.__touch = { kind: 'chodby', look: (x, y) => { rise = null; lookBy({ movementX: x * 0.0022 / CFG.sens, movementY: y * 0.0022 / CFG.sens }); }, fire: (d) => { if (!started || ended || paused) { lmb = false; return; } lmb = d; if (d) hitButton(); },
  aim: (d) => { view.wantGuard = d && started && !ended && !paused; }, isAim: () => !!view.wantGuard, isCrouch: () => P.crouch, pause: () => { if (started && !ended) { paused = true; $('#pause').hidden = false; view.wantGuard = false; } } };
import('./touch.js');
addEventListener('keydown', (e) => {
  if (e.repeat || !started || ended || paused) return; keys.add(e.code); if (P.dead) return;
  if (e.code === 'KeyE' && press()) return; if (e.code === 'KeyG' && way) tip('Tu nie, sú to naši aj ich'); else if (e.code === 'KeyG' && !locked) throwNade(); if (e.code === 'KeyC') P.crouch = !P.crouch; if (e.code === 'KeyV') { vhs.uniforms.uK.value = vhs.uniforms.uK.value > 0.5 ? 0 : 1; tip(vhs.uniforms.uK.value ? 'Obraz z kamery 1990' : 'Čistý obraz', 1500); } if (e.code === 'KeyF') hitButton(); if (e.code === 'KeyR') shout(); if (e.code === 'Space') { e.preventDefault(); if (!locked && !grab && !P.hoist && !way?.ward && !(P.held > 0)) hop(P); }
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'KeyG') letGo(); }); addEventListener('blur', () => { keys.clear(); view.wantGuard = false; letGo(); });
$('#start').addEventListener('click', () => { begin(); canvas.focus(); canvas.requestPointerLock?.(); });
for (const b of document.querySelectorAll('[data-cast]')) b.addEventListener('click', () => { skipTo(b.dataset.cast); canvas.focus(); canvas.requestPointerLock?.(); });
function begin() { started = true; initAudio(); setTension?.(0.75); $('#intro').hidden = true; document.body.classList.add('playing'); goal('gate'); setPhase('gate'); P.pos.set(0.4, 0, 2.9); P.yaw = 0; P.pitch = 0; hudTick(); }

/* ───────────── Loop ───────────── */
function updateLights(dt, raw = dt) {
  const near = lamps.filter((l) => l.on).map((l) => [Math.hypot(l.x - camera.position.x, l.z - camera.position.z), l]).sort((a, b) => a[0] - b[0]).slice(0, bulbs.length);
  for (const l of lamps) { l.k = !l.flicker ? 0.94 + 0.06 * Math.sin(clock * 21 + l.ph) : l.flicker === 1 ? (Math.sin(clock * 3.1 + l.ph) + Math.sin(clock * 7.7 + l.ph * 2) > 1.35 ? 0.15 : 0.85 + 0.15 * Math.sin(clock * 47)) : (Math.sin(clock * 1.7 + l.ph) > 0.2 ? 0.8 : 0.08); l.glass.material.emissiveIntensity = 2.4 * l.k; }
  bulbs.forEach((b, i) => { const l = near[i]?.[1]; if (!l) { b.intensity = 0; return; } b.position.set(l.x, l.y, l.z); const d = near[i][0], fade = i === bulbs.length - 1 ? 1 : 1; b.intensity = 3.1 * l.k * fade * clamp((26 - d) / 8, 0, 1) * (1 - 0.95 * vhs.uniforms.uBlaze.value); });
  bangT += dt; bangL.intensity = bangT < 0.04 ? 420 : 420 * Math.exp(-(bangT - 0.04) * 13); if (bangL.intensity < 0.2) bangL.intensity = 0; if (fire && !bangL.intensity) { bangL.position.set(fire.x, 0.55, fire.z); bangL.intensity = (0.8 + 2.4 * fire.k) * (0.8 + 0.2 * Math.sin(clock * 11) * Math.sin(clock * 7.3)); }
  const u = vhs.uniforms; u.uFlash.value = blazeT >= 0 ? damp(u.uFlash.value, 0, 16, raw) : u.uFlash.value > 1 ? u.uFlash.value - dt * 1.1 : damp(u.uFlash.value, 0, 1.25, dt); if (u.uFlash.value < 0.004) u.uFlash.value = 0; lampC.intensity = LAMP * (1 - 0.93 * u.uBlaze.value) * (0.97 + 0.03 * Math.sin(clock * 31));
  if (duck > 0) { duck = Math.max(0, duck - dt * 0.3); audio.volume = 0.8 * (1 - 0.72 * smooth(clamp(duck, 0, 1))); setMuted(audio.muted); }
}
let last = performance.now(), hudAcc = 0;
/* a slow machine: the picture of the tape is soft anyway, so fewer pixels first, then no contact shadows */
const pace = { t: 0, n: 0, step: 0 }, STEPS = [0.88, 0.74, 'ao', 0.62];
function keepPace(ms) {
  if (!started || paused || ended || document.hidden || ms > 400 || window.__freeze) { pace.t = pace.n = 0; return; }
  pace.t += ms; if (++pace.n < 100) return; const avg = pace.t / pace.n; pace.t = pace.n = 0; if (avg < 24 || pace.step >= STEPS.length) return;
  const s = STEPS[pace.step++]; if (s === 'ao') post.gtao.enabled = false; else { renderer.setPixelRatio(Math.min(devicePixelRatio, 1.15) * s); onResize(); }
}
function frame(now) { const dt = Math.min(0.05, (now - last) / 1000); keepPace(now - last); last = now; if (!window.__freeze) tick(dt, now); vhs.uniforms.uT.value = now / 1000; if (loaded) render(clock); requestAnimationFrame(frame); }
function tick(raw, now = performance.now()) {
  if (!loaded) return; slow = damp(slow, slowWant, slowWant < slow ? 30 : 3, raw); const live = started && !paused && !ended, dt = raw * slow;
  if (live) {
    clock += dt; updatePlayer(raw * lerp(1, slow, 0.7)); updateAct(dt); updateGrab(raw); director(dt); if (locked && phase === 'blaze') { P.yaw += wrapAngle(Math.atan2(P.pos.x - 10.6, P.pos.z + 40) - P.yaw) * (1 - Math.exp(-4 * raw)); P.pitch = damp(P.pitch, 0.01, 4, raw); }
    if (lmb && view.mode === 'pick') hitButton(); hudAcc -= dt; if (hudAcc <= 0) { hudAcc = 0.25; hudTick(); }
    if (tipT > 0) { tipT -= raw; if (tipT <= 0) tipEl.classList.remove('on'); }
  } else if (!started) { clock += raw; const a = now / 1000; camera.position.set(0.35 + Math.sin(a * 0.21) * 0.1, 1.62, -7.6 + Math.sin(a * 0.13) * 0.5); camera.rotation.set(-0.03 + Math.sin(a * 0.4) * 0.006, 0.03 + Math.sin(a * 0.17) * 0.05, Math.sin(a * 0.3) * 0.006); view.down = 1; }
  // behind the closing words: the hole in the wall, from the lobby
  if (endShot) { const k = 1 - Math.exp(-(now - endShot) / 14000); camera.position.set(DOOR.x - 0.75 + k * 0.25, 1.5, DOOR.z + 4.3 - k * 0.8); camera.rotation.set(-0.06, 0.24 - k * 0.03, 0); view.down = 1; camera.updateMatrixWorld(); }
  if (live || !started || ended) { updateNades(dt); updateMissiles(dt); updateFlying(dt); updateDoors(dt); rubble.update(dt); wall.update(dt); updateFx(dt); updateShards(dt); }
  const near = mates.map((m) => m.pos), mdt = paused ? 0 : dt; for (const m of mates) { m.update(mdt, [...near, P.pos], camera.position, !paused); if (!m.crouch && !m.busyWith) besideLying(m.pos, 0.42, 1.6 * mdt, m.lift); }
  // they make way for a man who is led past them (not the one who leads him, nor who is just taking him over)
  for (const k of mates) { if (k.crouch || k.busyWith || k.escort || k.held || k.pull) continue; for (const m of men) { if (m.state !== 'led' || m === way?.hold?.m) continue; const dx = k.pos.x - m.pos.x, dz = k.pos.z - m.pos.z, d = Math.hypot(dx, dz); if (d < 0.62 && d > 0.01) { const s = Math.max(0.42 - d, Math.min(0.62 - d, 1.6 * mdt)) / d; k.pos.x += dx * s; k.pos.z += dz * s; collide(k.pos, 0.28); } } }
  // two of them passing: a shoulder's width apart, the one who walks gives way
  for (let i = 1; i < mates.length; i++) for (let j = 0; j < i; j++) { const a = mates[i], b = mates[j]; if ((a.arrived && b.arrived) || [a, b].some((k) => k.crouch || k.busyWith || k.job || k.act)) continue; const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z, d = Math.hypot(dx, dz); if (d > 0.52 || d < 0.01) continue; const s = Math.min(0.52 - d, 1.5 * mdt) / d; for (const [k, w] of [[a, a.arrived ? 0 : b.arrived ? 1 : 0.5], [b, b.arrived ? 0 : a.arrived ? -1 : -0.5]]) if (w) { k.pos.x += dx * s * w; k.pos.z += dz * s * w; collide(k.pos, 0.28); } }
  if (started || men.length) for (const m of men) { if (m.state === 'gone' || Math.abs(m.pos.z - camera.position.z) > (way ? 50 : 30)) continue; m.update(started ? mdt : 0.016); m.p.root.visible = m.state !== 'gone'; }
  for (const k of mates) if (k.kit !== 'shield') k.holdMan(mdt);
  way?.regrip?.(); view.lead = live && !grab ? P.lead : null; view.body = view.lead ? P.body : null; if (view.lead) view.wantGuard = false; updateView(paused ? 0 : raw * lerp(1, slow, 0.7), Math.hypot(P.vel.x, P.vel.z)); updateThing(mdt); updateBlaze(dt); updateLights(dt, raw); updateSound(raw, phase, camera.position, vhs.uniforms.uK.value > 0.5, live);
  cullHouse(camera.position, ['tear', 'inner', 'last', 'escort'].includes(phase) || !!F.coll, men); thin(dt); blazeL.shadow.autoUpdate = blazeL.intensity > 0 || !blazeL.shadow.map;
}

/* ───────────── Load ───────────── */
const B = {};          // the bodies of the inmates, by id
Mate.skirt = skirt;
function newMate(...a) { const m = new Mate(...a); m.hitBy = () => { m.o.vel.x *= 0.2; m.cool = Math.max(m.cool || 0, 0.7); if (m.busyWith && !m.busyWith.bind?.side.some((o) => o.clicked)) { m.busyWith.taken = null; m.busyWith = null; m.crouch = false; m.hands = null; if (rnd() < 0.6) speak(m, 'Au! Zozadu! Kryte ma!'); } }; return m; }
const btn = $('#start'), txt = $('#loadTxt'); let got = 0; const NEED = 11, step = () => { got++; txt.textContent = `Načítavam… ${Math.min(99, Math.round(100 * got / NEED))} %`; };
async function load() {
  txt.textContent = 'Maľujem steny…'; await new Promise((r) => setTimeout(r, 30)); makeMaterials(bakeTextures(renderer, lowQ)); buildHouse(); crawlHole(-3.7, -13.5); rubble = new Rubble(); wall = new BreachWall(rubble);
  for (const [x0, x1] of [[DOOR.x - DOOR.half, DOOR.x - DOOR.w / 2 - 0.1], [DOOR.x + DOOR.w / 2 + 0.1, DOOR.x + DOOR.half]]) addCollider(V((x0 + x1) / 2, CEIL_H / 2, DOOR.z - DOOR.depth / 2), V((x1 - x0) / 2, CEIL_H / 2, DOOR.depth / 2), 0);
  inner.push(place('locker', DOOR.x - 0.28, 0, DOOR.z - 0.85, 0.06), place('bunk', DOOR.x + 0.25, 0, DOOR.z - 1.35, -0.05), place('mattress', DOOR.x + 0.42, 0.95, DOOR.z - 0.78, 0.03, { rx: 1.45 })); innerCol = addCollider(V(DOOR.x, 0.9, DOOR.z - 1.05), V(1.15, 0.9, 0.45), 0); buildNav(); step();
  const roster = (await (await fetch('models/crowd/roster.json')).json()).chars, ids = ['gejza', 'robo', 'maros', 'marek', 'lajos', 'vlado', 'dezo', 'dedo'];
  await Promise.all([loadOfficerTemplate(step), setupView(camera).then(step), ...ids.map((id) => loadBody(roster.find((c) => c.id === id)).then((b) => { B[id] = b; step(); }))]);
  sk2 = newMate('SOKOL-2', 'pick', 'baton', -1.05, 4.4).pack('pick'); sk3 = newMate('SOKOL-3', 'cap', 'baton', 0.85, 1.5).pack('bar');          /* (the heavy tools stay on their backs until there is a wall to dig in) */ sk4 = newMate('SOKOL-4', 'beam', 'baton', 1.4, 4.5); sk5 = newMate('SOKOL-5', 'shield', null, -0.5, 0.9); mates.push(sk2, sk3, sk4, sk5);
  const used = {}, con = (id, o) => { const c = new Con(B[id], { ...o, clone: !!used[id] }); used[id] = true; return c; };
  con('gejza', { x: -0.7, z: -15.2, group: 'b1', state: 'hold' }); con('marek', { x: 0.5, z: -15.6, group: 'b1', state: 'hold', armed: true }); con('lajos', { x: -0.2, z: -17, group: 'b1', state: 'hold' });
  con('robo', { x: -0.5, z: -6.2, group: 'run', yaw: 0 }); con('maros', { x: 0.6, z: -7.4, group: 'run' });
  con('vlado', { x: -2.4, z: -32.6, group: 'day', armed: true, tough: 1.2 }); con('dezo', { x: 2.2, z: -33.9, group: 'day' }); con('robo', { x: 0.2, z: -34.9, group: 'day', name: 'Paľo' }); con('gejza', { x: 3.6, z: -31.2, group: 'day', name: 'Fero', armed: true });
  con('dedo', { x: -8.7, z: -31.95, yaw: 0, group: 'civil', state: 'civil' });
  con('maros', { x: 9.7, z: -40.7, group: 'lobby', name: 'Milan' }); con('marek', { x: 11.4, z: -41.0, group: 'lobby', name: 'Laco' });
  con('lajos', { x: 9.2, z: -50.6, group: 'last', name: 'Béla' }); con('vlado', { x: 10.6, z: -48.4, group: 'last', name: 'Rudo ml.', armed: true, tough: 1.2 }); con('dezo', { x: 12.4, z: -47.2, group: 'last', name: 'Miro' }); con('robo', { x: 10.7, z: -51.1, group: 'last', name: 'Jano' }); con('gejza', { x: 12.2, z: -50.5, group: 'last', name: 'Edo', armed: true });
  place('plank', 11.86, 0.8, -32.9, Math.PI / 2, { rz: 1.47, arg: 1.62 });
  characters(men); for (const m of men) m.item = m.group !== 'civil' && rnd() < 0.42 ? pick(THINGS) : null; hooks.fell = (c) => { if (P.duel === c) { P.duel = null; c.fromDuel = true; } };
  loaded = true; tick(0.016); await renderer.compileAsync(scene, camera).catch(() => {}); warmUp(); btn.disabled = false; btn.textContent = 'Začať'; txt.textContent = ''; for (const b of document.querySelectorAll('[data-cast]')) b.disabled = false; $('#fade').classList.add('clear');
  const cast = Q.get('cast'); if (cast) skipTo(cast);
}
requestAnimationFrame(frame); load().catch((e) => { console.error(e); txt.textContent = `Nepodarilo sa načítať (${e.message}). Obnov stránku.`; });

installImprove({ level: 'chodby', canvas, renderer, scene, camera, redraw: () => render(clock), isActive: () => started && !paused, getPose: () => ({ x: P.pos.x, z: P.pos.z, yaw: Math.round(P.yaw * 1000) / 1000, pitch: Math.round(P.pitch * 1000) / 1000 }), setPose: (p) => { P.pos.set(p.x, 0, p.z); P.yaw = p.yaw; P.pitch = p.pitch; }, meta: () => ({ level: { phase, t: Math.round(clock) } }) });
window.__chodby = { renderNow: () => render(clock), skipTo, startEscort, startLane, press, get way() { return way; }, get grab() { return grab; }, pieces, shout, beaten, keepPace, pace, sounds, P, F, men, mates, stats, view, keys, vhs, begin, setPhase, goal, startWall, startPry, pullBar, blazeScene, kickDay, openB1, openInner, insideBang, bang, lob, tear, hitButton, throwNade, letGo, camera, scene, lampC, bulbs, hemi, blazeL, coreMat, M, get wall() { return wall; }, get phase() { return phase; }, get clock() { return clock; }, get loaded() { return loaded; }, set pulls(v) { pulls = v; }, get pulls() { return pulls; }, set locked(v) { locked = v; },
  tick, step: (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) tick(dt); render(clock); }, sim: (s, dt = 1 / 30) => { for (let t = 0; t < s; t += dt) tick(dt); render(clock); } };
void metreUV;
