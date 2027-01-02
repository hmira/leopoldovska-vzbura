// Kanál K-7 — surface recipes for the GPU texture baker (ug_render.bakeSet). Each defines H (height), ALB (linear
// albedo), ROUGH, AO over uv; the u axis tiles, a v axis marked 999 does not.
// Precast concrete: smooth steel-formwork faces with bug holes, a segment joint every 2 m that leaches calcite and
// rust, drip streaks, a wet dark band and slime at the bottom, a tide line where the flow usually stands.

const COMMON = /* glsl */`
float jd(vec2 uv, float len){ return abs(mod(uv.x * len + 1.0, 2.0) - 1.0); }   // metres to the nearest joint (every 2 m)
float pits(vec2 uv, vec2 k){ vec2 q = uv * k; float c = cells(q, k); float on = step(0.8, hash12(floor(q) + 3.7)); return on * smoothstep(0.17, 0.05, c); }
`;

export const WALL = COMMON + /* glsl */`
const vec2 SZ = vec2(4.0, 2.4);
float streaks(vec2 uv){
  // individual drip runs, not stretched noise (that read as a barcode / wood grain): a 4 cm column grid, ~1 in 6 columns
  // carries a run that starts at a random height, wanders a little, fades and breaks up as it goes down
  const float COLS = 100.;
  float y = uv.y;
  float x = uv.x * COLS + 0.6 * (vnoise(vec2(uv.x * 25., y * 5.), vec2(25., 999.)) - 0.5);
  float id = mod(floor(x), COLS);
  float on = step(0.83, hash12(vec2(id, 4.1))) * (0.35 + 0.65 * smoothstep(0.4, 0.75, vnoise(vec2(uv.x * 12., 0.5), vec2(12., 999.))));
  float w = 0.08 + 0.22 * hash12(vec2(id, 9.3));
  float core = smoothstep(w, w * 0.25, abs(fract(x) - 0.5));
  float start = 0.5 + 0.48 * hash12(vec2(id, 2.2)), len = 0.15 + 0.6 * hash12(vec2(id, 5.5));
  float t = (start - y) / len;
  float fade = step(0., t) * smoothstep(1., 0.15, t);
  float broken = smoothstep(0.25, 0.6, vnoise(vec2(id * 7.3, y * 30.), vec2(999., 999.)));
  return on * core * fade * (0.45 + 0.55 * broken);
}
float calc(vec2 uv){
  float near = smoothstep(0.48, 0.025, jd(uv, SZ.x));
  float n = fbm(vec2(uv.x * 160., uv.y * 24.), vec2(160., 999.), 4) * 1.15 - 0.05;    // calcite runs ~4:1, not hair-thin lines down the whole wall
  float n2 = fbm(uv * vec2(40., 30.), vec2(40., 999.), 3);
  return near * smoothstep(0.4, 0.78, n) * smoothstep(0.05, 0.75, uv.y + 0.45 * n2 - 0.15);
}
float rust(vec2 uv){
  float near = smoothstep(0.36, 0.0, abs(jd(uv, SZ.x) - 0.12));
  float n = fbm(vec2(uv.x * 120., uv.y * 20.), vec2(120., 999.), 4) * 1.15 - 0.05;
  float pipeDrip = smoothstep(0.8, 0.97, vnoise(vec2(uv.x * 110., uv.y * 1.8 + 3.1), vec2(110., 999.)))   // a few runs under the clamps, not a striped band
                 * smoothstep(0.55, 0.85, vnoise(vec2(uv.x * 16., 0.3), vec2(16., 999.)))
                 * smoothstep(0.25, 0.68, uv.y) * smoothstep(0.86, 0.66, uv.y);
  float jRust = near * smoothstep(0.64, 0.88, n) * smoothstep(0.22, 0.82, uv.y) * step(0.45, hash12(vec2(floor(uv.x * 2.), 1.)));
  return clamp(jRust + pipeDrip * 0.55, 0., 1.);
}
float tieHole(vec2 uv){
  vec2 q = vec2(fract(uv.x * 2. + 0.25) - 0.5, uv.y - 0.52);
  float d = length(q * vec2(2.0, 2.4));
  return smoothstep(0.055, 0.022, d);
}
float wetLow(vec2 uv){ float y = uv.y * SZ.y; float e = 0.6 + 0.22 * fbm(vec2(uv.x * 14., 0.5), vec2(14., 999.), 4); return smoothstep(e + 0.08, e - 0.14, y); }
float algae(vec2 uv){ float y = uv.y * SZ.y; float e = 0.26 + 0.13 * fbm(vec2(uv.x * 24., 1.5), vec2(24., 999.), 4); return smoothstep(e + 0.05, e - 0.08, y) * (0.55 + 0.45 * fbm(uv * vec2(80., 40.), vec2(80., 999.), 4)); }
float tide(vec2 uv){ float y = uv.y * SZ.y; float t = 0.68 + 0.05 * (vnoise(vec2(uv.x * 30., 0.), vec2(30., 999.)) - 0.5); return exp(-pow((y - t) / 0.018, 2.)); }
float H(vec2 uv){
  float h = fbm(uv * vec2(24., 14.), vec2(24., 999.), 5) * 0.45 + fbm(uv * vec2(220., 132.), vec2(220., 999.), 3) * 0.13;
  h -= pits(uv, vec2(420., 252.)) * 0.13;
  h -= smoothstep(0.018, 0.004, jd(uv, SZ.x)) * 0.44;
  h -= tieHole(uv) * 0.28;
  h += calc(uv) * 0.18 + streaks(uv) * 0.045;
  return h;
}
vec3 ALB(vec2 uv){
  float n = fbm(uv * vec2(10., 6.), vec2(10., 999.), 5);
  vec3 c = vec3(0.35, 0.345, 0.325) * (0.74 + 0.5 * n);
  c *= mix(vec3(1.), vec3(1.08, 0.95, 0.8), smoothstep(0.38, 0.8, fbm(uv * vec2(4., 3.) + 3., vec2(4., 999.), 4)));
  c *= 1. - 0.22 * streaks(uv);
  c = mix(c, vec3(0.72, 0.7, 0.64), calc(uv) * 0.85);
  c = mix(c, vec3(0.28, 0.11, 0.042), rust(uv) * 0.78);
  c *= 1. - 0.58 * wetLow(uv);
  c = mix(c, vec3(0.028, 0.044, 0.02), algae(uv));
  c = mix(c, vec3(0.12, 0.088, 0.048), tide(uv) * 0.8);
  c *= mix(0.24, 1., smoothstep(0.004, 0.024, jd(uv, SZ.x)));
  c *= 1. - tieHole(uv) * 0.65;
  c *= 1. - pits(uv, vec2(420., 252.)) * 0.48;
  return c;
}
float ROUGH(vec2 uv){
  float r = 0.89 - 0.14 * fbm(uv * vec2(30., 20.), vec2(30., 999.), 3);
  r = mix(r, 0.42, streaks(uv) * 0.7);       // damp, not varnished: a mirror finish here read as wood grain
  r = mix(r, 0.4, calc(uv) * 0.55);
  r = mix(r, 0.72, rust(uv) * 0.52);
  r = mix(r, 0.11, wetLow(uv));
  r = mix(r, 0.18, algae(uv));
  return r;
}
float AO(vec2 uv){
  float j = mix(0.38, 1., smoothstep(0.004, 0.045, jd(uv, SZ.x)));
  float p = 1. - pits(uv, vec2(420., 252.)) * 0.35 - tieHole(uv) * 0.45;
  float low = mix(0.72, 1., smoothstep(0.0, 0.18, uv.y));
  return clamp(j * p * low, 0.25, 1.);
}
`;

