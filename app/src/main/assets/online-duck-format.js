/* Compact, platform-neutral Duck Chess transport built on the local rule engine. */
(function(root,factory){
 "use strict";
 if(typeof module!=="undefined"&&module.exports)module.exports=factory(require("./duck-rules.js"));
 else root.SchachNovaOnlineDuck=factory(root.SchachNovaDuckRules);
})(globalThis,D=>{
 "use strict";
 if(!D)return null;
 const capability="duck-v1", geom={width:8,height:8};
 const piecePattern=/^[a-h][1-8][a-h][1-8][qrbn]?$/;
 const turnPattern=/^([a-h][1-8][a-h][1-8][qrbn]?)(?:,([a-h][1-8]))?$/;
 const validPiece=uci=>typeof uci==="string"&&piecePattern.test(uci);
 function parseTurn(uci){
  const m=typeof uci==="string"&&turnPattern.exec(uci);
  return m?{piece:m[1],duck:m[2]||null}:null;
 }
 function action(piece){return {from:D.index(piece.slice(0,2)),to:D.index(piece.slice(2,4)),promotion:piece[4]||""};}
 function code(move){return D.square(move.from)+D.square(move.to)+(move.promotion||"");}
 function pack(targets){
  let bits=0n;
  for(const i of targets)bits|=1n<<BigInt((i>>4)*8+(i&7));
  return bits.toString(16).padStart(16,"0");
 }
 const zero="0000000000000000";
 function unpack(mask){
  if(typeof mask!=="string"||!/^[a-f0-9]{16}$/.test(mask))return null;
  const bits=BigInt("0x"+mask);
  return D.squares.filter((_,i)=>(bits & (1n << BigInt(i)))!==0n).map(D.square);
 }
 function options(state){
  return Object.fromEntries(D.moves(state).map(move=>{
   const next=D.playPiece(state,move);
   return [code(move),next.result?zero:pack(D.placements(next))];
  }));
 }
 function play(state,uci){
  const turn=parseTurn(uci);
  if(!turn)return null;
  const next=D.playPiece(state,action(turn.piece));
  if(!next)return null;
  if(next.result)return turn.duck===null?next:null;
  return turn.duck?D.placeDuck(next,D.index(turn.duck)):null;
 }
 function load(board,fen,duck){
  if(!Array.isArray(board)||board.length!==64||!board.every(x=>typeof x==="string"&&/^[.PNBRQKpnbrqk]$/.test(x))||
    typeof fen!=="string"||(duck!==null&&D.index(duck)<0))return null;
  const [,turn,castle,ep]=fen.split(" ");
  if(!/^[wb]$/.test(turn)||!/^(?:-|K?Q?k?q?)$/.test(castle)||!/^(-|[a-h][36])$/.test(ep))return null;
  const state=D.initial();
  D.squares.forEach((v,i)=>{state.cells[v]=board[i];});
  state.turn=turn==="w"?1:-1;
  state.rights=[..."KQkq"].reduce((bits,c,i)=>bits+(castle.includes(c)?1<<i:0),0);
  state.ep=D.index(ep);
  state.duck=D.index(duck);
  if(state.duck>=0&&state.cells[state.duck]!==".")return null;
  return state;
 }
 function preview(state,piece){
  if(!state||!validPiece(piece))return null;
  const next=D.playPiece(state,action(piece));
  return next&&!next.result?D.squares.map(index=>next.cells[index]):null;
 }
 function fen(state){
  const rows=[];
  for(let rank=0;rank<8;rank++){
   let text="",empty=0;
   for(let file=0;file<8;file++){
    const c=state.cells[rank*16+file];
    if(c===".")empty++;
    else { if(empty)text+=empty; empty=0; text+=c; }
   }
   rows.push(text+(empty||""));
  }
  const castle=[..."KQkq"].filter((_,i)=>state.rights&(1<<i)).join("")||"-";
  return rows.join("/")+" "+(state.turn===1?"w":"b")+" "+castle+" "+(D.square(state.ep)||"-")+" 0 1";
 }
 const duckSquare=state=>D.square(state.duck)||null;
 return Object.freeze({capability,geom,zero,validPiece,parseTurn,unpack,options,play,load,preview,fen,duckSquare,initial:D.initial});
});
