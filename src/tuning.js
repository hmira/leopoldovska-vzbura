// Zdieľané ladenie vzhľadu (policajti, väzni, vozidlá): JEDEN zdroj pravdy pre hru aj admin.
// Hodnoty = predvolené (SCHEMA) ← models/tuning.json (vydané s hrou) ← localStorage['vzbura.tuning'] (úpravy z admina,
// platia v tomto prehliadači a hra ich prevezme ihneď aj v už otvorenom okne cez udalosť `storage`).
// Hra aj ukážka v admine volajú tie isté `register*` / `applyGroup`, takže to, čo vidno v admine, je materiál z hry.
import * as THREE from 'three';

const MAT = (_, extra = []) => [
  { k: 'tint', type: 'color', def: '#ffffff', label: 'Odtieň' },
  { k: 'bright', min: 0.3, max: 2.2, step: 0.01, def: 1, label: 'Jas' },
  { k: 'rough', min: 0, max: 2, step: 0.01, def: 1, label: 'Drsnosť ×' },
  { k: 'metal', min: 0, max: 1.6, step: 0.01, def: 1, label: 'Kovovosť ×' },
  { k: 'env', min: 0, max: 3, step: 0.01, def: 1, label: 'Odlesky prostredia ×' },
  ...extra,
];
const AO = (d) => ({ k: 'ao', min: 0, max: 2, step: 0.01, def: d, label: 'Tieňovanie škár (AO)' });
const NRM = (d) => ({ k: 'normal', min: 0, max: 3, step: 0.01, def: d, label: 'Sila reliéfu' });
const LIGHTS = { k: 'lights', min: 0, max: 3, step: 0.01, def: 1, label: 'Svetlá (svietivosť)' };

// časť modelu so vlastným materiálom (zbraň, nohavice…): odtieň, jas, drsnosť, kovovosť s predponou
const PART = (x, name) => [
  { k: x + 'Tint', type: 'color', def: '#ffffff', label: 'odtieň', group: name },
  { k: x + 'Bright', min: 0.2, max: 2.2, step: 0.01, def: 1, label: 'jas', group: name },
  { k: x + 'Rough', min: 0, max: 2, step: 0.01, def: 1, label: 'drsnosť ×', group: name },
  { k: x + 'Metal', min: 0, max: 1.6, step: 0.01, def: 1, label: 'kovovosť ×', group: name },
];
// zóna atlasu policajta (prilba, vesta…): odtieň, jas, drsnosť; zóny vyrába blender/officer_zones.py
export const ZONES = [['zh', 'Prilba'], ['zv', 'Vesta'], ['zj', 'Blúza'], ['zt', 'Nohavice'], ['zb', 'Topánky'], ['zs', 'Pokožka']];
const ZONE = ([x, name]) => [
  { k: x + 'Tint', type: 'color', def: '#ffffff', label: 'odtieň', group: name },
  { k: x + 'Bright', min: 0.2, max: 2.2, step: 0.01, def: 1, label: 'jas', group: name },
  { k: x + 'Rough', min: 0, max: 2, step: 0.01, def: 1, label: 'drsnosť ×', group: name },
];
export const SCHEMA = {
  officer: { label: 'Policajt', kind: 'person', params: [...MAT(0.78, [AO(0.75), NRM(1.05)]),
    { k: 'visor', min: 0, max: 1, step: 0.01, def: 1, label: 'Zákal štítu' },
    { k: 'visorEnv', min: 0, max: 3, step: 0.01, def: 1, label: 'Odlesky štítu ×' },
    ...ZONES.flatMap(ZONE), ...PART('rm', 'Zbraň: kov'), ...PART('rw', 'Zbraň: drevo')] },
  inmate: { label: 'Väzeň', kind: 'person', params: [...MAT(1, [AO(0.6), NRM(1)]),
    { k: 'hair', type: 'color', def: '#a0958e', label: 'Vlasy' },
    ...PART('bd', 'Telo (košeľa, pokožka)'), ...PART('tr', 'Nohavice'), ...PART('bo', 'Topánky')] },
  truck: { label: 'Vodné delo', kind: 'vehicle', params: [...MAT(1.25), LIGHTS] },
  apc: { label: 'Transportér OT-64', kind: 'vehicle', params: [...MAT(1.25), LIGHTS] },
  zhiguli: { label: 'Žiguli VB', kind: 'vehicle', params: MAT(1.25) },
  mi8: { label: 'Vrtuľník Mi-8', kind: 'vehicle', params: MAT(1.25) },
  mi2: { label: 'Vrtuľník Mi-2', kind: 'vehicle', params: MAT(1.25) },
};

export const KEY = 'vzbura.tuning';
const defaults = () => Object.fromEntries(Object.entries(SCHEMA).map(([g, s]) => [g, Object.fromEntries(s.params.map((p) => [p.k, p.def]))]));
export const TUNE = defaults();
let shipped = {};
const readLocal = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
function merge() {
  const d = defaults(), loc = readLocal();
  for (const g of Object.keys(d)) Object.assign(TUNE[g], d[g], shipped[g] || {}, loc[g] || {});
}
try {
  const r = await fetch('models/tuning.json', { cache: 'no-cache' });
  if (r.ok) shipped = await r.json();
} catch { /* bez vydaného súboru ostanú predvolené hodnoty */ }
merge();

