// Leopoldovská vzbura — improvement pipeline: zachytenie snímky + dát z levelu priamo v hre.
// Bez klávesových skratiek (Shift+W pri šprinte robil nechcené snímky): iba tlačidlá v rohu a window.__improve.capture().
// Snímka ide na POST /api/improve/capture (serve.py) a skončí v improve/pipeline/ ; admin ju ukáže v záložke Pipeline.
import * as THREE from 'three';

export const ASPECTS = {
  textures: 'Textúry', lod: 'Level of detail', realism: 'Realizmus', posture: 'Postoj postáv', other: 'Iné',
};
const KEYS = {
  KeyQ: { k: 'Q', label: 'Textúry · LOD', aspects: ['textures', 'lod'] },
  KeyW: { k: 'W', label: 'Realizmus · postoj', aspects: ['realism', 'posture'] },
  KeyE: { k: 'E', label: 'Čokoľvek…', aspects: ['other'], note: true },
};
const ENDPOINTS = ['/api/improve/capture', 'http://127.0.0.1:8765/api/improve/capture', 'http://127.0.0.1:8766/api/improve/capture'];

const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const v3 = (v) => [r2(v.x), r2(v.y), r2(v.z)];

// ---- scene census: what is on screen, how many triangles, which textures at what size ----
function census(scene, camera, renderer) {
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4();
  camera.updateMatrixWorld();
  pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  fr.setFromProjectionMatrix(pm);
  const box = new THREE.Box3(), c = new THREE.Vector3(), size = new THREE.Vector3(), cp = camera.getWorldPosition(new THREE.Vector3());
  const rows = [];
  let visMeshes = 0, visTris = 0, noMap = 0, lowRes = 0, npot = 0, farHeavy = 0, nearLight = 0;
  scene.traverse((o) => {
    if (!(o.isMesh || o.isSkinnedMesh || o.isInstancedMesh) || !o.geometry) return;
    for (let p = o; p; p = p.parent) if (!p.visible) return;
    if (o.geometry.boundingBox === null) o.geometry.computeBoundingBox();
    if (o.geometry.boundingSphere?.radius > 150 || (!o.frustumCulled && o.material?.side === THREE.BackSide)) return;   // sky dome / full-screen helpers are not scenery
    box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    if (!fr.intersectsBox(box)) return;
    box.getCenter(c); box.getSize(size);
    const dist = c.distanceTo(cp), diam = Math.max(size.x, size.y, size.z);
    const idx = o.geometry.index, pos = o.geometry.attributes.position;
    const tris = (idx ? idx.count : pos ? pos.count : 0) / 3 * (o.isInstancedMesh ? o.count : 1);
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const maps = mat ? ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].filter((m) => mat[m]).map((m) => {
      const im = mat[m].image, w = im?.width || im?.videoWidth || 0, h = im?.height || im?.videoHeight || 0;
      return { slot: m, w, h };
    }) : [];
    const base = maps.find((m) => m.slot === 'map');
    visMeshes++; visTris += tris;
    if (mat && !mat.isShaderMaterial && !base && !(mat.vertexColors)) noMap++;
    if (base && Math.max(base.w, base.h) && Math.max(base.w, base.h) < 256 && diam > 1.5 && dist < 25) lowRes++;
    if (base && base.w && (base.w & (base.w - 1) || base.h & (base.h - 1))) npot++;
    if (dist > 40 && tris > 4000) farHeavy++;
    // faceted up close: only curved primitives with too few segments count (a 12-triangle box table leg is fine)
    if (dist < 6 && Math.min(size.x, size.y, size.z) > 0.08 && tris < 160 && !o.isInstancedMesh && /Sphere|Cylinder|Lathe|Torus|Circle|Cone|Capsule|Tube/.test(o.geometry.type)) nearLight++;   // thick round things only: a 2 cm chair-leg tube needs no more than 8 sides
    // texel density: base map px across the object's biggest side per metre (rough, ignores UV tiling)
    const texelsPerM = base && diam > 0.05 ? Math.round(Math.max(base.w, base.h) / diam) : null;
    rows.push({ name: o.name || o.parent?.name || o.type, dist: r1(dist), size: r1(diam), tris: Math.round(tris), skinned: !!o.isSkinnedMesh, inst: o.isInstancedMesh ? o.count : 0,
      mat: mat?.name || mat?.type || '?', maps, texelsPerM, lod: o.userData?.lod ?? o.parent?.userData?.lod ?? null });
  });
  rows.sort((a, b) => b.tris - a.tris);
  const nearest = [...rows].sort((a, b) => a.dist - b.dist).slice(0, 12);
  // centre-of-screen ray: what the player is looking at
  let focus = null;
  try {
    const rc = new THREE.Raycaster(); rc.setFromCamera({ x: 0, y: 0 }, camera);
    const hit = rc.intersectObject(scene, true).find((h) => h.object.isMesh && h.object.visible);
    if (hit) focus = { name: hit.object.name || hit.object.parent?.name || hit.object.type, dist: r1(hit.distance), point: v3(hit.point) };
  } catch { /* instanced / skinned raycast can throw; focus is optional */ }
  const info = renderer?.info;
  return {
    visibleMeshes: visMeshes, visibleTris: Math.round(visTris), focus,
    heavy: rows.slice(0, 12), nearest,
    flags: { meshesWithoutTexture: noMap, lowResNear: lowRes, nonPowerOfTwo: npot, heavyFar: farHeavy, flatNear: nearLight },
    gl: info ? { calls: info.render.calls, tris: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures } : null,
  };
}

