/*CAMERA_ORBIT_IJKL*/(function(){
const keys=Object.create(null);
const DEFAULTS={left:"KeyJ",right:"KeyL",up:"KeyI",down:"KeyK",menu:"ShiftRight",resetCam:"KeyC",slowToggle:"KeyE"};
const ACTIONS=[["left","Orbit left"],["right","Orbit right"],["up","Camera up"],["down","Camera down"],["menu","Menu key"],["resetCam","Reset view key"],["slowToggle","Slow motion key"]];
const STORE="ptCamBindings",GFXKEY="ptGfx",HUDKEY="ptHud",CHEATKEY="ptCheats",SLOWKEY="ptSlowMotion",PANELKEY="ptPanel";
const LANGKEY="ptLang";const TOUCH=(function(){try{return("ontouchstart"in window)||(navigator.maxTouchPoints||0)>0||!!(window.matchMedia&&matchMedia("(pointer:coarse)").matches)}catch(e){return!1}})();let lang="de";try{const lv=localStorage.getItem(LANGKEY);if("en"===lv||"de"===lv)lang=lv}catch(e){}
const bind=Object.assign({},DEFAULTS);
try{const saved=JSON.parse(localStorage.getItem(STORE)||"null");if(saved&&"object"==typeof saved)for(const k in DEFAULTS)"string"==typeof saved[k]&&saved[k]&&(bind[k]=saved[k])}catch(e){}
const gfx=Object.assign({scale:1,wireframe:!1,fov:1,dist:1,viewDist:10000,aa:"game",cull:!0,batch:!0,idleShadow:!0},(function(){try{const v=JSON.parse(localStorage.getItem(GFXKEY)||"null");return v&&"object"==typeof v?v:{}}catch(e){return{}}})());
const hud=Object.assign({progress:!1,keys:!1,pos:"top"},(function(){try{const v=JSON.parse(localStorage.getItem(HUDKEY)||"null");return v&&"object"==typeof v?v:{}}catch(e){return{}}})());
const cheat=Object.assign({speed:1,grip:1,others:!1},(function(){try{const v=JSON.parse(localStorage.getItem(CHEATKEY)||"null");return v&&"object"==typeof v?v:{}}catch(e){return{}}})());
const cheatState=()=>({speed:cheat.speed,grip:cheat.grip,others:!!cheat.others});
const slow=Object.assign({factor:1},(function(){try{const v=JSON.parse(localStorage.getItem(SLOWKEY)||"null");return v&&"object"==typeof v?v:{}}catch(e){return{}}})());
const slowFactor=()=>{const v=+slow.factor;return isFinite(v)&&v>0?Math.max(.05,Math.min(1,v)):1};
const slowOn=()=>!1!==slow.on;
const slowNow=()=>slowOn()?slowFactor():1;
const saveSlow=()=>persist(SLOWKEY,{factor:slowFactor(),on:slowOn()});
const syncSlow=()=>{try{const w=window.__ptSimWorker;if(w)w.postMessage({ptSlow:slowNow()})}catch(e){}};
let slowUiSync=()=>{};
const toggleSlow=()=>{slow.on=!slowOn(),saveSlow(),syncSlow(),slowUiSync()};
window.__ptSlowFactor=slowNow;window.__ptSlowUsed=!1;
window.__ptGhostRate=()=>1;
window.__ptAA=function(gameValue){try{if("off"===gfx.aa)return!1;if("msaa"===gfx.aa)return!0;return!!gameValue}catch(e){return gameValue}};
window.__ptCheatSpeed=function(){try{return Math.max(1,Math.min(4,+cheat.speed||1))}catch(e){return 1}};try{window.__ptStallTrace=JSON.parse(localStorage.getItem("ptStallTrace")||"null")}catch(e){}
window.__ptCtlQ=[];window.__ptRecLast=-1;window.__ptRecMode=new WeakMap();window.__ptRecStat={mode:0,ev:0,last:-1,q:0,seed:0,drop:0};window.__ptSeeded=new Set();
window.__ptRec=function(rec,prev,cur){try{
if(!rec||!cur)return;
var cf=+cur.frames;if(!(cf>=0))cf=-1;
var q=window.__ptCtlQ;
if(cf>=0&&cf<window.__ptRecLast){window.__ptRecLast=-1;var wnd=cf+64,keep=[],iz;for(iz=0;iz<q.length;iz++){if(q[iz][0]<=wnd)keep.push(q[iz]);else window.__ptRecStat.drop++}q.length=0;for(iz=0;iz<keep.length;iz++)q.push(keep[iz])}
if(!window.__ptSeeded.has(rec)){window.__ptSeeded.add(rec);try{rec.recordFrame(0,cur.controls);window.__ptRecStat.seed=1}catch(x){window.__ptRecStat.seed=-1}}
var mode=window.__ptRecMode.get(rec);
if(mode===void 0){mode=q.length>0;window.__ptRecMode.set(rec,mode);window.__ptRecStat.mode=mode?1:0}
if(!mode){if(prev&&prev.frames!=null)rec.recordFrame(prev.frames,cur.controls);return}
if(q.length>8192)q.splice(0,q.length-8192);
var k=0,e;
while(k<q.length&&q[k][0]<=cf){e=q[k++];if(e[0]>window.__ptRecLast){try{rec.recordFrame(e[0],{up:!!(1&e[1]),right:!!(2&e[1]),down:!!(4&e[1]),left:!!(8&e[1]),reset:!!(16&e[1])});window.__ptRecStat.ev++}catch(x){}window.__ptRecLast=e[0]}}
if(k)q.splice(0,k);
window.__ptRecStat.last=window.__ptRecLast;window.__ptRecStat.q=q.length;
}catch(x){}};
let yaw=0,pitch=0,open=!1,capture=null,panel=null,tabBar=null,panelBody=null,replayStatus=null,camCalls=0,camHintEl=null,boardBtn=null;
const pad={up:!1,down:!1,left:!1,right:!1};
const tabs=[],tabHooks={},rate=2,limit=1.25;
const TRACK_NAMES=__PT_TRACK_NAMES__;
const OFFICIAL=__PT_OFFICIAL__;
// The community tracks the game ships, by id, with the file the build serves for each.
const COMMUNITY=__PT_COMMUNITY__;
const RECORD_RE=/^(polytrack_v\d+_[a-z]+_)record_(\d+)_([a-z]+)_([0-9a-f]{64})$/i;
const HISTKEY="pthist_";const trackFilter={on:!0};const curTrack={id:null,at:0,pending:0};let drawBusy=0;
// Track files the game itself fetched, by id. The simulation still needs a file for a community
// track that was never opened here, so COMMUNITY says where its copy is on the build's origin.
const trackUrls=Object.create(null);
const TRACK_TABS=["Replays","Copy run","Brain","Cheat catcher","Move editor"];
// Runs every tab hook that follows the current track, so a missed track change never leaves a tab
// on the old track.
const runTrackHooks=()=>{try{for(const k of TRACK_TABS)tabHooks[k]&&tabHooks[k]()}catch(e){}};
// The current track changes only when the game itself loads a track file or opens a board for the
// track the player picked. Record reads and the mod's own leaderboard calls name many tracks
// (the track list reads the record of every card), so they never move the current track.
const setCurTrack=id=>{if("string"!=typeof id||!id)return;id=id.toLowerCase();if(id===curTrack.id)return;curTrack.id=id,curTrack.at=Date.now();if(drawBusy)return void(curTrack.pending=1);runTrackHooks()};
function listHistory(){const out=[];try{for(const k of Object.keys(localStorage)){if(0!==k.indexOf(HISTKEY))continue;try{const v=JSON.parse(localStorage.getItem(k)||"null");if(!v||"string"!=typeof v.recording||!v.recording||"number"!=typeof v.frames)continue;out.push({key:k,slot:v.slot|0,kind:"string"==typeof v.kind?v.kind:"default",prefix:"string"==typeof v.prefix?v.prefix:"polytrack_v5_prod_",id:String(v.id||"").toLowerCase(),frames:v.frames,recording:v.recording,at:v.at|0})}catch(e){}}}catch(e){}return out}
function pruneHistory(){try{const all=listHistory();if(all.length<=160)return;all.sort(((a,b)=>a.at-b.at));for(let i=0;i<all.length-160;i++)try{localStorage.removeItem(all[i].key)}catch(e){}}catch(e){}}
function archiveRecord(key,val){try{const m=RECORD_RE.exec(key);if(!m||!val)return;const old=localStorage.getItem(key);if(!old||old===val)return;let o=null;try{o=JSON.parse(old)}catch(e){return}if(!o||"string"!=typeof o.recording||!o.recording||"number"!=typeof o.frames)return;const id=m[4].toLowerCase(),at=Date.now();localStorage.setItem(HISTKEY+m[2]+"_"+m[3]+"_"+id+"_"+o.frames+"_"+at,JSON.stringify({slot:Number(m[2]),kind:m[3],prefix:m[1],id:id,frames:o.frames,recording:o.recording,at:at}));pruneHistory()}catch(e){}}
(function(){try{const SP=Storage.prototype;if(SP.__ptRecHooked)return;SP.__ptRecHooked=1;const si=SP.setItem;SP.setItem=function(k,v){try{"string"==typeof k&&archiveRecord(k,v)}catch(e){}return si.call(this,k,v)}}catch(e){}})();
(function(){try{const byUrl={};for(const id in OFFICIAL)byUrl[OFFICIAL[id].url]=id;const mark=(u,fromFetch)=>{try{const raw=String(u),tq=/[?&]trackId=([0-9a-f]{64})/i.exec(raw);if(tq){const uh=/[?&]userTokenHash=([0-9a-f]{64})/i.exec(raw);uh&&(window.__ptUserHash=uh[1]);if(!fromFetch)return setCurTrack(tq[1])}const s=raw.split("?")[0].split("#")[0];if(byUrl[s])return setCurTrack(byUrl[s]);const m=/tracks\/[^?#]*?([0-9a-f]{64})\.track/i.exec(s);if(m)trackUrls[m[1].toLowerCase()]=raw,setCurTrack(m[1])}catch(e){}};
const f=window.fetch;if(f&&!f.__ptHooked){const wf=function(i){try{mark("string"==typeof i?i:i&&i.url,1)}catch(e){}return f.apply(this,arguments)};wf.__ptHooked=1,window.fetch=wf}const op=XMLHttpRequest.prototype.open;if(op&&!op.__ptHooked){const wo=function(m,u){try{mark(u)}catch(e){}return op.apply(this,arguments)};wo.__ptHooked=1,XMLHttpRequest.prototype.open=wo}}catch(e){}})();
/* ---------- the menu/loading wordmark becomes the mod's name ---------- */
// The logo is one 1000x200 image, and the game fades its loading screen in once that image has
// loaded, so the image stays in the page (invisible and empty) and the name is drawn in the
// game's own font, ForcedSquare, in the same box and the logo's two blues.
(function(){
const CSS=".pt-logo{position:relative;display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:0;transition:opacity .25s ease-out}\n"+
".pt-logo.pt-shown{opacity:1}\n"+
".pt-logo>span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-family:ForcedSquare,Arial,sans-serif;font-size:clamp(46px,15.2vw,200px);line-height:1;letter-spacing:.01em;white-space:nowrap}\n"+
".pt-logo>.pt-logo-stroke{color:#b3c1ff;-webkit-text-stroke:12px #112052}\n"+
".pt-logo>.pt-logo-fill{color:#b3c1ff}";
// At document_start there is no head to put a stylesheet in yet, so this runs when the logo
// shows up (and again on DOMContentLoaded).
function injectCss(){
try{
if(document.getElementById("pt-logo-css"))return;
const s=document.createElement("style");
s.id="pt-logo-css",s.textContent=CSS,(document.head||document.documentElement).appendChild(s)
}catch(e){}}
function make(img){
if(!img||img.__ptLogo)return;
injectCss();
img.__ptLogo=1;
const box=document.createElement("div");box.className="logo pt-logo";
const stroke=document.createElement("span");stroke.className="pt-logo-stroke",stroke.textContent="PolyMod",stroke.setAttribute("aria-hidden","true");
const fill=document.createElement("span");fill.className="pt-logo-fill",fill.textContent="PolyMod";
box.appendChild(stroke),box.appendChild(fill);
// Hidden rather than removed: the game's own load handler reveals the screen through it.
try{img.style.display="none",img.style.position="absolute",img.style.width="0",img.style.height="0",img.setAttribute("aria-hidden","true")}catch(e){}
try{img.parentNode.insertBefore(box,img.nextSibling)}catch(e){return}
let ready=!1;
const paint=()=>{try{box.classList.toggle("pt-shown",ready&&!img.classList.contains("hidden"))}catch(e){}};
const loaded=()=>{ready=!0,paint()};
try{if(document.fonts&&document.fonts.load)document.fonts.load("200px ForcedSquare").then(loaded,loaded);else loaded()}catch(e){loaded()}
// The game fades the logo in and out by toggling the class on the image.
try{new MutationObserver(paint).observe(img,{attributes:!0,attributeFilter:["class"]})}catch(e){}
}
// One document scan per burst of DOM changes: the game builds its menu in a single task, so
// this costs nothing per added node.
function fullScan(){
try{const imgs=document.querySelectorAll('img[src*="logo.svg"]');for(let i=0;i<imgs.length;i++)make(imgs[i])}catch(e){}
}
let queued=0;
function queue(){if(queued)return;queued=1,setTimeout((function(){queued=0,fullScan()}),0)}
try{
fullScan();
// At document_start there is no documentElement yet, so the document itself is watched.
new MutationObserver(queue).observe(document,{childList:!0,subtree:!0});
"loading"===document.readyState&&document.addEventListener("DOMContentLoaded",(function(){injectCss(),fullScan()}),{once:!0})
}catch(e){}
})();

window.__ptCamPatch="PolyMod UI + IJKL orbit + HUD/gfx/debug/AA + drag/resize";
function saveCheat(){persist(CHEATKEY,cheat)}
function syncCheat(){try{const w=window.__ptSimWorker;if(w)w.postMessage({ptCheat:cheatState()})}catch(e){}}
(function(){try{const P=Worker.prototype;if(P.__ptCheatHooked)return;const post=P.postMessage;
P.postMessage=function(m,t){try{if(m&&"object"==typeof m&&!ArrayBuffer.isView(m)){window.__ptRawPost=post;if(window.__ptSimWorker!==this){window.__ptSimWorker=this,window.__ptSlowUsed=!1}if(3===m.messageType&&null==m.carRecording)window.__ptSlowUsed=!1;const c={};for(const k in m)c[k]=m[k];c.ptCheat=cheatState();c.ptSlow=slowNow();if(window.__ptAutoRecPending){c.ptAutoRec=window.__ptAutoRecPending;window.__ptAutoRecPending=null}m=c,window.__ptLastWorkerMsg=c}}catch(e){}
// The brain is armed as its own message: the worker returns early on a message that carries
// ptBrain, so folding it into the Init/CreateCar post would lose that post. A new race builds
// a new worker, which is exactly when it has to be told again.
const ret=void 0===t?post.call(this,m):post.call(this,m,t);
try{if(window.__ptBrainPending&&m&&"object"==typeof m&&(0===m.messageType||3===m.messageType))post.call(this,{ptBrain:window.__ptBrainPending})}catch(e){}
return ret};
const addL=P.addEventListener;P.addEventListener=function(t,f,o){try{if("message"===t&&!this.__ptTapped){this.__ptTapped=1;addL.call(this,"message",function(ev){try{const d=ev&&ev.data;if(d&&d.ptCheatAck)window.__ptAckStats=d.ptCheatAck;if(d&&d.ptSlowUsed)window.__ptSlowUsed=!0;if(d&&d.ptCtl){window.__ptCtlQ.push(d.ptCtl)}if(d&&"ptBrainReady" in d){try{window.__ptBrainReady&&window.__ptBrainReady(!!d.ptBrainReady)}catch(e){}}if(d&&"ptBrainNow" in d)window.__ptBrainNow=d.ptBrainNow||null;if(d&&"ptAutoReady" in d){try{window.__ptAutoReady&&window.__ptAutoReady(!!d.ptAutoReady)}catch(e){}}if(d&&d.ptStallTrace){window.__ptStallTrace=d.ptStallTrace;try{localStorage.setItem("ptStallTrace",JSON.stringify(d.ptStallTrace))}catch(e){};console.warn("[pt stall] frame "+d.ptStallTrace.at[0]+" at "+d.ptStallTrace.at[1]+" km/h")}}catch(e){}})}}catch(e){}return addL.call(this,t,f,o)};
P.__ptCheatHooked=!0}catch(e){}})();
const persist=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const save=()=>persist(STORE,bind),saveGfx=()=>persist(GFXKEY,gfx),saveHud=()=>persist(HUDKEY,hud);
const typing=()=>{const a=document.activeElement;return!!a&&("INPUT"===a.tagName||"TEXTAREA"===a.tagName||a.isContentEditable)};
const NAMES={ArrowUp:"\u2191",ArrowDown:"\u2193",ArrowLeft:"\u2190",ArrowRight:"\u2192",Space:"Space",ShiftLeft:"LShift",ShiftRight:"RShift",ControlLeft:"LCtrl",ControlRight:"RCtrl",AltLeft:"LAlt",AltRight:"RAlt",Tab:"Tab",Enter:"Enter",Backspace:"Backspace",Minus:"-",Equal:"=",Comma:",",Period:".",Slash:"/",Semicolon:";",Quote:"'",BracketLeft:"[",BracketRight:"]",Backquote:"`",Backslash:"\\",Escape:"Esc"};
const keyLabel=c=>NAMES[c]||("Key"===c.slice(0,3)?c.slice(3):"Digit"===c.slice(0,5)?c.slice(5):"Numpad"===c.slice(0,6)?"Num "+c.slice(6):c);
const DE={"Camera":"Kamera","Replays":"Wiederholungen","Graphics":"Grafik","Cheats":"Cheats","Help":"Hilfe","Orbit left":"Nach links drehen","Orbit right":"Nach rechts drehen","Orbit up":"Nach oben drehen","Orbit down":"Nach unten drehen","Camera up":"Kamera hoch","Camera down":"Kamera runter","Menu key":"Men\u00fctaste","Reset view key":"Taste Ansicht zur\u00fccksetzen","Reset camera":"Kamera zur\u00fccksetzen","Restore default keys":"Standardtasten wiederherstellen","Click, then press a key":"Anklicken, dann Taste dr\u00fccken","This track":"Diese Strecke","All tracks":"Alle Strecken","Refresh":"Aktualisieren","Loading\u2026":"Wird geladen\u2026","Show only the track you are on":"Nur die aktuelle Strecke zeigen","Replay this run":"Diese Fahrt abspielen","No replays stored for this track yet.":"F\u00fcr diese Strecke sind noch keine Wiederholungen gespeichert.","No stored replays yet.":"Noch keine Wiederholungen gespeichert."," replay":" Wiederholung"," replays":" Wiederholungen"," older run":" \u00e4ltere Fahrt","Loading track\u2026":"Strecke wird geladen\u2026","Replay started":"Wiederholung gestartet","Replay failed (hook error)":"Wiedergabe fehlgeschlagen (Hook-Fehler)","Replay failed: ":"Wiedergabe fehlgeschlagen: ","Replays re-simulate the recorded controls with the physics the game is running now, so a run recorded at a different Car speed (or before a speed change) will not reproduce exactly \u2014 re-record it with the setting you want to watch. The race clock and finish line use that same physics.":"Wiederholungen simulieren die aufgezeichneten Eingaben mit der aktuellen Physik. Eine Fahrt, die mit anderer Autogeschwindigkeit (oder vor einer \u00c4nderung) aufgenommen wurde, l\u00e4uft daher nicht exakt gleich ab \u2014 nimm sie mit der gew\u00fcnschten Einstellung neu auf. Rennuhr und Ziellinie nutzen dieselbe Physik.","Progress bar (top)":"Fortschrittsbalken (oben)","Pressed keys overlay":"Anzeige gedr\u00fcckter Tasten","Progress uses the game's checkpoint counter; it hides outside a race.":"Der Fortschritt nutzt den Checkpoint-Z\u00e4hler des Spiels und wird au\u00dferhalb eines Rennens ausgeblendet.","On":"An","Off":"Aus","Antialiasing":"Kantengl\u00e4ttung","Game":"Spiel","Wireframe":"Drahtgitter","Render scale":"Render-Skalierung","Camera distance":"Kameraabstand","Reapply":"Erneut anwenden","game setting":"Spieleinstellung","on (forced)":"an (erzwungen)","no renderer yet":"noch kein Renderer"," draws":" Draws","Car speed":"Autogeschwindigkeit","Car grip":"Grip","Reset to defaults":"Auf Standard zur\u00fccksetzen","Waiting for live telemetry...":"Warte auf Live-Telemetrie\u2026","Car pos":"Autoposition","Yaw / pitch":"Gier / Neigung","Pixel ratio":"Pixelverh\u00e4ltnis","Inputs":"Eingaben","Stall trace":"Stall-Trace","Draw calls":"Draw-Calls","Triangles":"Dreiecke","Copy diagnostics":"Diagnose kopieren","Copied":"Kopiert","Copy failed (console)":"Kopieren fehlgeschlagen (Konsole)"," held":" gehalten","none":"keine","Press a key\u2026":"Taste dr\u00fccken\u2026","Close (Right Shift)":"Schlie\u00dfen (Rechts-Shift)","Drag to resize":"Zum Gr\u00f6\u00dfen\u00e4ndern ziehen","Open PolyMod":"PolyMod \u00f6ffnen","Getting started":"Erste Schritte","Tabs":"Tabs","Before you race":"Vor dem Rennen","PolyMod is a local overlay: nothing is uploaded, every setting is stored in this game's local storage, and replays are listed for the profile slot that is active.":"PolyMod ist ein lokales Overlay: Es wird nichts hochgeladen, alle Einstellungen liegen im lokalen Speicher des Spiels, und Wiederholungen werden f\u00fcr den aktiven Profilplatz aufgelistet.","Camera \u2014 orbit with IJKL or the arrow pad, and click any key button to rebind it, including the menu key and the view-reset key. Reset camera clears the orbit offset.":"Kamera \u2014 mit IJKL oder dem Pfeilkreuz umkreisen; jede Tastenschaltfl\u00e4che l\u00e4sst sich neu belegen, auch Men\u00fctaste und Ansichtstaste. Kamera zur\u00fccksetzen l\u00f6scht den Versatz.","Replays \u2014 the runs stored for your profile. \u25b6 loads that run's track and plays it back in game.":"Wiederholungen \u2014 die gespeicherten Fahrten deines Profils. \u25b6 l\u00e4dt die Strecke der Fahrt und spielt sie im Spiel ab.","HUD \u2014 a progress bar driven by the game's checkpoint counter, and a pressed-keys overlay.":"HUD \u2014 ein Fortschrittsbalken aus dem Checkpoint-Z\u00e4hler des Spiels und eine Anzeige der gedr\u00fcckten Tasten.","Graphics \u2014 antialiasing, wireframe, render scale, FOV, camera distance and render distance. All of it applies live; Reapply is there after a resolution change.":"Grafik \u2014 Kantengl\u00e4ttung, Drahtgitter, Render-Skalierung, FOV, Kameraabstand und Sichtweite. Alles wirkt sofort; Erneut anwenden hilft nach einem Aufl\u00f6sungswechsel.","Cheats \u2014 car speed and grip. Reset to defaults returns to 1\u00d7 speed and 1\u00d7 grip.":"Cheats \u2014 Autogeschwindigkeit und Grip. Auf Standard zur\u00fccksetzen stellt 1\u00d7 Tempo und 1\u00d7 Grip wieder her.","Debug \u2014 FPS, frame time, draw calls, car position, and Copy diagnostics for bug reports.":"Debug \u2014 FPS, Framezeit, Draw-Calls, Autoposition, das Streckenmodell, die Live-Track-/Tasteneingaben der KI w\u00e4hrend einer Optimierung und Diagnose kopieren f\u00fcr Fehlerberichte.","Game follows PolyTrack's own Antialiasing setting, so the in-game toggle keeps working. Off and MSAA override the WebGL context and only take effect after restarting the game. SSAA 1.5\u00d7 and 2\u00d7 render larger and downsample, which is instant and can be combined with MSAA. On a weak GPU use SSAA 1.5\u00d7, or leave the render scale near 1.00.":"Spiel folgt der Kantengl\u00e4ttung von PolyTrack, der Schalter im Spiel bleibt also wirksam. Aus und MSAA \u00fcberschreiben den WebGL-Kontext und greifen erst nach einem Neustart. SSAA 1,5\u00d7 und 2\u00d7 rendern gr\u00f6\u00dfer und rechnen herunter \u2014 sofort wirksam und mit MSAA kombinierbar. Auf schwacher GPU: SSAA 1,5\u00d7 oder Render-Skalierung nahe 1,00.","Cheated runs will not verify. Leaderboard submissions replay your inputs, so a run made with speed or grip changes gets rejected. Use the Cheats tab for practice and reset it before a real attempt.":"Geschummelte Fahrten werden nicht verifiziert. Ranglisten-Uploads spielen deine Eingaben nach, daher wird eine Fahrt mit ge\u00e4ndertem Tempo oder Grip abgelehnt. Nutze die Cheats zum \u00dcben und setze sie vor einem echten Versuch zur\u00fcck.","Back up your profile before testing anything new. PolyMod stores its settings under ptCamBindings, ptGfx, ptHud, ptCheats, ptPanel and ptSeenHelp.":"Sichere dein Profil, bevor du etwas Neues testest. PolyMod speichert seine Einstellungen unter ptCamBindings, ptGfx, ptHud, ptCheats, ptPanel und ptSeenHelp.","Game keeps PolyTrack's own Antialiasing setting. Off and MSAA change the WebGL context, so they take effect after a restart. SSAA renders at a higher resolution and downsamples immediately; it stacks with MSAA.":"Spiel beh\u00e4lt die Kantengl\u00e4ttung von PolyTrack. Aus und MSAA \u00e4ndern den WebGL-Kontext und greifen nach einem Neustart. SSAA rendert in h\u00f6herer Aufl\u00f6sung und rechnet sofort herunter; l\u00e4sst sich mit MSAA kombinieren.","Ghost cars replay a recorded run frame by frame, so a ghost already moves at whatever speed that run was driven at. No extra multiplier is applied, and a run recorded at 2\u00d7 looks 2\u00d7 fast.":"Geister fahren eine aufgezeichnete Fahrt Bild f\u00fcr Bild ab, bewegen sich also schon mit dem Tempo der Aufnahme. Es wird kein zus\u00e4tzlicher Faktor angewendet; eine mit 2\u00d7 aufgenommene Fahrt wirkt doppelt so schnell.","Car speed raises the engine force inside the physics module, so acceleration and top speed scale while the race clock, checkpoints and every other car keep real timing. PolyTrack builds the physics module once at launch, so a new speed takes effect the next time you start the game. The engine force applies to every car simulated in that module, so rivals get it too. Grip above 1 makes the car resist sliding, below 1 lets it drift wide. Ghost cars replay a recorded run, so no extra multiplier is applied to them. Active while driving, not during replay playback.":"Autogeschwindigkeit erh\u00f6ht die Motorkraft im Physikmodul, Beschleunigung und Spitzentempo skalieren, w\u00e4hrend Rennuhr, Checkpoints und alle anderen Autos echte Zeit behalten. PolyTrack baut das Physikmodul beim Start einmal auf, ein neues Tempo greift also beim n\u00e4chsten Spielstart. Die Motorkraft gilt f\u00fcr jedes Auto in diesem Modul, also auch f\u00fcr Gegner. Grip \u00fcber 1 macht das Auto rutschfester, unter 1 driftet es weiter. Geister fahren eine Aufnahme ab und erhalten keinen zus\u00e4tzlichen Faktor. Wirkt beim Fahren, nicht bei der Wiedergabe."};
const tr=s=>"de"===lang?(DE[s]??s):s;
const trackLabel=id=>TRACK_NAMES[id]||("de"===lang?"Strecke ":"Track ")+String(id).slice(0,8);
function localizeTitles(root){if(!root)return;for(const n of root.querySelectorAll("[title]")){const s=n.getAttribute("title");const g=tr(s);if(g!==s)n.title=g}}
const fmtTime=frames=>{const ms=Math.max(0,Math.round(frames)),m=Math.floor(ms/6e4),s=Math.floor(ms%6e4/1e3),r=ms%1e3;return m+":"+String(s).padStart(2,"0")+"."+String(r).padStart(3,"0")};
// A remaining-time estimate is read at a glance, so it is rounded to the second (or the minute).
const fmtEta=secs=>{const s=Math.max(0,Math.round(secs));if(s<60)return s+" s";const m=Math.floor(s/60),r=s%60;return m<60?m+":"+String(r).padStart(2,"0"):Math.floor(m/60)+" h "+String(m%60).padStart(2,"0")+" min"};
const fmtSize=n=>n<1024?n+" B":Math.round(n/1024)+" KB";
const profileName=(prefix,slot)=>{try{const u=JSON.parse(localStorage.getItem(prefix+"user_"+slot)||"null");if(u&&"object"==typeof u&&"string"==typeof u.nickname&&u.nickname)return u.nickname}catch(e){}return("de"===lang?"Profil ":"Profile ")+(slot+1)};

/* ---------- input ---------- */
window.addEventListener("keydown",(function(e){
if(capture){e.preventDefault(),e.stopPropagation();const act=capture;if("Escape"!==e.code){const old=bind[act];for(const k in bind)k!==act&&bind[k]===e.code&&(bind[k]=old);bind[act]=e.code,save()}capture=null,render();return}
if(typing())return;
if(e.code===bind.menu){e.preventDefault(),open=!open,applyOpen();return}
if(e.code===bind.resetCam){yaw=0,pitch=0;return}
if(e.code===bind.slowToggle){e.preventDefault(),toggleSlow();return}
keys[e.code]=!0;
}),!0);
window.addEventListener("keyup",(e=>{keys[e.code]=!1}),!0);
window.addEventListener("blur",(()=>{for(const code in keys)keys[code]=!1}));

/* ---------- renderer + camera ---------- */
const up=new c.Pq0(0,1,0),right=new c.Pq0(1,0,0),off=new c.Pq0(),orig=x.prototype.update;
const baseRatio=new WeakMap();
let renderer=null,sceneRef=null,camRef=null,drawCalls=0,triangles=0,wfScene=null,wfOn=!1;
let hookedRenderers=0;
const hookRenderer=r=>{
if(!r||r.__ptHooked)return r;
r.__ptHooked=!0;
const origRender=r.render&&r.render.bind(r),origSet=r.setPixelRatio&&r.setPixelRatio.bind(r);
if(origRender)r.render=function(s,c){renderer=r,sceneRef=s,camRef=c;try{if(wfScene!==s||wfOn!==(gfx.wireframe===!0)){wfScene=s,wfOn=gfx.wireframe===!0,setWireframe(wfOn)}}catch(e){}try{applyOrbit()}catch(e){}try{applyBatch(s)}catch(e){}try{applyViewDist(s,c)}catch(e){}try{applyCull(s,c)}catch(e){}try{applyIdleShadow(s,r)}catch(e){}const out=origRender.apply(r,arguments);try{drawCalls=r.info.render.calls,triangles=r.info.render.triangles}catch(e){}return out};
if(origSet)r.setPixelRatio=function(v){baseRatio.set(r,v);if("number"==typeof v&&gfx.scale!==1)v*=gfx.scale;return origSet.call(r,v)};
renderer=r,hookedRenderers++;
return r};
window.__ptMakeRenderer=function(o){const K=(function(){try{return n(9437).JeP}catch(e){return null}})();if(!K)throw new Error("renderer class not found");return hookRenderer(new K(o))};
window.__ptGfxProbe=()=>({renderer:!!renderer,hooked:hookedRenderers,three:!!window.__THREE__});
const applyScale=r=>{if(!r)return;try{const base=baseRatio.has(r)?baseRatio.get(r):r.getPixelRatio();baseRatio.set(r,base),r.setPixelRatio(base)}catch(e){}};
const setWireframe=on=>{if(!sceneRef)return;try{sceneRef.traverse((o=>{if(!o||!o.material)return;const list=Array.isArray(o.material)?o.material:[o.material];for(const m of list)if(m&&"wireframe"in m&&!m.isShaderMaterial)m.wireframe=on}))}catch(e){}};
/* ---------- render distance ---------- */
// The game's render camera and its fog both end at maxViewDistance (10000). A shorter view
// distance moves the camera's far plane in and ends the fog at the same point. The fog colour
// is the colour the sky shader paints just below the horizon, so the last drawn surface fades
// into the sky at that point. The sky dome writes z = 0, so the far plane never clips it. The
// shadow cameras keep their own range, and the culling pass tests the same far plane, so parts
// beyond the distance cost no draws.
const MAXVIEW=10000;
function applyViewDist(scene,cam){
const raw=+gfx.viewDist,w=isFinite(raw)&&raw>0?Math.max(100,Math.min(MAXVIEW,raw)):MAXVIEW;
if(cam&&cam.isPerspectiveCamera){if(cam.__ptFar0===void 0)cam.__ptFar0=cam.far;const want=Math.min(cam.__ptFar0,w);if(cam.far!==want){try{cam.far=want,cam.updateProjectionMatrix()}catch(e){}}}
const f=scene&&scene.fog;
if(!f||!f.isFog)return;
if(!f.__ptFog)f.__ptFog={near:f.near,far:f.far};
const b=f.__ptFog,k=w/MAXVIEW,near=b.near*k,far=b.far*k;
if(f.near!==near)f.near=near;
if(f.far!==far)f.far=far;
}
/* ---------- off-screen culling, track part batching, idle shadows ---------- */
// PolyTrack switches three.js frustum culling off on its track parts (each is a static
// InstancedMesh), on the car and on its other meshes, so every part is drawn every frame, also
// the ones fully behind the camera. This pass turns culling back on without changing the
// picture: something is hidden only while its bounding sphere is fully outside the camera view.
// Single meshes use three's own frustum culled flag, which also tests the shadow camera for
// shadow casters. Instanced parts are tested one instance at a time: the visible instances are
// packed to the front of the instance buffer and the draw count is lowered. Turning the switch
// off restores every original count and buffer.
const CULL={planes:new Float32Array(24),shadow:new Float32Array(24*6),mat:new Float32Array(16),idx:new Int32Array(256),inst:new WeakMap(),geo:new WeakMap(),list:[],baked:[],shcams:[],stats:{total:0,drawn:0,off:0,meshes:0}};
function cullGeo(g){
if(!g)return null;
let s=CULL.geo.get(g);
if(s!==void 0)return s;
s=null;
try{let b=g.boundingSphere;if(!b&&g.computeBoundingSphere){g.computeBoundingSphere();b=g.boundingSphere}if(b&&b.center&&isFinite(b.radius)&&b.radius>0.01)s={x:b.center.x,y:b.center.y,z:b.center.z,r:b.radius}}catch(e){}
CULL.geo.set(g,s);return s;
}
function cullPlanes(cam,out){
if(!cam||!cam.projectionMatrix||!cam.matrixWorld||!cam.matrixWorldInverse)return false;
try{if(cam.updateWorldMatrix)cam.updateWorldMatrix(true,false);cam.matrixWorldInverse.copy(cam.matrixWorld).invert()}catch(e){return false}
const P=cam.projectionMatrix.elements,V=cam.matrixWorldInverse.elements,M=CULL.mat;
if(!P||!V||P.length<16||V.length<16)return false;
for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=P[k*4+r]*V[c*4+k];M[c*4+r]=s}
const put=(i,a,b,c,d)=>{const l=Math.hypot(a,b,c);if(!(l>0)||!isFinite(l)||!isFinite(d/l))return false;out[i*4]=a/l,out[i*4+1]=b/l,out[i*4+2]=c/l,out[i*4+3]=d/l;return true};
return put(0,M[3]+M[0],M[7]+M[4],M[11]+M[8],M[15]+M[12])&&put(1,M[3]-M[0],M[7]-M[4],M[11]-M[8],M[15]-M[12])&&put(2,M[3]+M[1],M[7]+M[5],M[11]+M[9],M[15]+M[13])&&put(3,M[3]-M[1],M[7]-M[5],M[11]-M[9],M[15]-M[13])&&put(4,M[3]+M[2],M[7]+M[6],M[11]+M[10],M[15]+M[14])&&put(5,M[3]-M[2],M[7]-M[6],M[11]-M[10],M[15]-M[14]);
}
function cullIn(pl,x,y,z,r,off){const a=off||0,e=a+24;for(let i=a;i<e;i+=4)if(pl[i]*x+pl[i+1]*y+pl[i+2]*z+pl[i+3]<-r)return false;return true}
function cullInside(pl,x,y,z,r,off){const a=off||0,e=a+24;for(let i=a;i<e;i+=4)if(pl[i]*x+pl[i+1]*y+pl[i+2]*z+pl[i+3]<r)return false;return true}
function cullShIn(sh,n,x,y,z,r){for(let q=0;q<n;q++)if(cullIn(sh,x,y,z,r,q*24))return true;return false}
function cullShInside(sh,n,x,y,z,r){for(let q=0;q<n;q++)if(cullInside(sh,x,y,z,r,q*24))return true;return false}
function cullRestore(o){
const st=CULL.inst.get(o);if(!st)return;
const im=o.instanceMatrix;
if(im&&im.array&&st.src){try{if(st.last!==st.n||st.hash!==0){im.array.set(st.src.subarray(0,st.n*16));o.count=st.n;st.last=st.n;st.hash=0;im.needsUpdate=true;st.ver=im.version}}catch(e){}}
st.ready=true;
if(st.hid){if(o.visible===false)o.visible=true;st.hid=false}
}
// One part is often spread over the whole track, so a part is first tested as a whole with one
// bounding sphere: fully outside -> every instance is hidden at once, fully in view -> nothing
// is touched. Only a part that crosses the screen edge tests its instances one by one, and that
// with cached world spheres, so the cost per frame stays small also on very big community tracks.
function cullInstances(o,pl,shN,sh){
const im=o.instanceMatrix,g=o.geometry;
if(!im||!im.array||!g||!o.matrixWorld)return;
const cast=o.castShadow===!0;
if(cast&&!shN)return;
const gs=cullGeo(g);if(!gs)return;
let st=CULL.inst.get(o);
if(st&&(st.ver!==im.version||o.count!==st.last))st=null;
if(!st){
const n=Math.max(0,Math.min(o.count|0,(im.array.length>>4)||0));
const src=new Float32Array(n*16);src.set(im.array.subarray(0,n*16));
st={src:src,n:n,ver:im.version,last:n,hash:0,ready:true,hid:false,ws:null,wsVer:-1,mw:new Float32Array(16),box:null};
CULL.inst.set(o,st);
}
const n=st.n,src=st.src,S=CULL.stats;
if(!(n>0)){if(st.hid){o.visible=true;st.hid=false}return}
const O=o.matrixWorld.elements;
let sameWs=st.wsVer===st.ver&&st.ws!==null&&st.ws.length===n*4;
if(sameWs)for(let k=0;k<16;k++)if(st.mw[k]!==O[k]){sameWs=!1;break}
if(!sameWs){
const ws=sameWs||(st.ws&&st.ws.length===n*4)?st.ws:new Float32Array(n*4);
const cx=gs.x,cy=gs.y,cz=gs.z,gr=gs.r;
const o0=O[0],o1=O[1],o2=O[2],o4=O[4],o5=O[5],o6=O[6],o8=O[8],o9=O[9],o10=O[10],o12=O[12],o13=O[13],o14=O[14];
let mnx=Infinity,mny=Infinity,mnz=Infinity,mxx=-Infinity,mxy=-Infinity,mxz=-Infinity;
for(let i=0;i<n;i++){
const b=i<<4;
const m0=src[b],m1=src[b+1],m2=src[b+2],m4=src[b+4],m5=src[b+5],m6=src[b+6],m8=src[b+8],m9=src[b+9],m10=src[b+10],m12=src[b+12],m13=src[b+13],m14=src[b+14];
const px=m0*cx+m4*cy+m8*cz+m12,py=m1*cx+m5*cy+m9*cz+m13,pz=m2*cx+m6*cy+m10*cz+m14;
const wx=o0*px+o4*py+o8*pz+o12,wy=o1*px+o5*py+o9*pz+o13,wz=o2*px+o6*py+o10*pz+o14;
const r0=o0*m0+o4*m1+o8*m2,r1=o1*m0+o5*m1+o9*m2,r2=o2*m0+o6*m1+o10*m2;
const s0=o0*m4+o4*m5+o8*m6,s1=o1*m4+o5*m5+o9*m6,s2=o2*m4+o6*m5+o10*m6;
const t0=o0*m8+o4*m9+o8*m10,t1=o1*m8+o5*m9+o9*m10,t2=o2*m8+o6*m9+o10*m10;
const rad=gr*Math.sqrt(r0*r0+r1*r1+r2*r2+s0*s0+s1*s1+s2*s2+t0*t0+t1*t1+t2*t2);
const q=i<<2;ws[q]=wx;ws[q+1]=wy;ws[q+2]=wz;ws[q+3]=rad;
if(wx-rad<mnx)mnx=wx-rad;if(wx+rad>mxx)mxx=wx+rad;
if(wy-rad<mny)mny=wy-rad;if(wy+rad>mxy)mxy=wy+rad;
if(wz-rad<mnz)mnz=wz-rad;if(wz+rad>mxz)mxz=wz+rad;
}
let bx=(mnx+mxx)/2,by=(mny+mxy)/2,bz=(mnz+mxz)/2,br=0;
for(let i=0;i<n;i++){const q=i<<2;const dx=ws[q]-bx,dy=ws[q+1]-by,dz=ws[q+2]-bz;const d=Math.sqrt(dx*dx+dy*dy+dz*dz)+ws[q+3];if(d>br)br=d}
st.ws=ws;st.box=[bx,by,bz,br];st.wsVer=st.ver;
for(let k=0;k<16;k++)st.mw[k]=O[k];
}
const ws=st.ws,box=st.box,bx=box[0],by=box[1],bz=box[2],br=box[3];
const keepAll=()=>{
if(st.last!==n||st.hash!==0||!st.ready){im.array.set(src.subarray(0,n*16));o.count=n;st.last=n;st.hash=0;st.ready=true;im.needsUpdate=true;st.ver=im.version}
S.total+=n;S.drawn+=n;S.meshes++;
if(st.hid){o.visible=true;st.hid=false}
};
if(cullInside(pl,bx,by,bz,br)||(cast&&shN>0&&cullShInside(sh,shN,bx,by,bz,br))){keepAll();return}
if(!cullIn(pl,bx,by,bz,br)&&!(cast&&shN>0&&cullShIn(sh,shN,bx,by,bz,br))){
S.total+=n;S.off++;S.meshes++;
if(st.last!==0||!st.ready){o.count=0;st.last=0;st.hash=0;st.ready=true}
if(o.visible){o.visible=false;st.hid=true}
return;
}
const idx=CULL.idx.length>=n?CULL.idx:(CULL.idx=new Int32Array(Math.max(256,n)));
let vc=0,hh=2166136261;
for(let i=0;i<n;i++){
const q=i<<2;const wx=ws[q],wy=ws[q+1],wz=ws[q+2],rad=ws[q+3];
let keep=cullIn(pl,wx,wy,wz,rad);
if(!keep&&cast&&shN>0)keep=cullShIn(sh,shN,wx,wy,wz,rad);
if(keep){idx[vc++]=i,hh=Math.imul(hh^i,16777619)}
}
if(vc===n){keepAll();return}
S.total+=n;S.drawn+=vc;if(vc===0)S.off++;S.meshes++;
if(vc===0){
if(st.last!==0||!st.ready){o.count=0;st.last=0;st.hash=0;st.ready=true}
if(o.visible){o.visible=false;st.hid=true}
}else{
hh=hh>>>0;
if(!st.ready||vc!==st.last||hh!==st.hash){
const dst=im.array;
for(let k=0;k<vc;k++){const s=idx[k]<<4,d=k<<4;for(let j=0;j<16;j++)dst[d+j]=src[s+j]}
o.count=vc;st.last=vc;st.hash=hh;st.ready=true;im.needsUpdate=true;st.ver=im.version}
if(st.hid){o.visible=true;st.hid=false}
}
}
const cullText=()=>{if(gfx.cull===!1)return tr("Off");const s=CULL.stats;return s.meshes?(s.off+" "+tr("meshes hidden")+" \u00b7 "+s.drawn+" / "+s.total+" "+tr("instances drawn")):tr("no scene")};
function applyCull(scene,cam){
const on=gfx.cull!==!1,S=CULL.stats;
S.total=0;S.drawn=0;S.off=0;S.meshes=0;
if(!scene||!cam)return;
if(!on){
CULL.list.length=0;
scene.traverse((o=>{if(!o)return;if(o.__ptFC){try{o.frustumCulled=!1}catch(e){}o.__ptFC=!1}if(o.__ptBaked){if(o.visible!==!0)o.visible=!0;o.__ptBakedOff=!1}else if(o.isInstancedMesh&&CULL.inst.has(o))cullRestore(o)}));
return;
}
if(!cullPlanes(cam,CULL.planes))return;
const list=CULL.list,baked=CULL.baked;list.length=0;baked.length=0;
const shcams=CULL.shcams;shcams.length=0;
scene.traverse((o=>{
if(!o)return;
if(o.isLight&&o.castShadow&&o.shadow&&o.shadow.camera&&o.shadow.map){if(shcams.length<6)shcams.push(o.shadow.camera);return}
if(o.__ptBaked){baked.push(o);return}
if(o.isInstancedMesh){if(o.matrixAutoUpdate===!1){const st=CULL.inst.get(o);if(o.visible!==!1||(st&&st.hid))list.push(o)}return}
if(o.isMesh&&!o.isBatchedMesh){
if(o.frustumCulled===!0||o.__ptFC||o.isSkinnedMesh)return;
if(o.morphTargetInfluences&&o.morphTargetInfluences.length)return;
const g=o.geometry;if(!g||g.isInstancedBufferGeometry)return;
if(!cullGeo(g))return;
try{o.frustumCulled=!0,o.__ptFC=!0}catch(e){}
}
}));
const pl=CULL.planes;
for(let i=0;i<baked.length;i++){
const o=baked[i],bs=o.geometry.boundingSphere;
if(!bs||!bs.center)continue;
const ok=cullIn(pl,bs.center.x,bs.center.y,bs.center.z,bs.radius||0);
o.visible=ok;
o.__ptBakedOff=!ok;
S.total+=o.__ptBakedN||0;if(ok)S.drawn+=o.__ptBakedN||0;else S.off++;S.meshes++;
}
let shN=0;
for(let i=0;i<shcams.length;i++){try{if(cullPlanes(shcams[i],CULL.shadow.subarray(shN*24,shN*24+24)))shN++}catch(e){}}
for(let i=0;i<list.length;i++){try{cullInstances(list[i],CULL.planes,shN,CULL.shadow)}catch(e){}}
}
/* ---------- track part batching ---------- */
// Every track part is its own static InstancedMesh: one draw for the fill and one for the dark
// ground shadow, so a race scene has about 90 draw calls for the track alone. Batching copies
// the static track parts into a few plain meshes: every instance's vertices are moved to their
// world places in one buffer per material setup (fill, shadow), split into a few spatial chunks
// so the culling above can still skip the chunks that are fully off-screen. The picture stays
// the same: the same triangles with the same vertex colours and materials at the same places.
// The game's own part meshes stay untouched (same counts, buffers and raycasts) and are hidden;
// the baked meshes take their place and ignore raycasts. Turning the switch off removes the
// baked meshes and shows the originals again.
const BATCH={ctx:new WeakMap(),skip:new WeakMap(),tmp:[],base:new WeakMap(),stats:{parts:0,draws:0},maxVerts:1500000,bw:new Float64Array(16)};
const batchLive=m=>{if(m.__ptBHid)return true;const st=CULL.inst.get(m);return m.visible!==!1||!!(st&&st.hid)};
function batchMatBase(m){
let k=BATCH.base.get(m);if(k!==void 0)return k;
try{k=[m.type,m.color?m.color.getHexString():"",+m.opacity,m.depthWrite?1:0,m.depthTest?1:0,m.side|0,m.blending|0,m.vertexColors?1:0,m.fog?1:0,m.toneMapped?1:0,+m.alphaTest,m.flatShading?1:0,m.premultipliedAlpha?1:0,m.dithering?1:0].join("|")}catch(e){k="?"}
BATCH.base.set(m,k);return k;
}
function batchMeshCtor(m){
let p=Object.getPrototypeOf(m),n=0;
while(p&&n++<10){if(Object.prototype.hasOwnProperty.call(p,"raycast")&&!Object.prototype.hasOwnProperty.call(p,"setMatrixAt"))return p.constructor;p=Object.getPrototypeOf(p)}
return null;
}
function batchGeoCtor(g){
let p=Object.getPrototypeOf(g),n=0;
while(p&&n++<8){if(Object.prototype.hasOwnProperty.call(p,"setAttribute")&&Object.prototype.hasOwnProperty.call(p,"setIndex"))return p.constructor;p=Object.getPrototypeOf(p)}
return null;
}
function batchLayout(o){
const g=o.geometry,m=o.material;
if(!g||!m||Array.isArray(m))return null;
if(o.castShadow)return null;
if(!(m.isMeshLambertMaterial||m.isMeshBasicMaterial))return null;
if(m.transparent===!0||m.depthTest===!1)return null;
if(m.map||m.alphaMap||m.lightMap||m.aoMap||m.emissiveMap||m.bumpMap||m.normalMap||m.displacementMap||m.roughnessMap||m.metalnessMap||m.specularMap||m.envMap)return null;
if(m.alphaTest>0)return null;
if(g.morphAttributes&&Object.keys(g.morphAttributes).length)return null;
const pos=g.attributes&&g.attributes.position;
if(!pos||!g.index)return null;
if(pos.itemSize!==3||!(pos.array instanceof Float32Array)||pos.isInterleavedBufferAttribute)return null;
const ic=g.index.array;if(!(ic instanceof Uint16Array)&&!(ic instanceof Uint32Array))return null;
const nor=g.attributes.normal,col=g.attributes.color;
const needNor=!!m.isMeshLambertMaterial,needCol=!!(m.isMeshLambertMaterial||m.vertexColors);
if(needNor&&!nor)return null;
if(needCol&&!col)return null;
if(nor&&(nor.itemSize!==3||nor.isInterleavedBufferAttribute||!(nor.array instanceof Float32Array)))return null;
if(col&&(col.itemSize!==3||col.isInterleavedBufferAttribute||!(col.array instanceof Float32Array)))return null;
return (nor?1:0)+(col?2:0);
}
function batchCand(o,scene){
return !!(o&&o.isInstancedMesh&&!o.__ptBaked&&o.matrixAutoUpdate===!1&&o.parent===scene&&o.instanceMatrix&&o.instanceMatrix.array&&o.geometry&&o.material&&!Array.isArray(o.material));
}
function batchW(m,i,out){
const mw=m.matrixWorld.elements,M=m.instanceMatrix.array,b=i*16;
const a0=mw[0],a1=mw[1],a2=mw[2],a3=mw[3],a4=mw[4],a5=mw[5],a6=mw[6],a7=mw[7],a8=mw[8],a9=mw[9],a10=mw[10],a11=mw[11],a12=mw[12],a13=mw[13],a14=mw[14],a15=mw[15];
const m0=M[b],m1=M[b+1],m2=M[b+2],m3=M[b+3],m4=M[b+4],m5=M[b+5],m6=M[b+6],m7=M[b+7],m8=M[b+8],m9=M[b+9],m10=M[b+10],m11=M[b+11],m12=M[b+12],m13=M[b+13],m14=M[b+14],m15=M[b+15];
out[0]=a0*m0+a4*m1+a8*m2+a12*m3;out[1]=a1*m0+a5*m1+a9*m2+a13*m3;out[2]=a2*m0+a6*m1+a10*m2+a14*m3;out[3]=a3*m0+a7*m1+a11*m2+a15*m3;
out[4]=a0*m4+a4*m5+a8*m6+a12*m7;out[5]=a1*m4+a5*m5+a9*m6+a13*m7;out[6]=a2*m4+a6*m5+a10*m6+a14*m7;out[7]=a3*m4+a7*m5+a11*m6+a15*m7;
out[8]=a0*m8+a4*m9+a8*m10+a12*m11;out[9]=a1*m8+a5*m9+a9*m10+a13*m11;out[10]=a2*m8+a6*m9+a10*m10+a14*m11;out[11]=a3*m8+a7*m9+a11*m10+a15*m11;
out[12]=a0*m12+a4*m13+a8*m14+a12*m15;out[13]=a1*m12+a5*m13+a9*m14+a13*m15;out[14]=a2*m12+a6*m13+a10*m14+a14*m15;out[15]=a3*m12+a7*m13+a11*m14+a15*m15;
}
function batchSplit(recs,limit){
const out=[],K=Math.max(1,Math.min(12,Math.ceil(recs.length/limit)||1)),size=Math.max(1,Math.ceil(recs.length/K));
const idx=recs.map(((_,i)=>i));
const go=arr=>{
if(arr.length<=size||out.length>=24){out.push(arr);return}
let minx=Infinity,miny=Infinity,minz=Infinity,maxx=-Infinity,maxy=-Infinity,maxz=-Infinity;
for(const r of arr){const c=recs[r];if(c.x<minx)minx=c.x;if(c.x>maxx)maxx=c.x;if(c.y<miny)miny=c.y;if(c.y>maxy)maxy=c.y;if(c.z<minz)minz=c.z;if(c.z>maxz)maxz=c.z}
const ex=maxx-minx,ey=maxy-miny,ez=maxz-minz,ax=ex>=ey&&ex>=ez?0:ey>=ez?1:2;
const key=0===ax?"x":1===ax?"y":"z";
arr.sort(((a,b)=>recs[a][key]-recs[b][key]));
const mid=arr.length>>1;
go(arr.slice(0,mid));go(arr.slice(mid));
};
go(idx);return out;
}
function batchBaked(scene,origs,layout,mat){
const first=origs[0],GC=batchGeoCtor(first.geometry),MC=batchMeshCtor(first);
if(!GC||!MC)return null;
const gsMemo=new Map(),gvMemo=new Map(),live=[];
let totalV=0,totalI=0;
for(const m of origs){
if(!batchLive(m))continue;
const cnt=Math.min(m.count|0,(m.instanceMatrix.array.length>>4)||0);
if(cnt<=0)continue;
const g=m.geometry;let n=gvMemo.get(g);if(n===void 0){n={v:g.attributes.position.count|0,i:g.index.count|0};gvMemo.set(g,n)}
totalV+=n.v*cnt;totalI+=n.i*cnt;
if(totalV>BATCH.maxVerts)return null;
live.push([m,cnt]);
}
if(!live.length)return null;
const centers=[];
for(const e of live){
const m=e[0],cnt=e[1];
let gs=gsMemo.get(m.geometry);if(gs===void 0){gs=cullGeo(m.geometry);gsMemo.set(m.geometry,gs)}
for(let i=0;i<cnt;i++){
const W=BATCH.bw;batchW(m,i,W);
let x=0,y=0,z=0;
if(gs){const cx=gs.x,cy=gs.y,cz=gs.z;x=W[0]*cx+W[4]*cy+W[8]*cz+W[12];y=W[1]*cx+W[5]*cy+W[9]*cz+W[13];z=W[2]*cx+W[6]*cy+W[10]*cz+W[14];const w=W[3]*cx+W[7]*cy+W[11]*cz+W[15];if(Math.abs(w)>1e-9&&Math.abs(w-1)>1e-6){x/=w;y/=w;z/=w}}
centers.push({m:m,i:i,x:x,y:y,z:z});
}
}
if(centers.length<2)return null;
const buckets=batchSplit(centers,200),baked=[];
const hasNor=!!(layout&1),hasCol=!!(layout&2);
for(const bucket of buckets){
let tv=0,ti=0;
for(const r of bucket){const n=gvMemo.get(centers[r].m.geometry);tv+=n.v;ti+=n.i}
if(!(tv>0)||!(ti>0))continue;
const posA=new Float32Array(tv*3),norA=hasNor?new Float32Array(tv*3):null,colA=hasCol?new Float32Array(tv*3):null,idxA=new Uint32Array(ti);
let vOff=0,iOff=0;
for(const r of bucket){
const c=centers[r],m=c.m,g=m.geometry;
const W=BATCH.bw;batchW(m,c.i,W);
const pa=g.attributes.position.array,gv=g.attributes.position.count|0,ia=g.index.array,ic=g.index.count|0;
const w0=W[3],w1=W[7],w2=W[11],w3=W[15];
let nonAffine=w0!==0||w1!==0||w2!==0||w3!==1;
for(let v=0;v<gv;v++){
const b=v*3,x=pa[b],y=pa[b+1],z=pa[b+2];
let ox=W[0]*x+W[4]*y+W[8]*z+W[12],oy=W[1]*x+W[5]*y+W[9]*z+W[13],oz=W[2]*x+W[6]*y+W[10]*z+W[14];
if(nonAffine){const w=w0*x+w1*y+w2*z+w3;if(Math.abs(w)>1e-9&&Math.abs(w-1)>1e-6){const iw=1/w;ox*=iw;oy*=iw;oz*=iw}}
const d=(vOff+v)*3;posA[d]=ox;posA[d+1]=oy;posA[d+2]=oz;
}
if(hasNor&&g.attributes.normal){
const na=g.attributes.normal.array,Am=m.matrixWorld.elements,Mx=m.instanceMatrix.array,ib=c.i*16;
// Same normal transform as the instanced shader: mat3(instanceMatrix) * (n / column length squared), then the object's world normal matrix.
const i0x=Mx[ib],i0y=Mx[ib+1],i0z=Mx[ib+2],i1x=Mx[ib+4],i1y=Mx[ib+5],i1z=Mx[ib+6],i2x=Mx[ib+8],i2y=Mx[ib+9],i2z=Mx[ib+10];
let q0=i0x*i0x+i0y*i0y+i0z*i0z,q1=i1x*i1x+i1y*i1y+i1z*i1z,q2=i2x*i2x+i2y*i2y+i2z*i2z;
q0=q0>1e-12?1/q0:1;q1=q1>1e-12?1/q1:1;q2=q2>1e-12?1/q2:1;
const c0x=Am[0],c0y=Am[1],c0z=Am[2],c1x=Am[4],c1y=Am[5],c1z=Am[6],c2x=Am[8],c2y=Am[9],c2z=Am[10];
const n0x=c1y*c2z-c1z*c2y,n0y=c1z*c2x-c1x*c2z,n0z=c1x*c2y-c1y*c2x;
const n1x=c2y*c0z-c2z*c0y,n1y=c2z*c0x-c2x*c0z,n1z=c2x*c0y-c2y*c0x;
const n2x=c0y*c1z-c0z*c1y,n2y=c0z*c1x-c0x*c1z,n2z=c0x*c1y-c0y*c1x;
const det=c0x*n0x+c0y*n0y+c0z*n0z,ok=Math.abs(det)>1e-12,sg=det<0?-1:1;
for(let v=0;v<gv;v++){
const b=v*3,nx=na[b],ny=na[b+1],nz=na[b+2];
let ox,oy,oz;
if(ok){
const px=nx*q0,py=ny*q1,pz=nz*q2,tx=i0x*px+i1x*py+i2x*pz,ty=i0y*px+i1y*py+i2y*pz,tz=i0z*px+i1z*py+i2z*pz;
ox=(n0x*tx+n0y*ty+n0z*tz)*sg;oy=(n1x*tx+n1y*ty+n1z*tz)*sg;oz=(n2x*tx+n2y*ty+n2z*tz)*sg;
}else{ox=nx;oy=ny;oz=nz}
const l=Math.sqrt(ox*ox+oy*oy+oz*oz)||1;const d=(vOff+v)*3;norA[d]=ox/l;norA[d+1]=oy/l;norA[d+2]=oz/l;
}
}
if(hasCol&&g.attributes.color){
const ca=g.attributes.color.array;colA.set(ca.subarray(0,gv*3),vOff*3);
}
for(let k=0;k<ic;k++)idxA[iOff+k]=ia[k]+vOff;
vOff+=gv;iOff+=ic;
}
const mg=new GC();
const pa=first.geometry.attributes.position.clone();pa.array=posA;pa.count=tv;mg.setAttribute("position",pa);
if(hasNor){const na=first.geometry.attributes.normal.clone();na.array=norA;na.count=tv;mg.setAttribute("normal",na)}
if(hasCol){const ca=first.geometry.attributes.color.clone();ca.array=colA;ca.count=tv;mg.setAttribute("color",ca)}
const ix=first.geometry.index.clone();ix.array=idxA;ix.count=ti;mg.setIndex(ix);
try{mg.computeBoundingSphere()}catch(e){}
const mesh=new MC(mg,mat);
mesh.__ptBaked=!0;mesh.__ptBakedN=bucket.length;
mesh.matrixAutoUpdate=!1;mesh.matrixWorldAutoUpdate=!1;mesh.castShadow=!1;mesh.receiveShadow=!!first.receiveShadow;mesh.renderOrder=first.renderOrder|0;mesh.frustumCulled=!1;
mesh.raycast=function(){};
mesh.__ptBakedOff=!1;
scene.add(mesh);baked.push(mesh);
}
if(!baked.length)return null;
return {origs:origs,meshes:baked};
}
function batchDrop(scene,ctx){
for(const e of ctx.ent){const m=e.m;if(m.__ptBHid){m.__ptBHid=!1;try{m.visible=!0}catch(err){}}}
for(const g of ctx.groups)for(const mesh of g.meshes){try{scene.remove(mesh);mesh.visible=!1;mesh.geometry.dispose()}catch(err){}}
}
function batchBuild(scene,cands){
try{scene.updateMatrixWorld()}catch(e){}
const ctx={cands:cands,ent:[],groups:[]};
const emap=new Map();
for(const m of cands){
try{if(CULL.inst.has(m)){cullRestore(m);CULL.inst.delete(m)}}catch(err){}
const mw=new Float32Array(16),e0=m.matrixWorld?m.matrixWorld.elements:null;
if(e0)for(let i=0;i<16;i++)mw[i]=e0[i];
const lay=batchLayout(m);
const e={m:m,live:batchLive(m),merged:!1,geo:m.geometry,mat:m.material,im:m.instanceMatrix,ro:m.renderOrder|0,rs:!!m.receiveShadow,cs:!!m.castShadow,mb:batchMatBase(m.material),wf:m.material.wireframe?1:0,lay:lay,mw:mw,cnt:0,ver:-1};
ctx.ent.push(e);emap.set(m,e);
}
if(!emap.size)return null;
const groups={};
for(const e of ctx.ent){
if(e.lay===null)continue;
const key=e.mb+"|"+e.wf+"|"+e.ro+"|"+e.rs+"|"+e.lay;
const g=groups[key]||(groups[key]={origs:[],layout:e.lay});g.origs.push(e.m);
}
let parts=0,draws=0;
try{
for(const k in groups){
const g=groups[k];if(g.origs.length<2)continue;
const built=batchBaked(scene,g.origs,g.layout,g.origs[0].material);
if(!built){continue}
ctx.groups.push(built);parts+=built.origs.length;draws+=built.meshes.length;
}
}catch(err){batchDrop(scene,ctx);BATCH.stats.parts=0;BATCH.stats.draws=0;return null}
if(!ctx.groups.length){BATCH.stats.parts=0;BATCH.stats.draws=0;return null}
for(const grp of ctx.groups)for(const o of grp.origs){
const e=emap.get(o);if(!e)continue;
e.merged=!0;
if(e.live&&!o.__ptBHid){o.__ptBHid=!0;try{o.visible=!1}catch(err){}}
e.cnt=Math.min(o.count|0,(o.instanceMatrix.array.length>>4)||0);e.ver=o.instanceMatrix.version;
}
BATCH.stats.parts=parts;BATCH.stats.draws=draws;
return ctx;
}
// A track that is too big to bake (more vertices than the memory cap) or cannot be baked for
// another reason is remembered together with its part list, so the mod does not try to bake it
// again every frame. A changed part list or new part data clears that note and tries once more.
function batchSkipRec(cur){
const n=cur.length,rec={n:n,m:cur.slice(),g:new Array(n),t:new Array(n),i:new Array(n),w:new Int32Array(n)};
for(let k=0;k<n;k++){const m=cur[k];rec.g[k]=m.geometry;rec.t[k]=m.material;rec.i[k]=m.instanceMatrix;const mat=m.material;rec.w[k]=(mat&&mat.wireframe?1:0)|(m.castShadow?2:0)|(m.receiveShadow?4:0)}
return rec}
function batchSkipSame(rec,cur){
if(!rec||rec.n!==cur.length)return false;
for(let k=0;k<cur.length;k++){const m=cur[k];if(rec.m[k]!==m||rec.g[k]!==m.geometry||rec.t[k]!==m.material||rec.i[k]!==m.instanceMatrix)return false;const mat=m.material;const w=(mat&&mat.wireframe?1:0)|(m.castShadow?2:0)|(m.receiveShadow?4:0);if(w!==rec.w[k])return false}
return true}
function applyBatch(scene){
if(!scene){BATCH.stats.parts=0;BATCH.stats.draws=0;return}
let ctx=BATCH.ctx.get(scene);
if(gfx.batch===!1||gfx.wireframe===!0){
if(ctx){batchDrop(scene,ctx);BATCH.ctx.delete(scene)}
BATCH.skip.delete(scene);
BATCH.stats.parts=0;BATCH.stats.draws=0;
return;
}
try{scene.updateMatrixWorld()}catch(e){}
const cur=BATCH.tmp;cur.length=0;
scene.traverse((o=>{if(batchCand(o,scene))cur.push(o)}));
if(!ctx){
const sk=BATCH.skip.get(scene);
if(sk&&batchSkipSame(sk,cur)){BATCH.stats.parts=0;BATCH.stats.draws=0;return}
if(sk)BATCH.skip.delete(scene);
if(cur.length<2){BATCH.stats.parts=0;BATCH.stats.draws=0;return}
ctx=batchBuild(scene,cur.slice());
if(ctx)BATCH.ctx.set(scene,ctx);
else BATCH.skip.set(scene,batchSkipRec(cur));
return;
}
let same=cur.length===ctx.cands.length;
if(same)for(let i=0;i<cur.length;i++)if(cur[i]!==ctx.cands[i]){same=!1;break}
if(!same){
batchDrop(scene,ctx);BATCH.ctx.delete(scene);BATCH.stats.parts=0;BATCH.stats.draws=0;
if(cur.length>=2){const nctx=batchBuild(scene,cur.slice());if(nctx)BATCH.ctx.set(scene,nctx);else BATCH.skip.set(scene,batchSkipRec(cur))}
return;
}
let rebuild=!1;
for(let i=0;i<cur.length;i++){
const m=cur[i],e=ctx.ent[i];
if(m.geometry!==e.geo||m.material!==e.mat||m.instanceMatrix!==e.im||(m.renderOrder|0)!==e.ro||!!m.receiveShadow!==e.rs||!!m.castShadow!==e.cs||batchMatBase(m.material)!==e.mb||(m.material.wireframe?1:0)!==e.wf||batchLayout(m)!==e.lay){rebuild=!0;break}
let live;
if(m.__ptBHid){live=!0;if(m.visible!==!1)m.visible=!1}
else live=m.visible!==!1||!!(CULL.inst.get(m)&&CULL.inst.get(m).hid);
if(live!==e.live){rebuild=!0;break}
if(e.merged){
const cnt=Math.min(m.count|0,(m.instanceMatrix.array.length>>4)||0);
if(cnt!==e.cnt||m.instanceMatrix.version!==e.ver){rebuild=!0;break}
const mw=m.matrixWorld?m.matrixWorld.elements:null,ew=e.mw;
if(!mw){rebuild=!0;break}
for(let k=0;k<16;k++)if(Math.abs(mw[k]-ew[k])>1e-5){rebuild=!0;break}
if(rebuild)break;
}
}
if(rebuild){
batchDrop(scene,ctx);BATCH.ctx.delete(scene);BATCH.stats.parts=0;BATCH.stats.draws=0;
if(cur.length>=2){const nctx=batchBuild(scene,cur.slice());if(nctx)BATCH.ctx.set(scene,nctx);else BATCH.skip.set(scene,batchSkipRec(cur))}
}
}
const batchText=()=>{if(gfx.batch===!1)return tr("Off");const b=BATCH.stats;return b.draws?(b.parts+" "+tr("parts")+" \u2192 "+b.draws+" "+tr("draws")):tr("no scene")};
/* ---------- idle shadow skip ---------- */
// The shadow map is redrawn every frame, also while the car, the light and every other caster
// stand still (start line, pause, menus). The mod turns the shadow map's automatic update off
// and asks for one update only when a shadow light or a shadow caster changed: its world
// matrix, its count, its geometry or its visibility, or the scene / shadow settings. The same
// casters at the same places give the same shadow map, so the picture does not change.
const SH={fb:new Float32Array(16),ib:null,scene:null,last:-1,off:!1,en:null,type:null};
SH.ib=new Uint32Array(SH.fb.buffer);
function shadowMix(h,m){const e=m.elements,fb=SH.fb,ib=SH.ib;for(let i=0;i<16;i++)fb[i]=e[i];for(let i=0;i<16;i++)h=Math.imul(h^ib[i],16777619);return h}
function shadowMixN(h,v){SH.fb[0]=v;return Math.imul(h^SH.ib[0],16777619)}
function shadowSig(scene){
let h=2166136261;
scene.traverse((o=>{
if(!o)return;
if(o.isLight&&o.castShadow&&o.shadow){
h=shadowMix(h,o.matrixWorld);
if(o.target&&o.target.matrixWorld)h=shadowMix(h,o.target.matrixWorld);
const sc=o.shadow.camera;
if(sc&&sc.matrixWorld)h=shadowMix(h,sc.matrixWorld);
if(sc&&sc.projectionMatrix)h=shadowMix(h,sc.projectionMatrix);
if(o.shadow.mapSize){h=shadowMixN(h,o.shadow.mapSize.x);h=shadowMixN(h,o.shadow.mapSize.y)}
h=shadowMixN(h,o.shadow.bias||0);h=shadowMixN(h,o.shadow.normalBias||0);h=shadowMixN(h,o.shadow.radius||0);h=shadowMixN(h,o.shadow.intensity||0);h=shadowMixN(h,o.shadow.map?1:0);
}else if(o.castShadow&&(o.isMesh||o.isInstancedMesh||o.isLine||o.isPoints)){
h=shadowMix(h,o.matrixWorld);
h=shadowMixN(h,o.count||0);
if(o.isInstancedMesh&&o.instanceMatrix)h=shadowMixN(h,o.instanceMatrix.version);
let vis=o.visible!==!1,p=o.parent,g=0;
while(vis&&p&&p!==scene&&g++<32){vis=p.visible!==!1;p=p.parent}
h=shadowMixN(h,vis?1:0);
if(o.geometry)h=shadowMixN(h,o.geometry.id||0);
}
}));
return h>>>0;
}
function applyIdleShadow(scene,r){
const sm=r&&r.shadowMap;
if(!sm||!scene||!("autoUpdate" in sm))return;
if(gfx.idleShadow===!1){
if(SH.off){sm.autoUpdate=!0;sm.needsUpdate=!0;SH.off=!1;SH.scene=null;SH.last=-1}
return;
}
if(sm.autoUpdate!==!1)sm.autoUpdate=!1;
SH.off=!0;
const sig=shadowSig(scene);
if(SH.scene===scene&&sig===SH.last&&sm.enabled===SH.en&&sm.type===SH.type)return;
SH.scene=scene;SH.last=sig;SH.en=sm.enabled;SH.type=sm.type;
sm.needsUpdate=!0;
}
x.prototype.update=function(e,t,n,i){
orig.call(this,e,t,n,i);
camCalls++;
const cam=this.camera;
if(gfx.dist!==1&&cam&&cam.position){cam.position.x=t.x+(cam.position.x-t.x)*gfx.dist,cam.position.y=t.y+(cam.position.y-t.y)*gfx.dist,cam.position.z=t.z+(cam.position.z-t.z)*gfx.dist,cam.updateMatrix()}
if(gfx.fov!==1&&cam){cam.fov*=gfx.fov,cam.updateProjectionMatrix()}
target.x=t.x,target.y=t.y,target.z=t.z,
lastCar.x=t.x,lastCar.y=t.y,lastCar.z=t.z,lastCar.t=performance.now(),window.__ptCarPos=function(){return {x:lastCar.x,y:lastCar.y,z:lastCar.z,t:lastCar.t}};
};
const target={x:0,y:0,z:0};
window.__ptCamDbg=()=>({patch:window.__ptCamPatch,yaw:+yaw.toFixed(3),pitch:+pitch.toFixed(3),updateCalls:camCalls,renderer:!!renderer,draws:drawCalls,cull:{on:gfx.cull!==!1,total:CULL.stats.total,drawn:CULL.stats.drawn,off:CULL.stats.off,meshes:CULL.stats.meshes},batch:{on:gfx.batch!==!1,parts:BATCH.stats.parts,draws:BATCH.stats.draws},idleShadow:gfx.idleShadow!==!1,target:[+target.x.toFixed(2),+target.y.toFixed(2),+target.z.toFixed(2)],cam:camRef&&camRef.position?[+camRef.position.x.toFixed(2),+camRef.position.y.toFixed(2),+camRef.position.z.toFixed(2)]:null});
function orbitTarget(){
if(camCalls)return target;
const cam=camRef,out={x:0,y:0,z:0};
if(!cam||!cam.position)return out;
off.set(0,0,-1).applyQuaternion(cam.quaternion).multiplyScalar(5.5);
out.x=cam.position.x+off.x,out.y=cam.position.y+off.y,out.z=cam.position.z+off.z;
return out}
function applyOrbit(){
const cam=camRef;if(!cam||!cam.position||0===yaw&&0===pitch)return;
const t=orbitTarget();
let ox=cam.position.x-t.x,oy=cam.position.y-t.y,oz=cam.position.z-t.z;
const len=Math.sqrt(ox*ox+oy*oy+oz*oz);if(len<1e-4)return;
const cy=Math.cos(yaw),sy=Math.sin(yaw);
let rx=ox*cy+oz*sy,rz=-ox*sy+oz*cy;
const hd=Math.sqrt(rx*rx+rz*rz);
const ang=Math.max(-1.35,Math.min(1.35,Math.atan2(oy,hd)+pitch));
const hh=Math.cos(ang)*len,vy=Math.sin(ang)*len,k2=hd>1e-5?hh/hd:0;
cam.position.set(t.x+rx*k2,t.y+Math.max(.25,vy),t.z+rz*k2);
cam.lookAt(t.x,t.y+.9,t.z);
cam.updateMatrix();
}
const lastCar={x:0,y:0,z:0,t:0,prevX:0,prevY:0,prevZ:0,prevT:0,speed:0};

/* ---------- HUD overlays ---------- */
let barEl=null,barFill=null,barText=null,keysEl=null,cheatStatEl=null,cheatStatAt=0;
function updateCheatStat(){if(!cheatStatEl)return;const t=performance.now();if(t-cheatStatAt<250)return;cheatStatAt=t;const s=window.__ptAckStats;
if(!s){cheatStatEl.textContent=tr("Waiting for live telemetry...");return}
if("de"===lang)cheatStatEl.textContent="Live: "+(s.frames?((s.factor>1?"Physik "+s.factor.toFixed(2)+"\u00d7":"Serienmotor")+", "+s.grip+" Grip-Korrekturen"):"kein Auto erkannt")+(s.kmh?" \u00b7 "+s.kmh+" km/h":"");
else cheatStatEl.textContent="Live: "+(s.frames?((s.factor>1?"physics "+s.factor.toFixed(2)+"\u00d7":"stock engine")+", "+s.grip+" grip fixes"):"no car detected")+(s.kmh?" \u00b7 "+s.kmh+" km/h":"")}
function buildHud(){
if(!barEl){
barEl=el("div");barEl.id="pt-progress";
const track=el("div","pt-pbar");barFill=el("div","pt-pfill");track.appendChild(barFill);
barText=el("span","pt-ptext","0%");
barEl.appendChild(track);barEl.appendChild(barText);document.body.appendChild(barEl)}
if(!keysEl){keysEl=el("div");keysEl.id="pt-keys";document.body.appendChild(keysEl)}
barEl.style.display=hud.progress?"":"none";
keysEl.style.display=hud.keys?"":"none";
}
let lastProgress=-1;
function updateProgress(){
if(!hud.progress||!barEl)return;
const span=document.querySelector(".checkpoint-ui span");
let frac=null,label="";
if(span){const m=/^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(span.textContent||"");if(m){const a=Number(m[1]),b=Number(m[2]);if(b>0){frac=Math.max(0,Math.min(1,a/b));label=a+" / "+b}}}
const pct=null==frac?null:Math.round(frac*100);
if(pct!==lastProgress){lastProgress=pct;barFill.style.width=(null==pct?0:pct)+"%";barText.textContent=null==pct?"\u2014":pct+"%";barEl.classList.toggle("stale",null==pct)}
barEl.title=label?label:"No checkpoint data"
}
let keysSig="";
function updateKeyHud(){
if(!hud.keys||!keysEl)return;
const held=Object.keys(keys).filter(k=>keys[k]);
held.sort();
const sig=held.join(",");
if(sig===keysSig)return;
keysSig=sig;keysEl.textContent="";
for(const code of held){keysEl.appendChild(el("span","pt-chip",keyLabel(code)))}
}

/* ---------- frame loop ---------- */
let frames=0,fps=0,fpsAt=0,lastFrame=0,frameMs=0,debugEls=null;
function loop(now){
const dt=Math.max(0,Math.min((now-(loop.prev||now))/1000,.1));loop.prev=now;
if(pad.left||pad.right||pad.up||pad.down||keys[bind.left]||keys[bind.right]||keys[bind.up]||keys[bind.down]){
(pad.left||keys[bind.left])&&(yaw+=rate*dt),(pad.right||keys[bind.right])&&(yaw-=rate*dt),
(pad.up||keys[bind.up])&&(pitch=Math.min(limit,pitch+rate*dt)),(pad.down||keys[bind.down])&&(pitch=Math.max(-limit,pitch-rate*dt))}
frames++;
if(lastFrame)frameMs=frameMs*0.85+(now-lastFrame)*0.15;
lastFrame=now;
if(!fpsAt)fpsAt=now;
if(now-fpsAt>=500){fps=Math.round(frames*1e3/(now-fpsAt));frames=0;fpsAt=now}
if(hud.progress)updateProgress();
if(hud.keys)updateKeyHud();
if(now-(loop.lastSlow||0)>120){loop.lastSlow=now;if(debugEls)fillDebug();updateCheatStat()}
requestAnimationFrame(loop);
}

/* ---------- helpers ---------- */
function el(tag,cls,text){const d=document.createElement(tag);cls&&(d.className=cls),null!=text&&(d.textContent=tr(text));return d}
let langBtn=null,currentTab=null,fabEl=null;
function setLang(l){lang="en"===l?"en":"de";try{localStorage.setItem(LANGKEY,lang)}catch(e){}langBtn&&(langBtn.textContent="de"===lang?"DE":"EN"),syncBoardBtn();localizeTitles(panel);for(const t of tabs){t.btn.textContent=tr(t.name),t.built=!1,t.pane.textContent=""}showTab(currentTab||"Camera");syncCamHint()}
function applyOpen(){panel&&(panel.style.display=open?"":"none",open&&applyLayout()),fabEl&&(fabEl.style.display=open?"none":"")}
function syncCamHint(){if(!camHintEl)return;camHintEl.textContent="de"===lang?"Halte die Pfeile oben oder IJKL gedr\u00fcckt, um zu umkreisen. Dr\u00fccke "+keyLabel(bind.menu)+", um PolyMod zu \u00f6ffnen oder zu schlie\u00dfen; "+keyLabel(bind.resetCam)+" zentriert die Ansicht. Dr\u00fccke "+keyLabel(bind.slowToggle)+", um die Zeitlupe ein- oder auszuschalten.":"Hold the arrows above or IJKL to orbit. Press "+keyLabel(bind.menu)+" to open or close PolyMod; "+keyLabel(bind.resetCam)+" recentres the view. Press "+keyLabel(bind.slowToggle)+" to switch slow motion on or off."}
function render(){if(!panel)return;for(const b of panel.querySelectorAll("[data-act]")){const a=b.dataset.act;b.textContent=capture===a?tr("Press a key\u2026"):keyLabel(bind[a]);b.classList.toggle("capturing",capture===a)}syncCamHint()}
function showTab(name){currentTab=name;for(const t of tabs){const on=t.name===name;t.btn.classList.toggle("active",on),t.pane.style.display=on?"":"none",on&&(t.built||(t.build(t.pane),t.built=!0,localizeTitles(t.pane)),tabHooks[name]&&tabHooks[name]())}}
function addTab(name,build,hidden){const btn=el("button","pt-tab",name);btn.type="button",btn.dataset.tab=name,btn.addEventListener("click",(e=>{e.preventDefault(),showTab(name)}));hidden||tabBar.appendChild(btn);const pane=el("div","pt-pane");pane.style.display="none",panelBody.appendChild(pane),tabs.push({name:name,btn:btn,pane:pane,build:build,built:!1,hidden:!!hidden})}

/* ---------- Camera tab ---------- */
function buildCameraTab(pane){
const padBox=el("div","pt-pad");
const mkPad=(act,glyph,title)=>{const b=el("button","pt-padbtn",glyph);b.type="button",b.title=title;
const on=e=>{e.preventDefault(),pad[act]=!0,b.classList.add("down")};
const stopPad=()=>{pad[act]=!1,b.classList.remove("down")};
b.addEventListener("pointerdown",on),b.addEventListener("pointerup",stopPad),b.addEventListener("pointerleave",stopPad),b.addEventListener("pointercancel",stopPad);
return b};
padBox.appendChild(el("div","pt-padbtn empty")),padBox.appendChild(mkPad("up","\u25b2","Orbit up")),padBox.appendChild(el("div","pt-padbtn empty")),
padBox.appendChild(mkPad("left","\u25c0","Orbit left")),padBox.appendChild(mkPad("down","\u25bc","Orbit down")),padBox.appendChild(mkPad("right","\u25b6","Orbit right"));
pane.appendChild(padBox);
for(const pair of ACTIONS){
const act=pair[0],row=el("div","pt-row");
row.appendChild(el("span","pt-label",pair[1]));
const b=el("button","pt-key");b.type="button",b.dataset.act=act,b.title="Click, then press a key";
b.addEventListener("click",(e=>{e.preventDefault(),e.stopPropagation(),capture=act,render()}));
row.appendChild(b),pane.appendChild(row)}
const rc=el("button","pt-wide","Reset camera");rc.type="button",rc.addEventListener("click",(e=>{e.preventDefault(),yaw=0,pitch=0})),pane.appendChild(rc);
const rk=el("button","pt-wide pt-secondary","Restore default keys");rk.type="button",rk.addEventListener("click",(e=>{e.preventDefault(),Object.assign(bind,DEFAULTS),save(),render()})),pane.appendChild(rk);
camHintEl=el("div","pt-hint","");pane.appendChild(camHintEl),syncCamHint()
}

/* ---------- Replays tab ---------- */
const activeSlot=()=>{try{const raw=localStorage.getItem("polytrack_v5_prod_user_slot");if(null==raw)return null;let v=JSON.parse(raw);"string"==typeof v&&(v=Number(v));return Number.isSafeInteger(v)?v:null}catch(e){return null}};
function listRecords(){
const items=[],cur=activeSlot();
try{for(const key of Object.keys(localStorage)){
const m=RECORD_RE.exec(key);if(!m)continue;
if(null!==cur&&Number(m[2])!==cur)continue;
let v=null;try{v=JSON.parse(localStorage.getItem(key)||"null")}catch(e){}
const frames=v&&"number"==typeof v.frames&&isFinite(v.frames)?v.frames:null;
const recording=v&&"string"==typeof v.recording?v.recording:"";
const id=m[4].toLowerCase();
items.push({name:trackLabel(id),slot:Number(m[2]),kind:m[3],prefix:m[1],frames:frames,size:recording.length,recording:recording,id:id,best:!0,at:0})}}catch(e){}
for(const h of listHistory()){
if(null!==cur&&h.slot!==cur)continue;
items.push({name:trackLabel(h.id),slot:h.slot,kind:h.kind,prefix:h.prefix,frames:h.frames,size:h.recording.length,recording:h.recording,id:h.id,best:!1,at:h.at})}
items.sort((a,b)=>a.name===b.name?((null==a.frames?1e15:a.frames)-(null==b.frames?1e15:b.frames)||(a.best===b.best?0:a.best?-1:1)):(a.name<b.name?-1:1));
return items}
function buildReplaysTab(pane){
const head=el("div","pt-row");
const count=el("span","pt-count","Loading\u2026");
const filt=el("button","pt-mini","This track");filt.type="button",filt.title="Show only the track you are on";
const rfr=el("button","pt-mini","Refresh");rfr.type="button";
head.appendChild(count),head.appendChild(filt),head.appendChild(rfr),pane.appendChild(head);
const list=el("div","pt-list");pane.appendChild(list);
replayStatus=el("div","pt-status","");pane.appendChild(replayStatus);pane.appendChild(el("div","pt-hint","Replays re-simulate the recorded controls with the physics the game is running now, so a run recorded at a different Car speed (or before a speed change) will not reproduce exactly \u2014 re-record it with the setting you want to watch. The race clock and finish line use that same physics."));
const setStatus=t=>{replayStatus.textContent=t||"";replayStatus.classList.toggle("on",!!t)};
const paint=()=>{
const all=listRecords(),cur=activeSlot(),curId=curTrack.id;
const items=trackFilter.on&&curId?all.filter((it=>it.id===curId)):all;
const tname=curId?trackLabel(curId):null;
filt.textContent=trackFilter.on?tr("This track"):tr("All tracks"),filt.classList.toggle("active",trackFilter.on);
count.textContent=items.length+(1===items.length?tr(" replay"):tr(" replays"))+(null!==cur?" \u00b7 "+profileName("polytrack_v5_prod_",cur):"")+(trackFilter.on&&tname?" \u00b7 "+tname:"");
list.textContent="";
if(!items.length){list.appendChild(el("div","pt-empty",trackFilter.on&&curId?"No replays stored for this track yet.":"No stored replays yet."));return}
for(const it of items){
const row=el("div","pt-replay"),top=el("div","pt-rtop");
top.appendChild(el("span","pt-rname",it.name));
top.appendChild(el("span","pt-rtime",null==it.frames?"\u2014":fmtTime(it.frames)));
const play=el("button","pt-play","\u25b6");play.type="button";play.title="Replay this run";
play.addEventListener("click",(e=>{e.preventDefault(),e.stopPropagation(),startReplay(it,setStatus)}));
top.appendChild(play);
row.appendChild(top);
row.appendChild(el("div","pt-rmeta",profileName(it.prefix,it.slot)+" \u00b7 "+it.kind+" \u00b7 "+fmtSize(it.size)+(it.best?"":tr(" older run"))));
row.title=it.name+"\n"+it.id;
list.appendChild(row)} };
const draw=()=>{drawBusy++;try{paint()}catch(e){}finally{drawBusy--}curTrack.pending&&(curTrack.pending=0,setTimeout(runTrackHooks,0))};
tabHooks.Replays=draw;
rfr.addEventListener("click",(e=>{e.preventDefault(),draw()}));
filt.addEventListener("click",(e=>{e.preventDefault(),trackFilter.on=!trackFilter.on,draw()}));
draw()}

async function startReplay(it,setStatus){
setStatus(tr("Loading track\u2026"));
try{
if(typeof window.__ptStartReplay!=="function")throw new Error("replay hook missing");
let text=null,category="official";
if(OFFICIAL[it.id]){const res=await fetch(OFFICIAL[it.id].url);if(!res.ok)throw new Error("track file not found");text=await res.text()}
else{
const pfx="polytrack_v5_prod_track_";
for(const k of Object.keys(localStorage)){
if(k.indexOf(pfx)!==0)continue;
try{const v=JSON.parse(localStorage.getItem(k)||"null");if(!v||"string"!=typeof v.data)continue;
const parsed=n(9117).A.fromExportString(v.data);
if(parsed&&parsed.trackData&&"function"==typeof parsed.trackData.getId&&parsed.trackData.getId()===it.id){text=v.data,category="custom";break}}catch(e){}}
}
if(!text)throw new Error("no track file for this replay");
const parsed=n(9117).A.fromExportString(text);
if(!parsed||!parsed.trackData)throw new Error("could not parse track");
const rec=n(1754).A.deserialize(it.recording);
if(!rec)throw new Error("invalid recording data");
open=!1,applyOpen();
const ok=window.__ptStartReplay(parsed.trackMetadata,parsed.trackData,category,it.slot,rec,it.frames||0);
setStatus(ok?tr("Replay started"):tr("Replay failed (hook error)"));
}catch(e){console.warn("pt replay:",e),setStatus(tr("Replay failed: ")+e.message)}
}

/* ---------- HUD tab ---------- */
function toggleRow(pane,label,get,set){
const row=el("div","pt-row"),b=el("button","pt-toggle");b.type="button";
const sync=()=>{const on=!!get();b.textContent=on?"On":"Off";b.classList.toggle("on",on)};
b.addEventListener("click",(e=>{e.preventDefault(),set(!get()),sync(),buildHud()}));
sync(),row.appendChild(el("span","pt-label",label)),row.appendChild(b),pane.appendChild(row);return sync}
function buildHudTab(pane){
toggleRow(pane,"Progress bar (top)",()=>hud.progress,(v)=>{hud.progress=v,saveHud(),lastProgress=-1});
toggleRow(pane,"Pressed keys overlay",()=>hud.keys,(v)=>{hud.keys=v,saveHud(),keysSig=""});
pane.appendChild(el("div","pt-hint","Progress uses the game's checkpoint counter; it hides outside a race."))
}

Object.assign(DE,{"Cull off-screen":"Sichtfeld-Ausblendung","Culling":"Sichtfeldprüfung","meshes hidden":"Meshes außerhalb","instances drawn":"Instanzen gezeichnet","no scene":"keine Szene","Hides a track part, car or other mesh only while it is fully outside the camera view; shadow casters stay while they are inside the shadow camera. The picture does not change, the GPU just draws less. Instanced track parts are culled one piece at a time.":"Blendet ein Streckenteil, Auto oder anderes Mesh nur aus, solange es ganz außerhalb des Kamerabilds liegt; Schattenwerfer bleiben sichtbar, solange sie in der Schattenkamera liegen. Das Bild ändert sich nicht, die GPU zeichnet nur weniger. Instanzierte Streckenteile werden einzeln ausgeblendet.","Cull off-screen hides track parts, cars and other meshes only while they are fully outside the camera view, so the picture stays the same. The Debug tab shows how many instances are drawn.":"Sichtfeld-Ausblendung blendet Streckenteile, Autos und andere Meshes nur aus, solange sie ganz außerhalb des Kamerabilds liegen; das Bild bleibt gleich. Der Debug-Tab zeigt, wie viele Instanzen gezeichnet werden."});
Object.assign(DE,{"Batch track parts":"Streckenteile bündeln","Skip idle shadows":"Schatten nur bei Bewegung","Batching":"Bündelung","parts":"Teile","draws":"Draws","Merges track parts that share one material setup into one draw call; same vertices, material and draw order, so the picture does not change. The game's own part meshes stay untouched. The Debug tab shows how many parts and draws there are.":"Fasst Streckenteile mit gleichem Materialaufbau zu wenigen Draw-Calls zusammen; gleiche Vertices, gleiches Material, gleiche Zeichenreihenfolge, das Bild ändert sich also nicht. Die eigenen Streckenteile des Spiels bleiben unangetastet. Der Debug-Tab zeigt, wie viele Teile und Draws es gibt.","Batch track parts merges track parts that share one material setup into one draw call, and Skip idle shadows redraws the shadow map only when a shadow caster or the light moves. Neither changes the picture.":"Streckenteile bündeln fasst Streckenteile mit gleichem Materialaufbau zu wenigen Draw-Calls zusammen, und Schatten nur bei Bewegung zeichnet die Schattenkarte nur neu, wenn sich ein Schattenwerfer oder das Licht bewegt. Keines von beiden ändert das Bild."});
Object.assign(DE,{"Render distance":"Sichtweite","Stops drawing the world beyond this distance and ends the fog there, so the far edge blends into the sky. The sky itself stays. 10000 is the game's own view distance; lower values draw fewer parts and can raise the frame rate on big tracks.":"Zeichnet die Welt nur bis zu diesem Abstand und beendet dort den Nebel, sodass die ferne Kante in den Himmel \u00fcbergeht. Der Himmel selbst bleibt. 10000 ist die Sichtweite des Spiels; kleinere Werte zeichnen weniger Teile und k\u00f6nnen die Bildrate auf gro\u00dfen Strecken erh\u00f6hen.","Render distance stops drawing the world beyond that distance and ends the fog there, so the far edge blends into the sky. The sky stays as it is. 10000 is the game's default; lower values draw fewer parts and can raise the frame rate on big tracks.":"Die Sichtweite zeichnet die Welt nur bis zu diesem Abstand und beendet dort den Nebel, sodass die ferne Kante in den Himmel \u00fcbergeht. Der Himmel bleibt wie er ist. 10000 ist der Standard des Spiels; kleinere Werte zeichnen weniger Teile und k\u00f6nnen die Bildrate auf gro\u00dfen Strecken erh\u00f6hen."});
/* ---------- Graphics tab ---------- */
const sliderRefs={};
function sliderRow(pane,label,min,max,step,get,set){
const row=el("div","pt-row"),wrap=el("div","pt-sliderwrap");
const track=el("div","pt-slide"),fill=el("div","pt-slide-fill"),knob=el("div","pt-slide-knob");
track.appendChild(fill),track.appendChild(knob);
const val=el("span","pt-val",""),dec=step<1?2:0;
const paint=v=>{const n=Math.max(min,Math.min(max,void 0===v?Number(get()):Number(v))),f=(n-min)/(max-min);knob.style.left=(f*100)+"%",fill.style.width=(f*100)+"%",val.textContent=n.toFixed(dec)};
const commit=cx=>{const r=track.getBoundingClientRect();if(!r.width)return;const f=Math.max(0,Math.min(1,(cx-r.left)/r.width));let v=min+f*(max-min);v=Math.max(min,Math.min(max,Math.round(v/step)*step)),v=+v.toFixed(4);set(v),paint(v),saveGfx(),"Render scale"===label&&(gfx.aa=aaPick(),aaSync())};
let pid=null;
track.addEventListener("pointerdown",(e=>{e.preventDefault(),e.stopPropagation(),pid=e.pointerId;try{track.setPointerCapture(pid)}catch(err){}commit(e.clientX)})),
track.addEventListener("pointermove",(e=>{if(null===pid||e.pointerId!==pid)return;e.preventDefault(),e.stopPropagation(),commit(e.clientX)})),
track.addEventListener("pointerup",(e=>{if(null===pid)return;try{track.releasePointerCapture(pid)}catch(err){}pid=null})),
track.addEventListener("pointercancel",(()=>{if(null===pid)return;try{track.releasePointerCapture(pid)}catch(err){}pid=null}));
track.__ptSet=v=>paint(v);
sliderRefs[label]=track;
paint();
wrap.appendChild(track),wrap.appendChild(val);
row.appendChild(el("span","pt-label",label)),row.appendChild(wrap),pane.appendChild(row)}
const AAMODES=[["game","Game"],["off","Off"],["msaa","MSAA"],["ssaa15","SSAA 1.5\u00d7"],["ssaa2","SSAA 2\u00d7"]];
let aaStatusEl=null,aaButtons=null;
function aaPick(){const s=+gfx.scale||1;if("off"===gfx.aa||"msaa"===gfx.aa)return gfx.aa;return s>=1.95?"ssaa2":s>=1.4?"ssaa15":"game"}
function aaSync(){
if(!aaStatusEl)return;
const cur=aaPick(),label={game:tr("game setting"),off:tr("Off").toLowerCase(),msaa:tr("on (forced)"),ssaa15:"SSAA 1.5\u00d7",ssaa2:"SSAA 2\u00d7"};
if(aaButtons)for(const k in aaButtons)aaButtons[k].classList.toggle("active",k===cur);
let ctx="no renderer yet";
try{const gl=renderer&&renderer.getContext?renderer.getContext():null;
if(gl){const a=gl.getContextAttributes?gl.getContextAttributes():null;let n=0;try{n=gl.getParameter(gl.SAMPLES)||0}catch(e){}
ctx=a&&a.antialias?"context MSAA on"+(n?", "+n+"\u00d7":""):"context MSAA off"}}catch(e){}
{const c="de"===lang?ctx.replace("context MSAA on","Kontext-MSAA an").replace("context MSAA off","Kontext-MSAA aus").replace("no renderer yet","noch kein Renderer"):ctx;aaStatusEl.textContent="PolyMod: "+(label[cur]||cur)+" \u00b7 "+c+" \u00b7 "+tr("game setting")+" "+(window.__ptGameAA===!1?tr("Off").toLowerCase():tr("On").toLowerCase())}}
function setAA(m){
gfx.aa=m;
if("ssaa15"===m)gfx.scale=1.5;else if("ssaa2"===m)gfx.scale=2;else gfx.scale=1;
saveGfx();
try{applyScale(renderer)}catch(e){}
const sr=sliderRefs["Render scale"];sr&&sr.__ptSet&&sr.__ptSet(gfx.scale)
aaSync()}
function buildGraphicsTab(pane){
const aarow=el("div","pt-row");aarow.appendChild(el("span","pt-label","Antialiasing"));
const seg=el("div","pt-seg");aaButtons={};
for(const pair of AAMODES){const b=el("button","pt-segbtn",pair[1]);b.type="button";b.dataset.aa=pair[0];
b.addEventListener("click",(e=>{e.preventDefault(),setAA(pair[0])}));aaButtons[pair[0]]=b;seg.appendChild(b)}
aarow.appendChild(seg);pane.appendChild(aarow);
aaStatusEl=el("div","pt-hint","");pane.appendChild(aaStatusEl);
pane.appendChild(el("div","pt-hint","Game keeps PolyTrack's own Antialiasing setting. Off and MSAA change the WebGL context, so they take effect after a restart. SSAA renders at a higher resolution and downsamples immediately; it stacks with MSAA."));
toggleRow(pane,"Wireframe",()=>gfx.wireframe,(v)=>{gfx.wireframe=v,saveGfx(),setWireframe(v)});
sliderRow(pane,"Render scale",0.5,2,0.05,()=>gfx.scale,(v)=>{gfx.scale=v,applyScale(renderer)});
sliderRow(pane,"FOV",0.6,1.8,0.05,()=>gfx.fov,(v)=>{gfx.fov=v});
sliderRow(pane,"Camera distance",0.5,3,0.05,()=>gfx.dist,(v)=>{gfx.dist=v});
sliderRow(pane,"Render distance",500,10000,250,()=>gfx.viewDist,(v)=>{gfx.viewDist=v});
pane.appendChild(el("div","pt-hint","Stops drawing the world beyond this distance and ends the fog there, so the far edge blends into the sky. The sky itself stays. 10000 is the game's own view distance; lower values draw fewer parts and can raise the frame rate on big tracks."));
toggleRow(pane,"Cull off-screen",()=>gfx.cull!==!1,(v)=>{gfx.cull=v,saveGfx()});
pane.appendChild(el("div","pt-hint","Hides a track part, car or other mesh only while it is fully outside the camera view; shadow casters stay while they are inside the shadow camera. The picture does not change, the GPU just draws less. Instanced track parts are culled one piece at a time."));
toggleRow(pane,"Batch track parts",()=>gfx.batch!==!1,(v)=>{gfx.batch=v,saveGfx()});
toggleRow(pane,"Skip idle shadows",()=>gfx.idleShadow!==!1,(v)=>{gfx.idleShadow=v,saveGfx()});
pane.appendChild(el("div","pt-hint","Batch track parts merges track parts that share one material setup into one draw call, and Skip idle shadows redraws the shadow map only when a shadow caster or the light moves. Neither changes the picture."));
const row=el("div","pt-row");const info=el("span","pt-meta","");
const syncInfo=()=>{info.textContent=renderer?(Math.round(drawCalls)+tr(" draws")):tr("no renderer yet")};
row.appendChild(info);pane.appendChild(row);
const btn=el("button","pt-wide pt-secondary","Reapply");btn.type="button";
btn.addEventListener("click",(e=>{e.preventDefault(),applyScale(renderer),setWireframe(gfx.wireframe),syncInfo(),aaSync()}));
pane.appendChild(btn);
aaSync();
tabHooks.Graphics=()=>{syncInfo(),aaSync()};
}

/* ---------- Cheats tab ---------- */
function buildCheatsTab(pane){
sliderRow(pane,"Car speed",1,3,0.05,()=>cheat.speed,(v)=>{cheat.speed=v,saveCheat(),syncCheat()});
sliderRow(pane,"Car grip",0.25,2,0.05,()=>cheat.grip,(v)=>{cheat.grip=v,saveCheat(),syncCheat()});
pane.appendChild(el("div","pt-hint","Ghost cars replay a recorded run frame by frame, so a ghost already moves at whatever speed that run was driven at. No extra multiplier is applied, and a run recorded at 2\u00d7 looks 2\u00d7 fast."));
const reset=el("button","pt-wide pt-secondary","Reset to defaults");reset.type="button";
reset.addEventListener("click",(e=>{e.preventDefault(),cheat.speed=1,cheat.grip=1,cheat.others=!1,saveCheat(),syncCheat();
for(const t of pane.querySelectorAll(".pt-slide"))t.__ptSet&&t.__ptSet(1)}));
pane.appendChild(reset);
const applyBtn=el("button","pt-wide","Apply");applyBtn.type="button";
const applyNote=el("div","pt-hint","");
applyBtn.addEventListener("click",(e=>{e.preventDefault(),saveCheat(),syncCheat(),applyNote.textContent=tr("Applied.")+" "+tr("Grip applies immediately. Car speed sits inside the physics module, which is built when a race starts, so it applies from the next race \u2014 Restart game applies it right now.")}));
pane.appendChild(applyBtn);pane.appendChild(applyNote);
const restart=el("button","pt-wide pt-secondary","Restart game");restart.type="button";
restart.addEventListener("click",(e=>{e.preventDefault(),saveCheat();try{location.reload()}catch(err){}}));
pane.appendChild(restart);
pane.appendChild(el("div","pt-hint","Car speed raises the engine force inside the physics module, so acceleration and top speed scale while the race clock, checkpoints and every other car keep real timing. PolyTrack builds the physics module once at launch, so a new speed takes effect the next time you start the game. The engine force applies to every car simulated in that module, so rivals get it too. Grip above 1 makes the car resist sliding, below 1 lets it drift wide. Ghost cars replay a recorded run, so no extra multiplier is applied to them. Active while driving, not during replay playback."));cheatStatEl=el("div","pt-hint","Waiting for live telemetry..."),pane.appendChild(cheatStatEl)
}

/* ---------- Slow motion tab ---------- */
Object.assign(DE,{"Slow motion":"Zeitlupe","Game speed":"Spieltempo","Presets":"Vorlagen","Normal speed":"Normales Tempo","Slow motion key":"Zeitlupentaste","Slow motion: On":"Zeitlupe: An","Slow motion: Off":"Zeitlupe: Aus","Slow motion slows the game clock while you drive: your car, ghost cars and rivals all slow together. 1.00 is normal speed, 0.50 is half speed. The race clock counts simulation frames, so the time stays the same as at normal speed. The toggle switches slow motion on and off and keeps the chosen speed; the slow motion key does the same while you drive. Runs driven with slow motion get 1 ms added to their time before they are sent to the leaderboard.":"Die Zeitlupe bremst die Spieluhr beim Fahren: Dein Auto, Geisterautos und Gegner werden gemeinsam langsamer. 1,00 ist normales Tempo, 0,50 ist halbes Tempo. Die Rennuhr z\u00e4hlt Simulationsframes, die Zeit bleibt daher dieselbe wie bei normalem Tempo. Der Schalter schaltet die Zeitlupe ein und aus und beh\u00e4lt das gew\u00e4hlte Tempo; die Zeitlupentaste macht dasselbe beim Fahren. Mit Zeitlupe gefahrene Fahrten bekommen 1 ms auf ihre Zeit, bevor sie an die Rangliste gesendet werden."});
const SLOWMODES=[[1,"1\u00d7"],[.5,"0.5\u00d7"],[.25,"0.25\u00d7"],[.1,"0.1\u00d7"]];
function buildSlowTab(pane){
let syncPresets=()=>{},syncToggle=()=>{};
const setSlow=v=>{slow.factor=Math.max(.05,Math.min(1,+v||1)),slow.on=!0,saveSlow(),syncSlow();const sr=sliderRefs["Game speed"];sr&&sr.__ptSet&&sr.__ptSet(slowFactor());syncPresets(),syncToggle()};
const toggleBtn=el("button","pt-wide","Slow motion: On");toggleBtn.type="button";
syncToggle=()=>{const on=slowOn();toggleBtn.textContent=tr(on?"Slow motion: On":"Slow motion: Off");toggleBtn.classList.toggle("pt-secondary",!on)};
toggleBtn.addEventListener("click",(e=>{e.preventDefault(),toggleSlow()}));
pane.appendChild(toggleBtn);
sliderRow(pane,"Game speed",.1,1,.05,()=>slowFactor(),(v)=>{slow.factor=v,slow.on=!0,saveSlow(),syncSlow(),syncPresets(),syncToggle()});
const row=el("div","pt-row");row.appendChild(el("span","pt-label","Presets"));
const seg=el("div","pt-seg"),btns=[];
syncPresets=()=>{const cur=slowFactor();for(const b of btns)b.classList.toggle("active",Math.abs(+b.dataset.slow-cur)<.001)};
for(const pair of SLOWMODES){const b=el("button","pt-segbtn",pair[1]);b.type="button";b.dataset.slow=String(pair[0]);b.addEventListener("click",(e=>{e.preventDefault(),setSlow(pair[0])}));btns.push(b),seg.appendChild(b)}
row.appendChild(seg),pane.appendChild(row),syncPresets();
const reset=el("button","pt-wide pt-secondary","Normal speed");reset.type="button";reset.addEventListener("click",(e=>{e.preventDefault(),setSlow(1)}));pane.appendChild(reset);
const krow=el("div","pt-row");krow.appendChild(el("span","pt-label","Slow motion key"));
const kb=el("button","pt-key");kb.type="button",kb.dataset.act="slowToggle",kb.title="Click, then press a key";
kb.addEventListener("click",(e=>{e.preventDefault(),e.stopPropagation(),capture="slowToggle",render()}));
krow.appendChild(kb),pane.appendChild(krow);
pane.appendChild(el("div","pt-hint","Slow motion slows the game clock while you drive: your car, ghost cars and rivals all slow together. 1.00 is normal speed, 0.50 is half speed. The race clock counts simulation frames, so the time stays the same as at normal speed. The toggle switches slow motion on and off and keeps the chosen speed; the slow motion key does the same while you drive. Runs driven with slow motion get 1 ms added to their time before they are sent to the leaderboard."));
slowUiSync=()=>{syncPresets(),syncToggle();const sr=sliderRefs["Game speed"];sr&&sr.__ptSet&&sr.__ptSet(slowFactor())};
syncToggle(),render();
}

/* ---------- Debug tab ---------- */
Object.assign(DE,{"Track model":"Streckenmodell","gates":"Toren","corners":"Kurven","AI inputs":"KI-Eingaben","no optimize run":"keine Optimierung"});
function fillDebug(){
if(!debugEls)return;
const d=debugEls;
d.fps.textContent=String(fps);
d.ms.textContent=frameMs.toFixed(1)+" ms";
d.draws.textContent=String(drawCalls);
d.tris.textContent=String(triangles);
d.car.textContent=lastCar.x.toFixed(1)+", "+lastCar.y.toFixed(1)+", "+lastCar.z.toFixed(1);
d.cam.textContent=Math.round(yaw*57.2958)+"\u00b0 / "+Math.round(pitch*57.2958)+"\u00b0";
d.res.textContent=renderer&&renderer.getPixelRatio?renderer.getPixelRatio().toFixed(2)+"x":"\u2014";d.cull.textContent=cullText();d.batch.textContent=batchText();
d.keys.textContent=Object.keys(keys).filter(k=>keys[k]).length+tr(" held");d.stall.textContent=window.__ptStallTrace?"frame "+window.__ptStallTrace.at[0]+" | "+window.__ptStallTrace.at[1]+" km/h":tr("none");d.model.textContent=window.__ptTrackModel?window.__ptTrackModel.gates+" "+tr("gates")+" \u00b7 "+window.__ptTrackModel.corners+" "+tr("corners"):tr("none");d.aifeat.textContent=aiLiveText();
}
function buildDebugTab(pane){
debugEls={};
const rows=[["fps","FPS"],["ms","Frame"],["draws","Draw calls"],["tris","Triangles"],["car","Car pos"],["cam","Yaw / pitch"],["res","Pixel ratio"],["cull","Culling"],["batch","Batching"],["keys","Inputs"],["stall","Stall trace"],["model","Track model"],["aifeat","AI inputs"]];
for(const pair of rows){const row=el("div","pt-row");row.appendChild(el("span","pt-label",pair[1]));const v=el("span","pt-meta","\u2014");debugEls[pair[0]]=v;row.appendChild(v);pane.appendChild(row)}
const copy=el("button","pt-wide","Copy diagnostics");copy.type="button";
copy.addEventListener("click",(e=>{e.preventDefault();const data={fps:fps,frameMs:+frameMs.toFixed(2),drawCalls:drawCalls,triangles:triangles,car:{x:lastCar.x,y:lastCar.y,z:lastCar.z},yaw:yaw,pitch:pitch,stall:window.__ptStallTrace||null,ack:window.__ptAckStats||null,rec:window.__ptRecStat||null,pixelRatio:renderer&&renderer.getPixelRatio?renderer.getPixelRatio():null,scale:gfx.scale,fov:gfx.fov,dist:gfx.dist,viewDist:gfx.viewDist,wireframe:gfx.wireframe,cull:{enabled:gfx.cull!==!1,total:CULL.stats.total,drawn:CULL.stats.drawn,off:CULL.stats.off,meshes:CULL.stats.meshes},batch:{enabled:gfx.batch!==!1,parts:BATCH.stats.parts,draws:BATCH.stats.draws},idleShadow:gfx.idleShadow!==!1,panel:window.__ptCamPatch,ua:navigator.userAgent};
const text=JSON.stringify(data,null,2);
try{navigator.clipboard.writeText(text).then((()=>{copy.textContent=tr("Copied")}),(function(){copy.textContent=tr("Copy failed (console)")}))}catch(err){copy.textContent=tr("Copy failed (console)")}
console.log("[pt debug]",text)}));
pane.appendChild(copy);
fillDebug();
tabHooks.Debug=fillDebug;
}

/* ---------- Help tab ---------- */
function buildHelpTab(pane){
const head=t=>pane.appendChild(el("div","pt-help-h",t));
const para=t=>pane.appendChild(el("div","pt-help-p",t));
head("Getting started");
para("de"===lang?"Dr\u00fccke jederzeit "+keyLabel(bind.menu)+", um PolyMod zu \u00f6ffnen oder zu schlie\u00dfen. Es funktioniert in Men\u00fcs und beim Fahren und startet geschlossen. Ziehe die Titelleiste zum Verschieben und die Ecke unten rechts zum Gr\u00f6\u00dfen\u00e4ndern; beide Tastenk\u00fcrzel lassen sich unter Kamera neu belegen. Auf Touch-Ger\u00e4ten \u00f6ffnet die runde Schaltfl\u00e4che unten rechts das Fenster.":"Press "+keyLabel(bind.menu)+" at any time to open or close PolyMod. It works in menus and while driving, and it starts closed. Drag the title bar to move the window, drag the bottom-right corner to resize it, and rebind both hotkeys under Camera. On touch devices, the round button in the bottom-right corner opens it.");
para("PolyMod is a local overlay: nothing is uploaded, every setting is stored in this game's local storage, and replays are listed for the profile slot that is active.");
head("Tabs");
para("Camera \u2014 orbit with IJKL or the arrow pad, and click any key button to rebind it, including the menu key and the view-reset key. Reset camera clears the orbit offset.");
para("Replays \u2014 the runs stored for your profile. \u25b6 loads that run's track and plays it back in game.");
para("Brain \u2014 the AI driver. Train learns a racing line from the fastest finished run on the selected track's board, then keeps improving by driving whole laps in the game's physics worker. Drive hands your car to the trained driver, and Progress lists every new best run with a \u25b6 button that replays it.");
para("HUD \u2014 a progress bar driven by the game's checkpoint counter, and a pressed-keys overlay.");
para("Graphics \u2014 antialiasing, wireframe, render scale, FOV, camera distance and render distance. All of it applies live; Reapply is there after a resolution change.");
para("Cull off-screen hides track parts, cars and other meshes only while they are fully outside the camera view, so the picture stays the same. The Debug tab shows how many instances are drawn.");
para("Render distance stops drawing the world beyond that distance and ends the fog there, so the far edge blends into the sky. The sky stays as it is. 10000 is the game's default; lower values draw fewer parts and can raise the frame rate on big tracks.");
para("Batch track parts merges track parts that share one material setup into one draw call, so the track needs a few draws instead of about 90. Skip idle shadows redraws the shadow map only when a shadow caster or the light moves. Both keep the same picture.");
para("Cheats \u2014 car speed and grip. Reset to defaults returns to 1\u00d7 speed and 1\u00d7 grip.");
para("Slow motion \u2014 slows the game clock while you drive: your car, ghost cars and rivals all slow together. 1\u00d7 is normal speed; 0.50\u00d7, 0.25\u00d7 and 0.10\u00d7 are presets. The Slow motion button and the slow motion key switch it on and off without losing the chosen speed. Reset to 1\u00d7 before a real attempt. Runs driven with slow motion get 1 ms added to their time before they are sent to the leaderboard.");
para("Debug \u2014 FPS, frame time, draw calls, car position, the track model, the AI's live track/key inputs while an optimize run is going, and Copy diagnostics for bug reports.");
head("Antialiasing");
para("Game follows PolyTrack's own Antialiasing setting, so the in-game toggle keeps working. Off and MSAA override the WebGL context and only take effect after restarting the game. SSAA 1.5\u00d7 and 2\u00d7 render larger and downsample, which is instant and can be combined with MSAA. On a weak GPU use SSAA 1.5\u00d7, or leave the render scale near 1.00.");
head("Before you race");
para("Cheated runs will not verify. Leaderboard submissions replay your inputs, so a run made with speed or grip changes gets rejected. Use the Cheats tab for practice and reset it before a real attempt.");
para("Back up your profile before testing anything new. PolyMod stores its settings under ptCamBindings, ptGfx, ptHud, ptCheats, ptPanel and ptSeenHelp.");
}

/* ---------- cheats: apply, admin, leaderboard cheat badges ---------- */
const APIBASE=(function(){try{return String(window.__ptMPBase||"").replace(/\/+$/,"")}catch(e){return""}})();
const OFFICIAL_BASE="https://vps.kodub.com";
const BOARDKEY="ptBoardSrc",COPYSRCKEY="ptCopySrc";
// The mod reads one leaderboard at a time: "public" is PolyTrack's own board, "private" is
// this project's self-hosted server. PolyTrack's API only answers its own game origin (a
// foreign origin gets 403), so every build names a way in through __ptOfficialBase, and a build
// that names none keeps the switch out of the panel. The browser extension runs on the official
// page itself, so it needs no way in. The website points the flag at the self-hosted API's
// /pt-official passthrough, which forwards the read from the Worker (see server/index.js).
// Desktop points it at its own /pt-official route (desktop/official.cjs forwards it from Node),
// Android at the API itself (CapacitorHttp asks it from the native layer, where the origin check
// does not exist).
const ON_OFFICIAL=/^app-polytrack\.kodub\.com$/i.test(location.hostname);
const PUBLIC_FLAG=(function(){try{return String(window.__ptOfficialBase||"").replace(/\/+$/,"")}catch(e){return""}})();
const NATIVE_HTTP=(function(){try{
const c=window.Capacitor;if(!c)return null;
// The plugin accessor is there once the native plugin answered; nativePromise is the same
// call one level lower and is always part of the bridge.
const p=c.Plugins&&c.Plugins.CapacitorHttp;
if(p&&p.request)return function(o){return p.request(o)};
if(c.nativePromise)return function(o){return c.nativePromise("CapacitorHttp","request",o)};
return null}catch(e){return null}})();
const PUBLIC_HOME=PUBLIC_FLAG||OFFICIAL_BASE;
// A direct API base only works with the native request path below; the app's own route needs
// nothing extra, because it is the same origin as the page.
const CAN_PUBLIC=ON_OFFICIAL||(!!PUBLIC_FLAG&&(PUBLIC_FLAG!==OFFICIAL_BASE||!!NATIVE_HTTP));
const BOARD_SWITCH=CAN_PUBLIC&&!!APIBASE;
let boardSrc=ON_OFFICIAL?"public":"private";
// Android: the app's WebView is https://localhost and PolyTrack's API refuses every browser
// origin but its own, so the public board is sent through CapacitorHttp instead, which asks
// from the native layer. Only the public board's own URLs are diverted: the game's files, its
// physics worker and the self-hosted API keep using the normal fetch, and desktop never
// installs this at all (it has no native bridge and its requests are same-origin).
(function(){try{
if(!NATIVE_HTTP||!PUBLIC_FLAG||window.fetch.__ptPublic)return;
const orig=window.fetch,home=PUBLIC_HOME;
const text=function(d){return null==d?"":"string"==typeof d?d:JSON.stringify(d)};
window.fetch=function(input,opt){
const url="string"==typeof input?input:String((input&&input.url)||"");
if(0!==url.indexOf(home))return orig.call(window,input,opt);
const o=opt||{},headers={};
try{const h=o.headers||{};if(h.forEach)h.forEach((v,k)=>{headers[k]=v});else for(const k in h)headers[k]=h[k]}catch(e){}
const req={url:url,method:String(o.method||"GET").toUpperCase(),headers:headers};
if(null!=o.body)req.data=text(o.body),req.dataType="string";
return NATIVE_HTTP(req).then((function(r){
const h=new Headers(),ct=r.headers&&(r.headers["content-type"]||r.headers["Content-Type"]);
h.set("content-type",ct||"application/json");
return new Response(text(r.data),{status:r.status||200,statusText:"",headers:h})}))};
window.fetch.__ptPublic=1;
}catch(e){}})();
try{
// ptCopySrc is what the older board buttons stored, so an existing choice still counts.
const old=localStorage.getItem(COPYSRCKEY),stored=localStorage.getItem(BOARDKEY);
if("official"===old)boardSrc="public";else if("mine"===old)boardSrc="private";
if("public"===stored||"private"===stored)boardSrc=stored}catch(e){}
if("public"===boardSrc&&!CAN_PUBLIC)boardSrc="private";
// copySrc is the older spelling ("official"/"mine") the copy and move-editor code still uses.
let copySrc="public"===boardSrc?"official":"mine";
const boardHooks=new Set();
const copyBase=()=>"public"===boardSrc?PUBLIC_HOME:APIBASE;
const copyBoard=()=>"public"===boardSrc?"Public":"Private";
// One switch for every board read: the leaderboard badges, the Copy run list and the Move
// editor all ask copyBase(), so they have to agree on which board that is.
function setBoard(v){
const next="public"===v?"public":"private";
if(next===boardSrc)return;
boardSrc=next,copySrc="public"===boardSrc?"official":"mine";
try{localStorage.setItem(BOARDKEY,boardSrc),localStorage.setItem(COPYSRCKEY,copySrc)}catch(e){}
for(const hook of boardHooks)try{hook()}catch(e){}}
function setCopySrc(v){setBoard("official"===v?"public":"private")}
// A run was accepted by a board: drop the cached badge and place reads so the next look at the
// track screen or the leaderboard fetches fresh rows once.
function boardViewsChanged(){try{ledCache={key:"",at:0,entries:null,fail:!1};rankCache={key:"",at:0,data:undefined}}catch(e){}}
// The game draws its own leaderboard with XMLHttpRequest against the API base baked into its
// bundle, so the switch only moved this panel's lists until that layer moved too. Every board
// read the game makes - the list, the user's own row and the recordings behind a row - follows
// boardSrc now, which is what puts the chosen board on the track screen. /v6/user stays where
// the build sends it, because that is the profile the run was driven under. Android's WebView
// cannot ask another origin, so a moved request there goes through CapacitorHttp and its answer
// is written back onto the request the game is watching.
const BOARD_PATH=/\/v6\/(?:leaderboard|leaderboardUserEntry|recordings)(?=\?|$)/;
const OFFICIAL_HOST=/^https?:\/\/vps\.kodub\.com(?=[/?#]|$)/i;
function boardUrl(method,url){
const s=String(null==url?"":url);
if(!BOARD_SWITCH||"GET"!==String(method||"GET").toUpperCase()||!BOARD_PATH.test(s))return s;
if("public"===boardSrc)return APIBASE&&0===s.indexOf(APIBASE+"/")?PUBLIC_HOME+s.slice(APIBASE.length):s;
if(!APIBASE)return s;
const m=OFFICIAL_HOST.exec(s);
return m?APIBASE+s.slice(m[0].length):s}
// The game posts a finished run to the server its build was pointed at. That follows the switch
// too: the run goes to the board the header names, and if that board refuses it, the same run
// goes to the board the build uses, so a finish is never lost. Only the submission body moves;
// the game watches the request it made and gets the answer of whichever server took the run.
const SUBMIT_PATH=/\/v6\/leaderboard(?=\?|$)/;
const URL_ORIGIN=/^https?:\/\/[^/]+/i;
// One finished run can reach this hook more than once: the game uploads it when the race ends
// and can upload the same local record again when the board re-syncs it. The official board
// answers a repeated recording with InvalidDuplicate, which it draws as an X on the player's
// own row, so a run already sent to the same server is not sent twice; the first answer is
// replayed to the second request.
const SUBMIT_MEMO={key:"",at:0,status:0,text:"",url:""};
function submitTarget(url){
const s=String(null==url?"":url),base=copyBase(),m=URL_ORIGIN.exec(s);
if(!base)return null;
const next=base+"/"+((m?s.slice(m[0].length):s)||"").replace(/^\/+/,"");
return next===s?null:next}
const pageOrigin=(function(){try{return String(location.origin||"")}catch(e){return""}})();
function needsNative(u){try{return!!NATIVE_HTTP&&/^https?:/i.test(u)&&new URL(u).origin!==pageOrigin}catch(e){return!1}}
function resText(d){return null==d?"":"string"==typeof d?d:JSON.stringify(d)}
(function(){try{
const XP=XMLHttpRequest.prototype;
if(XP.__ptBoardRoute)return;
XP.__ptBoardRoute=1;
const open=XP.open,send=XP.send,setHeader=XP.setRequestHeader;
const shadow=(x,k,v)=>{try{Object.defineProperty(x,k,{configurable:!0,get:function(){return v}})}catch(e){}};
XP.open=function(method,url,async){
let plan=null;
try{
const m=String(method||"GET").toUpperCase(),next=boardUrl(m,url);
const sub=BOARD_SWITCH&&"POST"===m&&SUBMIT_PATH.test(String(null==url?"":url))?submitTarget(next):null;
plan={url:sub||next,orig:String(null==url?"":url),move:!!sub,native:needsNative(sub||next),method:m,headers:{},sent:!1}}catch(e){}
this.__ptBoard=plan;
if(!plan||!(plan.native||plan.move))return open.call(this,method,plan?plan.url:url,undefined===async?!0:async)};
XP.setRequestHeader=function(k,v){try{const p=this.__ptBoard;if(p){p.headers[String(k)]=String(v);if(p.native||p.move)return}}catch(e){}return setHeader.apply(this,arguments)};
XP.send=function(body){
const p=this.__ptBoard;
if(!p||p.sent||!(p.native||p.move))return send.apply(this,arguments);
p.sent=!0;
const x=this,data=resText(body),ms=Number(x.timeout);
const ask=(u=>{
if(p.native||needsNative(u)){
const req={url:u,method:p.method,headers:p.headers};
if(""!==data)req.data=data,req.dataType="string";
if(isFinite(ms)&&ms>0)req.connectTimeout=ms,req.readTimeout=ms;
return NATIVE_HTTP(req).then((r=>({ok:!!(r&&r.status&&r.status<400),status:(r&&r.status)||200,text:resText(r&&r.data)})),(()=>({ok:!1,status:0,text:""})));}
return fetch(u,{method:p.method,headers:p.headers,body:""===data?undefined:data})
.then((r=>r.text().then((t=>({ok:r.ok,status:r.status,text:t})))),(()=>({ok:!1,status:0,text:""})));});
const done=function(r,u){
shadow(x,"readyState",4),shadow(x,"status",r.status),shadow(x,"responseText",r.text),shadow(x,"response",r.text),shadow(x,"responseURL",u);
try{x.onreadystatechange&&x.onreadystatechange.call(x)}catch(e){}
try{x.dispatchEvent(new Event(r.status?"load":"error"))}catch(e){}
};
// The recording names the run, so the same run stays one submission even when the tail of the
// body changes (speed, grip, onlyVerified).
const rec=/[?&]recording=([^&]*)/.exec(data),key=p.url+" "+(rec?rec[1]:data);
if(SUBMIT_MEMO.key===key&&Date.now()-SUBMIT_MEMO.at<120000){
const m=SUBMIT_MEMO;
if(m.status>=200&&m.status<300)boardViewsChanged();
return void setTimeout((()=>done({status:m.status,text:m.text},m.url)),0)};
ask(p.url).then((r=>(r.ok||!p.move||p.orig===p.url)?{r:r,url:p.url}:ask(p.orig).then((b=>({r:b,url:p.orig})),(()=>({r:r,url:p.url}))))).then((o=>{
if(o.r.ok)SUBMIT_MEMO.key=key,SUBMIT_MEMO.at=Date.now(),SUBMIT_MEMO.status=o.r.status,SUBMIT_MEMO.text=o.r.text,SUBMIT_MEMO.url=o.url;
if(o.r.ok&&"POST"===p.method)boardViewsChanged();
done(o.r,o.url)}),(()=>done({status:0,text:""},p.url)))};
}catch(e){}})();
// The game loads a track file with an XMLHttpRequest that has no time limit. When that request
// stalls (a long-idle connection can stop answering, for example on an iPad), its promise never
// settles and Play stays on the loading spinner until the page is reloaded. The track file is
// small, so put a time limit on each attempt and ask again on a fresh connection when an attempt
// stalls or fails. The game gets the answer through the request it is already watching.
(function(){try{
const XP=XMLHttpRequest.prototype;
if(XP.__ptTrackRetry)return;
XP.__ptTrackRetry=1;
const open=XP.open,send=XP.send,setHeader=XP.setRequestHeader;
const shadow=(x,k,v)=>{try{Object.defineProperty(x,k,{configurable:!0,get:function(){return v}})}catch(e){}};
const isTrack=u=>{try{const s=String(null==u?"":u).split("?")[0].split("#")[0];return /\.track$/i.test(s)}catch(e){return!1}};
const LIMIT=1e4,RETRY=1500,TRIES=3;
XP.open=function(method,url,async){
let info=null;
try{const m=String(method||"GET").toUpperCase();if("GET"===m&&isTrack(url))info={url:String(url),headers:{},sent:!1}}catch(e){}
this.__ptTrack=info;
return open.apply(this,arguments)};
XP.setRequestHeader=function(k,v){try{const q=this.__ptTrack;if(q&&!q.sent){q.headers[String(k)]=String(v);return}}catch(e){}return setHeader.apply(this,arguments)};
XP.send=function(body){
const q=this.__ptTrack;
if(!q||q.sent||null!=body&&""!==body)return send.apply(this,arguments);
q.sent=!0;
const x=this;
const finish=(status,text,url)=>{
shadow(x,"readyState",4),shadow(x,"status",status),shadow(x,"responseText",text),shadow(x,"response",text),shadow(x,"responseURL",url);
try{x.onreadystatechange&&x.onreadystatechange.call(x)}catch(e){}
try{x.dispatchEvent(new Event(status?"load":"error"))}catch(e){}
};
const again=n=>{if(n+1<TRIES)return void setTimeout((()=>attempt(n+1)),RETRY);finish(0,"",q.url)};
const attempt=n=>{
const ctrl="function"==typeof AbortController?new AbortController:null;
let done=0;
const timer=setTimeout((()=>{if(done)return;done=1;try{ctrl&&ctrl.abort()}catch(e){}again(n)}),LIMIT);
const ok=text=>{if(done)return;done=1,clearTimeout(timer),finish(200,text,q.url)};
const fail=status=>{if(done)return;done=1,clearTimeout(timer);status?finish(status,"",q.url):again(n)};
fetch(q.url,{method:"GET",headers:q.headers,signal:ctrl?ctrl.signal:undefined}).then((r=>{
if(r.ok)return r.text().then(ok,(()=>fail(0)));
if(r.status>=500)return fail(0);
fail(r.status)}),(()=>fail(0))).catch((()=>fail(0)))};
attempt(0)};
}catch(e){}})();
function syncBoardBtn(){
if(!boardBtn)return;
const now=copyBoard();
boardBtn.textContent=tr(now);
boardBtn.title=tr("Leaderboard board")+": "+tr(now)+" \u2014 "+tr("Click to switch to ")+tr("public"===boardSrc?"Private":"Public");
}
Object.assign(DE,{"Public":"\u00d6ffentlich","Private":"Privat","Leaderboard board":"Rangliste:","Click to switch to ":"Zum Umschalten klicken: ","The game's leaderboard follows this switch \u2014 reopen it to load the new board, and a finished run is sent to the board it names.":"Die Rangliste im Spiel folgt diesem Schalter \u2014 \u00f6ffne sie neu, um die andere zu laden; eine Fahrt im Ziel geht an die Rangliste, die er nennt."});
Object.assign(DE,{"Board:":"Rangliste:","Official":"Offiziell","Own server":"Eigener Server","The official board only answers the official game page.":"Die offizielle Rangliste antwortet nur auf der offiziellen Spielseite."});
Object.assign(DE,{"Admin":"Admin","Admin password":"Admin-Passwort","Apply":"Anwenden","Sign out":"Abmelden","Refresh":"Aktualisieren","Track":"Strecke","PolyMod only":"Nur PolyMod","All runs":"Alle Fahrten","Show only runs submitted from PolyMod":"Nur Fahrten zeigen, die aus PolyMod gesendet wurden","Delete this record":"Diesen Eintrag l\u00f6schen","Delete all on this track":"Alle Eintr\u00e4ge dieser Strecke l\u00f6schen","Delete every record on this track?":"Wirklich alle Eintr\u00e4ge dieser Strecke l\u00f6schen?","records":"Eintr\u00e4ge","clean":"sauber","Cheated":"Geschummelt","speed":"Tempo","grip":"Grip","Signed in.":"Angemeldet.","Enter the admin password.":"Admin-Passwort eingeben.","No records yet.":"Noch keine Eintr\u00e4ge.","No PolyMod runs yet.":"Noch keine PolyMod-Fahrten.","Choose a track first.":"W\u00e4hle zuerst eine Strecke.","Delete failed: ":"L\u00f6schen fehlgeschlagen: ","Admin request failed: ":"Admin-Anfrage fehlgeschlagen: ","Session expired \u2014 sign in again in the Admin tab.":"Sitzung abgelaufen \u2014 melde dich im Admin-Tab neu an.","Wrong password.":"Falsches Passwort.","Applied.":"Angewendet.","Restart game":"Spiel neu starten","The admin tools need the self-hosted server (web build only).":"Die Admin-Werkzeuge brauchen den eigenen Server (nur Web-Build).","Grip applies immediately. Car speed sits inside the physics module, which is built when a race starts, so it applies from the next race \u2014 Restart game applies it right now.":"Grip wirkt sofort. Das Tempo steckt im Physikmodul, das beim Rennstart gebaut wird, es greift also ab dem n\u00e4chsten Rennen \u2014 \u201eSpiel neu starten\u201c wendet es sofort an.","Replay this run with the settings it was driven with":"Diese Fahrt mit den damaligen Einstellungen abspielen"});
Object.assign(DE,{"Autopilot":"Autopilot","Stop":"Stopp","Drive this run with autopilot":"Diese Fahrt mit Autopilot fahren","Autopilot armed \u2014 start the race on this track and the recorded inputs steer your car":"Autopilot bereit \u2014 starte das Rennen auf dieser Strecke, dann steuern die aufgezeichneten Eingaben dein Auto","Recording could not be loaded":"Aufzeichnung konnte nicht geladen werden","Autopilot off":"Autopilot aus"});
Object.assign(DE,{"Brain":"KI-Fahrer","Brain store":"KI-Speicher","Drive":"Fahren","runs":"Fahrten","no brain stored for this track":"für diese Strecke ist noch kein KI-Fahrer gespeichert","Fetching the brain\u2026":"KI-Fahrer wird geladen\u2026","Could not reach the brain store: ":"KI-Speicher nicht erreichbar: ","Brain driving":"KI-Fahrer fährt","Brain armed \u2014 start the race on this track and the network drives your car":"KI-Fahrer bereit \u2014 starte das Rennen auf dieser Strecke, dann fährt das Netz dein Auto","The brain was trained at a different car speed \u2014 set Cheats to that speed first.":"Der KI-Fahrer wurde mit anderem Tempo trainiert \u2014 setze die Cheats zuerst auf dieses Tempo.","This brain belongs to another track.":"Dieser KI-Fahrer gehört zu einer anderen Strecke.","Open the track you want to drive first.":"Öffne zuerst die Strecke, die du fahren willst.","no finished run yet":"noch keine Fahrt im Ziel","worker: live":"Worker: aktiv","worker: no network":"Worker: kein Netz","worker: no reply":"Worker: keine Antwort","no keys":"keine Tasten","no keys yet":"noch keine Tasten","finished":"im Ziel","released":"freigegeben","Brain released \u2014 the network pressed nothing, so the car is yours again; it drives again when a new race starts":"KI-Fahrer freigegeben \u2014 das Netz hat nichts gedr\u00fcckt, das Auto ist wieder deins; beim n\u00e4chsten Rennen f\u00e4hrt es wieder"});

// PolyTrack's own board has no PolyMod field, so a run that lands there is reported to the
// self-hosted API's label list (v6/polymod/mark); the admin menu reads it back per track.
function isOfficialBoardUrl(u){
try{
const abs=new URL(String(u||""),location.href);
return /^vps\.kodub\.com$/i.test(abs.hostname)||0===abs.pathname.indexOf("/pt-official/");
}catch(e){return!1}}
function reportOfficialMark(bodyText,responseText,finalUrl){
try{
if(!APIBASE||!isOfficialBoardUrl(finalUrl))return;
const f=new URLSearchParams(String(bodyText||"")),trackId=(f.get("trackId")||"").trim();
if(!trackId)return;
let id=null;
try{const d=JSON.parse(String(responseText||""));if("number"==typeof d)id=d;else if(d&&"object"==typeof d&&"number"==typeof d.uploadId)id=d.uploadId}catch(e){}
fetch(APIBASE+"/v6/polymod/mark",{method:"POST",headers:{"content-type":"text/plain"},body:JSON.stringify({trackId:trackId,id:Number.isSafeInteger(id)?id:null,nickname:(f.get("nickname")||"").trim(),frames:parseInt(f.get("frames")||"0",10)||0})}).catch((function(){}));
}catch(e){}}
// Stamp the settings a run was driven with and the PolyMod label into its leaderboard
// submission, so the server (and the admin menu) can see how it was driven and where it came from.
(function(){try{const XP=XMLHttpRequest.prototype;if(XP.__ptCheatStamp)return;XP.__ptCheatStamp=1;
const op=XP.open,se=XP.send;
// The board calls of the game go out over XHR: read the track id (and the user hash) from the
// URL here too, so the Brain tab and the replay tabs follow the track the game loaded.
XP.open=function(m,u){try{this.__ptUrl=String(u||"");this.__ptMethod=String(m||"GET").toUpperCase();const tq=/[?&]trackId=([0-9a-f]{64})/i.exec(this.__ptUrl);if(tq){const uh=/[?&]userTokenHash=([0-9a-f]{64})/i.exec(this.__ptUrl);uh&&(window.__ptUserHash=uh[1]);setCurTrack(tq[1])}}catch(e){}return op.apply(this,arguments)};
XP.send=function(b){try{
if("POST"===this.__ptMethod&&/\/leaderboard(\?|$)/.test(this.__ptUrl||"")&&"string"==typeof b){
// A run driven with slow motion gets the same +1 ms margin the Move editor adds, so the
// time sent to the board sits one frame above the run's finish frame.
if(window.__ptSlowUsed)b=b.replace(/(^|&)frames=(\d+)(?=&|$)/,function(_,p,n){return p+"frames="+(parseInt(n,10)+1)});
if(-1===b.indexOf("&speed=")){const s=cheatState();b+="&speed="+encodeURIComponent(String(s.speed))+"&grip="+encodeURIComponent(String(s.grip))}
// Every finished run that leaves through PolyMod carries this label.
if(-1===b.indexOf("&polymod="))b+="&polymod=1";
// A run the official board accepted is reported to the label list of the self-hosted API.
const x=this,bb=b;
try{x.addEventListener("load",(function onl(){
x.removeEventListener("load",onl);
try{if(4===x.readyState&&200===x.status)reportOfficialMark(bb,x.responseText,x.responseURL||x.__ptUrl)}catch(e){}
}))}catch(e){}
}
}catch(e){}return se.call(this,b)};
}catch(e){}})();

function cheatBadgeText(e){
const sp=+(e&&e.cheatSpeed)||1,gr=+(e&&e.cheatGrip)||1,parts=[];
if(sp>1.001)parts.push(sp.toFixed(2)+"\u00d7 "+tr("speed"));
if(Math.abs(gr-1)>0.001)parts.push(gr.toFixed(2)+" "+tr("grip"));
return parts.length?tr("Cheated")+": "+parts.join(", "):"";
}

// Play a leaderboard run the way it was driven: restore its grip, and its car speed when
// that differs from the value this page's physics module was built with (which needs a
// reload, so the request is parked in localStorage and resumed afterwards).
const PENDKEY="ptPendingReplay";
window.__ptSpeedAtLoad=(function(){try{return +cheat.speed||1}catch(e){return 1}})();
function replayFromEntry(en){
if(!en)return;
const sp=Math.max(1,Math.min(4,+(en.cheatSpeed)||1)),gr=Math.max(0.25,Math.min(2,+(en.cheatGrip)||1));
cheat.speed=sp;cheat.grip=gr;saveCheat();syncCheat();
try{localStorage.setItem(PENDKEY,JSON.stringify({trackId:curTrack.id,entryId:en.id,speed:sp,grip:gr,at:Date.now()}))}catch(e){}
if(Math.abs(sp-(window.__ptSpeedAtLoad||1))>0.001){try{window.location.reload();return}catch(e){}}
playPendingReplay();
}
function playPendingReplay(){
let p=null;try{p=JSON.parse(localStorage.getItem(PENDKEY)||"null")}catch(e){}
if(!p||!p.entryId||!p.trackId||Date.now()-(p.at||0)>180000){if(p){try{localStorage.removeItem(PENDKEY)}catch(e){}}return}
let tries=0;
const go=async()=>{
if("function"!=typeof window.__ptStartReplay||!document.getElementById("ui")){if(++tries<12)return setTimeout(go,1500);return}
try{
const d=await apiJsonAt(copyBase(),"recordings?version=0.6.3&ids="+encodeURIComponent(p.entryId));
const rec=d&&d[0];
if(!rec||"string"!=typeof rec.recording)throw new Error("replay not available");
try{localStorage.removeItem(PENDKEY)}catch(e){}
cheat.speed=Math.max(1,Math.min(4,+p.speed||1));cheat.grip=Math.max(0.25,Math.min(2,+p.grip||1));saveCheat();syncCheat();
await startReplay({id:p.trackId,recording:rec.recording,frames:rec.frames||0,slot:activeSlot(),kind:"official",prefix:"polytrack_v5_prod_",name:"",size:rec.frames||0},(function(s){try{console.log("[pt replay]",s)}catch(e){}}));
}catch(err){console.warn("pt pending replay:",err);try{localStorage.removeItem(PENDKEY)}catch(e){}}
};
setTimeout(go,1200);
}

// Autopilot: arm a leaderboard run in the physics worker, which then feeds that run's
// recorded controls to your car instead of the keyboard, frame for frame.
const AUTOKEY="ptPendingAuto";
function autoChip(name,frames,note){
let c=document.getElementById("pt-auto");
if(!c){c=document.createElement("div");c.id="pt-auto";c.style.cssText="position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:2147483646;display:flex;gap:8px;align-items:center;padding:6px 10px;border-radius:6px;background:rgba(17,32,82,.94);color:#fff;font:13px/1.4 inherit;box-shadow:0 6px 18px rgba(0,0,0,.45);max-width:min(92vw,560px)";document.body.appendChild(c)}
c.textContent="";
const t=document.createElement("span");
t.textContent=note||((tr("Autopilot")+": "+(name||"?")+" \u2014 ")+tr("Autopilot armed \u2014 start the race on this track and the recorded inputs steer your car")+(frames?" ("+fmtTime(frames)+")":""));
c.appendChild(t);
const b=document.createElement("button");b.type="button";b.textContent=tr("Stop");
b.style.cssText="padding:2px 8px;border:0;border-radius:3px;background:rgba(255,255,255,.16);color:#fff;font:inherit;cursor:pointer;white-space:nowrap";
b.addEventListener("click",(e=>{e.preventDefault();autoOff()}));c.appendChild(b);
}
window.__ptAutoReady=function(ok){if(!window.__ptAutoOn)return;const c=document.getElementById("pt-auto");if(c&&ok){const s=c.querySelector("span");s&&(s.textContent=tr("Autopilot")+": "+(s.textContent.split(": ")[1]||""))}};
function autoOff(){
window.__ptAutoOn=!1;window.__ptAutoRecPending=null;
try{localStorage.removeItem(AUTOKEY)}catch(e){}
try{if(window.__ptSimWorker&&window.__ptRawPost)window.__ptRawPost.call(window.__ptSimWorker,{ptAutoRec:null})}catch(e){}
const c=document.getElementById("pt-auto");if(c)c.remove();
}
async function armAutopilot(en){
if(!en)return;
const sp=Math.max(1,Math.min(4,+(en.cheatSpeed)||1)),gr=Math.max(0.25,Math.min(2,+(en.cheatGrip)||1));
cheat.speed=sp;cheat.grip=gr;saveCheat();syncCheat();
try{localStorage.setItem(AUTOKEY,JSON.stringify({entryId:en.id,trackId:curTrack.id,speed:sp,grip:gr,name:en.nickname||"",at:Date.now()}))}catch(e){}
// Car speed is baked into the physics module, so a different value needs the reload;
// the pending entry survives it and is armed again automatically.
if(Math.abs(sp-(window.__ptSpeedAtLoad||1))>0.001){try{window.location.reload();return}catch(e){}}
await armAutopilotEntry(en.id,en.nickname||"");
}
async function armAutopilotEntry(entryId,name){
try{
const d=await apiJsonAt(copyBase(),"recordings?version=0.6.3&ids="+encodeURIComponent(entryId));
const r=d&&d[0];
if(!r||"string"!=typeof r.recording)throw new Error("recording not available");
window.__ptAutoOn=!0;
if(window.__ptSimWorker&&window.__ptRawPost)window.__ptRawPost.call(window.__ptSimWorker,{ptAutoRec:r.recording});
else window.__ptAutoRecPending=r.recording;
autoChip(name,r.frames||0);
}catch(err){console.warn("pt autopilot:",err);autoChip("",0,tr("Recording could not be loaded"))}
}
function resumePendingAuto(){
let p=null;try{p=JSON.parse(localStorage.getItem(AUTOKEY)||"null")}catch(e){}
if(!p||!p.entryId||Date.now()-(p.at||0)>180000){if(p){try{localStorage.removeItem(AUTOKEY)}catch(e){}}return}
cheat.speed=Math.max(1,Math.min(4,+p.speed||1));cheat.grip=Math.max(0.25,Math.min(2,+p.grip||1));saveCheat();syncCheat();
armAutopilotEntry(p.entryId,p.name||"");
}

let ledCache={key:"",at:0,entries:null};
// The track screen names the board the game itself is reading and switches it right there. The
// list under the bar was loaded before the click, so the button only changes the board and says
// to reopen the screen; reopening is what fetches the other board through the route above.
function syncLeaderboardBoard(root){
try{
if(!BOARD_SWITCH||!root)return;
let bar=root.querySelector(".pt-boardbar");
if(!bar){
bar=document.createElement("div");bar.className="pt-boardbar";
bar.style.cssText="display:flex;align-items:center;justify-content:center;gap:8px;margin:0 10px 8px;font-size:15px;line-height:1.5;color:var(--text-color);pointer-events:auto";
const span=document.createElement("span"),btn=document.createElement("button");
btn.type="button";btn.className="pt-boardbtn";
btn.style.cssText="padding:3px 10px;border:1px solid rgba(255,255,255,.32);border-radius:4px;background:rgba(255,255,255,.14);color:inherit;font:inherit;font-size:14px;line-height:1.5;cursor:pointer;white-space:nowrap";
btn.addEventListener("click",(e=>{e.preventDefault(),e.stopPropagation(),setBoard("public"===boardSrc?"private":"public"),btn.blur()}));
bar.appendChild(span),bar.appendChild(btn);
root.insertBefore(bar,root.querySelector(".container")||null)}
const span=bar.querySelector("span"),btn=bar.querySelector("button");
span.textContent=tr("Board:")+" "+tr(copyBoard());
btn.textContent=tr("Switch to ")+tr("public"===boardSrc?"Private":"Public");
btn.title=tr("The game's leaderboard follows this switch \u2014 reopen it to load the new board, and a finished run is sent to the board it names.");
}catch(e){}}
// The car a driver raced in travels with the entry as a car style string. Writing it into the
// profile on this machine is all it takes to wear it, and the game reads the profile on load,
// so the reload is what makes the car change on screen.
function ledNote(root,text){try{const m=root&&root.querySelector(".pt-pagemsg");if(m)m.textContent=text||""}catch(e){}}
function copyVehicle(root,en,btn){
try{
const key=ownProfileKey();
if(!key)return ledNote(root,tr("No profile selected \u2014 pick a driver slot first."));
if(!en||"string"!=typeof en.carStyle||!en.carStyle)return ledNote(root,tr("That run has no car style stored."));
const p=JSON.parse(localStorage.getItem(key)||"null");
if(!p||"object"!=typeof p)return ledNote(root,tr("No profile selected \u2014 pick a driver slot first."));
p.carStyle=en.carStyle;
localStorage.setItem(key,JSON.stringify(p));
ledNote(root,tr("Copied the car of ")+(en.nickname||"?")+tr(" \u2014 reload (F5) to see it"));
if(btn){btn.textContent=tr("Copied");setTimeout((()=>{try{btn.textContent=tr("Copy vehicle")}catch(e){}}),2500)}
}catch(e){ledNote(root,tr("Copy failed: ")+((e&&e.message)||e))}}
// The game pages its board 20 rows at a time and only draws the pages next to the current one,
// so page 400 is 399 clicks. This bar takes a page number and presses the game's own arrows,
// which keeps the row numbers, the highlight and the rows themselves the game's own.
let ledJumping=0;
function ledPageNow(root){
const b=root.querySelector(".pages button.page.selected"),n=b?parseInt(b.textContent,10):1;
return Number.isFinite(n)&&n>=1?n:1}
async function jumpLedPage(root){
if(ledJumping)return;
const bar=root.querySelector(".pt-pagebar");
if(!bar)return;
const inp=bar.querySelector("input"),go=bar.querySelector(".pt-pagego");
if(!inp||!go)return;
const want=Math.max(1,Math.min(5000,parseInt(inp.value||"1",10)||1));
ledJumping=1,go.disabled=!0,go.style.opacity=".5";
try{
let step=0,ended=!1;
while(step++<6000){
const now=ledPageNow(root);
if(now===want)break;
const pages=root.querySelector(".pages");if(!pages)break;
const list=pages.querySelectorAll("button");if(!list.length)break;
const arrow=now<want?list[list.length-1]:list[0];
if(!arrow||arrow.disabled){ended=!0;break}
arrow.click();
if(0===step%8)ledNote(root,tr("to page ")+(now<want?now+1:now-1)+"\u2026");
await new Promise((r=>setTimeout(r,20)));
}
const end=ledPageNow(root);
const done=ended?tr("The board ends at page ")+end:end===want?tr("loading page ")+want+"\u2026":tr("stopped at page ")+end;
ledNote(root,done);
setTimeout((()=>{try{const m=root.querySelector(".pt-pagemsg");if(m&&m.textContent===done)m.textContent=""}catch(e){}}),4000);
}catch(e){ledNote(root,tr("Jump failed: ")+((e&&e.message)||e))}
finally{ledJumping=0,go.disabled=!1,go.style.opacity=""}}
// A row is a full 565x100 box: picture, rank, time, name and the date the run was made leave no
// free space in it, and anything laid over the row covers one of them. The actions for a row
// therefore sit in a bar of their own inside the leaderboard panel, between the list and the
// pager. The list gets shorter while the bar is open, so the bar never lies on a row. A tap on a
// row opens the bar too, because a touch screen has no hover.
let ledActsHide=0,ledActsRoot=null;
function actsBox(root){try{return(root&&root.querySelector(".container"))||null}catch(e){return null}}
function actsBar(root){
try{
let bar=root&&root.querySelector(".pt-rowacts");
if(bar)return bar;
const box=actsBox(root);
if(!box||!box.parentNode)return null;
bar=document.createElement("div");bar.id="pt-rowacts";bar.className="pt-rowacts";
bar.style.cssText="display:none;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin:2px 10px 4px;padding:4px 8px;border-radius:6px;background:rgba(17,32,82,.95);color:#fff;font:13px/1.4 inherit;max-width:100%;box-sizing:border-box;pointer-events:auto;position:relative;z-index:10";
bar.addEventListener("click",(e=>e.stopPropagation()));
bar.addEventListener("pointerdown",(e=>e.stopPropagation()));
box.parentNode.insertBefore(bar,box.nextSibling);
return bar
}catch(e){return null}}
// Give the bar its own room: the list gets shorter by the height of the bar, so no row is covered.
function actsSpace(root,open){
const bar=root&&root.querySelector(".pt-rowacts"),box=actsBox(root);
if(!bar||!box)return;
try{
if(!open){if(box.__ptBaseH)box.style.height="";return}
const base=box.__ptBaseH||(box.__ptBaseH=parseFloat(getComputedStyle(box).height)||0);
if(!base)return;
const scale=(root.getBoundingClientRect().height||0)/(parseFloat(getComputedStyle(root).height)||1)||1;
const bh=(bar.getBoundingClientRect().height||0)/scale;
if(bh)box.style.height=Math.max(60,Math.round(base-(bh+6)))+"px"
}catch(e){}}
function hideRowActs(){
clearTimeout(ledActsHide);
const bar=document.getElementById("pt-rowacts");if(bar)bar.style.display="none";
const box=ledActsRoot?actsBox(ledActsRoot):null;
if(box&&box.__ptBaseH)box.style.height=""}
function hideRowActsSoon(){
clearTimeout(ledActsHide);
ledActsHide=setTimeout(hideRowActs,350)}
function showRowActs(root,row){
const bar=actsBar(root),en=row&&row.__ptEntry;
if(!bar)return;
clearTimeout(ledActsHide);
if(!en)return hideRowActs();
ledActsRoot=root;
bar.textContent="";
// The whole menu is drawn in game units and then scaled to the screen, so a fixed px font gets
// tiny on a phone. Size the bar from the row's own font, so it stays as readable as the rows.
const rowFs=Math.max(12,Math.round(parseFloat(getComputedStyle(row).fontSize)||13));
// The menu is drawn in game units and scaled to the screen (about 0.33 on a phone, 1 on a
// desktop), so cap the on-screen font at 15px: the desktop bar stays compact while the phone
// keeps its larger game-unit size and stays readable.
let barScale=1;
try{const rr=root.getBoundingClientRect(),rh=parseFloat(getComputedStyle(root).height)||0;if(rr.height&&rh)barScale=Math.max(.2,Math.min(1,rr.height/rh))}catch(e){}
const barFs=Math.max(10,Math.min(Math.round(rowFs*0.8),Math.round(15/barScale)));
const who=document.createElement("span");
const nm=row.querySelector(".name-container .name");
who.textContent=(nm&&nm.textContent)||en.nickname||"?";
who.style.cssText="max-width:34vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:"+Math.min(Math.round(rowFs*0.85),Math.round(barFs*1.1))+"px;opacity:.85";
bar.appendChild(who);
const mk=(text,title,css,fn)=>{
const b=document.createElement("button");b.type="button";b.textContent=text;b.title=title;
b.style.cssText="flex:0 0 auto;padding:"+Math.round(barFs*0.32)+"px "+Math.round(barFs*0.55)+"px;border-radius:3px;background:none;color:#fff;font:inherit;font-size:"+barFs+"px;line-height:1.4;white-space:nowrap;cursor:pointer"+css;
b.addEventListener("click",(ev=>{ev.preventDefault();ev.stopPropagation();fn(b)}));
bar.appendChild(b);return b};
const label=cheatBadgeText(en);
if(label)mk("\u26a0 "+label,tr("Replay this run with the settings it was driven with"),";border:1px solid rgba(255,145,80,.65);background:rgba(255,122,60,.3);color:#ffc39a",(()=>replayFromEntry(en)));
// Tapping the row itself is the game's own way to pick an opponent, but the row is a small
// target on a phone, so the bar carries the same toggle as a full-size button and shows
// whether this driver is already in the race.
const sel=row.classList.contains("selected");
mk(sel?"\u2713 "+tr("Opponent"):"+ "+tr("Opponent"),tr(sel?"Remove this driver from the race":"Race against this driver as an opponent"),sel?";border:1px solid rgba(160,255,160,.7);background:rgba(90,220,120,.3);color:#dbffdb":";border:1px solid rgba(255,255,255,.38);background:rgba(255,255,255,.14);color:#fff",(b=>{row.click();const now=row.classList.contains("selected");b.textContent=(now?"\u2713 ":"+ ")+tr("Opponent");b.title=tr(now?"Remove this driver from the race":"Race against this driver as an opponent")}));
mk("\u23f5 "+tr("Autopilot"),tr("Drive this run with autopilot"),";border:1px solid rgba(120,200,255,.6);background:rgba(90,170,255,.28);color:#cfe6ff",(()=>armAutopilot(en)));
mk(tr("Copy vehicle"),tr("Copy this driver's car onto your profile"),";border:1px solid rgba(180,255,170,.55);background:rgba(120,255,140,.22);color:#d6ffd9",(b=>copyVehicle(root,en,b)));
mk("\u00d7",tr("Close"),";padding:"+Math.round(barFs*0.32)+"px "+Math.round(barFs*0.5)+"px;opacity:.75",(()=>hideRowActs()));
bar.style.display="flex";
actsSpace(root,!0)}
// A stripe on every cheated row, always visible: the left gutter of a row is empty (the picture
// starts 20px in), so an 18px band there marks the run without covering rank, time, name or date.
function markCheatRow(row,en){
try{
if(!row||!row.style)return;
const txt=en?cheatBadgeText(en):"";
let st=row.querySelector(".pt-cheatstripe");
if(!txt){if(st)st.remove();if(row.__ptShadowSet){row.style.boxShadow=row.__ptShadow||"",row.__ptShadowSet=0}row.removeAttribute("title");return}
if(!st){
st=document.createElement("span");st.className="pt-cheatstripe";st.setAttribute("aria-hidden","true");
st.style.cssText="position:absolute;left:0;top:0;bottom:0;width:18px;display:flex;align-items:center;justify-content:center;font-size:30px;line-height:1;color:#fff;background:linear-gradient(180deg,rgba(255,140,70,.96),rgba(206,56,24,.96));pointer-events:none;z-index:4;border-radius:3px 0 0 3px";
st.textContent="\u26a0";
row.appendChild(st)}
if(!row.__ptShadowSet){row.__ptShadow=row.style.boxShadow||"",row.style.boxShadow="inset 0 0 0 3px rgba(255,122,60,.7)",row.__ptShadowSet=1}
st.title=txt;row.title=txt
}catch(e){}}
function bindRowActs(root){
if(!root||root.__ptActsBound)return;
root.__ptActsBound=!0;
const pick=ev=>{
const t=ev.target;
if(t&&t.closest&&t.closest(".pt-rowacts"))return;
const row=t&&t.closest?t.closest("button.main"):null;
if(!row)return;
const c=root.querySelector(".container");
if(!c||!c.contains(row))return;
showRowActs(root,row)};
root.addEventListener("mouseover",pick);
root.addEventListener("focusin",pick);
// A touch screen sends no hover, so the tap's click picks the row too and the bar stays open.
// Only click is used: it bubbles after the row's own handler, so the game still toggles the
// opponent first and the bar's height change cannot move the row out from under the tap.
root.addEventListener("click",pick);
root.addEventListener("mouseleave",(()=>{if(!TOUCH)hideRowActsSoon()}))}
function syncPageBar(root){
try{
if(!root||!root.querySelector(".pages"))return;
let bar=root.querySelector(".pt-pagebar");
if(!bar){
bar=document.createElement("div");bar.className="pt-pagebar";
bar.style.cssText="display:flex;align-items:center;justify-content:center;gap:6px;margin:0 10px 8px;font-size:15px;line-height:1.5;color:var(--text-color);pointer-events:auto";
const lbl=document.createElement("span");lbl.textContent=tr("Page");
const inp=document.createElement("input");inp.type="number";inp.min="1";inp.step="1";inp.title=tr("Type a page number and press Jump");
inp.style.cssText="width:76px;padding:2px 4px;border:1px solid rgba(255,255,255,.32);border-radius:4px;background:rgba(255,255,255,.14);color:inherit;font:inherit;font-size:14px;line-height:1.5;text-align:center";
const go=document.createElement("button");go.type="button";go.className="pt-pagego";go.textContent=tr("Jump");
go.style.cssText="padding:3px 10px;border:1px solid rgba(255,255,255,.32);border-radius:4px;background:rgba(255,255,255,.14);color:inherit;font:inherit;font-size:14px;line-height:1.5;cursor:pointer;white-space:nowrap";
const msg=document.createElement("span");msg.className="pt-pagemsg";
msg.style.cssText="opacity:.7;font-size:13px;white-space:nowrap";
const jump=e=>{e&&(e.preventDefault(),e.stopPropagation()),jumpLedPage(root)};
go.addEventListener("click",jump);
inp.addEventListener("click",(e=>e.stopPropagation()));
inp.addEventListener("keydown",(e=>{"Enter"===e.key&&jump(e)}));
bar.addEventListener("click",(e=>e.stopPropagation()));
bar.appendChild(lbl),bar.appendChild(inp),bar.appendChild(go),bar.appendChild(msg);
root.insertBefore(bar,root.querySelector(".container")||null)}
const inp=bar.querySelector("input");
if(document.activeElement!==inp)inp.placeholder=String(ledPageNow(root));
}catch(e){}}
Object.assign(DE,{"Copy vehicle":"Fahrzeug kopieren","Copy this driver's car onto your profile":"Das Auto dieses Fahrers auf dein Profil kopieren","That run has no car style stored.":"Zu dieser Fahrt ist kein Auto gespeichert.","Copied the car of ":"Auto \u00fcbernommen von "," \u2014 reload (F5) to see it":" \u2014 lade neu (F5), um es zu sehen.","Copied":"Kopiert","Page":"Seite","Jump":"Springen","Type a page number and press Jump":"Seitennummer eingeben und Springen dr\u00fccken","to page ":"bis Seite ","loading page ":"Lade Seite ","stopped at page ":"Gestoppt auf Seite ","The board ends at page ":"Die Rangliste endet auf Seite ","Jump failed: ":"Springen fehlgeschlagen: ","Close":"Schlie\u00dfen","Opponent":"Gegner","Remove this driver from the race":"Diesen Fahrer aus dem Rennen entfernen","Race against this driver as an opponent":"Gegen diesen Fahrer als Gegner fahren"});
function annotateLeaderboard(){
try{
// Which board the badges come from is the one the header switch names, so the rows the game
// shows and the rows being matched up are the same board.
const base=copyBase();
const root=document.querySelector(".leaderboard-ui");
if(!root){hideRowActs();return}
syncLeaderboardBoard(root);
syncPageBar(root);
bindRowActs(root);
if(!base||!curTrack.id)return;
const box=root.querySelector(".container");if(!box)return;
const rows=box.querySelectorAll("button.main");if(!rows.length)return;
const key=boardSrc+"|"+curTrack.id+"|"+rows.length,now=Date.now();
// One read per view. A second read only happens when the board, the track, the page (a row that
// is not in the cache) or a new run changes the rows, or after five minutes, so an idle
// leaderboard screen stops asking the server again and again (each call costs the server's
// small daily request budget). A failed read waits a minute before it tries again.
const same=ledCache.key===key,t0=rows[0].textContent||"";
// The read covers the top 100 runs, so the game's pages 1 to 5 (20 rows each) are in it.
const pgEl=root.querySelector(".pages button.page.selected"),pg=pgEl?parseInt(pgEl.textContent,10)||0:0;
const covered=!pg||pg*20<=100;
const hit=!!(covered&&same&&ledCache.entries&&ledCache.entries.some(x=>x.nickname&&-1!==t0.indexOf(x.nickname)));
const ttl=ledCache.fail?60000:hit||!covered?300000:4000;
if(!same||now-ledCache.at>ttl){
  if(!same)ledCache={key:key,at:now,entries:null,fail:!1};else ledCache.at=now,ledCache.fail=!1;
  const k=key;
  fetch(base+"/v6/leaderboard?version=0.6.3&trackId="+encodeURIComponent(curTrack.id)+"&skip=0&amount=100&onlyVerified=false",{cache:"no-store"})
    .then(r=>{if(!r.ok)throw new Error("http "+r.status);return r.json()})
    .then(d=>{if(ledCache.key===k&&d&&d.entries)ledCache.entries=d.entries})
    .catch(()=>{if(ledCache.key===k)ledCache.fail=!0});
  if(!ledCache.entries)return}
if(!ledCache.entries)return;
for(let i=0;i<rows.length;i++){
  const row=rows[i],txt=row.textContent||"";
  // Paging or the verified-only filter can shift the rows, so fall back to the
  // nickname the row actually shows before giving up on it.
  let e=ledCache.entries[i];
  if(!e||-1===txt.indexOf(e.nickname))e=ledCache.entries.filter((x=>x.nickname&&-1!==txt.indexOf(x.nickname)))[0]||null;
  if(!e){markCheatRow(row,null);continue}
  row.__ptEntry=e;markCheatRow(row,e)}
}catch(e){}}
setInterval(annotateLeaderboard,1200);

function apiJsonAt(base,path,opt){return fetch(base+"/v6/"+path,opt).then(r=>{if(!r.ok){const e=new Error("http "+r.status);e.status=r.status;throw e}return r.json()})}
function apiJson(path,opt){return apiJsonAt(APIBASE,path,opt)}

/* ---------- place and percentage under the track screen's personal best ---------- */
// The game draws "17 000th (1.93%)" in the trophy line, but only when the board answer names the
// player's own row and the board time is not newer than the local record. Slow-motion runs carry
// the +1 ms rule on the board, and unverified runs are filtered out of the game's own request, so
// that line goes blank. The own server used to cut the token hash to 32 hex while the game sends
// the full 64 hex. This block asks the selected board for the player's own row (unverified runs
// included) and draws the place and percentage into the trophy line for both boards.
let rankCache={key:"",at:0,data:undefined};
function rankOrdinal(n){const m=n%100;return(m>=11&&m<=13)?"th":(n%10===1?"st":n%10===2?"nd":n%10===3?"rd":"th")}
function rankParts(pos,total){
const group=String(pos).replace(/\B(?=(\d{3})+(?!\d))/g," ")+rankOrdinal(pos);
const pct=pos/total*100;
const num=pct<1e-4?"0.0001":pct<10?pct.toFixed(4):pct<100?pct.toFixed(3):pct.toFixed(2);
return [group,num];
}
function paintRankBadge(){
try{
const pb=document.querySelector(".track-info-ui .personal-best");
if(!pb)return;
const rows=pb.querySelectorAll(":scope > div");
const row=rows[1];if(!row)return;
const base=copyBase(),hash=window.__ptUserHash||"";
if(!base||!curTrack.id||!hash)return;
const key=boardSrc+"|"+curTrack.id+"|"+hash,now=Date.now();
// One read per track and board, then one every five minutes. A finished run clears the cache
// right away (boardViewsChanged), so a new place shows at once without polling the server.
const ttl=rankCache.key===key&&rankCache.data?300000:60000;
if(rankCache.key!==key||now-rankCache.at>ttl){
if(rankCache.key!==key)rankCache={key:key,at:now,data:undefined};else rankCache.at=now;
fetch(base+"/v6/leaderboard?version=0.6.3&trackId="+encodeURIComponent(curTrack.id)+"&skip=0&amount=1&onlyVerified=false&userTokenHash="+encodeURIComponent(hash),{cache:"no-store"})
.then(r=>r.ok?r.json():null)
.then(d=>{if(rankCache.key!==key||!d)return;const u=d.userEntry,t=d.total;rankCache.data=u&&u.position>0&&t>0?{position:u.position,total:t}:null})
.catch(()=>{});
return;
}
const d=rankCache.data;if(!d)return;
const parts=rankParts(d.position,d.total),label=parts[0]+" ("+parts[1]+"%)";
if(row.getAttribute("data-ptrank")===label)return;
const img=row.querySelector("img");
row.textContent="";
if(img)row.appendChild(img);
row.appendChild(document.createTextNode(parts[0]));
const sp=document.createElement("span");sp.className="faded";sp.textContent=" ("+parts[1]+"%)";
row.appendChild(sp);
row.setAttribute("data-ptrank",label);
}catch(e){}
}
setInterval(paintRankBadge,700);
boardHooks.add(function(){rankCache={key:"",at:0,data:undefined}});

/* ---------- "Copy run" tab: put a leaderboard run on your own profile ---------- */
// The tab lives inside the PolyMod panel (see addTab in buildUI). It reads the chosen run's
// stored replay from /v6/recordings and submits it again with your own profile token, so your
// entry ends up with exactly that run's frames (= its time).
const COPY_PREFIX="polytrack_v5_prod_",COPY_SLOT=COPY_PREFIX+"user_slot";
Object.assign(DE,{"Copy run":"Fahrt \u00fcbernehmen","Copy a leaderboard run":"Ranglisten-Fahrt \u00fcbernehmen","Copy":"\u00dcbernehmen","Copy this run onto your profile":"Diese Fahrt auf dein Profil \u00fcbernehmen","Loads that run's stored replay into the Move editor, so you can change the inputs and the time before you submit it to the leaderboard.":"L\u00e4dt die gespeicherte Wiederholung dieser Fahrt in den Fahrt-Editor, damit du Eingaben und Zeit vor dem Senden \u00e4ndern kannst.","Reopen the leaderboard to see it.":"\u00d6ffne die Rangliste neu, um ihn zu sehen.","No leaderboard entries for this track yet.":"F\u00fcr diese Strecke gibt es noch keine Ranglisten-Eintr\u00e4ge.","Loading leaderboard\u2026":"Rangliste wird geladen\u2026","No profile selected \u2014 pick a driver slot first.":"Kein Profil gew\u00e4hlt \u2014 w\u00e4hle zuerst einen Fahrerplatz.","No track selected.":"Keine Strecke gew\u00e4hlt.","Copying ":"\u00dcbernehme ","Copied ":"\u00dcbernommen ","Copy failed: ":"\u00dcbernehmen fehlgeschlagen: "});
Object.assign(DE,{"Remove all accounts on this machine":"Alle Konten auf diesem Rechner entfernen","No accounts on this machine":"Keine Konten auf diesem Rechner"," account on this machine":" Konto auf diesem Rechner"," accounts on this machine":" Konten auf diesem Rechner","Really remove ":"Wirklich ","account":"Konto","accounts":"Konten","?":"?","Press again to remove every account from this browser.":"Noch einmal dr\u00fccken, um jedes Konto aus diesem Browser zu entfernen.","Removed ":"Entfernt: "," \u2014 reload the game (F5) to start with a fresh profile.":" \u2014 lade das Spiel neu (F5), um mit einem frischen Profil zu starten."});
function ownProfileKey(){
try{
const ok=k=>{if(!k)return!1;const p=JSON.parse(localStorage.getItem(k)||"null");return!!(p&&"object"==typeof p&&"string"==typeof p.token&&p.token)};
const at=slot=>Number.isSafeInteger(slot)&&slot>=0?COPY_PREFIX+"user_"+slot:null;
// The game only writes the slot key once there is more than one profile, so a fresh install
// has none: fall back to slot 0 (its default) and then to whatever profile is stored.
const live=at(activeSlot());if(ok(live))return live;
const zero=at(0);if(ok(zero))return zero;
for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)||"";if(/^(?:.*_)?user_\d+$/.test(k)&&ok(k))return k}
return null
}catch(e){return null}}
function ownProfile(){try{const k=ownProfileKey();return k?JSON.parse(localStorage.getItem(k)||"null"):null}catch(e){return null}}
function buildCopyTab(pane){
if(!APIBASE){pane.appendChild(el("div","pt-hint","The copy tool needs the self-hosted server (web build only)."));return}
const head=el("div","pt-row"),count=el("span","pt-count","Loading\u2026"),rfr=el("button","pt-mini","Refresh");
rfr.type="button",head.appendChild(count),head.appendChild(rfr),pane.appendChild(head);
if(BOARD_SWITCH){
const srcRow=el("div","pt-row"),srcLbl=el("span","pt-label",tr("Board:"));
srcRow.appendChild(srcLbl);
const srcBtns=[["Own server","mine"],["Official","official"]].map((([label,value])=>{const b=el("button","pt-mini",tr(label));b.type="button";b.style.marginLeft="6px";b.addEventListener("click",(ev=>{ev.preventDefault();if(copySrc===value)return;setBoard("official"===value?"public":"private"),say("",!1),paint()}));return [b,value]}));
for(const [b] of srcBtns)srcRow.appendChild(b);
pane.appendChild(srcRow);
var syncSrc=()=>{for(const [b,v] of srcBtns){const on=copySrc===v;b.style.opacity=on?"1":".55";b.style.background=on?"rgba(255,255,255,.28)":""}};
boardHooks.add(syncSrc),syncSrc()}
const list=el("div","pt-list");pane.appendChild(list);
const statusEl=el("div","pt-status","");pane.appendChild(statusEl);
pane.appendChild(el("div","pt-hint","Loads that run's stored replay into the Move editor, so you can change the inputs and the time before you submit it to the leaderboard."));
const say=(t,on)=>{statusEl.textContent=t||"",statusEl.classList.toggle("on",!!t)};
// The accounts on this machine are the profile slots the game keeps in local storage: one
// "…user_<slot>" object each (nickname + login token) plus the "…user_slot" pointer that says
// which one is active. The button below drops all of them, so the next load starts signed out.
const ACCOUNT_RE=/^(?:.*_)?user_\d+$/,ACCOUNT_SLOT_RE=/^(?:.*_)?user_slot$/;
const accountsHere=()=>{const out=[];try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)||"";if(!ACCOUNT_RE.test(k))continue;let v=null;try{v=JSON.parse(localStorage.getItem(k)||"null")}catch(e){}out.push({key:k,slot:Number((/_user_(\d+)$/.exec(k)||[])[1]),nickname:v&&"string"==typeof v.nickname?v.nickname:""})}}catch(e){}return out};
const accRow=el("div","pt-row"),accLbl=el("span","pt-count",""),wipe=el("button","pt-mini",tr("Remove all accounts on this machine"));
wipe.type="button",accRow.appendChild(accLbl),accRow.appendChild(wipe),pane.appendChild(accRow);
const paintAcc=()=>{const a=accountsHere();accLbl.textContent=a.length?a.length+tr(1===a.length?" account on this machine":" accounts on this machine"):tr("No accounts on this machine");wipe.disabled=!a.length,wipe.style.opacity=a.length?"1":".45";return a};
paintAcc();
// Destructive, so the first press only arms the button and names the count; a second press
// within a few seconds is what actually removes the keys.
let armed=0;
wipe.addEventListener("click",(ev=>{ev.preventDefault();
if(wipe.disabled)return;
const n=accountsHere().length;
if(!n)return;
if(!armed){armed=Date.now(),wipe.textContent=tr("Really remove ")+n+" "+tr(1===n?"account":"accounts")+"?",say(tr("Press again to remove every account from this browser."),!0);
setTimeout((()=>{armed&&Date.now()-armed>3800&&(armed=0,wipe.textContent=tr("Remove all accounts on this machine"),paintAcc())}),4000);return}
armed=0,wipe.textContent=tr("Remove all accounts on this machine");
let gone=0;
for(const it of accountsHere())try{localStorage.removeItem(it.key),gone++}catch(e){}
try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i)||"";ACCOUNT_SLOT_RE.test(k)&&localStorage.removeItem(k)}}catch(e){}
paintAcc();
try{tabHooks.Replays&&tabHooks.Replays()}catch(e){}
say(gone?tr("Removed ")+gone+tr(" \u2014 reload the game (F5) to start with a fresh profile."):tr("No accounts on this machine"),!0);
// The leaderboard header still names the account that was just removed, so repaint it.
try{paint()}catch(e){}
}));
const paint=async()=>{
list.textContent="";
try{
const me=ownProfile();
if(!me){count.textContent="";list.appendChild(el("div","pt-empty","No profile selected \u2014 pick a driver slot first."));return}
if(!curTrack.id){count.textContent="";list.appendChild(el("div","pt-empty","No track selected."));return}
count.textContent=tr("Loading leaderboard\u2026");
const res=await fetch(copyBase()+"/v6/leaderboard?version=0.6.3&trackId="+encodeURIComponent(curTrack.id)+"&skip=0&amount=100&onlyVerified=false",{cache:"no-store"});
if(!res.ok)throw new Error("http "+res.status);
const d=await res.json(),rows=(d&&d.entries)||[];
count.textContent=rows.length+" "+tr("runs")+" \u00b7 "+trackLabel(curTrack.id)+" \u00b7 "+(me.nickname||"")+" \u00b7 "+tr(copyBoard());
list.textContent="";
if(!rows.length){list.appendChild(el("div","pt-empty","No leaderboard entries for this track yet."));return}
for(let i=0;i<rows.length;i++){
const en=rows[i],row=el("div","pt-replay"),top=el("div","pt-rtop");
top.appendChild(el("span","pt-rname","#"+(i+1)+" "+(en.nickname||"?")));
top.appendChild(el("span","pt-rtime",fmtTime(en.frames)));
const go=el("button","pt-play","Copy");go.type="button",go.title=tr("Copy this run onto your profile");
go.addEventListener("click",(ev=>{ev.preventDefault(),ev.stopPropagation(),copyRun(en,go,say,paint)}));
top.appendChild(go);
// Admin only: remove this run from the leaderboard, same call the Admin tab makes.
// The × only exists on the self-hosted board; the official one has no admin API here.
if(adminToken&&"official"!==copySrc){
const del=el("button","pt-play","\u00d7");del.type="button",del.title=tr("Delete this record");
del.addEventListener("click",(async ev=>{ev.preventDefault(),ev.stopPropagation();
if(del.disabled)return;
del.disabled=!0,del.textContent="\u2026";
try{await apiJson("admin/delete",{method:"POST",headers:{"content-type":"text/plain"},body:JSON.stringify({token:adminToken,ids:[en.id]})});say(tr("Deleted."),!0);await paint()}
catch(err){del.disabled=!1,del.textContent="\u00d7";if(adminFail(err,say)){paint();return}say(tr("Delete failed: ")+((err&&err.message)||err),!0)}}));
top.appendChild(del)}
row.appendChild(top);
const badge=cheatBadgeText(en);
row.appendChild(el("div","pt-rmeta",badge?badge:tr("clean")));
list.appendChild(row)}
}catch(err){count.textContent="";say(tr("Copy failed: ")+((err&&err.message)||err)+((err&&err.status||"official"!==copySrc)?"":" \u2014 "+tr("The official board only answers the official game page.")),!0)}
};
tabHooks["Copy run"]=()=>{if(currentTab==="Copy run")paint()};
rfr.addEventListener("click",(ev=>{ev.preventDefault(),armed=0,wipe.textContent=tr("Remove all accounts on this machine"),paintAcc(),say("",!1),paint()}));
}

async function copyRun(en,go,say,paint){
const p=ownProfile();
if(!p)return say(tr("No profile selected \u2014 pick a driver slot first."),!0);
if(!curTrack.id)return say(tr("No track selected."),!0);
if(go){go.disabled=!0;go.textContent="\u2026"}
say(tr("Copying ")+(en.nickname||"?")+" \u2026",!0);
try{
const d=await apiJsonAt(copyBase(),"recordings?version=0.6.3&ids="+encodeURIComponent(en.id));
const rec=d&&d[0];
if(!rec||"string"!=typeof rec.recording||!rec.recording)throw new Error("recording not available");
// The car style is the driver's, not the run's: the entry is submitted under your profile, so
// it carries your paint, not the paint of the run you copied.
loadRun({trackId:curTrack.id,source:en.nickname||"?",frames:en.frames||rec.frames||0,recording:rec.recording,carStyle:p.carStyle||"",cheatSpeed:en.cheatSpeed,cheatGrip:en.cheatGrip,src:copySrc});
say(tr("Loaded ")+(en.nickname||"?")+tr(" \u2014 edit the moves, then press Submit."),!0);
try{paint&&paint()}catch(e){}
showTab("Move editor")
}catch(err){
if(go){go.disabled=!1;go.textContent=tr("Copy")}
say(tr("Copy failed: ")+((err&&err.message)||err),!0)
}
}

/* ---------- Move editor: change a copied replay's inputs before submitting ---------- */
Object.assign(DE,{"Move editor":"Fahrt-Editor","No run loaded \u2014 press Copy in the Copy run tab.":"Keine Fahrt geladen \u2014 dr\u00fccke \u00dcbernehmen im Tab \u201eFahrt \u00fcbernehmen\u201c.","Loaded ":"Geladen "," \u2014 edit the moves, then press Submit.":" \u2014 bearbeite die Bewegungen und dr\u00fccke dann Senden.","Submitting\u2026":"Wird gesendet\u2026","Submitted ":"Gesendet ","Submit failed: ":"Senden fehlgeschlagen: ","Submit to leaderboard":"An die Rangliste senden","Time":"Zeit","Set":"Setzen","Undo":"Zur\u00fccksetzen","moves":"Bewegungen","Enter a time in milliseconds.":"Zeit in Millisekunden eingeben.","Time set to ":"Zeit gesetzt auf ","Delete this toggle":"Diesen Wechsel l\u00f6schen","Drop ":"Entfernen ","Move every input 100 ms earlier":"Alle Eingaben 100 ms fr\u00fcher setzen","Move every input 100 ms later":"Alle Eingaben 100 ms sp\u00e4ter setzen","Play the inputs 1% faster":"Die Eingaben 1 % schneller abspielen","Play the inputs 1% slower":"Die Eingaben 1 % langsamer abspielen","Faster 1%":"1 % schneller","Slower 1%":"1 % langsamer","Simulate":"Simulieren","Simulating\u2026":"Wird simuliert\u2026","Simulated ":"Simuliert ","Simulation failed: ":"Simulation fehlgeschlagen: ","The edited run did not reach the finish.":"Die bearbeitete Fahrt erreicht das Ziel nicht.","Load this run's track first \u2014 the simulation runs on the track the game has loaded.":"Lade zuerst die Strecke dieser Fahrt \u2014 die Simulation l\u00e4uft auf der geladenen Strecke.","Run the edited moves through the game physics and use the resulting time":"Die bearbeiteten Eingaben durch die Spielphysik laufen lassen und die Zeit \u00fcbernehmen","the time now matches these moves.":"die Zeit passt jetzt zu diesen Eingaben.","Simulate replays your moves on the physics the game is running now, so the time matches a run driven with the same Car speed and grip.":"Simulieren spielt deine Eingaben mit der aktuell laufenden Physik ab, die Zeit passt also zu einer Fahrt mit gleichem Tempo und Grip.","A copied replay is a list of key toggles: each row flips a key at that frame and holds it until the next row for the same key. Delete a row to drop that toggle, or drop a whole key. Time is what the leaderboard stores; the game simulates the run from these inputs, so a replay whose inputs no longer fit the time will not line up when it is watched.":"Eine kopierte Wiederholung ist eine Liste von Tastenwechseln: Jede Zeile schaltet eine Taste in diesem Frame um und hält sie bis zur nächsten Zeile derselben Taste. Lösche eine Zeile, um diesen Wechsel zu entfernen, oder entferne eine ganze Taste. Die Zeit ist das, was die Rangliste speichert; das Spiel simuliert die Fahrt aus diesen Eingaben, daher passt eine Wiederholung mit geänderten Eingaben nicht mehr zur Zeit."});
const MOVE_KEYS=["up","right","down","left","reset"];
let moveRun=null;
function moveCodec(){try{return n(1754).A||null}catch(e){return null}}
// The game stores a run as five toggle-frame lists (up/right/down/left/reset): a key flips at
// each stored frame and holds until that key's next entry. Read them straight from the file.
function readRunLists(recording){
const B=n(6551),P=n(3075).Ay;
const packed=B.D(recording);if(!packed)throw new Error("invalid recording data");
const inf=new P.Inflate();inf.push(packed,!0);
const raw=inf.result;if(inf.err||!(raw instanceof Uint8Array))throw new Error("invalid recording data");
const lists={};let at=0;
for(const k of MOVE_KEYS){
if(raw.length<at+3)throw new Error("invalid recording data");
const len=raw[at]|(raw[at+1]<<8)|(raw[at+2]<<16);at+=3;
if(raw.length<at+3*len)throw new Error("invalid recording data");
const arr=[];
for(let j=0;j<len;j++){const d=raw[at+3*j]|(raw[at+3*j+1]<<8)|(raw[at+3*j+2]<<16);arr.push(j?arr[j-1]+d:d)}
at+=3*len,lists[k]=arr}
return lists}
function decodeMoves(recording){
const L=readRunLists(recording),events=[];
for(const k of MOVE_KEYS){const arr=L[k]||[];for(let j=0;j<arr.length;j++)events.push({f:arr[j],k:k,on:0===j%2})}
return events.sort(((a,b)=>a.f-b.f))}
function encodeMoves(events){
const A=moveCodec();if(!A)throw new Error("replay codec not found");
const lists={up:[],right:[],down:[],left:[],reset:[]};
const sorted=events.slice().sort(((a,b)=>a.f-b.f));
for(const ev of sorted){const L=lists[ev.k];if(!L)continue;
const f=Math.max(0,Math.min(5999999,Math.round(ev.f)));
// Two toggles of the same key on the same frame cancel out.
if(L.length&&L[L.length-1]===f)L.pop();else if(!L.length||L[L.length-1]<f)L.push(f)}
const out=new A(lists).serialize();
if("string"!=typeof out||!out)throw new Error("serialize failed");
return out}
// Where the next submit goes. A loaded run seeds it from the board it came from, and the Move
// editor's selector can change it.
let submitSrc="mine";
function loadRun(run){
const frames=Math.max(1,Math.floor(Number(run.frames)||1));
const events=decodeMoves(run.recording);
moveRun={trackId:run.trackId,source:run.source,frames:frames,baseFrames:frames,recording:run.recording,carStyle:run.carStyle||"",cheatSpeed:run.cheatSpeed,cheatGrip:run.cheatGrip,src:run.src||"mine",events:events};
submitSrc="official"===moveRun.src?"official":"mine";
return moveRun}
window.__ptMoveProbe=()=>moveRun?{trackId:moveRun.trackId,frames:moveRun.frames,events:moveRun.events.length,redecoded:decodeMoves(encodeMoves(moveRun.events)).length,source:moveRun.source,head:moveRun.events.slice(0,3).map((e=>e.f))}:null;
// The Move editor's Import runs the same path as the field, for a copied run and for a debug probe.
window.__ptLoadRunText=text=>loadRunText(text);
// Rebuild the event list from the toggle lists, using the encoder's own rules (sorted per
// key, two toggles on one frame cancel), so a moved frame cannot desync rows from the file.
function normalizeMoves(){
const lists={};
for(const k of MOVE_KEYS)lists[k]=[];
for(const ev of moveRun.events.slice().sort(((a,b)=>a.f-b.f))){
const L=lists[ev.k];if(!L)continue;
const f=Math.max(0,Math.min(5999999,Math.round(ev.f)));
if(L.length&&L[L.length-1]===f)L.pop();else L.push(f)}
const out=[];
for(const k of MOVE_KEYS){const L=lists[k];for(let i=0;i<L.length;i++)out.push({f:L[i],k:k,on:0===i%2})}
moveRun.events=out.sort(((a,b)=>a.f-b.f))}
const SIM_VERIFY=1,SIM_VERIFY_RESULT=8;
async function trackTextFor(id){
if(OFFICIAL[id]){const res=await fetch(OFFICIAL[id].url);if(!res.ok)throw new Error("track file not found");return await res.text()}
if(trackUrls[id]){try{const res=await fetch(trackUrls[id]);if(res.ok)return await res.text()}catch(e){}}
const pfx="polytrack_v5_prod_track_";
for(const k of Object.keys(localStorage)){
if(0!==k.indexOf(pfx))continue;
try{const v=JSON.parse(localStorage.getItem(k)||"null");if(!v||"string"!=typeof v.data)continue;
const parsed=n(9117).A.fromExportString(v.data);
if(parsed&&parsed.trackData&&"function"==typeof parsed.trackData.getId&&parsed.trackData.getId()===id)return v.data}catch(e){}}
// A shipped community track that was never opened in this browser has no local copy yet. Its
// file is served by the build the game came from, so download it by id: a run copied from a
// board can then be simulated and optimized on any shipped track, not only the played ones.
const com=COMMUNITY[id];
if(com&&com.url){
try{const res=await fetch(com.url);if(res.ok)return await res.text()}catch(e){}
}
throw new Error(tr("No track file for this track \u2014 open it once in the game, or check that its file is still served."))}
// Posts the game's own Verify message to the simulation worker and resolves its reply,
// which carries the frame the car finished on.
// The simulation worker's physics world is built from the track the game has loaded, so a
// run can only be timed while its own track is the loaded one - which is what the copy list
// always shows.
// The game's own worker is used where it reports the frame a run finished on (the
// self-hosted build ships one that does); the extension hands over a worker built from the
// page's script, patched to report it too, so Simulate can time edited moves either way.
async function verifyWorker(){
if("function"!=typeof window.__ptVerifyWorkerFor)return window.__ptSimWorker;
try{return (await window.__ptVerifyWorkerFor())||window.__ptSimWorker}catch(e){return window.__ptSimWorker}}
// The worker builds its physics world from the track data in the message, not from the track
// the game has loaded, so any track whose file can be read can be timed.
// Reading a track and building its terrain vertices costs about as much as a whole
// simulation, and the optimizer runs hundreds of them on one track, so both are kept.
const simTrackCache=Object.create(null);
async function simTrack(trackId){
if(simTrackCache[trackId])return simTrackCache[trackId];
const text=await trackTextFor(trackId);
const parsed=n(9117).A.fromExportString(text),track=parsed&&parsed.trackData;
if(!track)throw new Error("could not parse track");
const mv=n(6421).A.createMountainVertices(track.getBounds());
const gates=trackGates(track);
return simTrackCache[trackId]={save:track.toSaveString(),mv:mv,gates:gates}}
async function postVerify(trackId,recording,targetFrames,carId,worker){
const td=await simTrack(trackId);
const w=worker||await verifyWorker();if(!w||"function"!=typeof w.postMessage)throw new Error("simulation worker not ready");
const save=td.save,mv=td.mv,id=carId||3000+Math.floor(900*Math.random());
return new Promise((function(resolve,reject){
const to=setTimeout((function(){w.removeEventListener("message",on),reject(new Error("simulation timed out"))}),6e4);
function on(ev){const d=ev&&ev.data;if(!d||d.messageType!==SIM_VERIFY_RESULT||d.carId!==id)return;
clearTimeout(to),w.removeEventListener("message",on),resolve(d)}
w.addEventListener("message",on);
w.postMessage({messageType:SIM_VERIFY,mountainVertices:mv.vertices,mountainOffset:{x:mv.offset.x,y:mv.offset.y,z:mv.offset.z},trackData:save,carId:id,carRecording:recording,targetFrames:targetFrames})}))}
// The game clock is 1000 frames a second, so this is 0.001 s: a run stored at exactly the frame
// the physics finished on can be rejected when the server's replay lands a frame later, so every
// time the mod writes into a run sits this much above the frame it measured.
const TIME_MARGIN=1;
// Runs the edited inputs through the game's own physics in the simulation worker and
// returns the frame the car actually finished on. That frame is what the time should be.
async function simulateMoves(){
if(!moveRun)throw new Error("no run loaded");

const recording=encodeMoves(moveRun.events);
const targetFrames=Math.max(180000,Math.floor(1.5*moveRun.frames)||0);
const res=await postVerify(moveRun.trackId,recording,targetFrames);
if(!res.finished||"number"!=typeof res.frames||res.frames>=targetFrames)
throw new Error(tr("The edited run did not reach the finish."));
// The worker counts the step the car crossed the line in; the game clock (and the
// leaderboard) store the frame the physics finished on, one below that count.
return Math.max(1,Math.round(res.frames)-1)}

/* ---------- Optimize: pull a track's best run, then tune its moves one by one ---------- */
Object.assign(DE,{"Optimize":"Optimieren","Track":"Strecke","Goal (s)":"Ziel (s)","Start":"Start","Stop":"Stopp","best":"Bestzeit","goal":"Ziel","improvements":"Verbesserungen","simulations":"Simulationen","runs/min":"Fahrten/min","The optimizer is still running \u2014 press Stop first.":"Der Optimierer l\u00e4uft noch \u2014 dr\u00fccke zuerst Stopp.","Own server":"Eigener Server","Official":"Offiziell","Select a track first.":"W\u00e4hle zuerst eine Strecke.","No track file for this track \u2014 open it once in the game, or check that its file is still served.":"Keine Streckendatei f\u00fcr diese Strecke \u2014 \u00f6ffne sie einmal im Spiel, oder pr\u00fcfe, ob ihre Datei noch ausgeliefert wird.","Goal must be above 0 seconds.":"Das Ziel muss \u00fcber 0 Sekunden liegen.","Loading the best run\u2026":"Beste Fahrt wird geladen\u2026","Optimizing\u2026":"Wird optimiert\u2026","Optimization failed: ":"Optimierung fehlgeschlagen: ","Goal reached \u2014 ":"Ziel erreicht \u2014 ","Stopped at ":"Gestoppt bei ","Search finished \u2014 stopped at ":"Suche beendet \u2014 gestoppt bei ","Time limit reached \u2014 stopped at ":"Zeitlimit erreicht \u2014 gestoppt bei ","Time limit (min)":"Zeitlimit (min)","no limit":"kein Limit","The time limit must be 0 or more minutes.":"Das Zeitlimit muss 0 oder mehr Minuten sein.","No simulation worker yet \u2014 start a race once, then the game has a physics worker.":"Noch kein Simulations-Worker \u2014 starte einmal ein Rennen, dann hat das Spiel einen Physik-Worker.","This run does not reproduce with the physics the game is running now. Reset the car speed and grip in the Cheats tab and try again.":"Diese Fahrt l\u00e4sst sich mit der aktuell laufenden Physik nicht nachfahren. Setze Autogeschwindigkeit und Grip im Cheats-Tab zur\u00fcck und versuche es erneut.","The optimizer loads the fastest run of the selected board, then moves one input toggle at a time and simulates the run: a change that makes it faster is kept, one that makes it slower or stops it finishing is undone. It stops at the goal or the time limit, when you press Stop, or after it has run through every stage, and leaves the result in the Move editor.":"Der Optimierer l\u00e4dt die schnellste Fahrt der gew\u00e4hlten Rangliste, verschiebt dann einen Eingabe-Wechsel nach dem anderen und simuliert die Fahrt: was schneller macht, bleibt, was langsamer macht oder das Ziel verfehlt, wird zur\u00fcckgenommen. Er stoppt beim Ziel oder Zeitlimit, bei Stopp oder wenn er jede Etappe durchgelaufen ist, und l\u00e4sst das Ergebnis im Fahrt-Editor."});
Object.assign(DE,{"TAS \u2014 checkpoint by checkpoint":"TAS \u2014 Checkpoint f\u00fcr Checkpoint","stored as ":"gespeichert als "," (+0.001 s slack)":" (+0,001 s Puffer)","Simulate and the optimizer store a time 0.001 s slower than they measure, so the server's replay cannot come out faster than the run.":"Simulieren und der Optimierer speichern die Zeit 0,001 s langsamer als gemessen, damit die Pr\u00fcfung des Servers nicht schneller ausf\u00e4llt als die Fahrt.","Finish":"Ziel","The tuned run no longer reaches the finish \u2014 stopped at ":"Die optimierte Fahrt erreicht das Ziel nicht mehr \u2014 gestoppt bei ","Checkpoint by checkpoint: the run is tuned in stages \u2014 first only the inputs up to the first checkpoint, then from that result the inputs up to the second, and so on, with the finish as the last stage. A stage is scored by the frame its checkpoint is reached on, so it can tune moves that make the rest of the run slower.":"Checkpoint f\u00fcr Checkpoint: die Fahrt wird in Etappen optimiert \u2014 erst nur die Eingaben bis zum ersten Checkpoint, dann von diesem Ergebnis aus die bis zum zweiten, und so weiter, mit dem Ziel als letzter Etappe. Eine Etappe wird nach dem Frame bewertet, in dem ihr Checkpoint erreicht wird, also darf sie auch Bewegungen behalten, die den Rest der Fahrt langsamer machen."});
Object.assign(DE,{"Keep equal times":"Gleiche Zeiten behalten","Keep equal times: a change that finishes on exactly the same frame as the run it was tried on is kept instead of undone, so the search can walk sideways at the same time and look for a faster run from there. It simulates more and takes longer.":"Gleiche Zeiten behalten: eine \u00c4nderung, die genau auf demselben Frame endet wie die Fahrt, an der sie getestet wurde, bleibt erhalten statt zur\u00fcckgenommen \u2014 so kann die Suche seitw\u00e4rts auf gleicher Zeit weiterlaufen und von dort eine schnellere Fahrt finden. Sie simuliert dann mehr und braucht l\u00e4nger."});
Object.assign(DE,{"tested":"getestet","ETA":"Rest","ETA (this pass)":"Rest (dieser Durchlauf)","Next checkpoint":"N\u00e4chster Checkpoint","Skip the rest of this stage and start the next checkpoint.":"Den Rest dieser Etappe \u00fcberspringen und mit dem n\u00e4chsten Checkpoint beginnen.","step":"Schritt","pass":"Durchlauf","moves left":"Bewegungen \u00fcbrig","measuring\u2026":"wird gemessen\u2026","skipping\u2026":"wird \u00fcbersprungen\u2026"});
// Moving a toggle changes the whole trajectory, so every try is a full simulation. The steps
// grow only once a size stops finding anything: 1 frame first, as asked, then coarser sizes
// so a goal far away is still reachable. 12 rounds per size stops a pair of toggles from
// trading the same frames back and forth for ever.
const OPT_STEPS=[1,2,5,10,25,50,100];
// How many kept moves a branch may collect before it is undone (see the branch helpers).
const OPT_OPEN_MAX=8;
/* ---------- AI pass: a small neural network trained on the search's own results ---------- */
Object.assign(DE,{"2.":"2.","Copy tools unlocked.":"Kopier-Werkzeuge freigeschaltet.","Search":"Suche","Algorithm":"Algorithmus","AI":"KI","AI + Algorithm":"KI + Algorithmus",
"The AI pass keeps the algorithm's rules \u2014 every candidate is simulated on the real physics and only a faster run is kept \u2014 but a small neural network, trained online from every simulation in this search, chooses which moves to try and also proposes moves the one-toggle-at-a-time search cannot make: a whole key's toggles moved together, one toggle reversed, a toggle added, or a toggle deleted. Algorithm uses only the original search; AI + Algorithm runs the original passes first, then the AI passes.":"Der KI-Durchlauf beh\u00e4lt die Regeln des Algorithmus \u2014 jeder Kandidat wird mit der echten Physik simuliert, und nur eine schnellere Fahrt wird behalten \u2014 aber ein kleines neuronales Netz, das online aus jeder Simulation dieser Suche lernt, w\u00e4hlt die Z\u00fcge aus und schl\u00e4gt zus\u00e4tzlich Z\u00fcge vor, die die Suche nach einem Schalter nicht machen kann: alle Schalter einer Taste gemeinsam verschoben, ein einzelner Schalter umgedreht, ein Schalter eingef\u00fcgt oder ein Schalter gel\u00f6scht. Algorithmus nutzt nur die urspr\u00fcngliche Suche; KI + Algorithmus l\u00e4sst zuerst die urspr\u00fcnglichen Durchl\u00e4ufe laufen, dann die KI-Durchl\u00e4ufe."});
// The AI pass runs under the algorithm's rule - every candidate is simulated on the real physics
// and only a run that is really faster is kept - but a small neural network chooses the
// candidates. It is trained online with plain SGD on the outcome of every simulation in this
// search, so it learns this track and this run while the search goes. It also proposes moves the
// one-toggle-at-a-time search never makes: a whole group of one key's toggles moved together, or
// a single toggle reversed.
// 18 move features, then 8 that describe the track under the move and the keys held there.
const AI_IN=26,AI_HID=12;
// The offsets the AI may shift a move by. A bandit over these ranges decides which sizes are
// worth trying and a fresh offset is drawn inside the chosen range, so a shift is 1, 3, 7, 13,
// 47 ... whatever the search has found pays, instead of a fixed 1/5/25/100 ms ladder.
const AI_MAGS=[[1,3],[4,8],[9,16],[17,32],[33,64],[65,128],[129,320]];
// What the AI knows about the track. The game's own part list carries the checkpoint gates in lap
// order, so once the track the search simulates on has been parsed the network can be told where a
// move happens: how far round the lap it is, which way the track runs there, how sharp the corner
// ahead is and how much of this checkpoint segment is left. A move also gets the keys held at its
// frame - the Debug tab's Inputs line - so the net can tell braking from steering. Without a
// parsed track the track features stay 0 and the AI ranks exactly as before.
function trackGates(td){
const out=[];
if(!td||"function"!=typeof td.forEachPart)return out;
try{td.forEachPart((function(x,y,z,idx,rot,axis,color,order){null==order||out.push({order:Number(order),x:Number(x),z:Number(z)})}))}catch(e){return []}
out.sort((function(a,b){return a.order-b.order}));
return out}
function trackModel(gates){
const pts=[];
for(const g of gates||[])if(g&&isFinite(g.x)&&isFinite(g.z))pts.push([+g.x,+g.z]);
if(pts.length<2)return null;
const segs=[];
let total=0;
for(let i=0;i<pts.length;i++){
const a=pts[i],b=pts[(i+1)%pts.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.sqrt(dx*dx+dz*dz);
segs.push({len:len,dx:len?dx/len:0,dz:len?dz/len:0,at:total}),total+=len}
if(!(total>0))return null;
let corners=0;
for(let i=0;i<segs.length;i++){
const s=segs[i],n=segs[(i+1)%segs.length],cross=s.dx*n.dz-s.dz*n.dx,dot=s.dx*n.dx+s.dz*n.dz;
s.turn=Math.atan2(cross,dot),Math.abs(s.turn)>Math.PI/6&&corners++}
return {segs:segs,total:total,corners:corners,gates:pts.length}}
// Where a frame sits on that lap: the measured checkpoint frames say which gate segment the car is
// in, and the frame's share of that segment says how far into it - the same place and heading the
// Debug tab prints for the car, without another simulation.
function trackAt(model,cps,frame){
if(!model||!cps||!cps.length)return null;
const segs=model.segs,n=segs.length,f=Math.max(0,+frame||0);
let idx=n-1,f0=+cps[cps.length-1].frame||0,f1=0;
for(let i=0;i<cps.length;i++){
if(f<=+cps[i].frame){idx=Math.max(0,i-1),f0=idx?+cps[idx].frame||0:0,f1=+cps[i].frame||0;break}}
const seg=segs[idx]||segs[0];
if(!seg)return null;
const t=Math.min(1,Math.max(0,(f-f0)/Math.max(1,f1-f0)));
return {progress:Math.min(1,(seg.at+t*seg.len)/model.total),corner:Math.max(-1,Math.min(1,(seg.turn||0)/(Math.PI/2))),dx:seg.dx,dz:seg.dz,left:Math.max(0,1-t)}}
function heldTable(ev){
const table=Object.create(null);
for(const e of ev)(table[e.k]=table[e.k]||[]).push([e.f,!!e.on]);
const keys=Object.keys(table);
for(const k of keys)table[k].sort((function(a,b){return a[0]-b[0]}));
return table}
function heldAt(table,k,f){
const rows=table&&table[k];
if(!rows||!rows.length)return !1;
let lo=0,hi=rows.length;
while(lo<hi){const mid=(lo+hi)>>1;rows[mid][0]<=f?lo=mid+1:hi=mid}
return lo?rows[lo-1][1]:!1}
// The eight track/key inputs, sampled once and kept for the Debug tab's "AI inputs" row. aiFeat
// fills it for every candidate it scores, and a search stage fills it at its own frontier, so an
// algorithm-only run shows the values too. Without a track model the first five read 0 - that is
// exactly what the network gets.
const aiLiveBuf=new Float32Array(9);
let aiLiveHit=0;
function aiLiveSet(frame,place,held){
if(place){aiLiveBuf[0]=place.progress,aiLiveBuf[1]=place.corner,aiLiveBuf[2]=place.dx,aiLiveBuf[3]=place.dz,aiLiveBuf[4]=place.left}
else aiLiveBuf[0]=aiLiveBuf[1]=aiLiveBuf[2]=aiLiveBuf[3]=aiLiveBuf[4]=0;
const up=heldAt(held,"up",frame),down=heldAt(held,"down",frame),right=heldAt(held,"right",frame),left=heldAt(held,"left",frame);
aiLiveBuf[5]=up&&!down?1:down&&!up?-1:0;
aiLiveBuf[6]=(right?1:0)-(left?1:0);
aiLiveBuf[7]=((up?1:0)+(down?1:0)+(right?1:0)+(left?1:0))/4;
aiLiveBuf[8]=frame,aiLiveHit++;
return aiLiveBuf}
function aiLiveText(){
if(!aiLiveHit)return tr("no optimize run");
const v=aiLiveBuf,s=(n)=>n.toFixed(2);
return "p "+s(v[0])+" \u00b7 c "+s(v[1])+" \u00b7 dx "+s(v[2])+" dz "+s(v[3])+" \u00b7 left "+s(v[4])+" \u00b7 thr "+(v[5]>0?"+1":v[5]<0?"-1":"0")+" st "+(v[6]>0?"+1":v[6]<0?"-1":"0")+" \u00b7 held "+Math.round(v[7]*4)+"/4 @ "+Math.round(v[8])}
function aiNet(){
const rnd=()=>(Math.random()*2-1)*.3;
const n={w1:new Float32Array(AI_IN*AI_HID),b1:new Float32Array(AI_HID),w2:new Float32Array(AI_HID),b2:0,
mw1:new Float32Array(AI_IN*AI_HID),mb1:new Float32Array(AI_HID),mw2:new Float32Array(AI_HID),mb2:0,
lr:.012,samples:0,loss:0,buf:[]};
for(let i=0;i<n.w1.length;i++)n.w1[i]=rnd();
for(let i=0;i<n.b1.length;i++)n.b1[i]=rnd();
for(let i=0;i<n.w2.length;i++)n.w2[i]=rnd();
return n}
function aiFwd(net,x,hid){
let y=net.b2;
for(let h=0;h<AI_HID;h++){
let s=net.b1[h];
for(let i=0;i<AI_IN;i++)s+=net.w1[i*AI_HID+h]*x[i];
const t=Math.tanh(s);
hid[h]=t,y+=net.w2[h]*t}
return y}
// One SGD step with momentum. The network has 205 weights, so this costs a few thousand
// multiplies - nothing next to a simulation.
function aiSgd(net,x,y,hid){
const err=aiFwd(net,x,hid)-y,lr=net.lr,g2=2*err;
net.loss=net.loss?net.loss*.98+err*err*.02:err*err;
// A clipped gain is a rare, large target and momentum will happily run away on it, so every
// weight is kept in a range where the tanh layer still separates candidates.
const lim=(w)=>w>6?6:w<-6?-6:w;
net.mb2=.9*net.mb2-lr*g2,net.b2=lim(net.b2+net.mb2);
for(let h=0;h<AI_HID;h++){
const w2=net.w2[h],g=g2*hid[h];
net.mw2[h]=.9*net.mw2[h]-lr*g,net.w2[h]=lim(net.w2[h]+net.mw2[h]);
const gh=g2*w2*(1-hid[h]*hid[h]);
net.mb1[h]=.9*net.mb1[h]-lr*gh,net.b1[h]=lim(net.b1[h]+net.mb1[h]);
for(let i=0;i<AI_IN;i++){
const at=i*AI_HID+h,gi=gh*x[i];
net.mw1[at]=.9*net.mw1[at]-lr*gi,net.w1[at]=lim(net.w1[at]+net.mw1[at])}}}
function aiLearn(net,x,y,hid){
const buf=net.buf;
buf.push({x:x,y:y}),buf.length>512&&buf.shift(),net.samples++;
aiSgd(net,x,y,hid);
for(let i=0;i<3&&buf.length>1;i++){const s=buf[Math.floor(Math.random()*buf.length)];aiSgd(net,s.x,s.y,hid)}}
// What a candidate move looks like to the network: which key it touches, how many toggles move,
// where in the run it sits, how much room the stage still has and what the search has found so
// far. Every feature is roughly -1..1, so one learning rate works for all of them.
function aiFeat(p,stage,token){
const x=new Float32Array(AI_IN),k=MOVE_KEYS.indexOf(p.key);
k>=0&&(x[k]=1);
x[5]=Math.min(1,Math.log(1+p.n)/3);
x[6]=p.dir;
x[7]=Math.min(1,Math.log(1+p.step)/Math.log(321));
x[8]=Math.min(1,p.meanF/Math.max(1,stage.frame));
x[9]=Math.min(1,p.span/Math.max(1,stage.frame)*4);
x[10]=p.on?1:-1;
x[11]=Math.min(1,p.dense/8);
x[12]=Math.min(1,(stage.index||0)/4);
x[13]=Math.max(-1,Math.min(1,(stage.frame-token.best)/Math.max(1,stage.frame)));
x[14]=Math.min(1,token.log.length/10);
x[15]=1;
// A toggle that is added or deleted changes the list of moves itself, so it gets its own flags.
x[16]=3===p.kind?1:0;
x[17]=4===p.kind?1:0;
// Where on the track the move sits (from the gates the parsed track carries) and the keys held at
// that frame (the Debug tab's Inputs line and "held" count). Both come out of aiLiveSet, the same
// buffer the Debug tab prints, so the row shows the values the network is scored with.
const live=aiLiveSet(p.meanF,trackAt(token&&token.trackModel,token&&token.cp,p.meanF),token&&token.aiHeld);
for(let i=0;i<8;i++)x[18+i]=live[i];
return x}
// The outcome in frames, normalised so the size of a step does not decide its target: a 1 ms move
// that saves 4 frames and a 100 ms move that saves 40 score the same. A move that is slower,
// crashes or misses the stage scores below zero, so the network learns what to avoid too.
function aiTarget(stage,f){
if(!f||f>=stage.frame)return-1;
return Math.min(4,(stage.frame-f)/Math.max(50,stage.frame*.002))}
// Candidate moves for one round. Single toggles are what the algorithm tries; the groups and the
// reversals are the moves it cannot reach, which is where the AI pass can find something new.
function aiProps(ev,delta,stage){
const out=[],seen=Object.create(null),within=[];
for(let i=0;i<ev.length;i++)ev[i].f<=stage.frame&&within.push(i);
const push=(p)=>{
const sig=p.edits.map((e=>e.i+":"+(null==e.f?"-":e.f)+":"+(null==e.on?"-":(e.on?1:0)))).join(",")+"|"+(p.rm?p.rm.join(","):"")+"|"+(p.add?p.add.k+":"+p.add.f+":"+(p.add.on?1:0):"");
seen[sig]||(seen[sig]=1,p.sig=sig,out.push(p))};
// The state a key holds at a frame, from the toggles that come before it.
const stateAt=(k,f)=>{
let on=!1,at=-1;
for(const e of ev)if(e.k===k&&e.f<=f&&e.f>=at)at=e.f,on=!!e.on;
return on};
const hasAt=(k,f)=>{
for(const e of ev)if(e.k===k&&e.f===f)return!0;
return!1};
for(const i of within){
const e=ev[i];
for(const d of [-1,1]){
const f=e.f+d*delta;
f>=0&&f<=stage.frame&&push({kind:0,key:e.k,dir:d,step:delta,n:1,on:!!e.on,edits:[{i:i,f:f}],meanF:f,span:0,dense:0})}}
const byKey=Object.create(null);
for(const i of within){const e=ev[i];(byKey[e.k]=byKey[e.k]||[]).push(i)}
for(const k in byKey){
const list=byKey[k];
for(const win of [2,3,6])
for(let a=0;a+win<=list.length;a+=win){
const ids=list.slice(a,a+win),first=ev[ids[0]].f,last=ev[ids[ids.length-1]].f;
for(const d of [-1,1]){
const edits=[];
let ok=!0;
for(const i of ids){const f=ev[i].f+d*delta;if(f<0||f>stage.frame){ok=!1;break}edits.push({i:i,f:f})}
ok&&push({kind:1,key:k,dir:d,step:delta,n:ids.length,on:!!ev[ids[0]].on,edits:edits,meanF:(first+last)/2,span:last-first,dense:ids.length})}}}
for(const i of within){
if(Math.random()>.5)continue;
const e=ev[i];
push({kind:2,key:e.k,dir:0,step:delta,n:1,on:!!e.on,edits:[{i:i,on:!e.on}],meanF:e.f,span:0,dense:0})}
// A toggle inserted at a frame, around every existing toggle of that key and in the middle of
// its longer gaps. The new toggle takes the opposite state, so it is a tap or a release.
for(const k of MOVE_KEYS){
const own=[];
for(const i of within)ev[i].k===k&&own.push(ev[i]);
const spots=[];
for(const e of own)spots.push(e.f-delta,e.f+delta);
for(let i=1;i<own.length;i++){const a=own[i-1].f,b=own[i].f;b-a>2*delta&&spots.push(Math.round((a+b)/2))}
for(const f of spots){
if(f<0||f>stage.frame||hasAt(k,f))continue;
const on=!stateAt(k,f);
push({kind:3,key:k,dir:0,step:delta,n:1,on:on,edits:[],add:{f:f,k:k,on:on},meanF:f,span:0,dense:0})}}
// A toggle deleted outright.
for(const i of within){
const e=ev[i];
push({kind:4,key:e.k,dir:0,step:delta,n:1,on:!!e.on,edits:[],rm:[i],meanF:e.f,span:0,dense:0})}
return out}
let optMode="ai";
try{const v=localStorage.getItem("ptOptMode");"algo"!==v&&"ai"!==v&&"both"!==v||(optMode=v)}catch(e){}
// Ties: keep a candidate that finishes on exactly the same frame as the run it was tried on,
// so the search can walk sideways and look for a faster run from that other shape.
let optKeepTies=!1;
try{optKeepTies="1"===localStorage.getItem("ptOptKeepTies")}catch(e){}
// How long a search may run, in minutes. 0 means no limit, which is what an empty field means.
let optLimitMin=0;
try{const v=Number(localStorage.getItem("ptOptLimitMin"));optLimitMin=isFinite(v)&&v>0?v:0}catch(e){}
// How many kept moves a branch may collect before it is undone (see the branch helpers in
// optimizeRun). 8 is the length that pays for itself; a longer branch is worth it on a run whose
// second half is fragile, and it is set in the panel under a slider marked advanced.
// How many runs the search keeps after each checkpoint (the beam width). Read when a search
// starts, because it decides the shape of the whole search.
let optBeam=2;
try{const v=Math.round(Number(localStorage.getItem("ptOptBeam")));optBeam=isFinite(v)&&v>=1&&v<=8?v:2}catch(e){}
// TAS only: a checkpoint stage keeps every move that crosses its checkpoint sooner, even when
// the run it leaves no longer reaches the finish. Off by default; the panel says why it is not
// recommended.
let optTasFast=!1;
try{optTasFast="1"===localStorage.getItem("ptOptTasFast")}catch(e){}
let optTrackId="",optSearch=null;
// The worker stops at the frame passed as the target, so a try is only run until it is slower
// than the best so far: a move that makes the run slower (or crashes it) costs no more than
// a move that helps.
// The extension can hand over several workers; the self-hosted build only has the one the game
// created, and its messages are answered in order, so both directions still work there.
async function simWorkers(){
const w=await verifyWorker();
// Two workers only pay off with spare cores; on a small machine the extra copy would just
// compete with the one already there.
const cores=(function(){try{return +navigator.hardwareConcurrency||2}catch(e){return 2}})();
if(cores>=4&&"function"==typeof window.__ptVerifyWorkerPool){
try{const pool=await window.__ptVerifyWorkerPool(2);if(pool&&pool.length)return pool}catch(e){}}
return w&&"function"==typeof w.postMessage?[w]:[]}
// The worker steps the car frame by frame and reports the checkpoint it is heading for at each
// one, so its reply carries the frame every checkpoint was crossed on. A checkpoint stage is
// scored by the frame its own checkpoint is reached on, the finish stage by the finish frame.
function cpList(res){
const raw=[],seen={},list=res&&res.checkpoints;
if(list&&list.length)for(let i=0;i<list.length;i++){
const c=list[i];
if(!c||"number"!=typeof c.index||"number"!=typeof c.frame||c.index<1||seen[c.index])continue;
seen[c.index]=1,raw.push({index:c.index,frame:c.frame})}
raw.sort((function(a,b){return a.index-b.index}));
// The worker reports the checkpoint index out of the car state, so a run that finished (the
// layout of the state changes with the finish flag) leaves a wild index behind - "CP 16182" at
// the finish frame. Only 1, 2, 3, ... with increasing frames is a real sequence, which is the
// filter tas/polytrack_tas.py applies too.
const out=[];
for(const c of raw){
if(c.index!==out.length+1)break;
if(out.length&&c.frame<=out[out.length-1].frame)break;
out.push(c)}
return out}
function cpFrameOf(res,index){
const list=cpList(res);
for(let i=0;i<list.length;i++)if(list[i].index>=index)return list[i].frame;
return 0}
// The worker stops at the frame passed as the target, so a try runs only until the stage it
// belongs to is missed: a move that makes that stage slower (or crashes the car) costs no more
// than a move that helps.
async function runTry(trackId,events,cap,worker,stage,ties){
// With ties kept the cap gets one frame of slack: a candidate that finishes on exactly the
// frame of the run it was tried on has to come back as that frame, not as 0 ("did not finish").
const c=Math.max(2,Math.floor(cap)+(ties?1:0));
const res=await postVerify(trackId,encodeMoves(events),c,undefined,worker);
if(stage&&stage.index){const f=cpFrameOf(res,stage.index);return f&&f<c?f:0}
if(!res||!res.finished||"number"!=typeof res.frames)return 0;
const f=Math.max(1,Math.round(res.frames)-1);
return f<c?f:0}
// Runs the stored moves up to the given cap to see how long the physics takes and which
// checkpoints it crosses; a run that does not finish still reports the checkpoints it reached.
async function measureEvents(trackId,events,frames,worker){
const res=await postVerify(trackId,encodeMoves(events),Math.max(2,Math.floor(frames)),undefined,worker);
const fin=!!(res&&res.finished&&"number"==typeof res.frames);
return {frames:fin?Math.max(1,Math.round(res.frames)-1):0,cp:cpList(res),fin:fin}}
// Runs per minute, smoothed over a couple of seconds so a change in pace shows up soon.
function recordSims(token,count){
token.sims+=count;
const now=Date.now(),r=token.rate,dt=now-r.last;
if(dt>=2e3){const inst=r.n*6e4/dt;r.rate=r.rate?r.rate*.6+inst*.4:inst,r.n=0,r.last=now}
r.n+=count}
async function optimizeRun(trackId,goalFrames,onStep,tas,limitMin,tasFast){
const ev=moveRun.events.map((e=>({f:e.f,k:e.k,on:!!e.on})));
const mode=optMode,ties=!!optKeepTies;
const token={stop:!1,skip:!1,busy:!1,met:!1,beam:1,beamI:0,entry:0,recordEntry:0,sims:0,tried:0,best:Math.max(1,Math.floor(moveRun.frames)),base:Math.max(1,Math.floor(moveRun.frames)),dead:0,applied:0,goal:goalFrames||0,limit:limitMin>0?Math.round(limitMin*6e4):0,deadline:limitMin>0?Date.now()+Math.round(limitMin*6e4):0,timedOut:!1,start:Date.now(),log:[],rate:{last:Date.now(),n:0,rate:0},cp:[],stage:0,stages:0,open:!1,stageFrame:0,pass:{step:0,round:0,left:0,total:0},mode:mode,ties:ties,tasFast:!!tasFast,aiOn:"algo"!==mode,algoSims:0,stageSims:0,ai:{net:aiNet(),samples:0,magW:[1.8,1.6,1.4,1.2,1,1,1],lastDelta:0}};
optSearch=token;
// The time limit is checked at every point where the search would take another step, so a
// search with a limit stops on its own. It stops the way the Stop button does; the report then
// says the limit was the reason, instead of claiming the player stopped it.
const halt=()=>{if(!token.stop&&token.deadline&&Date.now()>=token.deadline)token.stop=!0,token.timedOut=!0;return!!(token.stop||token.skip)};
// The run the editor holds only ever carries a state that was measured end to end, so its time
// and the moves behind it are always written together.
let lastGood=null,workers=null,stageStates=[];
const snap=()=>ev.map((x=>({f:x.f,k:x.k,on:!!x.on})));
const sameMoves=(a,b)=>{if(!b||a.length!==b.length)return!1;for(let i=0;i<a.length;i++){const x=a[i],y=b[i];if(x.f!==y.f||x.k!==y.k||!!x.on!==!!y.on)return!1}return!0};
const apply=()=>{const f=token.best+TIME_MARGIN;moveRun.frames=f;moveRun.events=snap();lastGood={frames:f,events:snap()},token.applied=token.log.length};
try{
onStep&&onStep(token,null);
// Stop works while the workers are still being built.
workers=await simWorkers();
if(!workers.length)throw new Error(tr("No simulation worker yet \u2014 start a race once, then the game has a physics worker."));
const pair=workers.length>1?workers:[workers[0],workers[0]];
// The AI reads the track once per search, from the file the simulations already run on.
try{token.trackModel=trackModel((await simTrack(trackId)).gates)}catch(e){token.trackModel=null}
if(token.trackModel)window.__ptTrackModel={trackId:trackId,gates:token.trackModel.gates,len:Math.round(token.trackModel.total),corners:token.trackModel.corners};
const first=await measureEvents(trackId,ev,Math.max(2,token.best+2),workers[0]);
recordSims(token,1);
if(!first.fin)throw new Error(tr("This run does not reproduce with the physics the game is running now. Reset the car speed and grip in the Cheats tab and try again."));
token.best=first.frames,token.cp=first.cp,apply();
onStep&&onStep(token,null);
// The margin is part of the time that gets submitted, so the goal is checked against it.
if(token.goal&&token.best+TIME_MARGIN<=token.goal)token.met=!0;
// A checkpoint stage is scored by its own checkpoint, so a move can win it and then stop the run
// reaching the finish - and the stage would be thrown away at its boundary. Measuring the whole
// run after every kept move costs one simulation, but it keeps that from happening: the moves
// that stop the run finishing are dropped right there, so the stage hands back the last state
// that both wins the checkpoint and still finishes.
const stillFinishes=async function(stage){
const cap=Math.max(30000,Math.round(Math.max(token.best,stage.frame)*4));
const m=await measureEvents(trackId,ev,cap,workers[0]);
recordSims(token,1);
// The frame the run finished on, or 0 when it no longer reaches the finish. It is kept with the
// state the move leaves, so a stage's boundary knows which of its states still finish without
// measuring them again.
return m&&m.fin?m.frames:0};
// A move that wins its checkpoint can stop the run reaching the finish. Dropping it on that first
// check throws away branches the moves after it could repair: a later move changes the same run
// and can put the finish back. So a broken move is kept as a branch and the search goes on from
// it, up to OPEN_MAX moves; if the finish comes back, the moves stay. A branch that never gets it
// back is undone to where it started, and a stage may open a few of them before a broken move is
// dropped on its first check again.
// Read at every branch decision, so the slider in the panel also applies to a search already
// running, not only to the next one.
const OPEN_MAX=OPT_OPEN_MAX,OPEN_BRANCHES=4;
const branchOpen=(stage,pre,frame)=>{
if((stage.branches||0)>=OPEN_BRANCHES||(stage.openN||0)>=OPEN_MAX)return!1;
return stage.openBase||(stage.openBase={events:pre,frame:frame,logLen:token.log.length},stage.branches=(stage.branches||0)+1),stage.openN=(stage.openN||0)+1,!0};
const branchClose=(stage)=>{
const b=stage.openBase;
if(!b)return 0;
stage.openBase=null,stage.openN=0;
ev.length=0;
for(const x of b.events)ev.push(x);
let dropped=0;
for(let i=b.logLen;i<token.log.length;i++)if(!token.log[i].dead)token.log[i].dead=1,dropped++;
token.dead+=dropped;
while(stageStates.length&&stageStates[stageStates.length-1].branch)stageStates.pop();
stage.frame=b.frame,token.stageFrame=stage.frame;
token.aiHeld=heldTable(ev),aiLiveSet(stage.frame,trackAt(token.trackModel,token.cp,stage.frame),token.aiHeld);
return dropped};
// A move that finishes on the branch: the branch closes, its moves stay, and the panel is told so.
const branchKept=(stage)=>{
if(!stage.openBase)return!1;
return stage.openBase=null,stage.openN=0,!0};
// One stage of the search. It only tries the toggles that sit before the frame it tunes, since
// a toggle after that point cannot change it.
const runStage=async function(stage){
token.busy=!0;
try{
for(const step of OPT_STEPS){
if(halt())return;
for(let round=0;round<12;round++){
if(halt())return;
let gain=!1,done=0,total=0;
for(let j=0;j<ev.length;j++)if(ev[j].f<=stage.frame)total++;
for(let i=0;i<ev.length;i++){
if(halt())return;
const e=ev[i];
if(e.f>stage.frame)continue;
// How far this pass is: the toggles before the stage's frame still to try after this one.
// shown as tested/total in the panel; tried counts every toggle of the whole search, so the
// remaining time can be estimated from the simulations spent per toggle so far.
done++,token.tried++;
token.pass={step:step,round:round+1,left:Math.max(0,total-done),total:total};
const back=Math.max(0,Math.round(e.f-step)),fwd=Math.max(0,Math.round(e.f+step));
const tries=[];
if(back!==e.f)tries.push({dir:-1,frame:back,worker:pair[0]});
if(fwd!==e.f)tries.push({dir:1,frame:fwd,worker:pair[tries.length]||pair[0]});
if(!tries.length)continue;
// Both directions are timed from the same state, so they can run at the same time on two
// workers. The earlier one wins, exactly like trying them one after the other, and a losing
// direction is never written into the run, so it needs no undo.
const simFor=(function(t){const copy=ev.slice();copy[i]={f:t.frame,k:e.k,on:!!e.on};return runTry(trackId,copy,stage.frame,t.worker,stage,ties)});
let results;
if(pair[1]!==pair[0])results=await Promise.all(tries.map(simFor));
else{results=[];for(const t of tries)results.push(await simFor(t))}
recordSims(token,results.length),token.algoSims+=results.length,token.stageSims=(token.stageSims||0)+results.length;
let kept=-1;
// A faster result always wins over a tie, whichever direction it came from; a tie is only
// taken when nothing was faster.
for(let j=0;j<results.length;j++)if(results[j]&&results[j]<stage.frame){kept=j;break}
if(kept<0&&ties)for(let j=0;j<results.length;j++)if(results[j]===stage.frame){kept=j;break}
if(kept>=0){
const t=tries[kept],tie=results[kept]===stage.frame,pre=snap(),preFrame=stage.frame,wasF=e.f;
e.f=t.frame;
// A checkpoint stage keeps only moves the whole run still finishes with (see stillFinishes). A
// move that breaks the finish is not dropped on that first check: it opens a branch and the next
// moves are tried from it, because one of them can put the finish back.
// Fast mode does not check whether the run still finishes: the checkpoint split is what it
// keeps, so a move that crosses the checkpoint sooner stays even when the rest of the run is gone.
const fin=stage.index&&!token.tasFast?await stillFinishes(stage):0;
if(stage.index&&!fin&&!token.tasFast){
// A branch that is already open has to be rewound before this move is judged; with no branch
// open only this move has to be undone.
const wasOpen=!!stage.openBase;
if(!branchOpen(stage,pre,preFrame)){
const dropped=branchClose(stage);
dropped&&onStep&&onStep(token,{branchUndone:!0,dropped:dropped,cp:stage.index||0});
wasOpen||(e.f=wasF);
onStep&&onStep(token,{key:e.k,delta:t.dir*step,cp:stage.index||0,frame:results[kept],revoked:!0,tie:tie});
continue}}
const repaired=!!fin&&branchKept(stage);
// The state the move leaves, with the finish its check measured. Its log row is the one at the
// current length, kept with it so a rollback can mark exactly the rows after a given state.
stageStates.push({events:snap(),frames:stage.index?fin:0,frame:results[kept],branch:!fin&&!token.tasFast,logIndex:token.log.length});
token.log.push({frames:results[kept],key:e.k,delta:t.dir*step,from:preFrame,cp:stage.index||0,tie:tie,branch:!fin&&!token.tasFast,entry:token.entry});
stage.frame=results[kept],token.stageFrame=stage.frame;
token.aiHeld=heldTable(ev),aiLiveSet(stage.frame,trackAt(token.trackModel,token.cp,stage.frame),token.aiHeld);
// The finish stage scores the run's own time, so the editor can follow it move by move. A
// checkpoint stage leaves a run that may not reach the finish any more, so it is written only
// once the whole thing has been measured again.
if(!stage.index)token.best=stage.frame,token.open=!1,apply();
onStep&&onStep(token,{key:e.k,delta:t.dir*step,kept:!0,cp:stage.index||0,frame:stage.frame,tie:tie,branch:!fin&&!token.tasFast,repaired:repaired});
// A tie keeps the run but does not restart the rounds: the toggles left in this round are
// tried from the new shape, then the next step goes on from there.
tie||(gain=!0);
}else onStep&&onStep(token,null);
// When the AI pass follows, the algorithm hands over after a fair share of this stage's
// simulations instead of grinding through every step and round first: the AI pass covers the
// rest. The share is counted per stage, not once for the whole search, so every checkpoint
// stage gets its own sweep of the part of the track before it - before, the first stage spent the
// whole allowance and every later stage was AI only, which left the later part of the track as
// the only place anything could still change.
// The share is one full sweep of the toggles this stage can move, both directions at the
// smallest step, plus a little for a second step - so the allowance follows the stage instead of
// being a number that a short stage can never spend.
if(token.aiOn&&token.stageSims>=Math.min(220,2*total+16))return;
}
if(!gain)break}}
}finally{token.busy=!1}};
// The AI pass. Same rule as above - a candidate is kept only when its simulation is really
// faster - but the network ranks the candidates and the pool includes grouped moves and
// reversals. A round ends at its first kept move, because that changes every later candidate.
const runAiStage=async function(stage){
token.busy=!0,token.aiPhase=!0;
try{
const net=token.ai.net,hid=new Float32Array(AI_HID),ai=token.ai;
const ranked=(props)=>{
const score=(p)=>Math.max(-2,Math.min(4,aiFwd(net,aiFeat(p,stage,token),hid)))+(Math.random()-.5)*.15;
const singles=[],others=[];
for(const p of props)(0===p.kind?singles:others).push(p);
// Now and then a group is tried blind, so a kind of move the network has never seen pay off
// cannot be starved out of the pool.
if(Math.random()<.3){
for(const list of [singles,others])for(let i=list.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1)),t=list[i];list[i]=list[j],list[j]=t}}
else singles.sort(((a,b)=>score(b)-score(a))),others.sort(((a,b)=>score(b)-score(a)));
// The single moves are what the algorithm would try, so they keep the larger share of the
// budget - the groups are the extra. Early on, when the network has almost no data, they get
// nearly all of it.
const out=[],every=net.samples<40?6:3;
for(let i=0,j=0;i<singles.length||j<others.length;){
for(let k=0;k<every&&i<singles.length;k++)out.push(singles[i++]);
if(j<others.length)out.push(others[j++])}
return out};
// Draw an offset range by weight, then an exact offset inside it.
const drawMag=()=>{
// After a win the offset is nudged by a frame or two instead of redrawn from scratch: the
// frame that helped is usually near the frame that helps most.
if(ai.lastDelta&&Math.random()<.35){
const d=Math.max(1,Math.min(320,ai.lastDelta+(Math.random()<.5?-1:1)*(1+Math.floor(Math.random()*3))));
let bb=0;
for(;bb<AI_MAGS.length-1;bb++)if(d<=AI_MAGS[bb][1])break;
return {b:bb,delta:d}}
const w=ai.magW;
let total=0;
for(const x of w)total+=x;
let r=Math.random()*total,b=0;
for(;b<w.length-1;b++){r-=w[b];if(r<=0)break}
const band=AI_MAGS[b];
return {b:b,delta:band[0]+Math.floor(Math.random()*(band[1]-band[0]+1))}};
const budget=300;
let used=0,quiet=0;
// Candidates already simulated at this stage. Without this the network ranks the same top few
// every round and the rest of the pool is never reached.
const tried=Object.create(null);
for(let round=0;round<40&&used<budget;round++){
if(halt())return;
// Which keys are held where, for every candidate of this round.
token.aiHeld=heldTable(ev);
const cap=Math.min(18,budget-used);
if(cap<=0)break;
const mag=drawMag();
let props=aiProps(ev,mag.delta,stage).filter((p=>!tried[p.sig]));
if(!props.length){quiet++;continue}
props=ranked(props);
if(props.length>cap)props=props.slice(0,cap);
let gain=!1;
for(let pi=0;pi<props.length;pi++){
if(halt())return;
// A copy of the input list, so an added or deleted toggle can be undone exactly.
const p=props[pi],before=ev.map((x=>({f:x.f,k:x.k,on:!!x.on})));
for(const ed of p.edits){const e=ev[ed.i];null!=ed.f&&(e.f=ed.f),null!=ed.on&&(e.on=!!ed.on)}
if(p.rm&&p.rm.length)for(const i of p.rm.slice().sort(((a,b)=>b-a)))ev.splice(i,1);
if(p.add){let at=ev.findIndex((x=>x.f>p.add.f));at<0&&(at=ev.length),ev.splice(at,0,{f:p.add.f,k:p.add.k,on:!!p.add.on})}
token.pass={step:mag.delta,round:round+1,left:Math.max(0,props.length-pi-1),total:props.length};
token.tried++,tried[p.sig]=1,used++;
const f=await runTry(trackId,ev,stage.frame,pair[0],stage,ties);
recordSims(token,1);
ai.samples++,aiLearn(net,aiFeat(p,stage,token),aiTarget(stage,f),hid);
if(f&&(f<stage.frame||ties&&f===stage.frame)){
const prev=stage.frame,tie=f===prev;
// Same rule as the algorithm pass: a move that wins this checkpoint and then stops the run
// reaching the finish opens a branch the next moves are tried from, instead of being undone at
// once. Only a branch that never gets the finish back is dropped, whole.
// Fast mode does not check whether the run still finishes: the checkpoint split is what it
// keeps, so a move that crosses the checkpoint sooner stays even when the rest of the run is gone.
const fin=stage.index&&!token.tasFast?await stillFinishes(stage):0;
if(stage.index&&!fin&&!token.tasFast){
const wasOpen=!!stage.openBase;
if(!branchOpen(stage,before,prev)){
const dropped=branchClose(stage);
dropped&&onStep&&onStep(token,{branchUndone:!0,dropped:dropped,cp:stage.index});
// Rewinding an open branch has already put the run back at its start; only a rejected single
// move has to be undone here. Restoring `before` after a rewind would keep a state that does
// not finish, while stage.frame says it is back at the branch's start.
if(!wasOpen){ev.length=0;for(const e of before)ev.push(e)}
onStep&&onStep(token,{key:p.key,delta:p.dir*mag.delta,cp:stage.index,frame:f,revoked:!0,tie:tie,ai:p.kind});
continue}}
const repaired=!!fin&&branchKept(stage);
// The state the move leaves, with the finish its check measured. Its log row is the one at the
// current length, kept with it so a rollback can mark exactly the rows after a given state.
stageStates.push({events:snap(),frames:stage.index?fin:0,frame:f,branch:!fin&&!token.tasFast,logIndex:token.log.length});
stage.frame=f,token.stageFrame=f;
token.aiHeld=heldTable(ev),aiLiveSet(f,trackAt(token.trackModel,token.cp,f),token.aiHeld);
// The trajectory just changed, so what failed before is no longer a fact about this run.
for(const k in tried)delete tried[k];
token.log.push({frames:f,key:p.key,delta:p.dir*mag.delta,from:prev,cp:stage.index||0,ai:p.kind,tie:tie,branch:!fin&&!token.tasFast,entry:token.entry});
// The finish stage scores the run's own time, so the editor can follow it move by move.
if(!stage.index)token.best=stage.frame,token.open=!1,apply();
onStep&&onStep(token,{key:p.key,delta:p.dir*mag.delta,kept:!0,cp:stage.index||0,frame:stage.frame,ai:p.kind,tie:tie,branch:!fin&&!token.tasFast,repaired:repaired});
gain=!0;
break}
ev.length=0;
for(const e of before)ev.push(e);
onStep&&onStep(token,null)}
// Multiplicative weights: a range that just paid gets drawn more, one that never helps fades.
if(gain)ai.magW[mag.b]=Math.min(24,ai.magW[mag.b]*1.5),ai.lastDelta=mag.delta,quiet=0;
else ai.magW[mag.b]=Math.max(.25,ai.magW[mag.b]*.97),quiet++;
if(quiet>=5&&used>=36)break
}
}finally{token.aiPhase=!1,token.busy=!1}};
// TAS runs the search in stages: one per checkpoint in turn, then the finish. A stage is scored
// by the frame its own checkpoint is crossed on, so a move that helps reach it is kept even
// when the rest of the run comes out slower; the next stage then starts from that result.
if(!token.met){
// The beam: after a checkpoint is tuned, the best K runs that still finish are kept, and the next
// checkpoint is tuned from each of them. Seeds are worked stage by stage, so the survivors of a
// round are always compared on the same checkpoint. K=1 is one run through the stages in order.
// The beam is the checkpoint search's shape, so without TAS a search is one run through the
// finish stage, whatever the slider (hidden while TAS is off) says.
const K=tas?Math.max(1,Math.min(8,Math.round(optBeam)||1)):1;
token.beam=K;
let seeds=[{id:0,slot:0,events:snap(),frames:token.best,cp:token.cp.slice(),open:!!token.open,next:1}],bestRun=null,guard=0,nextId=1;
while(!halt()&&seeds.length&&guard++<10*(K+1)*(tas?token.cp.length+2:2)){
seeds.sort(((a,b)=>a.next-b.next||a.frames-b.frames));
const seed=seeds.shift();
// A run that came out of a stage is measured once here, so the next stage gets its own
// checkpoint frames: two runs of the same checkpoint can cross it on different frames.
if(seed.wait){
ev.length=0;
for(const e of seed.events)ev.push({f:e.f,k:e.k,on:!!e.on});
const mm=await measureEvents(trackId,ev,Math.max(30000,Math.round(seed.frames*4)+60),workers[0]);
recordSims(token,1);
if(!mm||!mm.fin)continue;
seed.frames=mm.frames,seed.cp=mm.cp,seed.wait=!1}
// Every stage starts from the seed's own measured run, not from whatever the last one left in
// memory: that is what makes the kept runs independent of each other.
ev.length=0;
for(const e of seed.events)ev.push({f:e.f,k:e.k,on:!!e.on});
token.best=seed.frames,token.cp=seed.cp.slice(),token.open=!!seed.open,token.entry=seed.id,token.beamI=seed.slot||0;
const target=(tas&&token.cp.length>=seed.next)?token.cp[seed.next-1]:null;
const stage=target?{index:target.index,frame:target.frame}:{index:0,frame:token.open?Math.max(30000,Math.round(token.best*4)):token.best};
// The run this stage starts from, so a stage whose moves break the rest of the run can be undone.
const before={frames:token.best,gate:stage.frame,events:snap(),cp:token.cp.slice(),open:!!token.open,logLen:token.log.length};
// The states this stage kept, in order, so a stage whose final measurement fails can be taken
// back to its last state that still finishes instead of to where it started.
stageStates=[];
// Busy is set before the stage is announced, so the panel draws the stage as skippable from
// its first frame instead of a repaint later.
token.stage=stage.index,token.stages=tas?token.cp.length+1:0,token.stageFrame=stage.index?stage.frame:0,token.pass={step:0,round:0,left:0,total:0},token.busy=!0;
// The Debug tab's AI inputs at the frame this stage works on, so a run that never reaches the
// network's ranking still shows what the eight track/key inputs look like here.
const lf=Math.min(stage.frame,token.best||stage.frame);token.aiHeld=heldTable(ev),aiLiveSet(lf,trackAt(token.trackModel,token.cp,lf),token.aiHeld);
onStep&&onStep(token,{stageStart:!0,cp:stage.index});
// The algorithm's share is per stage, so it starts from nothing here.
token.stageSims=0;
if("ai"!==mode)await runStage(stage);
if(!halt()&&"algo"!==mode)await runAiStage(stage);
// A stage cut short was never measured as a run, so what it kept is not part of the result: the
// rows are remembered here and dropped with the run at the end instead of being reported as kept.
if(token.stop){token.cutStage=before.logLen;break}
// Next checkpoint was pressed: the rest of this stage is dropped, the search goes on.
if(token.skip)token.skip=!1;
token.busy=!1;
onStep&&onStep(token,{stageEnd:!0,cp:stage.index});
// Measured out to a generous cap, so the next stage gets its own checkpoint frames even when
// this one came out slower.
const cap=Math.max(30000,Math.round(Math.max(token.best,stage.frame)*4));
const m=await measureEvents(trackId,ev,cap,workers[0]);
recordSims(token,1);
if(m&&m.fin){token.best=m.frames,token.cp=m.cp,token.open=!1,apply()}
// Fast mode keeps the checkpoint split even when the run no longer finishes, so the stage hands
// its result on as it is: the next stage starts from the checkpoints the run still reaches, and
// the finish stage is left to put the finish back.
else if(stage.index&&m&&token.tasFast){token.cp=m.cp.length?m.cp:token.cp,token.open=!0}
else if(m){
// A stage is scored by its own checkpoint, so it may keep moves that stop the run reaching the
// later ones. Going on from that run would leave the finish unreachable: the checkpoint list
// would shrink to the ones still reached, and the last stage would grind every candidate to the
// catch-all cap without ever keeping one. So walk back through the states this stage kept, from
// the last, and hand over the last one that still finishes: the stage keeps everything up to the
// move that broke the run instead of being thrown away whole. Only a stage whose states all fail
// that measurement falls back to the run it started from.
let pick=stageStates.length-1,k=null;
while(pick>=0){
// A state whose own check already found no finish needs no second measurement.
if(!stageStates[pick].frames){pick--;continue}
const s=stageStates[pick];
ev.length=0;
for(const e of s.events)ev.push(e);
k=await measureEvents(trackId,ev,cap,workers[0]);
recordSims(token,1);
if(k&&k.fin)break;
pick--}
// The moves kept after the state that was taken back are not improvements any more: mark them
// and tell the panel, or the log would claim gains the run does not have.
let dropped=0;
const keptBack=k&&k.fin?pick+1:0;
// A stage can have closed a branch before this state was kept, and its rows stay in the log, so
// the rows to drop are counted from the state that was kept, not from a number of states.
const from=keptBack?stageStates[pick].logIndex+1:before.logLen;
for(let i=from;i<token.log.length;i++)if(!token.log[i].dead)token.log[i].dead=1,dropped++;
token.dead+=dropped;
// The gate the stage ended on belongs to the state that was taken back, not to the run that is
// now in memory, so it goes back with the run.
if(keptBack)token.best=k.frames,token.cp=k.cp,token.open=!1,stage.frame=stageStates[pick].frame,token.stageFrame=stage.frame;
else{
ev.length=0;
for(const e of before.events)ev.push(e);
token.best=before.frames,token.cp=before.cp.length?before.cp:token.cp,token.open=before.open,stage.frame=before.gate,token.stageFrame=stage.frame}
apply();
onStep&&onStep(token,{stageUndone:!0,cp:stage.index,dropped:dropped,kept:keptBack})}
// The branch's moves are in the run when the boundary measurement finished, and gone when the
// stage was rolled back, so its rows can stop saying that the finish is unknown.
if(stage.openBase)stage.openBase=null,stage.openN=0,onStep&&onStep(token,{branchEnd:!0,ok:!!(m&&m.fin),cp:stage.index});
onStep&&onStep(token,null);
if(token.goal&&token.best+TIME_MARGIN<=token.goal&&!token.open){token.met=!0,bestRun={id:seed.id,events:snap(),frames:token.best,cp:token.cp.slice(),open:!1};break}
// The finish stage is the last one: this seed went through every checkpoint, so it is a complete
// run and competes for the one the editor gets.
if(!stage.index){
const done={id:seed.id,events:snap(),frames:token.best,cp:token.cp.slice(),open:!!token.open};
if(!bestRun||done.frames<bestRun.frames)bestRun=done;
continue}
// With one run per checkpoint the stage's own result goes on, exactly as before. With several,
// every state the stage measured is a candidate - the run it started from, the runs it kept
// along the way, and the one it ended on - and the K that cross the gate earliest are what the
// checkpoint saves. The next checkpoint is tuned from each of them. A candidate that does not
// reach the finish is not a run the next stage can start from, so it is left out.
let cands;
if(K<2)cands=[{events:snap(),frames:token.best,gate:stage.frame,cp:token.cp.slice(),open:!!token.open}];
else{
cands=[{events:before.events,frames:before.frames,gate:before.gate,cp:before.cp,open:!!before.open}];
for(const s of stageStates)if(token.tasFast?s.frame>0:s.frames>0&&!s.branch)cands.push({events:s.events,frames:s.frames,gate:s.frame,wait:!0});
cands.push({events:snap(),frames:token.best,gate:stage.frame,cp:token.cp.slice(),open:!!token.open})}
for(const c of cands)if(!c.open||token.tasFast)seeds.push({id:nextId++,slot:seed.slot,events:c.events,frames:c.frames,gate:c.gate,cp:c.cp,open:!!c.open,wait:!!c.wait,next:seed.next+1});
// Only the K fastest runs of a stage go on: the beam follows the runs that are winning and drops
// the rest here, instead of tuning them to the end for nothing.
const groups={};
for(const s of seeds)(groups[s.next]||(groups[s.next]=[])).push(s);
seeds=[];
for(const g in groups){
const list=groups[g];
// A checkpoint stage was tuned on its own gate, so its saved runs are the ones that cross that
// gate earliest, with the faster finish breaking a tie. Ranking them by the finish alone hands
// the stage back to the run it started from whenever the gate got faster and the rest of the
// lap got slower, which is most of the time - that reverted every checkpoint.
list.sort(((a,b)=>a.gate-b.gate||a.frames-b.frames));
for(let i=0;i<list.length&&i<K;i++)list[i].slot=i,seeds.push(list[i])}}
// A stop can leave the beam part-way, and every seed is a run that was measured end to end, so
// the best of them and of the runs that already went through the finish stage is handed over.
// Only a run that reaches the finish can be handed over: a finish stage that ended on a broken
// run (it can, when its own states all failed) must not become the result.
let pickRun=bestRun&&!bestRun.open?bestRun:null;
for(const s of seeds)if(!s.open&&(!pickRun||s.frames<pickRun.frames))pickRun=s;
if(pickRun){
ev.length=0;
for(const e of pickRun.events)ev.push({f:e.f,k:e.k,on:!!e.on});
token.best=pickRun.frames,token.cp=(pickRun.cp||token.cp).slice(),token.open=!!pickRun.open,token.recordEntry=pickRun.id;
// Rows of a stage that was cut short belong to a run that was never completed, so they are not
// part of the run handed over and must not count as kept.
if(token.cutStage!=null){
let cut=0;
for(let i=token.cutStage;i<token.log.length;i++)if(!token.log[i].dead)token.log[i].dead=1,cut++;
token.dead+=cut}
apply()}
}
}finally{
optSearch=null;
// A search stopped inside a checkpoint stage leaves the last measured run in place, and a run
// that no longer reaches the finish is never handed over as the result.
// A search stopped inside a checkpoint stage has moves the editor has not been given yet.
// They are measured once, so stopping keeps what the stage found instead of throwing it away;
// a run that no longer reaches the finish is never handed over.
try{
if(workers&&lastGood&&!sameMoves(ev,lastGood.events)){
const m=await measureEvents(trackId,ev,Math.max(30000,Math.round(token.best*2)),workers[0]);
if(m&&m.fin)token.best=m.frames,token.cp=m.cp,token.open=!1,apply()
}
}catch(e){}
if(token.open&&lastGood){moveRun.frames=lastGood.frames;moveRun.events=lastGood.events}
// Anything measured but not in the run that is handed over (a stop in the middle of a stage, or
// a last measurement that no longer finishes) is not an improvement either.
for(let i=lastGood?token.applied:0;i<token.log.length;i++)if(!token.log[i].dead)token.log[i].dead=1,token.dead++;
normalizeMoves()}
return token}
function optTrackList(){
const out=[],seen={};
const add=(id,name)=>{if(!id||seen[id])return;seen[id]=1,out.push({id:id,name:name||trackLabel(id)})};
if(moveRun&&moveRun.trackId)add(moveRun.trackId);
if(curTrack.id)add(curTrack.id);
for(const id in OFFICIAL)add(id,OFFICIAL[id].name||trackLabel(id));
// Community tracks are shipped with the game too, and the optimizer downloads a file it does
// not have, so all of them can be picked here as well.
for(const id in COMMUNITY)add(id,COMMUNITY[id].name||trackLabel(id));
return out}
async function bestRunEntry(trackId){
const pick=(async function(onlyVerified){
const res=await fetch(copyBase()+"/v6/leaderboard?version=0.6.3&trackId="+encodeURIComponent(trackId)+"&skip=0&amount=100&onlyVerified="+(onlyVerified?"true":"false"),{cache:"no-store"});
if(!res.ok)throw new Error("http "+res.status);
const d=await res.json(),rows=(d&&d.entries)||[];
let best=null,bestF=0;
for(const en of rows){const f=Math.floor(Number(en.frames))||0;if(f>0&&(!best||f<bestF))best=en,bestF=f}
return best});
// A board can list runs that no longer reproduce (edited or cheated with a faster time than
// the physics allows). The server's verified runs are the ones it replayed itself, so the
// fastest of those is what the optimizer starts from.
let best=null;
try{best=await pick(!0)}catch(e){}
return best||pick(!1)}
async function loadBestRunFor(trackId){
const en=await bestRunEntry(trackId);
if(!en)throw new Error(tr("No leaderboard entries for this track yet."));
const d=await apiJsonAt(copyBase(),"recordings?version=0.6.3&ids="+encodeURIComponent(en.id));
const rec=d&&d[0];
if(!rec||"string"!=typeof rec.recording||!rec.recording)throw new Error("recording not available");
loadRun({trackId:trackId,source:en.nickname||"?",frames:en.frames||rec.frames||0,recording:rec.recording,carStyle:(ownProfile()||{}).carStyle||"",cheatSpeed:en.cheatSpeed,cheatGrip:en.cheatGrip,src:copySrc});
return en}
function buildOptTab(pane){
const sel=document.createElement("select");
sel.className="pt-num",sel.style.width="100%",sel.style.maxWidth="100%";
const tracks=optTrackList();
for(const t of tracks){const o=document.createElement("option");o.value=t.id,o.textContent=t.name,sel.appendChild(o)}
const initial=optTrackId||(moveRun&&moveRun.trackId)||curTrack.id||(tracks[0]&&tracks[0].id)||"";
if(initial)sel.value=initial;
optTrackId=sel.value||"";
const trackRow=el("div","pt-row");
trackRow.appendChild(el("span","pt-label",tr("Track"))),trackRow.appendChild(sel),pane.appendChild(trackRow);
let refreshSrc=null;
if(BOARD_SWITCH){
const srcRow=el("div","pt-row"),srcBtns=[["Own server","mine"],["Official","official"]].map((([label,value])=>{const b=el("button","pt-mini",tr(label));b.type="button",b.style.marginLeft="6px";b.addEventListener("click",(ev=>{ev.preventDefault();if(copySrc===value)return;setBoard("official"===value?"public":"private"),say("",!1)}));return [b,value]}));
srcRow.appendChild(el("span","pt-label",tr("Board:")));
for(const [b] of srcBtns)srcRow.appendChild(b);
refreshSrc=()=>{for(const [b,v] of srcBtns){const on=copySrc===v;b.style.opacity=on?"1":".55",b.style.background=on?"rgba(255,255,255,.28)":""}};
pane.appendChild(srcRow),boardHooks.add(refreshSrc),refreshSrc()}
const bestEl=el("div","pt-count","");pane.appendChild(bestEl);
const goalRow=el("div","pt-row"),goalIn=document.createElement("input");
goalIn.type="number",goalIn.className="pt-num",goalIn.min="1",goalIn.step="0.001",goalIn.style.width="86px",goalIn.title=tr("Goal (s)");
const startBtn=el("button","pt-mini",tr("Start")),stopBtn=el("button","pt-mini",tr("Stop"));
startBtn.type="button",stopBtn.type="button",stopBtn.disabled=!0;
goalRow.appendChild(el("span","pt-label",tr("Goal (s)"))),goalRow.appendChild(goalIn),goalRow.appendChild(startBtn),goalRow.appendChild(stopBtn);
pane.appendChild(goalRow);
// How long the search may run. Empty (or 0) means until it runs out of stages; anything else
// stops it after that many minutes and says so.
const limRow=el("div","pt-row"),limIn=document.createElement("input");
limIn.type="number",limIn.id="pt-opt-limit",limIn.className="pt-num",limIn.min="0",limIn.step="1",limIn.style.width="86px";
limIn.title=tr("Time limit (min)"),limIn.placeholder=tr("no limit"),limIn.value=optLimitMin?String(optLimitMin):"";
const limLbl=el("label","pt-label",tr("Time limit (min)"));
limLbl.htmlFor="pt-opt-limit",limLbl.style.cursor="pointer";
limIn.addEventListener("change",(()=>{
const v=Number(String(limIn.value||"").trim().replace(",","."));
optLimitMin=isFinite(v)&&v>0?v:0,limIn.value=optLimitMin?String(optLimitMin):"";
try{localStorage.setItem("ptOptLimitMin",optLimitMin?String(optLimitMin):"")}catch(e){}}));
limRow.appendChild(limLbl),limRow.appendChild(limIn),pane.appendChild(limRow);
// The switches use the same On/Off button as the Graphics tab, so the whole panel reads the same
// instead of mixing system checkboxes with buttons.
const switchRow=(label,title,get,set)=>{
const row=el("div","pt-row"),b=el("button","pt-toggle");b.type="button",b.title=title||label;
const sync=()=>{const on=!!get();b.textContent=tr(on?"On":"Off"),b.classList.toggle("on",on)};
b.addEventListener("click",(e=>{e.preventDefault(),set(!get()),sync()}));
row.appendChild(el("span","pt-label",label)),row.appendChild(b),pane.appendChild(row);
return {row:row,sync:sync}};
let tasOn=!1;
switchRow(tr("TAS \u2014 checkpoint by checkpoint"),tr("TAS \u2014 checkpoint by checkpoint"),(()=>tasOn),(v=>{tasOn=v,paintTasUi()}));
// Only with TAS on: a checkpoint stage then keeps every move that crosses its checkpoint sooner,
// even when the rest of the run gets slower or stops reaching the finish. The panel says why that
// is not recommended, and the switch stays hidden while TAS is off.
const fastSwitch=switchRow(tr("Always keep the fastest checkpoint split"),tr("Always keep the fastest checkpoint split"),(()=>optTasFast),(v=>{optTasFast=v;try{localStorage.setItem("ptOptTasFast",optTasFast?"1":"0")}catch(e){}}));
const fastHint=el("div","pt-hint",tr("Not recommended \u2014 a checkpoint stage then keeps every move that crosses its checkpoint sooner, even when the rest of the run gets slower or stops reaching the finish. The split gets faster, the overall time can get worse, and the run can be left not finishing; turn it off to undo moves that break the finish."));
pane.appendChild(fastHint);
const branchText=()=>tr("Checkpoint stages check every kept move against the whole run: a move that wins its checkpoint but stops the run reaching the finish is kept as a branch, and the next moves are tried from it, because one of them can put the finish back. A branch that has not got the finish back after {n} kept moves is undone, so the stage gives back the last state that both wins the checkpoint and still finishes. It costs one extra simulation per kept move.").replace("{n}",String(OPT_OPEN_MAX));
let branchHintEl=null;
// How many runs survive each checkpoint. It changes the shape of the search rather than what is
// reported, hence the label, and a search reads it when it starts: 1 is the old search, one run
// through the stages, and 2 and up follows several runs at once. Only TAS has checkpoints, so the
// row is shown with it.
const beamRow=el("div","pt-row"),beamIn=document.createElement("input"),beamVal=el("span","pt-meta",String(optBeam));
beamIn.type="range",beamIn.id="pt-opt-beam",beamIn.min="1",beamIn.max="8",beamIn.step="1",beamIn.value=String(optBeam);
beamIn.style.flex="1",beamIn.style.minWidth="0",beamIn.style.accentColor="#7fb6ff";
beamIn.title=tr("How many runs are kept after every checkpoint. The next checkpoint is tuned from each of them and the best are kept again, until the finish; it multiplies the simulations by this number.");
const beamLbl=el("label","pt-label",tr("Runs per checkpoint (advanced)"));
beamLbl.htmlFor="pt-opt-beam",beamLbl.style.cursor="pointer";
beamRow.appendChild(beamLbl),beamRow.appendChild(beamIn),beamRow.appendChild(beamVal),pane.appendChild(beamRow);
beamIn.addEventListener("input",(()=>{
const v=Math.round(Number(beamIn.value));
optBeam=isFinite(v)?Math.min(8,Math.max(1,v)):1,beamVal.textContent=String(optBeam);
try{localStorage.setItem("ptOptBeam",String(optBeam))}catch(e){}}));
const beamHint=el("div","pt-hint",tr("Runs per checkpoint: after a checkpoint's moves are tuned, the fastest runs that still finish are saved \u2014 as many as the slider says \u2014 and the next checkpoint is tuned from each of them. The best of those are saved again, and so on through the last checkpoint and the finish stage, so the search follows several lines of the run at once; the fastest run overall is left in the Move editor. It multiplies the simulations by that number."));
pane.appendChild(beamHint);
// The checkpoint controls only apply to the checkpoint search, so they stay out of the way until
// TAS is switched on.
function paintTasUi(){
for(const n of [fastSwitch.row,fastHint,beamRow,beamHint])n.style.display=tasOn?"":"none"}
paintTasUi();
// Off by default. On, a candidate that finishes on exactly the same frame as the run it was
// tried on is kept instead of undone, so the search can move sideways and try from there.
switchRow(tr("Keep equal times"),tr("Keep equal times"),(()=>optKeepTies),(v=>{optKeepTies=v;try{localStorage.setItem("ptOptKeepTies",optKeepTies?"1":"0")}catch(e){}}));
// How the search picks its candidates: the original algorithm, the trained network, or the
// algorithm first and the network afterwards. The choice is remembered.
const modeRow=el("div","pt-row"),modeSel=document.createElement("select");
modeSel.className="pt-num";
for(const v of ["algo","ai","both"]){const o=document.createElement("option");o.value=v,o.textContent=tr("algo"===v?"Algorithm":"ai"===v?"AI":"AI + Algorithm"),modeSel.appendChild(o)}
modeSel.value=optMode;
modeSel.addEventListener("change",(()=>{optMode=modeSel.value;try{localStorage.setItem("ptOptMode",optMode)}catch(e){}}));
modeRow.appendChild(el("span","pt-label",tr("Search"))),modeRow.appendChild(modeSel),pane.appendChild(modeRow);
// Checkpoint splits, so a stage's result can be read while it runs, and the live position in it.
const splitsEl=el("div","pt-list","");
splitsEl.style.maxHeight="120px";
const progRow=el("div","pt-row"),progEl=el("span","pt-count","");
const nextBtn=el("button","pt-mini",tr("Next checkpoint"));
nextBtn.type="button",nextBtn.disabled=!0,nextBtn.title=tr("Skip the rest of this stage and start the next checkpoint.");
nextBtn.addEventListener("click",(ev=>{ev.preventDefault();
// Only a stage that is really trying moves can be cut short: a click while the run is being
// re-measured would otherwise be kept and swallow the whole next stage.
if(!optSearch||!optSearch.busy||!optSearch.stage||optSearch.skip)return;
optSearch.skip=!0,nextBtn.disabled=!0;
progEl.textContent=(optSearch.stage?"CP "+optSearch.stage+"/"+(optSearch.stages-1):tr("Finish"))+" \u00b7 "+tr("skipping\u2026")}));
progRow.appendChild(progEl),progRow.appendChild(nextBtn);
pane.appendChild(splitsEl),pane.appendChild(progRow);
const status=el("div","pt-status",""),list=el("div","pt-list","");
const say=(t,on)=>{status.textContent=t||"",status.classList.toggle("on",!!t)};
pane.appendChild(status),pane.appendChild(list);
// Splits are redrawn only when a frame changed; the progress line is cheap text. The checkpoint
// being tuned is drawn at full strength, later ones dimmed: they come from the last measurement.
let splitSig="";
const paintTas=(tk)=>{
if(!tk){
if(splitSig)splitSig="",splitsEl.textContent="";
progEl.textContent="",nextBtn.disabled=!0;return}
// Without checkpoints the search is one stage over the whole run, so the splits stay empty and
// the progress line carries the reach of the current pass instead: how many toggles it has
// tested out of the ones it will test, and how long the rest should take at the measured pace.
if(!(tk.stages>1)||!tk.cp.length){
if(splitSig)splitSig="",splitsEl.textContent="";
const p=tk.pass||{step:0,round:0,left:0,total:0};
let line=tr("measuring\u2026");
if(tk.busy&&p.step){
const done=Math.max(0,p.total-p.left),rate=tk.rate.rate||0;
// Simulations per toggle, averaged over the search so far; two workers make it about two.
const per=tk.tried>0?tk.sims/tk.tried:2;
let eta="";
if(p.left>0&&rate>0&&per>0)eta=" \u00b7 "+tr("ETA")+" "+fmtEta(p.left*per*60/rate);
line=tr("pass")+" "+(p.round||1)+(tk.aiPhase?"":"/12")+" \u00b7 "+tr("step")+" "+p.step+" ms \u00b7 "+done+"/"+p.total+" "+tr("tested")+eta}
// A finished search leaves no line behind: "measuring…" would claim work that is not running.
if(!tk.busy&&tk!==optSearch)line="";
if(progEl.textContent!==line)progEl.textContent=line;
if(!progEl.title)progEl.title=tr("ETA (this pass)");
nextBtn.disabled=!0;return}
const live=!!tk.stage&&!!tk.stageFrame,rows=[];
for(const c of tk.cp)rows.push({index:c.index,frame:live&&c.index===tk.stage?tk.stageFrame:c.frame,active:live&&c.index===tk.stage});
const fin=!tk.stage&&!tk.open?tk.best+TIME_MARGIN:0;
const sig=rows.map((r=>(r.active?"*":"")+r.index+":"+r.frame)).join(",")+"|"+(fin||0)+"|"+tk.stage;
if(sig!==splitSig){
splitSig=sig,splitsEl.textContent="";
const add=(name,frame,active,stale)=>{const row=el("div","pt-replay"),top=el("div","pt-rtop"),tm=el("span","pt-rtime",fmtTime(frame));
if(stale)tm.style.opacity=".5";
top.appendChild(el("span","pt-rname",name)),top.appendChild(tm),row.appendChild(top);
if(active)row.style.background="rgba(255,255,255,.14)";
splitsEl.appendChild(row)};
for(const r of rows)add((r.active?"\u25b8 ":"")+"CP "+r.index,r.frame,r.active,live&&r.index>tk.stage);
if(fin)add(tr("Finish"),fin,!1,!1)}
const p=tk.pass||{step:0,round:0,left:0,total:0};
const line=(tk.stage?"CP "+tk.stage+"/"+(tk.stages-1):tr("Finish"))+(tk.skip?" \u00b7 "+tr("skipping\u2026"):tk.busy&&p.step?" \u00b7 "+tr("step")+" "+p.step+" ms \u00b7 "+tr("pass")+" "+p.round+(tk.aiPhase?"":"/12")+" \u00b7 "+p.left+"/"+p.total+" "+tr("moves left"):" \u00b7 "+tr("measuring\u2026"));
if(progEl.textContent!==line)progEl.textContent=line;
// The stage is drawn only when it can be skipped, so the button never looks live while the
// run is being re-measured.
nextBtn.disabled=!(tk===optSearch&&!!tk.busy&&!!tk.stage&&!tk.skip)};
pane.appendChild(el("div","pt-hint",tr("The optimizer loads the fastest run of the selected board, then moves one input toggle at a time and simulates the run: a change that makes it faster is kept, one that makes it slower or stops it finishing is undone. It stops at the goal or the time limit, when you press Stop, or after it has run through every stage, and leaves the result in the Move editor.")));
pane.appendChild(el("div","pt-hint",tr("The AI pass keeps the algorithm's rules \u2014 every candidate is simulated on the real physics and only a faster run is kept \u2014 but a small neural network, trained online from every simulation in this search, chooses which moves to try and also proposes moves the one-toggle-at-a-time search cannot make: a whole key's toggles moved together, one toggle reversed, a toggle added, or a toggle deleted. Algorithm uses only the original search; AI + Algorithm runs the original passes first, then the AI passes.")));
pane.appendChild(el("div","pt-hint",tr("Checkpoint by checkpoint: the run is tuned in stages \u2014 first only the inputs up to the first checkpoint, then from that result the inputs up to the second, and so on, with the finish as the last stage. A stage is scored by the frame its checkpoint is reached on, so it can tune moves that make the rest of the run slower.")));
branchHintEl=el("div","pt-hint",branchText()),pane.appendChild(branchHintEl);
pane.appendChild(el("div","pt-hint",tr("In AI + Algorithm the original pass and the network take turns in every stage: the sweep of the toggles before the checkpoint comes first, then the network's proposals, and the next stage starts a fresh sweep. No stage can use up another stage's simulations, so every part of the track gets searched.")));
pane.appendChild(el("div","pt-hint",tr("Keep equal times: a change that finishes on exactly the same frame as the run it was tried on is kept instead of undone, so the search can walk sideways at the same time and look for a faster run from there. It simulates more and takes longer.")));
const paintBest=()=>{
if(!moveRun){bestEl.textContent=tr("No run loaded \u2014 press Copy in the Copy run tab.");return}
bestEl.textContent=fmtTime(moveRun.frames)+" \u00b7 "+moveRun.events.length+" "+tr("moves")+" \u00b7 "+trackLabel(moveRun.trackId)+" \u00b7 "+(moveRun.source||"")+" \u00b7 "+tr("official"===moveRun.src?"Official":"Own server")};
sel.addEventListener("change",(()=>{optTrackId=sel.value,say("",!1)}));
startBtn.addEventListener("click",(async ev=>{
ev.preventDefault();
if(optSearch)return;
const id=sel.value||optTrackId;
if(!id)return say(tr("Select a track first."),!0);
optTrackId=id;
const raw=String(goalIn.value||"").trim();
let goal=0;
if(raw){const g=Math.round(Number(raw)*1e3);if(!isFinite(g)||g<1)return say(tr("Goal must be above 0 seconds."),!0);goal=g}
// Read at Start too, so a value typed without leaving the field is used as well.
const lraw=String(limIn.value||"").trim().replace(",",".");
let limitMin=0;
if(lraw){const v=Number(lraw);if(!isFinite(v)||v<0)return say(tr("The time limit must be 0 or more minutes."),!0);limitMin=v}
optLimitMin=limitMin;
startBtn.disabled=!0,stopBtn.disabled=!1,list.textContent="";
try{
if(!moveRun||moveRun.trackId!==id||moveRun.src!==copySrc){say(tr("Loading the best run\u2026"),!0);await loadBestRunFor(id)}
say(tr("Optimizing\u2026"),!0),paintBest();
let lastSay=0;
// A branch is confirmed or dropped after its moves were logged, so the rows of a branch are kept
// for the whole search and rewritten when that happens: a `…` row never stays unconfirmed after
// the search has moved past it. It lives outside the step callback, which runs for every change.
let pending=[];
const resolvePending=(txt,entry)=>{
pending=pending.filter((r=>{
if(r.entry!==entry)return!0;
r.el.textContent=r.base.replace("\u2026 ","")+" \u00b7 "+txt,r.el.style.opacity=".85";
return!1}))};
const token=await optimizeRun(id,goal,(function(tk,step){
const now=Date.now();
// With several runs per checkpoint the log also holds rows of runs that were dropped, so each row
// says which run it belongs to.
const rid=(t=>t&&t.beam>1?"#"+(t.entry+1)+" ":"");
// A stage that was undone says so in the list, so the gains above it are not read as part of
// the run shown on the right.
if(step&&step.branchUndone){
const row=el("div","pt-replay"),top=el("div","pt-rtop"),name=el("span","pt-rname",rid(tk)+(step.cp?"CP"+step.cp+" ":"")+tr("branch undone"));
name.style.opacity=".55",row.title=tr("The moves kept on a branch that did not get the finish back were undone, and the stage went on from where the branch started.");
resolvePending(tr("branch dropped"),tk.entry);
top.appendChild(name),step.dropped&&top.appendChild(el("span","pt-rtime","\u2212"+step.dropped)),row.appendChild(top),list.appendChild(row),list.scrollTop=list.scrollHeight}
else if(step&&step.branch){
const row=el("div","pt-replay"),top=el("div","pt-rtop");
const shift=!step.ai||step.ai===0||step.ai===1;
row.style.opacity=".75",row.title=tr("Won the checkpoint, but the run does not reach the finish from here yet. The search keeps it and tries the next moves from this state; if the finish does not come back soon, the branch is undone.");
const bname=el("span","pt-rname",rid(tk)+"\u2026 "+(step.cp?"CP"+step.cp+" ":"")+(step.key||"")+(shift?" "+(step.delta>0?"+":"")+step.delta+" ms":""));
pending.push({el:bname,base:bname.textContent,entry:tk.entry});
top.appendChild(bname);
top.appendChild(el("span","pt-rtime",fmtTime(step.frame||tk.best)));
row.appendChild(top),list.appendChild(row),list.scrollTop=list.scrollHeight}
else if(step&&step.branchEnd)resolvePending(step.ok?tr("finish back"):tr("branch dropped"),tk.entry);
else if(step&&step.stageUndone){
const row=el("div","pt-replay"),top=el("div","pt-rtop"),name=el("span","pt-rname",rid(tk)+(step.cp?"CP"+step.cp+" ":"")+(step.kept?tr("final check failed"):tr("undone")));
name.style.opacity=".55",row.title=step.kept?tr("The stage's final measurement did not reach the finish, so the search went back to the last state in this stage that does. Moves after it are dropped, moves before it are in the run."):tr("The moves this stage kept were undone: the tuned run no longer reaches the finish.");
// A branch is never part of the state the stage keeps: its states were the ones that did not
// finish, so they are gone from the run whichever way this rollback went.
resolvePending(tr("branch dropped"),tk.entry);
top.appendChild(name),step.dropped&&top.appendChild(el("span","pt-rtime","\u2212"+step.dropped)),row.appendChild(top),list.appendChild(row),list.scrollTop=list.scrollHeight}
else if(step&&step.revoked){
const row=el("div","pt-replay"),top=el("div","pt-rtop");
const shift=!step.ai||step.ai===0||step.ai===1;
row.style.opacity=".55",row.title=tr("Won the checkpoint but the run no longer finishes, so the move was undone.");
top.appendChild(el("span","pt-rname",rid(tk)+"\u00d7 "+(step.cp?"CP"+step.cp+" ":"")+(step.key||"")+(shift?" "+(step.delta>0?"+":"")+step.delta+" ms":"")));
top.appendChild(el("span","pt-rtime",fmtTime(step.frame||tk.best)));
row.appendChild(top),list.appendChild(row),list.scrollTop=list.scrollHeight}
else if(step&&step.kept){
const row=el("div","pt-replay"),top=el("div","pt-rtop");
const tag=step.ai===1?"\u29c9 ":step.ai===2?"\u21c4 ":step.ai===3?"\u2295 ":step.ai===4?"\u2296 ":"";
const shift=!step.ai||step.ai===0||step.ai===1;
top.appendChild(el("span","pt-rname",rid(tk)+(step.tie?"= ":"")+(step.cp?"CP"+step.cp+" ":"")+tag+step.key+(shift?" "+(step.delta>0?"+":"")+step.delta+" ms":"")+(step.repaired?" \u00b7 "+tr("finish back"):"")));
top.appendChild(el("span","pt-rtime",fmtTime((step.frame||tk.best)+(step.cp?0:TIME_MARGIN))));
step.repaired&&resolvePending(tr("finish back"),tk.entry);
row.appendChild(top),list.appendChild(row),list.scrollTop=list.scrollHeight,paintBest()}
else if(!step&&now-lastSay<250)return;
lastSay=now;
paintTas(tk);
const secs=Math.max(0,Math.round((now-tk.start)/1e3));
say(tr("Simulated ")+tk.sims+" \u00b7 "+Math.round(tk.rate.rate||0)+" "+tr("runs/min")+" \u00b7 "+tr("best")+" "+fmtTime(tk.best+TIME_MARGIN)+(tk.aiOn&&tk.ai?" \u00b7 AI "+tk.ai.samples:"")+(tk.stages>1?" \u00b7 "+(tk.stage?"CP "+tk.stage+"/"+(tk.stages-1):tr("Finish")):"")+(tk.goal?" \u00b7 "+tr("goal")+" "+fmtTime(tk.goal):"")+" \u00b7 "+secs+" s",!0);
}),tasOn,limitMin,optTasFast);
paintTas(token);
const secs=Math.max(1,Math.round((Date.now()-token.start)/1e3));
// What the search actually handed over: the moves still in the run and the time they gained. A
// checkpoint stage that was undone keeps its log rows, so the raw log count would claim gains
// the run does not have.
// With several runs per checkpoint the log holds rows of runs that are not the record, so the
// ledger (kept, equal times, discarded) only means something for a single run: a beam reports the
// moves the record actually has instead.
const beam=token.beam>1;
let kept=0,same=0,lost=0;
if(beam)kept=moveRun.events.length;
else for(const e of token.log)e.dead?lost++:(kept++,e.tie&&same++);
const gain=token.base-(token.best+TIME_MARGIN);
say((token.met?tr("Goal reached \u2014 "):token.open?tr("The tuned run no longer reaches the finish \u2014 stopped at "):token.timedOut?tr("Time limit reached \u2014 stopped at "):token.stop?tr("Stopped at "):tr("Search finished \u2014 stopped at "))+fmtTime(token.best+TIME_MARGIN)+" \u00b7 "+kept+" "+tr(beam?"moves":"moves kept")+(same?" ("+same+" "+tr("same time")+")":"")+(lost?" \u00b7 "+lost+" "+tr("discarded"):"")+(token.beam>1?" \u00b7 "+token.beam+" "+tr("runs per checkpoint"):"")+(gain>0?" \u00b7 +"+gain+" ms":gain<0?" \u00b7 "+gain+" ms":" \u00b7 "+tr("no gain"))+" \u00b7 "+token.sims+" "+tr("simulations")+" \u00b7 "+Math.round(token.sims/(secs/60))+" "+tr("runs/min")+" \u00b7 "+secs+" s",!0);
}catch(err){say(tr("Optimization failed: ")+((err&&err.message)||err),!0)}
finally{startBtn.disabled=!1,stopBtn.disabled=!0,nextBtn.disabled=!0,paintBest();
try{tabHooks["Move editor"]&&tabHooks["Move editor"]()}catch(e){}}
}));
stopBtn.addEventListener("click",(ev=>{ev.preventDefault();if(optSearch)optSearch.stop=!0,stopBtn.disabled=!0}));
// A run loaded from the Copy tab may be a community track that was not in the list when the
// tab was built; add it and follow it, so Start works on the run the editor holds.
tabHooks.Optimize=()=>{refreshSrc&&refreshSrc();
for(const id of [moveRun&&moveRun.trackId,curTrack.id]){
if(!id||Array.prototype.some.call(sel.options,(o=>o.value===id)))continue;
const o=document.createElement("option");o.value=id,o.textContent=trackLabel(id),sel.appendChild(o)}
if(moveRun&&moveRun.trackId&&sel.value!==moveRun.trackId)sel.value=moveRun.trackId;
optTrackId=sel.value||"",paintBest()};
paintBest()}
window.__ptOptProbe=()=>optSearch?{track:optTrackId,sims:optSearch.sims,best:optSearch.best,goal:optSearch.goal,log:optSearch.log.length,rate:Math.round(optSearch.rate.rate||0),cp:optSearch.cp.length,stage:optSearch.stage,stages:optSearch.stages,open:!!optSearch.open,stageFrame:optSearch.stageFrame,step:optSearch.pass.step,round:optSearch.pass.round,left:optSearch.pass.left,total:optSearch.pass.total,tried:optSearch.tried,busy:!!optSearch.busy,skip:!!optSearch.skip,mode:optSearch.mode,ties:!!optSearch.ties,tasFast:!!optSearch.tasFast,beam:optSearch.beam,beamI:optSearch.beamI,entry:optSearch.entry,recordEntry:optSearch.recordEntry,aiOn:!!optSearch.aiOn,aiSamples:optSearch.ai?optSearch.ai.samples:0,aiLoss:optSearch.ai?+((optSearch.ai.net.loss||0).toFixed(5)):0,aiKind:optSearch.log.length?optSearch.log[optSearch.log.length-1].ai:null,splits:optSearch.cp.map((c=>c.index+":"+c.frame)).join(",")}:null;
Object.assign(DE,{"Always keep the fastest checkpoint split":"Immer den schnellsten Checkpoint-Split behalten","Not recommended \u2014 a checkpoint stage then keeps every move that crosses its checkpoint sooner, even when the rest of the run gets slower or stops reaching the finish. The split gets faster, the overall time can get worse, and the run can be left not finishing; turn it off to undo moves that break the finish.":"Nicht empfohlen \u2014 eine Checkpoint-Etappe beh\u00e4lt dann jede Bewegung, die ihren Checkpoint fr\u00fcher erreicht, auch wenn der Rest der Fahrt langsamer wird oder das Ziel nicht mehr erreicht. Der Split wird schneller, die Gesamtzeit kann schlechter werden, und die Fahrt kann ohne Ziel enden; ausschalten, um Bewegungen r\u00fcckg\u00e4ngig zu machen, die das Ziel kaputt machen.","branch undone":"Zweig verworfen","branch dropped":"Zweig verworfen","Runs per checkpoint (advanced)":"L\u00e4ufe pro Checkpoint (erweitert)","runs per checkpoint":"L\u00e4ufe pro Checkpoint","How many runs are kept after every checkpoint. The next checkpoint is tuned from each of them and the best are kept again, until the finish; it multiplies the simulations by this number.":"Wie viele L\u00e4ufe nach jedem Checkpoint behalten werden. Der n\u00e4chste Checkpoint wird von jedem dieser L\u00e4ufe aus optimiert und wieder die besten behalten, bis zum Ziel; das vervielfacht die Simulationen mit dieser Zahl.","Runs per checkpoint: after a checkpoint's moves are tuned, the fastest runs that still finish are saved \u2014 as many as the slider says \u2014 and the next checkpoint is tuned from each of them. The best of those are saved again, and so on through the last checkpoint and the finish stage, so the search follows several lines of the run at once; the fastest run overall is left in the Move editor. It multiplies the simulations by that number.":"L\u00e4ufe pro Checkpoint: nachdem die Bewegungen eines Checkpoints optimiert sind, werden die schnellsten L\u00e4ufe, die noch ins Ziel kommen, gespeichert \u2014 so viele, wie der Regler sagt \u2014 und der n\u00e4chste Checkpoint wird von jedem dieser L\u00e4ufe aus optimiert. Davon werden wieder die besten gespeichert, und so weiter bis zum letzten Checkpoint und zur Ziel-Etappe; die Suche verfolgt also mehrere Linien der Fahrt gleichzeitig. Der schnellste Lauf insgesamt bleibt im Move-Editor.","Checkpoint stages check every kept move against the whole run: a move that wins its checkpoint but stops the run reaching the finish is kept as a branch, and the next moves are tried from it, because one of them can put the finish back. A branch that has not got the finish back after {n} kept moves is undone, so the stage gives back the last state that both wins the checkpoint and still finishes. It costs one extra simulation per kept move.":"Checkpoint-Etappen pr\u00fcfen jede behaltene Bewegung an der ganzen Fahrt: gewinnt eine Bewegung ihren Checkpoint, aber die Fahrt erreicht das Ziel nicht mehr, wird sie als Zweig behalten und die n\u00e4chsten Bewegungen von dort aus probiert, weil eine davon das Ziel wieder erreichbar machen kann. Ein Zweig, der das Ziel nach {n} behaltenen Bewegungen noch nicht zur\u00fcckgebracht hat, wird zur\u00fcckgenommen \u2014 die Etappe gibt dann den letzten Stand zur\u00fcck, der den Checkpoint gewinnt und noch ins Ziel kommt. Das kostet eine zus\u00e4tzliche Simulation pro behaltener Bewegung.","The moves kept on a branch that did not get the finish back were undone, and the stage went on from where the branch started.":"Die Bewegungen eines Zweigs, der das Ziel nicht zur\u00fcckgebracht hat, wurden zur\u00fcckgenommen, und die Etappe lief von dort weiter, wo der Zweig begann.","Won the checkpoint, but the run does not reach the finish from here yet. The search keeps it and tries the next moves from this state; if the finish does not come back soon, the branch is undone.":"Gewinnt den Checkpoint, aber die Fahrt erreicht von hier aus das Ziel noch nicht. Die Suche beh\u00e4lt die Bewegung und probiert die n\u00e4chsten von diesem Stand aus; kommt das Ziel nicht bald zur\u00fcck, wird der Zweig zur\u00fcckgenommen.","finish back":"Ziel wieder erreicht","Won the checkpoint but the run no longer finishes, so the move was undone.":"Gewinnt den Checkpoint, aber die Fahrt erreicht das Ziel nicht mehr \u2014 die Bewegung wurde zur\u00fcckgenommen.","Checkpoint stages check every kept move against the whole run: a move that wins its checkpoint but stops the run reaching the finish is kept as a branch, and the next moves are tried from it, because one of them can put the finish back. A branch that has not got the finish back after 8 kept moves is undone, so the stage gives back the last state that both wins the checkpoint and still finishes. It costs one extra simulation per kept move.":"Checkpoint-Etappen pr\u00fcfen jede behaltene Bewegung an der ganzen Fahrt: gewinnt eine Bewegung ihren Checkpoint, aber die Fahrt erreicht das Ziel nicht mehr, wird sie als Zweig behalten und die n\u00e4chsten Bewegungen von dort aus probiert, weil eine davon das Ziel wieder erreichbar machen kann. Ein Zweig, der das Ziel nach 8 behaltenen Bewegungen noch nicht zur\u00fcckgebracht hat, wird zur\u00fcckgenommen \u2014 die Etappe gibt dann den letzten Stand zur\u00fcck, der den Checkpoint gewinnt und noch ins Ziel kommt. Das kostet eine zus\u00e4tzliche Simulation pro behaltener Bewegung.","In AI + Algorithm the original pass and the network take turns in every stage: the sweep of the toggles before the checkpoint comes first, then the network's proposals, and the next stage starts a fresh sweep. No stage can use up another stage's simulations, so every part of the track gets searched.":"Bei KI + Algorithmus wechseln sich in jeder Etappe der urspr\u00fcngliche Durchlauf und das Netz ab: zuerst der Durchlauf \u00fcber die Schalter vor dem Checkpoint, dann die Vorschl\u00e4ge des Netzes, und die n\u00e4chste Etappe beginnt mit einem neuen Durchlauf. Keine Etappe kann die Simulationen einer anderen verbrauchen, also wird jeder Teil der Strecke durchsucht.","final check failed":"Schlusspr\u00fcfung fehlgeschlagen","The stage's final measurement did not reach the finish, so the search went back to the last state in this stage that does. Moves after it are dropped, moves before it are in the run.":"Die Schlussmessung der Etappe erreichte das Ziel nicht, also ging die Suche auf den letzten Stand dieser Etappe zur\u00fcck, der es erreicht. Bewegungen danach sind verworfen, die davor sind in der Fahrt.","moves kept":"Bewegungen behalten","same time":"gleiche Zeit","discarded":"verworfen","no gain":"kein Gewinn","undone":"zur\u00fcckgenommen","The moves this stage kept were undone: the tuned run no longer reaches the finish.":"Die Bewegungen dieser Etappe wurden zur\u00fcckgenommen: die optimierte Fahrt erreicht das Ziel nicht mehr.","Copy to clipboard":"In die Zwischenablage kopieren","Import":"Importieren","Paste a copied run here":"Kopierte Fahrt hier einf\u00fcgen","Copied to clipboard.":"In die Zwischenablage kopiert.","Could not copy \u2014 the text is in the field, select and copy it.":"Kopieren fehlgeschlagen \u2014 der Text steht im Feld, markiere und kopiere ihn.","That text is not a run.":"Dieser Text ist keine Fahrt.","Imported a run of ":"Fahrt importiert: ","Submit to":"Senden an","Submits to ":"Sendet an ","pasted run":"eingef\u00fcgte Fahrt"});
// A run as text: enough to rebuild it here or in another browser, and to submit it again.
function runToText(){
if(!moveRun)return"";
return JSON.stringify({polyMod:1,trackId:moveRun.trackId,frames:moveRun.frames,recording:encodeMoves(moveRun.events),source:moveRun.source||"",carStyle:moveRun.carStyle||"",cheatSpeed:moveRun.cheatSpeed,cheatGrip:moveRun.cheatGrip,src:moveRun.src||"mine"})}
function loadRunText(text){
let d;
try{d=JSON.parse(String(text||"").trim())}catch(e){throw new Error(tr("That text is not a run."))}
const frames=d&&Math.floor(Number(d.frames));
if(!d||"object"!=typeof d||"string"!=typeof d.recording||!d.recording||"string"!=typeof d.trackId||!d.trackId||!isFinite(frames)||frames<1)throw new Error(tr("That text is not a run."));
loadRun({trackId:d.trackId,source:d.source||tr("pasted run"),frames:frames,recording:d.recording,carStyle:d.carStyle||(ownProfile()||{}).carStyle||"",cheatSpeed:d.cheatSpeed,cheatGrip:d.cheatGrip,src:"official"===d.src?"official":"mine"});
return frames}
// Clipboard first, then a hidden textarea for browsers that refuse the async API.
async function copyToClipboard(text){
try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(text);return!0}}catch(e){}
try{const ta=document.createElement("textarea");ta.value=text;ta.style.cssText="position:fixed;left:-9999px;top:0";document.body.appendChild(ta),ta.select();const ok=document.execCommand("copy");return ta.remove(),!!ok}catch(e){return!1}}

/* ---------- Brain: the AI driver (line driver) and its in-page trainer ---------- */
// Driver v5 learns a racing line from a finished run: the run is replayed on the game's own
// physics and its line, speed and steering keys become a path. While driving, the worker's
// inlined copy (tools/ptphysics/brain.mjs) follows that path, holds the speed the run had there
// scaled by a learned speed factor, and steers with a mix of the seed run's own steering and a
// correction toward a look-ahead point. A pulse accumulator turns that mix into smooth key
// presses. The trainer tunes the controller settings by driving whole laps in the game's
// worker. Training runs here in the page, so it works in the desktop app and the website
// without Node or Python. Every better run is kept as a replay in the brain store (and in a local
// copy), so the AI's progress can always be watched in the list below.
const BRAIN_URL_KEY="ptBrainUrl",BRAIN_DEFAULT="https://polytrack-brain-jnt5kv-preview.freebuff.site";
const brainBase=()=>{try{const v=localStorage.getItem(BRAIN_URL_KEY);return v&&v.trim()?v.trim().replace(/\/+$/,""):BRAIN_DEFAULT}catch(e){return BRAIN_DEFAULT}};
const BPARAM_NAMES=["look","speed","dead","brake","hold"];
const BPARAM_BOUNDS={look:[4,120],speed:[0.25,1.4],dead:[0.01,0.5],brake:[0,0.6],hold:[0,0.9]};
const BPARAM_DEFAULTS={look:25,speed:1,dead:0.06,brake:0.08,hold:0.4};
const BRAIN_PAIRS=5,BRAIN_HISTORY=10,BRAIN_LOCAL="ptBrainLocal_";
window.__ptBrainOn=!1;window.__ptBrainPending=null;
let brainTrain=null;
Object.assign(DE,{"Train":"Trainieren","Stop training":"Training stoppen","Stopping\u2026":"Stoppt\u2026","Training":"Training","generation":"Generation","improved":"verbessert","no gain":"kein Gewinn","new best run":"neue Bestzeit","best lap":"beste Runde","path points":"Pfadpunkte","local copy":"lokale Kopie","Progress":"Fortschritt","No AI replay stored yet.":"Noch keine KI-Wiederholung gespeichert.","Replay the AI's best run":"Die beste Fahrt der KI wiedergeben","Load the best run for this track":"Die beste Fahrt dieser Strecke laden","Loading the fastest finished run for this track\u2026":"Die schnellste Fahrt im Ziel wird geladen\u2026","Train from the seed run again":"Neu aus der Startfahrt lernen","Learning the line from a finished run\u2026":"Die Linie wird aus einer Fahrt im Ziel gelernt\u2026","The stored driver is from an older version \u2014 press Train to build the new one.":"Der gespeicherte KI-Fahrer ist von einer \u00e4lteren Version \u2014 dr\u00fccke Trainieren, um einen neuen zu bauen.","That run is too short to learn a line from.":"Diese Fahrt ist zu kurz, um eine Linie daraus zu lernen.","No finished run reproduces with the current car speed and grip \u2014 set Cheats to a board run's speed and grip, or drive a finished run yourself, then train again.":"Keine Fahrt im Ziel l\u00e4sst sich mit der aktuellen Autogeschwindigkeit und dem aktuellen Grip nachfahren \u2014 stelle die Cheats auf Tempo und Grip einer Ranglisten-Fahrt ein oder fahre selbst eine Fahrt bis ins Ziel, dann trainiere erneut.","Trying seed run ":"Startfahrt wird versucht: ","The brain was trained at a different car grip \u2014 set Cheats to that grip first.":"Der KI-Fahrer wurde mit anderem Grip trainiert \u2014 stelle die Cheats zuerst auf diesen Grip ein.","No finished run to learn from yet. Drive one on this track, or open its leaderboard, then train again.":"Noch keine Fahrt im Ziel zum Lernen. Fahre eine auf dieser Strecke oder \u00f6ffne ihre Rangliste und trainiere dann erneut.","Training needs the game's simulation worker \u2014 start a race on this track once, then try again.":"Training braucht den Simulations-Worker des Spiels \u2014 starte einmal ein Rennen auf dieser Strecke und versuche es dann erneut.","The simulation worker did not answer \u2014 start a race on this track once, then try again.":"Der Simulations-Worker antwortete nicht \u2014 starte einmal ein Rennen auf dieser Strecke und versuche es dann erneut.","Brain store unreachable \u2014 using the copy on this machine.":"KI-Speicher nicht erreichbar \u2014 die Kopie auf diesem Ger\u00e4t wird benutzt.","Brain store save failed: ":"KI-Speicher konnte nicht speichern: ","The AI driver follows a line learned from a finished run: the run is replayed on the game's own physics, and the trainer tunes how the driver follows it by driving whole laps in the game's worker. Every new best run is stored as a replay below. Training works in the desktop app and the website; start a race once after opening the game so its physics worker is ready.":"Der KI-Fahrer folgt einer Linie, die aus einer Fahrt im Ziel gelernt wird: die Fahrt wird auf der Physik des Spiels nachgespielt, und das Training stellt ein, wie der Fahrer ihr folgt, indem es ganze Runden im Worker des Spiels f\u00e4hrt. Jede neue Bestzeit wird unten als Wiederholung gespeichert. Training funktioniert in der Desktop-App und auf der Website; starte nach dem \u00d6ffnen des Spiels einmal ein Rennen, damit sein Physik-Worker bereit ist.","AI driver":"KI-Fahrer","Brain released \u2014 the driver pressed nothing, so the car is yours again; it drives again when a new race starts":"KI-Fahrer freigegeben \u2014 der Fahrer hat nichts gedr\u00fcckt, das Auto ist wieder deins; beim n\u00e4chsten Rennen f\u00e4hrt er wieder","Brain armed \u2014 start the race on this track and the driver steers your car":"KI-Fahrer bereit \u2014 starte das Rennen auf dieser Strecke, dann steuert der Fahrer dein Auto"});
function brainIsDriver(b){return !!(b&&6===b.version&&Array.isArray(b.px)&&b.px.length>1&&Array.isArray(b.pz)&&Array.isArray(b.pv))}
function brainClamp(v,lo,hi){return v<lo?lo:v>hi?hi:v}
function brainParamClamp(p){const out={};for(const k of BPARAM_NAMES){const lim=BPARAM_BOUNDS[k];let v=Number(p&&p[k]);if(!isFinite(v))v=BPARAM_DEFAULTS[k];out[k]=brainClamp(v,lim[0],lim[1])}return out}
function brainNormalize(b){if(!brainIsDriver(b))return null;if(b.pz.length<b.px.length||b.pv.length<b.px.length)return null;if(!Array.isArray(b.pk))b.pk=[];b.p=brainParamClamp(b.p);b.s=-1===b.s?-1:1;if(!isFinite(b.bestPct))b.bestPct=0;if(!Array.isArray(b.history))b.history=[];return b}
function brainPerturb(center,dir,sigma){const out={};for(const k of BPARAM_NAMES){const lim=BPARAM_BOUNDS[k],c=Number(center[k])||BPARAM_DEFAULTS[k];out[k]=brainClamp(c+sigma*(lim[1]-lim[0])*(dir[k]||0),lim[0],lim[1])}return out}
function brainGauss(){let u=0,v=0;while(!u)u=Math.random();while(!v)v=Math.random();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)}
function brainChip(note){
let c=document.getElementById("pt-brain");
if(!c){c=document.createElement("div");c.id="pt-brain";c.style.cssText="position:fixed;left:50%;transform:translateX(-50%);bottom:52px;z-index:2147483646;display:flex;gap:8px;align-items:center;padding:6px 10px;border-radius:6px;background:rgba(46,17,82,.94);color:#fff;font:13px/1.4 inherit;box-shadow:0 6px 18px rgba(0,0,0,.45);max-width:min(92vw,560px)";document.body.appendChild(c)}
c.textContent="";
const t=document.createElement("span");t.textContent=note;c.appendChild(t);
const live=document.createElement("span");live.id="pt-brain-live";live.style.cssText="opacity:.8;white-space:nowrap";c.appendChild(live);
const b=document.createElement("button");b.type="button";b.textContent=tr("Stop");
b.style.cssText="padding:2px 8px;border:0;border-radius:3px;background:rgba(255,255,255,.16);color:#fff;font:inherit;cursor:pointer;white-space:nowrap";
b.addEventListener("click",(e=>{e.preventDefault();brainOff()}));c.appendChild(b);
}
let brainTimer=0;
function brainTimerOff(){if(brainTimer){clearInterval(brainTimer);brainTimer=0}}
// What the worker is pressing right now, asked from the worker itself: key presses are only
// posted when they change, so a driver that holds nothing forever posts nothing at all and the
// track cannot tell that apart from a race that has not started. Twelve polls of silence (the
// 250 ms timer, so three seconds) while a car is running is a dead driver, not a slow one: the
// car goes back to the keyboard, and the driver stays armed for the next race.
function brainLive(){
const node=document.getElementById("pt-brain-live");if(!node)return;
try{if(window.__ptSimWorker&&window.__ptRawPost)window.__ptRawPost.call(window.__ptSimWorker,{ptBrainAsk:1})}catch(e){}
const now=window.__ptBrainNow||null,ack=window.__ptBrainReleased?tr("released"):window.__ptBrainAck===!0?tr("worker: live"):window.__ptBrainAck===!1?tr("worker: no network"):tr("worker: no reply");
let where=tr("no keys yet");
if(now){const keys=["up","right","down","left"].filter(((k,i)=>Number(now.keys||0)&(1<<i)));
where="frame "+now.frame+" \u00b7 "+Math.round(Number(now.prog)||0)+"% \u00b7 "+(now.finished?tr("finished"):keys.length?keys.join("+"):tr("no keys"))}
node.textContent=ack+" \u00b7 "+where;
if(now&&!now.finished)window.__ptBrainSilent=now.keys?0:(window.__ptBrainSilent||0)+1;else window.__ptBrainSilent=0;
if((window.__ptBrainSilent||0)>=12&&!window.__ptBrainReleased)brainRelease();
}
// Stop holding the car, but stay armed: the mod re-posts the driver on the next race's car, so
// the start after this one is driven again. Pressing Stop in the chip disarms it properly.
function brainRelease(){
if(!window.__ptBrainOn||window.__ptBrainReleased)return;
window.__ptBrainReleased=!0;window.__ptBrainSilent=0;
try{if(window.__ptSimWorker&&window.__ptRawPost)window.__ptRawPost.call(window.__ptSimWorker,{ptBrain:null})}catch(e){}
try{console.warn("[pt brain] the driver pressed nothing for three seconds - released the car, still armed for the next race")}catch(e){}
brainChip(tr("Brain released \u2014 the driver pressed nothing, so the car is yours again; it drives again when a new race starts"));
brainLive();
}
function brainOff(){
window.__ptBrainOn=!1;window.__ptBrainPending=null;brainTimerOff();
try{if(window.__ptSimWorker&&window.__ptRawPost)window.__ptRawPost.call(window.__ptSimWorker,{ptBrain:null})}catch(e){}
const c=document.getElementById("pt-brain");if(c)c.remove();
}
function brainArm(brain){
window.__ptBrainOn=!0;
window.__ptBrainPending={v:6,px:brain.px,pz:brain.pz,pv:brain.pv,pk:Array.isArray(brain.pk)?brain.pk:[],p:brainParamClamp(brain.p),s:-1===brain.s?-1:1};
// One driver at a time: the worker asks the AI first, but a leftover recording would take
// over again the moment the AI is stopped.
try{autoOff()}catch(e){}
window.__ptBrainAck=null;window.__ptBrainNow=null;window.__ptBrainSilent=0;window.__ptBrainReleased=!1;
try{if(window.__ptSimWorker&&window.__ptRawPost)window.__ptRawPost.call(window.__ptSimWorker,{ptBrain:window.__ptBrainPending})}catch(e){}
brainChip(tr("Brain driving")+" \u2014 "+tr("Brain armed \u2014 start the race on this track and the driver steers your car"));
brainTimerOff();brainLive();brainTimer=setInterval(brainLive,250);
}
window.__ptBrainReady=function(ok){window.__ptBrainAck=!!ok;if(ok){window.__ptBrainReleased=!1;window.__ptBrainSilent=0}try{console.log("[pt brain] worker has the driver:",!!ok)}catch(e){}try{brainLive()}catch(e){}};
function brainInfo(meta){
const b=meta.brain||{},best=meta.bestMs||b.bestMs||0;
let s=(meta.runs||b.runs||0)+" "+tr("runs")+" \u00b7 "+(best?tr("best")+" "+fmtTime(best):tr("no finished run yet"));
if(brainIsDriver(b))s+=" \u00b7 "+b.px.length+" "+tr("path points");
return s}
async function fetchBrain(base,trackId){
const r=await fetch(base+"/v1/brain?trackId="+encodeURIComponent(trackId),{cache:"no-store"});
if(!r.ok)throw new Error("http "+r.status);
const d=await r.json(),b=d&&d.brain;
if(!b||!Array.isArray(b.px)||b.px.length<2)throw new Error(tr("no brain stored for this track"));
return d;
}
async function pushBrain(base,trackId,brain){
const res=await fetch(base+"/v1/brain",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({trackId:trackId,brain:brain,runs:brain.runs||0,bestMs:brain.bestMs||null})});
if(!res.ok)throw new Error("http "+res.status);
return res.json().catch((()=>null))}
function brainCacheGet(id){try{const t=localStorage.getItem(BRAIN_LOCAL+id);return t?JSON.parse(t):null}catch(e){return null}}
function brainCachePut(id,brain){try{localStorage.setItem(BRAIN_LOCAL+id,JSON.stringify({trackId:id,brain:brain,runs:brain.runs||0,bestMs:brain.bestMs||null,local:1}))}catch(e){}}
// One whole run of a candidate (or a trace of the seed run) through the worker's fast Verify
// path. The worker replies with the Verify result, then answers {ptTrainDump:1} with the log
// the trainer hook collected; the dump also clears the worker's training mode again.
async function brainSim(worker,trackId,trainMsg,recording,targetFrames){
const td=await simTrack(trackId),carId=610000+Math.floor(90000*Math.random());
return new Promise((function(resolve,reject){
let reply=null;
const to=setTimeout((function(){cleanup();reject(new Error(tr("The simulation worker did not answer \u2014 start a race on this track once, then try again.")))}),90000);
function cleanup(){clearTimeout(to);worker.removeEventListener("message",on);worker.removeEventListener("error",onErr)}
function onErr(){cleanup();reject(new Error(tr("The simulation worker did not answer \u2014 start a race on this track once, then try again.")))}
function on(ev){const d=ev&&ev.data;if(!d)return;
if(!reply){if(d.messageType===SIM_VERIFY_RESULT&&d.carId===carId){reply=d;try{worker.postMessage({ptTrainDump:1})}catch(e){cleanup();reject(e)}}return}
if(d.ptTrainDump){cleanup();resolve({reply:reply,dump:d.ptTrainDump})}}
worker.addEventListener("message",on);worker.addEventListener("error",onErr);
try{
worker.postMessage({ptTrain:trainMsg});
worker.postMessage({messageType:SIM_VERIFY,mountainVertices:td.mv.vertices,mountainOffset:{x:td.mv.offset.x,y:td.mv.offset.y,z:td.mv.offset.z},trackData:td.save,carId:carId,carRecording:recording,targetFrames:Math.max(2,Math.floor(targetFrames))});
}catch(e){cleanup();reject(e)}
}))}
// Smaller is better. Every finished run beats every unfinished one, however far it got, and a
// finished run is scored by its time alone.
function brainScore(reply,progress){const frames=Math.max(0,Math.round(Number(reply&&reply.frames)||0));if(reply&&reply.finished)return Math.max(1,frames);const p=Math.max(0,Math.min(1,Number(progress)||0));return 1e7-1e6*p-Math.min(frames,120000)/1000}
function brainMs(reply){return Math.max(1,Math.round(Number(reply&&reply.frames)||0)-1)}
function brainRecordingFromCtl(ctl){
let prev=0;const ev=[];
for(const row of ctl||[]){if(!Array.isArray(row)||row.length<2)continue;const f=Math.max(0,Math.round(row[0])),bits=row[1]|0,d=bits^prev;
if(1&d)ev.push({f:f,k:"up",on:!!(1&bits)});
if(2&d)ev.push({f:f,k:"right",on:!!(2&bits)});
if(4&d)ev.push({f:f,k:"down",on:!!(4&bits)});
if(8&d)ev.push({f:f,k:"left",on:!!(8&bits)});
prev=bits}
return encodeMoves(ev)}
// Turns the trace log ([frame, x, z, speed, keys, yaw]) into the stored line and speed profile.
// The steering sign is read from the run itself: which way the car turned while right was held.
function brainPathFromTrace(log){
const px=[],pz=[],pv=[],pk=[];
for(const row of log||[]){if(!Array.isArray(row)||row.length<6)continue;const x=Number(row[1]),z=Number(row[2]);if(!isFinite(x)||!isFinite(z))continue;px.push(Math.round(x*100)/100);pz.push(Math.round(z*100)/100);pv.push(Math.max(0,Math.round((Number(row[3])||0)*10)/10));pk.push(Number(row[4])&15)}
if(px.length<8)throw new Error(tr("That run is too short to learn a line from."));
let acc=0;
for(let i=1;i<log.length;i++){const a=log[i-1],b=log[i];if(!Array.isArray(a)||!Array.isArray(b)||b.length<6||a.length<6)continue;let dy=Number(b[5])-Number(a[5]);if(!isFinite(dy))continue;while(dy>Math.PI)dy-=2*Math.PI;while(dy<-Math.PI)dy+=2*Math.PI;const right=!!(a[4]&2),left=!!(a[4]&8);if(right&&!left)acc+=dy;else if(left&&!right)acc-=dy}
return {px:px,pz:pz,pv:pv,pk:pk,s:acc<0?-1:1}}
// The physics a run must reproduce in: the game builds its physics module once at launch with
// the Car speed the Cheats tab had then, and every worker message carries the current grip.
// A board run recorded at another speed or grip cannot be replayed here; a run driven on this
// machine can. So the seed search tries board runs that match first, then local runs, then the
// rest, and keeps the first run that reaches the finish in the worker.
function brainPhysicsNow(){
let speed=1,grip=1;
try{const ack=window.__ptAckStats,f=ack&&+ack.factor;if(isFinite(f)&&f>0)speed=f}catch(e){}
if(speed===1){try{speed=Math.max(1,Math.min(4,+cheatState().speed||1))}catch(e){}}
try{const g=+cheatState().grip;if(isFinite(g)&&g>0)grip=g}catch(e){}
return {speed:speed,grip:grip}}
async function brainBoardRuns(base,trackId){
try{
const d=await apiJsonAt(base,"leaderboard?version=0.6.3&trackId="+encodeURIComponent(trackId)+"&skip=0&amount=100&onlyVerified=true");
const rows=(d&&d.entries)||[],out=[];
for(const en of rows){const f=Math.floor(Number(en.frames))||0;if(f>0&&null!=en.id)out.push({base:base,id:en.id,frames:f,speed:Math.max(1,Math.min(4,+en.cheatSpeed||1)),grip:+en.cheatGrip>0?+en.cheatGrip:1})}
return out}catch(e){return []}}
async function brainSeedCandidates(trackId){
const bases=[];for(const b of [copyBase(),PUBLIC_HOME,APIBASE])if(b&&-1===bases.indexOf(b))bases.push(b);
const lists=await Promise.all(bases.map((b=>brainBoardRuns(b,trackId))));
const all=[],seen={};
for(const l of lists)for(const c of l){const k=c.base+"|"+c.id;if(seen[k])continue;seen[k]=1;all.push(c)}
all.sort(((a,b)=>a.frames-b.frames));
return all}
async function brainSeedRun(worker,trackId,ui){
const now=brainPhysicsNow(),board=await brainSeedCandidates(trackId);
const fit=[],rest=[];
for(const c of board)(c.speed===now.speed&&c.grip===now.grip?fit:rest).push(c);
const local=[];
try{for(const it of listRecords()){if(it.id!==trackId||!it.recording||null==it.frames)continue;const f=Math.floor(Number(it.frames)||0);if(f>0)local.push({local:1,recording:it.recording,frames:f})}}catch(e){}
local.sort(((a,b)=>a.frames-b.frames));
const cands=fit.concat(local,rest),maxTry=8;
if(!cands.length)throw new Error(tr("No finished run to learn from yet. Drive one on this track, or open its leaderboard, then train again."));
let tried=0;
for(let i=0;i<cands.length&&tried<maxTry;i++){
const c=cands[i];
let rec=c.recording||"",frames=c.frames;
if(!rec){try{const d=await apiJsonAt(c.base,"recordings?version=0.6.3&ids="+encodeURIComponent(c.id)),r=d&&d[0];if(r&&"string"==typeof r.recording&&r.recording){rec=r.recording;frames=Math.max(1,Math.floor(Number(c.frames||r.frames)||1))}}catch(e){}}
if(!rec)continue;
tried++;
ui&&ui.say&&ui.say(tr("Trying seed run ")+tried+" / "+Math.min(maxTry,cands.length)+" \u2026",!1);
try{
const t=await brainTrainTrace(worker,trackId,rec,frames);
return {path:t.path,frames:t.frames,recording:rec,template:{cheatSpeed:now.speed,cheatGrip:now.grip}}}catch(e){}
}
throw new Error(tr("No finished run reproduces with the current car speed and grip \u2014 set Cheats to a board run's speed and grip, or drive a finished run yourself, then train again.")+" ("+tr("Car speed")+" "+now.speed+"\u00d7, "+tr("Car grip")+" "+now.grip+"\u00d7)")}
async function brainTrainTrace(worker,trackId,recording,frames){
const cap=Math.max(30000,Math.floor(frames*1.2)+2000);
const stride=Math.max(5,Math.ceil((frames+1000)/6000));
const r=await brainSim(worker,trackId,{mode:"trace",stride:stride},recording,cap);
if(!r.reply.finished)throw new Error(tr("The seed run did not finish in the game's physics \u2014 try another run."));
const path=brainPathFromTrace(r.dump.log);
return {path:path,frames:brainMs(r.reply),stride:stride}}
async function brainTrainDrive(worker,trackId,brain,params,cap,stride,recording){
const policy={v:6,px:brain.px,pz:brain.pz,pv:brain.pv,pk:Array.isArray(brain.pk)?brain.pk:[],p:params,s:-1===brain.s?-1:1};
return brainSim(worker,trackId,{mode:"drive",policy:policy,stride:stride},recording,cap)}
async function brainVerifyRun(worker,trackId,recording,frames){
const target=Math.max(30000,Math.floor((Number(frames)||0)*1.2)+2000);
const res=await postVerify(trackId,recording,target,undefined,worker);
if(res&&res.finished&&"number"==typeof res.frames)return Math.max(1,Math.round(res.frames)-1);
return 0}
async function brainWatch(brain,rec,frames,setStatus){
if(!brain||!rec)return setStatus(tr("No AI replay stored yet."),!0);
setStatus(tr("Loading track\u2026"),!1);
try{await startReplay({id:brain.trackId,recording:rec,frames:frames||0,slot:activeSlot(),kind:"ai",prefix:"polytrack_v5_prod_"},setStatus)}
catch(err){setStatus(String((err&&err.message)||err),!0)}}
// The training loop: keep the driver's path, try perturbed copies of its settings in batches,
// keep the best copy when it drives further or finishes faster, and store the brain (with the
// new best run as a replay) after every batch. Runs until the Stop training button is pressed.
async function brainRun(trackId,token,fresh,ui){
const workers=await simWorkers();
if(!workers.length)throw new Error(tr("Training needs the game's simulation worker \u2014 start a race on this track once, then try again."));
const worker=workers[0],base=brainBase();
let brain=null;
if(!fresh){
let stored=null;
try{const d=await fetchBrain(base,trackId);stored=d&&d.brain}catch(e){}
if(!stored){const c=brainCacheGet(trackId);stored=c&&c.brain}
brain=brainNormalize(stored);
}
let frames=0,filler="";
if(!brain){
const seed=await brainSeedRun(worker,trackId,ui);
ui.info&&(ui.info.textContent=tr("Learning the line from a finished run\u2026"));
const traced=seed;
brain={version:6,kind:"line",trackId:trackId,px:traced.path.px,pz:traced.path.pz,pv:traced.path.pv,pk:traced.path.pk,p:Object.assign({},BPARAM_DEFAULTS),s:traced.path.s,seedMs:seed.frames,runs:0,gens:0,bestMs:0,bestPct:0,bestRecording:"",history:[],template:seed.template||{},updated:Math.floor(Date.now()/1000)};
frames=seed.frames;filler=seed.recording;
}else{
frames=Math.max(brain.seedMs||0,brain.bestMs||0,1000);
filler=brain.bestRecording||"";
if(!filler){try{filler=encodeMoves([])}catch(e){filler=""}}
if(!filler)throw new Error(tr("That run is too short to learn a line from."));
}
// The cap is a multiple of the seed lap, so a stored brain keeps the room it needs on the next
// session instead of falling back to 30 s and never seeing its own finish line.
let cap=Math.max(30000,Math.round(Math.max(frames,brain.bestMs||0,brain.seedMs||0)*1.4));
const capMax=Math.max(cap,Math.min(400000,cap*4));
let sigma=0.12,stalled=0;
const stride=Math.max(1,Math.ceil(cap/12000));
const publish=function(saved){
brain.updated=Math.floor(Date.now()/1000);
brainCachePut(trackId,brain);
ui.setMeta&&ui.setMeta({trackId:trackId,brain:brain,runs:brain.runs,bestMs:brain.bestMs||null});
ui.hist&&ui.hist();
ui.info&&(ui.info.textContent=trackLabel(trackId)+" \u2014 "+brainInfo({brain:brain,runs:brain.runs,bestMs:brain.bestMs}));
return saved};
publish();
for(let gen=0;!token.stop&&!token.abort;gen++){
const dirs=[];for(let j=0;j<BRAIN_PAIRS;j++){const d={};for(const k of BPARAM_NAMES)d[k]=brainGauss();dirs.push(d)}
const cands=[{p:Object.assign({},brain.p)}];
for(const d of dirs){cands.push({p:brainPerturb(brain.p,d,sigma)});cands.push({p:brainPerturb(brain.p,d,-sigma)})}
const results=new Array(cands.length);let next=0;
const runOne=async function(w){
while(!token.abort){
if(token.stop&&next>0)return;
const idx=next++;if(idx>=cands.length)return;
const c=cands[idx];
try{
const r=await brainTrainDrive(w,trackId,brain,c.p,cap,stride,filler);
c.reply=r.reply;c.dump=r.dump;c.score=brainScore(r.reply,r.dump&&r.dump.progress);
}catch(err){c.error=err;c.score=Infinity;token.abort=err}
results[idx]=c;
}
};
await Promise.all(workers.map(runOne));
if(token.abort)throw token.abort;
const done=results.filter((c=>c&&c.score<Infinity));
if(!done.length)throw new Error(tr("The simulation worker did not answer \u2014 start a race on this track once, then try again."));
let best=cands[0];
for(const c of done)if(c.score<best.score-1e-9)best=c;
const centerScore=cands[0].score<Infinity?cands[0].score:Infinity;
const progress=Math.max(0,Math.min(1,Number(best.dump&&best.dump.progress)||0));
let improved=false;
if(centerScore<Infinity)improved=best.score<centerScore-1e-9;
// A center run that failed (worker error, timeout) says nothing about its settings; keep them
// unless a finished candidate or one as far along the line as the best so far proves otherwise.
else improved=(best!==cands[0])&&(!!(best.reply&&best.reply.finished)||progress>=(brain.bestPct||0));
if(improved&&best!==cands[0])brain.p=Object.assign({},best.p);
brain.runs+=done.length;brain.gens=(brain.gens||0)+1;
if(progress>(brain.bestPct||0))brain.bestPct=progress;
let note="";
if(best.reply&&best.reply.finished){
const ms=brainMs(best.reply);
if(!brain.bestMs||ms<brain.bestMs){
let rec=null;
try{rec=brainRecordingFromCtl(best.dump&&best.dump.ctl)}catch(e){rec=null}
if(rec){
let storedMs=ms;
try{const vms=await brainVerifyRun(worker,trackId,rec,ms);if(vms>0)storedMs=Math.max(1,Math.min(ms,vms))}catch(e){}
brain.bestMs=storedMs;brain.bestRecording=rec;
brain.history.unshift({at:Date.now(),ms:storedMs,pct:Math.round(100*progress),runs:brain.runs,gen:brain.gens,recording:rec});
if(brain.history.length>BRAIN_HISTORY)brain.history.length=BRAIN_HISTORY;
note=" \u00b7 "+tr("new best run")+" "+fmtTime(storedMs)};
}
}
if(improved)sigma=Math.min(0.35,sigma*1.05);else sigma=Math.max(0.015,sigma*0.88);
// A run that drove nearly the whole line but ran out of frames gets a longer cap, even when
// it reached the end of the stored path without crossing the finish inside the cap; a run that
// stopped early is a driving problem, so the cap stays and only the settings search moves.
stalled=(improved||progress<0.9)?0:stalled+1;
if(stalled>=3&&cap<capMax){cap=Math.min(capMax,Math.round(cap*1.25));stalled=0}
let saved=true;
try{await pushBrain(base,trackId,brain)}catch(e){saved=false}
publish(saved);
const bestText=brain.bestMs?tr("best")+" "+fmtTime(brain.bestMs):tr("best lap")+" "+Math.round(100*(brain.bestPct||0))+"%";
ui.say&&ui.say(tr("Training")+": "+tr("generation")+" "+brain.gens+" \u00b7 "+brain.runs+" "+tr("runs")+" \u00b7 "+bestText+" \u00b7 "+(improved?tr("improved"):tr("no gain"))+note+(saved?"":" \u00b7 "+tr("Brain store save failed: ")+"offline"),!1);
}
publish();
}
function buildBrainTab(pane){
const sel=document.createElement("select");sel.className="pt-num",sel.style.width="100%";
const tracks=optTrackList();
for(const t of tracks){const o=document.createElement("option");o.value=t.id,o.textContent=t.name;sel.appendChild(o)}
const initial=curTrack.id||(tracks[0]&&tracks[0].id)||"";if(initial)sel.value=initial;
let lastCur=curTrack.id||"";
const trackRow=el("div","pt-row");
trackRow.appendChild(el("span","pt-label",tr("Track"))),trackRow.appendChild(sel),pane.appendChild(trackRow);
const urlRow=el("div","pt-row"),urlIn=document.createElement("input");
urlIn.type="text",urlIn.className="pt-num",urlIn.value=brainBase(),urlIn.style.flex="1",urlIn.style.minWidth="0",urlIn.title=tr("Brain store");
urlIn.addEventListener("change",(ev=>{ev.preventDefault();try{localStorage.setItem(BRAIN_URL_KEY,urlIn.value.trim())}catch(e){}paint()}));
urlRow.appendChild(el("span","pt-label",tr("Brain store"))),urlRow.appendChild(urlIn),pane.appendChild(urlRow);
const info=el("div","pt-count",""),status=el("div","pt-status",""),row=el("div","pt-row");
const refresh=el("button","pt-mini",tr("Refresh")),drive=el("button","pt-mini",tr("Drive")),stop=el("button","pt-mini",tr("Stop"));
refresh.type="button",drive.type="button",stop.type="button";
drive.disabled=!0,stop.disabled=!window.__ptBrainOn;
row.appendChild(refresh),row.appendChild(drive),row.appendChild(stop);
const trainRow=el("div","pt-row"),trainBtn=el("button","pt-mini",tr("Train")),stopTrain=el("button","pt-mini",tr("Stop training"));
trainBtn.type="button",stopTrain.type="button",stopTrain.disabled=!0;
if(brainTrain){trainBtn.disabled=!0;stopTrain.disabled=!1}
trainRow.appendChild(trainBtn),trainRow.appendChild(stopTrain);
const overRow=el("div","pt-row"),overBtn=el("button","pt-toggle","Off");overBtn.type="button";let startOver=false;
const syncOver=()=>{overBtn.textContent=tr(startOver?"On":"Off"),overBtn.classList.toggle("on",startOver)};
overBtn.addEventListener("click",(ev=>{ev.preventDefault();startOver=!startOver;syncOver()}));
overRow.appendChild(el("span","pt-label",tr("Train from the seed run again"))),overRow.appendChild(overBtn);
pane.appendChild(info),pane.appendChild(row),pane.appendChild(trainRow),pane.appendChild(overRow),pane.appendChild(status);
pane.appendChild(el("div","pt-hint",tr("The AI driver follows a line learned from a finished run: the run is replayed on the game's own physics and its line and speed become the path. The driver holds the speed the run had there and steers toward a look-ahead point on the path; the trainer tunes the look-ahead, speed factor and steering settings by driving whole laps in the game's worker. Every new best run is stored as a replay below. Training works in the desktop app and the website; start a race once after opening the game so its physics worker is ready.")));
const histHead=el("div","pt-row");histHead.appendChild(el("span","pt-label",tr("Progress")));pane.appendChild(histHead);
const hist=el("div","pt-list");pane.appendChild(hist);
const say=(t,on)=>{status.textContent=t||"",status.classList.toggle("on",!!t)};
const paintHist=b=>{
hist.textContent="";
const list=b&&Array.isArray(b.history)?b.history:[];
if(!list.length){hist.appendChild(el("div","pt-empty",tr("No AI replay stored yet.")));return}
for(const h of list){
const r=el("div","pt-replay"),top=el("div","pt-rtop");
top.appendChild(el("span","pt-rname",h.ms?fmtTime(h.ms):(Math.round(Number(h.pct)||0)+"%")));
const play=el("button","pt-play","\u25b6");play.type="button";play.title=tr("Replay the AI's best run");
play.addEventListener("click",(ev=>{ev.preventDefault();ev.stopPropagation();brainWatch(b,h.recording,h.frames||h.ms,say)}));
top.appendChild(play);r.appendChild(top);
const when=h.at?new Date(h.at).toLocaleString():"";
r.appendChild(el("div","pt-rmeta",(h.gen?tr("generation")+" "+h.gen+" \u00b7 ":"")+(h.runs||0)+" "+tr("runs")+" \u00b7 "+(h.ms?fmtTime(h.ms):Math.round(Number(h.pct)||0)+"%")+(when?" \u00b7 "+when:"")));
hist.appendChild(r)}};
let meta=null;
const paint=async()=>{
const id=sel.value||curTrack.id;
if(!brainTrain)drive.disabled=!0;
meta=null;
if(!id){info.textContent=tr("Open the track you want to drive first.");say("",!1);paintHist(null);return}
info.textContent=tr("Fetching the brain\u2026");say("",!1);
try{
const d=await fetchBrain(brainBase(),id);
d.brain=brainNormalize(d.brain)||d.brain;
try{localStorage.setItem(BRAIN_LOCAL+id,JSON.stringify(d))}catch(e){}
meta=d;info.textContent=trackLabel(id)+" \u2014 "+brainInfo(d);
drive.disabled=!brainIsDriver(d.brain);paintHist(d.brain);
}catch(err){
const c=brainCacheGet(id);
if(c&&brainIsDriver(c.brain)){c.brain=brainNormalize(c.brain);meta=c;info.textContent=trackLabel(id)+" \u2014 "+brainInfo(c)+" \u00b7 "+tr("local copy");drive.disabled=!brainIsDriver(c.brain);paintHist(c.brain);say(tr("Brain store unreachable \u2014 using the copy on this machine."),!1)}
else{info.textContent=trackLabel(id);say((err&&err.message)||String(err),!0);paintHist(null)}
}};
refresh.addEventListener("click",(ev=>{ev.preventDefault();paint()}));
sel.addEventListener("change",(ev=>{ev.preventDefault();paint()}));
// The track the game loaded changes the selector to it, so the Brain tab trains the track the
// player is on instead of whichever track happened to be first when the panel opened.
const follow=()=>{
const cur=curTrack.id||"";
if(cur===lastCur)return;
lastCur=cur;
if(brainTrain||!cur)return;
for(const o of sel.options)if(o.value===cur){if(sel.value!==cur){sel.value=cur;paint()}break}};
tabHooks.Brain=follow;
drive.addEventListener("click",(ev=>{ev.preventDefault();
if(!meta||!brainIsDriver(meta.brain)){say(tr("The stored driver is from an older version \u2014 press Train to build the new one."),!0);return}
const b=meta.brain,trained=+((b.template&&b.template.cheatSpeed)||1),now=+(cheatState().speed||1);
if(b.trackId&&curTrack.id&&b.trackId!==curTrack.id){say(tr("This brain belongs to another track."),!0);return}
if(Math.abs(trained-now)>0.001){say(tr("The brain was trained at a different car speed \u2014 set Cheats to that speed first."),!0);return}
const trainedG=+((b.template&&b.template.cheatGrip)||1),nowG=+(cheatState().grip||1);
if(Math.abs(trainedG-nowG)>0.001){say(tr("The brain was trained at a different car grip \u2014 set Cheats to that grip first."),!0);return}
brainArm(b);stop.disabled=!1;say("",!1)}));
stop.addEventListener("click",(ev=>{ev.preventDefault();brainOff();stop.disabled=!0}));
const startTrain=ev=>{
ev.preventDefault();
if(brainTrain)return;
const id=sel.value||curTrack.id;
if(!id){say(tr("Open the track you want to drive first."),!0);return}
try{brainOff();stop.disabled=!0}catch(e){}
const token={stop:!1,abort:null};
brainTrain=token;trainBtn.disabled=!0;stopTrain.disabled=!1;drive.disabled=!0;trainBtn.textContent=tr("Train");
const ui={say:say,info:info,hist:()=>{if(meta&&meta.brain)paintHist(meta.brain)},setMeta:m=>{meta=m}};
brainRun(id,token,startOver,ui)
.catch((err=>{say("Training: "+String((err&&err.message)||err),!0)}))
.finally((()=>{if(brainTrain===token)brainTrain=null;trainBtn.disabled=!1;stopTrain.disabled=!0;trainBtn.textContent=tr("Train");drive.disabled=!meta||!brainIsDriver(meta.brain)}))
};
trainBtn.addEventListener("click",startTrain);
stopTrain.addEventListener("click",(ev=>{ev.preventDefault();if(!brainTrain)return;brainTrain.stop=!0;stopTrain.disabled=!0;trainBtn.textContent=tr("Stopping\u2026")}));
// What this tab can also produce: the fastest finished run the track's board holds, opened in
// the Move editor, where Simulate and Submit work on it.
const bestRun=el("button","pt-wide pt-secondary",tr("Load the best run for this track"));
bestRun.type="button";pane.appendChild(bestRun);
bestRun.addEventListener("click",(ev=>{ev.preventDefault();
const id=sel.value||curTrack.id;
if(!id)return say(tr("Open the track you want to drive first."),!0);
bestRun.disabled=!0;say(tr("Loading the fastest finished run for this track\u2026"),!1);
loadBestRunFor(id).then((()=>{
tabHooks.Optimize&&tabHooks.Optimize();tabHooks["Move editor"]&&tabHooks["Move editor"]();
say(tr("The run is in the Move editor \u2014 Simulate it, then submit."),!0)}))
.catch((err=>say((err&&err.message)||String(err),!0)))
.finally((()=>{bestRun.disabled=!1}))}));
paint();
}

function buildMoveTab(pane){
const head=el("div","pt-row"),count=el("span","pt-count",""),undo=el("button","pt-mini","Undo");undo.type="button";
head.appendChild(count),head.appendChild(undo),pane.appendChild(head);
const timeRow=el("div","pt-row"),timeLbl=el("span","pt-label","Time"),timeIn=document.createElement("input");
timeIn.type="number",timeIn.className="pt-num",timeIn.min="1",timeIn.step="1",timeIn.title="Time in milliseconds \u2014 this is what the leaderboard stores";
const timeSet=el("button","pt-mini","Set");timeSet.type="button";
const sim=el("button","pt-mini","Simulate");sim.type="button",sim.title=tr("Run the edited moves through the game physics and use the resulting time");
timeRow.appendChild(timeLbl),timeRow.appendChild(timeIn),timeRow.appendChild(timeSet),timeRow.appendChild(sim),pane.appendChild(timeRow);
pane.appendChild(el("div","pt-hint",tr("Simulate replays your moves on the physics the game is running now, so the time matches a run driven with the same Car speed and grip.")));
pane.appendChild(el("div","pt-hint",tr("Simulate and the optimizer store a time 0.001 s slower than they measure, so the server's replay cannot come out faster than the run.")));
const status=el("div","pt-status","");
const say=(t,on)=>{status.textContent=t||"",status.classList.toggle("on",!!t)};
const act=(label,title,fn)=>{const b=el("button","pt-mini",label);b.type="button";b.title=title;b.addEventListener("click",(e=>{e.preventDefault(),fn(),paint()}));return b};
const nudge=el("div","pt-row");
nudge.appendChild(act("\u2212100 ms","Move every input 100 ms earlier",(()=>{if(moveRun)for(const ev of moveRun.events)ev.f=Math.max(0,ev.f-100)})));
nudge.appendChild(act("+100 ms","Move every input 100 ms later",(()=>{if(moveRun)for(const ev of moveRun.events)ev.f+=100})));
nudge.appendChild(act("Faster 1%","Play the inputs 1% faster",(()=>{if(moveRun)for(const ev of moveRun.events)ev.f=Math.max(0,Math.round(ev.f*.99))})));
nudge.appendChild(act("Slower 1%","Play the inputs 1% slower",(()=>{if(moveRun)for(const ev of moveRun.events)ev.f=Math.round(ev.f*1.01)})));
pane.appendChild(nudge);
const drops=el("div","pt-row");
for(const k of MOVE_KEYS)drops.appendChild(act(tr("Drop ")+k,"Remove every "+k+" toggle",(()=>{if(moveRun)moveRun.events=moveRun.events.filter((e=>e.k!==k))})));
pane.appendChild(drops);
// Where this submit goes: the board the run came from by default, changeable here.
const srvRow=el("div","pt-row"),srvSel=document.createElement("select");
srvSel.className="pt-num";
for(const v of ["mine","official"]){const o=document.createElement("option");o.value=v,o.textContent=tr("mine"===v?"Own server":"Official"),srvSel.appendChild(o)}
srvSel.value=submitSrc;
srvSel.addEventListener("change",(()=>{submitSrc=srvSel.value,say(tr("Submits to ")+tr("mine"===submitSrc?"Own server":"Official"),!0)}));
srvRow.appendChild(el("span","pt-label",tr("Submit to"))),srvRow.appendChild(srvSel),pane.appendChild(srvRow);
const sub=el("button","pt-wide","Submit to leaderboard");sub.type="button";pane.appendChild(sub);
// The run as text: copy it out, paste it back in on this or another machine.
const ioRow=el("div","pt-row"),copyBtn=el("button","pt-mini",tr("Copy to clipboard")),impBtn=el("button","pt-mini",tr("Import"));
copyBtn.type="button",impBtn.type="button";
ioRow.appendChild(copyBtn),ioRow.appendChild(impBtn),pane.appendChild(ioRow);
const runText=document.createElement("textarea");
runText.rows=3,runText.spellcheck=!1,runText.placeholder=tr("Paste a copied run here");
runText.style.cssText="width:100%;box-sizing:border-box;margin:2px 0 4px;padding:6px 8px;border:1px solid rgba(255,255,255,.25);border-radius:3px;background:rgba(0,0,0,.28);color:#fff;font:inherit;font-size:12px;resize:vertical";
pane.appendChild(runText);
pane.appendChild(status);
pane.appendChild(el("div","pt-hint","A copied replay is a list of key toggles: each row flips a key at that frame and holds it until the next row for the same key. Delete a row to drop that toggle, or drop a whole key. Time is what the leaderboard stores; the game simulates the run from these inputs, so a replay whose inputs no longer fit the time will not line up when it is watched."));
const list=el("div","pt-list");pane.appendChild(list);
function paint(){
if(srvSel.value!==submitSrc)srvSel.value=submitSrc;
if(!moveRun){count.textContent="",timeIn.value="",list.textContent="",list.appendChild(el("div","pt-empty","No run loaded \u2014 press Copy in the Copy run tab."));return}
count.textContent=fmtTime(moveRun.frames)+" \u00b7 "+moveRun.events.length+" "+tr("moves")+" \u00b7 "+trackLabel(moveRun.trackId)+" \u00b7 "+(moveRun.source||"");
if(document.activeElement!==timeIn)timeIn.value=String(moveRun.frames);
list.textContent="";
normalizeMoves();
const shown=moveRun.events.slice(0,400);
for(const ev of shown){
const row=el("div","pt-replay"),top=el("div","pt-rtop");
const fIn=document.createElement("input");
fIn.type="number",fIn.className="pt-num pt-frame",fIn.min="0",fIn.step="1",fIn.value=String(ev.f),fIn.title=tr("Frame of this toggle");
fIn.addEventListener("change",(e=>{
e.stopPropagation();
const v=Math.floor(Number(fIn.value));
if(!isFinite(v)||v<0){fIn.value=String(ev.f);return}
ev.f=Math.min(5999999,v),say("",!1),paint()}));
top.appendChild(fIn);
top.appendChild(el("span","pt-rname",ev.k+" \u00b7 "+tr(ev.on?"On":"Off")));
top.appendChild(el("span","pt-rtime",fmtTime(ev.f)));
const del=el("button","pt-play","\u00d7");del.type="button",del.title=tr("Delete this toggle");
del.addEventListener("click",(e=>{e.preventDefault();const i=moveRun.events.indexOf(ev);i>=0&&(moveRun.events.splice(i,1),paint())}));
top.appendChild(del),row.appendChild(top),list.appendChild(row)}
if(moveRun.events.length>shown.length)list.appendChild(el("div","pt-hint","Showing the first "+shown.length+" of "+moveRun.events.length+" toggles \u2014 the rest are still submitted."));
}
undo.addEventListener("click",(e=>{e.preventDefault();if(!moveRun)return;moveRun.frames=moveRun.baseFrames,moveRun.events=decodeMoves(moveRun.recording),say("",!1),paint()}));
sim.addEventListener("click",(async e=>{e.preventDefault();
if(!moveRun)return say(tr("No run loaded \u2014 press Copy in the Copy run tab."),!0);
sim.disabled=!0,say(tr("Simulating\u2026"),!0);
try{const f=await simulateMoves(),stored=f+TIME_MARGIN;moveRun.frames=stored,say(tr("Simulated ")+fmtTime(f)+" \u2014 "+tr("stored as ")+fmtTime(stored)+tr(" (+0.001 s slack)"),!0),paint()}
catch(err){say(tr("Simulation failed: ")+((err&&err.message)||err),!0)}
finally{sim.disabled=!1}}));
timeSet.addEventListener("click",(e=>{e.preventDefault();if(!moveRun)return say(tr("No run loaded \u2014 press Copy in the Copy run tab."),!0);
const v=Math.floor(Number(timeIn.value));if(!isFinite(v)||v<1)return say(tr("Enter a time in milliseconds."),!0);
moveRun.frames=v,say(tr("Time set to ")+fmtTime(v),!0),paint()}));
sub.addEventListener("click",(async e=>{
e.preventDefault();
if(!moveRun)return say(tr("No run loaded \u2014 press Copy in the Copy run tab."),!0);
// A search is still changing the moves; submitting now would post a half-tuned run.
if(optSearch)return say(tr("The optimizer is still running \u2014 press Stop first."),!0);
const p=ownProfile();if(!p)return say(tr("No profile selected \u2014 pick a driver slot first."),!0);
if(!moveRun.trackId)return say(tr("No track selected."),!0);
sub.disabled=!0,say(tr("Submitting\u2026"),!0);
try{
const body=new URLSearchParams();
body.set("version","0.6.3");
body.set("userToken",p.token);
body.set("nickname",p.nickname||"Racer");
p.countryCode&&body.set("countryCode",p.countryCode);
body.set("carStyle",p.carStyle||moveRun.carStyle||"");
body.set("trackId",moveRun.trackId);
body.set("frames",String(Math.max(1,Math.floor(moveRun.frames))));
body.set("recording",encodeMoves(moveRun.events));
// speed/grip are the self-hosted server's own fields; the official API ignores them.
if("official"!==submitSrc){body.set("speed",String(Math.max(1,+(moveRun.cheatSpeed)||1)));
body.set("grip",String(Math.max(.25,+(moveRun.cheatGrip)||1)));}
// Every run that leaves through PolyMod carries this label.
body.set("polymod","1");
const target=("official"===submitSrc?PUBLIC_HOME:APIBASE)+"/v6/leaderboard";
const res=await fetch(target,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:body.toString()});
if(!res.ok)throw new Error("http "+res.status);
let respText="";try{respText=await res.text()}catch(e){}
if("official"===submitSrc)reportOfficialMark(body.toString(),respText,target);
say(tr("Submitted ")+fmtTime(moveRun.frames)+" \u2014 "+tr("Reopen the leaderboard to see it."),!0)}catch(err){say(tr("Submit failed: ")+((err&&err.message)||err),!0)}finally{sub.disabled=!1}}));
copyBtn.addEventListener("click",(async e=>{e.preventDefault();
if(!moveRun)return say(tr("No run loaded \u2014 press Copy in the Copy run tab."),!0);
const text=runToText();
runText.value=text;
const ok=await copyToClipboard(text);
say(ok?tr("Copied to clipboard."):tr("Could not copy \u2014 the text is in the field, select and copy it."),ok);
if(!ok)runText.focus(),runText.select()}));
impBtn.addEventListener("click",(e=>{e.preventDefault();
try{const f=loadRunText(runText.value);say(tr("Imported a run of ")+fmtTime(f),!0),runText.value="",srvSel.value=submitSrc,paint();try{tabHooks.Optimize&&tabHooks.Optimize()}catch(err){}}
catch(err){say((err&&err.message)||String(err),!0)}}));
tabHooks["Move editor"]=()=>{paint()};
paint()}

const ADMINKEY="ptAdmin";let adminToken="";try{adminToken=localStorage.getItem(ADMINKEY)||""}catch(e){}
function saveAdmin(){try{localStorage.setItem(ADMINKEY,adminToken)}catch(e){}}
// A saved session outlives its 12 h server lifetime (or a wiped server database) and the mod only
// knows that some token exists, so it keeps offering admin actions. Each of them then fails with
// 401 and nothing on screen says why. Drop the dead token, so the × buttons go away and the Admin
// tab asks for the password again, and say what happened.
let adminReset=null;
function clearAdminSession(){adminToken="";saveAdmin();try{adminReset&&adminReset()}catch(e){}}
function adminFail(err,say){if(!err||401!==err.status)return!1;clearAdminSession();say(tr("Session expired \u2014 sign in again in the Admin tab."),!0);return!0}
// Set inside buildUI, where the secret tabs live. The Admin tab uses it to unlock them from a
// field, so the copy tools are reachable without remembering the key sequence.
let unlockTabsHook=null;
function buildAdminTab(pane){
if(!APIBASE){pane.appendChild(el("div","pt-hint","The admin tools need the self-hosted server (web build only)."));return}
const status=el("div","pt-status",""),countEl=el("div","pt-count",""),listEl=el("div","pt-list","");
const pw=document.createElement("input");pw.type="password";pw.autocomplete="current-password";pw.placeholder=tr("Admin password");
pw.style.cssText="width:100%;box-sizing:border-box;margin:2px 0 4px;padding:6px 8px;border:1px solid rgba(255,255,255,.25);border-radius:3px;background:rgba(0,0,0,.28);color:#fff;font:inherit;font-size:13px";
pane.appendChild(pw);
// The second field of the sign-in block. It stays unlabelled on purpose so the tab gives away
// nothing; the key sequence (copy + Enter anywhere in the panel) still works without it.
const unlockIn=document.createElement("input");unlockIn.type="password";unlockIn.autocomplete="off";unlockIn.placeholder="2.";
unlockIn.style.cssText="width:100%;box-sizing:border-box;margin:2px 0 4px;padding:6px 8px;border:1px solid rgba(255,255,255,.25);border-radius:3px;background:rgba(0,0,0,.28);color:#fff;font:inherit;font-size:13px";
unlockIn.addEventListener("input",(()=>{
if(!/copy$/i.test(unlockIn.value.trim()))return;
unlockIn.value="";
unlockTabsHook&&unlockTabsHook()?say(tr("Copy tools unlocked."),!0):say("",!1)}));
pane.appendChild(unlockIn);
const applyBtn=el("button","pt-wide",adminToken?"Refresh":"Apply");applyBtn.type="button";pane.appendChild(applyBtn);
const allBtn=el("button","pt-wide pt-secondary","Delete all on this track");allBtn.type="button";pane.appendChild(allBtn);
const outBtn=el("button","pt-wide pt-secondary","Sign out");outBtn.type="button";pane.appendChild(outBtn);
// Per-track view: pick a track (default: the track you are on), the board to read, and,
// optionally, only the runs that PolyMod stamped with its label.
let adminTrack=curTrack.id?"__cur__":"";
// PolyTrack's own board has no PolyMod field, so the label there lives in the self-hosted
// API's label list (v6/polymod/mark); this view joins the two.
let adminBoard="official"===copySrc?"official":"mine";
let adminPoly=!1;
const boardRow=el("div","pt-row");boardRow.appendChild(el("span","pt-label",tr("Board:")));
const boardBtns=[["Own server","mine"],["Official","official"]].map((([label,value])=>{const b=el("button","pt-mini",tr(label));b.type="button";b.style.marginLeft="6px";b.addEventListener("click",(ev=>{ev.preventDefault();if(adminBoard===value)return;adminBoard=value;syncBoard();if(adminToken)refreshSafe()}));return [b,value]}));
for(const [b] of boardBtns)boardRow.appendChild(b);
pane.appendChild(boardRow);
const syncBoard=()=>{for(const [b,v] of boardBtns){const on=adminBoard===v;b.style.opacity=on?"1":".55";b.style.background=on?"rgba(255,255,255,.28)":""}allBtn.style.display="official"===adminBoard?"none":""};
const filterRow=el("div","pt-row");
const trackSel=document.createElement("select");trackSel.className="pt-num";trackSel.title=tr("Track");
const addOpt=(v,t)=>{const o=document.createElement("option");o.value=v;o.textContent=t;trackSel.appendChild(o)};
if(curTrack.id)addOpt("__cur__",tr("This track")+" \u00b7 "+trackLabel(curTrack.id));
addOpt("",tr("All tracks"));
const known=Object.keys(TRACK_NAMES).sort(((a,b)=>TRACK_NAMES[a]<TRACK_NAMES[b]?-1:TRACK_NAMES[a]>TRACK_NAMES[b]?1:0));
for(const id of known){if(id!==curTrack.id)addOpt(id,TRACK_NAMES[id])}
if(curTrack.id&&!TRACK_NAMES[curTrack.id])addOpt(curTrack.id,trackLabel(curTrack.id));
trackSel.value=adminTrack;
const polyBtn=el("button","pt-mini","PolyMod only");polyBtn.type="button";polyBtn.title=tr("Show only runs submitted from PolyMod");
const syncPoly=()=>{polyBtn.classList.toggle("active",adminPoly),polyBtn.textContent=tr("PolyMod only")};
syncPoly();
filterRow.appendChild(el("span","pt-label",tr("Track"))),filterRow.appendChild(trackSel),filterRow.appendChild(polyBtn);
pane.appendChild(filterRow);
pane.appendChild(countEl);pane.appendChild(listEl);pane.appendChild(status);
const say=(t,on)=>{status.textContent=t;status.classList.toggle("on",!!on)};
if(adminToken){pw.placeholder=tr("Signed in.");pw.disabled=!0}
adminReset=()=>{pw.value="",pw.placeholder=tr("Admin password"),pw.disabled=!1,applyBtn.textContent=tr("Apply");countEl.textContent="",listEl.textContent=""};
async function refresh(){
  if(!adminToken)return;
  const tid="__cur__"===adminTrack?(curTrack.id||""):adminTrack;
  const official="official"===adminBoard;
  if(official&&!tid&&!adminPoly){countEl.textContent="";listEl.textContent="";listEl.appendChild(el("div","pt-empty",tr("Choose a track first.")));return}
  const q=(tid?"&trackId="+encodeURIComponent(tid):"")+(adminPoly?"&polymod=1":"")+(official?"&board=official":"");
  const d=await apiJson("admin/entries?token="+encodeURIComponent(adminToken)+q+"&limit=200");
  countEl.textContent=String(d.total|0)+" "+tr("records")+(tid?" \u00b7 "+trackLabel(tid):"")+" \u00b7 "+tr(official?"Official":"Own server");
  listEl.textContent="";
  if(!(d.entries||[]).length)listEl.appendChild(el("div","pt-empty",adminPoly?"No PolyMod runs yet.":"No records yet."));
  for(const en of d.entries||[]){
    const row=el("div","pt-replay"),top=el("div","pt-rtop");
    top.appendChild(el("span","pt-rname","#"+en.id+" "+en.nickname));
    top.appendChild(el("span","pt-rtime",fmtTime?fmtTime(en.frames):String(en.frames)));
    // Only the self-hosted board has a delete API here; the official board has none.
    if(!official){
    const del=el("button","pt-play","\u2715");del.type="button";del.title=tr("Delete this record");
    del.addEventListener("click",(async ev=>{ev.preventDefault();
      try{await apiJson("admin/delete",{method:"POST",headers:{"content-type":"text/plain"},body:JSON.stringify({token:adminToken,ids:[en.id]})});await refresh();say(tr("Deleted."),!0)}
      catch(err){adminFail(err,say)||say(tr("Delete failed: ")+((err&&err.message)||err),!0)}}));
    top.appendChild(del)}
    row.appendChild(top);
    const badge=cheatBadgeText(en),meta=el("div","pt-rmeta","");
    if(en.polymod){const tag=document.createElement("span");tag.className="pt-polytag";tag.textContent="PolyMod";tag.style.cssText="display:inline-block;margin-right:6px;padding:0 5px;border-radius:3px;background:rgba(90,170,255,.28);border:1px solid rgba(120,200,255,.6);color:#cfe6ff;font-size:11px;line-height:1.6";meta.appendChild(tag)}
    meta.appendChild(document.createTextNode(trackLabel(en.trackId)+" \u00b7 "+(official?tr("Official"):(badge||tr("clean")))));
    row.appendChild(meta);
    listEl.appendChild(row)}
  tabHooks.Admin=refreshSafe;
}
trackSel.addEventListener("change",((e=>{adminTrack=trackSel.value;if(adminToken)refreshSafe()})));
polyBtn.addEventListener("click",((e=>{e.preventDefault();adminPoly=!adminPoly;syncPoly();if(adminToken)refreshSafe()})));
const refreshSafe=()=>refresh().catch(err=>{adminFail(err,say)||say(tr("Admin request failed: ")+((err&&err.message)||err),!0)});
applyBtn.addEventListener("click",(async e=>{e.preventDefault();
  try{
    if(!adminToken){
      if(!pw.value)return say(tr("Enter the admin password."),!0);
      const r=await apiJson("admin/login",{method:"POST",headers:{"content-type":"text/plain"},body:JSON.stringify({password:pw.value})});
      adminToken=r.token;saveAdmin();pw.value="";pw.disabled=!0;applyBtn.textContent=tr("Refresh");say(tr("Signed in."),!0);
    }
    await refresh();
  }catch(err){clearAdminSession();say(401===err.status?tr("Wrong password."):tr("Admin request failed: ")+((err&&err.message)||err),!0)}}));
outBtn.addEventListener("click",(async e=>{e.preventDefault();
  try{await apiJson("admin/logout",{method:"POST",headers:{"content-type":"text/plain"},body:JSON.stringify({token:adminToken})})}catch(err){}
  adminToken="";saveAdmin();pw.value="";pw.disabled=!1;applyBtn.textContent=tr("Apply");countEl.textContent="";listEl.textContent="";say("",!1)}));
allBtn.addEventListener("click",(async e=>{e.preventDefault();
  if(!adminToken)return say(tr("Enter the admin password."),!0);
  const tid="__cur__"===adminTrack?(curTrack.id||""):adminTrack;
  if(!tid)return say(tr("Choose a track first."),!0);
  if(!window.confirm(tr("Delete every record on this track?")+" "+trackLabel(tid)))return;
  try{await apiJson("admin/delete",{method:"POST",headers:{"content-type":"text/plain"},body:JSON.stringify({token:adminToken,trackId:tid})});await refresh();say(tr("Deleted."),!0)}
  catch(err){adminFail(err,say)||say(tr("Delete failed: ")+((err&&err.message)||err),!0)}}));
syncBoard();
if(adminToken)refreshSafe();
}

/* ---------- Update tab: only the packaged desktop and Android builds ---------- */
// desktop/prepare.cjs and android-app/prepare.cjs write build-info.json into the packaged app, so
// the web build and the extension (which have none) never show this tab. The check reads the
// packaged builds from this repository's GitHub Releases, which is where .github/workflows/
// apps.yml publishes them, and compares the release's commit with the one this app was built from.
const UPD_REPO="kalacs8706/polytrack",UPD_PAGE="https://github.com/"+UPD_REPO+"/releases";
let ptBuildInfo=null;
let updCache=null,updCacheAt=0;
function loadBuildInfo(){
return fetch("build-info.json",{cache:"no-store"}).then((function(r){return r.ok?r.json():null})).then((function(d){return d&&"string"==typeof d.platform&&"string"==typeof d.version?d:null})).catch((function(){return null}))}
function updNums(v){const m=/^v?(\d+)\.(\d+)\.(\d+)(?:-(\d+))?/.exec(String(v||""));return m?[+m[1],+m[2],+m[3],+(m[4]||0)]:null}
function updCmp(a,b){const x=updNums(a),y=updNums(b);if(!x||!y)return 0;for(let i=0;i<4;i++)if(x[i]!==y[i])return x[i]>y[i]?1:-1;return 0}
function updAssetFor(rel,platform){
const want="android"===platform?/\.apk$/i:"linux"===platform?/linux[^/]*\.tar\.gz$/i:/windows[^/]*\.zip$/i;
for(const a of (rel&&rel.assets)||[])if(want.test(String(a.name||"")))return a;
return null}
// A release lists the commit it was built from, so that is exact. A rolling tag (desktop-latest) is
// rebuilt from main on every push, so a different commit is a different build, but the two cannot
// be ordered by version; the tab says so instead of guessing which is newer.
function updVerdict(rel,info){
const body=String(rel&&rel.body||""),sha=String(info&&info.commit||"");
if(sha&&body.indexOf(sha)>=0)return"same";
const tag=String(rel&&rel.tag_name||""),c=/^v?\d/.test(tag)?updCmp(tag,info.version):null;
const relAt=Date.parse(String(rel&&(rel.published_at||rel.created_at)||""))||0;
const mineAt=Date.parse(String(info&&info.builtAt||""))||0;
// This app was packaged after that release, so the release cannot hold anything newer, whatever its
// tag says: a build from main still carries the last version number until a new tag is cut.
if(relAt&&mineAt&&relAt<mineAt-6e4)return"older";
if(null===c)return sha?"unknown":"newer";
return c>0?"newer":"older"}
// Electron sends target=_blank to the system browser (setWindowOpenHandler in desktop/main.js) and
// Capacitor opens a non-navigation URL in the browser too, so a link is enough on both platforms.
function openExternal(url){
try{const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.style.display="none";document.body.appendChild(a),a.click(),a.remove();return}catch(e){}
try{window.open(url,"_blank")}catch(e){}}
async function fetchReleases(){
// GitHub allows 60 unauthenticated calls an hour, so opening the tab again reuses the answer.
const now=Date.now();
if(updCache&&now-updCacheAt<3e5)return updCache;
const res=await fetch("https://api.github.com/repos/"+UPD_REPO+"/releases?per_page=10",{headers:{Accept:"application/vnd.github+json"},cache:"no-store"});
if(!res.ok)throw new Error("GitHub answered "+res.status);
const d=await res.json();
if(!Array.isArray(d))throw new Error(tr("Unexpected answer from GitHub"));
return updCache=d,updCacheAt=now,d}
function buildUpdateTab(pane){
const info=ptBuildInfo||{};
const status=el("div","pt-status",""),list=el("div","");
const say=(t,on)=>{status.textContent=t,status.classList.toggle("on",!!on)};
pane.appendChild(el("div","pt-hint","The desktop and Android builds are published on this repository's releases; this tab asks there for the newest one and compares it with the build you are running."));
const mine=el("div","pt-count","");
mine.textContent=tr("This build")+": "+String(info.version||"?")+(info.commit?" \u00b7 "+String(info.commit).slice(0,7):"")+" \u00b7 "+String(info.platform||"?");
pane.appendChild(mine);
const checkBtn=el("button","pt-wide","Check for updates");checkBtn.type="button";pane.appendChild(checkBtn);
const notesBtn=el("button","pt-wide pt-secondary","Open the releases page");notesBtn.type="button";pane.appendChild(notesBtn);
notesBtn.addEventListener("click",(function(ev){ev.preventDefault();openExternal(UPD_PAGE)}));
const dlBtn=el("button","pt-wide","Download");dlBtn.type="button";dlBtn.style.display="none";pane.appendChild(dlBtn);
pane.appendChild(list),pane.appendChild(status);
async function check(){
checkBtn.disabled=!0,say(tr("Checking\u2026"),!0),list.textContent="",dlBtn.style.display="none";
try{
const rels=await fetchReleases();
let hit=null;
for(const r of rels||[])if(r&&!r.draft){const a=updAssetFor(r,info.platform);if(a){hit={rel:r,asset:a};break}}
if(!hit)return say(tr("No packaged build was found on the releases page."),!0);
const row=el("div","pt-replay"),top=el("div","pt-rtop");
top.appendChild(el("span","pt-rname",String(hit.rel.tag_name||"?")));
top.appendChild(el("span","pt-rtime",String(hit.rel.published_at||hit.rel.created_at||"").slice(0,10)));
row.appendChild(top);
row.appendChild(el("div","pt-rmeta",String(hit.asset.name||"")+" \u00b7 "+Math.round((+(hit.asset.size||0))/10485.76)/100+" MB"));
list.appendChild(row);
const verdict=updVerdict(hit.rel,info);
if("same"===verdict)say(tr("You are running the newest packaged build."),!0);
else if("older"===verdict)say(tr("You are ahead of the newest release."),!0);
else{
say("newer"===verdict?tr("A newer build is available."):tr("A different build is on the releases page; it cannot tell which one is newer."),!0);
dlBtn.textContent=tr("Download")+" "+String(hit.asset.name||"");
dlBtn.onclick=(function(ev){ev&&ev.preventDefault();openExternal(hit.asset.browser_download_url)});
dlBtn.style.display=""
}
}catch(err){say(tr("Could not reach GitHub: ")+((err&&err.message)||err),!0)}
finally{checkBtn.disabled=!1}}
checkBtn.addEventListener("click",(function(ev){ev.preventDefault();check()}));
// Once per session, the first time the tab is opened.
let ran=!1;
tabHooks.Update=function(){if(ran)return;ran=!0,check()};
}
Object.assign(DE,{"Update":"Update","Check for updates":"Nach Updates suchen","Open the releases page":"Release-Seite \u00f6ffnen","This build":"Dieser Build","Checking\u2026":"Suche\u2026","You are running the newest packaged build.":"Du hast den neuesten Build.","You are ahead of the newest release.":"Du bist neuer als das letzte Release.","A newer build is available.":"Ein neuerer Build ist verf\u00fcgbar.","A different build is on the releases page; it cannot tell which one is newer.":"Auf der Release-Seite liegt ein anderer Build; welcher neuer ist, l\u00e4sst sich nicht sagen.","No packaged build was found on the releases page.":"Auf der Release-Seite wurde kein fertiger Build gefunden.","Could not reach GitHub: ":"GitHub nicht erreichbar: ","Unexpected answer from GitHub":"Unerwartete Antwort von GitHub","Download":"Herunterladen","The desktop and Android builds are published on this repository's releases; this tab asks there for the newest one and compares it with the build you are running.":"Die Desktop- und Android-Builds erscheinen in den Releases dieses Repositories; dieser Tab fragt dort nach dem neuesten und vergleicht ihn mit dem Build, den du gerade benutzt."});

function ptResumeWork(){playPendingReplay(),resumePendingAuto()}
if("loading"===document.readyState)document.addEventListener("DOMContentLoaded",ptResumeWork);else setTimeout(ptResumeWork,1200);

/* ---------- panel layout: drag + resize ---------- */
const layout=Object.assign({x:null,y:null,w:null,h:null},(function(){try{const v=JSON.parse(localStorage.getItem(PANELKEY)||"null");return v&&"object"==typeof v?v:{}}catch(e){return{}}})());
const saveLayout=()=>persist(PANELKEY,{x:layout.x,y:layout.y,w:layout.w,h:layout.h});
let dragGrab=null,resizeGrab=null;
const clampNum=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function applyLayout(){
if(!panel)return;
if(null!=layout.w)panel.style.width=Math.round(clampNum(+layout.w||540,360,Math.max(360,innerWidth-16)))+"px";
if(null!=layout.h)panel.style.height=Math.round(clampNum(+layout.h||400,240,Math.max(240,innerHeight-16)))+"px";
if(null!=layout.x&&null!=layout.y){
const w=panel.offsetWidth||540,h=panel.offsetHeight||400;
layout.x=Math.round(clampNum(+layout.x||0,0,Math.max(0,innerWidth-w))),layout.y=Math.round(clampNum(+layout.y||0,0,Math.max(0,innerHeight-h)));
panel.style.transform="none",panel.style.left=layout.x+"px",panel.style.top=layout.y+"px"
}else panel.style.left="50%",panel.style.top="50%",panel.style.transform="translate(-50%,-50%)"
}
function startDrag(e){
if(e.button>0||(e.target&&e.target.closest&&e.target.closest("button")))return;
const r=panel.getBoundingClientRect();
dragGrab={dx:e.clientX-r.left,dy:e.clientY-r.top};
layout.w=Math.round(r.width),layout.h=Math.round(r.height);
panel.style.width=layout.w+"px",panel.style.height=layout.h+"px",panel.style.transform="none";
try{e.currentTarget.setPointerCapture(e.pointerId)}catch(err){}
e.preventDefault()}
function moveDrag(e){
if(!dragGrab)return;
const w=layout.w||panel.offsetWidth,h=layout.h||panel.offsetHeight;
layout.x=Math.round(clampNum(e.clientX-dragGrab.dx,0,Math.max(0,innerWidth-w)));
layout.y=Math.round(clampNum(e.clientY-dragGrab.dy,0,Math.max(0,innerHeight-h)));
panel.style.left=layout.x+"px",panel.style.top=layout.y+"px"}
function endDrag(e){if(!dragGrab)return;dragGrab=null;try{e.currentTarget.releasePointerCapture(e.pointerId)}catch(err){}saveLayout()}
function startResize(e){
e.preventDefault(),e.stopPropagation();
const r=panel.getBoundingClientRect();
if(null==layout.x||null==layout.y){layout.x=Math.round(r.left),layout.y=Math.round(r.top),panel.style.transform="none",panel.style.left=layout.x+"px",panel.style.top=layout.y+"px"}
resizeGrab={x:e.clientX,y:e.clientY,w:r.width,h:r.height};
try{e.currentTarget.setPointerCapture(e.pointerId)}catch(err){}}
function moveResize(e){
if(!resizeGrab)return;
layout.w=Math.round(clampNum(resizeGrab.w+(e.clientX-resizeGrab.x),360,Math.max(360,innerWidth-16)));
layout.h=Math.round(clampNum(resizeGrab.h+(e.clientY-resizeGrab.y),240,Math.max(240,innerHeight-16)));
panel.style.width=layout.w+"px",panel.style.height=layout.h+"px"}
function endResize(e){if(!resizeGrab)return;resizeGrab=null;try{e.currentTarget.releasePointerCapture(e.pointerId)}catch(err){}saveLayout()}
window.addEventListener("resize",(()=>{null!=layout.x&&applyLayout()}));

/* ---------- panel ---------- */
/* ---------- Cheat catcher: compare a run's inputs with the runs next to it ---------- */
// A copied run keeps another run's key presses and releases, mostly at the same frames. The
// catcher reads the stored inputs (the "moves") of the run you pick and of its neighbours on
// the board - one place above and below, then two, up to four on each side - and lines up every
// press and release of one run with the closest press or release of the same key in the other
// run. The share of inputs that line up, and how close they are in time, is the match score.
const CATCH_KEYS=["up","right","down","left"],CATCH_SIDE=4,CATCH_WIN=40,CATCH_SHIFT=64,CATCH_STEP=8;
// Reads a recording as frame lists per key: on = presses, off = releases.
function catchToggles(recording){
const L=readRunLists(recording),groups=[];let n=0;
for(const k of CATCH_KEYS){
const arr=L[k]||[],on=[],off=[];
for(let j=0;j<arr.length;j++){const f=Math.round(Number(arr[j])||0);(0===j%2?on:off).push(f)}
n+=arr.length;if(on.length)groups.push({id:k+"+",a:on});if(off.length)groups.push({id:k+"-",a:off})}
return {groups:groups,n:n}}
// Greedy nearest match of sorted frames a (mapped by scale and shift) onto sorted frames b.
function catchMatchGroup(a,b,scale,shift,win){
const used=new Uint8Array(b.length);let m=0,sum=0,c10=0,w=0,lo=0;
for(let i=0;i<a.length;i++){
const t=a[i]*scale+shift;
let l=lo,h=b.length;
while(l<h){const mid=(l+h)>>1;if(b[mid]<t)l=mid+1;else h=mid}
let bi=-1,bd=1e9;
for(let k=Math.max(0,l-2);k<=Math.min(b.length-1,l+1);k++){if(used[k])continue;const d=Math.abs(b[k]-t);if(d<bd){bd=d;bi=k}}
if(bi>=0&&bd<=win){used[bi]=1;m++;sum+=bd;if(bd<=10)c10++;w+=Math.exp(-(bd/8)*(bd/8));if(bi>lo)lo=bi}}
return {m:m,sum:sum,c10:c10,w:w}}
// Match score of run A against run B. `scale` maps A's frames onto B's (B.frames / A.frames),
// so inputs that were played a little faster or slower still line up; a small global time
// shift (all inputs moved a few frames earlier or later) is searched too, and the best one is
// reported. Without that, moving every input 20 ms earlier would hide a copied run.
function catchCompare(A,B,scale){
let totA=0,totB=0;
for(const g of A.groups)totA+=g.a.length;
for(const g of B.groups)totB+=g.a.length;
const tot=totA+totB||1,shared=[];
for(const ga of A.groups){const gb=B.groups.find((g=>g.id===ga.id));if(gb&&gb.a.length)shared.push([ga.a,gb.a])}
const at=function(shift){
let w=0,c10=0,sum=0,m=0;
for(const [a,b] of shared){
const ra=catchMatchGroup(a,b,scale,shift,CATCH_WIN),rb=catchMatchGroup(b,a,1/scale,-shift,CATCH_WIN);
w+=ra.w+rb.w;c10+=ra.c10+rb.c10;sum+=ra.sum+rb.sum;m+=ra.m+rb.m}
return {shift:shift,score:Math.max(0,Math.min(1,w/tot)),within10:m?c10/m:0,avgShift:m?sum/m:0,matches:m}}
let best=at(0);
for(let s=-CATCH_SHIFT;s<=CATCH_SHIFT;s+=CATCH_STEP){if(!s)continue;const c=at(s);if(c.score>best.score)best=c}
// A second pass around the best coarse shift refines it to the frame.
for(let s=best.shift-CATCH_STEP+2;s<=best.shift+CATCH_STEP-2;s+=2){const c=at(s);if(c.score>best.score)best=c}
best.events=tot;
return best}
function catchVerdict(sc){return sc>=0.85?{t:"Very likely the same inputs",r:1}:sc>=0.65?{t:"Suspiciously similar",r:2}:{t:"Different inputs",r:0}}
function catchPaintReport(report,en,rank,items){
report.textContent="";
const wrap=el("div","pt-replay"),top=el("div","pt-rtop");
// The report is the answer the player reads after Check, so its text is larger than the list.
wrap.style.fontSize="14px",wrap.style.padding="10px 12px";
top.style.fontSize="16px",top.style.fontWeight="bold",top.style.marginBottom="6px";
top.appendChild(el("span","pt-rname","#"+rank+" "+(en.nickname||"?")));
top.appendChild(el("span","pt-rtime",fmtTime(en.frames)));
wrap.appendChild(top);
let worst=0,worstRank=0,worstName="";
for(const it of items){
const r=el("div","pt-rmeta","");
r.style.fontSize="14px",r.style.lineHeight="1.5",r.style.whiteSpace="normal";
if(it.error)r.textContent="#"+it.rank+" "+it.nickname+" \u2014 "+tr("inputs not available");
else{
const v=catchVerdict(it.score);
if(it.score>worst){worst=it.score;worstRank=it.rank;worstName=it.nickname}
r.textContent="#"+it.rank+" "+it.nickname+" \u2014 "+Math.round(it.score*100)+"% "+tr("match")+" \u00b7 "+Math.round(it.within10*100)+"% "+tr("within 10 ms")+" \u00b7 "+tr("average shift")+" "+Math.round(it.avgShift)+" ms"+(it.score>=0.5&&Math.abs(it.offset)>=5?" ("+tr("moved")+" "+(it.offset>0?"+":"")+Math.round(it.offset)+" ms)":"")+" \u00b7 "+tr(v.t);
if(v.r===1)r.style.color="#ff8a8a";else if(v.r===2)r.style.color="#ffd27a"}
wrap.appendChild(r)}
const sum=el("div","pt-rmeta","");
if(!items.length)sum.textContent=tr("No other run on this board to compare with.");
else if(worst>0){const v=catchVerdict(worst);sum.textContent=tr("Closest match")+": #"+worstRank+" "+worstName+" \u2014 "+Math.round(worst*100)+"% \u00b7 "+tr(v.t);if(v.r===1)sum.style.color="#ff8a8a";else if(v.r===2)sum.style.color="#ffd27a"}
else sum.textContent=tr("No neighbour with stored inputs.");
sum.style.marginTop="8px",sum.style.fontWeight="bold",sum.style.fontSize="15px",sum.style.lineHeight="1.5",sum.style.whiteSpace="normal";
wrap.appendChild(sum);
report.appendChild(wrap)}
// Fetch JSON with retry. The board and the recordings answer 429 when many requests come at
// once; wait and try again instead of failing the check.
async function catchFetchJson(url,onWait,stale){
let n=0,wait=700;
for(;;){
if(stale&&stale())throw CATCH_STALE;
let res=null,err=null;
try{res=await fetch(url,{cache:"no-store"})}catch(e){err=e}
if(stale&&stale())throw CATCH_STALE;
if(res&&res.status===429){
if(n>=7){const e=new Error("http 429");e.status=429;throw e}
const ra=Number(res.headers.get("retry-after")),ms=isFinite(ra)&&ra>0?Math.min(15000,Math.max(500,ra*1000)):wait;
if(onWait)onWait(++n,ms);
await new Promise((r=>setTimeout(r,ms)));wait=Math.min(8000,Math.round(wait*1.7));continue}
if(err){
if(n>=5)throw err;
if(onWait)onWait(++n,wait);
await new Promise((r=>setTimeout(r,wait)));wait=Math.min(8000,Math.round(wait*1.7));continue}
if(!res.ok){const e=new Error("http "+res.status);e.status=res.status;throw e}
return res.json()}
}
// The board refuses calls that come faster than about four a second (HTTP 429, no wait header),
// and that limit is per address, so more connections do not help. Calls wait for a free slot
// here instead, and the recordings behind a run are pulled ten at a time (one call takes a
// comma list of ids; eleven or more is a 400).
let catchLastCall=0,catchInFlight=0;
// A check belongs to the track it was started on: when the tab repaints for another track (or a
// new Check starts), the old check stops at its next wait and touches no part of the panel.
const CATCH_STALE={stale:1};
// Waits for a launch slot (280 ms apart, so about 3.5 calls a second) and for a free connection
// (at most four calls in flight). A call that waits for its answer does not block the next launch.
async function catchSlot(){
for(;;){
const now=Date.now();
if(catchInFlight<4&&now>=catchLastCall+280){catchInFlight++;catchLastCall=now;return}
await new Promise((r=>setTimeout(r,catchInFlight<4?Math.max(1,catchLastCall+280-now):60)))}}
async function catchCall(url,onWait,stale){
if(stale&&stale())throw CATCH_STALE;
await catchSlot();
if(stale&&stale()){catchInFlight=Math.max(0,catchInFlight-1);throw CATCH_STALE}
try{return await catchFetchJson(url,onWait,stale)}finally{catchInFlight=Math.max(0,catchInFlight-1)}}
async function catchRecordings(base,ids,onWait,stale){
const out=new Array(ids.length).fill(null);
for(let i=0;i<ids.length;i+=10){
if(stale&&stale())throw CATCH_STALE;
const chunk=ids.slice(i,i+10);
const d=await catchCall(base+"/v6/recordings?version=0.6.3&ids="+chunk.map(encodeURIComponent).join(","),onWait,stale);
if(stale&&stale())throw CATCH_STALE;
if(Array.isArray(d)){for(let k=0;k<chunk.length;k++)out[i+k]=d[k]||null}else out[i]=d}
return out}
async function catchCheck(en,idx,rows,btn,say,report,count,prog,more,stale){
if(btn.disabled)return;
const isStale=()=>{try{return !!(stale&&stale())}catch(e){return!1}};
if(isStale())return;
btn.disabled=!0;const old=btn.textContent;btn.textContent="\u2026";
const guardSay=(t,on)=>{if(!isStale())say(t,on)};
guardSay(tr("Pulling the moves of the run and its neighbours\u2026"),!1);
const setProg=(d,t)=>{if(isStale())return;if(prog){prog.wrap.style.display="block",prog.fill.style.width=Math.max(0,Math.min(100,Math.round(100*d/Math.max(1,t))))+"%"}say(tr("Checking")+" "+Math.min(d,t)+" / "+t+"\u2026",!1)};
if(prog)prog.wrap.style.display="block",prog.fill.style.width="0%";
try{
if(null==en.id)throw new Error(tr("This run has no stored inputs."));
const onWait=(n,ms)=>{if(!isStale())say(tr("Too many requests, retrying")+" "+Math.max(1,Math.ceil(ms/1000))+" s ("+n+")\u2026",!1)};
const base=copyBase();
// The nearest runs on the board come first: one place above, one below, then two, up to the
// number the player typed in the "Runs to check" box.
const want=Math.max(1,Math.min(5000,Math.floor(Number(count)||8))),order=[];
// Pull more of the board first when the selected run sits near the end of what is loaded.
// A run near the top of the board takes almost all its neighbours from below, so allow for that.
const below=want-Math.min(idx,Math.ceil(want/2));
if(more)while(idx+below>=rows.length){if(isStale())throw CATCH_STALE;const n0=rows.length;await more();if(isStale())throw CATCH_STALE;if(rows.length<=n0)break}
for(let d=1;order.length<want&&(idx-d>=0||idx+d<rows.length);d++){
if(idx-d>=0&&order.length<want)order.push({rank:idx-d+1,en:rows[idx-d]});
if(idx+d<rows.length&&order.length<want)order.push({rank:idx+d+1,en:rows[idx+d]})}
const total=order.length+1;let done=1;
setProg(done,total);
const items=new Array(order.length),jobs=[];
// The selected run is read first, then its neighbours go out in batches of ten. Batches launch
// 280 ms apart and overlap, so a big check keeps the board busy without tripping its limit.
const selfRec=await catchRecordings(base,[en.id],onWait,isStale);
if(isStale())throw CATCH_STALE;
if(!selfRec[0]||"string"!=typeof selfRec[0].recording||!selfRec[0].recording)throw new Error("no recording");
const a=catchToggles(selfRec[0].recording);
for(let i=0;i<order.length;i+=10){
const at=i,chunk=order.slice(i,i+10);
jobs.push((async()=>{
let pulled=null,perr=null;
try{pulled=await catchRecordings(base,chunk.map(o=>o.en.id),onWait,isStale)}catch(e){perr=e}
if(perr&&perr.stale)throw CATCH_STALE;
for(let k=0;k<chunk.length;k++){
if(isStale())throw CATCH_STALE;
const o=chunk[k],rec=pulled&&pulled[k],r={rank:o.rank,nickname:o.en.nickname||"?"};
items[at+k]=r;
try{
if(perr)throw perr;
if(null==o.en.id)throw new Error("no id");
if(!rec||"string"!=typeof rec.recording||!rec.recording)throw new Error("no recording");
const b=catchToggles(rec.recording);
const fa=Math.max(1,Number(en.frames)||0),fb=Math.max(1,Number(o.en.frames)||0);
const cmp=catchCompare(a,b,fb/fa);
r.score=cmp.score;r.within10=cmp.within10;r.avgShift=cmp.avgShift;r.offset=cmp.shift
}catch(e){r.error=String((e&&e.message)||e)}
done++;setProg(done,total)}
await new Promise((r=>setTimeout(r,0)));
})())}
await Promise.all(jobs);
if(isStale())throw CATCH_STALE;
catchPaintReport(report,en,idx+1,items);
say("",!1);
}catch(err){
if(err===CATCH_STALE||(err&&err.stale)||isStale())return;
say(tr("Check failed: ")+((err&&err.message)||err),!0)
}
finally{if(!isStale()&&prog)prog.wrap.style.display="none";btn.disabled=!1;btn.textContent=old}
}
function buildCatchTab(pane){
const head=el("div","pt-row"),info=el("span","pt-count","Loading\u2026"),rfr=el("button","pt-mini",tr("Refresh"));
rfr.type="button",head.appendChild(info),head.appendChild(rfr),pane.appendChild(head);
const cntRow=el("div","pt-row"),cntLab=el("span","pt-label",tr("Runs to check")),cntIn=document.createElement("input");
// How many runs next to the selected one are pulled and compared: 8 means the 4 nearest above
// and the 4 nearest below it (or fewer when the board ends first).
cntIn.type="number",cntIn.className="pt-num",cntIn.min="1",cntIn.max="5000",cntIn.step="1",cntIn.value="8",cntIn.title=tr("How many runs next to the selected run to compare with it"),cntIn.style.width="80px";
cntRow.appendChild(cntLab),cntRow.appendChild(cntIn),pane.appendChild(cntRow);
const status=el("div","pt-status",""),report=el("div","pt-list"),list=el("div","pt-list");
// Progress bar for a Check: fills as the runs of the selected run and its neighbours come back.
const progWrap=el("div","pt-prog"),progFill=el("div","pt-prog-fill");
progWrap.style.cssText="display:none;height:10px;border-radius:6px;background:rgba(255,255,255,.12);overflow:hidden;margin:6px 0";
progFill.style.cssText="height:100%;width:0%;background:#5ac8fa;transition:width .15s linear";
progWrap.appendChild(progFill);
const prog={wrap:progWrap,fill:progFill};
// Footer under the list: shows how much of the board is loaded and pulls the next page.
const foot=el("div","pt-row"),footInfo=el("span","pt-count",""),moreBtn=el("button","pt-mini",tr("Load more runs"));
moreBtn.type="button",foot.style.display="none",foot.appendChild(footInfo),foot.appendChild(moreBtn);
pane.appendChild(status),pane.appendChild(progWrap),pane.appendChild(report),pane.appendChild(list),pane.appendChild(foot);
pane.appendChild(el("div","pt-hint",tr("Pick a run to compare its inputs (the keys it pressed and released, and when) with the runs next to it on the board: one place above and below, then two, and so on, up to the number in Runs to check. Scroll down or press Load more runs to pull the rest of the board. A run that copies another run's inputs keeps the same keys pressed and released at about the same times, so those two runs line up frame for frame.")));
const say=(t,on)=>{status.textContent=t||"",status.classList.toggle("on",!!t)};
// The board is pulled in pages of 100 runs, the most one leaderboard request gives. More pages
// load as the list is scrolled to the bottom or when Load more runs is pressed.
const PAGE=100;
let rows=[],total=0,loading=null,gen=0,checkSeq=0;
const onWait=(n,ms)=>say(tr("Too many requests, retrying")+" "+Math.max(1,Math.ceil(ms/1000))+" s ("+n+")\u2026",!1);
const paintInfo=()=>{
info.textContent=rows.length+(total>rows.length?" / "+total:"")+" "+tr("runs")+" \u00b7 "+trackLabel(curTrack.id)+" \u00b7 "+tr(copyBoard());
if(rows.length&&rows.length<total){foot.style.display="",footInfo.textContent=rows.length+" / "+total+" "+tr("loaded"),moreBtn.disabled=!1,moreBtn.textContent=tr("Load")+" "+Math.min(PAGE,total-rows.length)+" "+tr("more")}
else foot.style.display="none"};
const addRow=(en,i)=>{
const row=el("div","pt-replay"),top=el("div","pt-rtop");
top.appendChild(el("span","pt-rname","#"+(i+1)+" "+(en.nickname||"?")));
top.appendChild(el("span","pt-rtime",fmtTime(en.frames)));
const chk=el("button","pt-play",tr("Check"));chk.type="button",chk.title=tr("Compare this run's inputs with the runs next to it");
chk.addEventListener("click",(ev=>{ev.preventDefault(),ev.stopPropagation();const seq=++checkSeq;catchCheck(en,i,rows,chk,say,report,cntIn.value,prog,loadPage,()=>seq!==checkSeq)}));
top.appendChild(chk);row.appendChild(top);
const badge=cheatBadgeText(en);row.appendChild(el("div","pt-rmeta",badge?badge:tr("clean")));
list.appendChild(row)};
const loadPage=()=>{
if(loading)return loading;
const g=gen;
moreBtn.disabled=!0;
const p=(async()=>{
try{
const d=await catchCall(copyBase()+"/v6/leaderboard?version=0.6.3&trackId="+encodeURIComponent(curTrack.id)+"&skip="+rows.length+"&amount="+PAGE+"&onlyVerified=false",onWait);
if(g!==gen)return rows.length;
const ent=(d&&d.entries)||[];
total=ent.length?Math.max(rows.length+ent.length,Number(d&&d.total)||0):rows.length;
for(const en of ent){rows.push(en);addRow(en,rows.length-1)}
if(!rows.length)list.appendChild(el("div","pt-empty",tr("No leaderboard entries for this track yet.")));
say("",!1);paintInfo();
}catch(err){if(g===gen){say(tr("Could not load the leaderboard: ")+((err&&err.message)||err),!0);paintInfo()}}
return rows.length})();
loading=p;
const done=()=>{if(loading===p)loading=null;if(g===gen)moreBtn.disabled=!1};
p.then(done,done);
return p};
const paint=async()=>{
gen++;checkSeq++;loading=null;rows=[];total=0;report.textContent="";list.textContent="";say("",!1);progWrap.style.display="none";foot.style.display="none";
const sc=pane.parentNode;if(sc&&"scrollTop" in sc)sc.scrollTop=0;
if(!curTrack.id){info.textContent="";list.appendChild(el("div","pt-empty",tr("Open the track you want to check first.")));return}
info.textContent=tr("Loading leaderboard\u2026");
await loadPage()};
// Auto-load the next page when the list is scrolled near the bottom.
const sc=pane.parentNode;
if(sc&&sc.addEventListener)sc.addEventListener("scroll",(()=>{if(!curTrack.id||loading||!rows.length||rows.length>=total)return;if(sc.scrollTop+sc.clientHeight>=sc.scrollHeight-140)loadPage()}));
moreBtn.addEventListener("click",(ev=>{ev.preventDefault();if(!loading)loadPage()}));
// A hidden tab makes no request: a track change stops any Check that is still running and drops
// the old list; opening the tab again calls paint() and loads the board of the new track.
tabHooks["Cheat catcher"]=()=>{if(currentTab==="Cheat catcher"){paint();return}gen++;checkSeq++;loading=null;report.textContent="";list.textContent="";say("",!1);progWrap.style.display="none";foot.style.display="none"};
rfr.addEventListener("click",(ev=>{ev.preventDefault(),say("",!1),paint()}));
}
function buildUI(){
if(document.getElementById("pt-mod-panel"))return;
const css=document.createElement("style");
css.textContent=`#pt-mod-panel{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:2147483647;width:min(540px,92vw);max-height:88vh;overflow:hidden;padding:14px 16px;box-sizing:border-box;border-radius:6px;background:rgba(17,32,82,.94);color:#fff;font-family:inherit;font-size:15px;box-shadow:0 12px 38px rgba(0,0,0,.55);user-select:none;-webkit-user-select:none;display:flex;flex-direction:column}
#pt-mod-panel .pt-head{cursor:grab;touch-action:none}
#pt-mod-panel .pt-head:active{cursor:grabbing}
#pt-mod-panel .pt-resize{position:absolute;right:3px;bottom:3px;width:16px;height:16px;cursor:nwse-resize;touch-action:none;border-radius:2px;background:linear-gradient(135deg,transparent 0 42%,rgba(255,255,255,.4) 42% 54%,transparent 54% 100%)}
#pt-mod-panel .pt-head{display:flex;align-items:center;justify-content:space-between;margin:0 0 6px;cursor:grab;touch-action:none}
#pt-mod-panel .pt-title{font-size:13px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;opacity:.85}
#pt-mod-panel .pt-close{padding:0 2px;border:0;background:none;color:#fff;font:inherit;font-size:16px;line-height:1;cursor:pointer;opacity:.7}
#pt-mod-panel .pt-close:hover{opacity:1}
#pt-mod-panel .pt-tabs{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 6px}
#pt-mod-panel .pt-tab{flex:1 1 auto;padding:6px 8px;border:0;border-radius:3px;background:rgba(255,255,255,.08);color:#fff;font:inherit;font-size:12px;cursor:pointer}
#pt-mod-panel .pt-tab:hover{background:rgba(255,255,255,.16)}
#pt-mod-panel .pt-tab.active{background:rgba(255,255,255,.26)}
#pt-mod-panel .pt-pane{display:block}
#pt-mod-panel .pt-pane-wrap{flex:1 1 auto;min-height:0;overflow:auto;margin-top:2px}
#pt-mod-panel .pt-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 0}
#pt-mod-panel .pt-label{opacity:.9;font-size:14px}
#pt-mod-panel .pt-key{min-width:78px;padding:4px 6px;border:1px solid rgba(255,255,255,.2);border-radius:3px;background:rgba(0,0,0,.28);color:#fff;font:inherit;font-size:12px;cursor:pointer}
#pt-mod-panel .pt-key:hover{background:rgba(0,0,0,.42)}
#pt-mod-panel .pt-key.capturing{border-color:#ffd453;color:#ffd453}
#pt-mod-panel .pt-wide{display:block;width:100%;margin-top:6px;padding:5px;border:0;border-radius:3px;background:rgba(255,255,255,.14);color:#fff;font:inherit;font-size:12px;cursor:pointer}
#pt-mod-panel .pt-wide:hover{background:rgba(255,255,255,.22)}
#pt-mod-panel .pt-secondary{background:rgba(255,255,255,.06)}
#pt-mod-panel .pt-hint{margin-top:6px;font-size:11px;line-height:1.4;opacity:.62}
#pt-mod-panel .pt-seg{display:flex;flex-wrap:wrap;gap:3px;justify-content:flex-end;max-width:330px}
#pt-mod-panel .pt-segbtn{padding:3px 8px;border:0;border-radius:3px;background:rgba(255,255,255,.1);color:#fff;font:inherit;font-size:11px;cursor:pointer}
#pt-mod-panel .pt-segbtn:hover{background:rgba(255,255,255,.2)}
#pt-mod-panel .pt-segbtn.active{background:rgba(127,182,255,.42);box-shadow:inset 0 0 0 1px rgba(127,182,255,.85)}
#pt-mod-panel .pt-help-h{margin:10px 0 2px;font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;opacity:.8}
#pt-mod-panel .pt-help-h:first-child{margin-top:0}
#pt-mod-panel .pt-help-p{margin:0 0 5px;font-size:12px;line-height:1.45;opacity:.85}
#pt-mod-panel .pt-count{font-size:12px;opacity:.8}
#pt-mod-panel .pt-mini{padding:3px 8px;border:0;border-radius:3px;background:rgba(127,182,255,.2);color:#fff;font:inherit;font-size:11px;cursor:pointer}
#pt-mod-panel .pt-mini:hover{background:rgba(127,182,255,.34)}
#pt-mod-panel .pt-frame{width:66px;margin-right:2px;font-size:11px}
#pt-mod-panel .pt-num{width:92px;padding:3px 6px;border:1px solid rgba(255,255,255,.2);border-radius:3px;background:rgba(0,0,0,.28);color:#fff;font:inherit;font-size:11px;font-variant-numeric:tabular-nums}
html.pt-touch #pt-mod-panel .pt-frame{width:96px;font-size:15px}
html.pt-touch #pt-mod-panel .pt-num{width:130px;padding:8px 10px;font-size:15px}
#pt-mod-panel .pt-list{max-height:38vh;overflow:auto;margin-top:2px}
#pt-mod-panel .pt-list::-webkit-scrollbar{width:6px}
#pt-mod-panel .pt-list::-webkit-scrollbar-thumb{background:rgba(255,255,255,.25);border-radius:3px}
#pt-mod-panel .pt-replay{padding:4px 2px;border-bottom:1px solid rgba(255,255,255,.08)}
#pt-mod-panel .pt-replay:last-child{border-bottom:0}
#pt-mod-panel .pt-rtop{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
#pt-mod-panel .pt-rname{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pt-mod-panel .pt-rtime{font-size:12px;font-variant-numeric:tabular-nums;opacity:.9;margin-left:auto}
#pt-mod-panel .pt-play{padding:1px 7px;border:0;border-radius:3px;background:rgba(120,200,255,.22);color:#fff;font:inherit;font-size:10px;line-height:1.5;cursor:pointer}
#pt-mod-panel .pt-play:hover{background:rgba(120,200,255,.4)}
#pt-mod-panel .pt-rmeta{font-size:10px;opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pt-mod-panel .pt-status{margin-top:6px;font-size:10px;line-height:1.3;opacity:0;transition:opacity .15s}
#pt-mod-panel .pt-status.on{opacity:.85}
#pt-mod-panel .pt-toggle{min-width:56px;padding:4px 8px;border:1px solid rgba(255,255,255,.2);border-radius:3px;background:rgba(0,0,0,.28);color:#fff;font:inherit;font-size:12px;cursor:pointer}
#pt-mod-panel .pt-toggle.on{border-color:#7fe08a;color:#7fe08a;background:rgba(127,224,138,.12)}
#pt-mod-panel .pt-sliderwrap{display:flex;align-items:center;gap:6px}
#pt-mod-panel .pt-slide{position:relative;width:104px;height:20px;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}
#pt-mod-panel .pt-slide::before{content:"";position:absolute;left:0;right:0;top:50%;height:6px;margin-top:-3px;border-radius:3px;background:rgba(255,255,255,.22)}
#pt-mod-panel .pt-slide-fill{position:absolute;left:0;top:50%;height:6px;margin-top:-3px;border-radius:3px;background:#7fb6ff;pointer-events:none}
#pt-mod-panel .pt-slide-knob{position:absolute;top:50%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#7fb6ff;box-shadow:0 1px 2px rgba(0,0,0,.5);pointer-events:none}
#pt-mod-panel .pt-pad{display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,26px);gap:4px;margin:2px 0 6px}
#pt-mod-panel .pt-padbtn{padding:0;border:0;border-radius:3px;background:rgba(255,255,255,.1);color:#fff;font:inherit;font-size:13px;line-height:1;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}
#pt-mod-panel .pt-padbtn:hover{background:rgba(255,255,255,.18)}
#pt-mod-panel .pt-padbtn.down{background:rgba(127,182,255,.4)}
#pt-mod-panel .pt-padbtn.empty{visibility:hidden;pointer-events:none}
#pt-mod-panel .pt-val{font-size:11px;opacity:.8;min-width:34px;text-align:right;font-variant-numeric:tabular-nums}
#pt-mod-panel .pt-meta{font-size:12px;font-variant-numeric:tabular-nums;opacity:.9}
#pt-progress{position:fixed;top:calc(6px + var(--safe-area-vertical,0px));left:50%;transform:translateX(-50%);z-index:2147483600;display:flex;align-items:center;gap:8px;width:min(60vw,620px);pointer-events:none;font-family:inherit;color:#fff}
#pt-progress .pt-pbar{position:relative;flex:1;height:9px;border-radius:5px;background:rgba(10,20,45,.55);box-shadow:0 1px 4px rgba(0,0,0,.4);overflow:hidden}
#pt-progress .pt-pfill{height:100%;width:0%;border-radius:5px;background:linear-gradient(90deg,#63d2ff,#7fe08a);transition:width .18s ease-out}
#pt-progress .pt-ptext{font-size:11px;font-variant-numeric:tabular-nums;text-shadow:0 1px 3px rgba(0,0,0,.6);min-width:36px;text-align:left}
#pt-progress.stale{opacity:.45}
#pt-keys{position:fixed;left:calc(10px + var(--safe-area-horizontal,0px));bottom:calc(10px + var(--safe-area-vertical,0px));z-index:2147483600;display:flex;flex-wrap:wrap;gap:4px;max-width:40vw;pointer-events:none;font-family:inherit}
#pt-keys .pt-chip{padding:2px 7px;border-radius:4px;background:rgba(10,20,45,.6);border:1px solid rgba(255,255,255,.18);color:#fff;font-size:12px;font-variant-numeric:tabular-nums;box-shadow:0 1px 4px rgba(0,0,0,.35)}
#pt-fab{position:fixed;right:calc(12px + var(--safe-area-horizontal,0px));bottom:calc(12px + var(--safe-area-vertical,0px));z-index:2147483646;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:rgba(17,32,82,.88);color:#fff;font:inherit;font-size:17px;line-height:44px;text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.45);cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;opacity:.85}
#pt-fab:hover{opacity:1}
#pt-fab:active{transform:scale(.94)}
#pt-fab:focus{outline:0}
html.pt-touch #pt-mod-panel{width:min(700px,96vw);max-height:94vh;font-size:17px}
html.pt-touch #pt-mod-panel .pt-title{font-size:15px}
html.pt-touch #pt-mod-panel .pt-close{font-size:27px;padding:0 6px}
html.pt-touch #pt-mod-panel .pt-tab{font-size:15px;padding:10px 10px}
html.pt-touch #pt-mod-panel .pt-label{font-size:17px}
html.pt-touch #pt-mod-panel .pt-key{font-size:15px;min-width:104px;padding:9px 8px}
html.pt-touch #pt-mod-panel .pt-wide{font-size:16px;padding:11px}
html.pt-touch #pt-mod-panel .pt-hint{font-size:14px;line-height:1.55}
html.pt-touch #pt-mod-panel .pt-help-h{font-size:14px}
html.pt-touch #pt-mod-panel .pt-help-p{font-size:15px;line-height:1.6}
html.pt-touch #pt-mod-panel .pt-count{font-size:14px}
html.pt-touch #pt-mod-panel .pt-mini{font-size:14px;padding:8px 12px}
html.pt-touch #pt-mod-panel .pt-list{max-height:46vh}
html.pt-touch #pt-mod-panel .pt-replay{padding:8px 2px}
html.pt-touch #pt-mod-panel .pt-rname{font-size:15px}
html.pt-touch #pt-mod-panel .pt-rtime{font-size:15px}
html.pt-touch #pt-mod-panel .pt-play{font-size:14px;padding:7px 14px;line-height:1.4}
html.pt-touch #pt-mod-panel .pt-rmeta{font-size:12px}
html.pt-touch #pt-mod-panel .pt-status{font-size:13px}
html.pt-touch #pt-mod-panel .pt-toggle{font-size:15px;padding:9px 12px;min-width:70px}
html.pt-touch #pt-mod-panel .pt-segbtn{font-size:14px;padding:8px 12px}
html.pt-touch #pt-mod-panel .pt-seg{max-width:58%}
html.pt-touch #pt-mod-panel .pt-val,html.pt-touch #pt-mod-panel .pt-meta{font-size:14px}
html.pt-touch #pt-mod-panel .pt-slide{width:150px;height:34px}
html.pt-touch #pt-mod-panel .pt-slide::before{height:10px;margin-top:-5px}
html.pt-touch #pt-mod-panel .pt-slide-fill{height:10px;margin-top:-5px}
html.pt-touch #pt-mod-panel .pt-slide-knob{width:24px;height:24px;margin:-12px 0 0 -12px}
html.pt-touch #pt-mod-panel .pt-pad{grid-template-rows:repeat(2,46px)}
html.pt-touch #pt-mod-panel .pt-padbtn{font-size:18px}
html.pt-touch #pt-keys .pt-chip{font-size:15px;padding:5px 9px}
html.pt-touch #pt-progress .pt-ptext{font-size:14px}
html.pt-touch #pt-progress .pt-pbar{height:12px}
html.pt-touch #pt-fab{width:56px;height:56px;line-height:56px;font-size:22px}`;
document.head.appendChild(css);
if(TOUCH)document.documentElement.classList.add("pt-touch");
panel=el("div");panel.id="pt-mod-panel";panel.style.display="none";
const head=el("div","pt-head");head.appendChild(el("span","pt-title","PolyMod"));
// The board switch lives in the header because the panel's own lists are not the only thing
// that reads through it: the cheat badges on the game's leaderboard do too.
if(BOARD_SWITCH){boardBtn=el("button","pt-mini","");boardBtn.type="button";boardBtn.style.marginLeft="auto",boardBtn.style.marginRight="8px";boardBtn.addEventListener("click",(e=>{e.preventDefault(),setBoard("public"===boardSrc?"private":"public"),boardBtn.blur()}));head.appendChild(boardBtn),boardHooks.add(syncBoardBtn),syncBoardBtn()}
langBtn=el("button","pt-mini","de"===lang?"DE":"EN");langBtn.type="button";langBtn.title="de"===lang?"Auf Englisch umschalten":"Switch to German";langBtn.style.marginLeft=BOARD_SWITCH?"0":"auto",langBtn.style.marginRight="8px";langBtn.addEventListener("click",(e=>{e.preventDefault(),setLang("de"===lang?"en":"de")}));
const close=el("button","pt-close","\u00d7");close.type="button",close.title=tr("Close (Right Shift)"),close.addEventListener("click",(e=>{e.preventDefault(),open=!1,applyOpen()}));
head.appendChild(langBtn),head.appendChild(close),panel.appendChild(head);
tabBar=el("div","pt-tabs"),panelBody=el("div","pt-pane-wrap"),panel.appendChild(tabBar),panel.appendChild(panelBody);
document.body.appendChild(panel);
fabEl=el("button","","\u2630");fabEl.id="pt-fab";fabEl.type="button";fabEl.title=tr("Open PolyMod");fabEl.setAttribute("aria-label",tr("Open PolyMod"));
fabEl.addEventListener("click",(e=>{e.preventDefault(),e.stopPropagation(),open=!open,applyOpen(),fabEl.blur()}));
document.body.appendChild(fabEl);
const grip=el("div","pt-resize");grip.title=tr("Drag to resize");panel.appendChild(grip);
head.addEventListener("pointerdown",startDrag),head.addEventListener("pointermove",moveDrag),head.addEventListener("pointerup",endDrag),head.addEventListener("pointercancel",endDrag);
grip.addEventListener("pointerdown",startResize),grip.addEventListener("pointermove",moveResize),grip.addEventListener("pointerup",endResize),grip.addEventListener("pointercancel",endResize);
applyLayout();
buildHud();
addTab("Camera",buildCameraTab);
addTab("Replays",buildReplaysTab);
addTab("Copy run",buildCopyTab,!0);
addTab("Move editor",buildMoveTab,!0);
addTab("Optimize",buildOptTab,!0);
addTab("Brain",buildBrainTab);
addTab("Cheat catcher",buildCatchTab);
addTab("HUD",buildHudTab);
addTab("Graphics",buildGraphicsTab);
addTab("Cheats",buildCheatsTab);
addTab("Slow motion",buildSlowTab);
if(APIBASE)addTab("Admin",buildAdminTab);
// Only a packaged build carries build-info.json, so the web build and the extension never see it.
loadBuildInfo().then((function(info){if(!info)return;ptBuildInfo=info,addTab("Update",buildUpdateTab)}));
addTab("Help",buildHelpTab);
addTab("Debug",buildDebugTab);
// The copy tools stay out of the tab bar, with nothing in the panel pointing at them,
// until "copy" is typed and Enter is pressed while the panel is open.
let gateBuf="";
function unlockSecretTabs(){
let any=!1;
for(let i=0;i<tabs.length;i++){
const t=tabs[i];
if(!t.hidden)continue;
t.hidden=!1,any=!0;
let next=null;
for(let j=i+1;j<tabs.length;j++)if(tabs[j].btn.parentNode){next=tabs[j].btn;break}
tabBar.insertBefore(t.btn,next)}
any&&showTab("Copy run");
return any}
unlockTabsHook=unlockSecretTabs;
window.addEventListener("keydown",(function(e){
if(!open||!panel||typing())return;
if("Enter"===e.key||"Enter"===e.code){const hit=/copy$/.test(gateBuf);gateBuf="",hit&&(e.preventDefault(),e.stopPropagation(),unlockSecretTabs());return}
if(/^[a-z]$/i.test(e.key||""))gateBuf=(gateBuf+e.key.toLowerCase()).slice(-12)
}),!0);
let seenHelp=!1;try{seenHelp="1"===localStorage.getItem("ptSeenHelp")}catch(e){}
showTab(seenHelp?"Camera":"Help");
try{seenHelp||localStorage.setItem("ptSeenHelp","1")}catch(e){}
render();
localizeTitles(panel);
applyOpen();
requestAnimationFrame(loop);
}
"loading"===document.readyState?document.addEventListener("DOMContentLoaded",buildUI):buildUI();
})();
