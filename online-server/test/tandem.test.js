import { once } from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import { WebSocket } from 'ws';
import { makeServer } from '../server.js';
import { createTandemMatch } from '../rules.js';

const format = 'tandem-v1';

async function setup(t, options = {}) {
  let at = 1_000_000;
  const { server, close } = makeServer({ now: () => at, tandemOptions: { tickMs: 5, ...options } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(close);
  async function connect(endpoint = '/tandem', origin = 'null') {
    const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + endpoint, { origin });
    const incoming = [];
    let wake;
    ws.on('message', raw => { incoming.push(JSON.parse(raw.toString())); wake?.(); });
    await once(ws, 'open');
    return {
      ws,
      send(msg) { ws.send(JSON.stringify(msg)); },
      async take(type, predicate = () => true) {
        const deadline = Date.now() + 2_000;
        for (;;) {
          const index = incoming.findIndex(msg => msg.type === type && predicate(msg));
          if (index >= 0) return incoming.splice(0, index + 1).at(-1);
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('Missing event: ' + type + '; buffered ' + JSON.stringify(incoming).slice(0, 1000))), Math.max(0, deadline - Date.now()));
            wake = () => { clearTimeout(timer); wake = undefined; resolve(); };
          });
        }
      },
    };
  }
  async function create(minutes = 3, seat = 'Aw') {
    const client = await connect();
    assert.equal((await client.take('hello')).format, format);
    client.send({ type: 'create', format, minutes, seat });
    const joined = await client.take('joined');
    assert.match(joined.room, /^[0-9A-F]{10}$/);
    return { client, ...joined };
  }
  async function join(room, seat) {
    const client = await connect();
    client.send({ type: 'join', format, room, seat });
    return { client, ...(await client.take('joined')) };
  }
  return {
    connect, create, join,
    advance(delta) { at += delta; return at; },
    async full() {
      const aw = await create();
      const others = Object.fromEntries(await Promise.all(
        ['Ab', 'Bw', 'Bb'].map(async seat => [seat, await join(aw.room, seat)]),
      ));
      const group = { Aw: aw, ...others };
      await Promise.all(Object.values(group).map(async item => {
        item.initial = await item.client.take('state', s => s.status === 'playing');
      }));
      return group;
    },
  };
}

function play({ client, room }, boardRevision, uci) {
  client.send({ type: 'move', room, boardRevision, uci });
}

test('tandem requires protocol capability, distinct seats, host control, and four present players; game endpoint unchanged', async t => {
  const local = await setup(t);
  const old = await local.connect('/game', 'https://example.test');
  assert.equal((await old.take('catalog')).variants.some(v => v.id === 'bughouse'), false);
  old.send({ type:'create', color:'white', variant:'standard' });
  assert.equal((await old.take('joined')).role, 'white');

  const legacy = await local.connect();
  legacy.send({ type:'create', seat:'Aw', minutes:3 });
  assert.equal((await legacy.take('rejected')).code, 'client_update_required');

  const aw = await local.create();
  const waiting = await aw.client.take('state');
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.startedAt, null);
  assert.deepEqual(waiting.clocks, { Aw:180000, Ab:180000, Bw:180000, Bb:180000 });
  assert.deepEqual(Object.fromEntries(Object.entries(waiting.seats).map(([id, s]) => [id, s.team])), { Aw:1, Ab:2, Bw:2, Bb:1 });
  const ab = await local.join(aw.room, 'Ab');
  const stale = await local.connect();
  stale.send({ type:'join', format, room:aw.room, seat:'Ab' });
  assert.equal((await stale.take('rejected')).code, 'seat_taken');
  ab.client.send({ type:'cancel', room:aw.room });
  assert.equal((await ab.client.take('rejected')).code, 'cannot_cancel');
  const disconnected = once(ab.client.ws, 'close');
  ab.client.ws.close();
  await disconnected;
  await aw.client.take('state', s => s.seats.Ab.occupied && !s.seats.Ab.online);
  await local.join(aw.room, 'Bw');
  const bb = await local.join(aw.room, 'Bb');
  const state = await bb.client.take('state', s => s.seats.Bb.occupied);
  assert.equal(state.status, 'waiting', 'an absent fourth player cannot be timed out');
  local.advance(90_000);
  stale.send({ type:'resume', format, room:aw.room, token:'0'.repeat(64) });
  assert.equal((await stale.take('rejected')).code, 'resume_failed');
  stale.send({ type:'resume', format, room:aw.room, token:ab.token });
  assert.equal((await stale.take('joined')).seat, 'Ab');
  const started = await bb.client.take('state', s => s.status === 'playing');
  assert.equal(started.startedAt, 1_090_000);
  assert.equal(started.clocks.Aw, 180000);
  assert.equal(started.clocks.Bw, 180000);
  assert.equal(started.boards.A.legalMoves.length, 0);
});

