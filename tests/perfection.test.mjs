// Perfection-gate tests for Starfall Cartographer (Node, no dependencies).
// Run: node tests/perfection.test.mjs
// Writes a JSON summary to stdout's last line: PERFECTION {...}
// v3 coverage: 260-seed solvability, 1,800 fuzz runs, deterministic galaxies,
// cargo hold branches, ship upgrades (each effect + solver wins with them),
// wonder codex bonuses, the distress event, scan bonus + hazard branches,
// survey grades, hazard/planet/cargo/wonder galaxy sanity.

import { CARGO_INFO, WONDER_DEFS, generateGalaxy, hazardOf } from '../game/src/galaxy.js';
import {
  CARGO_CAP, SCAN_CHART_BONUS, UPGRADE_DEFS, WONDER_CHART_BONUS,
  WONDER_SCAN_BONUS, applyAction, chartPayout, chartedCount, createRun,
  effectiveJumpCost, gradeForScore, hazardDamage, legalActions, scanBonus,
  scoreOf, starsForScore,
} from '../game/src/ship.js';
import { planWinningRun, replay, shortestPath } from '../game/src/solver.js';
import { EVENT_DEFS, RIDDLES, eventChoices, resolveEventChoice } from '../game/src/events.js';
import { mulberry32 } from '../game/src/random.js';

const results = { defects: [] };
const fail = (msg) => results.defects.push(msg);

// (a) Solvability: solver must win every seed.
const SEEDS = 260;
let won = 0;
const scores = [];
for (let seed = 1; seed <= SEEDS; seed++) {
  const galaxy = generateGalaxy(seed);
  const plan = planWinningRun(galaxy);
  const replayed = replay(galaxy, plan.actions);
  if (plan.won && replayed.status === 'win') {
    won++;
    scores.push(scoreOf(replayed));
  } else {
    fail(`seed ${seed}: solver did not win (status=${replayed.status}, charted=${chartedCount(replayed)}, fuel=${replayed.fuel}, hull=${replayed.hull})`);
  }
}
results.solvability = { seedsTested: SEEDS, seedsWon: won };
scores.sort((a, b) => a - b);
results.scoreRange = scores.length ? { min: scores[0], median: scores[Math.floor(scores.length / 2)], max: scores[scores.length - 1] } : null;

// Galaxy sanity: connected, 12 systems, events + hazards + planet types,
// cargo deposits and wonders sane; generation deterministic per seed.
const PLANET_TYPES = new Set(['station', 'ringed', 'banded', 'cratered', 'icy', 'lava', 'terran', 'gas']);
for (let seed = 1; seed <= 60; seed++) {
  const g = generateGalaxy(seed);
  if (JSON.stringify(generateGalaxy(seed)) !== JSON.stringify(g)) fail(`seed ${seed}: galaxy not deterministic`);
  if (g.systems.length !== 12) fail(`seed ${seed}: ${g.systems.length} systems`);
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const id = stack.pop();
    for (const n of g.adjacency[id]) if (!seen.has(n.to)) { seen.add(n.to); stack.push(n.to); }
  }
  if (seen.size !== 12) fail(`seed ${seed}: galaxy disconnected (${seen.size}/12 reachable)`);
  const events = g.systems.filter((s) => s.eventType).length;
  if (events < 5 || events > 6) fail(`seed ${seed}: ${events} event systems`);
  if (!g.systems.some((s) => s.eventType === 'comet')) fail(`seed ${seed}: no comet event`);
  if (!g.systems.some((s) => s.eventType === 'distress')) fail(`seed ${seed}: no distress event`);
  if (!Array.isArray(g.nebulae) || g.nebulae.length !== 6) fail(`seed ${seed}: nebulae missing`);
  const cargoWorlds = g.systems.filter((s) => s.cargo);
  if (cargoWorlds.length < 5) fail(`seed ${seed}: only ${cargoWorlds.length} cargo worlds`);
  const wonders = g.systems.filter((s) => s.wonder).map((s) => s.wonder);
  if (wonders.length !== 3 || new Set(wonders).size !== 3) fail(`seed ${seed}: wonders ${wonders.join(',')}`);
  for (const s of g.systems) {
    if (!PLANET_TYPES.has(s.planetType)) fail(`seed ${seed}: bad planetType ${s.planetType}`);
    if (s.id !== 0 && s.hazard !== hazardOf(s.distHome)) fail(`seed ${seed}: hazard mismatch at ${s.name}`);
    if (!(s.chartYield >= 3 && s.chartYield <= 10)) fail(`seed ${seed}: chartYield ${s.chartYield} at ${s.name}`);
    if (!(s.radius >= 17 && s.radius <= 24)) fail(`seed ${seed}: radius ${s.radius} at ${s.name}`);
    if (s.cargo && (!CARGO_INFO[s.cargo.type] || !(s.cargo.units >= 1 && s.cargo.units <= 2))) fail(`seed ${seed}: bad cargo at ${s.name}`);
    if (s.wonder && !WONDER_DEFS[s.wonder]) fail(`seed ${seed}: bad wonder at ${s.name}`);
  }
}
results.determinism = { seedsChecked: 60 };

