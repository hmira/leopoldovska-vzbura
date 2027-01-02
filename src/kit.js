// Leopoldovská vzbura — what the policemen carry and wear on the head (blender/people/kit_parts.py → models/kit.glb): the peaked cap,
// the steel helmet vz. 53, holster, magazine pouch, canvas bag, rucksack, baton, torch, canteen, hand radio. Loaded with the uniforms.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clothMaterial } from './cloth.js';

const BASE = new URL('../', import.meta.url).href;
let parts = null, loading = null;           // part → [{ mat, geometry }]
export function loadKit() {
  return (loading ||= new GLTFLoader().loadAsync(BASE + 'models/kit.glb').then((g) => { parts = {};
    g.scene.traverse((m) => { if (!m.isMesh) return; const k = m.geometry; if (k.attributes.color) { k.setAttribute('aSew', k.attributes.color); k.deleteAttribute('color'); } const [p, mat] = m.name.split('_'); (parts[p] ||= []).push({ mat, geometry: k }); });
  }).catch((e) => console.warn('kit', e)));
}

/* the cap's badge of 1990: a gilt linden wreath round a red star with the lion's shield */
let badgeT = null;
function badge() {
  if (!badgeT) { const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'); x.fillStyle = '#6d5a26'; x.fillRect(0, 0, N, N); x.translate(N / 2, N / 2);
    for (let i = 0; i < 34; i++) { const a = i / 34 * Math.PI * 2; x.save(); x.rotate(a); x.translate(0, -100); x.rotate(i % 2 ? 0.5 : -0.5); const g = x.createLinearGradient(-9, 0, 9, 0); g.addColorStop(0, '#f0d488'); g.addColorStop(0.5, '#c79f45'); g.addColorStop(1, '#8a6a25'); x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, 9, 22, 0, 0, 7); x.fill(); x.strokeStyle = '#5d4517'; x.lineWidth = 1.5; x.stroke(); x.beginPath(); x.moveTo(0, -20); x.lineTo(0, 20); x.stroke(); x.restore(); }
    const star = (r, col) => { x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * 0.42 : r; x.lineTo(Math.cos(a) * q, Math.sin(a) * q); } x.closePath(); x.fillStyle = col; x.fill(); };
    x.fillStyle = '#d9d3c2'; x.beginPath(); x.arc(0, 0, 80, 0, 7); x.fill(); star(80, '#d9b45a'); star(70, '#a81e22');
    x.fillStyle = '#d9b45a'; x.beginPath(); x.moveTo(-23, -24); x.lineTo(23, -24); x.lineTo(23, 6); x.quadraticCurveTo(20, 26, 0, 34); x.quadraticCurveTo(-20, 26, -23, 6); x.fill(); x.fillStyle = '#a81e22'; x.beginPath(); x.moveTo(-19, -20); x.lineTo(19, -20); x.lineTo(19, 5); x.quadraticCurveTo(16, 22, 0, 29); x.quadraticCurveTo(-16, 22, -19, 5); x.fill();
    x.strokeStyle = '#eee9da'; x.lineWidth = 5; x.lineCap = 'round'; x.beginPath(); x.moveTo(-6, 20); x.quadraticCurveTo(6, 8, 0, -4); x.quadraticCurveTo(-6, -14, 3, -15); x.moveTo(1, 0); x.lineTo(-10, -5); x.moveTo(3, 6); x.lineTo(-9, 7); x.moveTo(3, 14); x.quadraticCurveTo(16, 10, 11, -8); x.stroke();
    badgeT = new THREE.CanvasTexture(c); badgeT.colorSpace = THREE.SRGBColorSpace; badgeT.anisotropy = 8; badgeT.flipY = false; }
  return new THREE.MeshStandardMaterial({ map: badgeT, roughness: 0.35, metalness: 0.55, envMapIntensity: 1.1 });
}
const plain = (color, roughness, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide, ...extra });
const MAT = {        // material → (colour, wear) → three.js material
  crown: ['#5f6350', (c, s) => clothMaterial(c, { ...s, fold: 0, kind: 'wool', dirt: 0.15 })], band: ['#565a48', (c, s) => clothMaterial(c, { ...s, fold: 0, kind: 'wool', dirt: 0.15 })], piping: ['#8c2226', (c, s) => clothMaterial(c, { ...s, fold: 0, kind: 'wool', dirt: 0.2 })],
  sweat: ['#4a3524', (c, s) => clothMaterial(c, { ...s, kind: 'leather' })], patent: ['#0c0c0d', (c) => plain(c, 0.22, 0, { envMapIntensity: 1.2 })], patentlow: ['#2c3a2a', (c) => plain(c, 0.7)], cord: ['#b9b5a6', (c) => plain(c, 0.45, 0.45)], badge: ['#ffffff', () => badge()],
  steel: ['#4c533c', (c, s) => clothMaterial(c, { ...s, kind: 'steel', sew: false })], liner: ['#1c1a16', (c) => plain(c, 0.95)], tan: ['#a35f2c', (c, s) => clothMaterial(c, { ...s, kind: 'leather' })], brown: ['#4a2915', (c, s) => clothMaterial(c, { ...s, kind: 'leather' })], strap: ['#4a2915', (c, s) => clothMaterial(c, { ...s, kind: 'leather' })],
  canvas: ['#7d7859', (c, s) => clothMaterial(c, { ...s, kind: 'canvas' })], web: ['#5f5a3f', (c, s) => clothMaterial(c, { ...s, kind: 'canvas' })], blanket: ['#5e594c', (c, s) => clothMaterial(c, { ...s, fold: 0, kind: 'wool' })], felt: ['#5a5a44', (c, s) => clothMaterial(c, { ...s, fold: 0, kind: 'wool' })],
  maskrubber: ['#59604f', (c) => plain(c, 0.62)], rubber: ['#17181a', (c) => plain(c, 0.55)], black: ['#1a1b1c', (c) => plain(c, 0.5)], olive: ['#454b36', (c, s) => clothMaterial(c, { ...s, kind: 'steel', sew: false })], lens: ['#5d686b', (c) => plain(c, 0.06, 0.3, { envMapIntensity: 1.4 })], buckle: ['#8d8b80', (c) => plain(c, 0.4, 0.85)], brass: ['#9a8142', (c) => plain(c, 0.4, 0.85)],
};
const made = new Map();
/** A group facing +Z (the officer's own forward); colours: { material: '#…' }; without a colour the usual one. */
export function kitPart(part, colours = {}, wear = {}) {
  if (!parts?.[part]) return null; const g = new THREE.Group(), turn = new THREE.Group(); turn.rotation.y = Math.PI; g.add(turn);
  for (const { mat, geometry } of parts[part]) { const D = MAT[mat] ?? MAT.black, c = colours[mat] ?? D[0], s = { seed: wear.seed ?? 1, dirt: wear.dirt ?? 0.4 }, key = [mat, c, s.seed.toFixed(2), s.dirt].join('|'); let m = made.get(key); if (!m) made.set(key, m = D[1](c, s));
    const q = new THREE.Mesh(geometry, m); q.name = part + '_' + mat; q.castShadow = !/buckle|brass|badge|cord|piping|lens|sweat|liner|patentlow/.test(mat); q.receiveShadow = true; turn.add(q); }
  return g;
}
/** Headgear stands at the eyes of the bind pose. */
export const EYES = [0, 1.69, 0.036];
/** A thing lying about in a room: filled once the kit has come. A cap or a helmet stands with the middle of its lower rim at the origin, the rest at its hanging point. */
export function kitProp(part, colours = {}, wear = {}) {
  const g = new THREE.Group(); loadKit().then(() => { const q = kitPart(part, colours, wear); if (!q) return; if (part === 'cap') q.position.set(0, -0.030, 0.066); if (part === 'helmet') q.position.set(0, 0.014, 0.064); g.add(q); }); return g;
}
