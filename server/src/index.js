// ============================================================================
// OpenWorld rooms: a Cloudflare Worker that hands each room to its own Durable Object. The object keeps the room's
// players and shared state, runs its games, and passes every player's updates on to the others
// ============================================================================
// GET /room/ABCDE?v=3&name=Ana&map=vale (&create=1 to open it) upgrades to a WebSocket.
//   binary messages: creature updates, passed on to everyone else with the sender's id (1 byte) in front
//   text messages:   JSON events. The room answers some itself (team, orb, the games) and passes the rest (RELAY) on
//                    with the sender's id; clients check what they get from each other
// The games: the host sends {t: 'start', m} (m: rush, tag, spar or glow) or {t: 'stop'}; players say what happened
// to them (orb, tag, hit, out, grab, cap). The room checks that it can be so, keeps the score, and sends everyone the
// whole game with what just happened: {t: 'game', g, ev, now}.
// The room forgets everything 10 minutes after its last player leaves.
import { DurableObject } from 'cloudflare:workers';

const VERSION = '3', MAX = 10, ORBS = 30;
const MAPS = new Set(['vale', 'coast', 'snow', 'marsh', 'canyon']);
const CODE = /^[A-HJKMNP-Z2-9]{5}$/; // no I, L, O, 0 or 1
const RELAY = new Set(['chat', 'emo']);
// the games: the fewest players, and how long one lasts (s)
const GAMES = { rush: [1, 300], tag: [2, 180], spar: [2, 300], glow: [2, 360] };
// seconds: the countdown, the longest spar bout, the pause between bouts, a dropped glow going home by itself; the
// captures that win a glow game
const COUNT = 5, BOUT = 40, GAP = 3, BACK = 15, CAPS = 3;
const clean = (s) => String(s ?? '').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim();
const num = (v) => (Number.isFinite(v) ? Math.max(-999, Math.min(999, Math.round(v * 100) / 100)) : 0);

