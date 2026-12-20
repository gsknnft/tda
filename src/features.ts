import { bettiAt, landscape, linspace, persistentEntropy, type Bar } from "./diagram.js";
import type { PersistencePair } from "./rips.js";

export interface FeatureOptions {
  /**
   * The scale range every sample is measured on, [low, high]: the same for the whole dataset,
   * so that column k means the same thing in every row (e.g. [0, 255] for 8-bit images, or
   * [0, the largest threshold] for point clouds).
   */
  range: readonly [number, number];
  /** Homology dimensions to describe. Default [0, 1]. */
  dims?: readonly number[];
  /** Points on the scale grid for Betti curves and landscapes. Default 16. */
  bins?: number;
  /** Landscape levels per dimension. Default 2. */
  levels?: number;
}

/** Options for fitting a shared grid to a training collection. */
export type FeatureFitOptions = Omit<FeatureOptions, "range"> & Partial<Pick<FeatureOptions, "range">>;

/** Portable, versioned settings for diagram feature extraction. */
export interface DiagramFeatureSettings {
  readonly format: "tda-diagram-features";
  readonly version: 1;
  readonly range: readonly [number, number];
  readonly dims: readonly number[];
  readonly bins: number;
  readonly levels: number;
}

const STATS = ["count", "essential", "total_persistence", "max_lifetime", "mean_lifetime", "entropy"] as const;

function settle(options: FeatureOptions) {
  const range = options.range;
  if (!Array.isArray(range) || range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1]) || !(range[1] > range[0]))
    throw new Error("range must be [low, high] with finite low < high");
  const dims = options.dims ?? [0, 1];
  if (!dims.length || dims.some(d => !Number.isInteger(d) || d < 0)) throw new Error("dims must be non-negative integers");
  const bins = options.bins ?? 16, levels = options.levels ?? 2;
  if (!Number.isInteger(bins) || bins < 2) throw new Error("bins must be an integer >= 2");
  if (!Number.isInteger(levels) || levels < 0) throw new Error("levels must be a non-negative integer");
  return { range: [range[0], range[1]] as const, dims, bins, levels, grid: linspace(range[0], range[1], bins) };
}

/**
 * Column names for diagramFeatures with these options, in order. They depend only on the
 * options, never on the data: "h1.betti.3", "h0.landscape.2.7", "h1.entropy", ...
 */
export function featureNames(options: FeatureOptions): string[] {
  const { dims, bins, levels } = settle(options);
  return namesFor(dims, bins, levels);
}

function namesFor(dims: readonly number[], bins: number, levels: number): string[] {
  const names: string[] = [];
  for (const dim of dims) {
    const h = "h" + dim;
    for (const s of STATS) names.push(`${h}.${s}`);
    for (let i = 0; i < bins; i++) names.push(`${h}.betti.${i}`);
    for (let k = 1; k <= levels; k++) for (let i = 0; i < bins; i++) names.push(`${h}.landscape.${k}.${i}`);
  }
  return names;
}

/**
 * A fixed-length vector describing a diagram, for a model or a table: per dimension, summary
 * statistics, the Betti curve and the first persistence landscapes on a shared scale grid.
 * Every sample measured with the same options gives a vector of the same length with the
 * same meaning per column (names from featureNames), so rows go straight into a dataframe,
 * scikit-learn or a JS model.
 *
 * Statistics use the finite bars: count, the number of essential (infinite) bars, total
 * persistence, the longest and mean lifetimes, and normalized persistent entropy. Betti
 * curves count every bar alive at each grid scale, essential ones included. Landscapes treat
 * an essential bar as dying at the top of the range. Bars outside the range still count in
 * the statistics; the curves only see the range.
 */
