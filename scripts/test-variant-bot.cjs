"use strict";
const assert=require("node:assert/strict"),path=require("node:path");
const assets=path.join(__dirname,"../app/src/main/assets");
const bot=require(path.join(assets,"variant-bot.js"));
const variants=require(path.join(assets,"advanced-variants.js"));
const rules=require(path.join(assets,"fairy-rules.js"));
global.fetch=undefined;
const engine=require(path.join(assets,"advanced-variants-engine/ffish.js"));
const stable={level:15,now:()=>0,random:()=>0};
engine.onRuntimeInitialized=()=>void(async()=>{
 const ids=[...Object.keys(variants.hybrid),...Object.keys(variants.variants)];
 for(const id of ids){
  const game=rules.create(engine,id,{index:1});
  try{
   for(let i=0;i<4;i++){
    const before=game.fen(),moves=game.legalMoves();
    if(game.status().over)break;
    const move=await bot.choose(game,stable);
    assert.ok(moves.includes(move),id+" selected "+move);
    assert.equal(game.fen(),before,id+" analysis leaves position unchanged");
    assert.ok(game.play(move),id+" chosen move accepted");
   }
  }finally{game.dispose();}
 }
 async function fixture(id,fen,fn){
  const game=rules.create(engine,id,{fen});
  try{
   const before=game.fen(),move=await bot.choose(game,stable);
   assert.equal(game.fen(),before);await fn(game,move);
  }finally{game.dispose();}
 }
 await fixture("threecheck","4k3/8/8/8/8/8/R7/7K w - - 1+3 0 1",(g,move)=>{
  assert(g.play(move));assert.deepEqual(g.status(),{over:true,result:"1-0",check:true});
 });
 await fixture("crazyhouse","4k3/8/8/8/8/8/8/4K3[Q] w - - 0 1",(g,move)=>{
  assert.match(move,/^Q@[a-h][1-8]$/);
  assert(g.play(move));
 });
 await fixture("standard","7k/P7/8/8/8/8/8/7K w - - 0 1",(g,move)=>{
  assert.match(move,/^a7a8[qrbn]$/);
  assert(g.play(move));
 });
 await fixture("standard","7k/6Q1/6K1/8/8/8/8/8 b - - 0 1",(g,move)=>{
  assert.equal(move,null);assert.equal(g.status().result,"1-0");
 });
 const cancelled=rules.create(engine,"shogi");
 try{
  const controller=new AbortController(),before=cancelled.fen();let time=0,calls=0;
  const move=await bot.choose(cancelled,{
   level:20,signal:controller.signal,now:()=>time+=3,
   async yieldNow(){calls++;controller.abort();}
  });
  assert.equal(move,null);assert.equal(cancelled.fen(),before);assert.equal(calls,1);
 }finally{cancelled.dispose();}
 console.log(ids.length+" Bot-Varianten: vier autoritative Halbzüge je Variante; Crazyhouse-Einsetzen, Umwandlung, drittes Schach, Spielende und sichere Unterbrechung geprüft.");
})().catch(err=>{console.error(err);process.exitCode=1;});
