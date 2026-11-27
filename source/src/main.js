// ============================================================================
// start-up, the world build, the render graph, the frame loop, input and the menu
// ============================================================================
const $ = (id) => document.getElementById(id);
let canvas = $('c');
const info = $('i'), body = document.body;
// a phone held upright gets the page turned on its side (see template.html)
const rot = matchMedia('(orientation:portrait) and (pointer:coarse)');
// loading bar: each stage glides it to `to` (the share done) over ~`ms` on the compositor, so it moves while this
// thread is busy
let loaded = 0, dead; // dead: the graphics device was lost
const say = (m, to, ms) => {
  if (!dead) $('s').textContent = m;
  const a = $('b').animate({ transform: [`scaleX(${loaded})`, `scaleX(${to})`] }, { duration: ms, fill: 'forwards', easing: 'cubic-bezier(.3,.5,.5,1)' });
  loaded = to;
  return new Promise((r) => { a.ready.then(() => setTimeout(r)); setTimeout(r, document.hidden ? 0 : 1e3); });
};
const fail = (m) => { throw new Error(m, { cause: 1 }); }; // cause marks a message that is shown as it is

// ---------------------------------------------------------------- the menu's parts that work while the valley loads
// The tabs (the chosen one's page shows; Room once the valley is ready), the tips under the loading bar, and the
// choices: the creature and the controls are kept for when the world is ready (the menu code below takes them over),
// detail and renderer reload the page with theirs
const tabB = [...$('nv').querySelectorAll('button')], pages = [...$('pg').children], nr = $('nr');
let tabN = 0;
const tab = (i) => { tabN = i; tabB.forEach((b, j) => b.classList.toggle('on', j === i)); pages.forEach((p, j) => p.classList.toggle('on', j === i)); };
tabB.forEach((b, i) => (b.onclick = () => tab(i)));
if (nr) nr.disabled = true;
const mapPick = $('mp');
for (const [id, r] of Object.entries(REGIONS)) mapPick.add(new Option(r.name, id));
mapPick.value = MAP_ID;
$('ma').textContent = REGION.about;
mapPick.onchange = () => {
  const id = regionId(mapPick.value);
  if (!id || id === MAP_ID) return;
  keep('slimevaleMap', id);
  const url = new URL(location.href);
  url.searchParams.set('map', id); url.searchParams.delete('room');
  location.assign(url.href);
};
const tips = $('tp').children;
let tipN = (Math.random() * tips.length) | 0;
const tip = () => { for (const e of tips) e.className = ''; tips[tipN].className = 'on'; tipN = (tipN + 1) % tips.length; };
tip();
const tipT = setInterval(tip, 5e3);
const chB = $('ch').querySelectorAll('button'), cwEl = $('cw');
let spPick = 0;
try { const v = +localStorage.slimevaleSp; if (v > 0 && v < 4) spPick = v | 0; } catch {}
const litSp = (sp) => { chB.forEach((b, i) => (b.className = i === sp ? 'on' : '')); cwEl.textContent = chB[sp].dataset.d; };
chB.forEach((b, i) => (b.onclick = () => { spPick = i; keep('slimevaleSp', i); litSp(i); }));
litSp(spPick);
const ctB = $('ct').querySelectorAll('button');
let ctl = 0;
try { ctl = +localStorage.slimevaleIn | 0; } catch {}
if (!navigator.maxTouchPoints) ctB[1].disabled = true; // no touch screen
if (ctl < 0 || ctl > 3 || ctB[ctl].disabled) ctl = 0;
const litCt = () => { ctB.forEach((b, i) => (b.className = i === ctl ? 'on' : '')); document.documentElement.className = ['', 'ts', 'km', 'gp'][ctl || CTL]; };
ctB.forEach((b, i) => (b.onclick = () => { ctl = i; keep('slimevaleIn', i); litCt(); }));
litCt();
const opts = () => {
  $('q').querySelectorAll('button').forEach((b, i) => { b.className = i === 2 - LV ? 'on' : ''; b.onclick = () => { keep('slimevale', [2 - i, API]); location.reload(); }; });
  $('r').querySelectorAll('button').forEach((b, i) => {
    const a = i ? 'gl' : 'gpu';
    b.className = a === API ? 'on' : ''; b.disabled = a === 'gpu' && !navigator.gpu;
    b.onclick = () => { keep('slimevale', [LV, a]); location.reload(); };
  });
};
opts();

// ---------------------------------------------------------------- renderer: WebGPU, or WebGL2 when WebGPU is missing or fails
await say('Waking up…', 0.03, 300);
let R;
try { if (API !== 'gpu') throw 0; R = await gpuWebGPU(canvas); }
catch (e) {
  if (e) console.warn('WebGPU unavailable, using WebGL2: ' + (e.message || e));
  if (API === 'gpu') { const c2 = canvas.cloneNode(); canvas.replaceWith(c2); canvas = c2; API = 'gl'; opts(); }
  try { R = gpuWebGL(canvas); } catch { fail('OpenWorld needs WebGPU or WebGL2. Try a current Chrome, Edge, Firefox or Safari.'); }
}
// out of memory or a GPU timeout: reload a level lower, below Low on WebGL2, else say what happened
R.lost.then((m) => {
  if (!m) return;
  console.warn('graphics device lost: ' + m);
  if (LV < 2) { keep('slimevale', [LV + 1, API]); location.reload(); } else if (API === 'gpu') { keep('slimevale', [LV, 'gl']); location.reload(); }
  dead = body.className = 'l e'; $('s').textContent = 'The graphics device was lost. Reload the page to try again.';
});
const HDR = 'rgba16float', DEP = 'depth32float';
const sR = R.smp({ r: 1, a: LV > 1 ? 1 : 8 }), sC = R.smp(), sS = R.smp({ c: 1 });
const Ls = R.layout([['u', 'g:G'], ['s', 'sR'], ['s', 'sC'], ['c', 'sS'], ['td', 'tSh', 'sS'], ['t', 'tW', 'sR'], ['t', 'tD', 'sR'], ['t3', 'tV', 'sC'], ['t', 'tM', 'sC'], ['t', 'tH', 'sC'], ['t', 'tT', 'sC']]);
const Ld = R.layout([['u', 'du:DU']]), L0 = R.layout([]), Lw = R.layout([['u', 'wt:vec4']]), Lf = R.layout([['u', 'fd:vec4']]);
const Lr = R.layout([['u', 'g:G'], ['c', 'sS'], ['td', 'tSh', 'sS'], ['tl', 'tDp', null, AA > 1]]);
const Lrb = R.layout([['t', 'tR', 'sC'], ['s', 'sC']]), Lb = R.layout([['t', 'tB', 'sB'], ['s', 'sB']]);
const Lp = R.layout([['u', 'g:G'], ['s', 'sC'], ['t', 'tS', 'sC'], ['t', 'tR', 'sC'], ['t', 'tB', 'sC'], ['tl', 'tDp', null, AA > 1]]);
const prog = (L, d) => R.prog({ L, ...d });
const once = (f) => { R.frame(); f(); R.submit(); };
const fullPass = (T, P, G) => { const p = R.begin(T); p.pipe(P); if (G) p.group(G); p.draw(3); p.end(); };
const tShadow = R.tex({ w: SHADOW, h: SHADOW, f: DEP, rt: 1 }), tDummy = R.tex({ w: 1, h: 1, f: DEP, rt: 1 });
const tWater = R.tex({ w: WATER, h: WATER, f: HDR, mips: 5, rt: 1 }), tDetail = R.tex({ w: 1024, h: 1024, f: 'rgba8unorm', mips: 11, rt: 1 });
const TRS = LV ? 1024 : 2048, tTrail = R.tex({ w: TRS, h: TRS, f: HDR, rt: 1 }), tBlack = R.tex({ w: 2, h: 2, f: HDR, rt: 1 });
const UB = new Float32Array(132), UBS = new Float32Array(132), ubo = R.buf(UB.byteLength, 'u'), uboS = R.buf(UBS.byteLength, 'u');
const WT = new Float32Array(4), uboW = R.buf(16, 'u'), FD = new Float32Array(4), uboF = R.buf(16, 'u');

