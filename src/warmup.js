// Leopoldovská vzbura — GPU warm-up behind the loading bar. WebGL takes a geometry, a texture or a shader to the GPU the
// first time it is drawn, so without this every new corner of the yard (and every new level of detail) hitched mid-game.
// Here everything is drawn once, through the real render (same targets, same shadow pass), before „Nastúpiť“.
// Nothing about the picture changes: all the flags are put back and a normal frame is drawn in the same task.
import { THREE } from './core.js';

export function warmUpGpu({ renderer, scene, render, time = 0, extraGeometries = [] }) {
  // geometries no mesh holds right now (the far levels of detail): plain stand-ins, only to get their buffers uploaded
  const stand = new THREE.Group(), mat = new THREE.MeshBasicMaterial();
  for (const g of new Set(extraGeometries)) if (g) stand.add(new THREE.Mesh(g, mat));
  scene.add(stand);

  const hidden = [], culled = [], emptyInstanced = [], darkLights = [];
  // the number of lights is part of every shader: a light that is off stays off, or the wrong variants get built
  scene.traverse((o) => {
    if (!o.isLight || !o.visible) return;
    for (let p = o.parent; p; p = p.parent) if (!p.visible) { darkLights.push(o); break; }
  });
  for (const l of darkLights) l.visible = false;
  scene.traverse((o) => {
    if (o.isLight) return;
    if (!o.visible) { hidden.push(o); o.visible = true; }
    if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    if (o.isInstancedMesh && o.count === 0) { emptyInstanced.push(o); o.count = 1; }
  });

  try {
    renderer.shadowMap.needsUpdate = true;
    render(time);
  } finally {
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    for (const o of emptyInstanced) o.count = 0;
    for (const l of darkLights) l.visible = true;
    scene.remove(stand);
    mat.dispose();
  }
  renderer.shadowMap.needsUpdate = true;
  render(time);
}
