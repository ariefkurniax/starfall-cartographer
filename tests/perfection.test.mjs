// Perfection-gate tests for Starfall Cartographer (Node, no dependencies).
// Run: node tests/perfection.test.mjs
// Writes a JSON summary to stdout's last line: PERFECTION {...}
// v2 coverage: scan bonus + hazard damage branches, comet event, 4 riddles,
// survey grades, hazard/planet-type galaxy sanity.

import { generateGalaxy, hazardOf } from '../game/src/galaxy.js';
import {
  SCAN_CHART_BONUS, applyAction, chartPayout, createRun, gradeForScore,
  hazardDamage, legalActions, scoreOf, chartedCount, starsForScore,
} from '../game/src/ship.js';
import { planWinningRun, replay, shortestPath } from '../game/src/solver.js';
import { EVENT_DEFS, RIDDLES, eventChoices, resolveEventChoice } from '../game/src/events.js';
import { mulberry32 } from '../game/src/random.js';

const results = { defects: [] };
const fail = (msg) => results.defects.push(msg);

// (a) Solvability: solver must win every seed.
const SEEDS = 120;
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

// Galaxy sanity: connected, 12 systems, events + hazards + planet types sane.
const PLANET_TYPES = new Set(['station', 'ringed', 'banded', 'cratered', 'icy', 'lava', 'terran', 'gas']);
for (let seed = 1; seed <= 30; seed++) {
  const g = generateGalaxy(seed);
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
  if (!Array.isArray(g.nebulae) || g.nebulae.length !== 6) fail(`seed ${seed}: nebulae missing`);
  for (const s of g.systems) {
    if (!PLANET_TYPES.has(s.planetType)) fail(`seed ${seed}: bad planetType ${s.planetType}`);
    if (s.id !== 0 && s.hazard !== hazardOf(s.distHome)) fail(`seed ${seed}: hazard mismatch at ${s.name}`);
    if (!(s.chartYield >= 3 && s.chartYield <= 10)) fail(`seed ${seed}: chartYield ${s.chartYield} at ${s.name}`);
    if (!(s.radius >= 17 && s.radius <= 24)) fail(`seed ${seed}: radius ${s.radius} at ${s.name}`);
  }
}

// (b) Fuzz: random legal play must never crash, NaN, or soft-lock.
const FUZZ_RUNS = 800;
let crashes = 0;
let nanStates = 0;
let softLocks = 0;
let fuzzWins = 0;
let fuzzLosses = 0;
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
    }
    if (state.status === 'playing') {
      if (legalActions(state, galaxy).length === 0) { softLocks++; fail(`fuzz seed ${seed}: soft-lock at cap`); }
    } else if (state.status === 'win') fuzzWins++;
    else fuzzLosses++;
  } catch (err) {
    crashes++;
    fail(`fuzz seed ${seed}: crash ${err.message}`);
  }
}
results.fuzz = { runs: FUZZ_RUNS, crashes, nanStates, softLocks, wins: fuzzWins, losses: fuzzLosses };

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

