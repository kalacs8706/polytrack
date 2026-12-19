#!/usr/bin/env node
// PolyTrack physics host for tas/polytrack_tas.py.
//
// Runs PolyTrack's own simulation worker (web/simulation_worker.bundle.js) outside a browser, so
// a run is timed on the exact physics the game and the leaderboard use. Nothing is reimplemented:
// the recording codec, the track format and the Bullet physics all come from the game's bundle,
// and the track-part geometry is the data the game itself sends its worker (see the pack below).
//
// One JSON object per line on stdin, one reply per line on stdout:
//
//   {"cmd":"pack","pack":{...}}                     -> {"ok":true,"tracks":["<id>",...]}
//   {"cmd":"verify","trackId":"<id>",
//    "recording":"...","target":30000}              -> {"ok":true,"frames":N,"finished":bool,"checkpoints":[...]}
//   {"cmd":"drive","trackId":"<id>","policy":{...},"cap":90000}
//                                                    -> {"ok":true,"frames":N,"finished":bool,"checkpoints":[...],
//                                                        "controls":[[frame,bits],...],"ticks":N}
//   {"cmd":"trace","trackId":"<id>","recording":"...","stride":2}
//                                                    -> {"ok":true,"...","samples":[[feature...,bits],...]}
//   {"cmd":"track","export":"PolyTrack2..."}        -> {"ok":true,"save":"..."}
//   {"cmd":"info"}                                  -> {"ok":true,"speed":N,"tracks":[...],"features":N}
//
// A policy drives the car in the worker's own realtime loop: one physics frame per host
// tick, controls chosen from the state that frame produced. Nothing about the run is edited
// afterwards - `controls` is exactly what the network pressed, so Python can turn it into a
// normal recording and verify that replaying it lands on the same frame.
//
// The pack is what the game posts to its worker before it can simulate:
//   {"init": {"trackParts":[...], "carCollisionShapeVertices":[...], "carMassOffset":0.6},
//    "tracks": [{"save":"<track save string>", "mountainVertices":[...],
//                "mountainOffset":{"x":0,"y":0,"z":0}}, ...]}
// `saves` (plain strings) is accepted too.
//
// `frames` is the worker's step count; the game clock (and the leaderboard) is one less.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { DRIVER_VERSION, PARAM_NAMES, parseCarState, driverControls, yawOf } from "./brain.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.PT_ROOT ? path.resolve(process.env.PT_ROOT) : path.resolve(here, "../..");
const web = path.join(root, "web");
const bundlePath = path.join(web, "simulation_worker.bundle.js");
const speed = Math.max(1, Math.min(4, Number(process.env.PT_SPEED || 1) || 1));

// Kept before the bundle runs: js-sha256 (inside the worker) takes a Node path if it sees a
// global `process`, and this is a browser worker.
const proc = process;

// The realtime loop in the worker is driven by performance.now() and a 60 Hz interval: it
// simulates one frame per elapsed millisecond, so a 26 s run takes 26 s of wall clock and its
// inputs can only change every few frames. Swapping in a host-owned clock and capturing the
// interval lets this process step exactly one frame whenever it wants - a driven run then
// takes seconds, and the policy may change a key on any frame, like a recording can.
const realPerf = globalThis.performance;
let fakeClock = 0;
let fakeTime = false;
try {
  Object.defineProperty(globalThis, "performance", {
    configurable: true,
    value: { now: () => (fakeTime ? fakeClock : realPerf.now()) },
  });
} catch (e) { /* Node's own performance is fine for verify */ }
let driveTick = null;
let captureTick = false;
const realSetInterval = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...rest) => {
  if (captureTick) {
    driveTick = fn;
    return 0;
  }
  return realSetInterval(fn, ms, ...rest);
};

function emit(obj) {
  proc.stdout.write(JSON.stringify(obj) + "\n");
}

function toPath(u, base) {
  let s = String(u && u.href ? u.href : u);
  if (s.startsWith("file://")) s = s.slice(7);
  else if (s.startsWith("file:")) s = s.slice(5);
  if (!path.isAbsolute(s)) s = path.join(base || web, s);
  return s;
}

// A browser worker's globals, provided by this process.
globalThis.self = globalThis;
globalThis.location = {
  href: "file://" + bundlePath + (speed > 1 ? "#ptSpeed=" + speed : ""),
  hash: speed > 1 ? "#ptSpeed=" + speed : "",
  protocol: "file:",
  origin: "file://",
  pathname: bundlePath,
};
try {
  Object.defineProperty(globalThis, "navigator", {
    value: { hardwareConcurrency: 1, userAgent: "pt-tas" },
    configurable: true,
  });
} catch (e) { /* Node's own navigator is fine */ }
globalThis.requestAnimationFrame = null;
globalThis.console = { log() {}, warn() {}, error() {}, info() {}, debug() {} };
globalThis.process = undefined;

