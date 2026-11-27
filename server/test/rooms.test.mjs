// The room server, end to end: starts `wrangler dev` (offline: see local.mjs) and talks to it like the game does.
// Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { wrangler } from '../local.mjs';

const PORT = 8789, BASE = `ws://127.0.0.1:${PORT}`, A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const K = 0.03; // the games' clocks run this fast here: a 3 minute game takes 5.4 s
const code = () => Array.from({ length: 5 }, () => A[(Math.random() * A.length) | 0]).join('');
let dev;

before(async () => {
  dev = wrangler(['dev', '--port', String(PORT), '--ip', '127.0.0.1', '--var', 'ALLOWED_ORIGINS:http://good.test', '--var', 'TIME_SCALE:' + K], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('wrangler dev did not start:\n' + log)), 90e3);
    const see = (d) => { log += d; if (/Ready on/.test(log)) { clearTimeout(t); ok(); } };
    dev.stdout.on('data', see); dev.stderr.on('data', see);
    dev.on('exit', (c) => { clearTimeout(t); fail(new Error('wrangler dev exited (' + c + '):\n' + log)); });
  });
});
after(() => dev?.kill());

// a player: its messages in order (JSON parsed, binary as Uint8Array), waiting for the next one that matches
function player(room, q = {}, init) {
  const ws = new WebSocket(`${BASE}/room/${room}?` + new URLSearchParams({ v: '3', name: 'T', ...q }), init);
  ws.binaryType = 'arraybuffer';
  const box = [], waiters = [];
  const look = () => { for (const w of [...waiters]) { const i = box.findIndex(w.want); if (i >= 0) { waiters.splice(waiters.indexOf(w), 1); clearTimeout(w.t); w.ok(box.splice(i, 1)[0]); } } };
  ws.onmessage = (e) => { box.push(typeof e.data === 'string' ? JSON.parse(e.data) : new Uint8Array(e.data)); look(); };
  const closed = new Promise((ok) => { ws.onclose = (e) => ok(e.code); });
  const opened = new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  const next = (want = () => true, ms = 4000) => new Promise((ok, fail) => {
    const w = { want, ok, t: setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); fail(new Error('no matching message; got ' + JSON.stringify(box))); }, ms) };
    waiters.push(w); look();
  });
  const send = (e) => ws.send(typeof e === 'string' || e instanceof Uint8Array ? e : JSON.stringify(e));
  return { ws, next, send, closed, opened, box, is: (t) => (m) => m.t === t, bye: () => { ws.close(); return closed; } };
}
const host = async (room = code(), name = 'Host') => { const p = player(room, { create: '1', name }); const w = await p.next(p.is('welcome')); return { p, w, room }; };

test('creating a room makes you its host', async () => {
  const { p, w } = await host();
  assert.equal(w.id, 1);
  assert.equal(w.host, 1);
  assert.deepEqual(w.players, [{ id: 1, name: 'Host', team: 0 }]);
  assert.deepEqual(w.orbs, []);
  await p.bye();
});

test('joining: everyone hears of the newcomer, who gets the list', async () => {
  const { p: a, room } = await host();
  const b = player(room, { name: 'Bea' }), wb = await b.next(b.is('welcome'));
  assert.equal(wb.id, 2);
  assert.equal(wb.host, 1);
  assert.deepEqual(wb.players.map((x) => x.name), ['Host', 'Bea']);
  assert.deepEqual((await a.next(a.is('join'))).p, { id: 2, name: 'Bea', team: 0 });
  await a.bye(); await b.bye();
});

test('a room nobody created cannot be joined', async () => {
  const p = player(code());
  assert.equal((await p.next(p.is('err'))).e, 'notfound');
  assert.equal(await p.closed, 4004);
});

test('an old game is turned away', async () => {
  const p = player(code(), { v: '0', create: '1' });
  assert.equal((await p.next(p.is('err'))).e, 'version');
  assert.equal(await p.closed, 4005);
});

test('a code already in use cannot be created again', async () => {
  const { p: a, room } = await host();
  const b = player(room, { create: '1' });
  assert.equal((await b.next(b.is('err'))).e, 'taken');
  assert.equal(await b.closed, 4009);
  await a.bye();
});

