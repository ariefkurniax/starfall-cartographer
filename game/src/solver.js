// The autopilot: plans a winning survey through the real ship rules —
// chart eight systems, buy upgrades when rich, relight the Core Beacon in
// the Pale Verge, then fly home. Used by the solvability proof in Node
// tests, by ?autotest=1 in the browser and to stage the screenshots.

import { HOME_ID } from './galaxy.js';
import {
  CARGO_CAP, GOAL_CHARTED, MAX_FUEL, applyAction, chartedCount, createRun,
  effectiveJumpCost, legalActions,
} from './ship.js';
import { riddleFor } from './events.js';

/**
 * Dijkstra over route fuel costs. `discount` is the total fuel shaved off
 * each leg (Navigator + Engine, floor 3) so planners quote what the ship
 * really pays. Returns { cost, path } from `from` to `to`.
 */
export function shortestPath(galaxy, from, to, discount = 0) {
  const legCost = (cost) => Math.max(3, cost - discount);
  const dist = new Map([[from, 0]]);
  const prev = new Map();
  const open = new Set([from]);
  while (open.size > 0) {
    let u = null;
    let best = Infinity;
    for (const id of open) {
      if (dist.get(id) < best) { best = dist.get(id); u = id; }
    }
    open.delete(u);
    if (u === to) break;
    for (const n of galaxy.adjacency[u] ?? []) {
      const nd = best + legCost(n.cost);
      if (nd < (dist.get(n.to) ?? Infinity)) {
        dist.set(n.to, nd);
        prev.set(n.to, u);
        open.add(n.to);
      }
    }
  }
  if (!dist.has(to)) return { cost: Infinity, path: [] };
  const path = [to];
  let cur = to;
  while (cur !== from) {
    cur = prev.get(cur);
    path.unshift(cur);
  }
  return { cost: dist.get(to), path };
}

function safeEventChoice(state, galaxy) {
  const here = galaxy.systems[state.current];
  if (state.pendingEvent === 'beacon') {
    return `answer-${riddleFor(here).correct}`;
  }
  if (state.pendingEvent === 'derelict') {
    // Towing always nets charts; boarding is a coin flip the autopilot skips.
    return state.fuel >= 4 ? 'tow' : 'leave';
  }
  if (state.pendingEvent === 'storm') {
    if (state.fuel >= 20) return 'detour';
    if (state.fuel >= 4 && state.hull <= 40) return 'shields';
    return state.hull > 30 ? 'ride' : 'shields';
  }
  if (state.pendingEvent === 'comet') {
    // Harvest only when fuel is tight and the hull can spare the shards.
    return state.fuel < 25 && state.hull > 40 ? 'harvest' : 'follow';
  }
  if (state.pendingEvent === 'distress') {
    // Rescue when fuel is comfortable and the hold has room for relics.
    if (state.fuel >= 14 && state.cargo.length < CARGO_CAP) return 'rescue';
    return state.fuel >= 3 ? 'relay' : 'pass';
  }
  return null;
}

/** Fuel the ship could have after trading every chart it holds (2✦ → +20). */
function fuelPotential(state) {
  return Math.min(MAX_FUEL, state.fuel + Math.floor(state.charts / 2) * 20);
}

/**
 * Plan a full winning run. Returns { actions, finalState, won } where actions
 * are plain ship.js actions a driver can replay through the real handlers.
 */
export function planWinningRun(galaxy, maxSteps = 600) {
  let state = createRun(galaxy);
  const actions = [];
  const step = (action) => {
    const next = applyAction(state, galaxy, action);
    if (next === state) return false;
    state = next;
    actions.push(action);
    return true;
  };

  for (let i = 0; i < maxSteps && state.status === 'playing'; i++) {
    if (state.pendingEvent) {
      step({ type: 'event', choice: safeEventChoice(state, galaxy) });
      continue;
    }
    const here = galaxy.systems[state.current];
    // Free gains first: scan reveals an anomaly, charting pays charts.
    if (here.anomaly && !state.scanned[here.id]) { step({ type: 'scan' }); continue; }
    if (here.id !== HOME_ID && !state.charted[here.id]) { step({ type: 'chart' }); continue; }
    // The campaign's final act, whenever the route stands at the beacon.
    if (here.beacon && state.charted[here.id] && !state.beaconLit) { step({ type: 'relight' }); continue; }
    // Upgrades when rich, keeping a fuel-trade reserve of six charts.
    if (!state.upgrades.scanner && state.charts >= 11) { step({ type: 'upgrade', id: 'scanner' }); continue; }
    if (!state.upgrades.engine && state.charts >= 12) { step({ type: 'upgrade', id: 'engine' }); continue; }
    if (!state.upgrades.plating && state.charts >= 15 && state.hull < 75) { step({ type: 'upgrade', id: 'plating' }); continue; }
    // Trade: a full hold sells before it wastes the next deposit, and the
    // homeward leg starts with an empty hold (cargo is worth more sold).
    if (state.cargo.length >= CARGO_CAP) { step({ type: 'sellCargo' }); continue; }
    if (chartedCount(state) >= GOAL_CHARTED && state.cargo.length > 0) { step({ type: 'sellCargo' }); continue; }

    const needMore = chartedCount(state) < GOAL_CHARTED;
    let targetId = HOME_ID;
    if (!needMore && !state.beaconLit) {
      // Survey drawn: the last voyage is out to the Core Beacon.
      targetId = galaxy.beaconId;
    }
    if (needMore) {
      // Nearest uncharted system whose round trip the ship can still afford
      // (counting charts it can trade for fuel on the way).
      let best = null;
      for (const sys of galaxy.systems) {
        if (sys.id === HOME_ID || state.charted[sys.id]) continue;
        const out = shortestPath(galaxy, state.current, sys.id);
        const back = shortestPath(galaxy, sys.id, HOME_ID);
        const affordable = fuelPotential(state) >= out.cost + back.cost;
        const score = out.cost + (affordable ? 0 : 1000);
        if (!best || score < best.score) best = { id: sys.id, score, out };
      }
      targetId = best.id;
    }
    if (targetId === state.current) break;
    const route = shortestPath(galaxy, state.current, targetId);
    const nextHop = route.path[1];
    const hopCost = effectiveJumpCost(state, (galaxy.adjacency[state.current] ?? []).find((n) => n.to === nextHop)?.cost ?? Infinity);
    if (state.fuel < hopCost) {
      // Ice in the hold refines to fuel: sell before spending charts.
      if (state.cargo.length > 0 && step({ type: 'sellCargo' })) continue;
      if (step({ type: 'dockFuel' })) continue;
      // Cannot afford the hop and cannot trade: head home if that is cheaper.
      const home = shortestPath(galaxy, state.current, HOME_ID);
      if (home.path.length > 1 && state.fuel >= effectiveJumpCost(state, (galaxy.adjacency[state.current] ?? []).find((n) => n.to === home.path[1])?.cost ?? Infinity)) {
        step({ type: 'jump', to: home.path[1] });
        continue;
      }
      break;
    }
    if (state.hull <= 25 && step({ type: 'dockHull' })) continue;
    step({ type: 'jump', to: nextHop });
  }
  return { actions, finalState: state, won: state.status === 'win' };
}

/** Replay a plan and report the end state (used by tests to double-check). */
export function replay(galaxy, actions) {
  let state = createRun(galaxy);
  for (const action of actions) state = applyAction(state, galaxy, action);
  return state;
}

/** How many legal moves a state has (fuzz helper). */
export function legalCount(state, galaxy) {
  return legalActions(state, galaxy).length;
}
