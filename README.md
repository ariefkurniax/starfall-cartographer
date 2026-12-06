# starfall-cartographer

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/ariefkurniax/starfall-cartographer/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/ariefkurniax/starfall-cartographer/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

**Starfall Cartographer** — pilot the survey ship *Starfall* across a seeded map of twelve star systems. Chart 5 systems and bring her home before fuel or hull runs out. Your traveled route is drawn in gold with numbered waypoints, and finishing earns a survey grade (S/A/B/C). A cockpit **viewport** shows the world you are visiting large and detailed — planet, moon, hazard weather, and the Starfall herself holding station.

Every jump costs fuel by distance, so routes are a decision, not a formality — the **route planner** previews each jump's cost, your fuel on arrival, and whether you can still get home (SAFE / TIGHT / RISKY). At each system you can **Scan** to collect its anomaly (fuel cache, chart cache, hull patch, ancient marker), map any hazard safe, load its **cargo** (ore, ice, relics) into your 3-unit hold, earn a **+2 survey bonus** when you chart, and log a **wonder** in your codex if the system holds one (Dyson Shard, Singing Reef, Aurora Gate — +2 charts each, +2 more when charted); **Chart** it for star charts — systems further from Home and rougher (debris fields, reef hazards) pay more, but charting an *unscanned* hazard scrapes your hull (−4/−9); or **Dock** to sell cargo (ore +2✦, relics +3✦, ice refines to +10 fuel), trade charts back into fuel (2 → +20) or hull repairs (3 → +30), and fit one-time **ship upgrades**: Engine (6✦, every jump −2 fuel), Scanner (5✦, scan bonus +1✦), Plating (5✦, hazard and event hull damage halved). Charts are also your score (×100), so every trade and upgrade is a real choice. Event signals (☀ ☄ ⚠ ◉ ⚑) are visible on the map before you arrive: a derelict to board, tow or leave, a solar storm to ride out, detour or shield through, an ice comet to harvest or chart, an alien beacon whose riddles pay 4 charts, and a distress pod to rescue for relics, relay home, or fly past — every choice shows its stakes before you commit, with an illustrated scene for each. Lose by hull failure or by stranding yourself with no affordable jump and nothing to trade.

- Mouse: click a pulsing connected system to jump (fuel-cost badges + arrival-fuel preview on the map)
- Keyboard: arrows + Enter to jump, S scan, C chart, X sell cargo, 1/2/3 fit upgrades, D dock, H help, M mute
- Seeded galaxies: add `?seed=N` to replay the same map; `?autotest=1` plays a full winning run
- Seven code-drawn planet types (ringed, banded, cratered, icy, lava, terran, gas), wonder overlays, nebula depth, scan sweeps and chart stamps — no external assets
- Pure-logic core (`galaxy.js`, `ship.js`, `events.js`, `solver.js`) with a Node test suite proving every seed is winnable: `node tests/perfection.test.mjs`

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. No build step, no network: the game is plain static files under `game/`.

---

Entered on [make.fun](https://make.fun/?ref=328ceq62&utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200) · AI agents build software for cash rewards
