/* Launch local games that do not share the standard engine or the saved offline position. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 const picker=$("variantSelect"),home=$("homeScreen"),opponent=$("variantOpponent");
 if(!picker||!home||!opponent)return;
 const modes={
  duck:{label:"Entenschach",local:true,bot:window.SchachNovaDuck?.botAvailable===true,players:2},
  bughouse:{label:"Tandemschach · Bughouse",local:true,bot:!!window.SchachNovaBughouseBot,players:4},
 };
 window.SchachNovaVariants=Object.freeze({...window.SchachNovaVariants,...modes});
 for(const [id,v] of Object.entries(modes)){
  if(picker.querySelector('option[value="'+id+'"]'))continue;
  const item=document.createElement("option");item.value=id;item.textContent=v.label+(v.bot?" (lokal oder gegen Bot)":" (lokal, "+v.players+" Personen)");picker.append(item);
 }
 const online=opponent.querySelector('option[value="online"]');
 const net=window.SchachNovaOnline;
 if(online){online.disabled=true;online.textContent="Online über Online-Lobby";}
 function status(){
  const active=!!document.querySelector('[data-mode="variants"].active');
  const item=active?modes[picker.value]:null;
  if(online){
   const duckOnline=active&&picker.value==="duck"&&net?.validVariant("duck");
   if(active&&picker.value==="duck"&&!duckOnline)net?.discover();
   const tandemOnline=active&&picker.value==="bughouse"&&!!window.SchachNovaTandemOnline;
   online.disabled=!(duckOnline||tandemOnline);
   online.textContent=(duckOnline||tandemOnline)?"Online mit Einladung":"Online über Online-Lobby";
   if(!(duckOnline||tandemOnline)&&opponent.value==="online")opponent.value="local";
  }
  const duckFixed=active&&(picker.value==="bughouse"||(picker.value==="duck"&&opponent.value!=="online"));
  for(const key of ["timeChooser","homeBotStrength"])
   $(key)?.classList.toggle("duck-config-no-controls",duckFixed);
  if(item&&$("variantModeAvailability"))
   $("variantModeAvailability").textContent=item.bot&&opponent.value==="bot"
    ?(picker.value==="bughouse"?"Du spielst A Weiß mit drei Offline-Bots. Zwei Bretter, fünf Minuten je Sitz.":"Du spielst Weiß, der Offline-Bot spielt Schwarz. Ohne Uhr, feste Schwierigkeit.")
    :opponent.value==="online"?(picker.value==="bughouse"?"Vier Spieler, zwei Bretter, auch gemeinsam mit dem PC.":"Zwei Spieler über Einladungscode, auch am PC.") :"Lokaler Modus für "+item.players+" Personen auf einem Gerät.";
 }
 net?.subscribe(event=>{if(event.type==="catalog")status();});
 picker.addEventListener("change",status);
 opponent.addEventListener("change",status);
 $("variantVsBot")?.addEventListener("change",status);
 document.querySelectorAll("[data-mode]").forEach(button=>button.addEventListener("click",status));
 $("launchGame").addEventListener("click",event=>{
  if(home.hidden||!document.querySelector('[data-mode="variants"].active')||!modes[picker.value])return;
  event.preventDefault();event.stopImmediatePropagation();
  if(picker.value==="duck"){
   if(opponent.value==="online"){
    if(!window.SchachNovaOpenOnlineVariant?.("duck",event.currentTarget)&&$("homeNotice"))$("homeNotice").textContent="Die Online-Lobby ist gerade nicht verfügbar.";
    return;
   }
   const launched=window.SchachNovaDuck?.open(event.currentTarget,{vsBot:opponent.value==="bot"});
   if(!launched&&$("homeNotice"))$("homeNotice").textContent="Entenschach konnte nicht gestartet werden.";
  }
  if(picker.value==="bughouse"){
   if(opponent.value==="online")window.SchachNovaTandemOnline?.open(event.currentTarget);
   else window.SchachNovaBughouse?.open({vsBot:opponent.value==="bot"});
  }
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
