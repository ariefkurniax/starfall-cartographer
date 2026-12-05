// Galaxy generation: twelve star systems, the routes between them, what each
// jump costs, and how each world looks and bites. Pure logic only — no DOM —
// so Node tests can import it. v2 adds planet types, nebulae and hazards:
// deep systems pay more charts but punish captains who chart them unscanned.

import { mulberry32, shuffled } from './random.js';

export const SYSTEM_COUNT = 12;
export const HOME_ID = 0;

const NAMES = [
  'Home Port', 'Vesper', 'Kite', 'Amberfall', 'Tessell', 'Orison',
  'Bramble', 'Halcyon', 'Palefire', 'Mireille', 'Cinder', 'Longshore',
  'Ostara', 'Vigil', 'Sable', 'Threnody',
];

const COLORS = [
  '#ffd166', '#7bdff2', '#f2a65a', '#b8f26d', '#ef6f9c', '#a5b4fc',
  '#f9c74f', '#90f1ef', '#ff8fa3', '#c3fae8', '#f4a259', '#e0aaff',
];

// How each world is drawn: ringed, banded, cratered, icy, lava, terran, gas.
const PLANET_TYPES = [
  'ringed', 'banded', 'cratered', 'icy', 'lava', 'terran',
  'gas', 'ringed', 'banded', 'cratered', 'icy', 'terran',
];

export const ANOMALY_TYPES = ['fuel', 'charts', 'hull', 'lore'];

export const ANOMALY_INFO = {
  fuel: { icon: 'F', label: 'Fuel cache', effect: '+14 fuel' },
  charts: { icon: '✦', label: 'Chart cache', effect: '+3 charts' },
  hull: { icon: '✚', label: 'Hull patch kit', effect: '+18 hull' },
  lore: { icon: '❖', label: 'Ancient marker', effect: '+1 chart' },
};

/** Euclidean distance between two systems in normalized map space. */
export function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Fuel cost of one jump: longer routes cost more, with a small floor. */
export function jumpCost(a, b) {
  return Math.max(4, Math.round(distance(a, b) * 28));
}

/**
 * Hazard rating from distance home: the deep black is profitable but rough.
 * 0 = calm, 1 = debris field, 2 = reef hazard. Charting an unscanned hazard
 * system damages the hull (see ship.js); scanning maps it safe.
 */
export function hazardOf(distHome) {
  if (distHome >= 0.6) return 2;
  if (distHome >= 0.42) return 1;
  return 0;
}

export const HAZARD_NAMES = ['Calm space', 'Debris field', 'Reef hazard'];

/** Star charts a system pays when charted: further and rougher pays more. */
export function chartYield(system) {
  return 3 + Math.floor(system.distHome * 4) + (system.hazard === 2 ? 2 : system.hazard === 1 ? 1 : 0);
}

function placeSystems(rng) {
  const systems = [];
  // Home sits left-of-centre so the map always reads as "outward".
  systems.push({
    id: HOME_ID,
    name: NAMES[0],
    x: 0.1 + rng() * 0.05,
    y: 0.42 + rng() * 0.16,
    color: COLORS[0],
    radius: 20,
    planetType: 'station',
  });
  const names = shuffled(rng, NAMES.slice(1));
  const types = shuffled(rng, PLANET_TYPES);
  let guard = 0;
  while (systems.length < SYSTEM_COUNT && guard < 4000) {
    guard++;
    const cand = { x: 0.07 + rng() * 0.88, y: 0.08 + rng() * 0.84 };
    const ok = systems.every((s) => distance(s, cand) >= 0.19);
    if (!ok) continue;
    const id = systems.length;
    systems.push({
      id,
      name: names[id - 1],
      x: cand.x,
      y: cand.y,
      color: COLORS[id % COLORS.length],
      radius: 17 + Math.floor(rng() * 8),
      planetType: types[id - 1],
    });
  }
  // Extremely defensive fallback: a ring layout (never expected in practice).
  while (systems.length < SYSTEM_COUNT) {
    const id = systems.length;
    const ang = (id / SYSTEM_COUNT) * Math.PI * 2;
    systems.push({
      id,
      name: names[id - 1],
      x: 0.5 + Math.cos(ang) * 0.36,
      y: 0.5 + Math.sin(ang) * 0.36,
      color: COLORS[id % COLORS.length],
      radius: 19,
      planetType: types[id - 1],
    });
  }
  return systems;
}