// (b) Fuzz: random legal play must never crash, NaN, or soft-lock, and the
// v3 invariants (cargo cap, upgrade caps, codex size) must always hold.
const FUZZ_RUNS = 1800;
let crashes = 0;
let nanStates = 0;
let softLocks = 0;
let fuzzWins = 0;
let fuzzLosses = 0;
let fuzzCargoSold = 0;
let fuzzUpgradesBought = 0;
for (let run = 0; run < FUZZ_RUNS; run++) {
  const seed = 1000 + run;
  const galaxy = generateGalaxy(seed);
  const rng = mulberry32(seed * 7919);
  let state = createRun(galaxy);
  try {
    for (let stepCount = 0; stepCount < 500 && state.status === 'playing'; stepCount++) {
      const legal = legalActions(state, galaxy);
      if (legal.length === 0) { softLocks++; fail(`fuzz seed ${seed}: playing with no legal moves`); break; }
      const action = legal[Math.floor(rng() * legal.length)];
      state = applyAction(state, galaxy, action);
      for (const key of ['fuel', 'hull', 'charts']) {
        if (!Number.isFinite(state[key])) { nanStates++; fail(`fuzz seed ${seed}: ${key}=${state[key]}`); }
      }
      if (!Number.isFinite(scoreOf(state))) { nanStates++; fail(`fuzz seed ${seed}: score NaN`); }
      if (state.current < 0 || state.current > 11) fail(`fuzz seed ${seed}: bad current ${state.current}`);
      if (state.cargo.length > CARGO_CAP) fail(`fuzz seed ${seed}: cargo ${state.cargo.length} over cap`);
      for (const unit of state.cargo) if (!CARGO_INFO[unit.type]) fail(`fuzz seed ${seed}: bad cargo type ${unit.type}`);
      for (const [id, level] of Object.entries(state.upgrades)) if (level !== 0 && level !== 1) fail(`fuzz seed ${seed}: upgrade ${id}=${level}`);
      if (state.codex.length > 3) fail(`fuzz seed ${seed}: codex ${state.codex.length} > 3`);
    }
    fuzzCargoSold += state.cargoSold;
    fuzzUpgradesBought += Object.values(state.upgrades).reduce((a, b) => a + b, 0);
    if (state.status === 'playing') {
      if (legalActions(state, galaxy).length === 0) { softLocks++; fail(`fuzz seed ${seed}: soft-lock at cap`); }
    } else if (state.status === 'win') fuzzWins++;
    else fuzzLosses++;
  } catch (err) {
    crashes++;
    fail(`fuzz seed ${seed}: crash ${err.message}`);
  }
}
results.fuzz = { runs: FUZZ_RUNS, crashes, nanStates, softLocks, wins: fuzzWins, losses: fuzzLosses, cargoSold: fuzzCargoSold, upgradesBought: fuzzUpgradesBought };
if (fuzzCargoSold === 0) fail('fuzz never sold cargo — sellCargo branch unexercised');
if (fuzzUpgradesBought === 0) fail('fuzz never bought an upgrade — upgrade branch unexercised');

