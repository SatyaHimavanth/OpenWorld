// ============================================================================
// shaders, written once in GLSL-lite (gpu.js turns them into WGSL for WebGPU)
// ============================================================================
// Rules that keep the WGSL conversion exact: explicit types, one declaration per statement, braces on every if / for,
// no ?: (use select(ifFalse, ifTrue, cond)), never assign to a parameter, no overloads, no out / inout, no swizzle
// assignment of more than one component, matching argument types for min / max / clamp / step / pow, float literals
// with a dot, && and || never mixed without brackets.
const SUN = (() => { const v = [0.62, 0.6, -0.5], l = hypot(...v); return v.map((c) => +(c / l).toFixed(4)); })();
// towards the sun as seen from under the water: the surface bends its light down (Snell, water 1.333)
const SUNW = (() => { const h = hypot(SUN[0], SUN[2]), s = h / 1.333, c = sqrt(1 - s * s); return [SUN[0] / h * s, c, SUN[2] / h * s].map((v) => +v.toFixed(4)); })();
const f1 = (x) => (Number.isInteger(x) ? x + '.' : String(x)); // a JS number as a GLSL float literal
const v4s = (n, a) => 'const vec4 ' + n + '[' + a.length + ']=vec4[' + a.length + '](' + a.map((p) => 'vec4(' + p.map(f1).join(',') + ')').join(',') + ');';

// ---------------------------------------------------------------- shared
const S_N = /*glsl*/`
float sat(float x) { return clamp(x, 0., 1.); }
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
float smax(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return max(a, b) + h * h * k * .25; }
float smin(float a, float b, float k) { return -smax(-a, -b, k); }
float hs(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
// h21, h31, h33: adapted from "Hash without Sine" by David Hoskins (MIT; see THIRD_PARTY_NOTICES.md)
float h21(vec2 p) { vec3 q = fract(vec3(p.x, p.y, p.x) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float h31(vec3 p) { vec3 q = fract(p * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 h33(vec3 p) { vec3 q = fract(p * vec3(.1031, .1030, .0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
float vn2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), u.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), u.x), u.y);
}
float vn(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); vec3 u = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1., 0., 0.)), u.x), mix(h31(i + vec3(0., 1., 0.)), h31(i + vec3(1., 1., 0.)), u.x), u.y),
             mix(mix(h31(i + vec3(0., 0., 1.)), h31(i + vec3(1., 0., 1.)), u.x), mix(h31(i + vec3(0., 1., 1.)), h31(i + vec3(1., 1., 1.)), u.x), u.y), u.z);
}
float fbm2(vec2 p, int n) { float a = .5; float s = 0.; vec2 q = p; for (int i = 0; i < n; i++) { s += a * vn2(q); q = q * 2.03 + vec2(17.1, 31.7); a *= .5; } return s / (1. - 2. * a); }
float fbm(vec3 p, int n) { float a = .5; float s = 0.; vec3 q = p; for (int i = 0; i < n; i++) { s += a * vn(q); q = q * 2.03 + vec3(17.1, 31.7, 5.3); a *= .5; } return s / (1. - 2. * a); }
float wor(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); float d = 9.;
  for (int x = -1; x <= 1; x++) { for (int y = -1; y <= 1; y++) { for (int z = -1; z <= 1; z++) {
    vec3 o = vec3(float(x), float(y), float(z)); vec3 r = o + h33(i + o) - f; d = min(d, dot(r, r));
  } } }
  return sqrt(d);
}
float seg2(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a; vec2 ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0., 1.); return length(pa - ba * h); }
float seg3(vec3 p, vec3 a, vec3 b) { vec3 pa = p - a; vec3 ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0., 1.); return length(pa - ba * h); }
`;
// the land's height: rolling meadows, hills, the lake basin, a ring of mountains (also drawn far out by W_FAR)
const S_LAND = /*glsl*/`
const vec3 LAKE = vec3(${LAKE.map(f1).join(',')});
${v4s('HILL', HILLS)}
float hgt(vec2 p) {
  float r = length(p);
  vec2 q = p + vec2(vn2(p * .0065 + 3.1), vn2(p * .0065 + 8.7)) * 24. - 12.;
  float h = 1. + 7.5 * fbm2(q * .0075, 3) + 2.2 * fbm2(q * .032 + 5., 2) + .35 * vn2(q * .15);
  ${REGION.land ? `h *= ${f1(REGION.land[0])};` : ''}
  for (int i = 0; i < ${HILLS.length}; i++) { vec4 k = HILL[i]; vec2 d = q - k.xy; h += k.w * exp(-dot(d, d) / (k.z * k.z)); }
  float lk = ss(LAKE.z + 14., LAKE.z - 4., length((q - LAKE.xy) * vec2(1., ${f1(REGION.land?.[1] ?? 1)})));
  h = mix(h, (-4.8 + 1.6 * vn2(q * .05)) * ${f1(REGION.land?.[2] ?? 1)}, lk);
  vec2 il = p - vec2(${ISLET.map(f1).join(',')});
  h = smax(h, 2.6 - .06 * dot(il, il), 2.);
  float m = ss(118., 200., r + 26. * vn2(q * .011));
  float rd = 1. - abs(fbm2(q * .0055 + 2., 4) * 2. - 1.);
  h += m * m * (26. + 150. * m * rd * rd) + m * 18. * fbm2(q * .03, 3);
  ${MAP_ID === 'canyon' ? 'h -= 2.8 * ss(15., 3., abs(p.x - sin(p.y * .05) * 13.)) * ss(14., -15., p.y);' : ''}
  ${MAP_ARENAS.map(([x, z, radius]) => `h = mix(h, 6., ss(${f1(radius + 6)}, ${f1(radius + 1)}, length(p - vec2(${f1(x)}, ${f1(z)}))));`).join('\n')}
  return smin(h, 56. + max(r - ${f1(CUT)}, 0.) * 1.6, 8.);
}
`;
const VS_FULL = /*glsl*/`void vsMain() { gl_Position = vec4(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID >> 1u) * 4 - 1), 0., 1.); }`;

// ---------------------------------------------------------------- load-time passes
const H_DU = /*glsl*/`struct DU { vec4 n; vec4 o; vec4 c; vec4 P[40]; };`;
// ground height at probe points, 16-bit fixed point in rg
const SH_PROBE = { h: H_DU, c: S_N + S_LAND, vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  float h = hgt(du.P[int(gl_FragCoord.x)].xy);
  float e = clamp((h + 64.) * 256., 0., 65535.);
  float hi = floor(e / 256.);
  return vec4(hi / 255., (e - hi * 256.) / 255., 0., 1.);
}` };
// density, 4 heights per texel: (d * 32 + 128) / 255, rock > 0. du: n = grid size + first y, o = origin + voxel size,
// c = counts of mesas, arches, holes, islands, P = their shapes (primBuffer)
const SH_DENS = { h: H_DU, c: S_N + S_LAND + /*glsl*/`
float dens(vec3 p, float h0, float sl) {
  vec3 w = vec3(fbm(p * .045 + 11., 2), fbm(p * .045 + 47., 2), fbm(p * .045 + 83., 2)) - .5;
  vec3 q = p + w * vec3(7., 3.5, 7.);
  float r = length(p.xz);
  float d = (h0 - p.y) / sqrt(1. + sl * sl);
  float rk = ss(.55, 1.3, sl);
  float dm = -1e3;
  int k = 0;
  for (int i = 0; i < int(du.c.x); i++) {
    vec4 a = du.P[k]; vec4 b = du.P[k + 1]; k += 2;
    float yr = clamp((p.y - h0) / max(b.y - h0, 1.), 0., 1.3);
    float e = seg2(q.xz, a.xy, a.zw) - b.x - b.z * ss(.3, .92, yr) - 3. * (1. - yr) * (1. - yr) + b.w * ss(0., .5, yr) * (1. - ss(.5, 1., yr));
    dm = smax(dm, smin(-e, b.y - p.y, 3.), 2.5);
  }
  rk = max(rk, ss(-3., 1., dm - d));
  d = smax(d, dm, 3.);
  for (int i = 0; i < int(du.c.y); i++) {
    vec4 a = du.P[k]; vec4 b = du.P[k + 1]; k += 2;
    vec3 t = p + w * 2.5 - a.xyz;
    float cs = cos(a.w); float sn = sin(a.w);
    vec3 tr = vec3(cs * t.x + sn * t.z, t.y / b.z, -sn * t.x + cs * t.z);
    float ar = b.y - length(vec2(length(tr.xy) - b.x, tr.z));
    rk = max(rk, ss(-2., .5, ar));
    d = smax(d, ar, 1.5);
  }
  for (int i = 0; i < int(du.c.w); i++) {
    vec4 a = du.P[k]; vec4 b = du.P[k + 1]; k += 2;
    float ri = length(q.xz - a.xz) / a.w;
    float top = a.y + 1.3 * (fbm2(q.xz * .09 + b.y * 10., 2) - .5) - 1.8 * ri * ri;
    float bot = a.y - b.x * sqrt(max(1. - ri * ri, 0.)) * (.65 + .55 * fbm(q * .12 + b.y * 10., 2));
    float di = smin(smin(top - p.y, p.y - bot, 1.5), (1. - ri) * a.w, 2.5);
    rk = max(rk, ss(-1., 1., di) * ss(top - 1.2, top - 3., p.y));
    d = smax(d, di, 1.);
  }
  float cutf = ss(${f1(CUT)}, ${f1(CUT - 10)}, r);
  rk = max(rk, ss(135., 170., r) * .85) * cutf;
  if (abs(d) < 7.) {
    float strata = abs(fract(p.y * .21 + w.y * 2.2) - .5) - .25;
    if (rk > .02) { d += rk * ((.5 - wor(q * .16)) * 3.2 + (.5 - wor(q * .43 + 7.)) * 1.1 + (fbm(q * .3, 3) - .5) * 2. + strata * 1.8); }
    d += (1. - rk) * cutf * (fbm(p * .35, 2) - .5) * .5;
  }
  for (int i = 0; i < int(du.c.z); i++) {
    vec4 a = du.P[k]; vec4 b = du.P[k + 1]; k += 2;
    d = smin(d, seg3(p + w * 1.5, a.xyz, b.xyz) - a.w, 1.5);
  }
  return select(d, -1., r > ${f1(CUT)});
}
`, vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 xz = du.o.xz + vec2(c) * du.o.w;
  float h0 = hgt(xz);
  float sl = length(vec2(hgt(xz + vec2(1.5, 0.)) - hgt(xz - vec2(1.5, 0.)), hgt(xz + vec2(0., 1.5)) - hgt(xz - vec2(0., 1.5)))) / 3.;
  vec4 o = vec4(0.);
  for (int k = 0; k < 4; k++) {
    int y = int(du.n.w) + k;
    float v = dens(vec3(xz.x, du.o.y + float(y) * du.o.w, xz.y), h0, sl);
    if (c.x == 0 || c.y == 0 || c.x >= int(du.n.x) - 1 || c.y >= int(du.n.z) - 1 || y >= int(du.n.y) - 1) { v = -1.; }
    o[k] = v;
  }
  return clamp(o * 32. + 128., vec4(0.), vec4(255.)) / 255.;
}` };
// tileable rock / bark / ground detail: rg = slope, b = height, a = mottling (also the cloud and gust noise)
const SH_DETAIL = { h: '', c: S_N + /*glsl*/`
float hp(vec2 p, float per) { return h31(vec3(p - per * floor(p / per), per)); }
float tn(vec2 p, float per) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hp(i, per), hp(i + vec2(1., 0.), per), u.x), mix(hp(i + vec2(0., 1.), per), hp(i + vec2(1., 1.), per), u.x), u.y);
}
float tf(vec2 uv, float per, int n) { float a = .5; float s = 0.; float pr = per; for (int i = 0; i < n; i++) { s += a * tn(uv * pr + float(i) * 7.3, pr); pr *= 2.; a *= .5; } return s / (1. - 2. * a); }
vec3 tw(vec2 p, float per) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 d = vec2(9.); float id = 0.;
  for (int x = -1; x <= 1; x++) { for (int y = -1; y <= 1; y++) {
    vec2 o = vec2(float(x), float(y)); vec2 c = i + o; vec2 cw = c - per * floor(c / per);
    vec3 hh = h33(vec3(cw, per)); vec2 r = o + hh.xy - f; float l = dot(r, r);
    if (l < d.x) { d.y = d.x; d.x = l; id = hh.z; } else if (l < d.y) { d.y = l; }
  } }
  return vec3(sqrt(d), id);
}
float H(vec2 uv) {
  vec2 wq = uv + .11 * (vec2(tf(uv, 3., 4), tf(uv + .5, 3., 4)) - .5);
  float f = tf(wq, 3., 8);
  float r1 = 1. - abs(tf(wq + 1.7, 5., 6) * 2. - 1.);
  float cr = min(abs(tf(wq + 4.1, 4., 5) * 2. - 1.) * 7., 1.);
  float cr2 = min(abs(tf(wq.yx + 2.3, 9., 4) * 2. - 1.) * 9., 1.);
  vec3 pt = tw(wq * 29., 29.);
  float pit = (1. - ss(0., .34, pt.x)) * step(.62, pt.z);
  return f * .5 + r1 * r1 * .24 + cr * cr2 * .26 - pit * .07;
}
`, vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  vec2 uv = gl_FragCoord.xy / 1024.; float e = 1. / 1024.;
  float h = H(uv);
  vec2 s = clamp(vec2(H(uv + vec2(e, 0.)) - H(uv - vec2(e, 0.)), H(uv + vec2(0., e)) - H(uv - vec2(0., e))) * 38.4, vec2(-1.), vec2(1.));
  return vec4(-s * .5 + .5, h, tf(uv + 3.7, 3., 5));
}` };
// animated water: r = caustics, ba = surface slope. The caustics: two nets of drifting cells (5 and 3 across the tile,
// wrapped, so the texture repeats without seams), their borders bent by a warp; dark cell cores, bright borders
const SH_WATER = { h: '', c: S_N + /*glsl*/`
// how far p is from the nearest border between cells
float cnet(vec2 p, float n, float t, float sd) {
  vec2 q = p * n; vec2 i = floor(q); vec2 f = q - i; float d1 = 9.; float d2 = 9.;
  for (int y = -1; y <= 1; y++) { for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y)); vec2 c = i + o;
    vec3 r = h33(vec3(c - n * floor(c / n), sd));
    float d = length(o + .5 + .38 * sin(vec2(t * (.6 + .5 * r.z) + 6.2831853 * r.x, t * (.6 + .5 * r.x) + 6.2831853 * r.y)) - f);
    d2 = min(d2, max(d1, d)); d1 = min(d1, d);
  } }
  return d2 - d1;
}
float caus(vec2 uv, float t) {
  vec2 a = 6.2831853 * vec2(2. * uv.y + uv.x, 2. * uv.x - uv.y); vec2 b = 6.2831853 * vec2(3. * uv.x - 5. * uv.y, 5. * uv.x + 3. * uv.y);
  vec2 w = uv + .059 * sin(a + vec2(.7, -.6) * t) + .017 * sin(b + vec2(1.1, -.9) * t);
  float e = cnet(w, 5., t, 1.);
  float dk = max(ss(.101, .71, e), .94 * ss(.1, .564, cnet(w.yx + vec2(.31, .17), 3., t * .8, 7.)));
  return 1.335 - .989 * dk + .999 * (1. - ss(0., .114, e));
}
const vec3 WK[10] = vec3[10](vec3(1., 2., 1.), vec3(-2., 1., .9), vec3(3., 1., .6), vec3(1., -4., .5), vec3(4., 3., .4), vec3(-3., 5., .32), vec3(6., -2., .28), vec3(5., 7., .2), vec3(-8., 3., .18), vec3(2., 11., .14));
`, vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  vec2 uv = gl_FragCoord.xy / ${f1(WATER)}; float t = wt.x;
  float c = caus(uv, t * 1.453);
  vec2 wu = uv + .02 * vec2(sin(6.2831853 * (uv.y * 2. + .1 * t)), cos(6.2831853 * (uv.x * 3. - .07 * t)));
  vec2 s = vec2(0.);
  for (int i = 0; i < 10; i++) {
    vec3 k = WK[i];
    s += k.xy * k.z * cos(dot(k.xy, wu) * 6.2831853 + t * (.5 + .35 * sqrt(length(k.xy))) * select(-1., 1., (i & 1) == 0) + float(i) * 1.7);
  }
  return vec4(c, c, s * .06);
}` };

