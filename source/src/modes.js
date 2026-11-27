// ============================================================================
// a room's games (only in a build with a room server): Orb Rush, Goo Tag, Spar Tournament, Capture the Glow
// ============================================================================
// The host starts one from the room's menu. The room server keeps the game (who is gooey, the bouts, the glows, the
// scores) and sends it whole with every change ({g, ev}: see server/src/index.js). Each player's game says what
// happened to them (they touched someone, left the ring, got home with a glow), and shows the countdown, the time,
// the scores, an arrow to the goal and at the end the results. Where they're played: Goo Tag on the north meadow, the
// spar ring inside the standing stones on the east hill, Capture the Glow between the two ends of the meadows around
// the start (Sun's base west, Moon's east)
const TAG_FIELD = REGION.tag || [-10, 82, 20], SPAR_RING = REGION.stones ? [...REGION.stones.slice(0, 2), 5] : [118, 91, 5];
const GLOW_BASE = REGION.glow ? [0, ...REGION.glow.slice(0, 2)] : [0, [-40, 24], [40, 28]], GLOW_FIELD = REGION.glow?.[2] || [0, 26, 52];
const BIRD_CAP = 2.5, TEAMS = ['', 'Sun', 'Moon']; // birds fly at most this high (m) where the others have to reach them
// per game: its name, the fewest players, the rules (shown in the countdown)
const GAME_INFO = {
  rush: ['Orb Rush', 1, 'All 30 orbs are back: grab as many as you can in 5 minutes. Each one counts for you and your team.'],
  tag: ['Goo Tag', 2, "One of you is gooey: bump someone (or hit them with a golem's stone) to pass it on. No tag-backs. The least time gooey in 3 minutes wins. Birds fly low."],
  spar: ['Spar', 2, 'King of the ring, inside the standing stones: two spar, the winner stays. Three hits or a push out of the ring wins a bout. Most wins in 5 minutes.'],
  glow: ['Capture the Glow', 2, "Sun against Moon: bring the other team's glow to your base while yours is at home. Touch a carrier to make them drop it. First to 3."],
};
// room: send(event), me(), host(), who (the players), stand(id) (their creature), coop() (the shared orbs, 1 = still
// there), status(message), play() (close the menu and play), on() (in a room)
function mkModes(game, room) {
  let G = null, run = 0, runM = '', off = 0, bk = '', outSent = 0, claimT = 0, barWas = '', cnWas = '', arWas = '', rzT = 0;
  const mb = $('mb'), cn = $('cn'), cnB = cn.firstChild, cnS = cn.lastChild, ar = $('ar'), arI = ar.firstChild, arS = ar.lastChild;
  const rz = $('rz'), gd = $('gd'), gs = $('gs'), gmB = [...$('gm').querySelectorAll('[data-m]')], marks = [];
  const clock = () => Date.now() + off; // the room's time
  const me = () => room.me();
  const name = (id) => (id === me() ? 'You' : G?.nm[id]?.[0] || room.who.get(id)?.name || 'Someone');
  const team = (id) => room.who.get(id)?.team || 0;
  const mmss = (ms) => { const s = max(0, Math.ceil(ms / 1e3)); return ((s / 60) | 0) + ':' + String(s % 60).padStart(2, '0'); };
  const hits = (n) => '●'.repeat(max(0, n)) + '○'.repeat(max(0, 3 - n));
  const touching = (s, o) => hypot(s.x - o.x, s.y - o.y, s.z - o.z) < s.r + o.r + 0.25;
  const claim = () => { const t = clock(); if (t < claimT) return false; claimT = t + 400; return true; }; // one claim at a time
  const canTag = (id, t) => t - G.since >= 1e3 && !(id === G.prev && t - G.pt < 3e3); // as the room checks it
  // glowing dots around a place
  const dots = (c, r, n, col) => { for (let i = 0; i < n; i++) { const a = (i / n) * TAU, x = c[0] + cos(a) * r, z = c[1] + sin(a) * r; marks.push(x, max(game.ground(x, z), WL) + 0.3, z, col[0], col[1], col[2]); } };
  // you at the i-th of n spots on an arc around c (radius r, angles a0..a1), facing t, or away from c
  const spot = (c, r, i, n, a0, a1, t) => {
    const a = a0 + ((a1 - a0) * (i + 0.5)) / n, x = c[0] + cos(a) * r, z = c[1] + sin(a) * r, fx = t ? t[0] - x : x - c[0], fz = t ? t[1] - z : z - c[1], l = hypot(fx, fz) || 1;
    game.place(x, z, fx / l, fz / l);
  };

  // ---------------------------------------------------------------- a game starts (or you join one), and ends
  const begin = () => {
    if (run) end(1);
    run = G.n; runM = G.m; bk = ''; outSent = 0; marks.length = 0;
    const P = game.P, m = G.m, ids = [...room.who.keys()].sort((a, b) => a - b), i = max(0, ids.indexOf(me())), n = ids.length;
    game.mode = m; game.marks = marks;
    if (P.dance > 0) { P.dance = 0; if (P.partner) P.partner.dance = 0; } // whatever you were doing
    if (P.foe) { P.foe.foe = null; P.foe = null; }
    if (m === 'rush') {
      const a = new Uint8Array(game.nOrb).fill(1);
      for (const k of G.got) a[k] = 0;
      game.setOrbs(a);
      if (clock() < G.t0) spot(SPAWN, 2.5, i, n, 0, TAU);
    }
    if (m === 'tag') { dots(TAG_FIELD, TAG_FIELD[2], 48, [0.5, 1.1, 0.4]); game.zone = [...TAG_FIELD, 1]; game.cap = BIRD_CAP; spot(TAG_FIELD, 8, i, n, 0, TAU); }
    if (m === 'spar') { dots(SPAR_RING, SPAR_RING[2], 24, [1.2, 1, 0.7]); spot(SPAR_RING, 7.5, i, n, -0.7, 2.4, SPAR_RING); }
    if (m === 'glow') {
      const T = team(me()), mine = ids.filter((id) => team(id) === T);
      dots(GLOW_BASE[1], 3.5, 12, [1.3, 0.9, 0.3]); dots(GLOW_BASE[2], 3.5, 12, [0.5, 0.7, 1.4]); dots(GLOW_FIELD, GLOW_FIELD[2], 60, [0.6, 0.7, 0.6]);
      game.zone = [...GLOW_FIELD, 1];
      if (T) spot(GLOW_BASE[T], 2, max(0, mine.indexOf(me())), mine.length, 0, TAU, GLOW_BASE[3 - T]);
    }
    mb.className = 'hud on';
    game.sfx.friend();
  };
  const end = (quiet) => {
    const P = game.P;
    Object.assign(game, { mode: null, hold: 0, cap: 0, zone: null });
    marks.length = 0; game.glow(1); game.glow(2);
    P.goo = 0; for (const s of game.NET) s.goo = 0;
    if (P.foe && P.foe.net) { P.foe.foe = null; P.foe = null; }
    if (runM === 'rush') game.setOrbs(room.coop()); // the shared orbs again
    if (!quiet) results();
    run = 0; runM = ''; barWas = cnWas = arWas = '';
    mb.className = cn.className = ar.className = 'hud';
  };
  // the results: players by score (in tag the least time gooey first), and the teams' totals when there are teams
  const results = () => {
    const g = G, tag = g.m === 'tag', tt = g.m === 'glow' ? g.cap : [0, 0, 0];
    const rows = Object.keys(g.nm).map((id) => ({ id: +id, n: g.nm[id][0], t: g.nm[id][1], s: g.sc[id] || 0 }));
    if (g.m !== 'glow') for (const r of rows) tt[r.t] += r.s;
    rows.sort((a, b) => (tag ? a.s - b.s : b.s - a.s));
    const teams = !tag && (g.m === 'glow' || rows.some((r) => r.t)), unit = { rush: ' orb', spar: ' win', glow: ' capture' }[g.m];
    const top = rows[0], tie = rows.length > 1 && rows[1].s === top.s;
    rz.firstChild.textContent = GAME_INFO[g.m][0] + ': ' + (teams ? (tt[1] === tt[2] ? 'a draw, ' : (tt[1] > tt[2] ? 'Sun' : 'Moon') + ' wins ') + tt[1] + ' – ' + tt[2] : tie ? 'a tie for first!' : (top.id === me() ? 'you win!' : top.n + ' wins!'));
    rz.children[1].replaceChildren(...rows.map((r, k) => {
      const e = document.createElement('li'), b = document.createElement('i');
      e.className = 't' + r.t; e.textContent = k + 1 + '. ' + r.n + (r.id === me() ? ' (you)' : '');
      b.textContent = tag ? (r.s / 1e3).toFixed(1) + ' s gooey' : r.s + unit + (r.s === 1 ? '' : 's'); e.append(b);
      return e;
    }));
    rz.lastChild.textContent = g.ev?.stop ? 'The host stopped the game.' : g.ev?.few ? 'Too few players were left.' : '';
    rz.className = 'hud on'; clearTimeout(rzT); rzT = setTimeout(() => (rz.className = 'hud'), 12e3);
    game.sfx.friend();
  };
  rz.onpointerdown = () => (rz.className = 'hud');

  // ---------------------------------------------------------------- what happened (the room's event for the game it just sent)
  const ev = (e) => {
    const my = me(), P = game.P, k = e?.k;
    if (k === 'orb' && e.id !== my) game.orbTaken(e.i, name(e.id));
    else if (k === 'tag') {
      if (e.id === my) { // gooey now: stuck for a moment
        game.hold = max(game.hold, 1.5);
        for (let j = 0; j < 18; j++) { const a = rnd() * TAU; game.spawn(2, P.x, P.y, P.z, cos(a) * rr(1, 3), rr(2, 4.5), sin(a) * rr(1, 3), rr(0.6, 1.2), rr(0.04, 0.08), 0, 0.3, 0.9, 0.2, 0.9); }
        game.toast("You're gooey! Bump someone to pass it on.");
      } else game.toast(e.by === my ? 'Passed on! Run!' : name(e.id) + (e.by ? ' got the goo from ' + name(e.by) + '.' : ' gets the goo.'));
      game.sfx.splash(0.5);
    } else if (k === 'hit') { // spar: the room counted a blow (the one hit flies; for the others it's only the show)
      const v = e.id === my ? P : room.stand(e.id), a = e.by === my ? P : room.stand(e.by);
      if (v) game.knock(a, v, e.x, e.z);
    } else if (k === 'bout') {
      if (e.l === my) { if (!e.out && !e.time) P.dizzy = 2.5; game.toast(e.out ? 'Out of the ring: you lose the bout.' : 'You lost the bout.'); }
      else if (e.w === my) { P.glow = 1; P.smile = 1; game.toast('You won the bout!'); }
      else if (e.w) game.toast(name(e.w) + ' wins the bout' + (e.out ? ': ' + name(e.l) + ' is out of the ring!' : '!'));
      else game.toast("Time's up: a draw. " + name(G.a) + (G.a === my ? ' stay' : ' stays') + ' in the ring.');
    } else if (k === 'grab') game.toast(name(e.id) + (e.id === my ? ' have' : ' has') + ' the ' + TEAMS[e.g] + ' glow!');
    else if (k === 'drop') game.toast(name(e.id) + ' dropped the ' + TEAMS[e.g] + ' glow!');
    else if (k === 'back') game.toast('The ' + TEAMS[e.g] + ' glow is home.');
    else if (k === 'cap') { game.toast(name(e.id) + ' scored for ' + TEAMS[3 - e.g] + '!  Sun ' + G.cap[1] + ' – ' + G.cap[2] + ' Moon'); game.sfx.collect(5); }
  };
  // your blows and stones on another player's creature: a hit in your bout, the goo passed on, a glow knocked loose
  game.onHit = (v, nx, nz) => { if (run && G.m === 'spar' && v.main && v === game.P.foe && claim()) room.send({ t: 'hit', id: v.net, x: nx, z: nz }); };
  game.onStone = (o) => {
    const t = clock(), id = o.net;
    if (!run || !o.main || t < G.t0) return;
    if (G.m === 'tag' && G.it === me() && canTag(id, t) && claim()) room.send({ t: 'tag', id });
    if (G.m === 'glow') { const q = G.gl[team(me())]; if (q && q.s === 1 && q.by === id && claim()) room.send({ t: 'tag', id, x: o.x, y: o.y, z: o.z }); }
  };

  // ---------------------------------------------------------------- every frame: the rules on your side, and what the game shows
  const frame = () => {
    if (!run) return;
    const P = game.P, t = clock(), m = G.m, my = me(), T = team(my), c = G.t0 - t;
    let goal = null, bar = GAME_INFO[m][0] + '  ' + mmss(G.t1 - max(t, G.t0)), say = '';
    // the countdown (held still meanwhile), then Go!
    if (c > 0) game.hold = max(game.hold, c / 1e3);
    const cs = c > 0 ? String(Math.ceil(c / 1e3)) : c > -1e3 ? 'Go!' : '';
    if (cs !== cnWas) {
      cnWas = cs; cnB.textContent = cs; cnS.textContent = c > 0 ? GAME_INFO[m][0] + ': ' + GAME_INFO[m][2] : '';
      cn.className = cs ? 'hud on' : 'hud';
      if (cs === 'Go!') game.sfx.collect(3); else if (cs) game.sfx.note(1, 3 - +cs);
    }
    if (m === 'rush') { // the arrow: to the nearest orb still there
      let best = 1e9;
      for (let i = 0; i < game.nOrb; i++) if (game.alive[i]) { const o = i * 8, d = (game.OI[o] - P.x) ** 2 + (game.OI[o + 2] - P.z) ** 2; if (d < best) { best = d; goal = [game.OI[o], game.OI[o + 2]]; } }
      bar += ' · ' + board();
    }
    if (m === 'tag') { // the gooey one is green; if that's you, touching someone passes it on
      const it = G.it, gooey = it === my ? P : room.stand(it);
      P.goo = it === my ? 1 : 0;
      for (const s of game.NET) s.goo = s === gooey ? 1 : 0;
      if (it === my) {
        let near = 1e9;
        for (const id of room.who.keys()) {
          const s = id !== my && room.stand(id);
          if (!s) continue;
          const d = hypot(s.x - P.x, s.z - P.z);
          if (d < near) { near = d; goal = [s.x, s.z]; }
          if (t >= G.t0 && touching(P, s) && canTag(id, t) && claim()) room.send({ t: 'tag', id });
        }
      } else if (gooey) goal = [gooey.x, gooey.z];
      const goo = (G.sc[my] || 0) + (it === my ? max(0, t - max(G.since, G.t0)) : 0);
      bar += ' · ' + (it === my ? "you're gooey!" : name(it) + ' is gooey') + ' · you ' + Math.round(goo / 1e3) + ' s';
    }
    if (m === 'spar') {
      const duel = G.b && (my === G.a || my === G.b), other = my === G.a ? G.b : G.a, key = G.a + ':' + G.b + ':' + G.bt;
      if (key !== bk) { // a new bout: its two step in, facing each other
        bk = key; outSent = 0;
        if (P.foe && P.foe.net) { P.foe.foe = null; P.foe = null; }
        if (duel) { const s = my === G.a ? -1 : 1; game.place(SPAR_RING[0] + 3 * s, SPAR_RING[1], -s, 0); P.dizzy = 0; }
      }
      game.zone = duel || !G.b ? null : [SPAR_RING[0], SPAR_RING[1], SPAR_RING[2] + 1.2, -1]; // the others watch from outside
      game.cap = duel ? BIRD_CAP : 0;
      if (duel) {
        if (t < G.bt) game.hold = max(game.hold, (G.bt - t) / 1e3);
        const o = room.stand(other);
        if (o && P.foe !== o) { P.foe = o; o.foe = P; P.fightT = 1e9; P.mark = 2; P.inv = 0; }
        P.hp = my === G.a ? G.ha : G.hb;
        if (t >= G.bt && !outSent && hypot(P.x - SPAR_RING[0], P.z - SPAR_RING[1]) > SPAR_RING[2]) { outSent = 1; room.send({ t: 'out' }); }
      }
      if (hypot(P.x - SPAR_RING[0], P.z - SPAR_RING[1]) > 14) goal = SPAR_RING;
      bar += G.b ? ` · ${name(G.a)} ${hits(G.ha)}  ${hits(G.hb)} ${name(G.b)}` : ' · waiting for a challenger';
      bar += ' · you ' + (G.sc[my] || 0) + ' wins' + (!duel && G.q[0] === my ? " · you're next!" : '');
    }
    if (m === 'glow') {
      const E = 3 - T, gl = G.gl, at = [];
      for (const k of [1, 2]) { // each glow: at home, over its carrier's head, or where it was dropped
        const q = gl[k];
        let x, y, z;
        if (q.s === 0) { [x, z] = GLOW_BASE[k]; y = max(game.ground(x, z), WL) + 1.3; }
        else if (q.s === 2) { x = q.x; y = q.y + 0.5; z = q.z; }
        else { const s = q.by === my ? P : room.stand(q.by); if (s) { x = s.vcx; y = head(s) + 0.45; z = s.vcz; } }
        game.glow(k, x, y, z);
        at[k] = x === undefined ? null : [x, y, z];
      }
      const birds = [0, 0, 0]; // birds fly low, unless both teams have one
      for (const id of room.who.keys()) { const s = id === my ? P : room.stand(id); if (s && s.sp === 1) birds[team(id)] = 1; }
      game.cap = birds[1] && birds[2] ? 0 : BIRD_CAP;
      const carry = gl[E]?.s === 1 && gl[E].by === my;
      if (T && t >= G.t0) {
        if (!carry) for (const k of [E, T]) { // their glow (at home or dropped) to carry, yours (dropped) to send home
          const q = gl[k], a = at[k];
          const ok = k === E ? q.s !== 1 && !(q.s === 2 && q.by === my && t - q.t < 3e3) : q.s === 2; // (as the room checks it)
          // (one on the ground is easier to reach: whoever knocked it loose is pushed back a little by the carrier)
          if (a && ok && hypot(P.x - a[0], P.z - a[2]) < (q.s === 2 ? 1.6 : 1.2) && abs(P.y - a[1]) < 2.2 && claim()) room.send({ t: 'grab', k });
        }
        if (carry && gl[T].s === 0 && hypot(P.x - GLOW_BASE[T][0], P.z - GLOW_BASE[T][1]) < 3.5 && claim()) room.send({ t: 'cap' });
        if (gl[T].s === 1) { const s = room.stand(gl[T].by); if (s && touching(P, s) && claim()) room.send({ t: 'tag', id: gl[T].by, x: s.x, y: s.y, z: s.z }); }
      }
      const g = carry ? [GLOW_BASE[T][0], 0, GLOW_BASE[T][1]] : T && gl[T].s ? at[T] : at[E];
      if (g) goal = [g[0], g[2]];
      say = !T ? '' : carry ? `you have the ${TEAMS[E]} glow: take it home!` : gl[T].s === 1 ? name(gl[T].by) + ' has your glow!' : gl[T].s === 2 ? 'your glow is on the ground: touch it!' : '';
      bar += ` · Sun ${G.cap[1]} – ${G.cap[2]} Moon` + (say ? ' · ' + say : '');
    }
    if (bar !== barWas) mb.textContent = barWas = bar;
    // the arrow to the goal, turned the way it lies from where the camera looks
    let a = '';
    if (goal) {
      const y = game.cam.yaw, dx = goal[0] - P.x, dz = goal[1] - P.z, d = hypot(dx, dz);
      if (d > 3) { arI.style.transform = `rotate(${Math.atan2(dx * cos(y) + dz * sin(y), dx * sin(y) - dz * cos(y)).toFixed(3)}rad)`; a = (d | 0) + ' m'; }
    }
    if (a !== arWas) { arWas = a; arS.textContent = a; ar.className = a ? 'hud on' : 'hud'; }
  };
  // your score and the best other's, or the teams' totals when there are teams
  const board = () => {
    const ids = Object.keys(G.nm).map(Number), mine = G.sc[me()] || 0;
    if (ids.some((id) => G.nm[id][1])) { const tt = [0, 0, 0]; for (const id of ids) tt[G.nm[id][1]] += G.sc[id] || 0; return `Sun ${tt[1]} – ${tt[2]} Moon · you ${mine}`; }
    let b = 0;
    for (const id of ids) if (id !== me() && (G.sc[id] || 0) >= (G.sc[b] || 0)) b = id;
    return 'you ' + mine + (b ? ` · ${name(b)} ${G.sc[b] || 0}` : '');
  };

  // ---------------------------------------------------------------- the Game row in the room's menu: the host starts and stops games
  const menu = () => {
    const host = room.on() && me() === room.host(), on = !!run;
    for (const b of gmB) { b.disabled = !host; b.className = on && runM === b.dataset.m ? 'on' : ''; }
    gs.style.display = host && on ? 'flex' : 'none';
    gd.textContent = on ? GAME_INFO[runM][0] + ' is on. ' + GAME_INFO[runM][2] : host ? 'Pick a game: it starts for everyone after a 5 second countdown.' : 'The host picks the games.';
  };
  gmB.forEach((b) => {
    const [n, few, rules] = GAME_INFO[b.dataset.m];
    b.title = rules;
    b.onclick = () => {
      if (room.who.size < few) { room.status(n + ' needs ' + few + ' players.'); return; }
      room.send({ t: 'start', m: b.dataset.m }); room.play();
    };
  });
  gs.onclick = () => room.send({ t: 'stop' });

  return {
    frame, menu,
    // the game from the room ({g, ev, now}; g null when you leave the room)
    on(e) {
      if (e.now) off = e.now - Date.now();
      G = e.g || null;
      if (G && !G.end && G.n !== run) begin();
      if (run && G && G.n === run) { G.ev = e.ev; ev(e.ev); }
      if (run && (!G || G.end)) end(!G || G.n !== run);
      menu();
    },
  };
}