globalThis.importScripts = (...urls) => {
  for (const u of urls) {
    const p = toPath(u, web);
    vm.runInThisContext(fs.readFileSync(p, "utf8"), { filename: p });
  }
};

globalThis.fetch = async (url) => {
  const p = toPath(url, web);
  const buf = fs.readFileSync(p);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return {
    ok: true,
    status: 200,
    url: "file://" + p,
    arrayBuffer: async () => ab,
    text: async () => buf.toString("utf8"),
    json: async () => JSON.parse(buf.toString("utf8")),
  };
};

globalThis.XMLHttpRequest = class {
  open(method, url) { this.url = url; }
  send() {
    const b = fs.readFileSync(toPath(this.url, web));
    this.status = 200;
    this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }
};

const waiters = [];
// A driven run reads its state and the controls it actually used out of the worker's own
// messages, synchronously: the update loop posts while the host tick is still on the stack.
let hostHook = null;
globalThis.postMessage = (msg) => {
  if (hostHook) {
    try {
      hostHook(msg);
    } catch (e) { /* a broken hook must not take the worker down */ }
  }
  for (let i = 0; i < waiters.length; i++) {
    if (waiters[i](msg)) { waiters.splice(i, 1); return; }
  }
};
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
// The bundle is a classic browser worker script and assigns a bare `onmessage`; the name has to
// exist before a strict-mode section of it reaches that line.
globalThis.onmessage = null;

let src = fs.readFileSync(bundlePath, "utf8");
const recId = (src.match(/([A-Za-z_$][\w$]*)\.deserialize\([A-Za-z_$][\w$]*\.carRecording\)/) || [])[1];
const trkId = (src.match(/([A-Za-z_$][\w$]*)\.fromSaveString\([A-Za-z_$][\w$]*\.trackData\)/) || [])[1];
const hook = 'importScripts("lib/polytrack_physics.js")';
if (!recId || !trkId || !src.includes(hook)) {
  emit({ ok: false, error: "simulation worker layout changed; cannot find its track/recording classes" });
  proc.exit(1);
}
src = src.replace(hook, hook + ";self.__ptTrackData=" + trkId + ";self.__ptRecording=" + recId + ";");

try {
  vm.runInThisContext(src, { filename: bundlePath });
} catch (e) {
  emit({ ok: false, error: "worker did not load: " + String((e && e.message) || e).slice(0, 300) });
  proc.exit(1);
}

const TrackData = globalThis.__ptTrackData;
const Recording = globalThis.__ptRecording;
if (!TrackData || !Recording) {
  emit({ ok: false, error: "worker classes were not exposed" });
  proc.exit(1);
}

// The bundle swaps Math's transcendental functions for calls into the physics wasm while it
// compiles, so anything that parses a track has to wait until they return real numbers.
async function wasmReady(ms = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      if (Math.log2(8) === 3 && Math.sqrt(9) === 3) return true;
    } catch (e) { /* still compiling */ }
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}

function send(msg) {
  if (typeof globalThis.onmessage === "function") globalThis.onmessage({ data: msg });
}

// track id -> { save, mountainVertices, mountainOffset }
const tracks = new Map();
let worldReady = false;

// The game sends typed arrays, which JSON cannot carry: it turns a Float32Array into a plain
// array of numbers, or - after a stringify/parse - into {"0":..,"1":..}. The worker reads
// `vertices.byteLength` and feeds the buffer straight to the physics wasm, so a plain array here
// writes past the allocation and kills the world with "memory access out of bounds".
function toF32(value, what) {
  if (value instanceof Float32Array) return value;
  if (Array.isArray(value)) return Float32Array.from(value);
  if (value && typeof value === "object") {
    const count = typeof value.length === "number" ? value.length : Object.keys(value).length;
    if (!count) throw new Error(what + " has no vertex data");
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = Number(value[i]);
    return out;
  }
  throw new Error(what + " is not a vertex list");
}

let worldRealtime = false;

