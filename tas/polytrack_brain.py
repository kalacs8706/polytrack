#!/usr/bin/env python3
"""PolyTrack brain: an AI driver that learns from runs, then drives new ones itself.

The TAS optimizer (polytrack_tas.py) improves a run by moving, adding and removing its key
presses. This is the other kind of AI: a small network that looks at the car every frame -
position, heading, speed, sideways slide, checkpoint - and chooses the keys on its own. The run
it produces was never a recording that got edited; the network drove it.

How it learns
-------------
* It starts from runs you already have. Each run is replayed through the game's own simulation
  worker (`--in run.json`), which records what the car saw and which keys were held on every
  frame. Fitting the network to those pairs is behaviour cloning: it learns to drive like you.
* Then it keeps training by driving. Every candidate network drives a whole run; the run's
  finish time is its score, or - if it crashed - how far around the track it got, measured
  against the track's checkpoint gates. A generation perturbs the best network so far, and the
  best run of the batch replaces it only when it scores better, so training only ever moves to a
  network that actually drove further. Every run is a training sample.
* The brain is stored online, so the next session continues from it instead of starting over:
  the weights, the number of runs it has driven, its best time and its best generated run are
  kept per track on the PolyTrack API worker (D1).

Where it lives
--------------
`--brain-url` (or PT_BRAIN_URL) is a small worker that stores one brain per track id:
`GET /v1/brain?trackId=...`, `PUT /v1/brain`. The default is this project's API deployment. A
copy is always kept in `tas/brain.json`, so an offline machine still trains and just skips the
upload.

What it needs
-------------
The same physics pack as the optimizer (`tas/pack.json`), because the brain drives the game's
own worker: one frame per host tick, keys chosen from the state that frame produced. The worker
reports the keys it actually used, so the finished run is written as a normal recording and
replayed once to prove it lands on the same frame.

    python3 tas/polytrack_brain.py --in run.json            # learn this run, then drive
    python3 tas/polytrack_brain.py --in run.json --generations 20
    python3 tas/polytrack_brain.py --resume --generations 10 # continue the stored brain
    python3 tas/polytrack_brain.py --in run.json --out brain-run.json --no-clipboard
"""

import argparse
import json
import math
import os
import random
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import polytrack_tas as tas  # noqa: E402  (the codec, the physics host and the pool live there)

BRAIN_VERSION = 1
DEFAULT_URL = "https://polytrack-brain-jnt5kv-preview.freebuff.site"
DEFAULT_HIDDEN = 24
BITS = ((1, "up"), (2, "right"), (4, "down"), (8, "left"), (16, "reset"))


class BrainError(RuntimeError):
    pass


# ---------------------------------------------------------------------------------------------
# The network: 18 car features in, a tanh hidden layer, four key logits out
# ---------------------------------------------------------------------------------------------
class Brain:
    def __init__(self, inputs, hidden, weights=None, track_id="", runs=0, best_ms=0,
                 best_recording="", template=None):
        self.inputs = max(1, int(inputs))
        self.hidden = max(1, int(hidden))
        self.track_id = track_id or ""
        self.runs = int(runs or 0)
        self.best_ms = int(best_ms or 0)
        self.best_recording = best_recording or ""
        self.template = dict(template or {})
        size = self.size(self.inputs, self.hidden)
        if not weights or len(weights) != size:
            rnd = lambda: (random.random() * 2 - 1) * 0.3
            weights = [rnd() for _ in range(size)]
        self.weights = [float(w) for w in weights]

    @staticmethod
    def size(inputs, hidden):
        return inputs * hidden + hidden + hidden * 4 + 4

    def forward(self, x):
        ni, nh, w = self.inputs, self.hidden, self.weights
        hid = [0.0] * nh
        for h in range(nh):
            total = w[ni * nh + h]
            base = h
            for i in range(ni):
                total += w[base] * x[i]
                base += nh
            hid[h] = math.tanh(total)
        at = ni * nh + nh
        out = [0.0, 0.0, 0.0, 0.0]
        for o in range(4):
            total = w[at + nh * 4 + o]
            base = at + o
            for h in range(nh):
                total += w[base] * hid[h]
                base += 4
            out[o] = total
        return out, hid

    def policy(self):
        return {"in": self.inputs, "hid": self.hidden, "w": self.weights}

    def copy(self):
        return Brain(self.inputs, self.hidden, list(self.weights), self.track_id, self.runs,
                     self.best_ms, self.best_recording, self.template)

    def to_json(self):
        return {
            "version": BRAIN_VERSION,
            "trackId": self.track_id,
            "inputs": self.inputs,
            "hidden": self.hidden,
            "weights": [round(w, 6) for w in self.weights],
            "runs": self.runs,
            "bestMs": self.best_ms,
            "bestRecording": self.best_recording,
            "template": self.template,
            "updated": int(time.time()),
        }

    @classmethod
    def from_json(cls, data):
        if not isinstance(data, dict) or not data.get("weights"):
            return None
        return cls(int(data.get("inputs") or 0), int(data.get("hidden") or 0),
                   data["weights"], data.get("trackId") or "", data.get("runs") or 0,
                   data.get("bestMs") or 0, data.get("bestRecording") or "",
                   data.get("template") or {})