// ---------------------------------------------------------------- the world: GPU density field, read back and built on
await say('Shaping the valley…', 0.08, 700);
keep('slimevaleLoad', 1); // a load in progress (quality.js); leaving the page before it ends is not a crash
addEventListener('pagehide', () => keep('slimevaleLoad', ''));
const DUA = new Float32Array(172), ubD = R.buf(DUA.byteLength, 'u'), gD = R.group(Ld, [ubD]);
{ // ground heights at the anchors of the designed shapes
  const t = R.tex({ w: 64, h: 1, f: 'rgba8unorm', rt: 1 }), out = new Uint8Array(256), P = R.pipe({ prog: prog(Ld, SH_PROBE), f: 'rgba8unorm' });
  PROBES.forEach((p, i) => { DUA[12 + i * 4] = p[0]; DUA[13 + i * 4] = p[1]; });
  R.put(ubD, DUA);
  once(() => { fullPass(R.target({ c: [{ v: t, k: [0, 0, 0, 0] }] }), P, gD); R.grab(t, out, 0); });
  await R.grabbed();
  primBuffer(PROBES.map((_, i) => (out[i * 4] * 256 + out[i * 4 + 1]) / 256 - 64)).forEach((v, i) => (DUA[12 + i] = v));
  R.free(t);
}
let D;
{
  DUA.set([NX, NY, NZ, 0, OX, OY, OZ, VS, MESAS.length, ARCHES.length, HOLES.length, ISLANDS.length]);
  const t = R.tex({ w: NX, h: NZ, f: 'rgba8unorm', rt: 1 }), T = R.target({ c: [{ v: t, k: [0, 0, 0, 0] }] }), P = R.pipe({ prog: prog(Ld, SH_DENS), f: 'rgba8unorm' });
  const raw = new Uint8Array(NX * NY * NZ);
  for (let k = 0; k < NY / 4; k++) { DUA[3] = k * 4; R.put(ubD, DUA); once(() => { fullPass(T, P, gD); R.grab(t, raw, k * NX * NZ * 4); }); }
  await R.grabbed();
  R.free(t);
  await say('Carving caves…', 0.3, 700);
  D = unpackDensity(raw);
  connectRock(D);
}
const CL = buildCollision(D);
await say('Laying the ground…', 0.4, 700);
const T = buildTerrain(D), maps = buildMaps(D);
await say('Growing trees…', 0.52, 1600);
const { ms: meshes, trees } = buildMeshes();
const Wd = makeWorld(D, maps, trees);
const volD = buildVolume(D, Wd.canopy);
D = null; // the GPU gets its own copies below, the rest is garbage now

// ---------------------------------------------------------------- GPU copies
await say('Painting the meadows…', 0.7, 700);
// all meshes in one vertex + index buffer; indices absolute (WebGL2 has no base vertex)
let nV = 0, nI = 0;
for (const m of meshes) { m.v0 = nV; m.i0 = nI; nV += m.nv; nI += m.ib.length; }
const allV = new Uint8Array(nV * 16), allI = new Uint32Array(nI);
for (const m of meshes) { allV.set(new Uint8Array(m.vb), m.v0 * 16); for (let k = 0; k < m.ib.length; k++) allI[m.i0 + k] = m.ib[k] + m.v0; }
const vbMesh = R.buf(allV, 'v'), ibMesh = R.buf(allI, 'i'), vbTerr = R.buf(new Uint8Array(T.vb), 'v'), ibTerr = R.buf(T.ib, 'i');
const vbIdent = R.buf(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0]), 'v');
const vbProp = Wd.props.map((p) => (p.n ? R.buf(p.data, 'v') : null));
const vbLeaf = R.buf(new Uint8Array(Wd.leaves.buf), 'v'), vbLeafF = R.buf(new Uint8Array(Wd.leavesF.buf), 'v');
const nFish = Wd.fish.length / 8, vbFish = R.buf(Wd.fish.length ? Wd.fish : new Float32Array(8), 'v');
const NMOTE = 2400 / THIN | 0, motes = new Float32Array(NMOTE * 4);
rseed(40); for (let i = 0; i < motes.length; i++) motes[i] = rnd();
const vbMote = R.buf(motes, 'v');
// grass: one index pattern of 32 x 32 blades, 5 rows of 2 vertices each
const gIdx = new Uint32Array(1024 * 24);
for (let b = 0, k = 0; b < 1024; b++) for (let r = 0; r < 4; r++) { const v = b * 10 + r * 2; gIdx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], k); k += 6; }
const ibGrass = R.buf(gIdx, 'i'), MAXT = 1200, TILES = new Float32Array(MAXT * 4), vbTiles = R.buf(TILES.byteLength, 'v');
const tV = R.tex({ w: NX / 2, h: NY / 2, d: NZ / 2, f: 'rg8unorm', data: volD });
const tM = R.tex({ w: NX, h: NZ, f: 'rgba8unorm', data: maps.gm }), tH = R.tex({ w: NX, h: NZ, f: HDR, data: maps.hm });
const mkG0 = (u, sh) => R.group(Ls, [u, sR, sC, sS, sh, tWater, tDetail, tV, tM, tH, tTrail]);
const G0 = mkG0(ubo, tShadow), G0s = mkG0(uboS, tDummy);
const gW = R.group(Lw, [uboW]), gF = R.group(Lf, [uboF]);

// ---------------------------------------------------------------- the game
const sfx = mkSfx();
const game = makeGame(Wd, CL, maps, sfx);
let dayClock = MAP_ID === 'marsh' ? 192 : 36, dark = 0, weather = 0, photo = false, photoPending = false;
const skies = {
  vale: ['Rain', 1], coast: ['Sea mist', 0], snow: ['Snow', 2], marsh: ['Marsh fog', 0], canyon: ['Dust haze', 0],
};
const [weatherName, particlesKind] = skies[MAP_ID];
const inRoom = () => game.room || mapPick.disabled;
const solo = makeSolo(game, () => go(), () => { dayClock = 225; }, inRoom);
function atmosphere(dt) {
  if (!menu && !photo) dayClock = (dayClock + dt) % 300;
  dark = sstep(0.13, -0.5, sin(dayClock / 300 * TAU));
  weather = sstep(0.32, 0.88, sin(dayClock * 0.061 + 1.5)) * (MAP_ID === 'marsh' ? 0.72 : 0.6);
  const label = (dark > 0.6 ? 'Night' : dark > 0.03 ? 'Twilight' : 'Day') + ' · ' + (weather > 0.17 ? weatherName : 'Clear');
  if ($('jw').textContent !== label) $('jw').textContent = label;
}
const SLM = meshes[M_SLIME], ORBM = meshes[M_ORB], FISHM = meshes[M_FISH], CRM = [0, 1, 2].map((k) => meshes[M_CRIT + k]);
const vbSlime = R.buf(game.SI.byteLength, 'v'), vbCrit = R.buf(game.CRI.byteLength, 'v'), vbOrb = R.buf(game.OI.byteLength, 'v'), vbPart = R.buf(game.PI_.byteLength, 'v'), vbTrail = R.buf(game.TRI.byteLength, 'v');

