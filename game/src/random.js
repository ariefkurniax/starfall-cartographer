// Seeded randomness for Starfall Cartographer.
// Everything in a run derives from one integer seed so a galaxy, its anomalies
// and its events are identical on every load with the same ?seed= value.

/** mulberry32: tiny deterministic PRNG, returns floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Turn any user-supplied seed value into a stable uint32. */
export function normalizeSeed(raw) {
  const n = Number(raw);
  if (Number.isFinite(n)) return Math.floor(Math.abs(n)) % 2147483647 || 1;
  let h = 2166136261;
  const s = String(raw ?? 'starfall');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2147483647 || 1;
}

/** A fresh seed for a new game when the URL does not pin one. */
export function randomSeed() {
  return 1 + Math.floor(Math.random() * 999999);
}

/** Fisher-Yates shuffle driven by a seeded rng (does not mutate the input). */
export function shuffled(rng, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Pick one element with a seeded rng. */
export function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}
