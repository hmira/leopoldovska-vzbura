// Leopoldovská vzbura — game loop: loading, input, player control, cameras, partner, HUD, drill objectives.
import { THREE, $, clamp, lerp, damp, wrapAngle, turnBody, smooth, UP, CFG, canvas, renderer, scene, camera, sun, SUN_DIR, SUN_DIST, post, render, setQuality, quality, onResize, reflection, shadowCache } from './core.js';
import { officerDetail, setLodScale, prewarmLod, lodLoaded } from './lod.js';
import { firstHit, asOne } from './thrift.js';
import { warmUpGpu } from './warmup.js';
import { installImprove } from './improve.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { setupDoors, finishDoors, updateDoors, autoOpen, interact, kick, kickStance, promptFor, shotHit } from './doors.js';
import { bump } from './steps.js';
import { setupPrison, bulletTargets, SOLID_LAYER, camBlockers, collide, fastRays, groundHeightAt, findLedge, spaceFree, crate, crateMat, updateCutaway, lineFree } from './world.js';
import { loadFaces, faceTalk } from './squad_faces.js';
import { Officer, setTemplate, addKicks, TOP_SHOT_H, ONESHOT, facesReady } from './officer.js';
import { PartnerAI } from './partner.js';
import { Inmate, setInmateTemplate, loadInmate } from './inmate.js';
import { loadCrowd, prewarmCrowd, updateCrowd, crowdShot, crowd, crowdEvents, scatter } from './crowd.js';
import { casualties, hitMan, aimMan, wound } from './wounded.js';
import { prepareBlood } from './blood.js';
import { setupCasualties, allSafe } from './casualty.js';
import { fireRound, passRound, updateFx, setShellBounce } from './fx.js';
import { setupProps, updateProps } from './props.js';
import { setupVehicles, updateVehicles } from './vehicles.js';
import { updateDamage, vehicleEvents, HIT_LAYER } from './vehicle_damage.js';
import { setupRiot, updateRiot } from './riot.js';
import { smash, blast } from './panes.js';
import { prepareGatePage, setupGate } from './level_gate.js';
import { dress, KITS } from './squad_gear.js';
import { prepareBoilerPage, setupBoiler } from './level_boiler.js';
import { prepareArrivalPage, setupArrival } from './level_arrival.js';
import { prepareVpadPage, setupVpad } from './level_vpad.js';
import { initAudio, sfx, setListener, setMuted, audio } from './audio.js';
import { say as voiceSay, preloadVoices, voiceHooks } from './voice.js';
voiceHooks.add(faceTalk);       // SOKOL-1 and SOKOL-2 speak with their own mouths

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3();
const _ahead = new THREE.Vector3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

/* ───────────── State ───────────── */
const state = {
  running: false, ready: false, everStarted: false, toggledAt: -1e9,
  mode: 'tps', crouch: false, blend: 0, shoulder: 1, shoulderK: 1, chest: false, chestBlend: 0, chestT: 0, exposure: 1,
  camYaw: 0, camPitch: -0.12, topHeight: CFG.topHeight,
  topFocus: new THREE.Vector3(), lookAhead: new THREE.Vector3(),
  shake: 0, shots: 0, hits: 0, teamHits: 0, orbit: 0, aimZoom: 0,
  done: new Set(), finished: false, difficulty: 'normal', nohud: false, fireMode: 'auto',
};
const settings = { sens: 1, quality: 'low', volume: 0.8, perf: false, difficulty: 'normal', bigSubs: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem('vzbura.settings') || '{}')); } catch { /* private mode */ }
settings.sens = clamp(Number(settings.sens) || 1, 0.3, 2.5);
settings.volume = clamp(Number.isFinite(+settings.volume) ? +settings.volume : 0.8, 0, 1);
settings.quality = settings.quality === 'high' ? 'high' : 'low';
settings.difficulty = settings.difficulty === 'hard' ? 'hard' : 'normal';
settings.perf = !!settings.perf;
settings.bigSubs = !!settings.bigSubs;
state.difficulty = settings.difficulty;
const IS_MOBILE = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
let time = 0;
let player = null, partner = null, ai = null, inmate = null;
// ?level=brana (level_gate.js) alebo ?level=kotolna (level_boiler.js) namiesto výcvikového dvora
const LEVEL_PARAM = new URLSearchParams(location.search).get('level') || '';
const GATE = LEVEL_PARAM === 'brana';
const BOILER = LEVEL_PARAM === 'kotolna';
const ARRIVAL = LEVEL_PARAM === 'prijazd';     // level_arrival.js: the van through the Leopold Gate
const VPAD = LEVEL_PARAM === 'vpad';           // level_vpad.js: storming the four-storey block
const CUSTOM_LEVEL = GATE || BOILER || ARRIVAL || VPAD;
let level = null;
if (GATE) prepareGatePage();
else if (BOILER) prepareBoilerPage();
else if (ARRIVAL) prepareArrivalPage();
else if (VPAD) prepareVpadPage();
const keys = new Set();
const mouse = { x: innerWidth / 2, y: innerHeight / 2, lmb: false, rmb: false, dx: 0, dy: 0 };
let locked = false, wantUnlock = false, fireQueued = false;

/* ───────────── Loading ───────────── */
const loader = new GLTFLoader();
loader.setDRACOLoader(new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/'));   // the prison's meshes are Draco-compressed (5x smaller)
const progress = { Officer: 0, Prison: 0, Inmate: 0, Textures: 0 };
const EXPECT = { Officer: 4.4e6, Prison: 26.5e6, Inmate: 2.7e6, Textures: 2.4e6 };
const TOTAL_EXPECT = EXPECT.Officer + EXPECT.Prison + EXPECT.Inmate + EXPECT.Textures;
const NAMES_SK = { Prison: 'väznica', Officer: 'príslušník', Inmate: 'väzeň', Textures: 'textúry' };
let loadStageText = '';
function setLoadBar(ratio, label, sub) {
  const pct = Math.round(clamp(ratio, 0, 1) * 100);
  const bar = $('#loadbar i'), pctEl = $('#loadpct'), box = $('#loadBox'), lbl = $('#loadLabel'), subEl = $('#loadSub');
  if (bar) bar.style.width = (clamp(ratio, 0, 1) * 100).toFixed(1) + '%';
  if (pctEl) pctEl.textContent = pct + '%';
  if (box) box.setAttribute('aria-valuenow', String(pct));
  if (label && lbl) lbl.textContent = label;
  if (sub !== undefined && subEl) subEl.textContent = sub;
}
function showProgress() {
  const bytes = progress.Officer * EXPECT.Officer + progress.Prison * EXPECT.Prison + progress.Inmate * EXPECT.Inmate + progress.Textures * EXPECT.Textures;
  const baseP = bytes / TOTAL_EXPECT;
  const p = CUSTOM_LEVEL ? baseP * 0.55 : baseP * 0.96;
  const active = Object.keys(EXPECT).filter((k) => progress[k] < 0.99).map((k) => NAMES_SK[k]);
  const mbGot = (bytes / 1e6).toFixed(1), mbAll = (TOTAL_EXPECT / 1e6).toFixed(0);
  const sub = loadStageText || (active.length ? `${mbGot} / ~${mbAll} MB · ${active.join(', ')}` : `${mbGot} MB stiahnutých`);
  const title = VPAD ? 'Načítavam vpád do budovy…' : ARRIVAL ? 'Načítavam príjazd do Leopoldova…' : BOILER ? 'Načítavam zásah pri kotolni…' : GATE ? 'Načítavam bránu bloku C…' : 'Načítavam dvor…';
  setLoadBar(p, title, sub);
}
// one wrapper file, read with progress; `p0`..`p1` is its share of the model's bar
async function fetchJSON(url, name, size, p0, p1) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const total = +res.headers.get('content-length') || size;
  const reader = res.body?.getReader();
  let text;
  if (reader) {
    const chunks = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      progress[name] = Math.min(0.97, p0 + (p1 - p0) * got / Math.max(total, got * 1.02)); showProgress();
    }
    text = new TextDecoder().decode(chunks.length === 1 ? chunks[0] : await new Blob(chunks).arrayBuffer());
  } else text = await res.text();
  return JSON.parse(text);
}
async function loadModel(name) {
  // a big model's base64 may be split into parts (blender/wrap_glb.py): the head lists the other parts
  const head = await fetchJSON(`models/${name}.glb.json`, name, EXPECT[name], 0, 1 / Math.ceil(EXPECT[name] / 14e6));
  const parts = head.parts || [];
  const rest = await Promise.all(parts.map((p, i) => fetchJSON(`models/${p}`, name, EXPECT[name] / (parts.length + 1), (i + 1) / (parts.length + 1), (i + 2) / (parts.length + 1))));
  const glb = head.glb + rest.map((r) => r.glb).join('');
  const bin = Uint8Array.from(atob(glb), (c) => c.charCodeAt(0));
  const gltf = await loader.parseAsync(bin.buffer, '');
  progress[name] = 1; showProgress();
  return gltf;
}

// the officer's baked texture set (Blender hi-res → game mesh): colour, tangent-space normal, ORM
let texDone = 0;
const TEX_TOTAL = 3;
function loadTex(file, srgb) {
  return new THREE.TextureLoader().loadAsync(`models/${file}`).then((t) => {
    t.flipY = false; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texDone++; progress.Textures = Math.min(1, texDone / TEX_TOTAL); showProgress();
    return t;
  });
}
const zoneTex = (f) => new THREE.TextureLoader().loadAsync(`models/${f}`).then((t) => { t.flipY = false; return t; }).catch(() => null);   // masky zón atlasu (ladenie vzhľadu)
const officerTex = Promise.all([loadTex('officer_color.jpg', true), loadTex('officer_normal.jpg'), loadTex('officer_orm.jpg'), zoneTex('officer_zones1.png'), zoneTex('officer_zones2.png'), facesReady, loadFaces()])
  .then(([color, normal, orm, zA, zB, faces]) => ({ color, normal, orm, zA, zB, faces }));

