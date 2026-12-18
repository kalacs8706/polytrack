# PolyMod

An overlay mod for [PolyTrack](https://app-polytrack.kodub.com) 0.6.3, the self-hosted API it
talks to, a browser extension that runs it on the official game page, and tooling that learns to
drive the car.

`mod5.js` is the whole overlay — camera, replays, ghost cars, HUD, graphics, cheat settings and
slow motion, leaderboard tools, a move editor, an input optimizer and a trained "brain" that
drives the car.
It is injected into the game's own bundle, so it runs against the real physics, the real race
clock and the real leaderboard code rather than reimplementing them.

## What is where

| Path | What it is |
| --- | --- |
| `mod5.js` | The mod itself, as one readable file. Everything else is built from it. |
| `web/` | The static build Render serves (`render.yaml`): the game plus the mod and the self-hosted API origin baked in. |
| `polytrack-lite/` | Smaller variant: video settings and admin only, packaged for its own repo. |
| `extension/` | Chrome extension (MV3) that loads the mod on `app-polytrack.kodub.com`. `extension/src/mod.js` is generated — see below. |
| `server/` | Workers: `index.js` is the `v6` API (accounts, leaderboard, recordings, multiplayer relay) and the `/pt-official` passthrough to PolyTrack's own board, `brain.js` is the brain store. |
| `tools/ptphysics/` | Headless physics host that drives the game's own simulation worker from Node, plus the patchers that put the brain hook into it. |
| `tas/` | The driver trainer (`polytrack_brain.py`), a Colab notebook that runs it with Google Drive persistence, and its captured pack/run files (not committed). |
| Build scripts | `build_extension.cjs`, `rebuild_polymod.cjs`, `build_brain.cjs`, `build_lite.cjs`, `patch_web_api.cjs`, `patch_speed.py`. |

## The leaderboard switch

The header button switches which leaderboard the mod reads — **Public** (PolyTrack's own board)
or **Private** (the self-hosted server). It covers the cheat badges and autopilot buttons on the
game's leaderboard, the Copy run list and the Move editor's board, so they cannot disagree about
where a row came from.

The game's own leaderboard follows the same choice. A run driven with Slow motion gets 1 ms
added to its time before it is sent, the same +1 ms margin the Move editor uses. Slow motion
has a toggle in its tab and a rebindable key (E by default) that switch it on and off without
losing the chosen speed. The track screen
carries a small **Board: Public/Private** bar with a switch, and the mod moves the game's own requests for that
board — its list, your own row and the recordings behind a row — to the selected server. Reopen
the screen after switching, because its list was loaded before the click. Signing in stays on the
server the build already used, so a run still lands with the profile it was driven under. The
finished run itself goes to the selected board: the mod takes the game's own score submission and
sends it there, and if that server refuses it, the same run goes to the board the build uses, so a
finish is never lost. The Move editor's Submit picks its board on its own.

The **Personal best** box on the track screen shows the player's place and percentage
(`17 000th (1.93%)`) on either board. The mod reads the player's own row from the selected board
with unverified runs included, so the line also stays when the game's own line is blank (for
example after the +1 ms slow-motion rule moves the stored time). The self-hosted server hashes
tokens with the full 64-hex SHA-256, the same `userTokenHash` the game sends.

The self-hosted board keeps one run per person per track: it stores the best time. A slower run
is dropped, a faster run replaces the stored one, and older duplicate rows are removed when the
server starts. PolyTrack's own board is run by PolyTrack, so its rows are not changed here.

Every run PolyMod sends carries the PolyMod label. On the self-hosted server it is a field of the
run. PolyTrack's own board has no such field, so after that board accepts a run the mod reports
the run to the self-hosted API's label list (`v6/polymod/mark`). The Admin tab reads that list
back: pick **Official** there and a track to see the labelled official runs, or turn on
**PolyMod only**. The official board has no admin API, so its rows cannot be deleted from here.

The official API only answers its own game origin, so each build reaches the Public board its own
way and the switch appears wherever it can: the browser extension runs on the official page
itself, and the website, desktop and Android apps name a way in through
`window.__ptOfficialBase`, a tag their packagers write into `index.html`. The website points it at
the self-hosted API's `/pt-official` passthrough, which forwards the read to `vps.kodub.com` from
the Worker, where the origin check does not apply (see `server/index.js`). Desktop points it at
its own `/pt-official` route, and `desktop/official.cjs` forwards that to `vps.kodub.com` from
Node. Android names the API and the mod asks it through CapacitorHttp, which sends the request
from the native layer. Only board reads go that way — on Android that is the public board asked
from a cross-origin page, answered back into the game's own `XMLHttpRequest` — so the game's
files, its physics worker and the self-hosted API keep using the normal `fetch`. The extension
runs on the official page, where **Private** is the direction that moves the game's reads, onto
the self-hosted API. A build that names no way in keeps the switch out of the panel.

## How the builds fit together

- `node build_extension.cjs` — fills the track tables (`TRACK_NAMES`, `OFFICIAL`,
  `COMMUNITY`) from `trackmaps.txt` into `mod5.js` and writes `extension/src/mod.js`. Load
  `extension/` unpacked; do not edit the generated file.
- `node rebuild_polymod.cjs <dir>` — replaces the mod block inside an extracted copy of the
  game's `main.bundle.js` (the directory needs `main.bundle.js` and
  `simulation_worker.bundle.js` from the game itself), applies the multiplayer shim, the speed
  and record hooks, the verify-frames patch and the slow-motion clock: the worker's realtime loop
  and control lookahead scale with the Slow motion tab's speed factor (`ptSlow` message), which
  slows the car, ghost cars and rivals together. The worker also reports when a real run was
  driven below 1×, so the submission hook adds the +1 ms margin to that run's time before it is
  sent. The result is what `web/` serves.
