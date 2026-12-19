// Inline the AI driver into a simulation worker, so the page can drive and train with the same
// driver the tools use. The worker already has the Autopilot hook that replaces the keyboard's
// controls; this adds the AI in front of it:
//
//   self.__ptBrain      the driver (path + settings), armed over the message port with {ptBrain}
//   self.__ptSaveState  called from the worker's own step, so the driver reads the car of *this*
//                       frame rather than whichever car was stepped last
//   self.__ptBrainCtl   the per-frame controls, or null to fall through to Autopilot / keyboard
//
// Training uses the worker's own fast Verify path (`__ptTrainStep`):
//   {ptTrain:{mode:"trace",stride}}  replay a recording and log the car's line and speed
//   {ptTrain:{mode:"drive",policy}}  let a candidate driver drive and log its keys
//   {ptTrainDump:1}                  ask for the log of the last run (and clear the mode)
//
// The driver comes from brain.mjs, the same file host.mjs imports and build_brain.cjs inlines,
// so a driver trained in the page and a driver run on the host cannot disagree.
const fs = require("fs");
const path = require("path");

const SOURCE = fs.readFileSync(path.join(__dirname, "brain.mjs"), "utf8").replace(/^export /gm, "");

// The object literal both update loops build for a user-controlled car.
const UCTL =
  "{up:t.userControls.up,right:t.userControls.right,down:t.userControls.down,left:t.userControls.left,reset:t.userControls.reset}";
const AUTOPILOT = "((self.__ptAutoCtl&&self.__ptAutoCtl(t.frames))||" + UCTL + ")";

// Version 6 of the inlined block (driver v5, pulsed steering). Older blocks (the neural brain
// 1/2, the older line drivers) are replaced.
const BLOCK_START = ";(function(){var g=self;if(g.__ptBrainSetup";
// The worker's Verify loop asks the trainer for each frame's keys. Version 4 also passes the
// current cheat grip, so a run recorded with grip reproduces in Verify the way it drives.
const STEP_ORIG = "n(h,a.getControls(h.frames))";
const STEP_OLD = "n(h,(self.__ptTrainStep?self.__ptTrainStep(h,a.getControls(h.frames)):a.getControls(h.frames)),h.frames)";
const STEP_NEW = "n(h,(self.__ptTrainStep?self.__ptTrainStep(h,a.getControls(h.frames)):a.getControls(h.frames)),h.frames,self.__ptCheatOpt())";