const kickClips = fetch('models/kicks.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);      // Mixamo kicks, retargeted (see addKicks)
Promise.all([loadModel('Officer'), loadModel('Prison'), officerTex, loadInmate().then((t) => { progress.Inmate = 1; showProgress(); return t; }), kickClips]).then(async ([officer, prison, tex, inmateGltf, kicks]) => {
  loadStageText = 'Pripravujem scénu a materiály…';
  setLoadBar(CUSTOM_LEVEL ? 0.56 : 0.97, 'Pripravujem scénu…', loadStageText);
  await new Promise((r) => requestAnimationFrame(r));
  setupPrison(prison);
  setupDoors(prison.scene);
  setupProps();
  const vehiclesReady = GATE || VPAD ? null : setupVehicles().catch((e) => console.warn('vehicles', e));
  window.__riot = setupRiot(prison.scene);
  finishDoors();
  setTemplate(officer, tex);
  if (kicks) addKicks(kicks);
  setInmateTemplate(inmateGltf);
  inmate = new Inmate({ pos: new THREE.Vector3(-4, 0, -5), yaw: 0.6, home: new THREE.Vector3(-3, 0, -5), roam: 8 });
  inmate.onGetDown = () => {
    if (!state.running || time - (state.lastShout ?? -99) < 10) return;
    state.lastShout = time;
    radio('SOKOL-1', 'K zemi! Ľahni si, ruky za hlavu!');
    setTimeout(() => radio('VÄZEŇ', 'Dobre, dobre! Už ležím!'), 1500);
  };
  player = new Officer({ name: 'SOKOL-1', pos: new THREE.Vector3(0, 0, 6), yaw: Math.PI });
  partner = new Officer({ name: 'SOKOL-2', variant: 'partner', pos: new THREE.Vector3(1.6, 0, 8.2), yaw: Math.PI });
  dress(player, KITS.riot); dress(partner, KITS.bajza);      // no anachronistic „POLÍCIA“ patch on the vests (1990: VB / ZNB)
  ai = new PartnerAI(partner, player);
  ai.say = (t) => radio('SOKOL-2', t);
  player.onStep = partner.onStep = (o, hs) => sfx.step(o.pos, o === player, hs > 3 ? 1.3 : 1);
  setShellBounce((p, n) => sfx.shell(p, n));
  let crowdPromise = null;
  if (CUSTOM_LEVEL) {
    inmate.root.visible = false; inmate.pos.set(0, -50, -200); inmate.body?.set(0, -50, -200);        // the lone man of the training yard is not in this one
    const args = { state, player, partner, ai, radio, voice: { say: voiceSay, preload: preloadVoices }, mouse, sens: () => settings.sens, dyn: window.__dyn, rifleOn, ping: pingAt, shoot: handleShot };
    level = VPAD ? setupVpad(args) : ARRIVAL ? setupArrival(args) : BOILER ? setupBoiler(args) : setupGate(args);
  } else {
  // the crowd: 20 more inmates over the yard, streamed in after the game is up (models/crowd/)
  let spots = [];
  let spot = 0;
  crowdPromise = Promise.resolve(vehiclesReady).then(() => {          // only when the vehicles stand: chosen before, somebody stood with his legs in a car
    spots = scatter(20, [{ x: 0, z: 6, r: 12 }, { x: inmate.pos.x, z: inmate.pos.z, r: 8 }], { x: 0, z: 6, count: 6, r: [14, 45] });
    return loadCrowd(() => spots[spot++] ?? { x: -6 + spot, z: -10 });
  }).catch((e) => console.warn('crowd failed to load', e));
  crowdEvents.shout = (m, line) => {
    if (!state.running || time - (state.lastCrowdShout ?? -99) < 3) return;
    state.lastCrowdShout = time; radio(m.nick.toUpperCase(), line);
  };
  crowdEvents.down = () => {
    if (!state.running || time - (state.lastShout ?? -99) < 10) return;
    state.lastShout = time; radio('SOKOL-1', 'K zemi! Ľahni si, ruky za hlavu!');
  };
  crowdEvents.rockHit = (p) => {
    if (!state.running) return;
    state.shake = Math.min(1, state.shake + 0.6); sfx.thud(p);
    flashHitEdge(p);
    if (time - (state.lastRockCall ?? -99) > 12) { state.lastRockCall = time; radio('SOKOL-2', 'Pozor, hádžu kamene!'); }
  };
  }
  window.__vzbura = { THREE, scene, camera, player, partner, ai, inmate, crowd, state, mouse, keys, toggleCamera, CFG, post, setQuality, level, redraw: () => render(time) };
  installImprove({
    level: LEVEL_PARAM ? { brana: 'brana', kotolna: 'kotolna', prijazd: 'prijazd' }[LEVEL_PARAM] || LEVEL_PARAM : 'dvor',
    canvas, renderer, scene, camera, redraw: () => render(time), isActive: () => state.running,
    getPose: () => ({ pos: [player.pos.x, player.pos.y, player.pos.z].map((v) => Math.round(v * 100) / 100), yaw: Math.round(player.yaw * 1000) / 1000, camYaw: Math.round(state.camYaw * 1000) / 1000, camPitch: Math.round(state.camPitch * 1000) / 1000, mode: state.mode }),
    setPose: (p) => { player.pos.set(...p.pos); player.yaw = p.yaw; state.camYaw = p.camYaw; state.camPitch = p.camPitch; },
    meta: () => ({
      perf: window.__vzbura?.perf || null,
      level: {
        player: { pos: [player.pos.x, player.pos.y, player.pos.z].map((v) => Math.round(v * 100) / 100), yaw: Math.round(player.yaw * 100) / 100 },
        mate: partner ? { pos: [partner.pos.x, partner.pos.z].map((v) => Math.round(v * 100) / 100), mode: ai?.mode } : null,
        cameraMode: state.mode, camYaw: Math.round((state.camYaw ?? 0) * 100) / 100, camPitch: Math.round((state.camPitch ?? 0) * 100) / 100,
        time: Math.round(time), hits: state.hits, difficulty: state.difficulty, quality: quality.level,
        crowd: { total: crowd.length, near: crowd.filter((c) => c?.root?.visible && (c.lod ?? 1) <= 2).length },
      },
    }),
  });
  setQuality(settings.quality);
  applyRenderScale(1.0);
  setLodScale(IS_MOBILE ? 0.65 : settings.quality === 'low' ? 0.8 : 1);
  if (IS_MOBILE) {
    reflection.every = Math.max(reflection.every, 2);
    shadowCache.every = Math.max(shadowCache.every, 2);
  }
  state.ready = true;
  const btn = $('#deploy');
  const go = () => { setLoadBar(1, 'Pripravené', ''); document.body.classList.add('loaded'); btn.disabled = false; btn.textContent = 'Nastúpiť'; };
  const compileAndGo = async () => {
    setLoadBar(0.99, 'Pripravujem grafiku…', 'Modely, textúry a shadery idú na grafickú kartu…');
    try {
      await Promise.race([Promise.all([vehiclesReady, lodLoaded]), new Promise((r) => setTimeout(r, 20000))]);   // never hold the button for good
      fastRays();
      const far = [player, partner, ...(level?.extras ?? []).map((e) => e.o)].flatMap((o) => (o?.root ? prewarmLod(o.root) : []));
      far.push(...await prewarmCrowd());
      await new Promise((r) => requestAnimationFrame(r));
      const one = asOne(scene, scene); console.info(`[thrift] ${one.many} still meshes in ${one.calls} draws`);
      const specks = prepareBlood();
      if (!/[?&]nowarm\b/.test(location.search)) warmUpGpu({ renderer, scene, render, time, extraGeometries: far });   // ?nowarm: A/B
      specks();
    } catch (e) { console.warn('GPU warm-up skipped', e); }
    go();
  };
  if (level?.noCrowd) {
    level.ready.then(compileAndGo);
  } else if (level) {
    btn.textContent = BOILER ? 'Sektory sa pripravujú…' : 'Väzni sa zbiehajú…';
    const need = VPAD ? 8 : BOILER ? 12 : 18;
    const poll = setInterval(() => {
      const n = Math.min(crowd.length, need);
      setLoadBar(0.56 + 0.44 * (n / need), 'Načítavam dav väzňov…', VPAD ? (n ? `Väzni v budove: ${n} / ${need}` : 'Staviam budovu a svetlo v miestnostiach…') : BOILER ? `Vzbúrenci v sektoroch: ${n} / ${need}` : `Väzni pri bráne: ${n} / ${need}`);
    }, 150);
    level.ready.then(() => { clearInterval(poll); compileAndGo(); });
  } else if (crowdPromise) {
    btn.textContent = 'Väzni sa zbiehajú…';
    const total = 20;
    const upd = () => { const n = Math.min(crowd.length, total); setLoadBar(0.56 + 0.44 * (n / total), 'Načítavam dav väzňov…', `Väzni na dvore: ${n} / ${total}`); };
    upd();
    const poll = setInterval(upd, 150);
    crowdPromise.finally(() => { clearInterval(poll); compileAndGo(); });
  } else {
    compileAndGo();
  }
}).catch((err) => {
  console.error(err);
  $('#status').textContent = `Hru sa nepodarilo načítať (${err && err.message || err}). Obnov stránku a skús znova. `;
  $('#deploy').textContent = 'Chýbajú súbory';
});

/* ───────────── Input ───────────── */
const lockHint = $('#lockHint');
addEventListener('keydown', (e) => {
  if (e.code === 'F3') { e.preventDefault(); if (!e.repeat) setPerf(!settings.perf); return; }
  if (e.code === 'F1') { e.preventDefault(); if (!e.repeat) toggleControls(); return; }
  if (e.code === 'Escape' && controlsModal && !controlsModal.hidden) { e.preventDefault(); toggleControls(false); return; }
  if (!state.running || state.ended) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyE' && care.key()) return;
  if (level?.key(e.code)) return;
  if (e.code === 'KeyV') { toggleCamera(); dismissTip('firstHit'); }
  if (e.code === 'KeyC') toggleCrouch();
  if (e.code === 'KeyK') toggleChestCam();
  if (e.code === 'KeyR' && !level?.unarmed && player.startReload()) { reloadSounds(player); complete('reload'); dismissTip('lowAmmo'); }
  if (e.code === 'KeyB') toggleFireMode();
  if (e.code === 'KeyM') {
    userMuted = !userMuted;
    syncAudioMute();
    showHudToast(userMuted ? 'Zvuk vypnutý (M)' : 'Zvuk zapnutý (M)', 1400);
  }
  if (e.code === 'KeyH') setNoHud(!state.nohud, true);
  if (e.code === 'KeyE') { interact(player.pos, player.yaw, [partner.pos, inmate?.pos]); dismissTip('interact'); }
  if (e.code === 'KeyX') {                  // step in to a leg's length of the door / grille and square up to it, then kick
    dismissTip('interact');
    const st = player.kicking() ? null : kickStance(player.pos, state.mode === 'tps' ? state.camYaw + Math.PI : player.yaw);
    const km = player.kick(() => { if (kick(player.pos, player.yaw)) { state.shake = Math.min(1, state.shake + 0.3); state.punch = 1; state.hitstop = 0.06; } }, st ? st.yaw : state.mode === 'tps' ? state.camYaw + Math.PI : undefined, undefined, undefined, st ? { x: st.cx, z: st.cz, nx: st.nx, nz: st.nz } : null);
    if (km) player.kickTo = st ? { x: st.cx + st.nx * km.reach, z: st.cz + st.nz * km.reach } : null;
  }
  if (e.code === 'KeyT') dismissTip('interact');
  if (e.code === 'KeyQ') state.shoulder *= -1;
  if (e.code === 'KeyF') { ai.command('toggle'); if (ai.mode === 'hold') complete('hold'); dismissTip('firstHit'); }
  if (e.code === 'KeyG') { if (ai.command('goto', player.aimPoint)) { complete('goto'); pingAt(ai.goal); } dismissTip('firstHit'); }
  if (e.code === 'Escape' && !locked) pause();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { clearInputs(); setMuted(true); });
addEventListener('focus', () => syncAudioMute());
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearInputs(); setMuted(true); } else syncAudioMute(); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousedown', (e) => {
  if (!state.running) return;
  if (state.mode === 'tps' && !locked) requestLock();
  if (e.button === 0) { mouse.lmb = true; fireQueued = true; }
  if (e.button === 2) mouse.rmb = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouse.lmb = false; if (e.button === 2) mouse.rmb = false; });
addEventListener('mousemove', (e) => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  if (locked || mouse.lmb || mouse.rmb) { mouse.dx += e.movementX || 0; mouse.dy += e.movementY || 0; }
});
canvas.addEventListener('wheel', (e) => {
  if (state.mode !== 'top') return;
  e.preventDefault();
  state.topHeight = clamp(state.topHeight * (1 + Math.sign(e.deltaY) * 0.1), CFG.topMin, CFG.topMax);
}, { passive: false });
function requestLock() {
  try { const p = canvas.requestPointerLock?.(); if (p && p.catch) p.catch(() => {}); } catch { /* drag-to-look still works */ }
}
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  const modalOpen = controlsModal && !controlsModal.hidden;
  if (!locked && state.running && state.mode === 'tps' && !wantUnlock && !modalOpen && $('#banner').hidden && performance.now() - state.toggledAt > 1200) pause();
  if (!locked) wantUnlock = false;
  lockHint.hidden = locked || state.mode !== 'tps' || modalOpen || !$('#banner').hidden;
});