function startWorld(init, realtime) {
  const raw = init.trackParts || [];
  const parts = raw.map((part, i) => {
    const vertices = toF32(part && part.vertices, "track part " + i);
    if (vertices.length % 9) {
      throw new Error("track part " + i + " has " + vertices.length + " floats, which is not a whole number of triangles");
    }
    return {
      id: Number(part.id),
      vertices,
      detector: part.detector || null,
      startOffset: part.startOffset || null,
    };
  });
  const hull = toF32(init.carCollisionShapeVertices, "car collision shape");
  if (!parts.length) throw new Error("pack has no track parts");
  if (!hull.length) throw new Error("pack has no car collision shape");
  captureTick = !!realtime;
  try {
    send({
      messageType: 0,
      version: "0.6.3",
      isRealtime: !!realtime,
      trackParts: parts,
      carCollisionShapeVertices: hull,
      carMassOffset: Number(init.carMassOffset) || 0.6,
    });
  } catch (e) {
    throw new Error("the physics rejected the pack (" + parts.length + " track parts, " + hull.length +
      " car hull floats): " + String((e && e.message) || e));
  } finally {
    captureTick = false;
  }
  worldRealtime = !!realtime;
  if (worldRealtime && !driveTick) throw new Error("the realtime update loop was not scheduled");
  worldReady = true;
  return parts.length;
}

function trackIdOf(save) {
  const t = TrackData.fromSaveString(save);
  if (!t) return null;
  if (typeof t.getId === "function") return t.getId();
  const id = t.id ?? t.trackId;
  return typeof id === "string" ? id : null;
}

let carCounter = 4000;
function verify(entry, recording, target) {
  const mountains = Array.isArray(entry.mountainVertices) ? entry.mountainVertices : [];
  const offset = entry.mountainOffset || { x: 0, y: 0, z: 0 };
  return new Promise((resolve, reject) => {
    const carId = carCounter++;
    const to = setTimeout(() => reject(new Error("simulation timed out")), 300000);
    waiters.push((m) => {
      if (!m || m.messageType !== 8 || m.carId !== carId) return false;
      clearTimeout(to);
      resolve({ frames: m.frames, finished: !!m.finished, checkpoints: m.checkpoints || [] });
      return true;
    });
    send({
      messageType: 1,
      mountainVertices: mountains,
      mountainOffset: { x: offset.x, y: offset.y, z: offset.z },
      trackData: entry.save,
      carId,
      carRecording: recording,
      targetFrames: Math.max(2, Math.floor(target)),
    });
  });
}

// ---- driving: the network picks the keys, the worker's own loop simulates -------------------
// The features and the forward pass live in brain.mjs, which is inlined into the shipped
// worker as well: the browser and this trainer run the same network on the same numbers.

function spawnCar(entry, recording) {
  entry.mountainVertices = toF32(entry.mountainVertices || [], "mountain");
  const offset = entry.mountainOffset || { x: 0, y: 0, z: 0 };
  const carId = carCounter++;
  send({
    messageType: 3,
    mountainVertices: entry.mountainVertices,
    mountainOffset: { x: offset.x, y: offset.y, z: offset.z },
    trackData: entry.save,
    carId,
    carRecording: recording || null,
  });
  return carId;
}

// How far around the track a position sits, as a fraction of the lap, on the ring the checkpoint
// gates make. The trainer scores a driven run by the best ring progress it reached, so a run that
// gets closer to the next gate is worth more than one that survives longer going nowhere.
//
// The car's own checkpoint index says which pair of gates it is between, and the fraction is
// measured on that segment only. It used to be the nearest point on the whole closed ring, and
// that is a trap: the ring closes at the start/finish gate, so a car parked at the start line sat
// closer to the closing segment than to the first one and read 100% of the lap with no checkpoint
// crossed. That is the best score a crashed run can get, so the search had nothing left to gain
// and reported "best lap 100%" for thousands of runs without finishing one.
function ringProgress(gates) {
  const pts = [];
  for (const gate of Array.isArray(gates) ? gates : []) {
    const x = gate && Number(gate[0]);
    const z = gate && Number(gate[1]);
    if (Number.isFinite(x) && Number.isFinite(z)) pts.push([x, z]);
  }
  if (pts.length < 2) return null;
  const segs = [];
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    segs.push({ ax: a[0], az: a[1], ux: len ? dx / len : 0, uz: len ? dz / len : 0, len, at: total });
    total += len;
  }
  if (!(total > 0)) return null;
  const n = segs.length;
  return (x, z, cp) => {
    const raw = Number.isFinite(cp) ? Math.floor(cp) : 0;
    const index = raw < 0 ? 0 : raw >= n ? n - 1 : raw;
    const seg = segs[index];
    const wx = x - seg.ax, wz = z - seg.az;
    let t = seg.len > 1e-9 ? (wx * seg.ux + wz * seg.uz) / seg.len : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return (seg.at + t * seg.len) / total;
  };
}

