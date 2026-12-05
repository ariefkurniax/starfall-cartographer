// The run itself: ship state, legal moves, and how every action changes the
// run. Pure logic (no DOM) so the solver, the fuzz tests and the browser UI
// all drive exactly the same rules. v2 depth: charting a scanned system pays
// a +2 survey bonus, and charting an unscanned hazard system (debris field /
// reef) damages the hull — scan first is now a real, visible tradeoff.

import { HOME_ID, systemById } from './galaxy.js';
import { eventChoices, resolveEventChoice } from './events.js';

export const MAX_FUEL = 100;
export const MAX_HULL = 100;
export const START_FUEL = 60;
export const GOAL_CHARTED = 5;
export const DOCK_FUEL_COST = 2;
export const DOCK_FUEL_GAIN = 20;
export const DOCK_HULL_COST = 3;
export const DOCK_HULL_GAIN = 30;
export const HOME_BERTH_FUEL = 45;
/** Extra charts for charting a system you scanned first (mapped survey). */
export const SCAN_CHART_BONUS = 2;

/** Hull damage for charting an unscanned hazard system (0/1/2 → 0/4/9). */
export function hazardDamage(hazard) {
  return hazard === 2 ? 9 : hazard === 1 ? 4 : 0;
}

/** Charts charting this system pays right now (yield + scan bonus if scanned). */
export function chartPayout(state, system) {
  return system.chartYield + (state.scanned[system.id] ? SCAN_CHART_BONUS : 0);
}

const clone = (state) => JSON.parse(JSON.stringify(state));

