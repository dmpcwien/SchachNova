/* Each room has its own authoritative state. Do not write to offline history or local clocks. */
(function(){
 "use strict";
 const net=window.SchachNovaOnline,duck=window.SchachNovaOnlineDuck;
 const $=id=>document.getElementById(id);
 const home=$("homeScreen"),screen=$("novaOnlineScreen"),board=$("novaOnlineBoard");
 if(!net||!home||!screen||!board)return;
 const key="schachnova.online.seat.v1",format=window.SchachNovaOnlineBoardFormat;
 const pieceNames={p:"Bauer",n:"Springer",b:"Läufer",r:"Turm",q:"Dame",k:"König",a:"Erzbischof",c:"Kanzler",j:"Janus"};
 const variantPiece=(piece,variant)=>variant==="grand"&&piece==="a"?"Kardinal":
  variant==="grand"&&piece==="c"?"Marschall":piece===""?"Bauer bleibt Bauer":pieceNames[piece];
 const color=c=>c==="white"?"Weiß":"Schwarz";
 let buttons=[],boardShape="";
 function sizeBoard(g){
  const shape=g.width+"×"+g.height;
  if(shape===boardShape)return;
  boardShape=shape;
  board.dataset.cols=g.width;board.dataset.rows=g.height;
  for(const node of [screen,$("novaOnlineBoardWrap"),board]){
   node.style.setProperty("--board-cols",g.width);
   node.style.setProperty("--board-rows",g.height);
  }
  board.setAttribute("aria-label","Online-Schachbrett · "+shape);
  buttons=Array.from({length:g.width*g.height},()=>{
   const b=document.createElement("button");b.type="button";b.className="sq";
   b.addEventListener("click",event=>{
    // Keyboard and assistive actions may produce clicks without a pointer.
    if(event.detail!==0&&performance.now()<suppressClickUntil)return;
    choose(b.dataset.square);
   });return b;
  });
  board.replaceChildren(...buttons);
 }
 let snapshot=null,selected=null,request=null,retry=0,reconnect=0,timeout=0,busy=false,seen=false;
 let duckDraft=null,duckPending=null;
 let lastTrigger=null,pointer=null,suppressClickUntil=0,awaiting=null;
 const variantSelect=$("onlineVariant"),pocketsBySide={white:$("onlinePocketsWhite"),black:$("onlinePocketsBlack")};
 const preference="schachnova.online.variant.v1",pocketPieces="PNBRQACK";
 const ruleCard=window.SchachNovaOnlineRulesCard;
 const lobbyCard=ruleCard?.mount($("onlineRulesLobby"));
 const matchCard=ruleCard?.mount($("onlineRulesMatch"),{collapsible:true});
 function syncLobbyRules(){
  const id=variantSelect?.value;
  if(id)lobbyCard?.(id,net.variants[id]||id);
 }
 function updateVariants(){
  if(!variantSelect)return;
  const selectedVariant=variantSelect.value;
  variantSelect.replaceChildren(...Object.entries(net.variants).map(([id,label])=>{
   const option=document.createElement("option");option.value=id;option.textContent=label;return option;
  }));
  try{
   const prior=localStorage.getItem(preference);
   if(net.validVariant(prior))variantSelect.value=prior;
   else if(net.validVariant(selectedVariant))variantSelect.value=selectedVariant;
  }catch{}
  syncLobbyRules();
 }
 updateVariants();
 if(variantSelect){
  variantSelect.addEventListener("change",()=>{try{localStorage.setItem(preference,variantSelect.value);}catch{}syncLobbyRules();});
 }
 const pocketViews=Object.fromEntries(Object.entries(pocketsBySide).map(([side,pocket])=>{
  if(!pocket)return [side,null];
  pocket.classList.add("nova-online-pocket");pocket.hidden=true;pocket.setAttribute("role","group");
  pocket.setAttribute("aria-label","Einsetzbare Figuren: "+color(side));
  const heading=document.createElement("span");heading.className="nova-online-pocket-label";
  heading.textContent="Vorrat "+color(side);pocket.replaceChildren(heading);
  const items=Array.from(pocketPieces,piece=>{
   const button=document.createElement("button"),img=window.SchachNovaPieceAppearance.image(side==="white"?"w":"b",piece),count=document.createElement("span");
   button.type="button";button.dataset.dropPiece=piece;button.className="nova-online-pocket-piece";
   button.append(img,count);pocket.append(button);
   button.addEventListener("click",()=>choosePocket(side,piece));
   return {button,count,piece};
  });
  return [side,{pocket,items,heading}];
 }));
 function renderPockets(s,legal){
  const visible=net.variantInfo(s.variant)?.reserves;
  for(const [side,view] of Object.entries(pocketViews)){
   if(!view)continue;
   const {pocket,items,heading}=view;
   heading.textContent=(s.setup?"Aufstellung ":"Vorrat ")+color(side);
   const hasPieces=visible&&items.some(({piece})=>s.pockets?.[side]?.[piece]>0);
   pocket.hidden=!hasPieces;
   if(!hasPieces)continue;
   const own=side===s.role;
   pocket.classList.toggle("nova-online-pocket-own",own);
   if(pocket.parentElement===board.parentElement){
    if(own&&board.nextElementSibling!==pocket)board.after(pocket);
    if(!own&&board.previousElementSibling!==pocket)board.before(pocket);
   }
   for(const {button,count,piece} of items){
    const quantity=s.pockets?.[side]?.[piece]||0;
    button.hidden=quantity===0;
    count.textContent=String(quantity);
    const allowed=own&&legal.some(move=>move.startsWith(piece+"@"));
    button.disabled=!allowed;button.setAttribute("aria-pressed",String(allowed&&selected===piece+"@"));
    button.setAttribute("aria-label",pieceNames[piece.toLowerCase()]+" · "+color(side)+" · "+quantity+(allowed?" · Einsetzen":""));
   }
  }
 }
 function choosePocket(side,piece){
  if(busy||!snapshot||!net.state.connected||snapshot.role!==side||!net.variantInfo(snapshot.variant)?.reserves)return;
  const source=piece+"@";
  if(!snapshot.legalMoves.some(move=>move.startsWith(source)))return;
  selected=selected===source?null:source;render();
 }
 function prefillFromHash(){
  const code=net.inviteRoom(window.location?.hash||"");
  if(code) $("novaOnlineJoinCode").value=code;
 }
 // A same-page /play#NEWCODE link changes the fragment without reloading
 // scripts. Never erase or leave a pending/active match on its behalf.
 if(document.documentElement?.dataset.schachnovaBrowser==="true")window.addEventListener("hashchange",()=>{
  if(screen.hidden)return;
  const code=net.inviteRoom(window.location?.hash||"");
  if(!code||code===snapshot?.room)return;
  const input=$("novaOnlineJoinCode");
  if(!input)return;
  input.value=code;
  if(busy)return;
  if(snapshot&&["playing","waiting"].includes(snapshot.status)){
   status("Neue Einladung erkannt. Beende die laufende Partie, bevor du beitrittst.");
   return;
  }
  if(snapshot)defaultLeave();
  status("Einladung bereit. Tritt mit dem Code bei.");
  input.focus({preventScroll:true});
 });
 function fillInvite(room){
  const link=$("onlineLink"),url=net.inviteUrl(room);
  if(link&&url)link.value=url;
 }
 async function shareInvite(){
  const url=net.inviteUrl(snapshot?.room||net.state.room);
  if(!url)return;
  if(typeof navigator.share==="function"){
   try{await navigator.share({title:"SchachNova",text:"Spiel mit mir Schach!",url});return;}
   catch(e){if(e?.name==="AbortError")return;}
  }
  try{await navigator.clipboard.writeText(url);status("Browser-Einladungslink kopiert.");}
  catch{
   const input=$("onlineLink");
   if(input){input.hidden=false;input.focus();input.select();status("Browser-Link markiert. Du kannst ihn jetzt kopieren.");}
   else status("Einladungslink: "+url);
  }
 }
 function saved(){
  try{
   const s=JSON.parse(localStorage.getItem(key)||"null");
   return net.validRoom(s?.room)&&net.validToken(s?.token)?s:null;
  }catch{return null;}
 }
 function store(seat){
  try{if(seat)localStorage.setItem(key,JSON.stringify(seat));else localStorage.removeItem(key);}catch{}
  $("novaOnlineResume").hidden=!saved();
 }
 function mode(playing){
  $("novaOnlineLobby").hidden=playing;$("novaOnlineRoom").hidden=!playing;
 }
 function status(msg){if($("novaOnlineStatus").textContent!==msg)$("novaOnlineStatus").textContent=msg;}
 function pending(flag){
  busy=flag;if(!flag){awaiting=null;duckPending=null;clearTimeout(timeout);timeout=0;}
  for(const id of ["novaOnlineCreate","novaOnlineJoin","novaOnlineResume"])$(id).disabled=flag;
  if(variantSelect)variantSelect.disabled=flag;
 }
 function connect(action,viaRetry=false){
  if(!viaRetry){clearTimeout(reconnect);retry=0;}
  request=action; pending(true);
  status(viaRetry?"Verbindung wird wiederhergestellt …":"Verbindung wird aufgebaut …");
  clearTimeout(timeout);
  timeout=setTimeout(()=>{
   net.disconnect();pending(false);status("Keine Antwort. Prüfe deine Verbindung und versuche es erneut.");
   if(snapshot&&saved())$("novaOnlineReconnect").hidden=false;
  },55000);
  try{net.connect();}catch{pending(false);status("Der Spielserver ist nicht erreichbar.");}
 }
 function open(trigger){
  if(!screen.hidden)return;
  lastTrigger=trigger;home.hidden=true;screen.hidden=false;
  snapshot=null;seen=false;selected=null;duckDraft=null;request=null;
  pending(false);mode(false);
  $("novaOnlineResume").hidden=!saved();
  updateVariants();prefillFromHash();net.discover();
  status($("novaOnlineJoinCode").value?"Einladung bereit. Tritt mit dem Code bei.":"Wähle eine Variante oder tritt mit einem Einladungscode oder Browser-Link bei.");
  $("novaOnlineBack").focus();
 }
 function close(){
  window.SchachNovaMoveAnimator?.cancel(board);
  if(screen.hidden)return false;
  clearTimeout(reconnect);pending(false);snapshot=null;seen=false;request=null;selected=null;duckDraft=null;
  closePromotion(); $("novaOnlineResignConfirm").hidden=true;
  net.disconnect();screen.hidden=true;home.hidden=false;
  lastTrigger?.focus();return true;
 }
 function closePromotion(){const d=$("novaOnlinePromotion");if(d.open)d.close();}
 function render(){
  if(!snapshot)return;
  matchCard?.(snapshot.variant,net.variants[snapshot.variant]||snapshot.variant);
  const s=snapshot,last=net.moveSquares(s.moves.at(-1)),legal=(!busy&&net.state.connected)?s.legalMoves:[];
  const staged=s.variant==="duck"&&duckDraft&&duckDraft.revision===s.revision&&!busy&&net.state.connected?duckDraft:null;
  // Keep the exact local choice visible while only the server may commit it.
  // Never reuse an optimistic placement for a different room or revision.
  const submitting=busy&&duckPending?.room===s.room&&duckPending.revision===s.revision?duckPending:null;
  const duckSquare=submitting?.square??s.duckSquare;
  const drawnBoard=submitting?.preview??staged?.preview??s.board;
  const choices=staged?new Set(staged.targets):new Set(legal.map(net.moveSquares).filter(([from])=>from===selected).map(([,to])=>to));
  const g=net.variantInfo(s.variant);
  sizeBoard(g);
  renderPockets(s,legal);
  buttons.forEach((b,j)=>{
   const i=s.role==="black"?buttons.length-j-1:j;
   const square=format.square(i,g),f=duckSquare===square?"*":drawnBoard[i];
   const marker=f==="*",colored=f!=="."&&!marker,team=f===f.toUpperCase()?"w":"b";
   b.dataset.square=square;
   const cls="sq "+((Math.floor(i/g.width)+i%g.width)%2===0?"light":"dark")+
    ((staged?[...net.moveSquares(staged.piece)]:last).includes(square)?" lastmove":"")+
    (selected===square?" selected":"")+(choices.has(square)?" target":"")+(staged&&choices.has(square)?" duck-target":"")+(submitting?.square===square?" duck-pending":"");
   if(b.className!==cls)b.className=cls;
   const castlingTarget=choices.has(square)&&net.variantInfo(s.variant)?.castling960&&selected&&
    f.toLowerCase()==="r"&&s.board[format.index(selected,g)]?.toLowerCase()==="k";
   const dropTarget=choices.has(square)&&selected?.endsWith("@");
   const label=square+(marker?", Ente":colored?", "+variantPiece(f.toLowerCase(),s.variant)+(team==="w"?" Weiß":" Schwarz"):", leer")+
    (castlingTarget?" · Rochade":dropTarget?" · Einsetzfeld":staged?.targets.includes(square)?" · Ente hierher setzen":staged?.to===square?" · Zug abbrechen":"");
   if(b.getAttribute("aria-label")!==label)b.setAttribute("aria-label",label);
   b.setAttribute("aria-pressed",String(selected===square));
   if(b.dataset.piece!==f){
    b.dataset.piece=f;b.replaceChildren();
    if(marker){
     b.append(window.SchachNovaPieceAppearance.duck("nova-online-duck"));
    }else if(colored){
     b.append(window.SchachNovaPieceAppearance.image(team,f.toLowerCase()==="j"?"A":f.toUpperCase()));
    }
   }
  });
  const active=s.status==="playing";
  $("novaOnlineResign").hidden=!active;$("novaOnlineResign").disabled=busy||!net.state.connected;
  $("novaOnlineCancelInvite").hidden=s.status!=="waiting";
  $("novaOnlineCancelInvite").disabled=busy||!net.state.connected;
  $("novaOnlineReconnect").hidden=net.state.connected;
  $("novaOnlineNew").hidden=["waiting","playing"].includes(s.status);
  $("novaOnlineInvite").hidden=s.status!=="waiting";
  const checks=net.variantInfo(s.variant)?.checks&&s.checksRemaining?
   " · Schach bis zum Sieg: Weiß "+s.checksRemaining.white+", Schwarz "+s.checksRemaining.black:"";
  $("novaOnlineSide").textContent=net.variants[s.variant]+" · Du spielst "+color(s.role)+"."+checks;
  if($("onlineShare"))$("onlineShare").hidden=s.status!=="waiting";
  if(!net.state.connected)return;
  if(submitting){status("Ente auf "+submitting.square+" · warte auf Bestätigung");return;}
  if(s.status==="waiting")status("Warte auf deinen Mitspieler. Teile den Browser-Link oder den Einladungscode.");
  else if(active&&s.setup)status((s.turn===s.role?"Setze eine Figur auf deiner Grundreihe.":"Dein Mitspieler stellt auf.")+" · "+s.moves.length+"/16 gesetzt");
  else if(staged)status("Setze die Ente auf ein markiertes Feld. Tippe auf die gezogene Figur, um abzubrechen.");
  else if(active)status(s.online[s.role==="white"?"black":"white"]===false?
    (s.turn===s.role?"Gegner offline. Du kannst deinen Zug machen.":"Gegner offline. Warte auf die Wiederverbindung."):
    (s.turn===s.role?"Du bist am Zug.":"Dein Mitspieler ist am Zug."));
  else if(s.status==="draw")status("Remis.");
  else if(s.status==="cancelled")status("Einladung verworfen.");
  else if(s.reason==="kind_extinguished")status(s.winner===s.role?"Du gewinnst: Dem Gegner fehlt die letzte Figur einer Art.":"Du verlierst: Dir fehlt die letzte Figur einer Art.");
  else{
   const reasons={third_check:"durch das dritte Schach",fifth_check:"durch das fünfte Schach",
    no_pieces:"ohne eigene Figuren",no_legal_moves:"ohne weiteren legalen Zug",hill_reached:"mit dem König im Zentrum",
    king_exploded:"durch Explosion des Königs",horde_eliminated:"durch Ausschalten der Horde",
    finish_reached:"durch Erreichen der Ziellinie",duck_king_capture:"durch Schlagen des Königs",duck_fowling:"ohne legalen Figuren-Zug"};
   const reason=s.status==="checkmate"?"durch Schachmatt":s.status==="resigned"?"durch Aufgabe":reasons[s.reason]||"nach der Variantenregel";
   status((s.winner===s.role?"Du gewinnst":"Du verlierst")+" "+reason+".");
  }
 }
 function submitMove(uci,placement=null){
  try{
   net.move(uci);
   const api=window.SchachNovaMoveAnimator,oldDuck=snapshot.duckSquare;
   const cell=sq=>buttons.find(button=>button.dataset.square===sq);
   const motion=placement&&oldDuck?api?.capture(board,[{from:oldDuck,to:placement.square}],cell):null;
   duckPending=placement;
   selected=null;duckDraft=null;
   waitForState();
   api?.play(motion);
   if(placement&&!oldDuck)api?.reveal(board,cell,[placement.square]);
  }catch(e){status(e.message);}
 }
 function move(uci){
  if(!snapshot?.legalMoves.includes(uci)||busy||!net.state.connected)return;
  if(snapshot.variant!=="duck"){submitMove(uci);return;}
  const mask=snapshot.duckTargets?.[uci];
  if(mask===duck.zero){submitMove(uci);return;} // a king capture needs no duck placement
  const targets=duck.unpack(mask),preview=duck.preview(snapshot.duckState,uci);
  if(!targets?.length||!preview){status("Entenzug nicht lesbar. Bitte verbinde dich erneut.");return;}
  const api=window.SchachNovaMoveAnimator, g=net.variantInfo(snapshot.variant), [from,to]=net.moveSquares(uci);
  const map=cells=>Object.fromEntries(cells.map((piece,i)=>[format.square(i,g),piece]));
  const motion=api?.capture(board,api.transitionSpecs(map(snapshot.board),map(preview),from,to),
    coord=>buttons.find(button=>button.dataset.square===coord));
  duckDraft={piece:uci,targets,preview,revision:snapshot.revision,to};
  selected=null;render();api?.play(motion);
 }
 function waitForState(){
  awaiting=(snapshot?.revision??0)+1;pending(true);render();
  timeout=setTimeout(()=>{pending(false);render();status("Keine Zugbestätigung. Spielstand wird neu geladen.");resume();},7000);
 }
 function choose(square){
  if(busy||!snapshot||!net.state.connected)return;
  const legal=snapshot.legalMoves;
  if(duckDraft){
   if(duckDraft.revision!==snapshot.revision||square===duckDraft.to){window.SchachNovaMoveAnimator?.cancel(board);duckDraft=null;selected=null;render();return;}
   if(duckDraft.targets.includes(square))submitMove(duckDraft.piece+","+square,{
    room:snapshot.room,revision:duckDraft.revision,preview:duckDraft.preview,square
   });
   return;
  }
  if(selected===square){selected=null;render();return;}
  const options=legal.filter(m=>{
   const [source,target]=net.moveSquares(m);return source===selected&&target===square;
  });
  if(options.length===1){move(options[0]);return;}
  if(options.length>1){
   const dialog=$("novaOnlinePromotion"),revision=snapshot.revision,current=snapshot.room;
   for(const button of dialog.querySelectorAll("[data-online-piece]")){
    const symbol=button.dataset.onlinePiece;
    const m=options.find(x=>format.splitMove(x)[2]===symbol);button.hidden=!m;
    if(m)button.textContent=variantPiece(symbol,snapshot.variant);
    button.onclick=()=>{closePromotion();if(snapshot?.revision===revision&&snapshot?.room===current&&m)move(m);};
   }
   dialog.showModal();return;
  }
  selected=legal.some(m=>net.moveSquares(m)[0]===square)?square:null;
  render();
 }
 function resume(viaRetry=false){
  const seat=saved();if(!seat){status("Keine gespeicherte Online-Partie.");return;}
  connect(()=>net.resume(seat.room,seat.token),viaRetry);
 }
 function defaultLeave(){
  pending(false);request=null;selected=null;retry=0;clearTimeout(reconnect);net.disconnect();mode(false);
  snapshot=null;seen=false;duckDraft=null;store(null);net.discover();status("Erstelle eine neue Partie oder tritt mit Code bei.");
 }
 net.subscribe(event=>{
  if(screen.hidden)return;
  if(event.type==="catalog")updateVariants();
  else if(event.type==="connected"){
   try{request?.();}catch(e){pending(false);status(e.message);}
  }else if(event.type==="joined"){
   store({room:event.room,token:event.token});$("novaOnlineCode").value=event.room;fillInvite(event.room);
   mode(true);$("novaOnlineRoom").scrollIntoView({block:"start"});status("Spielstand wird geladen …");
  }else if(event.type==="state"){
   const api=window.SchachNovaMoveAnimator,old=snapshot;
   const cell=sq=>buttons.find(button=>button.dataset.square===sq);
   let motion=null,reveal=[];
   if(api&&old?.room===event.room&&old?.variant===event.variant&&old.role===event.role&&event.moves.length===old.moves.length+1){
    const g=net.variantInfo(event.variant), raw=event.moves.at(-1), [from,to]=net.moveSquares(raw);
    const map=state=>Object.fromEntries(state.board.map((piece,i)=>[format.square(i,g),piece]));
    const pieces=event.variant==="duck"&&(duckDraft||duckPending)?[]:from?.endsWith("@")?[{from,to}]:api.transitionSpecs(map(old),map(event),from,to);
    if(!duckPending&&event.duckSquare&&event.duckSquare!==old.duckSquare){
     if(old.duckSquare)pieces.push({from:old.duckSquare,to:event.duckSquare});
     else reveal.push(event.duckSquare);
    }
    const source=sq=>sq?.endsWith("@")?pocketViews[old.turn]?.items.find(item=>item.piece===sq[0])?.button:cell(sq);
    motion=api.capture(board,pieces,source);
    if(from?.endsWith("@")&&!motion)reveal.push(to);
   }
   if(snapshot&&snapshot.revision!==event.revision)closePromotion();
   if(!seen||snapshot?.revision!==event.revision){selected=null;duckDraft=null;seen=true;}
   snapshot=event;retry=0;if(awaiting===null||event.revision>=awaiting)pending(false);render();
   api?.play(motion);api?.reveal(board,cell,reveal);
  }else if(event.type==="rejected"){
   window.SchachNovaMoveAnimator?.cancel(board);pending(false);
   // Only a rejection of the saved seat, not a bad invitation entered
   // while in the lobby, should remove the private resume token.
   if(event.code==="expired"||event.code==="resume_failed"){
    clearTimeout(reconnect);request=null;snapshot=null;seen=false;selected=null;duckDraft=null;
    closePromotion();net.disconnect();store(null);mode(false);net.discover();
   }
   render();status(event.reason);
  }else if(event.type==="disconnected"){
   pending(false);selected=null;duckDraft=null;closePromotion();render();
   if(snapshot&&saved()&&retry<3){
    status("Verbindung unterbrochen. Versuche erneut zu verbinden …");
    clearTimeout(reconnect);reconnect=setTimeout(()=>{retry++;resume(true);},[900,2200,5000][retry]);
   }else status("Verbindung unterbrochen. Versuche es erneut.");
  }else if(event.type==="error"&&!snapshot){status("Spielserver wird geweckt oder ist momentan nicht erreichbar …");}
 });
 window.SchachNovaOpenOnlineVariant=(id,trigger)=>{
  if(!net.validVariant(id)||!screen.hidden)return false;
  try{localStorage.setItem(preference,id);}catch{}
  open(trigger);
  variantSelect.value=id;
  syncLobbyRules();
  return true;
 };
 $("novaOnlineBack").onclick=close;
 $("novaOnlineCreate").onclick=()=>{
  const variant=variantSelect?.value||"standard",side=$("novaOnlineColor").value;
  connect(()=>net.create(side,variant));
 };
 $("novaOnlineResume").onclick=()=>resume();
 $("novaOnlineReconnect").onclick=()=>resume();
 $("novaOnlineJoinForm").addEventListener("submit",e=>{
  e.preventDefault();const code=net.inviteRoom($("novaOnlineJoinCode").value);
  if(!code){status("Bitte gib einen gültigen Einladungscode oder Browser-Link ein.");return;}
  connect(()=>net.join(code));
 });
 if($("onlineShare"))$("onlineShare").onclick=shareInvite;
 $("novaOnlineCopy").onclick=async()=>{
  const input=$("novaOnlineCode");
  try{await navigator.clipboard.writeText(input.value);status("Einladungscode kopiert.");}
  catch{input.focus();input.select();status("Code markiert. Du kannst ihn jetzt kopieren.");}
 };
 $("novaOnlineResign").onclick=()=>{$("novaOnlineResignConfirm").hidden=false;$("novaOnlineCancelResign").focus();};
 $("novaOnlineCancelInvite").onclick=()=>{try{if(snapshot?.status==="waiting"&&!busy){net.cancel();waitForState();}}catch(e){status(e.message);}};
 $("novaOnlineCancelResign").onclick=()=>{$("novaOnlineResignConfirm").hidden=true;$("novaOnlineResign").focus();};
 $("novaOnlineConfirmResign").onclick=()=>{
  $("novaOnlineResignConfirm").hidden=true;
  try{if(snapshot?.status==="playing"&&!busy){net.resign();waitForState();}}catch(e){status(e.message);}
 };
 $("novaOnlineNew").onclick=()=>{
  if(snapshot&&["playing","waiting"].includes(snapshot.status)){
   status("Die jetzige Partie bleibt gespeichert. Gib zuerst auf oder beende sie mit deinem Mitspieler.");
   return;
  }
  defaultLeave();
 };
 $("novaOnlineCancelPromotion").onclick=closePromotion;
 // Handle touch/pen on release, even when WebView suppresses its synthetic click.
 // Mouse uses clicks for taps; drags use the physical drop target.
 board.addEventListener("pointerdown",e=>{
  if(e.isPrimary===false||e.button!==0)return;
  suppressClickUntil=0;
  pointer=null;
  const cell=e.target.closest("[data-square]");
  if(!board.contains(cell)||busy||!snapshot||!net.state.connected)return;
  const square=cell.dataset.square;
  pointer={id:e.pointerId,x:e.clientX,y:e.clientY,square,revision:snapshot.revision,
   room:snapshot.room,direct:e.pointerType==="touch"||e.pointerType==="pen"};
 });
 board.addEventListener("pointercancel",e=>{if(pointer?.id===e.pointerId)pointer=null;});
 board.addEventListener("pointerup",e=>{
  if(!pointer||pointer.id!==e.pointerId)return;
  const from=pointer;pointer=null;
  if(!snapshot||busy||snapshot.room!==from.room||snapshot.revision!==from.revision)return;
  const cell=document.elementFromPoint(e.clientX,e.clientY)?.closest("[data-square]");
  if(!board.contains(cell))return;
  const to=cell.dataset.square,distance=Math.hypot(e.clientX-from.x,e.clientY-from.y);
  if(to!==from.square&&distance>12&&!duckDraft
      &&snapshot.legalMoves.some(m=>net.moveSquares(m)[0]===from.square)){
   selected=from.square;
   suppressClickUntil=performance.now()+500;
   choose(to);
  }else if(from.direct&&to===from.square&&distance<=18){
   suppressClickUntil=performance.now()+500;
   choose(to);
  }
 });
 document.addEventListener("click",e=>{
  const trigger=e.target.closest('[data-nova-jump="online"],[data-mode="online"]');
  if(trigger){e.preventDefault();e.stopImmediatePropagation();open(trigger);}
 },true);
 const original=window.schachNovaGoBack;
 window.schachNovaGoBack=function(){
  if(!screen.hidden){
   if($("novaOnlinePromotion").open){closePromotion();return true;}
   if(duckDraft){duckDraft=null;selected=null;render();return true;}
   if(window.SchachNovaLocalFullscreen?.back?.())return true;
   if($("novaOnlineResignConfirm").hidden===false){$("novaOnlineResignConfirm").hidden=true;return true;}
   return close();
  }
  return original?.()||false;
 };
})();
