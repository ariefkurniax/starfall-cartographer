// Starfall Cartographer — boot, screens, HUD wiring and the autotest driver.
// Rules live in ship.js, drawing in render.js; this file glues them to the DOM.
// v2 UI: slim title banner (map stays visible), right-hand event/end sheets,
// survey progress ring, a route planner with arrival-fuel verdicts, and
// action buttons that always explain their price or why they are disabled.

import { generateGalaxy, HOME_ID, ANOMALY_INFO } from './galaxy.js';
import {
  DOCK_FUEL_COST, DOCK_FUEL_GAIN, DOCK_HULL_COST, DOCK_HULL_GAIN, GOAL_CHARTED,
  MAX_FUEL, MAX_HULL, SCAN_CHART_BONUS, applyAction, chartPayout, chartedCount,
  createRun, gradeForScore, hazardDamage, legalActions, routeRecap, scoreOf,
  starsForScore,
} from './ship.js';
import { EVENT_DEFS, eventChoices, riddleFor } from './events.js';
import { MapRenderer } from './render.js';
import { attachInput } from './input.js';
import { planWinningRun, shortestPath } from './solver.js';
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
  chartPips: document.getElementById('chartPips'),
  scoreNum: document.getElementById('scoreNum'),
  gradeChip: document.getElementById('gradeChip'),
  currentName: document.getElementById('currentName'),
  progressRing: document.getElementById('progressRing'),
  progressText: document.getElementById('progressText'),
  progressNote: document.getElementById('progressNote'),
  systemInfo: document.getElementById('systemInfo'),
  planner: document.getElementById('planner'),
  log: document.getElementById('log'),
  toast: document.getElementById('toast'),
  status: document.getElementById('status'),
  seedLabel: document.getElementById('seedLabel'),
  titleBanner: document.getElementById('titleBanner'),
  eventOverlay: document.getElementById('eventOverlay'),
  eventTitle: document.getElementById('eventTitle'),
  eventWhere: document.getElementById('eventWhere'),
  eventBody: document.getElementById('eventBody'),
  eventRiddle: document.getElementById('eventRiddle'),
  eventChoices: document.getElementById('eventChoices'),
  eventShipNow: document.getElementById('eventShipNow'),
  endOverlay: document.getElementById('endOverlay'),
  endTitle: document.getElementById('endTitle'),
  endGrade: document.getElementById('endGrade'),
  endStars: document.getElementById('endStars'),
  endText: document.getElementById('endText'),
  endBreakdown: document.getElementById('endBreakdown'),
  endRoute: document.getElementById('endRoute'),
  endDiscoveries: document.getElementById('endDiscoveries'),
  helpOverlay: document.getElementById('helpOverlay'),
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
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 2800);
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
  const lines = [`<b>${here.name}</b>${here.id === HOME_ID ? ' — home berth (fuel tops up to 45)' : ''}`];
  if (here.id !== HOME_ID) {
    if (state.charted[here.id]) {
      lines.push('<span class="good">✓ Charted — gold ring on the map</span>');
    } else if (state.scanned[here.id]) {
      lines.push(`Charting pays <span class="good">+${chartPayout(state, here)}✦</span> (incl. +${SCAN_CHART_BONUS} mapped bonus)`);
    } else if (here.hazard > 0) {
      lines.push(`Charting pays +${here.chartYield}✦ — <span class="warn">⚠ ${here.hazardName}: unscanned charting −${hazardDamage(here.hazard)} hull</span>`);
    } else {
      lines.push(`Charting pays +${here.chartYield}✦ · scan first for +${SCAN_CHART_BONUS}✦ bonus`);
    }
    if (here.anomaly) {
      lines.push(state.scanned[here.id]
        ? `Anomaly ${ANOMALY_INFO[here.anomaly].icon} ${ANOMALY_INFO[here.anomaly].label} — collected`
        : 'Anomaly: unscanned — press Scan to reveal it');
    }
    if (here.hazard > 0) {
      lines.push(state.scanned[here.id]
        ? `<span class="good">${here.hazardName} mapped safe ✓</span>`
        : `<span class="warn">${here.hazardName} unmapped — scan to make charting safe</span>`);
    }
    if (here.eventType && !state.eventDone[here.id] && !state.pendingEvent) {
      lines.push(`Signal: ${EVENT_DEFS[here.eventType].icon} ${EVENT_DEFS[here.eventType].title} unresolved`);
    }
  } else {
    lines.push(chartedCount(state) >= GOAL_CHARTED ? '<span class="good">Survey complete — welcome home!</span>' : 'Click a pulsing system to jump outward.');
  }
  ui.systemInfo.innerHTML = lines.join('<br>');
}

