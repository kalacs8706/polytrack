# PolyMod

An overlay mod for [PolyTrack](https://app-polytrack.kodub.com) 0.6.3, the self-hosted API it
talks to, a browser extension that runs it on the official game page, and tooling that learns to
drive the car.

`mod5.js` is the whole overlay — camera, replays, ghost cars, HUD, graphics and cheat settings,
leaderboard tools, a move editor, an input optimizer, a trained "brain" that drives the car, and a
session keeper that rejoins a dropped multiplayer lobby with the invite code you joined with.
It is injected into the game's own bundle, so it runs against the real physics, the real race
clock and the real leaderboard code rather than reimplementing them.

## What is where

| Path | What it is |
| --- | --- |
| `mod5.js` | The mod itself, as one readable file. Everything else is built from it. |
| `web/` | The static build Render serves (`render.yaml`): the game plus the mod and the self-hosted API origin baked in. |
| `polytrack-lite/` | Smaller variant: video settings and admin only, packaged for its own repo. |
| `extension/` | Chrome extension (MV3) that loads the mod on `app-polytrack.kodub.com`. `extension/src/mod.js` is generated — see below. |
| `server/` | Cloudflare Workers: `index.js` is the `v6` API (accounts, leaderboard, recordings, multiplayer relay), `brain.js` is the brain store. |
| `tools/ptphysics/` | Headless physics host that drives the game's own simulation worker from Node, plus the patchers that put the brain hook into it. |
| `tas/` | The driver trainer (`polytrack_brain.py`), a Colab notebook that runs it with Google Drive persistence, and its captured pack/run files (not committed). |
| Build scripts | `build_extension.cjs`, `rebuild_polymod.cjs`, `build_brain.cjs`, `build_lite.cjs`, `patch_web_api.cjs`, `patch_speed.py`. |

## The leaderboard switch

The header button switches which leaderboard the mod reads — **Public** (PolyTrack's own board)
or **Private** (the self-hosted server). It covers the cheat badges and autopilot buttons on the
game's leaderboard, the Copy run list and the Move editor's board, so they cannot disagree about
where a row came from. The official API only answers its own game origin, so the switch appears
where the mod runs on the official page (the extension); the web build stays on its own server.

## How the builds fit together

- `node build_extension.cjs` — fills the track tables into `mod5.js` and writes
  `extension/src/mod.js`. Load `extension/` unpacked; do not edit the generated file.
- `node rebuild_polymod.cjs <dir>` — replaces the mod block inside an extracted copy of the
  game's `main.bundle.js` (the directory needs `main.bundle.js` and
  `simulation_worker.bundle.js` from the game itself), applies the multiplayer shim, the speed
  and record hooks and the verify-frames patch. The result is what `web/` serves.
- `node build_brain.cjs` — refreshes the brain hook in `web/simulation_worker.bundle.js` in
  place, for when only that part changed. Idempotent.
- `node patch_web_api.cjs [api-base]` — points an extracted web build at a self-hosted API and
  wires the multiplayer relay shim (`mod_mp.js`).

## Running it

The site is static: Render serves `web/` as-is, with a `Content-Type` rule for the `.wasm`
physics module. The API is a separate Worker (`server/index.js`), and the brain store is
`server/brain.js`; both are deployed with `wrangler`. Nothing needs a build step at serve time.

## Building the apps

Both wrappers package the static build in `web/`, so whatever `web/` contains is what ships.

```sh
node desktop/build.cjs      # release/PolyTrack-win32-x64 or release/PolyTrack-linux-x64
node android-app/build.cjs  # PolyTrack-android.apk (needs a JDK 21 and the Android SDK)
```

`desktop/build.cjs` stages `web/` into `desktop/app` and runs `@electron/packager` for this
machine — pass `win32` or `linux` to build for one on purpose. `android-app/build.cjs` stages
`www/`, installs Capacitor if needed, generates the Android project on its first run, applies
`configure.cjs` and lets Gradle build the debug APK. `.github/workflows/apps.yml` runs the same
steps.

Both apps keep the game's `localStorage` — accounts, settings and saved runs — on the device. The
desktop app serves the build from a fixed port (47547) so the page origin, and with it the saved
data, is the same on every launch; the Android WebView is pinned to `https://localhost` for the
same reason.

## Training a brain

The brain learns from one run you drove: clone that run's inputs, then keep driving and keep
whatever gets further round the track or finishes faster. It needs two files that are not in the
repo, both captured from your own game — `tas/pack.json` (the physics pack) and `tas/run.json`
(a finished lap).

```sh
python3 tas/polytrack_brain.py --in tas/run.json --fresh --generations 50
```

It saves `tas/brain.json` after every generation and pushes it to the brain store, so an
interrupt is cheap; the in-game **Brain** tab pulls it back and drives with it. Without Node on
your machine, `tas/train_brain_colab.ipynb` runs the same trainer in Colab and keeps everything
in `MyDrive/polytrack`.
