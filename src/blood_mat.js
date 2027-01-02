// Blood and bandages on a man's own clothes and skin: a shader laid over his materials, in the space of the bind pose, so it moves with the cloth.
// (By itself, without the game's world: the admin draws the same men.)
import * as THREE from 'three';

const N = 6;
/** Lets a man's materials carry wounds. → { add(p, r) → index, set(i, r), bandage(i, axis, centre, w) }, all in the space of the bind pose. */
export function bloodable(list) {
  const u = { uWn: { value: 0 }, uW: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, uWb: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, uWc: { value: Array.from({ length: N }, () => new THREE.Vector3()) } };
  for (const m of new Set(list)) {
    const was = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
    m.onBeforeCompile = (s, r) => { was.call(m, s, r); Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBindP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBindP = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBindP; uniform int uWn; uniform vec4 uW[${N}]; uniform vec4 uWb[${N}]; uniform vec3 uWc[${N}]; float gBlood = 0.0;
float bh( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float bn( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( bh( i ), bh( i + vec3( 1, 0, 0 ) ), f.x ), mix( bh( i + vec3( 0, 1, 0 ) ), bh( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( bh( i + vec3( 0, 0, 1 ) ), bh( i + vec3( 1, 0, 1 ) ), f.x ), mix( bh( i + vec3( 0, 1, 1 ) ), bh( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
if ( uWn > 0 ) { float n = 0.55 * bn( vBindP * 34.0 ) + 0.3 * bn( vBindP * 90.0 ) + 0.15 * bn( vBindP * 260.0 ), hole = 0.0, gauze = 0.0;
  for ( int i = 0; i < ${N}; i ++ ) { if ( i >= uWn ) break; vec3 q = vBindP - uW[i].xyz; float w = uW[i].w, d = length( vec3( q.x, q.y * ( q.y < 0.0 ? 0.62 : 1.2 ), q.z ) ), r = w * ( 0.55 + 0.9 * n );
    gBlood = max( gBlood, smoothstep( r, r * 0.7, d ) ); hole = max( hole, smoothstep( 0.0075, 0.0045, length( q ) ) );
    float b = length( uWb[i].xyz ); vec3 ax = uWb[i].xyz / max( b, 0.001 ), c = vBindP - uWc[i]; float a = abs( dot( q, ax ) ); c -= ax * dot( c, ax ); if ( b > 0.5 && a < 0.07 && length( c ) < uWb[i].w ) { gauze = max( gauze, smoothstep( 0.056, 0.052, a + 0.006 * bn( vBindP * 60.0 ) ) ); if ( a < 0.058 ) { hole = 0.0; gBlood = mix( gBlood, 0.75 * smoothstep( 0.035, 0.012, length( q ) + 0.02 * n ), gauze ); } } }
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.52, 0.5, 0.45 ) * ( 0.8 + 0.3 * bn( vBindP * 420.0 ) ), gauze );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.085, 0.0045, 0.004 ) * ( 0.65 + 0.6 * n ), 0.94 * gBlood ); diffuseColor.rgb *= 1.0 - 0.93 * hole; }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.36, 0.8 * gBlood );'); };
    const k = key(); m.customProgramCacheKey = () => k + 'krv';
  }
  return {
    n: 0,
    add(p, r) { const i = Math.min(N - 1, this.n++); u.uW.value[i].set(p.x, p.y, p.z, r); u.uWb.value[i].set(0, 0, 0, 0); u.uWn.value = Math.min(N, this.n); return i; },
    set(i, r) { u.uW.value[i].w = r; },
    /** Gauze round the limb: `centre` on its axis, `w` how far from the axis his cloth can be (the other leg is not in it). */
    bandage(i, axis, centre, w) { u.uWc.value[i].copy(centre); u.uWb.value[i].set(axis.x, axis.y, axis.z, w); },
  };
}
