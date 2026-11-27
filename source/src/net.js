// ============================================================================
// playing together: rooms of 2 to 10 players on the room server (server/), the others' creatures, quick chat
// ============================================================================
// ROOMS is the room server's address (build.mjs sets it from ROOM_SERVER; without one there is no "Play together").
// Every player sends their creature and up to 3 friends (game.rec, 36 bytes each) about 10 times a second while
// anything changes, every 2 s when nothing does. The others' creatures are stand-ins (game.NET, 4 per player) shown
// DELAY ms in the past, between the two updates around that moment, so they move smoothly. Events are JSON: welcome,
// join, leave, host, team, orb, chat, emo (a hug or a dance), game (the room's games: modes.js), err. A link with
// ?room=CODE joins that room.
const SAY = ['Hi!', 'Over here!', 'Follow me!', 'Look!', "Let's go!", 'Wait!', 'Thanks!', 'Nice!']; // the quick chat
function mkNet(game, play) {
  const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', CODE = /^[A-HJKMNP-Z2-9]{5}$/, NET = game.NET, REC = game.REC, K = game.NF + 1, HN = 8, DELAY = 150;
  // per stand-in: its last HN snapshots (the sender's time, then the creature), the next one to write, its number
  // (-1: unused) and its player. Each player has a block of 4 stand-ins
  const slot = NET.map(() => ({ h: new Float64Array(HN * K), n: 0, w: 0, key: -1, pid: 0 })), blocks = new Uint8Array(NET.length / 4);
  const who = new Map(); // everyone in the room, you too: id -> { id, name, team, b (block), off (clock), last, say, sayT }
  const out = new ArrayBuffer(6 + 4 * REC), ov = new DataView(out), cur = new Uint8Array(out), sent = new Uint8Array(out.byteLength), sv = new DataView(sent.buffer);
  let ws = null, st = 0, code = '', me = 0, host = 0, made = 0, again = 0, tries = 0, timer = 0, err = '', solo = null; // st: 0 out, 1 joining, 2 in
  let sentT = -1e9, sentN = 0, force = 0, open = 0, sel = 0, chatT = 0, coop = null; // coop: the room's shared orbs (1 = still there)
  const tg = $('tg'), nm = $('nm'), cd = $('cd'), rs = $('rs'), ro = $('ro'), rh = $('rh'), rl = $('rl'), rb = $('rb'), qc = $('qc'), cl = $('cl'), tmB = $('tm').querySelectorAll('button');
  const status = (m) => { rs.textContent = m; if (m) game.toast(m); };
  const send = (e) => { if (st === 2 && ws.readyState === 1) ws.send(JSON.stringify(e)); };
  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => ABC[b % ABC.length]).join('');
  const here = (c) => { const q = new URLSearchParams(location.search); if (c) q.set('room', c); else q.delete('room'); const s = q.toString(); return location.pathname + (s ? '?' + s : ''); };

  // ---------------------------------------------------------------- the connection
  const connect = (c, create) => {
    shut(); clearTimeout(timer); code = c; made = create; err = ''; st = 1;
    status(tries ? 'Connection lost. Joining again…' : 'Joining ' + c + '…'); show();
    const q = new URLSearchParams({ v: '3', name: nm.value.trim(), map: MAP_ID }); if (create) q.set('create', '1');
    let s;
    try { s = ws = new WebSocket(ROOMS + '/room/' + c + '?' + q); } catch { status("Can't reach the room server."); leave(1); return; }
    s.binaryType = 'arraybuffer';
    s.onmessage = (e) => {
      if (s !== ws) return;
      if (typeof e.data !== 'string') { bin(e.data); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; } // ('pong' and the like)
      if (m && typeof m === 'object') ev(m);
    };
    s.onclose = () => { if (s === ws) lost(); };
  };
  const shut = () => {
    if (ws) { const s = ws; ws = null; s.onclose = s.onmessage = null; try { s.close(1000); } catch {} }
    for (const p of who.values()) drop(p);
    who.clear();
  };
  // the connection dropped: after being in the room, join it again (1, 2, 4, 8 s apart, 8 times)
  const lost = () => {
    const back = st === 2 || tries > 0;
    ws = null;
    for (const p of who.values()) drop(p);
    who.clear();
    if (err) return; // turned away: failed() said why
    if (back && tries < 8) { st = 1; show(); timer = setTimeout(() => connect(code, 0), 1e3 * 2 ** min(3, tries++)); return; }
    status(back ? 'Lost the connection to the room.' : "Can't reach the room server."); leave(1);
  };
  const failed = (e, map) => {
    err = e;
    if (e === 'taken' && made && again++ < 3) { connect(newCode(), 1); return; } // that code is in use: another one
    if (e === 'region' && regionId(map) && map !== MAP_ID) {
      status('Loading ' + REGIONS[map].name + ' for room ' + code + '…');
      const url = new URL(here(code), location.href); url.searchParams.set('map', map);
      location.replace(url.href);
      return;
    }
    status({ notfound: 'There is no room ' + code + ' (or it has closed).', full: 'Room ' + code + ' is full: 10 players.', version: 'The room server and this game run different versions. Reload the page.', map: 'The room server does not recognize this map.' }[e] || 'Could not open a room. Try again.');
    leave(1);
  };
  // back to your own valley, with your own orbs
  const leave = (keep) => {
    clearTimeout(timer); shut(); st = 0; tries = again = 0; me = 0; chat(0);
    modes.on({ g: null });
    game.setRoom(false); if (solo) { game.setOrbs(solo); solo = null; }
    history.replaceState(null, '', here(''));
    if (!keep) status('');
    show();
  };
  const welcome = (e) => {
    st = 2; me = e.id; host = e.host; tries = again = 0; status('');
    for (const p of e.players) add(p);
    if (!solo) solo = game.orbState();
    coop = new Uint8Array(game.nOrb).fill(1); for (const i of e.orbs) if (i < coop.length) coop[i] = 0;
    game.setOrbs(coop); game.setRoom(true, me);
    history.replaceState(null, '', here(code));
    force = 1;
    game.toast(made ? 'Room ' + code + ' is open: share the code or the link' : 'You joined room ' + code);
    modes.on({ g: e.game, now: e.now }); // a game going on: you're in it
  };
  const add = (p) => who.set(p.id, { id: p.id, name: String(p.name), team: p.team | 0, b: -1, off: 0, last: 0, say: '', sayT: 0 });
  const free = (k) => { const r = slot[k]; if (r.key >= 0) { game.netOff(NET[k]); r.key = -1; } r.n = r.w = 0; };
  const drop = (p) => { if (p.b < 0) return; for (let k = p.b * 4; k < p.b * 4 + 4; k++) free(k); blocks[p.b] = 0; p.b = -1; };
  const mainOf = (p) => { if (p && p.b >= 0) for (let k = p.b * 4; k < p.b * 4 + 4; k++) if (slot[k].key >= 0 && NET[k].main) return NET[k]; return null; };
  const modes = mkModes(game, { send, me: () => me, host: () => host, who, stand: (id) => mainOf(who.get(id)), coop: () => coop, status, play, on: () => st === 2 });

  // ---------------------------------------------------------------- events
  const ev = (e) => {
    const p = who.get(e.id);
    if (e.t === 'welcome') welcome(e);
    else if (e.t === 'err') { failed(e.e, e.map); return; }
    else if (st !== 2) return;
    else if (e.t === 'join') { add(e.p); force = 1; log(e.p.name + ' joined'); }
    else if (e.t === 'leave') { if (p) { drop(p); who.delete(e.id); log(p.name + ' left'); } }
    else if (e.t === 'host') host = e.id;
    else if (e.t === 'team') { if (p) p.team = e.team | 0; }
    else if (e.t === 'orb') { coop[e.i] = 0; if (e.id !== me) game.orbTaken(e.i, p ? p.name : 'Someone'); }
    else if (e.t === 'game') modes.on(e);
    else if (e.t === 'chat') { if (p && SAY[e.k]) speak(p, e.k); }
    else if (e.t === 'emo') {
      const a = mainOf(p);
      if (!a || (e.k !== 1 && e.k !== 3)) return;
      if (e.to === me) { game.meet(e.k, a); if (e.k === 1) game.toast(p.name + ' hugs you!'); }
      else if (e.k === 1) { game.hearts(a); const b = mainOf(who.get(e.to)); if (b) game.hearts(b); }
    }
    show();
  };
  game.onTake = (i) => {
    if (st !== 2) return;
    if (game.mode !== 'rush') coop[i] = 0;
    send({ t: 'orb', i });
  };
  game.onMeet = (k, s) => send({ t: 'emo', k, to: s.net });

  // ---------------------------------------------------------------- updates in: [sender id][1][n][time u32][n creatures]
  const bin = (buf) => {
    const v = new DataView(buf), p = who.get(v.getUint8(0)), n = buf.byteLength > 2 ? v.getUint8(2) : 0;
    if (st !== 2 || !p || p.id === me || v.getUint8(1) !== 1 || n > 4 || buf.byteLength < 7 + n * REC) return;
    const t = v.getUint32(3, true), now = performance.now(), d = now - t;
    // their clock against ours: the smallest gap seen (the fastest delivery), creeping up 5 ms a second in case it drifts
    p.off = p.last ? min(d, p.off + (now - p.last) * 0.005) : d; p.last = now;
    if (p.b < 0) { p.b = blocks.indexOf(0); if (p.b < 0) return; blocks[p.b] = p.id; }
    const b0 = p.b * 4;
    let seen = 0;
    for (let i = 0; i < n; i++) {
      const o = 7 + i * REC, key = v.getUint8(o + 1);
      let k = -1;
      for (let j = b0; j < b0 + 4; j++) if (slot[j].key === key) k = j;
      for (let j = b0; j < b0 + 4 && k < 0; j++) if (slot[j].key < 0 && !(seen >> (j - b0) & 1)) k = j;
      if (k < 0 || seen >> (k - b0) & 1) continue;
      const r = slot[k], at = r.w * K;
      if (!game.snap(v, o, r.h, at + 1)) continue;
      r.h[at] = t; r.w = (r.w + 1) % HN; r.n = min(HN, r.n + 1);
      if (r.key < 0) { r.key = key; r.pid = p.id; game.netOn(NET[k], r.h, at + 1, p.id, i ? 0 : 1); } else NET[k].main = i ? 0 : 1;
      seen |= 1 << (k - b0);
    }
    for (let j = 0; j < 4; j++) if (!(seen >> j & 1)) free(b0 + j); // friends they let go
  };
  // each frame (game.update): every stand-in where its creature was DELAY ms ago
  game.remote = (dt) => {
    if (st !== 2) return;
    const now = performance.now();
    for (let k = 0; k < NET.length; k++) {
      const r = slot[k], p = r.key >= 0 && who.get(r.pid); if (!p) continue;
      const h = r.h, ts = now - p.off - DELAY;
      let a = -1, b = -1; // a: the newest snapshot at or before ts, b: the one after it
      for (let i = 1; i <= r.n; i++) { const j = ((r.w - i + HN) % HN) * K; if (h[j] <= ts) { a = j; break; } b = j; }
      if (a < 0) game.pose(NET[k], h, b + 1, -1, 0, 0, 0, dt); // not that far back yet: the oldest
      else if (b < 0) game.pose(NET[k], h, a + 1, -1, 0, 0, min(ts - h[a], 250) / 1e3, dt); // nothing newer yet: on along its velocity
      else {
        // after a pause in their updates it waits where it was until just before the next one; a jump of over 8 m
        // (back to the start, a friend catching up) is not drawn as a dash
        const ta = max(h[a], h[b] - 120), span = h[b] - ta, far = (h[a + 4] - h[b + 4]) ** 2 + (h[a + 5] - h[b + 5]) ** 2 + (h[a + 6] - h[b + 6]) ** 2 > 64;
        game.pose(NET[k], h, a + 1, b + 1, far || span <= 0 ? 1 : clamp((ts - ta) / span, 0, 1), span / 1e3, 0, dt);
      }
    }
  };

  // ---------------------------------------------------------------- your update out: [1][n][time u32][n creatures], when due:
  // 10 a second while anything changes (a move of 2 cm, anything but the velocity), else every 2 s
  const tick = () => {
    modes.frame();
    if (st !== 2 || !ws || ws.readyState !== 1) return;
    const now = performance.now(); if (now - sentT < 95) return;
    const m = game.mine(), n = m.length;
    for (let i = 0; i < n; i++) game.rec(m[i], ov, 6 + i * REC);
    let ch = force || n !== sentN || now - sentT > 2e3;
    for (let i = 0; i < n && !ch; i++) {
      const o = 6 + i * REC;
      for (let j = 0; j < REC && !ch; j++) ch = (j < 4 || j > 21) && cur[o + j] !== sent[o + j];
      for (let j = 4; j < 16 && !ch; j += 4) ch = abs(ov.getFloat32(o + j, true) - sv.getFloat32(o + j, true)) > 0.02;
    }
    if (!ch) return;
    ov.setUint8(0, 1); ov.setUint8(1, n); ov.setUint32(2, now >>> 0, true);
    ws.send(new Uint8Array(out, 0, 6 + n * REC));
    sent.set(cur); sentT = now; sentN = n; force = 0;
  };

  // ---------------------------------------------------------------- quick chat: set phrases, a bubble over the one who said it
  const log = (m) => {
    const e = document.createElement('p'); e.textContent = m; cl.append(e);
    while (cl.children.length > 5) cl.firstChild.remove();
    setTimeout(() => e.remove(), 12e3);
  };
  const speak = (p, k) => { p.say = SAY[k]; p.sayT = performance.now() + 4e3; log(p.name + ': ' + SAY[k]); };
  const say = (k) => {
    chat(0);
    const m = who.get(me), now = performance.now();
    if (!m || !SAY[k] || now - chatT < 800) return;
    chatT = now; send({ t: 'chat', k }); speak(m, k);
  };
  SAY.forEach((t, i) => {
    const b = document.createElement('button'); b.innerHTML = '<kbd>' + (i + 1) + '</kbd>'; b.append(t);
    b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); say(i); };
    qc.append(b);
  });
  const qcB = [...qc.children];
  const lit = () => qcB.forEach((b, i) => b.classList.toggle('sel', !!open && CTL > 2 && i === sel)); // a gamepad's choice
  const chat = (on) => { open = on && st === 2 ? 1 : 0; sel = 0; qc.classList.toggle('on', !!open); lit(); };
  $('tq').onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); sound(); chat(!open); };

  // ---------------------------------------------------------------- name tags and bubbles, placed each frame (overlay() in main.js)
  const nt = $('nt'), tagEls = Array.from({ length: 10 }, () => { const e = document.createElement('div'); e.innerHTML = '<i></i><b></b>'; nt.append(e); return e; });
  const tags = (focus) => {
    let i = 0;
    if (st === 2) {
      const now = performance.now(), c = game.cam;
      for (const p of who.values()) {
        const mine = p.id === me, s = mine ? game.P : mainOf(p), talk = p.sayT > now, el = tagEls[i];
        if (!el || !s || s === focus || (mine && !talk) || (!talk && (s.x - c.x) ** 2 + (s.z - c.z) ** 2 > 3600) || !place(el, s.vcx, head(s), s.vcz)) continue;
        const n = mine ? '' : p.name, t = talk ? p.say : '';
        if (el.lastChild.textContent !== n) el.lastChild.textContent = n;
        if (el.firstChild.textContent !== t) el.firstChild.textContent = t;
        el.className = 'on t' + p.team; i++;
      }
    }
    for (; i < tagEls.length; i++) tagEls[i].className = '';
  };

  // ---------------------------------------------------------------- the room in the menu
  const show = () => {
    tg.classList.toggle('in', st === 2); rh.className = st === 2 ? 'on' : '';
    $('rc').textContent = code;
    rl.textContent = st === 2 ? 'Room ' + code + ' · ' + who.size : st === 1 ? 'Joining…' : '';
    rb.textContent = st === 2 ? who.size : st === 1 ? '…' : ''; // on the Room tab
    ro.replaceChildren(...[...who.values()].map((p) => { const e = document.createElement('i'); e.className = 't' + p.team; e.textContent = (p.id === host ? '★ ' : '') + p.name + (p.id === me ? ' (you)' : ''); return e; }));
    const mt = who.get(me)?.team ?? 0;
    tmB.forEach((b, i) => (b.className = i === mt ? 'on' : ''));
    $('mk').disabled = $('jn').disabled = st === 1;
    $('mp').disabled = st !== 0;
    $('rm').textContent = st === 2 ? 'Map: ' + REGION.name : 'New rooms use ' + REGION.name + ' (choose a map under Play).';
    modes.menu();
  };
  try { nm.value = localStorage.slimevaleName || ''; } catch {}
  nm.oninput = () => keep('slimevaleName', nm.value);
  cd.oninput = () => { cd.value = cd.value.toUpperCase().replace(/[^A-HJKMNP-Z2-9]/g, ''); };
  const join = () => { if (CODE.test(cd.value)) connect(cd.value, 0); else status('A room code has 5 letters and numbers.'); };
  cd.onkeydown = (e) => { if (e.key === 'Enter') join(); };
  $('jn').onclick = join;
  $('mk').onclick = () => { again = 0; connect(newCode(), 1); };
  $('lv').onclick = () => leave();
  $('cp').onclick = () => {
    const u = location.origin + location.pathname + '?room=' + code + '&map=' + MAP_ID;
    (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => status('Link copied: ' + u), () => status(u));
  };
  tmB.forEach((b, i) => (b.onclick = () => send({ t: 'team', team: i })));

  return {
    tick, tags, chat,
    name: (id) => who.get(id)?.name || 'Player',
    // keys in the game: T opens the quick chat, 1 to 8 then say a phrase (true: the key was for the chat)
    key(c) {
      if (st !== 2) return false;
      if (c === 'KeyT') { chat(!open); return true; }
      const d = open && /^(Digit|Numpad)([1-8])$/.exec(c);
      if (d) say(d[2] - 1);
      return !!d;
    },
    // a gamepad's buttons pressed this frame: Back opens the quick chat, then up / down choose, A says it, B closes
    pad(pr) {
      if (st !== 2) return false;
      if (pr >> 8 & 1) { chat(!open); return true; }
      if (!open) return false;
      if (pr >> 12 & 1) sel = (sel + 7) % 8;
      if (pr >> 13 & 1) sel = (sel + 1) % 8;
      if (pr & 1) say(sel); else if (pr >> 1 & 1) chat(0);
      lit();
      return true;
    },
    // after the start: a link with ?room=CODE joins that room (true: it does)
    boot() {
      const c = (QP.get('room') || '').toUpperCase();
      show();
      if (CODE.test(c)) { cd.value = c; connect(c, 0); return true; }
    },
  };
}
