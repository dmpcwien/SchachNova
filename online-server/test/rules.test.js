import test from 'node:test';
import assert from 'node:assert/strict';
import { chess960Fen, createGame, ONLINE_VARIANTS } from '../rules.js';

function setup(t, variant, fen) {
  const game = createGame(variant, { fen });
  t.after(() => game.dispose());
  return game;
}

test('all 960 positions are unique with opposite bishops and king between rooks', () => {
  const fens = new Set();
  for (let i = 0; i < 960; i++) {
    const fen = chess960Fen(i);
    const [placement, turn, rights] = fen.split(' ');
    const [black, , , , , , , white] = placement.split('/');
    assert.equal(black, white.toLowerCase());
    assert.equal(turn, 'w');
    assert.notEqual(white.indexOf('B') % 2, white.lastIndexOf('B') % 2);
    assert.ok(white.indexOf('R') < white.indexOf('K') && white.indexOf('K') < white.lastIndexOf('R'));
    assert.equal(rights[0], 'ABCDEFGH'[white.lastIndexOf('R')]);
    assert.equal(rights[1], 'ABCDEFGH'[white.indexOf('R')]);
    const game = createGame('chess960', { index: i });
    try {
      assert.equal(game.fen(), fen);
      assert.ok(game.moves().length > 0);
    } finally { game.dispose(); }
    fens.add(fen);
  }
  assert.equal(fens.size, 960);
  assert.match(chess960Fen(518), /RNBQKBNR w HAha/);
});

test('Chess960 supports king-to-rook castle even when king does not change squares', t => {
  const game = setup(t, 'chess960', '4k3/8/8/8/8/8/8/R5KR w HA - 0 1');
  assert.ok(game.moves().includes('g1h1'));
  assert.equal(game.play('g1h1'), true);
  assert.match(game.fen(), /R4RK1 b/);
  assert.equal(game.outcome(), null);
});

test('third check independently wins, and snapshot has accurate countdown', t => {
  const game = setup(t, 'threecheck', '4k3/8/8/8/8/8/3R4/K7 w - - 1+3 0 1');
  assert.deepEqual(game.meta().checksRemaining, { white: 1, black: 3 });
  assert.equal(game.play('d2e2'), true);
  assert.deepEqual(game.meta().checksRemaining, { white: 0, black: 3 });
  assert.deepEqual(game.outcome(), { status: 'variant_win', winner: 'white', reason: 'third_check' });
});

test('king entering center, king explosion and loss of all Horde pawns end correctly', t => {
  for (const [variant, fen, move, outcome] of [
    ['kingofthehill', '7k/8/8/8/8/3K4/8/8 w - - 0 1', 'd3d4', ['white', 'hill_reached']],
    ['atomic', '7k/6p1/5B2/8/8/8/8/K7 w - - 0 1', 'f6g7', ['white', 'king_exploded']],
    ['horde', '7k/8/8/8/8/1r6/1P6/8 b - - 0 1', 'b3b2', ['black', 'horde_eliminated']],
  ]) {
    const game = setup(t, variant, fen);
    assert.equal(game.outcome(), null);
    assert.equal(game.play(move), true);
    assert.deepEqual(game.outcome(), { status: 'variant_win', winner: outcome[0], reason: outcome[1] });
    if (variant === 'atomic') assert.doesNotMatch(game.fen().split(' ')[0], /k/);
  }
});

test('Racing Kings offers Black an equalizing turn if possible', t => {
  const tied = setup(t, 'racingkings', '8/K6k/8/8/8/8/8/8 w - - 0 1');
  assert.equal(tied.play('a7a8'), true);
  assert.equal(tied.outcome(), null);
  assert.equal(tied.play('h7h8'), true);
  assert.deepEqual(tied.outcome(), { status: 'draw', winner: null, reason: 'both_finished' });
  const won = setup(t, 'racingkings', '8/K7/7k/8/8/8/8/8 w - - 0 1');
  assert.equal(won.play('a7a8'), true);
  assert.deepEqual(won.outcome(), { status: 'variant_win', winner: 'white', reason: 'finish_reached' });
});