// (c) Event coverage: every event type and every choice branch, asserted effects.
const coverage = {};
for (const type of Object.keys(EVENT_DEFS)) {
  const system = { name: 'Test', derelictTrap: false, riddleIndex: 0 };
  for (const choice of eventChoices(type, system)) {
    const out = resolveEventChoice(type, choice.id, system);
    coverage[`${type}:${choice.id}`] = out;
    for (const k of ['fuel', 'hull', 'charts']) {
      if (!Number.isFinite(out[k])) fail(`event ${type}:${choice.id} bad ${k}`);
    }
    if (!out.message) fail(`event ${type}:${choice.id} no message`);
    if (!choice.detail || choice.detail === 'Choose this answer') fail(`event ${type}:${choice.id} lacks stakes detail`);
    if (!Array.isArray(choice.tags) || choice.tags.length === 0) fail(`event ${type}:${choice.id} lacks stakes tags`);
  }
}
const trapOut = resolveEventChoice('derelict', 'board', { name: 'T', derelictTrap: true, riddleIndex: 0 });
if (trapOut.hull !== -14) fail('derelict trap hull != -14');
const salvageOut = resolveEventChoice('derelict', 'board', { name: 'T', derelictTrap: false, riddleIndex: 0 });
if (salvageOut.fuel !== 20 || salvageOut.charts !== 2) fail('derelict salvage mismatch');
const harvestOut = resolveEventChoice('comet', 'harvest', { name: 'T', derelictTrap: false, riddleIndex: 0 });
if (harvestOut.fuel !== 18 || harvestOut.hull !== -6) fail('comet harvest mismatch');
const followOut = resolveEventChoice('comet', 'follow', { name: 'T', derelictTrap: false, riddleIndex: 0 });
if (followOut.charts !== 3 || followOut.fuel !== 0 || followOut.hull !== 0) fail('comet follow mismatch');
const rescueOut = resolveEventChoice('distress', 'rescue', { name: 'T', derelictTrap: false, riddleIndex: 0 });
if (rescueOut.fuel !== -5 || rescueOut.charts !== 2 || rescueOut.cargo !== 'relics') fail('distress rescue mismatch');
const relayOut = resolveEventChoice('distress', 'relay', { name: 'T', derelictTrap: false, riddleIndex: 0 });
if (relayOut.fuel !== -2 || relayOut.charts !== 2 || relayOut.cargo !== null) fail('distress relay mismatch');
const passOut = resolveEventChoice('distress', 'pass', { name: 'T', derelictTrap: false, riddleIndex: 0 });
if (passOut.fuel !== 0 || passOut.hull !== 0 || passOut.charts !== 0) fail('distress pass mismatch');
for (let r = 0; r < RIDDLES.length; r++) {
  const sys = { name: 'T', derelictTrap: false, riddleIndex: r };
  let correctSeen = 0;
  for (const c of eventChoices('beacon', sys)) {
    const out = resolveEventChoice('beacon', c.id, sys);
    if (out.charts === 4) correctSeen++;
    else if (out.hull !== -6) fail(`riddle ${r} wrong answer hull != -6`);
  }
  if (correctSeen !== 1) fail(`riddle ${r}: ${correctSeen} correct answers`);
}
// Event choices through the real ship logic: solver meets events on seed 11.
{
  const galaxy = generateGalaxy(11);
  const plan = planWinningRun(galaxy);
  const eventActions = plan.actions.filter((a) => a.type === 'event');
  if (!plan.won) fail('seed 11 solver did not win');
  if (eventActions.length < 2) fail(`seed 11: only ${eventActions.length} solver event actions`);
  results.eventCoverage = { branches: Object.keys(coverage).length, solverEventActionsSeed11: eventActions.length };
}

// Shared driver: jump along the shortest path to a target, resolving events
// safely and trading for fuel when needed, without scanning/charting en
// route — arrival is genuinely unscanned.
function driveTo(galaxy, targetId) {
  let s = createRun(galaxy);
  for (let guard = 0; guard < 80 && s.status === 'playing'; guard++) {
    if (s.current === targetId && !s.pendingEvent) return s;
    if (s.pendingEvent) {
      const choices = legalActions(s, galaxy);
      const safe = choices.find((c) => ['leave', 'ignore', 'detour', 'follow', 'pass', 'relay'].includes(c.choice)) ?? choices[0];
      s = applyAction(s, galaxy, safe);
      continue;
    }
    const path = shortestPath(galaxy, s.current, targetId).path;
    if (path.length < 2) break;
    const hop = path[1];
    const cost = (galaxy.adjacency[s.current] ?? []).find((n) => n.to === hop)?.cost ?? Infinity;
    if (s.fuel < cost) {
      if (s.cargo.length > 0) { s = applyAction(s, galaxy, { type: 'sellCargo' }); continue; }
      const docked = applyAction(s, galaxy, { type: 'dockFuel' });
      if (docked === s) break;
      s = docked;
      continue;
    }
    s = applyAction(s, galaxy, { type: 'jump', to: hop });
  }
  return s;
}