function describePlanner() {
  const focusId = renderer.hoverId ?? renderer.selectedId;
  const homeCost = shortestPath(galaxy, state.current, HOME_ID).cost;
  const head = '<span class="ptitle">Route planner</span><br>';
  if (state.status === 'win') {
    ui.planner.innerHTML = `${head}<b>Survey complete — grade ${gradeForScore(scoreOf(state))}, score ${scoreOf(state)}.</b> The gold route is your voyage. New survey to chase S (5200).`;
    return;
  }
  if (state.status === 'lose') {
    ui.planner.innerHTML = `${head}The Starfall is lost. Start a new survey — scan before you chart, and keep a fuel reserve for the trip home.`;
    return;
  }
  if (state.pendingEvent) {
    ui.planner.innerHTML = `${head}Resolve the event first — then plan your next jump.`;
    return;
  }
  if (focusId === null || focusId === state.current) {
    ui.planner.innerHTML = `${head}Hover or arrow-key a pulsing system to preview its jump. Home is <b>${homeCost} fuel</b> away.`;
    return;
  }
  const target = galaxy.systems[focusId];
  const edge = (galaxy.adjacency[state.current] ?? []).find((n) => n.to === focusId);
  if (!edge) {
    const path = shortestPath(galaxy, state.current, focusId);
    ui.planner.innerHTML = `${head}<b>${target.name}</b>: no direct route — ${path.path.length - 1} jumps, <b>${path.cost} fuel</b> total. Home is ${homeCost} fuel away.`;
    return;
  }
  const arrival = state.fuel - edge.cost;
  const homeFromTarget = shortestPath(galaxy, focusId, HOME_ID).cost;
  const payout = target.id !== HOME_ID && !state.charted[target.id] ? chartPayout(state, target) : 0;
  const chartsAfter = state.charts + payout;
  const dockFuel = Math.floor(chartsAfter / DOCK_FUEL_COST) * DOCK_FUEL_GAIN;
  let verdict;
  let verdictClass;
  if (arrival < 0) {
    verdict = 'CAN’T AFFORD';
    verdictClass = 'risky';
  } else if (arrival >= homeFromTarget) {
    verdict = 'SAFE — can still get home';
    verdictClass = 'safe';
  } else if (arrival + dockFuel >= homeFromTarget) {
    verdict = 'TIGHT — dock charts for fuel';
    verdictClass = 'tight';
  } else {
    verdict = 'RISKY — may strand you';
    verdictClass = 'risky';
  }
  const bits = [`<b>${target.name}</b>: jump <b>−${edge.cost} fuel</b> → arrive with <b>${arrival}</b>`];
  if (target.id === HOME_ID) bits.push('home berth tops fuel to 45');
  else if (state.charted[target.id]) bits.push('already charted ✓');
  else bits.push(`chart <b>+${payout}✦</b>${state.scanned[target.id] ? ' (mapped)' : ''}`);
  if (target.hazard > 0 && !state.charted[target.id]) {
    bits.push(state.scanned[target.id] ? `${target.hazardName} mapped ✓` : `<span style="color:#ffb3c1">⚠ ${target.hazardName}: scan first</span>`);
  }
  if (target.eventType && !state.eventDone[target.id]) bits.push(`${EVENT_DEFS[target.eventType].icon} ${EVENT_DEFS[target.eventType].title}`);
  bits.push(`home ${homeFromTarget} fuel`);
  ui.planner.innerHTML = `${head}${bits.join(' · ')}<span class="verdict ${verdictClass}">${verdict}</span>`;
}

function buttonSub(btn, main, sub, subClass = '') {
  btn.innerHTML = `${main}<small class="${subClass}">${sub}</small>`;
}