// (d) Scan bonus + hazard branches through real ship logic.
// Find a hazard-2 system reachable on seed 11 and drive there manually.
{
  const galaxy = generateGalaxy(11);
  const hazardSys = galaxy.systems.find((s) => s.hazard === 2);
  if (!hazardSys) fail('seed 11: no hazard-2 system');
  // Manual drive: shortest-path jumps only (resolve events safely, never
  // scan/chart en route) so arrival is genuinely unscanned.
  const driveTo = (targetId) => {
    let s = createRun(galaxy);
    for (let guard = 0; guard < 60 && s.status === 'playing'; guard++) {
      if (s.current === targetId && !s.pendingEvent) return s;
      if (s.pendingEvent) {
        const choices = legalActions(s, galaxy);
        const safe = choices.find((c) => ['leave', 'ignore', 'detour', 'follow'].includes(c.choice)) ?? choices[0];
        s = applyAction(s, galaxy, safe);
        continue;
      }
      const path = shortestPath(galaxy, s.current, targetId).path;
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
    return s;
  };
  const state = driveTo(hazardSys.id);
  const arrived = state.current === hazardSys.id && !state.pendingEvent && !state.scanned[hazardSys.id] && state.status === 'playing';
  if (!arrived) fail(`could not drive unscanned to hazard system on seed 11 (at ${state.current}, status ${state.status})`);
  // Branch 1: chart unscanned → hazard damage, no bonus.
  const unscanned = applyAction(state, galaxy, { type: 'chart' });
  const expectedDamage = hazardDamage(hazardSys.hazard);
  if (unscanned.hull !== state.hull - expectedDamage) fail(`unscanned hazard chart: hull ${unscanned.hull} != ${state.hull - expectedDamage}`);
  if (unscanned.charts !== state.charts + hazardSys.chartYield) fail('unscanned chart payout != base yield');
  if (unscanned.lastFeedback?.damage !== expectedDamage) fail('unscanned chart feedback damage mismatch');
  // Branch 2: scan then chart → bonus paid, zero damage.
  const scannedState = applyAction(state, galaxy, { type: 'scan' });
  const scannedChart = applyAction(scannedState, galaxy, { type: 'chart' });
  if (scannedChart.hull < scannedState.hull) fail('scanned hazard chart still damaged hull');
  if (scannedChart.charts !== scannedState.charts + hazardSys.chartYield + SCAN_CHART_BONUS) fail('scanned chart payout missing bonus');
  if (chartPayout(scannedState, hazardSys) !== hazardSys.chartYield + SCAN_CHART_BONUS) fail('chartPayout bonus mismatch');
  // Branch 3: calm system charted unscanned → no damage.
  const calmSys = galaxy.systems.find((s) => s.id !== 0 && s.hazard === 0);
  const calmState = driveTo(calmSys.id);
  if (calmState.current === calmSys.id && !calmState.scanned[calmSys.id] && !calmState.charted[calmSys.id] && calmState.status === 'playing') {
    const calmChart = applyAction(calmState, galaxy, { type: 'chart' });
    if (calmChart.hull !== calmState.hull) fail('calm unscanned chart damaged hull');
    if (calmChart.charts !== calmState.charts + calmSys.chartYield) fail('calm unscanned chart payout mismatch');
  } else {
    fail('could not drive unscanned to calm system on seed 11');
  }
  results.hazardBranches = { hazardSystem: hazardSys.name, damage: expectedDamage, bonus: SCAN_CHART_BONUS };
}

// (e) Grades + stars thresholds.
{
  const cases = [[6000, 'S', 3], [5200, 'S', 3], [5199, 'A', 2], [4200, 'A', 2], [4199, 'B', 1], [3400, 'B', 1], [3399, 'C', 1], [0, 'C', 1]];
  for (const [score, grade, stars] of cases) {
    if (gradeForScore(score) !== grade) fail(`grade(${score})=${gradeForScore(score)} != ${grade}`);
    if (starsForScore(score) !== stars) fail(`stars(${score})=${starsForScore(score)} != ${stars}`);
  }
  results.grades = { cases: cases.length };
}

results.pass = results.defects.length === 0;
console.log(`solvability: ${won}/${SEEDS} seeds won; scores ${JSON.stringify(results.scoreRange)}`);
console.log(`fuzz: ${FUZZ_RUNS} runs, crashes=${crashes} nan=${nanStates} softlocks=${softLocks} wins=${fuzzWins} losses=${fuzzLosses}`);
console.log(`events: ${Object.keys(coverage).length} branches covered; hazard branches OK=${!results.defects.some((d) => d.includes('hazard') || d.includes('bonus') || d.includes('payout'))}`);
if (results.defects.length) {
  console.log('DEFECTS:');
  for (const d of results.defects.slice(0, 20)) console.log(' - ' + d);
}
console.log('PERFECTION ' + JSON.stringify(results));
process.exit(results.pass ? 0 : 1);