// ---------------------------------------------------------------- scene: shared declarations and lighting
const S_H = /*glsl*/`
struct G { mat4 vp; mat4 sm; vec4 cam; vec4 right; vec4 up; vec4 fwd; vec4 res; vec4 mis; vec4 wnd; vec4 shk; vec4 sl[8]; vec4 rp[8]; vec4 weather; };
const vec3 SUN = vec3(${SUN.join(',')});
const vec3 SUNC = vec3(3.2, 2.95, 2.5);
const vec3 SKYZ = vec3(.13, .30, .74);
const vec3 SKYH = vec3(.52, .67, .86);
const float WL = ${f1(WL)};
const vec3 SUNW = vec3(${SUNW.join(',')});
const vec3 WEXT = vec3(.42, .14, .16);
const vec3 ROCK_TINT = vec3(${(REGION.rock || [1, 1, 1]).map(f1).join(',')});
const vec3 SOIL_TINT = vec3(${(REGION.soil || [1, 1, 1]).map(f1).join(',')});
const float TAU = 6.2831853;
const bool LOW = ${LV > 1};
const vec3 VO = vec3(${f1(OX)}, ${f1(OY)}, ${f1(OZ)});
const vec3 VSZ = vec3(384., 72., 384.);
`;
// g: camera + time (cam.w), mis: exposure, ray strength, draw-distance scale, camera under the water (1); wnd: wind
// direction xz, strength, when the camera last went through the water's surface; shk: ground-pound wave centre + start
// time; sl: slimes (centre, radius); rp: water ripples (x, z, start, strength). WEXT: the light water takes away per metre
const S_SC = S_LAND + /*glsl*/`
vec3 qrot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec2 huv(vec2 xz) { return ((xz - VO.xz) / ${f1(VS)} + .5) / vec2(${f1(NX)}, ${f1(NZ)}); }
vec2 wuv(vec2 xz) { return (xz - VO.xz) / VSZ.xz; }
vec4 vol(vec3 p) { return textureLod(tV, (p - VO) / VSZ, 0.); }
vec4 fin(vec3 c) { return vec4(min(max(c, vec3(0.)), vec3(40.)), 1.); }
vec3 skyCol(vec3 rd) {
  float y = max(rd.y, 0.); float mu = max(dot(rd, SUN), 0.);
  vec3 c = mix(SKYH, SKYZ, 1. - pow(1. - y, 3.));
  c += vec3(1., .62, .36) * (pow(mu, 5.) * .22 + pow(mu, 48.) * .45);
  return mix(c, vec3(.40, .43, .42), ss(0., -.3, rd.y));
}
vec3 fogCol(vec3 rd) { float mu = max(dot(rd, SUN), 0.); return mix(SKYH * vec3(.97, 1., 1.03), vec3(1., .84, .64), pow(mu, 6.) * .55); }
// light the water scatters towards the eye along rd: bright looking up and towards the sun, dark looking down, dimmer
// the deeper the camera is
vec3 wGlow(vec3 rd) {
  vec3 top = vec3(.022, .12, .11) * exp(-WEXT * max(WL - g.cam.y, 0.));
  return top * (mix(.18, 1., ss(-.7, .9, rd.y)) + SUNC * pow(sat(dot(rd, SUNW)), 5.) * .3);
}
vec3 wSeg(vec3 c, vec3 rd, float l) { vec3 tr = exp(-WEXT * l); return c * tr + wGlow(rd) * (1. - tr); }
// how much of the view ray to wp runs under the water
float wLen(vec3 wp) {
  vec3 v = wp - g.cam.xyz; float d = length(v); float ry = v.y / max(d, 1e-4);
  float ts = (WL - g.cam.y) / select(ry, 1e-5, abs(ry) < 1e-5);
  return select(select(0., d - clamp(ts, 0., d), wp.y < WL), select(d, clamp(ts, 0., d), wp.y > WL), g.mis.w > .5);
}
// what a glossy surface reflects: the sky, or the water around it
vec3 envCol(vec3 rd, vec3 p) { if (p.y < WL) { return wGlow(rd) * 1.5; } return skyCol(rd); }
// the air's haze and the water along the view ray: light from under the surface goes through water, then air (camera
// above); from the camera under the water only the part below the surface is water, and the air is hardly any
vec3 fog(vec3 c, vec3 wp) {
  vec3 v = wp - g.cam.xyz; float d = length(v); vec3 rd = v / max(d, 1e-4);
  bool cu = g.mis.w > .5; float lw = wLen(wp);
  vec3 o = c;
  if (!cu && lw > 0.) { o = wSeg(o, rd, lw); }
  float k = rd.y * .012;
  float od = (.0011 + g.weather.y * .015) * exp(-g.cam.y * .012) * select((1. - exp(-d * k)) / k, d, abs(k) < 1e-5);
  o = mix(o, fogCol(rd), select(1. - exp(-od), 0., cu && wp.y < WL));
  if (cu) { o = wSeg(o, rd, lw); }
  return o;
}
vec3 shUV(vec3 p) { vec4 s = g.sm * vec4(p, 1.); return vec3(s.x * .5 + .5, .5 + s.y * .5 * YF, s.z - .0005); }
float shadow1(vec3 p) { vec3 s = shUV(p); return tSh_cmp(s.xy, s.z); }
float shadow9(vec3 p) {
  vec3 s = shUV(p);
  if (LOW) { return tSh_cmp(s.xy, s.z); }
  float e = 1.5 / ${f1(SHADOW)}; float a = 0.;
  for (int x = -1; x <= 1; x++) { for (int y = -1; y <= 1; y++) { a += tSh_cmp(s.xy + vec2(float(x), float(y)) * e, s.z); } }
  return a / 9.;
}
// soft sun shadows and contact darkening from the slimes (spheres), which are not in the shadow map
float sphSh(vec3 p) {
  float s = 1.;
  for (int i = 0; i < 8; i++) {
    vec4 b = g.sl[i]; vec3 oc = b.xyz - p; float t = dot(oc, SUN);
    float d = sqrt(max(dot(oc, oc) - t * t, 0.)); float k = b.w * .2 + t * .06;
    s *= select(1., ss(b.w - k, b.w + k, d), t > 0. && b.w > 0.);
  }
  return s;
}
float sphAO(vec3 p, vec3 n) {
  float a = 1.;
  for (int i = 0; i < 8; i++) {
    vec4 b = g.sl[i]; vec3 d = b.xyz - p; float l2 = max(dot(d, d), 1e-4);
    a *= 1. - select(0., sat(dot(n, d) * b.w * b.w / (l2 * sqrt(l2))), b.w > 0.);
  }
  return a;
}
vec3 amb(vec3 n, float sky) { return mix(vec3(.15, .14, .11), vec3(.34, .48, .76), n.y * .5 + .5) * (.2 + .8 * sky); }
// gusts roll across the valley; displacement per metre of plant height
vec2 wind(vec2 p, float t) {
  float gust = textureLod(tD, (p - g.wnd.xy * t * 5.) * .011, 0.).a;
  float s = g.wnd.z * (.3 + 1.1 * ss(.35, .75, gust));
  float ph = dot(p, vec2(.13, .09));
  return g.wnd.xy * s * (.7 + .3 * sin(t * 1.9 + ph)) + vec2(sin(t * 2.6 + ph * 3.), cos(t * 2.1 + ph * 2.)) * .12 * s;
}
// plants pushed aside and pressed down by slimes, and blown outward by a ground pound
vec3 sPush(vec3 b, float h) {
  vec3 o = vec3(0.);
  for (int i = 0; i < 8; i++) {
    vec4 s = g.sl[i]; vec2 d = b.xz - s.xz; float l = length(d);
    float ov = sat((b.y + h - s.y + s.w) / max(h, .05)) * sat((s.y + s.w * 1.5 - b.y) / max(s.w, .05));
    float k = select(0., ss(s.w + h * .6, s.w * .2, l) * ov, s.w > 0.);
    vec2 dn = d / max(l, 1e-3) * k * h * .9;
    o += vec3(dn.x, -k * h * .6, dn.y);
  }
  vec2 d2 = b.xz - g.shk.xz; float l2 = length(d2); float age = g.cam.w - g.shk.w;
  float wv = ss(2.5, 0., abs(l2 - age * 14.)) * exp(-age * 1.4) * ss(20., 4., l2) * ss(4., 0., abs(b.y - g.shk.y)) * select(0., 1., age > 0. && age < 3.);
  vec2 dn2 = d2 / max(l2, 1e-3) * wv * h * .8;
  return o + vec3(dn2.x, -wv * h * .3, dn2.y);
}
// caustics on surfaces under the water (the waves focus the sunlight that comes down along SUNW)
vec3 caus(vec3 p) {
  vec2 q = p.xz + SUNW.xz * ((WL - p.y) / SUNW.y);
  vec3 a = vec3(texture(tW, q / 3.3 + vec2(.004, .0025)).r, texture(tW, q / 3.3).r, texture(tW, q / 3.3 - vec2(.004, .0025)).r);
  return min(pow(a, vec3(2.3)) * 5. * (.45 + texture(tW, q.yx / 6.9 + .37).r * 1.3), vec3(4.));
}
// a surface under the water: the light reaching it came down through the water (the view ray's part is in fog())
vec3 underwater(vec3 c, vec3 p) { return c * exp(-WEXT * max(WL - p.y, 0.) * 1.25); }
`;

