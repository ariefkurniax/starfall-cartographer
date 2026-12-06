// The run itself: ship state, legal moves, and how every action changes the
// run. Pure logic (no DOM) so the solver, the fuzz tests and the browser UI
// all drive exactly the same rules. v3 depth: scans load cargo (ore / ice /
// relics) into a 3-unit hold the dock buys back, charts fit ship upgrades
// (engine / scanner / plating), and three wonders pay codex bonuses. Every
// v3 system is optional-positive: the autopilot wins without any of them.

import { CARGO_INFO, HOME_ID, WONDER_DEFS, systemById } from './galaxy.js';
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
/** Cargo hold capacity in units. */
export const CARGO_CAP = 3;
/** Score each unsold cargo unit still in the hold is worth at the end. */
export const CARGO_SCORE = 50;
/** Charts for logging a wonder in the codex (scan) and charting it. */
export const WONDER_SCAN_BONUS = 2;
export const WONDER_CHART_BONUS = 2;

/** One-time ship upgrades, bought with charts at any dock. */
export const UPGRADE_DEFS = {
  engine: { name: 'Engine', icon: '➤', cost: 6, blurb: 'every jump −2 fuel' },
  scanner: { name: 'Scanner', icon: '◎', cost: 5, blurb: 'scan bonus +1✦ (now +3)' },
  plating: { name: 'Plating', icon: '⬢', cost: 5, blurb: 'hazard & event hull damage halved' },
};

/** Halve a positive damage figure (plating), rounding up. */
export function halveDamage(damage) {
  return damage > 0 ? Math.ceil(damage / 2) : damage;
}

/** Hull damage for charting an unscanned hazard system (0/1/2 → 0/4/9). */
export function hazardDamage(hazard, plating = false) {
  const base = hazard === 2 ? 9 : hazard === 1 ? 4 : 0;
  return plating ? halveDamage(base) : base;
}

/** The scan bonus this ship currently earns (Scanner upgrade adds +1). */
export function scanBonus(state) {
  return SCAN_CHART_BONUS + (state.upgrades?.scanner ? 1 : 0);
}

/** Fuel a jump actually costs this ship (Engine upgrade shaves 2, floor 3). */
export function effectiveJumpCost(state, cost) {
  return state.upgrades?.engine ? Math.max(3, cost - 2) : cost;
}

/** Charts charting this system pays right now (yield + scan + wonder). */
export function chartPayout(state, system) {
  return system.chartYield
    + (state.scanned[system.id] ? scanBonus(state) : 0)
    + (system.wonder ? WONDER_CHART_BONUS : 0);
}

/** Free cargo slots right now. */
export function cargoSpace(state) {
  return CARGO_CAP - state.cargo.length;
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
    cargo: [],
    cargoCollected: {},
    cargoSold: 0,
    upgrades: { engine: 0, scanner: 0, plating: 0 },
    codex: [],
    log: [],
    discoveries: [],
    status: 'playing',
    loseReason: null,
    moves: 0,
    lastFeedback: null,
  };
  pushLog(state, 'Starfall undocked at Home Port. Chart 5 systems and return home.', 'info');
  pushLog(state, 'Scan loads cargo and maps hazards (+2✦ survey bonus). Sell cargo and fit upgrades at any dock — and watch for ✧ wonders.', 'info');
  return state;
}

export function chartedCount(state) {
  return Object.keys(state.charted).length;
}

/** Final score: charts ×100, the ship you bring home, and unsold cargo. */
export function scoreOf(state) {
  return state.charts * 100 + state.hull + state.fuel + state.cargo.length * CARGO_SCORE;
}

/** 1–3 stars for a winning score. */
export function starsForScore(score) {
  if (score >= 6800) return 3;
  if (score >= 5400) return 2;
  return 1;
}