test('both boards accept concurrent independent revisions and transfer the right colors; drops are authoritative', async t => {
  const local = await setup(t);
  const { Aw, Ab, Bw, Bb } = await local.full();
  local.advance(1000);
  play(Aw, 0, 'e2e4');
  play(Bw, 0, 'd2d4');
  const first = await Aw.client.take('state', s => s.boards.A.revision === 1 && s.boards.B.revision === 1);
  assert.equal(first.clocks.Aw, 179000);
  assert.equal(first.clocks.Bw, 179000);
  assert.equal(first.clocks.Ab, 180000);
  assert.equal(first.clocks.Bb, 180000);
  assert.deepEqual(first.boards.A.legalMoves, []);
  play(Aw, 1, 'e4e5');
  assert.equal((await Aw.client.take('rejected')).code, 'out_of_turn');
  play(Ab, 0, 'd7d5');
  assert.equal((await Ab.client.take('rejected')).code, 'stale_revision');
  play(Ab, 1, 'd7d5');
  play(Bb, 1, 'e7e5');
  await Aw.client.take('state', s => s.boards.A.revision === 2 && s.boards.B.revision === 2);
  play(Aw, 2, 'e4d5');
  const received = await Bb.client.take('state', s => s.boards.B.pockets.b.P === 1);
  assert.deepEqual(received.transfer, { piece:'P', from:'A', to:'B', color:'b' });
  assert.equal(received.boards.B.revision, 2, 'reserve delivery does not invalidate a concurrent move');
  assert.equal(received.boards.A.pockets.w.P, undefined);
  play(Bw, 2, 'd4e5');
  const second = await Ab.client.take('state', s => s.boards.A.pockets.b.P === 1);
  assert.deepEqual(second.transfer, { piece:'P', from:'B', to:'A', color:'b' });
  assert.ok(second.boards.A.legalMoves.includes('P@a3'));
  play(Ab, 3, 'P@a1');
  assert.equal((await Ab.client.take('rejected')).code, 'illegal_move');
  play(Ab, 3, 'P@a3');
  play(Bb, 3, 'P@a4');
  const dropped = await Aw.client.take('state', s => s.boards.A.revision === 4 && s.boards.B.revision === 4);
  assert.equal(dropped.boards.A.cells.a3.color, 'b');
  assert.equal(dropped.boards.B.cells.a4.color, 'b');
  assert.equal(dropped.boards.A.pockets.b.P, undefined);
  assert.equal(dropped.boards.B.pockets.b.P, undefined);

  play(Aw, 4, 'b2a3');
  await Bb.client.take('state', s => s.boards.B.pockets.b.P === 1);
  play(Bw, 4, 'b2b4');
  await Bb.client.take('state', s => s.boards.B.revision === 5);
  play(Bb, 5, 'a4b3');
  const otherColor = await Aw.client.take('state', s => s.boards.A.pockets.w.P === 1);
  assert.equal(otherColor.boards.B.cells.b4, undefined, 'en passant victim transferred');
  assert.deepEqual(otherColor.transfer, { piece:'P', from:'B', to:'A', color:'w' });
  assert.ok(Object.values(otherColor.seats).every(seat => !('token' in seat)));
});