// ---------------------------------------------------------------- terrain and props
// instance: a = position + scale, b = rotation, c = material, seed, texture scale, bob
// materials: 0 terrain, 1 rock, 2 bark, 3 birch bark, 4 mushroom cap, 5 mushroom stem, 6 lily pad, 7 standing stone
const VS_SOLID = /*glsl*/`
void vsMain() {
  vec3 w = a_a.xyz + qrot(a_b, a_p * a_a.w);
  w.y += sin(g.cam.w * .8 + a_c.y * 40.) * a_c.w;
  gl_Position = g.vp * vec4(w, 1.);
  v_wp = w; v_n = qrot(a_b, a_n.xyz); v_op = a_p * a_a.w + a_c.y * 37.; v_on = a_n.xyz; v_m = a_c; v_q = a_b; v_ao = a_n.w;
}`;
const SH_SOLID = { h: S_H, c: S_N + S_SC, a: 'vec3 a_p,vec4 a_n,vec4 a_a,vec4 a_b,vec4 a_c', v: 'vec3 v_wp,vec3 v_n,vec3 v_op,vec3 v_on,flat vec4 v_m,flat vec4 v_q,float v_ao', vs: VS_SOLID, fs: /*glsl*/`
struct TP { float h; float c; vec3 n; };
TP tri(vec3 p, vec3 n, float s) {
  vec3 w = pow(abs(n), vec3(4.)); w = w / (w.x + w.y + w.z);
  vec4 x = texture(tD, p.zy * s); vec4 y = texture(tD, p.xz * s); vec4 z = texture(tD, p.xy * s);
  TP o;
  o.h = x.b * w.x + y.b * w.y + z.b * w.z;
  o.c = x.a * w.x + y.a * w.y + z.a * w.z;
  vec2 a = x.rg * 2. - 1.; vec2 b = y.rg * 2. - 1.; vec2 c = z.rg * 2. - 1.;
  o.n = vec3(0., a.y, a.x) * w.x + vec3(b.x, 0., b.y) * w.y + vec3(c.x, c.y, 0.) * w.z;
  return o;
}
vec3 rockCol(vec3 op, vec3 on, vec3 n0, TP A, TP B, TP C, float hv, float under) {
  float st = op.y * .55 + A.h * 1.6 + B.c * 4.;
  float bed = hs(floor(st)); float sf = fract(st);
  vec3 rk = mix(vec3(.20, .19, .18), vec3(.36, .33, .28), sat(A.c * 1.5 - .25));
  rk = mix(rk, vec3(.30, .24, .17), bed * .5) * mix(.75, 1.15, bed) * (1. - .4 * ss(.12, 0., sf) * (1. - abs(on.y)));
  rk = mix(rk, vec3(.07, .12, .04) * (.6 + .8 * B.h), ss(.2, .75, n0.y) * ss(.35, .6, B.c * .6 + C.c * .4) * (1. - under));
  return rk * ROCK_TINT * (.3 + 1.1 * hv);
}
vec4 fsMain() {
  int mat = int(v_m.x + .5); float sd = v_m.y;
  float fl = select(-1., 1., gl_FrontFacing);
  vec3 on = normalize(v_on) * fl; vec3 n0 = normalize(v_n) * fl;
  float dist = length(v_wp - g.cam.xyz);
  float ts = select(1., v_m.z, mat >= 1);
  vec3 op = select(v_op, v_op * vec3(1., .22, 1.), mat == 2 || mat == 3);
  TP A = tri(op, on, .1 * ts); TP B = tri(op, on, .43 * ts); TP C = tri(op, on, 1.9 * ts);
  float fk = ss(14., 2., dist); TP F = tri(op, on, 6.7 * ts);
  float hv = A.h * .5 + B.h * .35 + C.h * .15;
  vec4 gm = texture(tM, huv(v_wp.xz)); vec4 hm = texture(tH, huv(v_wp.xz)); vec4 tr = texture(tT, wuv(v_wp.xz));
  vec3 alb = vec3(.5); float bump = 1.4; float gloss = .08; float wet = 0.; float soak = 0.; vec3 emi = vec3(0.); float sss = 0.; float under = 0.;
  if (mat == 0) {
    under = sat((hm.r - v_wp.y - .8) / 1.5);
    float rock = max(ss(.78, .56, n0.y + (B.c - .5) * .2), under);
    float snow = ss(${MAP_ID === 'snow' ? '5., 15.' : '43., 49.'}, v_wp.y + 5. * B.h) * ss(.5, .78, n0.y);
    float sand = gm.a * (1. - rock);
    float path = gm.r * (1. - rock) * (1. - sand);
    vec3 soil = mix(vec3(.060, .085, .025), vec3(.11, .13, .035), A.c) * (.7 + .6 * B.h);
    soil = mix(soil, vec3(.13, .09, .05) * (.7 + .6 * B.h), sat(gm.b * .6 + (1. - hm.a) * .4));
    vec3 dirt = mix(vec3(.15, .10, .055), vec3(.21, .15, .085), C.c) * (.75 + .4 * B.h);
    vec3 sandc = mix(vec3(.62, .55, .40), vec3(.36, .31, .23), ss(WL + .7, WL - .1, v_wp.y)) * (.85 + .3 * C.h);
    alb = mix(mix(mix(soil, dirt, path), sandc, sand) * SOIL_TINT, rockCol(v_op, on, n0, A, B, C, hv, under), rock);
    alb = mix(alb, vec3(.82, .86, .92) * (.85 + .2 * B.h), snow);
    bump = mix(mix(.9, .5, sand), 1.7, rock);
    gloss = mix(.05, .12, rock) + snow * .3;
    soak = ss(WL + .35, WL - .1, v_wp.y) * (1. - rock); // soaked ground is darker, and only the shore glistens
    wet = soak * ss(WL - .4, WL, v_wp.y);
  } else if (mat == 1) {
    alb = rockCol(v_op, on, n0, A, B, C, hv, 0.) * 1.1;
    alb = mix(alb, vec3(.55, .52, .3) * (.6 + .5 * C.h), ss(.62, .72, C.c) * .4);
    bump = 1.6;
  } else if (mat == 2) {
    float grv = ss(.35, .6, B.h * .7 + C.c * .4);
    alb = mix(vec3(.07, .05, .035), vec3(.19, .14, .09), grv) * (.75 + .4 * A.c);
    alb = mix(alb, vec3(.08, .13, .04), ss(.55, .9, n0.y) * ss(.4, .7, B.c) * .7);
    bump = 2.;
  } else if (mat == 3) {
    float mk = ss(.06, .02, abs(fract(v_op.y * 1.7 + B.c * .6) - .5) - .38) * ss(.45, .6, C.c);
    alb = mix(vec3(.74, .72, .66) * (.85 + .2 * B.h), vec3(.05, .05, .045), mk);
    gloss = .15; bump = .8;
  } else if (mat == 4) {
    float glow = step(.9, sd);
    vec2 sp = v_op.xz * 2.4 + vec2(v_op.y * .7, 0.);
    float dots = ss(.24, .17, length(fract(sp) - .5 + (h33(vec3(floor(sp), sd * 9.)).xy - .5) * .3));
    vec3 cap = select(mix(vec3(.62, .05, .03), vec3(.75, .32, .06), step(.55, sd)), vec3(.10, .25, .55), glow > .5);
    vec3 spot = select(vec3(.9, .86, .75), vec3(.55, .95, 1.), glow > .5);
    alb = mix(cap * (.75 + .3 * B.h), spot, dots * step(.5, v_ao));
    float gill = 1. - step(.5, v_ao);
    alb = mix(alb, mix(vec3(.75, .68, .55), vec3(.35, .7, .9), glow) * (.7 + .3 * sin(atan2(v_op.z, v_op.x) * 60.)), gill);
    emi = select(vec3(0.), vec3(.05, .35, .7) * (dots * step(.5, v_ao) + gill * .6) * (1.5 + .5 * sin(g.cam.w * 2. + sd * 40.)), glow > .5);
    gloss = .35; bump = .5; sss = .4;
  } else if (mat == 5) {
    alb = vec3(.80, .76, .66) * (.8 + .25 * C.h) * (.7 + .3 * v_ao);
    bump = .6; sss = .3;
  } else if (mat == 6) {
    float vein = ss(.04, 0., abs(fract(atan2(v_op.z - sd * 37., v_op.x - sd * 37.) * 2.2) - .5) - .45);
    alb = mix(vec3(.08, .26, .06), vec3(.14, .34, .08), C.c) * (1. - vein * .3);
    gloss = .6; bump = .3; sss = .3;
  } else {
    alb = vec3(.36, .36, .34) * (.6 + .6 * hv);
    alb = mix(alb, vec3(.55, .58, .25), ss(.55, .68, C.c * .6 + B.c * .5) * .6);
    alb = mix(alb, vec3(.6, .35, .1), ss(.66, .72, A.c) * .5);
    bump = 1.5;
  }
  // the slime trail: a wet, glossy streak tinted by the slime that made it (a rolling golem only flattens the grass)
  float tw = tr.a * ss(.01, .06, max(tr.r, max(tr.g, tr.b)));
  alb = mix(alb, alb * .6 + tr.rgb * .12, tw);
  wet = max(wet, tw);
  alb *= 1. - max(wet, soak) * .3; gloss = mix(gloss, .75, wet);
  vec3 N = normalize(qrot(v_q, normalize(on + (A.n * .85 + B.n * .65 + C.n * .45 * ss(60., 12., dist) + F.n * .5 * fk) * bump * (1. - wet * .6))));
  vec3 V = normalize(g.cam.xyz - v_wp);
  vec4 v1 = vol(v_wp + n0 * 1.5); vec4 v2 = vol(v_wp + n0 * 4.);
  float ao = (sat((v1.r - .5) * 6.) * .5 + sat((v2.r - .5) * 2.5) * .5 + .15) * ss(.1, .55, hv) * sphAO(v_wp, n0);
  vec3 E = SUNC * shadow9(v_wp + n0 * .3) * sphSh(v_wp);
  float ndl = sat(dot(N, SUN));
  vec3 c = alb * (E * (ndl + sss * sat(.4 - dot(N, SUN))) + amb(N, v1.g) * ao) + emi;
  vec3 H = normalize(V + SUN);
  c += E * pow(sat(dot(N, H)), mix(12., 90., gloss)) * gloss * ndl * 1.5;
  c += envCol(reflect(-V, N), v_wp) * ao * pow(1. - sat(dot(N, V)), 4.) * (.05 + gloss * .5);
  if (v_wp.y < WL) { c = underwater(c + alb * E * caus(v_wp) * .25, v_wp); }
  return fin(fog(c, v_wp));
}` };
const SH_SOLIDSH = { ...SH_SOLID, fs: undefined };

