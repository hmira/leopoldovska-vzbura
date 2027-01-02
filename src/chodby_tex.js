// Leopoldovská vzbura — Kapitola 7 „Zabarikádovaní“: surfaces of the Hrad's inside, baked on the GPU (ug_render.bakeSet).
// Read off the period footage of the storming: chalky grey-white lime plaster above, a yellow-beige oil-paint dado below
// with a thin line between them, cream gloss paint on the door, dusty orange brick under the plaster.
import { bakeSet } from './ug_render.js';
import { WOOD, RUST } from './ug_tex.js';

/* one tile = 6.4 m along the wall × 3.2 m up (v = 0 at the floor) */
const PLASTER = /* glsl */`
float line_(float a, float b, float w){ return smoothstep(w, w * .35, abs(a - b)); }
float hair(vec2 uv){ float n = fbm(uv * vec2(5., 3.) + 2.7, vec2(5., 999.), 6); float on = smoothstep(.52, .66, fbm(uv * vec2(4., 2.) + 9.1, vec2(4., 999.), 3)); return smoothstep(.0045, .0, abs(n - .5)) * on; }
float dado(vec2 uv){ return smoothstep(1.462, 1.458, uv.y * 3.2 + .004 * (fbm(vec2(uv.x * 60., 1.), vec2(60., 999.), 3) - .5)); }
float chip(vec2 uv){ float n = fbm(uv * vec2(34., 17.), vec2(34., 999.), 5), m = fbm(uv * vec2(6., 3.) + 4., vec2(6., 999.), 3); return smoothstep(.66, .69, n + .22 * (m - .5) + .1 * smoothstep(.5, .0, uv.y)) ; }
float drip(vec2 uv){ float x = uv.x * 90., id = floor(x); float on = step(.9, hash12(vec2(mod(id, 90.), 3.3))); float s = .35 + .6 * hash12(vec2(mod(id, 90.), 8.1)); return on * smoothstep(.4, .1, abs(fract(x) - .5)) * step(uv.y, s) * smoothstep(s - .55, s, uv.y); }
float H(vec2 uv){
  float d = dado(uv), h = fbm(uv * vec2(14., 7.), vec2(14., 999.), 5) * .7 + fbm(uv * vec2(190., 95.), vec2(190., 999.), 3) * mix(.2, .07, d);
  h += d * .06 - chip(uv) * .22 - hair(uv) * .35;
  h += line_(uv.y * 3.2, .11, .012) * .1;
  return h;
}
vec3 ALB(vec2 uv){
  float y = uv.y * 3.2, n = fbm(uv * vec2(6., 3.), vec2(6., 999.), 6), g = fbm(uv * vec2(80., 40.), vec2(80., 999.), 3), d = dado(uv);
  vec3 lime = vec3(.56, .55, .50) * (.8 + .34 * n) * (.94 + .12 * g);
  lime *= 1. - .2 * smoothstep(.55, .8, fbm(uv * vec2(3., 2.) + 6., vec2(3., 999.), 4));
  vec3 oil = mix(vec3(.46, .405, .265), vec3(.40, .36, .245), n) * (.92 + .14 * g);
  vec3 c = mix(lime, oil, d);
  c = mix(c, vec3(.17, .14, .1), line_(y, 1.462, .011) * .8);
  c = mix(c, vec3(.52, .49, .42) * (.7 + .5 * g), chip(uv) * mix(.35, .85, d));
  c *= 1. - .22 * drip(uv);
  float low = smoothstep(.75, .0, y);                                       // boots, mops, buckets
  c *= 1. - low * .38 * smoothstep(.3, .75, fbm(uv * vec2(22., 11.), vec2(22., 999.), 4) + .25 * low);
  c *= 1. - .3 * smoothstep(.62, .8, fbm(uv * vec2(9., 26.) + 1.3, vec2(9., 999.), 4)) * smoothstep(.5, 1.1, y) * smoothstep(1.9, 1.2, y);  // hands and shoulders
  c = mix(c, vec3(.1, .085, .065), smoothstep(.125, .115, y) * .85);
  c *= 1. - .8 * hair(uv);
  c *= mix(1., .72, smoothstep(2.85, 3.2, y));                             // soot under the ceiling
  return c;
}
float ROUGH(vec2 uv){ float d = dado(uv); return clamp(mix(.94, .4 + .24 * fbm(uv * vec2(18., 9.), vec2(18., 999.), 4), d) + chip(uv) * .4 * d, .3, .97); }
float AO(vec2 uv){ return 1. - .5 * hair(uv) - .25 * chip(uv); }
`;
/* raw lime plaster and masonry seen in a break; one tile = 1 m */
const RAW = /* glsl */`
float H(vec2 uv){ return fbm(uv * 9., vec2(9.), 6) * 1.5 + fbm(uv * 60., vec2(60.), 4) * .5 - smoothstep(.16, .05, cells(uv * 38., vec2(38.))) * .25; }
vec3 ALB(vec2 uv){ float n = fbm(uv * 7., vec2(7.), 6), g = fbm(uv * 90., vec2(90.), 3); vec3 c = mix(vec3(.36, .30, .215), vec3(.56, .50, .40), n) * (.72 + .5 * g); return mix(c, vec3(.30, .17, .105), .4 * smoothstep(.6, .8, fbm(uv * 5. + 3., vec2(5.), 4))); }
float ROUGH(vec2 uv){ return .95; }
float AO(vec2 uv){ return clamp(.55 + .8 * fbm(uv * 9., vec2(9.), 6), .4, 1.); }
`;
/* the face of old hand-moulded bricks: every instance takes its own part of the 1 m tile */
const BRICK = /* glsl */`
float lime_(vec2 uv){ return smoothstep(.5, .7, fbm(uv * 8. + 2., vec2(8.), 6)); }
float H(vec2 uv){ return fbm(uv * 16., vec2(16.), 6) * .9 + fbm(uv * 110., vec2(110.), 3) * .35 - smoothstep(.2, .05, cells(uv * 30., vec2(30.))) * .4 + lime_(uv) * .3; }
vec3 ALB(vec2 uv){ float n = fbm(uv * 11., vec2(11.), 5), g = fbm(uv * 100., vec2(100.), 3);
  vec3 c = mix(vec3(.30, .115, .06), vec3(.46, .215, .115), n) * (.7 + .55 * g); c = mix(c, vec3(.12, .065, .045), .55 * smoothstep(.6, .78, fbm(uv * 6. + 7., vec2(6.), 4)));
  return mix(c, vec3(.52, .46, .36) * (.75 + .4 * g), lime_(uv) * .62); }
float ROUGH(vec2 uv){ return .93; }
float AO(vec2 uv){ return clamp(.6 + .7 * fbm(uv * 16., vec2(16.), 5), .45, 1.); }
`;
/* worn terrazzo squares; one tile = 2.4 m, 8 × 8 squares */
const FLOOR = /* glsl */`
float seam(vec2 uv){ vec2 q = abs(fract(uv * 8. + .5) - .5) / 8. * 2.4; return min(q.x, q.y); }
float wear(vec2 uv){ return fbm(uv * 4., vec2(4.), 6); }
float H(vec2 uv){ vec2 id = floor(uv * 8.); return (hash12(id) - .5) * .25 + fbm(uv * 30., vec2(30.), 4) * .25 - smoothstep(.004, .0015, seam(uv)) * .7 - smoothstep(.62, .7, fbm(uv * 18. + 3., vec2(18.), 5)) * .25; }
vec3 ALB(vec2 uv){
  vec2 id = floor(uv * 8.); float ch = mod(id.x + id.y, 2.), g = hash12(floor(uv * 620.)), c1 = cells(uv * 150., vec2(150.));
  vec3 c = mix(vec3(.235, .215, .18), vec3(.165, .125, .1), ch) * (.88 + .24 * hash12(id + 3.));
  c = mix(c, vec3(.36, .34, .3) * (.5 + .8 * hash12(floor(uv * 150.))), smoothstep(.34, .22, c1) * .55); c *= .88 + .24 * g;
  c *= .62 + .62 * wear(uv); c = mix(c, vec3(.26, .24, .2), .4 * smoothstep(.55, .75, fbm(uv * 6. + 5., vec2(6.), 5)));      // plaster dust trodden in
  return c * mix(.35, 1., smoothstep(.0015, .005, seam(uv)));
}
float ROUGH(vec2 uv){ return clamp(.42 + .5 * wear(uv + .3), .4, .9); }
float AO(vec2 uv){ return mix(.5, 1., smoothstep(.0, .008, seam(uv))); }
`;
const CEIL = /* glsl */`
float H(vec2 uv){ return fbm(uv * 12., vec2(12.), 6) * .7 + fbm(uv * 120., vec2(120.), 3) * .15; }
vec3 ALB(vec2 uv){ float n = fbm(uv * 3., vec2(3.), 6); vec3 c = vec3(.47, .455, .41) * (.72 + .45 * n); float w = fbm(uv * 4. + 8., vec2(4.), 5); c = mix(c, vec3(.3, .22, .12), .55 * smoothstep(.02, .0, abs(w - .6)) + .22 * smoothstep(.6, .7, w)); return c; }
float ROUGH(vec2 uv){ return .95; }
float AO(vec2 uv){ return 1.; }
`;
/* gloss oil paint brushed over older coats: the cream of the door, tinted by the material for the rest of the ironwork */
const PAINT = /* glsl */`
float brush(vec2 uv){ return fbm(vec2(uv.x * 90., uv.y * 5.), vec2(90., 5.), 4); }
float bare(vec2 uv){ return smoothstep(.765, .79, fbm(uv * 14., vec2(14.), 6) + .06 * fbm(uv * 70., vec2(70.), 3)); }
float H(vec2 uv){ return brush(uv) * .16 + fbm(uv * 5., vec2(5.), 4) * .5 - bare(uv) * .25; }
vec3 ALB(vec2 uv){ float n = fbm(uv * 4., vec2(4.), 6); vec3 c = vec3(.92) * (.78 + .3 * n) * (.95 + .1 * brush(uv)); c *= 1. - .25 * smoothstep(.55, .75, fbm(vec2(uv.x * 26., uv.y * 4.), vec2(26., 4.), 4));
  return mix(c, vec3(.2, .13, .085), bare(uv)); }
float ROUGH(vec2 uv){ return clamp(.24 + .28 * fbm(uv * 9., vec2(9.), 5) + .5 * bare(uv), .2, .9); }
float AO(vec2 uv){ return 1. - .3 * bare(uv); }
`;
/* blue-striped ticking of the prison mattresses, stained; one tile = 0.9 m */
const TICKING = /* glsl */`
float H(vec2 uv){ return fbm(uv * 6., vec2(6.), 5) * 1.3 + fbm(uv * vec2(200., 200.), vec2(200.), 2) * .15; }
vec3 ALB(vec2 uv){ float s = fract(uv.x * 14.); vec3 c = mix(vec3(.5, .47, .4), vec3(.12, .16, .24), smoothstep(.02, .06, s) * smoothstep(.34, .3, s)); float w = fbm(uv * 3. + 2., vec2(3.), 6);
  c = mix(c, vec3(.32, .25, .14), .5 * smoothstep(.5, .7, w)); return c * (.75 + .35 * fbm(uv * 60., vec2(60.), 3)); }
float ROUGH(vec2 uv){ return .97; }
float AO(vec2 uv){ return 1.; }
`;

export function bakeTextures(renderer, low = false) {
  const k = low ? 0.5 : 1, B = (w, h, src, n) => bakeSet(renderer, w * k, h * k, src, n);
  return {
    plaster: B(3072, 1536, PLASTER, 2.6), raw: B(1024, 1024, RAW, 4), brick: B(1024, 1024, BRICK, 3), floor: B(2048, 2048, FLOOR, 1.6), ceil: B(1024, 1024, CEIL, 2),
    paint: B(1024, 1024, PAINT, 1.6), gloss: B(1024, 1024, PAINT.replace('.765, .79', '.8, .83').replace('.24 + .28', '.15 + .2'), 1.2), wood: B(1024, 1024, WOOD, 2.4), rust: B(512, 512, RUST, 3), ticking: B(512, 512, TICKING, 2),
  };
}
