// Leopoldovská vzbura — Kapitola 4: „Zásah pri kotolni“ (/?level=kotolna)
// Historicky verný zásah 28. marca 1990 po výstupe z Kanála K-7: SOKOL-1, SOKOL-2 a SOKOL-3 postupujú
// cez zadymený areál a postupne bez krviprelievania zabezpečujú 3 taktické sektory:
//   1. Okolie kotolne  2. Stred nádvoria  3. Vstup do Bloku C
//
// Rozhranie kompatibilné s level_gate.js (pripravené na priame zapojenie v src/main.js):
//   export function prepareBoilerPage()
//   export function setupBoiler(g)        // alias: createBoilerLevel
//   g = { state, player, partner, ai, radio, dyn, rifleOn, ping, shoot }
import { manInLine, casualties } from './wounded.js';
import { allSafe } from './casualty.js';
import { THREE, $, scene, camera, reflection, shadowCache, clamp, damp, canvasTex, CFG } from './core.js';
import { officerDetail } from './lod.js';
import { findPath, nearestFree, isFree, lineFree, groundHeightAt, spaceFree, buildingAt } from './world.js';
import { Officer } from './officer.js';
import { PartnerAI } from './partner.js';
import { dress, KITS } from './squad_gear.js';
import { crowd, crowdEvents, crowdPerf, loadCrowd } from './crowd.js';
import { puff } from './fx.js';
import { canFlies, windowAt, lobTo } from './panes.js';
import { sfx, setTension } from './audio.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _v = V(0, 0, 0), _v2 = V(0, 0, 0);
let seed = 19904;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const SECTORS = [
  {
    key: 's1', name: 'Okolie kotolne', short: 'Kotolňa', x: -2.5, z: -4.5, r: 7.5, count: 6, need: 5,
    enterCall: ['SOKOL-2', 'Sme pri kotolni! Vzbúrenci držia priestor — varovná paľba alebo plyn T!'],
    clearCall: ['SOKOL-2', 'Kotolňa pod kontrolou, postupujeme do stredu dvora!'],
  },
  {
    key: 's2', name: 'Stred nádvoria', short: 'Nádvorie', x: 1.5, z: 3.0, r: 8.5, count: 6, need: 5,
    enterCall: ['SOKOL-3', 'Vodné delo kryje ľavé krídlo, držíme líniu! Pozor na kamene zo stredu dvora!'],
    clearCall: ['VELÍN', 'Stred nádvoria zabezpečený. SOKOL, dokončite vstup do Bloku C!'],
  },
  {
    key: 's3', name: 'Vstup do Bloku C', short: 'Blok C', x: 0.0, z: 12.5, r: 8.0, count: 7, need: 6,
    enterCall: ['SOKOL-2', 'Posledná skupina pri vstupe do Bloku C! Zlomte ich odpor, bez zbytočných zranení!'],
    clearCall: ['SOKOL-1', 'Vstup do Bloku C je náš. Nikto nezomrel.'],
  },
];

const SQUAD = [
  { name: 'SOKOL-2', kit: 'spojar', role: 'Spojár', back: 1.7, lat: 1.8, side: -1 },
  { name: 'SOKOL-3', kit: 'para', role: 'Výsadkár', back: 2.3, lat: 1.9, side: 1 },
];

const YELLS = [
  'Odkiaľ prišli?! Z kanála!',
  'Ustúpte, nedáme sa!',
  'Amnestiu pre všetkých!',
  'Plyn! Zakryte si tvár!',
  'Choďte preč od Bloku C!',
  'Sme ľudia, nie zvieratá!',
];

/* ───────────── Tear gas canisters ───────────── */
const gasTex = canvasTex(128, 128, (x, w, h) => {
  const img = x.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const d = Math.hypot(i - 64, j - 64) / 64;
    const n = 0.7 + 0.3 * Math.sin(i * 0.21 + Math.sin(j * 0.17) * 2.4) * Math.cos(j * 0.19 - Math.sin(i * 0.13) * 2);
    const k = (j * w + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
    img.data[k + 3] = Math.max(0, 1 - d) ** 1.4 * n * 255;
  }
  x.putImageData(img, 0, 0);
});
const canGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.13, 12);
const canMat = new THREE.MeshStandardMaterial({ color: '#7d8478', roughness: 0.45, metalness: 0.6 });
const GAS_R = 4.0, GAS_T = 15;
const cans = [];

/** v: the speed itself, when it is thrown into a window (panes.js) */
function throwCan(from, dir, speed, m = null, v = null) {
  m ??= new THREE.Mesh(canGeo, canMat);
  m.castShadow = false; m.visible = true; m.position.copy(from);
  if (!m.parent) scene.add(m);
  cans.push({ m, v: v ?? dir.clone().multiplyScalar(speed).add(V(0, 2.5, 0)), t: 0, lit: false, puffs: [], r: 0 });
}
const airAt = (x, z, y) => spaceFree(x, z, y - 0.03, y + 0.03, 0.02);
function updateCans(dt) {
  for (let i = cans.length - 1; i >= 0; i--) {
    const c = cans[i]; c.t += dt;
    if (!c.rest) {
      c.trail = (c.trail ?? 0) - dt;
      if (c.trail <= 0) { c.trail = 0.04; puff(c.m.position, _v2.set(0, 0.12, 0), '#d6d8d2', 0.07, 0.7, 1.3, 0.2); }
      c.v.y -= 9.8 * dt;
      const p = c.m.position, ox = p.x, oz = p.z, from = _v.copy(p);
      p.addScaledVector(c.v, dt); const inWindow = canFlies(c, from, airAt); c.m.rotation.x += dt * 9; c.m.rotation.z += dt * 5;
      if (!inWindow && !airAt(p.x, p.z, p.y) && p.y > groundHeightAt(ox, oz, p.y) + 0.12) {
        p.x = ox; p.z = oz; c.v.x *= -0.35; c.v.z *= -0.35; sfx.clack(0.7, p);
      }
      const g = groundHeightAt(p.x, p.z, p.y) + 0.035;
      if (p.y < g) {
        p.y = g; if (Math.abs(c.v.y) > 1) sfx.clack(0.9, p);
        c.v.y = Math.abs(c.v.y) * 0.35; c.v.x *= 0.6; c.v.z *= 0.6;
        if (c.v.lengthSq() < 0.35) { c.rest = true; c.m.rotation.set(Math.PI / 2, 0, rnd() * 6); }
      }
    }
    if (!c.lit && c.t > 0.9) { c.lit = true; c.t0 = c.t; sfx.hiss(c.m.position, GAS_T); }
    if (c.lit) {
      const age = c.t - c.t0;
      if (age < GAS_T && c.puffs.length < 20 && age > c.puffs.length * 0.18) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gasTex, color: '#c9ccc4', transparent: true, depthWrite: false, opacity: 0 }));
        s.userData = { noAO: true, a: rnd() * 6.28, r: Math.sqrt(rnd()) * GAS_R * 0.85, h: 0.3 + rnd() * 1.6, b: age, k: rnd() };
        s.renderOrder = 5; scene.add(s); c.puffs.push(s);
      }
      c.r = GAS_R * clamp(age / 3.2, 0, 1) * (age > GAS_T ? 0 : 1);
      for (const s of c.puffs) {
        const u = s.userData, q = clamp((age - u.b) / 3, 0, 1), fade = clamp((GAS_T + 4 - age) / 5, 0, 1);
        const a = u.a + age * 0.07 * (u.k - 0.5);
        s.position.set(c.m.position.x + Math.cos(a) * u.r * q, c.m.position.y + 0.1 + u.h * q, c.m.position.z + Math.sin(a) * u.r * q);
        s.scale.setScalar(0.55 + 2.4 * q + u.k * 0.6); s.material.rotation = u.a + age * 0.12 * (u.k - 0.5);
        s.material.opacity = 0.2 * q * fade * (0.7 + 0.3 * Math.sin(age * 0.9 + u.a));
      }
      if (age > GAS_T + 4) {
        for (const s of c.puffs) { s.removeFromParent(); s.material.dispose(); }
        c.m.removeFromParent();
        cans.splice(i, 1);
      }
    }
  }
}
const inGas = (p) => cans.some((c) => c.r > 0.3 && Math.hypot(p.x - c.m.position.x, p.z - c.m.position.z) < c.r);

