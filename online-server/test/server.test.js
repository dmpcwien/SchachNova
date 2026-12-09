import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { makeServer } from '../server.js';

async function fixture(t, options) {
  const { server, close } = makeServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(close);
  const base = `127.0.0.1:${server.address().port}`;

  async function connect() {
    const ws = new WebSocket(`ws://${base}/game`);
    const inbox = [];
    let listener = () => {};
    ws.on('message', data => {
      inbox.push(JSON.parse(data.toString()));
      listener();
    });
    await once(ws, 'open');
    async function get(type, match = () => true) {
      function index() { return inbox.findIndex(msg => msg.type === type && match(msg)); }
      if (index() < 0) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            reject(new Error(`Timed out waiting for ${type}; queued: ${JSON.stringify(inbox)}`));
          }, 1200);
          listener = () => {
            if (index() < 0) return;
            listener = () => {};
            clearTimeout(timer);
            resolve();
          };
        });
      }
      return inbox.splice(index(), 1)[0];
    }
    return {
      get, ws,
      send: data => ws.send(JSON.stringify(data)),
      close: async () => { const closed = once(ws, 'close'); ws.close(); await closed; },
    };
  }
  return { connect, base };
}

async function setup(connect, color = 'white') {
  const creator = await connect();
  const invited = await connect();
  creator.send({ type: 'create', variant: 'standard', color });
  const a = await creator.get('joined');
  assert.match(a.room, /^[A-F0-9]{10}$/);
  assert.match(a.token, /^[a-f0-9]{64}$/);
  assert.equal(a.revision, 0);
  assert.equal(a.role, color);
  const waiting = await creator.get('state');
  assert.deepEqual(waiting.online, { white: color === 'white', black: color === 'black' });
  assert.equal(waiting.status, 'waiting');
  assert.deepEqual(waiting.legalMoves, []);
  invited.send({ type: 'join', room: a.room, variant: 'standard' });
  const b = await invited.get('joined');
  assert.equal(b.room, a.room);
  assert.notEqual(a.role, b.role);
  assert.notEqual(a.token, b.token);
  const full = state => state.online.white && state.online.black;
  const aa = await creator.get('state', full);
  const bb = await invited.get('state', full);
  assert.equal(aa.status, 'playing');
  assert.equal(bb.status, 'playing');
  assert.equal(aa.fen, bb.fen);
  assert.equal('token' in aa, false);
  assert.equal('token' in bb, false);
  const white = color === 'white' ? creator : invited;
  const black = color === 'black' ? creator : invited;
  const whiteState = color === 'white' ? aa : bb;
  const blackState = color === 'black' ? aa : bb;
  assert.equal(whiteState.legalMoves.length, 20);
  assert.deepEqual(blackState.legalMoves, []);
  return { white, black, creator, invited, room: a.room, a, b };
}

