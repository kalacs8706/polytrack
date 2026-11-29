// Put the driver network into the shipped simulation worker.
//
// web/ is what Render serves, and the worker in it is a patched build of the game's own worker.
// Running this adds (or refreshes) the brain hook in place; it is safe to run again after an
// upstream worker update. rebuild_polymod.cjs calls the same patcher after it rebuilds from the
// extracted game, so a full rebuild and this file agree.
const fs = require("fs");
const path = require("path");
const { patchWorker } = require("./tools/ptphysics/patch_brain.cjs");

const target = path.join(__dirname, "web", "simulation_worker.bundle.js");
const source = fs.readFileSync(target, "utf8");
const { text, report } = patchWorker(source);
if (text === source) {
  console.log("worker: " + report);
} else {
  fs.writeFileSync(target, text);
  console.log("worker patched: " + report + " (" + source.length + " -> " + text.length + " bytes)");
}