// ---------------------------------------------------------------- leaves: tree leaves, needles, blossom, bushes, reeds, ferns, roots
// instance: a = base + length, b = yaw, tilt (0 up), width, height in the tree (sway), c = type, seeds, curl (unorm8)
const leafVS = (rows, far) => /*glsl*/`
void vsMain() {
  float u = float(gl_VertexID & 1) * 2. - 1.;
  float v = float(gl_VertexID >> 1u) / ${f1(rows - 1)};
  int ty = int(a_c.x * 255. + .5); float s1 = a_c.y; float s2 = a_c.z;
  float t = g.cam.w; float len = a_a.w; float hA = a_b.w;
  float tilt = a_b.y + sin(t * (5. + s1 * 3.) + s2 * 40.) * .1 * g.wnd.z * select(1., .3, ty >= 6);
  float cy = cos(a_b.x); float sy = sin(a_b.x); float ct = cos(tilt); float st = sin(tilt);
  vec3 d = vec3(st * cy, ct, st * sy); vec3 pe = vec3(ct * cy, -st, ct * sy); vec3 sd = vec3(-sy, 0., cy);
  float k = (a_c.w - .3) * 2.4; float ka = select(k, .06, abs(k) < .06);
  float sK = sin(ka * v); float cK = cos(ka * v);
  vec3 c = a_a.xyz + len * (d * (sK / ka) + pe * ((1. - cK) / ka));
  vec3 N = normalize(pe * cK - d * sK);
  vec3 col = vec3(.1, .2, .05); vec2 shp = vec2(.85, .7); float trn = .8;
  if (ty == 0) { col = mix(mix(vec3(.10, .21, .04), vec3(.19, .29, .06), s1), vec3(.28, .30, .07), step(.85, s2)); }
  else if (ty == 1) { col = mix(vec3(.24, .34, .08), vec3(.34, .40, .10), s1); shp = vec2(.8, .65); }
  else if (ty == 2) { col = mix(vec3(.04, .11, .05), vec3(.07, .15, .06), s1); shp = vec2(.35, .35); trn = .4; }
  else if (ty == 3) { col = mix(vec3(.98, .58, .74), vec3(1., .86, .92), s2); shp = vec2(.95, .55); trn = 1.; }
  else if (ty == 4) { col = mix(mix(vec3(.75, .30, .05), vec3(.62, .12, .05), s1), vec3(.82, .58, .10), step(.6, s2)); }
  else if (ty == 5) { col = mix(vec3(.06, .15, .04), vec3(.11, .20, .05), s1); }
  else if (ty == 6) { col = mix(vec3(.24, .33, .10), vec3(.36, .40, .14), s1); shp = vec2(.25, .2); trn = .6; }
  else if (ty == 7) { col = vec3(.22, .12, .05); shp = vec2(1., .1); trn = .1; }
  else if (ty == 8) { col = mix(vec3(.14, .26, .05), vec3(.24, .33, .07), s1); shp = vec2(.4, .4); }
  else if (ty == 9) { col = mix(vec3(.11, .09, .05), vec3(.09, .15, .05), s1); shp = vec2(.3, .25); trn = .2; }
  else { col = mix(vec3(.08, .2, .05), vec3(.13, .26, .06), s1); shp = vec2(.6, .5); }
  float shape = pow(max(sin(3.14159 * pow(v, shp.x)), 0.), shp.y);
  float cd = distance(a_a.xyz, g.cam.xyz); float far = ${f1(far)} * g.mis.z;
  float fade = 1. - ss(far * .8, far, cd);
  vec3 p = c + sd * (u * a_b.z * .5 * shape * fade);
  vec2 sw = wind(a_a.xz, t) * (.02 * hA + v * len * .12);
  vec3 ps = sPush(a_a.xyz, len) * v;
  p += vec3(sw.x + ps.x, ps.y, sw.y + ps.z);
  gl_Position = g.vp * vec4(p, 1.);
  v_wp = p; v_n = normalize(N + sd * u * .45); v_uv = vec2(u, v); v_col = vec4(col, trn); v_sd = vec2(s1, s2);
}`;
const LEAF = { h: S_H, c: S_N + S_SC, a: 'vec4 a_a,vec4 a_b,vec4 a_c', v: 'vec3 v_wp,vec3 v_n,vec2 v_uv,flat vec4 v_col,flat vec2 v_sd', fs: /*glsl*/`
vec4 fsMain() {
  vec3 n = normalize(v_n); if (!gl_FrontFacing) { n = -n; }
  vec3 V = normalize(g.cam.xyz - v_wp);
  vec4 vv = vol(v_wp + vec3(0., .6, 0.));
  vec3 E = SUNC * shadow1(v_wp + SUN * .3) * sphSh(v_wp);
  float ndl = dot(n, SUN);
  vec4 lt = texture(tD, vec2(v_uv.x * .13 + v_sd.x * 3.7, v_uv.y * .8 + v_sd.y * 5.3));
  vec3 alb = v_col.rgb * (.75 + .25 * ss(0., .3, abs(v_uv.x))) * mix(.7, 1.1, v_uv.y) * (.7 + .5 * lt.b);
  float ao = .35 + .65 * sat((vv.r - .5) * 5.);
  vec3 c = alb * (E * max(ndl, 0.) + amb(n, vv.g) * ao * 1.1);
  c += alb * E * v_col.a * (max(-ndl, 0.) * .5 + pow(sat(dot(-V, SUN)), 3.) * .9) * vec3(1.05, 1.1, .7);
  vec3 H = normalize(V + SUN);
  c += E * pow(sat(dot(n, H)), 40.) * .18;
  if (v_wp.y < WL) { c = underwater(c, v_wp); }
  return fin(fog(c, v_wp));
}` };
const SH_LEAF = (rows, far) => ({ ...LEAF, vs: leafVS(rows, far) });
const SH_LEAFSH = { ...LEAF, vs: leafVS(3, 1e4), fs: undefined };

// ---------------------------------------------------------------- GPU grass and flowers, generated around the camera
// One instance per visible tile: a_t = tile corner x, z, blade spacing, ring (0-2 grass, 5-6 flowers). 32 x 32 blades
// per tile, each 5 rows of 2 vertices (indices from a shared pattern). Flower stems end at row 2; rows 3-4 are the head.
const SH_GRASS = { h: S_H, c: S_N + S_SC, a: 'vec4 a_t', v: 'vec3 v_wp,vec3 v_n,vec2 v_uv,flat vec4 v_c,flat vec4 v_f,float v_ao', vs: /*glsl*/`
void vsMain() {
  int b = gl_VertexID / 10; int vi = gl_VertexID - b * 10;
  float u = float(vi & 1) * 2. - 1.; int row = vi >> 1u; float v = float(row) * .25;
  bool fl = a_t.w > 4.5;
  vec2 cell = vec2(float(b & 31), float(b >> 5u));
  vec2 key = floor(a_t.xy / a_t.z + .5) + cell;
  vec3 r1 = h33(vec3(key, a_t.z * 7.31 + a_t.w));
  vec3 r2 = h33(vec3(key.yx * 1.37, 3.7 + a_t.w));
  vec2 base = a_t.xy + (cell + .2 + r1.xy * .6) * a_t.z;
  vec4 hm = textureLod(tH, huv(base), 0.);
  vec4 gm = textureLod(tM, huv(base), 0.);
  float dc = distance(base, g.cam.xz);
  float ring = a_t.w - select(0., 5., fl);
  vec2 rg = select(select(vec2(28., 78.), vec2(12., 32.), ring < 1.5), vec2(-9., 14.), ring < .5);
  float keep = ss(rg.x - 2., rg.x + 2., dc) * ss(rg.y * g.mis.z + 3., rg.y * g.mis.z - 3., dc);
  float dens = select(hm.a, gm.g * sat(hm.a * 2.), fl);
  float H = select((.16 + .5 * r1.z * r1.z) * (.45 + .55 * dens), .28 + .3 * r1.z, fl) * keep;
  if (r2.x > dens * select(1., .4, fl) || H < .01) { gl_Position = vec4(0., 0., 2., 1.); return; }
  float yaw = r2.z * TAU;
  vec3 g0 = vec3(base.x, hm.r - .05, base.y);
  vec2 lean = vec2(cos(yaw), sin(yaw)) * (.12 + .3 * r2.y);
  vec2 sw = wind(base, g.cam.w) * select(1., .45, fl);
  vec3 pu = sPush(g0, H);
  float tr = textureLod(tT, wuv(base), 0.).a * .8;
  vec2 tip = mix((lean + sw) * H + pu.xz, lean * H * 2.2, tr);
  float hy = mix(max(H + pu.y, H * .15), H * .3, tr);
  float sv = select(v, min(v * 2., 1.), fl);
  vec3 c = g0 + vec3(tip.x * sv * sv, hy * sv, tip.y * sv * sv);
  vec3 sd = vec3(-sin(yaw), 0., cos(yaw));
  vec3 tg = normalize(vec3(tip.x * 2. * sv, hy, tip.y * 2. * sv));
  vec3 vd = normalize(g.cam.xyz - c);
  sd = normalize(sd - vd * dot(sd, vd) * .6);
  float W = a_t.z * (.5 + .35 * r2.y) * select(1., .3, fl);
  vec3 p = c + sd * (u * W * .5 * (1. - sv * .85));
  vec3 n = normalize(cross(sd, tg));
  vec2 uv = vec2(u, v);
  if (fl && row >= 3) {
    vec3 top = g0 + vec3(tip.x, hy, tip.y);
    vec3 hn = normalize(vec3(tip.x * 2., 1., tip.y * 2.) + SUN * .4);
    vec3 ha = normalize(cross(hn, vec3(.6, .1, .8))); vec3 hb = cross(hn, ha);
    float w = float(row) * 2. - 7.;
    p = top + (ha * u + hb * w) * (.05 + .07 * r1.y) * keep;
    n = hn; uv = vec2(u, 3. + w);
  }
  vec3 gc = mix(vec3(.13, .24, .045), vec3(.24, .32, .07), r1.y);
  gc = mix(gc, vec3(.30, .30, .10), ss(.7, 1., r2.y) * .6);
  gc = mix(gc, vec3(.09, .2, .07), gm.b * .5);
  float pk = r1.x * 6.;
  vec3 fc = select(select(select(vec3(.95, .92, .85), vec3(1., .78, .15), pk > 1.), vec3(.95, .45, .7), pk > 2.5), select(vec3(.55, .35, .95), vec3(.35, .55, 1.), pk > 5.), pk > 4.);
  fc = select(fc, vec3(.9, .2, .12), pk > 5.6);
  gl_Position = g.vp * vec4(p, 1.);
  v_wp = p; v_n = n; v_uv = uv; v_c = vec4(gc, select(0., 1., fl)); v_f = vec4(fc, r1.z); v_ao = .35 + .65 * sv;
}`, fs: /*glsl*/`
vec4 fsMain() {
  vec3 n = normalize(v_n); if (!gl_FrontFacing) { n = -n; }
  bool head = v_uv.y > 2.;
  vec3 alb = v_c.rgb * mix(.4, 1.15, sat(v_uv.y));
  if (head) {
    vec2 q = vec2(v_uv.x, v_uv.y - 3.); float r = length(q);
    float pet = .6 + .38 * cos(atan2(q.y, q.x) * 5. + v_f.w * 6.);
    if (r > pet) { discard; }
    alb = select(v_f.rgb * (.65 + .35 * ss(0., pet, r)), vec3(.9, .62, .08), r < .2);
  }
  vec3 V = normalize(g.cam.xyz - v_wp);
  vec3 E = SUNC * shadow1(v_wp + SUN * .1) * sphSh(v_wp);
  float ndl = dot(n, SUN);
  vec4 vv = vol(v_wp + vec3(0., .4, 0.));
  float ao = v_ao * sphAO(v_wp, vec3(0., 1., 0.)) * (.4 + .6 * sat((vv.r - .5) * 4.));
  vec3 c = alb * (E * (max(ndl, 0.) * .7 + .22) * (.55 + .45 * v_ao) + amb(n, vv.g) * ao);
  c += alb * E * pow(sat(dot(-V, SUN)), 4.) * select(.7, .25, head) * v_ao;
  vec3 H = normalize(V + SUN);
  c += E * pow(sat(dot(n, H)), 30.) * .1 * v_ao;
  return fin(fog(c, v_wp));
}` };