function toggleCamera() {
  state.toggledAt = performance.now();
  if (state.mode === 'tps') {
    state.mode = 'top';
    state.topFocus.copy(player.pos);
    if (locked) { wantUnlock = true; document.exitPointerLock(); }
    $('#modeName').textContent = 'Zhora';
    document.body.classList.add('overhead');
    lockHint.hidden = true;
    complete('overhead');
  } else {
    lockHint.hidden = locked;
    state.mode = 'tps';
    state.camYaw = player.yaw - Math.PI; state.camPitch = -0.12;
    requestLock();
    $('#modeName').textContent = modeLabel();
    document.body.classList.remove('overhead');
  }
}
// C: crouch (podrep) on / off — only the body goes down (the Mixamo Pro Rifle Pack's crouched idle and 8-way crouched
// walk, src/officer.js), the view stays the one he has. Running (Shift) or a jump (Space) stands him up.
function toggleCrouch(on = !state.crouch) {
  state.crouch = on; player.crouch = on;
  document.body.classList.toggle('crouched', on);
}
// K: the chest camera (first person, a body-worn camera on the vest) instead of over the shoulder; the default stays
// over the shoulder. From the overhead view it comes straight down into the chest camera.
const modeLabel = () => (state.mode === 'top' ? 'Zhora' : state.chest ? 'Hrudná kamera' : 'Cez rameno');
function toggleChestCam() {
  if (state.mode === 'top') { state.chest = true; toggleCamera(); }
  else { state.chest = !state.chest; $('#modeName').textContent = modeLabel(); }
  if (state.chest) state.chestT = 0;
  document.body.classList.toggle('chestcam', state.chest);
}
let userMuted = false;
function syncAudioMute() {
  audio.volume = settings.volume;
  const suspended = !state.running || document.hidden || (controlsModal && !controlsModal.hidden);
  setMuted(userMuted || suspended);
}
function clearInputs() {
  keys.clear(); mouse.lmb = mouse.rmb = false; mouse.dx = mouse.dy = 0; fireQueued = false; state.spaceHeld = false;
  window.__touch?.reset?.();
}
function releaseLock() {
  if (document.pointerLockElement) {
    wantUnlock = true;
    try { document.exitPointerLock?.(); } catch { /* ignore */ }
  }
}
function pause() {
  ctrlReturnToPlay = false;
  if (controlsModal && !controlsModal.hidden) { controlsModal.hidden = true; document.body.classList.remove('modalopen'); }
  state.running = false;
  releaseLock();
  clearInputs();
  syncAudioMute();
  document.body.classList.remove('playing');
  $('#briefText').textContent = VPAD ? 'Pauza. Budova počká.' : ARRIVAL ? 'Pauza. Dodávka počká.' : BOILER ? 'Pauza. Sektor počká.' : GATE ? 'Pauza. Brána počká.' : 'Pauza. Dvor počká.';
  $('#deploy').textContent = 'Pokračovať';
  const nl = $('#nextLevel'); if (nl) nl.hidden = false;
  const rb = $('#restartBtn'); if (rb) rb.hidden = false;
  renderProgress();
  requestAnimationFrame(() => $('#deploy')?.focus());
}
const fadeVeil = $('#fadeVeil');
function revealFade() {
  if (!fadeVeil) return;
  requestAnimationFrame(() => requestAnimationFrame(() => fadeVeil.classList.add('clear')));
}
revealFade();
addEventListener('pageshow', revealFade);
function pulseFadeIn() {
  if (!fadeVeil) return;
  fadeVeil.style.transition = 'none';
  fadeVeil.classList.remove('clear');
  void fadeVeil.offsetWidth;
  fadeVeil.style.transition = '';
  requestAnimationFrame(() => fadeVeil.classList.add('clear'));
}
function toggleFireMode() {
  if (!state.running) return;
  state.fireMode = state.fireMode === 'auto' ? 'semi' : 'auto';
  if (sfx.fireMode) sfx.fireMode(); else sfx.clack?.(1.3);
  showHudToast(state.fireMode === 'semi' ? 'vz. 58 · Jednotlivé rany' : 'vz. 58 · Dávky', 1200);
}
$('#weaponPanel')?.addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  toggleFireMode();
});
function deploy() {
  initAudio();
  const firstStart = !state.everStarted;
  if (firstStart && ARRIVAL) {
    level.start();
  } else if (firstStart && level) {
    level.start();
    const msg = VPAD
      ? 'VPÁD: Barikády a zamknuté dvere vykopni [X]. Tri rany väčšinou stačia. Oheň nechaj na hasičov [E].'
      : BOILER
      ? 'ZÁSAH PRI KOTOLNI: Zabezpeč 3 sektory so SOKOL-2 a SOKOL-3 pomocou varovnej paľby a plynu [T].'
      : 'BRÁNA BLOKU C: Postupuj pod štítom SOKOL-5, prelom barikádu [X] a vyžeň obrancov plynom [T].';
    setTimeout(() => { if (state.running) showTip('levelBrief', msg, 7500); }, 1400);
  } else if (firstStart) {
    state.camYaw = player.yaw - Math.PI; state.camPitch = -0.12;
    radio('VELÍN', 'SOKOL, dvor bloku C je váš. Začnite výcvik.');
    setTimeout(() => radio('SOKOL-2', 'Som hneď za tebou.'), 2600);
    setTimeout(() => { if (state.running && !state.hits) showTip('start', 'Zameraj bedňu so zásobami (PTM) a vystreľ (ĽTM).', 6000); }, 2200);
    syncObjHighlight();
  }
  state.running = true; state.everStarted = true;
  syncAudioMute();
  document.body.classList.add('playing');
  if (firstStart) pulseFadeIn();
  canvas.focus();
  lockHint.hidden = locked || state.mode !== 'tps';
  if (state.mode === 'tps') requestLock();
}
$('#deploy').addEventListener('click', deploy);
const restartMission = () => {
  releaseLock(); clearInputs();
  if (fadeVeil) { fadeVeil.classList.remove('clear'); setTimeout(() => location.reload(), 240); }
  else location.reload();
};
casualties.men = () => (level || !inmate?.root.visible ? crowd : [inmate, ...crowd]);
const care = setupCasualties({ state, get player() { return player; }, radio, tip: showTip, time: () => time, level: () => level, restart: restartMission, crouch: toggleCrouch, release: () => { releaseLock(); clearInputs(); } });
$('#restartBtn')?.addEventListener('click', restartMission);
$('#bannerRestart')?.addEventListener('click', restartMission);
$('#bannerStay')?.addEventListener('click', () => { $('#banner').hidden = true; if (state.mode === 'tps') requestLock(); });
const controlsModal = $('#controlsModal');
let ctrlReturnToPlay = false;
function toggleControls(force) {
  if (!controlsModal) return;
  const open = force !== undefined ? !!force : controlsModal.hidden;
  if (open === !controlsModal.hidden) return;
  if (open) {
    ctrlReturnToPlay = state.running;
    if (state.running) state.running = false;
    releaseLock();
    clearInputs();
    controlsModal.hidden = false;
    document.body.classList.add('modalopen');
    syncAudioMute();
    lockHint.hidden = true;
    $('#ctrlClose')?.focus();
  } else {
    controlsModal.hidden = true;
    document.body.classList.remove('modalopen');
    clearInputs();
    if (ctrlReturnToPlay) {
      ctrlReturnToPlay = false;
      state.running = true;
      state.toggledAt = performance.now();
      syncAudioMute();
      canvas.focus();
      lockHint.hidden = locked || state.mode !== 'tps';
      if (state.mode === 'tps') requestLock();
    } else {
      syncAudioMute();
      $('#controlsBtn')?.focus();
    }
  }
}
$('#controlsBtn')?.addEventListener('click', () => toggleControls(true));
$('#ctrlClose')?.addEventListener('click', () => toggleControls(false));
controlsModal?.addEventListener('click', (e) => { if (e.target === controlsModal) toggleControls(false); });
for (const a of document.querySelectorAll('.levels a[data-level=""]')) a.setAttribute('href', location.pathname);
for (const a of document.querySelectorAll('#nextLevel, .levels a, #banner a')) {
  a.addEventListener('click', (e) => {
    releaseLock(); clearInputs();
    if (!fadeVeil || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const href = a.href;
    fadeVeil.classList.remove('clear');
    setTimeout(() => { location.href = href; }, 260);
  });
}
window.__touch = { kind: ARRIVAL ? 'arrival' : 'main',       // (src/touch.js has its own sensitivity: the mouse's is taken out here)
  look: (dx, dy) => { mouse.dx += dx / settings.sens; mouse.dy += dy / settings.sens; }, isAim: () => mouse.rmb, isCrouch: () => state.crouch, onTarget: () => state.onCrate || !!inmate && rifleOn(inmate), point: (x, y) => { mouse.x = x; mouse.y = y; },
  fire: (d) => { mouse.lmb = d; if (d) fireQueued = true; }, aim: (d) => { mouse.rmb = d; }, pause: () => { if (state.running) pause(); } };
import('./touch.js');

const PROG_KEY = 'leopoldov_progress';
const CHAPTERS = [
  { key: 'prolog', label: 'Prológ' },
  { key: 'arrival', label: 'Príjazd' },
  { key: 'yard', label: 'Dvor' },
  { key: 'canal', label: 'Kanál K-7' },
  { key: 'gate', label: 'Brána' },
  { key: 'boiler', label: 'Kotolňa' },
  { key: 'roof', label: 'Strecha' },
  { key: 'chodby', label: 'Zabarikádovaní' },
  { key: 'vpad', label: 'Vpád' },
];
function readProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(PROG_KEY) || '{}');
    return Object.fromEntries(CHAPTERS.map((c) => [c.key, !!p[c.key]]));
  } catch { return Object.fromEntries(CHAPTERS.map((c) => [c.key, false])); }
}
function renderProgress(p = readProgress()) {
  const n = CHAPTERS.reduce((acc, c) => acc + (p[c.key] ? 1 : 0), 0);
  const cnt = $('#progCount'), bdg = $('#progBadges'), doneEl = $('#campDone');
  if (cnt) cnt.textContent = `${n}/${CHAPTERS.length}`;
  if (doneEl) doneEl.hidden = n < CHAPTERS.length;
  if (bdg) {
    bdg.innerHTML = CHAPTERS.map((c) => (p[c.key] ? `<span class="ok">${c.label} ✓</span>` : c.label)).join(' · ');
  }
  for (const a of document.querySelectorAll('.levels a[data-prog]')) {
    a.classList.toggle('done', !!p[a.dataset.prog]);
  }
}
$('#epilogueBtn')?.addEventListener('click', () => { releaseLock(); window.__touch?.reset?.(); $('#epLink')?.click(); });
{
  const rb = $('#resetProgBtn');
  let armed = false, armT = 0;
  const disarm = () => { armed = false; clearTimeout(armT); if (rb) { rb.classList.remove('armed'); rb.textContent = 'Vynulovať postup kampane'; } };
  rb?.addEventListener('click', () => {
    if (!armed) {
      armed = true; rb.classList.add('armed'); rb.textContent = 'Naozaj vynulovať? (klikni znova)';
      clearTimeout(armT); armT = setTimeout(disarm, 4000);
      return;
    }
    disarm();
    try { localStorage.removeItem(PROG_KEY); } catch { /* ignore */ }
    renderProgress();
    showHudToast(`Postup kampane vynulovaný (0/${CHAPTERS.length})`, 2000);
  });
}
function saveProgress(patch) {
  const p = { ...readProgress(), ...patch };
  try { localStorage.setItem(PROG_KEY, JSON.stringify(p)); } catch { /* ignore */ }
  renderProgress(p);
  return p;
}
renderProgress();