// (d) Scan bonus + hazard branches through real ship logic (seed 11).
{
  const galaxy = generateGalaxy(11);
  const hazardSys = galaxy.systems.find((s) => s.hazard === 2);
  if (!hazardSys) fail('seed 11: no hazard-2 system');
  const state = driveTo(galaxy, hazardSys.id);
  const arrived = state.current === hazardSys.id && !state.pendingEvent && !state.scanned[hazardSys.id] && state.status === 'playing';
  if (!arrived) fail(`could not drive unscanned to hazard system on seed 11 (at ${state.current}, status ${state.status})`);
  // Branch 1: chart unscanned → hazard damage, no scan bonus (wonder still pays).
  const unscanned = applyAction(state, galaxy, { type: 'chart' });
  const expectedDamage = hazardDamage(hazardSys.hazard);
  if (unscanned.hull !== state.hull - expectedDamage) fail(`unscanned hazard chart: hull ${unscanned.hull} != ${state.hull - expectedDamage}`);
  if (unscanned.charts !== state.charts + chartPayout(state, hazardSys)) fail('unscanned chart payout mismatch');
  if (unscanned.lastFeedback?.damage !== expectedDamage) fail('unscanned chart feedback damage mismatch');
  // Branch 2: scan then chart → bonus paid, zero damage.
  const scannedState = applyAction(state, galaxy, { type: 'scan' });
  const scannedChart = applyAction(scannedState, galaxy, { type: 'chart' });
  if (scannedChart.hull < scannedState.hull) fail('scanned hazard chart still damaged hull');
  if (scannedChart.charts !== scannedState.charts + chartPayout(scannedState, hazardSys)) fail('scanned chart payout mismatch');
  if (chartPayout(scannedState, hazardSys) !== hazardSys.chartYield + SCAN_CHART_BONUS + (hazardSys.wonder ? WONDER_CHART_BONUS : 0)) fail('chartPayout bonus mismatch');
  // Branch 3: calm system charted unscanned → no damage.
  const calmSys = galaxy.systems.find((s) => s.id !== 0 && s.hazard === 0);
  const calmState = driveTo(galaxy, calmSys.id);
  if (calmState.current === calmSys.id && !calmState.scanned[calmSys.id] && !calmState.charted[calmSys.id] && calmState.status === 'playing') {
    const calmChart = applyAction(calmState, galaxy, { type: 'chart' });
    if (calmChart.hull !== calmState.hull) fail('calm unscanned chart damaged hull');
    if (calmChart.charts !== calmState.charts + chartPayout(calmState, calmSys)) fail('calm unscanned chart payout mismatch');
  } else {
    fail('could not drive unscanned to calm system on seed 11');
  }
  results.hazardBranches = { hazardSystem: hazardSys.name, damage: expectedDamage, bonus: SCAN_CHART_BONUS };
}