/** Survey grade letter for a winning score: S/A/B/C. */
export function gradeForScore(score) {
  if (score >= 6800) return 'S';
  if (score >= 5400) return 'A';
  if (score >= 4400) return 'B';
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
  if (state.cargo.length > 0) actions.push({ type: 'sellCargo', label: `Sell ${state.cargo.length} cargo at dock` });
  if (state.charts >= DOCK_FUEL_COST && state.fuel < MAX_FUEL) actions.push({ type: 'dockFuel', label: `Trade ${DOCK_FUEL_COST} charts → +${DOCK_FUEL_GAIN} fuel` });
  if (state.charts >= DOCK_HULL_COST && state.hull < MAX_HULL) actions.push({ type: 'dockHull', label: `Trade ${DOCK_HULL_COST} charts → +${DOCK_HULL_GAIN} hull` });
  for (const [id, def] of Object.entries(UPGRADE_DEFS)) {
    if (!state.upgrades[id] && state.charts >= def.cost) {
      actions.push({ type: 'upgrade', id, label: `Fit ${def.name} (${def.cost}✦)` });
    }
  }
  for (const n of neighbours(galaxy, state.current)) {
    const cost = effectiveJumpCost(state, n.cost);
    if (cost <= state.fuel) actions.push({ type: 'jump', to: n.to, cost, label: `Jump to ${systemById(galaxy, n.to).name}` });
  }
  return actions;
}

function settle(state, galaxy) {
  if (state.status !== 'playing') return;
  state.fuel = Math.max(0, Math.min(MAX_FUEL, Math.round(state.fuel)));
  state.hull = Math.max(0, Math.min(MAX_HULL, Math.round(state.hull)));
  state.charts = Math.max(0, Math.round(state.charts));
  if (state.cargo.length > CARGO_CAP) state.cargo.length = CARGO_CAP;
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
    message += ` ${here.hazardName} mapped — charting is safe now (+${scanBonus(state)}✦ survey bonus).`;
  } else {
    message += ` Charting now pays +${scanBonus(state)}✦ survey bonus.`;
  }
  // Cargo: the scan loads whatever the world holds, up to hold capacity.
  let cargoGained = 0;
  if (here.cargo && !state.cargoCollected[here.id]) {
    state.cargoCollected[here.id] = true;
    const info = CARGO_INFO[here.cargo.type];
    const take = Math.min(here.cargo.units, cargoSpace(state));
    for (let i = 0; i < take; i++) state.cargo.push({ type: here.cargo.type, from: here.name });
    cargoGained = take;
    if (take === here.cargo.units) {
      message += ` Cargo hold: +${take} ${info.label} (${state.cargo.length}/${CARGO_CAP}) — ${info.blurb} at dock.`;
    } else if (take > 0) {
      message += ` Cargo hold full after +${take} ${info.label} (${state.cargo.length}/${CARGO_CAP}) — the rest stays behind. Sell cargo at dock.`;
    } else {
      message += ` ${info.label} deposit found, but the cargo hold is full (${CARGO_CAP}/${CARGO_CAP}) — sell cargo at dock first.`;
    }
  }
  // Wonder: first scan logs it in the codex and pays bonus charts.
  let wonderLogged = null;
  if (here.wonder && !state.codex.includes(here.wonder)) {
    state.codex.push(here.wonder);
    state.charts += WONDER_SCAN_BONUS;
    wonderLogged = here.wonder;
    const def = WONDER_DEFS[here.wonder];
    message = `✧ WONDER LOGGED — ${def.name} at ${here.name}: ${def.codex} +${WONDER_SCAN_BONUS}✦ codex bonus. ` + message;
  }
  state.discoveries.push({ system: here.name, text: message });
  pushLog(state, message, 'good');
  state.lastFeedback = { text: message, kind: 'good', action: 'scan', cargoGained, wonder: wonderLogged };
}

function applyChart(state, galaxy) {
  const here = systemById(galaxy, state.current);
  const scanned = Boolean(state.scanned[here.id]);
  const payout = chartPayout(state, here);
  const damage = scanned ? 0 : hazardDamage(here.hazard, Boolean(state.upgrades.plating));
  state.charted[here.id] = true;
  state.charts += payout;
  if (damage > 0) state.hull -= damage;
  let message = `Charted ${here.name}: +${payout} star charts (${chartedCount(state)}/${GOAL_CHARTED}).`;
  if (scanned) message += ` Includes +${scanBonus(state)}✦ survey bonus.`;
  if (here.wonder) message += ` ✧ ${WONDER_DEFS[here.wonder].name} charted: +${WONDER_CHART_BONUS}✦ wonder bonus.`;
  if (damage > 0) message += ` Unmapped ${here.hazardName.toLowerCase()} scraped the hull: −${damage} hull. Scan first next time!`;
  state.discoveries.push({ system: here.name, text: message });
  pushLog(state, message, damage > 0 ? 'bad' : 'good');
  state.lastFeedback = { text: message, kind: damage > 0 ? 'bad' : 'good', action: 'chart', payout, damage };
}

