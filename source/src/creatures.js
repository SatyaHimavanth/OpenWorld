// ============================================================================
// the creatures: slimes, birds, stone golems and frogs. Movement, bodies, behaviour, meeting each other, the camera,
// orbs and particles
// ============================================================================
// Physics run in fixed 1/120 s steps on a sphere per creature (r). Bodies are drawn bigger and springier: slimes by
// W_SLIME (a jelly bent by squash / lean / wobble springs), the others by W_CRIT (parts: wings, legs, tongue).
//   Slime  crawl, hop (Shift), jump (hold for height), crouch + jump (C, Space), ground pound (C in the air), climb any
//          steep wall (stamina), wall jump, swim, float, dive; leaves a wet trail
//   Bird   hops; Space takes off, flaps (hold to climb, stamina), glides; C dives (let go to swoop up); perches on tree
//          tops; floats like a duck; F sings
//   Golem  slow and heavy; Shift curls up and rolls (gravity speeds it downhill); F throws a stone (low and hard, about
//          8.5 m, where the camera looks); C in the air: a quake on landing; sinks and walks along the lake bed; knocks
//          smaller creatures flying
//   Frog   hops, Space leaps far (charge with C), fast swimmer and diver; F shoots its tongue: it grabs orbs and pokes
// Meeting another creature (within reach) offers 1 befriend (or let go), 2 spar, 3 dance; NPCs meeting each other
// sometimes do the same on their own. Friends follow; Tab switches to the next friend.
const NSL = 8; // creatures that bend plants and cast soft shadows (the nearest to the camera), matches g.sl
const GOO = [0.3, 1.2, 0.18]; // the green that covers the gooey one in Goo Tag
// per species: collision radius, walk / run speed, jump speed, buoyancy (0 sinks), mass, swim / run swim speed,
// up / down speed and the drift up with neither held when fully under the water, drawn centre above the sphere's,
// camera aim height, the push radius for plants, the top of the head above the drawn centre
const SPEC = [
  { n: 'Slime', r: 0.42, walk: 3.6, run: 6.4, jump: 8, buoy: 1.65, mass: 1, swim: 3.4, swimRun: 5, dive: 3, drift: 0.7, oy: 0, cam: 0.65, pr: 0.48, hd: 0.45 },
  { n: 'Bird', r: 0.3, walk: 2.2, run: 3.4, jump: 6.5, buoy: 3, mass: 0.4, swim: 2.2, swimRun: 3, dive: 2.2, drift: 2.4, oy: -0.023, cam: 0.4, pr: 0.22, hd: 0.26 },
  { n: 'Golem', r: 0.55, walk: 2.6, run: 2.6, jump: 5.5, buoy: 0, mass: 6, swim: 0, swimRun: 0, dive: 0, drift: 0, oy: 0.03, cam: 0.9, pr: 0.62, hd: 0.5 },
  { n: 'Frog', r: 0.26, walk: 3.6, run: 5.4, jump: 9.5, buoy: 1.15, mass: 0.8, swim: 5, swimRun: 7, dive: 4, drift: 0.25, oy: -0.07, cam: 0.35, pr: 0.3, hd: 0.13 },
];
const HINTS = ['Move into a cliff to climb it · Space jump, hold for height · C pound · Shift hop · under the water Space swims up, C down',
  'Space take off, tap or hold to flap while you have breath · glide · C dive, let go to swoop · land on tree tops · F sing · C on the water ducks under',
  'Shift roll downhill · F throw a stone · C in the air to quake · bound along the lake bed with Space · bowl others over',
  'Space leap, C to charge · F tongue grabs orbs and pokes · a fast swimmer: under the water Space swims up, C down'];
