// Scene art: the cockpit viewport (a large close-up of the current world
// with the Starfall in frame), the code-drawn planet discs and ship
// silhouette the map shares, wonder overlays, and the illustration band for
// event sheets. Drawing only — rules live in ship.js. No external assets.

import { mulberry32 } from './random.js';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The Starfall herself: sleek survey dart, gold canopy, flickering flame. */
export function drawShipSilhouette(ctx, x, y, angle, scale, thrust, now) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  const flicker = 0.82 + Math.sin(now / 30) * 0.22;
  const flameLen = 15 * thrust * flicker + 4;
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
}

/**
 * One code-drawn world: atmosphere glow, lit disc, per-type surface detail,
 * terminator shadow, rings. Detail density scales with radius so the
 * viewport close-up earns its size.
 */
export function drawPlanetDisc(ctx, sys, x, y, r, now) {
  const big = r > 40;
  const glow = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 2.1);
  glow.addColorStop(0, 'rgba(255,255,255,0.12)');
  glow.addColorStop(0.45, 'rgba(160,190,255,0.07)');
  glow.addColorStop(1, 'rgba(120,150,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
  ctx.fill();
  if (sys.planetType === 'ringed' || sys.planetType === 'station') {
    ctx.strokeStyle = sys.planetType === 'station' ? 'rgba(255,209,102,0.85)' : 'rgba(220,230,255,0.55)';
    ctx.lineWidth = Math.max(2, r * 0.16);
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.75, r * 0.52, -0.32, Math.PI * 0.95, Math.PI * 2.05);
    ctx.stroke();
    if (big) {
      ctx.strokeStyle = 'rgba(200,215,255,0.3)';
      ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.95, r * 0.58, -0.32, Math.PI * 0.95, Math.PI * 2.05);
      ctx.stroke();
    }
  }
  const grad = ctx.createRadialGradient(x - r * 0.42, y - r * 0.42, 2, x, y, r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.28, sys.color);
  grad.addColorStop(1, '#0d1738');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  const rng = mulberry32(sys.id * 977 + 13);
  if (sys.planetType === 'banded' || sys.planetType === 'gas') {
    const bands = big ? 8 : 5;
    for (let i = 0; i < bands; i++) {
      const by = y - r + (i + 0.5) * (r * 2 / bands);
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.16)' : 'rgba(10,16,48,0.20)';
      ctx.beginPath();
      ctx.ellipse(x, by, r, r * (2 / bands) * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (sys.planetType === 'gas') {
      ctx.fillStyle = 'rgba(255,120,90,0.55)';
      ctx.beginPath();
      ctx.ellipse(x + r * 0.3, y + r * 0.25, r * 0.3, r * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,200,170,0.5)';
      ctx.lineWidth = Math.max(1, r * 0.03);
      ctx.beginPath();
      ctx.ellipse(x + r * 0.3, y + r * 0.25, r * 0.38, r * 0.22, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (sys.planetType === 'cratered') {
    const craters = big ? 16 : 7;
    for (let i = 0; i < craters; i++) {
      const cx = x + (rng() - 0.5) * r * 1.35;
      const cy = y + (rng() - 0.5) * r * 1.35;
      const cr = 2 + rng() * r * 0.2;
      ctx.fillStyle = 'rgba(10,16,48,0.35)';
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = Math.max(1, r * 0.02);
      ctx.stroke();
    }
  } else if (sys.planetType === 'icy') {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.72, r * 0.62, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.78, r * 0.5, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = Math.max(1, r * 0.03);
    const cracks = big ? 6 : 3;
    for (let i = 0; i < cracks; i++) {
      ctx.beginPath();
      ctx.moveTo(x - r * 0.6 + rng() * r * 0.4, y - r * 0.35 + i * r * 0.16);
      ctx.lineTo(x + r * 0.2 + rng() * r * 0.4, y - r * 0.25 + i * r * 0.16);
      ctx.stroke();
    }
  } else if (sys.planetType === 'lava') {
    ctx.strokeStyle = 'rgba(255,140,40,0.85)';
    ctx.lineWidth = Math.max(1.4, r * 0.045);
    const cracks = big ? 7 : 4;
    for (let i = 0; i < cracks; i++) {
      ctx.beginPath();
      let cx = x - r * 0.7 + rng() * r * 0.5;
      let cy = y - r * 0.6 + rng() * r * 1.1;
      ctx.moveTo(cx, cy);
      for (let j = 0; j < 3; j++) {
        cx += r * 0.3;
        cy += (rng() - 0.5) * r * 0.4;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,190,80,0.7)';
    ctx.beginPath();
    ctx.arc(x + r * 0.25, y - r * 0.2, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  } else if (sys.planetType === 'terran') {
    ctx.fillStyle = 'rgba(90,220,140,0.5)';
    const blobs = big ? 7 : 4;
    for (let i = 0; i < blobs; i++) {
      ctx.beginPath();
      ctx.ellipse(x + (rng() - 0.5) * r * 1.15, y + (rng() - 0.5) * r * 1.15, r * (0.2 + rng() * 0.25), r * (0.14 + rng() * 0.18), rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    const clouds = big ? 4 : 1;
    for (let i = 0; i < clouds; i++) {
      ctx.beginPath();
      ctx.ellipse(x + (rng() - 0.5) * r * 1.1, y + (rng() - 0.5) * r * 1.1, r * 0.4, r * 0.11, -0.3 + rng() * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sys.planetType === 'station') {
    ctx.strokeStyle = 'rgba(255,240,200,0.85)';
    ctx.lineWidth = Math.max(1.2, r * 0.035);
    ctx.beginPath();
    ctx.moveTo(x - r * 0.8, y);
    ctx.lineTo(x + r * 0.8, y);
    ctx.moveTo(x, y - r * 0.8);
    ctx.lineTo(x, y + r * 0.8);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,240,200,0.9)';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
    const blink = Math.sin(now / 280) > 0 ? '#ff5a6e' : 'rgba(255,90,110,0.25)';
    ctx.fillStyle = blink;
    ctx.beginPath();
    ctx.arc(x, y - r * 0.8, Math.max(2, r * 0.07), 0, Math.PI * 2);
    ctx.fill();
    if (big) {
      ctx.fillStyle = '#7bdff2';
      for (const [dx, dy] of [[-0.55, -0.3], [0.5, 0.35], [-0.35, 0.5], [0.62, -0.42]]) {
        ctx.beginPath();
        ctx.arc(x + dx * r, y + dy * r, r * 0.045, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const shade = ctx.createRadialGradient(x - r * 0.5, y - r * 0.5, r * 0.2, x, y, r * 1.05);
  shade.addColorStop(0.55, 'rgba(0,0,10,0)');
  shade.addColorStop(1, 'rgba(0,0,12,0.42)');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (sys.planetType === 'ringed' || sys.planetType === 'station') {
    ctx.strokeStyle = sys.planetType === 'station' ? 'rgba(255,209,102,0.95)' : 'rgba(235,242,255,0.75)';
    ctx.lineWidth = Math.max(2, r * 0.16);
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.75, r * 0.52, -0.32, Math.PI * 0.05, Math.PI * 0.95);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = Math.max(1, r * 0.025);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

/** Wonder overlay art drawn around a large planet disc. */
export function drawWonderArt(ctx, wonder, x, y, r, now) {
  if (wonder === 'dyson') {
    // Mirror shards arcing over the star-side limb.
    ctx.fillStyle = 'rgba(255,224,150,0.95)';
    for (let i = 0; i < 7; i++) {
      const a = -2.4 + i * 0.42 + Math.sin(now / 900 + i) * 0.03;
      const sx = x + Math.cos(a) * r * 1.45;
      const sy = y + Math.sin(a) * r * 1.45;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(a + 0.8);
      ctx.beginPath();
      ctx.moveTo(-r * 0.16, 0);
      ctx.lineTo(0, -r * 0.09);
      ctx.lineTo(r * 0.16, 0);
      ctx.lineTo(0, r * 0.09);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = 'rgba(255,209,102,0.5)';
    ctx.lineWidth = Math.max(1, r * 0.02);
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.45, -2.5, -0.2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (wonder === 'reef') {
    // Crystal spires rising from the lower limb + sound rings.
    const rng = mulberry32(4242);
    for (let i = 0; i < 6; i++) {
      const bx = x - r * 0.75 + i * r * 0.3 + rng() * r * 0.08;
      const by = y + r * 0.62;
      const hgt = r * (0.35 + rng() * 0.3);
      ctx.fillStyle = 'rgba(150,240,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(bx - r * 0.07, by);
      ctx.lineTo(bx, by - hgt);
      ctx.lineTo(bx + r * 0.07, by);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(174,243,255,0.55)';
    ctx.lineWidth = Math.max(1, r * 0.02);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(x, y + r * 0.35, r * (0.5 + i * 0.28) + Math.sin(now / 500 + i) * 2, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  } else if (wonder === 'gate') {
    // A standing aurora arch over the planet.
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = `hsla(${150 + i * 35}, 90%, ${62 - i * 6}%, ${0.75 - i * 0.18})`;
      ctx.lineWidth = Math.max(2, r * (0.09 - i * 0.02));
      ctx.beginPath();
      ctx.arc(x, y + r * 0.55, r * (1.35 - i * 0.16), Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(220,255,240,0.9)';
    for (const dx of [-1.28, 1.28]) {
      ctx.beginPath();
      ctx.arc(x + dx * r, y + r * 0.55, Math.max(2, r * 0.05), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (wonder === 'spire') {
    // A tower of lightning-glass with arcs crawling up its facets.
    const bx = x + r * 0.45;
    const by = y + r * 0.55;
    const grad = ctx.createLinearGradient(bx, by - r * 1.5, bx, by);
    grad.addColorStop(0, 'rgba(200,245,255,0.95)');
    grad.addColorStop(1, 'rgba(90,160,255,0.55)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx - r * 0.16, by);
    ctx.lineTo(bx - r * 0.05, by - r * 1.1);
    ctx.lineTo(bx, by - r * 1.55);
    ctx.lineTo(bx + r * 0.07, by - r * 1.05);
    ctx.lineTo(bx + r * 0.18, by);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,170,0.9)';
    ctx.lineWidth = Math.max(1, r * 0.025);
    for (let i = 0; i < 3; i++) {
      const t = (now / 700 + i * 0.33) % 1;
      ctx.beginPath();
      ctx.moveTo(bx - r * 0.12 + t * r * 0.2, by - r * (0.2 + t * 1.1));
      ctx.lineTo(bx - r * 0.02 + t * r * 0.15, by - r * (0.32 + t * 1.1));
      ctx.lineTo(bx - r * 0.1 + t * r * 0.22, by - r * (0.45 + t * 1.1));
      ctx.stroke();
    }
  } else if (wonder === 'tide') {
    // Ancient rings pumping a tide of charged dust in and out.
    for (let i = 0; i < 3; i++) {
      const rr = r * (1.25 + i * 0.22) + Math.sin(now / 800 + i) * r * 0.05;
      ctx.strokeStyle = `rgba(140,220,255,${0.6 - i * 0.15})`;
      ctx.lineWidth = Math.max(1.5, r * 0.045);
      ctx.beginPath();
      ctx.ellipse(x, y, rr, rr * 0.42, -0.3, 0, Math.PI * 2);
      ctx.stroke();
      for (let d = 0; d < 5; d++) {
        const a = now / (900 + i * 300) + d * 1.26 + i;
        ctx.fillStyle = 'rgba(200,240,255,0.9)';
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.42, Math.max(1.5, r * 0.035), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

/** The Core Beacon in close-up: light-beam, star crown, lit rings. */
export function drawBeaconArt(ctx, x, y, r, now, lit) {
  const pulse = 0.6 + 0.4 * Math.sin(now / 420);
  const beam = ctx.createLinearGradient(x, y - r * 2.1, x, y - r * 0.4);
  beam.addColorStop(0, 'rgba(255,240,180,0)');
  beam.addColorStop(1, lit ? `rgba(255,240,180,${0.8 * pulse})` : `rgba(255,209,102,${0.45 * pulse})`);
  ctx.fillStyle = beam;
  ctx.fillRect(x - r * 0.07, y - r * 2.1, r * 0.14, r * 1.7);
  ctx.fillStyle = lit ? '#fff3c4' : '#ffd166';
  ctx.font = `bold ${Math.max(14, r * 0.5)}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('★', x, y - r * 2.15);
  ctx.strokeStyle = lit ? `rgba(255,240,180,${0.6 * pulse})` : `rgba(255,209,102,${0.4 * pulse})`;
  ctx.lineWidth = Math.max(1.5, r * 0.05);
  ctx.beginPath();
  ctx.arc(x, y, r * 1.3 + Math.sin(now / 420) * r * 0.06, 0, Math.PI * 2);
  ctx.stroke();
}

function sceneStars(ctx, w, h, seed, now, parallax = 0) {
  const rng = mulberry32(seed);
  for (let layer = 0; layer < 3; layer++) {
    const count = [70, 45, 22][layer];
    const off = parallax * (layer + 1) * 6;
    for (let i = 0; i < count; i++) {
      const sx = (rng() * w + off) % w;
      const sy = rng() * h;
      const sr = 0.6 + layer * 0.7 + rng() * 0.9;
      const a = 0.25 + 0.4 * Math.abs(Math.sin(now / 1100 + rng() * 6));
      ctx.fillStyle = `rgba(215,228,255,${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * The cockpit viewport: current world large and detailed, its moon on orbit,
 * hazard weather, and the Starfall in the foreground with engine glow.
 */
export function drawViewportScene(ctx, w, h, galaxy, state, now) {
  const sys = galaxy.systems[state.current];
  const bg = ctx.createRadialGradient(w * 0.34, h * 0.4, 10, w * 0.5, h * 0.5, w * 0.72);
  bg.addColorStop(0, '#16235c');
  bg.addColorStop(0.55, '#0b1338');
  bg.addColorStop(1, '#04061a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const neb = (galaxy.nebulae ?? [])[sys.id % Math.max(1, (galaxy.nebulae ?? []).length)];
  if (neb) {
    const g = ctx.createRadialGradient(w * 0.78, h * 0.2, 4, w * 0.78, h * 0.2, w * 0.42);
    g.addColorStop(0, `hsla(${neb.hue}, 85%, 62%, 0.22)`);
    g.addColorStop(1, `hsla(${neb.hue}, 80%, 50%, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(w * 0.78, h * 0.2, w * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
  sceneStars(ctx, w, h, sys.id * 131 + 7, now, sys.id % 5);
  const px = w * 0.34;
  const py = h * 0.54;
  const pr = h * 0.36;
  // Orbit path + moon (or docked tug at the station).
  ctx.strokeStyle = 'rgba(160,190,255,0.35)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 6]);
  ctx.beginPath();
  ctx.ellipse(px, py, pr * 1.55, pr * 0.62, -0.25, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  drawPlanetDisc(ctx, sys, px, py, pr, now);
  if (sys.wonder) drawWonderArt(ctx, sys.wonder, px, py, pr, now);
  if (sys.beacon) drawBeaconArt(ctx, px, py, pr, now, state.beaconLit);
  // Sister worlds sharing the frame, small and bright.
  for (let wIdx = 0; wIdx < (sys.worlds ?? 1) - 1; wIdx++) {
    const wa = now / 3000 + sys.id + wIdx * 2.2;
    const wx = px + Math.cos(wa) * pr * 2.1;
    const wy = py + Math.sin(wa) * pr * 0.85;
    ctx.fillStyle = sys.color;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(wx, wy, pr * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  const ma = now / 2600 + sys.id;
  const mx = px + Math.cos(ma) * pr * 1.55;
  const my = py + Math.sin(ma) * pr * 0.62;
  const moonGrad = ctx.createRadialGradient(mx - 3, my - 3, 1, mx, my, pr * 0.16);
  moonGrad.addColorStop(0, '#ffffff');
  moonGrad.addColorStop(1, '#5a6ea8');
  ctx.fillStyle = moonGrad;
  ctx.beginPath();
  ctx.arc(mx, my, pr * 0.16, 0, Math.PI * 2);
  ctx.fill();
  // Hazard weather: drifting debris / reef crystals until mapped safe.
  if (sys.hazard > 0 && !state.scanned[sys.id]) {
    const rng = mulberry32(sys.id * 733 + 5);
    ctx.fillStyle = sys.hazard === 2 ? 'rgba(255,120,130,0.85)' : 'rgba(255,190,110,0.85)';
    for (let i = 0; i < 14; i++) {
      const dx = px + (rng() - 0.5) * pr * 3.4;
      const dy = py + (rng() - 0.5) * pr * 1.9;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(rng() * 3);
      ctx.fillRect(-3, -1.5, 6, 3);
      ctx.restore();
    }
  } else if (sys.hazard > 0) {
    ctx.strokeStyle = 'rgba(123,255,170,0.6)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(px, py, pr * 1.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // The Starfall in the foreground, engine lit, holding station.
  const bob = Math.sin(now / 620) * 3;
  drawShipSilhouette(ctx, w * 0.8, h * 0.66 + bob, -0.42, h / 92, 0.55, now);
  // Cockpit frame: corner brackets + scanline sheen.
  ctx.strokeStyle = 'rgba(123,223,242,0.5)';
  ctx.lineWidth = 2.5;
  const c = 16;
  for (const [cx, cy, dx, dy] of [[4, 4, 1, 1], [w - 4, 4, -1, 1], [4, h - 4, 1, -1], [w - 4, h - 4, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * c, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * c);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(174,243,255,0.05)';
  ctx.fillRect(0, (now / 9) % h, w, 10);
}

/** Illustration band for the event sheet: one scene per event type. */
export function drawEventArt(ctx, w, h, eventType, system, now) {
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#101c4a');
  bg.addColorStop(1, '#05081f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  sceneStars(ctx, w, h, system.id * 977 + 31, now, 1);
  const cy = h * 0.54;
  if (eventType === 'storm') {
    const sx = w * 0.3;
    const sun = ctx.createRadialGradient(sx, cy, 4, sx, cy, h * 0.42);
    sun.addColorStop(0, '#fff6d8');
    sun.addColorStop(0.45, '#ffb347');
    sun.addColorStop(1, 'rgba(255,110,40,0)');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(sx, cy, h * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(sx, cy, h * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,170,60,0.85)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const a = -0.5 + i * 0.35 + Math.sin(now / 300 + i) * 0.05;
      ctx.beginPath();
      ctx.arc(sx, cy, h * (0.3 + i * 0.07), a, a + 0.7);
      ctx.stroke();
    }
    const rng = mulberry32(99);
    ctx.strokeStyle = 'rgba(255,220,150,0.7)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const y0 = rng() * h;
      const x0 = w * 0.45 + rng() * w * 0.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + 26 + rng() * 30, y0 + 6);
      ctx.stroke();
    }
    drawPlanetDisc(ctx, system, w * 0.84, cy, h * 0.24, now);
  } else if (eventType === 'derelict') {
    drawPlanetDisc(ctx, system, w * 0.86, cy - h * 0.1, h * 0.2, now);
    ctx.save();
    ctx.translate(w * 0.42, cy);
    ctx.rotate(0.5);
    ctx.fillStyle = '#5a6ea8';
    ctx.strokeStyle = '#2b3a75';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(52, 0);
    ctx.lineTo(6, -14);
    ctx.lineTo(-26, -16);
    ctx.lineTo(-34, 0);
    ctx.lineTo(-26, 16);
    ctx.lineTo(6, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#39497e';
    ctx.beginPath();
    ctx.moveTo(-2, -12);
    ctx.lineTo(-30, -30);
    ctx.lineTo(-20, -32);
    ctx.lineTo(-8, -14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,16,48,0.8)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(20, -8);
    ctx.lineTo(8, 4);
    ctx.lineTo(18, 10);
    ctx.stroke();
    ctx.restore();
    const blink = Math.sin(now / 240) > 0 ? '#ff5a6e' : 'rgba(255,90,110,0.2)';
    ctx.fillStyle = blink;
    ctx.beginPath();
    ctx.arc(w * 0.42 + 34, cy - 26, 5, 0, Math.PI * 2);
    ctx.fill();
    const rng = mulberry32(7);
    ctx.fillStyle = 'rgba(200,215,255,0.7)';
    for (let i = 0; i < 10; i++) {
      ctx.fillRect(w * 0.2 + rng() * w * 0.45, rng() * h, 4, 2.5);
    }
  } else if (eventType === 'comet') {
    const hx = w * 0.72;
    const hy = h * 0.32;
    const tail = ctx.createLinearGradient(hx, hy, w * 0.08, h * 0.85);
    tail.addColorStop(0, 'rgba(220,245,255,0.95)');
    tail.addColorStop(0.4, 'rgba(140,220,255,0.5)');
    tail.addColorStop(1, 'rgba(120,180,255,0)');
    ctx.fillStyle = tail;
    ctx.beginPath();
    ctx.moveTo(hx, hy - 12);
    ctx.lineTo(w * 0.08, h * 0.85);
    ctx.lineTo(hx + 8, hy + 14);
    ctx.closePath();
    ctx.fill();
    const head = ctx.createRadialGradient(hx - 4, hy - 4, 2, hx, hy, 20);
    head.addColorStop(0, '#ffffff');
    head.addColorStop(1, '#7bdff2');
    ctx.fillStyle = head;
    ctx.beginPath();
    ctx.arc(hx, hy, 17, 0, Math.PI * 2);
    ctx.fill();
    const rng = mulberry32(17);
    ctx.fillStyle = 'rgba(220,245,255,0.85)';
    for (let i = 0; i < 12; i++) {
      const t = rng();
      ctx.beginPath();
      ctx.arc(hx - t * w * 0.5 + (rng() - 0.5) * 30, hy + t * h * 0.42 + (rng() - 0.5) * 22, 1.5 + rng() * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    drawPlanetDisc(ctx, system, w * 0.16, h * 0.3, h * 0.17, now);
  } else if (eventType === 'beacon') {
    drawPlanetDisc(ctx, system, w * 0.14, cy + h * 0.08, h * 0.18, now);
    const bx = w * 0.55;
    ctx.strokeStyle = 'rgba(255,209,102,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(bx, cy, h * 0.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(bx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,209,102,0.55)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(bx, cy, h * (0.3 + i * 0.13) + Math.sin(now / 420 + i) * 2, -0.7, 0.7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx, cy, h * (0.3 + i * 0.13) + Math.sin(now / 420 + i) * 2, Math.PI - 0.7, Math.PI + 0.7);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,233,176,0.95)';
    ctx.font = 'bold 15px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('? ? ?', bx, cy - h * 0.3);
  } else if (eventType === 'distress') {
    drawPlanetDisc(ctx, system, w * 0.86, cy - h * 0.1, h * 0.27, now);
    const px = w * 0.4;
    // Escape pod capsule, big enough to read at a glance.
    const podGrad = ctx.createLinearGradient(px - 40, cy - 24, px + 40, cy + 24);
    podGrad.addColorStop(0, '#ffffff');
    podGrad.addColorStop(1, '#93a7e8');
    ctx.fillStyle = podGrad;
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3;
    roundRect(ctx, px - 46, cy - 25, 92, 50, 25);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff9f43';
    ctx.fillRect(px - 46, cy - 5, 92, 10);
    ctx.fillStyle = '#7bdff2';
    ctx.beginPath();
    ctx.arc(px - 18, cy - 10, 7.5, 0, Math.PI * 2);
    ctx.arc(px + 6, cy - 10, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(43,58,117,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px + 24, cy - 20);
    ctx.lineTo(px + 24, cy + 20);
    ctx.stroke();
    // SOS waves + blinking beacon.
    ctx.strokeStyle = 'rgba(255,120,130,0.85)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(px, cy - 32, 16 + i * 15 + Math.sin(now / 360 + i) * 1.5, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    }
    ctx.fillStyle = Math.sin(now / 220) > 0 ? '#ff5a6e' : 'rgba(255,90,110,0.25)';
    ctx.beginPath();
    ctx.arc(px, cy - 32, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffb3c1';
    ctx.font = 'bold 19px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SOS', px, cy + 52);
    // Relic crate the crew is waving.
    ctx.fillStyle = '#b7791f';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2.5;
    roundRect(ctx, px + 62, cy - 2, 36, 28, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 18px Arial, sans-serif';
    ctx.fillText('✧', px + 80, cy + 19);
  }
}
