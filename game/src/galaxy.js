// Galaxy generation: twenty-two star systems in three named regions, the
// routes between them, what each jump costs, and how each world looks and
// bites. Pure logic only — no DOM — so Node tests can import it. v4 grows
// the chart: 22 systems holding 50+ worlds, five wonders, cargo deposits,
// a Core Beacon waiting in the far Pale Verge, and three writs on the
// contracts board. Deep systems pay more charts but punish captains who
// chart them unscanned.

import { mulberry32, shuffled } from './random.js';

export const SYSTEM_COUNT = 22;
export const HOME_ID = 0;

const NAMES = [
  'Home Port', 'Vesper', 'Kite', 'Amberfall', 'Tessell', 'Orison',
  'Bramble', 'Halcyon', 'Palefire', 'Mireille', 'Cinder', 'Longshore',
  'Ostara', 'Vigil', 'Sable', 'Threnody', 'Kestrel', 'Nocturne',
  'Palewater', 'Rookery', 'Solace', 'Tarn', 'Umbral', 'Wick',
];

const COLORS = [
  '#ffd166', '#7bdff2', '#f2a65a', '#b8f26d', '#ef6f9c', '#a5b4fc',
  '#f9c74f', '#90f1ef', '#ff8fa3', '#c3fae8', '#f4a259', '#e0aaff',
];

// How each world is drawn: ringed, banded, cratered, icy, lava, terran, gas.
const PLANET_TYPES = [
  'ringed', 'banded', 'cratered', 'icy', 'lava', 'terran',
  'gas', 'ringed', 'banded', 'cratered', 'icy', 'terran',
  'lava', 'gas', 'ringed', 'terran', 'banded', 'icy',
  'cratered', 'lava', 'gas', 'terran', 'ringed', 'banded',
];

export const ANOMALY_TYPES = ['fuel', 'charts', 'hull', 'lore'];

export const ANOMALY_INFO = {
  fuel: { icon: 'F', label: 'Fuel cache', effect: '+14 fuel' },
  charts: { icon: '✦', label: 'Chart cache', effect: '+3 charts' },
  hull: { icon: '✚', label: 'Hull patch kit', effect: '+18 hull' },
  lore: { icon: '❖', label: 'Ancient marker', effect: '+2 charts' },
};

/** Cargo a scan can load: what each kind is worth at the dock. */
export const CARGO_INFO = {
  ore: { icon: '▦', label: 'Ore', charts: 2, fuel: 0, blurb: 'sells for +2✦' },
  ice: { icon: '❄', label: 'Ice', charts: 0, fuel: 10, blurb: 'refines to +10 fuel' },
  relics: { icon: '✧', label: 'Relics', charts: 3, fuel: 0, blurb: 'sells for +3✦' },
};

// Which cargo a world holds, by planet type — rocky worlds give ore, cold
// worlds ice, lived-in worlds relics. Deterministic per seed.
const CARGO_BY_TYPE = {
  lava: 'ore', cratered: 'ore', ringed: 'ore',
  icy: 'ice', gas: 'ice',
  terran: 'relics', banded: 'relics',
};