test('a room keeps its map, even while empty; only matching clients join', async () => {
  const room = code(), a = player(room, { create: '1', map: 'coast' });
  assert.equal((await a.next(a.is('welcome'))).map, 'coast');
  const bad = player(room, { map: 'snow' });
  assert.deepEqual(await bad.next(bad.is('err')), { t: 'err', e: 'region', map: 'coast' });
  assert.equal(await bad.closed, 4008);

  const b = player(room, { map: 'coast' });
  const w = await b.next(b.is('welcome'));
  assert.equal(w.map, 'coast');
  assert.deepEqual(w.players.map(p => p.id), [1, 2]);
  await b.bye();
  await a.bye();

  const replacement = player(room, { create: '1', map: 'marsh' });
  assert.equal((await replacement.next(replacement.is('err'))).e, 'taken');
  assert.equal(await replacement.closed, 4009);
  const reopened = player(room, { map: 'coast' });
  assert.equal((await reopened.next(reopened.is('welcome'))).map, 'coast');
  await reopened.bye();
});

test('unknown map IDs cannot create a room', async () => {
  const p = player(code(), { create: '1', map: 'unknown' });
  assert.equal((await p.next(p.is('err'))).e, 'map');
  assert.equal(await p.closed, 4006);
});

test('ten players at most', async () => {
  const { p: a, room } = await host();
  const more = [];
  for (let i = 2; i <= 10; i++) { const p = player(room, { name: 'P' + i }); await p.next(p.is('welcome')); more.push(p); }
  const late = player(room, { name: 'Late' });
  assert.equal((await late.next(late.is('err'))).e, 'full');
  assert.equal(await late.closed, 4003);
  await Promise.all([a, ...more].map((p) => p.bye()));
});

test('updates go to everyone else, with the sender id in front', async () => {
  const { p: a, room } = await host();
  const b = player(room), c = player(room);
  await b.next(b.is('welcome')); await c.next(c.is('welcome'));
  const upd = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  a.send(upd);
  for (const p of [b, c]) assert.deepEqual([...(await p.next((m) => m instanceof Uint8Array))], [1, ...upd]);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!a.box.some((m) => m instanceof Uint8Array), 'the sender does not get its own update back');
  a.send(new Uint8Array(3)); // too short to be an update: dropped
  a.send(new Uint8Array(300)); // too long
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!b.box.some((m) => m instanceof Uint8Array));
  await Promise.all([a, b, c].map((p) => p.bye()));
});

test('chat and emotes are passed on with the sender id; unknown events are not', async () => {
  const { p: a, room } = await host();
  const b = player(room); await b.next(b.is('welcome'));
  a.send({ t: 'chat', k: 3, id: 99 });
  assert.deepEqual(await b.next(b.is('chat')), { t: 'chat', k: 3, id: 1 });
  a.send({ t: 'emo', k: 1, to: 2 });
  assert.deepEqual(await b.next(b.is('emo')), { t: 'emo', k: 1, to: 2, id: 1 });
  a.send({ t: 'nonsense' }); a.send('not json'); a.send('[1,2]');
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(b.box, []);
  await a.bye(); await b.bye();
});

test('teams: everyone sees the change, and later players get it in the list', async () => {
  const { p: a, room } = await host();
  a.send({ t: 'team', team: 2 });
  assert.deepEqual(await a.next(a.is('team')), { t: 'team', id: 1, team: 2 });
  a.send({ t: 'team', team: 7 }); // not a team
  assert.equal((await a.next(a.is('team'))).team, 0);
  a.send({ t: 'team', team: 1 }); await a.next(a.is('team'));
  const b = player(room), wb = await b.next(b.is('welcome'));
  assert.equal(wb.players.find((x) => x.id === 1).team, 1);
  await a.bye(); await b.bye();
});

test('an orb goes to the first who touches it; later players get the list', async () => {
  const { p: a, room } = await host();
  const b = player(room); await b.next(b.is('welcome'));
  a.send({ t: 'orb', i: 5 }); b.send({ t: 'orb', i: 5 });
  const got = await a.next(a.is('orb'));
  assert.equal(got.i, 5);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal([...a.box, ...b.box].filter((m) => m.t === 'orb').length, 1, 'b hears of the one claim only');
  a.send({ t: 'orb', i: 64 }); a.send({ t: 'orb', i: -1 }); a.send({ t: 'orb', i: 1.5 }); // not orbs
  const c = player(room), wc = await c.next(c.is('welcome'));
  assert.deepEqual(wc.orbs, [5]);
  await Promise.all([a, b, c].map((p) => p.bye()));
});