export const CEIL = COMMON + /* glsl */`
const vec2 SZ = vec2(4.0, 2.4);
float drips(vec2 uv){ float near = smoothstep(0.6, 0.04, jd(uv, SZ.x)); vec2 q = uv * vec2(110., 66.); float c = cells(q, vec2(110., 66.)); return near * smoothstep(0.18, 0.05, c) * step(0.8, hash12(floor(q) + 9.1)); }
// water seeps in at the joints between the precast slabs and spreads a little way out: damp, not a mirror
float wet(vec2 uv){ float j = smoothstep(0.32, 0.0, jd(uv, SZ.x) + 0.18 * (fbm(uv * vec2(14., 9.), vec2(14., 999.), 4) - 0.5)); return clamp(j * 0.85 + smoothstep(0.6, 0.78, fbm(uv * vec2(8., 5.), vec2(8., 999.), 5)) * 0.5, 0., 1.); }
// lime bloom: a crusty white tide-line along the joints, where the seeping water dries
float bloom(vec2 uv){ float d = jd(uv, SZ.x), e = 0.05 + 0.07 * fbm(uv * vec2(40., 24.), vec2(40., 999.), 4); return smoothstep(e, e * 0.4, d) * smoothstep(0.004, 0.012, d) * smoothstep(0.35, 0.6, fbm(uv * vec2(70., 40.) + 3., vec2(70., 999.), 4)); }
// rebar too close to the soffit: rust bleeding through in lines across the slab, here and there spalled
float rust(vec2 uv){ float bar = smoothstep(0.012, 0.0, abs(fract(uv.y * 12.) - 0.5) / 12.); float on = smoothstep(0.62, 0.8, fbm(vec2(uv.x * 30., floor(uv.y * 12.) * 3.7), vec2(30., 999.), 4)); return bar * on; }
float H(vec2 uv){
  float h = fbm(uv * vec2(24., 14.), vec2(24., 999.), 5) * 0.45 - pits(uv, vec2(420., 252.)) * 0.1;
  h -= smoothstep(0.016, 0.005, jd(uv, SZ.x)) * 0.35;
  h += bloom(uv) * 0.18 - rust(uv) * 0.12;
  return h + drips(uv) * 0.35;
}
vec3 ALB(vec2 uv){
  float n = fbm(uv * vec2(10., 6.), vec2(10., 999.), 5);
  vec3 c = vec3(0.3, 0.297, 0.28) * (0.75 + 0.5 * n);
  c *= 1. - 0.35 * smoothstep(0.35, 0.8, fbm(uv * vec2(6., 4.) + 7., vec2(6., 999.), 4));   // soot
  c *= 1. - 0.3 * wet(uv);
  c = mix(c, vec3(0.3, 0.13, 0.05), rust(uv) * 0.7);
  c = mix(c, vec3(0.58, 0.57, 0.53), bloom(uv) * 0.7);
  c = mix(c, vec3(0.6, 0.59, 0.55), drips(uv) * 0.6);
  c *= mix(0.28, 1., smoothstep(0.005, 0.022, jd(uv, SZ.x)));
  return c * (1. - pits(uv, vec2(420., 252.)) * 0.45);
}
float ROUGH(vec2 uv){ return mix(mix(mix(0.88, 0.55, wet(uv)), 0.95, bloom(uv)), 0.12, drips(uv)); }
float AO(vec2 uv){ return clamp(mix(0.42, 1., smoothstep(0.004, 0.04, jd(uv, SZ.x))) * (1. - pits(uv, vec2(420., 252.)) * 0.3), 0.3, 1.); }
`;

