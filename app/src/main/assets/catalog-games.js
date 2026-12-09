/* Launch local games that do not share the standard engine or the saved offline position. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 const picker=$("variantSelect"),home=$("homeScreen"),opponent=$("variantOpponent");
 if(!picker||!home||!opponent)return;
 const modes={
  duck:{label:"Entenschach",local:true,bot:false,players:2},
  bughouse:{label:"Tandemschach · Bughouse",local:true,bot:false,players:4},
 };
 window.SchachNovaVariants=Object.freeze({...window.SchachNovaVariants,...modes});
 for(const [id,v] of Object.entries(modes)){
  if(picker.querySelector('option[value="'+id+'"]'))continue;
  const item=document.createElement("option");item.value=id;item.textContent=v.label+" (lokal, "+v.players+" Personen)";picker.append(item);
 }
 const online=opponent.querySelector('option[value="online"]');
 if(online){online.disabled=true;online.textContent="Online nur im klassischen Spiel";}
 function status(){
  const item=modes[picker.value];
  if(item&&$("variantModeAvailability"))
   $("variantModeAvailability").textContent="Lokaler Modus für "+item.players+" Personen auf einem Gerät.";
 }
 picker.addEventListener("change",status);
 opponent.addEventListener("change",status);
 $("launchGame").addEventListener("click",event=>{
  if(home.hidden||!document.querySelector('[data-mode="variants"].active')||!modes[picker.value])return;
  event.preventDefault();event.stopImmediatePropagation();
  if(picker.value==="duck")window.SchachNovaDuck?.open(event.currentTarget);
  if(picker.value==="bughouse")window.SchachNovaBughouse?.open();
 },true);
 function registerDuck(){
  const board=$("duckBoard");
  window.SchachNovaLocalFullscreen?.register({screen:$("duckScreen"),board,stage:board,button:$("duckFullscreen"),dialog:$("duckPromotionDialog")});
 }
 registerDuck();
 window.addEventListener("schachnova:bughouse-open",()=>{
  for(const id of ["A","B"]){
   const b=$("novaBughouseFull"+id);
   if(window.SchachNovaLocalFullscreen?.register({screen:$("novaBughouseScreen"),board:$("novaBughouseBoard"+id),
      button:b,stage:$("novaBughouseStage"+id),dialog:$("novaBughousePromotion"),reserve:122})&&b)b.hidden=false;
  }
 });
 const before=window.schachNovaGoBack;
 window.schachNovaGoBack=function(){
  if(window.SchachNovaAdvancedVariants?.goBack?.())return true;
  if(window.SchachNovaDuck?.back?.())return true;
  if(window.SchachNovaBughouse?.isOpen?.()){
   const dialog=$("novaBughouseScreen")?.querySelector("dialog[open]");
   if(dialog?.open){dialog.close();return true;}
   if(window.SchachNovaLocalFullscreen?.back?.())return true;
   window.SchachNovaBughouse.close();return true;
  }
  return before?.()||false;
 };
})();