export function diagramFeatures(pairs: readonly PersistencePair[], options: FeatureOptions): { values: Float64Array; names: string[] } {
  const { range, dims, bins, levels, grid } = settle(options);
  const names = namesFor(dims, bins, levels);
  const values = new Float64Array(names.length);
  let o = 0;
  for (const dim of dims) {
    const all: Bar[] = [];
    for (const p of pairs) {
      if (p.dim !== dim) continue;
      if (!Number.isFinite(p.birth) || Number.isNaN(p.death) || p.death < p.birth) throw new Error(`invalid bar [${p.birth}, ${p.death})`);
      all.push({ birth: p.birth, death: p.death });
    }
    const finite = all.filter(b => Number.isFinite(b.death));
    let total = 0, longest = 0;
    for (const b of finite) { const l = b.death - b.birth; total += l; if (l > longest) longest = l; }
    values[o++] = finite.length;
    values[o++] = all.length - finite.length;
    values[o++] = total;
    values[o++] = longest;
    values[o++] = finite.length ? total / finite.length : 0;
    values[o++] = persistentEntropy(finite).normalized;
    for (const t of grid) values[o++] = bettiAt(pairs, dim, t);
    if (levels) {
      const clipped = all.map(b => (Number.isFinite(b.death) ? b : { birth: b.birth, death: Math.max(b.birth, range[1]) }));
      for (const row of landscape(clipped, levels, grid)) for (const v of row) values[o++] = v;
    }
  }
  return { values, names };
}

/** Fit the grid to finite training endpoints in the selected dimensions. */
export function fitDiagramFeatures(
  diagrams: readonly (readonly PersistencePair[])[],
  options: FeatureFitOptions = {},
): DiagramFeatureSettings {
  const dims = options.dims ?? [0, 1];
  const bins = options.bins ?? 16;
  const levels = options.levels ?? 2;
  const selected = new Set(dims);
  let low = Infinity, high = -Infinity;
  for (const diagram of diagrams) {
    for (const { dim, birth, death } of diagram) {
      if (!selected.has(dim)) continue;
      if (!Number.isFinite(birth) || Number.isNaN(death) || death < birth) throw new Error(`invalid bar [${birth}, ${death})`);
      low = Math.min(low, birth);
      high = Math.max(high, birth, Number.isFinite(death) ? death : birth);
    }
  }
  const range = options.range ?? [low, high];
  if (options.range === undefined && !(high > low))
    throw new Error("Training diagrams must span at least two finite scales, or supply an explicit range");
  const settings = { format: "tda-diagram-features", version: 1, range, dims, bins, levels } as const;
  validateSettings(settings);
  return { ...settings, dims: [...dims], range: [range[0], range[1]] };
}

function validateSettings(value: unknown): asserts value is DiagramFeatureSettings {
  const settings = value as Partial<DiagramFeatureSettings> | null;
  if (!settings || settings.format !== "tda-diagram-features" || settings.version !== 1)
    throw new Error("Unsupported diagram feature settings format or version");
  const { range, dims, bins, levels } = settings;
  if (!Array.isArray(range) || range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1]) || !(range[1] > range[0]))
    throw new Error("Settings range must be [low, high] with finite low < high");
  if (!Array.isArray(dims) || !dims.length || Array.from(dims).some(d => !Number.isSafeInteger(d) || d < 0)
    || new Set(dims).size !== dims.length) throw new Error("Settings dims must contain distinct non-negative integers");
  if (bins === undefined || !Number.isSafeInteger(bins) || bins < 2) throw new Error("Settings bins must be an integer >= 2");
  if (levels === undefined || !Number.isSafeInteger(levels) || levels < 0) throw new Error("Settings levels must be a non-negative integer");
}

/** Use fitted settings or settings from JSON.parse without adapting to new data. */
export function transformDiagramFeatures(pairs: readonly PersistencePair[], settings: unknown): ReturnType<typeof diagramFeatures> {
  validateSettings(settings);
  return diagramFeatures(pairs, settings);
}

/** Rows of diagramFeatures as CSV with a header, optionally with a leading label column. */
export function featuresToCSV(rows: readonly Float64Array[], names: readonly string[], labels?: readonly string[]): string {
  if (labels && labels.length !== rows.length) throw new Error("one label per row");
  const head = (labels ? ["label", ...names] : names).join(",");
  const quote = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = rows.map((row, i) => {
    if (row.length !== names.length) throw new Error(`row ${i} has ${row.length} values for ${names.length} names`);
    const cells = Array.from(row, String);
    return (labels ? [quote(labels[i]), ...cells] : cells).join(",");
  });
  return [head, ...lines].join("\n") + "\n";
}
