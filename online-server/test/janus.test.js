import test from 'node:test';
import assert from 'node:assert/strict';
import format from '../../app/src/main/assets/online-board-format.js';
import { createGame, supportsVariant, validUci } from '../rules.js';

// Deutscher Schachbund, Janus section: https://www.schachbund.de/news/alternative-schachvarianten.html
// Pinned ffish 0.7.10 uses J/j for Janus and e-file kings, not the legacy preview rank.
function setup(t, fen) {
  const g = createGame('janus', { fen });
  t.after(() => g.dispose());
  return g;
}

test('Janus exposes exactly a 10×8 board and the correct initial position', t => {
  assert.equal(supportsVariant('janus'), true);
  assert.deepEqual(format.geometry('janus'), {
    width: 10, height: 8, symbols: 'PNBRQKJ', promotions: 'qrbnj',
  });
  const g = setup(t);
  assert.match(g.fen(), /^rjnbkqbnjr\/pppppppppp\/10\/10\/10\/10\/PPPPPPPPPP\/RJNBKQBNJR w KQkq - 0 1$/);
  for (const move of ['a2a4', 'j2j4', 'b1a3', 'i1j3']) assert.ok(g.moves().includes(move), move);
  for (const move of ['a2a5', 'j2k3', 'j2j9', 'J@j3']) {
    assert.equal(g.play(move), false, move);
  }
  assert.equal(g.play('i1j3'), true);
  assert.equal(g.fen().split('/').at(-3), '9J');
});

test('Janus combines unobstructed diagonals with jumping knight moves', t => {
  const g = setup(t, '4k5/10/10/10/3J6/10/5P4/4K5 w - - 0 1');
  for (const move of ['d4f5', 'd4h8', 'd4e2', 'd4f6']) assert.ok(g.moves().includes(move), move);
  for (const move of ['d4g1', 'd4d7', 'd4f2']) assert.equal(g.play(move), false, move);
});

test('Janus castles to b/c or i/h on either rank, never through check', t => {
  for (const [fen, move, backRank, rankIndex] of [
    ['4k5/10/10/10/10/10/10/R3K4R w KQ - 0 1', 'e1b1', '1KR6R', 7],
    ['4k5/10/10/10/10/10/10/R3K4R w KQ - 0 1', 'e1i1', 'R6RK1', 7],
    ['r3k4r/10/10/10/10/10/10/4K5 b kq - 0 1', 'e8b8', '1kr6r', 0],
    ['r3k4r/10/10/10/10/10/10/4K5 b kq - 0 1', 'e8i8', 'r6rk1', 0],
  ]) {
    const g = setup(t, fen);
    assert.ok(g.moves().includes(move), move);
    assert.equal(g.play(move), true, move);
    assert.equal(g.fen().split(' ')[0].split('/')[rankIndex], backRank);
    assert.equal(g.fen().split(' ')[2], '-');
  }
  const shortAttacked = setup(t, '4k2r2/10/10/10/10/10/10/R3K4R w KQ - 0 1');
  assert.equal(shortAttacked.play('e1i1'), false);
  assert.ok(shortAttacked.moves().includes('e1b1'));
  const longAttacked = setup(t, '2rk6/10/10/10/10/10/10/R3K4R w KQ - 0 1');
  assert.equal(longAttacked.play('e1b1'), false);
  assert.ok(longAttacked.moves().includes('e1i1'));
  const blocked = setup(t, '4k5/10/10/10/10/10/10/R3KB3R w KQ - 0 1');
  assert.equal(blocked.play('e1i1'), false);
  assert.ok(blocked.moves().includes('e1b1'));
});

test('Janus allows a Janus promotion, not a Chancellor, in either color', t => {
  for (const [fen, prefix, promoted, rank] of [
    ['4k5/9P/10/10/10/10/10/4K5 w - - 0 1', 'j7j8', /J~?$/, 0],
    ['4k5/10/10/10/10/10/p9/4K5 b - - 0 1', 'a2a1', /^j~?/, 7],
  ]) {
    const g = setup(t, fen);
    assert.deepEqual(g.moves().filter(move => move.startsWith(prefix)).sort(),
      Array.from('bjnqr', type => prefix + type));
    for (const extra of ['a', 'c', 'k', '']) {
      assert.equal(g.play(prefix + extra), false, prefix + extra);
    }
    assert.equal(validUci(prefix + 'j', 'janus'), true);
    assert.equal(g.play(prefix + 'j'), true);
    assert.match(g.fen().split(' ')[0].split('/')[rank], promoted);
  }
});

test('Janus en passant works along the extra j-file', t => {
  const g = setup(t, '4k5/9p/10/8P1/10/10/10/4K5 b - - 0 1');
  assert.equal(g.play('j7j5'), true);
  assert.equal(g.fen().split(' ')[3], 'j6');
  assert.equal(g.play('i5j6'), true);
  assert.deepEqual(g.fen().split(' ')[0].split('/').slice(2, 4), ['9P', '10']);
});

test('one Janus alone can mate the opposing king in a corner', t => {
  const g = setup(t, '9k/10/10/10/6J3/10/10/K9 w - - 0 1');
  assert.equal(g.outcome(), null);
  assert.equal(g.play('g4h6'), true);
  assert.deepEqual(g.outcome(), { status: 'checkmate', winner: 'white', reason: 'checkmate' });
});
