// Canvas rendering v4: nebula depth, three named reaches lettered across
// the chart, sister worlds orbiting every system, seven planet types, a
// big detailed Starfall with engine trail, traveled-route waypoints,
// fuel-cost badges, hazard/anomaly/event/wonder/cargo markers, the Core
// Beacon's light-beam in the Pale Verge, route preview with arrival fuel,
// a guided path to the beacon then home, scan sweeps, chart stamps — and
// a title-screen hero scene so the cover reads as exploration. Drawing
// only — rules live in ship.js.

import { CARGO_INFO, HOME_ID, ANOMALY_INFO, REGION_DEFS, WONDER_DEFS } from './galaxy.js';
import { mulberry32 } from './random.js';
import { shortestPath } from './solver.js';
import { GOAL_CHARTED, chartPayout, chartedCount, effectiveJumpCost, jumpDiscount, scanBonus } from './ship.js';
import { drawPlanetDisc, drawShipSilhouette, drawWonderArt } from './viewport.js';

export const MAP_W = 920;
export const MAP_H = 640;
const PAD = 52;
const PAD_TOP = 118; // leaves the top strip clear for the title banner
const PAD_BOT = 48;

const EVENT_ICONS = { derelict: '⚠', storm: '☀', comet: '☄', beacon: '◉', distress: '⚑' };

const LEGEND_ITEMS = [
  ['✓', '#ffd166', 'charted'],
  ['!', '#ff9f43', 'hazard — scan first'],
  ['+N', '#9fe8ff', 'charts when charted'],
  ['✧', '#ffd166', 'wonder +3✦'],
  ['▦', '#9fe8ff', 'cargo — scan loads'],
  ['★', '#ffd166', 'core beacon'],
  ['☄☀⚠◉⚑', '#e4d7ff', 'events'],
];

/** Pixel position of a system on the canvas. */
export function systemPixel(system) {
  return {
    x: PAD + system.x * (MAP_W - PAD * 2),
    y: PAD_TOP + system.y * (MAP_H - PAD_TOP - PAD_BOT),
  };
}

