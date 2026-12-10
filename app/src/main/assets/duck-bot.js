/* Offline heuristic opponent for Tim Paulden's two-part Duck Chess turns. */
(function(root,factory){
 "use strict";
 if(typeof module!=="undefined"&&module.exports)module.exports=factory(require("./duck-rules.js"));
 else root.SchachNovaDuckBot=factory(root.SchachNovaDuckRules);
})(globalThis,rules=>{
 "use strict";
 if(!rules)return null;
 const value={p:100,n:320,b:330,r:500,q:900,k:0,".":0};
 const WIN=100000;
 const limits=Object.freeze({piece:32,placements:18,total:576});
 const color=p=>p==="."?0:p===p.toUpperCase()?1:-1;
 const central=i=>7-Math.abs(3.5-(i&7))-Math.abs(3.5-(i>>4));
 const objective=(s,side)=>s.result?.winner===side?WIN:-WIN;

 function applyTurn(s,move){
  const piece=rules.playPiece(s,move);
  if(!piece)return null;
  const actions=[{type:"piece",from:move.from,to:move.to,promotion:move.promotion||""}];
  if(piece.result)return move.duck==null?{state:piece,actions}:null;
  if(!Number.isInteger(move.duck))return null;
  const complete=rules.placeDuck(piece,move.duck);
  if(!complete)return null;
  actions.push({type:"duck",to:move.duck});
  return {state:complete,actions};
 }
 function kingCapture(s,m,side){
  return s.cells[m.to]===(side===1?"k":"K");
 }
 function mobility(s,side){
  return rules.moves({...s,phase:"piece",turn:side});
 }
 // Include threatened slider lines before sampling ordinary duck placements,
 // otherwise a central heuristic can miss the only way to save a king.
 function criticalSquares(pending,side){
  const unblocked={...pending,duck:-1};
  const critical=new Set();
  for(const m of mobility(unblocked,-side)){
   if(!kingCapture(unblocked,m,-side))continue;
   if(!/[rbq]/i.test(pending.cells[m.from]))continue;
   const dr=Math.sign((m.to>>4)-(m.from>>4)),df=Math.sign((m.to&7)-(m.from&7)),step=16*dr+df;
   for(let p=m.from+step;p!==m.to;p+=step)critical.add(p);
  }
  return critical;
 }
 function evaluate(state,side){
  if(state.result)return objective(state,side);
  const responses=rules.moves(state);
  if(responses.some(m=>kingCapture(state,m,-side)))return -WIN+100;
  const own=mobility(state,side);
  let balance=0;
  for(const i of rules.squares){
   const p=state.cells[i],piece=p.toLowerCase(),sign=color(p)*side;
   if(sign===0)continue;
   balance+=sign*(value[piece]+(piece!=="k"?Math.round(central(i)*4):0));
  }
  const attacks=own.filter(m=>kingCapture(state,m,side)).length;
  return balance + 3*(own.length-responses.length) + Math.min(140,attacks*70);
 }
 function chooseTurn(s){
  if(s?.phase!=="piece"||s.result)return null;
  const side=s.turn;
  const legal=rules.moves(s);
  // A king capture ends the turn immediately; never try to place the duck.
  const instant=legal.find(m=>kingCapture(s,m,side));
  if(instant)return {...instant,duck:null};
  const ordered=legal.map(move=>({
   move,
   merit:10*(value[s.cells[move.to].toLowerCase()]+(move.promotion?value[move.promotion]:0))
     + (move.kind==="ep"?1000:0) + 6*(central(move.to)-central(move.from))
  })).sort((a,b)=>b.merit-a.merit||a.move.from-b.move.from||a.move.to-b.move.to);
  let best=null,score=-Infinity,visited=0;
  for(const {move} of ordered.slice(0,limits.piece)){
   const pending=rules.playPiece(s,move);
   if(!pending)continue;
   const critical=criticalSquares(pending,side);
   const options=rules.placements(pending).map(index=>({
    index,merit:(critical.has(index)?100:0) + central(index) + (index===move.from?1:0)
   })).sort((a,b)=>b.merit-a.merit||a.index-b.index);
   for(const {index} of options.slice(0,limits.placements)){
    if(visited++>=limits.total)break;
    const complete=rules.placeDuck(pending,index);
    if(!complete)continue;
    const candidate=evaluate(complete,side);
    if(candidate>score){best={...move,duck:index};score=candidate;}
   }
  }
  return best;
 }
 return Object.freeze({chooseTurn,applyTurn,limits});
});