/* ───────────── HUD & Page Prep ───────────── */
const CSS = `
#siege { position: absolute; top: calc(52px + env(safe-area-inset-top, 0px)); right: calc(16px + env(safe-area-inset-right, 0px)); width: min(260px, 44vw); display: grid; gap: 6px; padding: 8px 12px; }
#siege .row { display: grid; grid-template-columns: 1fr auto; gap: 3px 10px; font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--fog); }
#siege .row b { color: var(--paper); font-weight: 500; font-variant-numeric: tabular-nums; }
#siege .row i { grid-column: 1 / -1; height: 5px; background: var(--line); } #siege .row u { display: block; height: 100%; width: 0; background: var(--hazard); transition: width .2s, background .2s; }
#siege .hp i { height: 3px; } #siege .hp u { background: var(--ok); transition: width .2s; } #siege .hp.low u { background: var(--rust); }
#siege .meta { display: flex; justify-content: space-between; gap: 6px; font-size: 9px; letter-spacing: .12em; text-transform: uppercase; color: var(--fog); }
#siege .meta .gas { color: #d8e6b0; } #siege .meta .ok { color: #a8e6a3; }
body.level .squad .sq { padding: 5px 10px; border-left: 2px solid var(--mate); } body.level .squad .sq .bar { display: none; } body.level .squad { gap: 4px; }
body.level #radio { top: calc(194px + env(safe-area-inset-top, 0px)); transform: none; }
#hurt { position: fixed; inset: 0; pointer-events: none; opacity: 0; background: radial-gradient(ellipse at center, rgba(120, 10, 5, 0) 45%, rgba(120, 10, 5, .75) 100%); }
#dark { position: fixed; inset: 0; pointer-events: none; opacity: 0; background: #050607; display: grid; place-items: center; text-align: center; padding: 24px; font: 700 clamp(20px, 3vw, 34px) var(--display); letter-spacing: .08em; text-transform: uppercase; transition: opacity .5s; }
#dark.on { opacity: .94; }
#objMark { position: fixed; left: 0; top: 0; pointer-events: none; display: grid; justify-items: center; gap: 2px; font: 600 11px var(--display, system-ui); letter-spacing: .14em; text-transform: uppercase; color: #f0b232; text-shadow: 0 1px 2px #000; transition: opacity .3s; }
#objMark i { width: 12px; height: 12px; border: 2px solid #f0b232; transform: rotate(45deg); box-shadow: 0 0 6px rgba(0,0,0,.6); }
#objMark b { font-weight: 500; color: #ebe6da; font-variant-numeric: tabular-nums; }
#banner .geval { display: block; margin-top: 10px; font: 600 12px var(--display, system-ui); letter-spacing: .14em; text-transform: uppercase; color: #f0b232; }
#banner .gstats { display: block; margin-top: 6px; font: 500 11px var(--mono, monospace); letter-spacing: .08em; color: #cfc9bc; text-transform: uppercase; }
#banner .next-btn { display: inline-block; margin: 12px 6px 0; padding: 8px 14px; border: 1px solid #f0b232; background: rgba(240, 178, 50, .18); color: #fff6dc; font: 600 12px var(--display, system-ui); letter-spacing: .12em; text-transform: uppercase; text-decoration: none; pointer-events: auto; transition: background .15s; }
#banner .next-btn:hover { background: rgba(240, 178, 50, .35); }
#cpToast { position: fixed; top: calc(74px + env(safe-area-inset-top, 0px)); left: 50%; transform: translateX(-50%) translateY(-6px); padding: 6px 14px; border: 1px solid rgba(240, 178, 50, .55); background: rgba(14, 16, 18, .86); color: #f6e7c4; font: 600 11px var(--display, system-ui); letter-spacing: .16em; text-transform: uppercase; pointer-events: none; opacity: 0; transition: opacity .3s, transform .3s; z-index: 20; }
#cpToast.on { opacity: 1; transform: translateX(-50%) translateY(0); }
@media (max-width: 1250px) { body.level .hint { display: none; } }
@media (max-height: 620px) { body.level .squad { display: none; } }
`;

