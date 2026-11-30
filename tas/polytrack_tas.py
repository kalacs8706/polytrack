#!/usr/bin/env python3
"""PolyTrack TAS optimizer: clipboard in, optimized run out.

You copy a run in the game (Copy run -> the JSON goes to the clipboard), run this, choose how to
search, and it puts the finished run back on the clipboard. Paste it into the game's Move editor
("Importieren") and submit.

    python3 tas/polytrack_tas.py                 # clipboard in, clipboard out
    python3 tas/polytrack_tas.py --mode ai --method tas --goal 17.5
    python3 tas/polytrack_tas.py --in run.json --out tuned.json --no-clipboard

Why it needs a physics pack
---------------------------
Every candidate is timed on the game's own physics: the game ships its physics as WebAssembly
(Bullet compiled from C++), and a run only counts when the server's replay of it lands on the
same frame. A reimplementation - on the CPU or on a GPU - would not be frame-exact, so this tool
runs `web/simulation_worker.bundle.js` itself, through tools/ptphysics/host.mjs. That worker
needs what the game sends it before it can simulate: the collision shape of every track part and
of the car. Those come from the game's models, so they are captured once from the game:

  1. Open the game with the mod, open the browser console (F12).
  2. Paste the snippet from `python3 tas/polytrack_tas.py --print-snippet`.
  3. Start a race (any race) so the worker is created, then drive or quit: the snippet grabs the
     Init message. Then press "Optimize" once with the track you want loaded, so the snippet also
     grabs that track's data (including the terrain the game sends with it).
  4. Run `__ptPackSave()` and save the file as tas/pack.json (or `__ptPackDownload()` for a big
     track, which writes the file directly instead of putting megabytes through the clipboard).

After that the tool runs offline at full speed: `--workers N` host processes, one simulation at a
time each, one per CPU core, because the physics is single-threaded per world.

Why "hardware acceleration" stops at the CPU
--------------------------------------------
The search is a few hundred simulations of ~18k physics steps; each step is a small Bullet solve
whose order and rounding the leaderboard replays. There is no GPU port of that which stays
frame-exact, and the search logic itself (a few thousand multiplies per decision) is far below
what a GPU would help with. The acceleration that does work - and that the in-page optimizer
cannot use past two workers - is running many worlds in parallel.
"""

import argparse
import base64
import bisect
import json
import math
import os
import platform
import random
import shutil
import subprocess
import sys
import threading
import time
import zlib
from concurrent.futures import ThreadPoolExecutor

MOVE_KEYS = ["up", "right", "down", "left", "reset"]
# The frame a run is stored at sits one above the frame it was measured on, so the server's replay
# of it cannot come out faster than the run.
TIME_MARGIN = 1
OPT_STEPS = [1, 2, 5, 10, 25, 50, 100]
AI_IN, AI_HID = 26, 12  # 18 move features, then 8 that describe the track and the keys held
AI_MAGS = [[1, 3], [4, 8], [9, 16], [17, 32], [33, 64], [65, 128], [129, 320]]
AI_BUDGET = 300
ALGO_HANDOVER_SIMS = 200

PACK_SNIPPET = r"""(()=>{
  const P = Worker.prototype;
  window.__ptPack = window.__ptPack || { init: null, tracks: [] };
  const noInit = () => console.warn("PolyMod: no Init captured yet - reload the tab, paste this snippet " +
    "right away, then start a race so the game creates its simulation");
  window.__ptPackSave = () => {
    if (!window.__ptPack.init) return noInit(), "";
    const text = JSON.stringify(window.__ptPack);
    const mb = text.length / 1048576;
    if (mb > 2) {
      console.warn("PolyMod: this pack is " + mb.toFixed(1) + " MB - too big to paste comfortably; " +
        "run __ptPackDownload() instead and move the downloaded file to tas/pack.json");
    }
    console.log("PolyMod: pack is " + text.length + " bytes; it is on the clipboard now");
    try { copy(text); } catch (e) {}
    return text;
  };
  window.__ptPackDownload = (name) => {
    if (!window.__ptPack.init) return noInit(), "";
    const text = JSON.stringify(window.__ptPack);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name || "pack.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    console.log("PolyMod: " + (text.length / 1048576).toFixed(1) + " MB written to " + a.download +
      " - move it to tas/pack.json in the repo");
    return text.length;
  };
  if (P.__ptPackHook) return console.log("PolyMod: hook already installed - the save/download helpers were refreshed");
  P.__ptPackHook = 1;
  const post = P.postMessage;
  P.postMessage = function (m, t) {
    try {
      if (m && m.messageType === 0 && !window.__ptPack.init) {
        const flat = (v) => (v && typeof v.length === "number" ? Array.from(v) : v);
        window.__ptPack.init = {
          version: m.version,
          isRealtime: false,
          carMassOffset: m.carMassOffset,
          carCollisionShapeVertices: flat(m.carCollisionShapeVertices),
          trackParts: (m.trackParts || []).map((p) => ({
            id: p.id,
            vertices: flat(p.vertices),
            detector: p.detector ? { type: p.detector.type, center: flat(p.detector.center), size: flat(p.detector.size) } : null,
            startOffset: flat(p.startOffset),
          })),
        };
        console.log("PolyMod: physics pack armed (" + window.__ptPack.init.trackParts.length +
          " parts) - now load the track you want");
      }
      if (m && m.messageType === 1 && typeof m.trackData === "string") {
        const known = window.__ptPack.tracks.some((x) => x.save === m.trackData);
        if (!known) {
          window.__ptPack.tracks.push({
            save: m.trackData,
            mountainVertices: Array.isArray(m.mountainVertices)
              ? m.mountainVertices
              : Array.from(m.mountainVertices || []),
            mountainOffset: m.mountainOffset,
          });
        }
        console.log("PolyMod: track data captured (" + window.__ptPack.tracks.length + ")");
      }
    } catch (e) {}
    return post.call(this, m, t);
  };
  console.log("PolyMod: hook installed - start a race, then press Optimize once on your track");
})()"""