// the controls on screen (main.js keeps it up to date): 1 touch buttons, 2 keyboard and mouse, 3 gamepad. HINTS and
// the messages name the keys; keyN() turns a key into the gamepad's button for it
let CTL = mob ? 1 : 2;
const PADN = { Space: 'A', C: 'B', Shift: 'RT', F: 'X', Tab: 'Y' };
const keyN = (k) => (CTL > 2 ? PADN[k] : k);
// colours (display values): slimes one, the others back + breast / belly / glow. Birds: robin, sparrow, great tit,
// blackbird, chaffinch; frogs: common, green, brown, olive
const COLS = [
  [[0.28, 0.95, 0.42], [1, 0.42, 0.62], [0.35, 0.65, 1], [1, 0.82, 0.25], [0.72, 0.45, 1], [1, 0.55, 0.22], [0.3, 0.92, 0.88]],
  [[[0.33, 0.28, 0.2], [0.8, 0.38, 0.17]], [[0.44, 0.33, 0.22], [0.62, 0.58, 0.52]], [[0.36, 0.42, 0.28], [0.78, 0.7, 0.28]], [[0.1, 0.095, 0.09], [0.13, 0.12, 0.11]], [[0.42, 0.4, 0.42], [0.68, 0.45, 0.38]]],
  [[[0.42, 0.42, 0.4], [0.2, 0.9, 1]], [[0.55, 0.42, 0.3], [1, 0.6, 0.2]], [[0.22, 0.22, 0.24], [0.45, 1, 0.5]]],
  [[[0.4, 0.36, 0.22], [0.7, 0.64, 0.48]], [[0.28, 0.36, 0.16], [0.74, 0.72, 0.55]], [[0.42, 0.29, 0.18], [0.72, 0.62, 0.48]], [[0.3, 0.32, 0.19], [0.65, 0.6, 0.45]]],
];
function makeGame(Wd, CL, maps, sfx) {
  const { CI, CG, CN, NB } = CL, ground = Wd.ground, COL = Wd.col, NCOL = COL.length / 8;
  // ---------------------------------------------------------------- distance to rock (> 0 inside), metres, +-2 m
  const cv = (x, y, z) => {
    if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NZ) return -127;
    const b = CI[(x >> 2) + CN * ((y >> 2) + NB * (z >> 2))];
    return b > 1 ? CG[b * 64 - 128 + (x & 3) + 4 * (y & 3) + 16 * (z & 3)] : b * 254 - 127;
  };
  const sdf = (px, py, pz) => {
    const x = (px - OX) / VS, y = (py - OY) / VS, z = (pz - OZ) / VS, ix = floor(x), iy = floor(y), iz = floor(z), u = x - ix, v = y - iy, w = z - iz;
    const a = cv(ix, iy, iz), b = cv(ix + 1, iy, iz), c = cv(ix, iy + 1, iz), d = cv(ix + 1, iy + 1, iz);
    const e = cv(ix, iy, iz + 1), f = cv(ix + 1, iy, iz + 1), g = cv(ix, iy + 1, iz + 1), h = cv(ix + 1, iy + 1, iz + 1);
    const p = a + (b - a) * u, q = c + (d - c) * u, r = e + (f - e) * u, s = g + (h - g) * u, m = p + (q - p) * v;
    return (m + (r + (s - r) * v - m) * w) / 63.5;
  };
  const N3 = new Float64Array(3); // the normal from the last sdfN / colTest
  const sdfN = (x, y, z) => {
    const e = 0.3, gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e), l = sqrt(gx * gx + gy * gy + gz * gz);
    if (l < 1e-4) { N3[0] = 0; N3[1] = 1; N3[2] = 0; } else { N3[0] = -gx / l; N3[1] = -gy / l; N3[2] = -gz / l; }
  };
  // ---------------------------------------------------------------- prop colliders (capsules) in an 8 m grid
  // flags: 1 bouncy (mushroom caps), 2 only holds from above (lily pads), 4 only for birds (tree crowns to perch on)
  const GC = 8, GN = 48, cgrid = Array.from({ length: GN * GN }, () => []);
  for (let i = 0; i < NCOL; i++) {
    const o = i * 8, r = COL[o + 6] + 1;
    const x0 = clamp(floor((min(COL[o], COL[o + 3]) - r - OX) / GC), 0, GN - 1), x1 = clamp(floor((max(COL[o], COL[o + 3]) + r - OX) / GC), 0, GN - 1);
    const z0 = clamp(floor((min(COL[o + 2], COL[o + 5]) - r - OZ) / GC), 0, GN - 1), z1 = clamp(floor((max(COL[o + 2], COL[o + 5]) + r - OZ) / GC), 0, GN - 1);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) cgrid[x + z * GN].push(i);
  }
  const colTest = (i, x, y, z, r) => {
    const o = i * 8, ax = COL[o], ay = COL[o + 1], az = COL[o + 2], bx = COL[o + 3] - ax, by = COL[o + 4] - ay, bz = COL[o + 5] - az, bb = bx * bx + by * by + bz * bz;
    let t = bb > 1e-6 ? ((x - ax) * bx + (y - ay) * by + (z - az) * bz) / bb : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - ax - bx * t, dy = y - ay - by * t, dz = z - az - bz * t, d = sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    N3[0] = dx / d; N3[1] = dy / d; N3[2] = dz / d;
    return r + COL[o + 6] - d;
  };

  // ---------------------------------------------------------------- particles: x y z, vx vy vz, life, max life, size, growth, type, r g b a, spin
  // types: 0 dust, 1 water drop, 2 goo / grass bit, 3 sparkle, 4 orb halo, 5 bubble, 6 ripple ring, 7 heart, 8 note, 9 star
  const NP = THIN > 2 ? 900 : 1800, PS = 16, PA = new Float32Array(NP * PS), PI_ = new Float32Array((NP + 200) * 12);
  let pHead = 0, nPart = 0;
  const spawn = (ty, x, y, z, vx, vy, vz, life, size, grow, r, g, b, a) => {
    const o = pHead * PS; pHead = (pHead + 1) % NP;
    PA[o] = x; PA[o + 1] = y; PA[o + 2] = z; PA[o + 3] = vx; PA[o + 4] = vy; PA[o + 5] = vz; PA[o + 6] = life; PA[o + 7] = life;
    PA[o + 8] = size; PA[o + 9] = grow; PA[o + 10] = ty; PA[o + 11] = r; PA[o + 12] = g; PA[o + 13] = b; PA[o + 14] = a; PA[o + 15] = ty > 6 ? rr(-0.6, 0.6) : rr(-3, 3);
  };
  const RP = new Float32Array(32); let rHead = 0; // ripples on the lake: x, z, start time, strength
  const ripple = (x, z, a) => { const o = rHead * 4; rHead = (rHead + 1) % 8; RP[o] = x; RP[o + 1] = z; RP[o + 2] = game.time; RP[o + 3] = a; };
  const SHK = new Float32Array([0, -999, 0, -99]); // the latest ground-pound wave
  const emit = (ty, s, n, sp, up, life, size, r, g, b, a) => { for (let i = 0; i < n; i++) { const t = rnd() * TAU; spawn(ty, s.x + cos(t) * 0.2, s.y + s.r * 0.6, s.z + sin(t) * 0.2, cos(t) * sp * rnd(), up * rr(0.6, 1.2), sin(t) * sp * rnd(), life, size, 0, r, g, b, a); } };
  const burst = (s, kind, v) => { // kind: 0 land, 1 splash, 2 pound / quake, 3 collect
    const x = s.x, z = s.z, y = s.y - s.r * 0.8, c = s.col;
    if (kind === 1) {
      for (let i = 0; i < 10 + v * 3; i++) { const a = rnd() * TAU, sp = rr(0.6, 2.4) * (0.5 + v * 0.12); spawn(1, x + cos(a) * 0.3, WL + 0.05, z + sin(a) * 0.3, cos(a) * sp, rr(2.5, 5.5) * (0.5 + v * 0.1), sin(a) * sp, rr(0.5, 0.9), rr(0.03, 0.06), 0, 0.85, 0.92, 1, 0.8); }
      spawn(6, x, WL + 0.02, z, 0, 0, 0, 1.1, 0.3, 2.4, 0.8, 0.9, 1, 0.5); ripple(x, z, min(1.2, 0.3 + v * 0.12));
      return;
    }
    if (kind === 3) {
      for (let i = 0; i < 34; i++) { const a = rnd() * TAU, e = rr(-0.6, 1), sp = rr(1.5, 4.5); spawn(3, x, s.y, z, cos(a) * sp * cos(e), sin(e) * sp + 1.5, sin(a) * sp * cos(e), rr(0.6, 1.3), rr(0.05, 0.12), -0.04, 1.8, 1.5, 0.6, 0); }
      return;
    }
    const big = kind === 2 ? (s.sp === 2 ? 1.8 : 1) : 0, n = big ? 30 * big | 0 : 5 + min(14, v * 1.6) | 0, gi = clamp(round((x - OX) / VS), 0, NX - 1) + NX * clamp(round((z - OZ) / VS), 0, NZ - 1);
    const sand = maps.gm[gi * 4 + 3] / 255, gr = maps.GR[gi];
    for (let i = 0; i < n; i++) { // dust kicked up in a ring
      const a = i / n * TAU + rnd(), sp = big ? rr(3, 6) * big : rr(0.8, 2) * (0.4 + v * 0.1);
      spawn(0, x + cos(a) * 0.4, y + 0.05, z + sin(a) * 0.4, cos(a) * sp, rr(0.2, 0.9), sin(a) * sp, rr(0.7, 1.4), rr(0.12, 0.25) * (big ? 1.6 : 1), 0.35, mix(0.32, 0.62, sand), mix(0.26, 0.55, sand) + gr * 0.05, mix(0.18, 0.4, sand), 0.45);
    }
    for (let i = gr * (big ? 26 : min(10, v)) | 0; i > 0; i--) { const a = rnd() * TAU, sp = rr(1, 3); spawn(2, x + cos(a) * 0.3, y + 0.1, z + sin(a) * 0.3, cos(a) * sp, rr(1.5, 4), sin(a) * sp, rr(0.6, 1.1), rr(0.025, 0.05), 0, 0.2, 0.42, 0.08, 1); }
    if (s.sp === 0) for (let i = big ? 10 : v > 7 ? 4 : 0; i > 0; i--) { const a = rnd() * TAU, sp = rr(1.5, 3.5); spawn(2, x + cos(a) * 0.3, s.y, z + sin(a) * 0.3, cos(a) * sp, rr(2, 5), sin(a) * sp, rr(2, 4), rr(0.04, 0.08), 0, c[0], c[1], c[2], 0.9); }
    if (big) { SHK[0] = x; SHK[1] = y; SHK[2] = z; SHK[3] = game.time; }
  };
  const hearts = (s) => emit(7, s, 7, 1.2, 2.2, 1.4, 0.16, 1.4, 0.35, 0.55, 0.95);
  const stars = (x, y, z, n) => { for (let i = 0; i < n; i++) { const a = rnd() * TAU; spawn(9, x, y, z, cos(a) * rr(2, 4), rr(1, 3.5), sin(a) * rr(2, 4), rr(0.4, 0.7), rr(0.12, 0.2), 0, 1.6, 1.3, 0.4, 0.95); } };

  // ---------------------------------------------------------------- creatures
  const mk = (sp, x, z, ci, npc, y0) => {
    const y = y0 ?? ground(x, z) + 0.7, s = { x, y, z, vx: 0, vy: 0, vz: 0, sp, npc, idx: ci,
      sq: 1, sqv: 0, lx: 0, lz: 0, lvx: 0, lvz: 0, wob: 0.3, pvx: 0, pvz: 0, fx: 0, fz: -1, gnd: 1, air: 1, nx: 0, ny: 1, nz: 0, cx: x, cy: y, cz: z,
      wall: 0, wnx: 0, wny: 0, wnz: 1, sub: 0, wasSub: 0, climb: 0, stam: 1, charge: 0, pound: 0, jumpT: 1, impact: 0, swimT: 0,
      fly: 0, flapT: 0, dive: 0, roll: 0, curl: 0, q: [0, 0, 0, 1], ph: 0, am: 0, bank: 0, pitch: 0, tongue: -1, tHit: 0,
      kx: 0, ky: 1, kz: 0, vcx: x, vcy: y, vcz: z, blink: 0, blinkT: rr(1, 4), smile: 0.3, glow: 0,
      ix: 0, iz: 0, run: 0, jump: 0, jumpHeld: 0, down: 0, downP: 0, act: 0,
      tx: x, tz: z, ty: -99, tt: rr(0, 3), hx: x, hz: z, actT: 0, scared: 0, friend: 0, foe: null, hp: 3, inv: 0, flash: 0, dizzy: 0, fightT: 0, atk: rr(1, 2),
      dance: 0, partner: null, beat: 0, beatN: 0, cool: rr(5, 15), lead: null, palT: 0, mark: 0, markT: 0, croak: 0, actN: 0, ci: 0, goo: 0,
      net: 0, main: 0, off: 0, nfoe: 0, fall: 0, pfl: 0, ofx: 0, ofz: -1, hid: null }; // net..hid: stand-ins (rooms)
    species(s, sp, ci);
    return s;
  };
  const species = (s, sp, ci) => {
    const Q = SPEC[sp];
    s.sp = sp; s.r = Q.r; s.R = sp ? 1 : 0.52; paint(s, ci); s.fly = s.roll = s.climb = 0; s.curl = 0; s.tongue = -1;
  };
  const paint = (s, ci) => { const cs = COLS[s.sp][ci % COLS[s.sp].length]; s.ci = ci; s.col = s.sp ? cs[0] : cs; s.col2 = s.sp ? cs[1] : cs; };
  // ALL: every creature there can be: you, the NPCs, and 36 stand-ins for the others in a room (9 players, each with
  // up to 3 friends), off until used. S: the ones in the world now (live() after one is switched on or off)
  const ALL = [], S = [], NET = [], P0 = mk(0, SPAWN[0], SPAWN[1], 0, false);
  let P = P0; ALL.push(P);
  Wd.npcs.forEach((n, i) => ALL.push(mk(n[0], n[1], n[2], 1 + i, true, n[3])));
  ALL.at(-1).guide = true;
  for (let i = 0; i < 36; i++) { const s = mk(0, 0, 0, 0, false, 0); s.off = 1; NET.push(s); ALL.push(s); }
  const live = () => { S.length = 0; for (const s of ALL) if (!s.off) S.push(s); };
  live();
  const G = 22, busy = (s) => !!(s.foe || s.nfoe || s.dance > 0 || s.dizzy > 0);
  // each kind's own call: k 1 when startled or hurt. NPCs and the others' creatures are quieter than the one you play
  const qt = (s) => s.npc || s.net > 0;
  const voice = (s, k) => s.sp === 1 ? sfx.tweet(qt(s), k) : s.sp === 2 ? sfx.grunt(qt(s), k) : s.sp === 3 ? croak(s, k) : sfx.chirp(s.idx, k);
  const croak = (s, k) => { sfx.croak(qt(s), k); s.croak = 1; }; // the throat puffs out (SH_CRIT)
  const contact = (s, nx, ny, nz, bounce) => {
    const vn = s.vx * nx + s.vy * ny + s.vz * nz;
    if (bounce && ny > 0.45 && (vn < -1.5 || s.pound)) { // a giant mushroom cap: launched up
      const up = max(15, -vn * 0.95) + (s.pound ? 4 : 0);
      s.vx += nx * (up - vn) * 0.4; s.vy = up; s.vz += nz * (up - vn) * 0.4;
      s.pound = 0; s.jumpT = 0; s.gnd = 1; s.sqv -= 9; s.wob = 1; s.smile = 1; s.impact = 0; sfx.bounce(s.npc);
      return;
    }
    if (vn < 0) {
      if (-vn > s.impact) s.impact = -vn;
      const e = -vn > 7 && !s.pound && s.sp !== 2 ? 0.12 : 0;
      s.vx -= nx * vn * (1 + e); s.vy -= ny * vn * (1 + e); s.vz -= nz * vn * (1 + e);
    }
    if (ny > 0.55) { s.gnd = 0; s.fly = 0; s.nx = nx; s.ny = ny; s.nz = nz; s.cx = s.x - nx * s.r; s.cy = s.y - ny * s.r; s.cz = s.z - nz * s.r; }
    else { s.wall = 0.12; s.wnx = nx; s.wny = ny; s.wnz = nz; if (s.climb) { s.cx = s.x - nx * s.r; s.cy = s.y - ny * s.r; s.cz = s.z - nz * s.r; } }
  };
  const step = (s, dt) => {
    const sp = s.sp, Q = SPEC[sp];
    s.jumpT += dt; s.gnd += dt; s.wall -= dt;
    if (s.dizzy > 0) { s.ix = s.iz = 0; s.jump = s.downP = s.down = s.run = s.jumpHeld = 0; }
    const sub = clamp((WL - (s.y - s.r)) / (2 * s.r), 0, 1), swim = sub > 0.3 && !s.climb && Q.buoy > 0;
    s.sub = sub;
    const im = min(1, hypot(s.ix, s.iz)), onG = s.gnd < 0.08 && !s.climb;
    // ---- climbing (slimes): stick to a steep wall while pushing into it, until stamina runs out
    const into = s.wall > 0 ? (s.ix * -s.wnx + s.iz * -s.wnz) / (hypot(s.wnx, s.wnz) || 1) : 0;
    if (s.climb) { if (s.wall <= 0 || s.stam <= 0 || swim || into < -0.45) s.climb = 0; }
    else if (sp === 0 && s.wall > 0 && into > 0.35 && s.stam > 0.2 && !swim && s.jumpT > 0.25 && !s.pound) { s.climb = 1; s.vy = max(s.vy, -1); }
    if (s.climb) {
      s.stam -= dt / 12 * (s === P && game.perk && MAP_ID === 'vale' ? 0.7 : 1);
      const hl = hypot(s.wnz, s.wnx) || 1, hx = -s.wnz / hl, hz = s.wnx / hl; // along the wall, level
      let ux = -s.wny * s.wnx, uy = 1 - s.wny * s.wny, uz = -s.wny * s.wnz; const ul = hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul; // up the wall
      const side = s.ix * hx + s.iz * hz, upv = into * 2.6, sv = side * 2.1, k = 1 - exp(-dt * 10);
      s.vx += (ux * upv + hx * sv - s.wnx * 0.8 - s.vx) * k; s.vy += (uy * upv - s.wny * 0.8 - s.vy) * k; s.vz += (uz * upv + hz * sv - s.wnz * 0.8 - s.vz) * k;
      if (s.jump) { s.climb = 0; s.vx = s.wnx * 6.5; s.vy = 8; s.vz = s.wnz * 6.5; s.jumpT = 0; s.sqv += 6; s.wob = 0.8; sfx.jump(s.npc, 0.4); }
    } else if (swim) {
      // ---- floating and swimming: slimes float, birds sit high like ducks, frogs swim fast. Fully under the water, Space
      // swims up and C down (Shift faster); with neither, slimes and frogs hover, drifting slowly up, and birds bob back
      // up. A bird holds its breath down there (the stamina bar) and has to come up when it runs out
      const deep = sub > 0.97, held = sp === 1 && deep;
      s.stam = held ? s.stam - dt / 6 : min(1, s.stam + dt * 0.3); s.fly = 0;
      const wy = (s.jumpHeld ? 1 : 0) - (s.down && (!held || s.stam > 0) ? 1 : 0);
      if (deep) s.vy += ((wy ? wy * Q.dive * (s.run ? 1.4 : 1) : Q.drift) - s.vy) * (1 - exp(-dt * (wy ? 3.5 : 1.6)));
      else {
        s.vy += G * (sub * Q.buoy - 1) * dt;
        if (s.down) s.vy -= G * (sp === 1 ? 2.4 : sp === 3 ? 0.9 : 1.15) * dt; // diving in (a bird has to push hard)
        s.vy *= exp(-dt * 2.6 * sub);
      }
      const dr = exp(-dt * (1 + 2.2 * sub)); s.vx *= dr; s.vz *= dr;
      const spd = (s.run ? Q.swimRun : Q.swim) * (s === P && sp === 3 && game.perk && MAP_ID === 'coast' ? 1.25 : 1), k = 1 - exp(-dt * (sp === 3 ? 4 : 2.5));
      s.vx += (s.ix * spd - s.vx) * k; s.vz += (s.iz * spd - s.vz) * k;
      if (s.jump && !deep) { s.vy = sp === 1 ? 6.5 : 8; s.fly = sp === 1 ? 1 : 0; s.jumpT = 0; s.sqv += 5; burst(s, 1, 4); sfx.splash(0.5); if (sp === 1) sfx.flap(); }
      if ((s.swimT += dt * hypot(s.vx, s.vz)) > 0.8 && sub < 0.95) { s.swimT = 0; ripple(s.x, s.z, 0.35); }
    } else if (onG) {
      // ---- on the ground
      s.stam = min(1, s.stam + dt * 0.6);
      const steep = s.ny < 0.72, uw = sub > 0.5 ? 0.55 : 1;
      s.roll = sp === 2 && s.run && !s.down ? 1 : 0;
      if (s.roll) { // a golem curled up: momentum, gravity pulls it downhill, the input only nudges
        s.vx += (s.ix * 6 * uw + s.nx * s.ny * G) * dt; s.vz += (s.iz * 6 * uw + s.nz * s.ny * G) * dt; s.vy -= (1 - s.ny * s.ny) * G * dt;
        const k = exp(-dt * (0.5 + 2 * sub)); s.vx *= k; s.vz *= k;
        const hv = hypot(s.vx, s.vz); if (hv > 17) { s.vx *= 17 / hv; s.vz *= 17 / hv; }
      } else if ((sp === 1 || sp === 3) && !s.down) { // birds and frogs hop from place to place
        if (im > 0.15 && s.jumpT > (sp === 1 ? 0.24 : 0.36)) {
          const hs = (s.run ? Q.run : Q.walk) * min(1, im * 1.4) / im;
          s.vx = s.ix * hs; s.vz = s.iz * hs; s.vy = sp === 1 ? 2.4 : 4.4; s.gnd = 1; s.jumpT = 0; s.am = 1;
        } else { const k = exp(-dt * 14); s.vx *= k; s.vz *= k; }
      } else { // crawl (slimes) or plod (golems)
        const spd = (s.down ? 1.6 : s.run ? Q.run : Q.walk) * uw;
        let dx = s.ix * spd, dy = 0, dz = s.iz * spd; const dn = dx * s.nx + dz * s.nz; dx -= s.nx * dn; dy -= s.ny * dn; dz -= s.nz * dn;
        const vn = s.vx * s.nx + s.vy * s.ny + s.vz * s.nz, k = 1 - exp(-dt * (steep ? 3 : 10));
        s.vx += (dx + s.nx * vn - s.vx) * k; s.vy += (dy + s.ny * vn - s.vy) * k; s.vz += (dz + s.nz * vn - s.vz) * k;
      }
      if (steep && !s.roll) { s.vx += s.nx * s.ny * G * dt * 0.6; s.vz += s.nz * s.ny * G * dt * 0.6; s.vy -= (1 - s.ny * s.ny) * G * dt * 0.6; }
      s.vx -= s.nx * G * dt * 0.3; s.vy -= s.ny * G * dt * 0.3; s.vz -= s.nz * G * dt * 0.3;
      s.charge = s.down && sp !== 1 ? min(1, s.charge + dt * 1.5) : max(0, s.charge - dt * 3);
      const hop = sp === 0 && s.run && im > 0.3 && s.jumpT > 0.3 && !s.down;
      if (s.jump || hop) {
        const ch = s.charge > 0.2 && sp !== 2, vj = (s.jump ? (ch ? mix(Q.jump + 1, Q.jump + 6, s.charge) : Q.jump) : 4.6) * (s === P && sp === 3 && game.perk && MAP_ID === 'marsh' ? 1.15 : 1), f = s.jump ? 1.1 : 1.25;
        s.vx = s.vx * f + s.nx * vj * 0.2; s.vy = max(s.vy, 0) + vj * 0.92 + s.ny * vj * 0.08; s.vz = s.vz * f + s.nz * vj * 0.2;
        if (sp === 3 && s.jump) { const lf = 5.5 + s.charge * 3; s.vx += s.fx * lf; s.vz += s.fz * lf; s.am = 1; }
        if (sp === 1) { s.fly = 1; s.flapT = 0.3; sfx.flap(); }
        s.gnd = 1; s.jumpT = 0; s.sqv += s.jump ? 7 + s.charge * 6 : 3.5; s.wob = max(s.wob, 0.5); s.charge = 0;
        if (sp !== 1) sfx.jump(s.npc, s.jump ? 1 : 0.35);
      }
    } else if (sp === 1 && (s.fly || (s.vy < -2 && s.jumpT > 0.3))) {
      // ---- a bird in the air: flap (each press, or held to climb), glide, dive and swoop out of it
      s.fly = 1;
      const flap = s.jumpHeld && s.stam > 0; // every wing beat needs breath; out of it, a bird can only glide down
      const breath = s === P && game.perk && MAP_ID === 'snow' ? 0.75 : 1;
      if (s.jump && s.stam > 0) { s.vy = max(s.vy, 0) + 2 + 2.5 * min(1, s.stam * 3); s.flapT = 0.25; s.stam -= 0.07 * breath; sfx.flap(); }
      if (flap) { s.vy = min(5.5, s.vy + 34 * dt); s.stam -= dt / 7 * breath; s.flapT = 0.12; }
      s.vy -= G * (s.down ? 1.8 : flap ? 1 : 0.6) * dt;
      if (!s.down && !flap && s.vy < -2.4) s.vy += (-2.4 - s.vy) * min(1, dt * 20); // gliding: the wings hold the sink to ~3 m/s
      if (s.dive && !s.down && s.vy < -6) { const v = -s.vy; s.vy = v * 0.55; s.vx += s.fx * v * 0.45; s.vz += s.fz * v * 0.45; sfx.whoosh(); }
      s.dive = s.down;
      const spd = s.run ? 10 : 7, k = 1 - exp(-dt * (s.down ? 0.4 : 1.8));
      if (im > 0.05) { s.vx += (s.ix * spd - s.vx) * k; s.vz += (s.iz * spd - s.vz) * k; } else if (!s.down) { s.vx *= exp(-dt * 0.6); s.vz *= exp(-dt * 0.6); }
      if (s.vy < -30) s.vy = -30;
    } else {
      // ---- in the air: gravity (lighter while Space is held on the way up), steering, ground pound
      s.stam = min(1, s.stam + dt * 0.1);
      s.vy -= G * (s.jumpHeld && s.vy > 0 && !s.pound ? 0.55 : 1) * (1 - 0.6 * sub) * dt; // the water holds a stone up a little
      if (sub > 0) { const k = exp(-dt * 0.9 * sub); s.vx *= k; s.vy *= k; s.vz *= k; } // a golem bounding along the lake bed in slow motion
      if (s.vy < -32) s.vy = -32;
      const k = 1 - exp(-dt * (s.pound ? 0 : 2.4)), spd = max(s.run ? Q.run : Q.walk + 1, sp === 3 ? hypot(s.vx, s.vz) : 0); // a frog's leap keeps its speed
      if (im > 0.05) { s.vx += (s.ix * spd - s.vx) * k; s.vz += (s.iz * spd - s.vz) * k; }
      if (s.downP && s.jumpT > 0.15 && !s.pound && sub < 0.1 && sp !== 1) { s.pound = 1; s.vy = -26; s.vx *= 0.2; s.vz *= 0.2; s.sqv += 8; sfx.whoosh(); }
    }
    s.jump = 0; s.downP = 0;
    // ---- move, then push out of the rock, props and other creatures
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    const rd = hypot(s.x, s.z); if (rd > PLAY) { s.x *= PLAY / rd; s.z *= PLAY / rd; const vo = (s.vx * s.x + s.vz * s.z) / PLAY; if (vo > 0) { s.vx -= vo * s.x / PLAY; s.vz -= vo * s.z / PLAY; } }
    if (s === P) { // a game's limits for the one you play: its field (x, z, radius; k 1 stay in, -1 stay out), how high a bird may fly
      const Z = game.zone;
      if (Z) {
        const dx = s.x - Z[0], dz = s.z - Z[1], d = hypot(dx, dz) || 1e-3, k = Z[3], vo = (s.vx * dx + s.vz * dz) / d * k;
        if ((d - Z[2]) * k > 0) { s.x = Z[0] + dx / d * Z[2]; s.z = Z[1] + dz / d * Z[2]; if (vo > 0) { s.vx -= vo * k * dx / d; s.vz -= vo * k * dz / d; } }
      }
      const c = sp === 1 && game.cap ? max(ground(s.x, s.z), WL) + game.cap : 1e9;
      if (s.y > c) { s.y = c; if (s.vy > 0) s.vy = 0; }
    }
    for (let it = 0; it < 2; it++) {
      const d = sdf(s.x, s.y, s.z) + s.r;
      if (d <= 0) break;
      sdfN(s.x, s.y, s.z); s.x += N3[0] * d; s.y += N3[1] * d; s.z += N3[2] * d;
      contact(s, N3[0], N3[1], N3[2], 0);
    }
    const cell = cgrid[clamp(floor((s.x - OX) / GC), 0, GN - 1) + GN * clamp(floor((s.z - OZ) / GC), 0, GN - 1)];
    for (let j = 0; j < cell.length; j++) {
      const i = cell[j], f = COL[i * 8 + 7];
      if (f & 4 && sp !== 1) continue; // tree crowns are only for birds to land on
      if (f & 6 && (s.y < COL[i * 8 + 1] + COL[i * 8 + 6] - 0.1 || s.vy > 1 || s.down)) continue; // lily pads and crowns only hold from above
      const d = colTest(i, s.x, s.y, s.z, s.r);
      if (d <= 0) continue;
      s.x += N3[0] * d; s.y += N3[1] * d; s.z += N3[2] * d;
      contact(s, N3[0], N3[1], N3[2], f & 1);
      if (f & 2 && s.impact > 1.5) ripple(s.x, s.z, 0.4);
    }
    if (s.y < OY + 3) { s.x = SPAWN[0]; s.z = SPAWN[1]; s.y = ground(s.x, s.z) + 1; s.vx = s.vy = s.vz = 0; }
  };

  // ---------------------------------------------------------------- meeting: bumps, sparring hits, friends, dances
  // a hits v. Between players the room decides: your blows go to it (game.onHit), theirs come back from it (knock)
  const hit = (a, v, nx, nz, k) => {
    if (a.net || v.net) { if (a === P && v.inv <= 0) { v.inv = 0.6; game.onHit(v, nx, nz); } return; }
    if (v.inv > 0) return;
    v.inv = 0.8; v.hp--; blow(a, v, nx, nz, k);
    if (v.hp <= 0) endSpar(a, v);
  };
  // the blow itself: v flies (heavier hitters send you further; a stand-in only moves with its updates), flashes, cries out
  const blow = (a, v, nx, nz, k) => {
    v.flash = 1; v.sqv -= 6; v.wob = 1;
    if (!v.net) { const f = (k || 1) * (2 + 3 * min(3, SPEC[a.sp].mass / SPEC[v.sp].mass)); v.vx += nx * f; v.vz += nz * f; v.vy = max(v.vy, 3.5); v.gnd = 1; v.climb = 0; }
    stars((a.x + v.x) / 2, (a.y + v.y) / 2 + 0.3, (a.z + v.z) / 2, 9); sfx.pow(); voice(v, 1);
    if (a === P || v === P) cam.shake = 0.6;
  };
  const endSpar = (w, l) => {
    l.dizzy = 3.5; w.foe = l.foe = null; w.smile = 1; w.jump = 1; w.glow = 0.6; emit(3, w, 12, 2, 3, 0.9, 0.08, 1.8, 1.5, 0.6, 0);
    if (w === P) game.toast('You won the spar!'); else if (l === P) game.toast('You lost the spar. Dizzy!');
    l.cool = w.cool = rr(20, 40);
  };
  const startSpar = (a, b) => {
    a.foe = b; b.foe = a; a.hp = b.hp = 3; a.fightT = b.fightT = 30; a.atk = rr(0.8, 1.6); b.atk = rr(1.2, 2.2); a.dance = b.dance = 0; a.mark = b.mark = 2;
    const F = CTL < 2 ? '' : ` (${keyN('F')})`, Sh = CTL < 2 ? '' : ` (${keyN('Shift')})`; // touch buttons are named for what they do
    if (a === P || b === P) game.toast('Spar! ' + ['Lunge' + F + ' or pound them.', 'Peck' + F + ' or dive onto them.', 'Roll into them' + Sh + ', throw stones' + F + ' or pound.', 'Tongue them' + F + ' or leap into them.'][P.sp] + ' Three hits wins.');
  };
  const startDance = (a, b) => { a.dance = b.dance = 6; a.partner = b; b.partner = a; a.beat = b.beat = 0; a.beatN = b.beatN = 0; a.mark = b.mark = 3; a.foe = b.foe = null; if (a === P || b === P) game.toast('Dance! Walk away to stop.'); };
  const befriend = (n) => {
    if (n.scared > 0) { game.toast('It is too frightened right now.'); return; }
    if (game.room && S.filter((s) => s.friend).length > 2) { game.toast('In a room you can have 3 friends at most.'); return; } // all of them travel in your updates
    n.friend = S.filter((s) => s.friend).length + 1; n.lead = null; n.smile = 1; n.mark = 1; n.markT = 2.5; hearts(n); sfx.friend();
    game.toast(SPEC[n.sp].n + ' friend joined you! ' + (CTL < 2 ? 'The ⇄ button switches to it.' : `(${keyN('Tab')} switches to it)`));
  };
  const letGo = (n) => { n.friend = 0; n.hx = n.x; n.hz = n.z; n.tt = 0; n.cool = 15; game.toast('Your ' + SPEC[n.sp].n.toLowerCase() + ' friend wanders off.'); renumber(); };
  const renumber = () => { let k = 1; for (const s of S) if (s.friend) s.friend = k++; };
  // the others' creatures (stand-ins) only move with their updates: bumping into one pushes just the other creature
  const collidePairs = () => {
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
      const a = S[i], b = S[j]; if (a.guide || b.guide || (a.net && b.net)) continue;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = sqrt(dx * dx + dy * dy + dz * dz), o = a.r + b.r - d;
      if (o <= 0 || d < 1e-4) continue;
      const nx = dx / d, ny = dy / d, nz = dz / d, ma = SPEC[a.sp].mass, mb = SPEC[b.sp].mass, wa = a.net ? 0 : b.net ? 1 : mb / (ma + mb), wb = 1 - wa;
      a.x -= nx * o * wa; a.y -= ny * o * wa; a.z -= nz * o * wa; b.x += nx * o * wb; b.y += ny * o * wb; b.z += nz * o * wb;
      const va = a.vx * nx + a.vy * ny + a.vz * nz, vb = -(b.vx * nx + b.vy * ny + b.vz * nz), rv = -(va + vb);
      if (rv < 0) { const k = -rv * 1.75; a.vx -= nx * k * wa; a.vy -= ny * k * wa; a.vz -= nz * k * wa; b.vx += nx * k * wb; b.vy += ny * k * wb; b.vz += nz * k * wb; a.wob = max(a.wob, min(1, -rv * 0.15)); b.wob = max(b.wob, min(1, -rv * 0.15)); }
      if (ny > 0.6) { if (!b.net) { b.gnd = 0; b.nx = nx; b.ny = ny; b.nz = nz; b.cx = b.x - nx * b.r; b.cy = b.y - ny * b.r; b.cz = b.z - nz * b.r; } } // standing on another creature
      else if (ny < -0.6) { if (!a.net) { a.gnd = 0; a.nx = -nx; a.ny = -ny; a.nz = -nz; a.cx = a.x + nx * a.r; a.cy = a.y + ny * a.r; a.cz = a.z + nz * a.r; } }
      const hl = hypot(nx, nz) || 1;
      if (a.foe === b && max(va, vb) > 3.2) { if (va > vb) hit(a, b, nx / hl, nz / hl); else hit(b, a, -nx / hl, -nz / hl); }
      else if (rv < -1.5) { const n = a === P ? b : b === P ? a : null; if (n && !n.net && n.gnd < 0.05 && !busy(n)) { n.jump = 1; voice(n, 1); } } // a startled hop
      if (a.sp === 2 && a.roll && va > 5 && !a.foe) b.vy = max(b.vy, 5); // bowled over
      if (b.sp === 2 && b.roll && vb > 5 && !b.foe) a.vy = max(a.vy, 5);
    }
  };
  // NPCs meeting each other now and then dance, spar or become pals for a while
  const encounters = () => {
    for (let i = 0; i < S.length; i++) {
      const a = S[i];       if (!a.npc || a.guide || a.friend || busy(a) || a.cool > 0) continue;
      for (let j = i + 1; j < S.length; j++) {
        const b = S[j];         if (!b.npc || b.guide || b.friend || busy(b) || b.cool > 0 || hypot(a.x - b.x, a.z - b.z) > 3) continue;
        const r = rnd(); a.cool = b.cool = rr(25, 45);
        if (r < 0.3) startDance(a, b); else if (r < 0.55) startSpar(a, b);
        else if (r < 0.8) { b.lead = a; b.palT = 40; a.mark = b.mark = 1; a.markT = b.markT = 2.5; hearts(a); hearts(b); }
        break;
      }
    }
  };

  // ---------------------------------------------------------------- behaviour of everyone but the player
  const think = (s, dt) => {
    const dx = P.x - s.x, dz = P.z - s.z, dP = hypot(dx, dz);
    if (!s.fly) s.tt -= dt; // a bird on its way does not change its mind
    s.ix = s.iz = 0; s.run = 0; s.down = 0; s.jumpHeld = 0;
    const go = (tx, tz, fast) => { const ex = tx - s.x, ez = tz - s.z, l = hypot(ex, ez); if (l > 0.4) { s.ix = ex / l * min(1, l / 2); s.iz = ez / l * min(1, l / 2); s.run = fast; } return l; };
    const face = (o, k) => { const ex = o.x - s.x, ez = o.z - s.z, l = hypot(ex, ez) || 1; s.fx += (ex / l - s.fx) * min(1, dt * k); s.fz += (ez / l - s.fz) * min(1, dt * k); };
    if (s.dizzy > 0) return;
    if (s.scared > 0) { s.scared -= dt; go(s.x - dx * 3, s.z - dz * 3, 1); s.smile = 0; return; }
    if (s.foe) { // spar: circle a little, then charge in with this species' move
      const f = s.foe, ex = f.x - s.x, ez = f.z - s.z, d = hypot(ex, ez) || 1;
      s.atk -= dt; face(f, 6);
      if (s.atk > 0.5) { const sd = s.idx & 1 ? 1 : -1; go(f.x - ex / d * 3 - ez / d * sd * 1.5, f.z - ez / d * 3 + ex / d * sd * 1.5, 0); }
      else {
        go(f.x, f.z, 1);
        if (s.sp === 2) s.run = d < 3.5 ? 1 : 0; // a golem rolls in from close by, and throws stones from further
        if (s.atk < 0.25 && s.gnd < 0.05) {
          if (s.sp === 3 && d > 1.8 && d < 4.5) s.act = 1; else if (s.sp === 2) { if (d > 3 && d < 8) s.act = 1; } else if (s.sp < 2 && d < 3.4 && rnd() < 0.6) s.act = 1; else if (d < (s.sp === 3 ? 5 : 2.8)) s.jump = 1;
          s.atk = rr(1.3, 2.4);
        }
        if (s.sp === 1 && s.fly && d < 2) s.down = 1;
        if (s.sp === 0 && s.gnd > 0.2 && d < 1.2 && s.y > f.y + 0.5) s.downP = 1;
      }
      return;
    }
    if (s.dance > 0) { face(s.partner, 4); return; }
    if (s.friend && game.mode) { s.smile += (1 - s.smile) * dt; return; } // during a room's game, friends wait where they are
    if (s.friend) { // follow the one you play in a loose line, copy its jumps, catch up when left behind
      const k = s.friend, bx = P.x - P.fx * (1.4 + k * 1.3), bz = P.z - P.fz * (1.4 + k * 1.3);
      const l = go(bx, bz, dP > 7);
      if (l < 1.1) { s.ix *= 0.2; s.iz *= 0.2; }
      if (P.jumpT < 0.05 && dP < 10 && s.gnd < 0.05) s.jump = 1;
      if (s.sp === 1) { if ((P.y - s.y > 2 || l > 9) && s.gnd < 0.05) s.jump = 1; if (s.fly) s.jumpHeld = P.y + 1.2 > s.y ? 1 : 0; }
      if (P.sub > 0.97 && s.sub > 0.3) { s.down = s.y > P.y + 0.6 ? 1 : 0; s.jumpHeld = s.y < P.y - 0.6 ? 1 : 0; } // down after you, and back up
      if (s.sp === 2 && l > 6) s.run = 1;
      if (s.wall > 0 && s.gnd < 0.05 && l > 2 && rnd() < dt * 3) s.jump = 1;
      if (dP > 45) { s.x = P.x - P.fx * 3; s.z = P.z - P.fz * 3; s.y = P.y + 1; s.vx = s.vy = s.vz = 0; }
      s.smile += (1 - s.smile) * dt;
      return;
    }
    if (s.lead) { // a pal from an encounter tags along for a while
      const L = s.lead; if ((s.palT -= dt) < 0 || busy(L)) { s.lead = null; s.hx = s.x; s.hz = s.z; return; }
      const l = go(L.x - L.fx * 1.6, L.z - L.fz * 1.6, hypot(L.x - s.x, L.z - s.z) > 6); if (l < 1) { s.ix *= 0.2; s.iz *= 0.2; }
      if (s.sp === 1 && L.y - s.y > 2 && s.gnd < 0.05) s.jump = 1;
      return;
    }
    if (dP < 7) { // the player is close: stop and watch
      face(P, 3); s.smile += (0.6 - s.smile) * dt;
      if (P.jumpT < 0.05 && rnd() < 0.5 && s.gnd < 0.05) s.jump = 1;
      return;
    }
    if (s.tt < 0) { // somewhere new to go near home: birds also fly between the tree tops, frogs like the water
      s.tt = rr(3, 8); s.ty = -99;
      const c = s.sp === 1 && rnd() < 0.45 ? perchNear(s.hx, s.hz) : null;
      if (c) { s.tx = c[0]; s.tz = c[2]; s.ty = c[1]; s.tt = rr(12, 26); }
      else if (rnd() < 0.35) { s.tx = s.x; s.tz = s.z; }
      else for (let i = 0; i < 8; i++) { const a = rnd() * TAU, r = rr(3, s.sp === 1 ? 18 : 12), x = s.hx + cos(a) * r, z = s.hz + sin(a) * r; if (ground(x, z) > WL + 0.4 || s.sp === 3) { s.tx = x; s.tz = z; break; } }
      if (s.sp === 1 && s.gnd < 0.05 && (c || hypot(s.tx - s.x, s.tz - s.z) > 6)) s.jump = 1; // birds fly to far spots
    }
    const l = go(s.tx, s.tz, 0);
    // a bird flaps until it is well above where it is going, then glides down onto it (close by, only if below it),
    // dropping faster when it is high over it (slow enough not to swoop back up)
    if (s.sp === 1 && s.fly) {
      const ty = max(s.ty, ground(s.tx, s.tz));
      s.jumpHeld = s.stam > 0.05 && (s.y < ty + 0.6 || (l > 1.5 && s.y < ty + 1.5 + min(l, 8) * 0.3)) ? 1 : 0;
      if (l < 4 && s.y > ty + 2 && s.vy > -5) s.down = 1;
    }
    else { s.ix *= 0.6; s.iz *= 0.6; if (s.sp === 1 && l > 8 && s.gnd < 0.05 && rnd() < dt * 2) s.jump = 1; } // too far to hop: fly
    if (s.wall > 0 && s.gnd < 0.05 && rnd() < dt * 2) s.jump = 1;
    if (rnd() < dt * 0.15 && s.gnd < 0.05 && (s.sp === 0 || s.sp === 3)) s.jump = 1;
    s.smile *= exp(-dt * 0.5);
  };
  const CR = Wd.crowns, perchNear = (x, z) => { let c = null, n = 0; for (const k of CR) if (hypot(k[0] - x, k[2] - z) < 25 && rnd() * ++n < 1) c = k; return c; };

  // ---------------------------------------------------------------- actions (F): tongue, song, a golem's stone, a happy wobble
  const action = (s) => {
    if (s.actT > 0) return;
    s.actN++; // counted in its updates, so the others see the same action (pose)
    if (s.foe && s.sp < 2) { // sparring slimes lunge and birds peck: a dash at the other, fast enough to count as a hit
      const f = s.foe, ex = f.x - s.x, ez = f.z - s.z, d = hypot(ex, ez) || 1, v = s.sp ? 6.5 : 7.5;
      s.vx = ex / d * v; s.vz = ez / d * v; s.vy = max(s.vy, s.sp ? 2.2 : 3); s.gnd = 1; s.jumpT = 0; s.fx = ex / d; s.fz = ez / d;
      s.sqv += 6; s.wob = 1; s.actT = 0.7; if (s.sp) s.flapT = 0.3; sfx.whoosh();
      return;
    }
    if (s.nfoe && s.sp < 2) { s.sqv += 6; s.wob = 1; sfx.whoosh(); return; } // another player's lunge: the dash itself comes in its updates
    s.actT = [0.5, 1.6, 0.9, 0.45][s.sp];
    if (s.sp === 3) { s.tongue = 0; s.tHit = 0; sfx.tongue(); return; }
    if (s.sp === 1) { // a song: everyone near stops to listen, other birds answer
      sfx.sing(qt(s)); emit(8, s, 4, 0.5, 1.5, 1.3, 0.14, 0.6 + rnd() * 0.6, 0.9, 1.4, 0.9);
      for (const o of S) if (o !== s && o.npc && !busy(o) && hypot(o.x - s.x, o.z - s.z) < 12) { o.tt = 3; o.tx = o.x; o.tz = o.z; o.smile = 1; if (o.sp === 1) { const p = o; setTimeout(() => { sfx.sing(1); emit(8, p, 2, 0.5, 1.5, 1.2, 0.12, 1.2, 0.8, 1.4, 0.9); }, 500 + rnd() * 900); } }
      return;
    }
    if (s.sp === 2) { if (s.curl < 0.5) throwStone(s); return; } // (curled up into a boulder, it can't)
    s.glow = 0.8; s.wob = 1; s.sqv += 5; s.smile = 1; emit(3, s, 10, 1.5, 2.5, 0.8, 0.07, s.col[0] * 1.5, s.col[1] * 1.5, s.col[2] * 1.5, 0); sfx.jump(qt(s), 0.2);
  };
  const quake = (s) => {
    burst(s, 2, 10); sfx.pound(); if (s === P) cam.shake = 1.2;
    for (const o of S) {
      const ex = o.x - s.x, ez = o.z - s.z, d = hypot(ex, ez) || 1;
      if (o === s || o.net || d > 9 || o.gnd > 0.1) continue;
      o.vy = max(o.vy, 5); o.gnd = 1;
      if (o.npc && !o.friend && !o.foe) { o.scared = 2; voice(o, 1); }
      if (o.foe === s && d < 5) hit(s, o, ex / d, ez / d, 0.6);
    }
  };
  const tongueStep = (s, dt) => { // out to 4.5 m and back in 0.35 s; at full length it grabs an orb or pokes a creature
    if (s.tongue < 0) return;
    s.tongue += dt;
    if (!s.tHit && s.tongue > 0.15) {
      s.tHit = 1;
      const hx = s.x + s.fx * 0.4, hy = s.y, hz = s.z + s.fz * 0.4;
      const along = (x, y, z) => { const t = clamp((x - hx) * s.fx + (z - hz) * s.fz, 0, 4.5); return [t, hypot(x - hx - s.fx * t, y - hy, z - hz - s.fz * t)]; };
      for (let i = 0; i < NO; i++) if (alive[i]) { const [t, d] = along(OI[i * 8], OI[i * 8 + 1], OI[i * 8 + 2]); if (d < 0.8 && t > 0.2 && s === P) take(i); }
      for (const o of S) if (o !== s) { const [t, d] = along(o.x, o.y, o.z); if (d < o.r + 0.25 && t > 0.2) { if (s.foe === o) hit(s, o, s.fx, s.fz, 0.7); else { o.flash = 0.6; if (o.gnd < 0.05) o.jump = 1; voice(o, 1); if (o.friend) hearts(o); } break; } }
    }
    if (s.tongue > 0.35) s.tongue = -1;
  };
  // ---------------------------------------------------------------- a golem's stones: thrown low and hard where it faces, they fly about
  // 8.5 m at the height of a creature's body. A stone that hits a creature bonks it (it jumps and cries out); in a spar
  // it's a hit, and in a room's game it may pass the goo on or knock a glow loose (game.onStone)
  const STN = Array.from({ length: 12 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, by: null, t: 0 }));
  const throwStone = (s) => {
    const t = STN.find((o) => o.t <= 0);
    if (!t) return;
    const speed = s === P && game.perk && MAP_ID === 'canyon' ? 15 : 12;
    Object.assign(t, { x: s.x + s.fx * 0.7, y: s.y + 0.1, z: s.z + s.fz * 0.7, vx: s.fx * speed + s.vx * 0.3, vy: 1.5, vz: s.fz * speed + s.vz * 0.3, by: s, t: 2.5 });
    s.sqv -= 6; s.wob = 0.8; sfx.whoosh();
  };
  const stones = (dt) => {
    for (const t of STN) {
      if (t.t <= 0 || (t.t -= dt) <= 0) continue;
      const dry = t.y >= WL;
      t.vy -= G * 0.35 * dt; t.x += t.vx * dt; t.y += t.vy * dt; t.z += t.vz * dt;
      if (game.trialStone(t)) { t.t = 0; continue; }
      if (dry && t.y < WL && ground(t.x, t.z) < WL) { // into the lake: a splash, and down it goes
        t.t = 0; ripple(t.x, t.z, 0.4); sfx.splash(0.2);
        for (let i = 0; i < 6; i++) spawn(1, t.x, WL + 0.05, t.z, rr(-1, 1), rr(2, 3.5), rr(-1, 1), rr(0.4, 0.7), rr(0.03, 0.05), 0, 0.85, 0.92, 1, 0.8);
        continue;
      }
      let stop = sdf(t.x, t.y, t.z) > -0.12;
      const cell = cgrid[clamp(floor((t.x - OX) / GC), 0, GN - 1) + GN * clamp(floor((t.z - OZ) / GC), 0, GN - 1)];
      for (let j = 0; j < cell.length && !stop; j++) stop = !(COL[cell[j] * 8 + 7] & 6) && colTest(cell[j], t.x, t.y, t.z, 0.12) > 0;
      if (stop) { // it lands: a puff of dust
        t.t = 0; sfx.thud(qt(t.by), 4);
        for (let i = 0; i < 6; i++) { const a = rnd() * TAU; spawn(0, t.x, t.y, t.z, cos(a) * rr(0.5, 1.5), rr(0.2, 0.8), sin(a) * rr(0.5, 1.5), rr(0.5, 0.9), rr(0.08, 0.15), 0.3, 0.5, 0.46, 0.4, 0.4); }
        continue;
      }
      for (const o of S) if (o !== t.by && hypot(o.x - t.x, o.y - t.y, o.z - t.z) < o.r + 0.35) { t.t = 0; bonk(t, o); break; }
      if (t.t > 0 && rnd() < 0.5) spawn(0, t.x, t.y, t.z, 0, 0, 0, 0.35, 0.06, 0.2, 0.5, 0.48, 0.42, 0.25); // a little trail of dust
    }
  };
  const bonk = (t, o) => {
    const a = t.by, l = hypot(t.vx, t.vz) || 1, nx = t.vx / l, nz = t.vz / l;
    stars(t.x, t.y, t.z, 5); sfx.thud(qt(a), 3);
    if (a.foe === o) { hit(a, o, nx, nz, 0.8); return; }
    if (a === P && o.net) game.onStone(o);
    o.flash = max(o.flash, 0.6); voice(o, 1);
    if (o.net) return; // (their own game moves them)
    o.vx += nx * 2.5; o.vz += nz * 2.5; o.vy = max(o.vy, 2.5); o.gnd = 1; o.climb = 0;
    if (a === P && o.npc && !o.friend) o.scared = 1.5;
  };

  // ---------------------------------------------------------------- bodies: springs, poses, and the instance data for the shaders
  const NCR = ALL.length, SI = new Float32Array(NCR * 24), CRI = new Float32Array(NCR * 24), SLU = new Float32Array(NSL * 4), TRI = new Float32Array(NCR * 8);
  const crit = [0, 0, 0, 0, 0, 0]; // first instance and count for birds, golems, frogs
  let nTrail = 0, nSl = 0;
  const TQ = new Float64Array(4);
  const quatYPR = (o, k, yaw, pit, rol) => { // yaw about y, then pitch about x, then roll about z
    const cy = cos(yaw / 2), sy = sin(yaw / 2), cp = cos(pit / 2), sp = sin(pit / 2), cr = cos(rol / 2), sr = sin(rol / 2);
    o[k] = cy * sp * cr + sy * cp * sr; o[k + 1] = sy * cp * cr - cy * sp * sr; o[k + 2] = cy * cp * sr - sy * sp * cr; o[k + 3] = cy * cp * cr + sy * sp * sr;
  };
  const anim = (s, dt) => {
    const sp = s.sp, airb = s.gnd > 0.1 && !s.climb && s.sub < 0.3;
    let tgt = 1;
    if (s.down && s.gnd < 0.1 && !s.climb && !s.roll) tgt = 0.68 - 0.14 * s.charge;
    else if (airb && sp === 0) tgt = 1 + min(0.28, abs(s.vy) * 0.013);
    else if (s.climb) tgt = 0.82;
    else if (sp === 0 && s.sub > 0.97) tgt = 1 + min(0.2, hypot(s.vx, s.vy, s.vz) * 0.035); // swimming: drawn out along the way it goes
    // springs stepped at 120 Hz (stable at any frame rate): squash, and the top lagging behind / swinging past
    const ax = (s.vx - s.pvx) / dt, az = (s.vz - s.pvz) / dt; s.pvx = s.vx; s.pvz = s.vz;
    const tx = clamp(-ax * 0.018, -0.35, 0.35), tz = clamp(-az * 0.018, -0.35, 0.35);
    for (let n = Math.ceil(dt * 120), h = dt / n; n > 0; n--) {
      s.sqv += (-(s.sq - tgt) * 240 - s.sqv * (sp ? 16 : 10)) * h; s.sq += s.sqv * h;
      if (s.sq < 0.45 || s.sq > 1.7) { s.sq = clamp(s.sq, 0.45, 1.7); s.sqv = 0; }
      s.lvx += (-(s.lx - tx) * 120 - s.lvx * 9) * h; s.lvz += (-(s.lz - tz) * 120 - s.lvz * 9) * h; s.lx += s.lvx * h; s.lz += s.lvz * h;
    }
    s.wob = max(0.1 + 0.25 * min(1, hypot(s.vx, s.vz) / 6), s.wob * exp(-dt * 2.2));
    // facing: the way it moves (a stand-in's comes in its updates; ofx / ofz is the last frame's, for a bird's bank).
    // A golem keeps facing where it threw for a moment, so its updates show the others the same throw
    const hv = hypot(s.vx, s.vz), ofx = s.net ? s.ofx : s.fx, ofz = s.net ? s.ofz : s.fz;
    if (hv > 0.4 && !s.climb && !s.foe && !(s.dance > 0) && !s.net && !(sp === 2 && s.actT > 0.6)) { const k = 1 - exp(-dt * 8); s.fx += (s.vx / hv - s.fx) * k; s.fz += (s.vz / hv - s.fz) * k; }
    if (s.climb && !s.net) { s.fx += (-s.wnx - s.fx) * dt * 6; s.fz += (-s.wnz - s.fz) * dt * 6; }
    const fl = hypot(s.fx, s.fz) || 1; s.fx /= fl; s.fz /= fl;
    if ((s.blinkT -= dt) < 0) { s.blink = 1; s.blinkT = rr(1.5, 5); } s.blink = max(0, s.blink - dt * 7);
    s.glow *= exp(-dt * 1.5); s.flash = max(0, s.flash - dt * 4); if (!s.npc) s.smile += (0.35 - s.smile) * dt * 0.4;
    if (sp === 0) {
      // squash along the support (ground or wall), along the motion in flight
      let kx = 0, ky = 1, kz = 0;
      if (s.climb) { kx = s.wnx; ky = s.wny; kz = s.wnz; }
      else if (s.gnd < 0.1) { kx = s.nx; ky = s.ny; kz = s.nz; }
      else if (airb || s.sub > 0.97) { const v = hypot(s.vx, s.vy, s.vz); if (v > (airb ? 3 : 1.2)) { kx = s.vx / v; ky = s.vy / v; kz = s.vz / v; if (ky < 0) { kx = -kx; ky = -ky; kz = -kz; } } }
      const kk = 1 - exp(-dt * 12); s.kx += (kx - s.kx) * kk; s.ky += (ky - s.ky) * kk; s.kz += (kz - s.kz) * kk;
      const kl = hypot(s.kx, s.ky, s.kz) || 1; s.kx /= kl; s.ky /= kl; s.kz /= kl;
    } else if (sp === 1) { // wings: folded on the ground, beating while flapping, held out while gliding; pitch and bank in flight
      s.flapT -= dt;
      const deep = s.sub > 0.97, want = s.fly ? (s.flapT > 0 ? 1 : 0.35) : deep ? 0.6 : s.sub > 0.3 ? 0.1 : 0; // under the water it flies with slow strokes
      s.am += (want - s.am) * min(1, dt * 10); s.ph += dt * (s.flapT > 0 ? 26 : s.fly ? 3 : deep ? 7 : 0);
      const turn = (ofx * s.fz - ofz * s.fx) / max(dt, 1e-3);
      s.bank += ((s.fly ? clamp(turn * 0.25, -0.7, 0.7) : 0) - s.bank) * min(1, dt * 5);
      s.pitch += ((s.fly || deep ? 0.3 + clamp(-Math.atan2(s.vy, max(hv, 1)) * 0.6, -0.8, 0.9) : 0) - s.pitch) * min(1, dt * 6); // level in flight (the mesh perches tilted up)
    } else if (sp === 2) { // golem: arms and feet swing as it plods, tucked away when it rolls
      s.curl += ((s.roll ? 1 : 0) - s.curl) * min(1, dt * 9);
      s.am = min(1, hv / 2.6) * (1 - s.curl); s.ph += dt * hv * 3.2;
    } else { // frog: legs kick out on a leap and while swimming, tucked again on landing; under the water it points where it swims
      const sw = hypot(hv, s.vy);
      if (s.sub > 0.3 && sw > 0.5) { s.ph += dt * 9; s.am = 0.5 + 0.5 * sin(s.ph); }
      else s.am += ((s.gnd > 0.1 && s.vy > 0 ? 1 : 0) - s.am) * min(1, dt * (s.vy > 0 ? 14 : 6));
      s.pitch += ((s.sub > 0.97 && sw > 0.5 ? clamp(-Math.atan2(s.vy, max(hv, 0.6)) * 0.8, -1.1, 1.1) : s.gnd > 0.1 ? clamp(-s.vy * 0.05, -0.4, 0.4) : 0) - s.pitch) * min(1, dt * 8);
    }
    if (sp) { // the body's rotation: facing, pitch and bank (swaying when dizzy); a rolling golem turns about its motion
      const q = s.q, dz = s.dizzy > 0 ? s.dizzy : 0;
      if (sp === 2 && s.curl > 0.5) {
        if (hv > 0.05) { // (bx, 0, bz, w) * q: a turn by distance / radius about the level axis across the motion
          const a = hv * dt / 0.5, h = sin(a / 2), w = cos(a / 2), bx = s.vz / hv * h, bz = -s.vx / hv * h, x = q[0], y = q[1], z = q[2], qw = q[3];
          q[0] = w * x + bx * qw - bz * y; q[1] = w * y + bz * x - bx * z; q[2] = w * z + bz * qw + bx * y; q[3] = w * qw - bx * x - bz * z;
        }
      } else {
        quatYPR(TQ, 0, Math.atan2(s.fx, s.fz), s.pitch + sin(game.time * 7) * dz * 0.1, s.bank + sin(game.time * 9) * dz * 0.25);
        const sg = q[0] * TQ[0] + q[1] * TQ[1] + q[2] * TQ[2] + q[3] * TQ[3] < 0 ? -1 : 1, k = sp === 2 ? 1 - exp(-dt * 12) : 1; // a golem uncurls smoothly
        for (let i = 0; i < 4; i++) q[i] += (TQ[i] * sg - q[i]) * k;
      }
      const ql = hypot(q[0], q[1], q[2], q[3]) || 1; for (let i = 0; i < 4; i++) q[i] /= ql;
    }
    // the body sits on its support: a slime's drawn centre is lowered so the squashed jelly still touches it
    const touch = s.gnd < 0.1 || s.climb;
    let cx = s.x, cy = s.y + SPEC[sp].oy, cz = s.z;
    if (touch && sp === 0) { const h = 0.88 * s.R * s.sq - 0.06 * s.R; cx = s.cx + s.kx * h; cy = s.cy + s.ky * h; cz = s.cz + s.kz * h; }
    if (touch && sp) cy -= (1 - s.sq) * s.r * 0.5;
    const vk = 1 - exp(-dt * 25); s.vcx += (cx - s.vcx) * vk; s.vcy += (cy - s.vcy) * vk; s.vcz += (cz - s.vcz) * vk;
  };
  const dist2 = new Float32Array(NCR), order = new Int32Array(NCR);
  const pack = () => {
    nTrail = 0; nSl = 0;
    for (let k = 1, n = 0; k <= 3; k++) { crit[(k - 1) * 2] = n; for (const s of S) if (s.sp === k) n++; crit[(k - 1) * 2 + 1] = n - crit[(k - 1) * 2]; }
    const fill = [crit[0], crit[2], crit[4]];
    for (const s of S) {
      const touch = s.gnd < 0.1 || s.climb, dz = s.dizzy > 0 ? s.dizzy : 0;
      if (s.sp === 0) {
        const o = nSl++ * 24;
        SI[o] = s.vcx; SI[o + 1] = s.vcy; SI[o + 2] = s.vcz; SI[o + 3] = s.R;
        SI[o + 4] = s.kx; SI[o + 5] = s.ky; SI[o + 6] = s.kz; SI[o + 7] = s.sq;
        SI[o + 8] = s.lx + sin(game.time * 9) * dz * 0.08; SI[o + 9] = 0; SI[o + 10] = s.lz + cos(game.time * 9) * dz * 0.08; SI[o + 11] = s.wob;
        if (touch) {
          const pnx = s.climb ? s.wnx : s.nx, pny = s.climb ? s.wny : s.ny, pnz = s.climb ? s.wnz : s.nz;
          SI[o + 12] = pnx; SI[o + 13] = pny; SI[o + 14] = pnz; SI[o + 15] = pnx * s.cx + pny * s.cy + pnz * s.cz;
        } else { SI[o + 12] = 0; SI[o + 13] = 1; SI[o + 14] = 0; SI[o + 15] = -1e4; }
        const g = 1 + s.glow + s.flash, u = s.goo; // goo: covered in green slime (Goo Tag)
        SI[o + 16] = mix(s.col[0], GOO[0], u) * g; SI[o + 17] = mix(s.col[1], GOO[1], u) * g; SI[o + 18] = mix(s.col[2], GOO[2], u) * g; SI[o + 19] = dz > 0 ? 0.85 : sin(s.blink * PI);
        SI[o + 20] = s.fx; SI[o + 21] = s.fz; SI[o + 22] = clamp(s.smile, 0, 1); SI[o + 23] = s.glow + s.idx * 0.13;
      } else {
        const o = fill[s.sp - 1]++ * 24;
        CRI[o] = s.vcx; CRI[o + 1] = s.vcy; CRI[o + 2] = s.vcz; CRI[o + 3] = 1;
        CRI.set(s.q, o + 4);
        CRI[o + 8] = s.ph; CRI[o + 9] = s.am; CRI[o + 10] = s.sq; CRI[o + 11] = dz > 0 ? 1 : s.blink > 0.4 ? 1 : 0;
        const u = s.goo;
        CRI[o + 12] = mix(s.col[0], GOO[0], u); CRI[o + 13] = mix(s.col[1], GOO[1], u); CRI[o + 14] = mix(s.col[2], GOO[2], u); CRI[o + 15] = s.sp;
        CRI[o + 16] = mix(s.col2[0], GOO[0], u) * (1 + s.glow); CRI[o + 17] = mix(s.col2[1], GOO[1], u) * (1 + s.glow); CRI[o + 18] = mix(s.col2[2], GOO[2], u) * (1 + s.glow);
        CRI[o + 19] = s.tongue >= 0 ? 4.5 * sin(PI * min(1, s.tongue / 0.35)) : 0;
        CRI[o + 20] = dz; CRI[o + 21] = s.flash; CRI[o + 22] = s.curl; CRI[o + 23] = s.croak;
      }
      // trails: slimes leave a wet streak, a rolling golem a flattened one
      if (touch && hypot(s.vx, s.vy, s.vz) > 0.3 && s.sub < 0.2 && (s.sp === 0 || s.roll)) {
        const t = nTrail++ * 8; TRI[t] = s.cx; TRI[t + 1] = s.cz; TRI[t + 2] = s.sp ? 0.5 : s.R * 0.75 * (2 - s.sq); TRI[t + 3] = s.npc ? 0.55 : 0.9;
        TRI[t + 4] = s.sp ? 0 : s.col[0]; TRI[t + 5] = s.sp ? 0 : s.col[1]; TRI[t + 6] = s.sp ? 0 : s.col[2]; TRI[t + 7] = 0;
      }
    }
    // the NSL creatures nearest the camera bend the plants and cast their soft shadows
    for (let i = 0; i < NCR; i++) { const s = S[i]; dist2[i] = s ? (s.x - cam.x) ** 2 + (s.z - cam.z) ** 2 : 1e30; order[i] = i; }
    order.sort((a, b) => dist2[a] - dist2[b]);
    for (let i = 0; i < NSL; i++) {
      const s = S[order[i]]; if (!s) { SLU[i * 4 + 3] = 0; continue; }
      SLU[i * 4] = s.vcx; SLU[i * 4 + 1] = s.vcy; SLU[i * 4 + 2] = s.vcz; SLU[i * 4 + 3] = s.sp ? SPEC[s.sp].pr : s.R * 0.92;
    }
  };

  // ---------------------------------------------------------------- orbs (OI also has the two glows of Capture the Glow at the end: Sun, Moon)
  const ORB = Wd.orbs, NO = ORB.length, OI = new Float32Array((NO + 2) * 8), alive = new Uint8Array(NO).fill(1);
  // A coarse voxel mesh can put the nominal top of a spire or arch inside its rock.
  for (const o of ORB) {
    if (sdf(...o) <= -0.3) continue;
    for (let y = o[1] + 0.3; y < 64; y += 0.3) {
      if (sdf(o[0], y, o[2]) < -0.35) { o[1] = y; break; }
    }
  }
  ORB.forEach((o, i) => { const h = i / NO; OI.set([o[0], o[1], o[2], 0.24, 0.6 + 0.4 * cos(h * TAU), 0.8 + 0.2 * sin(h * 9), 0.35 + 0.5 * (0.5 + 0.5 * sin(h * TAU + 2)), rnd()], i * 8); });
  OI.set([0, 0, 0, 0, 1.25, 0.85, 0.3, 0.3, 0, 0, 0, 0, 0.45, 0.65, 1.3, 0.7], NO * 8);
  let got = 0;
  // found: by you, or (who: their name) by another player in the room
  const take = (i, who) => {
    alive[i] = 0; got++;
    if (who) burst({ x: OI[i * 8], y: OI[i * 8 + 1], z: OI[i * 8 + 2], r: 0 }, 3); else { P.glow = 1.2; P.smile = 1; burst(P, 3); game.onTake(i); }
    if (!game.room && !who) game.onSoloOrb(i);
    sfx.collect(got);
    game.toast(got === NO ? (game.room ? 'Every orb found, all together!' : 'Every orb found! The valley is yours.') : (who ? who + ' found one · ' : '') + got + ' / ' + NO + ' orbs');
    game.onOrb(got, NO);
  };
  const orbs = (dt) => {
    for (let i = 0; i < NO; i++) {
      if (!alive[i]) { OI[i * 8 + 3] = max(0, OI[i * 8 + 3] - dt * 2); continue; }
      const o = i * 8, dx = P.x - OI[o], dy = P.y - OI[o + 1], dz = P.z - OI[o + 2];
      if (dx * dx + dy * dy + dz * dz < 1.1 && !(game.hold > 0)) take(i); // (not while a game holds you still: its countdown)
    }
  };

  // ---------------------------------------------------------------- particles update + instance data (with orb halos and dizzy stars)
  const particles = (dt) => {
    let n = 0;
    for (let i = 0; i < NP; i++) {
      const o = i * PS; if (PA[o + 6] <= 0 || (PA[o + 6] -= dt) <= 0) continue;
      const ty = PA[o + 10];
      if (ty === 5 && PA[o + 1] > WL - 0.05) { PA[o + 6] = 0; continue; }
      const gv = ty === 0 ? -0.3 : ty === 3 || ty === 9 ? -2 : ty === 5 ? 3 : ty === 6 ? 0 : ty > 6 ? 0.6 : -14, dr = ty === 0 ? exp(-dt * 2.5) : ty === 3 || ty > 6 ? exp(-dt * 1.8) : 1;
      PA[o + 3] *= dr; PA[o + 5] *= dr; PA[o + 4] = PA[o + 4] * dr + gv * dt;
      PA[o] += PA[o + 3] * dt; PA[o + 1] += PA[o + 4] * dt; PA[o + 2] += PA[o + 5] * dt;
      PA[o + 8] = max(0.005, PA[o + 8] + PA[o + 9] * dt);
      if (ty === 1 || ty === 2) {
        const gy = ground(PA[o], PA[o + 2]);
        if (PA[o + 1] < WL && gy < WL) { if (ty === 1 && PA[o + 4] < 0) { PA[o + 6] = 0; if (rnd() < 0.15) ripple(PA[o], PA[o + 2], 0.12); continue; } }
        if (PA[o + 1] < gy + 0.02) { PA[o + 1] = gy + 0.02; PA[o + 3] = PA[o + 4] = PA[o + 5] = 0; if (ty === 1) PA[o + 6] = min(PA[o + 6], 0.1); }
      }
      if (n >= NP) break;
      const q = n++ * 12, f = PA[o + 6] / PA[o + 7], fa = ty === 6 ? f : min(1, f * 3);
      PI_[q] = PA[o]; PI_[q + 1] = PA[o + 1]; PI_[q + 2] = PA[o + 2]; PI_[q + 3] = PA[o + 8];
      PI_[q + 4] = PA[o + 11]; PI_[q + 5] = PA[o + 12]; PI_[q + 6] = PA[o + 13]; PI_[q + 7] = PA[o + 14] * fa;
      if (PA[o + 14] <= 0) { PI_[q + 4] *= fa; PI_[q + 5] *= fa; PI_[q + 6] *= fa; }
      PI_[q + 8] = ty; PI_[q + 9] = PA[o + 15] * (ty > 6 ? 1 : game.time + i); PI_[q + 10] = 0; PI_[q + 11] = 0;
    }
    const put = (x, y, z, s, r, g, b, ty, rot) => { const q = n++ * 12; PI_[q] = x; PI_[q + 1] = y; PI_[q + 2] = z; PI_[q + 3] = s; PI_[q + 4] = r; PI_[q + 5] = g; PI_[q + 6] = b; PI_[q + 7] = ty === 4 ? 0 : 0.95; PI_[q + 8] = ty; PI_[q + 9] = rot; PI_[q + 10] = 0; PI_[q + 11] = 0; };
    for (let i = 0; i < NO + 2 && n < NP + 40; i++) { // halos around the orbs and glows
      const o = i * 8; if (OI[o + 3] < 0.01) continue;
      const dx = OI[o] - cam.x, dz = OI[o + 2] - cam.z; if (dx * dx + dz * dz > 200 * 200) continue;
      const b = 0.55 + 0.15 * sin(game.time * 2 + OI[o + 7] * 9), s = OI[o + 3] / 0.24;
      put(OI[o], OI[o + 1] + sin(game.time * 1.8 + OI[o + 7] * 6) * 0.18, OI[o + 2], 1.3 * s, OI[o + 4] * b, OI[o + 5] * b, OI[o + 6] * b, 4, 0);
    }
    for (const s of S) if (s.dizzy > 0 && n < NP + 70) for (let k = 0; k < 3; k++) { // stars circling a dizzy head
      const a = game.time * 4 + k * TAU / 3, top = s.vcy + (s.sp ? SPEC[s.sp].hd : s.R * 0.9 * s.sq) + 0.15;
      put(s.vcx + cos(a) * 0.35, top + sin(a * 2) * 0.05, s.vcz + sin(a) * 0.35, 0.11, 1.6, 1.3, 0.4, 9, a);
    }
    for (const t of STN) if (t.t > 0 && n < NP + 85) put(t.x, t.y, t.z, 0.14, 0.42, 0.4, 0.36, 2, 0); // stones in flight
    const M = game.room ? game.marks : game.soloMarks; // x y z, colour
    for (let i = 0; i < M.length && n < NP + 200; i += 6) put(M[i], M[i + 1] + sin(game.time * 2 + i) * 0.06, M[i + 2], 0.3, M[i + 3], M[i + 4], M[i + 5], 4, 0);
    nPart = n;
  };

  // ---------------------------------------------------------------- the camera: orbits the one you play, keeps out of rock
  // It stays on one side of the lake's surface, never in it (the near plane would cut the surface): under the water while
  // the head of the one you play is under, or while it swims and you look at it from below; above the water otherwise.
  const cam = { yaw: Math.PI * 0.08, el: 0.32, dist: 5, cd: 5, tx: P.x, ty: P.y + 0.6, tz: P.z, x: 0, y: 0, z: 0, shake: 0, uw: 0, uwT: -9 };
  const camera = (dt, mdx, mdy) => {
    cam.yaw += mdx; cam.el = clamp(cam.el + mdy, -0.75, 1.35);
    const k = 1 - exp(-dt * 10), ky = 1 - exp(-dt * (P.gnd < 0.1 || P.climb || P.sub > 0.3 || P.fly ? 9 : 3.5));
    cam.tx += (P.vcx - cam.tx) * k; cam.tz += (P.vcz - cam.tz) * k; cam.ty += (P.vcy + SPEC[P.sp].cam - cam.ty) * ky;
    const ce = cos(cam.el), ox = -sin(cam.yaw) * ce, oy = sin(cam.el), oz = cos(cam.yaw) * ce; // from the target out to the camera
    const was = cam.uw, swim = P.sub > 0.25 && sdf(P.x, WL - 0.6, P.z) < -0.1, head = P.y + P.r, yc = cam.ty + oy * cam.dist;
    cam.uw = !swim ? 0 : head < WL - 0.08 || yc < WL - 0.35 ? 1 : head > WL && yc > WL - 0.05 ? 0 : cam.uw;
    const tx = cam.tx, ty = cam.uw ? min(cam.ty, WL - 0.3) : cam.ty, tz = cam.tz;
    // where the orbit wants it, on its side of the surface; pulled in where rock (or, under the water, the shallows) is in the way
    let cx = tx + ox * cam.dist, cy = ty + oy * cam.dist, cz = tz + oz * cam.dist;
    if (cam.uw) cy = min(cy, WL - 0.2); else if (cy < WL + 0.25 && sdf(cx, WL + 0.25, cz) < -0.15) cy = WL + 0.25;
    let dx = cx - tx, dy = cy - ty, dz = cz - tz; const dl = hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    let d = dl;
    for (let t = 0.4; t < dl; t += 0.2) {
      const x = tx + dx * t, y = ty + dy * t, z = tz + dz * t;
      if (sdf(x, y, z) > -0.32 || (cam.uw && sdf(x, WL - 0.45, z) > -0.1)) { d = max(0.7, t - 0.25); break; }
    }
    if (cam.uw !== was) { cam.cd = d; cam.uwT = game.time; sfx[cam.uw ? 'plunge' : 'surface'](); } // a cut through the surface
    cam.cd += (d - cam.cd) * (d < cam.cd ? 1 - exp(-dt * 30) : 1 - exp(-dt * 2.5));
    cam.x = tx + dx * cam.cd; cam.y = ty + dy * cam.cd; cam.z = tz + dz * cam.cd;
    if (!cam.uw && cam.y < WL + 0.25 && sdf(cam.x, WL + 0.25, cam.z) < -0.15) cam.y = WL + 0.25; // also below an overhanging bank
    const gy = ground(cam.x, cam.z) + 0.25; if (!cam.uw && cam.y < gy && sdf(cam.x, cam.y, cam.z) > -0.2) cam.y = gy;
    if (cam.shake > 0) { cam.shake = max(0, cam.shake - dt * 2.5); const a = cam.shake * cam.shake * 0.25; cam.x += sin(game.time * 71) * a; cam.y += sin(game.time * 53) * a; cam.z += cos(game.time * 67) * a; }
    if (cam.uw) cam.y = min(cam.y, WL - 0.15);
    cam.fx = tx - cam.x; cam.fy = ty - cam.y; cam.fz = tz - cam.z;
    if (cam.uw && !was) { // going under: a burst of bubbles in front of the camera
      const fl = hypot(cam.fx, cam.fy, cam.fz) || 1;
      for (let i = 0; i < 36; i++) {
        const f = rr(0.4, 1.8), x = cam.x + cam.fx / fl * f + rr(-0.7, 0.7), y = min(WL - 0.1, cam.y + cam.fy / fl * f + rr(-0.5, 0.4)), z = cam.z + cam.fz / fl * f + rr(-0.7, 0.7);
        spawn(5, x, y, z, rr(-0.4, 0.4), rr(0.8, 2.4), rr(-0.4, 0.4), rr(0.7, 1.6), rr(0.012, 0.05), 0, 0.8, 0.9, 1, 0.6);
      }
    }
  };

  // ---------------------------------------------------------------- rooms (net.js): creatures in updates, stand-ins for the others'
  // A creature in an update is REC bytes: kind, number (tells one player's creatures apart), flags (1 touching the
  // ground, 2 climbing, 4 flying, 8 flapping, 16 rolling, 32 crouched, 64 pounding, 128 dancing, 256 sparring),
  // position, velocity (cm/s), facing, the normal of what it stands or climbs on, charge, its action counter, smile,
  // glow, croak, dizzy, hits left + 16 x the icon over its head, colour, a hit's flash. snap() reads one into NF
  // numbers (the same order, colour last; false if it makes no sense); pose() puts a stand-in where it was between
  // two of them, and replays what it did: jumps, landings, flaps, actions
  const REC = 36, NF = 24, MINE = [];
  const rec = (s, v, o) => {
    const w = s.climb, i16 = (k, x) => v.setInt16(o + k, clamp(round(x * 100), -32767, 32767), true), i8 = (k, x) => v.setInt8(o + k, round(clamp(x, -1, 1) * 127)), u8 = (k, x) => v.setUint8(o + k, clamp(round(x), 0, 255));
    v.setUint8(o, s.sp); v.setUint8(o + 1, s.idx);
    v.setUint16(o + 2, (s.gnd < 0.1) | (w ? 2 : 0) | (s.fly ? 4 : 0) | (s.flapT > 0 ? 8 : 0) | (s.roll ? 16 : 0) | (s.down ? 32 : 0) | (s.pound ? 64 : 0) | (s.dance > 0 ? 128 : 0) | (s.foe ? 256 : 0), true);
    v.setFloat32(o + 4, s.x, true); v.setFloat32(o + 8, s.y, true); v.setFloat32(o + 12, s.z, true);
    i16(16, s.vx); i16(18, s.vy); i16(20, s.vz); i8(22, s.fx); i8(23, s.fz);
    i8(24, w ? s.wnx : s.nx); i8(25, w ? s.wny : s.ny); i8(26, w ? s.wnz : s.nz);
    u8(27, s.charge * 255); u8(28, s.actN & 255); u8(29, s.smile * 255); u8(30, s.glow * 100); u8(31, s.croak * 255); u8(32, s.dizzy * 50); u8(33, clamp(s.hp, 0, 15) + s.mark * 16); u8(34, s.ci); u8(35, s.flash * 255);
  };
  const snap = (v, o, a, k) => {
    a[k] = v.getUint8(o); a[k + 1] = v.getUint8(o + 1); a[k + 2] = v.getUint16(o + 2, true);
    for (let i = 0; i < 3; i++) { a[k + 3 + i] = v.getFloat32(o + 4 + i * 4, true); a[k + 6 + i] = v.getInt16(o + 16 + i * 2, true) / 100; }
    for (let i = 0; i < 5; i++) a[k + 9 + i] = v.getInt8(o + 22 + i) / 127; // facing x z, normal x y z
    const u = (i) => v.getUint8(o + i);
    a[k + 14] = u(27) / 255; a[k + 15] = u(28); a[k + 16] = u(29) / 255; a[k + 17] = u(30) / 100; a[k + 18] = u(31) / 255; a[k + 19] = u(32) / 50;
    a[k + 20] = u(33) & 15; a[k + 21] = min(3, u(33) >> 4); a[k + 22] = u(35) / 255; a[k + 23] = u(34);
    return a[k] < 4 && abs(a[k + 3]) < 1e3 && abs(a[k + 4]) < 1e3 && abs(a[k + 5]) < 1e3; // (NaN fails too)
  };
  let pa, pka, pkb, pu, ph, pe; // what pose() works between: snapshots at pka and pkb (pkb < 0: from pka on, pe s later)
  const lerpP = (i) => (pkb < 0 ? pa[pka + i] : pa[pka + i] + (pa[pkb + i] - pa[pka + i]) * pu);
  const hermP = (i) => { // a position: on a curve through both snapshots with their velocities (ph s apart), or along the velocity
    const p0 = pa[pka + i], v0 = pa[pka + i + 3];
    if (pkb < 0) return p0 + v0 * pe;
    const u = pu, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * ph * v0 + (3 * u2 - 2 * u3) * pa[pkb + i] + (u3 - u2) * ph * pa[pkb + i + 3];
  };
  const pose = (s, a, ka, kb, u, h, ext, dt) => {
    pa = a; pka = ka; pkb = kb; pu = u; ph = h; pe = ext;
    const fl = a[ka + 2], touch = fl & 1, was = s.gnd < 0.1;
    if (a[ka] !== s.sp || a[ka + 23] !== s.ci) { species(s, a[ka], a[ka + 23]); burst(s, 3); } // they changed what they are
    s.x = hermP(3); s.y = hermP(4); s.z = hermP(5); s.vx = lerpP(6); s.vy = lerpP(7); s.vz = lerpP(8);
    s.ofx = s.fx; s.ofz = s.fz;
    let fx = lerpP(9), fz = lerpP(10), l = hypot(fx, fz) || 1; s.fx = fx / l; s.fz = fz / l;
    fx = lerpP(11); fz = lerpP(13); const fy = lerpP(12); l = hypot(fx, fy, fz) || 1;
    s.nx = s.wnx = fx / l; s.ny = s.wny = fy / l; s.nz = s.wnz = fz / l; s.cx = s.x - s.nx * s.r; s.cy = s.y - s.ny * s.r; s.cz = s.z - s.nz * s.r;
    // touching down and taking off: update() shows a landing (as hard as it fell), a jump is shown here
    s.gnd = touch ? 0 : was ? 0.1 : s.gnd + dt;
    if (!touch) { s.fall = min(s.fall, s.vy); if (was && s.vy > 5) { s.sqv += 6; s.wob = max(s.wob, 0.5); if (s.sp !== 1) sfx.jump(1, 1); } } // (not the little hops of walking)
    else if (!was) { s.impact = -s.fall; s.fall = 0; }
    s.climb = fl & 2 ? 1 : 0; s.fly = fl & 4 ? 1 : 0; s.roll = fl & 16 ? 1 : 0; s.down = fl & 32 ? 1 : 0; s.dance = fl & 128 ? 1 : 0; s.nfoe = fl & 256 ? 1 : 0;
    if (fl & 8) { if (!(s.pfl & 8)) sfx.flap(); s.flapT = 0.12; } else s.flapT = 0;
    if (fl & 64) s.pound = 1; else if (!touch || was) s.pound = 0; // kept for the landing that ends it
    s.pfl = fl;
    s.charge = lerpP(14); s.smile = lerpP(16); s.glow = lerpP(17); s.croak = lerpP(18); s.dizzy = lerpP(19); s.hp = a[ka + 20]; s.mark = a[ka + 21]; s.flash = lerpP(22);
    s.sub = clamp((WL - (s.y - s.r)) / (2 * s.r), 0, 1);
    // a song, a quake, the tongue...: here too, at most as often as the creature can (with some slack for the network)
    if (a[ka + 15] !== s.actN) { if ((s.actT -= dt) <= 0.2) { s.actT = 0; action(s); } s.actN = a[ka + 15]; } else s.actT -= dt;
    if (s.dance && (s.beat += dt) > 0.5) { s.beat = 0; emit(8, s, 1, 0.6, 1.8, 1.2, 0.14, 0.5 + rnd(), 0.5 + rnd(), 0.5 + rnd(), 0.95); }
  };
  // While another player has a friend, our own copy of it steps aside (the one with the same number, else the nearest
  // of its kind within 10 m); it comes back where they let it go
  const hide = (s) => {
    let n = null, d = 10;
    for (const o of S) {
      if (!o.npc || o.friend || o.sp !== s.sp || busy(o)) continue;
      const e = o.idx === s.idx ? -1 : hypot(o.x - s.x, o.z - s.z);
      if (e < d) { d = e; n = o; }
    }
    if (!n) return;
    n.off = 1; n.lead = null; s.hid = n;
    for (const o of S) if (o.lead === n) o.lead = null;
  };
  // a stand-in comes on for creature `main` (0 a friend) of player `id`, from the snapshot at a[k]
  const netOn = (s, a, k, id, main) => {
    s.net = id; s.main = main; s.off = 0; s.idx = a[k + 1]; species(s, a[k], a[k + 23]);
    s.x = s.vcx = s.cx = a[k + 3]; s.y = s.vcy = s.cy = a[k + 4]; s.z = s.vcz = s.cz = a[k + 5]; s.vx = s.vy = s.vz = 0;
    s.gnd = s.air = a[k + 2] & 1 ? 0 : 1; s.pfl = a[k + 2]; s.actN = a[k + 15]; s.fall = 0; s.sq = 1; s.sqv = 0; s.q.fill(0); s.q[3] = 1;
    s.sub = s.wasSub = clamp((WL - (s.y - s.r)) / (2 * s.r), 0, 1);
    if (!main) hide(s);
    live();
  };
  const netOff = (s) => {
    const n = s.hid;
    if (n) { n.off = 0; n.x = n.hx = n.tx = s.x; n.y = s.y; n.z = n.hz = n.tz = s.z; n.vx = n.vy = n.vz = 0; n.vcx = s.vcx; n.vcy = s.vcy; n.vcz = s.vcz; n.tt = 0; n.cool = 15; s.hid = null; }
    s.off = 1; s.net = 0; s.dance = 0; s.mark = 0; s.goo = 0;
    if (s.foe) { s.foe.foe = null; s.foe = null; } // a spar with them is over
    if (game.focus === s) game.focus = null;
    live();
  };

  // ---------------------------------------------------------------- one frame of the game
  let acc = 0;
  const game = {
    S, ALL, NET, cam, SI, CRI, crit, SLU, TRI, OI, PI_, RP, SHK, alive, sdf, ground, time: 0, nOrb: NO, focus: null, room: false,
    REC, NF, rec, snap, pose, netOn, netOff, hearts, stars, spawn, sfx, camera,
    get P() { return P; }, get nPart() { return nPart; }, get nTrail() { return nTrail; }, get nSl() { return nSl; }, get got() { return got; },
    toast: () => {}, onOrb: () => {}, onChar: () => {},
    // for rooms (net.js): an orb you found, a hug or dance you started, and the stand-ins moved (each frame)
    onTake: () => {}, onMeet: () => {}, remote: () => {}, onSoloOrb: () => {}, trialStone: () => false, soloMarks: [], perk: false,
    // a room's game (modes.js): which one runs (friends wait meanwhile, and there are no choice icons), how long you
    // are held still (s), how high a bird may fly (m above the ground or water; 0 = as high as it likes), the field
    // (see step), dots marking places (x y z r g b), and your blows (onHit) and stones (onStone) on another's creature
    mode: null, hold: 0, cap: 0, zone: null, marks: [], onHit: () => {}, onStone: () => {},
    // the room says a stand-in (a: its creature; null when unknown) hit v (you, or a stand-in: then only for the show)
    knock(a, v, nx, nz) { blow(a || v, v, nx, nz, 1); },
    // a glow (k 1 Sun, 2 Moon) at x y z, or (no x) put away
    glow(k, x, y, z) { const o = (NO + k - 1) * 8; OI[o + 3] = x === undefined ? 0 : 0.42; if (x !== undefined) { OI[o] = x; OI[o + 1] = y; OI[o + 2] = z; } },
    // the one you play put down at x z (on the ground or the water), facing fx fz, with the camera behind it
    place(x, z, fx, fz) {
      const y = max(ground(x, z), WL) + P.r + 0.3;
      Object.assign(P, { x, y, z, vx: 0, vy: 0, vz: 0, fx, fz, vcx: x, vcy: y, vcz: z, cx: x, cy: y - P.r, cz: z, climb: 0, fly: 0, gnd: 1 });
      cam.yaw = Math.atan2(fx, -fz); cam.tx = x; cam.ty = y + SPEC[P.sp].cam; cam.tz = z;
    },
    // the player's choice for the creature in reach: 1 befriend / let go, 2 spar, 3 dance; another player's creature
    // gets a hug instead of befriending, and no spar (yet)
    act(k) {
      const n = game.focus; if (!n || busy(P)) return;
      if (n.net) { if (k === 2) return; game.onMeet(k, n); game.meet(k, n); }
      else if (k === 1) n.friend ? letGo(n) : befriend(n);
      else if (k === 2) startSpar(P, n);
      else if (k === 3) startDance(P, n);
      game.focus = null;
    },
    // a hug (1) or a dance (3) with another player's creature n, started by you or by them
    meet(k, n) { if (k === 1) { hearts(P); hearts(n); sfx.friend(); } else if (!busy(P) && !game.mode) startDance(P, n); },
    // you and up to 3 friends: what goes in your updates (only you during a game: your friends wait)
    mine() { MINE.length = 0; MINE.push(P); for (let k = 1; k <= 3 && !game.mode; k++) for (const s of S) if (s.friend === k) MINE.push(s); return MINE; },
    // in a room (you are player `id`): a colour of your own, and 3 friends at most (the others go back to wandering)
    setRoom(on, id) { game.room = on; paint(P0, on ? id - 1 : 0); let n; while (on && (n = S.find((s) => s.friend > 3))) letGo(n); },
    // orbs: found by another player in the room (who: their name), and all of them at once (1 = still there)
    orbTaken(i, who) { if (i < NO && alive[i]) take(i, who); },
    orbState: () => alive.slice(),
    setOrbs(a) { got = 0; for (let i = 0; i < NO; i++) { alive[i] = a[i]; OI[i * 8 + 3] = a[i] ? 0.24 : 0; got += 1 - a[i]; } game.onOrb(got, NO); },
    // play as the next friend (the one you leave becomes a friend that follows)
    next() {
      const f = S.filter((s) => s.friend).sort((a, b) => a.friend - b.friend);
      if (!f.length || busy(P) || game.mode) return;
      const n = f[0], o = P;
      n.friend = 0; n.npc = false; n.lead = null; o.npc = true; o.friend = 99; P = n; renumber();
      game.onChar(P.sp); game.toast('You are now the ' + SPEC[P.sp].n.toLowerCase() + '.');
    },
    // change what you are, where you stand (keeping your colour)
    setSpecies(sp) {
      if (sp === P.sp || busy(P)) return;
      species(P, sp, P.ci); P.y += 0.3; P.vy = 0; P.sq = 1; P.sqv = 0; burst(P, 3); game.onChar(sp);
    },
    update(dt, inp) {
      game.time += dt;
      // player input, relative to the camera (none while a game holds you still)
      const fx = sin(cam.yaw), fz = -cos(cam.yaw), held = (game.hold = max(0, game.hold - dt)) > 0;
      let mx = held ? 0 : inp.f * fx - inp.r * fz, mz = held ? 0 : inp.f * fz + inp.r * fx;
      const ml = hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
      P.ix = mx; P.iz = mz; P.run = held ? 0 : inp.run; P.down = held ? 0 : inp.down; P.jumpHeld = held ? 0 : inp.jumpHeld;
      if (inp.jump) { if (!held) P.jump = 1; inp.jump = 0; }
      if (inp.downP) { if (!held) P.downP = 1; inp.downP = 0; }
      if (inp.act) { inp.act = 0; if (P.dizzy <= 0 && !held) { if (P.sp === 2) { P.fx = fx; P.fz = fz; } action(P); } } // a golem throws where you look
      if (P.dance > 0 && ml > 0.5) P.dance = P.partner.dance = 0; // walking away ends a dance
      for (const s of S) if (s.npc && !s.guide) { think(s, dt); if (s.act) { s.act = 0; action(s); } }
      // fixed steps; events (landing, splashing) are judged once per frame. The stand-ins get their pose from the
      // others' updates instead of the steps
      for (const s of S) { s.air = s.gnd; s.wasSub = s.sub; s.impact = 0; }
      game.remote(dt);
      acc += dt;
      let n = 0;
      while (acc >= 1 / 120 && n < 8) { acc -= 1 / 120; n++; for (const s of S) if (!s.net) step(s, 1 / 120); collidePairs(); }
      if (n === 8) acc = 0; // too slow to keep up: let the game slow down rather than pile up steps
      for (const s of S) {
        const imp = s.impact;
        if (s.air > 0.12 && s.gnd < 0.05 && imp > 2) { // landed
          s.sqv -= min(9, imp * 0.55); s.wob = max(s.wob, min(1, imp * 0.09));
          if (s.pound) {
            s.pound = 0;
            if (s.sp === 2) quake(s); else { burst(s, 2, imp); sfx.pound(); }
            if ((s === P || s.net) && s.sp !== 2) { if (s === P) cam.shake = 1; for (const o of S) if (o.npc && !o.friend && !o.foe && hypot(o.x - s.x, o.z - s.z) < 8) { o.scared = 2.5; o.jump = 1; voice(o, 1); } }
            if (s.foe && hypot(s.foe.x - s.x, s.foe.z - s.z) < 2.4) { const f = s.foe, l = hypot(f.x - s.x, f.z - s.z) || 1; hit(s, f, (f.x - s.x) / l, (f.z - s.z) / l, 1.2); }
          } else { burst(s, 0, imp); if (s.sp === 2) sfx.thud(qt(s), imp); else sfx.land(qt(s), imp); }
        }
        if (s.wasSub < 0.05 && s.sub > 0.05 && s.vy < -2) { burst(s, 1, -s.vy); sfx.splash(min(1, -s.vy / 12)); s.pound = 0; }
        if (s.sub > 0.95 && rnd() < dt * 6) spawn(5, s.x + rr(-0.2, 0.2), s.y + s.r * 0.5, s.z + rr(-0.2, 0.2), rr(-0.2, 0.2), 1, rr(-0.2, 0.2), rr(0.6, 1.2), rr(0.025, 0.05), 0, 0.8, 0.9, 1, 0.6);
        if (s.npc && rnd() < dt * 0.08 && hypot(s.x - P.x, s.z - P.z) < 25) s.sp === 1 ? sfx.sing(1) : voice(s, 0);
        if (s.goo > 0 && rnd() < dt * 10) spawn(2, s.x + rr(-0.2, 0.2), s.y + s.r * 0.4, s.z + rr(-0.2, 0.2), rr(-0.4, 0.4), rr(0.4, 1.4), rr(-0.4, 0.4), rr(0.8, 1.5), rr(0.03, 0.06), 0, GOO[0] * 0.7, GOO[1] * 0.7, GOO[2] * 0.7, 0.9); // goo drips off
        if (s.net) { s.inv -= dt; tongueStep(s, dt); anim(s, dt); continue; } // their timers, sparring and dancing run where they play
        // timers: dizziness, sparring, dancing, encounter cool-down, the icon over the head
        s.inv -= dt; s.cool -= dt; s.actT -= dt; s.croak *= exp(-dt * 4); if ((s.markT -= dt) < 0 && s.mark === 1) s.mark = 0;
        if (s.dizzy > 0 && (s.dizzy -= dt) <= 0) s.smile = 0.3;
        if (s.foe && (s.fightT -= dt) < 0) { if (s === P || s.foe === P) game.toast('A draw!'); s.foe.foe = null; s.foe = null; }
        if (!s.foe && s.mark === 2) s.mark = 0;
        if (s.dance > 0) {
          // (with another player's creature: once its updates have had a second to say it dances, until it stops)
          if ((s.dance -= dt) <= 0 || !s.partner || (s.partner.dance <= 0 && (!s.partner.net || s.dance < 5))) { s.dance = 0; s.mark = 0; s.smile = 1; }
          else if ((s.beat += dt) > 0.5) { // a beat: everyone hops and shows off in their own way
            s.beat = 0;
            if (s.gnd < 0.1) { s.vy = s.sp === 2 ? 3 : 3.8; s.gnd = 1; s.sqv += 5; s.wob = 1; }
            if (s.sp === 1) { s.flapT = 0.3; } if (s.sp === 3 && rnd() < 0.5) croak(s, 0); if (s.sp === 0) s.glow = 0.5;
            emit(8, s, 1, 0.6, 1.8, 1.2, 0.14, 0.5 + rnd(), 0.5 + rnd(), 0.5 + rnd(), 0.95);
            if (s === P || (s.partner !== P && s.idx < s.partner.idx && hypot(s.x - P.x, s.z - P.z) < 25)) sfx.note(s === P ? 1 : 0.35, s.beatN++); // one tune per pair
          }
        } else if (s.mark === 3) s.mark = 0;
        tongueStep(s, dt);
        anim(s, dt);
      }
      encounters();
      stones(dt);
      // the creature in reach of the player, for the choice icons (none during a room's game)
      game.focus = null;
      if (!busy(P) && !game.mode) { let best = 3.2; for (const s of S) if (s !== P && !s.guide && !busy(s) && !(s.scared > 0) && (!s.net || s.main)) { const d = hypot(s.x - P.x, s.y - P.y, s.z - P.z); if (d < best) { best = d; game.focus = s; } } }
      orbs(dt);
      particles(dt);
      camera(dt, inp.mdx, inp.mdy); inp.mdx = inp.mdy = 0;
      pack();
    },
  };
  return game;
}
