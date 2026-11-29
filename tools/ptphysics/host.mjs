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
//   {"cmd":"track","export":"PolyTrack2..."}        -> {"ok":true,"save":"..."}
//   {"cmd":"info"}                                  -> {"ok":true,"speed":N,"tracks":[...]}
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
globalThis.postMessage = (msg) => {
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

function startWorld(init) {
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
  try {
    send({
      messageType: 0,
      version: "0.6.3",
      isRealtime: false,
      trackParts: parts,
      carCollisionShapeVertices: hull,
      carMassOffset: Number(init.carMassOffset) || 0.6,
    });
  } catch (e) {
    throw new Error("the physics rejected the pack (" + parts.length + " track parts, " + hull.length +
      " car hull floats): " + String((e && e.message) || e));
  }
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

async function handle(msg) {
  if (msg.cmd === "info") {
    return { ok: true, speed, tracks: [...tracks.keys()], worldReady };
  }
  if (msg.cmd === "pack") {
    if (!(await wasmReady())) throw new Error("physics wasm did not compile");
    const pack = msg.pack || (msg.packPath ? JSON.parse(fs.readFileSync(msg.packPath, "utf8")) : {});
    if (pack.init) startWorld(pack.init);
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
