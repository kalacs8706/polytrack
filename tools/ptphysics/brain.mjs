// The AI driver, shared by the physics host (tools/ptphysics/host.mjs) and the in-page worker.
//
// This file is the single definition of how the AI drives: build_brain.cjs (through
// patch_brain.cjs) strips the `export` keywords and inlines it into the game's simulation
// worker, while host.mjs imports it. The driver in the browser and the one on the host must
// make the same decision from the same car frame.
//
// What the driver is
// ------------------
// Driver v5 ("pulsed line driver") learns a racing line from a run you already have: the run
// is replayed through the game's own physics and its positions, speed and steering keys are
// stored as a path. While driving, every frame it finds where the car is on that path, looks
// ahead along it and holds the speed the run had there, scaled by a learned speed factor. The
// steering command is the sum of the demonstration's own steering (pk, the keys the seed run
// pressed at each path point, averaged over the next few points into a duty cycle) and a
// proportional correction toward the look-ahead point. A pulse accumulator turns that command
// into key presses, so the driver can steer half way with on/off keys instead of swinging the
// wheel to full lock. Five controller settings (look-ahead, speed, steering gain, braking
// margin, seed steering weight) are tuned by the in-page trainer.
//
// The path, the demonstration keys and the settings are the whole "brain" (see the Brain tab).
// Sizes are plain JSON numbers, so a brain saved by the trainer drives in the worker unchanged.
//
// Keep it dependency-free and classic-script safe: no imports, no top-level names that could
// clash with the worker's own code (the inlined copy sits inside its own function scope).

export const DRIVER_VERSION = 5;

export const PARAM_NAMES = ["look", "speed", "dead", "brake", "hold"];
export const DEFAULT_PARAMS = { look: 25, speed: 1, dead: 0.06, brake: 0.08, hold: 0.5 };
// [low, high] for each setting. The trainer keeps every candidate inside these limits.
export const PARAM_LIMITS = {
  look: [4, 120],
  speed: [0.25, 1.4],
  dead: [0.01, 0.5],
  brake: [0, 0.6],
  hold: [0, 0.8],
};

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function defaultParams() {
  return { look: DEFAULT_PARAMS.look, speed: DEFAULT_PARAMS.speed, dead: DEFAULT_PARAMS.dead,
           brake: DEFAULT_PARAMS.brake, hold: DEFAULT_PARAMS.hold };
}

export function clampParams(p) {
  const out = {};
  for (let k = 0; k < PARAM_NAMES.length; k++) {
    const name = PARAM_NAMES[k];
    const lim = PARAM_LIMITS[name];
    let v = Number(p && p[name]);
    if (!isFinite(v)) v = DEFAULT_PARAMS[name];
    out[name] = clamp(v, lim[0], lim[1]);
  }
  return out;
}