/* ───────────── Settings ───────────── */
const saveSettings = () => { try { localStorage.setItem('vzbura.settings', JSON.stringify(settings)); } catch { /* ignore */ } };
$('#sens').value = settings.sens; $('#sensOut').textContent = (+settings.sens).toFixed(2);
$('#sens').addEventListener('input', (e) => { settings.sens = +e.target.value; $('#sensOut').textContent = settings.sens.toFixed(2); saveSettings(); });
$('#vol').value = settings.volume; audio.volume = settings.volume;
const volOut = $('#volOut');
if (volOut) volOut.textContent = Math.round(settings.volume * 100) + '%';
$('#vol').addEventListener('input', (e) => {
  settings.volume = +e.target.value; audio.volume = settings.volume;
  if (volOut) volOut.textContent = Math.round(settings.volume * 100) + '%';
  syncAudioMute(); saveSettings();
});
for (const b of document.querySelectorAll('[data-q]')) {
  b.setAttribute('aria-pressed', String(b.dataset.q === settings.quality));
  b.addEventListener('click', () => {
    settings.quality = b.dataset.q; quality.noAO = false; saveSettings();
    slowFor = 0; fastFor = 0; fpsHistory.length = 0;
    if (state.ready) {
      setQuality(settings.quality);
      applyRenderScale(1.0);
      setLodScale(IS_MOBILE ? 0.65 : settings.quality === 'low' ? 0.8 : 1);
      for (const o of [player, partner, inmate]) if (o) o.detail = undefined;
    } else {
      renderScale = 1.0;
    }
    for (const o of document.querySelectorAll('[data-q]')) o.setAttribute('aria-pressed', String(o === b));
  });
}
for (const b of document.querySelectorAll('[data-diff]')) {
  b.setAttribute('aria-pressed', String(b.dataset.diff === settings.difficulty));
  b.addEventListener('click', () => {
    settings.difficulty = b.dataset.diff === 'hard' ? 'hard' : 'normal';
    state.difficulty = settings.difficulty;
    saveSettings();
    for (const o of document.querySelectorAll('[data-diff]')) o.setAttribute('aria-pressed', String(o === b));
  });
}
function setBigSubs(on, save = true) {
  settings.bigSubs = !!on;
  document.body.classList.toggle('bigsubs', settings.bigSubs);
  for (const o of document.querySelectorAll('[data-subs]')) o.setAttribute('aria-pressed', String((o.dataset.subs === '1') === settings.bigSubs));
  if (save) saveSettings();
}
setBigSubs(settings.bigSubs, false);
for (const b of document.querySelectorAll('[data-subs]')) b.addEventListener('click', () => setBigSubs(b.dataset.subs === '1'));
const hudToastEl = $('#hudToast');
let hudToastT = 0;
function showHudToast(text, ms = 1500) {
  if (!hudToastEl) return;
  hudToastEl.textContent = text;
  hudToastEl.classList.add('on');
  clearTimeout(hudToastT);
  hudToastT = setTimeout(() => hudToastEl.classList.remove('on'), ms);
}
function setNoHud(on, toast = false) {
  state.nohud = !!on;
  document.body.classList.toggle('nohud', state.nohud);
  for (const o of document.querySelectorAll('[data-cine]')) o.setAttribute('aria-pressed', String((o.dataset.cine === '1') === state.nohud));
  if (toast) showHudToast(state.nohud ? 'HUD skrytý · H pre obnovenie' : 'HUD obnovený', 1500);
}
setNoHud(false, false);
for (const b of document.querySelectorAll('[data-cine]')) b.addEventListener('click', () => setNoHud(b.dataset.cine === '1', false));
const perfUI = { root: $('#perf'), fps: $('#perfFps'), min: $('#perfMin'), ms: $('#perfMs'), split: $('#perfSplit'), gpuMs: $('#perfGpuMs'), gpu: $('#perfGpu'), scale: $('#perfScale'), calls: $('#perfCalls'), tris: $('#perfTris'), mem: $('#perfMem'), mode: $('#perfMode'), crowd: $('#perfCrowd'), qual: $('#perfQual') };
const glCtx = renderer.getContext?.() || null;
const gpuTimerExt = glCtx?.getExtension?.('EXT_disjoint_timer_query_webgl2') || null;
const gpuRendererStr = (() => {
  if (!glCtx) return 'n/a';
  try {
    const dbg = glCtx.getExtension('WEBGL_debug_renderer_info');
    return (dbg ? glCtx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : glCtx.getParameter(glCtx.RENDERER)) || 'n/a';
  } catch { return 'n/a'; }
})();
if (perfUI.gpu) { perfUI.gpu.textContent = gpuRendererStr; perfUI.gpu.title = gpuRendererStr; }
if (perfUI.gpuMs && !gpuTimerExt) perfUI.gpuMs.textContent = 'n/a';
const gpuQueries = [];
let perfGpuAcc = 0, perfGpuN = 0, lastGpuMs = null;
function pollGpuQueries() {
  if (!gpuTimerExt || !glCtx || !gpuQueries.length) return;
  const disjoint = glCtx.getParameter(gpuTimerExt.GPU_DISJOINT_EXT);
  if (disjoint) {
    while (gpuQueries.length) glCtx.deleteQuery(gpuQueries.shift());
    return;
  }
  while (gpuQueries.length) {
    const q = gpuQueries[0];
    if (!glCtx.getQueryParameter(q, glCtx.QUERY_RESULT_AVAILABLE)) break;
    const ns = glCtx.getQueryParameter(q, glCtx.QUERY_RESULT);
    glCtx.deleteQuery(gpuQueries.shift());
    if (typeof ns === 'number' && ns >= 0) { perfGpuAcc += ns / 1e6; perfGpuN++; }
  }
}
function setPerf(on, save = true) {
  settings.perf = !!on;
  if (perfUI.root) perfUI.root.hidden = !settings.perf;
  for (const o of document.querySelectorAll('[data-perf]')) o.setAttribute('aria-pressed', String((o.dataset.perf === '1') === settings.perf));
  if (save) saveSettings();
}
setPerf(settings.perf, false);
for (const b of document.querySelectorAll('[data-perf]')) b.addEventListener('click', () => setPerf(b.dataset.perf === '1'));

/* ───────────── HUD ───────────── */
const hud = {
  ammo: $('#ammo'), pips: $('#pips'), box: $('#ammoBox'), weapon: $('.weapon'), bar: $('#reloadBar'), label: $('#ammoLabel'),
  hits: $('#hits'), acc: $('#acc'), reticle: $('#reticle'), radio: $('#radio'), marker: $('#marker'), mdist: $('#mdist'),
  compass: $('#compassTrack'), cmark: $('#compassMate'), cobj: $('#compassObj'), cdeg: $('#compassDeg'), sq1: $('#sq1Status'), sq2: $('#sq2Status'), sq2ammo: $('#sq2Ammo'), sq1ammo: $('#sq1Ammo'),
};
for (let i = 0; i < CFG.mag; i++) hud.pips.appendChild(document.createElement('i'));
{ // compass strip: three turns of ticks so the window can scroll smoothly
  const labels = { 0: 'S', 45: 'SV', 90: 'V', 135: 'JV', 180: 'J', 225: 'JZ', 270: 'Z', 315: 'SZ' };
  for (let r = -360; r < 720; r += 15) {
    const d = ((r % 360) + 360) % 360;
    const el = document.createElement('span');
    el.style.left = (r + 360) * 3 + 'px';
    el.className = labels[d] ? 'major' : 'minor';
    el.textContent = labels[d] || '';
    hud.compass.appendChild(el);
  }
}
function updateHud() {
  hud.ammo.textContent = String(player.ammo).padStart(2, '0');
  const isLow = player.ammo <= 6, isCrit = player.ammo <= 2;
  hud.box.classList.toggle('low', isLow && !isCrit);
  hud.box.classList.toggle('crit', isCrit);
  hud.weapon?.classList.toggle('low', isLow);
  const pips = hud.pips.children;
  for (let i = 0; i < pips.length; i++) pips[i].classList.toggle('spent', i >= player.ammo);
  hud.hits.textContent = state.hits;
  hud.acc.textContent = state.shots ? Math.round((state.hits / state.shots) * 100) + '%' : '–';
  if (!level) $('#objHits').textContent = `${Math.min(state.hits, 10)}/10`;
}
const heading = (fx, fz) => (Math.atan2(fx, -fz) * 180 / Math.PI + 360) % 360;   // 0 = north (−Z), 90 = east (+X)
const promptEl = $('#interact');
const gasEdge = $('#gasEdge');
let gasFog = 0, gasTarget = 0, gasScanFrame = 0;
function updateGasHaze(dt) {
  if (!gasEdge || !player) return;
  if (typeof state.gasExposure === 'number' && state.gasExposure > 0) {
    gasTarget = clamp(state.gasExposure, 0, 1);
  } else if (level && (++gasScanFrame % 8 === 0)) {
    let best = 0;
    const cans = level.debug?.cans;
    if (cans?.length) {
      for (let i = 0; i < cans.length; i++) {
        const c = cans[i];
        if (!c || c.r <= 0.3) continue;
        const d = Math.hypot(player.pos.x - c.m.position.x, player.pos.z - c.m.position.z);
        const prox = clamp(1 - (d - c.r * 0.45) / (c.r + 1.8), 0, 1);
        if (prox > best) best = prox;
      }
    } else {
      const ch = scene.children;
      for (let i = 0; i < ch.length; i++) {
        const o = ch[i];
        if (!o.isSprite || o.renderOrder !== 5 || !o.userData?.noAO || !o.material?.opacity) continue;
        const d = Math.hypot(player.pos.x - o.position.x, player.pos.z - o.position.z);
        if (d < 4.8) {
          const prox = clamp(1 - d / 4.8, 0, 1) * clamp(o.material.opacity * 4.5, 0, 1);
          if (prox > best) best = prox;
        }
      }
    }
    gasTarget = best;
  } else if (!level) {
    gasTarget = 0;
  }
  const next = damp(gasFog, gasTarget, gasTarget > gasFog ? 4.2 : 1.7, dt);
  if (Math.abs(next - gasFog) > 0.002 || (next < 0.004 && gasFog > 0)) {
    gasFog = next < 0.004 ? 0 : next;
    gasEdge.style.opacity = (gasFog * 0.85).toFixed(3);
  }
}
const dmgEdge = $('#dmgEdge');
let dmgEdgeT = 0;
function flashHitEdge(from) {
  if (!dmgEdge) return;
  let dx = 50, dy = 12;
  if (from && player) {
    const vx = from.x - player.pos.x, vz = from.z - player.pos.z;
    const refYaw = state.mode === 'tps' ? state.camYaw + Math.PI : player.yaw;
    const rel = wrapAngle(Math.atan2(vx, vz) - refYaw);
    dx = clamp(50 - Math.sin(rel) * 52, 0, 100);
    dy = clamp(50 - Math.cos(rel) * 52, 0, 100);
  }
  dmgEdge.style.setProperty('--dx', dx.toFixed(0) + '%');
  dmgEdge.style.setProperty('--dy', dy.toFixed(0) + '%');
  dmgEdge.classList.add('on');
  clearTimeout(dmgEdgeT);
  dmgEdgeT = setTimeout(() => dmgEdge.classList.remove('on'), 110);
}
state.flashHit = flashHitEdge;
const tipEl = $('#tip'), seenTips = new Set();
let tipId = null, tipTimer = 0, tipFade = 0;
function showTip(id, text, ms = 5500) {
  if (!tipEl || seenTips.has(id)) return;
  seenTips.add(id); tipId = id;
  clearTimeout(tipTimer); clearTimeout(tipFade);
  tipEl.textContent = text; tipEl.classList.remove('fade'); tipEl.hidden = false;
  tipTimer = setTimeout(() => { tipEl.classList.add('fade'); tipFade = setTimeout(() => { if (tipId === id) { tipEl.hidden = true; tipId = null; } }, 380); }, ms);
}
function dismissTip(id) {
  if (!tipEl || tipId !== id) return;
  clearTimeout(tipTimer); clearTimeout(tipFade);
  tipEl.classList.add('fade');
  tipFade = setTimeout(() => { if (tipId === id) { tipEl.hidden = true; tipId = null; } }, 320);
}
function updatePrompt() {
  const pr = state.mode === 'tps' ? promptFor(player.pos, player.yaw) : null;
  const own = care.prompt() ?? (state.mode === 'tps' ? level?.prompt() : null);
  if (own) {
    promptEl.hidden = false; if (promptEl.textContent !== own) promptEl.textContent = own;
    if (GATE) showTip('interact', 'Pri bráne: [X] kop do barikády · [T] slzotvorný plyn proti obrancom.', 6000);
    return;
  }
  promptEl.hidden = !pr;
  if (pr) {
    if (promptEl.textContent !== pr.text) promptEl.textContent = pr.text;
    showTip('interact', 'Pri dverách: [E] otvor/zavri · [X] vykopni dvere alebo mrežu.', 5500);
  }
}
let lastCompassH = -999, lastMateRel = -999, lastObjRel = -999, lastWeaponLbl = '', lastReloadW = '', lastSq1 = '', lastSq2 = '', lastMdist = -1;
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
function updateHudFrame() {
  const relOn = player.reload > 0;
  state.reloading = relOn;
  hud.weapon?.classList.toggle('reloading', relOn);
  const rw = relOn ? ((1 - player.reload / CFG.reloadTime) * 100).toFixed(1) + '%' : '0%';
  if (rw !== lastReloadW) { lastReloadW = rw; hud.bar.style.width = rw; }
  const wlbl = level?.unarmed ? 'bez zbrane' : relOn ? 'PREBÍJANIE' : player.sprinting ? 'vz. 58 · beh' : state.crouch ? 'vz. 58 · podrep' : state.fireMode === 'semi' ? 'vz. 58 · jednotlivé' : 'vz. 58 · dávky';
  if (wlbl !== lastWeaponLbl) { lastWeaponLbl = wlbl; hud.label.textContent = wlbl; }
  const sq1Txt = relOn ? 'Prebíja' : mouse.lmb && !level?.unarmed ? 'Strieľa' : player.sprinting ? 'Beží' : state.crouch ? 'V podrepe' : 'Vedie';
  if (sq1Txt !== lastSq1) { lastSq1 = sq1Txt; hud.sq1.textContent = sq1Txt; }
  if (!level && ai.status !== lastSq2) { lastSq2 = ai.status; hud.sq2.textContent = ai.status; }
  hud.sq1ammo.style.width = (player.ammo / CFG.mag * 100) + '%';
  if (!level) { hud.sq2ammo.style.width = (partner.ammo / CFG.mag * 100) + '%'; $('#sq2').dataset.mode = ai.mode; }
  // kompas (aktualizácia DOM len pri zmene azimutu > 0.3°)
  const f = camera.getWorldDirection(_v);
  const h = state.mode === 'top' ? 0 : heading(f.x, f.z);
  if (angDiff(h, lastCompassH) > 0.3) {
    lastCompassH = h;
    hud.compass.style.transform = `translateX(${-(h + 360) * 3}px)`;
    if (hud.cdeg) hud.cdeg.textContent = String(Math.round(h) % 360).padStart(3, '0') + '°';
  }
  const mb = heading(partner.pos.x - player.pos.x, partner.pos.z - player.pos.z);
  const rel = ((mb - h + 540) % 360) - 180;
  if (Math.abs(rel - lastMateRel) > 0.3) {
    lastMateRel = rel;
    hud.cmark.style.transform = `translateX(${clamp(rel, -60, 60) * 3}px)`;
    hud.cmark.style.opacity = Math.abs(rel) > 60 ? 0.4 : 1;
  }
  if (hud.cobj) {
    const op = level?.objectivePos?.();
    const ox = op ? op.x : GATE ? 0 : (crate ? crate.position.x : 0);
    const oz = op ? op.z : GATE ? (level?.phase === 'yard' ? 6 : 26.2) : (crate ? crate.position.z : -6);
    const ob = heading(ox - player.pos.x, oz - player.pos.z);
    const orel = ((ob - h + 540) % 360) - 180;
    if (Math.abs(orel - lastObjRel) > 0.3) {
      lastObjRel = orel;
      hud.cobj.style.transform = `translateX(${clamp(orel, -60, 60) * 3}px)`;
      hud.cobj.style.opacity = Math.abs(orel) > 60 ? 0.45 : 1;
    }
  }
  // partner marker over the head (clamped to the screen edge when off-screen)
  partner.headPosition(_v2); _v2.y += 0.42;
  const behind = _v3.subVectors(_v2, camera.position).dot(f) < 0;
  _v2.project(camera);
  let sx = (_v2.x * 0.5 + 0.5) * innerWidth, sy = (-_v2.y * 0.5 + 0.5) * innerHeight;
  if (behind) { sx = innerWidth - sx; sy = innerHeight - 24; }
  const m = 36, off = behind || sx < m || sx > innerWidth - m || sy < m || sy > innerHeight - m;
  sx = clamp(sx, m, innerWidth - m); sy = clamp(sy, m, innerHeight - m);
  hud.marker.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
  hud.marker.classList.toggle('edge', off);
  const md = Math.round(player.pos.distanceTo(partner.pos));
  if (md !== lastMdist) { lastMdist = md; hud.mdist.textContent = md + ' m'; }
  hud.marker.hidden = state.blend > 0.02 && state.blend < 0.98;
}
let radioTimer = 0;
function radio(who, text, { click = true, dur = 0 } = {}) {
  if (click) sfx.radio();
  const li = document.createElement('li');
  li.innerHTML = `<b></b><span></span>`;
  li.firstChild.textContent = who; li.lastChild.textContent = text;
  hud.radio.appendChild(li);
  while (hud.radio.children.length > 4) hud.radio.firstChild.remove();
  const keep = Math.max(5200, dur * 1000 + 1600);     // a long spoken line stays up until it has been said
  setTimeout(() => li.classList.add('old'), keep);
  setTimeout(() => li.remove(), keep + 1000);
  clearTimeout(radioTimer);
}
function pingAt(p) {
  const el = $('#ping'); el.hidden = false; el.dataset.x = p.x; el.dataset.z = p.z; el.dataset.t = 2.4;
}
function updatePing(dt) {
  const el = $('#ping'); if (el.hidden) return;
  el.dataset.t = +el.dataset.t - dt;
  if (+el.dataset.t <= 0 || ai.mode !== 'goto') { el.hidden = true; return; }
  _v.set(+el.dataset.x, 0.2, +el.dataset.z).project(camera);
  el.style.transform = `translate(${((_v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-_v.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px)`;
}

