import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,validUci} from '../rules.js';

// https://www.pychess.org/variants/capahouse
function withGame(fen,run){
  const game=createGame('capahouse',{fen});
  try {run(game);} finally {game.dispose();}
}
test('Capahouse captures a compound piece into the mover hand and can drop it once',()=>{
  withGame(undefined,g=>{
    assert.match(g.fen(),/^rnabqkbcnr\/pppppppppp\/10/);
    const line=['c1b3','c8b6','b3a5','h7h6','a5b6','h6h5'];
    for(const move of line) assert.equal(g.play(move),true,move);
    assert.deepEqual(g.meta().pockets,{white:{A:1},black:{}});
    assert.equal(g.play('A@f1'),false);
    assert.equal(g.play('C@f3'),false);
    assert.equal(g.play('A@f3'),true);
    assert.deepEqual(g.meta().pockets,{white:{},black:{}});
    assert.match(g.fen(),/\/5A4\//);
  });
  assert.equal(validUci('C@j4','capahouse'),true);
  assert.equal(validUci('A@f3','crazyhouse'),false);
  assert.equal(validUci('A@f3','capablanca'),false);
  assert.equal(validUci('K@f3','capahouse'),false);
});
test('Capahouse promotion is tracked, reverts to pawn, and pawn drops obey rank limits',()=>{
  withGame('2r6k/1P8/10/10/10/10/10/K9 w - - 0 1',g=>{
    assert.equal(g.play('b7b8c'),true);
    assert.match(g.fen(),/C~/);
    assert.equal(g.play('c8b8'),true);
    assert.deepEqual(g.meta().pockets,{white:{},black:{P:1}});
  });
  withGame('9k/10/10/10/10/10/10/K9[PAC] w - - 0 1',g=>{
    const moves=g.moves();
    assert.ok(moves.includes('A@j4') && moves.includes('C@j4') && moves.includes('P@j2'));
    assert.ok(!moves.includes('P@b1')&&!moves.includes('P@b8'));
    for(const move of ['P@j2','j8i8','j2j4']) assert.equal(g.play(move),true,move);
  });
  withGame('9k/10/10/10/10/10/10/5K4[R] w - - 0 1',g=>{
    for(const move of ['R@j1','j8i8']) assert.equal(g.play(move),true,move);
    assert.ok(!g.moves().includes('f1i1'));
  });
});
test('Capahouse allows a reserve interposition only where it stops check',()=>{
  withGame('k4r4/10/10/10/10/10/10/5K4[AC] w - - 0 1',g=>{
    assert.equal(g.play('A@a3'),false);
    assert.equal(g.play('C@f2'),true);
    assert.deepEqual(g.meta().pockets.white,{A:1});
  });
});