// ---------------------------------------------------------------- sky with drifting clouds, far mountains
const SH_SKY = { h: S_H, c: S_N + S_SC, v: 'vec2 v_p', vs: /*glsl*/`
void vsMain() { vec2 p = vec2(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID >> 1u) * 4 - 1)); gl_Position = vec4(p, 1e-7, 1.); v_p = p; }`, fs: /*glsl*/`
vec4 fsMain() {
  vec3 rd = normalize(g.fwd.xyz + g.right.xyz * (v_p.x * g.right.w) + g.up.xyz * (v_p.y * g.up.w));
  vec3 c = skyCol(rd);
  float mu = dot(rd, SUN);
  c += vec3(1., .93, .8) * 60. * ss(.99965, .99985, mu);
  if (rd.y > .005) {
    vec2 q = rd.xz / (rd.y + .12) * 1.6 + g.wnd.xy * g.cam.w * .004;
    float n = texture(tD, q * .06).a * .6 + texture(tD, q * .17 + .31).a * .3 + texture(tD, q * .5 + .77).a * .1;
    float n2 = texture(tD, (q - SUN.xz * .9) * .06).a;
    float cov = ss(.48, .72, n) * ss(.005, .12, rd.y);
    vec3 cc = mix(vec3(.58, .63, .72), vec3(1.25, 1.18, 1.06), ss(.62, .4, n2)) + vec3(1., .7, .45) * pow(max(mu, 0.), 8.) * .8;
    c = mix(c, cc, cov * .92);
  }
  float dark = g.weather.x;
  vec3 moon = normalize(vec3(-.25, .6, .75));
  float ml = max(dot(rd, moon), 0.);
  float st = h31(floor(rd * 310.));
  float stars = ss(.994, 1., st) * ss(.02, .25, rd.y);
  vec3 nc = mix(vec3(.09, .16, .29), vec3(.022, .036, .083), ss(.01, .85, rd.y));
  nc += vec3(.68, .8, 1.) * (ss(.99975, .99985, ml) * 2. + pow(ml, 38.) * .16 + stars * 1.4) * (1. - g.weather.y);
  c = mix(c, nc, dark);
  if (g.mis.w > .5) { c = wSeg(c, rd, select(1e4, (WL - g.cam.y) / max(rd.y, 1e-4), rd.y > 0.)); } // seen from under the water
  return fin(c);
}` };
const SH_FAR = { h: S_H, c: S_N + S_SC, v: 'vec3 v_wp,vec3 v_n', vs: /*glsl*/`
void vsMain() {
  int ri = gl_InstanceID + (gl_VertexID & 1);
  float r = ${f1(CUT - 2)} * pow(1.075, float(ri));
  float an = float(gl_VertexID >> 1u) / 192. * TAU;
  vec2 xz = vec2(cos(an), sin(an)) * r;
  float e = max(r * .01, 1.);
  vec3 n = normalize(vec3(hgt(xz - vec2(e, 0.)) - hgt(xz + vec2(e, 0.)), 2. * e, hgt(xz - vec2(0., e)) - hgt(xz + vec2(0., e))));
  v_wp = vec3(xz.x, hgt(xz) - select(0., .6, ri == 0), xz.y); v_n = n;
  gl_Position = g.vp * vec4(v_wp, 1.);
}`, fs: /*glsl*/`
vec4 fsMain() {
  vec3 n = normalize(v_n);
  float sn = ss(${MAP_ID === 'snow' ? '14., 24.' : '52., 64.'}, v_wp.y + n.y * 10. + vn2(v_wp.xz * .05) * 8.) * ss(.45, .7, n.y);
  vec3 alb = mix(vec3(.09, .13, .05), vec3(.045, .075, .035), ss(.4, .7, vn2(v_wp.xz * .02)));
  alb = mix(alb * SOIL_TINT, vec3(.24, .22, .20) * ROCK_TINT * (.8 + .4 * vn2(v_wp.xz * .3)), ss(.82, .6, n.y));
  alb = mix(alb, vec3(.85, .88, .93), sn);
  vec3 c = alb * (SUNC * sat(dot(n, SUN)) * .9 + amb(n, 1.));
  return fin(fog(c, v_wp));
}` };

// ---------------------------------------------------------------- fish in the lake: circling schools that scatter from slimes
const SH_FISH = { h: S_H, c: S_N + S_SC, a: 'vec3 a_p,vec4 a_n,vec4 a_a,vec4 a_b', v: 'vec3 v_wp,vec3 v_n,vec3 v_op,flat float v_sd', vs: /*glsl*/`
void vsMain() {
  float s = a_b.x; vec3 h = vec3(hs(s), hs(s + .37), hs(s + .71));
  float R = a_a.w; float t = g.cam.w;
  float ta = t * a_b.y + a_b.w * 6.3 + (h.x - .5) * (26. / R);
  vec3 P = a_a.xyz + vec3(R * cos(ta), .45 * sin(3. * ta + a_b.w * 17.), R * .7 * sin(ta));
  vec3 T = normalize(vec3(-R * sin(ta), 1.3 * cos(3. * ta + a_b.w * 17.), R * .7 * cos(ta))) * sign(a_b.y);
  vec3 S = normalize(cross(vec3(0., 1., 0.), T)); vec3 Up = cross(T, S);
  P += S * ((h.y - .5) * 3. + sin(t * .6 + s * 40.) * .4) + Up * ((h.z - .5) * 1.2);
  for (int i = 0; i < 8; i++) { vec4 b = g.sl[i]; vec3 d = P - b.xyz; float l = length(d); P += select(vec3(0.), d / max(l, .01) * ss(5., 1., l) * 3.5, b.w > 0.); }
  P.y = min(P.y, WL - .35);
  vec3 l = a_p * a_b.z * (.75 + .5 * h.z);
  l.z += sin(t * 9. + s * 50. + l.x * 5.) * .22 * (.25 * a_b.z - l.x);
  vec3 w = P + T * l.x + Up * l.y + S * l.z;
  gl_Position = g.vp * vec4(w, 1.);
  v_wp = w; v_n = T * a_n.x + Up * a_n.y + S * a_n.z; v_op = a_p; v_sd = s;
}`, fs: /*glsl*/`
vec4 fsMain() {
  vec3 n = normalize(v_n); vec3 V = normalize(g.cam.xyz - v_wp);
  float k = fract(v_sd * 7.7);
  vec3 alb = select(mix(vec3(.55, .6, .55), vec3(.18, .22, .2), ss(-.05, .15, v_op.y)), mix(vec3(.95, .9, .85), vec3(.9, .35, .05), ss(.4, .6, vn2(v_op.xz * 9. + v_sd * 30.))), k > .55);
  vec3 E = SUNC * shadow1(v_wp);
  vec3 c = alb * (E * (.25 + .75 * sat(dot(n, SUN))) + amb(n, 1.)) + E * pow(sat(dot(n, normalize(V + SUN))), 30.) * .6;
  c = underwater(c + alb * E * caus(v_wp) * .2, v_wp);
  return fin(fog(c, v_wp));
}` };

// ---------------------------------------------------------------- the slimes: jelly bodies deformed by their springs (creatures.js)
// instance: c = centre + radius, k = squash axis + amount, l = lean + wobble, f = contact plane (normal, offset),
// o = colour + blink, e = facing xz, smile, glow
const SH_SLIME = { h: S_H, c: S_N + S_SC, a: 'vec3 a_p,vec4 a_n,vec4 a_c,vec4 a_k,vec4 a_l,vec4 a_f,vec4 a_o,vec4 a_e', v: 'vec3 v_wp,vec3 v_n,vec3 v_o,flat vec4 v_c,flat vec4 v_col,flat vec4 v_e', vs: /*glsl*/`
void vsMain() {
  vec3 n0 = a_p; float R = a_c.w; vec3 k = a_k.xyz; float s = a_k.w; float t = g.cam.w;
  float f = 1. + .14 * ss(.2, -.9, n0.y);
  vec3 p = vec3(n0.x * f, n0.y * .86 - .02, n0.z * f);
  float wb = a_l.w * (sin(t * 11. + dot(n0, vec3(3.1, 1.7, 2.3)) + a_e.w * 7.) * .6 + sin(t * 17. - dot(n0, vec3(-2.3, 2.9, 1.1)) * 1.3) * .4);
  p = p * (1. + wb * .13);
  float al = dot(p, k);
  p = k * (al * s) + (p - k * al) / sqrt(s);
  p = p + a_l.xyz * (al + 1.) * .5;
  vec3 w = a_c.xyz + p * R;
  float pen = max(a_f.w - dot(w, a_f.xyz), 0.);
  vec3 tg = (w - a_c.xyz) - a_f.xyz * dot(w - a_c.xyz, a_f.xyz);
  w = w + a_f.xyz * pen + tg / max(length(tg), 1e-4) * pen * .6;
  float an = dot(n0, k);
  vec3 nn = normalize(k * (an / s) + (n0 - k * an) * sqrt(s));
  v_n = normalize(mix(nn, -a_f.xyz, ss(0., R * .12, pen)));
  v_wp = w; v_o = n0; v_c = a_c; v_col = a_o; v_e = a_e;
  gl_Position = g.vp * vec4(w, 1.);
}`, fs: /*glsl*/`
vec4 fsMain() {
  vec3 N = normalize(v_n); vec3 V = normalize(g.cam.xyz - v_wp);
  float R = v_c.w; float ndv = sat(dot(N, V));
  float F = .04 + .96 * pow(1. - ndv, 5.);
  vec3 col = v_col.rgb;
  float sh = shadow9(v_wp + N * .08);
  vec3 E = SUNC * sh;
  vec4 vv = vol(v_wp + N * .5);
  // a darker heart seen through the gel: the view ray against a sphere inside
  vec3 oc = g.cam.xyz - v_c.xyz + vec3(0., R * .1, 0.);
  float b = dot(oc, -V); float cr = R * .48; float hd = b * b - dot(oc, oc) + cr * cr;
  float core = select(0., sqrt(max(hd, 0.)) / cr, hd > 0.);
  float th = 2. * ndv;
  vec3 body = col * (.35 + .65 * exp(-th * 1.2));
  body = mix(body, col * col * .55, sat(core) * .6);
  vec3 c = body * (E * sat((dot(N, SUN) + .5) / 1.5) * .75 + amb(N, vv.g) * 1.1);
  c += col * E * pow(sat(dot(-V, SUN)), 3.) * .9 * (.3 + .7 * exp(-th));
  c += col * .06 * (1. + v_e.w * 8.);
  vec3 H = normalize(V + SUN);
  c += E * (pow(sat(dot(N, H)), 220.) * 5. + pow(sat(dot(N, H)), 28.) * .25) * select(1., .35, v_wp.y < WL);
  c += envCol(reflect(-V, N), v_wp) * F * (.6 + .4 * sh) * 1.2;
  // eyes and a smile painted on the body, in the slime's own frame
  vec3 fw = vec3(v_e.x, 0., v_e.y); vec3 rt = vec3(fw.z, 0., -fw.x);
  float ex = dot(v_o, rt); float ey = v_o.y; float ez = dot(v_o, fw);
  float bl = max(1. - v_col.w, .08);
  vec2 q1 = vec2(ex - .3, ey - .3); vec2 q2 = vec2(ex + .3, ey - .3);
  float e = min(length(vec2(q1.x / .115, q1.y / (.16 * bl))), length(vec2(q2.x / .115, q2.y / (.16 * bl))));
  float eye = select(0., 1. - ss(.85, 1., e), ez > 0.);
  float hl = max(ss(.035, .015, length(q1 - vec2(.035, .06))), ss(.035, .015, length(q2 - vec2(.035, .06)))) * eye * step(.5, bl);
  float mouth = ss(.026, .01, abs(ey - .1 - 1.6 * ex * ex)) * ss(.15, .11, abs(ex)) * ss(.2, .4, ez) * v_e.z;
  c = mix(c, mix(vec3(.02, .025, .03), vec3(1.6), hl) * (.5 + .5 * sh) + vec3(.01), eye);
  c = mix(c, vec3(.05, .03, .03), mouth);
  float a = max(mix(.8, .97, F), max(eye, mouth));
  if (v_wp.y < WL) { c = underwater(c, v_wp); }
  return vec4(fog(c, v_wp) * a, a);
}` };