// ---------------------------------------------------------------- pipelines
await say('Mixing the colours…', 0.82, 900);
const VB_MESH = { s: 16, a: [[0, 'float32x3', 0], [1, 'snorm8x4', 12]] };
const inst = (s, n, l0 = 2) => ({ s, i: 1, a: Array.from({ length: n }, (_, k) => [l0 + k, 'float32x4', k * 16]) });
const VB_SOLID = [VB_MESH, inst(48, 3)], VB_LEAF = [{ s: 36, i: 1, a: [[0, 'float32x4', 0], [1, 'float32x4', 16], [2, 'unorm8x4', 32]] }];
const Z = { c: 'greater', w: 1 }, ZR = { c: 'greater' }, ZS = { c: 'less', w: 1, b: 2, s: 1.5 };
const scene = (pr, o) => R.pipe({ prog: pr, f: HDR, ms: AA, z: Z, ...o });
const shadowP = (pr, o) => R.pipe({ prog: pr, z: ZS, ...o });
const mSolid = prog(Ls, SH_SOLID), mSolidSh = prog(Ls, SH_SOLIDSH);
const pTerrain = scene(mSolid, { vb: VB_SOLID, cull: 'back' }), pSolid = scene(mSolid, { vb: VB_SOLID });
const pLeaf = scene(prog(Ls, SH_LEAF(5, 64)), { vb: VB_LEAF, strip: 1 }), pLeafF = scene(prog(Ls, SH_LEAF(3, 430)), { vb: VB_LEAF, strip: 1 });
const pGrass = scene(prog(Ls, SH_GRASS), { vb: [inst(16, 1, 0)] });
const pFar = scene(prog(Ls, SH_FAR), { strip: 1 }), pSky = scene(prog(Ls, SH_SKY), { z: ZR });
const pFish = scene(prog(Ls, SH_FISH), { vb: [VB_MESH, inst(32, 2)] }), pOrb = scene(prog(Ls, SH_ORB), { vb: [VB_MESH, inst(32, 2)] });
const pSlime = scene(prog(Ls, SH_SLIME), { vb: [VB_MESH, inst(96, 6)], b: 'a', cull: 'back' }), pCrit = scene(prog(Ls, SH_CRIT), { vb: [VB_MESH, inst(96, 6)], cull: 'back' });
const pLake = scene(prog(Ls, SH_LAKE), { strip: 1, b: 'a' });
const pPart = scene(prog(Ls, SH_PART), { vb: [inst(48, 3, 0)], strip: 1, b: 'a', z: ZR }), pMote = scene(prog(Ls, SH_MOTE), { vb: [inst(16, 1, 0)], strip: 1, b: 'a', z: ZR });
const pTerrSh = shadowP(mSolidSh, { vb: VB_SOLID, cull: 'front' }), pSolidSh = shadowP(mSolidSh, { vb: VB_SOLID }), pLeafSh = shadowP(prog(Ls, SH_LEAFSH), { vb: VB_LEAF, strip: 1 });
const pWater = R.pipe({ prog: prog(Lw, SH_WATER), f: HDR }), waterMips = R.mipper(tWater);
const pTrail = R.pipe({ prog: prog(L0, SH_TRAIL), f: HDR, b: 'max', strip: 1, vb: [inst(32, 2, 0)] }), pFade = R.pipe({ prog: prog(Lf, SH_FADE), f: HDR, b: 'a' });
const pRays = RAYN ? R.pipe({ prog: prog(Lr, SH_RAYS), f: HDR }) : null, pRB = RAYN ? R.pipe({ prog: prog(Lrb, SH_RBLUR), f: HDR }) : null;
const pDown0 = R.pipe({ prog: prog(Lb, SH_DOWN0), f: HDR }), pDown = R.pipe({ prog: prog(Lb, SH_DOWN), f: HDR }), pUp = R.pipe({ prog: prog(Lb, SH_UP), f: HDR, b: 'add' });
const pPost = R.pipe({ prog: prog(Lp, SH_POST), f: SCREEN });
const T_WATER = R.target({ c: [{ v: R.view(tWater, 0), k: [0, 0, 0, 0] }] }), T_TRAIL = R.target({ c: [{ v: tTrail }] });

// ---------------------------------------------------------------- one-time bakes: detail texture, sun shadow map
// the sun's shadow matrix: an orthographic box around the valley, looking down SUN
{
  const L = SUN, lr = [L[1], -L[0], 0], ll = hypot(...lr); lr[0] /= ll; lr[1] /= ll;
  const lu = [L[1] * lr[2] - L[2] * lr[1], L[2] * lr[0] - L[0] * lr[2], L[0] * lr[1] - L[1] * lr[0]];
  const Rr = 230, d0 = -260, d1 = 260, m = UBS;
  m[0] = lr[0] / Rr; m[4] = lr[1] / Rr; m[8] = lr[2] / Rr; m[12] = 0;
  m[1] = lu[0] / Rr; m[5] = lu[1] / Rr; m[9] = lu[2] / Rr; m[13] = 0;
  m[2] = -L[0] / (d1 - d0); m[6] = -L[1] / (d1 - d0); m[10] = -L[2] / (d1 - d0); m[14] = d1 / (d1 - d0);
  m[3] = 0; m[7] = 0; m[11] = 0; m[15] = 1;
  for (let i = 0; i < 16; i++) UB[16 + i] = UBS[16 + i] = m[i];
  UBS[52] = 1; UBS[54] = 1; UBS[63] = -99; // no wind, no slimes, no shock wave, full draw distance: a still scene
  R.put(uboS, UBS);
}
once(() => {
  fullPass(R.target({ c: [{ v: R.view(tDetail, 0), k: [0, 0, 0, 0] }] }), R.pipe({ prog: prog(L0, SH_DETAIL), f: 'rgba8unorm' }));
  R.mipper(tDetail)();
});
once(() => {
  const p = R.begin(R.target({ d: { v: tShadow, k: 1 } }));
  p.group(G0s);
  p.pipe(pTerrSh); p.vb(0, vbTerr); p.vb(1, vbIdent); p.ib(ibTerr); p.drawI(T.ib.length, 1, 0, 0);
  p.pipe(pSolidSh); p.vb(0, vbMesh); p.ib(ibMesh);
  for (let i = 0; i < 29; i++) if (vbProp[i] && i !== 6) { p.vb(1, vbProp[i]); p.drawI(meshes[i].ib.length, Wd.props[i].n, meshes[i].i0, 0); }
  p.pipe(pLeafSh); p.vb(0, vbLeaf); p.draw(6, Wd.leaves.n);
  p.end();
});
for (const o of [Wd.leaves, Wd.leavesF, ...Wd.props]) o.buf = o.data = 0; // the GPU has them now
T.vb = T.ib = 0;