test('when the host leaves, the next player becomes host; ids are reused', async () => {
  const { p: a, room } = await host();
  const b = player(room), c = player(room);
  await b.next(b.is('welcome')); await c.next(c.is('welcome'));
  await a.bye();
  assert.equal((await b.next(b.is('leave'))).id, 1);
  assert.equal((await b.next(b.is('host'))).id, 2);
  assert.equal((await c.next(c.is('host'))).id, 2);
  const d = player(room), wd = await d.next(d.is('welcome'));
  assert.equal(wd.id, 1);
  assert.equal(wd.host, 2);
  await Promise.all([b, c, d].map((p) => p.bye()));
});

test('names are cleaned and kept short', async () => {
  const { p: a, room } = await host(code(), '  <b>Ana\u0007   Lee</b> with a very long name  ');
  const b = player(room, { name: '' }), wb = await b.next(b.is('welcome'));
  assert.deepEqual(wb.players.map((x) => x.name), ['bAna Lee/b with', 'Player 2']);
  await a.bye(); await b.bye();
});

test('an empty room stays open for a while', async () => {
  const { p: a, room } = await host();
  await a.bye();
  const b = player(room, { name: 'Back' }), wb = await b.next(b.is('welcome'));
  assert.equal(wb.host, wb.id);
  await b.bye();
});

test('pages from other sites are turned away; bad codes are not rooms', async () => {
  const room = code();
  const bad = player(room, { create: '1' }, { headers: { Origin: 'https://elsewhere.test' } });
  await assert.rejects(bad.opened);
  const good = player(room, { create: '1' }, { headers: { Origin: 'http://good.test' } });
  await good.next(good.is('welcome'));
  await good.bye();
  for (const c of ['abcde', 'ABCD', 'ABCDEF', 'ABCD0']) { const p = player(c); await assert.rejects(p.opened); }
});

// ---------------------------------------------------------------- the games
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (t) => wait(Math.max(0, t - Date.now()) + 30); // until the room's clock (the same as ours) passes t
const game = (p, k, ms) => p.next((m) => m.t === 'game' && m.ev.k === k, ms);
const many = async (room, ...names) => { const ps = names.map((name) => player(room, { name })); for (const p of ps) await p.next(p.is('welcome')); return ps; };

test('only the host starts a game, and each game needs its players', async () => {
  const { p: a, room } = await host();
  const [b] = await many(room, 'B');
  b.send({ t: 'start', m: 'rush' }); // not the host
  a.send({ t: 'start', m: 'chess' });
  await wait(300);
  assert.ok(![...a.box, ...b.box].some((m) => m.t === 'game'));
  a.send({ t: 'start', m: 'tag' });
  const s = await game(b, 'start');
  await game(a, 'start');
  assert.deepEqual([s.g.m, s.g.n, s.g.end], ['tag', 1, 0]);
  assert.ok(Math.abs(s.g.t0 - s.now - 5e3 * K) < 50, 'a 5 s countdown');
  assert.ok(Math.abs(s.g.t1 - s.g.t0 - 180e3 * K) < 1, 'then 3 minutes of play');
  assert.deepEqual(s.g.nm, { 1: ['Host', 0], 2: ['B', 0] });
  await b.bye(); // alone: too few for tag
  assert.equal((await game(a, 'end')).ev.few, 1);
  a.send({ t: 'start', m: 'spar' }); // one can't spar
  await wait(300);
  assert.ok(!a.box.some((m) => m.t === 'game' && m.ev.k === 'start'));
  await a.bye();
});