function refreshButtons(legal, playing) {
  const can = (type) => legal.some((a) => a.type === type);
  const here = galaxy.systems[state.current];
  ui.scanBtn.disabled = !(playing && can('scan'));
  if (can('scan')) {
    buttonSub(ui.scanBtn, '◎ Scan (S)', here.hazard > 0 ? `Reveal anomaly · maps ⚠ ${here.hazardName} safe · +${SCAN_CHART_BONUS}✦ bonus` : `Reveal anomaly · +${SCAN_CHART_BONUS}✦ chart bonus`, 'good');
  } else if (state.pendingEvent) buttonSub(ui.scanBtn, '◎ Scan (S)', 'Event first');
  else if (here.id === HOME_ID) buttonSub(ui.scanBtn, '◎ Scan (S)', 'Nothing to scan here');
  else buttonSub(ui.scanBtn, '◎ Scan (S)', 'Scanned ✓ collected');

  ui.chartBtn.disabled = !(playing && can('chart'));
  if (can('chart')) {
    if (state.scanned[here.id]) buttonSub(ui.chartBtn, '✦ Chart (C)', `Pays +${chartPayout(state, here)}✦ incl. +${SCAN_CHART_BONUS} mapped bonus`, 'good');
    else if (here.hazard > 0) buttonSub(ui.chartBtn, '✦ Chart (C)', `Pays +${here.chartYield}✦ — ⚠ unscanned hazard −${hazardDamage(here.hazard)} hull!`, 'warn');
    else buttonSub(ui.chartBtn, '✦ Chart (C)', `Pays +${here.chartYield}✦ · scan first for +${SCAN_CHART_BONUS}✦`);
  } else if (state.pendingEvent) buttonSub(ui.chartBtn, '✦ Chart (C)', 'Event first');
  else if (here.id === HOME_ID) buttonSub(ui.chartBtn, '✦ Chart (C)', 'Can’t chart Home');
  else buttonSub(ui.chartBtn, '✦ Chart (C)', 'Charted ✓ gold ring');

  ui.dockFuelBtn.disabled = !(playing && can('dockFuel'));
  if (can('dockFuel')) buttonSub(ui.dockFuelBtn, `⛽ Fuel: ${DOCK_FUEL_COST}✦ → +${DOCK_FUEL_GAIN}`, `Costs ${DOCK_FUEL_COST * 100} score`);
  else if (state.fuel >= MAX_FUEL) buttonSub(ui.dockFuelBtn, `⛽ Fuel: ${DOCK_FUEL_COST}✦ → +${DOCK_FUEL_GAIN}`, 'Tank full');
  else buttonSub(ui.dockFuelBtn, `⛽ Fuel: ${DOCK_FUEL_COST}✦ → +${DOCK_FUEL_GAIN}`, `Need ${DOCK_FUEL_COST}✦ · have ${state.charts}✦`);

  ui.dockHullBtn.disabled = !(playing && can('dockHull'));
  if (can('dockHull')) buttonSub(ui.dockHullBtn, `✚ Hull: ${DOCK_HULL_COST}✦ → +${DOCK_HULL_GAIN}`, `Costs ${DOCK_HULL_COST * 100} score`);
  else if (state.hull >= MAX_HULL) buttonSub(ui.dockHullBtn, `✚ Hull: ${DOCK_HULL_COST}✦ → +${DOCK_HULL_GAIN}`, 'Hull perfect');
  else buttonSub(ui.dockHullBtn, `✚ Hull: ${DOCK_HULL_COST}✦ → +${DOCK_HULL_GAIN}`, `Need ${DOCK_HULL_COST}✦ · have ${state.charts}✦`);
}