const OBJ = ['hits', 'overhead', 'hold', 'goto', 'reload'];
function syncObjHighlight() {
  if (level) return;
  const h2 = $('.obj h2');
  if (h2) h2.textContent = `Výcvik · ${state.done.size}/${OBJ.length}`;
  let marked = false;
  for (const k of OBJ) {
    const li = document.querySelector(`[data-obj="${k}"]`);
    if (!li) continue;
    const isNext = !marked && !state.done.has(k);
    li.classList.toggle('active', isNext);
    if (isNext) marked = true;
  }
}
function complete(k) {
  if (level || state.done.has(k) || !state.running) return;
  state.done.add(k);
  const li = document.querySelector(`[data-obj="${k}"]`); if (li) li.classList.add('done');
  syncObjHighlight();
  sfx.done();
  if (!state.finished && OBJ.every((o) => state.done.has(o)) && allSafe()) {
    state.finished = true;
    const prog = saveProgress({ yard: true });
    const doneN = CHAPTERS.reduce((acc, c) => acc + (prog[c.key] ? 1 : 0), 0);
    const secs = Math.max(0, Math.floor(time));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0'), ss = String(secs % 60).padStart(2, '0');
    const acc = state.shots ? Math.round((state.hits / state.shots) * 100) + ' %' : '–';
    const bs = $('#bannerStats');
    if (bs) bs.textContent = `Čas ${mm}:${ss} · Presnosť ${acc} · Kampaň ${doneN}/${CHAPTERS.length}`;
    const nl = $('#nextLevel'); if (nl) nl.hidden = false;
    setTimeout(() => { $('#banner').hidden = false; radio('VELÍN', 'Výcvik splnený. SOKOL, pozrite sa do kanála K-7, či sa ním dá prejsť pod múrom.'); releaseLock(); }, 600);
  }
}

/* ───────────── Player ───────────── */
// a hop forward over a puddle: only where the ground runs on level for its length and nothing stands in the way
function hopTarget(p, dx, dz) {
  const len = ONESHOT.Hop.fwd;
  for (const d of [0.3, 0.6, 0.9, 1.2, 1.5, len]) {
    const x = p.x + dx * d, z = p.z + dz * d;
    if (Math.abs(groundHeightAt(x, z, p.y) - p.y) > 0.25 || !spaceFree(x, z, p.y + 0.3, p.y + 1.8)) return null;
  }
  const land = new THREE.Vector3(p.x + dx * len, groundHeightAt(p.x + dx * len, p.z + dz * len, p.y), p.z + dz * len);
  return { hop: true, edge: 0, h: land.y - p.y, land, dir: new THREE.Vector3(dx, 0, dz) };
}

