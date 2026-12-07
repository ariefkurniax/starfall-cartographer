// Starfall Cartographer — boot, screens, HUD wiring and the autotest driver.
// Rules live in ship.js, drawing in render.js/viewport.js; this file glues
// them to the DOM. v4 UI: hero title over a giant showcase world, a cockpit
// viewport with the current planet large, a campaign objective tracker, the
// crew strip, the contracts board, cargo + upgrade HUD, illustrated event
// sheets, a route planner with arrival-fuel verdicts, and action buttons
// that always explain their price or why they are disabled.

import { CARGO_INFO, generateGalaxy, HOME_ID, ANOMALY_INFO, WONDER_DEFS, regionName } from './galaxy.js';
import {
  CARGO_CAP, CREW_DEFS, DOCK_FUEL_COST, DOCK_FUEL_GAIN, DOCK_HULL_COST,
  GOAL_CHARTED, MAX_FUEL, MAX_HULL, SCORE_S, UPGRADE_DEFS, WONDER_SCAN_BONUS,
  applyAction, chapterStatus, chartPayout, chartedCount, contractStatus,
  createRun, dockHullGain, effectiveJumpCost, gradeForScore, hazardDamage,
  jumpDiscount, legalActions, routeRecap, scanBonus, scoreOf, starsForScore,
  worldsSurveyed,
} from './ship.js';
import { EVENT_DEFS, eventChoices, riddleFor } from './events.js';
import { MapRenderer } from './render.js';
import { drawEventArt, drawViewportScene } from './viewport.js';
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
  cargoNum: document.getElementById('cargoNum'),
  cargoIcons: document.getElementById('cargoIcons'),
  viewport: document.getElementById('viewport'),
  viewportCaption: document.getElementById('viewportCaption'),
  eventArt: document.getElementById('eventArt'),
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
  relightBtn: document.getElementById('relightBtn'),
  objectiveTitle: document.getElementById('objectiveTitle'),
  objectiveText: document.getElementById('objectiveText'),
  galaxyStats: document.getElementById('galaxyStats'),
  crewStrip: document.getElementById('crewStrip'),
  contractsList: document.getElementById('contractsList'),
  sellBtn: document.getElementById('sellBtn'),
  dockFuelBtn: document.getElementById('dockFuelBtn'),
  dockHullBtn: document.getElementById('dockHullBtn'),
  upgradeBtns: {
    engine: document.getElementById('engineBtn'),
    scanner: document.getElementById('scannerBtn'),
    plating: document.getElementById('platingBtn'),
  },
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
const viewportCtx = ui.viewport.getContext('2d');
const eventArtCtx = ui.eventArt.getContext('2d');

/** The title hero world: a ringed wonder if the galaxy has one, else any wonder. */
function pickShowcase(g) {
  const wonders = g.systems.filter((s) => s.wonder);
  const ringed = wonders.find((s) => s.planetType === 'ringed');
  if (ringed) return ringed.id;
  if (wonders.length) return wonders[0].id;
  const anyRinged = g.systems.find((s) => s.planetType === 'ringed');
  return anyRinged ? anyRinged.id : HOME_ID;
}
renderer.showcaseId = pickShowcase(galaxy);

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

const PLANET_LABELS = {
  station: 'home station', ringed: 'ringed world', banded: 'banded world',
  cratered: 'cratered world', icy: 'ice world', lava: 'lava world',
  terran: 'terran world', gas: 'gas giant',
};

