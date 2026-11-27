// ============================================================================
// the valley: layout, and everything built from it at load time
// ============================================================================
// The density field covers 384 x 72 x 384 m (0.75 m voxels; Low 1.5 m). Rock is > 0. The terrain mesh ends at CUT, where
// the far backdrop (W_FAR) carries the same height function out to the horizon. Slimes stay inside PLAY.
const VS = LV > 1 ? 1.5 : 0.75, NX = 384 / VS, NY = 72 / VS, NZ = 384 / VS, OX = -192, OY = -8, OZ = -192;
const CELLS = 16, CELLW = 24; // culling grid over XZ
const CUT = 176, PLAY = 160, WL = 0;
const SPAWN = MAP_SPAWN;
const LAKE = REGION.lake || [-6, -50, 32], ISLET = REGION.isle || [-16, -58];
// hills added to the rolling ground: x, z, radius, height
const HILLS = REGION.hills || [[-78, 22, 26, 15], [60, 74, 30, 8], [96, -20, 22, 7], [-44, 96, 24, 9], [12, 40, 34, 3], [-100, -70, 30, 6], [-8, 128, 30, 6], [118, 88, 26, 8]];
// rock masses: ax, az, bx, bz, radius, height above the ground, overhang, waist
const MESAS = REGION.mesas || [
  [72, -64, 86, -50, 11, 20, 3, 1.5],   // Table Rock: its top needs climbing
  [35, 50, 35, 50, 3.2, 20, 1, 0.8],    // spires below the floating islands: climb, then a charged jump across
  [-50, 50, -50, 50, 3, 20, 1, 0.8],
  [88, 38, 88, 38, 3.2, 20, 1, 0.8],
  [-86, -60, -86, -60, 3.2, 18, 1, 0.8],
  [24, -36, 28, -27, 3.5, 6, 2, 1],     // teeth on the lake's east shore
  [-122, -12, -114, 30, 8, 13, 2.5, 1], // west cliff
  [-14, 17, -11, 22, 3, 4, 1.5, 0.8],   // a small knoll by the start, to learn climbing
  [62, 104, 70, 110, 5, 9, 2, 1],
];
// natural arches (vertical rings): x, z, centre height above the ground, yaw, major radius, minor radius, y squash
const ARCHES = REGION.arches || [[36, 12, 1, 0.7, 7, 1.7, 1.25], [-22, -92, 0, 1.3, 9, 2.2, 1.2], [106, 2, 2, 2.2, 6, 1.5, 1.3]];
// floating islands: x, z, height of the top above the ground, radius, depth of the rocky underside
const ISLANDS = REGION.islands || [[48, 56, 24, 11, 9], [-60, 44, 24, 8, 7], [100, 42, 24, 9, 8], [-98, -66, 22, 10, 8]];
// cave tunnels: ax, az, bx, bz, height of the axis above the ground at the ends, radius
const HOLES = REGION.caves || [[-70, 86, -18, 106, 2.2, 2.6]];
const PATHS = REGION.glow ? [[SPAWN, [GUIDE[1], GUIDE[2]], ...REGION.sites.filter(([x, z]) => hypot(x - LAKE[0], z - LAKE[1]) > LAKE[2] + 8)], REGION.glow.slice(0, 2)] : [[[8, 30], [2, 8], [-4, -12]], [[8, 30], [-20, 32], [-48, 26], [-64, 22]], [[8, 30], [26, 18], [36, 12], [44, 30], [40, 46]], [[20, -40], [48, -50], [66, -58]], [[-4, -12], [-30, -24], [-60, -40]]];
// zones (x, z, radius): forest, birch grove, blossom grove, giant mushrooms, flower meadows
const FOREST = REGION.forest || [[-82, -40, 42], [-112, -84, 30], [-58, -104, 26], [-128, 40, 24]];
const BIRCH = REGION.birch || [[94, 34, 26], [128, -50, 22]];
const BLOSSOM = REGION.blossom || [[-40, 60, 18], [70, -10, 12]];
const MUSH = REGION.mush || [[44, 60, 16]];
const MEADOW = REGION.meadow || [[22, 52, 30], [-10, 82, 26], [60, 0, 20], [-50, 20, 18], [90, 100, 24]];
const STONES = REGION.stones || [118, 88, 9];
// ground heights the GPU finds at these points anchor the designed shapes to the terrain (primBuffer)
const PROBES = [...MESAS.map((m) => [(m[0] + m[2]) / 2, (m[1] + m[3]) / 2]), ...ARCHES.map((a) => [a[0], a[1]]), ...ISLANDS.map((s) => [s[0], s[1]]), ...HOLES.flatMap((h) => [[h[0], h[1]], [h[2], h[3]]]), SPAWN];
let ISL = [], CAVE_ORBS = [];

// uniform data for W_DENS: 2 vec4 per shape: mesas, arches, islands, holes
function primBuffer(ph) {
  const a = []; let k = 0;
  for (const m of MESAS) a.push(m[0], m[1], m[2], m[3], m[4], ph[k++] + m[5], m[6], m[7]);
  for (const r of ARCHES) a.push(r[0], ph[k++] + r[2], r[1], r[3], r[4], r[5], r[6], 0);
  ISL = ISLANDS.map((s) => [s[0], ph[k++] + s[2], s[1], s[3], s[4]]);
  for (const s of ISL) a.push(s[0], s[1], s[2], s[3], s[4], fract(s[0] * 0.37), 0, 0);
  for (const h of HOLES) {
    const ya = ph[k++] + h[4], yb = ph[k++] + h[4];
    a.push(h[0], ya, h[1], h[5], h[2], yb, h[3], 0);
    CAVE_ORBS.push([(h[0] + h[2]) / 2, (ya + yb) / 2 - 0.6, (h[1] + h[3]) / 2]);
  }
  return new Float32Array(a);
}
const segD = (x, z, a, b) => { const bx = b[0] - a[0], bz = b[1] - a[1], t = clamp(((x - a[0]) * bx + (z - a[1]) * bz) / (bx * bx + bz * bz), 0, 1); return hypot(x - a[0] - bx * t, z - a[1] - bz * t); };
const zoneAt = (Z, x, z) => { let m = 0; for (const c of Z) m = max(m, sstep(c[2], c[2] * 0.55, hypot(x - c[0], z - c[1]))); return m; };
const pathAt = (x, z) => {
  let d = 1e9; for (const p of PATHS) for (let i = 0; i < p.length - 1; i++) d = min(d, segD(x, z, p[i], p[i + 1]));
  const w = 1.2 + 0.9 * (fbm(x * 0.07, 2, z * 0.07, 2) - 0.5); return sstep(w, w * 0.4, d);
};
const sandAt = (x, z, h) => sstep(WL + 1.5 + (fbm(x * 0.1, 5, z * 0.1, 2) - 0.5) * 1.4, WL + 0.4, h) * sstep(LAKE[2] + 24, LAKE[2] + 10, hypot(x - LAKE[0], z - LAKE[1]));
const forestAt = (x, z) => zoneAt(FOREST, x, z) * sstep(0.3, 0.55, fbm(x * 0.03, 7, z * 0.03, 2) + zoneAt(FOREST, x, z) * 0.3);
const flowerAt = (x, z) => max(zoneAt(MEADOW, x, z), sstep(0.62, 0.74, fbm(x * 0.02, 2, z * 0.02, 3))) * sstep(0.42, 0.62, fbm(x * 0.13, 4, z * 0.13, 2));

