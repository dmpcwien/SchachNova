"use strict";
const assert=require("node:assert/strict");
const d=require("../app/src/main/assets/duck-rules.js");
const b=require("../app/src/main/assets/duck-bot.js");
const i=d.index;
function setup(entries,settings={}){
 const s={...d.initial(),rights:0,...settings};
 s.cells.fill(".");
 for(const [name,piece] of Object.entries(entries))s.cells[i(name)]=piece;
 return s;
}
let s=setup({a1:"K",h8:"k",b2:"q"},{turn:-1,duck:i("h7")});
let move=b.chooseTurn(s);
assert.deepEqual([move.from,move.to,move.duck],[i("b2"),i("a1"),null]);
let result=b.applyTurn(s,move);
assert.deepEqual(result.state.result,{winner:-1,reason:"king"});
assert.equal(result.actions.length,1);
assert.equal(b.applyTurn(s,{...move,duck:i("a2")}),null);
assert.equal(b.chooseTurn(result.state),null);
assert.equal(s.cells[i("a1")],"K");

// A turn that immobilizes the opponent is a loss, not a way to win.
s=setup({a8:"K",h8:"k",a7:"P",b7:"P"},{turn:-1,duck:i("h7")});
const losing={from:i("h8"),to:i("g8"),duck:i("b8")};
assert.deepEqual(b.applyTurn(s,losing).state.result,{winner:1,reason:"fowling"});
assert.equal(b.applyTurn(s,{...losing,duck:i("h7")}),null);
assert.equal(b.applyTurn(s,{...losing,duck:undefined}),null);
assert.notEqual(b.applyTurn(s,b.chooseTurn(s)).state.result?.winner,1);

// Black can only move its knight; a white rook will take the king unless
// the chosen duck square interposes on the a-file.
s=setup({a8:"k",b8:"p",b7:"p",a7:"P",c8:"n",a1:"R",h1:"K"},{turn:-1,duck:i("h7")});
for (const setup2 of [
 setup({a8:"k",b8:"p",b7:"p",c8:"n",a1:"R",h1:"K"},{turn:-1,duck:i("a6")}),
 s
]){
 const selected=b.chooseTurn(setup2);
 const after=b.applyTurn(setup2,selected);
 assert.ok(after&&(!after.state.result||after.state.result.winner===-1));
 assert.ok(!d.moves(after.state).some(reply=>after.state.cells[reply.to]==="k"));
}

for(let match=0;match<8;match++){
 s=d.initial();
 let seed=match*27+91;
 for(let turn=0;turn<40&&!s.result;turn++){
  const before=JSON.stringify(s);
  let move;
  if(turn%2===0){
   const moves=d.moves(s);
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;
   move=moves[seed%moves.length];
   const p=d.playPiece(s,move);
   const free=d.placements(p);
   move={...move,duck:p.result?null:free[seed%free.length]};
  }else{
   move=b.chooseTurn(s);
   assert.deepEqual(move,b.chooseTurn(s),"bot result should replay deterministically");
  }
  assert.ok(d.moves(s).some(m=>m.from===move.from&&m.to===move.to&&m.promotion===move.promotion));
  result=b.applyTurn(s,move);
  assert.ok(result);
  assert.equal(result.actions.length,move.duck===null?1:2);
  assert.equal(JSON.stringify(s),before);
  s=result.state;
 }
}
console.log("Duck bot: complete legal turns, king capture, fowling, blocker and deterministic playouts verified.");
