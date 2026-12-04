// Canvas rendering: starfield, routes, planets, the Starfall with her engine
// flame, scan pings and flight animation. Drawing only — rules live in ship.js.

import { HOME_ID, ANOMALY_INFO } from './galaxy.js';
import { mulberry32 } from './random.js';

export const MAP_W = 920;
export const MAP_H = 640;
const PAD = 46;

/** Pixel position of a system on the canvas. */
export function systemPixel(system) {
  return {
    x: PAD + system.x * (MAP_W - PAD * 2),
    y: PAD + system.y * (MAP_H - PAD * 2),
  };
}

function makeStarfield(seed) {
  const rng = mulberry32(seed * 31 + 7);
  const stars = [];
  for (let i = 0; i < 220; i++) {
    stars.push({ x: rng() * MAP_W, y: rng() * MAP_H, r: 0.6 + rng() * 1.6, tw: rng() * Math.PI * 2 });
  }
  return stars;
}

export class MapRenderer {
  constructor(canvas, galaxy) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.galaxy = galaxy;
    this.stars = makeStarfield(galaxy.seed);
    this.flight = null; // { from, to, start, duration, onDone }
    this.pings = []; // { systemId, start }
    this.hoverId = null;
    this.selectedId = null;
    this.fast = false;
    // While a modal overlay (title/end) covers the map, jump-cost labels and
    // reachable pulses would peek out half-clipped from behind the panel, so
    // main.js turns them off until the player is actually flying.
    this.interactive = true;
  }

  setGalaxy(galaxy) {
    this.galaxy = galaxy;
    this.stars = makeStarfield(galaxy.seed);
    this.flight = null;
    this.pings = [];
  }

  /** Animate the ship along a route; onDone fires on arrival. */
  flyTo(fromId, toId, onDone) {
    if (this.fast) {
      onDone();
      return;
    }
    this.flight = { from: fromId, to: toId, start: performance.now(), duration: 900, onDone };
  }

  get flying() {
    return this.flight !== null;
  }

  ping(systemId) {
    this.pings.push({ systemId, start: performance.now() });
  }

  shipPosition(state, now) {
    if (!this.flight) {
      const p = systemPixel(this.galaxy.systems[state.current]);
      return { x: p.x + 30, y: p.y - 30, angle: -0.6, thrust: 0.3 };
    }
    const a = systemPixel(this.galaxy.systems[this.flight.from]);
    const b = systemPixel(this.galaxy.systems[this.flight.to]);
    const t = Math.min(1, (now - this.flight.start) / this.flight.duration);
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    // Slight drift: bow the path sideways so the ship visibly curves.
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const bow = Math.min(46, len * 0.14);
    const cx = mx + (-dy / len) * bow;
    const cy = my + (dx / len) * bow;
    const u = ease;
    const x = (1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * cx + u * u * b.x;
    const y = (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * cy + u * u * b.y;
    const tx = 2 * (1 - u) * (cx - a.x) + 2 * u * (b.x - cx);
    const ty = 2 * (1 - u) * (cy - a.y) + 2 * u * (b.y - cy);
    return { x, y, angle: Math.atan2(ty, tx), thrust: 0.7 + Math.sin(now / 40) * 0.3 };
  }

  drawShip(pos, now) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(pos.angle);
    ctx.scale(1.4, 1.4);
    // Engine flame: layered teardrops that flicker with thrust.
    const flicker = 0.8 + Math.sin(now / 30) * 0.25;
    const flameLen = 16 * pos.thrust * flicker + 4;
    const grad = ctx.createLinearGradient(-8, 0, -8 - flameLen, 0);
    grad.addColorStop(0, 'rgba(255,240,180,0.95)');
    grad.addColorStop(0.4, 'rgba(255,160,60,0.85)');
    grad.addColorStop(1, 'rgba(255,80,40,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-7, -3.4);
    ctx.lineTo(-8 - flameLen, 0);
    ctx.lineTo(-7, 3.4);
    ctx.closePath();
    ctx.fill();
    // Hull: a sleek survey dart with a gold canopy.
    ctx.fillStyle = '#e8ecff';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(-4, -6);
    ctx.lineTo(-8, -9);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-8, 9);
    ctx.lineTo(-4, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.ellipse(4, 0, 3.4, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  draw(state, now = performance.now()) {
    const { ctx, galaxy } = this;
    ctx.clearRect(0, 0, MAP_W, MAP_H);
    // Starfield with a gentle twinkle.
    for (const s of this.stars) {
      const a = 0.35 + 0.3 * Math.sin(now / 900 + s.tw);
      ctx.fillStyle = `rgba(210,225,255,${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    const traveled = new Set();
    for (let i = 1; i < state.route.length; i++) {
      const a = Math.min(state.route[i - 1], state.route[i]);
      const b = Math.max(state.route[i - 1], state.route[i]);
      traveled.add(`${a}-${b}`);
    }
    const reachable = new Map((galaxy.adjacency[state.current] ?? []).map((n) => [n.to, n.cost]));
    // Routes.
    for (const e of galaxy.edges) {
      const a = systemPixel(galaxy.systems[e.a]);
      const b = systemPixel(galaxy.systems[e.b]);
      const isTraveled = traveled.has(`${e.a}-${e.b}`);
      const isReachable = (e.a === state.current || e.b === state.current) && !this.flying && state.status === 'playing' && this.interactive;
      ctx.strokeStyle = isTraveled ? 'rgba(255,209,102,0.85)' : isReachable ? 'rgba(123,223,242,0.55)' : 'rgba(90,110,180,0.30)';
      ctx.lineWidth = isTraveled ? 3 : isReachable ? 2.2 : 1.4;
      ctx.setLineDash(isTraveled || isReachable ? [] : [5, 6]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (isReachable) {
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        ctx.font = 'bold 13px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(5,8,26,0.85)';
        const label = `${e.cost} fuel`;
        const w = ctx.measureText(label).width + 10;
        ctx.fillRect(mx - w / 2, my - 10, w, 19);
        ctx.fillStyle = e.cost <= state.fuel ? '#aef3ff' : '#ff8fa3';
        ctx.fillText(label, mx, my + 4);
      }
    }
    // Scan pings: expanding rings that answer the player's scan.
    this.pings = this.pings.filter((p) => now - p.start < 900);
    for (const p of this.pings) {
      const c = systemPixel(galaxy.systems[p.systemId]);
      const t = (now - p.start) / 900;
      ctx.strokeStyle = `rgba(123,223,242,${(1 - t).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 14 + t * 54, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Systems.
    for (const sys of galaxy.systems) {
      const p = systemPixel(sys);
      const isCurrent = sys.id === state.current;
      const isReachable = reachable.has(sys.id) && state.status === 'playing' && !this.flying && this.interactive;
      const affordable = isReachable && reachable.get(sys.id) <= state.fuel;
      if (isCurrent) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, sys.radius + 9 + Math.sin(now / 300) * 2, 0, Math.PI * 2);
        ctx.stroke();
      } else if (isReachable) {
        const pulse = 4 + Math.sin(now / 260) * 2.5;
        ctx.strokeStyle = affordable ? 'rgba(123,223,242,0.9)' : 'rgba(255,110,130,0.7)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, sys.radius + pulse + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (sys.id === this.selectedId || sys.id === this.hoverId) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, sys.radius + 13, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Planet disc with a lit limb.
      const grad = ctx.createRadialGradient(p.x - sys.radius * 0.4, p.y - sys.radius * 0.4, 2, p.x, p.y, sys.radius);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.25, sys.color);
      grad.addColorStop(1, '#101a3f');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, sys.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (sys.id === HOME_ID) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, sys.radius + 7, (sys.radius + 7) * 0.36, -0.35, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Charted marker: gold ring + check.
      if (state.charted[sys.id]) {
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, sys.radius + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.font = 'bold 15px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('✓', p.x + sys.radius + 2, p.y - sys.radius - 2);
      }
      // Anomaly: revealed icon after scan, faint ? before.
      if (sys.anomaly) {
        ctx.font = 'bold 15px Arial, sans-serif';
        ctx.textAlign = 'center';
        if (state.scanned[sys.id]) {
          ctx.fillStyle = 'rgba(10,20,50,0.9)';
          ctx.beginPath();
          ctx.arc(p.x - sys.radius - 4, p.y - sys.radius - 7, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#7bdff2';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.fillStyle = '#aef3ff';
          ctx.fillText(ANOMALY_INFO[sys.anomaly].icon, p.x - sys.radius - 4, p.y - sys.radius - 2);
        } else if (state.visited[sys.id]) {
          ctx.fillStyle = 'rgba(200,215,255,0.75)';
          ctx.fillText('?', p.x - sys.radius - 4, p.y - sys.radius - 2);
        }
      }
      // Name label: bold, outlined, readable at a glance and shrunk.
      ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(3,5,16,0.9)';
      const labelY = p.y + sys.radius + 20;
      ctx.strokeText(sys.name, p.x, labelY);
      ctx.fillStyle = isCurrent ? '#ffd166' : '#eef2ff';
      ctx.fillText(sys.name, p.x, labelY);
      if (sys.id !== HOME_ID && !state.charted[sys.id]) {
        ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
        ctx.strokeText(`+${sys.chartYield}✦`, p.x, labelY + 15);
        ctx.fillStyle = '#9fe8ff';
        ctx.fillText(`+${sys.chartYield}✦`, p.x, labelY + 15);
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