// ---------------------------------------------------------------- terrain from the density field
// readback of NY/4 passes, NX x NZ texels with 4 heights each -> D[x + NX * (y + NY * z)], 1/32 m, > 0 in rock
function unpackDensity(raw) {
  const D = new Int8Array(NX * NY * NZ), sl = NX * NZ * 4;
  for (let k = 0; k < NY / 4; k++) for (let z = 0; z < NZ; z++) {
    let s = k * sl + z * NX * 4, o = NX * (4 * k + NY * z);
    for (let x = 0; x < NX; x++, s += 4, o++) { D[o] = raw[s] - 128; D[o + NX] = raw[s + 1] - 128; D[o + 2 * NX] = raw[s + 2] - 128; D[o + 3 * NX] = raw[s + 3] - 128; }
  }
  return D;
}
// Rock connected to the ground is each column's unbroken run up from the bottom, plus whatever touches it. A speck of
// noise that never connects (surface nets would make it a floating pebble) becomes air. The islands' cores are seeds.
function connectRock(D) {
  const S = NX * NY, R = new Uint8Array(D.length), b = new Uint8Array(NX), L = [];
  for (let z = 0, i = 0; z < NZ; z++) { b.fill(1); for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++, i++) if (D[i] <= 0) b[x] = 0; else if (b[x]) R[i] = 1; else L.push(i); }
  for (const s of ISL) {
    const gx = round((s[0] - OX) / VS), gy = round((s[1] - 2.5 - OY) / VS), gz = round((s[2] - OZ) / VS), r = max(1, round(s[3] * 0.4 / VS));
    for (let z = gz - r; z <= gz + r; z++) for (let x = gx - r; x <= gx + r; x++) { const i = x + NX * (gy + NY * z); if (D[i] > 0) R[i] = 1; }
  }
  for (let k = 1; k; L.reverse()) { k = 0; for (const i of L) if (!R[i] && (R[i + 1] || R[i - 1] || R[i + NX] || R[i - NX] || R[i + S] || R[i - S])) R[i] = k = 1; }
  for (const i of L) if (!R[i]) D[i] = -D[i];
}
function buildTerrain(D) {
  const sn = surfaceNets(D, NX, NY, NZ), nv = sn.nv, gp = sn.pos, smp = sampler3(D, NX, NY, NZ);
  const vb = new ArrayBuffer(nv * 16), vf = new Float32Array(vb), v8 = new Int8Array(vb), wp = new Float32Array(nv * 3);
  for (let k = 0; k < nv; k++) {
    const x = gp[k * 3], y = gp[k * 3 + 1], z = gp[k * 3 + 2], e = 0.8;
    let nx = smp(x - e, y, z) - smp(x + e, y, z), ny = smp(x, y - e, z) - smp(x, y + e, z), nz = smp(x, y, z - e) - smp(x, y, z + e);
    const l = hypot(nx, ny, nz) || 1;
    wp[k * 3] = vf[k * 4] = OX + x * VS; wp[k * 3 + 1] = vf[k * 4 + 1] = OY + y * VS; wp[k * 3 + 2] = vf[k * 4 + 2] = OZ + z * VS;
    v8[k * 16 + 12] = round(nx / l * 127); v8[k * 16 + 13] = round(ny / l * 127); v8[k * 16 + 14] = round(nz / l * 127); v8[k * 16 + 15] = 127;
  }
  // quads bucketed into the culling grid
  const nq = sn.ni / 6, key = new Uint8Array(nq), cnt = new Uint32Array(CELLS * CELLS + 1);
  const lo = new Float32Array(CELLS * CELLS).fill(1e9), hi = new Float32Array(CELLS * CELLS).fill(-1e9);
  for (let q = 0; q < nq; q++) {
    const a = sn.idx[q * 6] * 3;
    const c = clamp(floor((wp[a] - OX) / CELLW), 0, CELLS - 1) + CELLS * clamp(floor((wp[a + 2] - OZ) / CELLW), 0, CELLS - 1);
    key[q] = c; cnt[c + 1]++;
    for (let j = 0; j < 6; j++) { const y = wp[sn.idx[q * 6 + j] * 3 + 1]; if (y < lo[c]) lo[c] = y; if (y > hi[c]) hi[c] = y; }
  }
  for (let c = 0; c < CELLS * CELLS; c++) cnt[c + 1] += cnt[c];
  const ib = new Uint32Array(sn.ni), fill = cnt.slice();
  for (let q = 0; q < nq; q++) { const o = fill[key[q]]++ * 6; for (let j = 0; j < 6; j++) ib[o + j] = sn.idx[q * 6 + j]; }
  return { vb, ib, nv, start: cnt, lo, hi };
}
// Distance to the rock for the slime physics in bricks of 4x4x4 voxels near the surface: 1/63.5 m, > 0 in rock,
// clamped to +-2 m. CI per brick: 0 all air, 1 all rock, n brick n-2 in CG.
function buildCollision(D) {
  const CN = NX / 4, NB = NY / 4, CI = new Uint32Array(CN * CN * NB), g = 1 / (2 * VS);
  let CG = new Int8Array(64 * 32768), n = 0;
  for (let bz = 0; bz < CN; bz++) for (let by = 0; by < NB; by++) for (let bx = 0; bx < CN; bx++) {
    if (hypot((bx + 0.5) * 4 * VS + OX, (bz + 0.5) * 4 * VS + OZ) > PLAY + 18) continue;
    if (n * 64 + 64 > CG.length) { const c2 = new Int8Array(CG.length * 2); c2.set(CG); CG = c2; }
    let lo = 127, hi = -127;
    for (let z = 0; z < 4; z++) for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const X = bx * 4 + x, Y = by * 4 + y, Z = bz * 4 + z;
      let q = -127;
      if (X > 0 && Y > 0 && Z > 0 && X < NX - 1 && Y < NY - 1 && Z < NZ - 1) {
        const i = X + NX * (Y + NY * Z), gx = D[i + 1] - D[i - 1], gy = D[i + NX] - D[i - NX], gz = D[i + NX * NY] - D[i - NX * NY];
        q = round(clamp(D[i] / max(sqrt(gx * gx + gy * gy + gz * gz) * g, 4) / 2, -1, 1) * 127);
      }
      CG[n * 64 + x + 4 * y + 16 * z] = q; if (q < lo) lo = q; if (q > hi) hi = q;
    }
    CI[bx + CN * (by + NB * bz)] = lo === hi && lo * lo === 16129 ? +(lo > 0) : (n++, n + 1);
  }
  return { CI, CG: CG.slice(0, n * 64), CN, NB };
}
// The top ground surface of every column (islands left out: they get their own grass), its normal, the ground
// materials for the shaders and the grass density. HT / HN stay for the game's ground queries.
function buildMaps(D) {
  const N = NX * NZ, HT = new Float32Array(N), HN = new Float32Array(N * 3), GR = new Float32Array(N), gm = new Uint8Array(N * 4), hm = new Uint16Array(N * 4);
  for (let z = 1; z < NZ - 1; z++) for (let x = 1; x < NX - 1; x++) {
    const wx = OX + x * VS, wz = OZ + z * VS, c = x + z * NX;
    let skip = 1e9; for (const s of ISL) if (hypot(wx - s[0], wz - s[2]) < s[3] * 1.3) skip = s[1] - s[4] - 3;
    let h = OY, gy = 1;
    for (let y = NY - 2; y > 0; y--) {
      const i = x + NX * (y + NY * z), d = D[i];
      if (d > 0 && OY + y * VS < skip) { const da = D[i + NX]; h = OY + (y + (da < 0 ? d / (d - da) : 1)) * VS; gy = y; break; }
    }
    const i = x + NX * (gy + NY * z), nx = D[i - 1] - D[i + 1], ny = D[i - NX] - D[i + NX] + 0.01, nz = D[i - NX * NY] - D[i + NX * NY], l = hypot(nx, ny, nz);
    HT[c] = h; HN[c * 3] = nx / l; HN[c * 3 + 1] = ny / l; HN[c * 3 + 2] = nz / l;
  }
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
    const c = x + z * NX, wx = OX + x * VS, wz = OZ + z * VS, h = HT[c], ny = HN[c * 3 + 1], r = hypot(wx, wz);
    const cover = REGION.cover ?? 1, path = pathAt(wx, wz), sand = sandAt(wx, wz, h), forest = forestAt(wx, wz), flower = min(1, flowerAt(wx, wz) * cover) * (1 - sand) * (1 - path);
    gm[c * 4] = path * 255; gm[c * 4 + 1] = flower * 255; gm[c * 4 + 2] = forest * 255; gm[c * 4 + 3] = sand * 255;
    let gr = sstep(0.6, 0.85, ny) * (1 - sand) * (1 - 0.8 * path) * (1 - 0.45 * forest) * sstep(WL + 0.2, WL + 0.9, h) * sstep(PLAY + 16, PLAY - 4, r) * sstep(48, 40, h);
    gr *= cover * (0.55 + 0.45 * sstep(0.3, 0.62, fbm(wx * 0.05, 3, wz * 0.05, 2)));
    hm[c * 4] = f2h(h); hm[c * 4 + 1] = f2h(HN[c * 3]); hm[c * 4 + 2] = f2h(HN[c * 3 + 2]); hm[c * 4 + 3] = f2h(gr); GR[c] = gr;
  }
  return { HT, HN, GR, gm, hm };
}
// half-res volume: r = openness (how far from rock), g = skylight coming down through rock gaps and tree crowns
function buildVolume(D, canopy) {
  const hx = NX / 2, hy = NY / 2, hz = NZ / 2, vol = new Uint8Array(hx * hy * hz * 2), S = NX * NY;
  let Lp = new Float32Array(hx * hz).fill(1), Ln = new Float32Array(hx * hz); const tmp = new Float32Array(hx * hz);
  for (let y = hy - 1; y >= 0; y--) {
    for (let z = 0; z < hz; z++) for (let x = 0; x < hx; x++) { const i = x + hx * z; tmp[i] = (Lp[x > 0 ? i - 1 : i] + 2 * Lp[i] + Lp[x < hx - 1 ? i + 1 : i]) * 0.25; }
    for (let z = 0; z < hz; z++) for (let x = 0; x < hx; x++) {
      const i = x + hx * z, b = (tmp[z > 0 ? i - hx : i] + 2 * tmp[i] + tmp[z < hz - 1 ? i + hx : i]) * 0.25;
      const g0 = x * 2 + NX * (y * 2 + NY * z * 2);
      const d = (D[g0] + D[g0 + 1] + D[g0 + NX] + D[g0 + NX + 1] + D[g0 + S] + D[g0 + S + 1] + D[g0 + S + NX] + D[g0 + S + NX + 1]) / 256;
      const o = x + hx * (y + hy * z);
      Ln[i] = b * clamp(0.5 - d / 1.5, 0, 1) * (1 - min(canopy[o], 0.7));
      vol[o * 2] = clamp(0.5 - d / 8, 0, 1) * 255; vol[o * 2 + 1] = min(1, b) * 255;
    }
    const t = Lp; Lp = Ln; Ln = t;
  }
  return vol;
}