test('Orb Rush: fresh orbs count for whoever is first; the shared orbs stay as they were', async () => {
  const { p: a, room } = await host();
  a.send({ t: 'orb', i: 5 }); await a.next(a.is('orb')); // found together, before the rush
  const [b] = await many(room, 'B');
  a.send({ t: 'start', m: 'rush' });
  const s = await game(b, 'start');
  assert.deepEqual(s.g.got, []);
  a.send({ t: 'orb', i: 6 }); // still counting down
  await at(s.g.t0);
  a.send({ t: 'orb', i: 5 });
  const o = await game(b, 'orb');
  assert.deepEqual([o.ev.i, o.ev.id, o.g.sc[1]], [5, 1, 1]);
  b.send({ t: 'orb', i: 5 }); b.send({ t: 'orb', i: 7 }); // 5 is gone already
  const o7 = await b.next((m) => m.t === 'game' && m.ev.k === 'orb' && m.ev.i === 7);
  assert.deepEqual([o7.g.got, o7.g.sc[1], o7.g.sc[2]], [[5, 7], 1, 1]);
  a.send({ t: 'stop' });
  assert.equal((await game(b, 'end')).ev.stop, 1);
  const c = player(room, { name: 'C' }), wc = await c.next(c.is('welcome'));
  assert.deepEqual([wc.orbs, wc.game.end, wc.game.got], [[5], 1, [5, 7]]);
  a.send({ t: 'orb', i: 8 }); // after the rush the orbs are the shared ones again
  assert.equal((await c.next(c.is('orb'))).i, 8);
  await Promise.all([a, b, c].map((p) => p.bye()));
});

test('Goo Tag: only the gooey one passes it on, no tag-backs, and the time gooey adds up', async () => {
  const { p: a, room } = await host();
  const [b] = await many(room, 'B'), P = [null, a, b];
  a.send({ t: 'start', m: 'tag' });
  const s = await game(a, 'start'), it = s.g.it, other = 3 - it;
  await at(s.g.t0 + 1050); // the first gooey one holds it for a second
  P[other].send({ t: 'tag', id: it }); // not gooey: no
  P[it].send({ t: 'tag', id: other });
  const t = await game(a, 'tag');
  assert.deepEqual([t.ev.id, t.ev.by, t.g.it, t.g.prev], [other, it, other, it]);
  P[other].send({ t: 'tag', id: it }); // straight back: no
  const e = await game(a, 'end', 8000);
  assert.ok(!a.box.some((m) => m.t === 'game' && m.ev.k === 'tag'), 'no tag-back');
  const total = e.g.sc[1] + e.g.sc[2];
  assert.ok(Math.abs(total - 180e3 * K) < 150, 'the time gooey adds up to the whole game: ' + total);
  assert.ok(e.g.sc[it] >= 1000 && e.g.sc[other] > e.g.sc[it]);
  await a.bye(); await b.bye();
});

test('Spar: three hits or a ring-out wins a bout; the winner stays, the loser waits at the back', async () => {
  const { p: a, room } = await host();
  const [b, c] = await many(room, 'B', 'C'), P = [null, a, b, c];
  a.send({ t: 'start', m: 'spar' });
  const s = await game(a, 'start'), x = s.g.a, y = s.g.b, z = 6 - x - y;
  assert.deepEqual([s.g.q, s.g.ha, s.g.hb], [[z], 3, 3]);
  P[x].send({ t: 'hit', id: y }); // before the bout starts: no
  await at(s.g.bt);
  P[z].send({ t: 'hit', id: x }); // watching: no
  const hits = []; // one at a time, as the room counts them (each 300 ms after the last)
  for (let i = 0; i < 3; i++) { P[x].send({ t: 'hit', id: y, x: 1, z: 0 }); hits.push(await game(a, 'hit')); await wait(310); }
  const bout = await game(a, 'bout');
  assert.deepEqual(hits.map((m) => [m.ev.id, m.ev.by, m.ev.x, m.g.hb]), [[y, x, 1, 2], [y, x, 1, 1], [y, x, 1, 0]]);
  assert.deepEqual([bout.ev.w, bout.ev.l, bout.g.sc[x], bout.g.a, bout.g.b, bout.g.q], [x, y, 1, x, z, [y]]);
  await at(bout.g.bt);
  P[z].send({ t: 'out' }); // stepped out of the ring
  const out = await game(a, 'bout');
  assert.deepEqual([out.ev.w, out.ev.l, out.ev.out, out.g.sc[x], out.g.b], [x, z, 1, 2, y]);
  const draw = await game(a, 'bout'); // nobody hits anyone: time's up, the one in the ring stays
  assert.deepEqual([draw.ev.w, draw.ev.time, draw.g.a, draw.g.b, draw.g.sc[x]], [0, 1, x, z, 2]);
  a.send({ t: 'stop' }); await game(a, 'end');
  await Promise.all([a, b, c].map((p) => p.bye()));
});

