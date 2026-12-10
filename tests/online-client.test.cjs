"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
class Socket {
 constructor(url){this.url=url;Socket.last=this;this.sent=[]}
 send(data){this.sent.push(JSON.parse(data))}
 close(){}
 emit(m){this.onmessage({data:JSON.stringify(m)})}
}
const global={window:{},WebSocket:Socket,URL};
vm.runInNewContext(fs.readFileSync("app/src/main/assets/online-board-format.js","utf8"),global);
vm.runInNewContext(fs.readFileSync("app/src/main/assets/online-client.js","utf8"),global);
const api=global.window.SchachNovaOnline,events=[];
api.subscribe(e=>events.push(e));
const room="1A2B3C4D5E",token="a".repeat(64),fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const state={type:"state",room,variant:"standard",revision:0,moves:[],status:"playing",turn:"white",winner:null,online:{white:true,black:true},fen,legalMoves:["e2e4"]};
function connect(){
 api.connect();const ws=Socket.last;assert.match(ws.url,/^wss:\/\//);ws.onopen();return ws;
}
function joined(ws,variant,role="white"){ws.emit({type:"joined",room,variant,role,token,revision:0});}
let ws=connect();
api.create("white");assert.deepEqual(ws.sent.at(-1),{type:"create",variant:"standard",color:"white"});
joined(ws,"standard");
ws.emit(state);assert.equal(events.at(-1).type,"state");assert.equal(events.at(-1).board[52],"P");
api.move("e2e4");assert.deepEqual(ws.sent.at(-1),{type:"move",room,revision:0,uci:"e2e4"});
ws.emit({...state,turn:"black",fen:fen.replace(" w "," b "),revision:1,moves:["e2e4"]});
assert.equal(events.at(-1).legalMoves.length,0);
const before=events.length;ws.emit(state);ws.emit({...state,revision:3,fen:"garbage"});assert.equal(events.length,before);
assert.throws(()=>api.move("a1z9"),/Ungültiger Zug/);
assert.throws(()=>api.move("P@e4"),/Ungültiger Zug/);
api.disconnect();assert.throws(()=>api.move("e2e4"),/Ungültiger Zug/);

ws=connect();
api.join(room);assert.deepEqual(ws.sent.at(-1),{type:"join",room,boardFormat:"rect-v1",extendedBoardFormat:"rect-v2",extendedHandFormat:"hand-v1",placementFormat:"placement-v1",extinctionFormat:"extinction-v1"},"The invite, not an unrelated selector, identifies its variant");
api.join(room,"chess960");assert.deepEqual(ws.sent.at(-1),{type:"join",room,variant:"chess960",boardFormat:"rect-v1",extendedBoardFormat:"rect-v2",extendedHandFormat:"hand-v1",placementFormat:"placement-v1",extinctionFormat:"extinction-v1"});
api.create("black","chess960");assert.deepEqual(ws.sent.at(-1),{type:"create",variant:"chess960",color:"black"});
assert.throws(()=>api.create("white","__proto__"),/Unbekannte Schachvariante/);
joined(ws,"chess960");
const chess960={...state,variant:"chess960",fen:"4k3/8/8/8/8/8/8/4K2R w H - 0 1",legalMoves:["e1h1"]};
ws.emit(chess960);assert.equal(events.at(-1).variant,"chess960");assert.deepEqual(Array.from(events.at(-1).legalMoves),["e1h1"]);
api.move("e1h1");assert.equal(ws.sent.at(-1).uci,"e1h1");
const verified=events.length;
ws.emit({...chess960,variant:"standard",revision:1});ws.emit({...chess960,room:"ABCDEF",revision:1});
assert.equal(events.length,verified,"Reject another room or a changed variant");
assert.equal(api.decodeFen(chess960.fen),null,"Don't accept Chess960-format rights in standard mode");

ws=connect();joined(ws,"crazyhouse");
const crazyhouse={...state,variant:"crazyhouse",fen:"4k3/8/8/8/4Q~3/8/8/4K3[Pn] w - - 0 1",pockets:{white:{P:1},black:{N:1}},legalMoves:["P@d4","e4e6"]};
ws.emit(crazyhouse);assert.equal(events.at(-1).pockets.white.P,1);assert.equal(events.at(-1).pockets.black.N,1);
assert.equal(events.at(-1).board[36],"Q");assert.equal(events.at(-1).board.length,64);
api.move("P@d4");assert.equal(ws.sent.at(-1).uci,"P@d4");
assert.throws(()=>api.move("p@d4"),/Ungültiger Zug/);
assert.deepEqual(Array.from(api.moveSquares("P@d4")),["P@","d4"]);
ws.emit({...crazyhouse,revision:1,pockets:undefined});
assert.equal(events.at(-1).pockets.black.N,1,"FEN can supply pockets when omitted");
const seen=events.length;ws.emit({...crazyhouse,revision:2,pockets:{white:{K:1},black:{}}});assert.equal(events.length,seen);

ws=connect();joined(ws,"threecheck");
const three={...state,variant:"threecheck",fen:fen.replace(" - 0 1"," - 2+3 0 1"),legalMoves:[]};
ws.emit({...three,checksRemaining:{white:2,black:3}});
assert.equal(events.at(-1).checksRemaining.white,2);
ws.emit({...three,revision:1});
assert.equal(events.at(-1).checksRemaining.black,3);
ws.emit({...three,revision:2,checksRemaining:{white:8,black:3}});
assert.equal(events.at(-1).revision,1);

ws=connect();joined(ws,"horde");
ws.emit({...state,variant:"horde",fen:"4k3/8/8/8/8/8/PPP5/8 w - - 0 1",legalMoves:["a2a3"]});assert.equal(events.at(-1).variant,"horde");
assert(!events.at(-1).board.includes("K"));
ws=connect();joined(ws,"atomic");
ws.emit({...state,variant:"atomic",fen:"8/8/8/8/8/8/8/4K3 b - - 0 1",turn:"black",status:"variant_win",reason:"king_exploded",winner:"white",legalMoves:[]});
assert.equal(events.at(-1).status,"variant_win");assert.equal(events.at(-1).reason,"king_exploded");
assert.equal(api.decodeFen("8/8/8/8/8/8/8/4K3 b - - 0 1","atomic"),null,"Active Atomic game needs both kings");
const url=api.inviteUrl(room);
assert.equal(url,"https://schachnova-play-wien.onrender.com/play#1A2B3C4D5E");
assert.equal(api.inviteRoom(url),room);
assert.equal(api.inviteRoom("#1a2b3c4d5e"),room);
assert.equal(api.inviteRoom(" 1a2b3c4d5e "),room);
for(const forbidden of [url.replace("/play","/other"),url.replace("/play","/play?token="+token),url.replace("onrender.com","onrender.com.evil.example"),url+"."+token]){
 assert.equal(api.inviteRoom(forbidden),null);
}
assert.equal(api.inviteUrl(token),null);
console.log("PASS: online protocol, server authority, variant FEN and moves, pockets/checks, stale rejection and room-only links");
global.window.document={documentElement:{dataset:{schachnovaBrowser:"true"}}};
global.window.location={protocol:"http:",host:"127.0.0.1:9321"};
api.connect();assert.equal(Socket.last.url,"ws://127.0.0.1:9321/game");
global.window.location={protocol:"https:",host:"chess.example:443"};
api.connect();assert.equal(Socket.last.url,"wss://chess.example:443/game");
global.window.document.documentElement.dataset.schachnovaBrowser="false";
api.connect();assert.equal(Socket.last.url,"wss://schachnova-play-wien.onrender.com/game");

const standardDescriptor={id:"standard",label:"Klassisch",width:8,height:8,notation:"uci",symbols:"PNBRQK",reserves:false,castling960:false,checks:false,kings:"both"};
const newDescriptor={...standardDescriptor,id:"samplemode",label:"Geprüfte Testvariante",reserves:true};
api.disconnect();ws=connect();
ws.emit({type:"catalog",version:42,variants:[standardDescriptor,newDescriptor]});
assert.equal(api.validVariant("samplemode"),false,"Unknown wire version must not activate new variants");
ws.emit({type:"catalog",version:1,variants:[standardDescriptor,newDescriptor,
 {...standardDescriptor,id:"badgeometry",width:10},
 {...standardDescriptor,id:"__proto__"},
 {...standardDescriptor,id:"badnotation",notation:"uci-compound"}
]});
assert.equal(api.validVariant("samplemode"),true);
assert.equal(api.validVariant("badgeometry"),false);
assert.equal(api.validVariant("badnotation"),false);
assert.equal(api.variants.samplemode,"Geprüfte Testvariante");
api.create("white","samplemode");
assert.equal(ws.sent.at(-1).variant,"samplemode");
joined(ws,"samplemode");
ws.emit({...crazyhouse,variant:"samplemode"});
assert.equal(events.at(-1).pockets.white.P,1);
api.move("P@d4");
assert.equal(ws.sent.at(-1).uci,"P@d4");
ws.emit({type:"catalog",version:1,variants:[standardDescriptor]});
assert.equal(api.validVariant("samplemode"),true,"Don't replace the active room descriptor");
console.log("PASS: optional catalog compatibility, invalid formats, dynamic capability-specific parsing");

const anti={...standardDescriptor,id:"antichess",label:"Räuberschach",kings:"nonroyal"};
const five={...standardDescriptor,id:"fivecheck",label:"Fünf-Schach",kings:"fivecheck",checks:true};
ws=connect();
ws.emit({type:"catalog",version:1,variants:[standardDescriptor,anti,five]});
assert.equal(api.validMove("a7a8k","antichess"),true);
assert.equal(api.validMove("a7a8k","standard"),false);
joined(ws,"antichess");
const antistate={...state,variant:"antichess",fen:"K~7/7p/8/8/8/8/8/K6k b - - 0 1",revision:1,turn:"black",moves:["a7a8k"],legalMoves:["h7h6"]};
ws.emit(antistate);
assert.equal(events.at(-1).variant,"antichess");
assert.equal(events.at(-1).board.filter(x=>x==="K").length,2);
assert.equal(api.decodeFen(antistate.fen,"standard"),null);
ws.emit({...antistate,fen:"7p/8/8/8/8/8/1r6/8 w - - 0 2",status:"variant_win",turn:"white",winner:"white",reason:"no_pieces",revision:2,legalMoves:[]});
assert.equal(events.at(-1).winner,"white");
ws=connect();joined(ws,"fivecheck");
const fiveState={...state,variant:"fivecheck",fen:fen.replace(" - 0 1"," - 5+5 0 1")};
ws.emit(fiveState);
assert.equal(events.at(-1).checksRemaining.white,5);
ws.emit({...fiveState,revision:1,checksRemaining:{white:6,black:5}});
assert.equal(events.at(-1).revision,0);
ws.emit({...fiveState,revision:2,fen:fen.replace(" - 0 1"," - 0 1 +1+0")});
assert.equal(events.at(-1).checksRemaining.white,4);
assert.equal(events.at(-1).checksRemaining.black,5);
console.log("PASS: variant-specific king promotion, cumulative and remaining Five-Check counters");

const cap={...standardDescriptor,id:"capablanca",label:"Capablanca",width:10,symbols:"PNBRQKAC"};
const la={...standardDescriptor,id:"losalamos",label:"Los Alamos",width:6,height:6,symbols:"PNRQK"};
ws=connect();
ws.emit({type:"catalog",version:1,variants:[standardDescriptor,cap,la]});
assert.deepEqual(Object.keys(api.variants),["standard","capablanca","losalamos"]);
assert.equal(api.validMove("j2j4","capablanca"),true);
assert.equal(api.validMove("a7a8c","capablanca"),true);
assert.equal(api.validMove("a7a8c","standard"),false);
assert.equal(api.validMove("a5a6b","losalamos"),false);
assert.equal(api.validMove("g2g3","losalamos"),false);
assert.equal(api.validMove("j2j10","capablanca"),false);
assert.deepEqual(Array.from(api.moveSquares("a10j8a")),["a10","j8"]);
assert.equal(api.decodeFen("5k4/10/10/10/10/10/10/5K4 w - - 0 1","capablanca").length,80);
assert.equal(api.decodeFen("5k4/010/10/10/10/10/10/5K4 w - - 0 1","capablanca"),null);
assert.equal(api.decodeFen("5k4/11/10/10/10/10/10/5K4 w - - 0 1","capablanca"),null);
assert.equal(api.decodeFen("3k2/6/6/6/6/B2K2 w - - 0 1","losalamos"),null);
assert.equal(api.decodeFen("3k2/6/6/6/6/3K2 w K - 0 1","losalamos"),null);
api.create("white","capablanca");
assert.equal(ws.sent.at(-1).boardFormat,"rect-v1");
console.log("PASS: strict geometry, two-digit FEN files, variant-specific symbols and promotions");

ws=connect();
const capaHand={...cap,id:"capahouse",label:"Capablanca-Crazyhouse",reserves:true};
ws.emit({type:"catalog",version:1,variants:[standardDescriptor,cap,capaHand]});
assert.equal(api.validVariant("capahouse"),true);
api.create("white","capahouse");
assert.equal(ws.sent.at(-1).extendedHandFormat,"hand-v1");
joined(ws,"capahouse");
const capaState={...state,variant:"capahouse",fen:"9k/10/10/4C~5/10/10/10/K9[Ac] w - - 0 1",
 pockets:{white:{A:1},black:{C:1}},legalMoves:["A@j4"]};
ws.emit(capaState);
assert.equal(events.at(-1).board.length,80);
assert.equal(events.at(-1).pockets.black.C,1);
assert.deepEqual(Array.from(api.moveSquares("C@j4")),["C@","j4"]);
assert.equal(api.validMove("C@j9","capahouse"),false);
api.move("A@j4");assert.equal(ws.sent.at(-1).uci,"A@j4");
const capSeen=events.length;
ws.emit({...capaState,revision:10,pockets:{white:{K:1},black:{}}});
ws.emit({...capaState,revision:11,fen:capaState.fen.replace("[Ac]","[Kc]")});
assert.equal(events.length,capSeen,"Kings are never reusable in Capahouse");
assert.equal(api.decodeFen(capaState.fen,"capablanca"),null,"Regular Capablanca does not allow pockets");
console.log("PASS: expanded hand accepts variant-only compound figures and rejects royal drops");

const placementDescriptor={...standardDescriptor,id:"placement",label:"Aufstellungsschach",notation:"uci-placement",reserves:true};
ws=connect();
ws.emit({type:"catalog",version:1,variants:[standardDescriptor,{...placementDescriptor,notation:"uci"}]});
assert.equal(api.validVariant("placement"),false,"Need explicit wire notation");
ws=connect();ws.emit({type:"catalog",version:1,variants:[standardDescriptor,placementDescriptor]});
assert.equal(api.validVariant("placement"),true);
api.create("white","placement");
assert.deepEqual(ws.sent.at(-1),{type:"create",variant:"placement",color:"white",placementFormat:"placement-v1"});
joined(ws,"placement");
const placementStart={...state,variant:"placement",fen:"8/pppppppp/8/8/8/8/PPPPPPPP/8[KQRRBBNNkqrrbbnn] w - - 0 1",legalMoves:["K@e1","N@a1"]};
ws.emit(placementStart);
assert.equal(events.at(-1).setup,true);
assert.equal(events.at(-1).pockets.white.K,1);
for(const wrong of [
 {...placementStart,fen:placementStart.fen.replace("[K","[KK")},
 {...placementStart,fen:placementStart.fen.replace("[K","[")},
 {...placementStart,fen:placementStart.fen.replace("8[KQ","K7[KQ")},
 {...placementStart,fen:placementStart.fen.replace("PPPPPPPP","1PPPPPPP")},
 {...placementStart,pockets:{white:{K:1},black:{}}},
 {...placementStart,legalMoves:["K@a8"]},
 {...placementStart,legalMoves:["e2e4"]},
 {...placementStart,moves:["N@a1"]},
]){
 const n=events.length;ws.emit(wrong);assert.equal(events.length,n,"Incoherent setup cannot change state");
}
const setupMoves="R@a1 R@a8 N@b1 N@b8 B@c1 B@c8 Q@d1 Q@d8 K@e1 K@e8 B@f1 B@f8 N@g1 N@g8 R@h1 R@h8".split(" ");
const afterSetup={...placementStart,fen:fen.replace(" w ","[] w ").replace("0 1","0 9"),moves:setupMoves,revision:16,legalMoves:["e2e4"]};
ws.emit(afterSetup);
assert.equal(events.at(-1).setup,false);
assert.equal(events.at(-1).revision,16);
const afterCount=events.length;
ws.emit({...afterSetup,legalMoves:["K@a1"]});
ws.emit({...afterSetup,moves:[...setupMoves,"K@a1"],revision:17});
assert.equal(events.length,afterCount);
console.log("PASS: named placement rules, setup history/hand consistency and rejected late drops.");


global.window.SchachNovaFairyRules=require("../app/src/main/assets/fairy-rules.js");
const extinction={...standardDescriptor,id:"extinction",label:"Extinction",notation:"uci-extinction",kings:"nonroyal"};
ws=connect();
ws.emit({type:"catalog",version:1,variants:[standardDescriptor,extinction]});
assert.equal(api.validVariant("extinction"),true);
api.create("white","extinction");
assert.equal(ws.sent.at(-1).extinctionFormat,"extinction-v1");
assert.equal(api.validMove("b7a8k","extinction"),true);
joined(ws,"extinction");
const double="K~n1qkbn1/2pppppp/8/8/8/8/N7/RNBQKB1R b KQ - 0 1";
const ext={...state,variant:"extinction",fen:double,revision:1,turn:"black",moves:["b7a8k"],legalMoves:[]};
assert.equal(api.decodeFen(double,"extinction"),null,"active position cannot lack a species");
const last=events.length;
ws.emit(ext);
ws.emit({...ext,status:"variant_win",reason:"kind_extinguished",winner:"black"});
ws.emit({...ext,status:"checkmate",reason:"checkmate",winner:"white"});
assert.equal(events.length,last,"reject missing species in active play, wrong dual-capture winner and false checkmate");
ws.emit({...ext,status:"variant_win",reason:"kind_extinguished",winner:"white"});
assert.equal(events.at(-1).winner,"white");
assert.equal(events.at(-1).board.filter(x=>x==="K").length,2,"King promotion remains distinct and visible");
