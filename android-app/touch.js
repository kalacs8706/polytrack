// On-screen controls for the Android build. PolyTrack reads the keyboard and nothing else, so on a
// phone the menus respond to taps but the car never moves. These buttons send the same key events
// a keyboard sends (arrows to drive, R to go back to the last checkpoint), and they swallow their
// own touches so the game does not also read them as a click on whatever menu is underneath.
(function(){
"use strict";
var coarse=(function(){try{return("ontouchstart"in window)||(navigator.maxTouchPoints||0)>0||!!(window.matchMedia&&matchMedia("(pointer:coarse)").matches)}catch(e){return false}})();
// Only phones and tablets get the controls, and only the real page (not a preview frame).
if(!coarse||window.top!==window.self)return;
var KEY={
up:{code:"ArrowUp",key:"ArrowUp",label:"▲"},
down:{code:"ArrowDown",key:"ArrowDown",label:"▼"},
left:{code:"ArrowLeft",key:"ArrowLeft",label:"◀"},
right:{code:"ArrowRight",key:"ArrowRight",label:"▶"},
reset:{code:"KeyR",key:"r",label:"⟲"}
};
var held={};
function send(type,kind){
// Dispatched from the canvas so it passes every listener on the way up: the game listens on the
// window, and a canvas-targeted key event still bubbles there.
try{(document.getElementById("screen")||document).dispatchEvent(new KeyboardEvent(type,{code:KEY[kind].code,key:KEY[kind].key,bubbles:true,cancelable:true}))}
catch(e){}}
function releaseAll(){
for(var kind in held)if(held[kind]){held[kind]=false;send("keyup",kind)}
}
function button(kind,style){
var b=document.createElement("div");
b.setAttribute("aria-label",kind);
b.className="pm-key";
b.textContent=KEY[kind].label;
for(var k in style)b.style[k]=style[k];
b.addEventListener("pointerdown",function(e){
e.preventDefault();e.stopPropagation();
if(!held[kind]){held[kind]=true;send("keydown",kind)}
b.classList.add("pm-down");
try{b.setPointerCapture(e.pointerId)}catch(_){}});
function end(e){
e.preventDefault();e.stopPropagation();
if(held[kind]){held[kind]=false;send("keyup",kind)}
b.classList.remove("pm-down");
}
b.addEventListener("pointerup",end);
b.addEventListener("pointercancel",end);
b.addEventListener("pointerleave",function(e){if(e.buttons===0)return;end(e)});
// The game reads touches as clicks; a control is never a click on the game.
["touchstart","touchmove","touchend","click"].forEach(function(t){
b.addEventListener(t,function(e){e.stopPropagation();e.preventDefault()},{passive:false})});
return b;
}
function build(){
if(document.getElementById("pm-touch"))return;
var css=document.createElement("style");
css.textContent=[
"#pm-touch{position:fixed;inset:0;z-index:2147483647;pointer-events:none;touch-action:none;-webkit-user-select:none;user-select:none}",
".pm-key{position:absolute;display:flex;align-items:center;justify-content:center;box-sizing:border-box;border-radius:50%;",
"pointer-events:auto;touch-action:none;-webkit-tap-highlight-color:transparent;",
"background:rgba(255,255,255,.14);border:2px solid rgba(255,255,255,.5);color:#fff;",
"font:600 26px/1 system-ui,-apple-system,Segoe UI,sans-serif;text-shadow:0 1px 3px rgba(0,0,0,.55);",
"transition:background .08s ease}",
".pm-key.pm-down{background:rgba(255,255,255,.45)}"
].join("");
document.head.appendChild(css);
var pad="calc(18px + env(safe-area-inset-bottom))";
var side="calc(16px + env(safe-area-inset-left))";
var sideR="calc(16px + env(safe-area-inset-right))";
var root=document.createElement("div");
root.id="pm-touch";
var size="86px";
root.appendChild(button("left",{left:side,bottom:pad,width:size,height:size}));
root.appendChild(button("right",{left:"calc(16px + env(safe-area-inset-left) + 96px)",bottom:pad,width:size,height:size}));
root.appendChild(button("down",{right:"calc(16px + env(safe-area-inset-right) + 96px)",bottom:pad,width:size,height:size}));
root.appendChild(button("up",{right:sideR,bottom:pad,width:size,height:size}));
root.appendChild(button("reset",{right:sideR,top:"calc(16px + env(safe-area-inset-top))",width:"58px",height:"58px",fontSize:"22px"}));
document.body.appendChild(root);
// A key held when the app goes to the background must not stay pressed.
window.addEventListener("blur",releaseAll);
document.addEventListener("visibilitychange",function(){if(document.hidden)releaseAll()});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",build);
else build();
})();
