// ============================================================================
// development tools: only in dev.html (npm run build:dev), never in index.html
// ============================================================================
//   Alt+0-9   jump to the start (0) or to orb 1-9
//   window.SV: hooks for automated checks: SV.tp(x, z), SV.look(yaw, elevation, distance), SV.play(), SV.sp(kind),
//   SV.near(kind) (next to the nearest creature of that kind), SV.frozen = true (the game stops, frames still draw) with
//   SV.step(frames) to move it on by hand
// (window.SV: inside the bundle, SV alone is the saved settings array of quality.js)
const upd = game.update;
game.update = (dt, i) => { if (!window.SV.frozen) upd(dt, i); };
window.SV = {
  game, R, Wd, maps, inp, ui, solo, region: REGION, frozen: false,
  step: (n = 1, dt = 1 / 60) => { for (let k = 0; k < n; k++) upd(dt, inp); },
  get size() { return [W, H, DW, DH, pix, det]; },
  tp: (x, z, y) => { const P = game.P; P.x = x; P.z = z; P.y = y ?? Wd.ground(x, z) + 1; P.vx = P.vy = P.vz = 0; },
  look: (yaw, el, dist) => { game.cam.yaw = yaw; game.cam.el = el; if (dist) game.cam.dist = game.cam.cd = dist; },
  play: () => { sound(); ui(false); },
  sp: (k) => game.setSpecies(k),
  near: (k, d = 2) => {
    const P = game.P; let b = null, bd = 1e9;
    for (const s of game.S) if (s !== P && s.sp === k) { const e = hypot(s.x - P.x, s.z - P.z); if (e < bd) { bd = e; b = s; } }
    if (b) window.SV.tp(b.x + d, b.z, b.y + 0.5);
    return b;
  },
  OFF,
  // hold the resolution and draw distance (no dynamic tuning) at w x h scene pixels
  fix: (w, h, d = 1) => { dynT = -Infinity; pix = w * h; det = d; W = 0; resize(); },
  // average GPU time over n frames
  gpu: async (n = 40) => { let s = 0, k = 0; const f = R.onGpu; R.onGpu = (ms) => { s += ms; k++; }; while (k < n) await new Promise((r) => setTimeout(r, 50)); R.onGpu = f; return +(s / k).toFixed(2); },
  // GPU time with each part of the frame switched off in turn
  profile: async () => {
    const o = { all: await window.SV.gpu() };
    for (const k of ['terrain', 'props', 'leaves', 'grass', 'rays', 'bloom']) { OFF[k] = 1; o['-' + k] = await window.SV.gpu(); OFF[k] = 0; }
    return o;
  },
};
addEventListener('keydown', (e) => {
  if (menu || !e.altKey || !/^Digit\d$/.test(e.code)) return;
  e.preventDefault();
  const i = +e.code[5], o = i ? Wd.orbs[i - 1] : [SPAWN[0], 0, SPAWN[1]];
  if (o) window.SV.tp(o[0], o[2], i ? o[1] + 1.5 : undefined);
});