# ---------------------------------------------------------------------------------------------
# Online store
# ---------------------------------------------------------------------------------------------
# Cloudflare answers urllib's default agent with error 1010, so the tool names itself.
USER_AGENT = "polytrack-brain/1.0"


def fetch_online(base, track_id, key, timeout=12):
    url = base.rstrip("/") + "/v1/brain?trackId=" + urllib.parse.quote(str(track_id))
    request = urllib.request.Request(url, headers={"accept": "application/json",
                                                   "user-agent": USER_AGENT})
    if key:
        request.add_header("x-brain-key", key)
    with urllib.request.urlopen(request, timeout=timeout) as reply:
        text = reply.read().decode("utf-8")
    if not text or text == "null":
        return None
    data = json.loads(text)
    if isinstance(data, dict) and data.get("brain"):
        return Brain.from_json(data["brain"])
    return None


def push_online(base, brain, key, timeout=15):
    payload = json.dumps({
        "trackId": brain.track_id,
        "brain": brain.to_json(),
        "runs": brain.runs,
        "bestMs": brain.best_ms or None,
    }).encode("utf-8")
    request = urllib.request.Request(base.rstrip("/") + "/v1/brain", data=payload, method="PUT",
                                     headers={"content-type": "application/json",
                                              "user-agent": USER_AGENT})
    if key:
        request.add_header("x-brain-key", key)
    with urllib.request.urlopen(request, timeout=timeout) as reply:
        return reply.status


# ---------------------------------------------------------------------------------------------
# Driving: whole runs on the game's physics, one frame at a time
# ---------------------------------------------------------------------------------------------
def check(reply, what):
    if not reply.get("ok"):
        raise BrainError("%s: %s" % (what, reply.get("error") or "the physics host failed"))
    return reply


def feature_count(pool):
    info = check(pool.hosts[0].call({"cmd": "info"}), "physics host")
    return int(info.get("features") or 0)


def trace_run(pool, track_id, recording, cap, stride):
    reply = pool.hosts[0].call({
        "cmd": "trace", "trackId": track_id, "recording": recording,
        "cap": cap, "stride": max(1, int(stride)),
    })
    return check(reply, "tracing the run")