export const FLOOR = COMMON + /* glsl */`
const vec2 SZ = vec2(4.0, 0.8);
float puddle(vec2 uv){ float n = fbm(uv * vec2(9., 2.) + vec2(3.1, 0.), vec2(9., 999.), 5); return smoothstep(0.47, 0.5, n + 0.07 - uv.y * 0.12); }
float damp(vec2 uv){ float n = fbm(uv * vec2(9., 2.) + vec2(3.1, 0.), vec2(9., 999.), 5); return smoothstep(0.4, 0.52, n + 0.07 - uv.y * 0.1); }
float sludge(vec2 uv){ return smoothstep(0.2, 0.02, uv.y + 0.12 * (fbm(vec2(uv.x * 40., 0.), vec2(40., 999.), 4) - 0.5)); }
float agg(vec2 uv){ vec2 k = vec2(500., 100.); return smoothstep(0.38, 0.12, cells(uv * k, k)); }
float H(vec2 uv){
  float h = fbm(uv * vec2(30., 6.), vec2(30., 999.), 5) * 0.4 + agg(uv) * 0.3 + fbm(uv * vec2(300., 60.), vec2(300., 999.), 3) * 0.12;
  h -= smoothstep(0.02, 0.006, jd(uv, SZ.x)) * 1.2;
  return mix(h, 0.25, puddle(uv));
}
vec3 ALB(vec2 uv){
  float n = fbm(uv * vec2(12., 3.), vec2(12., 999.), 5);
  vec3 c = vec3(0.3, 0.29, 0.27) * (0.7 + 0.5 * n);
  c *= mix(0.85, 1.25, agg(uv) * hash12(floor(uv * vec2(500., 100.))));
  c *= 1. - 0.35 * smoothstep(0.8, 1., uv.y);
  c = mix(c, vec3(0.08, 0.065, 0.045), sludge(uv) * 0.9);
  c *= 1. - 0.35 * damp(uv) - 0.3 * puddle(uv);
  c *= mix(0.3, 1., smoothstep(0.005, 0.022, jd(uv, SZ.x)));
  return c;
}
float ROUGH(vec2 uv){ float r = 0.8 - 0.15 * fbm(uv * vec2(40., 8.), vec2(40., 999.), 3); r = mix(r, 0.28, damp(uv)); r = mix(r, 0.19, sludge(uv)); return mix(r, 0.02, puddle(uv)); }
float AO(vec2 uv){ return clamp(mix(0.35, 1., smoothstep(0.005, 0.05, jd(uv, SZ.x))) * (1. - 0.22 * sludge(uv)), 0.25, 1.); }
`;

