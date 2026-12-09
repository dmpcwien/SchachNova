(function(){
"use strict";
const game=document.getElementById("gameScreen"),button=document.getElementById("localFullscreenToggle");
if(!game||!button)return;
const rotationButton=document.getElementById("localPieceRotationToggle");
let rotationEnabled=true;
try{rotationEnabled=localStorage.getItem("schachnova.localPieceRotation")!=="off";}catch(_){}
window.SchachNovaLocalPieceRotationEnabled=rotationEnabled;
function syncRotation(){
 if(!rotationButton)return;
 rotationButton.hidden=!local();
 rotationButton.textContent=rotationEnabled?"↻ 180° AN":"↻ 180° AUS";
 rotationButton.setAttribute("aria-pressed",String(rotationEnabled));
 rotationButton.setAttribute("aria-label",rotationEnabled?"Figurendrehung ausschalten":"Figurendrehung einschalten");
 rotationButton.title="Automatische Figurendrehung nach jedem Zug "+(rotationEnabled?"ausschalten":"einschalten");
 game.classList.toggle("local-black-to-move",local()&&rotationEnabled&&game.classList.contains("local-face-to-face")&&game.dataset.localSideToMove==="black");
}
rotationButton?.addEventListener("click",()=>{
 rotationEnabled=!rotationEnabled;
 window.SchachNovaLocalPieceRotationEnabled=rotationEnabled;
 try{localStorage.setItem("schachnova.localPieceRotation",rotationEnabled?"on":"off");}catch(_){}
 window.SchachNovaLocalPieceRotationRefresh?.();
 syncRotation();
});
function local(){return !game.hidden&&document.getElementById("botMode")?.value==="human";}

const targets=[
 {screen:game, board:document.getElementById("board"), button},
 {screen:document.getElementById("rectPreview"), board:document.getElementById("rectPreviewBoard"), host:"#rectPreview .rect-preview-header"},
 {screen:document.getElementById("simultanPanel"), board:document.getElementById("simultanBoard"), host:"#simultanPanel .review-top"},
 {screen:document.getElementById("novaOnlineScreen"), board:document.getElementById("novaOnlineBoard"), button:document.getElementById("novaOnlineFullscreen"), gate:document.getElementById("novaOnlineRoom")},
].filter(target=>target.screen&&target.board);
const exit=document.createElement("button");
exit.type="button";
exit.className="nova-fullscreen-exit";
exit.textContent="×";
exit.setAttribute("aria-label","Vollbild verlassen");
exit.title="Vollbild verlassen (Esc oder Zurück)";
exit.addEventListener("click",()=>closeFullscreen());
let active=null;

function resizeBoard(){requestAnimationFrame(()=>window.dispatchEvent(new Event("resize")));}
function nativeFullscreen(enabled){
 // The optional bridge exists only in the Android app; all board layout also works in a browser.
 window.AndroidBoardView?.setImmersive(enabled);
}
function available(target){
 return !target.screen.hidden&&!target.gate?.hidden&&target.board.childElementCount>0;
}
function generic(target,enable){
 if(!target.stage)return;
 const add=enable?"add":"remove";
 target.screen.classList[add]("nova-generic-fs");
 target.stage.classList[add]("nova-generic-fs-stage");
 target.board.classList[add]("nova-generic-fs-board");
 for(let n=target.stage.parentElement;n&&n!==target.screen;n=n.parentElement)n.classList[add]("nova-generic-fs-path");
 if(target.dialog)target.dialog.classList[add]("nova-generic-fs-dialog");
 for(const [key,value] of [["--nova-fs-cols",target.cols],["--nova-fs-rows",target.rows],["--nova-fs-reserve",(target.reserve||0)+"px"]]){
  if(enable)target.screen.style.setProperty(key,String(value));else target.screen.style.removeProperty(key);
 }
}
function closeFullscreen(restoreFocus=true){
 if(!active)return false;
 const target=active;
 active=null;
 generic(target,false);
 target.screen.classList.remove("nova-board-only");
 document.body.classList.remove("nova-board-only-open");
 exit.remove();
 target.button.setAttribute("aria-pressed","false");
 nativeFullscreen(false);
 if(restoreFocus&&available(target))target.button.focus({preventScroll:true});
 resizeBoard();
 return true;
}
function openFullscreen(target){
 if(!available(target))return;
 if(active)closeFullscreen(false);
 active=target;
 generic(target,true);
 target.screen.classList.add("nova-board-only");
 document.body.classList.add("nova-board-only-open");
 target.screen.append(exit);
 target.button.setAttribute("aria-pressed","true");
 nativeFullscreen(true);
 exit.focus({preventScroll:true});
 resizeBoard();
}
function sync(){
 syncRotation();
 for(const target of targets){
  const show=available(target);
  target.button.hidden=!show;
  if(!show&&active===target)closeFullscreen(false);
 }
}
function wire(target){
 if(!target.button){
  target.button=document.createElement("button");
  target.button.type="button";
  target.button.className="local-fullscreen-toggle";
  document.querySelector(target.host)?.append(target.button);
 }
 target.button.textContent="⛶ Vollbild";
 target.button.setAttribute("aria-pressed","false");
 target.button.setAttribute("aria-label","Schachbrett im Vollbild anzeigen");
 target.button.addEventListener("click",()=>openFullscreen(target));
 const observer=new MutationObserver(sync);
 observer.observe(target.screen,{attributes:true,attributeFilter:["hidden"]});
 if(target.gate)observer.observe(target.gate,{attributes:true,attributeFilter:["hidden"]});
 observer.observe(target.board,{childList:true});
}
for(const target of targets)wire(target);
function register({screen,board,button,stage,cols=8,rows=8,dialog,reserve=0}){
 if(!screen||!board||!button||!stage||!screen.contains(stage)||!stage.contains(board)||cols<1||rows<1)return false;
 const model={screen,board,button,stage,cols,rows,dialog,reserve};
 const known=targets.find(t=>t.board===board);
 if(known){
  if(active===known)generic(known,false);
  Object.assign(known,model);
  if(active===known)generic(known,true);
 }else{targets.push(model);wire(model);}
 sync();return true;
}
function back(){
 if(!active)return false;
 if(active.dialog?.open){active.dialog.close();return true;}
 // A promotion or result belongs to the game, not to the underlying menu.
 const onlinePromotion=document.getElementById("novaOnlinePromotion");
 if(onlinePromotion?.open){onlinePromotion.close();return true;}
 const visibleDialog=[["promotionDialog","promotionCancel"],["simultanPromotionDialog","simultanPromotionCancel"],["resultDialog","closeResultButton"]]
  .find(([id])=>{const el=document.getElementById(id);return el&&!el.hidden;});
 if(visibleDialog){
  document.getElementById(visibleDialog[1])?.click();
  return true;
 }
 return closeFullscreen();
}
document.addEventListener("keydown",event=>{
 if(event.key==="Escape"&&!event.defaultPrevented&&back())event.preventDefault();
});
const mode=document.getElementById("botMode");
mode?.addEventListener("change",sync);
if(mode)new MutationObserver(sync).observe(mode,{attributes:true,attributeFilter:["value"]});
sync();
window.SchachNovaLocalFullscreen={close:closeFullscreen,back,sync,register};
})();
