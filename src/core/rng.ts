/**
 * Deterministic seeded PRNG for machinenstuermer.
 *
 * PURE MODULE: no PixiJS, no DOM/browser APIs, no Math.random().
 * All simulation randomness MUST flow through a RngState carried in WorldState.
 */

/** Mutable 32-bit PRNG state carried inside WorldState. */
export interface RngState {
  state: number;
}

/** Default non-zero seed if a caller does not supply one. */
export const DEFAULT_RNG_SEED = 0x9e3779b9;

/**
 * Create a deterministic PRNG state from a seed.
 * Any 32-bit integer seed is accepted; `0` is mapped to a non-zero constant.
 */
export function createRng(seed: number = DEFAULT_RNG_SEED): RngState {
  const normalized = seed >>> 0;
  return { state: normalized === 0 ? DEFAULT_RNG_SEED : normalized };
}

/** Clone an RNG state without advancing it (useful for snapshot/replay). */
export function cloneRng(rng: RngState): RngState {
  return { state: rng.state >>> 0 };
}

/**
 * Advance the PRNG and return a uint32 in [0, 0xFFFFFFFF].
 * Mulberry32-style generator: fast, deterministic, and sufficient for gameplay.
 */
export function nextUint32(rng: RngState): number {
  rng.state = (rng.state + 0x6d2b79f5) >>> 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Return a deterministic float in [0, 1). */
export function nextFloat(rng: RngState): number {
  return nextUint32(rng) / 4294967296;
}

/** Return a deterministic float in [min, max). */
export function nextRange(rng: RngState, min: number, max: number): number {
  if (max <= min) return min;
  return min + nextFloat(rng) * (max - min);
}

/** Return a deterministic integer in [min, max] (inclusive). */
export function nextInt(rng: RngState, min: number, max: number): number {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  if (hi <= lo) return lo;
  return lo + Math.floor(nextFloat(rng) * (hi - lo + 1));
}

/** Pick a deterministic element from a non-empty array. */
export function nextChoice<T>(rng: RngState, items: readonly T[]): T {
  if (items.length === 0) {
    throw new Error('nextChoice requires a non-empty array');
  }
  return items[nextInt(rng, 0, items.length - 1)]!;
}