const wish = new THREE.Vector3();
function updatePlayer(dt) {
  const fwd = keys.has('KeyW') || keys.has('ArrowUp'), back = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft'), right = keys.has('KeyD') || keys.has('ArrowRight');
  const stick = window.__touch?.vec, ix = stick ? stick.x : (right ? 1 : 0) - (left ? 1 : 0), iz = stick ? stick.y : (fwd ? 1 : 0) - (back ? 1 : 0);
  if (state.mode === 'tps') {
    const y = state.camYaw;
    wish.set(-Math.sin(y) * iz + Math.cos(y) * ix, 0, -Math.cos(y) * iz - Math.sin(y) * ix);
  } else wish.set(ix, 0, -iz);
  if (player.kicking()) {                            // planted on the standing leg while the other one kicks: no skating in on momentum
    wish.set(0, 0, 0); const k = Math.exp(-14 * dt); player.vel.x *= k; player.vel.z *= k;
    const to = player.kickTo;                      // (the step in to the door happens before the knee comes up)
    if (to && player.kickT < 0.28) { player.pos.x = damp(player.pos.x, to.x, 14, dt); player.pos.z = damp(player.pos.z, to.z, 14, dt); }
  }
  if (wish.lengthSq() > 1) wish.normalize();
  const p = player;
  const armed = !level?.unarmed, firing = armed && (state.fireMode === 'semi' ? fireQueued : (mouse.lmb || fireQueued)) && p.reload <= 0 && p.ammo > 0;
  const aiming = armed && mouse.rmb && p.reload <= 0;
  const recentlyShot = time - p.lastShot < 0.5;
  p.sprinting = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && wish.lengthSq() > 0.01 && !aiming && !firing;
  if (p.sprinting && state.crouch) toggleCrouch(false);          // a run stands him up
  const speed = p.sprinting ? CFG.run : state.crouch ? CFG.crouch : CFG.walk;
  if (p.onGround) {
    // a man gets up to speed over half a second and stops in a few strides, instead of snapping to the target speed:
    // the legs can only keep in step with the ground if the body doesn't jump in velocity
    const dvx = wish.x * speed - p.vel.x, dvz = wish.z * speed - p.vel.z, dl = Math.hypot(dvx, dvz) || 1;
    const speeding = wish.lengthSq() > 0.01 && Math.hypot(p.vel.x, p.vel.z) < speed;
    const k = Math.min(1, (speeding ? CFG.accelGround : CFG.brakeGround) * dt / dl);
    p.vel.x += dvx * k; p.vel.z += dvz * k;
  } else {
    const a = 1 - Math.exp(-2.5 * dt);
    p.vel.x += (wish.x * speed - p.vel.x) * a;
    p.vel.z += (wish.z * speed - p.vel.z) * a;
  }
  // Space: in front of a ledge he climbs onto it (hand on the edge, step up); anywhere else a short, heavy hop
  if (p.move?.lock) { p.vel.set(0, 0, 0); return { firing: false, aiming: false }; }
  if (p.onGround && !p.move && keys.has('Space') && !state.spaceHeld && state.crouch) { toggleCrouch(false); state.spaceHeld = true; }   // Space from a crouch: up first
  if (p.onGround && !p.move && keys.has('Space') && !state.spaceHeld) {
    const hsp = Math.hypot(p.vel.x, p.vel.z);
    const dx = wish.lengthSq() > 0.01 ? wish.x : hsp > 0.3 ? p.vel.x / hsp : Math.sin(p.yaw);
    const dz = wish.lengthSq() > 0.01 ? wish.z : hsp > 0.3 ? p.vel.z / hsp : Math.cos(p.yaw);
    const n = Math.hypot(dx, dz) || 1;
    const ledge = findLedge(p.pos, dx / n, dz / n);
    // running at a ledge he means to climb, Space comes a stride or two early: a real ledge (higher than a kerb) a little
    // further ahead is not leapt at (he'd crash into it and play the leap against its face) — he runs on and climbs
    // as soon as its edge is within reach (state.climbAhead, below)
    let ahead = null;
    if (!ledge && hsp > 0.8 && wish.lengthSq() > 0.01) {
      for (const k of [0.6, 1.0, 1.4]) {
        const L2 = findLedge(_ahead.set(p.pos.x + dx / n * k, p.pos.y, p.pos.z + dz / n * k), dx / n, dz / n);
        if (L2 && L2.h > 0.35) { ahead = L2; break; }
      }
    }
    if (ahead) { state.climbAhead = { t: 0.6, dx: dx / n, dz: dz / n }; state.spaceHeld = true; }
    // at a run he leaps and keeps going (NVIDIA ARDY running jump), instead of stopping dead for a hop; a kerb is leapt
    // too, only a real ledge (a bench, a wall) makes him climb
    else if (hsp > 2.2 && wish.lengthSq() > 0.01 && (!ledge || ledge.h <= 0.35)) {
      if (!p.startLeap()) { p.leaping = true; p.jumpNow = true; }
      state.spaceHeld = true;
    } else if (hsp > 0.8 && wish.lengthSq() > 0.01 && !ledge && p.startLeap(true)) {
      state.spaceHeld = true;          // walking: he steps into the jump and walks on (WLeapA-D), standing: the hop
    } else {
      const L = ledge || hopTarget(p.pos, dx / n, dz / n);
      if (L) p.startClimb(L, L.hop ? 'Hop' : undefined);
    }
    if (p.move?.lock) { p.vel.set(0, 0, 0); state.spaceHeld = true; return { firing: false, aiming: false }; }
  }
  if (state.climbAhead) {             // running on to a ledge Space was pressed for (above)
    const c = state.climbAhead;
    c.t -= dt;
    const L = p.onGround && !p.move ? findLedge(p.pos, c.dx, c.dz) : null;
    if (L || c.t <= 0 || p.move || !p.onGround) state.climbAhead = null;
    if (L && p.startClimb(L)) { p.vel.set(0, 0, 0); return { firing: false, aiming: false }; }
  }
  state.spaceHeld = keys.has('Space');
  if (p.jumpNow) { p.jumpNow = false; p.vel.y = p.move?.M?.jumpV ?? CFG.jumpV; p.onGround = false; }
  p.vel.y -= CFG.gravity * dt;
  p.pos.addScaledVector(p.vel, dt); const goX = p.pos.x, goZ = p.pos.z;
  collide(p.pos);
  const dx = p.pos.x - partner.pos.x, dz = p.pos.z - partner.pos.z, d = Math.hypot(dx, dz);
  if (d < 0.7 && d > 1e-4 && Math.abs(p.pos.y - partner.pos.y) < 1.6) { p.pos.x = partner.pos.x + dx / d * 0.7; p.pos.z = partner.pos.z + dz / d * 0.7; }
  if (!level) inmate.pushOut(p.pos);
  for (const m of crowd) m.pushOut(p.pos);
  collide(p.pos);                       // whoever pushed him, not through a wall
  if (p.onGround) bump(p.vel, goX, goZ, p.pos, dt);
  const gh = groundHeightAt(p.pos.x, p.pos.z, p.pos.y);
  if (p.pos.y <= gh) {
    if (!p.onGround && p.vel.y < -3) sfx.thud(p.pos);
    p.pos.y = gh; p.vel.y = 0; p.onGround = true;
  } else if (p.onGround && p.vel.y <= 0.01 && p.pos.y - gh < 0.45) { p.pos.y = gh; p.vel.y = 0; }   // stick to slopes and down steps
  else if (p.pos.y > gh + 0.05) p.onGround = false;
  p.airT = p.onGround ? 0 : p.airT + dt;
  if (p.airT > 0.22 && !p.move && p.vel.y < -1 && !p.leaping) { if (Math.hypot(p.vel.x, p.vel.z) > 3) p.leaping = true; else p.startJump(true); }     // stepped off an edge: the same airborne pose
  const hs = Math.hypot(p.vel.x, p.vel.z);
  let ty = p.yaw;
  const combat = aiming || firing || recentlyShot || state.mode === 'top';
  const chest = state.chest && state.mode === 'tps';      // the camera is on his vest: the torso turns with the view
  if (combat) ty = Math.atan2(p.aimDir.x, p.aimDir.z);
  else if (chest) ty = state.camYaw + Math.PI;
  else if (hs > 0.3) ty = Math.atan2(p.vel.x, p.vel.z);
  if (p.kicking() && p.kickYaw !== undefined) ty = p.kickYaw - (p.kickDir ?? 0);          // squared up to what he kicks
  if (combat || chest) { p.yaw += wrapAngle(ty - p.yaw) * (1 - Math.exp(-22 * dt)); p.yawV = 0; } else turnBody(p, ty, 11, dt, 9, 90);
  p.aim = damp(p.aim, combat && p.reload <= 0 && !p.sprinting ? 1 : 0, 14, dt);
  return { firing, aiming };
}

/* ───────────── Aim ───────────── */
const aimRay = new THREE.Raycaster(), ndc = new THREE.Vector2(); aimRay.layers.enable(HIT_LAYER); aimRay.layers.enable(SOLID_LAYER);
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP_SHOT_H);
const tpsPos = new THREE.Vector3(), tpsQ = new THREE.Quaternion(), topPos = new THREE.Vector3();
const topDownQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
function updateAim(dt = 1 / 60) {
  const p = player;
  const chest = _v.copy(p.pos); chest.y += 1.35 - p.hipsDrop;
  if (state.mode === 'tps') {
    _e.set(state.camPitch, state.camYaw, 0); _q.setFromEuler(_e);
    const f = _v2.set(0, 0, -1).applyQuaternion(_q);
    aimRay.set(tpsPos, f); aimRay.far = CFG.range;
    const camToPlayer = _v3.subVectors(p.pos, tpsPos).dot(f);
    const h = firstHit(aimRay, bulletTargets, camToPlayer + 0.5);
    state.onCrate = !!h && h.object === crate;
    const man = aimMan(tpsPos, f, h ? h.distance : CFG.range, camToPlayer + 0.5);      // a man in the way is what he aims at, not the wall behind him
    p.aimPoint.copy(man < Infinity ? _v3.copy(tpsPos).addScaledVector(f, man) : h ? h.point : _v3.copy(tpsPos).addScaledVector(f, CFG.range));
  } else {
    ndc.set((mouse.x / innerWidth) * 2 - 1, -(mouse.y / innerHeight) * 2 + 1);
    aimRay.setFromCamera(ndc, camera);
    aimPlane.constant = -(p.pos.y + TOP_SHOT_H);
    if (!aimRay.ray.intersectPlane(aimPlane, p.aimPoint)) p.aimPoint.copy(chest).add(p.aimDir);
  }
  p.aimDir.subVectors(p.aimPoint, chest);
  if (state.mode === 'top') p.aimDir.y = 0;
  if (p.aimDir.lengthSq() < 0.04) p.aimDir.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
  p.aimDir.normalize();
  const inTransition = state.blend > 0.02 && state.blend < 0.98;
  hud.reticle.style.visibility = inTransition ? 'hidden' : 'visible';
  const rx = state.mode === 'tps' ? innerWidth / 2 : mouse.x, ry = state.mode === 'tps' ? innerHeight / 2 : mouse.y;
  hud.reticle.style.transform = `translate(${rx}px, ${ry}px)`;
  // plynulý dynamický bloom zameriavača podľa pohybu, behu, mierenia a spätného rázu
  state.retBloom = damp(state.retBloom ?? 0, 0, 12, dt);
  const hs = Math.hypot(p.vel.x, p.vel.z);
  const aiming = mouse.rmb && p.reload <= 0;
  const targetGap = clamp(
    (aiming ? 3.2 : 5.0) + spread() * 230 + hs * (p.sprinting ? 1.8 : 0.7) + state.retBloom,
    3.2, 28
  );
  state.retGap = damp(state.retGap ?? targetGap, targetGap, targetGap > (state.retGap ?? targetGap) ? 22 : 12, dt);
  hud.reticle.style.setProperty('--gap', state.retGap.toFixed(1) + 'px');
  hud.reticle.classList.toggle('aiming', aiming);
  hud.reticle.classList.toggle('sprint', !!p.sprinting);
}
function spread() {
  const p = player;
  const moving = Math.hypot(p.vel.x, p.vel.z) / CFG.run;
  const base = state.mode === 'tps' ? lerp(0.022, 0.004, state.aimZoom) : (mouse.rmb ? 0.012 : 0.024);
  return (base + moving * 0.02 + p.recoil * 0.01 + (p.onGround ? 0 : 0.03)) * (state.fireMode === 'semi' ? 0.68 : 1);
}

/* ───────────── Shooting ───────────── */
function reloadSounds(o) {
  const own = o === player;
  if (sfx.reload) { sfx.reload(own ? null : o.pos); return; }
  sfx.clack(0.8, own ? null : o.pos);
  setTimeout(() => sfx.clack(0.6, own ? null : o.pos), 450);
  setTimeout(() => sfx.clack(1.1, own ? null : o.pos), 1150);
}
vehicleEvents.bang = (p, r) => { blast(p, r * 1.4); for (const m of crowd) { const d = m.pos.distanceTo(p); if (d < r) m.shotNear(3 * d / r, p); } state.shake = Math.min(1, state.shake + 0.5 * clamp(1 - player.pos.distanceTo(p) / 25, 0, 1)); };
let hitTimer = 0, ammoKickT = 0;
function handleShot(shooter, shot) {
  const own = shooter === player;
  sfx.shot(shot.muzzle, own); sfx.mech(shot.muzzle);
  state.shake = Math.min(1, state.shake + (own ? 0.35 : 0.08));
  if (own) {
    state.shots++;
    const semi = state.fireMode === 'semi';
    state.retBloom = Math.min(14, (state.retBloom ?? 0) + (semi ? 2.4 : 4.2));
    hud.ammo.classList.add('kick'); clearTimeout(ammoKickT); ammoKickT = setTimeout(() => hud.ammo.classList.remove('kick'), 55);
    if (state.mode === 'tps') { state.recoilKick = (0.008 + Math.random() * 0.004) * (semi ? 0.72 : 1); state.camYaw += (Math.random() - 0.5) * (semi ? 0.004 : 0.006); }
    post.grade.uniforms.pulse.value = 0.25;
  }
  const far = shot.hit ? shot.hit.distance : shot.stop, man = own ? hitMan(shot.muzzle, shot.dir, far) : null;      // (the others hold their fire when a prisoner is in line: partner.js)
  if (man) wound(man.man, man, shot.dir, shot.hit);
  crowdShot(shot.muzzle, shot.dir, man ? man.dist : far);
  for (const h of shot.through ?? []) passRound(shot.dir, h.distance, h, (q) => sfx.impact(q.point, 'glass'));
  for (const w of shot.panes) passRound(shot.dir, w.distance, null, () => smash(w.pane, shot.dir), true);
  fireRound(shot.muzzle, shot.dir, far, shot.hit, (h) => {
    sfx.impact(h.point, h.surface === 'armour' ? 'metal' : h.surface);
    shotHit({ obj: h.obj, point: h.point, dir: shot.dir });
    if (h.obj === crate) {
      sfx.ping(h.point);
      if (own) {
        state.hits++;
        hud.reticle.classList.add('hit'); clearTimeout(hitTimer); hitTimer = setTimeout(() => hud.reticle.classList.remove('hit'), 120);
        if (state.hits === 1) { dismissTip('start'); showTip('firstHit', 'Zásah! Vyskúšaj pohľad zhora [V] alebo príkaz parťákovi [F] / [G].', 5500); }
        if (state.hits >= 10) complete('hits');
      } else state.teamHits++;
      updateHud();
    }
  });
  updateHud();
}
function updateWeapon(dt) {
  const p = player;
  if (p.tickWeapon(dt)) updateHud();
  const wantFire = state.fireMode === 'semi' ? fireQueued : (mouse.lmb || fireQueued);
  if (level?.unarmed || care.over) fireQueued = false;
  else if (wantFire && p.cooldown <= 0 && p.reload <= 0) {
    if (p.ammo > 0) {
      if (p.aim > 0.6) {
        handleShot(p, p.fire(time, spread(), state.mode === 'top'));
        p.cooldown = state.fireMode === 'semi' ? 0.16 : 1 / CFG.fireRate;
        fireQueued = false;
        if (p.ammo <= 5 && p.ammo > 0) showTip('lowAmmo', 'Dochádza munícia — prebi zbraň klávesom [R].', 4500);
      }
    } else {
      (sfx.dryFire ?? sfx.dry)?.();
      showHudToast('Prázdny zásobník · R prebiť', 1400);
      p.cooldown = 0.35; fireQueued = false;
      if (p.startReload()) reloadSounds(p);
    }
  }
  if (p.reload > 0) fireQueued = false;
  if (partner.tickWeapon(dt)) updateHud();
  post.grade.uniforms.pulse.value = Math.max(0, post.grade.uniforms.pulse.value - dt * 3);
}