// ---------------------------------------------------------------- birds, stone golems and frogs: bodies made of parts (world.js), animated here
// instance: a = position + scale, b = rotation, c = cycle phase, cycle amount, squash, blink; d = colour + species
// (1 bird, 2 golem, 3 frog); e = second colour + tongue length; f = dizziness, hit flash, curled up (golem rolling),
// croak (a frog's throat). Colours arrive as display values and are squared into albedo here.
const SH_CRIT = { h: S_H + `const vec3 EYB = vec3(${EYE_B.map(f1)});const vec3 EYF = vec3(${EYE_F.map(f1)});const vec3 EYG = vec3(${EYE_G.map(f1)});`, c: S_N + S_SC + /*glsl*/`
vec3 rotX(vec3 v, float a) { float c = cos(a); float s = sin(a); return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
vec3 rotY(vec3 v, float a) { float c = cos(a); float s = sin(a); return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s); }
vec3 rotZ(vec3 v, float a) { float c = cos(a); float s = sin(a); return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
`, a: 'vec3 a_p,vec4 a_n,vec4 a_a,vec4 a_b,vec4 a_c,vec4 a_d,vec4 a_e,vec4 a_f', v: 'vec3 v_wp,vec3 v_n,vec3 v_op,flat vec4 v_d,flat vec4 v_e,flat vec4 v_f,flat vec2 v_pt', vs: /*glsl*/`
void vsMain() {
  vec3 p = a_p; vec3 n = a_n.xyz;
  float pt = floor(a_n.w * 16. + .5); float sp = a_d.w; float ph = a_c.x; float am = a_c.y; float sq = a_c.z;
  float sg = select(-1., 1., a_p.x > 0.);
  if (sp < 1.5) {
    if (pt > .5 && pt < 2.5) { // wings, made spread: swept back, turned on edge and lowered along the flanks to fold
      float spr = ss(0., .3, am);
      vec3 pv = vec3(sg * .15, .08, .06);
      float sw = sg * 1.45 * (1. - spr); float rl = sg * mix(1.45, .25 + sin(ph) * am * .95, spr); float dr = -.4 * (1. - spr);
      p = pv + rotX(rotZ(rotY(p - pv, sw), rl), dr);
      n = rotX(rotZ(rotY(n, sw), rl), dr);
    }
    if (pt > 2.5 && pt < 4.5) { p = p + vec3(0., (-.13 - p.y) * .55, (p.y + .13) * .45) * ss(0., .3, am); } // legs tucked back in flight
    if (pt == 9.) { p.x *= 1. + am * .4; p.y += sin(ph * .5) * am * (-.22 - p.z) * .1; } // the tail fans out in flight
  } else if (sp < 2.5) {
    if (pt > .5 && pt < 2.5) { p.z += sin(ph) * .16 * am * sg; p.y += abs(cos(ph)) * .04 * am; }
    if (pt > 2.5 && pt < 4.5) { p.z -= sin(ph) * .14 * am * sg; p.y += max(sin(ph) * -sg, 0.) * .1 * am; }
    if (pt > .5) { p = mix(p, p * select(.6, 0., pt == 5.), a_f.z); }
  } else {
    if ((pt > 2.5 && pt < 4.5) || pt > 10.5) { // hind legs: hip, knee and ankle unfold one after another for a leap or a kick
      vec3 hp = vec3(sg * .13, -.01, -.17); vec3 kn = vec3(sg * .24, -.1, .03); vec3 an = vec3(sg * .2, -.15, -.2);
      if (pt > 12.5) { p = an + rotX(p - an, am * 2.89); n = rotX(n, am * 2.89); }
      if (pt > 10.5) { p = kn + rotX(p - kn, am * -2.3); n = rotX(n, am * -2.3); }
      p = hp + rotX(p - hp, am * 2.23); n = rotX(n, am * 2.23);
    }
    if (pt > .5 && pt < 2.5) { p = p + vec3(0., -.03, .05) * am; }
    if (pt < .5) { // the throat pumps as it breathes and puffs out for a croak
      float th = ss(.03, .13, p.z) * ss(-.03, -.09, p.y) * ss(.14, .04, abs(p.x));
      p.y -= th * (a_f.w * .045 + (.5 + .5 * sin(g.cam.w * 8. + a_d.x * 30.)) * .005);
      p.x *= 1. + th * a_f.w * .25;
    }
    if (pt == 5. && a_c.w > .5) { p.y -= .03; } // a frog blinks by pulling its eyes in
    if (pt == 8.) { p.z = .3 + (p.z - .3) * a_e.w; }
    if (pt == 10.) { p.z += a_e.w - 1.; }
    if ((pt == 8. || pt == 10.) && a_e.w < .01) { p = vec3(0., -.03, .15); }
  }
  if (pt == 5. && a_c.w > .5 && sp < 2.5) { vec3 ec = select(EYG, EYB, sp < 1.5); p.y = ec.y + (p.y - ec.y) * .15; } // lids shut
  p = vec3(p.x / sqrt(sq), p.y * sq, p.z / sqrt(sq));
  vec3 w = a_a.xyz + qrot(a_b, p * a_a.w);
  gl_Position = g.vp * vec4(w, 1.);
  v_wp = w; v_n = qrot(a_b, n); v_op = a_p; v_d = a_d; v_e = a_e; v_f = a_f; v_pt = vec2(pt, a_c.w);
}`, fs: /*glsl*/`
vec4 fsMain() {
  float pt = v_pt.x; float sp = v_d.w;
  vec3 N = normalize(v_n); vec3 V = normalize(g.cam.xyz - v_wp);
  vec3 c1 = v_d.rgb * v_d.rgb; vec3 c2 = v_e.rgb * v_e.rgb; vec3 op = v_op;
  float sx = select(-1., 1., op.x > 0.);
  vec3 alb = c1; float gloss = .15; vec3 emi = vec3(0.); float sss = 0.; float wr = 0.;
  bool eye = pt == 5.;
  if (sp < 1.5) { // a songbird: back colour above, buff underparts, the breast colour on the breast and face; streaky; darker flight feathers
    wr = .35; sss = .25;
    float und = ss(.03, -.07, op.y + op.z * .2);
    float brs = ss(.2, .62, dot(normalize(op - vec3(0., .02, 0.)), vec3(0., -.24, .97))) * ss(.22, .16, op.y);
    alb = mix(c1, mix(c2, vec3(.4, .38, .34), .6), und);
    alb = mix(alb, c2, brs);
    alb *= .8 + .4 * vn(vec3(op.x * 55., op.y * 55., op.z * 16.));
    if (pt > .5 && pt < 2.5) { // in the wing's spread (rest) shape: coverts in front, flight feathers behind with dark tips
      float u = sat((abs(op.x) - .15) / .42); float ch = sat((.075 - op.z) / .19 - u * .25);
      alb = c1 * mix(1., .6, ss(.35, .65, ch)) * mix(1., .5, ss(.55, 1., u));
      alb *= 1. - .35 * ss(.36, .48, abs(fract(u * 9. + ch * .5) - .5)) * ss(.3, .5, ch);
      alb = mix(alb, c2 * .5 + vec3(.15), ss(.045, .01, abs(ch - .33)) * .35);
    }
    if (pt == 9.) { alb = c1 * .45 * (1. - .35 * ss(.35, .48, abs(fract(op.x * 38.) - .5))); }
    if (pt == 7.) { alb = select(vec3(.05, .045, .04), vec3(.7, .42, .06), dot(c1, vec3(.33)) < .03); gloss = .5; wr = 0.; }
    if (pt > 2.5 && pt < 4.5) { alb = vec3(.2, .13, .1); gloss = .3; wr = 0.; sss = 0.; }
    if (eye) {
      alb = vec3(.008); gloss = 1.; wr = 0.; sss = 0.;
      emi = vec3(.8) * ss(.86, .93, dot(normalize(op - vec3(sx * EYB.x, EYB.y, EYB.z)), normalize(vec3(sx * .35, .6, .72))));
    }
  } else if (sp < 2.5) { // golem: weathered rock, moss on top, glowing cracks and eyes
    vec4 d1 = texture(tD, op.xy * .9 + op.z * .7); vec4 d2 = texture(tD, op.zy * 2.1 + .3);
    alb = c1 * (.6 + .6 * d1.b) * (.8 + .3 * d2.a);
    alb = mix(alb, vec3(.04, .08, .025), ss(.45, .85, N.y) * ss(.4, .65, d2.b) * .85);
    emi = v_e.rgb * ss(.035, 0., abs(d1.a - .5)) * step(pt, .5) * 1.2 * (.7 + .3 * sin(g.cam.w * 2. + op.x * 9.));
    if (eye) { alb = c2; emi = v_e.rgb * 4.; }
    gloss = .12;
  } else { // a frog: blotched back with pale ridges, a dark mask behind the eye, cream belly, banded legs, bronze eyes
    wr = .2; sss = .15; gloss = .55;
    vec3 skin = c1 * (.8 + .4 * vn(op * 26.));
    skin *= 1. - .45 * ss(.36, .22, wor(op * 11. + vn(op * 9.) * .9 + v_d.x * 7.));
    float rid = ss(.013, .004, abs(abs(op.x) - .112 - op.z * .06)) * ss(.12, .06, op.z) * ss(-.27, -.19, op.z) * step(.02, op.y);
    skin = mix(skin, c1 * 1.5 + vec3(.04, .035, .02), rid * .7);
    float msk = ss(1., .55, length(vec3((abs(op.x) - .125) / .045, (op.y - .015) / .04, (op.z - .095) / .065)));
    skin = mix(skin, c1 * .3, msk * .85);
    vec3 bel = c2 * (.85 + .2 * vn(op * 40.));
    alb = mix(bel, skin, ss(-.075, 0., op.y));
    alb *= 1. - .6 * ss(.006, 0., abs(op.y + .036 - max(0., .14 - op.z) * .12)) * ss(.03, .1, op.z); // the line of the mouth
    if ((pt > .5 && pt < 4.5) || pt > 10.5) { alb = c1 * (.75 + .35 * vn(op * 30.)) * (1. - .5 * ss(.2, .6, sin(op.z * 52. + op.y * 30.))); }
    if (eye) { // bronze iris and a horizontal pupil, facing out, up and forward
      vec3 ax = normalize(vec3(sx * .78, .42, .46)); vec3 q = normalize(op - vec3(sx * EYF.x, EYF.y, EYF.z));
      vec3 up = normalize(vec3(0., 1., 0.) - ax * ax.y); vec3 sd = cross(ax, up);
      vec2 e2 = vec2(dot(q, sd), dot(q, up));
      float iris = ss(.8, .74, length(e2)) * step(0., dot(q, ax));
      float pup = ss(1., .82, length(vec2(e2.x / .6, e2.y / .32)));
      alb = mix(c1 * .4, mix(vec3(.36, .25, .07) * (.6 + .6 * vn(op * 160.)), vec3(.003), pup), iris);
      gloss = .7; wr = 0.; sss = 0.;
    }
    if (pt == 8. || pt == 10.) { alb = vec3(.55, .2, .22); }
  }
  if (eye && v_pt.y > .5 && sp < 2.5) { alb = c1 * .7; emi = vec3(0.); gloss = .1; } // a bird or a golem with its eyes shut
  alb = mix(alb, vec3(1.), v_f.y * .6);
  vec4 vv = vol(v_wp + N * .4);
  vec3 E = SUNC * shadow9(v_wp + N * .08) * sphSh(v_wp);
  float nl = dot(N, SUN); float ao = ss(-.32, .12, op.y) * .55 + .45; float fr = pow(1. - sat(dot(N, V)), 4.);
  vec3 c = alb * (E * (sat((nl + wr) / (1. + wr)) + sss * sat(.5 - nl)) + amb(N, vv.g) * sphAO(v_wp, N) * ao) + emi;
  vec3 H = normalize(V + SUN);
  c += E * pow(sat(dot(N, H)), mix(16., 160., gloss)) * gloss * 1.2 * sat(nl) * select(1., .3, v_wp.y < WL); // wet skin hardly shines in water
  c += envCol(reflect(-V, N), v_wp) * fr * (.03 + gloss * .25) * ao;
  if (sp < 1.5) { c += alb * E * fr * .25; } // soft sheen on the feathers' rim
  if (v_wp.y < WL) { c = underwater(c, v_wp); }
  return fin(fog(c, v_wp));
}` };

