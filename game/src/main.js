// Starfall Cartographer — boot, screens, HUD wiring and the autotest driver.
// Rules live in ship.js, drawing in render.js; this file glues them to the DOM.

import { generateGalaxy, HOME_ID, ANOMALY_INFO } from './galaxy.js';
import {
  GOAL_CHARTED, MAX_FUEL, MAX_HULL, applyAction, chartedCount, createRun,
  legalActions, routeRecap, scoreOf, starsForScore,
} from './ship.js';
import { EVENT_DEFS, eventChoices, riddleFor } from './events.js';
import { MapRenderer } from './render.js';
import { attachInput } from './input.js';
import { planWinningRun } from './solver.js';
import { performAction, stageShot } from './shots.js';
import { isMuted, sfx, toggleMute } from './audio.js';
import { normalizeSeed, randomSeed } from './random.js';

const params = new URLSearchParams(location.search);
const autotest = params.get('autotest') === '1';
const shotKind = params.get('shot');
const fastMode = autotest || Boolean(shotKind);

const ui = {
  canvas: document.getElementById('map'),
  fuelNum: document.getElementById('fuelNum'),
  fuelFill: document.getElementById('fuelFill'),
  hullNum: document.getElementById('hullNum'),
  hullFill: document.getElementById('hullFill'),
  chartsNum: document.getElementById('chartsNum'),
  chartedNum: document.getElementById('chartedNum'),
  scoreNum: document.getElementById('scoreNum'),
  currentName: document.getElementById('currentName'),
  systemInfo: document.getElementById('systemInfo'),
  log: document.getElementById('log'),
  toast: document.getElementById('toast'),
  status: document.getElementById('status'),
  seedLabel: document.getElementById('seedLabel'),
  titleOverlay: document.getElementById('titleOverlay'),
  eventOverlay: document.getElementById('eventOverlay'),
  eventTitle: document.getElementById('eventTitle'),
  eventBody: document.getElementById('eventBody'),
  eventRiddle: document.getElementById('eventRiddle'),
  eventChoices: document.getElementById('eventChoices'),
  endOverlay: document.getElementById('endOverlay'),
  endTitle: document.getElementById('endTitle'),
  endStars: document.getElementById('endStars'),
  endText: document.getElementById('endText'),
  endBreakdown: document.getElementById('endBreakdown'),
  endRoute: document.getElementById('endRoute'),
  helpOverlay: document.getElementById('helpOverlay'),
  bestLine: document.getElementById('bestLine'),
  autotestStatus: document.getElementById('autotestStatus'),
  startBtn: document.getElementById('startBtn'),
  againBtn: document.getElementById('againBtn'),
  scanBtn: document.getElementById('scanBtn'),
  chartBtn: document.getElementById('chartBtn'),
  dockFuelBtn: document.getElementById('dockFuelBtn'),
  dockHullBtn: document.getElementById('dockHullBtn'),
  helpBtn: document.getElementById('helpBtn'),
  helpCloseBtn: document.getElementById('helpCloseBtn'),
  restartBtn: document.getElementById('restartBtn'),
  newSeedBtn: document.getElementById('newSeedBtn'),
  muteBtn: document.getElementById('muteBtn'),
};

let seed = params.has('seed') ? normalizeSeed(params.get('seed')) : randomSeed();
let galaxy = generateGalaxy(seed);
let state = createRun(galaxy);
let screen = 'title'; // title | play | end
let toastTimer = null;

const renderer = new MapRenderer(ui.canvas, galaxy);
renderer.fast = fastMode;

function bestScore() {
  try {
    return Number(localStorage.getItem('starfall-best') || 0);
  } catch {
    return 0;
  }
}

function saveBest(score) {
  try {
    if (score > bestScore()) localStorage.setItem('starfall-best', String(score));
  } catch {
    // storage may be unavailable; the game must not care
  }
}

function showToast(text, kind = 'info', sticky = false) {
  ui.toast.textContent = text;
  ui.toast.className = `show ${kind}`;
  ui.status.textContent = text;
  if (toastTimer) clearTimeout(toastTimer);
  if (!sticky && !fastMode) {
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 2600);
  }
}

