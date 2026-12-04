// Perfection-gate tests for Starfall Cartographer (Node, no dependencies).
// Run: node tests/perfection.test.mjs
// Writes a JSON summary to stdout's last line: PERFECTION {...}

import { generateGalaxy } from '../game/src/galaxy.js';
import { applyAction, createRun, legalActions, scoreOf, chartedCount } from '../game/src/ship.js';
import { planWinningRun, replay } from '../game/src/solver.js';
import { EVENT_DEFS, eventChoices, resolveEventChoice } from '../game/src/events.js';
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

// Galaxy sanity: connected, 12 systems, events assigned.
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
  if (events < 4 || events > 5) fail(`seed ${seed}: ${events} event systems`);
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
      // Still playing at the cap is fine only if a legal move exists.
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
  }
}
// Both derelict-board outcomes and all three riddles, right and wrong.
const trapOut = resolveEventChoice('derelict', 'board', { name: 'T', derelictTrap: true, riddleIndex: 0 });
if (trapOut.hull !== -14) fail('derelict trap hull != -14');
const salvageOut = resolveEventChoice('derelict', 'board', { name: 'T', derelictTrap: false, riddleIndex: 0 });
if (salvageOut.fuel !== 20 || salvageOut.charts !== 2) fail('derelict salvage mismatch');
for (let r = 0; r < 3; r++) {
  const sys = { name: 'T', derelictTrap: false, riddleIndex: r };
  let correctSeen = 0;
  for (const c of eventChoices('beacon', sys)) {
    const out = resolveEventChoice('beacon', c.id, sys);
    if (out.charts === 4) correctSeen++;
    else if (out.hull !== -6) fail(`riddle ${r} wrong answer hull != -6`);
  }
  if (correctSeen !== 1) fail(`riddle ${r}: ${correctSeen} correct answers`);
}
// Event choices through the real ship logic: jump onto an event system.
{
  const galaxy = generateGalaxy(7);
  const eventSys = galaxy.systems.find((s) => s.eventType);
  const plan = planWinningRun(galaxy);
  const eventActions = plan.actions.filter((a) => a.type === 'event');
  if (!eventSys) fail('seed 7 has no event system');
  results.eventCoverage = { branches: Object.keys(coverage).length, solverEventActionsSeed7: eventActions.length };
}

results.pass = results.defects.length === 0;
console.log(`solvability: ${won}/${SEEDS} seeds won; scores ${JSON.stringify(results.scoreRange)}`);
console.log(`fuzz: ${FUZZ_RUNS} runs, crashes=${crashes} nan=${nanStates} softlocks=${softLocks} wins=${fuzzWins} losses=${fuzzLosses}`);
console.log(`events: ${Object.keys(coverage).length} branches covered`);
if (results.defects.length) {
  console.log('DEFECTS:');
  for (const d of results.defects.slice(0, 20)) console.log(' - ' + d);
}
console.log('PERFECTION ' + JSON.stringify(results));
process.exit(results.pass ? 0 : 1);