// ---------------------------------------------------------------- render targets (rebuilt on resize)
// The scene is drawn at `pix` pixels and scaled up to the window. frame() tunes it and the draw distance scale `det`
// for 60 fps; both start where the last visit left them.
const PIXMAX = 2560 * 1440, PIXMIN = mob ? 25e4 : 5e5, DETMIN = 0.45, NB = 6;
let W = 0, H = 0, DW = 0, DH = 0, pix = +SV[2] || (LV > 1 ? 6e5 : mob ? 1280 * 720 : PIXMAX), det = +SV[3] || 1;
let dynN = 0, dynT = 0, dynG = 0, dynGN = 0, dynBad = 0, dynOk = 0, dynWait = 3;
let T_SCENE, T_RAYS, T_BLUR, T_POST, gRays, gBlur, gPost, bloomT = [], bloomG = [], targets = [];
function resize() {
  DW = max(2, round(canvas.clientWidth * devicePixelRatio)); DH = max(2, round(canvas.clientHeight * devicePixelRatio));
  const s = min(1, sqrt(pix / (DW * DH))), w = max(2, round(DW * s) & ~1), h = max(2, round(DH * s) & ~1);
  if (w === W && h === H) return;
  dynN = dynG = dynGN = 0; dynT = -300; // let the new size settle before measuring again
  W = w; H = h; canvas.width = W; canvas.height = H;
  for (const t of targets) R.free(t);
  const tMS = AA > 1 ? R.tex({ w: W, h: H, f: HDR, ms: 4 }) : null, tDp = R.tex({ w: W, h: H, f: DEP, ms: AA, tb: 1, rt: 1 }), tRes = R.tex({ w: W, h: H, f: HDR, rt: 1 });
  const tRay = R.tex({ w: W / 2, h: H / 2, f: HDR, rt: 1 }), tRay2 = R.tex({ w: W / 2, h: H / 2, f: HDR, rt: 1 });
  targets = [tMS, tDp, tRes, tRay, tRay2].filter(Boolean);
  const bl = []; for (let i = 0; i < NB; i++) { const t = R.tex({ w: max(1, W >> (i + 1)), h: max(1, H >> (i + 1)), f: HDR, rt: 1 }); bl.push(t); targets.push(t); }
  T_SCENE = R.target({ c: [{ v: tMS || tRes, k: [0, 0, 0, 1], r: tMS ? tRes : undefined }], d: { v: tDp, k: 0 } });
  T_RAYS = R.target({ c: [{ v: tRay, k: [0, 0, 0, 0] }] }); T_BLUR = R.target({ c: [{ v: tRay2, k: [0, 0, 0, 0] }] });
  T_POST = R.target({ c: [{ v: SCREEN, k: [0, 0, 0, 1] }] });
  if (RAYN) { gRays = R.group(Lr, [ubo, sS, tShadow, tDp]); gBlur = R.group(Lrb, [tRay, sC]); }
  gPost = R.group(Lp, [ubo, sC, tRes, RAYN ? tRay2 : tBlack, bl[0], tDp]);
  bloomT = []; bloomG = [];
  for (let i = 0; i < NB; i++) { bloomT.push(R.target({ c: [{ v: bl[i], k: [0, 0, 0, 0] }] })); bloomG.push(R.group(Lb, [i ? bl[i - 1] : tRes, sC])); }
  for (let i = NB - 1; i > 0; i--) { bloomT.push(R.target({ c: [{ v: bl[i - 1] }] })); bloomG.push(R.group(Lb, [bl[i], sC])); }
  UB[48] = W; UB[49] = H; UB[50] = 1 / W; UB[51] = 1 / H;
}
resize();
addEventListener('resize', resize);
R.onGpu = (ms) => { if (dynT > 0) { dynG += ms; dynGN++; } };