function makeStarfield(seed) {
  const rng = mulberry32(seed * 31 + 7);
  const stars = [];
  for (let i = 0; i < 340; i++) {
    const layer = rng();
    stars.push({
      x: rng() * MAP_W,
      y: rng() * MAP_H,
      r: layer < 0.6 ? 0.5 + rng() * 0.9 : layer < 0.9 ? 1 + rng() * 1.3 : 1.8 + rng() * 1.4,
      tw: rng() * Math.PI * 2,
      bright: layer >= 0.9,
    });
  }
  return stars;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class MapRenderer {
  constructor(canvas, galaxy) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.galaxy = galaxy;
    this.stars = makeStarfield(galaxy.seed);
    this.flight = null; // { from, to, start, duration, onDone }
    this.pings = []; // scan sweeps { systemId, start }
    this.stamps = []; // chart stamps { systemId, start, payout }
    this.floaters = []; // rising texts { x, y, text, color, start }
    this.trail = []; // recent ship positions during flight
    this.hoverId = null;
    this.selectedId = null;
    this.fast = false;
    this.lastNow = 1200;
    // While a modal covers the map, main.js turns interactivity off so cost
    // badges and pulses do not peek out clipped from behind the panel.
    this.interactive = true;
    // Title screen: hero scene instead of the working map (main.js sets it).
    this.titleMode = false;
    this.showcaseId = null;
  }

  setGalaxy(galaxy) {
    this.galaxy = galaxy;
    this.stars = makeStarfield(galaxy.seed);
    this.flight = null;
    this.pings = [];
    this.stamps = [];
    this.floaters = [];
    this.trail = [];
  }

  /** Animation clock: frozen at a readable phase in fast (screenshot) mode. */
  clock(now) {
    this.lastNow = this.fast ? 1200 : now;
    return this.lastNow;
  }

  age(start, now) {
    return this.fast ? 340 : now - start;
  }

  /** Animate the ship along a route; onDone fires on arrival. */
  flyTo(fromId, toId, onDone) {
    if (this.fast) {
      onDone();
      return;
    }
    this.trail = [];
    this.flight = { from: fromId, to: toId, start: performance.now(), duration: 950, onDone };
  }

  get flying() {
    return this.flight !== null;
  }

  ping(systemId) {
    // Fast (screenshot) mode freezes ages, so keep only the latest effect of
    // each kind instead of piling every replayed action onto the frame.
    if (this.fast) this.pings = [];
    this.pings.push({ systemId, start: this.lastNow });
  }

  stamp(systemId, payout) {
    if (this.fast) this.stamps = [];
    this.stamps.push({ systemId, start: this.lastNow, payout });
    const p = systemPixel(this.galaxy.systems[systemId]);
    if (this.fast) this.floaters = [];
    this.floaters.push({ x: p.x - 26, y: p.y - this.galaxy.systems[systemId].radius - 68, text: `+${payout}✦ CHARTED`, color: '#ffd166', start: this.lastNow });
  }

  floatText(systemId, text, color = '#aef3ff') {
    const sys = this.galaxy.systems[systemId];
    const p = systemPixel(sys);
    if (this.fast) this.floaters = [];
    this.floaters.push({ x: p.x - 26, y: p.y - sys.radius - 68, text, color, start: this.lastNow });
  }

  /** Drop all transient effects (used to stage a clean win frame). */
  clearFx() {
    this.pings = [];
    this.stamps = [];
    this.floaters = [];
    this.trail = [];
  }

  shipPosition(state, now) {
    if (!this.flight) {
      const sys = this.galaxy.systems[state.current];
      const p = systemPixel(sys);
      const bob = Math.sin(now / 620) * 3;
      // Park west when an event/end sheet would swallow the STARFALL tag.
      const sheetOpen = state.pendingEvent || state.status !== 'playing';
      if (sheetOpen && p.x + sys.radius + 27 + 42 > MAP_W - 380) {
        return { x: p.x - sys.radius - 27, y: p.y - sys.radius - 21 + bob, angle: -2.59, thrust: 0.35 };
      }
      return { x: p.x + sys.radius + 27, y: p.y - sys.radius - 21 + bob, angle: -0.55, thrust: 0.35 };
    }
    const a = systemPixel(this.galaxy.systems[this.flight.from]);
    const b = systemPixel(this.galaxy.systems[this.flight.to]);
    const t = Math.min(1, (now - this.flight.start) / this.flight.duration);
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const bow = Math.min(52, len * 0.15);
    const cx = mx + (-dy / len) * bow;
    const cy = my + (dx / len) * bow;
    const u = ease;
    const x = (1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * cx + u * u * b.x;
    const y = (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * cy + u * u * b.y;
    const tx = 2 * (1 - u) * (cx - a.x) + 2 * u * (b.x - cx);
    const ty = 2 * (1 - u) * (cy - a.y) + 2 * u * (b.y - cy);
    return { x, y, angle: Math.atan2(ty, tx), thrust: 0.75 + Math.sin(now / 40) * 0.25 };
  }

  drawShip(pos, now) {
    const { ctx } = this;
    // Engine trail: fading exhaust dots behind the ship.
    if (this.flight) {
      this.trail.push({ x: pos.x, y: pos.y });
      if (this.trail.length > 26) this.trail.shift();
    } else if (this.trail.length) {
      this.trail.shift();
    }
    for (let i = 0; i < this.trail.length; i++) {
      const t = this.trail[i];
      const f = i / Math.max(1, this.trail.length);
      ctx.fillStyle = `rgba(255,${150 + Math.round(f * 70)},80,${(f * 0.4).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, 2 + f * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    drawShipSilhouette(ctx, pos.x, pos.y, pos.angle, 2.05, pos.thrust, now);
    // Name tag so the ship reads as the player's vessel at a glance.
    ctx.font = 'bold 11.5px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    const tag = 'STARFALL';
    const w = ctx.measureText(tag).width + 12;
    ctx.fillStyle = 'rgba(5,8,26,0.82)';
    roundRect(ctx, pos.x - w / 2, pos.y + 20, w, 17, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,209,102,0.8)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.fillText(tag, pos.x, pos.y + 32.5);
  }

  drawPlanet(sys, p, now) {
    drawPlanetDisc(this.ctx, sys, p.x, p.y, sys.radius, now);
  }

  badge(x, y, text, fill, stroke, fg = '#eef2ff', fontSize = 13) {
    const { ctx } = this;
    ctx.font = `bold ${fontSize}px "Segoe UI", Arial, sans-serif`;
    const w = ctx.measureText(text).width + 14;
    const h = fontSize + 9;
    ctx.fillStyle = fill;
    roundRect(ctx, x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + fontSize * 0.36);
    return w;
  }

  /** Legend strip rect (bottom-left), shared by drawing and label layout. */
  legendRect() {
    const { ctx } = this;
    ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
    let total = 16;
    for (const [icon, , label] of LEGEND_ITEMS) total += ctx.measureText(`${icon} ${label}`).width + 20;
    return { x: 10, y: MAP_H - 36, w: total, h: 26 };
  }

  /**
   * Label layout: place every name pill and pay/cargo badge so no pill or
   * badge covers another pill, a planet disc, a marker icon, the legend,
   * the ship or her STARFALL tag, a floater, or another badge. Candidates
   * move in two dimensions (sideways, up/down, or flipped to the other
   * side of the planet) and are scored by overlap area plus travel
   * distance, so crowded neighbours separate cleanly on any seed.
   */
  layoutLabels(state, now) {
    const { ctx, galaxy } = this;
    const sheetEdge = state.pendingEvent || state.status !== 'playing' ? MAP_W - 380 : MAP_W;
    const overlap = (a, b) => {
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      return ox > 0 && oy > 0 ? ox * oy : 0;
    };
    const inflate = (r, p) => ({ x: r.x - p, y: r.y - p, w: r.w + p * 2, h: r.h + p * 2 });
    const measureBadge = (text, size) => {
      ctx.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
      return { w: ctx.measureText(text).width + 14, h: size + 9 };
    };
    // Fixed obstacles: planet discs, marker icons, legend, ship + tag, floaters.
    const discs = galaxy.systems.map((sys) => {
      const p = systemPixel(sys);
      return { x: p.x - sys.radius, y: p.y - sys.radius, w: sys.radius * 2, h: sys.radius * 2 };
    });
    const markers = [];
    for (const sys of galaxy.systems) {
      const p = systemPixel(sys);
      const r = sys.radius;
      if (state.charted[sys.id]) markers.push({ x: p.x + r - 4, y: p.y - r - 16, w: 20, h: 20 });
      if (sys.hazard > 0 && !state.charted[sys.id]) {
        if (state.scanned[sys.id]) {
          const m = measureBadge('mapped ✓', 10.5);
          markers.push({ x: p.x + r + 8 - m.w / 2, y: p.y + r + 4 - m.h / 2, w: m.w, h: m.h });
        } else markers.push({ x: p.x + r - 2, y: p.y + r - 6, w: 20, h: 18 });
      }
      if (sys.wonder) markers.push({ x: p.x - 11.5, y: p.y - r - 26.5, w: 23, h: 23 });
      if (sys.beacon) markers.push({ x: p.x - 7, y: p.y - r - 52, w: 14, h: 52 });
      if (sys.anomaly && (state.scanned[sys.id] || state.visited[sys.id])) markers.push({ x: p.x - r - 25, y: p.y - r - 15, w: 22, h: 22 });
      if (sys.eventType && !state.eventDone[sys.id]) markers.push({ x: p.x - r - 21, y: p.y + r - 5, w: 22, h: 22 });
    }
    const legend = this.legendRect();
    const shipPos = this.shipPosition(state, now);
    ctx.font = 'bold 11.5px "Segoe UI", Arial, sans-serif';
    const tagW = ctx.measureText('STARFALL').width + 12;
    const shipRects = [
      { x: shipPos.x - tagW / 2, y: shipPos.y + 20, w: tagW, h: 17 },
      { x: shipPos.x - 26, y: shipPos.y - 26, w: 52, h: 52 },
    ];
    const floaterRects = this.floaters.map((f) => {
      ctx.font = 'bold 19px "Segoe UI", Arial, sans-serif';
      const w = ctx.measureText(f.text).width + 8;
      return { x: f.x - w / 2, y: f.y - 34, w, h: 26 };
    });
    const obstacleScore = (rect) => {
      let s = 0;
      for (const d of discs) s += overlap(rect, inflate(d, 2)) * 4;
      for (const m of markers) s += overlap(rect, inflate(m, 2)) * 5;
      s += overlap(rect, inflate(legend, 2)) * 8;
      for (const sr of shipRects) s += overlap(rect, inflate(sr, 2)) * 8;
      for (const fr of floaterRects) s += overlap(rect, fr) * 3;
      return s;
    };
    // Name pills: default spot under (or flipped above) each planet.
    const pills = galaxy.systems.map((sys) => {
      const p = systemPixel(sys);
      ctx.font = 'bold 17px "Segoe UI", Arial, sans-serif';
      const label = sys.wonder ? `✧ ${sys.name}` : sys.name;
      const nameW = ctx.measureText(label).width + 18;
      const stackBottom = p.y + sys.radius + 34
        + (sys.id !== HOME_ID && !state.charted[sys.id] ? 25 : 0)
        + (sys.cargo && state.visited[sys.id] ? 23 : 0);
      const flipped = stackBottom > MAP_H - 40;
      let lx = Math.max(nameW / 2 + 4, Math.min(sheetEdge - nameW / 2 - 4, p.x));
      if (flipped && sys.wonder) lx = Math.min(MAP_W - nameW / 2 - 4, lx + 48);
      const ly = flipped ? p.y - sys.radius - 24 : Math.min(MAP_H - 34, p.y + sys.radius + 22);
      return {
        id: sys.id, label, nameW, isCurrent: sys.id === state.current, wonder: Boolean(sys.wonder),
        px: p.x, py: p.y, r: sys.radius, lx0: lx, ly0: ly, lx, ly, dir: flipped ? -1 : 1,
      };
    });
    const pillRect = (lx, ly, w) => ({ x: lx - w / 2, y: ly - 12, w, h: 24 });
    const pillScore = (pill, lx, ly, others) => {
      const rect = pillRect(lx, ly, pill.nameW);
      let s = Math.hypot(lx - pill.lx0, ly - pill.ly0) * 0.6 + obstacleScore(rect);
      for (const o of others) s += overlap(inflate(rect, 3), inflate(pillRect(o.lx, o.ly, o.nameW), 3)) * 14;
      return s;
    };
    const pillCandidates = (pill) => {
      const altLy = pill.dir === 1 ? pill.py - pill.r - 24 : Math.min(MAP_H - 34, pill.py + pill.r + 22);
      const seen = new Set();
      const out = [];
      const add = (lx, ly) => {
        const cx = Math.round(Math.max(pill.nameW / 2 + 4, Math.min(sheetEdge - pill.nameW / 2 - 4, lx)));
        const cy = Math.round(Math.max(18, Math.min(MAP_H - 18, ly)));
        const key = `${cx},${cy}`;
        if (!seen.has(key)) { seen.add(key); out.push([cx, cy]); }
      };
      const xs = [0, -26, 26, -52, 52, -78, 78, -104, 104, -130, 130, -156, 156, -182, 182, -208, 208];
      for (const dx of xs) { add(pill.lx0 + dx, pill.ly0); add(pill.lx0 + dx, altLy); }
      for (const dy of [-26, 26, -52, 52, -78, 78]) add(pill.lx0, pill.ly0 + dy);
      for (const dx of [-52, 52, -104, 104, -156, 156]) for (const dy of [-26, 26, -52, 52]) add(pill.lx0 + dx, pill.ly0 + dy);
      return out;
    };
    // Most-constrained pills first (current system ahead of all), then a
    // repair pass so any pill still touching a neighbour re-picks against
    // the final positions of the rest.
    const defaultClash = (pill) => pills.filter((o) => o !== pill
      && overlap(pillRect(pill.lx0, pill.ly0, pill.nameW), pillRect(o.lx0, o.ly0, o.nameW)) > 0).length;
    const order = [...pills].sort((a, b) => (b.isCurrent - a.isCurrent) || (defaultClash(b) - defaultClash(a)) || (a.id - b.id));
    const placed = [];
    for (const pill of order) {
      let best = null;
      for (const [lx, ly] of pillCandidates(pill)) {
        const s = pillScore(pill, lx, ly, placed);
        if (!best || s < best.s) best = { lx, ly, s };
      }
      pill.lx = best.lx; pill.ly = best.ly;
      pill.dir = pill.ly < pill.py ? -1 : 1;
      placed.push(pill);
    }
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const pill of pills) {
        const others = pills.filter((o) => o !== pill);
        const clash = others.some((o) => overlap(inflate(pillRect(pill.lx, pill.ly, pill.nameW), 3), inflate(pillRect(o.lx, o.ly, o.nameW), 3)) > 0);
        if (!clash) continue;
        let best = null;
        for (const [lx, ly] of pillCandidates(pill)) {
          const s = pillScore(pill, lx, ly, others);
          if (!best || s < best.s) best = { lx, ly, s };
        }
        if (best.lx !== pill.lx || best.ly !== pill.ly) moved = true;
        pill.lx = best.lx; pill.ly = best.ly;
        pill.dir = pill.ly < pill.py ? -1 : 1;
      }
      if (!moved) break;
    }
    const pillRects = pills.map((p) => pillRect(p.lx, p.ly, p.nameW));
    // Pay / cargo / home badges stack off the final pill position, then
    // nudge in two dimensions until clear of pills, discs and each other.
    const badges = [];
    const badgeRects = [];
    const placeBadge = (text, fill, stroke, fg, size, x0, y0) => {
      const { w, h } = measureBadge(text, size);
      const rectAt = (x, y) => ({ x: x - w / 2, y: y - h / 2, w, h });
      const score = (x, y) => {
        const rect = rectAt(x, y);
        let s = Math.hypot(x - x0, y - y0) * 0.6 + obstacleScore(rect);
        for (const pr of pillRects) s += overlap(inflate(rect, 1), inflate(pr, 1)) * 14;
        for (const br of badgeRects) s += overlap(inflate(rect, 1), inflate(br, 1)) * 12;
        return s;
      };
      let best = null;
      const seen = new Set();
      const tryAt = (x, y) => {
        const cx = Math.round(Math.max(w / 2 + 4, Math.min(sheetEdge - w / 2 - 4, x)));
        const cy = Math.round(Math.max(20, Math.min(MAP_H - 20, y)));
        const key = `${cx},${cy}`;
        if (seen.has(key)) return;
        seen.add(key);
        const s = score(cx, cy);
        if (!best || s < best.s) best = { x: cx, y: cy, s };
      };
      for (const dx of [0, -28, 28, -56, 56, -84, 84, -112, 112, -140, 140, -168, 168, -196, 196]) tryAt(x0 + dx, y0);
      for (const dy of [-24, 24, -48, 48]) tryAt(x0, y0 + dy);
      for (const dx of [-56, 56, -112, 112]) for (const dy of [-24, 24]) tryAt(x0 + dx, y0 + dy);
      badges.push({ x: best.x, y: best.y, text, fill, stroke, fg, size });
      badgeRects.push(rectAt(best.x, best.y));
    };
    for (const pill of pills) {
      const sys = galaxy.systems[pill.id];
      let stackY = pill.ly + pill.dir * 25;
      if (sys.id !== HOME_ID && !state.charted[sys.id]) {
        const payout = chartPayout(state, sys);
        const bonus = state.scanned[sys.id] ? ` (incl +${scanBonus(state)} mapped)` : '';
        placeBadge(`+${payout} charts${bonus}`, 'rgba(8,26,48,0.92)', '#3a6ea5', '#9fe8ff', 12.5, pill.lx, stackY);
        stackY += pill.dir * 23;
      } else if (sys.id === HOME_ID) {
        const homeText = chartedCount(state) >= GOAL_CHARTED && state.beaconLit ? '★ RETURN HERE'
          : chartedCount(state) >= GOAL_CHARTED ? 'home berth — beacon first' : 'home berth';
        placeBadge(homeText, 'rgba(58,42,5,0.92)', '#ffd166', '#ffe9b0', 11.5, Math.max(64, pill.lx - 28), pill.ly + pill.dir * 24);
      }
      if (sys.cargo && state.visited[sys.id]) {
        const info = CARGO_INFO[sys.cargo.type];
        if (state.cargoCollected[sys.id]) {
          placeBadge(`${info.icon} ${info.label} cargo ✓`, 'rgba(8,40,30,0.92)', '#2ed573', '#c9ffe0', 11.5, pill.lx, stackY);
        } else {
          placeBadge(`${info.icon} ${info.label} cargo ×${sys.cargo.units}`, 'rgba(8,26,48,0.92)', '#3a6ea5', '#9fe8ff', 11.5, pill.lx, stackY);
        }
        stackY += pill.dir * 23;
      }
      if (sys.beacon) {
        if (state.beaconLit) {
          placeBadge('★ BEACON LIT ✓', 'rgba(8,40,30,0.95)', '#2ed573', '#c9ffe0', 12, pill.lx, stackY);
        } else {
          placeBadge('★ CORE BEACON', 'rgba(58,42,5,0.95)', '#ffd166', '#ffe9b0', 12, pill.lx, stackY);
        }
      }
    }
    return { pills, badges, pillRects, badgeRects, discs, markers, legend, shipRects, floaterRects, shipPos, sheetEdge };
  }

  /**
   * Title-screen hero: the working map dimmed behind a giant showcase world,
   * a hyperspace arc with numbered waypoints, and the Starfall flying it —
   * exploration first, bookkeeping second.
   */
  drawTitleHero(state, now) {
    const { ctx, galaxy } = this;
    // Dimmed map underneath: routes and worlds as a star chart backdrop.
    ctx.strokeStyle = 'rgba(95,118,190,0.22)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 7]);
    for (const e of galaxy.edges) {
      const a = systemPixel(galaxy.systems[e.a]);
      const b = systemPixel(galaxy.systems[e.b]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.5;
    for (const sys of galaxy.systems) {
      const p = systemPixel(sys);
      drawPlanetDisc(ctx, sys, p.x, p.y, sys.radius, now);
    }
    ctx.globalAlpha = 1;
    const home = systemPixel(galaxy.systems[HOME_ID]);
    const showcase = galaxy.systems[this.showcaseId ?? HOME_ID];
    const hx = MAP_W * 0.665;
    const hy = MAP_H * 0.56;
    const hr = 104;
    // Hyperspace arc from Home Port to the showcase world.
    const ex = hx - hr * 1.18;
    const ey = hy - hr * 0.42;
    const cx = (home.x + ex) / 2;
    const cy = Math.min(home.y, ey) - 95;
    const arcPoint = (t) => ({
      x: (1 - t) * (1 - t) * home.x + 2 * (1 - t) * t * cx + t * t * ex,
      y: (1 - t) * (1 - t) * home.y + 2 * (1 - t) * t * cy + t * t * ey,
    });
    ctx.strokeStyle = 'rgba(255,209,102,0.3)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(home.x, home.y);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,209,102,0.95)';
    ctx.lineWidth = 3.2;
    ctx.setLineDash([12, 7]);
    ctx.lineDashOffset = -now / 36;
    ctx.beginPath();
    ctx.moveTo(home.x, home.y);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    // Numbered waypoints along the arc.
    [0.18, 0.4, 0.78].forEach((t, i) => {
      const p = arcPoint(t);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a2a05';
      ctx.font = 'bold 12.5px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), p.x, p.y + 4.3);
    });
    // Engine trail dots behind the ship on the arc.
    for (let i = 0; i < 9; i++) {
      const p = arcPoint(0.54 - i * 0.022);
      ctx.fillStyle = `rgba(255,${150 + i * 8},80,${(0.5 - i * 0.05).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5.5 - i * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    const sp = arcPoint(0.56);
    const ahead = arcPoint(0.61);
    drawShipSilhouette(ctx, sp.x, sp.y, Math.atan2(ahead.y - sp.y, ahead.x - sp.x), 3.3, 0.95, now);
    // The showcase world itself, with its wonder art.
    drawPlanetDisc(ctx, showcase, hx, hy, hr, now);
    if (showcase.wonder) drawWonderArt(ctx, showcase.wonder, hx, hy, hr, now);
    // Caption pill under the hero world.
    const caption = showcase.wonder
      ? `${showcase.name} — ✧ ${WONDER_DEFS[showcase.wonder].name}`
      : `${showcase.name} — ${showcase.planetType} world`;
    ctx.font = 'bold 19px "Segoe UI", Arial, sans-serif';
    const cw = ctx.measureText(caption).width + 30;
    ctx.fillStyle = 'rgba(4,7,22,0.9)';
    roundRect(ctx, hx - cw / 2, hy + hr + 14, cw, 32, 16);
    ctx.fill();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.textAlign = 'center';
    ctx.fillText(caption, hx, hy + hr + 36);
    // Galaxy promise strip, bottom-left.
    ctx.font = 'bold 14.5px "Segoe UI", Arial, sans-serif';
    const wonderCount = galaxy.systems.filter((s) => s.wonder).length;
    const promise = `${galaxy.systems.length} systems · ${galaxy.totalWorlds} worlds · 3 reaches · ✧ ${wonderCount} wonders · ★ relight the Core Beacon`;
    const pw = ctx.measureText(promise).width + 26;
    ctx.fillStyle = 'rgba(4,7,22,0.85)';
    roundRect(ctx, 12, MAP_H - 44, pw, 30, 15);
    ctx.fill();
    ctx.strokeStyle = 'rgba(123,223,242,0.6)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#c9f4ff';
    ctx.textAlign = 'left';
    ctx.fillText(promise, 25, MAP_H - 24);
  }

  draw(state, rawNow = performance.now()) {
    const now = this.clock(rawNow);
    const { ctx, galaxy } = this;
    ctx.clearRect(0, 0, MAP_W, MAP_H);
    // Deep-space backdrop + nebulae.
    const bg = ctx.createRadialGradient(MAP_W * 0.35, MAP_H * 0.3, 60, MAP_W * 0.5, MAP_H * 0.5, MAP_W * 0.75);
    bg.addColorStop(0, '#111b45');
    bg.addColorStop(0.55, '#0a1130');
    bg.addColorStop(1, '#04061a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, MAP_W, MAP_H);
    for (const n of galaxy.nebulae ?? []) {
      const nx = n.x * MAP_W;
      const ny = n.y * MAP_H;
      const nr = n.r * MAP_W;
      const g = ctx.createRadialGradient(nx, ny, 4, nx, ny, nr);
      g.addColorStop(0, `hsla(${n.hue}, 85%, 62%, 0.16)`);
      g.addColorStop(0.6, `hsla(${n.hue}, 80%, 50%, 0.07)`);
      g.addColorStop(1, `hsla(${n.hue}, 80%, 50%, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(nx, ny, nr, 0, Math.PI * 2);
      ctx.fill();
    }
    // Starfield with a gentle twinkle + sparkles on the brightest.
    for (const s of this.stars) {
      const a = 0.3 + 0.35 * Math.sin(now / 900 + s.tw);
      ctx.fillStyle = `rgba(215,228,255,${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
      if (s.bright) {
        ctx.strokeStyle = `rgba(200,220,255,${(a * 0.7).toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(s.x - s.r * 3, s.y);
        ctx.lineTo(s.x + s.r * 3, s.y);
        ctx.moveTo(s.x, s.y - s.r * 3);
        ctx.lineTo(s.x, s.y + s.r * 3);
        ctx.stroke();
      }
    }
    // The three reaches, lettered across the chart under everything else:
    // each name sits at its systems' centroid, tinted its reach colour.
    for (const region of REGION_DEFS) {
      const members = galaxy.systems.filter((s) => s.region === region.id);
      if (!members.length) continue;
      const cx = members.reduce((sum, s) => sum + systemPixel(s).x, 0) / members.length;
      const cy = members.reduce((sum, s) => sum + systemPixel(s).y, 0) / members.length;
      ctx.font = '800 27px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = region.color;
      ctx.globalAlpha = 0.13;
      ctx.fillText(region.name.toUpperCase().split('').join('  '), cx, cy);
      ctx.globalAlpha = 1;
    }
    if (this.titleMode) {
      this.drawTitleHero(state, now);
      return;
    }
    const traveled = new Map();
    for (let i = 1; i < state.route.length; i++) {
      const a = Math.min(state.route[i - 1], state.route[i]);
      const b = Math.max(state.route[i - 1], state.route[i]);
      traveled.set(`${a}-${b}`, i);
    }
    const reachable = new Map((galaxy.adjacency[state.current] ?? []).map((n) => [n.to, effectiveJumpCost(state, n.cost)]));
    const playing = state.status === 'playing' && !this.flying && this.interactive;
    const focusId = this.hoverId ?? this.selectedId;
    const previewId = playing && focusId !== null && reachable.has(focusId) ? focusId : null;
    // Guided path once the survey goal is met: cyan to the Core Beacon
    // while it stands dark, gold home once it burns.
    let homePath = null;
    const guideTarget = state.beaconLit ? HOME_ID : galaxy.beaconId;
    if (chartedCount(state) >= GOAL_CHARTED && state.current !== guideTarget && state.status === 'playing') {
      homePath = shortestPath(galaxy, state.current, guideTarget, jumpDiscount(state)).path;
    }
    const homeEdges = new Set();
    if (homePath) {
      for (let i = 1; i < homePath.length; i++) {
        homeEdges.add(`${Math.min(homePath[i - 1], homePath[i])}-${Math.max(homePath[i - 1], homePath[i])}`);
      }
    }
    // Final label positions first: leg badges and waypoint dots score
    // against the real pill/badge rects, never the pre-move guesses.
    const layout = this.layoutLabels(state, now);
    const legBadges = [];
    const legBadgeRects = [];
    const waypointDots = [];
    const rectOverlap = (a, b) => {
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      return ox > 0 && oy > 0 ? ox * oy : 0;
    };
    const rectDist = (c, r) => {
      const nx = Math.max(r.x, Math.min(r.x + r.w, c.x));
      const ny = Math.max(r.y, Math.min(r.y + r.h, c.y));
      return Math.hypot(c.x - nx, c.y - ny);
    };
    // Routes.
    for (const e of galaxy.edges) {
      const a = systemPixel(galaxy.systems[e.a]);
      const b = systemPixel(galaxy.systems[e.b]);
      const key = `${e.a}-${e.b}`;
      const isTraveled = traveled.has(key);
      const isReachable = (e.a === state.current || e.b === state.current) && playing;
      const isPreview = previewId !== null && ((e.a === state.current && e.b === previewId) || (e.b === state.current && e.a === previewId));
      const isHomeGuide = homeEdges.has(key);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (isPreview) {
        ctx.strokeStyle = 'rgba(190,245,255,0.95)';
        ctx.lineWidth = 4.5;
        ctx.setLineDash([]);
      } else if (isTraveled) {
        ctx.strokeStyle = 'rgba(255,209,102,0.28)';
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = 'rgba(255,209,102,0.92)';
        ctx.lineWidth = 3;
        ctx.setLineDash([]);
      } else if (isHomeGuide) {
        ctx.strokeStyle = state.beaconLit ? 'rgba(255,209,102,0.85)' : 'rgba(123,223,242,0.9)';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 7]);
        ctx.lineDashOffset = -now / 40;
      } else if (isReachable) {
        ctx.strokeStyle = 'rgba(123,223,242,0.6)';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = 'rgba(95,118,190,0.32)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 7]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      // Waypoint number on traveled legs (painted after the worlds so a
      // planet disc never swallows a number; nudged off the leg line so it
      // clears name pills at the leg's ends).
      if (isTraveled) {
        waypointDots.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, n: traveled.get(key) });
      }
      // Fuel-cost badge on reachable legs (preview leg gets arrival fuel too).
      // Candidate spots along the leg are scored against planet labels, planet
      // discs, the ship's parking spot and live floaters; the badge itself is
      // drawn after the systems so it can never hide under a label.
      if (isReachable || isPreview) {
        const fromSys = galaxy.systems[state.current];
        const toSys = galaxy.systems[e.a === state.current ? e.b : e.a];
        const from = systemPixel(fromSys);
        const to = systemPixel(toSys);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const len = Math.hypot(dx, dy) || 1;
        const px = -dy / len;
        const py = dx / len;
        const legCost = effectiveJumpCost(state, e.cost);
        const text = isPreview
          ? `−${legCost} fuel → ${state.fuel - legCost} left`
          : legCost <= state.fuel ? `${legCost} fuel` : `${legCost} fuel ✕`;
        const size = isPreview ? 14 : 13;
        ctx.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
        const bw = ctx.measureText(text).width + 14;
        const bh = size + 9;
        const obstacles = [
          ...layout.pillRects, ...layout.badgeRects, ...layout.discs, ...layout.markers,
          ...layout.shipRects, ...layout.floaterRects, layout.legend, ...legBadgeRects,
        ];
        let best = null;
        for (const t of [0.5, 0.62, 0.38, 0.74, 0.26, 0.86, 0.14]) {
          for (const off of [30, -30, 48, -48, 66, -66, 86, -86, 108, -108]) {
            const cx = Math.max(bw / 2 + 4, Math.min(MAP_W - bw / 2 - 4, from.x + dx * t + px * off));
            const cy = Math.max(138, Math.min(MAP_H - 54, from.y + dy * t + py * off));
            const rect = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
            let score = Math.abs(t - 0.5) * 60 + Math.abs(off) * 0.25;
            for (const o of obstacles) score += rectOverlap(rect, { x: o.x - 4, y: o.y - 4, w: o.w + 8, h: o.h + 8 }) * 14;
            if (!best || score < best.score) best = { x: cx, y: cy, score };
          }
        }
        legBadgeRects.push({ x: best.x - bw / 2, y: best.y - bh / 2, w: bw, h: bh });
        if (isPreview) {
          const left = state.fuel - legCost;
          legBadges.push({ x: best.x, y: best.y, text, fill: left >= 0 ? 'rgba(8,40,30,0.95)' : 'rgba(52,10,22,0.95)', stroke: left >= 0 ? '#2ed573' : '#ff5a6e', fg: left >= 0 ? '#c9ffe0' : '#ffb3c1', size });
        } else {
          const afford = legCost <= state.fuel;
          legBadges.push({ x: best.x, y: best.y, text, fill: afford ? 'rgba(8,30,44,0.92)' : 'rgba(52,10,22,0.92)', stroke: afford ? '#7bdff2' : '#ff5a6e', fg: afford ? '#aef3ff' : '#ffb3c1', size });
        }
      }
    }
    // Scan sweeps: expanding ring + rotating sector.
    this.pings = this.pings.filter((p) => this.age(p.start, now) < 950);
    for (const p of this.pings) {
      const c = systemPixel(galaxy.systems[p.systemId]);
      const t = this.age(p.start, now) / 950;
      ctx.strokeStyle = `rgba(123,223,242,${(1 - t).toFixed(2)})`;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 16 + t * 70, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(174,243,255,${(0.85 * (1 - t)).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 16 + t * 70, t * 5, t * 5 + 1.1);
      ctx.stroke();
    }
    // Chart stamps: gold ring burst.
    this.stamps = this.stamps.filter((s) => this.age(s.start, now) < 1100);
    for (const s of this.stamps) {
      const sys = galaxy.systems[s.systemId];
      const c = systemPixel(sys);
      const t = this.age(s.start, now) / 1100;
      ctx.strokeStyle = `rgba(255,209,102,${(1 - t).toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c.x, c.y, sys.radius + 6 + t * 34, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Orbit ring around the current system (the ship's parking orbit).
    {
      const sys = galaxy.systems[state.current];
      const p = systemPixel(sys);
      ctx.strokeStyle = 'rgba(255,209,102,0.4)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = now / 60;
      ctx.beginPath();
      ctx.arc(p.x, p.y, sys.radius + 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }
    // Systems.
    for (const sys of galaxy.systems) {
      const p = systemPixel(sys);
      const r = sys.radius;
      const isCurrent = sys.id === state.current;
      const isReachable = reachable.has(sys.id) && playing;
      const affordable = isReachable && reachable.get(sys.id) <= state.fuel;
      const isPreview = sys.id === previewId;
      if (isCurrent) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 9 + Math.sin(now / 300) * 2, 0, Math.PI * 2);
        ctx.stroke();
      } else if (isReachable) {
        const pulse = 5 + Math.sin(now / 240) * 3;
        ctx.strokeStyle = affordable ? 'rgba(123,223,242,0.95)' : 'rgba(255,90,110,0.75)';
        ctx.lineWidth = isPreview ? 3.6 : 2.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + pulse + 4, 0, Math.PI * 2);
        ctx.stroke();
        if (isPreview) {
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + pulse + 10, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (sys.id === this.selectedId || sys.id === this.hoverId) {
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      this.drawPlanet(sys, p, now);
      // Sister worlds on orbit: the system's other planets, circling slow.
      if (sys.worlds > 1) {
        ctx.strokeStyle = 'rgba(160,190,255,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 10, 0, Math.PI * 2);
        ctx.stroke();
        for (let wIdx = 0; wIdx < sys.worlds - 1; wIdx++) {
          const wa = now / 1600 + sys.id * 1.7 + wIdx * 2.2;
          ctx.fillStyle = sys.color;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.arc(p.x + Math.cos(wa) * (r + 10), p.y + Math.sin(wa) * (r + 10), 2.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
      // The Core Beacon: a light-beam and pulsing rings over its world.
      if (sys.beacon) {
        const lit = state.beaconLit;
        const pulse = 0.6 + 0.4 * Math.sin(now / 420);
        const beam = ctx.createLinearGradient(p.x, p.y - r - 52, p.x, p.y - r);
        beam.addColorStop(0, lit ? 'rgba(255,240,180,0)' : 'rgba(255,209,102,0)');
        beam.addColorStop(1, lit ? `rgba(255,240,180,${0.75 * pulse})` : `rgba(255,209,102,${0.4 * pulse})`);
        ctx.fillStyle = beam;
        ctx.fillRect(p.x - 3, p.y - r - 52, 6, 52);
        ctx.fillStyle = lit ? '#fff3c4' : '#ffd166';
        ctx.font = 'bold 15px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★', p.x, p.y - r - 54);
        ctx.strokeStyle = lit ? `rgba(255,240,180,${0.55 * pulse})` : `rgba(255,209,102,${0.35 * pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 16 + Math.sin(now / 420) * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Charted: gold ring + check badge.
      if (state.charted[sys.id]) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 4.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(p.x + r + 6, p.y - r - 6, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3a2a05';
        ctx.font = 'bold 13px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('✓', p.x + r + 6, p.y - r - 1.5);
      }
      // Hazard badge: red warning until scanned, then a mapped shield.
      if (sys.hazard > 0 && !state.charted[sys.id]) {
        const hx = p.x + r + 8;
        const hy = p.y + r + 4;
        if (state.scanned[sys.id]) {
          this.badge(hx, hy, 'mapped ✓', 'rgba(8,40,30,0.92)', '#2ed573', '#c9ffe0', 10.5);
        } else {
          ctx.fillStyle = sys.hazard === 2 ? '#ff4757' : '#ff9f43';
          ctx.beginPath();
          ctx.moveTo(hx, hy - 10);
          ctx.lineTo(hx + 9.5, hy + 7);
          ctx.lineTo(hx - 9.5, hy + 7);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#1a0505';
          ctx.font = 'bold 12px Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('!', hx, hy + 4.5);
        }
      }
      // Wonder marker: gold star badge above the world until logged, then a
      // green-ringed star. Wonders are detectable from afar, like events.
      if (sys.wonder) {
        const wx = p.x;
        const wy = p.y - r - 15;
        const logged = state.codex.includes(sys.wonder);
        ctx.fillStyle = logged ? 'rgba(8,40,30,0.95)' : 'rgba(58,42,5,0.95)';
        ctx.beginPath();
        ctx.arc(wx, wy, 11.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = logged ? '#2ed573' : '#ffd166';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = logged ? '#7bed9f' : '#ffd166';
        ctx.font = 'bold 13px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('✧', wx, wy + 4.6);
      }
      // Anomaly badge: revealed icon after scan, faint ? after a visit.
      if (sys.anomaly) {
        const ax = p.x - r - 14;
        const ay = p.y - r - 4;
        if (state.scanned[sys.id]) {
          ctx.fillStyle = 'rgba(8,26,48,0.95)';
          ctx.beginPath();
          ctx.arc(ax, ay, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#7bdff2';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = '#aef3ff';
          ctx.font = 'bold 12.5px Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(ANOMALY_INFO[sys.anomaly].icon, ax, ay + 4.3);
        } else if (state.visited[sys.id]) {
          ctx.fillStyle = 'rgba(8,16,40,0.85)';
          ctx.beginPath();
          ctx.arc(ax, ay, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(210,222,255,0.9)';
          ctx.font = 'bold 12px Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('?', ax, ay + 4.2);
        }
      }
      // Cargo badge joins the name-pill stack below (drawn after all worlds
      // so no planet disc can paint over it).
      // Event signal marker (unresolved events are detectable from afar).
      if (sys.eventType && !state.eventDone[sys.id]) {
        const ex = p.x - r - 10;
        const ey = p.y + r + 6;
        ctx.fillStyle = 'rgba(30,16,52,0.92)';
        ctx.beginPath();
        ctx.arc(ex, ey, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c3a6ff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#e4d7ff';
        ctx.font = 'bold 12px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(EVENT_ICONS[sys.eventType], ex, ey + 4.3);
      } else if (sys.eventType && state.eventDone[sys.id]) {
        const ex = p.x - r - 10;
        const ey = p.y + r + 6;
        ctx.fillStyle = 'rgba(200,215,255,0.55)';
        ctx.font = 'bold 11px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(EVENT_ICONS[sys.eventType], ex, ey + 4);
      }
      // Name pills + pay/cargo badges were placed by layoutLabels before
      // the routes; they paint after every disc and marker below.
    }
    // Reach lettering over the routes, under the pills: chart lettering
    // that names the three regions without hiding a single label.
    for (const region of REGION_DEFS) {
      const members = galaxy.systems.filter((s) => s.region === region.id);
      if (!members.length) continue;
      const cx = members.reduce((sum, s) => sum + systemPixel(s).x, 0) / members.length;
      const cy = members.reduce((sum, s) => sum + systemPixel(s).y, 0) / members.length;
      ctx.font = '800 25px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      const text = region.name.toUpperCase().split('').join('  ');
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(4,7,22,0.55)';
      ctx.strokeText(text, cx, cy);
      ctx.fillStyle = region.color;
      ctx.globalAlpha = 0.5;
      ctx.fillText(text, cx, cy);
      ctx.globalAlpha = 1;
    }
    // Pay + cargo badges, then name pills on top — positions come from
    // layoutLabels, which already separated every rect in two dimensions.
    for (const b of layout.badges) this.badge(b.x, b.y, b.text, b.fill, b.stroke, b.fg, b.size);
    for (const pill of layout.pills) {
      ctx.font = 'bold 17px "Segoe UI", Arial, sans-serif';
      ctx.fillStyle = pill.isCurrent ? 'rgba(58,42,5,0.92)' : 'rgba(4,7,22,0.88)';
      roundRect(ctx, pill.lx - pill.nameW / 2, pill.ly - 12, pill.nameW, 24, 12);
      ctx.fill();
      ctx.strokeStyle = pill.isCurrent || pill.wonder ? '#ffd166' : 'rgba(120,150,230,0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = pill.isCurrent ? '#ffd166' : '#f2f5ff';
      ctx.textAlign = 'center';
      ctx.fillText(pill.label, pill.lx, pill.ly + 5.5);
    }
    // Traveled-route waypoint numbers, over everything on the map. Each
    // dot sits beside its leg, on whichever side clears the name pills.
    for (const dot of waypointDots) {
      const dx = dot.bx - dot.ax;
      const dy = dot.by - dot.ay;
      const len = Math.hypot(dx, dy) || 1;
      const candidates = [];
      for (const t of [0.5, 0.38, 0.62, 0.3, 0.7]) {
        for (const off of [22, -22, 36, -36, 50, -50]) {
          candidates.push({ x: dot.ax + dx * t + (-dy / len) * off, y: dot.ay + dy * t + (dx / len) * off });
        }
      }
      const hardRects = [...layout.pillRects, ...layout.badgeRects, ...legBadgeRects, ...layout.shipRects, layout.legend];
      const clearance = (c) => Math.min(
        ...hardRects.map((r) => rectDist(c, r)),
        ...layout.discs.map((r) => rectDist(c, r) + 8),
        999,
      );
      const spot = candidates.reduce((best, c) => (clearance(c) > clearance(best) ? c : best), candidates[0]);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(58,42,5,0.85)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#3a2a05';
      ctx.font = 'bold 11.5px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(dot.n), spot.x, spot.y + 4);
    }
    // Leg fuel badges, painted over the systems so they always read cleanly.
    for (const b of legBadges) this.badge(b.x, b.y, b.text, b.fill, b.stroke, b.fg, b.size);
    // Floaters: rising feedback texts.
    this.floaters = this.floaters.filter((f) => this.age(f.start, now) < 1600);
    for (const f of this.floaters) {
      const t = this.age(f.start, now) / 1600;
      ctx.font = 'bold 19px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = `rgba(3,5,16,${(0.9 * (1 - t * 0.5)).toFixed(2)})`;
      ctx.strokeText(f.text, f.x, f.y - t * 26);
      ctx.fillStyle = f.color;
      ctx.globalAlpha = 1 - t * 0.4;
      ctx.fillText(f.text, f.x, f.y - t * 26);
      ctx.globalAlpha = 1;
    }
    // Legend, bottom-left: how to read the map.
    {
      const items = LEGEND_ITEMS;
      ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
      const total = layout.legend.w;
      ctx.fillStyle = 'rgba(4,7,22,0.82)';
      roundRect(ctx, 10, MAP_H - 36, total, 26, 13);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,150,230,0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
      let x = 22;
      ctx.textAlign = 'left';
      for (const [icon, color, label] of items) {
        ctx.fillStyle = color;
        ctx.fillText(icon, x, MAP_H - 18.5);
        x += ctx.measureText(icon).width + 5;
        ctx.fillStyle = '#c9d6ff';
        ctx.fillText(label, x, MAP_H - 18.5);
        x += ctx.measureText(label).width + 15;
      }
    }
    // The ship herself (same position the label layout kept clear of).
    this.drawShip(layout.shipPos, now);
    // Flight completion.
    if (this.flight && now - this.flight.start >= this.flight.duration) {
      const done = this.flight.onDone;
      this.flight = null;
      done();
    }
  }
}