test('seat resume keeps both boards and clocks; token stays private and prior connection cannot move', async t => {
  const local = await setup(t);
  const { Aw, Ab, Bw } = await local.full();
  local.advance(2_000);
  play(Aw, 0, 'e2e4');
  play(Bw, 0, 'c2c4');
  await Ab.client.take('state', s => s.boards.A.revision === 1 && s.boards.B.revision === 1);
  const closed = once(Ab.client.ws, 'close');
  const resumed = await local.connect();
  local.advance(5_000);
  resumed.send({ type:'resume', format, room:Ab.room, token:Ab.token });
  const joined = await resumed.take('joined');
  assert.equal(joined.seat, 'Ab');
  assert.equal(joined.token, Ab.token);
  const state = await resumed.take('state');
  assert.equal(state.boards.A.lastMove, 'e2e4');
  assert.equal(state.boards.B.lastMove, 'c2c4');
  assert.equal(state.clocks.Aw, 178000);
  assert.equal(state.clocks.Ab, 175000);
  assert.equal(state.clocks.Bb, 175000);
  assert.equal((await closed)[0], 1008);
  resumed.send({ type:'resign', room:Ab.room });
  const ended = await Bw.client.take('state', s => s.status === 'ended');
  assert.deepEqual(ended.end, { board:'A', team:1, reason:'resignation' });
  play(Aw, 1, 'g1f3');
  assert.equal((await Aw.client.take('rejected')).code, 'not_playing');
});

test('timeout stops both boards at the earliest deadline, not at a later poll; no move after flag', async t => {
  const local = await setup(t);
  const { Aw, Bw, Bb } = await local.full();
  local.advance(1000);
  play(Bw, 0, 'e2e4');
  await Aw.client.take('state', s => s.boards.B.revision === 1);
  local.advance(180000);
  const ended = await Bb.client.take('state', s => s.status === 'ended');
  assert.deepEqual(ended.end, { board:'A', team:2, reason:'timeout' });
  assert.equal(ended.clocks.Aw, 0);
  assert.equal(ended.clocks.Bb, 1000);
  play(Bb, 1, 'e7e5');
  assert.equal((await Bb.client.take('rejected')).code, 'not_playing');
});

test('genuinely simultaneous opposite-team flags draw', async t => {
  const local = await setup(t);
  const { Aw } = await local.full();
  local.advance(180000);
  const ended = await Aw.client.take('state', s => s.status === 'ended');
  assert.deepEqual(ended.end, { board:null, team:null, reason:'double_timeout' });
});

test('hypothetical interposition waits for material, delivery enables legal drop, real mate ends both boards', async t => {
  const local = await setup(t, { makeMatch: () => createTandemMatch({
    A: '7k/8/8/8/8/8/7r/K6r[] w - - 0 1',
    B: '7k/8/8/8/8/1r6/1N6/K7[] b - - 0 1',
  }) });
  const { Aw, Bb } = await local.full();
  assert.equal(Aw.initial.boards.A.waiting, true);
  assert.deepEqual(Aw.initial.boards.A.legalMoves, []);
  assert.equal(Aw.initial.end, null);
  local.advance(500);
  play(Bb, 0, 'b3b2');
  const delivered = await Aw.client.take('state', s => s.boards.B.revision === 1);
  assert.equal(delivered.status, 'playing');
  assert.equal(delivered.boards.A.waiting, false);
  assert.equal(delivered.boards.A.check, true);
  assert.ok(delivered.boards.A.legalMoves.includes('N@c1'));
  play(Aw, 0, 'N@c1');
  const saved = await Bb.client.take('state', s => s.boards.A.revision === 1);
  assert.equal(saved.boards.A.cells.c1.type, 'N');
  assert.equal(saved.clocks.Aw, 179500, 'the waiting clock really ran');

  const mateLocal = await setup(t, { makeMatch: () => createTandemMatch({ A: '7k/5K2/8/8/8/8/8/8[Q] w - - 0 1' }) });
  const mate = await mateLocal.full();
  play(mate.Aw, 0, 'Q@g7');
  const ended = await mate.Bw.client.take('state', s => s.status === 'ended');
  assert.deepEqual(ended.end, { board:'A', team:1, reason:'checkmate' });
  assert.deepEqual(ended.boards.B.legalMoves, []);
  play(mate.Bw, 0, 'd2d4');
  assert.equal((await mate.Bw.client.take('rejected')).code, 'not_playing');
});