function describeViewport() {
  const here = galaxy.systems[state.current];
  const bits = [`<b>${here.name}</b>${here.id === HOME_ID ? ' — home station' : ''}`];
  bits.push(`${regionName(here.region)} · ${here.worlds} world${here.worlds > 1 ? 's' : ''}`);
  if (here.beacon) {
    bits.push(state.beaconLit ? '<span class="good">★ Core Beacon lit ✓</span>' : state.charted[here.id] ? '<span class="good">★ Core Beacon — press Relight (B)</span>' : '★ Core Beacon — chart this system, then relight');
  }
  if (here.wonder) {
    bits.push(state.codex.includes(here.wonder)
      ? `<span class="good">✧ ${WONDER_DEFS[here.wonder].name} logged ✓</span>`
      : `✧ ${WONDER_DEFS[here.wonder].name} — scan to log (+${WONDER_SCAN_BONUS}✦)`);
  }
  if (here.hazard > 0) {
    bits.push(state.scanned[here.id]
      ? `<span class="good">${here.hazard === 2 ? 'reef' : 'debris'} mapped ✓</span>`
      : `<span class="warn">⚠ ${here.hazard === 2 ? 'reef' : 'debris'} unmapped</span>`);
  } else if (here.id !== HOME_ID) {
    bits.push('calm space');
  }
  if (here.cargo && here.id !== HOME_ID) {
    const info = CARGO_INFO[here.cargo.type];
    bits.push(state.cargoCollected[here.id]
      ? `<span class="good">▦ ${info.label} loaded ✓</span>`
      : `▦ ${info.label} ×${here.cargo.units} to load`);
  }
  ui.viewportCaption.innerHTML = bits.join(' · ');
}

function describeSystem() {
  const here = galaxy.systems[state.current];
  const lines = [`<b>${here.name}</b>${here.id === HOME_ID ? ' — home berth (fuel tops up to 45)' : ` — ${regionName(here.region)} · ${here.worlds} worlds`}`];
  if (here.beacon) {
    lines.push(state.beaconLit ? '<span class="good">★ Core Beacon lit — fly home!</span>' : state.charted[here.id] ? '<span class="good">★ Core Beacon charted — press Relight (B)</span>' : '★ Core Beacon stands here — chart this system, then relight it');
  }
  if (here.id !== HOME_ID) {
    if (state.charted[here.id]) {
      lines.push('<span class="good">✓ Charted — gold ring on the map</span>');
    } else if (state.scanned[here.id]) {
      lines.push(`Charting pays <span class="good">+${chartPayout(state, here)}✦</span> (incl. +${scanBonus(state)} mapped bonus${here.wonder ? ' + wonder' : ''})`);
    } else if (here.hazard > 0) {
      lines.push(`Chart +${chartPayout(state, here)}✦ — <span class="warn">⚠ unscanned ${here.hazardName.toLowerCase()} −${hazardDamage(here.hazard, Boolean(state.upgrades.plating))} hull</span>`);
    } else {
      lines.push(`Charting pays +${chartPayout(state, here)}✦ · scan first for +${scanBonus(state)}✦ bonus`);
    }
    const cargoBit = here.cargo
      ? (state.cargoCollected[here.id]
        ? `${CARGO_INFO[here.cargo.type].icon} ${CARGO_INFO[here.cargo.type].label} ✓`
        : `${CARGO_INFO[here.cargo.type].icon} ${CARGO_INFO[here.cargo.type].label} ×${here.cargo.units} to load`)
      : null;
    const wonderBit = here.wonder
      ? (state.codex.includes(here.wonder)
        ? `<span class="good">✧ ${WONDER_DEFS[here.wonder].name} logged</span>`
        : `✧ ${WONDER_DEFS[here.wonder].name} — scan logs it (+${WONDER_SCAN_BONUS}✦)`)
      : null;
    const anomalyBit = here.anomaly && !state.scanned[here.id] ? 'Anomaly unscanned' : null;
    const detailBits = [cargoBit, wonderBit, anomalyBit].filter(Boolean);
    if (detailBits.length) lines.push(detailBits.join(' · '));
    if (here.eventType && !state.eventDone[here.id] && !state.pendingEvent) {
      lines.push(`Signal: ${EVENT_DEFS[here.eventType].icon} ${EVENT_DEFS[here.eventType].title} unresolved`);
    }
  } else if (chartedCount(state) >= GOAL_CHARTED && state.beaconLit) {
    lines.push('<span class="good">Survey complete — welcome home!</span>');
  } else if (chartedCount(state) >= GOAL_CHARTED) {
    lines.push(`Survey drawn — now voyage to <b>${galaxy.systems[galaxy.beaconId].name}</b> and relight the ★ Core Beacon (follow the cyan guide).`);
  } else {
    lines.push('Click a pulsing system to jump outward. Sell cargo and fit upgrades right here at dock.');
  }
  ui.systemInfo.innerHTML = lines.join('<br>');
}