# ---------------------------------------------------------------------------------------------
# Clipboard
# ---------------------------------------------------------------------------------------------
def clipboard_read():
    system = platform.system()
    if system == "Windows":
        try:
            out = subprocess.run(
                ["powershell", "-NoProfile", "-Command", "Get-Clipboard -Raw"],
                capture_output=True, text=True, timeout=20,
            )
            if out.returncode == 0:
                return out.stdout
        except OSError:
            pass
    elif system == "Darwin":
        try:
            return subprocess.run(["pbpaste"], capture_output=True, text=True, timeout=20).stdout
        except OSError:
            pass
    else:
        for cmd in (["wl-paste", "--no-newline"], ["xclip", "-selection", "clipboard", "-o"],
                    ["xsel", "--clipboard", "--output"]):
            if shutil.which(cmd[0]):
                try:
                    return subprocess.run(cmd, capture_output=True, text=True, timeout=20).stdout
                except OSError:
                    pass
    try:
        import tkinter
        root = tkinter.Tk()
        root.withdraw()
        text = root.clipboard_get()
        root.destroy()
        return text
    except Exception as exc:  # no tkinter, no display
        raise SystemExit("Cannot read the clipboard (" + str(exc) + "). Pass --in run.json instead, "
                         "or run this where the desktop clipboard is reachable.")