export default {
  fetch(req, env) {
    const url = new URL(req.url), m = /^\/room\/([^/]+)$/.exec(url.pathname);
    if (url.pathname === '/') return new Response('OpenWorld rooms\n');
    if (!m || !CODE.test(m[1])) return new Response('Not found\n', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket\n', { status: 426 });
    // only the game's own pages may open rooms (a page elsewhere would spend this account's free requests)
    const origin = req.headers.get('Origin'), ok = (env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim());
    if (origin && !ok.includes('*') && !ok.includes(origin)) return new Response('Origin not allowed\n', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // keep-alives that don't wake the room
    this.budget = new Map(); // per socket: token buckets for updates and events, against floods
    this.k = +env.TIME_SCALE || 1; // scales the games' clocks (the tests run them 50 times faster)
  }

  // the room: open (created and not yet forgotten), host (the player who starts the games), orbs taken (by everyone
  // together), game (the one running or just ended, see start())
  async room() { return (this.st ??= (await this.ctx.storage.get('room')) || { open: false, host: 0, orbs: [], game: null }); }
  save() { return this.ctx.storage.put('room', this.st); }
  // [socket, player] for everyone connected (a socket's attachment is its player: id, name, team)
  players(skip) {
    const a = [];
    for (const ws of this.ctx.getWebSockets()) { const p = ws !== skip && ws.readyState === 1 && ws.deserializeAttachment(); if (p) a.push([ws, p]); }
    return a;
  }
  find(id) { for (const [, o] of this.players()) if (o.id === id) return o; }
  tell(e, skip) { const s = JSON.stringify(e); for (const [ws] of this.players(skip)) try { ws.send(s); } catch {} }
  show(g, ev) { this.tell({ t: 'game', g, ev, now: Date.now() }); }
  ms(s) { return s * 1e3 * this.k; }

  async fetch(req) {
    const q = new URL(req.url).searchParams, [client, ws] = Object.values(new WebSocketPair());
    const done = () => new Response(null, { status: 101, webSocket: client });
    // turned away: a plain socket (not one of the room's) that says why and closes
    const no = (code, e, map) => { ws.accept(); ws.send(JSON.stringify({ t: 'err', e, map })); ws.close(code, e); return done(); };
    if (q.get('v') !== VERSION) return no(4005, 'version');
    const map = q.get('map') ?? 'vale', st = await this.room(), here = this.players();
    if (!MAPS.has(map)) return no(4006, 'map');
    if (q.get('create') === '1') {
      if (st.open) return no(4009, 'taken');
      Object.assign(st, { open: true, host: 0, orbs: [], game: null, map });
    } else if (!st.open) return no(4004, 'notfound');
    else if (map !== (st.map || 'vale')) return no(4008, 'region', st.map || 'vale');
    if (here.length >= MAX) return no(4003, 'full');
    let id = 1;
    while (here.some(([, o]) => o.id === id)) id++;
    const p = { id, name: clean(q.get('name')) || 'Player ' + id, team: 0 }, g = st.game, on = g && !g.end;
    if (on) { // joining a game: in it at once (a glow game puts you in the smaller team, a spar at the back of the line)
      if (g.m === 'glow') { const n = [0, 0, 0]; for (const [, o] of here) n[o.team]++; p.team = n[1] <= n[2] ? 1 : 2; }
      this.enter(g, p);
      if (g.m === 'spar') { g.q.push(id); if (!g.b) this.bout(g, Date.now() + this.ms(GAP)); }
    }
    this.ctx.acceptWebSocket(ws); // no waiting since the count above, so two players arriving together can't share an id
    ws.serializeAttachment(p);
    if (!here.some(([, o]) => o.id === st.host)) st.host = id;
    ws.send(JSON.stringify({ t: 'welcome', id, host: st.host, players: [...here.map(([, o]) => o), p], orbs: st.orbs, game: g, map, now: Date.now() }));
    this.tell({ t: 'join', p }, ws);
    if (on) this.show(g, { k: 'join', id });
    await this.save();
    await this.arm();
    return done();
  }

  async webSocketMessage(ws, m) {
    const p = ws.deserializeAttachment(), bin = typeof m !== 'string';
    if (!p || !this.spend(ws, bin)) return;
    if (bin) {
      if (m.byteLength < 6 || m.byteLength > 200) return;
      const out = new Uint8Array(m.byteLength + 1);
      out[0] = p.id; out.set(new Uint8Array(m), 1);
      for (const [o] of this.players(ws)) try { o.send(out); } catch {}
      return;
    }
    if (m.length > 500) return;
    let e;
    try { e = JSON.parse(m); } catch { return; }
    if (!e || typeof e !== 'object' || Array.isArray(e)) return;
    if (RELAY.has(e.t)) { e.id = p.id; this.tell(e, ws); return; }
    const st = await this.room(), g = st.game, on = g && !g.end, now = Date.now();
    if (e.t === 'team') {
      if (on && g.m === 'glow') return; // the teams are fixed while a glow game runs
      p.team = [0, 1, 2].includes(e.team) ? e.team : 0;
      ws.serializeAttachment(p);
      this.tell({ t: 'team', id: p.id, team: p.team });
    } else if (e.t === 'orb' && Number.isInteger(e.i) && e.i >= 0 && e.i < ORBS) {
      if (on && g.m === 'rush') { // in a rush the orbs are fresh, and each counts for whoever touches it first
        if (now < g.t0 || g.got.includes(e.i)) return;
        g.got.push(e.i); g.sc[p.id] = (g.sc[p.id] || 0) + 1;
        this.show(g, { k: 'orb', i: e.i, id: p.id });
      } else if (!st.orbs.includes(e.i)) {
        st.orbs.push(e.i); // the first to touch it gets it
        this.tell({ t: 'orb', i: e.i, id: p.id });
      } else return;
      await this.save();
    } else if (e.t === 'start' && p.id === st.host && GAMES[e.m]) {
      if (!this.start(e.m)) return;
      this.show(st.game, { k: 'start' });
      await this.save(); await this.arm();
    } else if (e.t === 'stop' && p.id === st.host && on) {
      this.finish(g, now);
      this.show(g, { k: 'end', stop: 1 });
      await this.save(); await this.arm();
    } else if (on && now >= g.t0 && this.play(g, p, e, now)) { await this.save(); await this.arm(); }
  }

  // ---------------------------------------------------------------- the games: the host starts one, the room keeps the score
  // g: n (the game's number), m (which one), t0 / t1 (play from / until, ms), end, sc (id: points; in tag the ms spent
  // gooey), nm (id: [name, team] of everyone who played). rush: got (orbs taken). tag: it (the gooey one), since (when
  // they got it), prev / pt (who passed it to them, when). spar: q (the line), a (the one in the ring), b (the
  // challenger; 0 while nobody is waiting), ha / hb (hits left), bt / be (the bout's start / deadline), lh (the last
  // hit). glow: gl[1] Sun's and gl[2] Moon's glow (s 0 at home, 1 carried by `by`, 2 dropped by `by` at x y z at time
  // t), cap[1], cap[2] (captures)
  start(m) {
    const st = this.st, ps = this.players(), now = Date.now();
    if (ps.length < GAMES[m][0]) return false;
    const t0 = now + this.ms(COUNT), g = { n: (st.game?.n || 0) + 1, m, t0, t1: t0 + this.ms(GAMES[m][1]), end: 0, sc: {}, nm: {} };
    if (m === 'glow') this.share(ps);
    for (const [, o] of ps) this.enter(g, o);
    const ids = ps.map(([, o]) => o.id);
    for (let i = ids.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [ids[i], ids[j]] = [ids[j], ids[i]]; }
    if (m === 'rush') g.got = [];
    if (m === 'tag') Object.assign(g, { it: ids[0], since: t0, prev: 0, pt: 0 });
    if (m === 'spar') { Object.assign(g, { q: ids, a: 0 }); this.bout(g, t0); }
    if (m === 'glow') Object.assign(g, { gl: [0, { s: 0 }, { s: 0 }], cap: [0, 0, 0] });
    st.game = g;
    return true;
  }
  // in the game from now on (someone coming back under the same name and number keeps their points)
  enter(g, o) { g.sc[o.id] = g.nm[o.id]?.[0] === o.name ? g.sc[o.id] || 0 : 0; g.nm[o.id] = [o.name, o.team]; }
  // Capture the Glow needs two teams: players without one join the smaller; if one is still empty, all are shared out
  share(ps) {
    const n = [0, 0, 0];
    ps.sort((x, y) => x[1].id - y[1].id);
    for (const [, o] of ps) n[o.team]++;
    for (const [, o] of ps) if (!o.team) { o.team = n[1] <= n[2] ? 1 : 2; n[o.team]++; }
    if (!n[1] || !n[2]) ps.forEach(([, o], i) => (o.team = 1 + (i & 1)));
    for (const [w, o] of ps) { w.serializeAttachment(o); this.tell({ t: 'team', id: o.id, team: o.team }); }
  }
  // the next bout, from `at`: the one in the ring (the first in line when nobody is) against the next in line
  bout(g, at) {
    if (!g.a) g.a = g.q.shift() || 0;
    g.b = g.q.shift() || 0;
    Object.assign(g, { ha: 3, hb: 3, bt: at, be: at + this.ms(BOUT), lh: 0 });
  }
  // a bout is over: the winner w stays in the ring (on a draw the one who was in it), the other goes to the back of
  // the line (unless they left the room)
  over(g, w, now, gone) {
    if (w) g.sc[w] = (g.sc[w] || 0) + 1;
    const stay = w || g.a, out = stay === g.a ? g.b : g.a;
    if (out && !gone) g.q.push(out);
    g.a = stay;
    this.bout(g, now + this.ms(GAP));
  }
  // the end: the time is up, the host stopped it, a team made its captures, or too few are left
  finish(g, now) {
    if (g.m === 'tag') g.sc[g.it] = (g.sc[g.it] || 0) + Math.max(0, Math.min(now, g.t1) - g.since);
    g.end = 1; g.t1 = Math.min(g.t1, now);
  }
  carries(g, id) { return [1, 2].find((k) => g.gl[k].s === 1 && g.gl[k].by === id) || 0; }
  // what a player says happened in the game (true when it changed the game). The room checks it can be so; where
  // everyone stands it leaves to the players
  play(g, p, e, now) {
    const id = e.id;
    if (g.m === 'tag' && e.t === 'tag') { // the gooey one touched someone (no tag-backs for 3 s, and holding it 1 s first)
      if (p.id !== g.it || id === p.id || !this.find(id) || (id === g.prev && now - g.pt < 3e3) || now - g.since < 1e3) return false;
      g.sc[p.id] = (g.sc[p.id] || 0) + now - g.since;
      Object.assign(g, { it: id, since: now, prev: p.id, pt: now });
      this.show(g, { k: 'tag', id, by: p.id });
    } else if (g.m === 'spar' && (e.t === 'hit' || e.t === 'out')) {
      const duel = g.b && now >= g.bt && (p.id === g.a || p.id === g.b), other = p.id === g.a ? g.b : g.a;
      if (!duel) return false;
      if (e.t === 'out') { this.over(g, other, now); this.show(g, { k: 'bout', w: other, l: p.id, out: 1 }); return true; }
      if (id !== other || now >= g.be || now - g.lh < 300) return false; // one hit at a time: both claiming the same bump counts once
      const hp = id === g.a ? --g.ha : --g.hb;
      g.lh = now;
      this.show(g, { k: 'hit', id, by: p.id, x: num(e.x), z: num(e.z) });
      if (hp <= 0) { this.over(g, p.id, now); this.show(g, { k: 'bout', w: p.id, l: id }); }
    } else if (g.m === 'glow') {
      const T = p.team, E = 3 - T;
      if (!T) return false;
      if (e.t === 'grab' && (e.k === 1 || e.k === 2)) { // touched a glow: the other team's to carry it off, your own dropped one sends it home
        const q = g.gl[E], mine = q.s === 2 && q.by === p.id && now - q.t < 3e3; // (who dropped it can't take it straight back)
        if (e.k === E && q.s !== 1 && !mine && !this.carries(g, p.id)) { g.gl[E] = { s: 1, by: p.id }; this.show(g, { k: 'grab', id: p.id, g: E }); }
        else if (e.k === T && g.gl[T].s === 2) { g.gl[T] = { s: 0 }; this.show(g, { k: 'back', g: T, id: p.id }); }
        else return false;
      } else if (e.t === 'cap') { // home with their glow, while yours is at home
        if (g.gl[E].s !== 1 || g.gl[E].by !== p.id || g.gl[T].s !== 0) return false;
        g.cap[T]++; g.sc[p.id] = (g.sc[p.id] || 0) + 1; g.gl[E] = { s: 0 };
        this.show(g, { k: 'cap', id: p.id, g: E });
        if (g.cap[T] >= CAPS) { this.finish(g, now); this.show(g, { k: 'end' }); }
      } else if (e.t === 'tag') { // touched someone of the other team who carries a glow: they drop it there
        const v = this.find(id), k = this.carries(g, id);
        if (!v || !k || v.team === T) return false;
        g.gl[k] = { s: 2, x: num(e.x), y: num(e.y), z: num(e.z), t: now, by: id };
        this.show(g, { k: 'drop', id, g: k, by: p.id });
      } else return false;
    } else return false;
    return true;
  }
  // the room's next deadline (one alarm does it all): the end of the game, of a bout, a dropped glow going home
  async arm() {
    const g = this.st?.game;
    let t = Infinity;
    if (g && !g.end) {
      t = g.t1;
      if (g.m === 'spar' && g.b) t = Math.min(t, g.be);
      if (g.m === 'glow') for (const k of [1, 2]) if (g.gl[k].s === 2) t = Math.min(t, g.gl[k].t + this.ms(BACK));
    }
    if (t < Infinity) await this.ctx.storage.setAlarm(t);
    else await this.ctx.storage.deleteAlarm();
  }

  // 25 updates and 5 events a second per player (with bursts of 40 and 12); the rest are dropped
  spend(ws, bin) {
    const now = Date.now();
    let b = this.budget.get(ws);
    if (!b) this.budget.set(ws, (b = [40, 12, now]));
    const dt = (now - b[2]) / 1000;
    b[2] = now; b[0] = Math.min(40, b[0] + dt * 25); b[1] = Math.min(12, b[1] + dt * 5);
    const k = bin ? 0 : 1;
    if (b[k] < 1) return false;
    b[k]--;
    return true;
  }

  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }
  async gone(ws) {
    this.budget.delete(ws);
    try { ws.close(1000, 'bye'); } catch {}
    const p = ws.deserializeAttachment();
    if (!p) return;
    ws.serializeAttachment(null); // announced once, whether it closed or failed
    const st = await this.room(), left = this.players(ws), g = st.game, now = Date.now();
    this.tell({ t: 'leave', id: p.id }, ws);
    if (st.host === p.id) {
      st.host = left.length ? Math.min(...left.map(([, o]) => o.id)) : 0;
      if (st.host) this.tell({ t: 'host', id: st.host });
    }
    if (!left.length) { st.game = null; await this.save(); await this.ctx.storage.setAlarm(now + 600e3); return; }
    if (g && !g.end) { // the game goes on without them, if it can
      if (g.m === 'tag' && g.it === p.id) {
        g.sc[p.id] = (g.sc[p.id] || 0) + Math.max(0, now - g.since);
        Object.assign(g, { it: left[(Math.random() * left.length) | 0][1].id, since: Math.max(now, g.t0), prev: 0 });
        this.show(g, { k: 'tag', id: g.it, by: 0 });
      }
      if (g.m === 'spar') {
        g.q = g.q.filter((i) => i !== p.id);
        if (p.id === g.a || p.id === g.b) {
          const w = p.id === g.a ? g.b : g.a;
          if (w) this.over(g, w, now, 1); else { g.a = 0; this.bout(g, now + this.ms(GAP)); }
          this.show(g, { k: 'bout', w, l: p.id, left: 1 });
        }
      }
      if (g.m === 'glow') { const k = this.carries(g, p.id); if (k) { g.gl[k] = { s: 0 }; this.show(g, { k: 'back', g: k }); } }
      const n = [0, 0, 0];
      for (const [, o] of left) n[o.team]++;
      if (left.length < GAMES[g.m][0] || (g.m === 'glow' && (!n[1] || !n[2]))) { this.finish(g, now); this.show(g, { k: 'end', few: 1 }); }
      await this.arm();
    }
    await this.save();
  }
  async alarm() {
    if (!this.players().length) { await this.ctx.storage.deleteAll(); this.st = null; return; }
    const st = await this.room(), g = st.game, now = Date.now();
    if (!g || g.end) return;
    if (now >= g.t1) { this.finish(g, now); this.show(g, { k: 'end' }); }
    else {
      if (g.m === 'spar' && g.b && now >= g.be) { // time's up for the bout: more hits left wins, a draw keeps the one in the ring
        const w = g.ha > g.hb ? g.a : g.hb > g.ha ? g.b : 0, l = w ? (w === g.a ? g.b : g.a) : 0;
        this.over(g, w, now);
        this.show(g, { k: 'bout', w, l, time: 1 });
      }
      if (g.m === 'glow') for (const k of [1, 2]) if (g.gl[k].s === 2 && now >= g.gl[k].t + this.ms(BACK)) { g.gl[k] = { s: 0 }; this.show(g, { k: 'back', g: k }); }
    }
    await this.save();
    await this.arm();
  }
}