// ---------------------------------------------------------------- collectible orbs
const SH_ORB = { h: S_H, c: S_N + S_SC, a: 'vec3 a_p,vec4 a_n,vec4 a_i,vec4 a_j', v: 'vec3 v_wp,vec3 v_n,flat vec4 v_j', vs: /*glsl*/`
void vsMain() {
  float t = g.cam.w;
  vec3 c = a_i.xyz + vec3(0., sin(t * 1.8 + a_j.w * 6.) * .18, 0.);
  vec3 w = c + a_p * a_i.w * (1. + .06 * sin(t * 5. + a_j.w * 9.));
  gl_Position = g.vp * vec4(w, 1.);
  v_wp = w; v_n = a_p; v_j = a_j;
}`, fs: /*glsl*/`
vec4 fsMain() {
  vec3 N = normalize(v_n); vec3 V = normalize(g.cam.xyz - v_wp); float d = sat(dot(N, V));
  float sw = .5 + .5 * sin(atan2(N.z, N.x) * 3. + N.y * 6. - g.cam.w * 3. + v_j.w * 20.);
  vec3 c = v_j.rgb * (1.4 + 2.5 * pow(1. - d, 2.) + sw * .8) + vec3(2.4) * pow(d, 8.);
  return fin(fog(c, v_wp));
}` };

// ---------------------------------------------------------------- the lake's surface
// From above: the sky's reflection and foam; the water's colour comes from what is under it (underwater(), fog()).
// From below (g.mis.w): Snell's window overhead, a mirror (total internal reflection) around it, the sun dancing in
// the waves; drawn a little higher so lily pads and floating creatures stay in front of it
const SH_LAKE = { h: S_H, c: S_N + S_SC, v: 'vec3 v_wp', vs: /*glsl*/`
void vsMain() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1u)) * 2. - 1.;
  v_wp = vec3(LAKE.x + q.x * (LAKE.z + 24.), WL + select(0., .06, g.mis.w > .5), LAKE.y + q.y * (LAKE.z + 24.));
  gl_Position = g.vp * vec4(v_wp, 1.);
}`, fs: /*glsl*/`
vec4 fsMain() {
  vec4 hm = texture(tH, huv(v_wp.xz));
  float d0 = WL - hm.r;
  // the height map holds the top of the ground, which can be a rock's overhang or an island over the water, so the
  // surface is drawn everywhere and the depth test hides it under dry ground. Across a cliff's edge the blended heights
  // pass through the shallows: the shore foam needs the neighbours to agree
  float e = ${f1(VS)};
  float ha = texture(tH, huv(v_wp.xz + vec2(e, 0.))).r; float hb = texture(tH, huv(v_wp.xz - vec2(e, 0.))).r;
  float hc = texture(tH, huv(v_wp.xz + vec2(0., e))).r; float hd = texture(tH, huv(v_wp.xz - vec2(0., e))).r;
  float depth = select(d0, 2., d0 < -.05 || max(max(ha, hb), max(hc, hd)) - min(min(ha, hb), min(hc, hd)) > 2.5);
  vec3 V = normalize(v_wp - g.cam.xyz); float t = g.cam.w;
  float dist = length(v_wp - g.cam.xyz);
  vec2 s = (texture(tW, v_wp.xz / 9.).ba + texture(tW, v_wp.zx / 3.1 + .2).ba * .6 + texture(tW, v_wp.xz / 23. + .6).ba * .7) * .35 * ss(160., 20., dist);
  for (int i = 0; i < 8; i++) {
    vec4 r = g.rp[i]; float age = t - r.z; vec2 d = v_wp.xz - r.xy; float l = length(d); float kk = l - age * 1.4;
    float env = r.w * exp(-age * 1.1) * ss(1.2, 0., abs(kk)) * select(0., 1., age > 0. && age < 4.);
    s += d / max(l, 1e-3) * cos(kk * 9.) * env * .8;
  }
  vec3 n = normalize(vec3(-s.x, 1., -s.y));
  float sh = shadow1(v_wp);
  float foam = ss(.3, .0, depth) * ss(.45, .75, texture(tD, v_wp.xz * .35 + vec2(t * .02, 0.)).a + ss(.15, 0., depth) * .3);
  vec3 fc = vec3(.9) * foam * (SUNC * sh * .25 + vec3(.3));
  if (g.mis.w > .5) {
    float ci = dot(V, n); float k = 1. - 1.777 * (1. - ci * ci); float ct = sqrt(max(k, 0.));
    float tF = select(0., .98 - .98 * pow(1. - ct, 5.), k > 0.); // what gets out into the air; none beyond the critical angle
    vec3 rt = V * 1.333 + n * (ct - 1.333 * ci); // the ray bent out into the air
    vec3 cb = wGlow(reflect(V, n)) * 1.2 * (1. - foam) + fc * .6;
    float ab = 1. - tF * (1. - foam);
    vec3 gl = SUNC * pow(sat(dot(rt, SUN)), 400.) * 40. * sh * tF * exp(-WEXT * dist);
    return vec4(fog(cb / max(ab, 1e-3), v_wp) * ab + gl, ab);
  }
  float ci = sat(dot(-V, n));
  float F = .02 + .98 * pow(1. - ci, 5.);
  vec3 R = reflect(V, n);
  vec3 refl = mix(vec3(.07, .10, .06), skyCol(R), ss(.0, .2, R.y));
  refl += vec3(1., .9, .75) * pow(max(dot(R, SUN), 0.), 700.) * 60. * sh;
  vec3 c = refl * F + fc;
  float a = 1. - (1. - F) * (1. - foam);
  return vec4(fog(c / max(a, 1e-3), v_wp) * a, a);
}` };

// ---------------------------------------------------------------- particles: dust, splashes, goo, sparkles, orb halos, bubbles, ripple rings,
// hearts, music notes, stars. instance: a = position + size, b = colour + alpha (0 = additive), c = type, rotation
const SH_PART = { h: S_H, c: S_N + S_SC, a: 'vec4 a_a,vec4 a_b,vec4 a_c', v: 'vec2 v_q,flat vec4 v_b,flat vec4 v_t,vec3 v_wp,vec3 v_l', vs: /*glsl*/`
void vsMain() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1u)) * 2. - 1.;
  float ty = a_c.x; float cr = cos(a_c.y); float sr = sin(a_c.y);
  vec2 rq = vec2(q.x * cr - q.y * sr, q.x * sr + q.y * cr);
  vec3 w = select(a_a.xyz + (g.right.xyz * rq.x + g.up.xyz * rq.y) * a_a.w, a_a.xyz + vec3(q.x, 0., q.y) * a_a.w, abs(ty - 6.) < .5);
  gl_Position = g.vp * vec4(w, 1.);
  v_q = q; v_b = a_b; v_t = a_c; v_wp = w;
  v_l = select(SUNC * shadow1(a_a.xyz) * .4 + amb(vec3(0., 1., 0.), 1.) * .8, vec3(1.), (ty > 2.5 && ty < 4.5) || ty > 6.5);
}`, fs: /*glsl*/`
vec4 fsMain() {
  float r = length(v_q); float ty = v_t.x; float m = 0.;
  if (ty < .5) { m = exp(-r * r * 3.) * ss(1., .7, r); }
  else if (ty < 1.5) { m = ss(1., .6, r); }
  else if (ty < 2.5) { m = ss(1., .75, r); }
  else if (ty < 3.5) { m = ss(1., 0., r) * ss(.22, 0., min(abs(v_q.x), abs(v_q.y))) + exp(-r * r * 14.); }
  else if (ty < 4.5) { m = exp(-r * r * 4.) * ss(1., .8, r); }
  else if (ty < 5.5) { m = ss(1., .85, r) * (ss(.6, .95, r) + .15); }
  else if (ty < 6.5) { m = ss(1., .9, r) * ss(.6, .85, r); }
  else if (ty < 7.5) { vec2 q = vec2(abs(v_q.x), v_q.y + .15) * 1.3; float h = dot(q, q) - 1.; m = ss(.04, -.04, h * h * h - q.x * q.x * q.y * q.y * q.y); }
  else if (ty < 8.5) {
    float hd = length(vec2((v_q.x + .25) * 1.15, (v_q.y + .5) * 1.6)) - .3;
    float st = max(abs(v_q.x - .06) - .07, abs(v_q.y - .1) - .6);
    float fl = max(abs(v_q.y - .6) - .1, abs(v_q.x - .3) - .26);
    m = ss(.05, 0., min(hd, min(st, fl)));
  }
  else { float f = .28 + .36 * pow(.5 + .5 * cos(5. * atan2(v_q.y, v_q.x) - 1.5708 * 5.), 3.); m = ss(f + .04, f - .04, r); }
  vec3 c = v_b.rgb * v_l;
  if (v_wp.y < WL) { c = underwater(c, v_wp); }
  float add = select(0., 1., v_b.a <= 0.);
  float a = v_b.a * m;
  return vec4(select(fog(c, v_wp) * a, c * m * exp(-WEXT * wLen(v_wp)), add > .5), a);
}` };
// pollen and dust motes glinting in the sun, wrapped around the camera
const SH_MOTE = { h: S_H, c: S_N + S_SC, a: 'vec4 a_a', v: 'vec2 v_q,flat vec4 v_p', vs: /*glsl*/`
void vsMain() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1u)) * 2. - 1.; float t = g.cam.w; float B = 36.;
  vec3 p = a_a.xyz * B + vec3(t * .3, t * .05, t * .2) * (.5 + a_a.w) + .6 * vec3(sin(t * .4 + a_a.x * 60.), sin(t * .3 + a_a.y * 50.), cos(t * .35 + a_a.z * 70.));
  p = g.cam.xyz + (fract((p - g.cam.xyz) / B + .5) - .5) * B;
  float d = length(p - g.cam.xyz); float sz = .01 + .025 * a_a.w * a_a.w;
  gl_Position = g.vp * vec4(p + (g.right.xyz * q.x + g.up.xyz * q.y) * max(sz, d * .0012), 1.);
  float fade = ss(B * .5, B * .3, d) * ss(.4, 2., d) * min(1., sz / (d * .0012)) * select(ss(WL - .2, WL + .4, p.y), ss(WL - .1, WL - .5, p.y) * exp(-d * .15), g.mis.w > .5);
  v_q = q; v_p = vec4(fade * (.6 + .4 * sin(t * (1. + a_a.w * 2.) + a_a.x * 100.)), shadow1(p), a_a.w, 0.);
}`, fs: /*glsl*/`
vec4 fsMain() {
  float m = ss(1., .2, length(v_q));
  vec3 c = (SUNC * v_p.y * .5 + vec3(.06, .08, .1)) * mix(vec3(1., .95, .8), vec3(.85, 1., .7), v_p.z) * select(vec3(1.), vec3(.25, .6, .55), g.mis.w > .5);
  return vec4(c * m * m * v_p.x * .9, 0.);
}` };