function bitsFor(controls, frame) {
  let bits = 0;
  for (const [at, ck] of controls) {
    if (at > frame) break;
    bits = ck;
  }
  return bits;
}

function driveRun(entry, opts) {
  const cap = Math.max(2, Math.floor(opts.cap || 120000));
  const policy = opts.policy || null;
  const stride = Math.max(1, Math.floor(opts.stride || 1));
  const lapOf = ringProgress(opts.gates);
  let lap = 0;
  const states = [];
  const controls = [];
  const trace = [];
  const mem = {};
  let stall = 0;
  let bits = 0;
  let done = false;
  let stuck = false;

  hostHook = (m) => {
    if (m && m.messageType === 10 && m.carStateBuffers) {
      for (const buffer of m.carStateBuffers) states.push(parseCarState(buffer));
    } else if (m && m.ptCtl) {
      controls.push([m.ptCtl[0], m.ptCtl[1]]);
    }
  };

  try {
    const carId = spawnCar(entry, null);
    // The autopilot hook lives on the same port; a previous trace would keep steering.
    send({ ptAutoRec: opts.recording || null });
    send({ messageType: 5, carId, targetSimulationTimeFrames: null });

    fakeTime = true;
    // Zero, not the wall clock: the worker's loop starts its time accounting when the bundle
    // loads, and the wasm compile can take seconds, so a "now" here would let the first tick
    // jump up to a hundred frames before the network has seen the car once.
    fakeClock = 0;
    driveTick();
    let guard = 0;
    const limit = cap * 2 + 2000;
    while (!done && guard < limit) {
      guard++;
      const before = states.length;
      fakeClock += 1; // one simulated millisecond: one physics frame
      driveTick();
      if (states.length === before) continue;
      const state = states[states.length - 1];
      if (state.finished || state.frame >= cap) { done = true; break; }
      // A network that never learned to accelerate would sit at the start line for the whole
      // cap, which is minutes of wasted simulation per candidate. Two seconds in the same spot
      // is a lost run, not a corner.
      if (lapOf && states.length % 10 === 0) lap = Math.max(lap, lapOf(state.x, state.z, state.cp));
      const previous = states.length > 1 ? states[states.length - 2] : null;
      if (previous && !state.finished) {
        const moved = Math.hypot(state.x - previous.x, state.z - previous.z);
        stall = moved < 0.0005 ? stall + 1 : 0;
        if (stall > 1500) { done = true; stuck = true; break; }
      }
      if (policy) {
        const want = driverControls(policy, state, mem);
        if (want !== bits) {
          bits = want;
          send({
            messageType: 6,
            carId,
            up: !!(bits & 1),
            right: !!(bits & 2),
            down: !!(bits & 4),
            left: !!(bits & 8),
            reset: false,
          });
        }
      }
      if (opts.samples && states.length % Math.max(1, stride) === 0) {
        trace.push([state.frame, Math.round(state.x * 100) / 100, Math.round(state.z * 100) / 100,
                    Math.round(state.speed * 10) / 10, bits, Math.round(yawOf(state) * 10000) / 10000]);
      }
    }
    send({ messageType: 4, carId });
  } finally {
    hostHook = null;
    fakeTime = false;
  }

  const last = states[states.length - 1];
  const checkpoints = [];
  let seen = -1;
  for (const state of states) {
    if (state.cp !== seen) {
      seen = state.cp;
      checkpoints.push({ index: state.cp, frame: state.frame });
    }
  }

  return {
    frames: last ? last.frame + 1 : 0,
    finished: !!(last && last.finished),
    stuck,
    checkpoints,
    controls,
    ticks: states.length,
    // Only when the caller supplied a gate ring: otherwise the trainer scores by checkpoints.
    ...(lapOf ? { progress: last ? Math.max(lap, lapOf(last.x, last.z, last.cp)) : lap } : {}),
    // Where the driver was on its own path at the end of the run (0..1).
    ...(policy && mem.prog !== undefined ? { driverProgress: mem.prog } : {}),
    trace,
  };
}