// ---------------------------------------------------------------- culling and drawing
// camera basis for culling: position, forward, right (level), up
const F = new Float64Array(12), TANH = 0.6, NEAR = 0.1, EXPO = 1, RAYS = 0.6;
const rowOrd = new Uint8Array(CELLS);
// Draws the cells of a cell-sorted buffer that are in view and within [minD, maxD) (scaled by `det` except for the
// terrain) as merged runs, nearest rows first. mode 1 terrain quads, 2 mesh instances, 0 leaf strips of `verts`
function drawCells(p, set, mar, mode, mesh, verts, minD, maxD) {
  const start = set.start, lo = set.lo, hi = set.hi, cx = F[0], cy = F[1], cz = F[2], fx = F[3], fy = F[4], fz = F[5], rx = F[6], rz = F[8], ux = F[9], uy = F[10], uz = F[11];
  const ds = mode === 1 ? 1 : det * det, tx = TANH * W / H, hw = CELLW * 0.5, ex = hw + mar, min2 = minD * minD * ds, max2 = maxD * maxD * ds;
  for (let k = 0; k < CELLS; k++) {
    const rw = rowOrd[k], row = rw * CELLS, pz = OZ + (rw + 0.5) * CELLW - cz, hz = max(abs(pz) - hw, 0);
    let run = -1;
    for (let x = 0; x <= CELLS; x++) {
      const c = row + x; let v = false;
      if (x < CELLS) {
        const l = lo[c], h = hi[c];
        if (l <= h) {
          const px = OX + (x + 0.5) * CELLW - cx, py = (l + h) * 0.5 - cy, ey = (h - l) * 0.5 + mar, hx = max(abs(px) - hw, 0), h2 = hx * hx + hz * hz;
          if (h2 < max2 && h2 >= min2) {
            const lim = px * fx + py * fy + pz * fz + ex * abs(fx) + ey * abs(fy) + ex * abs(fz);
            if (lim >= 0 && abs(px * rx + pz * rz) - ex * (abs(rx) + abs(rz)) <= lim * tx) v = abs(px * ux + py * uy + pz * uz) - ex * (abs(ux) + abs(uz)) - ey * abs(uy) <= lim * TANH;
          }
        }
      }
      if (v) { if (run < 0) run = c; } else if (run >= 0) {
        const a = start[run], n = start[c] - a;
        if (n > 0) { if (mode === 1) p.drawI(n * 6, 1, a * 6, 0); else if (mode === 2) p.drawI(mesh.ib.length, n, mesh.i0, a); else p.draw(verts, n, 0, a); }
        run = -1;
      }
    }
  }
}
// is a sphere in view (for the grass tiles)
const seen = (x, y, z, r) => {
  const px = x - F[0], py = y - F[1], pz = z - F[2], d = px * F[3] + py * F[4] + pz * F[5];
  if (d < -r) return false;
  const lim = d + r * 1.5;
  return abs(px * F[6] + pz * F[8]) <= lim * TANH * W / H + r && abs(px * F[9] + py * F[10] + pz * F[11]) <= lim * TANH + r;
};
// grass and flower rings around the camera: blade spacing, ring id, inner and outer radius
const RINGS = [[0.1, 0, 0, 14], [0.2, 1, 12, 32], [0.4, 2, 28, 78], [0.35, 5, 0, 24], [0.7, 6, 22, 60]];
let nTiles = 0;
function pickTiles() {
  nTiles = 0;
  const cx = F[0], cz = F[2];
  for (let k = 0; k < RINGS.length; k++) {
    const g = RINGS[k], s = g[0] * GRASS, ts = s * 32, ro = g[3] * det + 3, ri = max(0, g[2] - 3);
    const x0 = floor((cx - ro) / ts), x1 = floor((cx + ro) / ts), z0 = floor((cz - ro) / ts), z1 = floor((cz + ro) / ts);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      const ax = tx * ts, az = tz * ts, nx = clamp(cx, ax, ax + ts) - cx, nz = clamp(cz, az, az + ts) - cz;
      if (nx * nx + nz * nz > ro * ro) continue;
      const fx = max(abs(ax - cx), abs(ax + ts - cx)), fz = max(abs(az - cz), abs(az + ts - cz));
      if (fx * fx + fz * fz < ri * ri) continue;
      const mx = ax + ts / 2, mz = az + ts / 2;
      if (mx * mx + mz * mz > (PLAY + 22) ** 2 || !seen(mx, Wd.ground(mx, mz) + 0.3, mz, ts * 0.75 + 1.5) || nTiles >= MAXT) continue;
      const o = nTiles++ * 4; TILES[o] = ax; TILES[o + 1] = az; TILES[o + 2] = s; TILES[o + 3] = g[1];
    }
  }
}
// LOD sets for the props: mesh, first distance, last distance, mesh drawn instead beyond (boulders)
const PROPS = [[0, 0, 90], [1, 0, 90], [2, 0, 90], [3, 0, 45, 7, 260], [4, 0, 45, 8, 260], [5, 0, 45, 9, 260], [6, 0, 30], [23, 0, 160], [24, 0, 160], [25, 0, 220], [26, 0, 220], [27, 0, 120], [28, 0, 300]];
for (let i = M_OAK; i <= M_GREAT; i++) PROPS.push([i, 0, 430]);
let fadeT = 0, frameN = 0;
const OFF = {}; // parts of the frame switched off by the development tools (dev.js) to measure them
function render(dt) {
  const c = game.cam;
  // camera basis (right vector is level)
  const fl = hypot(c.fx, c.fy, c.fz) || 1, fx = c.fx / fl, fy = c.fy / fl, fz = c.fz / fl, hl = hypot(fx, fz) || 1, rx = -fz / hl, rz = fx / hl;
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy, cx = c.x, cy = c.y, cz = c.z;
  F[0] = cx; F[1] = cy; F[2] = cz; F[3] = fx; F[4] = fy; F[5] = fz; F[6] = rx; F[7] = 0; F[8] = rz; F[9] = ux; F[10] = uy; F[11] = uz;
  const sx = 1 / (TANH * W / H), sy = 1 / TANH, m = UB;
  m[0] = rx * sx; m[4] = 0; m[8] = rz * sx; m[12] = -(rx * cx + rz * cz) * sx;
  m[1] = ux * sy; m[5] = uy * sy; m[9] = uz * sy; m[13] = -(ux * cx + uy * cy + uz * cz) * sy;
  m[2] = 0; m[6] = 0; m[10] = 0; m[14] = NEAR;
  m[3] = fx; m[7] = fy; m[11] = fz; m[15] = -(fx * cx + fy * cy + fz * cz);
  m[32] = cx; m[33] = cy; m[34] = cz; m[35] = game.time;
  m[36] = rx; m[37] = 0; m[38] = rz; m[39] = TANH * W / H;
  m[40] = ux; m[41] = uy; m[42] = uz; m[43] = TANH;
  m[44] = fx; m[45] = fy; m[46] = fz; m[47] = NEAR;
  m[52] = EXPO; m[53] = RAYS; m[54] = det; m[55] = c.uw;
  const t = game.time, wa = 0.6 + 0.5 * sin(t * 0.013); // the wind turns slowly and gusts
  m[56] = cos(wa); m[57] = sin(wa); m[58] = 0.45 + 0.3 * sin(t * 0.07) * sin(t * 0.031 + 1); m[59] = c.uwT;
  for (let i = 0; i < 4; i++) m[60 + i] = game.SHK[i];
  m.set(game.SLU, 64); m.set(game.RP, 96);
  m[128] = dark; m[129] = weather * (particlesKind ? 0.25 : 0.72); m[130] = particlesKind ? weather : 0; m[131] = particlesKind;
  R.put(ubo, UB);
  WT[0] = t; R.put(uboW, WT);
  R.put(vbSlime, game.SI); R.put(vbCrit, game.CRI); R.put(vbOrb, game.OI);
  if (game.nPart) R.put(vbPart, game.PI_, 0, 0, game.nPart * 12);
  if (game.nTrail) R.put(vbTrail, game.TRI, 0, 0, game.nTrail * 8);
  pickTiles(); if (nTiles) R.put(vbTiles, TILES, 0, 0, nTiles * 4);
  { let cr = floor((cz - OZ) / CELLW) | 0; cr = cr < 0 ? 0 : cr > CELLS - 1 ? CELLS - 1 : cr; let n = 0; rowOrd[n++] = cr; for (let d = 1; d < CELLS; d++) { if (cr - d >= 0) rowOrd[n++] = cr - d; if (cr + d < CELLS) rowOrd[n++] = cr + d; } }

  R.frame(T_WATER, T_POST);
  // animated water texture + mips, then the slime trail: new stamps, and every 1/6 s a little fade
  fullPass(T_WATER, pWater, gW); waterMips();
  let p;
  fadeT += dt;
  if (game.nTrail || fadeT > 1 / 6) {
    p = R.begin(T_TRAIL);
    if (game.nTrail) { p.pipe(pTrail); p.vb(0, vbTrail); p.draw(4, game.nTrail); }
    if (fadeT > 1 / 6) { FD[0] = 1 - 0.5 ** (fadeT / 25); R.put(uboF, FD); p.pipe(pFade); p.group(gF); p.draw(3); fadeT = 0; }
    p.end();
  }
  // the scene
  p = R.begin(T_SCENE);
  p.group(G0);
  if (!OFF.terrain) { p.pipe(pTerrain); p.vb(0, vbTerr); p.vb(1, vbIdent); p.ib(ibTerr); drawCells(p, T, 1.5, 1, null, 0, 0, 1e4); }
  p.pipe(pSolid); p.vb(0, vbMesh); p.ib(ibMesh);
  for (let i = 0; i < PROPS.length && !OFF.props; i++) {
    const q = PROPS[i], set = Wd.props[q[0]]; if (!set.n) continue;
    p.vb(1, vbProp[q[0]]);
    drawCells(p, set, 3, 2, meshes[q[0]], 0, q[1], q[2]);
    if (q[3]) drawCells(p, set, 3, 2, meshes[q[3]], 0, q[2], q[4]);
  }
  if (!OFF.leaves) {
    p.pipe(pLeaf); p.vb(0, vbLeaf); drawCells(p, Wd.leaves, 6, 0, null, 10, 0, 64);
    p.pipe(pLeafF); p.vb(0, vbLeafF); drawCells(p, Wd.leavesF, 6, 0, null, 6, 64, 430);
  }
  if (nTiles && !OFF.grass) { p.pipe(pGrass); p.vb(0, vbTiles); p.ib(ibGrass); p.drawI(gIdx.length, nTiles, 0, 0); }
  if (nFish) { p.pipe(pFish); p.vb(0, vbMesh); p.vb(1, vbFish); p.ib(ibMesh); p.drawI(FISHM.ib.length, nFish, FISHM.i0, 0); }
  p.pipe(pOrb); p.vb(0, vbMesh); p.vb(1, vbOrb); p.ib(ibMesh); p.drawI(ORBM.ib.length, game.OI.length >> 3, ORBM.i0, 0); // (and the glows)
  // birds, golems and frogs: one draw each, their instances grouped by kind
  p.pipe(pCrit); p.vb(0, vbMesh); p.vb(1, vbCrit); p.ib(ibMesh);
  for (let k = 0; k < 3; k++) if (game.crit[k * 2 + 1]) p.drawI(CRM[k].ib.length, game.crit[k * 2 + 1], CRM[k].i0, game.crit[k * 2]);
  p.pipe(pFar); p.draw(386, 40);
  p.pipe(pSky); p.draw(3);
  if (game.nSl) { p.pipe(pSlime); p.vb(0, vbMesh); p.vb(1, vbSlime); p.ib(ibMesh); p.drawI(SLM.ib.length, game.nSl, SLM.i0, 0); }
  p.pipe(pLake); p.draw(4);
  if (game.nPart) { p.pipe(pPart); p.vb(0, vbPart); p.draw(4, game.nPart); }
  p.pipe(pMote); p.vb(0, vbMote); p.draw(4, NMOTE);
  p.end();
  // sun shafts, bloom, the final image
  if (RAYN && !OFF.rays) { fullPass(T_RAYS, pRays, gRays); fullPass(T_BLUR, pRB, gBlur); } else if (RAYN) R.begin(T_BLUR).end(); // off: no stale shafts
  for (let i = 0; i < bloomT.length && !OFF.bloom; i++) fullPass(bloomT[i], i === 0 ? pDown0 : i < NB ? pDown : pUp, bloomG[i]);
  fullPass(T_POST, pPost, gPost);
  R.submit();
  if (photoPending) {
    photoPending = false;
    canvas.toBlob((blob) => {
      if (!blob) { $('ps').textContent = 'Save failed — retry'; return; }
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = 'openworld-' + MAP_ID + '.png'; link.click();
      $('ps').textContent = 'Save PNG';
      setTimeout(() => URL.revokeObjectURL(url), 1e4);
    }, 'image/png');
  }
  frameN++;
}

