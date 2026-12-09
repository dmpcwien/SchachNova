"use strict";
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const source=fs.readFileSync("app/src/main/assets/chess.js","utf8");
const {initial,legal,apply,chess960BackRank}=vm.runInNewContext(source.slice(0,source.indexOf("let premove=null"))+";({initial,legal,apply,chess960BackRank})",{variantMode:"chess960"});
const sq=s=>16*(8-Number(s[1]))+"abcdefgh".indexOf(s[0]);
assert.equal(chess960BackRank(518),"RNBQKBNR");
const unique=new Set();
for(let i=0;i<960;i++){
 const rank=chess960BackRank(i),start=initial(i);
 assert.match(rank,/R.*K.*R/);
 assert.equal((rank.lastIndexOf("B")-rank.indexOf("B"))%2,1);
 assert.equal(rank.toLowerCase(),start.b.slice(0,8).join(""));
 assert.equal(rank,start.b.slice(112,120).join(""));
 assert.equal(Object.keys(start.rookRights).length,4);
 unique.add(rank);
}
assert.equal(unique.size,960);
function pos(pieces,t=1,c=15){
 const b=Array(128).fill("."),rookRights={};
 for(const [where,piece] of Object.entries(pieces))b[sq(where)]=piece;
 for(const [color,king,rank] of [[1,"K","1"],[-1,"k","8"]]){
  const rook=king==="K"?"R":"r";
  for(let f=0;f<8;f++){
   const where=sq("abcdefgh"[f]+rank);
   if(b[where]===rook)rookRights[where]=(where>b.indexOf(king)?1:2)*(color===1?1:4);
  }
 }
 return {b,t,c,ep:-1,half:4,full:1,rookRights,chess960Index:474};
}
function find(s,from,to,flag="castle960"){return legal(s).find(m=>m[0]===sq(from)&&m[1]===sq(to)&&m[3]===flag);}
for(const c of [
  ["e1","h1","g1","f1"],["g1","h1","g1","f1"],["e1","f1","g1","f1"],
  ["f1","g1","g1","f1"],["d1","c1","c1","d1"],["e1","a1","c1","d1"],
  ["b1","a1","c1","d1"],["c1","a1","c1","d1"]
]){
 const [king,rook,kingTo,rookTo]=c,s=pos({[king]:"K",[rook]:"R",e8:"k"});
 const m=find(s,king,rook);assert(m,c.join(" "));
 const next=apply(s,m);
 assert.equal(next.b[sq(kingTo)],"K");assert.equal(next.b[sq(rookTo)],"R");
 assert.equal(next.b.filter(p=>p==="K"||p==="R").length,2);
 assert.equal(next.c&3,0);assert.equal(next.half,5,"Castling is not a capture");
 assert.equal(next.chess960Index,474);
 assert.equal(JSON.stringify(next.rookRights),JSON.stringify(s.rookRights));
}
assert(!find(pos({e1:"K",h1:"R",f1:"N",e8:"k"}),"e1","h1"));
assert(!find(pos({e1:"K",h1:"R",f8:"r",e8:"k"}),"e1","h1"));
assert(!find(pos({e1:"K",h1:"R",e7:"r",e8:"k"}),"e1","h1"));
assert(!find(pos({e1:"K",b1:"R",a1:"r",e8:"k"}),"e1","b1"),"Relocating b1 rook exposes destination c1");
assert(find(pos({e1:"K",h1:"R",h8:"r",e8:"k"}),"e1","h1"),"An attacked rook does not prevent castling");
const black=pos({e1:"K",b8:"k",d8:"r"},-1);
const blackCastle=find(black,"b8","d8");assert(blackCastle);
assert.equal(apply(black,blackCastle).b[sq("g8")],"k");
const rights=pos({e1:"K",h1:"R",e8:"k",h8:"r"},1);
const moved=apply(rights,find(rights,"h1","h8",""));
assert.equal(moved.c&5,0,"Moving/captured rooks must both lose castling rights");
assert.equal(moved.c&10,10);
const {standardMoves}=require("../app/src/main/assets/move-animator.js");
assert.deepEqual(standardMoves([sq("g1"),sq("h1"),"","castle960"]),[{from:sq("h1"),to:sq("f1")}]);
assert.deepEqual(standardMoves([sq("f1"),sq("g1"),"","castle960"]),[{from:sq("f1"),to:sq("g1")},{from:sq("g1"),to:sq("f1")}]);
console.log("Chess960: 960 unique starts, castling geometries, attack paths, rights, persistence-safe state and animation");
const archive=require("../app/src/main/assets/game-notation.js");
const file=archive.generate({variant:"chess960",timestamp:0,moves:[blackCastle],positions:[black,apply(black,blackCastle)]},{legal,checked:()=>false});
assert.match(file.text,/\[FEN "[^"]+ b .* 4 1"\]/);
assert.match(file.text,/b8d8/,"UCI_Chess960 castles onto the rook's original square");