function applyJump(state, galaxy, to) {
  const from = systemById(galaxy, state.current);
  const dest = systemById(galaxy, to);
  const edge = neighbours(galaxy, state.current).find((n) => n.to === to);
  const cost = effectiveJumpCost(state, edge.cost);
  state.fuel -= cost;
  state.current = to;
  state.route.push(to);
  const firstVisit = !state.visited[to];
  state.visited[to] = true;
  pushLog(state, `Jumped ${from.name} → ${dest.name} (−${cost} fuel${state.upgrades.engine ? ', engine discount' : ''}).`, 'info');
  state.lastFeedback = { text: `Arrived at ${dest.name} (−${cost} fuel).`, kind: 'info', action: 'jump' };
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
  // Plating halves hull losses from events, just as it does hazard scrapes.
  const hullDelta = outcome.hull < 0 && state.upgrades.plating ? -halveDamage(-outcome.hull) : outcome.hull;
  state.hull += hullDelta;
  state.charts += outcome.charts;
  let message = outcome.message;
  if (hullDelta !== outcome.hull) message += ` Plating absorbed the rest (hull ${hullDelta}).`;
  if (outcome.cargo) {
    if (cargoSpace(state) > 0) {
      state.cargo.push({ type: outcome.cargo, from: here.name });
      message += ` Cargo hold: +1 ${CARGO_INFO[outcome.cargo].label} (${state.cargo.length}/${CARGO_CAP}).`;
    } else {
      state.charts += 2;
      message += ` Hold full — the ${CARGO_INFO[outcome.cargo].label.toLowerCase()} sold on the spot for +2✦.`;
    }
  }
  state.eventDone[here.id] = true;
  state.pendingEvent = null;
  state.discoveries.push({ system: here.name, text: message });
  pushLog(state, message, outcome.kind);
  state.lastFeedback = { text: message, kind: outcome.kind, action: 'event' };
}

/** Sell the whole hold at the dock: ore/relics pay charts, ice refines. */
function applySellCargo(state) {
  let charts = 0;
  let fuel = 0;
  const parts = [];
  for (const unit of state.cargo) {
    const info = CARGO_INFO[unit.type];
    charts += info.charts;
    fuel += info.fuel;
    parts.push(`${info.label} ${info.charts ? `+${info.charts}✦` : `+${info.fuel} fuel`}`);
  }
  const sold = state.cargo.length;
  state.cargo = [];
  state.cargoSold += sold;
  state.charts += charts;
  state.fuel += fuel;
  const message = `Sold cargo at dock: ${parts.join(', ')} — total +${charts}✦${fuel ? `, +${fuel} fuel` : ''}. Hold empty (0/${CARGO_CAP}).`;
  pushLog(state, message, 'good');
  state.lastFeedback = { text: message, kind: 'good', action: 'sell', sold, charts, fuel };
}

/** Fit a one-time ship upgrade, paid in charts. */
function applyUpgrade(state, id) {
  const def = UPGRADE_DEFS[id];
  state.charts -= def.cost;
  state.upgrades[id] = 1;
  const message = `${def.icon} ${def.name} fitted for ${def.cost}✦ — ${def.blurb}.`;
  pushLog(state, message, 'good');
  state.lastFeedback = { text: message, kind: 'good', action: 'upgrade', upgrade: id };
}

/**
 * Apply one legal action and return the new state. Illegal actions are
 * ignored (the input state comes back unchanged) so UI double-clicks and
 * fuzz noise can never corrupt a run.
 */
export function applyAction(state, galaxy, action) {
  const legal = legalActions(state, galaxy);
  const match = legal.find(
    (a) => a.type === action.type
      && (a.type !== 'jump' || a.to === action.to)
      && (a.type !== 'event' || a.choice === action.choice)
      && (a.type !== 'upgrade' || a.id === action.id),
  );
  if (!match) return state;
  const next = clone(state);
  next.moves += 1;
  if (action.type === 'scan') applyScan(next, galaxy);
  else if (action.type === 'chart') applyChart(next, galaxy);
  else if (action.type === 'sellCargo') applySellCargo(next);
  else if (action.type === 'upgrade') applyUpgrade(next, action.id);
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