function describePlanner() {
  const focusId = renderer.hoverId ?? renderer.selectedId;
  const discount = jumpDiscount(state);
  const homeCost = shortestPath(galaxy, state.current, HOME_ID, discount).cost;
  const beaconCost = shortestPath(galaxy, state.current, galaxy.beaconId, discount).cost;
  const head = '<span class="ptitle">Route planner</span><br>';
  if (state.status === 'win') {
    ui.planner.innerHTML = `${head}<b>Survey complete — grade ${gradeForScore(scoreOf(state))}, score ${scoreOf(state)}.</b> New survey to chase S (${SCORE_S}).`;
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
    const beaconBit = state.beaconLit ? '★ beacon lit ✓' : `★ beacon at <b>${galaxy.systems[galaxy.beaconId].name}</b> is <b>${beaconCost} fuel</b> away`;
    ui.planner.innerHTML = `${head}Hover or arrow-key a pulsing system to preview its jump. Home is <b>${homeCost} fuel</b> away · ${beaconBit}.`;
    return;
  }
  const target = galaxy.systems[focusId];
  const edge = (galaxy.adjacency[state.current] ?? []).find((n) => n.to === focusId);
  if (!edge) {
    const path = shortestPath(galaxy, state.current, focusId, discount);
    ui.planner.innerHTML = `${head}<b>${target.name}</b>: no direct route — ${path.path.length - 1} jumps, <b>${path.cost} fuel</b> total. Home is ${homeCost} fuel away.`;
    return;
  }
  const jumpCost = effectiveJumpCost(state, edge.cost);
  const arrival = state.fuel - jumpCost;
  const homeFromTarget = shortestPath(galaxy, focusId, HOME_ID, discount).cost;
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
  const bits = [`<b>${target.name}</b>: <b>−${jumpCost}⛽</b> → <b>${arrival}</b> left`];
  if (target.beacon) bits.push(state.beaconLit ? '★ beacon lit ✓' : '★ CORE BEACON — chart + relight');
  if (target.id === HOME_ID) bits.push('home berth tops fuel to 45');
  else if (state.charted[target.id]) bits.push('already charted ✓');
  else bits.push(`chart <b>+${payout}✦</b>${state.scanned[target.id] ? ' (mapped)' : ''}`);
  if (target.wonder && !state.codex.includes(target.wonder)) bits.push(`✧ ${WONDER_DEFS[target.wonder].name} +${WONDER_SCAN_BONUS}✦`);
  if (target.cargo && !state.cargoCollected[target.id]) bits.push(`▦ ${CARGO_INFO[target.cargo.type].label} ×${target.cargo.units}`);
  if (target.hazard > 0 && !state.charted[target.id]) {
    const hazardShort = target.hazard === 2 ? 'reef' : 'debris';
    bits.push(state.scanned[target.id] ? `${hazardShort} mapped ✓` : `<span style="color:#ffb3c1">⚠ ${hazardShort} — scan!</span>`);
  }
  if (target.eventType && !state.eventDone[target.id]) bits.push(`${EVENT_DEFS[target.eventType].icon} ${EVENT_DEFS[target.eventType].title}`);
  if (verdictClass !== 'safe') bits.push(`home ${homeFromTarget} fuel`);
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
    const cargoBit = here.cargo ? ` · ▦ ${CARGO_INFO[here.cargo.type].label} ×${here.cargo.units}` : '';
    const wonderBit = here.wonder ? ` · ✧ ${WONDER_DEFS[here.wonder].name}` : '';
    buttonSub(ui.scanBtn, '◎ Scan (S)', (here.hazard > 0 ? `Maps hazard safe · +${scanBonus(state)}✦` : `Reveal anomaly · +${scanBonus(state)}✦`) + cargoBit + wonderBit, 'good');
  } else if (state.pendingEvent) buttonSub(ui.scanBtn, '◎ Scan (S)', 'Event first');
  else if (here.id === HOME_ID) buttonSub(ui.scanBtn, '◎ Scan (S)', 'Nothing to scan here');
  else buttonSub(ui.scanBtn, '◎ Scan (S)', 'Scanned ✓ collected');

  ui.relightBtn.disabled = !(playing && can('relight'));
  if (can('relight')) buttonSub(ui.relightBtn, '★ Relight (B)', 'Light the Core Beacon!', 'good');
  else if (state.beaconLit) buttonSub(ui.relightBtn, '★ Beacon lit ✓', 'Fly home!', 'good');
  else if (state.pendingEvent) buttonSub(ui.relightBtn, '★ Relight (B)', 'Event first');
  else if (here.beacon) buttonSub(ui.relightBtn, '★ Relight (B)', 'Chart here first');
  else buttonSub(ui.relightBtn, '★ Relight (B)', `At ${galaxy.systems[galaxy.beaconId].name}`);

  ui.chartBtn.disabled = !(playing && can('chart'));
  if (can('chart')) {
    if (state.scanned[here.id]) buttonSub(ui.chartBtn, '✦ Chart (C)', `Pays +${chartPayout(state, here)}✦ (mapped +${scanBonus(state)})`, 'good');
    else if (here.hazard > 0) buttonSub(ui.chartBtn, '✦ Chart (C)', `Pays +${chartPayout(state, here)}✦ — ⚠ hazard −${hazardDamage(here.hazard, Boolean(state.upgrades.plating))} hull!`, 'warn');
    else buttonSub(ui.chartBtn, '✦ Chart (C)', `Pays +${chartPayout(state, here)}✦ · scan for +${scanBonus(state)}✦`);
  } else if (state.pendingEvent) buttonSub(ui.chartBtn, '✦ Chart (C)', 'Event first');
  else if (here.id === HOME_ID) buttonSub(ui.chartBtn, '✦ Chart (C)', 'Can’t chart Home');
  else buttonSub(ui.chartBtn, '✦ Chart (C)', 'Charted ✓ gold ring');

  ui.sellBtn.disabled = !(playing && can('sellCargo'));
  if (can('sellCargo')) {
    const gainCharts = state.cargo.reduce((sum, u) => sum + CARGO_INFO[u.type].charts, 0);
    const gainFuel = state.cargo.reduce((sum, u) => sum + CARGO_INFO[u.type].fuel, 0);
    buttonSub(ui.sellBtn, '▦ Sell (X)', `${state.cargo.length}/${CARGO_CAP} → +${gainCharts}✦${gainFuel ? ` +${gainFuel}⛽` : ''}`, 'good');
  } else if (state.pendingEvent) buttonSub(ui.sellBtn, '▦ Sell (X)', 'Event first');
  else buttonSub(ui.sellBtn, '▦ Sell (X)', 'Hold empty');

  ui.dockFuelBtn.disabled = !(playing && can('dockFuel'));
  if (can('dockFuel')) buttonSub(ui.dockFuelBtn, `⛽ Fuel ${DOCK_FUEL_COST}✦`, `+${DOCK_FUEL_GAIN} fuel`);
  else if (state.fuel >= MAX_FUEL) buttonSub(ui.dockFuelBtn, `⛽ Fuel ${DOCK_FUEL_COST}✦`, 'Tank full');
  else buttonSub(ui.dockFuelBtn, `⛽ Fuel ${DOCK_FUEL_COST}✦`, `Need ${DOCK_FUEL_COST}✦`);

  ui.dockHullBtn.disabled = !(playing && can('dockHull'));
  if (can('dockHull')) buttonSub(ui.dockHullBtn, `✚ Hull ${DOCK_HULL_COST}✦`, `+${dockHullGain(state)} hull (Bram)`);
  else if (state.hull >= MAX_HULL) buttonSub(ui.dockHullBtn, `✚ Hull ${DOCK_HULL_COST}✦`, 'Hull perfect');
  else buttonSub(ui.dockHullBtn, `✚ Hull ${DOCK_HULL_COST}✦`, `Need ${DOCK_HULL_COST}✦`);

  const shortBlurb = { engine: 'jumps −2 fuel', scanner: 'scan bonus +1✦', plating: 'damage halved' };
  for (const [id, def] of Object.entries(UPGRADE_DEFS)) {
    const btn = ui.upgradeBtns[id];
    const canBuy = legal.some((a) => a.type === 'upgrade' && a.id === id);
    btn.disabled = !(playing && canBuy);
    btn.classList.toggle('fitted', Boolean(state.upgrades[id]));
    if (state.upgrades[id]) buttonSub(btn, `${def.icon} ${def.name} ✓`, shortBlurb[id], 'good');
    else if (canBuy) buttonSub(btn, `${def.icon} ${def.name} ${def.cost}✦`, shortBlurb[id], 'good');
    else if (state.pendingEvent) buttonSub(btn, `${def.icon} ${def.name} ${def.cost}✦`, 'Event first');
    else buttonSub(btn, `${def.icon} ${def.name} ${def.cost}✦`, `Need ${def.cost}✦`);
  }
}

