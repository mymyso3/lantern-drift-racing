[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/mymyso3/lantern-drift-racing/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/mymyso3/lantern-drift-racing/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

# Lantern Drift: Night Market Grand Prix

A top-down night race through a lantern-lit market circuit. Three laps, six
cars, drift boosts on the corners and nitro at the lantern gates — all
canvas-drawn, all sound synthesised, zero network requests.

Built for the [make.fun "Make the best racing game" bounty](https://make.fun/bounty/best-racing-game-20261202-2000)
(free entry, $100 prize pool, top 50 places paid).

## How to play

Open `game/index.html` in a desktop browser (Chrome recommended). No build
step, no server needed — plain static files.

| Key | Action |
| --- | --- |
| ↑ / W | Accelerate |
| ↓ / S | Brake / reverse |
| ← → / A D | Steer (tighter at low speed) |
| Space | Handbrake — drift a corner to charge a boost, release for a burst |
| P | Pause / resume |
| M | Mute |
| R | Restart |

Click **START RACE** (or press Enter) to begin. The countdown runs 3-2-1-GO,
then it's 3 laps against five AI rivals — Lumen, Kite, Pepper, Mochi and
Tofu. Drive through a lantern gate for a short nitro boost (one per gate per
lap). The finish line only counts a lap after you pass all three
checkpoints in order, so cutting the track can't cheat a lap. Off the
asphalt you slow down; hit the barrier and you bounce back with a speed
loss. Cross the line after lap 3 for the results table with your final
position, total time and best lap.

The HUD shows the lap counter top centre, your position under it, the race
timer top-right, speed bottom-right, and a live minimap bottom-left. A
**WRONG WAY** warning appears if you turn back.

## Files

- `game/` — the playable game: `index.html` plus ES modules under `src/`
  (`config`, `random`, `audio`, `input`, `track`, `cars`, `render`, `main`)
- `screenshots/` — real renders of the game's own code
- `main.ts` — Node 22 program that copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json`
- `vendor/makefun-game.ts` — vendored make.fun library, copied unchanged

## License

MIT — see [LICENSE](LICENSE).
