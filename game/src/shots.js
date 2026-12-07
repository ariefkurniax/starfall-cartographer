// Screenshot staging: ?shot=start|map|event|win builds a genuine game state
// by replaying the autopilot through the real input handlers, then flags
// window.__shotReady so the capture tool knows the frame is final. v4 staging
// picks decision moments: the hero title over a giant showcase world, a
// mid-campaign dock moment (chapters ticking, cargo aboard, upgrades fitted,
// contracts board live, viewport close-up), the distress-pod event with its
// illustration, and a win debrief with the beacon lit on a clean gold route.

import { ANOMALY_INFO, CARGO_INFO, WONDER_DEFS } from './galaxy.js';
import { chartedCount } from './ship.js';
import { planWinningRun } from './solver.js';
import { clickSystem } from './input.js';

/** Execute one planned action through the real UI handlers. */
export function performAction(game, action) {
  const { canvas, galaxy, ui } = game;
  if (action.type === 'jump') {
    clickSystem(canvas, galaxy, action.to);
  } else if (action.type === 'scan') {
    ui.scanBtn.click();
  } else if (action.type === 'chart') {
    ui.chartBtn.click();
  } else if (action.type === 'relight') {
    ui.relightBtn.click();
  } else if (action.type === 'sellCargo') {
    ui.sellBtn.click();
  } else if (action.type === 'dockFuel') {
    ui.dockFuelBtn.click();
  } else if (action.type === 'dockHull') {
    ui.dockHullBtn.click();
  } else if (action.type === 'upgrade') {
    ui.upgradeBtns[action.id].click();
  } else if (action.type === 'event') {
    const btn = ui.eventChoices.querySelector(`[data-choice="${action.choice}"]`);
    if (btn) btn.click();
  }
}

function ready() {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    window.__shotReady = true;
  }));
}

/**
 * Stage one screenshot scene. `game` exposes { canvas, galaxy, ui, renderer,
 * getState, startGame, showToast } from main.js.
 */
export function stageShot(kind, game) {
  const plan = planWinningRun(game.galaxy);
  if (kind === 'start') {
    // Hero title: giant showcase world + hyperspace arc on the canvas, the
    // cockpit viewport and planner already live in the panel.
    const reach = game.galaxy.adjacency[0] ?? [];
    if (reach.length) game.renderer.selectedId = reach[0].to;
    ready();
    return;
  }
  game.startGame();
  if (kind === 'win') {
    // The autopilot's full voyage on a clean-route seed: S grade, cargo
    // sold en route, a wonder in the codex, gold route fully visible.
    for (const action of plan.actions) performAction(game, action);
    // Clean final frame: the gold route and grade sheet carry the shot.
    game.renderer.clearFx();
    game.refresh();
    ready();
    return;
  }
  if (kind === 'map') {
    // Mid-campaign decision moment: 3+ systems charted (Chapter 1 paid),
    // cargo aboard, charts in hand, then fit Scanner + Engine at dock
    // through the real buttons and preview the next jump.
    for (const action of plan.actions) {
      performAction(game, action);
      const s = game.getState();
      const here = game.galaxy.systems[s.current];
      if (chartedCount(s) >= 3 && s.cargo.length >= 1 && s.charts >= 12
        && s.current !== 0 && !s.pendingEvent && s.status === 'playing'
        && ['ringed', 'terran', 'gas', 'banded'].includes(here.planetType)) break;
    }
    performAction(game, { type: 'upgrade', id: 'scanner' });
    performAction(game, { type: 'upgrade', id: 'engine' });
    const s = game.getState();
    const reach = (game.galaxy.adjacency[s.current] ?? []).map((n) => n.to);
    const preview = reach.find((id) => !s.charted[id] && game.galaxy.systems[id].hazard > 0)
      ?? reach.find((id) => !s.charted[id])
      ?? reach[0];
    if (preview !== undefined) game.renderer.selectedId = preview;
    game.refresh();
    game.renderer.ping(s.current);
    const here = game.galaxy.systems[s.current];
    if (here.beacon) {
      game.renderer.floatText(s.current, '★ CORE BEACON', '#ffd166');
    } else if (here.wonder && s.codex.includes(here.wonder)) {
      game.renderer.floatText(s.current, `✧ ${WONDER_DEFS[here.wonder].name.toUpperCase()} LOGGED`, '#ffd166');
    } else if (here.cargo) {
      game.renderer.floatText(s.current, `▦ ${CARGO_INFO[here.cargo.type].label.toUpperCase()} CARGO ${s.cargo.length}/3`, '#aef3ff');
    } else if (here.anomaly) {
      game.renderer.floatText(s.current, `◎ ${ANOMALY_INFO[here.anomaly].effect.toUpperCase()}`, '#aef3ff');
    }
    if (s.lastFeedback) game.showToast(s.lastFeedback.text, s.lastFeedback.kind, true);
    ready();
    return;
  }
  if (kind === 'event') {
    // Stop the moment the distress pod hails: illustrated sheet + stakes.
    // Earlier events on the route resolve through the autopilot's choices.
    for (const action of plan.actions) {
      performAction(game, action);
      const s = game.getState();
      if (s.pendingEvent === 'distress') break;
    }
    const s = game.getState();
    if (s.lastFeedback) game.showToast(s.lastFeedback.text, s.lastFeedback.kind, true);
    ready();
    return;
  }
  ready();
}