function refresh() {
  ui.fuelNum.textContent = state.fuel;
  ui.hullNum.textContent = state.hull;
  ui.fuelFill.style.width = `${(state.fuel / MAX_FUEL) * 100}%`;
  ui.hullFill.style.width = `${(state.hull / MAX_HULL) * 100}%`;
  ui.fuelFill.classList.toggle('low', state.fuel <= 20);
  ui.hullFill.classList.toggle('low', state.hull <= 30);
  ui.chartsNum.textContent = state.charts;
  ui.cargoNum.textContent = `${state.cargo.length}/${CARGO_CAP}`;
  ui.cargoIcons.textContent = state.cargo.map((u) => CARGO_INFO[u.type].icon).join(' ') || '—';
  const charted = chartedCount(state);
  ui.chartedNum.textContent = charted > GOAL_CHARTED ? `${charted}★` : `${charted}/${GOAL_CHARTED}`;
  [...ui.chartPips.children].forEach((pip, i) => pip.classList.toggle('on', i < charted));
  ui.scoreNum.textContent = screen === 'title' ? 0 : scoreOf(state);
  const circumference = 163.4;
  ui.progressRing.style.strokeDashoffset = String(circumference * (1 - Math.min(charted, GOAL_CHARTED) / GOAL_CHARTED));
  ui.progressText.textContent = charted > GOAL_CHARTED ? `${charted}★` : `${charted}/${GOAL_CHARTED}`;
  if (state.status === 'win') {
    ui.progressNote.innerHTML = `Survey complete! Final grade <b>${gradeForScore(scoreOf(state))}</b> · score <b>${scoreOf(state)}</b>.`;
    ui.gradeChip.textContent = `FINAL GRADE ${gradeForScore(scoreOf(state))}`;
  } else if (charted >= GOAL_CHARTED && state.beaconLit) {
    const homeCost = shortestPath(galaxy, state.current, HOME_ID, jumpDiscount(state)).cost;
    ui.progressNote.innerHTML = `<b>★ Beacon lit — fly home!</b> Home is <b>${homeCost} fuel</b> away (follow the dashed gold path). Docking home now = grade <b>${gradeForScore(scoreOf(state))}</b>.`;
    ui.gradeChip.textContent = `HOME NOW = GRADE ${gradeForScore(scoreOf(state))}`;
  } else if (charted >= GOAL_CHARTED) {
    const beaconCost = shortestPath(galaxy, state.current, galaxy.beaconId, jumpDiscount(state)).cost;
    ui.progressNote.innerHTML = `<b>Survey drawn — relight the ★ Core Beacon</b> at <b>${galaxy.systems[galaxy.beaconId].name}</b>, <b>${beaconCost} fuel</b> away (cyan guide), then fly home.`;
    ui.gradeChip.textContent = `BEACON PHASE · SCORE ${scoreOf(state)}`;
  } else {
    ui.progressNote.innerHTML = `Chart <b>${GOAL_CHARTED - charted} more</b> · relight ★ · fly home · S needs ${SCORE_S}.`;
    ui.gradeChip.textContent = `SURVEY ${Math.min(charted, GOAL_CHARTED)}/${GOAL_CHARTED} · SCORE ${scoreOf(state)}`;
  }
  // Campaign objective tracker + galaxy stats.
  const camp = chapterStatus(state, galaxy);
  ui.objectiveTitle.textContent = camp.chapter ? `★ ${camp.chapter.name} · +${camp.chapter.reward}✦ · ${camp.doneCount}/${camp.total}` : '★ Campaign complete';
  ui.objectiveText.innerHTML = camp.chapter
    ? `${camp.chapter.goal} — <b>${camp.progressText}</b>`
    : 'All four chapters done — bring her home.';
  ui.galaxyStats.textContent = `${galaxy.systems.length} systems · ${galaxy.totalWorlds} worlds · 3 reaches · ★ beacon at ${galaxy.systems[galaxy.beaconId].name}`;
  // Crew strip (static skills, always aboard).
  ui.crewStrip.innerHTML = CREW_DEFS.map((c) => `<div class="crewChip"><span class="avatar">${c.initials}</span><span class="cwho"><span class="cname">${c.name}</span><span class="cbonus">${c.role} · ${c.bonus}</span></span></div>`).join('');
  // Contracts board.
  ui.contractsList.innerHTML = contractStatus(state, galaxy).map(({ def, done, progressText }) => `<li class="${done ? 'done' : ''}">${done ? '✓' : '⚖'} <b>${def.name}</b> — ${def.goal} <span class="creward">+${def.reward}✦</span> <span class="cprog">${done ? 'paid ✓' : progressText}</span></li>`).join('');
  renderer.titleMode = screen === 'title';
  renderer.interactive = (screen === 'play' && !state.pendingEvent) || screen === 'title';
  ui.currentName.textContent = galaxy.systems[state.current].name;
  ui.seedLabel.textContent = seed;
  const legal = legalActions(state, galaxy);
  const playing = screen === 'play' && state.status === 'playing' && !renderer.flying;
  refreshButtons(legal, playing);
  ui.log.innerHTML = state.log
    .slice(-4)
    .map((e) => `<li class="${e.kind}">${e.text}</li>`)
    .join('');
  refreshSelection();
  describeViewport();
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
    ui.eventShipNow.innerHTML = `Starfall now: <b>⛽ ${state.fuel} fuel</b> · <b>✚ ${state.hull} hull</b> · <b>✦ ${state.charts} charts</b> · <b>▦ cargo ${state.cargo.length}/${CARGO_CAP}</b> · charted <b>${charted}/${GOAL_CHARTED}</b>. After this: scan + chart ${here.name} (+${chartPayout(state, here)}✦).`;
    ui.eventOverlay.hidden = false;
  } else {
    ui.eventOverlay.hidden = true;
  }
  // End screens.
  if (state.status !== 'playing' && screen === 'play') {
    screen = 'end';
    showEnd();
  }
  // Scroll the discovery log last, after every sibling panel has taken
  // its final height, and snap to whole entries: the newest entry sits
  // flush with the panel bottom and no line is ever half-cut.
  snapLog();
}

