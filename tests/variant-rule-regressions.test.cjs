"use strict";
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const source=fs.readFileSync("app/src/main/assets/chess.js","utf8");
const rules=source.slice(0,source.indexOf("let premove=null"));
function setup(variantMode){
 return vm.runInNewContext(rules+"; ({initial,legal,apply,checked,key,insufficient,specialRaceResult})",{variantMode});
}
const sq=s=>16*(8-Number(s[1]))+"abcdefgh".indexOf(s[0]);
function pos(pieces,t=1,c=0){
 const b=Array(128).fill(".");
 for(const [where,piece] of Object.entries({e1:"K",e8:"k",...pieces}))b[sq(where)]=piece;
 return {b,t,c,ep:-1,half:0,full:1};
}
function move(engine,s,from,to,flag=""){
 return engine.legal(s).find(m=>m[0]===sq(from)&&m[1]===sq(to)&&m[3]===flag);
}
{
 const e=setup("hoppelpoppel"),s=pos({c3:"B",d3:"N",e4:"p",e2:"p",g6:"r"});
 assert(move(e,s,"c3","b4"));
 assert(move(e,s,"c3","e4"));
 assert(!move(e,s,"c3","d5"));
 assert(move(e,s,"d3","b4"));
 assert(move(e,s,"d3","e2"));
 assert(!move(e,s,"d3","f5"));
 assert(!move(e,s,"d3","g6"),"Diagonal capture cannot jump over e4");
 assert(e.checked(pos({e1:"K",f3:"b"}),1),"Enemy bishop threatens using a knight capture");
 assert(e.checked(pos({e1:"K",h4:"n"}),1),"Enemy knight threatens using a sliding bishop capture");
 assert(!e.insufficient(pos({c3:"B"})),"Do not apply orthodox material draws to compound movers");
}
for(const [pieces,turn,from,to,attacker,crossed,decoy] of [
 [{d2:"P",e4:"p",e3:".",e4:"p",e5:"p"},1,"d2","f4","e4","e3","e5"],
 [{f7:"p",e5:"P",e6:".",e4:"P"},-1,"f7","d5","e5","e6","e4"]
]){
 const e=setup("berolina"),s=pos(pieces,turn);
 const advance=move(e,s,from,to,"berolinaDouble");assert(advance);
 const next=e.apply(s,advance),capture=move(e,next,attacker,crossed,"berolinaEp");assert(capture);
 assert.equal(next.ep,sq(crossed));assert.equal(next.epPawn,sq(to));
 const after=e.apply(next,capture);
 assert.equal(after.b[sq(to)],".");assert.equal(after.b[sq(crossed)],turn===1?"p":"P");
 assert.equal(after.b[sq(decoy)],s.b[sq(decoy)]);
 assert.equal(after.ep,-1);
 assert.notEqual(e.key(next),e.key({...next,ep:-1}));
 assert.equal(move(e,{...next,epPawn:sq(decoy)},attacker,crossed,"berolinaEp"),undefined);
}
{
 const e=setup("torpedo"),s=pos({e4:"P",d6:"p"});
 const advance=move(e,s,"e4","e6","double");assert(advance);
 const next=e.apply(s,advance),capture=move(e,next,"d6","e5","ep");assert(capture);
 const after=e.apply(next,capture);
 assert.equal(after.b[sq("e6")],".");assert.equal(after.b[sq("e5")],"p");
}
{
 const e=setup("nocastling"),s=pos({a1:"R",h1:"R"},1,15);
 assert.equal(e.initial().c,0);
 assert(!move(e,s,"e1","g1","castle"));assert(!move(e,s,"e1","c1","castle"));
 assert.equal(e.apply(s,move(e,s,"a1","a2")).c,0);
 assert.equal(e.key(s),e.key({...s,c:0}));
}
console.log("Hoppel-Poppel, Berolina, Torpedo and no-castling regressions passed");
for(const variant of ["threecheck","fivecheck"]){
 const e=setup(variant),s=pos({a1:"R"});
 assert.equal(e.key(s),e.key({...s,given:[0,0]}));
 assert.notEqual(e.key(s),e.key({...s,given:[1,0]}),"Same board after a different number of checks is not repetition");
}
{
 const e=setup("horde"),start=e.initial();
 assert.equal(start.b.filter(p=>p==="P").length,36);
 assert(!start.b.includes("K"));
 assert.equal(start.c,12);
 const first=pos({e1:".",c1:"P",b3:"p"});
 const next=e.apply(first,move(e,first,"c1","c3","double"));
 assert.equal(next.ep,-1);assert(!move(e,next,"b3","c2","ep"));
 const second=pos({e1:".",c2:"P",b4:"p"});
 const next2=e.apply(second,move(e,second,"c2","c4","double"));
 assert(move(e,next2,"b4","c3","ep"));
 assert.equal(e.specialRaceResult(pos({e1:"."})),"Horde – Schwarz gewinnt");
 assert.equal(e.specialRaceResult(pos({e1:".",a8:"Q"})),"");
}
{
 const e=setup("racingkings"),start=e.initial();
 assert.equal(start.b[sq("a2")],"k");assert.equal(start.b[sq("h2")],"K");
 assert.equal(start.b.filter(p=>p!=="." ).length,16);
 assert.equal(start.c,0);
 const forbidden=pos({a1:"R"});
 assert(!move(e,forbidden,"a1","a8"),"Racing Kings forbids giving check");
 const tie=pos({e1:".",e8:".",a8:"K",h7:"k"},-1);
 assert.equal(e.specialRaceResult(tie),"");assert(move(e,tie,"h7","h8"));
 assert.equal(e.specialRaceResult(e.apply(tie,move(e,tie,"h7","h8"))),"Racing Kings – Remis");
 assert.equal(e.specialRaceResult(e.apply(tie,move(e,tie,"h7","h6"))),"Racing Kings – Weiß gewinnt");
 assert.equal(e.specialRaceResult(pos({e1:".",e8:".",a8:"K",h6:"k"},-1)),"Racing Kings – Weiß gewinnt");
 assert.equal(e.specialRaceResult(pos({e1:".",e8:".",a6:"K",h8:"k"})),"Racing Kings – Schwarz gewinnt");
}
console.log("Three-/Five-check repetition and Horde/Racing Kings rules passed");
