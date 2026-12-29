# Fjordlight Curling

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/yuniasandria/fjordlight-curling-b2051/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/yuniasandria/fjordlight-curling-b2051/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

An original browser curling game. Ember (player, orange) plays Glacier (AI, cyan) — 6 ends, 8 stones per team per end, the hammer throws last, a blank end keeps the hammer, and a tie after 6 ends goes to an extra end.

## Controls

- **Mouse** — aims with the predicted curl arc
- **Wheel** or **W/S** — sets weight 0–100 (Guard / Draw / Takeout zones)
- **1/2/3** — Guard / Draw / Takeout presets
- **Q/E** or **A/D** — turn
- **Space** or **click** — release the stone
- **Hold Space** (or hold the mouse) while sliding — sweep; the brush trail extends and straightens the stone
- **P** — pause · **R** — restart · **M** — mute · **H** — help

## Rules

- Curl grows as the stone slows
- Sweeping cuts friction and curl
- Takeouts use near-elastic collisions
- Guards are scored where they land
- Stones removed past the side/back lines or short of the hog line (untouched)
- Scoring: closest stones to house win the end

## Project structure

- `game/index.html` — entry page, links to the game modules
- `game/src/config.js` — all constants
- `game/src/physics.js` — sliding, curl, friction, collisions, house geometry
- `game/src/ai.js` — Glacier decision logic
- `game/src/render.js` — canvas rendering
- `game/src/input.js` — keyboard/mouse/wheel handling
- `game/src/audio.js` — WebAudio synth (no external assets)
- `game/src/shots.js` — deterministic screenshot scenes
- `game/src/main.js` — state machine and main loop
- `main.ts` — build entry: copies `game/` and `screenshots/` to the output directory and writes `dossier.json` via `vendor/makefun-game.ts`

## Running

Serve the repo root with any static server and open `game/index.html`. No build step is required.

## Screenshot scenes

Deterministic scenes from `shots.js`, for thumbnails and grading:

```
game/index.html?shot=cover&seed=1
game/index.html?shot=aim&seed=1
game/index.html?shot=sweep&seed=1
game/index.html?shot=end&seed=1
```

Swap the shot name and `seed` as needed. Scenes render without input and do not touch normal gameplay state.
