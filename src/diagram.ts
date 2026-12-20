import type { PersistencePair } from "./rips.js";

export function validatePair({ dim, birth, death }: PersistencePair): void {
  if (!Number.isSafeInteger(dim) || dim < 0 || !Number.isFinite(birth) ||
      !(Number.isFinite(death) || death === Infinity) || death < birth)
    throw new Error(`invalid bar in dimension ${dim}: [${birth}, ${death})`);
}

/** A bar without its dimension, as the distance and summary functions take them. */
export interface Bar {
  birth: number;
  death: number;
}

/** Bars of one dimension. */
export function bars(pairs: readonly PersistencePair[], dim: number): Bar[] {
  return pairs.filter((p) => p.dim === dim).map(({ birth, death }) => ({ birth, death }));
}

export const lifetime = (b: Bar) => b.death - b.birth;

/** Betti number at scale t: bars alive on [birth, death). */
export function bettiAt(pairs: readonly PersistencePair[], dim: number, t: number): number {
  let count = 0;
  for (const p of pairs) if (p.dim === dim && p.birth <= t && t < p.death) count++;
  return count;
}

/** Betti numbers sampled on a grid of scales. */
export function bettiCurve(pairs: readonly PersistencePair[], dim: number, grid: readonly number[]): number[] {
  return grid.map((t) => bettiAt(pairs, dim, t));
}

/** `steps` evenly spaced scales over [from, to], inclusive. */
export function linspace(from: number, to: number, steps: number): number[] {
  if (!Number.isInteger(steps) || steps < 2) throw new Error("steps must be an integer >= 2");
  if (!Number.isFinite(from) || !Number.isFinite(to)) throw new Error("linspace bounds must be finite");
  const span = to - from;
  return Array.from({ length: steps }, (_, i) => {
    if (!i) return from;
    if (i === steps - 1) return to;
    const t = i / (steps - 1);
    return Number.isFinite(span) ? from + span * t : from * (1 - t) + to * t;
  });
}

/** Longest finite bar, or null when there is none. */
export function mostPersistent(items: readonly Bar[]): Bar | null {
  let best: Bar | null = null;
  for (const b of items) if (Number.isFinite(b.death) && (!best || lifetime(b) > lifetime(best))) best = b;
  return best;
}

/** Sum of finite lifetimes raised to p. */
export function totalPersistence(items: readonly Bar[], p = 1): number {
  let s = 0;
  for (const b of items) if (Number.isFinite(b.death)) s += lifetime(b) ** p;
  return s;
}

/**
 * Persistent entropy of the finite bars: Shannon entropy (bits) of lifetimes as a
 * distribution. `normalized` divides by log2(count), so 1 means all bars equally long
 * (no dominant feature) and values near 0 mean one feature dominates.
 */
export function persistentEntropy(items: readonly Bar[]): { entropy: number; normalized: number; count: number } {
  const lifetimes = items.filter((b) => Number.isFinite(b.death) && b.death > b.birth).map(lifetime);
  let total = lifetimes.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total)) {
    let scale = 0;
    for (const b of items) if (Number.isFinite(b.death) && b.death > b.birth)
      scale = Math.max(scale, Math.abs(b.birth), Math.abs(b.death));
    total = 0;
    let i = 0;
    for (const b of items) if (Number.isFinite(b.death) && b.death > b.birth) {
      const span = b.death - b.birth;
      const value = Number.isFinite(span) ? span / scale : b.death / scale - b.birth / scale;
      lifetimes[i++] = value;
      total += value;
    }
  }
  if (lifetimes.length === 0 || total === 0) return { entropy: 0, normalized: 0, count: lifetimes.length };
  let h = 0;
  for (const l of lifetimes) {
    const p = l / total;
    if (p > 0) h -= p * Math.log2(p);
  }
  return { entropy: h, normalized: lifetimes.length > 1 ? h / Math.log2(lifetimes.length) : 0, count: lifetimes.length };
}

/**
 * Persistence landscape (Bubenik): level k at scale t is the k-th largest tent value
 * max(0, min(t - birth, death - t)) over the finite bars. A stable, vector-valued summary
 * that averages and feeds straight into ML. Returns `levels` rows sampled on `grid`.
 */
export function landscape(items: readonly Bar[], levels: number, grid: readonly number[]): number[][] {
  if (!Number.isInteger(levels) || levels < 1) throw new Error("levels must be a positive integer");
  const finite = items.filter((b) => Number.isFinite(b.death));
  const out = Array.from({ length: levels }, () => new Array<number>(grid.length).fill(0));
  const tents = new Array<number>(finite.length);
  grid.forEach((t, g) => {
    let m = 0;
    for (const b of finite) {
      const v = Math.min(t - b.birth, b.death - t);
      if (v > 0) tents[m++] = v;
    }
    const top = tents.slice(0, m).sort((a, b) => b - a);
    for (let k = 0; k < levels && k < top.length; k++) out[k][g] = top[k];
  });
  return out;
}

/**
 * Bars that stand out from the rest: lifetime above `factor` x the median finite lifetime
 * of the dimension. A simple, scale-free significance cut for "real" features vs. noise.
 */
export function significant(items: readonly Bar[], factor = 3): Bar[] {
  const finite = items.filter((b) => Number.isFinite(b.death));
  if (finite.length === 0) return [];
  const sorted = finite.map(lifetime).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return finite.filter((b) => lifetime(b) > factor * median).sort((a, b) => lifetime(b) - lifetime(a));
}