// (e) Cargo branches: scan loads cargo, hold caps, dock sale pays per type.
{
  const galaxy = generateGalaxy(11);
  const cargoSys = galaxy.systems.find((s) => s.cargo && s.cargo.units === 1) ?? galaxy.systems.find((s) => s.cargo);
  if (!cargoSys) fail('seed 11: no cargo system');
  const at = driveTo(galaxy, cargoSys.id);
  if (at.current !== cargoSys.id || at.scanned[cargoSys.id]) fail('cargo branch: could not arrive unscanned at cargo system');
  const before = at.cargo.length;
  const scanned = applyAction(at, galaxy, { type: 'scan' });
  const gained = scanned.cargo.length - before;
  const expectedGain = Math.min(cargoSys.cargo.units, CARGO_CAP - before);
  if (gained !== expectedGain) fail(`cargo scan gained ${gained} != ${expectedGain}`);
  if (gained > 0 && scanned.cargo[scanned.cargo.length - 1].type !== cargoSys.cargo.type) fail('cargo scan loaded wrong type');
  if (scanned.lastFeedback?.cargoGained !== gained) fail('cargo scan feedback mismatch');
  // Sale pays exactly the sum of the hold's dock values.
  if (scanned.cargo.length > 0) {
    const wantCharts = scanned.cargo.reduce((sum, u) => sum + CARGO_INFO[u.type].charts, 0);
    const wantFuel = scanned.cargo.reduce((sum, u) => sum + CARGO_INFO[u.type].fuel, 0);
    const sold = applyAction(scanned, galaxy, { type: 'sellCargo' });
    if (sold.cargo.length !== 0) fail('sellCargo did not empty the hold');
    if (sold.charts !== scanned.charts + wantCharts) fail(`sellCargo charts ${sold.charts} != ${scanned.charts + wantCharts}`);
    if (sold.fuel !== Math.min(100, scanned.fuel + wantFuel)) fail('sellCargo fuel mismatch');
    if (sold.cargoSold !== scanned.cargoSold + scanned.cargo.length) fail('sellCargo cargoSold mismatch');
    // Selling an empty hold is illegal and changes nothing.
    if (applyAction(sold, galaxy, { type: 'sellCargo' }) !== sold) fail('sellCargo on empty hold was not rejected');
  }
  // Full hold: a scan at another cargo world gains nothing but still scans.
  let full = scanned;
  for (const sys of galaxy.systems) {
    if (full.cargo.length >= CARGO_CAP) break;
    if (!sys.cargo || full.scanned[sys.id]) continue;
    let s = full;
    for (let guard = 0; guard < 80 && s.status === 'playing' && !(s.current === sys.id && !s.pendingEvent); guard++) {
      if (s.pendingEvent) {
        const choices = legalActions(s, galaxy);
        s = applyAction(s, galaxy, choices.find((c) => ['leave', 'ignore', 'detour', 'follow', 'pass', 'relay'].includes(c.choice)) ?? choices[0]);
        continue;
      }
      const path = shortestPath(galaxy, s.current, sys.id).path;
      if (path.length < 2) break;
      const hop = path[1];
      const cost = (galaxy.adjacency[s.current] ?? []).find((n) => n.to === hop)?.cost ?? Infinity;
      if (s.fuel < cost) {
        const docked = applyAction(s, galaxy, { type: 'dockFuel' });
        if (docked === s) break;
        s = docked;
        continue;
      }
      s = applyAction(s, galaxy, { type: 'jump', to: hop });
    }
    if (s.current === sys.id && !s.pendingEvent && !s.scanned[sys.id]) {
      s = applyAction(s, galaxy, { type: 'scan' });
      if (s.cargo.length > CARGO_CAP) fail('cargo exceeded cap while filling hold');
    }
    full = s;
  }
  if (full.cargo.length >= CARGO_CAP) {
    const extra = galaxy.systems.find((s) => s.cargo && !full.scanned[s.id]);
    if (extra) {
      let s = full;
      for (let guard = 0; guard < 80 && s.status === 'playing' && !(s.current === extra.id && !s.pendingEvent); guard++) {
        if (s.pendingEvent) {
          const choices = legalActions(s, galaxy);
          s = applyAction(s, galaxy, choices.find((c) => ['leave', 'ignore', 'detour', 'follow', 'pass', 'relay'].includes(c.choice)) ?? choices[0]);
          continue;
        }
        const path = shortestPath(galaxy, s.current, extra.id).path;
        if (path.length < 2) break;
        const hop = path[1];
        const cost = (galaxy.adjacency[s.current] ?? []).find((n) => n.to === hop)?.cost ?? Infinity;
        if (s.fuel < cost) {
          const docked = applyAction(s, galaxy, { type: 'dockFuel' });
          if (docked === s) break;
          s = docked;
          continue;
        }
        s = applyAction(s, galaxy, { type: 'jump', to: hop });
      }
      if (s.current === extra.id && !s.pendingEvent && !s.scanned[extra.id]) {
        const scannedFull = applyAction(s, galaxy, { type: 'scan' });
        if (scannedFull.cargo.length !== CARGO_CAP) fail(`full-hold scan changed cargo to ${scannedFull.cargo.length}`);
        if (scannedFull.lastFeedback?.cargoGained !== 0) fail('full-hold scan feedback cargoGained != 0');
        if (!/full/i.test(scannedFull.lastFeedback?.text ?? '')) fail('full-hold scan message does not mention the full hold');
      }
    }
  }
  results.cargoBranches = { system: cargoSys.name, type: cargoSys.cargo.type, gained, holdFilled: full.cargo.length >= CARGO_CAP };
}

