// Leopoldovská vzbura — automatic capture harness for the improvement pipeline (run inside a game page, e.g. from the preview browser):
//   const H = await import('/improve/harness.js');
//   await H.start();                                         // waits for loading, starts the level
//   const r = await H.shootRandom({ note: 'kolo 1' });       // random spot from the player's view → Shift+Q/W/E items
//   await H.reshoot([{ id, pose }], 'čo sa zmenilo');        // same spots again → a new round of those items
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 90000) => { const t0 = performance.now(); while (!f()) { if (performance.now() - t0 > ms) throw new Error('timeout'); await sleep(250); } };
const rnd = (a, b) => a + Math.random() * (b - a);
const lvl = () => window.__improve?.level;

export async function start() {
  await until(() => window.__improve);
  const L = lvl();
  if (L === 'kanal') { await until(() => window.__ug); window.__ug.play(); window.__ug.go(); await sleep(1500); return L; }
  const btn = document.querySelector(L === 'prolog' ? '#start' : '#deploy');
  await until(() => btn && !btn.disabled);
  btn.click();
  await sleep(L === 'prijazd' ? 1500 : 3000);
  return L;
}

// moves the player somewhere random in the level and returns the pose
export async function randomSpot() {
  const L = lvl();
  if (L === 'kanal') {
    window.__ug.tp(Math.floor(rnd(0, 7)), rnd(4, 18), rnd(-0.15, 0.15), rnd(-0.5, 0.5));
    window.__ug.sim(0.4); window.__ug.go();
  } else if (L === 'prolog') {
    const P = window.__prolog.P;
    P.pos.x = rnd(-3.2, 3.2); P.pos.z = rnd(-2.2, 2.2); P.yaw = rnd(-Math.PI, Math.PI); P.pitch = rnd(-0.15, 0.05);
    window.__prolog.step(20);
  } else {                                     // (Príjazd too: once out of the van the player walks the same nav grid)
    const W = await import('/src/world.js'), v = window.__vzbura, p0 = v.player.pos.clone();
    let best = null;
    for (let k = 0; k < 60 && !best; k++) {
      const f = W.nearestFree(p0.x + rnd(-16, 16), p0.z + rnd(-16, 16), 6);
      if (!f) continue;
      for (let t = 0; t < 8; t++) {
        const yaw = rnd(-Math.PI, Math.PI);
        // open view ahead (5 m) and room for the over-the-shoulder camera behind (3.5 m): no shots from inside a door or a wall
        if (W.lineFree(f[0], f[1], f[0] + Math.sin(yaw) * 5, f[1] + Math.cos(yaw) * 5) && W.lineFree(f[0], f[1], f[0] - Math.sin(yaw) * 3.5, f[1] - Math.cos(yaw) * 3.5)) { best = { x: f[0], z: f[1], yaw }; break; }
      }
    }
    if (best) {
      const y = W.groundHeightAt(best.x, best.z, p0.y + 1.5);
      window.__improve.setPose({ pos: [best.x, y, best.z], yaw: best.yaw, camYaw: best.yaw - Math.PI, camPitch: rnd(-0.18, -0.02) });
    }
    window.__vzburaStep(45, 1 / 60);
  }
  await sleep(600);
  return window.__improve.getPose?.() ?? null;
}

async function settle(pose) {
  if (pose && window.__improve.setPose) window.__improve.setPose(pose);
  const L = lvl();
  if (L === 'kanal') window.__ug.sim(0.2);
  else if (L === 'prolog') window.__prolog.step(4);
  else { window.__vzburaStep(20, 1 / 60); if (pose) window.__improve.setPose(pose); }
  await sleep(400);
}

export async function shootRandom({ note = '', codes = ['KeyQ', 'KeyW', 'KeyE'] } = {}) {
  const pose = await randomSpot();
  const ids = [];
  for (const c of codes) { await settle(pose); ids.push(await window.__improve.capture(c, { silent: true, note, pose })); await sleep(300); }
  return { level: lvl(), pose, ids };
}

export async function reshoot(list, what = '') {
  const out = [];
  for (const { id, pose } of list) { await settle(pose); out.push(await window.__improve.capture({ q: 'KeyQ', w: 'KeyW', e: 'KeyE' }[id.split('-')[1]] || 'KeyQ', { silent: true, roundOf: id, what, pose })); await sleep(300); }
  return out;
}

// what is at these screen points (0–1 coordinates of the frame) → object name chain + material, for finding the culprit of a finding
export async function probe(pose, pts) {
  await settle(pose);
  const THREE = await import('three'), v = window.__vzbura || window.__prolog;
  const cam = v?.camera, scene = v?.scene;
  const rc = new THREE.Raycaster();
  return pts.map(([x, y]) => {
    rc.setFromCamera({ x: x * 2 - 1, y: 1 - y * 2 }, cam);
    const h = rc.intersectObject(scene, true).filter((q) => q.object.visible).slice(0, 3);
    return h.map((q) => { const ch = []; for (let o = q.object; o && ch.length < 6; o = o.parent) ch.push(o.name || o.type); const m = Array.isArray(q.object.material) ? q.object.material[0] : q.object.material; return { d: +q.distance.toFixed(2), chain: ch.join(' < '), mat: m?.name || m?.type, color: m?.color?.getHexString?.(), map: !!m?.map }; });
  });
}

// re-shoot items of this level (by id) at their stored pose → a new round each
export async function reshootIds(ids, what) {
  const q = await fetch('/improve/pipeline/queue.json?t=' + Date.now()).then((r) => r.json());
  return reshoot(q.items.filter((i) => ids.includes(i.id)).map((i) => ({ id: i.id, pose: i.pose })), what);
}
