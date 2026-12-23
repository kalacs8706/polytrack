# PolyMod

An overlay mod for [PolyTrack](https://app-polytrack.kodub.com) 0.6.3, the self-hosted API it
talks to, a browser extension that runs it on the official game page, and tooling that learns to
drive the car.

`mod5.js` is the whole overlay — camera, replays, ghost cars, HUD, graphics, cheat settings and
slow motion, leaderboard tools, a move editor, an input optimizer and an AI driver that learns a
racing line and can be trained in the game.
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
| `tools/ptphysics/` | The AI driver (`brain.mjs`), a headless physics host that drives the game's own simulation worker from Node, the worker patcher, and the driver test. |
| `tas/` | The TAS optimizer (`polytrack_tas.py`) and its captured pack/run files (not committed). |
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

## Off-screen culling, part batching and idle shadows

PolyTrack turns three.js frustum culling off on its track parts (each is a static `InstancedMesh`), on
the car and on other scene meshes, so every part is drawn every frame, also the ones behind the
camera. The **Graphics** tab has three switches, all on by default, and none of them changes the
picture:

- **Cull off-screen** turns culling back on. A mesh is hidden only while its bounding sphere is
  fully outside the camera view, and a shadow caster stays while it is inside the shadow camera
  (inside any cascade when the game uses cascaded track shadows).
  Instanced track parts are tested as a whole first: a part fully outside the view is hidden at
  once, a part fully in view is left alone, and only a part that crosses the screen edge tests its
  instances one by one (with cached world spheres) and packs the visible ones to the front of the
  instance buffer. Turning the switch off restores every instance count and buffer.
- **Batch track parts** copies the static track parts into a few plain meshes: the vertices of
  every instance go into one world-space buffer per material setup (the fill parts and the dark
  ground shadows), split into a few spatial chunks whose bounding spheres the culling above tests.
  A race track takes a handful of draws instead of about 90, with the same triangles, vertex
  colours and materials. The game's own part meshes stay untouched (same counts, buffers and
  raycasts) and are hidden; the baked meshes take their place and ignore raycasts. The switch off
  removes the baked meshes and shows the originals again. A track with more vertices than the
  memory cap is not baked; the mod remembers that until the parts change, so a very big community
  track does not cost extra work every frame. Batching pauses while Wireframe is on, because line
  drawing of the big baked meshes is slow; Wireframe also skips the sky shader, so the sky stays as
  it is.
- **Skip idle shadows** sets the renderer's automatic shadow update off and queues one shadow map
  update only when a shadow-casting light or mesh changes (world matrix, instance count, geometry
  or visibility), or the scene or shadow settings change. While the car and the light stand still
  the same shadow map is reused; as soon as the car, the camera or the light moves, the map is
  redrawn, so the shadows follow.

The **Render distance** slider in the **Graphics** tab lowers the view distance from the game's own
10000 down to 500. The render camera's far plane and the fog end move together, so the last drawn
surface fades into the colour the sky shader paints just below the horizon; the sky dome writes
`z = 0` and is never clipped. The shadow cameras keep their own range, and the culling pass tests
the same far plane, so parts beyond the distance cost no draws. At 10000 everything is as before.

The Debug tab shows the **Culling** and **Batching** rows (for example `13 meshes hidden · 1104 / 2174
instances drawn` and `88 parts → 2 draws`), and Copy diagnostics includes all three settings and the render distance.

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
- `node build_brain.cjs` — refreshes the AI driver hook in `web/simulation_worker.bundle.js` in
  place, for when only that part changed. It replaces an older driver block and is idempotent.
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

## Training the AI driver

The **Brain** tab trains the driver in the game itself — in the desktop app, the website or the
Android app — with no terminal, Node or Python on the machine. The driver is a line follower:
it learns a racing line and speed profile from a finished run, then steers toward a point ahead
on that line and holds the speed the run had there. Five controller settings (look-ahead,
speed factor, steering deadband, braking margin, steering hold) are tuned by a small evolution
search. Every candidate drives a whole lap in the game's own physics worker through its fast
Verify path, so every measurement is frame-exact.

1. Open the game, start any race once so its physics worker exists, and open the **Brain** tab.
2. Pick the track and press **Train**. With no stored driver, it takes the fastest finished run
   on the selected board for that track (or the best saved replay on this machine), replays it
   once to learn the line, then starts tuning. `Train from the seed run again` rebuilds the line
   from the current seed run instead of continuing the stored driver.
3. Training runs until **Stop training** is pressed, and stores the driver after every batch.
4. **Drive** hands your car to the stored driver. The chip at the bottom shows its frame, its
   progress along the line and the keys it is pressing; `Stop` disarms it.

Every finished run faster than the previous best is saved as a replay with the driver, in the
brain store (`server/brain.js`, `GET/PUT /v1/brain`) and in a copy on this machine. The
**Progress** list shows each one with its time, generation and run count; the ▶ button replays
it on its track in the game. The **Brain** tab also loads the fastest finished run the track's
board holds into the Move editor (`Load the best run for this track`), where Simulate and Submit
time it with the game's own physics.

The worker side is `tools/ptphysics/brain.mjs` inlined by `tools/ptphysics/patch_brain.cjs`
(`node build_brain.cjs` refreshes `web/`, and `rebuild_polymod.cjs` applies it on a full
rebuild). `node tools/ptphysics/driver-test.mjs` checks the driver on a small synthetic car.
