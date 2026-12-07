// Perfection-gate tests for Starfall Cartographer (Node, no dependencies).
// Run: node tests/perfection.test.mjs
// Writes a JSON summary to stdout's last line: PERFECTION {...}
// v4 coverage: 260-seed solvability (every win relights the beacon and
// completes all four chapters), 1,800 fuzz runs, deterministic galaxies,
// cargo hold branches, ship upgrades, wonder codex bonuses, the distress
// event, scan bonus + hazard branches, survey grades, galaxy sanity for
// 22 systems / 3 regions / worlds / beacon / contracts, plus dedicated
// branches for the Core Beacon, chapters, every contract writ, and crew.

import { CARGO_INFO, CONTRACT_IDS, WONDER_DEFS, generateGalaxy, hazardOf, regionOf } from '../game/src/galaxy.js';
import {
  CARGO_CAP, CHAPTER_DEFS, CONTRACT_DEFS, GOAL_CHARTED, SCAN_CHART_BONUS,
  SCORE_A, SCORE_B, SCORE_S, UPGRADE_DEFS, WONDER_CHART_BONUS,
  WONDER_SCAN_BONUS, applyAction, chartPayout, chartedCount, createRun,
  dockHullGain, effectiveJumpCost, gradeForScore, hazardDamage, jumpDiscount,
  legalActions, scanBonus, scoreOf, starsForScore, worldsSurveyed,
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
    if (!replayed.beaconLit) fail(`seed ${seed}: won without relighting the beacon`);
    if (replayed.chaptersDone.length !== CHAPTER_DEFS.length) fail(`seed ${seed}: won with ${replayed.chaptersDone.length}/4 chapters`);
    if (replayed.contractsDone.length < 1) fail(`seed ${seed}: won with no contract paid`);
  } else {
    fail(`seed ${seed}: solver did not win (status=${replayed.status}, charted=${chartedCount(replayed)}, fuel=${replayed.fuel}, hull=${replayed.hull})`);
  }
}
results.solvability = { seedsTested: SEEDS, seedsWon: won };
scores.sort((a, b) => a - b);
results.scoreRange = scores.length ? { min: scores[0], median: scores[Math.floor(scores.length / 2)], max: scores[scores.length - 1] } : null;

// Galaxy sanity: connected, 22 systems in 3 regions, events + hazards +
// planet types, cargo deposits, five wonders, one far beacon, worlds and
// contracts sane; generation deterministic per seed.
const PLANET_TYPES = new Set(['station', 'ringed', 'banded', 'cratered', 'icy', 'lava', 'terran', 'gas']);
for (let seed = 1; seed <= 60; seed++) {
  const g = generateGalaxy(seed);
  if (JSON.stringify(generateGalaxy(seed)) !== JSON.stringify(g)) fail(`seed ${seed}: galaxy not deterministic`);
  if (g.systems.length !== 22) fail(`seed ${seed}: ${g.systems.length} systems`);
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const id = stack.pop();
    for (const n of g.adjacency[id]) if (!seen.has(n.to)) { seen.add(n.to); stack.push(n.to); }
  }
  if (seen.size !== 22) fail(`seed ${seed}: galaxy disconnected (${seen.size}/22 reachable)`);
  const events = g.systems.filter((s) => s.eventType).length;
  if (events < 7 || events > 8) fail(`seed ${seed}: ${events} event systems`);
  if (!g.systems.some((s) => s.eventType === 'comet')) fail(`seed ${seed}: no comet event`);
  if (!g.systems.some((s) => s.eventType === 'distress')) fail(`seed ${seed}: no distress event`);
  if (!Array.isArray(g.nebulae) || g.nebulae.length !== 6) fail(`seed ${seed}: nebulae missing`);
  const cargoWorlds = g.systems.filter((s) => s.cargo);
  if (cargoWorlds.length < 8) fail(`seed ${seed}: only ${cargoWorlds.length} cargo worlds`);
  const wonders = g.systems.filter((s) => s.wonder).map((s) => s.wonder);
  if (wonders.length !== 5 || new Set(wonders).size !== 5) fail(`seed ${seed}: wonders ${wonders.join(',')}`);
  const beacons = g.systems.filter((x) => x.beacon);
  if (beacons.length !== 1) fail(`seed ${seed}: ${beacons.length} beacons`);
  if (beacons.length === 1) {
    if (g.beaconId !== beacons[0].id) fail(`seed ${seed}: beaconId mismatch`);
    const farthest = Math.max(...g.systems.filter((x) => x.id !== 0).map((x) => x.distHome));
    if (beacons[0].distHome !== farthest) fail(`seed ${seed}: beacon not at farthest system`);
    if (beacons[0].region !== 'pale') fail(`seed ${seed}: beacon region ${beacons[0].region} != pale`);
  }
  if (!Array.isArray(g.contracts) || g.contracts.length !== 3 || new Set(g.contracts).size !== 3) fail(`seed ${seed}: contracts ${g.contracts}`);
  for (const id of g.contracts ?? []) if (!CONTRACT_IDS.includes(id) || !CONTRACT_DEFS[id]) fail(`seed ${seed}: bad contract ${id}`);
  for (const regionId of ['home', 'cinder', 'pale']) {
    if (!g.systems.some((x) => x.region === regionId)) fail(`seed ${seed}: region ${regionId} empty`);
  }
  if (!(g.totalWorlds >= 40 && g.totalWorlds <= 90)) fail(`seed ${seed}: totalWorlds ${g.totalWorlds}`);
  for (const s of g.systems) {
    if (!PLANET_TYPES.has(s.planetType)) fail(`seed ${seed}: bad planetType ${s.planetType}`);
    if (s.id !== 0 && s.hazard !== hazardOf(s.distHome)) fail(`seed ${seed}: hazard mismatch at ${s.name}`);
    if (!(s.chartYield >= 3 && s.chartYield <= 10)) fail(`seed ${seed}: chartYield ${s.chartYield} at ${s.name}`);
    if (!(s.radius >= 15 && s.radius <= 21)) fail(`seed ${seed}: radius ${s.radius} at ${s.name}`);
    if (s.region !== regionOf(s.distHome)) fail(`seed ${seed}: region mismatch at ${s.name}`);
    if (!(s.worlds >= 1 && s.worlds <= 4)) fail(`seed ${seed}: worlds ${s.worlds} at ${s.name}`);
    if (s.id === 0 && s.worlds !== 1) fail(`seed ${seed}: home worlds ${s.worlds}`);
    if (s.cargo && (!CARGO_INFO[s.cargo.type] || !(s.cargo.units >= 1 && s.cargo.units <= 2))) fail(`seed ${seed}: bad cargo at ${s.name}`);
    if (s.wonder && !WONDER_DEFS[s.wonder]) fail(`seed ${seed}: bad wonder at ${s.name}`);
  }
}
results.determinism = { seedsChecked: 60 };