function reachableIds() {
  return (galaxy.adjacency[state.current] ?? []).map((n) => n.to);
}

function refreshSelection() {
  const reach = reachableIds();
  if (renderer.selectedId === null || !reach.includes(renderer.selectedId)) {
    renderer.selectedId = reach.length ? reach[0] : null;
  }
}

function describeSystem() {
  const here = galaxy.systems[state.current];
  const focusId = renderer.hoverId ?? renderer.selectedId;
  const lines = [`<b>${here.name}</b>${here.id === HOME_ID ? ' — home berth (fuel tops up to 45)' : ''}`];
  if (here.id !== HOME_ID) {
    lines.push(state.charted[here.id] ? '✓ Charted' : `Charting pays +${here.chartYield}✦`);
    if (here.anomaly) {
      lines.push(state.scanned[here.id]
        ? `Anomaly: ${ANOMALY_INFO[here.anomaly].icon} ${ANOMALY_INFO[here.anomaly].label} (collected)`
        : 'Anomaly: unscanned — press Scan');
    }
  }
  if (focusId !== null && focusId !== here.id) {
    const target = galaxy.systems[focusId];
    const edge = (galaxy.adjacency[state.current] ?? []).find((n) => n.to === focusId);
    if (edge) lines.push(`→ ${target.name}: jump costs ${edge.cost} fuel${edge.cost <= state.fuel ? '' : ' (not enough fuel)'}`);
    else lines.push(`${target.name}: no direct route from here`);
  } else {
    lines.push('Click a pulsing system to jump.');
  }
  ui.systemInfo.innerHTML = lines.join('<br>');
}

function refresh() {
  ui.fuelNum.textContent = state.fuel;
  ui.hullNum.textContent = state.hull;
  ui.fuelFill.style.width = `${(state.fuel / MAX_FUEL) * 100}%`;
  ui.hullFill.style.width = `${(state.hull / MAX_HULL) * 100}%`;
  ui.fuelFill.classList.toggle('low', state.fuel <= 20);
  ui.hullFill.classList.toggle('low', state.hull <= 30);
  ui.chartsNum.textContent = state.charts;
  ui.chartedNum.textContent = `${chartedCount(state)}/${GOAL_CHARTED}`;
  // The title screen has not launched yet: score reads 0, and the map behind
  // the panel stays quiet (no cost labels or pulses clipped by the panel).
  ui.scoreNum.textContent = screen === 'title' ? 0 : scoreOf(state);
  renderer.interactive = screen === 'play';
  ui.currentName.textContent = galaxy.systems[state.current].name;
  ui.seedLabel.textContent = seed;
  const legal = legalActions(state, galaxy);
  const can = (type) => legal.some((a) => a.type === type);
  const playing = screen === 'play' && state.status === 'playing' && !renderer.flying;
  ui.scanBtn.disabled = !(playing && can('scan'));
  ui.chartBtn.disabled = !(playing && can('chart'));
  ui.dockFuelBtn.disabled = !(playing && can('dockFuel'));
  ui.dockHullBtn.disabled = !(playing && can('dockHull'));
  ui.log.innerHTML = state.log
    .slice(-6)
    .map((e) => `<li class="${e.kind}">${e.text}</li>`)
    .join('');
  ui.log.scrollTop = ui.log.scrollHeight;
  describeSystem();
  refreshSelection();
  // Event modal.
  if (state.pendingEvent && screen === 'play') {
    const def = EVENT_DEFS[state.pendingEvent];
    const here = galaxy.systems[state.current];
    ui.eventTitle.textContent = `${def.icon} ${def.title} — ${here.name}`;
    ui.eventBody.textContent = def.body;
    ui.eventRiddle.textContent = state.pendingEvent === 'beacon' ? riddleFor(here).prompt : '';
    ui.eventChoices.innerHTML = '';
    for (const choice of eventChoices(state.pendingEvent, here)) {
      const btn = document.createElement('button');
      btn.dataset.choice = choice.id;
      btn.innerHTML = `${choice.label}<small>${choice.detail}</small>`;
      btn.addEventListener('click', () => doAction({ type: 'event', choice: choice.id }));
      ui.eventChoices.appendChild(btn);
    }
    ui.eventOverlay.hidden = false;
  } else {
    ui.eventOverlay.hidden = true;
  }
  // End screens.
  if (state.status !== 'playing' && screen === 'play') {
    screen = 'end';
    showEnd();
  }
}