export const CHAN = /* glsl */`
float H(vec2 uv){ return fbm(uv * vec2(20., 6.), vec2(20., 999.), 5) * 0.4; }
vec3 ALB(vec2 uv){
  float n = fbm(uv * vec2(14., 5.), vec2(14., 999.), 5);
  vec3 c = mix(vec3(0.075, 0.065, 0.042), vec3(0.05, 0.065, 0.03), smoothstep(0.4, 0.7, fbm(uv * vec2(60., 3.), vec2(60., 999.), 4)));
  return c * (0.7 + 0.6 * n);
}
float ROUGH(vec2 uv){ return 0.16 + 0.1 * fbm(uv * vec2(30., 8.), vec2(30., 999.), 3); }
float AO(vec2 uv){ return 1.; }
`;

// chamber: stacked precast rings, a joint every 0.5 m (v = (y + 0.3) / 3), three tiles round the circumference
export const RING = COMMON + /* glsl */`
float jh(vec2 uv){ float y = uv.y * 3.; return abs(mod(y + 0.25, 0.5) - 0.25); }
float below(vec2 uv){ float y = uv.y * 3.; return 0.5 - mod(y, 0.5); }   // how far under the joint above
float streaks(vec2 uv){
  float n = vnoise(vec2(uv.x * 600., uv.y * 9.), vec2(600., 999.)) * 0.6 + vnoise(vec2(uv.x * 150., uv.y * 4.), vec2(150., 999.)) * 0.6;
  float grp = smoothstep(0.5, 0.82, vnoise(vec2(uv.x * 18., floor(uv.y * 6.)), vec2(18., 999.)));
  return smoothstep(0.68, 0.95, n) * grp * exp(-below(uv) * 5.);
}
float algae(vec2 uv){ float y = uv.y * 3.; float e = 0.4 + 0.12 * fbm(vec2(uv.x * 24., 1.5), vec2(24., 999.), 4); return smoothstep(e + 0.05, e - 0.08, y); }
float wetLow(vec2 uv){ float y = uv.y * 3.; return smoothstep(0.95, 0.5, y); }
float H(vec2 uv){
  float h = fbm(uv * vec2(24., 18.), vec2(24., 999.), 5) * 0.45 - pits(uv, vec2(420., 315.)) * 0.1;
  return h - smoothstep(0.014, 0.004, jh(uv)) * 0.3;
}
vec3 ALB(vec2 uv){
  float n = fbm(uv * vec2(10., 8.), vec2(10., 999.), 5);
  vec3 c = vec3(0.35, 0.345, 0.325) * (0.75 + 0.5 * n);
  c = mix(c, vec3(0.62, 0.61, 0.57), streaks(uv) * 0.55);
  c *= 1. - 0.5 * wetLow(uv);
  c = mix(c, vec3(0.03, 0.042, 0.022), algae(uv));
  c *= mix(0.28, 1., smoothstep(0.005, 0.022, jh(uv)));
  return c * (1. - pits(uv, vec2(420., 315.)) * 0.45);
}
float ROUGH(vec2 uv){ float r = 0.82 - 0.1 * fbm(uv * vec2(30., 20.), vec2(30., 999.), 3); r = mix(r, 0.5, streaks(uv)); r = mix(r, 0.18, wetLow(uv)); return mix(mix(r, 0.24, algae(uv)), 0.88, smoothstep(0.02, 0.006, jh(uv))); }
float AO(vec2 uv){ return clamp(mix(0.4, 1., smoothstep(0.004, 0.04, jh(uv))) * (1. - pits(uv, vec2(420., 315.)) * 0.3), 0.3, 1.); }
`;