function buildRoutes(systems) {
  const edgeKeys = new Set();
  const edges = [];
  const addEdge = (a, b) => {
    if (a === b) return;
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ a: Math.min(a, b), b: Math.max(a, b), cost: jumpCost(systems[a], systems[b]) });
  };
  // Each system links to its two nearest neighbours.
  for (const s of systems) {
    const near = systems
      .filter((o) => o.id !== s.id)
      .sort((p, q) => distance(s, p) - distance(s, q))
      .slice(0, 2);
    for (const n of near) addEdge(s.id, n.id);
  }
  // Union-find pass: stitch any disconnected islands with their cheapest bridge.
  const parent = systems.map((s) => s.id);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const e of edges) parent[find(e.a)] = find(e.b);
  let guard = 0;
  while (new Set(systems.map((s) => find(s.id))).size > 1 && guard < 100) {
    guard++;
    let best = null;
    for (const a of systems) {
      for (const b of systems) {
        if (a.id >= b.id || find(a.id) === find(b.id)) continue;
        const d = distance(a, b);
        if (!best || d < best.d) best = { a: a.id, b: b.id, d };
      }
    }
    if (!best) break;
    addEdge(best.a, best.b);
    parent[find(best.a)] = find(best.b);
  }
  return edges;
}

function assignEvents(rng, systems) {
  const others = shuffled(rng, systems.filter((s) => s.id !== HOME_ID).map((s) => s.id));
  const plan = ['derelict', 'derelict', 'beacon', 'storm', 'comet'];
  if (rng() < 0.5) plan.push('storm');
  plan.forEach((type, i) => {
    const sys = systems[others[i]];
    sys.eventType = type;
    if (type === 'derelict') sys.derelictTrap = rng() < 0.4;
    if (type === 'beacon') sys.riddleIndex = Math.floor(rng() * 4);
  });
}

function makeNebulae(rng) {
  const hues = [265, 190, 320, 215, 160, 285];
  const nebulae = [];
  for (let i = 0; i < 6; i++) {
    nebulae.push({
      x: 0.08 + rng() * 0.84,
      y: 0.08 + rng() * 0.84,
      r: 0.16 + rng() * 0.2,
      hue: hues[i % hues.length],
    });
  }
  return nebulae;
}

/**
 * Build the full deterministic galaxy for a seed.
 * Returns systems (with anomaly, hazard, planet type + event assignments),
 * edges, adjacency and nebula blobs for the renderer.
 */
export function generateGalaxy(seed) {
  const rng = mulberry32(seed);
  const systems = placeSystems(rng);
  const home = systems[HOME_ID];
  for (const s of systems) {
    s.distHome = distance(s, home);
    s.hazard = s.id === HOME_ID ? 0 : hazardOf(s.distHome);
    s.hazardName = HAZARD_NAMES[s.hazard];
    s.chartYield = chartYield(s);
    s.anomaly = s.id === HOME_ID ? null : ANOMALY_TYPES[Math.floor(rng() * ANOMALY_TYPES.length)];
    s.eventType = null;
    s.derelictTrap = false;
    s.riddleIndex = 0;
  }
  const edges = buildRoutes(systems);
  assignEvents(rng, systems);
  const adjacency = {};
  for (const s of systems) adjacency[s.id] = [];
  for (const e of edges) {
    adjacency[e.a].push({ to: e.b, cost: e.cost });
    adjacency[e.b].push({ to: e.a, cost: e.cost });
  }
  for (const id of Object.keys(adjacency)) {
    adjacency[id].sort((p, q) => p.cost - q.cost);
  }
  return { seed, systems, edges, adjacency, nebulae: makeNebulae(rng) };
}

/** Look up one system by id. */
export function systemById(galaxy, id) {
  return galaxy.systems[id];
}