def drive_many(pool, track_id, policies, cap, gates=None):
    """One policy per host, so the candidates of a generation really run at the same time."""
    if len(policies) == 1 or len(pool.hosts) == 1:
        # One physics process: the candidates run one after another on it.
        return [check(pool.hosts[0].call({"cmd": "drive", "trackId": track_id,
                                          "policy": policy, "cap": cap, "gates": gates}),
                      "driving a run")
                for policy in policies]

    from concurrent.futures import ThreadPoolExecutor

    results = [None] * len(policies)
    free = list(range(len(pool.hosts)))
    lock = __import__("threading").Lock()

    def work(index):
        while True:
            with lock:
                if free:
                    host = free.pop()
                    break
            time.sleep(0.004)
        try:
            results[index] = check(pool.hosts[host].call(
                {"cmd": "drive", "trackId": track_id, "policy": policies[index], "cap": cap,
                 "gates": gates}), "driving a run")
        finally:
            with lock:
                free.append(host)

    with ThreadPoolExecutor(max_workers=len(pool.hosts)) as workers:
        list(workers.map(work, range(len(policies))))
    return results


def progress_of(result):
    """How far around the lap a run got, as a fraction of the gate ring.

    The host measures it from the car's own positions against the track's checkpoint gates, on the
    segment between the gate the car last crossed and the next one, so a run that got halfway to
    the next gate scores halfway up that segment instead of scoring nothing.
    """
    if result.get("progress") is not None:
        return max(0.0, min(1.0, float(result.get("progress") or 0.0)))
    reached = [c.get("index") for c in result.get("checkpoints") or []
               if isinstance(c.get("index"), int)]
    return min(1.0, (max(reached) if reached else 0) / 8.0)


def score_of(result):
    """Lower is better: a finish time, otherwise how far around the lap the run got.

    Progress, not survival. The old score paid a run for lasting longer and only paid it for a
    checkpoint every 100,000 frames, so circling near the start line for the whole cap scored
    better than driving a real corner and crashing, and the search learned to circle. The frame
    tiebreak is fixed at 120,000 rather than the run cap, because the cap is raised mid-session
    when nothing can finish and scores already recorded must stay comparable.
    """
    if result.get("finished"):
        return float(max(1, int(result.get("frames") or 0)))
    return (2_000_000.0 - 1_000_000.0 * progress_of(result)
            - min(int(result.get("frames") or 0), 120_000) / 1000.0)


def events_from_controls(controls):
    """The keys the worker reported using, as toggles: the run was driven, not edited."""
    events, previous = [], 0
    for item in controls or []:
        if not isinstance(item, list) or len(item) != 2:
            continue
        frame, bits = int(item[0]), int(item[1])
        for bit, key in BITS:
            if (bits ^ previous) & bit:
                events.append({"f": max(0, frame), "k": key, "on": bool(bits & bit)})
        previous = bits
    return events


def describe(result):
    frames = int(result.get("frames") or 0)
    reached = [c.get("index") for c in result.get("checkpoints") or [] if isinstance(c.get("index"), int)]
    if result.get("finished"):
        return tas.fmt_time(frames)
    where = "lap %d%% at cp %d" % (round(100 * progress_of(result)), max(reached) if reached else 0)
    if result.get("stuck"):
        return "%s  (stopped, %s)" % (tas.fmt_time(frames), where)
    return "%s  (crashed, %s)" % (tas.fmt_time(frames), where)


# ---------------------------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------------------------
def self_check(pool, track_id, policy, cap):
    """Drive one run with the current brain and replay its keys on the same physics.

    This is deliberately cheap and deliberately first: before any training, it proves that a
    run the network drives can be written down as a recording and lands on exactly the same
    frame when the game replays it. If that fails, every later comparison would be built on a
    run the track cannot reproduce (or the game cannot submit), so training stops here.
    """
    result = check(pool.hosts[0].call({
        "cmd": "drive", "trackId": track_id, "policy": policy, "cap": cap,
    }), "driving the self-check run")
    frames = int(result.get("frames") or 0)
    if frames <= 0:
        raise BrainError("self-check: the driven run recorded no frames")
    recording = tas.encode_events(events_from_controls(result.get("controls")))
    replay = check(pool.hosts[0].call({
        "cmd": "verify", "trackId": track_id, "recording": recording,
        "target": max(2, frames),
    }), "replaying the self-check run")
    same = (int(replay.get("frames") or 0) == frames
            and bool(replay.get("finished")) == bool(result.get("finished")))
    if not same:
        raise BrainError(
            "self-check failed: the run the brain drove (%s, finished=%s) replays as %s "
            "(finished=%s). Its keys do not reproduce on this track, so training here would "
            "build on a run the game will not accept. Rebuild the host bundle from the game "
            "version you play and try again." % (
                tas.fmt_time(frames), bool(result.get("finished")),
                tas.fmt_time(int(replay.get("frames") or 0)),
                bool(replay.get("finished"))))
    print("self-check: driven %s, replays to the same frame" % describe(result), flush=True)
    return result


