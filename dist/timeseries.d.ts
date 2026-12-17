import { type Bar } from "./diagram.js";
/**
 * Takens delay embedding: point t is (x[t], x[t + tau], ..., x[t + (dim - 1) tau]), for
 * t = 0, stride, 2 stride, ... A periodic signal traces a closed loop in this space; that
 * loop is what H1 detects.
 */
export declare function delayEmbedding(series: ArrayLike<number>, dim: number, tau?: number, stride?: number): number[][];
export interface PeriodicityOptions {
    /** Embedding dimension (default 16). The window spans (dim - 1) * tau samples. */
    dim?: number;
    /** Delay between coordinates (default 1, or round(period / dim) when `period` is given). */
    tau?: number;
    /** Expected period in samples: sets tau so one window covers about one period. */
    period?: number;
    /** Cap on embedded points; the stride grows to stay under it (default 250). */
    maxPoints?: number;
}
export interface PeriodicityResult {
    /** 0 (no loop) .. 1 (a clean circle): the strongest H1 lifetime over its maximum, sqrt(3). */
    score: number;
    /** The strongest loop, or null. */
    loop: Bar | null;
    /** Points that went into the complex (windows with no variation are dropped). */
    points: number;
}
/**
 * How periodic a signal is, independent of amplitude, offset and waveform shape
 * (after Perea & Harer, SW1PerS). Each window is centred and scaled to unit length, so the
 * points sit on the unit sphere; a perfectly periodic signal traces a circle, whose H1 bar
 * lives for up to sqrt(3). Noise gives short bars and a low score.
 */
export declare function periodicity(series: ArrayLike<number>, options?: PeriodicityOptions): PeriodicityResult;
export interface DriftOptions {
    /** Wasserstein order (default 2); Infinity for the bottleneck distance. */
    p?: number;
    /** Robust z-score above which a step counts as a change (default 3.5). */
    z?: number;
}
export interface DriftResult {
    /** distances[i] = distance between diagram i and diagram i + 1. */
    distances: number[];
    /** Robust z-scores of the distances (median / MAD). */
    scores: number[];
    /** Diagram indices i where the step from i - 1 to i is a change. */
    changes: number[];
}
/**
 * How much the shape of the data moves from one diagram to the next, and where it jumps.
 * Stability makes this robust: small perturbations of the data move a diagram only a
 * little, so a large step means the structure itself changed.
 */
export declare function topologicalDrift(diagrams: readonly (readonly Bar[])[], options?: DriftOptions): DriftResult;
export interface ChangeOptions {
    /** Diagrams compared on each side of a candidate change (default 4). */
    side?: number;
    /**
     * Score above which a local maximum counts as a change (default 0.7). Measured over 30
     * seeds: steady noise peaked at 0.50 and a steady noisy sine at 0.02, while sine/noise
     * switches scored 0.83-1.35 and a frequency switch 1.4.
     */
    threshold?: number;
    /** Wasserstein order (default 2); Infinity for the bottleneck distance. */
    p?: number;
}
export interface ChangeResult {
    /** scores[i]: change score at diagram i (NaN where a side is too short). */
    scores: number[];
    /** Diagram indices where a change is detected. */
    changes: number[];
}
/**
 * Change points in a sequence of diagrams, by a two-sample energy statistic. For a split at
 * i, with `side` diagrams before and after:
 *
 *   score = (between - within) / size
 *
 * where between is the mean distance across the split, within the mean distance inside each
 * side, and size the mean distance of those diagrams to the empty diagram (how much
 * structure there is). Scale-free: ~0 when both sides look alike (steady noise, a jittering
 * loop), around 1 when the structure itself changes. Local maxima above the threshold are
 * reported. A non-stationary signal (a random walk) genuinely changes shape and can score high.
 */
export declare function topologicalChanges(diagrams: readonly (readonly Bar[])[], options?: ChangeOptions): ChangeResult;
export interface RegimeOptions extends ChangeOptions {
    /** Samples per analysis window. */
    window: number;
    /** Samples between window starts (default window / 4). */
    step?: number;
    /** Delay embedding of each window (defaults dim 3, tau 1). */
    dim?: number;
    tau?: number;
    /** Homology dimension compared across windows (default 1: loops, i.e. cycles/periodicity). */
    homology?: 0 | 1;
    /** Ignore bars shorter than this (default 5% of the longest bar in any window). */
    minLifetime?: number;
}
export interface RegimeResult extends ChangeResult {
    /** Start sample of each window. */
    starts: number[];
    /** Sample index of each detected change: where the first window after it starts. */
    changeAt: number[];
}
/**
 * Regime-change detection for any 1-D signal: embed sliding windows, take each window's
 * persistence diagram, and find where the shape of the signal changes (topologicalChanges).
 */
export declare function detectRegimeChanges(series: ArrayLike<number>, options: RegimeOptions): RegimeResult;