export function prepareBoilerPage() {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  document.body.classList.add('level');
  document.title = 'Leopoldovská vzbura · Zásah pri kotolni';
  const sub = $('.op .sub'); if (sub) sub.textContent = 'Zásah pri kotolni · 17:30';
  const nl = $('#nextLevel'); if (nl) { nl.href = 'level-strecha.html'; nl.textContent = 'Ďalšia kapitola: Strecha →'; }
  const oh = $('.obj h2'); if (oh) oh.textContent = 'Sektory';
  const ol = $('.obj ol');
  if (ol) {
    ol.innerHTML = SECTORS.map((s) => `<li data-obj="${s.key}">Zabezpeč: ${s.name} <em id="o_${s.key}">0/${s.need}</em></li>`).join('');
  }
  const st = $('.stats'); if (st) st.style.display = 'none';
  const eb = $('.eyebrow'); if (eb) eb.textContent = 'Leopoldov · Kapitola 5 · Kotolňa';
  const tg = $('.tag'); if (tg) tg.textContent = 'Zásah pri kotolni · 3 sektory';
  const bt = $('#briefText');
  if (bt) {
    bt.textContent = 'Brána padla. Kanálom, ktorý ste dopoludnia preskúmali, ste vyšli na severnom okraji nádvoria, vzbúrencom za chrbtom. Trojčlenný tím SOKOL-1, SOKOL-2 a SOKOL-3 musí bez krviprelievania postupne zabezpečiť tri taktické sektory: okolie kotolne, stred nádvoria a vstup do Bloku C. Postupuj s tímom, používaj varovnú paľbu a slzotvorný plyn (T), aby vzbúrenci zložili odpor.';
  }
  const ks = $('.keys');
  if (ks) {
    ks.innerHTML = `<dt><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd></dt><dd>Chôdza · <kbd>Shift</kbd> beh · <kbd>Medzerník</kbd> skok</dd>
      <dt><kbd>T</kbd></dt><dd>Hodiť slzný granát do sektora</dd>
      <dt><kbd>ĽTM</kbd> <kbd>PTM</kbd></dt><dd>Varovná paľba · mierenie (láme morálku vzbúrencov)</dd>
      <dt><kbd>F</kbd> <kbd>G</kbd></dt><dd>Tím: stoj / pokračujte · presun na cieľ</dd>
      <dt><kbd>V</kbd> <kbd>K</kbd> <kbd>H</kbd></dt><dd>Pohľad zhora · hrudná kamera · skryť HUD</dd>
      <dt><kbd>C</kbd></dt><dd>Podrep zap / vyp</dd>
      <dt><kbd>R</kbd> <kbd>Q</kbd> <kbd>M</kbd> <kbd>Esc</kbd></dt><dd>Prebitie · druhé rameno · zvuk · pauza</dd>`;
  }
  const s = document.createElement('div'); s.id = 'siege'; s.className = 'panel';
  s.innerHTML = `<div class="row" id="sgSec"><span id="sgLabel">Sektor 1 · Kotolňa</span><b id="sgPct">0 / 5</b><i><u id="sgBar"></u></i></div><div class="row hp" id="sgHp"><span>Ty</span><b id="sgGas">Plyn [T] 4</b><i><u></u></i></div><div class="meta"><span id="sgCov"></span><span id="sgEff"></span></div>`;
  $('.hud')?.append(s);
  const mark = document.createElement('div'); mark.id = 'objMark'; mark.innerHTML = '<i></i><span></span><b></b>';
  $('.hud')?.append(mark);
  const cp = document.createElement('div'); cp.id = 'cpToast';
  $('.hud')?.append(cp);
  const hurt = document.createElement('div'); hurt.id = 'hurt';
  const dark = document.createElement('div'); dark.id = 'dark';
  document.body.append(hurt, dark);
  const cmds = $('.cmds'); if (cmds) cmds.innerHTML = '<kbd>F</kbd> stoj / za mnou <kbd>G</kbd> presun <kbd>T</kbd> plyn';
}

