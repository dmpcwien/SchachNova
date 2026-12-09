"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
class Socket {
 constructor(url){this.url=url;Socket.last=this;this.sent=[]}
 send(data){this.sent.push(JSON.parse(data))}
 close(){}
 emit(m){this.onmessage({data:JSON.stringify(m)})}
}
const global={window:{},WebSocket:Socket};
vm.runInNewContext(fs.readFileSync("app/src/main/assets/online-client.js","utf8"),global);
const api=global.window.SchachNovaOnline,events=[];
api.subscribe(e=>events.push(e));
api.connect();const ws=Socket.last;assert.match(ws.url,/^wss:\/\//);ws.onopen();
api.create("white");assert.deepEqual(ws.sent.at(-1),{type:"create",variant:"standard",color:"white"});
const room="1A2B3C4D5E",token="a".repeat(64),fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
ws.emit({type:"joined",room,variant:"standard",role:"white",token,revision:0});
const state={type:"state",room,variant:"standard",revision:0,moves:[],status:"playing",turn:"white",winner:null,online:{white:true,black:true},fen,legalMoves:["e2e4"]};
ws.emit(state);assert.equal(events.at(-1).type,"state");assert.equal(events.at(-1).board[52],"P");
api.move("e2e4");assert.deepEqual(ws.sent.at(-1),{type:"move",room,revision:0,uci:"e2e4"});
ws.emit({...state,turn:"black",revision:1,moves:["e2e4"]});
assert.equal(events.at(-1).legalMoves.length,0);
const before=events.length;ws.emit(state);ws.emit({...state,revision:3,fen:"garbage"});assert.equal(events.length,before);
assert.throws(()=>api.move("a1z9"),/Ungültiger Zug/);
api.disconnect();assert.throws(()=>api.move("e2e4"),/Ungültiger Zug/);
console.log("PASS: online protocol, server-authoritative game state, move guards, FEN and stale update validation");
