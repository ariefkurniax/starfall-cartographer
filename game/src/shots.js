// Screenshot staging: ?shot=start|map|event|win builds a genuine game state
// by replaying the autopilot through the real input handlers, then flags
// window.__shotReady so the capture tool knows the frame is final.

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
 * Stage one screenshot scene. `game` exposes { canvas, galaxy, ui, getState,
 * startGame, showToast } from main.js.
 */
export function stageShot(kind, game) {
  const plan = planWinningRun(game.galaxy);
  if (kind === 'start') {
    // Title over the live map: the cover itself must show a complete game.
    ready();
    return;
  }
  game.startGame();
  if (kind === 'win') {
    for (const action of plan.actions) performAction(game, action);
    ready();
    return;
  }
  if (kind === 'map') {
    // Mid-journey: three systems charted, ship out in the black, log full.
    for (const action of plan.actions) {
      performAction(game, action);
      const s = game.getState();
      if (chartedCount(s) >= 3 && s.current !== 0 && !s.pendingEvent && s.status === 'playing') break;
    }
    ready();
    return;
  }
  if (kind === 'event') {
    // Stop the moment an event modal opens, with a feedback toast showing.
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