test('health endpoint, invite does not create, nonstandard unavailable; creator may choose black', async t => {
  const { connect, base } = await fixture(t);
  const response = await fetch(`http://${base}/healthz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal((await fetch(`http://${base}/game`)).status, 404);
  const stranger = await connect();
  stranger.send({ type: 'join', room: 'AAAAAAAAAA', variant: 'standard' });
  assert.equal((await stranger.get('rejected')).code, 'not_found');
  stranger.send({ type: 'create', color: 'white', variant: 'chess960' });
  assert.equal((await stranger.get('rejected')).code, 'variant_unsupported');
  const { room } = await setup(connect, 'black');
  stranger.send({ type: 'join', room, variant: 'standard' });
  assert.equal((await stranger.get('rejected')).code, 'room_full');
  stranger.send({ type: 'move', room, revision: 0, uci: 'e2e4' });
  assert.equal((await stranger.get('rejected')).code, 'not_seated');
});

test('server rejects out-of-turn, illegal and stale moves and emits checkmate only once', async t => {
  const { connect } = await fixture(t);
  const { white, black, room } = await setup(connect);
  black.send({ type: 'move', room, revision: 0, uci: 'e7e5' });
  assert.equal((await black.get('rejected')).code, 'out_of_turn');
  for (const uci of ['f2f5', 'e2e4q']) {
    white.send({ type: 'move', room, revision: 0, uci });
    assert.equal((await white.get('rejected')).code, 'illegal_move');
  }
  const line = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  for (const [revision, uci] of line.entries()) {
    const mover = revision % 2 === 0 ? white : black;
    mover.send({ type: 'move', room, revision, uci });
    const [whiteState, blackState] = await Promise.all([
      white.get('state', msg => msg.revision === revision + 1),
      black.get('state', msg => msg.revision === revision + 1),
    ]);
    assert.deepEqual(whiteState.moves, line.slice(0, revision + 1));
    assert.deepEqual(whiteState.moves, blackState.moves);
    assert.equal(whiteState.fen, blackState.fen);
    const moverState = revision % 2 === 0 ? whiteState : blackState;
    assert.deepEqual(moverState.legalMoves, []);
    if (revision === 0) {
      white.send({ type: 'move', room, revision: 0, uci: 'f2f3' });
      assert.equal((await white.get('rejected')).code, 'stale_revision');
      assert.equal((await white.get('state', state => state.revision === 1)).revision, 1);
    }
    if (revision === 3) {
      assert.equal(whiteState.status, 'checkmate');
      assert.equal(whiteState.reason, 'checkmate');
      assert.equal(whiteState.winner, 'black');
      assert.deepEqual(whiteState.legalMoves, []);
    }
  }
  white.send({ type: 'resign', room, revision: 4 });
  assert.equal((await white.get('rejected')).code, 'not_playing');
  black.send({ type: 'move', room, revision: 4, uci: 'e8d8' });
  assert.equal((await black.get('rejected')).code, 'not_playing');
});

test('disconnect, authenticated seat resume, active-session replacement, and resignation', async t => {
  const { connect } = await fixture(t);
  const { white, black, room, a } = await setup(connect);
  white.send({ type: 'move', room, revision: 0, uci: 'e2e4' });
  await white.get('state', state => state.revision === 1);
  await black.get('state', state => state.revision === 1);
  await white.close();
  assert.equal((await black.get('opponent_left')).role, 'white');
  assert.deepEqual((await black.get('state', state => !state.online.white)).online, { white: false, black: true });

  const absent = await connect();
  absent.send({ type: 'resume', room, token: '0'.repeat(64) });
  assert.equal((await absent.get('rejected')).code, 'resume_failed');
  absent.send({ type: 'join', room, variant: 'standard' });
  assert.equal((await absent.get('rejected')).code, 'room_full');
  absent.send({ type: 'resume', room, token: a.token });
  assert.equal((await absent.get('joined')).role, 'white');
  assert.deepEqual((await absent.get('state')).moves, ['e2e4']);
  assert.equal((await black.get('opponent_joined')).role, 'white');

  const replacement = await connect();
  const replaced = once(absent.ws, 'close');
  replacement.send({ type: 'resume', room, token: a.token });
  assert.equal((await replacement.get('joined')).revision, 1);
  const [code] = await replaced;
  assert.equal(code, 1008);
  replacement.send({ type: 'resign', room, revision: 1 });
  const end = await black.get('state', state => state.status === 'resigned');
  assert.equal(end.winner, 'black');
  assert.equal(end.revision, 2);
});

test('first third repeated position resolves draws and rejects later moves', async t => {
  const { connect } = await fixture(t);
  const { white, black, room } = await setup(connect);
  const line = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
  for (const [revision, uci] of line.entries()) {
    const mover = revision % 2 === 0 ? white : black;
    mover.send({ type: 'move', room, revision, uci });
    const state = await mover.get('state', msg => msg.revision === revision + 1);
    assert.equal(state.status, revision === 7 ? 'draw' : 'playing');
    if (revision === 7) {
      assert.equal(state.winner, null);
      assert.equal(state.reason, 'threefold_repetition');
    }
  }
  white.send({ type: 'move', room, revision: 8, uci: 'b1c3' });
  assert.equal((await white.get('rejected')).code, 'not_playing');
});

test('capacity bounds, room expiry, malformed request and oversized frame', async t => {
  let now = 0;
  const { connect } = await fixture(t, { now: () => now, maxRooms: 1, roomTtlMs: 1800 });
  const { room, creator } = await setup(connect);
  const extra = await connect();
  extra.ws.send('{');
  assert.equal((await extra.get('rejected')).code, 'bad_message');
  extra.send({ type: 'create', variant: 'standard', color: 'white' });
  assert.equal((await extra.get('rejected')).code, 'capacity');
  now = 1801;
  extra.send({ type: 'join', room, variant: 'standard' });
  assert.equal((await extra.get('rejected')).code, 'not_found');
  assert.equal((await creator.get('rejected')).code, 'expired');
  extra.send({ type: 'create', variant: 'standard', color: 'white' });
  assert.notEqual((await extra.get('joined')).room, room);
  const closed = once(extra.ws, 'close');
  extra.ws.send('x'.repeat(2049));
  const [code] = await closed;
  // ws sends 1009 for a too-large frame; immediate server termination can instead surface 1006.
  assert.ok([1009, 1006].includes(code));
});

test('only the host can cancel an unaccepted invitation; cancellation is terminal', async t => {
  const { connect } = await fixture(t);
  const host = await connect();
  const visitor = await connect();
  host.send({ type: 'create', variant: 'standard', color: 'black' });
  const { room, token } = await host.get('joined');
  visitor.send({ type: 'cancel', room, revision: 0 });
  assert.equal((await visitor.get('rejected')).code, 'not_seated');
  host.send({ type: 'cancel', room, revision: 1 });
  assert.equal((await host.get('rejected')).code, 'stale_revision');
  host.send({ type: 'cancel', room, revision: 0 });
  const cancelled = await host.get('state', state => state.revision === 1);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.reason, 'host_cancelled');
  assert.equal(cancelled.winner, null);
  host.send({ type: 'cancel', room, revision: 1 });
  assert.equal((await host.get('rejected')).code, 'cannot_cancel');
  visitor.send({ type: 'join', variant: 'standard', room });
  assert.equal((await visitor.get('rejected')).code, 'not_found');
  await host.close();
  visitor.send({ type: 'resume', room, token });
  assert.equal((await visitor.get('joined')).revision, 1);
  assert.equal((await visitor.get('state')).status, 'cancelled');

  const match = await setup(connect);
  for (const peer of [match.white, match.black]) {
    peer.send({ type: 'cancel', room: match.room, revision: 0 });
    assert.equal((await peer.get('rejected')).code, 'cannot_cancel');
  }
});