// ---------------------------------------------------------------- meshes
// mesh ids: 0-2 rocks, 3-5 boulders, 6 pebble, 7-9 far boulders, 10-12 oak, 13-15 birch, 16-18 pine, 19-21 blossom,
// 22 the great tree, 23-24 logs, 25 mushroom cap, 26 mushroom stem, 27 lily pad, 28 standing stone, 29 fish, 30 slime, 31 orb,
// 32 bird, 33 stone golem, 34 frog
const M_OAK = 10, M_BIRCH = 13, M_PINE = 16, M_BLOSSOM = 19, M_GREAT = 22, M_LOG = 23, M_CAP = 25, M_STEM = 26, M_PAD = 27, M_STONE = 28, M_FISH = 29, M_SLIME = 30, M_ORB = 31, M_CRIT = 32;
function meshChunk(sd, sub = 2, det = sub > 2) {
  if (LV > 1 && sub > 1) sub--; // Low: a quarter of the triangles
  rseed(100 + sd);
  const pl = []; for (let i = 0; i < 4; i++) { const q = qRand(); pl.push([q[0], q[1], q[2], rr(0.8, 0.98)]); const l = hypot(q[0], q[1], q[2]) || 1; pl[i][0] /= l; pl[i][1] /= l; pl[i][2] /= l; }
  return icosphere(sub, (x, y, z) => {
    const r = 1 + (fbm(x * 1.6 + sd, y * 1.6, z * 1.6, 2) - 0.5) * 0.9 + (det ? (fbm(x * 4 + sd, y * 4, z * 4, 2) - 0.5) * 0.25 : 0);
    let px = x * r, py = y * r * 0.8, pz = z * r;
    for (const p of pl) { const d = px * p[0] + py * p[1] + pz * p[2] - p[3]; if (d > 0) { px -= p[0] * d; py -= p[1] * d; pz -= p[2] * d; } }
    return [px, py, pz];
  });
}
function meshLathe(prof, seg, lump, ribs = 0) {
  const m = new Mesh(), rings = [];
  for (const [r, h, ao] of prof) { const ring = []; for (let s = 0; s < seg; s++) { const a = s / seg * TAU, rl = r * (1 + lump * (fbm(cos(a) * 1.5 + h * 2, h * 3, sin(a) * 1.5, 2) - 0.5) + 0.07 * cos(ribs * a + h * 1.5)); ring.push(m.v(cos(a) * rl, h, sin(a) * rl, ao)); } rings.push(ring); }
  for (let k = 0; k < rings.length - 1; k++) for (let s = 0; s < seg; s++) { const s2 = (s + 1) % seg; m.quad(rings[k][s], rings[k + 1][s], rings[k + 1][s2], rings[k][s2]); }
  return m;
}
function meshFish() {
  const m = new Mesh();
  const X = [0.5, 0.3, 0.05, -0.22, -0.34], H = [0.01, 0.13, 0.17, 0.09, 0.035], Wd = [0.01, 0.05, 0.065, 0.03, 0.012], rings = [];
  for (let i = 0; i < 5; i++) { const r = []; for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; r.push(m.v(X[i], sin(a) * H[i], cos(a) * Wd[i])); } rings.push(r); }
  for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) { const k2 = (k + 1) % 6; m.quad(rings[i][k], rings[i + 1][k], rings[i + 1][k2], rings[i][k2]); }
  const a = m.v(-0.33, 0, 0), b = m.v(-0.56, 0.2, 0), c = m.v(-0.47, 0, 0), d = m.v(-0.56, -0.2, 0);
  m.tri(a, b, c); m.tri(a, c, d);
  return m;
}
const nrm3 = (v) => { const l = hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
// A tree: bark tubes, leaves (12 numbers each, local) and collision capsules (a, b, radius).
// kind 0 oak, 1 birch, 2 pine, 3 blossom, 4 the great tree
function makeTree(kind, seed) {
  rseed(300 + kind * 31 + seed * 7);
  const m = new Mesh(), L = [], C = [], big = kind === 4, S = big ? 3.3 : 1;
  const leafT = [0, 1, 2, 3, 0][kind];
  const cluster = (c, rc, n, l0, l1) => {
    for (let i = 0; i < n; i++) {
      const u = nrm3([rr(-1, 1), rr(-0.55, 1), rr(-1, 1)]), r = rc * (0.4 + 0.6 * Math.cbrt(rnd()));
      const x = c[0] + u[0] * r, y = c[1] + u[1] * r * 0.8, z = c[2] + u[2] * r, len = rr(l0, l1);
      L.push(x, y, z, len, atan2(u[2], u[0]) + rr(-0.9, 0.9), rr(0.5, 2), len * rr(0.42, 0.58), y, kind === 0 && seed === 2 && rnd() < 0.5 ? 4 : leafT, rnd(), rnd(), rr(0.3, 0.7));
    }
  };
  const tube = (pts, r0, r1, sides) => m.tube(pts, (k) => mix(r0, r1, k / (pts.length - 1)), sides, true, (k) => 0.45 + 0.55 * k / (pts.length - 1));
  if (kind === 2) { // pine: straight trunk, whorls of drooping branches, needle tufts
    const H = rr(9, 12.5), r0 = rr(0.26, 0.34);
    tube([[0, -0.6, 0], [0, H * 0.5, 0], [0, H, 0]], r0, 0.03, 8);
    C.push([0, 0, 0, 0, H * 0.75, 0, r0]);
    for (let y = 2.2; y < H - 0.4; y += rr(0.75, 1.05)) {
      const f = 1 - y / H, n = 5 + (rnd() * 3 | 0), bl = 0.5 + 3.1 * f;
      for (let i = 0; i < n; i++) {
        const a = (i + rnd() * 0.6) / n * TAU, dx = cos(a), dz = sin(a), dy = -0.22 - rnd() * 0.25;
        tube([[0, y, 0], [dx * bl * 0.5, y + dy * bl * 0.4, dz * bl * 0.5], [dx * bl, y + dy * bl, dz * bl]], 0.06, 0.015, 4);
        for (let j = bl * 32 | 0; j > 0; j--) {
          const t = sqrt(rnd()), px = dx * bl * t + rr(-0.18, 0.18), py = y + dy * bl * t + rr(-0.12, 0.18), pz = dz * bl * t + rr(-0.18, 0.18);
          L.push(px, py, pz, rr(0.32, 0.5), a + rr(-1.2, 1.2), rr(0.7, 1.8), rr(0.11, 0.15), py, 2, rnd(), rnd(), rr(0.4, 0.6));
        }
      }
    }
    cluster([0, H - 0.2, 0], 0.5, 40, 0.3, 0.45);
  } else if (kind === 1) { // birch: tall pale trunk, small branches with small leaves on the upper half
    const H = rr(8, 10.5), r0 = rr(0.15, 0.2), bend = rr(-0.4, 0.4);
    tube([[0, -0.5, 0], [bend * 0.3, H * 0.35, 0], [bend, H * 0.7, bend * 0.4], [bend * 0.8, H, bend * 0.5]], r0, 0.04, 8);
    C.push([0, 0, 0, bend, H * 0.7, bend * 0.4, r0]);
    for (let i = 0; i < 11; i++) {
      const y = H * rr(0.42, 0.95), a = rnd() * TAU, bl = rr(0.9, 2.2) * (1.15 - y / H), ox = bend * y / H;
      const e = [ox + cos(a) * bl, y + rr(0.4, 1.1) * bl, sin(a) * bl];
      tube([[ox, y, 0], e], 0.05, 0.015, 4);
      cluster(e, rr(0.8, 1.2), 85, 0.13, 0.21);
    }
    cluster([bend * 0.8, H, bend * 0.5], 1.1, 120, 0.13, 0.21);
  } else { // oak / blossom / the great tree: a short trunk that forks into a wide crown
    const tH = rr(2.2, 3.1) * S, r0 = rr(0.3, 0.4) * S, lx = rr(-0.2, 0.2) * S, lz = rr(-0.2, 0.2) * S, top = [lx, tH, lz];
    tube([[0, -0.6, 0], [lx * 0.3, tH * 0.45, lz * 0.3], top], r0 * 1.15, r0 * 0.8, big ? 14 : 10);
    C.push([0, 0, 0, lx, tH, lz, r0]);
    const branch = (p, d, len, rad, depth) => {
      const pts = [p]; let q = p, dir = d;
      for (let i = 0; i < 3; i++) { dir = nrm3([dir[0] + rr(-0.25, 0.25), dir[1] + rr(-0.05, 0.22), dir[2] + rr(-0.25, 0.25)]); q = [q[0] + dir[0] * len / 3, q[1] + dir[1] * len / 3, q[2] + dir[2] * len / 3]; pts.push(q); }
      tube(pts, rad, rad * 0.62, depth > 1 ? 7 : 5);
      if (rad > 0.11 * S) C.push([...p, ...q, rad * 0.85]);
      if (depth === 0) { cluster(q, rr(1.15, 1.6) * (big ? 2.1 : 1), big ? 340 : 105, 0.3 * S ** 0.4, 0.46 * S ** 0.4); return; }
      const n = 2 + (rnd() < 0.5);
      for (let i = 0; i < n; i++) { const a = rnd() * TAU; branch(q, nrm3([dir[0] + cos(a) * 0.75, dir[1] + 0.15, dir[2] + sin(a) * 0.75]), len * 0.7, rad * 0.62, depth - 1); }
    };
    const nb = big ? 6 : 3 + (rnd() * 2 | 0);
    for (let i = 0; i < nb; i++) { const a = (i + rr(-0.3, 0.3)) / nb * TAU; branch(top, nrm3([cos(a) * 0.8, 0.75, sin(a) * 0.8]), rr(2.1, 2.8) * S, r0 * 0.62, big ? 3 : 2); }
  }
  // the crown as one sphere: birds can land on it
  let cx = 0, cy = 0, cz = 0, r2 = 0; const n = L.length / 12;
  for (let i = 0; i < L.length; i += 12) { cx += L[i] / n; cy += L[i + 1] / n; cz += L[i + 2] / n; }
  for (let i = 0; i < L.length; i += 12) r2 += ((L[i] - cx) ** 2 + (L[i + 1] - cy) ** 2 + (L[i + 2] - cz) ** 2) / n;
  return { m, L, C, crown: [cx, cy, cz, sqrt(r2) * 0.9] };
}
// creatures: parts tagged with a part id in the vertex aux (id / 16), animated by SH_CRIT. Bodies are icospheres shrunk
// onto smooth unions of ellipsoids (wrap), limbs are tubes. Parts: 0 body, 1 / 2 wings or front legs, 3 / 4 legs or
// thighs, 5 eyes, 7 beak, 8 tongue, 9 tail, 10 tongue tip, 11 / 12 shins, 13 / 14 hind feet (the first of each pair on
// the right, -x). Forward is +z, up +y, sizes in metres. The eye centres (+x side) are shared with SH_CRIT.
const EYE_B = [0.07, 0.19, 0.2], EYE_F = [0.1, 0.082, 0.186], EYE_G = [0.17, 0.1, 0.45];
const blob = (M, sub, sx, sy, sz, ox, oy, oz, pt, fn) => {
  const ico = icosphere(sub, fn), base = M.p.length / 3;
  for (let i = 0; i < ico.p.length; i += 3) M.v(ico.p[i] * sx + ox, ico.p[i + 1] * sy + oy, ico.p[i + 2] * sz + oz, pt / 16);
  for (const k of ico.i) M.i.push(k + base);
};
const lumpy = (s) => (x, y, z) => { const r = 1 + (fbm(x * 1.7 + s, y * 1.7, z * 1.7, 2) - 0.5) * 0.45; return [x * r, y * r, z * r]; };
// an ellipsoid's distance bound (< 0 inside), a capsule's distance, and their smooth union
const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => { const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz, k0 = hypot(px, py, pz), k1 = hypot(px / rx, py / ry, pz / rz); return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -min(rx, ry, rz); };
const capsl = (x, y, z, ax, ay, az, bx, by, bz, r) => { const ux = bx - ax, uy = by - ay, uz = bz - az, t = clamp(((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1); return hypot(x - ax - ux * t, y - ay - uy * t, z - az - uz * t) - r; };
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k / 4; };
// an icosphere (stretched by st) pushed out from c along each ray to where f turns positive; xf places the result
const wrap = (M, sub, c, st, f, pt, xf) => {
  const ico = icosphere(sub), base = M.p.length / 3;
  for (let i = 0; i < ico.p.length; i += 3) {
    let dx = ico.p[i] * st[0], dy = ico.p[i + 1] * st[1], dz = ico.p[i + 2] * st[2], lo = 0, hi = 1;
    const l = hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (f(c[0] + dx * m, c[1] + dy * m, c[2] + dz * m) < 0) lo = m; else hi = m; }
    const q = [c[0] + dx * lo, c[1] + dy * lo, c[2] + dz * lo], w = xf ? xf(q[0], q[1], q[2]) : q;
    M.v(w[0], w[1], w[2], pt / 16);
  }
  for (const k of ico.i) M.i.push(k + base);
};
function meshBird() { // a songbird: body and head in one, tilted head up; wings (made spread, folded by SH_CRIT), a tail fan, thin legs
  const M = new Mesh(), S = LV > 1 ? 2 : 3, a = (p) => () => p / 16, ct = cos(-0.3), st = sin(-0.3);
  const tilt = (x, y, z) => [x, y * ct - z * st, y * st + z * ct];
  const body = (x, y, z) => {
    let d = smin(ell(x, y, z, 0, 0, 0, 0.15, 0.145, 0.23), ell(x, y, z, 0, -0.035, 0.03, 0.14, 0.13, 0.17), 0.05);
    d = smin(d, ell(x, y, z, 0, 0.1, 0.2, 0.1, 0.098, 0.105), 0.07);
    return smin(d, ell(x, y, z, 0, 0, -0.18, 0.1, 0.085, 0.12), 0.05);
  };
  wrap(M, S + 1, [0, 0.02, 0.02], [0.16, 0.16, 0.3], body, 0, tilt);
  wrap(M, S, [0, 0.005, -0.36], [0.08, 0.02, 0.16], (x, y, z) => ell(x / (1 + 1.3 * clamp((-0.3 - z) / 0.2, 0, 1)), y, z, 0, 0.005, -0.37, 0.05, 0.011, 0.15), 9, tilt);
  M.tube([[0, 0.172, 0.25], [0, 0.163, 0.335]], (k) => 0.021 * (1 - k * 0.9), 6, true, a(7));
  for (const s of [-1, 1]) {
    blob(M, 1, 0.021, 0.021, 0.021, s * EYE_B[0], EYE_B[1], EYE_B[2], 5);
    const px = s * 0.15, py = 0.08, pz = 0.06; // the shoulder, the wing's pivot in SH_CRIT
    // cambered: the trailing edge curls up, which folded is towards the body, so the wing hugs the flank
    const wing = (x, y0, z) => { const y = y0 - 1.2 * max(0, pz - z) ** 2; return smin(smin(ell(x, y, z, px + s * 0.17, py, pz - 0.07, 0.19, 0.012, 0.08), ell(x, y, z, px + s * 0.34, py, pz - 0.11, 0.1, 0.009, 0.045), 0.03), capsl(x, y, z, px, py, pz, px + s * 0.3, py, pz - 0.05, 0.016), 0.02); };
    wrap(M, S, [px + s * 0.17, py, pz - 0.06], [0.22, 0.02, 0.1], wing, s < 0 ? 1 : 2);
    const fx = s * 0.05, fy = -0.262, fz = 0.04;
    M.tube([[s * 0.045, -0.11, 0.025], [fx, fy, fz]], (k) => 0.012 - k * 0.003, 5, true, a(s < 0 ? 3 : 4));
    for (const [tx, tz] of [[0.03, 0.06], [0, 0.07], [-0.03, 0.06], [0, -0.05]]) M.tube([[fx, fy, fz], [fx + s * tx, fy - 0.008, fz + tz]], 0.0065, 4, true, a(s < 0 ? 3 : 4));
  }
  return M;
}
function meshGolem() { // a stone golem: a boulder with fists, feet and glowing eyes
  const M = new Mesh();
  blob(M, LV > 1 ? 2 : 3, 0.5, 0.46, 0.48, 0, 0, 0, 0, lumpy(3));
  for (const s of [-1, 1]) {
    blob(M, 1, 0.075, 0.075, 0.05, s * EYE_G[0], EYE_G[1], EYE_G[2], 5);
    blob(M, 2, 0.17, 0.15, 0.17, s * 0.52, -0.08, 0.04, s < 0 ? 1 : 2, lumpy(7 + s));
    blob(M, 2, 0.19, 0.11, 0.24, s * 0.24, -0.47, 0.05, s < 0 ? 3 : 4, lumpy(11 + s));
  }
  return M;
}
function meshFrog() { // a common frog sitting: hips up, a blunt snout, eyes raised on top, hind legs folded (SH_CRIT unfolds them)
  const M = new Mesh(), S = LV > 1 ? 2 : 3, a = (p) => () => p / 16;
  const body = (x, y, z) => {
    const ty = y - 0.015, tz = z + 0.06; // the trunk slopes down to the front
    let d = smin(ell(x, ty * 0.98 + tz * 0.2, tz * 0.98 - ty * 0.2, 0, 0, 0, 0.18, 0.11, 0.23), ell(x, y, z, 0, 0.055, -0.19, 0.13, 0.085, 0.1), 0.06);
    d = smin(d, ell(x, y, z, 0, -0.005, 0.15, 0.16, 0.085, 0.15), 0.06);
    d = smin(d, ell(x, y, z, 0, -0.025, 0.26, 0.095, 0.055, 0.075), 0.04);
    d = smin(d, ell(x, y, z, 0, -0.06, 0.14, 0.13, 0.055, 0.1), 0.04);
    for (const s of [-1, 1]) d = smin(d, ell(x, y, z, s * 0.085, 0.06, 0.17, 0.05, 0.05, 0.05), 0.035);
    return d;
  };
  wrap(M, S + 1, [0, 0, 0.02], [0.2, 0.11, 0.32], body, 0);
  for (const s of [-1, 1]) {
    blob(M, 2, 0.044, 0.044, 0.044, s * EYE_F[0], EYE_F[1], EYE_F[2], 5);
    // front legs with four toes
    M.tube([[s * 0.11, -0.04, 0.1], [s * 0.155, -0.1, 0.125], [s * 0.145, -0.165, 0.18]], (k) => 0.028 - k * 0.005, 6, true, a(s < 0 ? 1 : 2));
    for (const [tx, tz] of [[0.035, 0.03], [0.012, 0.05], [-0.012, 0.05], [-0.03, 0.035]]) M.tube([[s * 0.145, -0.17, 0.18], [s * (0.145 + tx), -0.182, 0.18 + tz]], 0.008, 4, true, a(s < 0 ? 1 : 2));
    // hind legs in a Z: thigh, shin, foot with a web and five toes; hip, knee and ankle are the joints in SH_CRIT
    const hip = [s * 0.13, -0.01, -0.17], kn = [s * 0.24, -0.1, 0.03], an = [s * 0.2, -0.15, -0.2], ft = [s * 0.23, -0.175, -0.02];
    M.tube([hip, [s * 0.2, -0.05, -0.07], kn], (k) => 0.058 - k * 0.009, 8, true, a(s < 0 ? 3 : 4));
    M.tube([kn, an], (k) => 0.04 - k * 0.013, 7, true, a(s < 0 ? 11 : 12));
    M.tube([an, ft], (k) => 0.024 - k * 0.006, 6, true, a(s < 0 ? 13 : 14));
    blob(M, 1, 0.048, 0.006, 0.06, s * 0.245, -0.18, 0.035, s < 0 ? 13 : 14);
    for (const [tx, tz] of [[0.06, 0.05], [0.035, 0.09], [0.005, 0.1], [-0.025, 0.085], [-0.045, 0.05]]) M.tube([ft, [ft[0] + s * tx, -0.183, ft[2] + tz]], 0.0075, 4, true, a(s < 0 ? 13 : 14));
  }
  M.tube([[0, -0.035, 0.3], [0, -0.035, 1.3]], 0.022, 6, false, a(8));
  blob(M, 1, 0.04, 0.03, 0.04, 0, -0.035, 1.3, 10);
  return M;
}
function meshLog(len) {
  rseed(400 + len);
  const m = new Mesh(), pts = [];
  for (let i = 0; i <= 6; i++) pts.push([(i / 6 - 0.5) * len, sin(i * 1.3) * 0.04, cos(i * 0.9) * 0.05]);
  const n0 = m.p.length / 3;
  m.tube(pts, (k) => 0.5 * (1 - 0.12 * k / 6), 10, true, () => 0.8);
  const c = m.v(pts[0][0] - 0.02, 0, 0, 0.3); // cap at the start (the tube caps its end)
  for (let s = 0; s < 10; s++) m.tri(n0 + (s + 1) % 10, n0 + s, c);
  for (let i = 0; i < 3; i++) { const x = rr(-0.35, 0.35) * len, a = rnd() * TAU; m.tube([[x, cos(a) * 0.4, sin(a) * 0.4], [x + rr(-0.3, 0.3), cos(a) * 1.1, sin(a) * 1.1]], (k) => 0.12 * (1 - k * 0.6), 5, true); }
  return m;
}
function meshPad() {
  const m = new Mesh(), c = m.v(0, 0.02, 0, 1), rim = [];
  for (let s = 0; s <= 20; s++) { const a = 0.32 + s / 20 * (TAU - 0.64); rim.push(m.v(cos(a), 0, sin(a), 0.7)); }
  for (let s = 0; s < 20; s++) m.tri(c, rim[s + 1], rim[s]);
  return m;
}
function meshStone() {
  rseed(450);
  return icosphere(LV > 1 ? 1 : 2, (x, y, z) => { const n = 1 + (fbm(x * 2 + 3, y * 2, z * 2, 2) - 0.5) * 0.35; return [x * 0.55 * n, y * 1.35 + 1.2, z * 0.32 * n]; });
}
function buildMeshes() {
  const ms = [meshChunk(3), meshChunk(11), meshChunk(29), meshChunk(5, 3), meshChunk(17, 3), meshChunk(41, 3), meshChunk(9, 1), meshChunk(5, 2, 1), meshChunk(17, 2, 1), meshChunk(41, 2, 1)].map((m) => m.build());
  const trees = [];
  for (const k of [0, 1, 2, 3]) for (let v = 0; v < 3; v++) { const t = makeTree(k, v); trees.push(t); ms.push(t.m.build()); }
  const great = makeTree(4, 0); trees.push(great); ms.push(great.m.build());
  ms.push(meshLog(5).build(), meshLog(3.5).build());
  ms.push(meshLathe([[0.001, 0.62, 1], [0.35, 0.6, 1], [0.66, 0.5, 1], [0.9, 0.32, 1], [1, 0.14, 0.95], [0.98, 0.04, 0.6], [0.8, 0, 0.3], [0.45, 0.03, 0.15], [0.12, 0.06, 0.1]], 24, 0.08).build());
  ms.push(meshLathe([[0.17, -0.1, 0.3], [0.14, 0.3, 0.6], [0.12, 0.7, 0.8], [0.14, 1.02, 1]], 12, 0.15).build());
  ms.push(meshPad().build(), meshStone().build(), meshFish().build(), icosphere(LV > 1 ? 3 : 4).build(), icosphere(2).build());
  ms.push(meshBird().build(), meshGolem().build(), meshFrog().build());
  return { ms, trees };
}

// ---------------------------------------------------------------- everything placed on the terrain
function makeWorld(D, maps, trees) {
  const { HT, HN, gm } = maps, nCells = CELLS * CELLS;
  const cellOf = (x, z) => clamp(floor((x - OX) / CELLW), 0, CELLS - 1) + CELLS * clamp(floor((z - OZ) / CELLW), 0, CELLS - 1);
  const gi = (x, z) => clamp(round((x - OX) / VS), 0, NX - 1) + NX * clamp(round((z - OZ) / VS), 0, NZ - 1);
  const ground = (x, z) => { // bilinear top height
    const fx = clamp((x - OX) / VS, 0, NX - 1.001), fz = clamp((z - OZ) / VS, 0, NZ - 1.001), ix = fx | 0, iz = fz | 0, u = fx - ix, v = fz - iz, i = ix + NX * iz;
    return mix(mix(HT[i], HT[i + 1], u), mix(HT[i + NX], HT[i + NX + 1], u), v);
  };
  const ny = (x, z) => HN[gi(x, z) * 3 + 1];
  const props = Array.from({ length: 32 }, () => Array.from({ length: nCells }, () => [])), ext = new Float32Array(32).fill(3);
  // instance: x, y, z, scale, quaternion, material, seed, texture scale, bob
  const prop = (mesh, x, y, z, sc, q, mat, seed = rnd(), ts = 1, bob = 0) => props[mesh][cellOf(x, z)].push(x, y, z, sc, q[0], q[1], q[2], q[3], mat, seed, ts, bob);
  const leaves = Array.from({ length: nCells }, () => []);
  let nth = 0;
  // Medium and Low keep every 2nd / 4th leaf, made wider
  const leaf = (x, y, z, len, yaw, tilt, wid, hA, type, s1, s2, bend) => { if (!(nth++ % THIN)) leaves[cellOf(x, z)].push(x, y, z, len, yaw, tilt, wid * (1 + LV * 0.4), hA, type, s1, s2, bend); };
  const hx = NX / 2, hy = NY / 2, canopy = new Float32Array(hx * hy * (NZ / 2));
  const shade = (x, y, z, k) => { const a = round((x - OX) / VS / 2), b = floor((y - OY) / VS / 2), c = round((z - OZ) / VS / 2); if (a > 0 && a < hx && b >= 0 && b < hy && c > 0 && c < NZ / 2) canopy[a + hx * (b + hy * c)] += k; };
  const COL = []; // colliders: ax, ay, az, bx, by, bz, radius, flags (1 bounce, 2 only from above)
  const col = (a, b, r, f = 0) => COL.push(a[0], a[1], a[2], b[0], b[1], b[2], r, f);
  const spawnFree = (x, z, r) => hypot(x - SPAWN[0], z - SPAWN[1]) > r && !MAP_ARENAS.some(([a, b, d]) => hypot(x - a, z - b) < d);
  const onLand = (x, z, minNy = 0.8) => { const c = gi(x, z); return hypot(x, z) < PLAY - 4 && HT[c] > WL + 0.8 && HN[c * 3 + 1] > minNy && gm[c * 4] < 70 && gm[c * 4 + 3] < 90; };

  // --- trees
  const placed = [];
  const tree = (x, z, kind, gap, sc = rr(0.85, 1.2), force = false, y0 = null) => {
    if (!force && (!onLand(x, z, 0.86) || !spawnFree(x, z, 16))) return false;
    for (const t of placed) if (hypot(t[0] - x, t[1] - z) < gap * (t[2] === 4 ? 3 : 1)) return false;
    placed.push([x, z, kind]);
    const v = kind === 4 ? 12 : kind * 3 + (rnd() * 3 | 0), T = trees[v], y = (y0 ?? ground(x, z)) - 0.15, yaw = rnd() * TAU, q = qAxis(0, 1, 0, yaw), cy = cos(yaw), sy = sin(yaw);
    const rot = (lx, ly, lz) => [x + (lx * cy + lz * sy) * sc, y + ly * sc, z + (-lx * sy + lz * cy) * sc];
    prop(M_OAK + v, x, y, z, sc, q, kind === 1 ? 3 : 2);
    ext[M_OAK + v] = max(ext[M_OAK + v], 14 * sc * (kind === 4 ? 3 : 1));
    const L = T.L;
    for (let i = 0; i < L.length; i += 12) {
      const p = rot(L[i], L[i + 1], L[i + 2]);
      leaf(p[0], p[1], p[2], L[i + 3] * sc, L[i + 4] - yaw, L[i + 5], L[i + 6] * sc, L[i + 7] * sc, L[i + 8], L[i + 9], L[i + 10], L[i + 11]);
      if (!(i % 48)) shade(p[0], p[1], p[2], 0.05 * THIN);
    }
    for (let i = 0; i < T.C.length; i++) { const c = T.C[i]; col(rot(c[0], c[1], c[2]), rot(c[3], c[4], c[5]), c[6] * sc); }
    const cw = rot(T.crown[0], T.crown[1], T.crown[2]); col(cw, cw, T.crown[3] * sc, 4); crowns.push([cw[0], cw[1] + T.crown[3] * sc, cw[2]]);
    return true;
  };
  const crowns = []; // tree tops where birds perch: x, top y, z
  rseed(20);
  if (MAP_ID === 'vale') tree(-78, 22, 4, 10, 1, true);
  for (let i = 0; i < 9000; i++) {
    const z0 = FOREST[i % FOREST.length], a = rnd() * TAU, r = sqrt(rnd()) * z0[2], x = z0[0] + cos(a) * r, z = z0[1] + sin(a) * r;
    if (rnd() < forestAt(x, z) * 0.8) tree(x, z, rnd() < (MAP_ID === 'snow' ? 0.93 : 0.55) ? 2 : 0, 6.5);
  }
  for (let i = 0; BIRCH.length && i < 600; i++) { const z0 = BIRCH[i % BIRCH.length], a = rnd() * TAU, r = sqrt(rnd()) * z0[2]; tree(z0[0] + cos(a) * r, z0[1] + sin(a) * r, 1, 4.5); }
  for (let i = 0; BLOSSOM.length && i < 300; i++) { const z0 = BLOSSOM[i % BLOSSOM.length], a = rnd() * TAU, r = sqrt(rnd()) * z0[2]; tree(z0[0] + cos(a) * r, z0[1] + sin(a) * r, 3, 7.5); }
  for (let i = 0; i < 500; i++) { const a = rnd() * TAU, r = sqrt(rnd()) * PLAY; if (fbm(cos(a) * r * 0.02, 11, sin(a) * r * 0.02, 2) > 0.58) tree(cos(a) * r, sin(a) * r, rnd() < 0.7 ? 0 : rnd() < 0.5 ? 3 : 2, 15); }

  // --- bushes and ferns
  rseed(21);
  for (let i = 0; i < 5000; i++) {
    const a = rnd() * TAU, r = sqrt(rnd()) * PLAY, x = cos(a) * r, z = sin(a) * r;
    if (!onLand(x, z, 0.75) || !spawnFree(x, z, 6) || rnd() > 0.08 + forestAt(x, z) * 0.5) continue;
    const y = ground(x, z), big = rr(0.7, 1.3), fern = forestAt(x, z) > 0.4 && rnd() < 0.5;
    for (let j = fern ? 14 : 150 * big | 0; j > 0; j--) {
      if (fern) { leaf(x, y - 0.05, z, rr(0.7, 1.2) * big, rnd() * TAU, rr(0.7, 1.25), rr(0.2, 0.28), 0.3, 10, rnd(), rnd(), rr(0.65, 0.85)); continue; }
      const u = nrm3([rr(-1, 1), rr(0, 1), rr(-1, 1)]), rad = big * 0.85 * (0.35 + 0.65 * Math.cbrt(rnd()));
      leaf(x + u[0] * rad, y + 0.25 + u[1] * rad * 0.75, z + u[2] * rad, rr(0.2, 0.32), atan2(u[2], u[0]) + rr(-1, 1), rr(0.4, 1.8), rr(0.12, 0.18), 0.5, 5, rnd(), rnd(), rr(0.3, 0.6));
    }
  }

  // --- rocks
  rseed(22);
  for (let i = 0; i < 260; i++) { // boulders
    const a = rnd() * TAU, r = sqrt(rnd()) * (PLAY + 10), x = cos(a) * r, z = sin(a) * r, c = gi(x, z);
    if (HT[c] < WL - 1 || !spawnFree(x, z, 8) || (rnd() > 0.3 + forestAt(x, z) + (1 - HN[c * 3 + 1]) * 2)) continue;
    const sc = rr(0.6, 1.6) * (rnd() < 0.15 ? 1.8 : 1), y = ground(x, z) + sc * 0.15;
    prop(3 + (rnd() * 3 | 0), x, y, z, sc, qRand(), 1);
    if (hypot(x, z) < PLAY) col([x, y + sc * 0.1, z], [x, y + sc * 0.1, z], sc * 0.78);
  }
  for (let i = 0; i < 1600; i++) { // stones by cliffs and the shore
    const a = rnd() * TAU, r = sqrt(rnd()) * (PLAY + 10), x = cos(a) * r, z = sin(a) * r, c = gi(x, z), n = HN[c * 3 + 1];
    if (rnd() > (1 - n) * 3 + gm[c * 4 + 3] / 300 || !spawnFree(x, z, 4)) continue;
    const sc = rr(0.18, 0.6), q = qRand();
    prop(rnd() * 3 | 0, x, ground(x, z) + sc * 0.1, z, sc, q, 1);
  }
  for (let i = 0; i < 9000; i++) { // pebbles on paths, shores and under trees
    const a = rnd() * TAU, r = sqrt(rnd()) * PLAY, x = cos(a) * r, z = sin(a) * r, c = gi(x, z);
    if (rnd() > (gm[c * 4] + gm[c * 4 + 3]) / 255 * 0.8 + forestAt(x, z) * 0.2) continue;
    if (!(nth++ % THIN)) prop(6, x, ground(x, z), z, rr(0.05, 0.16), qRand(), 1);
  }
  ext[6] = 1;

  // --- fallen logs in the forest, giant mushrooms, standing stones
  rseed(23);
  for (let i = 0, n = 0; i < 400 && n < 16; i++) {
    const z0 = FOREST[i % FOREST.length], a = rnd() * TAU, r = sqrt(rnd()) * z0[2] * 0.8, x = z0[0] + cos(a) * r, z = z0[1] + sin(a) * r;
    if (!onLand(x, z, 0.9)) continue;
    const yaw = rnd() * TAU, sc = rr(0.9, 1.3), k = rnd() < 0.5 ? 0 : 1, half = (k ? 1.75 : 2.5) * sc, dx = cos(yaw) * half, dz = -sin(yaw) * half, y = ground(x, z) + 0.35 * sc;
    if (abs(ground(x + dx, z + dz) - ground(x - dx, z - dz)) > 1) continue;
    prop(M_LOG + k, x, y, z, sc, qAxis(0, 1, 0, yaw), 2);
    col([x - dx, y, z - dz], [x + dx, y, z + dz], 0.48 * sc); n++;
  }
  ext[M_LOG] = ext[M_LOG + 1] = 4;
  const caps = [];
  for (let i = 0; i < 900 && caps.length < 9; i++) { // giant bouncy mushrooms
    const m = MUSH[i % MUSH.length], a = rnd() * TAU, r = sqrt(rnd()) * m[2], x = m[0] + cos(a) * r, z = m[1] + sin(a) * r;
    if (!onLand(x, z, 0.7) || caps.some((c) => hypot(c[0] - x, c[1] - z) < c[2] + 2.5)) continue;
    const R = rr(1.6, 3.2), H = rr(2.5, 6) * (caps.length === 0 ? 1.6 : 1), y = ground(x, z) - 0.2, glow = rnd() < 0.35;
    prop(M_STEM, x, y, z, H, qAxis(0, 1, 0, rnd() * TAU), 5, rnd());
    prop(M_CAP, x, y + H - 0.15, z, R, qAxis(0, 1, 0, rnd() * TAU), 4, glow ? 0.9 + rnd() * 0.09 : rnd() * 0.8);
    caps.push([x, z, R]);
    col([x, y, z], [x, y + H - 0.4, z], 0.14 * H);
    const top = y + H - 0.15 + 0.6 * R, rs = R * 1.05;
    col([x, top - rs, z], [x, top - rs, z], rs, 1);
  }
  for (let i = 0; i < 400; i++) { // small mushrooms in the forest and the grove
    const z0 = i % 3 ? FOREST[i % FOREST.length] : MUSH[0], a = rnd() * TAU, r = sqrt(rnd()) * z0[2], x = z0[0] + cos(a) * r, z = z0[1] + sin(a) * r;
    if (!onLand(x, z, 0.8)) continue;
    const s = rr(0.12, 0.4), y = ground(x, z) - 0.03, glow = rnd() < 0.25;
    prop(M_STEM, x, y, z, s * 1.6, qAxis(0, 1, 0, 0), 5);
    prop(M_CAP, x, y + s * 1.5, z, s, qAxis(0, 1, 0, rnd() * TAU), 4, glow ? 0.95 : rnd() * 0.8);
  }
  ext[M_CAP] = ext[M_STEM] = 8;
  rseed(24);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU, x = STONES[0] + cos(a) * STONES[2], z = STONES[1] + sin(a) * STONES[2], sc = rr(1.1, 1.7) * (i === 0 ? 1.4 : 1), y = ground(x, z) - 0.3;
    prop(M_STONE, x, y, z, sc, qAxis(0, 1, 0, -a + rr(-0.15, 0.15)), 7);
    col([x, y, z], [x, y + 2.3 * sc, z], 0.45 * sc);
  }
  ext[M_STONE] = 6;

  // --- the lake: reeds and cattails at the shore, lily pads, fish
  rseed(25);
  for (let i = 0; i < 9000; i++) {
    const a = rnd() * TAU, r = LAKE[2] + rr(-14, 12), x = LAKE[0] + cos(a) * r, z = LAKE[1] + sin(a) * r, h = ground(x, z);
    if (h > WL + 0.4 || h < WL - 0.9 || rnd() > 0.35) continue;
    for (let j = 5 + rnd() * 9 | 0; j > 0; j--) {
      const px = x + rr(-0.5, 0.5), pz = z + rr(-0.5, 0.5), len = rr(1.1, 2.1), tilt = rr(0, 0.25), yaw = rnd() * TAU;
      leaf(px, h - 0.1, pz, len, yaw, tilt, rr(0.035, 0.055), 0.4, 6, rnd(), rnd(), rr(0.4, 0.6));
      if (rnd() < 0.35) leaf(px + sin(tilt) * cos(yaw) * len * 0.82, h - 0.1 + cos(tilt) * len * 0.82, pz + sin(tilt) * sin(yaw) * len * 0.82, 0.24, yaw, tilt, 0.07, len, 7, rnd(), rnd(), 0.3);
    }
  }
  const pads = [];
  for (let i = 0; i < 2000 && pads.length < 48; i++) {
    const a = rnd() * TAU, r = sqrt(rnd()) * LAKE[2], x = LAKE[0] + cos(a) * r, z = LAKE[1] + sin(a) * r;
    if (ground(x, z) > WL - 0.8 || pads.some((p) => hypot(p[0] - x, p[1] - z) < 1.6) || fbm(x * 0.06, 3, z * 0.06, 2) < 0.5) continue;
    const s = rr(0.5, 0.95);
    prop(M_PAD, x, WL + 0.015, z, s, qAxis(0, 1, 0, rnd() * TAU), 6, rnd(), 1, 0.012);
    if (rnd() < 0.3) for (let j = 0; j < 7; j++) leaf(x + rr(-0.05, 0.05), WL + 0.03, z + rr(-0.05, 0.05), rr(0.16, 0.24), j / 7 * TAU, rr(0.5, 0.9), 0.11, 0, 3, rnd(), 0.95, 0.75);
    pads.push([x, z, s]);
    col([x, WL + 0.03 - 4, z], [x, WL + 0.03 - 4, z], 4 + 0.0001 * s, 2);
  }
  ext[M_PAD] = 1;
  const fish = [];
  rseed(26);
  for (const s of [[-6, -1.6, -50, 9, 70, 0.3, 1], [6, -2.2, -40, 6, 50, 0.32, -1], [-18, -1.4, -60, 7, 50, 0.3, 1], [-2, -2.8, -62, 11, 60, 0.28, -1]]) {
    const sd = rnd(); for (let i = 0; i < s[4] / THIN; i++) fish.push(s[0], s[1], s[2], s[3], rnd(), s[6] * 1.9 / s[3], s[5] * 0.6, sd);
  }

  // --- the islands: grass tufts on top, roots hanging below, a tree on two of them, rocks floating around
  rseed(27);
  const islandTop = (x, z, s) => { // highest rock crossing in this column, within the island
    const ix = clamp(round((x - OX) / VS), 1, NX - 2), iz = clamp(round((z - OZ) / VS), 1, NZ - 2);
    for (let y = min(NY - 2, round((s[1] + 4 - OY) / VS)); y > round((s[1] - s[4] - 2 - OY) / VS); y--) {
      const i = ix + NX * (y + NY * iz), d = D[i], da = D[i + NX];
      if (d > 0 && da <= 0) return OY + (y + d / (d - da)) * VS;
    }
    return null;
  };
  ISL.forEach((s, k) => {
    for (let i = s[3] * s[3] * 5 | 0; i > 0; i--) {
      const a = rnd() * TAU, r = sqrt(rnd()) * s[3], x = s[0] + cos(a) * r, z = s[2] + sin(a) * r, y = islandTop(x, z, s);
      if (y === null) continue;
      for (let j = 0; j < 5; j++) leaf(x + rr(-0.3, 0.3), y - 0.05, z + rr(-0.3, 0.3), rr(0.25, 0.55), rnd() * TAU, rr(0.05, 0.6), rr(0.03, 0.05), 0.3, 8, rnd(), rnd(), rr(0.3, 0.7));
      if (r > s[3] * 0.7 && rnd() < 0.25) { // roots hanging over the edge and from below
        const yb = s[1] - s[4] * sqrt(max(1 - (r / s[3]) ** 2, 0)) * 0.7;
        for (let j = 0; j < 4; j++) leaf(x + rr(-0.4, 0.4), yb, z + rr(-0.4, 0.4), rr(1.5, 4.5), rnd() * TAU, PI - rr(0, 0.35), rr(0.04, 0.08), 0, 9, rnd(), rnd(), rr(0.3, 0.5));
      }
    }
    if (k % 2 === 0) { const y = islandTop(s[0] + 2, s[2] - 1, s); if (y !== null) tree(s[0] + 2, s[2] - 1, k ? 3 : 0, 0, 0.9, true, y); }
    for (let i = 0; i < 9; i++) { const a = rnd() * TAU, r = s[3] * rr(1.2, 1.8), sc = rr(0.3, 1.1); prop(3 + (rnd() * 3 | 0), s[0] + cos(a) * r, s[1] - rr(1, 7), s[2] + sin(a) * r, sc, qRand(), 1, rnd(), 1, rr(0.15, 0.4)); }
  });

  // --- collectible orbs: each one asks for a different move to reach
  const ph = (x, z, up = 0.9) => [x, ground(x, z) + up, z];
  const ORBS = [];
  const m0 = MESAS[0]; ORBS.push(ph((m0[0] + m0[2]) / 2, (m0[1] + m0[3]) / 2, 1.2));   // Table Rock: climb
  ORBS.push(ph(MESAS[1][0], MESAS[1][1], 1.2));                                         // the first spire's top
  for (const s of ISL) ORBS.push([s[0] - 1.5, (islandTop(s[0] - 1.5, s[2] + 1, s) || s[1]) + 1.1, s[2] + 1]); // islands
  ORBS.push(...CAVE_ORBS);
  ORBS.push(ph(LAKE[0], LAKE[1], 0.7));
  ORBS.push(ph(...ISLET, 1));
  ORBS.push(MAP_ID === 'vale' ? ph(-78, 22, 15) : ph(...REGION.sites[4]));
  for (const a of ARCHES) ORBS.push(ph(a[0], a[1], 1.2));                                 // arch tops
  const m3 = MESAS[6] || MESAS.at(-1); ORBS.push(ph((m3[0] + m3[2]) / 2, (m3[1] + m3[3]) / 2, 1.2));
  ORBS.push(ph(...MUSH[0].slice(0, 2), 1.3));
  ORBS.push(ph(STONES[0] + STONES[2], STONES[1], 4.5));                                  // the tallest standing stone
  for (const [x, z] of MAP_ORBS[MAP_ID]) if (ORBS.length < 30) ORBS.push(ph(x, z, 0.8));

  // --- other creatures: [species, x, z, y]: slimes in the meadows, birds on tree tops, golems by the rocks, frogs at the lake
  rseed(29);
  const NPCS = [];
  const far = (x, z, d) => !NPCS.some((n) => hypot(n[1] - x, n[2] - z) < d);
  for (let i = 0; i < 2000 && NPCS.length < 6; i++) {
    const a = rnd() * TAU, r = rr(10, 70), x = SPAWN[0] + cos(a) * r, z = SPAWN[1] - 30 + sin(a) * r * 1.2;
    if (onLand(x, z, 0.85) && far(x, z, 9)) NPCS.push([0, x, z]);
  }
  for (let i = 0; i < 400 && NPCS.length < 11; i++) {
    const c = crowns[rnd() * crowns.length | 0];
    if (c && hypot(c[0], c[2]) < 110 && far(c[0], c[2], 15)) NPCS.push([1, c[0], c[2], c[1] + 0.4]);
  }
  for (const [x, z] of (REGION.mesas ? [...MESAS.slice(0, 2).map(([a, b, c, d]) => [(a + c) / 2, (b + d) / 2 + 11]), [STONES[0] - 6, STONES[1] + 13]] : [[72, -40], [-104, 6], [STONES[0] - 6, STONES[1] + 13]])) { const a = rnd() * TAU; NPCS.push([2, x + cos(a) * 3, z + sin(a) * 3]); }
  for (let i = 0; i < 4000 && NPCS.length < 19; i++) {
    const a = rnd() * TAU, r = LAKE[2] + rr(-6, 8), x = LAKE[0] + cos(a) * r, z = LAKE[1] + sin(a) * r, h = ground(x, z);
    if (h > WL + 0.15 && h < WL + 1.6 && far(x, z, 8)) NPCS.push([3, x, z]);
  }
  NPCS.push(GUIDE);

  // --- packing: leaves (36 bytes: 8 floats + 4 unorm8) and props (12 floats), sorted by culling cell
  const pack = (L, step = 1, wm = 1) => {
    let n = 0; const start = new Uint32Array(nCells + 1);
    for (let c = 0; c < nCells; c++) { start[c] = n; n += Math.ceil(L[c].length / 12 / step); }
    start[nCells] = n;
    const buf = new ArrayBuffer(n * 36), f = new Float32Array(buf), u8 = new Uint8Array(buf), lo = new Float32Array(nCells).fill(1e9), hi = new Float32Array(nCells).fill(-1e9);
    let k = 0;
    for (let c = 0; c < nCells; c++) {
      const a = L[c];
      for (let i = 0; i < a.length; i += 12 * step, k++) {
        for (let j = 0; j < 8; j++) f[k * 9 + j] = a[i + j];
        f[k * 9 + 6] *= wm;
        u8[k * 36 + 32] = a[i + 8]; u8[k * 36 + 33] = a[i + 9] * 255; u8[k * 36 + 34] = a[i + 10] * 255; u8[k * 36 + 35] = a[i + 11] * 255;
        const y = a[i + 1], l = a[i + 3]; if (y - l < lo[c]) lo[c] = y - l; if (y + l > hi[c]) hi[c] = y + l;
      }
    }
    return { buf, n, start, lo, hi };
  };
  const packC = (L, e) => {
    let n = 0; const start = new Uint32Array(nCells + 1);
    for (let c = 0; c < nCells; c++) { start[c] = n; n += L[c].length / 12; }
    start[nCells] = n;
    const data = new Float32Array(n * 12), lo = new Float32Array(nCells).fill(1e9), hi = new Float32Array(nCells).fill(-1e9);
    let k = 0;
    for (let c = 0; c < nCells; c++) { const a = L[c]; for (let i = 0; i < a.length; i += 12) { for (let j = 0; j < 12; j++) data[k++] = a[i + j]; lo[c] = min(lo[c], a[i + 1] - e); hi[c] = max(hi[c], a[i + 1] + e); } }
    return { data, n, start, lo, hi };
  };
  return { props: props.map((p, i) => packC(p, ext[i])), leaves: pack(leaves), leavesF: pack(leaves, 3, 1.8), canopy, col: new Float32Array(COL), fish: new Float32Array(fish), orbs: ORBS, npcs: NPCS, crowns, ground, caps };
}