def train_clone(brain, samples, epochs=3, rate=0.02, momentum=0.9, limit=6000, log=print):
    """Behaviour cloning: fit the keys that were held to the state the car was in."""
    if not samples:
        return 0.0
    ni, nh, size = brain.inputs, brain.hidden, len(brain.weights)
    w = brain.weights
    velocity = [0.0] * size
    pool = list(samples)
    if len(pool) > limit:
        random.shuffle(pool)
        pool = pool[:limit]
    loss = 0.0
    for epoch in range(max(1, int(epochs))):
        random.shuffle(pool)
        total = 0.0
        for row in pool:
            x = row[:ni]
            y = int(row[ni]) if len(row) > ni else 0
            logits, hid = brain.forward(x)
            d_out = []
            for o in range(4):
                p = 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, logits[o]))))
                target = 1.0 if (y >> o) & 1 else 0.0
                total += -(target * math.log(max(1e-6, p)) + (1 - target) * math.log(max(1e-6, 1 - p)))
                d_out.append(p - target)
            at = ni * nh + nh
            d_hid = [0.0] * nh
            for h in range(nh):
                acc = 0.0
                base = at + h * 4
                for o in range(4):
                    acc += d_out[o] * w[base + o]
                    velocity[base + o] = momentum * velocity[base + o] - rate * d_out[o] * hid[h]
                    w[base + o] += velocity[base + o]
                d_hid[h] = acc * (1.0 - hid[h] * hid[h])
            for h in range(nh):
                index = ni * nh + h
                velocity[index] = momentum * velocity[index] - rate * d_hid[h]
                w[index] += velocity[index]
                for i in range(ni):
                    at_i = i * nh + h
                    velocity[at_i] = momentum * velocity[at_i] - rate * d_hid[h] * x[i]
                    w[at_i] += velocity[at_i]
        loss = total / max(1, len(pool))
        log("  clone epoch %d: loss %.4f" % (epoch + 1, loss))
        if epoch and loss < 0.08:
            break
    return loss


def generation(pool, brain, cap, pairs, sigma, rate, gates=None):
    """One elitist step: drive the best network so far and a batch of perturbed copies of it.

    The best candidate replaces the centre only when it scores better than the centre did on the
    same batch. The old step averaged a rank-weighted gradient over eight samples of a 556-weight
    policy and always moved, which at that sample count is a random walk: it could step away from
    the clone and from its own best runs and never come back. Elitist replacement makes every
    accepted generation an improvement, so the score is monotone and a stop is never a loss.
    """
    center = list(brain.weights)
    size = len(center)
    seeds = [[random.gauss(0.0, 1.0) for _ in range(size)] for _ in range(max(1, int(pairs)))]
    candidates = [center]
    for seed in seeds:
        candidates.append([w + sigma * e for w, e in zip(center, seed)])
        candidates.append([w - sigma * e for w, e in zip(center, seed)])
    policies = [{"in": brain.inputs, "hid": brain.hidden, "w": weights} for weights in candidates]
    results = drive_many(pool, brain.track_id, policies, cap, gates)
    scores = [score_of(result) for result in results]
    laps = [progress_of(result) for result in results]

    best_index = min(range(len(candidates)), key=lambda i: scores[i])
    improved = scores[best_index] < scores[0] - 1e-9
    if improved:
        take = min(1.0, max(0.0, float(rate)))
        brain.weights = [w + take * (v - w)
                         for w, v in zip(center, candidates[best_index])]
    return {"scores": scores, "results": results, "laps": laps,
            "best": results[best_index], "best_weights": candidates[best_index],
            "best_score": scores[best_index], "best_lap": laps[best_index],
            "improved": improved, "mean": sum(scores) / len(scores),
            "mean_lap": sum(laps) / len(laps)}


