// Canvas rendering v2: nebula depth, seven planet types, a big detailed
// Starfall with engine trail, traveled-route waypoints, fuel-cost badges,
// hazard/anomaly/event markers, route preview with arrival fuel, a guided
// path home once the survey is complete, scan sweeps and chart stamps.
// Drawing only — rules live in ship.js. Everything is code-drawn; no assets.

import { HOME_ID, ANOMALY_INFO } from './galaxy.js';
import { mulberry32 } from './random.js';
import { shortestPath } from './solver.js';
import { GOAL_CHARTED, chartedCount } from './ship.js';

export const MAP_W = 920;
export const MAP_H = 640;
const PAD = 52;
const PAD_TOP = 118; // leaves the top strip clear for the title banner
const PAD_BOT = 48;

const EVENT_ICONS = { derelict: '⚠', storm: '☀', comet: '☄', beacon: '◉' };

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
    this.floaters.push({ x: p.x - 16, y: p.y - this.galaxy.systems[systemId].radius - 36, text: `+${payout}✦ CHARTED`, color: '#ffd166', start: this.lastNow });
  }

  floatText(systemId, text, color = '#aef3ff') {
    const sys = this.galaxy.systems[systemId];
    const p = systemPixel(sys);
    if (this.fast) this.floaters = [];
    this.floaters.push({ x: p.x - 16, y: p.y - sys.radius - 36, text, color, start: this.lastNow });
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
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(pos.angle);
    ctx.scale(2.05, 2.05);
    // Engine flame: layered teardrops that flicker with thrust.
    const flicker = 0.82 + Math.sin(now / 30) * 0.22;
    const flameLen = 15 * pos.thrust * flicker + 4;
    const grad = ctx.createLinearGradient(-8, 0, -8 - flameLen, 0);
    grad.addColorStop(0, 'rgba(255,245,190,0.98)');
    grad.addColorStop(0.35, 'rgba(255,170,60,0.9)');
    grad.addColorStop(0.75, 'rgba(255,90,40,0.55)');
    grad.addColorStop(1, 'rgba(255,80,40,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-7, -3.6);
    ctx.lineTo(-8 - flameLen, 0);
    ctx.lineTo(-7, 3.6);
    ctx.closePath();
    ctx.fill();
    // Wings.
    ctx.fillStyle = '#8fa5e8';
    ctx.strokeStyle = '#2b3a75';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-2, -3);
    ctx.lineTo(-10, -11);
    ctx.lineTo(-6, -11.5);
    ctx.lineTo(-4, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2, 3);
    ctx.lineTo(-10, 11);
    ctx.lineTo(-6, 11.5);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Hull: a sleek survey dart with panel lines and a gold canopy.
    const hullGrad = ctx.createLinearGradient(0, -7, 0, 7);
    hullGrad.addColorStop(0, '#ffffff');
    hullGrad.addColorStop(0.5, '#dbe4ff');
    hullGrad.addColorStop(1, '#93a7e8');
    ctx.fillStyle = hullGrad;
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(15, 0);
    ctx.lineTo(2, -5.4);
    ctx.lineTo(-6, -6.4);
    ctx.lineTo(-8.5, 0);
    ctx.lineTo(-6, 6.4);
    ctx.lineTo(2, 5.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(43,58,117,0.55)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(2, -5.4);
    ctx.lineTo(1, 5.4);
    ctx.moveTo(-4, -6);
    ctx.lineTo(-4.5, 6);
    ctx.stroke();
    // Canopy + sensor dome.
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.ellipse(6, 0, 4.2, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath();
    ctx.ellipse(7.2, -0.7, 1.8, 1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7bdff2';
    ctx.beginPath();
    ctx.arc(-1, 0, 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Name tag so the ship reads as the player's vessel at a glance.
    ctx.font = 'bold 11px "Segoe UI", Arial, sans-serif';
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
    const { ctx } = this;
    const r = sys.radius;
    // Atmosphere glow.
    const glow = ctx.createRadialGradient(p.x, p.y, r * 0.6, p.x, p.y, r * 2.1);
    glow.addColorStop(0, 'rgba(255,255,255,0.10)');
    glow.addColorStop(0.45, 'rgba(160,190,255,0.06)');
    glow.addColorStop(1, 'rgba(120,150,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 2.1, 0, Math.PI * 2);
    ctx.fill();
    // Ring behind the disc (ringed worlds + home station).
    if (sys.planetType === 'ringed' || sys.planetType === 'station') {
      ctx.strokeStyle = sys.planetType === 'station' ? 'rgba(255,209,102,0.85)' : 'rgba(220,230,255,0.55)';
      ctx.lineWidth = sys.planetType === 'station' ? 3 : 4.5;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 1.75, r * 0.52, -0.32, Math.PI * 0.95, Math.PI * 2.05);
      ctx.stroke();
    }
    // Base disc with lit limb.
    const grad = ctx.createRadialGradient(p.x - r * 0.42, p.y - r * 0.42, 2, p.x, p.y, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.28, sys.color);
    grad.addColorStop(1, '#0d1738');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    // Surface detail per planet type, clipped to the disc.
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.clip();
    const rng = mulberry32(sys.id * 977 + 13);
    if (sys.planetType === 'banded' || sys.planetType === 'gas') {
      for (let i = 0; i < 5; i++) {
        const y = p.y - r + (i + 0.5) * (r * 0.4);
        ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.16)' : 'rgba(10,16,48,0.20)';
        ctx.beginPath();
        ctx.ellipse(p.x, y, r, r * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (sys.planetType === 'gas') {
        ctx.fillStyle = 'rgba(255,120,90,0.5)';
        ctx.beginPath();
        ctx.ellipse(p.x + r * 0.3, p.y + r * 0.25, r * 0.3, r * 0.17, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (sys.planetType === 'cratered') {
      for (let i = 0; i < 7; i++) {
        const cx = p.x + (rng() - 0.5) * r * 1.3;
        const cy = p.y + (rng() - 0.5) * r * 1.3;
        const cr = 2 + rng() * r * 0.2;
        ctx.fillStyle = 'rgba(10,16,48,0.35)';
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    } else if (sys.planetType === 'icy') {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - r * 0.72, r * 0.62, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(p.x - r * 0.6 + rng() * r * 0.4, p.y - r * 0.2 + i * r * 0.3);
        ctx.lineTo(p.x + r * 0.2 + rng() * r * 0.4, p.y - r * 0.1 + i * r * 0.3);
        ctx.stroke();
      }
    } else if (sys.planetType === 'lava') {
      ctx.strokeStyle = 'rgba(255,140,40,0.85)';
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        let x = p.x - r * 0.7 + rng() * r * 0.5;
        let y = p.y - r * 0.6 + rng() * r * 1.1;
        ctx.moveTo(x, y);
        for (let j = 0; j < 3; j++) {
          x += r * 0.3;
          y += (rng() - 0.5) * r * 0.4;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,190,80,0.7)';
      ctx.beginPath();
      ctx.arc(p.x + r * 0.25, p.y - r * 0.2, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else if (sys.planetType === 'terran') {
      ctx.fillStyle = 'rgba(90,220,140,0.5)';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.ellipse(p.x + (rng() - 0.5) * r * 1.1, p.y + (rng() - 0.5) * r * 1.1, r * (0.2 + rng() * 0.25), r * (0.14 + rng() * 0.18), rng() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.ellipse(p.x - r * 0.2, p.y - r * 0.35, r * 0.45, r * 0.13, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (sys.planetType === 'station') {
      ctx.strokeStyle = 'rgba(255,240,200,0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.x - r * 0.8, p.y);
      ctx.lineTo(p.x + r * 0.8, p.y);
      ctx.moveTo(p.x, p.y - r * 0.8);
      ctx.lineTo(p.x, p.y + r * 0.8);
      ctx.stroke();
      const blink = Math.sin(now / 280) > 0 ? '#ff5a6e' : 'rgba(255,90,110,0.25)';
      ctx.fillStyle = blink;
      ctx.beginPath();
      ctx.arc(p.x, p.y - r * 0.8, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Terminator shadow for depth.
    const shade = ctx.createRadialGradient(p.x - r * 0.5, p.y - r * 0.5, r * 0.2, p.x, p.y, r * 1.05);
    shade.addColorStop(0.55, 'rgba(0,0,10,0)');
    shade.addColorStop(1, 'rgba(0,0,12,0.42)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Ring front arc + rim.
    if (sys.planetType === 'ringed' || sys.planetType === 'station') {
      ctx.strokeStyle = sys.planetType === 'station' ? 'rgba(255,209,102,0.95)' : 'rgba(235,242,255,0.75)';
      ctx.lineWidth = sys.planetType === 'station' ? 3 : 4.5;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 1.75, r * 0.52, -0.32, Math.PI * 0.05, Math.PI * 0.95);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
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
    const traveled = new Map();
    for (let i = 1; i < state.route.length; i++) {
      const a = Math.min(state.route[i - 1], state.route[i]);
      const b = Math.max(state.route[i - 1], state.route[i]);
      traveled.set(`${a}-${b}`, i);
    }
    const reachable = new Map((galaxy.adjacency[state.current] ?? []).map((n) => [n.to, n.cost]));
    const playing = state.status === 'playing' && !this.flying && this.interactive;
    const focusId = this.hoverId ?? this.selectedId;
    const previewId = playing && focusId !== null && reachable.has(focusId) ? focusId : null;
    // Guided path home once the survey goal is met.
    let homePath = null;
    if (chartedCount(state) >= GOAL_CHARTED && state.current !== HOME_ID && state.status === 'playing') {
      homePath = shortestPath(galaxy, state.current, HOME_ID).path;
    }
    const homeEdges = new Set();
    if (homePath) {
      for (let i = 1; i < homePath.length; i++) {
        homeEdges.add(`${Math.min(homePath[i - 1], homePath[i])}-${Math.max(homePath[i - 1], homePath[i])}`);
      }
    }
    const legBadges = [];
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
      // Waypoint number on traveled legs.
      if (isTraveled) {
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(mx, my, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3a2a05';
        ctx.font = 'bold 11px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(traveled.get(key)), mx, my + 3.8);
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
        if (isPreview) {
          const left = state.fuel - e.cost;
          legBadges.push({ x: best.x, y: best.y, text: `−${e.cost} fuel → ${left} left`, fill: left >= 0 ? 'rgba(8,40,30,0.95)' : 'rgba(52,10,22,0.95)', stroke: left >= 0 ? '#2ed573' : '#ff5a6e', fg: left >= 0 ? '#c9ffe0' : '#ffb3c1', size: 13.5 });
        } else {
          const afford = e.cost <= state.fuel;
          legBadges.push({ x: best.x, y: best.y, text: afford ? `${e.cost} fuel` : `${e.cost} fuel ✕`, fill: afford ? 'rgba(8,30,44,0.92)' : 'rgba(52,10,22,0.92)', stroke: afford ? '#7bdff2' : '#ff5a6e', fg: afford ? '#aef3ff' : '#ffb3c1', size: 12.5 });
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
      // Anomaly badge: revealed icon after scan, faint ? after a visit.
      if (sys.anomaly) {
        const ax = p.x - r - 8;
        const ay = p.y - r - 6;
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
      // Name pill + chart-pay pill, clamped inside the map.
      ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
      const nameW = ctx.measureText(sys.name).width + 18;
      const lx = Math.max(nameW / 2 + 4, Math.min(MAP_W - nameW / 2 - 4, p.x));
      const ly = Math.min(MAP_H - 34, p.y + r + 22);
      ctx.fillStyle = isCurrent ? 'rgba(58,42,5,0.92)' : 'rgba(4,7,22,0.88)';
      roundRect(ctx, lx - nameW / 2, ly - 12, nameW, 24, 12);
      ctx.fill();
      ctx.strokeStyle = isCurrent ? '#ffd166' : 'rgba(120,150,230,0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = isCurrent ? '#ffd166' : '#f2f5ff';
      ctx.textAlign = 'center';
      ctx.fillText(sys.name, lx, ly + 5.5);
      if (sys.id !== HOME_ID && !state.charted[sys.id]) {
        const payout = sys.chartYield + (state.scanned[sys.id] ? 2 : 0);
        const bonus = state.scanned[sys.id] ? ' (+2 mapped)' : '';
        this.badge(lx, ly + 24, `+${payout} charts${bonus}`, 'rgba(8,26,48,0.9)', '#3a6ea5', '#9fe8ff', 12);
      } else if (sys.id === HOME_ID) {
        // Below the name pill, nudged west so neighbour badges stay clear.
        this.badge(Math.max(64, lx - 28), ly + 24, chartedCount(state) >= GOAL_CHARTED ? '★ RETURN HERE' : 'home berth', 'rgba(58,42,5,0.9)', '#ffd166', '#ffe9b0', 11.5);
      }
    }
    // Leg fuel badges, painted over the systems so they always read cleanly.
    for (const b of legBadges) this.badge(b.x, b.y, b.text, b.fill, b.stroke, b.fg, b.size);
    // Floaters: rising feedback texts.
    this.floaters = this.floaters.filter((f) => this.age(f.start, now) < 1600);
    for (const f of this.floaters) {
      const t = this.age(f.start, now) / 1600;
      ctx.font = 'bold 17px "Segoe UI", Arial, sans-serif';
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
        ['☄☀⚠◉', '#e4d7ff', 'event signals'],
      ];
      ctx.font = 'bold 11.5px "Segoe UI", Arial, sans-serif';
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