// ---------------------------------------------------------------- frame
let hud = false, last = 0, hN = 0, hMax = 0, hT = 0;
const inp = { f: 0, r: 0, run: 0, down: 0, jumpHeld: 0, jump: 0, downP: 0, act: 0, mdx: 0, mdy: 0 };
let kf = 0, kb = 0, kl = 0, kr = 0, ks = 0, kc = 0, kj = 0, tStick = -1, tCam = -1, sx0 = 0, sy0 = 0, sx = 0, sy = 0, cx0 = 0, cy0 = 0, tJ = 0, tC = 0, padB = 0, padM = 0;
const stamEl = $('st'), orbEl = $('n');
function frame(now) {
  requestAnimationFrame(frame);
  const dtr = now - last; last = now;
  const dt = min(dtr / 1000, 0.1);
  // Dynamic resolution for 60 fps: every second (0.4 s behind the menu) scale the load by k
  if (dtr < 1e3 && (dynT += dtr) > 0 && (dynN++, dynT > (menu ? 400 : 1000))) {
    const a = dynT / dynN, g = dynGN ? dynG / dynGN : 0; let k = 1;
    if (g) { if (g > 13.6 || g < 9.8) k = 11.7 / g; } // with GPU timing: keep it between 9.8 and 13.6 ms
    // without: slow for two periods in a row means fewer pixels, and twice as long before trying to go back up
    else if (a > 17.6) { dynOk = 0; if (++dynBad > 1) { k = 15 / a; dynBad = 0; dynWait = min(dynWait * 2, 60); } }
    else { dynBad = 0; if (a < 12.5) k = 15 / a; else if (++dynOk > dynWait) { k = 1.17; dynOk = 0; } }
    k = k < 0.5 ? 0.5 : k > 1.7 ? 1.7 : k;
    const top = min(PIXMAX, DW * DH), mid = max(top / 2, PIXMIN), was = pix + det;
    // too slow: pixels down to `mid` first, then draw distance, then the remaining pixels; faster goes back the same way
    if (k < 1 ? pix > mid || det <= DETMIN : pix < mid || det >= 1) {
      const end = k < 1 ? (det > DETMIN ? mid : PIXMIN) : det < 1 ? mid : top;
      pix *= k; if (k < 1 ? pix < end : pix > end) pix = end;
    } else { det *= sqrt(k); det = det < DETMIN ? DETMIN : det > 1 ? 1 : det; }
    if (was !== pix + det) keep('slimevale', [LV, API, pix < top ? pix | 0 : '', det]);
    dynN = dynT = dynG = dynGN = 0; resize();
  }
  // input: keys, touch stick, gamepad
  let f = kf - kb, r = kr - kl, run = ks, down = kc, jh = kj || tJ;
  if (tStick >= 0) { const R = min(innerWidth, innerHeight) * 0.09; let jx = (sx - sx0) / R, jy = (sy - sy0) / R; const l = hypot(jx, jy); if (l > 1) { jx /= l; jy /= l; } r += jx; f -= jy; run = run || l > 0.95; joy(sx0, sy0, jx * R, jy * R, l > 0.95 ? 2 : 1); }
  run = run || tRun;
  // the first gamepad connected (standard layout): the sticks, and the buttons as bits, held (bm) and pressed since the
  // last frame (pr). Any press or a stick pushed makes it the controls on screen (Auto)
  const gp = [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected);
  if (gp) {
    const dz = (v) => (abs(v) < 0.15 ? 0 : v), ax = gp.axes, mv = abs(ax[0]) + abs(ax[1]) + abs(ax[2] || 0) + abs(ax[3] || 0);
    r += dz(ax[0]); f -= dz(ax[1]); inp.mdx += dz(ax[2] || 0) * dt * 2.6; inp.mdy += dz(ax[3] || 0) * dt * 2;
    let bm = 0; gp.buttons.forEach((x, i) => { if (x.pressed) bm |= 1 << i; });
    const pr = bm & ~padB, p = (i) => pr >> i & 1, b = (i) => bm >> i & 1;
    if (pr || (mv > 0.6 && padM <= 0.6)) used(3);
    padB = bm; padM = mv;
    // A jump, B crouch, X the creature's action, Y or d-pad down the next friend, d-pad up / left / right befriend,
    // spar, dance, LB / RB zoom out / in, RT or the left stick's button run, Start the menu, Back the quick chat in a
    // room (net.pad: it has the buttons while it is open); in the menu A or Start plays, LB / RB step through the tabs
    if (photo) {
      if (p(0)) $('ps').click();
      if (b(4) !== b(5)) game.cam.dist = clamp(game.cam.dist * (1 + (b(4) - b(5)) * dt * 1.2), 2.2, 12);
      if (p(1) || p(9)) ui(true);
    }
    else if (menu) { if (p(0) || p(9)) go(); else if (p(4) || p(5)) tab((tabN + (p(5) ? 1 : tabB.length - 1)) % tabB.length); }
    else if (p(9)) ui(true);
    else if (!photo && !net.pad(pr)) {
      if (p(0)) inp.jump = 1; if (p(1)) inp.downP = 1; if (p(2)) inp.act = 1;
      if (p(8)) solo.ask();
      if (p(12)) game.act(1); if (p(14)) game.act(2); if (p(15)) game.act(3); if (p(3) || p(13)) game.next();
      if (b(4) !== b(5)) game.cam.dist = clamp(game.cam.dist * (1 + (b(4) - b(5)) * dt * 1.2), 2.2, 12);
    }
    run = run || gp.buttons[7]?.value > 0.4 || b(10); down = down || b(1); jh = jh || b(0);
  }
  if (menu) { f = r = 0; run = down = jh = 0; }
  inp.f = f; inp.r = r; inp.run = run ? 1 : 0; inp.down = down ? 1 : 0; inp.jumpHeld = jh ? 1 : 0;
  if (menu) inp.jump = inp.downP = inp.act = 0;
  atmosphere(dt);
  if (photo) {
    game.camera(dt, inp.mdx, inp.mdy);
    inp.mdx = inp.mdy = 0;
  } else {
    solo.tick(dt, menu, dark);
    game.update(dt, inp);
  }
  net.tick();
  render(dt);
  overlay(); if (CTL < 2) labels();
  const P = game.P;
  AMB.lake = clamp((LAKE[2] + 22 - hypot(game.cam.x - LAKE[0], game.cam.z - LAKE[1])) / 22, 0, 1); AMB.wind = UB[58]; AMB.uw = game.cam.uw;
  AMB.roll = P.sp === 2 && P.curl > 0.5 && P.gnd < 0.1 ? min(0.45, hypot(P.vx, P.vz) * 0.035) : 0;
  // HUD: stamina while climbing or flying, frame stats on H
  stamEl.style.opacity = P.climb || P.stam < 0.99 ? 1 : 0; stamEl.firstChild.style.transform = `scaleX(${max(0, P.stam)})`;
  if (hud) {
    hN++; if (dtr > hMax) hMax = dtr; hT += dtr / 1000;
    if (hT > 0.5) { info.textContent = `${(hN / hT).toFixed(0)} fps  ·  worst ${hMax.toFixed(1)} ms  ·  GPU ${R.gpuMs.toFixed(2)} ms  ·  ${W}x${H} (${W * 100 / DW | 0}%)  ·  ${R.kind === 'gpu' ? 'WebGPU' : 'WebGL2'} ${['High', 'Medium', 'Low'][LV]}  ·  ${P.x.toFixed(0)} ${P.y.toFixed(0)} ${P.z.toFixed(0)}`; hT = 0; hN = 0; hMax = 0; }
  }
}

