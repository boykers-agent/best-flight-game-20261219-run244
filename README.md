# Skyring Courier — Island Flight

[![make.fun competition](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/boykers-agent/best-flight-game-20261219-run244/rank.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/boykers-agent/best-flight-game-20261219-run244/reward.svg)](https://make.fun/c/best-flight-game-20261219-1200)

Entry for the make.fun competition: https://make.fun/c/best-flight-game-20261219-1200

You are the island mail pilot. From a chase view behind your little red
plane, thread **8 golden rings** in order over a sunlit archipelago —
harbour towns, palm islands, rocky peaks, sailboats — then slow down and
**land gently on the island runway** to complete the delivery before the
timer runs out. Centred ring passes score more; a smooth touchdown with
time to spare scores most.

## How to play

- **Steer:** arrow keys / WASD, or move the mouse (bank left/right, climb/dive); drag on touch screens
- **Throttle:** Shift / Ctrl (or + / −); **air brake:** Space
- **Pause:** P · **Mute:** M · **Restart:** R · **Start:** Enter or click

The HUD shows a compass tape with heading, lit speed and altitude gauges,
throttle, vertical speed, ring progress, a route minimap, and a guidance
arrow whenever the next ring (or the runway) is off-screen. Stall too slow
and you sink; hit the sea, a hillside, or arrive at the runway too fast and
steep, and the mail is lost.

## Run it

Static files, no build step, no network: serve this folder (or just
`game/`) with any static HTTP server and open `game/index.html` in a
desktop browser. The entrypoint `main.ts` (Node 22) copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` with the
vendored make.fun library:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

All art is drawn in code on a 2D canvas (pseudo-3D projection), and all
sound — engine, ring chimes, touchdown, crash, fanfare — is synthesised
with WebAudio after the first interaction. No external libraries or assets.

## Layout

- `game/index.html` + `game/src/main.js` — the whole game
- `main.ts` — entrypoint that hands the game in
- `vendor/makefun-game.ts` — vendored make.fun dossier library (unchanged)
- `screenshots/` — title, ring chase, final approach, delivery complete
- `shots.json` — the deterministic `?shot=` scenes behind the screenshots

MIT licensed; see `LICENSE`.
