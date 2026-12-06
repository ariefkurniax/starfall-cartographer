// Canvas rendering v3: nebula depth, seven planet types, a big detailed
// Starfall with engine trail, traveled-route waypoints, fuel-cost badges,
// hazard/anomaly/event/wonder/cargo markers, route preview with arrival
// fuel, a guided path home, scan sweeps, chart stamps — and a title-screen
// hero scene (giant showcase world, hyperspace arc) so the cover reads as
// exploration, not bookkeeping. Drawing only — rules live in ship.js.

import { CARGO_INFO, HOME_ID, ANOMALY_INFO, WONDER_DEFS } from './galaxy.js';
import { mulberry32 } from './random.js';
import { shortestPath } from './solver.js';
import { GOAL_CHARTED, chartPayout, chartedCount, effectiveJumpCost, scanBonus } from './ship.js';
import { drawPlanetDisc, drawShipSilhouette, drawWonderArt } from './viewport.js';

export const MAP_W = 920;
export const MAP_H = 640;
const PAD = 52;
const PAD_TOP = 118; // leaves the top strip clear for the title banner
const PAD_BOT = 48;

const EVENT_ICONS = { derelict: '⚠', storm: '☀', comet: '☄', beacon: '◉', distress: '⚑' };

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
    this.floaters.push({ x: p.x - 26, y: p.y - this.galaxy.systems[systemId].radius - 56, text: `+${payout}✦ CHARTED`, color: '#ffd166', start: this.lastNow });
  }

  floatText(systemId, text, color = '#aef3ff') {
    const sys = this.galaxy.systems[systemId];
    const p = systemPixel(sys);
    if (this.fast) this.floaters = [];
    this.floaters.push({ x: p.x - 26, y: p.y - sys.radius - 56, text, color, start: this.lastNow });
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
    const promise = '12 systems · ✧ 3 wonders · ▦ cargo in the deep · 5 charts to win';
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
    // Guided path home once the survey goal is met.
    let homePath = null;
    if (chartedCount(state) >= GOAL_CHARTED && state.current !== HOME_ID && state.status === 'playing') {
      homePath = shortestPath(galaxy, state.current, HOME_ID, state.upgrades.engine ? 1 : 0).path;
    }
    const homeEdges = new Set();
    if (homePath) {
      for (let i = 1; i < homePath.length; i++) {
        homeEdges.add(`${Math.min(homePath[i - 1], homePath[i])}-${Math.max(homePath[i - 1], homePath[i])}`);
      }
    }
    const legBadges = [];
    const payBadges = [];
    const namePills = [];
    const waypointDots = [];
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
        ctx.strokeStyle = 'rgba(255,209,102,0.85)';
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
        const avoid = [
          { x: from.x, y: from.y + fromSys.radius + 22, pad: 112 },
          { x: to.x, y: to.y + toSys.radius + 22, pad: 112 },
          { x: from.x, y: from.y, pad: fromSys.radius + 34 },
          { x: to.x, y: to.y, pad: toSys.radius + 34 },
          { x: from.x + fromSys.radius + 27, y: from.y - fromSys.radius - 21, pad: 84 },
          { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, pad: 26 },
          ...this.floaters.map((f) => ({ x: f.x, y: f.y, pad: 72 })),
        ];
        let best = null;
        for (const t of [0.5, 0.65, 0.35, 0.75, 0.25]) {
          for (const off of [30, -30, 48, -48, 66, -66]) {
            const cx = Math.max(80, Math.min(MAP_W - 80, from.x + dx * t + px * off));
            const cy = Math.max(138, Math.min(MAP_H - 54, from.y + dy * t + py * off));
            let score = Infinity;
            for (const a of avoid) score = Math.min(score, Math.hypot(cx - a.x, cy - a.y) - a.pad);
            if (!best || score > best.score) best = { x: cx, y: cy, score };
          }
        }
        const legCost = effectiveJumpCost(state, e.cost);
        if (isPreview) {
          const left = state.fuel - legCost;
          legBadges.push({ x: best.x, y: best.y, text: `−${legCost} fuel → ${left} left`, fill: left >= 0 ? 'rgba(8,40,30,0.95)' : 'rgba(52,10,22,0.95)', stroke: left >= 0 ? '#2ed573' : '#ff5a6e', fg: left >= 0 ? '#c9ffe0' : '#ffb3c1', size: 14 });
        } else {
          const afford = legCost <= state.fuel;
          legBadges.push({ x: best.x, y: best.y, text: afford ? `${legCost} fuel` : `${legCost} fuel ✕`, fill: afford ? 'rgba(8,30,44,0.92)' : 'rgba(52,10,22,0.92)', stroke: afford ? '#7bdff2' : '#ff5a6e', fg: afford ? '#aef3ff' : '#ffb3c1', size: 13 });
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
      // Name pill + pay/cargo stack, clamped inside the map. Worlds near
      // the bottom edge flip the stack above the planet so the legend strip
      // stays clear.
      ctx.font = 'bold 17px "Segoe UI", Arial, sans-serif';
      const label = sys.wonder ? `✧ ${sys.name}` : sys.name;
      const nameW = ctx.measureText(label).width + 18;
      const stackBottom = p.y + r + 34
        + (sys.id !== HOME_ID && !state.charted[sys.id] ? 25 : 0)
        + (sys.cargo && state.visited[sys.id] ? 23 : 0);
      const flipped = stackBottom > MAP_H - 40;
      // When an event/end sheet covers the map's right strip, keep pills
      // out of it so names never hide behind the sheet.
      const sheetEdge = state.pendingEvent || state.status !== 'playing' ? MAP_W - 368 : MAP_W;
      let lx = Math.max(nameW / 2 + 4, Math.min(sheetEdge - nameW / 2 - 4, p.x));
      if (flipped && sys.wonder) lx = Math.min(MAP_W - nameW / 2 - 4, lx + 48);
      const ly = flipped ? p.y - r - 24 : Math.min(MAP_H - 34, p.y + r + 22);
      const dir = flipped ? -1 : 1;
      // Pills are painted after every world disc (collected here) so a
      // neighbour's planet can never cover a name.
      namePills.push({ lx, ly, nameW, label, isCurrent, wonder: Boolean(sys.wonder) });
      let stackY = ly + dir * 25;
      if (sys.id !== HOME_ID && !state.charted[sys.id]) {
        const payout = chartPayout(state, sys);
        const bonus = state.scanned[sys.id] ? ` (incl +${scanBonus(state)} mapped)` : '';
        payBadges.push({ x: lx, y: stackY, text: `+${payout} charts${bonus}`, fill: 'rgba(8,26,48,0.92)', stroke: '#3a6ea5', fg: '#9fe8ff', size: 12.5 });
        stackY += dir * 23;
      } else if (sys.id === HOME_ID) {
        // Beside the name pill, nudged west so neighbour badges stay clear.
        payBadges.push({ x: Math.max(64, lx - 28), y: ly + dir * 24, text: chartedCount(state) >= GOAL_CHARTED ? '★ RETURN HERE' : 'home berth', fill: 'rgba(58,42,5,0.92)', stroke: '#ffd166', fg: '#ffe9b0', size: 11.5 });
      }
      if (sys.cargo && state.visited[sys.id]) {
        const info = CARGO_INFO[sys.cargo.type];
        if (state.cargoCollected[sys.id]) {
          payBadges.push({ x: lx, y: stackY, text: `${info.icon} ${info.label} cargo ✓`, fill: 'rgba(8,40,30,0.92)', stroke: '#2ed573', fg: '#c9ffe0', size: 11.5 });
        } else {
          payBadges.push({ x: lx, y: stackY, text: `${info.icon} ${info.label} cargo ×${sys.cargo.units}`, fill: 'rgba(8,26,48,0.92)', stroke: '#3a6ea5', fg: '#9fe8ff', size: 11.5 });
        }
      }
    }
    // Pay + cargo badges, painted over the worlds. A badge that would land
    // on a planet disc or a name pill is nudged sideways until it is clear.
    const badgeSize = (b) => {
      ctx.font = `bold ${b.size}px "Segoe UI", Arial, sans-serif`;
      return { w: ctx.measureText(b.text).width + 14, h: b.size + 9 };
    };
    const badgeClear = (b, x) => {
      const { w, h } = badgeSize(b);
      for (const sys of galaxy.systems) {
        const p = systemPixel(sys);
        const nx = Math.max(x - w / 2, Math.min(x + w / 2, p.x));
        const ny = Math.max(b.y - h / 2, Math.min(b.y + h / 2, p.y));
        if (Math.hypot(nx - p.x, ny - p.y) < sys.radius + 3) return false;
      }
      for (const pill of namePills) {
        if (Math.abs(x - pill.lx) < (w + pill.nameW) / 2 && Math.abs(b.y - pill.ly) < (h + 24) / 2) return false;
      }
      return true;
    };
    for (const b of payBadges) {
      const { w } = badgeSize(b);
      let bx = b.x;
      if (!badgeClear(b, bx)) {
        for (const off of [-54, 54, -88, 88, -122, 122]) {
          const cand = Math.max(w / 2 + 4, Math.min(MAP_W - w / 2 - 4, b.x + off));
          if (badgeClear(b, cand)) { bx = cand; break; }
        }
      }
      this.badge(bx, b.y, b.text, b.fill, b.stroke, b.fg, b.size);
    }
    // Name pills on top of discs and badges; a pill that would cover a
    // neighbour's pill slides sideways until both names read cleanly.
    const placedPills = [];
    const pillMaxX = state.pendingEvent || state.status !== 'playing' ? MAP_W - 368 : MAP_W;
    for (const pill of namePills) {
      const collides = (x) => placedPills.some((p) => Math.abs(x - p.lx) < (pill.nameW + p.nameW) / 2 && Math.abs(pill.ly - p.ly) < 24);
      if (collides(pill.lx)) {
        for (const off of [-58, 58, -96, 96, -134, 134]) {
          const cand = Math.max(pill.nameW / 2 + 4, Math.min(pillMaxX - pill.nameW / 2 - 4, pill.lx + off));
          if (!collides(cand)) { pill.lx = cand; break; }
        }
      }
      placedPills.push(pill);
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
      const mx = (dot.ax + dot.bx) / 2;
      const my = (dot.ay + dot.by) / 2;
      const candidates = [22, -22, 36, -36].map((off) => ({ x: mx + (-dy / len) * off, y: my + (dx / len) * off }));
      const clearance = (c) => Math.min(...placedPills.map((p) => {
        const nx = Math.max(p.lx - p.nameW / 2, Math.min(p.lx + p.nameW / 2, c.x));
        const ny = Math.max(p.ly - 12, Math.min(p.ly + 12, c.y));
        return Math.hypot(c.x - nx, c.y - ny);
      }), 999);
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
      const items = [
        ['✓', '#ffd166', 'charted'],
        ['!', '#ff9f43', 'hazard — scan to map'],
        ['+N', '#9fe8ff', 'charts when charted'],
        ['✧', '#ffd166', 'wonder — codex +2✦'],
        ['▦', '#9fe8ff', 'cargo — scan to load'],
        ['☄☀⚠◉⚑', '#e4d7ff', 'event signals'],
      ];
      ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
      let total = 16;
      for (const [icon, , label] of items) total += ctx.measureText(`${icon} ${label}`).width + 20;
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
    // The ship herself.
    this.drawShip(this.shipPosition(state, now), now);
    // Flight completion.
    if (this.flight && now - this.flight.start >= this.flight.duration) {
      const done = this.flight.onDone;
      this.flight = null;
      done();
    }
  }
}