function driverIife() {
  return [
    ";(function(){var g=self;if(g.__ptBrainSetup===6)return;g.__ptBrainSetup=6;",
    SOURCE,
    "\nvar brain=null,mem={};g.__ptStates=g.__ptStates||{};",
    // The 227-byte state is written by the step that just ran, so this stores the car's own
    // frame - the shared buffer is overwritten by the next car in a multiplayer world.
    "g.__ptSaveState=function(car,dv,h,at){try{",
    "var fl=h[at+11],po=at+14+(2&fl?3:0);",
    "g.__ptStates[car.id]={frame:h[at+4]|h[at+5]<<8|h[at+6]<<16,speed:dv.getFloat32(at+7,true),flags:fl,finished:!!(2&fl),cp:h[at+12]|h[at+13]<<8,x:dv.getFloat32(po,true),y:dv.getFloat32(po+4,true),z:dv.getFloat32(po+8,true),qx:dv.getFloat32(po+12,true),qy:dv.getFloat32(po+16,true),qz:dv.getFloat32(po+20,true),qw:dv.getFloat32(po+24,true)};",
    "}catch(e){}};",
    "g.__ptBrainSet=function(b){brain=b&&b.px&&b.px.length?b:null;mem={};g.__ptBrainLast=null;try{postMessage({ptBrainReady:!!brain})}catch(e){}};",
    "g.__ptBrainCtl=function(frame,car){",
    "if(!brain||!car)return null;",
    "var s=g.__ptStates[car.id];if(!s||s.finished)return null;",
    "var m=mem[car.id]||(mem[car.id]={});",
    "var out=driverControls(brain,s,m);",
    "g.__ptBrainLast={frame:s.frame,speed:s.speed,keys:out,finished:!!s.finished,prog:Math.round(100*(m.prog||0))};",
    "return {up:!!(1&out),right:!!(2&out),down:!!(4&out),left:!!(8&out),reset:!1};",
    "};",
    "g.__ptBits=function(c){return c?((c.up?1:0)|(c.right?2:0)|(c.down?4:0)|(c.left?8:0)):0};",
    // The 4th argument of the worker's step applies the cheat grip; the trainer's Verify loop
    // reads it here so grip runs reproduce in Verify. Car speed comes from the wasm factor.
    "g.__ptCheatOpt=function(){try{var c=g.__ptCheat;if(!c)return null;var gr=+c.grip;if(!isFinite(gr)||gr<.05)gr=1;return gr!==1?{extra:0,grip:gr}:null}catch(e){return null}};",
    "g.__ptTrainBegin=function(c){g.__ptTrainMode=c&&c.mode||null;g.__ptTrainPolicy=c&&c.policy||null;g.__ptTrainStride=Math.max(1,(c&&c.stride)|0);g.__ptTrainLog=[];g.__ptTrainCtl=[];g.__ptTrainMem={};g.__ptTrainProg=0;g.__ptTrainLast=-1;};",
    "g.__ptTrainStep=function(car,rec){",
    "var m=g.__ptTrainMode;if(!m)return rec;",
    "var s=g.__ptStates[car.id],f=car.frames;if(!s)return rec;",
    "if(m==='trace'){",
    "if(f%g.__ptTrainStride===0&&g.__ptTrainLog.length<20000)g.__ptTrainLog.push([f,Math.round(s.x*100)/100,Math.round(s.z*100)/100,Math.round(s.speed*10)/10,g.__ptBits(rec),Math.round(yawOf(s)*10000)/10000]);",
    "return rec;",
    "}",
    "if(m==='drive'){",
    "if(s.finished)return rec;",
    "var mm=g.__ptTrainMem[car.id]||(g.__ptTrainMem[car.id]={});",
    "var out=driverControls(g.__ptTrainPolicy,s,mm);",
    "if((mm.prog||0)>g.__ptTrainProg)g.__ptTrainProg=mm.prog||0;",
    "if(out!==g.__ptTrainLast){g.__ptTrainLast=out;g.__ptTrainCtl.push([f,out])}",
    "if(f%g.__ptTrainStride===0&&g.__ptTrainLog.length<20000)g.__ptTrainLog.push([f,out,Math.round(s.x*10)/10,Math.round(s.z*10)/10,s.cp,Math.round(yawOf(s)*1000)/1000,Math.round(s.speed*10)/10]);",
    "return {up:!!(1&out),right:!!(2&out),down:!!(4&out),left:!!(8&out),reset:!1};",
    "}",
    "return rec;",
    "};",
    "})();",
  ].join("");
}

const MESSAGE_HOOKS =
  "if(r&&void 0!==r.ptBrain){try{self.__ptBrainSet(r.ptBrain)}catch(_b){}return}" +
  "if(r&&void 0!==r.ptBrainAsk){try{postMessage({ptBrainNow:self.__ptBrainLast||null})}catch(_b){}return}" +
  "if(r&&r.ptTrain){try{self.__ptTrainBegin(r.ptTrain)}catch(_t){}return}" +
  "if(r&&r.ptTrainDump){try{var _d={mode:self.__ptTrainMode,log:self.__ptTrainLog||[],ctl:self.__ptTrainCtl||[],progress:self.__ptTrainProg||0};self.__ptTrainMode=null;self.__ptTrainPolicy=null;postMessage({ptTrainDump:_d})}catch(_t){}return}";