// the shafts: the same rings, dry — no standing water, so no slime and tide marks
export const SHAFT = RING.replace(/float algae\(vec2 uv\)\{.*\}/, 'float algae(vec2 uv){ return 0.; }').replace(/float wetLow\(vec2 uv\)\{.*\}/, 'float wetLow(vec2 uv){ return 0.35 * smoothstep(0.45, 0.75, fbm(uv * vec2(7., 5.), vec2(7., 999.), 5)); }');

// the yard: old asphalt, 8 m tile; aggregate, cracks, oil, big standing puddles
export const ASPHALT = /* glsl */`
float puddle(vec2 uv){ return smoothstep(0.55, 0.58, fbm(uv * 3. + 11., vec2(3.), 5)); }
float damp(vec2 uv){ return smoothstep(0.45, 0.56, fbm(uv * 3. + 11., vec2(3.), 5)); }
float crack(vec2 uv){ float n = fbm(uv * 6., vec2(6.), 5); return smoothstep(0.012, 0.0, abs(n - 0.5)) * smoothstep(0.4, 0.6, fbm(uv * 2. + 5., vec2(2.), 3)); }
float agg(vec2 uv){ vec2 k = vec2(1100.); return smoothstep(0.42, 0.1, cells(uv * k, k)); }
float H(vec2 uv){ float h = agg(uv) * 0.4 + fbm(uv * 40., vec2(40.), 4) * 0.3 - crack(uv) * 0.8; return mix(h, 0.3, puddle(uv)); }
vec3 ALB(vec2 uv){
  vec3 c = vec3(0.07, 0.068, 0.065) * (0.75 + 0.5 * fbm(uv * 20., vec2(20.), 4));
  c *= mix(0.8, 1.8, agg(uv) * hash12(floor(uv * 1100.)));
  c = mix(c, vec3(0.02, 0.018, 0.016), smoothstep(0.6, 0.75, fbm(uv * 5. + 2., vec2(5.), 4)) * 0.6);
  c *= 1. - 0.3 * damp(uv) - crack(uv) * 0.6;
  return c;
}
float ROUGH(vec2 uv){ float r = mix(0.82, 0.38, damp(uv)); return mix(r, 0.02, puddle(uv)); }
float AO(vec2 uv){ return 1.; }
`;

export const WATER = /* glsl */`
float H(vec2 uv){
  return fbm(uv * vec2(6., 3.), vec2(6., 3.), 5) * 0.7 + fbm(uv * vec2(40., 16.) + 3., vec2(40., 16.), 3) * 0.3;
}
`;

