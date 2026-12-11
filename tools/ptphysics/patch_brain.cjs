// Inline the driver network into a simulation worker, so the page can drive with the same brain
// the offline trainer trains. The worker already has the Autopilot hook that replaces the
// keyboard's controls; this adds one more source in front of it:
//
//   self.__ptBrain      the network (weights), armed over the message port with {ptBrain}
//   self.__ptSaveState  called from the worker's own step, so the brain reads the car of *this*
//                       frame rather than whichever car was stepped last
//   self.__ptBrainCtl   the per-frame controls, or null to fall through to Autopilot / keyboard
//
// The features and the forward pass come from brain.mjs, the same file host.mjs imports, so a
// run trained offline and a run driven in the browser cannot disagree about what the car sees.
const fs = require("fs");
const path = require("path");

const SOURCE = fs.readFileSync(path.join(__dirname, "brain.mjs"), "utf8").replace(/^export /gm, "");

// The object literal both update loops build for a user-controlled car.
const UCTL =
  "{up:t.userControls.up,right:t.userControls.right,down:t.userControls.down,left:t.userControls.left,reset:t.userControls.reset}";
const AUTOPILOT = "((self.__ptAutoCtl&&self.__ptAutoCtl(t.frames))||" + UCTL + ")";

function brainIife() {
  return [
    ";(function(){var g=self;if(g.__ptBrainSetup)return;g.__ptBrainSetup=1;",
    SOURCE,
    "\nvar brain=null,prev={};g.__ptStates=g.__ptStates||{};",
    // The 227-byte state is written by the step that just ran, so this stores the car's own
    // frame - the shared buffer is overwritten by the next car in a multiplayer world.
    "g.__ptSaveState=function(car,dv,h,at){try{",
    "var fl=h[at+11],po=at+14+(2&fl?3:0);",
    "g.__ptStates[car.id]={frame:h[at+4]|h[at+5]<<8|h[at+6]<<16,speed:dv.getFloat32(at+7,true),flags:fl,finished:!!(2&fl),cp:h[at+12]|h[at+13]<<8,x:dv.getFloat32(po,true),y:dv.getFloat32(po+4,true),z:dv.getFloat32(po+8,true),qx:dv.getFloat32(po+12,true),qy:dv.getFloat32(po+16,true),qz:dv.getFloat32(po+20,true),qw:dv.getFloat32(po+24,true)};",
    "}catch(e){}};",
    "g.__ptBrainSet=function(b){brain=b&&b.w&&b.w.length?b:null;prev={};g.__ptBrainLast=null;try{postMessage({ptBrainReady:!!brain})}catch(e){}};",
    "g.__ptBrainCtl=function(frame,car){",
    "if(!brain||!car)return null;",
    "var s=g.__ptStates[car.id];if(!s||s.finished)return null;",
    "var p=prev[car.id],bits=p?p.bits:0;",
    "var out=policyForward(brain,featuresOf(s,p?p.state:null,bits));",
    "prev[car.id]={state:s,bits:out};g.__ptBrainLast={frame:s.frame,speed:s.speed,keys:out,finished:!!s.finished};",
    "return {up:!!(1&out),right:!!(2&out),down:!!(4&out),left:!!(8&out),reset:!1};",
    "};",
    "})();",
  ].join("");
}

// The page can ask what the network is pressing right now, so the mod can tell an armed car that
// is silent apart from a race that has not started. Kept separate from the rest so an already
// patched worker picks it up too.
function patchStatus(w, report) {
  if (w.includes("__ptBrainLast")) return w;
  const saved = "prev[car.id]={state:s,bits:out};";
  const reset = "g.__ptBrainSet=function(b){brain=b&&b.w&&b.w.length?b:null;prev={};";
  const hook = "switch(r.messageType){";
  if (!w.includes(saved) || !w.includes(reset) || !w.includes(hook)) {
    throw new Error("brain: status anchors missing");
  }
  w = w.replace(saved, saved + "g.__ptBrainLast={frame:s.frame,speed:s.speed,keys:out,finished:!!s.finished};");
  w = w.replace(reset, reset + "g.__ptBrainLast=null;");
  w = w.replace(hook, "if(r&&void 0!==r.ptBrainAsk){try{postMessage({ptBrainNow:self.__ptBrainLast||null})}catch(_b){}return}" + hook);
  report.push("brain status reply");
  return w;
}

function patchWorker(w) {
  const report = [];
  if (w.includes("g.__ptBrainSetup=1")) {
    report.push("brain hook already present");
    return { text: patchStatus(w, report), report: report.join(", ") };
  }
  w = brainIife() + w;
  report.push("brain inlined");

  // After the frame bytes are written: the brain sees the same frame index the trainer's
  // parseCarState does, not the one the wasm left in the buffer from the previous step.
  const frameBytes = "if(null!=f){h[i+4]=255&f,h[i+5]=f>>8&255,h[i+6]=f>>16&255}";
  const frameCount = w.split(frameBytes).length - 1;
  if (frameCount !== 1) throw new Error("brain: expected one state writer, found " + frameCount);
  w = w.replace(frameBytes, frameBytes + "try{self.__ptSaveState&&self.__ptSaveState(e,dv,h,i)}catch(_b){}");
  report.push("state saved per car");

  const wrapped = "((self.__ptBrain&&self.__ptBrainCtl(t.frames,t))||" + AUTOPILOT + ")";
  if (w.includes(AUTOPILOT)) {
    const count = w.split(AUTOPILOT).length - 1;
    w = w.split(AUTOPILOT).join(wrapped);
    report.push("controls hooked in " + count + " loop(s)");
  } else if (w.includes(UCTL)) {
    // A worker without the Autopilot patch: the brain is the only extra source.
    const count = w.split(UCTL).length - 1;
    w = w.split(UCTL).join("((self.__ptBrain&&self.__ptBrainCtl(t.frames,t))||" + UCTL + ")");
    report.push("controls hooked in " + count + " loop(s), no autopilot");
  } else {
    throw new Error("brain: controls anchor missing");
  }

  const hook = "switch(r.messageType){";
  if (!w.includes(hook)) throw new Error("brain: message anchor missing");
  w = w.replace(hook,
    "if(r&&void 0!==r.ptBrain){try{self.__ptBrainSet(r.ptBrain)}catch(_b){}return}" + hook);
  report.push("message port hooked");

  return { text: patchStatus(w, report), report: report.join(", ") };
}

module.exports = { patchWorker };
