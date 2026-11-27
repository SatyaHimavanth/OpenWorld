// ============================================================================
// detail level and renderer, chosen before anything is built
// ============================================================================
// LV: 0 High, 1 Medium, 2 Low (Low also loads fast: 1.5 m terrain voxels). API: 'gpu' WebGPU, 'gl' WebGL2.
// Medium and Low keep every 2nd / 4th leaf and pebble, fewer grass blades and less light-shaft detail; Low also drops
// anti-aliasing and the shafts. localStorage.slimevale = "level,api,pixels,detail"; slimevaleLoad is set while the
// world is built: still set on the next visit means that load crashed the tab, so this one runs a level lower, and
// below Low it switches to WebGL2. ?q=0..2, ?gpu and ?gl in the address override the choice (for testing).
const mob = matchMedia('(pointer:coarse)').matches, mem = navigator.deviceMemory;
const keep = (k, v) => { try { localStorage[k] = v; } catch {} };
let SV = [], bad;
try { SV = (localStorage.slimevale || '').split(','); bad = localStorage.slimevaleLoad; } catch {}
let LV = SV[0] ? +SV[0] : mob ? (mem > 7 ? 1 : 2) : mem <= 4 ? 2 : 0;
let API = SV[1] || (navigator.gpu ? 'gpu' : 'gl');
if (bad) { if (LV < 2) LV++; else API = 'gl'; SV = [LV, API]; keep('slimevale', SV); }
const QP = new URLSearchParams(location.search);
if (QP.has('q')) LV = Math.min(2, Math.max(0, QP.get('q') | 0));
if (QP.has('gpu')) API = 'gpu';
if (QP.has('gl')) API = 'gl';
const THIN = 1 << LV, SHADOW = LV ? 2048 : 4096, AA = LV > 1 ? 1 : 4, WATER = LV > 1 ? 256 : 512, RAYN = LV > 1 ? 0 : LV ? 14 : 24;
const GRASS = [1, 1.4, 2][LV]; // grass blade spacing scale