// cast-iron manhole lid: raised grid inside a plain rim, rust where feet do not polish it
export const IRON = /* glsl */`
float H(vec2 uv){
  vec2 p = uv - 0.5; float r = length(p);
  float rim = smoothstep(0.47, 0.465, r) * smoothstep(0.4, 0.405, r);
  vec2 g = abs(fract(p * 9. + 0.5) - 0.5);
  float grid = smoothstep(0.08, 0.04, min(g.x, g.y)) * step(r, 0.39);
  float boss = smoothstep(0.07, 0.06, r);
  return (rim + grid * 0.8 + boss) * 0.6 + fbm(uv * 30., vec2(30.), 3) * 0.08;
}
vec3 ALB(vec2 uv){
  float h = H(uv);
  vec3 c = vec3(0.05, 0.048, 0.045);
  float rust = smoothstep(0.45, 0.75, fbm(uv * 8., vec2(8.), 5)) * (1. - h);
  c = mix(c, vec3(0.2, 0.08, 0.03), rust * 0.8);
  return mix(c, vec3(0.16, 0.16, 0.155), smoothstep(0.4, 0.6, h) * 0.6);
}
float ROUGH(vec2 uv){ return mix(0.7, 0.35, smoothstep(0.4, 0.6, H(uv))); }
float AO(vec2 uv){ return mix(0.65, 1., smoothstep(0.1, 0.5, H(uv))); }
`;

// rusted sewer steel for barred gates, pipes and ladder rungs: flaking orange-brown oxide over dark wet iron
export const RUST = /* glsl */`
float scale(vec2 uv){ return fbm(uv * 10., vec2(10.), 5); }
float pit(vec2 uv){ vec2 k = vec2(28.); return smoothstep(0.28, 0.06, cells(uv * k, k)); }
float H(vec2 uv){
  float s = scale(uv);
  return s * 0.55 + fbm(uv * 48., vec2(48.), 4) * 0.25 - pit(uv) * 0.35;
}
vec3 ALB(vec2 uv){
  float s = scale(uv);
  float flake = smoothstep(0.38, 0.74, s);
  float wet = smoothstep(0.56, 0.78, fbm(uv * 5. + 4.2, vec2(5.), 4));
  vec3 steel = vec3(0.09, 0.092, 0.095);
  vec3 darkRust = vec3(0.14, 0.065, 0.032);
  vec3 brightRust = vec3(0.31, 0.115, 0.038);
  vec3 c = mix(steel, darkRust, smoothstep(0.2, 0.55, s));
  c = mix(c, brightRust, flake * (0.55 + 0.45 * fbm(uv * 24., vec2(24.), 3)));
  c *= 1. - 0.35 * pit(uv);
  c *= 1. - 0.35 * wet;
  return c;
}
float ROUGH(vec2 uv){
  float s = scale(uv);
  float wet = smoothstep(0.56, 0.78, fbm(uv * 5. + 4.2, vec2(5.), 4));
  float r = mix(0.42, 0.88, smoothstep(0.25, 0.72, s));
  return mix(r, 0.2, wet * 0.75);
}
float AO(vec2 uv){ return clamp(1. - pit(uv) * 0.45, 0.4, 1.); }
`;

