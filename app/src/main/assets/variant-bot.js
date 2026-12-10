"use strict";
/* Bounded asynchronous search over an isolated, authoritative variant position. */
(function(root,factory){
 const api=factory();
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 if(root.document)root.SchachNovaVariantBot=api;
})(typeof window==="undefined"?globalThis:window,function(){
 const values={p:100,n:305,b:325,r:510,q:925,k:0,a:730,c:700,e:270,h:590,m:240,s:245,g:460,l:250,f:215,j:570};
 const shogi={p:100,n:265,l:275,s:435,g:535,b:780,r:945,k:0};
 const xiangqi={p:100,n:410,b:215,a:200,c:410,r:900,k:0};
 const shatranj={p:100,n:320,b:140,r:550,q:160,k:0};
 const limits=[20,32,55,80,112,150,185,225];
 const widths=[4,5,6,8,10,12,16,20];
 const antichess=new Set(["antichess","giveaway","losers","suicide"]);
 const shogiNames=new Set(["shogi","minishogi","euroshogi","kyotoshogi","checkshogi","dobutsu"]);
 function evaluate(fen,variant){
  const [placement,turn,_,ep,counter]=fen.split(" ");
  const [layout,pocket=""]=placement.split("[");
  const rows=layout.split("/"),ranks=rows.length;
  const board=rows.map(rank=>Array.from(rank.matchAll(/\d+|\+?[A-Za-z]~?|\*/g),m=>m[0])
   .flatMap(token=>/^\d+$/.test(token)?Array(Number(token)).fill(""):[token]));
  const files=board[0].length;
  const defaultTable=shogiNames.has(variant)?shogi:variant==="xiangqi"||variant==="janggi"?xiangqi:
   variant==="shatranj"||variant==="chaturanga"?shatranj:values;
  const pieces=[];let material=0,advantage=0;
  for(let y=0;y<ranks;y++)for(let x=0;x<files;x++){
   const symbol=board[y]?.[x];
   if(!symbol||symbol==="*")continue;
   const lower=symbol.toLowerCase(),side=symbol===lower?-1:1,kind=lower.replace(/[+~]/g,"");
   const worth=(kind==="a"&&variant==="amazon"?1250:defaultTable[kind]??values[kind]??190)+(symbol.startsWith("+")?125:0);
   pieces.push({x,y,side,kind});
   material+=side*worth;
   const central=(files+ranks-2)/2-Math.abs(x-(files-1)/2)-Math.abs(y-(ranks-1)/2);
   if(kind==="p")advantage+=side*(side===1?ranks-1-y:y)*(variant==="horde"?17:9);
   if(["n","b"].includes(kind)&&!shogiNames.has(variant))advantage+=side*central*6;
   if(variant==="racingkings"&&kind==="k")advantage+=side*((ranks-1-y)**2)*65;
   if((variant==="hill"||variant==="kingofthehill")&&kind==="k")advantage+=side*central*60;
   if(antichess.has(variant)&&kind==="k")material+=side*170;
  }
  for(const symbol of pocket.replace("]","")){
   const lower=symbol.toLowerCase();if(!/^[a-z]$/.test(lower))continue;
   material+=(symbol===lower?-1:1)*(defaultTable[lower]??values[lower]??190)*.8;
  }
  if(variant==="threecheck"||variant==="fivecheck"){
   const match=/^(\d)\+(\d)$/.exec(counter??"");
   if(match)advantage+=(Number(match[2])**2-Number(match[1])**2)*80;
  }
  if(variant==="racingkings")material*=.46;
  if(antichess.has(variant))return -material-(turn==="w"?4:-4);
  return material+advantage;
 }
 const timestamp=()=>globalThis.performance?.now?.()??Date.now();
 const postpone=()=>new Promise(resolve=>setTimeout(resolve,0));
 function terminal(board,perspective,ply){
  const state=board.status();
  if(!state.over)return null;
  if(state.result!=="1-0"&&state.result!=="0-1")return 0;
  const winner=state.result==="1-0"?"w":"b";
  return (winner===perspective?1:-1)*(100000-ply);
 }
 async function choose(board,{variant="standard",level=9,signal,now=timestamp,yieldNow=postpone,random=Math.random}={}){
  if(signal?.aborted||terminal(board,board.turn(),0)!==null)return null;
  const perspective=board.turn(),root=board.legalMoves();
  if(!root.length)return null;
  if(root.length===1)return root[0];
  const tier=Math.min(7,Math.max(0,Math.round((Number(level)||0)/3))),beam=widths[tier];
  const maxNodes=limits[tier],deadline=now()+(tier<3?48:90),slice=6;
  let nodes=0,nextYield=now()+slice;
  const abort=Symbol("budget");
  const bounded=async()=>{
   if(signal?.aborted||nodes>=maxNodes||now()>deadline)throw abort;
   if(now()>=nextYield){await yieldNow();nextYield=now()+slice;if(signal?.aborted||now()>deadline)throw abort;}
  };
  const measure=()=>evaluate(board.fen(),variant)*(perspective==="w"?1:-1);
  // Preserve the rules position across all paths, including cancellation.
  const explored=[];
  async function search(depth,ply){
   await bounded();
   const end=terminal(board,perspective,ply);if(end!==null)return end;
   if(depth<=0)return measure();
   const moves=board.legalMoves();
   if(!moves.length)return measure();
   const maximizing=board.turn()===perspective;let best=maximizing?-Infinity:Infinity;
   // At the second ply the static board order is cheap and deterministic.
   for(const action of moves.slice(0,beam)){
    await bounded();nodes++;
    if(!board.play(action))continue;
    let score;
    try{score=await search(depth-1,ply+1);}
    finally{if(!board.undo())throw Error("Varianten-Analyse konnte Zug nicht zurücknehmen.");}
    best=maximizing?Math.max(score,best):Math.min(score,best);
   }
   return Number.isFinite(best)?best:measure();
  }
  let fallback=root[0],bestDepthOne=null;
  try{
   // One measured pass puts checking wins, captures and high-value drops first.
   // The engine supplies preserving move order, then evenly sample long drop lists.
   let ordered=root;
   if(root.length>Math.floor(maxNodes*.72)){
    const drop=root.filter(m=>m.includes("@")),normal=root.filter(m=>!m.includes("@"));
    const spend=Math.max(2,Math.floor(maxNodes*.55)),step=Math.max(1,Math.floor(drop.length/spend));
    const selected=drop.filter((_,i)=>i%step===0).slice(0,spend);
    ordered=[];
    for(let i=0;i<Math.max(normal.length,selected.length);i++){
     if(normal[i])ordered.push(normal[i]);
     if(selected[i])ordered.push(selected[i]);
    }
   }
   for(const action of ordered){
    await bounded();nodes++;
    if(!board.play(action))continue;
    let score;
    try{score=terminal(board,perspective,1)??measure();}
    finally{if(!board.undo())throw Error("Varianten-Analyse konnte Zug nicht zurücknehmen.");}
    if(score>=99999)return signal?.aborted?null:action;
    const candidate={action,score};
    explored.push(candidate);
    if(!bestDepthOne||candidate.score>bestDepthOne.score){bestDepthOne=candidate;fallback=action;}
   }
   explored.sort((a,b)=>b.score-a.score);
   if(tier===0){
    // Beginner still plays legally, but does not always choose the top static move.
    return explored[Math.min(explored.length-1,Math.floor(random()*Math.min(3,explored.length)))]?.action||fallback;
   }
   let best=null;
   for(const candidate of explored.slice(0,Math.min(beam,6))){
    await bounded();nodes++;
    if(!board.play(candidate.action))continue;
    let score;
    try{score=await search(1,1);}
    catch(error){if(error===abort)return signal?.aborted?null:best?.action||fallback;throw error;}
    finally{if(!board.undo())throw Error("Varianten-Analyse konnte Zug nicht zurücknehmen.");}
    if(!best||score>best.score)best={action:candidate.action,score};
    if(best)fallback=best.action;
   }
  }catch(error){if(error!==abort)throw error;}
  return signal?.aborted?null:fallback;
 }
 return Object.freeze({choose,evaluate});
});
