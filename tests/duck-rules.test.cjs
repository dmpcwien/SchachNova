const assert=require("node:assert/strict");
const d=require("../app/src/main/assets/duck-rules.js");
const i=d.index,play=(s,a,b,p)=>d.playPiece(s,{from:i(a),to:i(b),promotion:p}),duck=(s,a)=>d.placeDuck(s,i(a));
function setup(entries,settings={}){
 const s={...d.initial(),rights:0,...settings};
 s.cells.fill(".");
 for(const [name,piece] of Object.entries(entries))s.cells[i(name)]=piece;
 return s;
}
let s=d.initial();
assert.equal(d.moves(s).length,20);
assert.equal(s.duck,-1);
assert.equal(d.playPiece(s,{to:i("e4")}),null);
assert.equal(duck(s,"e3"),null);
s=play(s,"e2","e4");
assert.equal(s.phase,"duck");
assert.equal(s.turn,1);
assert.equal(d.moves(s).length,0);
assert.equal(d.placements(s).length,32);
assert.equal(duck(s,"e4"),null);
s=duck(s,"e5");
assert.equal(s.turn,-1);
assert.equal(s.phase,"piece");
assert.equal(d.placements(s).length,0);
assert.equal(play(s,"e7","e5"),null);
s=play(s,"d7","d5");
assert.equal(duck(s,"e5"),null);
assert.equal(duck(s,"d7").turn,1);

// Blocker stops entrance, sliding, pawn single/double moves, and prevents capture.
s=setup({a1:"K",h8:"k",c1:"R",b1:"N",e2:"P"},{duck:i("c2")});
assert.equal(play(s,"c1","c2"),null);
assert.equal(play(s,"c1","c3"),null);
assert.ok(play(s,"b1","c3"),"Knight can jump past the duck");
assert.equal(play({...s,duck:i("c3")},"b1","c3"),null);
assert.equal(play({...s,duck:i("e3")},"e2","e4"),null);
assert.equal(play({...s,duck:i("e3")},"e2","e3"),null);

// No check restrictions: castling from check and through check is legal.
s=setup({e1:"K",h1:"R",a1:"R",e8:"r",f8:"r",h8:"k"},{rights:3,duck:i("d2")});
let c=play(s,"e1","g1");
assert.ok(c);
assert.equal(c.cells[i("g1")],"K");
assert.equal(c.cells[i("f1")],"R");
assert.equal(c.rights,0);
assert.ok(play(s,"e1","c1"));
assert.equal(play({...s,duck:i("b1")},"e1","c1"),null,"Hidden rook path also needs clearance");
assert.equal(play({...s,duck:i("f1")},"e1","g1"),null);
assert.equal(play(s,"h1","h2").rights,2,"Moving rook permanently changes rights");
assert.equal(play(setup({e1:"K",h1:"R",h8:"r",a8:"k"},{rights:5}),"h1","h8").rights,0,"Capturing rook removes its rights");
assert.equal(play(setup({e8:"k",a8:"r",e1:"K"},{turn:-1,rights:8}),"e8","c8").cells[i("d8")],"r");
assert.ok(play(setup({a1:"K",h8:"k",b8:"r"}),"a1","b1"),"A king may move into attack");

// En passant survives duck phase, but duck can occupy landing square.
s=setup({a1:"K",h8:"k",e2:"P",d4:"p"});
s=play(s,"e2","e4");
c=play(duck(s,"a2"),"d4","e3");
assert.equal(c.cells[i("e4")],".");
assert.equal(c.cells[i("e3")],"p");
assert.equal(play(duck(s,"e3"),"d4","e3"),null);
let late=play(duck(s,"a2"),"h8","h7");
assert.equal(late.ep,-1);
s=setup({a1:"K",h8:"k",e5:"P",d7:"p"},{turn:-1});
c=play(duck(play(s,"d7","d5"),"h7"),"e5","d6");
assert.equal(c.cells[i("d5")],".");
assert.equal(c.cells[i("d6")],"P");

// Promotions and terminal capture; kings can stand adjacent.
s=setup({a1:"K",h8:"k",b7:"P"});
assert.deepEqual(d.moves(s,i("b7")).map(m=>m.promotion),["q","r","b","n"]);
assert.equal(play(s,"b7","b8"),null);
assert.equal(play(s,"b7","b8","k"),null);
assert.equal(play(s,"b7","b8","n").cells[i("b8")],"N");
s=setup({a1:"K",h8:"k",b2:"q"},{turn:-1});
c=play(s,"b2","a1");
assert.deepEqual(c.result,{winner:-1,reason:"king"});
assert.equal(c.phase,"over");
assert.equal(duck(c,"h7"),null);
assert.ok(play(setup({a1:"K",b1:"k"}),"a1","b1").result);
s=setup({a8:"K",h8:"k",a7:"P",b7:"P"},{turn:-1,phase:"duck",duck:i("h7")});
c=duck(s,"b8");
assert.deepEqual(c.result,{winner:1,reason:"fowling"});
assert.equal(d.moves(c).length,0);
assert.equal(s.cells[i("b8")],".");
assert.equal(d.square(i("h1")),"h1");
assert.equal(i("i1"),-1);
// Deterministic playouts test combinations, clocks-independent turn order and state immutability.
let seed=20261209;
const pick=xs=>xs[(seed=(seed*1664525+1013904223)>>>0)%xs.length];
for(let game=0;game<12;game++){
 let state=d.initial();
 for(let turn=0;turn<90&&state.phase!=="over";turn++){
  const move=pick(d.moves(state));
  assert.ok(move,"A no-move position should already be terminal");
  const history=JSON.stringify(state);
  const piece=d.playPiece(state,move);
  assert.equal(JSON.stringify(state),history);
  assert.ok(piece);
  assert.equal(piece.turn,state.turn);
  assert.equal(piece.duck,state.duck);
  if(piece.phase==="over"){assert.equal(piece.result.reason,"king");break;}
  const free=d.placements(piece);
  assert.ok(free.length>0);
  assert.ok(!free.includes(piece.duck));
  const destination=pick(free);
  state=d.placeDuck(piece,destination);
  assert.equal(state.turn,-piece.turn);
  assert.equal(state.cells[state.duck],".");
  assert.ok(!d.moves(state).some(m=>m.to===state.duck));
 }
}
console.log("Duck Chess: mandatory two phases, blocker, both en passant colors, castling, promotion, king capture and fowling passed");