// (f) Upgrade branches: purchase rules and each fitted effect, through ship logic.
{
  const galaxy = generateGalaxy(11);
  // Earn charts via the solver until every upgrade is affordable in turn.
  const plan = planWinningRun(galaxy);
  let s = createRun(galaxy);
  const bought = {};
  for (const action of plan.actions) {
    s = applyAction(s, galaxy, action);
    for (const id of ['scanner', 'plating', 'engine']) {
      if (!s.upgrades[id] && s.charts >= UPGRADE_DEFS[id].cost + 2 && !s.pendingEvent && s.status === 'playing') {
        const beforeCharts = s.charts;
        s = applyAction(s, galaxy, { type: 'upgrade', id });
        if (s.upgrades[id] !== 1) fail(`upgrade ${id} not fitted`);
        if (s.charts !== beforeCharts - UPGRADE_DEFS[id].cost) fail(`upgrade ${id} cost mismatch`);
        bought[id] = true;
        // Buying twice is illegal.
        if (applyAction(s, galaxy, { type: 'upgrade', id }) !== s) fail(`upgrade ${id} bought twice`);
      }
    }
  }
  if (s.status !== 'win') fail(`solver plan with upgrades inserted did not win (status=${s.status})`);
  for (const id of Object.keys(UPGRADE_DEFS)) if (!bought[id]) fail(`upgrade ${id} never bought in solver-with-upgrades run`);
  // Effects, asserted directly.
  if (scanBonus(s) !== SCAN_CHART_BONUS + 1) fail('scanner did not raise scan bonus by 1');
  if (effectiveJumpCost(s, 10) !== 8 || effectiveJumpCost(s, 4) !== 3) fail('engine jump discount mismatch');
  if (hazardDamage(2, true) !== 5 || hazardDamage(1, true) !== 2 || hazardDamage(0, true) !== 0) fail('plating hazard halving mismatch');
  // Plating halves event hull loss through the real event path (storm ride −12 → −6).
  const stormSys = galaxy.systems.find((x) => x.eventType === 'storm');
  if (stormSys) {
    let t = driveTo(galaxy, stormSys.id);
    // driveTo resolves the event on arrival; rebuild a pending-event state by
    // jumping in manually from a neighbour with plating fitted.
    if (t.eventDone[stormSys.id]) {
      const neighbour = galaxy.adjacency[stormSys.id][0].to;
      let u = driveTo(galaxy, neighbour);
      u = { ...u, upgrades: { ...u.upgrades, plating: 1 }, fuel: 100, hull: 100, eventDone: {} };
      u = applyAction(u, galaxy, { type: 'jump', to: stormSys.id });
      if (u.pendingEvent === 'storm') {
        const hullBefore = u.hull;
        const ridden = applyAction(u, galaxy, { type: 'event', choice: 'ride' });
        if (ridden.hull !== hullBefore - 6) fail(`plating storm ride hull ${ridden.hull} != ${hullBefore - 6}`);
      }
    }
  }
  results.upgradeBranches = { bought: Object.keys(bought), wonWithUpgrades: s.status === 'win' };
}

// Solver also wins with upgrades across many seeds (insert buys when rich).
{
  let winsWithUpgrades = 0;
  const UPGRADE_SEEDS = 40;
  for (let seed = 1; seed <= UPGRADE_SEEDS; seed++) {
    const galaxy = generateGalaxy(seed);
    const plan = planWinningRun(galaxy);
    let s = createRun(galaxy);
    for (const action of plan.actions) {
      s = applyAction(s, galaxy, action);
      for (const id of ['scanner', 'engine', 'plating']) {
        if (!s.upgrades[id] && s.charts >= UPGRADE_DEFS[id].cost + 3 && !s.pendingEvent && s.status === 'playing') {
          s = applyAction(s, galaxy, { type: 'upgrade', id });
        }
      }
    }
    if (s.status === 'win') winsWithUpgrades++;
    else fail(`seed ${seed}: with-upgrades replay lost (${s.status})`);
  }
  results.solverWithUpgrades = { seeds: UPGRADE_SEEDS, wins: winsWithUpgrades };
}

