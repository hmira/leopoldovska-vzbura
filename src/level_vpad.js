// Leopoldovská vzbura — „Vpád do Hradu“ (/?level=vpad): the unit storms a four-storey block the inmates are running through.
//   yard → the barricaded way in → ground floor, a barricade across the corridor → up the west stairs → a burning room bars
//   the first floor: call the fire engine, hold the corridor while it puts the fire out → the barricaded common room with
//   the ping-pong table is the only way round → east stairs → cells, another barricade → west stairs → the last dormitory.
// Nobody is killed: men give up when they are covered, gassed or cornered; what counts is how many are safely detained.
// Building: vpad_build.js, its light and smoke: vpad_light.js, walking on several floors: nav3.js.
import { casualties } from './wounded.js';
import { allSafe } from './casualty.js';
import { canvasTex, THREE, $, scene, camera, reflection, shadowCache, clamp, damp, CFG, eyes, UP } from './core.js';
import { officerDetail } from './lod.js';
import { findPath, nearestFree, isFree, groundHeightAt, spaceFree, setNav3, world, collidersNear, toLocal } from './world.js';
import { Officer } from './officer.js';
import { PartnerAI } from './partner.js';
import { dress, KITS } from './squad_gear.js';
import { crowd, crowdEvents, crowdPerf, loadCrowd } from './crowd.js';
import { autoOpen, setPartOpen, dropPart } from './doors.js';
import { puff } from './fx.js';
import { sfx, setTension } from './audio.js';
import { windowAt, lobTo } from './panes.js';
import { LEVEL_CSS, cans, throwCan, updateCans, canGeo, canMat } from './level_boiler.js';
import { Nav3 } from './nav3.js';
import { patchLightShaders, bakeLight, loadLight, lightKey, dumpLight, VL, FY } from './vpad_light.js';
import { build, barricade, burst, planBarricades, updateBuild, clearLoose, setBlocked, B, ZC0, ZC1 } from './vpad_build.js';
import { Blaze, FIRE } from './vpad_fire.js';
import { FireTruck, loadFireTruck } from './vpad_truck.js';
import { updateYard } from './vpad_yard.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), _v = V(), _v2 = V();
const ZM = (ZC0 + ZC1) / 2, storeyOf = (y) => clamp(Math.floor((y + 0.6) / 3.5), 0, 3);
const SQUAD = [{ name: 'SOKOL-2', kit: 'spojar', role: 'Spojár', back: 1.5, lat: 0.8, side: -1 }, { name: 'SOKOL-3', kit: 'para', role: 'Výsadkár', back: 2.7, lat: 0.6, side: 1 }];
const STEPS = [
  { key: 'in', name: 'Vylom zabarikádovaný vchod' },
  { key: 'ground', name: 'Prízemie: prebi sa k schodisku' },
  { key: 'fire', name: '1. poschodie: počkaj, kým hasiči uhasia požiar' },
  { key: 'room', name: 'Dostaň sa cez spoločenskú miestnosť' },
  { key: 'cells', name: '2. poschodie: cely a barikáda' },
  { key: 'last', name: '3. poschodie: posledná izba' },
];
// where the men are: group → storey, spots, how they act once the unit comes near
const GROUPS = [
  { s: 0, at: [[-3.2, -85.2], [-5, -84.9], [-8, -89], [-1.5, -88.2]], flee: true },
  { s: 1, at: [[-9, -89], [-2.2, -88.6], [-6.4, -80.6]] },
  { s: 1, at: [[9.6, -80.4], [11, -79.3], [14.2, -79.2], [15.6, -81.2], [16.1, -79.6]] },
  { s: 2, at: [[12.5, -85.2], [3.2, -85.3], [-3, -85.1], [-8, -85.3]], flee: true },
  { s: 3, at: [[13.2, -88.6], [15.2, -88.3], [17.4, -88.5], [19.3, -88.4]] },
];
const YELLS = ['Sú vo vnútri! Hore, hore!', 'Zatarasujte dvere!', 'Nedáme sa!', 'Amnestiu pre všetkých!', 'Pozor, idú po chodbe!', 'Horí! Pustite nás odtiaľto!'];

/* ───────────── The page ───────────── */
const CSS = `
.vpend .hud > *:not(#banner):not(#radio) { opacity: 0 !important; transition: opacity .6s; } .vpend #banner { top: auto; bottom: 7%; }
#siege #fireBar { display: none; } #siege.fire #fireBar { display: grid; }
.obj li:not(.now) { display: none; } .obj h2 i { float: right; font-style: normal; opacity: .6; } #fireBar u { background: #ff7a2e !important; }
#siege .meta .smoke { color: #ffb27a; }
#marker.edge { display: none; }          /* indoors the partner is mostly behind; the compass shows him, the tag would sit on the title */
`;
export function prepareVpadPage() {
  patchLightShaders();
  document.head.append(Object.assign(document.createElement('style'), { textContent: LEVEL_CSS + CSS }));
  document.body.classList.add('level'); document.title = 'Leopoldovská vzbura · Vpád do budovy';
  const set = (q, t) => { const e = $(q); if (e) e.textContent = t; };
  set('.op .sub', 'Vpád do budovy · 19:00'); set('.obj h2', 'Postup'); set('.eyebrow', 'Leopoldov · Kapitola 8 · Vpád'); set('.tag', 'Vpád do budovy · 4 podlažia');
  $('#nextLevel')?.remove();                    // the campaign ends here
  const ol = $('.obj ol'); if (ol) ol.innerHTML = STEPS.map((s) => `<li data-obj="${s.key}">${s.name}</li>`).join('');
  const st = $('.stats'); if (st) st.style.display = 'none';
  set('#briefText', '28. marca 1990, sedem hodín večer. Hrad je dobytý, poslední vzbúrenci ustúpili do štvorpodlažnej budovy a zatarasili sa nábytkom. So SOKOL-2 a SOKOL-3 prejdi poschodie po poschodí. Zamknuté dvere vykopni a barikády rozober (X). Na prvom poschodí horí: cez oheň neprejdeš, privolaj hasičov (E) a drž chodbu, kým ho neuhasia. Väzňov zadrž bez krviprelievania. Stačí na nich mieriť, varovne vystreliť alebo použiť plyn (T).');
  const ks = $('.keys');
  if (ks) ks.innerHTML = `<dt><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd></dt><dd>Chôdza · <kbd>Shift</kbd> beh · <kbd>Medzerník</kbd> skok</dd>
    <dt><kbd>X</kbd></dt><dd>Kopnúť: dvere, barikáda</dd><dt><kbd>E</kbd></dt><dd>Otvoriť dvere · privolať hasičov</dd><dt><kbd>T</kbd></dt><dd>Hodiť slzný granát</dd>
    <dt><kbd>ĽTM</kbd> <kbd>PTM</kbd></dt><dd>Varovná paľba · mierenie</dd><dt><kbd>F</kbd> <kbd>G</kbd></dt><dd>Tím: stoj / pokračujte · presun na cieľ</dd>
    <dt><kbd>V</kbd> <kbd>K</kbd> <kbd>H</kbd></dt><dd>Pohľad zhora · hrudná kamera · skryť HUD</dd><dt><kbd>C</kbd> <kbd>R</kbd> <kbd>Q</kbd> <kbd>Esc</kbd></dt><dd>Podrep · prebitie · druhé rameno · pauza</dd>`;
  const s = document.createElement('div'); s.id = 'siege'; s.className = 'panel';
  s.innerHTML = '<div class="row"><span id="vpLabel">Pred budovou</span><b id="vpPct">0 / 20</b><i><u id="vpBar"></u></i></div><div class="row" id="fireBar"><span id="vpFireL">Požiar</span><b id="vpFireT"></b><i><u></u></i></div><div class="row hp" id="sgHp"><span>Ty</span><b id="sgGas">Plyn [T] 4</b><i><u></u></i></div><div class="meta"><span id="sgCov"></span><span id="sgEff"></span></div>';
  $('.hud')?.append(s, Object.assign(document.createElement('div'), { id: 'objMark', innerHTML: '<i></i><span></span><b></b>' }), Object.assign(document.createElement('div'), { id: 'cpToast' }));
  document.body.append(Object.assign(document.createElement('div'), { id: 'hurt' }), Object.assign(document.createElement('div'), { id: 'dark' }));
  const c = $('.cmds'); if (c) c.innerHTML = '<kbd>F</kbd> stoj / za mnou <kbd>G</kbd> presun <kbd>T</kbd> plyn <kbd>X</kbd> kopnúť';
}