/* ───────────── Level Setup ───────────── */
export function setupBoiler(g) {
  const { state, player, radio } = g;
  const isHard = () => state.difficulty === 'hard';
  const L = {
    phase: 's1', sectorIdx: 0, health: 100, sinceHit: 99, out: 0,
    gas: 4, gasUsed: 0, stoneHits: 0, gasT: 0, t: 0, lobT: 4.5,
    done: new Set(), extras: [], won: false, flash: 0, steamT: 0, yellT: 5,
  };
  reflection.every = 4; shadowCache.every = 3;
  crowdPerf.maxShadows = 3;
  CFG.walk = 2.7; CFG.run = 5.3;

  // Guarantee every spawn/sector point is outdoors on the open courtyard (never inside a building/cell or vehicle)
  const VEH_KEEP = [[-6.5, -10.5, 4.3], [-12.5, 1.5, 4.5]];
  const clearOfVeh = (x, z) => !VEH_KEEP.some(([vx, vz, vr]) => Math.hypot(x - vx, z - vz) < vr);
  const isOutdoors = (x, z) => isFree(x, z) && !buildingAt(x, z, 0.6) && clearOfVeh(x, z) && x > -14 && x < 14 && z > -14 && z < 15;
  const openSpot = (x, z, rad = 10) => {
    if (isOutdoors(x, z)) return [x, z];
    for (let r = 0.8; r <= rad; r += 0.8) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, cx = x + Math.cos(a) * r, cz = z + Math.sin(a) * r;
        if (isOutdoors(cx, cz)) return [cx, cz];
      }
    }
    const f = nearestFree(clamp(x, -12, 12), clamp(z, -12, 13), 8);
    if (f && isOutdoors(f[0], f[1])) return f;
    return [0, 0];
  };

  // Validate sector anchors on open courtyard cells
  const sectors = SECTORS.map((s) => {
    const f = openSpot(s.x, s.z, 8);
    return { ...s, pos: V(f[0], 0, f[1]), members: [], pac: 0, announced: false };
  });

  // Start point on the open northern courtyard (clear of OT-64 at (-6.5,-10.5) and truck at (-12.5,1.5))
  const stF = openSpot(2.0, -9.5, 8);
  const START = V(stF[0], 0, stF[1]);
  START.y = groundHeightAt(START.x, START.z, 0);
  L.checkpointPos = START.clone();
  player.pos.copy(START); player.yaw = Math.atan2(sectors[0].pos.x - START.x, sectors[0].pos.z - START.z); player.visY = START.y;

  // Subtle shared warm amber beacon light for the active sector (no shadows, 0 extra draw calls)
  const sectorLight = new THREE.PointLight('#ffaa44', 4.5, 14, 1.8);
  sectorLight.position.set(sectors[0].pos.x, groundHeightAt(sectors[0].pos.x, sectors[0].pos.z, 0) + 1.6, sectors[0].pos.z);
  scene.add(sectorLight);

  // 3-man strike team: player (SOKOL-1) + SOKOL-2 + SOKOL-3
  for (const [i, q] of SQUAD.entries()) {
    const o = i === 0 ? g.partner : new Officer({ name: q.name, variant: 'partner', pos: V(0, 0, 0), yaw: player.yaw });
    dress(o, KITS[q.kit]);
    o.setShadow(true);
    const ai = i === 0 ? g.ai : new PartnerAI(o, player);
    Object.assign(ai, { back: q.back, lat: q.lat, side: q.side, mayShoot: true });
    ai.say = (t) => { if (i === 0) radio(q.name, t); };
    const spF = openSpot(START.x + q.side * 1.6, START.z - 1.2 - i * 0.6, 5);
    o.pos.set(spF[0], 0, spF[1]);
    o.pos.y = groundHeightAt(o.pos.x, o.pos.z, 0); o.visY = o.pos.y; o.yaw = player.yaw;
    o.onStep ??= (w, hs) => sfx.step(w.pos, false, hs > 3 ? 1.3 : 1);
    L.extras.push({ o, ai, q, i, stun: 0, target: null, _gearSh: null });
  }
  const sq2 = $('#sq2'); if (sq2) sq2.remove();
  const sq1 = $('#sq1');
  if (sq1) sq1.insertAdjacentHTML('afterend', L.extras.map((e) => `<div class="sq panel" id="sg${e.i}"><b>${e.q.name}</b><span>${e.q.role}</span><em></em></div>`).join(''));
  const statusEls = L.extras.map((e) => $(`#sg${e.i} em`));

  // Spawn plan: assign first 19 crowd inmates across the 3 sectors (6 + 6 + 7)
  const spawnPlan = [];
  for (let si = 0; si < sectors.length; si++) {
    const S = sectors[si];
    for (let k = 0; k < S.count; k++) {
      let sx = S.pos.x, sz = S.pos.z;
      for (let tr = 0; tr < 24; tr++) {
        const a = rnd() * Math.PI * 2, rad = 1.5 + rnd() * (S.r * 0.72);
        const cx = S.pos.x + Math.cos(a) * rad, cz = S.pos.z + Math.sin(a) * rad;
        if (isOutdoors(cx, cz) && !spawnPlan.some((p) => Math.hypot(p.x - cx, p.z - cz) < 1.5)) { sx = cx; sz = cz; break; }
      }
      spawnPlan.push({ x: sx, z: sz, si });
    }
  }
  let spawnIdx = 0;
  const spawn = () => {
    const sp = spawnPlan[spawnIdx++];
    if (sp) return { x: sp.x, z: sp.z };
    const f = nearestFree((rnd() - 0.5) * 24, (rnd() - 0.5) * 24, 8);
    return { x: f ? f[0] : 0, z: f ? f[1] : 0 };
  };
  L.ready = new Promise((res) => {
    const check = setInterval(() => { if (crowd.length >= 12) { clearInterval(check); res(); } }, 200);
    loadCrowd(spawn).catch((e) => { console.warn('boiler crowd failed to load', e); clearInterval(check); res(); });
    setTimeout(res, 60000);
  });

  function adopt(m) {
    m.boilerInit = true;
    const idx = crowd.indexOf(m);
    const si = idx < spawnPlan.length ? spawnPlan[idx].si : 2;
    m.sectorIdx = si;
    m.morale = (isHard() ? 1.25 : 1.0) + Math.random() * 0.35;
    m.pacified = false;
    sectors[si].members.push(m);
    const baseNear = m.shotNear.bind(m);
    m.shotNear = (d, from) => {
      if (m.pacified) return;
      if (m.sectorIdx === L.sectorIdx) {
        m.morale -= d < 1.4 ? 0.42 : 0.24;
        m.threatFrom.copy(from);
        if (m.morale <= 0) pacifyInmate(m, 'shot');
        else baseNear(d, from);
      } else baseNear(d, from);
    };
  }

  L.onHurt = (m, was) => { const S = sectors[m.sectorIdx]; if (S && !was) S.pac++; };
  function pacifyInmate(m, why) {
    if (m.pacified) return;
    m.pacified = true; m.debugThreat = null; m.foe = null;
    if (m.rock) { m.rock.removeFromParent(); m.rock = null; }
    m.p.profile = 'surrender'; m.path = null; m.calm = 0;
    if (why === 'gas' && m.play('CowerDown')) m.setState('cowerdown');
    else m.goDown();
    const S = sectors[m.sectorIdx];
    if (S) S.pac++;
  }

  const PLAYER_HIT_LINES = [
    'Pozor, drž sa pri mne — hádžu kamene!',
    'Veliteľ, si v poriadku? Kry sa, kryjem ťa!',
    'Zasiahol ťa kameň! Hoď im plyn T alebo varovnú dávku!',
    'Drž sa pri mne, zlomíme ich z diaľky!',
  ];
  let playerWarnIdx = 0;
  const hurtPlayer = (p) => {
    if (!state.running || L.out > 0 || L.sinceHit < 0.35) return;
    L.stoneHits++; L.health = Math.max(0, L.health - (isHard() ? 14 : 10));
    L.sinceHit = 0; L.flash = 1; state.shake = Math.min(1, state.shake + 0.65); sfx.thud(p);
    state.flashHit?.(p);
    if (L.health <= 0) { knockedOut(); return; }
    if (L.t - (L.lastPlayerWarn ?? -99) > 12) {
      L.lastPlayerWarn = L.t;
      const mate = L.extras.filter((e) => e.stun <= 0).sort((a, b) => a.o.pos.distanceToSquared(player.pos) - b.o.pos.distanceToSquared(player.pos))[0];
      radio(mate ? mate.q.name : 'SOKOL-2', PLAYER_HIT_LINES[playerWarnIdx++ % PLAYER_HIT_LINES.length]);
    }
  };
  crowdEvents.foes = [
    { pos: player.pos, hit: hurtPlayer },
    ...L.extras.map((e) => ({
      pos: e.o.pos, reach: 0.35,
      hit: (p) => { sfx.thud(p); e.stun = 1.4; if (L.t - (L.lastOuch ?? -99) > 9) { L.lastOuch = L.t; radio(e.q.name, 'Pozor, hádžu kamene! Kryte sa!'); } },
    })),
  ];
  crowdEvents.shout = (m, line) => { if (state.running && L.t - (L.lastYell ?? -99) > 4.5) { L.lastYell = L.t; radio(m.nick.toUpperCase(), line); } };
  crowdEvents.down = () => {
    if (!state.running || L.t - (L.lastDown ?? -99) < 6) return;
    L.lastDown = L.t; radio('SOKOL-1', ['K zemi! Ruky za hlavu!', 'Ľahni si! Nehýb sa!', 'Dole, dole!'][Math.floor(Math.random() * 3)]);
  };
  crowdEvents.rockHit = null;

  // Sector 2 distant stone/wood lobs: fair whistle warning + pooled ground landing ring
  const dropTex = canvasTex(64, 64, (x, w, h) => {
    const g = x.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(12,10,8,0.5)'); g.addColorStop(0.68, 'rgba(12,10,8,0.16)');
    g.addColorStop(0.84, 'rgba(235,145,60,0.48)'); g.addColorStop(1, 'rgba(235,145,60,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  const dropGeo = new THREE.PlaneGeometry(1.15, 1.15);
  const lobGeo = new THREE.DodecahedronGeometry(0.08, 0);
  const lobMat = new THREE.MeshStandardMaterial({ color: '#6b5e50', roughness: 0.95 });
  const lobs = Array.from({ length: 3 }, () => {
    const m = new THREE.Mesh(lobGeo, lobMat); m.visible = false; m.castShadow = false; scene.add(m);
    const cue = new THREE.Mesh(dropGeo, new THREE.MeshBasicMaterial({ map: dropTex, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
    cue.rotation.x = -Math.PI / 2; cue.visible = false; cue.renderOrder = 4; cue.userData.noAO = true; scene.add(cue);
    return { m, cue, active: false, v: V(0, 0, 0), t: 0, dur: 1, hit: false };
  });
  let lobIdx = 0;
  function launchLob(from, targetPos) {
    const q = lobs[lobIdx++ % lobs.length];
    const tx = targetPos.x + (rnd() - 0.5) * 1.4, tz = targetPos.z + (rnd() - 0.5) * 1.4;
    const gy = groundHeightAt(tx, tz, targetPos.y);
    const hd = Math.hypot(tx - from.x, tz - from.z);
    const dur = clamp(0.85 + hd * 0.035, 0.9, 1.55);
    q.m.position.set(from.x, from.y + 1.5, from.z);
    q.v.set((tx - from.x) / dur, (gy + 0.1 - (from.y + 1.5) + 4.9 * dur * dur) / dur, (tz - from.z) / dur);
    q.t = 0; q.dur = dur; q.active = true; q.hit = false; q.m.visible = true;
    q.cue.position.set(tx, gy + 0.035, tz); q.cue.visible = true; q.cue.scale.setScalar(1.3); q.cue.material.opacity = 0.05;
    sfx.whistle(q.m.position);
  }
  function updateLobs(dt) {
    for (const q of lobs) {
      if (!q.active) continue;
      q.t += dt; q.v.y -= 9.8 * dt;
      q.m.position.addScaledVector(q.v, dt); q.m.rotation.x += dt * 7; q.m.rotation.z += dt * 5;
      const k = clamp(q.t / q.dur, 0, 1);
      q.cue.scale.setScalar(1.3 - 0.6 * k);
      q.cue.material.opacity = 0.15 + 0.65 * k;
      if (!q.hit && Math.hypot(q.m.position.x - player.pos.x, q.m.position.z - player.pos.z) < 0.55 && q.m.position.y > player.pos.y + 0.2 && q.m.position.y < player.pos.y + 1.9) {
        q.hit = true; hurtPlayer(q.m.position);
      }
      const gy = groundHeightAt(q.m.position.x, q.m.position.z, q.m.position.y);
      if (q.m.position.y <= gy + 0.06 || q.t > q.dur + 0.4) {
        if (!q.hit) { sfx.tileConcrete(q.m.position); puff(_v.copy(q.m.position), _v2.set(0, 0.25, 0), '#8f877b', 0.24, 0.7, 1.5, 0.28); }
        q.active = false; q.m.visible = false; q.cue.visible = false;
      }
    }
  }

  function knockedOut() {
    L.out = 2.8;
    const dk = $('#dark');
    if (dk) { dk.textContent = 'Kameň ťa zložil. SOKOL-2 ťa odtiahol do krytu.'; dk.classList.add('on'); }
  }
  function showCheckpoint(text) {
    const elCp = $('#cpToast');
    if (!elCp) return;
    elCp.textContent = text;
    elCp.classList.add('on');
    clearTimeout(L.cpTimer);
    L.cpTimer = setTimeout(() => elCp.classList.remove('on'), 3200);
  }
  function comeRound(dt) {
    const was = L.out; L.out = Math.max(0, L.out - dt);
    if (was > 1.5 && L.out <= 1.5) {
      const cp = L.checkpointPos ?? START;
      const back = openSpot(cp.x, cp.z, 6);
      player.pos.set(back[0], 0, back[1]);
      player.pos.y = groundHeightAt(player.pos.x, player.pos.z, 1); player.vel.set(0, 0, 0);
      for (const e of L.extras) {
        const sp = openSpot(back[0] + e.q.side * 1.4, back[1] - 1.2, 5);
        e.o.pos.set(sp[0], groundHeightAt(sp[0], sp[1], 1), sp[1]); e.o.vel.set(0, 0, 0); e.ai.path = null;
      }
      L.health = 100; L.gas = Math.max(L.gas, 2);
      radio('SOKOL-2', 'Si v poriadku? Držíme záchytný bod, ideme znova!');
    }
    if (was > 0.5 && L.out <= 0.5) $('#dark')?.classList.remove('on');
  }

  function done(k) {
    if (L.done.has(k)) return;
    L.done.add(k);
    document.querySelector(`[data-obj="${k}"]`)?.classList.add('done');
    sfx.sectorClear();
  }

  function finishMission() {
    if (L.won) return;
    L.won = true;
    setTension(0.15);
    // Symmetrical tactical perimeter formation flanking the Block C entrance facing out into the courtyard
    const S3 = sectors[sectors.length - 1];
    for (const e of L.extras) {
      const f = openSpot(S3.pos.x + e.q.side * 2.4, S3.pos.z - 1.2, 4);
      e.finalAimAt = V(S3.pos.x + e.q.side * 4.2, 1.35, S3.pos.z - 11.5);
      e.coverBurst = 0; e.target = null;
      e.ai.mode = 'goto'; e.ai.goal.set(f[0], 0, f[1]); e.ai.path = null; e.ai.repath = 0;
      e.ai.coverAt = e.finalAimAt;
    }
    setTimeout(() => radio('VELÍN', 'Rozumiem, SOKOL-1. Nádvorie je naše. Zostáva strecha Hradu, sú tam rukojemníci.'), 2000);
    try {
      const prog = JSON.parse(localStorage.getItem('leopoldov_progress') || '{}');
      localStorage.setItem('leopoldov_progress', JSON.stringify({ ...prog, boiler: true }));
    } catch { /* private mode */ }
    const bt = Math.round(L.t), mm = Math.floor(bt / 60), ss = String(bt % 60).padStart(2, '0');
    const verdict = L.stoneHits === 0 && bt <= 150 ? 'Čistý zásah bez zranení'
      : L.stoneHits <= 2 && bt <= 240 ? 'Koordinovaný postup'
      : 'Tvrdý zásah';
    const b = $('#banner');
    if (b) {
      b.innerHTML = `<b>Nádvorie je vaše</b><span>Všetky 3 sektory zabezpečené ${casualties.list.length ? 'bez mŕtvych' : 'bez krviprelievania'}</span><em class="geval">Hodnotenie: ${verdict}</em><em class="gstats">Čas ${mm}:${ss} · Plyn ${L.gasUsed}× · Zásahy kameňom ${L.stoneHits}</em><a class="next-btn" href="level-strecha.html">Pokračovať: Strecha Hradu →</a><a class="next-btn alt" href="./">Výber kapitol</a>`;
    }
    setTimeout(() => { if (b) b.hidden = false; if (document.pointerLockElement) document.exitPointerLock?.(); }, 2800);
  }

  const squadAll = [player, ...L.extras.map((e) => e.o)];
  function updateSectorsAndInmates(dt) {
    for (const m of crowd) if (!m.boilerInit) adopt(m);
    const S = sectors[L.sectorIdx];
    const distP = Math.hypot(player.pos.x - S.pos.x, player.pos.z - S.pos.z);
    if (!S.announced && distP < 17) {
      S.announced = true;
      radio(S.enterCall[0], S.enterCall[1]);
    }
    if (!L.won && distP > 19) {
      L.navNudge = (L.navNudge || 0) + dt;
      if (L.navNudge > 20) {
        L.navNudge = 0;
        radio('SOKOL-2', `Veliteľ, ďalší cieľ je ${S.name} — sleduj dymový bod a značku na kompase.`);
      }
    } else L.navNudge = 0;
    for (const m of crowd) {
      m.forceLod = m.sectorIdx === L.sectorIdx ? 0 : 3;
      const gassed = inGas(m.pos);
      m.gassed = gassed;
      if (gassed && Math.random() < dt * 0.65) sfx.cough(m.pos);
      if (m.pacified) { m.calm = 0; continue; }
      const active = m.sectorIdx === L.sectorIdx;
      if (gassed) {
        m.morale -= dt * (isHard() ? 0.65 : 0.85);
        m.calm = 0;
        if (cans[0]) m.threatFrom.copy(cans[0].m.position);
        if (m.morale <= 0) { pacifyInmate(m, 'gas'); continue; }
      }
      if (!active) continue;
      const who = squadAll.reduce((a, o) => (o.pos.distanceToSquared(m.pos) < a.pos.distanceToSquared(m.pos) ? o : a));
      const dw = who.pos.distanceTo(m.pos);
      const aimed = g.rifleOn(m) && Math.hypot(player.pos.x - m.pos.x, player.pos.z - m.pos.z) < 18;
      // Morale erodes cleanly from aiming, squad cover, or steady close tactical presence (completable even with 0 gas)
      if (aimed || m.debugThreat) m.morale -= dt * (isHard() ? 0.36 : 0.52);
      else if (dw < 8.5) m.morale -= dt * (isHard() ? 0.11 : 0.16);
      if (dw < 15 && (m.state === 'pause' || m.state === 'walk')) {
        m.threatFrom.copy(who.pos);
        if (Math.random() < dt * (isHard() ? 0.65 : 0.42)) { m.calm = 0; m.foe = who; m.react(); }
      }
      if (['prone', 'hands', 'cower', 'beg'].includes(m.state) && dw < 14) { pacifyInmate(m, 'cover'); continue; }
      // Prevent soft-lock if a broken rebel flees far outside the sector
      if (Math.hypot(m.pos.x - S.pos.x, m.pos.z - S.pos.z) > 19 && m.morale < 0.55) { pacifyInmate(m, 'dispersed'); continue; }
      if (m.morale <= 0) { pacifyInmate(m, 'morale'); continue; }
    }
    // Check sector completion (safe against partial crowd loads)
    const needNow = S.members.length ? Math.min(S.need, S.members.length) : S.need;
    if (!L.won && S.members.length > 0 && S.pac >= needNow && allSafe()) {
      for (const m of S.members) if (!m.pacified) pacifyInmate(m, 'clear');
      done(S.key);
      radio(S.clearCall[0], S.clearCall[1]);
      L.secHoldT = 3.2; L.navNudge = 0;
      if (L.sectorIdx < sectors.length - 1) {
        const cpF = openSpot(S.pos.x, S.pos.z, 5);
        L.checkpointPos = V(cpF[0], groundHeightAt(cpF[0], cpF[1], 0), cpF[1]);
        L.health = 100; L.sinceHit = 99;
        showCheckpoint(`Záchytný bod · Sektor ${L.sectorIdx + 1} zabezpečený`);
        L.sectorIdx++;
        L.phase = sectors[L.sectorIdx].key;
        L.gas = Math.min(4, L.gas + 1);
      } else {
        finishMission();
      }
    }
    // Sector 2 distant stone/wood lobs toward the advancing squad (fair whistle + landing cue)
    if (!L.won && L.sectorIdx === 1 && distP < 24 && distP > 5) {
      L.lobT -= dt;
      if (L.lobT <= 0) {
        L.lobT = (isHard() ? 4.0 : 5.6) + rnd() * (isHard() ? 2.5 : 3.0);
        const throwers = S.members.filter((m) => !m.pacified && !m.gassed && Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z) > 6);
        const src = throwers[Math.floor(rnd() * throwers.length)];
        if (src) launchLob(src.pos, player.pos);
      }
    }
    L.yellT -= dt;
    if (L.yellT <= 0 && !L.won && distP < 22) {
      L.yellT = 8 + Math.random() * 7;
      const rem = S.members.filter((m) => !m.pacified);
      const who = rem[Math.floor(Math.random() * rem.length)];
      if (who) crowdEvents.shout(who, YELLS[Math.floor(Math.random() * YELLS.length)]);
    }
  }

  function updateSquad(dt, ctx) {
    const S = sectors[L.sectorIdx];
    L.secHoldT = Math.max(0, (L.secHoldT || 0) - dt);
    const reloading = player.reload > 0;
    if (reloading && !L.wasReloading && !L.won && Math.hypot(player.pos.x - S.pos.x, player.pos.z - S.pos.z) < 22 && L.t - (L.lastReloadCover ?? -99) > 14) {
      const avail = L.extras.filter((e) => e.stun <= 0 && e.o.reload <= 0 && e.o.ammo > 0)
        .sort((a, b) => a.o.pos.distanceToSquared(player.pos) - b.o.pos.distanceToSquared(player.pos))[0];
      if (avail) {
        L.lastReloadCover = L.t;
        avail.coverBurst = 2;
        radio(avail.q.name, rnd() < 0.5 ? 'Kryjem ťa, prebíjaj!' : 'Prebíjaj, mám ich na muške!');
      }
    }
    L.wasReloading = reloading;
    for (const e of L.extras) {
      const { o, ai } = e;
      e.stun = Math.max(0, e.stun - dt);
      const manual = ai.mode === 'hold' || ai.mode === 'goto';
      if (L.won && e.finalAimAt) {
        ai.coverAt = e.finalAimAt;
      } else if (!manual && !L.won) {
        const rem = S.members.filter((m) => !m.pacified && Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z) < 22);
        if (!e.target || e.target.pacified || !rem.includes(e.target)) {
          e.target = rem.find((m) => !L.extras.some((x) => x !== e && x.target === m)) ?? rem[0] ?? null;
        }
        if (L.secHoldT > 0) {
          // Brief perimeter cover sweep right after clearing a sector
          ai.coverAt = _v.set(S.pos.x + e.q.side * 4, 1.3, S.pos.z).clone();
        } else if (e.target && Math.hypot(player.pos.x - S.pos.x, player.pos.z - S.pos.z) < 18) {
          ai.coverAt = e.target.chest(e.chestV ??= V(0, 0, 0));
          e.target.debugThreat = o.pos;
        } else {
          ai.coverAt = null;
        }
      }
      // Cover fire burst while player is reloading: warning shot above closest rebel holds morale in check
      if (e.coverBurst > 0 && e.stun <= 0 && o.reload <= 0 && o.ammo > 0 && o.cooldown <= 0) {
        const aimT = e.target ? e.target.chest(_v2) : _v2.set(S.pos.x, 2.2, S.pos.z);
        aimT.y += 1.25;
        ai.coverAt = aimT.clone();
        if (o.aim > 0.72) {
          if (manInLine(o.rifle.position, _v.subVectors(aimT, o.rifle.position).normalize(), 40, 0.5)) { e.coverBurst = 0; continue; }
          const shot = o.fire(ctx.now, 0.024);
          g.shoot?.(o, shot);
          e.coverBurst--;
          o.cooldown = e.coverBurst > 0 ? 0.14 : 0.45;
          for (const m of S.members) if (!m.pacified && m.pos.distanceTo(o.pos) < 18) m.morale -= 0.12;
        }
      }
      if (e.i > 0) ai.update(dt, ctx.now, { ...ctx.ai, playerFiring: false });
    }
  }

  L.start = () => {
    state.camYaw = player.yaw - Math.PI; state.camPitch = -0.08;
    radio('VELÍN', 'SOKOL-1, hlásim výstup pri kotolni. Zabezpečte okolie kotolne, stred nádvoria a vstup do Bloku C.');
    setTimeout(() => radio('SOKOL-2', 'OT-64 je po pravej ruke, postupujeme ku kotolni! Použi plyn T alebo varovnú paľbu.'), 3000);
  };

  L.key = (code) => {
    if (code === 'KeyT') {
      if (L.gas <= 0 || L.out > 0) {
        sfx.dry();
        if (L.gas <= 0 && L.out <= 0 && L.t - (L.lastNoGas ?? -99) > 6) { L.lastNoGas = L.t; radio('SOKOL-1', 'Nemám granát, počkám na doplnenie.'); }
        return true;
      }
      if (player.kicking() || player.move || player.reload > 0 || (player.throwT !== undefined && player.throwT < 0.95)) return true;
      const aim = player.aimPoint.clone(), win = windowAt(aim);
      const can = new THREE.Mesh(canGeo, canMat);
      if (!player.toss(can, (hand) => {
        state.punch = Math.max(state.punch || 0, 0.35);
        const from = hand ?? V(player.pos.x, player.pos.y + 1.65, player.pos.z);
        const d = _v.subVectors(aim, from), dist = Math.hypot(d.x, d.z);
        const dir = V(d.x, 0, d.z).normalize();
        throwCan(from, dir, clamp(dist / 0.95, 4, 14), can, win && lobTo(from, win));
      })) { can.removeFromParent(); return true; }
      L.gas--; L.gasUsed++;
      radio('SOKOL-1', 'Plyn!'); sfx.clack(1.2);
      return true;
    }
    if (code === 'KeyF' || code === 'KeyG') {
      if (code === 'KeyF') {
        const hold = g.ai.mode !== 'hold' && g.ai.mode !== 'goto';
        for (const e of L.extras) { e.ai.mode = hold ? 'hold' : 'follow'; e.ai.path = null; e.ai.coverAt = null; e.ai.goal.copy(e.o.pos); }
        player.signal?.(hold ? 'halt' : 'move');
        radio('SOKOL-2', hold ? 'Rozumiem, držíme pozíciu.' : 'Rozumiem, pokračujeme.');
      } else {
        const f = nearestFree(player.aimPoint.x, player.aimPoint.z, 10);
        if (f) {
          for (const e of L.extras) {
            const s = nearestFree(f[0] + e.q.side * 1.1, f[1] + e.i * 0.9, 6) ?? f;
            e.ai.mode = 'goto'; e.ai.goal.set(s[0], 0, s[1]); e.ai.path = null; e.ai.repath = 0; e.ai.coverAt = null;
          }
          player.signal?.('move'); radio('SOKOL-2', 'Rozumiem, presúvame sa.'); g.ping?.(g.ai.goal);
        }
      }
      return true;
    }
    return false;
  };

  L.prompt = () => {
    if (L.won) return null;
    const S = sectors[L.sectorIdx];
    const d = Math.hypot(player.pos.x - S.pos.x, player.pos.z - S.pos.z);
    if (d < 12 && L.gas > 0 && !cans.length) return `T hodiť slzný granát · ${S.name}`;
    return null;
  };

  L.objectivePos = () => sectors[L.sectorIdx].pos;

  L.update = (dt, now, aiCtx) => {
    dt = Math.min(dt, 0.05);
    L.t += dt; L.sinceHit += dt;
    if (L.out > 0) comeRound(dt);
    const regDelay = isHard() ? 4.2 : 3.5;
    if (L.sinceHit > regDelay && L.out <= 0) {
      const ramp = clamp((L.sinceHit - regDelay) / 1.5, 0, 1);
      L.health = Math.min(100, L.health + dt * (isHard() ? 7.5 : 10.5) * ramp);
    }
    const playerGassed = inGas(player.pos);
    state.gasExposure = damp(state.gasExposure || 0, playerGassed ? 1 : 0, playerGassed ? 4 : 2.2, dt);
    if (playerGassed && L.health > 15) {
      L.health = Math.max(15, L.health - dt * 6); L.sinceHit = Math.max(1, L.sinceHit - dt);
      if (Math.random() < dt * 0.7) sfx.cough(player.pos);
      state.camYaw += Math.sin(L.t * 13) * 0.12 * dt; L.flash = Math.max(L.flash || 0, 0.22);
    }
    L.gasT += dt; if (L.gas < 4 && L.gasT > (L.gas === 0 ? 22 : 28)) { L.gasT = 0; L.gas++; } if (L.gas >= 4) L.gasT = 0;
    updateSquad(dt, { now, ai: aiCtx });
    updateSectorsAndInmates(dt);
    const tens = L.won ? 0.15 : [0.40, 0.65, 0.88][L.sectorIdx] ?? 0.65;
    setTension(tens);
    hudTick(dt);
  };

  L.late = (dt) => {
    for (const e of L.extras) {
      const d = e.o.pos.distanceTo(camera.position);
      officerDetail(e.o, Math.max(d, 5.5));
      e.o.setShadow(e.o.root.visible && d < 18);
      if (e.i > 0) { e.o.animate(dt); e.o.pose(dt); e.o.tickWeapon(dt); }
    }
  };

  L.ambient = (dt) => {
    updateCans(dt);
    updateLobs(dt);
    const S = sectors[L.sectorIdx];
    const gy = groundHeightAt(S.pos.x, S.pos.z, 0);
    sectorLight.position.set(S.pos.x, gy + 1.6, S.pos.z);
    sectorLight.intensity = L.won ? 0 : 3.6 + 1.4 * Math.sin(L.t * 3.8);
    // Subtle orienting smoke column at the active sector + boiler steam near Sector 1
    L.steamT -= dt;
    if (L.steamT <= 0) {
      L.steamT = 0.42;
      if (!L.won) puff(_v.set(S.pos.x + (rnd() - 0.5) * 1.4, gy + 0.35, S.pos.z + (rnd() - 0.5) * 1.4), _v2.set(0.18, 1.05, 0.12), '#d6c2a5', 0.42, 2.0, 3.2, 0.2);
      if (L.sectorIdx !== 0) puff(_v.set(sectors[0].pos.x - 2 + (rnd() - 0.5) * 3, 0.4, sectors[0].pos.z - 2 + (rnd() - 0.5) * 3), _v2.set(0.25, 0.9, 0.15), '#c9c2b6', 0.45, 2.2, 3.4, 0.16);
    }
  };

  L.idle = (dt) => {
    for (const m of crowd) if (!m.boilerInit) adopt(m);
    for (const e of L.extras) if (e.i > 0) {
      const o = e.o;
      o.aimPoint.set(o.pos.x + Math.sin(o.yaw) * 10, 1.3, o.pos.z + Math.cos(o.yaw) * 10);
      o.aimDir.set(Math.sin(o.yaw), 0, Math.cos(o.yaw));
    }
    L.late(dt);
  };

  const el = {
    label: $('#sgLabel'), pct: $('#sgPct'), bar: $('#sgBar'),
    hp: $('#sgHp'), hpBar: $('#sgHp u'), gas: $('#sgGas'),
    cov: $('#sgCov'), eff: $('#sgEff'), hurt: $('#hurt'),
  };
  const mk = { el: $('#objMark'), label: $('#objMark span'), dist: $('#objMark b') };

  function hudTick(dt) {
    L.flash = damp(L.flash || 0, 0, 3.2, dt); if (L.flash < 0.005) L.flash = 0;
    if (el.hurt) el.hurt.style.opacity = clamp(L.flash * 0.8 + (1 - L.health / 100) * 0.55, 0, 1).toFixed(2);
    if (el.hpBar) el.hpBar.style.width = Math.max(0, L.health).toFixed(0) + '%';
    if (el.hp) el.hp.classList.toggle('low', L.health < 35);
    if (el.gas) el.gas.textContent = `Plyn [T] ${L.gas}`;
    const gasOn = cans.some((c) => c.lit && c.r > 0.5);
    if (el.eff) { el.eff.textContent = gasOn ? 'Plyn pôsobí' : ''; el.eff.className = gasOn ? 'gas' : ''; }
    const S = sectors[L.sectorIdx];
    if (el.label) el.label.textContent = L.won ? 'Všetky sektory čisté' : `Sektor ${L.sectorIdx + 1} · ${S.short}`;
    if (el.pct) el.pct.textContent = `${Math.min(S.pac, S.need)} / ${S.need}`;
    if (el.bar) el.bar.style.width = `${clamp(S.pac / S.need, 0, 1) * 100}%`;
    for (const sec of sectors) {
      const oEl = $(`#o_${sec.key}`);
      if (oEl) oEl.textContent = `${Math.min(sec.pac, sec.need)}/${sec.need}`;
    }
    L.extras.forEach((e, i) => { if (statusEls[i]) statusEls[i].textContent = e.stun > 0 ? 'Zasiahnutý' : e.ai.status; });
    if (mk.el) {
      const dist = Math.hypot(S.pos.x - player.pos.x, S.pos.z - player.pos.z);
      const v = _v.set(S.pos.x, 1.8, S.pos.z).project(camera);
      const show = !L.won && dist > 6 && v.z < 1 && Math.abs(v.x) < 1.08 && Math.abs(v.y) < 1.08 && state.running;
      mk.el.style.opacity = show ? 1 : 0;
      if (show) {
        mk.el.style.transform = `translate(calc(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(0)}px - 50%), ${((-v.y * 0.5 + 0.5) * innerHeight - 30).toFixed(0)}px)`;
        if (mk.label) mk.label.textContent = S.short;
        if (mk.dist) mk.dist.textContent = `${Math.round(dist)} m`;
      }
    }
  }

  return L;
}

export const createBoilerLevel = setupBoiler;
export { CSS as LEVEL_CSS, cans, throwCan, updateCans, canGeo, canMat };      // shared with level_vpad.js
