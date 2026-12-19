import { bars, mostPersistent, type Bar } from "./diagram.js";
import { bottleneck, wasserstein } from "./matching.js";
import { ripsPersistence } from "./rips.js";

function checkInt(name: string, v: number, min: number) {
  if (!Number.isInteger(v) || v < min) throw new Error(`${name} must be an integer >= ${min}`);
}

function checkSeries(series: ArrayLike<number>) {
  for (let i = 0; i < series.length; i++) if (!Number.isFinite(series[i])) throw new Error(`series[${i}] is not finite`);
}

/**
 * Takens delay embedding: point t is (x[t], x[t + tau], ..., x[t + (dim - 1) tau]), for
 * t = 0, stride, 2 stride, ... A periodic signal traces a closed loop in this space; that
 * loop is what H1 detects.
 */
export function delayEmbedding(series: ArrayLike<number>, dim: number, tau = 1, stride = 1): number[][] {
  checkInt("dim", dim, 1);
  checkInt("tau", tau, 1);
  checkInt("stride", stride, 1);
  checkSeries(series);
  const span = (dim - 1) * tau;
  if (series.length <= span) throw new Error(`series of ${series.length} samples is too short for dim ${dim}, tau ${tau}`);
  const out: number[][] = [];
  for (let t = 0; t + span < series.length; t += stride) {
    const p = new Array<number>(dim);
    for (let k = 0; k < dim; k++) p[k] = series[t + k * tau];
    out.push(p);
  }
  return out;
}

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
export function periodicity(series: ArrayLike<number>, options: PeriodicityOptions = {}): PeriodicityResult {
  if (options.period !== undefined && (!Number.isFinite(options.period) || options.period <= 0))
    throw new Error("period must be finite and positive");
  const dim = options.dim ?? 16;
  const tau = options.tau ?? (options.period ? Math.max(1, Math.round(options.period / dim)) : 1);
  const maxPoints = options.maxPoints ?? 250;
  checkInt("maxPoints", maxPoints, 4);
  const span = (dim - 1) * tau;
  const windows = Math.max(0, series.length - span);
  const stride = Math.max(1, Math.ceil(windows / maxPoints));
  const raw = delayEmbedding(series, dim, tau, stride);
  const points: number[][] = [];
  for (const w of raw) {
    let scale = 0;
    for (const x of w) scale = Math.max(scale, Math.abs(x));
    if (scale === 0) continue;
    // Center in bounded coordinates. Each window is a private copy.
    for (let i = 0; i < w.length; i++) w[i] /= scale;
    const mean = w.reduce((a, b) => a + b, 0) / w.length;
    const c = w.map((x) => x - mean);
    const norm = Math.sqrt(c.reduce((a, b) => a + b * b, 0));
    if (norm > 1e-12) points.push(c.map((x) => x / norm));
  }
  if (points.length < 4) return { score: 0, loop: null, points: points.length };
  const loop = mostPersistent(bars(ripsPersistence(points, { maxDim: 1 }).pairs, 1));
  const score = loop ? Math.min(1, (loop.death - loop.birth) / Math.sqrt(3)) : 0;
  return { score, loop, points: points.length };
}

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

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * How much the shape of the data moves from one diagram to the next, and where it jumps.
 * Stability makes this robust: small perturbations of the data move a diagram only a
 * little, so a large step means the structure itself changed.
 */
export function topologicalDrift(diagrams: readonly (readonly Bar[])[], options: DriftOptions = {}): DriftResult {
  const p = options.p ?? 2;
  const zMax = options.z ?? 3.5;
  const distances: number[] = [];
  for (let i = 1; i < diagrams.length; i++) {
    distances.push(p === Infinity ? bottleneck(diagrams[i - 1], diagrams[i]) : wasserstein(diagrams[i - 1], diagrams[i], p));
  }
  if (distances.length === 0) return { distances, scores: [], changes: [] };
  const finite = distances.filter(Number.isFinite);
  const med = finite.length ? median(finite) : 0;
  const mad = finite.length ? median(finite.map((d) => Math.abs(d - med))) * 1.4826 : 0;
  const scores = distances.map((d) => (!Number.isFinite(d) ? Infinity : mad > 0 ? (d - med) / mad : d > med ? Infinity : 0));
  const changes = scores.flatMap((s, i) => (s > zMax ? [i + 1] : []));
  return { distances, scores, changes };
}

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
 * Essential bars are excluded from both comparisons and normalization because
 * their distance to the empty diagram is infinite.
 *
 *   score = (between - within) / size
 *
 * where between is the mean distance across the split, within the mean distance inside each
 * side, and size the mean distance of those diagrams to the empty diagram (how much
 * structure there is). Scale-free: ~0 when both sides look alike (steady noise, a jittering
 * loop), around 1 when the structure itself changes. Local maxima above the threshold are
 * reported. A non-stationary signal (a random walk) genuinely changes shape and can score high.
 */