/* ───────────── Setup ───────────── */
export function setupVpad(g) {
  const { state, player, radio } = g, hard = () => state.difficulty === 'hard';
  const L = { phase: 'in', health: 100, sinceHit: 99, out: 0, gas: 4, gasUsed: 0, gasT: 0, hits: 0, t: 0, done: new Set(), extras: [], men: [], won: false, flash: 0, yellT: 6, fireState: 'burning', fireT: 0, said: new Set(), inside: 0, st: 0, noCrowd: false };
  reflection.every = 4; shadowCache.every = 3; crowdPerf.maxShadows = 2; CFG.walk = 2.4; CFG.run = 5.0;
  let nav = null, fire = null, truck = null;
  const bars = {};

  const START = V(3.6, 0, -67.5); START.y = groundHeightAt(START.x, START.z, 0);
  const place = (o, x, y, z) => { o.pos.set(x, 0, z); o.pos.y = groundHeightAt(x, z, y); o.visY = o.pos.y; o.vel.set(0, 0, 0); };
  place(player, START.x, 0.3, START.z); player.yaw = Math.PI; L.cp = START.clone();
  for (const [i, q] of SQUAD.entries()) {
    const o = i === 0 ? g.partner : new Officer({ name: q.name, variant: 'partner', pos: V(), yaw: Math.PI }); dress(o, KITS[q.kit]); o.setShadow(true);
    const ai = i === 0 ? g.ai : new PartnerAI(o, player); Object.assign(ai, { back: q.back, lat: q.lat, side: q.side, mayShoot: true }); ai.say = (t) => { if (i === 0) radio(q.name, t); };
    place(o, START.x + (i ? 1.7 : -1.5), 0.3, START.z + 1.2 + i * 0.5); o.yaw = Math.PI; o.onStep ??= (w, hs) => sfx.step(w.pos, false, hs > 3 ? 1.3 : 1);
    L.extras.push({ o, ai, q, i, stun: 0, target: null });
  }
  $('#sq2')?.remove(); $('#sq1')?.insertAdjacentHTML('afterend', L.extras.map((e) => `<div class="sq panel" id="sg${e.i}"><b>${e.q.name}</b><span>${e.q.role}</span><em></em></div>`).join(''));
  const statusEls = L.extras.map((e) => $(`#sg${e.i} em`));

  const say = (id, who, text, delay = 0) => { if (id && L.said.has(id)) return; if (id) L.said.add(id); if (delay) setTimeout(() => radio(who, text), delay); else radio(who, text); };
  const done = (k) => { if (L.done.has(k)) return; L.done.add(k); document.querySelector(`[data-obj="${k}"]`)?.classList.add('done'); sfx.sectorClear(); };
  const toast = (t) => { const e = $('#cpToast'); if (!e) return; e.textContent = t; e.classList.add('on'); clearTimeout(L.cpTimer); L.cpTimer = setTimeout(() => e.classList.remove('on'), 3200); };
  const checkpoint = (x, s, z, text) => { L.cp = V(x, FY(s), z); L.health = 100; L.gas = Math.min(4, L.gas + 1); toast(text); };
  const go = (phase) => { L.phase = phase; for (const li of document.querySelectorAll('.obj li')) li.classList.toggle('now', li.dataset.obj === phase); const h = $('.obj h2'); if (h) h.innerHTML = `Postup <i>${STEPS.findIndex((s) => s.key === phase) + 1} / ${STEPS.length}</i>`; };

  /* ── barricades ── */
  function barricades() {
    const W2 = Math.PI / 2, N = V(0, 0, 1), X = V(1, 0, 0);
    bars.in = barricade({ id: 'in', s: 0, nrm: N, hp: 7.5, box: [2.55, 0, -78.45, 4.45, 2.3, -77.95], text: 'X rozobrať barikádu vo vchode',
      items: [['wardrobe', 3.05, 0, -78.35, 0.06], ['locker', 3.98, 0, -78.3, -0.1], ['table', 3.5, 0.75, -78.02, 0, W2, 0], ['bench', 3.5, 1.35, -77.98, 0.04, 0, 0.12], ['chair', 3.2, 0.1, -77.98, 0.5, 0, 0.3], ['chair_wood', 4.0, 0.55, -78.0, -0.4, 0.2, 2.6]],
      onOpen: () => { done('in'); go('ground'); checkpoint(3.6, 0, -80.3, 'Záchytný bod · Vchod'); say('open', 'SOKOL-1', 'Vchod je voľný! Dnu, dnu, dnu!'); say('run0', 'SOKOL-2', 'Utekajú chodbou doľava, k schodisku!', 2600); } });
    bars.g = barricade({ id: 'g', s: 0, nrm: X, hp: 7.5, box: [-0.7, 0, -86.37, 0.5, 1.75, -84.13],
      items: [['wardrobe', -0.2, 0.3, -85.95, 0.2, 0, W2 * 0.96], ['table', 0.1, 0.02, -84.75, W2, 0, 0], ['table', 0.15, 1.16, -84.8, W2 + 0.1, Math.PI, 0], ['chair', 0.0, 0.78, -84.5, 0.8, 0, 2.7], ['chair_wood', 0.3, 0.76, -85.2, 2.2, 0.3, 0], ['bench', -0.3, 0.95, -85.6, 0.1, 0.1, 0], ['chair', 0.35, 0.0, -85.55, 1.9, 0, 0.2], ['sideboard', -0.35, 0, -84.75, W2]],
      onOpen: () => { say('g', 'SOKOL-3', 'Barikáda dole! Schodisko je na konci chodby.'); flee(0); } });
    const fixed = (id, s, box, nrm, items, line) => (bars[id] = barricade({ id, s, nrm, box, items, fixed: true, hp: 99, onHit: () => { if (L.t - (L.fixT ?? -99) > 6) { L.fixT = L.t; radio('SOKOL-2', line); } } }));
    const wallOf = (x, dz = 1) => [['bunk', x, 0, -85.35, 0.05], ['wardrobe', x + 0.5, 0, -85.8, W2 + 0.1], ['locker', x + 0.45, 0, -84.75, W2 - 0.15], ['locker', x + 0.4, 0, -84.4, W2 + 0.05], ['table', x - 0.45, 0.8, -84.9, W2, 0, W2 * 0.9], ['chair', x - 0.55, 0, -84.5, 0.4, 0, 0.3], ['chair_wood', x - 0.5, 0.8, -85.7, 2, 0.4, 2.5], ['mattress', x - 0.15, 0.5, -85.3, 0.1, 0, W2 * 0.8 * dz]];
    fixed('g2', 0, [10.1, 0, -86.37, 11.3, 2.2, -84.13], X, wallOf(10.7), 'Tadiaľto to nejde, tam je to zatarasené až po strop. Choďme k západnému schodisku.');
    fixed('s1', 1, [-12.75, 0, -83.3, -11.45, 2.2, -82.7], N, [['wardrobe', -12.4, 0, -83.0, 0.1], ['bunk', -11.85, 0.1, -82.4, 0.2, -0.3, 0.2], ['locker', -11.75, 0, -83.05, -0.1], ['table', -12.1, 0.75, -83.3, 0, W2, 0.1], ['chair', -11.7, 0, -83.45, 0.8, 0, 0.3]], 'Schody hore sú zavalené. Musíme cez chodbu na druhú stranu.');
    fixed('c1', 1, [13.6, 0, -86.37, 14.8, 2.2, -84.13], X, wallOf(14.2), 'Chodba je zavalená. Skúsme dvere do spoločenskej miestnosti.');
    fixed('s2', 2, [21.45, 0, -83.3, 22.75, 2.2, -82.7], N, [['wardrobe', 22.4, 0, -83.0, -0.1], ['locker', 21.75, 0, -83.05, 0.1], ['bunk', 21.9, 0.1, -82.4, -0.2, -0.3, -0.2], ['table', 22.1, 0.75, -83.3, 0, W2, -0.1]], 'Východné schodisko je zavalené, ideme cez cely.');
    bars.pp = barricade({ id: 'pp', s: 1, nrm: V(0, 0, -1), hp: 7.5, box: [8.95, 0, -83.6, 10.05, 1.8, -83.0], keep: [9.3, -83, 10.6, -79.6],      // (the way on goes between the leaning post and the wall: nothing may land there)
     
      items: [['sideboard', 9.5, 0, -83.45, 0.05], ['table', 9.45, 0.86, -83.3, 0.05], ['chair', 9.2, 0, -82.85, 0.4], ['chair_wood', 9.85, 0, -82.9, -0.5], ['chair', 9.6, 1.62, -83.3, 1.2, 0, 0.1], ['bench', 9.5, 1.0, -83.05, W2, 0, W2 * 0.7]],
      onOpen: () => { dropPart(B.doors.find((d) => d.leafId === 'pp')); say('pp', 'SOKOL-2', 'Sme dnu! Je tu tma a plno nábytku. Pozor za stolom!'); } });
    bars.c2 = barricade({ id: 'c2', s: 2, nrm: X, hp: 10, box: [6.6, 0, -86.37, 7.8, 1.8, -84.13],
      items: [['bunk', 7.2, 0, -85.9, 0.1], ['mattress', 7.6, 0.55, -85.0, 0.1, 0, -1.2], ['table', 7.35, 0, -84.75, W2], ['crate', 7.0, 0.76, -84.6, 1], ['locker', 7.55, 0, -86.05, W2 + 0.1], ['chair', 7.0, 1.18, -84.75, 1.3, 0, 0.2], ['chair_wood', 7.5, 0.76, -84.9, 2, 0.3, 2.6], ['locker', 6.9, 0.3, -84.6, 0, W2 * 0.9, 0.2], ['chair', 7.7, 0, -84.4, 1.2, 0, 0.3]],
      onOpen: () => { checkpoint(9, 2, -85.2, 'Záchytný bod · 2. poschodie'); say('c2', 'SOKOL-3', 'Prešli sme! Skontrolujte cely po stranách.'); flee(3); } });
    bars.last = barricade({ id: 'last', s: 3, nrm: V(0, 0, 1), hp: 10, box: [14.9, 0, -87.6, 16.1, 1.8, -86.9],
      items: [['wardrobe', 15.2, 0, -87.2, Math.PI], ['bunk', 15.7, 0, -88.1, W2 + 0.1], ['locker', 15.85, 0, -87.2, Math.PI], ['table', 15.4, 0.9, -87.5, 0.2, W2, 0], ['chair', 16.0, 0, -87.9, 0.4]],
      onOpen: () => { dropPart(B.doors.find((d) => d.leafId === 'last')); say('last', 'SOKOL-1', 'K zemi! Všetci k zemi, ruky za hlavu!'); } });
  }

  /* ── the men ── */
  const plan = GROUPS.flatMap((G, gi) => G.at.map(([x, z]) => ({ x, y: FY(G.s) + 0.1, z, gi })));
  let spawned = 0; const spawn = () => plan[spawned++] ?? plan[plan.length - 1];
  L.total = plan.length;
  function adopt(m) {
    const i = L.men.length; L.men.push(m); m.vp = true; m.gi = (plan[i] ?? plan[plan.length - 1]).gi; m.awake = false; m.pacified = false; m.morale = (hard() ? 2.1 : 1.6) + Math.random() * 0.6 + (m.gi === 4 ? 1.1 : 0); if (m.gi === 4 || (m.gi === 2 && i % 2 === 0) || (m.gi === 3 && i % 2)) m.p = { ...m.p, profile: 'thrower' }; m.roam = 1.6; m.act_ = { pos: m.pos, vel: V() };
    const near = m.shotNear.bind(m); m.shotNear = (d, from) => { if (m.pacified || !m.awake) return; m.morale -= d < 1.4 ? 0.42 : 0.24; m.threatFrom.copy(from); if (m.morale <= 0) pacify(m); else near(d, from); };
  }
  function pacify(m, gas) {
    if (m.pacified) return; m.pacified = true; m.foe = null; m.runTo = null; m.path = null; m.calm = 0; m.p = { ...m.p, profile: 'surrender' };
    if (m.rock) { m.rock.removeFromParent(); m.rock = null; }
    if (gas && m.play('CowerDown')) m.setState('cowerdown'); else m.goDown();
  }
  function runMan(m, x, s, z) {
    const f = nearestFree(x, z, 4, FY(s)); if (!f) return false; const p = findPath(m.pos.x, m.pos.z, f[0], f[1], m.pos.y, f[2]); if (!p) return false;
    m.path = p; m.home.set(f[0], f[2], f[1]); m.runTo = m.home.clone(); m.calm = 9; m.setState('run'); return true;
  }
  /** the ones still on their feet run: the ground floor up the west stairs, the cells to the far end and up */
  function flee(gi) {
    const to = gi === 0 ? [[-8.7, 1, -85.3], [-6, 1, -81.8], [-3, 1, -89.6], [-7.2, 1, -80.4]] : [[-9, 3, -85.2], [-1.5, 3, -85.4]]; let k = 0;
    for (const m of L.men) if (m.gi === gi && !m.pacified) { m.awake = true; const t = to[k++]; if (t && !runMan(m, ...t)) m.react('flee'); }
  }
  // is there anything between two points that hides a man: walls, shut doors, cupboards; not beds, tables and chairs
  const wallAt = (x, y, z, all) => { for (const c of collidersNear(x, z)) { if ((c.see && !all) || y <= c.minY || y >= c.maxY) continue; const [lx, lz] = toLocal(c, x, z); if (Math.abs(lx) < c.h.x && Math.abs(lz) < c.h.z) return true; } return false; };
  const los = (a, ay, b, by, all) => { const dx = b.x - a.x, dy = by - ay, dz = b.z - a.z, n = Math.ceil(Math.hypot(dx, dy, dz) / 0.12); for (let i = 1; i < n; i++) { const t = i / n; if (wallAt(a.x + dx * t, ay + dy * t, a.z + dz * t, all)) return false; } return true; };
  L.los = los;
  crowdEvents.deaf = (m, from) => Math.abs(m.pos.y + 1.2 - from.y) > 2.2 || !los(from, from.y, m.pos, m.pos.y + 1.3);
  crowdEvents.shout = (m, line) => { if (state.running && L.t - (L.lastYell ?? -99) > 4.5 && m.pos.distanceTo(player.pos) < 22) { L.lastYell = L.t; radio(m.nick.toUpperCase(), line); } };
  crowdEvents.down = () => { if (!state.running || L.t - (L.lastDown ?? -99) < 6) return; L.lastDown = L.t; radio('SOKOL-1', ['K zemi! Ruky za hlavu!', 'Ľahni si! Nehýb sa!', 'Dole, dole!'][Math.floor(Math.random() * 3)]); };
  crowdEvents.stepOver = true; crowdEvents.rockHit = null; crowdEvents.rockWall = (p) => sfx.tileConcrete(p);
  const hurt = (dmg, p, why) => {
    if (!state.running || L.out > 0) return; if (why === 'stone') { if (L.sinceHit < 0.35) return; L.hits++; state.shake = Math.min(1, state.shake + 0.65); sfx.thud(p); state.flashHit?.(p); }
    L.health = Math.max(0, L.health - dmg); L.sinceHit = 0; L.flash = 1; if (L.health > 0) return;
    L.out = 2.8; const dk = $('#dark'); if (dk) { dk.textContent = why === 'stone' ? 'Zložil ťa kameň. SOKOL-2 ťa odtiahol do krytu.' : 'Nadýchal si sa dymu. SOKOL-2 ťa vytiahol na vzduch.'; dk.classList.add('on'); }
  };
  crowdEvents.foes = [{ pos: player.pos, hit: (p) => hurt(hard() ? 14 : 10, p, 'stone') }, ...L.extras.map((e) => ({ pos: e.o.pos, reach: 0.35, hit: (p) => { sfx.thud(p); e.stun = 1.4; } }))];

  // a bed and a wall can squeeze a man out through a window, a falling barricade can shut him in between two lockers:
  // the first is put back where he last stood well, the second clambers over to the nearest spot with a way to his room
  function keepIn(m, dt) {
    const p = m.pos, S = m.slide;
    // out of sight he is moved in long steps: two stairs at once, and the flight below would become his floor
    if (!S && m.y0 !== undefined && m.y0 - p.y > 0.6) { const y = groundHeightAt(p.x, p.z, m.y0 + 0.75); if (Math.abs(y - m.y0) < 1.2) { p.y = y; L.stepped = (L.stepped ?? 0) + 1; } } m.y0 = p.y;
    if (S) { S.t += dt / S.T; const k = clamp(S.t, 0, 1), e = k * k * (3 - 2 * k); p.set(S.a.x + (S.b.x - S.a.x) * e, 0, S.a.z + (S.b.z - S.a.z) * e); p.y = S.a.y + (S.b.y - S.a.y) * e; if (k >= 1) { m.slide = null; m.stuck = 0; m.at_ = null; } return; }
    const out = p.x < -12.9 || p.x > 22.9 || p.z < -91.95 || p.z > -77.8;
    if (m.ok && (out || m.ok.y - p.y > 1.5)) { L.saved = (L.saved ?? 0) + 1; p.copy(m.ok); m.y0 = p.y; m.path = null; if (!m.pacified) { m.runTo = null; m.setState('pause'); m.wait = 0.5; } return; }
    if ((m.okT = (m.okT ?? Math.random() * 0.3) - dt) > 0) return; m.okT = 0.3;
    if (!out && isFree(p.x, p.z, p.y)) (m.ok ??= V()).copy(p);
    if (m.pacified || !['walk', 'run'].includes(m.state) || !m.at_ || m.at_.distanceTo(p) > 0.25) { m.stuck = 0; (m.at_ ??= V()).copy(p); return; }
    if ((m.stuck += 0.3) < 2) return; m.stuck = 0; let best = null, bd = 9;
    for (let r = 0.5; r <= 2.6 && !best; r += 0.35) for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r; if (!isFree(x, z, p.y) || wallBetween(p, x, z)) continue; const d = Math.hypot(x - m.home.x, z - m.home.z); if (d < bd && findPath(x, z, m.home.x, m.home.z, p.y, m.home.y)) { bd = d; best = V(x, p.y, z); } }
    if (best) { L.freed = (L.freed ?? 0) + 1; m.slide = { a: p.clone(), b: best, t: 0, T: 0.5 + p.distanceTo(best) * 0.35 }; m.path = null; }
  }
  const wallBetween = (p, x, z) => { const n = Math.ceil(Math.hypot(x - p.x, z - p.z) / 0.1); for (let i = 1; i <= n; i++) if (!spaceFree(p.x + (x - p.x) * i / n, p.z + (z - p.z) * i / n, p.y + 2.3, p.y + 2.5, 0.05)) return true; return false; };          // walls reach the ceiling, furniture does not
  function updateMen(dt) {
    for (const m of crowd) if (!m.vp) adopt(m);
    const ps = storeyOf(player.pos.y), team = [player, ...L.extras.map((e) => e.o)];
    for (const m of L.men) {
      keepIn(m, dt); const ms = storeyOf(m.pos.y); m.root.visible = L.inside > 0.5 ? Math.abs(ms - ps) <= (Math.abs(player.pos.x - 5) > 13.5 ? 1 : 0) : ms < 2;
      m.gassed = inGas(m.pos); if (m.gassed && Math.random() < dt * 0.65) sfx.cough(m.pos);
      if (m.pacified) { m.calm = 0; continue; }
      m.act_.vel.set(Math.sin(m.yaw) * m.speed, 0, Math.cos(m.yaw) * m.speed); autoOpen(m.act_, dt);
      if (m.runTo) { m.calm = 9; if (m.state !== 'run' || !m.path?.length) { m.runTo = null; m.setState('pause'); m.wait = 1; m.awake = false; m.p.profile === 'flee' && (m.p = { ...m.p, profile: 'cower' }); } else if (m.pos.distanceTo(player.pos) > 3) continue; else m.runTo = null; }
      if (m.gassed) { m.morale -= dt * (hard() ? 0.65 : 0.85); if (cans[0]) m.threatFrom.copy(cans[0].m.position); if (m.morale <= 0) { pacify(m, true); continue; } }
      if (Math.abs(m.pos.y - player.pos.y) > 2.3) { m.calm = Math.max(m.calm, 3); m.sees = false; continue; }          // by height, not by storey: on the stairs they meet half-way
      let who = null, dw = 99; for (const o of team) { const d = o.pos.distanceTo(m.pos); if (d < dw) { dw = d; who = o; } }
      m.losT = (m.losT ?? Math.random() * 0.4) - dt; if (m.losT <= 0) { m.losT = 0.35; m.sees = dw < 20 && los(who.pos, who.pos.y + 1.5, m.pos, m.pos.y + 1.4); }
      if (!m.sees) continue;
      if (!m.awake) { m.awake = true; if (Math.random() < 0.5) crowdEvents.shout(m, YELLS[Math.floor(Math.random() * YELLS.length)]); }
      if (m.state === 'flinch' && m.p.profile === 'flee' && m.t < dt * 1.5 && (m.jumps = (m.jumps ?? 0) + 1) > 2) m.p = { ...m.p, profile: 'cower' };          // nowhere left to run
      const aimed = g.rifleOn(m); m.threatFrom.copy(who.pos); m.foe = who;
      if (aimed || m.covered_) m.morale -= dt * (hard() ? 0.36 : 0.55); else if (dw < 7) m.morale -= dt * (hard() ? 0.05 : 0.09);
      if ((m.state === 'pause' || m.state === 'walk') && Math.random() < dt * 0.9) { m.calm = 0; m.react(); }
      if (m.morale <= 0 || (['prone', 'hands', 'cower', 'beg'].includes(m.state) && dw < 12)) pacify(m);
    }
    if (L.crowdIn && L.total !== L.men.length && L.men.length === crowd.length) L.total = L.men.length;          // a man whose model did not load is not counted
    L.held = L.men.reduce((n, m) => n + (m.pacified ? 1 : 0), 0);
    L.yellT -= dt;
    if (L.yellT <= 0 && L.inside > 0.5) { L.yellT = 9 + Math.random() * 8; const c = L.men.filter((m) => !m.pacified && m.pos.distanceTo(player.pos) < 16); if (c.length) crowdEvents.shout(c[Math.floor(Math.random() * c.length)], YELLS[Math.floor(Math.random() * YELLS.length)]); }
  }
  const inGas = (p) => cans.some((c) => c.r > 0.3 && Math.abs(p.y - c.m.position.y) < 2.2 && Math.hypot(p.x - c.m.position.x, p.z - c.m.position.z) < c.r);

  /* ── the squad ── */
  /** in a doorway they would stand in one another: the two mates step apart, to whichever side is free */
  function apart(dt) {
    const [a, b] = L.extras.map((e) => e.o); if (!a || !b || Math.abs(a.pos.y - b.pos.y) > 0.6) return; let dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z; const d = Math.hypot(dx, dz); if (d > 0.62) return;
    if (d < 0.05) { dx = Math.cos(a.yaw); dz = -Math.sin(a.yaw); } else { dx /= d; dz /= d; } const st = Math.min(1.1 * dt, 0.62 - d);
    for (const [o, f] of [[a, -1], [b, 1]]) for (const [x, z] of [[dx * f, dz * f], [dz, -dx], [-dz, dx]]) if (spaceFree(o.pos.x + x * (st + 0.08), o.pos.z + z * (st + 0.08), o.pos.y + 0.45, o.pos.y + 1.7, 0.2)) { o.pos.x += x * st * 0.6; o.pos.z += z * st * 0.6; break; }
  }
  function updateSquad(dt, ctx) {
    apart(dt);
    for (const m of L.men) m.covered_ = false;
    for (const e of L.extras) {
      const { o, ai } = e; e.stun = Math.max(0, e.stun - dt); if (e.i > 0) autoOpen(o, dt);
      if (ai.mode !== 'hold' && ai.mode !== 'goto') {
        const near = L.men.filter((m) => !m.pacified && m.sees && m.awake && Math.abs(m.pos.y - o.pos.y) < 2.3 && m.pos.distanceTo(o.pos) < 16);
        if (!near.includes(e.target)) e.target = near.find((m) => !L.extras.some((x) => x !== e && x.target === m)) ?? near[0] ?? null;
        if (e.target) { ai.coverAt = e.target.chest(e.cv ??= V()); e.target.covered_ = true; } else ai.coverAt = null;
      }
      // left behind (a door shut on him, a storey apart too long): he catches up out of sight
      const far = Math.abs(o.pos.y - player.pos.y) > 2.6 || o.pos.distanceTo(player.pos) > 14; e.lost = far && ai.mode === 'follow' ? (e.lost ?? 0) + dt : 0;
      if (e.lost > 9 && camera.position.distanceTo(o.pos) > 6) { const f = nearestFree(player.pos.x - Math.sin(state.camYaw + Math.PI) * 2.6, player.pos.z - Math.cos(state.camYaw + Math.PI) * 2.6, 4, player.pos.y); if (f && nav.reachable(player.pos, V(f[0], f[2], f[1]))) { place(o, f[0], f[2] + 0.1, f[1]); ai.path = null; } e.lost = 0; }
      if (e.i > 0) ai.update(dt, ctx.now, { ...ctx.ai, playerFiring: false });
    }
  }

  /* ── the fire and the engine ── */
  function updateFire(dt) {
    L.fireT += dt; const d = Math.hypot(player.pos.x - 5, player.pos.z - ZM), on1 = storeyOf(player.pos.y) === 1;
    if (L.fireState === 'burning') {
      if (on1 && player.pos.x > -8.5) { say('smell', 'SOKOL-3', 'Cítim dym. Na chodbe niečo horí!'); if (L.phase === 'ground') { done('ground'); go('fire'); checkpoint(-9.2, 1, -85.2, 'Záchytný bod · 1. poschodie'); } }
      if (on1 && d < 9) say('fire', 'SOKOL-2', 'Stoj! Cez ten oheň neprejdeme. Privolaj hasičov, auto stojí pri bráne!');
    } else if (L.fireState === 'called') {
      if (truck.arrived) { L.fireState = 'water'; L.fireT = 0; truck.spray(true); say('water', 'HASIČI', 'Sme pod oknom, voda ide! Držte sa ďalej od chodby!'); }
    } else if (L.fireState === 'water') {
      const T = hard() ? 24 : 19; fire.wet = 1; fire.k = clamp(1 - (L.fireT - 1.5) / T, 0, 1);
      if (Math.random() < dt * 5) puff(_v.set(3 + Math.random() * 4, FY(1) + 0.4 + Math.random(), -84 - Math.random() * 2), _v2.set((Math.random() - 0.5) * 0.7, 0.6, -0.1), '#77746f', 0.8, 2.6, 2.2, 0.28);
      if (fire.k <= 0) { L.fireState = 'out'; L.fireT = 0; fire.out(); truck.spray(false); done('fire'); go('room'); checkpoint(-1, 1, -85.2, 'Záchytný bod · Požiar uhasený'); say('out', 'HASIČI', 'Oheň je uhasený. Môžete prejsť, dávajte pozor na podlahu!'); say('room', 'SOKOL-2', 'Za požiariskom je spoločenská miestnosť. Dvere sú zatarasené zvnútra.', 4200); }
    }
    // smoke: thick by the fire's storey while it burns, thinning once it is out
    const s1 = L.den ? 0.012 : L.fireState === 'out' ? 0.035 : 0.075; VL.smoke.y = damp(VL.smoke.y, s1, L.den ? 2 : L.fireState === 'out' ? 0.12 : 1, dt); VL.smoke.x = 0.012; VL.smoke.z = damp(VL.smoke.z, L.fireState === 'out' ? 0.014 : 0.03, 0.2, dt); VL.smoke.w = 0.014;
    if (L.fireState !== 'out') { if (on1 && d < 2.9) { hurt(dt * (d < 2.2 ? 26 : 9), player.pos, 'smoke'); if (Math.random() < dt) sfx.cough(player.pos); } if ((L.crackT = (L.crackT ?? 0) - dt) < 0 && Math.abs(player.pos.y - FY(1)) < 4) { L.crackT = 0.25; sfx.crackle(FIRE, fire.k); } }
  }

  /* ── phases that follow from where the player stands ── */
  function progress() {
    const p = player.pos, s = storeyOf(p.y);
    if (L.phase === 'in' && !L.said.has('door') && p.z < -73) say('door', 'SOKOL-2', 'Vchod je zatarasený nábytkom. Vykopni to!');
    if (L.phase === 'room' && s === 1 && p.x > 17.2) { done('room'); go('cells'); checkpoint(18.5, 1, -81, 'Záchytný bod · Východné schodisko'); say('up2', 'SOKOL-3', 'Východné schodisko je voľné. Hore na druhé!'); }
    if (L.phase === 'cells' && s === 3) { done('cells'); go('last'); checkpoint(-9, 3, -85.2, 'Záchytný bod · 3. poschodie'); say('up3', 'SOKOL-2', 'Posledné poschodie. Zvyšok sa zabarikádoval v izbe na konci chodby.'); }
    if (L.phase === 'last' && bars.last.open && !L.won && L.crowdIn) { const G = L.men.filter((m) => m.gi === 4); if (G.every((m) => m.pacified) && allSafe()) finish(); }
  }
  L.target = () => {
    const s = storeyOf(player.pos.y), up = (n) => V(n < 0 ? -11.5 : 21.5, 0, -83.4);
    switch (L.phase) {
      case 'in': return [V(3.5, 0.2, -78), 'Vchod'];
      case 'ground': return bars.g.open || s > 0 ? [up(-1).setY(FY(s)), 'Schodisko'] : [V(0.2, FY(0), -85.2), 'Barikáda'];
      case 'fire': return s === 1 ? [V(1.6, FY(1), -85.2), L.fireState === 'burning' ? 'Požiar' : 'Drž chodbu'] : [up(-1).setY(FY(s)), 'Schodisko'];
      case 'room': return s !== 1 ? [up(-1).setY(FY(s)), 'Schodisko'] : player.pos.z > ZC1 && player.pos.x > 8 ? [V(17, FY(1), -80.2), 'Sklad náradia'] : [V(9.5, FY(1), -84), 'Spoločenská miestnosť'];
      case 'cells': return s === 1 ? [up(1).setY(FY(1)), 'Schodisko'] : !bars.c2.open ? [V(7.6, FY(2), -85.2), 'Barikáda'] : [up(-1).setY(FY(2)), 'Schodisko'];
      default: if (bars.last.open) { const m = L.men.find((q) => q.gi === 4 && !q.pacified); if (m) return [m.pos, 'Posledný odpor']; }
        return s < 3 ? [up(-1).setY(FY(s)), 'Schodisko'] : [V(15.5, FY(3), -86.5), 'Posledná izba'];
    }
  };
  function finish() {
    L.won = true; L.wonT = 0; done('last'); setTension(0.15); for (const m of L.men) if (!m.pacified && storeyOf(m.pos.y) === 3) pacify(m); L.held = L.men.filter((m) => m.pacified).length;
    radio('SOKOL-1', 'Velín, budova je naša. Všetky štyri podlažia.'); setTimeout(() => radio('VELÍN', 'Rozumiem, SOKOL-1. Eskorta ide hore po zadržaných. To bola posledná budova, je koniec.'), 3000);
    try { localStorage.setItem('leopoldov_progress', JSON.stringify({ ...JSON.parse(localStorage.getItem('leopoldov_progress') || '{}'), vpad: true })); } catch { /* private mode */ }
    const t = Math.round(L.t), mm = Math.floor(t / 60), ss = String(t % 60).padStart(2, '0'), verdict = L.held >= L.total - 1 && L.hits <= 1 ? 'Čistý zásah' : L.held >= L.total * 0.7 ? 'Koordinovaný postup' : 'Tvrdý zásah';
    const b = $('#banner');
    if (b) b.innerHTML = `<b>Vzbura sa skončila</b><span>Posledná budova, štyri podlažia ${casualties.list.length ? 'bez mŕtvych' : 'bez krviprelievania'}</span><em class="geval">Hodnotenie: ${verdict}</em><em class="gstats">Čas ${mm}:${ss} · Zadržaní ${L.held}/${L.total} · Plyn ${L.gasUsed}× · Zásahy kameňom ${L.hits}</em><a class="next-btn" href="#epilog" data-epilog>Čo sa naozaj stalo →</a><a class="next-btn alt" href="./">Výber kapitol</a>`;
    setTimeout(() => { if (b) b.hidden = false; if (document.pointerLockElement) document.exitPointerLock?.(); }, 3600);
  }
  function comeRound(dt) {
    const was = L.out; L.out = Math.max(0, L.out - dt);
    if (was > 1.5 && L.out <= 1.5) { const c = L.cp, f = nearestFree(c.x, c.z, 4, c.y) ?? [c.x, c.z, c.y]; place(player, f[0], f[2] + 0.1, f[1]); for (const e of L.extras) { const q = nearestFree(f[0] - 1.2 - e.i, f[1] + 0.3, 5, f[2]) ?? f; place(e.o, q[0], q[2] + 0.1, q[1]); e.ai.path = null; } L.health = 100; L.gas = Math.max(2, L.gas); radio('SOKOL-2', 'Si v poriadku? Ideme znova, opatrne!'); }
    if (was > 0.5 && L.out <= 0.5) $('#dark')?.classList.remove('on');
  }

  /* ── building it all ── */
  L.ready = (async () => {
    const T0 = performance.now(), lap = (n) => { (L.laps ??= {})[n] = Math.round(performance.now() - T0); };
    const [, tm] = await Promise.all([build(), loadFireTruck().catch((e) => { console.warn('fire engine', e); return null; })]);
    world.bounds = [-18.5, -93, 29, -62.6];
    lap('build'); barricades(); planBarricades(); fire = new Blaze(); truck = new FireTruck(tm);
    nav = new Nav3({ x0: -19, z0: -93, x1: 29.5, z1: -62.5, bases: [0, 1, 2, 3].map(FY), top: FY(3) + 3.4, avoid: B.low }); setNav3(nav); L.nav = nav;
    setBlocked((x, z, y) => !spaceFree(x, z, y, y + 0.1, 0.15));
    lap('nav');
    const burns = [[4.6, 0.8, -84.7], [5.6, 1.2, -84.3], [4.2, 1.0, -81.8], [6.2, 1.1, -80.6]].map(([x, y, z]) => V(x, FY(1) + y, z)), key = lightKey(B.solids, B.lamps, burns), save = /[?&]bakelight\b/.test(location.search);
    if (save || !await loadLight(key)) await bakeLight(B.solids, B.lamps, burns, null, save ? 200 : 64);
    if (save) { await fetch('http://127.0.0.1:8799/', { method: 'POST', mode: 'no-cors', body: dumpLight(key) }); console.info('vpad: light saved', key); }
    for (const [i, e] of L.extras.entries()) place(e.o, START.x + (i ? 1.7 : -1.5), 0.3, START.z + 1.2 + i * 0.5);
    lap('light'); go('in');
    await new Promise((res) => { const k = setInterval(() => { if (crowd.length >= 8) { clearInterval(k); res(); } }, 150); loadCrowd(spawn).catch((e) => { console.warn('crowd', e); }).finally(() => { clearInterval(k); L.crowdIn = true; res(); }); setTimeout(res, 60000); });
  })().catch((e) => { console.error('vpad', e); throw e; });

  L.start = () => { state.camYaw = 0; state.camPitch = 0.04; radio('VELÍN', 'SOKOL-1, väzni ustúpili do budovy pred vami. Vyčistite ju poschodie po poschodí.'); setTimeout(() => radio('SOKOL-2', 'Z okna na prvom poschodí ide dym. Hasiči čakajú pri bráne.'), 3800); };
  L.key = (code) => {
    if (L.won && (code === 'KeyT' || code === 'KeyE' || code === 'KeyX')) return true;          // the building is taken: no more gas or kicks under the closing shot
    if (code === 'KeyE' && canCall()) { L.fireState = 'called'; L.fireT = 0; player.signal?.('move'); radio('SOKOL-1', 'Velín, na prvom poschodí horí. Pošlite hasičské auto pod okná!'); say('eng', 'HASIČI', 'Rozumieme, vyrážame. Sme pri vás o chvíľu.', 2200); truck.go(); return true; }
    if (code === 'KeyT') {
      if (L.gas <= 0 || L.out > 0) { sfx.dry(); return true; }
      if (player.kicking() || player.move || player.reload > 0 || (player.throwT !== undefined && player.throwT < 0.95)) return true;
      const aim = player.aimPoint.clone(), win = windowAt(aim), can = new THREE.Mesh(canGeo, canMat);
      if (!player.toss(can, (hand) => { const from = hand ?? V(player.pos.x, player.pos.y + 1.65, player.pos.z), d = _v.subVectors(aim, from), dist = Math.hypot(d.x, d.z); throwCan(from, V(d.x, 0, d.z).normalize(), clamp(dist / 0.95, 3, 11), can, win && lobTo(from, win)); })) { can.removeFromParent(); return true; }
      L.gas--; L.gasUsed++; radio('SOKOL-1', 'Plyn!'); sfx.clack(1.2); return true;
    }
    if (code === 'KeyF') { const hold = g.ai.mode !== 'hold' && g.ai.mode !== 'goto'; for (const e of L.extras) { e.ai.mode = hold ? 'hold' : 'follow'; e.ai.path = null; e.ai.coverAt = null; e.ai.goal.copy(e.o.pos); } player.signal?.(hold ? 'halt' : 'move'); radio('SOKOL-2', hold ? 'Rozumiem, držíme pozíciu.' : 'Rozumiem, pokračujeme.'); return true; }
    if (code === 'KeyG') { const f = nearestFree(player.aimPoint.x, player.aimPoint.z, 6, player.aimPoint.y); if (f) { for (const e of L.extras) { const s = nearestFree(f[0] + e.q.side * 0.6, f[1] + e.i * 0.8, 4, f[2]) ?? f; e.ai.mode = 'goto'; e.ai.goal.set(s[0], s[2], s[1]); e.ai.path = null; e.ai.repath = 0; e.ai.coverAt = null; } player.signal?.('move'); radio('SOKOL-2', 'Rozumiem, presúvame sa.'); g.ping?.(g.ai.goal); } return true; }
    return false;
  };
  const canCall = () => L.fireState === 'burning' && storeyOf(player.pos.y) === 1 && Math.hypot(player.pos.x - 5, player.pos.z - ZM) < 11 && player.pos.z < ZC1;
  L.prompt = () => (L.won ? null : canCall() ? 'E privolať hasičov' : null);
  L.objectivePos = () => L.target()[0];

  L.update = (dt, now, ai) => {
    dt = Math.min(dt, 0.05); L.t += dt; L.sinceHit += dt; if (L.out > 0) comeRound(dt);
    if (L.sinceHit > (hard() ? 4.2 : 3.2) && L.out <= 0) L.health = Math.min(100, L.health + dt * (hard() ? 7.5 : 11));
    const gas = inGas(player.pos); state.gasExposure = damp(state.gasExposure || 0, gas ? 1 : 0, gas ? 4 : 2.2, dt); if (gas && L.health > 15) { L.health = Math.max(15, L.health - dt * 6); if (Math.random() < dt * 0.7) sfx.cough(player.pos); L.flash = Math.max(L.flash, 0.22); }
    L.gasT += dt; if (L.gas < 4 && L.gasT > 28) { L.gasT = 0; L.gas++; }
    updateSquad(dt, { now, ai }); updateMen(dt); updateFire(dt); progress();
    setTension(L.won ? 0.15 : { in: 0.35, ground: 0.6, fire: 0.7, room: 0.8, cells: 0.75, last: 0.9 }[L.phase]); hud(dt);
  };
  L.late = (dt) => { for (const e of L.extras) { const d = e.o.pos.distanceTo(camera.position); officerDetail(e.o, Math.max(d, 5.5)); e.o.setShadow(d < 14 && L.inside < 0.5); if (e.i > 0) { e.o.animate(dt); e.o.pose(dt); e.o.tickWeapon(dt); } } };
  // in a corridor two and a half metres wide the camera comes closer, and nobody stands in front of the lens
  const clearView = () => {
    const c = camera.position, p = _v2.set(player.pos.x, player.pos.y + 1.45, player.pos.z), dx = p.x - c.x, dz = p.z - c.z, l2 = dx * dx + dz * dz || 1e-6, tps = state.running && state.mode === 'tps';
    if (tps) clearLoose(p);
    const inWay = (q) => { const t = clamp(((q.x - c.x) * dx + (q.z - c.z) * dz) / l2, 0, 0.92), d = Math.hypot(c.x + dx * t - q.x, c.z + dz * t - q.z); return Math.abs(q.y + 1 - c.y) < 1.7 && d < (t > 0.01 ? 0.5 : 0.7); };
    for (const e of L.extras) { e.o.root.visible = !tps || !inWay(e.o.pos); if (e.o.rifle) e.o.rifle.visible = e.o.root.visible; }          // (the rifle is not part of the man)
    for (const m of L.men) if (m.root.visible && tps && !m.down && inWay(m.pos)) m.root.visible = false;
  };
  // the end: the camera leaves the shoulder and looks from under the ceiling at the men on the floor and the squad over them
  const endCam = (dt) => {
    if (!L.won || (L.wonT += dt) < 1.7) return false;
    if (!L.end) {
      const men = L.men.filter((m) => m.gi === 4 && storeyOf(m.pos.y) === 3), all = [...men.map((m) => m.pos), player.pos], r = B.rooms.find((q) => q.type === 'last'), y = FY(3) + 2.5; let best = null, bs = -1e9;
      for (let i = 0; i <= 14; i++) for (const z of [r.iz0 + 0.45, r.cz - 1.1, r.cz, r.cz + 1.1, r.iz1 - 0.45]) { const c = V(r.ix0 + 0.5 + (r.ix1 - r.ix0 - 1) * i / 8, y, z); if (!spaceFree(c.x, c.z, y - 0.2, y + 0.2, 0.3)) continue; let q = 0; for (const p of men) q += los(c, y, p.pos, p.pos.y + 0.4, true) ? 0.6 : 0; for (const o of [player, ...L.extras.map((e) => e.o)]) { const d = Math.hypot(o.pos.x - c.x, o.pos.z - c.z); q += (los(c, y, o.pos, o.pos.y + 1.2, true) ? 1 : 0) * clamp(1.2 - Math.abs(d - 5) / 4, 0.05, 1) * (o === player ? 1.6 : 0.8); }
        for (const k of collidersNear(c.x, c.z)) { if (k.maxY < FY(3) + 1.2 || k.minY > FY(3) + 1.6) continue; const [lx, lz] = toLocal(k, c.x, c.z), g = Math.hypot(Math.max(0, Math.abs(lx) - k.h.x), Math.max(0, Math.abs(lz) - k.h.z)); if (Math.min(k.h.x, k.h.z) > 0.3 && g < 1.1) q -= 0.7 * (1.1 - g); }          // no bed right under the lens
        if (q > bs) { bs = q; best = c; } }
      const t = V(); for (const p of all) t.add(p); t.multiplyScalar(1 / all.length).lerp(player.pos, 0.6); t.y = FY(3) + 0.85; const side = V(t.z - best.z, 0, best.x - t.x).normalize().multiplyScalar(0.3);
      L.end = { t, a: best.clone().sub(side), b: best.clone().add(side) }; for (const p of [L.end.a, L.end.b]) { p.x = clamp(p.x, r.ix0 + 0.3, r.ix1 - 0.3); p.z = clamp(p.z, r.iz0 + 0.3, r.iz1 - 0.3); } document.body.classList.add('vpend');
    }
    const k = clamp((L.wonT - 1.7) / 16, 0, 1), e = k * (2 - k); camera.position.lerpVectors(L.end.a, L.end.b, e); camera.lookAt(L.end.t);
    player.root.visible = true; if (player.rifle) player.rifle.visible = true; for (const x of L.extras) { x.o.root.visible = true; if (x.o.rifle) x.o.rifle.visible = true; } for (const m of L.men) if (storeyOf(m.pos.y) === 3) m.root.visible = true;
    return true;
  };
  // indoors there is no sun to throw a shadow: a soft dark patch where each of the squad stands (the inmates have theirs)
  const feet = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(64, 64, (x) => { const q = x.createRadialGradient(32, 32, 3, 32, 32, 31); q.addColorStop(0, 'rgba(0,0,0,.85)'); q.addColorStop(0.45, 'rgba(0,0,0,.42)'); q.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = q; x.fillRect(0, 0, 64, 64); }), transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -3 }), 3);
  feet.frustumCulled = false; feet.renderOrder = 2; feet.userData.noAO = true; feet.layers.set(2); scene.add(feet); const _fm = new THREE.Matrix4();
  const contact = () => { let i = 0; feet.material.opacity = 0.62 * L.inside; feet.visible = L.inside > 0.02; for (const o of [player, ...L.extras.map((e) => e.o)]) { if (i > 2) break; const g = groundHeightAt(o.pos.x, o.pos.z, o.pos.y + 0.3), flat = Math.abs(groundHeightAt(o.pos.x, o.pos.z - 0.35, o.pos.y + 0.3) - groundHeightAt(o.pos.x, o.pos.z + 0.35, o.pos.y + 0.3)) < 0.02, k = o.root.visible && flat ? clamp(1 - (o.pos.y - g) * 1.6, 0, 1) : 0; feet.setMatrixAt(i++, _fm.makeScale(k, 1, k).setPosition(o.pos.x, g + 0.012, o.pos.z)); } feet.instanceMatrix.needsUpdate = true; };
  L.ambient = (dt) => {
    CFG.tpsDist = 3.4 - 1.25 * L.inside; if (!endCam(dt)) clearView(); contact();
    updateCans(dt); updateBuild(dt); updateYard(dt, L.inside < 0.5); if (!fire) return;
    // inside or out: the eyes open in the dark, the smoke only hangs indoors; storeys far from the player are not drawn
    const c = camera.position, inn = c.x > -13 && c.x < 23 && c.z > -92 && c.z < -78 && c.y < FY(3) + 3.4, ps = storeyOf(player.pos.y), near = c.x < -9.5 || c.x > 19.5 ? 1 : 0, top = state.running && state.blend > 0.5, pin = player.pos.z < -77.9;
    L.inside = damp(L.inside, inn || (top && pin) ? 1 : 0, 5, dt); VL.size.w = top && pin ? 2 : inn ? 1 : 0; if (state.mode === 'top' && pin !== L.wasPin) state.topHeight = pin ? 11 : CFG.topHeight; L.wasPin = state.mode === 'top' ? pin : null;
    const l = inn ? VL.sample?.(c.x, c.y, c.z) ?? 0.1 : 1; eyes.k = inn || (top && pin) ? clamp(1.35 + 2.4 * (1 - Math.min(1, l / 0.4)), 1.3, 3.6) : 1.06;
    L.den = inn && c.x > 8 && c.x < 17 && c.z > -84 && Math.abs(c.y - FY(1) - 1.75) < 1.75; L.denK = damp(L.denK ?? 0, L.den ? 1 : 0, 2.5, dt); if (inn) eyes.k *= 1 - 0.32 * L.denK;          // the common room of the footage: gloomy, next to no haze
    B.storeys.forEach((s, i) => { s.visible = top && pin ? i <= ps : inn ? Math.abs(i - ps) <= near : true; }); B.exterior.visible = !(top && pin);
    for (const m of B.inst) { const i = +m.name[3]; m.visible = inn || top ? Math.abs(i - ps) <= near : i < 2; }
    for (const p of [...B.doors, ...B.barricades.map((b) => b.part)]) { const i = p.s ?? storeyOf(p.pivot.y); p.root.visible = (inn || top ? Math.abs(i - ps) <= near && !(top && pin && i > ps) : i === 0); }
    fire.update(dt, Math.abs(ps - 1) <= 1); truck.update(dt);
  };
  L.idle = (dt) => { for (const m of crowd) if (!m.vp) adopt(m); for (const m of L.men) m.root.visible = false; for (const e of L.extras) if (e.i > 0) { const o = e.o; o.aimPoint.set(o.pos.x + Math.sin(o.yaw) * 10, o.pos.y + 1.3, o.pos.z + Math.cos(o.yaw) * 10); o.aimDir.set(Math.sin(o.yaw), 0, Math.cos(o.yaw)); } L.late(dt); };
  L.titleCamera = (orbit) => { camera.position.set(-5.5 + Math.sin(orbit * 1.1) * 1.6, 1.9 + Math.sin(orbit * 0.8) * 0.2, -63.6); camera.lookAt(4.2, 4.6, -78); return 58; };

  const el = { label: $('#vpLabel'), pct: $('#vpPct'), bar: $('#vpBar'), hp: $('#sgHp'), hpBar: $('#sgHp u'), gas: $('#sgGas'), eff: $('#sgEff'), hurt: $('#hurt'), box: $('#siege'), fl: $('#vpFireL'), ft: $('#vpFireT'), fb: $('#fireBar u'), mk: $('#objMark'), ml: $('#objMark span'), md: $('#objMark b') };
  function hud(dt) {
    L.flash = damp(L.flash, 0, 3.2, dt); el.hurt.style.opacity = clamp(L.flash * 0.8 + (1 - L.health / 100) * 0.55, 0, 1).toFixed(2); el.hpBar.style.width = L.health.toFixed(0) + '%'; el.hp.classList.toggle('low', L.health < 35); el.gas.textContent = `Plyn [T] ${L.gas}`;
    const s = storeyOf(player.pos.y); el.label.textContent = L.inside < 0.5 && s === 0 ? 'Pred budovou' : ['Prízemie', '1. poschodie', '2. poschodie', '3. poschodie'][s]; el.pct.textContent = `Zadržaní ${L.held ?? 0} / ${L.total}`; el.bar.style.width = `${(L.held ?? 0) / L.total * 100}%`;
    el.box.classList.toggle('fire', L.fireState === 'called' || L.fireState === 'water'); if (L.fireState === 'called') { el.fl.textContent = 'Hasiči na ceste'; el.ft.textContent = `${Math.max(1, Math.ceil(truck.eta))} s`; el.fb.style.width = `${clamp(1 - truck.eta / truck.total, 0, 1) * 100}%`; } else if (L.fireState === 'water') { el.fl.textContent = 'Požiar'; el.ft.textContent = `${Math.round(fire.k * 100)} %`; el.fb.style.width = `${fire.k * 100}%`; }
    el.eff.textContent = cans.some((c) => c.lit && c.r > 0.5) ? 'Plyn pôsobí' : ''; el.eff.className = 'gas'; L.extras.forEach((e, i) => { if (statusEls[i]) statusEls[i].textContent = e.stun > 0 ? 'Zasiahnutý' : e.ai.status; });
    const [p, name] = L.target(), d = Math.hypot(p.x - player.pos.x, p.z - player.pos.z), v = _v.set(p.x, p.y + 1.6, p.z).project(camera), show = !L.won && d > 3 && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 && state.running;
    el.mk.style.opacity = show ? 1 : 0; if (show) { el.mk.style.transform = `translate(calc(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(0)}px - 50%), ${((-v.y * 0.5 + 0.5) * innerHeight - 30).toFixed(0)}px)`; el.ml.textContent = name; el.md.textContent = `${Math.round(d)} m`; }
  }
  L.debug = { bars, burst, nav: () => nav, fire: () => fire, truck: () => truck, place, B, pacify, flee, VL, openAll() { for (const p of B.doors) setPartOpen(p, 1); }, UP };
  return L;
}
