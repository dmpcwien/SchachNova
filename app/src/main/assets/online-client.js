"use strict";
/* Transport is deliberately independent of the offline engine and its journal. */
(function(){
 const format=window.SchachNovaOnlineBoardFormat,duck=window.SchachNovaOnlineDuck;
 const SITE="https://schachnova-play-wien.onrender.com",ENDPOINT="wss://schachnova-play-wien.onrender.com/game";
 function socketEndpoint(){
  const browser=window.document?.documentElement?.dataset.schachnovaBrowser==="true";
  const location=window.location;
  if(browser&&location&&["https:","http:"].includes(location.protocol))
   return (location.protocol==="https:"?"wss://":"ws://")+location.host+"/game";
  return ENDPOINT;
 }
 const legacyLabels=Object.freeze({
  standard:"Klassisch",chess960:"Schach960",threecheck:"Drei-Schach",kingofthehill:"King of the Hill",
  atomic:"Atomschach",crazyhouse:"Crazyhouse",horde:"Horde",racingkings:"Racing Kings"
 });
 const legacyDescriptors=Object.freeze(Object.fromEntries(Object.entries(legacyLabels).map(([id,label])=>
  [id,{id,label,...format.geometry(id),reserves:id==="crazyhouse",castling960:id==="chess960",checks:id==="threecheck",
    kings:id==="horde"?"horde":id==="atomic"?"atomic":"both",ep:"square"}])));
 let descriptors=legacyDescriptors, variants=legacyLabels, probing=null;
 function applyCatalog(m){
  if(m?.type!=="catalog"||m.version!==1||!Array.isArray(m.variants)||!m.variants.length||m.variants.length>96)return false;
  const entries=m.variants.filter(v=>v&&typeof v.id==="string"&&/^[a-z][a-z0-9-]{0,29}$/.test(v.id)&&
   typeof v.label==="string"&&v.label.trim()&&v.label.length<=56&&format.supportsShape(v)&&
   (v.id==='duck'?duck&&v.notation==='uci-duck'&&!v.reserves&&!v.castling960&&!v.checks&&v.kings==='atomic':format.placementId(v.id)?v.notation==='uci-placement'&&v.reserves&&!v.castling960&&!v.checks&&v.kings==='both'&&(!v.ep||v.ep==='square'):format.extinctionId(v.id)?v.notation==='uci-extinction'&&!v.reserves&&!v.castling960&&!v.checks&&v.kings==='nonroyal'&&(!v.ep||v.ep==='square')&&!!window.SchachNovaFairyRules?.extinctionEnding:v.notation==='uci')&&
   (!format.rectangularId(v.id)||(v.reserves===Boolean(format.handPieces(v.id))&&!v.castling960&&!v.checks&&v.kings==="both"&&(!v.ep||v.ep==="square")))&&["both","horde","atomic","nonroyal","fivecheck"].includes(v.kings)&&
   (v.ep===undefined||["square","berolina"].includes(v.ep))&&typeof v.reserves==="boolean"&&typeof v.castling960==="boolean"&&typeof v.checks==="boolean");
  if(!entries.some(v=>v.id==="standard")||new Set(entries.map(v=>v.id)).size!==entries.length)return false;
  descriptors=Object.freeze(Object.fromEntries(entries.map(v=>[v.id,Object.freeze({
   id:v.id,label:v.label,width:v.width,height:v.height,symbols:v.symbols,reserves:v.reserves,castling960:v.castling960,checks:v.checks,kings:v.kings,ep:v.ep||"square",
  })])));
  variants=Object.freeze(Object.fromEntries(entries.map(v=>[v.id,v.label])));
  emit("catalog");
  return true;
 }
 function closeProbe(){
  const old=probing;probing=null;
  if(!old)return;
  clearTimeout(old.timeout);
  old.ws.onmessage=old.ws.onerror=old.ws.onclose=null;
  try{old.ws.close();}catch{}
 }
 function discover(){
  if(probing||connection)return;
  try{
   const ws=new WebSocket(socketEndpoint());
   const probe={ws,timeout:setTimeout(()=>{if(probing===probe)closeProbe();},55000)};
   probing=probe;
   ws.onclose=ws.onerror=()=>{if(probing===probe)closeProbe();};
   ws.onmessage=e=>{
    if(probing!==probe||typeof e.data!=="string"||e.data.length>32768)return;
    let m;try{m=JSON.parse(e.data);}catch{return;}
    if(applyCatalog(m))closeProbe();
   };
  }catch{}
 }
 const names=new Set(["waiting","playing","checkmate","variant_win","draw","resigned","cancelled"]);
 const colors=new Set(["white","black"]);
 const validRoom=s=>typeof s==="string"&&/^[A-Z0-9_-]{6,40}$/.test(s);
 const validToken=s=>typeof s==="string"&&/^[a-zA-Z0-9_-]{24,128}$/.test(s);
 const validVariant=s=>typeof s==="string"&&Object.hasOwn(variants,s);
 const validMove=(s,variant="standard")=>validVariant(variant)&&
  (variant==="duck"?Boolean(duck?.parseTurn(s)):format.validMove(s,descriptors[variant]));
 const validPrimary=(s,variant)=>variant==="duck"?duck?.validPiece(s):validMove(s,variant);
 const moveSquares=move=>{
  const parts=duck?.parseTurn(move);
  return parts?.duck?[...format.splitMove(parts.piece).slice(0,2),parts.duck]:format.splitMove(move).slice(0,2);
 };
 function inviteUrl(room){return validRoom(room)?SITE+"/play#"+room:null;}
 function inviteRoom(input){
  if(typeof input!=="string")return null;
  const text=input.trim();
  if(text.length>180)return null;
  if(validRoom(text.toUpperCase()))return text.toUpperCase();
  if(text[0]==="#"&&validRoom(text.slice(1).toUpperCase()))return text.slice(1).toUpperCase();
  try{
   const url=new URL(text);
   return url.origin===SITE&&url.pathname==="/play"&&!url.search&&
    !url.username&&!url.password?inviteRoom(url.hash):null;
  }catch{return null;}
 }
 const rev=x=>Number.isSafeInteger(x)&&x>=0;
 function decodePosition(fen,variant,status,moveCount){
  if(typeof fen!=="string"||fen.length>240)return null;
  const cfg=Object.hasOwn(descriptors,variant)?descriptors[variant]:null;if(!cfg)return null;
  const [board,turn,castle,ep,...tail]=fen.split(" ");
  if(!/^[wb]$/.test(turn)||!(cfg.castling960?/^(?:-|[A-Ha-hKQkq]{1,4})$/:/^(?:-|K?Q?k?q?)$/).test(castle))return null;
  if((variant==="losalamos"&&(castle!=="-"||ep!=="-"))||(variant==="grand"&&(castle!=="-"||(ep!=="-"&&!/^[a-j][47]$/.test(ep))))||!ep)return null;
  if(ep!=="-"&&format.index(ep,cfg)<0&&!(cfg.ep==="berolina"&&format.validMove(ep,cfg)&&ep.length===4))return null;
  const goal=cfg.kings==="fivecheck"?5:3;
  const counterPattern=new RegExp("^\\+?[0-"+goal+"]\\+[0-"+goal+"]$");
  const counters=cfg.checks&&tail.length===3&&
   (!tail[0].startsWith("+")&&counterPattern.test(tail[0])?tail.shift():
    tail.at(-1).startsWith("+")&&counterPattern.test(tail.at(-1))?tail.pop():null);
  if(tail.length!==2||!tail.every(x=>/^\d+$/.test(x)))return null;
  const fields=/^([A-Za-z0-9/~]+)(?:\[([A-Za-z]{0,64})\])?$/.exec(board);
  const handPieces=format.handPieces(variant,cfg.reserves);
  if(!fields||(!cfg.reserves&&fields[2]!==undefined)||[...(fields[2]||"")].some(c=>!handPieces.includes(c.toUpperCase()))||(variant==="standard"&&fields[1].includes("~")))return null;
  const ranks=fields[1].split("/");if(ranks.length!==cfg.height)return null;
  const out=[];
  for(const rank of ranks){
   const tokens=rank.match(/[1-9][0-9]?|[A-Za-z]~?/g);
   if(!tokens||tokens.join("")!==rank)return null;
   const expanded=[];
   for(const token of tokens){
    if(/^[0-9]/.test(token)){
     const n=Number(token);
     if(n>cfg.width||expanded.length+n>cfg.width)return null;
     expanded.push(...".".repeat(n));
    }else{
     const s=token[0].toUpperCase();
     if(!cfg.symbols.includes(s)||(token.length===2&&(s==="P"||(s==="K"&&cfg.kings!=="nonroyal"))))return null;
     expanded.push(token[0]);
    }
   }
   if(expanded.length!==cfg.width)return null;
   out.push(...expanded);
  }
  const whiteKings=out.filter(x=>x==="K").length,blackKings=out.filter(x=>x==="k").length;
  const placement=format.placementId(variant);
  const kingsValid=placement?whiteKings<=1&&blackKings<=1:cfg.kings==="nonroyal"||(cfg.kings==="horde"?whiteKings===0&&blackKings===1:
   cfg.kings==="atomic"&&!["waiting","playing"].includes(status)?
    whiteKings<=1&&blackKings<=1&&whiteKings+blackKings>=1:whiteKings===1&&blackKings===1);
  if(!kingsValid)return null;
  if(format.extinctionId(variant)&&["waiting","playing"].includes(status)&&
     Array.from("PNBRQKpnbrqk").some(type=>!out.includes(type)))return null;
  const pockets={white:{},black:{}};
  for(const letter of fields[2]||""){
   const side=letter===letter.toUpperCase()?"white":"black",piece=letter.toUpperCase();
   pockets[side][piece]=(pockets[side][piece]||0)+1;
  }
  const placed=placement?out.slice(0,8).concat(out.slice(-8)):null;
  const setup=placement&&Object.keys(pockets.white).length+Object.keys(pockets.black).length>0;
  if(placement){
   // Exactly one royal king per side across board and setup hand.
   if(whiteKings+(pockets.white.K||0)!==1||blackKings+(pockets.black.K||0)!==1||fields[2]===undefined)return null;
   if(setup||moveCount===16){
    if(ep!=="-"||tail[0]!=="0"||fields[1].includes("~")||
       out.slice(8,16).join("")!=="pppppppp"||out.slice(48,56).join("")!=="PPPPPPPP"||
       out.slice(16,48).some(x=>x!=="."))return null;
    const ranks=[placed.slice(0,8),placed.slice(8)];
    const reserve="BBKNNQRR";
    for(const [i,side] of ["black","white"].entries()){
     const rank=ranks[i], figures=rank.filter(x=>x!==".");
     if(figures.some(x=>x!==(i===0?x.toLowerCase():x.toUpperCase())))return null;
     const hand=Object.entries(pockets[side]).flatMap(([piece,n])=>Array(n).fill(piece));
     if(figures.map(x=>x.toUpperCase()).concat(hand).sort().join("")!==reserve)return null;
     const bishops=rank.flatMap((x,k)=>x.toUpperCase()==="B"?[k]:[]);
     if(bishops.length===2&&bishops[0]%2===bishops[1]%2)return null;
    }
    const rights=(out[60]==="K"&&out[63]==="R"?"K":"")+(out[60]==="K"&&out[56]==="R"?"Q":"")+
     (out[4]==="k"&&out[7]==="r"?"k":"")+(out[4]==="k"&&out[0]==="r"?"q":"");
    if((rights||"-")!==castle)return null;
   }
  }
  return {board:out,pockets,turn:turn==="w"?"white":"black",counters:counters||null,setup};
 }
 function decodeFen(fen,variant="standard",status="playing"){return decodePosition(fen,variant,status)?.board||null;}
 function readPockets(raw,fallback,variant){
  const pocketPieces=format.handPieces(variant,true);
  if(raw===undefined)return fallback;
  if(!raw||typeof raw!=="object")return null;
  const pockets={white:{},black:{}};
  for(const side of colors){
   if(!raw[side]||typeof raw[side]!=="object"||Array.isArray(raw[side]))return null;
   for(const [piece,count] of Object.entries(raw[side])){
    if(piece.length!==1||!pocketPieces.includes(piece)||!Number.isInteger(count)||count<0||count>32)return null;
    if(count)pockets[side][piece]=count;
   }
  }
  return pockets;
 }
 function readChecks(m,counters,goal){
  const n=counters?.match(/\d/g)?.map(Number);
  const fallback=n?{white:counters[0]==="+"?goal-n[0]:n[0],black:counters[0]==="+"?goal-n[1]:n[1]}:null;
  if(m===undefined)return fallback;
  if(!m||typeof m!=="object")return null;
  const {white,black}=m,valid=x=>Number.isInteger(x)&&x>=0&&x<=goal;
  return valid(white)&&valid(black)?{white,black}:null;
 }
 let connection=null,room=null,role=null,variant=null,revision=0,connected=false;
 const listeners=new Set();
 const emit=(type,data={})=>{for(const fn of listeners)fn({type,...data});};
 function send(data){
  if(!connected||!connection)throw Error("Keine Verbindung zum Spielserver.");
  connection.send(JSON.stringify(data));
 }
 function connect(){
  disconnect();
  const ws=new WebSocket(socketEndpoint());connection=ws;
  let receivedCatalog=false;
  ws.onopen=()=>{if(connection===ws){connected=true;emit("connected");}};
  ws.onclose=()=>{if(connection===ws){connected=false;emit("disconnected");}};
  ws.onerror=()=>{if(connection===ws)emit("error",{message:"Spielserver momentan nicht erreichbar."});};
  ws.onmessage=e=>{
   if(connection!==ws||typeof e.data!=="string"||e.data.length>32768)return;
   let m;try{m=JSON.parse(e.data);}catch{return;}
   if(m?.type==="catalog"&&!receivedCatalog&&!room){receivedCatalog=applyCatalog(m);return;}
   if(m?.type==="joined"&&validRoom(m.room)&&colors.has(m.role)&&validVariant(m.variant)&&rev(m.revision)&&validToken(m.token)){
    room=m.room;role=m.role;variant=m.variant;revision=m.revision;emit("joined",{room,role,variant,revision,token:m.token});
   }else if(m?.type==="state"&&room&&m.room===room&&m.variant===variant&&rev(m.revision)&&m.revision>=revision&&
     names.has(m.status)&&colors.has(m.turn)&&(m.winner===null||colors.has(m.winner))&&
     Array.isArray(m.moves)&&m.moves.length<=2000&&m.moves.every(s=>validMove(s,variant))&&Array.isArray(m.legalMoves)&&
     m.legalMoves.length<=(format.extendedHandId(variant)?768:512)&&m.legalMoves.every(s=>validPrimary(s,variant))&&typeof m.online?.white==="boolean"&&typeof m.online?.black==="boolean"){
    const state=decodePosition(m.fen,variant,m.status,m.moves.length);if(!state||state.turn!==m.turn)return;
    const cfg=descriptors[variant];
    if(format.extinctionId(variant)){
     const end=window.SchachNovaFairyRules.extinctionEnding(m.fen);
     if(m.status==="variant_win"){
      if(!end||m.reason!=="kind_extinguished"||m.winner!==(end.winner==="w"?"white":"black"))return;
     }else if(end||m.status==="checkmate"||m.reason==="kind_extinguished")return;
    }
    const pockets=cfg.reserves?readPockets(m.pockets,state.pockets,variant):null;
    if(cfg.reserves&&!pockets)return;
    const placement=format.placementId(variant), setup=placement&&state.setup;
    if(placement){
     const n=m.moves.length, boundary=Math.min(n,16);
     if(setup!==(n<16)||m.legalMoves.some(s=>s.includes("@")!==setup)||
        m.moves.some((s,i)=>s.includes("@")!==(i<16))||
        ["white","black"].some(side=>Array.from("NBRQK").some(p=>(pockets[side][p]||0)!==(state.pockets[side][p]||0))))return;
     const visited=new Set();
     for(const [i,move] of m.moves.slice(0,boundary).entries()){
      const [piece,sq]=format.splitMove(move), white=i%2===0;
      if(sq[1]!== (white?"1":"8")||visited.has(sq))return;
      visited.add(sq);
      if(n<=16&&state.board[format.index(sq,cfg)]!==(white?piece[0]:piece[0].toLowerCase()))return;
     }
     if(n<=16&&(state.turn!==(n%2?"black":"white")||64-state.board.filter(x=>x===".").length!==16+n))return;
     if(setup&&m.legalMoves.some(s=>{
      const [piece,sq]=format.splitMove(s);
      return sq[1]!==(state.turn==="white"?"1":"8")||state.board[format.index(sq,cfg)]!=="."||
       !pockets[state.turn][piece[0]];
     }))return;
    }
    const checksRemaining=cfg.checks?readChecks(m.checksRemaining,state.counters,cfg.kings==="fivecheck"?5:3):null;
    if(cfg.checks&&!checksRemaining)return;
    const active=m.status==="playing"&&m.turn===role;
    let duckState=null,duckTargets=null;
    if(variant==="duck"){
     duckState=duck.load(state.board,m.fen,m.duckSquare);
     const masks=m.duckTargets;
     if(!duckState||!masks||typeof masks!=="object"||Array.isArray(masks)||
        Object.keys(masks).length!==(active?m.legalMoves.length:0)||
        (active&&!m.legalMoves.every(piece=>Object.hasOwn(masks,piece)&&
          typeof masks[piece]==="string"&&/^[a-f0-9]{16}$/.test(masks[piece]))))return;
     duckTargets=masks;
    }
    revision=m.revision;
    emit("state",{room,role,variant,revision,board:state.board,moves:m.moves,status:m.status,turn:m.turn,winner:m.winner,
      reason:String(m.reason||"").slice(0,100),online:m.online,checksRemaining,pockets,setup,duckState,duckTargets,duckSquare:duckState?m.duckSquare:null,
      legalMoves:active?m.legalMoves:[]});
   }else if(m?.type==="rejected")emit("rejected",{reason:String(m.reason||"Anfrage abgelehnt.").slice(0,160),code:String(m.code||"").slice(0,48)});
  };
 }
 function disconnect(){
  closeProbe();
  const old=connection;connection=null;connected=false;room=null;role=null;variant=null;revision=0;
  if(old){old.onopen=old.onclose=old.onmessage=old.onerror=null;try{old.close();}catch{}}
 }
 const api={
  connect,disconnect,discover,decodeFen,validRoom,validToken,validMove,validVariant,moveSquares,inviteUrl,inviteRoom,
  get variants(){return variants;},
  variantInfo(id){return validVariant(id)?descriptors[id]:null;},
  get state(){return {room,role,variant,revision,connected};},
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
  create(color,variant="standard"){
   if(!["white","black","random"].includes(color))throw Error("Ungültige Farbe.");
   if(!validVariant(variant))throw Error("Unbekannte Schachvariante.");
   send({type:"create",variant,color,...(format.rectangularId(variant)?{boardFormat:format.capability}:{}),...(format.extendedId(variant)?{extendedBoardFormat:format.extendedCapability}:{}),...(format.extendedHandId(variant)?{extendedHandFormat:format.extendedHandCapability}:{}),...(format.placementId(variant)?{placementFormat:format.placementCapability}:{}),...(format.extinctionId(variant)?{extinctionFormat:format.extinctionCapability}:{}),...(variant==='duck'?{duckFormat:duck.capability}:{})});
  },
  join(code,variant){
   if(!validRoom(code))throw Error("Ungültiger Raumcode.");
   if(variant!==undefined&&!validVariant(variant))throw Error("Unbekannte Schachvariante.");
   send({type:"join",room:code,boardFormat:format.capability,extendedBoardFormat:format.extendedCapability,extendedHandFormat:format.extendedHandCapability,placementFormat:format.placementCapability,extinctionFormat:format.extinctionCapability,...(duck?{duckFormat:duck.capability}:{}),...(variant===undefined?{}:{variant})});
  },
  resume(code,token){if(!validRoom(code)||!validToken(token))throw Error("Kein gültiger Wiedereinstieg.");send({type:"resume",room:code,token,boardFormat:format.capability,extendedBoardFormat:format.extendedCapability,extendedHandFormat:format.extendedHandCapability,placementFormat:format.placementCapability,extinctionFormat:format.extinctionCapability,...(duck?{duckFormat:duck.capability}:{})});},
  move(uci){if(!room||!validMove(uci,variant))throw Error("Ungültiger Zug.");send({type:"move",room,revision,uci});},
  cancel(){if(room)send({type:"cancel",room,revision});},
  resign(){if(room)send({type:"resign",room,revision});}
 };
 window.SchachNovaOnline=Object.freeze(api);
})();