function showEnd() {
  const score = scoreOf(state);
  const won = state.status === 'win';
  if (won) saveBest(score);
  ui.endTitle.textContent = won ? 'Survey complete!' : 'The Starfall is lost';
  if (won) {
    const stars = starsForScore(score);
    ui.endStars.innerHTML = '★★★'.slice(0, stars) + `<span class="off">${'★★★'.slice(stars)}</span>`;
    ui.endText.textContent = `You charted ${chartedCount(state)} systems and brought the Starfall home. Best score: ${bestScore()}.`;
    sfx.win();
  } else {
    ui.endStars.innerHTML = '<span class="off">★★★</span>';
    ui.endText.textContent = state.loseReason === 'hull'
      ? `Hull integrity reached zero at ${galaxy.systems[state.current].name} with ${chartedCount(state)} systems charted.`
      : `Stranded at ${galaxy.systems[state.current].name}: no fuel for a jump and nothing left to trade.`;
    sfx.lose();
  }
  ui.endBreakdown.innerHTML = [
    ['Star charts', `${state.charts} × 100 = ${state.charts * 100}`],
    ['Hull remaining', state.hull],
    ['Fuel remaining', state.fuel],
    ['Systems charted', `${chartedCount(state)}/${GOAL_CHARTED}`],
    ['Final score', score],
  ].map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
  ui.endRoute.innerHTML = `<b>Route:</b> ${routeRecap(state, galaxy).join(' → ')}`;
  ui.endOverlay.hidden = false;
}

function feedbackSound(actionType) {
  const fb = state.lastFeedback;
  if (!fb) return;
  if (fb.kind === 'bad') sfx.bad();
  else if (actionType === 'scan') sfx.scan();
  else if (actionType === 'chart') sfx.chart();
  else if (actionType === 'dockFuel' || actionType === 'dockHull') sfx.dock();
  else if (fb.kind === 'good') sfx.good();
}

function applyAndRefresh(action) {
  const before = state;
  state = applyAction(state, galaxy, action);
  if (state === before) return;
  if (action.type === 'scan') renderer.ping(state.current);
  if (action.type === 'jump') sfx.arrive();
  feedbackSound(action.type);
  if (state.lastFeedback) showToast(state.lastFeedback.text, state.lastFeedback.kind);
  refresh();
}

function doAction(action) {
  if (screen !== 'play' || state.status !== 'playing') return;
  if (renderer.flying) return;
  if (action.type === 'jump') {
    const edge = (galaxy.adjacency[state.current] ?? []).find((n) => n.to === action.to);
    if (!edge || edge.cost > state.fuel || state.pendingEvent) {
      if (edge && edge.cost > state.fuel) showToast(`Not enough fuel: that jump costs ${edge.cost} fuel.`, 'bad');
      return;
    }
    sfx.jump();
    renderer.flyTo(state.current, action.to, () => applyAndRefresh(action));
    refresh();
    return;
  }
  applyAndRefresh(action);
}

function startGame() {
  screen = 'play';
  ui.titleOverlay.hidden = true;
  ui.endOverlay.hidden = true;
  refresh();
}

function newRun(newSeed) {
  seed = newSeed;
  galaxy = generateGalaxy(seed);
  state = createRun(galaxy);
  renderer.setGalaxy(galaxy);
  renderer.selectedId = null;
  renderer.hoverId = null;
  screen = 'play';
  ui.titleOverlay.hidden = true;
  ui.endOverlay.hidden = true;
  ui.eventOverlay.hidden = true;
  showToast(`New galaxy (seed ${seed}). Chart ${GOAL_CHARTED} systems and return home.`, 'info');
  refresh();
}