function snapLog() {
  const ul = ui.log;
  const lis = [...ul.children];
  if (!lis.length) return;
  // Whole lines only: scrolling alone cannot always flush the newest
  // entry with the panel bottom AND align the top cut to a line
  // boundary (the browser clamps scrollTop), so pad the bottom by the
  // few pixels that make both true at once.
  ul.style.paddingBottom = '6px';
  ul.scrollTop = ul.scrollHeight;
  if (ul.scrollHeight <= ul.clientHeight) { ul.scrollTop = 0; return; }
  const maxScroll = ul.scrollHeight - ul.clientHeight;
  const ulTop = ul.getBoundingClientRect().top;
  const lineH = parseFloat(getComputedStyle(ul).lineHeight) || 16;
  let extra = Infinity;
  for (const li of lis) {
    const rect = li.getBoundingClientRect();
    const top = rect.top - ulTop + ul.scrollTop - ul.clientTop;
    const lines = Math.max(1, Math.round((rect.height - 4) / lineH));
    // Valid top cuts: the entry's own top (with panel padding), or any
    // line-box top inside it (flush) — anything between slices a line.
    const boundaries = [top - 6];
    for (let k = 0; k < lines; k++) boundaries.push(top + 2 + k * lineH);
    for (const boundary of boundaries) {
      if (boundary >= maxScroll && boundary - maxScroll < extra) extra = boundary - maxScroll;
    }
  }
  if (!Number.isFinite(extra)) extra = 0;
  ul.style.paddingBottom = `${6 + extra}px`;
  ul.scrollTop = ul.scrollHeight;
}