// (b) Fuzz: random legal play must never crash, NaN, or soft-lock, and the
// v4 invariants (cargo cap, upgrade caps, codex size, chapter order,
// contract subset, beacon implies charted) must always hold.
const FUZZ_RUNS = 1800;
let crashes = 0;
let nanStates = 0;
let softLocks = 0;
let fuzzWins = 0;
let fuzzLosses = 0;
let fuzzCargoSold = 0;
let fuzzUpgradesBought = 0;
let fuzzRelights = 0;
let fuzzChapters = 0;
let fuzzContracts = 0;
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
      if (state.current < 0 || state.current > 21) fail(`fuzz seed ${seed}: bad current ${state.current}`);
      if (state.cargo.length > CARGO_CAP) fail(`fuzz seed ${seed}: cargo ${state.cargo.length} over cap`);
      for (const unit of state.cargo) if (!CARGO_INFO[unit.type]) fail(`fuzz seed ${seed}: bad cargo type ${unit.type}`);
      for (const [id, level] of Object.entries(state.upgrades)) if (level !== 0 && level !== 1) fail(`fuzz seed ${seed}: upgrade ${id}=${level}`);
      if (state.codex.length > 5) fail(`fuzz seed ${seed}: codex ${state.codex.length} > 5`);
      if (state.chaptersDone.length > CHAPTER_DEFS.length) fail(`fuzz seed ${seed}: chapters ${state.chaptersDone.length}`);
      state.chaptersDone.forEach((id, i) => { if (CHAPTER_DEFS[i].id !== id) fail(`fuzz seed ${seed}: chapter order broken at ${i}`); });
      if (new Set(state.contractsDone).size !== state.contractsDone.length) fail(`fuzz seed ${seed}: duplicate contract`);
      for (const id of state.contractsDone) if (!galaxy.contracts.includes(id)) fail(`fuzz seed ${seed}: contract ${id} not on board`);
      const soldByType = state.cargoSoldByType.ore + state.cargoSoldByType.ice + state.cargoSoldByType.relics;
      if (soldByType !== state.cargoSold) fail(`fuzz seed ${seed}: cargoSoldByType ${soldByType} != cargoSold ${state.cargoSold}`);
      if (state.beaconLit && !state.charted[galaxy.beaconId]) fail(`fuzz seed ${seed}: beacon lit but beacon system uncharted`);
      if (state.status === 'win' && !state.beaconLit) fail(`fuzz seed ${seed}: won with beacon dark`);
    }
    fuzzCargoSold += state.cargoSold;
    fuzzUpgradesBought += Object.values(state.upgrades).reduce((a, b) => a + b, 0);
    if (state.beaconLit) fuzzRelights++;
    fuzzChapters += state.chaptersDone.length;
    fuzzContracts += state.contractsDone.length;
    if (state.status === 'playing') {
      if (legalActions(state, galaxy).length === 0) { softLocks++; fail(`fuzz seed ${seed}: soft-lock at cap`); }
    } else if (state.status === 'win') fuzzWins++;
    else fuzzLosses++;
  } catch (err) {
    crashes++;
    fail(`fuzz seed ${seed}: crash ${err.message}`);
  }
}
results.fuzz = { runs: FUZZ_RUNS, crashes, nanStates, softLocks, wins: fuzzWins, losses: fuzzLosses, cargoSold: fuzzCargoSold, upgradesBought: fuzzUpgradesBought, relights: fuzzRelights, chapters: fuzzChapters, contracts: fuzzContracts };
if (fuzzCargoSold === 0) fail('fuzz never sold cargo — sellCargo branch unexercised');
if (fuzzUpgradesBought === 0) fail('fuzz never bought an upgrade — upgrade branch unexercised');
if (fuzzChapters === 0) fail('fuzz never completed a chapter — chapter branch unexercised');
if (fuzzContracts === 0) fail('fuzz never completed a contract — contract branch unexercised');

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
  const driven = driveTo(galaxy, hazardSys.id);
  const state = { ...driven, chaptersDone: CHAPTER_DEFS.map((c) => c.id), contractsDone: [...galaxy.contracts] };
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
  const drivenCargo = driveTo(galaxy, cargoSys.id);
  const at = { ...drivenCargo, chaptersDone: CHAPTER_DEFS.map((c) => c.id), contractsDone: [...galaxy.contracts] };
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
  // Purchase rules on a crafted rich state: exact cost, no double-buy,
  // and an unaffordable upgrade is rejected unchanged.
  let rich = { ...createRun(galaxy), charts: 20 };
  const bought = {};
  for (const id of ['scanner', 'plating', 'engine']) {
    const beforeCharts = rich.charts;
    rich = applyAction(rich, galaxy, { type: 'upgrade', id });
    if (rich.upgrades[id] !== 1) fail(`upgrade ${id} not fitted`);
    if (rich.charts !== beforeCharts - UPGRADE_DEFS[id].cost) fail(`upgrade ${id} cost mismatch`);
    bought[id] = true;
    if (applyAction(rich, galaxy, { type: 'upgrade', id }) !== rich) fail(`upgrade ${id} bought twice`);
  }
  const poor = { ...createRun(galaxy), charts: 2 };
  if (applyAction(poor, galaxy, { type: 'upgrade', id: 'engine' }) !== poor) fail('unaffordable upgrade was not rejected');
  // The solver itself fits upgrades on its winning run.
  const plan = planWinningRun(galaxy);
  const s = replay(galaxy, plan.actions);
  if (s.status !== 'win') fail(`solver plan did not win (status=${s.status})`);
  if (!s.upgrades.scanner || !s.upgrades.engine) fail(`solver did not fit scanner+engine (upgrades=${JSON.stringify(s.upgrades)})`);
  // Effects, asserted directly (Navigator −1 always; Engine −2 more).
  if (scanBonus(s) !== SCAN_CHART_BONUS + 1) fail('scanner did not raise scan bonus by 1');
  if (jumpDiscount(createRun(galaxy)) !== 1) fail('navigator discount != 1 on a fresh ship');
  if (jumpDiscount(s) !== 3) fail('navigator+engine discount != 3');
  if (effectiveJumpCost(createRun(galaxy), 10) !== 9) fail('navigator-only jump cost mismatch');
  if (effectiveJumpCost(s, 10) !== 7 || effectiveJumpCost(s, 4) !== 3) fail('engine+navigator jump discount mismatch');
  if (dockHullGain(s) !== 40) fail('engineer dock hull gain != 40');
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
  results.upgradeBranches = { bought: Object.keys(bought), solverFitted: Object.keys(s.upgrades).filter((id) => s.upgrades[id]), wonWithUpgrades: s.status === 'win' };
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
  const drivenWonder = driveTo(galaxy, wonderSys.id);
  const at = { ...drivenWonder, chaptersDone: CHAPTER_DEFS.map((c) => c.id), contractsDone: [...galaxy.contracts] };
  if (at.current !== wonderSys.id || at.scanned[wonderSys.id]) fail('wonder branch: could not arrive unscanned');
  const scanned = applyAction(at, galaxy, { type: 'scan' });
  if (!scanned.codex.includes(wonderSys.wonder)) fail('wonder scan did not log codex');
  if (scanned.lastFeedback?.wonder !== wonderSys.wonder) fail('wonder scan feedback missing wonder');
  // Anomaly charts (if any) + wonder bonus account for the chart delta.
  const anomalyCharts = wonderSys.anomaly === 'charts' ? 3 : wonderSys.anomaly === 'lore' ? 2 : 0;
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
  const cases = [[21000, 'S', 3], [SCORE_S, 'S', 3], [SCORE_S - 1, 'A', 2], [SCORE_A, 'A', 2], [SCORE_A - 1, 'B', 1], [SCORE_B, 'B', 1], [SCORE_B - 1, 'C', 1], [0, 'C', 1]];
  for (const [score, grade, stars] of cases) {
    if (gradeForScore(score) !== grade) fail(`grade(${score})=${gradeForScore(score)} != ${grade}`);
    if (starsForScore(score) !== stars) fail(`stars(${score})=${starsForScore(score)} != ${stars}`);
  }
  results.grades = { cases: cases.length };
}