// ---- wiring -------------------------------------------------------------
ui.startBtn.addEventListener('click', startGame);
ui.againBtn.addEventListener('click', () => newRun(randomSeed()));
ui.scanBtn.addEventListener('click', () => doAction({ type: 'scan' }));
ui.chartBtn.addEventListener('click', () => doAction({ type: 'chart' }));
ui.dockFuelBtn.addEventListener('click', () => doAction({ type: 'dockFuel' }));
ui.dockHullBtn.addEventListener('click', () => doAction({ type: 'dockHull' }));
ui.helpBtn.addEventListener('click', () => { ui.helpOverlay.hidden = false; });
ui.helpCloseBtn.addEventListener('click', () => { ui.helpOverlay.hidden = true; });
ui.restartBtn.addEventListener('click', () => newRun(seed));
ui.newSeedBtn.addEventListener('click', () => newRun(randomSeed()));
ui.muteBtn.addEventListener('click', () => {
  ui.muteBtn.textContent = toggleMute() ? '🔇 Muted' : '🔊 Sound';
});
ui.muteBtn.textContent = isMuted() ? '🔇 Muted' : '🔊 Sound';
if (bestScore() > 0) ui.bestLine.textContent = `Best score: ${bestScore()} · Keys: arrows + Enter to jump · S scan · C chart · D dock · H help`;

attachInput(ui.canvas, () => galaxy, {
  onSystemClick(id) {
    if (screen !== 'play') return;
    renderer.selectedId = id;
    doAction({ type: 'jump', to: id });
    refresh();
  },
  onHover(id) {
    renderer.hoverId = id;
    describeSystem();
  },
  onKey(key) {
    if (key === 'h' || key === 'H') {
      ui.helpOverlay.hidden = !ui.helpOverlay.hidden;
      return;
    }
    if (key === 'm' || key === 'M') {
      ui.muteBtn.click();
      return;
    }
    if (screen === 'title' && (key === 'Enter' || key === ' ')) {
      startGame();
      return;
    }
    if (screen !== 'play' || state.pendingEvent || renderer.flying) return;
    const reach = reachableIds();
    if (key.startsWith('Arrow')) {
      if (!reach.length) return;
      const idx = Math.max(0, reach.indexOf(renderer.selectedId));
      const dir = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
      renderer.selectedId = reach[(idx + dir + reach.length) % reach.length];
      describeSystem();
    } else if (key === 'Enter' && renderer.selectedId !== null) {
      doAction({ type: 'jump', to: renderer.selectedId });
    } else if (key === 's' || key === 'S') doAction({ type: 'scan' });
    else if (key === 'c' || key === 'C') doAction({ type: 'chart' });
    else if (key === 'd' || key === 'D') {
      const legal = legalActions(state, galaxy);
      if (legal.some((a) => a.type === 'dockFuel')) doAction({ type: 'dockFuel' });
      else if (legal.some((a) => a.type === 'dockHull')) doAction({ type: 'dockHull' });
      else showToast('Docking needs charts: 2✦ for fuel, 3✦ for hull.', 'info');
    }
  },
});

function frame(now) {
  renderer.draw(state, now);
  requestAnimationFrame(frame);
}

refresh();
requestAnimationFrame(frame);

// ---- autotest + screenshot drivers --------------------------------------
const gameFacade = {
  canvas: ui.canvas,
  ui,
  get galaxy() { return galaxy; },
  getState: () => state,
  startGame,
  showToast,
};

if (shotKind) {
  stageShot(shotKind, gameFacade);
} else if (autotest) {
  ui.autotestStatus.hidden = false;
  ui.autotestStatus.textContent = 'AUTOTEST RUNNING';
  const plan = planWinningRun(galaxy);
  let i = 0;
  const stepOnce = () => {
    if (i >= plan.actions.length) {
      const won = state.status === 'win';
      window.__autotestResult = won ? 'win' : 'fail';
      ui.autotestStatus.textContent = won ? `AUTOTEST WIN score=${scoreOf(state)}` : `AUTOTEST FAIL status=${state.status}`;
      ui.status.textContent = ui.autotestStatus.textContent;
      return;
    }
    performAction(gameFacade, plan.actions[i]);
    i++;
    setTimeout(stepOnce, 30);
  };
  startGame();
  setTimeout(stepOnce, 60);
}