/* The crawl through the collapse. One tile is 1.4 m. */
const VORO = /* glsl */`
vec3 voro(vec2 p, vec2 per){   // x: distance to the nearest point, y: distance to the cell border, z: the cell's id
  vec2 i = floor(p), f = fract(p), mr = vec2(0.), mg = vec2(0.); float md = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), c = mod(i + g, per), r = g + vec2(hash12(c + .5), hash12(c + 17.3)) * .86 + .07 - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; id = hash12(c + 5.7); }
  }
  float b = 9.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 g = mg + vec2(x, y), c = mod(i + g, per), r = g + vec2(hash12(c + .5), hash12(c + 17.3)) * .86 + .07 - f;
    if (dot(mr - r, mr - r) > 1e-5) b = min(b, dot(.5 * (mr + r), normalize(r - mr)));
  }
  return vec3(sqrt(md), b, id);
}
vec2 warp(vec2 uv, float a){ return uv + a * (vec2(fbm(uv * 13., vec2(13.), 4), fbm(uv * 13. + 5.3, vec2(13.), 4)) - .5); }
`;
// packed earth with what came down in it: lumps of concrete, brick, gravel
export const RUBBLE = VORO + /* glsl */`
vec4 stone(vec2 uv, float k, float on, float r){   // x mask, y dome, z id, w facet tilt
  vec3 v = voro(warp(uv, .13 / k) * k, vec2(k)); float e = v.y + .09 * (fbm(uv * k * 6., vec2(k * 6.), 4) - .5), m = smoothstep(r, r + .07, e) * step(on, v.z);
  return vec4(m, smoothstep(r, .42, e), fract(v.z * 37.), v.z);
}
float earth(vec2 uv){ return fbm(uv * 9., vec2(9.), 6) * .6 + fbm(uv * 90., vec2(90.), 4) * .35; }
float H(vec2 uv){
  float h = earth(uv) * .8; vec4 a = stone(uv, 7., .64, .1), b = stone(uv + .37, 16., .6, .12), c = stone(uv + .71, 43., .55, .15);
  h += c.x * (.12 + .25 * c.y);
  h = mix(h, .72 + .4 * b.y + .16 * b.z + .1 * fbm(uv * 60., vec2(60.), 4), b.x);
  h = mix(h, .85 + .42 * a.y + .25 * a.z + .35 * fbm(uv * 22., vec2(22.), 6), a.x);
  return h * 1.6;
}
vec3 kind(float id, vec2 uv){
  float n = fbm(uv * 40., vec2(40.), 5);
  vec3 c = id < .62 ? vec3(.235, .225, .205) : id < .84 ? vec3(.2, .095, .062) : vec3(.15, .14, .128);
  return c * (.5 + .8 * n) * (.85 + .3 * fract(id * 91.));
}
vec3 ALB(vec2 uv){
  float n = fbm(uv * 6., vec2(6.), 6), g = fbm(uv * 120., vec2(120.), 3);
  vec3 c = mix(vec3(.085, .06, .04), vec3(.15, .112, .076), n) * (.65 + .7 * g);
  vec4 a = stone(uv, 7., .64, .1), b = stone(uv + .37, 16., .6, .12), d = stone(uv + .71, 43., .55, .15);
  c = mix(c, kind(d.z, uv) * .85, d.x * .9); c = mix(c, kind(b.z, uv) * .95, b.x); c = mix(c, kind(a.z, uv), a.x);
  float dirt = smoothstep(.36, .6, fbm(uv * 11. + 3.3, vec2(11.), 6)); c = mix(c, vec3(.115, .086, .06) * (.6 + .8 * g), dirt * .85);     // the stones are smeared with earth
  return c;
}
float AO(vec2 uv){ vec4 a = stone(uv, 7., .64, .1), b = stone(uv + .37, 16., .6, .12); float edge = max(a.x * a.y, b.x * b.y); return mix(.55, 1., clamp(edge * 2.2 + earth(uv) * .5, 0., 1.)); }
float ROUGH(vec2 uv){ float w = smoothstep(.5, .72, fbm(uv * 4. + 1.7, vec2(4.), 5)); return mix(.95, .5, w * .8); }
`;
// the floor: trodden wet clay with gravel, water standing in the low places
export const MUD = VORO + /* glsl */`
float lows(vec2 uv){ return fbm(uv * 3. + 2.2, vec2(3.), 6); }
float pud(vec2 uv){ return smoothstep(.475, .45, lows(uv)); }
float drag(vec2 uv){ return fbm(vec2(uv.x * 5., uv.y * 46.), vec2(5., 46.), 5); }           // smeared along the way by everybody who came through
float grav(vec2 uv, out float id){ vec3 v = voro(warp(uv, .02) * 34., vec2(34.)); id = v.z; return smoothstep(.1, .2, v.y) * step(.9, v.z); }
float H(vec2 uv){ float id, g = grav(uv, id); float h = lows(uv) * 1.6 + drag(uv) * .5 + fbm(uv * 70., vec2(70.), 4) * .22 + g * .3; return mix(h, .72, pud(uv)); }
vec3 ALB(vec2 uv){
  float id, g = grav(uv, id); vec3 c = mix(vec3(.034, .025, .017), vec3(.072, .054, .037), fbm(uv * 8., vec2(8.), 6)) * (.7 + .6 * drag(uv));
  c = mix(c, vec3(.12, .105, .088) * (.35 + .45 * fract(id * 53.)), g * .6); return c * mix(1., .42, pud(uv));
}
float AO(vec2 uv){ return 1.; }
float ROUGH(vec2 uv){ float w = smoothstep(.62, .44, lows(uv)); return mix(mix(.78, .32, w), .04, pud(uv)); }
`;
// broken concrete: grey paste, the aggregate showing, dusty
export const BROKEN = VORO + /* glsl */`
float ag(vec2 uv, float k, out float id){ vec3 v = voro(uv * k, vec2(k)); id = v.z; return smoothstep(.06, .16, v.y) * step(.45, v.z); }
float H(vec2 uv){ float i, j; float a = ag(uv, 38., i), b = ag(uv + .3, 90., j); return fbm(uv * 8., vec2(8.), 6) * 1.5 + fbm(uv * 60., vec2(60.), 4) * .3 + a * (.1 + .28 * i) + b * .12; }
vec3 ALB(vec2 uv){
  float i, j; float a = ag(uv, 38., i), b = ag(uv + .3, 90., j); vec3 c = vec3(.24, .232, .212) * (.62 + .7 * fbm(uv * 10., vec2(10.), 6));
  c = mix(c, mix(vec3(.15, .14, .13), vec3(.3, .25, .19), fract(i * 17.)), a * .65); c = mix(c, vec3(.2) * (.6 + fract(j * 31.)), b * .4);
  return mix(c, vec3(.12, .09, .062), smoothstep(.45, .7, fbm(uv * 5. + 7., vec2(5.), 6)) * .65);
}
float AO(vec2 uv){ return 1.; }
float ROUGH(vec2 uv){ return .93 - .25 * smoothstep(.55, .75, fbm(uv * 3., vec2(3.), 4)); }
`;
// props: old bed boards and sleepers, grain along u
export const WOOD = /* glsl */`
float grain(vec2 uv){ float w = fbm(uv * vec2(3., 8.), vec2(3., 8.), 4); return fbm(vec2(uv.x * 5. + w * 1.0, uv.y * 64. + w * 5.), vec2(5., 64.), 5); }
float split(vec2 uv){ float n = fbm(vec2(uv.x * 4., uv.y * 26. + 1.5 * fbm(uv * vec2(6., 6.), vec2(6.), 3)), vec2(4., 26.), 4); return smoothstep(.035, 0., abs(n - .52)) * smoothstep(.45, .62, fbm(uv * vec2(3., 11.) + 3., vec2(3., 11.), 3)); }
float H(vec2 uv){ return grain(uv) * .9 + fbm(uv * vec2(20., 200.), vec2(20., 200.), 3) * .25 - split(uv) * 1.4; }
vec3 ALB(vec2 uv){
  float g = grain(uv); vec3 c = mix(vec3(.085, .055, .034), vec3(.23, .165, .105), smoothstep(.25, .8, g));
  c = mix(c, vec3(.17, .16, .145) * (.5 + g), .35 * smoothstep(.4, .7, fbm(uv * 5., vec2(5.), 4)));
  c = mix(c, vec3(.06, .045, .03), .75 * smoothstep(.5, .68, fbm(uv * 4. + 4., vec2(4.), 5)));
  return c * (1. - .85 * split(uv));
}
float AO(vec2 uv){ return 1. - .6 * split(uv); }
float ROUGH(vec2 uv){ return .88 - .3 * smoothstep(.5, .7, fbm(uv * 4. + 4., vec2(4.), 5)); }
`;
