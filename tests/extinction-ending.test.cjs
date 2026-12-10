"use strict";
const assert=require("node:assert/strict");
const rules=require("../app/src/main/assets/fairy-rules.js");
const variantBot=require("../app/src/main/assets/variant-bot.js");
global.fetch=undefined;
const engine=require("../online-server/node_modules/ffish/ffish.js");
const testCases=[
 ["White takes Black's last rook with its last pawn","rn1qkbn1/1Ppppppp/8/8/8/8/N7/RNBQKB1R w KQq - 0 1","b7a8k","1-0","R"],
 ["Black takes White's last rook with its last pawn","rnbqkb1r/n7/8/8/8/8/1pPPPPPP/RN1QKBN1 b Qkq - 0 1","b2a1k","0-1","R"],
 ["White promotes its last pawn without removing a whole kind","1nbqkbnr/Pppppppp/8/8/8/8/8/RNBQKBNR w KQk - 0 1","a7a8k","0-1","P"],
 ["White captures last queen","rnbqkbnr/pppRpppp/8/8/8/8/PPPPPPPP/1NBQKBNR w kq - 0 1","d7d8","1-0","Q"],
];
engine.onRuntimeInitialized=()=>void(async()=>{
 for(const [name,fen,move,result,kind] of testCases){
   const b=rules.create(engine,"extinction",{fen});
   try{
    assert.equal(b.status().over,false,name);
    if(kind==="R"){
     const choice=await variantBot.choose(b,{variant:"extinction",level:20,now:()=>0,yieldNow:async()=>{}});
     assert.equal(choice.slice(0,4),move.slice(0,4),name+" bot chooses actual decisive capture");
     assert.equal(b.fen(),fen,name+" bot does not change board");
    }
    assert.ok(b.play(move),name);
    assert.deepEqual(b.status(),{over:true,result,check:false},name);
    assert.deepEqual(rules.extinctionEnding(b.fen()).missing,[kind],name);
    assert.deepEqual(b.legalMoves(),[],name);
    assert.ok(b.undo(),name);
    assert.equal(rules.extinctionEnding(b.fen()),null,name);
   }finally{b.dispose();}
 }
 assert.equal(rules.extinctionEnding("invalid-fen nope"),null);
 console.log("Extinction precedence matches both colors, lone pawn promotion loses, bot chooses actual wins.");
})().catch(err=>{console.error(err);process.exitCode=1;});
