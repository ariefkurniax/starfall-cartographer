// Mouse and keyboard input. The autotest and screenshot drivers dispatch
// real events through these exact handlers, so what tests exercise is what
// players use.

import { MAP_W, MAP_H, systemPixel } from './render.js';

const CLICK_RADIUS = 34;

/** Convert a mouse event into canvas pixel coordinates. */
export function eventPoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * MAP_W;
  const y = ((event.clientY - rect.top) / rect.height) * MAP_H;
  return { x, y };
}

/** The system under a canvas point, or null. */
export function systemAtPoint(galaxy, point) {
  let best = null;
  let bestDist = CLICK_RADIUS;
  for (const sys of galaxy.systems) {
    const p = systemPixel(sys);
    const d = Math.hypot(p.x - point.x, p.y - point.y);
    if (d < bestDist) {
      bestDist = d;
      best = sys.id;
    }
  }
  return best;
}

/** Client coordinates for a system, for dispatching synthetic clicks. */
export function clientPointForSystem(canvas, galaxy, systemId) {
  const rect = canvas.getBoundingClientRect();
  const p = systemPixel(galaxy.systems[systemId]);
  return {
    clientX: rect.left + (p.x / MAP_W) * rect.width,
    clientY: rect.top + (p.y / MAP_H) * rect.height,
  };
}

/**
 * Wire canvas + keyboard to game hooks:
 *   hooks.onSystemClick(id), hooks.onHover(id|null), hooks.onKey(key)
 */
export function attachInput(canvas, getGalaxy, hooks) {
  canvas.addEventListener('click', (event) => {
    const id = systemAtPoint(getGalaxy(), eventPoint(canvas, event));
    if (id !== null) hooks.onSystemClick(id);
  });
  canvas.addEventListener('mousemove', (event) => {
    const id = systemAtPoint(getGalaxy(), eventPoint(canvas, event));
    hooks.onHover(id);
  });
  canvas.addEventListener('mouseleave', () => hooks.onHover(null));
  window.addEventListener('keydown', (event) => {
    const key = event.key;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' '].includes(key)) {
      // Keep arrows/space for the game instead of scrolling the page.
      if (event.target === document.body || event.target === canvas) event.preventDefault();
    }
    hooks.onKey(key);
  });
}

/** Dispatch a genuine click on the canvas at a system's position. */
export function clickSystem(canvas, galaxy, systemId) {
  const { clientX, clientY } = clientPointForSystem(canvas, galaxy, systemId);
  canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY }));
}