// The previous patch versions put their whole driver block at one place in the file and their
// message hooks right before the worker's message switch. Strip both, so running this after a
// game or mod update replaces the old driver instead of keeping it beside the new one.
function stripOldBlock(w, report) {
  let at = -1;
  let from = 0;
  while ((at = w.indexOf(BLOCK_START, from)) >= 0) {
    const end = w.indexOf("})();", at);
    if (end < 0) break;
    w = w.slice(0, at) + w.slice(end + 5);
    report.push("old driver block removed");
    from = at;
  }
  return w;
}

function stripOldMessageHooks(w, report) {
  const hookAt = w.indexOf("switch(r.messageType){");
  if (hookAt < 0) throw new Error("brain: message anchor missing");
  const start = w.lastIndexOf("if(r&&void 0!==r.ptBrain){", hookAt);
  if (start >= 0) {
    w = w.slice(0, start) + w.slice(hookAt);
    report.push("old message hooks removed");
  }
  return w;
}

function patchWorker(w) {
  const report = [];
  const already = w.includes("g.__ptBrainSetup===6") && w.includes("postMessage({ptTrainDump:_d})") &&
    w.includes("self.__ptTrainMode=null") && w.includes(STEP_NEW);
  if (already) {
    report.push("driver hook already present");
    return { text: w, report: report.join(", ") };
  }

  const hadOld = w.includes(BLOCK_START);
  w = stripOldBlock(w, report);
  w = stripOldMessageHooks(w, report);

  // 1. Message port: arm the driver, ask its status, start training, dump the training log.
  {
    const hook = "switch(r.messageType){";
    const at = w.indexOf(hook);
    if (at < 0) throw new Error("brain: message anchor missing");
    w = w.slice(0, at) + MESSAGE_HOOKS + w.slice(at);
    report.push("message port hooked");
  }

  // 2. After the frame bytes are written: the driver sees the frame index the trainer expects.
  {
    const frameBytes = "if(null!=f){h[i+4]=255&f,h[i+5]=f>>8&255,h[i+6]=f>>16&255}";
    const frameCount = w.split(frameBytes).length - 1;
    if (!frameCount) throw new Error("brain: state writer anchor missing");
    if (!w.includes("self.__ptSaveState&&")) {
      w = w.replace(frameBytes, frameBytes + "try{self.__ptSaveState&&self.__ptSaveState(e,dv,h,i)}catch(_b){}");
      report.push("state saved per car");
    } else {
      report.push("state hook present");
    }
  }

  // 3. Controls: the AI first, then Autopilot, then the keyboard.
  {
    const wrapped = "((self.__ptBrain&&self.__ptBrainCtl(t.frames,t))||" + AUTOPILOT + ")";
    if (w.includes("self.__ptBrain&&self.__ptBrainCtl(t.frames,t)")) {
      report.push("controls hook present");
    } else if (w.includes(AUTOPILOT)) {
      const count = w.split(AUTOPILOT).length - 1;
      w = w.split(AUTOPILOT).join(wrapped);
      report.push("controls hooked in " + count + " loop(s)");
    } else if (w.includes(UCTL)) {
      const count = w.split(UCTL).length - 1;
      w = w.split(UCTL).join("((self.__ptBrain&&self.__ptBrainCtl(t.frames,t))||" + UCTL + ")");
      report.push("controls hooked in " + count + " loop(s), no autopilot");
    } else {
      throw new Error("brain: controls anchor missing");
    }
  }

  // 4. The worker's Verify loop asks the trainer for each frame's keys, and steps with the
  //    current cheat grip.
  {
    if (w.includes(STEP_NEW)) {
      report.push("training drives verify");
    } else if (w.includes(STEP_OLD)) {
      w = w.replace(STEP_OLD, STEP_NEW);
      report.push("verify grip added");
    } else if (w.includes(STEP_ORIG)) {
      w = w.replace(STEP_ORIG, STEP_NEW);
      report.push("training drives verify");
    } else {
      throw new Error("brain: verify step anchor missing");
    }
  }

  // 5. The driver itself, at the top of the worker.
  w = driverIife() + w;
  report.push("driver v6 inlined");
  return { text: w, report: report.join(", ") };
}

module.exports = { patchWorker };