/** The three wonders: named sights with a codex entry and bonus charts. */
export const WONDER_DEFS = {
  dyson: {
    name: 'Dyson Shard',
    codex: 'A broken ring of mirror-shards still circles this star, drinking its light.',
  },
  reef: {
    name: 'Singing Reef',
    codex: 'Crystal spires hum in the solar wind — the hull sings back at 440 Hz.',
  },
  gate: {
    name: 'Aurora Gate',
    codex: 'A standing arch of frozen aurora. Charts drawn here bend toward home.',
  },
  spire: {
    name: 'Glass Spire',
    codex: 'A tower of fused lightning-glass, still crackling with the storm that made it.',
  },
  tide: {
    name: 'Tide Engine',
    codex: 'Ancient rings pump a slow tide of charged dust around this world, in and out, forever.',
  },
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

/** The three reaches of the chart, by distance from Home Port. */
export const REGION_DEFS = [
  { id: 'home', name: 'Home Reach', color: '#7bdff2' },
  { id: 'cinder', name: 'Cinder Reach', color: '#f2a65a' },
  { id: 'pale', name: 'Pale Verge', color: '#c3a6ff' },
];

/** Which reach a system belongs to, from its distance home. */
export function regionOf(distHome) {
  if (distHome >= 0.58) return 'pale';
  if (distHome >= 0.34) return 'cinder';
  return 'home';
}

/** Display name for a region id. */
export function regionName(id) {
  return REGION_DEFS.find((r) => r.id === id)?.name ?? id;
}

/** Contract writs the board can offer (definitions live in ship.js). */
export const CONTRACT_IDS = [
  'reef-survey', 'deep-chart', 'tri-region', 'ore-freight',
  'relic-run', 'ice-haul', 'codex-quest',
];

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
  while (systems.length < SYSTEM_COUNT && guard < 9000) {
    guard++;
    const cand = { x: 0.07 + rng() * 0.88, y: 0.08 + rng() * 0.84 };
    const ok = systems.every((s) => distance(s, cand) >= 0.135);
    if (!ok) continue;
    const id = systems.length;
    systems.push({
      id,
      name: names[id - 1],
      x: cand.x,
      y: cand.y,
      color: COLORS[id % COLORS.length],
      radius: 15 + Math.floor(rng() * 7),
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
      radius: 17,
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
  const plan = ['derelict', 'beacon', 'storm', 'comet', 'distress', 'derelict', 'storm'];
  if (rng() < 0.5) plan.push(rng() < 0.5 ? 'comet' : 'distress');
  plan.forEach((type, i) => {
    const sys = systems[others[i]];
    sys.eventType = type;
    if (type === 'derelict') sys.derelictTrap = rng() < 0.4;
    if (type === 'beacon') sys.riddleIndex = Math.floor(rng() * 4);
  });
}

/**
 * Cargo deposits: most worlds hold a load a scan can pick up. Deep (hazard-2)
 * worlds hold two units — the rough systems reward the captains who map them.
 */
function assignCargo(rng, systems) {
  let count = 0;
  for (const s of systems) {
    if (s.id === HOME_ID) continue;
    if (rng() < 0.62) {
      s.cargo = { type: CARGO_BY_TYPE[s.planetType] ?? 'ore', units: s.hazard === 2 ? 2 : 1 };
      count++;
    }
  }
  // Guarantee a trade route exists: at least eight cargo worlds per galaxy.
  if (count < 8) {
    for (const s of systems) {
      if (count >= 8) break;
      if (s.id !== HOME_ID && !s.cargo) {
        s.cargo = { type: CARGO_BY_TYPE[s.planetType] ?? 'ore', units: 1 };
        count++;
      }
    }
  }
}

/** Five wonders, placed deep so reaching one is a deliberate detour. */
function assignWonders(rng, systems) {
  const kinds = shuffled(rng, Object.keys(WONDER_DEFS));
  const deep = systems
    .filter((s) => s.id !== HOME_ID)
    .sort((a, b) => b.distHome - a.distHome);
  const pool = shuffled(rng, deep.slice(0, 9));
  kinds.forEach((kind, i) => {
    if (pool[i]) pool[i].wonder = kind;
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
    s.cargo = null;
    s.wonder = null;
    s.region = regionOf(s.distHome);
    // Worlds in the system: the main planet plus its sister worlds. Deep
    // systems hold one more — the far chart is worth the fuel.
    s.worlds = s.id === HOME_ID ? 1 : 1 + Math.floor(rng() * 3) + (s.distHome >= 0.58 ? 1 : 0);
    s.beacon = false;
  }
  const edges = buildRoutes(systems);
  assignEvents(rng, systems);
  assignCargo(rng, systems);
  assignWonders(rng, systems);
  // The Core Beacon stands at the farthest system from home: the last
  // chapter of every survey is a deliberate voyage into the Pale Verge.
  const beaconSys = systems
    .filter((s) => s.id !== HOME_ID)
    .sort((a, b) => b.distHome - a.distHome)[0];
  beaconSys.beacon = true;
  const contracts = shuffled(rng, CONTRACT_IDS).slice(0, 3);
  const adjacency = {};
  for (const s of systems) adjacency[s.id] = [];
  for (const e of edges) {
    adjacency[e.a].push({ to: e.b, cost: e.cost });
    adjacency[e.b].push({ to: e.a, cost: e.cost });
  }
  for (const id of Object.keys(adjacency)) {
    adjacency[id].sort((p, q) => p.cost - q.cost);
  }
  const totalWorlds = systems.reduce((sum, s) => sum + s.worlds, 0);
  return {
    seed, systems, edges, adjacency, nebulae: makeNebulae(rng),
    beaconId: beaconSys.id, contracts, totalWorlds,
  };
}

/** Look up one system by id. */
export function systemById(galaxy, id) {
  return galaxy.systems[id];
}
