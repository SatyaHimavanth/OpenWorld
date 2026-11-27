// ============================================================================
// graphics layer: one small API over WebGPU and WebGL2
// ============================================================================
// Shaders are written once in "GLSL-lite", a strict subset of GLSL ES 3.00 (rules in PLAN.md). WebGL2 compiles them
// almost as they are; for WebGPU, toWGSL() turns them into WGSL at startup.
//
// Shader description: { L: layout, a: 'vec3 a_p,vec4 a_n' (attributes; location = position in the list),
//   v: 'vec3 v_wp,flat vec4 v_m' (varyings), h: structs + constants, c: functions for both stages,
//   vs: code defining void vsMain(), fs: code defining vec4 fsMain() (omitted for depth-only pipelines) }
// Layout entry: [kind, name, sampler, multisampled]; kinds: u uniform buffer ('g:G'), s sampler, c comparison sampler,
//   t 2D texture, t3 3D texture, td depth texture read with name_cmp(uv, z), tl depth texture read with name_ld(pixel)
// Screen-space y points down in WebGPU and up in WebGL: shaders multiply NDC y by the constant YF where it matters.

const SCREEN = {}; // the canvas as a render target
const GT = 'float|int|uint|bool|[iu]?vec[234]|mat[234]';
const WTY = (t) => ({ float: 'f32', int: 'i32', uint: 'u32', bool: 'bool' })[t] || t.replace(/^([iu]?)vec(\d)$/, (_, p, n) => `vec${n}${p || 'f'}`).replace(/^mat(\d)$/, 'mat$1x$1f');
function toWGSL(s, smp) {
  const T = `(?:${GT}${[...s.matchAll(/struct\s+(\w+)/g)].map((m) => '|' + m[1]).join('')})`, R = (p) => new RegExp(p, 'g');
  return s
    .replace(/struct\s+(\w+)\s*\{([^}]*)\}/g, (_, n, b) => `struct ${n}{${b.replace(R(`(${T})\\s+(\\w+)\\s*(?:\\[(\\d+)\\])?\\s*;`), (_, t, v, k) => `${v}:${k ? `array<${WTY(t)},${k}>` : WTY(t)},`)}}`)
    .replace(R(`const\\s+(${T})\\s+(\\w+)\\s*\\[(\\d+)\\]\\s*=\\s*\\w+\\s*\\[\\d*\\]\\s*\\(`), (_, t, n, k) => `const ${n}=array<${WTY(t)},${k}>(`)
    .replace(R(`\\b(${T}|void)\\s+(\\w+)\\s*\\(([^)]*)\\)\\s*\\{`), (_, r, n, p) => `fn ${n}(${p.split(',').filter((x) => x.trim()).map((x) => { const w = x.trim().split(/\s+/); return w[1] + ':' + WTY(w[0]); })})${r === 'void' ? '' : '->' + WTY(r)}{`)
    .replace(R(`(const\\s+)?\\b(${T})\\s+(\\w+)\\s*(=|;)`), (_, c, t, n, e) => `${c ? 'const' : 'var'} ${n}:${WTY(t)}${e}`)
    .replace(/\b([iu]?)vec([234])\s*\(/g, (_, p, n) => `vec${n}${p || 'f'}(`).replace(/\bmat([234])\s*\(/g, 'mat$1x$1f(')
    .replace(/\bfloat\s*\(/g, 'f32(').replace(/\bint\s*\(/g, 'i32(').replace(/\buint\s*\(/g, 'u32(')
    .replace(/\bdFdx\s*\(/g, 'dpdx(').replace(/\bdFdy\s*\(/g, 'dpdy(').replace(/\binversesqrt\s*\(/g, 'inverseSqrt(')
    .replace(/\btexture\s*\(\s*(\w+)\s*,/g, (_, t) => `textureSample(${t},${smp[t]},`)
    .replace(/\btextureLod\s*\(\s*(\w+)\s*,/g, (_, t) => `textureSampleLevel(${t},${smp[t]},`)
    .replace(/\btexelFetch\s*\(/g, 'textureLoad(')
    .replace(/\btextureSize\s*\(\s*(\w+)\s*,\s*([^)]+)\)/g, 'vec2i(textureDimensions($1,$2))');
}
const shVars = (s) => (s || '').split(',').map((x) => x.trim().split(/\s+/)).filter((w) => w[0]).map((w) => ({ f: w[0] === 'flat', t: w[w.length - 2], n: w[w.length - 1] }));
const GL_PRE = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler3D;precision highp sampler2DShadow;\n#define atan2 atan\n' +
  ['float', 'vec2', 'vec3', 'vec4', 'int'].map((t) => `${t} select(${t} a,${t} b,bool c){return c?b:a;}`).join('') + 'const float YF=1.;';

function wgslOf(d) {
  const smp = {}, A = shVars(d.a), V = shVars(d.v), TX = { t: 'texture_2d<f32>', t3: 'texture_3d<f32>', td: 'texture_depth_2d', tl: 'texture_depth_2d' };
  let h = 'diagnostic(off,derivative_uniformity);const YF=-1.;';
  d.L.E.forEach(([k, n, s, ms], i) => {
    const b = `@group(0)@binding(${i}) var`;
    if (k === 'u') { const [v, T] = n.split(':'); h += `${b}<uniform> ${v}:${WTY(T)};`; }
    else if (k === 's' || k === 'c') h += `${b} ${n}:sampler${k === 'c' ? '_comparison' : ''};`;
    else {
      smp[n] = s; h += `${b} ${n}:${k === 'tl' && ms ? 'texture_depth_multisampled_2d' : TX[k]};`;
      if (k === 'td') h += `fn ${n}_cmp(uv:vec2f,z:f32)->f32{return textureSampleCompareLevel(${n},${s},uv,z);}`;
      if (k === 'tl') h += `fn ${n}_ld(p:vec2i)->f32{return textureLoad(${n},p,0);}`;
    }
  });
  h += toWGSL(d.h + d.c + (d.vs || '') + (d.fs || ''), smp);
  for (const x of [...A, ...V]) h += `var<private> ${x.n}:${WTY(x.t)};`;
  h += 'var<private> gl_Position:vec4f;var<private> gl_VertexID:i32;var<private> gl_InstanceID:i32;var<private> gl_FragCoord:vec4f;var<private> gl_FrontFacing:bool;';
  h += `struct VO_{@builtin(position) p_:vec4f,${V.map((x, i) => `@location(${i})${x.f ? '@interpolate(flat)' : ''} ${x.n}:${WTY(x.t)},`).join('')}}`;
  if (A.length) h += `struct VI_{${A.map((x, i) => `@location(${i}) ${x.n}:${WTY(x.t)},`).join('')}}`;
  h += `@vertex fn vs(${A.length ? 'i_:VI_,' : ''}@builtin(vertex_index) vi_:u32,@builtin(instance_index) ii_:u32)->VO_{${A.map((x) => `${x.n}=i_.${x.n};`).join('')}gl_VertexID=i32(vi_);gl_InstanceID=i32(ii_);vsMain();var o_:VO_;o_.p_=gl_Position;${V.map((x) => `o_.${x.n}=${x.n};`).join('')}return o_;}`;
  if (d.fs) h += `@fragment fn fs(o_:VO_,@builtin(front_facing) ff_:bool)->@location(0) vec4f{gl_FragCoord=o_.p_;gl_FrontFacing=ff_;${V.map((x) => `${x.n}=o_.${x.n};`).join('')}return fsMain();}`;
  return h;
}
// DZ turns a depth buffer value into NDC z, DZC the other way (both empty when EXT_clip_control gives a 0..1 range)
function glslOf(d, DZ, DZC) {
  const A = shVars(d.a), V = shVars(d.v), TX = { t: 'sampler2D', t3: 'sampler3D', td: 'sampler2DShadow', tl: 'sampler2D' };
  let h = GL_PRE + d.h;
  d.L.E.forEach(([k, n], i) => {
    if (k === 'u') { const [v, T] = n.split(':'); h += `layout(std140) uniform U${i}{${T} ${v};};`; }
    else if (k[0] === 't') {
      h += `uniform ${TX[k]} ${n};`;
      if (k === 'td') h += `float ${n}_cmp(vec2 uv,float z){return texture(${n},vec3(uv,z${DZC}));}`;
      if (k === 'tl') h += `float ${n}_ld(ivec2 p){return texelFetch(${n},p,0).r${DZ};}`;
    }
  });
  h += d.c;
  const io = (q) => V.map((x) => `${x.f ? 'flat ' : ''}${q} ${x.t} ${x.n};`).join('');
  return [h + A.map((x, i) => `layout(location=${i}) in ${x.t} ${x.n};`).join('') + io('out') + (d.vs || '') + 'void main(){vsMain();}',
    h + io('in') + (d.fs ? 'out vec4 o_c_;' + d.fs + 'void main(){o_c_=fsMain();}' : 'void main(){}')];
}
const numbered = (s) => s.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');

// ---------------------------------------------------------------- WebGPU
async function gpuWebGPU(canvas) {
  const adapter = navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw Error('WebGPU is not available');
  const hasTS = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice({ requiredFeatures: hasTS ? ['timestamp-query'] : [] });
  device.addEventListener('uncapturederror', (e) => console.error('GPU: ' + e.error.message));
  const Q = device.queue, ctx = canvas.getContext('webgpu'), FMT = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format: FMT, alphaMode: 'opaque' });
  const TU = GPUTextureUsage, BU = GPUBufferUsage, VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const BPP = { rgba8unorm: 4, rg8unorm: 2, r8unorm: 1, rgba16float: 8, rgba32float: 16 };
  const bf = (s, d, operation = 'add') => ({ operation, srcFactor: s, dstFactor: d }), bl = (s, d, o) => ({ color: bf(s, d, o), alpha: bf(s, d, o) });
  const BLEND = { a: bl('one', 'one-minus-src-alpha'), add: bl('one', 'one'), max: bl('one', 'one', 'max') };
  const R = { kind: 'gpu', ms: 4, gpuMs: 0, lost: device.lost.then((l) => l.reason !== 'destroyed' && (l.message || 'device lost')) };
  let enc, pe;
  R.buf = (d, k) => {
    const n = typeof d === 'number' ? d : d.byteLength;
    const b = device.createBuffer({ size: (n + 3) & ~3, usage: { v: BU.VERTEX, i: BU.INDEX, u: BU.UNIFORM }[k] | BU.COPY_DST, mappedAtCreation: typeof d !== 'number' });
    if (typeof d !== 'number') { new Uint8Array(b.getMappedRange()).set(new Uint8Array(d.buffer || d, d.byteOffset || 0, n)); b.unmap(); }
    return b;
  };
  R.put = (b, d, off = 0, s, n) => Q.writeBuffer(b, off, d, s, n);
  R.tex = (o) => {
    const ms = o.ms > 1, dep = o.f === 'depth32float';
    const t = device.createTexture({ size: [o.w, o.h, o.d || 1], format: o.f, dimension: o.d ? '3d' : '2d', mipLevelCount: o.mips || 1, sampleCount: ms ? 4 : 1,
      usage: (o.rt || ms ? TU.RENDER_ATTACHMENT : 0) | (ms && !o.tb ? 0 : TU.TEXTURE_BINDING) | (ms || dep ? 0 : TU.COPY_DST | TU.COPY_SRC) });
    t.dv = t.createView(); t.o = o; t.w = o.w; t.h = o.h;
    if (o.data) R.upload(t, o.data);
    return t;
  };
  R.upload = (t, data) => Q.writeTexture({ texture: t }, data, { bytesPerRow: t.width * BPP[t.format], rowsPerImage: t.height }, [t.width, t.height, t.depthOrArrayLayers]);
  R.view = (t, m = 0) => t.createView({ baseMipLevel: m, mipLevelCount: 1 });
  R.free = (t) => t.destroy();
  R.smp = (o = {}) => {
    const f = o.n ? 'nearest' : 'linear', a = o.r ? 'repeat' : 'clamp-to-edge';
    return device.createSampler({ magFilter: f, minFilter: f, mipmapFilter: f, addressModeU: a, addressModeV: a, addressModeW: a, maxAnisotropy: o.a || 1, compare: o.c ? 'less-equal' : undefined });
  };
  const LE = { u: { buffer: {} }, s: { sampler: {} }, c: { sampler: { type: 'comparison' } }, t: { texture: {} }, t3: { texture: { viewDimension: '3d' } }, td: { texture: { sampleType: 'depth' } } };
  R.layout = (E) => {
    if (!E.length) return { E, p: device.createPipelineLayout({ bindGroupLayouts: [] }) };
    const g = device.createBindGroupLayout({ entries: E.map((e, i) => ({ binding: i, visibility: VF, ...(e[0] === 'tl' ? { texture: { sampleType: 'depth', multisampled: !!e[3] } } : LE[e[0]]) })) });
    return { E, g, p: device.createPipelineLayout({ bindGroupLayouts: [g] }) };
  };
  R.group = (L, res) => device.createBindGroup({ layout: L.g, entries: res.map((r, i) => ({ binding: i, resource: L.E[i][0] === 'u' ? { buffer: r } : r.dv || r })) });
  R.prog = (d) => {
    const code = wgslOf(d), m = device.createShaderModule({ code });
    m.getCompilationInfo().then((i) => { for (const x of i.messages) if (x.type === 'error') console.error(`WGSL ${x.lineNum}:${x.linePos} ${x.message}\n${numbered(code)}`); });
    return { m, d };
  };
  R.pipe = (o) => {
    const p = o.prog;
    return device.createRenderPipeline({ layout: p.d.L.p,
      vertex: { module: p.m, entryPoint: 'vs', buffers: (o.vb || []).map((b) => ({ arrayStride: b.s, stepMode: b.i ? 'instance' : 'vertex', attributes: b.a.map(([l, f, of]) => ({ shaderLocation: l, format: f, offset: of })) })) },
      fragment: p.d.fs && { module: p.m, entryPoint: 'fs', targets: [{ format: o.f === SCREEN ? FMT : o.f, blend: BLEND[o.b] }] },
      primitive: { topology: o.strip ? 'triangle-strip' : 'triangle-list', cullMode: o.cull || 'none' },
      depthStencil: o.z && { format: 'depth32float', depthWriteEnabled: !!o.z.w, depthCompare: o.z.c, depthBias: o.z.b || 0, depthBiasSlopeScale: o.z.s || 0 },
      multisample: { count: o.ms > 1 ? 4 : 1 } });
  };
  // a render target: { c: [{ v: view or texture or SCREEN, k: clear colour, r: resolve view }], d: { v, k: clear depth } }
  R.target = (o) => ({ s: !!(o.c && o.c[0].v === SCREEN),
    colorAttachments: (o.c || []).map((c) => ({ view: c.v === SCREEN ? null : c.v.dv || c.v, resolveTarget: c.r && (c.r.dv || c.r), loadOp: c.k ? 'clear' : 'load', storeOp: c.r ? 'discard' : 'store', clearValue: c.k })),
    depthStencilAttachment: o.d && { view: o.d.v.dv || o.d.v, depthClearValue: o.d.k, depthLoadOp: o.d.k === undefined ? 'load' : 'clear', depthStoreOp: 'store' } });
  const P = { pipe: (x) => pe.setPipeline(x), group: (g) => pe.setBindGroup(0, g), vb: (s, b, o) => pe.setVertexBuffer(s, b, o), ib: (b) => pe.setIndexBuffer(b, 'uint32'),
    draw: (n, i = 1, f = 0, fi = 0) => pe.draw(n, i, f, fi), drawI: (n, i = 1, f = 0, fi = 0) => pe.drawIndexed(n, i, f, 0, fi), end: () => pe.end() };
  R.begin = (T) => { if (T.s) T.colorAttachments[0].view = ctx.getCurrentTexture().createView(); pe = enc.beginRenderPass(T); return P; };
  // GPU time: timestamps at the start of the frame's first pass and the end of its last
  let qs, qr, slot; const slots = [], subs = [null];
  if (hasTS) {
    qs = device.createQuerySet({ type: 'timestamp', count: 2 }); qr = device.createBuffer({ size: 16, usage: BU.QUERY_RESOLVE | BU.COPY_SRC });
    for (let i = 0; i < 4; i++) {
      const b = device.createBuffer({ size: 16, usage: BU.MAP_READ | BU.COPY_DST }), o = { b, busy: 0 };
      o.done = () => { const a = new BigInt64Array(b.getMappedRange()), ms = Number(a[1] - a[0]) / 1e6; b.unmap(); o.busy = 0; if (ms > 0 && ms < 1e3) { R.gpuMs = ms; if (R.onGpu) R.onGpu(ms); } };
      slots.push(o);
    }
  }
  const tsB = { querySet: qs, beginningOfPassWriteIndex: 0 }, tsE = { querySet: qs, endOfPassWriteIndex: 1 };
  R.frame = (first, last) => {
    enc = device.createCommandEncoder(); slot = null;
    if (first) { if (hasTS) for (const o of slots) if (!o.busy) { slot = o; break; } first.timestampWrites = slot ? tsB : undefined; last.timestampWrites = slot ? tsE : undefined; }
  };
  R.submit = () => {
    if (slot) { enc.resolveQuerySet(qs, 0, 2, qr, 0); enc.copyBufferToBuffer(qr, 0, slot.b, 0, 16); }
    subs[0] = enc.finish(); Q.submit(subs);
    if (slot) { slot.busy = 1; slot.b.mapAsync(GPUMapMode.READ).then(slot.done); }
  };
  R.idle = () => Q.onSubmittedWorkDone();
  // mip chain of a texture, recorded into the current frame
  const mipM = device.createShaderModule({ code: '@group(0)@binding(0) var t:texture_2d<f32>;@group(0)@binding(1) var s:sampler;@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{return vec4f(f32(i32(i&1u)*4-1),f32(i32(i>>1u)*4-1),0.,1.);}@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f{return textureSampleLevel(t,s,p.xy*2./vec2f(textureDimensions(t)),0.);}' });
  const mipS = device.createSampler({ minFilter: 'linear', magFilter: 'linear' }), mipP = {};
  R.mipper = (t) => {
    const f = t.format, p = mipP[f] ||= device.createRenderPipeline({ layout: 'auto', vertex: { module: mipM, entryPoint: 'vs' }, fragment: { module: mipM, entryPoint: 'fs', targets: [{ format: f }] } }), ps = [];
    for (let i = 1; i < t.mipLevelCount; i++) ps.push([{ colorAttachments: [{ view: R.view(t, i), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] },
      device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: R.view(t, i - 1) }, { binding: 1, resource: mipS }] })]);
    return () => { for (const [d, g] of ps) { const r = enc.beginRenderPass(d); r.setPipeline(p); r.setBindGroup(0, g); r.draw(3); r.end(); } };
  };
  // readback of rgba8 textures: grab() queues copies in the current frame, grabbed() delivers them
  let grabs = [];
  R.grab = (t, out, off) => {
    const b = device.createBuffer({ size: t.width * t.height * 4, usage: BU.MAP_READ | BU.COPY_DST });
    enc.copyTextureToBuffer({ texture: t }, { buffer: b, bytesPerRow: t.width * 4 }, [t.width, t.height]);
    grabs.push([b, out, off]);
  };
  R.grabbed = async () => { for (const [b, out, off] of grabs) { await b.mapAsync(GPUMapMode.READ); out.set(new Uint8Array(b.getMappedRange()), off); b.destroy(); } grabs = []; };
  return R;
}

// ---------------------------------------------------------------- WebGL2
function gpuWebGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw Error('WebGL2 is not available');
  const X = (n) => gl.getExtension(n);
  if (!X('EXT_color_buffer_float')) throw Error('This WebGL2 cannot render to float textures');
  X('OES_texture_float_linear');
  const AN = X('EXT_texture_filter_anisotropic'), CC = X('EXT_clip_control'), TQ = X('EXT_disjoint_timer_query_webgl2');
  if (CC) CC.clipControlEXT(CC.LOWER_LEFT_EXT, CC.ZERO_TO_ONE_EXT);
  const DZ = CC ? '' : '*2.-1.', DZC = CC ? '' : '*.5+.5';
  gl.bindVertexArray(gl.createVertexArray());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  const R = { kind: 'gl', ms: Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), gpuMs: 0 };
  R.lost = new Promise((r) => canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); r('WebGL context lost'); }));
  const FM = { rgba8unorm: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], rg8unorm: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE], r8unorm: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
    rgba16float: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], rgba32float: [gl.RGBA32F, gl.RGBA, gl.FLOAT], depth32float: [gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT] };
  const TG = { v: gl.ARRAY_BUFFER, i: gl.ELEMENT_ARRAY_BUFFER, u: gl.UNIFORM_BUFFER };
  R.buf = (d, k) => { const b = gl.createBuffer(); b.tg = TG[k]; gl.bindBuffer(b.tg, b); gl.bufferData(b.tg, d, typeof d === 'number' ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); return b; };
  R.put = (b, d, off = 0, s = 0, n = 0) => { gl.bindBuffer(b.tg, b); gl.bufferSubData(b.tg, off, d, s, n); };
  R.tex = (o) => {
    const fi = FM[o.f][0], t = { o, w: o.w, h: o.h, f: o.f };
    if (o.ms > 1) { t.rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, t.rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, R.ms, fi, o.w, o.h); if (!o.tb) return t; }
    t.tg = o.d ? gl.TEXTURE_3D : gl.TEXTURE_2D; t.t = gl.createTexture(); gl.bindTexture(t.tg, t.t);
    if (o.d) gl.texStorage3D(t.tg, o.mips || 1, fi, o.w, o.h, o.d); else gl.texStorage2D(t.tg, o.mips || 1, fi, o.w, o.h);
    const f = o.f === 'depth32float' || o.f === 'rgba32float' ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(t.tg, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(t.tg, gl.TEXTURE_MAG_FILTER, f);
    if (o.data) R.upload(t, o.data);
    return t;
  };
  R.upload = (t, data) => {
    const [, ff, ft] = FM[t.f]; gl.bindTexture(t.tg, t.t);
    if (t.o.d) gl.texSubImage3D(t.tg, 0, 0, 0, 0, t.w, t.h, t.o.d, ff, ft, data); else gl.texSubImage2D(t.tg, 0, 0, 0, t.w, t.h, ff, ft, data);
  };
  R.view = (t, m = 0) => ({ tex: t, m });
  R.free = (t) => { if (t.t) gl.deleteTexture(t.t); if (t.rb) gl.deleteRenderbuffer(t.rb); };
  R.smp = (o = {}) => {
    const s = gl.createSampler(), P = (k, v) => gl.samplerParameteri(s, k, v), W = o.r ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    P(gl.TEXTURE_MAG_FILTER, o.n ? gl.NEAREST : gl.LINEAR); P(gl.TEXTURE_MIN_FILTER, o.c ? gl.LINEAR : o.n ? gl.NEAREST_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR);
    P(gl.TEXTURE_WRAP_S, W); P(gl.TEXTURE_WRAP_T, W); P(gl.TEXTURE_WRAP_R, W);
    if (o.c) { P(gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); P(gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); }
    if (o.a > 1 && AN) gl.samplerParameterf(s, AN.TEXTURE_MAX_ANISOTROPY_EXT, o.a);
    return s;
  };
  R.layout = (E) => ({ E });
  // each texture gets the sampler named in its layout entry (none for tl: texelFetch only)
  R.group = (L, res) => ({ E: L.E, res, sm: L.E.map((e) => (e[0][0] === 't' && e[0] !== 'tl' ? res[L.E.findIndex((x) => x[1] === e[2])] : null)) });
  R.prog = (d) => {
    const src = glslOf(d, DZ, DZC), p = gl.createProgram();
    [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].forEach((ty, i) => { const s = gl.createShader(ty); gl.shaderSource(s, src[i]); gl.compileShader(s); gl.attachShader(p, s); });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      gl.getAttachedShaders(p).forEach((s, i) => { const l = gl.getShaderInfoLog(s); if (l) console.error(l + '\n' + numbered(src[i])); });
      throw Error('Shader error: ' + gl.getProgramInfoLog(p));
    }
    gl.useProgram(p); let ub = 0, tu = 0;
    d.L.E.forEach(([k, n], i) => {
      if (k === 'u') { const bi = gl.getUniformBlockIndex(p, 'U' + i); if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, ub); ub++; }
      else if (k[0] === 't') gl.uniform1i(gl.getUniformLocation(p, n), tu++);
    });
    return { p, d };
  };
  const DF = { greater: gl.GREATER, less: gl.LESS, 'less-equal': gl.LEQUAL, 'greater-equal': gl.GEQUAL, always: gl.ALWAYS };
  const VFM = { float32: [1, gl.FLOAT, 0], float32x2: [2, gl.FLOAT, 0], float32x3: [3, gl.FLOAT, 0], float32x4: [4, gl.FLOAT, 0], snorm8x4: [4, gl.BYTE, 1], unorm8x4: [4, gl.UNSIGNED_BYTE, 1], snorm16x4: [4, gl.SHORT, 1], unorm16x4: [4, gl.UNSIGNED_SHORT, 1] };
  R.pipe = (o) => {
    const need = new Uint8Array(16), vb = (o.vb || []).map((b) => ({ s: b.s, i: b.i, a: b.a.map(([l, f, of]) => { need[l] = b.i ? 2 : 1; return [l, ...VFM[f], of]; }) }));
    return { p: o.prog.p, vb, need, mode: o.strip ? gl.TRIANGLE_STRIP : gl.TRIANGLES, cull: o.cull, z: o.z, b: o.b };
  };
  // vertex attribute state: WebGL2 has no first-instance, so instance attributes are re-pointed per draw instead
  let cur, curT, fiNow = -1, dirty = 1;
  const vbB = [], vbO = [], on = new Uint8Array(16);
  const pipe = (P) => {
    cur = P; gl.useProgram(P.p);
    const z = P.z;
    if (z) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(DF[z.c]); gl.depthMask(!!z.w); } else { gl.disable(gl.DEPTH_TEST); gl.depthMask(false); }
    if (z && z.b) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(z.s || 0, z.b); } else gl.disable(gl.POLYGON_OFFSET_FILL);
    if (P.cull && P.cull !== 'none') { gl.enable(gl.CULL_FACE); gl.cullFace(P.cull === 'back' ? gl.BACK : gl.FRONT); } else gl.disable(gl.CULL_FACE);
    if (P.b) { gl.enable(gl.BLEND); gl.blendEquation(P.b === 'max' ? gl.MAX : gl.FUNC_ADD); gl.blendFunc(gl.ONE, P.b === 'a' ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE); } else gl.disable(gl.BLEND);
    for (let l = 0; l < 16; l++) {
      const n = P.need[l];
      if (n !== on[l]) { if (!n) gl.disableVertexAttribArray(l); else { if (!on[l]) gl.enableVertexAttribArray(l); gl.vertexAttribDivisor(l, n - 1); } on[l] = n; }
    }
    dirty = 1;
  };
  const apply = (fi) => {
    if (!dirty && fi === fiNow) return;
    const V = cur.vb;
    for (let s = 0; s < V.length; s++) {
      const b = V[s]; if (!dirty && !b.i) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, vbB[s]);
      const base = vbO[s] + (b.i ? fi * b.s : 0);
      for (let j = 0; j < b.a.length; j++) { const a = b.a[j]; gl.vertexAttribPointer(a[0], a[1], a[2], !!a[3], b.s, base + a[4]); }
    }
    dirty = 0; fiNow = fi;
  };
  const att = (a, v) => { const t = v.tex || v; if (t.rb) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, t.rb); else gl.framebufferTexture2D(gl.FRAMEBUFFER, a, gl.TEXTURE_2D, t.t, v.m || 0); };
  const fbo = (cs, d) => {
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    cs.forEach((v, i) => att(gl.COLOR_ATTACHMENT0 + i, v)); if (d) att(gl.DEPTH_ATTACHMENT, d);
    gl.drawBuffers(cs.length ? cs.map((_, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE]);
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (st !== gl.FRAMEBUFFER_COMPLETE) console.error('incomplete framebuffer 0x' + st.toString(16));
    return f;
  };
  R.target = (o) => {
    const c = o.c || [], T = { o, ck: c.map((x) => x.k && new Float32Array(x.k)), dk: o.d && o.d.k !== undefined && new Float32Array([o.d.k]) };
    if (c[0] && c[0].v === SCREEN) { T.fb = null; return T; }
    const v0 = c[0] ? c[0].v : o.d.v, t0 = v0.tex || v0; T.w = Math.max(1, t0.w >> (v0.m || 0)); T.h = Math.max(1, t0.h >> (v0.m || 0));
    T.fb = fbo(c.map((x) => x.v), o.d && o.d.v);
    if (c[0] && c[0].r) T.rf = fbo([c[0].r]);
    const dt = o.d && (o.d.v.tex || o.d.v);
    if (dt && dt.rb && dt.t) T.df = fbo([], { tex: { t: dt.t } }); // multisampled depth that shaders read: resolved at the end of the pass
    return T;
  };
  const blit = (a, b, w, h, m) => { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, m, gl.NEAREST); };
  const PG = {
    pipe,
    group: (G) => {
      let ub = 0, tu = 0; const E = G.E;
      for (let i = 0; i < E.length; i++) {
        const k = E[i][0], r = G.res[i];
        if (k === 'u') gl.bindBufferBase(gl.UNIFORM_BUFFER, ub++, r);
        else if (k[0] === 't') { const t = r.tex || r; gl.activeTexture(gl.TEXTURE0 + tu); gl.bindTexture(t.tg, t.t); gl.bindSampler(tu++, G.sm[i]); }
      }
    },
    vb: (s, b, o = 0) => { vbB[s] = b; vbO[s] = o; dirty = 1; },
    ib: (b) => gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b),
    draw: (n, i = 1, f = 0, fi = 0) => { apply(fi); gl.drawArraysInstanced(cur.mode, f, n, i); },
    drawI: (n, i = 1, f = 0, fi = 0) => { apply(fi); gl.drawElementsInstanced(cur.mode, n, gl.UNSIGNED_INT, f * 4, i); },
    end: () => { const T = curT; if (T.rf) blit(T.fb, T.rf, T.w, T.h, gl.COLOR_BUFFER_BIT); if (T.df) blit(T.fb, T.df, T.w, T.h, gl.DEPTH_BUFFER_BIT); },
  };
  R.begin = (T) => {
    curT = T; gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    if (T.fb) gl.viewport(0, 0, T.w, T.h); else gl.viewport(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < T.ck.length; i++) if (T.ck[i]) { gl.colorMask(true, true, true, true); gl.clearBufferfv(gl.COLOR, i, T.ck[i]); }
    if (T.dk) { gl.depthMask(true); gl.clearBufferfv(gl.DEPTH, 0, T.dk); }
    return PG;
  };
  // GPU time from EXT_disjoint_timer_query_webgl2 when the browser offers it
  const pool = TQ ? [0, 1, 2, 3].map(() => ({ q: gl.createQuery(), busy: 0 })) : [], pend = [];
  let act = null;
  R.frame = (first) => { if (first && TQ && !act) { act = pool.find((o) => !o.busy) || null; if (act) { gl.beginQuery(TQ.TIME_ELAPSED_EXT, act.q); act.busy = 1; } } };
  R.submit = () => {
    if (act) { gl.endQuery(TQ.TIME_ELAPSED_EXT); pend.push(act); act = null; }
    while (pend.length && gl.getQueryParameter(pend[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      const o = pend.shift(); o.busy = 0;
      if (!gl.getParameter(TQ.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(o.q, gl.QUERY_RESULT) / 1e6; if (ms > 0 && ms < 1e3) { R.gpuMs = ms; if (R.onGpu) R.onGpu(ms); } }
    }
  };
  R.idle = async () => { gl.finish(); };
  R.mipper = (t) => () => { gl.bindTexture(t.tg, t.t); gl.generateMipmap(t.tg); };
  R.grab = (t, out, off) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.rfb ||= fbo([t])); gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, out, off); };
  R.grabbed = async () => {};
  return R;
}