test('pre-game leave frees a non-host seat, and cancelling releases no resumable match', async t => {
  const local = await setup(t);
  const aw = await local.create();
  const ab = await local.join(aw.room, 'Ab');
  await aw.client.take('state', s => s.seats.Ab.occupied);
  ab.client.send({ type:'leave', room:aw.room });
  assert.deepEqual(await ab.client.take('left'), { type:'left', room:aw.room });
  await aw.client.take('state', s => s.seats.Bb.online === false && !s.seats.Ab.occupied);
  const next = await local.join(aw.room, 'Ab');
  assert.notEqual(next.token, ab.token);
  ab.client.send({ type:'move', room:aw.room, boardRevision:0, uci:'e7e5' });
  assert.equal((await ab.client.take('rejected')).code, 'not_seated');
  aw.client.send({ type:'cancel', room:aw.room });
  const cancelled = await next.client.take('state', s => s.status === 'cancelled');
  assert.equal(cancelled.end.reason, 'host_cancelled');
  const elsewhere = await local.connect();
  elsewhere.send({ type:'resume', format, room:aw.room, token:aw.token });
  assert.equal((await elsewhere.take('rejected')).code, 'resume_failed');
});

test('promoted capture is transferred as pawn; a pawn dropped on its second rank can advance two squares', async t => {
  const local = await setup(t, { makeMatch: () => createTandemMatch({
    A: '1r5k/P7/8/8/8/8/8/K7[] w - - 0 1',
    B: '7k/8/8/8/8/8/8/K7[] w - - 0 1',
  }) });
  const { Aw, Ab, Bw, Bb } = await local.full();
  play(Aw, 0, 'a7a8q');
  const promoted = await Ab.client.take('state', s => s.boards.A.revision === 1);
  assert.equal(promoted.boards.A.cells.a8.promoted, true);
  play(Ab, 1, 'b8a8');
  const pawn = await Bw.client.take('state', s => s.boards.B.pockets.w.P === 1);
  assert.deepEqual(pawn.transfer, { piece:'P', from:'A', to:'B', color:'w' });
  assert.equal(pawn.boards.B.pockets.w.Q, undefined);
  assert.ok(pawn.boards.B.legalMoves.includes('P@c2'));
  play(Bw, 0, 'P@c2');
  await Bb.client.take('state', s => s.boards.B.revision === 1);
  play(Bb, 1, 'h8h7');
  const second = await Bw.client.take('state', s => s.boards.B.revision === 2);
  assert.ok(second.boards.B.legalMoves.includes('c2c4'));
  play(Bw, 2, 'c2c4');
  const final = await Bb.client.take('state', s => s.boards.B.revision === 3);
  assert.equal(final.boards.B.cells.c4.type, 'P');
});

test('blockable check is not mate even without transferable material; the waiting clock can flag', async t => {
  const local = await setup(t, { makeMatch: () => createTandemMatch({
    A: '7k/8/8/8/8/8/7r/K6r[] w - - 0 1', B: '7k/8/8/8/8/8/8/K7[] w - - 0 1',
  }) });
  const { Aw, Bw } = await local.full();
  assert.equal(Aw.initial.boards.A.waiting, true);
  assert.equal(Aw.initial.boards.A.check, true);
  assert.deepEqual(Aw.initial.boards.A.legalMoves, []);
  local.advance(1000);
  play(Bw, 0, 'a1b1');
  await Aw.client.take('state', s => s.boards.B.revision === 1);
  local.advance(179000);
  const end = await Bw.client.take('state', s => s.status === 'ended');
  assert.deepEqual(end.end, { board:'A', team:2, reason:'timeout' });
});