// ---- cheap automatic scores from the census (0–10); realism / posture need an actual look → evaluated by the loop ----
function autoScore(cn, perf) {
  const f = cn.flags, find = [], sc = {};
  const meshes = Math.max(1, cn.visibleMeshes);
  let t = 10;
  const noTex = f.meshesWithoutTexture / meshes;
  if (noTex > 0.1) { t -= Math.min(4, noTex * 10); find.push({ aspect: 'textures', text: `${f.meshesWithoutTexture} z ${cn.visibleMeshes} viditeľných meshov nemá základnú textúru (iba farba)` }); }
  if (f.lowResNear) { t -= Math.min(3, f.lowResNear * 0.6); find.push({ aspect: 'textures', text: `${f.lowResNear}× textúra pod 256 px na veľkom objekte do 25 m` }); }
  if (f.nonPowerOfTwo) { t -= 0.5; find.push({ aspect: 'textures', text: `${f.nonPowerOfTwo}× textúra s rozmerom, ktorý nie je mocnina dvojky (bez mipmáp sa trblieta)` }); }
  const low = cn.nearest.filter((n) => n.texelsPerM !== null && n.texelsPerM < 64 && n.dist < 8);
  if (low.length) { t -= Math.min(2, low.length * 0.5); find.push({ aspect: 'textures', text: `Nízka hustota textúry (<64 px/m) blízko kamery: ${low.slice(0, 3).map((n) => n.name).join(', ')}` }); }
  sc.textures = Math.max(0, r1(t));
  let l = 10;
  if (f.heavyFar) { l -= Math.min(4, f.heavyFar * 0.8); find.push({ aspect: 'lod', text: `${f.heavyFar}× objekt nad 4000 trojuholníkov ďalej než 40 m (kandidát na nižší LOD)` }); }
  if (f.flatNear) { l -= Math.min(3, f.flatNear * 0.7); find.push({ aspect: 'lod', text: `${f.flatNear}× oblý objekt (valec, guľa, rotačné teleso) s málo segmentmi do 6 m: viditeľne hranatý` }); }
  const tris = cn.gl?.tris ?? cn.visibleTris;
  if (tris > 1_500_000) { l -= 2; find.push({ aspect: 'lod', text: `${Math.round(tris / 1000)} k trojuholníkov na snímke (rozpočet ~1,5 M)` }); }
  if (perf?.calls > 1200) { l -= 1.5; find.push({ aspect: 'lod', text: `${perf.calls} draw callov (rozpočet ~1200)` }); }
  if (perf?.fps && perf.fps < 40) { l -= 1.5; find.push({ aspect: 'lod', text: `FPS ${perf.fps} pri zachytení` }); }
  sc.lod = Math.max(0, r1(l));
  return { scores: sc, findings: find };
}