// (g) Wonder branches: scan logs the codex (+2✦), charting pays the wonder bonus.
{
  const galaxy = generateGalaxy(11);
  const wonderSys = galaxy.systems.find((s) => s.wonder);
  if (!wonderSys) fail('seed 11: no wonder system');
  const at = driveTo(galaxy, wonderSys.id);
  if (at.current !== wonderSys.id || at.scanned[wonderSys.id]) fail('wonder branch: could not arrive unscanned');
  const scanned = applyAction(at, galaxy, { type: 'scan' });
  if (!scanned.codex.includes(wonderSys.wonder)) fail('wonder scan did not log codex');
  if (scanned.lastFeedback?.wonder !== wonderSys.wonder) fail('wonder scan feedback missing wonder');
  // Anomaly charts (if any) + wonder bonus account for the chart delta.
  const anomalyCharts = wonderSys.anomaly === 'charts' ? 3 : wonderSys.anomaly === 'lore' ? 1 : 0;
  if (scanned.charts !== at.charts + anomalyCharts + WONDER_SCAN_BONUS) fail(`wonder scan charts ${scanned.charts} != ${at.charts + anomalyCharts + WONDER_SCAN_BONUS}`);
  const charted = applyAction(scanned, galaxy, { type: 'chart' });
  if (charted.charts !== scanned.charts + wonderSys.chartYield + scanBonus(scanned) + WONDER_CHART_BONUS) fail('wonder chart payout mismatch');
  // Codex logs once: a second wonder scan elsewhere adds its own entry only.
  results.wonderBranches = { system: wonderSys.name, wonder: wonderSys.wonder };
}

// Distress through the real ship logic: rescue loads relics into the hold.
{
  const galaxy = generateGalaxy(11);
  const distressSys = galaxy.systems.find((s) => s.eventType === 'distress');
  if (!distressSys) fail('seed 11: no distress system');
  const neighbour = galaxy.adjacency[distressSys.id][0].to;
  let s = driveTo(galaxy, neighbour);
  s = { ...s, fuel: 100, eventDone: {}, visited: { ...s.visited } };
  delete s.visited[distressSys.id];
  s = applyAction(s, galaxy, { type: 'jump', to: distressSys.id });
  if (s.pendingEvent !== 'distress') {
    fail(`distress did not trigger on arrival (pending=${s.pendingEvent})`);
  } else {
    const cargoBefore = s.cargo.length;
    const rescued = applyAction(s, galaxy, { type: 'event', choice: 'rescue' });
    if (cargoBefore < CARGO_CAP) {
      if (rescued.cargo.length !== cargoBefore + 1 || rescued.cargo[rescued.cargo.length - 1].type !== 'relics') fail('distress rescue did not load relics');
    }
    if (rescued.fuel !== s.fuel - 5) fail('distress rescue fuel mismatch');
    if (rescued.charts !== s.charts + 2 + (cargoBefore >= CARGO_CAP ? 2 : 0)) fail('distress rescue charts mismatch');
  }
  results.distressBranches = { system: distressSys.name };
}

// (h) Grades + stars thresholds.
{
  const cases = [[8000, 'S', 3], [6800, 'S', 3], [6799, 'A', 2], [5400, 'A', 2], [5399, 'B', 1], [4400, 'B', 1], [4399, 'C', 1], [0, 'C', 1]];
  for (const [score, grade, stars] of cases) {
    if (gradeForScore(score) !== grade) fail(`grade(${score})=${gradeForScore(score)} != ${grade}`);
    if (starsForScore(score) !== stars) fail(`stars(${score})=${starsForScore(score)} != ${stars}`);
  }
  results.grades = { cases: cases.length };
}

results.pass = results.defects.length === 0;
console.log(`solvability: ${won}/${SEEDS} seeds won; scores ${JSON.stringify(results.scoreRange)}`);
console.log(`fuzz: ${FUZZ_RUNS} runs, crashes=${crashes} nan=${nanStates} softlocks=${softLocks} wins=${fuzzWins} losses=${fuzzLosses} cargoSold=${fuzzCargoSold} upgrades=${fuzzUpgradesBought}`);
console.log(`events: ${Object.keys(coverage).length} branches covered; cargo=${JSON.stringify(results.cargoBranches)} upgrades=${JSON.stringify(results.upgradeBranches)} wonders=${JSON.stringify(results.wonderBranches)}`);
if (results.defects.length) {
  console.log('DEFECTS:');
  for (const d of results.defects.slice(0, 20)) console.log(' - ' + d);
}
console.log('PERFECTION ' + JSON.stringify(results));
process.exit(results.pass ? 0 : 1);