def clipboard_write(text):
    system = platform.system()
    if system == "Windows":
        proc = subprocess.run(["powershell", "-NoProfile", "-Command", "Set-Clipboard"],
                              input=text, text=True, timeout=20)
        if proc.returncode == 0:
            return True
    elif system == "Darwin":
        proc = subprocess.run(["pbcopy"], input=text, text=True, timeout=20)
        if proc.returncode == 0:
            return True
    else:
        for cmd in (["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]):
            if shutil.which(cmd[0]):
                try:
                    proc = subprocess.run(cmd, input=text, text=True, timeout=20)
                    if proc.returncode == 0:
                        return True
                except OSError:
                    pass
    try:
        import tkinter
        root = tkinter.Tk()
        root.withdraw()
        root.clipboard_clear()
        root.clipboard_append(text)
        root.update()
        root.destroy()
        return True
    except Exception:
        return False


# ---------------------------------------------------------------------------------------------
# Run text: the game's recording codec (five toggle-frame lists, deflate, base64url)
# ---------------------------------------------------------------------------------------------
def decode_lists(recording):
    pad = "=" * (-len(recording) % 4)
    packed = base64.urlsafe_b64decode(recording + pad)
    raw = zlib.decompress(packed)
    lists = {}
    at = 0
    for key in MOVE_KEYS:
        if len(raw) < at + 3:
            raise ValueError("invalid recording data")
        count = raw[at] | (raw[at + 1] << 8) | (raw[at + 2] << 16)
        at += 3
        if len(raw) < at + 3 * count:
            raise ValueError("invalid recording data")
        frames = []
        for j in range(count):
            delta = raw[at + 3 * j] | (raw[at + 3 * j + 1] << 8) | (raw[at + 3 * j + 2] << 16)
            frames.append(delta if j == 0 else frames[-1] + delta)
        at += 3 * count
        lists[key] = frames
    return lists


def encode_lists(lists):
    raw = bytearray()
    for key in MOVE_KEYS:
        frames = lists.get(key) or []
        if len(frames) > 0xFFFFFF:
            raise ValueError("too many toggles for " + key)
        raw += bytes((len(frames) & 0xFF, (len(frames) >> 8) & 0xFF, (len(frames) >> 16) & 0xFF))
        prev = 0
        for j, frame in enumerate(frames):
            delta = frame if j == 0 else frame - prev
            prev = frame
            raw += bytes((delta & 0xFF, (delta >> 8) & 0xFF, (delta >> 16) & 0xFF))
    packed = zlib.compress(bytes(raw), 9)
    return base64.urlsafe_b64encode(packed).decode("ascii").rstrip("=")


def decode_events(recording):
    lists = decode_lists(recording)
    events = []
    for key in MOVE_KEYS:
        for j, frame in enumerate(lists.get(key) or []):
            events.append({"f": frame, "k": key, "on": j % 2 == 0})
    events.sort(key=lambda e: e["f"])
    return events


def encode_events(events):
    """The mod's encodeMoves: sorted by frame, a second toggle of a key on the same frame cancels."""
    lists = {key: [] for key in MOVE_KEYS}
    for event in sorted(events, key=lambda e: e["f"]):
        frames = lists.get(event["k"])
        if frames is None:
            continue
        frame = max(0, min(5999999, int(round(event["f"]))))
        if frames and frames[-1] == frame:
            frames.pop()
        elif not frames or frames[-1] < frame:
            frames.append(frame)
    return encode_lists(lists)


def normalize_events(events):
    """The mod's normalizeMoves: after edits the frame lists are the truth, and each key's first
    toggle turns it on."""
    lists = {key: [] for key in MOVE_KEYS}
    for event in events:
        frames = lists.get(event["k"])
        if frames is None:
            continue
        frame = max(0, min(5999999, int(round(event["f"]))))
        if frames and frames[-1] == frame:
            frames.pop()
        else:
            frames.append(frame)
    out = []
    for key in MOVE_KEYS:
        for j, frame in enumerate(lists[key]):
            out.append({"f": frame, "k": key, "on": j % 2 == 0})
    out.sort(key=lambda e: e["f"])
    return out


# ---------------------------------------------------------------------------------------------
# Physics: one process per core, each running the game's own simulation worker
# ---------------------------------------------------------------------------------------------
class PhysicsError(RuntimeError):
    pass


class Host:
    def __init__(self, node, host_js, root, speed, pack, realtime=False):
        """pack is the pack dict, or the path of the pack file (one 20 MB pack is not copied per
        worker over a pipe: every worker reads the file itself).

        realtime starts the worker's own control loop, which the brain drives one frame at a
        time; the optimizer only replays recordings and leaves it off."""
        env = dict(os.environ)
        env["PT_SPEED"] = str(max(1, min(4, int(speed or 1))))
        if root:
            env["PT_ROOT"] = root
        self.lock = threading.Lock()
        self.speed = env["PT_SPEED"]
        self.proc = subprocess.Popen(
            [node, host_js],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, bufsize=1, env=env,
        )
        message = ({"cmd": "pack", "packPath": pack} if isinstance(pack, str)
                   else {"cmd": "pack", "pack": pack})
        if realtime:
            message["realtime"] = True
        reply = self.call(message)
        if not reply.get("ok"):
            self.close()
            raise PhysicsError(reply.get("error") or "physics host refused the pack")

    def call(self, message):
        with self.lock:
            if self.proc.poll() is not None:
                raise PhysicsError("physics host exited: " + self.proc.stderr.read()[-400:])
            self.proc.stdin.write(json.dumps(message) + "\n")
            self.proc.stdin.flush()
            line = self.proc.stdout.readline()
            if not line:
                raise PhysicsError("physics host stopped answering: " + self.proc.stderr.read()[-400:])
            return json.loads(line)

    def close(self):
        try:
            self.proc.stdin.close()
        except Exception:
            pass
        try:
            self.proc.terminate()
            self.proc.wait(timeout=5)
        except Exception:
            try:
                self.proc.kill()
            except Exception:
                pass


class Pool:
    """N physics worlds. A world runs one simulation at a time, so N of them are N in parallel."""

    def __init__(self, hosts):
        self.hosts = hosts
        self.sims = 0
        self._next = 0
        self._pick = threading.Lock()

    @classmethod
    def start(cls, count, node, host_js, root, speed, pack, realtime=False):
        hosts = []
        try:
            for _ in range(max(1, count)):
                hosts.append(Host(node, host_js, root, speed, pack, realtime))
        except Exception:
            for host in hosts:
                host.close()
            raise
        return cls(hosts)

    def close(self):
        for host in self.hosts:
            host.close()

    def verify_many(self, calls):
        """calls: [(track_id, recording, target_frames)]. Returns one result dict per call."""
        if len(self.hosts) == 1 or len(calls) == 1:
            return [self._one(*call) for call in calls]
        results = [None] * len(calls)

        def work(index):
            results[index] = self._one(*calls[index])

        with ThreadPoolExecutor(max_workers=len(self.hosts)) as pool:
            list(pool.map(work, range(len(calls))))
        return results

    def _one(self, track_id, recording, target):
        with self._pick:
            host = self.hosts[self._next % len(self.hosts)]
            self._next += 1
        reply = host.call({"cmd": "verify", "trackId": track_id,
                           "recording": recording, "target": target})
        if not reply.get("ok"):
            raise PhysicsError(reply.get("error") or "simulation failed")
        return reply

    def verify(self, track_id, recording, target):
        return self._one(track_id, recording, target)

    def track(self, track_id):
        """The track's checkpoint gates, in lap order, read from the track file the pack carries."""
        with self._pick:
            host = self.hosts[self._next % len(self.hosts)]
            self._next += 1
        reply = host.call({"cmd": "trackinfo", "trackId": track_id})
        if not reply.get("ok"):
            raise PhysicsError(reply.get("error") or "the track could not be read")
        return reply


# ---------------------------------------------------------------------------------------------
# The search: the mod's own AI pass and algorithm, with the checkpoint staging of TAS mode
# ---------------------------------------------------------------------------------------------
def checkpoint_list(reply):
    out, seen = [], set()
    for entry in reply.get("checkpoints") or []:
        index = entry.get("index")
        frame = entry.get("frame")
        if not isinstance(index, int) or not isinstance(frame, int) or index < 1 or index in seen:
            continue
        seen.add(index)
        out.append({"index": index, "frame": frame})
    out.sort(key=lambda c: c["index"])
    # The worker reports the checkpoint index out of the car state, so a run that never reached the
    # last checkpoint, or a state layout surprise, can leave an entry with a wild index (and a frame
    # that is the run's own length). Only 1, 2, 3, ... with increasing frames is a real sequence.
    seq = []
    for cp in out:
        if cp["index"] != len(seq) + 1:
            break
        if seq and cp["frame"] <= seq[-1]["frame"]:
            break
        seq.append(cp)
    return seq


def checkpoint_frame(reply, index):
    for cp in checkpoint_list(reply):
        if cp["index"] >= index:
            return cp["frame"]
    return 0


def fmt_time(frames):
    seconds = max(0, frames) / 1000.0
    return "%d:%06.3f" % (int(seconds // 60), seconds % 60)


class Net:
    """The mod's 18x12x1 tanh network, trained online with momentum SGD."""

    def __init__(self):
        rnd = lambda: (random.random() * 2 - 1) * 0.3
        self.w1 = [rnd() for _ in range(AI_IN * AI_HID)]
        self.b1 = [rnd() for _ in range(AI_HID)]
        self.w2 = [rnd() for _ in range(AI_HID)]
        self.b2 = 0.0
        self.mw1 = [0.0] * (AI_IN * AI_HID)
        self.mb1 = [0.0] * AI_HID
        self.mw2 = [0.0] * AI_HID
        self.mb2 = 0.0
        self.lr = 0.012
        self.samples = 0
        self.loss = 0.0
        self.buf = []

    def forward(self, x):
        hid = [0.0] * AI_HID
        y = self.b2
        for h in range(AI_HID):
            s = self.b1[h]
            base = h
            for i in range(AI_IN):
                s += self.w1[base] * x[i]
                base += AI_HID
            t = math.tanh(s)
            hid[h] = t
            y += self.w2[h] * t
        return y, hid

    def sgd(self, x, y, hid):
        out, hid = self.forward(x)
        err = out - y
        g2 = 2 * err
        self.loss = self.loss * 0.98 + err * err * 0.02 if self.loss else err * err
        lim = lambda w: 6.0 if w > 6 else (-6.0 if w < -6 else w)
        self.mb2 = 0.9 * self.mb2 - self.lr * g2
        self.b2 = lim(self.b2 + self.mb2)
        for h in range(AI_HID):
            w2 = self.w2[h]
            g = g2 * hid[h]
            self.mw2[h] = 0.9 * self.mw2[h] - self.lr * g
            self.w2[h] = lim(self.w2[h] + self.mw2[h])
            gh = g2 * w2 * (1 - hid[h] * hid[h])
            self.mb1[h] = 0.9 * self.mb1[h] - self.lr * gh
            self.b1[h] = lim(self.b1[h] + self.mb1[h])
            for i in range(AI_IN):
                at = i * AI_HID + h
                gi = gh * x[i]
                self.mw1[at] = 0.9 * self.mw1[at] - self.lr * gi
                self.w1[at] = lim(self.w1[at] + self.mw1[at])

    def learn(self, x, y):
        self.buf.append((x, y))
        if len(self.buf) > 512:
            self.buf.pop(0)
        self.samples += 1
        self.sgd(x, y, None)
        for _ in range(3):
            if len(self.buf) < 2:
                break
            bx, by = self.buf[random.randrange(len(self.buf))]
            self.sgd(bx, by, None)


def track_model(gates):
    """The track's checkpoint gates, in lap order, as a ring a frame can be placed on.

    The host reads them out of the track file the pack carries, so the ring is the track the
    simulations really run on: each segment between two gates gets its length, its direction and
    the signed turn the track makes through it. `corners` counts the segments sharper than 30
    degrees for the panel. Without gates there is no ring and the track features stay 0.
    """
    pts = []
    for gate in gates or []:
        try:
            pts.append((float(gate["x"]), float(gate["z"])))
        except (KeyError, TypeError, ValueError):
            continue
    if len(pts) < 2:
        return None
    segs, total = [], 0.0
    for i, (x0, z0) in enumerate(pts):
        x1, z1 = pts[(i + 1) % len(pts)]
        dx, dz = x1 - x0, z1 - z0
        length = math.hypot(dx, dz)
        segs.append({"len": length, "dx": dx / length if length else 0.0,
                     "dz": dz / length if length else 0.0, "at": total})
        total += length
    if total <= 0:
        return None
    corners = 0
    for i, seg in enumerate(segs):
        nxt = segs[(i + 1) % len(segs)]
        cross = seg["dx"] * nxt["dz"] - seg["dz"] * nxt["dx"]
        dot = seg["dx"] * nxt["dx"] + seg["dz"] * nxt["dz"]
        seg["turn"] = math.atan2(cross, dot)
        if abs(seg["turn"]) > math.pi / 6:
            corners += 1
    return {"segs": segs, "total": total, "corners": corners, "gates": len(pts)}


def track_at(model, cps, frame):
    """Where a frame sits on the gate ring: lap progress, track heading there, the signed corner
    ahead and how much of the segment is left. The checkpoint frames the search measured say which
    segment the car is in, so no extra simulation is needed for this."""
    if not model or not cps:
        return None
    segs = model["segs"]
    n = len(segs)
    f = max(0, int(frame or 0))
    idx, f0 = n - 1, int(cps[-1].get("frame") or 0)
    f1 = 0
    for i, cp in enumerate(cps):
        if f <= int(cp.get("frame") or 0):
            idx = max(0, i - 1)
            f0 = int(cps[idx].get("frame") or 0) if idx else 0
            f1 = int(cp.get("frame") or 0)
            break
    seg = segs[idx] if idx < n else segs[0]
    t = min(1.0, max(0.0, (f - f0) / float(max(1, f1 - f0))))
    return {
        "progress": min(1.0, (seg["at"] + t * seg["len"]) / model["total"]),
        "corner": max(-1.0, min(1.0, seg.get("turn", 0.0) / (math.pi / 2))),
        "dx": seg["dx"], "dz": seg["dz"], "left": max(0.0, 1.0 - t),
    }


def held_table(events):
    """Per key, the frames its toggles flip on, so a frame's held keys are a lookup."""
    table = {}
    for e in events:
        table.setdefault(e["k"], []).append((e["f"], bool(e["on"])))
    for rows in table.values():
        rows.sort()
    return table


def held_at(table, key, frame):
    rows = table.get(key) if table else None
    if not rows:
        return False
    i = bisect.bisect_right(rows, (frame, True))
    return rows[i - 1][1] if i else False


def ai_features(p, stage, search):
    x = [0.0] * AI_IN
    k = MOVE_KEYS.index(p["key"]) if p["key"] in MOVE_KEYS else -1
    if k >= 0:
        x[k] = 1.0
    x[5] = min(1.0, math.log(1 + p["n"]) / 3)
    x[6] = p["dir"]
    x[7] = min(1.0, math.log(1 + p["step"]) / math.log(321))
    x[8] = min(1.0, p["meanF"] / max(1, stage["frame"]))
    x[9] = min(1.0, p["span"] / max(1, stage["frame"]) * 4)
    x[10] = 1.0 if p["on"] else -1.0
    x[11] = min(1.0, p["dense"] / 8)
    x[12] = min(1.0, (stage["index"] or 0) / 4)
    x[13] = max(-1.0, min(1.0, (stage["frame"] - search.best) / max(1, stage["frame"])))
    x[14] = min(1.0, len(search.log) / 10)
    x[15] = 1.0
    x[16] = 1.0 if p["kind"] == 3 else 0.0
    x[17] = 1.0 if p["kind"] == 4 else 0.0
    # Where on the track the move sits, from the gate ring the host read out of the track file.
    place = track_at(search.track, search.cps, p["meanF"])
    if place:
        x[18] = place["progress"]
        x[19] = place["corner"]
        x[20] = place["dx"]
        x[21] = place["dz"]
        x[22] = place["left"]
    # The keys held at that frame: the Debug tab's Inputs line, as throttle, steering and a count.
    held = search.held
    up = held_at(held, "up", p["meanF"])
    down = held_at(held, "down", p["meanF"])
    right = held_at(held, "right", p["meanF"])
    left = held_at(held, "left", p["meanF"])
    x[23] = 1.0 if up and not down else (-1.0 if down and not up else 0.0)
    x[24] = (1.0 if right else 0.0) - (1.0 if left else 0.0)
    x[25] = (int(up) + int(down) + int(right) + int(left)) / 4.0
    return x


def ai_target(stage, frame):
    if not frame or frame >= stage["frame"]:
        return -1.0
    return min(4.0, (stage["frame"] - frame) / max(50.0, stage["frame"] * 0.002))


def ai_props(events, delta, stage):
    out, seen = [], set()
    within = [i for i, e in enumerate(events) if e["f"] <= stage["frame"]]

    def push(p):
        sig = ",".join("%d:%s:%s" % (e["i"], "-" if e.get("f") is None else e["f"],
                                     "-" if e.get("on") is None else (1 if e["on"] else 0))
                       for e in p["edits"])
        sig += "|" + ",".join(str(i) for i in p.get("rm") or [])
        add = p.get("add")
        sig += "|" + ("%s:%d:%d" % (add["k"], add["f"], 1 if add["on"] else 0) if add else "")
        if sig in seen:
            return
        seen.add(sig)
        p["sig"] = sig
        out.append(p)

    def state_at(key, frame):
        on, at = False, -1
        for e in events:
            if e["k"] == key and at <= e["f"] <= frame:
                at, on = e["f"], bool(e["on"])
        return on

    def has_at(key, frame):
        return any(e["k"] == key and e["f"] == frame for e in events)

    for i in within:
        e = events[i]
        for d in (-1, 1):
            f = e["f"] + d * delta
            if 0 <= f <= stage["frame"]:
                push({"kind": 0, "key": e["k"], "dir": d, "step": delta, "n": 1,
                      "on": bool(e["on"]), "edits": [{"i": i, "f": f}],
                      "meanF": f, "span": 0, "dense": 0})
    by_key = {}
    for i in within:
        by_key.setdefault(events[i]["k"], []).append(i)
    for key, ids in by_key.items():
        for win in (2, 3, 6):
            start = 0
            while start + win <= len(ids):
                group = ids[start:start + win]
                first, last = events[group[0]]["f"], events[group[-1]]["f"]
                for d in (-1, 1):
                    edits, ok = [], True
                    for i in group:
                        f = events[i]["f"] + d * delta
                        if f < 0 or f > stage["frame"]:
                            ok = False
                            break
                        edits.append({"i": i, "f": f})
                    if ok:
                        push({"kind": 1, "key": key, "dir": d, "step": delta, "n": len(group),
                              "on": bool(events[group[0]]["on"]), "edits": edits,
                              "meanF": (first + last) / 2, "span": last - first, "dense": len(group)})
                start += win
    for i in within:
        if random.random() > 0.5:
            continue
        e = events[i]
        push({"kind": 2, "key": e["k"], "dir": 0, "step": delta, "n": 1, "on": not e["on"],
              "edits": [{"i": i, "on": not e["on"]}], "meanF": e["f"], "span": 0, "dense": 0})
    for key in MOVE_KEYS:
        own = [events[i] for i in within if events[i]["k"] == key]
        spots = []
        for e in own:
            spots.append(e["f"] - delta)
            spots.append(e["f"] + delta)
        for i in range(1, len(own)):
            a, b = own[i - 1]["f"], own[i]["f"]
            if b - a > 2 * delta:
                spots.append(int(round((a + b) / 2)))
        for f in spots:
            if f < 0 or f > stage["frame"] or has_at(key, f):
                continue
            push({"kind": 3, "key": key, "dir": 0, "step": delta, "n": 1,
                  "on": not state_at(key, f), "edits": [], "add": {"f": f, "k": key, "on": not state_at(key, f)},
                  "meanF": f, "span": 0, "dense": 0})
    for i in within:
        e = events[i]
        push({"kind": 4, "key": e["k"], "dir": 0, "step": delta, "n": 1, "on": bool(e["on"]),
              "edits": [], "rm": [i], "meanF": e["f"], "span": 0, "dense": 0})
    return out


class Search:
    def __init__(self, pool, track_id, events, frames, mode="ai", tas=True, goal=0, gates=None):
        self.pool = pool
        self.track_id = track_id
        self.events = [dict(e) for e in events]
        self.best = max(1, int(frames))
        self.mode = mode
        self.tas = tas
        self.goal = int(goal or 0)
        self.log = []
        self.cps = []
        self.open = False
        self.ai = Net()
        self.track = track_model(gates)
        self.held = {}
        self.ai_on = mode != "algo"
        self.algo_sims = 0
        self.tried = 0
        self.sims = 0
        self.stage = 0
        self.stages = 0
        self.stage_frame = 0
        self.started = time.time()
        self.speed = None
        self.grip = None
        self.debug = False
        self.blocked = set()
        self.kept = []

    # -- one simulation, scored the way its stage is scored ------------------------------------
    def _run_try(self, events, cap, stage):
        cap = max(2, int(math.floor(cap)))
        recording = encode_events(events)
        reply = self.pool.verify(self.track_id, recording, cap)
        self.sims += 1
        if stage["index"]:
            frame = checkpoint_frame(reply, stage["index"])
            return frame if frame and frame < cap else 0
        if not reply.get("finished") or not isinstance(reply.get("frames"), int):
            return 0
        frame = max(1, int(round(reply["frames"])) - 1)
        return frame if frame < cap else 0

    def _survives(self, stage, events):
        """A stage may only keep a move that still finishes the run.

        The stage itself is scored by its own checkpoint, so a move that wins that checkpoint and
        then throws the car off two corners later looks like a gain until the full measurement,
        which then has to drop the whole stage - and the next stage repeats it, so nothing is ever
        banked. Reaching only the next checkpoint is not enough either (measured on a real run:
        CP 1 won, CP 2 reached, gone before CP 3). One extra simulation over the finish line per
        kept move is cheap next to wasting every stage.
        """
        index = stage["index"]
        if not index:
            return True
        reply = self.pool.verify(self.track_id, encode_events(events),
                                 max(30000, int(round(self.best * 3))))
        self.sims += 1
        return bool(reply.get("finished")) and bool(checkpoint_frame(reply, index))

    def _measure(self, events, cap):
        reply = self.pool.verify(self.track_id, encode_events(events), max(2, int(math.floor(cap))))
        self.sims += 1
        finished = bool(reply.get("finished")) and isinstance(reply.get("frames"), int)
        return {
            "frames": max(1, int(round(reply["frames"])) - 1) if finished else 0,
            "cp": checkpoint_list(reply),
            "fin": finished,
            "raw": reply.get("checkpoints"),
        }

    def _say(self, text):
        rate = self.sims / max(1e-9, (time.time() - self.started)) * 60
        print("%s  %5.2fs  %4d sims  %5.0f/min" % (text, self.best / 1000.0, self.sims, rate),
              flush=True)

    # -- the original algorithm: one toggle of the run moves by one step ----------------------
    def _algo_stage(self, stage):
        ev = self.events
        for step in OPT_STEPS:
            for _round in range(12):
                gain = False
                for i in range(len(ev)):
                    e = ev[i]
                    if e["f"] > stage["frame"]:
                        continue
                    self.tried += 1
                    back = max(0, int(round(e["f"] - step)))
                    fwd = max(0, int(round(e["f"] + step)))
                    tries = []
                    if back != e["f"]:
                        tries.append(back)
                    if fwd != e["f"]:
                        tries.append(fwd)
                    if not tries:
                        continue
                    calls, copies = [], []
                    for frame in tries:
                        copy = [dict(x) for x in ev]
                        copy[i] = {"f": frame, "k": e["k"], "on": bool(e["on"])}
                        copies.append(copy)
                        calls.append((self.track_id, encode_events(copy), max(2, int(stage["frame"]))))
                    replies = self.pool.verify_many(calls)
                    self.algo_sims += len(calls)
                    frames = []
                    for reply in replies:
                        if stage["index"]:
                            frame = checkpoint_frame(reply, stage["index"])
                            frames.append(frame if frame and frame < stage["frame"] else 0)
                        elif reply.get("finished") and isinstance(reply.get("frames"), int):
                            frame = max(1, int(round(reply["frames"])) - 1)
                            frames.append(frame if frame < stage["frame"] else 0)
                        else:
                            frames.append(0)
                    kept = next((j for j, f in enumerate(frames)
                                 if f and f < stage["frame"] and self._survives(stage, copies[j])), -1)
                    if kept >= 0:
                        self.kept.append("algo:%d:%s:%d" % (i, e["k"], tries[kept]))
                        was = e["f"]
                        self.events = copies[kept]
                        ev = self.events
                        e = ev[i]
                        stage["frame"] = frames[kept]
                        self.stage_frame = stage["frame"]
                        self.log.append({"frames": frames[kept], "key": e["k"],
                                         "delta": (1 if tries[kept] > was else -1) * step,
                                         "cp": stage["index"]})
                        if not stage["index"]:
                            self.best = stage["frame"]
                            self.open = False
                        gain = True
                    if self.ai_on and self.algo_sims >= ALGO_HANDOVER_SIMS:
                        return
                if not gain:
                    break

    # -- the AI pass: the network ranks candidates, every one still simulated ------------------
    def _ai_stage(self, stage):
        budget, used, quiet = AI_BUDGET, 0, 0
        tried = set()
        mag_w = [1.8, 1.6, 1.4, 1.2, 1.0, 1.0, 1.0]
        last_delta = 0

        def draw_mag():
            nonlocal last_delta
            if last_delta and random.random() < 0.35:
                d = max(1, min(320, last_delta + random.choice((-1, 1)) * (1 + random.randrange(3))))
                band = 0
                while band < len(AI_MAGS) - 1 and d > AI_MAGS[band][1]:
                    band += 1
                return band, d
            total = sum(mag_w)
            r = random.random() * total
            band = 0
            for band in range(len(mag_w)):
                r -= mag_w[band]
                if r <= 0 or band == len(mag_w) - 1:
                    break
            lo, hi = AI_MAGS[band]
            return band, lo + random.randrange(hi - lo + 1)

        def ranked(props):
            def score(p):
                out, _ = self.ai.forward(ai_features(p, stage, self))
                return max(-2.0, min(4.0, out)) + (random.random() - 0.5) * 0.15
            singles = [p for p in props if p["kind"] == 0]
            others = [p for p in props if p["kind"] != 0]
            if random.random() < 0.3:
                random.shuffle(singles)
                random.shuffle(others)
            else:
                singles.sort(key=score, reverse=True)
                others.sort(key=score, reverse=True)
            every = 6 if self.ai.samples < 40 else 3
            out, i, j = [], 0, 0
            while i < len(singles) or j < len(others):
                for _ in range(every):
                    if i < len(singles):
                        out.append(singles[i])
                        i += 1
                if j < len(others):
                    out.append(others[j])
                    j += 1
            return out

        for _round in range(40):
            # Which keys are held where, for every candidate of this round.
            self.held = held_table(self.events)
            if used >= budget:
                break
            cap = min(18, budget - used)
            if cap <= 0:
                break
            band, delta = draw_mag()
            props = [p for p in ai_props(self.events, delta, stage)
                     if p["sig"] not in tried and p["sig"] not in self.blocked]
            if not props:
                quiet += 1
                continue
            props = ranked(props)[:cap]
            gain = False
            for p in props:
                before = [dict(x) for x in self.events]
                for edit in p["edits"]:
                    target = self.events[edit["i"]]
                    if edit.get("f") is not None:
                        target["f"] = edit["f"]
                    if edit.get("on") is not None:
                        target["on"] = bool(edit["on"])
                for i in sorted(p.get("rm") or [], reverse=True):
                    del self.events[i]
                if p.get("add"):
                    add = p["add"]
                    at = next((i for i, x in enumerate(self.events) if x["f"] > add["f"]), len(self.events))
                    self.events.insert(at, {"f": add["f"], "k": add["k"], "on": bool(add["on"])})
                self.tried += 1
                tried.add(p["sig"])
                used += 1
                frame = self._run_try(self.events, stage["frame"], stage)
                self.ai.learn(ai_features(p, stage, self), ai_target(stage, frame))
                if frame and frame < stage["frame"] and self._survives(stage, self.events):
                    self.kept.append(p["sig"])
                    previous = stage["frame"]
                    stage["frame"] = frame
                    self.stage_frame = frame
                    tried.clear()
                    self.log.append({"frames": frame, "key": p["key"], "delta": p["dir"] * delta,
                                     "cp": stage["index"], "ai": p["kind"]})
                    if not stage["index"]:
                        self.best = frame
                        self.open = False
                    gain = True
                    break
                self.events = before
            if gain:
                mag_w[band] = min(24.0, mag_w[band] * 1.5)
                last_delta = delta
                quiet = 0
            else:
                mag_w[band] = max(0.25, mag_w[band] * 0.97)
                quiet += 1
            if quiet >= 5 and used >= 36:
                break

    # -- the run: checkpoint by checkpoint in TAS mode, one stage otherwise --------------------
    def run(self):
        first = self._measure(self.events, max(2, self.best + 2))
        if not first["fin"]:
            raise PhysicsError(
                "this run does not reproduce on the game's physics: is its car speed/grip the same "
                "as when it was driven? (the run was copied with speed %s, grip %s)"
                % (self.speed or 1, self.grip or 1)
            )
        self.best = first["frames"]
        self.cps = first["cp"]
        if self.debug:
            print("   [debug] opening run: %r, worker checkpoints %r" % (first, first["raw"]), flush=True)
        self._say("start")
        if self.debug:
            print(("   [debug] track model: %d gates, %d corners" % (self.track["gates"], self.track["corners"]))
                  if self.track else "   [debug] track model: none", flush=True)
        index = 1
        guard = 0
        empty = 0
        while guard < 64:
            guard += 1
            if self.goal and self.best + TIME_MARGIN <= self.goal:
                break
            target = None
            if self.tas and index <= len(self.cps):
                target = self.cps[index - 1]
            stage = ({"index": target["index"], "frame": target["frame"]} if target
                     else {"index": 0, "frame": (max(30000, int(round(self.best * 4))) if self.open else self.best)})
            self.stage = stage["index"]
            self.stages = len(self.cps) + 1 if self.tas else 0
            start_frames = self.best
            for attempt in range(3):
                stage = dict(stage)  # the stage's frame follows every move the search keeps
                before = {"frames": self.best, "events": [dict(e) for e in self.events],
                          "cp": list(self.cps), "open": self.open, "log": len(self.log)}
                self.kept = []
                self.stage_frame = stage["frame"] if stage["index"] else 0
                self._say("stage %s" % (("CP %d/%d" % (self.stage, self.stages - 1)) if self.stage else "finish"))
                if self.mode != "ai":
                    self._algo_stage(stage)
                if self.mode != "algo":
                    self._ai_stage(stage)
                cap = max(30000, int(round(max(self.best, stage["frame"]) * 4)))
                measured = self._measure(self.events, cap)
                if self.debug:
                    print("   [debug] attempt %d: stage %r kept %d, measured %r"
                          % (attempt + 1, stage, len(self.kept), measured), flush=True)
                if measured["fin"]:
                    self.best = measured["frames"]
                    self.cps = measured["cp"]
                    self.open = False
                    break
                self.events = [dict(e) for e in before["events"]]
                self.best = before["frames"]
                self.cps = before["cp"] or self.cps
                self.open = before["open"]
                del self.log[before["log"]:]
                if not self.kept:
                    print("   stage did not finish - keeping the run it started from", flush=True)
                    break
                self.blocked.update(self.kept)
                print("   stage did not finish - retrying without the %d move%s that broke it"
                      % (len(self.kept), "" if len(self.kept) == 1 else "s"), flush=True)
            if self.best < start_frames:
                empty = 0
            elif stage["index"]:
                # A checkpoint stage may only keep moves that still finish the run, so a track whose
                # tail is fragile after the checkpoint gives it nothing at all. Scoring the whole run
                # is slower per move but always has something to climb.
                empty += 1
                if empty == 2:
                    print("   staged search keeps finding nothing that still finishes - "
                          "--method whole scores every move by the finish time instead", flush=True)
            else:
                empty = 0
            self._say("CP %d" % self.stage if self.stage else "finish")
            if self.goal and self.best + TIME_MARGIN <= self.goal and not self.open:
                break
            if not stage["index"]:
                break
            index += 1
        self.events = normalize_events(self.events)
        return self.best + TIME_MARGIN, self.events


# ---------------------------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------------------------
def find_repo_root():
    here = os.path.dirname(os.path.abspath(__file__))
    for candidate in (os.path.dirname(here), here):
        if os.path.isfile(os.path.join(candidate, "web", "simulation_worker.bundle.js")):
            return candidate
    return None


def find_host(root):
    path = os.path.join(root or os.getcwd(), "tools", "ptphysics", "host.mjs")
    if os.path.isfile(path):
        return path
    raise SystemExit("tools/ptphysics/host.mjs not found - run this from the PolyMod folder")


def load_pack(path):
    if not os.path.isfile(path):
        raise SystemExit("No physics pack at %s yet.\n\nRun\n  python3 tas/polytrack_tas.py --print-snippet\n"
                         "and follow the steps in that snippet once; save it as %s." % (path, path))
    with open(path, "r", encoding="utf-8") as handle:
        try:
            pack = json.load(handle)
        except ValueError:
            raise SystemExit("%s is not valid JSON - capture the pack again." % path)
    if not isinstance(pack, dict) or ("tracks" not in pack and "saves" not in pack):
        raise SystemExit("%s is not a physics pack.\n\n%s" % (path, PACK_SNIPPET))
    if not pack.get("init"):
        raise SystemExit(
            "%s has the track, but no Init message, so the physics cannot start.\n\n"
            "The game only sends Init when it creates its simulation worker, so the snippet has to be\n"
            "installed before that: reload the game tab, paste the snippet right away, then start a\n"
            "race (\"physics pack armed\"), press Optimize once on your track, and run __ptPackSave()."
            % path)
    if not (pack.get("tracks") or pack.get("saves") or []):
        raise SystemExit("%s has no track data yet. In the game, press Optimize once on the track "
                         "you want, then capture the pack again." % path)
    return pack


def parse_run(text):
    text = (text or "").strip()
    if not text:
        raise SystemExit("Nothing to optimize: the clipboard is empty.")
    try:
        data = json.loads(text)
    except ValueError:
        raise SystemExit("The clipboard does not hold a PolyMod run (expected the JSON the game copies).")
    if isinstance(data, dict) and ("tracks" in data or "saves" in data) and not data.get("recording"):
        raise SystemExit(
            "The clipboard holds the physics pack, not a run.\n\n"
            "Save it as tas/pack.json (the tool reads it from there), then press \"Copy run\" in the\n"
            "game's Move editor and run this again.")
    if not isinstance(data, dict) or not data.get("recording") or not data.get("trackId"):
        raise SystemExit("That JSON is not a run: it has no trackId/recording.")
    return data


def ask_choice(question, options, default):
    if not sys.stdin.isatty():
        return default
    print(question)
    for i, (value, label) in enumerate(options, 1):
        print("  %d) %s%s" % (i, label, "  [default]" if value == default else ""))
    while True:
        answer = input("> ").strip().lower()
        if not answer:
            return default
        if answer in [value for value, _ in options]:
            return answer
        if answer.isdigit() and 1 <= int(answer) <= len(options):
            return options[int(answer) - 1][0]


def main(argv=None):
    parser = argparse.ArgumentParser(description="Optimize a copied PolyTrack run and put it back on the clipboard.")
    parser.add_argument("--pack", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "pack.json"),
                        help="physics pack captured from the game (default: tas/pack.json)")
    parser.add_argument("--mode", choices=["algo", "ai", "both"], help="search: the algorithm, the AI pass, or both")
    parser.add_argument("--method", choices=["tas", "whole"], help="checkpoint by checkpoint, or the whole run at once")
    parser.add_argument("--goal", type=float, help="stop once the run is at or below this many seconds")
    parser.add_argument("--workers", type=int, default=0, help="physics processes (default: your CPU cores)")
    parser.add_argument("--speed", type=float, help="car speed the run was driven with (default: from the run)")
    parser.add_argument("--in", dest="infile", help="read the run from this file instead of the clipboard")
    parser.add_argument("--out", dest="outfile", help="also write the finished run to this file")
    parser.add_argument("--no-clipboard", action="store_true", help="do not write to the clipboard")
    parser.add_argument("--print-snippet", action="store_true", help="print the console snippet that captures the pack")
    parser.add_argument("--node", default="node", help="the node binary that runs the physics host")
    parser.add_argument("--debug", action="store_true", help="print what each stage measured and kept")
    args = parser.parse_args(argv)

    if args.print_snippet:
        print(PACK_SNIPPET)
        return 0

    root = find_repo_root()
    host_js = find_host(root)

    text = ""
    if args.infile:
        with open(args.infile, "r", encoding="utf-8") as handle:
            text = handle.read()
    else:
        text = clipboard_read()
    run = parse_run(text)

    mode = args.mode or ask_choice("Search:", [("ai", "AI pass"), ("both", "AI + algorithm"), ("algo", "Algorithm")], "ai")
    method = args.method or ask_choice("Method:", [("tas", "TAS - checkpoint by checkpoint"), ("whole", "Whole run at once")], "tas")
    goal = 0
    if args.goal is None and sys.stdin.isatty():
        answer = input("Goal in seconds (blank for none): ").strip().replace(",", ".")
        goal = int(round(float(answer) * 1000)) if answer else 0
    elif args.goal:
        goal = int(round(args.goal * 1000))

    load_pack(args.pack)
    speed = args.speed if args.speed else (run.get("cheatSpeed") or 1)
    workers = args.workers or (os.cpu_count() or 1)
    workers = max(1, min(workers, 16))

    print("PolyMod TAS: %s  %s  %s  %s  %d worker%s" % (
        run.get("trackId", "")[:8], fmt_time(int(run.get("frames") or 0)), mode, method,
        workers, "" if workers == 1 else "s"), flush=True)

    try:
        pool = Pool.start(workers, args.node, host_js, root, speed, os.path.abspath(args.pack))
    except PhysicsError as exc:
        raise SystemExit("physics: " + str(exc))

    try:
        events = decode_events(run["recording"])
        try:
            gates = pool.track(run["trackId"]).get("gates") or []
        except PhysicsError as exc:
            print("  (no track model: %s - the AI ranks without it)" % exc, flush=True)
            gates = []
        search = Search(pool, run["trackId"], events, int(run.get("frames") or 1),
                        mode=mode, tas=(method == "tas"), goal=goal, gates=gates)
        search.speed = speed
        search.grip = run.get("cheatGrip")
        search.debug = bool(args.debug)
        frames, tuned = search.run()
    except PhysicsError as exc:
        pool.close()
        raise SystemExit("physics: " + str(exc))
    except KeyboardInterrupt:
        pool.close()
        raise SystemExit("\nstopped")
    finally:
        try:
            pool.close()
        except Exception:
            pass

    result = dict(run)
    result["polyMod"] = 1
    result["frames"] = frames
    result["recording"] = encode_events(tuned)
    result["moves"] = len(tuned)
    out = json.dumps(result, ensure_ascii=False, separators=(",", ":"))

    print("\n%s  (%d moves, %d improvements, %d simulations, %.0fs)" % (
        fmt_time(frames), len(tuned), len(search.log), search.sims, time.time() - search.started))
    for entry in search.log[-8:]:
        print("  %s  %s %+d ms  cp %d" % (fmt_time(entry["frames"]), entry["key"],
                                          entry["delta"], entry["cp"]))

    if args.outfile:
        with open(args.outfile, "w", encoding="utf-8") as handle:
            handle.write(out)
        print("written to " + args.outfile)
    if not args.no_clipboard:
        if clipboard_write(out):
            print("on the clipboard - paste it into the game and submit")
        else:
            print("could not reach the clipboard; the run is:")
            print(out)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
