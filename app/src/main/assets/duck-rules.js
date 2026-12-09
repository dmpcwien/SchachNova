/* Duck Chess, rules by Tim Paulden: https://duckchess.com/#rules-of-duck-chess */
(function(root,factory){
 "use strict";
 const game=factory();
 if(typeof module!=="undefined"&&module.exports)module.exports=game;
 else root.SchachNovaDuckRules=game;
})(globalThis,()=>{
 "use strict";
 const first="rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR";
 const squares=Array.from({length:64},(_,i)=>(i>>3)*16+(i&7));
 const names="abcdefgh";
 const on=i=>Number.isInteger(i)&&i>=0&&i<128&&!(i&0x88);
 const side=p=>p==="."?0:p===p.toUpperCase()?1:-1;
 const directions={n:[-33,-31,-18,-14,14,18,31,33],b:[-17,-15,15,17],r:[-16,-1,1,16],k:[-17,-16,-15,-1,1,15,16,17]};
 directions.q=[...directions.b,...directions.r];
 const promotions=["q","r","b","n"];
 const corners={112:2,119:1,0:8,7:4};
 const square=i=>on(i)?names[i&7]+String(8-(i>>4)):"";
 const index=name=>typeof name==="string"&&/^[a-h][1-8]$/.test(name)?(8-Number(name[1]))*16+names.indexOf(name[0]):-1;
 function initial(){
  const cells=Array(128).fill(".");
  squares.forEach((v,i)=>{cells[v]=first[i];});
  return {cells,turn:1,rights:15,ep:-1,duck:-1,phase:"piece",result:null,last:null};
 }
 function empty(s,i){return on(i)&&s.duck!==i&&s.cells[i]===".";}
 function moves(s,from=null){
  if(s.phase!=="piece"||s.result)return [];
  const all=[];
  for(const f of from===null?squares:[from]){
   if(!on(f)||side(s.cells[f])!==s.turn)continue;
   const p=s.cells[f].toLowerCase();
   function add(to,kind=""){
    if(p==="p"&&(to>>4)===(s.turn===1?0:7))promotions.forEach(promotion=>all.push({from:f,to,kind,promotion}));
    else all.push({from:f,to,kind,promotion:""});
   }
   if(p==="p"){
    const d=-16*s.turn,step=f+d,two=step+d;
    if(empty(s,step)){
     add(step);
     if((f>>4)===(s.turn===1?6:1)&&empty(s,two))add(two,"double");
    }
    for(const to of [step-1,step+1]){
     if(!on(to)||to===s.duck)continue;
     if(side(s.cells[to])===-s.turn)add(to);
     // Moving the duck onto the landing square can prevent en passant.
     else if(to===s.ep&&empty(s,to)&&s.cells[to-d]===(s.turn===1?"p":"P"))add(to,"ep");
    }
   }else{
    for(const d of directions[p]){
     for(let to=f+d;on(to)&&to!==s.duck;to+=d){
      const occupant=side(s.cells[to]);
      if(occupant!==s.turn)add(to);
      if(occupant||p==="n"||p==="k")break;
     }
    }
    // Duck Chess has no check; only piece history and blockers constrain castling.
    if(p==="k"&&f===(s.turn===1?116:4)){
     const rook=s.turn===1?"R":"r",mask=s.turn===1?1:4;
     if((s.rights&mask)&&s.cells[f+3]===rook&&empty(s,f+1)&&empty(s,f+2))add(f+2,"castle");
     if((s.rights&(mask*2))&&s.cells[f-4]===rook&&[f-1,f-2,f-3].every(i=>empty(s,i)))add(f-2,"castle");
    }
   }
  }
  return all;
 }
 function playPiece(s,action){
  if(!on(action?.from)||!on(action?.to))return null;
  const m=moves(s,action.from).find(x=>x.to===action.to&&x.promotion===(action.promotion||""));
  if(!m)return null;
  const cells=s.cells.slice(),piece=cells[m.from],capture=cells[m.to];
  let rights=s.rights;
  if(piece==="K")rights&=~3;
  if(piece==="k")rights&=~12;
  if(piece==="R"||piece==="r")rights&=~(corners[m.from]||0);
  if(capture==="R"||capture==="r")rights&=~(corners[m.to]||0);
  cells[m.from]=".";
  cells[m.to]=m.promotion?(s.turn===1?m.promotion.toUpperCase():m.promotion):piece;
  if(m.kind==="ep")cells[m.to+16*s.turn]=".";
  if(m.kind==="castle"){
   const short=m.to>m.from,rook=short?m.from+3:m.from-4;
   cells[short?m.from+1:m.from-1]=cells[rook];
   cells[rook]=".";
  }
  const won=capture.toLowerCase()==="k";
  return {...s,cells,rights,ep:m.kind==="double"?(m.to+m.from)/2:-1,
   last:{from:m.from,to:m.to,promotion:m.promotion,duck:-1},phase:won?"over":"duck",
   result:won?{winner:s.turn,reason:"king"}:null};
 }
 function placements(s){return s.phase==="duck"&&!s.result?squares.filter(i=>empty(s,i)):[];}
 function placeDuck(s,to){
  if(s.phase!=="duck"||s.result||!empty(s,to))return null;
  const next={...s,duck:to,turn:-s.turn,phase:"piece",last:{...s.last,duck:to}};
  if(!moves(next).length){
   next.phase="over";
   next.result={winner:next.turn,reason:"fowling"};
  }
  return next;
 }
 return {initial,moves,playPiece,placements,placeDuck,squares,square,index};
});
