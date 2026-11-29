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
const FEATURE_COUNT = 18;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// The 227-byte car state the worker posts every frame. The offsets are the ones the worker's
// own trace hook uses: flag bit 2 marks the finish, 12/13 hold the checkpoint index, and the
// pose starts at 14 (at 17 once the finish flag is set).
function parseCarState(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const flags = bytes[11];
  const offset = 14 + (2 & flags ? 3 : 0);
  return {
    frame: bytes[4] | (bytes[5] << 8) | (bytes[6] << 16),
    speed: view.getFloat32(7, true),
    flags,
    finished: !!(2 & flags),
    cp: bytes[12] | (bytes[13] << 8),
    x: view.getFloat32(offset, true),
    y: view.getFloat32(offset + 4, true),
    z: view.getFloat32(offset + 8, true),
    qx: view.getFloat32(offset + 12, true),
    qy: view.getFloat32(offset + 16, true),
    qz: view.getFloat32(offset + 20, true),
    qw: view.getFloat32(offset + 24, true),
  };
}

function headingOf(state) {
  // The car's +Z axis, the same basis the worker's trace hook derives from the quaternion.
  return [2 * (state.qx * state.qz + state.qw * state.qy),
          1 - 2 * (state.qx * state.qx + state.qy * state.qy)];
}

// What the network sees: where the car is, which way it points, how it is moving, which
// checkpoint it is on and which keys it was holding. Positions are in world metres, so a
// brain belongs to one track - it learns that track's corners by heart.
function featuresOf(state, prev, bits) {
  const [fx, fz] = headingOf(state);
  const [pfx, pfz] = prev ? headingOf(prev) : [fx, fz];
  let along = 0, side = 0, turn = 0;
  if (prev) {
    const dx = state.x - prev.x;
    const dz = state.z - prev.z;
    along = dx * fx + dz * fz;
    side = -dx * fz + dz * fx;
    turn = Math.atan2(pfx * fz - pfz * fx, pfx * fx + pfz * fz);
  }
  return [
    clamp(state.speed / 50, -1, 1),
    clamp(state.x / 1000, -4, 4),
    clamp(state.z / 1000, -4, 4),
    clamp(state.y / 100, -1, 1),
    fx,
    fz,
    -fz,
    fx,
    clamp(side * 50, -3, 3),
    clamp(along * 20, -3, 3),
    clamp(turn * 4, -1, 1),
    clamp(state.cp / 8, 0, 1),
    bits & 1 ? 1 : -1,
    bits & 2 ? 1 : -1,
    bits & 4 ? 1 : -1,
    bits & 8 ? 1 : -1,
    clamp(state.frame / 20000, 0, 1),
    1,
  ];
}

// Same layout the trainer writes: w1 (in x hid, input-major), b1, w2 (hid x 4, hidden-major), b2.
function policyForward(policy, x) {
  const inputs = policy.in | 0;
  const hidden = policy.hid | 0;
  const w = policy.w;
  const hid = new Array(hidden);
  for (let h = 0; h < hidden; h++) {
    let sum = w[inputs * hidden + h];
    for (let i = 0; i < inputs; i++) sum += w[i * hidden + h] * x[i];
    hid[h] = Math.tanh(sum);
  }
  const at = inputs * hidden + hidden;
  let bits = 0;
  for (let o = 0; o < 4; o++) {
    let sum = w[at + hidden * 4 + o];
    for (let h = 0; h < hidden; h++) sum += w[at + h * 4 + o] * hid[h];
    if (1 / (1 + Math.exp(-sum)) > 0.5) bits |= 1 << o;
  }
  return bits;
}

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
  const states = [];
  const controls = [];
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
      const previous = states.length > 1 ? states[states.length - 2] : null;
      if (previous && !state.finished) {
        const moved = Math.hypot(state.x - previous.x, state.z - previous.z);
        stall = moved < 0.0005 ? stall + 1 : 0;
        if (stall > 1500) { done = true; stuck = true; break; }
      }
      if (policy) {
        const want = policyForward(
          policy, featuresOf(state, states.length > 1 ? states[states.length - 2] : null, bits));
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

  const samples = [];
  if (opts.samples) {
    let at = 0, active = 0, prev = null;
    for (let i = 0; i < states.length; i++) {
      const state = states[i];
      while (at < controls.length && controls[at][0] <= state.frame) active = controls[at++][1];
      if (state.finished) break;
      if (i % stride === 0) samples.push(featuresOf(state, prev, active).concat([active]));
      prev = state;
    }
  }

  return {
    frames: last ? last.frame + 1 : 0,
    finished: !!(last && last.finished),
    stuck,
    checkpoints,
    controls,
    ticks: states.length,
    samples,
  };
}

async function handle(msg) {
  if (msg.cmd === "info") {
    return { ok: true, speed, tracks: [...tracks.keys()], worldReady, features: FEATURE_COUNT };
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
    if (msg.cmd === "drive" && !msg.policy) throw new Error("drive needs a policy");
    if (msg.cmd === "trace" && !msg.recording) throw new Error("trace needs a recording");
    const result = driveRun(entry, {
      cap: msg.cap,
      policy: msg.policy,
      stride: msg.stride,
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