- `node build_brain.cjs` — refreshes the brain hook in `web/simulation_worker.bundle.js` in
  place, for when only that part changed. Idempotent.
- `node patch_web_api.cjs [api-base]` — points an extracted web build at a self-hosted API and
  wires the multiplayer relay shim (`mod_mp.js`). It also stamps the `__ptOfficialBase` tag, so
  the Public board is read through that API's `/pt-official` passthrough.

The mod knows every track the game ships: `TRACK_NAMES` maps an id to its name, and `COMMUNITY`
maps a community track's id to the `tracks/community/*.track` file the build serves. The
optimizer and Simulate need that file to run the physics. If the track was never opened in this
browser, they download it from the build's own origin, so a run copied from a leaderboard can be
simulated and optimized on any shipped track, not only the ones played here. A track that ships
no file still stops with the panel's message.

## Running it

The site is static: Render serves `web/` as-is, with a `Content-Type` rule for the `.wasm`
physics module. The API is a separate Worker (`server/index.js`), and the brain store is
`server/brain.js`; both are deployed with `wrangler`. Nothing needs a build step at serve time.
The website's Public board goes through that Worker, so deploy `server/` before using the switch
there — a Worker without the `/pt-official` route answers it with 404.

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

Every desktop archive carries `update.sh` beside the game. It updates that copy in place with
nothing to answer: it reads the newest release from GitHub, downloads the archive for its
platform, checks it is really that archive, and swaps the files, keeping the script itself. The
saved data is untouched, because both apps keep it outside the game folder. `./update.sh` takes
the newest release, `./update.sh v0.6.3-7` a specific tag, and `POLYMOD_REPO=you/fork ./update.sh`
another repo. Close the game first — on Windows a running `PolyTrack.exe` cannot be replaced — and
run the Windows one with Git Bash, since Windows cannot start a `.sh` on its own.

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

The **Brain** tab drives with a stored brain (`Drive`) and loads the fastest finished run the
track's board holds into the Move editor (`Load the best run for this track`), where Simulate and
Submit time it with the game's own physics.

Training stays in the terminal (or Colab): a browser tab cannot check a network over a whole lap
fast enough to be useful, and the page trainer that was tried here never finished a lap, so it
was removed.