// ---------------------------------------------------------------- input
const key = (e, v) => {
  switch (e.code) {
    case 'KeyW': case 'ArrowUp': kf = v; break; case 'KeyS': case 'ArrowDown': kb = v; break;
    case 'KeyA': case 'ArrowLeft': kl = v; break; case 'KeyD': case 'ArrowRight': kr = v; break;
    case 'ShiftLeft': case 'ShiftRight': ks = v; break;
    case 'KeyC': case 'ControlLeft': case 'ControlRight': if (v && !kc) inp.downP = 1; kc = v; break;
    case 'Space': if (v && !kj) inp.jump = 1; kj = v; e.preventDefault(); break;
    case 'Tab': e.preventDefault(); if (v && !e.repeat) game.next(); break;
    default: if (v && !e.repeat && !net.key(e.code)) { // (in a room T opens the quick chat, then 1 to 8 are its phrases)
      const d = /^(Digit|Numpad)[123]$/.test(e.code) && !e.altKey ? +e.code.slice(-1) : 0;
      if (d) game.act(d);
      else if (e.code === 'KeyF') inp.act = 1;
      else if (e.code === 'KeyE') solo.ask();
      else if (e.code === 'KeyH') { hud = !hud; info.textContent = ''; }
      else if (e.code === 'KeyM') mute();
      else if (e.code === 'Escape') ui(true);
    }
  }
};
// behind the menu only the stats and mute keys work, and none while typing (a name, a room code)
addEventListener('keydown', (e) => {
  if (photo) { if (e.code === 'Escape') ui(true); else if (e.code === 'KeyP') $('ps').click(); return; }
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || (menu && e.code !== 'KeyH' && e.code !== 'KeyM')) return;
  sound(); key(e, 1);
});
addEventListener('keyup', (e) => key(e, 0));
const release = () => { kf = kb = kl = kr = ks = kc = kj = 0; tStick = tCam = tPin = -1; tJ = tC = 0; joyHome(); };
const capture = () => { sound(); const p = canvas.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(() => canvas.requestPointerLock()).catch(() => 0); };
canvas.addEventListener('click', () => { if (!menu && !photo && document.pointerLockElement !== canvas) capture(); });
canvas.addEventListener('mousedown', (e) => { if (!menu && !e.button && document.pointerLockElement === canvas) inp.act = 1; }); // a click: the creature's action
addEventListener('mousemove', (e) => { if (document.pointerLockElement === canvas || (photo && e.buttons === 1 && e.target === canvas)) { const speed = photo ? 0.004 : 0.0024; inp.mdx += e.movementX * speed; inp.mdy += e.movementY * speed; } });
addEventListener('wheel', (e) => { if (!menu) game.cam.dist = clamp(game.cam.dist * (1 + e.deltaY * 0.001), 2.2, 12); }, { passive: true });
addEventListener('blur', release);
// touch: a joystick where the left thumb lands, the right side turns the camera (a second finger pinches to zoom);
// buttons to jump / swim up, crouch / dive and act, and a run (roll) switch
const tp = (t) => (rot.matches ? [t.clientY, innerWidth - t.clientX] : [t.clientX, t.clientY]);
const jsEl = $('js'), jsK = jsEl.firstChild;
const joy = (x, y, kx, ky, st) => { jsEl.style.transform = `translate(${x | 0}px,${y | 0}px)`; jsK.style.transform = `translate(${kx | 0}px,${ky | 0}px)`; jsEl.className = st > 1 ? 'on run' : st ? 'on' : ''; };
const joyHome = () => { const v = min(innerWidth, innerHeight); joy(v * 0.2, (rot.matches ? innerWidth : innerHeight) - v * 0.2, 0, 0, 0); };
joyHome(); addEventListener('resize', joyHome);
let tPin = -1, px1 = 0, py1 = 0, pinD = 0, tRun = 0;
canvas.addEventListener('touchstart', (e) => {
  e.preventDefault(); sound();
  for (const t of e.changedTouches) {
    const [x, y] = tp(t);
    if (!photo && x < (rot.matches ? innerHeight : innerWidth) / 2 && tStick < 0) { tStick = t.identifier; sx0 = sx = x; sy0 = sy = y; }
    else if (tCam < 0) { tCam = t.identifier; cx0 = x; cy0 = y; }
    else if (tPin < 0) { tPin = t.identifier; px1 = x; py1 = y; pinD = hypot(x - cx0, y - cy0); }
  }
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    const [x, y] = tp(t);
    if (t.identifier === tStick) { sx = x; sy = y; }
    else if (t.identifier === tCam) { if (tPin < 0) { inp.mdx += (x - cx0) * 0.006; inp.mdy += (y - cy0) * 0.006; } cx0 = x; cy0 = y; }
    else if (t.identifier === tPin) { px1 = x; py1 = y; }
  }
  if (tPin >= 0) { const d = hypot(px1 - cx0, py1 - cy0); if (pinD > 20 && d > 20) game.cam.dist = clamp(game.cam.dist * pinD / d, 2.2, 12); pinD = d; }
}, { passive: false });
const tend = (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === tStick) { tStick = -1; joyHome(); }
    if (t.identifier === tCam) { tCam = tPin; cx0 = px1; cy0 = py1; tPin = -1; } else if (t.identifier === tPin) tPin = -1; // the pinching finger turns the camera on
  }
};
canvas.addEventListener('touchend', tend); canvas.addEventListener('touchcancel', tend);
const hold = (el, on) => {
  const up = (e) => { e.preventDefault(); el.classList.remove('on'); on(0); };
  el.addEventListener('touchstart', (e) => { e.preventDefault(); sound(); el.classList.add('on'); on(1); }, { passive: false });
  el.addEventListener('touchend', up); el.addEventListener('touchcancel', up);
};
hold($('tj'), (v) => { if (v && !tJ) inp.jump = 1; tJ = v; });
hold($('tc'), (v) => { if (v && !tC) inp.downP = 1; tC = v; kc = v; });
hold($('ta'), (v) => { if (v) inp.act = 1; });
hold($('tn'), (v) => { if (v) game.next(); });
const trEl = $('tr');
trEl.addEventListener('touchstart', (e) => { e.preventDefault(); sound(); tRun ^= 1; trEl.classList.toggle('on', !!tRun); }, { passive: false });
// the touch buttons are named for what they do right now
const lbJ = $('tj').lastChild, lbC = $('tc').lastChild, lbA = $('ta').lastChild, lbR = trEl.lastChild;
let lbWas = '';
function labels() {
  const P = game.P, deep = P.sub > 0.97 && SPEC[P.sp].dive > 0, wet = P.sub > 0.3, air = P.gnd > 0.1 && !P.climb && !wet;
  const j = deep ? 'Up' : P.sp === 1 ? (P.fly ? 'Flap' : 'Fly') : P.sp === 3 ? 'Leap' : 'Jump', c = deep || (wet && P.sp !== 2) ? 'Dive' : air ? (P.sp === 1 ? 'Dive' : 'Pound') : 'Crouch';
  const a = (P.foe ? ['Lunge', 'Peck', 'Throw', 'Tongue'] : ['Wobble', 'Sing', 'Throw', 'Tongue'])[P.sp], rn = P.sp === 2 ? 'Roll' : 'Run', k = j + c + a + rn;
  if (k !== lbWas) { lbWas = k; lbJ.textContent = j; lbC.textContent = c; lbA.textContent = a; lbR.textContent = rn; }
}

// ---------------------------------------------------------------- HUD messages
let toastT = 0;
game.toast = (m) => { const el = $('t'); el.textContent = m; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600); };
game.onOrb = (n, of) => { orbEl.textContent = n + ' / ' + of; };
orbEl.textContent = '0 / ' + game.nOrb;
const net = mkNet(game, () => go()); // playing together: rooms, the others' creatures, quick chat, the games (go: the host plays on after starting one)