/* ───────────── Cameras ───────────── */
const camRay = new THREE.Raycaster();
function updateCamera(dt) {
  if (state.mode === 'tps') {
    const s = CFG.sens * settings.sens * lerp(1, CFG.aimSens, mouse.rmb ? 1 : 0);
    state.camYaw -= mouse.dx * s;
    state.camPitch = clamp(state.camPitch - mouse.dy * s, -1.15, 0.85);
  }
  mouse.dx = mouse.dy = 0;
  state.camPitch += state.recoilKick || 0; state.recoilKick = 0;
  const aimZoom = damp(state.aimZoom, mouse.rmb && player.reload <= 0 && state.mode === 'tps' ? 1 : 0, 12, dt);
  state.aimZoom = aimZoom;
  state.shoulderK = damp(state.shoulderK, state.shoulder, 8, dt);
  const kc = 0;      // the camera no longer swings round to the side during a kick
  player.firstPerson = state.chest && state.mode === 'tps';
  // fyzický pocit z pohybu: jemný strafe-tilt (±1,2°) a zosúladený head-bob (tlmí sa na 0 pri mierení PTM)
  const hs = Math.hypot(player.vel.x, player.vel.z);
  const moveFree = (1 - aimZoom) * (1 - kc) * (player.onGround ? 1 : 0.25);
  const rightX = Math.cos(state.camYaw), rightZ = -Math.sin(state.camYaw);
  const latNorm = clamp((player.vel.x * rightX + player.vel.z * rightZ) / CFG.run, -1, 1);
  const bobK = clamp(hs / CFG.run, 0, 1) * moveFree * lerp(1, 1.45, state.chestBlend || 0);
  const strideWave = Math.sin(player.stepPhase * Math.PI * 2);
  const strideCos = Math.cos(player.stepPhase * Math.PI * 2);
  const targetRoll = (-latNorm * 0.021 + strideCos * 0.0045 * bobK) * moveFree;
  state.camRoll = damp(state.camRoll ?? 0, targetRoll, 11, dt);
  _e.set(lerp(state.camPitch, -0.12, kc) + strideWave * 0.0035 * bobK, state.camYaw + 0.85 * kc, state.camRoll); tpsQ.setFromEuler(_e);
  const f = _v.set(0, 0, -1).applyQuaternion(tpsQ);
  const r = _v2.set(1, 0, 0).applyQuaternion(tpsQ);
  // crouched, the camera goes down with his head (the same view, from lower)
  const pivot = _v3.copy(player.pos); pivot.y += CFG.tpsHeight - (player.onGround ? 0 : 0.15) - 0.45 * kc - 0.8 * player.hipsDrop;
  state.pivotY = damp(state.pivotY ?? pivot.y, pivot.y, 18, dt); pivot.y = state.pivotY;
  // plynulé hojdanie pri behu/chôdzi (nulové pri mierení)
  pivot.y += strideWave * 0.016 * bobK;
  pivot.addScaledVector(r, strideCos * 0.009 * bobK);
  const shoulder = lerp(CFG.tpsShoulder, CFG.tpsAimShoulder, aimZoom) * state.shoulderK * (1 - kc);
  const dist = lerp(CFG.tpsDist, CFG.tpsAimDist, aimZoom) - 0.9 * kc;
  // pull the shoulder offset in too if a wall is beside the head
  camRay.set(pivot, _v4.copy(r).multiplyScalar(Math.sign(shoulder) || 1)); camRay.far = Math.abs(shoulder) + 0.25;
  const side = firstHit(camRay, camBlockers);
  const sh = side ? Math.sign(shoulder) * Math.max(0.05, side.distance - 0.25) : shoulder;
  const origin = _v4.copy(pivot).addScaledVector(r, sh);
  camRay.set(origin, _v5.copy(f).negate()); camRay.far = dist + 0.2;
  const hit = firstHit(camRay, camBlockers);
  const d = hit ? Math.max(0.3, hit.distance - 0.25) : dist;
  tpsPos.copy(origin).addScaledVector(f, -d);
  tpsPos.y = Math.max(tpsPos.y, 0.25);
  // chest camera: on the vest under the collar, a hand in front of the breastbone; it rides the body's own motion
  // (steps, breathing, recoil), the view itself still goes where the mouse points
  state.chestBlend = damp(state.chestBlend, state.chest && state.mode === 'tps' ? 1 : 0, 7, dt);
  const cb = smooth(clamp(state.chestBlend, 0, 1));
  if (cb > 0.001) {
    const neck = player.rig.neck.getWorldPosition(_v4);
    const fh = _v5.set(-Math.sin(state.camYaw), 0, -Math.cos(state.camYaw));
    neck.y -= 0.07; neck.addScaledVector(fh, 0.2);      // (10 cm lower it sat 5 cm from his right thumb and the rifle: the near plane cut both open)
    const kq = player.kickPhase()?.up ?? 0;          // a high kick: the knee would come up into the lens; the view rides up and out over it
    neck.y += 0.12 * kq; neck.addScaledVector(fh, 0.2 * kq);
    tpsPos.lerp(neck, cb);
  }
  // his head would fill the lens when looking down: shrink it away (the shadow keeps the rest of him)
  if (player.bust) player.bust.worn.s.visible = player.bust.root.visible = cb <= 0.5;      // (his own face, src/squad_faces.js, is behind the chest camera)
  if (cb > 0.5) player.rig.head.scale.setScalar(0.001); else if (player.headScale) player.rig.head.scale.copy(player.headScale); else player.rig.head.scale.setScalar(1);

  const reach = mouse.rmb ? 0.45 : 0.25, maxLead = mouse.rmb ? 8 : 4.5;
  const lead = _v5.set(player.aimPoint.x - player.pos.x, 0, player.aimPoint.z - player.pos.z).multiplyScalar(reach);
  if (lead.length() > maxLead) lead.setLength(maxLead);
  if (state.mode !== 'top') lead.set(0, 0, 0);
  state.lookAhead.x = damp(state.lookAhead.x, lead.x, 5, dt);
  state.lookAhead.z = damp(state.lookAhead.z, lead.z, 5, dt);
  state.topFocus.x = damp(state.topFocus.x, player.pos.x, 10, dt);
  state.topFocus.z = damp(state.topFocus.z, player.pos.z, 10, dt);
  state.topH = damp(state.topH ?? state.topHeight, state.topHeight, 8, dt);
  topPos.set(state.topFocus.x + state.lookAhead.x, state.topH + (VPAD ? player.pos.y : 0), state.topFocus.z + state.lookAhead.z);

  const target = state.mode === 'top' ? 1 : 0;
  const step = dt / 0.65;
  state.blend = target > state.blend ? Math.min(target, state.blend + step) : Math.max(target, state.blend - step);
  const e = smooth(state.blend);
  camera.position.lerpVectors(tpsPos, topPos, e);
  camera.position.y += Math.sin(Math.PI * e) * 2.5;
  camera.quaternion.slerpQuaternions(tpsQ, topDownQ, e);
  const fov = lerp(lerp(lerp(CFG.tpsFov, CFG.tpsAimFov, aimZoom), lerp(84, 62, aimZoom), cb), CFG.topFov, e);
  // body-camera look: barrel lens, lagging auto-exposure (stops down slowly when it tilts up to the bright sky)
  state.chestT += dt;
  post.grade.uniforms.chest.value = cb * (1 - e);
  state.exposure = damp(state.exposure, 1 - Math.max(0, state.camPitch) * 0.35 * cb, 1.3, dt);
  renderer.toneMappingExposure = 1.05 * state.exposure;
  if (cb > 0.5) { const t = Math.floor(state.chestT); $('#recTime').textContent = [t / 3600, (t / 60) % 60, t % 60].map((x) => String(Math.floor(x)).padStart(2, '0')).join(':'); }
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  if (state.punch > 0.001) {                // an impact felt through the body: the view jars forward and down, then settles
    const k = state.punch; camera.position.addScaledVector(f, 0.07 * k); camera.rotateX(-0.03 * k);
    state.punch = Math.max(0, state.punch - dt * 6);
  }
  if (state.shake > 0) {
    camera.position.x += (Math.random() - 0.5) * state.shake * 0.04;
    camera.position.y += (Math.random() - 0.5) * state.shake * 0.04;
    state.shake = Math.max(0, state.shake - dt * 8);
  }
  camera.updateMatrixWorld(true);
}
// Title screen: slow crane around the pair.
function titleCamera(dt) {
  state.orbit += dt * 0.06;
  if (level?.titleCamera) { const fov = level.titleCamera(state.orbit); if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); } return; }
  if (BOILER) {
    const px = player ? player.pos.x : -13, pz = player ? player.pos.z : -20;
    camera.position.set(px + Math.sin(state.orbit * 1.1) * 2.2 + 3.5, 2.4 + Math.sin(state.orbit * 0.8) * 0.25, pz - 4.5);
    camera.lookAt(-11, 1.4, -11);
    if (camera.fov !== 44) { camera.fov = 44; camera.updateProjectionMatrix(); }
    return;
  }
  if (level) {                                         // past the five toward the barricaded gate
    camera.position.set(3.4 + Math.sin(state.orbit * 1.3) * 1.2, 2.0 + Math.sin(state.orbit * 0.9) * 0.2, 53.5); camera.lookAt(-2.2, 1.5, 40);
    if (camera.fov !== 42) { camera.fov = 42; camera.updateProjectionMatrix(); }
    return;
  }
  const a = 2.2 + state.orbit, c = _v.set(0.8, 1.2, 7);
  camera.position.set(c.x + Math.sin(a) * 6.5, 2.2 + Math.sin(state.orbit * 0.7) * 0.5, c.z + Math.cos(a) * 6.5);
  camera.lookAt(c.x - 1.2, 1.25, c.z);
  if (camera.fov !== 45) { camera.fov = 45; camera.updateProjectionMatrix(); }
}

/* ───────────── Inmate: is the rifle on him? ───────────── */
// Covered = aiming (RMB) or firing, and the line of fire passes within about a body-width of him.
function rifleOn(target) {
  const p = player;
  if (p.reload > 0 || !(mouse.rmb || mouse.lmb || time - p.lastShot < 0.6)) return false;
  const from = _v.copy(p.pos); from.y += 1.35 - p.hipsDrop;
  const to = target.chest(_v2).sub(from);
  if (state.mode === 'top') to.y = 0;
  const d = to.length();
  if (d > 40 || d < 0.3) return false;
  return Math.acos(clamp(to.dot(p.aimDir) / d, -1, 1)) < Math.atan2(0.55, d) + 0.04;
}