function pushLog(state, text, kind = 'info') {
  state.log.push({ text, kind });
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

/** A fresh run docked at Home Port. */
export function createRun(galaxy) {
  const state = {
    seed: galaxy.seed,
    current: HOME_ID,
    fuel: START_FUEL,
    hull: MAX_HULL,
    charts: 0,
    charted: {},
    scanned: {},
    visited: { [HOME_ID]: true },
    eventDone: {},
    pendingEvent: null,
    route: [HOME_ID],
    log: [],
    discoveries: [],
    status: 'playing',
    loseReason: null,
    moves: 0,
    lastFeedback: null,
  };
  pushLog(state, 'Starfall undocked at Home Port. Chart 5 systems and return home.', 'info');
  pushLog(state, 'Scan before you chart: mapped surveys pay +2✦, and unscanned hazards bite.', 'info');
  return state;
}

export function chartedCount(state) {
  return Object.keys(state.charted).length;
}

/** Final score: charts are worth 100 each, plus whatever ship you bring home. */
export function scoreOf(state) {
  return state.charts * 100 + state.hull + state.fuel;
}

/** 1–3 stars for a winning score. */
export function starsForScore(score) {
  if (score >= 5200) return 3;
  if (score >= 4200) return 2;
  return 1;
}

/** Survey grade letter for a winning score: S/A/B/C. */
export function gradeForScore(score) {
  if (score >= 5200) return 'S';
  if (score >= 4200) return 'A';
  if (score >= 3400) return 'B';
  return 'C';
}

function neighbours(galaxy, id) {
  return galaxy.adjacency[id] ?? [];
}

/**
 * Every action the player may take right now. The UI enables buttons from
 * this list, the fuzz tests sample from it, and an empty list while playing
 * means the ship is stranded.
 */
export function legalActions(state, galaxy) {
  if (state.status !== 'playing') return [];
  const here = systemById(galaxy, state.current);
  if (state.pendingEvent) {
    return eventChoices(state.pendingEvent, here).map((c) => ({ type: 'event', choice: c.id, label: c.label }));
  }
  const actions = [];
  if (here.anomaly && !state.scanned[here.id]) actions.push({ type: 'scan', label: 'Scan' });
  if (here.id !== HOME_ID && !state.charted[here.id]) actions.push({ type: 'chart', label: 'Chart' });
  if (state.charts >= DOCK_FUEL_COST && state.fuel < MAX_FUEL) actions.push({ type: 'dockFuel', label: `Trade ${DOCK_FUEL_COST} charts → +${DOCK_FUEL_GAIN} fuel` });
  if (state.charts >= DOCK_HULL_COST && state.hull < MAX_HULL) actions.push({ type: 'dockHull', label: `Trade ${DOCK_HULL_COST} charts → +${DOCK_HULL_GAIN} hull` });
  for (const n of neighbours(galaxy, state.current)) {
    if (n.cost <= state.fuel) actions.push({ type: 'jump', to: n.to, cost: n.cost, label: `Jump to ${systemById(galaxy, n.to).name}` });
  }
  return actions;
}

function settle(state, galaxy) {
  if (state.status !== 'playing') return;
  state.fuel = Math.max(0, Math.min(MAX_FUEL, Math.round(state.fuel)));
  state.hull = Math.max(0, Math.min(MAX_HULL, Math.round(state.hull)));
  state.charts = Math.max(0, Math.round(state.charts));
  if (chartedCount(state) >= GOAL_CHARTED && state.current === HOME_ID && !state.pendingEvent) {
    state.status = 'win';
    pushLog(state, `Home again with ${chartedCount(state)} systems charted. Survey complete!`, 'good');
    return;
  }
  if (state.hull <= 0) {
    state.status = 'lose';
    state.loseReason = 'hull';
    pushLog(state, 'Hull integrity lost. The Starfall breaks apart among the stars.', 'bad');
    return;
  }
  if (legalActions(state, galaxy).length === 0) {
    state.status = 'lose';
    state.loseReason = 'stranded';
    pushLog(state, 'Stranded: no fuel for a jump and nothing left to trade.', 'bad');
  }
}

function applyScan(state, galaxy) {
  const here = systemById(galaxy, state.current);
  state.scanned[here.id] = true;
  let message;
  if (here.anomaly === 'fuel') {
    state.fuel += 14;
    message = `Scan at ${here.name}: fuel cache found, +14 fuel.`;
  } else if (here.anomaly === 'charts') {
    state.charts += 3;
    message = `Scan at ${here.name}: chart cache found, +3 charts.`;
  } else if (here.anomaly === 'hull') {
    state.hull += 18;
    message = `Scan at ${here.name}: hull patch kit found, +18 hull.`;
  } else {
    state.charts += 1;
    message = `Scan at ${here.name}: an ancient marker adds +1 chart and a story for the log.`;
  }
  if (here.hazard > 0) {
    message += ` ${here.hazardName} mapped — charting is safe now (+${SCAN_CHART_BONUS}✦ survey bonus).`;
  } else {
    message += ` Charting now pays +${SCAN_CHART_BONUS}✦ survey bonus.`;
  }
  state.discoveries.push({ system: here.name, text: message });
  pushLog(state, message, 'good');
  state.lastFeedback = { text: message, kind: 'good', action: 'scan' };
}

function applyChart(state, galaxy) {
  const here = systemById(galaxy, state.current);
  const scanned = Boolean(state.scanned[here.id]);
  const payout = chartPayout(state, here);
  const damage = scanned ? 0 : hazardDamage(here.hazard);
  state.charted[here.id] = true;
  state.charts += payout;
  if (damage > 0) state.hull -= damage;
  let message = `Charted ${here.name}: +${payout} star charts (${chartedCount(state)}/${GOAL_CHARTED}).`;
  if (scanned) message += ` Includes +${SCAN_CHART_BONUS}✦ survey bonus.`;
  if (damage > 0) message += ` Unmapped ${here.hazardName.toLowerCase()} scraped the hull: −${damage} hull. Scan first next time!`;
  state.discoveries.push({ system: here.name, text: message });
  pushLog(state, message, damage > 0 ? 'bad' : 'good');
  state.lastFeedback = { text: message, kind: damage > 0 ? 'bad' : 'good', action: 'chart', payout, damage };
}

function applyJump(state, galaxy, to) {
  const from = systemById(galaxy, state.current);
  const dest = systemById(galaxy, to);
  const edge = neighbours(galaxy, state.current).find((n) => n.to === to);
  state.fuel -= edge.cost;
  state.current = to;
  state.route.push(to);
  const firstVisit = !state.visited[to];
  state.visited[to] = true;
  pushLog(state, `Jumped ${from.name} → ${dest.name} (−${edge.cost} fuel).`, 'info');
  state.lastFeedback = { text: `Arrived at ${dest.name} (−${edge.cost} fuel).`, kind: 'info', action: 'jump' };
  if (to === HOME_ID) {
    const winning = chartedCount(state) >= GOAL_CHARTED;
    if (!winning && state.fuel < HOME_BERTH_FUEL) {
      state.fuel = HOME_BERTH_FUEL;
      pushLog(state, `Home Port berth: fuel topped up to ${HOME_BERTH_FUEL}.`, 'good');
    }
    return;
  }
  if (firstVisit && dest.eventType && !state.eventDone[to]) {
    state.pendingEvent = dest.eventType;
  }
}

function applyEvent(state, galaxy, choiceId) {
  const here = systemById(galaxy, state.current);
  const outcome = resolveEventChoice(state.pendingEvent, choiceId, here);
  state.fuel += outcome.fuel;
  state.hull += outcome.hull;
  state.charts += outcome.charts;
  state.eventDone[here.id] = true;
  state.pendingEvent = null;
  state.discoveries.push({ system: here.name, text: outcome.message });
  pushLog(state, outcome.message, outcome.kind);
  state.lastFeedback = { text: outcome.message, kind: outcome.kind, action: 'event' };
}

/**
 * Apply one legal action and return the new state. Illegal actions are
 * ignored (the input state comes back unchanged) so UI double-clicks and
 * fuzz noise can never corrupt a run.
 */
export function applyAction(state, galaxy, action) {
  const legal = legalActions(state, galaxy);
  const match = legal.find(
    (a) => a.type === action.type && (a.type !== 'jump' || a.to === action.to) && (a.type !== 'event' || a.choice === action.choice),
  );
  if (!match) return state;
  const next = clone(state);
  next.moves += 1;
  if (action.type === 'scan') applyScan(next, galaxy);
  else if (action.type === 'chart') applyChart(next, galaxy);
  else if (action.type === 'dockFuel') {
    next.charts -= DOCK_FUEL_COST;
    next.fuel += DOCK_FUEL_GAIN;
    const message = `Docked: traded ${DOCK_FUEL_COST} charts for +${DOCK_FUEL_GAIN} fuel.`;
    pushLog(next, message, 'info');
    next.lastFeedback = { text: message, kind: 'info', action: 'dock' };
  } else if (action.type === 'dockHull') {
    next.charts -= DOCK_HULL_COST;
    next.hull += DOCK_HULL_GAIN;
    const message = `Docked: traded ${DOCK_HULL_COST} charts for +${DOCK_HULL_GAIN} hull.`;
    pushLog(next, message, 'info');
    next.lastFeedback = { text: message, kind: 'info', action: 'dock' };
  } else if (action.type === 'jump') applyJump(next, galaxy, action.to);
  else if (action.type === 'event') applyEvent(next, galaxy, action.choice);
  settle(next, galaxy);
  return next;
}

/** Route recap for the win screen: system names in visit order. */
export function routeRecap(state, galaxy) {
  return state.route.map((id) => systemById(galaxy, id).name);
}
