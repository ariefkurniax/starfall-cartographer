// Screenshot staging: ?shot=start|map|event|win builds a genuine game state
// by replaying the autopilot through the real input handlers, then flags
// window.__shotReady so the capture tool knows the frame is final. v2 staging
// picks decision moments: a route preview with arrival fuel, a scan reveal,
// an event sheet with stakes, and a win with the gold route still visible.

import { ANOMALY_INFO } from './galaxy.js';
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
  } else if (action.type === 'dockFuel') {
    ui.dockFuelBtn.click();
  } else if (action.type === 'dockHull') {
    ui.dockHullBtn.click();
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
    // Mission banner over the live map, first jump already previewed so the
    // cover shows routes, costs and the planner — a complete game at a glance.
    const reach = game.galaxy.adjacency[0] ?? [];
    if (reach.length) game.renderer.selectedId = reach[0].to;
    ready();
    return;
  }
  game.startGame();
  if (kind === 'win') {
    for (const action of plan.actions) performAction(game, action);
    // Clean final frame: the gold route and grade sheet carry the shot.
    game.renderer.clearFx();
    game.refresh();
    ready();
    return;
  }
  if (kind === 'map') {
    // Mid-journey decision moment: 2+ systems charted, current system scanned
    // (anomaly revealed), and the next jump previewed in the planner.
    for (const action of plan.actions) {
      performAction(game, action);
      const s = game.getState();
      if (chartedCount(s) >= 2 && s.current !== 0 && s.scanned[s.current] && !s.pendingEvent && s.status === 'playing') break;
    }
    const s = game.getState();
    const reach = (game.galaxy.adjacency[s.current] ?? []).map((n) => n.to);
    const preview = reach.find((id) => !s.charted[id] && game.galaxy.systems[id].hazard > 0)
      ?? reach.find((id) => !s.charted[id])
      ?? reach[0];
    if (preview !== undefined) game.renderer.selectedId = preview;
    game.refresh();
    game.renderer.ping(s.current);
    const here = game.galaxy.systems[s.current];
    if (here.anomaly) game.renderer.floatText(s.current, `◎ ${ANOMALY_INFO[here.anomaly].effect.toUpperCase()}`, '#aef3ff');
    if (s.lastFeedback) game.showToast(s.lastFeedback.text, s.lastFeedback.kind, true);
    ready();
    return;
  }
  if (kind === 'event') {
    // Stop the moment an event sheet opens: stakes pills + map context.
    for (const action of plan.actions) {
      performAction(game, action);
      const s = game.getState();
      if (s.pendingEvent) break;
    }
    const s = game.getState();
    if (s.lastFeedback) game.showToast(s.lastFeedback.text, s.lastFeedback.kind, true);
    ready();
    return;
  }
  ready();
}
