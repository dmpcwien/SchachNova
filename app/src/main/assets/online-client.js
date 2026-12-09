"use strict";
/* Transport is deliberately independent of the offline engine and its journal. */
(function(){
 const ENDPOINT="wss://schachnova-play-wien.onrender.com/game";
 const names=new Set(["waiting","playing","checkmate","draw","resigned","cancelled"]);
 const colors=new Set(["white","black"]);
 const validRoom=s=>typeof s==="string"&&/^[A-Z0-9_-]{6,40}$/.test(s);
 const validToken=s=>typeof s==="string"&&/^[a-zA-Z0-9_-]{24,128}$/.test(s);
 const validMove=s=>typeof s==="string"&&/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(s);
 const rev=x=>Number.isSafeInteger(x)&&x>=0;
 function decodeFen(fen){
  if(typeof fen!=="string"||fen.length>140)return null;
  const [board,turn,_,ep,half,full,...extra]=fen.split(" ");
  if(!/^[wb]$/.test(turn)||!/^(?:-|K?Q?k?q?)$/.test(_)||!/^(-|[a-h][36])$/.test(ep)||!/^\d+$/.test(half)||!/^\d+$/.test(full)||extra.length)return null;
  const ranks=board.split("/");if(ranks.length!==8)return null;
  const out=[];
  for(const rank of ranks){
   if(!/^[1-8pnbrqkPNBRQK]+$/.test(rank))return null;
   const expanded=rank.replace(/[1-8]/g,x=>".".repeat(Number(x)));
   if(expanded.length!==8)return null;
   out.push(...expanded);
  }
  return out.filter(x=>x==="K").length===1&&out.filter(x=>x==="k").length===1?out:null;
 }
 let connection=null,room=null,role=null,revision=0,connected=false;
 const listeners=new Set();
 const emit=(type,data={})=>{for(const fn of listeners)fn({type,...data});};
 function send(data){
  if(!connected||!connection)throw Error("Keine Verbindung zum Spielserver.");
  connection.send(JSON.stringify(data));
 }
 function connect(){
  disconnect();
  const ws=new WebSocket(ENDPOINT);connection=ws;
  ws.onopen=()=>{if(connection===ws){connected=true;emit("connected");}};
  ws.onclose=()=>{if(connection===ws){connected=false;emit("disconnected");}};
  ws.onerror=()=>{if(connection===ws)emit("error",{message:"Spielserver momentan nicht erreichbar."});};
  ws.onmessage=e=>{
   if(connection!==ws||typeof e.data!=="string"||e.data.length>32768)return;
   let m;try{m=JSON.parse(e.data);}catch{return;}
   if(m?.type==="joined"&&validRoom(m.room)&&colors.has(m.role)&&m.variant==="standard"&&rev(m.revision)&&validToken(m.token)){
    room=m.room;role=m.role;revision=m.revision;emit("joined",{room,role,revision,token:m.token});
   }else if(m?.type==="state"&&room&&m.room===room&&m.variant==="standard"&&rev(m.revision)&&m.revision>=revision&&
     names.has(m.status)&&colors.has(m.turn)&&(m.winner===null||colors.has(m.winner))&&
     Array.isArray(m.moves)&&m.moves.length<=2000&&m.moves.every(validMove)&&Array.isArray(m.legalMoves)&&
     m.legalMoves.length<=256&&m.legalMoves.every(validMove)&&typeof m.online?.white==="boolean"&&typeof m.online?.black==="boolean"){
    const board=decodeFen(m.fen);if(!board)return;
    revision=m.revision;
    emit("state",{room,role,revision,board,moves:m.moves,status:m.status,turn:m.turn,winner:m.winner,reason:m.reason,online:m.online,
      legalMoves:m.status==="playing"&&m.turn===role?m.legalMoves:[]});
   }else if(m?.type==="rejected")emit("rejected",{reason:String(m.reason||"Anfrage abgelehnt.").slice(0,160),code:String(m.code||"").slice(0,48)});
  };
 }
 function disconnect(){
  const old=connection;connection=null;connected=false;room=null;role=null;revision=0;
  if(old){old.onopen=old.onclose=old.onmessage=old.onerror=null;try{old.close();}catch{}}
 }
 const api={
  connect,disconnect,decodeFen,validRoom,validToken,
  get state(){return {room,role,revision,connected};},
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},
  create(color){if(!["white","black","random"].includes(color))throw Error("Ungültige Farbe.");send({type:"create",variant:"standard",color});},
  join(code){if(!validRoom(code))throw Error("Ungültiger Raumcode.");send({type:"join",room:code,variant:"standard"});},
  resume(code,token){if(!validRoom(code)||!validToken(token))throw Error("Kein gültiger Wiedereinstieg.");send({type:"resume",room:code,token});},
  move(uci){if(!room||!validMove(uci))throw Error("Ungültiger Zug.");send({type:"move",room,revision,uci});},
  cancel(){if(room)send({type:"cancel",room,revision});},
  resign(){if(room)send({type:"resign",room,revision});}
 };
 window.SchachNovaOnline=Object.freeze(api);
})();