# ---------------------------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------------------------
def read_seed_runs(paths):
    runs = []
    if paths:
        for path in paths:
            with open(path, "r", encoding="utf-8") as handle:
                runs.append(tas.parse_run(handle.read()))
        return runs
    try:
        text = tas.clipboard_read()
    except SystemExit:
        return runs
    if not text.strip():
        return runs
    return [tas.parse_run(text)]


def load_local(path):
    if not path or not os.path.isfile(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return Brain.from_json(json.load(handle))
    except (ValueError, OSError):
        return None


def save_local(path, brain):
    """Write the brain atomically: a temp file beside it, then a rename.

    Ctrl+C lands in the middle of whatever is running, so the file left behind has to be
    either the previous checkpoint or the new one - never a half-written JSON file.
    """
    temp = None
    try:
        directory = os.path.dirname(os.path.abspath(path))
        if directory and not os.path.isdir(directory):
            os.makedirs(directory, exist_ok=True)
        text = json.dumps(brain.to_json(), separators=(",", ":"))
        temp = path + ".tmp"
        with open(temp, "w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, path)
        return True
    except OSError:
        if temp:
            try:
                os.unlink(temp)
            except OSError:
                pass
        return False


def checkpoint(brain, best_frames, best_recording, best_weights):
    """The brain as it should be stored: the best weights and run found so far."""
    copy = brain.copy()
    if best_weights:
        copy.weights = list(best_weights)
    copy.best_ms = best_frames
    copy.best_recording = best_recording
    return copy


def store(brain, best_frames, best_recording, best_weights, args):
    """Save a checkpoint locally and online. Used by the loop and by Ctrl+C."""
    if brain is None:
        return None
    copy = checkpoint(brain, best_frames, best_recording, best_weights)
    save_local(args.state, copy)
    if not args.offline:
        try:
            push_online(args.brain_url, copy, args.brain_key)
        except (urllib.error.URLError, OSError, ValueError) as exc:
            print("  (could not store the brain online: %s)" % exc, flush=True)
    return copy


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Train a PolyTrack driver network on runs and let it drive new ones.")
    parser.add_argument("--pack", default=os.path.join(HERE, "pack.json"),
                        help="physics pack captured from the game (default: tas/pack.json)")
    parser.add_argument("--in", dest="inputs", nargs="+", metavar="RUN",
                        help="runs to learn from (default: the run on the clipboard)")
    parser.add_argument("--out", help="also write the generated run to this file")
    parser.add_argument("--no-clipboard", action="store_true", help="do not write to the clipboard")
    parser.add_argument("--resume", action="store_true",
                        help="continue the stored brain instead of replaying --in")
    parser.add_argument("--fresh", action="store_true", help="ignore the stored brain and start over")
    parser.add_argument("--generations", type=int, default=8, help="batches of runs to drive (8)")
    parser.add_argument("--pairs", type=int, default=12,
                        help="perturbed brains per generation, two runs each (12)")
    parser.add_argument("--hidden", type=int, default=DEFAULT_HIDDEN, help="hidden units (24)")
    parser.add_argument("--sigma", type=float, default=0.01,
                        help="policy-search noise as a share of the weights, annealed down (0.01)")
    parser.add_argument("--rate", type=float, default=1.0,
                        help="how much of the winning step to take, 1 is all of it (1.0)")
    parser.add_argument("--epochs", type=int, default=3, help="behaviour-cloning passes (3)")
    parser.add_argument("--stride", type=int, default=2, help="learn from every Nth frame (2)")
    parser.add_argument("--cap", type=int, default=0,
                        help="give up after this many frames (default: 2x the seed run; raised "
                             "automatically while nothing can reach the finish)")
    parser.add_argument("--workers", type=int, default=0, help="physics processes (default: CPU cores)")
    parser.add_argument("--speed", type=float, help="car speed the runs were driven with")
    parser.add_argument("--node", default="node", help="the node binary that runs the physics host")
    parser.add_argument("--root", help="repo root holding web/simulation_worker.bundle.js")
    parser.add_argument("--brain-url", default=os.environ.get("PT_BRAIN_URL", DEFAULT_URL),
                        help="where the brain is stored (default: the PolyTrack API)")
    parser.add_argument("--brain-key", default=os.environ.get("PT_BRAIN_KEY", ""),
                        help="key for the brain store, if it has one")
    parser.add_argument("--state", default=os.path.join(HERE, "brain.json"),
                        help="local copy of the brain (default: tas/brain.json)")
    parser.add_argument("--offline", action="store_true", help="only use the local brain file")
    parser.add_argument("--debug", action="store_true", help="print every candidate's score")
    args = parser.parse_args(argv)

    root = args.root or tas.find_repo_root()
    host_js = tas.find_host(root)
    pack = tas.load_pack(args.pack)

    seeds = [] if args.resume else read_seed_runs(args.inputs)
    if not seeds and not args.resume and not load_local(args.state):
        raise SystemExit(
            "Nothing to learn from yet.\n\n"
            "Copy a run in the game (or pass --in run.json) so the brain can learn how the car is\n"
            "driven on this track, or --resume to continue a brain that is already stored.")

    track_id = ""
    if seeds:
        track_id = seeds[0].get("trackId") or ""

    local = None if args.fresh else load_local(args.state)
    if not track_id and local:
        track_id = local.track_id
    if not track_id:
        raise SystemExit("This run has no trackId, so the stored brain cannot be named. Pass --in again.")

    online = None
    online_error = ""
    if not args.offline and not args.fresh:
        try:
            online = fetch_online(args.brain_url, track_id, args.brain_key)
        except (urllib.error.URLError, OSError, ValueError) as exc:
            online_error = str(getattr(exc, "reason", exc))

    brain = None
    if not args.fresh:
        if online and online.track_id == track_id:
            brain = online
        elif local and local.track_id == track_id:
            brain = local
    if brain:
        print("brain for %s: %d runs, best %s, stored %s" % (
            track_id[:8], brain.runs,
            tas.fmt_time(brain.best_ms) if brain.best_ms else "-",
            "online" if brain is online else "locally"), flush=True)
    elif args.resume:
        raise SystemExit("No stored brain for %s to resume. Run once with --in run.json first."
                         % track_id[:8])
    if online_error:
        print("  (brain store unreachable: %s - training offline)" % online_error, flush=True)

    workers = args.workers or (os.cpu_count() or 1)
    workers = max(1, min(workers, 16))
    speed = args.speed if args.speed else ((seeds[0].get("cheatSpeed") if seeds else None) or 1)
    cap = int(args.cap or 0)
    if not cap:
        base = int(seeds[0].get("frames") or 0) if seeds else (brain.best_ms if brain else 0)
        cap = max(30000, int(base * 2) if base else 120000)
    # A brain that reaches the last gate and still never crosses the line is being cut off, not
    # losing: the cap grows by half each time that happens, up to four times where it started.
    cap_max = max(cap, min(400000, int(cap * 4)))

    print("PolyTrack brain: %s  %d worker%s  cap %s" % (
        track_id[:8], workers, "" if workers == 1 else "s", tas.fmt_time(cap)), flush=True)

    try:
        pool = tas.Pool.start(workers, args.node, host_js, root, speed, os.path.abspath(args.pack),
                              realtime=True)
    except tas.PhysicsError as exc:
        raise SystemExit("physics: " + str(exc))

    started = time.time()
    best_frames = int(brain.best_ms) if brain and brain.best_recording else 0
    best_recording = brain.best_recording if brain else ""
    best_weights = None
    best_score = float("inf")
    best_progress = 0.0
    best_cp = 0
    try:
        inputs = feature_count(pool)
        if not inputs:
            raise SystemExit("the physics host does not report its feature count - update the repo")
        if brain and brain.inputs != inputs:
            print("  (the stored brain has %d inputs, this host needs %d - starting a new one)"
                  % (brain.inputs, inputs), flush=True)
            brain = None
        if brain is None:
            brain = Brain(inputs, args.hidden, track_id=track_id)
        brain.track_id = track_id

        # The checkpoint gates in lap order: the ring the host scores progress on, so a run that
        # gets closer to the next gate earns something even when it never reaches it.
        gates = []
        try:
            gates = [[float(g["x"]), float(g["z"])]
                     for g in pool.track(track_id).get("gates") or []]
        except (tas.PhysicsError, KeyError, TypeError, ValueError):
            gates = []
        if len(gates) >= 2:
            print("  track model: %d gates, scoring by lap progress" % len(gates), flush=True)
        else:
            print("  no gate ring in this pack - scoring by checkpoints only", flush=True)

        # Cheap proof that a driven run can be written down and replayed here, before any
        # training: one short drive, its keys encoded as a recording, replayed on the same
        # physics. Only the frame count has to match, not the time.
        print("self-check: driving one run with the current brain...", flush=True)
        self_check(pool, track_id, brain.policy(), min(cap, 8000))
        brain.runs += 1

        if seeds and not args.resume:
            samples = []
            for run in seeds:
                template = {k: v for k, v in run.items() if k != "recording"}
                if not brain.template:
                    brain.template = template
                traced = trace_run(pool, track_id, run["recording"], cap, args.stride)
                if not traced.get("finished"):
                    print("  that run does not finish inside %s - skipping it" % tas.fmt_time(cap),
                          flush=True)
                    continue
                brain.runs += 1
                samples.extend(traced.get("samples") or [])
                print("  learned from %s (%d samples)" % (
                    describe(traced), len(traced.get("samples") or [])), flush=True)
            if samples:
                print("behaviour cloning:", flush=True)
                train_clone(brain, samples, epochs=args.epochs, log=lambda text: print(text, flush=True))

        def best_text():
            if best_frames:
                return "best " + tas.fmt_time(best_frames)
            if best_progress > 0:
                return "best lap %d%% at cp %d" % (round(100 * best_progress), best_cp)
            return "best -"

        def note(result, weights, score):
            """Remember the best-scoring network, and with it the fastest finished run."""
            nonlocal best_score, best_frames, best_recording, best_weights, best_progress, best_cp
            if score < best_score - 1e-9:
                best_score, best_weights = score, list(weights)
                best_progress = progress_of(result)
                reached = [c.get("index") for c in result.get("checkpoints") or []
                           if isinstance(c.get("index"), int)]
                best_cp = max(reached) if reached else 0
            if not result.get("finished"):
                return False
            frames = int(result.get("frames") or 0)
            if not frames or (best_frames and frames >= best_frames):
                return False
            events = events_from_controls(result.get("controls"))
            recording = tas.encode_events(events)
            # The run has to survive the trip through the game's recording codec unchanged.
            if sorted((e["f"], e["k"], bool(e["on"])) for e in events) != \
                    sorted((e["f"], e["k"], bool(e["on"]))
                           for e in tas.decode_events(recording)):
                raise BrainError("could not write the keys back as a recording")
            best_frames, best_recording = frames, recording
            return True

        base = check(pool.hosts[0].call({"cmd": "drive", "trackId": track_id,
                                         "policy": brain.policy(), "cap": cap, "gates": gates}),
                     "driving a run")
        brain.runs += 1
        print("start  %s" % describe(base), flush=True)
        note(base, brain.weights, score_of(base))
        if not base.get("finished") and progress_of(base) <= 0.0:
            print("  the cloned network is not driving yet - later generations can still find it;"
                  " more generations and a clean seed run help", flush=True)

        stalled = 0
        for index in range(max(0, int(args.generations))):
            # Shrink the noise as the search settles, so a late generation refines the best
            # network instead of throwing it away on another wide jump.
            sigma = max(0.0005, args.sigma / (1.0 + index / 120.0))
            step = generation(pool, brain, cap, args.pairs, sigma, args.rate, gates)
            brain.runs += 1 + 2 * max(1, int(args.pairs))
            if args.debug:
                print("  lap " + " ".join("%d%%" % round(100 * p) for p in step["laps"]),
                      flush=True)
                print("  best candidate %s" % describe(step["best"]), flush=True)
            if note(step["best"], step["best_weights"], step["best_score"]):
                print("  new best run %s" % tas.fmt_time(best_frames), flush=True)
            # A lap that is all the way round but never over the line has nothing left to win:
            # every crasher scores the same, so "no gain" forever is the cap talking, not the
            # network. Give the runs more frames to cross it in.
            stalled = 0 if (best_frames or step["improved"]
                            or best_progress < 0.995) else stalled + 1
            if stalled >= 8 and cap < cap_max:
                cap = min(cap_max, int(cap * 1.5))
                stalled = 0
                print("  %d generations finished nothing at lap %d%%: raising the cap to %s so a "
                      "run can cross the line" % (8, round(100 * best_progress),
                                                  tas.fmt_time(cap)), flush=True)
            store(brain, best_frames, best_recording, best_weights, args)
            print("gen %d/%d  %s  batch lap %d%%  %s  runs %d  %.0fs" % (
                index + 1, args.generations, best_text(), round(100 * step["mean_lap"]),
                "improved" if step["improved"] else "no gain",
                brain.runs, time.time() - started), flush=True)

        if best_weights:
            brain.weights = list(best_weights)
        brain.best_ms = best_frames
        brain.best_recording = best_recording
        store(brain, best_frames, best_recording, best_weights, args)
    except tas.PhysicsError as exc:
        raise SystemExit("physics: " + str(exc))
    except BrainError as exc:
        raise SystemExit("physics: " + str(exc))
    except KeyboardInterrupt:
        # Stopping is not losing: the brain is checkpointed the moment the interrupt lands,
        # not only after a generation finishes. Press Ctrl+C once and let it write.
        print("", flush=True)
        if brain is not None:
            store(brain, best_frames, best_recording, best_weights, args)
            print("stopped - %d runs kept in %s%s" % (
                brain.runs, args.state,
                "" if args.offline else " and in the brain store"), flush=True)
        else:
            print("stopped - nothing was trained yet, so there is nothing to save", flush=True)
        raise SystemExit(1)
    finally:
        try:
            pool.close()
        except Exception:
            pass

    if not best_frames or not best_recording:
        print("\nNo generated run finished yet - the best one got %d%% around the lap. Train more "
              "(--generations), clone more runs (--in run1.json run2.json) or raise --cap."
              % round(100 * best_progress), flush=True)
        return 1

    moves = len(tas.decode_events(best_recording))
    result = dict(brain.template or {})
    result.update({"polyMod": 1, "trackId": track_id, "frames": best_frames,
                   "recording": best_recording, "moves": moves,
                   "cheatSpeed": result.get("cheatSpeed") or speed,
                   "cheatGrip": result.get("cheatGrip") or 1})
    out = json.dumps(result, ensure_ascii=False, separators=(",", ":"))

    print("\n%s  (%d moves, %d runs driven, %.0fs)" % (
        tas.fmt_time(best_frames), moves, brain.runs, time.time() - started), flush=True)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as handle:
            handle.write(out)
        print("written to " + args.out, flush=True)
    if not args.no_clipboard:
        if tas.clipboard_write(out):
            print("on the clipboard - it is a run the network drove itself", flush=True)
        else:
            print("could not reach the clipboard; the run is:", flush=True)
            print(out)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
