import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../rules.js';

// Christian Freeling's game: https://mindsports.nl/index.php/arena/grand-chess
// Creator's discussion of promotion: https://www.mindsports.nl/index.php/moving-forward-looking-back
const start = 'r8r/1nbqkcabn1/pppppppppp/10/10/10/10/PPPPPPPPPP/1NBQKCABN1/R8R';
const setup = (t, fen) => {
  const game = createGame('grand', fen ? { fen } : undefined);
  t.after(() => game.dispose());
  return game;
};
const from = (game, coordinate) => game.moves().filter(uci => uci.startsWith(coordinate)).sort();
const legal = (game, moves) => moves.forEach(uci => assert.ok(game.moves().includes(uci), uci));
const illegal = (game, moves) => moves.forEach(uci => assert.ok(!game.moves().includes(uci), uci));

test('Grand Chess starts on 10×10 with free corner rooks and first double-steps only', t => {
  const game = setup(t);
  assert.equal(game.fen().split(' ').slice(0, 4).join(' '), start + ' w - -');
  legal(game, ['a3a4', 'a3a5', 'j3j4', 'j3j5', 'a1b1', 'j1i1']);
  illegal(game, ['a3a6', 'j3j6']);
  for (const move of ['a3a4', 'j8j7']) assert.equal(game.play(move), true);
  assert.deepEqual(from(game, 'a4'), ['a4a5']);
});

test('Grand Chess supports en passant on both sides and rank-10 UCI', t => {
  const white = setup(t, '4k5/10/10/10/10/4p5/10/3P6/10/K9 w - - 0 1');
  assert.equal(white.play('d3d5'), true);
  assert.equal(white.fen().split(' ')[3], 'd4');
  legal(white, ['e5d4', 'e10d10']);
  assert.equal(white.play('e5d4'), true);
  assert.equal(white.fen().split(' ')[0].split('/')[5], '10');
  assert.equal(white.fen().split(' ')[0].split('/')[6], '3p6');

  const black = setup(t, '4k5/10/4p5/10/3P6/10/10/10/10/K9 b - - 0 1');
  assert.equal(black.play('e8e6'), true);
  assert.equal(black.fen().split(' ')[3], 'e7');
  assert.equal(black.play('d6e7'), true);
  assert.equal(black.fen().split(' ')[0].split('/')[4], '10');
  assert.equal(black.fen().split(' ')[0].split('/')[3], '4P5');
});

test('Grand Chess compound pieces are bishop+knight Cardinal and rook+knight Marshal', t => {
  const game = setup(t, '4k5/10/10/10/10/3A2C3/10/10/10/4K5 w - - 0 1');
  legal(game, ['d5f7', 'd5f6', 'g5j5', 'g5i6']);
  illegal(game, ['d5d8', 'g5j8']);
  const castle = setup(t, '4k5/10/10/10/10/10/10/10/10/R3K4R w - - 0 1');
  legal(castle, ['e1f1']);
  illegal(castle, ['e1a1', 'e1j1', 'e1c1', 'e1g1', 'e1h1']);
});

test('Grand Chess may stay a pawn on ranks eight and nine but promotes on ten', t => {
  const eight = setup(t, '8k1/10/10/4P5/10/10/10/10/1NB1KCABN1/R8R w - - 0 1');
  assert.deepEqual(from(eight, 'e7'), ['e7e8', 'e7e8q']);
  const nine = setup(t, '8k1/10/4P5/10/10/10/10/10/1NB1KCABN1/R8R w - - 0 1');
  assert.deepEqual(from(nine, 'e8'), ['e8e9', 'e8e9q']);
  const ten = setup(t, '8k1/4P5/10/10/10/10/10/10/1NB1KCABN1/R8R w - - 0 1');
  assert.deepEqual(from(ten, 'e9'), ['e9e10q']);
  assert.equal(ten.play('e9e10'), false);
  assert.equal(ten.play('e9e10a'), false);
  assert.equal(ten.play('e9e10q'), true);
  assert.match(ten.fen(), /^4Q~3k1\//);
});

test('Grand Chess cannot create extra pieces or advance a pawn to ten without a replacement', t => {
  const full = setup(t, '8k1/4P5/10/10/10/10/10/10/1NBQKCABN1/R8R w - - 0 1');
  assert.deepEqual(from(full, 'e9'), []);
  const choices = setup(t, '8k1/4P5/10/10/10/10/10/10/10/4K5 w - - 0 1');
  assert.deepEqual(from(choices, 'e9'), ['e9e10a','e9e10b','e9e10c','e9e10n','e9e10q','e9e10r']);
});