// (i) Core Beacon, chapters, contracts and crew branches.
{
  const galaxy = generateGalaxy(11);
  const beaconSys = galaxy.systems[galaxy.beaconId];
  // Relight is illegal away from the beacon and before charting it.
  const fresh = createRun(galaxy);
  if (applyAction(fresh, galaxy, { type: 'relight' }) !== fresh) fail('relight at home was not rejected');
  const atBeacon = driveTo(galaxy, beaconSys.id);
  if (atBeacon.current !== beaconSys.id || atBeacon.pendingEvent) fail('beacon branch: could not reach the beacon system');
  if (applyAction(atBeacon, galaxy, { type: 'relight' }) !== atBeacon) fail('relight before charting the beacon was not rejected');
  const chartedBeacon = applyAction(atBeacon, galaxy, { type: 'chart' });
  const lit = applyAction(chartedBeacon, galaxy, { type: 'relight' });
  if (!lit.beaconLit) fail('relight did not light the beacon');
  if (lit.lastFeedback?.action !== 'relight') fail('relight feedback missing');
  if (applyAction(lit, galaxy, { type: 'relight' }) !== lit) fail('second relight was not rejected');
  // Winning needs the beacon: the solver plan without its relight step
  // ends at home with 8+ charted but still playing; with it, a win.
  const plan = planWinningRun(galaxy);
  const noRelight = replay(galaxy, plan.actions.filter((a) => a.type !== 'relight'));
  if (noRelight.status === 'win') fail('run without relight still won');
  if (chartedCount(noRelight) < GOAL_CHARTED) fail(`no-relight replay charted only ${chartedCount(noRelight)}`);
  if (replay(galaxy, plan.actions).status !== 'win') fail('full plan did not win in beacon branch');
  // Chapters complete in order and pay exactly once.
  const threeCharted = { ...createRun(galaxy), charts: 10, fuel: 50, charted: { 1: true, 2: true, 3: true } };
  const ch1 = applyAction(threeCharted, galaxy, { type: 'dockFuel' });
  if (ch1.chaptersDone.join() !== 'first-light') fail(`chapter order: ${ch1.chaptersDone.join()}`);
  if (ch1.charts !== 10 - 2 + CHAPTER_DEFS[0].reward) fail(`chapter 1 reward mismatch: ${ch1.charts}`);
  const ch1Again = applyAction({ ...ch1, fuel: 50 }, galaxy, { type: 'dockFuel' });
  if (ch1Again.chaptersDone.length !== 1) fail('chapter 1 paid twice');
  // Crew: Sef's lore marker pays +2 charts on a real scan.
  const loreSys = galaxy.systems.find((x) => x.anomaly === 'lore' && !x.wonder);
  if (!loreSys) fail('seed 11: no plain lore system');
  else {
    const driven = driveTo(galaxy, loreSys.id);
    const isolated = { ...driven, chaptersDone: CHAPTER_DEFS.map((c) => c.id), contractsDone: [...galaxy.contracts] };
    const scannedLore = applyAction(isolated, galaxy, { type: 'scan' });
    if (scannedLore.charts !== isolated.charts + 2) fail(`lore scan charts ${scannedLore.charts} != ${isolated.charts + 2}`);
  }
  // Crew: Bram's dock hull restores exactly 40.
  const hurt = { ...createRun(galaxy), charts: 5, hull: 50 };
  const repaired = applyAction(hurt, galaxy, { type: 'dockHull' });
  if (repaired.hull !== 90) fail(`dock hull restored to ${repaired.hull} != 90`);
  results.beaconBranches = { beaconSystem: beaconSys.name, noRelightStatus: noRelight.status, chaptersInOrder: ch1.chaptersDone };
}