export const hasLocal = () => Object.keys(readLocal()).length > 0;
/** Zapíše jednu hodnotu z admina; hra a ukážka ju prevezmú cez `storage`. */
export function setLocal(group, key, value) {
  const loc = readLocal(); (loc[group] ||= {})[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(loc)); } catch { /* súkromný režim */ }
  merge(); applyGroup(group);
}
export function resetLocal(group) {
  const loc = readLocal(); if (group) delete loc[group]; else for (const g in loc) delete loc[g];
  try { localStorage.setItem(KEY, JSON.stringify(loc)); } catch { /* */ }
  merge(); applyAll();
}
/** Celé ladenie ako JSON na vydanie (models/tuning.json): len hodnoty odlišné od predvolených. */
export function exportJSON() {
  const d = defaults(), out = {};
  for (const g of Object.keys(d)) for (const k of Object.keys(d[g])) if (TUNE[g][k] !== d[g][k]) (out[g] ||= {})[k] = TUNE[g][k];
  return JSON.stringify(out, null, 2);
}

/* ───────── registrácia a aplikovanie ───────── */
const reg = Object.fromEntries(Object.keys(SCHEMA).map((g) => [g, { mats: new Set(), roles: new Map(), lights: new Set() }]));
// Material.clone() kopíruje userData ako JSON: starú základňu (bez pravej Color) zahodiť
const baseOf = (m) => (m.userData.tuneBase?.color?.isColor ? m.userData.tuneBase : (m.userData.tuneBase = {
  color: m.color.clone(), rough: m.roughness, metal: m.metalness, env: m.envMapIntensity ?? 1, transparent: m.transparent, opacity: m.opacity }));

/** role: 'body' (hlavný materiál), 'visor' (štít), 'hair' (vlasy) alebo nič (vozidlá: všetky materiály modelu). */
export function registerMaterial(group, mat, role = 'body') { baseOf(mat); reg[group].mats.add(mat); reg[group].roles.set(mat, role); applyGroup(group); }
export function registerVehicle(group, root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && m.color && !reg[group].mats.has(m)) { baseOf(m); reg[group].mats.add(m); reg[group].roles.set(m, 'body'); }
  });
  applyGroup(group);
}
/** Zónové masky atlasu policajta (src: blender/officer_zones.py): materiál si ich prečíta a vynásobí farbu / drsnosť zóny. */
const zoneU = { zA: { value: null }, zB: { value: null }, zT: { value: ZONES.map(() => new THREE.Color(1, 1, 1)) }, zR: { value: ZONES.map(() => 1) } };
export function registerZones(mat, zA, zB) {
  zoneU.zA.value = zA; zoneU.zB.value = zB;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, zoneU);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform sampler2D zA, zB; uniform vec3 zT[6]; uniform float zR[6];\nvoid main() {')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 zm1 = texture2D(zA, vMapUv).rgb, zm2 = texture2D(zB, vMapUv).rgb;
        float zw[6] = float[6](zm1.r, zm1.g, zm1.b, zm2.r, zm2.g, zm2.b);
        vec3 zc = vec3(1.0); float zr = 1.0;
        for (int i = 0; i < 6; i++) { zc = mix(zc, zT[i], zw[i]); zr = mix(zr, zR[i], zw[i]); }
        diffuseColor.rgb *= zc;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = clamp(roughnessFactor * zr, 0.0, 1.0);');
  };
  mat.needsUpdate = true;
  applyGroup('officer');
}

/** Svetlá vozidla (MeshBasicMaterial) – násobia sa ich farba. */
export function registerLight(group, mat) { mat.userData.tuneLight ||= mat.color.clone(); reg[group].lights.add(mat); applyGroup(group); }

const _c = new THREE.Color(), _c2 = new THREE.Color();
export function applyGroup(group) {
  const p = TUNE[group], R = reg[group];
  if (!p || !R) return;
  for (const m of R.mats) {
    const role = R.roles.get(m), b = m.userData.tuneBase;
    if (role === 'hair') { m.color.set(p.hair); continue; }
    if (role === 'visor') { m.opacity = p.visor; m.envMapIntensity = b.env * p.visorEnv; continue; }
    const part = role.startsWith('p_') || role.startsWith('r_') ? role.slice(2) : null;   // p_: spolu s celkovými hodnotami, r_: len vlastné
    const own = role.startsWith('r_');
    _c.set(own ? '#ffffff' : p.tint).multiplyScalar(own ? 1 : p.bright);
    if (part) _c.multiply(_c2.set(p[part + 'Tint'])).multiplyScalar(p[part + 'Bright']);
    m.color.copy(b.color).multiply(_c);
    m.roughness = Math.min(1, b.rough * (own ? 1 : p.rough) * (part ? p[part + 'Rough'] : 1));
    m.metalness = Math.min(1, b.metal * (own ? 1 : p.metal) * (part ? p[part + 'Metal'] : 1));
    m.envMapIntensity = b.env * (own ? 1 : p.env);
    if (own) continue;
    if ('ao' in p) m.aoMapIntensity = p.ao;
    if ('normal' in p && m.normalScale) m.normalScale.set(p.normal, -p.normal);
  }
  if (group === 'officer') ZONES.forEach(([x], i) => { zoneU.zT.value[i].set(p[x + 'Tint']).multiplyScalar(p[x + 'Bright']); zoneU.zR.value[i] = p[x + 'Rough']; });
  for (const l of R.lights) l.color.copy(l.userData.tuneLight).multiplyScalar(p.lights ?? 1);
}
export const applyAll = () => { for (const g of Object.keys(SCHEMA)) applyGroup(g); };
addEventListener('storage', (e) => { if (e.key === KEY) { merge(); applyAll(); window.dispatchEvent(new Event('tuning-changed')); } });