/* ───────────── Loop ───────────── */
const clock = new THREE.Clock();
let fpsAcc = 0, fpsN = 0, slowFor = 0, fastFor = 0, renderScale = 1.0, lastAvg3Fps = 60;
let lastPerfNow = performance.now(), perfSampleAcc = 0, perfSampleN = 0, perfCpuAcc = 0, perfRenAcc = 0, perfCalls = 0, perfTris = 0;
const fpsHistory = []; // kĺzavé okno za posledné 3 s: { t, fps }
function basePixelRatio() {
  const dpr = window.devicePixelRatio || 1;
  if (quality.level === 'high') return Math.min(dpr, 1.5);
  return Math.min(dpr, IS_MOBILE ? 0.75 : 1.0);
}
function applyRenderScale(s) {
  const next = Math.round(clamp(s, 0.7, 1.0) * 10) / 10;
  const pr = Math.max(0.5, +(basePixelRatio() * next).toFixed(3));
  const changed = Math.abs(renderer.getPixelRatio() - pr) > 0.005 || renderScale !== next;
  renderScale = next;
  if (changed) { renderer.setPixelRatio(pr); onResize(); }
}
function qualityLabel() {
  const pr = renderer.getPixelRatio();
  if (quality.level === 'high') return `Vysoká (${pr.toFixed(2)}×)`;
  if (renderScale < 0.99) return `Nízka (${Math.round(renderScale * 100)}%)`;
  if (reflection.every >= 3 || shadowCache.every >= 2) return !post.gtao.enabled ? 'Nízka (eko)' : 'Nízka (úsporná)';
  if (!post.gtao.enabled) return 'Nízka (bez AO)';
  return 'Nízka';
}
function formatTris(n) {
  return n >= 1000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n);
}
function updatePerfPanel(fps, avgMs, cpuMs, renMs, now) {
  fpsHistory.push({ t: now, fps });
  const cutoff = now - 3000;
  while (fpsHistory.length > 1 && fpsHistory[0].t < cutoff) fpsHistory.shift();
  let sum = 0, minFps = Infinity;
  for (let i = 0; i < fpsHistory.length; i++) {
    const f = fpsHistory[i].fps;
    sum += f; if (f < minFps) minFps = f;
  }
  const avg3 = Math.round(sum / fpsHistory.length);
  const min3 = Math.round(minFps);
  lastAvg3Fps = avg3;
  const mem = renderer.info.memory;
  const qual = qualityLabel();
  const modeStr = VPAD ? 'Vpád' : BOILER ? 'Kotolňa' : GATE ? 'Brána' : 'Dvor';
  const pr = renderer.getPixelRatio();
  const rw = Math.round(innerWidth * pr), rh = Math.round(innerHeight * pr);
  const crowdTotal = crowd.length;
  let crowdNear = 0;
  for (let i = 0; i < crowdTotal; i++) if (crowd[i]?.root?.visible && (crowd[i].lod ?? 1) <= 2) crowdNear++;
  if (perfGpuN > 0) { lastGpuMs = +(perfGpuAcc / perfGpuN).toFixed(1); perfGpuAcc = 0; perfGpuN = 0; }
  const gpuMsText = !gpuTimerExt ? 'n/a' : lastGpuMs !== null ? lastGpuMs.toFixed(1) + ' ms' : '…';
  if (window.__vzbura) window.__vzbura.perf = {
    fps: Math.round(fps), avgFps: avg3, minFps: min3, ms: +avgMs.toFixed(1),
    cpuMs: +cpuMs.toFixed(1), renderMs: +renMs.toFixed(1),
    gpuMs: gpuTimerExt ? lastGpuMs : null, gpuRenderer: gpuRendererStr,
    renderScale, pixelRatio: +pr.toFixed(2), renderWidth: rw, renderHeight: rh,
    calls: perfCalls, tris: perfTris, geometries: mem.geometries, textures: mem.textures,
    mode: modeStr, crowd: { total: crowdTotal, near: crowdNear }, quality: qual, difficulty: state.difficulty,
  };
  if (!settings.perf || !perfUI.fps) return;
  perfUI.fps.textContent = String(Math.round(fps));
  perfUI.fps.className = fps >= 52 ? 'ok' : fps >= 35 ? 'warn' : 'bad';
  if (perfUI.min) {
    perfUI.min.textContent = `${avg3} / ${min3}`;
    perfUI.min.className = min3 >= 45 ? 'ok' : min3 >= 28 ? 'warn' : 'bad';
  }
  perfUI.ms.textContent = avgMs.toFixed(1) + ' ms';
  if (perfUI.split) perfUI.split.textContent = `${cpuMs.toFixed(1)} / ${renMs.toFixed(1)} ms`;
  if (perfUI.gpuMs) perfUI.gpuMs.textContent = gpuMsText;
  if (perfUI.scale) perfUI.scale.textContent = `${Math.round(renderScale * 100)}% (${pr.toFixed(2)}×) ${rw}×${rh}`;
  perfUI.calls.textContent = String(perfCalls);
  perfUI.tris.textContent = formatTris(perfTris);
  if (perfUI.mem) perfUI.mem.textContent = `${mem.geometries} / ${mem.textures}`;
  if (perfUI.mode) perfUI.mode.textContent = modeStr;
  if (perfUI.crowd) perfUI.crowd.textContent = `${crowdNear} / ${crowdTotal}`;
  perfUI.qual.textContent = qual;
}
function frame() {
  const now = performance.now();
  const realMs = Math.max(0.1, Math.min(now - lastPerfNow, 250));
  lastPerfNow = now;
  // real time, always: a slow frame is split into steps of at most 1/30 s instead of the whole game running in slow motion
  // (it used to clamp at 1/20 s, so under 20 fps everything moved slower than it should). Past 0.1 s it is a stall, not a frame.
  let dt = Math.min(clock.getDelta(), 0.1);
  if (state.hitstop > 0) { state.hitstop -= dt; dt *= 0.08; }      // a heavy impact holds the world still for a few frames
  const n = Math.max(1, Math.ceil(dt / (1 / 30) - 1e-6));
  const tCpu0 = performance.now();
  for (let i = 0; i < n; i++) tick(dt / n);
  const cpuMs = performance.now() - tCpu0;
  let renMs = 0;
  if (state.ready) {
    const tRen0 = performance.now();
    if (settings.perf) {
      pollGpuQueries();
      const prevAuto = renderer.info.autoReset;
      renderer.info.autoReset = false;
      renderer.info.reset();
      const q = gpuTimerExt && glCtx && gpuQueries.length < 4 ? glCtx.createQuery() : null;
      if (q) glCtx.beginQuery(gpuTimerExt.TIME_ELAPSED_EXT, q);
      render(time);
      if (q) { glCtx.endQuery(gpuTimerExt.TIME_ELAPSED_EXT); gpuQueries.push(q); }
      perfCalls = renderer.info.render.calls;
      perfTris = renderer.info.render.triangles;
      renderer.info.autoReset = prevAuto;
    } else render(time);
    renMs = performance.now() - tRen0;
  }
  // diagnostický panel (aktualizácia každých ~0,35 s bez zaťaženia DOM)
  perfSampleAcc += realMs; perfCpuAcc += cpuMs; perfRenAcc += renMs; perfSampleN++;
  if (perfSampleAcc >= 350) {
    const avgMs = perfSampleAcc / perfSampleN;
    updatePerfPanel(1000 / avgMs, avgMs, perfCpuAcc / perfSampleN, perfRenAcc / perfSampleN, now);
    perfSampleAcc = 0; perfCpuAcc = 0; perfRenAcc = 0; perfSampleN = 0;
  }
  // adaptívna kvalita a dynamické rozlíšenie (0.7–1.0 po 0.1 s hysterézou pre stabilných 60 FPS)
  fpsAcc += realMs / 1000; fpsN++;
  if (fpsAcc >= 1) {
    const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    const avgFps = fpsHistory.length >= 3 ? lastAvg3Fps : fps;
    const active = state.running && time > 4;    // po krátkom zahriatí
    slowFor = active && avgFps < 50 ? slowFor + 1 : 0;
    fastFor = active && avgFps > 58 ? fastFor + 1 : 0;
    if (slowFor >= 3) {
      slowFor = 0;
      if (quality.level === 'high') {
        setQuality('low'); settings.quality = 'low'; applyRenderScale(1.0);
        for (const o of document.querySelectorAll('[data-q]')) o.setAttribute('aria-pressed', String(o.dataset.q === 'low'));
        radio('SYSTÉM', 'Prepínam na nízku grafiku pre stabilných 60 FPS.');
      } else if (post.gtao.enabled) {
        quality.noAO = true; post.gtao.enabled = false;
      } else if (renderScale > 0.7) {
        applyRenderScale(renderScale - 0.1);
        if (renderScale <= 0.8) setLodScale(IS_MOBILE ? 0.6 : 0.7);
      } else if (reflection.every < 4 || shadowCache.every < 3) {
        reflection.every = Math.max(reflection.every, 4);
        shadowCache.every = Math.max(shadowCache.every, 3);
      }
    } else if (fastFor >= 6) {
      fastFor = 0;
      if (renderScale < 1.0) {
        applyRenderScale(renderScale + 0.1);
        if (renderScale >= 0.9) setLodScale(IS_MOBILE ? 0.65 : settings.quality === 'low' ? 0.8 : 1);
      }
    }
  }
  requestAnimationFrame(frame);
}
let aiCtx = null;
function tick(dt) {
  if (!state.ready) return;
  if (state.running) {
    time += dt;
    const cine = !!level?.cine;                  // a level holds the camera and the player (the ride in the van)
    if (!cine) {
    updateAim(dt);
    const { firing, aiming } = updatePlayer(dt);
    const shot = ai.update(dt, time, aiCtx = {
      playerAiming: aiming || (state.mode === 'top' && mouse.rmb), playerFiring: firing, playerLastShot: player.lastShot,
      playerAimPoint: player.aimPoint, playerAimDir: player.aimDir, overhead: state.mode === 'top',
      onReload: (o) => reloadSounds(o),
    });
    if (shot) handleShot(partner, shot);
    }
    if (level) level.update(dt, time, aiCtx); else inmate.update(dt, rifleOn(inmate), player.pos);
    updateCrowd(dt, (m) => rifleOn(m) && (VPAD ? !crowdEvents.deaf(m, _v.set(player.pos.x, player.pos.y + 1.4, player.pos.z)) : lineFree(player.pos.x, player.pos.z, m.body.x, m.body.z)), player.pos, player, camera.position);
    autoOpen(partner, dt);
    player.animate(dt); partner.animate(dt);
    player.pose(dt); partner.pose(dt);
    officerDetail(player, player.pos.distanceTo(camera.position));
    if (!level) {
      officerDetail(partner, partner.pos.distanceTo(camera.position));
      inmate?.man.far(inmate.pos.distanceTo(camera.position));
    }
    level?.late(dt);
    care.update(dt);
    if (!cine) updateWeapon(dt);
    if (!state.freezeCam) updateCamera(dt);
    updateCutaway(player.pos, state.blend > 0.5);
    updateHudFrame();
    updateGasHaze(dt);
    updatePing(dt);
    updatePrompt();
  } else {
    if (!level) inmate.update(dt, false, player.pos);
    updateCrowd(dt, null, player.pos, player, camera.position);
    for (const o of [player, partner]) { o.aimPoint.set(o.pos.x + Math.sin(o.yaw) * 10, o.pos.y + 1.3, o.pos.z + Math.cos(o.yaw) * 10); o.aimDir.set(Math.sin(o.yaw), 0, Math.cos(o.yaw)); o.animate(dt); o.pose(dt); o.tickWeapon(dt); }
    level?.idle(dt);
    if (!state.everStarted) titleCamera(dt);
  }
  updateFx(dt); updateDamage(dt);
  level?.ambient(dt);
  updateDoors(dt);
  updateProps(dt);
  if (!GATE && !VPAD) updateVehicles(dt);
  updateRiot(dt);
  const focus = player.pos;
  sun.position.copy(focus).addScaledVector(SUN_DIR, SUN_DIST); sun.target.position.copy(focus);
  setListener(camera.position, _v.set(1, 0, 0).applyQuaternion(camera.quaternion));
}
requestAnimationFrame(frame);
// Test hook: advance the simulation by n fixed steps without rendering (used for automated checks)
window.__vzburaStep = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) tick(dt); if (state.ready) render(time); };

// Keep position and camera mode when the page is republished while open
window.claude?.hot?.snapshot?.(() => (player ? { x: player.pos.x, z: player.pos.z, yaw: player.yaw, mode: state.mode, chest: state.chest } : {}));
updateHudSafe();
function updateHudSafe() { const wait = () => (player ? (updateHud(), restoreHot()) : setTimeout(wait, 200)); wait(); }
function restoreHot() {
  const apply = (d) => {
    if (d && typeof d.x === 'number' && !level) { player.pos.x = d.x; player.pos.z = d.z; player.yaw = d.yaw; }
    if (d && d.chest) { state.chest = true; document.body.classList.add('chestcam'); $('#modeName').textContent = modeLabel(); }
    if (d && d.mode === 'top') { state.mode = 'top'; state.blend = 1; $('#modeName').textContent = 'Zhora'; document.body.classList.add('overhead'); }
  };
  if (window.claude?.hot?.ready) window.claude.hot.ready(apply); else apply(window.claude?.hot?.data ?? {});
}
