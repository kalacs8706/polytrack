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
    trainHooks(),
    "})();",
  ].join("");
}

// Training in the page: the worker replays a run through its own fast Verify path, and this hook
// decides the keys for every frame of it. `trace` records what the car saw and which keys were
// held, so the page can copy the run; `drive` lets a network drive the whole run, and its keys,
// positions and checkpoints come back so the page can score it and write it as a recording.
// Both modes run inside Verify, so a full run takes one message instead of one per frame.
function trainHooks() {
  return [
    "g.__ptBits=function(c){return c?((c.up?1:0)|(c.right?2:0)|(c.down?4:0)|(c.left?8:0)):0};",
    "g.__ptTrainFeatures=FEATURE_COUNT;",
    "g.__ptTrainBegin=function(c){g.__ptTrainMode=c&&c.mode||null;g.__ptTrainPolicy=c&&c.policy||null;g.__ptTrainStride=Math.max(1,(c&&c.stride)|0);g.__ptTrainSamples=[];g.__ptTrainLog=[];g.__ptTrainLastState=null;g.__ptTrainLastBits=0;};",
    "g.__ptTrainStep=function(car,rec){",
    "var m=g.__ptTrainMode;if(!m)return rec;",
    "var s=g.__ptStates[car.id],f=car.frames,l=g.__ptTrainLastState;",
    "if(m==='trace'){",
    "if(s&&!s.finished&&f%g.__ptTrainStride===0&&g.__ptTrainSamples.length<200000)g.__ptTrainSamples.push(featuresOf(s,l,g.__ptTrainLastBits).concat([g.__ptBits(rec)]));",
    "g.__ptTrainLastState=s;g.__ptTrainLastBits=g.__ptBits(rec);return rec;",
    "}",
    "if(m==='drive'){",
    "if(!s||s.finished)return rec;",
    "var fv=featuresOf(s,l,g.__ptTrainLastBits),out=policyForward(g.__ptTrainPolicy,fv);",
    "g.__ptTrainLastState=s;g.__ptTrainLastBits=out;",
    "if(f%g.__ptTrainStride===0&&g.__ptTrainLog.length<200000)g.__ptTrainLog.push([f,out,Math.round(s.x*10)/10,Math.round(s.z*10)/10,s.cp].concat(fv));",
    "return {up:!!(1&out),right:!!(2&out),down:!!(4&out),left:!!(8&out),reset:false};",
    "}",
    "return rec;",
    "};",
  ].join("");
}

// Kept separate from the rest so a worker that already has the brain picks the training hook up
// too (the shipped bundle is built from an older patch pass).
function patchTrain(w, report) {
  if (w.includes("__ptTrainStep")) {
    // The first version labelled a sample with the keys held on the frame before it, so a clone
    // learned to press what the run pressed last. Fix that line in place.
    const oldLabel = "featuresOf(s,l,g.__ptTrainLastBits).concat([g.__ptTrainLastBits])";
    if (w.includes(oldLabel)) {
      w = w.split(oldLabel).join("featuresOf(s,l,g.__ptTrainLastBits).concat([g.__ptBits(rec)])");
      report.push("train label fixed");
    }
    // The first drive log held only the position and the keys; the page also needs the
    // features the policy sees to label its own states from the copied run.
    const oldLog = "g.__ptTrainLog.push([f,out,Math.round(s.x*10)/10,Math.round(s.z*10)/10,s.cp]);";
    if (w.includes(oldLog)) {
      w = w.split(oldLog).join("g.__ptTrainLog.push([f,out,Math.round(s.x*10)/10,Math.round(s.z*10)/10,s.cp].concat(fv));");
      report.push("train log widened");
    }
    const oldPol = "var out=policyForward(g.__ptTrainPolicy,featuresOf(s,l,g.__ptTrainLastBits));";
    if (w.includes(oldPol)) {
      w = w.split(oldPol).join("var fv=featuresOf(s,l,g.__ptTrainLastBits),out=policyForward(g.__ptTrainPolicy,fv);");
      report.push("train features kept");
    }
    report.push("train hook present");
    return w;
  }
  const ctl = "return {up:!!(1&out),right:!!(2&out),down:!!(4&out),left:!!(8&out),reset:!1};};";
  if (!w.includes(ctl)) throw new Error("brain: train anchor missing");
  w = w.replace(ctl, ctl + trainHooks());
  report.push("train hook added");
  const hook = "switch(r.messageType){";
  if (!w.includes(hook)) throw new Error("brain: train message anchor missing");
  w = w.replace(hook,
    "if(r&&r.ptTrain){try{self.__ptTrainBegin(r.ptTrain)}catch(_t){}return}" +
    "if(r&&r.ptTrainDump){try{var _sm=self.__ptTrainSamples||[],_n=(self.__ptTrainFeatures||18)+1,_fl=new Float32Array(_sm.length*_n),_i;" +
    "for(_i=0;_i<_sm.length;_i++)_fl.set(_sm[_i],_i*_n);" +
    "postMessage({ptTrainDump:{mode:self.__ptTrainMode,flat:_fl,count:_sm.length,log:self.__ptTrainLog||[]}})}catch(_t){}return}" + hook);
  report.push("train messages");
  // Verify is the worker's own fast whole-run replay; the hook decides the keys for each step.
  const step = "n(h,a.getControls(h.frames))";
  if (!w.includes(step)) throw new Error("brain: verify step anchor missing");
  w = w.replace(step,
    "n(h,(self.__ptTrainStep?self.__ptTrainStep(h,a.getControls(h.frames)):a.getControls(h.frames)),h.frames)");
  report.push("train drives verify");
  return w;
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
    return { text: patchTrain(patchStatus(w, report), report), report: report.join(", ") };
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

  return { text: patchTrain(patchStatus(w, report), report), report: report.join(", ") };
}

module.exports = { patchWorker };