// ---------------------------------------------------------------- HUD over the world: the choices for the creature in reach (1 befriend
// or let go, 2 spar, 3 dance; tap them on a touch screen), what the others are up to, the spar score, the friends
const iaEl = $('ia'), iaName = $('ian'), iaB = iaEl.querySelectorAll('button'), emEls = [...$('em').children], hpEl = $('hp'), ptEl = $('pt'), tnEl = $('tn');
const EMO = ['', '#ih', '#is', '#in'];
iaB.forEach((b, i) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); sound(); game.act(i + 1); }));
const head = (s) => s.vcy + (s.sp ? SPEC[s.sp].hd : s.R * s.sq * 0.9) + 0.3;
// moves an element to a point in the world (CSS pixels on the page); false when it is behind the camera or off screen
const place = (el, x, y, z) => {
  const m = UB, w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w < 0.3) return false;
  const sx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w, sy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  if (abs(sx) > 1.05 || abs(sy) > 1.05) return false;
  el.style.transform = `translate(${((sx + 1) * 0.5 * canvas.clientWidth).toFixed(1)}px,${((1 - sy) * 0.5 * canvas.clientHeight).toFixed(1)}px) translate(-50%,-100%)`;
  return true;
};
const pips = (n) => '●'.repeat(max(0, n)) + '○'.repeat(3 - max(0, n));
let focusWas = null, hpWas = '', ptWas = -1;
function overlay() {
  const f = menu ? null : game.focus, P = game.P;
  // another player's creature: their name, a hug instead of befriending, no spar
  if (f && f !== focusWas) { iaName.textContent = f.net ? net.name(f.net) : (f.friend ? 'Your ' : '') + SPEC[f.sp].n; iaB[0].title = f.net ? 'Hug' : f.friend ? 'Let go' : 'Befriend'; iaB[0].className = f.friend ? 'x' : ''; iaB[1].style.display = f.net ? 'none' : ''; }
  focusWas = f;
  iaEl.classList.toggle('on', !!f && place(iaEl, f.vcx, head(f), f.vcz));
  let k = 0;
  for (const s of game.S) {
    if (!s.mark || s === f || k >= emEls.length || (s.x - game.cam.x) ** 2 + (s.z - game.cam.z) ** 2 > 1600) continue;
    const el = emEls[k]; if (!place(el, s.vcx, head(s), s.vcz)) continue;
    if (el.dataset.k != s.mark) { el.dataset.k = s.mark; el.firstElementChild.setAttribute('href', EMO[s.mark]); }
    el.classList.add('on'); k++;
  }
  for (; k < emEls.length; k++) emEls[k].classList.remove('on');
  const hp = P.foe && !game.mode ? 'You ' + pips(P.hp) + '   ' + pips(P.foe.hp) + ' ' + (P.foe.net ? net.name(P.foe.net) : SPEC[P.foe.sp].n) : ''; // (a room's game shows its own)
  if (hp !== hpWas) hpEl.textContent = hpWas = hp;
  let nf = 0; for (const s of game.S) if (s.friend) nf++;
  if (nf !== ptWas) { ptWas = nf; ptEl.textContent = nf ? nf + (nf > 1 ? ' friends' : ' friend') + (CTL < 2 ? '' : ` · ${keyN('Tab')} to play as one`) : ''; tnEl.style.visibility = nf ? '' : 'hidden'; }
  net.tags(f);
}

// ---------------------------------------------------------------- menu
// The scene keeps running (blurred by CSS) behind the menu. Esc, losing the mouse, the corner button or a gamepad's
// Start open it, on its first tab.
let menu = true;
const bPlay = $('d');
const ui = (m) => {
  if (dead) return;
  if (m) photo = false;
  if (m && !menu) tab(0);
  menu = m; body.className = m ? 'm' : document.pointerLockElement ? 'g p' : 'g';
  if (m) { release(); net.chat(0); document.exitPointerLock?.(); setTimeout(() => menu && bPlay.focus(), 100); } else document.activeElement.blur();
};
const go = () => {
  sound(); ui(false); bPlay.textContent = 'Resume';
  if (mob) document.documentElement.requestFullscreen?.()?.then(() => screen.orientation.lock('landscape')).catch(() => 0);
  if (CTL === 2) capture();
  if (!go.once) { go.once = 1; hint(14e3); }
};
bPlay.onclick = go; $('o').onclick = () => ui(true);
$('jtime').onclick = () => { dayClock = dark > .5 ? 45 : 225; };
$('jphoto').onclick = () => {
  if (inRoom()) return;
  release(); inp.mdx = inp.mdy = inp.jump = inp.downP = inp.act = 0;
  menu = false; photo = true; body.className = 'g photo';
  document.activeElement.blur();
};
$('ps').onclick = () => { if (photo) photoPending = true; };
$('px').onclick = () => ui(true);
// what you play: the menu row (and what that creature does), the hint line for its moves (with the keys, or the
// gamepad's buttons), remembered for the next visit
const hintEl = $('hint');
let hintT = 0, hintSp = 0;
const hint = (ms) => { hintEl.classList.remove('off'); clearTimeout(hintT); hintT = setTimeout(() => hintEl.classList.add('off'), ms); };
const hintTxt = () => (hintEl.textContent = HINTS[hintSp].replace(/\b(Space|Shift|C|F|Tab)\b/g, keyN));
game.onChar = (sp) => {
  hintSp = sp; hintTxt(); if (go.once) hint(12e3);
  litSp(sp); keep('slimevaleSp', sp);
};
chB.forEach((b, i) => (b.onclick = () => game.setSpecies(i)));
if (spPick) game.setSpecies(spPick); else game.onChar(0);
// the controls on screen: Auto starts from the device (a touch screen as its main pointer gets the touch buttons) and
// then follows what was used last: a finger, the mouse, a key, a gamepad. Touch, Keyboard or Gamepad keep one
// (localStorage.slimevaleIn = 0 Auto, 1, 2, 3). The class on <html> shows it: ts touch, km keyboard and mouse, gp gamepad
let inLast = CTL, schemed = 0;
const scheme = () => {
  ctB.forEach((b, i) => (b.className = i === ctl ? 'on' : ''));
  const s = ctl || inLast;
  if (s === CTL && schemed) return;
  schemed = 1; CTL = s; document.documentElement.className = ['', 'ts', 'km', 'gp'][s];
  hintTxt(); ptWas = -1; iaB.forEach((b, i) => (b.lastChild.textContent = s > 2 ? '↑←→'[i] : i + 1));
  if (!menu) hint(8e3);
};
const used = (s) => { if (s !== inLast) { inLast = s; scheme(); } };
ctB.forEach((b, i) => (b.onclick = () => { ctl = i; keep('slimevaleIn', i); scheme(); }));
addEventListener('pointerdown', (e) => used(e.pointerType === 'touch' ? 1 : e.pointerType === 'mouse' ? 2 : inLast), true);
addEventListener('keydown', (e) => { if (/^(Key|Digit|Arrow|Space|Shift|Control|Tab|Esc|Enter)/.test(e.code)) used(2); });
addEventListener('gamepaddisconnected', () => used(mob ? 1 : 2));
scheme();
document.addEventListener('pointerlockchange', () => ui(!document.pointerLockElement));

// draw the first frame and wait for the GPU to finish it (pipelines get compiled on first use) before the reveal
await say('Opening its eyes…', 1, 400);
atmosphere(0);
game.update(1 / 60, inp); render(1 / 60); await R.idle();
setTimeout(keep, 15e3, 'slimevaleLoad', ''); // the load counts as survived after 15 s of frames
clearInterval(tipT); if (nr) nr.disabled = false;
ui(true);
if (net.boot()) tab(pages.indexOf($('tg'))); // a link to a room: joining it, on the Room tab
requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