export function topologicalChanges(diagrams: readonly (readonly Bar[])[], options: ChangeOptions = {}): ChangeResult {
  const side = options.side ?? 4;
  checkInt("side", side, 1);
  const threshold = options.threshold ?? 0.7;
  const p = options.p ?? 2;
  if (typeof p !== "number" || !(p >= 1)) throw new Error("p must be >= 1");
  if (!Number.isFinite(threshold) || threshold < 0) throw new Error("threshold must be finite and non-negative");
  const L = diagrams.length;
  const scores = new Array<number>(L).fill(NaN);
  const finite = diagrams.map(d => d.filter(bar => {
    if (!Number.isFinite(bar.birth) || !(Number.isFinite(bar.death) || bar.death === Infinity) || bar.death < bar.birth)
      throw new Error(`invalid bar [${bar.birth}, ${bar.death})`);
    return bar.death !== Infinity;
  }));
  if (L < 2 * side) return { scores, changes: [] };
  const distance = (a: readonly Bar[], b: readonly Bar[]) => p === Infinity ? bottleneck(a, b) : wasserstein(a, b, p);
  // Only pairs sharing a 2*side window are read. Row a stores offsets b-a-1.
  const band = finite.map((d, a) => {
    const row = new Float64Array(Math.min(2 * side - 1, L - a - 1));
    for (let k = 0; k < row.length; k++) row[k] = distance(d, finite[a + k + 1]);
    return row;
  });
  const meanWithin = (from: number, to: number) => {
    let s = 0, c = 0;
    for (let a = from; a < to; a++) for (let b = a + 1; b < to; b++) { s += band[a][b - a - 1]; c++; }
    return c ? s / c : 0;
  };
  // How much structure each diagram holds: its distance to the empty diagram.
  const size = finite.map(d => distance(d, []));
  for (let i = side; i + side <= L; i++) {
    let between = 0, scale = 0;
    for (let a = i - side; a < i; a++) for (let b = i; b < i + side; b++) between += band[a][b - a - 1];
    between /= side * side;
    for (let a = i - side; a < i + side; a++) scale += size[a];
    scale /= 2 * side;
    const within = (meanWithin(i - side, i) + meanWithin(i, i + side)) / 2;
    scores[i] = scale > 0 ? (between - within) / scale : 0;
  }
  const changes: number[] = [];
  for (let i = 0; i < L; i++) {
    const s = scores[i];
    if (!(s > threshold)) continue;
    let peak = true;
    for (let j = Math.max(0, i - side); j <= Math.min(L - 1, i + side) && peak; j++) {
      if (j !== i && (scores[j] > s || (scores[j] === s && j < i))) peak = false;
    }
    if (peak) changes.push(i);
  }
  return { scores, changes };
}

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
export function detectRegimeChanges(series: ArrayLike<number>, options: RegimeOptions): RegimeResult {
  const { window } = options;
  checkInt("window", window, 4);
  const step = options.step ?? Math.max(1, Math.floor(window / 4));
  checkInt("step", step, 1);
  const dim = options.dim ?? 3, tau = options.tau ?? 1, h = options.homology ?? 1;
  checkSeries(series);
  const starts: number[] = [];
  const diagrams: Bar[][] = [];
  for (let s = 0; s + window <= series.length; s += step) {
    const slice = Array.prototype.slice.call(series, s, s + window) as number[];
    const pts = delayEmbedding(slice, dim, tau);
    diagrams.push(bars(ripsPersistence(pts, { maxDim: h }).pairs, h).filter((b) => Number.isFinite(b.death)));
    starts.push(s);
  }
  // Drop sampling dust: when the real structure is perfectly steady, the ratio statistic
  // would otherwise be decided by bars a thousandth the size of the features.
  let longest = 0;
  for (const d of diagrams) for (const b of d) longest = Math.max(longest, b.death - b.birth);
  const minLifetime = options.minLifetime ?? 0.05 * longest;
  const cleaned = diagrams.map((d) => d.filter((b) => b.death - b.birth >= minLifetime));
  const found = topologicalChanges(cleaned, options);
  return { ...found, starts, changeAt: found.changes.map((i) => starts[i]) };
}
