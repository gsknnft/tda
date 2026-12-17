import type { PersistencePair } from "./rips.js";
/** A bar without its dimension, as the distance and summary functions take them. */
export interface Bar {
    birth: number;
    death: number;
}
/** Bars of one dimension. */
export declare function bars(pairs: readonly PersistencePair[], dim: number): Bar[];
export declare const lifetime: (b: Bar) => number;
/** Betti number at scale t: bars alive on [birth, death). */
export declare function bettiAt(pairs: readonly PersistencePair[], dim: number, t: number): number;
/** Betti numbers sampled on a grid of scales. */
export declare function bettiCurve(pairs: readonly PersistencePair[], dim: number, grid: readonly number[]): number[];
/** `steps` evenly spaced scales over [from, to], inclusive. */
export declare function linspace(from: number, to: number, steps: number): number[];
/** Longest finite bar, or null when there is none. */
export declare function mostPersistent(items: readonly Bar[]): Bar | null;
/** Sum of finite lifetimes raised to p. */
export declare function totalPersistence(items: readonly Bar[], p?: number): number;
/**
 * Persistent entropy of the finite bars: Shannon entropy (bits) of lifetimes as a
 * distribution. `normalized` divides by log2(count), so 1 means all bars equally long
 * (no dominant feature) and values near 0 mean one feature dominates.
 */
export declare function persistentEntropy(items: readonly Bar[]): {
    entropy: number;
    normalized: number;
    count: number;
};
/**
 * Persistence landscape (Bubenik): level k at scale t is the k-th largest tent value
 * max(0, min(t - birth, death - t)) over the finite bars. A stable, vector-valued summary
 * that averages and feeds straight into ML. Returns `levels` rows sampled on `grid`.
 */
export declare function landscape(items: readonly Bar[], levels: number, grid: readonly number[]): number[][];
/**
 * Bars that stand out from the rest: lifetime above `factor` x the median finite lifetime
 * of the dimension. A simple, scale-free significance cut for "real" features vs. noise.
 */
export declare function significant(items: readonly Bar[], factor?: number): Bar[];