test('Crazyhouse supports every promotion, and captured promoted material returns as pawn', t => {
  const game = setup(t, 'crazyhouse', '1r5k/P7/8/8/8/8/8/K7[] w - - 0 1');
  for (const promotion of 'qrbn') assert.ok(game.moves().includes('a7a8' + promotion));
  assert.equal(game.play('a7a8'), false);
  assert.equal(game.play('a7a8q'), true);
  assert.match(game.fen(), /^Q~/);
  assert.equal(game.play('b8a8'), true);
  assert.deepEqual(game.meta().pockets, { white: {}, black: { P: 1 } });
  assert.equal(game.play('P@e4'), false);
  assert.equal(game.play('a1b1'), true);
  assert.equal(game.play('P@a1'), false);
  assert.equal(game.play('P@e4'), true);
  assert.deepEqual(game.meta().pockets, { white: {}, black: {} });
});

test('seeded playouts only emit transport-compatible moves and valid endings', () => {
  let prng = 71;
  function pick(length) {
    prng = (Math.imul(prng, 1_664_525) + 1_013_904_223) >>> 0;
    return prng % length;
  }
  for (const variant of ONLINE_VARIANTS) {
    for (let trial = 0; trial < 5; trial++) {
      const game = createGame(variant, { index: pick(960) });
      try {
        for (let i = 0; i < 160; i++) {
          const outcome = game.outcome();
          if (outcome) {
            assert.ok(['draw', 'checkmate', 'variant_win'].includes(outcome.status));
            assert.equal(outcome.winner === null, outcome.status === 'draw');
            break;
          }
          const moves = game.moves();
          assert.ok(moves.length > 0 && moves.length <= 512, variant);
          assert.equal(game.play(moves[pick(moves.length)]), true, variant);
          assert.match(game.fen(), / [wb] /);
          assert.doesNotThrow(() => game.meta());
        }
      } finally { game.dispose(); }
    }
  }
});

test('Five-Check countdown ends on the fifth check, not the fourth', t => {
  const close = setup(t, 'fivecheck', '4k3/8/8/8/8/8/3R4/K7 w - - 2+5 0 1');
  assert.deepEqual(close.meta().checksRemaining, { white:2, black:5 });
  assert.equal(close.play('d2e2'), true);
  assert.deepEqual(close.meta().checksRemaining, { white:1, black:5 });
  assert.equal(close.outcome(), null);
  const win = setup(t, 'fivecheck', '4k3/8/8/8/8/8/3R4/K7 w - - 1+5 0 1');
  assert.equal(win.play('d2e2'), true);
  assert.deepEqual(win.meta().checksRemaining, { white:0, black:5 });
  assert.deepEqual(win.outcome(), { status:'variant_win', winner:'white', reason:'fifth_check' });
});

test('Antichess forces captures, permits king promotion, and rewards shedding pieces or having no move', t => {
  const forced = setup(t, 'antichess', '7p/8/8/8/8/1r6/1P6/8 b - - 0 1');
  assert.deepEqual(forced.moves(), ['b3b2']);
  assert.equal(forced.play('h8h7'), false);
  assert.equal(forced.play('b3b2'), true);
  assert.deepEqual(forced.outcome(), {status:'variant_win',winner:'white',reason:'no_pieces'});
  const promote = setup(t, 'antichess', '8/P6p/8/8/8/8/8/K6k w - - 0 1');
  for(const kind of 'kqrbn') assert.ok(promote.moves().includes('a7a8'+kind));
  assert.equal(promote.play('a7a8k'), true);
  assert.match(promote.fen(), /^K~7\//);
  assert.equal(promote.outcome(), null);
  const standard = setup(t, 'standard', '8/P6p/8/8/8/8/8/K6k w - - 0 1');
  assert.equal(standard.play('a7a8k'), false);
  const stuck = setup(t, 'antichess', '8/p7/P7/8/8/8/8/8 w - - 0 1');
  assert.deepEqual(stuck.outcome(), {status:'variant_win',winner:'white',reason:'no_legal_moves'});
});