window.addEventListener('resize', snapLog);

function showEnd() {
  const score = scoreOf(state);
  const won = state.status === 'win';
  if (won) saveBest(score);
  ui.endTitle.textContent = won ? 'Survey complete!' : 'The Starfall is lost';
  if (won) {
    const stars = starsForScore(score);
    ui.endGrade.textContent = gradeForScore(score);
    ui.endStars.innerHTML = '★★★'.slice(0, stars) + `<span class="off">${'★★★'.slice(stars)}</span>`;
    ui.endText.textContent = `Grade ${gradeForScore(score)} — ${chartedCount(state)} systems (${worldsSurveyed(state, galaxy)} worlds), beacon relit, Starfall home. Best: ${bestScore()}.`;
    sfx.win();
  } else {
    ui.endGrade.textContent = '✕';
    ui.endStars.innerHTML = '<span class="off">★★★</span>';
    ui.endText.textContent = state.loseReason === 'hull'
      ? `Hull integrity reached zero at ${galaxy.systems[state.current].name} with ${chartedCount(state)} systems charted.`
      : `Stranded at ${galaxy.systems[state.current].name}: no fuel for a jump and nothing left to trade.`;
    sfx.lose();
  }
  const fitted = Object.entries(UPGRADE_DEFS).filter(([id]) => state.upgrades[id]).map(([, def]) => def.name);
  const regionsCharted = [...new Set(galaxy.systems.filter((s) => state.charted[s.id]).map((s) => regionName(s.region)))];
  const contractsPaid = contractStatus(state, galaxy).filter((c) => c.done);
  ui.endBreakdown.innerHTML = [
    ['Star charts', `${state.charts} × 100 = ${state.charts * 100}`],
    ['Ship brought home', `hull ${state.hull} · fuel ${state.fuel}`],
    ...(state.cargo.length ? [['Cargo aboard', `${state.cargo.length} × 50 = ${state.cargo.length * 50}`]] : []),
    ['Cargo sold', `${state.cargoSold} units`],
    ['Campaign', `${state.chaptersDone.length}/4 chapters · ${contractsPaid.length}/3 contracts${contractsPaid.length ? ` (${contractsPaid.map((c) => c.def.name).join(', ')})` : ''}`],
    ['Core Beacon', state.beaconLit ? '★ relit ✓' : 'still dark'],
    ['Wonders', state.codex.length ? state.codex.map((w) => `✧ ${WONDER_DEFS[w].name}`).join(', ') : 'none'],
    ['Upgrades', fitted.length ? fitted.join(', ') : 'none'],
    ['Systems charted', `${chartedCount(state)} (goal ${GOAL_CHARTED}) · ${worldsSurveyed(state, galaxy)} worlds · ${regionsCharted.length}/3 reaches`],
    ['Final score', score],
  ].map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
  ui.endRoute.innerHTML = `<b>Your route (gold on the map):</b> ${routeRecap(state, galaxy).join(' → ')}`;
  ui.endDiscoveries.innerHTML = `<b>Discoveries logged:</b> ${state.discoveries.length} entries in the discovery log.`;
  ui.endOverlay.hidden = false;
}