// ---- capture ----
async function postCapture(payload) {
  let lastErr = null;
  for (const url of ENDPOINTS) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      if (r.ok) return { ...(await r.json()), via: url };
      lastErr = new Error(`${r.status}`);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('no endpoint');
}
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
const toBlob = (cv, q) => new Promise((res) => cv.toBlob(res, 'image/jpeg', q));

/**
 * installImprove({ level, canvas, renderer, scene, camera, redraw, meta, isActive })
 *  redraw()   — renders one fresh frame synchronously (so toBlob doesn't read a cleared buffer)
 *  meta()     — level specific data (player pose, mission state, …)
 *  isActive() — false while a menu/briefing is open
 */
export function installImprove(cfg) {
  const { level, canvas, renderer, scene, camera, redraw, meta, isActive = () => true } = cfg;
  document.getElementById('improveDock')?.remove();
  const dock = document.createElement('div');
  dock.id = 'improveDock'; dock.setAttribute('aria-label', 'Pipeline vylepšovania');
  dock.innerHTML = `<style>
#improveDock{position:fixed;right:12px;bottom:12px;z-index:60;display:flex;gap:6px;align-items:center;font:500 10px/1 "IBM Plex Mono",ui-monospace,monospace;opacity:.5;transition:opacity .2s}
#improveDock:hover,#improveDock.on{opacity:1}
#improveDock button{all:unset;cursor:pointer;display:grid;gap:2px;padding:6px 8px;background:rgba(13,17,20,.72);border:1px solid rgba(235,230,218,.16);border-radius:3px;color:#ebe6da;text-align:center;backdrop-filter:blur(6px)}
#improveDock button:hover{border-color:#f0b232}
#improveDock button b{font:700 11px "Saira Condensed",sans-serif;letter-spacing:.1em;color:#f0b232}
#improveDock button i{font-style:normal;color:#9aa4ab;font-size:9px}
#improveDock button.busy{opacity:.4;pointer-events:none}
#improveToast{position:fixed;right:12px;bottom:62px;z-index:61;max-width:300px;padding:8px 10px;background:rgba(13,17,20,.86);border:1px solid rgba(240,178,50,.5);color:#ebe6da;font:500 11px/1.4 "IBM Plex Mono",monospace;border-radius:3px;opacity:0;transform:translateY(6px);transition:.2s;pointer-events:none}
#improveToast.on{opacity:1;transform:none}
#improveNote{position:fixed;right:12px;bottom:62px;z-index:62;width:320px;padding:10px;background:rgba(13,17,20,.92);border:1px solid rgba(240,178,50,.5);border-radius:3px;font:500 11px "IBM Plex Mono",monospace;color:#ebe6da;display:none;gap:8px}
#improveNote.on{display:grid}
#improveNote textarea{all:unset;box-sizing:border-box;width:100%;min-height:54px;padding:6px;border:1px solid rgba(235,230,218,.2);border-radius:2px;white-space:pre-wrap;background:rgba(0,0,0,.3)}
#improveNote .ch{display:flex;flex-wrap:wrap;gap:4px}
#improveNote label{padding:2px 6px;border:1px solid rgba(235,230,218,.2);border-radius:2px;cursor:pointer}
#improveNote input:checked+span{color:#f0b232}
#improveNote .row{display:flex;gap:6px;justify-content:flex-end}
#improveNote .row button{all:unset;cursor:pointer;padding:3px 8px;border:1px solid rgba(235,230,218,.25);border-radius:2px}
#improveNote .row button.go{background:#f0b232;color:#0d1114}
@media (pointer:coarse){#improveDock{display:none}}
</style>${Object.entries(KEYS).map(([code, d]) => `<button type="button" data-code="${code}" title="${d.label}"><b>${d.k}</b><i>${d.label}</i></button>`).join('')}`;
  document.body.appendChild(dock);
  const toast = document.createElement('div'); toast.id = 'improveToast'; document.body.appendChild(toast);
  const note = document.createElement('div'); note.id = 'improveNote';
  note.innerHTML = `<div>Čo je na snímke zlé / čo vylepšiť?</div><textarea placeholder="napr. gumené ruky, rozmazaná omietka, postava drepí…"></textarea>
    <div class="ch">${Object.entries(ASPECTS).map(([k, v]) => `<label><input type="checkbox" value="${k}" hidden ${k === 'other' ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>
    <div class="row"><button type="button" class="skip">Bez poznámky</button><button type="button" class="go">Uložiť</button></div>`;
  document.body.appendChild(note);
  const ta = note.querySelector('textarea');
  ['keydown', 'keyup', 'keypress'].forEach((t) => note.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'keydown' && e.code === 'Escape') closeNote(false); }));
  let tmr = 0, busy = false, pending = null;
  const say = (txt, ms = 2600) => { toast.textContent = txt; toast.classList.add('on'); dock.classList.add('on'); clearTimeout(tmr); tmr = setTimeout(() => { toast.classList.remove('on'); dock.classList.remove('on'); }, ms); };
  function closeNote(save) {
    note.classList.remove('on');
    if (save && pending) {
      const aspects = [...note.querySelectorAll('input:checked')].map((i) => i.value);
      postCapture({ op: 'note', id: pending.id, note: ta.value.trim(), aspects: aspects.length ? aspects : ['other'] }).then(() => say(`Poznámka uložená · ${pending.id}`)).catch(() => say('Poznámku sa nepodarilo uložiť'));
    }
    pending = null; ta.value = '';
    canvas.focus?.();
  }
  note.querySelector('.go').onclick = () => closeNote(true);
  note.querySelector('.skip').onclick = () => closeNote(false);

  async function capture(code, opts = {}) {
    const d = KEYS[code];
    if (busy || !d) return null;
    let outId = null;
    busy = true; dock.querySelector(`[data-code="${code}"]`)?.classList.add('busy');
    try {
      redraw?.();
      const W = canvas.width, H = canvas.height, sc = Math.min(1, 1280 / W);
      let src = canvas;
      if (sc < 1) { src = document.createElement('canvas'); src.width = Math.round(W * sc); src.height = Math.round(H * sc); src.getContext('2d').drawImage(canvas, 0, 0, src.width, src.height); }
      const blob = await toBlob(src, 0.86);
      const cn = census(scene, camera, renderer);
      const m = meta?.() || {};
      const auto = autoScore(cn, m.perf);
      const id = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + d.k.toLowerCase() + '-' + level;
      const payload = {
        op: 'capture', id, key: d.k, aspects: d.aspects, level, url: location.pathname + location.search,
        created: new Date().toISOString(),
        viewport: { w: innerWidth, h: innerHeight, canvas: [W, H], dpr: r2(devicePixelRatio || 1) },
        camera: { pos: v3(camera.position), quat: [r2(camera.quaternion.x), r2(camera.quaternion.y), r2(camera.quaternion.z), r2(camera.quaternion.w)], fov: camera.fov },
        level_data: m.level || {}, pose: opts.pose ?? cfg.getPose?.() ?? null, roundOf: opts.roundOf || null, what: opts.what || '', note: opts.note || '',
        perf: m.perf || null, census: cn, auto,
        image: await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); }),
      };
      try {
        const r = await postCapture(payload);
        outId = r.id;
        say(`${d.k} · snímka v pipeline (${r.id})${auto.findings.length ? ` · ${auto.findings.length} nálezov` : ''}`);
      } catch {
        const { image, ...rest } = payload;
        download(id + '.jpg', blob);
        download(id + '.json', new Blob([JSON.stringify(rest, null, 1)], { type: 'application/json' }));
        say(`${d.k} · server nebeží, súbory sú v Stiahnuté (${id}). Spusť ./dev.sh a serve.py.`, 5000);
      }
      if (d.note && !opts.silent) {
        pending = { id }; note.classList.add('on');
        note.querySelectorAll('input').forEach((i) => { i.checked = i.value === 'other'; });
        document.exitPointerLock?.(); setTimeout(() => ta.focus(), 50);
      }
    } catch (e) { console.warn('improve capture failed', e); say('Zachytenie zlyhalo: ' + (e?.message || e)); }
    busy = false; dock.querySelector(`[data-code="${code}"]`)?.classList.remove('busy');
    return outId;
  }
  dock.querySelectorAll('button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); capture(b.dataset.code); }));
  dock.addEventListener('mousedown', (e) => e.stopPropagation());
  const api = { capture, level, getPose: cfg.getPose, setPose: cfg.setPose };
  window.__improve = api;
  return api;
}