test('Capture the Glow: teams are shared out; bring their glow home, a touch drops it, a dropped glow goes home', async () => {
  const { p: a, room } = await host();
  const [b] = await many(room, 'B');
  a.send({ t: 'start', m: 'glow' });
  const t1 = await a.next((m) => m.t === 'team' && m.id === 1), t2 = await a.next((m) => m.t === 'team' && m.id === 2);
  assert.deepEqual([t1.team, t2.team], [1, 2]);
  const s = await game(b, 'start');
  assert.deepEqual([s.g.nm, s.g.gl, s.g.cap], [{ 1: ['Host', 1], 2: ['B', 2] }, [0, { s: 0 }, { s: 0 }], [0, 0, 0]]);
  b.send({ t: 'team', team: 1 }); // fixed during the game
  await at(s.g.t0);
  a.send({ t: 'grab', k: 1 }); // their own glow at home: nothing
  a.send({ t: 'grab', k: 2 });
  let m = await game(b, 'grab');
  assert.deepEqual([m.ev.id, m.ev.g, m.g.gl[1], m.g.gl[2]], [1, 2, { s: 0 }, { s: 1, by: 1 }]);
  a.send({ t: 'cap' }); // at their base (where everyone is, their games say; the room only keeps track of the glows)
  m = await game(b, 'cap');
  assert.deepEqual([m.g.cap, m.g.sc[1], m.g.gl[2]], [[0, 1, 0], 1, { s: 0 }]);
  a.send({ t: 'grab', k: 2 }); await game(b, 'grab');
  b.send({ t: 'tag', id: 1, x: 3, y: 7.5, z: -4 });
  m = await game(b, 'drop');
  assert.deepEqual([m.ev.id, m.ev.by, m.g.gl[2].s, m.g.gl[2].x, m.g.gl[2].y, m.g.gl[2].z], [1, 2, 2, 3, 7.5, -4]);
  a.send({ t: 'grab', k: 2 }); // who dropped it can't take it straight back
  m = await game(b, 'back'); // by itself, a while later
  assert.deepEqual([m.ev.g, m.g.gl[2]], [2, { s: 0 }]);
  assert.ok(!b.box.some((x) => x.t === 'game' && x.ev.k === 'grab'), 'no grab straight after the drop');
  for (const n of [2, 3]) { a.send({ t: 'grab', k: 2 }); await game(b, 'grab'); a.send({ t: 'cap' }); assert.equal((await game(b, 'cap')).g.cap[1], n); }
  assert.equal((await game(b, 'end')).g.sc[1], 3); // the third capture wins
  assert.ok(!b.box.some((x) => x.t === 'team' && x.id === 2 && x.team === 1), 'no team change during the game');
  await a.bye(); await b.bye();
});

test('a game goes on as players come and go', async () => {
  const { p: a, room } = await host();
  const [b, c] = await many(room, 'B', 'C'), P = [null, a, b, c];
  a.send({ t: 'start', m: 'tag' });
  const s = await game(a, 'start'), rest = [1, 2, 3].filter((i) => i !== s.g.it);
  await P[s.g.it].bye(); // the gooey one leaves: the goo goes to someone else
  const t = await game(P[rest[0]], 'tag');
  assert.ok(t.ev.by === 0 && rest.includes(t.g.it));
  P[rest[0]].send({ t: 'stop' }); // (whoever is host now)
  await game(P[rest[1]], 'end');
  await P[rest[0]].bye(); await P[rest[1]].bye();

  const { p: d, room: r2 } = await host();
  const [e] = await many(r2, 'E');
  d.send({ t: 'start', m: 'spar' });
  const sp = await game(d, 'start');
  const f = player(r2, { name: 'F' }), wf = await f.next(f.is('welcome'));
  assert.deepEqual([wf.game.q, wf.game.nm[3]], [[3], ['F', 0]]); // at the back of the line
  const Q = [null, d, e], gone = sp.g.b;
  await Q[gone].bye(); // the challenger leaves: the one in the ring wins, the newcomer is next
  const m = await game(f, 'bout');
  assert.deepEqual([m.ev.w, m.ev.l, m.ev.left, m.g.a, m.g.b, m.g.sc[sp.g.a]], [sp.g.a, gone, 1, sp.g.a, 3, 1]);
  await Q[3 - gone].bye(); await f.bye();
});