function feedbackSound(actionType) {
  const fb = state.lastFeedback;
  if (!fb) return;
  if (fb.kind === 'bad') sfx.bad();
  else if (actionType === 'scan') sfx.scan();
  else if (actionType === 'chart') sfx.chart();
  else if (actionType === 'dockFuel' || actionType === 'dockHull' || actionType === 'sellCargo' || actionType === 'upgrade') sfx.dock();
  else if (fb.kind === 'good') sfx.good();
}

function applyAndRefresh(action) {
  const before = state;
  state = applyAction(state, galaxy, action);
  if (state === before) return;
  if (action.type === 'scan') {
    renderer.ping(state.current);
    const here = galaxy.systems[state.current];
    const fb = state.lastFeedback;
    if (fb?.wonder) renderer.floatText(state.current, `✧ WONDER LOGGED +${WONDER_SCAN_BONUS}✦`, '#ffd166');
    else if (fb?.cargoGained > 0) renderer.floatText(state.current, `▦ +${fb.cargoGained} ${CARGO_INFO[here.cargo.type].label.toUpperCase()} CARGO`, '#aef3ff');
    else renderer.floatText(state.current, `◎ ${ANOMALY_INFO[here.anomaly].effect.toUpperCase()}`, '#aef3ff');
  }
  if (action.type === 'chart' && state.lastFeedback?.payout) {
    renderer.stamp(state.current, state.lastFeedback.payout);
  }
  if (action.type === 'relight') {
    renderer.floatText(state.current, '★ CORE BEACON LIT!', '#ffd166');
    renderer.ping(state.current);
  }
  if (action.type === 'sellCargo') {
    renderer.floatText(state.current, `▦ CARGO SOLD +${state.lastFeedback.charts}✦`, '#7bed9f');
  }
  if (action.type === 'upgrade') {
    const def = UPGRADE_DEFS[action.id];
    renderer.floatText(state.current, `${def.icon} ${def.name.toUpperCase()} FITTED`, '#ffd166');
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
    const cost = edge ? effectiveJumpCost(state, edge.cost) : Infinity;
    if (!edge || cost > state.fuel || state.pendingEvent) {
      if (edge && cost > state.fuel) showToast(`Not enough fuel: that jump costs ${cost} fuel. Sell cargo, dock charts, or pick a cheaper route.`, 'bad');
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
  renderer.showcaseId = pickShowcase(galaxy);
  renderer.selectedId = null;
  renderer.hoverId = null;
  screen = 'play';
  ui.titleBanner.hidden = true;
  ui.endOverlay.hidden = true;
  ui.eventOverlay.hidden = true;
  showToast(`New galaxy (seed ${seed}). Chart ${GOAL_CHARTED} systems, relight the ★ Core Beacon at ${galaxy.systems[galaxy.beaconId].name}, and return home.`, 'info');
  refresh();
}

// ---- wiring -------------------------------------------------------------
ui.startBtn.addEventListener('click', startGame);
ui.againBtn.addEventListener('click', () => newRun(randomSeed()));
ui.scanBtn.addEventListener('click', () => doAction({ type: 'scan' }));
ui.chartBtn.addEventListener('click', () => doAction({ type: 'chart' }));
ui.relightBtn.addEventListener('click', () => doAction({ type: 'relight' }));
ui.sellBtn.addEventListener('click', () => doAction({ type: 'sellCargo' }));
ui.dockFuelBtn.addEventListener('click', () => doAction({ type: 'dockFuel' }));
ui.dockHullBtn.addEventListener('click', () => doAction({ type: 'dockHull' }));
for (const [id, btn] of Object.entries(ui.upgradeBtns)) {
  btn.addEventListener('click', () => doAction({ type: 'upgrade', id }));
}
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
    else if (key === 'b' || key === 'B') doAction({ type: 'relight' });
    else if (key === 'x' || key === 'X') doAction({ type: 'sellCargo' });
    else if (key === '1') doAction({ type: 'upgrade', id: 'engine' });
    else if (key === '2') doAction({ type: 'upgrade', id: 'scanner' });
    else if (key === '3') doAction({ type: 'upgrade', id: 'plating' });
    else if (key === 'd' || key === 'D') {
      const legal = legalActions(state, galaxy);
      if (legal.some((a) => a.type === 'sellCargo')) doAction({ type: 'sellCargo' });
      else if (legal.some((a) => a.type === 'dockFuel')) doAction({ type: 'dockFuel' });
      else if (legal.some((a) => a.type === 'dockHull')) doAction({ type: 'dockHull' });
      else showToast('Docking needs charts: 2✦ for fuel, 3✦ for hull (+40 with Bram) — or cargo to sell.', 'info');
    }
  },
});

function frame(now) {
  renderer.draw(state, now);
  drawViewportScene(viewportCtx, ui.viewport.width, ui.viewport.height, galaxy, state, renderer.lastNow);
  if (state.pendingEvent && screen === 'play') {
    drawEventArt(eventArtCtx, ui.eventArt.width, ui.eventArt.height, state.pendingEvent, galaxy.systems[state.current], renderer.lastNow);
  }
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
