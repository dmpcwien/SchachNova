import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { makeServer } from '../server.js';
import { ONLINE_VARIANTS } from '../rules.js';
import duck from '../../app/src/main/assets/online-duck-format.js';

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
      function index() { return inbox.findIndex(msg => (type === '*' || msg.type === type) && match(msg)); }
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

test('health endpoint, invite does not create, unsupported variants rejected; creator may choose black', async t => {
  const { connect, base } = await fixture(t);
  const response = await fetch(`http://${base}/healthz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal((await fetch(`http://${base}/game`)).status, 404);
  const stranger = await connect();
  stranger.send({ type: 'join', room: 'AAAAAAAAAA', variant: 'standard' });
  assert.equal((await stranger.get('rejected')).code, 'not_found');
  stranger.send({ type: 'create', color: 'white', variant: 'bughouse' });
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

test('stored variant is authoritative for each invitation, including old standard clients', async t => {
  const { connect } = await fixture(t);
  const oldClient = await connect();
  oldClient.send({ type: 'create', color: 'white' });
  assert.equal((await oldClient.get('joined')).variant, 'standard');
  const rooms = await Promise.all(ONLINE_VARIANTS.map(async variant => {
    const white = await connect();
    const black = await connect();
    white.send({ type: 'create', variant, color: 'white', boardFormat: 'rect-v1', extendedBoardFormat: 'rect-v2', extendedHandFormat:'hand-v1', duckFormat:'duck-v1', placementFormat:'placement-v1', extinctionFormat:'extinction-v1', fen: 'not accepted from clients' });
    const joined = await white.get('joined');
    assert.equal(joined.variant, variant);
    black.send({ type: 'join', room: joined.room, variant: variant === 'standard' ? 'atomic' : 'standard' });
    assert.equal((await black.get('rejected')).code, 'variant_mismatch');
    black.send({ type: 'join', room: joined.room, boardFormat: 'rect-v1', extendedBoardFormat: 'rect-v2', extendedHandFormat:'hand-v1', duckFormat:'duck-v1', placementFormat:'placement-v1', extinctionFormat:'extinction-v1' });
    const joinedB = await black.get('joined');
    assert.equal(joinedB.variant, variant);
    const [whiteState, blackState] = await Promise.all([
      white.get('state', m => m.status === 'playing'), black.get('state', m => m.status === 'playing'),
    ]);
    assert.equal(whiteState.fen, blackState.fen);
    assert.equal(whiteState.variant, variant);
    assert.ok(whiteState.legalMoves.length);
    assert.deepEqual(blackState.legalMoves, []);
    if (variant === 'horde') assert.doesNotMatch(whiteState.fen, /K/);
    if (variant === 'threecheck') assert.deepEqual(whiteState.checksRemaining, { white: 3, black: 3 });
    return { white, black, room: joined.room, variant, state: whiteState };
  }));
  assert.equal(new Set(rooms.map(room => room.room)).size, ONLINE_VARIANTS.length);
  await Promise.all(rooms.map(async ({ white, black, room, variant, state }) => {
    const primary = state.legalMoves[0];
    const uci = variant === 'duck' ? primary+','+duck.unpack(state.duckTargets[primary])[0] : primary;
    white.send({ type: 'move', room, revision: 0, uci });
    const moved = await black.get('state', m => m.revision === 1);
    assert.equal(moved.variant, variant);
    assert.notEqual(moved.fen, state.fen);
    assert.deepEqual(moved.moves, [uci]);
  }));
});

async function variantMatch(connect, variant) {
  const white = await connect();
  const black = await connect();
  white.send({ type: 'create', variant, color: 'white' });
  const a = await white.get('joined');
  black.send({ type: 'join', room: a.room });
  await black.get('joined');
  const m = state => state.status === 'playing';
  await Promise.all([white.get('state', m), black.get('state', m)]);
  return { white, black, room: a.room, token: a.token };
}

test('Crazyhouse capture, drop, duplicate revision and token reconnect stay consistent', async t => {
  const { connect } = await fixture(t);
  const { white, black, room, token } = await variantMatch(connect, 'crazyhouse');
  white.send({ type: 'move', room, revision: 0, uci: 'P@e4' });
  assert.equal((await white.get('rejected')).code, 'illegal_move');
  const line = ['e2e4', 'd7d5', 'e4d5', 'g8f6', 'P@e4'];
  for (const [revision, uci] of line.entries()) {
    const mover = revision % 2 === 0 ? white : black;
    mover.send({ type: 'move', room, revision, uci });
    if (revision === 4) mover.send({ type: 'move', room, revision, uci });
    const predicate = m => m.revision === revision + 1;
    const [a, b] = await Promise.all([white.get('state', predicate), black.get('state', predicate)]);
    assert.deepEqual(a.pockets, b.pockets);
    if (revision === 2 || revision === 3) assert.equal(a.pockets.white.P, 1);
    if (revision === 3) assert.ok(a.legalMoves.includes('P@e4'));
    if (revision === 4) {
      assert.deepEqual(a.pockets, { white: {}, black: {} });
      assert.deepEqual(a.moves, line);
      assert.equal((await mover.get('rejected')).code, 'stale_revision');
    }
  }
  await white.close();
  const reconnect = await connect();
  reconnect.send({ type: 'resume', room, token, variant: 'standard' });
  assert.equal((await reconnect.get('joined')).variant, 'crazyhouse');
  const resumed = await reconnect.get('state');
  assert.equal(resumed.revision, line.length);
  assert.deepEqual(resumed.moves, line);
  assert.deepEqual(resumed.pockets, { white: {}, black: {} });
});

test('two competing guests cannot occupy the same variant seat; center win is authoritative', async t => {
  const { connect } = await fixture(t);
  const white = await connect();
  const guests = [await connect(), await connect()];
  white.send({ type: 'create', variant: 'kingofthehill', color: 'white' });
  const a = await white.get('joined');
  for (const guest of guests) guest.send({ type: 'join', room: a.room });
  const results = await Promise.all(guests.map(peer =>
    peer.get('*', msg => ['joined', 'rejected'].includes(msg.type))));
  const winnerIndex = results.findIndex(x => x?.type === 'joined');
  assert.notEqual(winnerIndex, -1);
  assert.equal(results[1 - winnerIndex]?.code, 'room_full');
  const black = guests[winnerIndex];
  const line = ['e2e4', 'a7a6', 'e1e2', 'a6a5', 'e2d3', 'a5a4', 'd3d4'];
  for (const [revision, uci] of line.entries()) {
    const mover = revision % 2 === 0 ? white : black;
    mover.send({ type: 'move', room: a.room, revision, uci });
    const [state] = await Promise.all([
      white.get('state', m => m.revision === revision + 1),
      black.get('state', m => m.revision === revision + 1),
    ]);
    if (revision === line.length - 1) {
      assert.equal(state.status, 'variant_win');
      assert.equal(state.reason, 'hill_reached');
      assert.equal(state.winner, 'white');
      assert.deepEqual(state.legalMoves, []);
    }
  }
  black.send({ type: 'move', room: a.room, revision: line.length, uci: 'b7b6' });
  assert.equal((await black.get('rejected')).code, 'not_playing');
});

test('server reports only authoritative room modes; legacy clients ignore extra event', async t => {
  const { connect } = await fixture(t);
  const a = await connect();
  const catalog = await a.get('catalog');
  assert.equal(catalog.version, 1);
  assert.deepEqual(catalog.variants.map(item => item.id), ONLINE_VARIANTS);
  assert.ok(catalog.variants.every(item => item.width >= 6 && item.height >= 6 &&
    (item.notation === 'uci' || item.id === 'duck' && item.notation === 'uci-duck' || item.id === 'placement' && item.notation === 'uci-placement' || item.id === 'extinction' && item.notation === 'uci-extinction') && ['PNBRQK','PNBRQKAC','PNBRQKJ','PNRQK'].includes(item.symbols)));
  assert.equal(catalog.variants.find(item => item.id === 'crazyhouse').reserves, true);
  a.send({type:'create',color:'white'});
  assert.equal((await a.get('joined')).variant, 'standard');
});

test('Berolina matches retain their two-square en passant field through resume', async t => {
  if (!ONLINE_VARIANTS.includes('berolina')) return t.skip('expanded shared registry not installed');
  const { connect } = await fixture(t);
  const { white, black, room, token } = await variantMatch(connect, 'berolina');
  white.send({type:'move',room,revision:0,uci:'c2c4'});
  assert.equal((await white.get('rejected')).code, 'illegal_move');
  white.send({type:'move',room,revision:0,uci:'c2e4'});
  const moved = await black.get('state', m => m.revision === 1);
  assert.match(moved.fen, / b KQkq d3e4 /);
  await white.close();
  const resumed = await connect();
  resumed.send({type:'resume',room,token});
  assert.equal((await resumed.get('joined')).variant, 'berolina');
  assert.equal((await resumed.get('state')).fen,moved.fen);
});

test('older clients cannot reserve an unrepresentable new board; updated guests and resume can', async t => {
  const { connect } = await fixture(t);
  const old = await connect(), host = await connect(), guest = await connect();
  old.send({type:'create',color:'white',variant:'capablanca'});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  host.send({type:'create',color:'white',variant:'capablanca',boardFormat:'rect-v1'});
  const { room, token } = await host.get('joined');
  old.send({type:'join',room});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  guest.send({type:'join',room,boardFormat:'rect-v1'});
  assert.equal((await guest.get('joined')).role,'black');
  await host.get('state', m=>m.status==='playing');
  host.send({type:'move',room,revision:0,uci:'j2j4'});
  const moved = await guest.get('state',m=>m.revision===1);
  assert.deepEqual(moved.moves,['j2j4']);
  await host.close();
  old.send({type:'resume',room,token});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  const current = await connect();
  current.send({type:'resume',room,token,boardFormat:'rect-v1'});
  assert.equal((await current.get('joined')).role,'white');
  assert.equal((await current.get('state')).fen,moved.fen);
});

test('Duck Chess seats require protocol agreement and only full compound turns mutate the room', async t => {
  const { connect } = await fixture(t);
  const white = await connect(), black = await connect(), old = await connect();
  old.send({ type:'create', variant:'duck', color:'white' });
  assert.equal((await old.get('rejected')).code, 'client_update_required');
  white.send({ type:'create', variant:'duck', color:'white', duckFormat:'duck-v1' });
  const a = await white.get('joined');
  old.send({ type:'join', room:a.room, boardFormat:'rect-v1' });
  assert.equal((await old.get('rejected')).code, 'client_update_required');
  black.send({ type:'join', room:a.room, duckFormat:'duck-v1' });
  assert.equal((await black.get('joined')).variant, 'duck');
  const start = await white.get('state', m => m.status === 'playing');
  const guest = await black.get('state', m => m.status === 'playing');
  assert.equal(start.legalMoves.length, 20);
  assert.equal(Object.keys(start.duckTargets).length,20);
  assert.equal(Object.values(start.duckTargets).reduce((n,m)=>n+duck.unpack(m).length,0),640);
  assert.ok(JSON.stringify(start).length < 2000, 'compound wire remains compact');
  assert.equal(start.duckSquare, null);
  assert.deepEqual(guest.duckTargets, {});
  for (const uci of ['e2e4','e2e4,e4','e2e4,a1']) {
    white.send({ type:'move', room:a.room, uci, revision:0 });
    assert.equal((await white.get('rejected')).code,'illegal_move');
  }
  black.send({ type:'move', room:a.room, uci:'e7e5,d5', revision:0 });
  assert.equal((await black.get('rejected')).code,'out_of_turn');
  white.send({ type:'move', room:a.room, uci:'e2e4,d5', revision:0 });
  const moved = await black.get('state', m=>m.revision===1);
  assert.equal(moved.fen,'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
  assert.equal(moved.duckSquare,'d5');
  assert.deepEqual(moved.moves,['e2e4,d5']);
  white.send({ type:'move', room:a.room, uci:'e2e4,d5', revision:0 });
  assert.equal((await white.get('rejected')).code,'stale_revision');
  black.send({ type:'move', room:a.room, uci:'d7d6,d5', revision:1 });
  assert.equal((await black.get('rejected')).code,'illegal_move');
  await white.close();
  old.send({ type:'resume', room:a.room, token:a.token });
  assert.equal((await old.get('rejected')).code,'client_update_required');
  old.send({ type:'resume', room:a.room, token:a.token, duckFormat:'duck-v1' });
  assert.equal((await old.get('joined')).revision,1);
  assert.equal((await old.get('state')).duckSquare,'d5');
  black.send({ type:'move', room:a.room, uci:'d7d6,e3', revision:1 });
  const resumed=await old.get('state',m=>m.revision===2);
  assert.equal(resumed.duckSquare,'e3');
  assert.deepEqual(resumed.moves,['e2e4,d5','d7d6,e3']);
});

test('extended Janus/Grand board capability gates create, join and resume without reserving a seat', async t => {
  const { connect } = await fixture(t);
  const old = await connect();
  for (const variant of ['janus','grand']) {
    const host = await connect(), guest = await connect();
    old.send({type:'create',color:'white',variant,boardFormat:'rect-v1'});
    assert.equal((await old.get('rejected')).code,'client_update_required');
    host.send({type:'create',color:'white',variant,boardFormat:'rect-v1',extendedBoardFormat:'rect-v2'});
    const {room,token}=await host.get('joined');
    old.send({type:'join',room,boardFormat:'rect-v1'});
    assert.equal((await old.get('rejected')).code,'client_update_required');
    guest.send({type:'join',room,boardFormat:'rect-v1',extendedBoardFormat:'rect-v2'});
    assert.equal((await guest.get('joined')).role,'black');
    await host.get('state',s=>s.status==='playing');
    await host.close();
    old.send({type:'resume',room,token,boardFormat:'rect-v1'});
    assert.equal((await old.get('rejected')).code,'client_update_required');
    const resumed=await connect();
    resumed.send({type:'resume',room,token,boardFormat:'rect-v1',extendedBoardFormat:'rect-v2'});
    assert.equal((await resumed.get('joined')).role,'white');
    assert.equal((await resumed.get('state')).variant,variant);
  }
  old.send({type:'create',color:'white',variant:'capablanca',boardFormat:'rect-v1'});
  assert.equal((await old.get('joined')).variant,'capablanca');
});

test('Capahouse requires the expanded hand capability and carries reserve state across reconnect', async t => {
  const {connect}=await fixture(t);
  const old=await connect(), white=await connect(), black=await connect();
  const oldCaps={boardFormat:'rect-v1',extendedBoardFormat:'rect-v2'};
  const caps={...oldCaps,extendedHandFormat:'hand-v1'};
  old.send({type:'create',color:'white',variant:'capahouse',...oldCaps});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  white.send({type:'create',color:'white',variant:'capahouse',...caps});
  const {room,token}=await white.get('joined');
  old.send({type:'join',room,...oldCaps});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  black.send({type:'join',room,...caps});
  assert.equal((await black.get('joined')).role,'black');
  await white.get('state',s=>s.status==='playing');
  const line=['c1b3','c8b6','b3a5','h7h6','a5b6','h6h5'];
  for(const [revision,uci] of line.entries()){
    (revision%2===0?white:black).send({type:'move',room,revision,uci});
    await white.get('state',s=>s.revision===revision+1);
  }
  await white.close();
  old.send({type:'resume',room,token,...oldCaps});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  const resumed=await connect();
  resumed.send({type:'resume',room,token,...caps});
  await resumed.get('joined');
  const before=await resumed.get('state',s=>s.revision===6);
  assert.deepEqual(before.pockets,{white:{A:1},black:{}});
  assert.ok(before.legalMoves.includes('A@f3'));
  resumed.send({type:'move',room,revision:6,uci:'A@f3'});
  const dropped=await black.get('state',s=>s.revision===7);
  assert.equal(dropped.moves.at(-1),'A@f3');
  assert.deepEqual(dropped.pockets,{white:{},black:{}});
});

test('placement-only wire negotiation blocks old clients and preserves setup through resume', async t => {
  const {connect}=await fixture(t);
  const old=await connect(), white=await connect(), black=await connect();
  const caps={placementFormat:'placement-v1'};
  const cat=await old.get('catalog');
  assert.equal(cat.variants.find(v=>v.id==='placement').notation,'uci-placement');
  old.send({type:'create',variant:'placement',color:'white',extendedHandFormat:'hand-v1'});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  white.send({type:'create',variant:'placement',color:'white',...caps});
  const {room,token}=await white.get('joined');
  old.send({type:'join',room});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  black.send({type:'join',room,...caps});
  await black.get('joined');
  white.send({type:'move',room,revision:0,uci:'K@e1'});
  const mid=await black.get('state',s=>s.revision===1);
  assert.equal(mid.turn,'black');
  assert.equal(mid.pockets.white.K,undefined);
  assert.ok(mid.legalMoves.includes('K@e8'));
  await white.close();
  old.send({type:'resume',room,token});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  old.send({type:'resume',room,token,...caps});
  assert.equal((await old.get('joined')).revision,1);
  const resumed=await old.get('state',s=>s.revision===1);
  assert.equal(resumed.fen,mid.fen);
  assert.deepEqual(resumed.moves,['K@e1']);
});

test('Extinction is gated from older clients and the last queen decides the room',async t=>{
  const {connect}=await fixture(t);
  const a=await connect(), b=await connect(), old=await connect();
  const caps={extinctionFormat:'extinction-v1'};
  const cat=await old.get('catalog');
  assert.equal(cat.variants.find(v=>v.id==='extinction').notation,'uci-extinction');
  old.send({type:'create',variant:'extinction',color:'white'});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  a.send({type:'create',variant:'extinction',color:'white',...caps});
  const {room,token}=await a.get('joined');
  old.send({type:'join',room});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  b.send({type:'join',room,...caps});
  await b.get('joined');
  for(const [revision,uci] of ['e2e4','d7d5','e4d5','d8d5','b1c3','a7a6','c3d5'].entries()){
    const current=revision%2?b:a, other=revision%2?a:b;
    current.send({type:'move',room,revision,uci});
    const snapshot=await other.get('state',s=>s.revision===revision+1);
    if(revision<6)assert.equal(snapshot.status,'playing');
    else{
      assert.equal(snapshot.status,'variant_win');
      assert.equal(snapshot.reason,'kind_extinguished');
      assert.equal(snapshot.winner,'white');
      assert.equal(snapshot.fen.split(' ')[0].includes('q'),false);
      assert.equal(snapshot.fen.split(' ')[0].includes('k'),true,"no royal-kings shortcut");
    }
  }
  await a.close();
  old.send({type:'resume',room,token});
  assert.equal((await old.get('rejected')).code,'client_update_required');
  old.send({type:'resume',room,token,...caps});
  assert.equal((await old.get('joined')).revision,7);
});