// The 227-byte car state the worker posts every frame. The offsets are the ones the worker's
// own trace hook uses: flag bit 2 marks the finish, 12/13 hold the checkpoint index, and the
// pose starts at 14 (at 17 once the finish flag is set).
export function parseCarState(buffer) {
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

// The car's +Z axis, the same basis the worker's trace hook derives from the quaternion.
export function headingOf(state) {
  return [2 * (state.qx * state.qz + state.qw * state.qy),
          1 - 2 * (state.qx * state.qx + state.qy * state.qy)];
}

// Heading as an angle around the vertical axis: (cos, sin) -> (fx, fz).
export function yawOf(state) {
  const h = headingOf(state);
  return Math.atan2(h[0], h[1]);
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

// Where on the stored path the car is, searching forward from the last index. Forward only,
// so a car that slides back or gets shoved sideways keeps making progress along the lap
// instead of snapping back to an earlier point.
export function nearestIndex(policy, x, z, from, window) {
  const px = policy.px, pz = policy.pz;
  const n = px.length;
  if (!n) return 0;
  if (typeof from !== "number" || from < 0 || from >= n) {
    // First frame: look near the start. A long track also allows a full search if the car
    // does not start near the first few hundred points.
    let best = Infinity, bi = 0;
    const stop = Math.min(n, 400);
    for (let j = 0; j < stop; j++) {
      const dx = px[j] - x, dz = pz[j] - z;
      const d = dx * dx + dz * dz;
      if (d < best) { best = d; bi = j; }
    }
    if (n > stop && best > 400) {
      for (let j = stop; j < n; j++) {
        const dx = px[j] - x, dz = pz[j] - z;
        const d = dx * dx + dz * dz;
        if (d < best) { best = d; bi = j; }
      }
    }
    return bi;
  }
  const win = Math.max(20, Math.ceil((window || 20) * 2));
  const end = Math.min(n, from + win);
  let best = Infinity, bi = from;
  for (let j = from; j < end; j++) {
    const dx = px[j] - x, dz = pz[j] - z;
    const d = dx * dx + dz * dz;
    if (d < best) { best = d; bi = j; }
  }
  return bi;
}

// The steering the seed run pressed at path point i, as a yaw direction: +1 means "yaw up",
// -1 means "yaw down", 0 means the seed did not steer there. The key bits are the same bitmask
// driverControls returns (2 right, 8 left); `s` says which way the right key turns the car.
export function seedSteerAt(policy, i) {
  const pk = policy && policy.pk;
  if (!pk || !pk.length) return 0;
  const bits = (i < 0 ? 0 : i >= pk.length ? pk[pk.length - 1] : pk[i]) | 0;
  const sgn = policy.s === -1 ? -1 : 1;
  if (bits & 2) return sgn;
  if (bits & 8) return -sgn;
  return 0;
}

// The seed run's steering over the next `win` path points as a duty cycle in [-1, 1]: +1 means
// the seed held the yaw-up key at every point, -1 the yaw-down key at every point, 0.5 half the
// time. The seed taps its keys, so a single point says little; the average says how hard the
// corner is steered.
export function seedSteerDuty(policy, i, win) {
  const pk = policy && policy.pk;
  if (!pk || !pk.length) return 0;
  const w = Math.max(1, win | 0);
  let sum = 0;
  for (let k = 0; k < w; k++) sum += seedSteerAt(policy, i + k);
  return sum / w;
}

// One frame of driving. Returns the keys as a bitmask: 1 up, 2 right, 4 down, 8 left.
// `mem` is the driver's per-car memory: {i: path index, acc: steering pulse accumulator,
// prog: lap share}.
export function driverControls(policy, state, mem) {
  if (!policy || !policy.px || !policy.px.length || !state) return 0;
  const px = policy.px, pz = policy.pz, pv = policy.pv;
  const n = px.length;
  const p = policy.p || DEFAULT_PARAMS;
  const look = clamp(Number(p.look) || DEFAULT_PARAMS.look, 1, Math.max(1, n - 1));
  const speed = clamp(Number(p.speed) || DEFAULT_PARAMS.speed, 0.05, 3);
  const dead = clamp(Number(p.dead) || DEFAULT_PARAMS.dead, 0.001, 1.5);
  const brake = clamp(Number(p.brake) || 0, 0, 2);
  const hold = clamp(Number(p.hold) || 0, 0, 1);
  if (!mem || typeof mem !== "object") mem = {};

  const i = nearestIndex(policy, state.x, state.z, mem.i, look);
  mem.i = i;
  const prog = n > 1 ? i / (n - 1) : 0;
  if (!(typeof mem.prog === "number") || prog > mem.prog) mem.prog = prog;

  const t = Math.min(n - 1, Math.round(i + look));
  const want = Math.atan2(px[t] - state.x, pz[t] - state.z);
  const err = wrapAngle(want - yawOf(state));
  // s = +1 when the right key turns the car toward a larger yaw angle. The trainer works this
  // out from the seed run, so the driver does not depend on the game's steering sign.
  const sgn = policy.s === -1 ? -1 : 1;
  // Steering command in [-1, 1], positive = turn toward a larger yaw angle:
  //   hold * duty  the seed run's own steering over the next few path points
  //   err / dead   the heading error toward the look-ahead point; full authority at `dead` rad
  // The pulse accumulator presses the steering key for a frame when the running sum reaches
  // half a frame: a command of 0.25 presses one frame in four. With on/off keys this is how
  // the driver steers half way; a held full-lock key would swing the car off a fast line.
  const ff = hold * seedSteerDuty(policy, i, 6);
  const fb = clamp(err / dead, -1, 1);
  const u = clamp(ff + fb, -1, 1);
  let acc = (Number(mem.acc) || 0) + u;
  let st = 0;
  if (acc >= 0.5) { st = 1; acc -= 1; }
  else if (acc <= -0.5) { st = -1; acc += 1; }
  mem.acc = acc;
  const steer = st * sgn;

  // Throttle: hold the seed run's speed at this point of the path, scaled by `speed`. The car
  // stays on the throttle and brakes only when it is `brake` above the target. Letting it coast
  // between the two leaves it slower than the line was driven, and then the steering no longer
  // fits the corners.
  const target = Math.max(1, (Number(pv[t]) || 0) * speed);
  const sp = Number(state.speed) || 0;
  const down = sp > target * (1 + brake) ? 1 : 0;
  const up = down ? 0 : 1;

  return (up ? 1 : 0) | (steer > 0 ? 2 : 0) | (down ? 4 : 0) | (steer < 0 ? 8 : 0);
}