async function handle(msg) {
  if (msg.cmd === "info") {
    return { ok: true, speed, tracks: [...tracks.keys()], worldReady, driver: DRIVER_VERSION, params: PARAM_NAMES.length };
  }
  if (msg.cmd === "pack") {
    if (!(await wasmReady())) throw new Error("physics wasm did not compile");
    const pack = msg.pack || (msg.packPath ? JSON.parse(fs.readFileSync(msg.packPath, "utf8")) : {});
    if (pack.init) startWorld(pack.init, msg.realtime);
    const ids = [];
    const entries = [];
    for (const entry of pack.tracks || []) entries.push(typeof entry === "string" ? { save: entry } : entry);
    for (const entry of pack.saves || []) entries.push(typeof entry === "string" ? { save: entry } : entry);
    for (const entry of entries) {
      if (!entry || typeof entry.save !== "string" || !entry.save) continue;
      const id = trackIdOf(entry.save);
      if (!id) continue;
      tracks.set(id, entry);
      ids.push(id);
    }
    if (!tracks.size && msg.requireTrack !== false) throw new Error("pack has no track data");
    return { ok: true, tracks: ids, parts: worldReady };
  }
  if (msg.cmd === "trackinfo") {
    // The checkpoint gates in lap order, read from the track file the pack carries: the game's
    // part list keeps each gate's placement, and its checkpointOrder is the order the car meets
    // them in. The optimizer's network uses the gate ring as the track's shape.
    if (!(await wasmReady())) throw new Error("physics wasm did not compile");
    const entry = tracks.get(msg.trackId) || (msg.trackSave ? { save: msg.trackSave } : null);
    if (!entry) throw new Error("unknown track " + msg.trackId);
    const td = TrackData.fromSaveString(entry.save);
    if (!td || typeof td.forEachPart !== "function") throw new Error("track did not parse");
    const gates = [];
    td.forEachPart((x, y, z, index, rotation, axis, color, order) => {
      if (order === null || order === undefined) return;
      gates.push({ order: Number(order), x: Number(x), y: Number(y), z: Number(z) });
    });
    gates.sort((a, b) => a.order - b.order);
    return { ok: true, gates };
  }
  if (msg.cmd === "track") {
    if (!(await wasmReady())) throw new Error("physics wasm did not compile");
    const t = TrackData.fromExportString(msg.export);
    if (!t || !t.trackData) throw new Error("track file did not parse");
    const save = t.trackData.toSaveString();
    const id = trackIdOf(save);
    if (id) tracks.set(id, { save });
    return { ok: true, save, id };
  }
  if (msg.cmd === "verify") {
    if (!(await wasmReady())) throw new Error("physics wasm did not compile");
    if (!worldReady) throw new Error("no physics pack loaded");
    const entry = tracks.get(msg.trackId) || (msg.trackSave ? { save: msg.trackSave } : null);
    if (!entry) throw new Error("unknown track " + msg.trackId);
    entry.mountainVertices = toF32(entry.mountainVertices || [], "mountain");
    const r = await verify(entry, msg.recording, msg.target);
    return { ok: true, ...r };
  }
  if (msg.cmd === "drive" || msg.cmd === "trace") {
    if (!(await wasmReady())) throw new Error("physics wasm did not compile");
    if (!worldReady) throw new Error("no physics pack loaded");
    if (!worldRealtime || !driveTick) {
      throw new Error("this host has no realtime loop - start it with \"realtime\":true in the pack command");
    }
    const entry = tracks.get(msg.trackId) || (msg.trackSave ? { save: msg.trackSave } : null);
    if (!entry) throw new Error("unknown track " + msg.trackId);
    const policy = msg.policy || (msg.path ? { px: msg.path.px, pz: msg.path.pz, pv: msg.path.pv,
      pk: msg.path.pk || [], p: msg.path.p, s: msg.path.s } : null);
    if (msg.cmd === "drive" && !policy) throw new Error("drive needs a policy");
    if (msg.cmd === "trace" && !msg.recording) throw new Error("trace needs a recording");
    const result = driveRun(entry, {
      cap: msg.cap,
      policy,
      stride: msg.stride,
      gates: msg.gates,
      recording: msg.recording,
      samples: msg.cmd === "trace" || !!msg.samples,
    });
    return { ok: true, ...result };
  }
  throw new Error("unknown command " + msg.cmd);
}

const queue = [];
let busy = false;

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const msg = queue.shift();
    try {
      emit(await handle(msg));
    } catch (e) {
      emit({ ok: false, error: String((e && e.message) || e).slice(0, 300) });
    }
  }
  busy = false;
}

const rl = readline.createInterface({ input: proc.stdin });
rl.on("line", (line) => {
  line = line.trim();
  if (!line) return;
  try {
    queue.push(JSON.parse(line));
  } catch {
    emit({ ok: false, error: "bad json" });
    return;
  }
  pump();
});