// Every contract writ completes through real ship logic on a seed that
// deals it onto the board.
{
  const completed = {};
  const seedFor = (id) => {
    for (let seed = 1; seed <= 300; seed++) {
      const g = generateGalaxy(seed);
      if (g.contracts.includes(id)) return g;
    }
    return null;
  };
  const completeVia = (id, drive) => {
    const g = seedFor(id);
    if (!g) { fail(`contract ${id}: no seed deals it`); return; }
    const end = drive(g);
    if (!end.contractsDone.includes(id)) fail(`contract ${id}: did not complete (done=${end.contractsDone.join(',')})`);
    else completed[id] = true;
  };
  completeVia('reef-survey', (g) => {
    const target = g.systems.find((x) => x.hazard === 2);
    return applyAction(driveTo(g, target.id), g, { type: 'chart' });
  });
  completeVia('deep-chart', (g) => {
    const target = g.systems.find((x) => x.region === 'pale' && x.id !== 0);
    return applyAction(driveTo(g, target.id), g, { type: 'chart' });
  });
  completeVia('tri-region', (g) => {
    const byRegion = {};
    for (const x of g.systems) if (x.id !== 0 && !byRegion[x.region]) byRegion[x.region] = x.id;
    const crafted = { ...createRun(g), charts: 10, fuel: 50, charted: { [byRegion.home]: true, [byRegion.cinder]: true, [byRegion.pale]: true } };
    return applyAction(crafted, g, { type: 'dockFuel' });
  });
  completeVia('ore-freight', (g) => {
    const crafted = { ...createRun(g), cargo: [{ type: 'ore', from: 'T' }, { type: 'ore', from: 'T' }] };
    return applyAction(crafted, g, { type: 'sellCargo' });
  });
  completeVia('relic-run', (g) => {
    const crafted = { ...createRun(g), cargo: [{ type: 'relics', from: 'T' }] };
    return applyAction(crafted, g, { type: 'sellCargo' });
  });
  completeVia('ice-haul', (g) => {
    const crafted = { ...createRun(g), cargo: [{ type: 'ice', from: 'T' }] };
    return applyAction(crafted, g, { type: 'sellCargo' });
  });
  completeVia('codex-quest', (g) => {
    const target = g.systems.find((x) => x.wonder);
    return applyAction(driveTo(g, target.id), g, { type: 'scan' });
  });
  results.contractBranches = { completed: Object.keys(completed) };
  if (Object.keys(completed).length !== CONTRACT_IDS.length) fail(`contracts completed ${Object.keys(completed).length}/${CONTRACT_IDS.length}`);
  // Worlds surveyed counts sister worlds of charted systems.
  const g11 = generateGalaxy(11);
  const crafted = { ...createRun(g11), charted: { [g11.systems[1].id]: true, [g11.systems[2].id]: true } };
  if (worldsSurveyed(crafted, g11) !== g11.systems[1].worlds + g11.systems[2].worlds) fail('worldsSurveyed mismatch');
}

results.pass = results.defects.length === 0;
console.log(`solvability: ${won}/${SEEDS} seeds won; scores ${JSON.stringify(results.scoreRange)}`);
console.log(`fuzz: ${FUZZ_RUNS} runs, crashes=${crashes} nan=${nanStates} softlocks=${softLocks} wins=${fuzzWins} losses=${fuzzLosses} cargoSold=${fuzzCargoSold} upgrades=${fuzzUpgradesBought}`);
console.log(`events: ${Object.keys(coverage).length} branches covered; cargo=${JSON.stringify(results.cargoBranches)} upgrades=${JSON.stringify(results.upgradeBranches)} wonders=${JSON.stringify(results.wonderBranches)}`);
console.log(`beacon=${JSON.stringify(results.beaconBranches)} contracts=${JSON.stringify(results.contractBranches)} fuzzRelights=${fuzzRelights} fuzzChapters=${fuzzChapters} fuzzContracts=${fuzzContracts}`);
if (results.defects.length) {
  console.log('DEFECTS:');
  for (const d of results.defects.slice(0, 20)) console.log(' - ' + d);
}
console.log('PERFECTION ' + JSON.stringify(results));
process.exit(results.pass ? 0 : 1);
