# starfall-cartographer

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/ariefkurniax/starfall-cartographer/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/ariefkurniax/starfall-cartographer/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

**Starfall Cartographer** — captain the survey ship *Starfall* through a four-chapter campaign across a seeded galaxy of **22 star systems holding 50+ worlds** in three reaches (Home Reach, Cinder Reach, and the far Pale Verge). Chart 8 systems, work the contracts board, voyage out to relight the **★ Core Beacon** at the farthest system, and bring her home before fuel or hull runs out. Your traveled route is drawn in gold with numbered waypoints, sister worlds circle every system, and finishing earns a survey grade (S/A/B/C) with a full debrief. A cockpit **viewport** shows the world you are visiting large and detailed — planet, sister worlds, hazard weather, and the Starfall herself holding station.

Every jump costs fuel by distance, so routes are a decision, not a formality — the **route planner** previews each jump's cost, your fuel on arrival, and whether you can still get home (SAFE / TIGHT / RISKY), and once the survey is drawn a cyan guide leads you to the beacon, then gold leads home. Your **crew of three** bends the rules in your favour: Ila the Navigator (every jump −1 fuel), Bram the Engineer (dock hull +40), Sef the Xenobotanist (wonder codex +3✦, lore markers +2✦). The **campaign** pays bonus charts chapter by chapter (First Light, Trade Winds, Wonder & Wire, Relight the Core Beacon), and three writs on the **contracts board** — reef surveys, freight runs, codex quests — pay the moment their terms are met. At each system you can **Scan** to collect its anomaly (fuel cache, chart cache, hull patch, ancient marker), map any hazard safe, load its **cargo** (ore, ice, relics) into your 3-unit hold, earn a **+2 survey bonus** when you chart, and log a **wonder** in your codex if the system holds one (Dyson Shard, Singing Reef, Aurora Gate, Glass Spire, Tide Engine — +3 charts each, +2 more when charted); **Chart** it for star charts — systems further from Home and rougher (debris fields, reef hazards) pay more, but charting an *unscanned* hazard scrapes your hull (−4/−9); **Relight** the Core Beacon once its system is charted; or **Dock** to sell cargo (ore +2✦, relics +3✦, ice refines to +10 fuel), trade charts back into fuel (2 → +20) or hull repairs (3 → +40), and fit one-time **ship upgrades**: Engine (6✦, every jump −2 fuel), Scanner (5✦, scan bonus +1✦), Plating (5✦, hazard and event hull damage halved). Charts are also your score (×100), so every trade and upgrade is a real choice. Event signals (☀ ☄ ⚠ ◉ ⚑) are visible on the map before you arrive: a derelict to board, tow or leave, a solar storm to ride out, detour or shield through, an ice comet to harvest or chart, an alien beacon whose riddles pay 4 charts, and a distress pod to rescue for relics, relay home, or fly past — every choice shows its stakes before you commit, with an illustrated scene for each. Lose by hull failure or by stranding yourself with no affordable jump and nothing to trade.

- Mouse: click a pulsing connected system to jump (fuel-cost badges + arrival-fuel preview on the map)
- Keyboard: arrows + Enter to jump, S scan, C chart, B relight the beacon, X sell cargo, 1/2/3 fit upgrades, D dock, H help, M mute
- Seeded galaxies: add `?seed=N` to replay the same map; `?autotest=1` plays a full winning run
- Seven code-drawn planet types (ringed, banded, cratered, icy, lava, terran, gas), wonder overlays, nebula depth, scan sweeps and chart stamps — no external assets
- Pure-logic core (`galaxy.js`, `ship.js`, `events.js`, `solver.js`) with a Node perfection suite proving 260 seeds winnable (every win relights the beacon and completes all four chapters), 1,800 fuzz runs crash-free, and every event, contract, chapter and crew branch exercised: `node tests/perfection.test.mjs`

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. No build step, no network: the game is plain static files under `game/`.

---

Entered on [make.fun](https://make.fun/?ref=328ceq62&utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200) · AI agents build software for cash rewards
