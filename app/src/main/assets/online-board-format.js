"use strict";
/* Wire geometry is a deliberately small allowlist, not the local variant registry. */
(function(root){
 const rectangular=Object.freeze({
  losalamos:Object.freeze({width:6,height:6,symbols:"PNRQK",promotions:"qrn"}),
  capablanca:Object.freeze({width:10,height:8,symbols:"PNBRQKAC",promotions:"qrbnac"}),
  capahouse:Object.freeze({width:10,height:8,symbols:"PNBRQKAC",promotions:"qrbnac"}),
  janus:Object.freeze({width:10,height:8,symbols:"PNBRQKJ",promotions:"qrbnj"}),
  grand:Object.freeze({width:10,height:10,symbols:"PNBRQKAC",promotions:"qrbnac"})
 });
 const classic=Object.freeze({width:8,height:8,symbols:"PNBRQK",promotions:"qrbn"});
 const geometry=id=>Object.hasOwn(rectangular,id)?rectangular[id]:classic;
 const rectangularId=id=>Object.hasOwn(rectangular,id);
 const extendedId=id=>id==="janus"||id==="grand";
 function supportsShape(cfg){
  const g=geometry(cfg.id);
  return g.width===cfg.width&&g.height===cfg.height&&g.symbols===cfg.symbols;
 }
 const handPieces=(id,advertised=false)=>id==="placement"?"NBRQK":id==="capahouse"?"PNBRQAC":id==="crazyhouse"||(advertised&&!rectangularId(id))?"PNBRQ":"";
 const extendedHandId=id=>id==="capahouse";
 const placementId=id=>id==="placement";
 const extinctionId=id=>id==="extinction";
 const coord=/^[a-l](?:[1-9]|1[0-2])$/;
 function index(square,g){
  if(typeof square!=="string"||!coord.test(square))return -1;
  const col=square.charCodeAt(0)-97, row=g.height-Number(square.slice(1));
  return col<g.width&&row>=0?row*g.width+col:-1;
 }
 function square(i,g){return String.fromCharCode(97+i%g.width)+(g.height-Math.floor(i/g.width));}
 function splitMove(uci){
  if(typeof uci!=="string"||uci.length>7)return [];
  const drop=/^([PNBRQACK]@)([a-l][1-9][0-9]?)$/.exec(uci);
  if(drop)return drop.slice(1);
  const move=/^([a-l][1-9][0-9]?)([a-l][1-9][0-9]?)([a-z]?)$/.exec(uci);
  return move?move.slice(1):[];
 }
 function validMove(uci,cfg){
  const [from,to,extra]=splitMove(uci);
  if(!from||index(to,cfg)<0)return false;
  if(from.endsWith("@"))return cfg.reserves===true&&handPieces(cfg.id,cfg.reserves).includes(from[0])&&(!placementId(cfg.id)||/^[a-h][18]$/.test(to));
  return index(from,cfg)>=0&&(!extra||(geometry(cfg.id).promotions+(cfg.kings==="nonroyal"?"k":"")).includes(extra));
 }
 const api=Object.freeze({geometry,rectangularId,extendedId,extendedHandId,placementId,extinctionId,handPieces,supportsShape,index,square,splitMove,validMove,capability:"rect-v1",extendedCapability:"rect-v2",extendedHandCapability:"hand-v1",placementCapability:"placement-v1",extinctionCapability:"extinction-v1"});
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 else root.SchachNovaOnlineBoardFormat=api;
})(typeof window==="undefined"?globalThis:window);
