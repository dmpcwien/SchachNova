/* Local Duck Chess never mutates the ordinary game, online room or clock. */
(function(){
 "use strict";
 const rules=window.SchachNovaDuckRules,bot=window.SchachNovaDuckBot,home=document.getElementById("homeScreen");
 if(!rules||!home)return;
 const q=id=>document.getElementById(id);
 const screen=document.createElement("section");
 screen.id="duckScreen";
 screen.hidden=true;
 screen.setAttribute("aria-label","Entenschach");
 screen.innerHTML=`
 <header class="duck-top"><button type="button" id="duckClose">← Menü</button>
 <h2 id="duckTitle">Entenschach</h2><button type="button" id="duckFullscreen" class="local-fullscreen-toggle">⛶ Vollbild</button></header>
 <p id="duckStatus" role="status" aria-live="polite"></p>
 <div id="duckBoard" class="board" role="group" aria-label="Entenschachbrett"></div>
 <p id="duckPlacement" role="status" hidden></p>
 <div class="duck-controls"><button type="button" id="duckUndo">Zug zurück</button>
 <button type="button" id="duckFlip">Brett drehen</button><button type="button" id="duckRestart">Neue Partie</button></div>
 <details><summary>So geht Entenschach</summary>
 <p>Ziehe eine Figur. Setze danach die Ente auf ein anderes freies Feld. Sie blockiert Figuren; nur Springer können über sie springen.</p>
 <p>Es gibt kein Schachgebot. Wer den gegnerischen König schlägt, gewinnt. Wer am Zug gar keine Figur ziehen kann, gewinnt ebenfalls.</p></details>
 <dialog id="duckPromotionDialog" aria-labelledby="duckPromotionTitle"><h3 id="duckPromotionTitle">Bauernumwandlung</h3>
 <div class="duck-controls"><button type="button" data-duck-promote="q">Dame</button>
 <button type="button" data-duck-promote="r">Turm</button>
 <button type="button" data-duck-promote="b">Läufer</button>
 <button type="button" data-duck-promote="n">Springer</button>
 <button type="button" id="duckPromotionCancel">Abbrechen</button></div></dialog>`;
 home.insertAdjacentElement("afterend",screen);
 const board=q("duckBoard"),dialog=q("duckPromotionDialog");
 const storage=()=>againstBot?"schachnova.duck.bot.v1":"schachnova.duck.v1";
 const labels={k:"König",q:"Dame",r:"Turm",b:"Läufer",n:"Springer",p:"Bauer"};
 const name=side=>side===1?"Weiß":"Schwarz";
 const MAX_ACTIONS=4000;
 let timeline=[rules.initial()],actions=[],flipped=false,selected=-1,promotions=[],trigger=null;
 let drag=null,suppressTapUntil=0;
 let againstBot=false,botTimer=0,botGeneration=0,botError=false;
 const BOT_SIDE=-1,BOT_DISPLAY_MS=950;
 const botTurn=s=>againstBot&&!s.result&&s.turn===BOT_SIDE;
 const position=()=>timeline[timeline.length-1];
 function next(s,action){
  if(action?.type==="duck")return rules.placeDuck(s,action.to);
  if(action?.type==="piece")return rules.playPiece(s,action);
  return null;
 }
 function save(){
  if(actions.length>MAX_ACTIONS)return;
  try{localStorage.setItem(storage(),JSON.stringify({actions,flipped}));}catch(_){}
 }
 function restore(){
  try{
   const stored=JSON.parse(localStorage.getItem(storage()));
   if(!Array.isArray(stored?.actions)||stored.actions.length>MAX_ACTIONS)return;
   for(const action of stored.actions){
    const state=next(position(),action);
    if(!state)break;
    actions.push(action);timeline.push(state);
   }
   flipped=stored.flipped===true;
  }catch(_){}
 }
 function render(){
  const s=position(),phase=s.phase;
  const previous=actions.at(-1),human=actions.at(-3);
  const ownAfterReply=againstBot&&!s.result&&phase==="piece"&&s.turn===1&&previous?.type==="duck"&&
    timeline.at(-2)?.turn===BOT_SIDE&&human?.type==="duck"&&timeline.at(-4)?.turn===1 ? human.to : -1;
  const placing=botTurn(s)&&!botError&&previous?.type==="duck"&&timeline.at(-2)?.turn===1;
  const placement=q("duckPlacement");
  const hint=placing?"Du hast die Ente auf "+rules.square(s.duck)+" gesetzt.":
    ownAfterReply>=0?"Dein Entenfeld: "+rules.square(ownAfterReply)+" · Bot: "+rules.square(s.duck):"";
  placement.hidden=!againstBot;
  if(placement.textContent!==hint)placement.textContent=hint;
  const targets=botTurn(s)?new Set():phase==="duck"?new Set(rules.placements(s)):new Set(selected===-1?[]:rules.moves(s,selected).map(m=>m.to));
  const order=flipped?[...rules.squares].reverse():rules.squares;
  const focused=board.contains(document.activeElement)?document.activeElement?.dataset.square:null;
  board.replaceChildren(...order.map(i=>{
   const cell=document.createElement("button"),coord=rules.square(i),p=s.cells[i];
   cell.type="button";cell.dataset.square=coord;
   cell.className="sq "+(((i>>4)+(i&7))%2?"dark":"light");
   cell.setAttribute("aria-label",coord+(i===s.duck?", Ente":p!=="."?", "+name(p===p.toUpperCase()?1:-1)+" "+labels[p.toLowerCase()]:""));
   cell.classList.toggle("duck-your-placement",i===ownAfterReply);
   if(i===ownAfterReply)cell.setAttribute("aria-label",cell.getAttribute("aria-label")+", dein letztes Entenfeld");
   cell.classList.toggle("duck-selected",selected===i||(phase==="duck"&&i===s.duck));
   cell.classList.toggle("duck-target",targets.has(i));
   cell.classList.toggle("duck-last",s.last?.from===i||s.last?.to===i);
   if(i===s.duck){
    const duck=window.SchachNovaPieceAppearance.duck("duck-marker");duck.setAttribute("aria-hidden","true");cell.append(duck);
   }else if(p!=="."){
    cell.append(window.SchachNovaPieceAppearance.image(p===p.toUpperCase()?"w":"b",p.toUpperCase()));
   }
   return cell;
  }));
  if(focused)board.querySelector(`[data-square="${focused}"]`)?.focus({preventScroll:true});
  q("duckStatus").textContent=s.result
   ?name(s.result.winner)+" gewinnt · "+(s.result.reason==="king"?"König geschlagen":"Kein legaler Zug")
   :botTurn(s)?(botError?"Bot-Zug fehlgeschlagen · Zug zurück oder neu starten":"Schwarz · Bot denkt …")
    :name(s.turn)+" · "+(phase==="duck"?"Ente auf ein freies Feld setzen":"Figur ziehen");
  board.dataset.botTurn=String(botTurn(s));
  board.dataset.phase=phase;
  q("duckUndo").disabled=actions.length===0;
 }
 function cancelBot(){
  if(botTimer)clearTimeout(botTimer);
  botTimer=0;
  botGeneration++;
 }
 function armBot(){
  cancelBot();
  const snapshot=position(),generation=botGeneration;
  if(screen.hidden||!botTurn(snapshot)||snapshot.phase!=="piece")return;
  botTimer=setTimeout(()=>{
   botTimer=0;
   if(generation!==botGeneration||screen.hidden||position()!==snapshot||!botTurn(snapshot))return;
   try{
    const choice=bot.chooseTurn(snapshot);
    const completed=choice?bot.applyTurn(snapshot,choice):null;
    if(!completed)throw Error("Kein vollständiger legaler Bot-Zug");
    // Validate the entire turn before appending either of its actions. The
    // timeline still contains both substates for deterministic replay/undo.
    let cursor=snapshot;
    const states=completed.actions.map(action=>{
     cursor=next(cursor,action);
     if(!cursor)throw Error("Ungültiger Bot-Zug");
     return cursor;
    });
    commit(completed.actions,states);
   }catch(error){botError=true;render();console.error("Entenschach-Bot:",error);}
  },BOT_DISPLAY_MS);
 }
 function commit(steps,states){
  const state=states[states.length-1];
  const before=position(),api=window.SchachNovaMoveAnimator;
  const cell=i=>board.querySelector('[data-square="'+rules.square(i)+'"]');
  const motions=[];
  for(const step of steps){
   if(step.type==="duck"&&before.duck>=0)motions.push({from:before.duck,to:step.to});
   if(step.type==="piece") {
    const spec={from:step.from,to:step.to};
    if(before.cells[step.to]!==".")spec.captureAt=step.to;
    else if(before.cells[step.from].toLowerCase()==="p"&&(step.from&7)!==(step.to&7))
      spec.captureAt=step.to+(before.turn===1?16:-16);
    motions.push(spec);
    if(before.cells[step.from].toLowerCase()==="k"&&Math.abs(step.from-step.to)===2)
     motions.push({from:step.to>step.from?step.from+3:step.from-4,to:(step.to+step.from)/2});
   }
  }
  const motion=api?.capture(board,motions,cell);
  actions.push(...steps);timeline.push(...states);selected=-1;
  save();render();
  if(!state.result){
   api?.play(motion);
   if(before.duck<0&&state.duck>=0)api?.reveal(board,cell,[state.duck]);
  }else api?.cancel(board);
  if(state.result){
   window.SchachNovaLocalFullscreen?.close();
   q("duckStatus").focus({preventScroll:true});
  }
 }
 function submit(action){
  if(screen.hidden||botTurn(position()))return;
  const state=next(position(),action);
  if(!state)return;
  commit([action],[state]);
  armBot();
 }
 function closePromotion(){
  if(!dialog.open)return false;
  promotions=[];
  if(typeof dialog.close==="function")dialog.close();
  else dialog.removeAttribute("open");
  return true;
 }
 function choose(i){
  const s=position();
  if(botTurn(s))return;
  if(s.phase==="duck"){submit({type:"duck",to:i});return;}
  if(s.phase!=="piece"||dialog.open)return;
  const moves=selected===-1?[]:rules.moves(s,selected).filter(m=>m.to===i);
  if(moves.length>1){
   promotions=moves;
   if(typeof dialog.showModal==="function")dialog.showModal();
   else dialog.setAttribute("open","");
  }else if(moves.length===1){const move=moves[0];submit({type:"piece",from:move.from,to:move.to,promotion:move.promotion});}
  else {selected=selected!==i&&rules.moves(s,i).length?i:-1; render();}
 }
 board.addEventListener("click",event=>{
  const square=event.target.closest("[data-square]");
  if(square&&performance.now()>=suppressTapUntil)choose(rules.index(square.dataset.square));
 });
 board.addEventListener("pointerdown",event=>{
  suppressTapUntil=0; // Allow a real second tap right after dragging a piece.
  const from=rules.index(event.target.closest("[data-square]")?.dataset.square);
  if(!botTurn(position())&&event.button===0&&rules.moves(position(),from).length)drag={id:event.pointerId,from,x:event.clientX,y:event.clientY};
 });
 board.addEventListener("pointercancel",()=>{drag=null;});
 board.addEventListener("pointerup",event=>{
  if(!drag||drag.id!==event.pointerId)return;
  const start=drag;drag=null;
  const to=document.elementFromPoint(event.clientX,event.clientY)?.closest("[data-square]");
  if(!to||!board.contains(to)||Math.hypot(event.clientX-start.x,event.clientY-start.y)<12)return;
  const destination=rules.index(to.dataset.square);
  if(start.from!==destination){selected=start.from;choose(destination);suppressTapUntil=performance.now()+350;}
 });
 dialog.addEventListener("cancel",()=>{promotions=[];});
 dialog.querySelectorAll("[data-duck-promote]").forEach(b=>b.onclick=()=>{
  const move=promotions.find(m=>m.promotion===b.dataset.duckPromote);
  closePromotion();if(move)submit({type:"piece",from:move.from,to:move.to,promotion:move.promotion});
 });
 q("duckPromotionCancel").onclick=closePromotion;
 function open(source,{vsBot=false}={}){
  if(vsBot&&!bot)return false;
  cancelBot();closePromotion();
  againstBot=vsBot;botError=false;
  timeline=[rules.initial()];actions=[];flipped=false;
  restore();
  trigger=source||document.activeElement;
  q("duckTitle").textContent=vsBot?"Entenschach · gegen Bot":"Entenschach";
  home.hidden=true;screen.hidden=false;selected=-1;render();q("duckClose").focus();
  armBot();
  window.scrollTo(0,0);
  return true;
 }
 function close(){
  window.SchachNovaMoveAnimator?.cancel(board);
  if(screen.hidden)return false;
  cancelBot();drag=null;closePromotion();window.SchachNovaLocalFullscreen?.close(false);
  screen.hidden=true;home.hidden=false;
  trigger?.focus({preventScroll:true});trigger=null;
  return true;
 }
 function back(){
  if(screen.hidden)return false;
  return closePromotion()||window.SchachNovaLocalFullscreen?.back()||close();
 }
 q("duckStatus").tabIndex=-1;
 q("duckClose").onclick=back;
 q("duckFlip").onclick=()=>{flipped=!flipped;save();render();};
 q("duckUndo").onclick=()=>{
  // If the duck has been placed, undo both actions. A pending placement undoes only the piece move.
  if(!actions.length)return;
  cancelBot();botError=false;drag=null;closePromotion();
  let count=actions[actions.length-1]?.type==="duck"?2:1;
  if(againstBot){
   // Return to the previous point at which the person could choose a move,
   // spanning the bot's full reply when it has already been played.
   let i=timeline.length-2;
   while(i>0&&(timeline[i].turn===BOT_SIDE||timeline[i].phase!=="piece"))i--;
   count=timeline.length-1-i;
  }
  timeline.splice(-count);actions.splice(-count);selected=-1;save();render();
 };
 q("duckRestart").onclick=()=>{
  if(actions.length&&!window.confirm("Die aktuelle Entenschachpartie neu starten?"))return;
  cancelBot();botError=false;drag=null;closePromotion();
  timeline=[rules.initial()];actions=[];selected=-1;save();render();
 };
 window.SchachNovaDuck={open,close,back,botAvailable:!!bot};
})();
