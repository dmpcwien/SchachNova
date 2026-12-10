import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,validUci} from '../rules.js';

const setup = 'R@a1 R@a8 N@b1 N@b8 B@c1 B@c8 Q@d1 Q@d8 K@e1 K@e8 B@f1 B@f8 N@g1 N@g8 R@h1 R@h8'.split(' ');
test('placement alternates 16 orthodox placements, then allows White to move and Black to capture without reserve', () => {
  const b=createGame('placement');
  try {
    assert.match(b.fen(), /8\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/8\[/);
    assert.deepEqual(b.meta().pockets.white,{K:1,Q:1,R:2,B:2,N:2});
    assert.equal(b.play('e2e4'),false);
    assert.equal(b.play('K@e2'),false);
    for(const [i,m] of setup.entries()){
      assert.equal(b.turn(),i%2?'black':'white');
      assert.ok(b.moves().every(uci=>/^[NBRQK]@[a-h][18]$/.test(uci)));
      assert.equal(b.outcome(),null);
      if(i===6)assert.equal(b.play('B@e1'),false,"same-colored Bishop square unavailable");
      assert.ok(b.play(m),m);
    }
    assert.match(b.fen(),/\[\] w KQkq - 0 9$/);
    for(const m of ['e2e4','d7d5','e4d5','d8d5'])assert.ok(b.play(m),m);
    assert.deepEqual(b.meta().pockets,{white:{},black:{}});
    assert.equal(b.play('K@e1'),false);
  } finally {b.dispose();}
  assert.equal(validUci('K@e1','crazyhouse'),false);
  assert.equal(validUci('K@j8','capahouse'),false);
  assert.equal(validUci('P@a1','placement'),false);
  assert.equal(validUci('K@e4','placement'),false);
});

test('castling rights require orthodox monarch and matching corner rook', () => {
  const b=createGame('placement');
  try {
    for(const m of setup.map(m=>({ 'Q@d1':'Q@e1','K@e1':'K@d1' })[m]??m))assert.ok(b.play(m),m);
    assert.match(b.fen(),/\[\] w kq - 0 9$/);
    assert.equal(b.moves().some(m=>m.startsWith('K@')),false);
  } finally {b.dispose();}
});