function refresh() {
  ui.fuelNum.textContent = state.fuel;
  ui.hullNum.textContent = state.hull;
  ui.fuelFill.style.width = `${(state.fuel / MAX_FUEL) * 100}%`;
  ui.hullFill.style.width = `${(state.hull / MAX_HULL) * 100}%`;
  ui.fuelFill.classList.toggle('low', state.fuel <= 20);
  ui.hullFill.classList.toggle('low', state.hull <= 30);
  ui.chartsNum.textContent = state.charts;
  const charted = chartedCount(state);
  ui.chartedNum.textContent = `${charted}/${GOAL_CHARTED}`;
  [...ui.chartPips.children].forEach((pip, i) => pip.classList.toggle('on', i < charted));
  ui.scoreNum.textContent = screen === 'title' ? 0 : scoreOf(state);
  const circumference = 163.4;
  ui.progressRing.style.strokeDashoffset = String(circumference * (1 - charted / GOAL_CHARTED));
  ui.progressText.textContent = `${charted}/${GOAL_CHARTED}`;
  if (state.status === 'win') {
    ui.progressNote.innerHTML = `Survey complete! Final grade <b>${gradeForScore(scoreOf(state))}</b> · score <b>${scoreOf(state)}</b>.`;
    ui.gradeChip.textContent = `FINAL GRADE ${gradeForScore(scoreOf(state))}`;
  } else if (charted >= GOAL_CHARTED) {
    const homeCost = shortestPath(galaxy, state.current, HOME_ID).cost;
    ui.progressNote.innerHTML = `<b>Survey complete — fly home!</b> Home is <b>${homeCost} fuel</b> away (follow the dashed gold path). Docking home now = grade <b>${gradeForScore(scoreOf(state))}</b>.`;
    ui.gradeChip.textContent = `HOME NOW = GRADE ${gradeForScore(scoreOf(state))}`;
  } else {
    ui.progressNote.innerHTML = `Chart <b>${GOAL_CHARTED - charted} more</b>, then fly home. Score <b>${scoreOf(state)}</b> — S needs 5200.`;
    ui.gradeChip.textContent = `SURVEY ${charted}/${GOAL_CHARTED} · SCORE ${scoreOf(state)}`;
  }
  renderer.interactive = (screen === 'play' && !state.pendingEvent) || screen === 'title';
  ui.currentName.textContent = galaxy.systems[state.current].name;
  ui.seedLabel.textContent = seed;
  const legal = legalActions(state, galaxy);
  const playing = screen === 'play' && state.status === 'playing' && !renderer.flying;
  refreshButtons(legal, playing);
  ui.log.innerHTML = state.log
    .slice(-5)
    .map((e) => `<li class="${e.kind}">${e.text}</li>`)
    .join('');
  ui.log.scrollTop = ui.log.scrollHeight;
  refreshSelection();
  describeSystem();
  describePlanner();
  // Event sheet.
  if (state.pendingEvent && screen === 'play') {
    const def = EVENT_DEFS[state.pendingEvent];
    const here = galaxy.systems[state.current];
    ui.eventTitle.textContent = `${def.icon} ${def.title}`;
    ui.eventWhere.textContent = `at ${here.name} · ${here.hazardName}${state.scanned[here.id] ? ' (mapped)' : ''}`;
    ui.eventBody.textContent = def.body;
    ui.eventRiddle.textContent = state.pendingEvent === 'beacon' ? riddleFor(here).prompt : '';
    ui.eventChoices.innerHTML = '';
    for (const choice of eventChoices(state.pendingEvent, here)) {
      const btn = document.createElement('button');
      btn.dataset.choice = choice.id;
      const tags = (choice.tags ?? []).map((t) => `<span class="tag ${t.tone}">${t.text}</span>`).join('');
      btn.innerHTML = `${choice.label}<small>${choice.detail}</small><span class="tags">${tags}</span>`;
      btn.addEventListener('click', () => doAction({ type: 'event', choice: choice.id }));
      ui.eventChoices.appendChild(btn);
    }
    ui.eventShipNow.innerHTML = `Starfall now: <b>⛽ ${state.fuel} fuel</b> · <b>✚ ${state.hull} hull</b> · <b>✦ ${state.charts} charts</b> · charted <b>${charted}/${GOAL_CHARTED}</b>. After this: scan + chart ${here.name} (+${chartPayout(state, here)}✦).`;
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
    ui.endGrade.textContent = gradeForScore(score);
    ui.endStars.innerHTML = '★★★'.slice(0, stars) + `<span class="off">${'★★★'.slice(stars)}</span>`;
    ui.endText.textContent = `Grade ${gradeForScore(score)} — you charted ${chartedCount(state)} systems and brought the Starfall home. Best score: ${bestScore()}.`;
    sfx.win();
  } else {
    ui.endGrade.textContent = '✕';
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
  ui.endRoute.innerHTML = `<b>Your route (gold on the map):</b> ${routeRecap(state, galaxy).join(' → ')}`;
  ui.endDiscoveries.innerHTML = `<b>Discoveries logged:</b> ${state.discoveries.length} — every scan, chart and event is in the discovery log.`;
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
  if (action.type === 'scan') {
    renderer.ping(state.current);
    const here = galaxy.systems[state.current];
    renderer.floatText(state.current, `◎ ${ANOMALY_INFO[here.anomaly].effect.toUpperCase()}`, '#aef3ff');
  }
  if (action.type === 'chart' && state.lastFeedback?.payout) {
    renderer.stamp(state.current, state.lastFeedback.payout);
  }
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
      if (edge && edge.cost > state.fuel) showToast(`Not enough fuel: that jump costs ${edge.cost} fuel. Dock charts or pick a cheaper route.`, 'bad');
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
  ui.titleBanner.hidden = true;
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
  ui.titleBanner.hidden = true;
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
    describePlanner();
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
      describePlanner();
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
  renderer,
  get galaxy() { return galaxy; },
  getState: () => state,
  startGame,
  showToast,
  refresh,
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