// ---------------------------------------------------------------- the slime trail map: stamps (max blend) and a slow fade
const SH_TRAIL = { h: '', c: S_N, a: 'vec4 a_s,vec4 a_k', v: 'vec2 v_q,flat vec4 v_k', vs: /*glsl*/`
void vsMain() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1u)) * 2. - 1.;
  vec2 uv = (a_s.xy + q * a_s.z + 192.) / 384.;
  gl_Position = vec4(uv.x * 2. - 1., (uv.y * 2. - 1.) * YF, 0., 1.);
  v_q = q; v_k = vec4(a_k.rgb, a_s.w);
}`, fs: /*glsl*/`
vec4 fsMain() { float m = ss(1., .45, length(v_q)) * v_k.w; return vec4(v_k.rgb * m, m); }` };
const SH_FADE = { h: '', c: '', vs: VS_FULL, fs: /*glsl*/`vec4 fsMain() { return vec4(0., 0., 0., fd.x); }` };

// ---------------------------------------------------------------- sun shafts (half resolution), their blur, bloom, final image
const SH_RAYS = { h: S_H, c: S_N, vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  float dp = tDp_ld(ivec2(gl_FragCoord.xy) * 2);
  vec2 uv = gl_FragCoord.xy * 2. * g.res.zw;
  vec2 nd = vec2(uv.x * 2. - 1., (uv.y * 2. - 1.) * YF);
  vec3 rv = g.fwd.xyz + g.right.xyz * (nd.x * g.right.w) + g.up.xyz * (nd.y * g.up.w);
  float rl = length(rv); vec3 rd = rv / rl;
  float zl = g.fwd.w / max(dp, 1e-6);
  float tm = min(zl * rl, 140.);
  float dt = tm / ${f1(RAYN || 1)};
  float j = ign(gl_FragCoord.xy);
  if (g.mis.w > .5) { // under the water: shafts of sunlight where the waves overhead focus it, slanting down along SUNW
    float dw = min(zl * rl, 14.) / ${f1(RAYN || 1)};
    vec3 aw = vec3(0.); float tt = g.cam.w;
    for (int n = 0; n < ${RAYN || 1}; n++) {
      float t = (float(n) + j) * dw;
      vec3 p = g.cam.xyz + rd * t;
      float dd = max(WL - p.y, 0.);
      vec2 q = p.xz + SUNW.xz * (dd / SUNW.y); // where the sunlight reaching p came through the surface
      float b = ss(.56, .9, vn2(q * .7 + vec2(tt * .23, tt * .11)) * .65 + vn2(q * 1.9 - vec2(tt * .17, -tt * .29)) * .35);
      vec4 s = g.sm * vec4(p, 1.);
      aw += exp(-WEXT * (dd / SUNW.y + t)) * b * tSh_cmp(vec2(s.x * .5 + .5, .5 + s.y * .5 * YF), s.z - .0005);
    }
    float pw = .25 + 2.5 * pow(max(dot(rd, SUNW), 0.), 6.);
    return vec4(min(SUNC * aw * dw * .014 * pw * g.mis.y / .6, vec3(20.)), zl);
  }
  float acc = 0.;
  for (int n = 0; n < ${RAYN || 1}; n++) {
    float t = (float(n) + j) * dt;
    vec3 p = g.cam.xyz + rd * t;
    vec4 s = g.sm * vec4(p, 1.);
    acc += tSh_cmp(vec2(s.x * .5 + .5, .5 + s.y * .5 * YF), s.z - .0005) * exp(-t * .004) * ss(40., 0., p.y) * step(WL, p.y);
  }
  float mu = max(dot(rd, SUN), 0.);
  float ph = .12 + 1.4 * pow(mu, 8.) + .35 * mu * mu;
  return vec4(min(vec3(1., .9, .72) * acc * dt * .0035 * ph * g.mis.y, vec3(20.)), zl);
}` };
const SH_RBLUR = { h: '', c: '', vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  ivec2 p = ivec2(gl_FragCoord.xy); ivec2 mx = textureSize(tR, 0) - 1;
  vec4 c = texelFetch(tR, p, 0); vec3 acc = vec3(0.); float ws = 0.;
  for (int y = -1; y <= 1; y++) { for (int x = -1; x <= 1; x++) {
    vec4 r = texelFetch(tR, clamp(p + ivec2(x, y), ivec2(0), mx), 0);
    float w = 1. / (.03 + abs(r.a - c.a) / c.a);
    acc += r.rgb * w; ws += w;
  } }
  return vec4(acc / ws, c.a);
}` };
const BLIT_C = /*glsl*/`vec4 kar(vec3 c) { float w = 1. / (1. + max(c.r, max(c.g, c.b))); return vec4(c * w, w); }`;
const SH_DOWN0 = { h: '', c: BLIT_C, vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  vec2 sz = vec2(textureSize(tB, 0)); vec2 uv = gl_FragCoord.xy * 2. / sz; vec2 e = 1. / sz;
  vec4 m = kar(min(textureLod(tB, uv + vec2(-e.x, -e.y), 0.).rgb, vec3(24.))) + kar(min(textureLod(tB, uv + vec2(e.x, -e.y), 0.).rgb, vec3(24.)))
         + kar(min(textureLod(tB, uv + vec2(-e.x, e.y), 0.).rgb, vec3(24.))) + kar(min(textureLod(tB, uv + e, 0.).rgb, vec3(24.)));
  return vec4(m.rgb / m.a, 1.);
}` };
const SH_DOWN = { h: '', c: '', vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  vec2 sz = vec2(textureSize(tB, 0)); vec2 uv = gl_FragCoord.xy * 2. / sz; vec2 e = 1. / sz;
  return (textureLod(tB, uv - e, 0.) + textureLod(tB, uv + vec2(e.x, -e.y), 0.) + textureLod(tB, uv + vec2(-e.x, e.y), 0.) + textureLod(tB, uv + e, 0.)) * .25;
}` };
const SH_UP = { h: '', c: '', vs: VS_FULL, fs: /*glsl*/`
vec4 fsMain() {
  vec2 sz = vec2(textureSize(tB, 0)); vec2 uv = gl_FragCoord.xy * .5 / sz; vec2 e = .75 / sz;
  return (textureLod(tB, uv - e, 0.) + textureLod(tB, uv + vec2(e.x, -e.y), 0.) + textureLod(tB, uv + vec2(-e.x, e.y), 0.) + textureLod(tB, uv + e, 0.)) * .25;
}` };
const SH_POST = { h: S_H, c: S_N, vs: VS_FULL, fs: /*glsl*/`
vec3 sat3(vec3 x) { return clamp(x, vec3(0.), vec3(1.)); }
vec3 tmap(vec3 x) { return sat3((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14)); }
vec4 fsMain() {
  // under the water the picture wavers, and going through the surface it ripples for a moment
  float uw = g.mis.w; float sa = g.cam.w - g.wnd.w; float tt = g.cam.w;
  float amp = uw * .0018 + ss(.9, 0., sa) * step(0., sa) * .014;
  vec2 u0 = gl_FragCoord.xy * g.res.zw;
  vec2 wob = vec2(sin(u0.y * 23. + tt * 2.1) + .5 * sin(u0.y * 51. - tt * 3.3 + sa * 9.), cos(u0.x * 19. - tt * 1.7) + .5 * cos(u0.x * 43. + tt * 2.9 - sa * 9.)) * amp;
  vec2 fc = clamp(gl_FragCoord.xy + wob * g.res.xy, vec2(.5), g.res.xy - .5);
  ivec2 px = ivec2(fc);
  vec2 uv = fc * g.res.zw;
  float zf = g.fwd.w / max(tDp_ld(px), 1e-6);
  // depth-aware upsample of the half-resolution sun shafts
  vec2 h = fc * .5 - .5; vec2 b = floor(h); vec2 f = h - b; ivec2 bi = ivec2(b);
  ivec2 mx = textureSize(tR, 0) - 1;
  vec3 acc = vec3(0.); float ws = 0.;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1u);
    vec4 r = texelFetch(tR, clamp(bi + o, ivec2(0), mx), 0);
    float w = (mix(1. - f.x, f.x, float(o.x)) * mix(1. - f.y, f.y, float(o.y)) + .02) / (.02 + abs(r.a - zf) / zf);
    acc += r.rgb * w; ws += w;
  }
  vec3 c = texelFetch(tS, px, 0).rgb + acc / ws;
  vec3 bl = textureLod(tB, uv, 0.).rgb;
  c = mix(c, bl, .05) + bl * .035;
  c *= mix(vec3(1.), vec3(.30, .44, .68), g.weather.x);
  if (g.weather.z > .01 && uw < .5) {
    bool snow = g.weather.w > 1.5;
    vec2 grid = vec2(uv.x * 115., uv.y * 60.) + vec2(1.4, select(24., 3., snow)) * tt;
    vec2 cell = floor(grid); vec2 part = fract(grid);
    vec2 seed = vec2(h21(cell), h21(cell + 17.));
    vec2 d = part - mix(vec2(.2), vec2(.8), seed);
    float flake = select(ss(.09, .0, abs(d.x)) * ss(.34, .0, abs(d.y)), ss(.16, .015, length(d)), snow);
    c += vec3(.58, .73, .9) * flake * g.weather.z * step(.56, seed.y) * select(.26, .62, snow);
  }
  c *= g.mis.x;
  vec2 q = uv - .5;
  c *= 1. - dot(q, q) * (.45 + uw * .55);
  c = tmap(c);
  float l0 = dot(c, vec3(.2126, .7152, .0722));
  float l = mix(l0, l0 * l0 * (3. - 2. * l0), .4);
  c = mix(vec3(l), c * (l / max(l0, 1e-4)), 1.06);
  c = pow(max(c, vec3(0.)), vec3(1. / 2.2));
  return vec4(c + (ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + 37.) - 1.) / 255., 1.);
}` };
