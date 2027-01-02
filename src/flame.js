// Leopoldovská vzbura — flames: one instanced draw of upright sheets turned to the eye, torn by rising noise (the fire in the block, burning cars).
// attributes: at = foot of the sheet in the world + which goes out first (0) … last (1), sz = width, height, seed
import { THREE } from './core.js';

export const flameMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide,
  uniforms: { t: { value: 0 }, k: { value: 1 }, ex: { value: 1 } },
  vertexShader: `
    attribute vec4 at; attribute vec3 sz; varying vec2 vU; varying float vS, vK; uniform float t, k;
    void main(){
      vU = uv; vS = sz.z; vK = clamp(k * 1.5 - at.w * 0.5, 0.0, 1.0);
      vec2 d = normalize(cameraPosition.xz - at.xyz.xz); vec3 r = vec3(d.y, 0.0, -d.x);
      float h = sz.y * vK * (0.9 + 0.16 * sin(t * 6.3 + sz.z * 40.0) + 0.1 * sin(t * 13.1 + sz.z * 17.0));
      vec3 p = at.xyz + r * position.x * sz.x * (0.55 + 0.45 * vK) + vec3(0.0, position.y * h, 0.0);
      p += r * sin(t * 3.1 + sz.z * 30.0 + position.y * 3.0) * 0.07 * position.y;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: `
    varying vec2 vU; varying float vS, vK; uniform float t, ex;
    float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
    float fb(vec2 p){ return n2(p) * 0.5 + n2(p * 2.1 + 3.7) * 0.28 + n2(p * 4.3 + 9.1) * 0.15 + n2(p * 8.7) * 0.07; }
    void main(){
      float y = vU.y, s = vS * 57.0, x = (vU.x - 0.5) * 2.0;
      float w = fb(vec2(x * 1.3 + s, y * 1.6 - t * 1.5)) - 0.5; x += w * (0.35 + 1.1 * y);
      float n = fb(vec2(x * 2.2 + s * 1.7, y * 2.4 - t * 2.5));
      float body = 1.0 - smoothstep(0.0, 1.0, abs(x) / (0.92 - 0.62 * y));
      float f = body * 1.25 + (n - 0.5) * 1.5 - y * 1.02 - 0.05;
      float a = smoothstep(0.02, 0.34, f) * smoothstep(0.0, 0.07, y - 0.13 * x * x) * vK; if (a < 0.01) discard;
      float c = clamp(f * 1.25 + (0.35 - y) * 0.4, 0.0, 1.0);
      vec3 col = mix(vec3(0.62, 0.085, 0.008), vec3(1.35, 0.42, 0.045), smoothstep(0.08, 0.5, c)); col = mix(col, vec3(1.9, 1.15, 0.34), smoothstep(0.55, 1.0, c));
      gl_FragColor = vec4(col * a * 0.8 / ex, a * 0.55);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
/** Sheets of flame: list of [x, y, z, height, width, last]. */
export function flameMesh(list, mat) {
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1, 1, 6); q.translate(0, 0.5, 0);
  g.index = q.index; g.attributes.position = q.attributes.position; g.attributes.uv = q.attributes.uv;
  g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(([x, y, z, , , last]) => [x, y, z, last])), 4));
  g.setAttribute('sz', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(([, , , h, w]) => [w, h, Math.random()])), 3)); g.instanceCount = list.length;
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 4; m.layers.set(2); m.userData.noAO = true; return m;
}
