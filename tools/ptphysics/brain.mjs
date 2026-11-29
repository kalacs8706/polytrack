// The driver network, shared by the offline trainer's physics host and the in-page worker.
//
// This file is the single definition of what the brain sees and how it decides: build_brain.cjs
// strips the `export` keywords and inlines it into web/simulation_worker.bundle.js, while
// host.mjs imports it. A brain trained offline and then driven in the browser must not be shown
// two slightly different cars.
//
// Keep it dependency-free and classic-script safe: no imports, no top-level `let` that another
// copy would clash with (the inlined copy lives inside its own function scope anyway).

// What the network sees: where the car is, which way it points, how it is moving, which
// checkpoint it is on and which keys it was holding. Positions are world metres, so a brain
// belongs to one track - it learns that track's corners by heart.
export const FEATURE_COUNT = 18;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// The car's +Z axis, the same basis the worker's trace hook derives from the quaternion.
export function headingOf(state) {
  return [2 * (state.qx * state.qz + state.qw * state.qy),
          1 - 2 * (state.qx * state.qx + state.qy * state.qy)];
}

export function featuresOf(state, prev, bits) {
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
// Returns the four keys as a bitmask (1 up, 2 right, 4 down, 8 left).
export function policyForward(policy, x) {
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
